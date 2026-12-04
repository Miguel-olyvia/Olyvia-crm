// Lê os sinais da campanha de emails (tabela campanha_sinais) das pessoas da página de leads.
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { CampanhaSinal } from "@/components/leads/CampanhaSinais";

const COLUNAS = "id, entity_id, kind, campaign, brand, email_code, gift, preferred_time, message, answer, outcome, notes, author, contact_name, contact_email, contact_phone, occurred_at";

/** Os sinais das pessoas da página, agrupados por entity_id (mais recente primeiro). */
export function useCampanhaSinais(entityIds: string[]) {
  const ids = [...new Set(entityIds.filter(Boolean))].sort();
  return useQuery({
    queryKey: ["campanha_sinais", ids],
    enabled: ids.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      const mapa = new Map<string, CampanhaSinal[]>();
      for (let i = 0; i < ids.length; i += 100) {
        const { data, error } = await supabase
          // a tabela é nova e ainda não está nos tipos gerados
          .from("campanha_sinais" as never)
          .select(COLUNAS)
          .in("entity_id", ids.slice(i, i + 100))
          .order("occurred_at", { ascending: false });
        // Sem a tabela (ainda não aplicada) ou sem acesso: não mostra nada, não parte a página.
        if (error) return mapa;
        for (const s of (data ?? []) as unknown as CampanhaSinal[]) {
          const lista = mapa.get(s.entity_id) ?? [];
          lista.push(s);
          mapa.set(s.entity_id, lista);
        }
      }
      return mapa;
    },
  });
}

