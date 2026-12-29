// As formas do planeta da Olyvia, todas feitas aqui (nenhum modelo descarregado): novelos de lã e peças redondas com cor nos vértices.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries, mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/** Acaso com semente: a mesma ovelha e o mesmo planeta em todas as visitas. */
export function sorteio(semente: number) { let s = semente >>> 0; return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** Uma bola lisa, com os vértices partilhados (sem costura). */
export function bola(detalhe: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, detalhe); g.deleteAttribute("uv"); g.deleteAttribute("normal");
  const j = mergeVertices(g, 1e-4); g.dispose(); j.computeVertexNormals(); return j;
}

/** Um novelo de lã: uma bola com caracóis (as «nuvens» do boneco). `aCova` diz quão fundo está cada ponto, entre caracóis. */
export function novelo(r: [number, number, number], caracois: number, alto: number, semente: number, detalhe: number): THREE.BufferGeometry {
  const g = bola(detalhe), pos = g.getAttribute("position") as THREE.BufferAttribute, al = sorteio(semente), centros: THREE.Vector3[] = [], larg = 2.25 / Math.sqrt(caracois);
  for (let i = 0; i < caracois; i++) { const y = 1 - (2 * (i + 0.5)) / caracois, a = i * 2.39996 + al() * 0.5, s = Math.sqrt(1 - y * y); centros.push(new THREE.Vector3(Math.cos(a) * s, y, Math.sin(a) * s).normalize()); }
  const v = new THREE.Vector3(), cova = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize(); let m = 0;
    for (const c of centros) { const d = v.distanceTo(c) / larg; if (d < 1) m = Math.max(m, Math.sqrt(1 - d * d)); }
    cova[i] = 1 - m; const k = 1 - alto + alto * m * 1.25;
    pos.setXYZ(i, v.x * r[0] * k, v.y * r[1] * k, v.z * r[2] * k);
  }
  g.setAttribute("aCova", new THREE.BufferAttribute(cova, 1)); g.computeVertexNormals(); return g;
}

/** A mesma forma desenhada `n` vezes (uma por camada de pelo). */
export function emCamadas(g: THREE.BufferGeometry, n: number): THREE.InstancedBufferGeometry {
  const i = new THREE.InstancedBufferGeometry(); i.index = g.index;
  for (const k of Object.keys(g.attributes)) i.setAttribute(k, g.attributes[k]);
  i.instanceCount = n; return i;
}

type P3 = [number, number, number];
export interface Lugar3 { p?: P3; r?: P3; e?: P3 | number }
const cor = new THREE.Color(), eul = new THREE.Euler(), qua = new THREE.Quaternion(), mat = new THREE.Matrix4(), esc = new THREE.Vector3();
/** Junta peças redondas numa só geometria, com a cor nos vértices (uma peça de barro = um só desenho). */
export class Molde {
  private partes: THREE.BufferGeometry[] = [];
  juntar(g: THREE.BufferGeometry, c: THREE.ColorRepresentation, l: Lugar3 = {}): this {
    const n = g.index ? g.toNonIndexed() : g.clone(); g.dispose();
    for (const k of Object.keys(n.attributes)) if (k !== "position" && k !== "normal") n.deleteAttribute(k);
    const e = l.e ?? 1; mat.compose(esc.set(...(l.p ?? [0, 0, 0])).clone(), qua.setFromEuler(eul.set(...(l.r ?? [0, 0, 0]))), typeof e === "number" ? new THREE.Vector3(e, e, e) : new THREE.Vector3(...e));
    n.applyMatrix4(mat); cor.set(c); const q = n.getAttribute("position").count, a = new Float32Array(q * 3); for (let i = 0; i < q; i++) cor.toArray(a, i * 3);
    n.setAttribute("color", new THREE.BufferAttribute(a, 3)); this.partes.push(n); return this;
  }
  caixa(x: number, y: number, z: number, raio: number, c: THREE.ColorRepresentation, l?: Lugar3) { return this.juntar(new RoundedBoxGeometry(x, y, z, 4, Math.min(raio, x / 2.01, y / 2.01, z / 2.01)), c, l); }
  esfera(r: number, c: THREE.ColorRepresentation, l?: Lugar3) { return this.juntar(new THREE.SphereGeometry(r, 24, 18), c, l); }
  capsula(r: number, alt: number, c: THREE.ColorRepresentation, l?: Lugar3) { return this.juntar(new THREE.CapsuleGeometry(r, alt, 8, 18), c, l); }
  cilindro(r1: number, r2: number, alt: number, c: THREE.ColorRepresentation, l?: Lugar3) { return this.juntar(new THREE.CylinderGeometry(r1, r2, alt, 28), c, l); }
  argola(r: number, t: number, c: THREE.ColorRepresentation, l?: Lugar3, arco = Math.PI * 2) { return this.juntar(new THREE.TorusGeometry(r, t, 12, 36, arco), c, l); }
  torno(pts: [number, number][], c: THREE.ColorRepresentation, l?: Lugar3) { if (pts[0][1] > pts[pts.length - 1][1]) pts = [...pts].reverse(); return this.juntar(new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), 36), c, l); }
  /** Uma porta ou janela em arco: retângulo com meio círculo em cima. */
  arco(larg: number, alt: number, fundo: number, c: THREE.ColorRepresentation, l?: Lugar3) {
    const s = new THREE.Shape(), m = larg / 2, reto = alt - m; s.moveTo(-m, 0); s.lineTo(-m, reto); s.absarc(0, reto, m, Math.PI, 0, true); s.lineTo(m, 0); s.closePath();
    return this.juntar(new THREE.ExtrudeGeometry(s, { depth: fundo, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.012, bevelSegments: 3, curveSegments: 20 }), c, l);
  }
  fechar(): THREE.BufferGeometry { const g = mergeGeometries(this.partes, false); this.partes.forEach((x) => x.dispose()); this.partes = []; if (!g) throw new Error("entrada 3D: peça sem formas"); return g; }
}

/** Uma textura de brilho redondo (halos da lua, da lanterna e do sol). */
export function texturaHalo(): THREE.CanvasTexture {
  const c = document.createElement("canvas"); c.width = c.height = 128; const x = c.getContext("2d")!, g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (let i = 0; i <= 12; i++) { const k = i / 12; g.addColorStop(k, `rgba(255,255,255,${(0.72 * (1 - k) ** 3.2 + 0.28 * (1 - k) ** 14).toFixed(4)})`); }
  x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c);
}
