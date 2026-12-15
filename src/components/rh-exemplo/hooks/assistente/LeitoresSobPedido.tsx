/**
 * Assistente do RH · os cálculos que só os hooks dos ecrãs sabem fazer, montados SÓ quando o modelo os pede.
 *
 * PORQUÊ COMPONENTES
 * ------------------
 * A fila de assiduidade, os custos do mês e as verificações do fecho saem de hooks (react-query, cálculo do mês pessoa a
 * pessoa com a recolha de assiduidade). Para dar o MESMO número que o ecrã, o assistente monta esses hooks num componente
 * invisível quando a ferramenta é pedida, espera que acabem de ler e desmonta-os. É o padrão do «Custo por equipa» do
 * organograma (`MotorCustoOrganograma`): nada se lê enquanto ninguém pergunta.
 *
 * TEMPO MÁXIMO
 * ------------
 * O cálculo do mês pode demorar numa organização grande. Passado `TEMPO_MAXIMO_MS` responde-se com o que já se sabe e com
 * a nota de que o cálculo não acabou (nunca com um número parcial a passar por total).
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useFilaDeTrabalho } from "@/hooks/useFilaDeTrabalho";
import { contagemPorTipo } from "@/lib/hr/filaDeTrabalho";
import { useCustoDaOrganizacao } from "@/components/rh-exemplo/custo/useCustoDaPessoa";
import { SEM_FILTRO, filtrarLinhas, totaisDaOrganizacao, type LinhaCusto } from "@/components/rh-exemplo/lib/custoOrganizacao";
import { RecolhaDeAssiduidade, useCalculoRealDoMes } from "@/components/rh-exemplo/processamento/useCalculoReal";
import { usePessoasObrigatoriasDoFecho, useProcessamentoResultados, type ArgsBloqueioDoFecho } from "@/components/rh-exemplo/hooks/useProcessamentoResultados";
import { motivosPorVerificacao, HREF_CONFIGURACAO, type CodigoBloqueio } from "@/components/rh-exemplo/fluxosC/fecho/passosDoFecho";
import { CAMINHOS_RH } from "@/components/rh-exemplo/assistente/rotas";
import { useTranslation } from "@/hooks/useTranslation";
import { nomeContem, type LeitoresSobPedido, type PedidoCusto, type PedidoFecho } from "./ferramentasRh";

export const TEMPO_MAXIMO_MS = 90_000;

type Concluir = (valor: unknown) => void;
interface PropsLeitor {
  aoAtualizar: (parcial: unknown) => void;
  aoConcluir: Concluir;
}

/* ------------------------------------------------------------------ fila de assiduidade */
export function LeitorFila({ aoAtualizar, aoConcluir }: PropsLeitor) {
  const fila = useFilaDeTrabalho();
  useEffect(() => {
    if (fila.aCarregar) {
      aoAtualizar({ a_ler: true });
      return;
    }
    const c = contagemPorTipo(fila.itens);
    const naoLidas = Object.entries(fila.fontes).filter(([, e]) => e !== "ok").map(([f, e]) => ({ fonte: f, estado: e }));
    aoConcluir({
      horas_extra_por_decidir: c.hora_extra,
      ...(fila.horasExtra.total > fila.horasExtra.lidas ? { horas_extra_total: fila.horasExtra.total, horas_extra_cortadas: true } : {}),
      justificacoes_por_decidir: c.justificacao,
      alertas_do_fim_do_dia: c.alerta,
      desvios_por_validar: c.desvio_a_validar,
      periodo_da_folha: fila.periodo,
      ...(naoLidas.length ? { fontes_nao_lidas: naoLidas, aviso: "Uma fonte não leu bem: as contagens dessa fonte podem estar incompletas (não é «zero»)." } : {}),
      regra: "Horas extra por decidir e desvios por validar seguram o «Fechar o mês» do Processamento.",
      links: [
        { rotulo: "Fila: horas extra", href: CAMINHOS_RH.filaHorasExtra },
        { rotulo: "Fila: desvios por validar", href: CAMINHOS_RH.filaDesvios },
        { rotulo: "Fila: justificações", href: CAMINHOS_RH.filaJustificacoes },
        { rotulo: "Fila: alertas", href: CAMINHOS_RH.filaAlertas },
      ],
    });
  }, [fila.aCarregar, fila.itens, fila.fontes, fila.horasExtra, fila.periodo, aoAtualizar, aoConcluir]);
  return null;
}

