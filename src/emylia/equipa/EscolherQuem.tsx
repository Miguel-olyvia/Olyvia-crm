// 3/12 (Rúben: «este drop down tem de ser mais bonito e permitir selecionar vários»). Quem faz uma microtarefa ou uma divisão: em vez da
// lista do browser (uma pessoa de cada vez), uma janela com as equipas e as pessoas por baixo, cada uma com uma caixa para marcar, e
// «Toda a equipa» para marcar ou tirar o grupo de uma vez. Sem ninguém marcado, faz o técnico da tarefa. O que se marca grava-se ao
// fechar (Feito, clicar fora, Esc): enquanto está aberta, nada por trás muda, e a janela não foge debaixo do dedo.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, Search, UserRound, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { TECS } from "../motor";
import { AvatarTec } from "../AcompanhamentoObra";
import { arvoreDaEquipa, equipasAtivas, grupoDe, useEquipasObra } from "./equipasObra";
import { nomeDaEquipa, quemPorEquipas } from "./OpcoesTecnicos";

const nomeDe = (id: string) => TECS.find((x) => x.id === id)?.n ?? "Pessoa que já não está na equipa";
const sem = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

interface Grupo { chave: string; titulo: string; todos: string[]; pessoas: { id: string; sub: boolean }[] }

/** As equipas como grupos: cada responsável com os técnicos dele (e «Toda a equipa de …»), e as pessoas sem equipa no fim. */
function gruposDeQuem(): Grupo[] {
  const vistos = new Set<string>();
  const G: Grupo[] = [];
  for (const e of equipasAtivas()) {
    const arv = arvoreDaEquipa(e);
    const pessoas: Grupo["pessoas"] = [];
    for (const c of arv) for (const [x, sub] of [[c.id, false], ...c.tecnicos.map((y) => [y, true] as const)] as const) {
      if (vistos.has(x)) continue;
      vistos.add(x); pessoas.push({ id: x, sub });
    }
    if (!pessoas.length) continue;
    // a equipa toda; com responsáveis, cada um com a sua parte (subequipas)
    G.push({ chave: e.id, titulo: nomeDaEquipa(e), todos: pessoas.map((x) => x.id), pessoas });
    if (Object.keys(e.chefias ?? {}).length) for (const c of arv) if (c.tecnicos.length) {
      const g = grupoDe(c.id);
      if (g.length > 1 && g.length < pessoas.length) G.push({ chave: `${e.id}:${c.id}`, titulo: `Equipa de ${nomeDe(c.id).split(" ")[0]}`, todos: g, pessoas: [] });
    }
  }
  const soltos = TECS.filter((x) => !vistos.has(x.id)).map((x) => ({ id: x.id, sub: false }));
  if (soltos.length) G.push({ chave: "-", titulo: "Sem equipa", todos: [], pessoas: soltos });
  return G;
}

