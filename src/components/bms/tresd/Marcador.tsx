// BMLar Beta: os marcadores que flutuam por cima das coisas no 3D (um problema, um técnico a trabalhar, um pedido à espera da
// BMG, uma conquista). São etiquetas desenhadas aqui (canvas 2D), sempre viradas para quem vê: leem-se de cima e a 3/4.
//  - desenhos nossos, simples (um balão com bico e um sinal lá dentro; uma estrela);
//  - mantêm um tamanho legível ao afastar a câmara (crescem com a distância, entre um mínimo e um máximo);
//  - o problema flutua devagar e a estrela pulsa; com «prefers-reduced-motion» ficam quietos. A cena desenha-se a pedido
//    (frameloop="demand"): quem anima pede os desenhos a um relógio partilhado, a 25 por segundo, e só enquanto há marcadores;
//  - para não gastar bateria com a cena parada, o movimento dura uns segundos depois de o marcador aparecer ou de a pessoa
//    mexer (rato, dedo, teclado) e depois assenta devagar; volta a mexer ao próximo gesto;
//  - as texturas e os materiais são de todos os marcadores e libertam-se quando o último sai.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { semMovimento } from "./desenhos";

export type TipoMarcador = "problema" | "tarefa" | "espera" | "estrela";

const COR: Record<TipoMarcador, string> = { problema: "#E5484D", tarefa: "#4462FF", espera: "#F5A524", estrela: "#FFC533" };
/** A cor do sinal dentro do balão âmbar («à espera»). */
const SINAL_ESCURO = "#1B1D22";
const T = 160;

type Pincel = CanvasRenderingContext2D;

/** O balão: um círculo com um bico para baixo (a ponta do bico fica no sítio marcado). */
function balao(c: Pincel, cor: string) {
  const cx = T / 2, cy = 66, R = 54;
  const caminho = () => {
    c.beginPath();
    c.arc(cx, cy, R, Math.PI * 0.68, Math.PI * 0.32, false);
    c.lineTo(cx, T - 10);
    c.closePath();
  };
  c.lineJoin = "round";
  caminho();
  c.fillStyle = "rgba(20,24,40,0.22)"; // a sombra por baixo
  c.save(); c.translate(0, 5); c.fill(); c.restore();
  caminho();
  c.fillStyle = cor;
  c.fill();
  c.lineWidth = 7;
  c.strokeStyle = "#FFFFFF";
  c.stroke();
  // um brilho em cima, para ter volume
  const g = c.createLinearGradient(0, cy - R, 0, cy + R);
  g.addColorStop(0, "rgba(255,255,255,0.32)");
  g.addColorStop(0.55, "rgba(255,255,255,0)");
  caminho();
  c.fillStyle = g;
  c.fill();
  c.fillStyle = "#FFFFFF";
  c.strokeStyle = "#FFFFFF";
  c.lineCap = "round";
  return { cx, cy };
}

