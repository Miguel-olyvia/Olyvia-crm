// Os agentes a trabalhar, no topo do Overview: seis bonecos à volta da Olyvia, cada um a percorrer a sua parte, e o que já encontraram.
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Building2, CalendarDays, CheckCircle2, CircleAlert, FileText, HandCoins, Maximize2, Minimize2, Pause, Play, Search, Sparkles, TriangleAlert, Wrench, type LucideIcon } from "lucide-react";
import { useAgentes } from "@/hooks/bms/useAgentesBms";
import { cn } from "@/lib/utils";
import { Contar } from "../gestao/pecasGestao";
import { CARTAO, TOM, ordem } from "../pecas";
import { Predio } from "../Predio";
import { conta, momento, resumoDosAchados, type Achado, type Agente, type IdAgente } from "./regrasAgentes";

const PASSO_MS = 1100;
const ASPETO: Record<IdAgente, { Icone: LucideIcon; semente: string; cor: string }> = {
  contratos: { Icone: FileText, semente: "agente-1", cor: "#8FA6FF" }, cobrancas: { Icone: HandCoins, semente: "agente-22", cor: "#7FE3B5" }, vendas: { Icone: Search, semente: "agente-3", cor: "#FFC48A" },
  agenda: { Icone: CalendarDays, semente: "agente-40", cor: "#FFDF80" }, equipamentos: { Icone: Wrench, semente: "agente-5", cor: "#FF9FB8" }, clientes: { Icone: Building2, semente: "agente-66", cor: "#C9B0FF" },
};
const SINAL: Record<Achado["tom"], { Icone: LucideIcon; tom: keyof typeof TOM; dizer: string }> = { alerta: { Icone: TriangleAlert, tom: "alerta", dizer: "Urgente" }, aviso: { Icone: CircleAlert, tom: "aviso", dizer: "A ver" }, ok: { Icone: CheckCircle2, tom: "ok", dizer: "Bem" } };
const calmo = (): boolean => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

/** Um relógio que para com a pausa e com o separador escondido. */
function useRelogio(ligado: boolean): number {
  const [passo, setPasso] = useState(0);
  useEffect(() => {
    if (!ligado) return;
    const id = window.setInterval(() => { if (!document.hidden) setPasso((p) => p + 1); }, PASSO_MS);
    return () => window.clearInterval(id);
  }, [ligado]);
  return passo;
}

