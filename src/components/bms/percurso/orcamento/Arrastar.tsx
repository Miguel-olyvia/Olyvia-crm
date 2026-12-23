// Arrastar para ordenar: com o rato, com o dedo e com o teclado (espaço agarra, setas movem, espaço larga). Só a pega agarra, para se poder
// rolar a página com o dedo por cima do resto.
import { createContext, useContext, type CSSProperties, type ReactNode } from "react";
import { GripVertical } from "lucide-react";
import { DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { cn } from "@/lib/utils";
import { mover } from "./contas";

type Pega = Pick<ReturnType<typeof useSortable>, "attributes" | "listeners" | "setActivatorNodeRef">;
const ContextoPega = createContext<Pega | null>(null);

export function Ordenavel({ ids, nomes, aoOrdenar, children }: { ids: readonly string[]; /** Como se chama cada um, para quem ouve o ecrã. */ nomes: (id: string) => string; aoOrdenar: (ids: string[]) => void; children: ReactNode }) {
  const sensores = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates, scrollBehavior: "auto" }));
  const lugar = (id: unknown) => ids.indexOf(String(id)) + 1;
  function largar(e: DragEndEvent) {
    const de = ids.indexOf(String(e.active.id)), para = e.over ? ids.indexOf(String(e.over.id)) : -1;
    if (de >= 0 && para >= 0 && de !== para) aoOrdenar(mover(ids, de, para));
  }
  return (
    <DndContext
      sensors={sensores} collisionDetection={closestCenter} onDragEnd={largar}
      accessibility={{
        screenReaderInstructions: { draggable: "Para mudar de sítio, carregue em espaço, use as setas para cima e para baixo e volte a carregar em espaço. Escape cancela." },
        announcements: {
          onDragStart: ({ active }) => `Agarrou ${nomes(String(active.id))}, lugar ${lugar(active.id)} de ${ids.length}.`,
          onDragOver: ({ active, over }) => (over ? `${nomes(String(active.id))} fica no lugar ${lugar(over.id)}.` : undefined),
          onDragEnd: ({ active, over }) => (over ? `${nomes(String(active.id))} ficou no lugar ${lugar(over.id)}.` : `${nomes(String(active.id))} ficou onde estava.`),
          onDragCancel: ({ active }) => `${nomes(String(active.id))} ficou onde estava.`,
        },
      }}
    >
      <SortableContext items={[...ids]} strategy={verticalListSortingStrategy}>{children}</SortableContext>
    </DndContext>
  );
}

export function Peca({ id, children, className, como: Como = "li" }: { id: string; children: ReactNode; className?: string; como?: "li" | "div" }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id });
  const estilo: CSSProperties = { transform: transform ? `translate3d(${transform.x}px, ${transform.y}px, 0)` : undefined, transition };
  return (
    <ContextoPega.Provider value={{ attributes, listeners, setActivatorNodeRef }}>
      <Como ref={setNodeRef as never} style={estilo} className={cn("relative", isDragging && "z-20 opacity-95 [&>*]:shadow-lg", className)}>{children}</Como>
    </ContextoPega.Provider>
  );
}

/** Está-se a arrastar com o teclado: Escape larga a peça, não fecha a janela. */
// eslint-disable-next-line react-refresh/only-export-components
export const aArrastar = (): boolean => !!document.querySelector("[data-pega][aria-pressed=true]");

/** A pega da peça onde está. */
export function PegaArrastar({ nome, className }: { nome: string; className?: string }) {
  const p = useContext(ContextoPega);
  if (!p) return null;
  return (
    <button
      type="button" ref={p.setActivatorNodeRef} {...p.attributes} {...p.listeners} aria-label={`Mudar de sítio: ${nome}`} title="Arrastar para mudar de sítio"
      data-pega=""
      className={cn("grid h-11 w-9 shrink-0 cursor-grab touch-none place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground active:cursor-grabbing", className)}
    >
      <GripVertical className="h-5 w-5" aria-hidden="true" />
    </button>
  );
}
