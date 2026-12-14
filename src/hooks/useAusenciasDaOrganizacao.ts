/**
 * As ausencias vistas de cima: a fila de quem decide e o mapa da organizacao.
 *
 * QUEM VE O QUE, DECIDE-O A BASE
 * ------------------------------
 * Este hook nao filtra por cadeia de chefia nenhuma. A RLS de
 * `pessoas_ausencias_pedidos` tem tres ramos -- `hr.ausencias.view` (a
 * organizacao toda), a propria pessoa, e a cadeia de chefia por
 * `hr_ausencias_pessoa_na_minha_cadeia`. Replicar a regra no cliente daria
 * duas versoes da mesma coisa, e a que estivesse errada seria a do cliente.
 * Le-se tudo o que a base deixa e mostra-se.
 *
 * Uma lista vazia aqui NAO prova que nao ha pedidos: pode ser falta de
 * permissao. Por isso `recusado` vem separado.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useCompany } from "@/contexts/CompanyContext";
import { captureFlowError } from "@/lib/observability/captureFlowError";
import { getFriendlyErrorMessage } from "@/utils/friendlyError";
import { hrFrom, hrRpc, isPermissionError } from "@/lib/hr/hrDb";
import { lerTodasAsPaginas } from "@/lib/hr/lerTodasAsPaginas";
import type { AusenciaDecisao, AusenciaDia, AusenciaPedido } from "@/types/hrAusencias";

// SEM `motivo`: a coluna fica sem SELECT directo para authenticated (migration
// 20261122050000). Le-se so por `rpc_hr_ausencia_ver_motivo`, chamada a pedido
// quando o detalhe abre -- nunca aqui, que carrega a lista e o mapa inteiros.
// COM `substitui_pedido_id`: falta o GRANT desta coluna faria falhar TODAS as
// leituras (migration 20261201020000); falta pedi-la aqui deixaria esta vista
// sem saber distinguir um pedido de alteracao de dias de um pedido normal.
const COLUNAS_PEDIDO =
  "id, organization_id, pessoa_id, tipo_id, vinculo_id, data_inicio, data_fim, " +
  "meio_dia_inicio, meio_dia_fim, hora_inicio, hora_fim, dias_solicitados, estado, " +
  "aprovador_chefia_pessoa_id, criado_por_pessoa_id, origem, schedule_item_id, " +
  "periodo_inicio, periodo_fim, created_at, substitui_pedido_id";

const COLUNAS_DECISAO =
  "id, pedido_id, pessoa_id, organization_id, ordem, passo, resultado, " +
  "decidido_por_pessoa_id, decidido_em, motivo, ajuste_data_inicio, ajuste_data_fim, ajuste_dias";

const COLUNAS_DIA =
  "id, pedido_id, pessoa_id, organization_id, tipo_id, data, fraccao_dia, conta_saldo, " +
  "e_feriado, e_fim_semana, periodo_inicio, estado";

const PAGINA_PENDENTES = 1000;
/** Tecto de seguranca: passado isto a lista considera-se truncada (erro), nunca completa. */
const MAX_PAGINAS_PENDENTES = 20;

export interface LeituraPendentes {
  pedidos: AusenciaPedido[];
  recusado: boolean;
  /** Falhou, ou ficou truncada pelo tecto de paginas. */
  erro: boolean;
}

/** Os pedidos pendentes (chefia e RH) da organizacao, paginados ate esgotar; uma falha a meio descarta tudo. */
async function lerPendentes(orgId: string): Promise<LeituraPendentes> {
  const pedidos: AusenciaPedido[] = [];
  for (let pagina = 0; pagina < MAX_PAGINAS_PENDENTES; pagina++) {
    const inicio = pagina * PAGINA_PENDENTES;
    const { data, error } = await hrFrom("pessoas_ausencias_pedidos")
      .select(COLUNAS_PEDIDO)
      .eq("organization_id", orgId)
      .in("estado", ["pendente_chefia", "pendente_rh"])
      .order("data_inicio", { ascending: false })
      .order("id", { ascending: true })
      .range(inicio, inicio + PAGINA_PENDENTES - 1);
    if (error) {
      if (isPermissionError(error)) return { pedidos: [], recusado: true, erro: false };
      captureFlowError(error, "hr-ausencias-load");
      return { pedidos: [], recusado: false, erro: true };
    }
    const linhas = (data ?? []) as AusenciaPedido[];
    pedidos.push(...linhas);
    if (linhas.length < PAGINA_PENDENTES) return { pedidos, recusado: false, erro: false };
  }
  // Chegou ao tecto com a ultima pagina ainda cheia: ha mais pedidos do que os lidos.
  captureFlowError(new Error("hr-ausencias: pendentes truncados pelo tecto de paginas"), "hr-ausencias-load");
  return { pedidos, recusado: false, erro: true };
}

