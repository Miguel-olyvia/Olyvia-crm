// BMG-Services (fase 1): os separadores da ficha do edifício (tabs + tabsInd do protótipo): contador por separador (vermelho nas
// ocorrências abertas, âmbar com revisões em atraso, neutro no resto) e o sublinhado que desliza até ao separador escolhido.
// Teclado: setas, Home e End (como o DocSheetTabs do Inventário); os ids ligam ao painel (docTabId/docTabPanelId).
import { useLayoutEffect, useRef, useState } from "react";
import { docTabId, docTabPanelId } from "@/components/inventory/DocumentSheet";
import { cn } from "@/lib/utils";
import type { TomContador } from "./regrasFicha";
import "./ficha.css";

export interface Separador<T extends string> {
  id: T;
  rotulo: string;
  /** `rotulo` = o texto para leitores de ecrã (por omissão, o do tom). */
  contador?: { n: number; tom: TomContador; rotulo?: string } | null;
  escondido?: boolean;
}

const TEXTO_CONTADOR: Record<TomContador, (n: number) => string> = {
  alerta: (n) => `${n} por resolver`,
  quente: (n) => `${n}, com revisões em atraso`,
  suave: (n) => String(n),
};

export function Separadores<T extends string>({ rotulo, idBase, itens, valor, aoMudar }: {
  rotulo: string;
  idBase: string;
  itens: readonly Separador<T>[];
  valor: T;
  aoMudar: (id: T) => void;
}) {
  const vis = itens.filter((t) => !t.escondido);
  const ids = vis.map((t) => t.id);
  const lista = useRef<HTMLDivElement>(null);
  const [ind, setInd] = useState<{ x: number; w: number } | null>(null);

  useLayoutEffect(() => {
    const el = lista.current?.querySelector<HTMLElement>(`[aria-selected="true"]`);
    if (!el) { setInd(null); return; }
    const medir = () => setInd({ x: el.offsetLeft, w: el.offsetWidth });
    medir();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    return () => ro.disconnect();
  }, [valor, itens]);

  return (
    <div ref={lista} role="tablist" aria-label={rotulo} className="bmg-tabs">
      {vis.map((t, i) => {
        const on = t.id === valor;
        return (
          <button
            key={t.id}
            id={docTabId(idBase, t.id)}
            type="button"
            role="tab"
            className="bmg-tab"
            aria-selected={on}
            aria-controls={docTabPanelId(idBase, t.id)}
            tabIndex={on ? 0 : -1}
            onClick={() => aoMudar(t.id)}
            onKeyDown={(e) => {
              const j = e.key === "ArrowRight" ? (i + 1) % ids.length
                : e.key === "ArrowLeft" ? (i - 1 + ids.length) % ids.length
                : e.key === "Home" ? 0
                : e.key === "End" ? ids.length - 1
                : -1;
              if (j < 0) return;
              e.preventDefault();
              const alvo = ids[j]!;
              aoMudar(alvo);
              document.getElementById(docTabId(idBase, alvo))?.focus();
            }}
          >
            {t.rotulo}
            {t.contador ? (
              <span className={cn("bmg-tab-n", t.contador.tom)}>
                <span aria-hidden="true">{t.contador.n}</span>
                <span className="sr-only">({t.contador.rotulo ?? TEXTO_CONTADOR[t.contador.tom](t.contador.n)})</span>
              </span>
            ) : null}
          </button>
        );
      })}
      {ind ? <span className="bmg-tabs-ind" aria-hidden="true" style={{ width: ind.w, transform: `translateX(${ind.x}px)` }} /> : null}
    </div>
  );
}
