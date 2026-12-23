// BMG-Services (18/12): o Gantt editável da Agenda operacional.
//  - Semana: pessoas × 7 dias; em cada célula a faixa «Durante o dia» (chips) e uma mini-linha temporal com os turnos pela hora.
//  - Dia: pessoas × horas (06h–24h, alarga se houver turnos fora); turnos arrastáveis na horizontal (horas) e na vertical (pessoa),
//    pegas nas pontas para esticar/encolher (snap 15 min); faixa «Durante o dia» à esquerda.
//  - Tarefas (23/12): cada chip diz quanto tempo demora («sem duração» se falta), a zona e a prioridade. Na vista Dia, largar um chip na
//    linha das horas marca-lhe a hora; largar uma tarefa com hora em «Durante o dia» tira-a. Sem duração, o painel abre para a pedir.
//    A carga por pessoa vem em horas («32h de 40h»), a vermelho quando passa o horário do RH.
//  - Arrastar com @dnd-kit (rato e teclado: Espaço pega, setas movem, Espaço larga, Escape cancela). Os destinos inválidos ficam
//    esbatidos; as sobreposições a vermelho. Turno e limpeza (série) perguntam «Só este dia» / «Toda a série».
//  - Clique num bloco = painel lateral com o detalhe, campos para mudar dia/pessoa/horas e «Abrir origem».
//  - Turnos vagos (pessoa_id null): linha fixa no topo (âmbar, tracejada, com contador). Arrastar de lá para uma pessoa atribui;
//    arrastar um turno de uma pessoa para lá vaga-o (ambos perguntam «Só este dia» / «Toda a série»). No painel: «Deixar vago».
// As regras puras estão em regrasGantt.ts; a gravação (otimista, com desfazer) é do ecrã (AgendaPagina).
import { useEffect, useMemo, useRef, useState, type CSSProperties, type MutableRefObject, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  DndContext, DragOverlay, KeyboardSensor, PointerSensor, pointerWithin, rectIntersection, useDraggable, useDroppable, useSensor, useSensors,
  type Announcements, type CollisionDetection, type DragEndEvent, type DragMoveEvent, type DragStartEvent, type KeyboardCoordinateGetter,
} from "@dnd-kit/core";
import {
  AlertTriangle, CalendarClock, ClipboardCheck, Clock3, DoorOpen, ExternalLink, FileText, ListTodo, Lock, Repeat, Siren, Sparkles, Sun, UserX, Wrench,
  type LucideIcon,
} from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { toast } from "@/hooks/use-toast";
import type { BlocoAgendaF4, PessoaAgendaF4, TipoBlocoAgenda } from "@/hooks/bmg/tiposF4";
import { cn } from "@/lib/utils";
import { Avatar, ChipEmpresa, tomEmpresa, type TomEmpresa } from "../pecas";
import { ROTULO_TIPO_BLOCO, destinoBloco } from "../equipas/regrasEquipas";
import { CampoDuracao } from "../CampoDuracao";
import { aContar, textoContado, textoEstadoTempo, useAgora as useAgoraTempo } from "../tempo";
import { cargaPctSemana, erroDuracao, textoHorasDe, textoSemDuracao } from "../duracao";
import { DetalheTarefa } from "./DetalheTarefa";
import { cabecalhoDia, diaCurto } from "./regrasAgenda";
import { IconeValidacao, SeloValidacao } from "../validacao/SeloValidacao";
import { normalizarValidacao, ROTULO_VALIDACAO } from "@/hooks/bmg/tiposValidacao";
import { ROTULO_PRIORIDADE } from "@/hooks/bmg/tipos";
import {
  CARGA_VAZIA, MIN_DIA, PASSO_MIN, TEXTO_RECUSA, aplicarArrasto, arrastavel, atribuirFaixas, cargaPorPessoaDia, chaveBloco, criarMovimento, duracaoTexto,
  eTarefa, edicaoBloco, eixoHoras, intervaloBloco, intervaloParaHoras, minParaHhmm, minParaPct, podeFicarVago, pxParaMin, segmentosNoDia, semDuracao, snap, sobreposicoes, temHora,
  validarLargada, type Alteracao, type Ambito, type Carga, type Intervalo, type Movimento, type Segmento,
} from "./regrasGantt";

/* ------------------------------------------------------------------ cores e ícones ------------------------------------------------------------------ */

/** As cores da legenda (as mesmas dos chips das empresas). */
export const COR: Record<TomEmpresa | "atraso", string> = {
  clean: "var(--bmg-ok)", m24: "#4462ff", conc: "#5b6cf0", gest: "hsl(var(--muted-foreground))", outra: "hsl(var(--border))", atraso: "hsl(38 95% 50%)",
};
export const LEGENDA: readonly [string, string][] = [
  ["BMClean", COR.clean], ["BM24", COR.m24], ["BMConcierge", COR.conc], ["BMGest", COR.gest], ["Em atraso", COR.atraso],
];
const ICONE: Record<TipoBlocoAgenda, LucideIcon> = {
  turno: DoorOpen, limpeza: Sparkles, revisao: Wrench, inspecao: ClipboardCheck, ocorrencia: Siren, backlog: ListTodo, prazo_fm: CalendarClock, contrato: FileText,
};
const COR_SOBREPOSTO = "var(--bmg-bad)";
/** O âmbar dos turnos vagos (tracejado, para não se confundir com «em atraso»). */
export const COR_VAGO = "hsl(38 95% 50%)";

const ordemBloco = (a: BlocoAgendaF4, b: BlocoAgendaF4) => String(a.ordem).localeCompare(String(b.ordem)) || a.titulo.localeCompare(b.titulo, "pt");
const horasTexto = (b: BlocoAgendaF4): string | null => {
  const i = intervaloBloco(b);
  return i ? `${minParaHhmm(i.ini)}–${minParaHhmm(i.fim)}` : null;
};

/** O minuto atual (atualiza a cada minuto), para a linha «agora». */
function useAgora(): Date {
  const [agora, setAgora] = useState(() => new Date());
  useEffect(() => { const t = window.setInterval(() => setAgora(new Date()), 60_000); return () => window.clearInterval(t); }, []);
  return agora;
}

/* ------------------------------------------------------------------ arrastar ------------------------------------------------------------------ */

type Modo = "mover" | "inicio" | "fim";
interface DadosArrasto { bloco: BlocoAgendaF4; modo: Modo; chave: string }
/** `pessoa` null = a linha «Turnos vagos». */
interface DadosDestino { pessoa: string | null; dia: string; rotulo: string }
/** `ponto` (vista Dia): o minuto do eixo por baixo do rato; "fora" = na coluna «Durante o dia»; null = teclado ou desconhecido. */
interface Arrasto extends DadosArrasto { dx: number; sobre: DadosDestino | null; ponto: number | "fora" | null }
/** Enquanto não se sabe quanto demora, a pré-visualização mostra meia hora. */
const DURACAO_PREVIA = 30;

/** Rato primeiro; no teclado (sem ponteiro) conta a área do bloco. */
const colisao: CollisionDetection = (args) => { const p = pointerWithin(args); return p.length ? p : rectIntersection(args); };

const SETAS: Record<string, readonly [number, number]> = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1] };

/** Setas: na vista Dia a horizontal anda 15 min; o resto salta para o destino mais próximo nessa direção (célula ou linha). */
function coordenadasTeclado(passoX: { current: number | null }): KeyboardCoordinateGetter {
  return (event, { currentCoordinates: c, context }) => {
    const dir = SETAS[event.code];
    if (!dir) return undefined;
    event.preventDefault();
    const [hx, vy] = dir;
    if (hx && passoX.current) return { x: c.x + hx * passoX.current, y: c.y };
    const r = context.collisionRect;
    if (!r) return undefined;
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let melhor: { dx: number; dy: number; d: number } | null = null;
    for (const cont of context.droppableContainers.getEnabled()) {
      const rr = context.droppableRects.get(cont.id);
      if (!rr) continue;
      const dentroX = cx >= rr.left && cx <= rr.left + rr.width, dentroY = cy >= rr.top && cy <= rr.top + rr.height;
      if (dentroX && dentroY) continue; // o destino onde já está
      const rx = rr.left + rr.width / 2, ry = rr.top + rr.height / 2;
      if (hx) {
        const dx = rx - cx;
        if (!dentroY || dx * hx <= 1) continue;
        if (!melhor || Math.abs(dx) < melhor.d) melhor = { dx, dy: 0, d: Math.abs(dx) };
      } else {
        const dy = ry - cy;
        if (!dentroX || dy * vy <= 1) continue;
        if (!melhor || Math.abs(dy) < melhor.d) melhor = { dx: 0, dy, d: Math.abs(dy) };
      }
    }
    return melhor ? { x: c.x + melhor.dx, y: c.y + melhor.dy } : c;
  };
}

/* ------------------------------------------------------------------ props ------------------------------------------------------------------ */

export interface GanttAgendaProps {
  vista: "semana" | "dia";
  /** Os 7 dias da semana mostrada. */
  dias: readonly string[];
  /** O dia da vista Dia. */
  dia: string;
  hoje: string;
  pessoas: readonly PessoaAgendaF4[];
  /** Os blocos a desenhar (já filtrados). */
  blocos: readonly BlocoAgendaF4[];
  /** Todos os blocos da semana (para a carga e para as sobreposições da pré-visualização). */
  todos: readonly BlocoAgendaF4[];
  /** As chaves dos turnos sobrepostos (calculadas sobre todos). */
  sobrepostos: ReadonlySet<string>;
  /** Grava o movimento (otimista, com desfazer). */
  aoMover: (m: Movimento) => void;
  /** Mostra a linha «Turnos vagos» no topo (os blocos com pessoa_id null vêm em `blocos`). */
  mostrarVagos?: boolean;
}

