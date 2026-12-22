// BMG Services, o Mundo: a imagem final. A cena desenha-se com antisserrilhado para um alvo com profundidade; daí sai a sombra de
// contacto (os cantos escurecem com um tom quente, não preto) e, no fim, o tom da película, a vinheta e o desfoque leve de maquete.
import * as THREE from "three";
import { FullScreenQuad } from "three/examples/jsm/postprocessing/Pass.js";

const VERT = "varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0., 1.); }";
const AO = /* glsl */ `
#include <packing>
varying vec2 v; uniform sampler2D tProf; uniform vec2 uTam; uniform mat4 uInv, uProj; uniform float uNear, uFar, uRaio;
vec3 ponto(vec2 u){ float d = texture2D(tProf, u).x; vec4 p = uInv * vec4(vec3(u, d)*2.-1., 1.); return p.xyz/p.w; }
float ign(vec2 p){ return fract(52.9829189*fract(dot(p, vec2(.06711056,.00583715)))); }
void main(){
  float d = texture2D(tProf, v).x; if (d >= .99999) { gl_FragColor = vec4(1.); return; }
  vec3 p = ponto(v); vec2 px = 1./uTam;
  vec3 r = ponto(v+vec2(px.x,0.))-p, l = p-ponto(v-vec2(px.x,0.)), t = ponto(v+vec2(0.,px.y))-p, b = p-ponto(v-vec2(0.,px.y));
  vec3 n = normalize(cross(abs(r.z)<abs(l.z)?r:l, abs(t.z)<abs(b.z)?t:b));
  float esc = uProj[1][1]*.5/-p.z, soma = 0., rot = ign(gl_FragCoord.xy)*6.2832;
  for (int i=0;i<AMOSTRAS;i++){ float k = (float(i)+.5)/float(AMOSTRAS), a = rot + float(i)*2.39996, q = sqrt(k)*uRaio*esc;
    vec2 o = vec2(cos(a)*uTam.y/uTam.x, sin(a))*q; vec3 s = ponto(v+o)-p; float c = length(s)+1e-4;
    soma += max(0., dot(s/c, n)-.09) * smoothstep(1., 0., c/(uRaio*1.6)); }
  gl_FragColor = vec4(clamp(1.-soma*2.1/float(AMOSTRAS), 0., 1.), 0., 0., 1.);
}`;
const FIM = /* glsl */ `
#include <packing>
varying vec2 v; uniform sampler2D tCor, tAO, tProf; uniform vec2 uTam, uTamAO; uniform float uAO, uExp, uVinheta, uTilt, uNear, uFar; uniform vec3 uTinta;
float zdeV(vec2 u){ return perspectiveDepthToViewZ(texture2D(tProf,u).x, uNear, uFar); }
float ao(vec2 u){ vec2 q = 1./uTamAO; float z = zdeV(u), s = 0., w = 0.; for (int i=-1;i<=2;i++) for (int j=-1;j<=2;j++){ vec2 o = u+(vec2(float(i),float(j))-.5)*q; float k = 1./(.02+abs(zdeV(o)-z)*2.); s += texture2D(tAO,o).x*k; w += k; } return s/w; }
vec3 tom(vec3 x){ x *= uExp; float a = min(x.r,min(x.g,x.b)), o = a < .08 ? a-6.25*a*a : .04; x -= o; float p = max(x.r,max(x.g,x.b)); if (p < .76) return x; float d = .24, np = 1.-d*d/(p+d-.76); x *= np/p; float g = 1.-1./(.15*(p-np)+1.); return mix(x, vec3(np), g); }
void main(){
  vec3 c = texture2D(tCor, v).rgb;
  #ifdef TILT
  float f = smoothstep(.26, .62, abs(v.y-.5))*uTilt; if (f > .01) { vec3 s = c; float w = 1.; for (int i=0;i<12;i++){ float a = float(i)*2.39996, r = sqrt((float(i)+.5)/12.)*f*7.; s += texture2D(tCor, v+vec2(cos(a),sin(a))*r/uTam).rgb; w += 1.; } c = s/w; }
  #endif
  if (uAO > 0.) { float a = mix(1., ao(v), uAO); c *= mix(uTinta, vec3(1.), a); }
  c = tom(c);
  float l = dot(c, vec3(.2126,.7152,.0722)); c = mix(vec3(l), c, 1.07);
  c *= 1.-uVinheta*smoothstep(.42, 1.05, length((v-.5)*vec2(1.05,1.15))*1.25);
  gl_FragColor = vec4(c, 1.);
  #include <colorspace_fragment>
}`;