/* ------------------------------------------------------------------ custo do mês (o motor dos Custos) */
const totalOuNada = (linhas: readonly LinhaCusto[]) => (linhas.some((l) => l.total !== null) ? Math.round(totaisDaOrganizacao(linhas).total * 100) / 100 : null);

/** As contas do custo sobre as linhas do motor dos Custos (puras, para os testes). */
export function respostaDoCusto(linhas: readonly LinhaCusto[], pedido: PedidoCusto, extra: { fechado: boolean; pendentes: number; semValoresGravados: boolean }) {
  const totais = totaisDaOrganizacao(linhas);
  const base = {
    mes: pedido.mes,
    mes_fechado: extra.fechado,
    ...(extra.pendentes > 0 ? { pessoas_ainda_a_calcular: extra.pendentes, aviso: "O cálculo de algumas pessoas não acabou: o total pode subir." } : {}),
    ...(extra.semValoresGravados ? { aviso_fecho: "Mês fechado sem valores gravados utilizáveis: o ecrã Custos avisa o mesmo." } : {}),
    links: [{ rotulo: "Custos", href: CAMINHOS_RH.custos }],
    regra: "O mesmo número do ecrã Custos (custo para a empresa: retribuição, encargos, seguro, provisões, avulsos, comissões e equipamentos).",
  };
  if (pedido.pessoa) {
    const achadas = linhas.filter((l) => nomeContem(l.nome, pedido.pessoa as string));
    if (achadas.length === 0) return { ...base, pessoa: pedido.pessoa, encontrada: false };
    if (achadas.length > 5) return { ...base, pessoa: pedido.pessoa, ambiguo: true, nomes: achadas.slice(0, 10).map((l) => l.nome) };
    return {
      ...base,
      pessoas: achadas.map((l) => ({
        pessoa: l.nome,
        centro: l.centro,
        custo_total: l.total === null ? null : Math.round(l.total * 100) / 100,
        ...(l.total === null ? { sem_valor: "sem retribuição registada" } : {}),
        ...(l.estimadoPeloCargo ? { estimado_pelo_cargo: true } : {}),
      })),
    };
  }
  if (pedido.local) {
    const centros = new Map<string, string>();
    const filiais = new Map<string, string>();
    for (const l of linhas) {
      if (l.centroId && l.centro) centros.set(l.centroId, l.centro);
      if (l.filialId && l.filial) filiais.set(l.filialId, l.filial);
    }
    const procura = pedido.local;
    const exato = (nome: string) => nome.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase() === procura.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    const candidatos = [
      ...[...filiais].filter(([, n]) => nomeContem(n, procura)).map(([id, n]) => ({ chave: `f:${id}`, nome: n, tipo: "filial" as const })),
      ...[...centros].filter(([, n]) => nomeContem(n, procura)).map(([id, n]) => ({ chave: `l:${id}`, nome: n, tipo: "centro" as const })),
    ];
    const escolhidos = candidatos.some((c) => exato(c.nome)) ? candidatos.filter((c) => exato(c.nome)) : candidatos;
    if (escolhidos.length === 0) {
      return { ...base, local: procura, encontrado: false, locais_com_custo: [...new Set([...filiais.values(), ...centros.values()])].slice(0, 30) };
    }
    return {
      ...base,
      locais: escolhidos.slice(0, 8).map((c) => {
        const doLocal = filtrarLinhas(linhas, { texto: "", contrato: SEM_FILTRO, local: c.chave });
        const t = totaisDaOrganizacao(doLocal);
        const porCentro =
          c.tipo === "filial"
            ? [...new Map(doLocal.filter((l) => l.centroId).map((l) => [l.centroId as string, l.centro ?? "?"])).entries()].map(([id, nome]) => {
                const doCentro = filtrarLinhas(doLocal, { texto: "", contrato: SEM_FILTRO, local: `l:${id}` });
                return { centro: nome, custo_total: totalOuNada(doCentro), pessoas: doCentro.length };
              })
            : undefined;
        return {
          tipo: c.tipo,
          nome: c.nome,
          custo_total: totalOuNada(doLocal),
          pessoas: t.pessoas,
          sem_retribuicao: t.semValor,
          estimados_pelo_cargo: t.estimados,
          ...(porCentro ? { por_centro: porCentro } : {}),
        };
      }),
    };
  }
  return {
    ...base,
    custo_total: totalOuNada(linhas),
    pessoas: totais.pessoas,
    sem_retribuicao: totais.semValor,
    estimados_pelo_cargo: totais.estimados,
    composicao: {
      retribuicao: Math.round(totais.retribuicao * 100) / 100,
      encargos: Math.round(totais.encargos * 100) / 100,
      seguro: Math.round(totais.seguro * 100) / 100,
      provisao: Math.round(totais.provisao * 100) / 100,
      avulsos: Math.round(totais.avulsos * 100) / 100,
      comissao: Math.round(totais.comissao * 100) / 100,
      equipamentos: Math.round(totais.equipamentos * 100) / 100,
    },
  };
}

