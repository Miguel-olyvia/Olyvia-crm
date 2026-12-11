// 9/12/2026 (Rúben: «aproveitar a tela grande de um pc para dar muito mais informação… inova»; «esta área precisa de um grande rework»).
// As Operações no computador: a torre de controlo das obras. Em cima, os números que filtram (um de cada vez); em baixo, uma linha por
// obra com o que se faz hoje, a obra num calendário comum a todas (a linha de hoje, o progresso, a cauda do atraso), o fim provável e o
// que pede atenção. A linha toda abre a obra. As contas estão em torreObras.ts (este ficheiro não se chama TorreObras.tsx: no Windows chocava com torreObras.ts); no telemóvel ficam os cartões (ObraOperacoes.tsx).
import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { AlertTriangle, ArrowRight, CheckCircle2, ChevronLeft, ChevronRight, FileWarning, MapPin, Truck } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Negocio } from "../motor";
import { COR_FASE } from "../planoObra";
import { FASES_OBRA } from "../fasesObra";
import {
  FILTROS_OBRAS, ORDENS_OBRAS, contarFiltros, diaMes, eixoDoCalendario, ordenarObras, passaNoFiltro, segmento,
  type Eixo, type FiltroObras, type OrdemObras, type ResumoObra,
} from "./torreObras";

export interface LinhaTorre { o: Negocio; nome: string; r: ResumoObra; equipa: ReactNode }

const FOCO = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary";
const COLS = "grid grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)_minmax(0,2.6fr)_minmax(0,1fr)] gap-x-5";
const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const pct = (x: number) => `${(x * 100).toFixed(3)}%`;
/** a cauda do atraso: riscas âmbar (a cor ajuda; o texto «atrasa N dias» está sempre ao lado) */
const RISCAS: CSSProperties = { backgroundImage: "repeating-linear-gradient(135deg, rgb(245 158 11 / 0.55) 0 4px, transparent 4px 8px)" };

/** 11/12 (desempenho): a grelha do calendário (as segundas-feiras e o início de cada mês) como fundo da barra, igual em todas as linhas.
 *  Antes eram 23 elementos por obra (410 obras = 9 500 elementos). Mesmas linhas, cores e alturas: cada uma é uma camada de 1 px; a
 *  posição `calc(x% + x px)` põe a margem esquerda em x da largura, como o `left` de antes. As semanas ficam por cima dos meses. */
function grelhaDoEixo(e: Eixo): CSSProperties {
  const camadas: string[] = [], tamanhos: string[] = [], posicoes: string[] = [];
  const linha = (cor: string, x: number, alto: string, topo: string) => {
    camadas.push(`linear-gradient(${cor}, ${cor})`);
    tamanhos.push(`1px ${alto}`);
    posicoes.push(`calc(${pct(x)} + ${x.toFixed(5)}px) ${topo}`);
  };
  for (const w of e.semanas) linha("hsl(var(--border) / 0.4)", w.x, "calc(100% - 1rem)", "0.5rem");
  for (const m of e.meses.slice(1)) linha("hsl(var(--border))", m.x, "100%", "0px");
  return camadas.length ? { backgroundImage: camadas.join(", "), backgroundSize: tamanhos.join(", "), backgroundPosition: posicoes.join(", "), backgroundRepeat: "no-repeat" } : {};
}

const AVISO: Partial<Record<FiltroObras, string>> = { decisao: "bg-primary", atrasadas: "bg-amber-500", material: "bg-amber-500" };

