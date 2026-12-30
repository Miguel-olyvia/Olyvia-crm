// O pulso do Controlo de Gestão (24/12/2026): os cinco números com estado, o que se passa hoje, o caminho do dinheiro, para onde vai cada
// euro, a história do mês e a simulação. Regras puras, com testes. Tudo sai das contas de contasGestao.ts: aqui não se fazem contas novas à margem.
import { SERVICOS, type Negocio, type Servico } from "@/lib/bms/tipos";
import { diaLisboa } from "../tarefas/regrasTarefas";
import { DIAS_DE_RENOVAR, avencaPorMes, dinheiroDoMes, faturaNoMes, margemPorSaber, mesDe, minutosFeitos, nomeDoMes, ultimoDia, type Conta, type CustoPessoa, type DadosGestao, type FaturaGestao, type Lado, type Mes } from "./contasGestao";
import { eUnica } from "../percurso/regrasPercurso";
import { quantosDoMapa, type Mapa } from "./mapaOrcamento";

export type Estado = "ok" | "aviso" | "alerta" | "neutro";
export const NOME_ESTADO: Record<Estado, string> = { ok: "Bom", aviso: "Atenção", alerta: "Crítico", neutro: "Por saber" };
export type Separador = "pulso" | "orcamento" | "empresas" | "clientes" | "pessoas" | "dinheiro" | "ligacoes";
export type IdNumero = "receita" | "margem" | "receber" | "cobrar" | "servicos" | "horas" | "semTecnico" | "contratos";
export interface Numero {
  id: IdNumero; nome: string; valor: number | null; formato: "euros" | "pct" | "n"; estado: Estado;
  /** A frase que serve de título quando este é o pior. */ frase: string; nota: string; /** Como se decide a cor. */ regra: string;
  /** Um valor por mês, até ao escolhido; `null` onde não se sabe. */ serie?: (number | null)[]; ir: Separador; /** Abre outra página em vez de um separador. */ para?: string;
}
type Escrever = (n: number) => string;
const pct = (n: number): string => `${Math.round(n)} %`;
const plural = (n: number, um: string, varios: string): string => `${n} ${n === 1 ? um : varios}`;
const diaCurto = (dia: string): string => `${Number(dia.slice(8))} de ${nomeDoMes(dia.slice(0, 7))}`;
const entre = (de: string, ate: string): number => Math.round((Date.parse(ate) - Date.parse(de)) / 864e5);

/** Quem chegou a horas, em percentagem dos serviços com check-in. */
export function aHorasDoMes(m: Mes): number | null {
  let bem = 0, com = 0;
  for (const p of m.porPessoa.values()) { bem += p.aHoras; com += p.comHora; }
  return com ? (bem / com) * 100 : null;
}
/** Os contratos em vigor que acabam nos próximos dias sem a renovação começada; `null` enquanto não se sabe quais já a têm. */
export function contratosAAcabar(d: DadosGestao, emRenovacao: ReadonlySet<string> | null): { id: string; cliente_id: string; dias: number; porMes: number }[] | null {
  if (!emRenovacao) return null;
  return d.contratos.filter((c) => c.estado === "ativo" && !eUnica(c.periodicidade_pagamento) && c.data_fim && c.data_fim >= d.hoje && !emRenovacao.has(c.id)).map((c) => ({ id: c.id, cliente_id: c.cliente_id, dias: entre(d.hoje, c.data_fim!), porMes: avencaPorMes(c) ?? 0 })).filter((c) => c.dias <= DIAS_DE_RENOVAR).sort((a, b) => a.dias - b.dias);
}

/** O que os contratos valem no mês e ainda não se cobrou, sem IVA. */
export const porCobrarNoMes = (d: Pick<DadosGestao, "faturas">, m: Mes): number => ateAoBanco(d, m)[1]!.parado;

