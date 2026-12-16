// BMG-Services (fase 1): «Explodir pisos» e «Cortar pisos» da barra de vidro da maquete (definirCorte e o botão do protótipo).
// Controlo nativo (input range) com o valor dito em texto: «Tudo», «R/C», «Cave 1», «Piso 3». Fica fora do Canvas.
import { useId } from "react";
import { Layers } from "lucide-react";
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
    <div className="bmg-m3d-grupo">
      <button type="button" className="bmg-m3d-b" aria-pressed={explodir} onClick={() => aoExplodir(!explodir)}>
        <Layers className="h-4 w-4" aria-hidden="true" />Explodir pisos
      </button>
      <span className="bmg-m3d-campo">
        <label htmlFor={id}>Cortar pisos</label>
        <input
          id={id}
          type="range"
          min={-d.C}
          max={d.N + 1}
          step={1}
          value={valorDoCorte(d, corte)}
          aria-valuetext={texto}
          onChange={(e) => aoCortar(normalizarCorte(d, Number(e.target.value)))}
        />
        <output htmlFor={id}>{texto}</output>
      </span>
    </div>
  );
}
