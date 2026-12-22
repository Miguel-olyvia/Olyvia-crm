// BMG Services, o Mundo: as pessoas, todas num só desenho. O corpo é uma geometria com «ossos» simples e a placa gráfica dá os
// passos, senta-as e mexe os braços; aqui só se escreve onde está cada uma.
import * as THREE from "three";
import { caixaMacia, juntar } from "./pecas";
import type { Uniformes } from "./materiais";
import type { Pessoa } from "./vida";

const MAX = 48;
// ossos: 0 tronco, 1 e 2 coxas, 3 e 4 canelas, 5 e 6 braços, 7 cabeça. tinta: 0 roupa, 1 calça, 2 pele, 3 cabelo, 4 sapato, 5 cabelo comprido, 6 capacete/boné
function corpo(): THREE.BufferGeometry {
  const gs: THREE.BufferGeometry[] = [];
  const mete = (g: THREE.BufferGeometry, osso: number, tinta: number) => {
    const n = g.index ? g.toNonIndexed() : g; for (const k of Object.keys(n.attributes)) if (k !== "position" && k !== "normal") n.deleteAttribute(k);
    const q = n.getAttribute("position").count; n.setAttribute("aOsso", new THREE.BufferAttribute(new Float32Array(q * 2).map((_, i) => (i % 2 ? tinta : osso)), 2)); gs.push(n);
  };
  const caps = (r: number, c: number, x: number, y: number, z: number, sx = 1, sz = 1) => { const g = new THREE.CapsuleGeometry(r, c, 4, 10); g.scale(sx, 1, sz); g.translate(x, y, z); return g; };
  for (const [i, x] of [-0.085, 0.085].entries()) {
    mete(caps(0.072, 0.3, x, 0.63, 0), 1 + i, 1); mete(caps(0.062, 0.3, x, 0.25, 0), 3 + i, 1);
    const p = caixaMacia(0.115, 0.08, 0.23, 0.03); p.translate(x, 0.04, 0.04); mete(p, 3 + i, 4);
  }
  mete(caps(0.17, 0.27, 0, 1.07, 0, 1.02, 0.72), 0, 0);
  for (const [i, x] of [-0.215, 0.215].entries()) { mete(caps(0.052, 0.3, x, 1.1, 0), 5 + i, 0); const m = new THREE.SphereGeometry(0.056, 8, 6); m.translate(x, 0.87, 0); mete(m, 5 + i, 2); }
  const pes = new THREE.CylinderGeometry(0.05, 0.055, 0.1, 8); pes.translate(0, 1.36, 0); mete(pes, 7, 2);
  const cab = new THREE.SphereGeometry(0.15, 16, 12); cab.scale(0.95, 1.06, 0.96); cab.translate(0, 1.52, 0); mete(cab, 7, 2);
  const cal = new THREE.SphereGeometry(0.163, 16, 10, 0, Math.PI * 2, 0, Math.PI * 0.52); cal.rotateX(-0.42); cal.translate(0, 1.53, -0.008); mete(cal, 7, 3);
  const comp = caps(0.13, 0.16, 0, 1.42, -0.075, 1.05, 0.62); mete(comp, 7, 5);
  const aba = caixaMacia(0.24, 0.025, 0.16, 0.01); aba.translate(0, 1.595, 0.17); mete(aba, 7, 6);
  return juntar(gs);
}

