// BMLar Beta: o ambiente das cenas 3D (a do edifício e a do «Construir»): o céu, a luz e o chão de fora. É o que dá o ar de jogo.
//  - o fundo é um céu em gradiente (azul claro em cima, quente em baixo) e, à volta do edifício, um relvado que se desfaz na borda;
//  - luz do céu (hemisférica) e um sol quente, de cima e da esquerda de quem vê, com sombras suaves (PCF suave);
//  - a câmara da sombra ajusta-se à área que se lhe dá (e à altura do que lá está), para a sombra ser nítida onde interessa;
//  - o mapa da sombra tem 2048 no computador e 1024 em ecrãs pequenos, de toque ou com muitos pixéis por ponto (tablets e telemóveis);
//  - a cena desenha-se a pedido (frameloop="demand"): o three refaz a sombra em cada desenho, por isso está sempre certa;
//  - o fiber 8 já dá cores sRGB à saída e um tom de cinema (ACES) que apaga as cores; aqui troca-se pelo tom «neutro», que as deixa
//    como se escolheram (o resto da gestão de cor fica como o fiber a põe).
// Precisa de `shadows` no <Canvas>. As texturas e as geometrias são daqui e libertam-se ao desmontar.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { geometriaDoRelvado } from "./geometrias";
import type { Limites } from "./regrasConstrucao";
import { CEU, LADRILHO_RELVADO, criarTexturas } from "./texturas";

/** De onde vem o sol (para onde aponta o vetor: do chão para o sol). De cima, da esquerda e de quem vê. */
const SOL = new THREE.Vector3(-0.5, 1.2, 0.45).normalize();
/** A altura do chão de fora: um nada abaixo do nível do piso térreo (os objetos de fora assentam nele). */
export const Y_RELVADO = -0.03;

export interface AmbienteProps {
  /** A área onde há coisas (no referencial da cena), já com a folga que se quiser: a sombra ajusta-se a ela e o relvado rodeia-a. */
  area: Limites;
  /** Com sombras do sol (por omissão, sim). */
  sombras?: boolean;
  /** Até que altura há coisas, em metros a contar do chão (pisos empilhados, árvores). Por omissão 4. */
  altura?: number;
  /** A altura (y) do chão de fora. */
  yChao?: number;
  /** Sem relvado (por exemplo com o modelo do levantamento, que traz o seu chão). */
  semChao?: boolean;
  /** De noite: céu escuro, luar frio e fraco (as luzes de dentro são de quem chama). */
  noite?: boolean;
}

/** O céu de noite (um azul muito escuro) e as luzes do luar. */
const NOITE = { ceu: "#131A31", ceuCor: "#56689A", chaoCor: "#1B1F2E", ceuForca: 0.5, lua: "#A9BCFF", luaForca: 0.4 };

const CANTO = new THREE.Vector3();
const EIXOS = new THREE.Matrix4();
const EX = new THREE.Vector3(), EY = new THREE.Vector3(), EZ = new THREE.Vector3();

