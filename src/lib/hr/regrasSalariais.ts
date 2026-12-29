/**
 * Regras salariais da organizacao (20270107600000, Entrega B): o formulario, a validacao no cliente e a leitura dos erros da base.
 *
 * A base repete todas estas verificacoes (intervalos, duas casas decimais, faixas sem sobreposicao); aqui diz-se o erro ao lado do
 * campo antes de gravar. As mensagens sao CHAVES de traducao, nunca texto escrito.
 */
import type { FaixaNoturna, RegraSalarial } from "@/types/hr";

/** O que a RPC `rpc_hr_regras_salariais_guardar` recebe em `_regra`. */
export interface PayloadRegraSalarial {
  /** Todos os valores sao opcionais: `null` = "nao definido" (nunca se inventa um zero). */
  subsidio_limite_min: number | null;
  subsidio_valor_hora: number | null;
  subsidio_valor_dia: number | null;
  he_pct_dia_util: number | null;
  /** So segue quando preenchida: a base sem a coluna recusa a chave. Em falta = igual a da 1.a hora. */
  he_pct_dia_util_seguintes?: number;
  he_pct_feriado: number | null;
  he_pct_descanso: number | null;
  he_limite_anual_min: number | null;
  iht_pct: number | null;
  km_valor: number | null;
  ajudas_custo_dia: number | null;
  noturnas: Array<{ hora_inicio: string; hora_fim: string; percentagem?: number; preco_hora?: number }>;
}

export type ModoDaFaixa = "percentagem" | "preco";

export interface FaixaForm {
  /** Identidade estavel para a lista editavel (a posicao muda ao remover). */
  chave: string;
  inicio: string;
  fim: string;
  modo: ModoDaFaixa;
  valor: string;
}

export interface FormRegraSalarial {
  limiteHoras: string;
  limiteMinutos: string;
  valorHora: string;
  valorDia: string;
  hePctDiaUtil: string;
  hePctSeguintes: string;
  hePctFeriado: string;
  hePctDescanso: string;
  heLimiteHoras: string;
  heLimiteMinutos: string;
  ihtPct: string;
  kmValor: string;
  ajudasDia: string;
  faixas: FaixaForm[];
  validoDe: string;
}

/** Erros por campo (chave de traducao). Os das faixas levam o indice: `faixa.0.horas`, `faixa.0.valor`. */
export type ErrosRegraSalarial = Record<string, string>;

const MINUTOS_DIA = 1440;
const LIMITE_SUBSIDIO_MAX_MIN = 1440;
const LIMITE_ANUAL_MAX_MIN = 24000;
/**
 * O limite anual de horas extra que o servidor aplica (`hr_horas_extra_pessoa_ctx`, origem 'omissao') quando nao ha regra
 * em vigor OU a regra em vigor tem `he_limite_anual_min` NULL: 100 h. Nunca e «sem limite».
 */
export const LIMITE_ANUAL_OMISSAO_MIN = 6000;
export const MAX_FAIXAS = 12;

/** Os intervalos da base (CHECK de hr_regras_salariais e hr_regras_salariais_noturnas, 20270107600000). */
export const INTERVALOS = {
  valorHora: [0, 10],
  valorDia: [0, 50],
  pct: [0, 300],
  ihtPct: [0, 50],
  kmValor: [0, 2],
  ajudasDia: [0, 300],
  faixaPct: [0, 300],
  faixaPreco: [0, 50],
} as const;

let contadorDeFaixas = 0;
export const novaChaveDeFaixa = (): string => `faixa-${++contadorDeFaixas}`;

export const faixaVazia = (): FaixaForm => ({ chave: novaChaveDeFaixa(), inicio: "", fim: "", modo: "percentagem", valor: "" });

/** "1,5" ou "1.5" em numero; `null` se vazio, nao numerico ou com mais de duas casas decimais. */
export function numeroComDuasCasas(texto: string): number | null {
  const limpo = texto.trim().replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(limpo)) return null;
  return Number(limpo);
}

const inteiroNaoNegativo = (texto: string): number | null => {
  const limpo = texto.trim();
  return /^\d+$/.test(limpo) ? Number(limpo) : null;
};

const decimalParaTexto = (n: number | null): string => (n === null || n === undefined ? "" : String(n).replace(".", ","));
const horasDe = (min: number | null): string => (min === null || min === undefined ? "" : String(Math.floor(min / 60)));
const minutosDe = (min: number | null): string => (min === null || min === undefined ? "" : String(min % 60));

