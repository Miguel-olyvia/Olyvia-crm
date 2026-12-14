// 14/12 (Rúben: «precisamos de uma área de monitorização onde vemos todos os logins feitos e que páginas visitaram e quanto tempo etc»).
// /monitorizacao, no padrão do Cérebro e do Controlo de Gestão: a faixa com o estado do registo e quatro números que filtram a lista
// (entradas hoje, pessoas ativas, tempo médio, agora na Olyvia); os filtros (período, pessoa, empresa); e três vistas:
//  · Entradas: quem, quando, quanto tempo e em que aparelho; abrir uma mostra a sequência das páginas;
//  · Pessoas: tempo e entradas de cada pessoa; escolher uma mostra as páginas dela e as entradas;
//  · Páginas: as mais usadas, com o tempo total e o médio.
// Tudo agregado no servidor e paginado (mon_resumo, mon_entradas, mon_pessoas, mon_paginas, mon_sessao). Só se lê a vista à vista,
// sem releituras automáticas (há «Atualizar»). Os filtros estão no endereço (o «voltar» funciona).
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ChevronDown, ChevronRight, KeyRound, Monitor, RefreshCw, Smartphone } from "lucide-react";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { useCompanyOpcional } from "@/contexts/CompanyContext";
import { useTranslation } from "@/hooks/useTranslation";
import { estadoDoRegisto, registoLigado } from "@/lib/monitorizacao/useRegistoNavegacao";
import {
  PERIODOS, ROTULO_PERIODO, VISTAS, intervalo, nomeDaPagina, tempo, type Periodo, type Vista,
} from "@/emylia/monitorizacao/monitorizacao";

const FOCO = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const n = (x: number | null | undefined) => (Number(x) || 0).toLocaleString("pt-PT");
const hora = (d: string | Date) => new Date(d).toLocaleTimeString("pt-PT", { hour: "2-digit", minute: "2-digit" });
const dia = (d: string | Date) => {
  const x = new Date(d); const hoje = new Date(); const ontem = new Date(); ontem.setDate(hoje.getDate() - 1);
  if (x.toDateString() === hoje.toDateString()) return "Hoje";
  if (x.toDateString() === ontem.toDateString()) return "Ontem";
  return x.toLocaleDateString("pt-PT", { day: "numeric", month: "short" });
};
const POR_PAGINA = 50;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type FonteMon = (nome: string, args: Record<string, unknown>) => Promise<{ data: any; error: { message: string; code?: string } | null }>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const rpcReal: FonteMon = (nome, args) => (supabase.rpc as any)(nome, args);
/** De onde vêm os dados: a base (por omissão) ou o exemplo do protótipo (/prototipo/monitorizacao). */
export const FonteMonitorizacao = createContext<FonteMon>(rpcReal);

interface Resumo {
  entradas: number; pessoas: number; tempo_medio: number; tempo_total: number; visitas: number; telemovel: number;
  entradas_hoje: number; agora: number;
  empresas: { id: string; nome: string; ligado: boolean }[];
  pessoas_lista: { id: string; nome: string }[];
}
interface LinhaEntrada { entrada: string; user_id: string; nome: string; empresa: string | null; inicio: string; fim: string; segundos: number; paginas: number; dispositivo: string; login: boolean; total: number }
interface LinhaPessoa { user_id: string; nome: string; entradas: number; segundos: number; paginas: number; ultima: string; telemovel: number; total: number }
interface LinhaPagina { pagina: string; visitas: number; pessoas: number; segundos: number; media: number; total: number }
interface Passo { pagina: string; entrou: string; segundos: number; dispositivo: string; login: boolean }

