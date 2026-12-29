// Wrapper: o catálogo real de permissões (anew_permissions) e quem está a editar, para a matriz das roles. Mesma leitura e
// mesma regra de visibilidade de src/pages/Roles.tsx: só módulos do menu, e quem não é administrador de sistema só vê as
// permissões que ele próprio tem.
import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { CATALOGO_PERMISSOES_QUERY_KEY, lerCatalogoPermissoes } from "@/lib/catalogoPermissoes";
import { usePermissions } from "@/hooks/usePermissions";
import { supabase } from "@/integrations/supabase/client";
import { useOrgContextoAtivo } from "@/hooks/useOrgContexto";
import { ehModuloBmg } from "@/lib/modulosOrg";
import { permissoesVisiveis, type Editor } from "../logica";
import { mensagemDeErro, permissoesDoMenu } from "../rolesReais";
import type { Permissao } from "../tipos";

export interface CatalogoPermissoes {
  /** Todas as permissões em uso (permissoesEmUso.ts); as escondidas não entram. */
  catalogo: Permissao[];
  /** Quem edita: administrador de sistema ou as permissões que tem. */
  editor: Editor;
  /** As que quem edita pode ver e dar (a matriz mostra só estas). */
  visiveis: Permissao[];
  carregando: boolean;
  erro: string | null;
}

/** A regra da base para quem dá roles. Se não se conseguir ler, fica a mais apertada (só as roles com permissões que a pessoa tem). */
async function lerSouAdminGlobal(): Promise<boolean> {
  const { data, error } = await supabase.rpc("fn_sou_admin_global" as never);
  if (error) throw error;
  return (data as unknown) === true;
}

export function useCatalogoPermissoes(): CatalogoPermissoes {
  const { permissions, isSystemAdmin, loading } = usePermissions();
  const consulta = useQuery({ queryKey: CATALOGO_PERMISSOES_QUERY_KEY, queryFn: lerCatalogoPermissoes });
  const { data: adminGlobal = false } = useQuery({ queryKey: ["sou-admin-global"], queryFn: lerSouAdminGlobal, staleTime: 5 * 60_000 });
  // As bmg.* só no editor das empresas com algum módulo bmg_* ligado (na Mudelar o editor fica igual).
  const { modulos } = useOrgContextoAtivo();
  const comBmg = Object.entries(modulos).some(([k, v]) => v === true && ehModuloBmg(k));
  const catalogo = useMemo(() => permissoesDoMenu(consulta.data ?? [], { comBmg }), [consulta.data, comBmg]);
  const editor = useMemo<Editor>(() => ({ administradorSistema: !!isSystemAdmin, adminGlobal, codigos: permissions ?? [] }), [isSystemAdmin, adminGlobal, permissions]);
  const visiveis = useMemo(() => permissoesVisiveis(catalogo, editor), [catalogo, editor]);
  return { catalogo, editor, visiveis, carregando: loading || consulta.isPending, erro: consulta.error ? mensagemDeErro(consulta.error) : null };
}
