// BMG-Services (fase 1): a maquete 3D com reserva. Sem WebGL, ou se o código do 3D não carregar (deploy novo, rede), fica a vista em
// lista (os níveis do edifício e os espaços com ocorrências), com o porquê e o que fazer por cima (Falha3D, a mesma do Estúdio).
// Este ficheiro não importa three: o 3D só se pede quando o componente monta (separador «Maquete 3D»).
import { Suspense, useState, type ReactNode } from "react";
import { Falha3D } from "@/emylia/planta3d/Visualizador3DSeguro";
import { temWebGL } from "@/emylia/planta3d/carregarVisualizador3D";
import { novaMaquete } from "./carregarMaquete";
import type { MaqueteEdificioProps } from "./MaqueteEdificio";

export function MaqueteSegura({ alternativa, ...props }: MaqueteEdificioProps & { alternativa: ReactNode }) {
  const [m, setM] = useState(() => ({ Maquete: novaMaquete(), n: 0 }));
  if (!temWebGL()) {
    return (
      <div className="space-y-3">
        <p role="status" className="rounded-xl border bg-card px-3 py-2 text-sm">Não foi possível carregar o motor 3D neste navegador. Mostramos a vista em corte.</p>
        {alternativa}
      </div>
    );
  }
  const { Maquete } = m;
  return (
    <Falha3D key={m.n} alternativa={alternativa} tentarDeNovo={() => setM((x) => ({ Maquete: novaMaquete(), n: x.n + 1 }))}>
      <Suspense fallback={<p role="status" className="bmg-m3d-carregar"><span className="bmg-esq-3d" aria-hidden="true" />A construir a maquete…</p>}>
        <Maquete {...props} />
      </Suspense>
    </Falha3D>
  );
}
