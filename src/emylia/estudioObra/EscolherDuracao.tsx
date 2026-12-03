// 2/12 (Rúben: «ser mais fácil escolher minutos e horas, e ser mais bonito»; «ao determinar a hora e minutos com barra drag and drop
// interativa»): a duração de uma microtarefa escolhe-se numa barra que se arrasta (mais fina nos minutos, em saltos maiores nas horas),
// com atalhos e ± 5 min; mostra-se em minutos e horas («15 min», «1 h 30»), nunca «0,25 h». A espera escolhe-se da mesma maneira, em dias.
import { useRef, useState, type KeyboardEvent, type PointerEvent as RPE, type ReactNode } from "react";
import { Clock, Hourglass, Minus, Plus, RotateCcw } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

/** «15 min», «1 h», «1 h 30», «8 h». */
export function textoDuracao(h: number | null | undefined): string {
  if (h == null) return "";
  const min = Math.round(h * 60);
  if (min < 60) return `${min} min`;
  const hh = Math.floor(min / 60), mm = min % 60;
  return mm ? `${hh} h ${String(mm).padStart(2, "0")}` : `${hh} h`;
}

// a barra: metade para as duas primeiras horas (de 5 em 5 min), depois até 6 h (de 15 em 15), depois até 16 h (de 30 em 30)
type Troco = { ate: number; de: number; a: number; passo: number };
const TROCOS: Troco[] = [{ ate: 0.5, de: 0, a: 120, passo: 5 }, { ate: 0.8, de: 120, a: 360, passo: 15 }, { ate: 1, de: 360, a: 960, passo: 30 }];
/** 3/12: para criar uma tarefa (pode ter vários dias): até 40 h, de hora a hora depois das 16 h */
const TROCOS_LONGOS: Troco[] = [{ ate: 0.3, de: 0, a: 120, passo: 15 }, { ate: 0.55, de: 120, a: 480, passo: 30 }, { ate: 0.75, de: 480, a: 960, passo: 30 }, { ate: 1, de: 960, a: 2400, passo: 60 }];
export function minutosDaPosicao(x: number, T: readonly Troco[] = TROCOS): number {
  const p = Math.max(0, Math.min(1, x));
  let ini = 0;
  for (const t of T) {
    if (p <= t.ate + 1e-9) {
      const v = t.de + ((p - ini) / (t.ate - ini)) * (t.a - t.de);
      return Math.round(v / t.passo) * t.passo;
    }
    ini = t.ate;
  }
  return T[T.length - 1].a;
}
export function posicaoDosMinutos(min: number, T: readonly Troco[] = TROCOS): number {
  let ini = 0;
  for (const t of T) {
    if (min <= t.a) return ini + ((Math.max(min, t.de) - t.de) / (t.a - t.de)) * (t.ate - ini);
    ini = t.ate;
  }
  return 1;
}
const MARCAS = [{ min: 0, t: "0" }, { min: 30, t: "30 min" }, { min: 60, t: "1 h" }, { min: 120, t: "2 h" }, { min: 240, t: "4 h" }, { min: 480, t: "8 h" }, { min: 960, t: "16 h" }];
const ATALHOS = [15, 30, 45, 60, 90, 120, 240, 480];

