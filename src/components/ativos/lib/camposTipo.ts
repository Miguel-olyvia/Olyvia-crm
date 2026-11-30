/**
 * Os campos por tipo de ativo (P3b), configuráveis sem migration. Puro: os tipos (`DefCampo`, `Subtipo`, `CamposTipoLidos`), as definições que servem a um
 * ativo, a validação local (espelha `patrimonio_campos_aplicar` e `patrimonio_campo_valor_validar` da base, com os mesmos limites e formatos), o que se
 * envia (só o que mudou, `null` no que se apagou e em TODAS as chaves que deixam de servir quando muda o tipo ou o subtipo) e o texto de cada valor.
 * Os valores guardam-se numa coluna jsonb do ativo (`campos_tipo`): texto, número, `true`/`false`, a chave de uma opção ou uma data AAAA-MM-DD.
 */
import { dataPt } from "@/components/rh-exemplo/custo/formato";
import { dataReal, numeroDoCampo } from "./numeroCampo";
import { valorEhSegredo } from "./segredo";
import type { GrupoAtivo } from "./tipos";

export type TipoDado = "texto" | "numero" | "inteiro" | "data" | "sim_nao" | "lista";
export const TIPOS_DADO: readonly TipoDado[] = ["texto", "numero", "inteiro", "data", "sim_nao", "lista"];
export type FormatoCampo = "imei" | "mac" | "ipv4";
export const FORMATOS_CAMPO: readonly FormatoCampo[] = ["imei", "mac", "ipv4"];

export interface OpcaoCampo {
  chave: string;
  rotuloPt: string;
  rotuloEn: string | null;
  ativa: boolean;
}

/** Uma definição de campo de um tipo (`ativo_campo_def`). */
export interface DefCampo {
  id: string;
  grupo: GrupoAtivo;
  /** `null` só no grupo serviço (as máquinas não têm tipo). */
  tipo: string | null;
  /** `null` = todos os subtipos do tipo. */
  subtipoId: string | null;
  chave: string;
  rotuloPt: string;
  rotuloEn: string | null;
  ajudaPt: string | null;
  ajudaEn: string | null;
  tipoDado: TipoDado;
  opcoes: OpcaoCampo[] | null;
  textoMax: number | null;
  minimo: number | null;
  maximo: number | null;
  casas: number | null;
  formato: FormatoCampo | null;
  unidade: string | null;
  obrigatorio: boolean;
  ordem: number;
  ativo: boolean;
  /** Quantos ativos têm valor (só quem configura os campos recebe a contagem). */
  nAtivos: number | null;
  /** Quantos ativos têm cada opção (a chave da opção). */
  nPorOpcao: Record<string, number>;
}

export interface Subtipo {
  id: string;
  grupo: GrupoAtivo;
  tipo: string | null;
  chave: string;
  rotuloPt: string;
  rotuloEn: string | null;
  ordem: number;
  ativo: boolean;
}

/** O que a leitura das definições devolve. */
export interface CamposTipoLidos {
  subtipos: Subtipo[];
  defs: DefCampo[];
  /** As chaves fixas (colunas da ficha) de cada tipo, só de leitura: `grupo/tipo` → chaves. */
  fixos: Record<string, string[]>;
  podeConfigurar: boolean;
}

export type ValorCampo = string | number | boolean;
/** Os valores guardados no ativo (`campos_tipo`). */
export type CamposTipo = Record<string, ValorCampo>;
/** Os valores como se escrevem no formulário: texto (também números e datas), `true`/`false` nos sim/não, `null` sem valor. */
export type ValorForm = string | boolean | null;
export type ValoresForm = Record<string, ValorForm>;
export type Lingua = "pt" | "en";

export const LIMITES_CAMPO = {
  textoPorOmissao: 120, textoMax: 500, casasPorOmissao: 2, minimoPorOmissao: 0, maximoPorOmissao: 999999999, rotulo: 60, ajuda: 200, unidade: 12,
  porTipo: 60, subtiposPorTipo: 30, opcoes: 100, bytes: 8192, dataMinima: "2000-01-01", dataMaxima: "2100-01-01",
} as const;

/** Tem caracteres de controlo (a base recusa-os nos textos). */
const comControlo = (s: string): boolean => /\p{Cc}/u.test(s);

/** As definições ativas que servem a um ativo (o seu tipo, e o subtipo quando a definição o pede), por ordem. */
export function defsDoAtivo(defs: readonly DefCampo[], grupo: GrupoAtivo, tipo: string | null, subtipoId: string | null): DefCampo[] {
  return defs
    .filter((d) => d.ativo && d.grupo === grupo && d.tipo === tipo && (d.subtipoId === null || d.subtipoId === subtipoId))
    .sort((a, b) => a.ordem - b.ordem || a.chave.localeCompare(b.chave));
}

