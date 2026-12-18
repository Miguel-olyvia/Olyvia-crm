// BMLar Beta: a cena 3D do edifício (react-three-fiber). Carrega-se à parte (carregarCena.ts): é o único ficheiro do 3D que importa
// three, fiber e drei. Estilo do site BMG: fundo osso, lajes brancas, linhas escuras finas, azul #4462FF na seleção; sem sombras, sem
// pós-processamento, sem rua nem ciclo do sol. Desenha-se só quando algo muda (frameloop="demand").
//  - com modelo (.glb do levantamento): o modelo, e por cima os ativos e os bonecos; sem modelo: o interior inventado (regrasPlanta.ts);
//  - tocar num ativo escolhe-o; no modo «Mover ativos», com um ativo escolhido, tocar no chão do piso põe-no lá (posição provisória);
//  - os alvos de toque são volumes invisíveis maiores do que os objetos pequenos (um extintor tem 30 cm; o alvo tem 1,2 m);
//  - na vista «Todos», os pisos que têm outro por baixo ficam de vidro (laje, chão e paredes translúcidos, sem escrever
//    profundidade) para se ver o que está em cada piso; um toque atravessa o vidro (regrasPlanta.ts: escolherToque).
import { Component, Suspense, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import { Canvas, useThree, type ThreeEvent } from "@react-three/fiber";
import { Html, OrbitControls, useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { NOME_ESTADO, type EstadoAtivo } from "@/lib/bms/tipos";
import {
  OLHAR_PISO, OLHAR_TODOS, VIDRO, alturaDoPiso, distanciaParaPiso, encostarEtiqueta, enquadrarTodos, escolherToque, meiaLarguraEtiqueta, opacidadesDoPiso,
  type AlvoToque, type BonecoPlanta, type ColocacaoAtivo, type Planta,
} from "./regrasPlanta";

export interface InfoAtivo3D {
  nome: string;
  codigo: string | null;
  estado: EstadoAtivo;
}

export interface Cena3DProps {
  planta: Planta;
  info: Readonly<Record<string, InfoAtivo3D>>;
  /** null = todos os pisos, empilhados. */
  pisoVisivel: string | null;
  selecionadoId: string | null;
  bonecos: readonly BonecoPlanta[];
  modeloUrl: string | null;
  /** Mudar `n` volta a enquadrar a câmara: no piso (ou no edifício todo) ou no ativo escolhido. */
  enquadrar: { n: number; alvo: "piso" | "ativo" };
  /** Modo «Mover ativos» com um ativo escolhido: o próximo toque no piso põe-no lá. */
  aColocar: boolean;
  aoTocarAtivo: (id: string) => void;
  aoTocarVazio: () => void;
  /** x e z no plano do piso (convenção de regrasPlanta.ts). */
  aoTocarChao: (x: number, z: number) => void;
  aoFalharModelo: (e: unknown) => void;
  /** O browser tirou o contexto WebGL (telemóvel em segundo plano, falta de memória): o ecrã mostra o aviso e «Tentar de novo». */
  aoPerderContexto: () => void;
  rotulo: string;
}

const AZUL = "#4462FF";
const OSSO = "#F5F0E8";
const TINTA = "#1B1D22";
const ARRASTO_PX = 8; // um toque que se mexeu mais do que isto foi rodar a câmara, não escolher

/** Materiais e geometrias partilhados por toda a cena (um de cada; libertam-se ao desmontar). */
function useRecursos() {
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
      linha: new THREE.LineBasicMaterial({ color: TINTA }),
      linhaSel: new THREE.LineBasicMaterial({ color: AZUL }),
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
    return { mat, geo };
  }, []);
  useEffect(() => () => {
    Object.values(r.mat).forEach((m) => m.dispose());
    Object.values(r.geo).forEach((g) => g.dispose());
  }, [r]);
  return r;
}
type Recursos = ReturnType<typeof useRecursos>;

