// A Olyvia em 3D: a ovelha do logótipo, feita em código. O cabelo de nuvem, as orelhas caídas, os olhos a sorrir quando dorme.
// As orelhas tapam-lhe os olhos (é assim que ela não vê a palavra-passe) e uma levanta-se para espreitar.
import * as THREE from "three";
import { Molde, bola, emCamadas, novelo } from "./formas";
import { materialBarro, materialPelo, type Uniformes } from "./materiais";

export interface Pose {
  /** Velocidade a que anda (unidades por segundo) e a distância já andada (as patas não patinam). */ vel: number; andado: number;
  /** 0 acordada, 1 a dormir. */ sono: number; /** Orelhas nos olhos: esquerda e direita de quem a vê. */ tapaE: number; tapaD: number;
  /** Para onde olha, em radianos, já com limites. */ olharX: number; olharY: number;
  /** Tombar a cabeça (a pensar). */ tombo: number; /** Abanar a cabeça (não!). */ nao: number; triste: number; contente: number; /** Altura do salto. */ salto: number; estica: number; /** Uma orelha que mexe. */ tique: number; pestana: number;
}
export const poseNeutra = (): Pose => ({ vel: 0, andado: 0, sono: 0, tapaE: 0, tapaD: 0, olharX: 0, olharY: 0, tombo: 0, nao: 0, triste: 0, contente: 0, salto: 0, estica: 0, tique: 0, pestana: 0 });

const CARA = "#ffe9e2", LA = "#fff8fb", LA_FUNDO = "#d3bfea", ESCURO = "#2c1450", ROSA = "#ff9db8", PATA = "#e9cfe6", CASCO = "#7447c4";
const suave = (x: number) => x * x * (3 - 2 * x), lim = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));

/** A cara: larga em cima, a estreitar para o queixo, com as faces coradas pintadas nos vértices. */
function formaCara(detalhe: number) {
  const g = bola(detalhe), p = g.getAttribute("position") as THREE.BufferAttribute, v = new THREE.Vector3(), c = new Float32Array(p.count * 3), base = new THREE.Color(CARA), rosa = new THREE.Color("#ff9fb6"), fim = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i); const baixo = lim(-v.y), k = 1 - baixo * baixo * 0.2;
    const x = v.x * 0.295 * k, y = v.y * (v.y < 0 ? 0.35 : 0.3), z = v.z * 0.275 * (1 - baixo * 0.05) + baixo * baixo * 0.035; p.setXYZ(i, x, y, z);
    const f = z > 0.05 ? Math.exp(-(((Math.abs(x) - 0.185) / 0.062) ** 2) - ((y + 0.085) / 0.048) ** 2) : 0; fim.copy(base).lerp(rosa, f * 0.8).toArray(c, i * 3);
  }
  g.setAttribute("color", new THREE.BufferAttribute(c, 3)); g.computeVertexNormals(); return g;
}
const RAIO_CARA = { x: 0.318, y: 0.36, z: 0.298 };
/** A orelha em duas formas: caída ao lado e dobrada por cima do olho. */
function formaOrelha(lado: 1 | -1) {
  const nu = 26, nv = 14, pos: number[] = [], dob: number[] = [], cores: number[] = [], ind: number[] = [], fora = new THREE.Color("#fbe3ea"), dentro = new THREE.Color("#ffabc0"), x = new THREE.Color();
  for (let face = 0; face < 2; face++) for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
    const u = i / nu, a = (j / nv) * Math.PI - Math.PI / 2, f = Math.sin(a), larg = 0.122 * Math.pow(Math.max(0, Math.sin(Math.PI * Math.pow(0.1 + u * 0.9, 0.85))), 0.55), v = f * larg, esp = Math.cos(a) * 0.024 * Math.sin(Math.PI * lim(0.12 + u * 0.88, 0, 1)) ** 0.5 * (face ? -1 : 1);
    // caída: sai para o lado e curva para baixo, com a parte de dentro (rosa) para a frente
    const L = 0.4, cx = L * (u - u * u * 0.3), cy = -L * (0.12 * u + u * u * 0.62), tx = 1 - u * 0.6, ty = -0.12 - u * 1.24, tn = Math.hypot(tx, ty);
    pos.push(lado * (cx - (ty / tn) * v), cy + (tx / tn) * v, esp + f * f * 0.03 + u * 0.05);
    // dobrada: segue a curva da cara, da têmpora até ao olho
    const az = THREE.MathUtils.lerp(1.5, 0.1, u), el = 0.075 + v * 1.1 - u * 0.03, r = 1.15 - esp / 0.3 + 0.02, cel = Math.sqrt(Math.max(0.1, 1 - (el / RAIO_CARA.y) ** 2));
    dob.push(lado * (Math.sin(az) * RAIO_CARA.x * r * cel) - lado * 0.265, el - 0.13, Math.cos(az) * RAIO_CARA.z * r * cel + 0.02);
    const rosa = face ? 0 : (1 - THREE.MathUtils.smoothstep(Math.abs(f), 0.5, 0.72)) * THREE.MathUtils.smoothstep(u, 0.04, 0.2) * (1 - THREE.MathUtils.smoothstep(u, 0.8, 0.92)); x.copy(fora).lerp(dentro, rosa).toArray(cores, cores.length);
  }
  const lin = nv + 1, porFace = (nu + 1) * lin;
  for (let f = 0; f < 2; f++) for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const a = f * porFace + i * lin + j, b = a + 1, c = a + lin, d = c + 1, inv = (f === 1) !== (lado === -1); if (inv) ind.push(a, c, b, b, c, d); else ind.push(a, b, c, b, d, c); }
  const g = new THREE.BufferGeometry(); g.setIndex(ind); g.setAttribute("color", new THREE.Float32BufferAttribute(cores, 3));
  g.setAttribute("position", new THREE.Float32BufferAttribute(dob, 3)); g.computeVertexNormals(); g.setAttribute("aDobrada", g.getAttribute("position")); g.setAttribute("aNormalDobrada", g.getAttribute("normal")); g.deleteAttribute("normal");
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return g;
}

