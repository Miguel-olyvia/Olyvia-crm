// BMG Services, o Mundo: a câmara. Roda, desliza e aproxima com peso (chega suave ao sítio), e voa para onde for preciso.
import * as THREE from "three";

const PI2 = Math.PI * 2;
export class Camara {
  readonly cam = new THREE.PerspectiveCamera(30, 1, 0.5, 900);
  private alvo = new THREE.Vector3(); private az = 0.72; private el = 0.72; private dist = 40;
  readonly q = { alvo: new THREE.Vector3(), az: 0.72, el: 0.72, dist: 40 };
  limites = { min: 5, max: 160, raio: 60 };
  rapidez = 9;
  /** Quanto o ecrã está tapado por painéis (pixels): o centro da vista desvia-se para o que sobra. */
  margem = { esq: 0, dir: 0, cima: 0, baixo: 0 };
  private margemVista = { x: 0, y: 0 };
  private w = 1; private h = 1;

  medida(w: number, h: number) { this.w = w; this.h = h; this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }
  rodar(dx: number, dy: number) { this.q.az -= dx * 0.0062; this.q.el = THREE.MathUtils.clamp(this.q.el + dy * 0.005, 0.12, 1.5); }
  aproximar(f: number, ponto?: THREE.Vector3 | null) {
    const d = THREE.MathUtils.clamp(this.q.dist * f, this.limites.min, this.limites.max), k = 1 - d / this.q.dist;
    if (ponto) { this.q.alvo.x += (ponto.x - this.q.alvo.x) * k; this.q.alvo.z += (ponto.z - this.q.alvo.z) * k; this.prender(); }
    this.q.dist = d;
  }
  deslizar(dx: number, dy: number) {
    const m = (2 * this.dist * Math.tan((this.cam.fov * Math.PI) / 360)) / this.h, s = Math.sin(this.az), c = Math.cos(this.az), f = (dy * m) / Math.max(0.35, Math.sin(this.el));
    this.q.alvo.x += -dx * m * c - f * s; this.q.alvo.z += dx * m * s - f * c; this.prender();
  }
  private centro = new THREE.Vector3();
  prender() { const v = this.q.alvo, c = this.centro, d = Math.hypot(v.x - c.x, v.z - c.z), r = this.limites.raio; if (d > r) { v.x = c.x + ((v.x - c.x) * r) / d; v.z = c.z + ((v.z - c.z) * r) / d; } }
  definirCentro(x: number, z: number) { this.centro.set(x, 0, z); }

  /** Vai para um sítio (só muda o que se der). `ja` salta sem animação. */
  ir(p: { x?: number; y?: number; z?: number; az?: number; el?: number; dist?: number }, ja = false) {
    const q = this.q;
    if (p.x != null) q.alvo.x = p.x; if (p.y != null) q.alvo.y = p.y; if (p.z != null) q.alvo.z = p.z;
    if (p.el != null) q.el = p.el; if (p.dist != null) q.dist = THREE.MathUtils.clamp(p.dist, this.limites.min, this.limites.max);
    if (p.az != null) { let d = (p.az - this.az) % PI2; if (d > Math.PI) d -= PI2; if (d < -Math.PI) d += PI2; q.az = this.az + d; }
    if (ja) { this.alvo.copy(q.alvo); this.az = q.az; this.el = q.el; this.dist = q.dist; this.margemVista = this.margemAlvo(); this.pousar(); }
  }
  private margemAlvo() { const m = this.margem; return { x: (m.dir - m.esq) / 2, y: (m.baixo - m.cima) / 2 }; }
  /** A distância a que uma caixa (metros) cabe no que sobra do ecrã. */
  paraCaber(larg: number, prof: number, alt: number, el = this.q.el, az = this.q.az): number {
    const vw = Math.max(120, this.w - this.margem.esq - this.margem.dir), vh = Math.max(120, this.h - this.margem.cima - this.margem.baixo);
    const c = Math.abs(Math.cos(az)), s = Math.abs(Math.sin(az));
    const w = larg * c + prof * s, h = (larg * s + prof * c) * Math.sin(el) + alt * Math.cos(el), t = Math.tan((this.cam.fov * Math.PI) / 360);
    return Math.max((w * this.h) / (2 * t * vw), (h * this.h) / (2 * t * vh)) * 1.06 + (larg * s + prof * c) * 0.32;
  }
  get direcao() { return { x: -Math.sin(this.az), z: -Math.cos(this.az) }; }
  get angulo() { return this.az; }
  get distancia() { return this.dist; }

  /** Avança a animação. Devolve true enquanto mexer. */
  passo(dt: number): boolean {
    const k = 1 - Math.exp(-dt * this.rapidez), q = this.q, m = this.margemAlvo();
    const d = Math.abs(q.az - this.az) + Math.abs(q.el - this.el) + Math.abs(q.dist - this.dist) / this.dist + this.alvo.distanceTo(q.alvo) / this.dist + (Math.abs(m.x - this.margemVista.x) + Math.abs(m.y - this.margemVista.y)) / 500;
    if (d < 0.0004) { if (d > 0) { this.alvo.copy(q.alvo); this.az = q.az; this.el = q.el; this.dist = q.dist; this.margemVista = m; this.pousar(); } return false; }
    this.az += (q.az - this.az) * k; this.el += (q.el - this.el) * k; this.dist += (q.dist - this.dist) * k; this.alvo.lerp(q.alvo, k);
    this.margemVista.x += (m.x - this.margemVista.x) * k; this.margemVista.y += (m.y - this.margemVista.y) * k;
    this.pousar();
    return true;
  }
  private pousar() {
    const c = Math.cos(this.el), cam = this.cam;
    cam.position.set(this.alvo.x + Math.sin(this.az) * c * this.dist, this.alvo.y + Math.sin(this.el) * this.dist, this.alvo.z + Math.cos(this.az) * c * this.dist);
    cam.lookAt(this.alvo);
    cam.near = Math.max(0.5, this.dist * 0.08); cam.far = this.dist + 420;
    if (this.margemVista.x || this.margemVista.y) cam.setViewOffset(this.w, this.h, this.margemVista.x, this.margemVista.y, this.w, this.h); else cam.clearViewOffset();
    cam.updateProjectionMatrix(); cam.updateMatrixWorld();
  }
}
