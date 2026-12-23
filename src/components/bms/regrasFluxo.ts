// O fluxo simples da BMG (22/12/2026), sem React nem base de dados: Pipeline › Cliente › Edifícios › Ativos.
// As oito fases da base ficam como estão (bmg_beta_negocios.fase); o ecrã mostra seis passos e, em cada negócio, só o seguinte:
// ligar › levantamento › orçamento › o cliente responde › assina e paga › em serviço.
import type { FaseNegocio, Negocio } from "@/lib/bms/tipos";
import { NOME_MOTIVO, horaDeVoltar } from "./percurso/regrasHistorico";
import { diaUtilDaquiA } from "./percurso/regrasPercurso";
import { diaLisboa } from "./tarefas/regrasTarefas";

export type PassoVenda = "ligar" | "levantamento" | "orcamento" | "proposta" | "contrato" | "servico";

export const PASSOS_VENDA: readonly { id: PassoVenda; nome: string; dica: string; fases: readonly FaseNegocio[]; entrada: FaseNegocio }[] = [
  { id: "ligar", nome: "Ligar", dica: "Novas e a retomar", fases: ["lead", "qualificacao"], entrada: "lead" },
  // sem fase própria na base: é um negócio em orçamento a que ainda falta o levantamento (percurso/regrasVias.ts)
  { id: "levantamento", nome: "Levantamento", dica: "Ver o que lá há", fases: [], entrada: "orcamento" },
  { id: "orcamento", nome: "Orçamento", dica: "Já se sabe o que há", fases: ["orcamento"], entrada: "orcamento" },
  { id: "proposta", nome: "Proposta", dica: "O cliente está a ver", fases: ["proposta"], entrada: "proposta" },
  { id: "contrato", nome: "Contrato", dica: "Assinar e pagar", fases: ["contrato", "levantamento"], entrada: "contrato" },
  { id: "servico", nome: "Em serviço", dica: "A trabalhar todos os dias", fases: ["em_servico"], entrada: "em_servico" },
];

/** Os passos que se escolhem à mão: o levantamento acaba quando há dados, não quando alguém o diz. */
export const PASSOS_A_MAO = PASSOS_VENDA.filter((p) => p.fases.length > 0);

/** O passo de uma fase; `null` num negócio perdido. */
export const passoDaFase = (f: FaseNegocio): PassoVenda | null => PASSOS_VENDA.find((p) => p.fases.includes(f))?.id ?? null;

/** Mudar de passo sem perder a fase exata: se já lá está, fica como está. */
export function faseAoMudarPara(passo: PassoVenda, atual: FaseNegocio): FaseNegocio {
  const p = PASSOS_VENDA.find((x) => x.id === passo)!;
  return p.fases.includes(atual) ? atual : p.entrada;
}

export type TipoSeguinte = "ligar" | "via" | "visita" | "acesso" | "validar" | "levantamento" | "orcamento" | "partilhar" | "lembrar" | "preparar" | "acompanhar" | "assinar" | "pagamento" | "cliente";
export interface Seguinte { tipo: TipoSeguinte; rotulo: string }
/** O que se sabe da proposta deste negócio (usePercursoBms); sem proposta, `undefined`. */
export interface SituacaoResumo { proposta: "enviada" | "ajuste" | "aceite" | "recusada"; validade: string; motivoRecusa: string | null; /** O que o cliente pediu para mudar. */ pedidoAjuste?: string | null; contrato: string | null; /** O contrato ainda não está escrito: o cliente aceitou e espera por ele. */ porPreparar?: boolean; fatura: { estado: string; vencimento: string; avisadoEm: string | null } | null; /** Desde quando se espera pelo cliente: o envio, ou o dia em que aceitou. */ desde?: string | null; /** `false`: o cliente ainda não tem por onde abrir a proposta. */ comLigacao?: boolean }

const DIAS_LEMBRAR = 3;
/** O cliente tem a proposta (ou o contrato) na mão e ainda não respondeu. */
const comOCliente = (n: Pick<Negocio, "fase">, s: SituacaoResumo | undefined): "responder" | "assinar" | null =>
  n.fase === "proposta" && s?.proposta === "enviada" ? "responder" : (n.fase === "contrato" || n.fase === "levantamento") && s?.contrato === "por_assinar" && !s.porPreparar ? "assinar" : null;

