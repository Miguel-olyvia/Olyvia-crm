// As peças do Controlo de Gestão (24/12/2026): números que contam até ao valor, a cor e o nome de cada estado, a linha pequena e os blocos.
import { useEffect, useRef, type ReactNode } from "react";
import { CircleAlert, CircleCheck, CircleHelp, TriangleAlert, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { CARTAO, type Tom } from "../pecas";
import { dinheiro } from "../percurso/regrasPercurso";
import type { Conta } from "./contasGestao";
import type { ClienteMapa } from "./mapaOrcamento";
import { NOME_ESTADO, type Estado, type Numero } from "./pulsoGestao";

/* eslint-disable react-refresh/only-export-components */
export const inteiro = (n: number): string => dinheiro(Math.round(n));
export const pct = (n: number): string => `${Math.round(n)} %`;
/** A margem prevista de um cliente, com a palavra que diz se é certa. */
export const margemEscrita = (c: ClienteMapa): string => (c.certeza === "porsaber" ? "Por saber" : c.pct === null ? "Sem avença" : `${pct(c.pct)}${c.certeza === "estimado" ? " estimada" : ""}`);
export const horas = (min: number): string => `${(min / 60).toLocaleString("pt-PT", { maximumFractionDigits: min < 600 ? 1 : 0 })} h`;
export const escrever = (n: number, f: Numero["formato"]): string => (f === "euros" ? inteiro(n) : f === "pct" ? pct(n) : String(Math.round(n)));
export const tomDaMargem = (c: Conta, alvo: number | null): Tom => (c.percentagem === null ? "neutro" : c.margem < 0 ? "alerta" : alvo !== null && c.percentagem < alvo ? "aviso" : "ok");
export const TOM_ESTADO: Record<Estado, Tom> = { ok: "ok", aviso: "aviso", alerta: "alerta", neutro: "neutro" };
/** A cor forte de cada estado, para traços e pontos; o texto usa sempre a cor do texto. */
export const COR: Record<Estado, string> = { ok: "#1F9D63", aviso: "#D98A00", alerta: "#D63A66", neutro: "hsl(var(--muted-foreground))" };
export const FUNDO: Record<Estado, string> = { ok: "hsl(var(--bms-menta))", aviso: "hsl(var(--bms-sol))", alerta: "hsl(var(--bms-rosa))", neutro: "hsl(var(--bms-lilas))" };
const ICONE: Record<Estado, LucideIcon> = { ok: CircleCheck, aviso: TriangleAlert, alerta: CircleAlert, neutro: CircleHelp };
const quieto = (): boolean => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? true;

/** Um número que corre do valor que lá estava até ao novo. O texto certo está sempre no HTML; a corrida só o reescreve enquanto dura. */
export function Contar({ valor, escreve, className }: { valor: number; escreve: (n: number) => string; className?: string }) {
  const caixa = useRef<HTMLSpanElement>(null), antes = useRef(0), escrita = useRef(escreve);
  escrita.current = escreve;
  useEffect(() => {
    const de = antes.current, el = caixa.current; antes.current = valor;
    if (!el || de === valor || quieto()) return;
    let pedido = 0, inicio = 0;
    const passo = (t: number) => {
      inicio ||= t;
      const p = Math.min(1, (t - inicio) / 750), x = 1 - (1 - p) ** 3;
      el.textContent = escrita.current(p === 1 ? valor : de + (valor - de) * x);
      if (p < 1) pedido = requestAnimationFrame(passo);
    };
    pedido = requestAnimationFrame(passo);
    // ao parar a meio não se escreve nada: o React já lá pôs o valor novo
    return () => cancelAnimationFrame(pedido);
  }, [valor]);
  return <span ref={caixa} className={cn("tabular-nums", className)}>{escreve(valor)}</span>;
}

export function ChipEstado({ estado, className }: { estado: Estado; className?: string }) {
  const I = ICONE[estado];
  return <span className={cn("inline-flex items-center gap-1.5 text-xs font-bold", className)}><I className="h-3.5 w-3.5 shrink-0" style={{ color: COR[estado] }} aria-hidden="true" />{NOME_ESTADO[estado]}</span>;
}

/** A linha pequena de um número: um ponto por mês. Só com dois meses sabidos ou mais. */
export function Faisca({ serie, className }: { serie: readonly (number | null)[]; className?: string }) {
  const l = serie.flatMap((v, i) => (v === null ? [] : [{ v, i }]));
  if (l.length < 2) return null;
  const min = Math.min(...l.map((p) => p.v)), max = Math.max(...l.map((p) => p.v)), x = (i: number) => 4 + (i / (serie.length - 1)) * 92, y = (v: number) => (max > min ? 24 - ((v - min) / (max - min)) * 18 : 15), fim = l[l.length - 1]!;
  return (
    <svg viewBox="0 0 100 30" aria-hidden="true" className={cn("h-7 w-full max-w-28 overflow-visible", className)}>
      <polyline points={l.map((p) => `${x(p.i)},${y(p.v)}`).join(" ")} fill="none" stroke="#4462FF" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" pathLength={100} strokeDasharray="100" className="bms-desenha" />
      <circle cx={x(fim.i)} cy={y(fim.v)} r="4" fill="#4462FF" stroke="hsl(var(--card))" strokeWidth="2" />
    </svg>
  );
}

export const Par = ({ n, v }: { n: string; v: ReactNode }) => <span className="min-w-0"><span className="block text-xs text-muted-foreground">{n}</span><span className="block break-words font-bold tabular-nums">{v}</span></span>;

/** Um bloco em cartão, com título e uma frase que diz o que se está a ver. */
export function Quadro({ titulo, nota, acao, children, className }: { titulo: string; nota?: ReactNode; acao?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section aria-label={titulo} className={cn(CARTAO, "min-w-0 p-5 sm:p-6", className)}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0"><h2 className="text-xl font-semibold">{titulo}</h2>{nota ? <p className="mt-0.5 max-w-xl text-sm text-muted-foreground">{nota}</p> : null}</div>
        {acao}
      </div>
      {children}
    </section>
  );
}
