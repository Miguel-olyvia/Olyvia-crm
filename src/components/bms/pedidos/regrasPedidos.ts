// Regras puras dos Pedidos do cliente (especificação, secção 9). Sem React nem base de dados, para testar à parte.
import { ESTADOS_PEDIDO, PASSAGENS_PEDIDO, type EstadoPedido, type Pedido, type TipoPedido } from "@/lib/bms/tiposOperacao";
import { numeroOuNulo } from "@/lib/bms/tipos";

export const nomeEstadoPedido = (e: EstadoPedido): string => ESTADOS_PEDIDO.find((x) => x.id === e)?.nome ?? e;
/** De onde veio o pedido, para a equipa: o que a equipa criou «como o cliente» não se confunde com um pedido do cliente. */
export function textoOrigemPedido(p: Pick<Pedido, "origem" | "pre_visualizacao">, curto = false): string {
  if (p.origem !== "portal") return "Registado pela equipa";
  if (p.pre_visualizacao) return curto ? "Portal · pré-visualização" : "Portal do cliente, em pré-visualização (criado pela equipa)";
  return curto ? "Portal" : "Portal do cliente";
}

/** Quem respondeu à proposta e quando, ou null se ainda não houve resposta registada. */
export function textoRespostaProposta(p: Pick<Pedido, "respondido_em" | "resposta_pre_visualizacao">): string | null {
  if (!p.respondido_em) return null;
  const d = new Date(p.respondido_em);
  if (Number.isNaN(d.getTime())) return null;
  const dia = new Intl.DateTimeFormat("pt-PT", { timeZone: "Europe/Lisbon", day: "numeric", month: "long", year: "numeric" }).format(d);
  const hora = new Intl.DateTimeFormat("pt-PT", { timeZone: "Europe/Lisbon", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
  return `${dia}, às ${hora} · ${p.resposta_pre_visualizacao ? "pela equipa, na pré-visualização do portal" : "registada pela equipa"}`;
}

export const estaFechado = (e: EstadoPedido): boolean => ESTADOS_PEDIDO.find((x) => x.id === e)?.fechado ?? false;

// ---------------------------------------------------------------------------------------------------------------- ações por estado

export type IdAcao =
  | "analisar" | "recusar" | "incluido" | "orcamentar" | "enviar_proposta" | "cliente_aceitou" | "cliente_recusou" | "criar_tarefa";
export interface AcaoPedido {
  id: IdAcao;
  rotulo: string;
  /** O estado para onde o pedido passa (sempre uma passagem de PASSAGENS_PEDIDO). */
  destino: EstadoPedido;
  /** O que a ação pede antes de gravar. */
  pede: "nada" | "motivo" | "valor" | "destino_aceite" | "tarefa";
  /** A ação principal do estado (a que o botão principal destaca). */
  principal: boolean;
}

const ACOES: Record<EstadoPedido, readonly AcaoPedido[]> = {
  recebido: [
    { id: "analisar", rotulo: "Começar a analisar", destino: "em_analise", pede: "nada", principal: true },
    { id: "recusar", rotulo: "Recusar", destino: "recusado", pede: "motivo", principal: false },
  ],
  em_analise: [
    { id: "incluido", rotulo: "Está incluído no contrato", destino: "incluido", pede: "nada", principal: false },
    { id: "orcamentar", rotulo: "Orçamentar", destino: "a_orcamentar", pede: "nada", principal: false },
    { id: "recusar", rotulo: "Recusar", destino: "recusado", pede: "motivo", principal: false },
  ],
  a_orcamentar: [
    { id: "enviar_proposta", rotulo: "Enviar proposta", destino: "proposta_enviada", pede: "valor", principal: true },
    { id: "recusar", rotulo: "Recusar", destino: "recusado", pede: "motivo", principal: false },
  ],
  proposta_enviada: [
    { id: "cliente_aceitou", rotulo: "O cliente aceitou", destino: "aceite", pede: "destino_aceite", principal: true },
    { id: "cliente_recusou", rotulo: "O cliente recusou", destino: "recusado", pede: "motivo", principal: false },
  ],
  incluido: [{ id: "criar_tarefa", rotulo: "Criar a tarefa", destino: "tarefa_criada", pede: "tarefa", principal: true }],
  aceite: [{ id: "criar_tarefa", rotulo: "Criar a tarefa", destino: "tarefa_criada", pede: "tarefa", principal: true }],
  recusado: [],
  tarefa_criada: [],
};

/** Só as ações que PASSAGENS_PEDIDO permite a partir do estado atual. */
export function acoesDoEstado(estado: EstadoPedido): AcaoPedido[] {
  return ACOES[estado].filter((a) => PASSAGENS_PEDIDO[estado].includes(a.destino));
}

/**
 * Em análise: a ação a sugerir. Uma avaria num ativo incluído no contrato não passa pelo comercial (secção 9, critérios).
 * Devolve a ação sugerida e o texto que a explica; `null` quando não há nada a sugerir.
 */
export function sugestaoEmAnalise(p: Pick<Pedido, "tipo" | "estado" | "ativo_id">, ativoIncluidoNoContrato: boolean | null): { acao: IdAcao; texto: string } | null {
  if (p.estado !== "em_analise" || p.tipo !== "avaria" || !p.ativo_id || ativoIncluidoNoContrato == null) return null;
  return ativoIncluidoNoContrato
    ? { acao: "incluido", texto: "Este ativo está incluído no contrato. A avaria não passa pelo comercial: segue para atribuir técnico." }
    : { acao: "orcamentar", texto: "Este ativo não está incluído no contrato. O comercial orçamenta e segue o caminho da proposta." };
}

// ---------------------------------------------------------------------------------------------------------------- o caminho

export interface PassoCaminho {
  id: EstadoPedido;
  nome: string;
  situacao: "feito" | "atual" | "por_fazer";
}

/** Os passos da secção 9.3 em linha, até ao estado atual e os que faltam pelo ramo em que o pedido vai. */
export function caminhoDoPedido(p: Pick<Pedido, "estado" | "valor_proposto" | "destino">): PassoCaminho[] {
  const orcamentado = p.valor_proposto != null || p.destino != null;
  let ids: EstadoPedido[];
  switch (p.estado) {
    case "recebido":
    case "em_analise":
      ids = ["recebido", "em_analise", "tarefa_criada"];
      break;
    case "incluido":
      ids = ["recebido", "em_analise", "incluido", "tarefa_criada"];
      break;
    case "a_orcamentar":
    case "proposta_enviada":
    case "aceite":
      ids = ["recebido", "em_analise", "a_orcamentar", "proposta_enviada", "aceite", "tarefa_criada"];
      break;
    case "recusado":
      ids = orcamentado ? ["recebido", "em_analise", "a_orcamentar", "proposta_enviada", "recusado"] : ["recebido", "em_analise", "recusado"];
      break;
    case "tarefa_criada":
      ids = orcamentado ? ["recebido", "em_analise", "a_orcamentar", "proposta_enviada", "aceite", "tarefa_criada"] : ["recebido", "em_analise", "incluido", "tarefa_criada"];
      break;
  }
  const atual = ids.indexOf(p.estado);
  return ids.map((id, i) => ({ id, nome: nomeEstadoPedido(id), situacao: i < atual ? "feito" : i === atual ? "atual" : "por_fazer" }));
}

// ---------------------------------------------------------------------------------------------------------------- tempo

/** «hoje», «há 1 dia», «há 2 dias», «há 3 semanas», «há 2 meses». Datas no futuro contam como hoje. */
export function haQuantoTempo(iso: string, agora: Date = new Date()): string {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return "";
  const dias = Math.floor((agora.getTime() - t) / 86_400_000);
  if (dias < 1) return "hoje";
  if (dias === 1) return "há 1 dia";
  if (dias < 14) return `há ${dias} dias`;
  if (dias < 60) return `há ${Math.floor(dias / 7)} semanas`;
  const meses = Math.floor(dias / 30);
  if (meses < 24) return `há ${meses} meses`;
  return `há ${Math.floor(dias / 365)} anos`;
}

// ---------------------------------------------------------------------------------------------------------------- números e filtros

export interface ContagemPedidos {
  porTratar: number; // recebido e em análise
  aOrcamentar: number;
  aEsperaDoCliente: number; // proposta enviada
  prontosParaTarefa: number; // incluído e aceite
}

export function contagensPedidos(pedidos: readonly Pick<Pedido, "estado">[]): ContagemPedidos {
  const c: ContagemPedidos = { porTratar: 0, aOrcamentar: 0, aEsperaDoCliente: 0, prontosParaTarefa: 0 };
  for (const { estado } of pedidos) {
    if (estado === "recebido" || estado === "em_analise") c.porTratar += 1;
    else if (estado === "a_orcamentar") c.aOrcamentar += 1;
    else if (estado === "proposta_enviada") c.aEsperaDoCliente += 1;
    else if (estado === "incluido" || estado === "aceite") c.prontosParaTarefa += 1;
  }
  return c;
}

export type FiltroEstadoPedido = "abertos" | "todos" | EstadoPedido;

export function filtrarPedidos<T extends Pick<Pedido, "estado" | "tipo">>(pedidos: readonly T[], estado: FiltroEstadoPedido, tipo: TipoPedido | "todos"): T[] {
  return pedidos.filter((p) => {
    if (estado === "abertos" ? estaFechado(p.estado) : estado !== "todos" && p.estado !== estado) return false;
    return tipo === "todos" || p.tipo === tipo;
  });
}

// ---------------------------------------------------------------------------------------------------------------- formulários

export interface FormNovoPedido {
  cliente_id: string;
  edificio_id: string;
  tipo: TipoPedido | "";
  servico: string;
  ativo_id: string;
  titulo: string;
  descricao: string;
}

/** Devolve a mensagem do primeiro problema, ou `null` se o pedido pode gravar-se. */
export function validarNovoPedido(f: FormNovoPedido): string | null {
  if (!f.cliente_id) return "Escolhe o cliente.";
  if (!f.tipo) return "Escolhe o tipo de pedido.";
  if (!f.edificio_id) return "Escolhe o edifício ou lugar.";
  if (!f.servico) return "Escolhe o serviço.";
  if (f.tipo === "avaria" && !f.ativo_id) return "Numa avaria, escolhe o ativo que tem o problema.";
  if (!f.titulo.trim()) return "Escreve um título curto.";
  return null;
}

export function validarMotivo(motivo: string): string | null {
  return motivo.trim().length < 3 ? "Escreve o motivo." : null;
}

/** O valor em euros escrito à mão («1 250,50» ou «1250.5»). */
export function lerValorEuros(v: string): number | null {
  return numeroOuNulo(v.replace(/\s+/g, "").replace(/€/g, ""));
}

export function validarValor(v: string): string | null {
  const n = lerValorEuros(v);
  return n == null || n <= 0 ? "Escreve o valor proposto, em euros, maior que zero." : null;
}

const fmtLisboa = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Lisbon", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});
/** A hora de parede em Lisboa nesse instante, em milissegundos «UTC» (para comparar com a hora escolhida). */
function paredeLisboa(ms: number): number {
  const p: Record<string, number> = {};
  for (const x of fmtLisboa.formatToParts(new Date(ms))) if (x.type !== "literal") p[x.type] = Number(x.value);
  return Date.UTC(p.year!, p.month! - 1, p.day!, (p.hour ?? 0) % 24, p.minute!, p.second ?? 0);
}

/**
 * «2026-12-21» e «09:30», que são hora de Lisboa (qualquer que seja o fuso do computador) → ISO UTC.
 * `null` se faltar, não existir, ou se a hora não existe em Lisboa (o salto da mudança de hora). Na hora repetida do outono vale a primeira.
 */
export function inicioIso(dia: string, hora: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || !/^\d{2}:\d{2}$/.test(hora)) return null;
  const [a, m, d] = dia.split("-").map(Number);
  const [h, min] = hora.split(":").map(Number);
  const parede = Date.UTC(a!, m! - 1, d!, h!, min!, 0);
  const d0 = new Date(parede);
  if (Number.isNaN(parede) || d0.getUTCMonth() !== m! - 1 || d0.getUTCDate() !== d! || h! > 23 || min! > 59) return null;
  // Testa os dois desvios possíveis (verão 60 min, inverno 0), o mais cedo primeiro.
  const candidatos = [parede - 60 * 60_000, parede].filter((t) => paredeLisboa(t) === parede);
  return candidatos.length ? new Date(candidatos[0]).toISOString() : null;
}

const fmtDiaLisboa = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Lisbon", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" });
const doisDigitos = (n: number) => String(n).padStart(2, "0");
const diaIso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * O início sugerido para a tarefa de um pedido, em hora de Lisboa.
 * Avaria: a próxima hora certa de hoje, se ainda for antes das 19:00; senão o dia seguinte às 09:00.
 * Os outros tipos: o dia útil seguinte às 09:00.
 */
