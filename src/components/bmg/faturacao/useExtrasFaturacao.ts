// BMG-Services (16/12): os extras fora de contrato da Faturação, só leitura. Um único pedido (bmg_ler_ocorrencias, estado «todas»,
// páginas de 200) dá o KPI «Extras por faturar» do servidor e as ocorrências de onde sai a tabela, com a mesma regra
// (regrasFaturacao.ts) — KPI e tabela vêm da mesma leitura, por isso batem. Só se usa onde quem vê tem bmg.ocorrencias.ver.
import { useQuery } from "@tanstack/react-query";
import { chaveBmg, emPreparacao, lerTodas, opcoesLeitura, rpcBmg, type Pagina } from "@/hooks/bmg/rpcBmg";
import { useOrgAtiva } from "@/hooks/bmg/escritaBmg";
import type { KpisOcorrencias, OcorrenciaResumo } from "@/hooks/bmg/tipos";
import { extrasPorFaturar } from "./regrasFaturacao";

/** Até quantas ocorrências se leem para montar a lista (o KPI é sempre o do servidor). */
export const MAXIMO_EXTRAS = 5000;

type PaginaOc = Pagina<OcorrenciaResumo> & { kpis?: KpisOcorrencias };

export function useExtrasFaturacao(ativo = true) {
  const org = useOrgAtiva();
  const q = useQuery({
    queryKey: chaveBmg(org, "ocorrencias", "extras-faturacao"),
    enabled: !!org && ativo,
    ...opcoesLeitura,
    queryFn: async () => {
      const { primeira, itens, total } = await lerTodas<OcorrenciaResumo, PaginaOc>((limite, offset) =>
        rpcBmg<PaginaOc>("bmg_ler_ocorrencias", { p_org: org, p_filtros: { estado: "todas" }, p_limite: limite, p_offset: offset }),
        MAXIMO_EXTRAS);
      return { kpi: primeira?.kpis?.extras_por_faturar ?? 0, extras: extrasPorFaturar(itens), incompleta: itens.length < total };
    },
  });
  return {
    kpi: q.data ? q.data.kpi : null,
    extras: q.data?.extras ?? [],
    /** Havia mais ocorrências do que MAXIMO_EXTRAS: a lista pode ficar aquém do KPI. */
    incompleta: q.data?.incompleta ?? false,
    carregando: ativo && q.isLoading,
    emPreparacao: q.isError && emPreparacao(q.error),
    erro: q.isError && !emPreparacao(q.error) ? q.error : null,
    recarregar: q.refetch,
  };
}
