// BMG-Services (F2f, 16/12): os sistemas da manutenção — sugestões («provável») da lead, o catálogo para o editor da Direção e
// os «outros sistemas» acrescentados na lead. Tudo por RPC bmg_quest_*; os erros BMG120–BMG123 chegam com o texto do servidor.
import { useQuery } from "@tanstack/react-query";
import { chaveBmg, emPreparacao, opcoesLeitura, rpcBmg } from "./rpcBmg";
import { useOrgAtiva } from "./escritaBmg";
import type { CatalogoSistemas, DadosOutroSistema, SugestoesSistemas } from "./tiposSistemas";

/** As sugestões da lead (nunca são respostas: o comercial confirma). Sem a RPC (base sem a F2f) fica vazio. */
export function useSistemasSugestoes(id: string | null | undefined, ativo = true) {
  const org = useOrgAtiva();
  const q = useQuery({
    queryKey: chaveBmg(org, "quest-sist-sugestoes", id),
    enabled: !!org && !!id && ativo,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<SugestoesSistemas | null>("bmg_quest_sistemas_sugestoes", { p_id: id }),
  });
  return { dados: q.data ?? null, carregando: q.isLoading, emPreparacao: q.isError && emPreparacao(q.error) };
}

/** O catálogo dos sistemas de uma versão (áreas, tipos, colunas protegidas, regras que valem). */
export function useSistemasCatalogo(versao: string | null | undefined) {
  const org = useOrgAtiva();
  const q = useQuery({
    queryKey: chaveBmg(org, "quest-sist-catalogo", versao),
    enabled: !!org && !!versao,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<CatalogoSistemas | null>("bmg_quest_sistemas_catalogo", { p_org: org, p_versao: versao }),
  });
  return { dados: q.data ?? null, carregando: q.isLoading };
}

export const rpcSistemas = {
  adicionar: (id: string, dados: DadosOutroSistema) =>
    rpcBmg<{ id: string; ordem: number; rotulo: string; grupo: string; meta: Record<string, unknown> }>("bmg_quest_sistema_adicionar", { p_id: id, p_dados: dados }),
  editar: (id: string, linha: string, dados: DadosOutroSistema) =>
    rpcBmg<{ id: string }>("bmg_quest_sistema_editar", { p_id: id, p_linha: linha, p_dados: dados }),
  remover: (id: string, linha: string) => rpcBmg<unknown>("bmg_quest_linha_remover", { p_id: id, p_linha: linha }),
};
