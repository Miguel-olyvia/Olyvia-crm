/**
 * O formulário de uma definição de campo (P3b), puro: o estado do diálogo, a validação local (espelha as CHECK e `patrimonio_campo_def_validar` da base: nome, identificador,
 * segredo, limites, unidade, opções) e o `p_dados` que segue para `rpc_ativo_campo_def_gravar` (ao criar vai tudo; ao editar só o que mudou).
 */
import { numeroDoCampo } from "./numeroCampo";
import { chaveDoRotulo } from "./camposTipoLeitura";
import { textoEhSegredo } from "./segredo";
import { LIMITES_CAMPO, type DefCampo, type FormatoCampo, type TipoDado } from "./camposTipo";
import type { GrupoAtivo } from "./tipos";

export interface OpcaoForm {
  /** `null` numa opção nova: a chave gera-se do nome ao gravar. */
  chave: string | null;
  rotuloPt: string;
  rotuloEn: string;
  ativa: boolean;
}

export interface FormularioDef {
  rotuloPt: string;
  rotuloEn: string;
  chave: string;
  /** A chave já foi mexida à mão (deixa de se gerar do nome). */
  chaveTocada: boolean;
  tipoDado: TipoDado;
  subtipoId: string;
  unidade: string;
  minimo: string;
  maximo: string;
  casas: string;
  textoMax: string;
  formato: FormatoCampo | "";
  opcoes: OpcaoForm[];
  obrigatorio: boolean;
  ajudaPt: string;
  ajudaEn: string;
}

export type ErrosDef = Partial<Record<"rotuloPt" | "rotuloEn" | "chave" | "unidade" | "minimo" | "maximo" | "casas" | "textoMax" | "opcoes" | "ajudaPt" | "ajudaEn", string>>;

const REGEX_CHAVE = /^[a-z][a-z0-9_]{1,39}$/;
const REGEX_CHAVE_OPCAO = /^[a-z0-9][a-z0-9_]{0,39}$/;
// Espelho da CHECK da unidade: sem moedas (€, $, eur, euros, usd) nem percentagens.
const UNIDADE_PROIBIDA = /[€$%]|\beur|\busd\b/i;

export function formularioDaDef(d: DefCampo | null): FormularioDef {
  if (!d) {
    return {
      rotuloPt: "", rotuloEn: "", chave: "", chaveTocada: false, tipoDado: "texto", subtipoId: "", unidade: "", minimo: "", maximo: "", casas: "", textoMax: "", formato: "",
      opcoes: [], obrigatorio: false, ajudaPt: "", ajudaEn: "",
    };
  }
  const n = (v: number | null): string => (v === null ? "" : String(v).replace(".", ","));
  return {
    rotuloPt: d.rotuloPt, rotuloEn: d.rotuloEn ?? "", chave: d.chave, chaveTocada: true, tipoDado: d.tipoDado, subtipoId: d.subtipoId ?? "", unidade: d.unidade ?? "",
    minimo: n(d.minimo), maximo: n(d.maximo), casas: n(d.casas), textoMax: n(d.textoMax), formato: d.formato ?? "",
    opcoes: (d.opcoes ?? []).map((o) => ({ chave: o.chave, rotuloPt: o.rotuloPt, rotuloEn: o.rotuloEn ?? "", ativa: o.ativa })),
    obrigatorio: d.obrigatorio, ajudaPt: d.ajudaPt ?? "", ajudaEn: d.ajudaEn ?? "",
  };
}

const aparado = (s: string): string | null => (s.trim() === "" ? null : s.trim());
const numero = (s: string): number | null => {
  const n = numeroDoCampo(s);
  return n === null || Number.isNaN(n) ? null : n;
};

