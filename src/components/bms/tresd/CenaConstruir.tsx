// BMLar Beta: a cena do modo «Construir» (react-three-fiber). Carrega-se à parte, como a Cena3D. Mostra um piso de cada vez, numa
// grelha de 1 m, em coordenadas absolutas (as da construção e das posições dos ativos).
//  - os gestos leem-se diretamente do canvas (pointer events) e resolvem-se com contas puras (regrasConstrucao.ts: o raio do dedo,
//    o ponto no chão, o item escolhido); não dependem dos eventos do fiber nem de malhas invisíveis;
//  - «Sala» e «Parede»: arrastar desenha (um dedo ou o botão esquerdo); dois dedos, a roda ou o botão direito mexem a câmara;
//  - «Porta», «Janela», «Objetos» e «Apagar»: um toque faz; arrastar roda a câmara;
//  - «Mão»: um toque escolhe; arrastar o que está escolhido muda-o de sítio; arrastar o resto roda a câmara.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import { Caixa, ContornoChao, Etiqueta, FormaEquipamento, ObjetoGenerico, OSSO, PisoConstruido, useRecursos } from "./pecas3d";
import {
  ALT_PAREDE, ESP_PAREDE, GRELHA_FINA, LARGURA_ABERTURA, alvosDosObjetos, ancoraDoItem, encaixar, encaixarAbertura, escolherItem, medidasDaSala, pegadaDoObjeto,
  pontasDaParede, pontoNoChao, projetar, paredeMaisProxima,
  type CaixaAlvo, type ItemRef, type Limites, type PisoC, type Raio, type Rot,
} from "./regrasConstrucao";
import { OLHAR_PISO, distanciaParaPiso, type ColocacaoAtivo } from "./regrasPlanta";

export type Ferramenta = "mao" | "sala" | "parede" | "porta" | "janela" | "objeto" | "apagar";

/** Um equipamento ou posto deste piso, com o centro em coordenadas absolutas. */
export interface AtivoNoPiso {
  id: string;
  nome: string;
  x: number;
  z: number;
  c: Pick<ColocacaoAtivo, "forma" | "larg" | "prof" | "alt" | "y">;
}

export interface CenaConstruirProps {
  piso: PisoC;
  /** O piso de referência (o de baixo; numa cave, o de cima): desenha-se o contorno das salas, para alinhar. */
  pisoAbaixo: PisoC | null;
  ativos: readonly AtivoNoPiso[];
  ferramenta: Ferramenta;
  /** O modelo do catálogo a pousar (ferramenta «objeto») e a rotação. */
  modelo: string | null;
  rot: Rot;
  sel: ItemRef | null;
  /** A área da grelha (o que está construído, com folga). */
  area: Limites;
  /** O que a câmara enquadra (um pouco menos do que a grelha). */
  enquadramento: Limites;
  vista: "3d" | "cima";
  /** Mudar este número volta a enquadrar a câmara. */
  enquadrar: number;
  aoCriarSala: (ax: number, az: number, bx: number, bz: number) => void;
  aoCriarParede: (ax: number, az: number, bx: number, bz: number) => void;
  /** Um toque sem arrasto: o ponto no chão e o que lá está. */
  aoTocar: (ponto: { x: number; z: number }, item: ItemRef | null) => void;
  /** Arrastar o item escolhido: (x, z) é onde a âncora dele deve ficar. */
  aoArrastar: (fase: "inicio" | "meio" | "fim" | "cancelar", item: ItemRef, x: number, z: number) => void;
  aoPerderContexto: () => void;
  rotulo: string;
}

const ARRASTO_PX = 8;
type Ponto = { x: number; z: number };
type Previa = { tipo: "sala" | "parede"; a: Ponto; b: Ponto } | null;

const alvosDosAtivos = (ativos: readonly AtivoNoPiso[]): CaixaAlvo[] =>
  ativos.map((a) => ({ ref: { tipo: "ativo" as const, id: a.id }, x: a.x, z: a.z, larg: Math.max(0.9, a.c.larg + 0.3), prof: Math.max(0.9, a.c.prof + 0.3), alt: Math.max(1, a.c.alt + 0.2) }));

