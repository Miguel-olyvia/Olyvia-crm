import { ReactNode, useState, useEffect, memo, useMemo } from "react";
import { useNavigate, useLocation, Outlet } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Menu } from "lucide-react";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { SidebarProvider } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/AppSidebar";
import { TopHeader } from "@/components/TopHeader";

import { InternalChatWidget } from "@/components/chat/InternalChatWidget";
import { SupportAccessBanner } from "@/components/platform/SupportAccessBanner";
import { NoOrganizationState } from "@/components/NoOrganizationState";
import { OlyviaLoader } from "@/components/ui/olyvia-loader";
import { useCompany } from "@/contexts/CompanyContext";
import { useTranslation } from "@/hooks/useTranslation";
import { usePedidoPaginaInteira } from "@/hooks/usePaginaInteira";
import { LayoutTecnicoFora } from "@/components/SoTecnicoFora";
import { useSecundariosLivres } from "@/lib/prioridadeCarga";
import { PAPEL_TECNICO_FORA } from "@/emylia/equipa/acessosTecnicos";

interface LayoutProps {
  children?: ReactNode;
  fullWidth?: boolean;
}

const IDLE_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes
/** A última atividade em qualquer separador deste browser (Date.now()). */
const CHAVE_ATIVIDADE = "olyvia.ultimaAtividade";

const Layout = ({ children, fullWidth = false }: LayoutProps) => {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { userType: contextUserType } = useCompany();
  const [userName, setUserName] = useState<string>("");
  const [isLoading, setIsLoading] = useState(true);

  // Idle timeout — auto logout after 30 min inactivity
  // 11/12 (Rúben: a sessão caía de hora a hora): a inatividade era contada por separador e o signOut() era global. Um separador esquecido
  // (sem rato nem teclado) deitava fora, ao fim de 30 min, a sessão de TODOS os separadores e aparelhos, incluindo aquele em que se estava a
  // trabalhar (registos do Auth: POST /logout às 12:15:30 e 13:31:49). Agora a última atividade é comum a todos os separadores deste
  // browser (localStorage) e só se sai quando todos estão parados há 30 min, e só neste browser (scope "local").
  useEffect(() => {
    let timeoutId: ReturnType<typeof setTimeout>;
    let ultimaEscrita = 0;
    const lerUltima = (): number => {
      try { return Number(localStorage.getItem(CHAVE_ATIVIDADE)) || 0; } catch { return 0; }
    };
    const marcar = () => {
      const agora = Date.now();
      if (agora - ultimaEscrita < 10_000) return; // no máximo uma escrita a cada 10 s
      ultimaEscrita = agora;
      try { localStorage.setItem(CHAVE_ATIVIDADE, String(agora)); } catch { /* sem localStorage: conta só este separador */ }
    };
    const agendar = (ms: number) => {
      clearTimeout(timeoutId);
      timeoutId = setTimeout(async () => {
        const parado = Date.now() - Math.max(lerUltima(), ultimaEscrita);
        if (parado < IDLE_TIMEOUT_MS) { agendar(IDLE_TIMEOUT_MS - parado + 1000); return; } // outro separador esteve ativo
        console.log("[Layout] Idle timeout reached, signing out");
        await supabase.auth.signOut({ scope: "local" });
        navigate("/auth", { replace: true });
      }, ms);
    };
    const resetTimer = () => { marcar(); agendar(IDLE_TIMEOUT_MS); };

    const events = ["mousemove", "keydown", "click", "scroll", "touchstart"];
    events.forEach((e) => window.addEventListener(e, resetTimer, { passive: true }));
    resetTimer();

    return () => {
      clearTimeout(timeoutId);
      events.forEach((e) => window.removeEventListener(e, resetTimer));
    };
  }, [navigate]);

  const typeTranslationKeys: Record<string, string> = {
    system_admin: "users.form.systemAdmin",
    tenant_admin: "users.form.tenantAdmin",
    company_admin: "users.form.companyAdmin",
    business_unit_admin: "users.form.businessUnitAdmin",
    department_admin: "users.form.departmentAdmin",
    worker_user: "users.form.workerUser",
  };

  const translationKey = typeTranslationKeys[contextUserType];
  const displayRole = translationKey ? t(translationKey) : contextUserType;

  useEffect(() => {
    const loadUserData = async () => {
      const { data: { session }, error } = await supabase.auth.getSession();

      // 11/12: um erro a ler a sessão (ex.: a renovação do token falhou na rede) não deita ninguém fora: sem sessão, vai-se para a entrada
      if (error) console.warn("[Layout] Session error.", error);

      if (!session) {
        console.log("[Layout] No session found, redirecting to auth");
        navigate("/auth", { replace: true });
        return;
      }

      const { data: anewUser } = await (supabase as any)
        .from("anew_users")
        .select("name")
        .eq("auth_user_id", session.user.id)
        .maybeSingle();

      if (anewUser) {
        setUserName(anewUser.name);
      }
      setIsLoading(false);
    };

    loadUserData();
  }, [navigate]);

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-center space-y-4">
          <div className="animate-spin h-8 w-8 border-4 border-primary border-t-transparent rounded-full mx-auto" />
          <p className="text-muted-foreground text-sm">A carregar...</p>
        </div>
      </div>
    );
  }

  // 4/12: o técnico de fora (Equipas de obra › Acessos) só tem o Hoje: sem menu, sem chat (SoTecnicoFora.tsx)
  if (contextUserType === PAPEL_TECNICO_FORA) return <LayoutTecnicoFora userName={userName}>{children ?? <Outlet />}</LayoutTecnicoFora>;

  return (
    <SidebarProvider>
      <LayoutContent userName={userName} displayRole={displayRole} fullWidth={fullWidth}>
        {children ?? <Outlet />}
      </LayoutContent>
    </SidebarProvider>
  );
};