/** O dia em que se deve dizer alguma coisa a um cliente que não responde: três dias depois, ou o que ficou marcado no último lembrete. */
export function diaDeLembrar(n: Pick<Negocio, "fase" | "proximo_contacto">, s: SituacaoResumo | undefined): string | null {
  if (!comOCliente(n, s) || !s?.desde || s.comLigacao === false) return null;
  const primeiro = diaUtilDaquiA(diaLisboa(s.desde), DIAS_LEMBRAR);
  return n.proximo_contacto && n.proximo_contacto > primeiro ? n.proximo_contacto : primeiro;
}
const porLembrar = (n: Pick<Negocio, "fase" | "proximo_contacto">, s: SituacaoResumo | undefined, hoje: string): boolean => { const d = diaDeLembrar(n, s); return !!d && d <= hoje; };
/** «há 5 dias», em dias de calendário. */
export const haDias = (desde: string, hoje: string): string => { const n = Math.round((Date.parse(`${hoje}T12:00:00Z`) - Date.parse(`${diaLisboa(desde)}T12:00:00Z`)) / 864e5); return n <= 0 ? "desde hoje" : n === 1 ? "há 1 dia" : `há ${n} dias`; };

/** O único passo seguinte de um negócio. `falta`: ainda não há levantamento que chegue, e sem ele não se orça. */
export function seguinteDoNegocio(n: Pick<Negocio, "fase" | "cliente_id" | "proximo_contacto" | "perdido_motivo">, s: SituacaoResumo | undefined, hoje: string, falta = false): Seguinte | null {
  if (falta && (n.fase === "orcamento" || (n.fase === "proposta" && (s?.proposta !== "enviada" || s.validade < hoje)))) return { tipo: "levantamento", rotulo: "Levantamento" };
  switch (n.fase) {
    case "lead":
    case "qualificacao":
      return { tipo: "ligar", rotulo: "Ligar" };
    // perdeu-se, mas ficou marcado voltar a falar
    case "perdido":
      return horaDeVoltar(n, hoje) ? { tipo: "ligar", rotulo: "Voltar a falar" } : null;
    case "orcamento":
      return { tipo: "orcamento", rotulo: s?.proposta === "ajuste" ? "Ajustar proposta" : s ? "Novo orçamento" : "Fazer orçamento" };
    case "proposta":
      if (s?.proposta !== "enviada") return { tipo: "orcamento", rotulo: "Fazer orçamento" };
      return s.validade < hoje ? { tipo: "orcamento", rotulo: "Renovar proposta" } : porLembrar(n, s, hoje) ? { tipo: "lembrar", rotulo: "Lembrar" } : { tipo: "partilhar", rotulo: "Enviar ao cliente" };
    case "contrato":
    case "levantamento":
      if (s?.contrato === "por_assinar" && s.porPreparar) return { tipo: "preparar", rotulo: "Preparar contrato" };
      if (s?.contrato === "por_assinar") return porLembrar(n, s, hoje) ? { tipo: "lembrar", rotulo: "Lembrar" } : { tipo: "partilhar", rotulo: "Pedir assinatura" };
      // assinado pelo cliente e ainda sem nada a pagar: falta a assinatura da BMG Services
      if (s?.contrato === "assinado" && !s.fatura) return { tipo: "assinar", rotulo: "Assinar" };
      if (s?.contrato === "assinado" && s.fatura) return { tipo: "pagamento", rotulo: s.fatura.avisadoEm ? "Confirmar" : "Já recebemos" };
      // passou para aqui à mão: o contrato nasce de uma proposta aceite, e é por aí que se começa
      return { tipo: falta ? "levantamento" : "orcamento", rotulo: falta ? "Levantamento" : s ? "Novo orçamento" : "Fazer orçamento" };
    case "em_servico":
      return n.cliente_id ? { tipo: "acompanhar", rotulo: "Ver o que corre" } : { tipo: "cliente", rotulo: "Criar o cliente" };
    default:
      return null;
  }
}

