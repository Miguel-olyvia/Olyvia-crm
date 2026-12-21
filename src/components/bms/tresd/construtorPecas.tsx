// BMLar Beta: as peças pequenas do ecrã do modo «Construir» (o botão das paredes, as amostras de tinta e de
// chão, a ajuda dos atalhos). Leve: não importa three.
import { useEffect, useId, useRef, type ReactNode } from "react";
import { Lock } from "lucide-react";
import { cn } from "@/lib/utils";
import { chip, foco, rotulo } from "./construtorEstilos";
import type { ModoParedes } from "./regrasConstrucao";

/** O desenho do botão das paredes: uma parede com a altura escolhida, em cima de uma linha de chão. */
export function IconeParedes({ modo }: { modo: ModoParedes }) {
  if (modo === "recorte") {
    // recortadas: a parede do fundo inteira, a da frente em baixo (vista de lado, em perspetiva)
    return (
      <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" className="shrink-0">
        <rect x="5" y="2" width="11" height="10" fill="currentColor" opacity="0.55" />
        <rect x="2" y="12.5" width="11" height="2.5" fill="currentColor" />
        <rect x="1" y="15" width="16" height="1.5" fill="currentColor" />
      </svg>
    );
  }
  const h = modo === "cima" ? 13 : modo === "meio" ? 7.5 : 2.5;
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" className="shrink-0">
      <rect x="3" y="2" width="12" height="13" fill="none" stroke="currentColor" strokeWidth="1" strokeDasharray="1.5 1.5" opacity="0.45" />
      <rect x="3" y={15 - h} width="12" height={h} fill="currentColor" />
      <rect x="1" y="15" width="16" height="1.5" fill="currentColor" />
    </svg>
  );
}

