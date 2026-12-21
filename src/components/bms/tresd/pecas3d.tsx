// BMLar Beta: as peças 3D partilhadas pela cena do edifício (Cena3D.tsx) e pela cena do modo «Construir» (CenaConstruir.tsx).
// Importa three: só entra nos ficheiros do 3D, que se carregam à parte. O aspeto é o de um jogo de construção: formas boleadas,
// cores quentes, luz suave e sombras (o céu, o sol e o relvado estão em Ambiente.tsx).
//  - cada modelo do catálogo desenha-se com uma geometria FUNDIDA por acabamento, com a cor nos vértices (geometrias.ts), feita uma
//    vez por cena e por modelo; as paredes, as lajes e as escadas de um piso são uma malha cada (construir3d.ts);
//  - o chão das salas tem textura por acabamento, desenhada aqui (texturas.ts);
//  - materiais, geometrias e texturas são um de cada por cena (useRecursos) e libertam-se ao desmontar; nada se cria por desenho;
//  - os modelos com ficheiro (ModeloC.glb: GLB da Kenney ou feitos com IA) desenham-se com o ficheiro (ModeloGlb.tsx); enquanto
//    carrega, ou se falhar, vê-se o modelo de peças (a reserva);
//  - a cena desenha-se a pedido (frameloop="demand"): o que anima (o «pop» de um objeto pousado, o aceno de uma pessoa) pede os
//    desenhos enquanto dura e pára no fim; com «prefers-reduced-motion» não há animação.
import { Suspense, memo, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode, type RefObject } from "react";
import { Html } from "@react-three/drei";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { Y_CHAO, anguloDaAbertura, chaoDoPiso, geometriasDoChao, malhaDasLajes, malhaDasLigacoes, malhasDasParedes, malhasDoTelhado } from "./construir3d";
import { ALTURA_FIGURA, OMBRO, pecasDaFigura, pecasDoAtivo, pecasDoBraco, semMovimento, type PecaDesenho } from "./desenhos";
import { geometriaDaMoldura, geometriaDoModelo, libertarModelo, type GeometriasModelo } from "./geometrias";
import {
  ALT_PAREDE, ALTURAS_PAREDE, LARGURA_ABERTURA, TELHADO_POR_OMISSAO, corDoChao, modeloDoAtivo, modeloPorId, pegadaDaLigacao,
  type IdAcab, type IdChao, type IdPadrao, type ItemRef, type LigacaoC, type ObjetoC, type PisoC, type Ret, type TelhadoC,
} from "./regrasConstrucao";
import { VIDRO, encostarEtiqueta, type ColocacaoAtivo } from "./regrasPlanta";
import { criarTexturas } from "./texturas";
import { PecaGlb, ReservaGlb, precarregarGlb } from "./ModeloGlb";
import { modeloGlbPorId } from "./modelosGlb";
import { CORES_OBJETO, pecasComCor, type IdCorObjeto } from "./regrasVariantes";

export { Ambiente, type AmbienteProps } from "./Ambiente";
export { Marcador, type MarcadorProps, type TipoMarcador } from "./Marcador";
export { ALTURA_FIGURA };

export const AZUL = "#4462FF";
export const OSSO = "#F5F0E8";
export const TINTA = "#1B1D22";
/** O verde de «cabe aqui» e o vermelho de «aqui não»: a pré-visualização do que se vai pousar. */
export const VERDE_CABE = "#2FB36B";
export const VERMELHO_NAO = "#E5484D";

/** A cor do anel de estado à volta de um ativo. */
export type EstadoAnel = "verde" | "amarelo" | "vermelho" | "cinza";
const COR_ESTADO: Record<EstadoAnel, string> = { verde: "#34C77B", amarelo: "#F5B93A", vermelho: "#EF4B4B", cinza: "#A7ADB8" };
/** Quanto cada chão brilha (1 = baço). */
const RUGOSIDADE: Record<IdChao, number> = { madeira: 0.62, mosaico: 0.5, alcatifa: 1, cimento: 0.9, azulejo: 0.32, relva: 1 };

