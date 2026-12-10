// 10/12/2026 (Rúben: «eu podia simplesmente clicar nas tags dos materiais e mudar para outra, por vezes eu já tenho o material mas o
// sistema ainda está atrasado porque alguém não atualizou. O gestor não pode ficar dependente disto»).
// A etiqueta de estado do separador Materiais (um material, uma saída para a obra, um equipamento) que se abre num menu pequeno com os
// estados possíveis. Um estado pode pedir a data (a caminho: quando chega). Em baixo, o que o Inventário diz e o «voltar atrás».
// Quem não pode mudar vê a etiqueta como antes (sem botão).
import { useId, useState, type ReactNode } from "react";
import { Check, ChevronDown, Undo2 } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

export interface OpcaoEstado<V extends string> {
  v: V;
  rot: string;
  /** uma linha curta por baixo (o que muda) */
  sub?: string;
  /** pede a data (aaaa-mm-dd) antes de gravar; a data é opcional */
  data?: boolean;
}

export function EtiquetaEstado<V extends string>({ rotulo, tom, titulo, opcoes, atual, pode, mudar, manual, inventario, repor, dataAtual }: {
  /** o texto da etiqueta e a cor (as classes do chip, como antes) */
  rotulo: ReactNode; tom: string;
  /** o nome do que se muda (o material, a saída, o equipamento), para o leitor de ecrã e o cabeçalho do menu */
  titulo: string;
  opcoes: readonly OpcaoEstado<V>[];
  /** o estado de agora, marcado no menu */
  atual?: V | null;
  pode: boolean;
  mudar: (v: V, data?: string | null) => void;
  /** o estado foi posto à mão (mostra «à mão» e o voltar atrás) */
  manual?: boolean;
  /** o que o Inventário diz, quando é diferente (só para ler) */
  inventario?: string | null;
  /** o voltar atrás: o rótulo e a ação (ex.: «Como o Inventário diz») */
  repor?: { rot: string; fn: () => void } | null;
  /** a data já escrita (para o estado com data) */
  dataAtual?: string | null;
}) {
  const [aberto, setAberto] = useState(false);
  const [comData, setComData] = useState<V | null>(null);
  const [data, setData] = useState("");
  const idData = useId();
  const chip = (
    <>
      {rotulo}
      {manual && <span className="ml-1 font-normal opacity-70">· à mão</span>}
    </>
  );
  if (!pode) return <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-medium", tom)}>{chip}</span>;
  const fechar = () => { setAberto(false); setComData(null); };
  const escolher = (o: OpcaoEstado<V>) => {
    if (o.data) { setComData(o.v); setData(dataAtual ?? ""); return; }
    if (o.v !== atual) mudar(o.v);
    fechar();
  };
  return (
    <Popover open={aberto} onOpenChange={(a) => { setAberto(a); if (!a) setComData(null); }}>
      <PopoverTrigger asChild>
        {/* a área de toque tem 44 px no telemóvel; o chip à vista fica do tamanho de sempre */}
        <button type="button" aria-label={`Estado de ${titulo}: ${typeof rotulo === "string" ? rotulo : ""}${manual ? " (à mão)" : ""}. Mudar o estado`}
          aria-haspopup="dialog" title="Mudar o estado"
          className="group -my-1 inline-flex min-h-11 shrink-0 cursor-pointer items-center rounded-full py-1 outline-none sm:min-h-9 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
          <span className={cn("inline-flex items-center gap-0.5 rounded-full py-0.5 pl-2 pr-1.5 text-xs font-medium ring-inset ring-current transition-[box-shadow,filter] group-hover:ring-1 group-hover:brightness-95 group-focus-visible:ring-1 group-aria-expanded:ring-1", tom)}>
            {chip}
            <ChevronDown className="h-3 w-3 opacity-60 transition-transform group-aria-expanded:rotate-180" aria-hidden="true" />
          </span>
        </button>
      </PopoverTrigger>
      {/* Esc fecha só o menu (o Estúdio da obra fecha com Esc quando nada o marcou: EstudioObra.tsx) */}
      <PopoverContent align="end" collisionPadding={12} className="w-[min(18rem,calc(100vw-24px))] p-1.5"
        onEscapeKeyDown={(e) => { e.preventDefault(); fechar(); }}>
        <p className="px-2.5 pb-1 pt-1.5 text-xs text-muted-foreground"><span className="block font-medium text-foreground">Mudar o estado</span><span className="block truncate" title={titulo}>{titulo}</span></p>
        {comData == null ? (
          <ul role="list" className="space-y-0.5">
            {opcoes.map((o) => {
              const on = o.v === atual;
              return (
                <li key={o.v}>
                  <button type="button" aria-pressed={on} onClick={() => escolher(o)}
                    className={cn("flex min-h-11 w-full items-center gap-2 rounded-lg px-2.5 text-left text-sm outline-none transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring sm:min-h-9", on && "font-medium")}>
                    <Check className={cn("h-4 w-4 shrink-0", on ? "text-primary" : "invisible")} aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block">{o.rot}{o.data && <span className="font-normal text-muted-foreground"> · com data</span>}</span>
                      {o.sub && <span className="block text-xs font-normal text-muted-foreground">{o.sub}</span>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <form className="space-y-2 px-2.5 pb-1.5" onSubmit={(e) => { e.preventDefault(); mudar(comData, data || null); fechar(); }}>
            <label htmlFor={idData} className="block text-sm font-medium">{opcoes.find((o) => o.v === comData)?.rot}: chega a</label>
            <input id={idData} type="date" value={data} onChange={(e) => setData(e.target.value)} autoFocus
              className="h-11 w-full rounded-lg border border-input bg-background px-2 text-sm sm:h-9" />
            <p className="text-xs text-muted-foreground">A data é opcional.</p>
            <div className="flex justify-end gap-1.5">
              <button type="button" onClick={() => setComData(null)} className="min-h-11 rounded-full px-3 text-sm text-muted-foreground hover:bg-muted sm:min-h-9">Voltar</button>
              <button type="submit" className="min-h-11 rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 sm:min-h-9">Guardar</button>
            </div>
          </form>
        )}
        {comData == null && (inventario || repor) && (
          <div className="mt-1 space-y-0.5 border-t border-border pt-1">
            {inventario && <p className="px-2.5 py-1 text-xs text-muted-foreground">No Inventário: <b className="font-medium text-foreground">{inventario}</b></p>}
            {repor && (
              <button type="button" onClick={() => { repor.fn(); fechar(); }}
                className="flex min-h-11 w-full items-center gap-2 rounded-lg px-2.5 text-left text-sm text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:bg-muted focus-visible:ring-2 focus-visible:ring-ring sm:min-h-9">
                <Undo2 className="h-4 w-4 shrink-0" aria-hidden="true" />{repor.rot}
              </button>
            )}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
