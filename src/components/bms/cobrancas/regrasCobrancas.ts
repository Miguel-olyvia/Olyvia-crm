// Cobranças da BMG Services (23/12/2026, migração 20270170300000): o que os clientes têm a pagar todos os meses, os trabalhos extra e o
// que se cobrou à mão. São valores a pagar; a fatura certificada emite-se no TOConline. Regras puras, com testes.
import type { Contrato } from "@/lib/bms/tiposOperacao";
import { euros } from "@/lib/bms/tipos";
import type { Tom } from "../pecas";
import { PERIODICIDADES, eUnica, telefoneLimpo } from "../percurso/regrasPercurso";
import { diaLisboa } from "../tarefas/regrasTarefas";

export interface Cobranca {
  id: string; cliente_id: string; /** Sem contrato: um trabalho extra (`pedido_id`) ou uma cobrança à mão. */ contrato_id: string | null; pedido_id: string | null;
  descricao: string; periodo_inicio: string; periodo_fim: string; valor: number | string; iva_taxa: number | string; total: number | string; vencimento: string;
  estado: "preparada" | "paga" | "anulada"; pagamento_avisado_em: string | null; paga_em: string | null; documento: string | null;
  lembrada_em: string | null; lembretes: number; anulada_em: string | null; motivo_anulacao: string | null;
}
export type ContratoCobrado = Pick<Contrato, "id" | "cliente_id" | "titulo" | "estado" | "data_inicio" | "data_fim" | "tem_avenca" | "valor_avenca" | "periodicidade_pagamento"> & { proposta_id: string | null; cobranca_desde: string | null; iva_taxa: number | null };

export type SituacaoCobranca = "avisada" | "atraso" | "a_receber" | "paga" | "anulada";
export const situacaoDaCobranca = (c: Pick<Cobranca, "estado" | "pagamento_avisado_em" | "vencimento">, hoje: string): SituacaoCobranca =>
  c.estado !== "preparada" ? c.estado : c.pagamento_avisado_em ? "avisada" : c.vencimento < hoje ? "atraso" : "a_receber";

const meioDia = (d: string) => new Date(`${d.slice(0, 10)}T12:00:00Z`);
const fmt = (o: Intl.DateTimeFormatOptions) => { const f = new Intl.DateTimeFormat("pt-PT", { ...o, timeZone: "UTC" }); return (d: string) => f.format(meioDia(d)); };
const nomeMes = fmt({ month: "long" }), mesAno = fmt({ month: "long", year: "numeric" }); const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
/** Uma cobrança (ou a passagem de uma renovação) que a base não conseguiu fazer. Volta a tentar todas as noites. */
export interface FalhaCobranca { tipo: "contrato" | "pedido" | "renovacao" | "geral"; alvo: string; nome: string | null; erro: string }
const FALHOU: Record<FalhaCobranca["tipo"], string> = { contrato: "O pagamento desta avença não foi criado", pedido: "Este trabalho extra não ficou por cobrar", renovacao: "As rotinas não passaram para o contrato novo", geral: "Nenhuma avença foi vista esta noite" };
export const textoDaFalha = (f: FalhaCobranca): string => FALHOU[f.tipo];

/** «8 jan». Escrito à mão porque o «mês curto» do pt-PT muda com o browser: uns escrevem «8 de jan.», outros «8/01». */
export const diaMes = (d: string): string => `${Number(d.slice(8, 10))} ${MESES[Number(d.slice(5, 7)) - 1]}`;
const dias = (de: string, ate: string): number => Math.round((meioDia(ate).getTime() - meioDia(de).getTime()) / 864e5);
const ultimoDoMes = (d: string): boolean => { const x = meioDia(d); x.setUTCDate(x.getUTCDate() + 1); return x.getUTCDate() === 1; };
const maiuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** «Janeiro de 2027», «Janeiro a março de 2027» ou «15 jan a 14 fev». Um trabalho de um só dia diz o dia. */
export function periodoDaCobranca(c: Pick<Cobranca, "periodo_inicio" | "periodo_fim">): string {
  const { periodo_inicio: a, periodo_fim: b } = c;
  if (a === b) return maiuscula(diaMes(a));
  if (a.slice(8, 10) !== "01" || !ultimoDoMes(b)) return `${diaMes(a)} a ${diaMes(b)}`;
  return maiuscula(a.slice(0, 7) === b.slice(0, 7) ? mesAno(a) : `${a.slice(0, 4) === b.slice(0, 4) ? nomeMes(a) : mesAno(a)} a ${mesAno(b)}`);
}

