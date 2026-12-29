// O que vai dentro do painel da ficha de RH: o cabeçalho com as ações, as abas fixas e, na parte que rola, o convite, o que
// falta da admissão e o conteúdo da aba. Cada pessoa monta isto de raiz (a chave é o id). Os dados vêm da ficha real (usePessoa).
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { OlyviaLoader } from "@/components/ui/olyvia-loader";
import { SheetClose, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { FaixaProgressoAdmissaoDaFicha } from "@/components/rh-exemplo/hooks/FaixaProgressoAdmissaoDaFicha";
import { CriarAcessoDialog } from "@/components/rh-exemplo/CriarAcessoDialog";
import { EliminarPessoaDialog } from "@/components/rh-exemplo/EliminarPessoaDialog";
import { EnviarConviteDialog } from "@/components/rh-exemplo/EnviarConviteDialog";
import { PessoaAdmissaoPendencias } from "@/components/rh-exemplo/PessoaAdmissaoPendencias";
import { PessoaConviteAdmissaoEstado } from "@/components/rh-exemplo/PessoaConviteAdmissaoEstado";
import { useConviteAdmissaoResumo, type ResumoConvite } from "@/components/rh-exemplo/hooks/useConviteAdmissaoResumo";
import { useFiliaisDaArvore } from "@/components/rh-exemplo/hooks/useFiliaisDaArvore";
import { podeConcluirAdmissao } from "@/components/rh-exemplo/hooks/estadoAdmissaoReal";
import { useConcluirAdmissao } from "@/components/rh-exemplo/hooks/useConcluirAdmissao";
import { useContaInativa } from "@/components/rh-exemplo/hooks/useContaInativa";
import { usePessoa } from "@/components/rh-exemplo/hooks/usePessoa";
import { usePessoaColocacaoOrganograma } from "@/components/rh-exemplo/hooks/usePessoaColocacaoOrganograma";
import { usePessoaFotografia } from "@/components/rh-exemplo/hooks/usePessoaFotografia";
import { podeEnviarNovoConvite } from "@/components/rh-exemplo/modoEnvioConvite";
import type { Pessoa } from "@/components/rh-exemplo/tipos";
import { useTranslation } from "@/hooks/useTranslation";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { CONTEUDO_FICHA_RH, ENTRADA } from "@/components/rh-exemplo/visual/estilos";
import { AbaCusto } from "@/components/rh-exemplo/custo/AbaCusto";
import { dataDeHojeISO } from "@/components/rh-exemplo/lib/afectacoes";
import { AbaCarreira } from "./AbaCarreira";
import { calcularAntiguidade, dataDaAntiguidade, formatarAntiguidade } from "./antiguidade";
import { AusenciasDaFichaProvider } from "./ausenciasDaFicha";
import { IndicadoresCabecalho, type IndicadoresCabecalhoProps } from "./IndicadoresCabecalho";
import { AbaAusencias, AbaContratos, AbaDocumentos, AbaPlaneamento } from "./AbasTempo";
import { AbaLaborais, AbaPessoais, AbaVisaoGeral, type AbaProps } from "./AbasPessoa";
import { AcoesFicha } from "./AcoesFicha";
import { CabecalhoFichaRh } from "./CabecalhoFichaRh";
import { contadoresDaFicha } from "./contadores";
import { ehAbaFicha, type AbaFicha } from "./abas";
import { ListaAbasFicha } from "./ListaAbasFicha";
import { PassoAcessoAdmissao } from "./PassoAcessoAdmissao";
import type { TeclaNavegacao, Vizinhas } from "./navegacao";
import { useContextoFicha, type ContextoFicha } from "./useContextoFicha";

const AbaProcessos = lazy(() => import("@/components/bms/rh/processos/AbaProcessos"));

export interface ConteudoFichaRhProps {
  id: string;
  vizinhas: Vizinhas;
  aoIr: (id: string, qual: TeclaNavegacao) => void;
  aba: string;
  aoMudarAba: (aba: string) => void;
  /** O painel deixou de carregar (ficha, «não encontrada» ou erro): é a altura de devolver o foco ao título ou ao botão. */
  aoPronta?: () => void;
  /** A pessoa foi eliminada (soft delete): quem abriu a ficha fecha-a e relê a lista. */
  aoEliminada?: () => void;
}

/** Chama `aoPronta` uma vez, quando o ramo que a usa aparece (depois de o DOM existir). */
function useAvisarPronta(aoPronta: (() => void) | undefined): void {
  const ultima = useRef(aoPronta);
  ultima.current = aoPronta;
  useEffect(() => {
    ultima.current?.();
  }, []);
}

function ACarregar() {
  const { t } = useTranslation();
  return (
    <div className="flex flex-1 items-center justify-center p-6">
      {/* O painel é um diálogo: precisa de um título mesmo a carregar. O loader é a região de estado. */}
      <SheetTitle className="sr-only">{t("rhForm.ficha.aCarregar")}</SheetTitle>
      <OlyviaLoader text={t("rhForm.ficha.aCarregar")} />
    </div>
  );
}

function NaoEncontrada({ aoPronta }: { aoPronta?: () => void }) {
  const { t } = useTranslation();
  useAvisarPronta(aoPronta);
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
      <SheetTitle tabIndex={-1} data-titulo-ficha="" className="outline-none">{t("hr.pessoa.notFound")}</SheetTitle>
      <SheetDescription>{t("rhForm.ficha.naoEncontrada")}</SheetDescription>
      <SheetClose asChild>
        <Button type="button" variant="outline" className="min-h-11">{t("rhForm.ficha.fecharAviso")}</Button>
      </SheetClose>
    </div>
  );
}

