// contactos-campanha: a lista de contactos para uma campanha de email, SÓ DE LEITURA.
//
// Quem chama: a plataforma de emails do Grupo BMLAR (rodrigokelux/BMlar---emails-e-criativos),
// servidor a servidor. Não há CORS: não é para ser chamada de um browser.
//
//   GET /functions/v1/contactos-campanha?limit=500&after=<next_cursor>&filter=proposta_sem_avanco
//   X-API-Key: <chave de scoped_api_tokens com o âmbito contacts.read>
//
// Regras
//   - A chave tem de estar ativa, não expirada e ter o âmbito contacts.read (criada em
//     Configurações Técnicas › Tokens de API, só com esse âmbito). A organização vem da chave:
//     uma chave por marca. Nunca se usa a service_role fora desta função.
//   - Só pessoas da organização da chave, não apagadas, com email válido e com consentimento
//     RGPD registado (anew_entities.gdpr_consented_at). Fica de fora quem tem um pedido de
//     apagamento RGPD que não foi recusado.
//   - filter=proposta_sem_avanco: só quem tem um negócio na fase Negócio (proposta) ainda aberto,
//     ou perdido nessa fase ou depois do orçamento. Negócios anulados não contam.
//   - Devolve só nome, email, telefone, empresa, obra e mês (do negócio mais recente) e o
//     consentimento. Páginas de até 500, por ordem do id; next_cursor = null na última.
//   - A resposta leva a organização da chave ({ id, name }), para a plataforma saber a marca.
//   - Limite: 60 pedidos por minuto por IP e por chave. Cada pedido conta em usage_count.
//
// Os campos têm os nomes que a plataforma aceita em POST /api/v1/contacts (external_id, name,
// email, phone, company, project, month, consent), para os gravar sem tradução.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.80.0';
import { initSentry, captureError } from '../_shared/sentry.ts';
import { checkRateLimit, getClientIp, rateLimitResponse, recordRateLimitAttempt } from '../_shared/rateLimit.ts';
import {
  type ChaveLida,
  type ContactoCampanha,
  type NegocioLido,
  type PessoaLida,
  lerParametros,
  montarContacto,
  negocioDaPessoa,
  problemaDaChave,
} from './contactos.ts';

initSentry();

const BUCKET_IP = 'contactos-campanha-ip';
const BUCKET_CHAVE = 'contactos-campanha-chave';
const PEDIDOS_POR_MINUTO = 60;
/** Pessoas lidas de cada vez (os .in() seguintes levam estes ids no endereço). */
const LOTE = 200;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

type Resultado<T> = { data: T | null; error: { message?: string } | null };
// deno-lint-ignore no-explicit-any
type Cliente = any;

async function lerTudo<T>(q: PromiseLike<Resultado<T[]>>, onde: string): Promise<T[]> {
  const { data, error } = await q;
  if (error) throw new Error(`${onde}: ${error.message ?? 'erro'}`);
  return data ?? [];
}

/** O primeiro de cada pessoa: o principal, senão o mais antigo. */
function principalPorPessoa<T extends { entity_id: string; is_primary: boolean | null }>(linhas: T[], valor: (l: T) => string | null) {
  const m = new Map<string, string>();
  for (const l of [...linhas].sort((a, b) => Number(!!b.is_primary) - Number(!!a.is_primary))) {
    const v = valor(l);
    if (v && !m.has(l.entity_id)) m.set(l.entity_id, v);
  }
  return m;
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

    const contacts: ContactoCampanha[] = [];
    let cursor = p.after;
    let fim = false;
    // Lê por lotes até encher a página. O cursor é o id da última pessoa VISTA (mesmo que fique de fora).
    while (contacts.length < p.limit) {
      let q = sb.from('anew_entities')
        .select('id, display_name, first_name, last_name, email, phone, extra, gdpr_consented_at')
        .eq('organization_id', org)
        .is('deleted_at', null)
        .not('gdpr_consented_at', 'is', null)
        .order('id', { ascending: true })
        .limit(LOTE);
      if (cursor) q = q.gt('id', cursor);
      const pessoas = await lerTudo<PessoaLida>(q, 'pessoas');
      if (!pessoas.length) { fim = true; break; }
      const ids = pessoas.map((x) => x.id);

      const [apagar, negocios, emails, telefones] = await Promise.all([
        lerTudo<{ entity_id: string }>(
          sb.from('data_erasure_requests').select('entity_id').in('entity_id', ids).neq('status', 'rejected'), 'apagamentos'),
        lerTudo<NegocioLido>(
          sb.from('negocios').select('entity_id, fase, estado, fase_perda, anulado_em, linha, servico_pedido, pedido_em, created_at')
            .eq('organization_id', org).in('entity_id', ids).is('deleted_at', null), 'negocios'),
        lerTudo<{ entity_id: string; email: string | null; is_primary: boolean | null }>(
          sb.from('anew_entity_emails').select('entity_id, email, is_primary').in('entity_id', ids), 'emails'),
        lerTudo<{ entity_id: string; phone_number: string | null; country_code: string | null; is_primary: boolean | null }>(
          sb.from('anew_entity_phones').select('entity_id, phone_number, country_code, is_primary').in('entity_id', ids), 'telefones'),
      ]);
      const aApagar = new Set(apagar.map((a) => a.entity_id));
      const emailDe = principalPorPessoa(emails, (l) => l.email);
      const telDe = principalPorPessoa(telefones, (l) =>
        l.phone_number ? `${l.country_code && !l.phone_number.startsWith('+') ? `${l.country_code} ` : ''}${l.phone_number}`.trim() : null);
      const negsDe = new Map<string, NegocioLido[]>();
      for (const n of negocios) negsDe.set(n.entity_id, [...(negsDe.get(n.entity_id) ?? []), n]);

      for (const pessoa of pessoas) {
        cursor = pessoa.id;
        if (aApagar.has(pessoa.id)) continue;
        const negocio = negocioDaPessoa(negsDe.get(pessoa.id) ?? [], p.filter);
        if (p.filter && !negocio) continue;
        const c = montarContacto(pessoa, { email: emailDe.get(pessoa.id), phone: telDe.get(pessoa.id) }, negocio);
        if (!c) continue;
        contacts.push(c);
        if (contacts.length >= p.limit) break;
      }
      if (pessoas.length < LOTE && cursor === pessoas[pessoas.length - 1].id) { fim = true; break; }
    }

    return json({ ok: true, organization, contacts, next_cursor: fim ? null : cursor });
  } catch (e) {
    await captureError(e, { function: 'contactos-campanha' });
    console.error('[contactos-campanha]', e instanceof Error ? e.message : e);
    return json({ error: 'Erro interno.' }, 500);
  }
});
