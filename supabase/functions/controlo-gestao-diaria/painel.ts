// controlo-gestao-diaria · o painel do Controlo de Gestão montado SEM ECRÃ (linkedom), com os mesmos dados, cálculos,
// ferramentas e regras do Analista que o CEO vê no browser. Nada aqui calcula números: é o código do ecrã (montarDados.ts
// e maquete.js), importado tal e qual.
//
// A maquete usa `document`/`window` globais: só pode haver um painel montado de cada vez neste processo. `comPainel`
// garante isso com uma fila (as análises de pessoas diferentes nunca se misturam).
import { parseHTML } from "https://esm.sh/linkedom@0.18.5/worker?target=deno";
import { montarD } from "../../../src/emylia/controloGestao/montarDados.ts";
import { MARKUP, arrancarMaquete } from "../../../src/emylia/controloGestao/maquete/maquete.js";
import linhagem from "../../../src/emylia/controloGestao/linhagem.app.json" with { type: "json" };

export type DadosLidos = {
  base: Record<string, unknown>; oficios: unknown; saude: unknown; fontes: unknown; funil: unknown; operacao: unknown;
  compras: unknown; agentes: unknown; eqObras: unknown;
  /** 11/12 · cg_ler_qualidade (opcional: sem ela o cartão «Qualidade dos dados» mostra «—») */
  qualidade?: unknown;
  /** 11/12 · cg_ler_prazos (opcional: sem ela o cartão «Prazos das obras» mostra «—» no prometido ao cliente) */
  prazos?: unknown;
};
export type ApiPainel = { numeros: () => unknown; diaria: (contexto: string, semanal?: boolean) => Promise<void> };
export type Motor = { notaRegisto: string; use: (n: string) => unknown };

let fila: Promise<unknown> = Promise.resolve();

function memoria() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, String(v)), removeItem: (k: string) => void m.delete(k), clear: () => m.clear(), key: () => null, length: 0 };
}

function ambiente() {
  // deno-lint-ignore no-explicit-any
  const { window, document } = parseHTML("<!doctype html><html><head></head><body></body></html>") as any;
  const w = window;
  const raf = (f: (t: number) => void) => setTimeout(() => f(0), 0);
  const extra = {
    localStorage: memoria(), sessionStorage: memoria(),
    location: { hash: "", href: "https://olyvia.local/controlo-gestao", pathname: "/controlo-gestao", search: "" },
    history: { replaceState() {}, pushState() {} },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    requestAnimationFrame: raf, cancelAnimationFrame: (i: number) => clearTimeout(i),
    scrollTo: () => {}, ResizeObserver: class { observe() {} unobserve() {} disconnect() {} },
  };
  Object.assign(w, extra);
  Object.assign(globalThis, { window: w, document, Element: w.Element, HTMLElement: w.HTMLElement, Node: w.Node, Event: w.Event, ...extra });
  return { document };
}

/** Monta o painel com os dados lidos, entrega a API da análise do dia e desmonta no fim. Um de cada vez. */
export function comPainel<T>(dados: DadosLidos, motor: Motor, semNomes: boolean, fn: (api: ApiPainel) => Promise<T>): Promise<T> {
  const correr = async () => {
    const { document } = ambiente();
    const base = dados.base as { sA: { oficios?: unknown } };
    if (dados.oficios !== undefined && dados.oficios !== null) base.sA.oficios = dados.oficios;
    const extra = { ...(dados.funil as object || {}), ...(dados.operacao as object || {}), ...(dados.compras as object || {}), ...(dados.agentes as object || {}) };
    // deno-lint-ignore no-explicit-any
    const D = montarD(base as any, extra as any, linhagem as any, dados.saude as any, dados.fontes as any, dados.eqObras as any, (dados.qualidade ?? null) as any, (dados.prazos ?? null) as any);
    const raiz = document.createElement("div");
    raiz.className = "cg-root";
    raiz.innerHTML = MARKUP;
    document.body.appendChild(raiz);
    let api: ApiPainel | null = null;
    // o JSDoc da maquete só descreve as opções antigas: aqui passam também priv e servidor (ver maquete.d.ts)
    const arrancar = arrancarMaquete as unknown as (D: unknown, r: unknown, o: Record<string, unknown>) => () => void;
    const parar = arrancar(D, raiz, { semAnimacao: true, claude: motor, priv: semNomes, servidor: (a: ApiPainel) => { api = a; } });
    try {
      if (!api) throw new Error("painel_sem_api");
      return await fn(api);
    } finally {
      try {
        parar();
      } catch { /* já desmontado */ }
    }
  };
  const r = fila.then(correr, correr);
  fila = r.catch(() => undefined);
  return r;
}
