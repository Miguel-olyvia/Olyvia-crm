// A linha do tempo da aba «Carreira» (ficha 360°): junta, no cliente, as leituras que a ficha já faz e normaliza-as em
// acontecimentos `{ data, tipo, titulo, detalhe }`. Só leitura e só formatação: nenhum valor é calculado aqui além de ordenar,
// agrupar e contar. Cada fonte só entra se quem chama a passou (quem chama decide pelas MESMAS permissões das abas atuais);
// uma fonte ausente (`undefined`) não aparece, nem como zero.
//
// Os tipos de entrada são estruturais (só os campos lidos), para este ficheiro não depender dos tipos da base.
import { dataPt, euros } from "@/components/rh-exemplo/custo/formato";
import { rotuloDoCampo, valorLegivel } from "@/components/rh-exemplo/lib/alteracoesVinculo";

type Traduzir = (chave: string, params?: Record<string, string | number>) => string;

export const TIPOS_EVENTO = [
  "admissao", "contrato", "renovacao", "alteracao", "cargo", "retribuicao", "ausencia", "equipamento", "documento", "anexo",
] as const;
export type TipoEvento = (typeof TIPOS_EVENTO)[number];

/** Os filtros da linha do tempo (os da maquete): cada tipo pertence a um grupo. */
export const GRUPOS_FILTRO = ["todos", "contratos", "cargo", "ausencias", "equipamentos", "documentos"] as const;
export type GrupoFiltro = (typeof GRUPOS_FILTRO)[number];

export const GRUPO_DO_TIPO: Readonly<Record<TipoEvento, Exclude<GrupoFiltro, "todos">>> = {
  admissao: "contratos",
  contrato: "contratos",
  renovacao: "contratos",
  alteracao: "contratos",
  cargo: "cargo",
  retribuicao: "cargo",
  ausencia: "ausencias",
  equipamento: "equipamentos",
  documento: "documentos",
  anexo: "documentos",
};

export interface EventoCarreira {
  /** Único na lista (tipo + id da linha de origem + qual acontecimento). */
  id: string;
  /** AAAA-MM-DD. */
  data: string;
  tipo: TipoEvento;
  titulo: string;
  detalhe: string | null;
  /** Ainda não aconteceu (data depois de hoje) ou está por decidir (ausência pendente): o ecrã desenha-o tracejado. */
  previsto: boolean;
}

// -- Entradas (estruturais) -------------------------------------------------------------------------------------------------

export interface VinculoLinha {
  id: string;
  tipo_contrato: string;
  data_inicio: string;
  data_fim: string | null;
  estado: string;
  periodo_experimental_ate: string | null;
  horas_semanais_equivalentes?: number | null;
}

export interface RenovacaoLinha {
  id: string;
  numero: number;
  tipo: string;
  data_fim_anterior: string;
  data_fim_nova: string | null;
  feita_em: string;
}

export interface AlteracaoLinha {
  id: string;
  campo: string;
  valor_antes: string | null;
  valor_depois: string | null;
  data_efeito: string;
  autor_nome: string | null;
  documento_titulo: string | null;
}

export interface CargoLinha {
  id: string;
  cargo_id: string;
  valido_de: string;
  motivo: string | null;
}

export interface RetribuicaoLinha {
  id: string;
  valor_base: number;
  valido_de: string;
  /** `pessoas_retribuicoes.periodicidade` (hora, diaria, semanal, mensal, anual): a unidade do valor base. */
  periodicidade?: string | null;
  origem?: string | null;
  duodecimos_pct?: number | null;
}

export interface AusenciaLinha {
  id: string;
  tipo_id: string;
  data_inicio: string;
  data_fim: string;
  dias_solicitados: number;
  estado: string;
}

export interface EquipamentoLinha {
  id: string;
  descricao: string;
  entrega: string;
  devolucao: string | null;
  estadoDevolucao: string | null;
}

export interface DocumentoLinha {
  id: string;
  titulo: string;
  emitido_em: string | null;
  assinado_em: string | null;
  assinatura_origem: string | null;
  anulado_em: string | null;
}

