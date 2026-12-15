/**
 * Os 8 passos do «Fecho do mês guiado» (Processamento › Cálculo do mês). SÓ apresentação: as verificações são as do fecho de
 * hoje (`motivoDeBloqueioDoFecho`), pela MESMA ordem e com os MESMOS textos (`rhProcReal.fecho.bloqueio.<codigo>`); os avisos
 * são os que o separador já mostra (`rhProcReal.aviso.*`). Nada aqui decide se o mês fecha: o botão «Fechar o mês» continua
 * a ler o motivo de `motivoDeBloqueioDoFecho` e o `fecharComResultados` do separador.
 *
 * COMO SE SABE O ESTADO DE CADA VERIFICAÇÃO SEM DUPLICAR A REGRA
 * ---------------------------------------------------------------
 * `motivoDeBloqueioDoFecho` devolve só o PRIMEIRO motivo. Para saber o estado de cada verificação chama-se a mesma função com
 * as verificações anteriores dadas como resolvidas: se o motivo que volta é o desta verificação, é ela que bloqueia. Assim a
 * regra (e o número de pessoas de cada texto) é sempre a da função real, nunca uma cópia.
 */
import {
  motivoDeBloqueioDoFecho,
  type ArgsBloqueioDoFecho,
  type MotivoBloqueioDoFecho,
} from "@/components/rh-exemplo/hooks/useProcessamentoResultados";
import { HREF_FILA_DESVIOS } from "@/components/rh-exemplo/processamento/AvisosDeDesvios";
import { HREF_FILA_HORAS_EXTRA } from "@/components/rh-exemplo/processamento/AvisosDeHorasExtra";

export type CodigoBloqueio = MotivoBloqueioDoFecho["codigo"];

/** A ordem das verificações de `motivoDeBloqueioDoFecho` (o teste confere-a contra a função real). */
export const ORDEM_DOS_BLOQUEIOS: readonly CodigoBloqueio[] = [
  "direitos",
  "retribuicoes",
  "codigos",
  "regras",
  "subsidios",
  "vinculos",
  "assiduidade",
  "desvios",
  "horas_extra",
  "calculo",
];

/** Dá uma verificação como resolvida (para a função real passar à seguinte). */
const RESOLVIDA: Record<CodigoBloqueio, (a: ArgsBloqueioDoFecho) => ArgsBloqueioDoFecho> = {
  direitos: (a) => ({ ...a, direitosLidos: true }),
  retribuicoes: (a) => ({ ...a, retribuicoes: "ok" }),
  codigos: (a) => ({ ...a, codigos: "ok" }),
  regras: (a) => ({ ...a, regras: "ok" }),
  subsidios: (a) => ({ ...a, subsidios: "ok" }),
  vinculos: (a) => ({ ...a, vinculos: "ok" }),
  assiduidade: (a) => ({ ...a, assiduidadeIncompleta: () => false }),
  desvios: (a) => ({ ...a, desviosNaoLidos: () => false }),
  horas_extra: (a) => ({ ...a, horasExtraNaoLidas: () => false, horasExtraPendentes: () => 0 }),
  calculo: (a) => ({ ...a, comCalculo: () => true }),
};

/** O motivo de cada verificação, cada uma por si (`null` = passa), pela ordem de `motivoDeBloqueioDoFecho`. */
export function motivosPorVerificacao(args: ArgsBloqueioDoFecho): Map<CodigoBloqueio, MotivoBloqueioDoFecho | null> {
  const motivos = new Map<CodigoBloqueio, MotivoBloqueioDoFecho | null>();
  let resto = args;
  for (const codigo of ORDEM_DOS_BLOQUEIOS) {
    const motivo = motivoDeBloqueioDoFecho(resto);
    motivos.set(codigo, motivo?.codigo === codigo ? motivo : null);
    resto = RESOLVIDA[codigo](resto);
  }
  return motivos;
}

export type EstadoPasso = "ok" | "aviso" | "bloqueio" | "pendente";
export type IdPasso = "periodo" | "leituras" | "assiduidade" | "desvios" | "horas_extra" | "calculo" | "comparar" | "fechar";

export const ORDEM_DOS_PASSOS: readonly IdPasso[] = ["periodo", "leituras", "assiduidade", "desvios", "horas_extra", "calculo", "comparar", "fechar"];

/** Um texto JÁ EXISTENTE nas traduções (`rhProcReal.fecho.bloqueio.*`, `rhProcReal.aviso.*`...), com os seus valores. */
export interface TextoExistente {
  chave: string;
  valores?: Record<string, string>;
}

export interface Verificacao {
  id: string;
  /** Chave do título curto (`rhProcReal.guiado.verif.<id>`). */
  titulo: string;
  estado: EstadoPasso;
  /** O texto de hoje (bloqueio ou aviso); `null` quando está tudo bem. */
  texto: TextoExistente | null;
  /** A fila ou o ecrã existente onde se resolve. */
  resolver?: string;
  /** A leitura pode repetir-se com o «recalcular» que o separador já tem. */
  tentarDeNovo?: boolean;
}