export function TorreObras({ linhas, abrir, procura }: { linhas: LinhaTorre[]; abrir: (id: number) => () => void; procura: string }) {
  const [filtro, setFiltro] = useState<FiltroObras>("ativas");
  const [ordem, setOrdem] = useState<OrdemObras>("atencao");
  const agora = useMemo(() => new Date(), []);
  const eixo = useMemo(() => eixoDoCalendario(agora), [agora]);
  const grelha = useMemo(() => grelhaDoEixo(eixo), [eixo]);
  const conta = contarFiltros(linhas.map((l) => l.r), agora);
  const vistas = ordenarObras(linhas.filter((l) => passaNoFiltro(l.r, filtro, agora)), ordem);
  const nomeFiltro = filtro === "ativas" ? "obras por acabar" : FILTROS_OBRAS.find((f) => f.id === filtro)!.nome.toLowerCase();

  return (
    <div className="mt-6">
      {/* os números: tocar filtra; tocar outra vez volta às obras por acabar */}
      <div role="group" aria-label="Filtrar as obras" className="grid grid-cols-4 gap-3 xl:grid-cols-7">
        {FILTROS_OBRAS.map((f) => {
          const n = conta[f.id], ligado = filtro === f.id;
          return (
            <button key={f.id} type="button" aria-pressed={ligado} onClick={() => setFiltro(ligado ? "ativas" : f.id)}
              className={cn("flex min-h-[76px] flex-col justify-between rounded-xl border bg-card px-4 py-3 text-left transition-colors", FOCO,
                ligado ? "border-primary bg-primary/[0.06] shadow-[var(--shadow-sm)]" : "border-border hover:border-foreground/30", !n && !ligado && "opacity-70")}>
              <span className="flex items-center gap-2 text-sm text-muted-foreground">
                {AVISO[f.id] && n > 0 && <span aria-hidden="true" className={cn("h-2 w-2 shrink-0 rounded-full", AVISO[f.id])} />}
                <span className="truncate">{f.nome}</span>
              </span>
              <span className="flex items-baseline gap-2">
                <span className={cn("text-2xl font-semibold tabular-nums", ligado && "text-primary")}>{n}</span>
                {f.id === "decisao" && conta.decisoes > 0 && <span className="text-sm text-muted-foreground">{plural(conta.decisoes, "decisão", "decisões")}</span>}
              </span>
            </button>
          );
        })}
      </div>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <p className="text-[15px] text-muted-foreground" role="status">
          <span className="font-semibold text-foreground">{plural(vistas.length, "obra", "obras")}</span> · {nomeFiltro}{procura.trim() ? ` com «${procura.trim()}»` : ""}
          {filtro !== "ativas" && <button type="button" onClick={() => setFiltro("ativas")} className={cn("ml-3 min-h-11 font-medium text-primary hover:underline", FOCO)}>Ver todas por acabar</button>}
        </p>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          Ordenar
          <select value={ordem} onChange={(e) => setOrdem(e.target.value as OrdemObras)}
            className="h-11 rounded-lg border border-input bg-card px-3 text-[15px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary/25">
            {ORDENS_OBRAS.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
          </select>
        </label>
      </div>

      <div className="mt-3 overflow-hidden rounded-2xl border border-border bg-card shadow-[var(--shadow-sm)]">
        {/* o cabeçalho, com o calendário comum */}
        <div aria-hidden="true" className={cn(COLS, "border-b border-border bg-muted/60 px-5 py-2 text-sm font-semibold text-muted-foreground")}>
          <span className="self-end">Obra</span>
          <span className="self-end">Agora</span>
          <CabecalhoEixo e={eixo} />
          <span className="self-end">Fim e atenção</span>
        </div>
        {!vistas.length && <p role="status" className="px-5 py-10 text-center text-[15px] text-muted-foreground">Nenhuma obra aqui.</p>}
        <ul aria-label="Obras">
          {vistas.map((l) => <LinhaObra key={l.o.id} l={l} e={eixo} grelha={grelha} abrir={abrir(l.o.id)} />)}
        </ul>
      </div>
    </div>
  );
}

function CabecalhoEixo({ e }: { e: Eixo }) {
  // os meses que cabem: sem o primeiro se o seguinte está logo ao lado, e sem os que começam mesmo no fim; o primeiro leva o ano
  const meses = e.meses.filter((m, i) => m.x <= 0.92 && !(i === 0 && (e.meses[1]?.x ?? 1) - m.x < 0.08));
  const semanas = e.semanas.filter((s) => Math.abs(s.x - e.hoje) > 0.035 && s.x < 0.98);
  const ano = (m: Eixo["meses"][number], i: number) => (i === 0 && !m.rot.includes(" ") ? `${m.rot} ${m.ano}` : m.rot);
  return (
    <span className="relative block h-9">
      {meses.map((m, i) => (
        <span key={m.x} className="absolute top-0 whitespace-nowrap border-l border-border pl-1 text-xs font-semibold uppercase tracking-wide text-foreground/70" style={{ left: pct(m.x) }}>{ano(m, i)}</span>
      ))}
      {semanas.map((s) => (
        <span key={s.x} className="absolute bottom-0 -translate-x-1/2 text-[11px] font-normal tabular-nums" style={{ left: pct(s.x) }}>{s.dia}</span>
      ))}
      <span className="absolute bottom-0 -translate-x-1/2 rounded bg-primary px-1.5 text-[10px] font-bold uppercase leading-4 text-primary-foreground" style={{ left: pct(e.hoje) }}>Hoje</span>
    </span>
  );
}

function LinhaObra({ l, e, grelha, abrir }: { l: LinhaTorre; e: Eixo; grelha: CSSProperties; abrir: () => void }) {
  const { o, r } = l;
  const fase = r.fase ? FASES_OBRA[r.fase - 1] : null;
  const att: [ReactNode, string, string][] = [
    ...(r.pedem ? [[<span key="a" aria-hidden="true" className="relative flex h-2.5 w-2.5"><span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-primary opacity-50 motion-reduce:hidden" /><span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-primary" /></span>, String(r.pedem), `os agentes pedem ${plural(r.pedem, "decisão", "decisões")}`] as [ReactNode, string, string]] : []),
    ...(r.comPrazo ? [[<span key="p" aria-hidden="true" className="h-2.5 w-2.5 rounded-full bg-amber-500" />, String(r.comPrazo), `${r.comPrazo === 1 ? "1 aplica-se sozinha" : `${r.comPrazo} aplicam-se sozinhas`} se ninguém recusar`] as [ReactNode, string, string]] : []),
    ...(r.faltaMat ? [[<Truck key="m" className="h-4 w-4 text-amber-600" aria-hidden="true" />, r.prevMat ? `${+r.prevMat.slice(8, 10)}/${+r.prevMat.slice(5, 7)}` : "", r.prevMat ? `material previsto a ${+r.prevMat.slice(8, 10)} do ${+r.prevMat.slice(5, 7)}` : "material por chegar"] as [ReactNode, string, string]] : []),
    ...(r.conflitos ? [[<AlertTriangle key="c" className="h-4 w-4 text-amber-600" aria-hidden="true" />, String(r.conflitos), plural(r.conflitos, "conflito de férias", "conflitos de férias")] as [ReactNode, string, string]] : []),
    ...(r.corrigir ? [[<FileWarning key="r" className="h-4 w-4 text-destructive" aria-hidden="true" />, String(r.corrigir), `${r.corrigir} a corrigir`] as [ReactNode, string, string]] : []),
  ];
  const morada = o.f.morada || o.local;
  return (
    <li className="border-b border-border/70 last:border-b-0">
      <button type="button" onClick={abrir} className={cn(COLS, "group w-full items-center px-5 py-3 text-left transition-colors hover:bg-muted/40", FOCO)}>
        {/* a obra */}
        <span className="min-w-0">
          <span className="block truncate font-semibold">{o.nome}</span>
          <span className="block truncate text-sm text-muted-foreground">{o.servico} · n.º {o.id}</span>
          {morada && <span className="flex min-w-0 items-center gap-1 text-sm text-muted-foreground"><MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /><span className="truncate">{morada}</span></span>}
          <span className="mt-1 block">{l.equipa}</span>
        </span>
        {/* agora */}
        <span className="min-w-0 text-[15px]">
          {r.grupo === "concluida" ? <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="h-4 w-4 text-success" aria-hidden="true" />Concluída</span>
            : fase ? <span className="flex min-w-0 items-center gap-1.5"><span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: COR_FASE[r.fase!] }} aria-hidden="true" /><span className="truncate">{r.grupo === "curso" ? "" : "Começa: "}Fase {r.fase} · {fase.curto}</span></span>
            : <span>Sem tarefas</span>}
          {r.tarefaHoje && <span className="block truncate text-sm text-muted-foreground">Hoje: {r.tarefaHoje}</span>}
          <span className={cn("mt-0.5 flex items-center gap-1 text-sm", r.acao ? "font-medium text-primary" : "text-muted-foreground")}>
            <span className="truncate">{r.marco}</span>{r.acao && <ArrowRight className="h-3.5 w-3.5 shrink-0 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />}
          </span>
        </span>
        {/* a linha do tempo */}
        <BarraObra r={r} e={e} grelha={grelha} />
        {/* o fim e a atenção */}
        <span className="min-w-0 text-[15px]">
          {r.grupo === "arrancar" ? <span className="block">Começa a {diaMes(r.inicio)}</span>
            : <span className="block"><span className="font-semibold tabular-nums">{diaMes(new Date(r.fimProv.getTime() - 864e5))}</span>
              {r.atraso > 0 ? <span className="ml-1.5 text-sm font-medium text-amber-700 dark:text-amber-400">atrasa {plural(r.atraso, "dia", "dias")}</span>
                : r.grupo === "curso" ? <span className="ml-1.5 text-sm text-muted-foreground">no prazo</span> : null}</span>}
          {r.grupo === "curso" && <span className="block text-sm tabular-nums text-muted-foreground">{Math.round(r.progresso * 100)}% feito · previa {Math.round(r.esperado * 100)}%</span>}
          {att.length > 0 && (
            <span className="mt-1 flex flex-wrap gap-1.5">
              {att.map(([I, n, t]) => (
                <span key={t} title={t} className="inline-flex min-h-6 items-center gap-1 rounded-full border border-border bg-background px-2 text-sm tabular-nums">
                  {I}{n && <span aria-hidden="true">{n}</span>}<span className="sr-only">{t}</span>
                </span>
              ))}
            </span>
          )}
        </span>
      </button>
    </li>
  );
}

