/**
 * As comissões comerciais do mês para o custo do RH: `cg_comissoes_rh(p_org, 'AAAA-MM', p_pessoa)` (Controlo de Gestão).
 * Só se pede a quem tem `hr.pessoas.retribuicao.view` (a RPC exige-a; sem ela nada se pede e não há linha).
 * A função ainda não existir na base (PGRST202 / 42883) ou recusar (42501) = `indisponivel`: o custo fica como antes, sem linha
 * «Comissão» e sem aviso. Outras falhas dão `erro` (o custo continua, sem comissão, e o ecrã avisa).
 */
import { useQuery } from "@tanstack/react-query";
import { useCompany } from "@/components/rh-exemplo/hooks/useCompany";
import { usePermissions } from "@/components/rh-exemplo/hooks/usePermissions";
import { hrRpc } from "@/lib/hr/hrDb";
import type { DadosComissoesRh } from "./comissaoCusto";

/** A mesma permissao de `useDadosCusto` (`PERMISSAO_VER_CUSTO`); escrita aqui para nao arrastar os hooks da base para este. */
const PERMISSAO_VER_CUSTO = "hr.pessoas.retribuicao.view";

export const CHAVE_COMISSOES_RH = "rh-comissoes";

export interface ComissoesDoMes {
  /** A resposta da RPC; `null` enquanto carrega, sem permissão, indisponível ou com erro. */
  dados: DadosComissoesRh | null;
  aCarregar: boolean;
  /** A função não existe (ou recusou): sem linha de comissão, sem aviso. */
  indisponivel: boolean;
  erro: string | null;
}

type Resposta = { indisponivel: true } | { indisponivel: false; dados: DadosComissoesRh };

const codigoDe = (e: unknown): string | null =>
  e && typeof e === "object" && "code" in e && typeof (e as { code: unknown }).code === "string" ? (e as { code: string }).code : null;

/** A função não existe na base, ou a base recusou: não é um defeito, só não há comissão para mostrar. */
const semComissao = (codigo: string | null): boolean => codigo === "PGRST202" || codigo === "42883" || codigo === "42501";

/** Normaliza a resposta (números que chegam em texto, listas em falta). */
export function dadosDaResposta(data: unknown, mes: string): DadosComissoesRh {
  const d = (data ?? {}) as Partial<DadosComissoesRh>;
  return {
    mes: d.mes ?? mes,
    codigo: d.codigo ?? null,
    periodo: d.periodo ?? null,
    pessoas: (d.pessoas ?? []).map((p) => ({
      ...p,
      calculada: Number(p.calculada ?? 0),
      confirmada: p.confirmada ? { ...p.confirmada, valor: Number(p.confirmada.valor) } : null,
      linhas: (p.linhas ?? []).map((l) => ({ ...l, valor: Number(l.valor ?? 0) })),
    })),
  };
}

/** `pessoaId`: só a pessoa (aba Custo da ficha); sem ele, a organização toda (módulo «Custos»). */
export function useComissoesDoMes(mes: string, pessoaId?: string | null): ComissoesDoMes {
  const { activeCompany } = useCompany();
  const org = activeCompany?.id ?? null;
  const { hasPermission, loading } = usePermissions();
  const podeVer = !loading && hasPermission(PERMISSAO_VER_CUSTO);
  const pessoa = pessoaId ?? null;
  const ativo = podeVer && org !== null && /^\d{4}-(0[1-9]|1[0-2])$/.test(mes);

  const consulta = useQuery({
    queryKey: [CHAVE_COMISSOES_RH, org, mes, pessoa],
    enabled: ativo,
    retry: false,
    queryFn: async (): Promise<Resposta> => {
      const { data, error } = await hrRpc("cg_comissoes_rh", { p_org: org, p_mes: mes, p_pessoa: pessoa });
      if (error) {
        if (semComissao(codigoDe(error))) return { indisponivel: true };
        throw new Error((error as { message?: string }).message ?? "erro");
      }
      return { indisponivel: false, dados: dadosDaResposta(data, mes) };
    },
  });

  const resposta = ativo ? consulta.data : undefined;
  return {
    dados: resposta && resposta.indisponivel === false ? resposta.dados : null,
    aCarregar: loading || (ativo && consulta.isLoading),
    indisponivel: resposta?.indisponivel === true,
    erro: ativo && consulta.error ? (consulta.error as Error).message : null,
  };
}