export function LeitorCusto({ pedido, aoAtualizar, aoConcluir }: PropsLeitor & { pedido: PedidoCusto }) {
  const org = useCustoDaOrganizacao(pedido.mes);
  const { linhas, calculo, ano, mesNum, fechado, semPermissaoCusto, baseACarregar, baseTemDados, erroBase, gravadosACarregar, semValoresGravados } = org;
  useEffect(() => {
    if (semPermissaoCusto) {
      aoConcluir({ sem_permissao: true, nota: "A base recusou os dados dos Custos a este perfil. Não dou valor nenhum." });
      return;
    }
    if ((erroBase !== null && !baseTemDados) || calculo.pessoasErro) {
      aoConcluir({ erro: "Não consegui ler os dados dos Custos agora (falha de leitura). Não é «zero»." });
      return;
    }
    const aCarregar = baseACarregar || gravadosACarregar || calculo.pessoasACarregar || calculo.aCarregar;
    const pendentes = fechado ? 0 : calculo.pendentes;
    if (aCarregar) {
      aoAtualizar({ a_calcular: true, nota: "O cálculo do mês ainda não tinha acabado." });
      return;
    }
    const resposta = respostaDoCusto(linhas, pedido, { fechado, pendentes, semValoresGravados });
    if (pendentes > 0) aoAtualizar(resposta);
    else aoConcluir(resposta);
  }, [semPermissaoCusto, erroBase, baseTemDados, calculo.pessoasErro, baseACarregar, gravadosACarregar, calculo.pessoasACarregar, calculo.aCarregar, calculo.pendentes, fechado, linhas, pedido, semValoresGravados, aoAtualizar, aoConcluir]);
  // Como nos Custos: num mês fechado leem-se os valores gravados e a recolha viva nem se monta.
  return !fechado && !semPermissaoCusto ? <RecolhaDeAssiduidade calculo={calculo} ano={ano} mes={mesNum} /> : null;
}

/* ------------------------------------------------------------------ estado do fecho (as verificações do «Fechar o mês») */
const RESOLVER: Partial<Record<CodigoBloqueio, string>> = {
  codigos: HREF_CONFIGURACAO.codigos,
  regras: HREF_CONFIGURACAO.regras,
  subsidios: HREF_CONFIGURACAO.subsidios,
  horas_extra: CAMINHOS_RH.filaHorasExtra,
  desvios: CAMINHOS_RH.filaDesvios,
};