/** A leitura falhou (rede, base): não é «não encontrada». Diz-se, em português, e deixa tentar de novo. */
function ErroDeLeitura({ aoTentar, aoPronta }: { aoTentar: () => void; aoPronta?: () => void }) {
  const { t } = useTranslation();
  useAvisarPronta(aoPronta);
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center">
      <SheetTitle tabIndex={-1} data-titulo-ficha="" className="outline-none">{t("rhForm.ficha.erroTitulo")}</SheetTitle>
      <SheetDescription>{t("rhForm.ficha.erroCarregar")}</SheetDescription>
      <div className="flex flex-wrap justify-center gap-2">
        <Button type="button" className="min-h-11" onClick={aoTentar}>{t("rhForm.ficha.tentarDeNovo")}</Button>
        <SheetClose asChild>
          <Button type="button" variant="outline" className="min-h-11">{t("rhForm.ficha.fecharAviso")}</Button>
        </SheetClose>
      </div>
    </div>
  );
}

export function ConteudoFichaRh(props: ConteudoFichaRhProps) {
  const ficha = usePessoa(props.id);
  // Só é «a carregar» enquanto ainda não há pessoa: depois de gravar a ficha recarrega e o painel fica montado.
  if (ficha.loading && !ficha.pessoa) return <ACarregar />;
  // Sem pessoa e com erro: a leitura falhou (não é «não encontrada»).
  if (!ficha.pessoa && ficha.error && !ficha.notFound) return <ErroDeLeitura aoTentar={() => void ficha.refresh()} aoPronta={props.aoPronta} />;
  if (ficha.notFound || !ficha.pessoa) return <NaoEncontrada aoPronta={props.aoPronta} />;
  return <FichaCompleta {...props} ficha={ficha} pessoa={ficha.pessoa} />;
}

type FichaCompletaProps = ConteudoFichaRhProps & Pick<AbaProps, "ficha" | "pessoa">;

/** O estado dos dois diálogos da ficha: enviar o convite e criar (ou reenviar) o acesso. */
function useDialogosFicha() {
  const [conviteAberto, setConviteAberto] = useState(false);
  const [acessoAberto, setAcessoAberto] = useState(false);
  return { conviteAberto, setConviteAberto, acessoAberto, setAcessoAberto };
}

