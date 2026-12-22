// BMG Services, o Mundo: o carregador. O three e o mundo ficam num ficheiro à parte, pedido só quando o 3D se vai ver.
//  - o mesmo pedido para quem o pede ao mesmo tempo; uma falha de rede passageira tenta outra vez;
//  - a falha não fica guardada e um `lazy` novo pede-o de novo (`novoMundo`): o React guarda a falha de cada `lazy`.
import { lazy } from "react";

type Modulo = typeof import("./Mundo");
/** O import em si (à parte, para os testes o trocarem). */
export const importacao = { importar: (): Promise<Modulo> => import("./Mundo") };
let emCurso: Promise<Modulo> | null = null;

export function carregarMundo(tentativas = 2, esperaMs = 700): Promise<Modulo> {
  if (!emCurso) {
    const tentar = (n: number): Promise<Modulo> => importacao.importar().catch((e: unknown) => (n > 1 ? new Promise<void>((r) => setTimeout(r, esperaMs)).then(() => tentar(n - 1)) : Promise.reject(e)));
    emCurso = tentar(tentativas).catch((e: unknown) => { emCurso = null; throw e; });
  }
  return emCurso;
}
export const novoMundo = () => lazy(() => carregarMundo());

let webgl: boolean | null = null;
/** Se o browser desenha 3D. Pergunta-se uma vez e larga o contexto logo a seguir. */
export function temWebGL(): boolean {
  if (webgl !== null) return webgl;
  try { const g = document.createElement("canvas").getContext("webgl2"); webgl = !!g; g?.getExtension("WEBGL_lose_context")?.loseContext(); } catch { webgl = false; }
  return webgl;
}
/** Para os testes: como se a página tivesse acabado de abrir. */
export function reporMundo(): void { emCurso = null; webgl = null; }
