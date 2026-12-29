/**
 * O separador Documentos da ficha: os documentos da pessoa e, quando ha
 * permissao, a emissao de novos a partir de um modelo.
 *
 * "CADA PESSOA VE E ASSINA OS SEUS DOCUMENTOS" -- NA BASE, NAO AQUI
 * -------------------------------------------------------------------
 * Este ecra nao decide quem ve o que: `souAPessoa` e `permissoes` chegam de
 * fora e refletem o que a RLS de `pessoas_documentos` ja decidiu (ver a
 * migration 20261123030000). O ecra so escolhe quais BOTOES mostrar -- se a
 * base recusasse a linha, ela nem chegava a `documentos`. O separador esconde
 * o bloco quando `recusado`, nunca mostra "sem documentos" no lugar de "sem
 * permissao" (a mesma distincao de `SemAcessoCard`).
 *
 * O CONTEUDO NUNCA FICA EM ESTADO DA LISTA
 * -----------------------------------------
 * `corpo_html` so existe no dialogo que o pediu, chamado a abrir e limpo ao
 * fechar -- o mesmo padrao do NISS em `PessoaNissField`. E sanitizado com
 * DOMPurify antes de ir para o DOM: vem de um modelo que outra pessoa da
 * mesma organizacao escreveu, nao e sitio para confiar cegamente num HTML.
 *
 * ASSINAR NAO E EDITAR
 * ---------------------
 * O botao de assinar so aparece a quem e a propria pessoa do documento e so
 * quando o estado e `a_aguardar_assinatura`. Depois de assinado o documento
 * fica imutavel na base (trigger + `WITH CHECK`) -- este ecra nao tenta
 * oferecer nenhuma edicao a um documento assinado.
 *
 * ANEXAR O FICHEIRO ASSINADO -- ANTES DE ASSINAR, NUNCA DEPOIS
 * ----------------------------------------------------------------
 * O botao "Anexar ficheiro" so aparece com `permissoes.edit` E
 * `estado === 'a_aguardar_assinatura'` -- a MESMA ordem que
 * `rpc_hr_documento_anexar_ficheiro` (20261130065000) impoe na base: so se
 * anexa antes de assinar, nunca depois. Uma vez assinado, o ficheiro fica
 * imutavel com o resto da linha -- corrigi-lo e anular e emitir outro, nao
 * reabrir este dialogo.
 *
 * UM SO BOTAO -- "INSERIR DOCUMENTO" -- COM DOIS MODOS POR DENTRO
 * ---------------------------------------------------------------------
 * Ate 20261202060000 havia dois botoes ("Emitir documento" e "Anexar
 * contrato ja assinado"), cada um com o seu dialogo. Passaram a um so botao,
 * "Inserir documento", que abre `InserirDocumentoDialog` -- essa e que
 * decide, por dentro, entre "a partir de um modelo" (emitir, com
 * pre-visualizacao das variaveis por dados de amostra) e "anexar ficheiro"
 * (criar sem modelo, `rpc_hr_documento_upload_assinado_criar`, e so entao
 * `rpc_hr_documento_registar_assinatura_externa` -- que exige o ficheiro JA
 * anexado, por isso o botao de confirmar externa so aparece depois disso).
 * `assinatura_origem` (`interna`/`externa`) distingue os dois so depois de
 * assinado -- mostrado como badge extra na coluna de estado. A mesma
 * permissao de emitir (`permissoes.emitir`) abre os dois modos: sao a mesma
 * classe de accao, "criar um documento novo para esta pessoa".
 *
 * O separador Contratos (`PessoaContratoTab`) continua com o seu proprio
 * botao "Anexar contrato ja assinado", via `AnexarContratoAssinadoDialog` --
 * um ponto de entrada DIFERENTE deste, intocado por esta mudanca.
 * `InserirDocumentoDialog` copia essa logica de criar-sem-modelo para dentro
 * de si (nao importa `AnexarContratoAssinadoDialog`), para os dois pontos de
 * entrada poderem evoluir em separado. O passo de anexar sozinho (para
 * qualquer documento a_aguardar_assinatura, nao so os criados por este
 * caminho) continua em `AnexarFicheiroDialog`, reaproveitado pela accao
 * "Anexar ficheiro" da tabela abaixo E pelos dois dialogos de criacao.
 *
 * A coluna "Ficheiro" mostra sempre que ha um RESUMO (hash) guardado quando
 * `ficheiro_caminho` nao e nulo -- e o que torna verificavel a promessa de
 * `rpc_hr_documento_anexar_ficheiro` de nunca sobrescrever em silencio: o
 * hash muda se, e so se, os bytes por tras do caminho mudaram.
 *
 * ANULAR, OCULTAR E REPOR (20270111800000, 20270111810000)
 * ------------------------------------------------------------
 * A coluna Accoes tem um menu «Mais acoes» com «Anular documento» (so rascunho e a aguardar assinatura, com
 * hr.pessoas.documentos.anular) e «Ocultar documento» (so assinado, entregue e anulado, com hr.pessoas.documentos.ocultar).
 * Ambos pedem um motivo (`DocumentoMotivoDialog`). Um anulado fica esbatido com o motivo; os ocultados saem da lista e vivem
 * em «Documentos ocultados (n)» (hr.pessoas.documentos.repor), onde se repoem sem nunca mostrar o texto. A base decide: o
 * ecra so escolhe quais botoes mostrar. Um documento por assinar sem ficheiro nem modelo (sem texto real) leva o aviso
 * «Sem ficheiro»: a base recusa assina-lo (HRA62).
 *
 * A LEITURA NUNCA GUARDA O URL EM ESTADO
 * -----------------------------------------
 * "Abrir ficheiro" pede um URL assinado de curta duracao a
 * `hr-documento-ficheiro-url` a cada clique -- nunca se guarda o URL da vez
 * anterior, o mesmo cuidado do NISS e do conteudo HTML: um URL assinado e
 * tao sensivel como o proprio ficheiro enquanto for valido.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { ESTILO_DOCUMENTO } from "@/lib/hr/estiloDocumento";
import DOMPurify from "dompurify";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { OlyviaLoader } from "@/components/ui/olyvia-loader";
import { SemAcessoCard } from "@/components/rh-exemplo/SemAcessoCard";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  AlertTriangle,
  EyeOff,
  ExternalLink,
  FileCheck,
  FilePlus2,
  FileSignature,
  FileText,
  Loader2,
  MoreHorizontal,
  Paperclip,
  PenLine,
} from "lucide-react";
import { useTranslation } from "@/hooks/useTranslation";
import { useIsMobile } from "@/hooks/use-mobile";
import { toast } from "@/lib/toast";
import { usePessoaDocumentos } from "@/components/rh-exemplo/hooks/usePessoaDocumentos";
import { InserirDocumentoDialog } from "@/components/rh-exemplo/InserirDocumentoDialog";
import type { OpcaoVinculoDocumento } from "@/components/rh-exemplo/AnexarContratoAssinadoDialog";
import { AnexarFicheiroDialog } from "@/components/rh-exemplo/AnexarFicheiroDialog";
import { DocumentoMotivoDialog } from "@/components/rh-exemplo/DocumentoMotivoDialog";
import { DocumentosOcultadosDialog } from "@/components/rh-exemplo/DocumentosOcultadosDialog";
import type { EstadoDocumentoRH, PessoaDocumento } from "@/components/rh-exemplo/tipos";

export type { OpcaoVinculoDocumento };

export interface PermissoesDocumentosFicha {
  view: boolean;
  viewOwn: boolean;
  edit: boolean;
  emitir: boolean;
  anular: boolean;
  conteudoView: boolean;
  modelosView: boolean;
  /** hr.pessoas.documentos.ocultar. Opcional: quem nao a passa (ex.: «Os meus documentos») nao ve o menu de ocultar. */
  ocultar?: boolean;
  /** hr.pessoas.documentos.repor. Opcional: sem ela nao ha «Documentos ocultados». */
  repor?: boolean;
}