const DESENHO: Record<TipoMarcador, (c: Pincel) => void> = {
  problema: (c) => {
    const { cx, cy } = balao(c, COR.problema);
    c.lineWidth = 13;
    c.beginPath(); c.moveTo(cx, cy - 28); c.lineTo(cx, cy + 6); c.stroke();
    c.beginPath(); c.arc(cx, cy + 27, 7.5, 0, Math.PI * 2); c.fill();
  },
  tarefa: (c) => {
    // uma chave de bocas: o cabo na diagonal e a boca em cima
    const { cx, cy } = balao(c, COR.tarefa);
    c.lineWidth = 13;
    c.beginPath(); c.moveTo(cx - 22, cy + 24); c.lineTo(cx + 8, cy - 6); c.stroke();
    c.beginPath(); c.arc(cx + 16, cy - 15, 19, 0, Math.PI * 2); c.fill();
    c.fillStyle = COR.tarefa;
    c.beginPath(); c.moveTo(cx + 13, cy - 19); c.lineTo(cx + 34, cy - 40); c.lineTo(cx + 44, cy - 22); c.lineTo(cx + 22, cy - 9); c.closePath(); c.fill();
  },
  espera: (c) => {
    // uma ampulheta (a escuro: o branco não se lê em cima do âmbar)
    const { cx, cy } = balao(c, COR.espera);
    c.fillStyle = SINAL_ESCURO;
    c.strokeStyle = SINAL_ESCURO;
    c.lineWidth = 8;
    c.beginPath(); c.moveTo(cx - 22, cy - 28); c.lineTo(cx + 22, cy - 28); c.stroke();
    c.beginPath(); c.moveTo(cx - 22, cy + 28); c.lineTo(cx + 22, cy + 28); c.stroke();
    c.beginPath(); c.moveTo(cx - 17, cy - 24); c.lineTo(cx + 17, cy - 24); c.lineTo(cx, cy); c.closePath(); c.fill();
    c.beginPath(); c.moveTo(cx - 17, cy + 24); c.lineTo(cx + 17, cy + 24); c.lineTo(cx, cy); c.closePath(); c.fill();
  },
  estrela: (c) => {
    const cx = T / 2, cy = T / 2 + 2, R = 62, r = 28;
    const caminho = () => {
      c.beginPath();
      for (let i = 0; i < 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5, raio = i % 2 ? r : R;
        c[i ? "lineTo" : "moveTo"](cx + Math.cos(a) * raio, cy + Math.sin(a) * raio);
      }
      c.closePath();
    };
    c.lineJoin = "round";
    caminho();
    c.fillStyle = "rgba(20,24,40,0.2)";
    c.save(); c.translate(0, 5); c.fill(); c.restore();
    caminho();
    c.lineWidth = 16;
    c.strokeStyle = "#FFFFFF";
    c.stroke();
    const g = c.createLinearGradient(0, cy - R, 0, cy + R);
    g.addColorStop(0, "#FFE27A");
    g.addColorStop(1, COR.estrela);
    c.fillStyle = g;
    c.lineWidth = 8;
    c.strokeStyle = COR.estrela;
    c.stroke();
    c.fill();
  },
};

interface Partilha { n: number; mats: Record<TipoMarcador, THREE.SpriteMaterial>; texs: THREE.Texture[] }
let partilha: Partilha | null = null;

function fazerMaterial(tipo: TipoMarcador, texs: THREE.Texture[]): THREE.SpriteMaterial {
  const base = { transparent: true, depthTest: false, depthWrite: false, toneMapped: false } as const;
  const el = typeof document !== "undefined" ? document.createElement("canvas") : null;
  const c = el ? (el.width = el.height = T, el.getContext("2d")) : null;
  if (!el || !c) return new THREE.SpriteMaterial({ ...base, color: COR[tipo] }); // sem canvas 2D: um quadrado da cor
  DESENHO[tipo](c);
  const tex = new THREE.CanvasTexture(el);
  tex.colorSpace = THREE.SRGBColorSpace;
  texs.push(tex);
  return new THREE.SpriteMaterial({ ...base, map: tex });
}

function usar(): Partilha {
  if (!partilha) {
    const texs: THREE.Texture[] = [];
    partilha = { n: 0, texs, mats: { problema: fazerMaterial("problema", texs), tarefa: fazerMaterial("tarefa", texs), espera: fazerMaterial("espera", texs), estrela: fazerMaterial("estrela", texs) } };
  }
  partilha.n += 1;
  return partilha;
}
function largar(p: Partilha) {
  p.n -= 1;
  if (p.n > 0) return;
  Object.values(p.mats).forEach((m) => m.dispose());
  p.texs.forEach((t) => t.dispose());
  if (partilha === p) partilha = null;
}

