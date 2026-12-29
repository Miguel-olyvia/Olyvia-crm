// O planeta da Olyvia: a bola de lavanda que rola debaixo dela e o que lá está. Cada paragem do scroll é um sítio:
// clientes (o marco do correio), obras (a casa a subir e a grua), edifícios (o prédio que acende), pessoas (o rebanho) e a casa (o login).
import * as THREE from "three";
import { Molde, bola, emCamadas, sorteio } from "./formas";
import { materialBarro, materialPelo, type Uniformes } from "./materiais";
import { Ovelha } from "./ovelha";

export const RAIO = 3;
const RUMO = (25 * Math.PI) / 180;
/** Para onde a ovelha anda e o eixo em que o planeta rola (perpendicular, para lá da câmara). */
export const FRENTE = new THREE.Vector3(-Math.cos(RUMO), 0, Math.sin(RUMO)), EIXO = new THREE.Vector3(-Math.sin(RUMO), 0, -Math.cos(RUMO));
/** Graus entre paragens: seis à volta do planeta. */
export const PASSO = 60;
const CIMA = new THREE.Vector3(0, 1, 0), rad = THREE.MathUtils.degToRad;

/** A direção, no planeta, de um sítio a `graus` do início e `lateral` para lá do caminho (em unidades de chão). */
export function sitio(graus: number, lateral: number, alvo = new THREE.Vector3()) {
  const f = lateral / RAIO; return alvo.copy(CIMA).multiplyScalar(Math.cos(f)).addScaledVector(EIXO, Math.sin(f)).applyAxisAngle(EIXO, -rad(graus));
}
const LAGO = sitio(-20, -1.75);
export function colocar(o: THREE.Object3D, graus: number, lateral: number, giro = 0, fundo = 0) {
  const d = sitio(graus, lateral), topo = sitio(0, lateral); o.position.copy(d).multiplyScalar(RAIO - fundo);
  o.quaternion.setFromAxisAngle(EIXO, -rad(graus)).multiply(new THREE.Quaternion().setFromUnitVectors(CIMA, topo)).multiply(new THREE.Quaternion().setFromAxisAngle(CIMA, giro)); return o;
}
const lim = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mola = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : 1 - Math.exp(-6 * t) * Math.cos(11 * t));

export interface EstadoPlaneta { t: number; dt: number; /** Quão perto está cada paragem (0 a 1). */ perto: readonly number[]; noite: number; certo: number }
export class Planeta {
  readonly grupo = new THREE.Group(); readonly cordeiros: { o: Ovelha; fase: number; salto: number }[] = []; readonly aceso = { value: 0 }; readonly porta = { value: 0 }; readonly lampada = new THREE.Vector3();
  private lixo: { dispose(): void }[] = []; private erva!: THREE.Mesh; private pelo!: THREE.ShaderMaterial; private cartas: THREE.Mesh[] = []; private pisos: THREE.Object3D[] = []; private lanca!: THREE.Group; private gancho!: THREE.Group; private ventoinha!: THREE.Group; private ponteiros: THREE.Mesh[] = []; private folhaPorta!: THREE.Group; private fumo: THREE.Mesh[] = []; private lanterna = new THREE.Object3D(); private janelas: { m: THREE.ShaderMaterial; de: number }[] = [];
  private flores!: THREE.InstancedMesh; private vivas: { d: THREE.Vector3; n: number; giro: number; tam: number }[] = []; private proxima = 0;
  private barro: THREE.ShaderMaterial;

