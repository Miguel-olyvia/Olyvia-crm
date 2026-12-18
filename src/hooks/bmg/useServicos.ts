// BMG-Services (18/12): a distribuição de serviços pelas pessoas (Equipas › Quadro e «Atribuir serviço»).
//  - Leitura: bmg_ler_servicos(p_org) — o mesmo p_org da agenda e das equipas (null na gestora = todas as empresas que vê).
//  - Escrita: bmg_atribuir_servico(p_tipo, p_ref, p_pessoa) — null tira a pessoa (o turno fica vago). Atualização otimista na cache,
//    reposta se o servidor recusar (o erro, em português, vai para um toast); no fim o módulo volta a ler (agenda, equipas, fichas).
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCompany } from "@/contexts/CompanyContext";
import { toast } from "@/hooks/use-toast";
import { useOrgContextoAtivo } from "@/hooks/useOrgContexto";
import { aplicarAtribuicao, type Atribuicao } from "@/components/bmg/equipas/regrasDistribuicao";
import { chaveBmg, invalidarBmg, mensagemBmg, opcoesLeitura, rpcBmg } from "./rpcBmg";
import { useOrgAtiva } from "./escritaBmg";
import { estadoLeitura } from "./useLimpeza";
import type { LeituraServicos } from "./tiposServicos";

/** O p_org das leituras de equipas/agenda/serviços: null na gestora (todas as empresas), a empresa ativa nas outras. */
export function useOrgEquipas(): string | null {
  const { activeCompany } = useCompany();
  const { tipoNegocio } = useOrgContextoAtivo();
  return tipoNegocio === "gestao_fm" ? null : activeCompany?.id ?? null;
}

const normalizar = (d: LeituraServicos | null | undefined): LeituraServicos => ({
  servicos: Array.isArray(d?.servicos) ? d!.servicos : [],
  afetacoes: Array.isArray(d?.afetacoes) ? d!.afetacoes : [],
});

export function useServicos(orgEmpresa: string | null, ativo = true) {
  const org = useOrgAtiva();
  const on = !!org && ativo;
  const q = useQuery({
    queryKey: chaveBmg(org, "servicos", orgEmpresa),
    enabled: on,
    ...opcoesLeitura,
    queryFn: async () => normalizar(await rpcBmg<LeituraServicos>("bmg_ler_servicos", { p_org: orgEmpresa })),
  });
  return estadoLeitura(q, on);
}

/** Atribuir (ou tirar) a pessoa de um serviço, com atualização otimista. O aviso de sucesso (com «Desfazer») fica para o ecrã. */
export function useAtribuirServico(orgEmpresa: string | null) {
  const qc = useQueryClient();
  const org = useOrgAtiva();
  const chave = chaveBmg(org, "servicos", orgEmpresa);
  return useMutation<unknown, unknown, Atribuicao, { antes: LeituraServicos | undefined }>({
    mutationFn: (a) => rpcBmg<unknown>("bmg_atribuir_servico", { p_tipo: a.tipo, p_ref: a.ref, p_pessoa: a.pessoa }),
    onMutate: async (a) => {
      await qc.cancelQueries({ queryKey: chave });
      const antes = qc.getQueryData<LeituraServicos>(chave);
      if (antes) qc.setQueryData<LeituraServicos>(chave, { ...antes, servicos: aplicarAtribuicao(antes.servicos, a) });
      return { antes };
    },
    onError: (e, _a, ctx) => {
      if (ctx?.antes) qc.setQueryData(chave, ctx.antes);
      toast({ title: "Não foi possível atribuir", description: mensagemBmg(e), variant: "destructive" });
    },
    onSettled: () => invalidarBmg(qc, org),
  });
}