interface ControlosOrbita {
  target: THREE.Vector3;
  maxDistance: number;
  mouseButtons: Record<string, number>;
  touches: Record<string, number>;
  update: () => void;
}

/** A grelha de 1 m da área de construção (linhas mais fortes de 5 em 5 m). */
function Grelha({ area, material, forte }: { area: Limites; material: THREE.Material; forte: THREE.Material }) {
  const { finas, fortes } = useMemo(() => {
    const f: number[] = [], g: number[] = [];
    const x0 = Math.floor(area.minX), x1 = Math.ceil(area.maxX), z0 = Math.floor(area.minZ), z1 = Math.ceil(area.maxZ);
    for (let x = x0; x <= x1; x++) (x % 5 === 0 ? g : f).push(x, 0, z0, x, 0, z1);
    for (let z = z0; z <= z1; z++) (z % 5 === 0 ? g : f).push(x0, 0, z, x1, 0, z);
    return { finas: new Float32Array(f), fortes: new Float32Array(g) };
  }, [area.minX, area.maxX, area.minZ, area.maxZ]);
  const refFinas = useRef<THREE.BufferGeometry>(null), refFortes = useRef<THREE.BufferGeometry>(null);
  useEffect(() => { refFinas.current?.computeBoundingSphere(); refFortes.current?.computeBoundingSphere(); }, [finas, fortes]);
  return (
    <group position={[0, -0.21, 0]}>
      <lineSegments key={`f${finas.length}`} material={material}>
        <bufferGeometry ref={refFinas}><bufferAttribute attach="attributes-position" args={[finas, 3]} /></bufferGeometry>
      </lineSegments>
      <lineSegments key={`g${fortes.length}`} material={forte}>
        <bufferGeometry ref={refFortes}><bufferAttribute attach="attributes-position" args={[fortes, 3]} /></bufferGeometry>
      </lineSegments>
    </group>
  );
}

/** A câmara: enquadra a área construída, de cima em perspetiva ou mesmo de cima (planta). */
function Camara({ enquadramento: area, vista, enquadrar }: Pick<CenaConstruirProps, "enquadramento" | "vista" | "enquadrar">) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const controls = useThree((s) => s.controls) as unknown as ControlosOrbita | null;
  const invalidate = useThree((s) => s.invalidate);
  const tamanho = useThree((s) => s.size);
  const tamanhoRef = useRef(tamanho);
  tamanhoRef.current = tamanho;
  const areaRef = useRef(area);
  areaRef.current = area;
  useLayoutEffect(() => {
    if (!controls) return;
    const a = areaRef.current;
    const larg = Math.max(6, a.maxX - a.minX), prof = Math.max(6, a.maxZ - a.minZ);
    const aspeto = tamanhoRef.current.height > 0 ? tamanhoRef.current.width / tamanhoRef.current.height : 1;
    const alvo = new THREE.Vector3((a.minX + a.maxX) / 2, 0, (a.minZ + a.maxZ) / 2);
    const longe = distanciaParaPiso(larg, prof, camera.fov, aspeto) * (vista === "cima" ? 1.25 : 1.05);
    const dir = vista === "cima" ? new THREE.Vector3(0, 1, 0.001) : new THREE.Vector3(0, OLHAR_PISO.cima, OLHAR_PISO.frente);
    camera.position.copy(alvo.clone().add(dir.normalize().multiplyScalar(longe)));
    camera.far = Math.max(600, longe * 6);
    camera.updateProjectionMatrix();
    controls.target.copy(alvo);
    controls.maxDistance = Math.max(80, longe * 3);
    controls.update();
    invalidate();
  }, [enquadrar, vista, controls, camera, invalidate]);
  return null;
}

