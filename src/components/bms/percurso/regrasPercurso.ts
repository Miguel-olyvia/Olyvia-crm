// O percurso da venda (22/12/2026): chamada › orçamento › proposta no portal › contrato assinado › pagamento › serviço a andar.
// Os tipos do que a base devolve (migração 20270169200000) e as contas, sem React nem base de dados.
import { diaUtil } from "@/lib/bms/feriados";
import { SERVICOS, euros, type Servico } from "@/lib/bms/tipos";
import type { Frequencia } from "@/lib/bms/tiposOperacao";
import { proximoMes } from "../premios/regrasTrouxe";
import type { TrabalhoUnico } from "./orcamento/contas";

/** «Única»: um trabalho que se faz uma só vez (migração 20270188000000). Não está em `PERIODICIDADES`, que é a lista de onde se escolhe a avença. */
export type Periodicidade = "Mensal" | "Trimestral" | "Semestral" | "Anual" | "Única";
export const eUnica = (p: string | null | undefined): boolean => p === "Única";
export const PERIODICIDADES: readonly { id: Periodicidade; nome: string; meses: number; cada: string }[] = [
  { id: "Mensal", nome: "Mensal", meses: 1, cada: "por mês" },
  { id: "Trimestral", nome: "Trimestral", meses: 3, cada: "de 3 em 3 meses" },
  { id: "Semestral", nome: "Semestral", meses: 6, cada: "de 6 em 6 meses" },
  { id: "Anual", nome: "Anual", meses: 12, cada: "por ano" },
];
export const cadaQuanto = (p: Periodicidade): string => (eUnica(p) ? "uma só vez" : PERIODICIDADES.find((x) => x.id === p)?.cada ?? "");
/** De quantos em quantos meses se cobra. Um trabalho de uma só vez conta como um período. */
export const mesesDe = (p: Periodicidade): number => PERIODICIDADES.find((x) => x.id === p)?.meses ?? 1;

export interface LinhaProposta {
  servico: Servico;
  descricao: string;
  /** Por mês, sem IVA. */
  valor: number;
  /** Cada área, equipamento ou posto, com a rotina combinada (migração 20270170600000). Nunca leva custos nem margens. */
  itens?: ItemProposta[];
}

/** Uma linha de um serviço, tal como o cliente a vê e como passa para o contrato. */
export interface ItemProposta {
  nome: string;
  detalhe: string;
  qtd: number;
  m2: number | null;
  /** Por mês, sem IVA. `null`: a proposta só mostra o total de cada serviço. */
  valor: number | null;
  /** De quanto em quanto tempo se faz; `null` se não tiver rotina. */
  freq: Frequencia | null;
  dias: number[];
  /** «HH:MM» */
  hora: string | null;
  /** Os minutos de cada vez, de tudo o que está nesta linha (num posto, por pessoa). */
  min: number | null;
  /** Os ativos a que se refere, para o plano de serviço nascer daqui. */
  ativos: string[];
}

/** O documento que o cliente recebe: por que ordem aparecem as partes, e os textos que a equipa juntou. */
export type BlocoDocumento =
  | { id: string; tipo: "servico"; servico: Servico }
  | { id: string; tipo: "texto"; titulo: string; texto: string }
  | { id: string; tipo: "valor" }
  | { id: string; tipo: "condicoes" };
export interface DocumentoProposta { v: 1; blocos: BlocoDocumento[]; /** Mostrar o valor de cada linha, ou só o de cada serviço. */ precos: "itens" | "servicos" }

