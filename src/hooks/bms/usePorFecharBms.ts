// O que se propôs e não fechou: lê as propostas do arquivo e os contratos, uma vez, e o resto decide-se em regrasPorFechar.
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { faltaSqlDoPercurso } from "@/components/bms/percurso/regrasPercurso";
import { ehProposta, porFechar, type ContratoCurto, type DocumentoProposta } from "@/components/bms/percurso/porFechar/regrasPorFechar";
import { useClientes, useEscopoBms, useNegocios } from "@/hooks/bms/useBms";
import { CHAVE_BMS, dbBms, paginas } from "@/hooks/bms/useOperacao";

export function usePorFechar(ligado: boolean) {
  const { org, ehMae, pronto } = useEscopoBms(), clientes = useClientes(), negocios = useNegocios();
  const q = useQuery({
    queryKey: [CHAVE_BMS, org, "por-fechar"], enabled: pronto && ehMae && ligado, staleTime: 5 * 60_000,
    /** null: o arquivo ainda não existe nesta base. */
    queryFn: async () => {
      try {
        const [documentos, contratos] = await Promise.all([
          paginas<DocumentoProposta>((a, b) => dbBms.from("bmg_beta_documentos").select("id, cliente_id, tipo, titulo, numero, data, valor, valor_por, servicos, situacao, origem, caminho")
            .eq("organization_id", org).in("tipo", ["proposta", "orcamento", "contrato"]).is("deleted_at", null).order("id").range(a, b)),
          paginas<ContratoCurto>((a, b) => dbBms.from("bmg_beta_contratos").select("id, cliente_id, estado, data_inicio").eq("organization_id", org).is("deleted_at", null).order("id").range(a, b)),
        ]);
        return { documentos: documentos.filter((d) => ehProposta(d) || d.situacao === "assinado"), contratos };
      } catch (e) { if (faltaSqlDoPercurso(e)) return null; throw e; }
    },
  });
  const lista = useMemo(() => (q.data && clientes.data && negocios.data ? porFechar(q.data.documentos, q.data.contratos, clientes.data, negocios.data) : undefined), [q.data, clientes.data, negocios.data]);
  return { lista, semArquivo: q.data === null, erro: q.error ?? clientes.error ?? negocios.error, refazer: () => void Promise.all([q.refetch(), clientes.refetch(), negocios.refetch()]) };
}
