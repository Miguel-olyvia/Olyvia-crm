// BMLar Beta: as geometrias do 3D que se fazem à medida. Importa three: só entra nos ficheiros do 3D.
//  - geometriaDoModelo: as peças de um modelo do catálogo FUNDIDAS numa geometria só por acabamento (mate, metal, vidro, luz), com a
//    cor de cada peça nos vértices. Um objeto desenha-se com uma a três malhas, em vez de uma por peça;
//  - Malha: junta caixas (direitas ou inclinadas) com cor numa geometria só. Serve às paredes, às lajes, às escadas e ao elevador;
//  - geometriaDoChao: os retângulos do chão de várias salas, com as coordenadas da textura em metros;
//  - geometriaDaMoldura: a moldura de cantos redondos que marca no chão o que está escolhido.
// Quem pede uma geometria é dono dela: liberta-a (`dispose`) quando deixa de a usar.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { MatPeca } from "./catalogo";
import type { PecaDesenho } from "./desenhos";
import type { Ret } from "./regrasConstrucao";

export const ACABAMENTOS: readonly MatPeca[] = ["mate", "metal", "vidro", "luz"];
/** As geometrias de um modelo, uma por acabamento que ele tenha. */
export type GeometriasModelo = Partial<Record<MatPeca, THREE.BufferGeometry>>;

const COR = new THREE.Color();
const V = new THREE.Vector3();

interface Vert { x: number; y: number; z: number; nx: number; ny: number; nz: number }

/**
 * Uma caixa de arestas chanfradas com as normais suaves: à luz parece ter os cantos boleados, e custa 44 triângulos (a caixa
 * redonda do three custa mais de cem). Centrada na origem.
 */
