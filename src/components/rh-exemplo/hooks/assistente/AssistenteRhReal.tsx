/**
 * O Assistente do RH ligado à app: permissões, organização ativa, sessão, motor (Edge `rh-assistente-ai`) e ferramentas.
 *
 * Só aparece com pelo menos UMA das permissões das páginas de gestão do RH (`PERMISSOES_RH` do menu, a mesma regra
 * que a Edge confirma) e com uma organização ativa. A página onde
 * aparece decide-a quem o monta (`assistente/AssistenteRhMontagem.tsx`: só as páginas de gestão do RH).
 * As ferramentas declaram-se a cada pergunta com as permissões DE AGORA (um perfil mudado a meio da sessão conta logo).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { PERMISSOES_RH } from "@/components/sidebar/menuConfig";
import { usePermissions } from "@/components/rh-exemplo/hooks/usePermissions";
import { useCompany } from "@/components/rh-exemplo/hooks/useCompany";
import { AssistenteRh, type PerguntaAoAssistente } from "@/components/rh-exemplo/assistente/AssistenteRh";
import { criarMotorRh, type Invocar } from "@/components/rh-exemplo/assistente/motor";
import { instrucoesDoEcra } from "@/components/rh-exemplo/assistente/instrucoes";
import { chaveDaConversa } from "@/components/rh-exemplo/assistente/conversaSessao";
import { invocarAssistenteRh, primeiroNomeDaSessao } from "@/lib/hr/assistenteRh/edge";
import { leiturasRh, type LeiturasRh } from "@/lib/hr/assistenteRh/leituras";
import { hojeEmLisboa } from "@/lib/hr/periodoFolha";
import { criarFerramentasRh, flagsDasPermissoes, nomesDasFerramentas, PERMISSOES_FERRAMENTAS } from "./ferramentasRh";
import { useLeitoresSobPedido } from "./LeitoresSobPedido";

/** Qualquer permissão de uma página de gestão do RH chega (a lista é a do menu: não se copia). */
export const PERMISSOES_ASSISTENTE: readonly string[] = [...new Set(Object.values(PERMISSOES_RH).flat())];

export interface AssistenteRhRealProps {
  /** Testes: outra forma de chamar a Edge e outras leituras. */
  invocar?: Invocar;
  leituras?: LeiturasRh;
}

export default function AssistenteRhReal({ invocar = invocarAssistenteRh, leituras = leiturasRh }: AssistenteRhRealProps) {
  const { hasPermission, loading } = usePermissions();
  const { activeCompany } = useCompany();
  const navigate = useNavigate();
  const org = activeCompany.id;
  // `null` enquanto a sessão não se leu: a chave da conversa leva a conta, por isso o botão só aparece depois.
  const [sessao, setSessao] = useState<{ id: string | null; nome: string | null } | null>(null);
  const { leitores, elementos } = useLeitoresSobPedido();

  useEffect(() => {
    let vivo = true;
    void primeiroNomeDaSessao().then((s) => vivo && setSessao(s));
    return () => {
      vivo = false;
    };
  }, []);

  const motor = useMemo(() => criarMotorRh({ org, invocar }), [org, invocar]);

  const perguntar = useCallback(
    (p: PerguntaAoAssistente) => {
      const hoje = hojeEmLisboa();
      const ferramentas = criarFerramentasRh({ org, hoje, pode: hasPermission, leituras, sobPedido: leitores });
      return motor.perguntar({
        sistema: instrucoesDoEcra({ nome: sessao?.nome ?? null, hoje, ferramentas: nomesDasFerramentas(ferramentas) }),
        historico: p.historico,
        pergunta: p.pergunta,
        ferramentas,
        flags: flagsDasPermissoes(hasPermission),
        tier: p.tier,
        ...(p.voltas ? { voltas: p.voltas } : {}),
        signal: p.signal,
        aoUsarFerramenta: p.aoUsarFerramenta,
      });
    },
    [org, hasPermission, leituras, leitores, motor, sessao?.nome],
  );

  if (loading || !org || !sessao || !PERMISSOES_ASSISTENTE.some((p) => hasPermission(p))) return null;

  return (
    <>
      <AssistenteRh
        chaveSessao={chaveDaConversa(org, sessao.id)}
        nome={sessao.nome}
        podeCustos={PERMISSOES_FERRAMENTAS.custos.some((x) => hasPermission(x))}
        perguntar={perguntar}
        aoNavegar={(href) => navigate(href)}
      />
      {/* Os cálculos pedidos pelo modelo (custos, fecho, fila): invisíveis, só enquanto correm. */}
      <div hidden aria-hidden="true">
        {elementos}
      </div>
    </>
  );
}