/** A obra no calendário comum: do início ao fim do plano, o feito por dentro, a cauda do atraso até ao fim provável e a linha de hoje. */
function BarraObra({ r, e, grelha }: { r: ResumoObra; e: Eixo; grelha: CSSProperties }) {
  const s = segmento(e, r.inicio, r.fim);
  const total = r.fim.getTime() - r.inicio.getTime();
  const feito = segmento(e, r.inicio, new Date(r.inicio.getTime() + total * r.progresso));
  const cauda = r.fimProv > r.fim ? segmento(e, r.fim, r.fimProv) : null;
  const ultimo = new Date(r.fimProv.getTime() - 864e5);
  const leitura = `${r.grupo === "arrancar" ? "Prevista" : "Obra"} de ${diaMes(r.inicio)} a ${diaMes(new Date(r.fim.getTime() - 864e5))}${r.atraso ? `, provável a ${diaMes(ultimo)}` : ""}`;
  const cor = r.grupo === "concluida" ? "border-emerald-500/50 bg-emerald-500/15" : r.grupo === "arrancar" ? "border-dashed border-muted-foreground/50 bg-muted" : "border-primary/40 bg-primary/10";
  return (
    <span className="relative block h-11 min-w-0" title={leitura} style={grelha}>
      <span className="sr-only">{leitura}.</span>
      {s && (
        <span aria-hidden="true" className={cn("absolute top-3 h-5 overflow-hidden border", cor, s.antes ? "rounded-l-none" : "rounded-l-md", s.depois || cauda ? "rounded-r-none" : "rounded-r-md")} style={{ left: pct(s.x), width: pct(s.w) }}>
          {feito && r.grupo !== "arrancar" && <span className={cn("absolute inset-y-0 left-0", r.grupo === "concluida" ? "bg-emerald-500/60" : "bg-primary/80")} style={{ width: pct(feito.w / s.w) }} />}
        </span>
      )}
      {cauda && <span aria-hidden="true" className="absolute top-3 h-5 rounded-r-md border border-l-0 border-amber-500/70" style={{ left: pct(cauda.x), width: pct(cauda.w), ...RISCAS }} />}
      {(s?.antes) && <ChevronLeft aria-hidden="true" className="absolute left-0 top-3.5 h-4 w-4 -translate-x-1 text-muted-foreground" />}
      {((cauda ?? s)?.depois) && <ChevronRight aria-hidden="true" className="absolute right-0 top-3.5 h-4 w-4 translate-x-1 text-muted-foreground" />}
      {!s && !cauda && <span className="absolute inset-y-0 flex items-center text-sm text-muted-foreground" style={r.inicio > e.fim ? { right: 0 } : { left: 0 }}>{r.inicio > e.fim ? `começa a ${diaMes(r.inicio)} ›` : `‹ acabou a ${diaMes(ultimo)}`}</span>}
      <span aria-hidden="true" className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-primary" style={{ left: pct(e.hoje) }} />
    </span>
  );
}
