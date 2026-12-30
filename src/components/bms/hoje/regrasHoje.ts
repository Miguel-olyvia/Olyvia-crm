// O «Hoje» da BMG Services (23/12/2026): tudo o que espera por alguém da equipa, numa só fila, do que mais custa ao cliente para o que
// pode esperar. Regras puras, com testes; quem lê e quem mostra está em useHojeBms.ts e PaginaHoje.tsx.
import type { Negocio } from "@/lib/bms/tipos";
import type { Pedido, Tarefa } from "@/lib/bms/tiposOperacao";
import { estadoDaCobranca, porLembrar, situacaoDaCobranca, type Cobranca } from "../cobrancas/regrasCobrancas";
import type { Entrada } from "../percurso/regrasEntradas";
import { esperaChamada, haQuanto } from "../percurso/regrasEntradas";
import { eUnica } from "../percurso/regrasPercurso";
import { vezDoPedido } from "../pedidos/regrasPedidos";
import { atrasada, textoAtraso } from "../pulse/regrasPulse";
import { clienteEspera, type Seguinte, type SituacaoResumo } from "../regrasFluxo";
import type { SemQuemVa } from "../pessoal/regrasPessoal";
import { diaLisboa, horaLisboa, somarDias, tituloDia } from "../tarefas/regrasTarefas";
import type { Tom } from "../pecas";

export type GrupoHoje = "vendas" | "clientes" | "operacao";
export const GRUPOS_HOJE: readonly { id: GrupoHoje; nome: string }[] = [{ id: "vendas", nome: "Vendas" }, { id: "clientes", nome: "Clientes" }, { id: "operacao", nome: "No terreno" }];
/** De que é cada linha: dá o ícone e junta as que são iguais quando são muitas. */
export type TipoHoje = "venda" | "entradas" | "avaria" | "pedido" | "equipamento" | "atraso" | "sem_quem_va" | "sem_tecnico" | "sem_tecnico_depois" | "fornecedores" | "sem_plano" | "acaba" | "pagou" | "por_pagar" | "cobranca_falhou";
export type AcaoHoje = { que: "negocio"; id: string } | { que: "entradas" } | { que: "pedido"; id: string } | { que: "tarefa"; id: string } | { que: "cobranca"; id: string } | { que: "renovar"; contrato: string } | { que: "ir"; para: string };
export interface ItemHoje { id: string; grupo: GrupoHoje; tipo: TipoHoje; peso: number; tom: Tom; titulo: string; texto: string; botao: string; acao: AcaoHoje; /** Só nas vendas: o que o botão faz. */ passo?: Seguinte["tipo"] }

export interface ContratoCurto { id: string; cliente_id: string; titulo: string; data_fim: string | null; periodicidade_pagamento?: string | null }
export interface PedidoDeEquipamento { id: string; edificio_id: string; acao: "juntar" | "apagar"; created_at: string }
interface VendaHoje { negocio: Negocio; aviso: { texto: string; tom: Tom; urgente: boolean } | null; seguinte: Seguinte | null; situacao: SituacaoResumo | undefined }

