// BMG-Services (fase 1): a maquete 3D do edifício (react-three-fiber), portada do protótipo aprovado (vault/olyvia-edificios: m3dCriar,
// construir, aplicarHora, montarPos, quadro). Carrega-se à parte (carregarMaquete.ts), só quando se abre o separador «Maquete 3D».
//  - o prédio procedural (PredioProcedural) com a envolvente da rua (vizinhos com janelas, árvores, candeeiros, carros, elétrico);
//  - a luz como no protótipo: céu (Sky com ganho), ambiente RoomEnvironment, sol e hemisfério pela hora do dia em Lisboa, nevoeiro,
//    exposição 0,9 de dia e 1,15 de noite; intensidades × π porque o three atual já não usa as luzes «legacy» do protótipo (r147);
//  - pós-processamento como montarPos: SAO (Alta), contorno do espaço sob o rato, bloom (as janelas à noite), vinheta e FXAA (Média);
//  - comandos em duas barras de vidro por cima da cena: vistas, explodir, cortar, hora do dia, raio-X, apresentação e qualidade;
//  - ao escolher um espaço: caixa de realce e a câmara voa até ele (focar); ao passar o rato: caixa azul translúcida e contorno;
//  - ao abrir: voo desde longe até à vista geral e rotação lenta até o utilizador mexer (com «reduzir movimento», nada se mexe).
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import { Sky } from "three/examples/jsm/objects/Sky.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { SAOPass } from "three/examples/jsm/postprocessing/SAOPass.js";
import { OutlinePass } from "three/examples/jsm/postprocessing/OutlinePass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { VignetteShader } from "three/examples/jsm/shaders/VignetteShader.js";
import { FXAAShader } from "three/examples/jsm/shaders/FXAAShader.js";
import { Box, Clock, Eye, Footprints, Home, ScanLine, Sparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import { CorteNiveis } from "./CorteNiveis";
import { IconesRaioX } from "./RaioX";
import { PinsOcorrencias } from "./PinsOcorrencias";
import { PredioProcedural } from "./PredioProcedural";
import { afastamento, espacoVisivel, vistaCamara, type Ancora, type Dimensoes, type EdificioMaquete, type EquipMaquete, type EspacoMaquete, type PinMaquete, type Vista } from "./geometria";
import { dirSol, horaTexto, passoSuave, type LuzDoDia } from "./sol";
import { QUALIDADES, useMaquete3D, type Qualidade } from "./useMaquete3D";

export interface MaqueteEdificioProps {
  edificio: EdificioMaquete;
  espacos: readonly EspacoMaquete[];
  pins: readonly PinMaquete[];
  equipamentos: readonly EquipMaquete[];
  /** O espaço escolhido (realçado e com a câmara a voar até ele). */
  selecionado?: string | null;
  aoEscolherEspaco?: (id: string) => void;
  aoAbrirOcorrencia?: (id: string) => void;
  className?: string;
}

const AZUL = new THREE.Color("#4462ff");
const reduzMovimento = (): boolean => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const suave = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
/** As luzes do protótipo eram «legacy» (r147): no three atual a mesma intensidade dá um terço da luz. */
const LEGACY = Math.PI;

type Controlos = { target: THREE.Vector3; update: () => void; maxPolarAngle: number; autoRotate: boolean; autoRotateSpeed: number; addEventListener: (t: string, f: () => void) => void; removeEventListener: (t: string, f: () => void) => void };

/** A caixa do espaço no mundo (com o afastamento dos pisos). */
function caixaMundo(d: Dimensoes, a: Ancora, exp: number): { c: THREE.Vector3; s: THREE.Vector3 } {
  const [[x0, y0, z0], [x1, y1, z1]] = a.caixa;
  const off = a.span ? 0 : afastamento(d, a.idx, exp);
  return { c: new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2 + off, (z0 + z1) / 2), s: new THREE.Vector3(x1 - x0, y1 - y0, z1 - z0) };
}