export interface AnexoLinha {
  id: string;
  tipo: string;
  promovido_em: string | null;
}

export interface EntradasLinhaTempo {
  /** AAAA-MM-DD: o que separa o passado do previsto. */
  hoje: string;
  /** O locale dos números (horas, dias), na língua do ecrã (`localeDaLingua`). Sem ele, pt-PT. */
  locale?: string;
  /**
   * A admissão e a antiguidade (campos da própria ficha). A `data_antiguidade` só se vê hoje na aba Contratos
   * (`hr.pessoas.vinculos.view`): sem essa permissão quem chama passa-a a `null` e o detalhe não aparece.
   */
  admissao?: { data_admissao: string | null; data_antiguidade: string | null };
  vinculos?: readonly VinculoLinha[];
  renovacoes?: readonly RenovacaoLinha[];
  alteracoes?: readonly AlteracaoLinha[];
  /**
   * O histórico do contrato também traz as mudanças de cargo (`campo = 'cargo'`). Quando a fonte «Cargo» já entra, ficam de
   * fora para não aparecerem duas vezes.
   */
  alteracoesSemCargo?: boolean;
  cargos?: readonly CargoLinha[];
  nomeDoCargo?: (cargoId: string) => string | null;
  retribuicoes?: readonly RetribuicaoLinha[];
  ausencias?: readonly AusenciaLinha[];
  nomeDoTipoAusencia?: (tipoId: string) => string | null;
  equipamentos?: readonly EquipamentoLinha[];
  documentos?: readonly DocumentoLinha[];
  anexos?: readonly AnexoLinha[];
}

// -- Ajudas -------------------------------------------------------------------------------------------------------------------

const ORDEM_DO_TIPO: Readonly<Record<TipoEvento, number>> = Object.fromEntries(TIPOS_EVENTO.map((t, i) => [t, i])) as Record<TipoEvento, number>;

/** AAAA-MM-DD de uma coluna `date` (ou do início de um texto de data); `null` se não for uma data. */
export function soData(valor: string | null | undefined): string | null {
  if (!valor) return null;
  return /^\d{4}-\d{2}-\d{2}/.test(valor) ? valor.slice(0, 10) : null;
}

const DIA_EM_LISBOA = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Lisbon", year: "numeric", month: "2-digit", day: "2-digit" });
const COM_FUSO = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}(:?\d{2})?)$/i;

/**
 * O dia civil em Lisboa de uma coluna `timestamptz` (feita_em, assinado_em, emitido_em, anulado_em, promovido_em): cortar o
 * texto UTC daria o dia anterior entre a meia-noite e a 01:00 de Lisboa (ex.: 2026-07-14T23:30:00Z é 15/07 em Lisboa).
 * Um texto sem fuso, ou só com a data, fica como está (como `soData`).
 */
