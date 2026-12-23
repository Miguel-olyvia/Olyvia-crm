// As leituras do «Ver como» (23/12/2026, migração 20270170900000). Só um administrador as pode fazer; a base confirma.
import { useQuery } from "@tanstack/react-query";
import { faltaSqlDoPercurso } from "@/components/bms/percurso/regrasPercurso";
import type { VistaFornecedor } from "@/components/bms/fornecedores/regrasFornecedores";
import type { ContaDaEquipa } from "@/components/bms/vercomo/regrasVerComo";
import { useEscopoBms } from "@/hooks/bms/useBms";
import { CHAVE_BMS, dbBms, lerBms } from "@/hooks/bms/useOperacao";
import type { VistaDeOutro } from "@/lib/verComo";

export function useContasDaEquipa() {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "ver-como"], enabled: pronto && ehMae, staleTime: 60_000,
    queryFn: async (): Promise<{ semSql: boolean; contas: ContaDaEquipa[] }> => {
      try { return { semSql: false, contas: await lerBms<ContaDaEquipa[]>(dbBms.rpc("bmg_beta_ver_como_lista", { p_org: org })) }; }
      catch (e) { if (faltaSqlDoPercurso(e)) return { semSql: true, contas: [] }; throw e; }
    },
  });
}

/** O portal de um fornecedor tal como ele o vê. Não conta como visita dele. */
export function useVistaDoFornecedor(id: string) {
  return useQuery({
    queryKey: [CHAVE_BMS, "parceiro-ver-como", id], staleTime: 20_000,
    queryFn: async (): Promise<VistaFornecedor | "semSql"> => {
      try { return await lerBms<VistaFornecedor>(dbBms.rpc("bmg_beta_parceiro_ver_como", { p_fornecedor: id })); }
      catch (e) { if (faltaSqlDoPercurso(e)) return "semSql"; throw e; }
    },
  });
}

/** As permissões de uma pessoa numa das empresas dela, prontas a dar a `verComo`. */
export async function lerVistaDe(org: string, conta: ContaDaEquipa, empresaId: string): Promise<VistaDeOutro> {
  const r = await lerBms<{ nome: string; empresa_id: string; permissoes: string[]; administrador: boolean; escopo: unknown }>(dbBms.rpc("bmg_beta_ver_como", { p_org: org, p_conta: conta.id, p_empresa: empresaId }));
  // sem a resposta inteira não se abre: ficavam à vista os botões de quem está a ver, como se fossem da outra pessoa
  if (!r?.empresa_id || !Array.isArray(r.permissoes) || !(r.escopo as { anew_user_id?: string } | null)?.anew_user_id) throw new Error("BMS801: não foi possível ler as permissões desta pessoa");
  return { id: conta.id, nome: r.nome, papel: conta.papeis.find((p) => p.empresa_id === empresaId)?.papel ?? "", empresaId: r.empresa_id, permissoes: r.permissoes, administrador: r.administrador, escopo: r.escopo };
}