/** Uma linha com o que se passa, e o tom dela. */
export function estadoDaCobranca(c: Cobranca, hoje: string): { texto: string; tom: Tom } {
  const n = dias(c.vencimento, hoje);
  switch (situacaoDaCobranca(c, hoje)) {
    case "avisada": return { texto: `Diz que pagou a ${diaMes(diaLisboa(c.pagamento_avisado_em!))}`, tom: "azul" };
    case "atraso": return { texto: n === 1 ? "Era até ontem" : `Em atraso há ${n} dias`, tom: "alerta" };
    case "a_receber": return { texto: n === 0 ? "Até hoje" : n === -1 ? "Até amanhã" : `Até ${diaMes(c.vencimento)}`, tom: "neutro" };
    case "paga": return { texto: c.paga_em ? `Pago a ${diaMes(diaLisboa(c.paga_em))}` : "Pago", tom: "ok" };
    default: return { texto: "Anulada", tom: "neutro" };
  }
}

/** Depois de um lembrete espera-se três dias antes de voltar a pedir. */
export const DIAS_ENTRE_LEMBRETES = 3;
/** Está em atraso e é altura de dizer alguma coisa ao cliente. */
export const porLembrar = (c: Pick<Cobranca, "estado" | "pagamento_avisado_em" | "vencimento" | "lembrada_em">, hoje: string): boolean =>
  situacaoDaCobranca(c, hoje) === "atraso" && (!c.lembrada_em || dias(diaLisboa(c.lembrada_em), hoje) >= DIAS_ENTRE_LEMBRETES);

const somar = (l: readonly Cobranca[]) => Math.round(l.reduce((s, c) => s + Number(c.total) * 100, 0)) / 100;
export interface NumerosCobrancas { porReceber: number; emAtraso: number; nAtraso: number; recebidoMes: number; porMes: number }
export function numerosDasCobrancas(l: readonly Cobranca[], contratos: readonly ContratoCobrado[], hoje: string): NumerosCobrancas {
  const abertas = l.filter((c) => c.estado === "preparada"), atraso = abertas.filter((c) => situacaoDaCobranca(c, hoje) === "atraso");
  return {
    porReceber: somar(abertas), emAtraso: somar(atraso), nAtraso: atraso.length,
    recebidoMes: somar(l.filter((c) => c.estado === "paga" && c.paga_em && diaLisboa(c.paga_em).slice(0, 7) === hoje.slice(0, 7))),
    porMes: Math.round(contratos.filter(cobraSe).reduce((s, c) => s + (Number(c.valor_avenca) / mesesDaPeriodicidade(c.periodicidade_pagamento)!) * 100, 0)) / 100,
  };
}

/** As que estão por tratar, em grupos: primeiro o que já deve ter entrado, depois o que falhou, depois o que ainda está no prazo. */
export function gruposPorTratar(l: readonly Cobranca[], hoje: string): { id: "avisada" | "atraso" | "a_receber"; nome: string; itens: Cobranca[] }[] {
  const nomes = { avisada: "Dizem que já pagaram", atraso: "Em atraso", a_receber: "A receber" } as const;
  return (["avisada", "atraso", "a_receber"] as const)
    .map((id) => ({ id, nome: nomes[id], itens: l.filter((c) => situacaoDaCobranca(c, hoje) === id).sort((a, b) => a.vencimento.localeCompare(b.vencimento) || a.id.localeCompare(b.id)) }))
    .filter((g) => g.itens.length);
}

