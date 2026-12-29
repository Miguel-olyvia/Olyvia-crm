/**
 * Os papeis (`anew_roles`) da organizacao activa, para o passo do ACESSO.
 *
 * O passo "Configuracoes gerais" do assistente de criacao de pessoa nao e
 * sobre a pessoa: e sobre o que ela pode ver no software. E isso e o papel de
 * acesso, que vive em `anew_roles` -- NAO o cargo de RH, que e outro conceito
 * e vive em `pessoas.cargo` / `pessoas_vinculos`.
 *
 * Este hook so LE. A criacao e edicao de papeis continua a ser exclusiva do
 * ecra de Papeis (`/roles`, protegido por `roles.view`, escrita por
 * `rpc_create_role` e companhia): nao se embute superficie de edicao de
 * permissoes do sistema dentro de um ecra de RH.
 */
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useCompany } from "@/contexts/CompanyContext";
import { isPermissionError } from "@/lib/hr/hrDb";
import { captureFlowError } from "@/lib/observability/captureFlowError";

export interface PapelDaOrganizacao {
  id: string;
  name: string;
  code: string | null;
}

export function usePapeisDaOrganizacao() {
  const { activeCompany } = useCompany();
  const [papeis, setPapeis] = useState<PapelDaOrganizacao[]>([]);
  const [loading, setLoading] = useState(true);
  const [semPermissao, setSemPermissao] = useState(false);

  const load = useCallback(async () => {
    if (!activeCompany?.id) {
      setPapeis([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setSemPermissao(false);
    // 29/12: valem também os papéis das empresas acima (a base aceita-os); se a hierarquia não se ler, ficam os da própria empresa
    const ids = [activeCompany.id];
    for (let i = 0; i < 10; i += 1) {
      const { data: h, error: eh } = await supabase.from("anew_hierarchy").select("parent_org_id").eq("child_org_id", ids[ids.length - 1]).limit(1).maybeSingle();
      if (eh) captureFlowError(eh, "hr-papeis-load");
      const pai = (h as { parent_org_id: string | null } | null)?.parent_org_id;
      if (!pai || ids.includes(pai)) break;
      ids.push(pai);
    }
    const { data, error } = await supabase
      .from("anew_roles")
      .select("id, name, code, organization_id")
      .in("organization_id", ids)
      .is("deleted_at", null)
      .order("name", { ascending: true });

    if (error) {
      if (isPermissionError(error)) setSemPermissao(true);
      else captureFlowError(error, "hr-papeis-load");
      setPapeis([]);
      setLoading(false);
      return;
    }
    // o mesmo código na filial e na empresa acima: fica só o da empresa mais próxima
    const lidos = (data ?? []) as (PapelDaOrganizacao & { organization_id: string })[];
    const distancia = (p: { organization_id: string }) => ids.indexOf(p.organization_id);
    setPapeis(lidos.filter((p) => !p.code || !lidos.some((o) => o.code === p.code && distancia(o) < distancia(p))));
    setLoading(false);
  }, [activeCompany?.id]);

  useEffect(() => {
    void load();
  }, [load]);

  return { papeis, loading, semPermissao, refresh: load };
}
