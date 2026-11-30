/**
 * A pesquisa e o filtro por estado da lista de ativos, no ecrã (a base devolve até 2000). A pesquisa ignora maiúsculas e acentos e
 * procura no nome, código, código antigo, número de série, marca, modelo, localização, modelo do catálogo, nos valores de texto dos campos por tipo (P3b) e nos
 * rótulos das opções escolhidas e, só quando o RH não está oculto, na pessoa.
 */
import { rotuloDaOpcao, type DefCampo } from "./camposTipo";
import { ESTADOS_USO, estadoDeUso, type EstadoUso } from "./estadoUso";
import type { Ativo, GrupoAtivo } from "./tipos";

export type FiltroEstado = "ativos" | "todos" | "desativados";
export const FILTROS_ESTADO: readonly FiltroEstado[] = ["ativos", "todos", "desativados"];

/** O filtro por estado de uso (P2): um dos sete estados, ou «todos» (que deixa passar também o que não tem situação, na base antiga). */
export type FiltroUso = EstadoUso | "todos";
export const FILTROS_USO: readonly FiltroUso[] = ["todos", ...ESTADOS_USO];

export const normalizarTexto = (s: string): string => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

export function passaEstado(a: Ativo, estado: FiltroEstado): boolean {
  return estado === "todos" || (estado === "ativos" ? a.estado === "ativo" : a.estado === "desativado");
}

/** Os textos dos campos por tipo de um ativo para a pesquisa: o valor dos de texto e os rótulos (pt e en) da opção escolhida nos de lista. */
function doTipoDoAtivo(d: DefCampo, a: Ativo): boolean {
  return d.grupo === a.grupo && (d.tipo === a.tipo || (d.tipo === null && a.grupo === "servico"));
}

function textosDosCampos(a: Ativo, defs: readonly DefCampo[]): string[] {
  const valores = a.camposTipo;
  if (!valores || defs.length === 0) return [];
  const r: string[] = [];
  for (const d of defs) {
    if (!doTipoDoAtivo(d, a)) continue;
    const v = valores[d.chave];
    if (v === undefined) continue;
    if (d.tipoDado === "texto") r.push(String(v));
    else if (d.tipoDado === "lista") {
      const o = d.opcoes?.find((x) => x.chave === v);
      if (o) r.push(rotuloDaOpcao(o, "pt"), rotuloDaOpcao(o, "en"));
    }
  }
  return r;
}

function palheiro(a: Ativo, rhOculto: boolean, defs: readonly DefCampo[] = []): string {
  // O código antigo não é único (só serve a pesquisa): dois ativos com o mesmo aparecem os dois. A marca e o modelo são os da ficha (P3).
  return normalizarTexto(
    [a.nome, a.codigo, a.codigoAntigo, a.numSerie, a.marca, a.modelo, a.localizacao, a.catEquipamento?.nome, rhOculto ? null : a.atribuicao?.pessoaNome, ...textosDosCampos(a, defs)].filter(Boolean).join(" "),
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

/**
 * Os filtros por característica (P3b): por cada definição de lista ou sim/não (pelo id), a opção pedida (a chave da opção, ou «sim» e «nao»). Vazio = sem filtro.
 * Um ativo sem valor nesse campo (ou de outro tipo) não passa.
 */
export type FiltroCampos = Readonly<Record<string, string>>;
export const FILTRO_CAMPOS_VAZIO: FiltroCampos = {};

/** Quantos filtros por característica estão ativos (para o contador). */
export const contarFiltrosCampos = (f: FiltroCampos): number => Object.values(f).filter((v) => v !== "").length;

/**
 * Os filtros por característica escolhidos no separador (grupo) pedido: os dos outros separadores ficam guardados mas não contam aqui (nem no contador,
 * nem no estado vazio, nem no «limpar»).
 */
export function camposDoGrupo(f: FiltroCampos, defs: readonly DefCampo[], grupo: GrupoAtivo): FiltroCampos {
  const r: Record<string, string> = {};
  for (const [id, pedido] of Object.entries(f)) {
    if (pedido !== "" && defs.some((d) => d.id === id && d.grupo === grupo)) r[id] = pedido;
  }
  return r;
}

/** O que sobra dos filtros por característica depois de limpar os de um separador (grupo): os dos outros separadores mantêm-se. */
export function semCamposDoGrupo(f: FiltroCampos, defs: readonly DefCampo[], grupo: GrupoAtivo): FiltroCampos {
  const r: Record<string, string> = {};
  for (const [id, pedido] of Object.entries(f)) {
    if (!defs.some((d) => d.id === id && d.grupo === grupo)) r[id] = pedido;
  }
  return r;
}

/** Passa os filtros por característica? (chave + grupo + tipo: a mesma chave pode existir em tipos diferentes.) */
export function passaCampos(a: Ativo, f: FiltroCampos, defs: readonly DefCampo[]): boolean {
  for (const [id, pedido] of Object.entries(f)) {
    if (pedido === "") continue;
    const d = defs.find((x) => x.id === id);
    // Um filtro escolhido noutro separador (grupo) não diz respeito a este ativo: nunca esvazia a lista dos outros separadores.
    if (!d || d.grupo !== a.grupo) continue;
    const v = doTipoDoAtivo(d, a) ? a.camposTipo?.[d.chave] : undefined;
    if (v === undefined) return false;
    if (d.tipoDado === "sim_nao" ? v !== (pedido === "sim") : v !== pedido) return false;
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
  campos: FiltroCampos = FILTRO_CAMPOS_VAZIO, defs: readonly DefCampo[] = [],
): Ativo[] {
  const procura = normalizarTexto(texto);
  return doEstado(lista, estado).filter((a) => passaUso(a, uso) && passaFicha(a, ficha) && passaCampos(a, campos, defs) && (procura === "" || palheiro(a, rhOculto, defs).includes(procura)));
}
