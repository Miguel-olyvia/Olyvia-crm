// Prémios por indicar (29/12/2026, migração 20270186000000). As contas são da base; aqui só se lê, soma e escreve por palavras.
import { FASES, NOME_FASE, type FaseNegocio, type Servico } from "@/lib/bms/tipos";
import { centimos, dinheiro } from "../percurso/regrasPercurso";
import { diaPorExtenso } from "../tarefas/regrasTarefas";

export type Marco = "entrada" | "6m" | "12m" | "cliente";
export type EstadoLinha = "previsto" | "ganho" | "pago" | "perdido";
/** novo: um cliente novo · servico: mais um serviço a quem já é cliente · renovacao e aumento: conta só o que se paga a mais. */
export type QueTrouxe = "novo" | "servico" | "renovacao" | "aumento";
export const NOME_QUE: Record<Exclude<QueTrouxe, "novo">, string> = { servico: "Serviço novo", renovacao: "Renovação", aumento: "Aumento de avença" };
export interface LinhaPremio { marco: Marco; numero: number; quando: string | null; valor: number; estado: EstadoLinha; pago_em: string | null }
export interface Indicacao {
  id: string; tipo: "pessoa" | "cliente"; nome: string; empresa: string | null; servicos: Servico[]; criada_em: string; por_confirmar: boolean; recusada: boolean; motivo: string | null;
  pct: number | null; meses: number | null; entrou: boolean; saiu: boolean; assinou: boolean; fase: FaseNegocio | null; linhas: LinhaPremio[];
  /** O que trouxe, num cliente (falta sem a migração 20270189000000). */ que?: QueTrouxe | null;
}
export interface IndicacaoGerida extends Indicacao {
  quem_id: string; quem: string; quem_empresa: string; telefone: string | null; email: string | null; nota: string | null; pista: string | null;
  pessoa_id: string | null; pessoa_nome: string | null; negocio_id: string | null; negocio: string | null;
  /** Escreveu-se na lead ou no contrato, em vez de ser o colega a indicar. */ pela_equipa?: boolean; aumento?: { cliente_id: string; antes: number; depois: number; desde: string } | null;
  fichas: { id: string; nome: string; empresa: string }[] | null; negocios: { id: string; nome: string; fase: FaseNegocio }[] | null;
}
export interface RegrasPremios { ativo: boolean; pessoa_entrada: number; pessoa_6m: number; pessoa_12m: number; cliente_pct: number | null; cliente_meses: number }
export interface MeusPremios { gere: boolean; regras: RegrasPremios; pessoa: { id: string; nome: string; empresa: string } | null; indicacoes: Indicacao[] }
export interface TodosPremios { regras: RegrasPremios; indicacoes: IndicacaoGerida[] }
export interface NovaIndicacao { tipo: "pessoa" | "cliente"; nome: string; empresa: string; telefone: string; email: string; servicos: Servico[]; nota: string; autorizou: boolean }

const soma = (l: readonly LinhaPremio[], e: EstadoLinha): number => centimos(l.filter((x) => x.estado === e).reduce((s, x) => s + Number(x.valor), 0));
const linhas = (i: readonly Indicacao[]): LinhaPremio[] => i.flatMap((x) => x.linhas);
export interface Somas { ganho: number; pago: number; previsto: number }
export const somas = (i: readonly Indicacao[]): Somas => { const l = linhas(i); return { ganho: soma(l, "ganho"), pago: soma(l, "pago"), previsto: soma(l, "previsto") }; };

/** Uma indicação que já deu resultado: a pessoa assinou contrato ou o cliente está em serviço. */
export const deuCerto = (i: Indicacao): boolean => !i.recusada && (i.tipo === "pessoa" ? i.entrou && i.assinou : i.fase === "em_servico");
export const NIVEIS = [
  { nome: "Estreia", desde: 0 }, { nome: "Bronze", desde: 1 }, { nome: "Prata", desde: 3 }, { nome: "Ouro", desde: 6 }, { nome: "Diamante", desde: 10 },
] as const;
export function nivel(i: readonly Indicacao[]): { indice: number; nome: string; certas: number; seguinte: string | null; faltam: number; parte: number } {
  const certas = i.filter(deuCerto).length, indice = NIVEIS.filter((n) => certas >= n.desde).length - 1, agora = NIVEIS[indice]!, prox = NIVEIS[indice + 1];
  return { indice, nome: agora.nome, certas, seguinte: prox?.nome ?? null, faltam: prox ? prox.desde - certas : 0, parte: prox ? (certas - agora.desde) / (prox.desde - agora.desde) : 1 };
}