const limpo = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** Procura no nome do cliente, na descrição e no número da fatura. */
export function procurar(l: readonly Cobranca[], texto: string, cliente: (id: string) => string | undefined): Cobranca[] {
  const p = limpo(texto).split(/\s+/).filter(Boolean);
  return p.length ? l.filter((c) => { const t = limpo([cliente(c.cliente_id), c.descricao, c.documento, periodoDaCobranca(c)].filter(Boolean).join(" ")); return p.every((x) => t.includes(x)); }) : [...l];
}

// ------------------------------------------------------------------------------------------------------------------ os contratos
/** Os meses de cada pagamento; `null` quando está escrito de uma maneira que a base não sabe contar («De 2 em 2 meses»). */
export const mesesDaPeriodicidade = (p: string | null | undefined): number | null => PERIODICIDADES.find((x) => x.id.toLowerCase() === (p ?? "").trim().toLowerCase())?.meses ?? null;
/** Uma avença ativa que já se cobra sozinha. */
export const cobraSe = (c: ContratoCobrado): boolean => c.estado === "ativo" && c.tem_avenca && Number(c.valor_avenca) > 0 && (!!c.proposta_id || !!c.cobranca_desde) && mesesDaPeriodicidade(c.periodicidade_pagamento) !== null;
/** Uma avença ativa, com valor, que ninguém está a cobrar: um contrato em papel. */
export const porLigar = (c: ContratoCobrado, hoje: string): boolean => c.estado === "ativo" && c.tem_avenca && Number(c.valor_avenca) > 0 && !cobraSe(c) && !eUnica(c.periodicidade_pagamento) && (!c.data_fim || c.data_fim >= hoje);

/** Soma meses como a base: 31 de janeiro mais um mês é o último de fevereiro. */
export function somarMeses(d: string, n: number): string {
  const x = meioDia(d), dia = x.getUTCDate();
  x.setUTCDate(1); x.setUTCMonth(x.getUTCMonth() + n);
  x.setUTCDate(Math.min(dia, new Date(Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 0)).getUTCDate()));
  return x.toISOString().slice(0, 10);
}
/** O primeiro período que ainda não começou, contado desde o início do contrato: é por onde se começa a cobrar. */
export function proximoPeriodo(inicio: string, meses: number, hoje: string): string {
  for (let i = 0; i < 1200; i++) { const d = somarMeses(inicio, i * meses); if (d >= hoje) return d; }
  return hoje;
}

// ------------------------------------------------------------------------------------------------------------------ as mensagens
/** O que se manda ao cliente. Sem ameaças: quase sempre é esquecimento. */
export function textoDoPagamento(contacto: string | null, c: Pick<Cobranca, "descricao" | "periodo_inicio" | "periodo_fim" | "total" | "vencimento">, hoje: string, comoPagar: string | null): string {
  const nome = (contacto ?? "").trim().split(/\s+/)[0], atraso = c.vencimento < hoje;
  return [
    `Olá${nome ? ` ${nome}` : ""}. ${atraso ? "Ainda não vimos chegar" : "Lembramos"} o pagamento de ${euros(Number(c.total))}: ${c.descricao} (${periodoDaCobranca(c)}), com data de ${diaMes(c.vencimento)}.`,
    "Se já pagou, diga-nos ou toque em «Já paguei» no seu portal.", comoPagar?.trim() ? `Como pagar:\n${comoPagar.trim()}` : null, "BMG Services",
  ].filter(Boolean).join("\n\n");
}
export const temContacto = (c: { contacto_telefone?: string | null; contacto_email?: string | null } | undefined): boolean => !!telefoneLimpo(c?.contacto_telefone) || !!c?.contacto_email;

export interface FormCobranca { cliente_id: string; descricao: string; valor: string; iva_taxa: string; vencimento: string }
export function validarCobranca(f: FormCobranca, valor: number | null, hoje: string): string | null {
  if (!f.cliente_id) return "Escolhe o cliente.";
  if (!f.descricao.trim()) return "Escreve o que se está a cobrar.";
  if (!valor || valor <= 0) return "Escreve o valor.";
  if (valor > 1_000_000) return "O valor é demasiado alto.";
  return !f.vencimento || f.vencimento < hoje ? "Escolhe até quando se paga: de hoje em diante." : null;
}
