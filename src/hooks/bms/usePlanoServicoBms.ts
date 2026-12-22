// O plano de serviço de um contrato: lê os ativos dos edifícios do cliente e cria as rotinas todas de uma vez.
import { useQuery } from "@tanstack/react-query";
import type { RotinaProposta } from "@/components/bms/contratos/planoServico";
import { mensagemErro, useEscopoBms, useSubempresas } from "@/hooks/bms/useBms";
import { CHAVE_BMS, dbBms, lerBms, useEscreverBms } from "@/hooks/bms/useOperacao";
import { TIPO_NEGOCIO_DO_SERVICO, type Ativo } from "@/lib/bms/tipos";
import type { Rotina } from "@/lib/bms/tiposOperacao";

const PAGINA = 1000;
export function usePlanoDoContrato(edificioIds: readonly string[]) {
  const { org, ehMae, pronto } = useEscopoBms();
  const ids = [...edificioIds].sort();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "plano-ativos", ids.join(",")],
    enabled: pronto && ehMae && ids.length > 0,
    queryFn: async () => {
      type L = Pick<Ativo, "id" | "edificio_id" | "tipo" | "nome" | "area_m2" | "incluido_contrato">;
      const tudo: L[] = [];
      for (let i = 0; ; i += PAGINA) {
        const p = await lerBms<L[]>(dbBms.from("bmg_beta_ativos").select("id, edificio_id, tipo, nome, area_m2, incluido_contrato").eq("organization_id", org).in("edificio_id", ids).is("deleted_at", null).order("id").range(i, i + PAGINA - 1));
        tudo.push(...p);
        if (p.length < PAGINA) return tudo;
      }
    },
  });
}

/** As rotinas ativas de todos os contratos ativos nestes edifícios: o que outro contrato já trata não se propõe outra vez. */
export function useRotinasDosEdificios(edificioIds: readonly string[]) {
  const { org, ehMae, pronto } = useEscopoBms();
  const ids = [...edificioIds].sort();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "rotinas", "edificios", ids.join(",")],
    enabled: pronto && ehMae && ids.length > 0,
    queryFn: async () => {
      const tudo: Rotina[] = [], ativos = new Set((await lerBms<{ id: string }[]>(dbBms.from("bmg_beta_contratos").select("id").eq("organization_id", org).eq("estado", "ativo").is("deleted_at", null))).map((c) => c.id));
      for (let i = 0; ; i += PAGINA) {
        const p = await lerBms<Rotina[]>(dbBms.from("bmg_beta_rotinas").select("*").eq("organization_id", org).in("edificio_id", ids).eq("ativa", true).is("deleted_at", null).order("id").range(i, i + PAGINA - 1));
        tudo.push(...p.filter((r) => ativos.has(r.contrato_id)));
        if (p.length < PAGINA) return tudo;
      }
    },
  });
}

/** Quantas rotinas ativas têm os contratos dados (para saber se já há trabalho marcado). */
export function useRotinasAtivas(contratoIds: readonly string[]) {
  const { org, ehMae, pronto } = useEscopoBms();
  const ids = [...contratoIds].sort();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "rotinas", "ativas", ids.join(",")],
    enabled: pronto && ehMae && ids.length > 0,
    queryFn: async () => (await lerBms<{ id: string }[]>(dbBms.from("bmg_beta_rotinas").select("id").eq("organization_id", org).in("contrato_id", ids).eq("ativa", true).is("deleted_at", null).limit(1))).length > 0,
  });
}

/** As rotinas entram todas num só pedido (ou nenhuma) e a base cria logo as tarefas. */
export function useCriarPlano() {
  const { data: empresas } = useSubempresas();
  return useEscreverBms<{ contratoId: string; rotinas: readonly RotinaProposta[] }, { n: number; aviso: string | null }>(async ({ contratoId, rotinas }, org) => {
    const empresa = (s: RotinaProposta["servico"]) => empresas?.find((e) => e.tipoNegocio === TIPO_NEGOCIO_DO_SERVICO[s])?.id ?? null;
    const l = await lerBms<{ id: string }[]>(dbBms.from("bmg_beta_rotinas").insert(rotinas.map(({ chave: _c, ...r }) => ({ ...r, organization_id: org, contrato_id: contratoId, empresa_responsavel_id: empresa(r.servico), ativa: true }))).select("id"));
    try {
      return { n: Number((await lerBms<number | null>(dbBms.rpc("bmg_beta_gerar_tarefas", { p_org: org }))) ?? 0), aviso: null };
    } catch (e) {
      return { n: l.length, aviso: mensagemErro(e) };
    }
  }, (r) => (r.aviso ? `As rotinas ficaram criadas, mas as tarefas ainda não: ${r.aviso}` : `Plano a andar: ${r.n === 1 ? "1 tarefa marcada" : `${r.n} tarefas marcadas`}`));
}
