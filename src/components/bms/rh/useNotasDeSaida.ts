// O que o mapa da contabilidade tem de dizer de quem saiu: motivo, iniciativa e se o aviso prévio foi cumprido.
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { hrFrom, isPermissionError } from "@/lib/hr/hrDb";
import { notaDaSaida, type LinhaDaSaida } from "./regrasSaida";

/** A base ainda não tem a tabela (o SQL por correr): o mapa sai na mesma, sem a nota. */
export const semTabela = (erro: unknown): boolean => ["42P01", "PGRST205", "42703", "PGRST204"].includes(String((erro as { code?: unknown } | null)?.code ?? ""));

const VAZIO: ReadonlyMap<string, string> = new Map();

export function useNotasDeSaida(organizationId: string | undefined): { notas: ReadonlyMap<string, string>; falhou: boolean } {
  const q = useQuery({
    queryKey: ["rh-saidas-notas", organizationId],
    enabled: Boolean(organizationId),
    queryFn: async (): Promise<LinhaDaSaida[]> => {
      const { data, error } = await hrFrom("pessoas_saidas")
        .select("pessoa_id, iniciativa, motivo, data_fim, aviso_exigido_dias, aviso_dado_dias, anulada_em")
        .eq("organization_id", organizationId)
        .is("anulada_em", null)
        .order("data_fim", { ascending: true });
      if (error) {
        if (semTabela(error) || isPermissionError(error)) return [];
        throw error;
      }
      return (data ?? []) as LinhaDaSaida[];
    },
  });
  const notas = useMemo(() => (q.data ? new Map(q.data.map((l) => [l.pessoa_id, notaDaSaida(l)])) : VAZIO), [q.data]);
  return { notas, falhou: q.isError };
}
