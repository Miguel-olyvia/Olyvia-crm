// BMG-Services (CRM → Pessoas, redesenho 22/12): as contas puras da vista «A contactar» do ecrã «Pessoas» das empresas BMG — o
// próximo passo de cada pessoa, a fila por dia (Europe/Lisbon), a temperatura pelo último contacto, os filtros (com contagens), o
// estado no URL, as vistas guardadas (localStorage) e a ação rápida por registar (sessionStorage). Nada aqui lê nem escreve na base:
// tudo parte da leitura de bmg_ler_pessoas já adaptada (PessoaBmg).
// Regras (aprovadas):
//  - o passo vem do registo MAIS RECENTE (proximo_passo/proximo_em); se esse registo não tem próximo passo, não há passo (não se
//    recorre a registos anteriores); só sem nenhum registo se usa a «próxima ação» da lead (p.proximo);
//  - a fila: «Em atraso» (dia < hoje), «Hoje», «Esta semana» (de amanhã a domingo, semana seg–dom); sem data vai para «Sem data»;
//  - temperatura: quente ≤ 14 dias, morno 15–30, frio > 30; sem último contacto é «Sem registo» (neutro, nunca frio).
import { diaLisboa } from "./diaLisboa";
import {
  DIAS_SEM_CONTACTO, INFLUENCIAS, PAPEIS, comoInfluencia, normalizar, passaPesquisa,
  type Influencia, type Ligacao, type Papel, type PessoaBmg, type RegistoLido,
} from "./pessoasBmg";

/* ------------------------------------------------------------------ dias (AAAA-MM-DD) ------------------------------------------------------------------ */

const RE_DIA = /^(\d{4})-(\d{2})-(\d{2})/;
const DIA_MS = 86_400_000;

/** O dia (AAAA-MM-DD) de uma data guardada: um dia puro fica igual; um instante conta-se em Europe/Lisbon. */
export function diaDe(v: string | null | undefined): string | null {
  if (!v) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : diaLisboa(d);
}
const utc = (dia: string): number => {
  const m = RE_DIA.exec(dia);
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : NaN;
};
/** Soma n dias a um dia AAAA-MM-DD (sem horas nem fusos). */
export function somarDias(dia: string, n: number): string {
  return new Date(utc(dia) + n * DIA_MS).toISOString().slice(0, 10);
}
/** Dias entre dois dias (b − a). */
export const diasEntre = (a: string, b: string): number => Math.round((utc(b) - utc(a)) / DIA_MS);
/** 0 = domingo … 6 = sábado. */
const diaSemana = (dia: string) => new Date(utc(dia)).getUTCDay();
/** O domingo da semana (seg–dom) deste dia; ao domingo é o próprio dia. */
export const fimDaSemana = (hoje: string): string => somarDias(hoje, (7 - diaSemana(hoje)) % 7);

const SEMANA_CURTA = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

