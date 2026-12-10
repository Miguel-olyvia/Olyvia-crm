// 10/12 (Rúben: «não gosto de bolinhas, quero ver tal como está no Controlo de Gestão mas melhor»). O Cérebro como painel, no padrão do
// Controlo de Gestão: em cima a faixa com o estado e os quatro números (que filtram), depois os seis agentes (tocar num filtra as obras)
// e por fim as obras, das que mais precisam para as que menos, com «Decidir na obra» (aceitar e recusar fazem-se na fita dos agentes,
// no topo do Estúdio da obra: é lá que a proposta tem o impacto e os botões).
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ChevronDown, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { agente, type AgenteId } from "@/emylia/estudioObra/agentes";
import { Avatar as RoboAgente } from "@/emylia/estudioObra/FitaAgentes";
import { nomeDoDegrau, type ObraCerebro, type ResumoAgente } from "./grafoConhecimento";
import {
  ROTULO_MODO, agruparPropostas, feitosDaVista, obrasDaVista, oQuePede,
  type FiltroCerebro, type GrupoPropostas, type Indicadores, type VistaCerebro,
} from "./painelCerebro";

const hora = (d: Date | string) => new Date(d).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" });
const n = (x: number) => x.toLocaleString("pt-PT");
const plural = (x: number, um: string, varios: string) => `${n(x)} ${x === 1 ? um : varios}`;
const linkObra = (numero: number) => `/negocios?vista=operacoes&obra=${numero}`;
const linkNegocio = (numero: number) => `/negocios?negocio=${numero}`;
const FOCO = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background";

/** A cor de cada modo (a mesma lógica do Controlo de Gestão: âmbar pede atenção, violeta vai acontecer, cinzento é só para saber). */
const TOM_MODO: Record<GrupoPropostas["modo"], string> = {
  pede: "bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-300",
  prazo: "bg-violet-100 text-violet-900 dark:bg-violet-500/15 dark:text-violet-200",
  ja: "bg-emerald-100 text-emerald-900 dark:bg-emerald-500/15 dark:text-emerald-300",
  ver: "bg-muted text-muted-foreground",
};

// ------------------------------------------------------------------ a faixa do topo

const CARTOES: { vista: VistaCerebro; titulo: string; valor: (i: Indicadores) => number; sub: (i: Indicadores) => string; cor: string }[] = [
  { vista: "pede", titulo: "Decisões à espera", valor: (i) => i.pede, sub: (i) => (i.pede ? `em ${plural(i.obrasComDecisao, "obra", "obras")}` : "nada à espera de ti"), cor: "#f59e0b" },
  { vista: "prazo", titulo: "Aplicam-se às 18h", valor: (i) => i.prazo, sub: () => "se ninguém recusar antes", cor: "#a78bfa" },
  { vista: "todas", titulo: "Todas as propostas", valor: (i) => i.todas, sub: (i) => `em ${plural(i.obrasComPropostas, "obra", "obras")}`, cor: "#60a5fa" },
  { vista: "feitas", titulo: "Feitas hoje", valor: (i) => i.feitas, sub: () => "pelos agentes, sozinhos ou aceites", cor: "#34d399" },
];

