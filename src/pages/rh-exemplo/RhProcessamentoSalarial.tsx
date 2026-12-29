/**
 * "Processamento Salarial" (nome de apresentacao; dominio interno continua
 * "vencimento" -- ficheiro, permissoes hr.vencimento.* e hooks nao mudam de
 * nome, so o titulo do ecra e o texto do menu, 20260917) e o dominio, nao so
 * a configuracao. Antes disto, o item de menu levava direito a
 * `ConfiguracaoVencimento.tsx` (20261201180000..20261201200000) -- so os
 * codigos de processamento e a regra do subsidio de alimentacao.
 * Estruturalmente errado: este e o ecra principal, e a configuracao e so UMA
 * PARTE dele.
 *
 * Dois separadores: "Visao geral" (FASE 1 do ciclo de vida do periodo --
 * abrir/fechar, resumo por pessoa e lancamentos pontuais; o recibo em si e a
 * exportacao ficam para a FASE 2, ver `ProcessamentoVisaoGeralTab.tsx`) e
 * "Configuracao" (o ecra antigo, importado tal como estava, sem duplicar
 * logica nenhuma -- a gestao de permissoes por seccao continua dentro de
 * `ConfiguracaoVencimento`).
 *
 * O separador activo fica na URL (`?tab=`), tal como
 * `AusenciasOrganizacao.tsx` -- assim um link directo para a configuracao
 * pode continuar a apontar para aqui com o separador certo aberto.
 */
import { useSearchParams } from "react-router-dom";
import { Tabs, TabsContent, TabsTrigger } from "@/components/ui/tabs";
import { OlyviaLoader } from "@/components/ui/olyvia-loader";
import { NoOrganizationState } from "@/components/NoOrganizationState";
import { SemAcessoCard } from "@/components/rh-exemplo/SemAcessoCard";
import { ProcessamentoVisaoGeralTab } from "@/components/rh-exemplo/processamento/ProcessamentoVisaoGeralTab";
import { ProcessamentoFluxoTab } from "@/components/rh-exemplo/fluxosC/ProcessamentoFluxoTab";
import { useCompany } from "@/components/rh-exemplo/hooks/useCompany";
import { usePermissions } from "@/components/rh-exemplo/hooks/usePermissions";
import { HeroRh } from "@/components/rh-exemplo/visual/HeroRh";
import { CLASSE_SEPARADOR_RH, ListaSeparadoresRh } from "@/components/rh-exemplo/visual/SeparadoresRh";
import { CONTEUDO_CONFIG_RH } from "@/components/rh-exemplo/visual/estilos";
import { cn } from "@/lib/utils";
import { useTranslation } from "@/hooks/useTranslation";
import { ContabilidadeTab } from "@/components/bms/rh/ContabilidadeTab";
import ConfiguracaoVencimento from "./RhConfiguracaoVencimento";

const ABA_PARAM = "tab";
const ABA_OMISSAO = "visao-geral";

export default function RhProcessamentoSalarial() {
  const { t } = useTranslation();
  const { activeCompany, isLoading: companyLoading } = useCompany();
  const { hasPermission, loading: permissionsLoading } = usePermissions();
  const [searchParams, setSearchParams] = useSearchParams();

  const podeVerCodigos = hasPermission("hr.vencimento.codigos.view");
  const podeVerSubsidio = hasPermission("hr.vencimento.subsidio.view");
  const podeVerPeriodo = hasPermission("hr.processamento.periodo.view");

  if (companyLoading || permissionsLoading) return <OlyviaLoader />;
  if (!activeCompany) return <NoOrganizationState />;
  if (!podeVerCodigos && !podeVerSubsidio && !podeVerPeriodo) return <SemAcessoCard className="m-6" />;

  const abaActiva = searchParams.get(ABA_PARAM) || ABA_OMISSAO;

  const mudarAba = (valor: string) =>
    setSearchParams((anterior) => {
      const proximos = new URLSearchParams(anterior);
      proximos.set(ABA_PARAM, valor);
      return proximos;
    });

  return (
    <div className="space-y-5">
      <HeroRh titulo={t("hr.vencimento.tituloPagina")} subtitulo={t("hr.vencimento.subtituloPagina")} />

      <Tabs value={abaActiva} onValueChange={mudarAba} className="space-y-5">
        <ListaSeparadoresRh>
          {/* 14/12: «Resumo» (o mesmo `?tab=visao-geral`); o fecho do período faz-se só no «Cálculo do mês». */}
          <TabsTrigger value="visao-geral" className={CLASSE_SEPARADOR_RH}>{t("rhProc.abaResumo")}</TabsTrigger>
          <TabsTrigger value="calculo" className={CLASSE_SEPARADOR_RH}>{t("rhFluxosC.proc.aba")}</TabsTrigger>
          {podeVerPeriodo && <TabsTrigger value="contabilidade" className={CLASSE_SEPARADOR_RH}>Contabilidade</TabsTrigger>}
          <TabsTrigger value="configuracao" className={CLASSE_SEPARADOR_RH}>{t("hr.vencimento.abaConfiguracao")}</TabsTrigger>
        </ListaSeparadoresRh>

        <TabsContent value="visao-geral" className="mt-0">
          <ProcessamentoVisaoGeralTab />
        </TabsContent>

        <TabsContent value="calculo" className={cn("mt-0", CONTEUDO_CONFIG_RH)}>
          <ProcessamentoFluxoTab />
        </TabsContent>

        <TabsContent value="contabilidade" className="mt-0">
          <ContabilidadeTab />
        </TabsContent>

        <TabsContent value="configuracao" className="mt-0">
          <ConfiguracaoVencimento />
        </TabsContent>
      </Tabs>
    </div>
  );
}