/** `orcamento`: no mês a decorrer, a margem prevista é a do orçamento; o que se trabalhou até hoje ainda não chega para a dizer. `aLer` enquanto não chegou. */
export function cincoNumeros({ d, meses, mes, alvo, emRenovacao, semDividas, dinheiro, orcamento = null }: {
  d: DadosGestao; meses: readonly Mes[]; mes: string; alvo: number | null; emRenovacao: ReadonlySet<string> | null; /** Numa só empresa, ou sem as cobranças lidas, as dívidas não se sabem. */ semDividas: boolean; dinheiro: Escrever; orcamento?: Pick<Mapa, "sabidos" | "porSaber"> | "aLer" | null;
}): Numero[] {
  const i = meses.findIndex((x) => x.mes === mes), m = meses[i]!, antes = i > 0 ? meses[i - 1]! : null, t = m.total, ate = meses.slice(0, i + 1), atual = mes === mesDe(d.hoje);
  const mudou = antes && antes.total.receita > 0 ? (t.receita / antes.total.receita - 1) * 100 : null;
  const receita: Numero = {
    id: "receita", nome: "Receita", valor: t.receita, formato: "euros", ir: "empresas", serie: ate.map((x) => x.total.receita), regra: "Boa se não desce face ao mês anterior. Atenção até 10 % abaixo, crítica daí para baixo.",
    estado: mudou === null ? (t.receita > 0 ? "ok" : "neutro") : mudou >= -1 ? "ok" : mudou >= -10 ? "aviso" : "alerta",
    frase: mudou !== null && mudou < -1 ? `A receita desceu ${pct(-mudou)} num mês` : `Entram ${dinheiro(t.receita)} este mês`,
    nota: mudou === null ? (t.receita > 0 ? "Sem mês anterior para comparar" : "Sem receita neste mês") : Math.abs(mudou) < 1 ? "Igual ao mês anterior" : `${pct(Math.abs(mudou))} ${mudou > 0 ? "acima" : "abaixo"} do mês anterior`,
  };
  const plano = atual && orcamento && orcamento !== "aLer" && orcamento.sabidos.pct !== null ? orcamento : null, p = plano ? plano.sabidos.pct : t.percentagem, margem: Numero = {
    id: "margem", nome: atual ? "Margem prevista" : "Margem", valor: p, formato: "pct", ir: plano ? "orcamento" : "clientes", serie: ate.map((x) => (plano && x.mes === mes ? p : x.total.percentagem)), regra: plano ? "O que os contratos devem deixar num mês, pelo orçamento: o que pagam menos pessoas, materiais e fornecedores. Já conta os que começam nos próximos dois meses. Só entram os clientes com contas feitas." : alvo === null ? "Crítica quando o trabalho custa mais do que entra." : `Boa a partir do objetivo (${pct(alvo)}). Crítica abaixo de metade.`,
    estado: p === null ? "neutro" : p < 0 || (alvo !== null && p < alvo / 2) ? "alerta" : alvo !== null && p < alvo ? "aviso" : "ok",
    frase: p === null ? "A margem está por saber" : p < 0 ? `O trabalho custa mais ${dinheiro(-(plano ? plano.sabidos.margem : t.margem))} do que entra` : `Ficam ${pct(p)} do que entra`,
    nota: plano ? `Pelo orçamento, ${quantosDoMapa(plano)}. ${plano.sabidos.margem < 0 ? "Faltam" : "Sobram"} ${dinheiro(Math.abs(plano.sabidos.margem))} por mês` : atual && orcamento === "aLer" ? "A ler o orçamento" : t.semCusto ? `Falta o custo de ${plural(t.semCusto, "serviço", "serviços")}` : t.semTrabalho ? "Ainda sem trabalho registado" : p === null ? "Sem receita neste mês" : `Sobram ${dinheiro(t.margem)}${alvo === null ? "" : `. Objetivo: ${pct(alvo)}`}`,
  };
  const c = dinheiroDoMes(d.faturas, mes, d.hoje), parte = c.porReceber > 0 ? (c.emAtraso / c.porReceber) * 100 : 0;
  const haCobrancas = d.faturas.some((f) => f.estado !== "anulada"), falta = semDividas || !atual || haCobrancas ? 0 : porCobrarNoMes(d, m), nomeMes = nomeDoMes(mes);
  const receber: Numero = semDividas ? {
    id: "servicos", nome: "Serviços feitos", valor: t.feitas, formato: "n", ir: "pessoas", serie: ate.map((x) => x.total.feitas), regra: "Só conta o que já tem check-out ou foi dado como feito.",
    estado: t.feitas || t.porFazer ? "ok" : "neutro", frase: `${plural(t.feitas, "serviço feito", "serviços feitos")}`, nota: t.porFazer ? `${t.porFazer} por fazer este mês` : "Nenhum por fazer",
  } : falta >= 1 ? {
    // sem uma única cobrança, «0 € por receber» lia-se como se estivesse tudo pago
    id: "cobrar", nome: "Por cobrar este mês", valor: falta, formato: "euros", ir: "dinheiro", para: "/bmg/cobrancas", regra: "O que os contratos valem neste mês e ainda não tem cobrança. Com a primeira cobrança passa a mostrar o que falta receber.",
    estado: "aviso", frase: `${dinheiro(falta)} de ${nomeMes} por cobrar`, nota: "Sem IVA. Ainda não há cobranças criadas na Olyvia",
  } : {
    id: "receber", nome: "Por receber hoje", valor: c.porReceber, formato: "euros", ir: "dinheiro", regra: "Boa sem nada em atraso. Crítica quando mais de um quarto já passou do prazo.",
    estado: !haCobrancas ? "neutro" : !c.nAtraso ? "ok" : parte > 25 ? "alerta" : "aviso", frase: c.nAtraso ? `${dinheiro(c.emAtraso)} já passaram do prazo` : `Faltam receber ${dinheiro(c.porReceber)}, nada em atraso`,
    nota: c.nAtraso ? `${dinheiro(c.emAtraso)} em atraso, com IVA` : haCobrancas ? "Nada em atraso, com IVA" : "Ainda sem cobranças",
  };
  const h = aHorasDoMes(m), marcadas = atual && h === null ? d.marcadas ?? [] : [], semTecnico = marcadas.filter((x) => x.estado === "por_atribuir"), primeira = semTecnico.map((x) => diaLisboa(x.inicio_previsto)).sort()[0];
  // antes do primeiro check-in, o que se pode tratar é quem lá vai
  const horas: Numero = marcadas.length ? {
    id: "semTecnico", nome: "Serviços sem técnico", valor: semTecnico.length, formato: "n", ir: "pessoas", para: "/bmg/tarefas", regra: "Os marcados para os próximos 28 dias. Crítico se houver algum sem técnico hoje ou amanhã. Com o primeiro check-in passa a mostrar as chegadas a horas.",
    estado: !primeira ? "ok" : entre(d.hoje, primeira) <= 1 ? "alerta" : "aviso", frase: primeira ? `${plural(semTecnico.length, "serviço marcado não tem", "serviços marcados não têm")} técnico` : "Todos os serviços marcados têm técnico",
    nota: `De ${marcadas.length} nos próximos 28 dias${primeira ? `. O primeiro é a ${diaCurto(primeira)}` : ""}`,
  } : {
    id: "horas", nome: "Chegadas a horas", valor: h, formato: "pct", ir: "pessoas", serie: ate.map(aHorasDoMes), regra: "Conta até 15 minutos depois da hora. Boa a partir de 90 %, crítica abaixo de 75 %.",
    estado: h === null ? "neutro" : h >= 90 ? "ok" : h >= 75 ? "aviso" : "alerta", frase: h === null ? "Ainda sem check-ins este mês" : `Só ${pct(h)} das chegadas são a horas`, nota: h === null ? "Ainda sem check-ins" : `${plural([...m.porPessoa.values()].reduce((s, x) => s + x.comHora, 0), "check-in", "check-ins")} neste mês`,
  };
  const f = contratosAAcabar(d, emRenovacao), emRisco = (f ?? []).reduce((s, x) => s + x.porMes, 0), contratos: Numero = {
    id: "contratos", nome: "Contratos a acabar", valor: f?.length ?? null, formato: "n", ir: "clientes", regra: `Os que acabam em ${DIAS_DE_RENOVAR} dias sem a renovação começada. Crítico a 15 dias do fim.`,
    estado: !f ? "neutro" : !f.length ? "ok" : f[0]!.dias <= 15 ? "alerta" : "aviso", frase: f?.length ? `${f.length === 1 ? "Um contrato acaba" : `${f.length} contratos acabam`} e falta renovar` : "Nenhum contrato por renovar",
    nota: !f ? "A ler o Pipeline" : f.length ? `${dinheiro(emRisco)} por mês em jogo` : `Nenhum nos próximos ${DIAS_DE_RENOVAR} dias`,
  };
  return [receita, margem, receber, horas, contratos];
}
const PESO: Record<Estado, number> = { alerta: 3, aviso: 2, ok: 1, neutro: 0 };
/** O estado de tudo é o do pior número; se nenhum se sabe, por saber. */
export const estadoGeral = (l: readonly Pick<Numero, "estado">[]): Estado => l.reduce<Estado>((pior, n) => (PESO[n.estado] > PESO[pior] ? n.estado : pior), "neutro");
/** O número que dá o título: o primeiro dos piores, se houver algum que não esteja bem. */
export const oPior = (l: readonly Numero[]): Numero | null => { const e = estadoGeral(l); return e === "alerta" || e === "aviso" ? l.find((n) => n.estado === e)! : null; };

