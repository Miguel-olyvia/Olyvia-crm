// 4/12/2026 (Rúben: «o menu deixa de ter só icons, fica também com texto, muito mais fácil de perceber»; «melhora toda a estética do
// menu superior e lateral»; «nada de overlays»). O menu lateral é uma coluna com ícone e texto em cada entrada. As secções abrem-se ali
// mesmo (grupos que se recolhem), em vez do painel que abria por cima do conteúdo. O grupo da página onde se está abre sozinho; os que se
// abrem ou fecham à mão ficam assim neste browser (localStorage). O conteúdo da página já não se desloca quando um grupo abre.
import { useMemo, memo, useCallback, useState, useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ChevronDown } from "lucide-react";
import { useTranslation } from "@/hooks/useTranslation";
import { usePermissionScope } from "@/hooks/usePermissionScope";
import { usePermissions } from "@/hooks/usePermissions";
import { useSidebarExpand } from "@/contexts/SidebarContext";
import { useSidebarAlertCounts } from "@/hooks/useSidebarAlertCounts";
import { useCompany } from "@/contexts/CompanyContext";
import { useNegociosAtivos } from "@/hooks/pessoas/useNegociosAtivos";
import { CounterPill } from "@/components/inventory/ui/CounterPill";
import { ContadorDenuncias } from "./sidebar/ContadorDenuncias";
import { ContadorPorValidar } from "./sidebar/ContadorPorValidar";
import { itemAtivo, type ItemAtivavel } from "./sidebar/itemAtivo";
import { useInventoryCounters } from "@/components/inventory/ui/useInventoryCounters";
import { precarregarRota } from "@/lib/paginasLazy";
import { DICA_CONTADOR_FROTA, TOM_CONTADOR_FROTA, useContadoresFrota } from "@/components/frota/useContadoresFrota";
import olyviaMascot from "@/assets/olyvia-mascot.png";
import { cn } from "@/lib/utils";
import { topLevelItems, menuSections, MenuItem, TopLevelItem, MenuSection } from "./sidebar/menuConfig";
import { SidebarSkeleton } from "./sidebar/SidebarSkeleton";
import { useOrgContextoAtivo } from "@/hooks/useOrgContexto";
import { itemNoMapa, seccaoNoMapa, topoNoMapa } from "./sidebar/modulosMenu";

interface AppSidebarProps {
  userName: string;
  userRole: string;
  /** No telemóvel o menu vive dentro da gaveta (Sheet): ocupa-a toda, sem posição fixa. */
  movel?: boolean;
}

