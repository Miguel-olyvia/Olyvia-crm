/**
 * Assiduidade e Ausencias -- ecra de topo que junta dois itens de menu que
 * ate agora eram separados:
 *   - "Ausencias" -- o ecra ja fundido `AusenciasGestao` (separadores
 *     "Aprovacoes"/"Organizacao" por permissao, nao tocados aqui).
 *   - "Mapa de assiduidade" -- o ecra `AssiduidadeOrganizacao`
 *     (separadores internos "Mapa do mes"/"Fila de trabalho", tambem nao
 *     tocados).
 *
 * Este ecra so acrescenta um NIVEL DE CIMA: o separador de dominio. Os dois
 * componentes existentes entram como conteudo, tal como ja funcionavam --
 * cada um continua a gerir a sua propria navegacao interna
 * (`?tab=`/`?subtab=` dentro de AusenciasGestao; nenhum parametro dentro de
 * AssiduidadeOrganizacao, que usa `Tabs` nao-controlado). O separador de
 * DOMINIO vive num parametro proprio, `?dominio=`, para nao colidir com
 * nenhum dos dois.
 *
 * Por omissao entra em "Ausencias" se a pessoa tiver alguma permissao desse
 * lado (aprovar OU ver a organizacao), senao em "Mapa de assiduidade" se
 * tiver `hr.assiduidade.view` -- a mesma logica de prioridade que
 * `AusenciasGestao` ja usa dentro do seu proprio nivel, aplicada agora
 * tambem aqui.
 */
import { useSearchParams } from "react-router-dom";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ENTRADA, LISTA_SEPARADORES_VIDRO, SEPARADOR_VIDRO } from "@/components/rh-exemplo/visual/estilos";
import { HeroRh } from "@/components/rh-exemplo/visual/HeroRh";
import { OlyviaLoader } from "@/components/ui/olyvia-loader";
import { NoOrganizationState } from "@/components/NoOrganizationState";
import { SemAcessoCard } from "@/components/rh-exemplo/SemAcessoCard";
import AusenciasGestao from "@/pages/rh-exemplo/RhAusenciasGestao";
import AssiduidadeOrganizacao from "@/pages/rh-exemplo/RhAssiduidadeOrganizacao";
import { useCompany } from "@/components/rh-exemplo/hooks/useCompany";
import { usePermissions } from "@/components/rh-exemplo/hooks/usePermissions";
import { useTranslation } from "@/hooks/useTranslation";

const DOMINIO_AUSENCIAS = "ausencias";
const DOMINIO_ASSIDUIDADE = "assiduidade";

export default function RhAssiduidadeEAusencias() {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();

  const { activeCompany, isLoading: companyLoading } = useCompany();
  const { hasAnyPermission, hasPermission, loading: permissionsLoading } = usePermissions();

  const podeAusencias = hasAnyPermission([
    "hr.ausencias.view",
    "hr.ausencias.aprovar.chefia",
    "hr.ausencias.aprovar.rh",
  ]);
  // equipa.view: a chefia vê o mapa da sua cadeia (a RLS de pessoas_picagens limita a quem aparece).
  const podeAssiduidade = hasAnyPermission(["hr.assiduidade.view", "hr.assiduidade.equipa.view"]);

  if (companyLoading || permissionsLoading) return <OlyviaLoader />;
  if (!activeCompany) return <NoOrganizationState />;
  if (!podeAusencias && !podeAssiduidade) return <SemAcessoCard className="m-6" />;

  const dominioPedido = searchParams.get("dominio");
  const dominioPedidoPermitido =
    (dominioPedido === DOMINIO_AUSENCIAS && podeAusencias) ||
    (dominioPedido === DOMINIO_ASSIDUIDADE && podeAssiduidade);
  const activeDominio = dominioPedidoPermitido
    ? dominioPedido
    : podeAusencias
      ? DOMINIO_AUSENCIAS
      : DOMINIO_ASSIDUIDADE;

  const mudarDominio = (valor: string) =>
    setSearchParams(
      (anterior) => {
        const proximos = new URLSearchParams(anterior);
        proximos.set("dominio", valor);
        return proximos;
      },
      { replace: true },
    );

  return (
    <div className="p-6">
      {/* O separador de dominio vive no heroi (vidro sobre o gradiente); o conteudo de cada dominio entra por baixo. */}
      <Tabs value={activeDominio} onValueChange={mudarDominio} className="space-y-6">
        <HeroRh
          titulo={t("hr.assiduidadeEAusencias.titulo")}
          acoes={
            <TabsList className={LISTA_SEPARADORES_VIDRO}>
              {podeAusencias && (
                <TabsTrigger value={DOMINIO_AUSENCIAS} className={SEPARADOR_VIDRO}>
                  {t("hr.assiduidadeEAusencias.tabAusencias")}
                </TabsTrigger>
              )}
              {podeAssiduidade && (
                <TabsTrigger value={DOMINIO_ASSIDUIDADE} className={SEPARADOR_VIDRO}>
                  {t("hr.assiduidadeEAusencias.tabAssiduidade")}
                </TabsTrigger>
              )}
            </TabsList>
          }
        />

        {podeAusencias && (
          <TabsContent value={DOMINIO_AUSENCIAS} className={`mt-0 ${ENTRADA}`}>
            <AusenciasGestao />
          </TabsContent>
        )}

        {podeAssiduidade && (
          <TabsContent value={DOMINIO_ASSIDUIDADE} className={`mt-0 ${ENTRADA}`}>
            <AssiduidadeOrganizacao />
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}