export interface OpcoesOvelha { camadas: number; detalhe: number; /** Um chapéu: os cordeiros da equipa. */ chapeu?: "capacete" | "auscultadores" | "bone"; cachecol?: string; sombra?: boolean }
export class Ovelha {
  readonly raiz = new THREE.Group(); readonly pose = poseNeutra();
  private corpo = new THREE.Group(); private cabeca = new THREE.Group(); private patas: THREE.Group[] = []; private rabo: THREE.Mesh; private guizo: THREE.Group;
  private olhos: { aberto: THREE.Group; fechado: THREE.Mesh }[] = []; private boca: THREE.Mesh; private orelhas: { g: THREE.Group; dobra: { value: number }; lado: 1 | -1 }[] = []; private pelos: THREE.ShaderMaterial[] = []; private las: THREE.Mesh[] = [];
  private lixo: { dispose(): void }[] = [];

  constructor(u: Uniformes, o: OpcoesOvelha) {
    const guardar = <T extends { dispose(): void }>(x: T) => { this.lixo.push(x); return x; };
    const barro = guardar(materialBarro(u, { vertices: true, brilho: 0.1, semSombra: true, claro: 1 })), brilho = guardar(materialBarro(u, { vertices: true, brilho: 1.1, semSombra: true }));
    const fantasma = guardar(new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
    const peca = (m: Molde, mt: THREE.Material, pai: THREE.Object3D) => { const x = new THREE.Mesh(guardar(m.fechar()), mt); x.castShadow = o.sombra !== false; pai.add(x); return x; };
    const la = (g: THREE.BufferGeometry, comp: number, pai: THREE.Object3D, raizCor = LA_FUNDO) => {
      const mt = guardar(materialPelo(u, { camadas: o.camadas, comprimento: comp, densidade: 34, raiz: raizCor, ponta: LA })); this.pelos.push(mt); guardar(g);
      const x = new THREE.Mesh(guardar(emCamadas(g, o.camadas)), mt); x.frustumCulled = false; pai.add(x); this.las.push(x);
      if (o.sombra !== false) { const s = new THREE.Mesh(g, fantasma); s.castShadow = true; x.add(s); }
      return x;
    };
    // o corpo
    this.corpo.position.y = 0.6; la(novelo([0.43, 0.39, 0.53], 30, 0.2, 7, o.detalhe), 0.075, this.corpo).position.z = -0.14;
    this.rabo = la(novelo([0.12, 0.12, 0.13], 7, 0.2, 3, Math.max(4, o.detalhe >> 1)), 0.05, this.corpo); this.rabo.position.set(0, 0.12, -0.7);
    // o laço roxo e o guizo
    this.guizo = new THREE.Group(); const lenco = o.cachecol ?? "#7c3aed";
    this.guizo.position.set(0, 0.0, 0.5); this.corpo.add(this.guizo); peca(new Molde().esfera(0.1, lenco, { p: [-0.115, 0.01, -0.01], e: [1, 0.72, 0.42], r: [0, 0.25, -0.28] }).esfera(0.1, lenco, { p: [0.115, 0.01, -0.01], e: [1, 0.72, 0.42], r: [0, -0.25, 0.28] }).esfera(0.062, "#ffc94d", { p: [0, -0.05, 0] }).argola(0.05, 0.009, "#e29a1c", { p: [0, -0.055, 0], r: [Math.PI / 2, 0, 0] }).caixa(0.05, 0.012, 0.02, 0.005, "#8a5a10", { p: [0, -0.095, 0.04] }), brilho, this.guizo);
    // as patas
    for (const [x, z] of [[-0.2, 0.16], [0.2, 0.16], [-0.2, -0.42], [0.2, -0.42]]) { const g = new THREE.Group(); g.position.set(x, 0.42, z); this.raiz.add(g); this.patas.push(g); peca(new Molde().capsula(0.082, 0.2, PATA, { p: [0, -0.17, 0] }).capsula(0.09, 0.035, CASCO, { p: [0, -0.325, 0.012] }), barro, g); }
    // a cabeça
    this.cabeca.position.set(0, 0.36, 0.4); this.corpo.add(this.cabeca); const cara = new THREE.Group(); this.cabeca.add(cara);
    const mc = new THREE.Mesh(guardar(formaCara(Math.max(10, o.detalhe))), barro); mc.castShadow = o.sombra !== false; cara.add(mc);
    la(novelo([0.345, 0.2, 0.3], 15, 0.3, 21, o.detalhe), 0.06, cara, "#d9c7ee").position.set(0, 0.265, -0.045);
    for (const lado of [-1, 1] as const) {
      const olho = new THREE.Group(); olho.position.set(lado * 0.128, 0.035, 0.247); olho.rotation.y = lado * 0.42; cara.add(olho);
      const aberto = new THREE.Group(); olho.add(aberto);
      peca(new Molde().esfera(0.058, ESCURO, { e: [0.88, 1.14, 0.45] }), brilho, aberto).castShadow = false;
      const luzes = peca(new Molde().esfera(0.0185, "#ffffff", { p: [0.016, 0.026, 0.024], e: [1, 1, 0.5] }).esfera(0.009, "#e6d4ff", { p: [-0.017, -0.026, 0.024], e: [1, 1, 0.5] }), guardar(materialBarro(u, { vertices: true, aceso: { value: 0.9 }, semSombra: true })), aberto); luzes.castShadow = false;
      const fechado = peca(new Molde().argola(0.046, 0.0105, ESCURO, { r: [0, 0, Math.PI] }, Math.PI), barro, olho); fechado.position.set(0, 0.012, 0.012); fechado.castShadow = false;
      this.olhos.push({ aberto, fechado });
    }
    peca(new Molde().esfera(0.034, "#c26a9a", { p: [0, -0.092, 0.292], e: [1.15, 0.72, 0.6] }), brilho, cara).castShadow = false;
    this.boca = peca(new Molde().argola(0.04, 0.0095, ESCURO, { r: [0, 0, Math.PI] }, Math.PI), barro, cara); this.boca.position.set(0, -0.135, 0.288); this.boca.rotation.x = 0.18; this.boca.castShadow = false;
    for (const lado of [-1, 1] as const) { const g = new THREE.Group(), dobra = { value: 0 }; g.position.set(lado * 0.265, 0.13, -0.02); cara.add(g); const m = new THREE.Mesh(guardar(formaOrelha(lado)), guardar(materialBarro(u, { vertices: true, brilho: 0.06, dobra, semSombra: true, claro: 1 }))); m.material.side = THREE.DoubleSide; g.add(m); this.orelhas.push({ g, dobra, lado }); }
    if (o.chapeu === "capacete") peca(new Molde().juntar(new THREE.SphereGeometry(0.33, 28, 16, 0, Math.PI * 2, 0, Math.PI / 2), "#ffc64a", { p: [0, 0.38, -0.03], e: [1, 0.86, 1.02] }).cilindro(0.36, 0.37, 0.03, "#ffb52e", { p: [0, 0.385, 0.02] }).caixa(0.07, 0.05, 0.5, 0.025, "#fff1c9", { p: [0, 0.655, -0.03], r: [0, 0, 0] }), brilho, cara);
    if (o.chapeu === "auscultadores") peca(new Molde().argola(0.36, 0.026, "#7c3aed", { p: [0, 0.13, -0.03] }, Math.PI).capsula(0.075, 0.05, "#5b21b6", { p: [0.35, 0.11, -0.02], r: [0, 0, Math.PI / 2] }).capsula(0.075, 0.05, "#5b21b6", { p: [-0.35, 0.11, -0.02], r: [0, 0, Math.PI / 2] }).capsula(0.012, 0.2, "#5b21b6", { p: [0.27, -0.06, 0.15], r: [1.2, 0, 0.4] }).esfera(0.03, "#ff7a9c", { p: [0.2, -0.12, 0.27] }), brilho, cara);
    if (o.chapeu === "bone") peca(new Molde().juntar(new THREE.SphereGeometry(0.31, 28, 16, 0, Math.PI * 2, 0, Math.PI / 2), "#ff7a8a", { p: [0, 0.37, -0.04], e: [1, 0.8, 1] }).cilindro(0.2, 0.2, 0.025, "#e85a70", { p: [0, 0.39, 0.24], e: [1, 1, 0.85] }).esfera(0.035, "#ffffff", { p: [0, 0.62, -0.04] }), brilho, cara);
    this.raiz.add(this.corpo);
  }

  /** Onde está a cabeça, no mundo (para a câmara e para o olhar). */
  ondeEstaACabeca(v: THREE.Vector3) { return this.cabeca.getWorldPosition(v); }
  tocar(p: THREE.Vector3, forca: number) { for (const m of this.pelos) (m.uniforms.uToque.value as THREE.Vector4).set(p.x, p.y, p.z, forca); }
  arrepiar(k: number) { for (const m of this.pelos) m.uniforms.uArrepio.value = k; }
  camadas(n: number) { this.las.forEach((m, i) => { (m.geometry as THREE.InstancedBufferGeometry).instanceCount = n; this.pelos[i].uniforms.uCamadas.value = n; }); }

  /** Põe o corpo como a pose manda. `t`: o relógio da cena. */
  mexer(t: number) {
    const p = this.pose, dorme = suave(lim(p.sono)), passo = lim(p.vel / 1.1), galope = lim((p.vel - 2.2) / 3), fase = p.andado * (6.4 - galope * 2.6), respira = Math.sin(t * (dorme > 0.5 ? 1.25 : 2.1));
    // patas: a trote em diagonal, a galope aos pares
    this.patas.forEach((g, i) => { const frente = i < 2, f = galope > 0.5 ? (frente ? 0 : Math.PI * 0.85) + (i % 2) * 0.35 : i === 0 || i === 3 ? 0 : Math.PI; const s = Math.sin(fase + f); g.rotation.x = s * (0.62 * passo + 0.35 * galope) * (1 - lim(p.salto * 4)) + (frente ? -0.7 : 0.7) * lim(p.salto * 2.2); g.position.y = 0.42 - dorme * 0.3 + Math.max(0, Math.cos(fase + f)) * 0.07 * passo; g.scale.y = 1 - dorme * 0.62; g.scale.x = g.scale.z = 1 + dorme * 0.12; });
    const sobe = Math.abs(Math.sin(fase)) * 0.055 * passo + Math.sin(fase) * 0.05 * galope;
    this.raiz.position.y = p.salto; const est = 1 + p.estica * 0.16; this.raiz.scale.set(1 / Math.sqrt(est), est, 1 / Math.sqrt(est));
    this.corpo.position.y = 0.6 - dorme * 0.27 + sobe; this.corpo.rotation.x = Math.sin(fase + 0.6) * 0.1 * galope - lim(p.salto * 1.5) * 0.18; this.corpo.rotation.z = Math.sin(fase * 0.5) * 0.03 * passo;
    this.corpo.scale.set(1 + respira * (0.006 + dorme * 0.012), 1 + respira * (0.009 + dorme * 0.02), 1 + respira * 0.006);
    this.rabo.rotation.y = Math.sin(t * (p.contente > 0.2 ? 19 : 3)) * (0.18 + p.contente * 0.55); this.guizo.rotation.set(Math.sin(fase * 2) * 0.35 * passo + Math.sin(t * 14) * 0.4 * p.contente, 0, Math.sin(fase) * 0.4 * passo + p.nao * 0.5);
    // a cabeça segue o olhar; a dormir, pousa
    const c = this.cabeca, acorda = 1 - dorme; c.position.set(0, 0.36 - dorme * 0.21, 0.4 + dorme * 0.07);
    c.rotation.set((-p.olharY + 0.02 + p.triste * 0.2) * acorda + dorme * 0.36 + Math.sin(fase * 2) * 0.05 * passo + respira * 0.01, (p.olharX + p.nao * 0.5) * acorda + dorme * 0.2, (p.tombo + p.nao * 0.05) * acorda + dorme * 0.16, "YXZ");
    // os olhos
    this.olhos.forEach((o, i) => {
      const tapado = i ? p.tapaD : p.tapaE, abre = lim((1 - p.pestana) * (1 - dorme * 1.2) * (1 - lim(p.contente * 1.6 - 0.6)) * (1 - lim(tapado * 1.4 - 0.5)));
      o.aberto.visible = abre > 0.12; o.aberto.scale.set(1 + (1 - abre) * 0.12, Math.max(0.1, abre) * (1 - p.triste * 0.15), 1); o.aberto.position.set(lim(p.olharX, -0.5, 0.5) * 0.024, lim(p.olharY, -0.4, 0.4) * 0.026, 0);
      const f = lim(1 - abre * 4); o.fechado.visible = f > 0.05; o.fechado.scale.set(1, (p.contente > 0.5 ? -1 : 1) * Math.max(0.15, f), 1); o.fechado.position.y = p.contente > 0.5 ? -0.016 : 0.012;
    });
    const sorri = 1 + p.contente * 0.55 - p.triste * 1.9; this.boca.scale.set(1 + p.contente * 0.3, sorri, 1); this.boca.position.y = -0.135 - (sorri < 0 ? 0.035 : 0);
    // as orelhas
    this.orelhas.forEach((o, i) => {
      const k = suave(lim(i ? p.tapaD : p.tapaE)), solta = 1 - k; o.dobra.value = k;
      const bate = Math.sin(fase * 2 + 0.7) * 0.22 * passo + lim(p.salto * 2) * 0.75 + p.contente * 0.3 - p.triste * 0.55 - dorme * 0.25 + (i ? p.tique : 0) * 0.5 + Math.sin(t * 1.6 + i) * 0.03;
      o.g.rotation.set(0, o.lado * p.nao * -0.25 * solta, o.lado * bate * solta);
    });
  }
  largar() { this.raiz.removeFromParent(); this.lixo.forEach((x) => x.dispose()); this.lixo = []; }
}
export const CORES = { CARA, LA, ROSA };
