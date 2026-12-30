// O arrastar da Agenda: agarra-se um cartão com o rato (ou com o dedo, a carregar um instante) e larga-se noutro técnico ou noutro dia.
// As casas onde cabe acendem-se, as outras apagam-se e dizem porquê. Quem não arrasta toca no cartão: o painel faz o mesmo.
import { createContext, useContext, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { DndContext, DragOverlay, MouseSensor, TouchSensor, pointerWithin, useDraggable, useDroppable, useSensor, useSensors, type CollisionDetection } from "@dnd-kit/core";
import { toast } from "@/hooks/use-toast";
import type { Tarefa } from "@/lib/bms/tiposOperacao";
import { cn } from "@/lib/utils";
import { diaLisboa, horaLisboa, minutosLisboa, podeMudarTecnico, tituloDia } from "../tarefas/regrasTarefas";
import { CLASSES_ESTADO, HORA_FIM, HORA_INICIO, LINHA_POR_ATRIBUIR } from "./regrasAgendaBms";
import { minutosAoArrastar, mudancaAoLargar, porqueNao, tituloSemNumero, type Mudanca, type Sabe } from "./regrasTrabalhos";

interface Palco { ativas: Tarefa[] | null; minutos: number | undefined; sabe: Sabe; ligado: boolean }
const Contexto = createContext<Palco | null>(null);
const ALTURA_CABECALHO = 44;
const comoHora = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;

export function PalcoAgenda({ sabe, ligado, caixa, dia, nomeLinha, aoMudar, children }: {
  sabe: Sabe; /** Só a BMG Services arrasta. */ ligado: boolean; /** A caixa que rola: fora dela não se larga nada. */ caixa: RefObject<HTMLDivElement>;
  /** Na vista do dia, arrastar para o lado muda a hora. */ dia?: string; nomeLinha: (id: string) => string; aoMudar: (m: Mudanca, tarefas: Tarefa[]) => void; children: ReactNode;
}) {
  const [ativas, setAtivas] = useState<Tarefa[] | null>(null), [minutos, setMinutos] = useState<number>(), [sobre, setSobre] = useState<{ linha: string; dia: string } | null>(null), px = useRef(0);
  const sensores = useSensors(useSensor(MouseSensor, { activationConstraint: { distance: 6 } }), useSensor(TouchSensor, { activationConstraint: { delay: 280, tolerance: 8 } }));
  // só conta o que se vê: as linhas escondidas por baixo do cabeçalho, ou fora da caixa, não recebem nada; a linha «Por atribuir» está por cima
  const colisao: CollisionDetection = (a) => {
    const r = caixa.current?.getBoundingClientRect(), p = a.pointerCoordinates;
    if (!r || !p || p.x < r.left || p.x > r.right || p.y < r.top + ALTURA_CABECALHO || p.y > r.bottom) return [];
    const c = pointerWithin(a), cima = c.filter((x) => String(x.id).startsWith(LINHA_POR_ATRIBUIR));
    return cima.length ? cima : c;
  };
  const parar = () => { setAtivas(null); setSobre(null); setMinutos(undefined); };
  const palco = useMemo(() => ({ ativas, minutos, sabe, ligado }), [ativas, minutos, sabe, ligado]);
  const t = ativas?.[0], alvo = sobre ? { ...sobre, minutos } : null, motivo = ativas && alvo ? porqueNao(ativas, alvo, sabe) : null, muda = ativas && alvo ? mudancaAoLargar(ativas, alvo) : null;
  return (
    <DndContext
      sensors={sensores} collisionDetection={colisao} autoScroll={{ canScroll: (el) => el === caixa.current || el === document.scrollingElement }} accessibility={{ announcements: { onDragStart: () => undefined, onDragOver: () => undefined, onDragEnd: () => undefined, onDragCancel: () => undefined }, screenReaderInstructions: { draggable: "" } }}
      onDragStart={(e) => {
        const l = (e.active.data.current?.tarefas ?? []) as Tarefa[];
        px.current = dia ? (caixa.current?.querySelector("[data-regua]")?.getBoundingClientRect().width ?? 0) / ((HORA_FIM - HORA_INICIO) * 60) : 0;
        setAtivas(l); setMinutos(dia && l[0] ? minutosLisboa(l[0].inicio_previsto) : undefined);
      }}
      onDragMove={(e) => { if (dia && t) setMinutos(minutosAoArrastar(t, e.delta.x, px.current)); }}
      onDragOver={(e) => setSobre((e.over?.data.current as { linha: string; dia: string } | undefined) ?? null)}
      onDragCancel={parar}
      onDragEnd={(e) => {
        const l = ativas, d = e.over?.data.current as { linha: string; dia: string } | undefined;
        parar();
        if (!l?.length || !d) return;
        const a = { ...d, minutos: dia ? minutosAoArrastar(l[0]!, e.delta.x, px.current) : undefined }, m = mudancaAoLargar(l, a), nao = porqueNao(l, a, sabe);
        if (nao) return void toast({ title: "Não dá para pôr aqui", description: nao });
        if (m) aoMudar(m, l);
      }}
    >
      <Contexto.Provider value={palco}>{children}</Contexto.Provider>
      {createPortal(
        <DragOverlay zIndex={800} dropAnimation={null}>
          {t ? (
            <div className="pointer-events-none w-52 cursor-grabbing">
              <div className={cn("-rotate-2 rounded-2xl px-3 py-2 text-xs shadow-lg", CLASSES_ESTADO[t.estado])}>
                <span className="block font-semibold">{horaLisboa(t.inicio_previsto)}</span>
                <span className="block truncate">{tituloSemNumero(t.titulo)}</span>
              </div>
              {alvo && (motivo || muda) ? (
                <p className={cn("bms-linha mt-2 w-fit max-w-full rounded-2xl px-3 py-1.5 text-xs font-bold shadow-lg", motivo ? "bg-destructive text-destructive-foreground" : "bg-foreground text-background")}>
                  {motivo ?? [nomeLinha(alvo.linha), alvo.dia !== diaLisboa(t.inicio_previsto) ? tituloDia(alvo.dia, sabe.hoje) : null, minutos != null && minutos !== minutosLisboa(t.inicio_previsto) ? comoHora(minutos) : null].filter(Boolean).join(" · ")}
                </p>
              ) : null}
            </div>
          ) : null}
        </DragOverlay>, document.body)}
    </DndContext>
  );
}

/** Uma casa da agenda (técnico e dia). */
export function useCasa(linha: string, dia: string) {
  const p = useContext(Contexto), { setNodeRef, isOver } = useDroppable({ id: `${linha}|${dia}`, data: { linha, dia }, disabled: !p?.ligado }), { ativas, minutos, sabe } = p ?? {};
  const pode = useMemo(() => (ativas && sabe ? porqueNao(ativas, { linha, dia, minutos }, sabe) === null : null), [ativas, minutos, sabe, linha, dia]);
  return { setNodeRef, classe: pode == null ? "" : pode ? cn("transition-colors", isOver ? "!bg-[hsl(var(--bms-menta))] ring-[3px] ring-inset ring-primary" : "!bg-[color-mix(in_srgb,hsl(var(--bms-menta))_45%,hsl(var(--card)))]") : cn("transition-opacity", isOver ? "!bg-destructive/10" : "opacity-45") };
}

/** Um cartão que se pode agarrar. Tocar abre a tarefa. */
export function useCartao(id: string, tarefas: Tarefa[]) {
  const p = useContext(Contexto), pode = !!p?.ligado && !!tarefas[0] && podeMudarTecnico(tarefas[0]);
  const { setNodeRef, listeners, isDragging } = useDraggable({ id, data: { tarefas }, disabled: !pode });
  return { ref: setNodeRef, ouvir: pode ? listeners : undefined, classe: cn(pode && "cursor-grab", isDragging && "opacity-35") };
}