/** A frase de cima: o pior número; sem nada mal, só se diz que está em ordem quando se sabe quase tudo. */
export function fraseDaCasa(l: readonly Numero[]): string {
  const pior = oPior(l), porSaber = l.filter((n) => n.estado === "neutro").length;
  return pior ? pior.frase : porSaber === l.length ? "Ainda não há contas para mostrar" : porSaber > 1 ? `Nada em alerta, mas há ${porSaber} números por saber` : "A casa está em ordem";
}

export interface Ponto { id: string; texto: string; destaque: string; para: string }
/** O que se passa agora: o terreno de hoje, o dinheiro do mês e o que está para entrar. */
export function pontosDoDia({ d, negocios, agora, dinheiro, so }: { d: DadosGestao; negocios: readonly Pick<Negocio, "fase" | "valor_mensal" | "valor_unico" | "servicos">[]; agora: Date; dinheiro: Escrever; so?: Servico }): Ponto[] {
  const r: Ponto[] = [], hoje = d.tarefas.filter((t) => t.estado !== "cancelada" && (!so || t.servico === so) && diaLisboa(t.inicio_previsto) === d.hoje);
  const feitas = hoje.filter((t) => t.estado === "concluida").length, aDecorrer = hoje.filter((t) => t.estado !== "concluida" && t.checkin_em && !t.checkout_em).length;
  const tarde = hoje.filter((t) => t.estado !== "concluida" && !t.checkin_em && Date.parse(t.inicio_previsto) + 15 * 60_000 < agora.getTime()).length;
  if (hoje.length) r.push({ id: "hoje", destaque: `${feitas} de ${hoje.length}`, texto: `serviços de hoje feitos${aDecorrer ? `, ${aDecorrer} a decorrer` : ""}`, para: "/bmg/tarefas" });
  if (tarde) r.push({ id: "tarde", destaque: String(tarde), texto: tarde === 1 ? "serviço devia ter começado e não tem check-in" : "serviços deviam ter começado e não têm check-in", para: "/bmg/overview?v=tecnicos" });
  const recebido = so ? 0 : dinheiroDoMes(d.faturas, mesDe(d.hoje), d.hoje).recebido;
  if (recebido) r.push({ id: "recebido", destaque: dinheiro(recebido), texto: "recebidos este mês, com IVA", para: "/bmg/cobrancas" });
  const entra = negocios.filter((n) => (n.fase === "proposta" || n.fase === "contrato") && !n.valor_unico && (!so || n.servicos.includes(so))), v = entra.reduce((s, n) => s + Number(n.valor_mensal ?? 0), 0);
  if (v) r.push({ id: "entra", destaque: `${dinheiro(v)} por mês`, texto: `podem entrar com ${plural(entra.length, "negócio", "negócios")} por fechar`, para: "/bmg/pipeline" });
  const novos = d.contratos.filter((c) => c.estado === "ativo" && mesDe(c.data_inicio) === mesDe(d.hoje) && c.data_inicio <= d.hoje).length;
  if (novos) r.push({ id: "novos", destaque: String(novos), texto: novos === 1 ? "contrato novo começou este mês" : "contratos novos começaram este mês", para: "/bmg/clientes" });
  return r;
}

