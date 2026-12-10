/**
 * Pre-preencher o cartao «Novo contrato» com o que a Edge `hr-ler-contrato` leu do PDF do contrato assinado. Puro: nao grava
 * nada -- quem cria revê e carrega em «Criar» como sempre (o mesmo `gravar()`, as mesmas validacoes).
 *
 * REGRAS
 * ------
 *  - So os campos que o formulario tem, e so valores que os selects aceitam (as listas de `tipos.ts`): o que vier fora disto e
 *    ignorado, mesmo que a Edge ja o tenha filtrado (defesa em profundidade -- o ecra nao confia no que chega da rede).
 *  - Nunca por cima do que a pessoa ja mudou nesta sessao: um campo cujo valor actual difere da `base` (o rascunho de partida,
 *    ou o resultado da ultima leitura) fica como esta e aparece em `mantidos`. O `tocados` do separador NAO serve para isto:
 *    marca os campos de onde se SAIU (para mostrar erros), nao os que mudaram.
 *  - As horas so se escrevem ao CRIAR o contrato (`criandoContrato`), como no formulario; a antiguidade so se a leitura do
 *    contrato a trouxe (`antiguidadeLida`).
 *  - Termo certo: a data de fim e a duracao em meses andam juntas (o separador recalcula a data a partir dos meses). Com data
 *    de fim lida, os meses passam a ser os que essa data da (vazio se nao for um numero exacto de meses); so com meses lidos,
 *    escrevem-se os meses e o separador calcula a data. Noutro tipo, os meses esvaziam-se (como ao mudar o tipo a mao).
 *    Com meses (lidos ou ja la) e inicio, a data de fim que o separador vai calcular escreve-se ja aqui, e conta como lida.
 *    Uma data de fim que e so a calculada dos meses e do inicio nao conta como «mudada pela pessoa» (e automatica).
 *  - O estado do contrato nunca vem do PDF.
 *  - «Desfazer» (`desfazerPreenchimento`) so repoe o que a leitura mudou E ainda tem o valor que a leitura pos: o que a
 *    pessoa editou depois fica.
 */
import { mesesDaDataFim } from "@/components/rh-exemplo/hooks/useFimDoContratoPorMeses";
import { tipoTemDuracaoEmMeses } from "@/components/rh-exemplo/lib/contrato";
import { maximoDaFrequencia } from "@/components/rh-exemplo/lib/horas";
import { dataFimPorDuracaoMeses, MESES_MAXIMOS_CONTRATO } from "@/components/rh-exemplo/lib/novaPessoaDatas";
import {
  CATEGORIAS_FUNCAO,
  DIAS_SEMANA,
  HORAS_FREQUENCIAS,
  POLITICAS_FERIADOS,
  REGIMES_CONTRATUAIS,
  REGIMES_TRABALHO,
  TIPOS_CONTRATO,
  TIPOS_TRABALHO,
  type CategoriaFuncao,
  type DiaSemana,
  type HorasFrequencia,
  type PoliticaFeriados,
  type RegimeContratual,
  type RegimeTrabalho,
  type TipoContrato,
  type TipoTrabalho,
} from "@/components/rh-exemplo/tipos";
import type { RascunhoVinculo } from "./rascunhoVinculo";

/** O que a Edge devolve (cada campo `null` quando o contrato nao o diz claramente). */
export interface CamposContratoLidos {
  tipo_contrato: TipoContrato | null;
  regime_contratual: RegimeContratual | null;
  categoria_profissional: string | null;
  categoria_funcao: CategoriaFuncao | null;
  renovavel: boolean | null;
  data_inicio: string | null;
  data_fim: string | null;
  data_antiguidade: string | null;
  duracao_meses: number | null;
  motivo_termo: string | null;
  periodo_experimental_dias: number | null;
  periodo_experimental_ate: string | null;
  regime: RegimeTrabalho | null;
  tipo_trabalho: TipoTrabalho | null;
  horas_periodo: number | null;
  horas_frequencia: HorasFrequencia | null;
  politica_feriados: PoliticaFeriados | null;
  dias_uteis: DiaSemana[] | null;
  isencao_horario: boolean | null;
}

export type CampoDoPdf = keyof CamposContratoLidos;

/** Pela ordem do formulario (e a ordem em que se listam no aviso). */
export const CAMPOS_DO_PDF: readonly CampoDoPdf[] = [
  "tipo_contrato", "regime_contratual", "categoria_profissional", "categoria_funcao", "renovavel",
  "data_inicio", "data_fim", "data_antiguidade", "duracao_meses", "motivo_termo", "periodo_experimental_dias",
  "periodo_experimental_ate", "regime", "tipo_trabalho", "horas_periodo", "horas_frequencia", "politica_feriados",
  "isencao_horario", "dias_uteis",
];