/** Os grupos abertos à mão, neste browser. */
const CHAVE_GRUPOS = "olyvia-menu-grupos-abertos";
function lerGrupos(): string[] {
  try {
    const v: unknown = JSON.parse(window.localStorage.getItem(CHAVE_GRUPOS) ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}
function gravarGrupos(ids: Set<string>) {
  try { window.localStorage.setItem(CHAVE_GRUPOS, JSON.stringify([...ids])); } catch { /* sem localStorage: fica só nesta sessão */ }
}

// A linha do menu: a mesma altura, o mesmo ícone e o mesmo realce em todo o lado (44 px no telemóvel, 40 px no computador).
const LINHA = "group relative flex w-full items-center gap-3 rounded-lg border px-3 text-left text-sm transition-colors min-h-11 md:min-h-10 "
  + "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring";
const LINHA_NORMAL = "border-transparent text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-foreground";
const LINHA_ATIVA = "border-primary/40 bg-primary/25 font-medium text-sidebar-foreground";

/** 11/12: o item do menu debaixo do rato, do foco ou do dedo: pede o código da página dele. */
function precarregarDoAlvo(e: { target: EventTarget | null }): void {
  const el = e.target instanceof Element ? e.target.closest<HTMLElement>("[data-rota]") : null;
  if (el) precarregarRota(el.dataset.rota);
}

export const AppSidebar = memo(function AppSidebar({ movel = false }: AppSidebarProps) {
  const { t } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const { hasPermission, hasAnyPermission, loading: permissionsLoading } = usePermissions();
  const { anewRoleCode } = usePermissionScope();
  const { openSectionId } = useSidebarExpand();
  const { activeCompany } = useCompany();
  const { sectionCounts } = useSidebarAlertCounts(activeCompany?.id);
  // Pessoas e Negócios estão em todas as organizações: `ativo` é só «há organização ativa» (a configuração do fecho
  // só se lê para quem já tem as permissões carregadas e pode ver Pessoas).
  const negocios = useNegociosAtivos({ habilitado: !permissionsLoading && hasPermission("pessoas.view") });
  // BMG (fase 0): os módulos da empresa ativa (Layout). Mapa vazio (a Mudelar) = tudo como hoje; ver lib/modulosOrg.ts.
  const { modulos } = useOrgContextoAtivo();

  const [showSkeleton, setShowSkeleton] = useState(true);

  // ─────────────────────────────────────────────────────────────
  // Permissões (antes de qualquer return condicional)
  // ─────────────────────────────────────────────────────────────

  const canViewItem = useCallback(
    (item: MenuItem): boolean => {
      if (!itemNoMapa(item, modulos)) return false;
      // Sem organização ativa (ou sem pessoas.view: o hook fica desabilitado) o item não aparece, antes do atalho das permissões.
      if (item.requiresNegociosAtivos && !negocios.ativo) return false;
      if (permissionsLoading) return true;
      // 03/12: um item só de admin com permissões (ex.: /tecnicos) aparece também a quem tem uma delas, como a rota (ProtectedRoute)
      if ((item as { adminOnly?: boolean }).adminOnly
        && !(anewRoleCode === "super_admin" || anewRoleCode === "system_admin")) {
        return !!item.permissions?.length && hasAnyPermission(item.permissions);
      }
      if (item.permissions && item.permissions.length > 0) {
        return item.requireAll ? item.permissions.every((p) => hasPermission(p)) : hasAnyPermission(item.permissions);
      }
      if (item.permission) return hasPermission(item.permission);
      return true;
    },
    [permissionsLoading, hasPermission, hasAnyPermission, anewRoleCode, negocios.ativo, modulos],
  );

  const canViewTopLevel = useCallback(
    (item: TopLevelItem): boolean => {
      if (!topoNoMapa(item, modulos)) return false;
      if (permissionsLoading) return true;
      if (item.permissions.length === 0) return true;
      return item.requireAll ? item.permissions.every((p) => hasPermission(p)) : hasAnyPermission(item.permissions);
    },
    [permissionsLoading, hasAnyPermission, hasPermission, modulos],
  );

  const canViewSection = useCallback(
    (section: MenuSection): boolean => {
      if (!seccaoNoMapa(section, modulos)) return false;
      if (permissionsLoading) return true;
      // Uma secção aparece se pelo menos UM item (ou item de uma subsecção) aparece
      if (section.items.some((item) => canViewItem(item))) return true;
      if (section.subSections) return section.subSections.some((sub) => sub.items.some((item) => canViewItem(item)));
      // 23/12: uma secção só com itens de administrador não aparece a mais ninguém
      if (section.items.length > 0 && section.items.every((item) => item.adminOnly)) return false;
      if (section.permissions.length === 0) return true;
      return hasAnyPermission(section.permissions);
    },
    [permissionsLoading, hasAnyPermission, canViewItem, modulos],
  );

  const visibleTopLevel = useMemo(() => topLevelItems.filter(canViewTopLevel), [canViewTopLevel]);
  const visibleSections = useMemo(() => menuSections.filter((s) => canViewSection(s)), [canViewSection]);

  // A secção da página atual: o PREFIXO MAIS LONGO (desde que «A minha área» e «Recursos Humanos» partilham caminhos, o mais
  // específico é que decide; senão a ordem no array mudava qual abre ao entrar por URL direto).
  const activeSectionId = useMemo(() => {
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

  // Os grupos abertos: os guardados, o pedido de fora (SidebarContext) e o da página atual.
  const [abertos, setAbertos] = useState<Set<string>>(() => {
    const s = new Set(lerGrupos());
    if (openSectionId) s.add(openSectionId);
    if (activeSectionId) s.add(activeSectionId);
    return s;
  });
  useEffect(() => {
    if (!activeSectionId) return;
    setAbertos((prev) => (prev.has(activeSectionId) ? prev : new Set(prev).add(activeSectionId)));
  }, [activeSectionId]);
  useEffect(() => {
    if (!openSectionId) return;
    setAbertos((prev) => (prev.has(openSectionId) ? prev : new Set(prev).add(openSectionId)));
  }, [openSectionId]);

  // Contador do «Hoje» do Inventário no grupo, quando o grupo abre logo o novo Inventário (sem lista, as pílulas dos itens não
  // se veem). O mesmo número do separador Hoje; só pedido com essa secção visível.
  const inventarioDireto = visibleSections.some((s) => s.id === "inventory" && !!s.abreDireto);
  const contadorInventario = useInventoryCounters(inventarioDireto);

  const handleTopLevelClick = (item: TopLevelItem) => {
    // Destinos externos (outra app no mesmo domínio) não estão nas rotas deste SPA: tem de ser um carregamento de página a sério.
    if (item.external) {
      window.location.assign(item.to);
      return;
    }
    navigate(item.to);
  };

  const handleSectionClick = useCallback((section: MenuSection) => {
    if (section.abreDireto) {
      navigate(section.abreDireto);
      return;
    }
    setAbertos((prev) => {
      const next = new Set(prev);
      if (next.has(section.id)) next.delete(section.id);
      else next.add(section.id);
      gravarGrupos(next);
      return next;
    });
  }, [navigate]);

  const isItemActive = (item: ItemAtivavel) => itemAtivo(item, location.pathname, location.search);

  useEffect(() => {
    if (!permissionsLoading) {
      const timer = setTimeout(() => setShowSkeleton(false), 50);
      return () => clearTimeout(timer);
    }
  }, [permissionsLoading]);

  if (showSkeleton && permissionsLoading) return <SidebarSkeleton movel={movel} />;

  return (
    <aside
      data-app-sidebar="true"
      // 11/12: passar o rato, o foco ou o dedo num item pede já o código dessa página (paginasLazy): o clique abre-a sem esperar
      onMouseOver={precarregarDoAlvo}
      onFocus={precarregarDoAlvo}
      onTouchStart={precarregarDoAlvo}
      className={cn(
        "flex flex-col bg-sidebar text-sidebar-foreground",
        movel ? "h-full w-full" : "fixed left-0 top-0 z-[400] h-screen w-60 border-r border-sidebar-border",
      )}
    >
      {/* A marca, à altura do cabeçalho */}
      <div className="flex h-14 shrink-0 items-center gap-2.5 border-b border-sidebar-border px-4">
        <img src={olyviaMascot} alt="" aria-hidden="true" className="h-8 w-8 object-contain" />
        <span className="text-[15px] font-semibold tracking-tight">Olyvia</span>
      </div>

      <nav aria-label="Menu principal" className="flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-3 py-3 scrollbar-thin scrollbar-thumb-sidebar-accent scrollbar-track-transparent">
        <ul className="space-y-0.5">
          {visibleTopLevel.map((item) => {
            const Icon = item.icon;
            const ativo = isItemActive(item);
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => handleTopLevelClick(item)}
                  data-rota={item.external ? undefined : item.to}
                  aria-current={ativo ? "page" : undefined}
                  data-ativo={ativo || undefined}
                  className={cn(LINHA, ativo ? LINHA_ATIVA : LINHA_NORMAL)}
                >
                  <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{t(item.labelKey)}</span>
                </button>
              </li>
            );
          })}
        </ul>

        {visibleSections.length > 0 && (
          <>
            <div className="mx-3 my-3 h-px bg-sidebar-border" aria-hidden="true" />
            <ul className="space-y-0.5">
              {visibleSections.map((section) => {
                const contadorHoje = section.abreDireto && section.id === "inventory" ? contadorInventario("today") : null;
                const bolinha = section.abreDireto && section.id === "inventory"
                  ? contadorHoje
                  : sectionCounts[section.id as keyof typeof sectionCounts];
                return (
                  <GrupoMenu
                    key={section.id}
                    section={section}
                    aberto={abertos.has(section.id) && !section.abreDireto}
                    ativo={activeSectionId === section.id}
                    bolinha={bolinha}
                    contadorHoje={contadorHoje}
                    t={t}
                    canViewItem={canViewItem}
                    isItemActive={isItemActive}
                    onSectionClick={handleSectionClick}
                    onItemClick={navigate}
                  />
                );
              })}
            </ul>
          </>
        )}
      </nav>
    </aside>
  );
});

/** O número de alertas de um grupo, à direita do nome (nada com 0 ou null). */
function BolinhaRail({ valor }: { valor: number | null | undefined }) {
  if (!valor || valor <= 0) return null;
  return (
    <span
      data-testid="bolinha-rail"
      className="ml-auto inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-destructive px-1.5 text-[11px] font-semibold text-destructive-foreground"
    >
      {valor}
    </span>
  );
}

// ─────────────────────────────────────────────────────────────
// Um grupo (secção) do menu: o cabeçalho e, aberto, os itens logo por baixo
// ─────────────────────────────────────────────────────────────

interface GrupoMenuProps {
  section: MenuSection;
  aberto: boolean;
  ativo: boolean;
  bolinha: number | null | undefined;
  contadorHoje: number | null;
  t: (key: string) => string;
  canViewItem: (item: MenuItem) => boolean;
  isItemActive: (item: ItemAtivavel) => boolean;
  onSectionClick: (section: MenuSection) => void;
  onItemClick: (to: string) => void;
}

function GrupoMenu({
  section, aberto, ativo, bolinha, contadorHoje, t, canViewItem, isItemActive, onSectionClick, onItemClick,
}: GrupoMenuProps) {
  const Icon = section.icon;
  const rotulo = t(section.labelKey);
  const idLista = `menu-grupo-${section.id}`;
  // Um grupo que abre direto (ex. Ativos, novo Inventário) é uma entrada como as outras: realça como item.
  const direto = !!section.abreDireto;
  return (
    <li>
      <button
        type="button"
        onClick={() => onSectionClick(section)}
        data-rota={section.abreDireto || undefined}
        aria-label={direto ? (contadorHoje ? `${rotulo}, ${contadorHoje} para tratar hoje` : rotulo) : undefined}
        aria-expanded={direto ? undefined : aberto}
        aria-controls={direto || !aberto ? undefined : idLista}
        aria-current={direto && ativo ? "page" : undefined}
        data-ativo={ativo || undefined}
        className={cn(
          LINHA,
          direto && ativo ? LINHA_ATIVA : LINHA_NORMAL,
          // Grupo da página atual (aberto ou fechado): o nome a cheio, para se saber onde se está sem acender duas linhas.
          !direto && ativo && "font-medium text-sidebar-foreground",
        )}
      >
        <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate">{rotulo}</span>
        <BolinhaRail valor={bolinha} />
        {!direto && (
          <ChevronDown
            className={cn("h-4 w-4 shrink-0 text-sidebar-foreground/50 transition-transform duration-200", aberto && "rotate-180")}
            aria-hidden="true"
          />
        )}
      </button>
      {aberto && (
        <ConteudoGrupo
          id={idLista}
          section={section}
          t={t}
          canViewItem={canViewItem}
          isItemActive={isItemActive}
          onItemClick={onItemClick}
        />
      )}
    </li>
  );
}

interface ConteudoGrupoProps {
  id: string;
  section: MenuSection;
  t: (key: string) => string;
  canViewItem: (item: MenuItem) => boolean;
  isItemActive: (item: ItemAtivavel) => boolean;
  onItemClick: (to: string) => void;
}

/** Os itens de um grupo aberto. Os contadores só se pedem com o grupo aberto (como no painel de antes). */
function ConteudoGrupo({ id, section, t, canViewItem, isItemActive, onItemClick }: ConteudoGrupoProps) {
  const location = useLocation();
  const [expandedSubs, setExpandedSubs] = useState<Record<string, boolean>>({});

  // Contadores do Inventário (pílulas): só com o grupo do Inventário aberto; a RPC volta a verificar no servidor.
  const inventoryCounter = useInventoryCounters(section.id === "inventory");
  // Contadores da Frota: lidos da BD (mesmas chaves react-query dos ecrãs).
  const frotaCounter = useContadoresFrota();
  const counterFor = (item: MenuItem): number | null =>
    item.frotaCounterKey ? frotaCounter(item.frotaCounterKey) : inventoryCounter(item.counterKey);
  const pillProps = (item: MenuItem) =>
    item.frotaCounterKey ? { tone: TOM_CONTADOR_FROTA[item.frotaCounterKey], hint: DICA_CONTADOR_FROTA[item.frotaCounterKey] } : { counterKey: item.counterKey };

  // Abre a subsecção que tem o item ativo (e as marcadas com defaultExpanded, só da primeira vez).
  useEffect(() => {
    if (!section.subSections) return;
    const novas: Record<string, boolean> = {};
    for (const sub of section.subSections) if (sub.items.some((item) => isItemActive(item))) novas[sub.key] = true;
    const defaults = section.subSections.filter((sub) => sub.defaultExpanded);
    if (Object.keys(novas).length > 0 || defaults.length > 0) {
      setExpandedSubs((prev) => {
        const next = { ...prev, ...novas };
        for (const sub of defaults) if (!(sub.key in next)) next[sub.key] = true;
        return next;
      });
    }
    // `isItemActive` é recriada em cada render: o que ela lê do endereço (caminho e `?tab=`) é que entra nas dependências.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname, location.search, section.subSections]);

  const toggleSub = useCallback((key: string) => setExpandedSubs((prev) => ({ ...prev, [key]: !prev[key] })), []);

  const visibleItems = section.items.filter(canViewItem);
  const visibleSubSections = section.subSections
    ?.map((sub) => ({ ...sub, items: sub.items.filter(canViewItem) }))
    .filter((sub) => sub.items.length > 0);

  const linhaItem = (item: MenuItem) => {
    const Icon = item.icon;
    const ativo = isItemActive(item);
    return (
      <li key={item.to}>
        <button
          type="button"
          onClick={() => onItemClick(item.to)}
          data-rota={item.to}
          aria-current={ativo ? "page" : undefined}
          data-ativo={ativo || undefined}
          className={cn(LINHA, "gap-2.5", ativo ? LINHA_ATIVA : LINHA_NORMAL)}
        >
          <Icon className="h-4 w-4 shrink-0 opacity-80" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate">{t(item.labelKey)}</span>
          <CounterPill value={counterFor(item)} {...pillProps(item)} />
          {item.textCounter === "rhDenunciasPorConfirmar" && <ContadorDenuncias />}
          {item.textCounter === "bmgPorValidar" && <ContadorPorValidar />}
        </button>
      </li>
    );
  };

  return (
    <div id={id} className="mb-2 ml-[1.375rem] mt-0.5 border-l border-sidebar-border pl-2">
      <ul className="space-y-0.5">{visibleItems.map(linhaItem)}</ul>
      {visibleSubSections?.map((sub) => (
        <div key={sub.key} className="pt-2">
          <button
            type="button"
            onClick={() => toggleSub(sub.key)}
            aria-expanded={!!expandedSubs[sub.key]}
            className="flex min-h-9 w-full items-center justify-between rounded-md px-3 text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/55 transition-colors hover:text-sidebar-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
          >
            <span>{t(sub.labelKey)}</span>
            <ChevronDown className={cn("h-3.5 w-3.5 transition-transform duration-200", expandedSubs[sub.key] && "rotate-180")} aria-hidden="true" />
          </button>
          {expandedSubs[sub.key] && <ul className="mt-0.5 space-y-0.5">{sub.items.map(linhaItem)}</ul>}
        </div>
      ))}
    </div>
  );
}

// CounterPill (contadores do Inventário) vive em components/inventory/ui, partilhada com os separadores da área.

export default AppSidebar;
