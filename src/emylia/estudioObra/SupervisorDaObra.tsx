// 30/11 (Rúben: «no Estúdio da obra falta o gestor de obra atribuir o supervisor de obra; por baixo dos KPIs, com botão direto para ligar
// para o contacto. Esta função só tem permissão para validar as tarefas, criar imprevistos e falar com o cliente»).
// O cartão por baixo do pulso: quem é o supervisor, o botão «Ligar» (tel:) e, para quem planeia a obra, escolher ou mudar a pessoa do RH.
// O id fica em d.f.supervisor_obra (é ele que dá as permissões: supervisorObra.ts e, no servidor, fn_neg_sou_supervisor); o nome e o
// telefone ficam também no negócio, para quem não lê o RH (o técnico, o próprio supervisor) ver e ligar.
import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { HardHat, Phone, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { usePessoas } from "@/hooks/usePessoas";
import type { Negocio } from "../motor";
import type { Ctx } from "../pecas";
import { podeNeg } from "../permissoes";
import { CHAVE_SUPERVISOR_OBRA, souSupervisorDe } from "../supervisorObra";
import { useReduzir } from "../movimento";

/** Os cargos que soam a supervisão de obra vêm primeiro na lista. */
export const CARGO_DE_SUPERVISAO = /supervis|encarregad|chefe de (obra|equipa)|diretor de obra|director de obra|gestor de obra|coordenador de obra/i;

export interface CandidatoSupervisor { id: string; nome: string; cargo: string | null; tel: string | null }

/** Os candidatos: as pessoas ativas do RH, primeiro as de cargo de supervisão; filtradas pelo que se escreve (nome ou cargo). */
export function candidatosSupervisor(L: readonly CandidatoSupervisor[], q: string): { supervisao: CandidatoSupervisor[]; outras: CandidatoSupervisor[] } {
  const n = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const termo = n(q.trim());
  const ok = L.filter((x) => !termo || n(x.nome).includes(termo) || n(x.cargo ?? "").includes(termo)).sort((a, b) => a.nome.localeCompare(b.nome, "pt"));
  return { supervisao: ok.filter((x) => CARGO_DE_SUPERVISAO.test(x.cargo ?? "")), outras: ok.filter((x) => !CARGO_DE_SUPERVISAO.test(x.cargo ?? "")) };
}

/** O número para o tel: (só dígitos e o +). */
export const telDe = (t: string | null | undefined): string | null => {
  const s = (t ?? "").replace(/[^\d+]/g, "");
  return s.replace(/\D/g, "").length >= 9 ? s : null;
};

export function SupervisorDaObra({ ctx, d, embutido = false }: { ctx: Ctx; d: Negocio; /** 14/12: dentro do cartão comum com o gestor (sem borda própria) */ embutido?: boolean }) {
  const { S, A, run } = ctx;
  const reduzir = useReduzir();
  const planeia = podeNeg(S.role, "obra.planear");
  const [escolher, setEscolher] = useState(false);
  // o nome e o telefone gravados no negócio ao escolher (o RH só se lê ao abrir a escolha: quem não o lê também vê e liga)
  const id = d.f[CHAVE_SUPERVISOR_OBRA] || null;
  const nome = d.f[`${CHAVE_SUPERVISOR_OBRA}_nome`] || (id ? "A pessoa escolhida" : null);
  const tel = telDe(d.f[`${CHAVE_SUPERVISOR_OBRA}_tel`]);
  const eu = souSupervisorDe(d);
  const escolherPessoa = (x: CandidatoSupervisor | null) => {
    run(() => A.supervisorObra(d.id, x ? { id: x.id, nome: x.nome, tel: x.tel } : null));
    setEscolher(false);
  };
  // quem não planeia e a obra não tem supervisor: nada a mostrar (não há o que fazer)
  if (!id && !planeia) return null;

  return (
    <section aria-label="Supervisor de obra" className={cn("min-w-0 p-3 sm:p-4", !embutido && "rounded-3xl cartao")}>
      <div className="flex flex-wrap items-center gap-3">
        <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-2xl", id ? "bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300" : "bg-muted text-muted-foreground")} aria-hidden="true">
          <HardHat className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1 basis-48">
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">Supervisor de obra</p>
          {id ? (
            <>
              <p className="truncate text-[15px] font-semibold">{nome}{eu && <span className="ml-2 rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">é você</span>}</p>
              <p className="text-sm text-muted-foreground">Valida tarefas, regista imprevistos, fala com o cliente</p>
            </>
          ) : (
            <>
              <p className="text-[15px] font-semibold text-muted-foreground">Sem supervisor</p>
              <p className="text-sm text-muted-foreground">Quem escolher valida as tarefas e regista imprevistos</p>
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {id && !eu && (tel
            ? <Button asChild className="min-h-11 rounded-full"><a href={`tel:${tel}`} aria-label={`Ligar a ${nome}, ${tel}`}><Phone className="mr-1.5 h-4 w-4" aria-hidden="true" />Ligar<span className="ml-1.5 hidden font-normal tabular-nums opacity-85 sm:inline">{tel}</span></a></Button>
            : <Button type="button" variant="outline" className="min-h-11 rounded-full" disabled title="Sem telefone de trabalho no RH ao escolher"><Phone className="mr-1.5 h-4 w-4" aria-hidden="true" />Sem telefone</Button>)}
          {planeia && <Button type="button" variant={id ? "ghost" : "outline"} className="min-h-11 rounded-full" aria-expanded={escolher} onClick={() => setEscolher((x) => !x)}>{id ? "Mudar" : "Atribuir supervisor"}</Button>}
        </div>
      </div>

      <AnimatePresence initial={false}>
        {planeia && escolher && (
          <motion.div initial={reduzir ? false : { opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden">
            <EscolherPessoaRh atual={id} escolher={escolherPessoa} fechar={() => setEscolher(false)} />
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

/** 14/12: o que muda entre a escolha do supervisor e a do gestor da obra (GestorDaObra.tsx). */
export interface OpcoesEscolha { primeiro?: (x: CandidatoSupervisor) => boolean; tituloPrimeiro?: string; tirar?: string; nota?: string }

/** A escolha da pessoa do RH (só montada ao abrir: lê o RH, usePessoas). Por omissão, a do supervisor de obra. */
export function EscolherPessoaRh({ atual, escolher, fechar, opcoes = {} }: { atual: string | null; escolher: (x: CandidatoSupervisor | null) => void; fechar: () => void; opcoes?: OpcoesEscolha }) {
  const { pessoas, loading } = usePessoas();
  const [q, setQ] = useState("");
  const hoje = new Date().toISOString().slice(0, 10);
  const todos = useMemo<CandidatoSupervisor[]>(() => pessoas
    .filter((p) => !p.data_saida || p.data_saida >= hoje)
    .map((p) => ({ id: p.id, nome: (p.nome_completo || `${p.primeiro_nome ?? ""} ${p.apelido ?? ""}`).trim(), cargo: p.cargo ?? null, tel: p.telefone_trabalho ?? null }))
    .filter((p) => !!p.nome), [pessoas, hoje]);
  const grupos0 = candidatosSupervisor(todos.filter((x) => x.id !== atual), q);
  const { supervisao, outras } = opcoes.primeiro
    ? { supervisao: [...grupos0.supervisao, ...grupos0.outras].filter(opcoes.primeiro).sort((a, b) => a.nome.localeCompare(b.nome, "pt")), outras: [...grupos0.supervisao, ...grupos0.outras].filter((x) => !opcoes.primeiro!(x)).sort((a, b) => a.nome.localeCompare(b.nome, "pt")) }
    : grupos0;
  const id = atual;
  const escolherPessoa = escolher;
  return (
    <div className="mt-3 space-y-2 border-t border-border pt-3">
      <label className="relative block">
        <span className="sr-only">Procurar no RH</span>
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Procurar pelo nome ou cargo"
          className="h-11 w-full rounded-xl border border-input bg-background pl-9 pr-3 text-[15px] outline-none focus:border-primary focus:ring-2 focus:ring-primary/20" />
      </label>
      <div className="max-h-72 space-y-3 overflow-y-auto pr-1">
        {[{ t: opcoes.tituloPrimeiro ?? "Supervisores e encarregados", L: supervisao }, { t: supervisao.length ? "Outras pessoas" : "Pessoas do RH", L: outras }].filter((g) => g.L.length).map((g) => (
          <div key={g.t}>
            <p className="px-1 pb-1 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">{g.t}</p>
            <ul className="space-y-1">
              {g.L.slice(0, q.trim() ? 30 : 8).map((x) => (
                <li key={x.id}>
                  <button type="button" onClick={() => escolherPessoa(x)} className="flex min-h-11 w-full items-center gap-3 rounded-xl px-2 text-left hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-muted text-xs font-semibold" aria-hidden="true">{x.nome.split(/\s+/).map((s) => s[0]).slice(0, 2).join("").toUpperCase()}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-medium">{x.nome}</span>
                      <span className="block truncate text-xs text-muted-foreground">{x.cargo || "Sem cargo"}{telDe(x.tel) ? ` · ${x.tel}` : " · sem telefone"}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {!supervisao.length && !outras.length && <p className="px-1 text-sm text-muted-foreground">{loading ? "A carregar as pessoas do RH…" : todos.length ? "Ninguém com esse nome ou cargo." : "Sem pessoas no RH (ou sem acesso ao RH)."}</p>}
      </div>
      <div className="flex flex-wrap justify-between gap-2">
        {id ? <Button type="button" variant="ghost" className="min-h-10 rounded-full text-destructive" onClick={() => escolherPessoa(null)}><X className="mr-1 h-4 w-4" aria-hidden="true" />{opcoes.tirar ?? "Tirar o supervisor"}</Button> : <span />}
        <Button type="button" variant="ghost" className="min-h-10 rounded-full" onClick={fechar}>Fechar</Button>
      </div>
      <p className="text-xs text-muted-foreground">{opcoes.nota ?? "A conta da pessoa precisa de entrar nas Operações (perfil com negocios.obra.executar) para validar e registar."}</p>
    </div>
  );
}