/** A câmara: vistas, voo inicial com rotação lenta, focar o espaço escolhido e a apresentação (volta automática). */
function Camara({ d, vista, foco, ancoras, expRef, apresentacao, aoParar }: {
  d: Dimensoes; vista: { tipo: Vista; n: number }; foco: string | null; ancoras: Record<string, Ancora>;
  expRef: React.MutableRefObject<number>; apresentacao: boolean; aoParar: () => void;
}) {
  const controls = useThree((s) => s.controls) as unknown as Controlos | null;
  const camera = useThree((s) => s.camera);
  const invalidate = useThree((s) => s.invalidate);
  const voo = useRef<{ p0: THREE.Vector3; t0: THREE.Vector3; p1: THREE.Vector3; t1: THREE.Vector3; ini: number; dur: number; depois?: boolean } | null>(null);
  const primeira = useRef(true);
  const apres = useRef<{ ini: number; p0: THREE.Vector3; t0: THREE.Vector3; ang0: number } | null>(null);
  const pararRef = useRef(aoParar);
  pararRef.current = aoParar;

  // o utilizador mexe: pára o voo, a rotação lenta e a apresentação
  useEffect(() => {
    if (!controls) return;
    const ao = () => { voo.current = null; controls.autoRotate = false; if (apres.current) pararRef.current(); };
    controls.addEventListener("start", ao);
    return () => controls.removeEventListener("start", ao);
  }, [controls]);

  useEffect(() => {
    if (!controls) return;
    controls.maxPolarAngle = vista.tipo === "rua" ? Math.PI * 0.66 : Math.PI / 2 - 0.04;
    controls.autoRotate = false;
    controls.autoRotateSpeed = 0.55;
    const alvo = vistaCamara(d, vista.tipo);
    const P = new THREE.Vector3(...alvo.pos), T = new THREE.Vector3(...alvo.alvo);
    let dur = 1100, depois = false;
    if (primeira.current) {
      // abre de longe e voa até à vista geral; depois roda devagar até o utilizador mexer
      primeira.current = false;
      const ini = vistaCamara(d, "inicio");
      camera.position.set(...ini.pos);
      controls.target.set(...ini.alvo);
      controls.update();
      dur = 2400; depois = true;
    }
    if (reduzMovimento()) {
      camera.position.copy(P); controls.target.copy(T); controls.update(); voo.current = null;
    } else voo.current = { p0: camera.position.clone(), t0: controls.target.clone(), p1: P, t1: T, ini: performance.now(), dur, depois };
    invalidate();
  }, [vista, d, controls, camera, invalidate]);

  // focar: a câmara mantém o ângulo e centra-se no espaço escolhido
  useEffect(() => {
    if (!controls || !foco) return;
    const a = ancoras[foco];
    if (!a) return;
    const { c } = caixaMundo(d, a, expRef.current);
    const off = camera.position.clone().sub(controls.target);
    controls.autoRotate = false;
    if (reduzMovimento()) { controls.target.copy(c); camera.position.copy(c.clone().add(off)); controls.update(); voo.current = null; }
    else voo.current = { p0: camera.position.clone(), t0: controls.target.clone(), p1: c.clone().add(off), t1: c, ini: performance.now(), dur: 900 };
    invalidate();
  }, [foco, ancoras, d, controls, camera, expRef, invalidate]);

  useEffect(() => {
    if (!controls) return;
    if (apresentacao) {
      voo.current = null; controls.autoRotate = false;
      apres.current = { ini: performance.now(), p0: camera.position.clone(), t0: controls.target.clone(), ang0: Math.atan2(camera.position.x, camera.position.z) };
    } else apres.current = null;
    invalidate();
  }, [apresentacao, controls, camera, invalidate]);

  useFrame(() => {
    if (!controls) return;
    const a = apres.current;
    if (a) {
      // apresentacao() do protótipo: volta lenta com a altura e a distância a respirar
      const t = (performance.now() - a.ini) / 1000, R = Math.max(d.W, d.D, d.Hf * 0.8) + 6, exp = expRef.current;
      const top = d.Hf * (1 + exp * 0.35), ang = a.ang0 + t * 0.11, rad = R * (1.45 + 0.3 * Math.sin(t * 0.19)) + exp * d.Hf * 0.3;
      const alt = Math.max(30, top * 0.55) + R * (0.22 + 0.2 * Math.sin(t * 0.13 + 1));
      const P = new THREE.Vector3(Math.sin(ang) * rad, alt, Math.cos(ang) * rad), T = new THREE.Vector3(0, top * (0.4 + 0.08 * Math.sin(t * 0.17)), 0);
      const k = passoSuave(0, 1.6, t);
      camera.position.lerpVectors(a.p0, P, k);
      controls.target.lerpVectors(a.t0, T, k);
      camera.lookAt(controls.target);
      invalidate();
      return;
    }
    const v = voo.current;
    if (!v) return;
    const k = Math.min(1, (performance.now() - v.ini) / v.dur);
    const e = suave(k);
    camera.position.lerpVectors(v.p0, v.p1, e);
    controls.target.lerpVectors(v.t0, v.t1, e);
    controls.update();
    if (k >= 1) { voo.current = null; if (v.depois && !reduzMovimento()) controls.autoRotate = true; }
    invalidate();
  });
  return null;
}