  constructor(private u: Uniformes, private o: { camadas: number; lados: number; detalheLa: number; camadasLa: number }) {
    this.barro = this.guardar(materialBarro(u, { vertices: true, brilho: 0.14 }));
    this.chao(); this.arvores(); this.recantos(); this.clientes(); this.obras(); this.edificios(); this.pessoas(); this.casa(); this.jardim();
  }
  private guardar<T extends { dispose(): void }>(x: T) { this.lixo.push(x); return x; }
  private peca(m: Molde, pai: THREE.Object3D, mt: THREE.Material = this.barro) { const x = new THREE.Mesh(this.guardar(m.fechar()), mt); x.castShadow = x.receiveShadow = true; pai.add(x); return x; }
  /** `direito`: quanto se endireita em relação ao planeta (as paragens ficam um pouco à frente da ovelha e assim não tombam tanto). */
  private grupoEm(graus: number, lateral: number, giro: number, escala = 1, direito = 0) { const g = new THREE.Group(); colocar(g, graus, lateral, giro, direito ? 0.08 : 0.02); if (direito) { const q = new THREE.Quaternion().setFromAxisAngle(sitio(graus, 0).cross(EIXO).cross(sitio(graus, 0)).normalize(), rad((((graus % PASSO) + PASSO) % PASSO) * direito)); g.quaternion.premultiply(q); } g.scale.setScalar(escala); this.grupo.add(g); return g; }

