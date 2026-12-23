// O técnico fixo de cada rotina (22/12/2026, migração 20270169850000). Sem ela, os contratos e as rotinas trabalham como antes.
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { faltaSqlDoPercurso } from "@/components/bms/percurso/regrasPercurso";
import { DIAS_A_FRENTE, textoEntrega, type AgendaTecnicos, type TarefaOcupa } from "@/components/bms/contratos/tecnicoRotina";
import { ESTADOS_QUE_OCUPAM, inicioDiaLisboa, somarDias } from "@/components/bms/tarefas/regrasTarefas";
import { useEscopoBms, useSubempresas } from "@/hooks/bms/useBms";
import { CHAVE_BMS, dbBms, lerBms, useEscreverBms, useTecnicosBeta } from "@/hooks/bms/useOperacao";
import { useAusenciasTecnicos, useHojeLisboa } from "@/hooks/bms/useTarefasBms";
import { TIPO_NEGOCIO_DO_SERVICO, type Servico } from "@/lib/bms/tipos";
import type { Rotina } from "@/lib/bms/tiposOperacao";

/** `true` quando a base já guarda o técnico da rotina. */
export function useTemTecnicoFixo(): { tem: boolean; lido: boolean; error: unknown } {
  const { org, ehMae, pronto } = useEscopoBms();
  const q = useQuery({
    queryKey: [CHAVE_BMS, org, "tem-tecnico-fixo"], enabled: pronto && ehMae, staleTime: 5 * 60_000,
    queryFn: async () => {
      try { await lerBms(dbBms.from("bmg_beta_rotinas").select("id, tecnico_pessoa_id").limit(1)); return true; } catch (e) { if (faltaSqlDoPercurso(e)) return false; throw e; }
    },
  });
  return { tem: q.data === true, lido: q.data != null, error: q.error };
}

const PAGINA = 1000;
/** Os técnicos e o que já têm marcado nas próximas quatro semanas, para se ver logo quem pode. */
export function useAgendaTecnicos(ativo: boolean): { agenda: AgendaTecnicos | null; aLer: boolean; erro: unknown; erroAusencias: unknown } {
  const { org, ehMae, pronto } = useEscopoBms(), hoje = useHojeLisboa(), ate = somarDias(hoje, DIAS_A_FRENTE);
  const tecnicos = useTecnicosBeta(), empresas = useSubempresas();
  const tarefas = useQuery({
    queryKey: [CHAVE_BMS, org, "tarefas", "ocupam", hoje], enabled: ativo && pronto && ehMae,
    queryFn: async () => {
      const tudo: TarefaOcupa[] = [];
      for (let i = 0; ; i += PAGINA) {
        const p = await lerBms<TarefaOcupa[]>(dbBms.from("bmg_beta_tarefas").select("id, inicio_previsto, duracao_min, tecnico_pessoa_id, rotina_id").eq("organization_id", org).is("deleted_at", null)
          .in("estado", ESTADOS_QUE_OCUPAM as string[]).gte("inicio_previsto", inicioDiaLisboa(somarDias(hoje, -1)).toISOString()).lt("inicio_previsto", inicioDiaLisboa(somarDias(ate, 2)).toISOString()).order("id").range(i, i + PAGINA - 1));
        tudo.push(...p);
        if (p.length < PAGINA) return tudo;
      }
    },
  });
  const filhas = useMemo(() => new Set((empresas.data ?? []).map((e) => e.id)), [empresas.data]);
  const meus = useMemo(() => (tecnicos.data ?? []).filter((t) => filhas.has(t.empresa_id)), [tecnicos.data, filhas]);
  const ausencias = useAusenciasTecnicos(useMemo(() => (ativo ? meus.map((t) => t.pessoa_id) : []), [ativo, meus]), hoje, somarDias(ate, 1));
  const agenda = useMemo<AgendaTecnicos | null>(() => {
    if (!tarefas.data || !tecnicos.data || !empresas.data) return null;
    const deQuem = new Map(empresas.data.map((e) => [e.tipoNegocio, e.id]));
    return { tecnicos: meus, tarefas: tarefas.data, ausencias: ausencias.data ?? new Map(), empresaDoServico: (s: Servico) => deQuem.get(TIPO_NEGOCIO_DO_SERVICO[s]) ?? null };
  }, [tarefas.data, tecnicos.data, empresas.data, meus, ausencias.data]);
  // sem as ausências lidas (ou recusadas) ainda não se propõe ninguém
  const aLer = ativo && (!agenda || ausencias.isLoading) && !(tarefas.error ?? tecnicos.error ?? empresas.error);
  return { agenda: aLer ? null : agenda, aLer, erro: tarefas.error ?? tecnicos.error ?? empresas.error, erroAusencias: ausencias.error };
}

/** `falta` são as rotinas que não chegaram a mudar (só acontece em grupos com mais de 100). */
export interface Entrega { tarefas: number; entregues: number; falta?: number }
/** Dá (ou tira) o técnico a uma ou a muitas rotinas; as tarefas por começar passam logo para ele. */
export async function darTecnico(rotinas: readonly string[], pessoa: string | null): Promise<Entrega> {
  const soma: Entrega = { tarefas: 0, entregues: 0 };
  // aos blocos: um edifício com centenas de rotinas não cabe no tempo de um pedido só. Se um falhar, repetir acaba o que faltou.
  for (let i = 0; i < rotinas.length; i += 100) {
    let r: Entrega;
    try {
      r = await lerBms<Entrega>(dbBms.rpc("bmg_beta_rotinas_tecnico", { p_rotinas: rotinas.slice(i, i + 100), p_pessoa: pessoa }));
    } catch (e) {
      if (i === 0) throw e;
      console.warn("BMG: só parte das rotinas mudou de técnico.", e);
      return { ...soma, falta: rotinas.length - i }; // o que já mudou está gravado: diz-se, e o ecrã relê
    }
    soma.tarefas += r.tarefas; soma.entregues += r.entregues;
  }
  return soma;
}
export const useDarTecnicoRotinas = () => useEscreverBms<{ rotinas: readonly string[]; pessoa: string | null; nome: string | null }, Entrega>((v) => darTecnico(v.rotinas, v.pessoa), (r, v) => textoEntrega(v.nome, r));

/** Quem costuma fazer a rotina desta tarefa (null se não há técnico fixo, ou se a base ainda não o guarda). */
export function useTecnicoDaRotina(rotinaId: string | null) {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "rotinas", "tecnico", rotinaId], enabled: pronto && ehMae && !!rotinaId,
    queryFn: async () => {
      const r = await lerBms<Rotina | null>(dbBms.from("bmg_beta_rotinas").select("*").eq("id", rotinaId).eq("organization_id", org).maybeSingle());
      return r?.tecnico_pessoa_id ? { id: r.tecnico_pessoa_id, nome: r.tecnico_nome ?? "Técnico" } : null;
    },
  });
}
