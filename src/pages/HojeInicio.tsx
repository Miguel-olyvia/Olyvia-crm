// A primeira página (/home), 28/10: para quem vê Pessoas (em todas as organizações desde 13/11, sem o interruptor negocio_workflow_config), é o
// Hoje do protótipo V1 (o /negocios aberto no Hoje: o de cada papel, o do técnico, a agenda); para os outros, o Hoje do CRM de sempre.
import { lazy, Suspense } from "react";
import { usePermissions } from "@/hooks/usePermissions";
import { useNegociosAtivos } from "@/hooks/pessoas/useNegociosAtivos";
import { useTemPapelNegocio } from "@/hooks/pessoas/useTemPapelNegocio";
import { useTecnicoFora } from "@/components/SoTecnicoFora";

const Home = lazy(() => import("./Home"));
const NegociosEmylia = lazy(() => import("./NegociosEmylia"));
const aCarregar = <div className="p-6 text-muted-foreground">A carregar…</div>;

export default function HojeInicio() {
  const { hasPermission, loading } = usePermissions();
  const negocios = useNegociosAtivos({ habilitado: !loading && hasPermission("pessoas.view") });
  // 30/10 (20270101340000): o técnico de obra pela base (o cargo do RH) também abre no Hoje, sem pessoas.view (17/11: os outros papéis
  // do RH saíram; esses abrem pelas permissões do perfil)
  // 09/11: o perfil «Ser técnico de obra» (negocios.obra.tecnico) abre sempre no Hoje do técnico (sem a conta ligada ao RH, o aviso).
  // O código vai literal: a guarda do editor (garantiaPermissoes.test.ts) procura-o nas chamadas a hasPermission.
  const tecnicoPorPerfil = hasPermission("negocios.obra.tecnico");
  // 4/12: o técnico de fora (Equipas de obra › Acessos) só vê o seu dia e a sua agenda
  const soOMeuDia = useTecnicoFora();
  const papel = useTemPapelNegocio({ habilitado: !loading && (!hasPermission("pessoas.view") || tecnicoPorPerfil) });
  if (loading || negocios.isLoading || papel.loading) return aCarregar;
  const hojeV1 = (negocios.ativo && hasPermission("pessoas.view")) || papel.tem || tecnicoPorPerfil;
  return <Suspense fallback={aCarregar}>{hojeV1 ? <NegociosEmylia vistaInicial="hoje" soOMeuDia={soOMeuDia} /> : <Home />}</Suspense>;
}
