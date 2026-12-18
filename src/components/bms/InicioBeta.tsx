// BMLar Beta (18/12/2026): o «Hoje» (/home) é o ecrã de arranque da Mudelar (negócios, obras, a minha agenda). A especificação das
// 4 empresas BMG não o tem (secções 4.2 e 4.3), por isso numa empresa Beta o /home abre logo o primeiro ecrã de trabalho:
// a BMG Services nos Pedidos, uma subempresa na Agenda. Nas outras empresas (a Mudelar, o Grupo BMLar, o agrupador BMLar Beta)
// não muda nada: sem os módulos bmg_* novos ligados, mostra o «Hoje» de sempre, sem esperar por nada.
import type { ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { useOrgContextoAtivo } from "@/hooks/useOrgContexto";
import { moduloVisivel, type MapaModulos } from "@/lib/modulosOrg";

/** O primeiro ecrã de uma empresa Beta, ou null se a empresa não é Beta (pura, para os testes). */
export function destinoInicioBeta(modulos: MapaModulos | null | undefined): string | null {
  if (!moduloVisivel("bmg_overview", modulos)) return null;
  if (moduloVisivel("bmg_crm", modulos)) return "/bmg/pedidos";
  if (moduloVisivel("bmg_tecnicos", modulos)) return "/bmg/agenda";
  return null;
}

export function InicioBeta({ children }: { children: ReactNode }) {
  const { modulos } = useOrgContextoAtivo();
  const destino = destinoInicioBeta(modulos);
  return destino ? <Navigate to={destino} replace /> : <>{children}</>;
}