// o relógio dos marcadores que mexem: pede um desenho novo a cada cena que os tem, 25 vezes por segundo
const pedidos = new Map<() => void, number>();
let relogio: number | null = null;
// O movimento está «acordado» até `acordadoAte`: cada gesto dá mais JANELA_MS. `forcaDoMovimento` vai de 0 a 1 (entra em meio
// segundo, sai no último segundo), para o marcador não parar de repente a meio do salto.
const JANELA_MS = 6000;
const GESTOS = ["pointerdown", "pointermove", "wheel", "keydown"] as const;
let acordadoAte = 0, acordadoDesde = 0;
function acordar() {
  const t = performance.now();
  if (t > acordadoAte) acordadoDesde = t;
  acordadoAte = t + JANELA_MS;
}
function forcaDoMovimento(): number {
  const t = performance.now();
  return Math.max(0, Math.min(1, (acordadoAte - t) / 1000, (t - acordadoDesde) / 500));
}
function ligarRelogio(pedir: () => void): () => void {
  pedidos.set(pedir, (pedidos.get(pedir) ?? 0) + 1);
  acordar();
  if (relogio == null) {
    // um desenho a mais depois de adormecer, para assentar na posição de descanso
    relogio = window.setInterval(() => { if (!document.hidden && performance.now() < acordadoAte + 120) pedidos.forEach((_, f) => f()); }, 40);
    GESTOS.forEach((g) => window.addEventListener(g, acordar, { passive: true }));
  }
  return () => {
    const n = (pedidos.get(pedir) ?? 1) - 1;
    if (n > 0) pedidos.set(pedir, n); else pedidos.delete(pedir);
    if (pedidos.size === 0 && relogio != null) {
      window.clearInterval(relogio);
      relogio = null;
      GESTOS.forEach((g) => window.removeEventListener(g, acordar));
    }
  };
}

const PONTO = new THREE.Vector3();

export interface MarcadorProps {
  x: number;
  y: number;
  z: number;
  tipo: TipoMarcador;
  /** Sem isto, o problema flutua e a estrela pulsa (se a pessoa não pediu menos movimento). */
  parado?: boolean;
  /** Um marcador maior ou mais pequeno do que o costume (1 por omissão). */
  escala?: number;
}

/** Um marcador por cima de um ponto do 3D: a ponta do balão (ou o centro da estrela) fica em (x, y, z). */
export function Marcador({ x, y, z, tipo, parado = false, escala = 1 }: MarcadorProps) {
  const [rec, setRec] = useState<Partilha | null>(null);
  const ref = useRef<THREE.Sprite>(null);
  const invalidate = useThree((s) => s.invalidate);
  const mexe = !parado && (tipo === "problema" || tipo === "estrela") && !semMovimento();
  useLayoutEffect(() => {
    const p = usar();
    setRec(p);
    return () => largar(p);
  }, []);
  useEffect(() => { invalidate(); }, [x, y, z, tipo, rec, escala, invalidate]);
  useEffect(() => (mexe ? ligarRelogio(invalidate) : undefined), [mexe, invalidate]);
  useFrame(({ camera }) => {
    const s = ref.current;
    if (!s) return;
    // o tamanho acompanha a distância: de perto não tapa a cena, de longe ainda se lê
    const dist = camera.position.distanceTo(PONTO.set(x, y, z));
    let lado = Math.min(2.6, Math.max(0.55, dist * 0.05)) * escala, sobe = 0;
    if (mexe) {
      const t = performance.now() / 1000, f = forcaDoMovimento();
      if (tipo === "problema") sobe = (Math.sin(t * 2.4) * 0.5 + 0.5) * 0.16 * lado * f;
      else lado *= 1 + Math.sin(t * 3.2) * 0.06 * f;
    }
    s.center.set(0.5, tipo === "estrela" ? 0.5 : 0.06); // a ponta do balão (ou o meio da estrela) fica no ponto marcado
    s.scale.set(lado, lado, 1);
    s.position.set(x, y + sobe, z);
  });
  if (!rec) return null;
  return <sprite ref={ref} material={rec.mats[tipo]} position={[x, y, z]} renderOrder={30} />;
}
