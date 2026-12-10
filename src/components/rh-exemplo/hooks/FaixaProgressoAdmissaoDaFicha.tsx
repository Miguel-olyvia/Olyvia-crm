/**
 * A faixa de progresso da admissão no topo da ficha, a real, a partir do resumo do convite que a ficha já lê
 * (`rpc_hr_convite_admissao_resumo`). Sem convite, ou sem saber onde vai (cancelada, mascarado, desconhecido), não aparece.
 * Os passos e a situação de cada um são os da faixa do RH (`FaixaProgressoAdmissao`, igual no pipeline); só o aspeto é o
 * novo da ficha (`visual/PassosAdmissaoRh`).
 */
import type { ResumoConvite } from "@/hooks/useConviteAdmissaoResumo";
import { PASSOS_FAIXA, passoDaFaixa } from "@/lib/hr/admissaoPipeline";
import { PassosAdmissaoRh, type PassoAdmissaoRh } from "@/components/rh-exemplo/visual/PassosAdmissaoRh";

export function FaixaProgressoAdmissaoDaFicha({ resumo }: { resumo: ResumoConvite | null }) {
  const passo = resumo ? passoDaFaixa(resumo.estado) : null;
  if (!passo) return null;
  const passos: PassoAdmissaoRh[] = PASSOS_FAIXA.map((nome, i) => {
    const eAtual = i === passo.atual;
    const situacao = eAtual && passo.rejeitada ? "rejeitado" : i < passo.atual ? "feito" : eAtual ? "atual" : "falta";
    return { nome, situacao };
  });
  return <PassosAdmissaoRh passos={passos} />;
}
