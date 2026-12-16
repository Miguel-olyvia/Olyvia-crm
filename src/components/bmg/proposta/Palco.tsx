// BMG-Services (16/12): o palco dos diapositivos (a tela fixa de 1280×720 escalada ao espaço disponível), o modo apresentação
// (ecrã inteiro, setas/espaço/Page Up-Down para navegar, Home/End, contador, Esc para sair) e a folha de impressão (um
// diapositivo por página, em paisagem, via @media print: «Exportar PDF» = imprimir para PDF).
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Diapositivo, TOTAL } from "./Diapositivos";
import { DIAPOSITIVOS } from "../leads/regrasLeads";

export const LARGURA = 1280;
export const ALTURA = 720;

/**
 * A tela 16:9 escalada: com `largura` fixa (miniaturas) ou a encher o contentor (ResizeObserver): pela largura (editor, a altura
 * segue) ou, com `caber`, pela largura e pela altura do contentor (apresentação em ecrã inteiro).
 */
export function Tela({ children, largura, caber, className }: { children: ReactNode; largura?: number; caber?: boolean; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [esc, setEsc] = useState(largura ? largura / LARGURA : 0.5);
  useLayoutEffect(() => {
    if (largura) { setEsc(largura / LARGURA); return; }
    const el = ref.current;
    if (!el) return;
    const medir = () => {
      const w = el.clientWidth, h = el.clientHeight;
      if (w > 0) setEsc(Math.max(0.05, caber && h > 0 ? Math.min(w / LARGURA, h / ALTURA) : w / LARGURA));
    };
    medir();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, [largura, caber]);
  const caixa = (
    <div className="bmg-prop-tela" style={{ width: LARGURA * esc, height: ALTURA * esc }}>
      <div className="bmg-prop-escala" style={{ transform: `scale(${esc})` }}>{children}</div>
    </div>
  );
  if (largura) return <div className={cn("bmg-prop-tela-fixa", className)}>{caixa}</div>;
  return <div ref={ref} className={cn("bmg-prop-tela-auto", caber && "caber", className)}>{caixa}</div>;
}

/** O modo apresentação (R2). `aoSair` devolve o diapositivo onde ficou. */
export function Apresentacao({ inicio, aoSair, envolver }: { inicio: number; aoSair: (i: number) => void; envolver: (n: ReactNode) => ReactNode }) {
  const [i, setI] = useState(inicio);
  const ref = useRef<HTMLDivElement>(null);
  const iRef = useRef(i);
  iRef.current = i;
  const sair = useCallback(() => {
    if (typeof document !== "undefined" && document.fullscreenElement) void document.exitFullscreen?.().catch(() => undefined);
    aoSair(iRef.current);
  }, [aoSair]);
  const ir = useCallback((d: number) => setI((x) => Math.max(0, Math.min(TOTAL - 1, x + d))), []);

  useEffect(() => {
    const el = ref.current;
    el?.focus();
    // Ecrã inteiro quando o browser deixa (em testes/iframes não há): Esc do browser sai do ecrã inteiro → sai da apresentação.
    let entrou = false;
    if (el?.requestFullscreen && !document.fullscreenElement) {
      el.requestFullscreen().then(() => { entrou = true; }).catch(() => undefined);
    }
    const mudou = () => { if (entrou && !document.fullscreenElement) aoSair(iRef.current); };
    document.addEventListener("fullscreenchange", mudou);
    const anterior = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("fullscreenchange", mudou); document.body.style.overflow = anterior; };
  }, [aoSair]);

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      // o espaço num botão da barra é desse botão (não avança duas vezes)
      if (e.key === " " && e.target instanceof HTMLElement && e.target.closest("button")) return;
      if (["ArrowRight", "ArrowDown", "PageDown", " "].includes(e.key)) { e.preventDefault(); ir(1); }
      else if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace"].includes(e.key)) { e.preventDefault(); ir(-1); }
      else if (e.key === "Home") { e.preventDefault(); setI(0); }
      else if (e.key === "End") { e.preventDefault(); setI(TOTAL - 1); }
      else if (e.key === "Escape") { e.preventDefault(); sair(); }
    };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [ir, sair]);

  return createPortal(
    <div ref={ref} className="bmg-prop-apres" role="dialog" aria-modal="true" aria-label="Apresentação da proposta" tabIndex={-1}
      data-testid="bmg-prop-apresentacao">
      <div className="bmg-prop-apres-palco" onClick={() => ir(1)}>
        <Tela caber>{envolver(<Diapositivo i={i} />)}</Tela>
      </div>
      <div className="bmg-prop-apres-barra">
        <button type="button" onClick={() => ir(-1)} disabled={i === 0} aria-label="Diapositivo anterior"><ChevronLeft className="h-5 w-5" aria-hidden="true" /></button>
        <span className="bmg-prop-apres-cont" aria-live="polite" data-testid="bmg-prop-contador">
          <b>{i + 1}</b> / {TOTAL}<span className="sr-only"> · {DIAPOSITIVOS[i]}</span>
        </span>
        <button type="button" onClick={() => ir(1)} disabled={i === TOTAL - 1} aria-label="Diapositivo seguinte"><ChevronRight className="h-5 w-5" aria-hidden="true" /></button>
        <button type="button" className="sair" onClick={sair} aria-label="Sair da apresentação (Esc)"><X className="h-5 w-5" aria-hidden="true" /></button>
      </div>
      <div className="bmg-prop-apres-prog" aria-hidden="true"><i style={{ width: `${((i + 1) / TOTAL) * 100}%` }} /></div>
    </div>,
    document.body,
  );
}

/** A folha de impressão: os 13 diapositivos sem escala, um por página. Só montada enquanto se imprime. */
export function FolhaImpressao({ envolver, aoTerminar }: { envolver: (n: ReactNode) => ReactNode; aoTerminar: () => void }) {
  useEffect(() => {
    const fim = () => aoTerminar();
    window.addEventListener("afterprint", fim);
    // deixa o browser desenhar a folha (e as letras) antes de abrir a janela de impressão
    const t = window.setTimeout(() => { window.print(); }, 250);
    return () => { window.clearTimeout(t); window.removeEventListener("afterprint", fim); };
  }, [aoTerminar]);
  return createPortal(
    <div className="bmg-prop-impressao" aria-hidden="true">
      <style>{"@page { size: 1280px 720px; margin: 0; }"}</style>
      {envolver(Array.from({ length: TOTAL }, (_, i) => <div key={i} className="bmg-prop-folha"><Diapositivo i={i} /></div>))}
    </div>,
    document.body,
  );
}