interface PessoaDocumentosTabProps {
  pessoaId: string;
  /**
   * So para o caminho de "Anexar contrato ja assinado" (o documento novo
   * ainda nao esta em `dados.documentos` no momento em que se constroi
   * localmente -- ver `AnexarContratoAssinadoDialog`). Nao usado para ler
   * nada nesta lista, que ja filtra por `pessoaId`.
   */
  organizationId: string;
  souAPessoa: boolean;
  permissoes: PermissoesDocumentosFicha;
  /** Vinculos desta pessoa, para o selector opcional do dialogo de upload. */
  vinculosOpcoes?: OpcaoVinculoDocumento[];
}

const VARIANTE_ESTADO: Record<EstadoDocumentoRH, "secondary" | "outline" | "default"> = {
  rascunho: "outline",
  a_aguardar_assinatura: "secondary",
  assinado: "default",
  entregue: "default",
  anulado: "outline",
};

/** So se anula antes de assinar; depois de assinado o documento e imutavel (a base recusa com HRA38). */
const ESTADOS_ANULAVEIS: readonly EstadoDocumentoRH[] = ["rascunho", "a_aguardar_assinatura"];
/** So se oculta o que ja e final: assinado, entregue ou anulado. */
const ESTADOS_OCULTAVEIS: readonly EstadoDocumentoRH[] = ["assinado", "entregue", "anulado"];