/** "HH:MM" em minutos do dia, ou `null` se nao for uma hora valida. Como FIM de faixa, "24:00" e o fim do dia (1440). */
export function minutosDaHora(texto: string, comoFim = false): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(texto.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (comoFim && h === 24 && min === 0) return 1440;
  return h <= 23 && min <= 59 ? h * 60 + min : null;
}

/** Os minutos do dia cobertos por uma faixa: [inicio, fim), ou ate a meia-noite e depois de 0 se a faixa a atravessa. */
export function intervalosDaFaixa(inicio: number, fim: number): Array<[number, number]> {
  return fim > inicio
    ? [[inicio, fim]]
    : [
        [inicio, MINUTOS_DIA],
        [0, fim],
      ].filter(([a, b]) => b > a) as Array<[number, number]>;
}

const sobrepoe = (a: Array<[number, number]>, b: Array<[number, number]>): boolean =>
  a.some(([a1, a2]) => b.some(([b1, b2]) => a1 < b2 && b1 < a2));

/** Valores da regra em vigor para preencher o formulario; sem regra, tudo vazio (nao se inventam valores). */
export function formDeRegra(regra: RegraSalarial | null, hoje: string): FormRegraSalarial {
  if (!regra) {
    return {
      limiteHoras: "",
      limiteMinutos: "",
      valorHora: "",
      valorDia: "",
      hePctDiaUtil: "",
      hePctSeguintes: "",
      hePctFeriado: "",
      hePctDescanso: "",
      heLimiteHoras: "",
      heLimiteMinutos: "",
      ihtPct: "",
      kmValor: "",
      ajudasDia: "",
      faixas: [],
      validoDe: hoje,
    };
  }
  return {
    limiteHoras: horasDe(regra.subsidio_limite_min),
    limiteMinutos: minutosDe(regra.subsidio_limite_min),
    valorHora: decimalParaTexto(regra.subsidio_valor_hora),
    valorDia: decimalParaTexto(regra.subsidio_valor_dia),
    hePctDiaUtil: decimalParaTexto(regra.he_pct_dia_util),
    hePctSeguintes: decimalParaTexto(regra.he_pct_dia_util_seguintes ?? null),
    hePctFeriado: decimalParaTexto(regra.he_pct_feriado),
    hePctDescanso: decimalParaTexto(regra.he_pct_descanso),
    heLimiteHoras: horasDe(regra.he_limite_anual_min),
    heLimiteMinutos: minutosDe(regra.he_limite_anual_min),
    ihtPct: decimalParaTexto(regra.iht_pct),
    kmValor: decimalParaTexto(regra.km_valor),
    ajudasDia: decimalParaTexto(regra.ajudas_custo_dia),
    faixas: regra.noturnas.map((f: FaixaNoturna) => ({
      chave: novaChaveDeFaixa(),
      inicio: f.hora_inicio,
      fim: f.hora_fim,
      modo: f.preco_hora !== null && f.preco_hora !== undefined ? "preco" : "percentagem",
      valor: decimalParaTexto((f.preco_hora ?? f.percentagem ?? 0) as number),
    })),
    // A base recusa uma data anterior a versao mais recente: propoe a mais tardia entre hoje e o inicio dela.
    validoDe: regra.valido_de > hoje ? regra.valido_de : hoje,
  };
}

const dentro = (n: number, [min, max]: readonly [number, number]): boolean => n >= min && n <= max;

export interface ResultadoValidacao {
  erros: ErrosRegraSalarial;
  payload: PayloadRegraSalarial | null;
}

const vazio = (texto: string): boolean => texto.trim() === "";

/**
 * Um limite em horas + minutos. Os dois vazios = `null` (nao definido). Se so um estiver preenchido, o outro conta como 0
 * e o total tem de caber em [1, max]. Devolve `undefined` quando e invalido.
 */
function limiteEmMinutos(textoHoras: string, textoMinutos: string, max: number): number | null | undefined {
  if (vazio(textoHoras) && vazio(textoMinutos)) return null;
  const horas = vazio(textoHoras) ? 0 : inteiroNaoNegativo(textoHoras);
  const minutos = vazio(textoMinutos) ? 0 : inteiroNaoNegativo(textoMinutos);
  if (horas === null || minutos === null || minutos > 59) return undefined;
  const total = horas * 60 + minutos;
  return total < 1 || total > max ? undefined : total;
}