/** Lê uma lista paginada; «Mostrar mais» junta a página seguinte. Só lê quando `ativo` (a vista à vista). */
function useLista<T extends { total: number }>(nome: string, args: Record<string, unknown> | null, ativo: boolean, versao: number) {
  const [linhas, setLinhas] = useState<T[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aLer, setALer] = useState(false);
  const chave = JSON.stringify(args);
  const rpc = useContext(FonteMonitorizacao);
  const ler = useCallback(async (offset: number) => {
    if (!args) return;
    setALer(true);
    const { data, error } = await rpc(nome, { ...args, p_limite: POR_PAGINA, p_offset: offset });
    setALer(false);
    if (error) { setErro(error.message); return; }
    setErro(null);
    setLinhas((l) => (offset === 0 ? (data ?? []) : [...(l ?? []), ...(data ?? [])]));
  }, [nome, chave, rpc]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (ativo) { setLinhas(null); void ler(0); } }, [ativo, ler, versao]);
  const total = linhas?.[0]?.total ?? 0;
  return { linhas, erro, aLer, total, mais: () => ler(linhas?.length ?? 0) };
}

export default function Monitorizacao() {
  const { t } = useTranslation();
  const rpc = useContext(FonteMonitorizacao);
  const empresaAtiva = useCompanyOpcional()?.activeCompany ?? null;
  const [params, setParams] = useSearchParams();
  const vista: Vista = (VISTAS as readonly string[]).includes(params.get("ver") ?? "") ? params.get("ver") as Vista : "entradas";
  const periodo: Periodo = (PERIODOS as readonly string[]).includes(params.get("periodo") ?? "") ? params.get("periodo") as Periodo : "7d";
  const pessoa = params.get("pessoa");
  const agora = params.get("agora") === "1";
  // a empresa: a do endereço, «todas», ou a ativa
  const empresaUrl = params.get("empresa");
  const empresa = empresaUrl === "todas" ? null : empresaUrl ?? empresaAtiva?.id ?? null;
  const [versao, setVersao] = useState(0);
  const [lidoEm, setLidoEm] = useState<Date | null>(null);

  const mudar = useCallback((m: Record<string, string | null>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(m)) { if (v) p.set(k, v); else p.delete(k); }
    setParams(p, { replace: true });
  }, [params, setParams]);

  // o intervalo muda com o período (e com «Atualizar»)
  const { desde, ate } = useMemo(() => intervalo(periodo), [periodo, versao]); // eslint-disable-line react-hooks/exhaustive-deps
  const base = useMemo(() => ({ p_orgs: empresa ? [empresa] : null, p_desde: desde.toISOString(), p_ate: ate.toISOString() }), [empresa, desde, ate]);

  // os números do topo e as listas dos filtros
  const [resumo, setResumo] = useState<Resumo | null>(null);
  const [erroResumo, setErroResumo] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    void rpc("mon_resumo", { ...base, p_user: pessoa }).then(({ data, error }) => {
      if (!vivo) return;
      if (error) { setErroResumo(error.code === "42501" ? "sem-permissao" : error.message); return; }
      setErroResumo(null); setResumo(data as Resumo); setLidoEm(new Date());
    });
    return () => { vivo = false; };
  }, [base, pessoa, rpc]);

  const entradas = useLista<LinhaEntrada>("mon_entradas", { ...base, p_user: pessoa, p_agora: agora }, vista === "entradas" || (vista === "pessoas" && !!pessoa), versao);
  const pessoas = useLista<LinhaPessoa>("mon_pessoas", base, vista === "pessoas" && !pessoa, versao);
  const paginas = useLista<LinhaPagina>("mon_paginas", { ...base, p_user: pessoa }, vista === "paginas" || (vista === "pessoas" && !!pessoa), versao);

  const empresaInfo = resumo?.empresas.find((e) => e.id === (empresa ?? empresaAtiva?.id));
  const nomePessoa = pessoa ? resumo?.pessoas_lista.find((p) => p.id === pessoa)?.nome ?? "Pessoa" : null;
  const nomePag = useCallback((p: string) => nomeDaPagina(p, t), [t]);

  const verLista = () => window.setTimeout(() => document.getElementById("mon-lista")?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" }), 60);

  const cartoes: { id: string; titulo: string; valor: string; sub: string; on: boolean; cor: string; ir: () => void }[] = [
    { id: "hoje", titulo: "Entradas hoje", valor: n(resumo?.entradas_hoje), sub: "toca para ver a lista de hoje", cor: "#60a5fa",
      on: vista === "entradas" && periodo === "hoje" && !agora, ir: () => mudar({ ver: null, periodo: "hoje", agora: null }) },
    { id: "pessoas", titulo: "Pessoas ativas", valor: n(resumo?.pessoas), sub: `em ${ROTULO_PERIODO[periodo].toLowerCase()}`, cor: "#34d399",
      on: vista === "pessoas" && !pessoa, ir: () => mudar({ ver: "pessoas", pessoa: null, agora: null }) },
    { id: "media", titulo: "Tempo médio", valor: tempo(resumo?.tempo_medio), sub: "ativo, por entrada", cor: "#a78bfa",
      on: vista === "paginas", ir: () => mudar({ ver: "paginas", agora: null }) },
    { id: "agora", titulo: "Agora na Olyvia", valor: n(resumo?.agora), sub: "com uso nos últimos 5 min", cor: "#f59e0b",
      on: vista === "entradas" && agora, ir: () => mudar({ ver: null, agora: "1" }) },
  ];

  // ligar ou desligar o registo na empresa
  const [aMudar, setAMudar] = useState(false);
  const [confirmar, setConfirmar] = useState(false);
  const orgDoInterruptor = empresa ?? empresaAtiva?.id ?? null;
  const mudarRegisto = async (ligar: boolean) => {
    if (!orgDoInterruptor) return;
    setAMudar(true);
    const { error } = await rpc("mon_ligar", { p_org: orgDoInterruptor, p_ligado: ligar });
    setAMudar(false); setConfirmar(false);
    if (error) { setErroResumo(error.message); return; }
    if (ligar) registoLigado(orgDoInterruptor);
    setVersao((v) => v + 1);
  };

  const ligado = !!empresaInfo?.ligado;
  // como corre o registo NESTE browser (um envio que falha deixa de ser silencioso: fica aqui e na consola)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const estadoBrowser = useMemo(() => estadoDoRegisto(), [versao, lidoEm]);

  return (
    <div className="mx-auto w-full max-w-[1320px] px-4 pb-24 pt-6 sm:px-6 lg:px-8">
      <nav aria-label="Caminho" className="flex items-center gap-1 text-[13px] text-muted-foreground">
        <span>Utilizadores</span><ChevronRight className="h-3.5 w-3.5" aria-hidden="true" /><span className="text-foreground">Monitorização</span>
      </nav>
      <header className="mt-1 flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Monitorização</h1>
          <p className="mt-1 max-w-3xl text-[15px] text-muted-foreground">Quem entrou na Olyvia, as páginas que abriu e o tempo ativo em cada uma. Só conta com o separador à vista e em uso.</p>
        </div>
        <button type="button" onClick={() => setVersao((v) => v + 1)}
          className={cn("inline-flex min-h-11 items-center gap-2 rounded-xl border border-border px-3 text-sm font-medium hover:bg-muted", FOCO)}>
          <RefreshCw className="h-4 w-4" aria-hidden="true" />Atualizar{lidoEm && <span className="text-muted-foreground">· {hora(lidoEm)}</span>}
        </button>
      </header>

      {erroResumo === "sem-permissao" ? (
        <div role="alert" className="mt-5 rounded-2xl border border-amber-300 bg-amber-50 p-4 text-amber-950 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-100">
          <p className="font-semibold">Não tens acesso à monitorização desta empresa.</p>
          <p className="mt-1 text-sm">Só o administrador da empresa a vê. Escolhe outra empresa no topo{empresaUrl ? "" : ", ou vê todas as que administras"}.</p>
          {!empresaUrl && (
            <button type="button" onClick={() => mudar({ empresa: "todas" })}
              className={cn("mt-2 inline-flex min-h-11 items-center rounded-xl border border-amber-400 px-3 text-sm font-semibold hover:bg-amber-100 dark:hover:bg-amber-500/20", FOCO)}>Ver todas as que administro</button>
          )}
        </div>
      ) : erroResumo && <p role="alert" className="mt-5 rounded-2xl border border-destructive/40 bg-destructive/5 p-4 text-destructive">Não foi possível ler a monitorização: {erroResumo}</p>}

      {erroResumo !== "sem-permissao" && (<>
      {/* a faixa: o estado do registo e os quatro números que filtram */}
      <section aria-labelledby="mon-estado" className="mt-5 overflow-hidden rounded-3xl bg-gradient-to-br from-[#241452] via-[#2d1a6b] to-[#3b1f86] p-4 text-white shadow-md sm:p-6">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
          <span className={cn("inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-xs font-bold uppercase tracking-wide", ligado ? "text-emerald-200" : "text-amber-200")}>
            <span className={cn("h-2 w-2 rounded-full", ligado ? "bg-emerald-400" : "bg-amber-400")} aria-hidden="true" />
            {ligado ? "Registo ligado" : "Registo desligado"}
          </span>
          <span className="text-white/80">{empresaInfo ? empresaInfo.nome : empresaAtiva?.name}</span>
          {empresaInfo && !confirmar && (
            <button type="button" disabled={aMudar} onClick={() => (ligado ? void mudarRegisto(false) : setConfirmar(true))}
              className={cn("ml-auto inline-flex min-h-11 items-center rounded-xl border border-white/30 px-3 text-sm font-semibold hover:bg-white/10 disabled:opacity-60", FOCO)}>
              {ligado ? "Desligar o registo" : "Ligar o registo"}
            </button>
          )}
        </div>
        {estadoBrowser.erro ? (
          <p role="status" className="mt-2 rounded-xl bg-red-500/20 px-3 py-2 text-sm text-red-100">
            <strong>Registo a falhar neste browser</strong> desde as {hora(new Date(estadoBrowser.erro.desde))}: {estadoBrowser.erro.motivo}
          </p>
        ) : ligado && estadoBrowser.ok ? (
          <p className="mt-2 text-xs text-white/70">Este browser enviou o último registo às {hora(new Date(estadoBrowser.ok))}.</p>
        ) : null}
        {confirmar && (
          <div className="mt-3 rounded-2xl border border-white/20 bg-white/[0.07] p-3 text-sm sm:p-4">
            <p className="font-semibold">Antes de ligar, informa as pessoas da empresa.</p>
            <p className="mt-1 text-white/85">A Olyvia vai guardar, de cada pessoa, as entradas, as páginas abertas e o tempo ativo, durante 90 dias. Só quem administra a empresa vê estes dados.</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" disabled={aMudar} onClick={() => void mudarRegisto(true)}
                className={cn("inline-flex min-h-11 items-center rounded-xl bg-white px-4 text-sm font-semibold text-[#2d1a6b] hover:bg-white/90 disabled:opacity-60", FOCO)}>Já informei, ligar</button>
              <button type="button" onClick={() => setConfirmar(false)}
                className={cn("inline-flex min-h-11 items-center rounded-xl border border-white/30 px-4 text-sm font-semibold hover:bg-white/10", FOCO)}>Cancelar</button>
            </div>
          </div>
        )}
        <h2 id="mon-estado" className="mt-3 text-2xl font-semibold leading-tight tracking-tight sm:text-3xl">
          {resumo ? <><span className="tabular-nums text-sky-300">{n(resumo.entradas)}</span> {resumo.entradas === 1 ? "entrada" : "entradas"} em {ROTULO_PERIODO[periodo].toLowerCase()}{nomePessoa ? ` · ${nomePessoa}` : ""}</> : "A ler…"}
        </h2>
        {resumo && resumo.entradas > 0 && (
          <p className="mt-1 text-sm text-white/80">{tempo(resumo.tempo_total)} de uso ativo · {n(resumo.visitas)} páginas abertas · {n(resumo.telemovel)} {resumo.telemovel === 1 ? "entrada" : "entradas"} no telemóvel</p>
        )}

        <div className="mt-5 grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4" role="group" aria-label="Filtrar a lista">
          {cartoes.map((c, i) => (
            <button key={c.id} type="button" aria-pressed={c.on} onClick={() => { c.ir(); verLista(); }}
              className={cn("relative flex min-h-[112px] flex-col rounded-2xl border bg-white/[0.06] p-3 text-left transition hover:bg-white/[0.11] sm:p-4", FOCO,
                c.on ? "border-white/70 bg-white/[0.14]" : "border-white/10")}
              style={{ boxShadow: `inset 0 3px 0 ${c.cor}` }}>
              <span className="flex items-center gap-2 text-[13px] font-semibold text-white/90">
                <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full border border-white/40 text-[11px]" aria-hidden="true">{i + 1}</span>
                {c.titulo}
              </span>
              <span className="mt-1.5 text-2xl font-bold tabular-nums sm:text-3xl">{resumo ? c.valor : "…"}</span>
              <span className="mt-auto pt-1 text-xs leading-snug text-white/75">{c.on ? "A mostrar na lista" : c.sub}</span>
            </button>
          ))}
        </div>
      </section>

      {/* os filtros */}
      <div className="mt-5 flex flex-wrap items-end gap-3">
        <div role="group" aria-label="Período" className="grid w-full grid-cols-4 gap-1 rounded-xl bg-muted p-1 sm:inline-flex sm:w-auto">
          {PERIODOS.map((p) => (
            <button key={p} type="button" aria-pressed={periodo === p} onClick={() => mudar({ periodo: p === "7d" ? null : p })}
              className={cn("min-h-11 rounded-lg px-3 text-sm font-medium transition", FOCO, periodo === p ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground")}>
              {ROTULO_PERIODO[p]}
            </button>
          ))}
        </div>
        <label className="flex min-w-[180px] flex-1 flex-col gap-1 text-xs font-medium text-muted-foreground sm:max-w-[260px]">
          Pessoa
          <select value={pessoa ?? ""} onChange={(e) => mudar({ pessoa: e.target.value || null })}
            className={cn("min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground", FOCO)}>
            <option value="">Todas as pessoas</option>
            {resumo?.pessoas_lista.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
          </select>
        </label>
        {(resumo?.empresas.length ?? 0) > 1 && (
          <label className="flex min-w-[180px] flex-1 flex-col gap-1 text-xs font-medium text-muted-foreground sm:max-w-[260px]">
            Empresa
            <select value={empresaUrl === "todas" ? "todas" : empresa ?? ""} onChange={(e) => mudar({ empresa: e.target.value === (empresaAtiva?.id ?? "") ? null : e.target.value })}
              className={cn("min-h-11 w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground", FOCO)}>
              <option value="todas">Todas as empresas</option>
              {resumo?.empresas.map((e) => <option key={e.id} value={e.id}>{e.nome}{e.ligado ? "" : " (desligado)"}</option>)}
            </select>
          </label>
        )}
      </div>

      {/* as vistas */}
      <div role="tablist" aria-label="Vistas da monitorização" className="mt-5 flex gap-1 border-b border-border">
        {([["entradas", "Entradas"], ["pessoas", "Pessoas"], ["paginas", "Páginas"]] as const).map(([id, rot]) => {
          const on = vista === id;
          return (
            <button key={id} id={`mon-tab-${id}`} type="button" role="tab" aria-selected={on} aria-controls="mon-lista" tabIndex={on ? 0 : -1}
              onClick={() => mudar({ ver: id === "entradas" ? null : id, agora: id === "entradas" ? params.get("agora") : null })}
              className={cn("-mb-px inline-flex min-h-11 items-center gap-2 border-b-2 px-3 text-sm font-medium transition sm:px-4", FOCO,
                on ? "border-primary text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}>
              {rot}
            </button>
          );
        })}
      </div>

      <section id="mon-lista" role="tabpanel" aria-labelledby={`mon-tab-${vista}`} className="mt-4 scroll-mt-20">
        {vista === "entradas" && (
          <>
            {agora && <Aviso onTirar={() => mudar({ agora: null })}>Só as entradas com uso nos últimos 5 minutos.</Aviso>}
            <ListaEntradas l={entradas} nomePag={nomePag} mostrarEmpresa={!empresa} />
          </>
        )}
        {vista === "pessoas" && !pessoa && <ListaPessoas l={pessoas} onEscolher={(id) => mudar({ pessoa: id })} />}
        {vista === "pessoas" && pessoa && (
          <div className="space-y-8">
            <Aviso onTirar={() => mudar({ pessoa: null })}>A mostrar só <strong>{nomePessoa}</strong>.</Aviso>
            <div>
              <h2 className="mb-2 text-lg font-semibold">Páginas visitadas</h2>
              <ListaPaginas l={paginas} nomePag={nomePag} />
            </div>
            <div>
              <h2 className="mb-2 text-lg font-semibold">Entradas</h2>
              <p className="mb-2 text-sm text-muted-foreground">Abre uma entrada para ver a sequência das páginas.</p>
              <ListaEntradas l={entradas} nomePag={nomePag} mostrarEmpresa={!empresa} />
            </div>
          </div>
        )}
        {vista === "paginas" && <ListaPaginas l={paginas} nomePag={nomePag} />}
      </section>
      </>)}
    </div>
  );
}

function Aviso({ children, onTirar }: { children: React.ReactNode; onTirar(): void }) {
  return (
    <p className="mb-3 flex flex-wrap items-center gap-2 rounded-xl bg-muted px-3 py-1 text-sm">
      <span>{children}</span>
      <button type="button" onClick={onTirar} className={cn("inline-flex min-h-11 items-center font-semibold text-primary underline-offset-2 hover:underline", FOCO)}>Tirar o filtro</button>
    </p>
  );
}

type Lista<T> = { linhas: T[] | null; erro: string | null; aLer: boolean; total: number; mais(): void };

/** children é uma função: a lista só se monta quando há linhas (montada antes, lia null). */
function Estado<T>({ l, vazio, children }: { l: Lista<T>; vazio: string; children: (linhas: T[]) => React.ReactNode }) {
  if (l.erro) return <p role="alert" className="rounded-2xl border border-destructive/40 bg-destructive/5 p-4 text-destructive">Não foi possível ler: {l.erro}</p>;
  if (!l.linhas) return <p className="py-10 text-center text-muted-foreground">A ler…</p>;
  if (!l.linhas.length) return <p className="rounded-2xl border border-dashed border-border py-10 text-center text-muted-foreground">{vazio}</p>;
  return (
    <>
      {children(l.linhas)}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
        <span>{n(l.linhas.length)} de {n(l.total)}</span>
        {l.linhas.length < l.total && (
          <button type="button" disabled={l.aLer} onClick={l.mais}
            className={cn("inline-flex min-h-11 items-center rounded-xl border border-border px-4 font-medium text-foreground hover:bg-muted disabled:opacity-60", FOCO)}>
            {l.aLer ? "A ler…" : "Mostrar mais"}
          </button>
        )}
      </div>
    </>
  );
}

function IconeAparelho({ d }: { d: string }) {
  const Ic = d === "telemovel" ? Smartphone : Monitor;
  return <Ic className="h-4 w-4 shrink-0 text-muted-foreground" aria-label={d === "telemovel" ? "Telemóvel" : "Computador"} />;
}

function ListaEntradas({ l, nomePag, mostrarEmpresa }: { l: Lista<LinhaEntrada>; nomePag(p: string): string; mostrarEmpresa: boolean }) {
  const [aberta, setAberta] = useState<string | null>(null);
  return (
    <Estado l={l} vazio="Nenhuma entrada neste período.">
      {(linhas) => (
      <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border">
        {linhas.map((e) => {
          const on = aberta === e.entrada;
          return (
            <li key={e.entrada}>
              <button type="button" aria-expanded={on} onClick={() => setAberta(on ? null : e.entrada)}
                className={cn("flex min-h-11 w-full items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-muted/60 sm:px-4", FOCO)}>
                <IconeAparelho d={e.dispositivo} />
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                    <span className="truncate font-medium">{e.nome}</span>
                    {e.login && <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-900 dark:bg-sky-500/15 dark:text-sky-200"><KeyRound className="h-3 w-3" aria-hidden="true" />Com palavra-passe</span>}
                  </span>
                  <span className="block truncate text-muted-foreground">
                    {dia(e.inicio)}, {hora(e.inicio)}–{hora(e.fim)} · {n(e.paginas)} {e.paginas === 1 ? "página" : "páginas"}{mostrarEmpresa && e.empresa ? ` · ${e.empresa}` : ""}
                  </span>
                </span>
                <span className="shrink-0 text-right font-semibold tabular-nums">{tempo(e.segundos)}</span>
                <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition", on && "rotate-180")} aria-hidden="true" />
              </button>
              {on && <Sequencia entrada={e.entrada} nomePag={nomePag} />}
            </li>
          );
        })}
      </ul>
      )}
    </Estado>
  );
}

function Sequencia({ entrada, nomePag }: { entrada: string; nomePag(p: string): string }) {
  const rpc = useContext(FonteMonitorizacao);
  const [passos, setPassos] = useState<Passo[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    void rpc("mon_sessao", { p_entrada: entrada }).then(({ data, error }) => {
      if (!vivo) return;
      if (error) setErro(error.message); else setPassos((data ?? []) as Passo[]);
    });
    return () => { vivo = false; };
  }, [entrada, rpc]);
  if (erro) return <p role="alert" className="px-4 pb-3 text-sm text-destructive">Não foi possível ler a sequência: {erro}</p>;
  if (!passos) return <p className="px-4 pb-3 text-sm text-muted-foreground">A ler a sequência…</p>;
  return (
    <ol className="mx-3 mb-3 space-y-1 border-l-2 border-primary/30 pl-4 sm:mx-4" aria-label="Sequência das páginas">
      {passos.map((p, i) => (
        <li key={i} className="flex items-baseline gap-3 text-sm">
          <span className="w-12 shrink-0 tabular-nums text-muted-foreground">{hora(p.entrou)}</span>
          <span className="min-w-0 flex-1">
            <span className="block truncate">{nomePag(p.pagina)}</span>
            <span className="block truncate text-xs text-muted-foreground">{p.pagina}</span>
          </span>
          <span className="shrink-0 tabular-nums">{tempo(p.segundos)}</span>
        </li>
      ))}
    </ol>
  );
}

function ListaPessoas({ l, onEscolher }: { l: Lista<LinhaPessoa>; onEscolher(id: string): void }) {
  const max = Math.max(1, ...(l.linhas ?? []).map((p) => p.segundos));
  return (
    <Estado l={l} vazio="Ninguém usou a Olyvia neste período.">
      {(linhas) => (
      <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border">
        {linhas.map((p) => (
          <li key={p.user_id}>
            <button type="button" onClick={() => onEscolher(p.user_id)}
              className={cn("flex min-h-11 w-full items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-muted/60 sm:px-4", FOCO)}>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{p.nome}</span>
                <span className="block truncate text-muted-foreground">
                  {n(p.entradas)} {p.entradas === 1 ? "entrada" : "entradas"} · {n(p.paginas)} {p.paginas === 1 ? "página" : "páginas"} · última às {hora(p.ultima)} ({dia(p.ultima).toLowerCase()})
                  {p.telemovel > 0 ? ` · ${n(p.telemovel)} no telemóvel` : ""}
                </span>
                <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                  <span className="block h-full rounded-full bg-emerald-500" style={{ width: `${Math.max(2, (p.segundos / max) * 100)}%` }} />
                </span>
              </span>
              <span className="shrink-0 text-right font-semibold tabular-nums">{tempo(p.segundos)}</span>
              <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            </button>
          </li>
        ))}
      </ul>
      )}
    </Estado>
  );
}

function ListaPaginas({ l, nomePag }: { l: Lista<LinhaPagina>; nomePag(p: string): string }) {
  const max = Math.max(1, ...(l.linhas ?? []).map((p) => p.segundos));
  return (
    <Estado l={l} vazio="Nenhuma página aberta neste período.">
      {(linhas) => (
      <ul className="divide-y divide-border overflow-hidden rounded-2xl border border-border">
        {linhas.map((p) => (
          <li key={p.pagina} className="flex items-center gap-3 px-3 py-2.5 text-sm sm:px-4">
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{nomePag(p.pagina)}</span>
              <span className="block truncate text-muted-foreground">
                {n(p.visitas)} {p.visitas === 1 ? "visita" : "visitas"} · {n(p.pessoas)} {p.pessoas === 1 ? "pessoa" : "pessoas"} · média {tempo(p.media)}
              </span>
              <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                <span className="block h-full rounded-full bg-violet-500" style={{ width: `${Math.max(2, (p.segundos / max) * 100)}%` }} />
              </span>
            </span>
            <span className="shrink-0 text-right font-semibold tabular-nums">{tempo(p.segundos)}</span>
          </li>
        ))}
      </ul>
      )}
    </Estado>
  );
}