/** O realce: a caixa (arestas) do espaço escolhido e a caixa translúcida do espaço sob o rato. */
function Realces({ d, ancoras, selecionado, hover, corte, expRef, hlRef }: {
  d: Dimensoes; ancoras: Record<string, Ancora>; selecionado: string | null; hover: string | null; corte: number | null;
  expRef: React.MutableRefObject<number>; hlRef: React.MutableRefObject<THREE.Mesh | null>;
}) {
  const sel = useRef<THREE.LineSegments>(null);
  const geoSel = useMemo(() => new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)), []);
  const geoHl = useMemo(() => new THREE.BoxGeometry(1, 1, 1), []);
  useEffect(() => () => { geoSel.dispose(); geoHl.dispose(); }, [geoSel, geoHl]);
  useFrame(() => {
    const por = (m: THREE.Object3D | null, id: string | null, pad: number) => {
      if (!m) return;
      const a = id ? ancoras[id] : undefined;
      if (!a || !espacoVisivel(d, a, corte)) { m.visible = false; return; }
      const { c, s } = caixaMundo(d, a, expRef.current);
      m.position.copy(c);
      m.scale.set(s.x + pad, s.y + pad, s.z + pad);
      m.visible = true;
    };
    por(sel.current, selecionado, 0.35);
    por(hlRef.current, hover && hover !== selecionado ? hover : null, 0.25);
  });
  return (
    <>
      <lineSegments ref={sel} geometry={geoSel} renderOrder={6}>
        <lineBasicMaterial color={AZUL} depthTest={false} transparent />
      </lineSegments>
      <mesh ref={hlRef} geometry={geoHl} renderOrder={5} visible={false}>
        <meshBasicMaterial color={AZUL} transparent opacity={0.22} depthWrite={false} />
      </mesh>
    </>
  );
}

