// contactos-campanha: regras puras (sem base de dados), testadas em contactos.vitest.test.ts.
//
// A chave, o filtro «proposta sem avanço», o email e o contacto que se devolve.
// Só sai o que a plataforma de emails precisa: nome, email, telefone, empresa,
// obra, mês e consentimento. Nada de NIF, moradas, notas ou valores.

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

/** Lê ?limit, ?after e ?filter. Devolve o erro em texto se algum vier mal. */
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

export interface NegocioLido {
  entity_id: string;
  fase: number | null;
  estado: string | null;
  fase_perda: string | null;
  anulado_em: string | null;
  linha: string | null;
  servico_pedido: string | null;
  pedido_em: string | null;
  created_at: string | null;
}

const FASE_PROPOSTA = 3;
const PERDA_DEPOIS_DA_PROPOSTA = new Set(['orcamento', 'proposta', 'contrato']);

/** Recebeu proposta e não avançou: na fase Negócio (proposta) ainda aberto, ou perdido nessa fase ou depois de receber o orçamento. */
export function semAvancoDepoisDaProposta(n: NegocioLido): boolean {
  if (n.anulado_em) return false;
  if (n.estado === 'aberto') return n.fase === FASE_PROPOSTA;
  if (n.estado === 'perdido') return n.fase === FASE_PROPOSTA || PERDA_DEPOIS_DA_PROPOSTA.has(n.fase_perda ?? '');
  return false;
}

const quando = (n: NegocioLido) => Date.parse(n.pedido_em ?? n.created_at ?? '') || 0;

/** O negócio que dá a obra e o mês: o mais recente (só os sem avanço, se o filtro estiver ligado). Nunca um anulado. */
export function negocioDaPessoa(negs: readonly NegocioLido[], filtro: Parametros['filter']): NegocioLido | null {
  const bons = negs.filter((n) => !n.anulado_em && (!filtro || semAvancoDepoisDaProposta(n)));
  if (!bons.length) return null;
  return [...bons].sort((a, b) => quando(b) - quando(a))[0];
}

const LINHA: Record<string, string> = { wc: 'casa de banho', coz: 'cozinha', geral: 'remodelação' };

/** A obra, em minúsculas, para a frase do email («a sua [obra]»). */
export function obraDoNegocio(n: NegocioLido | null): string | null {
  if (!n) return null;
  const s = (n.servico_pedido ?? '').trim();
  if (s && !/^por definir$/i.test(s)) return s.charAt(0).toLowerCase() + s.slice(1);
  return n.linha ? LINHA[n.linha] ?? null : null;
}

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/** O mês do pedido, por extenso e em Lisboa («novembro»). */
export function mesDoNegocio(n: NegocioLido | null): string | null {
  if (!n) return null;
  const iso = n.pedido_em ?? n.created_at;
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
  email: string | null;
  phone: string | null;
  extra: Record<string, unknown> | null;
  gdpr_consented_at: string | null;
}

export interface ContactoCampanha {
  external_id: string;
  name: string | null;
  email: string;
  phone: string | null;
  company: string | null;
  project: string | null;
  month: string | null;
  consent: true;
  consent_at: string;
}

const texto = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** O contacto para a plataforma, ou null se não tiver email válido ou consentimento. */
export function montarContacto(
  p: PessoaLida,
  extras: { email?: string | null; phone?: string | null },
  negocio: NegocioLido | null,
): ContactoCampanha | null {
  const email = emailValido(p.email) ?? emailValido(extras.email);
  if (!email || !p.gdpr_consented_at) return null;
  const nome = texto(p.display_name) ?? texto([p.first_name, p.last_name].filter(Boolean).join(' '));
  return {
    external_id: p.id,
    name: nome,
    email,
    phone: texto(p.phone) ?? texto(extras.phone),
    company: texto(p.extra?.company_name),
    project: obraDoNegocio(negocio),
    month: mesDoNegocio(negocio),
    consent: true,
    consent_at: p.gdpr_consented_at,
  };
}
