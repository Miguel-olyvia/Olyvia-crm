// O Controlo de Gestão da BMG (23/12/2026): quanto entra, quanto custa o trabalho e o que sobra, por mês, por empresa e por cliente.
// Regras puras, com testes. A receita vem das avenças em vigor e do que se cobra à parte; o custo vem das horas dos técnicos (do check-in
// ao check-out; o que ainda não se fez conta pela duração prevista). O que não se sabe diz-se, não se inventa.
import type { Servico } from "@/lib/bms/tipos";
import { mesesDaPeriodicidade } from "../cobrancas/regrasCobrancas";
import { eUnica } from "../percurso/regrasPercurso";
import { diaLisboa } from "../tarefas/regrasTarefas";
import type { Mapa } from "./mapaOrcamento";

export type Lado = Servico | "outro";
export interface ContratoGestao { id: string; cliente_id: string; titulo: string; estado: string; data_inicio: string; data_fim: string | null; tem_avenca: boolean; valor_avenca: number | null; periodicidade_pagamento: string | null; linhas?: unknown }
export interface FaturaGestao { cliente_id: string; contrato_id: string | null; pedido_id: string | null; valor: number; total: number; vencimento: string; estado: string; pagamento_avisado_em?: string | null; paga_em: string | null; created_at: string; periodo_inicio?: string | null; periodo_fim?: string | null; /** O serviço do pedido que lhe deu origem, se se souber. */ servico?: Servico | null }
export interface TarefaGestao { id: string; cliente_id: string; servico: Servico; inicio_previsto: string; duracao_min: number; estado: string; tecnico_pessoa_id: string | null; tecnico_nome: string | null; checkin_em: string | null; checkout_em: string | null }
/** Um serviço marcado para os próximos 28 dias. */
export interface Marcada { cliente_id: string; servico: Servico; inicio_previsto: string; estado: string }
/** O que custa uma pessoa: à hora, ou por visita se é de fora e assim o cobra. */
export interface CustoPessoa { hora: number | null; visita?: number | null }
export interface DadosGestao { contratos: readonly ContratoGestao[]; faturas: readonly FaturaGestao[]; tarefas: readonly TarefaGestao[]; custos: ReadonlyMap<string, CustoPessoa>; estrelas: ReadonlyMap<string, number>; /** AAAA-MM-DD */ hoje: string; /** Quem vê a página pode ver o custo de toda a gente. */ veCustos?: boolean; /** O que está marcado de hoje a 28 dias. */ marcadas?: readonly Marcada[] }

export interface Conta {
  avencas: number; extras: number; receita: number;
  /** O que já se fez e o que ainda está marcado para este mês. */ custoFeito: number; custoPorFazer: number; custo: number;
  margem: number; /** Em percentagem da receita; `null` sem receita, sem trabalho registado ou se faltar o custo de algum serviço. */ percentagem: number | null;
  minutosFeitos: number; minutosPorFazer: number; feitas: number; porFazer: number;
  /** Serviços sem custo por hora conhecido: ficam fora do custo. */ semCusto: number;
  /** Paga avença e não há um único serviço no mês: o custo não é zero, é desconhecido. */ semTrabalho: boolean;
  /** Serviços ainda sem técnico, contados pela média da empresa. */ estimadas: number;
}
export const contaVazia = (): Conta => ({ avencas: 0, extras: 0, receita: 0, custoFeito: 0, custoPorFazer: 0, custo: 0, margem: 0, percentagem: null, minutosFeitos: 0, minutosPorFazer: 0, feitas: 0, porFazer: 0, semCusto: 0, semTrabalho: false, estimadas: 0 });
/** Falta alguma coisa para se saber a margem. */
export const margemPorSaber = (c: Pick<Conta, "semCusto" | "semTrabalho">): boolean => c.semCusto > 0 || c.semTrabalho;

