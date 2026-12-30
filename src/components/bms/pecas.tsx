// BMG Services: as peças visuais comuns dos ecrãs (tabelas bmg_beta_*). 22/12/2026: a estética redonda (styles/tema-bmg-site.css):
// cartões brancos com sombra suave, botões em pastilha, um tom macio por serviço e movimento curto com mola.
import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { ArrowRight, Check, ChevronDown, ConciergeBell, Loader2, Sparkles, Wrench, type LucideIcon } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SERVICOS, type Servico } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { Predio } from "./Predio";

/** O atraso da entrada de um cartão numa lista (com a classe `bms-entra`). */
// eslint-disable-next-line react-refresh/only-export-components
export const ordem = (i: number) => ({ "--i": i }) as CSSProperties;

/** O cartão branco: sombra, nunca contorno. */
// eslint-disable-next-line react-refresh/only-export-components
export const CARTAO = "rounded-[1.75rem] bg-card text-card-foreground shadow-cartao";

export function Etiqueta({ children, className }: { children: ReactNode; className?: string }) {
  return <p className={cn("text-[13px] font-semibold text-muted-foreground", className)}>{children}</p>;
}

export function Cabecalho({ etiqueta, titulo, descricao, acoes, figura }: { etiqueta?: string; titulo: ReactNode; descricao?: ReactNode; acoes?: ReactNode; figura?: ReactNode }) {
  return (
    <header className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
      <div className="flex min-w-0 items-center gap-4">
        {figura}
        <div className="min-w-0 space-y-1">
          {etiqueta ? <Etiqueta>{etiqueta}</Etiqueta> : null}
          <h1 className="break-words text-3xl font-semibold leading-tight md:text-4xl">{titulo}</h1>
          {descricao ? <div className="max-w-2xl text-[15px] leading-relaxed text-muted-foreground">{descricao}</div> : null}
        </div>
      </div>
      {acoes ? <div className="flex flex-wrap gap-2">{acoes}</div> : null}
    </header>
  );
}

/** O botão principal: pastilha azul. A seta só quando o botão leva a outro sítio. */
export function BotaoPrincipal({ children, className, seta = false, ...props }: ButtonProps & { seta?: boolean }) {
  return (
    <Button {...props} className={cn("bms-mola h-11 gap-2 rounded-full px-5 text-[15px] font-bold", className)}>
      {seta ? <>{children}<ArrowRight className="h-4 w-4" aria-hidden="true" /></> : children}
    </Button>
  );
}

/** O botão secundário: a mesma pastilha, em azul muito claro. */
export function BotaoSecundario({ children, className, ...props }: ButtonProps) {
  return (
    <Button
      {...props}
      className={cn("bms-mola h-11 gap-2 rounded-full bg-secondary px-5 text-[15px] font-bold text-secondary-foreground shadow-none hover:bg-secondary/70", className)}
    >
      {children}
    </Button>
  );
}

/** Um botão discreto, só texto, para o que se usa pouco. */
export function BotaoLigeiro({ children, className, ...props }: ButtonProps) {
  return (
    <Button {...props} variant="ghost" className={cn("bms-mola h-11 gap-2 rounded-full px-4 text-[15px] font-semibold text-muted-foreground hover:bg-muted hover:text-foreground", className)}>
      {children}
    </Button>
  );
}