export interface Degrau { id: "contratado" | "cobrado" | "recebido"; nome: string; valor: number; /** O que não passou do degrau anterior para este. */ parado: number }
/** O dinheiro de um mês, sem IVA: o que os contratos valem, o que já se cobrou e o que já entrou. Tudo do mesmo mês, para se poder comparar. */
export function ateAoBanco(d: Pick<DadosGestao, "faturas">, m: Mes): Degrau[] {
  const vivas = d.faturas.filter((f) => f.estado !== "anulada"), soma = (l: readonly FaturaGestao[]) => Math.round(l.reduce((s, f) => s + faturaNoMes(f, m.mes), 0) * 100) / 100;
  const contratado = m.total.receita, cobrado = soma(vivas), recebido = soma(vivas.filter((f) => f.estado === "paga"));
  return [{ id: "contratado", nome: "Contratado", valor: contratado, parado: 0 }, { id: "cobrado", nome: "Cobrado", valor: cobrado, parado: Math.max(0, contratado - cobrado) }, { id: "recebido", nome: "Recebido", valor: recebido, parado: Math.max(0, cobrado - recebido) }];
}
export interface Idade { id: string; nome: string; valor: number; n: number }
/** O que falta receber, pelo tempo que já passou do prazo (com IVA). */
export function porIdade(faturas: readonly FaturaGestao[], hoje: string): Idade[] {
  const r: Idade[] = [{ id: "prazo", nome: "Dentro do prazo", valor: 0, n: 0 }, { id: "avisado", nome: "O cliente diz que já pagou", valor: 0, n: 0 }, { id: "30", nome: "Até 30 dias de atraso", valor: 0, n: 0 }, { id: "60", nome: "31 a 60 dias de atraso", valor: 0, n: 0 }, { id: "mais", nome: "Mais de 60 dias de atraso", valor: 0, n: 0 }];
  for (const f of faturas) { if (f.estado !== "preparada") continue; const a = entre(f.vencimento, hoje), x = r[f.pagamento_avisado_em ? 1 : a <= 0 ? 0 : a <= 30 ? 2 : a <= 60 ? 3 : 4]!; x.valor += Number(f.total); x.n++; }
  return r;
}