const DIAS_FIM = 45;
/** Quantas linhas iguais se mostram antes de «ver mais». */
export const LIMITE_IGUAIS = 3;
const diasEntre = (de: string, ate: string): number => Math.round((Date.parse(`${ate.slice(0, 10)}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 864e5);
const plural = (n: number, um: string, varios: string): string => `${n} ${n === 1 ? um : varios}`;

export function filaDeHoje(d: {
  agora: Date;
  vendas: readonly VendaHoje[]; entradas: readonly Pick<Entrada, "id">[]; pedidos: readonly Pedido[]; equipamentos: readonly PedidoDeEquipamento[];
  /** As tarefas por fazer: as atrasadas e as dos próximos dias. */ tarefas: readonly Tarefa[];
  /** Serviços marcados cujo técnico, entretanto, ficou ausente ou saiu. */ semQuemVa?: readonly SemQuemVa[];
  contratos: readonly ContratoCurto[]; /** Os contratos que já têm trabalho marcado; `null` enquanto não se sabe. */ comRotinas: ReadonlySet<string> | null;
  /** O que está por pagar, sem os primeiros pagamentos: esses já aparecem como venda. */ cobrancas?: readonly Cobranca[]; dinheiro?: (v: number) => string;
  /** Quantas cobranças a base não conseguiu criar. */ cobrancasFalhadas?: number;
  /** Técnicos e serviços que os fornecedores propuseram. */ fornecedoresPorDecidir?: number;
  /** Os contratos que já têm uma renovação no Pipeline; `null` numa base que ainda não renova. */ emRenovacao?: ReadonlySet<string> | null;
  cliente: (id: string | null) => string | undefined; edificio: (id: string | null) => string | undefined;
}): ItemHoje[] {
  const out: ItemHoje[] = [], hoje = diaLisboa(d.agora), ms = d.agora.getTime();
  const juntar = (...x: (string | null | undefined | false)[]) => x.filter(Boolean).join(" · ");

  for (const v of d.vendas) {
    const n = v.negocio;
    // um orçamento por fazer espera sempre por nós, mesmo sem aviso no cartão do Pipeline
    const orcar = v.seguinte?.tipo === "orcamento";
    if ((!v.aviso?.urgente && !orcar) || !v.seguinte || v.seguinte.tipo === "acompanhar") continue;
    const quem = d.cliente(n.cliente_id) ?? n.contacto_nome;
    out.push({
      id: `n:${n.id}`, grupo: "vendas", tipo: "venda", peso: esperaChamada(n) ? 0 : clienteEspera(n, v.situacao) || n.levantamento_enviado_em && v.seguinte.tipo === "validar" ? 3 : 5, tom: v.aviso?.tom ?? "lilas",
      titulo: n.titulo, texto: juntar(v.aviso?.texto ?? "Falta fazer o preço", quem !== n.titulo && quem), botao: v.seguinte.rotulo, acao: { que: "negocio", id: n.id }, passo: v.seguinte.tipo,
    });
  }
  if (d.entradas.length) out.push({ id: "entradas", grupo: "vendas", tipo: "entradas", peso: 6, tom: "azul", titulo: plural(d.entradas.length, "contacto por decidir", "contactos por decidir"), texto: "Chegaram sozinhos e não entraram no Pipeline", botao: "Decidir", acao: { que: "entradas" } });

  for (const p of d.pedidos) {
    if (vezDoPedido(p.estado) !== "nossa") continue;
    const avaria = p.tipo === "avaria";
    out.push({
      id: `p:${p.id}`, grupo: "clientes", tipo: avaria ? "avaria" : "pedido", peso: avaria ? 1 : 4, tom: avaria ? "alerta" : "azul", titulo: p.titulo,
      texto: juntar(`${avaria ? "Avaria" : "Pediu"} ${haQuanto(p.created_at, ms)}`, d.cliente(p.cliente_id), d.edificio(p.edificio_id)),
      botao: p.estado === "aceite" || p.estado === "incluido" ? "Marcar" : p.estado === "a_orcamentar" ? "Fazer preço" : "Tratar", acao: { que: "pedido", id: p.id },
    });
  }
  const porEdificio = new Map<string, PedidoDeEquipamento[]>();
  for (const e of d.equipamentos) porEdificio.set(e.edificio_id, [...(porEdificio.get(e.edificio_id) ?? []), e]);
  for (const [id, l] of porEdificio) {
    out.push({ id: `e:${id}`, grupo: "clientes", tipo: "equipamento", peso: 4, tom: "lilas", titulo: d.edificio(id) ?? "Um edifício", texto: `O cliente pediu ${plural(l.length, "mudança nos equipamentos", "mudanças nos equipamentos")}`, botao: "Ver", acao: { que: "ir", para: `/bmg/edificios/${id}` } });
  }

  // um cliente pode ter vários contratos: só falta o plano se nenhum deles tiver trabalho marcado
  const ativos = d.contratos.filter((c) => !eUnica(c.periodicidade_pagamento)).filter((c) => !c.data_fim || c.data_fim >= hoje), porCliente = new Map<string, ContratoCurto[]>();
  for (const c of ativos) porCliente.set(c.cliente_id, [...(porCliente.get(c.cliente_id) ?? []), c]);
  for (const [id, l] of porCliente) {
    const ir = { que: "ir", para: `/bmg/clientes/${id}?sep=contratos` } as const, nome = d.cliente(id) ?? "Um cliente";
    if (d.comRotinas && !l.some((c) => d.comRotinas!.has(c.id))) out.push({ id: `s:${id}`, grupo: "clientes", tipo: "sem_plano", peso: 3, tom: "aviso", titulo: nome, texto: "Já paga a avença e ainda não há trabalho marcado", botao: "Ver o plano", acao: ir });
    // com outro contrato que continue, não há nada a renovar
    const fim = l.every((c) => c.data_fim) ? l.map((c) => c.data_fim!).sort().slice(-1)[0]! : null, dias = fim ? diasEntre(hoje, fim) : Infinity;
    if (fim && d.emRenovacao && l.some((c) => d.emRenovacao!.has(c.id))) continue; // já se está a tratar: aparece nas vendas
    const um = d.emRenovacao && l.length === 1 ? l[0]! : null;
    if (dias <= DIAS_FIM) out.push({ id: `c:${id}`, grupo: "clientes", tipo: "acaba", peso: 7, tom: "aviso", titulo: nome, texto: `A avença acaba ${dias === 0 ? "hoje" : dias === 1 ? "amanhã" : `daqui a ${dias} dias`}`, botao: um ? "Renovar" : "Ver a avença", acao: um ? { que: "renovar", contrato: um.id } : ir });
  }

  if (d.cobrancasFalhadas) out.push({ id: "falhas", grupo: "clientes", tipo: "cobranca_falhou", peso: 3, tom: "alerta", titulo: plural(d.cobrancasFalhadas, "cobrança falhou", "cobranças falharam"), texto: "O pagamento não chegou a ser criado", botao: "Ver", acao: { que: "ir", para: "/bmg/cobrancas" } });
  for (const c of d.cobrancas ?? []) {
    const s = situacaoDaCobranca(c, hoje), pagou = s === "avisada";
    if (!pagou && !porLembrar(c, hoje)) continue;
    out.push({
      id: `f:${c.id}`, grupo: "clientes", tipo: pagou ? "pagou" : "por_pagar", peso: pagou ? 3 : 5, tom: pagou ? "azul" : "aviso", titulo: d.cliente(c.cliente_id) ?? "Um cliente",
      texto: juntar(d.dinheiro?.(Number(c.total)), estadoDaCobranca(c, hoje).texto, c.descricao), botao: pagou ? "Confirmar" : "Lembrar", acao: { que: "cobranca", id: c.id },
    });
  }

  const depois: Tarefa[] = [];
  for (const t of [...d.tarefas].sort((a, b) => Date.parse(a.inicio_previsto) - Date.parse(b.inicio_previsto))) {
    const onde = juntar(d.edificio(t.edificio_id), t.tecnico_nome);
    if (atrasada(t, d.agora)) out.push({ id: `t:${t.id}`, grupo: "operacao", tipo: "atraso", peso: 2, tom: "alerta", titulo: t.titulo, texto: juntar(textoAtraso(t.inicio_previsto, d.agora), onde), botao: "Resolver", acao: { que: "tarefa", id: t.id } });
    else if (t.estado === "por_atribuir") {
      const dia = diaLisboa(t.inicio_previsto);
      if (t.devolvida_em) out.push({ id: `t:${t.id}`, grupo: "operacao", tipo: "sem_tecnico", peso: 2, tom: "aviso", titulo: t.titulo, texto: juntar(`${tituloDia(dia, hoje)} às ${horaLisboa(t.inicio_previsto)}, ${t.devolvida_por ?? "o técnico"} ${dia < hoje ? "não foi" : "não pode ir"}`, onde), botao: "Escolher técnico", acao: { que: "tarefa", id: t.id } });
      else if (dia === hoje) out.push({ id: `t:${t.id}`, grupo: "operacao", tipo: "sem_tecnico", peso: 2, tom: "aviso", titulo: t.titulo, texto: juntar(`Hoje às ${horaLisboa(t.inicio_previsto)}, sem técnico`, onde), botao: "Escolher técnico", acao: { que: "tarefa", id: t.id } });
      else if (dia > hoje && dia <= somarDias(hoje, 7)) depois.push(t);
    }
  }
  if (depois.length === 1) out.push({ id: `t:${depois[0]!.id}`, grupo: "operacao", tipo: "sem_tecnico_depois", peso: 6, tom: "neutro", titulo: depois[0]!.titulo, texto: juntar(`${tituloDia(diaLisboa(depois[0]!.inicio_previsto), hoje)}, sem técnico`, d.edificio(depois[0]!.edificio_id)), botao: "Escolher técnico", acao: { que: "tarefa", id: depois[0]!.id } });
  else if (depois.length) out.push({ id: "depois", grupo: "operacao", tipo: "sem_tecnico_depois", peso: 6, tom: "neutro", titulo: `${depois.length} serviços sem técnico`, texto: "Nos próximos 7 dias", botao: "Distribuir", acao: { que: "ir", para: "/bmg/tarefas" } });
  for (const s of d.semQuemVa ?? []) {
    const quem = s.tecnico_nome ?? "Quem ia";
    out.push({ id: `q:${s.tarefa_id}`, grupo: "operacao", tipo: "sem_quem_va", peso: 2, tom: "aviso", titulo: s.titulo, texto: juntar(`${tituloDia(diaLisboa(s.inicio_previsto), hoje)} às ${horaLisboa(s.inicio_previsto)}`, s.motivo === "saiu" ? `${quem} já não está na equipa` : `${quem} está ausente nesse dia`, d.edificio(s.edificio_id)), botao: "Trocar técnico", acao: { que: "tarefa", id: s.tarefa_id } });
  }
  if (d.fornecedoresPorDecidir) out.push({ id: "fornecedores", grupo: "operacao", tipo: "fornecedores", peso: 5, tom: "lilas", titulo: plural(d.fornecedoresPorDecidir, "proposta de um fornecedor", "propostas de fornecedores"), texto: "Técnicos, serviços ou produtos à espera de um sim", botao: "Decidir", acao: { que: "ir", para: "/bmg/fornecedores" } });

  return out.map((x, i) => ({ x, i })).sort((a, b) => a.x.peso - b.x.peso || a.i - b.i).map((y) => y.x);
}

/** O mesmo tipo com a mesma pressa: três leads novas não escondem o cliente que já disse que pagou. */
const monte = (x: ItemHoje): string => `${x.tipo}:${x.peso}`;
export type LinhaHoje = { item: ItemHoje } | { mais: string; tipo: TipoHoje; n: number };
/** As primeiras de cada monte e, no sítio da última, quantas mais há: dez tarefas atrasadas não podem esconder o cliente que ligou. */
export function encurtar(itens: readonly ItemHoje[], abertos: ReadonlySet<string>, limite = LIMITE_IGUAIS): LinhaHoje[] {
  const total = new Map<string, number>(), visto = new Map<string, number>(), out: LinhaHoje[] = [];
  for (const x of itens) total.set(monte(x), (total.get(monte(x)) ?? 0) + 1);
  for (const x of itens) {
    const m = monte(x), n = (visto.get(m) ?? 0) + 1, t = total.get(m)!;
    visto.set(m, n);
    // uma a mais não merece um botão: mostra-se
    if (abertos.has(m) || t <= limite + 1 || n <= limite) out.push({ item: x });
    else if (n === limite + 1) out.push({ mais: m, tipo: x.tipo, n: t - limite });
  }
  return out;
}
export const textoMais = (t: TipoHoje, n: number): string => `Mais ${n} ${({ venda: "negócios", entradas: "contactos", avaria: "avarias", pedido: "pedidos", equipamento: "edifícios", atraso: "atrasadas", sem_quem_va: "serviços sem quem vá", sem_tecnico: "sem técnico hoje", sem_tecnico_depois: "sem técnico", fornecedores: "propostas", sem_plano: "sem plano", acaba: "avenças a acabar", pagou: "dizem que pagaram", por_pagar: "pagamentos em atraso", cobranca_falhou: "cobranças que falharam" } as const)[t]}`;

/** O terreno de hoje em quatro números. */
export function numerosDoDia(tarefas: readonly Tarefa[], agora: Date): { porComecar: number; emCurso: number; feitas: number; atrasadas: number } {
  const hoje = diaLisboa(agora), r = { porComecar: 0, emCurso: 0, feitas: 0, atrasadas: 0 };
  for (const t of tarefas) {
    if (atrasada(t, agora)) r.atrasadas++;
    else if (t.estado === "em_curso") r.emCurso++;
    else if (diaLisboa(t.inicio_previsto) !== hoje) continue;
    else if (t.estado === "concluida") r.feitas++;
    else if (t.estado === "atribuida" || t.estado === "por_atribuir") r.porComecar++;
  }
  return r;
}

export const saudacao = (agora: Date): string => { const h = Number(horaLisboa(agora).slice(0, 2)); return h < 6 || h >= 20 ? "Boa noite" : h < 13 ? "Bom dia" : "Boa tarde"; };

// ------------------------------------------------------------------------------------------------------------------ as estrelas
export interface AvaliacaoLida { tarefa_id: string; edificio_id: string; estrelas: number; comentario: string | null; pre_visualizacao: boolean; created_at: string }
export interface MediaTecnico { media: number; n: number }
/** Menos do que isto não diz nada sobre ninguém. */
export const MINIMO_AVALIACOES = 3;
export const media = (l: readonly { estrelas: number }[]): number | null => (l.length ? Math.round((l.reduce((s, x) => s + x.estrelas, 0) / l.length) * 10) / 10 : null);
/** A média de cada técnico, só com o que os clientes deram (o que a equipa experimenta na vista do cliente não conta) e a partir de três. */
export function mediaPorTecnico(avaliacoes: readonly AvaliacaoLida[], tecnicoDe: ReadonlyMap<string, string | null>): Map<string, MediaTecnico> {
  const m = new Map<string, AvaliacaoLida[]>();
  for (const a of avaliacoes) { const t = tecnicoDe.get(a.tarefa_id); if (t && !a.pre_visualizacao) m.set(t, [...(m.get(t) ?? []), a]); }
  return new Map([...m].filter(([, l]) => l.length >= MINIMO_AVALIACOES).map(([t, l]) => [t, { media: media(l)!, n: l.length }]));
}
