/**
 * «Enviar contrato» (lado do RH), em dois passos: as condições (cargo, datas, horas e salário) e o contrato já preenchido, para ler
 * antes de enviar. O modelo sai do tipo de contrato. Com alguma coisa em falta diz o quê e não deixa enviar (a base também recusa).
 * Sem os dados legais da empresa, pede-os primeiro (uma vez por empresa). Empresas sem modelos por tipo ficam com a escolha simples
 * do modelo. Depois do envio o dialogo fica aberto a dizer se a pessoa NAO tem telemovel valido (nao recebe o codigo SMS) e se o
 * e-mail de aviso nao saiu.
 *
 * Abre quando `aberto`; fecha com `aoFechar`. `aoEnviado` corre uma vez, quando o contrato ficou enviado, para o ecra recarregar.
 * Acessibilidade: titulo e descricao do dialogo, rotulos nos campos, alvos de 44 px, erros e avisos em `role="alert"`/`status`.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import DOMPurify from "dompurify";
import { AlertTriangle, ArrowLeft, Building2, CheckCircle2, Loader2 } from "lucide-react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { FOCO } from "@/components/ficha-comum/estilosAbas";
import { useDecisoesAdmissao, type ResultadoEnvioContrato } from "@/hooks/hr/useDecisoesAdmissao";
import { useContratoAdmissao, type VerContrato } from "@/hooks/hr/useContratoAdmissao";
import { useModelosDocumentosRH } from "@/hooks/useModelosDocumentosRH";
import { useTranslation } from "@/hooks/useTranslation";
import {
  condicoesIniciais, errosDasCondicoes, faltaNaEmpresa, FALTAS_CONHECIDAS, FALTAS_DA_FICHA, paraGuardar,
  type CampoCondicao, type CampoEmpresa, type CondicoesContrato, type EmpresaContrato,
} from "@/lib/hr/contratoAdmissao";
import { ESTILO_DOCUMENTO } from "@/lib/hr/estiloDocumento";
import { cn } from "@/lib/utils";
import { CondicoesContratoForm, EmpresaContratoForm } from "./CondicoesContratoForm";

const DIAS_OMISSAO = 14;
const DIAS_MIN = 1;
const DIAS_MAX = 30;
const NOME_DO_MODELO = "contrato de trabalho";
type Passo = "empresa" | "condicoes" | "contrato";

interface EnviarContratoDialogProps {
  aberto: boolean;
  conviteId: string | null;
  /** O nome da pessoa, para o titulo. */
  nome: string;
  aoFechar: () => void;
  aoEnviado?: () => void;
}

