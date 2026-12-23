import { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef, ReactNode } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useCompany } from "@/contexts/CompanyContext";
import { expandPermissions, permissionSetHas } from "@/lib/permissionAliases";
import { useQuery } from "@tanstack/react-query";
import { CATALOGO_PERMISSOES_QUERY_KEY, lerCatalogoPermissoes } from "@/lib/catalogoPermissoes";
import { registerPermissionNames } from "@/components/inventory/ui/permissionReason";
import { useVistaDeOutro } from "@/lib/verComo";
import { permissaoDaBase } from "@/components/utilizadores-perfis/rolesReais";

interface PermissionsContextType {
  permissions: string[];
  loading: boolean;
  isSystemAdmin: boolean;
  hasPermission: (permissionCode: string) => boolean;
  hasAnyPermission: (permissionCodes: string[]) => boolean;
  hasModuleAccess: (module: string) => boolean;
  refreshPermissions: () => void;
  /**
   * Relê as permissões em segundo plano, sem cache e sem pôr `loading` a true (a barra lateral e os ProtectedRoute não
   * piscam). Só substitui o estado se o conteúdo mudou. Usar depois de gravar papéis/utilizadores.
   */
  refreshPermissionsSilently: () => void;
}

const PermissionsContext = createContext<PermissionsContextType | undefined>(undefined);

// Cache permissions per company to avoid redundant queries
const permissionsCache = new Map<string, { permissions: string[]; timestamp: number }>();
const CACHE_TTL = 5 * 60 * 1000; // 5 minutes
/** Ao voltar à janela (visibilitychange/focus) relê as permissões no máximo uma vez neste intervalo. */
export const PERMISSIONS_FOCUS_REFRESH_THROTTLE_MS = 30 * 1000;

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((v, i) => v === b[i]);

interface UserContextRpcResult {
  business_user_id?: string | null;
  is_system_admin?: boolean | null;
  permissions?: unknown;
}