/** Uma fila de amostras de cor (tinta das paredes, chão): botões quadrados de 44 px, com o nome para quem não vê a cor. */
export function Amostras<T extends string>({ nome, opcoes, valor, aoEscolher, fechadas, aoFechada }: {
  /** `fundo`: o desenho da amostra (um padrão em CSS), em vez da cor lisa. */
  nome: string; opcoes: readonly { id: T; nome: string; cor: string; fundo?: string }[]; valor: T; aoEscolher: (id: T) => void;
  /** As da coleção ainda por ganhar (id → como se ganha): mostram o cadeado e, ao toque, dizem como se ganham. */
  fechadas?: ReadonlyMap<string, string>;
  aoFechada?: (nome: string, comoGanhar: string) => void;
}) {
  return (
    <div role="group" aria-label={nome}>
      <p className={rotulo}>{nome}: <span className="normal-case tracking-normal text-foreground">{opcoes.find((o) => o.id === valor)?.nome ?? ""}</span></p>
      <div className="mt-1 flex flex-wrap gap-1.5">
        {opcoes.map((o) => {
          const fechada = valor !== o.id ? fechadas?.get(o.id) : undefined;
          return (
            <button
              key={o.id} type="button" aria-label={fechada ? `${nome}: ${o.nome}, da coleção, fechada. ${fechada}` : `${nome}: ${o.nome}`} aria-pressed={valor === o.id}
              aria-disabled={fechada ? true : undefined} title={fechada ? `${o.nome}: ${fechada}` : o.nome}
              onClick={() => (fechada ? aoFechada?.(o.nome, fechada) : aoEscolher(o.id))}
              className={cn("relative h-11 w-11 shrink-0 border-2 p-1 transition-transform active:scale-90 motion-reduce:transition-none", foco, valor === o.id ? "border-primary" : "border-transparent hover:border-foreground/40")}
            >
              <span className={cn("block h-full w-full border border-foreground/25", fechada && "opacity-45 grayscale")} style={{ background: o.fundo ?? o.cor }} aria-hidden="true" />
              {fechada ? <span className="absolute inset-0 grid place-items-center" aria-hidden="true"><span className="grid h-5 w-5 place-items-center rounded-full bg-background/95"><Lock className="h-3 w-3" /></span></span> : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

const ATALHOS: readonly (readonly [string, string])[] = [
  ["R", "Rodar o que está na mão ou escolhido"],
  ["Clique direito", "Rodar (sem arrastar)"],
  ["Shift + roda do rato", "Rodar"],
  ["Setas", "Mover o que está escolhido 25 cm (escadas e elevadores: 50 cm)"],
  ["Shift + setas", "Mover o que está escolhido 1 m"],
  ["Delete ou Backspace", "Apagar o que está escolhido"],
  ["Ctrl + Z", "Anular"],
  ["Ctrl + Shift + Z", "Refazer"],
  ["Ctrl + D", "Duplicar o objeto escolhido"],
  ["Esc", "Largar a mão e voltar à Mão"],
  ["1 a 8", "Escolher a ferramenta"],
  ["?", "Abrir e fechar esta ajuda"],
  ["Roda do rato", "Aproximar e afastar"],
  ["Arrastar o chão", "Rodar a vista"],
  ["Botão direito a arrastar", "Deslizar a vista"],
];

/**
 * A ajuda: os atalhos do teclado e do rato, num painel por cima do editor (fecha no botão, no Esc ou tocando fora). Ao abrir fica
 * com o foco; quem a abre devolve o foco ao botão «?» quando fecha. Com `aoMudarAtalhos`, traz a preferência «Atalhos de teclado»
 * (os de uma só tecla: R, «?», 1 a 8).
 */
export function Ajuda({ aoFechar, extra, atalhos = true, aoMudarAtalhos }: { aoFechar: () => void; extra?: ReactNode; atalhos?: boolean; aoMudarAtalhos?: (ligados: boolean) => void }) {
  const painel = useRef<HTMLDivElement>(null);
  const idTitulo = useId(), idNota = useId();
  useEffect(() => { painel.current?.focus({ preventScroll: true }); }, []);
  return (
    <>
      <button type="button" tabIndex={-1} aria-hidden="true" className="absolute inset-0 z-40 cursor-default bg-transparent" onClick={aoFechar} />
      <div
        ref={painel} role="dialog" aria-modal="true" aria-labelledby={idTitulo} tabIndex={-1} data-prende-foco=""
        className={cn("absolute right-2 top-14 z-50 max-h-[calc(100%-5rem)] w-[min(22rem,calc(100%-1rem))] overflow-y-auto border border-foreground bg-background p-4 focus-visible:ring-inset", foco)}
      >
        <h3 id={idTitulo} className={rotulo}>Atalhos</h3>
        <dl className="mt-2 grid grid-cols-[auto_1fr] items-baseline gap-x-3 gap-y-1.5 text-sm">
          {ATALHOS.map(([tecla, faz]) => (
            <div key={tecla} className="contents">
              <dt><kbd className="whitespace-nowrap border border-border bg-muted px-1.5 py-0.5 font-sans text-xs font-semibold">{tecla}</kbd></dt>
              <dd className="text-muted-foreground">{faz}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-xs text-muted-foreground">Com o dedo: um dedo pousa, desenha ou arrasta; dois dedos mexem sempre a vista.</p>
        <p className="mt-2 text-xs text-muted-foreground">Sem rato nem dedo: com um objeto na mão, «Pousar ao centro» põe-no a meio do piso e deixa-o escolhido; as setas levam-no ao sítio.</p>
        {aoMudarAtalhos ? (
          <div className="mt-3 border-t border-border pt-2">
            <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm font-semibold">
              <input
                type="checkbox" checked={atalhos} aria-describedby={idNota} onChange={(ev) => aoMudarAtalhos(ev.target.checked)}
                className={cn("h-5 w-5 shrink-0 accent-[hsl(var(--primary))]", foco)}
              />
              Atalhos de teclado
            </label>
            <p id={idNota} className="text-xs text-muted-foreground">Desligado, as teclas R, «?» e 1 a 8 não fazem nada. As setas, Delete, Esc e os atalhos com Ctrl continuam a funcionar.</p>
          </div>
        ) : null}
        {extra}
        <button type="button" className={cn(chip(false), "mt-3 w-full")} onClick={aoFechar}>Fechar</button>
      </div>
    </>
  );
}
