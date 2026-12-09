// Peças comuns do protótipo de Negócios.
import type { KeyboardEvent, ReactNode } from "react";
import { Euro, FileSignature, Hammer, Phone, Ruler, Target, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Estado, acoes } from "./motor";

export interface Ctx {
  S: Estado;
  A: ReturnType<typeof acoes>;
  run: (fn: () => void) => void;
  go: (fn: () => void) => () => void;
  q: string;
  setQ?: (v: string) => void;
  /** 23/10: só na demonstração (o protótipo sem conta ou a organização de demonstração); numa organização real não existe (o botão some). */
  repor?: () => void;
  /** 23/10 (2.0): quem entrou é um técnico de obra que não troca de papel: o Hoje do técnico fica no técnico ligado à conta (ref_v1);
   *  `ref` null: a conta ainda não está ligada a nenhum técnico. Sem isto (a Direção, os testes), o técnico escolhe-se no Hoje. */
  tecnicoFixo?: { ref: string | null };
  /** 12/11 (página /tecnicos, só o super admin): ver o ecrã de qualquer técnico como ele o vê. `escolher` muda o técnico (vai para o
   *  endereço, ?tec=). Sem isto, o Hoje do técnico é o de sempre. */
  verTecnicos?: { escolher: (id: string) => void;
    /** 03/12: sem negocios.obra.planear (o supervisor de obra): o ecrã do técnico só se lê; valida-se em «Por validar». */
    soLer?: boolean };
  /** 09/11: false: quem entrou não pode criar negócios (pessoas.create): o «Novo negócio» não aparece. Sem isto (o protótipo, os testes), aparece. */
  podeCriarNegocio?: boolean;
  /** 9/12: abre «Importar uma obra já vendida» (a proposta, o contrato, as plantas e as fotografias → o negócio aceite com o plano da obra).
   *  Só a quem pode editar o orçamento, registar a aceitação e mudar o contrato. Sem isto, o botão não aparece. */
  importarObra?: () => void;
  /** 09/11 (20270111100000): quem entrou só lê as obras (sem pessoas.view, com negocios.obra.executar): o negócio vem reduzido (sem dinheiro)
   *  e a conversa com o cliente, a ficha do negócio e o Inventário não são dele; as Operações não os mostram. */
  leituraReduzida?: boolean;
  /** 09/11: false: sem pessoas.view (perfil, papel ou admin): as ligações à ficha do negócio («Ver o negócio») não aparecem. Sem isto, aparecem. */
  podeVerNegocio?: boolean;
  /** 09/11: false: sem client_orders.view: as ligações ao Inventário («Abrir a encomenda no Inventário») não aparecem. Sem isto, aparecem. */
  podeVerInventario?: boolean;
  /** 10/11: false: sem services.view no perfil (a rota /catalogo-custos): as ligações ao Catálogo («Abrir Catálogo») não aparecem. */
  podeVerCatalogo?: boolean;
  /** 09/11: o id na base (negocios.id) do negócio com este número, para as leituras por negócio (obra_materiais_ler). Sem isto (o
   *  protótipo, os testes) ou null (ainda não gravado), não se lê. */
  idNegocioBase?: (numero: number) => string | null;
}

/* ------------------------------------------------------------------ peças */
export function Btn({ children, onClick, cls = "", disabled }: { children: ReactNode; onClick?: () => void; cls?: string; disabled?: boolean }) {
  return <button className={"btn " + cls} onClick={onClick} disabled={disabled}>{children}</button>;
}

// Campo que grava ao sair (ou com Enter), como o "change" do protótipo.
export function Campo({ id, value, onCommit, readOnly, placeholder, className, type, ariaLabel, min, step }: {
  id: string; value: string | number; onCommit: (v: string) => void; readOnly?: boolean; placeholder?: string; className?: string; type?: string; ariaLabel?: string; min?: string; step?: string;
}) {
  return (
    <input
      key={id + ":" + value}
      id={id} defaultValue={value} readOnly={readOnly} placeholder={placeholder} className={className} type={type} aria-label={ariaLabel} min={min} step={step}
      onBlur={(e) => { if (!readOnly && e.target.value !== String(value)) onCommit(e.target.value); }}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
    />
  );
}
export const numero = (v: string) => parseFloat(String(v).replace(",", "."));

export function Banner({ A, go, texto }: { A: Ctx["A"]; go: Ctx["go"]; texto: string }) {
  return (
    <div className="banner">
      <b>Como experimentar:</b> abra a <button className="link" onClick={go(() => A.abrir(1043))}>Ana Martins</button> {texto}
    </div>
  );
}

/** Seis segmentos finos: em que fase está o negócio, de relance. */
export function Progresso({ fase, className = "" }: { fase: number; className?: string }) {
  return (
    <span className={"flex gap-1 " + className} role="img" aria-label={`Fase ${fase + 1} de 6`}>
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <span key={i} className={"h-1 flex-1 rounded-full " + (i < fase ? "bg-primary" : i === fase ? "bg-primary/40" : "bg-border")} />
      ))}
    </span>
  );
}

// Os botões de "próximo passo" chamam a ação pelo nome.
export function fazer(A: Ctx["A"], act: string, id: number, arg?: string) {
  const f = (A as unknown as Record<string, (id: number, arg?: string) => void>)[act];
  // 21/10: os passos de uma adenda levam o número dela (arg); os outros só o negócio
  if (f) { if (arg === undefined) f(id); else f(id, arg); }
}

/* A cor de cada fase: só nos ícones, nunca no texto, para ajudar a reconhecer de relance. */
/** Navegação de um tablist por setas, Home e End: escolhe o separador seguinte e passa-lhe o foco (o id do botão é `${prefixo}-${id}`). */
export function teclasTablist<T extends string>(e: KeyboardEvent<HTMLButtonElement>, i: number, ids: readonly T[], prefixo: string, escolher: (id: T) => void): void {
  const n = ids.length;
  const j = e.key === "ArrowRight" ? (i + 1) % n : e.key === "ArrowLeft" ? (i - 1 + n) % n : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : -1;
  if (j < 0) return;
  e.preventDefault();
  escolher(ids[j]);
  document.getElementById(`${prefixo}-${ids[j]}`)?.focus();
}

export const FASE_ICONE: LucideIcon[] = [Target, Phone, Ruler, FileSignature, Euro, Hammer];
export const FASE_COR = [
  "bg-sky-100 text-sky-700", "bg-teal-100 text-teal-700", "bg-amber-100 text-amber-800",
  "bg-violet-100 text-violet-700", "bg-emerald-100 text-emerald-700", "bg-orange-100 text-orange-700",
];
export function IconeFase({ fase, tam = "md", className }: { fase: number; tam?: "sm" | "md" | "lg"; className?: string }) {
  const I = FASE_ICONE[fase];
  const t = { sm: "h-7 w-7 rounded-lg [&_svg]:h-4 [&_svg]:w-4", md: "h-10 w-10 rounded-xl [&_svg]:h-5 [&_svg]:w-5", lg: "h-14 w-14 rounded-2xl [&_svg]:h-7 [&_svg]:w-7" }[tam];
  return <span className={cn("grid shrink-0 place-items-center", t, FASE_COR[fase], className)} aria-hidden="true"><I /></span>;
}

/** Um ícone num quadrado de cor suave (para blocos e secções). */
export function Chip({ icone: I, cor, className }: { icone: LucideIcon; cor: string; className?: string }) {
  return <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-xl [&_svg]:h-[18px] [&_svg]:w-[18px]", cor, className)} aria-hidden="true"><I /></span>;
}
