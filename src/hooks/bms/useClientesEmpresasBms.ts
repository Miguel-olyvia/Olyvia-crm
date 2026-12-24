// Que empresas trabalham em cada cliente (migração 20270171100000). A BMG Services vê todos os clientes e diz de quem são; cada empresa de
// baixo lê só os seus, por uma função que não devolve NIF, notas nem valores.
import { useQuery } from "@tanstack/react-query";
import { faltaSqlDoPercurso } from "@/components/bms/percurso/regrasPercurso";
import { useEscopoBms } from "@/hooks/bms/useBms";
import { paginas } from "@/hooks/bms/useHojeBms";
import { CHAVE_BMS, dbBms, lerBms, useEscreverBms } from "@/hooks/bms/useOperacao";

export interface EmpresaDoCliente { empresa_id: string; codigo: string | null }
export interface ClienteDaEmpresa {
  id: string; nome: string; codigo: string | null; contacto_nome: string | null; contacto_telefone: string | null; contacto_email: string | null;
  edificios: { id: string; nome: string; sigla: string; morada: string | null; /** Tem lá trabalho: pode abrir a planta e os ativos. */ abre: boolean }[];
}

/** De quem é cada cliente. `null`: a base ainda não o sabe dizer (falta o SQL), e o ecrã fica como estava. */
export function useEmpresasDosClientes() {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "clientes-empresas"], enabled: pronto && ehMae,
    queryFn: async (): Promise<ReadonlyMap<string, EmpresaDoCliente[]> | null> => {
      try {
        const l = await paginas<EmpresaDoCliente & { cliente_id: string }>((de, ate) => dbBms.from("bmg_beta_cliente_empresas").select("cliente_id, empresa_id, codigo").eq("organization_id", org).order("cliente_id").order("empresa_id").range(de, ate));
        const m = new Map<string, EmpresaDoCliente[]>();
        for (const x of l) m.set(x.cliente_id, [...(m.get(x.cliente_id) ?? []), { empresa_id: x.empresa_id, codigo: x.codigo }]);
        return m;
      } catch (e) { if (faltaSqlDoPercurso(e)) return null; throw e; }
    },
  });
}

/** Os clientes da empresa de baixo que está ativa. `null`: falta o SQL. */
export function useClientesDaEmpresa() {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "clientes-da-empresa"], enabled: pronto && !ehMae,
    queryFn: async (): Promise<ClienteDaEmpresa[] | null> => {
      try { return await lerBms<ClienteDaEmpresa[]>(dbBms.rpc("bmg_beta_clientes_da_empresa", { p_org: org })); }
      catch (e) { if (faltaSqlDoPercurso(e)) return null; throw e; }
    },
  });
}

export const useGravarEmpresasDoCliente = () => useEscreverBms<{ clienteId: string; empresas: EmpresaDoCliente[] }, null>(
  (v) => lerBms<null>(dbBms.rpc("bmg_beta_cliente_empresas_gravar", { p_cliente: v.clienteId, p_empresas: v.empresas })), "Empresas do cliente gravadas");
