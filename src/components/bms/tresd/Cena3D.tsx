// BMLar Beta: a cena 3D do edifício (react-three-fiber). Carrega-se à parte (carregarCena.ts): é o único ficheiro do 3D que importa
// three, fiber e drei. Estilo do site BMG: fundo osso, lajes brancas, linhas escuras finas, azul #4462FF na seleção; sem sombras, sem
// pós-processamento, sem rua nem ciclo do sol. Desenha-se só quando algo muda (frameloop="demand").
//  - com modelo (.glb do levantamento): o modelo, e por cima os ativos e os bonecos; sem modelo: o interior inventado (regrasPlanta.ts);
//  - tocar num ativo escolhe-o; no modo «Mover ativos», com um ativo escolhido, tocar no chão do piso põe-no lá (posição provisória);
//  - os alvos de toque são volumes invisíveis maiores do que os objetos pequenos (um extintor tem 30 cm; o alvo tem 1,2 m);
//  - na vista «Todos», os pisos que têm outro por baixo ficam de vidro (laje, chão e paredes translúcidos, sem escrever
//    profundidade) para se ver o que está em cada piso; um toque atravessa o vidro (regrasPlanta.ts: escolherToque).
//  - um piso construído à mão (modo «Construir») desenha-se pela construção (pecas3d.tsx: PisoConstruido): salas, paredes, portas,
//    janelas e objetos; os ativos continuam por cima, e a sala de um ativo «espaço» escolhe-se com um toque.
import { Component, Suspense, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";
import { Canvas, useThree, type ThreeEvent } from "@react-three/fiber";
import { OrbitControls, useGLTF } from "@react-three/drei";
import * as THREE from "three";
import { NOME_ESTADO, type EstadoAtivo } from "@/lib/bms/tipos";
import { Caixa, Etiqueta, Figura, FormaEquipamento, OSSO, PisoConstruido, useRecursos, type Recursos } from "./pecas3d";
import {
  OLHAR_PISO, OLHAR_TODOS, alturaDoPiso, distanciaParaPiso, enquadrarTodos, escolherToque, meiaLarguraEtiqueta, opacidadesDoPiso,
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

const ARRASTO_PX = 8; // um toque que se mexeu mais do que isto foi rodar a câmara, não escolher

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
  if (c.construida) {
    // a sala desenha-se pela construção; aqui fica só o alvo do toque (o chão da sala escolhe o ativo «espaço»)
    return (
      <mesh geometry={r.geo.caixa} material={r.mat.invisivel} position={[cx, y, cz]} scale={[c.larg, 0.05, c.prof]} userData={alvo(c.id, "espaco", !vidro && !ctx.modelo)} onClick={(e) => tocar(ctx, e)} />
    );
  }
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
  // o alvo de toque: pelo menos 1,2 m de lado e 1,6 m de altura (dedo num telemóvel, de longe)
  const toque = { l: Math.max(1.2, c.larg + 0.4), a: Math.max(1.6, c.alt + 0.3), p: Math.max(1.2, c.prof + 0.4) };
  return (
    <group>
      <FormaEquipamento r={r} c={c} x={x} b={b} z={z} sel={sel} />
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
        // um piso construído à mão não tem laje inteira: cada sala traz a sua (a laje invisível fica para o toque do «Mover ativos»)
        const construido = modeloUrl ? null : p.construido;
        const salaSel = construido && selecionadoId ? construido.salas.find((s) => s.ativoId === selecionadoId)?.id ?? null : null;
        return (
          <group key={p.chave}>
            {construido ? (
              <group position={[-planta.largura / 2 - planta.origemX, 0, -planta.profundidade / 2 - planta.origemZ]}>
                <PisoConstruido r={r} piso={construido} y={y} vidro={vidro} salaSel={salaSel} />
                {mostrarNomes ? construido.salas.filter((s) => !s.ativoId || !planta.porAtivo[s.ativoId]).map((s) => (
                  <Etiqueta key={s.id} x={s.x + s.larg / 2} y={y + 1.6} z={s.z + s.prof / 2}>{s.nome}</Etiqueta>
                )) : null}
              </group>
            ) : null}
            {/* a laje: com modelo, só serve para o toque do «Mover ativos»; nos pisos de cima da vista «Todos», de vidro */}
            <group position={[0, y - 0.2, 0]} scale={[planta.largura, 0.2, planta.profundidade]}>
              <mesh
                geometry={r.geo.caixa}
                material={modeloUrl || construido ? r.mat.lajeInvisivel : vidro ? r.mat.lajeVidro : r.mat.laje}
                userData={alvo(null, "laje", !vidro && !modeloUrl && !construido)}
                onClick={(e) => tocar(ctx, e)}
              />
              {modeloUrl || construido ? null : <lineSegments geometry={r.geo.arestas} material={r.mat.linha} />}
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
                    <Etiqueta x={mundoX(planta, c.x)} y={y + (c.construida ? 1.6 : 1.25)} z={mundoZ(planta, c.z)}>{i.nome}</Etiqueta>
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
