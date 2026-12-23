// O levantamento por duas vias (22/12/2026, migração 20270169700000): alguém da BMG Services vai lá, ou o cliente mostra o que tem no
// portal dele. O passo «Levantamento» do Pipeline não é uma fase da base: tira-se daqui, do que falta em cada negócio.
import type { Negocio } from "@/lib/bms/tipos";
import { diaLisboa } from "../tarefas/regrasTarefas";
import { passoDaFase, type PassoVenda, type Seguinte } from "../regrasFluxo";

/** `por_fazer`: já se começou a escrever o que lá há. `enviado`: o cliente mostrou e falta a BMG Services confirmar. */
export type Etapa = "por_escolher" | "por_fazer" | "visita" | "com_cliente" | "enviado";
type Dados = Pick<Negocio, "fase" | "edificio_id" | "levantamento_via" | "visita_em" | "levantamento_pedido_em" | "levantamento_enviado_em" | "levantamento_validado_em">;

/** `falta`: ainda não há áreas ou equipamentos que cheguem. `null`: o levantamento está feito (ou ainda não é a altura dele). */
export function etapaDoLevantamento(n: Dados, falta: boolean, agora: number): Etapa | null {
  if (n.fase !== "orcamento") return null;
  if (n.levantamento_validado_em) return falta ? "por_fazer" : null;
  if (n.levantamento_via === "cliente") return n.levantamento_enviado_em ? "enviado" : "com_cliente";
  // com a visita marcada espera-se por ela, mesmo que o edifício já tenha alguma coisa registada
  if (n.levantamento_via === "visita" && n.visita_em && (falta || Date.parse(n.visita_em) > agora)) return "visita";
  return !falta ? null : n.edificio_id ? "por_fazer" : "por_escolher";
}

export const passoDoNegocio = (n: Pick<Negocio, "fase">, etapa: Etapa | null): PassoVenda | null => (etapa ? "levantamento" : passoDaFase(n.fase));

const HORA = new Intl.DateTimeFormat("pt-PT", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Lisbon" });
export const horaDaVisita = (iso: string): string => HORA.format(new Date(iso));

export function seguinteDaEtapa(e: Etapa, n: Dados, hoje: string): Seguinte {
  switch (e) {
    case "por_escolher": return { tipo: "via", rotulo: "Marcar" };
    case "por_fazer": return { tipo: "levantamento", rotulo: "Continuar" };
    case "visita": return { tipo: "visita", rotulo: diaLisboa(n.visita_em!) <= hoje ? "Começar visita" : "Ver visita" };
    case "com_cliente": return { tipo: "acesso", rotulo: "Ver como vai" };
    case "enviado": return { tipo: "validar", rotulo: "Confirmar" };
  }
}

/** Dias de calendário entre duas datas «AAAA-MM-DD». */
const dias = (de: string, ate: string): number => Math.round((Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / 864e5);
const ESPERA_DIAS = 3;

export function avisoDaEtapa(e: Etapa, n: Dados, hoje: string, dia: (d: string) => string): { texto: string; tom: "neutro" | "aviso" | "ok" | "azul"; urgente: boolean } | null {
  if (e === "por_escolher") return { texto: "Falta marcar", tom: "azul", urgente: true };
  if (e === "enviado") return { texto: "O cliente já enviou", tom: "ok", urgente: true };
  if (e === "visita") {
    const d = diaLisboa(n.visita_em!), h = horaDaVisita(n.visita_em!);
    return d < hoje ? { texto: `A visita era a ${dia(d)}`, tom: "aviso", urgente: true } : d === hoje ? { texto: `Visita hoje às ${h}`, tom: "aviso", urgente: true } : { texto: `Visita a ${dia(d)} às ${h}`, tom: "neutro", urgente: false };
  }
  if (e === "com_cliente") {
    const ha = n.levantamento_pedido_em ? dias(diaLisboa(n.levantamento_pedido_em), hoje) : 0;
    return ha >= ESPERA_DIAS ? { texto: `À espera do cliente há ${ha} dias`, tom: "aviso", urgente: true } : { texto: "O cliente está a mostrar", tom: "neutro", urgente: false };
  }
  return null;
}

/** Outra visita da mesma pessoa a menos de uma hora desta: as visitas não estão nas tarefas, e sem isto a pessoa parecia livre. */
export const visitaAoMesmoTempo = <T extends Pick<Negocio, "id" | "fase" | "levantamento_via" | "visita_em" | "visita_quem">>(negocios: readonly T[], id: string, nome: string, quando: string): T | undefined =>
  negocios.find((n) => n.id !== id && n.fase === "orcamento" && n.levantamento_via === "visita" && n.visita_quem === nome && !!n.visita_em && Math.abs(Date.parse(n.visita_em) - Date.parse(quando)) < 36e5);

/** O instante de uma hora de relógio em Lisboa («2026-12-23», «10:30»), seja qual for o fuso do aparelho. */
export function instanteEmLisboa(dia: string, hora: string): string | null {
  if (!/^\d{4}-\d\d-\d\d$/.test(dia) || !/^\d\d:\d\d$/.test(hora)) return null;
  const base = Date.parse(`${dia}T${hora}:00Z`);
  if (!Number.isFinite(base)) return null;
  for (const desvio of [0, 1]) {
    const t = new Date(base - desvio * 36e5);
    if (diaLisboa(t) === dia && horaDaVisita(t.toISOString()) === hora) return t.toISOString();
  }
  return null;
}

/** Quais das imagens do cliente seguem para o desenho, quando são mais do que cabem: todas as plantas e as outras espalhadas por igual. */
export function escolherParaDesenho<T extends { origem: string }>(imagens: readonly T[], max: number): T[] {
  if (imagens.length <= max) return [...imagens];
  const plantas = imagens.filter((i) => i.origem === "planta").slice(0, max), resto = imagens.filter((i) => i.origem !== "planta"), cabem = max - plantas.length;
  return [...plantas, ...Array.from({ length: Math.min(cabem, resto.length) }, (_, i) => resto[Math.floor((i * resto.length) / cabem)]!)];
}