function caixaChanfrada(l: number, a: number, p: number, b: number): THREE.BufferGeometry {
  const hx = l / 2, hy = a / 2, hz = p / 2;
  const pos: number[] = [], nor: number[] = [];
  const tri = (v0: Vert, v1: Vert, v2: Vert) => {
    // a ordem certa (para fora) vê-se pelas normais dos vértices
    const ax = v1.x - v0.x, ay = v1.y - v0.y, az = v1.z - v0.z, bx = v2.x - v0.x, by = v2.y - v0.y, bz = v2.z - v0.z;
    const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const fora = nx * (v0.nx + v1.nx + v2.nx) + ny * (v0.ny + v1.ny + v2.ny) + nz * (v0.nz + v1.nz + v2.nz) >= 0;
    for (const v of fora ? [v0, v1, v2] : [v0, v2, v1]) { pos.push(v.x, v.y, v.z); nor.push(v.nx, v.ny, v.nz); }
  };
  const quad = (v0: Vert, v1: Vert, v2: Vert, v3: Vert) => { tri(v0, v1, v2); tri(v0, v2, v3); };
  // em cada canto, três vértices: um em cada face que lá se encontra
  const vx = (sx: number, sy: number, sz: number): Vert => ({ x: sx * hx, y: sy * (hy - b), z: sz * (hz - b), nx: sx, ny: 0, nz: 0 });
  const vy = (sx: number, sy: number, sz: number): Vert => ({ x: sx * (hx - b), y: sy * hy, z: sz * (hz - b), nx: 0, ny: sy, nz: 0 });
  const vz = (sx: number, sy: number, sz: number): Vert => ({ x: sx * (hx - b), y: sy * (hy - b), z: sz * hz, nx: 0, ny: 0, nz: sz });
  for (const s of [-1, 1]) {
    quad(vx(s, -1, -1), vx(s, 1, -1), vx(s, 1, 1), vx(s, -1, 1));
    quad(vy(-1, s, -1), vy(1, s, -1), vy(1, s, 1), vy(-1, s, 1));
    quad(vz(-1, -1, s), vz(1, -1, s), vz(1, 1, s), vz(-1, 1, s));
    for (const t of [-1, 1]) {
      quad(vx(s, t, -1), vx(s, t, 1), vy(s, t, 1), vy(s, t, -1)); // as arestas ao comprido de z
      quad(vx(s, -1, t), vx(s, 1, t), vz(s, 1, t), vz(s, -1, t)); // de y
      quad(vy(-1, s, t), vy(1, s, t), vz(1, s, t), vz(-1, s, t)); // de x
      for (const u of [-1, 1]) tri(vx(s, t, u), vy(s, t, u), vz(s, t, u)); // os oito cantos
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
  return g;
}

/** A geometria de uma peça, centrada na origem, sem índice e só com posição e normal (para se poder fundir com as outras). */
function geometriaDaPeca(pc: PecaDesenho): THREE.BufferGeometry {
  const l = Math.max(0.002, pc.l), a = Math.max(0.002, pc.a), p = Math.max(0.002, pc.p);
  const menor = Math.min(l, a, p);
  let g: THREE.BufferGeometry;
  // poucos lados (um tablet médio desenha 150 objetos com sombra): as normais suaves disfarçam, e as peças pequenas levam menos ainda
  const grande = Math.max(l, a, p) > 0.5;
  if (pc.f === "cil") g = new THREE.CylinderGeometry(0.5, 0.5, 1, grande ? 18 : 12).scale(l, a, p);
  else if (pc.f === "esf") g = new THREE.SphereGeometry(0.5, grande ? 16 : 12, grande ? 10 : 8).scale(l, a, p);
  else if (pc.f === "cone") g = new THREE.ConeGeometry(0.5, 1, grande ? 18 : 12).scale(l, a, p);
  else if (pc.f === "cap") g = new THREE.CapsuleGeometry(0.5, Math.max(0.001, a / Math.max(l, p) - 1), 4, 12).scale(l, Math.max(l, p), p);
  else if (pc.f === "arr") g = new RoundedBoxGeometry(l, a, p, menor * 0.35 > 0.05 ? 2 : 1, Math.min(0.18, menor * 0.35)); // o raio acompanha o lado mais pequeno
  else g = menor < 0.03 ? new THREE.BoxGeometry(l, a, p) : caixaChanfrada(l, a, p, Math.min(0.022, menor * 0.16));
  if (g.index) { const semIndice = g.toNonIndexed(); g.dispose(); g = semIndice; }
  g.deleteAttribute("uv");
  return g;
}

/**
 * As peças de um modelo fundidas, uma geometria por acabamento. A cor de cada peça vai nos vértices, um pouco mais escura junto ao
 * chão (dá peso ao objeto sem custar nada). A origem é o centro da pegada, no chão, como no catálogo.
 */
export function geometriaDoModelo(pecas: readonly PecaDesenho[], semPesoNoChao = false): GeometriasModelo {
  const porMat = new Map<MatPeca, THREE.BufferGeometry[]>();
  for (const pc of pecas) {
    if (![pc.x, pc.y, pc.z, pc.l, pc.a, pc.p].every((n) => Number.isFinite(n))) continue;
    const g = geometriaDaPeca(pc);
    if (pc.ry) g.rotateY((-pc.ry * Math.PI) / 180); // a mesma convenção da rotação dos objetos
    g.translate(pc.x, pc.y + pc.a / 2, pc.z);
    const mat: MatPeca = pc.mat ?? "mate";
    COR.set(pc.cor);
    const pos = g.getAttribute("position");
    const cores = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const sombra = semPesoNoChao || mat === "luz" || mat === "vidro" ? 1 : 0.84 + 0.16 * Math.min(1, Math.max(0, pos.getY(i)) / 0.45);
      cores[i * 3] = COR.r * sombra;
      cores[i * 3 + 1] = COR.g * sombra;
      cores[i * 3 + 2] = COR.b * sombra;
    }
    g.setAttribute("color", new THREE.BufferAttribute(cores, 3));
    const lista = porMat.get(mat);
    if (lista) lista.push(g); else porMat.set(mat, [g]);
  }
  const out: GeometriasModelo = {};
  porMat.forEach((lista, mat) => {
    const junta: THREE.BufferGeometry | null = lista.length === 1 ? lista[0]! : mergeGeometries(lista, false);
    if (lista.length > 1) lista.forEach((g) => g.dispose());
    if (junta) { junta.computeBoundingSphere(); out[mat] = junta; }
  });
  return out;
}

export function libertarModelo(g: GeometriasModelo): void {
  for (const m of ACABAMENTOS) g[m]?.dispose();
}

/**
 * Junta caixas com cor numa geometria só (posição, normal e cor nos vértices; sem índice). As caixas podem estar rodadas no chão
 * (paredes) ou inclinadas (corrimão de uma escada). A face de baixo não se desenha (nunca se vê).
 */
export class Malha {
  private pos: number[] = [];
  private nor: number[] = [];
  private cor: number[] = [];
  /** As coordenadas da textura (só com `metrosPorRepeticao`): presas ao mundo, por isso duas peças encostadas não fazem costura. */
  private uv: number[] | null;

  /** `metrosPorRepeticao` > 0: a malha leva coordenadas de textura (uma repetição a cada tantos metros). */
  constructor(private metrosPorRepeticao = 0) {
    this.uv = metrosPorRepeticao > 0 ? [] : null;
  }

  get vazia(): boolean { return this.pos.length === 0; }

  /** As coordenadas da textura de um vértice: no chão, x e z; numa face de pé, o comprimento ao longo dela e a altura. */
  private juntarUv(x: number, y: number, z: number, nx: number, ny: number, nz: number) {
    if (!this.uv) return;
    const k = this.metrosPorRepeticao;
    if (Math.abs(ny) > 0.7) { this.uv.push(x / k, -z / k); return; }
    const h = Math.hypot(nx, nz) || 1, tx = -nz / h, tz = nx / h;
    this.uv.push((x * tx + z * tz) / k, y / k);
  }

  private face(cx: number, cy: number, cz: number, n: readonly number[], t1: readonly number[], t2: readonly number[], c: THREE.Color) {
    const nn = Math.hypot(n[0]!, n[1]!, n[2]!) || 1;
    const px = cx + n[0]!, py = cy + n[1]!, pz = cz + n[2]!;
    // dois triângulos: (-,-) (+,-) (+,+) e (-,-) (+,+) (-,+), com t1 × t2 a apontar para fora
    for (const [s1, s2] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]] as const) {
      const x = px + s1 * t1[0]! + s2 * t2[0]!, y = py + s1 * t1[1]! + s2 * t2[1]!, z = pz + s1 * t1[2]! + s2 * t2[2]!;
      this.pos.push(x, y, z);
      this.nor.push(n[0]! / nn, n[1]! / nn, n[2]! / nn);
      this.cor.push(c.r, c.g, c.b);
      this.juntarUv(x, y, z, n[0]! / nn, n[1]! / nn, n[2]! / nn);
    }
  }

  /** Um triângulo (a frente é a do sentido a → b → c, contrário aos ponteiros visto de fora). */
  tri(a: readonly [number, number, number], b: readonly [number, number, number], c: readonly [number, number, number], cor: THREE.Color): this {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const nn = Math.hypot(nx, ny, nz);
    if (nn < 1e-9) return this;
    nx /= nn; ny /= nn; nz /= nn;
    for (const p of [a, b, c]) {
      this.pos.push(p[0], p[1], p[2]);
      this.nor.push(nx, ny, nz);
      this.cor.push(cor.r, cor.g, cor.b);
      this.juntarUv(p[0], p[1], p[2], nx, ny, nz);
    }
    return this;
  }

  /**
   * Uma caixa pelo centro e pelos três meios lados (vetores A, B e C, perpendiculares entre si). `lados` pinta as faces todas menos
   * a de +B (o topo), que leva `topo` (null = sem topo: fica outra coisa por cima).
   */
  caixaEixos(cx: number, cy: number, cz: number, A: readonly number[], B: readonly number[], C: readonly number[], lados: THREE.Color, topo: THREE.Color | null = lados, comBase = false): this {
    // A, B, C à direita (A × B = C); senão troca-se o sentido de C (a caixa é a mesma)
    const det = (A[1]! * B[2]! - A[2]! * B[1]!) * C[0]! + (A[2]! * B[0]! - A[0]! * B[2]!) * C[1]! + (A[0]! * B[1]! - A[1]! * B[0]!) * C[2]!;
    const Cd = det < 0 ? [-C[0]!, -C[1]!, -C[2]!] : C;
    const menos = (v: readonly number[]) => [-v[0]!, -v[1]!, -v[2]!];
    this.face(cx, cy, cz, A, B, Cd, lados);
    this.face(cx, cy, cz, menos(A), Cd, B, lados);
    if (topo) this.face(cx, cy, cz, B, Cd, A, topo);
    if (comBase) this.face(cx, cy, cz, menos(B), A, Cd, lados);
    this.face(cx, cy, cz, Cd, A, B, lados);
    this.face(cx, cy, cz, menos(Cd), B, A, lados);
    return this;
  }

  /**
   * Uma caixa de pé: o centro no chão em (x, z), a base em y0, `comp` ao longo do ângulo `ang` (radianos, de x para z), `esp` na
   * perpendicular e `alt` de altura.
   */
  caixa(x: number, y0: number, z: number, comp: number, alt: number, esp: number, ang: number, lados: THREE.Color, topo: THREE.Color | null = lados, comBase = false): this {
    if (comp <= 0 || alt <= 0 || esp <= 0) return this;
    const c = Math.cos(ang), s = Math.sin(ang);
    return this.caixaEixos(x, y0 + alt / 2, z, [(c * comp) / 2, 0, (s * comp) / 2], [0, alt / 2, 0], [(-s * esp) / 2, 0, (c * esp) / 2], lados, topo, comBase);
  }

  /** Uma barra entre dois pontos (corrimão, banzo de escada), com a secção `larg` (de lado) por `alt` (ao alto). */
  barra(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, larg: number, alt: number, cor: THREE.Color): this {
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0, comp = Math.hypot(dx, dy, dz);
    if (comp < 1e-4) return this;
    const ax = dx / comp, ay = dy / comp, az = dz / comp;
    // o lado: horizontal e perpendicular à barra; o alto: perpendicular aos dois
    const h = Math.hypot(ax, az);
    const lx = h > 1e-6 ? -az / h : 1, lz = h > 1e-6 ? ax / h : 0;
    V.set(-lz * ay, lz * ax - lx * az, lx * ay).normalize(); // lado × eixo: aponta para cima
    return this.caixaEixos((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, [(ax * comp) / 2, (ay * comp) / 2, (az * comp) / 2], [(V.x * alt) / 2, (V.y * alt) / 2, (V.z * alt) / 2], [(lx * larg) / 2, 0, (lz * larg) / 2], cor, cor, true);
  }

  /** Um retângulo deitado (marcas no chão), virado para cima. */
  chao(x0: number, z0: number, x1: number, z1: number, y: number, cor: THREE.Color): this {
    this.face((x0 + x1) / 2, y, (z0 + z1) / 2, [0, 0, 0], [0, 0, (z1 - z0) / 2], [(x1 - x0) / 2, 0, 0], cor);
    // a normal de um plano deitado é para cima (a face acima calculou-a a zero)
    for (let i = this.nor.length - 18; i < this.nor.length; i += 3) { this.nor[i] = 0; this.nor[i + 1] = 1; this.nor[i + 2] = 0; }
    if (this.uv) {
      this.uv.splice(this.uv.length - 12, 12);
      for (let i = this.pos.length - 18; i < this.pos.length; i += 3) this.juntarUv(this.pos[i]!, this.pos[i + 1]!, this.pos[i + 2]!, 0, 1, 0);
    }
    return this;
  }

  /** Um leque deitado no chão (o varrimento de uma porta): do ângulo a0 ao a1, com o centro em (x, z). */
  leque(x: number, z: number, y: number, raio: number, a0: number, a1: number, cor: THREE.Color, passos = 10): this {
    for (let i = 0; i < passos; i++) {
      const t0 = a0 + ((a1 - a0) * i) / passos, t1 = a0 + ((a1 - a0) * (i + 1)) / passos;
      const p0x = x + Math.cos(t0) * raio, p0z = z + Math.sin(t0) * raio, p1x = x + Math.cos(t1) * raio, p1z = z + Math.sin(t1) * raio;
      // virado para cima, seja qual for o sentido do varrimento
      const horario = (p0x - x) * (p1z - z) - (p0z - z) * (p1x - x) > 0;
      if (horario) this.pos.push(x, y, z, p1x, y, p1z, p0x, y, p0z); else this.pos.push(x, y, z, p0x, y, p0z, p1x, y, p1z);
      for (let k = 0; k < 3; k++) { this.nor.push(0, 1, 0); this.cor.push(cor.r, cor.g, cor.b); }
      if (this.uv) for (let k = this.pos.length - 9; k < this.pos.length; k += 3) this.juntarUv(this.pos[k]!, y, this.pos[k + 2]!, 0, 1, 0);
    }
    return this;
  }

  /** A geometria pronta (null se não se juntou nada). */
  geometria(): THREE.BufferGeometry | null {
    if (this.vazia) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.cor, 3));
    if (this.uv) g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeBoundingSphere();
    return g;
  }
}

