// O enquadramento da miniatura: a mesma conta da ficha (enquadrarCaixa), com o fov da ficha e a vista do perfil do pedido. A peça cabe SEMPRE com a mesma margem, seja pequena ou grande.
// O three está simulado só no WebGLRenderer (o resto é real); o GLB e a montagem do modelo são simulados para o teste não precisar de WebGL nem de rede.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sim = vi.hoisted(() => ({
  renders: [] as { cena: unknown; camera: unknown }[],
  medidas: { l: 0.7, a: 0.06, p: 1 },
}));

vi.mock("three", async (importOriginal) => {
  const real = await importOriginal<typeof import("three")>();
  class WebGLRendererFalso {
    domElement: HTMLCanvasElement;
    render = vi.fn((cena: unknown, camera: unknown) => { sim.renders.push({ cena, camera }); });
    dispose = vi.fn();
    forceContextLoss = vi.fn();
    getContext = () => ({ isContextLost: () => false });
    setSize = vi.fn();
    setPixelRatio = vi.fn();
    setClearColor = vi.fn();
    toneMapping = -1;
    outputColorSpace = "";
    constructor(opcoes?: { canvas?: HTMLCanvasElement }) {
      this.domElement = opcoes?.canvas ?? document.createElement("canvas");
      this.domElement.toDataURL = () => "data:image/webp;base64,AAAA";
    }
  }
  return { ...real, WebGLRenderer: WebGLRendererFalso };
});
vi.mock("../planta3d/modelosHtml/glb", () => ({ carregarGlb: async () => new (await import("three")).Group(), reterGlb: vi.fn(), soltarGlb: vi.fn() }));
vi.mock("../planta3d/montarModeloProprio", async () => {
  const THREE = await import("three");
  return {
    montarModeloProprio: () => {
      const grupo = new THREE.Group();
      const m = new THREE.Mesh(new THREE.BoxGeometry(sim.medidas.l, sim.medidas.a, sim.medidas.p));
      m.position.set(0.3, 0.9, -0.2); // fora da origem: o enquadramento é pelo centro da caixa, não pela origem
      grupo.add(m);
      return { grupo, libertar: vi.fn(), plano: {}, triangulos: 12, aviso: null };
    },
  };
});
vi.mock("../planta3d/texturaProduto", () => ({ LADO_TEXTURA_CM: 40, pedirTextura: vi.fn() }));

import * as THREE from "three";
import { projetar, type Ponto } from "../planta3d/__fixtures__/projecaoPinhole";
import { FOV_PREVIA_GRAUS, MARGEM_PREVIA, PERFIS, type IdPerfil } from "../planta3d/vistaPrevia";
import type { PedidoMiniatura } from "./pedidoMiniatura";
import { renderizarMiniatura, reporRenderizador } from "./renderizadorMiniaturas";

const pedido = (vista?: IdPerfil): PedidoMiniatura => ({ chave: `k-${vista ?? "sem"}`, glbUrl: "https://cdn.teste/a.glb", ...(vista ? { vista } : {}) });
const cantosDoGrupo = (c: THREE.PerspectiveCamera): { max: number; minProf: number; cantos: Ponto[] } => {
  const l = sim.medidas.l / 2, a = sim.medidas.a / 2, p = sim.medidas.p / 2, cs: Ponto[] = [];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) cs.push([0.3 + sx * l, 0.9 + sy * a, -0.2 + sz * p]);
  const ps = cs.map((q) => projetar(q, [c.position.x, c.position.y, c.position.z], alvoDe(c), c.fov, c.aspect));
  return { max: Math.max(...ps.map((q) => Math.max(Math.abs(q.x), Math.abs(q.y)))), minProf: Math.min(...ps.map((q) => q.profundidade)), cantos: cs };
};
/** Para onde a câmara olha, lido da sua matriz (o `lookAt` do renderizador), sem repetir a conta dele. */
function alvoDe(c: THREE.PerspectiveCamera): Ponto {
  c.updateMatrixWorld(true);
  const f = new THREE.Vector3(0, 0, -1).transformDirection(c.matrixWorld);
  return [c.position.x + f.x, c.position.y + f.y, c.position.z + f.z];
}

beforeEach(() => { reporRenderizador(); sim.renders.length = 0; sim.medidas = { l: 0.7, a: 0.06, p: 1 }; });
afterEach(() => { reporRenderizador(); });

describe("renderizarMiniatura: o enquadramento é o da ficha", () => {
  it("a câmara tem o fov da ficha e os 8 cantos da caixa ficam dentro, com a margem 1/MARGEM_PREVIA", async () => {
    await renderizarMiniatura(pedido());
    const camera = sim.renders[0]!.camera as THREE.PerspectiveCamera;
    expect(camera.fov).toBe(FOV_PREVIA_GRAUS);
    const r = cantosDoGrupo(camera);
    expect(r.minProf).toBeGreaterThan(0);
    expect(r.max).toBeLessThanOrEqual(1 / MARGEM_PREVIA + 1e-6);
    expect(r.max).toBeCloseTo(1 / MARGEM_PREVIA, 5);
    expect(camera.near).toBeGreaterThan(0);
    expect(camera.far).toBeGreaterThan(camera.near);
  });
  it("uma peça pequena (torneira) e uma grande (roupeiro) ocupam a mesma fracção do ecrã", async () => {
    sim.medidas = { l: 0.08, a: 0.2, p: 0.15 };
    await renderizarMiniatura(pedido("torneira_lavatorio"));
    const pequena = cantosDoGrupo(sim.renders.at(-1)!.camera as THREE.PerspectiveCamera).max;
    sim.medidas = { l: 2, a: 2, p: 0.6 };
    await renderizarMiniatura(pedido("torneira_lavatorio"));
    const grande = cantosDoGrupo(sim.renders.at(-1)!.camera as THREE.PerspectiveCamera).max;
    expect(pequena).toBeCloseTo(1 / MARGEM_PREVIA, 5);
    expect(grande).toBeCloseTo(pequena, 5);
  });
  it("a vista do pedido manda: a de duche (de frente, 12°) e a base de duche (de cima, 55°) dão câmaras diferentes, e sem vista vale a genérica", async () => {
    const elevacao = (c: THREE.PerspectiveCamera) => {
      const alvo = alvoDe(c), d = Math.hypot(c.position.x - alvo[0], c.position.y - alvo[1], c.position.z - alvo[2]);
      return (Math.asin((c.position.y - alvo[1]) / d) * 180) / Math.PI;
    };
    const e: Record<string, number> = {};
    for (const v of ["torneira_parede", "base_duche", undefined] as const) {
      await renderizarMiniatura(pedido(v));
      e[v ?? "sem"] = elevacao(sim.renders.at(-1)!.camera as THREE.PerspectiveCamera);
    }
    expect(e.torneira_parede).toBeCloseTo(PERFIS.torneira_parede.elevacaoGraus, 4);
    expect(e.base_duche).toBeCloseTo(PERFIS.base_duche.elevacaoGraus, 4);
    expect(e.sem).toBeCloseTo(PERFIS.generico.elevacaoGraus, 4);
  });
});