const euros2 = (n: number): number => Math.round(n * 100) / 100;
export const mesDe = (dia: string): string => dia.slice(0, 7);
export const ultimoDia = (mes: string): string => { const [a, m] = mes.split("-").map(Number); return `${mes}-${String(new Date(Date.UTC(a!, m!, 0)).getUTCDate()).padStart(2, "0")}`; };
export const somarAoMes = (mes: string, n: number): string => { const [a, m] = mes.split("-").map(Number), d = new Date(Date.UTC(a!, m! - 1 + n, 1)); return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`; };
const NOMES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export const nomeDoMes = (mes: string): string => NOMES[Number(mes.slice(5)) - 1]!;

/** O custo e a margem por extenso: faltando o custo de algum serviço, o custo é um mínimo e a margem não se sabe. */
export const custoTexto = (c: Pick<Conta, "custo" | "semCusto" | "semTrabalho">, f: (n: number) => string): string => (!margemPorSaber(c) ? f(c.custo) : c.custo > 0 ? `${f(c.custo)} ou mais` : "Por saber");
export const margemTexto = (c: Pick<Conta, "margem" | "semCusto" | "semTrabalho">, f: (n: number) => string): string => (margemPorSaber(c) ? "Por saber" : f(c.margem));

/** A avença de um contrato por mês, sem IVA. O valor do contrato é o de cada pagamento, que pode ser de três em três meses; `null` se não se sabe de quanto em quanto tempo se paga. */
export function avencaPorMes(c: Pick<ContratoGestao, "tem_avenca" | "valor_avenca" | "periodicidade_pagamento">): number | null {
  if (!c.tem_avenca || !(Number(c.valor_avenca) > 0) || eUnica(c.periodicidade_pagamento)) return 0;
  const meses = mesesDaPeriodicidade(c.periodicidade_pagamento);
  return meses ? Number(c.valor_avenca) / meses : null;
}
const dias = (de: string, ate: string): number => Math.round((Date.parse(ate) - Date.parse(de)) / 864e5) + 1;
/** Quanto de uma cobrança é deste mês, pelos dias que ela cobre; sem período, é toda do mês em que se criou. */
export function faturaNoMes(f: Pick<FaturaGestao, "valor" | "created_at" | "periodo_inicio" | "periodo_fim">, mes: string): number {
  if (!f.periodo_inicio || !f.periodo_fim) return mesDe(diaLisboa(f.created_at)) === mes ? Number(f.valor) : 0;
  const a = `${mes}-01`, b = ultimoDia(mes), de = f.periodo_inicio > a ? f.periodo_inicio : a, ate = f.periodo_fim < b ? f.periodo_fim : b;
  return de > ate ? 0 : (Number(f.valor) * dias(de, ate)) / dias(f.periodo_inicio, f.periodo_fim);
}
/** Parado sem se saber desde quando: do que passou, só as cobranças dizem quanto entrou. */
const paradoSemData = (c: Pick<ContratoGestao, "estado" | "data_fim">): boolean => c.estado === "suspenso" || (c.estado === "terminado" && !c.data_fim);
/** A parte do mês em que o contrato esteve em vigor (0 a 1). Suspenso ou por começar não conta. */
export function parteDoMes(c: Pick<ContratoGestao, "estado" | "data_inicio" | "data_fim">, mes: string): number {
  if (c.estado !== "ativo" && !(c.estado === "terminado" && c.data_fim)) return 0;
  const fim = ultimoDia(mes), de = c.data_inicio > `${mes}-01` ? c.data_inicio : `${mes}-01`, ate = c.data_fim && c.data_fim < fim ? c.data_fim : fim;
  return de > ate ? 0 : (Number(ate.slice(8, 10)) - Number(de.slice(8, 10)) + 1) / Number(fim.slice(8, 10));
}
/** Como a avença se reparte pelos serviços, pelo que o cliente aceitou. Um contrato sem linhas fica por repartir. */
export function partesDoContrato(linhas: unknown): Map<Lado, number> {
  const m = new Map<Lado, number>();
  for (const l of Array.isArray(linhas) ? linhas : []) { const s = l?.servico, v = Number(l?.valor); if ((s === "limpeza" || s === "manutencao" || s === "concierge") && v > 0) m.set(s, (m.get(s) ?? 0) + v); }
  const total = [...m.values()].reduce((a, b) => a + b, 0);
  return total > 0 ? new Map([...m].map(([s, v]) => [s, v / total])) : new Map([["outro", 1]]);
}

/** Os serviços que cada cliente tem, pelas horas marcadas: servem para repartir a avença de um contrato em papel, que não diz de que é. */
function horasPorCliente(d: DadosGestao): Map<string, Map<Lado, number>> {
  const m = new Map<string, Map<Lado, number>>();
  for (const t of d.tarefas) { if (t.estado === "cancelada") continue; const c = m.get(t.cliente_id) ?? new Map<Lado, number>(); c.set(t.servico, (c.get(t.servico) ?? 0) + t.duracao_min); m.set(t.cliente_id, c); }
  for (const c of m.values()) { const total = [...c.values()].reduce((a, b) => a + b, 0); for (const [s, v] of c) c.set(s, total > 0 ? v / total : 1 / c.size); }
  return m;
}

/** Um check-out esquecido não pode custar um dia inteiro: acima disto conta a duração prevista. */
export const MAX_MINUTOS = 14 * 60;
export function minutosFeitos(t: Pick<TarefaGestao, "checkin_em" | "checkout_em" | "duracao_min">): number {
  const m = t.checkin_em && t.checkout_em ? (Date.parse(t.checkout_em) - Date.parse(t.checkin_em)) / 60_000 : NaN;
  return m >= 0 && m <= MAX_MINUTOS ? Math.round(m) : t.duracao_min;
}
/** O custo médio de uma hora em cada serviço, de quem o faz: serve para o que ainda não tem técnico. */
function medias(d: DadosGestao): Map<Servico, number> {
  const soma = new Map<Servico, Map<string, number>>();
  for (const t of d.tarefas) { const h = t.tecnico_pessoa_id ? d.custos.get(t.tecnico_pessoa_id)?.hora : null; if (h) { const m = soma.get(t.servico) ?? new Map<string, number>(); m.set(t.tecnico_pessoa_id!, h); soma.set(t.servico, m); } }
  return new Map([...soma].map(([s, m]) => [s, [...m.values()].reduce((a, b) => a + b, 0) / m.size]));
}

export interface Mes { mes: string; /** Contratos em vigor de que não se sabe de quanto em quanto tempo se paga: ficam fora da receita. */ semPrazo: ContratoGestao[]; /** Há avenças de contratos em papel repartidas pelas horas de cada serviço. */ repartidas: boolean; total: Conta; porServico: Map<Lado, Conta>; porCliente: Map<string, Conta>; porPessoa: Map<string, Pessoa> }
export interface Pessoa { id: string; nome: string; servicos: Set<Servico>; feitas: number; minutos: number; custo: number | null; aHoras: number; comHora: number; estrelas: number | null; nEstrelas: number }

/** As contas de um mês. `so`: só um serviço (uma das empresas). */
export function contasDoMes(d: DadosGestao, mes: string, so?: Servico): Mes {
  const r: Mes = { mes, semPrazo: [], repartidas: false, total: contaVazia(), porServico: new Map(), porCliente: new Map(), porPessoa: new Map() }, atual = mes === mesDe(d.hoje), media = medias(d), peloTrabalho = horasPorCliente(d);
  const em = <K,>(m: Map<K, Conta>, k: K): Conta => { let c = m.get(k); if (!c) m.set(k, (c = contaVazia())); return c; };
  const somar = (lado: Lado, cliente: string, f: (c: Conta) => void) => { if (so && lado !== so) return; f(r.total); f(em(r.porServico, lado)); f(em(r.porCliente, cliente)); };

  for (const c of d.contratos) {
    // um trabalho de uma só vez vale inteiro no mês em que se faz, e não é avença
    if (eUnica(c.periodicidade_pagamento)) {
      if (mesDe(c.data_inicio) === mes && (c.estado === "ativo" || c.estado === "terminado")) for (const [lado, p] of partesDoContrato(c.linhas)) somar(lado, c.cliente_id, (x) => { x.extras += Number(c.valor_avenca ?? 0) * p; });
      continue;
    }
    const porMes = avencaPorMes(c), parte = parteDoMes(c, mes);
    if (porMes === null && parte > 0) r.semPrazo.push(c);
    const v = paradoSemData(c) ? d.faturas.reduce((s, f) => s + (f.contrato_id === c.id && f.estado !== "anulada" ? faturaNoMes(f, mes) : 0), 0) : (porMes ?? 0) * parte;
    if (!(v > 0)) continue;
    const pelasLinhas = partesDoContrato(c.linhas), partes = pelasLinhas.has("outro") ? peloTrabalho.get(c.cliente_id) ?? pelasLinhas : pelasLinhas;
    if (partes !== pelasLinhas) r.repartidas = true;
    for (const [lado, p] of partes) somar(lado, c.cliente_id, (x) => { x.avencas += v * p; });
  }
  // o que se cobra fora da avença conta no mês em que se criou a cobrança
  for (const f of d.faturas) if (!f.contrato_id && f.estado !== "anulada" && mesDe(diaLisboa(f.created_at)) === mes) somar(f.servico ?? "outro", f.cliente_id, (x) => { x.extras += Number(f.valor); });

  for (const t of d.tarefas) {
    if (t.estado === "cancelada" || mesDe(diaLisboa(t.inicio_previsto)) !== mes) continue;
    const feita = t.estado === "concluida", minutos = feita ? minutosFeitos(t) : t.duracao_min;
    // num mês que já acabou, o que ficou por fazer não custou nada
    if (!feita && !atual) continue;
    const p = t.tecnico_pessoa_id ? d.custos.get(t.tecnico_pessoa_id) : undefined, hora = t.tecnico_pessoa_id ? p?.hora : media.get(t.servico);
    const custo = p?.visita ? p.visita : hora ? (minutos / 60) * hora : null;
    somar(t.servico, t.cliente_id, (x) => {
      if (feita) { x.feitas++; x.minutosFeitos += minutos; } else { x.porFazer++; x.minutosPorFazer += minutos; }
      if (custo == null) x.semCusto++; else if (feita) x.custoFeito += custo; else x.custoPorFazer += custo;
      if (!t.tecnico_pessoa_id && custo != null) x.estimadas++;
    });
    if (feita && t.tecnico_pessoa_id && (!so || t.servico === so)) {
      const e = r.porPessoa.get(t.tecnico_pessoa_id) ?? { id: t.tecnico_pessoa_id, nome: t.tecnico_nome ?? "Sem nome", servicos: new Set<Servico>(), feitas: 0, minutos: 0, custo: 0, aHoras: 0, comHora: 0, estrelas: null, nEstrelas: 0 };
      e.servicos.add(t.servico); e.feitas++; e.minutos += minutos; e.custo = custo == null || e.custo == null ? null : e.custo + custo;
      if (t.checkin_em) { e.comHora++; if (Date.parse(t.checkin_em) <= Date.parse(t.inicio_previsto) + 15 * 60_000) e.aHoras++; }
      const s = d.estrelas.get(t.id); if (s) { e.estrelas = ((e.estrelas ?? 0) * e.nEstrelas + s) / (e.nEstrelas + 1); e.nEstrelas++; }
      r.porPessoa.set(e.id, e);
    }
  }
  for (const c of [r.total, ...r.porServico.values(), ...r.porCliente.values()]) {
    for (const k of ["avencas", "extras", "custoFeito", "custoPorFazer"] as const) c[k] = euros2(c[k]);
    c.receita = euros2(c.avencas + c.extras); c.custo = euros2(c.custoFeito + c.custoPorFazer); c.margem = euros2(c.receita - c.custo);
    c.semTrabalho = c.avencas > 0 && !c.feitas && !c.porFazer;
    c.percentagem = c.receita > 0 && !margemPorSaber(c) ? (c.margem / c.receita) * 100 : null;
  }
  return r;
}

/** O dinheiro que mexeu no mês, com IVA, e o que está por receber agora. */
export function dinheiroDoMes(faturas: readonly FaturaGestao[], mes: string, hoje: string): { faturado: number; recebido: number; porReceber: number; emAtraso: number; nAtraso: number } {
  const soma = (l: readonly FaturaGestao[]) => euros2(l.reduce((s, f) => s + Number(f.total), 0)), vivas = faturas.filter((f) => f.estado !== "anulada"), abertas = vivas.filter((f) => f.estado === "preparada"), atraso = abertas.filter((f) => f.vencimento < hoje && !f.pagamento_avisado_em);
  return { faturado: soma(vivas.filter((f) => mesDe(diaLisboa(f.created_at)) === mes)), recebido: soma(vivas.filter((f) => f.estado === "paga" && f.paga_em && mesDe(diaLisboa(f.paga_em)) === mes)), porReceber: soma(abertas), emAtraso: soma(atraso), nAtraso: atraso.length };
}

/** O topo do eixo: um número redondo acima do maior valor. */
export function topo(max: number): number {
  if (!(max > 0)) return 100;
  const p = 10 ** Math.floor(Math.log10(max));
  return [1, 2, 2.5, 5, 10].map((x) => x * p).find((x) => x >= max)!;
}

export interface Decisao { id: string; tom: "alerta" | "aviso"; titulo: string; detalhe: string; para: string; /** O dinheiro em jogo, se se souber. */ valor?: number }
export const DIAS_DE_RENOVAR = 60;
/** O que pede uma decisão, do mais caro para o menos. */
export function decisoes({ d, m, alvo, cliente, dinheiro, emRenovacao, orcamento = null, porCobrar = 0 }: {
  d: DadosGestao; m: Mes; /** A margem que a casa quer, em percentagem; `null` se não se leu. */ alvo: number | null; cliente: (id: string) => string; dinheiro: (n: number) => string; /** Contratos que já têm a renovação a andar; `null` enquanto não se sabe. */ emRenovacao: ReadonlySet<string> | null;
  /** O orçamento, só no mês a decorrer: diz quem perde dinheiro antes de haver trabalho registado. */ orcamento?: Pick<Mapa, "clientes"> | null; /** O que os contratos valem neste mês e ainda não se cobrou. */ porCobrar?: number;
}): Decisao[] {
  const r: { peso: number; x: Decisao }[] = [], atraso = dinheiroDoMes(d.faturas, m.mes, d.hoje);
  for (const [id, c] of m.porCliente) {
    if (!(c.receita > 0) || margemPorSaber(c)) continue;
    if (c.margem < 0) r.push({ peso: 1e6 - c.margem, x: { id: `perde-${id}`, tom: "alerta", titulo: `${cliente(id)} dá prejuízo`, detalhe: `Custa mais ${dinheiro(-c.margem)} do que paga este mês`, para: `/bmg/clientes/${id}?sep=contratos`, valor: -c.margem } });
    else if (alvo !== null && c.percentagem! < alvo / 2) r.push({ peso: (alvo / 100) * c.receita - c.margem, x: { id: `margem-${id}`, tom: "aviso", titulo: `${cliente(id)} fica com ${Math.round(c.percentagem!)} % de margem`, detalhe: `O objetivo é ${Math.round(alvo)} %. Faltam ${dinheiro((alvo / 100) * c.receita - c.margem)} por mês`, para: `/bmg/clientes/${id}?sep=contratos`, valor: (alvo / 100) * c.receita - c.margem } });
  }
  // sem o trabalho todo registado, quem perde dinheiro vê-se pelo orçamento
  for (const c of orcamento?.clientes ?? []) {
    const feito = m.porCliente.get(c.id);
    if (c.certeza === "porsaber" || !(c.avenca > 0) || c.margem >= 0 || (feito && feito.receita > 0 && !margemPorSaber(feito))) continue;
    r.push({ peso: 1e6 - c.margem, x: { id: `perde-${c.id}`, tom: "alerta", titulo: `${cliente(c.id)} dá prejuízo`, detalhe: `Pelo orçamento, custa mais ${dinheiro(-c.margem)} por mês do que paga`, para: `/bmg/clientes/${c.id}?sep=contratos`, valor: -c.margem } });
  }
  if (porCobrar >= 1) r.push({ peso: 1e6 + porCobrar, x: { id: "por-cobrar", tom: "aviso", titulo: `${dinheiro(porCobrar)} de ${nomeDoMes(m.mes)} por cobrar`, detalhe: "Sem IVA. É o que os contratos valem e ainda não tem cobrança na Olyvia", para: "/bmg/cobrancas", valor: porCobrar } });
  if (atraso.nAtraso) r.push({ peso: 1e5 + atraso.emAtraso, x: { id: "atraso", tom: "alerta", titulo: `${dinheiro(atraso.emAtraso)} em atraso`, detalhe: atraso.nAtraso === 1 ? "Um pagamento passou do prazo" : `${atraso.nAtraso} pagamentos passaram do prazo`, para: "/bmg/cobrancas", valor: atraso.emAtraso } });
  const ate = new Date(Date.parse(`${d.hoje}T12:00:00Z`) + DIAS_DE_RENOVAR * 864e5).toISOString().slice(0, 10);
  for (const c of m.semPrazo) r.push({ peso: 2e4, x: { id: `prazo-${c.id}`, tom: "aviso", titulo: `Falta a periodicidade no contrato de ${cliente(c.cliente_id)}`, detalhe: `Diz ${dinheiro(Number(c.valor_avenca))}, mas não de quanto em quanto tempo. Não entra na receita`, para: `/bmg/clientes/${c.cliente_id}?sep=contratos` } });
  if (emRenovacao) for (const c of d.contratos) if (c.estado === "ativo" && !eUnica(c.periodicidade_pagamento) && c.data_fim && c.data_fim >= d.hoje && c.data_fim <= ate && !emRenovacao.has(c.id)) {
    const dias = Math.round((Date.parse(c.data_fim) - Date.parse(d.hoje)) / 864e5), porMes = avencaPorMes(c);
    r.push({ peso: (porMes ?? 0) * 12, x: { id: `fim-${c.id}`, tom: "aviso", titulo: `O contrato de ${cliente(c.cliente_id)} acaba ${dias === 0 ? "hoje" : dias === 1 ? "amanhã" : `daqui a ${dias} dias`}`, detalhe: `${porMes ? `São ${dinheiro(porMes)} por mês. ` : ""}A renovação ainda não começou`, para: `/bmg/clientes/${c.cliente_id}?sep=contratos`, valor: porMes ?? undefined } });
  }
  const semCusto = new Set(d.tarefas.filter((t) => t.tecnico_pessoa_id && t.estado !== "cancelada" && mesDe(diaLisboa(t.inicio_previsto)) === m.mes && !d.custos.get(t.tecnico_pessoa_id)?.hora && !d.custos.get(t.tecnico_pessoa_id)?.visita).map((t) => t.tecnico_pessoa_id));
  if (semCusto.size && d.veCustos !== false) r.push({ peso: 1e4, x: { id: "sem-custo", tom: "aviso", titulo: semCusto.size === 1 ? "Um técnico sem custo por hora" : `${semCusto.size} técnicos sem custo por hora`, detalhe: "Sem isso não se sabe a margem dos clientes onde trabalham", para: "/bmg/tecnicos" } });
  if (m.total.semTrabalho) r.push({ peso: 1e4, x: { id: "sem-trabalho", tom: "aviso", titulo: "Falta registar o trabalho", detalhe: `Os contratos valem ${dinheiro(m.total.avencas)} neste mês, mas não há um único serviço registado. ${orcamento ? "Sem isso só se vê a margem do orçamento, não a verdadeira" : "Sem isso não se sabe a margem"}`, para: "/bmg/clientes?ver=semRotinas" } });
  return r.sort((a, b) => b.peso - a.peso).map((x) => x.x);
}

/** O que cobram os técnicos de fora: o preço aceite por hora no serviço deles; sem esse, o preço por visita. */
export function custosDeFora(tecnicos: readonly { pessoa_id: string | null; fornecedor_id?: string; servico: Servico }[], servicos: readonly { fornecedor_id?: string; servico: Servico; preco: number | null; unidade: string; estado: string }[]): Map<string, CustoPessoa> {
  const m = new Map<string, CustoPessoa>();
  for (const t of tecnicos) {
    if (!t.pessoa_id || !t.fornecedor_id) continue;
    const l = servicos.filter((s) => s.fornecedor_id === t.fornecedor_id && s.servico === t.servico && s.estado === "aceite" && Number(s.preco) > 0), media = (u: string) => { const x = l.filter((s) => s.unidade === u).map((s) => Number(s.preco)); return x.length ? x.reduce((a, b) => a + b, 0) / x.length : null; };
    const hora = media("hora");
    m.set(t.pessoa_id, { hora, visita: hora ? null : media("visita") });
  }
  return m;
}
