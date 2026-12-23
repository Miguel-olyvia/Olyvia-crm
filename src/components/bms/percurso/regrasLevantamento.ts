// O levantamento vem antes do orçamento (22/12/2026): sem áreas não se orça limpeza, sem equipamentos não se orça manutenção.
// Regras puras: o que falta, o resumo, a lista rápida e o texto que já entra escrito no orçamento.
import { numeroOuNulo, type Servico } from "@/lib/bms/tipos";
import { descreverDias } from "../contratos/regrasContratos";
import { milhares } from "./regrasPercurso";

export interface Medidas { areas: number; m2: number; equipamentos: number; /** Equipamentos ainda fora do contrato. */ porIncluir: number; /** As áreas vêm das salas do 3D: escrevê-las à mão não contava. */ doDesenho?: boolean; /** Os postos de front desk, quando se contaram. */ postos?: number }
export type Falta = "edificio" | "areas" | "equipamentos";

/** O primeiro que falta para orçamentar com números certos; `null` quando já se pode. */
export function oQueFalta(servicos: readonly Servico[], edificioId: string | null | undefined, m: Medidas | undefined): Falta | null {
  if (!edificioId || !m) return "edificio";
  if (servicos.includes("limpeza") && m.m2 <= 0) return "areas";
  if (servicos.includes("manutencao") && m.equipamentos === 0) return "equipamentos";
  return servicos.length === 0 && m.m2 <= 0 && m.equipamentos === 0 ? "areas" : null;
}
export const TEXTO_FALTA: Record<Falta, string> = {
  edificio: "Falta o levantamento: o edifício, as áreas e os equipamentos.",
  areas: "Faltam as áreas a limpar.",
  equipamentos: "Faltam os equipamentos a cuidar.",
};

const conta = (n: number, um: string, varios: string) => `${n.toLocaleString("pt-PT")} ${n === 1 ? um : varios}`;
export const metros = (m2: number): string => `${m2.toLocaleString("pt-PT", { maximumFractionDigits: m2 < 100 ? 1 : 0 })} m²`;
/** «12 áreas · 340 m² · 5 equipamentos»; vazio se ainda não há nada. */
export function resumoMedidas(m: Medidas): string {
  return [m.areas ? conta(m.areas, "área", "áreas") : "", m.m2 > 0 ? metros(m.m2) : "", m.equipamentos ? conta(m.equipamentos, "equipamento", "equipamentos") : "", m.postos ? conta(m.postos, "posto", "postos") : ""].filter(Boolean).join(" · ");
}

/** No cartão do Pipeline: num negócio nascido no 3D contam só os equipamentos que ainda não têm contrato. */
export const resumoDoNegocio = (n: { origem?: string | null }, m: Medidas): string => n.origem === "edificio" ? (m.porIncluir ? conta(m.porIncluir, "equipamento novo", "equipamentos novos") : "") : resumoMedidas(m);

// ---------------------------------------------------------------------------------------------------------------- a lista rápida
export interface AreaRapida { nome: string; m2: string; uso: string }
export interface EquipamentoRapido { nome: string; quantos: string }
/** Um posto de front desk: quantos são, das horas `de` às `ate` («HH:MM»; iguais = 24 horas) e em que dias (1 = segunda). */
export interface PostoRapido { nome: string; quantos: string; de: string; ate: string; dias: number[] }
const MAX_LINHAS = 300;
export const EQUIPAMENTOS_COMUNS = ["Ar condicionado", "Quadro elétrico", "Extintor", "Luz de emergência", "Elevador", "Termoacumulador", "Frigorífico", "Máquina de café"] as const;
export const POSTOS_COMUNS = ["Receção", "Portaria", "Concierge", "Atendimento"] as const;
/** «08:00-20:00, dias úteis»: lê-se bem na ficha do ativo e o orçamento volta a tirar daqui as horas e os dias. */
export function horarioEscrito(p: Pick<PostoRapido, "de" | "ate" | "dias">): string {
  const d = [...new Set(p.dias)].sort((a, b) => a - b), dias = d.length === 7 ? "todos os dias" : d.join() === "1,2,3,4,5" ? "dias úteis" : descreverDias(d);
  return `${p.de === p.ate ? "24 h" : `${p.de}-${p.ate}`}, ${dias}`;
}