export function FaixaCerebro({ ind, obras, vista, onVista, onVerLista }: {
  ind: Indicadores; obras: ObraCerebro[]; vista: VistaCerebro; onVista(v: VistaCerebro): void; onVerLista(): void;
}) {
  const estado = ind.pede > 0 ? { rot: "Precisa de ti", cor: "bg-amber-400", txt: "text-amber-200" }
    : ind.prazo > 0 ? { rot: "A andar", cor: "bg-violet-300", txt: "text-violet-200" }
    : { rot: "Em dia", cor: "bg-emerald-400", txt: "text-emerald-200" };
  // as três obras que mais precisam (as mesmas do topo da lista das decisões)
  const topo = useMemo(() => obrasDaVista(obras, { vista: ind.pede ? "pede" : "todas", agente: null, texto: "" }).slice(0, 3), [obras, ind.pede]);

  return (
    <section aria-labelledby="cerebro-estado" className="overflow-hidden rounded-3xl bg-gradient-to-br from-[#241452] via-[#2d1a6b] to-[#3b1f86] p-4 text-white shadow-md sm:p-6">
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span className={cn("inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-xs font-bold uppercase tracking-wide", estado.txt)}>
          <span className={cn("h-2 w-2 rounded-full", estado.cor)} aria-hidden="true" />{estado.rot}
        </span>
        <span className="text-white/80">{plural(ind.obrasComPropostas, "obra com propostas", "obras com propostas")}</span>
      </p>
      <h2 id="cerebro-estado" className="mt-2 text-2xl font-semibold leading-tight tracking-tight sm:text-3xl">
        {ind.pede > 0
          ? <><span className="text-amber-300 tabular-nums">{n(ind.pede)}</span> {ind.pede === 1 ? "decisão dos agentes à espera" : "decisões dos agentes à espera"}</>
          : "Nenhuma decisão à espera de ti"}
      </h2>

      {topo.length > 0 && (
        <ul className="mt-4 space-y-2" aria-label="As obras que mais precisam">
          {topo.map(({ obra, pede, propostas }) => {
            const g = agruparPropostas(propostas)[0];
            return (
              <li key={obra.numero}>
                <Link to={linkObra(obra.numero)} className={cn("flex min-h-11 items-center gap-3 rounded-xl border border-white/10 bg-white/[0.07] px-3 py-2 text-sm transition hover:bg-white/[0.12]", FOCO)}>
                  <span className={cn("h-2 w-2 shrink-0 rounded-full", pede ? "bg-amber-400" : "bg-white/50")} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">Obra {obra.numero} · {obra.nome}</span>
                    {g && <span className="block truncate text-white/75">{plural(pede || propostas.length, pede ? "decisão" : "proposta", pede ? "decisões" : "propostas")} · mais comum: {g.tipo.toLowerCase()}</span>}
                  </span>
                  <span className="hidden shrink-0 text-xs font-semibold text-white/85 sm:inline">Decidir na obra</span>
                  <ArrowRight className="h-4 w-4 shrink-0 text-white/80" aria-hidden="true" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}

      <div className="mt-5 grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4" role="group" aria-label="Filtrar a lista das obras">
        {CARTOES.map((c, i) => {
          const on = vista === c.vista;
          return (
            <button key={c.vista} type="button" aria-pressed={on} onClick={() => { onVista(c.vista); onVerLista(); }}
              className={cn("group relative flex min-h-[112px] flex-col rounded-2xl border bg-white/[0.06] p-3 text-left transition hover:bg-white/[0.11] sm:p-4", FOCO,
                on ? "border-white/70 bg-white/[0.14]" : "border-white/10")}
              style={{ boxShadow: `inset 0 3px 0 ${c.cor}` }}>
              <span className="flex items-center gap-2 text-[13px] font-semibold text-white/90">
                <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full border border-white/40 text-[11px]" aria-hidden="true">{i + 1}</span>
                {c.titulo}
              </span>
              <span className="mt-1.5 text-2xl font-bold tabular-nums sm:text-3xl">{n(c.valor(ind))}</span>
              <span className="mt-auto pt-1 text-xs leading-snug text-white/75">{on ? "A mostrar na lista" : c.sub(ind)}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ os seis agentes

export function CartoesAgentes({ agentes, obras, escolhido, onEscolher }: {
  agentes: ResumoAgente[]; obras: ObraCerebro[]; escolhido: AgenteId | null; onEscolher(a: AgenteId | null): void;
}) {
  return (
    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {agentes.map((a) => {
        const on = escolhido === a.id;
        const pede = oQuePede(obras, a.id, 2);
        // sem nada nas obras não há o que filtrar: o cartão fica só para ler (e mais calmo)
        const ativo = a.propostas > 0 || a.feitos > 0 || on;
        const Cartao = ativo ? "button" : "div";
        return (
          <li key={a.id} className="min-w-0">
            <Cartao {...(ativo ? { type: "button" as const, "aria-pressed": on, onClick: () => onEscolher(on ? null : a.id) } : {})}
              className={cn("flex h-full w-full flex-col rounded-2xl border bg-card p-4 text-left shadow-sm transition", ativo && cn("hover:border-primary/50 hover:shadow", FOCO),
                on ? "border-primary ring-2 ring-primary/30" : "border-border")}
              style={{ borderTopColor: a.cor, borderTopWidth: 3 }}>
              <span className="flex items-start gap-3">
                <RoboAgente id={a.id} tam="h-10 w-10" />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-base font-semibold">{a.nome}</span>
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground" title="A autonomia mais comum nas obras">
                      {nomeDoDegrau(a.degrau)}{a.degrauVaria ? " *" : ""}
                    </span>
                  </span>
                  <span className="mt-0.5 block text-[13px] leading-snug text-muted-foreground">Vigia {a.vigia}.</span>
                </span>
              </span>
              <span className="mt-3 grid grid-cols-3 gap-2 border-t border-border pt-3 text-center">
                <Numero valor={a.pedem} rot={a.pedem === 1 ? "pede decisão" : "pedem decisão"} forte={a.pedem > 0} />
                <Numero valor={a.propostas} rot={a.propostas === 1 ? "proposta" : "propostas"} />
                <Numero valor={a.feitos} rot={a.feitos === 1 ? "feita hoje" : "feitas hoje"} />
              </span>
              <span className="mt-3 block min-h-[2.5rem] text-[13px]">
                {pede.length === 0 ? <span className="text-muted-foreground">Sem nada a propor nas obras.</span>
                  : pede.map((p) => (
                    <span key={p.tipo} className="flex items-baseline gap-2 leading-snug">
                      <b className="w-10 shrink-0 text-right font-semibold tabular-nums">{n(p.n)}</b>
                      <span className="min-w-0 truncate">{p.tipo}</span>
                    </span>
                  ))}
              </span>
              {ativo && (
                <span className="mt-3 inline-flex items-center gap-1 text-[13px] font-semibold text-primary">
                  {on ? <>A mostrar só este agente <X className="h-3.5 w-3.5" aria-hidden="true" /></> : <>Ver as obras deste agente <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" /></>}
                </span>
              )}
            </Cartao>
          </li>
        );
      })}
    </ul>
  );
}

function Numero({ valor, rot, forte }: { valor: number; rot: string; forte?: boolean }) {
  return (
    <span className="min-w-0">
      <span className={cn("block text-xl font-bold tabular-nums", forte ? "text-amber-700 dark:text-amber-400" : valor ? "text-foreground" : "text-muted-foreground")}>{n(valor)}</span>
      <span className="block text-[11px] leading-tight text-muted-foreground">{rot}</span>
    </span>
  );
}

// ------------------------------------------------------------------ as obras

const DESCRICAO: Record<VistaCerebro, string> = {
  pede: "As propostas que esperam por ti. Primeiro as obras com mais decisões.",
  prazo: "O agente aplica-as sozinho às 18h, se ninguém recusar antes.",
  todas: "Tudo o que os agentes propõem e observam. As decisões vêm primeiro.",
  feitas: "O que os agentes aplicaram hoje, sozinhos ou depois de aceite.",
};
const NOME_VISTA: Record<VistaCerebro, string> = { pede: "Decisões à espera", prazo: "Aplicam-se às 18h", todas: "Todas as propostas", feitas: "Feitas hoje" };
const PAGINA = 10;

export function ListaObras({ obras, filtro, onFiltro }: { obras: ObraCerebro[]; filtro: FiltroCerebro; onFiltro(f: Partial<FiltroCerebro>): void }) {
  const lista = useMemo(() => obrasDaVista(obras, filtro), [obras, filtro]);
  const feitos = useMemo(() => feitosDaVista(obras, filtro.agente), [obras, filtro.agente]);
  const [mostrar, setMostrar] = useState(PAGINA);
  useEffect(() => setMostrar(PAGINA), [filtro.vista, filtro.agente, filtro.texto]);
  const ag = filtro.agente ? agente(filtro.agente) : null;
  const total = filtro.vista === "feitas" ? feitos.length : lista.length;

  return (
    <div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2" aria-label="Filtros ativos">
          <span className="inline-flex min-h-9 items-center rounded-full bg-primary/10 px-3 text-[13px] font-semibold text-primary">{NOME_VISTA[filtro.vista]}</span>
          {ag && (
            <button type="button" onClick={() => onFiltro({ agente: null })} className={cn("inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-[13px] font-medium hover:bg-muted", FOCO)}>
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: ag.cor }} aria-hidden="true" />
              Agente {ag.nome}<X className="h-3.5 w-3.5" aria-hidden="true" /><span className="sr-only">: tirar o filtro</span>
            </button>
          )}
          <span className="text-[13px] text-muted-foreground" role="status">{filtro.vista === "feitas" ? plural(total, "feita", "feitas") : plural(total, "obra", "obras")}</span>
        </div>
        {filtro.vista !== "feitas" && (
          <label className="relative block w-full sm:w-72">
            <span className="sr-only">Procurar obra pelo nome ou número</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input type="search" value={filtro.texto} onChange={(e) => onFiltro({ texto: e.target.value })} placeholder="Procurar obra ou cliente…"
              className="min-h-11 w-full rounded-xl border border-border bg-card pl-9 pr-3 text-sm shadow-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/30" />
          </label>
        )}
      </div>
      <p className="mt-2 text-sm text-muted-foreground">{DESCRICAO[filtro.vista]}</p>

      {filtro.vista === "feitas" ? (
        feitos.length === 0 ? <Vazio texto={ag ? `Hoje o agente ${ag.nome} ainda não fez nada.` : "Hoje os agentes ainda não fizeram nada."} /> : (
          <ol className="mt-3 divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
            {feitos.slice(0, mostrar).map((f, i) => {
              const a = f.agente ? agente(f.agente) : null;
              return (
                <li key={`${f.obra.numero}-${f.quando}-${i}`} className="flex gap-3 p-3 text-sm sm:p-4">
                  <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: a?.cor ?? "#8f89ad" }} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block leading-snug">{f.texto}</span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      {f.quando ? `${hora(f.quando)} · ` : ""}{a ? `Agente ${a.nome}` : "Agentes"} · {f.auto ? "sozinho" : `aceite por ${f.quem ?? "alguém"}`}
                    </span>
                  </span>
                  <Link to={linkObra(f.obra.numero)} className={cn("inline-flex min-h-11 shrink-0 items-center gap-1 rounded-lg px-2 text-[13px] font-semibold text-primary hover:bg-primary/5", FOCO)}>
                    Obra {f.obra.numero}<ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Link>
                </li>
              );
            })}
          </ol>
        )
      ) : lista.length === 0 ? (
        <Vazio texto={filtro.texto ? "Nenhuma obra com esse nome ou número." : filtro.vista === "pede" ? "Nenhuma decisão à espera. Os agentes estão em dia." : "Os agentes não têm nada a propor aqui."} />
      ) : (
        <ul className="mt-3 space-y-3">
          {lista.slice(0, mostrar).map((x) => <CartaoObra key={x.obra.numero} {...x} vista={filtro.vista} />)}
        </ul>
      )}

      {total > mostrar && (
        <button type="button" onClick={() => setMostrar((m) => m + PAGINA)} className={cn("mt-3 inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-border bg-card text-sm font-semibold hover:bg-muted", FOCO)}>
          Mostrar mais {Math.min(PAGINA, total - mostrar)} <span className="font-normal text-muted-foreground">({n(total - mostrar)} por ver)</span>
        </button>
      )}
    </div>
  );
}

function Vazio({ texto }: { texto: string }) {
  return <p className="mt-3 rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">{texto}</p>;
}

function CartaoObra({ obra, propostas, pede, prazo, vista }: { obra: ObraCerebro; propostas: ObraCerebro["propostas"]; pede: number; prazo: number; vista: VistaCerebro }) {
  const [aberto, setAberto] = useState(false);
  const grupos = useMemo(() => agruparPropostas(propostas), [propostas]);
  const resumo = grupos.slice(0, 3);
  const principal = vista === "pede" || pede ? { v: pede, rot: pede === 1 ? "decisão" : "decisões" } : vista === "prazo" || prazo ? { v: prazo, rot: "às 18h" } : { v: propostas.length, rot: propostas.length === 1 ? "proposta" : "propostas" };
  const borda = pede ? "#f59e0b" : prazo ? "#a78bfa" : "hsl(var(--border))";
  const idLista = `cerebro-obra-${obra.numero}`;

  return (
    <li className="rounded-2xl border border-border bg-card shadow-sm" style={{ borderLeftColor: borda, borderLeftWidth: 4 }}>
      <div className="flex gap-3 p-3 sm:p-4">
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[15px] font-semibold">{obra.nome || `Obra ${obra.numero}`}</h3>
          <p className="text-[13px] text-muted-foreground">Obra {obra.numero}{obra.estado ? ` · ${obra.estado}` : ""}{obra.fim ? ` · acaba ${obra.fim}` : ""}</p>
          <ul className="mt-2 space-y-1 text-[13px]">
            {resumo.map((g) => <LinhaGrupo key={`${g.agente}${g.tipo}`} g={g} />)}
            {grupos.length > resumo.length && <li className="pl-[18px] text-muted-foreground">e mais {plural(grupos.length - resumo.length, "tipo", "tipos")} de proposta</li>}
          </ul>
        </div>
        <div className="shrink-0 text-right">
          <span className={cn("block text-2xl font-bold tabular-nums leading-none", pede ? "text-amber-700 dark:text-amber-400" : "text-foreground")}>{n(principal.v)}</span>
          <span className="text-[11px] text-muted-foreground">{principal.rot}</span>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-border px-3 py-2 sm:px-4">
        <Link to={linkObra(obra.numero)} className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm transition hover:bg-primary/90", FOCO)}>
          {pede ? "Decidir na obra" : "Abrir a obra"}<ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
        <button type="button" aria-expanded={aberto} aria-controls={idLista} onClick={() => setAberto((x) => !x)}
          className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-medium text-foreground hover:bg-muted", FOCO)}>
          {aberto ? "Esconder" : `Ver ${plural(propostas.length, "proposta", "propostas")}`}
          <ChevronDown className={cn("h-4 w-4 transition-transform", aberto && "rotate-180")} aria-hidden="true" />
        </button>
        <Link to={linkNegocio(obra.numero)} className={cn("ml-auto inline-flex min-h-11 items-center rounded-xl px-3 text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground", FOCO)}>O negócio</Link>
      </div>
      {aberto && (
        <div id={idLista} className="space-y-3 border-t border-border bg-muted/30 p-3 sm:p-4">
          {grupos.map((g) => (
            <div key={`${g.agente}${g.tipo}`}>
              <LinhaGrupo g={g} como="div" />
              <ul className="ml-[18px] mt-1 space-y-0.5 text-[13px] text-muted-foreground">
                {g.propostas.slice(0, 12).map((p, i) => <li key={i} className="leading-snug">{p.titulo}</li>)}
                {g.propostas.length > 12 && <li>e mais {g.propostas.length - 12}</li>}
              </ul>
            </div>
          ))}
          <p className="text-xs text-muted-foreground">Aceitar ou recusar faz-se na fita dos agentes, no topo do Estúdio da obra.</p>
        </div>
      )}
    </li>
  );
}

function LinhaGrupo({ g, como = "li" }: { g: GrupoPropostas; como?: "li" | "div" }) {
  const a = agente(g.agente);
  const El = como;
  return (
    <El className="flex min-w-0 items-center gap-2">
      <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: a.cor }} title={`Agente ${a.nome}`} aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate"><b className="font-semibold tabular-nums">{n(g.propostas.length)}</b> {g.tipo} <span className="text-muted-foreground">· {a.nome}</span></span>
      <span className={cn("shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-semibold", TOM_MODO[g.modo])}>{ROTULO_MODO[g.modo]}</span>
    </El>
  );
}
