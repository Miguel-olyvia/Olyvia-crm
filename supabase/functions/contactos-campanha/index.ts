// contactos-campanha (base principal, esquema antigo): a lista de contactos para a campanha de email, SÓ DE LEITURA.
//
// Quem chama: a plataforma de emails do Grupo BMLAR (rodrigokelux/BMlar---emails-e-criativos), servidor a servidor.
// Sem CORS: não é para ser chamada de um browser.
//
//   GET /functions/v1/contactos-campanha?limit=200&after=<next_cursor>&filter=proposta_sem_avanco
//       &since=2025-12-01&until=2026-12-01&type=lead|client&city=Lisboa,Porto&district=Setúbal
//       &postal_code=1000,2800&organization=<id>&details=full
//   X-API-Key: <chave de scoped_api_tokens com o âmbito contacts.read ou contacts.read_group>
//
// Regras
//   - Chave ativa, não expirada. Com contacts.read lê a organização da chave (uma chave por marca). Com
//     contacts.read_group lê também as organizações abaixo dela na hierarquia (todas as empresas do grupo
//     com uma só chave); organization=<id> reduz a uma delas. A service_role só existe aqui dentro.
//   - Pessoas = as leads e os clientes dessas organizações, não apagados, com email válido
//     (anew_entity_emails). Fica de fora quem tem um pedido de apagamento RGPD que não foi recusado.
//   - filter=proposta_sem_avanco: só quem tem um orçamento enviado, recusado ou perdido (não interno), nenhum
//     aceite, e não é cliente.
//   - since/until: só quem tem a data (a que dá o mês: proposta mais recente, ou criação) nesse intervalo.
//     type: só leads ou só clientes. city/district/postal_code: localidade e distrito iguais (sem olhar a
//     maiúsculas nem acentos) e código postal por prefixo; vários valores separados por vírgula.
//   - Esta base não regista consentimento: consent é sempre false. A plataforma decide (na Mudelar só envia a
//     quem tem o consentimento marcado lá). Quem saiu pelo link dos convites de agendamento vem com unsubscribed.
//   - Devolve nome, email, telefone, empresa e o mês. Com details=full junta, em `details`: tipo, organização,
//     data, estado, origem, campanha, etiquetas, idioma, última atividade, localidade, distrito, código postal e
//     tipo e alcance da obra (work_type, work_scope, do formulário). Distrito e concelho guardados como id saem
//     pelo nome.
//     Nada de notas, morada da rua, NIF ou valores. Páginas por ordem do id; next_cursor = null na última.
//   - Limite: 60 pedidos por minuto por IP e por chave. Cada pedido conta em usage_count.
//
// Os nomes dos campos de topo são os que a plataforma aceita em POST /api/v1/contacts.
// A versão da base RH (com consentimento e negócios) está no ramo feat/api-contactos-campanha.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.80.0';
import { initSentry, captureError } from '../_shared/sentry.ts';
import { checkRateLimit, getClientIp, rateLimitResponse, recordRateLimitAttempt } from '../_shared/rateLimit.ts';
import {
  type ChaveLida,
  alcanceDaObra,
  type ContactoCampanha,
  type DetalhesContacto,
  type Divisao,
  type Local,
  type OrcamentoLido,
  type PessoaLida,
  ESCOPO_GRUPO,
  correspondeLocal,
  datasPorPessoa,
  dentroDoPeriodo,
  lerParametros,
  localDaPessoa,
  localLegivel,
  montarContacto,
  pareceId,
  tipoDeObra,
  organizacoesDoGrupo,
  pessoasSemAvanco,
  principalPorPessoa,
  problemaDaChave,
  temFiltroDeLocal,
} from './contactos.ts';

initSentry();

const BUCKET_IP = 'contactos-campanha-ip';
const BUCKET_CHAVE = 'contactos-campanha-chave';
const PEDIDOS_POR_MINUTO = 60;
const LOTE = 200;
const PAGINA_BASE = 1000;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

// deno-lint-ignore no-explicit-any
type Cliente = any;
type Linha = Record<string, unknown>;

