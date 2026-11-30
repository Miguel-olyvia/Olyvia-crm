// O renderizador das miniaturas 3D: UM só WebGLRenderer para a página toda, um render de cada vez, tudo libertado depois de cada imagem e ao fim de 60 s sem pedidos.
// O three está simulado só no WebGLRenderer (o resto é real); o carregamento do GLB e a montagem do modelo são simulados para o teste não precisar de WebGL nem de rede.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sim = vi.hoisted(() => ({
  renderers: [] as { render: ReturnType<typeof vi.fn>; dispose: ReturnType<typeof vi.fn>; forceContextLoss: ReturnType<typeof vi.fn>; domElement: HTMLCanvasElement; perdido: boolean }[],
  carregar: vi.fn(),
  reter: vi.fn(),
  soltar: vi.fn(),
  libertarModelo: vi.fn(),
  montar: vi.fn(),
  pedirTextura: vi.fn(),
  libertarTextura: vi.fn(),
}));

vi.mock("three", async (importOriginal) => {
  const real = await importOriginal<typeof import("three")>();
  class WebGLRendererFalso {
    domElement: HTMLCanvasElement;
    render = vi.fn();
    dispose = vi.fn();
    forceContextLoss = vi.fn();
    perdido = false;
    getContext = () => ({ isContextLost: () => this.perdido });
    setSize = vi.fn();
    setPixelRatio = vi.fn();
    setClearColor = vi.fn();
    toneMapping: number = -1;
    outputColorSpace = "";
    constructor(opcoes?: { canvas?: HTMLCanvasElement }) {
      this.domElement = opcoes?.canvas ?? document.createElement("canvas");
      this.domElement.toDataURL = () => "data:image/webp;base64,AAAA";
      sim.renderers.push(this);
    }
  }
  return { ...real, WebGLRenderer: WebGLRendererFalso };
});
vi.mock("../planta3d/modelosHtml/glb", () => ({ carregarGlb: sim.carregar, reterGlb: sim.reter, soltarGlb: sim.soltar }));
vi.mock("../planta3d/montarModeloProprio", async () => {
  const THREE = await import("three");
  sim.montar.mockImplementation(() => {
    const grupo = new THREE.Group();
    grupo.add(new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.06, 1)));
    return { grupo, libertar: sim.libertarModelo, plano: {}, triangulos: 12, aviso: null };
  });
  return { montarModeloProprio: sim.montar };
});
vi.mock("../planta3d/texturaProduto", () => ({ LADO_TEXTURA_CM: 40, pedirTextura: sim.pedirTextura }));

import * as THREE from "three";
import { RETER_TEXTURA_MS, TEMPO_PEDIDO_MS, estatisticasMiniaturas, renderizarMiniatura, reporRenderizador } from "./renderizadorMiniaturas";
import type { PedidoMiniatura } from "./pedidoMiniatura";

const cenaNativa = () => { const g = new THREE.Group(); g.add(new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1))); return g; };
const pedido = (extra: Partial<PedidoMiniatura> = {}): PedidoMiniatura => ({ chave: "k", glbUrl: "https://cdn.teste/a.glb", ...extra });

beforeEach(() => {
  reporRenderizador();
  sim.renderers.length = 0;
  for (const f of [sim.carregar, sim.reter, sim.soltar, sim.libertarModelo, sim.pedirTextura, sim.libertarTextura]) f.mockReset();
  sim.montar.mockClear();
  sim.carregar.mockImplementation(async () => cenaNativa());
});
afterEach(() => { vi.useRealTimers(); reporRenderizador(); });