/** O rotulo de cada campo no formulario (as mesmas chaves que os grupos usam). */
export const ROTULO_DO_CAMPO: Record<CampoDoPdf, string> = {
  tipo_contrato: "hr.contrato.tipoContrato",
  regime_contratual: "hr.contrato.regimeContratual",
  categoria_profissional: "hr.contrato.categoriaProfissional",
  categoria_funcao: "hr.contrato.categoriaFuncao",
  renovavel: "hr.contrato.renovavel",
  data_inicio: "hr.contrato.dataInicio",
  data_fim: "hr.contrato.dataFim",
  data_antiguidade: "hr.contrato.dataAntiguidade",
  duracao_meses: "hr.contrato.duracaoMeses",
  motivo_termo: "hr.contrato.motivoTermo",
  periodo_experimental_dias: "hr.contrato.periodoExperimentalDias",
  periodo_experimental_ate: "hr.contrato.periodoExperimentalAte",
  regime: "hr.contrato.regime",
  tipo_trabalho: "hr.contrato.tipoTrabalho",
  horas_periodo: "hr.contrato.horasTrabalho",
  horas_frequencia: "hr.contrato.horasFrequencia",
  politica_feriados: "hr.contrato.politicaFeriados",
  isencao_horario: "hr.contrato.isencaoHorario",
  dias_uteis: "hr.contrato.diasUteis",
};

/** O `id` do controlo de cada campo nos grupos (para o marcar como «lido do PDF»); os dias uteis sao sete caixas, sem um so id. */
export const ID_DO_CAMPO: Record<CampoDoPdf, string | null> = {
  tipo_contrato: "hr-contrato-tipo",
  regime_contratual: "hr-contrato-regime-contratual",
  categoria_profissional: "hr-contrato-categoria-profissional",
  categoria_funcao: "hr-contrato-categoria-funcao",
  renovavel: "hr-contrato-renovavel",
  data_inicio: "hr-contrato-data-inicio",
  data_fim: "hr-contrato-data-fim",
  data_antiguidade: "hr-contrato-data-antiguidade",
  duracao_meses: "hr-contrato-duracao-meses",
  motivo_termo: "hr-contrato-motivo-termo",
  periodo_experimental_dias: "hr-contrato-periodo-experimental-dias",
  periodo_experimental_ate: "hr-contrato-periodo-experimental-ate",
  regime: "hr-contrato-regime",
  tipo_trabalho: "hr-contrato-tipo-trabalho",
  horas_periodo: "hr-contrato-horas-periodo",
  horas_frequencia: "hr-contrato-horas-frequencia",
  politica_feriados: "hr-contrato-politica-feriados",
  isencao_horario: "hr-contrato-isencao-horario",
  dias_uteis: null,
};