export { Layout as LayoutRoute };

// Pages that don't require an active organization
const NO_ORG_EXEMPT_ROUTES = [
  "/organizations", "/org-templates", "/org-chart", "/org-help",
  "/home", "/dashboard", "/settings", "/auth", "/welcome-guide",
  "/notifications", "/flow-builder",
];

const LayoutContent = memo(function LayoutContent({
  children,
  userName,
  displayRole,
  fullWidth = false,
}: {
  children: ReactNode;
  userName: string;
  displayRole: string;
  fullWidth?: boolean;
}) {
  const { activeCompany, isLoading: companyLoading } = useCompany();
  const location = useLocation();
  // 4/12: a gaveta do menu no telemóvel fecha-se ao mudar de página (antes ficava aberta por cima do ecrã novo)
  const [menuAberto, setMenuAberto] = useState(false);
  useEffect(() => { setMenuAberto(false); }, [location.pathname, location.search]);
  // 30/10: as páginas do protótipo V1 pedem a área toda (usePaginaInteira): sem o container centrado nem as margens
  const paginaInteira = usePedidoPaginaInteira();
  const chatLivre = useSecundariosLivres();

  // Check if current route requires an organization
  const isExemptRoute = NO_ORG_EXEMPT_ROUTES.some(r => location.pathname === r || location.pathname.startsWith(r + "/"));
  // Gate the "no organization" empty state on companyLoading so it doesn't
  // flash briefly while activeCompany is still being resolved.
  const showNoOrgState = !companyLoading && !activeCompany && !isExemptRoute;

  return (
    <div className="min-h-screen w-full flex flex-col">
      {/* Break-glass support access banner — only visible to sysadmin with active access */}
      <SupportAccessBanner />

      {/* Top Header - Fixed */}
      <TopHeader userName={userName} userRole={displayRole} menuMovel={
        /* Mobile Menu: 9/11, no cabeçalho (antes flutuava em baixo à esquerda, por cima dos cartões e dos botões) */
        <Sheet open={menuAberto} onOpenChange={setMenuAberto}>
          <SheetTrigger asChild className="md:hidden shrink-0">
            <Button variant="ghost" size="icon" aria-label="Abrir o menu" className="h-11 w-11 text-sidebar-foreground hover:bg-sidebar-accent">
              <Menu className="w-5 h-5" />
            </Button>
          </SheetTrigger>
          <SheetContent side="left" className="w-72 max-w-[85vw] border-sidebar-border bg-sidebar p-0 text-sidebar-foreground [&>button]:text-sidebar-foreground">
            <SheetTitle className="sr-only">Menu</SheetTitle>
            <AppSidebar userName={userName} userRole={displayRole} movel />
          </SheetContent>
        </Sheet>
      } />

      {/* Spacer for fixed header */}
      <div className="h-14 shrink-0" />

      {/* Desktop Sidebar - fixed, renders on top */}
      <div className="hidden md:block">
        <AppSidebar userName={userName} userRole={displayRole} />
      </div>

      {/* Main Content - fixed; 4/12: o menu tem largura fixa (w-60), já não empurra o conteúdo */}
      <main className="fixed top-14 right-0 bottom-0 left-0 overflow-auto bg-background md:left-60">
        {companyLoading && !isExemptRoute ? (
          <div className="flex items-center justify-center min-h-[60vh]">
            <OlyviaLoader size={40} />
          </div>
        ) : paginaInteira && !showNoOrgState ? (
          <div className="flex min-h-full w-full flex-col [&>*]:flex-1">{children}</div>
        ) : fullWidth ? (
          showNoOrgState ? (
            <div className="p-4 sm:p-6 md:p-8"><NoOrganizationState /></div>
          ) : (
            <div className="h-full flex flex-col px-4 sm:px-6 md:px-11">{children}</div>
          )
        ) : (
          <div className="container mx-auto px-4 py-5 sm:p-6 md:p-8">
            {showNoOrgState ? <NoOrganizationState /> : children}
          </div>
        )}
      </main>

      {/* Chat Widget */}
      {/* 11/12 (desempenho): o chat abre depois de a página pesada mostrar os dados (prioridadeCarga) */}
      {chatLivre && <InternalChatWidget />}
    </div>
  );
});

export default Layout;