export interface Percurso {
  id: string;
  negocio_id: string;
  /** O edifício desta venda (migração 20270169500000). */
  edificio?: { id: string; nome: string } | null;
  empresa: string;
  cliente: { nome: string; contacto: string | null };
  proposta: {
    /** «BMG 2027/001» (migração 20270193000000). */ referencia?: string | null; titulo: string; linhas: LinhaProposta[]; valor_mes: number; iva_taxa: number; periodicidade: Periodicidade; meses: number; duracao_meses: number;
    data_inicio: string; /** O último dia; só nos trabalhos de uma só vez. */ data_fim?: string | null; validade: string; mensagem: string | null; condicoes: string; estado: "enviada" | "ajuste" | "aceite" | "recusada" | "substituida"; enviada_em: string;
    respondida_em: string | null; respondida_nome: string | null; motivo_recusa: string | null; pre_visualizacao: boolean; fora_de_prazo: boolean;
    documento?: DocumentoProposta | null;
  };
  contrato: {
    id: string; estado: "por_assinar" | "assinado" | "ativo" | "suspenso" | "terminado" | "rascunho"; conteudo: ConteudoContrato; data_inicio: string; data_fim: string | null;
    assinado_em: string | null; assinado_nome: string | null; pre_visualizacao: boolean;
    /** A BMG Services já o escreveu e o cliente pode assinar. Falta numa base sem a migração 20270170600000: lá, o contrato nasce pronto. */ preparado?: boolean;
    /** Muda com o texto: assina-se o que se leu, e não outro que entretanto o substituiu. */ versao?: string;
  } | null;
  fatura: {
    id: string; descricao: string; periodo_inicio: string; periodo_fim: string; valor: number; iva_taxa: number; total: number; vencimento: string;
    estado: "preparada" | "paga"; pagamento_avisado_em: string | null; paga_em: string | null; documento: string | null;
  } | null;
  como_pagar: string | null;
  /** O ajuste que o cliente pediu. Falta enquanto a base não tiver a migração 20270169800000: sem ela não se oferece o pedido. */
  ajuste?: { pedido: string | null; em: string | null; aceita: boolean } | null;
  /** O negócio foi dado como perdido: já não vem aí nenhuma proposta. */
  fechado?: boolean;
  /** A assinatura da BMG Services. `falta`: o cliente já assinou e nós ainda não. */
  bmg?: { em: string | null; nome: string | null; falta: boolean } | null;
  /** As propostas deste negócio a que o cliente já respondeu, da mais recente para a mais antiga. */
  anteriores?: PropostaRespondida[];
}

export interface PropostaRespondida {
  id: string; enviada_em: string; linhas: LinhaProposta[]; valor_mes: number; iva_taxa: number; periodicidade: Periodicidade; meses: number; duracao_meses: number;
  data_inicio: string; condicoes_mudaram: boolean; pedido: string | null; em: string | null;
}

export interface ConteudoContrato {
  empresa: string;
  cliente: { nome: string; nif: string | null; morada: string | null; representante?: string | null };
  titulo: string;
  linhas: LinhaProposta[];
  valor_mes: number;
  valor_periodo: number;
  iva_taxa: number;
  periodicidade: Periodicidade;
  duracao_meses: number;
  data_inicio: string;
  /** O último dia; só nos trabalhos de uma só vez. */
  data_fim?: string | null;
  condicoes: string;
  /** O que a equipa juntou ao preparar o contrato (migração 20270170600000). */
  empresa_dados?: { nome: string; nif: string; morada: string; representante: string } | null;
  edificio?: string | null;
  clausulas?: { titulo: string; texto: string }[];
}

/** O que o cliente tem de fazer agora. */
/** As condições que o cliente aceitou têm de estar no contrato: se nenhuma cláusula as disser, mostram-se à parte. */
export const semCondicoes = (c: Pick<ConteudoContrato, "clausulas" | "condicoes">): boolean => { const t = (c.condicoes ?? "").trim(); return !!t && !!c.clausulas?.length && !c.clausulas.some((x) => x.texto.includes(t)); };
export type EtapaCliente = "responder" | "fora_de_prazo" | "recusada" | "a_ajustar" | "a_preparar" | "assinar" | "falta_bmg" | "pagar" | "a_confirmar" | "servico" | "suspenso" | "terminado" | "em_revisao";
export function etapaDoPercurso(p: Percurso): EtapaCliente {
  // um contrato terminado antes do pagamento deixa a proposta «substituída», mas ninguém está a preparar outra
  if (p.contrato?.estado === "terminado") return "terminado";
  if (p.proposta.estado === "substituida") return "em_revisao";
  if (p.proposta.estado === "recusada") return "recusada";
  if (p.fechado && (p.proposta.estado === "ajuste" || p.proposta.estado === "enviada")) return "recusada";
  if (p.proposta.estado === "ajuste") return "a_ajustar";
  if (p.proposta.estado === "enviada") return p.proposta.fora_de_prazo ? "fora_de_prazo" : "responder";
  if (!p.contrato) return "terminado";
  if (p.contrato.estado === "suspenso") return "suspenso";
  if (p.contrato.estado === "por_assinar") return p.contrato.preparado === false ? "a_preparar" : "assinar";
  if (p.contrato.estado === "assinado") return p.bmg?.falta ? "falta_bmg" : p.fatura?.pagamento_avisado_em ? "a_confirmar" : "pagar";
  return "servico";
}
/** Ainda há alguma coisa a tratar com o cliente. */
export const percursoAberto = (p: Percurso): boolean => ["responder", "fora_de_prazo", "a_ajustar", "a_preparar", "assinar", "falta_bmg", "pagar", "a_confirmar"].includes(etapaDoPercurso(p));

