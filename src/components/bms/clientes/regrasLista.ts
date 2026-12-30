// O que está a decorrer em cada cliente (24/12/2026): contrato, rotinas, quem lá está agora, o próximo serviço, o que falta pagar e o que
// precisa de alguém. Regras puras, com testes. O ecrã lê tudo de uma vez e estas contas dividem-no pelos clientes.
import { DIAS_SEMANA, ESTADOS_PEDIDO, type EstadoPedido, type EstadoTarefa, type Frequencia } from "@/lib/bms/tiposOperacao";
import type { ResumoArquivo } from "@/lib/bms/arquivo";
import type { Edificio, FaseNegocio, Servico } from "@/lib/bms/tipos";
import { eUnica } from "../percurso/regrasPercurso";
import { avencaPorMes, partesDoContrato } from "../gestao/contasGestao";
import type { Tom } from "../pecas";
import { diaDaSemanaIso, diaLisboa, horaLisboa, somarDias } from "../tarefas/regrasTarefas";

export interface ContratoLista { id: string; cliente_id: string; titulo: string; estado: string; data_inicio: string; data_fim: string | null; tem_avenca: boolean; valor_avenca: number | null; periodicidade_pagamento: string | null; linhas?: unknown }
export interface RotinaLista { id: string; contrato_id: string; edificio_id: string; servico: Servico; nome: string; frequencia: Frequencia; dias_semana: number[] | null; hora_inicio: string | null; tecnico_nome?: string | null }
export interface TarefaLista { id: string; cliente_id: string; edificio_id: string; servico: Servico; titulo: string; inicio_previsto: string; duracao_min: number; estado: EstadoTarefa; tecnico_nome: string | null; checkin_em: string | null; checkout_em: string | null }
export interface PedidoLista { id: string; cliente_id: string; titulo: string; estado: EstadoPedido; tipo: string }
export interface FaturaLista { cliente_id: string; total: number; vencimento: string; pagamento_avisado_em: string | null }
export interface DadosLista { contratos: readonly ContratoLista[]; rotinas: readonly RotinaLista[]; tarefas: readonly TarefaLista[]; pedidos: readonly PedidoLista[]; /** `null`: a base ainda não tem cobranças. */ faturas: readonly FaturaLista[] | null }

export type IdAviso = "parado" | "atraso" | "problemas" | "pedidos" | "semTecnico" | "acaba" | "semRotinas";
export interface Aviso { id: IdAviso; tom: Tom; texto: string; /** Quanto pesa na ordem «urgentes primeiro». */ peso: number }
export interface ResumoCliente {
  /** Os contratos em vigor hoje. */ contratos: ContratoLista[];
  /** O valor por mês dos que estão em vigor; `null` se nenhum o diz. */ porMes: number | null; /** O primeiro a acabar. */ acaba: string | null;
  /** Os que já estão fechados e só começam mais à frente. */ futuros: ContratoLista[]; porMesFuturo: number | null; /** O dia em que começa o primeiro deles. */ comeca: string | null;
  /** Não há contrato em vigor nem por começar, mas há um destes. */ outro: "suspenso" | "terminado" | null;
  servicos: Servico[]; rotinas: RotinaLista[]; agora: TarefaLista[]; seguintes: TarefaLista[]; ultimo: TarefaLista | null; pedidos: PedidoLista[]; /** Em que passo da venda vai, se houver uma a andar. */ venda: FaseNegocio | null; avisos: Aviso[]; peso: number;
}
const vazio = (): ResumoCliente => ({ contratos: [], porMes: null, acaba: null, futuros: [], porMesFuturo: null, comeca: null, outro: null, servicos: [], rotinas: [], agora: [], seguintes: [], ultimo: null, pedidos: [], venda: null, avisos: [], peso: 0 });
const conta = (n: number, um: string, varios: string): string => `${n} ${n === 1 ? um : varios}`;
const FECHADOS = new Set(ESTADOS_PEDIDO.filter((e) => e.fechado).map((e) => e.id));
export const DIAS_DE_AVISO = 60;
/** Um serviço sem técnico só preocupa quando está perto. */
const DIAS_SEM_TECNICO = 7;
const VENDA: readonly FaseNegocio[] = ["contrato", "levantamento", "proposta", "orcamento", "qualificacao", "lead"];
const ORDEM_SERVICO: readonly Servico[] = ["limpeza", "manutencao", "concierge"];

/** Com contrato fechado, já a correr ou por começar. */
const temContrato = (r: ResumoCliente | undefined): boolean => !!r && !!(r.contratos.length || r.futuros.length);