/** O céu (Sky do three com o ganho do protótipo), o ambiente (RoomEnvironment), o sol, o hemisfério, o nevoeiro e a exposição. */
function Luz({ d, luz, qualidade }: { d: Dimensoes; luz: LuzDoDia; qualidade: Qualidade }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const invalidate = useThree((s) => s.invalidate);
  const sol = useRef<THREE.DirectionalLight>(null);
  const hemi = useRef<THREE.HemisphereLight>(null);
  const ceu = useMemo(() => {
    const s = new Sky();
    s.scale.setScalar(1400);
    s.frustumCulled = false;
    const m = s.material as THREE.ShaderMaterial;
    m.fragmentShader = m.fragmentShader
      .replace("uniform vec3 up;", "uniform vec3 up;\nuniform float ganhoCeu;")
      .replace("gl_FragColor = vec4( retColor, 1.0 );", "gl_FragColor = vec4( retColor * ganhoCeu, 1.0 );");
    m.uniforms.ganhoCeu = { value: 0.62 };
    m.uniforms.turbidity!.value = 5.5; m.uniforms.rayleigh!.value = 1.6; m.uniforms.mieCoefficient!.value = 0.004; m.uniforms.mieDirectionalG!.value = 0.82;
    return s;
  }, []);
  useEffect(() => () => { ceu.geometry.dispose(); (ceu.material as THREE.Material).dispose(); }, [ceu]);
  // o ambiente neutro (reflexos e luz suave em todas as faces), como prepararCeu
  useEffect(() => {
    let env: THREE.Texture | null = null;
    try {
      const pm = new THREE.PMREMGenerator(gl);
      const sala = new RoomEnvironment();
      env = pm.fromScene(sala, 0.04).texture;
      pm.dispose();
      sala.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); (Array.isArray(m.material) ? m.material : m.material ? [m.material] : []).forEach((x) => x.dispose()); });
      scene.environment = env;
    } catch { scene.environment = null; }
    invalidate();
    return () => { if (scene.environment === env) scene.environment = null; env?.dispose(); };
  }, [gl, scene, invalidate]);

  const R = Math.max(d.W, d.D, d.Hf) + 10;
  const alvo = useMemo(() => new THREE.Vector3(0, d.Hf * 0.3, 0), [d.Hf]);
  const baixo = 1 - passoSuave(2, 28, luz.el);
  const tamSombra = qualidade === "baixa" ? 1024 : 2048;
  useEffect(() => {
    const l = sol.current;
    if (l) {
      l.position.copy(alvo).addScaledVector(new THREE.Vector3(...luz.direcao), R * 3);
      l.target.position.copy(alvo);
      l.target.updateMatrixWorld();
      const c = l.shadow.camera;
      c.left = -R * 1.3; c.right = R * 1.3; c.top = R * 1.3; c.bottom = -R * 1.3; c.near = 1; c.far = R * 6;
      c.updateProjectionMatrix();
      if (l.shadow.mapSize.x !== tamSombra) { l.shadow.mapSize.set(tamSombra, tamSombra); l.shadow.map?.dispose(); (l.shadow as { map: THREE.WebGLRenderTarget | null }).map = null; }
    }
    const h = hemi.current;
    if (h) {
      h.color.set(0x34497a).lerp(new THREE.Color(0xdfeaff), luz.dia);
      h.groundColor.set(0x0d0d12).lerp(new THREE.Color(0xcbb79a), luz.dia);
    }
    const fogC = new THREE.Color(0x0b1428).lerp(new THREE.Color(0xe9b98e), luz.dia * baixo).lerp(new THREE.Color(0xdfe9f5), luz.dia * (1 - baixo));
    scene.fog = new THREE.Fog(fogC, 90, 540);
    const m = ceu.material as THREE.ShaderMaterial;
    if (luz.el > -5) {
      ceu.visible = true; scene.background = null;
      m.uniforms.sunPosition!.value.set(...dirSol(luz.el, luz.az));
      m.uniforms.ganhoCeu!.value = 0.62 * (0.25 + 0.75 * passoSuave(-5, 2, luz.el));
    } else { ceu.visible = false; scene.background = new THREE.Color("#0a1530"); }
    gl.toneMappingExposure = luz.noite > 0.6 ? 1.15 : 0.9;
    scene.environmentIntensity = luz.noite > 0.6 ? 0.25 : 1;
    invalidate();
  }, [luz, alvo, R, baixo, scene, gl, ceu, tamSombra, invalidate]);

  return (
    <>
      <primitive object={ceu} />
      <hemisphereLight ref={hemi} intensity={luz.ambiente * LEGACY} />
      <directionalLight ref={sol} intensity={luz.intensidade * LEGACY} color={luz.cor} castShadow
        shadow-mapSize-width={tamSombra} shadow-mapSize-height={tamSombra} shadow-bias={-0.0004} shadow-normalBias={0.03} />
    </>
  );
}