export interface Passo {
  id: IdPasso;
  /** Chave do título (`rhProcReal.guiado.passo.<id>`). */
  titulo: string;
  estado: EstadoPasso;
  verificacoes: Verificacao[];
}

/** Onde se resolve cada leitura da configuração (separador «Configuração» do Processamento salarial). */
export const HREF_CONFIGURACAO = {
  codigos: "/rh-exemplo/processamento-salarial?tab=configuracao&sec=codigos",
  regras: "/rh-exemplo/processamento-salarial?tab=configuracao&sec=regras",
  subsidios: "/rh-exemplo/processamento-salarial?tab=configuracao&sec=subsidios",
} as const;

export interface EntradaPassos {
  /** Os MESMOS argumentos que o separador passa a `motivoDeBloqueioDoFecho`. */
  argsBloqueio: ArgsBloqueioDoFecho;
  /** O período do mês (`null` = ainda por abrir). Abrir é do `FecharReabrirMes`: aqui só se mostra. */
  periodo: { estado: "aberto" | "fechado" } | null;
  /** A releitura dos subsídios decorre (o separador bloqueia com `rhProcReal.fecho.bloqueio.subsidiosAReler`). */
  subsidiosAReler: boolean;
  /** Os avisos que o separador já mostra (não bloqueiam). */
  avisos: {
    diasPorValidar: number;
    assiduidadeIncompleta: number;
    excessoPorDetetar: number;
    horasExtraSemPermissao: number;
    horasExtraEmAusenciaMin: number;
    pessoasSemValor: number;
  };
  /** A comparação com o mês anterior foi marcada como revista neste ecrã (não se grava). */
  comparacaoRevista: boolean;
}

const LEITURAS: readonly CodigoBloqueio[] = ["direitos", "retribuicoes", "codigos", "regras", "subsidios", "vinculos"];

/** Uma leitura ainda a carregar não é um defeito: fica «por concluir» (bloqueia na mesma o botão, com o mesmo texto). */
function aCarregar(codigo: CodigoBloqueio, args: ArgsBloqueioDoFecho): boolean {
  switch (codigo) {
    case "retribuicoes":
      return args.retribuicoes === "a_carregar";
    case "codigos":
      return args.codigos === "a_carregar";
    case "regras":
      return args.regras === "a_carregar";
    case "subsidios":
      return args.subsidios === "a_carregar";
    case "vinculos":
      return args.vinculos === "a_carregar";
    default:
      return false;
  }
}

const RESOLVER_DO_BLOQUEIO: Partial<Record<CodigoBloqueio, string>> = {
  codigos: HREF_CONFIGURACAO.codigos,
  regras: HREF_CONFIGURACAO.regras,
  subsidios: HREF_CONFIGURACAO.subsidios,
  horas_extra: HREF_FILA_HORAS_EXTRA,
};

/** Assiduidade e desvios «Atualize a página e tente de novo»: o separador já tem `calculo.recalcular`, que volta a ler tudo. */
const TENTAR_DE_NOVO: ReadonlySet<CodigoBloqueio> = new Set(["assiduidade", "desvios"]);

function verificacaoDoBloqueio(codigo: CodigoBloqueio, motivo: MotivoBloqueioDoFecho | null, args: ArgsBloqueioDoFecho): Verificacao {
  const base = { id: codigo, titulo: `rhProcReal.guiado.verif.${codigo}` };
  if (!motivo) return { ...base, estado: "ok", texto: null };
  const resolver = RESOLVER_DO_BLOQUEIO[codigo];
  return {
    ...base,
    estado: aCarregar(codigo, args) ? "pendente" : "bloqueio",
    texto: { chave: `rhProcReal.fecho.bloqueio.${codigo}`, ...("n" in motivo ? { valores: { n: String(motivo.n) } } : {}) },
    ...(resolver ? { resolver } : {}),
    ...(TENTAR_DE_NOVO.has(codigo) ? { tentarDeNovo: true } : {}),
  };
}

function aviso(id: string, chave: string, n: number, resolver?: string): Verificacao {
  return {
    id,
    titulo: `rhProcReal.guiado.verif.${id}`,
    estado: "aviso",
    texto: { chave, valores: { n: String(n) } },
    ...(resolver ? { resolver } : {}),
  };
}

/** O estado de um passo: um bloqueio manda; depois o que falta concluir; depois os avisos. */
export function estadoDoPasso(verificacoes: readonly Verificacao[]): EstadoPasso {
  if (verificacoes.some((v) => v.estado === "bloqueio")) return "bloqueio";
  if (verificacoes.some((v) => v.estado === "pendente")) return "pendente";
  if (verificacoes.some((v) => v.estado === "aviso")) return "aviso";
  return "ok";
}

