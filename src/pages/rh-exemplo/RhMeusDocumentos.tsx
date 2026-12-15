/**
 * "Os meus documentos" -- o ecra onde qualquer pessoa com ficha em RH ve e
 * assina os seus proprios documentos, sem precisar de `hr.pessoas.documentos.view`.
 *
 * Segue o MESMO padrao de `Ausencias.tsx`: abre sempre na ficha ligada a
 * conta de quem esta a usar a aplicacao, e o conteudo e o mesmo componente do
 * separador da ficha -- nao uma segunda copia que diverge ao primeiro ajuste.
 *
 * As permissoes de RH (`view`, `emitir`, `anular`, ...) vao explicitamente a
 * `false`: quem abre este ecra pode nao ter nenhuma delas, e ainda assim ve os
 * SEUS documentos por `souAPessoa` + `hr.pessoas.documentos.view.own`.
 */
import { OlyviaLoader } from "@/components/ui/olyvia-loader";
import { NoOrganizationState } from "@/components/NoOrganizationState";
import { PessoaDocumentosTab } from "@/components/rh-exemplo/PessoaDocumentosTab";
import { useCompany } from "@/components/rh-exemplo/hooks/useCompany";
import { useMinhaPessoa } from "@/components/rh-exemplo/hooks/useMinhaPessoa";
import { usePermissions } from "@/components/rh-exemplo/hooks/usePermissions";
import { HeroRh } from "@/components/rh-exemplo/visual/HeroRh";
import { CONTEUDO_MINHA_AREA, HERO_COMPACTO, VAZIO_RH } from "@/components/rh-exemplo/visual/estilos";
import { useTranslation } from "@/hooks/useTranslation";

export default function RhMeusDocumentos() {
  const { t } = useTranslation();
  const { activeCompany, isLoading: companyLoading } = useCompany();
  const { hasPermission, loading: permissionsLoading } = usePermissions();
  const minha = useMinhaPessoa();

  if (companyLoading || permissionsLoading || minha.loading) return <OlyviaLoader />;
  if (!activeCompany) return <NoOrganizationState />;

  if (minha.semFicha || !minha.pessoaId) {
    return (
      <div className="space-y-5 py-4 sm:p-6">
        <HeroRh titulo={t("hr.documentos.minhas.titulo")} className={HERO_COMPACTO} />
        <div className={VAZIO_RH}>{t("hr.documentos.minhas.semFicha")}</div>
      </div>
    );
  }

  // Aspeto (lote 4): o herói do RH com o título (só ele anima a entrada) e o conteúdo, que é o mesmo separador da ficha,
  // com o aspeto novo por herança de classes.
  return (
    <div className="space-y-5 py-4 sm:p-6">
      <HeroRh titulo={t("hr.documentos.minhas.titulo")} className={HERO_COMPACTO} />
      <div className={CONTEUDO_MINHA_AREA}>
        <PessoaDocumentosTab
          pessoaId={minha.pessoaId}
          organizationId={activeCompany.id}
          souAPessoa
          permissoes={{
            view: false,
            viewOwn: hasPermission("hr.pessoas.documentos.view.own"),
            edit: false,
            emitir: false,
            anular: false,
            conteudoView: false,
            modelosView: false,
          }}
        />
      </div>
    </div>
  );
}
