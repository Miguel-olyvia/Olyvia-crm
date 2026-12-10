// As abas sublinhadas do painel "Nova pessoa": o aspeto das abas das fichas (classes de ficha-comum, por cima de `ui/tabs`)
// e, em cada uma, o aviso de erros em ícone e texto, nunca só a cor.
// Novo aspeto (lote 1): passos numerados em pílula; o número é só visual (CSS + `aria-hidden`): o texto e o nome acessível não mudam.
import type { ComponentPropsWithoutRef } from "react";
import { AlertCircle } from "lucide-react";
import { useTranslation } from "@/hooks/useTranslation";
import { cn } from "@/lib/utils";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";

export { Tabs, TabsContent } from "@/components/ui/tabs";

export function ListaAbasNova({ className, ...props }: ComponentPropsWithoutRef<typeof TabsList>) {
  return (
    <TabsList
      className={cn(
        "flex h-auto w-full justify-start gap-1 overflow-x-auto rounded-none border-b border-border bg-card px-5 py-2.5 text-muted-foreground",
        className,
      )}
      {...props}
    />
  );
}

interface AbaComErrosProps extends Omit<ComponentPropsWithoutRef<typeof TabsTrigger>, "children"> {
  rotulo: string;
  /** Quantos campos desta aba têm erro; 0 não mostra nada. */
  erros: number;
  /** O número do passo (só visual). */
  passo?: number;
}

export function AbaComErros({ rotulo, erros, passo, className, ...props }: AbaComErrosProps) {
  const { t } = useTranslation();
  return (
    <TabsTrigger
      className={cn(
        "group min-h-10 shrink-0 gap-2 whitespace-nowrap rounded-[10px] px-3 py-2 text-[13px] font-semibold text-muted-foreground shadow-none",
        "transition-colors duration-150 hover:bg-muted hover:text-foreground motion-reduce:transition-none",
        "focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-transparent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:ring-offset-0",
        "data-[state=active]:bg-primary/10 data-[state=active]:text-violet-700 data-[state=active]:shadow-none dark:data-[state=active]:bg-primary/20 dark:data-[state=active]:text-violet-300",
        className,
      )}
      {...props}
    >
      {passo !== undefined && (
        // O número vem por CSS (`content: attr(data-passo)`): não entra no texto da aba nem no nome acessível.
        <span
          aria-hidden="true" data-passo={passo}
          className="flex size-[22px] shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-bold text-muted-foreground before:content-[attr(data-passo)] group-data-[state=active]:bg-[image:var(--gradient-primary)] group-data-[state=active]:text-white"
        />
      )}
      {rotulo}
      {erros > 0 && (
        <>
          <span aria-hidden="true" className="inline-flex items-center gap-1 rounded-full bg-destructive/10 px-2 py-0.5 text-xs font-medium tabular-nums text-destructive">
            <AlertCircle className="h-3.5 w-3.5" />
            {erros}
          </span>
          <span className="sr-only">{t("rhForm.nova.tabs.errosN", { n: erros })}</span>
        </>
      )}
    </TabsTrigger>
  );
}
