/**
 * Organização (RH de exemplo), num só organograma: Grupo > Empresas (entidades legais) > Filiais > Centros de trabalho >
 * PESSOAS. As pessoas estão debaixo do centro onde trabalham (a chefia primeiro, os subordinados por baixo, com «Reporta a»),
 * e quem tem vínculo legal mas ainda não tem centro fica em «Sem centro atribuído». Daqui liga-se, altera-se e desliga-se a
 * pessoa (vínculo legal = empresa e filial; local de trabalho = o centro, que pode ser de outra filial). Clicar numa pessoa
 * abre a ficha de RH; clicar num nó abre o painel do nó. Ligado à base: filiais (árvore da organização), centros (locais de
 * trabalho), NIF, morada e hierarquia das filiais, e colocação das pessoas no organograma.
 *
 * Os endereços antigos `?vista=chefias` e `?vista=estrutura` (a página já teve duas abas) voltam à página sem parâmetro.
 */
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CabecalhoPagina } from "@/components/negocio-metas/CabecalhoPagina";
import { ArvoreOrganizacao } from "@/components/rh-exemplo/organizacao/ArvoreOrganizacao";
import { BarraOrganizacao } from "@/components/rh-exemplo/organizacao/BarraOrganizacao";
import { DesligarDialogo } from "@/components/rh-exemplo/organizacao/DesligarDialogo";
import { FormularioLigacao } from "@/components/rh-exemplo/organizacao/FormularioLigacao";
import { LegendaOrganizacao } from "@/components/rh-exemplo/organizacao/LegendaOrganizacao";
import { PainelNo } from "@/components/rh-exemplo/organizacao/PainelNo";
import { usePaginaOrganizacao } from "@/components/rh-exemplo/organizacao/usePaginaOrganizacao";
import { usePermissions } from "@/components/rh-exemplo/hooks/usePermissions";
import { CartaoRh } from "@/components/rh-exemplo/visual/CartaoRh";
import { GrelhaRh } from "@/components/rh-exemplo/visual/HeroRh";
import { ALERTA_ERRO, BOTAO_BRANCO, BOTAO_CONTORNO, HEROI_HERANCA, NOTA_RH } from "@/components/rh-exemplo/visual/estilos";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";

const ORGANIZACAO_URL = "/rh-exemplo/organizacao";

function PaginaOrganizacao() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const p = usePaginaOrganizacao();
  const { hasPermission } = usePermissions();
  // Ligar, Alterar e Desligar escrevem a colocação: pedem `hr.pessoas.colocacao.edit` (a RLS recusaria o resto).
  const podeAlterar = hasPermission("hr.pessoas.colocacao.edit");
  const botaoLigar = !podeAlterar ? null : (
    <Button type="button" className={cn(BOTAO_BRANCO, "hover:bg-white")} onClick={() => p.abrirForm(null)}>
      <UserPlus className="h-4 w-4" aria-hidden="true" />
      {t("rhOrg.ligarPessoa")}
    </Button>
  );
  return (
    <div className="space-y-5 p-4 sm:p-6">
      {/* O cabeçalho de sempre (migalhas, título, subtítulo e o botão), dentro do herói em gradiente: só aspeto. */}
      <div className={HEROI_HERANCA}>
        <GrelhaRh />
        <CabecalhoPagina
          titulo={t("rhOrg.titulo")} subtitulo={t("rhOrg.sub")} aviso={null}
          pai={{ to: "/rh-exemplo/pessoas", texto: t("rhOrg.pai") }} acoes={botaoLigar}
        />
      </div>
      <div className="space-y-5">
        <p role="note" className={NOTA_RH}>{t("rhOrg.ajuda")}</p>
        <BarraOrganizacao termo={p.termo} aoPesquisar={p.setTermo} aoExpandir={p.expandirTudo} aoRecolher={p.recolherTudo} />
        <p role="status" aria-live="polite" className="min-h-5 text-sm text-muted-foreground">{p.aviso}</p>
        {p.semPermissao && <p role="alert" className={ALERTA_ERRO}>{t("rhOrg.semPermissao")}</p>}
        {p.falhaDados && <p role="alert" className={ALERTA_ERRO}>{t("rhOrg.falhaDados")}</p>}
        {p.falhaLeitura && (
          <div role="alert" className={cn("flex flex-wrap items-center gap-3", ALERTA_ERRO)}>
            <span>{t("rhOrg.falhaLeitura")}</span>
            <Button type="button" variant="outline" size="sm" className={cn("min-h-11", BOTAO_CONTORNO)} onClick={p.recarregar}>{t("rhOrg.tentarDeNovo")}</Button>
          </div>
        )}
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_260px]">
          <CartaoRh semEntrada className="p-3 sm:p-5">
            {p.loading ? (
              <p role="status" className="py-10 text-center text-muted-foreground">{t("rhOrg.carregar")}</p>
            ) : p.visivel ? (
              <ArvoreOrganizacao
                raiz={p.visivel} abertos={p.abertos} seleccionado={p.seleccionado} aoAlternar={p.alternar} aoAbrir={p.setSeleccionado}
                aoAbrirPessoa={(id) => navigate(`/rh-exemplo/pessoas/${id}`)}
              />
            ) : (
              <p className="py-10 text-center text-muted-foreground">{t("rhOrg.semResultados")}</p>
            )}
          </CartaoRh>
          <LegendaOrganizacao />
        </div>
        <PainelNo
          est={p.est} estado={p.estado} pessoas={p.porId} no={p.noAberto} aoFechar={() => p.setSeleccionado(null)}
          aoLigar={() => p.abrirForm(null)} aoAlterar={p.abrirForm} aoDesligar={p.setADesligar} podeAlterar={podeAlterar}
        />
        <FormularioLigacao
          aberto={p.form.aberto} est={p.est} estado={p.estado} pessoas={p.pessoas} pessoaInicial={p.form.pessoaInicial}
          aoFechar={p.fecharForm} aoGuardar={p.guardar}
        />
        <DesligarDialogo pessoa={p.pessoaADesligar} aoCancelar={() => p.setADesligar(null)} aoConfirmar={p.desligar} />
      </div>
    </div>
  );
}

export default function RhOrganizacao() {
  const [params] = useSearchParams();
  if (params.has("vista")) return <Navigate to={ORGANIZACAO_URL} replace />;
  return <PaginaOrganizacao />;
}