/** Uma caixa com a base em (x, y, z) e as arestas finas por cima. */
function Caixa({ r, mat, x, y, z, l, a, p, arestas = true, sel = false }: { r: Recursos; mat: THREE.Material; x: number; y: number; z: number; l: number; a: number; p: number; arestas?: boolean; sel?: boolean }) {
  return (
    <group position={[x, y, z]} scale={[l, a, p]}>
      <mesh geometry={r.geo.caixa} material={mat} />
      {arestas ? <lineSegments geometry={r.geo.arestas} material={sel ? r.mat.linhaSel : r.mat.linha} /> : null}
    </group>
  );
}

/** A figura de uma pessoa (técnico com colete e capacete; posto com roupa escura). */
function Figura({ r, x, y, z, tecnico }: { r: Recursos; x: number; y: number; z: number; tecnico: boolean }) {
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

function Etiqueta({ x, y, z, children, destaque = false, meiaLargura }: {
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

interface Contexto {
  r: Recursos;
  planta: Planta;
  modelo: boolean;
  aColocar: boolean;
  selecionadoId: string | null;
  aoTocarAtivo: (id: string) => void;
  aoTocarVazio: () => void;
  aoTocarChao: (x: number, z: number) => void;
}

/** x e z do plano do piso para o mundo (o edifício fica centrado na origem). */
const mundoX = (p: Planta, x: number) => x - p.largura / 2;
const mundoZ = (p: Planta, z: number) => z - p.profundidade / 2;

/** O que cada objeto tocável diz de si (userData.toque), para o toque decidir com o raio todo. */
const alvo = (ativoId: string | null, tipo: AlvoToque["tipo"], opaco: boolean) => ({ toque: { ativoId, tipo, opaco } satisfies AlvoToque });

/**
 * O primeiro objeto tocado decide pelo raio todo (e.intersections, do mais perto para o mais longe) e pára a propagação: assim um
 * toque atravessa a laje de vidro dos pisos de cima e escolhe o equipamento que se vê por baixo.
 */
function tocar(ctx: Contexto, e: ThreeEvent<MouseEvent>) {
  if (e.delta > ARRASTO_PX) return;
  e.stopPropagation();
  if (ctx.aColocar) { ctx.aoTocarChao(e.point.x + ctx.planta.largura / 2, e.point.z + ctx.planta.profundidade / 2); return; }
  const id = escolherToque(e.intersections.map((i) => (i.object.userData as { toque?: AlvoToque }).toque));
  if (id) ctx.aoTocarAtivo(id);
  else ctx.aoTocarVazio();
}

function Espaco({ ctx, c, y, vidro }: { ctx: Contexto; c: ColocacaoAtivo; y: number; vidro: boolean }) {
  const { r, planta } = ctx;
  const sel = ctx.selecionadoId === c.id;
  const x0 = mundoX(planta, c.x - c.larg / 2), z0 = mundoZ(planta, c.z - c.prof / 2), x1 = x0 + c.larg, z1 = z0 + c.prof;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  const alt = 1.0, esp = 0.08, porta = Math.min(0.9, c.larg / 3);
  const parede = vidro ? (sel ? r.mat.azulVidro : r.mat.paredeVidro) : sel ? r.mat.azul : r.mat.parede;
  const chao = ctx.modelo ? (sel ? r.mat.chaoSel : r.mat.modeloEspaco) : vidro ? (sel ? r.mat.chaoSelVidro : r.mat.chaoVidro) : sel ? r.mat.chaoSel : r.mat.chao;
  return (
    <group>
      <mesh
        geometry={r.geo.caixa}
        material={chao}
        position={[cx, y, cz]}
        scale={[c.larg, 0.03, c.prof]}
        userData={alvo(c.id, "espaco", !vidro && !ctx.modelo)}
        onClick={(e) => tocar(ctx, e)}
      />
      {ctx.modelo ? null : (
        <>
          <Caixa r={r} mat={parede} x={cx} y={y} z={z0 + esp / 2} l={c.larg} a={alt} p={esp} arestas={false} />
          <Caixa r={r} mat={parede} x={x0 + esp / 2} y={y} z={cz} l={esp} a={alt} p={c.prof} arestas={false} />
          <Caixa r={r} mat={parede} x={x1 - esp / 2} y={y} z={cz} l={esp} a={alt} p={c.prof} arestas={false} />
          {/* parede da frente com a porta ao meio */}
          <Caixa r={r} mat={parede} x={x0 + (c.larg - porta) / 4} y={y} z={z1 - esp / 2} l={(c.larg - porta) / 2} a={alt} p={esp} arestas={false} />
          <Caixa r={r} mat={parede} x={x1 - (c.larg - porta) / 4} y={y} z={z1 - esp / 2} l={(c.larg - porta) / 2} a={alt} p={esp} arestas={false} />
          <group position={[cx, y, cz]} scale={[c.larg, alt, c.prof]}>
            <lineSegments geometry={r.geo.arestas} material={sel ? r.mat.linhaSel : r.mat.linha} />
          </group>
        </>
      )}
    </group>
  );
}

function Equipamento({ ctx, c, y }: { ctx: Contexto; c: ColocacaoAtivo; y: number }) {
  const { r, planta } = ctx;
  const sel = ctx.selecionadoId === c.id;
  const x = mundoX(planta, c.x), z = mundoZ(planta, c.z), b = y + c.y;
  const corpo = sel ? r.mat.azul : c.forma === "extintor" ? r.mat.extintor : c.forma === "elevador" || c.forma === "balcao" ? r.mat.equipClaro : r.mat.equip;
  // o alvo de toque: pelo menos 1,2 m de lado e 1,6 m de altura (dedo num telemóvel, de longe)
  const toque = { l: Math.max(1.2, c.larg + 0.4), a: Math.max(1.6, c.alt + 0.3), p: Math.max(1.2, c.prof + 0.4) };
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
      <mesh
        geometry={r.geo.caixa}
        material={r.mat.invisivel}
        position={[x, b, c.forma === "balcao" ? z - 0.3 : z]}
        scale={[toque.l, toque.a, c.forma === "balcao" ? toque.p + 0.6 : toque.p]}
        userData={alvo(c.id, "equipamento", false)}
        onClick={(e) => tocar(ctx, e)}
      />
    </group>
  );
}

function Alerta({ r, c, planta, y, estado }: { r: Recursos; c: ColocacaoAtivo; planta: Planta; y: number; estado: EstadoAtivo }) {
  const x = mundoX(planta, c.x), z = mundoZ(planta, c.z);
  const topo = y + c.y + (c.tipo === "espaco" ? 1.6 : c.alt + 0.6);
  return (
    <group>
      <mesh geometry={r.geo.sinal} material={r.mat.alerta} position={[x, topo, z]} />
      <Etiqueta x={x} y={topo + 0.55} z={z}>
        <span className="font-semibold text-destructive">{NOME_ESTADO[estado]}</span>
      </Etiqueta>
    </group>
  );
}

/** O modelo .glb do levantamento: centrado na origem, com o chão em y = 0 (metros). */
function Modelo({ url }: { url: string }) {
  const { scene } = useGLTF(url);
  const invalidate = useThree((s) => s.invalidate);
  // o deslocamento vai num grupo à volta (não se mexe no objeto da cache do useGLTF)
  const desvio = useMemo(() => {
    const caixa = new THREE.Box3().setFromObject(scene);
    const centro = caixa.getCenter(new THREE.Vector3());
    return [-centro.x, -caixa.min.y, -centro.z] as [number, number, number];
  }, [scene]);
  useEffect(() => { invalidate(); }, [scene, invalidate]);
  useEffect(() => () => {
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      m.geometry?.dispose();
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mt of mats) {
        if (!mt) continue;
        for (const v of Object.values(mt)) if (v instanceof THREE.Texture) v.dispose();
        mt.dispose();
      }
    });
    useGLTF.clear(url);
  }, [scene, url]);
  return (
    <group position={desvio}>
      <primitive object={scene} dispose={null} />
    </group>
  );
}