export function LeitorFecho({ pedido, aoAtualizar, aoConcluir }: PropsLeitor & { pedido: PedidoFecho }) {
  const { t } = useTranslation();
  const calculo = useCalculoRealDoMes(pedido.ano, pedido.mes);
  const { periodoHook, retribuicoesHook, resultados, pessoasActivas } = calculo;
  const { periodo } = periodoHook;
  const fechado = periodo?.estado === "fechado";
  const idsActivas = useMemo(() => pessoasActivas.map((p) => p.id), [pessoasActivas]);
  const { obrigatorias, estado: estadoVinculos } = usePessoasObrigatoriasDoFecho(idsActivas, calculo.intervalo.de, calculo.intervalo.ate);
  // Lido só para respeitar a mesma ordem de leituras do separador (um mês fechado lê o gravado).
  useProcessamentoResultados(periodo?.id, fechado);
  const mes = `${pedido.ano}-${String(pedido.mes).padStart(2, "0")}`;
  const links = [{ rotulo: "Processamento › Cálculo do mês", href: CAMINHOS_RH.calculoDoMes }];

  useEffect(() => {
    if (periodoHook.loading) return aoAtualizar({ a_ler: true });
    if (periodoHook.recusado) return aoConcluir({ sem_permissao: true, nota: "A base recusou o período de processamento a este perfil." });
    if (!periodo) return aoConcluir({ mes, estado: "por_abrir", nota: "O período deste mês ainda não foi aberto; abre-se no Cálculo do mês.", links });
    if (fechado) return aoConcluir({ mes, estado: "fechado", fechado_em: periodo.fechado_em?.slice(0, 10) ?? null, nota: "Mês fechado: não se reabre.", links });
    // Os MESMOS argumentos que o separador «Cálculo do mês» passa a motivoDeBloqueioDoFecho (ProcessamentoFluxoTab).
    const args: ArgsBloqueioDoFecho = {
      direitosLidos: calculo.direitosLidos,
      retribuicoes: retribuicoesHook.estado,
      codigos: calculo.codigosEstado,
      regras: calculo.regrasHook.isLoading ? "a_carregar" : calculo.regrasHook.estado,
      vinculos: estadoVinculos,
      subsidios: calculo.subsidiosLeitura,
      pessoasObrigatorias: obrigatorias,
      comCalculo: (id) => resultados.has(id),
      assiduidadeIncompleta: calculo.assiduidadeIncompleta,
      desviosNaoLidos: calculo.desviosNaoLidos,
      horasExtraNaoLidas: (id) => calculo.horasExtraNaoLidas?.(id) === true,
      horasExtraPendentes: (id) => calculo.horasExtraPendentes?.(id) ?? 0,
    };
    const aLer =
      calculo.aCarregar || calculo.pessoasACarregar || calculo.pendentes > 0 || estadoVinculos === "a_carregar" || retribuicoesHook.estado === "a_carregar" || calculo.codigosEstado === "a_carregar" || calculo.regrasHook.isLoading;
    const motivos = motivosPorVerificacao(args);
    const bloqueios = [...motivos.entries()]
      .filter(([, m]) => m !== null)
      .map(([codigo, m]) => ({
        codigo,
        texto: t(`rhProcReal.fecho.bloqueio.${codigo}`, m && "n" in m ? { n: String(m.n) } : undefined),
        ...(RESOLVER[codigo] ? { onde_resolver: RESOLVER[codigo] } : {}),
      }));
    const resposta = {
      mes,
      estado: "aberto",
      pode_fechar: bloqueios.length === 0,
      bloqueios,
      avisos: {
        dias_por_validar: calculo.diasPorValidar,
        horas_extra_pendentes: calculo.totalHorasExtraPendentes,
        pessoas_com_assiduidade_incompleta: calculo.incompletas,
      },
      pessoas_no_fecho: obrigatorias.length,
      regra: "As verificações e os textos são os do botão «Fechar o mês» (motivoDeBloqueioDoFecho), pela mesma ordem. Só quem tem a permissão de gerir o período fecha o mês, no ecrã.",
      links,
    };
    if (aLer) aoAtualizar({ ...resposta, a_calcular: true, nota: "O cálculo do mês ainda não tinha acabado: alguns bloqueios podem ser só «ainda a ler»." });
    else aoConcluir(resposta);
  });

  return periodo && !fechado ? <RecolhaDeAssiduidade calculo={calculo} ano={pedido.ano} mes={pedido.mes} /> : null;
}

/* ------------------------------------------------------------------ o registo dos pedidos */
type Tipo = "fila" | "custo" | "fecho";
interface Pedido {
  id: number;
  tipo: Tipo;
  args: unknown;
}

/**
 * Dá às ferramentas `fila`, `custo` e `fecho` (promessas) e os `elementos` a desenhar (os leitores invisíveis em curso).
 * Cada pedido acaba quando o leitor conclui, quando passa `tempoMaximoMs` (com o último parcial) ou quando a pergunta é parada.
 */