export function GanttAgenda({ vista, dias, dia, hoje, pessoas, blocos, todos, sobrepostos, aoMover, mostrarVagos = false }: GanttAgendaProps) {
  const agora = useAgora();
  const agoraMin = agora.getHours() * 60 + agora.getMinutes();
  const empresaDe = useMemo(() => new Map(pessoas.map((p) => [p.pessoa_id, p.empresa])), [pessoas]);
  const nomeDe = useMemo(() => new Map(pessoas.map((p) => [p.pessoa_id, p.nome])), [pessoas]);
  const carga = useMemo(() => cargaPorPessoaDia(todos), [todos]);

  const [arrasto, setArrasto] = useState<Arrasto | null>(null);
  const [aberto, setAberto] = useState<BlocoAgendaF4 | null>(null);
  /** O que o arrasto já decidiu quando falta a duração (o painel abre com isto preenchido). */
  const [proposta, setProposta] = useState<Alteracao | null>(null);
  /** Onde começava o eixo das horas quando o arrasto começou (o delta do dnd-kit já conta com o scroll). */
  const eixoEsq = useRef<number | null>(null);
  const [pergunta, setPergunta] = useState<{ bloco: BlocoAgendaF4; alt: Alteracao } | null>(null);
  const fimArrasto = useRef(0);

  // A largura do eixo das horas (vista Dia), para passar píxeis a minutos.
  const eixoRef = useRef<HTMLDivElement | null>(null);
  const [largura, setLargura] = useState(0);
  useEffect(() => {
    const el = eixoRef.current;
    if (!el) return;
    setLargura(el.getBoundingClientRect().width);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => setLargura(e?.contentRect.width ?? 0));
    ro.observe(el);
    return () => ro.disconnect();
  }, [vista]);

  const segsDia = useMemo(() => segmentosNoDia(blocos, dia), [blocos, dia]);
  const eixo = useMemo<Intervalo>(
    () => eixoHoras(vista === "dia" ? segsDia : dias.flatMap((d) => segmentosNoDia(blocos.filter((b) => !eTarefa(b)), d))),
    [vista, segsDia, dias, blocos],
  );
  const passoX = useRef<number | null>(null);
  passoX.current = vista === "dia" && largura > 0 ? (largura * PASSO_MIN) / (eixo.fim - eixo.ini) : null;
  const coordenadas = useMemo(() => coordenadasTeclado(passoX), []);

  const sensores = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: coordenadas, keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space", "Enter"] } }),
  );

  /** Grava (ou pergunta o âmbito, nas séries). */
  function pedir(b: BlocoAgendaF4, alt: Alteracao) {
    if (!criarMovimento(b, alt, "dia")) return;
    const m = criarMovimento(b, alt, "dia")!;
    // a duração sozinha vale sempre para toda a série: não há nada a perguntar
    const soDuracao = m.duracao !== undefined && !m.novoDia && !m.novaPessoa && !m.vagar && !m.semHora && m.horaInicio === null;
    if (b.serie === true && !soDuracao) { setPergunta({ bloco: b, alt }); return; }
    aoMover(soDuracao ? criarMovimento(b, alt, "serie")! : m);
  }
  function confirmar(ambito: Ambito) {
    if (!pergunta) return;
    const m = criarMovimento(pergunta.bloco, pergunta.alt, ambito);
    setPergunta(null);
    if (m) aoMover(m);
  }

  /** A alteração que o arrasto em curso daria (para a pré-visualização e para a largada). */
  function alteracaoDe(a: Arrasto): { alt: Alteracao; intervalo: Intervalo | null; pedirDuracao?: boolean } | null {
    const b = a.bloco;
    const e = edicaoBloco(b);
    const i = intervaloBloco(b);
    if (vista === "semana") {
      if (!a.sobre) return null;
      return { alt: { dia: a.sobre.dia, pessoa: a.sobre.pessoa, vagar: a.sobre.pessoa === null }, intervalo: i };
    }
    if (a.modo === "mover" && eTarefa(b) && e.horas && a.sobre && a.ponto !== null) {
      const pessoa = { pessoa: a.sobre.pessoa, vagar: a.sobre.pessoa === null };
      if (i && a.ponto === "fora") return { alt: { ...pessoa, semHora: true }, intervalo: null };
      if (!i && a.ponto !== "fora") {
        const ini = Math.min(Math.max(0, snap(a.ponto)), MIN_DIA - PASSO_MIN), fim = ini + (b.duracao_min ?? DURACAO_PREVIA);
        const h = intervaloParaHoras({ ini, fim });
        return semDuracao(b)
          ? { alt: { ...pessoa, horaInicio: h.hora_inicio }, intervalo: { ini, fim }, pedirDuracao: true }
          : { alt: { ...pessoa, horaInicio: h.hora_inicio, horaFim: h.hora_fim }, intervalo: { ini, fim } };
      }
    }
    const delta = pxParaMin(a.dx, largura, eixo.ini, eixo.fim);
    const novo = i && e.horas ? aplicarArrasto(i, a.modo, delta) : i;
    const h = novo && novo !== i ? intervaloParaHoras(novo) : null;
    if (a.modo !== "mover") return { alt: { horaInicio: h?.hora_inicio ?? null, horaFim: h?.hora_fim ?? null }, intervalo: novo };
    if (!a.sobre) return null;
    return { alt: { pessoa: a.sobre.pessoa, vagar: a.sobre.pessoa === null, horaInicio: h?.hora_inicio ?? null, horaFim: h?.hora_fim ?? null }, intervalo: novo };
  }

  const previa = arrasto ? alteracaoDe(arrasto) : null;
  /** A pré-visualização sobrepõe-se a outro turno da mesma pessoa? */
  const previaSobrepoe = (() => {
    if (!arrasto || !previa?.intervalo) return false;
    const b = arrasto.bloco;
    const fantasma: BlocoAgendaF4 = {
      ...b, pessoa_id: previa.alt.vagar ? null : previa.alt.pessoa ?? b.pessoa_id, dia: previa.alt.dia ?? b.dia,
      hora_inicio: minParaHhmm(previa.intervalo.ini), hora_fim: minParaHhmm(previa.intervalo.fim), ref_id: `${b.ref_id}~fantasma`,
    };
    const outros = todos.filter((x) => chaveBloco(x) !== arrasto.chave);
    return sobreposicoes([...outros, fantasma]).has(chaveBloco(fantasma));
  })();

  function aoComecar(ev: DragStartEvent) {
    const d = ev.active.data.current as DadosArrasto | undefined;
    eixoEsq.current = eixoRef.current?.getBoundingClientRect().left ?? null;
    if (d) setArrasto({ ...d, dx: 0, sobre: null, ponto: null });
  }
  /** O minuto do eixo por baixo do rato (com os 12 px de folga da coluna). */
  function pontoDe(ev: DragMoveEvent | DragEndEvent): Arrasto["ponto"] {
    const x = (ev.activatorEvent as Partial<PointerEvent> | null)?.clientX;
    if (vista !== "dia" || typeof x !== "number" || eixoEsq.current === null || largura <= 0 || ev.activatorEvent instanceof KeyboardEvent) return null;
    const px = x + ev.delta.x - eixoEsq.current;
    return px < -12 ? "fora" : eixo.ini + pxParaMin(Math.min(px, largura), largura, eixo.ini, eixo.fim);
  }
  /** Só volta a desenhar quando muda o destino ou o passo de 15 min (não a cada píxel). */
  function aoMexer(ev: DragMoveEvent) {
    const sobre = (ev.over?.data.current as DadosDestino | undefined) ?? null;
    const dx = vista === "dia" ? ev.delta.x : 0;
    const passo = (x: number) => snap(pxParaMin(x, largura, eixo.ini, eixo.fim));
    const ponto = pontoDe(ev), noPonto = (p: Arrasto["ponto"]) => (typeof p === "number" ? snap(p) : p);
    setArrasto((a) => {
      if (!a) return a;
      const mesmoSobre = a.sobre?.pessoa === sobre?.pessoa && a.sobre?.dia === sobre?.dia;
      return mesmoSobre && passo(a.dx) === passo(dx) && noPonto(a.ponto) === noPonto(ponto) ? a : { ...a, dx, sobre, ponto };
    });
  }
  function aoLargar(ev: DragEndEvent) {
    fimArrasto.current = Date.now();
    const d = ev.active.data.current as DadosArrasto | undefined;
    const sobre = (ev.over?.data.current as DadosDestino | undefined) ?? null;
    setArrasto(null);
    if (!d) return;
    const r = alteracaoDe({ ...d, dx: ev.delta.x, sobre, ponto: pontoDe(ev) });
    if (!r) return;
    const destino = { pessoa_id: r.alt.vagar ? null : r.alt.pessoa !== undefined ? r.alt.pessoa : d.bloco.pessoa_id, dia: r.alt.dia ?? d.bloco.dia };
    const v = validarLargada(d.bloco, destino);
    if ("motivo" in v) { toast({ title: "Não é possível largar aqui", description: TEXTO_RECUSA[v.motivo] }); return; }
    if (r.pedirDuracao) { setProposta(r.alt); setAberto(d.bloco); return; }
    pedir(d.bloco, r.alt);
  }

  const abrir = (b: BlocoAgendaF4) => { if (Date.now() - fimArrasto.current > 250) { setProposta(null); setAberto(b); } };

  const anuncios: Announcements = {
    onDragStart: ({ active }) => `Pegou em ${(active.data.current as DadosArrasto | undefined)?.bloco.titulo ?? "bloco"}. Setas para mover, Espaço para largar, Escape para cancelar.`,
    onDragOver: ({ over }) => (over ? `Por cima de ${(over.data.current as DadosDestino | undefined)?.rotulo ?? ""}.` : "Fora da agenda."),
    onDragEnd: ({ active, over }) => `${(active.data.current as DadosArrasto | undefined)?.bloco.titulo ?? "Bloco"} largado${over ? ` em ${(over.data.current as DadosDestino | undefined)?.rotulo ?? ""}` : ""}.`,
    onDragCancel: ({ active }) => `Cancelado. ${(active.data.current as DadosArrasto | undefined)?.bloco.titulo ?? "O bloco"} ficou onde estava.`,
  };

  const contexto: Contexto = {
    empresaDe, nomeDe, sobrepostos, arrasto, previa, previaSobrepoe, eixo, agoraMin, hoje, abrir,
    minRotulo: largura > 0 ? ((eixo.fim - eixo.ini) * LARGURA_ROTULO) / largura : 0,
  };

  return (
    <DndContext sensors={sensores} collisionDetection={colisao} onDragStart={aoComecar} onDragMove={aoMexer} onDragOver={aoMexer}
      onDragEnd={aoLargar} onDragCancel={() => { fimArrasto.current = Date.now(); setArrasto(null); }}
      accessibility={{
        announcements: anuncios,
        screenReaderInstructions: { draggable: "Para mover um bloco: Espaço pega, as setas movem, Espaço larga e Escape cancela. Enter abre o detalhe." },
      }}>
      {vista === "semana" ? (
        <VistaSemana ctx={contexto} dias={dias} pessoas={pessoas} blocos={blocos} carga={carga} mostrarVagos={mostrarVagos} />
      ) : (
        <VistaDia ctx={contexto} dia={dia} pessoas={pessoas} blocos={blocos} segs={segsDia} eixoRef={eixoRef} carga={carga} mostrarVagos={mostrarVagos} />
      )}
      {vista === "semana" ? (
        <DragOverlay dropAnimation={null}>
          {arrasto ? <ChipBloco b={arrasto.bloco} cor={corDe(arrasto.bloco, empresaDe)} sobreposto={false} flutuante /> : null}
        </DragOverlay>
      ) : null}

      <PainelBloco bloco={aberto} proposta={proposta} pessoas={pessoas} sobreposto={aberto ? sobrepostos.has(chaveBloco(aberto)) : false}
        aoFechar={() => setAberto(null)} aoGuardar={(b, alt) => { setAberto(null); pedir(b, alt); }} />

      <AlertDialog open={!!pergunta} onOpenChange={(o) => { if (!o) setPergunta(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2"><Repeat className="h-5 w-5 text-[color:var(--bmg-a)]" aria-hidden="true" />Este bloco repete-se</AlertDialogTitle>
            <AlertDialogDescription>
              {pergunta ? <>«{pergunta.bloco.titulo}» faz parte de uma série ({ROTULO_TIPO_BLOCO[pergunta.bloco.tipo]}). {descreverAlteracao(pergunta.bloco, pergunta.alt, nomeDe)} Aplicar só a este dia ou a toda a série?</> : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 sm:gap-2">
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction className="bg-secondary text-secondary-foreground hover:bg-secondary/80" onClick={() => confirmar("dia")}>Só este dia</AlertDialogAction>
            <AlertDialogAction onClick={() => confirmar("serie")}>Toda a série</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DndContext>
  );
}

/** «Passa de seg. 14 para ter. 15, para Ana Silva, 09:00–17:00.» */
export function descreverAlteracao(b: BlocoAgendaF4, alt: Alteracao, nomeDe: ReadonlyMap<string, string>): string {
  const partes: string[] = [];
  if (alt.dia && alt.dia !== b.dia) partes.push(`de ${cabecalhoDia(b.dia)} para ${cabecalhoDia(alt.dia)}`);
  if (alt.vagar && b.pessoa_id !== null) partes.push("sem pessoa (fica vago)");
  else if (alt.pessoa && alt.pessoa !== b.pessoa_id) partes.push(`para ${nomeDe.get(alt.pessoa) ?? "outra pessoa"}`);
  if ((alt.horaInicio && alt.horaInicio !== b.hora_inicio) || (alt.horaFim && alt.horaFim !== b.hora_fim)) {
    partes.push(alt.horaFim ?? b.hora_fim ? `das ${alt.horaInicio ?? b.hora_inicio ?? "?"} às ${alt.horaFim ?? b.hora_fim}` : `para as ${alt.horaInicio}`);
  }
  if (alt.semHora) partes.push("sem hora marcada (durante o dia)");
  const duracao = alt.duracao != null && alt.duracao !== (b.duracao_min ?? 0)
    ? alt.duracao === 0 ? "Fica sem duração." : `${b.serie ? "Em toda a série, demora" : "Demora"} ${duracaoTexto(alt.duracao)}.` : "";
  return [partes.length ? `Passa ${partes.join(", ")}.` : "", duracao].filter(Boolean).join(" ");
}

/* ------------------------------------------------------------------ peças partilhadas ------------------------------------------------------------------ */

interface Contexto {
  empresaDe: ReadonlyMap<string, string | null>;
  nomeDe: ReadonlyMap<string, string>;
  sobrepostos: ReadonlySet<string>;
  arrasto: Arrasto | null;
  previa: { alt: Alteracao; intervalo: Intervalo | null } | null;
  previaSobrepoe: boolean;
  eixo: Intervalo;
  agoraMin: number;
  hoje: string;
  abrir: (b: BlocoAgendaF4) => void;
  /** Quantos minutos do eixo ocupa o rótulo de uma tarefa curta (para não tapar a seguinte). */
  minRotulo: number;
}

/** A largura (px) que uma tarefa com hora precisa para se ler na vista Dia. */
const LARGURA_ROTULO = 170;

/** «10:00 · 1h30», «1h30» ou «sem duração» (só nas tarefas). */
function textoTempo(b: BlocoAgendaF4): string | null {
  if (!eTarefa(b)) return null;
  if (semDuracao(b)) return "sem duração";
  return [b.hora_inicio?.slice(0, 5), duracaoTexto(b.duracao_min!)].filter(Boolean).join(" · ");
}
/** O que distingue a tarefa: edifício, zona e o detalhe do servidor (sem repetir o tipo). */
const ondeBloco = (b: BlocoAgendaF4): string => [b.edificio_nome, b.espaco, b.detalhe && b.detalhe !== "em atraso" && b.detalhe !== ROTULO_TIPO_BLOCO[b.tipo] ? b.detalhe : null, ROTULO_TIPO_BLOCO[b.tipo]].filter(Boolean).join(" · ");

const corDe = (b: BlocoAgendaF4, empresaDe: ReadonlyMap<string, string | null>) => (b.pessoa_id === null ? COR_VAGO : COR[tomEmpresa(empresaDe.get(b.pessoa_id))]);

/** O texto completo do bloco (leitores de ecrã e title). */
function descricao(b: BlocoAgendaF4, sobreposto: boolean): string {
  const h = horasTexto(b);
  return [
    b.titulo, h && !b.titulo.includes(h) ? h : null, eTarefa(b) ? (semDuracao(b) ? "sem duração" : duracaoTexto(b.duracao_min!)) : null, b.pessoa_id === null ? "vago, sem pessoa" : null, ondeBloco(b),
    b.prioridade ? `prioridade ${ROTULO_PRIORIDADE[b.prioridade].toLowerCase()}` : null,
    b.atraso ? "em atraso" : null, sobreposto ? (eTarefa(b) ? "sobreposto a outra tarefa" : "sobreposto a outro turno") : null, b.ajustado ? "ajustado só neste dia" : null,
    (() => { const v = normalizarValidacao(b.validacao); return v ? `feita, ${ROTULO_VALIDACAO[v].toLowerCase()}` : null; })(),
    b.tempo ? textoEstadoTempo(b.tempo).toLowerCase() : null,
    arrastavel(b) ? null : "fixo",
  ].filter(Boolean).join(" · ");
}

/** O que torna um elemento arrastável (ou não): id, dados e os atributos/ouvintes do dnd-kit. */
function useArrastavel(b: BlocoAgendaF4, modo: Modo, desligado = false) {
  const chave = chaveBloco(b);
  const pode = !desligado && arrastavel(b) && (modo === "mover" || edicaoBloco(b).horas);
  // O mesmo turno pode aparecer duas vezes (a parte depois da meia-noite, desligada): o id tem de ser único no DndContext.
  const d = useDraggable({ id: `${modo}|${chave}${desligado ? "|copia" : ""}`, data: { bloco: b, modo, chave } satisfies DadosArrasto, disabled: !pode });
  return { ...d, pode, chave };
}

/** «Em curso desde as 10:05 · 25 min de 1h30», a mexer sozinho. */
function TempoNoChip({ b, className }: { b: BlocoAgendaF4; className?: string }) {
  const corre = aContar(b.tempo);
  const agora = useAgoraTempo(corre);
  if (!b.tempo) return null;
  return (
    <span data-testid="agenda-em-curso" className={cn("truncate font-semibold tabular-nums", corre ? "text-[hsl(152_60%_28%)] dark:text-[hsl(150_55%_62%)]" : "text-muted-foreground", className)}>
      {corre ? <i className="mr-1 inline-block h-1.5 w-1.5 rounded-full bg-current align-middle motion-safe:animate-pulse" aria-hidden="true" /> : null}
      {textoEstadoTempo(b.tempo)} · {textoContado(b.tempo, b.duracao_min, agora)}
    </span>
  );
}

/** O chip compacto de um bloco (faixa «Durante o dia» e sobreposição do arrasto). */
function ChipBloco({ b, cor, sobreposto, flutuante, fantasma, className }: {
  b: BlocoAgendaF4; cor: string; sobreposto: boolean; flutuante?: boolean; fantasma?: boolean; className?: string;
}) {
  const Icone = ICONE[b.tipo];
  const tempo = textoTempo(b);
  return (
    <span
      className={cn(
        "relative flex w-full items-start gap-1.5 overflow-hidden rounded-[10px] border bg-card py-1 pl-2.5 pr-1.5 text-left text-[11.5px] leading-tight",
        "shadow-[0_1px_0_rgba(0,0,0,0.02)]",
        flutuante && "w-[220px] rotate-[-1.5deg] scale-[1.03] shadow-[var(--bmg-sh-3)] ring-2 ring-[color:var(--bmg-a)]",
        fantasma && "border-dashed bg-[color:var(--bmg-linha-hover)] opacity-90",
        sobreposto && "ring-1 ring-[color:var(--bmg-bad)]",
        b.pessoa_id === null && "border-dashed",
        className,
      )}
      style={{
        borderColor: b.pessoa_id === null ? COR_VAGO : "var(--bmg-line2)",
        background: fantasma ? undefined : `color-mix(in srgb, ${cor} ${b.pessoa_id === null ? 10 : 7}%, hsl(var(--card)))`,
      }}
    >
      <i className="absolute inset-y-0 left-0 w-[3px]" style={{ background: b.atraso ? COR.atraso : cor }} aria-hidden="true" />
      <Icone className="mt-[1px] h-3.5 w-3.5 flex-none opacity-70" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <b className="line-clamp-2 font-semibold">{b.titulo}</b>
        {tempo || b.prioridade ? (
          <span className="mt-0.5 flex flex-wrap items-center gap-1 text-[10.5px] font-semibold tabular-nums">
            {tempo ? (
              <span className={cn("inline-flex items-center gap-0.5 rounded-full px-1.5 py-px", semDuracao(b) ? "border border-dashed font-medium text-muted-foreground" : "bg-[color:var(--bmg-linha-hover)] text-[color:var(--bmg-a-t)]")}>
                <Clock3 className="h-2.5 w-2.5" aria-hidden="true" />{tempo}
              </span>
            ) : null}
            {b.prioridade === "alta" ? <span className="rounded-full px-1.5 py-px" style={{ background: "color-mix(in srgb, var(--bmg-bad) 12%, transparent)", color: "var(--bmg-bad)" }}>Alta</span> : null}
          </span>
        ) : null}
        <TempoNoChip b={b} className="mt-0.5 block whitespace-normal text-[10.5px]" />
        <span className="mt-0.5 block truncate text-[10.5px] text-muted-foreground">{ondeBloco(b)}{b.atraso ? " · em atraso" : ""}</span>
      </span>
      {b.validacao ? <IconeValidacao v={b.validacao} tamanho={15} className="mt-px" /> : b.atraso ? <i className="mt-1 h-1.5 w-1.5 flex-none rounded-full" style={{ background: COR.atraso }} aria-hidden="true" /> : null}
    </span>
  );
}

/** Um bloco como botão: clique abre o painel; arrastável se o bloco deixar. Cadeado no hover quando é fixo. */
function BotaoBloco({ b, ctx, children, className, style, desligado }: {
  b: BlocoAgendaF4; ctx: Contexto; children: ReactNode; className?: string; style?: CSSProperties; desligado?: boolean;
}) {
  const { setNodeRef, listeners, attributes, pode, chave } = useArrastavel(b, "mover", desligado);
  const sobreposto = ctx.sobrepostos.has(chave);
  const emArrasto = ctx.arrasto?.chave === chave && ctx.arrasto.modo === "mover";
  return (
    <button
      ref={setNodeRef}
      type="button"
      {...(pode ? attributes : {})}
      {...(pode ? listeners : {})}
      aria-label={descricao(b, sobreposto)}
      title={descricao(b, sobreposto)}
      onClick={() => ctx.abrir(b)}
      data-testid="agenda-bloco"
      className={cn(
        "group relative block w-full rounded-[10px] text-left outline-none transition-[opacity,transform] duration-150",
        "focus-visible:ring-2 focus-visible:ring-[color:var(--bmg-a)] focus-visible:ring-offset-2 focus-visible:ring-offset-background",
        pode ? "cursor-grab touch-none active:cursor-grabbing hover:-translate-y-px" : "cursor-pointer",
        emArrasto && "opacity-35",
        className,
      )}
      style={style}
    >
      {children}
      {!pode ? (
        <Lock className="pointer-events-none absolute right-1 top-1 h-3 w-3 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-70 group-focus-visible:opacity-70" aria-hidden="true" />
      ) : null}
    </button>
  );
}

/** A barra de carga (percentagem do servidor na semana; no dia, a mesma conta sobre o horário desse dia). */
function BarraCarga({ pct, texto, periodo = "semana", acima = false }: { pct: number; texto: string; periodo?: "semana" | "dia"; acima?: boolean }) {
  const nome = periodo === "dia" ? "Carga do dia" : "Carga da semana";
  const v = Math.max(0, Math.min(100, Math.round(pct)));
  const tom = acima || v >= 100 ? "var(--bmg-bad)" : v >= 80 ? "var(--bmg-warn)" : "var(--bmg-a)";
  return (
    <span className="mt-1.5 block" title={`${nome}: ${v}%${acima ? ", acima do horário no RH" : ""}`}>
      <span className="flex items-center justify-between text-[10.5px] text-muted-foreground"><span className={cn("truncate tabular-nums", acima && "font-semibold")} style={acima ? { color: tom } : undefined}>{texto}</span><b className="bmg-num tabular-nums" style={{ color: tom }}>{v}%</b></span>
      <span className="mt-0.5 block h-1.5 overflow-hidden rounded-full bg-muted" role="meter" aria-label={nome} aria-valuemin={0} aria-valuemax={100} aria-valuenow={v}>
        <span className="block h-full rounded-full transition-[width] duration-500" style={{ width: `${v}%`, background: tom }} />
      </span>
    </span>
  );
}

/** `dia` = o índice do dia na semana (0 = segunda) na vista Dia; ausente = a semana toda. */
function CabecalhoPessoa({ p, carga, dia }: { p: PessoaAgendaF4; carga: Carga; dia?: number }) {
  // o servidor manda as horas do RH desde 23/12; sem elas fica como estava
  const comHoras = p.minutos !== undefined;
  const noDia = dia === undefined ? null : p.minutos_dia?.[dia] ?? null;
  const cap = dia === undefined ? p.minutos_semana ?? null : noDia;
  const min = dia === undefined ? p.minutos ?? 0 : carga.minutos, sem = dia === undefined ? p.sem_duracao ?? 0 : carga.semDuracao;
  const folga = noDia === 0 && min > 0;
  const acima = comHoras && (folga || (!!cap && min > cap));
  const texto = `${carga.blocos} bloco${carga.blocos === 1 ? "" : "s"}${!comHoras ? (carga.minutos ? ` · ${duracaoTexto(carga.minutos)}` : "") : min || cap ? ` · ${textoHorasDe(min, cap)}` : ""}`;
  return (
    <div className="flex min-w-0 items-start gap-2.5">
      <Avatar nome={p.nome} empresa={p.empresa} tamanho={34} className="mt-0.5 shadow-sm ring-2 ring-background" />
      <span className="min-w-0 flex-1">
        <b className="block truncate text-sm leading-tight">{p.nome}</b>
        <small className="block truncate text-[11px] text-muted-foreground">{[p.cargo, p.empresa].filter(Boolean).join(" · ") || "—"}</small>
        <BarraCarga pct={dia === undefined || !comHoras ? p.carga_pct : noDia ? Math.min(100, cargaPctSemana(min, 0, noDia) + Math.round((sem * 120 * 100) / noDia)) : folga ? 100 : p.carga_pct}
          periodo={dia !== undefined && comHoras && (noDia || folga) ? "dia" : "semana"} acima={acima} texto={texto} />
        {acima ? <small className="block text-[10.5px] font-semibold" style={{ color: "var(--bmg-bad)" }}>{folga ? "Dia de folga no RH" : `${duracaoTexto(min - cap!)} acima do horário`}</small> : null}
        {comHoras && sem ? <small className="block text-[10.5px] text-muted-foreground">{textoSemDuracao(sem)}</small> : null}
      </span>
    </div>
  );
}

const somaCarga = (carga: ReadonlyMap<string, Carga>, pessoa: string, dias: readonly string[]): Carga =>
  dias.reduce((a, d) => {
    const c = carga.get(`${pessoa}|${d}`);
    return c ? { blocos: a.blocos + c.blocos, minutos: a.minutos + c.minutos, atraso: a.atraso + c.atraso, semDuracao: a.semDuracao + c.semDuracao } : a;
  }, CARGA_VAZIA);

/** As marcas das horas (fundo das linhas temporais). */
const grelhaHoras = (eixo: Intervalo, forte = false): CSSProperties => {
  const n = Math.max(1, (eixo.fim - eixo.ini) / 60);
  return {
    backgroundImage: `linear-gradient(to right, var(${forte ? "--bmg-line2" : "--bmg-line"}) 1px, transparent 1px)`,
    backgroundSize: `${100 / n}% 100%`,
  };
};

/* ------------------------------------------------------------------ vista Semana ------------------------------------------------------------------ */

/** O cabeçalho da linha «Turnos vagos». */
function CabecalhoVagos({ n }: { n: number }) {
  return (
    <div className="flex min-w-0 items-start gap-2.5">
      <span className="mt-0.5 grid h-[34px] w-[34px] flex-none place-items-center rounded-full border-2 border-dashed" style={{ borderColor: COR_VAGO, color: COR_VAGO }}>
        <UserX className="h-4 w-4" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1">
        <b className="flex items-center gap-1.5 text-sm leading-tight">
          Turnos vagos
          <span className="bmg-num rounded-full px-1.5 py-px text-[11px] font-bold tabular-nums text-white" style={{ background: n ? COR_VAGO : "hsl(var(--muted-foreground))" }}
            aria-label={`${n} ${n === 1 ? "turno vago" : "turnos vagos"}`}>{n}</span>
        </b>
        <small className="block text-[11px] leading-snug text-muted-foreground">{n ? "Arraste para uma pessoa para atribuir." : "Sem turnos por atribuir. Largue aqui um turno para o deixar vago."}</small>
      </span>
    </div>
  );
}

const LINHA_VAGOS = { pessoa_id: null, nome: "Turnos vagos" } as const;
const fundoVagos = `repeating-linear-gradient(135deg, color-mix(in srgb, ${COR_VAGO} 7%, transparent) 0 8px, transparent 8px 16px)`;

function VistaSemana({ ctx, dias, pessoas, blocos, carga, mostrarVagos }: {
  ctx: Contexto; dias: readonly string[]; pessoas: readonly PessoaAgendaF4[]; blocos: readonly BlocoAgendaF4[]; carga: Map<string, Carga>;
  mostrarVagos: boolean;
}) {
  const porCelula = useMemo(() => {
    const m = new Map<string, BlocoAgendaF4[]>();
    for (const b of blocos) { const k = `${b.pessoa_id}|${b.dia}`; const l = m.get(k) ?? []; l.push(b); m.set(k, l); }
    for (const l of m.values()) l.sort(ordemBloco);
    return m;
  }, [blocos]);
  const segsPorDia = useMemo(() => new Map(dias.map((d) => [d, segmentosNoDia(blocos.filter((b) => !eTarefa(b)), d)])), [dias, blocos]);
  const totalDia = (d: string) => blocos.filter((b) => b.dia === d && b.pessoa_id !== null).length;
  const nVagos = blocos.filter((b) => b.pessoa_id === null).length;

  return (
    <div className="bmg-painel overflow-hidden">
      <div className="overflow-x-auto">
        <div role="table" aria-label={`Agenda de ${diaCurto(dias[0] ?? "")} a ${diaCurto(dias[6] ?? "")}`} className="grid min-w-[1180px]"
          style={{ gridTemplateColumns: "minmax(230px, 1.25fr) repeat(7, minmax(138px, 1fr))" }}>
          <div role="row" className="contents">
            <div role="columnheader" className="sticky left-0 top-0 z-20 border-b bg-card/95 px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground backdrop-blur" style={{ borderColor: "var(--bmg-line)" }}>
              Pessoa
            </div>
            {dias.map((d) => {
              const eHoje = d === ctx.hoje, n = totalDia(d);
              return (
                <div key={d} role="columnheader" aria-current={eHoje ? "date" : undefined}
                  className={cn("relative border-b border-l px-3 py-2.5", eHoje && "bg-[color:var(--bmg-linha-hover)]")} style={{ borderColor: "var(--bmg-line)" }}>
                  {eHoje ? <i className="absolute inset-x-0 top-0 h-[3px] bg-[color:var(--bmg-a)]" aria-hidden="true" /> : null}
                  <span className="flex items-baseline justify-between gap-2">
                    <b className={cn("bmg-num text-sm capitalize", eHoje ? "text-[color:var(--bmg-a-t)]" : "text-foreground")}>{cabecalhoDia(d)}{eHoje ? " · hoje" : ""}</b>
                    <small className="tabular-nums text-[11px] text-muted-foreground" aria-label={`${n} blocos`}>{n || ""}</small>
                  </span>
                </div>
              );
            })}
          </div>
          {mostrarVagos ? (
            <div role="row" className="contents" data-testid="agenda-linha-vagos">
              <div role="rowheader" className="sticky left-0 z-10 border-b-2 bg-card px-4 py-3" style={{ borderColor: COR_VAGO, backgroundImage: fundoVagos }}>
                <CabecalhoVagos n={nVagos} />
              </div>
              {dias.map((d) => (
                <CelulaSemana key={d} ctx={ctx} pessoa={LINHA_VAGOS} dia={d} blocos={porCelula.get(`null|${d}`) ?? []}
                  segs={(segsPorDia.get(d) ?? []).filter((s) => s.bloco.pessoa_id === null)} vagos />
              ))}
            </div>
          ) : null}
          {pessoas.map((p, i) => (
            <div key={p.pessoa_id} role="row" className="contents">
              <div role="rowheader" className="bmg-cascata sticky left-0 z-10 border-b bg-card px-4 py-3" style={{ borderColor: "var(--bmg-line)", ["--i" as string]: Math.min(i, 12) }}>
                <CabecalhoPessoa p={p} carga={somaCarga(carga, p.pessoa_id, dias)} />
              </div>
              {dias.map((d, k) => (
                <CelulaSemana key={d} ctx={ctx} pessoa={p} dia={d} blocos={porCelula.get(`${p.pessoa_id}|${d}`) ?? []}
                  minutos={carga.get(`${p.pessoa_id}|${d}`)?.minutos ?? 0} capacidade={p.minutos_dia?.[k] ?? null}
                  segs={(segsPorDia.get(d) ?? []).filter((s) => s.bloco.pessoa_id === p.pessoa_id)} />
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function CelulaSemana({ ctx, pessoa, dia, blocos, segs, vagos = false, minutos = 0, capacidade = null }: {
  ctx: Contexto; pessoa: { pessoa_id: string | null; nome: string }; dia: string; blocos: readonly BlocoAgendaF4[]; segs: readonly Segmento<BlocoAgendaF4>[];
  vagos?: boolean;
  /** As horas marcadas nesse dia e as do horário no RH (null = sem horário). */
  minutos?: number; capacidade?: number | null;
}) {
  const [aberta, setAberta] = useState(false);
  const a = ctx.arrasto;
  const valida = !a || validarLargada(a.bloco, { pessoa_id: pessoa.pessoa_id, dia }).ok;
  const origem = !!a && a.bloco.pessoa_id === pessoa.pessoa_id && a.bloco.dia === dia;
  const { setNodeRef, isOver } = useDroppable({
    id: `c|${pessoa.pessoa_id ?? "vago"}|${dia}`,
    data: { pessoa: pessoa.pessoa_id, dia, rotulo: `${pessoa.nome}, ${cabecalhoDia(dia)}` } satisfies DadosDestino,
    disabled: !valida,
  });
  // as tarefas com hora ficam nos chips (com o nome e a duração); a linha temporal é só dos turnos
  const semHora = blocos.filter((b) => !temHora(b) || eTarefa(b));
  const acima = minutos > 0 && capacidade !== null && minutos > capacidade;
  const LIMITE = 3;
  // 23/12: a que está em curso nunca fica escondida atrás do «+N mais»
  const emCurso = semHora.filter((b) => b.tempo);
  const visiveis = aberta ? semHora : [...emCurso, ...semHora.filter((b) => !b.tempo)].slice(0, Math.max(LIMITE, emCurso.length));
  const { faixa, total } = atribuirFaixas(segs);
  const eHoje = dia === ctx.hoje;
  const fantasma = a && isOver && valida && !origem ? a.bloco : null;
  const temSobreposto = segs.some((s) => ctx.sobrepostos.has(chaveBloco(s.bloco)));

  return (
    <div ref={setNodeRef} role="cell" aria-label={`${pessoa.nome}, ${cabecalhoDia(dia)}`}
      className={cn(
        "relative flex min-h-[86px] flex-col gap-1.5 border-b border-l p-1.5 transition-[background-color,opacity,box-shadow] duration-150",
        eHoje && "bg-[color:var(--bmg-linha-hover)]",
        a && !valida && "opacity-35 saturate-50",
        a && valida && !origem && "bg-[repeating-linear-gradient(135deg,transparent_0_6px,var(--bmg-linha-hover)_6px_12px)]",
        isOver && valida && !origem && "z-[1] bg-[color:var(--bmg-linha-hover)] shadow-[inset_0_0_0_2px_var(--bmg-a)]",
        temSobreposto && "shadow-[inset_3px_0_0_var(--bmg-bad)]",
        vagos && "border-b-2",
      )}
      style={{ borderColor: vagos ? COR_VAGO : "var(--bmg-line)", ...(vagos && !(isOver && valida) ? { backgroundImage: fundoVagos } : {}) }}>
      {visiveis.map((b) => (
        <BotaoBloco key={chaveBloco(b)} b={b} ctx={ctx}>
          <ChipBloco b={b} cor={corDe(b, ctx.empresaDe)} sobreposto={ctx.sobrepostos.has(chaveBloco(b))} />
        </BotaoBloco>
      ))}
      {semHora.length > Math.max(LIMITE, emCurso.length) ? (
        <button type="button" onClick={() => setAberta((v) => !v)} aria-expanded={aberta}
          className="self-start rounded-full px-2 py-0.5 text-[11px] font-semibold text-[color:var(--bmg-a-t)] hover:bg-[color:var(--bmg-linha-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--bmg-a)]">
          {aberta ? "Mostrar menos" : `+${semHora.length - Math.max(LIMITE, emCurso.length)} mais`}
        </button>
      ) : null}
      {fantasma ? <ChipBloco b={fantasma} cor={corDe(fantasma, ctx.empresaDe)} sobreposto={false} fantasma className="pointer-events-none" /> : null}
      {minutos ? (
        <span className={cn("mt-auto self-end text-[10.5px] tabular-nums", acima ? "font-bold text-[color:var(--bmg-bad)]" : "text-muted-foreground")}
          title={acima ? (capacidade ? "Acima do horário no RH" : "Dia de folga no RH") : "Horas marcadas neste dia"}>
          {capacidade ? textoHorasDe(minutos, capacidade) : `${duracaoTexto(minutos)}${acima ? " · folga" : ""}`}
        </span>
      ) : null}
      {segs.length ? (
        <div className="relative rounded-md bg-muted/40" style={{ height: total * 18 + 6, ...grelhaHoras(ctx.eixo) }} aria-label="Turnos por hora">
          {segs.map((s) => {
            const k = chaveBloco(s.bloco);
            const sob = ctx.sobrepostos.has(k);
            const cor = corDe(s.bloco, ctx.empresaDe);
            const esq = minParaPct(s.ini, ctx.eixo.ini, ctx.eixo.fim), dir = minParaPct(s.fim, ctx.eixo.ini, ctx.eixo.fim);
            return (
              <BotaoBloco key={`${k}|${s.deOntem ? "o" : "h"}`} b={s.bloco} ctx={ctx} desligado={s.deOntem}
                className="!absolute !w-auto"
                style={{ left: `${esq}%`, width: `max(${dir - esq}%, 6px)`, top: 3 + (faixa.get(s) ?? 0) * 18, height: 15 }}>
                <span className={cn("flex h-[15px] items-center overflow-hidden rounded-[5px] px-1 text-[9.5px] font-bold leading-none text-white",
                  s.deOntem && "opacity-60", sob && "ring-2 ring-[color:var(--bmg-bad)] ring-offset-1 ring-offset-card")}
                  style={{
                    background: s.bloco.atraso ? COR.atraso : cor,
                    borderTopLeftRadius: s.deOntem ? 0 : undefined, borderBottomLeftRadius: s.deOntem ? 0 : undefined,
                    borderTopRightRadius: s.continua ? 0 : undefined, borderBottomRightRadius: s.continua ? 0 : undefined,
                  }}>
                  <span className="truncate">{minParaHhmm(s.ini).slice(0, 2)}–{minParaHhmm(s.fim).slice(0, 2)}</span>
                  {sob ? <AlertTriangle className="ml-0.5 h-2.5 w-2.5 flex-none" aria-hidden="true" /> : null}
                </span>
              </BotaoBloco>
            );
          })}
          {eHoje && ctx.agoraMin >= ctx.eixo.ini && ctx.agoraMin <= ctx.eixo.fim ? (
            <i className="pointer-events-none absolute inset-y-0 w-[2px] rounded bg-[color:var(--bmg-bad)]" style={{ left: `${minParaPct(ctx.agoraMin, ctx.eixo.ini, ctx.eixo.fim)}%` }} aria-hidden="true" />
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ vista Dia ------------------------------------------------------------------ */

const ALTURA_FAIXA = 38;

function VistaDia({ ctx, dia, pessoas, blocos, segs, eixoRef, carga, mostrarVagos }: {
  ctx: Contexto; dia: string; pessoas: readonly PessoaAgendaF4[]; blocos: readonly BlocoAgendaF4[]; segs: readonly Segmento<BlocoAgendaF4>[];
  eixoRef: MutableRefObject<HTMLDivElement | null>; carga: Map<string, Carga>; mostrarVagos: boolean;
}) {
  const horas: number[] = [];
  for (let m = ctx.eixo.ini; m <= ctx.eixo.fim; m += 60) horas.push(m);
  const eHoje = dia === ctx.hoje;
  const agoraVisivel = eHoje && ctx.agoraMin >= ctx.eixo.ini && ctx.agoraMin <= ctx.eixo.fim;
  const semHora = useMemo(() => blocos.filter((b) => b.dia === dia && !temHora(b)).sort(ordemBloco), [blocos, dia]);
  const colunas = "minmax(220px, 250px) minmax(190px, 230px) minmax(720px, 1fr)";

  return (
    <div className="bmg-painel overflow-hidden">
      <div className="overflow-x-auto">
        <div role="table" aria-label={`Agenda de ${cabecalhoDia(dia)}, ${diaCurto(dia)}`} className="min-w-[1160px]">
          <div role="row" className="grid border-b" style={{ gridTemplateColumns: colunas, borderColor: "var(--bmg-line)" }}>
            <div role="columnheader" className="px-4 py-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Pessoa</div>
            <div role="columnheader" className="border-l px-3 py-3 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground" style={{ borderColor: "var(--bmg-line)" }}>
              <Sun className="mr-1 inline h-3.5 w-3.5 align-[-2px]" aria-hidden="true" />Durante o dia
            </div>
            <div role="columnheader" className="relative border-l" style={{ borderColor: "var(--bmg-line)" }}>
              <span className="sr-only">Horas, das {minParaHhmm(ctx.eixo.ini)} às {ctx.eixo.fim >= MIN_DIA ? "24:00" : minParaHhmm(ctx.eixo.fim)}</span>
              <div ref={eixoRef} className="relative mx-3 h-11" aria-hidden="true">
                {horas.map((m) => (
                  <span key={m} className="absolute bottom-2 -translate-x-1/2 text-[11px] font-semibold tabular-nums text-muted-foreground"
                    style={{ left: `${minParaPct(m, ctx.eixo.ini, ctx.eixo.fim)}%` }}>{m >= MIN_DIA ? "24h" : `${String(m / 60).padStart(2, "0")}h`}</span>
                ))}
                {agoraVisivel ? (
                  <span className="absolute top-1 -translate-x-1/2 rounded-full bg-[color:var(--bmg-bad)] px-1.5 py-px text-[10px] font-bold tabular-nums text-white shadow"
                    style={{ left: `${minParaPct(ctx.agoraMin, ctx.eixo.ini, ctx.eixo.fim)}%` }}>{minParaHhmm(ctx.agoraMin)}</span>
                ) : null}
              </div>
            </div>
          </div>
          {mostrarVagos ? (
            <LinhaDia ctx={ctx} pessoa={LINHA_VAGOS} dia={dia} colunas={colunas} indice={0} vagos
              cabecalho={<CabecalhoVagos n={blocos.filter((b) => b.pessoa_id === null && b.dia === dia).length} />}
              semHora={semHora.filter((b) => b.pessoa_id === null)} segs={segs.filter((s) => s.bloco.pessoa_id === null)} agoraVisivel={agoraVisivel} />
          ) : null}
          {pessoas.map((p, i) => (
            <LinhaDia key={p.pessoa_id} ctx={ctx} pessoa={p} dia={dia} colunas={colunas} indice={i}
              cabecalho={<CabecalhoPessoa p={p} carga={carga.get(`${p.pessoa_id}|${dia}`) ?? CARGA_VAZIA} dia={(new Date(`${dia}T12:00:00Z`).getUTCDay() + 6) % 7} />}
              semHora={semHora.filter((b) => b.pessoa_id === p.pessoa_id)} segs={segs.filter((s) => s.bloco.pessoa_id === p.pessoa_id)} agoraVisivel={agoraVisivel} />
          ))}
        </div>
      </div>
    </div>
  );
}

function LinhaDia({ ctx, pessoa, dia, colunas, indice, cabecalho, semHora, segs, agoraVisivel, vagos = false }: {
  ctx: Contexto; pessoa: { pessoa_id: string | null; nome: string }; dia: string; colunas: string; indice: number; cabecalho: ReactNode;
  semHora: readonly BlocoAgendaF4[]; segs: readonly Segmento<BlocoAgendaF4>[]; agoraVisivel: boolean; vagos?: boolean;
}) {
  const a = ctx.arrasto;
  const valida = !a || validarLargada(a.bloco, { pessoa_id: pessoa.pessoa_id, dia: a.bloco.dia }).ok;
  const { setNodeRef, isOver } = useDroppable({
    id: `l|${pessoa.pessoa_id ?? "vago"}`,
    data: { pessoa: pessoa.pessoa_id, dia, rotulo: pessoa.nome } satisfies DadosDestino,
    disabled: !valida,
  });
  // A pré-visualização: o turno a mexer, já com o snap, na linha por cima da qual está (ou na própria, ao esticar).
  const alvoAqui = !!a && !!ctx.previa?.intervalo && (a.modo === "mover" ? isOver && valida : a.bloco.pessoa_id === pessoa.pessoa_id);
  const fantasmaIntervalo = alvoAqui ? ctx.previa?.intervalo ?? null : null;
  const tiraHora = !!ctx.previa?.alt.semHora;
  const fantasmaSemHora = !!a && a.modo === "mover" && isOver && valida && !ctx.previa?.intervalo && (tiraHora || (!temHora(a.bloco) && a.bloco.pessoa_id !== pessoa.pessoa_id)) ? a.bloco : null;
  // uma tarefa curta ocupa o espaço do seu rótulo, para não ficar por baixo da seguinte
  const { faixa, total } = useMemo(() => {
    const m = segs.map((s) => ({ s, ini: s.ini, fim: eTarefa(s.bloco) ? Math.max(s.fim, s.ini + ctx.minRotulo) : s.fim }));
    const r = atribuirFaixas(m);
    return { total: r.total, faixa: new Map(m.map((x) => [x.s, r.faixa.get(x) ?? 0])) };
  }, [segs, ctx.minRotulo]);
  const daPropria = !!a && a.bloco.pessoa_id === pessoa.pessoa_id;
  const segPropria = daPropria ? segs.find((s) => chaveBloco(s.bloco) === a.chave && !s.deOntem) : undefined;
  // Na própria linha o fantasma fica na faixa do turno; noutra pessoa abre uma faixa nova por baixo.
  const faixaFantasma = segPropria ? faixa.get(segPropria) ?? 0 : segs.length ? total : 0;
  const linhas = Math.max(1, total + (fantasmaIntervalo && !segPropria ? 1 : 0));
  const altura = Math.max(64, linhas * ALTURA_FAIXA + 14);

  return (
    <div ref={setNodeRef} role="row" aria-label={pessoa.nome}
      className={cn(
        "bmg-cascata grid border-b transition-[background-color,opacity,box-shadow] duration-150",
        a && !valida && "opacity-35 saturate-50",
        isOver && valida && "bg-[color:var(--bmg-linha-hover)] shadow-[inset_0_0_0_2px_var(--bmg-a)]",
        vagos && "border-b-2",
      )}
      style={{
        gridTemplateColumns: colunas, borderColor: vagos ? COR_VAGO : "var(--bmg-line)", ["--i" as string]: Math.min(indice, 12),
        ...(vagos && !(isOver && valida) ? { backgroundImage: fundoVagos } : {}),
      }}
      data-testid={vagos ? "agenda-linha-vagos" : undefined}>
      <div role="rowheader" className="px-4 py-3">{cabecalho}</div>
      <div role="cell" className="flex flex-col gap-1.5 border-l p-2" style={{ borderColor: "var(--bmg-line)" }} aria-label={`Durante o dia, ${pessoa.nome}`}>
        {semHora.map((b) => (
          <BotaoBloco key={chaveBloco(b)} b={b} ctx={ctx}><ChipBloco b={b} cor={corDe(b, ctx.empresaDe)} sobreposto={false} /></BotaoBloco>
        ))}
        {fantasmaSemHora ? <ChipBloco b={fantasmaSemHora} cor={corDe(fantasmaSemHora, ctx.empresaDe)} sobreposto={false} fantasma className="pointer-events-none" /> : null}
        {!semHora.length && !fantasmaSemHora ? <span className="px-1 py-1 text-[11px] text-muted-foreground/70">—</span> : null}
      </div>
      <div role="cell" className="relative border-l" style={{ borderColor: "var(--bmg-line)" }} aria-label={`Horas de ${pessoa.nome}`}>
        <div className="relative mx-3 my-[7px]" style={{ height: altura - 14, ...grelhaHoras(ctx.eixo) }}>
          {segs.map((s) => (
            <BarraHoras key={`${chaveBloco(s.bloco)}|${s.deOntem ? "o" : "h"}`} ctx={ctx} s={s} faixa={faixa.get(s) ?? 0} />
          ))}
          {fantasmaIntervalo && a ? (
            <Fantasma ctx={ctx} b={a.bloco} i={fantasmaIntervalo} faixa={faixaFantasma} />
          ) : null}
          {agoraVisivel ? (
            <i className="pointer-events-none absolute -inset-y-[7px] z-[3] w-[2px] bg-[color:var(--bmg-bad)] shadow-[0_0_0_3px_color-mix(in_srgb,var(--bmg-bad)_15%,transparent)]"
              style={{ left: `${minParaPct(ctx.agoraMin, ctx.eixo.ini, ctx.eixo.fim)}%` }} aria-hidden="true" />
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** A pré-visualização do bloco durante o arrasto (com as horas e a duração; vermelha se se sobrepuser). */
function Fantasma({ ctx, b, i, faixa }: { ctx: Contexto; b: BlocoAgendaF4; i: Intervalo; faixa: number }) {
  const fim = Math.min(i.fim, MIN_DIA);
  const esq = minParaPct(i.ini, ctx.eixo.ini, ctx.eixo.fim), dir = minParaPct(fim, ctx.eixo.ini, ctx.eixo.fim);
  const mau = ctx.previaSobrepoe;
  return (
    <div className={cn("pointer-events-none absolute z-[4] flex items-center gap-1.5 rounded-[10px] border-2 border-dashed px-2 text-[11px] font-bold shadow-[var(--bmg-sh-2)]",
      mau ? "border-[color:var(--bmg-bad)] text-[color:var(--bmg-bad)]" : "border-[color:var(--bmg-a)] text-[color:var(--bmg-a-t)]")}
      style={{
        left: `${esq}%`, width: `max(${dir - esq}%, ${eTarefa(b) ? 150 : 28}px)`, top: faixa * ALTURA_FAIXA, height: ALTURA_FAIXA - 6,
        background: mau ? "color-mix(in srgb, var(--bmg-bad) 12%, hsl(var(--card)))" : "color-mix(in srgb, var(--bmg-a) 12%, hsl(var(--card)))",
      }}
      aria-hidden="true">
      <Clock3 className="h-3.5 w-3.5 flex-none" />
      <span className="truncate tabular-nums">{minParaHhmm(i.ini)}–{minParaHhmm(i.fim)} · {semDuracao(b) ? "falta a duração" : duracaoTexto(i.fim - i.ini)}{i.fim > MIN_DIA ? " · até amanhã" : ""}{mau ? " · sobrepõe-se" : ""}</span>
      <span className="sr-only">{b.titulo}</span>
    </div>
  );
}

/** Pega de esticar/encolher (só rato; no teclado usa-se o painel). */
function Pega({ b, modo }: { b: BlocoAgendaF4; modo: "inicio" | "fim" }) {
  const { setNodeRef, listeners, pode } = useArrastavel(b, modo);
  if (!pode) return null;
  return (
    <span ref={setNodeRef} {...listeners} aria-hidden="true"
      className={cn("absolute inset-y-0 z-[2] flex w-2.5 cursor-ew-resize touch-none items-center justify-center opacity-0 transition-opacity group-hover/barra:opacity-100",
        modo === "inicio" ? "left-0" : "right-0")}>
      <i className="h-4 w-[3px] rounded-full bg-white/90 shadow" />
    </span>
  );
}

/** Um turno ou uma tarefa na linha das horas. */
function BarraHoras(p: { ctx: Contexto; s: Segmento<BlocoAgendaF4>; faixa: number }) {
  return eTarefa(p.s.bloco) ? <BarraTarefa {...p} /> : <BarraTurno {...p} />;
}

/** Uma tarefa com hora: a barra cheia mede a duração; o nome cabe sempre, mesmo numa tarefa de 15 minutos. */
function BarraTarefa({ ctx, s, faixa }: { ctx: Contexto; s: Segmento<BlocoAgendaF4>; faixa: number }) {
  const b = s.bloco, k = chaveBloco(b), sob = ctx.sobrepostos.has(k);
  const cor = b.atraso ? COR.atraso : corDe(b, ctx.empresaDe);
  const esq = minParaPct(s.ini, ctx.eixo.ini, ctx.eixo.fim), dir = minParaPct(s.fim, ctx.eixo.ini, ctx.eixo.fim);
  const Icone = ICONE[b.tipo];
  return (
    <div className={cn("group/barra absolute transition-opacity", ctx.arrasto?.chave === k && "opacity-30")}
      style={{ left: `${esq}%`, width: `max(${dir - esq}%, 8px)`, top: faixa * ALTURA_FAIXA, height: ALTURA_FAIXA - 6 }}>
      <BotaoBloco b={b} ctx={ctx} desligado={s.deOntem} className="h-full">
        <span className={cn("absolute inset-y-0 left-0 flex min-w-full items-center gap-1.5 overflow-hidden rounded-[9px] border bg-card pl-2 pr-2", sob && "ring-2 ring-[color:var(--bmg-bad)]")}
          style={{ width: `max(100%, ${LARGURA_ROTULO - 6}px)`, borderColor: cor, background: `color-mix(in srgb, ${cor} 10%, hsl(var(--card)))` }}>
          {sob ? <AlertTriangle className="h-3.5 w-3.5 flex-none text-[color:var(--bmg-bad)]" aria-hidden="true" /> : <Icone className="h-3.5 w-3.5 flex-none" style={{ color: cor }} aria-hidden="true" />}
          <span className="min-w-0 flex-1 leading-tight">
            <b className="block truncate text-[11.5px]">{b.titulo}</b>
            {b.tempo ? <TempoNoChip b={b} className="block text-[10px]" /> : <span className="block truncate text-[10px] tabular-nums text-muted-foreground">{horasTexto(b)} · {b.duracao_min ? duracaoTexto(b.duracao_min) : ""}{b.edificio_nome ? ` · ${b.edificio_nome}` : ""}</span>}
          </span>
          {b.validacao ? <IconeValidacao v={b.validacao} tamanho={15} /> : null}
        </span>
        <i className="absolute inset-x-0 bottom-0 h-[4px] rounded-full" style={{ background: cor }} aria-hidden="true" />
      </BotaoBloco>
      {!s.deOntem ? <><Pega b={b} modo="inicio" />{!s.continua ? <Pega b={b} modo="fim" /> : null}</> : null}
    </div>
  );
}

function BarraTurno({ ctx, s, faixa }: { ctx: Contexto; s: Segmento<BlocoAgendaF4>; faixa: number }) {
  const b = s.bloco;
  const k = chaveBloco(b);
  const sob = ctx.sobrepostos.has(k);
  const cor = corDe(b, ctx.empresaDe);
  const esq = minParaPct(s.ini, ctx.eixo.ini, ctx.eixo.fim), dir = minParaPct(s.fim, ctx.eixo.ini, ctx.eixo.fim);
  const i = intervaloBloco(b);
  const aMexer = ctx.arrasto?.chave === k;
  const Icone = ICONE[b.tipo];
  return (
    <div className={cn("group/barra absolute transition-opacity", aMexer && "opacity-30")}
      style={{ left: `${esq}%`, width: `max(${dir - esq}%, 22px)`, top: faixa * ALTURA_FAIXA, height: ALTURA_FAIXA - 6 }}>
      <BotaoBloco b={b} ctx={ctx} desligado={s.deOntem} className="h-full">
        <span className={cn("flex h-full items-center gap-1.5 overflow-hidden rounded-[10px] px-2 text-white shadow-[var(--bmg-sh-1)]",
          sob && "ring-2 ring-[color:var(--bmg-bad)] ring-offset-2 ring-offset-card", s.deOntem && "opacity-65",
          b.pessoa_id === null && "outline-dashed outline-2 outline-offset-[-3px] outline-white/80")}
          style={{
            // um só sítio para o fundo: um backgroundImage vazio ao lado apagava a cor da barra
            background: `${sob ? "repeating-linear-gradient(135deg, rgba(255,255,255,0.18) 0 6px, transparent 6px 12px), " : ""}linear-gradient(180deg, color-mix(in srgb, ${b.atraso ? COR.atraso : cor} 88%, white), ${b.atraso ? COR.atraso : cor})`,
            borderTopLeftRadius: s.deOntem ? 2 : undefined, borderBottomLeftRadius: s.deOntem ? 2 : undefined,
            borderTopRightRadius: s.continua ? 2 : undefined, borderBottomRightRadius: s.continua ? 2 : undefined,
          }}>
          {sob ? <AlertTriangle className="h-3.5 w-3.5 flex-none" aria-hidden="true" /> : <Icone className="h-3.5 w-3.5 flex-none opacity-85" aria-hidden="true" />}
          <span className="min-w-0 flex-1 leading-tight">
            <b className="block truncate text-[11.5px]">{b.titulo}</b>
            <span className="block truncate text-[10px] opacity-85 tabular-nums">
              {i ? `${minParaHhmm(i.ini)}–${minParaHhmm(i.fim)}` : ""}{s.continua ? " → amanhã" : ""}{s.deOntem ? " · desde ontem" : ""}{b.edificio_nome ? ` · ${b.edificio_nome}` : ""}
            </span>
          </span>
          {b.ajustado ? <i className="h-1.5 w-1.5 flex-none rounded-full bg-white" title="Ajustado só neste dia" aria-hidden="true" /> : null}
          {b.validacao ? <IconeValidacao v={b.validacao} tamanho={15} /> : null}
        </span>
      </BotaoBloco>
      {!s.deOntem ? <><Pega b={b} modo="inicio" />{!s.continua ? <Pega b={b} modo="fim" /> : null}</> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ painel lateral ------------------------------------------------------------------ */

function PainelBloco({ bloco, proposta, pessoas, sobreposto, aoFechar, aoGuardar }: {
  bloco: BlocoAgendaF4 | null; proposta: Alteracao | null; pessoas: readonly PessoaAgendaF4[]; sobreposto: boolean; aoFechar: () => void; aoGuardar: (b: BlocoAgendaF4, alt: Alteracao) => void;
}) {
  return (
    <Sheet open={!!bloco} onOpenChange={(o) => { if (!o) aoFechar(); }}>
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-md">
        {bloco ? <ConteudoPainel key={chaveBloco(bloco)} b={bloco} proposta={proposta} pessoas={pessoas} sobreposto={sobreposto} aoGuardar={aoGuardar} /> : null}
      </SheetContent>
    </Sheet>
  );
}

function ConteudoPainel({ b, proposta, pessoas, sobreposto, aoGuardar }: {
  b: BlocoAgendaF4; proposta: Alteracao | null; pessoas: readonly PessoaAgendaF4[]; sobreposto: boolean; aoGuardar: (b: BlocoAgendaF4, alt: Alteracao) => void;
}) {
  const e = edicaoBloco(b);
  const [dia, setDia] = useState(b.dia);
  const [pessoa, setPessoa] = useState(proposta?.pessoa ?? b.pessoa_id ?? "");
  const [hi, setHi] = useState(proposta?.horaInicio ?? b.hora_inicio ?? "");
  const tarefa = eTarefa(b);
  const [duracao, setDuracao] = useState<number | null>(b.duracao_min ?? null);
  const [hf, setHf] = useState(b.hora_fim ?? "");
  const i = intervaloBloco(b);
  const p = pessoas.find((x) => x.pessoa_id === b.pessoa_id);
  const destino = destinoBloco(b);
  const Icone = ICONE[b.tipo];
  const vagar = pessoa === "" && b.pessoa_id !== null;
  // numa tarefa escreve-se a hora de início e a duração; o fim sai daí
  const hora = hi.slice(0, 5);
  const fimTarefa = tarefa && hora && duracao ? minParaHhmm((intervaloBloco({ hora_inicio: hora, hora_fim: hora })?.ini ?? 0) + duracao) : null;
  const alt: Alteracao = {
    dia, pessoa: pessoa || null, vagar,
    ...(!e.horas ? {} : !tarefa ? { horaInicio: hora || null, horaFim: hf ? hf.slice(0, 5) : null }
      : hora ? { horaInicio: hora, horaFim: fimTarefa, ...(temHora(b) ? {} : { duracao }) }
        : { semHora: temHora(b), duracao: duracao ?? 0 }),
  };
  const erroTempo = tarefa && e.horas ? erroDuracao(duracao, !!hora) : undefined;
  const mudou = !!criarMovimento(b, alt, "dia");
  const fixoTipo = b.tipo === "prazo_fm" || b.tipo === "contrato";

  return (
    <div className="bmg-mod space-y-6">
      <SheetHeader className="space-y-2 text-left">
        <span className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          <span className="grid h-7 w-7 place-items-center rounded-lg bg-[color:var(--bmg-linha-hover)] text-[color:var(--bmg-a-t)]"><Icone className="h-4 w-4" aria-hidden="true" /></span>
          {ROTULO_TIPO_BLOCO[b.tipo]}
          {b.serie ? <span className="rounded-full border px-2 py-px text-[10px] normal-case tracking-normal"><Repeat className="mr-1 inline h-3 w-3" aria-hidden="true" />série</span> : null}
        </span>
        <SheetTitle className="text-xl leading-snug">{b.titulo}</SheetTitle>
        <SheetDescription>{[b.edificio_nome, b.espaco, b.detalhe && b.detalhe !== "em atraso" ? b.detalhe : null].filter(Boolean).join(" · ") || "Sem edifício"}</SheetDescription>
        <div className="flex flex-wrap gap-1.5">
          {b.atraso ? <span className="rounded-full px-2 py-0.5 text-xs font-semibold" style={{ background: "var(--bmg-quente-f)", color: "var(--bmg-warn)" }}>Em atraso</span> : null}
          {sobreposto ? <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold text-[color:var(--bmg-bad)] ring-1 ring-[color:var(--bmg-bad)]"><AlertTriangle className="h-3 w-3" aria-hidden="true" />{tarefa ? "Sobrepõe-se a outra tarefa" : "Sobrepõe-se a outro turno"}</span> : null}
          {b.prioridade ? <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold" style={b.prioridade === "alta" ? { color: "var(--bmg-bad)" } : undefined}>Prioridade {ROTULO_PRIORIDADE[b.prioridade].toLowerCase()}</span> : null}
          {b.ajustado ? <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold">Ajustado só neste dia</span> : null}
          <SeloValidacao v={b.validacao} />
        </div>
      </SheetHeader>

      <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-2.5 rounded-[var(--bmg-r-card)] border p-4 text-sm" style={{ borderColor: "var(--bmg-line)" }}>
        <dt className="text-muted-foreground">Pessoa</dt>
        <dd className="flex min-w-0 items-center gap-2">
          {p ? <><Avatar nome={p.nome} empresa={p.empresa} tamanho={22} /><span className="truncate">{p.nome}</span><ChipEmpresa nome={p.empresa} className="ml-auto" /></>
            : b.pessoa_id === null ? <span className="inline-flex items-center gap-1.5 rounded-full border border-dashed px-2 py-0.5 text-xs font-semibold" style={{ borderColor: COR_VAGO, color: COR_VAGO }}><UserX className="h-3.5 w-3.5" aria-hidden="true" />Vago, por atribuir</span>
            : "—"}
        </dd>
        <dt className="text-muted-foreground">Dia</dt>
        <dd>{cabecalhoDia(b.dia)}, {diaCurto(b.dia)}{b.ajustado && b.dia_original && b.dia_original !== b.dia ? <small className="block text-muted-foreground">No plano: {cabecalhoDia(b.dia_original)}, {diaCurto(b.dia_original)}</small> : null}</dd>
        <dt className="text-muted-foreground">Horas</dt>
        <dd className="tabular-nums">{i ? <>{minParaHhmm(i.ini)}–{minParaHhmm(i.fim)} · {duracaoTexto(i.fim - i.ini)}{i.fim > MIN_DIA ? <small className="block text-muted-foreground">Termina no dia seguinte</small> : null}</> : tarefa ? <>Durante o dia · {semDuracao(b) ? <span className="text-muted-foreground">sem duração</span> : duracaoTexto(b.duracao_min!)}</> : "Durante o dia"}</dd>
      </dl>

      <DetalheTarefa b={b} previsto={duracao} aoUsar={e.horas ? setDuracao : undefined} />

      <section aria-labelledby="mudar-bloco" className="space-y-3">
        <h3 id="mudar-bloco" className="text-sm font-semibold">Mudar na agenda</h3>
        {!arrastavel(b) ? (
          <p className="flex items-start gap-2 rounded-xl bg-muted/60 p-3 text-sm text-muted-foreground">
            <Lock className="mt-0.5 h-4 w-4 flex-none" aria-hidden="true" />
            {fixoTipo ? TEXTO_RECUSA.fixo : "Sem permissão para mudar este bloco na agenda."}
          </p>
        ) : proposta && !b.duracao_min ? (
          <p className="rounded-xl p-3 text-sm font-medium" style={{ background: "var(--bmg-quente-f)" }} role="status">Falta dizer quanto demora para marcar às {proposta.horaInicio}.</p>
        ) : null}
        <div className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="bloco-dia">Dia</Label>
            <Input id="bloco-dia" type="date" value={dia} onChange={(ev) => setDia(ev.target.value || b.dia)} disabled={!e.dia} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="bloco-pessoa">Pessoa</Label>
            <NativeSelect id="bloco-pessoa" value={pessoa} onValueChange={setPessoa} disabled={!e.pessoa}
              options={[
                ...(podeFicarVago(b) || b.pessoa_id === null ? [{ value: "", label: b.pessoa_id === null ? "Vago (sem pessoa)" : "Deixar vago" }] : []),
                ...pessoas.map((x) => ({ value: x.pessoa_id, label: [x.nome, x.empresa].filter(Boolean).join(" · ") })),
              ]} />
            {vagar ? <p className="text-xs text-muted-foreground">O turno fica sem pessoa: aparece em «Turnos vagos» e em Equipas › Por atribuir.</p> : null}
          </div>
          {tarefa ? (
            <>
              <CampoDuracao valor={duracao} aoMudar={setDuracao} desativado={!e.horas} erro={mudou || proposta ? erroTempo : undefined}
                ajuda={b.serie ? "A duração vale para toda a série, a não ser que mude as horas só de um dia." : undefined} />
              <div className="grid gap-1.5">
                <Label htmlFor="bloco-hi">Hora marcada</Label>
                <div className="flex items-center gap-2">
                  <Input id="bloco-hi" type="time" step={PASSO_MIN * 60} value={hi} onChange={(ev) => setHi(ev.target.value)} disabled={!e.horas} className="w-36" />
                  {fimTarefa ? <span className="text-sm tabular-nums text-muted-foreground">até às {fimTarefa}</span> : null}
                  {hi && e.horas ? <Button type="button" variant="ghost" size="sm" onClick={() => setHi("")}>Tirar a hora</Button> : null}
                </div>
                {!hi ? <p className="text-xs text-muted-foreground">Sem hora, fica em «Durante o dia».</p> : null}
              </div>
            </>
          ) : temHora(b) ? (
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1.5">
                <Label htmlFor="bloco-hi">Início</Label>
                <Input id="bloco-hi" type="time" step={PASSO_MIN * 60} value={hi} onChange={(ev) => setHi(ev.target.value)} disabled={!e.horas} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="bloco-hf">Fim</Label>
                <Input id="bloco-hf" type="time" step={PASSO_MIN * 60} value={hf} onChange={(ev) => setHf(ev.target.value)} disabled={!e.horas} />
              </div>
              <p className="col-span-2 -mt-1 text-xs text-muted-foreground">Se o fim for antes do início, o turno termina no dia seguinte.</p>
            </div>
          ) : null}
        </div>
        {arrastavel(b) ? (
          <Button type="button" className="w-full" disabled={!mudou || !!erroTempo} onClick={() => aoGuardar(b, alt)}>
            {b.serie ? "Guardar…" : "Guardar"}
          </Button>
        ) : null}
      </section>

      {destino ? (
        <Button asChild variant="outline" className="w-full">
          <Link to={destino}><ExternalLink className="mr-2 h-4 w-4" aria-hidden="true" />Abrir origem</Link>
        </Button>
      ) : null}
    </div>
  );
}