/** Um visto grande para uma escolha de sim ou não, com o que ela pesa à direita. */
export function Tique({ ligado, aoMudar, titulo, ajuda, peso }: { ligado: boolean; aoMudar: (v: boolean) => void; titulo: string; ajuda?: ReactNode; peso?: ReactNode }) {
  return (
    <button type="button" role="switch" aria-checked={ligado} aria-label={titulo} onClick={() => aoMudar(!ligado)} className="bms-mola flex min-h-16 w-full items-center gap-3 rounded-3xl bg-[hsl(var(--cartao-dentro))] px-4 py-3 text-left">
      <span aria-hidden="true" className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-full", ligado ? "bg-primary text-primary-foreground" : "bg-muted")}>{ligado ? <Check className="bms-salta h-4 w-4" /> : null}</span>
      <span className="min-w-0 flex-1"><span className="block text-[15px] font-bold leading-snug">{titulo}</span>{ajuda ? <span className="block text-sm leading-snug text-muted-foreground">{ajuda}</span> : null}</span>
      {peso ? <span className={cn("shrink-0 text-right text-sm font-bold tabular-nums", !ligado && "text-muted-foreground")}>{peso}</span> : null}
    </button>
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
    <div role="alert" className="rounded-3xl bg-[hsl(var(--bms-rosa))] p-4 text-sm font-medium text-[hsl(var(--bms-rosa-t))]">
      Não foi possível ler os dados. {msg}
    </div>
  );
}

export function Vazio({ titulo, texto, acao }: { titulo: string; texto?: ReactNode; acao?: ReactNode }) {
  return (
    <div className={cn(CARTAO, "bms-entra flex flex-col items-center gap-3 px-6 py-10 text-center")}>
      <Predio semente={titulo} humor="dorme" className="h-24" />
      <h2 className="text-xl font-semibold">{titulo}</h2>
      {texto ? <p className="max-w-md text-[15px] leading-relaxed text-muted-foreground">{texto}</p> : null}
      {acao}
    </div>
  );
}

export function Campo({ id, rotulo, ajuda, children, className }: { id: string; rotulo: string; ajuda?: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("space-y-1.5", className)}>
      <Label htmlFor={id} className="pl-1 text-sm font-semibold text-foreground">
        {rotulo}
      </Label>
      {children}
      {ajuda ? <p className="pl-1 text-xs text-muted-foreground">{ajuda}</p> : null}
    </div>
  );
}

export type Tom = "neutro" | "azul" | "alerta" | "ok" | "aviso" | "menta" | "pessego" | "lilas";
// eslint-disable-next-line react-refresh/only-export-components
export const TOM: Record<Tom, string> = {
  neutro: "bg-muted text-foreground",
  azul: "bg-secondary text-secondary-foreground",
  alerta: "bg-[hsl(var(--bms-rosa))] text-[hsl(var(--bms-rosa-t))]",
  ok: "bg-[hsl(var(--bms-menta))] text-[hsl(var(--bms-menta-t))]",
  aviso: "bg-[hsl(var(--bms-sol))] text-[hsl(var(--bms-sol-t))]",
  menta: "bg-[hsl(var(--bms-menta))] text-[hsl(var(--bms-menta-t))]",
  pessego: "bg-[hsl(var(--bms-pessego))] text-[hsl(var(--bms-pessego-t))]",
  lilas: "bg-[hsl(var(--bms-lilas))] text-[hsl(var(--bms-lilas-t))]",
};

export function Chip({ children, tom = "neutro" }: { children: ReactNode; tom?: Tom }) {
  return <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold leading-none", TOM[tom])}>{children}</span>;
}

// eslint-disable-next-line react-refresh/only-export-components
export const ASPETO_SERVICO: Record<Servico, { tom: Tom; Icone: LucideIcon }> = {
  limpeza: { tom: "menta", Icone: Sparkles },
  manutencao: { tom: "pessego", Icone: Wrench },
  concierge: { tom: "lilas", Icone: ConciergeBell },
};

/** O serviço, sempre com a mesma cor e o mesmo ícone. `curto` mostra só o ícone (o nome fica para o leitor de ecrã e ao passar o rato). */
export function ChipServico({ servico, curto }: { servico: Servico; curto?: boolean }) {
  const a = ASPETO_SERVICO[servico];
  const nome = SERVICOS.find((s) => s.id === servico)?.nome ?? servico;
  if (!a) return <Chip>{nome}</Chip>;
  return curto ? (
    <span title={nome} className={cn("grid h-7 w-7 place-items-center rounded-full", TOM[a.tom])}>
      <a.Icone className="h-3.5 w-3.5" aria-hidden="true" />
      <span className="sr-only">{nome}</span>
    </span>
  ) : (
    <Chip tom={a.tom}><a.Icone className="h-3 w-3" aria-hidden="true" />{nome}</Chip>
  );
}

