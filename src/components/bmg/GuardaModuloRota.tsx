// BMG-Services (fase 0): a guarda das rotas por módulo da empresa ativa. Uma rota de um módulo desligado na empresa (ex. /frota na
// BMClean) vai para /home com o aviso «X» não existe em <empresa>. Com o mapa vazio (a Mudelar, o contexto a carregar ou a RPC em
// falta) não faz nada. /home e as rotas fora do menu nunca se bloqueiam, por isso não há voltas sem fim.
import { useEffect, useRef, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { toast } from "@/hooks/use-toast";
import { useTranslation } from "@/hooks/useTranslation";
import { useCompany } from "@/contexts/CompanyContext";
import { useOrgContextoAtivo } from "@/hooks/useOrgContexto";
import { mapaVazio } from "@/lib/modulosOrg";
import { rotaBloqueada } from "@/components/sidebar/modulosMenu";

export function GuardaModuloRota({ children }: { children: ReactNode }) {
  const { modulos } = useOrgContextoAtivo();
  const { activeCompany } = useCompany();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { t } = useTranslation();
  const avisada = useRef<string | null>(null);

  const bloqueio = mapaVazio(modulos) ? null : rotaBloqueada(pathname, modulos);

  useEffect(() => {
    if (!bloqueio) {
      avisada.current = null;
      return;
    }
    // Um aviso por rota recusada (o efeito pode correr duas vezes antes de a navegação acabar).
    if (avisada.current !== pathname) {
      avisada.current = pathname;
      toast({
        title: t("bmg.moduloInexistente", {
          modulo: t(bloqueio),
          empresa: activeCompany?.name || t("bmg.estaEmpresa"),
        }),
      });
    }
    navigate("/home", { replace: true });
  }, [bloqueio, pathname, navigate, t, activeCompany?.name]);

  // A página de um módulo desligado nem chega a montar (nem a pedir dados).
  if (bloqueio) return null;
  return <>{children}</>;
}

export default GuardaModuloRota;