/** As definições DESATIVADAS que ainda se aplicam a um ativo (o seu tipo e subtipo): os valores guardados ficam, e só se podem apagar. */
export function defsDesativadasDoAtivo(defs: readonly DefCampo[], grupo: GrupoAtivo, tipo: string | null, subtipoId: string | null): DefCampo[] {
  return defs.filter((d) => !d.ativo && d.grupo === grupo && d.tipo === tipo && (d.subtipoId === null || d.subtipoId === subtipoId));
}

/** Os valores simples de `campos_tipo`; qualquer outra coisa é ignorada (nunca se inventa um valor). */
export function camposTipoDaResposta(bruto: unknown): CamposTipo {
  if (!bruto || typeof bruto !== "object" || Array.isArray(bruto)) return {};
  const r: CamposTipo = {};
  for (const [k, v] of Object.entries(bruto as Record<string, unknown>)) {
    if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") r[k] = v;
  }
  return r;
}

const numeroTexto = (n: number): string => String(n).replace(".", ",");

/** Os valores guardados como o formulário os mostra, só para as definições dadas. */
export function valoresDoAtivo(campos: CamposTipo, defs: readonly DefCampo[]): ValoresForm {
  const r: ValoresForm = {};
  for (const d of defs) {
    const v = campos[d.chave];
    if (v === undefined) continue;
    if (d.tipoDado === "sim_nao") r[d.chave] = typeof v === "boolean" ? v : null;
    else r[d.chave] = typeof v === "number" ? numeroTexto(v) : typeof v === "string" ? v : null;
  }
  return r;
}

const MAC = /^([0-9A-Fa-f]{2}[:-]){5}[0-9A-Fa-f]{2}$/;
const IPV4 = /^((25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])\.){3}(25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9]?[0-9])$/;

/** O texto de um valor de formulário; `null` quando não há valor (vazio, ou `null`). */
const temValor = (v: ValorForm | undefined): v is string | boolean => (typeof v === "string" ? v.trim() !== "" : typeof v === "boolean");

/** A chave de erro de UM valor escrito, ou `null` se serve. `inicial` é o valor com que o formulário abriu (uma opção desativada já guardada ainda serve). */
export function erroDoValor(d: DefCampo, v: ValorForm | undefined, inicial?: ValorForm): string | null {
  if (!temValor(v)) return null;
  switch (d.tipoDado) {
    case "texto": {
      const s = String(v).trim();
      if (s.length > (d.textoMax ?? LIMITES_CAMPO.textoPorOmissao) || comControlo(s)) return "ativos.campos.val.texto";
      if (valorEhSegredo(s)) return "ativos.campos.val.segredo";
      if (d.formato === "imei" && !/^[0-9]{15}$/.test(s)) return "ativos.campos.val.imei";
      if (d.formato === "mac" && !MAC.test(s)) return "ativos.campos.val.mac";
      if (d.formato === "ipv4" && !IPV4.test(s)) return "ativos.campos.val.ipv4";
      return null;
    }
    case "numero":
    case "inteiro": {
      const chave = d.tipoDado === "numero" ? "ativos.campos.val.numero" : "ativos.campos.val.inteiro";
      const n = numeroDoCampo(String(v));
      if (n === null || Number.isNaN(n)) return chave;
      if (n < (d.minimo ?? LIMITES_CAMPO.minimoPorOmissao) || n > (d.maximo ?? LIMITES_CAMPO.maximoPorOmissao)) return chave;
      if (d.tipoDado === "inteiro") return Number.isInteger(n) ? null : chave;
      const casas = d.casas ?? LIMITES_CAMPO.casasPorOmissao;
      return Math.abs(n * 10 ** casas - Math.round(n * 10 ** casas)) < 1e-6 ? null : chave;
    }
    case "data": {
      const s = String(v).trim();
      return dataReal(s) && s >= LIMITES_CAMPO.dataMinima && s <= LIMITES_CAMPO.dataMaxima ? null : "ativos.campos.val.data";
    }
    case "sim_nao":
      return typeof v === "boolean" ? null : "ativos.campos.val.simNao";
    case "lista": {
      const s = String(v);
      if (d.opcoes?.some((o) => o.chave === s && o.ativa)) return null;
      // A opção que o ativo já tinha e que entretanto foi desativada continua válida enquanto não se muda.
      return inicial !== undefined && inicial === s ? null : "ativos.campos.val.lista";
    }
    default:
      return null;
  }
}

interface OpcoesValidar {
  /** Exige os obrigatórios (ativo novo, ou ao gravar as características). */
  exigirObrigatorios?: boolean;
  /** Os valores com que o formulário abriu (para as opções desativadas já guardadas). */
  inicial?: ValoresForm;
}