export function PermissionsProvider({ children }: { children: ReactNode }) {
  const [permissions, setPermissions] = useState<string[]>([]);
  const [permissionSet, setPermissionSet] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const { activeCompany, userType } = useCompany();

  const [isSystemAdmin, setIsSystemAdmin] = useState(false);
  // Version counter to handle race conditions — only the latest call applies results
  const versionRef = useRef(0);
  const [refreshCounter, setRefreshCounter] = useState(0);
  // Estado atual em refs, para a releitura silenciosa comparar e saber a organização sem depender de re-renders.
  const permissionsRef = useRef<string[]>([]);
  const isSystemAdminRef = useRef(false);
  const loadingRef = useRef(true);
  const companyIdRef = useRef<string | undefined>(activeCompany?.id);
  const userTypeRef = useRef(userType);
  const lastFetchAtRef = useRef(0);
  permissionsRef.current = permissions;
  isSystemAdminRef.current = isSystemAdmin;
  loadingRef.current = loading;
  companyIdRef.current = activeCompany?.id;
  userTypeRef.current = userType;

  // 18/11/2026: nomes das permissões para os avisos de «sem permissão» (permissionReason.ts) — os mesmos de anew_permissions.name
  // que o servidor usa. Mesma chave/leitura do editor de perfis (useCatalogoPermissoes), por isso partilham a cache. Só com sessão
  // (userType vazio = sem conta). Falha = silêncio: ficam os nomes estáticos. Os motivos são calculados no render, por isso quando
  // os nomes chegam `nomesVersao` muda a identidade de hasPermission/hasAnyPermission e o valor do contexto → os consumidores
  // (usePermissionGate, FrotaShell, botões que calculam à mão, incluindo os useCallback/useMemo que dependem de hasPermission)
  // voltam a calcular o texto.
  const catalogoNomes = useQuery({
    queryKey: CATALOGO_PERMISSOES_QUERY_KEY,
    queryFn: lerCatalogoPermissoes,
    enabled: !!userType,
    staleTime: 60 * 60 * 1000,
    retry: false,
  });
  const [nomesVersao, setNomesVersao] = useState(0);
  useEffect(() => {
    if (!catalogoNomes.data) return;
    // 18/11: o mesmo nome que o editor de perfis mostra (permissaoDaBase: rótulos próprios > tradução > anew_permissions.name).
    registerPermissionNames(catalogoNomes.data.map((l) => ({ code: l.code, name: permissaoDaBase(l).nome })));
    setNomesVersao((v) => v + 1);
  }, [catalogoNomes.data]);

  useEffect(() => {
    if (!userType) {
      setLoading(false);
      return;
    }

    const version = ++versionRef.current;
    lastFetchAtRef.current = Date.now();
    loadingRef.current = true;
    setLoading(true);

    (async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (version !== versionRef.current) return;
        if (!session?.user) {
          setPermissions([]);
          setPermissionSet(new Set());
          setIsSystemAdmin(false);
          return;
        }

        const userId = session.user.id;

        // Check cache (per user + active company)
        const cacheKey = `${userId}-${activeCompany?.id || "none"}`;
        const cached = permissionsCache.get(cacheKey);
        if (cached && Date.now() - cached.timestamp < CACHE_TTL) {
          setPermissions(cached.permissions);
          setPermissionSet(expandPermissions(cached.permissions));
          return;
        }

        // P2.a — Single RPC replaces: anew_users + anew_hierarchy chain + anew_memberships + anew_roles + anew_role_permissions
        // Transient network blips (e.g. a dropped fetch) have no retry at the
        // supabase-js layer for rpc() calls, so a single retry with a short
        // backoff is done here before failing closed.
        //
        // A request that never responds at all (connection drops mid-flight,
        // no error, no data) isn't a blip a retry can fix — without a ceiling
        // here, `loading` never becomes false and the calling page's skeleton
        // is stuck forever, with nothing in the console to explain why. Race
        // each attempt against a timeout so it fails the same way an RPC
        // error already does, instead of hanging indefinitely.
        const RPC_TIMEOUT_MS = 15000;
        let rawCtx: unknown = null;
        let ctxError: unknown = null;
        for (let attempt = 0; attempt < 2; attempt++) {
          const timeout = new Promise<{ data: null; error: Error }>((resolve) =>
            setTimeout(() => resolve({ data: null, error: new Error("get_user_context timed out") }), RPC_TIMEOUT_MS)
          );
          const result = await Promise.race([(supabase as any).rpc("get_user_context"), timeout]);
          rawCtx = result.data;
          ctxError = result.error;
          if (version !== versionRef.current) return;
          if (!ctxError) break;
          if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 300));
        }
        const ctx = rawCtx as UserContextRpcResult | null;
        if (ctxError) {
          console.error("get_user_context RPC error:", ctxError);
          // Fail closed: don't leave a stale isSystemAdmin/permissions state
          // from a previous successful fetch in effect after this one failed.
          setPermissions([]); setPermissionSet(new Set()); setIsSystemAdmin(false);
          return;
        }

        if (!ctx || !ctx.business_user_id) {
          setPermissions([]); setPermissionSet(new Set()); setIsSystemAdmin(false);
          return;
        }

        setIsSystemAdmin(ctx.is_system_admin === true);

        const permissionsList: string[] =
          Array.isArray(ctx.permissions) &&
          ctx.permissions.every((value): value is string => typeof value === "string") &&
          !ctx.permissions.includes("*")
            ? ctx.permissions
            : [];
        const expanded = expandPermissions(permissionsList);

        permissionsCache.set(cacheKey, { permissions: permissionsList, timestamp: Date.now() });
        setPermissions(permissionsList);
        setPermissionSet(expanded);
      } catch (error) {
        console.error("Error loading permissions:", error);
        if (version === versionRef.current) { setPermissions([]); setPermissionSet(new Set()); }
      } finally {
        if (version === versionRef.current) setLoading(false);
      }
    })();
  }, [activeCompany?.id, userType, refreshCounter]);

  // `isSystemAdmin` identifies the role; it does not grant anything. The
  // System Admin role holds every permission explicitly in the database
  // (20261112060000_grant_all_permissions_system_admin_role.sql), so the four
  // current system admins each resolve 304 permission codes through the normal
  // path and lose nothing by this. What the short-circuit did grant was
  // permissions nobody ever created — a check for a code absent from
  // anew_permissions answered true purely because of who was asking.
  //
  // Locked down by PermissionsContext.rpc.test.tsx: "is_system_admin from RPC
  // identifies the role but does not bypass permissions".
  // 23/12 (BMG Beta, «Ver como»): enquanto um administrador está a ver como outra pessoa, contam as permissões dela. As dele ficam por
  // baixo, tal como estavam, e voltam ao sair.
  const vista = useVistaDeOutro();
  const emVigor = vista?.conjunto ?? permissionSet;
  const hasPermission = useCallback((permissionCode: string): boolean => {
    return permissionSetHas(emVigor, permissionCode);
    // nomesVersao: não entra no cálculo; muda a identidade quando chegam os nomes das permissões (ver catalogoNomes acima).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emVigor, nomesVersao]);

  const hasAnyPermission = useCallback((permissionCodes: string[]): boolean => {
    return permissionCodes.some(code => permissionSetHas(emVigor, code));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [emVigor, nomesVersao]);

  const hasModuleAccess = useCallback((module: string): boolean => {
    for (const p of emVigor) {
      if (p.startsWith(module)) return true;
    }
    return false;
  }, [emVigor, isSystemAdmin]);

  const refreshPermissions = useCallback(() => {
    permissionsCache.clear();
    setRefreshCounter(c => c + 1);
  }, []);

  // Releitura em segundo plano: ignora a cache, nunca mexe em `loading`, só aplica se o conteúdo mudou.
  // Se uma leitura normal (com loading) estiver em curso não faz nada: essa leitura já traz o estado e, como
  // incrementa versionRef, as duas nunca se atropelam. Um erro de rede (comum ao acordar o portátil) mantém as
  // permissões atuais em vez de as apagar — apagar expulsaria o utilizador de ecrãs a que continua a ter acesso.
  const refreshPermissionsSilently = useCallback(async () => {
    if (!userTypeRef.current || loadingRef.current) return;
    const version = ++versionRef.current;
    lastFetchAtRef.current = Date.now();
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (version !== versionRef.current || !session?.user) return;
      const cacheKey = `${session.user.id}-${companyIdRef.current || "none"}`;

      const RPC_TIMEOUT_MS = 15000;
      const timeout = new Promise<{ data: null; error: Error }>((resolve) =>
        setTimeout(() => resolve({ data: null, error: new Error("get_user_context timed out") }), RPC_TIMEOUT_MS)
      );
      const result = await Promise.race([(supabase as any).rpc("get_user_context"), timeout]);
      if (version !== versionRef.current) return;
      if (result.error) {
        console.error("get_user_context RPC error (silent refresh):", result.error);
        return;
      }
      const ctx = result.data as UserContextRpcResult | null;

      let nextAdmin = false;
      let nextList: string[] = [];
      if (ctx && ctx.business_user_id) {
        nextAdmin = ctx.is_system_admin === true;
        nextList =
          Array.isArray(ctx.permissions) &&
          ctx.permissions.every((value): value is string => typeof value === "string") &&
          !ctx.permissions.includes("*")
            ? ctx.permissions
            : [];
        permissionsCache.set(cacheKey, { permissions: nextList, timestamp: Date.now() });
      }

      if (nextAdmin !== isSystemAdminRef.current) setIsSystemAdmin(nextAdmin);
      if (!sameList(nextList, permissionsRef.current)) {
        setPermissions(nextList);
        setPermissionSet(expandPermissions(nextList));
      }
    } catch (error) {
      console.error("Error refreshing permissions:", error);
    }
  }, []);

  const refreshPermissionsSilentlyVoid = useCallback(() => {
    void refreshPermissionsSilently();
  }, [refreshPermissionsSilently]);

  // Ao voltar à janela (outro separador mudou um papel), relê as permissões — no máximo uma vez a cada 30 s.
  useEffect(() => {
    const onReturn = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      if (Date.now() - lastFetchAtRef.current < PERMISSIONS_FOCUS_REFRESH_THROTTLE_MS) return;
      void refreshPermissionsSilently();
    };
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("focus", onReturn);
    return () => {
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("focus", onReturn);
    };
  }, [refreshPermissionsSilently]);

  // Memoized so consumers of usePermissions() only see a new context value
  // when one of these actually changes, instead of on every
  // PermissionsProvider render (all the function fields are already stable
  // via useCallback above, so this memo only recomputes on real changes).
  const value = useMemo(
    () => ({
      permissions: vista?.permissoes ?? permissions,
      loading: vista ? false : loading,
      isSystemAdmin: vista ? vista.administrador : isSystemAdmin,
      hasPermission,
      hasAnyPermission,
      hasModuleAccess,
      refreshPermissions,
      refreshPermissionsSilently: refreshPermissionsSilentlyVoid,
    }),
    [vista, permissions, loading, isSystemAdmin, hasPermission, hasAnyPermission, hasModuleAccess, refreshPermissions, refreshPermissionsSilentlyVoid],
  );

  return (
    <PermissionsContext.Provider value={value}>
      {children}
    </PermissionsContext.Provider>
  );
}

export function usePermissions() {
  const context = useContext(PermissionsContext);
  if (context === undefined) {
    throw new Error("usePermissions must be used within a PermissionsProvider");
  }
  return context;
}

/** Como usePermissions, mas devolve `undefined` fora do PermissionsProvider (componentes também montados sem ele, ex. em testes). */
export function usePermissionsOpcional(): PermissionsContextType | undefined {
  return useContext(PermissionsContext);
}