/** O chão de várias salas num só desenho: um retângulo por cada, à altura y, com a textura a repetir de `ladrilho` em `ladrilho` metros. */
export function geometriaDoChao(rets: readonly Ret[], y: number, ladrilho: number): THREE.BufferGeometry | null {
  if (rets.length === 0) return null;
  const pos = new Float32Array(rets.length * 18), nor = new Float32Array(rets.length * 18), uv = new Float32Array(rets.length * 12);
  rets.forEach((r, i) => {
    const cantos = [[r.x0, r.z0], [r.x0, r.z1], [r.x1, r.z1], [r.x0, r.z0], [r.x1, r.z1], [r.x1, r.z0]] as const;
    cantos.forEach(([x, z], k) => {
      pos.set([x, y, z], i * 18 + k * 3);
      nor.set([0, 1, 0], i * 18 + k * 3);
      uv.set([x / ladrilho, -z / ladrilho], i * 12 + k * 2);
    });
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  g.computeBoundingSphere();
  return g;
}

/**
 * A moldura que marca no chão o que está escolhido: um retângulo de cantos redondos, `larg` por `prof`, com a espessura `fita`.
 * Deitada no plano do chão e centrada na origem.
 */
export function geometriaDaMoldura(larg: number, prof: number, fita = 0.09, raio = 0.22): THREE.BufferGeometry {
  const contorno = (l: number, p: number, r: number, alvo: THREE.Path) => {
    const hx = l / 2, hz = p / 2, rr = Math.max(0.001, Math.min(r, hx, hz));
    alvo.moveTo(-hx + rr, -hz);
    alvo.lineTo(hx - rr, -hz);
    alvo.absarc(hx - rr, -hz + rr, rr, -Math.PI / 2, 0, false);
    alvo.lineTo(hx, hz - rr);
    alvo.absarc(hx - rr, hz - rr, rr, 0, Math.PI / 2, false);
    alvo.lineTo(-hx + rr, hz);
    alvo.absarc(-hx + rr, hz - rr, rr, Math.PI / 2, Math.PI, false);
    alvo.lineTo(-hx, -hz + rr);
    alvo.absarc(-hx + rr, -hz + rr, rr, Math.PI, Math.PI * 1.5, false);
  };
  const forma = new THREE.Shape();
  contorno(Math.max(0.2, larg), Math.max(0.2, prof), raio, forma);
  const furo = new THREE.Path();
  contorno(Math.max(0.02, larg - fita * 2), Math.max(0.02, prof - fita * 2), Math.max(0.01, raio - fita), furo);
  forma.holes.push(furo);
  const g = new THREE.ShapeGeometry(forma, 6);
  g.rotateX(-Math.PI / 2); // do plano xy para o chão (xz), virada para cima
  g.computeBoundingSphere();
  return g;
}

/** O relvado à volta do edifício: um disco que se desfaz na borda (a transparência vai nos vértices), com a textura em metros. */
export function geometriaDoRelvado(raioCheio: number, raioFim: number, ladrilho: number): THREE.BufferGeometry {
  const fatias = 48, aneis = [0, raioCheio * 0.5, raioCheio, raioCheio + (raioFim - raioCheio) * 0.5, raioFim], alfas = [1, 1, 1, 0.45, 0];
  const pos: number[] = [], uv: number[] = [], cor: number[] = [], idx: number[] = [];
  aneis.forEach((raio, a) => {
    for (let f = 0; f <= fatias; f++) {
      const t = (f / fatias) * Math.PI * 2, x = Math.cos(t) * raio, z = Math.sin(t) * raio;
      pos.push(x, 0, z);
      uv.push(x / ladrilho, -z / ladrilho);
      cor.push(1, 1, 1, alfas[a]!);
    }
  });
  for (let a = 0; a < aneis.length - 1; a++) for (let f = 0; f < fatias; f++) {
    const i0 = a * (fatias + 1) + f, i1 = i0 + 1, j0 = i0 + fatias + 1, j1 = j0 + 1;
    idx.push(i0, i1, j1, i0, j1, j0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute("color", new THREE.Float32BufferAttribute(cor, 4));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}