export function EscolherQuem({ tecs, tecTarefa, nome, escolher, abrir, gatilho, className, rotulo }: {
  tecs: readonly string[]; tecTarefa?: string | null; nome: string; escolher: (tecs: string[]) => void;
  /** «Mais opções (horas, pontos)»: abre a microtarefa no painel */ abrir?: () => void;
  /** o botão (por omissão: as iniciais de quem faz) */ gatilho?: ReactNode; className?: string;
  /** o nome do botão para leitores de ecrã (por omissão «Quem faz …») */ rotulo?: string;
}) {
  useEquipasObra();
  const [aberto, setAberto] = useState(false);
  const [q, setQ] = useState("");
  // as escolhas enquanto a janela está aberta (null fechada): gravam-se todas ao fechar
  const [sel, setSel] = useState<string[] | null>(null);
  const G = useMemo(() => (aberto ? gruposDeQuem() : []), [aberto]);
  const atual = sel ?? [...tecs];
  const marcado = new Set(atual);
  const dono = tecTarefa ? nomeDe(tecTarefa) : null;
  const vale = (id: string) => !q.trim() || sem(nomeDe(id)).includes(sem(q.trim()));
  const trocar = (id: string) => setSel(marcado.has(id) ? atual.filter((x) => x !== id) : [...atual, id]);
  const todosMarcados = (L: readonly string[]) => L.length > 0 && L.every((x) => marcado.has(x));
  const trocarGrupo = (L: readonly string[]) => setSel(todosMarcados(L) ? atual.filter((x) => !L.includes(x)) : [...new Set([...atual, ...L])]);
  const mudou = (L: readonly string[]) => L.length !== tecs.length || L.some((x, i) => x !== tecs[i]);
  const fechar = () => { if (sel && mudou(sel)) escolher(sel); setSel(null); setAberto(false); setQ(""); };
  // se a janela desaparecer aberta (o painel fecha), o que estava marcado não se perde
  const pendente = useRef<(() => void) | null>(null);
  pendente.current = sel && mudou(sel) ? () => escolher(sel) : null;
  useEffect(() => () => pendente.current?.(), []);
  const titulo = tecs.length ? `Quem faz: ${quemPorEquipas(tecs)}` : `Quem faz: ${dono ?? "o técnico da tarefa"}`;

  return (
    <Popover open={aberto} onOpenChange={(v) => { if (v) { setSel([...tecs]); setAberto(true); } else fechar(); }}>
      <PopoverTrigger asChild>
        <button type="button" aria-label={rotulo ?? `Quem faz ${nome}`} title={titulo}
          className={cn("flex h-7 min-w-7 shrink-0 items-center justify-center rounded-full px-0.5 hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary",
            tecs.length ? "text-primary" : "text-muted-foreground", className)}>
          {gatilho ?? (tecs.length ? (
            <span className="flex items-center">
              {tecs.slice(0, 3).map((x, j) => <span key={x} className={j ? "-ml-2" : ""}><AvatarTec id={x} tam="h-6 w-6" /></span>)}
              {tecs.length > 3 && <span className="-ml-2 grid h-6 w-6 place-items-center rounded-full bg-muted text-[10px] font-semibold text-muted-foreground ring-2 ring-card">+{tecs.length - 3}</span>}
            </span>
          ) : <UserRound className="h-3.5 w-3.5" aria-hidden="true" />)}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex max-h-[min(32rem,calc(100vh-6rem))] w-[min(22rem,calc(100vw-2rem))] flex-col overflow-hidden rounded-2xl p-0">
        <div className="space-y-2 border-b border-border p-3">
          <p className="truncate text-sm font-semibold">Quem faz {nome}</p>
          <label className="flex h-9 items-center gap-2 rounded-xl border border-input bg-background px-2.5 focus-within:ring-2 focus-within:ring-primary">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Procurar pessoa" aria-label="Procurar pessoa" className="min-w-0 flex-1 bg-transparent text-sm outline-none" />
          </label>
        </div>
        <div role="group" aria-label={`Quem faz ${nome}`} className="min-h-0 flex-1 overflow-y-auto p-1.5">
          {!q.trim() && (
            <button type="button" role="menuitemradio" aria-checked={!atual.length} onClick={() => setSel([])}
              className={cn("flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm hover:bg-muted", !atual.length && "bg-primary/[0.06]")}>
              {tecTarefa ? <AvatarTec id={tecTarefa} tam="h-7 w-7" /> : <span className="grid h-7 w-7 place-items-center rounded-full bg-muted"><UserRound className="h-4 w-4" aria-hidden="true" /></span>}
              <span className="min-w-0 flex-1"><span className="block truncate font-medium">{dono ?? "O técnico da tarefa"}</span><span className="block text-xs text-muted-foreground">O técnico da tarefa</span></span>
              {!atual.length && <Check className="h-4 w-4 text-primary" aria-hidden="true" />}
            </button>
          )}
          {G.map((g) => {
            const ps = g.pessoas.filter((x) => vale(x.id));
            const comGrupo = g.todos.length > 1 && !q.trim();
            if (!ps.length && !comGrupo) return null;
            const tudo = todosMarcados(g.todos);
            return (
              <div key={g.chave} className="mt-1.5">
                <div className="flex items-center gap-2 px-2.5 pb-0.5 pt-1.5">
                  <span className="min-w-0 flex-1 truncate text-xs font-semibold uppercase tracking-wide text-muted-foreground">{g.titulo}</span>
                  {comGrupo && (
                    <button type="button" aria-pressed={tudo} onClick={() => trocarGrupo(g.todos)}
                      className={cn("inline-flex h-7 shrink-0 items-center gap-1 rounded-full border px-2.5 text-xs font-medium",
                        tudo ? "border-primary bg-primary text-primary-foreground" : "border-border text-foreground hover:border-primary/50 hover:bg-primary/[0.05]")}>
                      <Users className="h-3.5 w-3.5" aria-hidden="true" />{tudo ? "Toda a equipa" : `Toda (${g.todos.length})`}
                    </button>
                  )}
                </div>
                {ps.map((x) => {
                  const on = marcado.has(x.id);
                  return (
                    <button key={x.id} type="button" role="menuitemcheckbox" aria-checked={on} onClick={() => trocar(x.id)}
                      className={cn("flex w-full items-center gap-2.5 rounded-xl py-1.5 pr-2.5 text-left text-sm hover:bg-muted", x.sub ? "pl-7" : "pl-2.5", on && "bg-primary/[0.06]")}>
                      <span aria-hidden="true" className={cn("grid h-5 w-5 shrink-0 place-items-center rounded-md border", on ? "border-primary bg-primary text-primary-foreground" : "border-input bg-background")}>
                        {on && <Check className="h-3.5 w-3.5" />}
                      </span>
                      <AvatarTec id={x.id} tam="h-7 w-7" />
                      <span className="min-w-0 flex-1 truncate">{nomeDe(x.id)}</span>
                      {x.id === tecTarefa && <span className="shrink-0 text-xs text-muted-foreground">da tarefa</span>}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
        <div className="flex items-center gap-2 border-t border-border p-2.5">
          <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
            {atual.length ? `${atual.length} ${atual.length === 1 ? "pessoa" : "pessoas"}` : `Faz ${dono ? dono.split(" ")[0] : "o técnico da tarefa"}`}
          </span>
          {abrir && <button type="button" onClick={() => { fechar(); abrir(); }} className="shrink-0 rounded-full px-2.5 py-1.5 text-xs font-medium text-primary hover:bg-primary/[0.06]">Horas e pontos…</button>}
          <button type="button" onClick={fechar} className="h-8 shrink-0 rounded-full bg-primary px-3.5 text-xs font-semibold text-primary-foreground hover:bg-primary/90">Feito</button>
        </div>
      </PopoverContent>
    </Popover>
  );
}
