// BMG-Services (fase 1): a maquete 3D do edifício (react-three-fiber), portada do protótipo (j3.js / j3x.js). Carrega-se à parte
// (carregarMaquete.ts), só quando se abre o separador «Maquete 3D»: three, fiber e drei não entram no bundle da ficha.
//  - o prédio procedural (PredioProcedural): pisos, caves, fachadas desenhadas em canvas, planta de cada nível e cobertura;
//  - a luz pela hora do dia em Lisboa (sol.ts), céu do drei de dia e janelas acesas à noite;
//  - os pinos das ocorrências abertas, o corte por níveis, o explodir dos pisos e o raio-X com os equipamentos;
//  - desempenho: frameloop «demand» (só desenha quando algo muda), DPR até 1,5, sombras 1024 e sem pós-processamento.
import { useEffect, useId, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { ContactShadows, Environment, Lightformer, OrbitControls, Sky } from "@react-three/drei";
import * as THREE from "three";
import { Box, Clock, Eye, Footprints, Home, ScanLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { CorteNiveis } from "./CorteNiveis";
import { IconesRaioX } from "./RaioX";
import { PinsOcorrencias } from "./PinsOcorrencias";
import { PredioProcedural } from "./PredioProcedural";
import { afastamento, espacoVisivel, vistaCamara, type Ancora, type Dimensoes, type EdificioMaquete, type EquipMaquete, type EspacoMaquete, type PinMaquete, type Vista } from "./geometria";
import { horaTexto } from "./sol";
import { useMaquete3D } from "./useMaquete3D";

export interface MaqueteEdificioProps {
  edificio: EdificioMaquete;
  espacos: readonly EspacoMaquete[];
  pins: readonly PinMaquete[];
  equipamentos: readonly EquipMaquete[];
  /** O espaço escolhido (realçado). */
  selecionado?: string | null;
  aoEscolherEspaco?: (id: string) => void;
  aoAbrirOcorrencia?: (id: string) => void;
  className?: string;
}

const reduzMovimento = (): boolean => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Leva a câmara à vista pedida (voo suave; imediato com «reduzir movimento»). */
function Camara({ d, vista }: { d: Dimensoes; vista: { tipo: Vista; n: number } }) {
  const controls = useThree((s) => s.controls) as unknown as { target: THREE.Vector3; update: () => void; maxPolarAngle: number } | null;
  const camera = useThree((s) => s.camera);
  const invalidate = useThree((s) => s.invalidate);
  const voo = useRef<{ p0: THREE.Vector3; t0: THREE.Vector3; p1: THREE.Vector3; t1: THREE.Vector3; ini: number; dur: number } | null>(null);
  const primeira = useRef(true);
  useEffect(() => {
    if (!controls) return;
    controls.maxPolarAngle = vista.tipo === "rua" ? Math.PI * 0.66 : Math.PI / 2 - 0.04;
    const alvo = vistaCamara(d, vista.tipo);
    const P = new THREE.Vector3(...alvo.pos), T = new THREE.Vector3(...alvo.alvo);
    if (primeira.current) {
      // abre de longe e voa até à vista geral
      primeira.current = false;
      const ini = vistaCamara(d, "inicio");
      camera.position.set(...ini.pos);
      controls.target.set(...ini.alvo);
      controls.update();
    }
    if (reduzMovimento()) {
      camera.position.copy(P); controls.target.copy(T); controls.update(); voo.current = null;
    } else voo.current = { p0: camera.position.clone(), t0: controls.target.clone(), p1: P, t1: T, ini: performance.now(), dur: 1100 };
    invalidate();
  }, [vista, d, controls, camera, invalidate]);
  useFrame(() => {
    const v = voo.current;
    if (!v || !controls) return;
    const k = Math.min(1, (performance.now() - v.ini) / v.dur);
    const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
    camera.position.lerpVectors(v.p0, v.p1, e);
    controls.target.lerpVectors(v.t0, v.t1, e);
    controls.update();
    if (k >= 1) voo.current = null;
    else invalidate();
  });
  return null;
}

/** A caixa de realce do espaço escolhido. */
function Realce({ d, a, corte, expRef }: { d: Dimensoes; a: Ancora | undefined; corte: number | null; expRef: React.MutableRefObject<number> }) {
  const g = useRef<THREE.LineSegments>(null);
  const geo = useRef(new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)));
  useEffect(() => () => geo.current.dispose(), []);
  useFrame(() => {
    const m = g.current;
    if (!m) return;
    if (!a || !espacoVisivel(d, a, corte)) { m.visible = false; return; }
    const [[x0, y0, z0], [x1, y1, z1]] = a.caixa;
    const off = a.span ? 0 : afastamento(d, a.idx, expRef.current);
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2 + off, (z0 + z1) / 2);
    m.scale.set(x1 - x0 + 0.35, y1 - y0 + 0.35, z1 - z0 + 0.35);
    m.visible = true;
  });
  return (
    <lineSegments ref={g} geometry={geo.current} renderOrder={6}>
      <lineBasicMaterial color="#4462ff" depthTest={false} transparent />
    </lineSegments>
  );
}