/** Se o modelo não abrir (endereço expirado, ficheiro estragado), fica o interior inventado e o ecrã diz porquê. */
class FalhaModelo extends Component<{ aoFalhar: (e: unknown) => void; children: ReactNode }, { falhou: boolean }> {
  state = { falhou: false };
  static getDerivedStateFromError() { return { falhou: true }; }
  componentDidCatch(e: unknown) { console.warn("[3D] o modelo do levantamento não abriu:", e); this.props.aoFalhar(e); }
  render() { return this.state.falhou ? null : this.props.children; }
}

/** A câmara: enquadra o edifício todo, um piso visto de cima em perspetiva, ou o ativo escolhido. */
function Camara({ planta, pisoVisivel, selecionadoId, enquadrar, separar }: Pick<Cena3DProps, "planta" | "pisoVisivel" | "selecionadoId" | "enquadrar"> & { separar: boolean }) {
  const camera = useThree((s) => s.camera) as THREE.PerspectiveCamera;
  const controls = useThree((s) => s.controls) as unknown as { target: THREE.Vector3; update: () => void; maxDistance: number } | null;
  const invalidate = useThree((s) => s.invalidate);
  // o tamanho do ecrã só conta no momento de enquadrar (rodar o telemóvel não desfaz a vista que a pessoa escolheu)
  const tamanho = useThree((s) => s.size);
  const tamanhoRef = useRef(tamanho);
  tamanhoRef.current = tamanho;
  const plantaRef = useRef(planta);
  plantaRef.current = planta;
  const selRef = useRef(selecionadoId);
  selRef.current = selecionadoId;
  useLayoutEffect(() => {
    if (!controls) return;
    const p = plantaRef.current;
    const R = Math.max(p.largura, p.profundidade, 8);
    const aspeto = tamanhoRef.current.height > 0 ? tamanhoRef.current.width / tamanhoRef.current.height : 1;
    let longe = 0;
    const todos = pisoVisivel == null;
    const piso = p.pisos.find((q) => q.chave === pisoVisivel);
    let alvo: THREE.Vector3, pos: THREE.Vector3;
    const c = enquadrar.alvo === "ativo" && selRef.current ? p.porAtivo[selRef.current] : undefined;
    const pisoDoAtivo = c ? p.pisos.find((q) => q.chave === c.piso) : undefined;
    if (c && pisoDoAtivo && (todos || pisoDoAtivo.chave === pisoVisivel)) {
      const y = alturaDoPiso(pisoDoAtivo.indice, separar) + c.y;
      alvo = new THREE.Vector3(mundoX(p, c.x), y + 0.6, mundoZ(p, c.z));
      const d = Math.max(7, Math.min(R * 0.6, 18) + Math.max(c.larg, c.prof));
      pos = alvo.clone().add(new THREE.Vector3(0.45, 0.85, 0.75).normalize().multiplyScalar(d));
    } else if (!todos && piso) {
      const y = alturaDoPiso(piso.indice, false);
      alvo = new THREE.Vector3(0, y, 0);
      longe = distanciaParaPiso(p.largura, p.profundidade, camera.fov, aspeto) * 1.1;
      pos = alvo.clone().add(new THREE.Vector3(0, OLHAR_PISO.cima, OLHAR_PISO.frente).normalize().multiplyScalar(longe));
    } else {
      // o edifício todo (regrasPlanta.ts: enquadrarTodos, a menor de duas distâncias que garantem que tudo cabe)
      const e = enquadrarTodos(p.largura, p.profundidade, p.pisos.length, separar, camera.fov, aspeto);
      alvo = new THREE.Vector3(0, e.alvoY, 0);
      longe = e.distancia;
      pos = alvo.clone().add(new THREE.Vector3(OLHAR_TODOS.x, OLHAR_TODOS.y, OLHAR_TODOS.z).normalize().multiplyScalar(longe));
    }
    camera.far = Math.max(400, R * 12, longe * 4);
    camera.updateProjectionMatrix();
    camera.position.copy(pos);
    controls.target.copy(alvo);
    controls.maxDistance = Math.max(60, R * 5, longe * 2);
    controls.update();
    invalidate();
  }, [enquadrar.n, enquadrar.alvo, pisoVisivel, separar, controls, camera, invalidate]);
  return null;
}

