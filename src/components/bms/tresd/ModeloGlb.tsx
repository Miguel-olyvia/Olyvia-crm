// BMLar Beta: desenha um modelo em ficheiro (GLB de public/bmg-modelos) dentro de uma cena do fiber. O catálogo e as medidas
// estão em modelosGlb.ts. Cada ficheiro carrega-se uma vez (cache do useLoader, pela classe do carregador e pelo endereço); cada
// instância usa um clone leve da cena: os nós são novos, as geometrias e os materiais são os do ficheiro, partilhados.
import { Component, useLayoutEffect, useMemo, type ErrorInfo, type ReactNode } from "react";
import { useThree } from "@react-three/fiber";
import { useGLTF } from "@react-three/drei";
import * as THREE from "three";
import type { GLTFLoader, GLTFLoaderPlugin } from "three-stdlib";
import { modeloGlbPorId, type ModeloGlb } from "./modelosGlb";

const GRAUS = Math.PI / 180;

/**
 * Ajusta o carregador: as texturas embutidas leem-se por um elemento de imagem (endereço blob: em img-src) e não por fetch()
 * (o ImageBitmapLoader, que o three usa por omissão, pediria blob: em connect-src, que a CSP de produção não deixa).
 */
export function ajustarCarregadorGlb(loader: GLTFLoader): void {
  loader.register((parser) => {
    const p = parser as unknown as { textureLoader: THREE.Loader; options: { manager: THREE.LoadingManager; crossOrigin: string } };
    const t = new THREE.TextureLoader(p.options.manager);
    t.setCrossOrigin(p.options.crossOrigin);
    p.textureLoader = t;
    return { name: "bmg_textura_por_imagem" } as unknown as GLTFLoaderPlugin; // o carregador só exige o nome
  });
}

/** Carrega um ficheiro sem Draco nem Meshopt: nada de pedidos a CDNs de terceiros (os nossos GLB não usam compressão). */
const useFicheiroGlb = (url: string) => useGLTF(url, false, false, ajustarCarregadorGlb);

const preparados = new WeakSet<THREE.Object3D>();
/**
 * Uma vez por ficheiro carregado: passa os materiais a iluminados, para os modelos terem luz e sombra como o resto da cena.
 * Kenney: vêm sem luz (KHR_materials_unlit = MeshBasicMaterial); passam a MeshStandardMaterial com a mesma cor e faces planas.
 * IA: a textura vem como emissiva com a cor base a preto (luz cozida); passa a textura de cor, com um pouco de brilho próprio.
 * Partilhada com as miniaturas (Miniatura.tsx), para o catálogo mostrar os modelos com a mesma cara que têm na cena.
 */
export function prepararCenaGlb(cena: THREE.Object3D): void {
  if (preparados.has(cena)) return;
  preparados.add(cena);
  const trocados = new Map<THREE.Material, THREE.Material>();
  const trocar = (m: THREE.Material): THREE.Material => {
    const ja = trocados.get(m);
    if (ja) return ja;
    let novo: THREE.Material = m;
    if (m instanceof THREE.MeshBasicMaterial) {
      novo = new THREE.MeshStandardMaterial({ color: m.color, map: m.map, roughness: 0.8, metalness: 0, flatShading: true, name: m.name });
      m.dispose();
    } else if (m instanceof THREE.MeshStandardMaterial && m.emissiveMap && !m.map && m.color.getHex() === 0) {
      m.map = m.emissiveMap;
      m.color.set("#FFFFFF");
      m.emissive.set("#FFFFFF");
      m.emissiveIntensity = 0.28;
      m.roughness = 0.85;
      m.metalness = 0;
      m.needsUpdate = true;
    }
    trocados.set(m, novo);
    return novo;
  };
  cena.traverse((o) => {
    const malha = o as THREE.Mesh;
    if (!malha.isMesh) return;
    malha.material = Array.isArray(malha.material) ? malha.material.map(trocar) : trocar(malha.material);
  });
}

