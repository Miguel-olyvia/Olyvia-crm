/**
 * A faixa de progresso da admissão no aspeto novo da ficha (o «stepper» do protótipo): um círculo por passo ligado por uma
 * linha, o nome do passo e, por baixo, a situação em texto. Só apresentação: quem a usa (o wrapper
 * `hooks/FaixaProgressoAdmissaoDaFicha`) dá os passos e a situação de cada um, calculados EXATAMENTE como na faixa do RH
 * (`PASSOS_FAIXA`, `passoDaFaixa`, chaves `rhAdm.faixa.*`). A mesma semântica: lista ordenada com o mesmo nome,
 * `aria-current="step"` no atual, e a situação dita em texto (nunca só a cor).
 */
import { Check, X } from "lucide-react";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { CARTAO, GRADIENTE } from "./estilos";

export type SituacaoPasso = "feito" | "atual" | "falta" | "rejeitado";

export interface PassoAdmissaoRh {
  /** O passo (`convite`, `ficha`, …): a chave `rhAdm.faixa.<nome>`. */
  nome: string;
  situacao: SituacaoPasso;
}

export function PassosAdmissaoRh({ passos, className }: { passos: readonly PassoAdmissaoRh[]; className?: string }) {
  const { t } = useTranslation();
  const ultimo = passos.length - 1;
  return (
    <div className={cn(CARTAO, "overflow-x-auto px-5 py-4", className)}>
      <ol aria-label={t("rhAdm.faixa.rotulo")} className="grid min-w-[520px] grid-cols-6">
        {passos.map(({ nome, situacao }, i) => {
          const feito = situacao === "feito";
          const parouAqui = situacao === "rejeitado";
          const eAtual = situacao === "atual" || parouAqui;
          return (
            <li key={nome} aria-current={eAtual ? "step" : undefined} className="flex min-w-0 flex-col gap-2 pr-2">
              <span aria-hidden="true" className="flex items-center">
                <span
                  className={cn(
                    "flex size-7 shrink-0 items-center justify-center rounded-full",
                    feito && "bg-emerald-500 text-white dark:bg-emerald-500",
                    eAtual && !parouAqui && cn(GRADIENTE, "shadow-[0_0_0_5px_hsl(340_82%_52%/0.15)]"),
                    parouAqui && "bg-destructive text-destructive-foreground",
                    !feito && !eAtual && "border-2 border-dashed border-border",
                  )}
                >
                  {feito && <Check className="size-3.5" strokeWidth={3} />}
                  {parouAqui && <X className="size-3.5" strokeWidth={3} />}
                </span>
                {i !== ultimo && (
                  <span className={cn("ml-2 h-[3px] flex-1 rounded-full", feito ? "bg-emerald-500" : "bg-border")} />
                )}
              </span>
              <span className={cn("text-[13px] leading-tight", eAtual ? "font-bold text-foreground" : "font-semibold text-foreground/85")}>
                {t(`rhAdm.faixa.${nome}`)}
              </span>
              <span
                className={cn(
                  "text-xs font-semibold",
                  parouAqui
                    ? "text-destructive"
                    : feito
                      ? "text-emerald-700 dark:text-emerald-400"
                      : eAtual
                        ? "text-pink-700 dark:text-pink-300"
                        : "text-muted-foreground",
                )}
              >
                <span className="sr-only"> — </span>
                {t(`rhAdm.faixa.${situacao}`)}
              </span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
