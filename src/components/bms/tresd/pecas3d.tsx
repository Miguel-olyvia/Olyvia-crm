// BMLar Beta: as peças 3D partilhadas pela cena do edifício (Cena3D.tsx) e pela cena do modo «Construir» (CenaConstruir.tsx).
// Importa three: só entra nos ficheiros do 3D, que se carregam à parte. Materiais e geometrias são um de cada e libertam-se ao
// desmontar. As cores do que se constrói (chão das salas, objetos do catálogo) vêm de regrasConstrucao.ts.
import { useEffect, useMemo, useRef, type ReactNode } from "react";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import {
  ALT_PAREDE, corDoChao, modeloPorId, pecasDaParede, segmentosDoPiso,
  type ItemRef, type ObjetoC, type PisoC,
} from "./regrasConstrucao";
import { VIDRO, encostarEtiqueta, type ColocacaoAtivo } from "./regrasPlanta";

export const AZUL = "#4462FF";
export const OSSO = "#F5F0E8";
export const TINTA = "#1B1D22";

/** Materiais e geometrias partilhados por toda a cena (um de cada; libertam-se ao desmontar). */
export function useRecursos() {
  const r = useMemo(() => {
    const std = (cor: string, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color: cor, roughness: 0.85, metalness: 0, ...extra });
    // vidro: translúcido e sem escrever profundidade (não tapa o piso de baixo nem se tapa a si próprio)
    const vidro = (cor: string, opacity: number) => std(cor, { transparent: true, opacity, depthWrite: false });
    const mat = {
      laje: std("#FFFFFF"),
      lajeInvisivel: new THREE.MeshBasicMaterial({ visible: false }),
      chao: std("#FBF8F3"),
      chaoSel: std("#DCE2FF"),
      parede: std("#E9E4DB"),
      lajeVidro: vidro("#FFFFFF", VIDRO.laje),
      chaoVidro: vidro("#FBF8F3", VIDRO.chao),
      chaoSelVidro: vidro("#DCE2FF", Math.min(1, VIDRO.chao * 2)),
      paredeVidro: vidro("#E9E4DB", VIDRO.paredes),
      azulVidro: vidro(AZUL, Math.min(1, VIDRO.paredes * 1.5)),
      equip: std("#5B616C"),
      equipClaro: std("#C9CDD3"),
      grelha: std("#2A2D33"),
      extintor: std("#C8102E"),
      balcao: std("#FFFFFF"),
      azul: std(AZUL),
      alerta: std("#C62828", { emissive: "#7A0E0E", emissiveIntensity: 0.4 }),
      pele: std("#D9B08C"),
      roupa: std("#3A3F4A"),
      colete: std("#F08A24"),
      capacete: std("#FFD503"),
      calca: std("#2B2E35"),
      invisivel: new THREE.MeshBasicMaterial({ visible: false }),
      modeloEspaco: new THREE.MeshBasicMaterial({ color: AZUL, transparent: true, opacity: 0.12, depthWrite: false }),
      janela: std("#9FC6E8", { transparent: true, opacity: 0.45, depthWrite: false }),
      folha: std("#C9A97A"),
      fantasma: std(AZUL, { transparent: true, opacity: 0.35, depthWrite: false }),
      fantasmaMau: std("#C62828", { transparent: true, opacity: 0.3, depthWrite: false }),
      linha: new THREE.LineBasicMaterial({ color: TINTA }),
      linhaSel: new THREE.LineBasicMaterial({ color: AZUL }),
      linhaSuave: new THREE.LineBasicMaterial({ color: "#D8D1C3" }),
      linhaForte: new THREE.LineBasicMaterial({ color: "#B3AB9B" }),
      linhaPisoAbaixo: new THREE.LineBasicMaterial({ color: "#8E9BD6" }),
    };
    const caixa = new THREE.BoxGeometry(1, 1, 1);
    caixa.translate(0, 0.5, 0); // a base no chão: escala em y = altura
    const geo = {
      caixa,
      arestas: new THREE.EdgesGeometry(caixa),
      cil: new THREE.CylinderGeometry(1, 1, 1, 18).translate(0, 0.5, 0),
      tronco: new THREE.CapsuleGeometry(0.17, 0.42, 4, 10),
      cabeca: new THREE.SphereGeometry(0.12, 14, 10),
      capacete: new THREE.SphereGeometry(0.135, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2),
      perna: new THREE.BoxGeometry(0.11, 0.8, 0.13),
      sinal: new THREE.OctahedronGeometry(0.22),
    };
    // as cores do que se constrói (chão das salas, peças dos objetos): um material por cor, opaco ou de vidro, feito quando é preciso
    const cores = new Map<string, THREE.MeshStandardMaterial>();
    const cor = (hex: string, translucido = false) => {
      const chave = `${hex}|${translucido ? 1 : 0}`;
      let m = cores.get(chave);
      if (!m) { m = translucido ? vidro(hex, Math.min(1, VIDRO.chao * 2)) : std(hex); cores.set(chave, m); }
      return m;
    };
    return { mat, geo, cor, cores };
  }, []);
  useEffect(() => () => {
    Object.values(r.mat).forEach((m) => m.dispose());
    Object.values(r.geo).forEach((g) => g.dispose());
    r.cores.forEach((m) => m.dispose());
    r.cores.clear();
  }, [r]);
  return r;
}
export type Recursos = ReturnType<typeof useRecursos>;