const passo = (id: IdPasso, verificacoes: Verificacao[], estado?: EstadoPasso): Passo => ({
  id,
  titulo: `rhProcReal.guiado.passo.${id}`,
  estado: estado ?? estadoDoPasso(verificacoes),
  verificacoes,
});

export function passosDoFecho(entrada: EntradaPassos): Passo[] {
  const { argsBloqueio, periodo, subsidiosAReler, avisos, comparacaoRevista } = entrada;
  const fechado = periodo?.estado === "fechado";
  const verificacaoPeriodo: Verificacao = !periodo
    ? { id: "periodoPorAbrir", titulo: "rhProcReal.guiado.verif.periodoPorAbrir", estado: "pendente", texto: null }
    : {
        id: fechado ? "periodoFechado" : "periodoAberto",
        titulo: fechado ? "rhProcReal.guiado.verif.periodoFechado" : "rhProcReal.guiado.verif.periodoAberto",
        estado: "ok",
        texto: null,
      };

  // Um período fechado já passou por todas as verificações (a base gravou-o): o que hoje se lê já não conta.
  if (fechado) {
    return ORDEM_DOS_PASSOS.map((id) => passo(id, id === "periodo" ? [verificacaoPeriodo] : [], "ok"));
  }

  const motivos = motivosPorVerificacao(argsBloqueio);
  const doBloqueio = (codigo: CodigoBloqueio) => verificacaoDoBloqueio(codigo, motivos.get(codigo) ?? null, argsBloqueio);

  const leituras: Verificacao[] = [];
  for (const codigo of LEITURAS) {
    leituras.push(doBloqueio(codigo));
    // A releitura dos subsídios (depois de um fecho recusado) fica junto da leitura dos subsídios.
    if (codigo === "subsidios" && subsidiosAReler) {
      leituras.push({
        id: "subsidiosAReler",
        titulo: "rhProcReal.guiado.verif.subsidiosAReler",
        estado: "pendente",
        texto: { chave: "rhProcReal.fecho.bloqueio.subsidiosAReler" },
      });
    }
  }

  const assiduidade = [doBloqueio("assiduidade")];
  // O aviso de hoje (lida só em parte por falta de permissão) só se o bloqueio não o disser já.
  if (assiduidade[0].estado === "ok" && avisos.assiduidadeIncompleta > 0) {
    assiduidade.push(aviso("assiduidadeIncompleta", "rhProcReal.aviso.assiduidadeIncompleta", avisos.assiduidadeIncompleta));
  }

  const desvios = [doBloqueio("desvios")];
  // DECIDIDO: os dias por validar são um AVISO aqui (a base é que recusa o fecho), com «Resolver» para a fila dos desvios.
  if (avisos.diasPorValidar > 0) desvios.push(aviso("diasPorValidar", "rhProcReal.aviso.diasPorValidar", avisos.diasPorValidar, HREF_FILA_DESVIOS));

  const horasExtra = [doBloqueio("horas_extra")];
  if (avisos.excessoPorDetetar > 0) horasExtra.push(aviso("excessoPorDetetar", "rhProcReal.aviso.excessoPorDetetar", avisos.excessoPorDetetar));
  if (avisos.horasExtraSemPermissao > 0) {
    horasExtra.push(aviso("horasExtraSemPermissao", "rhProcReal.aviso.horasExtraSemPermissao", avisos.horasExtraSemPermissao));
  }
  if (avisos.horasExtraEmAusenciaMin > 0) {
    horasExtra.push(aviso("horasExtraEmAusencia", "rhProcReal.aviso.horasExtraEmAusencia", avisos.horasExtraEmAusenciaMin));
  }

  const calculo = [doBloqueio("calculo")];
  if (avisos.pessoasSemValor > 0) calculo.push(aviso("semValor", "rhProcReal.totalSemValor", avisos.pessoasSemValor));

  return [
    passo("periodo", [verificacaoPeriodo]),
    passo("leituras", leituras),
    passo("assiduidade", assiduidade),
    passo("desvios", desvios),
    passo("horas_extra", horasExtra),
    passo("calculo", calculo),
    // Comparar nunca bloqueia: fica «por concluir» até se marcar como revista (só neste ecrã).
    passo("comparar", [], comparacaoRevista ? "ok" : "pendente"),
    passo("fechar", [], "pendente"),
  ];
}

/** Os passos concluídos e o total, para a barra de progresso. */
export function progressoDoFecho(passos: readonly Passo[]): { ok: number; total: number; bloqueios: number; pendentes: number } {
  return {
    ok: passos.filter((p) => p.estado === "ok").length,
    total: passos.length,
    bloqueios: passos.filter((p) => p.estado === "bloqueio").length,
    // Leituras por concluir antes de fechar (comparar e fechar não contam: não impedem o botão).
    pendentes: passos.filter((p) => p.estado === "pendente" && p.id !== "comparar" && p.id !== "fechar").length,
  };
}