/**
 * A linha "Cargo · Filial" do cabeçalho. A filial é a da ESTRUTURA DA EMPRESA: a colocação em vigor da pessoa no organograma
 * (`pessoas_colocacao_organograma`, sem data de fim) e NÃO a do centro de trabalho, que continua visível em Detalhes laborais.
 * Enquanto a colocação carrega, ou se a leitura foi recusada, não se sabe a filial: mostra-se só o cargo (nem «Sem filial»).
 */
function useSubtitulo(pessoa: Pessoa, ctx: ContextoFicha): string {
  const { t } = useTranslation();
  const { filiais } = useFiliaisDaArvore();
  const { colocacoes, loading, recusado } = usePessoaColocacaoOrganograma(pessoa.id, pessoa.organization_id);
  const cargo = ctx.cargos.find((c) => c.id === pessoa.cargo_id)?.nome ?? pessoa.cargo ?? t("rhForm.ficha.semCargo");
  if (loading || recusado) return cargo;
  const noDoOrganograma = colocacoes.find((c) => c.valido_ate === null)?.organograma_node_id;
  const filial = filiais.find((f) => f.id === noDoOrganograma)?.name ?? t("rhForm.ficha.semFilial");
  return `${cargo} · ${filial}`;
}

/**
 * Os mosaicos do cabeçalho (ficha 360°), a partir do que a ficha já leu: a antiguidade (`data_antiguidade`, ou a admissão) e o
 * contrato em vigor. A `data_antiguidade` só se vê hoje na aba Contratos: sem `hr.pessoas.vinculos.view` conta-se só da admissão.
 * O contrato em vigor (`ctx.vinculoActivoId` + `ctx.horasContratadasSemanais`, ambos só com `hr.pessoas.vinculos.view`). O saldo
 * de férias e o custo leem-se dentro dos próprios mosaicos (o custo só depois do clique).
 */
function useIndicadoresCabecalho(pessoa: Pessoa, ficha: AbaProps["ficha"], ctx: ContextoFicha): Omit<IndicadoresCabecalhoProps, "pessoa"> {
  const { t } = useTranslation();
  const podeVerVinculos = ctx.hasPermission("hr.pessoas.vinculos.view");
  const desde = dataDaAntiguidade(pessoa, podeVerVinculos);
  const tempo = calcularAntiguidade(desde, dataDeHojeISO());
  const antiguidade = tempo && desde ? { texto: formatarAntiguidade(tempo, t), desde: desde.slice(0, 10) } : null;
  const vinculo = podeVerVinculos && ctx.vinculoActivoId ? ficha.vinculos.find((v) => v.id === ctx.vinculoActivoId) : undefined;
  const contrato = vinculo
    ? { tipo: t(`hr.tipoContrato.${vinculo.tipo_contrato}`), desde: vinculo.data_inicio, horasSemanais: ctx.horasContratadasSemanais ?? null }
    : null;
  return {
    antiguidade, contrato, podeVerFerias: ctx.podeVerAusenciasResumo === true,
    podeVerCusto: ctx.hasPermission("hr.pessoas.retribuicao.view"),
  };
}

/**
 * Gravar num separador recarrega a ficha (`loading` desce de novo): é o sinal para reler o que falta e o estado do convite,
 * senão o cartão ficava a dizer o que já se preencheu. A primeira carga já foi lida pelos próprios hooks.
 */
function useReler(aCarregar: boolean, ...recarregar: Array<() => void>) {
  const primeira = useRef(true);
  const ultimas = useRef(recarregar);
  ultimas.current = recarregar;
  useEffect(() => {
    if (aCarregar) return;
    if (primeira.current) {
      primeira.current = false;
      return;
    }
    ultimas.current.forEach((fn) => fn());
  }, [aCarregar]);
}

/**
 * Concluir a admissão quando só falta o acesso (assinaturas_concluidas, a_aguardar_ativacao). Chama-se DEPOIS de o acesso ser
 * criado com sucesso, ou à mão («Concluir admissão») quando a pessoa já tem conta. Se a RPC falhar, o acesso fica criado e o
 * texto diz que a admissão se conclui mais tarde. Só com `hr.onboarding.approve`, que é o que a RPC exige.
 */
