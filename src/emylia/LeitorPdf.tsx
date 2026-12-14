// 14/12/2026 (Rúben, no separador «Contrato» do Estúdio da obra: «devia ter o contrato real em pdf reader»). Um leitor de PDF dentro da
// app: uma página de cada vez, desenhada pelo pdf.js num canvas à largura da caixa, com páginas, zoom, ecrã inteiro, abrir e descarregar.
// Antes era uma moldura (iframe) com o PDF, que no telemóvel não mostra nada (e por isso estava escondida abaixo de 640 px). O canvas
// funciona a 375 px. O pdf.js só se carrega quando há um PDF para ver (import dinâmico, fora do pacote principal).
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, Download, ExternalLink, Loader2, Maximize2, Minimize2, RefreshCw, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { isModuleLoadError } from "@/lib/sentry/scrub";
import { forceReload } from "@/lib/recargaDeploy";

/** O mínimo do pdf.js que se usa (assim os testes trocam-no por um falso). */
interface PaginaPdf {
  getViewport(o: { scale: number }): { width: number; height: number };
  render(o: { canvasContext: CanvasRenderingContext2D; viewport: { width: number; height: number } }): { promise: Promise<void>; cancel(): void };
}
interface DocPdf { numPages: number; getPage(n: number): Promise<PaginaPdf>; destroy(): Promise<void> | void }

async function abrirDoc(b: Blob): Promise<DocPdf> {
  const { getDocument, GlobalWorkerOptions } = await import("pdfjs-dist");
  if (!GlobalWorkerOptions.workerSrc) GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
  return (await getDocument({ data: await b.arrayBuffer() }).promise) as unknown as DocPdf;
}

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3] as const;
/** 14/12: «ajustar à largura» não passa disto (num ecrã largo a página A4 ficava enorme); o zoom aumenta a partir daqui. */
const LARGURA_MAX = 880, LARGURA_MAX_INTEIRO = 1100;
const pct = (z: number) => `${Math.round(z * 100)}%`;