/** Uma barra para arrastar (rato, dedo ou setas do teclado). */
function Barra({ pos, mudar, rotulo, valorTxt, marcas, setas }: {
  pos: number; mudar: (p: number) => void; rotulo: string; valorTxt: string; marcas: { p: number; t: string }[];
  setas: (dir: 1 | -1, grande: boolean) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [arrasta, setArrasta] = useState(false);
  const ir = (e: RPE) => { const r = ref.current?.getBoundingClientRect(); if (r) mudar((e.clientX - r.left) / r.width); };
  const tecla = (e: KeyboardEvent) => {
    const k = e.key;
    if (k === "ArrowRight" || k === "ArrowUp") { e.preventDefault(); setas(1, e.shiftKey); }
    else if (k === "ArrowLeft" || k === "ArrowDown") { e.preventDefault(); setas(-1, e.shiftKey); }
    else if (k === "Home") { e.preventDefault(); mudar(0); }
    else if (k === "End") { e.preventDefault(); mudar(1); }
  };
  return (
    <div className="px-2 pb-5 pt-3">
      <div ref={ref} role="slider" tabIndex={0} aria-label={rotulo} aria-valuetext={valorTxt} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pos * 100)}
        onKeyDown={tecla}
        onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setArrasta(true); ir(e); }}
        onPointerMove={(e) => { if (arrasta) ir(e); }}
        onPointerUp={() => setArrasta(false)} onPointerCancel={() => setArrasta(false)}
        className="group relative h-8 cursor-pointer touch-none rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2">
        <div className="absolute inset-x-0 top-1/2 h-2 -translate-y-1/2 rounded-full bg-muted" />
        <div className="absolute left-0 top-1/2 h-2 -translate-y-1/2 rounded-full bg-gradient-to-r from-primary/60 to-primary" style={{ width: `${pos * 100}%` }} />
        {marcas.map((m) => (
          <span key={m.t} aria-hidden="true" className="pointer-events-none absolute top-1/2 h-3 w-px -translate-y-1/2 bg-foreground/15" style={{ left: `${m.p * 100}%` }} />
        ))}
        <span aria-hidden="true" className={cn("absolute top-1/2 grid h-6 w-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-primary bg-background shadow-md transition-transform",
          arrasta ? "scale-125" : "group-hover:scale-110")} style={{ left: `${pos * 100}%` }}>
          <span className="h-2 w-2 rounded-full bg-primary" />
        </span>
        {marcas.map((m, i) => (
          <span key={`t${m.t}`} aria-hidden="true" className={cn("pointer-events-none absolute top-full mt-0.5 whitespace-nowrap text-[10px] tabular-nums text-muted-foreground",
            i === 0 ? "" : i === marcas.length - 1 ? "-translate-x-full" : "-translate-x-1/2")} style={{ left: `${m.p * 100}%` }}>{m.t}</span>
        ))}
      </div>
    </div>
  );
}

function Passo({ onClick, rotulo, children }: { onClick: () => void; rotulo: string; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-label={rotulo}
      className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-border text-muted-foreground transition-colors hover:border-primary/50 hover:bg-primary/5 hover:text-primary">
      {children}
    </button>
  );
}

