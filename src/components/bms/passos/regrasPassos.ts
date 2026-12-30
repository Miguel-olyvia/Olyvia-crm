// Os passos de um serviço (30/12/2026): o que se faz, por ordem, com o aviso, o material e as fotos de cada um. Servem às rotinas (cada
// tarefa traz os da sua rotina) e às situações do guia do posto. Puro, com testes.

export interface FotoBms { caminho: string; legenda?: string }
export interface Passo { id: string; texto: string; aviso?: string; material?: string; fotos?: FotoBms[] }
/** Os passos marcados numa tarefa, pelo id, com a hora. */
export type Feitos = Record<string, { em: string }>;

// os mesmos limites da base (bmg_beta_passos_validos)
export const MAX_PASSOS = 60, MAX_FOTOS_PASSO = 12, MAX_TEXTO = 800, MAX_AVISO = 400, MAX_MATERIAL = 300;

const limpo = (v: unknown, max: number): string => (typeof v === "string" ? v.replace(/[^\S\n]+/g, " ").trim().slice(0, max) : "");
const objeto = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

export function lerFotos(v: unknown): FotoBms[] {
  if (!Array.isArray(v)) return [];
  return v.flatMap((f) => { const caminho = objeto(f) ? limpo(f.caminho, 300) : "", legenda = objeto(f) ? limpo(f.legenda, 200) : ""; return caminho ? [{ caminho, ...(legenda ? { legenda } : {}) }] : []; }).slice(0, MAX_FOTOS_PASSO);
}
/** O que vem da base ou de um guia antigo (onde um passo era só uma frase), sem nada vazio e com ids que não se repetem. */
export function lerPassos(v: unknown, max = MAX_PASSOS): Passo[] {
  const vistos = new Set<string>(), l: Passo[] = [];
  for (const x of Array.isArray(v) ? v.slice(0, max) : []) {
    const o = typeof x === "string" ? { texto: x } : objeto(x) ? x : {}, texto = limpo(o.texto, MAX_TEXTO), aviso = limpo((o as Partial<Passo>).aviso, MAX_AVISO), material = limpo((o as Partial<Passo>).material, MAX_MATERIAL), fotos = lerFotos((o as Partial<Passo>).fotos);
    if (!texto) continue;
    const pedido = limpo((o as Partial<Passo>).id, 40), id = pedido && !vistos.has(pedido) ? pedido : idLivre(vistos);
    vistos.add(id); l.push({ id, texto, ...(aviso ? { aviso } : {}), ...(material ? { material } : {}), ...(fotos.length ? { fotos } : {}) });
  }
  return l;
}
function idLivre(ha: ReadonlySet<string>): string { let n = ha.size + 1; while (ha.has(`p${n}`)) n++; return `p${n}`; }
export const novoPasso = (l: readonly Passo[], texto = ""): Passo => ({ id: idLivre(new Set(l.map((p) => p.id))), texto });

export const mudarPasso = (l: readonly Passo[], id: string, x: Partial<Passo>): Passo[] => l.map((p) => (p.id === id ? { ...p, ...x } : p));
export const tirarPasso = (l: readonly Passo[], id: string): Passo[] => l.filter((p) => p.id !== id);
/** Sobe (-1) ou desce (1) um lugar. */
export function moverPasso(l: readonly Passo[], id: string, d: -1 | 1): Passo[] {
  const i = l.findIndex((p) => p.id === id), j = i + d, n = [...l];
  if (i < 0 || j < 0 || j >= n.length) return n;
  [n[i], n[j]] = [n[j]!, n[i]!];
  return n;
}
/** Uma lista colada de um papel: cada linha é um passo. A primeira fica onde se colou e as outras vêm a seguir. */
export function colarPassos(l: readonly Passo[], id: string, colado: string): Passo[] | null {
  const linhas = colado.split(/\r?\n/).map((x) => x.replace(/^\s*(?:[-•–*]|\d+[.)])\s*/, "").trim()).filter(Boolean), i = l.findIndex((p) => p.id === id);
  if (linhas.length < 2 || i < 0) return null;
  const n = mudarPasso(l, id, { texto: [l[i]!.texto.trim(), linhas[0]].filter(Boolean).join(" ") });
  linhas.slice(1).forEach((texto, k) => n.splice(i + 1 + k, 0, novoPasso(n, texto)));
  return n.slice(0, MAX_PASSOS);
}
/** O que impede de gravar. Um passo todo vazio não conta: sai sozinho. */
export function erroPassos(l: readonly Passo[]): string | null {
  const i = l.findIndex((p) => !p.texto.trim() && (p.aviso?.trim() || p.material?.trim() || p.fotos?.length));
  return i >= 0 ? `Falta escrever o que se faz no passo ${i + 1}.` : null;
}

export interface Progresso { feitos: number; total: number; faltam: number }
export function progresso(l: readonly Passo[], feitos: Feitos): Progresso { const n = l.filter((p) => feitos[p.id]).length; return { feitos: n, total: l.length, faltam: l.length - n }; }
export const textoFaltam = (n: number): string | null => (n > 0 ? (n === 1 ? "Falta marcar 1 passo." : `Faltam marcar ${n} passos.`) : null);

/** Uma foto do edifício fica ao pé dos ficheiros do levantamento: a base já deixa escrever a mãe e ler quem lá trabalha. */
export const caminhoFotoEdificio = (org: string, edificio: string, nome: string) => `${org}/edificios/${edificio}/levantamento/${nome}`;
export const nomeDoCaminho = (c: string) => c.slice(c.lastIndexOf("/") + 1);
/** Os ficheiros escolhidos que são fotos que faltam, pelo nome. */
export function casarFotos<F extends { name: string }>(ficheiros: readonly F[], faltam: readonly string[]): { caminho: string; ficheiro: F }[] {
  const por = new Map(ficheiros.map((f) => [f.name.toLowerCase(), f]));
  return [...new Set(faltam)].flatMap((caminho) => { const ficheiro = por.get(nomeDoCaminho(caminho).toLowerCase()); return ficheiro ? [{ caminho, ficheiro }] : []; });
}
export const caminhosDosPassos = (l: readonly Passo[]): string[] => l.flatMap((p) => (p.fotos ?? []).map((f) => f.caminho));
