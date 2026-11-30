// O Visualizador3D com a vista da pré-visualização (vistaPrevia.ts): a câmara usa o fov, o distMin e o distMax que a cena pede e refaz-se com o aspeto REAL do canvas; o cenário (a bancada) monta
// caixas sem raycast e sem sombra; os botões de zoom respeitam os limites do novo enquadramento. O canvas e o drei estão simulados (jsdom não tem WebGL): os componentes de dentro do canvas
// chamam-se como funções (renderHook) e lê-se o que devolvem (os elementos three e os do drei), que é o que o r3f desenharia.
import * as THREE from "three";
import { renderHook } from "@testing-library/react";
import { isValidElement, type ReactElement, type ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mundo = vi.hoisted(() => ({
  size: { width: 800, height: 800 },
  controls: null as unknown,
  invalidate: vi.fn(),
  // os componentes do drei que se procuram na árvore: as mesmas referências na simulação e no teste (o pacote nem precisa de estar instalado para os testes correrem)
  drei: { OrbitControls: () => null, PerspectiveCamera: () => null },
}));
vi.mock("@react-three/fiber", () => ({
  Canvas: () => null,
  useFrame: () => undefined,
  useThree: (sel?: (s: unknown) => unknown) => { const s = { size: mundo.size, controls: mundo.controls, invalidate: mundo.invalidate }; return sel ? sel(s) : s; },
}));
vi.mock("@react-three/drei", () => ({
  ContactShadows: () => null, Html: () => null, Line: () => null, OrbitControls: mundo.drei.OrbitControls, OrthographicCamera: () => null, PerspectiveCamera: mundo.drei.PerspectiveCamera,
}));

const { OrbitControls, PerspectiveCamera } = mundo.drei;
import type { CaixaContexto } from "./vistaPrevia";
import { camaraParaAspeto } from "./vistaPrevia";
import { cenaDoProduto, modeloParaPrevia } from "./previaProduto3d";
import { perfilDaPrevia, textosDoProduto } from "./vistaPrevia";
import Visualizador3D, { CaixasDeContexto, Camaras, ComandosDaVista, type ComandosVista, type Visualizador3DProps } from "./Visualizador3D";

/** Os elementos de um tipo dado, em qualquer profundidade da árvore de elementos (sem os desenhar). */
function achar(no: ReactNode, tipo: unknown, acc: ReactElement[] = []): ReactElement[] {
  if (Array.isArray(no)) { for (const n of no) achar(n, tipo, acc); return acc; }
  if (!isValidElement(no)) return acc;
  if (no.type === tipo) acc.push(no);
  achar((no.props as { children?: ReactNode }).children, tipo, acc);
  return acc;
}
const cena = (nome: string, sub?: string) => {
  const m = modeloParaPrevia({ nome, sub, no: null, arvore: [] });
  return cenaDoProduto(m, perfilDaPrevia(m.tipo, textosDoProduto({ sub, nome, arvore: [], no: null })));
};
/** O tecto de afastamento que o visualizador põe sempre: 4 vezes o maior lado da divisão (pelo menos 1 m) mais 6 m. */
const tetoDeAfastar = (b: ReturnType<typeof cena>) => {
  const xs = b.espaco.paredes.flatMap((p) => [p.a.x, p.b.x]), ys = b.espaco.paredes.flatMap((p) => [p.a.y, p.b.y]);
  return Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 1) * 4 + 6;
};
const dist = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
interface PropsCamara { position: number[]; fov: number; }
interface PropsControlos { target: number[]; minDistance: number; maxDistance: number }
/** O que a Camaras precisa da cena: o espaço e a câmara pedida (com ou sem fov e vista). */
interface CenaDaCamara { espaco: ReturnType<typeof cena>["espaco"]; camara: NonNullable<Visualizador3DProps["camara"]> }
const camarasDe = (b: CenaDaCamara) => {
  const { result } = renderHook(() => Camaras({ vista: "3d", espaco: b.espaco, camara: b.camara, contido: true }));
  const cam = achar(result.current, PerspectiveCamera)[0]!, oc = achar(result.current, OrbitControls)[0]!;
  return { cam, oc, camProps: cam.props as PropsCamara, ocProps: oc.props as PropsControlos };
};
beforeEach(() => { mundo.size = { width: 800, height: 800 }; mundo.controls = null; mundo.invalidate.mockClear(); });