export interface Fatia { id: string; nome: string; valor: number; /** 0 a 1. */ parte: number }
export interface Fluxo { entra: Fatia[]; sai: Fatia[]; /** A soma dos dois lados: iguais. */ total: number; /** O trabalho custou mais do que entrou. */ perde: number }
const NOME_LADO: Record<Lado, string> = { ...(Object.fromEntries(SERVICOS.map((s) => [s.id, s.empresa])) as Record<Servico, string>), outro: "Por repartir" };
/** Para onde vai cada euro: o que cada empresa traz e o que o trabalho dela leva; o resto é margem. `null` sem dinheiro ou se faltar algum custo. */
export function cadaEuro(m: Mes): Fluxo | null {
  const t = m.total; if (margemPorSaber(t) || !(t.receita > 0 || t.custo > 0)) return null;
  const lados = ([...SERVICOS.map((s) => s.id), "outro"] as Lado[]).filter((l) => m.porServico.has(l)), perde = Math.max(0, t.custo - t.receita), total = Math.max(t.receita, t.custo);
  const f = (id: string, nome: string, valor: number): Fatia => ({ id, nome, valor, parte: valor / total });
  const entra = lados.map((l) => f(l, NOME_LADO[l], m.porServico.get(l)!.receita)), sai = lados.map((l) => f(`custo-${l}`, `Trabalho ${NOME_LADO[l]}`, m.porServico.get(l)!.custo));
  if (perde) entra.push(f("falta", "Em falta", perde)); else sai.push(f("margem", "Sobra", t.receita - t.custo));
  return { entra: entra.filter((x) => x.valor > 0), sai: sai.filter((x) => x.valor > 0), total, perde };
}