/** O botão da duração (as horas de trabalho, só nesta obra) e a escolha numa barra. `compacto`: no Gantt. */
export function BotaoDuracao({ h, hBase, nome, gravar, compacto, extra }: {
  h: number | null | undefined; hBase?: number | null; nome: string; gravar: (h: number) => void; compacto?: boolean; extra?: string;
}) {
  const [aberto, setAberto] = useState(false);
  const [min, setMin] = useState(Math.round((h ?? 0) * 60));
  const abrir = (o: boolean) => { if (o) setMin(Math.round((h ?? 0) * 60)); else if (aberto && Math.round((h ?? 0) * 60) !== min) gravar(min / 60); setAberto(o); };
  const por = (m: number) => setMin(Math.max(0, Math.min(960, Math.round(m))));
  const passoDe = (m: number) => (m < 120 ? 5 : m < 360 ? 15 : 30);
  const mudou = hBase != null;
  return (
    <Popover open={aberto} onOpenChange={abrir}>
      <PopoverTrigger asChild>
        <button type="button" title="Duração: o tempo de trabalho, só nesta obra"
          aria-label={`Duração de «${nome}»: ${h != null ? textoDuracao(h) : "sem duração"}. Mudar só nesta obra`}
          className={compacto
            ? cn("inline-flex shrink-0 items-center gap-0.5 rounded px-0.5 hover:bg-muted hover:text-foreground", mudou && "font-medium text-primary")
            : cn("inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium tabular-nums transition-colors hover:border-primary/50 hover:bg-primary/5",
              mudou ? "border-primary/40 bg-primary/5 text-primary" : "border-border bg-background text-foreground/80")}>
          <Clock className={compacto ? "h-3 w-3" : "h-3.5 w-3.5"} aria-hidden="true" />
          {h != null ? textoDuracao(h) : "duração"}{extra ?? ""}
          {!compacto && mudou && <span className="font-normal text-muted-foreground line-through">{textoDuracao(hBase)}</span>}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(22rem,calc(100vw-2rem))] rounded-2xl p-4" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); abrir(false); } }}
        onEscapeKeyDown={(e) => { e.preventDefault(); setAberto(false); }}>
        <p className="truncate text-xs text-muted-foreground">Duração de «{nome}» nesta obra</p>
        <div className="mt-2 flex items-center justify-between gap-2">
          <Passo onClick={() => por(min - passoDe(min - 1))} rotulo="Menos tempo"><Minus className="h-4 w-4" aria-hidden="true" /></Passo>
          <p className="flex items-baseline gap-1 tabular-nums" aria-live="polite">
            {min >= 60 && <><span className="text-3xl font-semibold">{Math.floor(min / 60)}</span><span className="text-sm text-muted-foreground">h</span></>}
            {(min % 60 !== 0 || min < 60) && <><span className="text-3xl font-semibold">{min >= 60 ? String(min % 60).padStart(2, "0") : min % 60}</span><span className="text-sm text-muted-foreground">min</span></>}
          </p>
          <Passo onClick={() => por(min + passoDe(min))} rotulo="Mais tempo"><Plus className="h-4 w-4" aria-hidden="true" /></Passo>
        </div>
        <Barra pos={posicaoDosMinutos(min)} mudar={(p) => por(minutosDaPosicao(p))} rotulo={`Duração de «${nome}»`} valorTxt={textoDuracao(min / 60)}
          marcas={MARCAS.map((m) => ({ p: posicaoDosMinutos(m.min), t: m.t }))}
          setas={(dir, grande) => por(grande ? min + dir * 60 : min + dir * passoDe(dir > 0 ? min : min - 1))} />
        <div className="flex flex-wrap gap-1.5">
          {ATALHOS.map((a) => (
            <button key={a} type="button" onClick={() => por(a)} aria-pressed={min === a}
              className={cn("h-8 rounded-full border px-2.5 text-xs font-medium tabular-nums transition-colors",
                min === a ? "border-primary bg-primary text-primary-foreground" : "border-border hover:border-primary/50 hover:bg-primary/5")}>
              {textoDuracao(a / 60)}
            </button>
          ))}
        </div>
        <div className="mt-3 flex items-center gap-2">
          {mudou && (
            <button type="button" onClick={() => por(Math.round(hBase! * 60))} className="inline-flex h-9 items-center gap-1 rounded-full px-2 text-xs text-muted-foreground hover:bg-muted hover:text-foreground">
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />Repor {textoDuracao(hBase)}
            </button>
          )}
          <button type="button" onClick={() => abrir(false)} className="ml-auto h-9 rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90">Feito</button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

const ATALHOS_ESPERA = [0, 1, 2, 3, 5, 7];
const diasTxt = (n: number) => (n ? `${n} ${n === 1 ? "dia" : "dias"}` : "sem espera");

/** O botão da espera (secagem, cura) depois da microtarefa, em dias, e a escolha numa barra de 0 a 14 dias. */
export function BotaoEspera({ dias, nome, gravar, compacto }: { dias: number | null | undefined; nome: string; gravar: (dias: number) => void; compacto?: boolean }) {
  const [aberto, setAberto] = useState(false);
  const [n, setN] = useState(dias ?? 0);
  const abrir = (o: boolean) => { if (o) setN(dias ?? 0); else if (aberto && n !== (dias ?? 0)) gravar(n); setAberto(o); };
  const por = (x: number) => setN(Math.max(0, Math.min(14, Math.round(x))));
  const tem = !!dias;
  return (
    <Popover open={aberto} onOpenChange={abrir}>
      <PopoverTrigger asChild>
        <button type="button" title="Espera depois desta microtarefa (secagem, cura), em dias, só nesta obra"
          aria-label={`${tem ? `Espera de ${diasTxt(dias!)}` : "Sem espera"} em «${nome}». Mudar só nesta obra`}
          className={compacto
            ? cn("inline-flex shrink-0 items-center gap-0.5 rounded px-0.5 hover:bg-muted hover:text-foreground", tem && "text-primary")
            : cn("inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium tabular-nums transition-colors hover:border-primary/50 hover:bg-primary/5",
              tem ? "border-primary/40 bg-primary/5 text-primary" : "border-dashed border-border text-muted-foreground")}>
          <Hourglass className={compacto ? "h-3 w-3" : "h-3.5 w-3.5"} aria-hidden="true" />{tem ? `espera ${diasTxt(dias!)}` : "sem espera"}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(20rem,calc(100vw-2rem))] rounded-2xl p-4" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); abrir(false); } }}
        onEscapeKeyDown={(e) => { e.preventDefault(); setAberto(false); }}>
        <p className="truncate text-xs text-muted-foreground">Espera depois de «{nome}» (secagem, cura)</p>
        <div className="mt-2 flex items-center justify-between gap-2">
          <Passo onClick={() => por(n - 1)} rotulo="Menos um dia"><Minus className="h-4 w-4" aria-hidden="true" /></Passo>
          <p className="flex items-baseline gap-1 tabular-nums" aria-live="polite">
            {n ? <><span className="text-3xl font-semibold">{n}</span><span className="text-sm text-muted-foreground">{n === 1 ? "dia" : "dias"}</span></> : <span className="text-lg font-semibold text-muted-foreground">sem espera</span>}
          </p>
          <Passo onClick={() => por(n + 1)} rotulo="Mais um dia"><Plus className="h-4 w-4" aria-hidden="true" /></Passo>
        </div>
        <Barra pos={n / 14} mudar={(p) => por(p * 14)} rotulo={`Dias de espera de «${nome}»`} valorTxt={diasTxt(n)}
          marcas={[0, 2, 7, 14].map((x) => ({ p: x / 14, t: x ? `${x} d` : "0" }))} setas={(dir, grande) => por(n + dir * (grande ? 7 : 1))} />
        <div className="flex flex-wrap gap-1.5">
          {ATALHOS_ESPERA.map((a) => (
            <button key={a} type="button" onClick={() => por(a)} aria-pressed={n === a}
              className={cn("h-8 rounded-full border px-2.5 text-xs font-medium tabular-nums transition-colors",
                n === a ? "border-primary bg-primary text-primary-foreground" : "border-border hover:border-primary/50 hover:bg-primary/5")}>
              {a ? diasTxt(a) : "sem espera"}
            </button>
          ))}
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">As microtarefas seguintes só começam depois da espera.</p>
        <div className="mt-3 flex"><button type="button" onClick={() => abrir(false)} className="ml-auto h-9 rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90">Feito</button></div>
      </PopoverContent>
    </Popover>
  );
}

