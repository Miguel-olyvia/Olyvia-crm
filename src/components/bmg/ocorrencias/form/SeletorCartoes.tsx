// BMG-Services (fase 1): escolha única em cartões ou botões, como um grupo de rádio acessível (role="radiogroup" + role="radio"
// com aria-checked e tabindex itinerante: Tab entra no escolhido, as setas mudam a escolha, Espaço/Enter escolhe). Nunca só cor:
// cada opção tem texto, e a escolhida tem o visto.
import { useRef, type KeyboardEvent, type ReactNode } from "react";
import { Check, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export interface OpcaoCartao<T extends string> {
  valor: T;
  rotulo: string;
  descricao?: ReactNode;
  icone?: LucideIcon;
  /** As classes da opção escolhida (cor de fundo/contorno); por omissão o azul BMG. */
  tomAtivo?: string;
  /** A cor do ícone/ponto (sempre visível). */
  tomIcone?: string;
  /** Conteúdo à esquerda em vez do ícone (ex.: um chip de empresa). */
  inicio?: ReactNode;
}

const ATIVO_BASE = "border-[#4462ff] bg-[#4462ff]/[0.06] shadow-[0_0_0_3px_rgba(68,98,255,0.16)] dark:bg-[#4462ff]/15";

export function SeletorCartoes<T extends string>({
  valor, opcoes, aoMudar, rotuloId, rotulo, desativado, variante = "cartao", className, invalido, descritoPor,
}: {
  valor: T | "";
  opcoes: readonly OpcaoCartao<T>[];
  aoMudar: (v: T) => void;
  /** O id do rótulo visível (aria-labelledby); ou `rotulo` (aria-label). */
  rotuloId?: string;
  rotulo?: string;
  desativado?: boolean;
  variante?: "cartao" | "botao";
  className?: string;
  invalido?: boolean;
  descritoPor?: string;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const iAtual = opcoes.findIndex((o) => o.valor === valor);
  const iFoco = iAtual >= 0 ? iAtual : 0;

  const teclas = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const n = opcoes.length;
    let alvo = -1;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") alvo = (i + 1) % n;
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") alvo = (i - 1 + n) % n;
    else if (e.key === "Home") alvo = 0;
    else if (e.key === "End") alvo = n - 1;
    if (alvo < 0) return;
    e.preventDefault();
    aoMudar(opcoes[alvo]!.valor);
    refs.current[alvo]?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-labelledby={rotuloId}
      aria-label={rotuloId ? undefined : rotulo}
      aria-disabled={desativado || undefined}
      aria-invalid={invalido || undefined}
      aria-describedby={descritoPor}
      className={cn(variante === "cartao" ? "grid gap-3 sm:grid-cols-3" : "flex flex-wrap gap-2", className)}
    >
      {opcoes.map((o, i) => {
        const on = o.valor === valor;
        const Icone = o.icone;
        return (
          <button
            key={o.valor}
            ref={(el) => { refs.current[i] = el; }}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={i === iFoco ? 0 : -1}
            disabled={desativado}
            onClick={() => aoMudar(o.valor)}
            onKeyDown={(e) => teclas(e, i)}
            className={cn(
              "foc-opcao group relative text-left outline-none transition-[border-color,box-shadow,background-color,transform] duration-200",
              "focus-visible:ring-2 focus-visible:ring-[#4462ff] focus-visible:ring-offset-2 focus-visible:ring-offset-background",
              "disabled:cursor-not-allowed disabled:opacity-60",
              variante === "cartao"
                ? "flex min-h-[96px] flex-col gap-1.5 rounded-2xl border bg-card p-4 hover:-translate-y-0.5 hover:border-[#4462ff]/50 hover:shadow-md disabled:hover:translate-y-0"
                : "inline-flex min-h-[40px] items-center gap-2 rounded-xl border bg-card px-3.5 py-2 text-[13.5px] font-semibold hover:border-[#4462ff]/50",
              on && (o.tomAtivo ?? ATIVO_BASE),
            )}
          >
            {variante === "cartao" ? (
              <>
                <span className="flex items-center gap-2.5">
                  {o.inicio ?? (Icone ? (
                    <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-muted", o.tomIcone)} aria-hidden="true">
                      <Icone className="h-[18px] w-[18px]" />
                    </span>
                  ) : null)}
                  <span className="text-[14.5px] font-semibold leading-tight">{o.rotulo}</span>
                </span>
                {o.descricao ? <span className="text-[12.5px] leading-snug text-muted-foreground">{o.descricao}</span> : null}
                <span
                  className={cn(
                    "absolute right-3 top-3 grid h-5 w-5 place-items-center rounded-full border transition-colors",
                    on ? "border-transparent bg-[#4462ff] text-white" : "border-muted-foreground/30 text-transparent",
                  )}
                  aria-hidden="true"
                >
                  <Check className="h-3 w-3" strokeWidth={3} />
                </span>
              </>
            ) : (
              <>
                {o.inicio ?? (Icone ? <Icone className={cn("h-4 w-4 shrink-0", o.tomIcone)} aria-hidden="true" /> : null)}
                <span>{o.rotulo}</span>
                {o.descricao ? <span className="hidden text-[12px] font-normal text-muted-foreground sm:inline">· {o.descricao}</span> : null}
                {on ? <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={3} aria-hidden="true" /> : null}
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}
