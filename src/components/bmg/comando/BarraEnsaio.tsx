// BMG-Services (23/12): a barra do «E se…?»: as faltas experimentadas, os números antes e depois, e o fim (deitar fora ou ficar com isto).
import { FlaskConical, X } from "lucide-react";
import { contar } from "./regrasComando";
import type { Numeros } from "./ensaio";

const NOMES: readonly [keyof Numeros, string, string][] = [["semNinguem", "trabalhos sem ninguém", ""], ["vagos", "turnos vagos", ""], ["atraso", "em atraso", ""], ["carga", "maior carga", "%"], ["km", "entre edifícios, em linha reta", " km"]];

export function BarraEnsaio({ antes, depois, faltas, mudancas, ocupado, aoTirarFalta, aoDeitarFora, aoFicar }: {
  antes: Numeros; depois: Numeros; faltas: string[]; mudancas: number; ocupado: boolean; aoTirarFalta: (k: number) => void; aoDeitarFora: () => void; aoFicar: () => void;
}) {
  return (
    <section className="cmd-ensaio" aria-label="Ensaio: e se…?" data-testid="bmg-ensaio">
      <div>
        <FlaskConical className="h-5 w-5 flex-none" aria-hidden="true" />
        <p role="status"><b>E se…?</b> {mudancas ? `${contar(mudancas, "mudança experimentada", "mudanças experimentadas")}. Nada está gravado.` : "Experimente à vontade: nada se grava até decidir."}</p>
        <button type="button" className="cmd-btn" disabled={ocupado} onClick={aoDeitarFora}>Deitar fora</button>
        <button type="button" className="cmd-btn pri" disabled={ocupado || !mudancas} onClick={aoFicar}>{ocupado ? "A aplicar…" : "Ficar com isto"}</button>
      </div>
      {faltas.length ? <ul>{faltas.map((t, k) => <li key={`${t}${k}`}>{t}<button type="button" disabled={ocupado} aria-label={`Tirar do ensaio: ${t}`} title="Tirar (recomeça as aprovações do ensaio)" onClick={() => aoTirarFalta(k)}><X className="h-3.5 w-3.5" aria-hidden="true" /></button></li>)}</ul> : null}
      {/* menos quilómetros porque ficou trabalho por fazer não é uma melhoria */}
      <dl>
        {NOMES.filter(([k]) => k !== "km" || antes.km || depois.km).map(([k, rotulo, u]) => (
          <div key={k} data-melhor={(depois[k] < antes[k] && !(k === "km" && depois.semNinguem > antes.semNinguem)) || undefined} data-pior={depois[k] > antes[k] || undefined}><dt>{rotulo}</dt><dd>{antes[k] === depois[k] ? `${depois[k]}${u}` : `${antes[k]} → ${depois[k]}${u}`}</dd></div>
        ))}
      </dl>
    </section>
  );
}
