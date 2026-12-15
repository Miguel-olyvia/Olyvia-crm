/**
 * "O meu ponto" -- o ecra que quase toda a gente ve, e para muitos o unico.
 *
 * Abre SEMPRE na ficha ligada a conta de quem esta a usar a aplicacao. Sem
 * ficha de RH nao e um erro: e um estado vazio proprio, que diz porque e que
 * nao ha nada e a quem falar.
 *
 * Quem tem `hr.assiduidade.picar` ve o botao de picar; quem nao tem ve o mes
 * em leitura -- e isso e legitimo para quem pica no quiosque e so quer
 * conferir.
 *
 * O conteudo e O MESMO componente do separador da ficha: sao a mesma coisa
 * vista de dois sitios, e duas copias divergiriam ao segundo ajuste.
 *
 * Esta em abas (Picar, Calendario, Horas extra, Justificacoes) e a aba aberta vive
 * no endereco (`?aba=`), para ligacoes directas. As horas extra da pessoa ja nao
 * tem pagina propria: o link antigo redireciona para a aba `horas-extra`.
 */
import { useSearchParams } from "react-router-dom";
import { OlyviaLoader } from "@/components/ui/olyvia-loader";
import { NoOrganizationState } from "@/components/NoOrganizationState";
import { PessoaAssiduidadeTab } from "@/components/rh-exemplo/PessoaAssiduidadeTab";
import { useCompany } from "@/components/rh-exemplo/hooks/useCompany";
import { useMinhaPessoa } from "@/components/rh-exemplo/hooks/useMinhaPessoa";
import { usePermissoesAssiduidade } from "@/components/rh-exemplo/hooks/usePermissoesAssiduidade";
import { CONTEUDO_MINHA_AREA, ENTRADA, TITULO_PAGINA_RH, VAZIO_RH } from "@/components/rh-exemplo/visual/estilos";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";

export default function RhMeuPonto() {
  const { t } = useTranslation();
  const { activeCompany, isLoading: companyLoading } = useCompany();
  const { permissoes, loading: permissoesALoad } = usePermissoesAssiduidade();
  const minha = useMinhaPessoa();
  const [params, setParams] = useSearchParams();

  // Nunca decidir o que mostrar com as permissoes ainda a carregar: o ecra
  // piscava entre "sem acesso" e o conteudo.
  if (companyLoading || permissoesALoad || minha.loading) return <OlyviaLoader />;
  if (!activeCompany) return <NoOrganizationState />;

  if (minha.semFicha || !minha.pessoaId) {
    return (
      <div className={cn("space-y-5 py-4 sm:p-6", ENTRADA)}>
        <h1 className={TITULO_PAGINA_RH}>{t("hr.assiduidade.meuPonto.titulo")}</h1>
        <div className={VAZIO_RH}>{t("hr.assiduidade.meuPonto.semFicha")}</div>
      </div>
    );
  }

  // Aspeto (lote 4): título grande sem herói (o gradiente é o cartão de picar), abas em pílula e os cartões das abas com o
  // aspeto da ficha. Só esta camada anima a entrada.
  return (
    <div className={cn("space-y-5 py-4 sm:p-6", ENTRADA, CONTEUDO_MINHA_AREA)}>
      <h1 className={TITULO_PAGINA_RH}>{t("hr.assiduidade.meuPonto.titulo")}</h1>
      <PessoaAssiduidadeTab
        abasEmPilula
        pessoaId={minha.pessoaId}
        pessoaNome={minha.nome ?? t("hr.assiduidade.meuPonto.eu")}
        souAPessoa
        permissoes={permissoes}
        cargo={minha.cargo}
        dataAdmissao={minha.dataAdmissao}
        aba={params.get("aba")}
        aoMudarAba={(aba) => setParams({ aba }, { replace: true })}
      />
    </div>
  );
}