export type Qualidade = "alta" | "media" | "baixa";

export class Imagem {
  private alvo: THREE.WebGLRenderTarget; private meio: THREE.WebGLRenderTarget;
  private fAO: FullScreenQuad; private fFim: FullScreenQuad; private mAO: THREE.ShaderMaterial; private mFim: THREE.ShaderMaterial;
  constructor(private r: THREE.WebGLRenderer, readonly q: Qualidade) {
    const prof = new THREE.DepthTexture(1, 1); prof.type = THREE.UnsignedIntType;
    this.alvo = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: q === "baixa" ? 2 : 4, depthTexture: prof });
    this.meio = new THREE.WebGLRenderTarget(1, 1, { format: THREE.RedFormat, depthBuffer: false });
    this.mAO = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: AO, defines: { AMOSTRAS: q === "alta" ? 18 : 11 }, depthTest: false, depthWrite: false,
      uniforms: { tProf: { value: prof }, uTam: { value: new THREE.Vector2() }, uInv: { value: new THREE.Matrix4() }, uProj: { value: new THREE.Matrix4() }, uNear: { value: 1 }, uFar: { value: 1 }, uRaio: { value: 0.75 } } });
    this.mFim = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FIM, defines: q === "alta" ? { TILT: 1 } : {}, depthTest: false, depthWrite: false, toneMapped: false,
      uniforms: { tCor: { value: this.alvo.texture }, tAO: { value: this.meio.texture }, tProf: { value: prof }, uTam: { value: new THREE.Vector2() }, uTamAO: { value: new THREE.Vector2() }, uAO: { value: q === "baixa" ? 0 : 1 }, uExp: { value: 1 }, uVinheta: { value: 0.22 }, uTilt: { value: 0.55 }, uNear: { value: 1 }, uFar: { value: 1 }, uTinta: { value: new THREE.Color("#5A3E4E") } } });
    this.fAO = new FullScreenQuad(this.mAO); this.fFim = new FullScreenQuad(this.mFim);
  }
  medida(w: number, h: number) {
    this.alvo.setSize(w, h);
    const e = this.q === "alta" ? 0.75 : 0.5, mw = Math.max(1, Math.round(w * e)), mh = Math.max(1, Math.round(h * e));
    this.meio.setSize(mw, mh);
    this.mAO.uniforms.uTam!.value.set(mw, mh); this.mFim.uniforms.uTamAO!.value.set(mw, mh); this.mFim.uniforms.uTam!.value.set(w, h);
  }
  desenhar(cena: THREE.Scene, cam: THREE.PerspectiveCamera, exposicao: number, noite: number) {
    const r = this.r;
    r.setRenderTarget(this.alvo); r.render(cena, cam);
    const u = this.mAO.uniforms, f = this.mFim.uniforms;
    if (this.q !== "baixa") {
      u.uInv!.value.copy(cam.projectionMatrixInverse); u.uProj!.value.copy(cam.projectionMatrix); u.uNear!.value = cam.near; u.uFar!.value = cam.far;
      r.setRenderTarget(this.meio); this.fAO.render(r);
    }
    f.uNear!.value = cam.near; f.uFar!.value = cam.far; f.uExp!.value = exposicao; f.uVinheta!.value = 0.2 + noite * 0.18;
    r.setRenderTarget(null); this.fFim.render(r);
  }
  largar() { this.alvo.depthTexture?.dispose(); this.alvo.dispose(); this.meio.dispose(); this.mAO.dispose(); this.mFim.dispose(); this.fAO.dispose(); this.fFim.dispose(); }
}