function useConcluirNaFicha(convite: ReturnType<typeof useConviteAdmissaoResumo>, temConta: boolean, podeAprovar: boolean) {
  const { t } = useTranslation();
  const { concluir, aExecutar } = useConcluirAdmissao();
  const [erro, setErro] = useState<string | null>(null);
  /** A conta ficou criada mas o e-mail das credenciais não saiu: não se conclui até se reenviarem. */
  const [emailNaoSaiu, setEmailNaoSaiu] = useState(false);
  // O estado `aExecutar` só muda no render seguinte: a ref impede o segundo clique no mesmo instante.
  const emCurso = useRef(false);
  const resumo = convite.resumo;
  const conviteId = resumo?.conviteId ?? null;
  const estadoDoConvite = resumo?.estado;
  const concluivel = conviteId !== null && resumo !== null && podeConcluirAdmissao(resumo.estado) && podeAprovar;

  // Um erro ou aviso de um convite (ou de um estado) que já passou não se mantém.
  useEffect(() => {
    setErro(null);
    setEmailNaoSaiu(false);
  }, [conviteId, estadoDoConvite]);

  const concluirAgora = async (depoisDoAcesso: boolean) => {
    if (conviteId === null || !concluivel || emCurso.current) return;
    emCurso.current = true;
    setErro(null);
    try {
      const resultado = await concluir(conviteId);
      if (!resultado.ok) {
        const motivo = resultado.erro ?? "";
        setErro(depoisDoAcesso ? t("hr.acesso.passo.concluirFalhouDepoisDoAcesso", { motivo }) : motivo);
        return;
      }
      toast.success(t("hr.acesso.passo.concluida"));
      setEmailNaoSaiu(false);
      focarTituloDaFicha();
      convite.recarregar();
    } finally {
      emCurso.current = false;
    }
  };
  // Só a criação do acesso conclui, e só se o e-mail das credenciais saiu; reenviar a quem já tem conta não conclui nada.
  const aoCriarAcesso = (emailEnviado: boolean) => {
    focarTituloDaFicha();
    if (temConta) return;
    if (!emailEnviado) {
      setEmailNaoSaiu(true);
      return;
    }
    void concluirAgora(true);
  };
  return { aConcluir: aExecutar, erro, emailNaoSaiu, concluirAgora, aoCriarAcesso };
}

/**
 * O botão que abriu o diálogo (ou que se clicou) desaparece quando a conta aparece ou a admissão conclui, e o foco cairia
 * para o body: leva-se para o título da ficha. O atraso deixa o Radix devolver o foco primeiro, para este ganhar.
 */
function focarTituloDaFicha() {
  window.setTimeout(() => document.querySelector<HTMLElement>("[data-titulo-ficha]")?.focus(), 150);
}