/** O pós-processamento (montarPos do protótipo). Na qualidade Baixa desenha direto, sem composição. */
function PosProcessamento({ qualidade, noite, hlRef }: { qualidade: Qualidade; noite: number; hlRef: React.MutableRefObject<THREE.Mesh | null> }) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  const dpr = useThree((s) => s.viewport.dpr);
  const invalidate = useThree((s) => s.invalidate);
  const pos = useMemo(() => {
    if (qualidade === "baixa") return null;
    try {
      const w = Math.max(2, size.width), h = Math.max(2, size.height);
      const rt = new THREE.WebGLRenderTarget(w * dpr, h * dpr, { type: THREE.HalfFloatType, samples: qualidade === "alta" && gl.capabilities.isWebGL2 ? 4 : 0 });
      const c = new EffectComposer(gl, rt);
      c.setPixelRatio(dpr); c.setSize(w, h);
      c.addPass(new RenderPass(scene, camera));
      if (qualidade === "alta") {
        const s = new SAOPass(scene, camera);
        Object.assign(s.params, { output: 0, saoBias: 0.5, saoIntensity: 0.0045, saoScale: 6, saoKernelRadius: 22, saoMinResolution: 0, saoBlur: true, saoBlurRadius: 6, saoBlurStdDev: 3, saoBlurDepthCutoff: 0.01 });
        // o SAO desenha a cena com um material de normais: as linhas (a caixa do espaço escolhido) não têm normais e dão NaN, que o
        // bloom espalha pelo ecrã todo (fica preto). Escondem-se só durante o SAO; na imagem final aparecem como sempre.
        const desenharSao = s.render.bind(s);
        s.render = (...args: Parameters<SAOPass["render"]>) => {
          const escondidos: THREE.Object3D[] = [];
          scene.traverse((o) => { if (o.visible && ((o as THREE.Line).isLine || (o as THREE.Points).isPoints)) { escondidos.push(o); o.visible = false; } });
          try { desenharSao(...args); } finally { escondidos.forEach((o) => { o.visible = true; }); }
        };
        c.addPass(s);
      }
      const o = new OutlinePass(new THREE.Vector2(w, h), scene, camera);
      o.edgeStrength = 4; o.edgeGlow = 0.6; o.edgeThickness = 1.6; o.visibleEdgeColor.set("#4462ff"); o.hiddenEdgeColor.set("#1d2a8f");
      c.addPass(o);
      const b = new UnrealBloomPass(new THREE.Vector2(w, h), 0.8, 0.55, 0.78);
      c.addPass(b);
      const v = new ShaderPass(VignetteShader);
      v.uniforms.offset!.value = 1.05; v.uniforms.darkness!.value = 1.05;
      c.addPass(v);
      c.addPass(new OutputPass());
      if (qualidade === "media") {
        const f = new ShaderPass(FXAAShader);
        f.material.uniforms.resolution!.value.set(1 / (w * dpr), 1 / (h * dpr));
        c.addPass(f);
      }
      return { c, o, b };
    } catch { return null; }
  }, [qualidade, gl, scene, camera, size.width, size.height, dpr]);
  useEffect(() => () => { if (pos) { pos.c.passes.forEach((p) => { try { (p as { dispose?: () => void }).dispose?.(); } catch { /* ignorar */ } }); pos.c.dispose(); } }, [pos]);
  useEffect(() => {
    if (!pos) return;
    pos.b.strength = 0.12 + 0.85 * noite;
    pos.b.threshold = noite > 0.5 ? 0.72 : 0.92;
    invalidate();
  }, [pos, noite, invalidate]);
  useFrame((_, dt) => {
    if (!pos) { gl.render(scene, camera); return; }
    const hl = hlRef.current;
    pos.o.selectedObjects = hl && hl.visible ? [hl] : [];
    pos.c.render(dt);
  }, 1);
  return null;
}

