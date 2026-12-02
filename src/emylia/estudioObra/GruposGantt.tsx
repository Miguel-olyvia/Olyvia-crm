// 2/12 (Rúben, 1050: «reduzir ao máximo estas rows de serviços e ter em dropdowns, porque por exemplo a linha "Eletricista" veio do
// contrato e do orçamento (está certo), mas enquanto tarefa não existe»). No Gantt, os serviços seguidos do mesmo ofício numa fase
// (Eletricidade · casa de banho, Eletricidade · cozinha, Quadro elétrico, as horas de eletricista do contrato, as tomadas) ficam numa linha
// só, com o nome do ofício, as pessoas, as horas e a barra de cada um por baixo. Abre-se para ver e mexer em cada serviço; as tarefas e o
// orçamento não mudam.
import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { nfmt, type Plano, type Tarefa } from "../motor";
import { COR_FASE } from "../fasesObra";
import { oficioDaTarefa } from "../preparacaoObra";
import { AvatarTec } from "../AcompanhamentoObra";
import { nomeCurtoTarefa, nomeNoPlano } from "./planoVivo";

const LINHA = 46;

/** Os grupos começam fechados (nos testes antigos do Gantt começam abertos: src/test/setup.ts). */
export const gruposFechadosDeInicio = (): boolean => !(globalThis as { __ganttGruposAbertos?: boolean }).__ganttGruposAbertos;

/** Os grupos de uma fase (as posições na lista, de `s` a `e`): dois ou mais serviços seguidos do mesmo ofício. */
export function gruposDaFase(p: Pick<Plano, "tasks">, tis: readonly number[]): { s: number; e: number; key: string }[] {
  const G: { s: number; e: number; key: string }[] = [];
  let s = 0;
  for (let k = 1; k <= tis.length; k++) {
    const a = oficioDaTarefa(p.tasks[tis[k - 1]]), b = k < tis.length ? oficioDaTarefa(p.tasks[tis[k]]) : null;
    if (a && b === a) continue;
    if (k - 1 > s) G.push({ s, e: k - 1, key: `${p.tasks[tis[s]].fase ?? 1}:${a}:${G.filter((x) => x.key.startsWith(`${p.tasks[tis[s]].fase ?? 1}:${a}:`)).length}` });
    s = k;
  }
  return G;
}

/** O nome do ofício como família de serviços («Eletricista» → «Eletricidade»). */
export function familiaDe(sk: string): string {
  const x = sk.trim().toLowerCase();
  const M: [RegExp, string][] = [[/eletric/, "Eletricidade"], [/canaliz/, "Canalização"], [/pedreir|alvenar|constru/, "Construção civil"], [/pint/, "Pintura"],
    [/ladrilh|azulej|revest/, "Revestimentos"], [/carpint|marcen/, "Carpintaria"], [/serralh/, "Serralharia"], [/pladur|gesso|tet/, "Tetos e pladur"],
    [/demoli/, "Demolição"], [/climat|ar condic|avac/, "Climatização"], [/vidr/, "Vidros"], [/limpez/, "Limpeza"], [/montad|mont/, "Montagem"]];
  const m = M.find(([r]) => r.test(x));
  return m ? m[1] : sk.charAt(0).toLocaleUpperCase("pt-PT") + sk.slice(1);
}

/** O nome de um serviço dentro do grupo: sem a família à frente («Eletricidade · cozinha» → «Cozinha»); as horas do contrato dizem-no. */
export function nomeNoGrupo(p: Pick<Plano, "tasks">, t: Pick<Tarefa, "nome" | "nomeObra" | "sk">): string {
  if (t.nomeObra) return t.nomeObra;
  if (/\s(v|p)\/\s?hora$/i.test(t.nome)) return `Horas de ${nomeCurtoTarefa(t.nome).toLocaleLowerCase("pt-PT")} (do contrato)`;
  const n = nomeNoPlano(p, t), k = n.indexOf(" · ");
  if (k > 0) { const r = n.slice(k + 3).trim(); return r.charAt(0).toLocaleUpperCase("pt-PT") + r.slice(1); }
  return n;
}

export function CabecaGrupo({ p, tis, fase, aberto, col: COL, nDias, rotulo, largura, fundo, trocar }: {
  p: Plano; tis: readonly number[]; fase: number; aberto: boolean; col: number; nDias: number; rotulo: string; largura?: { width: number }; fundo: () => ReactNode; trocar: () => void;
}) {
  const T = tis.map((j) => p.tasks[j]), cor = COR_FASE[fase];
  const ini = Math.min(...T.map((x) => x.dia)), fim = Math.max(...T.map((x) => x.dia + x.dur));
  const h = Math.round(T.reduce((a, x) => a + (x.h || 0), 0) * 10) / 10;
  const tecs = [...new Set(T.map((x) => x.tec).filter((x): x is string => !!x))];
  const nome = familiaDe(T[0].sk);
  const feitas = T.filter((x) => x.exec?.estado === "feita" || x.exec?.estado === "validada").length;
  return (
    <div className="flex border-b border-border bg-card">
      <div className={cn("sticky left-0 z-10 flex shrink-0 items-stretch bg-card", rotulo)} style={largura}>
        <button type="button" aria-expanded={aberto} onClick={trocar} title={T.map((x) => nomeNoGrupo(p, x)).join("\n")}
          aria-label={`${nome}: ${T.length} serviços, ${nfmt(h)} h. ${aberto ? "Fechar" : "Abrir"} os serviços`}
          className="flex min-w-0 flex-1 items-center gap-2 py-1.5 pl-2 pr-3 text-left hover:bg-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary sm:pl-3 sm:pr-4">
          <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", !aberto && "-rotate-90")} aria-hidden="true" />
          <span className="hidden shrink-0 -space-x-2 sm:flex">{tecs.slice(0, 3).map((id) => <span key={id} className="rounded-full ring-2 ring-card"><AvatarTec id={id} tam="h-7 w-7" /></span>)}</span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold">{nome}</span>
            <span className="block truncate text-xs tabular-nums text-muted-foreground">{T.length} serviços · {nfmt(h)} h{feitas ? ` · ${feitas} feitos` : ""}</span>
          </span>
        </button>
      </div>
      <div className="relative cursor-pointer" style={{ width: nDias * COL, height: LINHA }} onClick={trocar} aria-hidden="true">
        {fundo()}
        <div className="absolute inset-y-2 rounded-lg border border-dashed" style={{ left: ini * COL + 1, width: Math.max(COL - 2, (fim - ini) * COL - 2), borderColor: cor, background: `color-mix(in srgb, ${cor} 7%, transparent)` }} />
        {T.map((x, j) => (
          <div key={j} className="absolute rounded-md" title={nomeNoGrupo(p, x)}
            style={{ left: x.dia * COL + 3, width: Math.max(8, x.dur * COL - 6), top: LINHA / 2 - 7, height: 14, background: cor, opacity: x.exec?.estado === "validada" || x.exec?.estado === "feita" ? 0.35 : 0.7 }} />
        ))}
      </div>
    </div>
  );
}