export const PASSOS_CLIENTE = ["Proposta", "Contrato", "Pagamento", "Serviço"] as const;
/** Quantos passos já estão feitos (0 a 4). */
export function passosFeitos(e: EtapaCliente): number {
  return e === "servico" ? 4 : e === "pagar" || e === "a_confirmar" ? 2 : e === "a_preparar" || e === "assinar" || e === "falta_bmg" ? 1 : 0;
}

/** Duas casas, a meio para cima, sem o erro dos binários (1,005 dá 1,01). */
export const centimos = (n: number): number => Math.round((n + Number.EPSILON) * 100 + 1e-7) / 100;
export const comIva = (valor: number, taxa: number): number => centimos(valor * (1 + taxa / 100));
/** «1 250 €» ou «1 250,50 €». */
export const dinheiro = (n: number): string => euros(n).replace(/,00(?=\D*$)/, "");

// ---------------------------------------------------------------------------------------------------------------- o ajuste
export const TEMAS_AJUSTE = ["Preço", "Serviços", "Horários", "Data de início", "Duração", "Pagamento"] as const;
export const MAX_AJUSTE = 900;
/** «Preço, Horários: gostava de…». Um tema sozinho não chega: a BMG tem de saber o que mudar. */
export function textoDoAjuste(temas: readonly string[], texto: string): string | null {
  const t = texto.trim();
  if (t.length < 3) return null;
  return (temas.length ? `${temas.join(", ")}: ${t}` : t).slice(0, 1000);
}

const algumas = (l: readonly string[]): string => (l.length > 3 ? `${l.slice(0, 3).join(", ")} e mais ${l.length - 3}` : l.length > 1 ? `${l.slice(0, -1).join(", ")} e ${l[l.length - 1]}` : l[0] ?? "");
/** As linhas de um serviço que entraram, saíram ou mudaram de rotina. Sem linhas dos dois lados (propostas antigas) não se diz nada. */
function mudouPorDentro(antes: readonly ItemProposta[], agora: readonly ItemProposta[], rotina: (i: ItemProposta) => string): string[] {
  if (!antes.length || !agora.length) return [];
  // há salas com o mesmo nome em pisos diferentes
  const chave = (i: ItemProposta) => `${i.nome}|${i.detalhe ?? ""}`;
  const a = new Map(antes.map((i) => [chave(i), i])), b = new Map(agora.map((i) => [chave(i), i])), out: string[] = [];
  const entra = agora.filter((i) => !a.has(chave(i))).map((i) => i.nome), sai = antes.filter((i) => !b.has(chave(i))).map((i) => i.nome);
  if (entra.length) out.push(`entra ${algumas(entra)}`);
  if (sai.length) out.push(`sai ${algumas(sai)}`);
  const outra = agora.filter((i) => a.has(chave(i)) && rotina(a.get(chave(i))!) !== rotina(i));
  if (outra.length) { const r = new Set(outra.map(rotina)); out.push(r.size === 1 && [...r][0] ? `${outra.length === agora.length ? "passa a ser" : `${algumas(outra.map((i) => i.nome))} passa a ser`} ${[...r][0]!.replace(/^./, (c) => c.toLowerCase())}` : `outra rotina em ${algumas(outra.map((i) => i.nome))}`); }
  return out;
}