export function resumirClientes({ d, negocios, problemas, agora, hoje, dinheiro }: {
  d: DadosLista; negocios: readonly { cliente_id: string | null; fase: FaseNegocio }[]; /** Ativos com problema, por cliente. */ problemas: ReadonlyMap<string, number>; agora: Date; /** AAAA-MM-DD, em Lisboa. */ hoje: string; dinheiro: (n: number) => string;
}): Map<string, ResumoCliente> {
  const m = new Map<string, ResumoCliente>(), de = (id: string): ResumoCliente => { let r = m.get(id); if (!r) m.set(id, (r = vazio())); return r; }, dono = new Map<string, string>(), t = agora.getTime();
  for (const c of d.contratos) {
    const r = de(c.cliente_id), acabou = !!c.data_fim && c.data_fim < hoje;
    if (c.estado === "ativo" && !acabou) {
      dono.set(c.id, c.cliente_id);
      const v = avencaPorMes(c);
      if (c.data_inicio <= hoje) {
        r.contratos.push(c); if (v) r.porMes = (r.porMes ?? 0) + v;
        if (c.data_fim && !eUnica(c.periodicidade_pagamento) && (!r.acaba || c.data_fim < r.acaba)) r.acaba = c.data_fim;
      } else {
        r.futuros.push(c); if (v) r.porMesFuturo = (r.porMesFuturo ?? 0) + v;
        if (!r.comeca || c.data_inicio < r.comeca) r.comeca = c.data_inicio;
      }
      for (const s of partesDoContrato(c.linhas).keys()) if (s !== "outro" && !r.servicos.includes(s)) r.servicos.push(s);
    } else if (c.estado === "suspenso") r.outro = "suspenso";
    else if (c.estado === "terminado" || acabou) r.outro ??= "terminado";
  }
  for (const x of d.rotinas) { const id = dono.get(x.contrato_id); if (!id) continue; const r = de(id); r.rotinas.push(x); if (!r.servicos.includes(x.servico)) r.servicos.push(x.servico); }
  const parados = new Map<string, number>(), semTecnico = new Map<string, number>(), limite = somarDias(hoje, DIAS_SEM_TECNICO), mais = (x: Map<string, number>, id: string) => x.set(id, (x.get(id) ?? 0) + 1);
  for (const x of [...d.tarefas].sort((a, b) => a.inicio_previsto.localeCompare(b.inicio_previsto))) {
    if (x.estado === "cancelada") continue;
    const r = de(x.cliente_id), dia = diaLisboa(x.inicio_previsto);
    if (x.estado === "concluida") { r.ultimo = x; continue; }
    if (x.checkin_em && !x.checkout_em) { r.agora.push(x); continue; }
    if (dia < hoje) { mais(parados, x.cliente_id); continue; }
    // o de hoje cuja hora já passou continua a ser o seguinte: ainda se vai fazer
    r.seguintes.push(x);
    if (x.estado === "por_atribuir" && dia <= limite) mais(semTecnico, x.cliente_id);
  }
  for (const p of d.pedidos) if (!FECHADOS.has(p.estado)) de(p.cliente_id).pedidos.push(p);
  const divida = new Map<string, number>();
  for (const f of d.faturas ?? []) if (f.vencimento < hoje && !f.pagamento_avisado_em) { de(f.cliente_id); divida.set(f.cliente_id, (divida.get(f.cliente_id) ?? 0) + Number(f.total)); }
  for (const n of negocios) if (n.cliente_id && VENDA.includes(n.fase)) { const r = de(n.cliente_id); if (!r.venda || VENDA.indexOf(n.fase) < VENDA.indexOf(r.venda)) r.venda = n.fase; }
  for (const [id, n] of problemas) if (n) de(id);
  for (const [id, r] of m) {
    r.servicos.sort((a, b) => ORDEM_SERVICO.indexOf(a) - ORDEM_SERVICO.indexOf(b));
    const por = (id2: IdAviso, tom: Tom, peso: number, texto: string) => r.avisos.push({ id: id2, tom, peso, texto }), n = parados.get(id), s = semTecnico.get(id), v = divida.get(id), x = problemas.get(id), tarde = r.seguintes.filter((y) => Date.parse(y.inicio_previsto) + 15 * 60_000 < t).length;
    if (n || tarde) por("parado", "alerta", 100, n ? `${conta(n, "serviço ficou", "serviços ficaram")} por fazer` : `${conta(tarde, "serviço", "serviços")} de hoje sem check-in`);
    if (v) por("atraso", "alerta", 90, `${dinheiro(v)} em atraso`);
    if (r.pedidos.length) por("pedidos", "aviso", 70, conta(r.pedidos.length, "pedido em aberto", "pedidos em aberto"));
    if (s) por("semTecnico", "aviso", 60, conta(s, "serviço sem técnico", "serviços sem técnico"));
    if (x) por("problemas", "aviso", 50, conta(x, "equipamento com problema", "equipamentos com problema"));
    if (temContrato(r) && !r.rotinas.length) por("semRotinas", "aviso", 40, "Contrato sem rotinas");
    if (r.acaba && r.acaba <= somarDias(hoje, DIAS_DE_AVISO)) { const dias = Math.round((Date.parse(r.acaba) - Date.parse(hoje)) / 864e5); por("acaba", "aviso", 45, dias === 0 ? "Contrato acaba hoje" : dias === 1 ? "Contrato acaba amanhã" : `Contrato acaba em ${dias} dias`); }
    r.avisos.sort((a, b) => b.peso - a.peso);
    r.peso = r.avisos.reduce((soma, a) => soma + a.peso, 0);
  }
  return m;
}

