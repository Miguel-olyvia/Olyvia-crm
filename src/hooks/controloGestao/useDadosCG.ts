/**
 * Controlo de Gestão · lê em direto as RPCs `cg_*` da organização aberta e monta o objeto de dados da maquete.
 * Padrão de `useAtivos.ts`: sem novas tentativas, nunca mostra dados de outra organização, e classifica o erro.
 */
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useCompany } from "@/contexts/CompanyContext";
import { hrRpc } from "@/lib/hr/hrDb";
import { montarD, type BaseCG, type ExtraCG, type LinhagemCG } from "@/emylia/controloGestao/montarDados";
import linhagemApp from "@/emylia/controloGestao/linhagem.app.json";

export type EstadoCG = "a_carregar" | "ok" | "recusado" | "indisponivel" | "erro" | "sem_organizacao";

type Lida = { D: unknown; geradoEm: string } | "recusado" | "indisponivel";

const codigo = (e: unknown) => (e && typeof e === "object" && "code" in e ? String((e as { code?: unknown }).code) : "");

async function ler(fn: string, org: string) {
  const { data, error } = await hrRpc(fn, { p_org: org });
  if (error) throw error;
  return data;
}

export function useDadosCG() {
  const { activeCompany } = useCompany();
  const org = activeCompany?.id ?? null;
  const consulta = useQuery({
    queryKey: ["cg", "dados", org],
    enabled: org !== null,
    retry: false,
    staleTime: 60_000,
    refetchOnWindowFocus: true,
    placeholderData: (anterior, consultaAnterior) => (consultaAnterior?.queryKey[2] === org ? keepPreviousData(anterior) : undefined),
    queryFn: async (): Promise<Lida> => {
      try {
        const [base, funil, operacao, compras, agentes] = await Promise.all([
          ler("cg_ler_base", org!),
          ler("cg_ler_funil", org!),
          ler("cg_ler_operacao", org!),
          ler("cg_ler_compras", org!),
          ler("cg_ler_agentes", org!),
        ]);
        const extra: ExtraCG = { ...(funil || {}), ...(operacao || {}), ...(compras || {}), ...(agentes || {}) };
        const b = base as BaseCG;
        return { D: montarD(b, extra, linhagemApp as LinhagemCG), geradoEm: b.gerado_em };
      } catch (e) {
        const c = codigo(e);
        if (c === "42501") return "recusado";
        if (c === "PGRST202" || c === "42883") return "indisponivel";
        // sem captureFlowError: acrescentar um fluxo novo ao BusinessFlow seria mexer na observabilidade (outro módulo)
        console.error("controlo-gestao: falha ao ler", e);
        throw e;
      }
    },
  });
  const lida = consulta.data;
  const dados = lida && lida !== "recusado" && lida !== "indisponivel" ? lida : null;
  const estado: EstadoCG = org === null ? "sem_organizacao"
    : lida === "recusado" ? "recusado"
    : lida === "indisponivel" ? "indisponivel"
    : dados ? "ok" : consulta.error ? "erro" : "a_carregar";
  return { estado, dados, org, aAtualizar: consulta.isFetching, refazer: consulta.refetch };
}
