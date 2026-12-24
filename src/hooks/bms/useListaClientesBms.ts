// O que a lista de clientes lê para dizer o que está a decorrer em cada um (24/12/2026). Uma leitura por tabela para todos os clientes, às
// mil linhas; nunca uma por cliente. Só a BMG Services.
import { useQuery } from "@tanstack/react-query";
import type { ContratoLista, DadosLista, FaturaLista, PedidoLista, RotinaLista, TarefaLista } from "@/components/bms/clientes/regrasLista";
import { hoje } from "@/components/bms/contratos/regrasContratos";
import { faltaSqlDoPercurso } from "@/components/bms/percurso/regrasPercurso";
import { useEscopoBms } from "@/hooks/bms/useBms";
import { paginas } from "@/hooks/bms/useHojeBms";
import { CHAVE_BMS, dbBms } from "@/hooks/bms/useOperacao";
import { ESTADOS_PEDIDO } from "@/lib/bms/tiposOperacao";

/** Para trás procura-se o que ficou por fazer; para a frente, os próximos serviços; dos feitos, só os últimos dias. */
const ATRASADOS = 30, SEGUINTES = 21, FEITOS = 10;

export function useListaClientes() {
  const { org, ehMae, pronto } = useEscopoBms(), dia = hoje();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "lista-clientes", dia], enabled: pronto && ehMae, staleTime: 30_000, refetchInterval: 2 * 60_000,
    queryFn: async (): Promise<DadosLista> => {
      const em = (n: number) => new Date(Date.parse(`${dia}T00:00:00Z`) + n * 864e5).toISOString(), da = (t: string, c: string) => dbBms.from(`bmg_beta_${t}`).select(c).eq("organization_id", org);
      const tarefa = "id, cliente_id, edificio_id, servico, titulo, inicio_previsto, duracao_min, estado, tecnico_nome, checkin_em, checkout_em", abertos = ESTADOS_PEDIDO.filter((e) => !e.fechado).map((e) => e.id);
      const [contratos, rotinas, porFazer, feitas, pedidos, faturas] = await Promise.all([
        paginas<ContratoLista>((a, b) => da("contratos", "id, cliente_id, titulo, estado, data_inicio, data_fim, tem_avenca, valor_avenca, periodicidade_pagamento, linhas:conteudo->linhas").is("deleted_at", null).order("id").range(a, b)),
        paginas<RotinaLista>((a, b) => da("rotinas", "id, contrato_id, edificio_id, servico, nome, frequencia, dias_semana, hora_inicio").eq("ativa", true).is("deleted_at", null).order("id").range(a, b)),
        paginas<TarefaLista>((a, b) => da("tarefas", tarefa).is("deleted_at", null).in("estado", ["por_atribuir", "atribuida", "em_curso"]).gte("inicio_previsto", em(-ATRASADOS)).lt("inicio_previsto", em(SEGUINTES)).order("id").range(a, b)),
        paginas<TarefaLista>((a, b) => da("tarefas", tarefa).is("deleted_at", null).eq("estado", "concluida").gte("inicio_previsto", em(-FEITOS)).order("id").range(a, b)),
        paginas<PedidoLista>((a, b) => da("pedidos", "id, cliente_id, titulo, estado, tipo").in("estado", abertos).is("deleted_at", null).order("id").range(a, b)),
        paginas<FaturaLista>((a, b) => da("faturas", "cliente_id, total, vencimento, pagamento_avisado_em").eq("estado", "preparada").order("id").range(a, b)).catch((e) => { if (faltaSqlDoPercurso(e)) return null; throw e; }),
      ]);
      return { contratos, rotinas, tarefas: [...porFazer, ...feitas], pedidos, faturas };
    },
  });
}
