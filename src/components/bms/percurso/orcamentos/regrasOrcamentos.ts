// A lista de orçamentos: um por negócio (a última versão), com o estado, o valor por ano, quem trouxe e quem fecha.
import type { Negocio, Servico } from "@/lib/bms/tipos";
import type { Tom } from "../../pecas";
import type { PedidoAprovacao } from "../orcamento/contas";
import { eUnica, type LinhaProposta } from "../regrasPercurso";

export interface LinhaP { id: string; negocio_id: string; titulo: string; estado: string; linhas: LinhaProposta[]; valor_mes: number; periodicidade: string; validade: string; created_at: string; numero: number | null; versao: number | null; referencia?: string | null }
export interface LinhaR { negocio_id: string; updated_at: string; servicos: Servico[] | null; portaria: number | null; total?: number | null; unico?: string | null }
export type LinhaAprovacao = PedidoAprovacao & { negocio_id: string; tabela: number };
export type EstadoOrcamento = "rascunho" | "aprovacao" | "enviado" | "adjudicado" | "perdido" | "expirado";
export const ESTADOS_ORCAMENTO: readonly { id: EstadoOrcamento; nome: string; tom: Tom }[] = [
  { id: "rascunho", nome: "Rascunho", tom: "neutro" }, { id: "aprovacao", nome: "Precisa de aprovação", tom: "aviso" }, { id: "enviado", nome: "Enviado", tom: "azul" },
  { id: "adjudicado", nome: "Adjudicado", tom: "ok" }, { id: "perdido", nome: "Perdido", tom: "alerta" }, { id: "expirado", nome: "Expirado", tom: "pessego" },
];
/** `ano`: o que vale num ano, sem IVA; num trabalho de uma só vez, o que se paga (`vez`). */
export interface LinhaOrcamento { negocio: Negocio; numero: string | null; estado: EstadoOrcamento; servicos: Servico[]; mes: number | null; ano: number | null; vez: boolean; dia: string; trouxe: string | null; fecha: string | null; pedido: LinhaAprovacao | null }

export const numeroDoOrcamento = (p: Pick<LinhaP, "numero" | "versao" | "referencia">): string | null => (p.referencia ? p.referencia : p.numero == null ? null : `N.º ${p.numero}${(p.versao ?? 1) > 1 ? `, versão ${p.versao}` : ""}`);

export function juntarOrcamentos(d: { negocios: readonly Negocio[]; propostas: readonly LinhaP[]; rascunhos: readonly LinhaR[]; pedidos: readonly LinhaAprovacao[]; trouxe: ReadonlyMap<string, string>; pessoas: ReadonlyMap<string, string>; hoje: string }): LinhaOrcamento[] {
  // vêm da mais recente para a mais antiga: fica a primeira de cada negócio
  const primeira = <T extends { negocio_id: string }>(l: readonly T[]) => { const m = new Map<string, T>(); for (const x of l) if (!m.has(x.negocio_id)) m.set(x.negocio_id, x); return m; };
  const propostas = primeira(d.propostas), rascunhos = primeira(d.rascunhos), pedidos = primeira(d.pedidos), saem: LinhaOrcamento[] = [];
  for (const n of d.negocios) {
    const p = propostas.get(n.id), r = rascunhos.get(n.id), pedido = pedidos.get(n.id) ?? null, espera = pedido?.aprovado === null ? pedido : null;
    if (!p && !r) continue;
    const comum = { negocio: n, trouxe: d.trouxe.get(n.id) ?? null, fecha: n.fecha_pessoa_id ? d.pessoas.get(n.fecha_pessoa_id) ?? null : null, pedido: espera };
    if (p) {
      const vez = eUnica(p.periodicidade), estado: EstadoOrcamento = p.estado === "aceite" ? "adjudicado" : p.estado === "recusada" || n.fase === "perdido" ? "perdido" : espera ? "aprovacao" : p.validade < d.hoje ? "expirado" : "enviado";
      saem.push({ ...comum, numero: numeroDoOrcamento(p), estado, servicos: [...new Set(p.linhas.map((l) => l.servico))], mes: vez ? null : Number(p.valor_mes), ano: Number(p.valor_mes) * (vez ? 1 : 12), vez, dia: p.created_at.slice(0, 10) });
    } else {
      const mes = r!.unico === "true" ? null : r!.total ?? r!.portaria ?? n.valor_mensal ?? null, servicos = r!.servicos?.length ? r!.servicos : n.servicos;
      saem.push({ ...comum, numero: null, estado: n.fase === "perdido" ? "perdido" : espera ? "aprovacao" : "rascunho", servicos, mes, ano: mes == null ? r!.total ?? n.valor_unico ?? null : mes * 12, vez: r!.unico === "true" || (mes == null && !!n.valor_unico), dia: r!.updated_at.slice(0, 10) });
    }
  }
  return saem.sort((a, b) => Number(!!b.pedido) - Number(!!a.pedido) || b.dia.localeCompare(a.dia));
}

export interface FiltroOrcamentos { estado: "" | EstadoOrcamento; servico: "" | Servico; valor: "" | "ate10" | "10a50" | "mais50"; trouxe: string; fecha: string; texto: string }
export const SEM_FILTRO: FiltroOrcamentos = { estado: "", servico: "", valor: "", trouxe: "", fecha: "", texto: "" };
export const VALORES_ANO: readonly { value: FiltroOrcamentos["valor"]; label: string }[] = [{ value: "", label: "Qualquer valor" }, { value: "ate10", label: "Até 10 mil € por ano" }, { value: "10a50", label: "De 10 a 50 mil €" }, { value: "mais50", label: "Mais de 50 mil €" }];
export const NINGUEM = "ninguem";
const simples = (t: string): string => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase(), quem = (f: string, v: string | null) => !f || (f === NINGUEM ? v === null : v === f);
export function filtrarOrcamentos(l: readonly LinhaOrcamento[], f: FiltroOrcamentos, cliente: (n: Negocio) => string = () => ""): LinhaOrcamento[] {
  const t = simples(f.texto.trim());
  return l.filter((x) => (!f.estado || x.estado === f.estado) && (!f.servico || x.servicos.includes(f.servico)) && quem(f.trouxe, x.trouxe) && quem(f.fecha, x.fecha)
    && (!f.valor || (x.ano != null && (f.valor === "ate10" ? x.ano <= 10_000 : f.valor === "10a50" ? x.ano > 10_000 && x.ano <= 50_000 : x.ano > 50_000)))
    && (!t || simples(`${x.negocio.titulo} ${cliente(x.negocio)} ${x.numero ?? ""}`).includes(t)));
}