/** A página atual, à largura da caixa vezes o zoom. */
function Pagina({ doc, n, zoom, largura, nome }: { doc: DocPdf; n: number; zoom: number; largura: number; nome: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [aDesenhar, setADesenhar] = useState(true);
  useEffect(() => {
    if (largura <= 0) return;
    let vivo = true, tarefa: { cancel(): void } | null = null;
    setADesenhar(true);
    void (async () => {
      const p = await doc.getPage(n);
      if (!vivo || !canvas.current) return;
      const base = p.getViewport({ scale: 1 });
      const escala = (largura / base.width) * zoom;
      const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      const vp = p.getViewport({ scale: escala * dpr });
      const c = canvas.current, g = c.getContext("2d");
      c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
      c.style.width = `${Math.round(base.width * escala)}px`; c.style.height = `${Math.round(base.height * escala)}px`;
      if (!g) { setADesenhar(false); return; }
      const t = p.render({ canvasContext: g, viewport: vp });
      tarefa = t;
      await t.promise.catch(() => undefined); // cancelada: veio outra página ou outro zoom
      if (vivo) setADesenhar(false);
    })().catch(() => { if (vivo) setADesenhar(false); });
    return () => { vivo = false; tarefa?.cancel(); };
  }, [doc, n, zoom, largura]);
  return (
    <div className="relative mx-auto w-max">
      <canvas ref={canvas} role="img" aria-label={`${nome}, página ${n}`} className="block bg-white shadow-sm" />
      {aDesenhar && <Loader2 aria-hidden="true" className="absolute left-1/2 top-6 h-5 w-5 -translate-x-1/2 animate-spin text-muted-foreground" />}
    </div>
  );
}

export function LeitorPdf({ blob, url, nome, className }: {
  /** o PDF (já lido) */ blob: Blob; /** o mesmo, por blob:, para abrir e descarregar */ url: string; nome: string; className?: string;
}) {
  const [doc, setDoc] = useState<DocPdf | null>(null);
  // 14/12: com um deploy do testarh pelo meio, o pdf.js da versão antiga deixa de existir (o import falha até recarregar a página):
  // diz-se isso e dá-se o botão, em vez de um erro técnico. Não recarrega sozinho: pode haver trabalho por gravar noutro separador.
  const [erro, setErro] = useState<{ t: string; versao: boolean } | null>(null);
  const [pag, setPag] = useState(1);
  const [zoom, setZoom] = useState(1);
  const [inteiro, setInteiro] = useState(false);
  const [largura, setLargura] = useState(0);
  const caixa = useRef<HTMLDivElement | null>(null);
  const raiz = useRef<HTMLDivElement | null>(null);
  // 14/12: o ecrã inteiro abre dentro da janela onde o leitor está (o Estúdio da obra é uma janela modal numa camada z-600: no body
  // ficava por baixo dela e sem cliques); fora de uma janela, no body
  const [alvo, setAlvo] = useState<HTMLElement | null>(null);
  const obs = useRef<ResizeObserver | null>(null);

  useEffect(() => {
    let vivo = true, aberto: DocPdf | null = null;
    setDoc(null); setErro(null); setPag(1);
    abrirDoc(blob)
      .then((d) => { aberto = d; if (vivo) setDoc(d); else void d.destroy(); })
      .catch((e) => { if (vivo) setErro({ t: e instanceof Error ? e.message : "Não foi possível ler o PDF.", versao: isModuleLoadError(e) }); });
    return () => { vivo = false; if (aberto) void aberto.destroy(); };
  }, [blob]);

  // a largura da caixa (muda ao rodar o telemóvel, ao abrir o ecrã inteiro e ao mexer na janela)
  const medir = useCallback((el: HTMLDivElement | null) => {
    obs.current?.disconnect();
    caixa.current = el;
    if (!el) return;
    const ler = () => setLargura(Math.max(0, el.clientWidth - 16));
    ler();
    if (typeof ResizeObserver !== "undefined") { obs.current = new ResizeObserver(ler); obs.current.observe(el); }
  }, []);
  useEffect(() => () => obs.current?.disconnect(), []);

  const total = doc?.numPages ?? 0;
  const irPara = useCallback((n: number) => { setPag((a) => (total ? Math.min(total, Math.max(1, n)) : a)); caixa.current?.scrollTo?.({ top: 0 }); }, [total]);
  const mudarZoom = (sentido: 1 | -1) => setZoom((z) => {
    const i = ZOOMS.findIndex((x) => x >= z - 0.001);
    return ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, (i < 0 ? ZOOMS.length - 1 : i) + sentido))];
  });

  // no ecrã inteiro: Esc fecha, as setas mudam de página
  useEffect(() => {
    if (!inteiro) return;
    // 14/12: apanha as teclas antes de toda a gente (fase de captura na window) e não as deixa seguir: o Esc fechava também o Estúdio
    // da obra, que está por trás e também fecha com Esc
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") setInteiro(false);
      else if (e.key === "ArrowRight" || e.key === "PageDown") irPara(pag + 1);
      else if (e.key === "ArrowLeft" || e.key === "PageUp") irPara(pag - 1);
      else return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener("keydown", k, true);
    const antes = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", k, true); document.body.style.overflow = antes; };
  }, [inteiro, irPara, pag]);

  const btn = "min-h-11 min-w-11";
  const barra = (
    <div role="toolbar" aria-label="Leitor do PDF" className="flex flex-wrap items-center gap-1.5">
      <div className="flex items-center gap-1">
        <Button type="button" variant="outline" size="icon" className={btn} disabled={pag <= 1} onClick={() => irPara(pag - 1)} aria-label="Página anterior"><ChevronLeft className="h-4 w-4" aria-hidden="true" /></Button>
        <span className="min-w-[7.5rem] text-center text-[15px] tabular-nums" aria-live="polite">{total ? `Página ${pag} de ${total}` : "Página …"}</span>
        <Button type="button" variant="outline" size="icon" className={btn} disabled={!total || pag >= total} onClick={() => irPara(pag + 1)} aria-label="Página seguinte"><ChevronRight className="h-4 w-4" aria-hidden="true" /></Button>
      </div>
      <div className="flex items-center gap-1">
        <Button type="button" variant="outline" size="icon" className={btn} disabled={zoom <= ZOOMS[0]} onClick={() => mudarZoom(-1)} aria-label="Diminuir"><ZoomOut className="h-4 w-4" aria-hidden="true" /></Button>
        <button type="button" onClick={() => setZoom(1)} title="Ajustar à largura" aria-label={`Zoom ${pct(zoom)}: ajustar à largura`}
          className="min-h-11 min-w-14 rounded-md px-1 text-[15px] tabular-nums hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">{pct(zoom)}</button>
        <Button type="button" variant="outline" size="icon" className={btn} disabled={zoom >= ZOOMS[ZOOMS.length - 1]} onClick={() => mudarZoom(1)} aria-label="Aumentar"><ZoomIn className="h-4 w-4" aria-hidden="true" /></Button>
      </div>
      <div className="ml-auto flex flex-wrap items-center gap-1.5">
        <Button type="button" variant="outline" className="min-h-11" onClick={() => {
          if (!inteiro) setAlvo((raiz.current?.closest('[role="dialog"]') as HTMLElement | null) ?? document.body);
          setInteiro((v) => !v);
        }}>
          {inteiro ? <Minimize2 className="mr-1.5 h-4 w-4" aria-hidden="true" /> : <Maximize2 className="mr-1.5 h-4 w-4" aria-hidden="true" />}
          {inteiro ? "Sair do ecrã inteiro" : "Ecrã inteiro"}
        </Button>
        <Button asChild variant="outline" className="min-h-11">
          <a href={url} target="_blank" rel="noopener noreferrer"><ExternalLink className="mr-1.5 h-4 w-4" aria-hidden="true" />Abrir</a>
        </Button>
        <Button asChild className="min-h-11">
          <a href={url} download={nome}><Download className="mr-1.5 h-4 w-4" aria-hidden="true" />Descarregar</a>
        </Button>
      </div>
    </div>
  );

  const folha = erro?.versao
    ? (
      <div role="alert" className="space-y-2 p-4">
        <p className="text-[15px]">Saiu uma versão nova da Olyvia. Recarregue a página para ver o PDF aqui, ou use «Abrir» ou «Descarregar».</p>
        <Button type="button" variant="outline" className="min-h-11" onClick={forceReload}><RefreshCw className="mr-1.5 h-4 w-4" aria-hidden="true" />Recarregar a página</Button>
      </div>
    )
    : erro
    ? <p role="alert" className="p-4 text-[15px] text-destructive">Não foi possível mostrar o PDF aqui: {erro.t}. Use «Abrir» ou «Descarregar».</p>
    : !doc
      ? <p className="flex items-center gap-2 p-4 text-[15px] text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />A abrir o PDF…</p>
      : <Pagina doc={doc} n={pag} zoom={zoom} largura={Math.min(largura, inteiro ? LARGURA_MAX_INTEIRO : LARGURA_MAX)} nome={nome} />;

  const leitor = (
    <div ref={inteiro ? undefined : raiz} className={cn("flex flex-col gap-2", inteiro ? "h-full" : className)} data-leitor-pdf="">
      {barra}
      <div ref={medir} tabIndex={0} aria-label={`Contrato em PDF: ${nome}`}
        className={cn("overflow-auto rounded-xl bg-muted/60 p-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
          inteiro ? "min-h-0 flex-1" : "max-h-[80vh] min-h-[16rem]")}>
        {folha}
      </div>
    </div>
  );

  // o ecrã inteiro sai da caixa (dentro do Estúdio há caixas com transform, que prendiam um «fixed») para a janela à volta ou o body
  if (inteiro && alvo) {
    return (
      <>
        <p className="text-[15px] text-muted-foreground">O PDF está aberto em ecrã inteiro.</p>
        {createPortal(
          <div role="dialog" aria-modal="true" aria-label={`Contrato em ecrã inteiro: ${nome}`}
            className="fixed inset-0 z-[700] flex flex-col bg-background p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:p-4">
            {leitor}
          </div>,
          alvo,
        )}
      </>
    );
  }
  return leitor;
}
