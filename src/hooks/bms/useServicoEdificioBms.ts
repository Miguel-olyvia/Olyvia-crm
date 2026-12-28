// O trabalho marcado num edifício, seja de que contrato for. A mãe vê tudo; uma subempresa vê o que lhe está entregue (a RLS decide).
import { useQuery } from "@tanstack/react-query";
import { useEscopoBms } from "@/hooks/bms/useBms";
import { CHAVE_BMS, dbBms, paginas } from "@/hooks/bms/useOperacao";
import type { Rotina } from "@/lib/bms/tiposOperacao";

export function useRotinasDoEdificio(edificioId: string | undefined) {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "rotinas", "edificio", edificioId],
    enabled: pronto && !!edificioId,
    queryFn: () => paginas<Rotina>((a, b) => dbBms.from("bmg_beta_rotinas").select("*").eq("edificio_id", edificioId)
      .eq(ehMae ? "organization_id" : "empresa_responsavel_id", org).is("deleted_at", null).order("id").range(a, b)),
  });
}
