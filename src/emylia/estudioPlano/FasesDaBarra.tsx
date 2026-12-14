// 3/12 (Rúben: «deve ser possível criar fases para a tarefa: a demolição vai até dia 4, mas a remoção começa a 14 e vai a 16, e é a mesma
// linha»; «o mesmo para as divisões»). O editor das fases de uma barra do Gantt: a tarefa (no painel dela) ou uma divisão (em «Onde se
// faz»). Cada fase tem nome, o dia em que começa e os dias que leva; entre elas, os dias sem trabalho. Mudar uma fase leva as seguintes.
import { useState } from "react";
import { ChevronLeft, ChevronRight, Minus, Plus, Split, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { dividirEmDuas, intervalosDe, mudarParte, partesDe, type ParteBarra } from "../partesBarra";

const diasTxt = (n: number) => `${n} ${n === 1 ? "dia" : "dias"}`;

export function FasesDaBarra({ partes, dur, nome, dataDe, mexe, guardar, cor, titulo = "Fases", deMin = 0 }: {
  partes: readonly ParteBarra[] | null | undefined; dur: number; nome: string;
  /** a data (curta) do dia `k` da barra (0 = o primeiro) */ dataDe: (k: number) => string;
  mexe: boolean; guardar: (P: ParteBarra[] | null) => void; cor: string; titulo?: string;
  /** numa tarefa começada, as fases não começam antes deste dia da barra (hoje) */ deMin?: number;
}) {
  const P = partesDe(dur, partes);
  const [nomes, setNomes] = useState<Record<number, string>>({});
  if (!P) {
    if (!mexe || dur < 1) return null;
    return (
      <button type="button" onClick={() => guardar(dividirEmDuas(Math.max(2, dur), nome))}
        className="inline-flex min-h-10 items-center gap-1.5 rounded-full border border-transparent px-3 text-sm font-medium hover:bg-botao-suave-hover bg-botao-suave"
        title="Para quando o trabalho para e volta mais tarde, na mesma linha do Gantt (ex.: a demolição agora, a remoção daqui a uns dias)">
        <Split className="h-4 w-4" aria-hidden="true" />Dividir em fases
      </button>
    );
  }
  const G = intervalosDe(P);
  const mudar = (i: number, m: { de?: number; dias?: number; nome?: string }) => guardar(mudarParte(P, i, m));
  const tirar = (i: number) => {
    if (P.length <= 2) return guardar(null);
    const R = P.filter((_, j) => j !== i);
    if (i === 0) { const d0 = R[0].de; R.forEach((x) => { x.de -= d0; }); }
    guardar(R);
  };
  const juntar = () => { const u = P[P.length - 1]; guardar([...P, { de: u.de + u.dias, dias: 1, nome: `Fase ${P.length + 1}` }]); };
  const gravarNome = (i: number) => {
    const v = nomes[i];
    setNomes((S) => { const n = { ...S }; delete n[i]; return n; });
    if (v != null && v.trim() !== (P[i].nome ?? "")) mudar(i, { nome: v.trim() });
  };
  const botao = "grid h-8 w-8 shrink-0 place-items-center rounded-full border border-transparent hover:bg-botao-suave-hover disabled:opacity-30 bg-botao-suave";
  return (
    <section aria-label={titulo} className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium">{titulo}</p>
        {mexe && <button type="button" onClick={() => guardar(null)} className="min-h-8 rounded-lg px-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground">Tirar as fases</button>}
      </div>
      <ol className="space-y-1.5">
        {P.map((x, i) => {
          const gap = G.find((g) => g.de + g.dias === x.de);
          const rotulo = x.nome || `Fase ${i + 1}`;
          return (
            <li key={i} className="space-y-1.5">
              {gap && <p className="flex items-center gap-2 pl-2 text-xs text-muted-foreground"><span aria-hidden="true" className="h-4 border-l-2 border-dashed" style={{ borderColor: cor }} />{diasTxt(gap.dias)} sem trabalho</p>}
              <div className="flex flex-wrap items-center gap-2 rounded-xl cartao p-2">
                <span aria-hidden="true" className="h-8 w-1.5 shrink-0 rounded-full" style={{ background: cor }} />
                <input disabled={!mexe} value={nomes[i] ?? x.nome ?? ""} placeholder={`Fase ${i + 1}`} maxLength={40} aria-label={`Nome da fase ${i + 1}`}
                  onChange={(e) => setNomes((S) => ({ ...S, [i]: e.target.value }))} onBlur={() => gravarNome(i)}
                  onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                  className="h-8 min-w-[7rem] flex-1 rounded-lg bg-transparent px-1.5 text-sm font-medium outline-none focus:bg-muted/60" />
                <div className="flex items-center gap-1" role="group" aria-label={`Quando começa ${rotulo}`}>
                  {mexe && i > 0 && <button type="button" className={botao} aria-label={`${rotulo}: começa um dia antes`} disabled={x.de - 1 < P[i - 1].de + P[i - 1].dias || x.de - 1 < deMin} onClick={() => mudar(i, { de: x.de - 1 })}><ChevronLeft className="h-3.5 w-3.5" aria-hidden="true" /></button>}
                  <span className={cn("min-w-[5.5rem] text-center text-sm tabular-nums", i === 0 && "text-muted-foreground")}>{dataDe(x.de)}{x.dias > 1 ? ` a ${dataDe(x.de + x.dias - 1)}` : ""}</span>
                  {mexe && i > 0 && <button type="button" className={botao} aria-label={`${rotulo}: começa um dia depois`} onClick={() => mudar(i, { de: x.de + 1 })}><ChevronRight className="h-3.5 w-3.5" aria-hidden="true" /></button>}
                </div>
                <div className="flex items-center gap-1" role="group" aria-label={`Dias de ${rotulo}`}>
                  {mexe && <button type="button" className={botao} aria-label={`${rotulo}: menos um dia`} disabled={x.dias <= 1 || x.de + x.dias - 1 <= deMin - 1} onClick={() => mudar(i, { dias: x.dias - 1 })}><Minus className="h-3.5 w-3.5" aria-hidden="true" /></button>}
                  <span className="min-w-[3.5rem] text-center text-sm font-semibold tabular-nums">{diasTxt(x.dias)}</span>
                  {mexe && <button type="button" className={botao} aria-label={`${rotulo}: mais um dia`} onClick={() => mudar(i, { dias: x.dias + 1 })}><Plus className="h-3.5 w-3.5" aria-hidden="true" /></button>}
                </div>
                {mexe && <button type="button" className={cn(botao, "border-transparent text-muted-foreground")} aria-label={`Tirar ${rotulo}`} title={P.length <= 2 ? "Tirar as fases" : `Tirar ${rotulo}`} disabled={i === 0 && x.de + x.dias <= deMin} onClick={() => tirar(i)}><X className="h-3.5 w-3.5" aria-hidden="true" /></button>}
              </div>
            </li>
          );
        })}
      </ol>
      {mexe && (
        <button type="button" onClick={juntar} className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-sm font-medium text-primary hover:bg-primary/10">
          <Plus className="h-4 w-4" aria-hidden="true" />Juntar uma fase
        </button>
      )}
      <p className="text-xs text-muted-foreground">Fica tudo na mesma linha do Gantt. Os dias sem trabalho não ocupam a equipa.</p>
    </section>
  );
}
