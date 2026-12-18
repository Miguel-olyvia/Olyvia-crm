// BMLar Beta: o carregador do 3D do edifício (o padrão de emylia/planta3d/carregarVisualizador3D.ts). O three, o fiber e o drei
// ficam num ficheiro à parte (Cena3D.tsx), pedido só quando a ficha mostra o 3D; nada disto entra no pacote principal.
//  - o mesmo pedido para quem o pede ao mesmo tempo; uma falha de rede passageira tenta outra vez;
//  - a falha não fica guardada (a próxima abertura volta a tentar) e um `lazy` novo pede-o de novo (`novaCena`).
import { lazy } from "react";

type Modulo = typeof import("./Cena3D");

/** O import em si (à parte, para os testes o trocarem). */
export const importacao = { importar: (): Promise<Modulo> => import("./Cena3D") };

let emCurso: Promise<Modulo> | null = null;
let carregado: Modulo | null = null;

export function carregarCena(tentativas = 2, esperaMs = 700): Promise<Modulo> {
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

/** Um `lazy` novo: o React guarda a falha de cada `lazy`, por isso tentar de novo é pedir um novo. */
export const novaCena = () => lazy(() => carregarCena());

let webgl: boolean | null = null;
/** Se o browser desenha 3D (WebGL). Pergunta-se uma vez e larga o contexto logo a seguir. */
export function temWebGL(): boolean {
  if (webgl !== null) return webgl;
  try {
    const c = document.createElement("canvas");
    const g = window.WebGLRenderingContext ? (c.getContext("webgl2") ?? c.getContext("webgl")) : null;
    webgl = !!g;
    (g as WebGLRenderingContext | null)?.getExtension("WEBGL_lose_context")?.loseContext();
  } catch {
    webgl = false;
  }
  return webgl;
}

/** Para os testes: como se a página tivesse acabado de abrir. */
export function reporCena(): void { emCurso = null; carregado = null; webgl = null; }
