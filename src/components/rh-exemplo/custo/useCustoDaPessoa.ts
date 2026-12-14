/**
 * O custo no mes escolhido, para o ecra: a retribuicao vem do processamento salarial real (a mesma conta da «Visao
 * geral»), os valores avulsos sao os lancamentos MANUAIS desse periodo (da base; km e ajudas ja estao na retribuicao), o tipo de contrato e as horas por
 * semana vem dos vinculos da base, e os equipamentos, as taxas e as excecoes tambem vem da base (hooks `useDadosCusto`).
 *
 * MES FECHADO: as horas (planeadas e realizadas) e a retribuicao sem pontuais sao as GRAVADAS no fecho do periodo
 * (`useProcessamentoResultados`) e o calculo vivo desse mes nao se monta. Sem linha gravada para a pessoa (ou periodo fechado
 * antes do registo, sem permissao, com erro) o ecra avisa («Sem valores gravados no fecho») e nunca recalcula. Equipamentos,
 * taxas, excecoes e banco de horas continuam vivos. Periodo aberto ou sem periodo: tudo vivo, como sempre.
 *
 * COMISSAO comercial (`useComissoesDoMes`, a mesma leitura no modulo e na ficha): os lancamentos com o codigo da regra saem
 * dos avulsos e somam-se como comissao confirmada; sem eles conta a calculada (fora do total num mes fechado). Ver `comissaoCusto.ts`.
 */
import { useMemo } from "react";
import { useCargos } from "@/components/rh-exemplo/hooks/useCargos";
import { useCompany } from "@/components/rh-exemplo/hooks/useCompany";
import { useFiliaisDaArvore } from "@/components/rh-exemplo/hooks/useFiliaisDaArvore";
import { useLocaisTrabalho } from "@/components/rh-exemplo/hooks/useLocaisTrabalho";
import { usePessoaVinculoHoras } from "@/components/rh-exemplo/hooks/usePessoaVinculoHoras";
import { usePessoasVinculosVigentes, vinculoDoMes } from "@/components/rh-exemplo/hooks/usePessoasVinculosVigentes";
import { useProcessamentoResultados } from "@/components/rh-exemplo/hooks/useProcessamentoResultados";
import { decomposicaoDoResultado, type DecomposicaoRetribuicao } from "@/components/rh-exemplo/lib/contasDoMes";
import type { HrCargoPeriodo } from "@/components/rh-exemplo/lib/cargosPeriodos";
import type { LinhaCusto, PessoaParaCusto } from "@/components/rh-exemplo/lib/custoOrganizacao";
import { useCalculoRealDaPessoa, useCalculoRealDoMes } from "@/components/rh-exemplo/processamento/useCalculoReal";
import type { Pessoa } from "@/components/rh-exemplo/tipos";
import { versaoEstimadaPeloCargo, type EstimativaCargo } from "@/components/rh-exemplo/lib/estimativaCusto";
import type { RetribuicaoVigenteLinha } from "@/components/rh-exemplo/hooks/useRetribuicoesVigentesDaOrganizacao";
import type { ResultadoCalculoReal } from "@/components/rh-exemplo/processamento/calculoReal";
import { custoDaPessoa, linhasDaOrganizacao, type CustoDaPessoa } from "./custoLido";
import { pessoaDaLinhaGravada, valoresDoFecho } from "./custoFechado";
import {
  acoesDosLancamentos,
  avulsosDosLancamentos,
  avulsosDaPessoa,
  retribuicaoSemPontuais,
  type AcoesLancamentos,
} from "./lancamentosCusto";
import { estimativaDaPessoa, horasContratuaisNoMes, pessoaParaCusto, SEM_CATALOGOS } from "./pessoaParaCusto";
import { useDadosCusto } from "./useDadosCusto";
import { comissaoDaPessoa, type ComissaoDaPessoa } from "./comissaoCusto";
import { useComissoesDoMes } from "./useComissoesDoMes";

export type { CustoDaPessoa } from "./custoLido";

const SEM_PERIODOS: readonly HrCargoPeriodo[] = [];