/** «Dias úteis», «Seg e qui», «Todos os meses»: quando se faz uma rotina, dito curto. */
export function quandoSeFaz(r: Pick<RotinaLista, "frequencia" | "dias_semana">): string {
  const l = [...new Set(r.dias_semana ?? [])].sort((a, b) => a - b), dias = l.map((x, i) => { const n = DIAS_SEMANA.find((d) => d.id === x)?.curto ?? ""; return i ? n.toLowerCase() : n; }), juntos = dias.length > 1 ? `${dias.slice(0, -1).join(", ")} e ${dias[dias.length - 1]}` : dias[0] ?? "";
  if (r.frequencia === "diaria" || r.frequencia === "semanal") return l.join() === "1,2,3,4,5" ? "Dias úteis" : l.length === 7 ? "Todos os dias" : juntos || (r.frequencia === "diaria" ? "Dias úteis" : "Todas as semanas");
  return { quinzenal: "De 15 em 15 dias", mensal: "Todos os meses", trimestral: "De 3 em 3 meses", semestral: "De 6 em 6 meses", anual: "Uma vez por ano" }[r.frequencia];
}
/** As rotinas de um cliente numa linha: quantas e de quanto em quanto tempo, da mais frequente para a menos. */
export function ritmo(l: readonly RotinaLista[]): string {
  const ordem: readonly Frequencia[] = ["diaria", "semanal", "quinzenal", "mensal", "trimestral", "semestral", "anual"], q = [...l].sort((a, b) => ordem.indexOf(a.frequencia) - ordem.indexOf(b.frequencia)), frases = [...new Set(q.map(quandoSeFaz))].map((f, i) => (i ? f.charAt(0).toLowerCase() + f.slice(1) : f));
  return frases.length > 2 ? `${frases.slice(0, 2).join(", ")} e mais` : frases.join(" e ");
}
/** «Hoje às 18:00», «Amanhã às 09:00», «Qui 31 às 09:00». */
export function quando(iso: string, hoje: string): string {
  const dia = diaLisboa(iso), h = horaLisboa(iso);
  if (dia === hoje) return `Hoje às ${h}`;
  if (dia === somarDias(hoje, 1)) return `Amanhã às ${h}`;
  if (dia === somarDias(hoje, -1)) return `Ontem às ${h}`;
  const semana = diaDaSemanaIso(dia), longe = dia.slice(0, 7) !== hoje.slice(0, 7);
  return `${DIAS_SEMANA.find((d) => d.id === semana)!.curto} ${Number(dia.slice(8))}${longe ? `/${Number(dia.slice(5, 7))}` : ""} às ${h}`;
}