/** A luz do sol (ou da lua) e o céu. */
function Luz({ d, luz }: { d: Dimensoes; luz: ReturnType<typeof useMaquete3D>["luz"] }) {
  const sol = useRef<THREE.DirectionalLight>(null);
  const R = Math.max(d.W, d.D, d.Hf) + 10;
  const alvo: [number, number, number] = [0, d.Hf * 0.3, 0];
  const pos: [number, number, number] = [alvo[0] + luz.direcao[0] * R * 3, alvo[1] + luz.direcao[1] * R * 3, alvo[2] + luz.direcao[2] * R * 3];
  useEffect(() => {
    const l = sol.current;
    if (!l) return;
    l.target.position.set(...alvo);
    l.target.updateMatrixWorld();
    const c = l.shadow.camera;
    c.left = -R * 1.3; c.right = R * 1.3; c.top = R * 1.3; c.bottom = -R * 1.3; c.near = 1; c.far = R * 6;
    c.updateProjectionMatrix();
  });
  const dia = luz.noite < 0.5;
  return (
    <>
      <hemisphereLight args={[dia ? "#dfeaff" : "#34497a", dia ? "#cbb79a" : "#0d0d12", luz.ambiente]} />
      <directionalLight ref={sol} position={pos} intensity={luz.intensidade} color={luz.cor} castShadow
        shadow-mapSize-width={1024} shadow-mapSize-height={1024} shadow-bias={-0.0004} shadow-normalBias={0.03} />
      {luz.el > -5
        ? <Sky distance={4500} sunPosition={[luz.direcao[0] * 100, luz.direcao[1] * 100, luz.direcao[2] * 100]} turbidity={6} rayleigh={1.2} mieCoefficient={0.004} mieDirectionalG={0.8} />
        : <color attach="background" args={["#0a1530"]} />}
      <fog attach="fog" args={[dia ? "#dfe9f5" : "#0b1428", 90, 540]} />
    </>
  );
}

function Cena({ props, m, expRef, aoPassar }: { props: MaqueteEdificioProps; m: ReturnType<typeof useMaquete3D>; expRef: React.MutableRefObject<number>; aoPassar: (id: string | null) => void }) {
  const { edificio, espacos, pins, equipamentos, selecionado, aoEscolherEspaco, aoAbrirOcorrencia } = props;
  const nome = (id: string) => espacos.find((s) => s.id === id)?.nome ?? "Espaço";
  return (
    <>
      <Luz d={m.d} luz={m.luz} />
      <Environment frames={1} resolution={64}>
        <Lightformer intensity={1.6} position={[0, 6, -10]} scale={[14, 8, 1]} />
        <Lightformer intensity={0.8} rotation-x={Math.PI / 2} position={[0, 10, 0]} scale={[20, 20, 1]} />
        <Lightformer intensity={0.6} rotation-y={Math.PI / 2} position={[-10, 4, 0]} scale={[14, 6, 1]} />
      </Environment>
      <PredioProcedural edificio={edificio} espacos={espacos} corte={m.corte} explodir={m.explodir} raioX={m.raioX} noite={m.luz.noite}
        expRef={expRef} aoEscolherEspaco={aoEscolherEspaco} aoPassar={aoPassar} />
      <ContactShadows position={[0, 0.04, 0]} scale={Math.max(m.d.W, m.d.D) + 14} far={Math.max(8, m.d.Hf * 0.6)} blur={2.2} opacity={0.45} resolution={512} />
      <PinsOcorrencias d={m.d} ancoras={m.ancoras} pins={pins} nomeEspaco={nome} corte={m.corte} expRef={expRef} aoAbrir={(id) => aoAbrirOcorrencia?.(id)} />
      <IconesRaioX ligado={m.raioX} d={m.d} ancoras={m.ancoras} equipamentos={equipamentos} corte={m.corte} expRef={expRef} />
      <Realce d={m.d} a={selecionado ? m.ancoras[selecionado] : undefined} corte={m.corte} expRef={expRef} />
      <OrbitControls makeDefault enableDamping dampingFactor={0.08} minDistance={6} maxDistance={260} screenSpacePanning />
      <Camara d={m.d} vista={m.vista} />
    </>
  );
}