function Conteudo(props: CenaConstruirProps & { vivos: { current: CenaConstruirProps } }) {
  const { piso, pisoAbaixo, ativos, ferramenta, modelo, rot, sel, area } = props;
  const r = useRecursos();
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const invalidate = useThree((s) => s.invalidate);
  const controls = useThree((s) => s.controls) as unknown as ControlosOrbita | null;
  const [previa, setPrevia] = useState<Previa>(null);
  const [paira, setPaira] = useState<Ponto | null>(null);
  // os gestos leem sempre o pedido mais recente de quem usa a cena (a árvore do 3D pode redesenhar um instante depois da página)
  const atuais = props.vivos;

  useEffect(() => { setPrevia(null); setPaira(null); }, [ferramenta, piso.nivel]);
  useEffect(() => { invalidate(); });

  useEffect(() => {
    const el = gl.domElement;
    const lancador = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    const ler = (ev: PointerEvent): Raio => {
      const q = el.getBoundingClientRect();
      ndc.set(((ev.clientX - q.left) / q.width) * 2 - 1, -((ev.clientY - q.top) / q.height) * 2 + 1);
      lancador.setFromCamera(ndc, camera);
      const o = lancador.ray.origin, d = lancador.ray.direction;
      return { ox: o.x, oy: o.y, oz: o.z, dx: d.x, dy: d.y, dz: d.z };
    };
    type Gesto =
      | { tipo: "desenho"; id: number; qual: "sala" | "parede"; a: Ponto; b: Ponto; px: number; py: number; mexeu: boolean }
      | { tipo: "arrasto"; id: number; item: ItemRef; ancora: Ponto; inicio: Ponto; ultimo: Ponto; px: number; py: number; mexeu: boolean }
      | { tipo: "toque"; id: number; ponto: Ponto; item: ItemRef | null; px: number; py: number };
    let gesto: Gesto | null = null;
    const dedos = new Set<number>();
    // Quem manda no arrasto de um dedo (ou do botão esquerdo): a câmara, ou o gesto (desenhar, arrastar um item). Decide-se aqui, em
    // cada toque e antes de os controlos da câmara o verem (este ouvinte corre primeiro); dois dedos, a roda e o botão direito são
    // sempre da câmara. Os controlos continuam a seguir todos os dedos, por isso o segundo dedo afasta e desliza logo.
    const mandar = (quem: "camara" | "gesto") => {
      if (!controls) return;
      controls.mouseButtons = quem === "gesto" ? { LEFT: -1, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE } : { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
      controls.touches = quem === "gesto" ? { ONE: -1, TWO: THREE.TOUCH.DOLLY_PAN } : { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
    };
    const soltarCamara = () => mandar("camara");
    const cancelar = () => {
      if (gesto?.tipo === "arrasto" && gesto.mexeu) atuais.current.aoArrastar("cancelar", gesto.item, gesto.ancora.x, gesto.ancora.z);
      gesto = null;
      setPrevia(null);
    };
    const baixo = (ev: PointerEvent) => {
      dedos.add(ev.pointerId);
      if (dedos.size > 1) { if (gesto) cancelar(); return; } // o segundo dedo é da câmara (afastar, aproximar, deslizar)
      const p = atuais.current;
      const desenha = p.ferramenta === "sala" || p.ferramenta === "parede";
      mandar(desenha ? "gesto" : "camara");
      if (ev.pointerType === "mouse" && ev.button !== 0) return;
      const raio = ler(ev);
      const chao = pontoNoChao(raio);
      if (!chao) return;
      const item = escolherItem(p.piso, [...alvosDosObjetos(p.piso), ...alvosDosAtivos(p.ativos)], raio);
      const base = { id: ev.pointerId, px: ev.clientX, py: ev.clientY };
      if (p.ferramenta === "sala" || p.ferramenta === "parede") {
        gesto = { tipo: "desenho", qual: p.ferramenta, a: chao, b: chao, mexeu: false, ...base };
        return;
      }
      if (p.ferramenta === "mao" && item && p.sel && item.tipo === p.sel.tipo && item.id === p.sel.id) {
        const ativo = item.tipo === "ativo" ? p.ativos.find((a) => a.id === item.id) : undefined;
        const ancora = ativo ? { x: ativo.x, z: ativo.z } : ancoraDoItem(p.piso, item);
        if (ancora) {
          gesto = { tipo: "arrasto", item, ancora, inicio: chao, ultimo: ancora, mexeu: false, ...base };
          mandar("gesto"); // este gesto é do item: a câmara não roda
          return;
        }
      }
      gesto = { tipo: "toque", ponto: chao, item, ...base };
    };
    const mexe = (ev: PointerEvent) => {
      const p = atuais.current;
      if (!gesto) {
        // o rato a passear (sem botão): a pré-visualização do que se vai pousar
        if (ev.pointerType === "mouse" && ev.buttons === 0 && (p.ferramenta === "objeto" || p.ferramenta === "porta" || p.ferramenta === "janela") && ev.target === el) {
          const chao = pontoNoChao(ler(ev));
          setPaira(chao);
        }
        return;
      }
      if (ev.pointerId !== gesto.id) return;
      const longe = Math.hypot(ev.clientX - gesto.px, ev.clientY - gesto.py) > ARRASTO_PX;
      if (gesto.tipo === "toque") return;
      const chao = pontoNoChao(ler(ev));
      if (!chao) return;
      if (gesto.tipo === "desenho") {
        gesto.b = chao;
        gesto.mexeu = gesto.mexeu || longe;
        if (gesto.mexeu) setPrevia({ tipo: gesto.qual, a: gesto.a, b: chao });
        return;
      }
      if (!gesto.mexeu && !longe) return;
      const alvo = { x: gesto.ancora.x + chao.x - gesto.inicio.x, z: gesto.ancora.z + chao.z - gesto.inicio.z };
      if (!gesto.mexeu) { gesto.mexeu = true; p.aoArrastar("inicio", gesto.item, gesto.ancora.x, gesto.ancora.z); }
      gesto.ultimo = alvo;
      p.aoArrastar("meio", gesto.item, alvo.x, alvo.z);
    };
    const cima = (ev: PointerEvent) => {
      dedos.delete(ev.pointerId);
      if (!gesto || ev.pointerId !== gesto.id) return;
      const g = gesto, p = atuais.current;
      gesto = null;
      setPrevia(null);
      if (ev.type === "pointercancel") { if (g.tipo === "arrasto" && g.mexeu) p.aoArrastar("cancelar", g.item, g.ancora.x, g.ancora.z); return; }
      if (g.tipo === "desenho") {
        if (!g.mexeu) return;
        if (g.qual === "sala") p.aoCriarSala(g.a.x, g.a.z, g.b.x, g.b.z);
        else p.aoCriarParede(g.a.x, g.a.z, g.b.x, g.b.z);
      } else if (g.tipo === "arrasto") {
        if (g.mexeu) p.aoArrastar("fim", g.item, g.ultimo.x, g.ultimo.z);
        else p.aoTocar(g.inicio, g.item);
      } else if (Math.hypot(ev.clientX - g.px, ev.clientY - g.py) <= ARRASTO_PX) {
        p.aoTocar(g.ponto, g.item);
      }
    };
    const sai = () => setPaira(null);
    // capture: decide-se antes de os controlos da câmara verem o toque
    el.addEventListener("pointerdown", baixo, { capture: true });
    el.addEventListener("pointerleave", sai);
    window.addEventListener("pointermove", mexe);
    window.addEventListener("pointerup", cima);
    window.addEventListener("pointercancel", cima);
    return () => {
      el.removeEventListener("pointerdown", baixo, { capture: true });
      el.removeEventListener("pointerleave", sai);
      window.removeEventListener("pointermove", mexe);
      window.removeEventListener("pointerup", cima);
      window.removeEventListener("pointercancel", cima);
      soltarCamara();
    };
  }, [gl, camera, controls, atuais]);

  // o que se vai pousar, debaixo do rato
  const fantasma = useMemo(() => {
    if (!paira) return null;
    if (ferramenta === "objeto" && modelo) return { tipo: "objeto" as const, x: encaixar(paira.x, GRELHA_FINA), z: encaixar(paira.z, GRELHA_FINA) };
    if (ferramenta === "porta" || ferramenta === "janela") {
      const onde = encaixarAbertura(piso, ferramenta, paira.x, paira.z);
      const perto = onde ? paredeMaisProxima(piso, onde.x, onde.z, 0.3) : null;
      return { tipo: "abertura" as const, onde, angulo: perto ? Math.atan2(perto.seg.z2 - perto.seg.z1, perto.seg.x2 - perto.seg.x1) : 0, x: paira.x, z: paira.z, larg: LARGURA_ABERTURA[ferramenta] };
    }
    return null;
  }, [paira, ferramenta, modelo, piso]);

  const salaPrevia = previa?.tipo === "sala" ? {
    x0: encaixar(Math.min(previa.a.x, previa.b.x)), z0: encaixar(Math.min(previa.a.z, previa.b.z)),
    x1: encaixar(Math.max(previa.a.x, previa.b.x)), z1: encaixar(Math.max(previa.a.z, previa.b.z)),
  } : null;
  const paredePrevia = previa?.tipo === "parede" ? pontasDaParede(previa.a.x, previa.a.z, previa.b.x, previa.b.z) : null;
  const compParede = paredePrevia ? projetar(paredePrevia, paredePrevia.x2, paredePrevia.z2).comp : 0;
  const salaSel = sel?.tipo === "sala" ? piso.salas.find((s) => s.id === sel.id) : undefined;
  const objSel = sel?.tipo === "objeto" ? piso.objetos.find((o) => o.id === sel.id) : undefined;

  return (
    <>
      <color attach="background" args={[OSSO]} />
      <hemisphereLight args={["#FFFFFF", OSSO, 1.4]} />
      <ambientLight intensity={0.6} />
      <directionalLight position={[30, 60, 25]} intensity={1.6} />

      <Grelha area={area} material={r.mat.linhaSuave} forte={r.mat.linhaForte} />
      {(pisoAbaixo?.salas ?? []).map((s) => (
        <ContornoChao key={s.id} x0={s.x} z0={s.z} x1={s.x + s.larg} z1={s.z + s.prof} y={-0.205} material={r.mat.linhaPisoAbaixo} />
      ))}

      <PisoConstruido r={r} piso={piso} y={0} sel={sel} />
      {piso.salas.map((s) => (
        <Etiqueta key={s.id} x={s.x + s.larg / 2} y={ALT_PAREDE + 0.35} z={s.z + s.prof / 2} destaque={salaSel?.id === s.id}>
          <span className="block whitespace-nowrap font-semibold">{s.nome}</span>
          {salaSel?.id === s.id ? <span className="block whitespace-nowrap text-muted-foreground">{medidasDaSala(s.larg, s.prof)}</span> : null}
        </Etiqueta>
      ))}
      {objSel ? (() => { const f = pegadaDoObjeto(objSel); return <ContornoChao x0={objSel.x - f.larg / 2 - 0.08} z0={objSel.z - f.prof / 2 - 0.08} x1={objSel.x + f.larg / 2 + 0.08} z1={objSel.z + f.prof / 2 + 0.08} y={0.04} material={r.mat.linhaSel} />; })() : null}

      {ativos.map((a) => {
        const escolhido = sel?.tipo === "ativo" && sel.id === a.id;
        return (
          <group key={a.id}>
            <FormaEquipamento r={r} c={a.c} x={a.x} b={a.c.y} z={a.z} sel={escolhido} />
            {escolhido ? <Etiqueta destaque x={a.x} y={a.c.y + a.c.alt + 0.9} z={a.z}><span className="font-semibold">{a.nome}</span></Etiqueta> : null}
          </group>
        );
      })}

      {salaPrevia ? (
        <group>
          <mesh geometry={r.geo.caixa} material={r.mat.fantasma} position={[(salaPrevia.x0 + salaPrevia.x1) / 2, 0, (salaPrevia.z0 + salaPrevia.z1) / 2]} scale={[Math.max(0.05, salaPrevia.x1 - salaPrevia.x0), ALT_PAREDE, Math.max(0.05, salaPrevia.z1 - salaPrevia.z0)]} />
          <ContornoChao x0={salaPrevia.x0} z0={salaPrevia.z0} x1={salaPrevia.x1} z1={salaPrevia.z1} y={ALT_PAREDE + 0.01} material={r.mat.linhaSel} />
          <Etiqueta destaque x={(salaPrevia.x0 + salaPrevia.x1) / 2} y={ALT_PAREDE + 0.5} z={(salaPrevia.z0 + salaPrevia.z1) / 2}>
            {medidasDaSala(salaPrevia.x1 - salaPrevia.x0, salaPrevia.z1 - salaPrevia.z0)}
          </Etiqueta>
        </group>
      ) : null}
      {paredePrevia && compParede > 0.05 ? (
        <group>
          <Caixa
            r={r} mat={r.mat.fantasma} arestas={false}
            x={(paredePrevia.x1 + paredePrevia.x2) / 2} y={0} z={(paredePrevia.z1 + paredePrevia.z2) / 2}
            l={compParede} a={ALT_PAREDE} p={ESP_PAREDE * 1.5} rotY={-Math.atan2(paredePrevia.z2 - paredePrevia.z1, paredePrevia.x2 - paredePrevia.x1)}
          />
          <Etiqueta destaque x={(paredePrevia.x1 + paredePrevia.x2) / 2} y={ALT_PAREDE + 0.5} z={(paredePrevia.z1 + paredePrevia.z2) / 2}>
            {`${(Math.round(compParede * 100) / 100).toLocaleString("pt-PT")} m`}
          </Etiqueta>
        </group>
      ) : null}
      {fantasma?.tipo === "objeto" && modelo ? <ObjetoGenerico r={r} modelo={modelo} x={fantasma.x} y={0} z={fantasma.z} rot={rot} fantasma="bom" /> : null}
      {fantasma?.tipo === "abertura" ? (
        fantasma.onde
          ? <Caixa r={r} mat={r.mat.fantasma} arestas={false} x={fantasma.onde.x} y={0} z={fantasma.onde.z} l={fantasma.larg} a={ALT_PAREDE + 0.1} p={0.3} rotY={-fantasma.angulo} />
          : <mesh geometry={r.geo.cil} material={r.mat.fantasmaMau} position={[fantasma.x, 0, fantasma.z]} scale={[0.25, 0.05, 0.25]} />
      ) : null}

      <OrbitControls makeDefault enableDamping={false} maxPolarAngle={Math.PI / 2 - 0.12} minDistance={3} screenSpacePanning={false} />
      <Camara enquadramento={props.enquadramento} vista={props.vista} enquadrar={props.enquadrar} />
    </>
  );
}

export default function CenaConstruir(props: CenaConstruirProps) {
  const perder = useRef(props.aoPerderContexto);
  perder.current = props.aoPerderContexto;
  const vivos = useRef(props);
  vivos.current = props;
  const cursor = props.ferramenta === "mao" ? "grab" : props.ferramenta === "apagar" ? "pointer" : "crosshair";
  return (
    <Canvas
      dpr={[1, 2]}
      frameloop="demand"
      gl={{ antialias: true, powerPreference: "default" }}
      camera={{ fov: 40, near: 0.1, far: 800, position: [20, 25, 20] }}
      role="img"
      aria-label={props.rotulo}
      style={{ touchAction: "none", cursor }}
      onCreated={({ gl }) => {
        gl.domElement.addEventListener("webglcontextlost", (ev) => {
          ev.preventDefault();
          console.warn("[Construir] o contexto WebGL perdeu-se");
          perder.current();
        }, { once: true });
      }}
    >
      <Conteudo {...props} vivos={vivos} />
    </Canvas>
  );
}
