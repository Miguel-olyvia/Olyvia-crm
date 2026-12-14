// 14/12 (Rúben: «ao clicar no pencil na equipa devia aparecer para criar novos users ou adicionar já existentes, mas num popup bonito»).
// As regras da janela da equipa (estudioObra/GerirEquipa.tsx), sem React nem base: juntar alguém (sai da equipa onde estava, porque uma
// pessoa só pode estar numa equipa ativa), tirar alguém (e das chefias) e procurar quem se pode juntar, pelo nome, ofício, telefone ou e-mail.
import { limparChefias, type EquipaObra } from "./equipasObra";

/** A equipa `e` sem `tec` (e sem ele nas chefias: deixa de ser responsável ou técnico de alguém). */
function semMembro(e: EquipaObra, tec: string): EquipaObra {
  const membros = e.membros.filter((x) => x !== tec);
  const { chefias: _c, ...resto } = e;
  const c = limparChefias(membros, e.chefias);
  return { ...resto, membros, ...(c ? { chefias: c } : {}) };
}

/** Tira `tec` da equipa `equipaId`. As outras equipas não mudam. */
export function tirarDaEquipa(L: readonly EquipaObra[], equipaId: string, tec: string): EquipaObra[] {
  return L.map((e) => (e.id === equipaId ? semMembro(e, tec) : e));
}

/** Junta `tec` à equipa `equipaId`. Se estava noutra equipa ativa, sai de lá (uma pessoa só pode estar numa). */
export function juntarNaEquipa(L: readonly EquipaObra[], equipaId: string, tec: string): EquipaObra[] {
  return L.map((e) => {
    if (e.id === equipaId) return e.membros.includes(tec) ? e : { ...e, membros: [...e.membros, tec] };
    return e.ativa && e.membros.includes(tec) ? semMembro(e, tec) : e;
  });
}

/** Muda o nome da equipa. */
export const renomearEquipa = (L: readonly EquipaObra[], equipaId: string, nome: string): EquipaObra[] =>
  L.map((e) => (e.id === equipaId ? { ...e, nome: nome.replace(/\s+/g, " ").trim() } : e));

/** Quem se pode juntar: um técnico de obra (pode entrar já) ou outra pessoa do RH (precisa do cargo de técnico no RH). */
export interface Candidato {
  id: string;
  nome: string;
  /** Os ofícios (vazio: sem ofício). */
  oficios: string[];
  /** Pode estar numa equipa (técnico de obra). As outras pessoas do RH só aparecem quando se procura. */
  tecnico: boolean;
  /** A equipa ativa onde já está (null: sem equipa). */
  equipa: { id: string; nome: string } | null;
  /** Os dias desta obra em que está ocupado noutra obra ou de férias. */
  diasOcupados: number;
  tel?: string;
  email?: string;
  /** Já tem conta da empresa na Olyvia. */
  temConta?: boolean;
  /** O cargo no RH (para as pessoas que não são técnicos). */
  cargo?: string;
}

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();
const algarismos = (s: string) => s.replace(/\D/g, "");

/** Se o candidato bate com a pesquisa: todas as palavras no nome, nos ofícios ou no e-mail; ou o telefone (3 algarismos ou mais). */
export function bateCom(c: Candidato, q: string): boolean {
  const t = q.trim();
  if (!t) return true;
  const n = algarismos(t);
  if (n.length >= 3 && n.length === t.replace(/[\s+().-]/g, "").length) return algarismos(c.tel ?? "").includes(n);
  const texto = semAcento([c.nome, ...c.oficios, c.email ?? "", c.cargo ?? ""].join(" "));
  return semAcento(t).split(/\s+/).every((p) => texto.includes(p));
}

/** Os candidatos por ordem: técnicos primeiro; dentro deles, sem equipa antes de quem já está noutra, livres antes de ocupados, e pelo
 *  nome. Sem pesquisa, só os técnicos (as outras pessoas do RH aparecem quando se escreve). */
export function procurarCandidatos(L: readonly Candidato[], q: string): Candidato[] {
  const com = q.trim().length > 0;
  return L.filter((c) => (c.tecnico || com) && bateCom(c, q)).sort((a, b) =>
    Number(b.tecnico) - Number(a.tecnico)
    || Number(!!a.equipa) - Number(!!b.equipa)
    || Number(a.diasOcupados > 0) - Number(b.diasOcupados > 0)
    || a.nome.localeCompare(b.nome, "pt", { sensitivity: "base" }));
}

/** «Livre nos dias desta obra» ou «Ocupado 2 dias desta obra». */
export const textoLivre = (dias: number): string =>
  dias > 0 ? `Ocupado ${dias} ${dias === 1 ? "dia" : "dias"} desta obra` : "Livre nos dias desta obra";
