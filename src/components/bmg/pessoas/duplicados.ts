// BMG-Services (CRM → Pessoas, 23/12): as contas puras dos «Possíveis duplicados» — cruzar os pares da base (só ids) com as pessoas
// lidas, os motivos em palavras, quem fica por omissão, as linhas da comparação e o que se manda gravar. As escolhas guardam-se pela
// pessoa (a/b) e só no fim passam a «fica»/«sai»: trocar quem fica nunca troca o significado de uma escolha.
import { normalizar, normalizarTelefone, textoPortal, type PessoaBmg } from "./pessoasBmg";

/* ------------------------------------------------------------------ contrato ------------------------------------------------------------------ */

export type MotivoDuplicado = "telefone" | "nome_igual" | "nome_parecido";
export type Impedimento = "portal" | "permissao";
export interface ParLido {
  a: string;
  b: string;
  motivos: MotivoDuplicado[];
  forca: "forte" | "provavel";
  pode_juntar: boolean;
  impedimento: Impedimento | null;
}
export interface DuplicadosLidos { total: number; pares: ParLido[] }

export const CAMPOS_JUNTAR = ["nome", "email", "telefone", "entidade", "cargo", "notas"] as const;
export type CampoJuntar = (typeof CAMPOS_JUNTAR)[number];
export type FicaSai = "fica" | "sai";
export type CamposJuntar = Record<Exclude<CampoJuntar, "notas">, FicaSai> & { notas: FicaSai | "ambas" };
export interface JuntarPessoas { fica_id: string; sai_id: string; campos: CamposJuntar }
export interface ResultadoJuntar { ok: boolean; id: string; juntada_id: string; ligacoes: number; registos: number; portal_movido: boolean }

/* ------------------------------------------------------------------ os pares ------------------------------------------------------------------ */

export type Lado = "a" | "b";
export const outroLado = (l: Lado): Lado => (l === "a" ? "b" : "a");

/** Um par com as duas pessoas já lidas. */
export interface Par {
  /** A mesma para (a, b) e (b, a). */
  chave: string;
  a: PessoaBmg;
  b: PessoaBmg;
  motivos: MotivoDuplicado[];
  podeJuntar: boolean;
  impedimento: Impedimento | null;
}
export const chavePar = (a: string, b: string) => [a, b].sort().join("|");

/** Os pares a mostrar: só com as duas pessoas na lista, sem repetidos, os fortes primeiro (dentro de cada grupo, a ordem da base). */
export function cruzarPares(lidos: readonly ParLido[], pessoas: readonly PessoaBmg[]): Par[] {
  const porId = new Map(pessoas.map((p) => [p.id, p]));
  const vistos = new Set<string>();
  const r: { forte: boolean; par: Par }[] = [];
  for (const x of lidos) {
    const a = porId.get(x.a), b = porId.get(x.b), chave = chavePar(x.a, x.b);
    if (!a || !b || a === b || vistos.has(chave)) continue;
    vistos.add(chave);
    r.push({ forte: x.forca === "forte", par: { chave, a, b, motivos: x.motivos ?? [], podeJuntar: !!x.pode_juntar, impedimento: x.impedimento ?? null } });
  }
  return [...r.filter((x) => x.forte), ...r.filter((x) => !x.forte)].map((x) => x.par);
}

const TEXTO_MOTIVO: Record<MotivoDuplicado, string> = { telefone: "Mesmo telefone", nome_igual: "Mesmo nome", nome_parecido: "Nome parecido" };
/** Os motivos em palavras (um motivo que o ecrã não conhece não se mostra). */
export const textosMotivos = (ms: readonly MotivoDuplicado[]): string[] => ms.map((m) => TEXTO_MOTIVO[m]).filter(Boolean);

export const textoAviso = (n: number) => (n === 1 ? "1 possível duplicado" : `${n} possíveis duplicados`);

/** Porque não se pode juntar (null: pode). */
export function textoImpedimento(par: Pick<Par, "podeJuntar" | "impedimento">): string | null {
  if (par.impedimento === "portal") return "As duas têm acesso ao portal. Revogue primeiro um dos acessos no Portal do cliente.";
  if (par.impedimento === "permissao") return "Falta-lhe permissão para mexer nas leads, nos edifícios ou no portal ligados a estas pessoas.";
  return par.podeJuntar ? null : "Estas duas pessoas não se podem juntar.";
}

/* ------------------------------------------------------------------ omissões ------------------------------------------------------------------ */

/** Tem acesso ao portal em vigor (convidado, ativo ou suspenso; revogado já não conta). */
export const portalEmVigor = (p: PessoaBmg) => !!p.portal && p.portal.estado !== "revogado";

