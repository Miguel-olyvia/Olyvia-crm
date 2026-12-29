// O céu da entrada: o degradê da hora, o sol e a lua, as estrelas e o mar de nuvens por baixo do planeta.
import * as THREE from "three";
import { bola, sorteio, texturaHalo } from "./formas";
import { materialNuvem, type Uniformes } from "./materiais";
import type { Hora } from "./paleta";

export class Ceu {
  readonly grupo = new THREE.Group();
  private lixo: { dispose(): void }[] = []; private fundo: THREE.ShaderMaterial; private estrelas: THREE.ShaderMaterial; private sol: THREE.Sprite; private haloLua: THREE.Sprite; private lua: THREE.Mesh; private mLua: THREE.ShaderMaterial; private altas: THREE.InstancedMesh; private mar: THREE.InstancedMesh; private bases: { p: THREE.Vector3; e: THREE.Vector3; v: number }[] = []; private cadente: THREE.Mesh; private mCad: THREE.MeshBasicMaterial; private m4 = new THREE.Matrix4(); private q0 = new THREE.Quaternion(); private v3 = new THREE.Vector3();
  readonly halo: THREE.Texture;
  constructor(u: Uniformes, o: { detalhe: number; poucas: boolean }) {
    const g = <T extends { dispose(): void }>(x: T) => { this.lixo.push(x); return x; };
    this.halo = g(texturaHalo());
    this.fundo = g(new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, depthTest: false, uniforms: { uTopo: { value: new THREE.Color() }, uMeio: { value: new THREE.Color() }, uHor: { value: new THREE.Color() } },
      vertexShader: "varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
      fragmentShader: /* glsl */ `uniform vec3 uTopo,uMeio,uHor; varying vec3 vD;
        void main(){ float y = normalize(vD).y + 0.075; vec3 c = mix(uHor,uMeio,smoothstep(-0.07,0.13,y)); c = mix(c,uTopo,smoothstep(0.06,0.42,y));
          gl_FragColor = vec4(c,1.0);
          #include <colorspace_fragment>
          gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-0.5)/160.0; }` }));
    const ceu = new THREE.Mesh(g(new THREE.SphereGeometry(60, 32, 24)), this.fundo); ceu.renderOrder = -10; ceu.frustumCulled = false; this.grupo.add(ceu);
    // estrelas
    const a = sorteio(5), n = o.poucas ? 200 : 420, pos = new Float32Array(n * 3), t = new Float32Array(n * 2);
    for (let i = 0; i < n; i++) { const az = (a() - 0.5) * 2.6, el = -0.12 + a() * 0.85; pos.set([Math.sin(az) * Math.cos(el) * 48, Math.sin(el) * 48, -Math.cos(az) * Math.cos(el) * 48], i * 3); t[i * 2] = 0.8 + a() ** 4 * 3.4; t[i * 2 + 1] = a() * 6.28; }
    const ge = g(new THREE.BufferGeometry()); ge.setAttribute("position", new THREE.BufferAttribute(pos, 3)); ge.setAttribute("aT", new THREE.BufferAttribute(t, 2));
    this.estrelas = g(new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uT: u.uT, uV: { value: 0 }, uPx: { value: 1 } },
      vertexShader: "attribute vec2 aT; uniform float uT,uV,uPx; varying float vA; void main(){ vA = uV*(0.45+0.55*sin(uT*1.4+aT.y*3.0)); gl_PointSize = aT.x*3.6*uPx; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
      fragmentShader: "varying float vA; void main(){ vec2 p = gl_PointCoord-0.5; float d = length(p); gl_FragColor = vec4(vec3(0.93,0.88,1.0), vA*(smoothstep(0.5,0.0,d)*0.5+smoothstep(0.16,0.0,d))); }" }));
    const pe = new THREE.Points(ge, this.estrelas); pe.renderOrder = -9; pe.frustumCulled = false; this.grupo.add(pe);
    // sol e lua
    const brilho = (cor: string, e: number, ordem: number) => { const s = new THREE.Sprite(g(new THREE.SpriteMaterial({ map: this.halo, color: cor, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }))); s.scale.setScalar(e); s.renderOrder = ordem; this.grupo.add(s); return s; };
    this.sol = brilho("#ffdcbf", 24, -8); this.haloLua = brilho("#9f8cff", 17, -8);
    this.mLua = g(new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uV: { value: 0 } }, vertexShader: "varying vec3 vN; void main(){ vN = normalize(normalMatrix*normal); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }",
      fragmentShader: "uniform float uV; varying vec3 vN; void main(){ float l = smoothstep(-0.35,0.75,dot(vN,normalize(vec3(0.75,0.35,0.42)))); vec3 c = mix(vec3(0.42,0.32,0.76),vec3(1.0,0.96,0.88),l); gl_FragColor = vec4(c,uV*smoothstep(0.0,0.25,vN.z));\n#include <colorspace_fragment>\n}" }));
    this.lua = new THREE.Mesh(g(new THREE.SphereGeometry(1.75, 40, 28)), this.mLua); this.lua.renderOrder = -7; this.grupo.add(this.lua);
    this.mCad = g(new THREE.MeshBasicMaterial({ color: "#efe6ff", transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false })); this.cadente = new THREE.Mesh(g(new THREE.ConeGeometry(0.06, 4.4, 8)), this.mCad); this.cadente.renderOrder = -6; this.grupo.add(this.cadente);
    // nuvens
    const mt = g(materialNuvem(u)), forma = g(bola(o.detalhe)), marN = o.poucas ? 120 : 210;
    this.mar = new THREE.InstancedMesh(forma, mt, marN); this.mar.frustumCulled = false; this.grupo.add(this.mar);
    for (let i = 0; i < marN; i++) { const f = i / marN, z = 5 - f * 27, largo = 9 + (5 - z) * 0.95, x = (a() - 0.5) * 2 * largo, r = 0.95 + a() * 1.35 + (5 - z) * 0.05, y = -4.0 - a() * 0.6 + Math.max(0, Math.abs(x) - 5) * 0.12 - Math.max(0, z) * 0.12 + Math.max(0, -z - 6) * 0.055; this.mar.setMatrixAt(i, this.m4.compose(this.v3.set(x, y, z), this.q0, new THREE.Vector3(r * 1.25, r * 0.86, r))); }
    const grupos: [number, number, number, number, number][] = [[-7.4, 3.2, -7, 0.9, 0.06], [7.6, 4.6, -9, 1.15, 0.045], [-3.6, 5.6, -13, 1.0, 0.035], [5.4, 0.2, -4.5, 0.72, 0.07], [-5.6, -0.6, -3.5, 0.75, 0.08], [12, 1.6, -12, 1.3, 0.04], [-13, 0.6, -13, 1.4, 0.04]];
    this.altas = new THREE.InstancedMesh(forma, mt, grupos.length * 6); this.altas.frustumCulled = false; this.grupo.add(this.altas);
    for (const [x, y, z, e, v] of grupos) for (let k = 0; k < 6; k++) { const f = (k - 2.5) / 2.5, r = e * (0.92 - Math.abs(f) * 0.42 + a() * 0.12); this.bases.push({ p: new THREE.Vector3(x + f * e * 1.75, y + (1 - f * f) * e * 0.28 + (a() - 0.5) * 0.12 * e, z + (a() - 0.5) * e * 0.7), e: new THREE.Vector3(r * 1.1, r * 0.8, r), v }); }
  }
  mexer(t: number, h: Hora, px: number, calmo: boolean) {
    const f = this.fundo.uniforms; f.uTopo.value.copy(h.topo); f.uMeio.value.copy(h.meio); f.uHor.value.copy(h.horizonte);
    this.estrelas.uniforms.uV.value = Math.max(0, h.noite * 1.25 - 0.2); this.estrelas.uniforms.uPx.value = px;
    this.sol.position.set(-13, h.discoY * 26 - 1.5, -34); this.sol.material.opacity = (1 - h.noite) * 0.62;
    const noite = THREE.MathUtils.smoothstep(h.noite, 0.4, 1), y = 8.6 - (1 - h.noite) * 12; this.lua.position.set(4.6, y, -30); this.haloLua.position.set(4.6, y, -31); this.mLua.uniforms.uV.value = noite; this.haloLua.material.opacity = noite * 0.7;
    const c = (t % 9) / 0.9; if (h.noite > 0.6 && c < 1 && !calmo) { this.cadente.position.set(4 - c * 15, 12.5 - c * 4.6, -36); this.cadente.rotation.z = -1.275; this.mCad.opacity = Math.sin(c * Math.PI) * 0.8; } else this.mCad.opacity = 0;
    this.bases.forEach((b, i) => { const s = Math.sin(t * b.v * 1.6 + b.v * 90) * 0.9; this.altas.setMatrixAt(i, this.m4.compose(this.v3.set(b.p.x + s, b.p.y + Math.sin(t * 0.35 + b.v * 50) * 0.12, b.p.z), this.q0, b.e)); }); this.altas.instanceMatrix.needsUpdate = true;
  }
  largar() { this.mar.dispose(); this.altas.dispose(); this.grupo.removeFromParent(); this.lixo.forEach((x) => x.dispose()); this.lixo = []; }
}