export function Ambiente({ area, sombras = true, altura = 4, yChao = Y_RELVADO, semChao = false, noite = false }: AmbienteProps) {
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  const tamanho = useThree((s) => s.size);
  const sol = useRef<THREE.DirectionalLight>(null);
  // decide-se uma vez, ao abrir: mudar o tamanho do mapa obrigava a refazê-lo
  const [mapa] = useState(() => {
    const toque = typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches;
    const dpr = typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    return tamanho.width < 760 || dpr > 2 || toque ? 1024 : 2048;
  });
  const rec = useMemo(() => {
    const tex = criarTexturas();
    const relvado = tex.relvado();
    const mat = new THREE.MeshStandardMaterial({
      color: relvado ? "#FFFFFF" : "#BBD99C", map: relvado, roughness: 1, metalness: 0, vertexColors: true, transparent: true,
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2,
    });
    return { tex, relvado, mat, ceu: tex.ceu() };
  }, []);
  useEffect(() => () => { rec.mat.dispose(); rec.tex.dispose(); }, [rec]);

  // o tom das cores: neutro (o do fiber, ACES, deixa tudo acinzentado); ao sair fica como estava
  useLayoutEffect(() => {
    const antes = { tom: gl.toneMapping, exposicao: gl.toneMappingExposure };
    gl.toneMapping = THREE.NeutralToneMapping;
    gl.toneMappingExposure = 1;
    return () => { gl.toneMapping = antes.tom; gl.toneMappingExposure = antes.exposicao; };
  }, [gl]);

  const cx = (area.minX + area.maxX) / 2, cz = (area.minZ + area.maxZ) / 2;
  const larg = Math.max(4, area.maxX - area.minX), prof = Math.max(4, area.maxZ - area.minZ);
  const raio = Math.ceil(Math.hypot(larg, prof) / 2 / 4) * 4 + 6; // de 4 em 4 metros: o relvado não se refaz a cada sala nova
  const relva = useMemo(() => geometriaDoRelvado(raio, raio * 1.7 + 14, LADRILHO_RELVADO), [raio]);
  useEffect(() => () => relva.dispose(), [relva]);

  // o sol e a câmara da sombra: uma caixa justa à área, vista do sol
  useLayoutEffect(() => {
    // a textura do relvado fica presa ao chão (não anda quando a área cresce para um lado)
    rec.relvado?.offset.set(cx / LADRILHO_RELVADO, -cz / LADRILHO_RELVADO);
    const luz = sol.current;
    if (!luz) return;
    const meio = altura / 2, longe = Math.hypot(larg, prof, altura) / 2 + 30;
    luz.target.position.set(cx, yChao + meio, cz);
    luz.position.copy(luz.target.position).addScaledVector(SOL, longe);
    luz.target.updateMatrixWorld();
    luz.updateMatrixWorld();
    EIXOS.lookAt(luz.position, luz.target.position, luz.up).extractBasis(EX, EY, EZ);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
    for (const px of [area.minX, area.maxX]) for (const py of [yChao - 0.5, yChao + altura]) for (const pz of [area.minZ, area.maxZ]) {
      CANTO.set(px, py, pz).sub(luz.position);
      const a = CANTO.dot(EX), b = CANTO.dot(EY), c = -CANTO.dot(EZ);
      x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b); z0 = Math.min(z0, c); z1 = Math.max(z1, c);
    }
    const cam = luz.shadow.camera;
    cam.left = x0 - 1; cam.right = x1 + 1; cam.bottom = y0 - 1; cam.top = y1 + 1;
    cam.near = Math.max(0.5, z0 - 2); cam.far = z1 + 2;
    cam.updateProjectionMatrix();
    luz.shadow.needsUpdate = true;
    invalidate();
  }, [area.minX, area.maxX, area.minZ, area.maxZ, cx, cz, larg, prof, altura, yChao, sombras, rec, invalidate]);

  return (
    <>
      {noite ? <color attach="background" args={[NOITE.ceu]} /> : rec.ceu ? <primitive attach="background" object={rec.ceu} /> : <color attach="background" args={[CEU.baixo]} />}
      {noite
        ? <hemisphereLight key="noite" args={[NOITE.ceuCor, NOITE.chaoCor, NOITE.ceuForca]} />
        : <hemisphereLight key="dia" args={["#FFFFFF", "#E4D2B0", 1.75]} />}
      <directionalLight
        ref={sol} color={noite ? NOITE.lua : "#FFF2DC"} intensity={noite ? NOITE.luaForca : 1.75} castShadow={sombras}
        shadow-mapSize-width={mapa} shadow-mapSize-height={mapa} shadow-bias={-0.0004} shadow-normalBias={0.035}
      />
      {semChao ? null : (
        <mesh geometry={relva} material={rec.mat} position={[cx, yChao, cz]} receiveShadow renderOrder={-1} />
      )}
    </>
  );
}
