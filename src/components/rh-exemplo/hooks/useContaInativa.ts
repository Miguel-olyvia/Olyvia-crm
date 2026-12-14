/**
 * A conta ligada à ficha foi desativada em Utilizadores? A ligação em `pessoas_contas` continua «activa» (rpc_delete_user só
 * mexe em anew_users), por isso pergunta-se à base (`rpc_hr_pessoas_estado_acesso`, só pessoa_id + ativo/inativo). Sem conta,
 * recusado, ou a função ainda por aplicar: `false` (fica o que a ficha já mostrava).
 */
import { useEffect, useState } from "react";
import { hrRpc, isPermissionError } from "@/lib/hr/hrDb";
import { captureFlowError } from "@/lib/observability/captureFlowError";

export function useContaInativa(organizationId: string | null | undefined, pessoaId: string, temConta: boolean): boolean {
  const [inativa, setInativa] = useState(false);
  useEffect(() => {
    setInativa(false);
    if (!temConta || !organizationId) return;
    let vivo = true;
    void (async () => {
      try {
        const { data, error } = await hrRpc("rpc_hr_pessoas_estado_acesso", {
          p_organization_id: organizationId,
          p_pessoa_id: pessoaId,
        });
        if (!vivo) return;
        if (error) {
          if (!isPermissionError(error) && (error as { code?: string }).code !== "PGRST202") {
            captureFlowError(error, "hr-pessoa-estado-acesso");
          }
          return;
        }
        setInativa(((data ?? []) as Array<{ estado: string }>).some((linha) => linha.estado === "inativo"));
      } catch (e) {
        // Uma falha de rede nunca parte a ficha: fica «Ativo», como antes desta leitura existir.
        captureFlowError(e, "hr-pessoa-estado-acesso");
      }
    })();
    return () => {
      vivo = false;
    };
  }, [organizationId, pessoaId, temConta]);
  return inativa;
}
