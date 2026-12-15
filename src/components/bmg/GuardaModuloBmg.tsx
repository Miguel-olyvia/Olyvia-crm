// BMG-Services (fase 1): a guarda das rotas de um módulo bmg_* (ex. /edificios/*). Ao contrário da GuardaModuloRota (que com o
// mapa vazio não faz nada, para a Mudelar ficar como hoje), um módulo bmg_* só abre se a empresa o tiver LIGADO (=== true):
//  - ligado → abre;
//  - o contexto da empresa ainda a chegar → espera (sem mandar embora quem tem o módulo);
//  - chegou e não está ligado (a Mudelar, mapa vazio, RPC em falta) → /home, em silêncio, sem montar a página nem pedir dados.
import type { ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { useCompany } from "@/contexts/CompanyContext";
import { useOrgContextoEstado } from "@/hooks/useOrgContexto";
import { moduloVisivel, type MapaModulos } from "@/lib/modulosOrg";

export type DecisaoGuarda = "abrir" | "esperar" | "sair";

/** A decisão (pura, para os testes). */
export function decidirGuardaBmg(modulo: string, e: { modulos: MapaModulos; carregado: boolean; aCarregarEmpresas: boolean; temEmpresa: boolean }): DecisaoGuarda {
  if (moduloVisivel(modulo, e.modulos)) return "abrir";
  if (e.aCarregarEmpresas || (e.temEmpresa && !e.carregado)) return "esperar";
  return "sair";
}

export function GuardaModuloBmg({ modulo, children }: { modulo: string; children: ReactNode }) {
  const { activeCompany, isLoading } = useCompany();
  const { contexto, carregado } = useOrgContextoEstado(activeCompany?.id);
  const d = decidirGuardaBmg(modulo, { modulos: contexto.modulos, carregado, aCarregarEmpresas: isLoading, temEmpresa: !!activeCompany });
  if (d === "abrir") return <>{children}</>;
  if (d === "esperar") {
    return <p role="status" className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />A carregar…</p>;
  }
  return <Navigate to="/home" replace />;
}

export default GuardaModuloBmg;