/** Os erros do formulário por campo (chave do texto traduzido). Vazio = pode gravar. */
export function validarFormularioDef(f: FormularioDef): ErrosDef {
  const e: ErrosDef = {};
  const rotulo = f.rotuloPt.trim();
  if (rotulo === "" || rotulo.length > LIMITES_CAMPO.rotulo) e.rotuloPt = "ativos.campos.def.rotuloObrigatorio";
  if (f.rotuloEn.trim().length > LIMITES_CAMPO.rotulo) e.rotuloEn = "ativos.campos.def.rotuloObrigatorio";
  if (!REGEX_CHAVE.test(f.chave)) e.chave = "ativos.campos.def.chaveAjuda";
  if (textoEhSegredo(f.chave) && !e.chave) e.chave = "ativos.campos.def.segredo";
  if (textoEhSegredo(f.rotuloPt) && !e.rotuloPt) e.rotuloPt = "ativos.campos.def.segredo";
  if (textoEhSegredo(f.rotuloEn) && !e.rotuloEn) e.rotuloEn = "ativos.campos.def.segredo";
  if (textoEhSegredo(f.ajudaPt)) e.ajudaPt = "ativos.campos.def.segredo";
  if (textoEhSegredo(f.ajudaEn)) e.ajudaEn = "ativos.campos.def.segredo";
  if (f.ajudaPt.trim().length > LIMITES_CAMPO.ajuda) e.ajudaPt = "ativos.campos.def.rotuloObrigatorio";
  if (f.ajudaEn.trim().length > LIMITES_CAMPO.ajuda) e.ajudaEn = "ativos.campos.def.rotuloObrigatorio";
  const eNumerico = f.tipoDado === "numero" || f.tipoDado === "inteiro";
  if (eNumerico) {
    const unidade = f.unidade.trim();
    if (unidade.length > LIMITES_CAMPO.unidade || UNIDADE_PROIBIDA.test(unidade)) e.unidade = "ativos.campos.def.unidadeAjuda";
    const min = numero(f.minimo);
    const max = numero(f.maximo);
    if (f.minimo.trim() !== "" && min === null) e.minimo = "ativos.campos.val.numero";
    if (f.maximo.trim() !== "" && max === null) e.maximo = "ativos.campos.val.numero";
    if (f.tipoDado === "inteiro") {
      if (min !== null && !Number.isInteger(min)) e.minimo = "ativos.campos.val.inteiro";
      if (max !== null && !Number.isInteger(max)) e.maximo = "ativos.campos.val.inteiro";
    }
    if (!e.minimo && !e.maximo && min !== null && max !== null && min > max) e.maximo = "ativos.campos.def.limites";
  }
  if (f.tipoDado === "numero" && f.casas.trim() !== "") {
    const c = numero(f.casas);
    if (c === null || !Number.isInteger(c) || c < 0 || c > 4) e.casas = "ativos.campos.val.inteiro";
  }
  if (f.tipoDado === "texto" && f.textoMax.trim() !== "") {
    const m = numero(f.textoMax);
    if (m === null || !Number.isInteger(m) || m < 1 || m > LIMITES_CAMPO.textoMax) e.textoMax = "ativos.campos.val.inteiro";
  }
  if (f.tipoDado === "lista") {
    const nomes = f.opcoes.map((o) => o.rotuloPt.trim().toLowerCase());
    if (f.opcoes.length === 0 || nomes.some((n) => n === "") || f.opcoes.length > LIMITES_CAMPO.opcoes) e.opcoes = "ativos.campos.def.opcoesFalta";
    else if (new Set(nomes).size !== nomes.length) e.opcoes = "ativos.campos.def.opcoesRepetida";
    else if (f.opcoes.some((o) => textoEhSegredo(o.rotuloPt) || textoEhSegredo(o.rotuloEn))) e.opcoes = "ativos.campos.def.segredo";
  }
  return e;
}

/** As chaves das opções: as que já tinham mantêm-se; as novas geram-se do nome (sem repetir). */
export function opcoesParaEnviar(opcoes: readonly OpcaoForm[]): { chave: string; rotulo_pt: string; rotulo_en: string | null; ativa: boolean }[] {
  const usadas = new Set(opcoes.flatMap((o) => (o.chave ? [o.chave] : [])));
  return opcoes.map((o, i) => {
    let chave = o.chave;
    if (!chave) {
      const base = (chaveDoRotulo(o.rotuloPt) || `opcao_${i + 1}`).replace(/^_+/, "").slice(0, 36);
      chave = REGEX_CHAVE_OPCAO.test(base) ? base : `opcao_${i + 1}`;
      let n = 2;
      while (usadas.has(chave)) {
        chave = `${base}_${n}`;
        n += 1;
      }
      usadas.add(chave);
    }
    return { chave, rotulo_pt: o.rotuloPt.trim(), rotulo_en: aparado(o.rotuloEn), ativa: o.ativa };
  });
}

/** Todos os dados de uma definição, no formato de `p_dados` (os que não servem ao tipo de dado vão a `null`). */
export function dadosDoFormulario(f: FormularioDef, grupo: GrupoAtivo, tipo: string | null): Record<string, unknown> {
  const eNumerico = f.tipoDado === "numero" || f.tipoDado === "inteiro";
  return {
    grupo, tipo, subtipo_id: f.subtipoId === "" ? null : f.subtipoId, chave: f.chave, rotulo_pt: f.rotuloPt.trim(), rotulo_en: aparado(f.rotuloEn),
    ajuda_pt: aparado(f.ajudaPt), ajuda_en: aparado(f.ajudaEn), tipo_dado: f.tipoDado,
    opcoes: f.tipoDado === "lista" ? opcoesParaEnviar(f.opcoes) : null,
    texto_max: f.tipoDado === "texto" ? numero(f.textoMax) : null,
    minimo: eNumerico ? numero(f.minimo) : null, maximo: eNumerico ? numero(f.maximo) : null,
    casas: f.tipoDado === "numero" ? numero(f.casas) : null,
    formato: f.tipoDado === "texto" && f.formato !== "" ? f.formato : null,
    unidade: eNumerico ? aparado(f.unidade) : null,
    obrigatorio: f.obrigatorio,
  };
}

/** O `p_dados` de uma edição: só as chaves que mudaram em relação à definição com que o diálogo abriu. */
export function dadosDaEdicao(f: FormularioDef, def: DefCampo): Record<string, unknown> {
  const novo = dadosDoFormulario(f, def.grupo, def.tipo);
  const antigo = dadosDoFormulario(formularioDaDef(def), def.grupo, def.tipo);
  // As opções da definição guardam todas as chaves; compara-se o que se enviaria nos dois casos.
  return Object.fromEntries(Object.entries(novo).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(antigo[k])));
}