export interface OpcoesOrganizacao {
  /** Janela para os dias do mapa. Sem ela nao se carregam dias nenhuns. */
  anoDoMapa?: number;
}

export function useAusenciasDaOrganizacao(opcoes: OpcoesOrganizacao = {}) {
  const { activeCompany } = useCompany();
  const orgId = activeCompany?.id ?? null;
  const ano = opcoes.anoDoMapa;

  const [pedidos, setPedidos] = useState<AusenciaPedido[]>([]);
  const [decisoes, setDecisoes] = useState<AusenciaDecisao[]>([]);
  const [dias, setDias] = useState<AusenciaDia[]>([]);
  const [loading, setLoading] = useState(true);
  const [recusado, setRecusado] = useState(false);
  // A ultima leitura FALHOU (por outra razao que nao a permissao): quem usa a lista pode manter a que tinha e avisar.
  const [erro, setErro] = useState(false);
  const [saving, setSaving] = useState(false);
  // A leitura DOS PENDENTES (consulta propria): uma falha, uma recusa ou uma lista truncada nunca pode passar por «nada por decidir».
  const [pendentesLidos, setPendentesLidos] = useState<AusenciaPedido[]>([]);
  const [pendentesErro, setPendentesErro] = useState(false);
  const [pendentesRecusado, setPendentesRecusado] = useState(false);

  const load = useCallback(async () => {
    if (!orgId) {
      setPendentesLidos([]);
      setPendentesErro(false);
      setPendentesRecusado(false);
      setPedidos([]);
      setDecisoes([]);
      setDias([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setRecusado(false);
    setErro(false);
    try {
      const { data, error } = await hrFrom("pessoas_ausencias_pedidos")
        .select(COLUNAS_PEDIDO)
        .eq("organization_id", orgId)
        .order("data_inicio", { ascending: false })
        .limit(500);

      if (error) {
        if (isPermissionError(error)) {
          setRecusado(true);
          setPedidos([]);
        } else {
          captureFlowError(error, "hr-ausencias-load");
          // Falha de leitura: ficam os pedidos da ultima leitura boa (o detalhe aberto nao desaparece) e `erro` diz
          // que a lista pode estar desatualizada. So uma recusa por permissao esvazia a lista.
          setErro(true);
        }
      } else {
        setPedidos((data ?? []) as AusenciaPedido[]);
      }

      // Os PENDENTES vem de uma consulta propria, filtrada por estado no servidor e paginada: o historico acima esta
      // limitado a 500 linhas e um pedido pendente antigo podia ficar de fora dele, e a fila diria «nada por decidir».
      const lidos = await lerPendentes(orgId);
      setPendentesLidos(lidos.pedidos);
      setPendentesRecusado(lidos.recusado);
      setPendentesErro(lidos.erro);

      // PAGINADA ate ao mesmo tecto de 2000: o `.limit(2000)` sozinho parava nas 1000 do PostgREST, em silencio.
      // `id` desempata `decidido_em` para as paginas nao repetirem nem saltarem linhas.
      const { data: linhasDecisao, error: erroDecisao } = await lerTodasAsPaginas<AusenciaDecisao>(
        (de, ate) =>
          hrFrom("pessoas_ausencias_pedido_decisoes")
            .select(COLUNAS_DECISAO)
            .eq("organization_id", orgId)
            .order("decidido_em", { ascending: true })
            .order("id", { ascending: true })
            .range(de, ate),
        2000,
      );
      if (erroDecisao && !isPermissionError(erroDecisao)) {
        captureFlowError(erroDecisao, "hr-ausencias-load");
      }
      setDecisoes((linhasDecisao ?? []) as AusenciaDecisao[]);

      if (ano) {
        // PAGINADA ate ao mesmo tecto de 20000: o `.limit(20000)` sozinho parava nas 1000 do PostgREST (um ano de ferias
        // de uma organizacao media ja passa) e o mapa anual ficava sem dias, em silencio. Ordem estavel (data, `id`).
        const { data: linhasDia, error: erroDia } = await lerTodasAsPaginas<AusenciaDia>(
          (de, ate) =>
            hrFrom("pessoas_ausencias_dias")
              .select(COLUNAS_DIA)
              .eq("organization_id", orgId)
              .gte("data", `${ano}-01-01`)
              .lte("data", `${ano}-12-31`)
              .order("data", { ascending: true })
              .order("id", { ascending: true })
              .range(de, ate),
          20000,
        );
        if (erroDia && !isPermissionError(erroDia)) captureFlowError(erroDia, "hr-ausencias-load");
        setDias((linhasDia ?? []) as AusenciaDia[]);
      } else {
        setDias([]);
      }
    } catch (e) {
      captureFlowError(e, "hr-ausencias-load");
      setErro(true);
      setPendentesErro(true);
    } finally {
      setLoading(false);
    }
  }, [orgId, ano]);

  useEffect(() => {
    void load();
  }, [load]);

  const executar = useCallback(
    async (accao: () => Promise<{ error: unknown }>): Promise<string | null> => {
      setSaving(true);
      try {
        const { error } = await accao();
        if (error) throw error;
        await load();
        return null;
      } catch (e) {
        if (!isPermissionError(e)) captureFlowError(e, "hr-ausencias-write");
        return await getFriendlyErrorMessage(e);
      } finally {
        setSaving(false);
      }
    },
    [load],
  );

  const decidirChefia = useCallback(
    (args: {
      pedidoId: string;
      resultado: "aprovado" | "recusado" | "ajustado";
      motivo?: string | null;
      ajusteDataInicio?: string | null;
      ajusteDataFim?: string | null;
    }) =>
      executar(() =>
        hrRpc("rpc_hr_ausencia_decidir_chefia", {
          _pedido_id: args.pedidoId,
          _resultado: args.resultado,
          _motivo: args.motivo ?? null,
          _ajuste_data_inicio: args.ajusteDataInicio ?? null,
          _ajuste_data_fim: args.ajusteDataFim ?? null,
        }),
      ),
    [executar],
  );

  const decidirRh = useCallback(
    (args: {
      pedidoId: string;
      resultado: "aprovado" | "recusado" | "devolvido";
      motivo?: string | null;
    }) =>
      executar(() =>
        hrRpc("rpc_hr_ausencia_decidir_rh", {
          _pedido_id: args.pedidoId,
          _resultado: args.resultado,
          _motivo: args.motivo ?? null,
        }),
      ),
    [executar],
  );

  const cancelar = useCallback(
    (pedidoId: string, motivo: string) =>
      executar(() => hrRpc("rpc_hr_ausencia_cancelar", { _pedido_id: pedidoId, _motivo: motivo })),
    [executar],
  );

  const corrigirAprovado = useCallback(
    (pedidoId: string, motivo: string) =>
      executar(() =>
        hrRpc("rpc_hr_ausencia_corrigir_aprovado", { _pedido_id: pedidoId, _motivo: motivo }),
      ),
    [executar],
  );

  /**
   * O motivo em claro, uma vez, por pedido. NUNCA chamar ao carregar a lista
   * ou o mapa -- so quando o detalhe de UM pedido abre. Nos tipos sensiveis a
   * RPC regista a revelacao; nos triviais devolve sem registar nada.
   */
  const verMotivo = useCallback(async (pedidoId: string): Promise<string | null> => {
    const { data, error } = await hrRpc("rpc_hr_ausencia_ver_motivo", { _pedido_id: pedidoId });
    if (error) {
      if (!isPermissionError(error)) captureFlowError(error, "hr-ausencias-write");
      throw error;
    }
    return (data ?? null) as string | null;
  }, []);

  const decisoesPorPedido = useMemo(() => {
    const mapa = new Map<string, AusenciaDecisao[]>();
    for (const decisao of decisoes) {
      const lista = mapa.get(decisao.pedido_id);
      if (lista) lista.push(decisao);
      else mapa.set(decisao.pedido_id, [decisao]);
    }
    return mapa;
  }, [decisoes]);

  // Os pendentes da consulta propria. Se essa leitura falhou, nao se mostra o que o historico limitado por acaso trouxe:
  // `erro`/`recusado` dizem-no (a fila avisa em vez de afirmar «nada por decidir»).
  const pendentes = pendentesLidos;

  return {
    pedidos,
    pendentes,
    decisoesPorPedido,
    dias,
    loading,
    recusado: recusado || pendentesRecusado,
    erro: erro || pendentesErro,
    saving,
    recarregar: load,
    decidirChefia,
    decidirRh,
    cancelar,
    corrigirAprovado,
    verMotivo,
  };
}
