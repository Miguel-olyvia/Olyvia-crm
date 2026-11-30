/**
 * A pesquisa e o filtro por estado da lista de ativos, no ecrã (a base devolve até 2000). A pesquisa ignora maiúsculas e acentos e
 * procura no nome, código, número de série, localização, modelo do catálogo e, só quando o RH não está oculto, na pessoa.
 */
import { ESTADOS_USO, estadoDeUso, type EstadoUso } from "./estadoUso";
import type { Ativo } from "./tipos";

export type FiltroEstado = "ativos" | "todos" | "desativados";
export const FILTROS_ESTADO: readonly FiltroEstado[] = ["ativos", "todos", "desativados"];

/** O filtro por estado de uso (P2): um dos sete estados, ou «todos» (que deixa passar também o que não tem situação, na base antiga). */
export type FiltroUso = EstadoUso | "todos";
export const FILTROS_USO: readonly FiltroUso[] = ["todos", ...ESTADOS_USO];

export const normalizarTexto = (s: string): string => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

export function passaEstado(a: Ativo, estado: FiltroEstado): boolean {
  return estado === "todos" || (estado === "ativos" ? a.estado === "ativo" : a.estado === "desativado");
}

function palheiro(a: Ativo, rhOculto: boolean): string {
  return normalizarTexto([a.nome, a.codigo, a.numSerie, a.localizacao, a.catEquipamento?.nome, rhOculto ? null : a.atribuicao?.pessoaNome].filter(Boolean).join(" "));
}

/** Passa o filtro de uso? «Todos» passa tudo; um estado só deixa passar os que o têm (sem situação nunca passa). */
export const passaUso = (a: Ativo, uso: FiltroUso): boolean => uso === "todos" || estadoDeUso(a) === uso;

/** Os ativos do estado de uso pedido. */
export const doUso = (lista: readonly Ativo[], uso: FiltroUso): Ativo[] => lista.filter((a) => passaUso(a, uso));

/** Os ativos do estado pedido (sem pesquisa): serve os contadores e o «N de M». */
export const doEstado = (lista: readonly Ativo[], estado: FiltroEstado): Ativo[] => lista.filter((a) => passaEstado(a, estado));

/** Os ativos do estado pedido (e do estado de uso, se vier) que contêm o texto (vazio = todos). */
export function filtrarAtivos(lista: readonly Ativo[], estado: FiltroEstado, texto: string, rhOculto: boolean, uso: FiltroUso = "todos"): Ativo[] {
  const procura = normalizarTexto(texto);
  return doEstado(lista, estado).filter((a) => passaUso(a, uso) && (procura === "" || palheiro(a, rhOculto).includes(procura)));
}
