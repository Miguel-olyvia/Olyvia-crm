// O que o cliente tem de saber agora, pela ordem em que importa (22/12/2026). Regras puras, com testes: a lista e o número no
// separador «Alertas» saem daqui. Nada de nomes de técnicos nem de assuntos internos.
import type { Percurso } from "../percurso/regrasPercurso";
import { etapaDoPercurso } from "../percurso/regrasPercurso";
import { CONVITE_VENDA, type AtivoPortal, type EdificioPortal, type PedidoPortal } from "./regrasPortal";

export type TomAlerta = "alerta" | "aviso" | "azul" | "ok";
export interface Alerta {
  id: string;
  tom: TomAlerta;
  /** Está à espera que o cliente faça alguma coisa (conta para o número no separador). */
  pede: boolean;
  titulo: string;
  texto: string;
  ir: { sep: "proposta" | "pedidos" | "documentos" } | { ed: string; ativo?: string };
}
export interface FaturaPortal {
  id: string; contrato_id: string | null; descricao: string; periodo_inicio: string; periodo_fim: string; total: number | string; vencimento: string;
  estado: "preparada" | "paga"; pagamento_avisado_em: string | null; paga_em: string | null; documento: string | null;
}
export interface EmCurso { id: string; edificio_id: string; ativo_id: string | null; titulo: string; checkin_em: string | null }

const DIAS_INSPECAO = 30, DIAS_GARANTIA = 45;
const diasAte = (dia: string, hoje: string): number => Math.round((Date.parse(`${dia.slice(0, 10)}T00:00:00Z`) - Date.parse(`${hoje}T00:00:00Z`)) / 86_400_000);
const quando = (n: number): string => (n === 0 ? "é hoje" : n === 1 ? "é amanhã" : `é daqui a ${n} dias`);

export function alertasDoCliente(d: {
  hoje: string; percursos: readonly Percurso[]; pedidos: readonly PedidoPortal[]; ativos: readonly AtivoPortal[]; edificios: readonly Pick<EdificioPortal, "id" | "nome">[];
  faturas: readonly FaturaPortal[]; emCurso: readonly EmCurso[]; dinheiro: (n: number) => string; dia: (d: string) => string;
}): Alerta[] {
  const nome = new Map(d.edificios.map((e) => [e.id, e.nome])), out: Alerta[] = [];
  for (const p of d.percursos) {
    const e = etapaDoPercurso(p), t = CONVITE_VENDA[e];
    if (!t) continue;
    out.push({ id: `v:${p.id}`, tom: e === "responder" || e === "assinar" || e === "pagar" ? "azul" : "aviso", pede: e === "responder" || e === "assinar" || e === "pagar", titulo: t, texto: p.proposta.titulo, ir: { sep: "proposta" } });
  }
  for (const p of d.pedidos) if (p.estado === "proposta_enviada") {
    out.push({ id: `p:${p.id}`, tom: "azul", pede: true, titulo: "Tem um orçamento para responder", texto: p.valor_proposto != null ? `${p.titulo}: ${d.dinheiro(Number(p.valor_proposto))} mais IVA` : p.titulo, ir: { sep: "pedidos" } });
  }
  // o primeiro pagamento já vem no percurso da venda; aqui ficam os dos meses seguintes
  const daVenda = new Set(d.percursos.map((p) => p.fatura?.id).filter(Boolean));
  for (const f of d.faturas) if (f.estado === "preparada" && !daVenda.has(f.id)) {
    const atraso = f.vencimento < d.hoje && !f.pagamento_avisado_em;
    out.push({ id: `f:${f.id}`, tom: atraso ? "alerta" : "aviso", pede: !f.pagamento_avisado_em, titulo: f.pagamento_avisado_em ? "Estamos a confirmar o pagamento" : atraso ? "Pagamento em atraso" : `Pagamento até ${d.dia(f.vencimento)}`, texto: `${f.descricao}: ${d.dinheiro(Number(f.total))}`, ir: { sep: "documentos" } });
  }
  for (const t of d.emCurso) {
    out.push({ id: `t:${t.id}`, tom: "ok", pede: false, titulo: `Estamos a trabalhar em ${nome.get(t.edificio_id) ?? "um edifício seu"}`, texto: t.titulo, ir: { ed: t.edificio_id, ...(t.ativo_id ? { ativo: t.ativo_id } : {}) } });
  }
  for (const a of d.ativos) {
    const onde = [nome.get(a.edificio_id), a.piso].filter(Boolean).join(", "), ir = { ed: a.edificio_id, ativo: a.id };
    if (a.estado !== "ok") out.push({ id: `a:${a.id}`, tom: a.estado === "reparacao" ? "aviso" : "alerta", pede: false, titulo: a.estado === "reparacao" ? `${a.nome}: já estamos a tratar` : a.estado === "avaria" ? `${a.nome}: com avaria` : `${a.nome}: fora de serviço`, texto: onde, ir });
    if (a.proxima_inspecao) {
      const n = diasAte(a.proxima_inspecao, d.hoje);
      if (n <= DIAS_INSPECAO) out.push({ id: `i:${a.id}`, tom: n < 0 ? "alerta" : "aviso", pede: false, titulo: n < 0 ? `Inspeção em atraso: ${a.nome}` : `A inspeção de ${a.nome} ${quando(n)}`, texto: [a.inspecao_obrigatoria, onde].filter(Boolean).join(" · "), ir });
    }
    if (a.fim_garantia) {
      const n = diasAte(a.fim_garantia, d.hoje);
      if (n >= 0 && n <= DIAS_GARANTIA) out.push({ id: `g:${a.id}`, tom: "aviso", pede: false, titulo: `A garantia de ${a.nome} acaba ${n === 0 ? "hoje" : n === 1 ? "amanhã" : `daqui a ${n} dias`}`, texto: onde, ir });
    }
  }
  // primeiro o que espera pelo cliente, depois o que está mal; entre iguais, fica a ordem de cima
  const peso: Record<TomAlerta, number> = { alerta: 0, azul: 1, ok: 2, aviso: 3 };
  return out.map((a, i) => ({ a, i })).sort((x, y) => Number(y.a.pede) - Number(x.a.pede) || peso[x.a.tom] - peso[y.a.tom] || x.i - y.i).map((x) => x.a);
}
export const porResponder = (l: readonly Alerta[]): number => l.filter((a) => a.pede).length;
