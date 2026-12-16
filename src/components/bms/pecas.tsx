// BMLar Beta: as peças visuais comuns dos ecrãs do BMLar Beta (tabelas bmg_beta_*), na estética do site da BMG (especificação, secção 19): cantos retos, linhas de
// 1 px, sem sombras, etiquetas em maiúsculas espaçadas, títulos em Jost, botão principal azul com seta. O tema (cores, letras, raio 0)
// vem de styles/tema-bmg.css com a classe `tema-bmg-site` no <html>.
import type { ReactNode } from "react";
import { ArrowRight, Loader2 } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

export function Etiqueta({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("text-[11px] font-semibold uppercase tracking-[0.22em] text-muted-foreground", className)}>{children}</p>;
}

export function Cabecalho({ etiqueta, titulo, descricao, acoes }: { etiqueta: string; titulo: ReactNode; descricao?: ReactNode; acoes?: ReactNode }) {
  return (
    <header className="flex flex-col gap-4 border-b border-border pb-6 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0 space-y-2">
        <Etiqueta>{etiqueta}</Etiqueta>
        <h1 className="break-words text-3xl font-semibold leading-tight md:text-4xl">{titulo}</h1>
        {descricao ? <div className="max-w-2xl text-[15px] leading-relaxed text-muted-foreground">{descricao}</div> : null}
      </div>
      {acoes ? <div className="flex flex-wrap gap-2">{acoes}</div> : null}
    </header>
  );
}

/** Botão principal do site: azul, maiúsculas espaçadas e a seta «→». */
export function BotaoPrincipal({ children, className, seta = true, ...props }: ButtonProps & { seta?: boolean }) {
  return (
    <Button {...props} className={cn("h-11 gap-2 rounded-none px-5 text-xs font-semibold uppercase tracking-[0.18em]", className)}>
      {children}
      {seta ? <ArrowRight className="h-4 w-4" aria-hidden="true" /> : null}
    </Button>
  );
}

/** Botão secundário do site: preto, maiúsculas. */
export function BotaoSecundario({ children, className, ...props }: ButtonProps) {
  return (
    <Button
      {...props}
      className={cn("h-11 rounded-none bg-foreground px-5 text-xs font-semibold uppercase tracking-[0.18em] text-background hover:bg-foreground/85", className)}
    >
      {children}
    </Button>
  );
}

export function Carregando({ texto = "A carregar…" }: { texto?: string }) {
  return (
    <p role="status" className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      {texto}
    </p>
  );
}

export function ErroLeitura({ erro }: { erro: unknown }) {
  const msg = (erro as { message?: string } | null)?.message ?? "Erro desconhecido.";
  return (
    <div role="alert" className="border border-destructive/40 bg-destructive/5 p-4 text-sm text-destructive">
      Não foi possível ler os dados. {msg}
    </div>
  );
}

export function Vazio({ titulo, texto, acao }: { titulo: string; texto?: ReactNode; acao?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-3 border border-dashed border-border bg-card p-8">
      <h2 className="text-xl font-semibold">{titulo}</h2>
      {texto ? <p className="max-w-xl text-sm leading-relaxed text-muted-foreground">{texto}</p> : null}
      {acao}
    </div>
  );
}

export function Campo({ id, rotulo, ajuda, children, className }: { id: string; rotulo: string; ajuda?: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={id} className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
        {rotulo}
      </Label>
      {children}
      {ajuda ? <p className="text-xs text-muted-foreground">{ajuda}</p> : null}
    </div>
  );
}

export function Chip({ children, tom = "neutro" }: { children: ReactNode; tom?: "neutro" | "azul" | "alerta" | "ok" | "aviso" }) {
  const cores = {
    neutro: "border-border text-foreground",
    azul: "border-primary/40 text-primary",
    alerta: "border-destructive/50 text-destructive",
    ok: "border-success/50 text-success",
    aviso: "border-warning/60 text-warning-text",
  } as const;
  return <span className={cn("inline-flex items-center border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-[0.12em]", cores[tom])}>{children}</span>;
}

/** Bloco de dados «rótulo: valor» em grelha, separados por linhas de 1 px. */
export function Dados({ linhas }: { linhas: { rotulo: string; valor: ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-1 border-t border-border sm:grid-cols-2">
      {linhas.map((l) => (
        <div key={l.rotulo} className="border-b border-border py-3 sm:odd:border-r sm:odd:pr-4 sm:even:pl-4">
          <dt className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">{l.rotulo}</dt>
          <dd className="mt-1 break-words text-[15px]">{l.valor || <span className="text-muted-foreground">—</span>}</dd>
        </div>
      ))}
    </dl>
  );
}
