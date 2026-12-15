// BMG-Services (fase 1): o carregador da maquete 3D, no padrão de emylia/planta3d/carregarVisualizador3D.ts. O código do 3D
// (three, fiber, drei e a maquete) é um ficheiro à parte, pedido só quando se abre o separador «Maquete 3D» da ficha:
//  - o mesmo pedido para quem o pede ao mesmo tempo, e uma falha de rede passageira tenta outra vez;
//  - a falha não fica guardada (a próxima abertura volta a tentar) e um `lazy` novo pede-o de novo (`novaMaquete`).
import { lazy } from "react";

type Modulo = typeof import("./MaqueteEdificio");

/** O import em si (à parte, para os testes o trocarem). */
export const importacao = { importar: (): Promise<Modulo> => import("./MaqueteEdificio") };

let emCurso: Promise<Modulo> | null = null;
let carregado: Modulo | null = null;

export function carregarMaquete(tentativas = 2, esperaMs = 700): Promise<Modulo> {
  if (carregado) return Promise.resolve(carregado);
  if (!emCurso) {
    const tentar = (n: number): Promise<Modulo> =>
      importacao.importar().catch((e: unknown) => (n > 1 ? new Promise<void>((r) => setTimeout(r, esperaMs)).then(() => tentar(n - 1)) : Promise.reject(e)));
    emCurso = tentar(tentativas).then(
      (m) => { carregado = m; return m; },
      (e: unknown) => { emCurso = null; throw e; },
    );
  }
  return emCurso;
}

/** Um `lazy` novo da maquete: o React guarda a falha de cada `lazy`, por isso tentar de novo é pedir um novo. */
export const novaMaquete = () => lazy(() => carregarMaquete());

/** Para os testes: como se a página tivesse acabado de abrir. */
export function reporMaquete(): void { emCurso = null; carregado = null; }