export function diaEmLisboa(valor: string | null | undefined): string | null {
  if (!valor) return null;
  if (!COM_FUSO.test(valor)) return soData(valor);
  // O Postgres pode dar «+00» ou «+0000»: normaliza-se para «+00:00», que todos os motores leem.
  const iso = valor.replace(" ", "T").replace(/([+-]\d{2})(\d{2})?$/, (_, h: string, m?: string) => `${h}:${m ?? "00"}`);
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return soData(valor);
  const partes = Object.fromEntries(DIA_EM_LISBOA.formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  return `${partes.year}-${partes.month}-${partes.day}`;
}

/** O locale dos números e das datas do ecrã, a partir da língua da app (como `nomeDoMes` na aba Custo). */
export function localeDaLingua(lingua: string): string {
  if (lingua === "pt") return "pt-PT";
  if (lingua === "es") return "es-ES";
  if (lingua === "fr") return "fr-FR";
  if (lingua === "de") return "de-DE";
  return "en-GB";
}

/** «950,00 €/mês»: o valor com a unidade da periodicidade (sem periodicidade, só o valor). */
export function valorComUnidade(valor: number, periodicidade: string | null | undefined, t: Traduzir): string {
  const emEuros = euros(valor, semValor);
  return periodicidade ? t("rhCarreira.valorPor", { valor: emEuros, unidade: t(`rhCarreira.por.${periodicidade}`) }) : emEuros;
}

const juntar = (partes: Array<string | null | undefined | false>): string | null => {
  const ok = partes.filter((p): p is string => typeof p === "string" && p.trim().length > 0);
  return ok.length > 0 ? ok.join(" · ") : null;
};

const horasLegiveis = (h: number, locale: string): string => new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(h);
const diasLegiveis = (d: number, locale: string): string => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(d);
const semValor = "—";

/** «03/08» ou «03/08 a 14/08» (com o ano, porque a linha do tempo atravessa anos). */
function periodo(inicio: string, fim: string): string {
  return inicio === fim ? dataPt(inicio) : `${dataPt(inicio)} – ${dataPt(fim)}`;
}

const ESTADOS_AUSENCIA_VISIVEIS = new Set(["aprovado", "pendente_chefia", "pendente_rh"]);
const ESTADOS_AUSENCIA_PENDENTES = new Set(["pendente_chefia", "pendente_rh"]);

// -- Construtores por fonte ---------------------------------------------------------------------------------------------------

type Novo = Omit<EventoCarreira, "previsto"> & { pendente?: boolean };

function deAdmissao(a: NonNullable<EntradasLinhaTempo["admissao"]>, t: Traduzir): Novo[] {
  const data = soData(a.data_admissao);
  if (!data) return [];
  const antiguidade = soData(a.data_antiguidade);
  const detalhe = antiguidade && antiguidade !== data ? t("rhCarreira.ev.admissaoAntiguidade", { data: dataPt(antiguidade) }) : null;
  return [{ id: "admissao", data, tipo: "admissao", titulo: t("rhCarreira.ev.admissao"), detalhe }];
}

function deVinculos(vinculos: readonly VinculoLinha[], hoje: string, locale: string, t: Traduzir): Novo[] {
  const eventos: Novo[] = [];
  for (const v of vinculos) {
    const tipo = t(`hr.tipoContrato.${v.tipo_contrato}`);
    const inicio = soData(v.data_inicio);
    if (inicio) {
      const horas = typeof v.horas_semanais_equivalentes === "number" ? t("rhCarreira.ev.contratoHoras", { horas: horasLegiveis(v.horas_semanais_equivalentes, locale) }) : null;
      const experimental = soData(v.periodo_experimental_ate);
      eventos.push({
        id: `contrato:${v.id}:inicio`, data: inicio, tipo: "contrato", titulo: t("rhCarreira.ev.contrato", { tipo }),
        detalhe: juntar([horas, experimental && t("rhCarreira.ev.periodoExperimental", { data: dataPt(experimental) })]),
      });
    }
    const fim = soData(v.data_fim);
    if (fim) {
      const futuro = fim > hoje;
      eventos.push({
        id: `contrato:${v.id}:fim`, data: fim, tipo: "contrato",
        titulo: t(futuro ? "rhCarreira.ev.contratoFimPrevisto" : "rhCarreira.ev.contratoFim", { tipo }), detalhe: null,
      });
    }
  }
  return eventos;
}

function deRenovacoes(renovacoes: readonly RenovacaoLinha[], t: Traduzir): Novo[] {
  return renovacoes.flatMap((r) => {
    const data = diaEmLisboa(r.feita_em);
    if (!data) return [];
    const nova = soData(r.data_fim_nova);
    return [{
      id: `renovacao:${r.id}`, data, tipo: "renovacao" as const,
      titulo: t("rhCarreira.ev.renovacao", { numero: r.numero, tipo: t(`hr.fimContrato.renovacaoTipo.${r.tipo}`) }),
      detalhe: t("rhCarreira.ev.renovacaoDetalhe", { antes: dataPt(r.data_fim_anterior), depois: nova ? dataPt(nova) : semValor }),
    }];
  });
}

function deAlteracoes(alteracoes: readonly AlteracaoLinha[], semCargo: boolean, t: Traduzir): Novo[] {
  return alteracoes.flatMap((a) => {
    if (semCargo && a.campo === "cargo") return [];
    const data = soData(a.data_efeito);
    if (!data) return [];
    return [{
      id: `alteracao:${a.id}`, data, tipo: "alteracao" as const,
      titulo: t("rhCarreira.ev.alteracao", { campo: rotuloDoCampo(a.campo, t) }),
      detalhe: juntar([
        t("rhCarreira.ev.antesDepois", { antes: valorLegivel(a.campo, a.valor_antes, t), depois: valorLegivel(a.campo, a.valor_depois, t) }),
        a.autor_nome && t("rhCarreira.ev.porQuem", { nome: a.autor_nome }),
        a.documento_titulo && t("rhCarreira.ev.documentoDeSuporte", { titulo: a.documento_titulo }),
      ]),
    }];
  });
}

function deCargos(cargos: readonly CargoLinha[], nomeDoCargo: ((id: string) => string | null) | undefined, t: Traduzir): Novo[] {
  return cargos.flatMap((c) => {
    const data = soData(c.valido_de);
    if (!data) return [];
    const nome = nomeDoCargo?.(c.cargo_id) ?? t("rhCarreira.ev.cargoSemNome");
    return [{
      id: `cargo:${c.id}`, data, tipo: "cargo" as const, titulo: t("rhCarreira.ev.cargo", { cargo: nome }),
      detalhe: c.motivo ? t("rhCarreira.ev.motivo", { motivo: c.motivo }) : null,
    }];
  });
}

/** Cada versão diz a sua unidade (€/h, €/mês…); uma mudança de periodicidade é «de → para», nunca «igual». */
function deRetribuicoes(versoes: readonly RetribuicaoLinha[], t: Traduzir): Novo[] {
  const ordenadas = [...versoes].filter((v) => soData(v.valido_de)).sort((a, b) => a.valido_de.localeCompare(b.valido_de));
  return ordenadas.map((v, i) => {
    const anterior = i > 0 ? ordenadas[i - 1] : undefined;
    const valor = valorComUnidade(Number(v.valor_base), v.periodicidade, t);
    const igual = anterior !== undefined && Number(anterior.valor_base) === Number(v.valor_base) && (anterior.periodicidade ?? null) === (v.periodicidade ?? null);
    const titulo = !anterior
      ? t("rhCarreira.ev.retribuicaoInicial", { valor })
      : !igual
        ? t("rhCarreira.ev.retribuicaoMudou", { antes: valorComUnidade(Number(anterior.valor_base), anterior.periodicidade, t), depois: valor })
        : t("rhCarreira.ev.retribuicaoIgual", { valor });
    return {
      id: `retribuicao:${v.id}`, data: soData(v.valido_de) as string, tipo: "retribuicao" as const, titulo,
      detalhe: juntar([
        v.origem ? t(`rhCarreira.origem.${v.origem}`) : null,
        typeof v.duodecimos_pct === "number" ? t("rhCarreira.ev.duodecimos", { pct: v.duodecimos_pct }) : null,
      ]),
    };
  });
}

function deAusencias(pedidos: readonly AusenciaLinha[], nomeDoTipo: ((id: string) => string | null) | undefined, locale: string, t: Traduzir): Novo[] {
  return pedidos.flatMap((p) => {
    if (!ESTADOS_AUSENCIA_VISIVEIS.has(p.estado)) return [];
    const inicio = soData(p.data_inicio);
    const fim = soData(p.data_fim) ?? inicio;
    if (!inicio || !fim) return [];
    const tipo = nomeDoTipo?.(p.tipo_id) ?? t("hr.ausencias.tipoDesconhecido");
    return [{
      id: `ausencia:${p.id}`, data: inicio, tipo: "ausencia" as const,
      titulo: t("rhCarreira.ev.ausencia", { tipo, periodo: periodo(inicio, fim) }),
      detalhe: juntar([t("rhCarreira.ev.dias", { dias: diasLegiveis(Number(p.dias_solicitados), locale) }), t(`hr.ausencias.estado.${p.estado}`)]),
      pendente: ESTADOS_AUSENCIA_PENDENTES.has(p.estado),
    }];
  });
}

function deEquipamentos(equipamentos: readonly EquipamentoLinha[], t: Traduzir): Novo[] {
  return equipamentos.flatMap((e) => {
    const eventos: Novo[] = [];
    const entrega = soData(e.entrega);
    const devolucao = soData(e.devolucao);
    if (entrega) {
      eventos.push({
        id: `equipamento:${e.id}:entrega`, data: entrega, tipo: "equipamento",
        titulo: t("rhCarreira.ev.equipamentoEntregue", { descricao: e.descricao }),
        detalhe: devolucao ? null : t("rhCarreira.ev.equipamentoEmUso"),
      });
    }
    if (devolucao) {
      eventos.push({
        id: `equipamento:${e.id}:devolucao`, data: devolucao, tipo: "equipamento",
        titulo: t("rhCarreira.ev.equipamentoDevolvido", { descricao: e.descricao }),
        detalhe: e.estadoDevolucao ? t("rhCarreira.ev.estadoDevolucao", { estado: t(`rhCustos.eq.estadoDevolucao.${e.estadoDevolucao}`) }) : null,
      });
    }
    return eventos;
  });
}

function deDocumentos(documentos: readonly DocumentoLinha[], t: Traduzir): Novo[] {
  return documentos.flatMap((d) => {
    const eventos: Novo[] = [];
    const assinado = diaEmLisboa(d.assinado_em);
    const emitido = diaEmLisboa(d.emitido_em);
    const anulado = diaEmLisboa(d.anulado_em);
    if (assinado) {
      eventos.push({
        id: `documento:${d.id}:assinado`, data: assinado, tipo: "documento", titulo: t("rhCarreira.ev.documentoAssinado", { titulo: d.titulo }),
        detalhe: d.assinatura_origem ? t(`rhCarreira.assinatura.${d.assinatura_origem}`) : null,
      });
    } else if (emitido) {
      eventos.push({ id: `documento:${d.id}:emitido`, data: emitido, tipo: "documento", titulo: t("rhCarreira.ev.documentoEmitido", { titulo: d.titulo }), detalhe: null });
    }
    if (anulado) {
      eventos.push({ id: `documento:${d.id}:anulado`, data: anulado, tipo: "documento", titulo: t("rhCarreira.ev.documentoAnulado", { titulo: d.titulo }), detalhe: null });
    }
    return eventos;
  });
}

/** Os anexos da admissão guardados no mesmo dia são um só acontecimento («Documentos da admissão guardados»). */
function deAnexos(anexos: readonly AnexoLinha[], t: Traduzir): Novo[] {
  const porDia = new Map<string, string[]>();
  for (const a of anexos) {
    const dia = diaEmLisboa(a.promovido_em);
    if (!dia) continue;
    const tipos = porDia.get(dia) ?? [];
    const nome = t(`hr.anexos.tipo.${a.tipo}`);
    if (!tipos.includes(nome)) tipos.push(nome);
    porDia.set(dia, tipos);
  }
  return [...porDia.entries()].map(([dia, tipos]) => ({
    id: `anexo:${dia}`, data: dia, tipo: "anexo" as const, titulo: t("rhCarreira.ev.anexosGuardados"), detalhe: tipos.join(", "),
  }));
}

// -- Montagem -----------------------------------------------------------------------------------------------------------------

/** Os acontecimentos de todas as fontes passadas, do mais recente para o mais antigo. */
export function montarLinhaTempo(e: EntradasLinhaTempo, t: Traduzir): EventoCarreira[] {
  const locale = e.locale ?? "pt-PT";
  const novos: Novo[] = [
    ...(e.admissao ? deAdmissao(e.admissao, t) : []),
    ...(e.vinculos ? deVinculos(e.vinculos, e.hoje, locale, t) : []),
    ...(e.renovacoes ? deRenovacoes(e.renovacoes, t) : []),
    ...(e.alteracoes ? deAlteracoes(e.alteracoes, e.alteracoesSemCargo === true, t) : []),
    ...(e.cargos ? deCargos(e.cargos, e.nomeDoCargo, t) : []),
    ...(e.retribuicoes ? deRetribuicoes(e.retribuicoes, t) : []),
    ...(e.ausencias ? deAusencias(e.ausencias, e.nomeDoTipoAusencia, locale, t) : []),
    ...(e.equipamentos ? deEquipamentos(e.equipamentos, t) : []),
    ...(e.documentos ? deDocumentos(e.documentos, t) : []),
    ...(e.anexos ? deAnexos(e.anexos, t) : []),
  ];
  return novos
    .map(({ pendente, ...ev }) => ({ ...ev, previsto: ev.data > e.hoje || pendente === true }))
    // No mesmo dia, a ordem inversa de TIPOS_EVENTO: a admissão e o contrato ficam por baixo do que se seguiu (como na maquete).
    .sort((a, b) => b.data.localeCompare(a.data) || ORDEM_DO_TIPO[b.tipo] - ORDEM_DO_TIPO[a.tipo] || a.id.localeCompare(b.id));
}

export function filtrarPorGrupo(eventos: readonly EventoCarreira[], grupo: GrupoFiltro): EventoCarreira[] {
  return grupo === "todos" ? [...eventos] : eventos.filter((ev) => GRUPO_DO_TIPO[ev.tipo] === grupo);
}

export function contarPorGrupo(eventos: readonly EventoCarreira[]): Record<GrupoFiltro, number> {
  const contagem: Record<GrupoFiltro, number> = { todos: eventos.length, contratos: 0, cargo: 0, ausencias: 0, equipamentos: 0, documentos: 0 };
  for (const ev of eventos) contagem[GRUPO_DO_TIPO[ev.tipo]] += 1;
  return contagem;
}

export type LinhaDaLinhaTempo = { k: "ano"; ano: string } | { k: "hoje" } | { k: "evento"; evento: EventoCarreira };

/**
 * O que o ecrã desenha, por ordem (como na maquete): o separador de cada ano, os acontecimentos e a marca de «hoje», logo antes
 * do primeiro que já aconteceu (hoje inclusive). Se tudo é previsto, a marca fica no fim; sem acontecimentos, não há marca.
 */
export function linhasDaLinhaTempo(eventos: readonly EventoCarreira[], hoje: string): LinhaDaLinhaTempo[] {
  const linhas: LinhaDaLinhaTempo[] = [];
  let ano: string | null = null;
  let marcou = false;
  for (const evento of eventos) {
    const doEvento = evento.data.slice(0, 4);
    if (doEvento !== ano) {
      linhas.push({ k: "ano", ano: doEvento });
      ano = doEvento;
    }
    if (!marcou && evento.data <= hoje) {
      linhas.push({ k: "hoje" });
      marcou = true;
    }
    linhas.push({ k: "evento", evento });
  }
  if (!marcou && eventos.length > 0) linhas.push({ k: "hoje" });
  return linhas;
}

export interface PontoRetribuicao {
  data: string;
  valor: number;
  periodicidade: string | null;
}

/** Todas as versões (valor base e unidade), do mais antigo para o mais recente: é a tabela do gráfico. */
export function serieRetribuicao(versoes: readonly RetribuicaoLinha[]): PontoRetribuicao[] {
  return versoes
    .flatMap((v) => {
      const data = soData(v.valido_de);
      const valor = Number(v.valor_base);
      return data && Number.isFinite(valor) ? [{ data, valor, periodicidade: v.periodicidade ?? null }] : [];
    })
    .sort((a, b) => a.data.localeCompare(b.data));
}

/**
 * Os pontos que o gráfico desenha: só os da periodicidade em vigor (a da última versão já começada; sem nenhuma, a da
 * primeira futura). Valores de unidades diferentes (€/h e €/mês) não se põem na mesma linha nem se comparam em %.
 */
export function serieDaPeriodicidadeAtual(serie: readonly PontoRetribuicao[], hoje: string): { periodicidade: string | null; pontos: PontoRetribuicao[] } {
  const atual = [...serie].reverse().find((p) => p.data <= hoje) ?? serie[0];
  if (!atual) return { periodicidade: null, pontos: [] };
  return { periodicidade: atual.periodicidade, pontos: serie.filter((p) => p.periodicidade === atual.periodicidade) };
}
