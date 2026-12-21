// BMG-Services (Parâmetros do Método BMG, 21/12): a referência REAL do custo/hora por perfil (bmg_metodo_ref_custos,
// 20270168800000). Só leitura: não muda nenhum cálculo. Por empresa irmã do Grupo (BM24, BMClean, BMConcierge): a média do
// €/h das pessoas técnicas ativas no RH (hoje) e o mesmo por ofício, com a regra do separador Técnicos do Catálogo.
// O servidor nunca devolve nomes. Sem hr.pessoas.retribuicao.view: média só com 3+ técnicos e, por ofício, só a contagem.
import { useQuery } from "@tanstack/react-query";
import { chaveBmg, emPreparacao, opcoesLeitura, rpcBmg } from "./rpcBmg";
import { useOrgAtiva } from "./escritaBmg";

export type TipoEmpresaRef = "manutencao" | "limpeza" | "concierge";

export interface OficioRef {
  oficio: string;
  /** Técnicos com custo no RH neste ofício. */
  tecnicos: number;
  /** null sem técnicos ou quando oculto. */
  custo_hora: number | null;
  /** Sem permissão de ver retribuições: o €/h por ofício nunca vem (só a contagem). */
  oculto: boolean;
}

export interface EmpresaRef {
  organization_id: string;
  empresa: string;
  tecnicos: number;
  /** Técnicos ativos sem custo no RH (ficam fora da média). */
  sem_custo: number;
  /** O utilizador tem hr.pessoas.retribuicao.view nesta empresa (vê tudo). */
  ve_valores: boolean;
  custo_hora: number | null;
  /** Sem a permissão e com 1 ou 2 técnicos: a média não vem. */
  oculto: boolean;
  oficios: OficioRef[];
}

export interface RefCustosLido {
  calculado_em: string;
  empresas: Partial<Record<TipoEmpresaRef, EmpresaRef | null>>;
}

/** As referências reais da empresa ativa (uma leitura para os campos todos do cartão «Custo por perfil»). */
export function useRefCustos() {
  const org = useOrgAtiva();
  const q = useQuery({
    queryKey: chaveBmg(org, "metodo-ref-custos"),
    enabled: !!org,
    ...opcoesLeitura,
    queryFn: () => rpcBmg<RefCustosLido>("bmg_metodo_ref_custos", { p_org: org }),
  });
  return {
    dados: q.data ?? null,
    carregando: q.isLoading,
    emPreparacao: q.isError && emPreparacao(q.error),
    erro: q.isError && !emPreparacao(q.error) ? q.error : null,
  };
}