/** O que está diferente entre a proposta a que o cliente respondeu e a que tem agora, em frases curtas. */
export function oQueMudou(antes: PropostaRespondida, agora: Percurso["proposta"], dia: (d: string) => string, rotina: (i: ItemProposta, posto: boolean) => string = () => ""): string[] {
  const nome = (s: Servico) => SERVICOS.find((x) => x.id === s)?.nome ?? s, out: string[] = [];
  const total = (x: { valor_mes: number; meses: number; iva_taxa: number }) => comIva(Number(x.valor_mes) * x.meses, Number(x.iva_taxa));
  if (total(antes) !== total(agora) || antes.periodicidade !== agora.periodicidade) out.push(`Antes ${dinheiro(total(antes))} ${cadaQuanto(antes.periodicidade)}, agora ${dinheiro(total(agora))} ${cadaQuanto(agora.periodicidade)}`);
  const a = new Map(antes.linhas.map((l) => [l.servico, l])), b = new Map(agora.linhas.map((l) => [l.servico, l]));
  for (const [s, l] of b) {
    const x = a.get(s);
    if (!x) out.push(`Entrou ${nome(s)}`);
    else {
      if (Number(x.valor) !== Number(l.valor) && b.size > 1) out.push(`${nome(s)}: de ${dinheiro(Number(x.valor))} para ${dinheiro(Number(l.valor))}${eUnica(agora.periodicidade) ? "" : " por mês"}`);
      const dentro = mudouPorDentro(x.itens ?? [], l.itens ?? [], (i) => rotina(i, s === "concierge"));
      if (dentro.length) out.push(...dentro.map((m) => `${nome(s)}: ${m}`));
      else if ((x.descricao ?? "").trim() !== (l.descricao ?? "").trim()) out.push(`Mudou o que inclui: ${nome(s)}`);
    }
  }
  for (const s of a.keys()) if (!b.has(s)) out.push(`Saiu ${nome(s)}`);
  if (antes.data_inicio !== agora.data_inicio) out.push(`${eUnica(agora.periodicidade) && (agora.data_fim ?? agora.data_inicio) === agora.data_inicio ? "Passa para" : "Começa a"} ${dia(agora.data_inicio)}`);
  if (!eUnica(agora.periodicidade) && antes.duracao_meses !== agora.duracao_meses) out.push(`Duração: ${agora.duracao_meses} ${agora.duracao_meses === 1 ? "mês" : "meses"}`);
  if (antes.condicoes_mudaram) out.push("As condições mudaram. Leia-as outra vez");
  return out;
}

// ---------------------------------------------------------------------------------------------------------------- o orçamento
export interface PropostaAnterior { titulo?: string; trabalho?: TrabalhoUnico | null; documento?: DocumentoProposta | null; linhas: LinhaProposta[]; periodicidade: Periodicidade; data_inicio: string; iva_taxa: number; duracao_meses: number; mensagem: string | null; condicoes: string }

/** Uma renovação começa no dia a seguir ao fim do contrato que acaba (ou daqui a quinze dias, se já acabou). */
export function inicioDaRenovacao(fim: string | null, dia: string): { data_inicio: string; mensagem: string } {
  const seguinte = fim ? new Date(Date.parse(`${fim}T12:00:00Z`) + 864e5).toISOString().slice(0, 10) : null;
  return seguinte && seguinte > dia ? { data_inicio: seguinte, mensagem: "Esta proposta renova o contrato atual. O serviço continua sem parar." } : { data_inicio: diaUtilDaquiA(dia, 15), mensagem: "Esta proposta renova o contrato anterior." };
}

/** Com quanto tempo de sobra uma avença ainda se ajusta em vez de se renovar. */
const DIAS_PARA_RENOVAR = 90;
/** Mudar o que está num contrato: perto do fim é uma renovação; a meio, a avença nova entra no dia 1 do mês que vem. */
export function inicioDaMudanca(c: { data_fim: string | null; estado: string } | null, dia: string): { data_inicio: string; mensagem: string } {
  const longe = !c?.data_fim || (Date.parse(`${c.data_fim}T12:00:00Z`) - Date.parse(`${dia}T12:00:00Z`)) / 864e5 > DIAS_PARA_RENOVAR;
  if (!c || c.estado === "terminado" || !longe) return inicioDaRenovacao(c?.data_fim ?? null, dia);
  return { data_inicio: proximoMes(dia), mensagem: "Esta proposta atualiza a avença atual. O serviço continua sem parar." };
}

/** As condições de partida. São um ponto de partida em linguagem simples: a BMG Services valida-as antes de as usar com clientes. */
export const CONDICOES_BASE = [
  "1. A BMG Services presta os serviços descritos nesta proposta, nos edifícios indicados pelo cliente.",
  "2. O serviço começa na data de início. Se o primeiro pagamento só for recebido depois, começa nesse dia.",
  "3. O valor é pago no início de cada período. Ao valor acresce o IVA à taxa em vigor.",
  "4. O que não está descrito nesta proposta é orçamentado à parte e só avança com a aprovação do cliente.",
  "5. O cliente dá acesso aos espaços e aos equipamentos nos horários combinados.",
  "6. Qualquer das partes pode terminar o contrato com 60 dias de aviso por escrito.",
].join("\n");
/** As de um trabalho que se faz uma só vez. */
export const CONDICOES_UNICA = [
  "1. A BMG Services faz o trabalho descrito nesta proposta, no edifício indicado.",
  "2. O trabalho faz-se no dia combinado. Se o tempo ou outra razão o impedir, combina-se um novo dia sem custo.",
  "3. O valor é pago uma só vez, antes do início do trabalho. Ao valor acresce o IVA à taxa em vigor.",
  "4. O que não está descrito nesta proposta é orçamentado à parte e só avança com a aprovação do cliente.",
  "5. O cliente dá acesso aos espaços, à água e à eletricidade no dia combinado.",
  "6. Depois de feito e pago, este contrato termina sozinho. Não se renova.",
].join("\n");

