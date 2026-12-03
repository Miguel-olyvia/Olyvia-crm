// contactos-notas: a plataforma de emails do grupo envia as notas das chamadas (as que a equipa
// preenche no ecrã «Chamadas») e elas ficam na cronologia da lead ou do cliente na Olyvia.
//
//   POST /functions/v1/contactos-notas
//   X-API-Key: <chave de scoped_api_tokens com o âmbito contacts.notes ou contacts.notes_group>
//   Content-Type: application/json
//
//   Corpo: uma nota, uma lista, ou { "notes": [...] } (até 100). Cada nota:
//     id           obrigatório. O id da nota na plataforma (ex.: «call-123»). Reenviar o mesmo id atualiza a nota.
//     external_id  o id da pessoa na Olyvia (o external_id que a contactos-campanha devolve). Ou então:
//     email        o email da pessoa, quando não há external_id.
//     outcome      marcou | adiou | avancou_outro | desconfia | sem_resposta | nao_interessa (opcional)
//     notes        o texto da nota (opcional se houver outcome)
//     author       quem registou (ex.: «Catarina»)
//     at           data e hora da chamada (ISO). Sem ela, fica a hora de agora.
//     type         call | note. Por omissão: call quando há outcome, note quando não há.
//
//   Resposta: { ok, results: [{ id, status: 'criada' | 'atualizada' | 'erro', error?, external_id?, record? }] }
//
// Só escreve em entity_interactions, e só em pessoas que são lead ou cliente das empresas que a chave alcança
// (a da chave; com contacts.notes_group, também as que estão abaixo). Não cria pessoas, não muda a fase
// nem outros dados da lead: o motor de fases da Olyvia reage à nova chamada como reage a uma registada na app.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.80.0';
import { initSentry, captureError } from '../_shared/sentry.ts';
import { checkRateLimit, getClientIp, rateLimitResponse, recordRateLimitAttempt } from '../_shared/rateLimit.ts';
import {
  type ChaveLida,
  ESCOPO_NOTAS_GRUPO,
  type NotaPedida,
  PREFIXO_ASSUNTO,
  type Registo,
  camposDaNota,
  fichaDaPessoa,
  lerNotas,
  organizacoesDoGrupo,
  problemaDaChave,
} from './notas.ts';

initSentry();

