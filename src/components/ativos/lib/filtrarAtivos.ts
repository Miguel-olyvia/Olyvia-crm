/**
 * A pesquisa e o filtro por estado da lista de ativos, no ecrã (a base devolve até 2000). A pesquisa ignora maiúsculas e acentos e
 * procura no nome, código, código antigo, número de série, marca, modelo, localização, modelo do catálogo e, só quando o RH não está oculto, na pessoa.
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
  // O código antigo não é único (só serve a pesquisa): dois ativos com o mesmo aparecem os dois. A marca e o modelo são os da ficha (P3).
  return normalizarTexto(
    [a.nome, a.codigo, a.codigoAntigo, a.numSerie, a.marca, a.modelo, a.localizacao, a.catEquipamento?.nome, rhOculto ? null : a.atribuicao?.pessoaNome].filter(Boolean).join(" "),
  );
}

/**
 * Os filtros da ficha (P3): marca, modelo (sem diferença de maiúsculas), fornecedor (por id) e garantia a terminar (de hoje até daqui a N dias, só
 * ativos em vigor). Vazio = sem filtro. `hoje` é AAAA-MM-DD.
 */
export interface FiltroFicha {
  marca: string;
  modelo: string;
  fornecedorId: string;
  garantiaDias: number | null;
  hoje: string;
}

export const FILTRO_FICHA_VAZIO: FiltroFicha = { marca: "", modelo: "", fornecedorId: "", garantiaDias: null, hoje: "" };

/** Soma dias a uma data AAAA-MM-DD. */
function maisDias(d: string, dias: number): string {
  const [a, m, dia] = d.split("-").map(Number);
  const r = new Date(Date.UTC(a, m - 1, dia + dias));
  return `${String(r.getUTCFullYear()).padStart(4, "0")}-${String(r.getUTCMonth() + 1).padStart(2, "0")}-${String(r.getUTCDate()).padStart(2, "0")}`;
}

/** Passa os filtros da ficha? Um ativo sem o campo pedido não passa; sem filtro passa tudo. */
export function passaFicha(a: Ativo, f: FiltroFicha): boolean {
  if (f.marca !== "" && normalizarTexto(a.marca ?? "") !== normalizarTexto(f.marca)) return false;
  if (f.modelo !== "" && normalizarTexto(a.modelo ?? "") !== normalizarTexto(f.modelo)) return false;
  if (f.fornecedorId !== "" && a.fornecedorId !== f.fornecedorId) return false;
  if (f.garantiaDias !== null) {
    if (a.estado !== "ativo" || !a.garantiaAte || f.hoje === "") return false;
    if (a.garantiaAte < f.hoje || a.garantiaAte > maisDias(f.hoje, f.garantiaDias)) return false;
  }
  return true;
}

/** Os valores distintos de um campo de texto da ficha (sem repetir por maiúsculas, o primeiro que aparece), por ordem alfabética. */
function distintos(lista: readonly Ativo[], campo: (a: Ativo) => string | null | undefined): string[] {
  const vistos = new Map<string, string>();
  for (const a of lista) {
    const v = campo(a)?.trim();
    if (v && !vistos.has(normalizarTexto(v))) vistos.set(normalizarTexto(v), v);
  }
  return [...vistos.values()].sort((x, y) => x.localeCompare(y, "pt"));
}

/** As marcas e os modelos usados na lista, para os filtros. */
export const marcasDaLista = (lista: readonly Ativo[]): string[] => distintos(lista, (a) => a.marca);
export const modelosDaLista = (lista: readonly Ativo[]): string[] => distintos(lista, (a) => a.modelo);

/** Passa o filtro de uso? «Todos» passa tudo; um estado só deixa passar os que o têm (sem situação nunca passa). */
export const passaUso = (a: Ativo, uso: FiltroUso): boolean => uso === "todos" || estadoDeUso(a) === uso;

/** Os ativos do estado de uso pedido. */
export const doUso = (lista: readonly Ativo[], uso: FiltroUso): Ativo[] => lista.filter((a) => passaUso(a, uso));

/** Os ativos do estado pedido (sem pesquisa): serve os contadores e o «N de M». */
export const doEstado = (lista: readonly Ativo[], estado: FiltroEstado): Ativo[] => lista.filter((a) => passaEstado(a, estado));

/** Os ativos do estado pedido (e do estado de uso, se vier) que contêm o texto (vazio = todos). */
export function filtrarAtivos(
  lista: readonly Ativo[], estado: FiltroEstado, texto: string, rhOculto: boolean, uso: FiltroUso = "todos", ficha: FiltroFicha = FILTRO_FICHA_VAZIO,
): Ativo[] {
  const procura = normalizarTexto(texto);
  return doEstado(lista, estado).filter((a) => passaUso(a, uso) && passaFicha(a, ficha) && (procura === "" || palheiro(a, rhOculto).includes(procura)));
}