/** Valida o formulario como a base: `payload` so existe sem erros. Campo vazio = `null` (nao definido), nunca 0. */
export function validarRegraSalarial(form: FormRegraSalarial): ResultadoValidacao {
  const erros: ErrosRegraSalarial = {};

  const limite = limiteEmMinutos(form.limiteHoras, form.limiteMinutos, LIMITE_SUBSIDIO_MAX_MIN);
  if (limite === undefined) erros.limite = "hr.regrasSalariais.erro.limiteInvalido";
  const limiteMin = limite ?? null;

  const dinheiro = (campo: string, texto: string, intervalo: readonly [number, number], chave: string): number | null => {
    if (vazio(texto)) return null;
    const n = numeroComDuasCasas(texto);
    if (n === null || !dentro(n, intervalo)) {
      erros[campo] = chave;
      return null;
    }
    return n;
  };
  const valorHora = dinheiro("valorHora", form.valorHora, INTERVALOS.valorHora, "hr.regrasSalariais.erro.valorHoraInvalido");
  const valorDia = dinheiro("valorDia", form.valorDia, INTERVALOS.valorDia, "hr.regrasSalariais.erro.valorDiaInvalido");
  const hePctDiaUtil = dinheiro("hePctDiaUtil", form.hePctDiaUtil, INTERVALOS.pct, "hr.regrasSalariais.erro.percentagemInvalida");
  const hePctSeguintes = dinheiro("hePctSeguintes", form.hePctSeguintes, INTERVALOS.pct, "hr.regrasSalariais.erro.percentagemInvalida");
  const hePctFeriado = dinheiro("hePctFeriado", form.hePctFeriado, INTERVALOS.pct, "hr.regrasSalariais.erro.percentagemInvalida");
  const hePctDescanso = dinheiro("hePctDescanso", form.hePctDescanso, INTERVALOS.pct, "hr.regrasSalariais.erro.percentagemInvalida");
  const ihtPct = dinheiro("ihtPct", form.ihtPct, INTERVALOS.ihtPct, "hr.regrasSalariais.erro.ihtInvalido");
  const kmValor = dinheiro("kmValor", form.kmValor, INTERVALOS.kmValor, "hr.regrasSalariais.erro.kmInvalido");
  const ajudasDia = dinheiro("ajudasDia", form.ajudasDia, INTERVALOS.ajudasDia, "hr.regrasSalariais.erro.ajudasInvalido");

  // Limite anual de horas extra: horas e minutos inteiros (sem dizimas), de 1 minuto a 400 horas.
  const heLimite = limiteEmMinutos(form.heLimiteHoras, form.heLimiteMinutos, LIMITE_ANUAL_MAX_MIN);
  if (heLimite === undefined) erros.heLimiteHoras = "hr.regrasSalariais.erro.limiteAnualInvalido";
  const heMin = heLimite ?? null;

  if (!/^\d{4}-\d{2}-\d{2}$/.test(form.validoDe)) {
    erros.validoDe = "hr.regrasSalariais.erro.dataInvalida";
  } else if (form.validoDe < "2000-01-01" || form.validoDe > "2100-12-31") {
    erros.validoDe = "hr.regrasSalariais.erro.dataInvalida";
  }

  if (form.faixas.length > MAX_FAIXAS) erros.faixas = "hr.regrasSalariais.erro.demasiadasFaixas";

  const faixasValidas: Array<{ indice: number; ivs: Array<[number, number]> }> = [];
  const noturnas: PayloadRegraSalarial["noturnas"] = [];
  form.faixas.forEach((f, i) => {
    const ini = minutosDaHora(f.inicio);
    const fim = minutosDaHora(f.fim, true);
    if (ini === null || fim === null) {
      erros[`faixa.${i}.horas`] = "hr.regrasSalariais.erro.faixaHoras";
    } else if (ini === fim) {
      erros[`faixa.${i}.horas`] = "hr.regrasSalariais.erro.faixaMesmaHora";
    } else {
      faixasValidas.push({ indice: i, ivs: intervalosDaFaixa(ini, fim) });
    }
    const n = numeroComDuasCasas(f.valor);
    const intervalo = f.modo === "percentagem" ? INTERVALOS.faixaPct : INTERVALOS.faixaPreco;
    if (n === null || n <= 0 || !dentro(n, intervalo)) {
      erros[`faixa.${i}.valor`] =
        f.modo === "percentagem" ? "hr.regrasSalariais.erro.faixaPercentagem" : "hr.regrasSalariais.erro.faixaPreco";
    } else if (ini !== null && fim !== null && ini !== fim) {
      noturnas.push({
        hora_inicio: f.inicio.trim().padStart(5, "0"),
        hora_fim: f.fim.trim().padStart(5, "0"),
        ...(f.modo === "percentagem" ? { percentagem: n } : { preco_hora: n }),
      });
    }
  });
  // Sobreposicao: a segunda faixa de cada par que se cruza leva o erro (e diz com que faixa).
  faixasValidas.forEach((b, j) => {
    for (let k = 0; k < j; k++) {
      if (sobrepoe(faixasValidas[k].ivs, b.ivs)) {
        erros[`faixa.${b.indice}.horas`] ??= "hr.regrasSalariais.erro.faixasSobrepostas";
        break;
      }
    }
  });

  if (Object.keys(erros).length > 0) return { erros, payload: null };
  return {
    erros,
    payload: {
      subsidio_limite_min: limiteMin,
      subsidio_valor_hora: valorHora,
      subsidio_valor_dia: valorDia,
      he_pct_dia_util: hePctDiaUtil,
      ...(hePctSeguintes !== null ? { he_pct_dia_util_seguintes: hePctSeguintes } : {}),
      he_pct_feriado: hePctFeriado,
      he_pct_descanso: hePctDescanso,
      he_limite_anual_min: heMin,
      iht_pct: ihtPct,
      km_valor: kmValor,
      ajudas_custo_dia: ajudasDia,
      noturnas,
    },
  };
}

