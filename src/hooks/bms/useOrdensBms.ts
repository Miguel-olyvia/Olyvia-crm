// As ordens de trabalho (22/12/2026, migração 20270169600000): o supervisor dá-as a partir do 3D, o técnico recebe-as no Pulse.
import { useMemo } from "react";
import { faltaSqlDoPercurso } from "@/components/bms/percurso/regrasPercurso";
import { ESTADOS_QUE_OCUPAM, diaLisboa, inicioDiaLisboa, listaAtribuir, somarDias } from "@/components/bms/tarefas/regrasTarefas";
import { useEdificio, useSubempresas } from "@/hooks/bms/useBms";
import { dbBms, lerBms, useEscreverBms, useTarefas, useTecnicosBeta } from "@/hooks/bms/useOperacao";
import { useAusenciasTecnicos } from "@/hooks/bms/useTarefasBms";
import { TIPO_NEGOCIO_DO_SERVICO, type Servico } from "@/lib/bms/tipos";
import type { Tarefa } from "@/lib/bms/tiposOperacao";

const FALTA_SQL = "Nesta base ainda não se dão ordens. Falta correr o «BMG 5».";

/** Quem pode ir, do melhor para o pior: tem a especialidade, está livre a essa hora, trabalha na zona. */
export function useQuemPode(t: Pick<Tarefa, "id" | "inicio_previsto" | "duracao_min" | "especialidade" | "tecnico_pessoa_id" | "edificio_id"> & { servico: Servico }) {
  const dia = diaLisboa(t.inicio_previsto);
  // desde a véspera (uma tarefa longa pode entrar no dia) até ao fim do dia
  const tarefas = useTarefas({ de: inicioDiaLisboa(somarDias(dia, -1)).toISOString(), ate: inicioDiaLisboa(somarDias(dia, 1)).toISOString(), estados: ESTADOS_QUE_OCUPAM });
  const tecnicos = useTecnicosBeta(), empresas = useSubempresas(), edificio = useEdificio(t.edificio_id);
  const ids = useMemo(() => (tecnicos.data ?? []).map((x) => x.pessoa_id), [tecnicos.data]);
  const ausencias = useAusenciasTecnicos(ids, dia, dia);
  const { id, inicio_previsto, duracao_min, especialidade, tecnico_pessoa_id, servico } = t;
  const lista = useMemo(() => {
    const doDia = new Map<string, "dia" | "parcial">();
    for (const [k, v] of ausencias.data ?? []) { const [pessoa, d] = k.split("|"); if (pessoa && d === dia) doDia.set(pessoa, v); }
    return listaAtribuir(tecnicos.data ?? [], {
      tarefa: { id, inicio_previsto, duracao_min, especialidade, tecnico_pessoa_id }, tarefas: tarefas.data ?? [], edificio: edificio.data ?? null, ausencias: doDia,
      empresaDoServicoId: empresas.data?.find((e) => e.tipoNegocio === TIPO_NEGOCIO_DO_SERVICO[servico])?.id ?? null,
      empresasFilhas: empresas.data ? new Set(empresas.data.map((e) => e.id)) : undefined,
    });
  }, [tecnicos.data, tarefas.data, empresas.data, edificio.data, ausencias.data, dia, id, inicio_previsto, duracao_min, especialidade, tecnico_pessoa_id, servico]);
  return { lista, aLer: tarefas.isLoading || tecnicos.isLoading, erro: tecnicos.error ?? tarefas.error ?? empresas.error, erroAusencias: ausencias.error, semTecnicos: !!tecnicos.data && tecnicos.data.length === 0 };
}

export interface NovaOrdem { edificioId: string; ativoId: string | null; titulo: string; descricao: string; servico: Servico; inicio: string; duracaoMin: number; pessoaId: string | null; pessoaNome: string | null }
/** Cria a tarefa e entrega-a, tudo ou nada: se o técnico afinal está ocupado, não fica nada a meio. */
export function useDarOrdem() {
  return useEscreverBms<NovaOrdem, string>(
    async (v) => {
      try {
        return await lerBms<string>(dbBms.rpc("bmg_beta_ordem_dar", { p_dados: { edificio_id: v.edificioId, ativo_id: v.ativoId, titulo: v.titulo.trim(), descricao: v.descricao.trim(), servico: v.servico, inicio: v.inicio, duracao_min: v.duracaoMin, pessoa_id: v.pessoaId } }));
      } catch (e) {
        throw faltaSqlDoPercurso(e) ? new Error(FALTA_SQL) : e;
      }
    },
    (_r, v) => (v.pessoaNome ? `Ordem entregue a ${v.pessoaNome}` : "Ordem criada. Falta escolher quem vai"),
  );
}

/** O técnico abriu a ordem: a hora fica na tarefa e o supervisor vê-a. Numa base sem o SQL não acontece nada. */
export function useMarcarRecebida() {
  return useEscreverBms<string, string | null>(async (tarefaId) => {
    try { return await lerBms<string | null>(dbBms.rpc("bmg_beta_tarefa_recebida", { p_tarefa: tarefaId })); } catch (e) { if (faltaSqlDoPercurso(e)) return null; throw e; }
  }, null);
}

/** Acabar a tarefa e dizer como ficou o equipamento. Numa base sem o SQL acaba-se a tarefa como antes. */
export function useFecharTarefa() {
  return useEscreverBms<{ tarefaId: string; notas: string; fotos: string[]; resolvido: boolean | null }, { semSql: boolean }>(async ({ tarefaId, notas, fotos, resolvido }) => {
    const base = { p_tarefa: tarefaId, p_notas: notas.trim(), p_fotos: fotos };
    if (resolvido === null) { await lerBms(dbBms.rpc("bmg_beta_tarefa_checkout", base)); return { semSql: false }; }
    try { await lerBms(dbBms.rpc("bmg_beta_tarefa_fechar", { ...base, p_resolvido: resolvido })); return { semSql: false }; } catch (e) { if (!faltaSqlDoPercurso(e)) throw e; }
    await lerBms(dbBms.rpc("bmg_beta_tarefa_checkout", base));
    return { semSql: true };
  }, (r, v) => (r.semSql ? "Tarefa concluída, mas o estado do equipamento não ficou registado: falta correr o «BMG 5»." : v.resolvido === false ? "Tarefa concluída. O supervisor fica a saber que ainda não funciona." : "Tarefa concluída."));
}
