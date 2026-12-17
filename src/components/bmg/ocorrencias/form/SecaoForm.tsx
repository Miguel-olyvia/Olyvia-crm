// BMG-Services (fase 1): as peças de estrutura do formulário da ocorrência, reutilizáveis para as secções e campos que vierem na
// fase 2 (quem reportou, data de deteção, categoria, impacto, acesso, fotografias): basta acrescentar um <CampoForm> na secção certa.
//  - <SecaoForm>: a secção numerada («1 · O que se passa»), com o título ligado por aria-labelledby;
//  - <CampoForm>: rótulo, controlo, ajuda, contador e erro ligados por aria (aria-invalid + aria-describedby; o erro é role=alert);
//  - <RotuloGrupo>: o rótulo de um grupo de cartões/botões (radiogroup), com o id para aria-labelledby.
import { useId, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { CircleAlert } from "lucide-react";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export function SecaoForm({ numero, titulo, texto, icone: Icone, children, className, ancora }: {
  numero: number;
  /** O id da secção (para os atalhos do cabeçalho). */
  ancora?: string;
  titulo: string;
  texto?: ReactNode;
  icone?: LucideIcon;
  children: ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <section id={ancora} aria-labelledby={id} className={cn("foc-secao", className)}>
      <header className="mb-4 flex items-start gap-3">
        <span className="foc-secao-n" aria-hidden="true">{numero}</span>
        <div className="min-w-0 flex-1">
          <h3 id={id} className="flex items-center gap-2 text-[15.5px] font-semibold leading-tight tracking-tight">
            <span className="sr-only">{numero} · </span>{titulo}
            {Icone ? <Icone className="h-4 w-4 text-[#4462ff]" aria-hidden="true" /> : null}
          </h3>
          {texto ? <p className="mt-0.5 text-[13px] text-muted-foreground">{texto}</p> : null}
        </div>
      </header>
      <div className="grid gap-5">{children}</div>
    </section>
  );
}

export interface PropsControlo {
  id: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string;
}

export function CampoForm({ rotulo, erro, ajuda, contador, extra, className, children }: {
  rotulo: string;
  erro?: string;
  ajuda?: ReactNode;
  /** «12/200»: o número escrito e o máximo. */
  contador?: { n: number; max: number };
  /** Algo à direita do rótulo (ex.: «limite: amanhã às 14:00»). */
  extra?: ReactNode;
  className?: string;
  children: (p: PropsControlo) => ReactNode;
}) {
  const id = useId(), idAjuda = `${id}-ajuda`, idErro = `${id}-erro`, idCont = `${id}-cont`;
  const desc = [erro ? idErro : null, ajuda ? idAjuda : null, contador ? idCont : null].filter(Boolean).join(" ") || undefined;
  const perto = contador ? contador.n >= contador.max * 0.9 : false;
  return (
    <div className={cn("space-y-1.5", className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <Label htmlFor={id} className="text-[13px] font-semibold">{rotulo}</Label>
        {extra}
      </div>
      {children({ id, "aria-invalid": erro ? true : undefined, "aria-describedby": desc })}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          {erro ? (
            <p id={idErro} role="alert" className="flex items-center gap-1.5 text-[13px] font-medium text-destructive">
              <CircleAlert className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{erro}
            </p>
          ) : null}
          {ajuda ? <p id={idAjuda} className="text-xs text-muted-foreground">{ajuda}</p> : null}
        </div>
        {contador ? (
          <p id={idCont} className={cn("shrink-0 text-[11.5px] tabular-nums text-muted-foreground", perto && "font-semibold text-amber-700 dark:text-warning")}>
            <span className="sr-only">Caracteres: </span>{contador.n}/{contador.max}
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** O rótulo de um grupo (radiogroup): devolve o id para o aria-labelledby. */
export function RotuloGrupo({ id, children, extra }: { id: string; children: ReactNode; extra?: ReactNode }) {
  return (
    <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <p id={id} className="text-[13px] font-semibold leading-none">{children}</p>
      {extra}
    </div>
  );
}
