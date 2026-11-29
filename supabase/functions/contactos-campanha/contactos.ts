// contactos-campanha (base principal, esquema antigo): regras puras, testadas em contactos.vitest.test.ts.
//
// Na base principal não há registo de consentimento RGPD: cada contacto sai com consent: false.
// Quem decide se envia é a plataforma de emails (na Mudelar só envia a quem tem consentimento,
// marcado lá). Só sai o que a plataforma precisa: nome, email, telefone, empresa e mês.

export const ESCOPO_LEITURA = 'contacts.read';
export const LIMITE_POR_OMISSAO = 500;
export const LIMITE_MAXIMO = 500;
export const FILTRO_PROPOSTA = 'proposta_sem_avanco';

export interface ChaveLida {
  id: string;
  organization_id: string | null;
  is_active: boolean;
  expires_at: string | null;
  scopes: string[] | null;
}

/** null = a chave serve. Senão, o código HTTP e a mensagem (iguais para chave inexistente, desligada ou expirada). */
export function problemaDaChave(chave: ChaveLida | null, agora: Date): { status: number; error: string } | null {
  if (!chave || !chave.is_active) return { status: 401, error: 'Chave inválida ou desligada.' };
  if (chave.expires_at && new Date(chave.expires_at).getTime() <= agora.getTime()) return { status: 401, error: 'Chave inválida ou desligada.' };
  if (!(chave.scopes ?? []).includes(ESCOPO_LEITURA)) return { status: 403, error: `A chave não tem o âmbito ${ESCOPO_LEITURA}.` };
  if (!chave.organization_id) return { status: 403, error: 'A chave não está ligada a nenhuma organização.' };
  return null;
}

export interface Parametros { limit: number; after: string | null; filter: typeof FILTRO_PROPOSTA | null }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function lerParametros(url: URL): Parametros | { error: string } {
  const l = url.searchParams.get('limit');
  let limit = LIMITE_POR_OMISSAO;
  if (l !== null && l !== '') {
    const n = Number(l);
    if (!Number.isInteger(n) || n < 1) return { error: 'limit tem de ser um número inteiro positivo.' };
    limit = Math.min(n, LIMITE_MAXIMO);
  }
  const after = url.searchParams.get('after') || null;
  if (after && !UUID.test(after)) return { error: 'after tem de ser o next_cursor da página anterior.' };
  const f = url.searchParams.get('filter') || null;
  if (f && f !== FILTRO_PROPOSTA) return { error: `filter só aceita «${FILTRO_PROPOSTA}».` };
  return { limit, after, filter: f as Parametros['filter'] };
}

export interface OrcamentoLido {
  entity_id: string | null;
  estado: string | null;
  is_internal: boolean | null;
  created_at: string | null;
  request_date: string | null;
}

/** Orçamentos que contam como «recebeu proposta» (enviados ao cliente, e depois recusados ou perdidos). */
const ESTADOS_PROPOSTA = new Set(['enviado', 'rejeitado', 'perdido']);
const quando = (o: { created_at: string | null; request_date?: string | null }) => o.request_date ?? o.created_at ?? null;
const maisRecente = (a: string | null, b: string | null) => (!a ? b : !b ? a : Date.parse(b) > Date.parse(a) ? b : a);

/**
 * Quem recebeu proposta e não avançou: tem um orçamento enviado, recusado ou perdido (não interno), nenhum
 * aceite, e não é cliente. Devolve cada pessoa com a data da proposta mais recente (para o mês).
 */
export function pessoasSemAvanco(orcamentos: readonly OrcamentoLido[], clientes: ReadonlySet<string>): Map<string, string | null> {
  const aceites = new Set<string>();
  const datas = new Map<string, string | null>();
  for (const o of orcamentos) {
    if (!o.entity_id) continue;
    if (o.estado === 'aceite') aceites.add(o.entity_id);
    if (ESTADOS_PROPOSTA.has(o.estado ?? '') && !o.is_internal) datas.set(o.entity_id, maisRecente(datas.get(o.entity_id) ?? null, quando(o)));
  }
  for (const id of [...datas.keys()]) if (aceites.has(id) || clientes.has(id)) datas.delete(id);
  return datas;
}

/** A data mais recente de cada pessoa (orçamento, ou a criação da lead/cliente). */
export function datasPorPessoa(linhas: readonly { entity_id: string | null; data: string | null }[]): Map<string, string | null> {
  const m = new Map<string, string | null>();
  for (const l of linhas) if (l.entity_id) m.set(l.entity_id, maisRecente(m.get(l.entity_id) ?? null, l.data));
  return m;
}

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** O mês, por extenso e em Lisboa («novembro»). */
export function mesPorExtenso(iso: string | null): string | null {
  if (!iso || Number.isNaN(Date.parse(iso))) return null;
  const m = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Lisbon', month: 'numeric' }).format(new Date(iso)));
  return MESES[m - 1] ?? null;
}

export function emailValido(v: unknown): string | null {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return s.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s) ? s : null;
}

export interface PessoaLida {
  id: string;
  display_name: string | null;
  first_name: string | null;
  last_name: string | null;
  company_name: string | null;
}

export interface ContactoCampanha {
  external_id: string;
  name: string | null;
  email: string;
  phone: string | null;
  company: string | null;
  project: null;
  month: string | null;
  consent: false;
  unsubscribed?: true;
}

const texto = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** O contacto para a plataforma, ou null sem email válido. */
export function montarContacto(
  p: PessoaLida,
  extras: { email?: string | null; phone?: string | null; data?: string | null; removido?: boolean },
): ContactoCampanha | null {
  const email = emailValido(extras.email);
  if (!email) return null;
  return {
    external_id: p.id,
    name: texto(p.display_name) ?? texto([p.first_name, p.last_name].filter(Boolean).join(' ')),
    email,
    phone: texto(extras.phone),
    company: texto(p.company_name),
    project: null,
    month: mesPorExtenso(extras.data ?? null),
    consent: false,
    ...(extras.removido ? { unsubscribed: true as const } : {}),
  };
}

/** O primeiro de cada pessoa: o principal, senão o primeiro que aparece. */
export function principalPorPessoa<T extends { entity_id: string; is_primary: boolean | null }>(linhas: readonly T[], valor: (l: T) => string | null) {
  const m = new Map<string, string>();
  for (const l of [...linhas].sort((a, b) => Number(!!b.is_primary) - Number(!!a.is_primary))) {
    const v = valor(l);
    if (v && !m.has(l.entity_id)) m.set(l.entity_id, v);
  }
  return m;
}