export type FiltroLista = "todos" | "agora" | "servico" | "comecar" | "tratar" | "semRotinas" | "venda" | "semContrato" | "antigos" | "propostas" | "semMovimento" | "demo";
/** Os edifícios só para mostrar o 3D ficam num cliente à parte, que não conta com os verdadeiros. */
export const ehDemonstracao = (c: { nome: string }): boolean => c.nome.startsWith("DEMONSTRAÇÃO");
/** «Demonstração: Torre Horizonte» → «Torre Horizonte». */
export const nomeSemDemonstracao = (nome: string): string => nome.replace(/^demonstração\s*:\s*/i, "");
export const FILTROS_LISTA: readonly { id: FiltroLista; nome: string }[] = [{ id: "todos", nome: "Todos" }, { id: "tratar", nome: "A tratar" }, { id: "agora", nome: "A decorrer" }, { id: "servico", nome: "Em serviço" }, { id: "comecar", nome: "A começar" }, { id: "semRotinas", nome: "Sem rotinas" }, { id: "venda", nome: "Em venda" }, { id: "semContrato", nome: "Sem contrato" }, { id: "antigos", nome: "Já foram clientes" }, { id: "propostas", nome: "Só propostas" }, { id: "semMovimento", nome: "Só a ficha" }, { id: "demo", nome: "Demonstração" }];
/** Em que pé está cada cliente, numa palavra. O que decorre agora manda; sem nada a decorrer, conta o arquivo. */
export type SituacaoCliente = "servico" | "comecar" | "suspenso" | "venda" | "antigo" | "propostas" | "semMovimento";
export const NOME_SITUACAO: Record<SituacaoCliente, { nome: string; tom: Tom }> = {
  servico: { nome: "Em serviço", tom: "ok" }, comecar: { nome: "A começar", tom: "azul" }, suspenso: { nome: "Suspenso", tom: "aviso" }, venda: { nome: "Em venda", tom: "lilas" },
  antigo: { nome: "Já foi cliente", tom: "pessego" }, propostas: { nome: "Só propostas", tom: "neutro" }, semMovimento: { nome: "Só a ficha", tom: "neutro" },
};
export function situacaoDoCliente(r: ResumoCliente | undefined, a: ResumoArquivo | undefined): SituacaoCliente {
  if (r?.contratos.length) return "servico";
  if (r?.futuros.length) return "comecar";
  if (r?.outro === "suspenso") return "suspenso";
  if (r?.venda) return "venda";
  if (r?.outro === "terminado" || a?.contratos) return "antigo";
  return a?.propostas ? "propostas" : "semMovimento";
}
export function passaNoFiltro(r: ResumoCliente | undefined, f: FiltroLista, a?: ResumoArquivo): boolean {
  switch (f) {
    case "todos": return true;
    case "agora": return !!r?.agora.length;
    case "servico": return !!r?.contratos.length;
    case "comecar": return !!r?.futuros.length;
    case "tratar": return !!r?.avisos.length;
    case "semRotinas": return temContrato(r) && !r!.rotinas.length;
    case "venda": return !!r?.venda;
    case "semContrato": return !temContrato(r);
    case "antigos": return situacaoDoCliente(r, a) === "antigo";
    case "propostas": return situacaoDoCliente(r, a) === "propostas";
    case "semMovimento": return situacaoDoCliente(r, a) === "semMovimento";
    case "demo": return false;
  }
}
export type OrdemLista = "urgentes" | "nome" | "valor" | "proximo" | "arquivo";
export const ORDENS_LISTA: readonly { id: OrdemLista; nome: string }[] = [{ id: "urgentes", nome: "Urgentes primeiro" }, { id: "proximo", nome: "Próximo serviço" }, { id: "valor", nome: "Os que pagam mais" }, { id: "nome", nome: "De A a Z" }, { id: "arquivo", nome: "Com mais arquivo" }];
/** Quem está em serviço vem sempre antes de quem ainda não tem nada: com centenas de clientes, o que decorre não se pode perder no fim. */
export function ordenarClientes<T extends { id: string; nome: string }>(l: readonly T[], m: ReadonlyMap<string, ResumoCliente>, ordem: OrdemLista, arquivo?: ReadonlyMap<string, ResumoArquivo> | null): T[] {
  const nivel = (r?: ResumoCliente) => (!r ? 0 : r.agora.length ? 3 : r.contratos.length ? 2 : r.futuros.length || r.venda ? 1 : 0), valor = (r?: ResumoCliente) => (r?.porMes ?? 0) + (r?.porMesFuturo ?? 0), seguinte = (r?: ResumoCliente) => (r?.agora.length ? "0" : r?.seguintes[0]?.inicio_previsto ?? "9");
  return [...l].sort((a, b) => {
    const x = m.get(a.id), y = m.get(b.id), d = ordem === "urgentes" ? (y?.peso ?? 0) - (x?.peso ?? 0) || nivel(y) - nivel(x) : ordem === "valor" ? valor(y) - valor(x) : ordem === "proximo" ? seguinte(x).localeCompare(seguinte(y)) : ordem === "arquivo" ? (arquivo?.get(b.id)?.n ?? 0) - (arquivo?.get(a.id)?.n ?? 0) : 0;
    return d || a.nome.localeCompare(b.nome, "pt", { numeric: true });
  });
}
/** Os ativos com problema, somados por cliente. */
export function problemasPorCliente(edificios: readonly Pick<Edificio, "id" | "cliente_id">[], contagem: ReadonlyMap<string, { comProblema: number }> | undefined): Map<string, number> {
  const m = new Map<string, number>();
  for (const e of edificios) { const n = contagem?.get(e.id)?.comProblema ?? 0; if (n) m.set(e.cliente_id, (m.get(e.cliente_id) ?? 0) + n); }
  return m;
}