export const totalPessoa = (r: RegrasPremios): number => centimos(Number(r.pessoa_entrada) + Number(r.pessoa_6m) + Number(r.pessoa_12m));
/** Quanto rende um cliente que pague `mes` por mês, em todos os meses que contam. */
export const premioDoCliente = (r: Pick<RegrasPremios, "cliente_pct" | "cliente_meses">, mes: number): number | null => (r.cliente_pct == null ? null : centimos(centimos((mes * Number(r.cliente_pct)) / 100) * r.cliente_meses));
export const percentagem = (n: number): string => `${String(n).replace(".", ",")} %`;
export const textoClienteRegra = (r: Pick<RegrasPremios, "cliente_pct" | "cliente_meses">): string =>
  r.cliente_pct == null ? "A percentagem ainda está por definir" : `${percentagem(Number(r.cliente_pct))} ${r.cliente_meses === 1 ? "da primeira mensalidade" : `das primeiras ${r.cliente_meses} mensalidades`}`;

export const NOME_MARCO: Record<Exclude<Marco, "cliente">, string> = { entrada: "Entrou e assinou", "6m": "6 meses de casa", "12m": "1 ano de casa" };
export const nomeLinha = (l: Pick<LinhaPremio, "marco" | "numero">): string => (l.marco === "cliente" ? `${l.numero}.º mês` : NOME_MARCO[l.marco]);
/** O que diz por baixo de cada prémio. */
export function textoLinha(l: LinhaPremio): string {
  if (l.estado === "pago") return l.pago_em ? `Pago a ${diaPorExtenso(l.pago_em)}` : "Pago";
  if (l.estado === "ganho") return "Ganho, por receber";
  if (l.estado === "perdido") return "Já não acontece";
  return l.quando ? `A ${diaPorExtenso(l.quando)}` : "À espera do contrato";
}

/** Em que pé está, numa frase curta. */
export function situacao(i: Indicacao): { texto: string; tom: "neutro" | "azul" | "ok" | "aviso" | "alerta" } {
  if (i.recusada) return { texto: "Não conta", tom: "alerta" };
  if (i.por_confirmar) return { texto: "A ser confirmada", tom: "aviso" };
  if (i.tipo === "pessoa") {
    if (i.saiu) return { texto: "Já saiu", tom: "neutro" };
    if (i.assinou) return { texto: "Já é colega", tom: "ok" };
    return i.entrou ? { texto: "Falta assinar o contrato", tom: "azul" } : { texto: "Entregue aos recursos humanos", tom: "azul" };
  }
  if (i.que === "aumento") return i.fase === "em_servico" ? { texto: "Já vale", tom: "ok" } : { texto: "Marcado", tom: "azul" };
  if (!i.fase) return { texto: "À espera do comercial", tom: "azul" };
  if (i.fase === "perdido") return { texto: "Não avançou", tom: "neutro" };
  return i.fase === "em_servico" ? { texto: "Em serviço", tom: "ok" } : { texto: NOME_FASE[i.fase], tom: "azul" };
}
/** Quantos passos do percurso do cliente já estão feitos, e quantos há. */
export const passoDoCliente = (f: FaseNegocio | null): { feitos: number; total: number } => ({ feitos: f ? FASES.findIndex((x) => x.id === f) + 1 : 0, total: FASES.length });

/** O que falta no formulário, ou null. */
export function faltaNaIndicacao(d: NovaIndicacao): string | null {
  if (d.tipo === "cliente" && d.empresa.trim().length < 2) return "Falta o nome da empresa ou do edifício.";
  if (d.nome.trim().length < 2) return "Falta o nome.";
  if (!d.telefone.trim() && !d.email.trim()) return "Falta o telefone ou o email.";
  if (d.telefone.trim() && d.telefone.replace(/\D/g, "").length < 9) return "O telefone não parece certo.";
  if (d.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email.trim())) return "O email não parece certo.";
  return d.autorizou ? null : "Confirma que a pessoa sabe que nos deste o contacto.";
}