const MARCAS_LONGAS = [{ min: 0, t: "0" }, { min: 60, t: "1 h" }, { min: 240, t: "4 h" }, { min: 480, t: "8 h" }, { min: 960, t: "16 h" }, { min: 2400, t: "40 h" }];
const ATALHOS_LONGOS = [30, 60, 120, 240, 480, 960, 1440, 2400];

/** 3/12 (Rúben: «criação de tarefas: estes campos devem ser tal como a outra, com selecionar os minutos e horas com barra»): as horas de uma
 *  tarefa nova no próprio formulário, com a mesma barra e os atalhos (até 40 h; uma tarefa pode ter vários dias). */
export function HorasComBarra({ h, mudar, nome, min: minH = 0.25 }: { h: number; mudar: (h: number) => void; nome: string; min?: number }) {
  const minutos = Math.round(h * 60), piso = Math.round(minH * 60);
  const por = (m: number) => mudar(Math.max(piso, Math.min(2400, Math.round(m))) / 60);
  const passoDe = (m: number) => (m < 120 ? 15 : m < 960 ? 30 : 60);
  return (
    <div className="rounded-2xl border border-border bg-background p-3">
      <div className="flex items-center justify-between gap-2">
        <Passo onClick={() => por(minutos - passoDe(minutos - 1))} rotulo="Menos tempo"><Minus className="h-4 w-4" aria-hidden="true" /></Passo>
        <p className="flex items-baseline gap-1 tabular-nums" aria-live="polite">
          {minutos >= 60 && <><span className="text-3xl font-semibold">{Math.floor(minutos / 60)}</span><span className="text-sm text-muted-foreground">h</span></>}
          {(minutos % 60 !== 0 || minutos < 60) && <><span className="text-3xl font-semibold">{minutos >= 60 ? String(minutos % 60).padStart(2, "0") : minutos % 60}</span><span className="text-sm text-muted-foreground">min</span></>}
        </p>
        <Passo onClick={() => por(minutos + passoDe(minutos))} rotulo="Mais tempo"><Plus className="h-4 w-4" aria-hidden="true" /></Passo>
      </div>
      <Barra pos={posicaoDosMinutos(minutos, TROCOS_LONGOS)} mudar={(p) => por(minutosDaPosicao(p, TROCOS_LONGOS))} rotulo={`Horas de trabalho de ${nome}`} valorTxt={textoDuracao(minutos / 60)}
        marcas={MARCAS_LONGAS.map((m) => ({ p: posicaoDosMinutos(m.min, TROCOS_LONGOS), t: m.t }))}
        setas={(dir, grande) => por(grande ? minutos + dir * 60 : minutos + dir * passoDe(dir > 0 ? minutos : minutos - 1))} />
      <div className="flex flex-wrap gap-1.5">
        {ATALHOS_LONGOS.map((a) => (
          <button key={a} type="button" onClick={() => por(a)} aria-pressed={minutos === a}
            className={cn("h-8 rounded-full border px-2.5 text-xs font-medium tabular-nums transition-colors",
              minutos === a ? "border-primary bg-primary text-primary-foreground" : "border-border hover:border-primary/50 hover:bg-primary/5")}>
            {textoDuracao(a / 60)}
          </button>
        ))}
      </div>
    </div>
  );
}