export type TipoFacto = "comeca" | "acaba" | "cobrado" | "pago" | "servicos" | "estrelas";
export interface Facto { tipo: TipoFacto; dia: string; cliente: string | null; valor: number | null; n: number }
/** O que aconteceu num mês, por dia, do mais recente para o mais antigo. Só factos com data e até hoje. */
export function oQueAconteceu(d: DadosGestao, mes: string, so?: Servico): { dia: string; factos: Facto[] }[] {
  const l: Facto[] = [], por = (dia: string | null | undefined, f: Omit<Facto, "dia">) => { if (dia && mesDe(dia) === mes && dia <= d.hoje) l.push({ dia, ...f }); };
  for (const c of d.contratos) {
    // os trabalhos de uma só vez veem-se nos serviços feitos e nas cobranças
    if (eUnica(c.periodicidade_pagamento)) continue;
    if (c.estado === "ativo" || c.estado === "terminado" || c.estado === "suspenso") por(c.data_inicio, { tipo: "comeca", cliente: c.cliente_id, valor: avencaPorMes(c), n: 1 });
    if (c.estado === "terminado" || (c.estado === "ativo" && c.data_fim && c.data_fim < d.hoje)) por(c.data_fim, { tipo: "acaba", cliente: c.cliente_id, valor: avencaPorMes(c), n: 1 });
  }
  for (const f of d.faturas) if (f.estado !== "anulada") { por(diaLisboa(f.created_at), { tipo: "cobrado", cliente: f.cliente_id, valor: Number(f.total), n: 1 }); if (f.paga_em) por(diaLisboa(f.paga_em), { tipo: "pago", cliente: f.cliente_id, valor: Number(f.total), n: 1 }); }
  const feitos = new Map<string, number>(), notas = new Map<string, number[]>();
  for (const t of d.tarefas) if (t.estado === "concluida" && (!so || t.servico === so)) { const dia = diaLisboa(t.checkout_em ?? t.inicio_previsto); feitos.set(dia, (feitos.get(dia) ?? 0) + 1); const e = d.estrelas.get(t.id); if (e) notas.set(dia, [...(notas.get(dia) ?? []), e]); }
  for (const [dia, n] of feitos) por(dia, { tipo: "servicos", cliente: null, valor: null, n });
  for (const [dia, e] of notas) por(dia, { tipo: "estrelas", cliente: null, valor: e.reduce((a, b) => a + b, 0) / e.length, n: e.length });
  const dias = new Map<string, Facto[]>();
  for (const f of l) dias.set(f.dia, [...(dias.get(f.dia) ?? []), f]);
  return [...dias].sort(([a], [b]) => b.localeCompare(a)).map(([dia, factos]) => ({ dia, factos }));
}

export interface Semana { n: number; nome: string; feito: number; marcado: number }
/** As horas de cada pessoa por semana do mês (dias 1 a 7, 8 a 14…): feitas e, no mês a decorrer, também as marcadas. */
export function semanasDasPessoas(d: DadosGestao, mes: string, so?: Servico): { semanas: string[]; pessoas: { id: string; nome: string; semanas: Semana[]; total: number }[] } {
  const fim = Number(ultimoDia(mes).slice(8)), quantas = Math.ceil(fim / 7), semanas = Array.from({ length: quantas }, (_, i) => `${i * 7 + 1} a ${Math.min(fim, i * 7 + 7)}`), atual = mes === mesDe(d.hoje);
  const m = new Map<string, { id: string; nome: string; semanas: Semana[]; total: number }>();
  for (const t of d.tarefas) {
    const dia = diaLisboa(t.inicio_previsto), feita = t.estado === "concluida";
    if (!t.tecnico_pessoa_id || t.estado === "cancelada" || (so && t.servico !== so) || mesDe(dia) !== mes || (!feita && !atual)) continue;
    const p = m.get(t.tecnico_pessoa_id) ?? { id: t.tecnico_pessoa_id, nome: t.tecnico_nome ?? "Sem nome", total: 0, semanas: semanas.map((nome, n) => ({ n, nome, feito: 0, marcado: 0 })) };
    const min = feita ? minutosFeitos(t) : t.duracao_min, s = p.semanas[Math.floor((Number(dia.slice(8)) - 1) / 7)]!;
    if (feita) s.feito += min; else s.marcado += min;
    p.total += min; m.set(p.id, p);
  }
  return { semanas, pessoas: [...m.values()].sort((a, b) => b.total - a.total || a.nome.localeCompare(b.nome, "pt")) };
}

