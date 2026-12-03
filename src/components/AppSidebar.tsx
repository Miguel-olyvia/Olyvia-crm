import React, { useMemo, memo, useCallback, useState, useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { X } from "lucide-react";
import { useTranslation } from "@/hooks/useTranslation";
import { usePermissionScope } from '@/hooks/usePermissionScope';
import { usePermissions } from "@/hooks/usePermissions";
import { useSidebarExpand } from "@/contexts/SidebarContext";
import { useSidebarAlertCounts } from "@/hooks/useSidebarAlertCounts";
import { useCompany } from "@/contexts/CompanyContext";
import { useNegociosAtivos } from "@/hooks/pessoas/useNegociosAtivos";
import { CounterPill } from "@/components/inventory/ui/CounterPill";
import { ContadorDenuncias } from "./sidebar/ContadorDenuncias";
import { itemAtivo, type ItemAtivavel } from "./sidebar/itemAtivo";
import { useInventoryCounters } from "@/components/inventory/ui/useInventoryCounters";
import { DICA_CONTADOR_FROTA, TOM_CONTADOR_FROTA, useContadoresFrota } from "@/components/frota/useContadoresFrota";
import olyviaMascot from "@/assets/olyvia-mascot.png";
import { cn } from "@/lib/utils";
import {
  topLevelItems,
  menuSections,
  MenuItem,
  TopLevelItem,
  MenuSection,
} from "./sidebar/menuConfig";
import { ChevronDown, ChevronRight } from "lucide-react";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { SidebarSkeleton } from "./sidebar/SidebarSkeleton";

interface AppSidebarProps {
  userName: string;
  userRole: string;
}

export const AppSidebar = memo(function AppSidebar({ userName, userRole }: AppSidebarProps) {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const { hasPermission, hasAnyPermission, loading: permissionsLoading } = usePermissions();
  const { anewRoleCode } = usePermissionScope();
  const { openSectionId, setOpenSectionId, closeSubmenu, isManuallyClosedRef } = useSidebarExpand();
  const { activeCompany } = useCompany();
  const { sectionCounts } = useSidebarAlertCounts(activeCompany?.id);
  // Pessoas e Negócios estão em todas as organizações: `ativo` é só «há organização ativa» (a configuração do fecho
  // só se lê para quem já tem as permissões carregadas e pode ver Pessoas).
  const negocios = useNegociosAtivos({ habilitado: !permissionsLoading && hasPermission("pessoas.view") });
  
  // Show skeleton while loading permissions (first load only)
  const [showSkeleton, setShowSkeleton] = useState(true);

  // ─────────────────────────────────────────────────────────────
  // Permission helpers (memoized) - MUST be before any conditional returns
  // ─────────────────────────────────────────────────────────────

  const canViewItem = useCallback(
    (item: MenuItem): boolean => {
      // Sem organização ativa (ou sem pessoas.view: o hook fica desabilitado) o item não aparece, antes do atalho das permissões.
      // Já não espera pela leitura da configuração do fecho: uma leitura lenta ou falhada não esconde o menu.
      if (item.requiresNegociosAtivos && !negocios.ativo) return false;
      if (permissionsLoading) return true;
      // Páginas ainda não prontas para toda a gente: nem aparecem a quem não
      // pode entrar, em vez de aparecerem e negarem o acesso ao clique.
      // 03/12: um item só de admin com permissões (ex.: /tecnicos) aparece também a quem tem uma delas, como a rota (ProtectedRoute)
      if ((item as { adminOnly?: boolean }).adminOnly
        && !(anewRoleCode === 'super_admin' || anewRoleCode === 'system_admin')) {
        return !!item.permissions?.length && hasAnyPermission(item.permissions);
      }
      if (item.permissions && item.permissions.length > 0) {
        return item.requireAll
          ? item.permissions.every((p) => hasPermission(p))
          : hasAnyPermission(item.permissions);
      }
      if (item.permission) {
        return hasPermission(item.permission);
      }
      return true;
    },
    [permissionsLoading, hasPermission, hasAnyPermission, anewRoleCode, negocios.ativo]
  );

  const canViewTopLevel = useCallback(
    (item: TopLevelItem): boolean => {
      if (permissionsLoading) return true;
      if (item.permissions.length === 0) return true;
      return item.requireAll ? item.permissions.every((p) => hasPermission(p)) : hasAnyPermission(item.permissions);
    },
    [permissionsLoading, hasAnyPermission, hasPermission]
  );

  const canViewSection = useCallback(
    (section: MenuSection): boolean => {
      if (permissionsLoading) return true;
      // A section is visible if at least ONE child item or subsection item is visible
      const hasVisibleItem = section.items.some(item => canViewItem(item));
      if (hasVisibleItem) return true;
      if (section.subSections) {
        return section.subSections.some(sub => sub.items.some(item => canViewItem(item)));
      }
      // Fallback: check section-level permissions
      if (section.permissions.length === 0) return true;
      return hasAnyPermission(section.permissions);
    },
    [permissionsLoading, hasAnyPermission, canViewItem]
  );

  // ─────────────────────────────────────────────────────────────
  // Filter visible sections
  // ─────────────────────────────────────────────────────────────

  const visibleTopLevel = useMemo(
    () => topLevelItems.filter(canViewTopLevel),
    [canViewTopLevel]
  );

  const visibleSections = useMemo(
    () => menuSections.filter((s) => canViewSection(s)),
    [canViewSection]
  );

  // Find which section the current route belongs to
  const activeSectionId = useMemo(() => {
    // Escolhe o PREFIXO MAIS LONGO, nao o primeiro que bate certo: desde que
    // "A minha area" e "Recursos Humanos" partilham o mesmo troco "/rh/...",
    // o caminho mais especifico e que decide -- senao a ordem no array (so
    // visual) mudava qual seccao abre ao entrar por URL directo.
    let melhorId: string | null = null;
    let melhorComprimento = -1;
    for (const section of visibleSections) {
      for (const p of section.paths) {
        if (location.pathname.startsWith(p) && p.length > melhorComprimento) {
          melhorComprimento = p.length;
          melhorId = section.id;
        }
      }
    }
    return melhorId;
  }, [location.pathname, visibleSections]);

  // Contador do «Hoje» do Inventário na bolinha do ícone, quando o ícone abre logo o novo Inventário (sem painel, as
  // pílulas dos itens não se veem). O mesmo número do separador Hoje; só pedido com essa secção visível.
  const inventarioDireto = visibleSections.some((s) => s.id === "inventory" && !!s.abreDireto);
  const contadorInventario = useInventoryCounters(inventarioDireto);

  // Auto-open section based on route (only if not manually closed)
  useEffect(() => {
    const ativa = visibleSections.find((s) => s.id === activeSectionId);
    if (ativa?.abreDireto) {
      // Secção que abre direto (ex. novo Inventário): o painel nunca abre sozinho; fecha o de outra secção, sem o
      // marcar como fechado à mão (a secção seguinte volta a abrir pela rota).
      setOpenSectionId(null);
      isManuallyClosedRef.current = false;
    } else if (activeSectionId && !isManuallyClosedRef.current) {
      setOpenSectionId(activeSectionId);
    } else if (!activeSectionId) {
      // Reset manual close flag when leaving all sections
      isManuallyClosedRef.current = false;
      setOpenSectionId(null);
    }
  }, [activeSectionId]);

  // Uma secção com `abreDireto` nunca mostra o painel.
  const openSection = visibleSections.find((s) => s.id === openSectionId && !s.abreDireto);

  // ─────────────────────────────────────────────────────────────
  // Handlers
  // ─────────────────────────────────────────────────────────────

  const handleTopLevelClick = (item: TopLevelItem) => {
    isManuallyClosedRef.current = false;
    setOpenSectionId(null);
    // Destinos externos (outra app no mesmo domínio, como /operacao) não estão
    // nas rotas deste SPA: navigate() cairia no NotFound. Tem de ser um
    // carregamento de página a sério.
    if (item.external) {
      window.location.assign(item.to);
      return;
    }
    navigate(item.to);
  };

  const handleSectionClick = (section: MenuSection) => {
    if (section.abreDireto) {
      // Abre logo o destino (ex. /inventory/novo, com os separadores lá dentro): fecha qualquer painel aberto.
      setOpenSectionId(null);
      isManuallyClosedRef.current = false;
      navigate(section.abreDireto);
      return;
    }
    if (openSectionId === section.id) {
      closeSubmenu();
    } else {
      isManuallyClosedRef.current = false;
      setOpenSectionId(section.id);
    }
  };

  const handleItemClick = (to: string) => {
    navigate(to);
    // Keep submenu open - don't close on navigation
  };

  // Check if item is active
  const isItemActive = (item: ItemAtivavel) => itemAtivo(item, location.pathname, location.search);

  // Handle skeleton visibility - AFTER all hooks
  useEffect(() => {
    if (!permissionsLoading) {
      const timer = setTimeout(() => setShowSkeleton(false), 50);
      return () => clearTimeout(timer);
    }
  }, [permissionsLoading]);

  // Show skeleton on first load - AFTER all hooks
  if (showSkeleton && permissionsLoading) {
    return <SidebarSkeleton />;
  }

  // ─────────────────────────────────────────────────────────────
  // Render
  // ─────────────────────────────────────────────────────────────

  return (
    <>
      {/* Icon Rail - Always visible */}
      <aside
        data-app-sidebar="true"
        className="fixed left-0 top-0 h-screen w-16 border-r border-sidebar-border bg-sidebar text-sidebar-foreground shadow-lg z-[400] flex flex-col"
      >
        {/* Header - Logo */}
        <div className="py-4 px-2 border-b border-sidebar-border flex items-center justify-center shrink-0">
          <img
            src={olyviaMascot}
            alt="Olyvia"
            className="w-10 h-10 object-contain"
          />
        </div>

        {/* Scrollable icon list */}
        <div className="flex-1 overflow-y-auto scrollbar-thin scrollbar-thumb-sidebar-accent scrollbar-track-transparent p-2">
          <TooltipProvider delayDuration={100}>
            <div className="flex flex-col gap-1">
              {/* Top level items (Hoje, Dashboard, Atividades, Operações) */}
              {visibleTopLevel.map((item) => {
                const Icon = item.icon;
                const isActive = isItemActive(item);
                return (
                  <Tooltip key={item.id}>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        onClick={() => handleTopLevelClick(item)}
                        className={cn(
                          "flex items-center justify-center w-full p-3 rounded-xl transition-all duration-200",
                          "text-sidebar-foreground/80 hover:text-sidebar-foreground",
                          "hover:bg-sidebar-accent",
                          isActive && "bg-primary text-primary-foreground shadow-md"
                        )}
                      >
                        <Icon className="w-5 h-5" />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent 
                      side="right" 
                      sideOffset={12}
                      className="bg-primary text-primary-foreground font-medium px-3 py-2 text-sm shadow-lg border-0"
                    >
                      {t(item.labelKey)}
                    </TooltipContent>
                  </Tooltip>
                );
              })}

              {/* Grouped sections */}
              {visibleSections.map((section) => {
                const Icon = section.icon;
                // Usa o mesmo calculo de `activeSectionId` (prefixo mais
                // longo), nao um `isSectionActive` por seccao -- com "A minha
                // area" e "Recursos Humanos" a partilharem o troco "/rh/...",
                // duas seccoes bateriam certo ao mesmo tempo e acendiam os
                // dois icones.
                const isActive = activeSectionId === section.id;
                const isOpen = openSectionId === section.id && !section.abreDireto;
                // Bolinha: o «Hoje» do Inventário substitui o contador de alertas da secção quando o ícone abre direto.
                const contadorHoje = section.abreDireto && section.id === "inventory" ? contadorInventario("today") : null;
                const bolinha = section.abreDireto && section.id === "inventory"
                  ? contadorHoje
                  : sectionCounts[section.id as keyof typeof sectionCounts];
                const rotulo = t(section.labelKey);
                return (
                  <Tooltip key={section.id}>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        onClick={() => handleSectionClick(section)}
                        aria-label={section.abreDireto ? (contadorHoje ? `${rotulo}, ${contadorHoje} para tratar hoje` : rotulo) : undefined}
                        className={cn(
                          "flex items-center justify-center w-full p-3 rounded-xl transition-all duration-200 relative",
                          "text-sidebar-foreground/80 hover:text-sidebar-foreground",
                          "hover:bg-sidebar-accent",
                          (isActive || isOpen) && "bg-primary text-primary-foreground shadow-md"
                        )}
                      >
                        <Icon className="w-5 h-5" />
                        <BolinhaRail valor={bolinha} />
                      </button>
                    </TooltipTrigger>
                    <TooltipContent 
                      side="right" 
                      sideOffset={12}
                      className="bg-primary text-primary-foreground font-medium px-3 py-2 text-sm shadow-lg border-0"
                    >
                      {rotulo}
                    </TooltipContent>
                  </Tooltip>
                );
              })}
            </div>
          </TooltipProvider>
        </div>

      </aside>

      {/* Flyout Panel - Shows when a section is open (no backdrop, content shifts) */}
      {openSection && (
        <FlyoutPanel
          section={openSection}
          t={t}
          canViewItem={canViewItem}
          onItemClick={handleItemClick}
          onClose={closeSubmenu}
          isItemActive={isItemActive}
        />
      )}
    </>
  );
});

/** A bolinha de contador no canto de um ícone do rail (nada com 0/null). */
function BolinhaRail({ valor }: { valor: number | null | undefined }) {
  if (!valor || valor <= 0) return null;
  return (
    <span
      data-testid="bolinha-rail"
      className="absolute -top-1 -right-1 w-4 h-4 bg-destructive rounded-full text-[9px] text-destructive-foreground flex items-center justify-center font-bold"
    >
      {valor}
    </span>
  );
}

// ─────────────────────────────────────────────────────────────
// Flyout Panel Component
// ─────────────────────────────────────────────────────────────

interface FlyoutPanelProps {
  section: MenuSection;
  t: (key: string) => string;
  canViewItem: (item: MenuItem) => boolean;
  onItemClick: (to: string) => void;
  onClose: () => void;
  isItemActive: (item: ItemAtivavel) => boolean;
}

const FlyoutPanel = memo(function FlyoutPanel({
  section,
  t,
  canViewItem,
  onItemClick,
  onClose,
  isItemActive,
}: FlyoutPanelProps) {
  const location = useLocation();
  const [expandedSubs, setExpandedSubs] = useState<Record<string, boolean>>({});

  // Contadores do Inventário (pílulas): só pedidos com o painel do Inventário
  // aberto e a quem tem alguma permissão de inventário — a RPC volta a
  // verificar no servidor. Falha/ausência da RPC = sem pílulas.
  // Mesma lógica dos separadores da área (InventoryAreaTabs).
  const inventoryCounter = useInventoryCounters(section.id === "inventory");
  // Contadores da Frota: lidos da BD (mesmas chaves react-query dos ecrãs), atualizam logo após cada ação.
  const frotaCounter = useContadoresFrota();
  const counterFor = (item: MenuItem): number | null =>
    item.frotaCounterKey ? frotaCounter(item.frotaCounterKey) : inventoryCounter(item.counterKey);
  const pillProps = (item: MenuItem) =>
    item.frotaCounterKey ? { tone: TOM_CONTADOR_FROTA[item.frotaCounterKey], hint: DICA_CONTADOR_FROTA[item.frotaCounterKey] } : { counterKey: item.counterKey };

  // Auto-expand subsection that contains active item (e as marcadas com
  // defaultExpanded, só da primeira vez — se o utilizador as fechar, ficam
  // fechadas).
  useEffect(() => {
    if (section.subSections) {
      const newExpanded: Record<string, boolean> = {};
      for (const sub of section.subSections) {
        if (sub.items.some((item) => isItemActive(item))) {
          newExpanded[sub.key] = true;
        }
      }
      const defaults = section.subSections.filter((sub) => sub.defaultExpanded);
      if (Object.keys(newExpanded).length > 0 || defaults.length > 0) {
        setExpandedSubs((prev) => {
          const next = { ...prev, ...newExpanded };
          for (const sub of defaults) {
            if (!(sub.key in next)) next[sub.key] = true;
          }
          return next;
        });
      }
    }
    // `isItemActive` é recriada em cada render: o que ela lê do endereço (caminho e `?tab=`) é que entra nas dependências.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname, location.search, section.subSections]);

  const toggleSub = useCallback((key: string) => {
    setExpandedSubs((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const visibleItems = section.items.filter(canViewItem);
  const visibleSubSections = section.subSections
    ?.map((sub) => ({
      ...sub,
      items: sub.items.filter(canViewItem),
    }))
    .filter((sub) => sub.items.length > 0);

  return (
    <>
      {/* Rounded corner effect at top of submenu */}
      <div
        className="fixed z-[40] bg-sidebar pointer-events-none"
        style={{
          left: "64px",
          top: "56px",
          width: "24px",
          height: "24px",
        }}
      />
      <div
        className="fixed z-[40] bg-background rounded-tl-2xl pointer-events-none"
        style={{
          left: "64px",
          top: "56px",
          width: "24px",
          height: "24px",
        }}
      />
      <div
        className="fixed left-16 top-14 bottom-0 w-64 bg-card border-r border-border shadow-xl z-[39] flex flex-col"
      >
      {/* Header */}
      <div className="p-4 border-b border-border flex items-center justify-between shrink-0">
        <h2 className="text-lg font-semibold text-foreground">
          {t(section.labelKey)}
        </h2>
        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-lg hover:bg-accent transition-colors text-muted-foreground hover:text-foreground"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-3 space-y-1">
        {/* Main items */}
        {visibleItems.map((item) => {
          const Icon = item.icon;
          const isActive = isItemActive(item);
          return (
            <button
              key={item.to}
              type="button"
              onClick={() => onItemClick(item.to)}
              className={cn(
                "flex items-center gap-3 w-full px-3 py-2.5 rounded-lg text-sm transition-all duration-150",
                "text-foreground/80 hover:text-foreground",
                "hover:bg-accent",
                isActive && "bg-primary/10 text-primary font-medium border-l-2 border-primary"
              )}
            >
              <Icon className="w-4 h-4 flex-shrink-0" />
              <span className="truncate">{t(item.labelKey)}</span>
              <CounterPill value={counterFor(item)} {...pillProps(item)} />
              {item.textCounter === "rhDenunciasPorConfirmar" && <ContadorDenuncias />}
            </button>
          );
        })}

        {/* Subsections */}
        {visibleSubSections?.map((sub) => (
          <div key={sub.key} className="pt-3">
            <button
              type="button"
              onClick={() => toggleSub(sub.key)}
              className="flex items-center justify-between w-full px-3 py-2 rounded-lg text-xs uppercase tracking-wider font-semibold text-muted-foreground hover:text-foreground hover:bg-accent/50 transition-colors"
            >
              <span>{t(sub.labelKey)}</span>
              {expandedSubs[sub.key] ? (
                <ChevronDown className="w-3.5 h-3.5" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
            </button>
            
            {expandedSubs[sub.key] && (
              <div className="mt-1 ml-2 space-y-0.5">
                {sub.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = isItemActive(item);
                  return (
                    <button
                      key={item.to}
                      type="button"
                      onClick={() => onItemClick(item.to)}
                      className={cn(
                        "flex items-center gap-3 w-full px-3 py-2 rounded-lg text-sm transition-all duration-150",
                        "text-foreground/70 hover:text-foreground",
                        "hover:bg-accent",
                        isActive && "bg-primary/10 text-primary font-medium"
                      )}
                    >
                      <Icon className="w-4 h-4 flex-shrink-0" />
                      <span className="truncate">{t(item.labelKey)}</span>
                      <CounterPill value={counterFor(item)} {...pillProps(item)} />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
    </>
  );
});

// CounterPill (contadores do Inventário) vive em components/inventory/ui,
// partilhada com os separadores da área.

export default AppSidebar;