export function EnviarContratoDialog({ aberto, conviteId, nome, aoFechar, aoEnviado }: EnviarContratoDialogProps) {
  const { t } = useTranslation();
  const { modelos, isLoading, error: erroModelos } = useModelosDocumentosRH();
  const { enviarContrato, aExecutar } = useDecisoesAdmissao();
  const contratos = modelos.filter((m) => m.tipo === "contrato" && m.activo !== false);
  const [modeloId, setModeloId] = useState("");
  const [dias, setDias] = useState(String(DIAS_OMISSAO));
  const [erro, setErro] = useState<string | null>(null);
  const [resultado, setResultado] = useState<ResultadoEnvioContrato | null>(null);
  const contrato = useContratoAdmissao(conviteId, aberto);
  const { dados } = contrato;
  const [passo, setPasso] = useState<Passo | null>(null);
  const [condicoes, setCondicoes] = useState<CondicoesContrato | null>(null);
  const [empresa, setEmpresa] = useState<EmpresaContrato>({});
  const [errosC, setErrosC] = useState<CampoCondicao[]>([]);
  const [errosE, setErrosE] = useState<CampoEmpresa[]>([]);
  const [visto, setVisto] = useState<VerContrato | null>(null);
  const topo = useRef<HTMLSpanElement>(null);
  const simples = contrato.semSuporte;
  const ocupado = aExecutar || contrato.aGuardar;

  // Ao abrir recomeca-se; o modelo por omissao e o «Contrato de trabalho» (ou o primeiro de contrato).
  useEffect(() => {
    if (!aberto) return;
    setDias(String(DIAS_OMISSAO));
    setErro(null);
    setResultado(null);
    setModeloId("");
    setPasso(null);
    setVisto(null);
    setErrosC([]);
    setErrosE([]);
  }, [aberto]);

  const mudarPasso = (p: Passo) => {
    setErro(null);
    setPasso(p);
    // Cada passo começa no topo da janela, também para quem usa leitor de ecrã.
    requestAnimationFrame(() => topo.current?.focus());
  };
  const verContrato = async (tipo: string) => {
    const modelo = dados?.modelos.find((m) => m.contrato_tipo === tipo);
    if (!modelo) return setErro(t("rhPortalReal.condicoes.semModelo"));
    const r = await contrato.ver(modelo.id);
    if (r.erro) return setErro(r.erro);
    setModeloId(modelo.id);
    setVisto(r.contrato);
    mudarPasso("contrato");
  };

  // Ao chegar os dados: o primeiro passo com alguma coisa por preencher.
  const abriu = dados !== null && passo === null;
  useEffect(() => {
    if (!dados || !abriu) return;
    setCondicoes(condicoesIniciais(dados));
    setEmpresa(dados.empresa ?? {});
    if (dados.pode_empresa && faltaNaEmpresa(dados.empresa).length > 0) setPasso("empresa");
    else setPasso("condicoes");
  }, [dados, abriu]);

  const guardarEmpresa = async () => {
    const f = faltaNaEmpresa(empresa);
    setErrosE(f);
    if (f.length > 0) return document.getElementById(`empresa-${f[0]}`)?.focus();
    const falha = await contrato.guardarEmpresa(empresa as Record<string, unknown>);
    if (falha) return setErro(falha);
    mudarPasso("condicoes");
  };
  const guardarCondicoes = async () => {
    if (!condicoes || !dados) return;
    if (dados.pode_guardar) {
      const f = errosDasCondicoes(condicoes, dados.cargos);
      setErrosC(f);
      if (f.length > 0) return document.getElementById(`contrato-${f[0]}`)?.focus();
      const falha = await contrato.guardarCondicoes(paraGuardar(condicoes));
      if (falha) return setErro(falha);
    }
    await verContrato(condicoes.tipo_contrato);
  };

  useEffect(() => {
    if (!simples || !aberto || modeloId !== "" || contratos.length === 0) return;
    const preferido = contratos.find((m) => m.nome.trim().toLowerCase() === NOME_DO_MODELO) ?? contratos[0];
    setModeloId(preferido.id);
  }, [aberto, simples, modeloId, contratos]);

  const enviar = async () => {
    const n = Number(dias);
    if (!conviteId || modeloId === "") return setErro(t("rhPortalReal.contrato.erroModelo"));
    if (!Number.isInteger(n) || n < DIAS_MIN || n > DIAS_MAX) return setErro(t("rhPortalReal.contrato.erroDias", { min: DIAS_MIN, max: DIAS_MAX }));
    setErro(null);
    const r = await enviarContrato(conviteId, modeloId, n);
    if (!r.ok) return setErro(r.erro);
    setResultado(r);
    aoEnviado?.();
  };

  const html = useMemo(() => (visto?.html ? DOMPurify.sanitize(visto.html) : ""), [visto]);
  const faltas = visto?.falta ?? [];
  const nomeDaFalta = (f: string) => ((FALTAS_CONHECIDAS as readonly string[]).includes(f) ? t(`rhPortalReal.condicoes.falta.${f}`) : t("rhPortalReal.condicoes.falta.campo", { campo: f.replace(/^campo:/, "") }));
  const campoDias = (
    <div className="space-y-1.5">
      <Label htmlFor="enviar-contrato-dias">{t("rhPortalReal.contrato.dias")}</Label>
      <Input
        id="enviar-contrato-dias" type="number" inputMode="numeric" min={DIAS_MIN} max={DIAS_MAX} className="h-11"
        value={dias} onChange={(e) => { setDias(e.target.value); setErro(null); }}
        aria-describedby="enviar-contrato-dias-ajuda"
      />
      <p id="enviar-contrato-dias-ajuda" className="text-xs text-muted-foreground">{t("rhPortalReal.contrato.diasAjuda", { min: DIAS_MIN, max: DIAS_MAX })}</p>
    </div>
  );
  const voltar = (para: Passo) => (
    <Button type="button" variant="ghost" className={cn("min-h-11 gap-2", FOCO)} disabled={ocupado} onClick={() => mudarPasso(para)}>
      <ArrowLeft className="h-4 w-4" aria-hidden="true" />{t("rhPortalReal.condicoes.voltar")}
    </Button>
  );

  return (
    <Dialog open={aberto} onOpenChange={(a) => { if (!a) aoFechar(); }}>
      <DialogContent className={cn("rounded-3xl border-0 p-5 sm:rounded-3xl sm:p-6", resultado || simples ? "sm:max-w-md" : "sm:max-w-2xl")}>
        <DialogHeader className="pr-8">
          <span ref={topo} tabIndex={-1} className="sr-only">{t("rhPortalReal.contrato.titulo", { nome })}</span>
          <DialogTitle>{t("rhPortalReal.contrato.titulo", { nome })}</DialogTitle>
          <DialogDescription>{t(passo && !simples && !resultado ? `rhPortalReal.condicoes.passo.${passo}` : "rhPortalReal.contrato.sub")}</DialogDescription>
        </DialogHeader>

        {resultado ? (
          <div className="space-y-3" data-testid="enviar-contrato-resultado">
            <p role="status" className="flex items-start gap-2 text-sm">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
              {t("rhPortalReal.contrato.enviado")}
            </p>
            {resultado.semTelemovel && (
              <p role="alert" className="flex items-start gap-2 rounded-md border border-amber-500/70 bg-amber-500/10 px-3 py-2 text-sm">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                {t("rhPortalReal.contrato.semTelemovel")}
              </p>
            )}
            {resultado.avisoNaoSaiu && (
              <p role="alert" className="flex items-start gap-2 rounded-md border border-amber-500/70 bg-amber-500/10 px-3 py-2 text-sm">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                {t("rhPortalReal.contrato.avisoNaoSaiu")}
              </p>
            )}
            <DialogFooter>
              <Button type="button" className={cn("min-h-11", FOCO)} onClick={aoFechar}>{t("rhPortalReal.fechar")}</Button>
            </DialogFooter>
          </div>
        ) : !simples ? (
          <>
            {contrato.aCarregar && !dados && (
              <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />{t("rhPortalReal.condicoes.aCarregar")}</p>
            )}
            {contrato.erro && (
              <div role="alert" className="flex flex-wrap items-center gap-3">
                <p className="text-sm text-destructive">{contrato.erro}</p>
                <Button type="button" variant="secondary" className={cn("min-h-11", FOCO)} onClick={() => void contrato.ler()}>{t("common.retry")}</Button>
              </div>
            )}
            {dados?.por_assinar && passo !== null && (
              <p className="flex items-start gap-2 rounded-2xl bg-amber-500/10 px-4 py-3 text-sm">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{t("rhPortalReal.condicoes.substitui")}
              </p>
            )}
            {passo === "empresa" && <EmpresaContratoForm valor={empresa} erros={errosE} aoMudar={(v) => { setEmpresa(v); setErro(null); }} />}
            {passo === "condicoes" && condicoes && dados && (
              <fieldset disabled={!dados.pode_guardar} className="min-w-0 space-y-4">
                {!dados.pode_guardar && <p className="text-sm text-muted-foreground">{t("rhPortalReal.condicoes.semPermissao")}</p>}
                <CondicoesContratoForm valor={condicoes} erros={errosC} cargos={dados.cargos} aoMudar={(v) => { setCondicoes(v); setErro(null); }} />
              </fieldset>
            )}
            {passo === "contrato" && (
              <div className="min-w-0 space-y-4">
                {faltas.length > 0 && (
                  <div role="alert" className="space-y-2 rounded-2xl bg-amber-500/10 px-4 py-3 text-sm" data-testid="contrato-falta">
                    <p className="font-medium">{t("rhPortalReal.condicoes.faltaTitulo")}</p>
                    <ul className="list-disc space-y-0.5 pl-5">{faltas.map((f) => <li key={f}>{nomeDaFalta(f)}</li>)}</ul>
                    {dados && faltas.some((f) => FALTAS_DA_FICHA.includes(f)) && (
                      <Button asChild variant="secondary" className={cn("min-h-11", FOCO)}><Link to={`/rh-exemplo/pessoas/${dados.pessoa_id}`} onClick={aoFechar}>{t("rhPortalReal.condicoes.abrirFicha")}</Link></Button>
                    )}
                  </div>
                )}
                {html !== "" && (
                  <article
                    tabIndex={0} aria-label={t("rhPortalReal.condicoes.previa")}
                    className={cn(ESTILO_DOCUMENTO, "max-h-[42dvh] overflow-y-auto rounded-2xl bg-white p-4 text-slate-900 shadow-md dark:bg-card dark:text-foreground sm:max-h-[36dvh] sm:p-6", FOCO)}
                    dangerouslySetInnerHTML={{ __html: html }}
                  />
                )}
                {faltas.length === 0 && campoDias}
              </div>
            )}
            {erro && <p role="alert" className="text-sm text-destructive">{erro}</p>}
            <DialogFooter className="gap-2">
              {passo === "empresa" && dados?.empresa && faltaNaEmpresa(dados.empresa).length === 0 && voltar("condicoes")}
              {passo === "contrato" && voltar("condicoes")}
              {passo === "condicoes" && dados?.pode_empresa && (
                <Button type="button" variant="ghost" className={cn("min-h-11 gap-2 sm:mr-auto", FOCO)} disabled={ocupado} onClick={() => mudarPasso("empresa")}>
                  <Building2 className="h-4 w-4" aria-hidden="true" />{t("rhPortalReal.condicoes.dadosEmpresa")}
                </Button>
              )}
              {passo === "contrato" ? (
                <Button type="button" className={cn("min-h-11", FOCO)} disabled={ocupado || faltas.length > 0} onClick={() => void enviar()}>
                  {aExecutar ? t("rhPortalReal.contrato.aEnviar") : t("rhPortalReal.contrato.enviar")}
                </Button>
              ) : passo !== null && (
                <Button type="button" className={cn("min-h-11", FOCO)} disabled={ocupado} onClick={() => void (passo === "empresa" ? guardarEmpresa() : guardarCondicoes())}>
                  {contrato.aGuardar ? t("rhPortalReal.condicoes.aGuardar") : t(passo === "empresa" ? "rhPortalReal.condicoes.guardarEmpresa" : "rhPortalReal.condicoes.verContrato")}
                </Button>
              )}
            </DialogFooter>
          </>
        ) : (
          <>
            <div className="space-y-4">
              {isLoading && <p role="status" className="text-sm text-muted-foreground">{t("rhPortalReal.contrato.carregando")}</p>}
              {erroModelos && <p role="alert" className="text-sm text-destructive">{t("rhPortalReal.contrato.erroModelos")}</p>}
              {!isLoading && !erroModelos && contratos.length === 0 && (
                <p role="alert" className="text-sm text-destructive">{t("rhPortalReal.contrato.semModelos")}</p>
              )}
              {contratos.length > 0 && (
                <div className="space-y-1.5">
                  <Label htmlFor="enviar-contrato-modelo">{t("rhPortalReal.contrato.modelo")}</Label>
                  <NativeSelect
                    id="enviar-contrato-modelo" className="h-11" value={modeloId}
                    onValueChange={(v) => { setModeloId(v); setErro(null); }}
                    options={contratos.map((m) => ({ value: m.id, label: m.nome }))}
                  />
                </div>
              )}
              {campoDias}
              {erro && <p role="alert" className="text-sm text-destructive">{erro}</p>}
            </div>
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" className={cn("min-h-11", FOCO)} onClick={aoFechar}>{t("rhPortalReal.cancelar")}</Button>
              <Button type="button" className={cn("min-h-11", FOCO)} disabled={aExecutar || contratos.length === 0} onClick={() => void enviar()}>
                {aExecutar ? t("rhPortalReal.contrato.aEnviar") : t("rhPortalReal.contrato.enviar")}
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