/** Lê todas as linhas de uma consulta, de 1000 em 1000 (o máximo do PostgREST). */
async function lerTudo<T = Linha>(fazer: () => Cliente, onde: string): Promise<T[]> {
  const out: T[] = [];
  for (let de = 0; ; de += PAGINA_BASE) {
    const { data, error } = await fazer().range(de, de + PAGINA_BASE - 1);
    if (error) throw new Error(`${onde}: ${error.message ?? 'erro'}`);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < PAGINA_BASE) return out;
  }
}

async function lerLote<T = Linha>(q: PromiseLike<{ data: unknown; error: { message?: string } | null }>, onde: string): Promise<T[]> {
  const { data, error } = await q;
  if (error) throw new Error(`${onde}: ${error.message ?? 'erro'}`);
  return (data ?? []) as T[];
}

Deno.serve(async (req) => {
  if (req.method !== 'GET') return json({ error: 'Só GET.' }, 405);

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
    const problema = problemaDaChave(chave as ChaveLida | null, new Date());
    if (problema) return json({ error: problema.error }, problema.status);
    const org = chave.organization_id as string;

    const porChave = await checkRateLimit(sb, { bucket: BUCKET_CHAVE, identifier: chave.id, maxAttempts: PEDIDOS_POR_MINUTO, windowMinutes: 1 });
    if (!porChave.allowed) return rateLimitResponse(porChave, {});
    await recordRateLimitAttempt(sb, BUCKET_CHAVE, chave.id);

    const p = lerParametros(new URL(req.url));
    if ('error' in p) return json({ error: p.error }, 400);

    await sb.from('scoped_api_tokens')
      .update({ last_used_at: new Date().toISOString(), usage_count: (chave.usage_count || 0) + 1 })
      .eq('id', chave.id);

    // Empresas que a chave alcança: a dela; com o âmbito de grupo, também as que estão abaixo.
    let orgs = [org];
    if (((chave.scopes as string[] | null) ?? []).includes(ESCOPO_GRUPO)) {
      const hierarquia = await lerTudo<{ parent_org_id: string | null; child_org_id: string | null }>(
        () => sb.from('anew_hierarchy').select('parent_org_id, child_org_id').order('id'), 'hierarquia');
      orgs = organizacoesDoGrupo(org, hierarquia);
    }
    if (p.organization) {
      if (!orgs.includes(p.organization)) return json({ error: 'A chave não alcança essa organização.' }, 403);
      orgs = [p.organization];
    }

    const orgsLidas = await lerLote<{ id: string; name: string | null }>(sb.from('anew_organizations').select('id, name').in('id', [...new Set([org, ...orgs])]), 'organizacoes');
    const nomeDaOrg = new Map(orgsLidas.map((o) => [o.id, o.name ?? null]));
    const organization = { id: org, name: nomeDaOrg.get(org) ?? null };

    // 1. Quem entra, com a data que dá o mês.
    type Registo = { entity_id: string | null; organization_id: string | null; created_at: string | null };
    const [orcamentos, clientes, apagar] = await Promise.all([
      lerTudo<OrcamentoLido & { organization_id: string | null }>(() => sb.from('quotes').select('entity_id, organization_id, estado, is_internal, created_at, request_date')
        .in('organization_id', orgs).is('deleted_at', null).order('id'), 'orcamentos'),
      lerTudo<Registo>(() => sb.from('anew_clients').select('entity_id, organization_id, created_at')
        .in('organization_id', orgs).is('deleted_at', null).order('id'), 'clientes'),
      lerTudo<{ entity_id: string | null }>(() => sb.from('data_erasure_requests').select('entity_id')
        .in('organization_id', orgs).neq('status', 'rejected').order('id'), 'apagamentos'),
    ]);
    const idsClientes = new Set(clientes.map((c) => c.entity_id).filter(Boolean) as string[]);
    let datas: Map<string, string | null>;
    let leads: Registo[] = [];
    if (p.filter) {
      datas = pessoasSemAvanco(orcamentos, idsClientes);
    } else {
      leads = await lerTudo<Registo>(() => sb.from('anew_leads')
        .select('entity_id, organization_id, created_at').in('organization_id', orgs).is('deleted_at', null).order('id'), 'leads');
      // Os orçamentos só dão a data a quem já é lead ou cliente destas organizações.
      const daOrg = new Set([...leads, ...clientes].map((x) => x.entity_id).filter(Boolean) as string[]);
      datas = datasPorPessoa([
        ...leads.map((l) => ({ entity_id: l.entity_id, data: l.created_at })),
        ...clientes.map((c) => ({ entity_id: c.entity_id, data: c.created_at })),
        ...orcamentos.filter((o) => o.entity_id && daOrg.has(o.entity_id))
          .map((o) => ({ entity_id: o.entity_id, data: o.request_date ?? o.created_at })),
      ]);
    }
    for (const a of apagar) if (a.entity_id) datas.delete(a.entity_id);
    for (const [id, data] of [...datas]) {
      if (!dentroDoPeriodo(data, p.since, p.until)) datas.delete(id);
      else if (p.type && (idsClientes.has(id) ? 'client' : 'lead') !== p.type) datas.delete(id);
    }

    // A empresa de cada pessoa: a do registo mais recente (cliente, lead ou orçamento).
    const orgDaPessoa = new Map<string, { org: string; quando: number }>();
    for (const r of [
      ...clientes.map((c) => ({ id: c.entity_id, org: c.organization_id, data: c.created_at })),
      ...leads.map((l) => ({ id: l.entity_id, org: l.organization_id, data: l.created_at })),
      ...orcamentos.map((o) => ({ id: o.entity_id, org: o.organization_id, data: o.request_date ?? o.created_at })),
    ]) {
      if (!r.id || !r.org || !datas.has(r.id)) continue;
      const quando = r.data ? Date.parse(r.data) || 0 : 0;
      const atual = orgDaPessoa.get(r.id);
      if (!atual || quando > atual.quando) orgDaPessoa.set(r.id, { org: r.org, quando });
    }

    // Quem saiu pelo link dos convites de agendamento (scheduling_invites.unsubscribed_at, por lead).
    const saidas = await lerTudo<{ lead_id: string }>(() => sb.from('scheduling_invites').select('lead_id')
      .in('organization_id', orgs).not('unsubscribed_at', 'is', null).order('id'), 'convites');

    const ordem = [...datas.keys()].sort();
    const inicio = p.after ? ordem.findIndex((id) => id > p.after!) : 0;
    const resto = inicio < 0 ? [] : ordem.slice(inicio);

    // 2. Os dados de cada pessoa, por lotes, até encher a página. A localidade e os detalhes só se leem
    //    quando são pedidos; o filtro de local aplica-se aqui, lote a lote.
    const filtraLocal = temFiltroDeLocal(p);
    const precisaDeLocal = filtraLocal || p.details;
    type LeadLida = {
      entity_id: string; organization_id: string | null; status: string | null; source: string | null; source_id: string | null;
      campaign_id: string | null; lead_district_id: string | null; tags: string[] | null; locale: string | null;
      last_activity_at: string | null; created_at: string | null; field_values: unknown;
    };
    type ClienteLido = { entity_id: string; status: string | null; tags: string[] | null; last_interaction_at: string | null; origin_source: string | null; origin_campaign_id: string | null; created_at: string | null };
    const porNome = async (tabela: string, idsLidos: (string | null | undefined)[]) => {
      const unicos = [...new Set(idsLidos.filter(Boolean) as string[])];
      if (!unicos.length) return new Map<string, string | null>();
      const linhas = await lerLote<{ id: string; name: string | null }>(sb.from(tabela).select('id, name').in('id', unicos), tabela);
      return new Map(linhas.map((l) => [l.id, l.name ?? null]));
    };

    const contacts: ContactoCampanha[] = [];
    let cursor: string | null = p.after;
    let i = 0;
    while (contacts.length < p.limit && i < resto.length) {
      const ids = resto.slice(i, i + LOTE);
      const [pessoas, emails, telefones, leadsDoLote] = await Promise.all([
        lerLote<PessoaLida>(sb.from('anew_entities').select('id, display_name, first_name, last_name, company_name').in('id', ids), 'pessoas'),
        lerLote<{ entity_id: string; email: string | null; is_primary: boolean | null }>(
          sb.from('anew_entity_emails').select('entity_id, email, is_primary').in('entity_id', ids), 'emails'),
        lerLote<{ entity_id: string; phone_number: string | null; country_code: string | null; is_primary: boolean | null }>(
          sb.from('anew_entity_phones').select('entity_id, phone_number, country_code, is_primary').in('entity_id', ids), 'telefones'),
        saidas.length
          ? lerLote<{ id: string; entity_id: string }>(sb.from('anew_leads').select('id, entity_id').in('id', saidas.map((s) => s.lead_id)).in('entity_id', ids), 'leads removidas')
          : Promise.resolve([]),
      ]);

      // Localidade e detalhes do lote.
      const moradaDe = new Map<string, { city: string | null; district: string | null; postal_code: string | null }>();
      const localDe = new Map<string, Local>();
      const leadDe = new Map<string, LeadLida>();
      const clienteDe = new Map<string, ClienteLido>();
      let distritos = new Map<string, string | null>(), campanhas = new Map<string, string | null>(), origens = new Map<string, string | null>();
      if (precisaDeLocal) {
        const [ligacoes, leadsLidas, clientesLidos] = await Promise.all([
          lerLote<{ entity_id: string; address_id: string | null; is_primary: boolean | null; valid_to: string | null }>(
            sb.from('anew_entity_addresses').select('entity_id, address_id, is_primary, valid_to').in('entity_id', ids), 'moradas das pessoas'),
          lerLote<LeadLida>(sb.from('anew_leads')
            .select('entity_id, organization_id, status, source, source_id, campaign_id, lead_district_id, tags, locale, last_activity_at, created_at, field_values')
            .in('entity_id', ids).in('organization_id', orgs).is('deleted_at', null), 'leads do lote'),
          p.details
            ? lerLote<ClienteLido>(sb.from('anew_clients')
              .select('entity_id, status, tags, last_interaction_at, origin_source, origin_campaign_id, created_at')
              .in('entity_id', ids).in('organization_id', orgs).is('deleted_at', null), 'clientes do lote')
            : Promise.resolve([] as ClienteLido[]),
        ]);
        const maisNovo = <T extends { entity_id: string; created_at: string | null }>(linhas: T[], destino: Map<string, T>) => {
          for (const l of linhas) {
            const atual = destino.get(l.entity_id);
            if (!atual || Date.parse(l.created_at ?? '') > Date.parse(atual.created_at ?? '')) destino.set(l.entity_id, l);
          }
        };
        maisNovo(leadsLidas, leadDe);
        maisNovo(clientesLidos, clienteDe);

        // A morada em vigor de cada pessoa: a principal primeiro.
        const emVigor = ligacoes.filter((l) => l.address_id && (!l.valid_to || Date.parse(l.valid_to) > Date.now()));
        const moradaIdDe = principalPorPessoa(emVigor, (l) => l.address_id);
        const idsMoradas = [...new Set(moradaIdDe.values())];
        const moradas = idsMoradas.length
          ? await lerLote<{ id: string; city: string | null; district: string | null; postal_code: string | null }>(
            sb.from('anew_addresses').select('id, city, district, postal_code').in('id', idsMoradas), 'moradas')
          : [];
        const moradaPorId = new Map(moradas.map((m) => [m.id, m]));
        for (const [pessoa, moradaId] of moradaIdDe) { const m = moradaPorId.get(moradaId); if (m) moradaDe.set(pessoa, m); }

        [distritos, campanhas, origens] = await Promise.all([
          porNome('administrative_divisions', [...leadDe.values()].map((l) => l.lead_district_id)),
          p.details ? porNome('campaigns', [...[...leadDe.values()].map((l) => l.campaign_id), ...[...clienteDe.values()].map((c) => c.origin_campaign_id)]) : Promise.resolve(new Map<string, string | null>()),
          p.details ? porNome('lead_sources', [...leadDe.values()].map((l) => l.source_id)) : Promise.resolve(new Map<string, string | null>()),
        ]);

        // O local de cada pessoa. Os formulários guardam às vezes o distrito ou o concelho como id: troca-se
        // pelo nome (o concelho sobe até ao distrito), para nunca sair um código.
        for (const id of ids) {
          const lead = leadDe.get(id);
          localDe.set(id, localDaPessoa(moradaDe.get(id), lead ? { distrito: lead.lead_district_id ? distritos.get(lead.lead_district_id) : null, field_values: lead.field_values } : null));
        }
        const divisoes = new Map<string, Divisao>();
        let porLer = [...new Set([...localDe.values()].flatMap((l) => [l.city, l.district]).filter(pareceId).map((v) => v.trim().toLowerCase()))];
        for (let ronda = 0; porLer.length && ronda < 4; ronda++) {
          const lidas = await lerLote<Divisao>(sb.from('administrative_divisions').select('id, name, admin_level, parent_id').in('id', porLer), 'divisões');
          for (const d of lidas) divisoes.set(d.id.toLowerCase(), d);
          porLer = [...new Set(lidas.filter((d) => (d.admin_level ?? 1) > 1 && d.parent_id).map((d) => d.parent_id!.toLowerCase()))]
            .filter((pai) => !divisoes.has(pai));
        }
        for (const [id, l] of localDe) localDe.set(id, localLegivel(l, divisoes));
      }

      const porId = new Map(pessoas.map((x) => [x.id, x]));
      const emailDe = principalPorPessoa(emails, (l) => l.email);
      const telDe = principalPorPessoa(telefones, (l) =>
        l.phone_number ? `${l.country_code && !l.phone_number.startsWith('+') ? `${l.country_code} ` : ''}${l.phone_number}`.trim() : null);
      const removidos = new Set(leadsDoLote.map((l) => l.entity_id));
      for (const id of ids) {
        i++;
        cursor = id;
        const pessoa = porId.get(id);
        if (!pessoa) continue;

        let detalhes: DetalhesContacto | null = null;
        if (precisaDeLocal) {
          const lead = leadDe.get(id);
          const local = localDe.get(id) ?? { city: null, district: null, postal_code: null };
          if (filtraLocal && !correspondeLocal(local, p)) continue;
          if (p.details) {
            const cliente = clienteDe.get(id);
            const eCliente = idsClientes.has(id);
            const orgId = orgDaPessoa.get(id)?.org ?? null;
            detalhes = {
              type: eCliente ? 'client' : 'lead',
              organization: orgId ? { id: orgId, name: nomeDaOrg.get(orgId) ?? null } : null,
              date: datas.get(id) ?? null,
              status: (eCliente ? cliente?.status : lead?.status) ?? lead?.status ?? null,
              source: (lead?.source_id ? origens.get(lead.source_id) : null) ?? lead?.source ?? cliente?.origin_source ?? null,
              campaign: campanhas.get(lead?.campaign_id ?? cliente?.origin_campaign_id ?? '') ?? null,
              tags: [...new Set([...(lead?.tags ?? []), ...(cliente?.tags ?? [])])],
              locale: lead?.locale ?? null,
              last_activity_at: lead?.last_activity_at ?? cliente?.last_interaction_at ?? null,
              ...local,
              work_type: tipoDeObra(lead?.field_values),
              work_scope: alcanceDaObra(lead?.field_values),
            };
          }
        }

        const c = montarContacto(pessoa, { email: emailDe.get(id), phone: telDe.get(id), data: datas.get(id) ?? null, removido: removidos.has(id), detalhes });
        if (!c) continue;
        contacts.push(c);
        if (contacts.length >= p.limit) break;
      }
    }
    const fim = i >= resto.length;
    return json({
      ok: true,
      organization,
      ...(orgs.length > 1 || orgs[0] !== org ? { organizations: orgs.map((id) => ({ id, name: nomeDaOrg.get(id) ?? null })) } : {}),
      contacts,
      next_cursor: fim ? null : cursor,
    });
  } catch (e) {
    await captureError(e, { function: 'contactos-campanha' });
    console.error('[contactos-campanha]', e instanceof Error ? e.message : e);
    return json({ error: 'Erro interno.' }, 500);
  }
});