const VISTAS: readonly { v: Vista; l: string; I: typeof Box }[] = [
  { v: "geral", l: "Vista geral", I: Box }, { v: "frente", l: "Frente", I: Eye }, { v: "cobertura", l: "Cobertura", I: Home }, { v: "rua", l: "Vista de rua", I: Footprints },
];

export default function MaqueteEdificio(props: MaqueteEdificioProps) {
  const { edificio, espacos, pins, equipamentos, className } = props;
  const m = useMaquete3D(edificio, espacos);
  const expRef = useRef(0);
  const [hover, setHover] = useState<string | null>(null);
  const idHora = useId();
  const sobre = hover ? espacos.find((s) => s.id === hover) : null;
  const nAbertas = hover ? pins.filter((p) => p.espacoId === hover).length : 0;
  const nEquip = hover ? equipamentos.filter((q) => q.espacoId === hover).length : 0;
  return (
    <div className={cn("flex flex-col gap-3", className)} data-testid="maquete-3d">
      <div role="toolbar" aria-label="Controlo da maquete" className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1.5">
          {VISTAS.map(({ v, l, I }) => (
            <Button key={v} type="button" size="sm" variant="outline" className="gap-1.5" onClick={() => m.verVista(v)}>
              <I className="h-4 w-4" aria-hidden="true" />{l}
            </Button>
          ))}
        </div>
        <CorteNiveis d={m.d} corte={m.corte} aoCortar={m.setCorte} explodir={m.explodir} aoExplodir={m.setExplodir} />
        <Button type="button" size="sm" variant={m.raioX ? "default" : "outline"} aria-pressed={m.raioX} className="gap-1.5" onClick={() => m.setRaioX(!m.raioX)}>
          <ScanLine className="h-4 w-4" aria-hidden="true" />Raio-X
        </Button>
      </div>
      <div className="relative h-[min(62vh,620px)] min-h-[360px] overflow-hidden rounded-lg border bg-muted">
        <Canvas
          shadows
          dpr={[1, 1.5]}
          frameloop="demand"
          gl={{ antialias: true, powerPreference: "high-performance" }}
          camera={{ fov: 38, near: 0.5, far: 1600, position: [60, 40, 70] }}
          role="img"
          aria-label="Maquete 3D do edifício. Use a lista de espaços para navegar com o teclado."
          style={{ cursor: hover ? "pointer" : "grab" }}
        >
          <Cena props={props} m={m} expRef={expRef} aoPassar={setHover} />
        </Canvas>
        <span className="pointer-events-none absolute left-3 top-3 rounded-md bg-background/90 px-2 py-1 text-xs font-medium text-muted-foreground shadow-sm">Modelo aproximado</span>
        {sobre ? (
          <div role="status" className="pointer-events-none absolute bottom-3 left-3 max-w-xs rounded-md bg-background/95 px-3 py-2 text-sm shadow ring-1 ring-border">
            <b className="block">{sobre.nome}</b>
            <span className="text-muted-foreground">
              {nAbertas ? `${nAbertas} ${nAbertas === 1 ? "ocorrência aberta" : "ocorrências abertas"}` : "Sem ocorrências abertas"}
              {nEquip ? ` · ${nEquip} equip.` : ""}
            </span>
            <span className="block text-xs text-muted-foreground">Clique para abrir</span>
          </div>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <Clock className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        <label htmlFor={idHora} className="text-muted-foreground">Hora do dia</label>
        <input id={idHora} type="range" min={6} max={22} step={0.25} value={m.hora} aria-valuetext={horaTexto(m.hora)}
          onChange={(e) => m.setHora(Number(e.target.value))} className="h-6 w-48 cursor-pointer accent-[hsl(var(--primary))]" />
        <output htmlFor={idHora} className="font-medium tabular-nums">{horaTexto(m.hora)}</output>
        <span className="text-muted-foreground">{m.luz.descricao}</span>
        <Button type="button" size="sm" variant="ghost" onClick={m.agora}>Agora</Button>
        <span className="ml-auto text-xs text-muted-foreground">Arraste para rodar · roda do rato ou dois dedos para aproximar · toque num piso para o abrir</span>
      </div>
    </div>
  );
}
