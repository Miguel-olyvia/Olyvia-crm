// BMG-Services (fase 0): o perfil e os módulos da empresa ativa (org_perfil + org_modulos), lidos por rpc_org_contexto.
// Regra de ouro: sem linhas (a Mudelar), sem a função na base ou com erro, devolve o contexto VAZIO em silêncio (sem toast, sem
// exceção): sem tema, sem filtro de menu, sem redirecionamentos, tudo como hoje.
import { createContext, useContext } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { MapaModulos } from "@/lib/modulosOrg";

export type TemaEmpresa = "bmg" | "olyvia";

export interface OrgContexto {
  tema: TemaEmpresa | null;
  /** Cor de acento da empresa (#RRGGBB), p.ex. a da BM24 ou da BMClean. */
  corAcento: string | null;
  tipoNegocio: string | null;
  modulos: MapaModulos;
}

export const CONTEXTO_VAZIO: OrgContexto = Object.freeze({ tema: null, corAcento: null, tipoNegocio: null, modulos: Object.freeze({}) });

const COR_HEX = /^#[0-9a-fA-F]{6}$/;

/** O jsonb da RPC, validado campo a campo: o que não tiver a forma esperada fica como no contexto vazio. */
export function normalizarContexto(raw: unknown): OrgContexto {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return CONTEXTO_VAZIO;
  const r = raw as Record<string, unknown>;
  const tema = r.tema === "bmg" || r.tema === "olyvia" ? r.tema : null;
  const corAcento = typeof r.cor_acento === "string" && COR_HEX.test(r.cor_acento) ? r.cor_acento : null;
  const tipoNegocio = typeof r.tipo_negocio === "string" ? r.tipo_negocio : null;
  const modulos: Record<string, boolean> = {};
  if (r.modulos && typeof r.modulos === "object" && !Array.isArray(r.modulos)) {
    for (const [k, v] of Object.entries(r.modulos as Record<string, unknown>)) if (typeof v === "boolean") modulos[k] = v;
  }
  if (!tema && !corAcento && !tipoNegocio && Object.keys(modulos).length === 0) return CONTEXTO_VAZIO;
  return { tema, corAcento, tipoNegocio, modulos };
}

async function lerContexto(orgId: string): Promise<OrgContexto> {
  try {
    // Os tipos da base ainda não têm a função (migração 20270160000000 por aplicar).
    const { data, error } = await (supabase as any).rpc("rpc_org_contexto", { p_organization_id: orgId });
    if (error) return CONTEXTO_VAZIO;
    return normalizarContexto(data);
  } catch {
    return CONTEXTO_VAZIO;
  }
}

/** O contexto da empresa ativa. Sem organização, a carregar ou com erro: CONTEXTO_VAZIO. */
export function useOrgContexto(orgId: string | null | undefined): OrgContexto {
  return useOrgContextoEstado(orgId).contexto;
}

/**
 * O contexto e se já chegou (fase 1: a guarda das rotas /edificios/* espera pela resposta antes de decidir, para não mandar embora
 * quem tem o módulo enquanto o contexto carrega). Mesma chave de cache que o useOrgContexto: não faz outro pedido.
 */
export function useOrgContextoEstado(orgId: string | null | undefined): { contexto: OrgContexto; carregado: boolean } {
  const { data, isFetched } = useQuery({
    queryKey: ["org-contexto", orgId],
    queryFn: () => lerContexto(orgId as string),
    enabled: !!orgId,
    staleTime: 5 * 60 * 1000,
    // lerContexto nunca falha (o erro já é o contexto vazio): nada a repetir
    retry: false,
  });
  return { contexto: orgId && data ? data : CONTEXTO_VAZIO, carregado: !!orgId && isFetched };
}

/**
 * O contexto da empresa ativa para o menu e a guarda das rotas, dado pelo Layout. Fora do Layout (testes, portal) o valor por
 * omissão é o contexto vazio: o menu fica como hoje.
 */
export const OrgContextoContext = createContext<OrgContexto>(CONTEXTO_VAZIO);
export const useOrgContextoAtivo = (): OrgContexto => useContext(OrgContextoContext);

/** Os tipos de negócio das empresas BMG (BMGest, BM24, BMClean, BMConcierge e o Grupo). «obras» e null (a Mudelar) não são BMG. */
const TIPOS_NEGOCIO_BMG: ReadonlySet<string> = new Set(["gestao_fm", "manutencao", "limpeza", "concierge", "holding"]);
/** Se a empresa é do Grupo BMG. Enquanto o contexto carrega o tipo é null: dá false (fica como na Mudelar). */
export const ehNegocioBmg = (tipoNegocio: string | null | undefined): boolean => !!tipoNegocio && TIPOS_NEGOCIO_BMG.has(tipoNegocio);