export function useLeitoresSobPedido(tempoMaximoMs = TEMPO_MAXIMO_MS): { leitores: LeitoresSobPedido; elementos: ReactNode } {
  const [pedidos, setPedidos] = useState<Pedido[]>([]);
  const proximo = useRef(1);
  const pendentes = useRef(new Map<number, { resolver: (v: unknown) => void; parcial: unknown; timer: ReturnType<typeof setTimeout>; largar?: () => void }>());

  const terminar = useCallback((id: number, valor: unknown) => {
    const p = pendentes.current.get(id);
    if (!p) return;
    clearTimeout(p.timer);
    p.largar?.();
    pendentes.current.delete(id);
    setPedidos((lista) => lista.filter((x) => x.id !== id));
    p.resolver(valor);
  }, []);

  useEffect(() => {
    const mapa = pendentes.current;
    return () => {
      for (const [, p] of mapa) {
        clearTimeout(p.timer);
        p.largar?.();
        p.resolver({ erro: "O painel do assistente fechou antes de acabar a leitura." });
      }
      mapa.clear();
    };
  }, []);

  const pedir = useCallback(
    (tipo: Tipo, args: unknown, signal?: AbortSignal) =>
      new Promise<unknown>((resolver, rejeitar) => {
        if (signal?.aborted) return rejeitar(new Error("Parado."));
        const id = proximo.current++;
        const timer = setTimeout(() => {
          const p = pendentes.current.get(id);
          const parcial = p?.parcial;
          terminar(id, parcial && typeof parcial === "object" ? { ...parcial, incompleto: true, nota_tempo: "O cálculo passou do tempo máximo; isto é o que já se sabia." } : { erro: "A leitura demorou demasiado. Abre o ecrã para ver ao vivo." });
        }, tempoMaximoMs);
        const aoParar = () => {
          const p = pendentes.current.get(id);
          if (!p) return;
          clearTimeout(p.timer);
          pendentes.current.delete(id);
          setPedidos((lista) => lista.filter((x) => x.id !== id));
          rejeitar(new Error("Parado."));
        };
        // `largar` tira o ouvinte quando o leitor acaba (o mesmo signal serve a pergunta inteira: não acumula ouvintes).
        pendentes.current.set(id, { resolver, parcial: null, timer, largar: signal ? () => signal.removeEventListener("abort", aoParar) : undefined });
        signal?.addEventListener("abort", aoParar, { once: true });
        setPedidos((lista) => [...lista, { id, tipo, args }]);
      }),
    [tempoMaximoMs, terminar],
  );

  const leitores = useMemo<LeitoresSobPedido>(
    () => ({
      fila: (signal) => pedir("fila", null, signal),
      custo: (p, signal) => pedir("custo", p, signal),
      fecho: (p, signal) => pedir("fecho", p, signal),
    }),
    [pedir],
  );

  const elementos = pedidos.map((p) => <LeitorDoPedido key={p.id} pedido={p} pendentes={pendentes.current} terminar={terminar} />);
  return { leitores, elementos };
}

function LeitorDoPedido({ pedido, pendentes, terminar }: { pedido: Pedido; pendentes: Map<number, { parcial: unknown }>; terminar: (id: number, v: unknown) => void }) {
  const aoAtualizar = useCallback(
    (parcial: unknown) => {
      const p = pendentes.get(pedido.id);
      if (p) p.parcial = parcial;
    },
    [pendentes, pedido.id],
  );
  const aoConcluir = useCallback((valor: unknown) => terminar(pedido.id, valor), [terminar, pedido.id]);
  if (pedido.tipo === "fila") return <LeitorFila aoAtualizar={aoAtualizar} aoConcluir={aoConcluir} />;
  if (pedido.tipo === "custo") return <LeitorCusto pedido={pedido.args as PedidoCusto} aoAtualizar={aoAtualizar} aoConcluir={aoConcluir} />;
  return <LeitorFecho pedido={pedido.args as PedidoFecho} aoAtualizar={aoAtualizar} aoConcluir={aoConcluir} />;
}
