// 14/12 (Rúben, na 1056: «nesta secção metemos tipo uma linha do tempo interativa e com animação»). A linha do tempo no topo da Execução:
//  · os dias da obra, do arranque ao fim, com o hoje marcado (uma linha com um pulso suave);
//  · as tarefas em blocos pelas fases, nas cores delas, e o estado de cada uma: feita, em curso (enche até à parte feita), atrasada (a
//    parte em atraso até hoje às riscas vermelhas) e por fazer;
//  · passar o rato ou tocar mostra o nome, quem faz, as datas e as horas; clicar abre o mesmo painel da lista; a fase filtra a lista;
//  · arrasta-se ou rola-se para o lado, e «Hoje» volta a hoje. Com «reduzir movimento», nada mexe.
// Só lê o plano que já está carregado (o testarh está saturado: nenhuma leitura nova à base).
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, Check, Clock, Crosshair, Pause, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { nfmt, type Plano, type Tarefa } from "../motor";
import { COR_FASE, FASES_OBRA } from "../fasesObra";
import { AvatarTec, nomeTec } from "../AcompanhamentoObra";
import { useReduzir, SAIDA } from "../movimento";
import { ICONE_DA_FASE } from "./CaminhoCritico";
import { ROTULO_VIVO, diasDeAtraso, estadoVivo, feitoDe, nomeDaTarefa, type EstadoVivo } from "./planoVivo";

const horas = (h: number) => nfmt(Math.round(h * 10) / 10);
const MES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const SEMANA = ["D", "S", "T", "Q", "Q", "S", "S"];
/** A parte em atraso, às riscas (como o Gantt marca o que passou do prazo). */
const RISCAS = "repeating-linear-gradient(135deg, hsl(var(--destructive) / 0.42) 0 5px, hsl(var(--destructive) / 0.14) 5px 10px)";
const tinta = (cor: string, pc: number) => `color-mix(in srgb, ${cor} ${pc}%, transparent)`;

interface Bloco { t: Tarefa; ti: number; v: EstadoVivo; fim: number; atraso: number; faixa: number; feito: number }
interface Grupo { n: number; faixas: number; B: Bloco[] }

/** As tarefas de cada fase em faixas: uma tarefa vai para a primeira faixa livre no dia em que começa (a parte em atraso conta). */
function grupos(p: Plano): Grupo[] {
  return FASES_OBRA.map((f) => {
    const L = p.tasks.map((t, ti) => ({ t, ti })).filter(({ t }) => (t.fase ?? 1) === f.n).sort((a, b) => a.t.dia - b.t.dia || a.ti - b.ti);
    const fins: number[] = [];
    const B = L.map(({ t, ti }) => {
      const v = estadoVivo(t, p), atraso = diasDeAtraso(t, p), dur = Math.max(1, t.dur);
      const fim = t.dia + dur + atraso;
      let faixa = fins.findIndex((x) => x <= t.dia);
      if (faixa < 0) { faixa = fins.length; fins.push(fim); } else fins[faixa] = fim;
      return { t, ti, v, fim, atraso, faixa, feito: feitoDe(t, p) };
    });
    return { n: f.n, faixas: Math.max(1, fins.length), B };
  }).filter((g) => g.B.length);
}