export type CampoDaRegra = Exclude<keyof PayloadRegraSalarial, "noturnas">;

/** Os campos que ficam por definir (`null`) no payload, pela ordem em que se mostram. */
export function camposPorDefinir(payload: PayloadRegraSalarial): CampoDaRegra[] {
  // As horas extra seguintes em branco nao ficam por definir: valem o mesmo que a primeira.
  return CAMPOS_DA_REGRA.filter((campo) => campo !== "he_pct_dia_util_seguintes").filter((campo) => payload[campo] === null || payload[campo] === undefined);
}

/** Os campos numericos da regra, pela ordem em que se mostram. */
export const CAMPOS_DA_REGRA: readonly CampoDaRegra[] = [
  "subsidio_limite_min",
  "subsidio_valor_hora",
  "subsidio_valor_dia",
  "he_pct_dia_util",
  "he_pct_dia_util_seguintes",
  "he_pct_feriado",
  "he_pct_descanso",
  "he_limite_anual_min",
  "iht_pct",
  "km_valor",
  "ajudas_custo_dia",
];

export interface FaixaDoPayload {
  hora_inicio: string;
  hora_fim: string;
  percentagem?: number;
  preco_hora?: number;
}

export interface DiferencasDaRegra {
  /** Os campos que mudam; `antes` e `null` quando ainda nao havia regra. */
  /** `antes` e `null` sem regra anterior ou com o campo por definir; `depois` e `null` quando fica por definir. */
  campos: Array<{ campo: CampoDaRegra; antes: number | null; depois: number | null }>;
  faixas: { mudou: boolean; antes: FaixaDoPayload[]; depois: FaixaDoPayload[] };
}

const chaveDaFaixa = (f: FaixaDoPayload): string =>
  `${f.hora_inicio}|${f.hora_fim}|${f.percentagem !== undefined ? `p${f.percentagem}` : `e${f.preco_hora}`}`;

/** O que a regra nova muda em relacao a regra de partida (a que se ve no ecra), para a confirmacao antes de gravar. */
export function diferencasDaRegra(base: RegraSalarial | null, payload: PayloadRegraSalarial): DiferencasDaRegra {
  const campos = CAMPOS_DA_REGRA.flatMap((campo) => {
    const antes = base ? (base[campo] ?? null) : null;
    const depois = payload[campo] ?? null;
    // Sem regra anterior, um campo deixado vazio nao e uma mudanca.
    return antes === depois ? [] : [{ campo, antes, depois }];
  });
  const antes: FaixaDoPayload[] = (base?.noturnas ?? []).map((f) => ({
    hora_inicio: f.hora_inicio,
    hora_fim: f.hora_fim,
    ...(f.preco_hora !== null && f.preco_hora !== undefined ? { preco_hora: f.preco_hora } : { percentagem: f.percentagem ?? 0 }),
  }));
  const chave = (l: FaixaDoPayload[]): string => l.map(chaveDaFaixa).sort().join(";");
  return { campos, faixas: { mudou: chave(antes) !== chave(payload.noturnas), antes, depois: payload.noturnas } };
}