function FichaCompleta({ vizinhas, aoIr, aba, aoMudarAba, ficha, pessoa, aoPronta, aoEliminada }: FichaCompletaProps) {
  useAvisarPronta(aoPronta);
  const { t } = useTranslation();
  const ctx = useContextoFicha(ficha, pessoa);
  const convite = useConviteAdmissaoResumo(pessoa.id);
  const fotografiaUrl = usePessoaFotografia(pessoa.fotografia_anexo_id);
  const dialogos = useDialogosFicha();
  const subtitulo = useSubtitulo(pessoa, ctx);
  const indicadores = useIndicadoresCabecalho(pessoa, ficha, ctx);
  const abaAtiva: AbaFicha = ehAbaFicha(aba) ? aba : "visaoGeral";
  const temConta = Boolean(ficha.conta);
  const contaInativa = useContaInativa(pessoa.organization_id, pessoa.id, temConta);
  const [eliminarAberto, setEliminarAberto] = useState(false);
  const p = ctx.pendencias;
  useReler(ficha.loading, p.recarregar, convite.recarregar);
  // Se não se sabe o que falta (sem permissão para o ver, ou a leitura falhou) o botão fica ativo: quem decide é o servidor.
  const pendencias = temConta || p.carregando || p.semAcesso || p.erro ? 0 : p.pendencias.length;
  const aoMudarCargo = () => {
    void ficha.refresh();
    p.recarregar();
  };
  const podeAprovar = ctx.hasPermission("hr.onboarding.approve");
  const conclusao = useConcluirNaFicha(convite, temConta, podeAprovar);
  const aoCriadoAcesso = (resultado: { emailEnviado: boolean }) => {
    void ficha.refresh();
    conclusao.aoCriarAcesso(resultado.emailEnviado);
  };

  // Aspeto novo (lote 2): a ficha inteira rola (herói, faixa, separadores e conteúdo) e a barra dos separadores fica colada
  // ao topo; os cartões dos separadores ganham o aspeto novo por herança (`CONTEUDO_FICHA_RH`).
  return (
    <>
      <AusenciasDaFichaProvider pessoaId={pessoa.id} ativo={ctx.podeVerAusenciasResumo === true}>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="space-y-4 px-5 pb-12 pt-5 sm:px-6">
          <CabecalhoFichaRh
            pessoa={pessoa} subtitulo={subtitulo} fotografiaUrl={fotografiaUrl} temConta={temConta} contaInativa={contaInativa}
            estadoContrato={ctx.estadoContratoDerivado} vizinhas={vizinhas} aoIr={aoIr}
            indicadores={
              indicadores.antiguidade || indicadores.contrato || indicadores.podeVerFerias || indicadores.podeVerCusto
                ? <IndicadoresCabecalho pessoa={pessoa} {...indicadores} />
                : undefined
            }
            acoes={
              <AcoesFicha
                temConta={temConta} pendencias={pendencias} aoCriarAcesso={() => dialogos.setAcessoAberto(true)}
                aoEnviarConvite={() => dialogos.setConviteAberto(true)} podeEnviarConvite={podeEnviarNovoConvite(convite.resumo)}
                aoAbrirAba={aoMudarAba} aoEliminar={aoEliminada ? () => setEliminarAberto(true) : undefined}
              />
            }
          />
          <Tabs value={abaAtiva} onValueChange={aoMudarAba} className="flex flex-col gap-2">
            <ListaAbasFicha contadores={contadoresDaFicha(ficha)} abaAtiva={abaAtiva} />
            <div className={cn("space-y-4 pt-2", CONTEUDO_FICHA_RH)}>
              {/* 14/12: a admissão (faixa de progresso, estado do convite, passo do acesso e pendências) só na Visão geral.
                  A faixa é esta; o cartão «Admissão» da Visão geral já não traz a sua. */}
              {abaAtiva === "visaoGeral" && (<>
              <FaixaProgressoAdmissaoDaFicha resumo={convite.resumo} />
              <PessoaConviteAdmissaoEstado
                pessoaId={pessoa.id} estado={convite} podeEnviar={ctx.hasPermission("hr.pessoas.convite.enviar") && !temConta}
                podeAprovar={podeAprovar}
              />
              <PassoAcessoAdmissao
                resumo={convite.resumo} temConta={temConta} podeCriarAcesso={ctx.hasPermission("hr.pessoas.conta.criar")}
                podeAprovar={podeAprovar} aoEnviarAcesso={() => dialogos.setAcessoAberto(true)}
                aoConcluir={() => void conclusao.concluirAgora(false)} aConcluir={conclusao.aConcluir} erro={conclusao.erro} emailNaoSaiu={conclusao.emailNaoSaiu}
              />
              <PessoaAdmissaoPendencias pessoaId={pessoa.id} estado={p} />
              </>)}
              <ConteudoAba
                ficha={ficha} pessoa={pessoa} ctx={ctx} aoMudarAba={aoMudarAba} aoMudarCargo={aoMudarCargo} resumoConvite={convite.resumo}
              />
            </div>
          </Tabs>
        </div>
      </div>
      </AusenciasDaFichaProvider>
      <Dialogos
        pessoa={pessoa} ctx={ctx} convite={convite} temConta={temConta} {...dialogos}
        aoCriadoAcesso={aoCriadoAcesso}
      />
      {aoEliminada && (
        <EliminarPessoaDialog
          aberto={eliminarAberto} pessoaId={pessoa.id} nome={pessoa.nome_completo} onFechar={() => setEliminarAberto(false)}
          onEliminada={() => {
            setEliminarAberto(false);
            toast.success(t("rhForm.eliminar.sucesso", { nome: pessoa.nome_completo }));
            aoEliminada();
          }}
        />
      )}
    </>
  );
}

