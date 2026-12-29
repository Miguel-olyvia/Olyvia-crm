// O que o catálogo lê a mais do que os outros ecrãs já leem: tudo o que há nos edifícios, só com as colunas precisas. Só a BMG Services.
import { useQuery } from "@tanstack/react-query";
import type { AtivoCatalogo } from "@/components/bms/catalogo/regrasCatalogo";
import { useEscopoBms } from "@/hooks/bms/useBms";
import { CHAVE_BMS, dbBms, paginas } from "@/hooks/bms/useOperacao";

export function useAtivosDoCatalogo() {
  const { org, ehMae, pronto } = useEscopoBms();
  return useQuery({
    queryKey: [CHAVE_BMS, org, "catalogo", "ativos"], enabled: pronto && ehMae, staleTime: 60_000,
    queryFn: () => paginas<AtivoCatalogo>((a, b) => dbBms.from("bmg_beta_ativos").select("id, edificio_id, tipo, nome, categoria, estado, area_m2").eq("organization_id", org).is("deleted_at", null).order("id").range(a, b)),
  });
}