describe("renderizarMiniatura", () => {
  it("10 pedidos criam UM só WebGLRenderer (contextos === 1) e devolvem um data: URL", async () => {
    const r = await Promise.all(Array.from({ length: 10 }, (_, i) => renderizarMiniatura(pedido({ chave: `k${i}` }))));
    expect(r.every((x) => x === "data:image/webp;base64,AAAA")).toBe(true);
    expect(sim.renderers).toHaveLength(1);
    expect(estatisticasMiniaturas().contextos).toBe(1);
    expect(estatisticasMiniaturas().renders).toBe(10);
    expect(sim.renderers[0]!.render).toHaveBeenCalledTimes(10);
  });

  it("os renders correm um de cada vez: o segundo só começa depois de o primeiro acabar", async () => {
    let abrir!: () => void;
    sim.carregar.mockImplementationOnce(() => new Promise((res) => { abrir = () => res(cenaNativa()); }));
    const a = renderizarMiniatura(pedido({ chave: "a" })), b = renderizarMiniatura(pedido({ chave: "b" }));
    await Promise.resolve(); await Promise.resolve();
    expect(sim.carregar).toHaveBeenCalledTimes(1);
    abrir();
    await Promise.all([a, b]);
    expect(sim.carregar).toHaveBeenCalledTimes(2);
  });

  it("um GLB que falha ou passa o limite de triângulos dá null, e a fila continua", async () => {
    sim.carregar.mockRejectedValueOnce(new Error("rede"));
    sim.montar.mockImplementationOnce(() => { throw new Error("200 001 triângulos"); });
    const [a, b, c] = await Promise.all([renderizarMiniatura(pedido({ chave: "a" })), renderizarMiniatura(pedido({ chave: "b" })), renderizarMiniatura(pedido({ chave: "c" }))]);
    expect([a, b]).toEqual([null, null]);
    expect(c).toBe("data:image/webp;base64,AAAA");
    expect(sim.soltar).toHaveBeenCalledTimes(3); // mesmo as que falharam largam o GLB
  });

  it("liberta o material clonado (libertar) e solta o GLB depois de cada render", async () => {
    await renderizarMiniatura(pedido());
    expect(sim.reter).toHaveBeenCalledWith("https://cdn.teste/a.glb", { validar: true }); // um GLB próprio retém-se já marcado para validar (a ordem reter/carregar não pode abrir uma entrada sem validação)
    expect(sim.carregar).toHaveBeenCalledWith("https://cdn.teste/a.glb", { validar: true });
    expect(sim.libertarModelo).toHaveBeenCalledTimes(1);
    expect(sim.soltar).toHaveBeenCalledWith("https://cdn.teste/a.glb");
  });

  it("a cor e as medidas do pedido (as da ficha) chegam tal e qual ao montarModeloProprio", async () => {
    await renderizarMiniatura(pedido({ cor: "#645E5E", medidas: { larguraM: 1, profundidadeM: 0.7, alturaM: 0.06 } }));
    const o = sim.montar.mock.calls[0]![1] as { medidas: { larguraM: number; profundidadeM: number; alturaM: number } | null; cor?: string; textura?: unknown };
    expect(o.cor).toBe("#645E5E");
    expect(o.medidas).toEqual({ larguraM: 1, profundidadeM: 0.7, alturaM: 0.06 });
    expect(o.textura ?? null).toBeNull();
    await renderizarMiniatura(pedido({ chave: "sem-medida" }));
    expect((sim.montar.mock.calls[1]![1] as { medidas: unknown }).medidas).toBeNull();
  });

  it("a textura (tingida) chega ao montarModeloProprio e liberta-se no fim", async () => {
    const tex = new THREE.Texture();
    sim.pedirTextura.mockImplementation((_url: string, resolver: (t: THREE.Texture | null) => void) => { resolver(tex); return sim.libertarTextura; });
    await renderizarMiniatura(pedido({ texturaUrl: "https://cdn.teste/f.webp", tingir: true, cor: "#645E5E" }));
    expect((sim.montar.mock.calls[0]![1] as { textura: unknown }).textura).toEqual({ tex, ladoCm: 40, tingir: true });
    expect(sim.libertarTextura).not.toHaveBeenCalled(); // fica retida uns segundos (a próxima linha com a mesma foto não a recarrega)
    await new Promise((res) => setTimeout(res, RETER_TEXTURA_MS + 50));
    expect(sim.libertarTextura).toHaveBeenCalledTimes(1);
  }, 20_000);

  it("a mesma foto em renders seguidos pede-se UMA vez e liberta-se uma só, depois do tempo de retenção", async () => {
    vi.useFakeTimers();
    const tex = new THREE.Texture();
    sim.pedirTextura.mockImplementation((_url: string, resolver: (t: THREE.Texture | null) => void) => { resolver(tex); return sim.libertarTextura; });
    await renderizarMiniatura(pedido({ chave: "a", texturaUrl: "https://cdn.teste/f.webp" }));
    await renderizarMiniatura(pedido({ chave: "b", texturaUrl: "https://cdn.teste/f.webp" }));
    expect(sim.pedirTextura).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(RETER_TEXTURA_MS - 1000);
    expect(sim.libertarTextura).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2000);
    expect(sim.libertarTextura).toHaveBeenCalledTimes(1);
  });

  it("uma textura que falha dá null (a linha fica com o ícone e a falha não passa por sucesso) e conta-se como «textura»", async () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    sim.pedirTextura.mockImplementation((_url: string, resolver: (t: THREE.Texture | null) => void) => { resolver(null); return sim.libertarTextura; });
    expect(await renderizarMiniatura(pedido({ texturaUrl: "https://cdn.teste/f.webp" }))).toBeNull();
    expect(sim.montar).not.toHaveBeenCalled();
    expect(estatisticasMiniaturas().falhas).toEqual({ textura: 1 });
    aviso.mockRestore();
  });

  it("60 s sem pedidos fazem dispose e forceContextLoss; o pedido seguinte recria (contextos === 2)", async () => {
    vi.useFakeTimers();
    await renderizarMiniatura(pedido({ chave: "a" }));
    const primeiro = sim.renderers[0]!;
    vi.advanceTimersByTime(59_000);
    expect(primeiro.dispose).not.toHaveBeenCalled();
    vi.advanceTimersByTime(2_000);
    expect(primeiro.dispose).toHaveBeenCalledTimes(1);
    expect(primeiro.forceContextLoss).toHaveBeenCalledTimes(1);
    await renderizarMiniatura(pedido({ chave: "b" }));
    expect(estatisticasMiniaturas().contextos).toBe(2);
    expect(sim.renderers).toHaveLength(2);
  });

  it("webglcontextlost liberta o renderer e o pedido seguinte recria-o", async () => {
    await renderizarMiniatura(pedido({ chave: "a" }));
    const primeiro = sim.renderers[0]!;
    primeiro.domElement.dispatchEvent(new Event("webglcontextlost", { cancelable: true }));
    expect(primeiro.dispose).toHaveBeenCalled();
    await renderizarMiniatura(pedido({ chave: "b" }));
    expect(sim.renderers).toHaveLength(2);
  });

  it("um GLB que nunca responde não bloqueia a fila: ao fim de TEMPO_PEDIDO_MS dá null e o pedido seguinte corre", async () => {
    vi.useFakeTimers();
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    sim.carregar.mockImplementationOnce(() => new Promise(() => undefined));
    const a = renderizarMiniatura(pedido({ chave: "a" })), b = renderizarMiniatura(pedido({ chave: "b" }));
    await vi.advanceTimersByTimeAsync(TEMPO_PEDIDO_MS + 10);
    expect(await a).toBeNull();
    expect(await b).toBe("data:image/webp;base64,AAAA");
    expect(sim.soltar).toHaveBeenCalledTimes(2);
    expect(estatisticasMiniaturas().falhas).toEqual({ tempo_limite: 1 });
    aviso.mockRestore();
  });

  it("uma textura que nunca responde também liberta a fila (e solta a foto)", async () => {
    vi.useFakeTimers();
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    sim.pedirTextura.mockImplementation(() => sim.libertarTextura);
    const a = renderizarMiniatura(pedido({ chave: "a", texturaUrl: "https://cdn.teste/f.webp" }));
    await vi.advanceTimersByTimeAsync(TEMPO_PEDIDO_MS + 10);
    expect(await a).toBeNull();
    expect(await renderizarMiniatura(pedido({ chave: "b" }))).toBe("data:image/webp;base64,AAAA");
    aviso.mockRestore();
  });

  it("um pedido que já ninguém espera salta-se sem carregar nem desenhar nada", async () => {
    let precisa = true;
    sim.carregar.mockImplementationOnce(() => new Promise((res) => setTimeout(() => res(cenaNativa()), 5)));
    const a = renderizarMiniatura(pedido({ chave: "a" })), b = renderizarMiniatura(pedido({ chave: "b" }), () => precisa);
    precisa = false; // a linha de «b» saiu do ecrã enquanto «a» corria
    expect(await a).toBe("data:image/webp;base64,AAAA");
    expect(await b).toBeNull();
    expect(sim.carregar).toHaveBeenCalledTimes(1);
    expect(estatisticasMiniaturas().falhas).toEqual({}); // saltar não é falhar
  });

  it("contexto WebGL perdido a meio do render: não devolve imagem (null), liberta o renderer e conta «contexto_perdido»", async () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await renderizarMiniatura(pedido({ chave: "a" }));
    const primeiro = sim.renderers[0]!;
    primeiro.render.mockImplementationOnce(() => { primeiro.perdido = true; });
    expect(await renderizarMiniatura(pedido({ chave: "b" }))).toBeNull();
    expect(primeiro.dispose).toHaveBeenCalled();
    expect(estatisticasMiniaturas().falhas).toEqual({ contexto_perdido: 1 });
    expect(await renderizarMiniatura(pedido({ chave: "c" }))).toBe("data:image/webp;base64,AAAA"); // o seguinte recria o contexto
    expect(sim.renderers).toHaveLength(2);
    aviso.mockRestore();
  });

  it("contexto já perdido ANTES do render: recria o renderer em vez de desenhar num contexto morto", async () => {
    await renderizarMiniatura(pedido({ chave: "a" }));
    sim.renderers[0]!.perdido = true;
    expect(await renderizarMiniatura(pedido({ chave: "b" }))).toBe("data:image/webp;base64,AAAA");
    expect(sim.renderers).toHaveLength(2);
    expect(sim.renderers[0]!.render).toHaveBeenCalledTimes(1);
    expect(sim.renderers[1]!.render).toHaveBeenCalledTimes(1);
  });

  it("as falhas contam-se por motivo e cada motivo só avisa UMA vez por sessão (console.warn)", async () => {
    const aviso = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    sim.carregar.mockRejectedValue(new Error("rede"));
    await renderizarMiniatura(pedido({ chave: "a" })); await renderizarMiniatura(pedido({ chave: "b" })); await renderizarMiniatura(pedido({ chave: "c" }));
    sim.carregar.mockImplementation(async () => cenaNativa());
    sim.montar.mockImplementationOnce(() => { throw new Error("200 001 triângulos"); });
    await renderizarMiniatura(pedido({ chave: "d" }));
    expect(estatisticasMiniaturas().falhas).toEqual({ glb: 3, montagem: 1 });
    expect(aviso).toHaveBeenCalledTimes(2);
    expect(String(aviso.mock.calls[0]![0])).toContain("glb");
    expect(String(aviso.mock.calls[1]![0])).toContain("montagem");
    aviso.mockRestore();
  });

  it("depois de medir, limpa a medição de desempenho (não se acumulam entradas na página)", async () => {
    const limpar = vi.spyOn(performance, "clearMeasures");
    await renderizarMiniatura(pedido());
    expect(limpar).toHaveBeenCalledWith("miniatura3d");
    limpar.mockRestore();
  });
});