function Cena({ props, m, expRef, hover, aoPassar }: { props: MaqueteEdificioProps; m: ReturnType<typeof useMaquete3D>; expRef: React.MutableRefObject<number>; hover: string | null; aoPassar: (id: string | null) => void }) {
  const { edificio, espacos, pins, equipamentos, selecionado, aoEscolherEspaco, aoAbrirOcorrencia } = props;
  const nome = (id: string) => espacos.find((s) => s.id === id)?.nome ?? "Espaço";
  const hlRef = useRef<THREE.Mesh | null>(null);
  return (
    <>
      <Luz d={m.d} luz={m.luz} qualidade={m.qualidade} />
      <PredioProcedural edificio={edificio} espacos={espacos} corte={m.corte} explodir={m.explodir} raioX={m.raioX} noite={m.luz.noite}
        expRef={expRef} aoEscolherEspaco={aoEscolherEspaco} aoPassar={aoPassar} qualidade={m.qualidade} />
      <PinsOcorrencias d={m.d} ancoras={m.ancoras} pins={pins} nomeEspaco={nome} corte={m.corte} expRef={expRef} aoAbrir={(id) => aoAbrirOcorrencia?.(id)} />
      <IconesRaioX ligado={m.raioX} d={m.d} ancoras={m.ancoras} equipamentos={equipamentos} corte={m.corte} expRef={expRef} />
      <Realces d={m.d} ancoras={m.ancoras} selecionado={selecionado ?? null} hover={hover} corte={m.corte} expRef={expRef} hlRef={hlRef} />
      <OrbitControls makeDefault enableDamping dampingFactor={0.08} minDistance={6} maxDistance={260} screenSpacePanning />
      <Camara d={m.d} vista={m.vista} foco={selecionado ?? null} ancoras={m.ancoras} expRef={expRef} apresentacao={m.apresentacao} aoParar={() => m.setApresentacao(false)} />
      <PosProcessamento qualidade={m.qualidade} noite={m.luz.noite} hlRef={hlRef} />
    </>
  );
}

const VISTAS: readonly { v: Vista; l: string; I?: typeof Box }[] = [
  { v: "geral", l: "Vista geral", I: Box }, { v: "frente", l: "Frente", I: Eye }, { v: "cobertura", l: "Cobertura", I: Home }, { v: "rua", l: "Vista de rua", I: Footprints },
];
const DPR: Record<Qualidade, [number, number]> = { alta: [1, 2], media: [1, 1.5], baixa: [1, 1] };