/** Cada separador entra com a subida suave do RH (desliga-se com «reduzir movimento»); só este nível anima. */
const PAINEL = cn("mt-0", ENTRADA);

function ConteudoAba(p: AbaProps & { aoMudarAba: (aba: string) => void; aoMudarCargo: () => void; resumoConvite: ResumoConvite | null }) {
  // «Registar a saída», nos Contratos, abre os Processos já nessa parte.
  const [naSaida, setNaSaida] = useState(false);
  const abrirSaida = () => {
    setNaSaida(true);
    p.aoMudarAba("processos");
  };
  return (
    <>
      <TabsContent value="visaoGeral" className={PAINEL}><AbaVisaoGeral {...p} aoAbrirAba={p.aoMudarAba} resumoConvite={p.resumoConvite} /></TabsContent>
      <TabsContent value="laborais" className={PAINEL}><AbaLaborais {...p} aoMudarCargo={p.aoMudarCargo} aoAbrirContratos={() => p.aoMudarAba("contratos")} /></TabsContent>
      <TabsContent value="pessoais" className={PAINEL}><AbaPessoais {...p} /></TabsContent>
      <TabsContent value="contratos" className={PAINEL}><AbaContratos {...p} aoAbrirSaida={abrirSaida} /></TabsContent>
      <TabsContent value="planeamento" className={PAINEL}><AbaPlaneamento {...p} /></TabsContent>
      <TabsContent value="ausencias" className={PAINEL}><AbaAusencias {...p} /></TabsContent>
      <TabsContent value="documentos" className={PAINEL}><AbaDocumentos {...p} /></TabsContent>
      <TabsContent value="custo" className={PAINEL}><AbaCusto {...p} /></TabsContent>
      <TabsContent value="carreira" className={PAINEL}><AbaCarreira {...p} /></TabsContent>
      <TabsContent value="processos" className={PAINEL}><Suspense fallback={<OlyviaLoader />}><AbaProcessos {...p} naSaida={naSaida} /></Suspense></TabsContent>
    </>
  );
}

interface DialogosProps {
  pessoa: Pessoa;
  ctx: ContextoFicha;
  convite: ReturnType<typeof useConviteAdmissaoResumo>;
  temConta: boolean;
  conviteAberto: boolean;
  setConviteAberto: (aberto: boolean) => void;
  acessoAberto: boolean;
  setAcessoAberto: (aberto: boolean) => void;
  aoCriadoAcesso: (resultado: { emailEnviado: boolean }) => void;
}

function Dialogos(p: DialogosProps) {
  const { pessoa, convite } = p;
  return (
    <>
      <EnviarConviteDialog
        open={p.conviteAberto} onOpenChange={p.setConviteAberto} pessoaId={pessoa.id}
        // O e-mail pessoal da ficha é só a sugestão: o RH pode escolher outro, e fica registado no evento.
        emailSugerido={pessoa.email_pessoal}
        // Só o estado do convite se relê: recarregar a ficha inteira fechava o diálogo com o link por copiar.
        onEnviado={convite.recarregar}
      />
      <CriarAcessoDialog
        open={p.acessoAberto} onOpenChange={p.setAcessoAberto} pessoaId={pessoa.id} modo={p.temConta ? "reenviar" : "criar"}
        pendencias={p.ctx.pendencias.pendencias} onCriado={p.aoCriadoAcesso}
        emailTrabalho={pessoa.email_trabalho} emailPessoal={pessoa.email_pessoal}
      />
    </>
  );
}