/** A estimativa pelo cargo; se os periodos dos cargos nao se leram, nao se sabe se ha salario: nem se estima nem se diz «sem periodo». */
function estimativaDoMes(pessoa: Pessoa, cargos: Parameters<typeof estimativaDaPessoa>[1], periodos: readonly HrCargoPeriodo[], mes: string, periodosError: boolean): EstimativaCargo {
  return periodosError ? { estado: "sem", razao: "erro_periodos" } : estimativaDaPessoa(pessoa, cargos, periodos, mes);
}

/**
 * Quem NAO tem nenhuma retribuicao (`valorBase === null`) e tem estimativa pelo cargo: o custo vem do MESMO motor do
 * processamento com a versao estimada (salario do cargo + IHT, subsidio de alimentacao, ... pelas regras da organizacao).
 * `calcular` e o `calcularEstimadoSemRetribuicao` do calculo real; ausente, ou sem resultado, fica a estimativa so pelo salario.
 * Nunca muda o resultado real (o processamento): so o que os Custos mostram.
 */
function calculoEstimadoDe(
  real: ResultadoCalculoReal,
  estimativa: EstimativaCargo | undefined,
  pessoaId: string,
  mes: string,
  calcular: ((versao: RetribuicaoVigenteLinha) => ResultadoCalculoReal | null) | undefined,
): DadosCalculoEstimado | undefined {
  if (real.valorBase !== null || estimativa?.estado !== "estimado" || !calcular) return undefined;
  const r = calcular(versaoEstimadaPeloCargo(pessoaId, estimativa, mes));
  return r ? { retribuicaoMes: retribuicaoSemPontuais(r), decomposicao: decomposicaoDoResultado(r.resultado) } : undefined;
}

type DadosCalculoEstimado = { retribuicaoMes: number | null; decomposicao: DecomposicaoRetribuicao | null };

/** AAAA-MM -> [ano, mes]. */
export const dividirMes = (mes: string): [number, number] => {
  const [ano, m] = mes.split("-").map(Number);
  return [ano || 0, m || 1];
};

export interface CustoLidoDaPessoa {
  /** `null` enquanto carrega, ou quando a retribuicao ou os dados da base nao se podem ler (ver as outras marcas). */
  custo: CustoDaPessoa | null;
  aCarregar: boolean;
  /** Sem permissao para ver retribuicoes: o custo nao se calcula. */
  retribuicaoRecusada: boolean;
  /** O texto traduzido da falha ao ler equipamentos, taxas ou excecoes; `null` quando correu bem. */
  erroBase: string | null;
  /** Pode atribuir, devolver, alterar a conta e guardar taxas (`hr.pessoas.retribuicao.edit`). */
  podeEditar: boolean;
  /** A assiduidade do mes so se leu em parte por falta de permissao. */
  incompleta: boolean;
  /** Registar e anular valores avulsos (lancamentos pontuais do periodo do mes). */
  lancamentos: AcoesLancamentos;
  /** O periodo do mes esta fechado: horas e retribuicao sao as gravadas no fecho. */
  fechado: boolean;
  /** Mes fechado sem valores gravados para esta pessoa: o ecra avisa e nao recalcula. */
  semValoresGravados: boolean;
  /** As comissoes nao se leram (falha que nao e «funcao em falta» nem recusa): o custo segue sem elas e o ecra avisa. */
  erroComissoes: string | null;
}