// Fantasmas: um material de cada, partilhado por todos os modelos (vivem enquanto a aplicação vive, como a cache dos ficheiros).
// As cores e a transparência são as do fantasma dos modelos de peças (pecas3d.tsx: VERDE_CABE e VERMELHO_NAO).
const fantasma = (cor: string, opacity: number) =>
  new THREE.MeshStandardMaterial({ color: cor, transparent: true, opacity, depthWrite: false, roughness: 0.85, emissive: cor, emissiveIntensity: 0.25 });
const FANTASMA = { cabe: fantasma("#2FB36B", 0.5), naoCabe: fantasma("#E5484D", 0.45) };

// O material original de cada malha clonada (para voltar a ele depois de um fantasma ou de uma opacidade).
const materialOriginal = new WeakMap<THREE.Mesh, THREE.Material | THREE.Material[]>();

// Translúcidos (opacidade < 1): uma cópia por material e por opacidade (arredondada a 0,05), partilhada por todas as instâncias.
const translucidos = new WeakMap<THREE.Material, Map<number, THREE.Material>>();
function translucido(m: THREE.Material, opacidade: number): THREE.Material {
  const chave = Math.round(opacidade * 20) / 20;
  let porOpacidade = translucidos.get(m);
  if (!porOpacidade) { porOpacidade = new Map(); translucidos.set(m, porOpacidade); }
  let t = porOpacidade.get(chave);
  if (!t) {
    t = m.clone();
    t.transparent = true;
    t.opacity = chave;
    t.depthWrite = false;
    porOpacidade.set(chave, t);
  }
  return t;
}

// As cores (variantes): o material principal do modelo (o que cobre mais área) com outra cor; uma cópia por material e por cor.
const PRINCIPAL = new WeakMap<THREE.Object3D, THREE.Material | null>();
const PA = new THREE.Vector3(), PB = new THREE.Vector3(), PC = new THREE.Vector3();
/** O material que cobre mais área num modelo (o estofo do sofá, o tampo da mesa). Conta-se uma vez por ficheiro. */
function materialPrincipal(cena: THREE.Object3D): THREE.Material | null {
  if (PRINCIPAL.has(cena)) return PRINCIPAL.get(cena) ?? null;
  const area = new Map<THREE.Material, number>();
  cena.traverse((o) => {
    const malha = o as THREE.Mesh;
    if (!malha.isMesh) return;
    const g = malha.geometry, pos = g.getAttribute("position"), idx = g.getIndex();
    if (!pos) return;
    const mats = Array.isArray(malha.material) ? malha.material : [malha.material];
    const grupos = g.groups.length ? g.groups : [{ start: 0, count: idx ? idx.count : pos.count, materialIndex: 0 }];
    for (const gr of grupos) {
      const mat = mats[gr.materialIndex ?? 0];
      if (!mat) continue;
      let s = 0;
      const fim = Math.min(gr.start + gr.count, idx ? idx.count : pos.count);
      for (let i = gr.start; i + 2 < fim; i += 3) {
        PA.fromBufferAttribute(pos, idx ? idx.getX(i) : i);
        PB.fromBufferAttribute(pos, idx ? idx.getX(i + 1) : i + 1).sub(PA);
        PC.fromBufferAttribute(pos, idx ? idx.getX(i + 2) : i + 2).sub(PA);
        s += PB.cross(PC).length() / 2;
      }
      area.set(mat, (area.get(mat) ?? 0) + s);
    }
  });
  let melhor: THREE.Material | null = null, max = 0;
  area.forEach((s, m) => { if (s > max) { max = s; melhor = m; } });
  PRINCIPAL.set(cena, melhor);
  return melhor;
}
const tingidos = new WeakMap<THREE.Material, Map<string, THREE.Material>>();
/** O material com outra cor. Com textura (os ficheiros de atlas), a cor tinge-a; sem textura, passa a ser a cor. */
function tingido(m: THREE.Material, cor: string): THREE.Material {
  const comCor = m as THREE.MeshStandardMaterial;
  if (!comCor.color) return m;
  let porCor = tingidos.get(m);
  if (!porCor) { porCor = new Map(); tingidos.set(m, porCor); }
  let t = porCor.get(cor);
  if (!t) {
    const novo = comCor.clone();
    if (novo.map) novo.color.set("#FFFFFF").lerp(new THREE.Color(cor), 0.7);
    else novo.color.set(cor);
    t = novo;
    porCor.set(cor, t);
  }
  return t;
}

