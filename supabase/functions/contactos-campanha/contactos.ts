// contactos-campanha (base principal, esquema antigo): regras puras, testadas em contactos.vitest.test.ts.
//
// Na base principal não há registo de consentimento RGPD: cada contacto sai com consent: false.
// Quem decide se envia é a plataforma de emails (na Mudelar só envia a quem tem consentimento,
// marcado lá). Só sai o que a plataforma precisa: nome, email, telefone, empresa e mês.

export const ESCOPO_LEITURA = 'contacts.read';
/** Chave de grupo: lê a organização da chave E as que estão abaixo dela na hierarquia (BMLar, Mudelar...). */
export const ESCOPO_GRUPO = 'contacts.read_group';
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
  const ambitos = chave.scopes ?? [];
  if (!ambitos.includes(ESCOPO_LEITURA) && !ambitos.includes(ESCOPO_GRUPO)) return { status: 403, error: `A chave não tem o âmbito ${ESCOPO_LEITURA}.` };
  if (!chave.organization_id) return { status: 403, error: 'A chave não está ligada a nenhuma organização.' };
  return null;
}

export type TipoPessoa = 'lead' | 'client';

export interface Parametros {
  limit: number;
  after: string | null;
  filter: typeof FILTRO_PROPOSTA | null;
  /** Só quem tem a data (a mesma que dá o mês) dentro deste intervalo. ISO; `until` só com dia conta o dia inteiro. */
  since: string | null;
  until: string | null;
  type: TipoPessoa | null;
  /** Localidade, distrito e código postal (prefixo), já normalizados. Vários valores separados por vírgula. */
  city: string[];
  district: string[];
  postalCode: string[];
  /** Uma só empresa, entre as que a chave alcança. */
  organization: string | null;
  /** details=full: junta tipo, empresa, estado, origem, campanha, localidade e datas a cada contacto. */
  details: boolean;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SO_DIA = /^\d{4}-\d{2}-\d{2}$/;
const DATA_ISO = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/;

/** Minúsculas, sem acentos e sem espaços a mais: «São  João» = «sao joao». */
export function normalizar(v: unknown): string {
  return String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

function lerLista(v: string | null, limpar: (x: string) => string = normalizar): string[] {
  return [...new Set((v ?? '').split(',').map(limpar).filter(Boolean))].slice(0, 50);
}

/** Código postal só com algarismos («1000-123» = «1000123»), para comparar por prefixo. */
export const soAlgarismos = (v: unknown): string => String(v ?? '').replace(/\D/g, '');

function lerData(v: string | null, fimDoDia: boolean): string | null | { error: string } {
  if (v === null || v === '') return null;
  if (!DATA_ISO.test(v) || Number.isNaN(Date.parse(v))) return { error: 'since e until têm de ser datas ISO (2025-12-01 ou 2025-12-01T00:00:00Z).' };
  if (SO_DIA.test(v)) return fimDoDia ? `${v}T23:59:59.999Z` : `${v}T00:00:00.000Z`;
  return new Date(v).toISOString();
}

export function lerParametros(url: URL): Parametros | { error: string } {
  const q = url.searchParams;
  const l = q.get('limit');
  let limit = LIMITE_POR_OMISSAO;
  if (l !== null && l !== '') {
    const n = Number(l);
    if (!Number.isInteger(n) || n < 1) return { error: 'limit tem de ser um número inteiro positivo.' };
    limit = Math.min(n, LIMITE_MAXIMO);
  }
  const after = q.get('after') || null;
  if (after && !UUID.test(after)) return { error: 'after tem de ser o next_cursor da página anterior.' };
  const f = q.get('filter') || null;
  if (f && f !== FILTRO_PROPOSTA) return { error: `filter só aceita «${FILTRO_PROPOSTA}».` };

  const since = lerData(q.get('since'), false);
  if (since && typeof since === 'object') return since;
  const until = lerData(q.get('until'), true);
  if (until && typeof until === 'object') return until;
  if (since && until && Date.parse(since as string) > Date.parse(until as string)) return { error: 'since tem de ser anterior a until.' };

  const type = q.get('type') || null;
  if (type && type !== 'lead' && type !== 'client') return { error: 'type só aceita «lead» ou «client».' };

  const organization = q.get('organization') || null;
  if (organization && !UUID.test(organization)) return { error: 'organization tem de ser o id de uma empresa.' };

  const details = q.get('details') || null;
  if (details && details !== 'full') return { error: 'details só aceita «full».' };

  return {
    limit, after, filter: f as Parametros['filter'],
    since: since as string | null, until: until as string | null,
    type: type as TipoPessoa | null,
    city: lerLista(q.get('city')),
    district: lerLista(q.get('district')),
    postalCode: lerLista(q.get('postal_code'), soAlgarismos),
    organization: organization ? organization.toLowerCase() : null,
    details: details === 'full',
  };
}

/** A data está dentro do intervalo pedido? Sem data só passa quando não se pediu intervalo. */
export function dentroDoPeriodo(data: string | null, since: string | null, until: string | null): boolean {
  if (!since && !until) return true;
  const t = data ? Date.parse(data) : NaN;
  if (Number.isNaN(t)) return false;
  return (!since || t >= Date.parse(since)) && (!until || t <= Date.parse(until));
}

/** A organização da chave e todas as que estão abaixo dela (filhas, netas...), sem repetir. */
export function organizacoesDoGrupo(raiz: string, hierarquia: readonly { parent_org_id: string | null; child_org_id: string | null }[]): string[] {
  const filhas = new Map<string, string[]>();
  for (const h of hierarquia) {
    if (!h.parent_org_id || !h.child_org_id) continue;
    filhas.set(h.parent_org_id, [...(filhas.get(h.parent_org_id) ?? []), h.child_org_id]);
  }
  const vistas = new Set<string>([raiz]);
  const fila = [raiz];
  while (fila.length) for (const f of filhas.get(fila.shift()!) ?? []) if (!vistas.has(f)) { vistas.add(f); fila.push(f); }
  return [...vistas];
}

export interface Local { city: string | null; district: string | null; postal_code: string | null }

const CHAVES_LOCALIDADE = ['city', 'po_localidade', 'localidade', 'cidade'];
const CHAVES_POSTAL = ['postal_code', 'po_codigo_postal', 'codigo_postal'];

/**
 * Onde a pessoa está: a morada principal da ficha; o que lá faltar vem da lead (distrito escolhido no
 * formulário e os campos de localidade/código postal preenchidos).
 */
export function localDaPessoa(
  morada: { city?: string | null; district?: string | null; postal_code?: string | null } | null | undefined,
  lead: { distrito?: string | null; field_values?: unknown } | null | undefined,
): Local {
  const campos = (lead?.field_values && typeof lead.field_values === 'object' ? lead.field_values : {}) as Record<string, unknown>;
  const doCampo = (chaves: string[]) => { for (const k of chaves) { const v = texto(campos[k]); if (v) return v; } return null; };
  return {
    city: texto(morada?.city) ?? doCampo(CHAVES_LOCALIDADE),
    district: texto(morada?.district) ?? texto(lead?.distrito),
    postal_code: texto(morada?.postal_code) ?? doCampo(CHAVES_POSTAL),
  };
}

const ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Um id (uuid) em vez de um nome: os formulários do site guardam o distrito ou o concelho assim. */
export const pareceId = (v: unknown): v is string => typeof v === 'string' && ID_RE.test(v.trim());

export interface Divisao { id: string; name: string | null; admin_level: number | null; parent_id: string | null }

/**
 * Troca os ids de divisões administrativas pelo nome. Nível 1 = distrito; nível 2 ou mais = concelho, que sobe
 * pelos pais até ao distrito (e, se faltar a localidade, dá-lhe o nome do concelho). Id desconhecido sai null:
 * nunca se devolve um código.
 */
export function localLegivel(local: Local, divisoes: ReadonlyMap<string, Divisao>): Local {
  const achar = (v: string) => divisoes.get(v.trim().toLowerCase());
  const distritoDe = (d: Divisao | undefined): string | null => {
    let n = d;
    for (let passo = 0; n && (n.admin_level ?? 1) > 1 && passo < 5; passo++) n = n.parent_id ? achar(n.parent_id) : undefined;
    return n && (n.admin_level ?? 1) <= 1 ? n.name : null;
  };
  let { city, district } = local;
  if (pareceId(district)) {
    const d = achar(district);
    district = distritoDe(d);
    if (d && (d.admin_level ?? 1) > 1 && (!city || pareceId(city))) city = d.name;
  }
  if (pareceId(city)) {
    const c = achar(city);
    city = c?.name ?? null;
    if (c && !district) district = distritoDe(c);
  }
  return { ...local, city, district };
}

// O que a pessoa quer fazer (Casa de Banho, Cozinha, Serviços de Limpezas…) e o alcance (Remodelação completa,
// Parcial, Instalação nova, Substituição…). Chaves pela ordem de preferência; na produção, a 1/12/2026:
// po_area_remodelar 7690 leads, po_tipo_remodelacao 657, po_tipo_servico 651, po_servico 97.
const CHAVES_OBRA = ['po_area_remodelar', 'area_remodelar', 'po_servico', 'servico', 'po_tipo_obra', 'tipo_obra', 'po_trabalho', 'po_area'];
const CHAVES_ALCANCE = ['po_tipo_remodelacao', 'tipo_remodelacao', 'po_tipo_servico', 'tipo_servico'];

const comPrimeiraMaiuscula = (s: string) => s.charAt(0).toLocaleUpperCase('pt-PT') + s.slice(1);

function campoDoFormulario(fieldValues: unknown, chaves: readonly string[]): string | null {
  const campos = (fieldValues && typeof fieldValues === 'object' ? fieldValues : {}) as Record<string, unknown>;
  for (const k of chaves) {
    const v = campos[k];
    const lista = (Array.isArray(v) ? v : [v])
      .map((x) => (typeof x === 'string' || typeof x === 'number' ? String(x).replace(/\s+/g, ' ').trim() : ''))
      .filter((x) => x && !pareceId(x))
      .map(comPrimeiraMaiuscula);
    if (lista.length) return [...new Set(lista)].join(', ');
  }
  return null;
}

/** O tipo de obra ou serviço que a pessoa escolheu no formulário (campos da lead). Ids ficam de fora. */
export const tipoDeObra = (fieldValues: unknown): string | null => campoDoFormulario(fieldValues, CHAVES_OBRA);

/** O alcance da obra escolhido no formulário (ex.: «Remodelação completa», «Substituição»). */
export const alcanceDaObra = (fieldValues: unknown): string | null => campoDoFormulario(fieldValues, CHAVES_ALCANCE);

export const temFiltroDeLocal = (p: Pick<Parametros, 'city' | 'district' | 'postalCode'>): boolean =>
  p.city.length > 0 || p.district.length > 0 || p.postalCode.length > 0;

/** Todos os filtros de local pedidos têm de bater; dentro de cada um basta um dos valores. */
export function correspondeLocal(local: Local, p: Pick<Parametros, 'city' | 'district' | 'postalCode'>): boolean {
  if (p.city.length && !p.city.includes(normalizar(local.city))) return false;
  if (p.district.length && !p.district.includes(normalizar(local.district))) return false;
  if (p.postalCode.length) {
    const cp = soAlgarismos(local.postal_code);
    if (!cp || !p.postalCode.some((prefixo) => cp.startsWith(prefixo))) return false;
  }
  return true;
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
  /** Só com details=full. */
  details?: DetalhesContacto;
}

/** O que details=full junta. Sem notas, morada da rua, NIF nem valores: nada disso é preciso para enviar emails. */
export interface DetalhesContacto {
  type: TipoPessoa;
  organization: { id: string; name: string | null } | null;
  date: string | null;
  status: string | null;
  source: string | null;
  campaign: string | null;
  tags: string[];
  locale: string | null;
  last_activity_at: string | null;
  city: string | null;
  district: string | null;
  postal_code: string | null;
  /** Tipo de obra ou serviço escolhido no formulário (ex.: «Cozinha»), quando a lead o tem. */
  work_type: string | null;
  /** Alcance escolhido no formulário (ex.: «Remodelação completa», «Substituição»), quando a lead o tem. */
  work_scope: string | null;
}

function texto(v: unknown): string | null { return typeof v === 'string' && v.trim() ? v.trim() : null; }

const PARTICULAS = new Set(['da', 'das', 'de', 'do', 'dos', 'e', 'd']);
const comMaiuscula = (s: string) => s.replace(/(^|[-'’])(\p{L})(\p{L}*)/gu, (_, sep, a, resto) => `${sep}${a.toUpperCase()}${resto.toLowerCase()}`);

/**
 * O nome como se escreve no início de um email: «MARIA DA SILVA» ou «maria da silva» → «Maria da Silva».
 * Só mexe nas palavras todas em maiúsculas (com 2 ou mais letras) ou todas em minúsculas; as que já têm
 * maiúsculas e minúsculas ficam como estão (McDonald, DiCaprio). Partículas em minúsculas, menos a primeira.
 */
export function nomeArrumado(nome: string | null): string | null {
  if (!nome) return nome;
  return nome.trim().split(/\s+/).map((w, i) => {
    const letras = w.replace(/[^\p{L}]/gu, '');
    if (!letras) return w;
    const maius = letras === letras.toUpperCase() && letras !== letras.toLowerCase();
    const minus = letras === letras.toLowerCase() && letras !== letras.toUpperCase();
    if (!(maius && letras.length >= 2) && !minus) return w;
    if (i > 0 && PARTICULAS.has(w.toLowerCase())) return w.toLowerCase();
    return comMaiuscula(w);
  }).join(' ');
}

/** O contacto para a plataforma, ou null sem email válido. */
export function montarContacto(
  p: PessoaLida,
  extras: { email?: string | null; phone?: string | null; data?: string | null; removido?: boolean; detalhes?: DetalhesContacto | null },
): ContactoCampanha | null {
  const email = emailValido(extras.email);
  if (!email) return null;
  return {
    external_id: p.id,
    name: nomeArrumado(texto(p.display_name) ?? texto([p.first_name, p.last_name].filter(Boolean).join(' '))),
    email,
    phone: texto(extras.phone),
    company: texto(p.company_name),
    project: null,
    month: mesPorExtenso(extras.data ?? null),
    consent: false,
    ...(extras.removido ? { unsubscribed: true as const } : {}),
    ...(extras.detalhes ? { details: extras.detalhes } : {}),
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