export function useCustoDaPessoa(pessoa: Pessoa, mes: string): CustoLidoDaPessoa {
  const [ano, m] = dividirMes(mes);
  const { activeCompany } = useCompany();
  const calculo = useCalculoRealDaPessoa(pessoa.id, ano, m, { congelarSeFechado: true });
  // O salario do cargo, so para a ESTIMATIVA de quem nao tem retribuicao (mes vivo); nunca entra no calculo real.
  const { cargos, periodos: periodosCargo = SEM_PERIODOS, periodosLoading = false, periodosError = false } = useCargos();
  const horas = usePessoaVinculoHoras(pessoa.id, activeCompany.id);
  const base = useDadosCusto(pessoa.id);
  const { dados } = calculo;
  const periodo = dados.periodoHook.periodo;
  const fechado = periodo?.estado === "fechado";
  const gravados = useProcessamentoResultados(periodo?.id, fechado);
  // Num mes fechado o calculo vivo nem se le: o `resultado` so existe no periodo aberto (ou sem periodo).
  const resultado = fechado ? null : calculo.resultado;
  // So para a estimativa de quem nao tem retribuicao (mes vivo): o mesmo motor com a versao do cargo; o `resultado` real nao muda.
  const calcularEstimado = fechado ? undefined : calculo.calcularEstimadoSemRetribuicao;
  const valores = useMemo(() => (fechado ? valoresDoFecho(gravados.porPessoa.get(pessoa.id)) : null), [fechado, gravados.porPessoa, pessoa.id]);
  const gravadosACarregar = fechado && gravados.estado === "a_carregar";
  const semValoresGravados = fechado && !gravadosACarregar && valores === null;
  const retribuicaoRecusada = calculo.retribuicaoRecusada || base.semPermissao;
  const dadosBase = base.dados;
  const lancamentosDaPessoa = dados.lancamentosPorPessoa.get(pessoa.id);
  const comissoes = useComissoesDoMes(mes, pessoa.id);
  const dadosComissoes = comissoes.dados;

  const custo = useMemo(() => {
    if (retribuicaoRecusada || !dadosBase) return null;
    const codigoComissao = dadosComissoes?.codigo?.id ?? null;
    const avulsos = avulsosDaPessoa(lancamentosDaPessoa, mes, codigoComissao);
    const comissao = comissaoDaPessoa(dadosComissoes, pessoa.id, fechado, lancamentosDaPessoa ?? []);
    // O seguro e do cargo: o catalogo de cargos entra para o seguro (e a decomposicao da retribuicao) chegar a conta.
    const catalogos = { ...SEM_CATALOGOS, cargos };
    if (fechado) {
      if (gravadosACarregar) return null;
      // Sem linha gravada: sem retribuicao e sem horas (nunca recalculadas); o custo fica «sem valor» e o ecra avisa.
      const dadosDoMes = { retribuicaoMes: valores?.retribuicaoMes ?? null, planeadoMinutos: valores?.planeadoMinutos ?? 0, horasContratuais: horasContratuaisNoMes(horas.versoes, mes), decomposicao: valores?.decomposicao ?? null };
      return custoDaPessoa(pessoaParaCusto(pessoa, catalogos, dadosDoMes, mes), mes, valores ? valores.realizadoMinutos / 60 : null, dadosBase, avulsos, comissao);
    }
    if (!resultado) return null;
    // Enquanto os periodos dos cargos carregam nao se diz nada (nem a razao).
    const estimativa = periodosLoading ? undefined : estimativaDoMes(pessoa, cargos, periodosCargo, mes, periodosError);
    const dadosDoMes = {
      retribuicaoMes: retribuicaoSemPontuais(resultado),
      estimativa,
      calculoEstimado: calculoEstimadoDe(resultado, estimativa, pessoa.id, mes, calcularEstimado),
      planeadoMinutos: resultado.totais.planeadoMinutos,
      horasContratuais: horasContratuaisNoMes(horas.versoes, mes),
      decomposicao: decomposicaoDoResultado(resultado.resultado),
    };
    return custoDaPessoa(pessoaParaCusto(pessoa, catalogos, dadosDoMes, mes), mes, resultado.totais.realizadoMinutos / 60, dadosBase, avulsos, comissao);
  }, [pessoa, mes, fechado, gravadosACarregar, valores, resultado, calcularEstimado, retribuicaoRecusada, lancamentosDaPessoa, horas.versoes, dadosBase, cargos, periodosCargo, periodosLoading, periodosError, dadosComissoes]);

  return {
    custo,
    aCarregar: calculo.aCarregar || horas.loading || gravadosACarregar || (!fechado && periodosLoading) || (!retribuicaoRecusada && (base.aCarregar || comissoes.aCarregar)),
    retribuicaoRecusada,
    erroBase: base.erro,
    podeEditar: base.podeEditar,
    incompleta: calculo.incompleta,
    lancamentos: acoesDosLancamentos(dados),
    fechado,
    semValoresGravados,
    erroComissoes: comissoes.erro,
  };
}