const BUCKET_IP = 'contactos-notas-ip';
const BUCKET_CHAVE = 'contactos-notas-chave';
const PEDIDOS_POR_MINUTO = 60;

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
    const lidas = lerNotas(corpo, agora);
    if ('error' in lidas) return json({ error: lidas.error }, 400);

    await sb.from('scoped_api_tokens')
      .update({ last_used_at: agora.toISOString(), usage_count: (chave.usage_count || 0) + 1 })
      .eq('id', chave.id);

    let orgs = [org];
    if (((chave.scopes as string[] | null) ?? []).includes(ESCOPO_NOTAS_GRUPO)) {
      const hierarquia = await lerLote<{ parent_org_id: string | null; child_org_id: string | null }>(
        sb.from('anew_hierarchy').select('parent_org_id, child_org_id').order('id'), 'hierarquia');
      orgs = organizacoesDoGrupo(org, hierarquia);
    }

    const validas = lidas.notas.filter((n) => n.pedida).map((n) => n.pedida as NotaPedida);

    // 1. Quem é cada pessoa: pelo external_id ou pelo email.
    const emails = [...new Set(validas.filter((n) => !n.externalId && n.email).map((n) => n.email as string))];
    const porEmail = new Map<string, Set<string>>();
    await Promise.all(emails.map(async (e) => {
      const linhas = await lerLote<{ entity_id: string }>(sb.from('anew_entity_emails').select('entity_id').ilike('email', semCuringas(e)), 'emails');
      porEmail.set(e, new Set(linhas.map((l) => l.entity_id).filter(Boolean)));
    }));
    const candidatosDe = (n: NotaPedida): string[] => n.externalId ? [n.externalId] : [...(porEmail.get(n.email as string) ?? [])];
    const ids = [...new Set(validas.flatMap(candidatosDe))];

    // 2. As fichas (leads e clientes) dessas pessoas nas empresas da chave, e quem pediu para ser apagado.
    const [leads, clientes, apagar] = ids.length ? await Promise.all([
      lerLote<Omit<Registo, 'cliente'>>(sb.from('anew_leads').select('entity_id, organization_id, root_organization_id, created_at')
        .in('entity_id', ids).in('organization_id', orgs).is('deleted_at', null), 'leads'),
      lerLote<Omit<Registo, 'cliente'>>(sb.from('anew_clients').select('entity_id, organization_id, root_organization_id, created_at')
        .in('entity_id', ids).in('organization_id', orgs).is('deleted_at', null), 'clientes'),
      lerLote<{ entity_id: string | null }>(sb.from('data_erasure_requests').select('entity_id')
        .in('entity_id', ids).neq('status', 'rejected'), 'apagamentos'),
    ]) : [[], [], []];
    const apagados = new Set(apagar.map((a) => a.entity_id));
    const registos: Registo[] = [...leads.map((l) => ({ ...l, cliente: false })), ...clientes.map((c) => ({ ...c, cliente: true }))];

    // 3. Notas já recebidas antes (mesmo id da plataforma na mesma pessoa): atualizam-se.
    const assuntos = [...new Set(validas.map((n) => `${PREFIXO_ASSUNTO}${n.ref}`))];
    const existentes = ids.length ? await lerLote<{ id: string; entity_id: string; subject: string }>(
      sb.from('entity_interactions').select('id, entity_id, subject').in('entity_id', ids).in('subject', assuntos), 'notas') : [];
    const jaHa = new Map(existentes.map((e) => [`${e.entity_id}|${e.subject}`, e.id]));

    const results: Record<string, unknown>[] = [];
    for (const n of lidas.notas) {
      if (!n.pedida) { results.push({ id: n.ref, status: 'erro', error: n.erro }); continue; }
      const p = n.pedida;
      const candidatos = candidatosDe(p);
      const ficha = fichaDaPessoa(registos.filter((r) => candidatos.includes(r.entity_id as string)), orgs);
      if (!ficha) {
        results.push({ id: p.ref, status: 'erro', error: 'Não há lead nem cliente com esta pessoa nas empresas da chave.' });
        continue;
      }
      const entityId = ficha.entity_id as string;
      if (apagados.has(entityId)) { results.push({ id: p.ref, status: 'erro', error: 'Esta pessoa pediu para apagar os dados.' }); continue; }
      const campos = camposDaNota(p);
      const chaveNota = `${entityId}|${campos.subject}`;
      const existente = jaHa.get(chaveNota);
      if (existente) {
        const { error } = await sb.from('entity_interactions').update({ ...campos, updated_at: agora.toISOString() }).eq('id', existente);
        if (error) throw new Error(`atualizar nota: ${error.message}`);
        results.push({ id: p.ref, status: 'atualizada', external_id: entityId, record: ficha.cliente ? 'client' : 'lead' });
      } else {
        const { data, error } = await sb.from('entity_interactions').insert({
          ...campos,
          entity_id: entityId,
          organization_id: ficha.organization_id,
          root_organization_id: ficha.root_organization_id,
          created_by: null,
        }).select('id').maybeSingle();
        if (error) throw new Error(`gravar nota: ${error.message}`);
        if (data?.id) jaHa.set(chaveNota, data.id);
        results.push({ id: p.ref, status: 'criada', external_id: entityId, record: ficha.cliente ? 'client' : 'lead' });
      }
    }

    const erros = results.filter((r) => r.status === 'erro').length;
    return json({ ok: erros === 0, results }, erros === results.length ? 422 : 200);
  } catch (e) {
    await captureError(e, { function: 'contactos-notas' });
    return json({ error: 'Erro interno. Tente outra vez daqui a pouco.' }, 500);
  }
});
