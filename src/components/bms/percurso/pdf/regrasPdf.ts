// A proposta em PDF, pelo modelo que a BMG Services já usa («Mapa de Quantidades»). Regras puras: o que se escreve em cada sítio da folha.
import { SERVICOS, type Servico } from "@/lib/bms/tipos";
import { textoRotina } from "../orcamento/contas";
import type { ValorDaProposta } from "../DocumentoProposta";
import { metros } from "../regrasLevantamento";
import { eUnica, type DocumentoProposta, type LinhaProposta } from "../regrasPercurso";

export type EmissorId = "bmgest" | "bm24" | "bmclean";
export interface Emissor { id: EmissorId; curto: string; nome: string; nif: string }
export const EMISSORES: readonly Emissor[] = [
  { id: "bmgest", curto: "BMGest", nome: "BMGEST - SERVIÇOS TÉCNICOS & GESTÃO, LDA.", nif: "514767073" },
  { id: "bm24", curto: "BM24", nome: "BM24, MANUTENÇÃO DE EDIFÍCIOS, UNIPESSOAL, LDA", nif: "517242400" },
  { id: "bmclean", curto: "BMClean", nome: "BMCLEAN, SERVIÇOS DE LIMPEZA, UNIPESSOAL LDA", nif: "517399571" },
];
export const MORADA_DA_CASA = ["Rua dos Eucaliptos, Nº10, Loja B", "1675-025 Pontinha"] as const, TELEFONE_DA_CASA = "213885479";
/** Um só serviço sai em nome da empresa que o faz; vários, ou a portaria, em nome da BMGest. */
export function emissorDe(linhas: readonly Pick<LinhaProposta, "servico">[]): EmissorId {
  const s = [...new Set(linhas.map((l) => l.servico))];
  return s.length !== 1 ? "bmgest" : s[0] === "limpeza" ? "bmclean" : s[0] === "manutencao" ? "bm24" : "bmgest";
}

export interface ClientePdf { nome: string; morada?: string | null; nif?: string | null; telefone?: string | null; email?: string | null }
/** O que é preciso para fazer a folha. Só entra o que o cliente pode ver: nunca custos nem margens. */
export interface PropostaPdf {
  /** `null`: a base ainda não dá referências. */ referencia: string | null;
  data: string; titulo: string; cliente: ClientePdf; edificio: string | null; linhas: readonly LinhaProposta[]; documento: DocumentoProposta | null | undefined;
  mensagem: string | null; condicoes: string; valor: ValorDaProposta;
}

/** As letras do PDF só têm os sinais do português: o resto sairia trocado. */
export const limpo = (t: string | null | undefined): string => (t ?? "").replace(/[\u00a0\u2000-\u200a\u202f]/g, " ").replace(/[\u2010\u2011\u2212]/g, "-").replace(/≥/g, ">=").replace(/≤/g, "<=")
  .replace(/[^\n\x20-\x7e\u00a1-\u00ff\u0152\u0153\u0160\u0161\u0178\u017d\u017e\u2013\u2014\u2018-\u201a\u201c-\u201e\u2020-\u2022\u2026\u2030\u2039\u203a\u20ac\u2122]/g, "").trim();
/** «1 527,50» */
export const quantia = (n: number): string => { const [a, b] = Math.abs(n).toFixed(2).split("."); return `${n < 0 ? "-" : ""}${a!.replace(/\B(?=(\d{3})+$)/g, " ")},${b}`; };
export const diaCurto = (d: string): string => d.slice(0, 10).split("-").reverse().join("/");
const fimDaAvenca = (inicio: string, meses: number): string => { const [a, m, d] = inicio.slice(0, 10).split("-").map(Number) as [number, number, number]; const ultimo = new Date(Date.UTC(a, m - 1 + meses + 1, 0)).getUTCDate(), f = new Date(Date.UTC(a, m - 1 + meses, Math.min(d, ultimo))); if (d <= ultimo) f.setUTCDate(f.getUTCDate() - 1); return f.toISOString().slice(0, 10); };