/** O cliente já fez a parte dele e está à nossa espera: pediu um ajuste, assinou ou diz que pagou. */
export function clienteEspera(n: Pick<Negocio, "fase">, s: SituacaoResumo | undefined): boolean {
  if (!s) return false;
  return (n.fase === "orcamento" && s.proposta === "ajuste") || (n.fase === "contrato" && s.contrato === "por_assinar" && !!s.porPreparar) || (n.fase === "contrato" && s.contrato === "assinado" && (!s.fatura || !!s.fatura.avisadoEm));
}

/** Uma linha curta no cartão com o que se passa agora. `urgente` pede ação hoje. */
export function avisoDoNegocio(n: Pick<Negocio, "fase" | "chamadas" | "ultima_chamada" | "proximo_contacto" | "origem" | "perdido_motivo" | "renova_contrato_id">, s: SituacaoResumo | undefined, hoje: string, dia: (d: string) => string): { texto: string; tom: "neutro" | "aviso" | "ok" | "azul"; urgente: boolean } | null {
  if (n.fase === "lead" || n.fase === "qualificacao") {
    if (n.proximo_contacto) {
      return n.proximo_contacto <= hoje ? { texto: n.proximo_contacto < hoje ? `Era para ligar a ${dia(n.proximo_contacto)}` : "Ligar hoje", tom: "aviso", urgente: true } : { texto: `Ligar a ${dia(n.proximo_contacto)}`, tom: "neutro", urgente: false };
    }
    if (!n.chamadas) return { texto: "Nova", tom: "azul", urgente: true };
    return n.ultima_chamada === "nao_atendeu" ? { texto: "Não atendeu", tom: "neutro", urgente: true } : null;
  }
  if (n.fase === "perdido") {
    if (horaDeVoltar(n, hoje)) return { texto: `Combinado voltar a falar a ${dia(n.proximo_contacto!)}`, tom: "azul", urgente: true };
    return n.perdido_motivo ? { texto: [NOME_MOTIVO[n.perdido_motivo], n.proximo_contacto ? `voltar a falar a ${dia(n.proximo_contacto)}` : null].filter(Boolean).join(", "), tom: "neutro", urgente: false } : null;
  }
  if (n.fase === "orcamento" && n.renova_contrato_id && !s) return { texto: "Renovação da avença", tom: "azul", urgente: true };
  if (n.fase === "orcamento" && n.origem === "edificio" && !s) return { texto: "Equipamentos novos", tom: "azul", urgente: true };
  if (!s) return null;
  if (n.fase === "orcamento" && s.proposta === "recusada") return { texto: s.motivoRecusa ? `Não aceitou: ${s.motivoRecusa}` : "Não aceitou a anterior", tom: "aviso", urgente: true };
  if (n.fase === "orcamento" && s.proposta === "ajuste") return { texto: s.pedidoAjuste ? `Pediu um ajuste: ${s.pedidoAjuste}` : "Pediu um ajuste", tom: "azul", urgente: true };
  const espera = comOCliente(n, s);
  if (espera && s.comLigacao === false && !(espera === "responder" && s.validade < hoje)) return { texto: "O cliente ainda não tem a ligação", tom: "aviso", urgente: true };
  if (n.fase === "proposta" && s.proposta === "enviada") return s.validade < hoje ? { texto: "Passou do prazo", tom: "aviso", urgente: true } : porLembrar(n, s, hoje) ? { texto: `Sem resposta ${haDias(s.desde!, hoje)}`, tom: "aviso", urgente: true } : { texto: `Responde até ${dia(s.validade)}`, tom: "neutro", urgente: false };
  if (n.fase === "contrato" || n.fase === "levantamento") {
    if (s.contrato === "por_assinar" && s.porPreparar) return { texto: "Aceitou a proposta. Prepara o contrato", tom: "ok", urgente: true };
    if (s.contrato === "por_assinar") return porLembrar(n, s, hoje) ? { texto: `Aceitou ${haDias(s.desde!, hoje)}. Falta assinar`, tom: "aviso", urgente: true } : { texto: "Aceitou. Falta assinar", tom: "azul", urgente: false };
    if (s.contrato === "assinado" && !s.fatura) return { texto: "O cliente assinou. Falta a nossa assinatura", tom: "ok", urgente: true };
    if (s.contrato === "assinado" && s.fatura) return s.fatura.avisadoEm ? { texto: "Diz que já pagou", tom: "ok", urgente: true } : { texto: s.fatura.vencimento < hoje ? `Pagamento em atraso desde ${dia(s.fatura.vencimento)}` : "Assinou. Falta pagar", tom: s.fatura.vencimento < hoje ? "aviso" : "azul", urgente: s.fatura.vencimento < hoje };
  }
  return null;
}

