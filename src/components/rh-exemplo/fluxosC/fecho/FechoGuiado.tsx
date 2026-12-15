/**
 * O «Fecho do mês guiado» do separador «Cálculo do mês»: 8 passos com as verificações de hoje (pela mesma ordem e com os mesmos
 * textos, ver `passosDoFecho`), barra de progresso, «Resolver» para a fila ou o ecrã existente, e a comparação com o mês anterior
 * fechado. SÓ apresentação: não decide nada.
 *
 * A AÇÃO FINAL É O `FecharReabrirMes` DE SEMPRE, com as MESMAS props que o separador lhe dava (o mesmo `aoFechar` =
 * `fecharComResultados`, o mesmo `motivoBloqueio`, a mesma confirmação). Vive numa barra de ação fixa no fundo do cartão, visível
 * seja qual for o passo escolhido (como estava na barra do separador), uma vez só e sempre na mesma posição da árvore: abrir o
 * período não a desmonta. As suas próprias regras (sem permissão / período fechado) decidem se aparece.
 */
import { useCallback, useMemo, useRef, useState, type ComponentProps } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Check, CircleDashed, ListChecks, RotateCcw, TriangleAlert, X } from "lucide-react";
import type { ResultadoProcessamentoPessoa } from "@/components/rh-exemplo/lib/processamentoTotais";
import { CabecalhoCartaoRh, CartaoRh } from "@/components/rh-exemplo/visual/CartaoRh";
import { PilulaRh } from "@/components/rh-exemplo/visual/PilulaRh";
import { FOCO_RH, GRADIENTE, MOSAICO_ICONE, TITULO_SECCAO } from "@/components/rh-exemplo/visual/estilos";
import { Button, buttonVariants } from "@/components/ui/button";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { FecharReabrirMes } from "../FecharReabrirMes";
import { ComparacaoMesAnterior } from "./ComparacaoMesAnterior";
import {
  passosDoFecho,
  progressoDoFecho,
  type EntradaPassos,
  type EstadoPasso,
  type IdPasso,
  type Passo,
  type Verificacao,
} from "./passosDoFecho";

export interface FechoGuiadoProps {
  /** As props do `FecharReabrirMes` exatamente como o separador as dava (mesmo handler, mesmo motivo). */
  fecho: ComponentProps<typeof FecharReabrirMes>;
  /** O estado de hoje, para os passos (os argumentos de `motivoDeBloqueioDoFecho`, a releitura dos subsídios e os avisos). */
  entrada: Omit<EntradaPassos, "comparacaoRevista">;
  /** Para a comparação: o mês do fecho, o período e o que a tabela mostra. */
  ano: number;
  mes: number;
  periodoId: string | null;
  resultadosMostrados: ReadonlyMap<string, { resultado: ResultadoProcessamentoPessoa }>;
  semRetribuicoes: boolean;
  semValoresGravados: boolean;
  pendentes: number;
  /** Mês aberto: as pessoas cujo cálculo ainda corre (na comparação aparecem «a calcular», não «só no mês anterior»). */
  aCalcularIds: ReadonlySet<string>;
  pessoas: readonly { id: string; nome_completo: string }[];
  /** O «recalcular» que o separador já tem (volta a ler a assiduidade de todos): o «Tentar de novo» das leituras parciais. */
  aoTentarDeNovo?: () => void;
}

const TOM_DO_ESTADO: Record<EstadoPasso, string> = {
  ok: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  aviso: "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
  bloqueio: "bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300",
  pendente: "bg-muted text-muted-foreground",
};

const CAIXA_DO_ESTADO: Record<EstadoPasso, string> = {
  ok: "border-border",
  aviso: "border-amber-300 bg-amber-50 dark:border-amber-500/35 dark:bg-amber-500/[0.06]",
  bloqueio: "border-red-300 bg-red-50 dark:border-red-500/35 dark:bg-red-500/[0.08]",
  pendente: "border-dashed border-border",
};

