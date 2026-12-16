// BMLar Beta: a guarda de uma rota /bmg/* que abre com QUALQUER um de vários módulos bmg_* (ex. a ficha do edifício: a BMG Services
// abre-a pelo CRM, bmg_crm; a subempresa pelos «Edifícios onde trabalham», bmg_edificios_trabalho). Mesma decisão de GuardaModuloBmg.
import type { ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { useCompany } from "@/contexts/CompanyContext";
import { useOrgContextoEstado } from "@/hooks/useOrgContexto";
import { decidirGuardaBmg } from "@/components/bmg/GuardaModuloBmg";

export function GuardaModuloBmgAlgum({ modulos, children }: { modulos: string[]; children: ReactNode }) {
  const { activeCompany, isLoading } = useCompany();
  const { contexto, carregado } = useOrgContextoEstado(activeCompany?.id);
  const estado = { modulos: contexto.modulos, carregado, aCarregarEmpresas: isLoading, temEmpresa: !!activeCompany };
  const decisoes = modulos.map((m) => decidirGuardaBmg(m, estado));
  if (decisoes.includes("abrir")) return <>{children}</>;
  if (decisoes.includes("esperar")) {
    return <p role="status" className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />A carregar…</p>;
  }
  return <Navigate to="/home" replace />;
}

export default GuardaModuloBmgAlgum;
