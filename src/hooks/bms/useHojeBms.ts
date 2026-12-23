// O que o «Hoje» lê além do que os outros ecrãs já leem: mudanças de equipamento pedidas, avenças ativas com e sem plano, e as
// estrelas dos clientes. Só a BMG Services.
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { hoje } from "@/components/bms/contratos/regrasContratos";
import { mediaPorTecnico, type AvaliacaoLida, type ContratoCurto, type PedidoDeEquipamento } from "@/components/bms/hoje/regrasHoje";
import { faltaSqlDoPercurso } from "@/components/bms/percurso/regrasPercurso";
import { useEscopoBms } from "@/hooks/bms/useBms";
import { CHAVE_BMS, dbBms, lerBms } from "@/hooks/bms/useOperacao";

const PAGINA = 1000;
/** Lê tudo, às mil linhas. */
export async function paginas<T>(pagina: (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: unknown }>): Promise<T[]> {
  const tudo: T[] = [];
  for (let i = 0; ; i += PAGINA) {
    const p = await lerBms<T[]>(pagina(i, i + PAGINA - 1));
    tudo.push(...p);
    if (p.length < PAGINA) return tudo;
  }
}

/** As mudanças de equipamento que os clientes pediram e ninguém decidiu. */
export function useEquipamentosPorDecidir() {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "alteracoes-ativos", "pendentes"], enabled: pronto && ehMae, refetchInterval: 5 * 60_000,
    queryFn: async (): Promise<PedidoDeEquipamento[]> => {
      try {
        return await lerBms<PedidoDeEquipamento[]>(dbBms.from("bmg_beta_alteracoes_ativos").select("id, edificio_id, acao, created_at").eq("organization_id", org).eq("estado", "pendente").is("deleted_at", null).order("created_at").limit(200));
      } catch (e) { if (faltaSqlDoPercurso(e)) return []; throw e; }
    },
  });
}

/** As avenças ativas e quais já têm trabalho marcado. */
export function useAvencasAtivas() {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "contratos", "ativos-e-planos"], enabled: pronto && ehMae,
    queryFn: async () => {
      const [contratos, rotinas] = await Promise.all([
        paginas<ContratoCurto>((a, b) => dbBms.from("bmg_beta_contratos").select("id, cliente_id, titulo, data_fim").eq("organization_id", org).eq("estado", "ativo").is("deleted_at", null).order("id").range(a, b)),
        paginas<{ contrato_id: string }>((a, b) => dbBms.from("bmg_beta_rotinas").select("id, contrato_id").eq("organization_id", org).eq("ativa", true).is("deleted_at", null).order("id").range(a, b)),
      ]);
      return { contratos, comRotinas: new Set(rotinas.map((r) => r.contrato_id)) };
    },
  });
}

const DIAS_AVALIACOES = 90;
/** As estrelas dos últimos 90 dias, com o serviço e quem o fez. A base só as mostra à BMG Services. */
export function useAvaliacoesRecentes() {
  const { org, ehMae, pronto } = useEscopoBms(), dia = hoje();
  const q = useQuery({
    queryKey: [CHAVE_BMS, org, "avaliacoes", "recentes", dia], enabled: pronto && ehMae, staleTime: 60_000,
    queryFn: async () => {
      try {
        const desde = new Date(Date.parse(`${dia}T00:00:00Z`) - DIAS_AVALIACOES * 864e5).toISOString();
        const lista = await paginas<AvaliacaoLida>((a, b) => dbBms.from("bmg_beta_avaliacoes").select("tarefa_id, edificio_id, estrelas, comentario, pre_visualizacao, created_at").eq("organization_id", org).gte("created_at", desde).order("created_at", { ascending: false }).order("tarefa_id").range(a, b));
        const ids = lista.map((x) => x.tarefa_id), blocos: string[][] = [];
        for (let i = 0; i < ids.length; i += 100) blocos.push(ids.slice(i, i + 100));
        const tarefas = (await Promise.all(blocos.map((b) => lerBms<{ id: string; titulo: string; tecnico_pessoa_id: string | null }[]>(dbBms.from("bmg_beta_tarefas").select("id, titulo, tecnico_pessoa_id").in("id", b))))).flat();
        return { lista, tarefas };
      } catch (e) { if (faltaSqlDoPercurso(e)) return { lista: [], tarefas: [] }; throw e; }
    },
  });
  const titulo = useMemo(() => new Map((q.data?.tarefas ?? []).map((t) => [t.id, t.titulo])), [q.data]);
  const porTecnico = useMemo(() => mediaPorTecnico(q.data?.lista ?? [], new Map((q.data?.tarefas ?? []).map((t) => [t.id, t.tecnico_pessoa_id]))), [q.data]);
  return { lista: q.data?.lista ?? [], titulo, porTecnico, error: q.error, lidas: !!q.data };
}
