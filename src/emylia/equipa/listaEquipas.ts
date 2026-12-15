// 14/12 (Rúben, no separador Equipa da 1056: «temos de pôr as equipas também mais bonito e interativo, uma lista de duas colunas não
// funciona bem»). As regras da lista das equipas (estudioObra/EquipasNaObra.tsx), sem React nem base: os ofícios de cada pessoa, os dias
// desta obra em que a equipa está livre, ocupada em parte ou toda, e a procura, os filtros e a ordem da lista. Também a equipa «em foco»
// (o rato por cima de uma linha): a semana de cada pessoa (ComandoObra.tsx: AgendaEquipa) pinta os dias em que ela está ocupada.
import { useSyncExternalStore } from "react";
import { rotuloOficios, type FichaTecnico } from "./tecnicos";
import type { EquipaObra } from "./equipasObra";
import type { ResumoVinculo } from "./vinculoTecnicos";

/** Os ofícios do técnico pelos perfis do Catálogo (há nomes com « · » dentro: «Pladurista · tetos e divisórias»); sem perfis, o rótulo. */
export function oficiosDe(t: FichaTecnico | undefined, nomes: ReadonlyMap<string, string>): string[] {
  if (!t) return [];
  const ks = t.perfis?.length ? t.perfis : t.perfilId ? [t.perfilId] : [];
  const L = [...new Set(ks.map((k) => nomes.get(k)).filter((x): x is string => !!x))];
  if (L.length) return L.sort((a, b) => a.localeCompare(b, "pt", { sensitivity: "base" }));
  return t.oficiosRotulo ? rotuloOficios(t).split(" · ").map((x) => x.trim()).filter(Boolean) : t.sk ? [t.sk] : [];
}

/** Um dia da obra para a equipa: todos livres, alguém ocupado, ou todos ocupados (noutra obra ou de férias). */
export type DiaEquipa = "livre" | "parte" | "toda";

export function diaDaEquipa(membros: readonly string[], iso: string, ocupado: (m: string, iso: string) => boolean): DiaEquipa {
  const n = membros.filter((m) => ocupado(m, iso)).length;
  return !n ? "livre" : n >= membros.length ? "toda" : "parte";
}

export const diasDaEquipa = (membros: readonly string[], dias: readonly string[], ocupado: (m: string, iso: string) => boolean): DiaEquipa[] =>
  dias.map((iso) => diaDaEquipa(membros, iso, ocupado));

/** Uma linha da lista: a equipa, os ofícios dos membros, os dias desta obra e o que já tem nesta obra. */
export interface LinhaEquipa {
  e: EquipaObra;
  oficios: string[];
  dias: DiaEquipa[];
  /** As tarefas desta obra (por validar) com membros da equipa. */
  tarefas: number;
  /** As horas desta obra dos membros da equipa. */
  horas: number;
  /** Entrou na obra como reserva (sem tarefas). */
  reserva: boolean;
  /** 15/12: quantos internos, subcontratados e por definir (sem ele, ainda não se sabe). */
  vinc?: ResumoVinculo;
}

export const naObra = (l: LinhaEquipa) => l.tarefas > 0 || l.reserva;
/** Os dias desta obra em que alguém da equipa está ocupado. */
export const diasPresos = (l: Pick<LinhaEquipa, "dias">) => l.dias.filter((x) => x !== "livre").length;

export interface FiltroEquipas {
  q: string;
  /** Só as equipas livres em todos os dias desta obra. */
  livres: boolean;
  oficio: string | null;
  /** «livres»: as mais livres primeiro; senão, a ordem das equipas. */
  ordem: "equipas" | "livres";
  /** 15/12: só as equipas com internos, ou com subcontratados. */
  vinculo: "todos" | "interno" | "sub";
}
export const FILTRO_VAZIO: FiltroEquipas = { q: "", livres: false, oficio: null, ordem: "equipas", vinculo: "todos" };
export const temFiltro = (f: FiltroEquipas) => !!f.q.trim() || f.livres || !!f.oficio || f.vinculo !== "todos";

export const semAcento = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** A procura (o nome da equipa, os ofícios e os nomes dos membros, sem acentos, todas as palavras), os filtros e a ordem. */
export function filtrarEquipas(L: readonly LinhaEquipa[], f: FiltroEquipas, nomeDe: (id: string) => string): LinhaEquipa[] {
  const palavras = semAcento(f.q).split(/\s+/).filter(Boolean);
  const out = L.filter((l) => {
    if (f.livres && (diasPresos(l) > 0 || !l.dias.length)) return false;
    if (f.oficio && !l.oficios.includes(f.oficio)) return false;
    if (f.vinculo !== "todos" && !l.vinc?.[f.vinculo]) return false;
    if (!palavras.length) return true;
    const texto = semAcento([l.e.nome, ...l.oficios, ...l.e.membros.map(nomeDe)].join(" "));
    return palavras.every((p) => texto.includes(p));
  });
  if (f.ordem !== "livres") return out;
  return out.map((l, i) => ({ l, i })).sort((a, b) => diasPresos(a.l) - diasPresos(b.l) || a.i - b.i).map((x) => x.l);
}

/** Os ofícios que aparecem nas equipas, dos mais comuns para os menos (para o filtro por ofício). */
export function oficiosDasEquipas(L: readonly LinhaEquipa[]): string[] {
  const n = new Map<string, number>();
  for (const l of L) for (const o of l.oficios) n.set(o, (n.get(o) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "pt", { sensitivity: "base" })).map(([o]) => o);
}

/** O que a barra dos dias diz, por extenso. */
export function textoDosDias(dias: readonly DiaEquipa[]): string {
  if (!dias.length) return "Esta obra já não tem dias por fazer";
  const presos = dias.filter((x) => x !== "livre").length, n = dias.length;
  if (!presos) return n === 1 ? "Livre no dia que falta desta obra" : `Livre nos ${n} dias que faltam desta obra`;
  if (presos === n && dias.every((x) => x === "toda")) return n === 1 ? "Ocupada no dia que falta desta obra" : `Ocupada nos ${n} dias que faltam desta obra`;
  return `Livre ${n - presos} de ${n} dias desta obra`;
}

/** O mesmo, curto, ao lado da barra: «Livre nos 5 dias», «Ocupada no dia que falta», «Livre 3 de 5 dias». */
export function textoCurtoDosDias(dias: readonly DiaEquipa[]): string {
  const n = dias.length, presos = dias.filter((x) => x !== "livre").length;
  if (!n) return "";
  if (!presos) return n === 1 ? "Livre no dia que falta" : `Livre nos ${n} dias`;
  if (dias.every((x) => x === "toda")) return n === 1 ? "Ocupada no dia que falta" : `Ocupada nos ${n} dias`;
  return `Livre ${n - presos} de ${n} dias`;
}

/* ------------------------------------------------------------------ a equipa em foco (o rato por cima de uma linha) */
export interface EquipaEmFoco {
  nome: string;
  /** Como está a equipa nesse dia (aaaa-mm-dd). */
  dia: (iso: string) => DiaEquipa;
}
let emFoco: EquipaEmFoco | null = null;
const ouvintes = new Set<() => void>();
export function focarEquipa(e: EquipaEmFoco | null) {
  if (emFoco === e || (!emFoco && !e)) return;
  emFoco = e;
  ouvintes.forEach((f) => f());
}
const ouvir = (f: () => void) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; };
export const useEquipaEmFoco = () => useSyncExternalStore(ouvir, () => emFoco, () => null);