describe("Camaras: a câmara explícita da pré-visualização", () => {
  it("usa o fov, o distMin e o distMax da cena (e não um fov fixo): um fov de 28 chega à PerspectiveCamera", () => {
    const b = cena("Banheira Oval 170x75");
    const camara = { ...b.camara, fov: 28 }, { camProps, ocProps } = camarasDe({ ...b, camara });
    expect(camProps.fov).toBe(28);
    // com outro fov a distância refaz-se (a peça continua a caber): os limites do zoom seguem-na
    const esperado = camaraParaAspeto(camara, 1);
    expect(esperado.distMax).not.toBeCloseTo(b.camara.distMax, 3);
    expect(ocProps.minDistance).toBeCloseTo(esperado.distMin, 9);
    expect(ocProps.maxDistance).toBeCloseTo(Math.min(esperado.distMax, tetoDeAfastar(b)), 6);
    expect(ocProps.target).toEqual(b.camara.alvo);
  });
  it("sem fov na câmara pedida, 35 (como sempre)", () => {
    const b = cena("Banheira Oval 170x75");
    const { fov: _f, ...semFov } = b.camara;
    expect(camarasDe({ ...b, camara: semFov }).camProps.fov).toBe(35);
  });
  it("o distMin e o distMax chegam ao OrbitControls: sem `vista` valem os que vêm; com ela, os da caixa para o aspeto do canvas (1 aqui, que dá os mesmos da cena)", () => {
    const b = cena("Torneira X", "Torneira Lavatorio");
    const { vista: _v, ...semVista } = b.camara;
    const dados = camarasDe({ ...b, camara: { ...semVista, distMin: 0.123, distMax: 1.5 } }).ocProps;
    expect(dados.minDistance).toBe(0.123);
    expect(dados.maxDistance).toBe(1.5);
    const comVista = camarasDe(b).ocProps; // canvas 800 × 800
    expect(comVista.minDistance).toBeCloseTo(b.camara.distMin, 9);
    expect(comVista.maxDistance).toBeCloseTo(Math.min(b.camara.distMax, tetoDeAfastar(b)), 6);
  });
  it("com o canvas largo (800 × 320, aspeto 2,5) a câmara de uma banheira é a refeita para esse aspeto, e a chave muda com ele", () => {
    const b = cena("Banheira Oval 170x75");
    const quadrado = camarasDe(b);
    mundo.size = { width: 800, height: 320 };
    const largo = camarasDe(b), esperado = camaraParaAspeto(b.camara, 2.5);
    for (let i = 0; i < 3; i++) expect(largo.camProps.position[i]).toBeCloseTo(esperado.pos[i]!, 9);
    expect(dist(largo.camProps.position, b.camara.alvo)).toBeLessThan(dist(quadrado.camProps.position, b.camara.alvo) * 0.9);
    expect(largo.cam.key).not.toBe(quadrado.cam.key);
    expect(largo.oc.key).not.toBe(quadrado.oc.key);
    expect(largo.ocProps.minDistance).toBeCloseTo(esperado.distMin, 9);
  });
  it("o canvas ainda por medir (0 × 0) usa a câmara de aspeto 1, sem NaN", () => {
    const b = cena("Banheira Oval 170x75");
    mundo.size = { width: 0, height: 0 };
    const r = camarasDe(b).camProps.position;
    for (let i = 0; i < 3; i++) { expect(Number.isFinite(r[i]!)).toBe(true); expect(r[i]).toBeCloseTo(b.camara.pos[i]!, 9); }
  });
  it("uma câmara sem `vista` (a cena do revestimento) fica exactamente como vem, qualquer que seja o aspeto", () => {
    const b = cena("Banheira Oval 170x75");
    const { vista: _v, ...semVista } = b.camara;
    mundo.size = { width: 800, height: 320 };
    const r = camarasDe({ ...b, camara: semVista }).camProps.position;
    expect(r).toEqual(b.camara.pos);
  });
});

describe("CaixasDeContexto: o cenário (a bancada) só recebe sombra e não responde a cliques", () => {
  const CAIXAS: CaixaContexto[] = [{ centro: [1, 0.425, 0.275], tamanho: [1.2, 0.85, 0.55], cor: "#e6e2da" }, { centro: [3, 0.2, 0.3], tamanho: [0.6, 0.4, 0.5], cor: "#f4f6f7" }];
  it("monta uma malha por caixa, na posição e no tamanho dela, sem castShadow e sem raycast", () => {
    const { result } = renderHook(() => CaixasDeContexto({ caixas: CAIXAS }));
    const malhas = achar(result.current, "mesh");
    expect(malhas).toHaveLength(2);
    malhas.forEach((m, i) => {
      const p = m.props as { position: number[]; castShadow?: boolean; receiveShadow?: boolean; raycast?: () => unknown; userData?: { auxiliar?: boolean }; material: THREE.Material; children: ReactElement };
      expect(p.position).toEqual(CAIXAS[i]!.centro);
      expect(p.castShadow).toBe(false);
      expect(p.receiveShadow).toBe(true);
      expect(typeof p.raycast).toBe("function");
      expect(p.raycast!()).toBeUndefined(); // o clique atravessa o cenário
      expect(p.userData?.auxiliar).toBe(true);
      expect(p.material).toBeInstanceOf(THREE.MeshLambertMaterial);
      expect(`#${(p.material as THREE.MeshLambertMaterial).color.getHexString()}`).toBe(CAIXAS[i]!.cor);
      const g = achar(m, "boxGeometry")[0]!;
      expect((g.props as { args: number[] }).args).toEqual(CAIXAS[i]!.tamanho);
    });
  });
  it("liberta os materiais ao sair", () => {
    const { result, unmount } = renderHook(() => CaixasDeContexto({ caixas: CAIXAS }));
    const materiais = achar(result.current, "mesh").map((m) => (m.props as { material: THREE.Material }).material);
    const espias = materiais.map((m) => vi.spyOn(m, "dispose"));
    unmount();
    for (const e of espias) expect(e).toHaveBeenCalledTimes(1);
  });
});