/** Os prefixos que as RPCs levantam (20270107600000), traduzidos em chave. A ordem importa: o mais especifico primeiro. */
const PREFIXOS: ReadonlyArray<[string, string]> = [
  ["regras_salariais_periodo_fechado", "hr.regrasSalariais.erro.periodoFechado"],
  ["regras_salariais_retroactiva", "hr.regrasSalariais.erro.retroactiva"],
  ["regras_salariais_historico_imutavel", "hr.regrasSalariais.erro.historicoImutavel"],
  ["regras_salariais_data_anterior", "hr.regrasSalariais.erro.dataAnterior"],
  ["regras_salariais_data_invalida", "hr.regrasSalariais.erro.dataInvalida"],
  ["regras_salariais_faixa_invalida", "hr.regrasSalariais.erro.faixaInvalida"],
  ["regras_salariais_fora_de_intervalo", "hr.regrasSalariais.erro.foraDeIntervalo"],
  ["regras_salariais_valor_invalido", "hr.regrasSalariais.erro.valorInvalido"],
  ["regras_salariais_dados_em_falta", "hr.regrasSalariais.erro.dadosEmFalta"],
  ["regras_salariais_versoes_sobrepostas", "hr.regrasSalariais.erro.versoesSobrepostas"],
  ["regras_salariais_faixas_sobrepostas", "hr.regrasSalariais.erro.faixasSobrepostas"],
  ["regras_salariais_sem_permissao", "hr.regrasSalariais.erro.semPermissao"],
  ["regras_salariais_sem_sessao", "hr.regrasSalariais.erro.semPermissao"],
  ["regras_salariais_sem_utilizador", "hr.regrasSalariais.erro.semPermissao"],
  ["direitos_salariais_sem_permissao", "hr.direitosSalariais.erro.semPermissao"],
  ["direitos_salariais_sem_sessao", "hr.direitosSalariais.erro.semPermissao"],
  ["direitos_salariais_dados_em_falta", "hr.direitosSalariais.erro.dadosEmFalta"],
];

const mensagemDe = (erro: unknown): string =>
  typeof erro === "string"
    ? erro
    : typeof (erro as { message?: unknown } | null)?.message === "string"
      ? (erro as { message: string }).message
      : "";

/** A chave de traducao do erro de uma RPC das regras salariais ou dos direitos, ou `null` se nao o reconhece. */
export function chaveDoErroDeRegrasSalariais(erro: unknown): string | null {
  const mensagem = mensagemDe(erro);
  if (!mensagem) return null;
  return PREFIXOS.find(([prefixo]) => mensagem.includes(prefixo))?.[1] ?? null;
}

/** Os erros de `rpc_hr_processamento_lancamento_criar` por quantidade (20270109700000), em chave de traducao `rhFluxosC.lanc.erro.*`. */
const PREFIXOS_LANCAMENTO: ReadonlyArray<[string, string]> = [
  ["lancamento_sem_direito", "rhFluxosC.lanc.erro.semDireito"],
  ["lancamento_sem_regra", "rhFluxosC.lanc.erro.semRegra"],
  ["lancamento_valor_regra_zero", "rhFluxosC.lanc.erro.valorZero"],
  ["lancamento_quantidade_invalida", "rhFluxosC.lanc.erro.quantidade"],
  ["lancamento_tipo_invalido", "rhFluxosC.lanc.erro.tipo"],
  ["lancamento_valor_nao_aceite", "rhFluxosC.lanc.erro.tipo"],
];

/** A chave de traducao do erro ao lancar km ou ajudas, ou `null` se nao o reconhece. */
export function chaveDoErroDeLancamento(erro: unknown): string | null {
  const mensagem = mensagemDe(erro);
  if (!mensagem) return null;
  return PREFIXOS_LANCAMENTO.find(([prefixo]) => mensagem.includes(prefixo))?.[1] ?? null;
}
