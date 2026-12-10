/**
 * Ausencias -- ecra unico de gestao, com dois separadores por PERMISSAO.
 *
 * Antes havia dois itens de menu separados ("Aprovacoes" e "Ausencias da
 * organizacao"), que pareciam dois modulos quando sao o mesmo dominio --
 * so com autorizacoes diferentes por accao:
 *   - "Aprovacoes": quem tem `hr.ausencias.aprovar.chefia` OU
 *     `hr.ausencias.aprovar.rh` (chefia e RH, no MESMO ecra -- ver
 *     `AprovacoesConteudo` em `AusenciasAprovacoes.tsx`).
 *   - "Organizacao": quem tem `hr.ausencias.view`.
 *
 * As permissoes por separador NAO MUDAM aqui -- e so reorganizacao visual.
 * `ProtectedRoute` ja bloqueia quem nao tem nenhuma das tres antes disto
 * renderizar; o `SemAcessoCard` abaixo e so defesa a mais (nunca devia
 * aparecer na pratica).
 *
 * O separador activo vive na URL (`?tab=aprovacoes` / `?tab=organizacao`),
 * para que um link directo continue a funcionar e o botao de recuar do
 * browser va para o separador anterior. Por omissao entra em "Aprovacoes"
 * se a pessoa tiver essa permissao (e a accao mais urgente), senao em
 * "Organizacao".
 */
import { useSearchParams } from "react-router-dom";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { ListaSeparadoresRh, SeparadorRh } from "@/components/rh-exemplo/visual/SeparadoresRh";
import { OlyviaLoader } from "@/components/ui/olyvia-loader";
import { NoOrganizationState } from "@/components/NoOrganizationState";
import { SemAcessoCard } from "@/components/rh-exemplo/SemAcessoCard";
import { AprovacoesConteudo } from "@/pages/rh-exemplo/RhAusenciasAprovacoes";
import { OrganizacaoConteudo } from "@/pages/rh-exemplo/RhAusenciasOrganizacao";
import { useCompany } from "@/components/rh-exemplo/hooks/useCompany";
import { usePermissions } from "@/components/rh-exemplo/hooks/usePermissions";
import { useTranslation } from "@/hooks/useTranslation";

const TAB_APROVACOES = "aprovacoes";
const TAB_ORGANIZACAO = "organizacao";

export default function RhAusenciasGestao() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();

  const { activeCompany, isLoading: companyLoading } = useCompany();
  const { hasAnyPermission, hasPermission, loading: permissionsLoading } = usePermissions();

  const podeAprovar = hasAnyPermission([
    "hr.ausencias.aprovar.chefia",
    "hr.ausencias.aprovar.rh",
  ]);
  const podeOrganizacao = hasPermission("hr.ausencias.view");

  if (companyLoading || permissionsLoading) return <OlyviaLoader />;
  if (!activeCompany) return <NoOrganizationState />;
  if (!podeAprovar && !podeOrganizacao) return <SemAcessoCard className="m-6" />;

  const tabPedido = searchParams.get("tab");
  const tabPedidoPermitido =
    (tabPedido === TAB_APROVACOES && podeAprovar) ||
    (tabPedido === TAB_ORGANIZACAO && podeOrganizacao);
  const activeTab = tabPedidoPermitido ? tabPedido : podeAprovar ? TAB_APROVACOES : TAB_ORGANIZACAO;

  const mudarTab = (valor: string) =>
    setSearchParams(
      (anterior) => {
        const proximos = new URLSearchParams(anterior);
        proximos.set("tab", valor);
        return proximos;
      },
      { replace: true },
    );

  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h1 className="text-2xl font-extrabold tracking-[-0.03em] text-violet-950 dark:text-violet-100">{t("hr.ausencias.gestao.titulo")}</h1>
        <p className="text-sm text-muted-foreground">{t("hr.ausencias.gestao.descricao")}</p>
      </div>

      <Tabs value={activeTab} onValueChange={mudarTab} className="space-y-5">
        <ListaSeparadoresRh>
          {podeAprovar && (
            <SeparadorRh value={TAB_APROVACOES} rotulo={t("hr.ausencias.gestao.tabAprovacoes")} />
          )}
          {podeOrganizacao && (
            <SeparadorRh value={TAB_ORGANIZACAO} rotulo={t("hr.ausencias.gestao.tabOrganizacao")} />
          )}
        </ListaSeparadoresRh>

        {podeAprovar && (
          <TabsContent value={TAB_APROVACOES} className="mt-0">
            <AprovacoesConteudo tabParam="subtab" />
          </TabsContent>
        )}

        {podeOrganizacao && (
          <TabsContent value={TAB_ORGANIZACAO} className="mt-0">
            <OrganizacaoConteudo tabParam="subtab" />
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}