export function sugestaoInicio(tipo: TipoPedido, agora: Date): { dia: string; hora: string } {
  const p: Record<string, number> = {};
  for (const x of fmtDiaLisboa.formatToParts(agora)) if (x.type !== "literal") p[x.type] = Number(x.value);
  const hoje = Date.UTC(p.year!, p.month! - 1, p.day!);
  const DIA = 86_400_000;
  if (tipo === "avaria") {
    const h = (p.hour ?? 0) % 24;
    if (h < 19) {
      let proxima = h + 1;
      const dia = diaIso(hoje);
      // Na mudança de hora a hora certa pode não existir em Lisboa: avança uma hora.
      while (proxima < 24 && !inicioIso(dia, `${doisDigitos(proxima)}:00`)) proxima += 1;
      if (proxima < 24) return { dia, hora: `${doisDigitos(proxima)}:00` };
    }
    return { dia: diaIso(hoje + DIA), hora: "09:00" };
  }
  let seguinte = hoje + DIA;
  while ([0, 6].includes(new Date(seguinte).getUTCDay())) seguinte += DIA;
  return { dia: diaIso(seguinte), hora: "09:00" };
}

export function validarTarefa(dia: string, hora: string, duracaoMin: string): string | null {
  if (!inicioIso(dia, hora)) return "Escolhe o dia e a hora da tarefa.";
  const n = Number(duracaoMin);
  if (!Number.isInteger(n) || n < 5 || n > 1440) return "A duração é em minutos, entre 5 e 1440.";
  return null;
}