export interface LinhaPdf { servico: string; titulo: string; notas: string[]; valor: number | null }
const NOME = (s: Servico) => SERVICOS.find((x) => x.id === s)?.nome ?? s;
/** Uma linha por cada coisa com preço. Quando a proposta só mostra o total de cada serviço, o preço fica no serviço e as linhas vão por baixo, sem valor. */
export function linhasPdf(p: Pick<PropostaPdf, "linhas" | "valor">): LinhaPdf[] {
  const cada = eUnica(p.valor.periodicidade) ? "Valor total" : "Valor mensal";
  return p.linhas.flatMap((l) => {
    const itens = l.itens ?? [], posto = l.servico === "concierge";
    const notas = (i: (typeof itens)[number]) => [i.m2 ? metros(i.m2) : i.qtd > 1 ? `${i.qtd} ${posto ? "pessoas" : "unidades"}` : "", textoRotina(i, posto), i.detalhe].map(limpo).filter(Boolean);
    if (!itens.length || itens.some((i) => i.valor == null)) {
      return [{ servico: NOME(l.servico), titulo: `Prestação de serviços: ${NOME(l.servico)}`, notas: [limpo(l.descricao), cada].filter(Boolean), valor: Number(l.valor) }, ...itens.map((i) => ({ servico: "", titulo: limpo(i.nome), notas: notas(i), valor: null }))];
    }
    return itens.map((i) => ({ servico: NOME(l.servico), titulo: limpo(i.nome), notas: [...notas(i), i.valor! > 0 ? cada : "Incluído"], valor: i.valor! }));
  });
}
export function pontosPdf(p: Pick<PropostaPdf, "valor" | "condicoes">): { titulo: string; texto: string }[] {
  const v = p.valor, uma = eUnica(v.periodicidade);
  return [
    { titulo: "INCLUÍDO NOS PREÇOS", texto: "Equipamento necessário para execução dos trabalhos mencionados na proposta." },
    { titulo: "REGIME DE PREÇOS", texto: v.iva_taxa > 0 ? `Acresce IVA à taxa legal em vigor (${v.iva_taxa}%).` : "Sem IVA." },
    { titulo: "CONDIÇÕES DE PAGAMENTO", texto: uma ? "Pagamento de uma só vez." : `Pagamento ${v.periodicidade.toLowerCase()}${v.meses > 1 ? `, de ${quantia(v.valor_mes * v.meses)} € mais IVA` : ""}.` },
    { titulo: "VALIDADE DA PROPOSTA", texto: diaCurto(v.validade) },
    { titulo: "PRAZO DE EXECUÇÃO", texto: uma ? (v.data_fim && v.data_fim !== v.data_inicio ? `De ${diaCurto(v.data_inicio)} a ${diaCurto(v.data_fim)}.` : `${diaCurto(v.data_inicio)}.`) : `De ${diaCurto(v.data_inicio)} a ${diaCurto(fimDaAvenca(v.data_inicio, v.duracao_meses))}.` },
    ...(limpo(p.condicoes) ? [{ titulo: "CONDIÇÕES", texto: limpo(p.condicoes) }] : []),
  ].map((x, i) => ({ ...x, titulo: `${i + 1}. ${x.titulo}` }));
}
/** A mensagem e os textos que a equipa juntou à proposta. */
export const textosPdf = (p: Pick<PropostaPdf, "mensagem" | "documento">): string[] => [p.mensagem, ...(p.documento?.blocos ?? []).flatMap((b) => (b.tipo === "texto" && b.texto.trim() ? [[b.titulo, b.texto].filter(Boolean).join("\n")] : []))].map(limpo).filter(Boolean);
/** «Proposta BMG 2027-001 Nome do cliente.pdf» */
export const nomeDoFicheiro = (p: Pick<PropostaPdf, "referencia" | "cliente">): string => `Proposta ${[p.referencia ?? "minuta", p.cliente.nome].join(" ")}`.replace(/[\\/]/g, "-").replace(/[<>:"|?*\n\r\t]/g, "").replace(/\s+/g, " ").slice(0, 120).replace(/[. ]+$/, "") + ".pdf";
