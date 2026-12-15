// BMG-Services (fase 1): o corte por níveis e o afastamento dos pisos da maquete (definirCorte e o botão «Explodir pisos» do
// protótipo). Controlo nativo (input range) com o valor dito em texto: «Tudo», «R/C», «Cave 1», «Piso 3». Fica fora do Canvas.
import { useId } from "react";
import { Layers } from "lucide-react";
import { Button } from "@/components/ui/button";
import { normalizarCorte, rotuloCorte, valorDoCorte, type Dimensoes } from "./geometria";

export function CorteNiveis({ d, corte, aoCortar, explodir, aoExplodir }: {
  d: Dimensoes;
  corte: number | null;
  aoCortar: (c: number | null) => void;
  explodir: boolean;
  aoExplodir: (v: boolean) => void;
}) {
  const id = useId();
  const texto = rotuloCorte(d, corte);
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button type="button" size="sm" variant={explodir ? "default" : "outline"} aria-pressed={explodir} className="gap-1.5" onClick={() => aoExplodir(!explodir)}>
        <Layers className="h-4 w-4" aria-hidden="true" />Explodir pisos
      </Button>
      <div className="flex items-center gap-2 text-sm">
        <label htmlFor={id} className="whitespace-nowrap text-muted-foreground">Cortar pisos</label>
        <input
          id={id}
          type="range"
          min={-d.C}
          max={d.N + 1}
          step={1}
          value={valorDoCorte(d, corte)}
          aria-valuetext={texto}
          onChange={(e) => aoCortar(normalizarCorte(d, Number(e.target.value)))}
          className="h-6 w-36 cursor-pointer accent-[hsl(var(--primary))]"
        />
        <output htmlFor={id} className="min-w-[4.5rem] font-medium tabular-nums">{texto}</output>
      </div>
    </div>
  );
}