/** Materiais, geometrias e texturas partilhados por toda a cena (um de cada; libertam-se ao desmontar). */
export function useRecursos() {
  const r = useMemo(() => {
    const std = (cor: string, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color: cor, roughness: 0.85, metalness: 0, ...extra });
    // vidro: translúcido e sem escrever profundidade (não tapa o piso de baixo nem se tapa a si próprio)
    const vidro = (cor: string, opacity: number, extra: THREE.MeshStandardMaterialParameters = {}) => std(cor, { transparent: true, opacity, depthWrite: false, ...extra });
    // luz própria: marcas no chão e anéis, que não escurecem à sombra
    const luz = (cor: string, opacity = 1) => new THREE.MeshBasicMaterial({
      color: cor, toneMapped: false, transparent: opacity < 1, opacity, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    const comCor: THREE.MeshStandardMaterialParameters = { vertexColors: true };
    const mat = {
      laje: std("#FBF8F1"),
      lajeInvisivel: new THREE.MeshBasicMaterial({ visible: false }),
      chao: std("#F6EFE2"),
      chaoSel: std("#DCE2FF"),
      parede: std("#EFE8DA"),
      lajeVidro: vidro("#FFFFFF", VIDRO.laje),
      chaoVidro: vidro("#F6EFE2", VIDRO.chao),
      chaoSelVidro: vidro("#DCE2FF", Math.min(1, VIDRO.chao * 2)),
      paredeVidro: vidro("#EFE8DA", VIDRO.paredes),
      azulVidro: vidro(AZUL, Math.min(1, VIDRO.paredes * 1.5)),
      equip: std("#5B616C"),
      equipClaro: std("#C9CDD3"),
      grelha: std("#2A2D33"),
      extintor: std("#C8102E"),
      balcao: std("#FFFFFF"),
      azul: std(AZUL),
      alerta: std("#E5484D", { emissive: "#8A1A1A", emissiveIntensity: 0.5 }),
      invisivel: new THREE.MeshBasicMaterial({ visible: false }),
      modeloEspaco: new THREE.MeshBasicMaterial({ color: AZUL, transparent: true, opacity: 0.12, depthWrite: false }),
      janela: std("#FFFFFF", { ...comCor, transparent: true, opacity: 0.5, depthWrite: false, roughness: 0.15 }),
      folha: std("#D2A671"),
      fantasma: vidro(VERDE_CABE, 0.5, { emissive: VERDE_CABE, emissiveIntensity: 0.25 }),
      fantasmaMau: vidro(VERMELHO_NAO, 0.45, { emissive: VERMELHO_NAO, emissiveIntensity: 0.25 }),
      linha: new THREE.LineBasicMaterial({ color: "#A89F8E" }),
      linhaSel: new THREE.LineBasicMaterial({ color: AZUL }),
      linhaSuave: new THREE.LineBasicMaterial({ color: "#FFFFFF", transparent: true, opacity: 0.38 }),
      linhaForte: new THREE.LineBasicMaterial({ color: "#FFFFFF", transparent: true, opacity: 0.8 }),
      linhaPisoAbaixo: new THREE.LineBasicMaterial({ color: "#5E78FF" }),
      // os modelos fundidos (a cor vem dos vértices): mate, metal, vidro e luz; e os mesmos com o realce de «escolhido»
      modelo: std("#FFFFFF", { ...comCor, roughness: 0.78 }),
      modeloSel: std("#FFFFFF", { ...comCor, roughness: 0.78, emissive: AZUL, emissiveIntensity: 0.3 }),
      modeloMetal: std("#FFFFFF", { ...comCor, roughness: 0.3, metalness: 0.35 }),
      modeloMetalSel: std("#FFFFFF", { ...comCor, roughness: 0.3, metalness: 0.35, emissive: AZUL, emissiveIntensity: 0.3 }),
      modeloVidro: std("#FFFFFF", { ...comCor, transparent: true, opacity: 0.42, depthWrite: false, roughness: 0.12 }),
      modeloLuz: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
      // o que se constrói: paredes, lajes, escadas (a cor vem dos vértices)
      paredes: std("#FFFFFF", { ...comCor, roughness: 0.92 }),
      paredesVidro: vidro("#FFFFFF", VIDRO.paredes, comCor),
      lajesVidro: vidro("#FFFFFF", VIDRO.laje, comCor),
      // o que está escolhido e o estado dos ativos: marcas luminosas no chão
      // o que está pendurado acima das paredes cortadas: uma haste fina até ao chão e uma marca no chão (onde está, visto de cima)
      haste: std("#B9B2A4", { roughness: 0.6 }),
      marcaChao: luz(TINTA, 0.16),
      realce: luz(AZUL),
      realceChao: luz(AZUL, 0.14),
      realceBom: luz(VERDE_CABE),
      realceMau: luz(VERMELHO_NAO),
      estadoVerde: luz(COR_ESTADO.verde, 0.95),
      estadoAmarelo: luz(COR_ESTADO.amarelo, 0.95),
      estadoVermelho: luz(COR_ESTADO.vermelho, 0.95),
      estadoCinza: luz(COR_ESTADO.cinza, 0.9),
    };
    const caixa = new THREE.BoxGeometry(1, 1, 1);
    caixa.translate(0, 0.5, 0); // a base no chão: escala em y = altura
    const geo = {
      caixa,
      arestas: new THREE.EdgesGeometry(caixa),
      cil: new THREE.CylinderGeometry(1, 1, 1, 18).translate(0, 0.5, 0),
      sinal: new THREE.OctahedronGeometry(0.22),
      /** Um quadrado de 1 m deitado no chão, virado para cima. */
      plano: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
      /** Um anel de raio 1 deitado no chão. */
      anel: new THREE.RingGeometry(0.86, 1, 48).rotateX(-Math.PI / 2),
    };
    // as cores soltas (um material por cor, opaco ou de vidro, feito quando é preciso)
    const cores = new Map<string, THREE.MeshStandardMaterial>();
    const cor = (hex: string, translucido = false) => {
      const chave = `${hex}|${translucido ? 1 : 0}`;
      let m = cores.get(chave);
      if (!m) { m = translucido ? vidro(hex, Math.min(1, VIDRO.chao * 2)) : std(hex); cores.set(chave, m); }
      return m;
    };
    const tex = criarTexturas();
    // o chão de cada acabamento, com a sua textura (opaco, ou de vidro na vista «Todos»)
    const chaos = new Map<string, THREE.MeshStandardMaterial>();
    const chao = (id: IdChao, translucido = false) => {
      const chave = `${id}|${translucido ? 1 : 0}`;
      let m = chaos.get(chave);
      if (!m) {
        const map = tex.chao(id);
        m = std(map ? "#FFFFFF" : corDoChao(id), {
          map, roughness: RUGOSIDADE[id] ?? 0.85, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1,
          ...(translucido ? { transparent: true, opacity: Math.min(1, VIDRO.chao * 2), depthWrite: false } : {}),
        });
        chaos.set(chave, m);
      }
      return m;
    };
    // as paredes com padrão (tijolo, pedra, papel...): a textura do padrão, com a cor dos vértices por cima (o realce azul)
    const parede = (id: IdPadrao, translucido = false) => {
      const chave = `parede:${id}|${translucido ? 1 : 0}`;
      let m = chaos.get(chave);
      if (!m) {
        m = std("#FFFFFF", { ...comCor, map: tex.parede(id), roughness: 0.9, ...(translucido ? { transparent: true, opacity: VIDRO.paredes, depthWrite: false } : {}) });
        chaos.set(chave, m);
      }
      return m;
    };
    // o telhado: as telhas em cinzento, com a cor do telhado nos vértices (vê-se dos dois lados: o beiral por baixo)
    const telhado = () => {
      let m = chaos.get("telhado");
      if (!m) { m = std("#FFFFFF", { ...comCor, map: tex.telhas(), roughness: 0.78, side: THREE.DoubleSide }); chaos.set("telhado", m); }
      return m;
    };
    // as geometrias fundidas: uma vez por modelo do catálogo e por desenho feito aqui (pessoas, equipamentos sem modelo)
    const fundidas = new Map<string, GeometriasModelo | null>();
    const desenho = (chave: string, pecas: () => readonly PecaDesenho[], semPesoNoChao = false): GeometriasModelo | null => {
      if (!fundidas.has(chave)) {
        let g: GeometriasModelo | null = null;
        try { g = geometriaDoModelo(pecas(), semPesoNoChao); } catch (e) { console.warn("[3D] um modelo não se conseguiu desenhar:", chave, e); }
        fundidas.set(chave, g);
      }
      return fundidas.get(chave) ?? null;
    };
    /** O modelo fundido; com `cor`, a variante (a cor principal trocada: regrasVariantes). */
    const modelo = (id: string, corObjeto?: IdCorObjeto | null): GeometriasModelo | null => {
      const m = modeloPorId(id);
      if (!m) return null;
      return corObjeto ? desenho(`modelo:${m.id}:${corObjeto}`, () => pecasComCor(m, corObjeto)) : desenho(`modelo:${m.id}`, () => m.pecas);
    };
    return { mat, geo, cor, cores, chao, chaos, parede, telhado, modelo, desenho, fundidas, tex };
  }, []);
  useEffect(() => () => {
    Object.values(r.mat).forEach((m) => m.dispose());
    Object.values(r.geo).forEach((g) => g.dispose());
    r.cores.forEach((m) => m.dispose());
    r.cores.clear();
    r.chaos.forEach((m) => m.dispose());
    r.chaos.clear();
    r.fundidas.forEach((g) => g && libertarModelo(g));
    r.fundidas.clear();
    r.tex.dispose();
  }, [r]);
  return r;
}
export type Recursos = ReturnType<typeof useRecursos>;

/** Liberta o que se fez à medida (uma geometria, várias) quando muda ou quando a peça sai. */
function useLibertar<T>(valor: T, libertar: (v: T) => void) {
  const fn = useRef(libertar);
  fn.current = libertar;
  useEffect(() => () => fn.current(valor), [valor]);
}

/** Uma caixa com a base em (x, y, z); com `arestas`, as linhas finas por cima. */
export function Caixa({ r, mat, x, y, z, l, a, p, arestas = true, sel = false, rotY = 0 }: { r: Recursos; mat: THREE.Material; x: number; y: number; z: number; l: number; a: number; p: number; arestas?: boolean; sel?: boolean; rotY?: number }) {
  const solida = !mat.transparent && mat.visible;
  return (
    <group position={[x, y, z]} rotation={[0, rotY, 0]} scale={[l, a, p]}>
      <mesh geometry={r.geo.caixa} material={mat} castShadow={solida} receiveShadow={solida} />
      {arestas ? <lineSegments geometry={r.geo.arestas} material={sel ? r.mat.linhaSel : r.mat.linha} /> : null}
    </group>
  );
}

/** A moldura luminosa que marca no chão o que está escolhido (ou onde se vai pousar): um retângulo de cantos redondos. */
export function Moldura({ x, y, z, larg, prof, rotY = 0, material }: { x: number; y: number; z: number; larg: number; prof: number; rotY?: number; material: THREE.Material }) {
  const l = Math.round(larg * 100) / 100, p = Math.round(prof * 100) / 100;
  const geo = useMemo(() => geometriaDaMoldura(l, p), [l, p]);
  useLibertar(geo, (g) => g.dispose());
  return <mesh geometry={geo} material={material} position={[x, y, z]} rotation={[0, rotY, 0]} renderOrder={4} />;
}

/** As malhas de um modelo fundido: uma por acabamento. `fantasma` pinta tudo de uma cor só, translúcida. */
function Malhas({ r, g, sel = false, fantasma = null, sombra = true }: { r: Recursos; g: GeometriasModelo; sel?: boolean; fantasma?: "bom" | "mau" | null; sombra?: boolean }) {
  if (fantasma) {
    const m = fantasma === "bom" ? r.mat.fantasma : r.mat.fantasmaMau;
    return (
      <>
        {g.mate ? <mesh geometry={g.mate} material={m} renderOrder={6} /> : null}
        {g.metal ? <mesh geometry={g.metal} material={m} renderOrder={6} /> : null}
        {g.vidro ? <mesh geometry={g.vidro} material={m} renderOrder={6} /> : null}
        {g.luz ? <mesh geometry={g.luz} material={m} renderOrder={6} /> : null}
      </>
    );
  }
  return (
    <>
      {g.mate ? <mesh geometry={g.mate} material={sel ? r.mat.modeloSel : r.mat.modelo} castShadow={sombra} receiveShadow /> : null}
      {g.metal ? <mesh geometry={g.metal} material={sel ? r.mat.modeloMetalSel : r.mat.modeloMetal} castShadow={sombra} receiveShadow /> : null}
      {g.luz ? <mesh geometry={g.luz} material={r.mat.modeloLuz} /> : null}
      {g.vidro ? <mesh geometry={g.vidro} material={r.mat.modeloVidro} renderOrder={2} /> : null}
    </>
  );
}

/** O ressalto do «pop»: passa um pouco de 1 e volta. */
const ressalto = (k: number) => { const c1 = 2.4, c3 = c1 + 1; return 1 + c3 * (k - 1) ** 3 + c1 * (k - 1) ** 2; };
const DURA_POP = 260;

/** O «pop» de um objeto acabado de pousar: cresce com ressalto em cerca de um quarto de segundo e pára. */
function Pop({ alvo }: { alvo: RefObject<THREE.Group> }) {
  const invalidate = useThree((s) => s.invalidate);
  const anima = useRef<{ t0: number | null } | null>(null);
  useLayoutEffect(() => {
    const g = alvo.current;
    if (!g || semMovimento()) return;
    anima.current = { t0: null };
    g.scale.setScalar(0.55);
    invalidate();
    return () => { anima.current = null; g.scale.setScalar(1); };
  }, [alvo, invalidate]);
  useFrame(() => {
    const a = anima.current, g = alvo.current;
    if (!a || !g) return;
    const agora = performance.now();
    if (a.t0 == null) a.t0 = agora;
    const k = Math.min(1, (agora - a.t0) / DURA_POP);
    if (k >= 1) { g.scale.setScalar(1); anima.current = null; return; }
    // estica um nada mais em altura do que para os lados
    const s = 0.55 + 0.45 * ressalto(k);
    g.scale.set(s, 0.55 + 0.45 * ressalto(Math.min(1, k * 1.12)), s);
    invalidate();
  });
  return null;
}

const BRACO_DESCANSO = 0.14;

/** O aceno de uma pessoa: de vez em quando levanta o braço, acena e dá um saltinho; entre acenos a cena fica parada. */
function Aceno({ corpo, ombro }: { corpo: RefObject<THREE.Group>; ombro: RefObject<THREE.Group> }) {
  const invalidate = useThree((s) => s.invalidate);
  const estado = useRef({ inicio: 0, ativo: false });
  useEffect(() => {
    if (semMovimento()) return;
    const c = corpo.current, o = ombro.current, e = estado.current;
    let espera = 0;
    const acenar = () => {
      e.inicio = performance.now();
      e.ativo = true;
      invalidate();
      espera = window.setTimeout(acenar, 4400 + Math.random() * 1800);
    };
    espera = window.setTimeout(acenar, 400 + Math.random() * 2400);
    return () => {
      window.clearTimeout(espera);
      e.ativo = false;
      if (c) c.position.y = 0;
      if (o) o.rotation.z = BRACO_DESCANSO;
    };
  }, [corpo, ombro, invalidate]);
  useFrame(() => {
    const e = estado.current, c = corpo.current, o = ombro.current;
    if (!e.ativo || !c || !o) return;
    const seg = (performance.now() - e.inicio) / 1000, k = seg / 1.5;
    if (k >= 1) { e.ativo = false; c.position.y = 0; o.rotation.z = BRACO_DESCANSO; return; }
    // o braço sobe depressa, acena e desce no fim
    const cima = Math.min(1, k * 5) * Math.min(1, (1 - k) * 5);
    const suave = cima * cima * (3 - 2 * cima);
    o.rotation.z = BRACO_DESCANSO + suave * (2.45 + Math.sin(seg * 15) * 0.32);
    c.position.y = Math.abs(Math.sin(k * Math.PI * 2)) * 0.07 * suave;
    invalidate();
  });
  return null;
}

/**
 * A figura de uma pessoa, de formas redondas (o técnico de colete e capacete; quem está no posto, de casaco azul), com os pés em
 * (x, y, z) e virada para z positivo (`rot` roda-a, em graus, como os objetos). `animada`: acena e saltita de vez em quando.
 */
export function Figura({ r, x, y, z, tecnico, animada = false, rot = 0, cores }: {
  r: Recursos; x: number; y: number; z: number; tecnico: boolean; animada?: boolean; rot?: number;
  /** A roupa, as calças e o cabelo (as pessoas a viver são todas diferentes); sem isto, as cores de sempre. */
  cores?: { roupa: string; calca: string; cabelo: string };
}) {
  const corpo = useRef<THREE.Group>(null), ombro = useRef<THREE.Group>(null);
  const sufixo = cores && !tecnico ? `:${cores.roupa}${cores.calca}${cores.cabelo}` : "";
  const g = r.desenho((tecnico ? "figura:tecnico" : "figura:posto") + sufixo, () => pecasDaFigura(tecnico, cores));
  const braco = r.desenho((tecnico ? "braco:tecnico" : "braco:posto") + (cores && !tecnico ? `:${cores.roupa}` : ""), () => pecasDoBraco(tecnico, cores?.roupa), true);
  if (!g) return null;
  return (
    <group position={[x, y, z]} rotation={[0, (-rot * Math.PI) / 180, 0]}>
      <group ref={corpo}>
        <Malhas r={r} g={g} />
        {braco ? (
          <group ref={ombro} position={[OMBRO.x, OMBRO.y, OMBRO.z]} rotation={[0, 0, BRACO_DESCANSO]}>
            <Malhas r={r} g={braco} />
          </group>
        ) : null}
      </group>
      {animada ? <Aceno corpo={corpo} ombro={ombro} /> : null}
    </group>
  );
}

/** Etiqueta em HTML por cima de um ponto do 3D (não apanha toques: a câmara continua a rodar por baixo). */
const PONTO_ETIQUETA = new THREE.Vector3();

export function Etiqueta({ x, y, z, children, destaque = false, meiaLargura }: {
  x: number; y: number; z: number; children: ReactNode; destaque?: boolean;
  /** Com a meia largura (px), a etiqueta fica inteira dentro da moldura quando o ponto está junto a uma borda. */
  meiaLargura?: number;
}) {
  // calculatePosition do drei (Html): o ponto projetado no ecrã; aqui encosta-se para dentro da moldura
  const calcular = useMemo(
    () => meiaLargura == null ? undefined : (el: THREE.Object3D, camera: THREE.Camera, size: { width: number; height: number }) => {
      const p = PONTO_ETIQUETA.setFromMatrixPosition(el.matrixWorld).project(camera);
      return encostarEtiqueta(p.x * (size.width / 2) + size.width / 2, -(p.y * (size.height / 2)) + size.height / 2, size.width, size.height, meiaLargura, destaque ? 24 : 12);
    },
    [meiaLargura, destaque],
  );
  return (
    <Html position={[x, y, z]} center zIndexRange={[20, 0]} pointerEvents="none" style={{ pointerEvents: "none" }} calculatePosition={calcular}>
      <div
        className={
          destaque
            ? "pointer-events-none max-w-[220px] whitespace-normal border border-primary bg-background px-2 py-1 text-xs leading-snug text-foreground"
            : "pointer-events-none max-w-[200px] whitespace-nowrap border border-border bg-background/95 px-1.5 py-0.5 text-[11px] leading-snug text-foreground"
        }
      >
        {children}
      </div>
    </Html>
  );
}

const MAT_ESTADO = { verde: "estadoVerde", amarelo: "estadoAmarelo", vermelho: "estadoVermelho", cinza: "estadoCinza" } as const;

/**
 * O desenho de um equipamento ou de um posto (sem o alvo de toque), com a base em (x, b, z).
 *  - se o catálogo tem um modelo para a forma do ativo (modeloDoAtivo), é esse que se desenha, no seu tamanho; senão, o desenho
 *    daqui, à medida do ativo (desenhos.ts);
 *  - `rot` roda-o, em graus, como os objetos do catálogo (a frente é o lado de z positivo);
 *  - `estado` põe um anel de cor no chão à volta dele (verde, amarelo, vermelho ou cinza); `yChao` é a altura do chão quando o
 *    ativo está pendurado (sem ele, o anel fica à altura da base).
 */
export function FormaEquipamento({ r, c, x, b, z, sel, rot = 0, estado = null, yChao }: {
  r: Recursos; c: Pick<ColocacaoAtivo, "forma" | "larg" | "prof" | "alt"> & { modelo?: string }; x: number; b: number; z: number; sel: boolean;
  rot?: number; estado?: EstadoAnel | null; yChao?: number;
}) {
  // o modelo que a ficha pede (um chiller, um gerador: ColocacaoAtivo.modelo) ou, sem ele, o da forma
  const m = (c.modelo ? modeloPorId(c.modelo) : undefined) ?? modeloDoAtivo(c.forma);
  const g = m ? null : r.desenho(`ativo:${c.forma}:${c.larg}:${c.prof}:${c.alt}`, () => pecasDoAtivo(c.forma, c.larg, c.prof, c.alt));
  const larg = m?.larg ?? c.larg, prof = m?.prof ?? c.prof;
  const deitado = Math.round(rot / 90) % 2 !== 0;
  const rad = (-rot * Math.PI) / 180, chao = yChao ?? b, raio = Math.hypot(larg, prof) / 2 + 0.2;
  return (
    <group>
      {m ? <ObjetoGenerico r={r} modelo={m.id} x={x} y={b} z={z} rot={rot} sel={sel} paredes={ALT_PAREDE} /> : g ? (
        <>
          <group position={[x, b, z]} rotation={[0, rad, 0]}><Malhas r={r} g={g} sel={sel} /></group>
          {sel ? <Moldura x={x} y={chao + 0.04} z={z} larg={(deitado ? prof : larg) + 0.3} prof={(deitado ? larg : prof) + 0.3} material={r.mat.realce} /> : null}
        </>
      ) : null}
      {c.forma === "balcao" ? (
        <group position={[x, chao, z]} rotation={[0, rad, 0]}><Figura r={r} x={0} y={0} z={-prof / 2 - 0.42} tecnico={false} /></group>
      ) : null}
      {estado ? <mesh geometry={r.geo.anel} material={r.mat[MAT_ESTADO[estado]]} position={[x, chao + 0.03, z]} scale={[raio, 1, raio]} renderOrder={3} /> : null}
    </group>
  );
}

/** Os modelos em ficheiro translúcidos nos pisos de vidro (vista «Todos»), como as paredes. */
const OPACIDADE_VIDRO = Math.min(1, VIDRO.paredes * 1.5);

/**
 * Um objeto do catálogo: o modelo fundido à volta do centro da pegada, rodado em graus (`rot`: 90 = um quarto de volta no sentido
 * dos ponteiros, visto de cima). Projeta e recebe sombra. Se o modelo tem ficheiro (`glb`), desenha-se o ficheiro, com o modelo de
 * peças como reserva enquanto carrega ou se falhar.
 *  - `fantasma`: a pré-visualização antes de pousar, translúcida, a verde (cabe) ou a vermelho (não se pode pôr aqui);
 *  - `sel`: escolhido (uma moldura luminosa no chão e um leve realce);
 *  - `nasceu`: o objeto acabou de ser pousado e faz um «pop». Para repetir, muda-se o valor (uma chave nova) ou volta-se a falso;
 *  - `vidro`: o piso está translúcido (vista «Todos»): o ficheiro desenha-se translúcido e sem sombra;
 *  - `paredes`: a altura a que as paredes se mostram; o que está pendurado acima dela (ModeloC.elev) leva uma haste até ao chão.
 */
export const ObjetoGenerico = memo(function ObjetoGenerico({ r, modelo, x, y, z, rot, sel = false, fantasma = null, nasceu = false, vidro = false, paredes, cor = null }: {
  r: Recursos; modelo: string; x: number; y: number; z: number; rot: number; sel?: boolean;
  /** A variante de cor (nos modelos de peças troca a cor principal; nos de ficheiro, o material principal). */
  cor?: IdCorObjeto | null;
  fantasma?: "bom" | "mau" | null;
  nasceu?: boolean | string | number | null;
  vidro?: boolean;
  paredes?: number;
}) {
  const corpo = useRef<THREE.Group>(null);
  const m = modeloPorId(modelo);
  const g = m ? r.modelo(m.id, cor) : null;
  const ficheiro = m?.glb ? modeloGlbPorId(m.glb) : undefined;
  if (!m || (!g && !ficheiro)) return null;
  const deitado = Math.round(rot / 90) % 2 !== 0;
  const larg = (deitado ? m.prof : m.larg) + 0.3, prof = (deitado ? m.larg : m.prof) + 0.3;
  const reserva = g ? <Malhas r={r} g={g} sel={sel} fantasma={fantasma} sombra={!m.tapete} /> : null;
  const elev = m.elev ?? 0;
  const flutua = elev > 0.3 && (paredes ?? 0) < elev - 0.05;
  return (
    <group position={[x, y, z]}>
      <group ref={corpo} rotation={[0, (-rot * Math.PI) / 180, 0]}>
        {ficheiro ? (
          <ReservaGlb reserva={reserva}>
            <Suspense fallback={reserva}>
              <group position={[0, elev, 0]} scale={m.escalaGlb ?? 1}>
                <PecaGlb
                  modelo={ficheiro}
                  fantasma={fantasma === "bom" ? "cabe" : fantasma === "mau" ? "naoCabe" : null}
                  sombra={!m.tapete && !vidro}
                  opacidade={vidro && !fantasma ? OPACIDADE_VIDRO : 1}
                  cor={cor ? CORES_OBJETO.find((c) => c.id === cor)?.cor ?? null : null}
                />
              </group>
            </Suspense>
          </ReservaGlb>
        ) : reserva}
        {flutua ? (
          // a haste encostada às costas (onde estaria a parede) e a marca da pegada no chão
          <>
            <mesh geometry={r.geo.cil} material={r.mat.haste} position={[0, 0, -m.prof / 2 + 0.02]} scale={[0.012, elev, 0.012]} />
            <mesh geometry={r.geo.plano} material={r.mat.marcaChao} position={[0, 0.02, 0]} scale={[m.larg, 1, m.prof]} renderOrder={3} />
          </>
        ) : null}
      </group>
      {fantasma ? <Moldura x={0} y={0.04} z={0} larg={larg} prof={prof} material={fantasma === "bom" ? r.mat.realceBom : r.mat.realceMau} /> : null}
      {sel && !fantasma ? <Moldura x={0} y={0.04} z={0} larg={larg} prof={prof} material={r.mat.realce} /> : null}
      {nasceu && !fantasma ? <Pop key={String(nasceu)} alvo={corpo} /> : null}
    </group>
  );
});

/** As linhas do contorno de um retângulo no chão. */
export function ContornoChao({ x0, z0, x1, z1, y, material }: { x0: number; z0: number; x1: number; z1: number; y: number; material: THREE.Material }) {
  const ref = useRef<THREE.BufferGeometry>(null);
  const pontos = useMemo(() => new Float32Array([x0, y, z0, x1, y, z0, x1, y, z0, x1, y, z1, x1, y, z1, x0, y, z1, x0, y, z1, x0, y, z0]), [x0, z0, x1, z1, y]);
  useEffect(() => { ref.current?.computeBoundingSphere(); }, [pontos]);
  return (
    <lineSegments material={material}>
      <bufferGeometry ref={ref}>
        <bufferAttribute attach="attributes-position" args={[pontos, 3]} />
      </bufferGeometry>
    </lineSegments>
  );
}

const SEM_BURACOS: readonly Ret[] = [];
const ALTURA_PAREDE_INTEIRA = ALTURAS_PAREDE.cima;
const SEM_LIGACOES: readonly LigacaoC[] = [];

/**
 * Um piso construído à mão, em coordenadas absolutas (quem o usa põe-no no sítio com um grupo): o chão de cada sala com a textura
 * do acabamento, as paredes com a tinta de cada sala (rodapé, portas com aro e folha, janelas com caixilho e vidro), as escadas e
 * os elevadores, e os objetos.
 *  - `vidro`: piso translúcido (vista «Todos», com outro piso por baixo);
 *  - `alt`: a altura a que as paredes se mostram: 0,15 «em baixo» (só o rasto e a marca das portas e janelas), 1,3 «a meio»
 *    (cortadas, por omissão) e 2,8 «em cima» (inteiras, até à laje do piso de cima, com a padieira por cima dos vãos);
 *  - `fachada`, `zonasTelhado` e `estiloTelhado`: o acabamento de fora e o telhado (com as paredes inteiras);
 *  - `buracos`: os buracos no chão (a pegada das escadas e dos elevadores do piso de baixo: regrasConstrucao.buracosDoPiso);
 *  - `alturaPiso`: até onde sobem as escadas (a distância ao piso de cima; 3 m por omissão).
 */
export function PisoConstruido({ r, piso, y, vidro = false, sel = null, salaSel = null, alt = ALT_PAREDE, escondido = null, buracos = SEM_BURACOS, alturaPiso = 3, nasceu = null, fachada = null, zonasTelhado = null, estiloTelhado = TELHADO_POR_OMISSAO, vistaRecorte = null }: {
  r: Recursos; piso: PisoC; y: number; vidro?: boolean;
  /** Paredes recortadas: para onde a câmara olha (as paredes da frente baixam). Sem isto, todas com `alt`. */
  vistaRecorte?: { dx: number; dz: number } | null;
  /** O acabamento de fora das paredes que não têm o seu (Construcao.fachada). */
  fachada?: IdAcab | null;
  /** O que deste piso leva telhado (regrasAcabamentos.zonasATelhar; só se desenha com as paredes inteiras). Sem isto, não há telhado. */
  zonasTelhado?: readonly Ret[] | null;
  estiloTelhado?: TelhadoC;
  /** O item escolhido no modo «Construir» (fica realçado a azul). */
  sel?: ItemRef | null;
  /** A sala a realçar (na ficha: a do ativo «espaço» escolhido). */
  salaSel?: string | null;
  alt?: number;
  /** Um objeto que não se desenha aqui (está a ser arrastado e desenha-se à parte). */
  escondido?: string | null;
  buracos?: readonly Ret[];
  alturaPiso?: number;
  /** O id do objeto acabado de pousar (faz o «pop»). */
  nasceu?: string | null;
}) {
  const { salas, paredes, aberturas, objetos } = piso;
  const ligacoes = piso.ligacoes ?? SEM_LIGACOES;
  const eSel = (tipo: ItemRef["tipo"], id: string) => sel?.tipo === tipo && sel.id === id;
  const salaEscolhida = sel?.tipo === "sala" ? sel.id : null;
  const paredeEscolhida = sel?.tipo === "parede" ? sel.id : null;
  const ligacaoEscolhida = sel?.tipo === "ligacao" ? sel.id : null;
  const aberturaEscolhida = sel?.tipo === "abertura" ? aberturas.find((a) => a.id === sel.id) : undefined;

  // tudo o que é fixo num piso são quatro ou cinco malhas, refeitas só quando o que as faz muda (arrastar um objeto não as refaz)
  const chao = useMemo(() => chaoDoPiso(salas, buracos), [salas, buracos]);
  const lajes = useMemo(() => malhaDasLajes(chao), [chao]);
  const chaos = useMemo(() => geometriasDoChao(chao), [chao]);
  const vdx = vistaRecorte?.dx ?? null, vdz = vistaRecorte?.dz ?? null;
  const muros = useMemo(
    () => malhasDasParedes(
      { salas, paredes, aberturas }, alt, { salas: [salaEscolhida, salaSel], parede: paredeEscolhida }, fachada,
      vdx != null && vdz != null ? { vista: { dx: vdx, dz: vdz }, baixa: ALTURAS_PAREDE.baixo } : null,
    ),
    [salas, paredes, aberturas, alt, salaEscolhida, salaSel, paredeEscolhida, fachada, vdx, vdz],
  );
  const sobe = useMemo(() => malhaDasLigacoes(ligacoes, alturaPiso, alt, ligacaoEscolhida), [ligacoes, alturaPiso, alt, ligacaoEscolhida]);
  // o telhado assenta no cimo das paredes: só com as paredes inteiras (e não num piso de vidro)
  const comTelhado = !!zonasTelhado?.length && !vidro && alt >= ALTURA_PAREDE_INTEIRA - 0.01;
  const { forma: formaTelhado, cor: corTelhado } = estiloTelhado;
  const cobertura = useMemo(
    () => (comTelhado && zonasTelhado ? malhasDoTelhado(zonasTelhado, { forma: formaTelhado, cor: corTelhado }, alt, fachada) : null),
    [comTelhado, zonasTelhado, formaTelhado, corTelhado, alt, fachada],
  );
  useLibertar(lajes, (g) => g?.dispose());
  useLibertar(chaos, (l) => l.forEach((c) => c.geo.dispose()));
  useLibertar(muros, (m) => { m.opaca?.dispose(); m.vidro?.dispose(); m.padroes.forEach((p) => p.geo.dispose()); });
  useLibertar(sobe, (g) => g?.dispose());
  useLibertar(cobertura, (c) => { c?.telhas?.dispose(); c?.resto?.dispose(); });
  const anguloAbertura = useMemo(
    () => (aberturaEscolhida ? anguloDaAbertura({ salas, paredes, aberturas }, aberturaEscolhida) : 0),
    [aberturaEscolhida, salas, paredes, aberturas],
  );
  const ligacaoSel = ligacaoEscolhida ? ligacoes.find((l) => l.id === ligacaoEscolhida) : undefined;
  // os ficheiros dos modelos do piso começam a carregar todos de uma vez (e não um a um, à medida que cada objeto aparece)
  const ficheiros = useMemo(() => [...new Set(objetos.map((o) => modeloPorId(o.modelo)?.glb).filter((g): g is string => !!g))].sort().join(","), [objetos]);
  useEffect(() => { if (ficheiros) precarregarGlb(ficheiros.split(",")); }, [ficheiros]);
  const pegadaLigacao = ligacaoSel ? pegadaDaLigacao(ligacaoSel) : null;

  return (
    <group position={[0, y, 0]}>
      {lajes ? <mesh geometry={lajes} material={vidro ? r.mat.lajesVidro : r.mat.paredes} castShadow={!vidro} receiveShadow={!vidro} /> : null}
      {chaos.map((c) => <mesh key={c.id} geometry={c.geo} material={r.chao(c.id, vidro)} receiveShadow={!vidro} />)}
      {muros.opaca ? <mesh geometry={muros.opaca} material={vidro ? r.mat.paredesVidro : r.mat.paredes} castShadow={!vidro} receiveShadow={!vidro} /> : null}
      {muros.padroes.map((p) => <mesh key={p.id} geometry={p.geo} material={r.parede(p.id, vidro)} castShadow={!vidro} receiveShadow={!vidro} />)}
      {muros.vidro ? <mesh geometry={muros.vidro} material={r.mat.janela} renderOrder={2} /> : null}
      {sobe ? <mesh geometry={sobe} material={r.mat.paredes} castShadow receiveShadow /> : null}
      {cobertura?.telhas ? <mesh geometry={cobertura.telhas} material={r.telhado()} castShadow receiveShadow /> : null}
      {cobertura?.resto ? <mesh geometry={cobertura.resto} material={r.mat.paredes} castShadow receiveShadow /> : null}

      {salas.map((s) => (s.id === salaEscolhida || s.id === salaSel ? (
        <group key={s.id}>
          <mesh geometry={r.geo.plano} material={r.mat.realceChao} position={[s.x + s.larg / 2, Y_CHAO + 0.012, s.z + s.prof / 2]} scale={[s.larg, 1, s.prof]} renderOrder={3} />
          <Moldura x={s.x + s.larg / 2} y={Y_CHAO + 0.02} z={s.z + s.prof / 2} larg={Math.max(0.4, s.larg - 0.22)} prof={Math.max(0.4, s.prof - 0.22)} material={r.mat.realce} />
        </group>
      ) : null))}
      {aberturaEscolhida ? (
        <>
          <Moldura x={aberturaEscolhida.x} y={Y_CHAO + 0.03} z={aberturaEscolhida.z} larg={LARGURA_ABERTURA[aberturaEscolhida.tipo] + 0.3} prof={0.8} rotY={-anguloAbertura} material={r.mat.realce} />
          <mesh geometry={r.geo.cil} material={r.mat.azul} position={[aberturaEscolhida.x, alt + 0.1, aberturaEscolhida.z]} scale={[0.09, 0.09, 0.09]} />
        </>
      ) : null}
      {pegadaLigacao ? (
        <Moldura
          x={(pegadaLigacao.x0 + pegadaLigacao.x1) / 2} y={Y_CHAO + 0.03} z={(pegadaLigacao.z0 + pegadaLigacao.z1) / 2}
          larg={pegadaLigacao.x1 - pegadaLigacao.x0 + 0.3} prof={pegadaLigacao.z1 - pegadaLigacao.z0 + 0.3} material={r.mat.realce}
        />
      ) : null}

      {objetos.map((o: ObjetoC) => (o.id === escondido ? null : (
        <ObjetoGenerico key={o.id} r={r} modelo={o.modelo} x={o.x} y={0} z={o.z} rot={o.rot} sel={eSel("objeto", o.id)} nasceu={nasceu === o.id} vidro={vidro} paredes={alt} cor={o.cor ?? null} />
      )))}
    </group>
  );
}
