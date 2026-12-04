// campanha-eventos: a plataforma de emails do grupo (campanha Boas Festas) avisa a Olyvia de quem mostrou interesse.
//
//   POST /functions/v1/campanha-eventos
//   X-API-Key: <chave de scoped_api_tokens com o âmbito campaign.events ou campaign.events_group>
//   Content-Type: application/json
//
//   Corpo: um evento, uma lista, ou { "events": [...] } (até 100). Cada evento:
//     ref          obrigatório. Id do evento na plataforma («pedido-2», «clique-243», «resposta-243-quero», «chamada-17»).
//                  Reenviar o mesmo ref não duplica nada (atualiza o que lá está).
//     kind         pedido | clique | resposta | chamada
//     external_id  o id da pessoa na Olyvia (o que a contactos-campanha devolve). Senão: email e/ou phone.
//     brand, brand_name, campaign, email_code, email_title
//     name, email, phone              o que a pessoa escreveu no formulário (pedido)
//     gift, preferred_time, message   pedido
//     answer                          resposta: quero | mais_tarde
//     outcome, notes, author          chamada (outcome: marcou | adiou | avancou_outro | desconfia | sem_resposta | nao_interessa)
//     in_progress                     true se a pessoa já tem proposta em curso (o alerta vai só ao responsável)
//     alert                           false para gravar sem alertar (ex.: reenvio de cliques antigos já tratados)
//     at                              quando aconteceu (ISO)
//
//   Resposta: { ok, results: [{ ref, status: 'gravado' | 'sem_ficha' | 'erro', error?, external_id?, record?, alerts? }] }
//
// O que faz com cada evento, só em pessoas que são lead ou cliente das empresas que a chave alcança:
//   - grava o sinal em campanha_sinais (o destaque na lista de leads e o cartão no detalhe da lead);
//   - chamada: também uma chamada na cronologia (entity_interactions), como se fosse registada na app;
//   - pedido, clique e resposta: alerta no topo das Leads («Ligar agora») e no sino, para o responsável da lead
//     e para quem trata a campanha (CAMPANHA_AVISAR, por omissão a Catarina). Um clique de quem já pediu não repete o alerta.
// Não cria pessoas nem leads, não muda a fase. Quem não está na Olyvia: só um aviso no sino a quem trata a campanha,
// com os dados para ligar.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.80.0';
import { initSentry, captureError } from '../_shared/sentry.ts';
import { checkRateLimit, getClientIp, rateLimitResponse, recordRateLimitAttempt } from '../_shared/rateLimit.ts';
import { isNotificationEnabled } from '../_shared/notificationSettings.ts';
import {
  type ChaveLida,
  ESCOPO_GRUPO,
  type Evento,
  type Ficha,
  PREFIXO_CHAMADA,
  alertaDoEvento,
  avisoSemFicha,
  camposDaChamada,
  camposDoSinal,
  cliqueRepetido,
  destinatarios,
  emailValido,
  empresaDaMarca,
  fichaDaPessoa,
  lerEventos,
  nomeDaPessoa,
  organizacoesDoGrupo,
  problemaDaChave,
  telefoneCurto,
} from './eventos.ts';

initSentry();

const BUCKET_IP = 'campanha-eventos-ip';
const BUCKET_CHAVE = 'campanha-eventos-chave';
const PEDIDOS_POR_MINUTO = 60;
const AVISAR_POR_OMISSAO = 'catarina.ferreira@bmlar.pt';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

// deno-lint-ignore no-explicit-any
type Cliente = any;

async function lerLote<T>(q: PromiseLike<{ data: unknown; error: { message?: string } | null }>, onde: string): Promise<T[]> {
  const { data, error } = await q;
  if (error) throw new Error(`${onde}: ${error.message ?? 'erro'}`);
  return (data ?? []) as T[];
}