/** Em cada passo, primeiro o que pede ação e, nas chamadas, a data mais antiga. A ordem de entrada desempata. */
export function ordenarPorUrgencia<T extends Pick<Negocio, "proximo_contacto">>(itens: readonly T[], urgente: (n: T) => boolean): T[] {
  return itens.map((n, i) => ({ n, i, u: urgente(n) ? 0 : 1 })).sort((a, b) => a.u - b.u || (a.n.proximo_contacto ?? "").localeCompare(b.n.proximo_contacto ?? "") || a.i - b.i).map((x) => x.n);
}

/** O cliente que já existe com o mesmo nome do negócio (sem olhar a maiúsculas nem a acentos), para não o criar duas vezes. */
export function clienteComONome<T extends { nome: string }>(nome: string, clientes: readonly T[]): T | null {
  const limpo = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
  const alvo = limpo(nome);
  return alvo ? clientes.find((c) => limpo(c.nome) === alvo) ?? null : null;
}

export type IdArranque = "edificio" | "ativos" | "contrato" | "rotinas" | "servico";
export interface PassoArranque {
  id: IdArranque;
  nome: string;
  feito: boolean;
}
export interface EstadoCliente {
  edificios: number;
  /** Edifícios ainda sem nenhum ativo. */
  semAtivos: number;
  contratosAtivos: number;
  /** A avença está ativa mas ainda não há nenhum trabalho marcado. */
  semRotinas?: boolean;
  /** Há um negócio deste cliente ainda no arranque. */
  porArrancar: boolean;
}

/** O que falta para o cliente estar em serviço, pela ordem natural. */
export function arranqueDoCliente(e: EstadoCliente): { passos: PassoArranque[]; seguinte: IdArranque | null } {
  const passos: PassoArranque[] = [
    { id: "edificio", nome: "Edifício", feito: e.edificios > 0 },
    { id: "ativos", nome: "Ativos", feito: e.edificios > 0 && e.semAtivos === 0 },
    { id: "contrato", nome: "Avença", feito: e.contratosAtivos > 0 },
    { id: "rotinas", nome: "Plano", feito: e.contratosAtivos > 0 && !e.semRotinas },
    { id: "servico", nome: "Em serviço", feito: !e.porArrancar && !e.semRotinas && e.edificios > 0 && e.semAtivos === 0 && e.contratosAtivos > 0 },
  ];
  return { passos, seguinte: passos.find((p) => !p.feito)?.id ?? null };
}

/** Os ativos agrupados por piso, do mais baixo para o mais alto; os que não têm piso ficam no fim. */
export function porPiso<T extends { piso: string | null }>(ativos: readonly T[]): { piso: string; nome: string; ativos: T[] }[] {
  const grupos = new Map<string, T[]>();
  for (const a of ativos) {
    const p = (a.piso ?? "").trim().toUpperCase();
    grupos.set(p, [...(grupos.get(p) ?? []), a]);
  }
  const altura = (p: string) => (p === "" ? Infinity : /^(RC|R\/C|0)$/.test(p) ? 0 : /^-?\d+$/.test(p) ? Number(p) : 900);
  return [...grupos].map(([piso, lista]) => ({ piso, nome: piso === "" ? "Sem piso" : /^-?\d+$/.test(piso) && piso !== "0" ? `Piso ${piso}` : /^(RC|R\/C|0)$/.test(piso) ? "Rés do chão" : `${piso.charAt(0)}${piso.slice(1).toLowerCase()}`, ativos: lista }))
    .sort((a, b) => altura(a.piso) - altura(b.piso) || a.piso.localeCompare(b.piso, "pt"));
}
