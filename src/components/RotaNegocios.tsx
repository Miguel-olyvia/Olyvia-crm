// 30/10/2026 (20270101340000): o /negocios abre a quem tem pessoas.view pelo perfil da Olyvia OU (17/11) é técnico de obra pela base
// (neg_meus_papeis: o cargo técnico de obra do RH, como antes). O Papel no Negócio do RH (Financeiro, Compras e armazém, Gestor de obra…)
// saiu: esses entram pelas permissões do perfil. Sem nenhum, fica o "Sem acesso" de sempre (ProtectedRoute).
import type { ReactNode } from "react";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { usePermissions } from "@/hooks/usePermissions";
import { useTemPapelNegocio } from "@/hooks/pessoas/useTemPapelNegocio";
import { OlyviaLoader } from "@/components/ui/olyvia-loader";

/** As permissões do perfil com que se trabalha nas obras (as Operações e a app do técnico). */
// 03/12: também «Ver o plano de obra» (o supervisor de obra) e «Ver o ecrã dos técnicos» (/tecnicos passa por aqui)
const PERMS_OBRA = ["negocios.obra.executar", "negocios.obra.planear", "negocios.obra.tecnico", "negocios.obra.ver", "negocios.tecnicos.ver"] as const;

export function RotaNegocios({ children }: { children: ReactNode }) {
  const { hasPermission, hasAnyPermission, loading } = usePermissions();
  // 10/11: também quem trabalha nas obras pelo perfil (executar, planear ou ser técnico), sem pessoas.view: entra no Hoje e nas Operações
  const comPermissao = !loading && (hasPermission("pessoas.view") || hasAnyPermission([...PERMS_OBRA]));
  const papel = useTemPapelNegocio({ habilitado: !loading && !comPermissao });
  if (!loading && !comPermissao && !papel.loading && papel.tem) return <>{children}</>;
  if (!comPermissao && (loading || papel.loading)) return <OlyviaLoader text="A carregar…" className="min-h-[50vh] p-6" />;
  return <ProtectedRoute permissions={["pessoas.view", ...PERMS_OBRA]}>{children}</ProtectedRoute>;
}