// ---------- o painel ----------
/** O que o administrador tem de decidir nesta indicação, ou null. */
export function oQueFalta(i: IndicacaoGerida): string | null {
  if (i.recusada) return null;
  if (i.por_confirmar) return i.pista ?? "Está por confirmar.";
  if (i.tipo === "pessoa" && !i.pessoa_id) return i.fichas?.length ? "Já há uma ficha que parece ser desta pessoa." : "Fala com esta pessoa. Quando entrar, liga aqui a ficha dela.";
  if (i.tipo === "cliente" && !i.negocio_id && !i.aumento) return i.negocios?.length ? "Já há um negócio que parece ser este." : "Ainda não está no Pipeline.";
  return null;
}
/** Pede uma decisão já; as pessoas que ainda não entraram só esperam. */
export const porDecidir = (i: IndicacaoGerida): boolean => !!oQueFalta(i) && (i.por_confirmar || i.tipo === "cliente" || !!i.fichas?.length);
export interface PorPagar { quem_id: string; quem: string; empresa: string; total: number; linhas: { texto: string; valor: number }[] }
export function porPagar(i: readonly IndicacaoGerida[]): PorPagar[] {
  const m = new Map<string, PorPagar>();
  for (const x of i) for (const l of x.linhas) if (l.estado === "ganho") {
    const p = m.get(x.quem_id) ?? { quem_id: x.quem_id, quem: x.quem, empresa: x.quem_empresa, total: 0, linhas: [] };
    p.total = centimos(p.total + Number(l.valor)); p.linhas.push({ texto: `${x.empresa ?? x.nome} · ${nomeLinha(l)}`, valor: Number(l.valor) }); m.set(x.quem_id, p);
  }
  return [...m.values()].sort((a, b) => b.total - a.total || a.quem.localeCompare(b.quem, "pt"));
}
export interface Lugar { quem_id: string; quem: string; empresa: string; certas: number; feitas: number; rendeu: number; nivel: string }
/** Quem mais traz: primeiro o que deu certo, depois o que já ganhou. */
export function classificacao(i: readonly IndicacaoGerida[]): Lugar[] {
  const m = new Map<string, IndicacaoGerida[]>();
  for (const x of i) if (!x.recusada) m.set(x.quem_id, [...(m.get(x.quem_id) ?? []), x]);
  return [...m.values()].map((l) => { const s = somas(l), n = nivel(l); return { quem_id: l[0]!.quem_id, quem: l[0]!.quem, empresa: l[0]!.quem_empresa, certas: n.certas, feitas: l.length, rendeu: centimos(s.ganho + s.pago), nivel: n.nome }; })
    .sort((a, b) => b.certas - a.certas || b.rendeu - a.rendeu || b.feitas - a.feitas || a.quem.localeCompare(b.quem, "pt"));
}
export const pagoEm = (i: readonly Indicacao[], ano: string): number => centimos(linhas(i).filter((l) => l.estado === "pago" && l.pago_em?.startsWith(ano)).reduce((s, l) => s + Number(l.valor), 0));

export interface FormRegras { ativo: boolean; pessoa_entrada: string; pessoa_6m: string; pessoa_12m: string; cliente_pct: string; cliente_meses: string }
const escrito = (n: number | null): string => (n == null ? "" : String(Number(n)).replace(".", ","));
export const formDasRegras = (r: RegrasPremios): FormRegras => ({ ativo: r.ativo, pessoa_entrada: escrito(r.pessoa_entrada), pessoa_6m: escrito(r.pessoa_6m), pessoa_12m: escrito(r.pessoa_12m), cliente_pct: escrito(r.cliente_pct), cliente_meses: String(r.cliente_meses) });
export function regrasDoForm(f: FormRegras): { regras: RegrasPremios } | { erro: string } {
  const n = (t: string): number => (/^\d{1,5}([.,]\d{1,2})?$/.test(t.trim()) ? Number(t.trim().replace(",", ".")) : NaN);
  const e = n(f.pessoa_entrada), s = n(f.pessoa_6m), d = n(f.pessoa_12m), p = f.cliente_pct.trim() ? n(f.cliente_pct) : null, m = Number(f.cliente_meses);
  if ([e, s, d].some((x) => Number.isNaN(x) || x > 10_000)) return { erro: "Vê os três valores por trazer uma pessoa." };
  if (p !== null && (Number.isNaN(p) || p <= 0 || p > 100)) return { erro: "A percentagem é um número entre 0 e 100." };
  if (!Number.isInteger(m) || m < 1 || m > 24) return { erro: "Os meses são um número de 1 a 24." };
  return { regras: { ativo: f.ativo, pessoa_entrada: e, pessoa_6m: s, pessoa_12m: d, cliente_pct: p, cliente_meses: m } };
}
export { dinheiro };
