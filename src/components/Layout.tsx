import { ReactNode, Suspense, useState, useEffect, memo, useMemo } from "react";
import { useNavigate, useLocation, Outlet } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Menu } from "lucide-react";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { SidebarProvider } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/AppSidebar";
import { TopHeader } from "@/components/TopHeader";

import { InternalChatWidget } from "@/components/chat/InternalChatWidget";
import { FaixaVerComo } from "@/components/bms/vercomo/FaixaVerComo";
import { SupportAccessBanner } from "@/components/platform/SupportAccessBanner";
import { NoOrganizationState } from "@/components/NoOrganizationState";
import { OlyviaLoader } from "@/components/ui/olyvia-loader";
import { useCompany } from "@/contexts/CompanyContext";
import { useTranslation } from "@/hooks/useTranslation";
import { usePedidoPaginaInteira } from "@/hooks/usePaginaInteira";
import { LayoutTecnicoFora } from "@/components/SoTecnicoFora";
import { depoisDoPrincipal, useSecundariosLivres } from "@/lib/prioridadeCarga";
import { precarregarEmIdle, usePaginaACarregar } from "@/lib/paginasLazy";
import { PAPEL_TECNICO_FORA } from "@/emylia/equipa/acessosTecnicos";
import { useRegistoNavegacao } from "@/lib/monitorizacao/useRegistoNavegacao";
import { OrgContextoContext, ehNegocioBmg, useOrgContexto } from "@/hooks/useOrgContexto";
import { TextosDeServicosContext } from "@/contexts/TextosDeServicosContext";
import { useTemaEmpresa } from "@/hooks/useTemaEmpresa";
import { GuardaModuloRota } from "@/components/bmg/GuardaModuloRota";

interface LayoutProps {
  children?: ReactNode;
  fullWidth?: boolean;
}

const IDLE_TIMEOUT_MS = 30 * 60 * 1000; // 30 minutes

// 15/12: «A minha área» do RH no telemóvel: os botões flutuantes (chat e Olyvia, em baixo à direita) tapavam o último
// conteúdo destas páginas. Só nestas rotas e só abaixo de md o conteúdo ganha espaço em baixo; no computador fica igual.
const ROTAS_MINHA_AREA_RH = [
  "/rh-exemplo/ausencias",
  "/rh-exemplo/assiduidade",
  "/rh-exemplo/documentos",
  "/rh-exemplo/meus-equipamentos",
  "/rh-exemplo/minhas-denuncias",
];
/** A última atividade em qualquer separador deste browser (Date.now()). */
const CHAVE_ATIVIDADE = "olyvia.ultimaAtividade";

const Layout = ({ children, fullWidth = false }: LayoutProps) => {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { userType: contextUserType } = useCompany();
  const [userName, setUserName] = useState<string>("");
  const [isLoading, setIsLoading] = useState(true);
  // 14/12: a monitorização (páginas e tempo ativo), só nas empresas que a ligaram; envia em lote de minuto a minuto
  useRegistoNavegacao();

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
  if (contextUserType === PAPEL_TECNICO_FORA) return <LayoutTecnicoFora userName={userName}><Suspense fallback={<PaginaACarregar />}>{children ?? <Outlet />}</Suspense></LayoutTecnicoFora>;

  return (
    <SidebarProvider>
      <LayoutContent userName={userName} displayRole={displayRole} fullWidth={fullWidth}>
        {/* 11/12 (Rúben: «o ecrã todo fica branco»): o código da página carrega-se aqui dentro. O menu, o cabeçalho e a barra
            ficam; da primeira vez aparece o esqueleto do conteúdo, depois fica a página anterior com a barra fina (App: v7_startTransition) */}
        <Suspense fallback={<PaginaACarregar />}><GuardaModuloRota>{children ?? <Outlet />}</GuardaModuloRota></Suspense>
      </LayoutContent>
    </SidebarProvider>
  );
};

export { Layout as LayoutRoute };

/** 11/12: a barra fina no topo do conteúdo enquanto o código de uma página carrega (a página anterior fica à vista por baixo). */
function BarraCarregarPagina() {
  const aCarregar = usePaginaACarregar();
  if (!aCarregar) return null;
  return (
    <div role="progressbar" aria-label="A carregar a página" className="pointer-events-none fixed left-0 right-0 top-14 z-[450] h-0.5 overflow-hidden bg-primary/15 md:left-60">
      <style>{"@keyframes olyvia-barra{0%{transform:translateX(-100%)}100%{transform:translateX(300%)}}"}</style>
      <div className="h-full w-1/3 bg-primary motion-reduce:w-full" style={{ animation: "olyvia-barra 1.1s ease-in-out infinite" }} />
    </div>
  );
}

