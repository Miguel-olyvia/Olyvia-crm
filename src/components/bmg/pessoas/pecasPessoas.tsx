// BMG-Services (CRM → Pessoas, redesenho 22/12): as peças pequenas do ecrã «Pessoas» — o painel que desdobra (filtros, vistas, «i»),
// o menu «…» (com setas, Esc e clique fora), a pílula da temperatura, o «agora» vivo, o ecrã largo/estreito, o id do utilizador
// (para as vistas guardadas) e o «Copiar». Sem Radix aqui: o menu e o painel são simples, testáveis com clique e acessíveis
// (aria-expanded, aria-controls, foco no primeiro item ao abrir e de volta ao botão ao fechar).
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Info, MoreHorizontal } from "lucide-react";
import { toast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { rotuloTemperatura, type Temperatura } from "./aContactar";

/* ------------------------------------------------------------------ painel que desdobra ------------------------------------------------------------------ */

const FOCAVEIS = 'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function Desdobravel({ gatilho, rotuloGatilho, rotuloPainel, children, tipo = "dialog", alinhar = "inicio", className, gatilhoClassName, painelClassName }: {
  /** O conteúdo visível do botão. */
  gatilho: ReactNode;
  /** O nome acessível do botão (se o conteúdo visível não chegar). */
  rotuloGatilho?: string;
  /** O nome acessível do painel. */
  rotuloPainel: string;
  children: (fechar: () => void) => ReactNode;
  /** «menu»: itens com role=menuitem e setas; «dialog»: um painel com controlos. */
  tipo?: "menu" | "dialog";
  alinhar?: "inicio" | "fim";
  className?: string;
  gatilhoClassName?: string;
  painelClassName?: string;
}) {
  const [aberto, setAberto] = useState(false);
  const id = useId();
  const raiz = useRef<HTMLSpanElement>(null);
  const botao = useRef<HTMLButtonElement>(null);
  const painel = useRef<HTMLDivElement>(null);
  const fechar = (devolverFoco = true) => { setAberto(false); if (devolverFoco) botao.current?.focus(); };

  useEffect(() => {
    if (!aberto) return;
    const primeiro = tipo === "menu"
      ? painel.current?.querySelector<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])')
      : painel.current?.querySelector<HTMLElement>(FOCAVEIS);
    primeiro?.focus();
    const fora = (e: MouseEvent | TouchEvent) => { if (raiz.current && !raiz.current.contains(e.target as Node)) setAberto(false); };
    document.addEventListener("mousedown", fora);
    document.addEventListener("touchstart", fora);
    return () => { document.removeEventListener("mousedown", fora); document.removeEventListener("touchstart", fora); };
  }, [aberto, tipo]);

  const teclas = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); fechar(); return; }
    if (tipo !== "menu" || !["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    const itens = [...(painel.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])];
    if (!itens.length) return;
    e.preventDefault();
    const i = itens.indexOf(document.activeElement as HTMLElement);
    const n = e.key === "Home" ? 0 : e.key === "End" ? itens.length - 1 : e.key === "ArrowDown" ? (i + 1) % itens.length : (i - 1 + itens.length) % itens.length;
    itens[n]?.focus();
  };

  return (
    <span ref={raiz} className={cn("relative inline-flex", className)}>
      <button ref={botao} type="button" aria-expanded={aberto} aria-controls={aberto ? id : undefined} aria-haspopup={tipo === "menu" ? "menu" : "dialog"}
        aria-label={rotuloGatilho} onClick={() => setAberto((x) => !x)}
        onKeyDown={(e) => { if (tipo === "menu" && e.key === "ArrowDown" && !aberto) { e.preventDefault(); setAberto(true); } }}
        className={gatilhoClassName}>
        {gatilho}
      </button>
      {aberto ? (
        <div ref={painel} id={id} role={tipo} aria-label={rotuloPainel} onKeyDown={teclas}
          className={cn("absolute top-full z-50 mt-1.5 min-w-[220px] rounded-xl border border-[var(--bmg-line2,hsl(var(--border)))] bg-popover p-1.5 text-popover-foreground shadow-lg",
            alinhar === "fim" ? "right-0" : "left-0", painelClassName)}>
          {children(() => fechar())}
        </div>
      ) : null}
    </span>
  );
}

/** Um item do menu «…». `desativado` com texto: lê-se mas não faz nada (ex.: porque não se pode desligar aqui). */
export function ItemMenu({ children, aoClicar, destrutivo, desativado, separadoAcima }: {
  children: ReactNode; aoClicar?: () => void; destrutivo?: boolean; desativado?: boolean; separadoAcima?: boolean;
}) {
  return (
    <>
      {separadoAcima ? <div role="separator" className="my-1 h-px bg-[var(--bmg-line2,hsl(var(--border)))]" /> : null}
      <button type="button" role="menuitem" tabIndex={-1} aria-disabled={desativado || undefined}
        onClick={desativado ? undefined : aoClicar}
        className={cn("flex min-h-11 w-full items-center gap-2 rounded-lg px-3 text-left text-sm",
          desativado ? "cursor-default text-muted-foreground" : "hover:bg-muted focus-visible:bg-muted",
          destrutivo && !desativado && "text-destructive")}>
        {children}
      </button>
    </>
  );
}