function IconeDoEstado({ estado, numero }: { estado: EstadoPasso; numero?: number }) {
  if (estado === "ok") return <Check className="h-[18px] w-[18px]" aria-hidden="true" />;
  if (estado === "bloqueio") return <X className="h-[18px] w-[18px]" aria-hidden="true" />;
  if (estado === "aviso") return <TriangleAlert className="h-[18px] w-[18px]" aria-hidden="true" />;
  return numero !== undefined ? <span aria-hidden="true">{numero}</span> : <CircleDashed className="h-[18px] w-[18px]" aria-hidden="true" />;
}

export function FechoGuiado(props: FechoGuiadoProps) {
  const { t } = useTranslation();
  const { fecho, entrada } = props;
  const [revista, setRevista] = useState(false);
  // `null` = o passo da ação (abrir ou fechar), que segue o período; um clique fixa outro passo.
  const [escolhido, setEscolhido] = useState<IdPasso | null>(null);
  const tituloPainelRef = useRef<HTMLHeadingElement>(null);

  // Barato: recalcula-se a cada render (a `entrada` chega nova a cada render do separador, um memo não pouparia nada).
  const passos = passosDoFecho({ ...entrada, comparacaoRevista: revista });
  const progresso = progressoDoFecho(passos);
  const fechado = fecho.periodo?.estado === "fechado";
  const passoDaAcao: IdPasso = fecho.periodo ? "fechar" : "periodo";
  const selecionado = escolhido ?? passoDaAcao;
  const indice = passos.findIndex((p) => p.id === selecionado);
  const passo = passos[indice] ?? passos[passos.length - 1];
  const pct = Math.round((progresso.ok / progresso.total) * 100);

  const resumo = fechado
    ? t("rhProcReal.guiado.resumo.fechado")
    : !fecho.periodo
      ? t("rhProcReal.guiado.resumo.semPeriodo")
      : progresso.bloqueios > 0
        ? t("rhProcReal.guiado.resumo.bloqueios", { n: progresso.bloqueios })
        : progresso.pendentes > 0
          ? t("rhProcReal.guiado.resumo.aCarregar")
          : t("rhProcReal.guiado.resumo.pronto");

  const irPara = (id: IdPasso, focar = false) => {
    setEscolhido(id);
    if (focar) requestAnimationFrame(() => tituloPainelRef.current?.focus());
  };

  const nomes = useMemo(() => new Map(props.pessoas.map((p) => [p.id, p.nome_completo])), [props.pessoas]);
  const nomeDe = useCallback((id: string) => nomes.get(id) ?? t("rhProcReal.pessoaRemovida"), [nomes, t]);

  const idPainel = "fecho-guiado-painel";
  const idTitulo = "fecho-guiado-titulo";

  return (
    <CartaoRh semEntrada aria-labelledby={idTitulo} role="region" data-testid="fecho-guiado">
      <CabecalhoCartaoRh
        acoes={
          <PilulaRh tom="suave" className="tabular-nums">{t("rhProcReal.guiado.progresso", { ok: progresso.ok, total: progresso.total })}</PilulaRh>
        }
      >
        <h2 id={idTitulo} className={cn(TITULO_SECCAO, "flex items-center gap-2")}>
          <ListChecks className="h-5 w-5 text-primary" aria-hidden="true" />
          {t("rhProcReal.guiado.titulo")}
        </h2>
        <p className="text-sm text-muted-foreground">{resumo}</p>
        <div
          role="progressbar"
          aria-label={t("rhProcReal.guiado.progressoRotulo")}
          aria-valuemin={0}
          aria-valuemax={progresso.total}
          aria-valuenow={progresso.ok}
          aria-valuetext={t("rhProcReal.guiado.progresso", { ok: progresso.ok, total: progresso.total })}
          className="mt-2 h-2 w-full max-w-[520px] overflow-hidden rounded-full bg-muted"
        >
          <span
            className={cn("block h-full rounded-full transition-[width] duration-500 ease-out motion-reduce:transition-none", GRADIENTE)}
            style={{ width: `${pct}%` }}
          />
        </div>
      </CabecalhoCartaoRh>

      <div className="grid md:grid-cols-[300px_minmax(0,1fr)]">
        <ol aria-label={t("rhProcReal.guiado.lista")} className="flex flex-col gap-0.5 border-b border-border/70 p-3 md:border-b-0 md:border-r">
          {passos.map((p, i) => (
            <li key={p.id}>
              <button
                type="button"
                aria-current={p.id === selecionado ? "step" : undefined}
                aria-label={`${i + 1}. ${t(p.titulo)}: ${t(`rhProcReal.guiado.estado.${p.estado}`)}`}
                aria-controls={idPainel}
                onClick={() => irPara(p.id)}
                className={cn(
                  "grid min-h-11 w-full grid-cols-[36px_1fr] items-center gap-2.5 rounded-[14px] px-2.5 py-2 text-left transition-colors motion-reduce:transition-none",
                  FOCO_RH,
                  p.id === selecionado ? "bg-primary/[0.08] dark:bg-primary/15" : "hover:bg-muted",
                )}
              >
                <span className={cn("grid h-9 w-9 place-items-center rounded-xl text-[13px] font-bold", TOM_DO_ESTADO[p.estado])}>
                  <IconeDoEstado estado={p.estado} numero={i + 1} />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">{t(p.titulo)}</span>
                  <span className={cn("block text-xs", p.estado === "bloqueio" ? "font-semibold text-red-700 dark:text-red-300" : "text-muted-foreground")}>
                    {t(`rhProcReal.guiado.estado.${p.estado}`)}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ol>

        <div id={idPainel} className="min-w-0 space-y-3 p-5 sm:p-6">
          <h3 ref={tituloPainelRef} tabIndex={-1} className="text-lg font-bold tracking-[-0.025em] text-violet-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring dark:text-violet-100">
            {indice + 1}. {t(passo.titulo)}
          </h3>

          {passo.id === "comparar" ? (
            <>
              <ComparacaoMesAnterior
                ano={props.ano}
                mes={props.mes}
                periodoId={props.periodoId}
                atual={props.resultadosMostrados}
                atualRecusado={props.semRetribuicoes}
                atualSemValores={props.semValoresGravados}
                aCalcular={props.pendentes}
                aCalcularIds={props.aCalcularIds}
                nomeDe={nomeDe}
              />
              <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
                {revista ? (
                  <p role="status" className="flex items-center gap-1.5 text-sm text-emerald-700 dark:text-emerald-300">
                    <Check className="h-4 w-4" aria-hidden="true" />{t("rhProcReal.guiado.comp.revistoFeito")}
                  </p>
                ) : (
                  <Button type="button" className="min-h-11" onClick={() => { setRevista(true); irPara(passoDaAcao, true); }}>
                    {t("rhProcReal.guiado.comp.revisto")}
                  </Button>
                )}
              </div>
            </>
          ) : passo.id === "fechar" ? (
            <ResumoDoFecho passos={passos} fechado={fechado} aoIrPara={(id) => irPara(id, true)} />
          ) : (
            passo.verificacoes.map((v) => <CaixaVerificacao key={v.id} verificacao={v} aoTentarDeNovo={props.aoTentarDeNovo} />)
          )}
        </div>
      </div>

      {/* A ação de hoje: uma vez só, visível em qualquer passo, sempre no mesmo sítio da árvore (abrir → fechar não a desmonta).
          Sem condições aqui: o FecharReabrirMes decide (sem permissão ou fechado não mostra nada e a barra esconde-se vazia). */}
      <div
        data-testid="fecho-guiado-acao"
        className="flex flex-wrap items-start justify-end gap-x-4 gap-y-2 border-t border-border/70 bg-muted/40 px-5 py-4 empty:hidden dark:bg-muted/20 sm:px-6"
      >
        <FecharReabrirMes {...fecho} />
      </div>
    </CartaoRh>
  );
}

function CaixaVerificacao({ verificacao: v, aoTentarDeNovo }: { verificacao: Verificacao; aoTentarDeNovo?: () => void }) {
  const { t } = useTranslation();
  return (
    <div className={cn("flex flex-wrap items-start gap-3 rounded-2xl border p-3.5", CAIXA_DO_ESTADO[v.estado])} data-testid={`verificacao-${v.id}`}>
      <span className={cn(MOSAICO_ICONE, "size-9", TOM_DO_ESTADO[v.estado])}>
        <IconeDoEstado estado={v.estado} />
      </span>
      <div className="min-w-[200px] flex-1">
        <p className="text-sm font-semibold">{t(v.titulo)}</p>
        <p className="text-xs text-muted-foreground">{t(`rhProcReal.guiado.estado.${v.estado}`)}</p>
        {v.texto && <p className="mt-1 text-sm text-foreground/85">{t(v.texto.chave, v.texto.valores)}</p>}
      </div>
      {(v.resolver || (v.tentarDeNovo && aoTentarDeNovo)) && (
        <div className="flex basis-full flex-wrap items-center gap-2 sm:pl-12">
          {v.resolver && (
            <Link
              to={v.resolver}
              aria-label={`${t("rhProcReal.guiado.resolver")}: ${t(v.titulo)}`}
              className={cn(buttonVariants({ size: "sm" }), "min-h-11 gap-1.5", FOCO_RH)}
            >
              {t("rhProcReal.guiado.resolver")}
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          )}
          {v.tentarDeNovo && aoTentarDeNovo && (
            <Button
              type="button" size="sm" variant="outline" className="min-h-11 gap-1.5" onClick={aoTentarDeNovo}
              aria-label={`${t("rhProcReal.fecho.tentarDeNovo")}: ${t(v.titulo)}`}
            >
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              {t("rhProcReal.fecho.tentarDeNovo")}
            </Button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * O painel «Fechar e gravar»: os passos que ainda faltam, cada um com «Ver o passo» (lá está o «Resolver»); o motivo escrito é o do
 * botão de hoje, na barra de ação do cartão. Sem ligações aqui: o painel por omissão não repete o motivo nem precisa do router.
 */
function ResumoDoFecho({ passos, fechado, aoIrPara }: { passos: readonly Passo[]; fechado: boolean; aoIrPara: (id: IdPasso) => void }) {
  const { t } = useTranslation();
  if (fechado) {
    return (
      <CaixaVerificacao verificacao={{ id: "periodoFechado", titulo: "rhProcReal.guiado.verif.periodoFechado", estado: "ok", texto: null }} />
    );
  }
  const porResolver = passos.filter((p) => p.id !== "fechar" && p.id !== "comparar" && p.estado !== "ok");
  if (porResolver.length === 0) return null;
  return (
    <ul className="space-y-2">
      {porResolver.map((p) => (
          <li key={p.id} className={cn("flex flex-wrap items-center gap-3 rounded-2xl border p-3", CAIXA_DO_ESTADO[p.estado])}>
            <span className={cn(MOSAICO_ICONE, "size-8", TOM_DO_ESTADO[p.estado])}>
              <IconeDoEstado estado={p.estado} />
            </span>
            <span className="min-w-[160px] flex-1">
              <span className="block text-sm font-semibold">{t(p.titulo)}</span>
              <span className="block text-xs text-muted-foreground">{t(`rhProcReal.guiado.estado.${p.estado}`)}</span>
            </span>
            <span className="flex flex-wrap gap-2">
              <Button
                type="button" size="sm" variant="outline" className="min-h-11" onClick={() => aoIrPara(p.id)}
                aria-label={`${t("rhProcReal.guiado.verPasso")}: ${t(p.titulo)}`}
              >
                {t("rhProcReal.guiado.verPasso")}
              </Button>
            </span>
          </li>
      ))}
    </ul>
  );
}