const area = (a: AreaRapida) => numeroOuNulo(milhares(a.m2));
const quantos = (e: { quantos: string }) => Number((e.quantos || "1").trim());
export const areasPreenchidas = (l: readonly AreaRapida[]) => l.filter((a) => a.nome.trim() || a.m2.trim());
export const equipamentosPreenchidos = (l: readonly EquipamentoRapido[]) => l.filter((e) => e.nome.trim());
export const postosPreenchidos = (l: readonly PostoRapido[]) => l.filter((p) => p.nome.trim());

export function validarListaRapida(areas: readonly AreaRapida[], equipamentos: readonly EquipamentoRapido[], postos: readonly PostoRapido[] = [], /** O cliente pode não saber os metros. */ semMetros = false): string | null {
  const as = areasPreenchidas(areas), es = equipamentosPreenchidos(equipamentos), ps = postosPreenchidos(postos);
  if (!as.length && !es.length && !ps.length) return "Falta pelo menos uma área, um equipamento ou um posto.";
  for (const a of as) {
    if (!a.nome.trim()) return "Há uma área sem nome.";
    const v = area(a);
    if (semMetros && !a.m2.trim()) continue;
    if (v == null || v <= 0) return `Faltam os metros quadrados de «${a.nome.trim()}».`;
    if (v > 100_000) return `«${a.nome.trim()}» tem metros a mais.`;
  }
  for (const e of es) { const q = quantos(e); if (!Number.isInteger(q) || q < 1 || q > 200) return `Quantos «${e.nome.trim()}»? De 1 a 200.`; }
  for (const p of ps) {
    const q = quantos(p), nome = p.nome.trim();
    if (!Number.isInteger(q) || q < 1 || q > 50) return `Quantos postos de «${nome}»? De 1 a 50.`;
    if (!p.de || !p.ate) return `Falta o horário de «${nome}».`;
    if (!p.dias.length) return `Faltam os dias de «${nome}».`;
  }
  if (as.length + [...es, ...ps].reduce((s, e) => s + quantos(e), 0) > MAX_LINHAS) return `São mais de ${MAX_LINHAS} de uma vez. É melhor por partes.`;
  return null;
}

export interface LinhaRapida { nome: string; tipo: "espaco" | "equipamento" | "posto"; area_m2: number | null; uso: string | null; horario: string | null; pessoas_por_turno: number | null }
/** As linhas de ativos da lista rápida, todas com as mesmas colunas. Três extintores dão «Extintor 1», «Extintor 2» e «Extintor 3». */
export function ativosDaListaRapida(areas: readonly AreaRapida[], equipamentos: readonly EquipamentoRapido[], postos: readonly PostoRapido[] = []): LinhaRapida[] {
  const numerados = (n: number, nome: string) => Array.from({ length: n }, (_, i) => (n > 1 ? `${nome} ${i + 1}` : nome)), semPosto = { horario: null, pessoas_por_turno: null };
  return [
    ...areasPreenchidas(areas).map((a) => ({ nome: a.nome.trim().slice(0, 200), tipo: "espaco" as const, area_m2: area(a), uso: a.uso || null, ...semPosto })),
    ...equipamentosPreenchidos(equipamentos).flatMap((e) => numerados(quantos(e), e.nome.trim().slice(0, 190)).map((nome) => ({ nome, tipo: "equipamento" as const, area_m2: null, uso: null, ...semPosto }))),
    ...postosPreenchidos(postos).flatMap((p) => numerados(quantos(p), p.nome.trim().slice(0, 190)).map((nome) => ({ nome, tipo: "posto" as const, area_m2: null, uso: null, horario: horarioEscrito(p), pessoas_por_turno: 1 }))),
  ];
}