export function AgentesEmAcao() {
  const lista = useAgentes(), palco = useRef<HTMLElement>(null), [quieto] = useState(calmo), [parado, setParado] = useState(false), [cheio, setCheio] = useState(false);
  const anda = !quieto && !parado, passo = useRelogio(anda), prontos = lista.filter((a) => a.total !== null && !a.falhou), registos = prontos.reduce((s, a) => s + a.total!, 0), achados = resumoDosAchados(lista);
  useEffect(() => { const f = () => setCheio(document.fullscreenElement === palco.current && !!palco.current); document.addEventListener("fullscreenchange", f); return () => document.removeEventListener("fullscreenchange", f); }, []);
  const ecra = () => { if (document.fullscreenElement) void document.exitFullscreen(); else void palco.current?.requestFullscreen?.().catch(() => undefined); };
  const cartao = (a: Agente, i: number) => <Cartao key={a.id} a={a} i={i} passo={passo} quieto={quieto} />;
  return (
    <section ref={palco} aria-labelledby="agentes-titulo" className={cn("space-y-4", cheio && "flex flex-col justify-center overflow-y-auto bg-background p-6 lg:p-12")}>
      <div className="bms-palco bms-entra relative isolate overflow-hidden rounded-[2rem] p-4 text-white shadow-cartao sm:p-7" data-anda={anda || undefined}>
        <span aria-hidden="true" className="bms-nuvem pointer-events-none absolute -inset-1/4 -z-10 blur-3xl" style={{ background: "radial-gradient(30% 34% at 28% 30%, rgb(67 97 255 / .55), transparent 70%), radial-gradient(28% 30% at 76% 66%, rgb(150 110 255 / .42), transparent 70%), radial-gradient(22% 24% at 60% 14%, rgb(77 181 136 / .3), transparent 70%)" }} />
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="agentes-titulo" className="text-2xl font-bold leading-tight sm:text-3xl">Os agentes estão a trabalhar</h2>
            <p className="mt-1 text-[15px] text-white/80">{prontos.length ? <><b className="tabular-nums text-white"><Contar valor={registos} escreve={(n) => Math.round(n).toLocaleString("pt-PT")} /></b> registos da casa, vistos de ponta a ponta</> : "A abrir os ficheiros da casa…"}</p>
          </div>
          <div className="flex gap-2">
            {quieto ? null : <Redondo rotulo={parado ? "Continuar" : "Pausar"} onClick={() => setParado((v) => !v)} Icone={parado ? Play : Pause} />}
            {typeof document !== "undefined" && document.fullscreenEnabled ? <Redondo rotulo={cheio ? "Sair do ecrã inteiro" : "Ecrã inteiro"} onClick={ecra} Icone={cheio ? Minimize2 : Maximize2} /> : null}
          </div>
        </div>
        <div className="relative mt-5 grid gap-3 sm:grid-cols-2 xl:mt-6 xl:grid-cols-[minmax(0,1fr)_15rem_minmax(0,1fr)] xl:gap-x-16">
          <Fios />
          <ul className="contents xl:grid xl:gap-3">{lista.slice(0, 3).map((a, i) => cartao(a, i))}</ul>
          <div className="order-first grid place-items-center py-2 sm:col-span-2 xl:order-none xl:col-span-1"><Centro a={prontos.length} total={lista.length} /></div>
          <ul className="contents xl:grid xl:gap-3">{lista.slice(3).map((a, i) => cartao(a, i + 3))}</ul>
        </div>
      </div>
      {achados.length ? (
        <div className="space-y-3">
          <h3 className="px-1 text-xl font-semibold">O que já encontraram</h3>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{achados.map(({ agente, achado }, i) => { const s = SINAL[achado.tom]; return (
            <li key={agente.id + achado.texto} style={ordem(i)} className="bms-entra">
              <Link to={achado.para} className={cn(CARTAO, "bms-mola bms-levanta flex h-full min-h-20 items-center gap-3 p-4")}>
                <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-full", TOM[s.tom])}><s.Icone className="h-5 w-5" aria-hidden="true" /><span className="sr-only">{s.dizer}</span></span>
                <span className="min-w-0 flex-1"><span className="block text-sm text-muted-foreground">{agente.nome}</span><span className="block break-words font-bold leading-snug">{achado.texto}</span></span>
                <ArrowRight className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
              </Link>
            </li>); })}</ul>
        </div>
      ) : null}
    </section>
  );
}

function Redondo({ rotulo, onClick, Icone }: { rotulo: string; onClick: () => void; Icone: LucideIcon }) {
  return <button type="button" onClick={onClick} aria-label={rotulo} title={rotulo} className="bms-mola grid h-11 w-11 place-items-center rounded-full bg-white/15 hover:bg-white/25 focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-white"><Icone className="h-5 w-5" aria-hidden="true" /></button>;
}

/** Os fios entre cada agente e o centro, com o que passa por eles. Só no computador, onde há lugar dos dois lados. */
function Fios() {
  return (
    <svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 -z-10 hidden h-full w-full xl:block">
      {(["contratos", "cobrancas", "vendas", "agenda", "equipamentos", "clientes"] as const).map((id, i) => {
        const esq = i < 3, x = esq ? 30 : 70, y = [16.6, 50, 83.4][i % 3]!, d = `M${x} ${y}C${esq ? 42 : 58} ${y} ${esq ? 38 : 62} 50 50 50`;
        return <g key={id} fill="none" strokeLinecap="round"><path d={d} stroke="white" strokeOpacity=".16" strokeWidth="2" vectorEffect="non-scaling-stroke" /><path d={d} stroke={ASPETO[id].cor} strokeWidth="6" strokeDasharray="0 34" vectorEffect="non-scaling-stroke" className="bms-fio" style={ordem(i)} /></g>;
      })}
    </svg>
  );
}