const ID_TITULO_DOCUMENTOS = "documentos-ficha-titulo";
const ID_BOTAO_OCULTADOS = "documentos-ficha-ocultados";
const idMaisAccoes = (documentoId: string) => `documentos-mais-accoes-${documentoId}`;

type AccaoComMotivo = { tipo: "anular" | "ocultar"; documento: PessoaDocumento };

function formatarData(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString();
}

export function PessoaDocumentosTab({
  pessoaId,
  organizationId,
  souAPessoa,
  permissoes,
  vinculosOpcoes = [],
}: PessoaDocumentosTabProps) {
  const { t } = useTranslation();
  // Telemovel (< 768 px): cartoes em vez da tabela de 7 colunas e o dialogo de conteudo em ecra inteiro. So aspeto.
  const movel = useIsMobile();
  const podeVer = permissoes.view || (souAPessoa && permissoes.viewOwn);
  const podeEmitir = permissoes.emitir && permissoes.modelosView;
  // O caminho de upload usa a MESMA permissao de emitir -- "criar um
  // documento novo para esta pessoa" -- e nunca depende de haver modelos
  // (nao passa por nenhum).
  const podeCriarPorUpload = permissoes.emitir;
  const dados = usePessoaDocumentos(pessoaId, podeEmitir);

  // "Inserir documento": ponto de entrada UNICO, com os dois modos (a partir
  // de um modelo, ou anexar ficheiro) dentro de `InserirDocumentoDialog`.
  const [aInserir, setAInserir] = useState(false);
  const [documentoAVer, setDocumentoAVer] = useState<PessoaDocumento | null>(null);
  const [conteudo, setConteudo] = useState<string | null>(null);
  const [aCarregarConteudo, setACarregarConteudo] = useState(false);
  const [documentoAAssinar, setDocumentoAAssinar] = useState<PessoaDocumento | null>(null);
  const [documentoAAnexar, setDocumentoAAnexar] = useState<PessoaDocumento | null>(null);
  const [documentoAAbrirId, setDocumentoAAbrirId] = useState<string | null>(null);
  const [documentoAConfirmarExterna, setDocumentoAConfirmarExterna] =
    useState<PessoaDocumento | null>(null);
  const [accaoComMotivo, setAccaoComMotivo] = useState<AccaoComMotivo | null>(null);
  // A ultima accao pedida fica ate ao proximo pedido: o dialogo continua a mostrar o seu texto durante a animacao de saida.
  const [accaoMostrada, setAccaoMostrada] = useState<AccaoComMotivo | null>(null);
  // O loader e so da primeira leitura; nas releituras (depois de anular ou ocultar) a tabela fica visivel.
  const [jaLeu, setJaLeu] = useState(false);
  const [aVerOcultados, setAVerOcultados] = useState(false);
  const [totalOcultados, setTotalOcultados] = useState<number | null>(null);
  // O menu que abriu o dialogo do motivo: o foco volta-lhe ao fechar (a accao ja e null nessa altura).
  const ultimoMenuId = useRef<string | null>(null);

  const podeRepor = podeVer && permissoes.repor === true;
  const { listarOcultados } = dados;
  const actualizarTotalOcultados = useCallback(async () => {
    if (!podeRepor) return;
    const resposta = await listarOcultados();
    // Se a base recusar, o botao fica sem numero; a lista explica porque ao abrir.
    setTotalOcultados(resposta.erro ? null : resposta.documentos.length);
  }, [podeRepor, listarOcultados]);
  useEffect(() => {
    void actualizarTotalOcultados();
  }, [actualizarTotalOcultados]);

  if (!podeVer || dados.recusado) {
    return <SemAcessoCard />;
  }

  // O carregamento nao desmonta os dialogos (anular, ocultar, ocultados): depois de uma accao a lista recarrega-se e eles
  // ainda tem de fechar com o foco no sitio certo.
  if (!dados.loading && !jaLeu) setJaLeu(true);
  const aCarregarLista = dados.loading && !jaLeu && dados.documentos.length === 0;

  const abrirConteudo = async (documento: PessoaDocumento) => {
    setDocumentoAVer(documento);
    setConteudo(null);
    setACarregarConteudo(true);
    try {
      const html = await dados.verConteudo(documento.id);
      setConteudo(html);
    } catch {
      toast.error(t("hr.documentos.erroVerConteudo"));
      setDocumentoAVer(null);
    } finally {
      setACarregarConteudo(false);
    }
  };

  const fecharConteudo = () => {
    setDocumentoAVer(null);
    // NUNCA fica em estado alem do dialogo que o mostrou -- o mesmo cuidado
    // do NISS revelado.
    setConteudo(null);
  };

  const confirmarAssinatura = async () => {
    if (!documentoAAssinar) return;
    const erro = await dados.assinar(documentoAAssinar.id);
    if (erro) {
      toast.error(erro);
      return;
    }
    toast.success(t("hr.documentos.assinadoComSucesso"));
    setDocumentoAAssinar(null);
  };

  const confirmarAssinaturaExterna = async () => {
    if (!documentoAConfirmarExterna) return;
    const erro = await dados.registarAssinaturaExterna(documentoAConfirmarExterna.id);
    if (erro) {
      toast.error(erro);
      return;
    }
    toast.success(t("hr.documentos.assinaturaExternaComSucesso"));
    setDocumentoAConfirmarExterna(null);
  };

  const abrirFicheiro = async (documento: PessoaDocumento) => {
    setDocumentoAAbrirId(documento.id);
    // window.open TEM de acontecer AQUI, sincronamente dentro do gesto de
    // clique -- se esperar pelo await abaixo (padrao anterior), perde-se o
    // gesto do utilizador e os bloqueadores de popup (Safari e Firefox de
    // forma fiavel, Chrome com frequencia) bloqueiam a janela; window.open
    // devolve null SEM lancar, por isso o catch nunca corria -- o spinner
    // parava e mais nada, sem mensagem nenhuma. A janela abre em branco
    // AGORA e so recebe o URL (TTL de 60s) quando obterUrlFicheiro resolver;
    // fecha-se se a chamada falhar. Sem "noopener"/"noreferrer" no proprio
    // window.open -- com qualquer um dos dois, window.open devolve sempre
    // null (mesmo com sucesso), e este padrao depende de guardar a
    // referencia; a ligacao ao opener corta-se a seguir, explicitamente.
    const janela = window.open("about:blank", "_blank");
    if (!janela) {
      toast.error(t("hr.documentos.bloqueadorPopup"));
      setDocumentoAAbrirId(null);
      return;
    }
    janela.opener = null;
    try {
      const { url } = await dados.obterUrlFicheiro(documento.id);
      janela.location.href = url;
    } catch {
      janela.close();
      toast.error(t("hr.documentos.erroAbrirFicheiro"));
    } finally {
      setDocumentoAAbrirId(null);
    }
  };

  const confirmarAccaoComMotivo = async (motivo: string): Promise<string | null> => {
    if (!accaoComMotivo) return null;
    const { tipo, documento } = accaoComMotivo;
    const erro = await (tipo === "anular" ? dados.anular : dados.ocultar)(documento.id, motivo);
    if (erro) return erro;
    toast.success(t(tipo === "anular" ? "hr.documentos.anular.sucesso" : "hr.documentos.ocultar.sucesso"));
    if (tipo === "ocultar") void actualizarTotalOcultados();
    return null;
  };

  const abrirMotivo = (tipo: AccaoComMotivo["tipo"], documento: PessoaDocumento) => {
    ultimoMenuId.current = documento.id;
    setAccaoComMotivo({ tipo, documento });
    setAccaoMostrada({ tipo, documento });
  };

  // O foco volta ao menu da linha; se a linha ja nao existe (ocultado), ao botao dos ocultados, e por fim ao titulo.
  const devolverFocoAoMenu = () =>
    (ultimoMenuId.current && document.getElementById(idMaisAccoes(ultimoMenuId.current))) ||
    document.getElementById(ID_BOTAO_OCULTADOS) ||
    document.getElementById(ID_TITULO_DOCUMENTOS);

  // O que cada documento deixa fazer. Uma so fonte para a tabela (computador) e para os cartoes (telemovel).
  const regrasDe = (documento: PessoaDocumento) => {
    const podeVerConteudoDeste =
      permissoes.conteudoView || (souAPessoa && documento.pessoa_id === pessoaId);
    const podeAssinarEste =
      souAPessoa && documento.estado === "a_aguardar_assinatura";
    // Mesma ordem que a base impoe (rpc_hr_documento_anexar_ficheiro,
    // 20261130065000): so se anexa antes de assinar, nunca depois.
    const podeAnexarEste =
      permissoes.edit && documento.estado === "a_aguardar_assinatura";
    // Confirmar assinatura externa: a MESMA permissao que
    // cria o documento por upload, e so depois de o
    // ficheiro JA estar anexado -- a mesma ordem que
    // rpc_hr_documento_registar_assinatura_externa impoe.
    const podeConfirmarExternaEste =
      podeCriarPorUpload &&
      documento.estado === "a_aguardar_assinatura" &&
      documento.ficheiro_caminho !== null;
    const aAbrirEste = documentoAAbrirId === documento.id;
    // Alargado ao dominio de rh-exemplo (que conhece «entregue»; o tipo do hook, partilhado, ainda nao).
    const estado: EstadoDocumentoRH = documento.estado;
    const anulado = estado === "anulado";
    const podeAnularEste = permissoes.anular && ESTADOS_ANULAVEIS.includes(estado);
    const podeOcultarEste = permissoes.ocultar === true && ESTADOS_OCULTAVEIS.includes(estado);
    // Por assinar, sem ficheiro e sem modelo: nao tem texto real (o texto fixo do upload nao conta), e a base
    // recusa assina-lo (HRA62). Sem corpo_html na lista, "sem modelo" e o que se sabe daqui.
    const semConteudo =
      ESTADOS_ANULAVEIS.includes(estado) && !documento.ficheiro_caminho && !documento.modelo_id;
    const esbatido = anulado ? "opacity-60" : undefined;
    const temAccoes =
      podeVerConteudoDeste || podeAnexarEste || podeConfirmarExternaEste || podeAssinarEste || podeAnularEste || podeOcultarEste;
    return {
      podeVerConteudoDeste, podeAssinarEste, podeAnexarEste, podeConfirmarExternaEste, aAbrirEste,
      estado, anulado, podeAnularEste, podeOcultarEste, semConteudo, esbatido, temAccoes,
    };
  };
  type RegrasDocumento = ReturnType<typeof regrasDe>;

  const notasDoTitulo = (documento: PessoaDocumento, { anulado, semConteudo }: RegrasDocumento) => (
    <>
      {anulado && (
        <p className="mt-0.5 text-xs font-normal text-muted-foreground">
          {t("hr.documentos.anuladoEm", {
            data: formatarData(documento.anulado_em),
            motivo: documento.anulado_motivo ?? "—",
          })}
        </p>
      )}
      {semConteudo && (
        <p className="mt-0.5 flex items-start gap-1.5 text-xs font-normal text-amber-700 dark:text-amber-400">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{t("hr.documentos.semFicheiroAviso")}</span>
        </p>
      )}
    </>
  );

  const estadoDe = (documento: PessoaDocumento, { estado }: RegrasDocumento) => (
    <div className="flex flex-wrap items-center gap-1.5">
      <Badge
        variant={VARIANTE_ESTADO[estado]}
        className="font-normal"
      >
        {t(`hr.estadoDocumentoRH.${estado}`)}
      </Badge>
      {/* So faz sentido distinguir a origem depois de
          assinado -- antes disso nao ha assinatura
          nenhuma para atribuir a um caminho ou ao
          outro. */}
      {documento.estado === "assinado" && documento.assinatura_origem && (
        <Badge variant="outline" className="font-normal text-muted-foreground">
          {t(
            documento.assinatura_origem === "interna"
              ? "hr.documentos.origemInterna"
              : "hr.documentos.origemExterna",
          )}
        </Badge>
      )}
    </div>
  );

  const ficheiroDe = (documento: PessoaDocumento) =>
    documento.ficheiro_caminho ? (
      <span
        className="inline-flex items-center gap-1.5 text-xs text-muted-foreground"
        title={
          documento.ficheiro_hash_sha256
            ? t("hr.documentos.resumoGuardado")
            : undefined
        }
      >
        <FileCheck className="h-3.5 w-3.5 text-emerald-600" />
        {documento.ficheiro_hash_sha256
          ? t("hr.documentos.resumoGuardado")
          : t("hr.documentos.ficheiroAnexado")}
      </span>
    ) : (
      <span className="text-xs text-muted-foreground">
        {t("hr.documentos.semFicheiro")}
      </span>
    );

  // Os botoes de cada documento: os mesmos na tabela e no cartao; no telemovel so ganham altura de toque (44 px).
  const accoesDe = (documento: PessoaDocumento, regras: RegrasDocumento, movel: boolean) => {
    const toque = movel ? "min-h-11" : undefined;
    return (
      <>
        {regras.podeVerConteudoDeste && (
          <Button
            variant="ghost"
            size="sm"
            className={toque}
            onClick={() => abrirConteudo(documento)}
          >
            {t("hr.documentos.verConteudo")}
          </Button>
        )}
        {regras.podeVerConteudoDeste && documento.ficheiro_caminho && (
          <Button
            variant="ghost"
            size="sm"
            className={toque}
            disabled={regras.aAbrirEste}
            onClick={() => abrirFicheiro(documento)}
          >
            {regras.aAbrirEste ? (
              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
            ) : (
              <ExternalLink className="mr-1.5 h-3.5 w-3.5" />
            )}
            {t("hr.documentos.abrirFicheiro")}
          </Button>
        )}
        {regras.podeAnexarEste && (
          <Button
            variant="outline"
            size="sm"
            className={toque}
            onClick={() => setDocumentoAAnexar(documento)}
          >
            <Paperclip className="mr-1.5 h-3.5 w-3.5" />
            {t("hr.documentos.anexarFicheiro")}
          </Button>
        )}
        {regras.podeConfirmarExternaEste && (
          <Button
            variant="secondary"
            size="sm"
            className={toque}
            onClick={() => setDocumentoAConfirmarExterna(documento)}
          >
            <FileSignature className="mr-1.5 h-3.5 w-3.5" />
            {t("hr.documentos.confirmarAssinaturaExterna")}
          </Button>
        )}
        {regras.podeAssinarEste && (
          <Button
            variant="secondary"
            size="sm"
            className={toque}
            onClick={() => setDocumentoAAssinar(documento)}
          >
            <PenLine className="mr-1.5 h-3.5 w-3.5" />
            {t("hr.documentos.assinar")}
          </Button>
        )}
        {(regras.podeAnularEste || regras.podeOcultarEste) && (
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <Button
                id={idMaisAccoes(documento.id)}
                variant="ghost"
                size="icon"
                className={movel ? "ml-auto h-11 w-11" : "h-11 w-11"}
                aria-label={t("hr.documentos.maisAccoesDe", { titulo: documento.titulo })}
              >
                <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {regras.podeAnularEste && (
                <DropdownMenuItem
                  className="min-h-11"
                  onSelect={() => abrirMotivo("anular", documento)}
                >
                  {t("hr.documentos.anularDocumento")}
                </DropdownMenuItem>
              )}
              {regras.podeOcultarEste && (
                <DropdownMenuItem
                  className="min-h-11"
                  onSelect={() => abrirMotivo("ocultar", documento)}
                >
                  {t("hr.documentos.ocultarDocumento")}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </>
    );
  };

  return (
    <div className="space-y-4">
      {aCarregarLista ? (
        <OlyviaLoader />
      ) : (
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-3">
          <CardTitle id={ID_TITULO_DOCUMENTOS} tabIndex={-1} className="flex items-center gap-2 text-base">
            <FileText className="h-4 w-4 text-muted-foreground" />
            {t("hr.documentos.titulo")}
          </CardTitle>
          <div className="flex flex-wrap gap-2">
            {podeRepor && (
              <Button id={ID_BOTAO_OCULTADOS} size="sm" variant="outline" onClick={() => setAVerOcultados(true)}>
                <EyeOff className="mr-2 h-4 w-4" />
                {t("hr.documentos.ocultados", { n: totalOcultados === null ? "…" : String(totalOcultados) })}
              </Button>
            )}
            {(podeEmitir || podeCriarPorUpload) && (
              <Button size="sm" onClick={() => setAInserir(true)}>
                <FilePlus2 className="mr-2 h-4 w-4" />
                {t("hr.documentos.inserirDocumento")}
              </Button>
            )}
          </div>
        </CardHeader>
        <CardContent>
          {dados.documentos.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              {t("hr.documentos.semDocumentos")}
            </p>
          ) : movel ? (
            // Telemovel: um cartao por documento, com os MESMOS botoes e handlers da tabela (so muda a disposicao).
            <ul className="space-y-3" aria-labelledby={ID_TITULO_DOCUMENTOS}>
              {dados.documentos.map((documento) => {
                const regras = regrasDe(documento);
                return (
                  <li key={documento.id} className="space-y-3 rounded-2xl border bg-card p-4" data-testid={`documento-cartao-${documento.id}`}>
                    <div className={`space-y-2 ${regras.esbatido ?? ""}`.trim()}>
                      <div className="font-medium">
                        <p className="break-words">{documento.titulo}</p>
                        {notasDoTitulo(documento, regras)}
                      </div>
                      {estadoDe(documento, regras)}
                      <dl className="grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                        <div className="min-w-0">
                          <dt className="text-muted-foreground">{t("hr.documentos.coluna.tipo")}</dt>
                          <dd className="text-sm">{t(`hr.tipoDocumentoRH.${documento.tipo}`)}</dd>
                        </div>
                        <div className="min-w-0">
                          <dt className="text-muted-foreground">{t("hr.documentos.coluna.emitidoEm")}</dt>
                          <dd className="text-sm tabular-nums">{formatarData(documento.emitido_em)}</dd>
                        </div>
                        <div className="min-w-0">
                          <dt className="text-muted-foreground">{t("hr.documentos.coluna.ficheiro")}</dt>
                          <dd>{ficheiroDe(documento)}</dd>
                        </div>
                        <div className="min-w-0">
                          <dt className="text-muted-foreground">{t("hr.documentos.coluna.assinadoEm")}</dt>
                          <dd className="text-sm tabular-nums">{formatarData(documento.assinado_em)}</dd>
                        </div>
                      </dl>
                    </div>
                    {regras.temAccoes && (
                      <div className="flex flex-wrap items-center gap-2 border-t pt-3">
                        {accoesDe(documento, regras, true)}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("hr.documentos.coluna.titulo")}</TableHead>
                    <TableHead>{t("hr.documentos.coluna.tipo")}</TableHead>
                    <TableHead>{t("hr.documentos.coluna.estado")}</TableHead>
                    <TableHead>{t("hr.documentos.coluna.ficheiro")}</TableHead>
                    <TableHead>{t("hr.documentos.coluna.emitidoEm")}</TableHead>
                    <TableHead>{t("hr.documentos.coluna.assinadoEm")}</TableHead>
                    <TableHead className="text-right">
                      {t("hr.documentos.coluna.accoes")}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {dados.documentos.map((documento) => {
                    const regras = regrasDe(documento);
                    const { esbatido } = regras;
                    return (
                      <TableRow key={documento.id}>
                        <TableCell className={`font-medium ${esbatido ?? ""}`.trim()}>
                          {documento.titulo}
                          {notasDoTitulo(documento, regras)}
                        </TableCell>
                        <TableCell className={esbatido}>{t(`hr.tipoDocumentoRH.${documento.tipo}`)}</TableCell>
                        <TableCell className={esbatido}>{estadoDe(documento, regras)}</TableCell>
                        <TableCell className={esbatido}>{ficheiroDe(documento)}</TableCell>
                        <TableCell className={esbatido}>{formatarData(documento.emitido_em)}</TableCell>
                        <TableCell className={esbatido}>{formatarData(documento.assinado_em)}</TableCell>
                        <TableCell className="text-right">
                          <div className="flex flex-wrap justify-end gap-2">
                            {accoesDe(documento, regras, false)}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
      )}

      <DocumentoMotivoDialog
        aberto={accaoComMotivo !== null}
        titulo={t(accaoMostrada?.tipo === "ocultar" ? "hr.documentos.ocultar.titulo" : "hr.documentos.anular.titulo")}
        descricao={t(
          accaoMostrada?.tipo === "ocultar" ? "hr.documentos.ocultar.descricao" : "hr.documentos.anular.descricao",
          { titulo: accaoMostrada?.documento.titulo ?? "" },
        )}
        rotuloConfirmar={t(
          accaoMostrada?.tipo === "ocultar" ? "hr.documentos.ocultar.confirmar" : "hr.documentos.anular.confirmar",
        )}
        apoioColaborador={accaoMostrada?.tipo === "anular"}
        onConfirmar={confirmarAccaoComMotivo}
        onFechar={() => setAccaoComMotivo(null)}
        devolverFoco={devolverFocoAoMenu}
      />

      {podeRepor && (
        <DocumentosOcultadosDialog
          aberto={aVerOcultados}
          onFechar={() => setAVerOcultados(false)}
          listarOcultados={dados.listarOcultados}
          repor={dados.repor}
          onAlterado={() => void actualizarTotalOcultados()}
        />
      )}

      <InserirDocumentoDialog
        open={aInserir}
        onOpenChange={setAInserir}
        pessoaId={pessoaId}
        organizationId={organizationId}
        vinculosOpcoes={vinculosOpcoes}
        modelos={dados.modelos}
        podeEmitir={podeEmitir}
        podeCriarPorUpload={podeCriarPorUpload}
        emitir={dados.emitir}
        criarPorUpload={dados.criarPorUpload}
        anexarFicheiro={dados.anexarFicheiro}
        saving={dados.saving}
      />

      <Dialog open={documentoAVer !== null} onOpenChange={(aberto) => !aberto && fecharConteudo()}>
        <DialogContent
          className={
            movel
              ? "h-[100dvh] max-h-[100dvh] w-full max-w-full content-start overflow-y-auto rounded-none border-0 pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:rounded-none"
              : "max-h-[80vh] max-w-2xl overflow-y-auto"
          }
        >
          <DialogHeader>
            <DialogTitle>{documentoAVer?.titulo}</DialogTitle>
          </DialogHeader>
          {aCarregarConteudo ? (
            <OlyviaLoader />
          ) : (
            <div
              className={ESTILO_DOCUMENTO}
              // O corpo vem do modelo de outra pessoa da mesma organizacao --
              // sanitizado antes de ir para o DOM, nunca confiado em bruto.
              dangerouslySetInnerHTML={{
                __html: DOMPurify.sanitize(conteudo ?? ""),
              }}
            />
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={documentoAAssinar !== null}
        onOpenChange={(aberto) => !aberto && setDocumentoAAssinar(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("hr.documentos.confirmarAssinaturaTitulo")}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            {t("hr.documentos.confirmarAssinaturaDescricao", {
              titulo: documentoAAssinar?.titulo ?? "",
            })}
          </p>
          <DialogFooter>
            <Button variant="outline" className="min-h-11 sm:min-h-0" onClick={() => setDocumentoAAssinar(null)}>
              {t("common.cancel")}
            </Button>
            <Button className="min-h-11 sm:min-h-0" disabled={dados.saving} onClick={confirmarAssinatura}>
              {dados.saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t("hr.documentos.confirmarAssinatura")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Anexar ficheiro a um documento ja existente (qualquer origem),
          a_aguardar_assinatura -- reaproveitado tambem pelo segundo passo do
          fluxo abaixo. */}
      <AnexarFicheiroDialog
        documento={documentoAAnexar}
        onOpenChange={(aberto) => !aberto && setDocumentoAAnexar(null)}
        anexarFicheiro={dados.anexarFicheiro}
        saving={dados.saving}
      />

      {/* Confirmar assinatura externa: fecha o ciclo, so depois de o
          ficheiro JA estar anexado -- a mesma ordem que a base impoe. */}
      <Dialog
        open={documentoAConfirmarExterna !== null}
        onOpenChange={(aberto) => !aberto && setDocumentoAConfirmarExterna(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("hr.documentos.confirmarAssinaturaExternaTitulo")}</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            {t("hr.documentos.confirmarAssinaturaExternaDescricao", {
              titulo: documentoAConfirmarExterna?.titulo ?? "",
            })}
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDocumentoAConfirmarExterna(null)}>
              {t("common.cancel")}
            </Button>
            <Button disabled={dados.saving} onClick={confirmarAssinaturaExterna}>
              {dados.saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {t("hr.documentos.confirmarAssinaturaExterna")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
