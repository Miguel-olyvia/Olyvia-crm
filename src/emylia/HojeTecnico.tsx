// O Hoje do técnico (21/10/2026): o técnico faz tudo daqui, no telemóvel. Para cada tarefa de hoje:
// a obra (morada, contactos, a nota das Operações), o que levar e preparar, o passo a passo (marca-se à medida),
// o que verificar no fim e o registo do dia (horas, fotografias e o que fez). O registo vai para a página da obra
// (o responsável valida ou pede correção) e para o portal do cliente (fotografias e descrição, sem horas).
// O protótipo não tem relógio: "hoje" é o dia de cada obra em curso (as Operações mudam-no na página da obra).
import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { format } from "date-fns";
import { pt } from "date-fns/locale";
import {
  AlertTriangle, ArrowRight, BellRing, Gauge, Camera, Check, ChevronDown, Clock, Eye, HardHat, ImagePlus, ListChecks, MapPin, MessageSquare, Minus, Package, PackageX, Phone, Plus, Ruler, Search, ShieldCheck, Sparkles, Users, Wrench, X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { LINHAS, TECS, camposMedida, medida, nfmt, type Negocio, type Plano } from "./motor";
import { avisosPorVer } from "./tarefasValidador";
import { rotuloOficios } from "./equipa/tecnicos";
import { hfmt } from "./horasFmt";
import type { Ctx } from "./pecas";
import { COR_FASE } from "./planoObra";
import { FASES_OBRA } from "./fasesObra";
import { medicoesDe, rotuloDia } from "./preparacaoObra";
import { podeNeg } from "./permissoes";
import { useTecnicoFora } from "@/components/SoTecnicoFora";
import { AbrirEstudioMedidas } from "./estudioPlano/EstudioMedidas";
import { RESPONSAVEL_OBRA, equipamentosDaObra, estadoDe, fotoExemplo, materiaisPorFase, nomeCurtoTarefa } from "./obraOps";
import { nomeDaTarefa } from "./estudioObra/planoVivo";
import { useInventario } from "./inventario/loja";
import { detalheMicro, listaMicro, microFeitas, microPorDia, ritmoMicro } from "./microtarefas";
import { resumoEcNegocio } from "./inventario/ponteNegocios";
import { useMateriaisDaObra } from "./real/materiaisObraReal";
import {
  aSeguirDoTecnico, atrasoDaTarefa, diaDaTarefa, enviosDe, horasPorDia, instrucoesDe, rotuloDiaTarefa, tecnicosComTrabalho, terminadasHoje, trabalhoDoTecnico, type ASeguir,
} from "./trabalhoObra";
import { AvatarTec, ChipEstado, EnvioItem, HistoricoTarefa, Miniaturas } from "./AcompanhamentoObra";
import { EstadoFotos, FotoObra, useFotosAJuntar } from "./fotosDaObra";
import { AvisosDoTecnico } from "./AvisosTecnico";
import { RegistarImprevisto } from "./ImprevistosObra";
import { estadoVivo } from "./estudioObra/planoVivo";
import { usePainelUrl } from "./usarParamUrl";
import { RendimentosEquipas } from "./RendimentosEquipas";
import { podeNaObra } from "./supervisorObra";
import { ritmoDaTarefa } from "./estudioObra/alertasObra";
import { alvoDoPasso, proximoPassoDoTecnico } from "./passoDoTecnico";
import type { Mat } from "./obraOps";

// 22/10: "A minha agenda" (a semana da pessoa do RH deste papel, a mesma da RH › Agenda; equipa/MinhaAgenda.tsx), carregada à parte
const MinhaAgenda = lazy(() => import("./equipa/MinhaAgenda"));

const saudacao = (h: number) => (h < 12 ? "Bom dia" : h < 20 ? "Boa tarde" : "Boa noite");
const CARTAO = "rounded-2xl border border-border bg-card shadow-[var(--shadow-sm)]";
const RAPIDAS = ["Correu como previsto.", "Falta acabar amanhã."];

/** 03/12 (supervisor de obra): as tarefas feitas do técnico, por validar, nas obras onde quem vê pode validar (planeia a obra, ou é o
 *  supervisor dela: podeNaObra, a mesma regra do Estúdio da obra e do servidor, fn_obra_supervisor_permitido). */
export function porValidarDe(ctx: Ctx, tec: string): { d: Negocio; ti: number }[] {
  const L: { d: Negocio; ti: number }[] = [];
  for (const d of ctx.S.deals) {
    const p = d.obra?.plano;
    if (!p || p.estado !== "em curso" || !podeNaObra(ctx.S.role, d, "validar")) continue;
    p.tasks.forEach((t, ti) => { if (t.tec === tec && estadoVivo(t, p) === "feita") L.push({ d, ti }); });
  }
  return L;
}

/** 03/12: «Por validar» no ecrã dos técnicos: validar ou pedir correção (A.validarTarefa, A.pedirCorrecao, as do Estúdio da obra). */
function PorValidar({ ctx, eu, nome }: { ctx: Ctx; eu: string; nome: string }) {
  const { A, run } = ctx;
  const L = porValidarDe(ctx, eu);
  const [corrigir, setCorrigir] = useState<string | null>(null);
  const [motivo, setMotivo] = useState("");
  if (!L.length) return null;
  return (
    <section aria-labelledby="ht-por-validar" className="mt-4 rounded-2xl border border-amber-300 bg-card p-4 shadow-[var(--shadow-sm)]">
      <h3 id="ht-por-validar" className="flex items-center gap-2 text-lg font-semibold tracking-tight">
        <ShieldCheck className="h-5 w-5 text-amber-700" aria-hidden="true" />Por validar <span className="font-normal text-muted-foreground">· {L.length} de {nome.split(" ")[0]}</span>
      </h3>
      <ul className="mt-3 divide-y divide-border">
        {L.map(({ d, ti }) => {
          const t = d.obra.plano!.tasks[ti], e = t.exec, k = d.id + ":" + ti;
          return (
            <li key={k} className="py-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[15px] font-medium" title={t.nome}>{nomeDaTarefa(t)}</p>
                  <p className="text-sm text-muted-foreground">{d.nome} · {hfmt(e?.horas ?? 0)} h registadas</p>
                  {e?.nota && <p className="mt-1 text-sm">{e.nota}</p>}
                  {!!e?.fotos?.length && <div className="mt-2"><Miniaturas fotos={e.fotos.slice(-4)} tam="h-16 w-24" /></div>}
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button type="button" className="min-h-11" onClick={() => run(() => A.validarTarefa(d.id, ti))}><Check className="mr-1.5 h-4 w-4" aria-hidden="true" />Validar</Button>
                  <Button type="button" variant="outline" className="min-h-11" aria-expanded={corrigir === k} onClick={() => { setCorrigir(corrigir === k ? null : k); setMotivo(""); }}>Pedir correção</Button>
                </div>
              </div>
              {corrigir === k && (
                <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                  <label className="sr-only" htmlFor={`motivo-${k}`}>O que falta corrigir</label>
                  <input id={`motivo-${k}`} value={motivo} onChange={(ev) => setMotivo(ev.target.value)} placeholder="O que falta corrigir"
                    className="min-h-11 flex-1 rounded-xl border border-input bg-card px-3 text-[15px]" />
                  <Button type="button" className="min-h-11" disabled={!motivo.trim()} onClick={() => { run(() => A.pedirCorrecao(d.id, ti, motivo)); setCorrigir(null); setMotivo(""); }}>Enviar ao técnico</Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** 23/10: o técnico real sem técnico de obra ligado à conta: em vez de ver (e poder trocar para) a agenda de outro técnico, o aviso.
 *  09/11: também o perfil «Ser técnico de obra» sem a conta ligada a uma pessoa do RH (NegociosEmylia). */
export function SemTecnicoLigado() {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-28 pt-8 sm:px-8">
      <div className={cn(CARTAO, "p-6")} role="note">
        <HardHat className="h-8 w-8 text-muted-foreground" aria-hidden="true" />
        <h1 className="mt-3 text-2xl font-semibold tracking-tight">A sua conta não está ligada a um técnico</h1>
        <p className="mt-2 text-[15px] text-muted-foreground">
          Sem essa ligação, a Olyvia não sabe que tarefas e que agenda são suas. Peça a quem gere os utilizadores para ligar a sua conta à
          sua ficha do RH (Utilizadores e perfis › o seu utilizador › campo "Pessoa do RH"). Essa pessoa tem de ter um cargo técnico de obra
          ou o perfil "Técnico de obra".
        </p>
      </div>
    </div>
  );
}

/** 24/10: uma organização real sem técnicos de obra (sem os de exemplo): o "ver como" do técnico não tem quem mostrar. */
function SemTecnicos() {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-28 pt-8 sm:px-8">
      <div className={cn(CARTAO, "p-6")} role="note">
        <HardHat className="h-8 w-8 text-muted-foreground" aria-hidden="true" />
        <h1 className="mt-3 text-2xl font-semibold tracking-tight">Ainda não há técnicos de obra</h1>
        <p className="mt-2 text-[15px] text-muted-foreground">
          Dê a uma pessoa do RH um cargo técnico de obra, ou ligue um utilizador com o perfil "Técnico de obra" à sua ficha do RH.
        </p>
      </div>
    </div>
  );
}

/** 12/11 (Rúben: «o super admin precisa de, no menu inicial, conseguir ver a screen de todos os técnicos sem fazer login na conta deles»).
 *  Na página /tecnicos: todos os técnicos do RH, os que têm trabalho hoje primeiro; escolher um mostra o ecrã dele, como ele o vê. */
/** Os técnicos para escolher no ecrã de cada técnico: os que têm trabalho hoje primeiro, com as tarefas, as obras, o que vem a seguir. */
function linhasDosTecnicos(ctx: Ctx) {
  const { S } = ctx;
  return TECS.map((x) => {
    const hoje = trabalhoDoTecnico(S.deals, x.id);
    return { x, n: hoje.length, obras: new Set(hoje.map((h) => h.d.id)).size, seguir: aSeguirDoTecnico(S.deals, x.id).length, validar: porValidarDe(ctx, x.id).length };
  }).sort((a, b) => Number(b.n > 0) - Number(a.n > 0) || a.x.n.localeCompare(b.x.n, "pt"));
}
type LinhaTec = ReturnType<typeof linhasDosTecnicos>[number];
const resumoDoTec = ({ n, obras, seguir }: LinhaTec): string =>
  n ? `${n} ${n === 1 ? "tarefa" : "tarefas"} hoje · ${obras} ${obras === 1 ? "obra" : "obras"}` : seguir ? `Sem tarefas hoje · ${seguir} a seguir` : "Sem tarefas";
const filtrarTecs = (L: LinhaTec[], q: string): LinhaTec[] => {
  const termo = q.trim().toLowerCase();
  return termo ? L.filter((l) => l.x.n.toLowerCase().includes(termo) || rotuloOficios(l.x).toLowerCase().includes(termo)) : L;
};

function EscolherTecnico({ ctx, eu }: { ctx: Ctx; eu: string }) {
  const [q, setQ] = useState("");
  const linhas = linhasDosTecnicos(ctx);
  const vistos = filtrarTecs(linhas, q);
  const escolhido = TECS.find((x) => x.id === eu);
  const aTrabalhar = linhas.filter((l) => l.n > 0).length;
  // 11/12 (análise da gestora de obra): o levantamento dos rendimentos, que os supervisores preenchem (?rendimentos=1)
  const [rendAberto, setRendAberto] = usePainelUrl("rendimentos", "1");
  return (
    <>
    {/* 4/12 (Rúben, para usar na obra pelo telemóvel): no telemóvel, uma barra fixa com o técnico e «Trocar»; a lista abre por cima */}
    {escolhido && <BarraDoTecnicoMovel ctx={ctx} eu={eu} linhas={linhas} abrirRendimentos={() => setRendAberto(true)} />}
    <RendimentosEquipas aberto={rendAberto} onFechar={() => setRendAberto(false)} />
    <section aria-labelledby="ver-tecnicos" className="mx-auto hidden max-w-5xl px-4 pt-4 sm:block sm:px-0 sm:pt-0">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 id="ver-tecnicos" className="text-2xl font-semibold tracking-tight">O ecrã de cada técnico</h2>
          <p className="text-[15px] text-muted-foreground">
            {TECS.length} {TECS.length === 1 ? "técnico" : "técnicos"} · {aTrabalhar ? `${aTrabalhar} com trabalho hoje` : "nenhum com trabalho hoje"}. Escolha um para ver o ecrã dele, como ele o vê.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setRendAberto(true)} aria-haspopup="dialog"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-input bg-card px-3 text-[15px] font-medium hover:bg-muted">
            <Gauge className="h-4 w-4" aria-hidden="true" />Rendimentos das equipas
          </button>
          {TECS.length > 6 && (
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Procurar técnico ou ofício" aria-label="Procurar técnico ou ofício"
              className="min-h-11 w-full rounded-xl border border-input bg-card px-3 text-[15px] sm:w-72" />
          )}
        </div>
      </div>
      <ul className="mt-4 grid grid-cols-3 gap-2 lg:grid-cols-4">
        {vistos.map((l) => {
          const { x, validar } = l;
          const ativo = x.id === eu;
          return (
            <li key={x.id}>
              <button type="button" aria-pressed={ativo} onClick={() => ctx.verTecnicos?.escolher(x.id)}
                className={cn("flex min-h-16 w-full items-center gap-3 rounded-xl border p-3 text-left transition-colors",
                  ativo ? "border-primary bg-primary/[0.06] shadow-[var(--shadow-sm)]" : "border-border bg-card hover:border-foreground/30")}>
                <AvatarTec id={x.id} tam="h-10 w-10 text-sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium text-foreground">{x.n}</span>
                  <span className="block truncate text-sm text-muted-foreground">{rotuloOficios(x)}</span>
                  <span className={cn("block text-sm", l.n ? "font-medium text-primary" : "text-muted-foreground")}>{resumoDoTec(l)}</span>
                  {validar > 0 && <span className="mt-0.5 inline-block rounded-full bg-amber-100 px-2 text-xs font-semibold text-amber-900">{validar} por validar</span>}
                </span>
              </button>
            </li>
          );
        })}
        {!vistos.length && <li className="text-[15px] text-muted-foreground">Nenhum técnico com «{q}».</li>}
      </ul>
      {escolhido && (
        <p role="note" className="mt-3 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-[15px] text-amber-900">
          {ctx.verTecnicos?.soLer
            ? <>Está a ver o ecrã de <b>{escolhido.n}</b>, tal como ele o vê. Só para ler: o registo do trabalho é do técnico.</>
            : <>Está a ver o ecrã de <b>{escolhido.n}</b>, tal como ele o vê. O que registar aqui conta como trabalho dele.</>}
        </p>
      )}
    </section>
    {escolhido && <div className="mx-auto max-w-5xl px-4 sm:px-0"><PorValidar ctx={ctx} eu={eu} nome={escolhido.n} /></div>}
    </>
  );
}

/** No telemóvel (só abaixo de sm): o técnico que se vê, fixo no topo ao descer, e «Trocar», que abre a lista inteira por cima. */
function BarraDoTecnicoMovel({ ctx, eu, linhas, abrirRendimentos }: { ctx: Ctx; eu: string; linhas: LinhaTec[]; abrirRendimentos?: () => void }) {
  const [aberta, setAberta] = useState(false);
  const [q, setQ] = useState("");
  const barra = useRef<HTMLDivElement>(null);
  const atual = linhas.find((l) => l.x.id === eu)!;
  const soLer = !!ctx.verTecnicos?.soLer;
  const vistos = filtrarTecs(linhas, q);
  const grupos: [string, LinhaTec[]][] = [
    ["Com trabalho hoje", vistos.filter((l) => l.n > 0)],
    ["Com trabalho a seguir", vistos.filter((l) => !l.n && l.seguir > 0)],
    ["Sem tarefas", vistos.filter((l) => !l.n && !l.seguir)],
  ];
  const escolher = (id: string) => {
    setAberta(false); setQ("");
    if (id !== eu) {
      ctx.verTecnicos?.escolher(id);
      // a página desce dentro do contentor da app (não na janela): volta ao topo o primeiro antepassado que desce
      let el: HTMLElement | null = barra.current?.parentElement ?? null;
      while (el && !(el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
      if (el) el.scrollTop = 0; else window.scrollTo?.({ top: 0 });
    }
  };
  return (
    <div ref={barra} className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80 sm:hidden">
      <div className="flex items-center gap-3 px-4 py-2">
        <AvatarTec id={eu} tam="h-10 w-10 text-sm" />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-semibold leading-tight">{atual.x.n}</p>
          <p className={cn("truncate text-sm leading-tight", atual.n ? "text-primary" : "text-muted-foreground")}>{resumoDoTec(atual)}</p>
        </div>
        {abrirRendimentos && (
          <button type="button" onClick={abrirRendimentos} aria-haspopup="dialog" aria-label="Rendimentos das equipas"
            className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full border border-input bg-card active:bg-muted">
            <Gauge className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
        <button type="button" onClick={() => setAberta(true)} aria-haspopup="dialog" aria-label={`Trocar de técnico (agora: ${atual.x.n})`}
          className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border border-input bg-card px-4 text-[15px] font-medium active:bg-muted">
          <Users className="h-4 w-4" aria-hidden="true" />Trocar
        </button>
      </div>
      <p className="flex items-center gap-1.5 bg-amber-50 px-4 py-1 text-[13px] text-amber-900">
        <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="truncate">{soLer ? "Só para ler: o registo é do técnico" : `O que registar conta como trabalho de ${atual.x.n.split(" ")[0]}`}</span>
      </p>
      <Sheet open={aberta} onOpenChange={(o) => { setAberta(o); if (!o) setQ(""); }}>
        <SheetContent side="bottom" className="flex h-[92dvh] flex-col gap-0 rounded-t-3xl p-0" onOpenAutoFocus={(e) => e.preventDefault()}>
          <div className="mx-auto mt-2 h-1.5 w-10 rounded-full bg-muted-foreground/30" aria-hidden="true" />
          <div className="px-4 pb-3 pt-3">
            <SheetTitle className="text-xl font-semibold tracking-tight">Ver o ecrã de…</SheetTitle>
            <SheetDescription className="text-sm text-muted-foreground">{TECS.length} técnicos · {linhas.filter((l) => l.n > 0).length} com trabalho hoje</SheetDescription>
            <div className="relative mt-3">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
              <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Procurar técnico ou ofício" aria-label="Procurar técnico ou ofício"
                className="min-h-12 w-full rounded-xl border border-input bg-card pl-9 pr-3 text-base" />
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
            {grupos.filter(([, L]) => L.length).map(([titulo, L]) => (
              <section key={titulo} aria-label={titulo} className="mb-2">
                <h3 className="px-2 pb-1 pt-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{titulo}</h3>
                <ul>
                  {L.map((l) => {
                    const ativo = l.x.id === eu;
                    return (
                      <li key={l.x.id}>
                        <button type="button" aria-pressed={ativo} onClick={() => escolher(l.x.id)}
                          className={cn("flex min-h-16 w-full items-center gap-3 rounded-2xl px-2 py-2 text-left active:bg-muted", ativo && "bg-primary/[0.07]")}>
                          <AvatarTec id={l.x.id} tam="h-11 w-11 text-sm" />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-base font-medium">{l.x.n}</span>
                            <span className={cn("block truncate text-sm", l.n ? "font-medium text-primary" : "text-muted-foreground")}>{l.n ? resumoDoTec(l) : [rotuloOficios(l.x), l.seguir ? `${l.seguir} a seguir` : null].filter(Boolean).join(" · ") || "Sem tarefas"}</span>
                          </span>
                          {l.validar > 0 && <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">{l.validar} por validar</span>}
                          {ativo ? <Check className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" /> : l.n > 0 && <span className="shrink-0 rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-primary-foreground">{l.n}</span>}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
            {!vistos.length && <p className="px-2 py-6 text-center text-[15px] text-muted-foreground">Nenhum técnico com «{q}».</p>}
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

export function HojeTecnico(ctx: Ctx) {
  const { S, A, run } = ctx;
  // 19/11 (testarh): o técnico mostrado sem escolha (o primeiro com trabalho) fica o mesmo quando a releitura das obras lhe tira o
  // trabalho de hoje (o responsável validou-lhe a tarefa); antes, o ecrã saltava para outro técnico
  const mostrado = useRef<string | null>(null);
  // 4/12: o técnico de fora (só o seu dia e a agenda): na agenda, tocar numa tarefa leva-o ao cartão dela neste ecrã (não há Operações)
  const soMeuDia = useTecnicoFora();
  const irParaTarefa = (id: number) => {
    const el = document.querySelector<HTMLElement>(`[data-obra="${id}"]`) ?? document.querySelector<HTMLElement>("main h1, main h2");
    el?.scrollIntoView?.({ behavior: "smooth", block: "start" });
  };
  const comTrabalho = tecnicosComTrabalho(S.deals);
  // 23/10: o técnico real fica no seu (o ligado à conta) e não troca; sem nenhum ligado, o aviso
  const fixo = ctx.tecnicoFixo;
  if (fixo && !(fixo.ref && TECS.some((x) => x.id === fixo.ref))) return <SemTecnicoLigado />;
  // 24/10: uma organização real ainda sem técnicos de obra (criam-se em Utilizadores): nada para ver como técnico
  if (!TECS.length) return <SemTecnicos />;
  const eu = fixo?.ref ? fixo.ref : S.tec && TECS.some((x) => x.id === S.tec) ? S.tec
    : mostrado.current && TECS.some((x) => x.id === mostrado.current) ? mostrado.current
    : comTrabalho[0] ?? (TECS.some((x) => x.id === "hn") ? "hn" : TECS[0].id);
  mostrado.current = eu;
  // 30/10 (visto no browser): com os técnicos do RH não há o "hn" do exemplo; sem trabalho para ninguém, rebentava (tec undefined)
  const tec = TECS.find((x) => x.id === eu)!;
  const hoje = trabalhoDoTecnico(S.deals, eu);
  const medir = medicoesDe(S.deals, eu).length;
  const seguir = aSeguirDoTecnico(S.deals, eu);
  const fechadas = terminadasHoje(S.deals, eu);
  const horas = hoje.reduce((a, x) => a + horasPorDia(x.t), 0);
  const obras = new Set(hoje.map((x) => x.d.id)).size;
  const agora = new Date();
  return (
    <div className="mx-auto w-full pb-28 sm:px-8 sm:pt-6">
      {/* fora do telemóvel: o controlo do protótipo (que técnico se vê); 23/10: o técnico real não troca */}
      {ctx.verTecnicos && <EscolherTecnico ctx={ctx} eu={eu} />}
      {!fixo && !ctx.verTecnicos && <div role="group" aria-label="Ver como (no protótipo)" className="mx-auto flex max-w-2xl flex-wrap items-center justify-center gap-2 px-4 pt-4 sm:pt-0">
        <span className="text-sm text-muted-foreground">A app do técnico · ver como</span>
        {TECS.map((x) => {
          const n = trabalhoDoTecnico(S.deals, x.id).length;
          return (
            <button key={x.id} type="button" aria-pressed={eu === x.id} onClick={() => run(() => A.souTec(x.id))}
              className={cn("flex min-h-11 items-center gap-1.5 rounded-full border py-0.5 pl-0.5 pr-3 text-sm transition-colors", eu === x.id ? "border-primary bg-primary/[0.06] font-medium" : "border-input bg-card hover:border-foreground/40", !n && eu !== x.id && "opacity-60")}>
              <AvatarTec id={x.id} tam="h-7 w-7" />{x.n.split(" ")[0]}{n > 0 && <span className="rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-foreground">{n}</span>}
            </button>
          );
        })}
      </div>}
      {/* no computador, a app dentro de um telemóvel; no telemóvel, a app inteira. 4/12: o técnico de fora (a app a sério) vê uma
          coluna normal, sem a moldura do protótipo */}
      {/* 03/12: só a ler (o supervisor de obra no ecrã dos técnicos): o telemóvel não reage a toques (inert); valida-se em «Por validar» */}
      <div ref={(el) => { if (el) { if (ctx.verTecnicos?.soLer) el.setAttribute("inert", ""); else el.removeAttribute("inert"); } }}
        aria-label={ctx.verTecnicos?.soLer ? `O ecrã de ${tec.n}, só para ler` : undefined}
        className={cn("mx-auto w-full", soMeuDia ? "max-w-xl" : "sm:mt-6 sm:max-w-[440px] sm:overflow-hidden sm:rounded-[2.75rem] sm:border-[10px] sm:border-neutral-900 sm:bg-background sm:shadow-2xl", ctx.verTecnicos ? "mt-0" : "mt-4")}>
        {!soMeuDia && <div className="hidden justify-center pt-2 sm:flex" aria-hidden="true"><span className="h-6 w-28 rounded-full bg-neutral-900" /></div>}
        <div className="px-4 pb-10 pt-4 sm:px-4">
      <p className="text-[15px] text-muted-foreground first-letter:uppercase">{format(agora, "EEEE, d 'de' MMMM", { locale: pt })}</p>
      <div className="mt-1 flex items-center gap-3">
        <AvatarTec id={eu} tam="h-12 w-12 text-sm" />
        <div className="min-w-0">
          <h1 className="text-3xl font-semibold tracking-tight">{saudacao(agora.getHours())}, {tec.n.split(" ")[0]}</h1>
          {/* 30/10: o ofício das tarefas de hoje (um técnico do RH com vários ofícios); sem tarefas, o da ficha */}
          <p className="text-[15px] text-muted-foreground">{[...new Set(hoje.map((x) => x.t.sk).filter(Boolean))].join(" · ") || rotuloOficios(tec)}</p>
        </div>
      </div>
      <p className="mt-3 text-lg text-muted-foreground">
        {hoje.length ? <>Hoje tem <b className="font-semibold text-foreground">{hoje.length} {hoje.length === 1 ? "tarefa" : "tarefas"}</b> em {obras} {obras === 1 ? "obra" : "obras"} · cerca de {hfmt(horas)} h.</> : fechadas.length ? "Hoje já não tem tarefas por fazer." : "Hoje não tem tarefas por fazer."}
      </p>

      <AvisosDoTecnico ctx={ctx} eu={eu} />
      <MedirNoLocal ctx={ctx} eu={eu} />
      <ul className="mt-6 space-y-6">
        {hoje.map((x) => <li key={x.d.id + ":" + x.ti} data-obra={x.d.id} className="scroll-mt-20"><TarefaDeHoje ctx={ctx} d={x.d} ti={x.ti} /></li>)}
      </ul>
      <AgoraDoTecnico ctx={ctx} eu={eu} />

      {/* 19/11: o que ficou terminado e validado hoje (por si, ou dado por feito pelo responsável no Estúdio da obra) */}
      {fechadas.length > 0 && (
        <section aria-labelledby="ht-terminadas" className="mt-6">
          <h2 id="ht-terminadas" className="text-[15px] font-semibold">Terminadas hoje <span className="font-normal text-muted-foreground">· {fechadas.length}</span></h2>
          <ul className="mt-2 divide-y divide-border rounded-2xl border border-success/30 bg-success/[0.05]">
            {fechadas.map((x) => (
              <li key={x.d.id + ":" + x.ti} className="flex items-start gap-3 px-4 py-3">
                <Check className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block text-[15px] font-medium" title={x.t.nome}>{nomeDaTarefa(x.t)}</span>
                  <span className="block text-sm text-muted-foreground">{x.d.nome} · {x.porOutro ? `dada por feita por ${x.quem}` : `validada por ${x.quem}`}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {!hoje.length && !fechadas.length && !medir && (
        <div className={cn(CARTAO, "mt-6 p-6 text-center")}>
          <Sparkles className="mx-auto h-8 w-8 text-primary" aria-hidden="true" />
          <p className="mt-2 text-[15px]">Sem trabalho para si hoje{comTrabalho.length && !fixo ? `. Experimente ver como ${TECS.find((t) => t.id === comTrabalho[0])?.n.split(" ")[0]}.` : "."}</p>
        </div>
      )}

      {seguir.length > 0 && (
        // 21/10: o que vem a seguir, com antecedência: quem está a trabalhar antes e o que preparar
        <section aria-labelledby="seguir-t" className="mt-10">
          <h2 id="seguir-t" className="text-xl font-semibold tracking-tight">A seguir</h2>
          <ul className="mt-3 space-y-3">{seguir.map((x) => <li key={x.d.id + ":" + x.ti} data-obra={x.d.id} className="scroll-mt-20"><TarefaASeguir ctx={ctx} x={x} eu={eu} /></li>)}</ul>
        </section>
      )}

      {/* 22/10: a semana do técnico (a linha dele na agenda do RH); 23/10: é sempre o técnico que se vê aqui (`tecnico`) */}
      <Suspense fallback={<p className="mt-10 text-[15px] text-muted-foreground" role="status">A carregar a agenda…</p>}>
        <MinhaAgenda S={S} tecnico={eu} irObra={(id) => (soMeuDia ? irParaTarefa(id) : run(() => A.abrirPlano(id)))} irNegocio={(id) => { if (ctx.podeVerNegocio !== false) run(() => A.abrir(id)); }} id="ht-minha-agenda" className="mt-10" />
      </Suspense>
        </div>
      </div>
    </div>
  );
}

/** Uma tarefa de hoje: tudo o que o técnico precisa, por ordem, com um primário de cada vez. */
function TarefaDeHoje({ ctx, d, ti }: { ctx: Ctx; d: Negocio; ti: number }) {
  const { S, A, run } = ctx;
  // 24/11: o passo a passo são as microtarefas da tarefa (as desta obra, ou do Catálogo, ou as instruções): microtarefas.ts
  const p = d.obra.plano!, t = p.tasks[ti], ex = estadoDe(t), I = instrucoesDe(t), M = listaMicro(t, S, p), feitos = microFeitas(t, M);
  // 7/12: a atrasada (começada, já fora dos seus dias) está no último dia: pode terminar
  const atraso = atrasoDaTarefa(t, p.dia), k = diaDaTarefa(t, p.dia) ?? (atraso > 0 ? t.dur : 1), ultimoDia = k === t.dur;
  const cor = t.fase ? COR_FASE[t.fase] : "#7c5ce0";
  const fase = t.fase ? FASES_OBRA[t.fase - 1] : null;
  const envHoje = enviosDe(t).filter((e) => e.dia === p.dia && (e.k === "registo" || e.k === "feita"));
  const morada = d.f.morada || d.local;
  const corr = t.corrige != null, orig = corr ? p.tasks[t.corrige!] : null;
  const [abertoAntes, setAbertoAntes] = useState(ex === "por fazer");
  const [hist, setHist] = useState(false);
  // 21/10: uma só porta para os problemas: o imprevisto (impede, atrasa) ou só avisar o responsável (ImprevistosObra.tsx)
  // 19/11 (auditoria): «Faltou material» abre o mesmo registo já preenchido (tipo material); «O cliente pediu uma alteração» abre o pedido
  const [problema, setProblema] = useState<false | "geral" | "material" | "ritmo">(false);
  const [pedido, setPedido] = useState(false);
  const im = t.bloqueio ? d.obra.imprevistos?.find((x) => x.id === t.bloqueio) : undefined;
  const [mais, setMais] = useState(false);
  const todos = M.length > 0 && feitos.size === M.length;
  // 7/12: o ritmo do lado do técnico (o mesmo radar do Estúdio da obra) e o material desta fase que ainda não está na obra
  const rt = ex !== "por fazer" && ex !== "feita" && !im ? ritmoDaTarefa(t, p) : null;
  const mats = useMateriaisDaTarefa(ctx, d, ti);

  return (
    <article className={cn(CARTAO, "overflow-hidden")} aria-label={`${t.nome} · ${d.nome}`}>
      {/* a obra */}
      <header className="relative p-5 pb-4 text-white" style={{ background: corr ? "linear-gradient(135deg, #dc2626, #7f1d1d)" : `linear-gradient(135deg, ${cor}, #2e1a6b)` }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-white/80">{fase ? `Fase ${t.fase} · ${fase.curto}` : t.sk} · {rotuloDiaTarefa(t, p.dia) || (atraso > 0 ? <b className="rounded bg-white px-1.5 font-semibold text-amber-900">atrasada {atraso === 1 ? "1 dia útil" : `${atraso} dias úteis`}</b> : null)}</p>
          <span className="rounded-full bg-white shadow-sm"><ChipEstado e={ex} /></span>
        </div>
        <h2 className="mt-0.5 text-2xl font-semibold tracking-tight" title={t.nome}>{nomeDaTarefa(t)}</h2>
        <Mudou p={p} ti={ti} tec={t.tec} claro />
        <p className="mt-1 text-[15px] text-white/90">{d.nome} · {d.servico}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(morada)}`} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-white/15 px-3 text-sm hover:bg-white/25"><MapPin className="h-4 w-4" aria-hidden="true" />{morada}</a>
          <a href={`tel:${d.tel.replace(/\s/g, "")}`} className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-white/15 px-3 text-sm hover:bg-white/25"><Phone className="h-4 w-4" aria-hidden="true" />Cliente</a>
          {RESPONSAVEL_OBRA.tel && <a href={`tel:${RESPONSAVEL_OBRA.tel.replace(/\s/g, "")}`} className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-white/15 px-3 text-sm hover:bg-white/25"><Phone className="h-4 w-4" aria-hidden="true" />{RESPONSAVEL_OBRA.n.split(" ")[0]} (responsável)</a>}
        </div>
      </header>

      <div className="space-y-6 p-5">
        {corr ? (
          // 21/10: a tarefa de correção: o pedido do responsável e o que enviou antes, para comparar
          <div className="rounded-xl border border-destructive/40 bg-destructive/[0.06] p-3 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-200">
            <p className="flex items-start gap-2 text-[15px]"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden="true" /><span><b className="font-semibold">Nova tarefa de correção.</b> {RESPONSAVEL_OBRA.n.split(" ")[0]} pediu: {t.nota}. Corrija, fotografe e envie de novo: volta à validação.</span></p>
            {!!t.fotosNota?.length && <><p className="mt-2 text-sm text-muted-foreground">Onde é (toque para ampliar):</p><Miniaturas fotos={t.fotosNota} tam="h-20 w-28" /></>}
            {orig && enviosDe(orig).some((e) => e.fotos?.length) && <><p className="mt-2 text-sm text-muted-foreground">O que enviou antes:</p><Miniaturas fotos={enviosDe(orig).flatMap((e) => e.fotos ?? []).slice(-3)} tam="h-16 w-24" /></>}
          </div>
        ) : (t.nota || !!t.fotosNota?.length) && (
          // 4/12 (Rúben, em obra): a nota e as fotografias de onde é (ex.: as áreas a retificar), do gestor ou do supervisor da obra
          <div className="rounded-xl border border-warning/40 bg-warning/[0.08] px-3 py-2.5 text-[15px]" role="group" aria-label="Indicações para a equipa">
            <p className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" /><span className="whitespace-pre-line"><b className="font-medium">Das Operações:</b> {t.nota || "veja as fotografias de onde é."}</span></p>
            {!!t.fotosNota?.length && <Miniaturas fotos={t.fotosNota} tam="h-20 w-28" />}
          </div>
        )}
        {ex === "corrigir" && t.exec?.motivo && (
          <p className="flex items-start gap-2 rounded-xl bg-destructive/[0.07] px-3 py-2.5 text-[15px]"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden="true" /><span><b className="font-medium">{RESPONSAVEL_OBRA.n.split(" ")[0]} pediu uma correção:</b> {t.exec.motivo}. Corrija e envie um novo registo.</span></p>
        )}

        {im && (
          <p role="status" className="flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/[0.06] px-3 py-2.5 text-[15px]"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />
            <span><b className="font-semibold">Parada por um imprevisto:</b> {im.texto}. Não avance nesta tarefa: {im.tipo === "material" ? "o gestor da obra trata do material" : im.estado === "proposta" ? "o cliente está a decidir a proposta" : im.estado === "recusado" ? "o responsável está a decidir" : "o responsável prepara a proposta ao cliente"}. Recebe um aviso quando puder continuar.</span></p>
        )}

        {ex !== "feita" && <FaltaMaterial mats={mats} avisar={() => { setPedido(false); setProblema("material"); }} />}

        {/* 1. antes de começar */}
        <section id={alvoDoPasso("comecar", d.id, ti)} aria-labelledby={`antes-${ti}`} className="scroll-mt-4">
          <button type="button" onClick={() => setAbertoAntes(!abertoAntes)} aria-expanded={abertoAntes} className="flex min-h-11 w-full items-center justify-between gap-3 text-left">
            <h3 id={`antes-${ti}`} className="flex items-center gap-2 text-[17px] font-semibold tracking-tight"><Num n={1} ok={ex !== "por fazer"} />Antes de começar</h3>
            <ChevronDown className={cn("h-5 w-5 text-muted-foreground transition-transform", abertoAntes && "rotate-180")} aria-hidden="true" />
          </button>
          {abertoAntes && (
            <div className="mt-2 space-y-4 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-200">
              <Preparacao ctx={ctx} d={d} ti={ti} mats={mats} />
              {ex === "por fazer" && !im && (
                <Button size="lg" data-passo="" className="w-full sm:w-auto" onClick={() => run(() => { A.comecarTarefa(d.id, ti); setAbertoAntes(false); })}><HardHat className="mr-2 h-4 w-4" aria-hidden="true" />Começar a tarefa</Button>
              )}
            </div>
          )}
        </section>

        {ex !== "por fazer" && ex !== "feita" && !im && (
          <>
            {/* 2. o passo a passo */}
            <section aria-labelledby={`passos-${ti}`} className="border-t border-border pt-5">
              <div className="flex items-baseline justify-between gap-3">
                <h3 id={`passos-${ti}`} className="flex items-center gap-2 text-[17px] font-semibold tracking-tight"><Num n={2} ok={todos} />Microtarefas</h3>
                <span className="text-sm tabular-nums text-muted-foreground">{feitos.size} de {M.length}</span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true"><div className="h-full rounded-full bg-primary motion-safe:transition-[width] duration-500" style={{ width: `${M.length ? (feitos.size / M.length) * 100 : 0}%` }} /></div>
              {/* 30/11 (Rúben: «as microtarefas divididas por dias»): as de hoje primeiro; as dos outros dias da tarefa abrem-se em baixo */}
              {(() => {
                const item = (m: (typeof M)[number]) => {
                  const on = feitos.has(m.id), x = m.n, D = detalheMicro(m);
                  // 3/12: a que o gestor deu por feita já vem validada (não se desmarca aqui)
                  const val = t.exec?.passosValidados?.[String(m.id)];
                  return (
                    <li key={m.id}>
                      <button type="button" role="checkbox" aria-checked={on} aria-disabled={!!val || undefined} onClick={() => { if (!val) run(() => A.marcarPasso(d.id, ti, m.id)); }}
                        title={val ? `Feita e validada por ${val.quem}` : undefined}
                        className={cn("flex min-h-12 w-full items-center gap-3 rounded-xl border px-3 py-2 text-left text-[15px] transition-all active:scale-[0.99]", on ? "border-success/40 bg-success/[0.07]" : "border-input bg-card hover:border-foreground/40")}>
                        <span className={cn("grid h-6 w-6 shrink-0 place-items-center rounded-md border-2 transition-colors", on ? "border-success bg-success text-white" : "border-input")}>{on && <Check className="h-4 w-4 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-200" aria-hidden="true" />}</span>
                        <span className="min-w-0 flex-1"><span className={cn(on && "text-muted-foreground line-through decoration-muted-foreground/50")}>{x}</span>
                          {val && <span className="mt-0.5 flex items-center gap-1 text-xs font-medium text-success"><Check className="h-3 w-3" aria-hidden="true" />Feita e validada por {val.quem.split(" ")[0]}</span>}</span>
                      </button>
                      {/* 25/11: a checklist da tarefa da Mudelar no Infraspeak */}
                      {D.det.length > 0 && (
                        <details className="mt-1 pl-12 text-sm text-muted-foreground">
                          <summary className="flex min-h-11 cursor-pointer select-none items-center">Ver os {D.det.length} {D.det.length === 1 ? "ponto" : "pontos"}</summary>
                          <ul className="list-disc space-y-1 pl-4 pb-1">{D.det.map((y, j2) => <li key={j2}>{y}</li>)}</ul>
                        </details>
                      )}
                    </li>
                  );
                };
                if (t.dur <= 1) return <ul className="mt-3 space-y-2">{M.map(item)}</ul>;
                // 30/11: as que ficaram por fazer de dias anteriores vêm para cima (não se perdem); os dias que faltam abrem-se em baixo
                const R = ritmoMicro(t, M, feitos, k - 1), prox = microPorDia(t, M).filter((g) => g.dia > k - 1);
                return (
                  <>
                    {R.atrasadas.length > 0 && (
                      <>
                        <p className="mt-3 text-xs font-semibold uppercase tracking-[0.1em] text-amber-700 dark:text-amber-400">Ficaram por fazer · {R.atrasadas.length}</p>
                        <ul className="mt-1.5 space-y-2">{R.atrasadas.map(item)}</ul>
                      </>
                    )}
                    <p className="mt-3 text-xs font-semibold uppercase tracking-[0.1em] text-primary">Hoje · dia {k} de {t.dur}</p>
                    {R.deHoje.length ? <ul className="mt-1.5 space-y-2">{R.deHoje.map(item)}</ul>
                      : <p className="mt-1 text-sm text-muted-foreground">Nenhuma microtarefa marcada para hoje.</p>}
                    {prox.length > 0 && (
                      <details className="mt-3 rounded-xl bg-muted/40 px-3 py-1">
                        <summary className="flex min-h-11 cursor-pointer select-none items-center text-sm font-medium">Os próximos dias · {R.proximas.length}</summary>
                        {prox.map((g) => (
                          <div key={g.dia} className="pb-2">
                            <p className="py-1 text-xs font-semibold uppercase tracking-[0.1em] text-muted-foreground">Dia {g.dia + 1}</p>
                            <ul className="space-y-2">{g.L.map((x) => item(x.m))}</ul>
                          </div>
                        ))}
                      </details>
                    )}
                  </>
                );
              })()}
              {(todos || ultimoDia) && (
                <div className="mt-4 rounded-xl bg-muted/60 p-3">
                  <p className="text-sm font-medium">Antes de dar por feita, verifique</p>
                  <ul className="mt-1.5 space-y-1 text-[15px]">{I.verificar.map((x) => <li key={x} className="flex gap-2"><Check className="mt-1 h-3.5 w-3.5 shrink-0 text-primary" aria-hidden="true" />{x}</li>)}</ul>
                </div>
              )}
            </section>

            {rt && ((rt.aMais >= 1 && rt.ritmo > 0) || rt.semRegisto >= 2) && <RitmoParaOTecnico r={rt} avisar={() => { setPedido(false); setProblema("ritmo"); }} />}

            {/* 3. o registo de hoje */}
            <section id={alvoDoPasso("registar", d.id, ti)} aria-labelledby={`reg-${ti}`} className="scroll-mt-4 border-t border-border pt-5">
              <h3 id={`reg-${ti}`} className="flex items-center gap-2 text-[17px] font-semibold tracking-tight"><Num n={3} ok={envHoje.length > 0} />Registo de hoje</h3>
              {envHoje.length > 0 && !mais ? (
                // enviado: o que foi (como o responsável e o cliente o veem) e, se for preciso, mais um registo
                <div className="mt-3 rounded-xl border border-success/30 bg-success/[0.06] p-3 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-200">
                  <p className="flex items-center gap-2 text-[15px] font-medium text-success"><Check className="h-4 w-4" aria-hidden="true" />Registo enviado</p>
                  <ol className="mt-2">{envHoje.map((e, k) => <EnvioItem key={k} e={e} p={p} ultimo={k === envHoje.length - 1} />)}</ol>
                  <div className="mt-2 flex flex-wrap gap-x-5">
                    <button type="button" onClick={() => setMais(true)} className="min-h-11 text-[15px] font-medium text-primary underline-offset-4 hover:underline">{todos || ultimoDia ? "Terminar a tarefa" : "Enviar mais um registo"}</button>
                  </div>
                </div>
              ) : <RegistoDoDia ctx={ctx} d={d} ti={ti} podeTerminar={todos || ultimoDia} cor={cor} enviado={() => setMais(false)}
                    faltouMaterial={() => { setPedido(false); setProblema("material"); }} pedidoCliente={() => { setProblema(false); setPedido(true); }} />}
            </section>
          </>
        )}

        {ex === "feita" && (
          <p className="flex items-center gap-2 rounded-xl bg-warning/[0.1] px-3 py-3 text-[15px]"><Clock className="h-5 w-5 shrink-0 text-warning" aria-hidden="true" />Tarefa terminada. À espera da validação de {RESPONSAVEL_OBRA.n}.</p>
        )}

        {/* o histórico e um problema */}
        <div className="flex flex-wrap gap-x-5 gap-y-1 border-t border-border pt-4">
          <button type="button" onClick={() => setHist(!hist)} aria-expanded={hist} className="inline-flex min-h-11 items-center gap-1.5 text-[15px] font-medium text-primary underline-offset-4 hover:underline">
            {hist ? "Esconder o histórico" : `Histórico da tarefa (${enviosDe(t).length})`}<ChevronDown className={cn("h-4 w-4 transition-transform", hist && "rotate-180")} aria-hidden="true" />
          </button>
          {!problema && <button type="button" onClick={() => setProblema("geral")} className="inline-flex min-h-11 items-center gap-1.5 text-[15px] font-medium text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"><AlertTriangle className="h-4 w-4" aria-hidden="true" />Registar imprevisto</button>}
        </div>
        {hist && <div className="motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-200"><HistoricoTarefa t={t} p={p} /></div>}
        {problema && <RegistarImprevisto key={problema} ctx={ctx} d={d} ti={ti} fechar={() => setProblema(false)}
          {...(problema === "material" ? { inicial: { tipo: "material" as const, texto: `Faltou material para ${nomeCurtoTarefa(t.nome).toLowerCase()}: ` } }
            : problema === "ritmo" && rt ? { inicial: { grav: "atrasa" as const, dias: rt.aMais, texto: `Não vou conseguir acabar ${nomeCurtoTarefa(t.nome).toLowerCase()} nos dias previstos: faltam cerca de ${nfmt(Math.round(rt.faltaH))} h. ` } } : {})} />}
        {pedido && <PedidoDoCliente ctx={ctx} d={d} ti={ti} fechar={() => setPedido(false)} />}
      </div>
    </article>
  );
}

/** 19/11 (auditoria): «O cliente pediu uma alteração». Quem planeia a obra abre já a tarefa no Estúdio da obra («Porquê?» › «O cliente
 *  pediu» prepara a adenda); o técnico escreve o que o cliente pediu e o pedido vai ao gestor da obra (no Hoje dele). */
function PedidoDoCliente({ ctx, d, ti, fechar }: { ctx: Ctx; d: Negocio; ti: number; fechar: () => void }) {
  const { S, A, run } = ctx;
  const [texto, setTexto] = useState("");
  const planeia = podeNeg(S.role, "obra.planear");
  const t = d.obra.plano!.tasks[ti];
  return (
    <div role="group" aria-label="O cliente pediu uma alteração" className="space-y-4 rounded-2xl border border-border bg-card p-4 animate-in fade-in-0 slide-in-from-top-1 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <p className="flex items-center gap-2 text-base font-semibold"><MessageSquare className="h-5 w-5 text-primary" aria-hidden="true" />O cliente pediu uma alteração</p>
        <button type="button" onClick={fechar} aria-label="Fechar" className="grid h-11 w-11 place-items-center rounded-lg text-muted-foreground hover:bg-muted"><X className="h-4 w-4" /></button>
      </div>
      {planeia ? (
        <>
          <p className="text-[15px] text-muted-foreground">Abra a tarefa no Estúdio da obra: mude o que o cliente pediu e, em «Porquê?», escolha «O cliente pediu». A adenda fica pronta a enviar.</p>
          <Button size="lg" onClick={() => run(() => { A.pedidoDoCliente(d.id, ti, texto); fechar(); })}>Abrir no Estúdio da obra<ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" /></Button>
        </>
      ) : (
        <>
          <label className="block space-y-1.5">
            <span className="text-[15px] font-medium">O que pediu o cliente?</span>
            <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={2} placeholder="Ex.: quer o nicho do duche 20 cm mais largo"
              className="w-full rounded-xl border border-input bg-background px-3 py-2.5 text-[15px] outline-none focus-visible:ring-2 focus-visible:ring-ring" />
          </label>
          <p className="text-sm text-muted-foreground">Vai para o gestor da obra, com a tarefa ({nomeCurtoTarefa(t.nome)}). Ele combina com o cliente e prepara a adenda. Continue o que estava combinado.</p>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="ghost" size="lg" onClick={fechar}>Cancelar</Button>
            <Button size="lg" disabled={!texto.trim()} onClick={() => run(() => { if (A.pedidoDoCliente(d.id, ti, texto) != null) fechar(); })}>Enviar ao gestor da obra</Button>
          </div>
        </>
      )}
    </div>
  );
}

/** 19/11 (auditoria): o passo «Medir no local» de quem o gestor da obra escolheu para medir: a obra, as medidas da visita a conferir e o
 *  Estúdio das medidas (para quem pode aceitá-las; sem a permissão, diz-se a quem pedir). */
function MedirNoLocal({ ctx, eu }: { ctx: Ctx; eu: string }) {
  const L = medicoesDe(ctx.S.deals, eu);
  if (!L.length) return null;
  const pode = podeNeg(ctx.S.role, "obra.planear");
  return (
    <section aria-labelledby="ht-medir" className="mt-6">
      <h2 id="ht-medir" className="flex items-center gap-2 text-xl font-semibold tracking-tight"><Ruler className="h-5 w-5 text-primary" aria-hidden="true" />Medir no local</h2>
      <ul className="mt-3 space-y-3">
        {L.map((d) => {
          const CM = camposMedida(LINHAS[d.linha]), morada = d.f.morada || d.local;
          return (
            <li key={d.id} className={cn(CARTAO, "space-y-3 p-4")}>
              <div>
                <p className="text-base font-semibold">{d.nome} · {d.servico}</p>
                <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(morada)}`} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center gap-1.5 text-[15px] text-primary underline-offset-4 hover:underline"><MapPin className="h-4 w-4" aria-hidden="true" />{morada}</a>
              </div>
              {pode ? <AbrirEstudioMedidas ctx={ctx} d={d} /> : (
                <>
                  {CM.length > 0 && <ul className="flex flex-wrap gap-2">{CM.slice(0, 6).map(([k, l]) => <li key={k} className="rounded-full bg-muted px-3 py-1 text-sm"><span className="text-muted-foreground">{l.split(" (")[0]}</span> <b className="font-semibold tabular-nums">{nfmt(medida(d.visita.med, k))}</b></li>)}</ul>}
                  <p className="text-sm text-muted-foreground">Confira estas medidas no local. Aceitá-las no Estúdio das medidas pede a permissão Planear a obra: peça-a ao administrador, ou passe as medidas ao gestor da obra.</p>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** O material da fase da tarefa (o mesmo que as Operações veem). 09/11 (20270111870000): sem client_orders.view, com
 *  negocios.obra.materiais (o técnico): a mesma leitura das Operações (obra_materiais_ler), uma por minuto por obra (cache). */
function useMateriaisDaTarefa(ctx: Ctx, d: Negocio, ti: number): Mat[] {
  const t = d.obra.plano!.tasks[ti];
  const db = useInventario();
  const lida = useMateriaisDaObra(ctx, d);
  const inv = lida.k === "lidos" ? lida.m.inv : d.obra.ec?.ref ? resumoEcNegocio(db, d.obra.ec.ref) : null;
  const G = lida.k === "lidos" ? materiaisPorFase(d, inv, lida.m.linhas) : lida.k === "fora" ? materiaisPorFase(d, inv) : [];
  return G.find((g) => g.fase === t.fase)?.itens ?? [];
}
/** O material que já se pode usar (na obra, na carrinha, reservado no armazém ou recebido). */
const MAT_PRONTO: ReadonlySet<Mat["estado"]> = new Set(["na obra", "na carrinha", "reservado", "recebido"]);

/** O que preparar para uma tarefa: o que fazer antes, a proteção, o material da fase e o que levar. */
function Preparacao({ ctx, d, ti, mats: dados }: { ctx: Ctx; d: Negocio; ti: number; mats?: Mat[] }) {
  const p = d.obra.plano!, t = p.tasks[ti], I = instrucoesDe(t);
  const lidos = useMateriaisDaTarefa(ctx, d, ti);
  const mats = dados ?? lidos;
  const equip = equipamentosDaObra(p).filter((e) => e.tarefas.includes(t.nome) || e.origem === "Frota");
  return (
    <>
      <ul className="space-y-1.5 text-[15px]">{I.antes.map((x) => <li key={x} className="flex gap-2"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />{x}</li>)}</ul>
      <div>
        <p className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground"><ShieldCheck className="h-4 w-4" aria-hidden="true" />Proteção</p>
        <ul className="mt-1.5 flex flex-wrap gap-1.5">{I.epi.map((x) => <li key={x} className="rounded-full bg-muted px-2.5 py-1 text-sm">{x}</li>)}</ul>
      </div>
      {mats.length > 0 && (
        <div>
          <p className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground"><Package className="h-4 w-4" aria-hidden="true" />Material desta fase</p>
          <ul className="mt-1.5 divide-y divide-border rounded-xl border border-border">
            {mats.map((m, k) => (
              <li key={`${m.n}:${k}`} className="flex items-center justify-between gap-3 px-3 py-2 text-[15px]">
                <span className="min-w-0">{m.n}</span>
                <span className={cn("shrink-0 text-sm tabular-nums", MAT_PRONTO.has(m.estado) ? "text-success" : "text-warning")}>{nfmt(m.q)} {m.un} · {m.estado}{m.quando ? ` ${m.quando}` : ""}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {equip.length > 0 && (
        <div>
          <p className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground"><Wrench className="h-4 w-4" aria-hidden="true" />Levar</p>
          <ul className="mt-1.5 flex flex-wrap gap-1.5">{equip.map((e) => <li key={e.n} className="rounded-full border border-border px-2.5 py-1 text-sm">{e.n}{e.origem === "Aluguer" ? " (aluguer)" : ""}</li>)}</ul>
        </div>
      )}
      <div>
        <p className="flex items-center gap-1.5 text-sm font-medium text-muted-foreground"><ListChecks className="h-4 w-4" aria-hidden="true" />O passo a passo</p>
        <ol className="mt-1.5 space-y-1 text-[15px]">{I.passos.map((x, i) => <li key={x} className="flex gap-2"><span className="w-5 shrink-0 text-right tabular-nums text-muted-foreground">{i + 1}.</span>{x}</li>)}</ol>
      </div>
    </>
  );
}

/** 21/10: uma tarefa que vem a seguir: quando começa, quem está a trabalhar antes (ao vivo) e, num toque, o que preparar. */
/** 23/11 (revisão: «no Hoje de cada técnico fica a mudança marcada»): a tarefa que o gestor mudou, com o aviso ainda por ver. */
function Mudou({ p, ti, tec, claro = false }: { p: Plano; ti: number; tec: string | null | undefined; claro?: boolean }) {
  const a = tec ? avisosPorVer(p, tec).filter((x) => x.a.ti === ti).at(-1)?.a : undefined;
  if (!a) return null;
  return (
    <p className={cn("mt-1.5 inline-flex max-w-full items-start gap-1.5 rounded-lg px-2 py-1 text-sm font-medium", claro ? "bg-white/90 text-amber-900" : "bg-warning/[0.12] text-amber-900 dark:text-amber-200")}>
      <BellRing className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span>Mudou: {a.t}</span>
    </p>
  );
}

function TarefaASeguir({ ctx, x, eu }: { ctx: Ctx; x: ASeguir; eu: string }) {
  const { d, t, ti, antes, faltam } = x;
  const p = d.obra.plano!, cor = t.fase ? COR_FASE[t.fase] : "#7c5ce0";
  const [aberto, setAberto] = useState(false);
  // a data (o calendário salta os fins de semana: "daqui a N dias" enganava)
  const quando = faltam === 1 ? "amanhã" : rotuloDia(p, t.dia);
  const a = antes?.t, ea = a ? estadoDe(a) : null, outro = !!a && a.tec !== eu;
  const nomeA = a ? (outro ? TECS.find((y) => y.id === a.tec)?.n.split(" ")[0] ?? "a equipa" : "si") : "";
  const hojeA = a ? diaDaTarefa(a, p.dia) : null;
  // o estado do trabalho de antes, em linguagem do terreno
  const frase = !a ? null
    : ea === "validada" || ea === "feita" ? `${outro ? nomeA : "Já"} terminou${outro ? "" : " a sua tarefa"}. Está tudo pronto para si.`
    : hojeA != null ? `${outro ? nomeA : "Você"} ${ea === "por fazer" ? "tem-na hoje" : "está a fazê-la hoje"} (${rotuloDiaTarefa(a, p.dia)}). Acaba ${rotuloDia(p, a.dia + a.dur - 1)}.`
    : a.dia > p.dia ? `${outro ? nomeA : "Você"} começa ${rotuloDia(p, a.dia)} e acaba ${rotuloDia(p, a.dia + a.dur - 1)}.`
    : `Atrasada: devia ter acabado ${rotuloDia(p, a.dia + a.dur - 1)}.`;
  return (
    <article className={cn(CARTAO, "overflow-hidden")} aria-label={`${t.nome} · ${d.nome} · ${quando}`}>
      <div className="flex">
        <span className="w-1.5 shrink-0" style={{ background: cor }} aria-hidden="true" />
        <div className="min-w-0 flex-1 p-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-base font-semibold" title={t.nome}>{nomeDaTarefa(t)}</p>
              <p className="text-sm text-muted-foreground">{d.nome} · {d.f.localidade || d.local.split(",").pop()?.trim()}</p>
              <Mudou p={p} ti={ti} tec={eu} />
            </div>
            <span className="shrink-0 rounded-full bg-primary/[0.08] px-2.5 py-1 text-sm font-medium text-primary first-letter:uppercase">{quando}</span>
          </div>
          <p className="mt-1 text-sm text-muted-foreground">{faltam === 1 ? `Começa ${rotuloDia(p, t.dia)} · ` : ""}{t.dur === 1 ? "1 dia" : `${t.dur} dias`} · cerca de {hfmt(horasPorDia(t))} h por dia</p>

          {a && (
            // quem trabalha antes: quando acabar, é a vez dele
            <div className={cn("mt-3 rounded-xl p-3", ea === "validada" || ea === "feita" ? "bg-success/[0.07]" : hojeA == null && a.dia <= p.dia ? "bg-warning/[0.1]" : "bg-muted/60")}>
              <p className="text-sm font-medium text-muted-foreground">Antes de si</p>
              <div className="mt-1.5 flex items-center gap-3">
                <AvatarTec id={a.tec} tam="h-9 w-9" />
                <div className="min-w-0 flex-1">
                  <p className="flex flex-wrap items-center gap-x-2 text-[15px] font-medium"><span title={a.nome}>{nomeCurtoTarefa(a.nome)}</span><ChipEstado e={ea!} /></p>
                </div>
              </div>
              <p className="mt-2 text-[15px]">{frase}</p>
            </div>
          )}

          <button type="button" onClick={() => setAberto(!aberto)} aria-expanded={aberto} className="mt-2 inline-flex min-h-11 items-center gap-1.5 text-[15px] font-medium text-primary underline-offset-4 hover:underline">
            {aberto ? "Esconder" : "Preparar com antecedência"}<ChevronDown className={cn("h-4 w-4 transition-transform", aberto && "rotate-180")} aria-hidden="true" />
          </button>
          {aberto && <div className="mt-2 space-y-4 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-200"><Preparacao ctx={ctx} d={d} ti={ti} /></div>}
        </div>
      </div>
    </article>
  );
}

/** 7/12: as horas num toque: as previstas e as mais comuns (meio dia, dia inteiro), por ordem. */
export function horasRapidas(previstas: number): number[] {
  return [...new Set([4, 8, previstas].filter((h) => h > 0 && h <= 12))].sort((a, b) => a - b);
}

/** 7/12: no telemóvel, o próximo passo do técnico numa barra ao fundo (ao alcance do polegar), por cima dos botões redondos da app
 *  (Olyvia e chat, fixed bottom-4: a mesma folga do rodapé do PainelAspeto3D). Some quando o sítio do passo já está à vista: um só
 *  botão principal no ecrã. Tocar leva à tarefa (o «Começar» e o registo ficam lá, com o que é preciso ver antes). */
function AgoraDoTecnico({ ctx, eu }: { ctx: Ctx; eu: string }) {
  const passo = proximoPassoDoTecnico(ctx.S, eu);
  const alvo = passo?.alvo ?? null;
  const [aVista, setAVista] = useState(false);
  useEffect(() => {
    setAVista(false);
    if (!alvo || typeof IntersectionObserver === "undefined") return;
    const el = document.getElementById(alvo);
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setAVista(e.isIntersecting), { rootMargin: "0px 0px -96px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [alvo]);
  if (!passo || aVista) return null;
  const { d, t, rot, depois } = passo;
  const ir = () => {
    const el = document.getElementById(passo.alvo);
    el?.scrollIntoView?.({ behavior: "smooth", block: "start" });
    // o foco vai para o botão do passo («Começar a tarefa») ou, no registo, para o título (o leitor de ecrã diz onde está)
    const f = el?.querySelector<HTMLElement>("[data-passo]") ?? el?.querySelector<HTMLElement>("h3");
    if (f) { if (f.tagName === "H3") f.tabIndex = -1; f.focus({ preventScroll: true }); }
  };
  return (
    <div role="region" aria-label="O próximo passo" className="sticky bottom-[4.75rem] z-20 mt-4 sm:hidden">
      <div className="flex items-center gap-3 rounded-2xl border border-border bg-card/95 py-2 pl-4 pr-2 shadow-[var(--shadow-lg)] backdrop-blur supports-[backdrop-filter]:bg-card/85">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-[0.1em] text-primary">Agora{depois > 0 ? ` · depois mais ${depois}` : ""}</p>
          <p className="truncate text-[15px] font-medium leading-snug" title={t.nome}>{nomeDaTarefa(t)}</p>
          <p className="truncate text-sm leading-snug text-muted-foreground">{d.nome}</p>
        </div>
        <Button type="button" className="min-h-12 shrink-0 px-4" onClick={ir}>{rot}<ArrowRight className="ml-1.5 h-4 w-4" aria-hidden="true" /></Button>
      </div>
    </div>
  );
}

/** 7/12: o material da fase da tarefa que ainda não está pronto a usar, à vista no cartão (antes ficava dentro de «Antes de começar»). */
function FaltaMaterial({ mats, avisar }: { mats: Mat[]; avisar: () => void }) {
  const F = mats.filter((m) => !MAT_PRONTO.has(m.estado));
  if (!F.length) return null;
  return (
    <div role="group" aria-label="Material desta fase por chegar" className="rounded-xl border border-warning/40 bg-warning/[0.08] px-3 py-2.5 text-[15px]">
      <p className="flex items-start gap-2"><PackageX className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
        <span><b className="font-medium">{F.length === mats.length ? "O material desta fase ainda não está na obra" : `${F.length} de ${mats.length} materiais desta fase ainda não estão na obra`}</b></span></p>
      <ul className="mt-1.5 space-y-0.5 pl-6 text-sm">
        {F.slice(0, 3).map((m, k) => <li key={`${m.n}:${k}`}><span>{m.n}</span> <span className="text-muted-foreground tabular-nums">· {nfmt(m.q)} {m.un} · {m.estado}{m.quando ? ` ${m.quando}` : ""}</span></li>)}
        {F.length > 3 && <li className="text-muted-foreground">e mais {F.length - 3}</li>}
      </ul>
      <button type="button" onClick={avisar} className="ml-6 mt-1 inline-flex min-h-11 items-center text-[15px] font-medium text-primary underline-offset-4 hover:underline">Faz falta hoje? Avise o gestor da obra</button>
    </div>
  );
}

/** 7/12: o radar do ritmo do lado do técnico: pelas horas registadas, se a tarefa cabe nos dias que faltam. Só aparece quando não cabe
 *  (ou quando há dias sem registo), sem culpas: diz o que falta e deixa pedir mais tempo ao responsável num toque. */
function RitmoParaOTecnico({ r, avisar }: { r: NonNullable<ReturnType<typeof ritmoDaTarefa>>; avisar: () => void }) {
  const dd = (n: number) => `${n} ${n === 1 ? "dia útil" : "dias úteis"}`;
  return (
    <div role="status" aria-label="O ritmo desta tarefa" className="rounded-xl border border-warning/40 bg-warning/[0.08] px-3 py-2.5 text-[15px]">
      <p className="flex items-start gap-2"><Clock className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
        <span>
          {r.aMais >= 1 && r.ritmo > 0
            ? <><b className="font-medium">Faltam cerca de {nfmt(Math.round(r.faltaH))} h e o plano dá {dd(r.restantes)}.</b> Ao ritmo dos registos ({nfmt(Math.round(r.ritmo * 10) / 10)} h por dia), precisa de mais {dd(r.aMais)}.</>
            : <><b className="font-medium">Sem registos há {dd(r.semRegisto)}.</b> Registe o dia para o responsável ver como vai a tarefa.</>}
        </span></p>
      {r.aMais >= 1 && r.ritmo > 0 && <button type="button" onClick={avisar} className="ml-6 mt-1 inline-flex min-h-11 items-center text-[15px] font-medium text-primary underline-offset-4 hover:underline">Pedir mais tempo ao responsável</button>}
    </div>
  );
}

function Num({ n, ok }: { n: number; ok: boolean }) {
  return <span className={cn("grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-semibold", ok ? "bg-success text-white" : "bg-primary/10 text-primary")} aria-hidden="true">{ok ? <Check className="h-3.5 w-3.5" /> : n}</span>;
}

/** O registo do dia: horas (as previstas para hoje, já sugeridas), fotografias e o que fez. Um envio: vai ao responsável e ao portal. */
function RegistoDoDia({ ctx, d, ti, podeTerminar, cor, enviado, faltouMaterial, pedidoCliente }: { ctx: Ctx; d: Negocio; ti: number; podeTerminar: boolean; cor: string; enviado: () => void;
  /** 19/11 (auditoria): as duas ações que eram só texto */ faltouMaterial: () => void; pedidoCliente: () => void }) {
  const { A, run } = ctx;
  const p = d.obra.plano!, t = p.tasks[ti];
  const [horas, setHoras] = useState(horasPorDia(t));
  // 20/11 (auditoria, Lote 3): com a base ligada cada fotografia guarda-se logo (1600 px) e fica só a referência; sem limite escondido
  const F = useFotosAJuntar(d.id), fotos = F.fotos;
  const [nota, setNota] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const [camara, setCamara] = useState(false);
  const falta = [!(horas > 0) && "as horas", F.aGuardar > 0 && "acabar de guardar as fotografias", !fotos.length && "uma fotografia", !nota.trim() && "o que fez hoje"].filter(Boolean) as string[];
  const enviar = (feita: boolean) => { if (F.aGuardar > 0) return; run(() => { A.enviarRegisto(d.id, ti, { horas, fotos, nota, feita }); F.limpar(); setNota(""); enviado(); }); };
  return (
    <div className="mt-3 space-y-4">
      {camara && <Camara titulo={t.nome} fechar={() => setCamara(false)} tirar={(u) => void F.juntar([u])} semCamara={() => { setCamara(false); input.current?.click(); }} />}
      <div>
        <p className="text-sm font-medium text-muted-foreground">Horas de hoje <span className="font-normal">(previstas {hfmt(horasPorDia(t))} h)</span></p>
        <span role="group" aria-label="Horas de hoje" className="mt-1.5 inline-flex items-center rounded-xl border border-input bg-card p-0.5">
          <button type="button" aria-label="Menos meia hora" disabled={horas <= 0} onClick={() => setHoras(Math.max(0, horas - 0.5))} className="grid h-12 w-12 place-items-center rounded-lg hover:bg-muted disabled:opacity-30"><Minus className="h-4 w-4" /></button>
          <output className="min-w-[5.5rem] text-center text-xl font-semibold tabular-nums">{nfmt(horas)} h</output>
          <button type="button" aria-label="Mais meia hora" onClick={() => setHoras(horas + 0.5)} className="grid h-12 w-12 place-items-center rounded-lg hover:bg-muted"><Plus className="h-4 w-4" /></button>
        </span>
        {/* 7/12 (o técnico com uma mão): as horas mais comuns num toque, em vez de muitos toques de meia hora */}
        <div role="group" aria-label="Horas num toque" className="mt-2 flex flex-wrap gap-1.5">
          {horasRapidas(horasPorDia(t)).map((h) => (
            <button key={h} type="button" aria-pressed={horas === h} onClick={() => setHoras(h)}
              className={cn("min-h-11 min-w-14 rounded-full border px-3 text-[15px] tabular-nums transition-colors", horas === h ? "border-primary bg-primary/[0.08] font-semibold text-primary" : "border-input hover:border-foreground/40")}>
              {nfmt(h)} h
            </button>
          ))}
        </div>
      </div>
      <div>
        <p className="text-sm font-medium text-muted-foreground">Fotografias do trabalho <span className="font-normal">(o cliente vê-as no portal; até {F.max} por envio)</span></p>
        <div className="mt-1.5 flex flex-wrap items-center gap-2">
          {fotos.map((f, k) => (
            <span key={k} className="relative motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-200">
              <FotoObra src={f} alt={`Fotografia ${k + 1}`} className="h-20 w-28 rounded-lg border border-border object-cover" />
              <button type="button" aria-label={`Tirar a fotografia ${k + 1}`} onClick={() => F.tirar(k)} className="absolute -right-4 -top-4 grid h-11 w-11 place-items-center"><span className="grid h-7 w-7 place-items-center rounded-full border border-border bg-card shadow"><X className="h-3.5 w-3.5" /></span></button>
            </span>
          ))}
          <input ref={input} type="file" accept="image/*" capture="environment" multiple className="sr-only" aria-label="Escolher fotografias" onChange={(e) => { void F.juntar(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
          <Button variant="outline" className="min-h-12" disabled={F.cheio} onClick={() => (temCamara() ? setCamara(true) : input.current?.click())}><Camera className="mr-1.5 h-4 w-4" aria-hidden="true" />Tirar fotografia</Button>
          {temCamara() && <button type="button" disabled={F.cheio} onClick={() => input.current?.click()} className="inline-flex min-h-11 items-center gap-1.5 px-1 text-[15px] font-medium text-primary underline-offset-4 hover:underline disabled:opacity-50">Escolher da galeria</button>}
          <button type="button" disabled={F.cheio} onClick={() => F.juntarPronta(fotoExemplo(t.nome, cor, enviosDe(t).length + fotos.length))} className="inline-flex min-h-11 items-center gap-1.5 px-1 text-[15px] font-medium text-primary underline-offset-4 hover:underline disabled:opacity-50"><ImagePlus className="h-4 w-4" aria-hidden="true" />Usar uma de exemplo</button>
        </div>
        <EstadoFotos aGuardar={F.aGuardar} erro={F.erro} className="mt-1.5" />
      </div>
      <div>
        <label htmlFor={`nota-${d.id}-${ti}`} className="text-sm font-medium text-muted-foreground">O que fez hoje</label>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {RAPIDAS.map((r) => <button key={r} type="button" onClick={() => setNota((n) => (n.trim() ? n.trim() + " " : "") + r)} className="min-h-11 rounded-full border border-input px-3 text-sm hover:border-foreground/40">{r}</button>)}
          {/* 19/11 (auditoria): eram só texto na nota; agora avisam quem trata (o gestor da obra) */}
          <button type="button" onClick={() => { setNota((n) => (n.trim() ? n.trim() + " " : "") + "Faltou material."); faltouMaterial(); }} className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-warning/50 bg-warning/[0.08] px-3 text-sm hover:border-warning"><PackageX className="h-3.5 w-3.5" aria-hidden="true" />Faltou material</button>
          <button type="button" onClick={() => { setNota((n) => (n.trim() ? n.trim() + " " : "") + "O cliente pediu uma alteração."); pedidoCliente(); }} className="inline-flex min-h-11 items-center gap-1.5 rounded-full border border-primary/40 bg-primary/[0.06] px-3 text-sm hover:border-primary"><MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />O cliente pediu uma alteração</button>
        </div>
        <textarea id={`nota-${d.id}-${ti}`} value={nota} onChange={(e) => setNota(e.target.value)} rows={3} placeholder="Ex.: assentei as paredes do duche e metade do chão; amanhã betumo as juntas."
          className="mt-2 w-full rounded-xl border border-input bg-background px-3 py-2.5 text-[15px] outline-none focus-visible:ring-2 focus-visible:ring-ring" />
      </div>
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        {podeTerminar ? (
          <>
            <Button size="lg" disabled={!!falta.length} onClick={() => enviar(true)}><Check className="mr-2 h-4 w-4" aria-hidden="true" />Enviar e terminar a tarefa</Button>
            <Button size="lg" variant="outline" disabled={!!falta.length} onClick={() => enviar(false)}>Enviar sem terminar</Button>
          </>
        ) : <Button size="lg" disabled={!!falta.length} onClick={() => enviar(false)}>Enviar o registo de hoje<ArrowRight className="ml-2 h-4 w-4" aria-hidden="true" /></Button>}
      </div>
      {falta.length > 0 && <p className="text-sm text-muted-foreground">Falta {falta.join(", ").replace(/, ([^,]*)$/, " e $1")}.</p>}
    </div>
  );
}

/* ------------------------------------------------------------------ a câmara na app (21/10) */
/** Há câmara ao vivo? (precisa de https ou localhost; sem ela, o botão abre a câmara do telemóvel pelo seletor de ficheiros) */
const temCamara = () => typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && window.isSecureContext;

/** A câmara dentro da app: vê-se o que se vai fotografar, tira-se num toque (várias seguidas) e volta-se ao registo. */
function Camara({ titulo, fechar, tirar, semCamara }: { titulo: string; fechar: () => void; tirar: (dataUrl: string) => void; semCamara: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [pronta, setPronta] = useState(false);
  const [flash, setFlash] = useState(0);
  const [n, setN] = useState(0);
  useEffect(() => {
    let fluxo: MediaStream | null = null, vivo = true;
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1920 } }, audio: false })
      .then((s) => {
        if (!vivo) { s.getTracks().forEach((x) => x.stop()); return; }
        fluxo = s;
        if (video.current) { video.current.srcObject = s; void video.current.play().then(() => setPronta(true)).catch(() => setPronta(true)); }
      })
      .catch(() => { if (vivo) semCamara(); });
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") fechar(); };
    window.addEventListener("keydown", esc);
    return () => { vivo = false; fluxo?.getTracks().forEach((x) => x.stop()); window.removeEventListener("keydown", esc); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const disparar = () => {
    const v = video.current;
    if (!v || !v.videoWidth) return;
    // 20/11 (auditoria, Lote 3): até 1600 px, como as fotografias da visita (é prova para o auto de receção); sem a base, reduz-se ao juntar
    const k = Math.min(1, 1600 / Math.max(v.videoWidth, v.videoHeight)), c = document.createElement("canvas");
    c.width = Math.round(v.videoWidth * k); c.height = Math.round(v.videoHeight * k);
    c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
    tirar(c.toDataURL("image/jpeg", 0.8));
    setN((x) => x + 1); setFlash((x) => x + 1);
  };
  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Câmara" className="fixed inset-0 z-[1000] flex flex-col bg-black text-white animate-in fade-in-0">
      <div className="flex items-center justify-between gap-3 px-4 py-3">
        <p className="min-w-0 truncate text-[15px]"><span className="text-white/70">Fotografia de</span> {titulo}</p>
        <button type="button" onClick={fechar} aria-label="Fechar a câmara" className="grid h-11 w-11 place-items-center rounded-full bg-white/15 hover:bg-white/25"><X className="h-5 w-5" /></button>
      </div>
      <div className="relative min-h-0 flex-1">
        <video ref={video} playsInline muted className="absolute inset-0 h-full w-full object-contain" />
        {!pronta && <p className="absolute inset-0 grid place-items-center text-white/70">A abrir a câmara…</p>}
        {flash > 0 && <span key={flash} className="pointer-events-none absolute inset-0 bg-white animate-out fade-out-0 duration-300 fill-mode-forwards" aria-hidden="true" />}
      </div>
      <div className="flex items-center justify-between px-6 pb-8 pt-4">
        <span className="w-24 text-sm text-white/80">{n ? `${n} ${n === 1 ? "tirada" : "tiradas"}` : ""}</span>
        <button type="button" onClick={disparar} disabled={!pronta} aria-label="Tirar a fotografia"
          className="grid h-20 w-20 place-items-center rounded-full border-4 border-white transition-transform active:scale-90 disabled:opacity-40"><span className="h-16 w-16 rounded-full bg-white" /></button>
        <button type="button" onClick={fechar} className="w-24 text-right text-[15px] font-semibold">{n ? "Concluído" : "Cancelar"}</button>
      </div>
    </div>,
    document.body,
  );
}
