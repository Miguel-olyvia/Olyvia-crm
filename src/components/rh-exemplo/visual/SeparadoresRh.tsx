/**
 * Os separadores em pílula do novo aspeto do RH, por cima de `ui/tabs` (que não se altera): só classes. A barra é um cartão
 * branco arredondado; o separador ativo leva o gradiente da marca. Setas, Home e End vêm do Radix, como antes.
 *
 * O contador segue o mesmo padrão das abas sublinhadas (`ficha-comum/AbasSublinhadas`): a pastilha é só para a vista
 * (`aria-hidden`) e o leitor de ecrã ouve o número em texto, por isso o nome acessível de cada separador não muda.
 *
 * QUANDO NÃO CABE (telemóvel)
 * ---------------------------
 * A barra desliza na horizontal. Para se perceber que há mais separadores, a margem do lado que ainda tem conteúdo
 * esbate-se (máscara), e o esbatido sai quando se chega ao fim. Só aspeto: o tablist, as setas e o foco não mudam.
 */
import { useEffect, useRef, useState, type ComponentPropsWithoutRef } from "react";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

/** Que margens têm conteúdo escondido (para o esbatido). */
type Transbordo = "nenhum" | "direita" | "esquerda" | "ambos";

const MASCARA: Record<Transbordo, string | undefined> = {
  nenhum: undefined,
  // Só abaixo de md: no computador a barra fica com o aspeto de sempre.
  direita: "max-md:[mask-image:linear-gradient(to_right,#000_calc(100%-2.5rem),transparent)]",
  esquerda: "max-md:[mask-image:linear-gradient(to_left,#000_calc(100%-2.5rem),transparent)]",
  ambos: "max-md:[mask-image:linear-gradient(to_right,transparent,#000_2.5rem,#000_calc(100%-2.5rem),transparent)]",
};

function useTransbordo() {
  const ref = useRef<HTMLDivElement>(null);
  const [transbordo, setTransbordo] = useState<Transbordo>("nenhum");
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const medir = () => {
      const resto = el.scrollWidth - el.clientWidth;
      if (resto <= 1) return setTransbordo("nenhum");
      const aEsquerda = el.scrollLeft > 1;
      const aDireita = el.scrollLeft < resto - 1;
      setTransbordo(aEsquerda && aDireita ? "ambos" : aDireita ? "direita" : aEsquerda ? "esquerda" : "nenhum");
    };
    medir();
    el.addEventListener("scroll", medir, { passive: true });
    // jsdom e browsers antigos não têm ResizeObserver: aí mede-se só no scroll e ao montar.
    const observador = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(medir);
    observador?.observe(el);
    // Os separadores também: um contador que chega depois alarga a barra sem mudar o tamanho da caixa.
    for (const filho of Array.from(el.children)) observador?.observe(filho);
    // Separadores que entram (ou saem) depois -- ex.: permissões que chegam tarde em ListaAbasAssiduidade: mede-se de novo
    // e os novos passam a ser observados.
    const mutacoes =
      typeof MutationObserver === "undefined"
        ? null
        : new MutationObserver((registos) => {
            for (const registo of registos) {
              for (const novo of Array.from(registo.addedNodes)) {
                if (novo instanceof Element) observador?.observe(novo);
              }
            }
            medir();
          });
    mutacoes?.observe(el, { childList: true });
    return () => {
      el.removeEventListener("scroll", medir);
      observador?.disconnect();
      mutacoes?.disconnect();
    };
  }, []);
  return { ref, transbordo };
}

export function ListaSeparadoresRh({ className, ...props }: ComponentPropsWithoutRef<typeof TabsList>) {
  const { ref, transbordo } = useTransbordo();
  return (
    <TabsList
      ref={ref}
      data-transbordo={transbordo}
      className={cn(
        "relative flex h-auto w-full max-w-full flex-nowrap justify-start gap-1 overflow-x-auto rounded-2xl cartao p-[5px] text-foreground/80 shadow-[0_1px_2px_hsl(var(--primary)/0.06)] sm:w-fit",
        // `relative`: o texto só para leitores de ecrã (absoluto) fica dentro da barra e não alarga a página no telemóvel.
        // O separador focado pelo teclado não fica debaixo do esbatido (scroll-padding de 2,5 rem, só no telemóvel).
        "max-md:scroll-px-10",
        MASCARA[transbordo],
        className,
      )}
      {...props}
    />
  );
}

interface SeparadorRhProps extends Omit<ComponentPropsWithoutRef<typeof TabsTrigger>, "children"> {
  rotulo: string;
  contador?: number;
  /** O que o leitor de ecrã ouve a seguir ao nome (por omissão, vírgula e o número); só com `contador`. */
  contadorLeitor?: string;
}

/** As classes de um separador em pílula (para quem precisa de um `TabsTrigger` com conteúdo próprio). */
export const CLASSE_SEPARADOR_RH = cn(
  "group min-h-[42px] shrink-0 gap-2 rounded-xl px-[18px] py-2 text-sm font-semibold text-foreground/75 shadow-none",
  "transition-all duration-200 hover:bg-muted hover:text-foreground motion-reduce:transition-none",
  "focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
  "data-[state=active]:bg-[image:var(--gradient-primary)]",
  "data-[state=active]:text-white data-[state=active]:shadow-[0_6px_18px_hsl(var(--primary)/0.3)]",
);

/** A pastilha do contador dentro de um separador em pílula. */
export const CLASSE_CONTADOR_RH =
  "rounded-full bg-accent/10 px-2 py-0.5 text-[11px] font-bold tabular-nums text-pink-700 group-data-[state=active]:bg-white/25 group-data-[state=active]:text-white dark:text-pink-300";

export function SeparadorRh({ rotulo, contador, contadorLeitor, className, ...props }: SeparadorRhProps) {
  return (
    <TabsTrigger
      className={cn(CLASSE_SEPARADOR_RH, className)}
      {...props}
    >
      {rotulo}
      {contador !== undefined && (
        <>
          <span
            aria-hidden="true"
            className={CLASSE_CONTADOR_RH}
          >
            {contador}
          </span>
          <span className="sr-only">{contadorLeitor ?? `, ${contador}`}</span>
        </>
      )}
    </TabsTrigger>
  );
}