export class Gente {
  readonly malha: THREE.InstancedMesh; private sombra: THREE.InstancedMesh; readonly grupo = new THREE.Group();
  private anim: THREE.InstancedBufferAttribute; private cs: THREE.InstancedBufferAttribute[]; private mats: THREE.Material[];
  constructor(u: Uniformes) {
    const g = corpo(), i3 = () => new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
    this.anim = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4); this.cs = [i3(), i3(), i3(), i3()];
    g.setAttribute("iAnim", this.anim); ["iRoupa", "iCalca", "iPele", "iCabelo"].forEach((n, i) => g.setAttribute(n, this.cs[i]!));
    const m = new THREE.MeshStandardMaterial({ roughness: 0.85 });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, u);
      s.vertexShader = s.vertexShader.replace("#include <common>", `#include <common>
        attribute vec2 aOsso; attribute vec4 iAnim; attribute vec3 iRoupa, iCalca, iPele, iCabelo; varying vec3 vCor;
        void giraX(inout vec3 p, inout vec3 n, float y, float a){ float c = cos(a), s = sin(a); p.y -= y; p.yz = vec2(p.y*c - p.z*s, p.y*s + p.z*c); p.y += y; n.yz = vec2(n.y*c - n.z*s, n.y*s + n.z*c); }
        void posar(inout vec3 p, inout vec3 n){ float o = aOsso.x, f = iAnim.x*7.2, an = iAnim.y, st = iAnim.z, bone = step(1.9, iAnim.w), tr = iAnim.w - bone*2., lado = (o == 1. || o == 3. || o == 5.) ? 1. : -1.;
          if (o >= 3. && o <= 4.) giraX(p, n, .44, an*max(0., sin(f*1. + (lado>0.?0.:3.1416) - 1.2))*.95 + st*1.5);
          if (o >= 1. && o <= 4.) giraX(p, n, .82, -sin(f)*lado*an*.55 - st*1.5);
          if (o >= 5. && o <= 6.) giraX(p, n, 1.27, sin(f)*lado*an*.5 - st*.62 - tr*(1.15 + sin(iAnim.x*5. + lado)*.16));
          if (o == 7.) giraX(p, n, 1.36, tr*.2 + st*.1 + sin(iAnim.x*.9)*.04);
          p.y += abs(sin(f))*an*.035 - st*.37 + sin(iAnim.x*1.7)*.004*(1.-an);
          if ((aOsso.y == 5. && iCabelo.x < 0.) || (aOsso.y == 6. && bone < .5)) p = vec3(0., 1.45 - st*.37, 0.); }`)
        .replace("#include <beginnormal_vertex>", "vec3 pB = position; vec3 objectNormal = normal; posar(pB, objectNormal);")
        .replace("#include <begin_vertex>", `vec3 transformed = pB; float t = aOsso.y; vec3 cab = abs(iCabelo); vCor = t < .5 ? iRoupa : t < 1.5 ? iCalca : t < 2.5 ? iPele : t < 3.5 ? cab : t < 4.5 ? vec3(.06,.06,.08) : t < 5.5 ? cab : iRoupa;`);
      s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vCor; uniform float uNoite; uniform vec3 uLuzInterior;")
        .replace("#include <color_fragment>", "diffuseColor.rgb = vCor;").replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += vCor*uLuzInterior*uNoite*.5;");
    };
    this.malha = new THREE.InstancedMesh(g, m, MAX); this.malha.frustumCulled = false; this.malha.count = 0; this.malha.receiveShadow = true;
    // uma sombra redonda por baixo de cada uma: assim a sombra do edifício não se refaz a cada passo
    const d = new THREE.CircleGeometry(0.26, 18); d.rotateX(-Math.PI / 2);
    const ms = new THREE.MeshBasicMaterial({ color: "#2A2032", transparent: true, opacity: 0.26, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    this.sombra = new THREE.InstancedMesh(d, ms, MAX); this.sombra.frustumCulled = false; this.sombra.count = 0;
    this.mats = [m, ms]; this.grupo.add(this.malha, this.sombra);
  }
  private m4 = new THREE.Matrix4(); private q = new THREE.Quaternion(); private p = new THREE.Vector3(); private s = new THREE.Vector3(); private c = new THREE.Color(); private Y = new THREE.Vector3(0, 1, 0);
  escrever(pessoas: readonly Pessoa[]) {
    const n = Math.min(MAX, pessoas.length);
    for (let i = 0; i < n; i++) {
      const e = pessoas[i]!, a = e.visual.altura;
      this.malha.setMatrixAt(i, this.m4.compose(this.p.set(e.x, 0.005, e.z), this.q.setFromAxisAngle(this.Y, e.ang), this.s.set(a, a, a)));
      this.sombra.setMatrixAt(i, this.m4.makeTranslation(e.x, 0.012, e.z));
      this.anim.setXYZW(i, e.fase, e.anda, e.sentado, (e.tecnico ? 2 : 0) + (e.pose === "trabalha" ? (e.tecnico ? 1 : 0.6) : 0));
      [e.visual.roupa, e.visual.calca, e.visual.pele, e.visual.cabelo].forEach((h, k) => { this.c.set(h); this.cs[k]!.setXYZ(i, k === 3 && !e.visual.comprido ? -this.c.r - 1e-4 : this.c.r, this.c.g, this.c.b); });
    }
    this.malha.count = this.sombra.count = n; this.malha.instanceMatrix.needsUpdate = this.sombra.instanceMatrix.needsUpdate = this.anim.needsUpdate = true; this.cs.forEach((x) => { x.needsUpdate = true; });
  }
  largar() { this.malha.geometry.dispose(); this.sombra.geometry.dispose(); this.malha.dispose(); this.sombra.dispose(); this.mats.forEach((m) => m.dispose()); }
}