function Conteudo(props: Cena3DProps) {
  const { planta, info, pisoVisivel, selecionadoId, bonecos, modeloUrl, aColocar, aoTocarAtivo, aoTocarVazio, aoTocarChao, aoFalharModelo } = props;
  const r = useRecursos();
  const invalidate = useThree((s) => s.invalidate);
  const todos = pisoVisivel == null;
  // os pisos afastam-se na vista «Todos» só no interior inventado (o modelo do levantamento é um bloco só)
  const separar = todos && !modeloUrl;
  const ctx: Contexto = { r, planta, modelo: !!modeloUrl, aColocar, selecionadoId, aoTocarAtivo, aoTocarVazio, aoTocarChao };
  const pisos = planta.pisos.filter((p) => todos || p.chave === pisoVisivel);
  // com frameloop="demand", desenha-se de novo quando os dados mudam
  useEffect(() => { invalidate(); }, [planta, pisoVisivel, selecionadoId, bonecos, modeloUrl, aColocar, invalidate]);
  const sel = selecionadoId ? planta.porAtivo[selecionadoId] : undefined;
  const selPiso = sel ? planta.pisos.find((p) => p.chave === sel.piso) : undefined;
  const mostrarNomes = !todos && pisos[0] && pisos[0].ids.length <= 120;

  return (
    <>
      <color attach="background" args={[OSSO]} />
      <hemisphereLight args={["#FFFFFF", OSSO, 1.4]} />
      <ambientLight intensity={0.6} />
      <directionalLight position={[30, 60, 25]} intensity={1.6} />

      {modeloUrl ? (
        <FalhaModelo aoFalhar={aoFalharModelo}>
          <Suspense fallback={null}>
            <Modelo url={modeloUrl} />
          </Suspense>
        </FalhaModelo>
      ) : null}

      {pisos.map((p) => {
        const y = alturaDoPiso(p.indice, separar);
        const vidro = opacidadesDoPiso(p.indice, todos, !!modeloUrl).laje < 1;
        return (
          <group key={p.chave}>
            {/* a laje: com modelo, só serve para o toque do «Mover ativos»; nos pisos de cima da vista «Todos», de vidro */}
            <group position={[0, y - 0.2, 0]} scale={[planta.largura, 0.2, planta.profundidade]}>
              <mesh
                geometry={r.geo.caixa}
                material={modeloUrl ? r.mat.lajeInvisivel : vidro ? r.mat.lajeVidro : r.mat.laje}
                userData={alvo(null, "laje", !vidro && !modeloUrl)}
                onClick={(e) => tocar(ctx, e)}
              />
              {modeloUrl ? null : <lineSegments geometry={r.geo.arestas} material={r.mat.linha} />}
            </group>
            {todos && !modeloUrl ? (
              <Etiqueta x={-planta.largura / 2 - 0.4} y={y + 0.3} z={planta.profundidade / 2}>
                <span className="font-semibold">{p.nome}</span>
              </Etiqueta>
            ) : null}
            {p.ids.map((id) => {
              const c = planta.porAtivo[id];
              if (!c) return null;
              const i = info[id];
              return (
                <group key={id}>
                  {c.tipo === "espaco" ? <Espaco ctx={ctx} c={c} y={y} vidro={vidro} /> : <Equipamento ctx={ctx} c={c} y={y} />}
                  {c.alerta && i ? <Alerta r={r} c={c} planta={planta} y={y} estado={i.estado} /> : null}
                  {mostrarNomes && c.tipo === "espaco" && i && id !== selecionadoId ? (
                    <Etiqueta x={mundoX(planta, c.x)} y={y + 1.25} z={mundoZ(planta, c.z)}>{i.nome}</Etiqueta>
                  ) : null}
                </group>
              );
            })}
          </group>
        );
      })}

      {bonecos.filter((b) => todos || b.piso === pisoVisivel).map((b) => {
        const p = planta.pisos.find((q) => q.chave === b.piso);
        if (!p) return null;
        const y = alturaDoPiso(p.indice, separar), x = mundoX(planta, b.x), z = mundoZ(planta, b.z);
        return (
          <group key={b.tarefaId}>
            <Figura r={r} x={x} y={y} z={z} tecnico />
            <Etiqueta x={x} y={y + 2.2} z={z} meiaLargura={meiaLarguraEtiqueta(b.etiqueta)}>{b.etiqueta}</Etiqueta>
          </group>
        );
      })}

      {sel && selPiso && (todos || selPiso.chave === pisoVisivel) && info[sel.id] ? (
        <Etiqueta destaque meiaLargura={meiaLarguraEtiqueta([info[sel.id]!.codigo, NOME_ESTADO[info[sel.id]!.estado]].filter(Boolean).join(" · ").length > info[sel.id]!.nome.length ? [info[sel.id]!.codigo, NOME_ESTADO[info[sel.id]!.estado]].filter(Boolean).join(" · ") : info[sel.id]!.nome, 208) + 6} x={mundoX(planta, sel.x)} y={alturaDoPiso(selPiso.indice, separar) + sel.y + (sel.tipo === "espaco" ? 1.9 : sel.alt + 1.3)} z={mundoZ(planta, sel.z)}>
          <span className="block font-semibold">{info[sel.id]!.nome}</span>
          <span className="block text-muted-foreground">
            {[info[sel.id]!.codigo, NOME_ESTADO[info[sel.id]!.estado]].filter(Boolean).join(" · ")}
          </span>
        </Etiqueta>
      ) : null}

      <OrbitControls makeDefault enableDamping={false} maxPolarAngle={Math.PI / 2 - 0.05} minDistance={2} screenSpacePanning />
      <Camara planta={planta} pisoVisivel={pisoVisivel} selecionadoId={selecionadoId} enquadrar={props.enquadrar} separar={separar} />
    </>
  );
}

export default function Cena3D(props: Cena3DProps) {
  const perder = useRef(props.aoPerderContexto);
  perder.current = props.aoPerderContexto;
  return (
    <Canvas
      dpr={[1, 2]}
      frameloop="demand"
      gl={{ antialias: true, powerPreference: "default" }}
      camera={{ fov: 40, near: 0.1, far: 800, position: [30, 30, 30] }}
      role="img"
      aria-label={props.rotulo}
      style={{ touchAction: "none", cursor: props.aColocar ? "crosshair" : "grab" }}
      onPointerMissed={(e) => { if (e.type === "click") props.aoTocarVazio(); }}
      onCreated={({ gl }) => {
        // sem isto, um contexto perdido deixa o canvas em branco e calado; tentar de novo monta um canvas (e um contexto) novo
        gl.domElement.addEventListener("webglcontextlost", (ev) => {
          ev.preventDefault();
          console.warn("[3D do edifício] o contexto WebGL perdeu-se");
          perder.current();
        }, { once: true });
      }}
    >
      <Conteudo {...props} />
    </Canvas>
  );
}