export interface PropsPecaGlb {
  /** A variante de cor (hex): pinta o material principal. */
  cor?: string | null;
  modelo: ModeloGlb;
  fantasma?: "cabe" | "naoCabe" | null;
  sombra?: boolean;
  opacidade?: number;
}

/**
 * Um modelo em ficheiro, centrado na origem, assente em y = 0 e com a frente para z positivo (rot 0), já à escala do mundo.
 * Suspende enquanto o ficheiro carrega: quem chama embrulha em <Suspense> (e em <ReservaGlb> para o caso de falhar).
 */
export function PecaGlb({ modelo, fantasma = null, sombra = false, opacidade = 1, cor = null }: PropsPecaGlb): JSX.Element {
  const { scene } = useFicheiroGlb(modelo.ficheiro);
  const invalidate = useThree((s) => s.invalidate);
  const clone = useMemo(() => {
    prepararCenaGlb(scene);
    return scene.clone(true); // Mesh.copy partilha a geometria e o material: só os nós são novos
  }, [scene]);

  // antes do primeiro quadro (o fantasma nunca aparece com as cores verdadeiras); no fim pede um quadro novo, porque a cena só
  // desenha a pedido: assim o modelo aparece logo que o ficheiro acaba de carregar
  useLayoutEffect(() => {
    clone.traverse((o) => {
      const malha = o as THREE.Mesh;
      if (!malha.isMesh) return;
      let original = materialOriginal.get(malha);
      if (!original) { original = malha.material; materialOriginal.set(malha, original); }
      const principal = cor ? materialPrincipal(scene) : null;
      const escolher = (m0: THREE.Material) => {
        const m = cor && m0 === principal ? tingido(m0, cor) : m0;
        return fantasma ? FANTASMA[fantasma] : opacidade < 1 ? translucido(m, opacidade) : m;
      };
      malha.material = Array.isArray(original) ? original.map(escolher) : escolher(original);
      malha.castShadow = sombra && !fantasma;
      malha.receiveShadow = sombra && !fantasma;
    });
    invalidate();
  }, [clone, scene, fantasma, sombra, opacidade, cor, invalidate]);

  return (
    <group rotation={[0, modelo.rotY * GRAUS, 0]} scale={modelo.escala}>
      <primitive object={clone} position={[-modelo.cx, -modelo.y0, -modelo.cz]} />
    </group>
  );
}

/** Começa já a carregar os ficheiros destes modelos (ids de modelosGlb.ts), para não haver espera quando aparecerem. */
export function precarregarGlb(ids: readonly string[]): void {
  for (const id of ids) {
    const m = modeloGlbPorId(id);
    if (m) useGLTF.preload(m.ficheiro, false, false, ajustarCarregadorGlb);
  }
}

/** Se o ficheiro falhar (404, rede, ficheiro estragado), mostra a reserva e regista um aviso, sem rebentar a cena. */
export class ReservaGlb extends Component<{ reserva: ReactNode; children: ReactNode }, { falhou: boolean }> {
  state = { falhou: false };
  static getDerivedStateFromError() {
    return { falhou: true };
  }
  componentDidCatch(erro: Error, info: ErrorInfo) {
    console.warn("BMLar 3D: um modelo em ficheiro não carregou; fica a reserva.", erro?.message ?? erro, info.componentStack?.slice(0, 300));
  }
  render() {
    return this.state.falhou ? this.props.reserva : this.props.children;
  }
}