export interface Estacao { id: string; nome: string; n: number; valor: number | null; /** Quantos estão parados aqui e porquê. */ parados: number; porque: string; para: string }
export const DIAS_SEM_RESPOSTA = 7;
/** Do pedido ao dinheiro: quantos estão em cada paragem agora, e onde encrava. */
/** `negocios` a `null`: ainda não se leram. `semCobrancas`: a base não as tem. Nos dois casos essas paragens não aparecem, em vez de dizerem zero. */
export function ligacoes({ d, m, negocios, agora, so, semCobrancas = false }: { d: DadosGestao; m: Mes; semCobrancas?: boolean; negocios: readonly Pick<Negocio, "fase" | "valor_mensal" | "servicos" | "proximo_contacto" | "updated_at">[] | null; agora: Date; so?: Servico }): Estacao[] {
  const meus = (negocios ?? []).filter((n) => !so || n.servicos.length === 0 || n.servicos.includes(so)), em = (...f: Negocio["fase"][]) => meus.filter((n) => f.includes(n.fase)), soma = (l: readonly { valor_mensal: number | null }[]) => l.reduce((s, n) => s + Number(n.valor_mensal ?? 0), 0);
  const velho = (n: { updated_at: string }) => agora.getTime() - Date.parse(n.updated_at) > DIAS_SEM_RESPOSTA * 864e5;
  const novos = em("lead", "qualificacao"), orc = em("orcamento"), prop = em("proposta"), ass = em("contrato", "levantamento");
  const vivos = d.contratos.filter((c) => c.estado === "ativo" && c.data_inicio <= d.hoje && (!c.data_fim || c.data_fim >= d.hoje) && (!so || m.porCliente.has(c.cliente_id)));
  const tarefas = d.tarefas.filter((t) => t.estado !== "cancelada" && (!so || t.servico === so) && mesDe(diaLisboa(t.inicio_previsto)) === mesDe(d.hoje)), porFazer = tarefas.filter((t) => t.estado !== "concluida" && !t.checkin_em && diaLisboa(t.inicio_previsto) < d.hoje).length;
  const venda: Estacao[] = negocios === null ? [] : [
    { id: "pedidos", nome: "Interessados", n: novos.length, valor: null, parados: novos.filter((n) => (n.proximo_contacto ? diaLisboa(n.proximo_contacto) < d.hoje : velho(n))).length, porque: "por contactar", para: "/bmg/pipeline" },
    { id: "orcamentos", nome: "Orçamentos", n: orc.length, valor: soma(orc) || null, parados: orc.filter(velho).length, porque: `sem mexer há mais de ${DIAS_SEM_RESPOSTA} dias`, para: "/bmg/pipeline" },
    { id: "propostas", nome: "Propostas", n: prop.length, valor: soma(prop) || null, parados: prop.filter(velho).length, porque: `sem resposta há mais de ${DIAS_SEM_RESPOSTA} dias`, para: "/bmg/pipeline" },
    { id: "assinar", nome: "Por assinar", n: ass.length, valor: soma(ass) || null, parados: ass.filter(velho).length, porque: `parados há mais de ${DIAS_SEM_RESPOSTA} dias`, para: "/bmg/pipeline" },
  ];
  const l: Estacao[] = [
    ...venda,
    { id: "contratos", nome: "Em serviço", n: vivos.length, valor: vivos.reduce((s, c) => s + (avencaPorMes(c) ?? 0), 0) || null, parados: 0, porque: "", para: "/bmg/clientes" },
    { id: "servicos", nome: "Serviços do mês", n: tarefas.length, valor: null, parados: porFazer, porque: "passaram do dia sem se fazerem", para: "/bmg/tarefas" },
  ];
  if (!so && !semCobrancas) {
    const abertas = d.faturas.filter((f) => f.estado === "preparada"), pagas = d.faturas.filter((f) => f.estado === "paga" && f.paga_em && mesDe(diaLisboa(f.paga_em)) === mesDe(d.hoje)), total = (x: readonly FaturaGestao[]) => x.reduce((s, f) => s + Number(f.total), 0);
    l.push({ id: "receber", nome: "Por receber", n: abertas.length, valor: total(abertas) || null, parados: abertas.filter((f) => f.vencimento < d.hoje && !f.pagamento_avisado_em).length, porque: "fora do prazo", para: "/bmg/cobrancas" }, { id: "banco", nome: "Recebido no mês", n: pagas.length, valor: total(pagas) || null, parados: 0, porque: "", para: "/bmg/cobrancas" });
  }
  return l;
}

/** O que se experimenta, em percentagem a mais ou a menos. */
export interface Simulacao { preco: number; custo: number; tempo: number }
export const SEM_SIMULAR: Simulacao = { preco: 0, custo: 0, tempo: 0 };
export const aSimular = (s: Simulacao): boolean => !!(s.preco || s.custo || s.tempo);
/** Os mesmos dados com outros preços, custos e tempos. Só mexe na receita das avenças e no custo do trabalho: o que já se cobrou e se deve fica igual. */
export function simular(d: DadosGestao, s: Simulacao): DadosGestao {
  if (!aSimular(s)) return d;
  const x = (n: number) => 1 + n / 100, vezes = (n: number | null | undefined) => (n == null ? null : n * x(s.custo));
  return {
    ...d,
    contratos: d.contratos.map((c) => ({ ...c, valor_avenca: c.valor_avenca == null ? null : Number(c.valor_avenca) * x(s.preco) })),
    custos: new Map([...d.custos].map(([id, c]): [string, CustoPessoa] => [id, { hora: vezes(c.hora), visita: vezes(c.visita) }])),
    tarefas: d.tarefas.map((t) => ({ ...t, duracao_min: (t.estado === "concluida" ? minutosFeitos(t) : t.duracao_min) * x(s.tempo), checkout_em: s.tempo && t.estado === "concluida" ? null : t.checkout_em })),
  };
}

