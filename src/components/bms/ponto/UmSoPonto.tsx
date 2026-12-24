// Um só relógio de ponto (24/12/2026): nas empresas da BMG, o ponto marca-se em /bmg/ponto, com o sítio onde a pessoa está. O endereço antigo
// do RH leva lá; os separadores dele (mês, horas extra, justificações) continuam a abrir. Nas outras empresas não muda nada.
import type { ReactNode } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { decidirGuardaBmg } from "@/components/bmg/GuardaModuloBmg";
import { useCompany } from "@/contexts/CompanyContext";
import { useMeuPonto } from "@/hooks/bms/usePontoBms";
import { useOrgContextoEstado } from "@/hooks/useOrgContexto";
import { Carregando, ErroLeitura } from "../pecas";

export default function UmSoPonto({ children }: { children: ReactNode }) {
  const [params] = useSearchParams(), { activeCompany, isLoading } = useCompany(), { contexto, carregado } = useOrgContextoEstado(activeCompany?.id), aba = params.get("aba");
  const decisao = decidirGuardaBmg("bmg_rh", { modulos: contexto.modulos, carregado, aCarregarEmpresas: isLoading, temEmpresa: !!activeCompany });
  if (decisao === "esperar") return <Carregando />;
  return decisao === "abrir" && (!aba || aba === "picar") ? <SePuder>{children}</SePuder> : <>{children}</>;
}
/** Só leva ao ponto novo quem lá consegue marcar: sem a base pronta ou sem ficha, fica o ecrã de sempre. */
function SePuder({ children }: { children: ReactNode }) {
  const meu = useMeuPonto();
  // um erro não pode abrir o relógio antigo em silêncio: ficava uma picagem sem o sítio
  if (meu.isError) return <div className="py-6"><ErroLeitura erro={meu.error} /></div>;
  if (meu.isPending) return <Carregando />;
  return meu.data?.pessoa ? <Navigate to="/bmg/ponto" replace /> : <>{children}</>;
}
