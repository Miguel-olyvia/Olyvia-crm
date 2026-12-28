// 4/12/2026 (Rúben: «os técnicos [de fora], quando entram na Olyvia, só podem ver a tal screen e o seu calendário»). A conta com o perfil
// «Técnico de fora» (tecnico_fora, Equipas de obra › Acessos) só abre o /home, que lhe mostra o Hoje do técnico e a agenda dele. Qualquer
// outro endereço (o menu, um link, o endereço escrito à mão) volta ao /home. A base também só lhe dá o que negocios.obra.tecnico permite.
import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { LogOut } from "lucide-react";
import olyviaIcon from "@/assets/olyvia-icon.png";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useCompany, useCompanyOpcional } from "@/contexts/CompanyContext";
import { useSoPonto } from "@/components/bms/ponto/colaborador/papel";
import { PAPEL_TECNICO_FORA } from "@/emylia/equipa/acessosTecnicos";

const LIVRES = ["/", "/home", "/auth", "/reset-password"];
export const rotaDoTecnicoFora = (caminho: string): boolean => LIVRES.includes(caminho) || caminho.startsWith("/acesso-tecnico/");

/** Fora do CompanyProvider (testes, páginas soltas) não é técnico de fora. */
export function useTecnicoFora(): boolean {
  return useCompanyOpcional()?.userType === PAPEL_TECNICO_FORA;
}

export function SoTecnicoFora({ children }: { children: ReactNode }) {
  const fora = useTecnicoFora();
  const { pathname } = useLocation();
  if (fora && !rotaDoTecnicoFora(pathname)) return <Navigate to="/home" replace />;
  return <>{children}</>;
}

/** O que o técnico de fora não vê (a Olyvia por voz, que navega pela app toda). 28/12: nem quem só marca o ponto (BMG). */
export function NaoAoTecnicoFora({ children }: { children: ReactNode }) {
  const fora = useTecnicoFora(), soPonto = useSoPonto();
  return fora || soPonto ? null : <>{children}</>;
}

/** A moldura do técnico de fora: sem menu, sem chat, sem cabeçalho da empresa. O nome, a empresa e «Sair»; por baixo, o Hoje. */
export function LayoutTecnicoFora({ userName, children }: { userName: string; children: ReactNode }) {
  const { activeCompany } = useCompany();
  const sair = async () => { await supabase.auth.signOut(); window.location.assign("/auth"); };
  return (
    <div className="min-h-[100dvh] w-full bg-background">
      <header className="sticky top-0 z-40 flex h-14 items-center gap-3 border-b border-border bg-card/95 px-4 backdrop-blur">
        <span className="flex shrink-0 items-center gap-2 font-semibold"><img src={olyviaIcon} alt="" className="h-7 w-7" />Olyvia</span>
        <span className="ml-auto min-w-0 truncate text-sm text-muted-foreground">{userName}{activeCompany?.name ? <span className="hidden sm:inline"> · {activeCompany.name}</span> : null}</span>
        <span className="h-6 w-px shrink-0 bg-border" aria-hidden="true" />
        <Button type="button" variant="ghost" className="min-h-11 shrink-0" onClick={() => void sair()}><LogOut className="mr-1.5 h-4 w-4" aria-hidden="true" />Sair</Button>
      </header>
      <main className="w-full">{children}</main>
    </div>
  );
}
