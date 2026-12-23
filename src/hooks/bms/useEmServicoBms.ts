// O trabalho que está a correr nos clientes em serviço: o que ficou aberto nas últimas duas semanas, hoje e os próximos oito dias.
import { useQuery } from "@tanstack/react-query";
import type { TarefaViva } from "@/components/bms/servico/regrasServico";
import { hojeLisboa, inicioDiaLisboa, somarDias } from "@/components/bms/tarefas/regrasTarefas";
import { useEscopoBms } from "@/hooks/bms/useBms";
import { paginas } from "@/hooks/bms/useHojeBms";
import { CHAVE_BMS, dbBms } from "@/hooks/bms/useOperacao";

const CAMPOS = "id, cliente_id, edificio_id, rotina_id, servico, titulo, estado, inicio_previsto, duracao_min, tecnico_pessoa_id, tecnico_nome, checkin_em, checkout_em";
export function useTarefasEmServico(ativo: boolean) {
  const { org, ehMae, pronto } = useEscopoBms(), dia = hojeLisboa();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "tarefas", "em-servico", dia], enabled: ativo && pronto && ehMae, refetchInterval: 60_000,
    queryFn: async (): Promise<TarefaViva[]> => {
      const em = (n: number) => inicioDiaLisboa(somarDias(dia, n)).toISOString();
      const ler = (de: string, ate: string, abertas: boolean) => paginas<TarefaViva>((a, b) => {
        const q = dbBms.from("bmg_beta_tarefas").select(CAMPOS).eq("organization_id", org).is("deleted_at", null).gte("inicio_previsto", de).lt("inicio_previsto", ate);
        return (abertas ? q.in("estado", ["por_atribuir", "atribuida", "em_curso"]) : q.neq("estado", "cancelada")).order("inicio_previsto").order("id").range(a, b);
      });
      return (await Promise.all([ler(em(-14), em(0), true), ler(em(0), em(9), false)])).flat();
    },
  });
}