/** Dados «rótulo: valor» em caixinhas. */
export function Dados({ linhas }: { linhas: { rotulo: string; valor: ReactNode }[] }) {
  return (
    <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
      {linhas.map((l) => (
        <div key={l.rotulo} className="rounded-2xl bg-[hsl(var(--cartao-dentro))] px-4 py-3">
          <dt className="text-[13px] font-semibold text-muted-foreground">{l.rotulo}</dt>
          <dd className="mt-0.5 break-words text-[15px] font-medium">{l.valor || <span className="text-muted-foreground">—</span>}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Põe por baixo do escolhido uma pastilha que desliza até ele. `alvo` é o seletor do escolhido dentro da caixa. */
function useDeslizante(valor: string, alvo: string) {
  const caixa = useRef<HTMLDivElement>(null);
  const [p, setP] = useState<{ x: number; w: number } | null>(null);
  useLayoutEffect(() => {
    const c = caixa.current;
    if (!c) return;
    const medir = () => {
      const a = c.querySelector<HTMLElement>(alvo);
      setP(a ? { x: a.offsetLeft, w: a.offsetWidth } : null);
    };
    medir();
    // só dentro da caixa: com scrollIntoView, uma caixa a meio da página fazia a página abrir já lá em baixo
    const a = c.querySelector<HTMLElement>(alvo);
    if (a) { if (a.offsetLeft < c.scrollLeft) c.scrollLeft = a.offsetLeft; else if (a.offsetLeft + a.offsetWidth > c.scrollLeft + c.clientWidth) c.scrollLeft = a.offsetLeft + a.offsetWidth - c.clientWidth; }
    if (typeof ResizeObserver === "undefined") return;
    const o = new ResizeObserver(medir);
    o.observe(c);
    for (const f of c.children) o.observe(f);
    return () => o.disconnect();
  }, [valor, alvo]);
  const pastilha = p ? (
    <span aria-hidden="true" className="absolute inset-y-1 left-0 rounded-full bg-primary bms-desliza" style={{ width: p.w, transform: `translateX(${p.x}px)` }} />
  ) : null;
  return { caixa, pastilha };
}

const CAIXA_PASTILHAS = "relative flex h-auto w-full max-w-full justify-start gap-0 overflow-x-auto rounded-full bg-card p-1 shadow-cartao [scrollbar-width:none] sm:w-fit";

/** Os separadores de uma ficha (dentro de <Tabs>). */
export function Separadores({ valor, itens }: { valor: string; itens: readonly { v: string; t: ReactNode }[] }) {
  const { caixa, pastilha } = useDeslizante(`${valor}|${itens.map((i) => i.v).join()}`, "[data-state=active]");
  return (
    <TabsList ref={caixa} className={CAIXA_PASTILHAS}>
      {pastilha}
      {itens.map((x) => (
        <TabsTrigger
          key={x.v}
          value={x.v}
          className="relative z-10 min-h-11 flex-1 shrink-0 rounded-full bg-transparent px-3.5 text-[15px] font-bold text-muted-foreground transition-colors duration-300 data-[state=active]:bg-transparent data-[state=active]:text-primary-foreground data-[state=active]:shadow-none sm:px-5"
        >
          {x.t}
        </TabsTrigger>
      ))}
    </TabsList>
  );
}

/** Escolher um de poucos (filtros e passos), com a contagem de cada um. */
export function Pastilhas<T extends string>({ rotulo, valor, opcoes, aoMudar, className }: {
  rotulo: string; valor: T; opcoes: readonly { id: NoInfer<T>; nome: string; n?: number }[]; aoMudar: (v: NoInfer<T>) => void; className?: string;
}) {
  const { caixa, pastilha } = useDeslizante(`${valor}|${opcoes.map((o) => o.n ?? "").join()}`, "[aria-pressed=true]");
  return (
    <div ref={caixa} role="group" aria-label={rotulo} className={cn(CAIXA_PASTILHAS, className)}>
      {pastilha}
      {opcoes.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={o.id === valor}
          onClick={() => aoMudar(o.id)}
          className={cn("relative z-10 min-h-11 flex-1 shrink-0 whitespace-nowrap rounded-full px-3.5 text-[15px] font-bold transition-colors duration-300 sm:px-4", o.id === valor ? "text-primary-foreground" : "text-muted-foreground hover:text-foreground")}
        >
          {o.nome}
          {o.n != null ? <span className="ml-1.5 tabular-nums opacity-80">{o.n}</span> : null}
        </button>
      ))}
    </div>
  );
}

/** Escolher tocando em cartões, com ícone (tipo de ativo, serviços). Aceita uma ou várias escolhas. */
export function EscolhaCartoes<T extends string>({ rotulo, opcoes, escolhido, aoTocar, disabled }: {
  rotulo: string; opcoes: readonly { id: NoInfer<T>; nome: string; Icone: LucideIcon; tom: Tom }[]; escolhido: (id: T) => boolean; aoTocar: (id: T) => void; disabled?: boolean;
}) {
  return (
    <div role="group" aria-label={rotulo} className="grid grid-cols-3 gap-2">
      {opcoes.map(({ id, nome, Icone, tom }) => {
        const sim = escolhido(id);
        return (
          <button
            key={id}
            type="button"
            aria-pressed={sim}
            disabled={disabled}
            onClick={() => aoTocar(id)}
            className={cn("bms-mola flex min-h-[5.5rem] min-w-0 flex-col items-center justify-center gap-2 rounded-3xl px-1 text-sm font-bold disabled:opacity-60", sim ? cn(TOM[tom], "ring-[3px] ring-primary") : "bg-[hsl(var(--cartao-dentro))] text-muted-foreground hover:text-foreground")}
          >
            <span className={cn("grid h-9 w-9 place-items-center rounded-full", TOM[tom])}><Icone className="h-[18px] w-[18px]" aria-hidden="true" /></span>
            <span className="max-w-full truncate">{nome}</span>
          </button>
        );
      })}
    </div>
  );
}

/** O que raramente se preenche fica fechado. */
export function MaisDetalhes({ children, rotulo = "Mais detalhes", aberto, aoMudar }: { children: ReactNode; rotulo?: string; aberto: boolean; aoMudar: (v: boolean) => void }) {
  const id = useId();
  return (
    <div className="space-y-4">
      <button type="button" aria-expanded={aberto} aria-controls={id} onClick={() => aoMudar(!aberto)} className="bms-mola flex min-h-11 items-center gap-2 rounded-full bg-[hsl(var(--cartao-dentro))] px-4 text-sm font-bold text-muted-foreground hover:text-foreground">
        <ChevronDown className={cn("h-4 w-4 motion-safe:transition-transform motion-safe:duration-300", aberto && "rotate-180")} aria-hidden="true" />
        {rotulo}
      </button>
      <div id={id} hidden={!aberto} className={cn(aberto && "bms-entra space-y-4")}>{aberto ? children : null}</div>
    </div>
  );
}

/** Os painéis que entram pelo lado direito: no telemóvel ocupam o ecrã todo. */
// eslint-disable-next-line react-refresh/only-export-components
export const PAINEL = "bms-painel w-full overflow-y-auto border-0 p-5 sm:max-w-xl sm:rounded-l-[2rem] sm:p-7 [&>button]:right-3 [&>button]:top-3 [&>button]:grid [&>button]:h-11 [&>button]:w-11 [&>button]:place-items-center [&>button]:rounded-full";