/** O marcador de prazo da linha da fila: «há 3 d», «Hoje», «Amanhã», «Qui 24» (esta semana) ou «05/01». */
export function marcadorPrazo(dia: string, hoje: string): string {
  const n = diasEntre(hoje, dia);
  if (n < 0) return `há ${-n} d`;
  if (n === 0) return "Hoje";
  if (n === 1) return "Amanhã";
  if (dia <= fimDaSemana(hoje)) return `${SEMANA_CURTA[diaSemana(dia)]} ${Number(dia.slice(8, 10))}`;
  return `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;
}
/** O prazo por extenso: «em atraso há 3 dias», «hoje», «amanhã», «daqui a 5 dias». */
export function prazoExtenso(dia: string, hoje: string): string {
  const n = diasEntre(hoje, dia);
  if (n < 0) return n === -1 ? "em atraso há 1 dia" : `em atraso há ${-n} dias`;
  if (n === 0) return "hoje";
  if (n === 1) return "amanhã";
  return `daqui a ${n} dias`;
}

/* ------------------------------------------------------------------ o próximo passo ------------------------------------------------------------------ */

export interface SobrePasso { tipo: "lead" | "edificio"; id: string; nome: string }
export interface Passo {
  texto: string;
  /** O dia do passo (AAAA-MM-DD) ou null (sem data). */
  em: string | null;
  origem: "registo" | "lead";
  /** A lead ou o edifício do registo (pelas ligações da pessoa). */
  sobre: SobrePasso | null;
  /** O registo de onde veio (origem «registo»). */
  registoId: string | null;
  /** Quem registou (origem «registo»). */
  por: string | null;
}

/** A lead/edifício de um registo, pelo nome que tem nas ligações da pessoa. */
export function sobreRegisto(r: Pick<RegistoLido, "oportunidade_id" | "edificio_id">, ligacoes: readonly Ligacao[]): SobrePasso | null {
  const alvo = r.oportunidade_id ? { tipo: "lead" as const, id: r.oportunidade_id } : r.edificio_id ? { tipo: "edificio" as const, id: r.edificio_id } : null;
  if (!alvo) return null;
  const l = ligacoes.find((x) => x.tipo === alvo.tipo && x.id === alvo.id);
  return { ...alvo, nome: l?.nome ?? (alvo.tipo === "lead" ? "Lead" : "Edifício") };
}

const tempo = (iso: string) => { const t = new Date(iso).getTime(); return Number.isNaN(t) ? -Infinity : t; };

/** O registo mais recente (a leitura já os dá por esta ordem; o mais recente pela data em caso de dúvida). */
export function registoMaisRecente(rs: readonly RegistoLido[]): RegistoLido | null {
  let m: RegistoLido | null = null;
  for (const r of rs) if (!m || tempo(r.em) > tempo(m.em)) m = r;
  return m;
}

/**
 * O próximo passo da pessoa. Do registo mais recente, se tiver próximo passo ou data; esse registo sem próximo passo = «feito» (sem
 * passo). Sem nenhum registo, a «próxima ação» da lead (que o formulário da lead grava como data; se não for uma data, é o texto).
 */
export function passoDe(p: Pick<PessoaBmg, "registos" | "proximo" | "ligacoes">): Passo | null {
  const r = registoMaisRecente(p.registos ?? []);
  if (r) {
    const texto = r.proximo_passo?.trim() || "";
    const em = diaDe(r.proximo_em);
    if (!texto && !em) return null;
    return { texto: texto || "Voltar a contactar", em, origem: "registo", sobre: sobreRegisto(r, p.ligacoes), registoId: r.id, por: r.por_nome?.trim() || null };
  }
  const prox = p.proximo?.trim();
  if (!prox) return null;
  const m = /^\d{4}-\d{2}-\d{2}$/.exec(prox.slice(0, 10));
  const dia = m && !Number.isNaN(utc(prox)) ? prox.slice(0, 10) : null;
  return { texto: dia ? "Próxima ação da lead" : prox, em: dia, origem: "lead", sobre: null, registoId: null, por: null };
}

/* ------------------------------------------------------------------ a fila ------------------------------------------------------------------ */

export type GrupoFila = "atraso" | "hoje" | "semana" | "semData";
export const GRUPOS_FILA: readonly { k: GrupoFila; titulo: string }[] = [
  { k: "atraso", titulo: "Em atraso" }, { k: "hoje", titulo: "Hoje" }, { k: "semana", titulo: "Esta semana" }, { k: "semData", titulo: "Sem data" },
];
export interface ItemFila { pessoa: PessoaBmg; passo: Passo; grupo: GrupoFila }
export type Fila = Record<GrupoFila, ItemFila[]>;

/** O grupo de um dia (null: depois de domingo desta semana — não entra na fila). */
export function grupoDoDia(dia: string | null, hoje: string): GrupoFila | null {
  if (!dia) return "semData";
  if (dia < hoje) return "atraso";
  if (dia === hoje) return "hoje";
  return dia <= fimDaSemana(hoje) ? "semana" : null;
}

/** A fila «A contactar»: cada grupo pela data (a mais antiga primeiro), e pelo nome no mesmo dia. */
export function filaContactar(ps: readonly PessoaBmg[], agora: Date): Fila {
  const hoje = diaLisboa(agora);
  const fila: Fila = { atraso: [], hoje: [], semana: [], semData: [] };
  for (const pessoa of ps) {
    const passo = passoDe(pessoa);
    if (!passo) continue;
    const grupo = grupoDoDia(passo.em, hoje);
    if (grupo) fila[grupo].push({ pessoa, passo, grupo });
  }
  const ordem = (a: ItemFila, b: ItemFila) => (a.passo.em ?? "").localeCompare(b.passo.em ?? "") || a.pessoa.nome.localeCompare(b.pessoa.nome, "pt");
  for (const g of Object.keys(fila) as GrupoFila[]) fila[g].sort(ordem);
  return fila;
}
/** Quantas pessoas estão em «A contactar» (as datadas: em atraso, hoje e esta semana). */
export const totalFila = (f: Fila) => f.atraso.length + f.hoje.length + f.semana.length;

/* ------------------------------------------------------------------ temperatura ------------------------------------------------------------------ */

export type Temperatura = "quente" | "morno" | "frio" | "sem";
export const DIAS_QUENTE = 14;
export const TEMPERATURAS: readonly { k: Temperatura; rotulo: string }[] = [
  { k: "quente", rotulo: "Quente" }, { k: "morno", rotulo: "Morno" }, { k: "frio", rotulo: "Frio" }, { k: "sem", rotulo: "Sem registo" },
];
export const rotuloTemperatura = (t: Temperatura) => TEMPERATURAS.find((x) => x.k === t)!.rotulo;
const comoTemperatura = (x: unknown): Temperatura | null => (TEMPERATURAS.some((t) => t.k === x) ? (x as Temperatura) : null);

/** Pelo último contacto: quente ≤ 14 dias, morno 15–30, frio > 30 (o mesmo dia 30 dos avisos); sem data, «sem». */
/** Dias de calendário (Europe/Lisbon) desde o último contacto — os mesmos dias da fila; null sem data válida. */
export function diasDesdeContacto(iso: string | null | undefined, agora: Date): number | null {
  const dia = diaDe(iso);
  return dia ? Math.max(0, diasEntre(dia, diaLisboa(agora))) : null;
}
/** «hoje», «há 1 dia», «há 12 dias» (dias de calendário em Lisboa). */
export function textoHaDias(iso: string | null | undefined, agora: Date): string | null {
  const n = diasDesdeContacto(iso, agora);
  return n == null ? null : n === 0 ? "hoje" : n === 1 ? "há 1 dia" : `há ${n} dias`;
}

/** Pelo último contacto, em dias de calendário de Lisboa: quente ≤ 14, morno 15–30, frio > 30 (o dia 30 dos avisos); sem data, «sem». */
export function temperatura(p: Pick<PessoaBmg, "ultimoContacto">, agora: Date): Temperatura {
  const n = diasDesdeContacto(p.ultimoContacto, agora);
  if (n == null) return "sem";
  return n <= DIAS_QUENTE ? "quente" : n <= DIAS_SEM_CONTACTO ? "morno" : "frio";
}

/** «Morno · último contacto há 18 dias»; «Sem registo de contacto». */
export function textoTemperatura(p: Pick<PessoaBmg, "ultimoContacto">, agora: Date): string {
  const t = temperatura(p, agora);
  if (t === "sem") return "Sem registo de contacto";
  return `${rotuloTemperatura(t)} · último contacto ${textoHaDias(p.ultimoContacto, agora)}`;
}

/* ------------------------------------------------------------------ filtros ------------------------------------------------------------------ */

export type Vista = "contactar" | "todas";
export const comoVista = (x: unknown): Vista | null => (x === "contactar" || x === "todas" ? x : null);

export interface Filtros {
  texto: string;
  papel: Papel | null;
  influencia: Influencia | null;
  /** A ligação: «lead:<id>» ou «edificio:<id>». */
  ligacao: string | null;
  /** A entidade (como se escreve; compara-se normalizada). */
  entidade: string | null;
  temperatura: Temperatura | null;
}
export const FILTROS_VAZIOS: Filtros = { texto: "", papel: null, influencia: null, ligacao: null, entidade: null, temperatura: null };
type ChaveFiltro = Exclude<keyof Filtros, "texto">;
export const CHAVES_FILTRO: readonly ChaveFiltro[] = ["papel", "influencia", "ligacao", "entidade", "temperatura"];

const comoPapelOuNull = (x: unknown): Papel | null => (PAPEIS.some((p) => p.k === x) ? (x as Papel) : null);
export const chaveLigacao = (l: Pick<Ligacao, "tipo" | "id">) => `${l.tipo}:${l.id}`;

/** A pessoa cumpre os filtros (menos `ignorar`, para as contagens de cada opção). */
export function passaFiltros(p: PessoaBmg, f: Filtros, agora: Date, ignorar?: ChaveFiltro): boolean {
  if (ignorar !== "papel" && f.papel && p.papel !== f.papel) return false;
  if (ignorar !== "influencia" && f.influencia && !p.ligacoes.some((l) => l.influencia === f.influencia)) return false;
  if (ignorar !== "ligacao" && f.ligacao && !p.ligacoes.some((l) => chaveLigacao(l) === f.ligacao)) return false;
  if (ignorar !== "entidade" && f.entidade) {
    const e = normalizar(f.entidade);
    if (!p.entidades.some((x) => normalizar(x) === e)) return false;
  }
  if (ignorar !== "temperatura" && f.temperatura && temperatura(p, agora) !== f.temperatura) return false;
  return passaPesquisa(p, f.texto);
}
export const filtrar = (ps: readonly PessoaBmg[], f: Filtros, agora: Date) => ps.filter((p) => passaFiltros(p, f, agora));

/** Quantos filtros estão ativos (a pesquisa conta como um). */
export const nFiltros = (f: Filtros) => CHAVES_FILTRO.filter((k) => !!f[k]).length + (f.texto.trim() ? 1 : 0);

export interface Opcao<T extends string = string> { valor: T; rotulo: string; n: number }
export interface OpcoesFiltros {
  papel: Opcao<Papel>[];
  influencia: Opcao<Influencia>[];
  ligacao: Opcao[];
  entidade: Opcao[];
  temperatura: Opcao<Temperatura>[];
}

/** As opções de cada filtro com quantas pessoas ficam (com os OUTROS filtros aplicados). Só as que têm alguém, ou a escolhida. */
export function opcoesFiltros(ps: readonly PessoaBmg[], f: Filtros, agora: Date): OpcoesFiltros {
  const base = (k: ChaveFiltro) => ps.filter((p) => passaFiltros(p, f, agora, k));
  const manter = <T extends string>(k: ChaveFiltro, xs: Opcao<T>[]) => xs.filter((o) => o.n > 0 || f[k] === o.valor);

  const bPapel = base("papel");
  const papel = manter("papel", PAPEIS.map((x) => ({ valor: x.k, rotulo: x.plural, n: bPapel.filter((p) => p.papel === x.k).length })));
  const bInf = base("influencia");
  const influencia = manter("influencia", INFLUENCIAS.map((x) => ({ valor: x.k, rotulo: x.rotulo, n: bInf.filter((p) => p.ligacoes.some((l) => l.influencia === x.k)).length })));

  const todasLig = new Map<string, string>();
  const todasEnt = new Map<string, string>();
  for (const p of ps) {
    for (const l of p.ligacoes) if (!todasLig.has(chaveLigacao(l))) todasLig.set(chaveLigacao(l), `${l.tipo === "lead" ? "Lead" : "Edifício"} · ${l.nome}`);
    for (const e of p.entidades) { const k = normalizar(e); if (k && !todasEnt.has(k)) todasEnt.set(k, e); }
  }
  const bLig = base("ligacao");
  const ligacao = manter("ligacao", [...todasLig].map(([valor, rotulo]) => ({ valor, rotulo, n: bLig.filter((p) => p.ligacoes.some((l) => chaveLigacao(l) === valor)).length }))
    .sort((a, b) => a.rotulo.localeCompare(b.rotulo, "pt")));
  const bEnt = base("entidade");
  const entSel = f.entidade ? normalizar(f.entidade) : null;
  const entidade = [...todasEnt].map(([k, rotulo]) => ({ valor: rotulo, rotulo, n: bEnt.filter((p) => p.entidades.some((e) => normalizar(e) === k)).length, k }))
    .filter((o) => o.n > 0 || o.k === entSel).map(({ k: _k, ...o }) => o).sort((a, b) => a.rotulo.localeCompare(b.rotulo, "pt"));
  const bTemp = base("temperatura");
  const temperatura_ = manter("temperatura", TEMPERATURAS.map((x) => ({ valor: x.k, rotulo: x.rotulo, n: bTemp.filter((p) => temperatura(p, agora) === x.k).length })));
  return { papel, influencia, ligacao, entidade, temperatura: temperatura_ };
}

/* ------------------------------------------------------------------ estado no URL ------------------------------------------------------------------ */

export const PARAM = { texto: "q", papel: "papel", influencia: "inf", ligacao: "lig", entidade: "ent", temperatura: "temp", vista: "vista", pessoa: "pessoa", grupo: "grupo" } as const;

export function filtrosDoUrl(sp: URLSearchParams): Filtros {
  return {
    texto: sp.get(PARAM.texto) ?? "",
    papel: comoPapelOuNull(sp.get(PARAM.papel)),
    influencia: comoInfluencia(sp.get(PARAM.influencia)),
    ligacao: /^(lead|edificio):.+/.test(sp.get(PARAM.ligacao) ?? "") ? sp.get(PARAM.ligacao) : null,
    entidade: sp.get(PARAM.entidade)?.trim() || null,
    temperatura: comoTemperatura(sp.get(PARAM.temperatura)),
  };
}
/** Uma cópia dos parâmetros com estes filtros (os vazios saem). */
export function filtrosParaUrl(f: Filtros, sp: URLSearchParams): URLSearchParams {
  const n = new URLSearchParams(sp);
  const por = (k: string, v: string | null) => { if (v) n.set(k, v); else n.delete(k); };
  por(PARAM.texto, f.texto || null);
  por(PARAM.papel, f.papel);
  por(PARAM.influencia, f.influencia);
  por(PARAM.ligacao, f.ligacao);
  por(PARAM.entidade, f.entidade);
  por(PARAM.temperatura, f.temperatura);
  return n;
}
export const comoGrupo = (x: unknown): Exclude<GrupoFila, "semData"> | null => (x === "atraso" || x === "hoje" || x === "semana" ? x : null);

/** A vista por omissão: «A contactar» com algo em atraso ou para hoje; senão a última usada; senão «Todas». */
export function vistaPorOmissao(f: Fila, ultima: Vista | null): Vista {
  if (f.atraso.length + f.hoje.length > 0) return "contactar";
  return ultima ?? "todas";
}

/* ------------------------------------------------------------------ armazenamento (local/session) ------------------------------------------------------------------ */

type Armazem = Pick<Storage, "getItem" | "setItem" | "removeItem">;
/** O armazém do navegador, ou null (sem window ou bloqueado). */
export function armazem(tipo: "local" | "session"): Armazem | null {
  try { return typeof window === "undefined" ? null : tipo === "local" ? window.localStorage : window.sessionStorage; } catch { return null; }
}
function ler(st: Armazem | null, chave: string): unknown {
  try { const t = st?.getItem(chave); return t ? JSON.parse(t) : null; } catch { return null; }
}
function escrever(st: Armazem | null, chave: string, v: unknown): void {
  try { if (v == null) st?.removeItem(chave); else st?.setItem(chave, JSON.stringify(v)); } catch { /* cheio ou bloqueado: fica só em memória */ }
}

export const chaveUltimaVista = (org: string | null) => `bmg-pessoas:ultima-vista:${org ?? "-"}`;
export const lerUltimaVista = (st: Armazem | null, org: string | null): Vista | null => comoVista(ler(st, chaveUltimaVista(org)));
export const guardarUltimaVista = (st: Armazem | null, org: string | null, v: Vista) => escrever(st, chaveUltimaVista(org), v);

export interface VistaGuardada { nome: string; filtros: Filtros; vista: Vista }
/** As vistas guardadas são de cada utilizador em cada empresa. */
export const chaveVistas = (utilizador: string | null, org: string | null) => `bmg-pessoas:vistas:${utilizador ?? "-"}:${org ?? "-"}`;

function comoFiltros(x: unknown): Filtros {
  const o = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const s = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);
  return {
    texto: typeof o.texto === "string" ? o.texto : "",
    papel: comoPapelOuNull(o.papel), influencia: comoInfluencia(o.influencia),
    ligacao: /^(lead|edificio):.+/.test(s(o.ligacao) ?? "") ? s(o.ligacao) : null,
    entidade: s(o.entidade), temperatura: comoTemperatura(o.temperatura),
  };
}
/** As vistas guardadas (um JSON estragado ou com outro formato dá lista vazia / salta as entradas más). */
export function lerVistas(st: Armazem | null, chave: string): VistaGuardada[] {
  const v = ler(st, chave);
  if (!Array.isArray(v)) return [];
  return v.flatMap((x): VistaGuardada[] => {
    if (!x || typeof x !== "object") return [];
    const o = x as Record<string, unknown>;
    const nome = typeof o.nome === "string" ? o.nome.trim() : "";
    return nome ? [{ nome, filtros: comoFiltros(o.filtros), vista: comoVista(o.vista) ?? "todas" }] : [];
  });
}
/** Guarda (com o mesmo nome, substitui) e devolve a lista nova. */
export function guardarVista(st: Armazem | null, chave: string, v: VistaGuardada): VistaGuardada[] {
  const nome = v.nome.trim();
  if (!nome) return lerVistas(st, chave);
  const lista = [...lerVistas(st, chave).filter((x) => normalizar(x.nome) !== normalizar(nome)), { ...v, nome }];
  escrever(st, chave, lista);
  return lista;
}
export function apagarVista(st: Armazem | null, chave: string, nome: string): VistaGuardada[] {
  const lista = lerVistas(st, chave).filter((x) => normalizar(x.nome) !== normalizar(nome));
  escrever(st, chave, lista);
  return lista;
}

/* ------------------------------------------------------------------ ação rápida por registar ------------------------------------------------------------------ */

export type CanalRapido = "telefone" | "whatsapp" | "email";
export interface AcaoPendente {
  pessoaId: string;
  canal: CanalRapido;
  hora: number;
  /** A barra «Como correu?» já se mostrou e foi fechada (Esc / abriu o registo): não volta a aparecer para esta ação. */
  perguntada?: boolean;
}
export const CHAVE_ACAO = "bmg-pessoas:acao-pendente";
/** Depois disto a ação já não se pergunta (o «Como correu?» é para o momento). */
export const VALIDADE_ACAO_MS = 12 * 60 * 60 * 1000;

export function lerAcao(st: Armazem | null, agora: number): AcaoPendente | null {
  const o = ler(st, CHAVE_ACAO) as Partial<AcaoPendente> | null;
  if (!o || typeof o.pessoaId !== "string" || typeof o.hora !== "number" || !["telefone", "whatsapp", "email"].includes(o.canal as string)) return null;
  if (agora - o.hora > VALIDADE_ACAO_MS || o.hora - agora > 60_000) return null;
  return { pessoaId: o.pessoaId, canal: o.canal as CanalRapido, hora: o.hora, ...(o.perguntada === true ? { perguntada: true } : {}) };
}
export const guardarAcao = (st: Armazem | null, a: AcaoPendente) => escrever(st, CHAVE_ACAO, a);
export const limparAcao = (st: Armazem | null) => escrever(st, CHAVE_ACAO, null);

/* ------------------------------------------------------------------ ligações rápidas ------------------------------------------------------------------ */

/** O primeiro número de um campo de telefone: corta no 1.º separador («/», «;», «,» ou «ext»), ex.: «912 345 678 / 213 000 000». */
export function primeiroNumero(t: string | null | undefined): string {
  return (t ?? "").split(/[/;,]|ext/i)[0]!.trim();
}
/** tel: com «+» e os dígitos do primeiro número; null sem dígitos. */
export function hrefTel(t: string | null | undefined): string | null {
  const n = primeiroNumero(t);
  const d = n.replace(/\D/g, "");
  if (!d) return null;
  return `tel:${n.startsWith("+") ? "+" : ""}${d}`;
}
/**
 * wa.me para o primeiro número: 9 dígitos começados por 9 (telemóvel português) → 351…; internacional com «+» ou «00» e 11–15
 * dígitos → esses dígitos. Tudo o resto (fixos, números curtos ou ambíguos): null.
 */
export function hrefWhatsapp(t: string | null | undefined): string | null {
  const n = primeiroNumero(t);
  const d = n.replace(/\D/g, "");
  if (n.startsWith("+") || d.startsWith("00")) {
    const i = n.startsWith("+") ? d : d.slice(2);
    return i.length >= 11 && i.length <= 15 ? `https://wa.me/${i}` : null;
  }
  return /^9\d{8}$/.test(d) ? `https://wa.me/351${d}` : null;
}
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** O email serve para mailto: (forma simples, sem espaços). */
export const emailValido = (e: string | null | undefined): e is string => !!e && EMAIL.test(e.trim());
/** mailto: com o endereço codificado; null se o email não for válido. */
export const hrefEmail = (e: string | null | undefined): string | null => (emailValido(e) ? `mailto:${encodeURIComponent(e.trim())}` : null);