// ---------- a validacao do que chega da rede ----------
const ISO = /^\d{4}-\d{2}-\d{2}$/;
function data(v: unknown): string | null {
  if (typeof v !== "string" || !ISO.test(v)) return null;
  const ano = Number(v.slice(0, 4));
  if (ano < 1950 || ano > 2100) return null;
  const d = new Date(`${v}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v ? null : v;
}
function daLista<T extends string>(valores: readonly T[], v: unknown): T | null {
  return typeof v === "string" && (valores as readonly string[]).includes(v) ? (v as T) : null;
}
function texto(v: unknown, max: number): string | null {
  if (typeof v !== "string") return null;
  const limpo = v.replace(/\s+/g, " ").trim();
  return limpo === "" ? null : limpo.slice(0, max);
}
function inteiro(v: unknown, min: number, max: number): number | null {
  return typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : null;
}
const booleano = (v: unknown): boolean | null => (typeof v === "boolean" ? v : null);

/** Os campos que chegaram da Edge, so com valores que o formulario aceita (o resto fica `null`). */
export function camposDoPdfSeguros(bruto: unknown): CamposContratoLidos {
  const r = (bruto !== null && typeof bruto === "object" ? bruto : {}) as Record<string, unknown>;
  const frequencia = daLista(HORAS_FREQUENCIAS, r.horas_frequencia);
  // o mesmo tecto do formulario (80 h/semana equivalentes, na unidade escolhida)
  const horas = typeof r.horas_periodo === "number" && Number.isFinite(r.horas_periodo) && r.horas_periodo > 0 && frequencia &&
    r.horas_periodo <= maximoDaFrequencia(frequencia)
    ? r.horas_periodo
    : null;
  const dias = Array.isArray(r.dias_uteis) ? DIAS_SEMANA.filter((dia) => (r.dias_uteis as unknown[]).includes(dia)) : [];
  return {
    tipo_contrato: daLista(TIPOS_CONTRATO, r.tipo_contrato),
    regime_contratual: daLista(REGIMES_CONTRATUAIS, r.regime_contratual),
    categoria_profissional: texto(r.categoria_profissional, 120),
    categoria_funcao: daLista(CATEGORIAS_FUNCAO, r.categoria_funcao),
    renovavel: booleano(r.renovavel),
    data_inicio: data(r.data_inicio),
    data_fim: data(r.data_fim),
    data_antiguidade: data(r.data_antiguidade),
    duracao_meses: inteiro(r.duracao_meses, 1, MESES_MAXIMOS_CONTRATO),
    motivo_termo: texto(r.motivo_termo, 500),
    periodo_experimental_dias: inteiro(r.periodo_experimental_dias, 0, 1095),
    periodo_experimental_ate: data(r.periodo_experimental_ate),
    regime: daLista(REGIMES_TRABALHO, r.regime),
    tipo_trabalho: daLista(TIPOS_TRABALHO, r.tipo_trabalho),
    horas_periodo: horas,
    horas_frequencia: horas === null ? null : frequencia,
    politica_feriados: daLista(POLITICAS_FERIADOS, r.politica_feriados),
    dias_uteis: dias.length > 0 ? dias : null,
    isencao_horario: booleano(r.isencao_horario),
  };
}

/** Os avisos da leitura: so texto, curto, no maximo 10. */
export function avisosDoPdfSeguros(bruto: unknown): string[] {
  if (!Array.isArray(bruto)) return [];
  return bruto.map((a) => texto(a, 200)).filter((a): a is string => a !== null).slice(0, 10);
}

// ---------- o preenchimento ----------
type ValorDoRascunho = RascunhoVinculo[CampoDoPdf];

/** O valor lido, na forma que o rascunho guarda (numeros em texto, «renovavel» em sim/nao). */
function noRascunho(campo: CampoDoPdf, valor: NonNullable<CamposContratoLidos[CampoDoPdf]>): ValorDoRascunho {
  if (typeof valor === "number") return String(valor);
  if (campo === "renovavel") return valor ? "sim" : "nao";
  return valor as ValorDoRascunho;
}

export function mesmoValor(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x) => b.includes(x));
  return a === b;
}

export interface ResultadoPreenchimento {
  rascunho: RascunhoVinculo;
  /** Os campos escritos a partir do PDF, pela ordem do formulario. */
  preenchidos: CampoDoPdf[];
  /** Os que o PDF trazia mas ficaram como estavam, porque a pessoa ja os tinha mudado. */
  mantidos: CampoDoPdf[];
  /** O valor escrito em cada campo preenchido (para saber, mais tarde, se ainda e o do PDF). */
  valores: Partial<RascunhoVinculo>;
  /** TUDO o que a leitura mudou no rascunho (incluindo meses, data de fim calculada e origem do experimental), para desfazer. */
  alterados: Partial<RascunhoVinculo>;
  /** Escreveu-se o periodo experimental: o interruptor do separador tem de ficar ligado para os campos se verem. */
  ligarExperimental: boolean;
}

export function preencherDoPdf(args: {
  actual: RascunhoVinculo;
  base: RascunhoVinculo;
  campos: CamposContratoLidos;
  criandoContrato: boolean;
  antiguidadeLida: boolean;
}): ResultadoPreenchimento {
  const { actual, base, campos, criandoContrato, antiguidadeLida } = args;
  const novo: RascunhoVinculo = { ...actual };
  const escrever = novo as Record<CampoDoPdf, ValorDoRascunho>;
  const preenchidos = new Set<CampoDoPdf>();
  const mantidos = new Set<CampoDoPdf>();
  const fimAutomatico = (r: RascunhoVinculo): string | null => {
    const meses = Number(r.duracao_meses);
    return tipoTemDuracaoEmMeses(r.tipo_contrato) && r.duracao_meses.trim() !== "" && Number.isInteger(meses)
      ? dataFimPorDuracaoMeses(r.data_inicio, meses)
      : null;
  };
  const mudou = (campo: CampoDoPdf): boolean => {
    if (mesmoValor(actual[campo], base[campo])) return false;
    // a data de fim que o separador calculou dos meses e do inicio nao foi a pessoa que a escreveu
    if (campo === "data_fim" && actual.duracao_meses === base.duracao_meses && actual.data_fim === fimAutomatico(actual)) return false;
    return true;
  };

  const ESPECIAIS: readonly CampoDoPdf[] = ["duracao_meses", "horas_periodo", "horas_frequencia"];
  for (const campo of CAMPOS_DO_PDF) {
    if (ESPECIAIS.includes(campo)) continue;
    const lido = campos[campo];
    if (lido === null) continue;
    if (campo === "data_antiguidade" && !antiguidadeLida) continue;
    const valor = noRascunho(campo, lido);
    if (mesmoValor(actual[campo], valor)) continue;
    if (mudou(campo)) {
      mantidos.add(campo);
      continue;
    }
    escrever[campo] = valor;
    preenchidos.add(campo);
  }

  // As horas: so ao criar, e as duas juntas (o numero nao se le sem a unidade).
  if (criandoContrato && campos.horas_periodo !== null && campos.horas_frequencia !== null) {
    const horas = String(campos.horas_periodo);
    const frequencia = campos.horas_frequencia;
    const iguais = actual.horas_periodo === horas && actual.horas_frequencia === frequencia;
    if (!iguais) {
      if (mudou("horas_periodo") || mudou("horas_frequencia")) {
        if (actual.horas_periodo !== horas) mantidos.add("horas_periodo");
        if (actual.horas_frequencia !== frequencia) mantidos.add("horas_frequencia");
      } else {
        if (actual.horas_periodo !== horas) preenchidos.add("horas_periodo");
        if (actual.horas_frequencia !== frequencia) preenchidos.add("horas_frequencia");
        novo.horas_periodo = horas;
        novo.horas_frequencia = frequencia;
      }
    }
  }

  // Termo certo: a data de fim e os meses andam juntos.
  if (!tipoTemDuracaoEmMeses(novo.tipo_contrato)) {
    novo.duracao_meses = "";
  } else if (preenchidos.has("data_fim")) {
    if (mudou("duracao_meses")) {
      // os meses que a pessoa escreveu recalculavam logo a data por cima da lida
      novo.data_fim = actual.data_fim;
      preenchidos.delete("data_fim");
      mantidos.add("data_fim");
    } else {
      const meses = mesesDaDataFim(novo.data_inicio, novo.data_fim);
      if (meses !== novo.duracao_meses) {
        novo.duracao_meses = meses;
        if (meses !== "") preenchidos.add("duracao_meses");
      }
    }
  } else if (campos.duracao_meses !== null) {
    const meses = String(campos.duracao_meses);
    if (meses !== actual.duracao_meses) {
      if (mudou("duracao_meses") || mudou("data_fim")) mantidos.add("duracao_meses");
      else {
        novo.duracao_meses = meses;
        preenchidos.add("duracao_meses");
      }
    }
  }

  // A data de fim que o separador vai calcular dos meses e do inicio escreve-se ja, e conta como lida.
  const calculada = fimAutomatico(novo);
  if (calculada !== null && calculada !== novo.data_fim && !mantidos.has("data_fim")) {
    novo.data_fim = calculada;
    preenchidos.add("data_fim");
  }

  const ligarExperimental = preenchidos.has("periodo_experimental_dias") || preenchidos.has("periodo_experimental_ate");
  if (ligarExperimental) novo.periodo_experimental_origem = "manual";

  const ordem = (s: Set<CampoDoPdf>) => CAMPOS_DO_PDF.filter((c) => s.has(c));
  const listaPreenchidos = ordem(preenchidos);
  const valores: Partial<RascunhoVinculo> = {};
  for (const campo of listaPreenchidos) (valores as Record<CampoDoPdf, ValorDoRascunho>)[campo] = novo[campo];
  const alterados: Partial<RascunhoVinculo> = {};
  for (const chave of Object.keys(novo) as (keyof RascunhoVinculo)[]) {
    if (!mesmoValor(novo[chave], actual[chave])) (alterados as Record<string, unknown>)[chave] = novo[chave];
  }
  return { rascunho: novo, preenchidos: listaPreenchidos, mantidos: ordem(mantidos), valores, alterados, ligarExperimental };
}

/**
 * Desfazer a leitura: cada campo que a leitura mudou volta ao valor anterior SO se ainda tiver o valor que a leitura pos. O
 * que a pessoa editou depois fica. `restaurados` diz quais voltaram.
 */
export function desfazerPreenchimento(
  agora: RascunhoVinculo,
  anterior: RascunhoVinculo,
  alterados: Partial<RascunhoVinculo>,
): { rascunho: RascunhoVinculo; restaurados: (keyof RascunhoVinculo)[] } {
  const rascunho: RascunhoVinculo = { ...agora };
  const restaurados: (keyof RascunhoVinculo)[] = [];
  for (const chave of Object.keys(alterados) as (keyof RascunhoVinculo)[]) {
    if (!mesmoValor(agora[chave], alterados[chave])) continue;
    (rascunho as Record<string, unknown>)[chave] = anterior[chave];
    restaurados.push(chave);
  }
  return { rascunho, restaurados };
}

/** Os campos preenchidos do PDF que ainda tem o valor lido (os que a pessoa ja mudou deixam de se marcar). */
export function camposAindaDoPdf(
  rascunho: RascunhoVinculo,
  preenchidos: readonly CampoDoPdf[],
  valores: Partial<RascunhoVinculo>,
): CampoDoPdf[] {
  return preenchidos.filter((campo) => mesmoValor(rascunho[campo], valores[campo]));
}
