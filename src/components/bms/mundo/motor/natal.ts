// BMG Services, o Mundo: o Natal. Luzes ao longo do beiral de cada andar, uma árvore à porta e neve a cair devagar. Liga-se e
// desliga-se sem mexer em mais nada do edifício.
import * as THREE from "three";
import type { PisoC, Ret } from "../../tresd/regrasConstrucao";
import { ALTURA_MURO, redeDoPiso } from "./muros";

const CORES = ["#FFD9A0", "#7C92FF", "#FF7A93", "#FFD9A0", "#9BE0A8"].map((c) => new THREE.Color(c).multiplyScalar(1.35)), NEVE = 520;
/** O sítio da árvore: ao lado da porta da rua, sem tapar a entrada. */
export function sitioDaArvore(p: PisoC, b: Ret): { x: number; z: number } {
  const porta = p.aberturas.filter((a) => a.tipo === "porta" && Math.abs(a.z - b.z1) < 0.4)[0];
  const x = porta ? (porta.x + 2.3 < b.x1 + 1.5 ? porta.x + 2.3 : porta.x - 2.3) : (b.x0 + b.x1) / 2; return { x, z: b.z1 + 1.9 };
}

export class Natal {
  readonly grupo = new THREE.Group(); private luzes = new Map<number, { m: THREE.InstancedMesh; chave: PisoC }>(); private bola = new THREE.IcosahedronGeometry(0.052, 1); private brilho = new THREE.MeshBasicMaterial({ toneMapped: false });
  private arvore = new THREE.Group(); private verde = new THREE.MeshStandardMaterial({ color: "#3E7A4B", roughness: 0.9, flatShading: true }); private tronco = new THREE.MeshStandardMaterial({ color: "#7A5233", roughness: 0.9 }); private geos: THREE.BufferGeometry[] = []; private neve: THREE.Points; readonly mNeve: THREE.ShaderMaterial;
  constructor() {
    const por = (g: THREE.BufferGeometry, m: THREE.Material, y: number) => { this.geos.push(g); const o = new THREE.Mesh(g, m); o.position.y = y; o.castShadow = o.receiveShadow = true; this.arvore.add(o); return o; };
    por(new THREE.CylinderGeometry(0.12, 0.15, 0.5, 8), this.tronco, 0.25);
    [[0.95, 1.1, 0.95], [0.76, 1, 1.55], [0.56, 0.9, 2.1], [0.34, 0.7, 2.6]].forEach(([r, h, y], i) => { por(new THREE.ConeGeometry(r, h, 11), this.verde, y!).rotation.y = i * 0.5; });
    const b = new THREE.InstancedMesh(this.bola, this.brilho, 46), o = new THREE.Object3D();
    for (let i = 0; i < 46; i++) { const k = i / 46, y = 0.62 + k * 2.05, r = 0.92 * (1 - k * 0.86), a = i * 2.39996; o.position.set(Math.cos(a) * r, y, Math.sin(a) * r); o.scale.setScalar(1.2); o.updateMatrix(); b.setMatrixAt(i, o.matrix); b.setColorAt(i, CORES[i % 5]!); }
    b.frustumCulled = false; this.arvore.add(b);
    const est = por(new THREE.OctahedronGeometry(0.19), new THREE.MeshBasicMaterial({ color: new THREE.Color("#FFD35A").multiplyScalar(1.4), toneMapped: false }), 3.1); est.castShadow = false; est.scale.y = 1.35;
    const g = new THREE.BufferGeometry(), p = new Float32Array(NEVE * 3), s = new Float32Array(NEVE); this.geos.push(g);
    for (let i = 0; i < NEVE; i++) { p[i * 3] = (Math.random() - 0.5) * 46; p[i * 3 + 1] = Math.random() * 16; p[i * 3 + 2] = (Math.random() - 0.5) * 46; s[i] = 0.5 + Math.random(); }
    g.setAttribute("position", new THREE.BufferAttribute(p, 3)); g.setAttribute("s", new THREE.BufferAttribute(s, 1));
    this.mNeve = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: { value: 0 }, k: { value: 1 } }, vertexShader: "attribute float s; uniform float t, k; void main(){ vec3 p = position; p.y = mod(p.y - t*(.5+s*.45), 16.); p.x += sin(t*.5*s + p.z)*.5; p.z += cos(t*.4*s + p.x)*.4; vec4 m = modelViewMatrix*vec4(p,1.); gl_Position = projectionMatrix*m; gl_PointSize = k*s*90./-m.z; }", fragmentShader: "void main(){ float d = length(gl_PointCoord-.5); gl_FragColor = vec4(1., 1., 1., .85*smoothstep(.5,.15,d)); }" });
    this.neve = new THREE.Points(g, this.mNeve); this.neve.frustumCulled = false; this.neve.renderOrder = 8; this.grupo.add(this.arvore, this.neve);
  }
  /** As luzes de um andar: vivem no grupo desse andar, para subirem e descerem com ele. */
  luzesDo(p: PisoC, pai: THREE.Object3D): THREE.InstancedMesh {
    const a = this.luzes.get(p.nivel); if (a && a.chave === p && a.m.parent === pai) return a.m; if (a) { a.m.removeFromParent(); a.m.dispose(); }
    const l: [number, number, number][] = [];
    for (const m of redeDoPiso(p).muros) {
      if ((m.salaMais && m.salaMenos) || m.y1 < ALTURA_MURO - 0.05) continue; const fora = m.salaMais ? -1 : 1, c = m.c + fora * (m.esp / 2 + 0.07), comp = m.ate - m.de, n = Math.max(1, Math.round(comp / 0.3));
      for (let i = 0; i < n; i++) { const s = m.de + ((i + 0.5) * comp) / n, y = ALTURA_MURO - 0.2 - Math.abs(Math.sin((s * Math.PI) / 1.5)) * 0.16; l.push(m.eixo === "x" ? [s, y, c] : [c, y, s]); }
    }
    const im = new THREE.InstancedMesh(this.bola, this.brilho, Math.max(1, l.length)), o = new THREE.Object3D(); im.count = l.length; im.frustumCulled = false;
    l.forEach((q, i) => { o.position.set(...q); o.updateMatrix(); im.setMatrixAt(i, o.matrix); im.setColorAt(i, CORES[i % 5]!); }); pai.add(im); this.luzes.set(p.nivel, { m: im, chave: p }); return im;
  }
  por(terreo: PisoC, b: Ret) { const s = sitioDaArvore(terreo, b); this.arvore.position.set(s.x, -0.2, s.z); this.neve.position.set((b.x0 + b.x1) / 2, 0, (b.z0 + b.z1) / 2); }
  nevar(sim: boolean) { this.neve.visible = sim; }
  largar() { this.luzes.forEach((l) => { l.m.removeFromParent(); l.m.dispose(); }); this.grupo.traverse((o) => { if (o instanceof THREE.InstancedMesh) o.dispose(); }); this.grupo.removeFromParent(); this.geos.forEach((g) => g.dispose()); this.bola.dispose(); [this.brilho, this.verde, this.tronco, this.mNeve].forEach((m) => m.dispose()); }
}
