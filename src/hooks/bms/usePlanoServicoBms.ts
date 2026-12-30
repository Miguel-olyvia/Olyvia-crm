// O plano de serviço de um contrato: lê os ativos dos edifícios do cliente e cria as rotinas todas de uma vez.
import { useQuery } from "@tanstack/react-query";
import type { RotinaProposta } from "@/components/bms/contratos/planoServico";
import { faltaSqlDoPercurso } from "@/components/bms/percurso/regrasPercurso";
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

/** O edifício do negócio de onde o contrato nasceu. */
export function useEdificioDoNegocio(negocioId: string | null) {
  const { org } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "negocio-edificio", negocioId], enabled: !!negocioId,
    queryFn: async () => (await lerBms<{ edificio_id: string | null } | null>(dbBms.from("bmg_beta_negocios").select("edificio_id").eq("id", negocioId!).maybeSingle()))?.edificio_id ?? null,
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

/** Quantas tarefas destas rotinas já estão na agenda de alguém. Às centenas, para o endereço não ficar comprido demais. */
async function contarEntregues(rotinas: readonly string[]): Promise<number> {
  let n = 0;
  for (let i = 0; i < rotinas.length; i += 100) {
    const { count, error } = await dbBms.from("bmg_beta_tarefas").select("id", { count: "exact", head: true }).in("rotina_id", rotinas.slice(i, i + 100)).eq("estado", "atribuida").is("deleted_at", null);
    if (error) throw error;
    n += count ?? 0;
  }
  return n;
}

/**
 * As rotinas entram todas num só pedido (ou nenhuma) e a base cria logo as tarefas. `tecnicos` diz quem faz cada rotina (pela chave);
 * sem ele (base sem técnico fixo) a coluna nem vai no pedido.
 */
export function useCriarPlano() {
  const { data: empresas } = useSubempresas();
  return useEscreverBms<{ contratoId: string; rotinas: readonly RotinaProposta[]; tecnicos?: ReadonlyMap<string, string | null> }, { n: number; entregues: number | null; aviso: string | null; semSql?: boolean }>(async ({ contratoId, rotinas, tecnicos }, org) => {
    const empresa = (s: RotinaProposta["servico"]) => empresas?.find((e) => e.tipoNegocio === TIPO_NEGOCIO_DO_SERVICO[s])?.id ?? null;
    // num só pedido todas as linhas têm de levar as mesmas colunas: ou vão em todas, ou em nenhuma
    const comPausas = rotinas.some((r) => r.feriados !== undefined || r.pausa_min !== undefined);
    const criar = (pausas: boolean) => lerBms<{ id: string }[]>(dbBms.from("bmg_beta_rotinas").insert(rotinas.map(({ chave, pessoa: _, feriados, pausa_min, ...r }) => ({ ...r, ...(pausas ? { feriados: feriados ?? true, pausa_min: pausa_min ?? 0 } : {}), organization_id: org, contrato_id: contratoId, empresa_responsavel_id: empresa(r.servico), ativa: true, ...(tecnicos ? { tecnico_pessoa_id: tecnicos.get(chave) ?? null } : {}) }))).select("id"));
    let semSql = false;
    const l = await criar(comPausas).catch((e) => { if (!comPausas || !faltaSqlDoPercurso(e)) throw e; semSql = true; return criar(false); });
    let n: number;
    try {
      n = Number((await lerBms<number | null>(dbBms.rpc("bmg_beta_gerar_tarefas", { p_org: org }))) ?? 0);
    } catch (e) {
      return { n: l.length, entregues: null, aviso: mensagemErro(e), semSql: false };
    }
    // a contagem é só para o aviso: se falhar, o plano está feito à mesma
    const entregues = tecnicos ? await contarEntregues(l.map((r) => r.id)).catch((e) => { console.warn("BMG: não se contaram as tarefas entregues.", e); return null; }) : null;
    return { n, entregues, aviso: null, semSql };
  }, (r) => (r.semSql ? "Plano a andar, mas os feriados também ficaram marcados. Falta correr o SQL «BMG 61B»." : r.aviso ? `As rotinas ficaram criadas, mas as tarefas ainda não: ${r.aviso}` : `Plano a andar: ${r.n === 1 ? "1 tarefa marcada" : `${r.n} tarefas marcadas`}${r.entregues == null ? "" : `, ${r.entregues} já na agenda dos técnicos`}`));
}