/** Uma caixa com a base em (x, y, z) e as arestas finas por cima. */
export function Caixa({ r, mat, x, y, z, l, a, p, arestas = true, sel = false, rotY = 0 }: { r: Recursos; mat: THREE.Material; x: number; y: number; z: number; l: number; a: number; p: number; arestas?: boolean; sel?: boolean; rotY?: number }) {
  return (
    <group position={[x, y, z]} rotation={[0, rotY, 0]} scale={[l, a, p]}>
      <mesh geometry={r.geo.caixa} material={mat} />
      {arestas ? <lineSegments geometry={r.geo.arestas} material={sel ? r.mat.linhaSel : r.mat.linha} /> : null}
    </group>
  );
}

/** A figura de uma pessoa (técnico com colete e capacete; posto com roupa escura). */
export function Figura({ r, x, y, z, tecnico }: { r: Recursos; x: number; y: number; z: number; tecnico: boolean }) {
  return (
    <group position={[x, y, z]}>
      <mesh geometry={r.geo.perna} material={r.mat.calca} position={[-0.08, 0.4, 0]} />
      <mesh geometry={r.geo.perna} material={r.mat.calca} position={[0.08, 0.4, 0]} />
      <mesh geometry={r.geo.tronco} material={tecnico ? r.mat.colete : r.mat.roupa} position={[0, 1.1, 0]} />
      <mesh geometry={r.geo.cabeca} material={r.mat.pele} position={[0, 1.6, 0]} />
      {tecnico ? <mesh geometry={r.geo.capacete} material={r.mat.capacete} position={[0, 1.64, 0]} /> : null}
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
    <Html position={[x, y, z]} center zIndexRange={[20, 0]} pointerEvents="none" calculatePosition={calcular}>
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

/** O desenho de um equipamento ou de um posto (sem o alvo de toque), com a base em (x, b, z). */
export function FormaEquipamento({ r, c, x, b, z, sel }: { r: Recursos; c: Pick<ColocacaoAtivo, "forma" | "larg" | "prof" | "alt">; x: number; b: number; z: number; sel: boolean }) {
  const corpo = sel ? r.mat.azul : c.forma === "extintor" ? r.mat.extintor : c.forma === "elevador" || c.forma === "balcao" ? r.mat.equipClaro : r.mat.equip;
  return (
    <group>
      {c.forma === "extintor" ? (
        <mesh geometry={r.geo.cil} material={corpo} position={[x, b, z]} scale={[c.larg / 2, c.alt, c.larg / 2]} />
      ) : (
        <Caixa r={r} mat={c.forma === "balcao" && !sel ? r.mat.balcao : corpo} x={x} y={b} z={z} l={c.larg} a={c.alt} p={c.prof} sel={sel} />
      )}
      {c.forma === "avac"
        ? [-0.3, 0, 0.3].map((d) => <Caixa key={d} r={r} mat={r.mat.grelha} x={x + d * c.larg} y={b + c.alt} z={z} l={0.06} a={0.03} p={c.prof * 0.8} arestas={false} />)
        : null}
      {c.forma === "balcao" ? <Figura r={r} x={x} y={b} z={z - c.prof / 2 - 0.45} tecnico={false} /> : null}
    </group>
  );
}

/** Um objeto do catálogo: as suas peças (caixas e cilindros) à volta do centro, rodado de 90 em 90 graus. */
export function ObjetoGenerico({ r, modelo, x, y, z, rot, sel = false, fantasma = null }: {
  r: Recursos; modelo: string; x: number; y: number; z: number; rot: number; sel?: boolean;
  /** Pré-visualização antes de pousar: translúcido azul (cabe) ou vermelho (não se pode pôr aqui). */
  fantasma?: "bom" | "mau" | null;
}) {
  const m = modeloPorId(modelo);
  if (!m) return null;
  return (
    <group position={[x, y, z]} rotation={[0, (-rot * Math.PI) / 180, 0]}>
      {m.pecas.map((pc, i) => (
        <mesh
          key={i}
          geometry={pc.f === "cil" ? r.geo.cil : r.geo.caixa}
          material={fantasma ? (fantasma === "bom" ? r.mat.fantasma : r.mat.fantasmaMau) : r.cor(pc.cor)}
          position={[pc.x, pc.y, pc.z]}
          scale={pc.f === "cil" ? [pc.l / 2, pc.a, pc.p / 2] : [pc.l, pc.a, pc.p]}
        />
      ))}
      {sel ? (
        <group scale={[m.larg + 0.1, m.alt + 0.05, m.prof + 0.1]}>
          <lineSegments geometry={r.geo.arestas} material={r.mat.linhaSel} />
        </group>
      ) : null}
    </group>
  );
}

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

/**
 * Um piso construído à mão, em coordenadas absolutas (quem o usa põe-no no sítio com um grupo): o chão de cada sala, as paredes já
 * com portas e janelas, e os objetos. `vidro` = piso translúcido (vista «Todos», com outro piso por baixo).
 */
export function PisoConstruido({ r, piso, y, vidro = false, sel = null, salaSel = null, alt = ALT_PAREDE, escondido = null }: {
  r: Recursos; piso: PisoC; y: number; vidro?: boolean;
  /** O item escolhido no modo «Construir» (fica a azul). */
  sel?: ItemRef | null;
  /** A sala a realçar (na ficha: a do ativo «espaço» escolhido). */
  salaSel?: string | null;
  alt?: number;
  /** Um objeto que não se desenha aqui (está a ser arrastado e desenha-se à parte). */
  escondido?: string | null;
}) {
  const segs = useMemo(() => segmentosDoPiso(piso), [piso]);
  const pecas = useMemo(
    () => segs.flatMap((s) => pecasDaParede(s, piso.aberturas, alt).map((pc) => ({ pc, dono: s.salaId ?? s.paredeId }))),
    [segs, piso.aberturas, alt],
  );
  const eSel = (tipo: ItemRef["tipo"], id: string) => sel?.tipo === tipo && sel.id === id;
  return (
    <group>
      {piso.salas.map((s) => {
        const escolhida = eSel("sala", s.id) || salaSel === s.id;
        return (
          <group key={s.id}>
            {/* a laje da sala (por baixo do chão) e o chão com o acabamento */}
            <group position={[s.x + s.larg / 2, y - 0.2, s.z + s.prof / 2]} scale={[s.larg, 0.2, s.prof]}>
              <mesh geometry={r.geo.caixa} material={vidro ? r.mat.lajeVidro : r.mat.laje} />
              <lineSegments geometry={r.geo.arestas} material={r.mat.linha} />
            </group>
            <mesh
              geometry={r.geo.caixa}
              material={escolhida ? (vidro ? r.mat.chaoSelVidro : r.mat.chaoSel) : r.cor(corDoChao(s.chao), vidro)}
              position={[s.x + s.larg / 2, y, s.z + s.prof / 2]}
              scale={[s.larg, 0.03, s.prof]}
            />
            {escolhida ? <ContornoChao x0={s.x} z0={s.z} x1={s.x + s.larg} z1={s.z + s.prof} y={y + alt + 0.01} material={r.mat.linhaSel} /> : null}
          </group>
        );
      })}
      {pecas.map(({ pc, dono }, i) => {
        // a sala escolhida fica com o chão e as arestas a azul; só uma parede solta escolhida fica toda azul
        const destaque = !!dono && (eSel("sala", dono) || eSel("parede", dono) || salaSel === dono);
        const cheia = !!dono && (eSel("parede", dono) || salaSel === dono);
        const mat = pc.tipo === "vidro" ? r.mat.janela : pc.tipo === "folha" ? r.mat.folha : vidro ? (cheia ? r.mat.azulVidro : r.mat.paredeVidro) : cheia ? r.mat.azul : r.mat.parede;
        return <Caixa key={i} r={r} mat={mat} x={pc.x} y={y + pc.y0} z={pc.z} l={pc.comp} a={pc.alt} p={pc.esp} rotY={-pc.angulo} arestas={pc.tipo !== "vidro"} sel={destaque} />;
      })}
      {piso.aberturas.map((a) => (eSel("abertura", a.id) ? (
        <mesh key={a.id} geometry={r.geo.cil} material={r.mat.azul} position={[a.x, y + alt + 0.05, a.z]} scale={[0.12, 0.12, 0.12]} />
      ) : null))}
      {piso.objetos.map((o: ObjetoC) => (o.id === escondido ? null : (
        <ObjetoGenerico key={o.id} r={r} modelo={o.modelo} x={o.x} y={y} z={o.z} rot={o.rot} sel={eSel("objeto", o.id)} />
      )))}
    </group>
  );
}