  private chao() {
    const g = this.guardar(bola(this.o.lados)), p = g.getAttribute("position") as THREE.BufferAttribute, v = new THREE.Vector3(), alt = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).normalize(); const d = Math.abs(v.dot(EIXO)) * RAIO + Math.sin(v.x * 9 + v.y * 7) * 0.035; const agua = lim((v.distanceTo(LAGO) * RAIO - 0.55) / 0.12); alt[i] = Math.min(lim((d - 0.3) / 0.2) * 0.9 + 0.1, agua * 0.98 + 0.02); p.setXYZ(i, v.x * RAIO, v.y * RAIO, v.z * RAIO); }
    g.setAttribute("aCova", new THREE.BufferAttribute(alt, 1));
    this.pelo = this.guardar(materialPelo(this.u, { camadas: this.o.camadas, comprimento: 0.14, densidade: 19, raiz: "#6640c0", ponta: "#a284f2", sombra: true, erva: true }));
    this.erva = new THREE.Mesh(this.guardar(emCamadas(g, this.o.camadas)), this.pelo); this.erva.frustumCulled = false; this.erva.receiveShadow = true; this.grupo.add(this.erva);
  }
  camadas(n: number) { (this.erva.geometry as THREE.InstancedBufferGeometry).instanceCount = n; this.pelo.uniforms.uCamadas.value = n; }

  private arvore(graus: number, lateral: number, e: number, copa: string, copa2: string) {
    const g = this.grupoEm(graus, lateral, graus, e);
    this.peca(new Molde().cilindro(0.05, 0.085, 0.7, "#a9745f", { p: [0, 0.32, 0] }).esfera(0.42, copa, { p: [0, 0.98, 0], e: [1, 0.92, 1] }).esfera(0.27, copa2, { p: [0.3, 0.8, 0.12] }).esfera(0.24, copa, { p: [-0.3, 0.84, 0.08] }).esfera(0.24, copa2, { p: [0.02, 1.3, 0.02] }), g);
  }
  private arvores() {
    const a = sorteio(12), cores: [string, string][] = [["#ff9fb8", "#ffb9c9"], ["#8f6bea", "#a98af5"], ["#ffc18a", "#ffd2a6"], ["#7fb8c9", "#9accd6"]];
    this.arvore(27, 2.35, 1.1, ...cores[0]); this.arvore(12, 2.1, 0.85, ...cores[1]); this.arvore(-20, 2.5, 0.7, ...cores[2]);
    for (let i = 0; i < 15; i++) { const g = 25 + i * 22.5 + a() * 9, perto = Math.abs((g % PASSO) - PASSO / 2) < 16; this.arvore(g, perto ? 1.35 + a() * 1.2 : 2.7 + a() * 0.7, 0.45 + a() * 0.4, ...cores[Math.floor(a() * 4)]); }
    for (let i = 0; i < 9; i++) if (i !== 8 && i !== 7) this.arvore(i * 40 + a() * 20, -(1.9 + a() * 1.4), 0.36 + a() * 0.24, ...cores[Math.floor(a() * 4)]);
  }

  /** À frente do caminho: um lago e cogumelos, para o planeta não ser só lavanda. */
  private recantos() {
    const lago = this.grupoEm(-20, -1.75, 0); this.peca(new Molde().cilindro(0.62, 0.62, 0.05, "#e9d6f7", { p: [0, 0.075, 0] }).esfera(0.13, "#e2cdf5", { p: [0.55, 0.09, 0.2], e: [1, 0.6, 1] }).esfera(0.1, "#cdb2ec", { p: [0.45, 0.09, 0.38], e: [1, 0.6, 1] }).esfera(0.11, "#d9c2f3", { p: [-0.58, 0.09, -0.12], e: [1, 0.6, 1] }), lago);
    this.peca(new Molde().cilindro(0.53, 0.53, 0.05, "#7cc4ee", { p: [0, 0.085, 0] }), lago, this.guardar(materialBarro(this.u, { vertices: true, brilho: 0.9 })));
    for (const [g, l, e] of [[14, -1.3, 1], [19, -1.55, 0.7], [70, -1.2, 0.9], [165, -1.3, 1], [172, -1.0, 0.7], [255, -1.2, 0.9], [330, -1.25, 0.8]] as const) { const c = this.grupoEm(g, l, g, e); this.peca(new Molde().torno([[0.05, 0], [0.065, 0.02], [0.045, 0.2], [0, 0.21]], "#fff1ea", { p: [0, 0.05, 0] }).juntar(new THREE.SphereGeometry(0.17, 22, 12, 0, Math.PI * 2, 0, Math.PI / 2), "#ff7f8f", { p: [0, 0.21, 0], e: [1, 0.85, 1] }).cilindro(0.168, 0.12, 0.03, "#ffd9dc", { p: [0, 0.2, 0] }).esfera(0.032, "#fff", { p: [0.06, 0.335, 0.05] }).esfera(0.026, "#fff", { p: [-0.09, 0.3, 0.05] }).esfera(0.024, "#fff", { p: [0.02, 0.29, 0.13] }), c); }
  }
  /** 1. Clientes: o marco do correio, com as cartas à volta. */
  private clientes() {
    const g = this.grupoEm(PASSO + 19, 1.05, 0.45, 1.15, 0.5);
    this.peca(new Molde().cilindro(0.36, 0.39, 0.12, "#5b2fc0", { p: [0, 0.08, 0] }).cilindro(0.3, 0.3, 0.95, "#ff6f7f", { p: [0, 0.58, 0] }).cilindro(0.36, 0.33, 0.1, "#ef5569", { p: [0, 1.08, 0] })
      .juntar(new THREE.SphereGeometry(0.33, 28, 14, 0, Math.PI * 2, 0, Math.PI / 2), "#ff6f7f", { p: [0, 1.12, 0], e: [1, 0.62, 1] }).esfera(0.05, "#ffd166", { p: [0, 1.36, 0] })
      .caixa(0.3, 0.055, 0.05, 0.024, "#4b1330", { p: [0, 0.88, 0.285] }).caixa(0.36, 0.05, 0.09, 0.02, "#ff9aa5", { p: [0, 0.935, 0.3], r: [0.35, 0, 0] }).caixa(0.26, 0.2, 0.03, 0.03, "#fff6ef", { p: [0, 0.6, 0.29] }).caixa(0.16, 0.022, 0.02, 0.01, "#c9a7f0", { p: [0, 0.635, 0.306] }).caixa(0.16, 0.022, 0.02, 0.01, "#c9a7f0", { p: [0, 0.58, 0.306] }), g);
    for (let i = 0; i < 6; i++) {
      const c = this.peca(new Molde().caixa(0.27, 0.185, 0.022, 0.02, "#fffaf5").juntar(new THREE.CylinderGeometry(0.105, 0.105, 0.012, 3), "#eadcff", { p: [0, 0.045, 0.012], r: [Math.PI / 2, Math.PI, 0], e: [1.18, 1, 0.8] }).esfera(0.024, i % 2 ? "#ff6f7f" : "#7c3aed", { p: [0, 0.0, 0.02], e: [1, 1, 0.5] }), g); this.cartas.push(c);
    }
  }
  /** 2. Obras: a casa sobe piso a piso, com a grua. */
  private obras() {
    const g = this.grupoEm(PASSO * 2 + 17, 1.55, 0.35, 1.05, 0.5); const p = (m: Molde, y: number) => { const x = new THREE.Group(); this.peca(m, x); x.position.y = y; x.userData.y = y; g.add(x); this.pisos.push(x); };
    this.peca(new Molde().caixa(1.25, 0.1, 0.95, 0.05, "#d8c9ea", { p: [0, 0.07, 0] }), g);
    p(new Molde().caixa(1.05, 0.5, 0.78, 0.07, "#fff1e6", { p: [0, 0.25, 0] }).arco(0.22, 0.36, 0.03, "#8f6bea", { p: [-0.24, 0.02, 0.38] }).caixa(0.26, 0.22, 0.04, 0.03, "#9fd0ea", { p: [0.22, 0.27, 0.385] }), 0.12);
    p(new Molde().caixa(1.05, 0.44, 0.78, 0.07, "#ffd9c2", { p: [0, 0.22, 0] }).caixa(0.24, 0.22, 0.04, 0.03, "#9fd0ea", { p: [-0.24, 0.23, 0.385] }).caixa(0.24, 0.22, 0.04, 0.03, "#9fd0ea", { p: [0.22, 0.23, 0.385] }), 0.62);
    p(new Molde().juntar(new THREE.CylinderGeometry(0.02, 0.72, 0.46, 4, 1), "#ff7f7f", { p: [0, 0.23, 0], r: [0, Math.PI / 4, 0], e: [1.12, 1, 0.86] }).caixa(0.13, 0.3, 0.13, 0.03, "#e85a70", { p: [0.28, 0.3, -0.05] }), 1.06);
    const gr = new THREE.Group(); gr.position.set(1.0, 0, -0.25); g.add(gr); const torre = new Molde().caixa(0.42, 0.12, 0.42, 0.05, "#7447c4", { p: [0, 0.08, 0] });
    for (let i = 0; i < 6; i++) torre.caixa(0.15, 0.3, 0.15, 0.03, i % 2 ? "#ffc64a" : "#ffb52e", { p: [0, 0.28 + i * 0.31, 0] });
    this.peca(torre, gr); this.lanca = new THREE.Group(); this.lanca.position.y = 2.06; gr.add(this.lanca);
    this.peca(new Molde().caixa(1.65, 0.1, 0.1, 0.04, "#ffc64a", { p: [-0.55, 0.06, 0] }).caixa(0.3, 0.24, 0.24, 0.06, "#7447c4", { p: [0.36, 0.03, 0] }).caixa(0.2, 0.24, 0.2, 0.06, "#fff1e6", { p: [0, 0.02, 0.12] }).capsula(0.014, 0.8, "#e29a1c", { p: [-0.42, 0.24, 0], r: [0, 0, 1.28] }).caixa(0.07, 0.36, 0.07, 0.03, "#ffb52e", { p: [0, 0.26, 0] }), this.lanca);
    this.gancho = new THREE.Group(); this.gancho.position.set(-1.05, 0, 0); this.lanca.add(this.gancho);
    this.peca(new Molde().cilindro(0.009, 0.009, 0.5, "#6a4a9a", { p: [0, -0.25, 0] }).caixa(0.3, 0.18, 0.24, 0.04, "#ff8f7a", { p: [0, -0.6, 0] }).caixa(0.31, 0.03, 0.25, 0.012, "#ffc1ae", { p: [0, -0.6, 0] }), this.gancho);
    const m = new Molde(); [[-0.85, 0.35], [-0.72, 0.5]].forEach(([x, z]) => m.torno([[0.0, 0.3], [0.02, 0.3], [0.075, 0.06], [0.13, 0.05], [0.13, 0.02], [0, 0.02]], "#ff8a4c", { p: [x, 0.03, z] }).argola(0.052, 0.014, "#ffffff", { p: [x, 0.18, z], r: [Math.PI / 2, 0, 0] })); this.peca(m, g);
  }
  /** 3. Edifícios: o prédio que acende as janelas e a ventoinha do ar condicionado. */
  private edificios() {
    const g = this.grupoEm(PASSO * 3 + 19, 1.45, 0.45, 1, 0.55);
    const m = new Molde().caixa(1.15, 1.75, 0.85, 0.16, "#9a7bf0", { p: [0, 0.92, 0] }).caixa(1.25, 0.14, 0.95, 0.06, "#6f45d2", { p: [0, 0.08, 0] }).caixa(1.0, 0.09, 0.7, 0.04, "#c3aefc", { p: [0, 1.82, 0] }).caixa(0.5, 1.15, 0.6, 0.12, "#ffb7a3", { p: [0.72, 0.6, 0.08] }).caixa(0.4, 0.06, 0.5, 0.03, "#ffd5c7", { p: [0.72, 1.19, 0.08] }).arco(0.28, 0.42, 0.03, "#4a2a94", { p: [-0.02, 0.14, 0.415] }).caixa(0.42, 0.05, 0.16, 0.02, "#ffd166", { p: [-0.02, 0.62, 0.47] });
    this.peca(m, g); let i = 0;
    const janela = (x: number, y: number, z: number) => { const uni = { value: 0 }, mt = this.guardar(materialBarro(this.u, { cor: "#ffdf9a", aceso: uni, brilho: 0.4, vertices: true })); this.peca(new Molde().caixa(0.2, 0.22, 0.03, 0.05, "#ffffff", { p: [x, y, z] }), g, mt).castShadow = false; this.janelas.push({ m: mt, de: (i++ * 5) % 11 }); };
    for (let y = 0; y < 3; y++) for (let x = 0; x < 3; x++) if (!(y === 0 && x === 1)) janela(-0.34 + x * 0.32, 0.62 + y * 0.42 - (y === 0 ? 0.02 : 0), 0.43);
    janela(0.76, 0.5, 0.385); janela(0.76, 0.88, 0.385);
    this.peca(new Molde().caixa(0.42, 0.22, 0.36, 0.07, "#fff6ef", { p: [-0.2, 1.95, 0] }).cilindro(0.15, 0.15, 0.03, "#d9c9f2", { p: [-0.2, 2.065, 0] }).cilindro(0.02, 0.02, 0.4, "#6f45d2", { p: [0.32, 2.0, -0.1] }).esfera(0.045, "#ff6f7f", { p: [0.32, 2.22, -0.1] }), g);
    this.ventoinha = new THREE.Group(); this.ventoinha.position.set(-0.2, 2.09, 0); g.add(this.ventoinha); const v = new Molde().esfera(0.03, "#7c3aed"); for (let k = 0; k < 4; k++) v.caixa(0.12, 0.012, 0.055, 0.006, "#7c3aed", { p: [Math.cos((k * Math.PI) / 2) * 0.075, 0, Math.sin((k * Math.PI) / 2) * 0.075], r: [0, (-k * Math.PI) / 2, 0] }); this.peca(v, this.ventoinha);
  }
  /** 4. Pessoas: o rebanho, cada um com o seu ofício, à volta do relógio de ponto. */
  private pessoas() {
    const g = this.grupoEm(PASSO * 4 + 21, 1.5, 0.35, 1, 0.5);
    this.peca(new Molde().cilindro(0.26, 0.3, 0.12, "#5b2fc0", { p: [0, 0.07, 0] }).cilindro(0.055, 0.08, 1.2, "#7c3aed", { p: [0, 0.68, 0] }).cilindro(0.38, 0.38, 0.17, "#7c3aed", { p: [0, 1.6, 0], r: [Math.PI / 2, 0, 0] }).argola(0.36, 0.06, "#9a6bf5", { p: [0, 1.6, 0.05] }).cilindro(0.33, 0.33, 0.19, "#fffaf5", { p: [0, 1.6, 0.005], r: [Math.PI / 2, 0, 0] }).esfera(0.07, "#ffc94d", { p: [0, 2.04, 0] }), g);
    const marcas = new Molde(); for (let k = 0; k < 12; k++) { const a = (k * Math.PI) / 6; marcas.esfera(k % 3 ? 0.014 : 0.026, "#7c3aed", { p: [Math.sin(a) * 0.26, 1.6 + Math.cos(a) * 0.26, 0.105], e: [1, 1, 0.4] }); } this.peca(marcas, g);
    for (const [c, l] of [["#2c1450", 0.15], ["#ff6f7f", 0.22]] as const) { const x = this.peca(new Molde().capsula(0.016, l, c, { p: [0, l / 2, 0] }), g); x.position.set(0, 1.6, 0.115); this.ponteiros.push(x); }
    ([["capacete", -0.62, 0.95, 0.75, "#ffb52e"], ["auscultadores", 0.62, 1.05, -0.35, "#ff6f7f"], ["bone", 1.3, 1.75, -0.6, "#5aa9d6"]] as const).forEach(([chapeu, ao, lat, giro, cachecol], i) => {
      const o = new Ovelha(this.u, { camadas: Math.max(5, this.o.camadasLa >> 1), detalhe: Math.max(8, this.o.detalheLa >> 1), chapeu, cachecol }), s = new THREE.Group(); colocar(s, PASSO * 4 + 14 - (ao / RAIO) * 57.3, lat, giro, 0); s.scale.setScalar(0.6); s.add(o.raiz); this.grupo.add(s); this.cordeiros.push({ o, fase: i * 2.1, salto: 9 });
    });
  }
  /** 5. A casa da Olyvia: a porta do login. */
  private casa() {
    const g = this.grupoEm(PASSO * 5 + 23, 1.6, 0.42, 1.1, 0.8);
    this.peca(new Molde().torno([[0, 0], [0.72, 0], [0.78, 0.12], [0.76, 0.5], [0.66, 0.86], [0, 0.9]], "#fff1ea", { p: [0, 0.02, 0] }).torno([[0, 0.92], [0.2, 0.86], [0.56, 0.52], [0.92, 0.06], [0.95, -0.02], [0.88, -0.06], [0, 0]], "#8f5cf7", { p: [0, 0.86, 0] }).esfera(0.09, "#ffc94d", { p: [0, 1.82, 0] }).cilindro(0.09, 0.11, 0.42, "#ff9aa5", { p: [0.44, 1.5, -0.12] }).cilindro(0.125, 0.125, 0.07, "#ffb9c1", { p: [0.44, 1.71, -0.12] })
      .arco(0.5, 0.74, 0.06, "#b48cff", { p: [-0.12, 0.0, 0.69] }).cilindro(0.46, 0.5, 0.06, "#e9d9fb", { p: [-0.12, 0.03, 0.98], e: [1, 1, 0.62] }).argola(0.155, 0.035, "#b48cff", { p: [0.43, 0.5, 0.605], r: [0, 0.62, 0] }), g);
    this.peca(new Molde().arco(0.4, 0.66, 0.02, "#ffe2a0", { p: [-0.12, 0.02, 0.735] }), g, this.guardar(materialBarro(this.u, { vertices: true, aceso: this.porta, brilho: 0 }))).castShadow = false;
    this.peca(new Molde().cilindro(0.14, 0.14, 0.03, "#ffd98a", { p: [0.452, 0.5, 0.636], r: [Math.PI / 2, 0, -0.62] }), g, this.guardar(materialBarro(this.u, { vertices: true, aceso: this.aceso, brilho: 0.3 }))).castShadow = false;
    this.folhaPorta = new THREE.Group(); this.folhaPorta.position.set(-0.315, 0.02, 0.765); g.add(this.folhaPorta);
    this.peca(new Molde().arco(0.39, 0.65, 0.035, "#8a55f5", { p: [0.195, 0, 0] }).esfera(0.026, "#ffc94d", { p: [0.33, 0.3, 0.055] }).esfera(0.05, "#ffc4d2", { p: [0.195, 0.46, 0.035], e: [1, 1, 0.4] }), this.folhaPorta);
    // a lanterna e a cerca que as ovelhas saltam
    this.peca(new Molde().cilindro(0.022, 0.03, 0.82, "#5b2fc0", { p: [-0.92, 0.42, 0.72] }).argola(0.09, 0.016, "#5b2fc0", { p: [-0.83, 0.83, 0.72] }, Math.PI).cilindro(0.075, 0.05, 0.035, "#5b2fc0", { p: [-0.74, 0.8, 0.72] }), g);
    this.peca(new Molde().esfera(0.07, "#ffd98a", { p: [-0.74, 0.725, 0.72], e: [1, 1.15, 1] }), g, this.guardar(materialBarro(this.u, { vertices: true, aceso: this.aceso, brilho: 0 }))).castShadow = false;
    this.lanterna.position.set(-0.74, 0.72, 0.8); g.add(this.lanterna);
    for (const lado of [-1, 1]) for (let k = 0; k < 3; k++) { const c = new THREE.Group(); colocar(c, PASSO * 5 + lado * (26 + k * 11.5), 1.0 + k * 0.12, 0, 0.02); this.grupo.add(c); this.peca(new Molde().capsula(0.045, 0.36, "#fff6fb", { p: [-0.2, 0.2, 0] }).capsula(0.045, 0.36, "#fff6fb", { p: [0.2, 0.2, 0] }).capsula(0.03, 0.56, "#f1dcf7", { p: [0, 0.3, 0.03], r: [0, 0, Math.PI / 2] }).capsula(0.03, 0.56, "#f1dcf7", { p: [0, 0.16, 0.03], r: [0, 0, Math.PI / 2] }), c); }
    const mf = this.guardar(materialBarro(this.u, { cor: "#f4e9ff", transparente: true, semSombra: true })), gf = this.guardar(new THREE.SphereGeometry(0.1, 16, 12)); for (let k = 0; k < 4; k++) { const f = new THREE.Mesh(gf, mf); g.add(f); this.fumo.push(f); }
  }
  /** As flores: as que já lá estão e as que nascem onde se toca. */
  private jardim() {
    const petala = new Molde(); for (let k = 0; k < 5; k++) { const a = (k * Math.PI * 2) / 5; petala.esfera(0.042, "#ffffff", { p: [Math.cos(a) * 0.052, 0.2, Math.sin(a) * 0.052], e: [1, 0.5, 1] }); } petala.esfera(0.032, "#ffd166", { p: [0, 0.215, 0] }).cilindro(0.008, 0.01, 0.2, "#7d8fd0", { p: [0, 0.1, 0] });
    this.flores = new THREE.InstancedMesh(this.guardar(petala.fechar()), this.barro, 110); this.flores.receiveShadow = true; this.flores.frustumCulled = false; this.grupo.add(this.flores);
    const a = sorteio(77), cores = ["#ffffff", "#ffb3c7", "#ffe08a", "#ff9aa5", "#d9c2ff"].map((c) => new THREE.Color(c));
    for (let i = 0; i < 110; i++) { let d: THREE.Vector3; do d = sitio(a() * 360, (a() < 0.6 ? -1 : 1) * (0.55 + a() * 2.4)); while (d.distanceTo(LAGO) * RAIO < 0.85); this.vivas.push({ d, n: i < 74 ? -9 : 1e9, giro: a() * 6, tam: 0.7 + a() * 0.7 }); this.flores.setColorAt(i, cores[i % cores.length]); }
    this.plantadas = -1;
  }
  private plantadas = -1;
  /** Nasce uma flor no sítio tocado (a direção vem no referencial do planeta). */
  nascer(d: THREE.Vector3, t: number) { const v = this.vivas[74 + (this.proxima++ % 36)]; v.d = d.clone().normalize(); v.n = t; v.tam = 1.35; this.plantadas = t; }
  private atualizarFlores(t: number) {
    if (this.plantadas === -2 || (this.plantadas > 0 && t - this.plantadas > 1.4)) return;
    const q = new THREE.Quaternion(), m = new THREE.Matrix4(), e = new THREE.Vector3(), p = new THREE.Vector3(), g = new THREE.Quaternion();
    this.vivas.forEach((v, i) => { const k = v.n > t ? 0.0001 : mola((t - v.n) / 1.2) * v.tam; q.setFromUnitVectors(CIMA, v.d).multiply(g.setFromAxisAngle(CIMA, v.giro)); this.flores.setMatrixAt(i, m.compose(p.copy(v.d).multiplyScalar(RAIO), q, e.setScalar(k))); });
    this.flores.instanceMatrix.needsUpdate = true; if (this.plantadas === -1) this.plantadas = -2;
  }

  mexer(s: EstadoPlaneta) {
    const { t, perto, noite, certo } = s;
    this.cartas.forEach((c, i) => { const f = (t * 0.075 + i / 6) % 1, a = f * Math.PI * 2.6 + i, r = 0.35 + Math.sin(f * Math.PI) * 0.75, k = lim(f * 7) * lim((1 - f) * 7) * lim(perto[1] * 1.6); c.position.set(Math.cos(a) * r, 0.85 + f * 1.15 + Math.sin(t + i) * 0.05, Math.sin(a) * r * 0.75 + 0.15); c.rotation.set(Math.sin(t * 0.9 + i) * 0.3, Math.sin(a) * 0.5, Math.sin(t * 1.3 + i * 2) * 0.32); c.scale.setScalar(Math.max(0.001, k)); });
    this.pisos.forEach((p, i) => { const k = mola(lim((perto[2] - 0.3 - i * 0.17) / 0.3)); p.position.y = p.userData.y + (1 - k) * 0.7; p.scale.setScalar(Math.max(0.001, k)); });
    this.lanca.rotation.y = Math.sin(t * 0.42) * 0.65 - 0.15; this.gancho.rotation.z = Math.sin(t * 1.3) * 0.07; this.gancho.position.y = Math.sin(t * 0.6) * 0.06;
    this.ventoinha.rotation.y = t * 5; this.janelas.forEach((j) => { j.m.uniforms.uAceso.value = 0.92 * lim(noite * 1.4 + lim(perto[3] * 13 - 1 - j.de)) * (Math.sin(t * 0.31 + j.de * 1.7) > -0.86 ? 1 : 0.15); });
    this.ponteiros[0].rotation.z = -t * 0.1; this.ponteiros[1].rotation.z = -t * 1.2;
    this.aceso.value = 0.15 + noite * 0.85; this.porta.value = 0.3 + noite * 0.7; this.folhaPorta.rotation.y = -certo * 1.9 - noite * 0.0;
    this.fumo.forEach((f, i) => { const k = (t * 0.16 + i / 4) % 1; f.position.set(0.44 + Math.sin(k * 5 + i) * 0.07 + k * 0.12, 1.78 + k * 0.95, -0.12); f.scale.setScalar((0.35 + k * 1.25) * lim((1 - k) * 2.4)); });
    this.cordeiros.forEach((c) => { const p = c.o.pose; c.salto += s.dt; const pula = c.salto < 0.62 ? Math.sin((c.salto / 0.62) * Math.PI) : 0; if (c.salto > 3.1 + c.fase && perto[4] > 0.4) c.salto = 0; p.salto = pula * 0.42; p.contente = pula > 0 ? 0.7 : 0.15; p.olharX = Math.sin(t * 0.5 + c.fase) * 0.5; p.olharY = Math.sin(t * 0.37 + c.fase) * 0.12; p.pestana = (t * 0.3 + c.fase) % 1 > 0.965 ? 1 : 0; c.o.raiz.visible = perto[4] > 0.01 || noite < 0.6; if (c.o.raiz.visible) c.o.mexer(t + c.fase); });
    this.atualizarFlores(t); this.lanterna.getWorldPosition(this.lampada);
  }
  largar() { this.cordeiros.forEach((c) => c.o.largar()); this.flores.dispose(); this.grupo.removeFromParent(); this.lixo.forEach((x) => x.dispose()); this.lixo = []; }
}
