// BMG-Services (F2e, 16/12): as peças do diagnóstico estruturado partilhadas pela ficha da lead (PainelDiagnostico) e pela
// biblioteca de problemas típicos dos Parâmetros (BibliotecaProblemas): áreas, gravidades e serviços S1–S4 com as cores das
// empresas, os chips que gravam sozinhos (autoGravar), a ordem local otimista, a pega de arrastar e as setas para o teclado.
// CSS: painelDiagnostico.css (prefixo bmg-diag-).
import { useEffect, useId, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Check, GripVertical } from "lucide-react";
import { KeyboardSensor, PointerSensor, useSensor, useSensors } from "@dnd-kit/core";
import { sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { cn } from "@/lib/utils";
import type { CodigoServico } from "@/hooks/bmg/tiposF2";
import type { AreaProblema, CoberturaDiag, GravidadeProblema, ProblemaDiag } from "@/hooks/bmg/tiposDiag";
import { useCampoAuto } from "./autoGravar";
import type { Gravar } from "./camposAuto";
import "./painelDiagnostico.css";

export const AREAS: readonly { v: AreaProblema; l: string }[] = [
  { v: "limpeza", l: "Limpeza" }, { v: "manutencao", l: "Manutenção" }, { v: "gestao_fm", l: "Gestão / FM" },
  { v: "portaria", l: "Portaria" }, { v: "custos", l: "Custos" }, { v: "outra", l: "Outra" },
];
export const GRAVIDADES: readonly { v: GravidadeProblema; l: string }[] = [{ v: "alta", l: "Alta" }, { v: "media", l: "Média" }, { v: "baixa", l: "Baixa" }];

/** Os 4 serviços com a empresa que os faz e o tom (BMGest preto, BM24 azul, BMClean azul-claro, BMConcierge índigo #5B6CF0). */
export const SERVICOS_DIAG: readonly { v: CodigoServico; nome: string; empresa: string; tom: "gest" | "m24" | "clean" | "conc" }[] = [
  { v: "S1", nome: "Facility Management", empresa: "BMGest", tom: "gest" },
  { v: "S2", nome: "Manutenção", empresa: "BM24", tom: "m24" },
  { v: "S3", nome: "Limpeza", empresa: "BMClean", tom: "clean" },
  { v: "S4", nome: "Concierge", empresa: "BMConcierge", tom: "conc" },
];
export const servicoDiag = (s: string | null | undefined) => SERVICOS_DIAG.find((x) => x.v === s) ?? null;
export const rotuloArea = (a: string | null | undefined) => AREAS.find((x) => x.v === a)?.l ?? "Outra";
export const rotuloGravidade = (g: string | null | undefined) => GRAVIDADES.find((x) => x.v === g)?.l ?? "Média";

/** O chip de um serviço nas cores da empresa. */
export function ChipServicoDiag({ s, curto, className }: { s: string | null | undefined; curto?: boolean; className?: string }) {
  const x = servicoDiag(s);
  if (!x) return <span className={cn("bmg-diag-serv sem", className)}>Sem serviço</span>;
  return <span className={cn("bmg-diag-serv", `t-${x.tom}`, className)} title={`${x.v} ${x.nome} · ${x.empresa}`}><b>{x.v}</b>{curto ? null : <> {x.nome}</>}</span>;
}

export const SeloGravidade = ({ g }: { g: string | null | undefined }) => (
  <span className={cn("bmg-diag-grav", `g-${g ?? "media"}`)}><i aria-hidden="true" />{rotuloGravidade(g)}</span>
);

export interface OpcaoChip { v: string; l: string; className?: string; titulo?: string }

/** Chips que gravam sozinhos com um clique (área, gravidade, serviço). `limpavel`: clicar no escolhido volta a vazio. */
export function ChipsDiag({ rotulo, pode, servidor, gravar, opcoes, limpavel, className, alvo, leitura }: {
  rotulo: string; pode: boolean; servidor: string; gravar: Gravar<string>; opcoes: readonly OpcaoChip[]; limpavel?: boolean; className?: string;
  alvo?: string; leitura?: ReactNode;
}) {
  const id = useId();
  const c = useCampoAuto<string>({ servidor, gravar });
  if (!pode) {
    const o = opcoes.find((x) => x.v === servidor);
    return (
      <div className={cn("bmg-fl-campo", className)}>
        <span id={id} className="bmg-fl-rot">{rotulo}</span>
        <p aria-labelledby={id} className="bmg-fl-ler">{leitura ?? (o ? o.l : <span className="text-muted-foreground">—</span>)}</p>
      </div>
    );
  }
  return (
    <div className={cn("bmg-fl-campo", className)}>
      <span id={id} className="bmg-fl-rot">{rotulo}</span>
      <div role="group" aria-labelledby={id} className="bmg-diag-chips">
        {opcoes.map((o, k) => {
          const on = c.valor === o.v;
          return (
            <button key={o.v} type="button" className={cn("bmg-diag-chip", o.className)} aria-pressed={on} title={o.titulo} data-alvo={k === 0 ? alvo : undefined}
              onClick={() => { if (on && !limpavel) return; c.mudar(on ? "" : o.v, true); }}>
              {on ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : null}{o.l}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Ordem local otimista de uma lista (volta à do servidor quando ele muda). */
export function useOrdemLocal<T extends { id: string }>(itens: readonly T[]) {
  const chave = itens.map((x) => x.id).join(",");
  const [ids, setIds] = useState(() => itens.map((x) => x.id));
  useEffect(() => { setIds(itens.map((x) => x.id)); }, [chave]); // eslint-disable-line react-hooks/exhaustive-deps
  const porId = new Map(itens.map((x) => [x.id, x]));
  const lista = ids.map((id) => porId.get(id)).filter((x): x is T => !!x);
  // itens novos que ainda não estão na ordem local
  for (const x of itens) if (!ids.includes(x.id)) lista.push(x);
  return [lista, setIds] as const;
}

export function useSensoresDiag() {
  return useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
}

export function PegaDiag({ rotulo, props }: { rotulo: string; props: Record<string, unknown> }) {
  return (
    <button type="button" className="bmg-diag-pega" aria-label={`Arrastar ${rotulo}`} {...props}>
      <GripVertical className="h-4 w-4" aria-hidden="true" />
    </button>
  );
}

export function SetasDiag({ rotulo, k, n, aoMover }: { rotulo: string; k: number; n: number; aoMover: (de: number, para: number) => void }) {
  return (
    <span className="bmg-diag-setas">
      <button type="button" aria-label={`Subir ${rotulo}`} disabled={k === 0} onClick={() => aoMover(k, k - 1)}><ArrowUp className="h-3.5 w-3.5" aria-hidden="true" /></button>
      <button type="button" aria-label={`Descer ${rotulo}`} disabled={k === n - 1} onClick={() => aoMover(k, k + 1)}><ArrowDown className="h-3.5 w-3.5" aria-hidden="true" /></button>
    </span>
  );
}

/**
 * O diapositivo 04 a partir dos problemas «vai para a proposta», pela ordem (o espelho de bmg_diag_compat): uma linha por
 * problema; solução/resultado em falta = «A preencher» para as linhas não desalinharem (null se faltar em todos).
 */
export function compatDiag(problemas: readonly ProblemaDiag[]): { problemas: string | null; solucao: string | null; resultado: string | null } {
  const p = problemas.filter((x) => x.na_proposta);
  if (!p.length) return { problemas: null, solucao: null, resultado: null };
  const col = (f: (x: ProblemaDiag) => string | null) => (p.some((x) => (f(x) ?? "").trim())
    ? p.map((x) => (f(x) ?? "").trim() || "A preencher").join("\n") : null);
  return { problemas: p.map((x) => x.titulo.trim()).join("\n"), solucao: col((x) => x.solucao), resultado: col((x) => x.resultado) };
}

/** Os pacotes (nomes) que incluem um serviço. */
export const pacotesCom = (cob: CoberturaDiag, s: string) => cob.pacotes.filter((x) => x.servicos.includes(s as CodigoServico)).map((x) => x.nome || x.nivel);

/** «Better», «Better e Best», «Good, Better e Best». */
export function listaPt(xs: readonly string[]): string {
  if (xs.length <= 1) return xs[0] ?? "";
  return `${xs.slice(0, -1).join(", ")} e ${xs[xs.length - 1]}`;
}
