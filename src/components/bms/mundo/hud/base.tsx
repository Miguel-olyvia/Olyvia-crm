// BMG Services, o Mundo: as peças da interface. Superfícies brancas, redondas e com sombra; o azul da BMG marca o que está ligado ou o passo a dar.
import { forwardRef, useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { miniaturaPronta, pedirMiniatura } from "../motor/miniaturas";

export const FACE = "rounded-3xl bg-card/95 text-foreground shadow-[0_10px_30px_-12px_rgba(23,26,48,0.45)]";
export const FOCO = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 focus-visible:ring-offset-background";

/** Um botão de ícone de 44 px. */
export const Bt = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { nome: string; ligado?: boolean; tom?: "normal" | "azul" | "alerta"; texto?: string }>(
  function Bt({ nome, ligado, tom = "normal", texto, className, children, ...r }, ref) {
    return (
      <button ref={ref} type="button" aria-label={nome} title={nome} aria-pressed={ligado} {...r}
        className={cn("grid h-11 min-w-11 shrink-0 place-items-center rounded-full transition-[background-color,color,transform] duration-150 active:scale-95 disabled:pointer-events-none disabled:opacity-35", texto ? "grid-flow-col gap-2 px-4 text-sm font-bold" : "",
          ligado ? "bg-primary text-primary-foreground" : tom === "azul" ? "bg-primary text-primary-foreground hover:bg-primary/90" : tom === "alerta" ? "text-destructive hover:bg-destructive/10" : "hover:bg-foreground/[0.07]", FOCO, className)}>
        {children}{texto ? <span className="whitespace-nowrap">{texto}</span> : null}
      </button>
    );
  },
);

/** Um painel: a legenda, o nome e o que tem dentro. Ao lado num ecrã largo, em folha a partir de baixo nos outros. */
export function Painel({ titulo, legenda, aoFechar, children, pe, folha, className }: { titulo: string; legenda?: string; aoFechar?: () => void; children: ReactNode; pe?: ReactNode; folha: boolean; className?: string }) {
  return (
    <section aria-label={titulo} className={cn("pointer-events-auto flex min-h-0 flex-col", "overflow-hidden", FACE, "bg-card", folha ? "max-h-[44vh] w-full rounded-b-none motion-safe:animate-in motion-safe:slide-in-from-bottom-6 motion-safe:duration-200" : "max-h-full w-[336px] max-w-full motion-safe:animate-in motion-safe:slide-in-from-right-4 motion-safe:fade-in motion-safe:duration-200", className)}>
      <header className="flex shrink-0 items-center gap-2 p-1.5 pl-5">
        <h2 className="min-w-0 flex-1 truncate py-2.5 text-lg font-semibold leading-tight">{titulo}{legenda ? <span className="ml-2 font-sans text-xs font-normal text-muted-foreground">{legenda}</span> : null}</h2>
        {aoFechar ? <Bt nome={`Fechar ${titulo}`} onClick={aoFechar}><X className="h-5 w-5" aria-hidden="true" /></Bt> : null}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">{children}</div>
      {pe ? <div className="shrink-0">{pe}</div> : null}
    </section>
  );
}

/** Escolher um de poucos. */
export function Escolha<T extends string>({ rotulo, valor, opcoes, aoMudar, className }: { rotulo: string; valor: T; opcoes: readonly { id: NoInfer<T>; nome: string }[]; aoMudar: (v: NoInfer<T>) => void; className?: string }) {
  return (
    <div role="group" aria-label={rotulo} className={cn("flex gap-0.5 rounded-full bg-foreground/[0.06] p-1", className)}>
      {opcoes.map((o) => (
        <button key={o.id} type="button" aria-pressed={o.id === valor} onClick={() => aoMudar(o.id)} className={cn("min-h-11 min-w-0 flex-1 truncate rounded-full px-2 text-sm font-semibold transition-colors", o.id === valor ? "bg-primary text-primary-foreground" : "hover:bg-foreground/[0.06]", FOCO)}>{o.nome}</button>
      ))}
    </div>
  );
}

/** Uma amostra de cor ou de material. */
export function Amostra({ nome, fundo, ligado, preso, aoClicar }: { nome: string; fundo: string; ligado?: boolean; preso?: string; aoClicar: () => void }) {
  return (
    <button type="button" aria-label={preso ? `${nome}: ${preso}` : nome} title={preso ? `${nome}: ${preso}` : nome} aria-pressed={ligado} aria-disabled={!!preso} onClick={() => { if (!preso) aoClicar(); }}
      className={cn("group flex min-w-0 flex-col gap-1 text-left", preso ? "cursor-not-allowed" : "", FOCO)}>
      <span aria-hidden="true" className={cn("block h-11 w-full rounded-2xl shadow-[inset_0_0_0_1px_rgba(23,26,48,0.12)] transition-shadow", ligado ? "ring-[3px] ring-primary ring-offset-2 ring-offset-card" : "group-hover:shadow-[inset_0_0_0_2px_rgba(23,26,48,0.3)]", preso ? "opacity-40" : "")} style={{ background: fundo }} />
      <span className={cn("truncate text-xs", ligado ? "font-semibold" : "text-muted-foreground")}>{preso ? "Por ganhar" : nome}</span>
    </button>
  );
}

/** A fotografia de um modelo, tirada quando chega perto do ecrã. */
export function Mini({ modelo, cor = null, className }: { modelo: string; cor?: string | null; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null), [u, setU] = useState(() => miniaturaPronta(modelo, cor));
  useEffect(() => {
    const ja = miniaturaPronta(modelo, cor); setU(ja); if (ja || !ref.current) return;
    let larga: (() => void) | null = null;
    const o = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { o.disconnect(); larga = pedirMiniatura(modelo, cor, setU); } }, { rootMargin: "160px" });
    o.observe(ref.current); return () => { o.disconnect(); larga?.(); };
  }, [modelo, cor]);
  return <span ref={ref} aria-hidden="true" className={cn("grid place-items-center", className)}>{u ? <img src={u} alt="" draggable={false} className="h-full w-full object-contain motion-safe:animate-in motion-safe:fade-in motion-safe:zoom-in-90" /> : <span className="h-1.5 w-6 rounded-full bg-foreground/10" />}</span>;
}

/** Corações do ambiente (0 a 5). */
export function Coracoes({ n, className }: { n: number; className?: string }) {
  return (
    <span role="img" aria-label={`Ambiente: ${n} de 5 corações`} className={cn("inline-flex gap-px", className)}>
      {[1, 2, 3, 4, 5].map((i) => <svg key={i} viewBox="0 0 16 16" aria-hidden="true" className={cn("h-3 w-3", i <= n ? "fill-destructive" : "fill-foreground/20")}><path d="M8 14 2.3 8.4A3.6 3.6 0 0 1 7.4 3.3L8 3.9l.6-.6a3.6 3.6 0 0 1 5.1 5.1z" /></svg>)}
    </span>
  );
}