describe("ComandosDaVista: aproximar, afastar e repor respeitam o enquadramento da vista", () => {
  function controlos(b: ReturnType<typeof cena>) {
    const { ocProps } = camarasDe(b);
    const c = {
      object: { position: new THREE.Vector3(...b.camara.pos) }, target: new THREE.Vector3(...b.camara.alvo),
      minDistance: ocProps.minDistance, maxDistance: ocProps.maxDistance, update: vi.fn(), saveState: vi.fn(), reset: vi.fn(),
    };
    mundo.controls = c;
    return c;
  }
  it("aproximar pára no distMin e afastar no distMax da cena, e cada passo pede um desenho", () => {
    const b = cena("Torneira X", "Torneira Lavatorio"), c = controlos(b), ref = { current: null as ComandosVista | null };
    renderHook(() => ComandosDaVista({ comandos: ref }));
    expect(c.saveState).toHaveBeenCalled();
    const d0 = dist(c.object.position.toArray(), b.camara.alvo);
    ref.current!.aproximar();
    expect(dist(c.object.position.toArray(), b.camara.alvo)).toBeCloseTo(d0 * 0.8, 6);
    for (let i = 0; i < 40; i++) ref.current!.aproximar();
    expect(dist(c.object.position.toArray(), b.camara.alvo)).toBeCloseTo(c.minDistance, 6);
    expect(c.minDistance).toBeGreaterThan(0.1); // não entra na peça
    for (let i = 0; i < 80; i++) ref.current!.afastar();
    expect(dist(c.object.position.toArray(), b.camara.alvo)).toBeCloseTo(c.maxDistance, 6);
    expect(c.maxDistance).toBeCloseTo(3 * d0, 6); // 3 vezes a distância de partida
    expect(mundo.invalidate).toHaveBeenCalled();
    expect(c.update).toHaveBeenCalled();
  });
  it("repor volta à vista guardada (reset dos controlos) e pede um desenho", () => {
    const c = controlos(cena("Banheira Oval 170x75")), ref = { current: null as ComandosVista | null };
    renderHook(() => ComandosDaVista({ comandos: ref }));
    mundo.invalidate.mockClear();
    ref.current!.repor();
    expect(c.reset).toHaveBeenCalledTimes(1);
    expect(mundo.invalidate).toHaveBeenCalledTimes(1);
  });
  it("sem controlos (o OrbitControls ainda não montou) não regista comandos", () => {
    const ref = { current: null as ComandosVista | null };
    renderHook(() => ComandosDaVista({ comandos: ref }));
    expect(ref.current).toBeNull();
  });
});

describe("Visualizador3D: passa a câmara e o contexto da cena ao canvas", () => {
  const props = (b: ReturnType<typeof cena>, extra: Record<string, unknown> = {}) => ({
    espaco: b.espaco, modelos: b.modelos, vista: "3d" as const, teto: false, etiquetas: false, descricao: "Teste", selecionada: null, onSelecionar: () => undefined, ...extra,
  });
  it("a Camaras recebe a câmara da cena (com fov e vista) e a CaixasDeContexto as caixas", () => {
    const b = cena("Torneira X", "Torneira Lavatorio");
    const { result } = renderHook(() => Visualizador3D(props(b, { camara: b.camara, contexto: b.contexto })));
    const cams = achar(result.current, Camaras), caixas = achar(result.current, CaixasDeContexto);
    expect(cams).toHaveLength(1);
    expect((cams[0]!.props as { camara: unknown }).camara).toBe(b.camara);
    expect(caixas).toHaveLength(1);
    expect((caixas[0]!.props as { caixas: unknown }).caixas).toBe(b.contexto);
  });
  it("sem contexto, ou com a lista vazia, não monta cenário", () => {
    const b = cena("Torneira X", "Torneira Duche");
    for (const contexto of [undefined, null, [] as CaixaContexto[]]) {
      const { result } = renderHook(() => Visualizador3D(props(b, { camara: b.camara, contexto })));
      expect(achar(result.current, CaixasDeContexto)).toHaveLength(0);
    }
  });
  it("os comandos do zoom só montam quando se pedem", () => {
    const b = cena("Banheira Oval 170x75");
    expect(achar(renderHook(() => Visualizador3D(props(b))).result.current, ComandosDaVista)).toHaveLength(0);
    const ref = { current: null as ComandosVista | null };
    expect(achar(renderHook(() => Visualizador3D(props(b, { comandos: ref }))).result.current, ComandosDaVista)).toHaveLength(1);
  });
});