export interface Pergunta { id: string; pergunta: string; resposta: string; ir: Separador }
/** As perguntas do costume, já com a resposta. */
export function perguntas({ m, numeros, cliente, dinheiro, alvo, horas }: { m: Mes; numeros: readonly Numero[]; cliente: (id: string) => string; dinheiro: Escrever; alvo: number | null; horas: (min: number) => string }): Pergunta[] {
  const l = [...m.porCliente].filter(([, c]) => c.receita > 0), sabidos = l.filter(([, c]) => c.percentagem !== null), maior = [...l].sort(([, a], [, b]) => b.receita - a.receita)[0], perde = sabidos.filter(([, c]) => c.margem < 0), abaixo = alvo === null ? [] : sabidos.filter(([, c]) => c.percentagem! < alvo);
  const melhor = SERVICOS.map((s) => ({ s, c: m.porServico.get(s.id) })).filter((x): x is { s: (typeof SERVICOS)[number]; c: Conta } => x.c?.percentagem != null).sort((a, b) => b.c.percentagem! - a.c.percentagem!)[0], mais = [...m.porPessoa.values()].sort((a, b) => b.minutos - a.minutos)[0], n = (id: IdNumero) => numeros.find((x) => x.id === id), nomes = (x: readonly [string, Conta][]) => { const t = x.slice(0, 3).map(([id]) => cliente(id)); return x.length > 3 ? `${t.join(", ")} e mais ${x.length - 3}` : t.length > 1 ? `${t.slice(0, -1).join(", ")} e ${t[t.length - 1]}` : t[0]!; };
  const r: Pergunta[] = [{ id: "sobra", pergunta: "Quanto sobra este mês?", resposta: `${n("margem")!.frase}. ${n("margem")!.nota}.`, ir: "pulso" }];
  if (maior) r.push({ id: "maior", pergunta: "Quem paga mais?", resposta: `${cliente(maior[0])}, com ${dinheiro(maior[1].receita)} por mês${m.total.receita > 0 ? `: ${pct((maior[1].receita / m.total.receita) * 100)} da receita` : ""}.`, ir: "clientes" });
  r.push({ id: "prejuizo", pergunta: "Quem dá prejuízo?", resposta: perde.length ? `${nomes(perde)}.` : sabidos.length < l.length ? "Dos que têm o custo todo sabido, ninguém." : "Ninguém, este mês.", ir: "clientes" });
  if (alvo !== null) r.push({ id: "abaixo", pergunta: "Quem está abaixo do objetivo?", resposta: abaixo.length ? `${nomes(abaixo)}.` : "Ninguém, dos que têm o custo todo sabido.", ir: "clientes" });
  if (n("receber")) r.push({ id: "receber", pergunta: "Quanto falta receber?", resposta: `${dinheiro(n("receber")!.valor ?? 0)}. ${n("receber")!.nota}.`, ir: "dinheiro" });
  if (n("cobrar")) r.push({ id: "cobrar", pergunta: "Quanto falta cobrar?", resposta: `${n("cobrar")!.frase}. ${n("cobrar")!.nota}.`, ir: "dinheiro" });
  if (n("semTecnico")) r.push({ id: "semTecnico", pergunta: "Que serviços não têm técnico?", resposta: `${n("semTecnico")!.frase}. ${n("semTecnico")!.nota}.`, ir: "pessoas" });
  if (melhor) r.push({ id: "empresa", pergunta: "Que empresa dá mais margem?", resposta: `${melhor.s.empresa}, com ${pct(melhor.c.percentagem!)}.`, ir: "empresas" });
  r.push({ id: "renovar", pergunta: "Que contratos estão a acabar?", resposta: `${n("contratos")!.frase}. ${n("contratos")!.nota}.`, ir: "clientes" });
  if (mais) r.push({ id: "horas", pergunta: "Quem trabalhou mais horas?", resposta: `${mais.nome}, com ${horas(mais.minutos)}.`, ir: "pessoas" });
  return r;
}