export function LinhaDoTempo({ p, dias, abrir, fase, setFase, intervalo }: {
  p: Plano; dias: Date[]; abrir: (ti: number) => void; fase: number | null; setFase: (f: number | null) => void; intervalo: (a: number, b: number) => string;
}) {
  const reduzir = useReduzir();
  const G = grupos(p); // o plano muda no lugar (o motor): calcula-se a cada desenho, é barato
  const vivo = p.estado === "em curso";
  const nDias = Math.max(1, ...G.flatMap((g) => g.B.map((b) => b.fim)), vivo ? p.dia + 2 : 1);

  // a largura de cada dia: as obras curtas enchem a largura; as longas rolam (no telemóvel, 44 px: o toque mínimo)
  const rolo = useRef<HTMLDivElement>(null), cartao = useRef<HTMLElement>(null);
  const [larg, setLarg] = useState(0);
  const [estreito, setEstreito] = useState(() => typeof window !== "undefined" && window.innerWidth < 640);
  useLayoutEffect(() => {
    const el = rolo.current;
    if (!el) return;
    const medir = () => { setLarg(el.clientWidth); setEstreito(window.innerWidth < 640); };
    medir();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(medir) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, []);
  const col = Math.max(estreito ? 44 : 40, larg ? Math.floor(larg / nDias) : 0);
  const passo = estreito ? 44 : 36, barra = passo - 8;
  const xHoje = p.dia * col + col / 2;

  // ao abrir, o hoje fica à vista (sem animar); «Hoje» volta lá com suavidade
  const irHoje = (suave: boolean) => {
    const el = rolo.current;
    if (!el || !vivo) return;
    const left = Math.max(0, xHoje - el.clientWidth * 0.4);
    if (typeof el.scrollTo === "function") el.scrollTo({ left, behavior: suave && !reduzir ? "smooth" : "auto" });
    else el.scrollLeft = left;
  };
  const posto = useRef(false);
  useLayoutEffect(() => { if (larg && !posto.current) { posto.current = true; irHoje(false); } }); // eslint-disable-line react-hooks/exhaustive-deps

  // a entrada (da esquerda para a direita) só na primeira vez; depois, as mudanças (filtro, estado) são só a transição
  const [entrou, setEntrou] = useState(reduzir);
  useEffect(() => { if (entrou) return; const id = window.setTimeout(() => setEntrou(true), 1600); return () => window.clearTimeout(id); }, [entrou]);
  const atraso0 = (dia: number, faixa: number) => (entrou || reduzir ? 0 : Math.min(0.9, dia * 0.04 + faixa * 0.02));

  // arrastar com o rato (no toque, o dedo já rola); depois de arrastar, o clique não abre a tarefa
  const arr = useRef<{ x: number; sl: number; moveu: boolean; id: number } | null>(null);
  const engolir = useRef(false), toque = useRef(false);
  const [aArrastar, setAArrastar] = useState(false);

  // a ficha da tarefa ao passar o rato, ao focar ou ao tocar
  const [ver, setVer] = useState<{ ti: number; x: number; y: number; toque: boolean } | null>(null);
  const mostrar = (ti: number, el: HTMLElement, porToque: boolean) => {
    const c = cartao.current?.getBoundingClientRect(), r = el.getBoundingClientRect();
    if (!c) return;
    const W = Math.min(272, c.width - 16);
    setVer({ ti, x: Math.max(8, Math.min(c.width - W - 8, r.left - c.left + r.width / 2 - W / 2)), y: r.bottom - c.top + 6, toque: porToque });
  };
  useEffect(() => {
    if (!ver?.toque) return;
    const fora = (e: PointerEvent) => { const a = e.target as Element | null; if (!a?.closest?.("[data-ficha-linha], [data-bloco-linha]")) setVer(null); };
    document.addEventListener("pointerdown", fora);
    return () => document.removeEventListener("pointerdown", fora);
  }, [ver?.toque]);

  const feitas = p.tasks.filter((t) => { const v = estadoVivo(t, p); return v === "validada" || v === "feita"; }).length;
  const atrasadas = p.tasks.filter((t) => estadoVivo(t, p) === "atrasada").length;
  const largura = nDias * col;
  const meses = dias.slice(0, nDias);
  const bv = ver ? G.flatMap((g) => g.B).find((b) => b.ti === ver.ti) : null;

  return (
    <section ref={cartao} aria-label="Linha do tempo da obra" className="cartao relative space-y-3 rounded-2xl p-3 sm:p-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold">Linha do tempo</h3>
          <p className="text-xs tabular-nums text-muted-foreground">
            {vivo ? `Dia ${Math.min(p.dia + 1, nDias)} de ${Math.max(...p.tasks.map((t) => t.dia + Math.max(1, t.dur)), 1)} · ` : ""}
            {feitas} de {p.tasks.length} feitas{atrasadas ? ` · ${atrasadas} ${atrasadas === 1 ? "atrasada" : "atrasadas"}` : ""}
          </p>
        </div>
        {vivo && (
          <Button type="button" size="sm" variant="outline" className="ml-auto min-h-11 rounded-full sm:min-h-9" onClick={() => irHoje(true)}>
            <Crosshair className="mr-1.5 h-4 w-4" aria-hidden="true" />Hoje
          </Button>
        )}
      </div>

      {/* as fases: tocar filtra a lista por baixo (e esbate as outras na linha) */}
      <div role="group" aria-label="Filtrar pela fase" className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-0.5 [scrollbar-width:none]">
        <button type="button" aria-pressed={fase == null} onClick={() => setFase(null)}
          className={cn("inline-flex min-h-11 shrink-0 items-center rounded-full px-3 text-sm transition-colors sm:min-h-9", fase == null ? "bg-primary text-primary-foreground" : "bg-botao-suave hover:bg-botao-suave-hover")}>
          Todas
        </button>
        {G.map((g) => {
          const f = FASES_OBRA[g.n - 1], on = fase === g.n;
          return (
            <button key={g.n} type="button" aria-pressed={on} onClick={() => setFase(on ? null : g.n)}
              className={cn("inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-3 text-sm transition-colors sm:min-h-9", on ? "text-white" : "bg-botao-suave hover:bg-botao-suave-hover")}
              style={on ? { background: COR_FASE[g.n] } : undefined}>
              <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full" style={{ background: on ? "#fff" : COR_FASE[g.n] }} />
              <span className="whitespace-nowrap">Fase {g.n}<span className="hidden sm:inline"> · {f.curto}</span></span>
              <span className={cn("tabular-nums text-xs", on ? "text-white/80" : "text-muted-foreground")}>{g.B.length}</span>
            </button>
          );
        })}
      </div>

      <div className="flex min-w-0">
        {/* as fases à esquerda, sempre à vista */}
        <div className="shrink-0 pr-2" aria-hidden="true">
          <div className="h-10" />
          {G.map((g) => {
            const Ic = ICONE_DA_FASE[g.n], esb = fase != null && fase !== g.n;
            return (
              <div key={g.n} className={cn("mb-1.5 flex items-start transition-opacity duration-300 motion-reduce:transition-none", esb && "opacity-35")} style={{ height: g.faixas * passo + 8 }}>
                <span className="mt-1 flex items-center gap-2">
                  <span className="grid h-7 w-7 place-items-center rounded-full text-white" style={{ background: COR_FASE[g.n] }}>{Ic && <Ic className="h-3.5 w-3.5" />}</span>
                  <span className="hidden w-24 text-xs font-medium leading-tight lg:block">{FASES_OBRA[g.n - 1].curto}</span>
                </span>
              </div>
            );
          })}
        </div>

        <div ref={rolo} role="region" aria-label="Dias da obra (arrasta ou rola para o lado)" tabIndex={0}
          className={cn("relative min-w-0 flex-1 overflow-x-auto overscroll-x-contain rounded-xl pb-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [scrollbar-width:thin]", aArrastar ? "cursor-grabbing select-none" : "md:cursor-grab")}
          onScroll={() => { if (ver && !ver.toque) setVer(null); }}
          onPointerDown={(e) => {
            toque.current = e.pointerType !== "mouse";
            if (e.pointerType !== "mouse" || e.button !== 0) return;
            arr.current = { x: e.clientX, sl: e.currentTarget.scrollLeft, moveu: false, id: e.pointerId };
          }}
          onPointerMove={(e) => {
            const a = arr.current;
            if (!a) return;
            const dx = e.clientX - a.x;
            if (!a.moveu && Math.abs(dx) > 4) { a.moveu = true; setAArrastar(true); setVer(null); try { e.currentTarget.setPointerCapture(a.id); } catch { /* sem captura: arrasta à mesma */ } }
            if (a.moveu) e.currentTarget.scrollLeft = a.sl - dx;
          }}
          onPointerUp={() => { if (arr.current?.moveu) engolir.current = true; arr.current = null; setAArrastar(false); }}
          onPointerCancel={() => { arr.current = null; setAArrastar(false); }}
          onClickCapture={(e) => { if (engolir.current) { engolir.current = false; e.stopPropagation(); e.preventDefault(); } }}>
          <div className="relative" style={{ width: largura }}>
            {/* os dias */}
            <div className="flex h-10" aria-hidden="true">
              {Array.from({ length: nDias }, (_, k) => {
                const dt = meses[k], novoMes = dt && (k === 0 || !meses[k - 1] || meses[k - 1].getMonth() !== dt.getMonth());
                const hoje = vivo && k === p.dia;
                return (
                  <div key={k} className="relative flex shrink-0 flex-col items-center justify-end pb-1 text-[11px] leading-tight" style={{ width: col }}>
                    {novoMes && <span className="absolute left-0.5 top-0 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">{MES[dt.getMonth()]}</span>}
                    <span className={cn("text-muted-foreground/70", hoje && "font-semibold text-primary")}>{dt ? SEMANA[dt.getDay()] : ""}</span>
                    <span className={cn("grid h-5 min-w-5 place-items-center rounded-full px-1 tabular-nums", hoje ? "bg-primary font-semibold text-primary-foreground" : "text-foreground/80")}>{dt ? dt.getDate() : k + 1}</span>
                  </div>
                );
              })}
            </div>

            {/* as faixas de cada fase */}
            {G.map((g) => {
              const cor = COR_FASE[g.n], esb = fase != null && fase !== g.n;
              return (
                <div key={g.n} className={cn("relative mb-1.5 rounded-lg transition-opacity duration-300 motion-reduce:transition-none", esb && "opacity-35")}
                  style={{ height: g.faixas * passo + 8, background: tinta(cor, 4) }}>
                  {g.B.map((b) => {
                    const { t, ti, v } = b, dur = Math.max(1, t.dur);
                    const esq = t.dia * col + (estreito ? 0 : 2), w = dur * col - (estreito ? 0 : 4), top = 4 + b.faixa * passo + (passo - barra) / 2;
                    const acabada = v === "validada" || v === "feita";
                    const fundo: CSSProperties = acabada ? { background: v === "feita" ? tinta(cor, 75) : cor, color: "#fff" }
                      : v === "corrigir" ? { background: "hsl(38 92% 50% / 0.22)" }
                      : v === "pausada" || v === "parada" ? { background: "hsl(215 16% 47% / 0.18)" }
                      : { background: tinta(cor, 13) };
                    const Ic = v === "validada" ? Check : v === "feita" ? Clock : v === "atrasada" ? AlertTriangle : v === "corrigir" ? RotateCcw : v === "pausada" || v === "parada" ? Pause : null;
                    const d0 = atraso0(t.dia, b.faixa);
                    const nome = nomeDaTarefa(t);
                    return (
                      <div key={ti}>
                        {b.atraso > 0 && (
                          <motion.span aria-hidden="true" className="absolute rounded-r-md"
                            style={{ left: (t.dia + dur) * col - 4, width: b.atraso * col + 2, top: top + 3, height: barra - 6, background: RISCAS, transformOrigin: "left" }}
                            initial={reduzir ? false : { scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ delay: reduzir ? 0 : d0 + 0.35, duration: reduzir ? 0 : 0.5, ease: SAIDA }} />
                        )}
                        <motion.button type="button" data-bloco-linha=""
                          aria-label={`${nome} · ${ROTULO_VIVO[v]}${b.atraso ? ` · ${b.atraso} ${b.atraso === 1 ? "dia" : "dias"} de atraso` : ""} · ${nomeTec(t.tec)} · ${intervalo(t.dia, t.dia + dur - 1)} · ${horas(t.h)} h`}
                          className={cn("group absolute flex items-center gap-1 overflow-hidden rounded-md px-1.5 text-left text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1",
                            "transition-[background-color,box-shadow] duration-300 hover:shadow-md motion-reduce:transition-none",
                            ver?.ti === ti && "shadow-md ring-2 ring-primary/60", v === "atrasada" && "text-destructive")}
                          style={{ left: esq, width: w, top: estreito ? 4 + b.faixa * passo : top, height: estreito ? passo : barra, ...(estreito ? { ...fundo, background: "transparent" } : fundo) }}
                          initial={reduzir ? false : { opacity: 0, x: -14 }} animate={{ opacity: 1, x: 0 }}
                          transition={{ delay: d0, duration: reduzir ? 0 : 0.38, ease: SAIDA }}
                          onPointerEnter={(e) => { if (e.pointerType === "mouse" && !arr.current?.moveu) mostrar(ti, e.currentTarget, false); }}
                          onPointerLeave={(e) => { if (e.pointerType === "mouse") setVer((x) => (x && !x.toque ? null : x)); }}
                          onFocus={(e) => { if (!toque.current) mostrar(ti, e.currentTarget, false); }}
                          onBlur={() => setVer((x) => (x && !x.toque ? null : x))}
                          onClick={(e) => {
                            // no toque, o primeiro toque mostra a ficha; o segundo (ou «Abrir a tarefa») abre o painel
                            if (toque.current && ver?.ti !== ti) { mostrar(ti, e.currentTarget, true); return; }
                            setVer(null); abrir(ti);
                          }}>
                          {/* no telemóvel, o botão tem 44 px de altura e a barra fica dentro dele */}
                          {estreito && <span aria-hidden="true" className="absolute inset-x-0.5 rounded-md transition-[background-color] duration-300 motion-reduce:transition-none" style={{ top: (passo - barra) / 2, height: barra, ...fundo }} />}
                          {!acabada && b.feito > 0 && (
                            <motion.span aria-hidden="true" className={cn("absolute rounded-l-md", estreito ? "left-0.5" : "left-0")}
                              style={{ top: estreito ? (passo - barra) / 2 : 0, height: barra, background: tinta(cor, 38), boxShadow: `inset 0 -3px 0 ${cor}` }}
                              initial={reduzir ? false : { width: 0 }} animate={{ width: `${Math.round(b.feito * 100)}%` }}
                              transition={{ delay: reduzir ? 0 : d0 + 0.3, duration: reduzir ? 0 : 0.7, ease: SAIDA }} />
                          )}
                          {Ic && <Ic className="relative h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                          {w >= 64 && <span className="relative truncate">{nome}</span>}
                        </motion.button>
                      </div>
                    );
                  })}
                </div>
              );
            })}

            {/* hoje: a linha com o pulso suave */}
            {vivo && p.dia < nDias && (
              <div aria-hidden="true" className="pointer-events-none absolute bottom-0 top-8 z-10" style={{ left: xHoje - 1 }}>
                <motion.span className="absolute inset-y-0 left-0 w-0.5 rounded-full bg-primary"
                  animate={reduzir ? undefined : { opacity: [0.55, 1, 0.55] }} transition={{ duration: 2.4, repeat: Infinity, ease: "easeInOut" }} />
                <span className="absolute -left-[3px] -top-0.5 h-2 w-2 rounded-full bg-primary" />
                {!reduzir && (
                  <motion.span className="absolute -left-[3px] -top-0.5 h-2 w-2 rounded-full bg-primary"
                    animate={{ scale: [1, 2.6], opacity: [0.5, 0] }} transition={{ duration: 1.8, repeat: Infinity, ease: "easeOut" }} />
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* a legenda, curta */}
      <ul aria-label="Legenda" className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <li className="flex items-center gap-1.5"><span aria-hidden="true" className="h-2.5 w-4 rounded-sm" style={{ background: COR_FASE[2] }} />Feita</li>
        <li className="flex items-center gap-1.5"><span aria-hidden="true" className="h-2.5 w-4 rounded-sm" style={{ background: `linear-gradient(90deg, ${tinta(COR_FASE[2], 45)} 55%, ${tinta(COR_FASE[2], 13)} 55%)` }} />Em curso</li>
        <li className="flex items-center gap-1.5"><span aria-hidden="true" className="h-2.5 w-4 rounded-sm" style={{ background: RISCAS }} />Atraso até hoje</li>
        <li className="flex items-center gap-1.5"><span aria-hidden="true" className="h-2.5 w-4 rounded-sm" style={{ background: tinta(COR_FASE[2], 13) }} />Por fazer</li>
        {vivo && <li className="flex items-center gap-1.5"><span aria-hidden="true" className="h-3 w-0.5 rounded-full bg-primary" />Hoje</li>}
      </ul>

      {/* a ficha da tarefa */}
      <AnimatePresence>
        {ver && bv && (
          <motion.div key="ficha" data-ficha-linha="" role="tooltip"
            className="absolute z-30 rounded-xl bg-popover p-3 text-popover-foreground shadow-lg"
            style={{ left: ver.x, top: ver.y, width: Math.min(272, (cartao.current?.clientWidth ?? 288) - 16), pointerEvents: ver.toque ? "auto" : "none" }}
            initial={reduzir ? false : { opacity: 0, y: -4, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={reduzir ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: reduzir ? 0 : 0.16, ease: SAIDA }}>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em]" style={{ color: COR_FASE[bv.t.fase ?? 1] }}>Fase {bv.t.fase ?? 1}</p>
            <p className="text-sm font-semibold leading-snug">{nomeDaTarefa(bv.t)}</p>
            <p className={cn("mt-0.5 text-xs font-medium", bv.v === "atrasada" ? "text-destructive" : "text-muted-foreground")}>
              {ROTULO_VIVO[bv.v]}{bv.atraso ? ` · +${bv.atraso} ${bv.atraso === 1 ? "dia" : "dias"}` : ""}
            </p>
            <div className="mt-2 space-y-1 text-sm">
              <p className="flex items-center gap-1.5"><AvatarTec id={bv.t.tec} tam="h-5 w-5 text-[9px]" /><span className="truncate">{nomeTec(bv.t.tec)}</span></p>
              <p className="tabular-nums text-muted-foreground">{intervalo(bv.t.dia, bv.t.dia + Math.max(1, bv.t.dur) - 1)}</p>
              <p className="tabular-nums text-muted-foreground">
                {(bv.t.exec?.horas ?? 0) > 0 ? `${horas(bv.t.exec!.horas!)} de ${horas(bv.t.h)} h` : `${horas(bv.t.h)} h previstas`}
                {bv.feito > 0 && bv.feito < 1 ? ` · ${Math.round(bv.feito * 100)}%` : ""}
              </p>
            </div>
            {ver.toque
              ? <Button type="button" size="sm" className="mt-2 min-h-11 w-full rounded-full" onClick={() => { const ti = ver.ti; setVer(null); abrir(ti); }}>Abrir a tarefa</Button>
              : <p className="mt-2 text-xs text-muted-foreground">Clica para abrir a tarefa.</p>}
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
