// O levantamento vem antes do orçamento (22/12/2026): sem áreas não se orça limpeza, sem equipamentos não se orça manutenção.
// Regras puras: o que falta, o resumo, a lista rápida e o texto que já entra escrito no orçamento.
import { numeroOuNulo, type Ativo, type Servico } from "@/lib/bms/tipos";
import { centimos, milhares } from "./regrasPercurso";

export interface Medidas { areas: number; m2: number; equipamentos: number; /** Equipamentos ainda fora do contrato. */ porIncluir: number; /** As áreas vêm das salas do 3D: escrevê-las à mão não contava. */ doDesenho?: boolean }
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
  return [m.areas ? conta(m.areas, "área", "áreas") : "", m.m2 > 0 ? metros(m.m2) : "", m.equipamentos ? conta(m.equipamentos, "equipamento", "equipamentos") : ""].filter(Boolean).join(" · ");
}

/** No cartão do Pipeline: num negócio nascido no 3D contam só os equipamentos que ainda não têm contrato. */
export const resumoDoNegocio = (n: { origem?: string | null }, m: Medidas): string => n.origem === "edificio" ? (m.porIncluir ? conta(m.porIncluir, "equipamento novo", "equipamentos novos") : "") : resumoMedidas(m);

/** O que entra escrito em «O que inclui». Num negócio de equipamentos novos contam só esses. */
export function descricaoDoLevantamento(s: Servico, m: Medidas, equipamentos: readonly Pick<Ativo, "nome" | "subcategoria">[]): string {
  if (s === "limpeza") return m.m2 > 0 ? `Limpeza de ${conta(m.areas, "área", "áreas")}, ${metros(m.m2)}` : "";
  if (s !== "manutencao" || !equipamentos.length) return "";
  const grupos = new Map<string, number>();
  for (const e of equipamentos) { const n = e.subcategoria || e.nome.replace(/\s+\d+$/, ""); grupos.set(n, (grupos.get(n) ?? 0) + 1); }
  const itens = [...grupos].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "pt")).map(([n, q]) => (q > 1 ? `${q} × ${n}` : n));
  let texto = "", postos = 0;
  for (const i of itens) {
    const junto = `${postos ? ", " : ""}${i}`;
    if ((texto + junto).length > 440) break;
    texto += junto; postos += 1;
  }
  return postos < itens.length ? `${texto} e mais ${conta(itens.length - postos, "tipo", "tipos")} de equipamento` : texto;
}

/** Quanto dá o valor escrito por m² ou por equipamento, para ver logo se faz sentido. */
export function precoUnitario(s: Servico, valor: string | undefined, m: Medidas, equipamentos: number): string | null {
  const v = numeroOuNulo(milhares(valor));
  if (!v || v <= 0) return null;
  const eur = (n: number) => `${centimos(n).toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
  if (s === "limpeza" && m.m2 > 0) return `${eur(v / m.m2)} por m²`;
  if (s === "manutencao" && equipamentos > 0) return `${eur(v / equipamentos)} por equipamento`;
  return null;
}

// ---------------------------------------------------------------------------------------------------------------- a lista rápida
export interface AreaRapida { nome: string; m2: string; uso: string }
export interface EquipamentoRapido { nome: string; quantos: string }
const MAX_LINHAS = 300;
export const EQUIPAMENTOS_COMUNS = ["Ar condicionado", "Quadro elétrico", "Extintor", "Luz de emergência", "Elevador", "Termoacumulador", "Frigorífico", "Máquina de café"] as const;

const area = (a: AreaRapida) => numeroOuNulo(milhares(a.m2));
const quantos = (e: EquipamentoRapido) => Number((e.quantos || "1").trim());
export const areasPreenchidas = (l: readonly AreaRapida[]) => l.filter((a) => a.nome.trim() || a.m2.trim());
export const equipamentosPreenchidos = (l: readonly EquipamentoRapido[]) => l.filter((e) => e.nome.trim());

export function validarListaRapida(areas: readonly AreaRapida[], equipamentos: readonly EquipamentoRapido[], /** O cliente pode não saber os metros. */ semMetros = false): string | null {
  const as = areasPreenchidas(areas), es = equipamentosPreenchidos(equipamentos);
  if (!as.length && !es.length) return "Falta pelo menos uma área ou um equipamento.";
  for (const a of as) {
    if (!a.nome.trim()) return "Há uma área sem nome.";
    const v = area(a);
    if (semMetros && !a.m2.trim()) continue;
    if (v == null || v <= 0) return `Faltam os metros quadrados de «${a.nome.trim()}».`;
    if (v > 100_000) return `«${a.nome.trim()}» tem metros a mais.`;
  }
  for (const e of es) { const q = quantos(e); if (!Number.isInteger(q) || q < 1 || q > 200) return `Quantos «${e.nome.trim()}»? De 1 a 200.`; }
  if (as.length + es.reduce((s, e) => s + quantos(e), 0) > MAX_LINHAS) return `São mais de ${MAX_LINHAS} de uma vez. É melhor por partes.`;
  return null;
}

/** As linhas de ativos da lista rápida, todas com as mesmas colunas. Três extintores dão «Extintor 1», «Extintor 2» e «Extintor 3». */
export function ativosDaListaRapida(areas: readonly AreaRapida[], equipamentos: readonly EquipamentoRapido[]): { nome: string; tipo: "espaco" | "equipamento"; area_m2: number | null; uso: string | null }[] {
  return [
    ...areasPreenchidas(areas).map((a) => ({ nome: a.nome.trim().slice(0, 200), tipo: "espaco" as const, area_m2: area(a), uso: a.uso || null })),
    ...equipamentosPreenchidos(equipamentos).flatMap((e) => { const n = quantos(e), nome = e.nome.trim().slice(0, 190); return Array.from({ length: n }, (_, i) => ({ nome: n > 1 ? `${nome} ${i + 1}` : nome, tipo: "equipamento" as const, area_m2: null, uso: null })); }),
  ];
}