function Centro({ a, total }: { a: number; total: number }) {
  return (
    <div className="relative grid aspect-square w-40 place-items-center sm:w-48 xl:w-60" style={{ "--bate": "2.6s" } as CSSProperties}>
      <span aria-hidden="true" className="bms-anel absolute inset-[18%] rounded-full bg-white/25" /><span aria-hidden="true" className="bms-anel absolute inset-[18%] rounded-full bg-white/25" style={{ animationDelay: "1.3s" }} />
      <span aria-hidden="true" className="absolute inset-[14%] rounded-full bg-[#F8F3EB] shadow-[0_18px_50px_rgb(0_0_0/.35)]" />
      <span aria-hidden="true" className="bms-orbita absolute inset-0">{[0, 120, 240].map((g) => <span key={g} className="absolute inset-0" style={{ transform: `rotate(${g}deg)` }}><span className="absolute left-1/2 top-0 h-3 w-3 -translate-x-1/2 rounded-full bg-[#FFDF80] shadow-[0_0_16px_#FFDF80]" /></span>)}</span>
      <span aria-hidden="true" className="bms-bate relative"><Predio semente="bmg-3" humor="feliz" className="h-20 sm:h-24 xl:h-28" /></span>
      <p className="absolute -bottom-1 left-1/2 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full bg-white px-4 py-1.5 text-sm font-bold text-[#1F2340] shadow-lg"><Sparkles className="h-4 w-4 text-[#4361FF]" aria-hidden="true" />{a < total ? `${a} de ${total} prontos` : `${total} agentes`}</p>
    </div>
  );
}

function Cartao({ a, i, passo, quieto }: { a: Agente; i: number; passo: number; quieto: boolean }) {
  const m = momento(a, passo, i, quieto), { Icone, semente, cor } = ASPETO[a.id], ve = m.fase === "a_ver" || m.fase === "a_ler", mau = m.achado?.tom === "alerta" || m.fase === "falhou";
  return (
    <li style={ordem(i)} className="bms-entra flex min-w-0 items-center gap-3 rounded-[1.75rem] bg-[#262E5C] p-3 pr-4 shadow-[0_10px_30px_rgb(0_0_0/.28)] sm:p-4">
      <span className="relative shrink-0" aria-hidden="true">
        <span className={cn("block", ve && "bms-trabalha")} style={ordem(i)}><Predio semente={semente} humor={mau ? "assim" : m.fase === "vazio" ? "dorme" : "feliz"} className="h-14 sm:h-16" /></span>
        <span className="absolute -bottom-1 -right-1 grid h-7 w-7 place-items-center rounded-full text-[#1F2340] shadow" style={{ background: cor }}><Icone className="h-4 w-4" /></span>
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex items-baseline justify-between gap-2"><b className="truncate text-[17px]">{a.nome}</b><span className="shrink-0 text-sm tabular-nums text-white/75">{a.total ? `${m.vistos.toLocaleString("pt-PT")} de ${a.total.toLocaleString("pt-PT")}` : ""}</span></p>
        {/* o que muda sozinho não se lê em voz alta: quem ouve tem a frase fixa e a lista do que encontraram */}
        <p className="sr-only">{a.faz}. {a.total === null ? "" : conta(a.total, a.unidade)}.</p>
        <p aria-hidden="true" key={m.linha} className={cn("bms-linha line-clamp-2 min-h-10 text-sm leading-5 [overflow-wrap:anywhere]", m.fase === "encontrou" ? "font-bold text-white" : "text-white/80")}>{m.fase === "encontrou" && m.achado ? <span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full" style={{ background: { alerta: "#FF8FA8", aviso: "#FFD766", ok: "#7FE3B5" }[m.achado.tom] }} /> : null}{m.linha}</p>
        <span aria-hidden="true" className="mt-1.5 block h-2 overflow-hidden rounded-full bg-white/15"><span className="block h-full origin-left rounded-full transition-transform duration-1000 ease-linear" style={{ background: cor, transform: `scaleX(${m.parte})` }} /></span>
      </div>
    </li>
  );
}