/** O custo de todas as pessoas activas no mes, para o modulo «Custos». Quem ainda nao tem assiduidade lida fica de fora. */
export function useCustoDaOrganizacao(mes: string) {
  const [ano, m] = dividirMes(mes);
  const calculo = useCalculoRealDoMes(ano, m);
  const { locais } = useLocaisTrabalho();
  const { filiais } = useFiliaisDaArvore();
  const { cargos, periodos: periodosCargo = SEM_PERIODOS, periodosLoading = false, periodosError = false } = useCargos();
  const vinculosHook = usePessoasVinculosVigentes();
  const base = useDadosCusto(null);
  const dadosBase = base.dados;
  const { pessoasActivas, todasAsPessoas, lancamentosPorPessoa } = calculo;
  const periodo = calculo.periodoHook.periodo;
  const fechado = periodo?.estado === "fechado";
  const gravados = useProcessamentoResultados(periodo?.id, fechado);
  const gravadosACarregar = fechado && gravados.estado === "a_carregar";
  const gravadosFalhou = fechado && (gravados.estado === "erro" || gravados.estado === "recusado");
  // Os resultados vivos so se leem no periodo aberto; fechado nunca se montam (e as dependencias do useMemo ficam estaticas).
  const resultadosVivos = fechado ? null : calculo.resultados;
  // So para a estimativa de quem nao tem retribuicao: o mesmo motor com a versao do cargo; `calculo.resultados` nao muda.
  const calcularEstimado = fechado ? undefined : calculo.calcularEstimadoSemRetribuicao;
  // Fechado, mas sem nada gravado que se possa usar (fechado antes do registo, sem permissao ou com erro): o ecra avisa.
  const semValoresGravados = fechado && !gravadosACarregar && (gravados.estado !== "ok" || gravados.antesDoRegisto);
  const retribuicaoRecusada = calculo.retribuicoesHook.recusado || base.semPermissao;
  const { vinculos } = vinculosHook;
  const comissoesHook = useComissoesDoMes(mes);
  const dadosComissoes = comissoesHook.dados;
  const codigoComissao = dadosComissoes?.codigo?.id ?? null;

  const avulsosReais = useMemo(() => avulsosDosLancamentos(lancamentosPorPessoa, mes, codigoComissao), [lancamentosPorPessoa, mes, codigoComissao]);
  /** A comissao de cada pessoa com comissao (a mesma conta da ficha: `comissaoDaPessoa` com os lancamentos do periodo). */
  const comissoes = useMemo(() => {
    const mapa = new Map<string, ComissaoDaPessoa>();
    if (!dadosComissoes || retribuicaoRecusada) return mapa;
    const ids = new Set<string>([...dadosComissoes.pessoas.map((p) => p.pessoa_id), ...lancamentosPorPessoa.keys()]);
    for (const id of ids) {
      const c = comissaoDaPessoa(dadosComissoes, id, fechado, lancamentosPorPessoa.get(id) ?? []);
      if (c) mapa.set(id, c);
    }
    return mapa;
  }, [dadosComissoes, retribuicaoRecusada, lancamentosPorPessoa, fechado]);
  const avulsosPorPessoa = useMemo(() => {
    const mapa = new Map<string, ReturnType<typeof avulsosDosLancamentos>>();
    for (const a of avulsosReais) mapa.set(a.pessoaId, [...(mapa.get(a.pessoaId) ?? []), a]);
    return mapa;
  }, [avulsosReais]);

  const linhas = useMemo<LinhaCusto[]>(() => {
    // Sem os dados da base (a carregar, falha ou sem permissao) nao ha linhas: nunca se calcula com valores de exemplo.
    if (!dadosBase) return [];
    const catalogos = { locais, filiais, cargos };
    const dadosDe = (pessoaId: string, planeadoMinutos: number, retribuicaoMes: number | null, estimativa?: EstimativaCargo, decomposicao?: DecomposicaoRetribuicao | null, calculoEstimado?: DadosCalculoEstimado) => {
      const vinculo = vinculoDoMes(vinculos.get(pessoaId), mes);
      return {
        retribuicaoMes: retribuicaoRecusada ? null : retribuicaoMes,
        estimativa: retribuicaoRecusada ? undefined : estimativa,
        calculoEstimado: retribuicaoRecusada ? undefined : calculoEstimado,
        planeadoMinutos,
        tipoContrato: vinculo?.tipoContrato ?? null,
        horasContratuais: vinculo?.horasSemanais ?? null,
        decomposicao: retribuicaoRecusada ? null : decomposicao,
      };
    };
    if (fechado) {
      // Mes fechado: as linhas vem do gravado, tambem de quem saiu depois do fecho. O calculo vivo nem se le.
      if (gravadosACarregar) return [];
      const nomes = new Map((todasAsPessoas ?? pessoasActivas).map((p) => [p.id, p]));
      const horasRealizadas = new Map<string, number>();
      const pessoas: PessoaParaCusto[] = [];
      for (const [id, linha] of gravados.porPessoa) {
        const valores = valoresDoFecho(linha);
        const pessoa = nomes.get(id) ?? pessoaDaLinhaGravada(linha);
        if (valores) horasRealizadas.set(id, valores.realizadoMinutos / 60);
        pessoas.push({ ...pessoaParaCusto(pessoa, catalogos, dadosDe(id, valores?.planeadoMinutos ?? 0, valores?.retribuicaoMes ?? null, undefined, valores?.decomposicao), mes), semValoresGravados: valores === null });
      }
      // As pessoas activas sem linha gravada aparecem com o aviso, nunca com um valor recalculado.
      for (const pessoa of pessoasActivas) {
        if (gravados.porPessoa.has(pessoa.id)) continue;
        pessoas.push({ ...pessoaParaCusto(pessoa, catalogos, dadosDe(pessoa.id, 0, null), mes), semValoresGravados: true });
      }
      return linhasDaOrganizacao(mes, pessoas, dadosBase, avulsosReais, horasRealizadas, comissoes);
    }
    const pessoas = pessoasActivas.flatMap((pessoa) => {
      const r = resultadosVivos?.get(pessoa.id);
      if (!r) return [];
      const estimativa = periodosLoading ? undefined : estimativaDoMes(pessoa, cargos, periodosCargo, mes, periodosError);
      const calcularDaPessoa = calcularEstimado ? (versao: RetribuicaoVigenteLinha) => calcularEstimado(pessoa.id, versao) : undefined;
      const calculoEstimado = retribuicaoRecusada ? undefined : calculoEstimadoDe(r, estimativa, pessoa.id, mes, calcularDaPessoa);
      return [pessoaParaCusto(pessoa, catalogos, dadosDe(pessoa.id, r.totais.planeadoMinutos, retribuicaoSemPontuais(r), estimativa, decomposicaoDoResultado(r.resultado), calculoEstimado), mes)];
    });
    return linhasDaOrganizacao(mes, pessoas, dadosBase, avulsosReais, undefined, comissoes);
  }, [mes, fechado, gravadosACarregar, gravados.porPessoa, pessoasActivas, todasAsPessoas, resultadosVivos, calcularEstimado, retribuicaoRecusada, locais, filiais, cargos, periodosCargo, periodosLoading, periodosError, vinculos, avulsosReais, dadosBase, comissoes]);

  return {
    linhas,
    /** Os dados da base ainda nao chegaram (equipamentos, taxas, excecoes), ou, num mes vivo, os periodos dos cargos (o total nao salta). */
    baseACarregar: !base.semPermissao && (base.aCarregar || comissoesHook.aCarregar || (!fechado && periodosLoading)),
    /** Ha dados da base (mesmo antigos): se uma releitura falhar, mostram-se com o aviso de erro em vez de esconder tudo. */
    baseTemDados: dadosBase !== null,
    erroBase: base.erro,
    semPermissaoCusto: base.semPermissao,
    podeEditar: base.podeEditar,
    calculo,
    ano,
    mesNum: m,
    vinculosHook,
    avulsosPorPessoa,
    lancamentos: acoesDosLancamentos(calculo),
    /** O periodo do mes esta fechado: horas e retribuicao sao as gravadas no fecho e o calculo vivo nao se monta. */
    fechado,
    /** Mes fechado sem valores gravados utilizaveis: o ecra avisa em vez de mostrar custos recalculados. */
    semValoresGravados,
    /** Mes fechado a ler os valores gravados. */
    gravadosACarregar,
    /** Mes fechado cujo gravado deu erro ou foi recusado: o ecra oferece «Tentar de novo». */
    gravadosFalhou,
    /** Volta a ler os valores gravados (o do hook dos gravados). */
    recarregarGravados: gravados.recarregar,
    /** As comissoes nao se leram (falha real): o custo segue sem elas e o ecra avisa. */
    erroComissoes: comissoesHook.erro,
  };
}
