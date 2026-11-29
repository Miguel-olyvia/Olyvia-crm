// contactos-campanha (base principal, esquema antigo): a lista de contactos para a campanha de email, SÓ DE LEITURA.
//
// Quem chama: a plataforma de emails do Grupo BMLAR (rodrigokelux/BMlar---emails-e-criativos), servidor a servidor.
// Sem CORS: não é para ser chamada de um browser.
//
//   GET /functions/v1/contactos-campanha?limit=200&after=<next_cursor>&filter=proposta_sem_avanco
//   X-API-Key: <chave de scoped_api_tokens com o âmbito contacts.read>
//
// Regras
//   - Chave ativa, não expirada, com o âmbito contacts.read. A organização vem da chave (uma chave por marca).
//     A service_role só existe aqui dentro.
//   - Pessoas = as leads e os clientes da organização, não apagados, com email válido (anew_entity_emails).
//     Fica de fora quem tem um pedido de apagamento RGPD que não foi recusado.
//   - filter=proposta_sem_avanco: só quem tem um orçamento enviado, recusado ou perdido (não interno), nenhum
//     aceite, e não é cliente.
//   - Esta base não regista consentimento: consent é sempre false. A plataforma decide (na Mudelar só envia a
//     quem tem o consentimento marcado lá). Quem saiu pelo link dos convites de agendamento vem com unsubscribed.
//   - Devolve nome, email, telefone, empresa e o mês (da proposta mais recente, ou da criação). Nada de notas,
//     moradas, NIF ou valores. Páginas por ordem do id; next_cursor = null na última.
//   - Limite: 60 pedidos por minuto por IP e por chave. Cada pedido conta em usage_count.
//
// Os nomes dos campos são os que a plataforma aceita em POST /api/v1/contacts.
// A versão da base RH (com consentimento e negócios) está no ramo feat/api-contactos-campanha.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.80.0';
import { initSentry, captureError } from '../_shared/sentry.ts';
import { checkRateLimit, getClientIp, rateLimitResponse, recordRateLimitAttempt } from '../_shared/rateLimit.ts';
import {
  type ChaveLida,
  type ContactoCampanha,
  type OrcamentoLido,
  type PessoaLida,
  datasPorPessoa,
  lerParametros,
  montarContacto,
  pessoasSemAvanco,
  principalPorPessoa,
  problemaDaChave,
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

    const { data: orgLida } = await sb.from('anew_organizations').select('id, name').eq('id', org).maybeSingle();
    const organization = { id: org, name: (orgLida?.name as string | undefined) ?? null };

    // 1. Quem entra, com a data que dá o mês.
    const [orcamentos, clientes, apagar] = await Promise.all([
      lerTudo<OrcamentoLido>(() => sb.from('quotes').select('entity_id, estado, is_internal, created_at, request_date')
        .eq('organization_id', org).is('deleted_at', null).order('id'), 'orcamentos'),
      lerTudo<{ entity_id: string | null; created_at: string | null }>(() => sb.from('anew_clients').select('entity_id, created_at')
        .eq('organization_id', org).is('deleted_at', null).order('id'), 'clientes'),
      lerTudo<{ entity_id: string | null }>(() => sb.from('data_erasure_requests').select('entity_id')
        .eq('organization_id', org).neq('status', 'rejected').order('id'), 'apagamentos'),
    ]);
    const idsClientes = new Set(clientes.map((c) => c.entity_id).filter(Boolean) as string[]);
    let datas: Map<string, string | null>;
    if (p.filter) {
      datas = pessoasSemAvanco(orcamentos, idsClientes);
    } else {
      const leads = await lerTudo<{ entity_id: string | null; created_at: string | null }>(() => sb.from('anew_leads')
        .select('entity_id, created_at').eq('organization_id', org).is('deleted_at', null).order('id'), 'leads');
      // Os orçamentos só dão a data a quem já é lead ou cliente desta organização.
      const daOrg = new Set([...leads, ...clientes].map((x) => x.entity_id).filter(Boolean) as string[]);
      datas = datasPorPessoa([
        ...leads.map((l) => ({ entity_id: l.entity_id, data: l.created_at })),
        ...clientes.map((c) => ({ entity_id: c.entity_id, data: c.created_at })),
        ...orcamentos.filter((o) => o.entity_id && daOrg.has(o.entity_id))
          .map((o) => ({ entity_id: o.entity_id, data: o.request_date ?? o.created_at })),
      ]);
    }
    for (const a of apagar) if (a.entity_id) datas.delete(a.entity_id);

    // Quem saiu pelo link dos convites de agendamento (scheduling_invites.unsubscribed_at, por lead).
    const saidas = await lerTudo<{ lead_id: string }>(() => sb.from('scheduling_invites').select('lead_id')
      .eq('organization_id', org).not('unsubscribed_at', 'is', null).order('id'), 'convites');

    const ordem = [...datas.keys()].sort();
    const inicio = p.after ? ordem.findIndex((id) => id > p.after!) : 0;
    const resto = inicio < 0 ? [] : ordem.slice(inicio);

    // 2. Os dados de cada pessoa, por lotes, até encher a página.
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
        const c = montarContacto(pessoa, { email: emailDe.get(id), phone: telDe.get(id), data: datas.get(id) ?? null, removido: removidos.has(id) });
        if (!c) continue;
        contacts.push(c);
        if (contacts.length >= p.limit) break;
      }
    }
    const fim = i >= resto.length;
    return json({ ok: true, organization, contacts, next_cursor: fim ? null : cursor });
  } catch (e) {
    await captureError(e, { function: 'contactos-campanha' });
    console.error('[contactos-campanha]', e instanceof Error ? e.message : e);
    return json({ error: 'Erro interno.' }, 500);
  }
});