export default function MaqueteEdificio(props: MaqueteEdificioProps) {
  const { edificio, espacos, pins, equipamentos, className } = props;
  const m = useMaquete3D(edificio, espacos);
  const expRef = useRef(0);
  const [hover, setHover] = useState<string | null>(null);
  const [ponteiro, setPonteiro] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const idHora = useId();
  const sobre = hover ? espacos.find((s) => s.id === hover) : null;
  const nAbertas = hover ? pins.filter((p) => p.espacoId === hover).length : 0;
  const nEquip = hover ? equipamentos.filter((q) => q.espacoId === hover).length : 0;
  return (
    <div className={cn("bmg-m3d", className)} data-testid="maquete-3d">
      <div className="bmg-m3d-vp"
        onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setPonteiro({ x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height }); }}
        onPointerLeave={() => setPonteiro(null)}>
        <Canvas
          shadows
          dpr={DPR[m.qualidade]}
          frameloop="demand"
          gl={{ antialias: true, powerPreference: "high-performance" }}
          camera={{ fov: 38, near: 0.5, far: 1600, position: [60, 40, 70] }}
          role="img"
          aria-label="Maquete 3D do edifício. Use a lista de espaços abaixo para navegar com o teclado."
          style={{ cursor: hover ? "pointer" : "grab" }}
        >
          <Cena props={props} m={m} expRef={expRef} hover={hover} aoPassar={setHover} />
        </Canvas>
        <div className="bmg-m3d-barras">
          <div role="toolbar" aria-label="Controlo da maquete" className="bmg-m3d-barra">
            <div className="bmg-m3d-grupo">
              {VISTAS.map(({ v, l, I }) => (
                <button key={v} type="button" className="bmg-m3d-b" onClick={() => m.verVista(v)}>
                  {I ? <I className="h-4 w-4" aria-hidden="true" /> : null}{l}
                </button>
              ))}
            </div>
            <span className="bmg-m3d-sep" aria-hidden="true" />
            <CorteNiveis d={m.d} corte={m.corte} aoCortar={m.setCorte} explodir={m.explodir} aoExplodir={m.setExplodir} />
          </div>
          <div role="toolbar" aria-label="Luz e apresentação" className="bmg-m3d-barra">
            <span className="bmg-m3d-campo">
              <Clock className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <label htmlFor={idHora}>Hora do dia</label>
              <input id={idHora} type="range" min={6} max={22} step={0.25} value={m.hora} aria-valuetext={`${horaTexto(m.hora)}, ${m.luz.descricao}`}
                onChange={(e) => m.setHora(Number(e.target.value))} />
              <output htmlFor={idHora}>{horaTexto(m.hora)}</output>
              <span className="desc">{m.luz.descricao}</span>
            </span>
            <button type="button" className="bmg-m3d-b" onClick={m.agora}>Agora</button>
            <span className="bmg-m3d-sep" aria-hidden="true" />
            <div className="bmg-m3d-grupo">
              <button type="button" className="bmg-m3d-b" aria-pressed={m.raioX} onClick={() => m.setRaioX(!m.raioX)}>
                <ScanLine className="h-4 w-4" aria-hidden="true" />Raio-X
              </button>
              <button type="button" className="bmg-m3d-b" aria-pressed={m.apresentacao} onClick={() => m.setApresentacao(!m.apresentacao)}>
                <Sparkles className="h-4 w-4" aria-hidden="true" />{m.apresentacao ? "Parar apresentação" : "Apresentação"}
              </button>
            </div>
            <span className="bmg-m3d-sep" aria-hidden="true" />
            <div className="bmg-m3d-grupo" role="group" aria-label="Qualidade do 3D">
              <span className="bmg-m3d-q-l" aria-hidden="true">Qualidade</span>
              {QUALIDADES.map(({ v, l }) => (
                <button key={v} type="button" className="bmg-m3d-b" aria-pressed={m.qualidade === v} onClick={() => m.setQualidade(v)}>{l}</button>
              ))}
              {m.qualidadeAuto ? <span className="sr-only">(escolhida automaticamente)</span> : null}
            </div>
          </div>
        </div>
        <span className="bmg-m3d-selo">Modelo aproximado</span>
        <p className="bmg-m3d-dica">Arraste para rodar · roda do rato ou dois dedos para aproximar · toque num piso para o abrir</p>
        {sobre && ponteiro ? (
          <div role="status" className="bmg-m3d-rot"
            style={{ left: Math.min(ponteiro.x + 14, ponteiro.w - 290), top: Math.min(ponteiro.y + 14, ponteiro.h - 90), bottom: "auto" }}>
            <b>{sobre.nome}</b>
            {nAbertas ? `${nAbertas} ${nAbertas === 1 ? "ocorrência aberta" : "ocorrências abertas"}` : "Sem ocorrências abertas"}
            {nEquip ? ` · ${nEquip} equip.` : ""}
            <small>Clique para abrir</small>
          </div>
        ) : null}
      </div>
    </div>
  );
}