/** «1 250,00» e «1.250,00» também são números. Um ponto só com três casas a seguir («1.250») lê-se como milhares. */
export function milhares(v: string | undefined): string {
  const t = (v ?? "").replace(/[\s€]/g, "");
  return t.includes(",") ? t.replace(/\./g, "") : /^\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, "") : t;
}

// ---------------------------------------------------------------------------------------------------------------- a chamada
export type ResultadoChamada = "quer" | "pensar" | "nao_atendeu" | "nao_quer";
export const pedeData = (r: ResultadoChamada | null): boolean => r === "pensar" || r === "nao_atendeu";

/** O dia útil daqui a `dias` dias (fins de semana e feriados nacionais passam para o dia útil a seguir). `hoje` e o resultado em AAAA-MM-DD. */
export function diaUtilDaquiA(hoje: string, dias: number): string {
  const d = new Date(`${hoje}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return diaUtil(d.toISOString().slice(0, 10));
}
const DA_SEMANA = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];
/** Os dias que se oferecem num toque. «Amanhã» só se chama assim quando é mesmo amanhã: na véspera do Natal, o primeiro é «Segunda». */
export function atalhosDeDia(hoje: string): { id: string; nome: string }[] {
  const amanha = new Date(Date.parse(`${hoje}T12:00:00Z`) + 864e5).toISOString().slice(0, 10), [a, b, c] = [1, 3, 7].map((n) => diaUtilDaquiA(hoje, n)) as [string, string, string];
  return [{ id: a, nome: a === amanha ? "Amanhã" : DA_SEMANA[new Date(`${a}T12:00:00Z`).getUTCDay()]! }, { id: b, nome: "3 dias" }, { id: c, nome: "Uma semana" }].filter((d, i, l) => l.findIndex((x) => x.id === d.id) === i);
}

/** Um número de telefone para `tel:` e WhatsApp: só algarismos e o «+». Um número português de 9 algarismos leva o 351. */
export function telefoneLimpo(v: string | null | undefined): string | null {
  const t = (v ?? "").replace(/[^\d+]/g, "").replace(/^00/, "+").replace(/(?!^)\+/g, "");
  if (/^[29]\d{8}$/.test(t)) return `+351${t}`;
  return /^\+?\d{9,15}$/.test(t) ? (t.startsWith("+") ? t : `+${t}`) : null;
}

// ---------------------------------------------------------------------------------------------------------------- a ligação do cliente
/** O código vai depois do «#»: essa parte nunca chega ao servidor nem aos registos de navegação. */
export const ligacaoDoCliente = (origem: string, codigo: string): string => `${origem}/bmg/proposta#${codigo}`;
/** O portal do cliente (todos os edifícios dele), e não só uma venda. */
export const ligacaoDoPortal = (origem: string, codigo: string): string => `${origem}/bmg/meu#${codigo}`;
export const codigoDaLigacao = (hash: string): string | null => {
  const c = hash.replace(/^#/, "").trim().toLowerCase();
  return /^[0-9a-f]{64}$/.test(c) ? c : null;
};
export function textoDoConvite(contacto: string | null, ligacao: string): string {
  const nome = (contacto ?? "").trim().split(/\s+/)[0];
  return `Olá${nome ? ` ${nome}` : ""}, aqui está a nossa proposta. Pode ver, aceitar e assinar nesta ligação:\n${ligacao}\n\nBMG Services`;
}

/** O lembrete não leva ligação: a que o cliente tem continua a servir, e criar outra apagava-a. */
export function textoDoLembrete(contacto: string | null, falta: "responder" | "assinar"): string {
  const nome = (contacto ?? "").trim().split(/\s+/)[0], ola = `Olá${nome ? ` ${nome}` : ""}, `;
  return `${ola}${falta === "responder" ? "conseguiu ver a nossa proposta? Se tiver alguma dúvida ou quiser mudar alguma coisa, diga-nos." : "só falta a sua assinatura para começarmos a preparar tudo."} Está na ligação que lhe enviámos.\n\nBMG Services`;
}

/** O erro é de a base ainda não ter as tabelas ou as funções deste percurso. */
export const faltaSqlDoPercurso = (e: unknown): boolean =>
  ["42P01", "42703", "42883", "PGRST202", "PGRST204", "PGRST205"].includes((e as { code?: string } | null)?.code ?? "");