const semCuringas = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Só POST.' }, 405);

  try {
    const sb: Cliente = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    const ip = getClientIp(req);
    const porIp = await checkRateLimit(sb, { bucket: BUCKET_IP, identifier: ip, maxAttempts: PEDIDOS_POR_MINUTO, windowMinutes: 1 });
    if (!porIp.allowed) return rateLimitResponse(porIp, {});
    await recordRateLimitAttempt(sb, BUCKET_IP, ip);

    const apiKey = (req.headers.get('x-api-key') ?? '').trim();
    if (!apiKey) return json({ error: 'Falta a chave no cabeçalho X-API-Key.' }, 401);

    const { data: chave, error: erroChave } = await sb
      .from('scoped_api_tokens')
      .select('id, organization_id, is_active, expires_at, scopes, usage_count')
      .eq('token_key', apiKey)
      .maybeSingle();
    if (erroChave) throw new Error(`chave: ${erroChave.message}`);
    const agora = new Date();
    const problema = problemaDaChave(chave as ChaveLida | null, agora);
    if (problema) return json({ error: problema.error }, problema.status);
    const org = chave.organization_id as string;

    const porChave = await checkRateLimit(sb, { bucket: BUCKET_CHAVE, identifier: chave.id, maxAttempts: PEDIDOS_POR_MINUTO, windowMinutes: 1 });
    if (!porChave.allowed) return rateLimitResponse(porChave, {});
    await recordRateLimitAttempt(sb, BUCKET_CHAVE, chave.id);

    let corpo: unknown;
    try { corpo = await req.json(); } catch { return json({ error: 'O corpo não é JSON válido.' }, 400); }
    const lidos = lerEventos(corpo, agora);
    if ('error' in lidos) return json({ error: lidos.error }, 400);

    await sb.from('scoped_api_tokens')
      .update({ last_used_at: agora.toISOString(), usage_count: (chave.usage_count || 0) + 1 })
      .eq('id', chave.id);

    let orgs = [org];
    if (((chave.scopes as string[] | null) ?? []).includes(ESCOPO_GRUPO)) {
      const hierarquia = await lerLote<{ parent_org_id: string | null; child_org_id: string | null }>(
        sb.from('anew_hierarchy').select('parent_org_id, child_org_id').order('id'), 'hierarquia');
      orgs = organizacoesDoGrupo(org, hierarquia);
    }

    const validos = lidos.eventos.filter((x) => x.evento).map((x) => x.evento as Evento);

    // 1. Quem é cada pessoa: pelo external_id, senão pelo email, senão pelo telefone.
    const emails = [...new Set(validos.filter((e) => !e.externalId && e.email).map((e) => e.email as string))];
    const telefones = [...new Set(validos.filter((e) => !e.externalId).map((e) => telefoneCurto(e.telefone)).filter(Boolean) as string[])];
    const porEmail = new Map<string, Set<string>>();
    const porTelefone = new Map<string, Set<string>>();
    await Promise.all([
      ...emails.map(async (e) => {
        const linhas = await lerLote<{ entity_id: string }>(sb.from('anew_entity_emails').select('entity_id').ilike('email', semCuringas(e)), 'emails');
        porEmail.set(e, new Set(linhas.map((l) => l.entity_id).filter(Boolean)));
      }),
      ...telefones.map(async (t) => {
        const linhas = await lerLote<{ entity_id: string }>(sb.from('anew_entity_phones').select('entity_id').like('phone_number', `%${t}`), 'telefones');
        porTelefone.set(t, new Set(linhas.map((l) => l.entity_id).filter(Boolean)));
      }),
    ]);
    const candidatosDe = (e: Evento): string[] => {
      if (e.externalId) return [e.externalId];
      const doEmail = e.email ? [...(porEmail.get(e.email) ?? [])] : [];
      if (doEmail.length) return doEmail;
      const t = telefoneCurto(e.telefone);
      return t ? [...(porTelefone.get(t) ?? [])] : [];
    };
    const ids = [...new Set(validos.flatMap(candidatosDe))];

    // 2. As fichas (leads e clientes) dessas pessoas nas empresas da chave, e quem pediu para ser apagado.
    const [leads, clientes, apagar, pessoas] = ids.length ? await Promise.all([
      lerLote<Omit<Ficha, 'cliente'>>(sb.from('anew_leads').select('id, entity_id, organization_id, root_organization_id, assigned_to, created_at')
        .in('entity_id', ids).in('organization_id', orgs).is('deleted_at', null).neq('status', 'converted'), 'leads'),
      lerLote<Omit<Ficha, 'cliente'>>(sb.from('anew_clients').select('id, entity_id, organization_id, root_organization_id, assigned_to, created_at')
        .in('entity_id', ids).in('organization_id', orgs).is('deleted_at', null), 'clientes'),
      lerLote<{ entity_id: string | null }>(sb.from('data_erasure_requests').select('entity_id')
        .in('entity_id', ids).neq('status', 'rejected'), 'apagamentos'),
      lerLote<{ id: string; display_name: string | null; first_name: string | null; last_name: string | null }>(
        sb.from('anew_entities').select('id, display_name, first_name, last_name').in('id', ids), 'pessoas'),
    ]) : [[], [], [], []];
    const apagados = new Set(apagar.map((a) => a.entity_id));
    const pessoaDe = new Map(pessoas.map((p) => [p.id, p]));
    const fichas: Ficha[] = [...leads.map((l) => ({ ...l, cliente: false })), ...clientes.map((c) => ({ ...c, cliente: true }))];

    // 3. Sinais que já existem destas pessoas (para não repetir alertas de cliques) e chamadas já na cronologia.
    const sinaisAntes = ids.length ? await lerLote<{ id: string; entity_id: string; organization_id: string; ref: string; kind: string }>(
      sb.from('campanha_sinais').select('id, entity_id, organization_id, ref, kind').in('entity_id', ids), 'sinais') : [];
    const refsChamadas = [...new Set(validos.filter((e) => e.tipo === 'chamada').map((e) => `${PREFIXO_CHAMADA}${e.ref}`))];
    const chamadasAntes = ids.length && refsChamadas.length ? await lerLote<{ id: string; entity_id: string; subject: string }>(
      sb.from('entity_interactions').select('id, entity_id, subject').in('entity_id', ids).in('subject', refsChamadas), 'chamadas') : [];
    const chamadaJa = new Map(chamadasAntes.map((c) => [`${c.entity_id}|${c.subject}`, c.id]));

    // 4. Quem recebe os alertas: os responsáveis das fichas e quem trata a campanha.
    const emailsAvisar = (Deno.env.get('CAMPANHA_AVISAR') ?? AVISAR_POR_OMISSAO).split(',').map((s) => emailValido(s)).filter(Boolean) as string[];
    const responsaveis = [...new Set(fichas.map((f) => f.assigned_to).filter(Boolean) as string[])];
    const [porId, daCampanhaLidos] = await Promise.all([
      responsaveis.length ? lerLote<{ id: string; auth_user_id: string | null }>(sb.from('anew_users').select('id, auth_user_id').in('id', responsaveis), 'responsáveis') : Promise.resolve([]),
      Promise.all(emailsAvisar.map((e) => lerLote<{ id: string; auth_user_id: string | null }>(
        sb.from('anew_users').select('id, auth_user_id').ilike('email', semCuringas(e)).limit(1), 'quem trata a campanha'))),
    ]);
    const authDe = new Map(porId.map((u) => [u.id, u.auth_user_id]));
    const daCampanha = daCampanhaLidos.flat().map((u) => u.auth_user_id).filter(Boolean) as string[];

    let organizacoes: { id: string; name: string | null }[] | null = null;
    const ativoCache = new Map<string, boolean>();
    const ativo = async (orgId: string, tipo: string) => {
      const k = `${orgId}|${tipo}`;
      if (!ativoCache.has(k)) ativoCache.set(k, await isNotificationEnabled(sb, orgId, tipo));
      return ativoCache.get(k) as boolean;
    };

    // Grava uma notificação (alerta no módulo ou no sino) uma só vez por pessoa, tipo e evento.
    async function notificar(linha: Record<string, unknown>, ref: string): Promise<boolean> {
      const { data: ja, error: erroJa } = await sb.from('notifications').select('id')
        .eq('user_id', linha.user_id).eq('kind', linha.kind).eq('type', linha.type).eq('data->>ref', ref).limit(1);
      if (erroJa) throw new Error(`notificações: ${erroJa.message}`);
      if (ja?.length) return false;
      const { error } = await sb.from('notifications').insert(linha);
      // notifications_dedup: uma por (type, entity_id, user_id) enquanto não for resolvida. Já há uma: chega.
      if (error?.code === '23505') return false;
      if (error) throw new Error(`gravar notificação: ${error.message}`);
      return true;
    }

    const results: Record<string, unknown>[] = [];
    for (const x of lidos.eventos) {
      if (!x.evento) { results.push({ ref: x.ref, status: 'erro', error: x.erro }); continue; }
      const e = x.evento;
      const candidatos = candidatosDe(e);
      const ficha = fichaDaPessoa(fichas.filter((f) => candidatos.includes(f.entity_id)), orgs);

      if (!ficha) {
        // Não está na Olyvia: avisa no sino quem trata a campanha, com os dados para ligar.
        const aviso = avisoSemFicha(e);
        let enviados = 0;
        if (aviso && daCampanha.length) {
          organizacoes ??= await lerLote<{ id: string; name: string | null }>(sb.from('anew_organizations').select('id, name').in('id', orgs), 'organizações');
          const orgAviso = empresaDaMarca(e.marca, organizacoes) ?? org;
          if (await ativo(orgAviso, aviso.type)) {
            for (const u of daCampanha) {
              if (await notificar({
                user_id: u, organization_id: orgAviso, kind: 'notification', priority: 'high', link: '/leads',
                ...aviso, data: { ref: e.ref, origem: 'plataforma_emails', nome: e.nome, email: e.email, telefone: e.telefone, presente: e.presente, preferencia: e.preferencia },
              }, e.ref)) enviados++;
            }
          }
        }
        results.push({ ref: e.ref, status: 'sem_ficha', error: 'Não há lead nem cliente com esta pessoa nas empresas da chave.', alerts: enviados });
        continue;
      }
      if (apagados.has(ficha.entity_id)) { results.push({ ref: e.ref, status: 'erro', error: 'Esta pessoa pediu para apagar os dados.' }); continue; }

      // O sinal (destaque e cartão no detalhe). Mesmo ref na mesma empresa: atualiza.
      const { error: erroSinal } = await sb.from('campanha_sinais').upsert({
        ...camposDoSinal(e),
        organization_id: ficha.organization_id,
        entity_id: ficha.entity_id,
        lead_id: ficha.cliente ? null : ficha.id,
        client_id: ficha.cliente ? ficha.id : null,
        updated_at: agora.toISOString(),
      }, { onConflict: 'organization_id,ref' });
      if (erroSinal) throw new Error(`gravar sinal: ${erroSinal.message}`);

      // A chamada também entra na cronologia, como uma chamada registada na app.
      if (e.tipo === 'chamada') {
        const campos = camposDaChamada(e);
        const k = `${ficha.entity_id}|${campos.subject}`;
        const existente = chamadaJa.get(k);
        if (existente) {
          const { error } = await sb.from('entity_interactions').update({ ...campos, updated_at: agora.toISOString() }).eq('id', existente);
          if (error) throw new Error(`atualizar chamada: ${error.message}`);
        } else {
          const { data, error } = await sb.from('entity_interactions').insert({
            ...campos, entity_id: ficha.entity_id, organization_id: ficha.organization_id,
            root_organization_id: ficha.root_organization_id, created_by: null,
          }).select('id').maybeSingle();
          if (error) throw new Error(`gravar chamada: ${error.message}`);
          if (data?.id) chamadaJa.set(k, data.id);
        }
      }

      // Alertas: só pedidos, cliques e respostas; um clique de quem já pediu não repete.
      let enviados = 0;
      const alerta = alertaDoEvento(e, nomeDaPessoa(pessoaDe.get(ficha.entity_id), e.nome));
      const antes = sinaisAntes.filter((s) => s.entity_id === ficha.entity_id && s.organization_id === ficha.organization_id);
      if (alerta && !cliqueRepetido(e, antes)) {
        const resp = ficha.assigned_to ? authDe.get(ficha.assigned_to) ?? null : null;
        const quem = destinatarios(resp, daCampanha, e.emCurso);
        const tipoEntidade = ficha.cliente ? 'client' : 'lead';
        const link = ficha.cliente ? `/clients?open=${ficha.id}` : `/leads?open=${ficha.id}`;
        const comum = {
          organization_id: ficha.organization_id, type: alerta.type, title: alerta.title, message: alerta.message,
          link, entity_type: tipoEntidade, entity_id: ficha.id, priority: alerta.priority,
          data: { ref: e.ref, origem: 'plataforma_emails', entity_id: ficha.entity_id, campanha: e.campanha },
        };
        for (const u of quem) {
          // No topo das Leads (ou Clientes), com «Ligar agora».
          if (await notificar({ ...comum, user_id: u, kind: 'alert', action_type: 'call_now', action_config: { entity_ids: [ficha.id] } }, e.ref)) enviados++;
          // E no sino, se a empresa não o desligou. Tipo próprio: o índice notifications_dedup não deixa
          // dois avisos do mesmo tipo para a mesma lead e pessoa.
          if (await ativo(ficha.organization_id, alerta.type)) {
            if (await notificar({ ...comum, type: `${alerta.type}_sino`, user_id: u, kind: 'notification' }, e.ref)) enviados++;
          }
        }
      }
      sinaisAntes.push({ id: '', entity_id: ficha.entity_id, organization_id: ficha.organization_id, ref: e.ref, kind: e.tipo });
      results.push({ ref: e.ref, status: 'gravado', external_id: ficha.entity_id, record: ficha.cliente ? 'client' : 'lead', alerts: enviados });
    }

    const erros = results.filter((r) => r.status === 'erro').length;
    return json({ ok: erros === 0, results }, erros && erros === results.length ? 422 : 200);
  } catch (err) {
    await captureError(err, { function: 'campanha-eventos' });
    return json({ error: 'Erro interno. Tente outra vez daqui a pouco.' }, 500);
  }
});
