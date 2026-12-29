// BMLar Beta (18/12/2026): o «Hoje» (/home) é o ecrã de arranque da Mudelar (negócios, obras, a minha agenda). A especificação das
// 4 empresas BMG não o tem (secções 4.2 e 4.3), por isso numa empresa Beta o /home abre logo o primeiro ecrã de trabalho:
// a BMG Services no «Hoje» dela (23/12/2026: tudo o que espera pela equipa), uma subempresa na Agenda. Nas outras empresas (a Mudelar, o Grupo BMLar, o agrupador BMLar Beta)
// não muda nada: sem os módulos bmg_* novos ligados, mostra o «Hoje» de sempre, sem esperar por nada.
import type { ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { useOrgContextoAtivo } from "@/hooks/useOrgContexto";
import { moduloVisivel, type MapaModulos } from "@/lib/modulosOrg";

/** As mesmas do Pipeline e das Tarefas. O /home das outras empresas continua a pedir só sessão. */
const PERMISSOES_HOJE = ["bmg.comercial.ver", "bmg.edificios.ver", "pessoas.view"];

/** O primeiro ecrã de uma empresa Beta («/home» é o «Hoje» da BMG Services), ou null se a empresa não é Beta (pura, para os testes). */
export function destinoInicioBeta(modulos: MapaModulos | null | undefined): "/home" | "/bmg/agenda" | "/rh-exemplo/pessoas" | null {
  // Uma empresa só com o RH (a BMInvest): não tem operação, começa nas pessoas.
  if (!moduloVisivel("bmg_overview", modulos)) return moduloVisivel("bmg_rh", modulos) ? "/rh-exemplo/pessoas" : null;
  if (moduloVisivel("bmg_crm", modulos)) return "/home";
  if (moduloVisivel("bmg_tecnicos", modulos)) return "/bmg/agenda";
  return null;
}

export function InicioBeta({ hoje, children }: { /** O «Hoje» da BMG Services. */ hoje: ReactNode; children: ReactNode }) {
  const { modulos } = useOrgContextoAtivo();
  const destino = destinoInicioBeta(modulos);
  return destino === "/home" ? <ProtectedRoute permissions={PERMISSOES_HOJE}>{hoje}</ProtectedRoute> : destino ? <Navigate to={destino} replace /> : <>{children}</>;
}