/** Quem fica por omissão: a que tem o portal em vigor; senão, a que tem mais ligações + contactos registados; empate, a primeira. */
export function quemFica(a: PessoaBmg, b: PessoaBmg): Lado {
  if (portalEmVigor(a) !== portalEmVigor(b)) return portalEmVigor(a) ? "a" : "b";
  const peso = (p: PessoaBmg) => p.ligacoes.length + p.nRegistos;
  return peso(b) > peso(a) ? "b" : "a";
}

/** O valor de um campo: de uma das pessoas ou (só nas notas) os dois. */
export type Escolha = Lado | "ambas";
export type Escolhas = Record<CampoJuntar, Escolha>;

const valor = (p: PessoaBmg, k: CampoJuntar): string => (p[k] ?? "").trim();
/** O mesmo valor: o telefone pelos dígitos e o email sem contar maiúsculas; o resto, tal como está escrito. */
function iguais(k: CampoJuntar, x: string, y: string): boolean {
  if (x === y) return true;
  if (k === "email") return normalizar(x) === normalizar(y);
  if (k === "telefone") { const n = normalizarTelefone(x); return !!n && n === normalizarTelefone(y); }
  return false;
}

/** Os campos que se perguntam: os dois preenchidos e diferentes (com um vazio, fica o preenchido). */
export function perguntar(k: CampoJuntar, a: PessoaBmg, b: PessoaBmg): boolean {
  const x = valor(a, k), y = valor(b, k);
  return !!x && !!y && !iguais(k, x, y);
}

/** Por omissão: o valor de quem fica, ou o da outra se esse estiver vazio; duas notas diferentes ficam ambas. */
export function escolhasPorOmissao(a: PessoaBmg, b: PessoaBmg, fica: Lado): Escolhas {
  const [f, s] = fica === "a" ? [a, b] : [b, a];
  return Object.fromEntries(CAMPOS_JUNTAR.map((k) => [
    k, k === "notas" && perguntar(k, a, b) ? "ambas" : !valor(f, k) && valor(s, k) ? outroLado(fica) : fica,
  ])) as Escolhas;
}

/** O pedido de gravação: as escolhas por pessoa passam a «fica»/«sai». */
export function pedidoJuntar(a: PessoaBmg, b: PessoaBmg, fica: Lado, e: Escolhas): JuntarPessoas {
  const campos = Object.fromEntries(CAMPOS_JUNTAR.map((k) => [k, e[k] === "ambas" ? "ambas" : e[k] === fica ? "fica" : "sai"])) as CamposJuntar;
  return { fica_id: (fica === "a" ? a : b).id, sai_id: (fica === "a" ? b : a).id, campos };
}

/* ------------------------------------------------------------------ a comparação ------------------------------------------------------------------ */

const ROTULO: Record<CampoJuntar, string> = { nome: "Nome", email: "Email", telefone: "Telefone", entidade: "Entidade", cargo: "Cargo", notas: "Notas" };

export type LinhaComparacao =
  | { tipo: "campo"; k: CampoJuntar; rotulo: string; a: string; b: string; perguntar: boolean }
  | { tipo: "facto"; k: "ligacoes" | "registos" | "portal"; rotulo: string; a: string; b: string };

function textoLigacoes(p: PessoaBmg): string {
  const de = (t: "lead" | "edificio") => p.ligacoes.filter((l) => l.tipo === t).map((l) => l.nome);
  const leads = de("lead"), edificios = de("edificio");
  return [
    leads.length ? `${leads.length === 1 ? "1 lead" : `${leads.length} leads`}: ${leads.join(", ")}` : null,
    edificios.length ? `${edificios.length === 1 ? "1 edifício" : `${edificios.length} edifícios`}: ${edificios.join(", ")}` : null,
  ].filter(Boolean).join(" · ") || "Sem ligações";
}

/** As linhas lado a lado. O portal só aparece a quem o pode ler; o nome só quando é preciso escolher (já está no topo). */
export function linhasComparacao(a: PessoaBmg, b: PessoaBmg, portalLido: boolean): LinhaComparacao[] {
  const linhas: LinhaComparacao[] = CAMPOS_JUNTAR
    .map((k) => ({ tipo: "campo" as const, k, rotulo: ROTULO[k], a: valor(a, k), b: valor(b, k), perguntar: perguntar(k, a, b) }))
    .filter((l) => l.k !== "nome" || l.perguntar);
  linhas.push(
    { tipo: "facto", k: "ligacoes", rotulo: "Leads e edifícios", a: textoLigacoes(a), b: textoLigacoes(b) },
    { tipo: "facto", k: "registos", rotulo: "Contactos registados", a: String(a.nRegistos), b: String(b.nRegistos) },
  );
  if (portalLido) {
    linhas.push({ tipo: "facto", k: "portal", rotulo: "Acesso ao portal", a: textoPortal(a, true)?.texto ?? "", b: textoPortal(b, true)?.texto ?? "" });
  }
  return linhas;
}
