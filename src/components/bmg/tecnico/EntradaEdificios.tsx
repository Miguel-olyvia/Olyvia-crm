// BMG-Services (18/12): a entrada do módulo Edifícios (/edificios) e do /home para os técnicos. Quem tem a área do técnico
// (bmg.tecnico.area) e não vê a carteira (bmg.edificios.ver) — os técnicos e auxiliares, que passam a ter só o RH e a área técnica —
// vai para /edificios/hoje; os outros perfis entram como sempre (a carteira). Na Mudelar nada muda: ninguém tem permissões bmg.*.
// Os códigos vão literais (sem importar pecas.tsx): este ficheiro entra no App.tsx e no /home, e não deve puxar o módulo inteiro.
import { Navigate } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { usePermissions } from "@/hooks/usePermissions";

/** Vai para a área do técnico? (pura, para os testes) */
export const vaiParaAreaTecnico = (tem: (p: string) => boolean): boolean => tem("bmg.tecnico.area") && !tem("bmg.edificios.ver");

export function EntradaEdificios() {
  const { hasPermission, loading } = usePermissions();
  if (loading) return <p role="status" className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />A carregar…</p>;
  return <Navigate to={vaiParaAreaTecnico(hasPermission) ? "/edificios/hoje" : "/edificios/carteira"} replace />;
}

export default EntradaEdificios;