/** 11/12: da primeira vez (sem página anterior), o esqueleto do conteúdo; o menu e o cabeçalho ficam. */
function PaginaACarregar() {
  return (
    <div role="status" aria-label="A carregar a página" className="space-y-4 py-2">
      <div className="h-8 w-48 animate-pulse rounded-md bg-muted motion-reduce:animate-none" />
      <div className="h-4 w-72 max-w-full animate-pulse rounded bg-muted motion-reduce:animate-none" />
      <div className="grid gap-3 sm:grid-cols-3">
        {[0, 1, 2].map((i) => <div key={i} className="h-24 animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />)}
      </div>
      <div className="h-64 animate-pulse rounded-xl bg-muted motion-reduce:animate-none" />
    </div>
  );
}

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
  // BMG (fase 0): o perfil e os módulos da empresa ativa (rpc_org_contexto). Vazio (a Mudelar, ou a RPC em falta) = tudo como hoje.
  const orgContexto = useOrgContexto(activeCompany?.id);
  useTemaEmpresa(orgContexto);
  // 4/12: a gaveta do menu no telemóvel fecha-se ao mudar de página (antes ficava aberta por cima do ecrã novo)
  const [menuAberto, setMenuAberto] = useState(false);
  useEffect(() => { setMenuAberto(false); }, [location.pathname, location.search]);
  // 30/10: as páginas do protótipo V1 pedem a área toda (usePaginaInteira): sem o container centrado nem as margens
  const paginaInteira = usePedidoPaginaInteira();
  const chatLivre = useSecundariosLivres();
  // 11/12: depois do primeiro ecrã, com o browser livre, o código das páginas mais usadas (Negócios e Operações, Hoje, Catálogo)
  useEffect(() => {
    let parar: (() => void) | undefined;
    let vivo = true;
    void depoisDoPrincipal().then(() => { if (vivo) parar = precarregarEmIdle(["/negocios", "/home", "/catalogo/servicos"]); });
    return () => { vivo = false; parar?.(); };
  }, []);

  // Check if current route requires an organization
  const isExemptRoute = NO_ORG_EXEMPT_ROUTES.some(r => location.pathname === r || location.pathname.startsWith(r + "/"));
  // Gate the "no organization" empty state on companyLoading so it doesn't
  // flash briefly while activeCompany is still being resolved.
  const showNoOrgState = !companyLoading && !activeCompany && !isExemptRoute;

  return (
    <OrgContextoContext.Provider value={orgContexto}>
    <TextosDeServicosContext.Provider value={ehNegocioBmg(orgContexto.tipoNegocio)}>
    <div className="min-h-screen w-full flex flex-col">
      {/* Break-glass support access banner — only visible to sysadmin with active access */}
      <SupportAccessBanner />
      {/* 23/12 (BMG Beta): enquanto um administrador vê como outra pessoa */}
      <FaixaVerComo />

      {/* Top Header - Fixed */}
      <TopHeader userName={userName} userRole={displayRole} menuMovel={
        /* Mobile Menu: 9/11, no cabeçalho (antes flutuava em baixo à esquerda, por cima dos cartões e dos botões) */
        <Sheet open={menuAberto} onOpenChange={setMenuAberto}>
          <SheetTrigger asChild className="md:hidden shrink-0">
            <Button variant="ghost" size="icon" aria-label="Abrir o menu" className="h-11 w-11 text-sidebar-foreground hover:bg-sidebar-accent">
              <Menu className="w-5 h-5" />
            </Button>
          </SheetTrigger>
          <SheetContent side="left" className="w-72 max-w-[85vw] border-sidebar-border bg-sidebar p-0 text-sidebar-foreground [&>button]:text-sidebar-foreground"
            // 11/12: a navegação é uma transição (a página anterior fica até a nova chegar); a gaveta fecha logo no toque num destino
            onClickCapture={(e) => { if (e.target instanceof Element && e.target.closest("[data-rota]")) setMenuAberto(false); }}>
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
      <BarraCarregarPagina />
      <main className="fixed top-14 right-0 bottom-0 left-0 overflow-auto bg-pagina md:left-60">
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
          <div className={`container mx-auto px-4 py-5 sm:p-6 md:p-8${ROTAS_MINHA_AREA_RH.includes(location.pathname.replace(/\/$/, "")) ? " pb-24 sm:pb-24 md:pb-8" : ""}`}>
            {showNoOrgState ? <NoOrganizationState /> : children}
          </div>
        )}
      </main>

      {/* Chat Widget */}
      {/* 11/12 (desempenho): o chat abre depois de a página pesada mostrar os dados (prioridadeCarga) */}
      {chatLivre && <InternalChatWidget />}
    </div>
    </TextosDeServicosContext.Provider>
    </OrgContextoContext.Provider>
  );
});

export default Layout;