/** O botão «…» (44×44) com o menu. Sem itens, não aparece. */
export function MenuMais({ rotulo, children, alinhar = "fim", className }: { rotulo: string; children: (fechar: () => void) => ReactNode; alinhar?: "inicio" | "fim"; className?: string }) {
  return (
    <Desdobravel tipo="menu" rotuloGatilho={rotulo} rotuloPainel={rotulo} alinhar={alinhar} className={className}
      gatilhoClassName="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-[var(--bmg-line2,hsl(var(--border)))] bg-background text-muted-foreground hover:text-foreground"
      gatilho={<MoreHorizontal className="h-4 w-4" aria-hidden="true" />}>
      {children}
    </Desdobravel>
  );
}

/** O botão «i» com um texto que desdobra (frase a mais do cabeçalho). Só conteúdo de frase: pode ir dentro de um <p>. */
export function BotaoInfo({ rotulo, children }: { rotulo: string; children: ReactNode }) {
  const [aberto, setAberto] = useState(false);
  const id = useId();
  const raiz = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => { if (raiz.current && !raiz.current.contains(e.target as Node)) setAberto(false); };
    const esc = (e: globalThis.KeyboardEvent) => { if (e.key === "Escape") setAberto(false); };
    document.addEventListener("mousedown", fora);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", fora); document.removeEventListener("keydown", esc); };
  }, [aberto]);
  return (
    <span ref={raiz} className="relative ml-1 inline-flex align-middle">
      <button type="button" aria-expanded={aberto} aria-controls={id} aria-label={rotulo} onClick={() => setAberto((x) => !x)}
        className="inline-flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground">
        <Info className="h-4 w-4" aria-hidden="true" />
      </button>
      <span id={id} hidden={!aberto}
        className="absolute left-0 top-full z-50 mt-1.5 block w-[min(320px,80vw)] rounded-xl border border-[var(--bmg-line2,hsl(var(--border)))] bg-popover p-3 text-[13px] text-popover-foreground shadow-lg">
        {children}
      </span>
    </span>
  );
}

/* ------------------------------------------------------------------ temperatura ------------------------------------------------------------------ */

const BARRAS: Record<Temperatura, number> = { quente: 3, morno: 2, frio: 1, sem: 0 };

/** A pílula da temperatura: três barras crescentes (decorativas) e a palavra (nunca só cor). */
export function PilulaTemperatura({ t, className }: { t: Temperatura; className?: string }) {
  return (
    <span className={cn("bmg-temp", `t-${t}`, className)} data-temperatura={t}>
      <span className="bmg-temp-b" aria-hidden="true">{[0, 1, 2].map((i) => <i key={i} className={i < BARRAS[t] ? "on" : undefined} />)}</span>
      {rotuloTemperatura(t)}
    </span>
  );
}

/* ------------------------------------------------------------------ hooks ------------------------------------------------------------------ */

/** A hora de agora, atualizada a cada minuto e ao voltar ao separador. */
export function useAgoraVivo(): Date {
  const [agora, setAgora] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setAgora(new Date()), 60_000);
    const ver = () => { if (document.visibilityState === "visible") setAgora(new Date()); };
    document.addEventListener("visibilitychange", ver);
    return () => { window.clearInterval(t); document.removeEventListener("visibilitychange", ver); };
  }, []);
  return agora;
}

/** Ecrã ≥ 1024 px (lista e ficha lado a lado). Sem matchMedia (testes), conta como largo. */
export function useLargo(): boolean {
  const consulta = "(min-width: 1024px)";
  const [largo, setLargo] = useState(() => (typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(consulta).matches : true));
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const m = window.matchMedia(consulta);
    const f = () => setLargo(m.matches);
    f();
    m.addEventListener?.("change", f);
    return () => m.removeEventListener?.("change", f);
  }, []);
  return largo;
}

/** O id do utilizador com sessão (para as vistas guardadas serem de cada um); null enquanto não se sabe ou sem sessão. */
export function useUtilizadorId(): string | null {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    try {
      const auth = (supabase as unknown as { auth?: { getSession?: () => Promise<{ data: { session: { user?: { id?: string } } | null } }> } }).auth;
      auth?.getSession?.().then(({ data }) => { if (vivo) setId(data.session?.user?.id ?? null); }).catch(() => undefined);
    } catch { /* sem cliente de autenticação: as vistas ficam só pela empresa */ }
    return () => { vivo = false; };
  }, []);
  return id;
}

/** Copia para a área de transferência e diz «Copiado». */
export function copiar(texto: string, oQue: string): void {
  const ok = () => toast({ title: "Copiado", description: `${oQue}: ${texto}` });
  const falhou = () => toast({ title: "Não foi possível copiar", description: texto });
  try {
    const cb = typeof navigator !== "undefined" ? navigator.clipboard : undefined;
    if (cb?.writeText) cb.writeText(texto).then(ok, falhou); else falhou();
  } catch { falhou(); }
}
