// BMG-Services (fase 2): as peças da ficha da lead e dos Parâmetros: bloco com título e ações, a regra do manual em destaque, o
// selo de estado (bmg-chip sla-*, sempre com texto), os campos controlados (texto, número, data, lista, área) e o pedido de
// confirmação antes das ações irreversíveis (ganhar, perder, apresentar, validar).
import { useId, useState, type ReactNode } from "react";
import { TriangleAlert } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { TomEstado } from "./regrasLeads";

export const CAMPO = "h-10 w-full rounded-lg border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60";

export function Bloco({ titulo, texto, acoes, children, className, nivel = 3 }: {
  titulo: string; texto?: ReactNode; acoes?: ReactNode; children?: ReactNode; className?: string; nivel?: 2 | 3;
}) {
  const id = useId();
  const H = nivel === 2 ? "h2" : "h3";
  return (
    <section aria-labelledby={id} className={cn("bmg-cartao space-y-3 p-5", className)}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <H id={id} className="text-base font-semibold">{titulo}</H>
          {texto ? <div className="text-sm text-muted-foreground">{texto}</div> : null}
        </div>
        {acoes ? <div className="flex flex-wrap items-center gap-2">{acoes}</div> : null}
      </div>
      {children}
    </section>
  );
}

/** A regra do manual em destaque (o `regra` do protótipo). */
export const Regra = ({ children, tom = "aviso" }: { children: ReactNode; tom?: "aviso" | "erro" }) => (
  <div role={tom === "erro" ? "alert" : undefined}
    className={cn("flex items-start gap-2 rounded-xl border px-4 py-3 text-sm",
      tom === "erro" ? "border-destructive/40 bg-destructive/10" : "border-amber-500/30 bg-amber-500/10")}>
    <TriangleAlert className={cn("mt-0.5 h-4 w-4 shrink-0", tom === "erro" ? "text-destructive" : "text-amber-600")} aria-hidden="true" />
    <div className="min-w-0">{children}</div>
  </div>
);

export const Estado = ({ tom, children, titulo }: { tom: TomEstado; children: ReactNode; titulo?: string }) => (
  <span className={cn("bmg-chip", `sla-${tom}`)} title={titulo}>{children}</span>
);

export const Grelha = ({ children, colunas = 3 }: { children: ReactNode; colunas?: 2 | 3 | 4 }) => (
  <div className={cn("grid gap-3 sm:grid-cols-2", colunas === 4 ? "lg:grid-cols-4" : colunas === 3 ? "lg:grid-cols-3" : "")}>{children}</div>
);

type Opcao = string | { v: string; l: string };
const ov = (o: Opcao) => (typeof o === "string" ? o : o.v);
const ol = (o: Opcao) => (typeof o === "string" ? o : o.l);

/** Um campo controlado da ficha. `valor` em texto; quem chama converte. */
export function Campo({ rotulo, valor, aoMudar, tipo = "texto", opcoes, obrigatorio, largo, desativado, ajuda, vazio = "Escolher", min, max, passo }: {
  rotulo: string;
  valor: string;
  aoMudar: (v: string) => void;
  tipo?: "texto" | "data" | "numero" | "lista" | "area" | "email" | "tel";
  opcoes?: readonly Opcao[];
  obrigatorio?: boolean;
  largo?: boolean;
  desativado?: boolean;
  ajuda?: string;
  vazio?: string | null;
  min?: number;
  max?: number;
  passo?: string;
}) {
  const id = useId();
  const idAjuda = ajuda ? `${id}-ajuda` : undefined;
  return (
    <div className={cn("flex flex-col gap-1", largo && "sm:col-span-2 lg:col-span-3")}>
      <label htmlFor={id} className="text-sm font-medium">{rotulo}{obrigatorio ? <span className="text-destructive" aria-hidden="true"> *</span> : null}</label>
      {tipo === "lista" ? (
        <select id={id} className={CAMPO} disabled={desativado} value={valor} required={obrigatorio} aria-describedby={idAjuda}
          onChange={(e) => aoMudar(e.target.value)}>
          {vazio !== null ? <option value="">{vazio}</option> : null}
          {(opcoes ?? []).map((o) => <option key={ov(o)} value={ov(o)}>{ol(o)}</option>)}
        </select>
      ) : tipo === "area" ? (
        <textarea id={id} rows={3} disabled={desativado} required={obrigatorio} value={valor} aria-describedby={idAjuda}
          onChange={(e) => aoMudar(e.target.value)} className={cn(CAMPO, "h-auto py-2")} />
      ) : (
        <input id={id} disabled={desativado} required={obrigatorio} value={valor} aria-describedby={idAjuda} min={min} max={max} step={passo}
          type={tipo === "data" ? "date" : tipo === "numero" ? "number" : tipo === "email" ? "email" : tipo === "tel" ? "tel" : "text"}
          inputMode={tipo === "numero" ? "decimal" : undefined}
          onChange={(e) => aoMudar(e.target.value)} className={CAMPO} />
      )}
      {ajuda ? <p id={idAjuda} className="text-xs text-muted-foreground">{ajuda}</p> : null}
    </div>
  );
}

/** Texto do campo a partir do valor do servidor. */
export const txt = (v: string | number | boolean | null | undefined): string => (v == null ? "" : String(v));
/** Número a partir do texto do campo (vazio = null; aceita vírgula). */
export function num(v: string): number | null {
  const t = v.trim().replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}
/** Texto aparado, vazio = null. */
export const nulo = (v: string): string | null => (v.trim() ? v.trim() : null);

export interface PedidoConfirmar { titulo: string; texto: ReactNode; acao: string; perigo?: boolean; aoConfirmar: () => void }

/** O pedido de confirmação (AlertDialog). `perigo` pinta a ação a vermelho (perder, apagar). */
export function useConfirmarLead() {
  const [pedido, setPedido] = useState<PedidoConfirmar | null>(null);
  const dialogo = (
    <AlertDialog open={!!pedido} onOpenChange={(a) => { if (!a) setPedido(null); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{pedido?.titulo}</AlertDialogTitle>
          <AlertDialogDescription asChild><div className="space-y-2 text-sm text-muted-foreground">{pedido?.texto}</div></AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction className={buttonVariants({ variant: pedido?.perigo ? "destructive" : "default" })}
            onClick={() => { const p = pedido; setPedido(null); p?.aoConfirmar(); }}>
            {pedido?.acao}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
  return { confirmar: setPedido, dialogo };
}
