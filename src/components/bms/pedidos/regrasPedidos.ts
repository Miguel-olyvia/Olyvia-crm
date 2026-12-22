// Regras puras dos Pedidos do cliente (especificação, secção 9). Sem React nem base de dados, para testar à parte.
import { ESTADOS_PEDIDO, type EstadoPedido, type Pedido, type TipoPedido } from "@/lib/bms/tiposOperacao";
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

// ---------------------------------------------------------------------------------------------------------------- o passo seguinte
// 22/12/2026: a equipa vê três passos (novo, proposta, tarefa) e decide uma vez. A base continua a exigir as passagens de
// PASSAGENS_PEDIDO uma a uma: cada opção leva o seu `caminho`, que a app percorre sozinha.

export type IdOpcao = "marcar" | "propor" | "aceitou" | "recusar";
export interface OpcaoPedido {
  id: IdOpcao;
  rotulo: string;
  /** Os estados por onde passa, pela ordem. «tarefa_criada» faz-se pela função da base. */
  caminho: readonly EstadoPedido[];
  principal: boolean;
}

/**
 * O que se pode fazer a um pedido agora. `incluido`: o ativo do pedido está na avença (null: não se sabe ou não há ativo).
 * A opção principal é marcar a tarefa, exceto quando o ativo está fora da avença ou o cliente pede uma rotina nova: aí é a proposta.
 */
export function opcoesDoPedido(p: Pick<Pedido, "tipo" | "estado">, incluido: boolean | null): OpcaoPedido[] {
  const recusar = (rotulo = "Recusar"): OpcaoPedido => ({ id: "recusar", rotulo, caminho: ["recusado"], principal: false });
  switch (p.estado) {
    case "recebido":
    case "em_analise": {
      const antes: EstadoPedido[] = p.estado === "recebido" ? ["em_analise"] : [];
      const proposta = incluido === false || (incluido === null && p.tipo === "rotina_nova");
      const opcoes: OpcaoPedido[] = [
        { id: "marcar", rotulo: "Marcar a tarefa", caminho: [...antes, "incluido", "tarefa_criada"], principal: !proposta },
        { id: "propor", rotulo: "Fazer proposta", caminho: [...antes, "a_orcamentar", "proposta_enviada"], principal: proposta },
      ];
      return [...opcoes.sort((x, y) => Number(y.principal) - Number(x.principal)), recusar()];
    }
    case "a_orcamentar":
      return [{ id: "propor", rotulo: "Enviar a proposta", caminho: ["proposta_enviada"], principal: true }, recusar()];
    case "proposta_enviada":
      return [{ id: "aceitou", rotulo: "O cliente aceitou", caminho: ["aceite", "tarefa_criada"], principal: true }, recusar("O cliente recusou")];
    case "incluido":
    case "aceite":
      return [{ id: "marcar", rotulo: "Marcar a tarefa", caminho: ["tarefa_criada"], principal: true }];
    default:
      return [];
  }
}

/** Porque é que a app sugere um dos dois caminhos num pedido novo; `null` quando não há nada a dizer. */
export function razaoDaSugestao(p: Pick<Pedido, "estado">, incluido: boolean | null): string | null {
  if ((p.estado !== "recebido" && p.estado !== "em_analise") || incluido == null) return null;
  return incluido ? "Este ativo está na avença: é só marcar." : "Este ativo não está na avença: precisa de proposta.";
}

/** De quem é a vez: da equipa, do cliente (tem a proposta) ou de ninguém. */
export function vezDoPedido(e: EstadoPedido): "nossa" | "cliente" | "fechado" {
  return estaFechado(e) ? "fechado" : e === "proposta_enviada" ? "cliente" : "nossa";
}

// ---------------------------------------------------------------------------------------------------------------- o caminho

export interface PassoCaminho {
  id: "novo" | "proposta" | "tarefa" | "recusado";
  nome: string;
  situacao: "feito" | "atual" | "por_fazer";
}

/** Os três passos de um pedido. Quem está na avença salta a proposta. */
export function caminhoDoPedido(p: Pick<Pedido, "estado" | "valor_proposto" | "destino">): PassoCaminho[] {
  const comProposta = p.valor_proposto != null || p.destino != null || ["a_orcamentar", "proposta_enviada", "aceite"].includes(p.estado);
  const novo = p.estado === "recebido" || p.estado === "em_analise";
  const passo = (id: PassoCaminho["id"], nome: string, situacao: PassoCaminho["situacao"]): PassoCaminho => ({ id, nome, situacao });
  const passos = [passo("novo", "Novo", novo ? "atual" : "feito")];
  if (comProposta) passos.push(passo("proposta", "Proposta", p.estado === "a_orcamentar" || p.estado === "proposta_enviada" ? "atual" : "feito"));
  if (p.estado === "recusado") passos.push(passo("recusado", "Recusado", "atual"));
  else passos.push(passo("tarefa", "Tarefa", p.estado === "tarefa_criada" ? "feito" : p.estado === "incluido" || p.estado === "aceite" ? "atual" : "por_fazer"));
  return passos;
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

