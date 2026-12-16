// BMG-Services (16/12): todas as ocorrências por resolver da empresa ativa (a mesma RPC da página Ocorrências, bmg_ler_ocorrencias,
// só leitura), lidas em páginas de 200 até 1000. Para a Agenda operacional (blocos por pessoa e dia) e as Equipas (ocorrências
// abertas de cada pessoa). Só se usa onde quem vê tem bmg.ocorrencias.ver.
import { useQuery } from "@tanstack/react-query";
import { chaveBmg, emPreparacao, lerTodas, opcoesLeitura, rpcBmg, type Pagina } from "@/hooks/bmg/rpcBmg";
import { useOrgAtiva } from "@/hooks/bmg/escritaBmg";
import type { OcorrenciaResumo } from "@/hooks/bmg/tipos";

export const MAXIMO_AGENDA = 1000;

export function useOcorrenciasPorResolver(ativo = true) {
  const org = useOrgAtiva();
  const q = useQuery({
    queryKey: chaveBmg(org, "ocorrencias", "por-resolver-todas"),
    enabled: !!org && ativo,
    ...opcoesLeitura,
    queryFn: async () => {
      const { itens, total } = await lerTodas<OcorrenciaResumo>((limite, offset) =>
        rpcBmg<Pagina<OcorrenciaResumo>>("bmg_ler_ocorrencias", { p_org: org, p_filtros: { estado: "abertas" }, p_limite: limite, p_offset: offset }),
        MAXIMO_AGENDA);
      return { itens, total };
    },
  });
  return {
    ocorrencias: q.data?.itens ?? [],
    total: q.data?.total ?? 0,
    carregando: ativo && q.isLoading,
    emPreparacao: q.isError && emPreparacao(q.error),
    erro: q.isError && !emPreparacao(q.error) ? q.error : null,
    recarregar: q.refetch,
  };
}