/** Os erros por campo (chave da definição → chave do texto traduzido). Vazio = pode enviar. Só valida as definições dadas (as do tipo e subtipo do ativo). */
export function validarCamposTipo(defs: readonly DefCampo[], valores: ValoresForm, opcoes: OpcoesValidar = {}): Record<string, string> {
  const erros: Record<string, string> = {};
  for (const d of defs) {
    const v = valores[d.chave];
    const erro = erroDoValor(d, v, opcoes.inicial?.[d.chave]);
    if (erro) erros[d.chave] = erro;
    else if (opcoes.exigirObrigatorios && d.obrigatorio && !temValor(v)) erros[d.chave] = "ativos.campos.val.obrigatorio";
  }
  return erros;
}

/** O valor que segue para a base. */
function valorParaBase(d: DefCampo, v: string | boolean): ValorCampo {
  if (d.tipoDado === "sim_nao") return v as boolean;
  const s = String(v).trim();
  if (d.tipoDado === "numero" || d.tipoDado === "inteiro") return numeroDoCampo(s) as number;
  return s;
}

/**
 * O `p_campos` (ou `campos_tipo` de `p_detalhes`): só o que mudou, `null` no que se apagou e `null` em TODAS as chaves guardadas que deixam de servir
 * (porque mudou o tipo ou o subtipo, `aplicaveis` já é o conjunto novo; uma chave guardada sem definição nenhuma também se apaga). Os valores de definições
 * DESATIVADAS do mesmo âmbito (`mantidas`) ficam como estão: só se apagam por escolha (a base só deixa apagá-los). Só depois de `validarCamposTipo` vazio.
 */
export function camposTipoParaEnviar(
  inicial: CamposTipo, atual: ValoresForm, aplicaveis: readonly DefCampo[], mantidas: readonly DefCampo[] = [],
): Record<string, ValorCampo | null> {
  const r: Record<string, ValorCampo | null> = {};
  const servem = new Set([...aplicaveis, ...mantidas].map((d) => d.chave));
  for (const chave of Object.keys(inicial)) if (!servem.has(chave)) r[chave] = null;
  for (const d of aplicaveis) {
    const antes = inicial[d.chave];
    const v = atual[d.chave];
    if (!temValor(v)) {
      if (antes !== undefined) r[d.chave] = null;
      continue;
    }
    const novo = valorParaBase(d, v);
    if (antes === undefined || antes !== novo) r[d.chave] = novo;
  }
  return r;
}

/** As definições cujo valor se perde ao gravar (o ativo tem-nas e já não servem ao tipo ou subtipo novos), para o aviso «Ao gravar perdem-se». */
export function chavesQueSePerdem(inicial: CamposTipo, aplicaveis: readonly DefCampo[], todas: readonly DefCampo[], mantidas: readonly DefCampo[] = []): DefCampo[] {
  const servem = new Set([...aplicaveis, ...mantidas].map((d) => d.chave));
  return Object.keys(inicial)
    .filter((k) => !servem.has(k))
    .map((k) => todas.find((d) => d.chave === k))
    .filter((d): d is DefCampo => d !== undefined);
}

/** O rótulo de uma definição na língua (cai para o português). */
export const rotuloDoCampo = (d: Pick<DefCampo, "rotuloPt" | "rotuloEn">, lingua: Lingua): string => (lingua === "en" && d.rotuloEn ? d.rotuloEn : d.rotuloPt);
/** A ajuda de uma definição na língua (cai para o português), ou `null`. */
export const ajudaDoCampo = (d: Pick<DefCampo, "ajudaPt" | "ajudaEn">, lingua: Lingua): string | null => (lingua === "en" && d.ajudaEn ? d.ajudaEn : d.ajudaPt);
/** O rótulo de uma opção na língua (cai para o português). */
export const rotuloDaOpcao = (o: Pick<OpcaoCampo, "rotuloPt" | "rotuloEn">, lingua: Lingua): string => (lingua === "en" && o.rotuloEn ? o.rotuloEn : o.rotuloPt);

/** O texto de um valor guardado: a lista pelo rótulo, sim/não, número com vírgula e unidade, data pt; o resto tal e qual. */
export function textoDoValor(d: DefCampo, valor: ValorCampo, lingua: Lingua): string {
  if (d.tipoDado === "lista") {
    const o = d.opcoes?.find((x) => x.chave === valor);
    return o ? rotuloDaOpcao(o, lingua) : String(valor);
  }
  if (d.tipoDado === "sim_nao") return valor === true ? (lingua === "en" ? "Yes" : "Sim") : lingua === "en" ? "No" : "Não";
  if (d.tipoDado === "numero" || d.tipoDado === "inteiro") {
    const n = typeof valor === "number" ? numeroTexto(valor) : String(valor);
    return d.unidade ? `${n} ${d.unidade}` : n;
  }
  if (d.tipoDado === "data") return dataPt(String(valor));
  return String(valor);
}

/** As definições obrigatórias e ativas (do âmbito dado) sem valor. */
export function emFalta(valores: ValoresForm | CamposTipo, aplicaveis: readonly DefCampo[]): DefCampo[] {
  return aplicaveis.filter((d) => d.ativo && d.obrigatorio && !temValor(valores[d.chave] as ValorForm | undefined));
}
