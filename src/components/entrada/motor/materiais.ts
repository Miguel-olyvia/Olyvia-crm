// Os materiais do planeta da Olyvia. Uma só luz para tudo (`iluminar`): suave, com a orla acesa, como num brinquedo de lã.
//  - materialBarro: o que é liso (a cara, a casa, a grua…);
//  - materialPelo: a lã e a erva, em camadas (cada camada é a mesma forma um pouco mais para fora, com menos fios);
//  - materialNuvem: as nuvens.
import * as THREE from "three";

/** O que todos os materiais partilham: muda-se aqui uma vez por imagem. */
export const novosUniformes = () => ({
  uT: { value: 0 }, uSolDir: { value: new THREE.Vector3(0, 1, 0) }, uSol: { value: new THREE.Color() }, uCeu: { value: new THREE.Color() }, uChao: { value: new THREE.Color() }, uOrla: { value: new THREE.Color() },
  uLampPos: { value: new THREE.Vector3(0, -99, 0) }, uLampCor: { value: new THREE.Color(0, 0, 0) }, uNevoa: { value: new THREE.Color() }, uNoite: { value: 0 },
  uNuvem: { value: new THREE.Color() }, uNuvemSombra: { value: new THREE.Color() },
});
export type Uniformes = ReturnType<typeof novosUniformes>;

const LUZ = /* glsl */ `
uniform float uT, uNoite; uniform vec3 uSolDir, uSol, uCeu, uChao, uOrla, uLampPos, uLampCor, uNevoa;
vec3 iluminar(vec3 cor, vec3 N, vec3 V, vec3 P, float sombra, float brilho, float orla) {
  float d = dot(N, uSolDir), w = clamp((d + 0.42) / 1.42, 0.0, 1.0);
  vec3 c = cor * (mix(uChao, uCeu, N.y * 0.5 + 0.5) * 0.92 * mix(0.7, 1.0, sombra) + uSol * w * w * mix(0.12, 1.0, sombra) * 1.05);
  float f = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 3.0);
  c += orla * uOrla * f * (0.1 + 0.2 * clamp(d + 0.4, 0.0, 1.0)) * mix(0.5, 1.0, sombra);
  vec3 L = uLampPos - P; float dl = length(L);
  c += cor * uLampCor * clamp(dot(N, L / dl) * 0.6 + 0.4, 0.0, 1.0) / (1.0 + dl * dl * 0.9);
  if (brilho > 0.0) c += uSol * brilho * pow(clamp(dot(N, normalize(uSolDir + V)), 0.0, 1.0), 38.0) * sombra;
  return c;
}`;
const FIM = /* glsl */ `#include <tonemapping_fragment>
#include <colorspace_fragment>`;
const RUIDO = /* glsl */ `
float acaso(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float ruido(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(acaso(i), acaso(i + vec3(1,0,0)), f.x), mix(acaso(i + vec3(0,1,0)), acaso(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(acaso(i + vec3(0,0,1)), acaso(i + vec3(1,0,1)), f.x), mix(acaso(i + vec3(0,1,1)), acaso(i + vec3(1,1,1)), f.x), f.y), f.z); }`;

/** Junta os uniformes das luzes do three (precisos para a sombra) com os partilhados, que ficam os MESMOS objetos. */
const comLuzes = (u: Uniformes, proprios: Record<string, THREE.IUniform>) => ({ ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), ...u, ...proprios });

export interface OpcoesBarro { cor?: THREE.ColorRepresentation; vertices?: boolean; brilho?: number; /** Quanto acende sozinho (janelas, lanternas). */ aceso?: THREE.IUniform<number>; transparente?: boolean; dobra?: THREE.IUniform<number>; semSombra?: boolean; /** Um pouco de luz só dele, para a cara se ler bem de noite. */ claro?: number }
export function materialBarro(u: Uniformes, o: OpcoesBarro = {}) {
  return new THREE.ShaderMaterial({
    lights: true, transparent: !!o.transparente, vertexColors: !!o.vertices,
    defines: { ...(o.dobra ? { DOBRA: 1 } : {}), ...(o.semSombra ? { SEM_SOMBRA: 1 } : {}) },
    uniforms: comLuzes(u, { uCor: { value: new THREE.Color(o.cor ?? "#ffffff") }, uBrilho: { value: o.brilho ?? 0.12 }, uAceso: o.aceso ?? { value: 0 }, uAlfa: { value: 1 }, uClaro: { value: o.claro ?? 0 }, uDobra: o.dobra ?? { value: 0 } }),
    vertexShader: /* glsl */ `
      #include <common>
      #include <shadowmap_pars_vertex>
      varying vec3 vN, vP, vC;
      #ifdef DOBRA
        attribute vec3 aDobrada, aNormalDobrada; uniform float uDobra;
      #endif
      void main() {
        vec3 p = position, n = normal;
        #ifdef DOBRA
          p = mix(p, aDobrada, uDobra); n = normalize(mix(n, aNormalDobrada, uDobra));
        #endif
        #ifdef USE_INSTANCING
          p = (instanceMatrix * vec4(p, 1.0)).xyz; n = mat3(instanceMatrix) * n;
        #endif
        vC = vec3(1.0);
        #ifdef USE_COLOR
          vC = color;
        #endif
        #ifdef USE_INSTANCING_COLOR
          vC *= instanceColor;
        #endif
        vec4 worldPosition = modelMatrix * vec4(p, 1.0); vP = worldPosition.xyz;
        vN = normalize(mat3(modelMatrix) * n);
        vec3 transformedNormal = mat3(viewMatrix) * vN;
        gl_Position = projectionMatrix * viewMatrix * worldPosition;
        #include <shadowmap_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <packing>
      #include <lights_pars_begin>
      #include <shadowmap_pars_fragment>
      #include <shadowmask_pars_fragment>
      ${LUZ}
      uniform vec3 uCor; uniform float uBrilho, uAceso, uAlfa, uClaro; varying vec3 vN, vP, vC;
      void main() {
        vec3 cor = uCor * vC, V = normalize(cameraPosition - vP);
        float s = 1.0;
        #ifndef SEM_SOMBRA
          s = getShadowMask();
        #endif
        vec3 c = iluminar(cor, normalize(vN), V, vP, s, uBrilho, 1.0) + cor * uClaro * (0.08 + 0.14 * uNoite);
        gl_FragColor = vec4(mix(c, cor * 1.25, uAceso), uAlfa);
        ${FIM}
      }`,
  });
}

export interface OpcoesPelo { camadas: number; comprimento: number; densidade: number; raiz: THREE.ColorRepresentation; ponta: THREE.ColorRepresentation; /** Recebe a sombra (a erva). */ sombra?: boolean; /** A erva: manchas de cor e o caminho. */ erva?: boolean }
export function materialPelo(u: Uniformes, o: OpcoesPelo) {
  return new THREE.ShaderMaterial({
    lights: true,
    defines: { ...(o.sombra ? { COM_SOMBRA: 1 } : {}), ...(o.erva ? { ERVA: 1 } : {}) },
    uniforms: comLuzes(u, { uCamadas: { value: o.camadas }, uComp: { value: o.comprimento }, uDens: { value: o.densidade }, uRaiz: { value: new THREE.Color(o.raiz) }, uPonta: { value: new THREE.Color(o.ponta) }, uToque: { value: new THREE.Vector4(0, 0, 0, 0) }, uArrepio: { value: 0 }, uClaro: { value: o.erva ? 0 : 1 } }),
    vertexShader: /* glsl */ `
      #include <common>
      #include <shadowmap_pars_vertex>
      attribute float aCova; uniform float uT, uCamadas, uComp, uArrepio; uniform vec4 uToque;
      varying vec3 vN, vP, vO; varying float vH, vCova;
      void main() {
        float k = float(gl_InstanceID) / max(1.0, uCamadas - 1.0); vH = k; vO = position; vCova = aCova;
        vec3 nM = normalize(mat3(modelMatrix) * normal);
        vec4 worldPosition = modelMatrix * vec4(position, 1.0);
        float vento = sin(uT * 1.7 + worldPosition.x * 1.6 + worldPosition.y * 0.9) * 0.5 + sin(uT * 0.9 + worldPosition.z * 1.3) * 0.5;
        vec3 dir = nM + vec3(vento * 0.22, -0.28, vento * 0.08) * k;
        float comp = uComp;
        #ifdef ERVA
          comp *= aCova;
        #endif
        // a mão a passar no pelo: afasta-o e achata-o
        vec3 dt = worldPosition.xyz - uToque.xyz; float perto = uToque.w * exp(-dot(dt, dt) * 26.0);
        dir = normalize(dir + normalize(dt + 0.0001) * perto * 1.6 * k); comp *= (1.0 - perto * 0.45) * (1.0 + uArrepio * 0.7);
        worldPosition.xyz += dir * comp * k; vP = worldPosition.xyz; vN = normalize(mix(nM, dir, 0.35));
        vec3 transformedNormal = mat3(viewMatrix) * nM;
        gl_Position = projectionMatrix * viewMatrix * worldPosition;
        #include <shadowmap_vertex>
      }`,
    fragmentShader: /* glsl */ `
      #include <common>
      #include <packing>
      #include <lights_pars_begin>
      #include <shadowmap_pars_fragment>
      #include <shadowmask_pars_fragment>
      ${LUZ}${RUIDO}
      uniform float uDens, uClaro; uniform vec3 uRaiz, uPonta; varying vec3 vN, vP, vO; varying float vH, vCova;
      void main() {
        vec3 q = vO * uDens; float n = ruido(q) * 0.6 + ruido(q * 2.13 + 7.0) * 0.4;
        if (vH > 0.0 && n < 0.16 + vH * 0.48) discard;
        // a cor vem do fio, e não da camada: assim não se vêem as camadas; ao longe (fios mais finos do que um píxel) fica a média
        float fio = mix(smoothstep(0.22, 0.72, n), 0.62, smoothstep(0.12, 0.4, fwidth(n))) * 0.7 + vH * 0.3; fio = max(fio, 0.24);
        vec3 V = normalize(cameraPosition - vP), cor; float s = 1.0;
        #ifdef ERVA
          float mancha = ruido(vO * 1.1 + 3.0), flor = smoothstep(0.7, 0.86, ruido(vO * 9.0));
          vec3 ponta = mix(uPonta, vec3(0.98, 0.62, 0.78), smoothstep(0.52, 0.85, mancha) * 0.62);
          ponta = mix(ponta, vec3(0.52, 0.72, 0.95), smoothstep(0.5, 0.15, mancha) * 0.35);
          cor = mix(uRaiz, mix(ponta, vec3(1.0, 0.9, 0.9), flor * 0.4), 0.2 + 0.8 * fio);
          cor = mix(mix(vec3(0.5, 0.31, 0.56), vec3(0.72, 0.5, 0.64), fio), cor, smoothstep(0.25, 0.8, vCova));
        #else
          cor = mix(uRaiz, uPonta, 0.42 + 0.58 * fio) * mix(1.0, 0.7, vCova * vCova);
        #endif
        #ifdef COM_SOMBRA
          s = getShadowMask();
        #endif
        gl_FragColor = vec4(iluminar(cor, normalize(vN), V, vP, s, 0.0, 0.35) + cor * uClaro * (0.07 + 0.2 * uNoite), 1.0);
        ${FIM}
      }`,
  });
}

export function materialNuvem(u: Uniformes) {
  return new THREE.ShaderMaterial({
    uniforms: { ...u },
    vertexShader: /* glsl */ `${RUIDO}
      varying vec3 vN, vP; varying float vDist;
      vec3 relevo(vec3 d, vec3 s) { return d * (0.8 + abs(ruido(d * 1.9 + s) - 0.5) * 0.5 + abs(ruido(d * 4.1 + s) - 0.5) * 0.13); }
      void main() {
        vec3 centro = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        vec3 d = normalize(position), a = normalize(cross(d, vec3(0.31, 0.94, 0.12))), b = cross(d, a), s = centro * 1.7;
        vec3 q = relevo(d, s), qa = relevo(normalize(d + a * 0.13), s), qb = relevo(normalize(d + b * 0.13), s);
        vec4 p = modelMatrix * instanceMatrix * vec4(q, 1.0);
        vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normalize(mix(normalize(cross(qa - q, qb - q)), d, 0.42))); vP = p.xyz;
        vec4 mv = viewMatrix * p; vDist = -mv.z; gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uSolDir, uSol, uNuvem, uNuvemSombra, uNevoa, uOrla; uniform float uNoite; varying vec3 vN, vP; varying float vDist;
      void main() {
        vec3 N = normalize(vN), V = normalize(cameraPosition - vP);
        float d = clamp((dot(N, uSolDir) + 0.55) / 1.55, 0.0, 1.0), alto = N.y * 0.5 + 0.5, f = pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 2.2);
        vec3 c = mix(uNuvemSombra, uNuvem, smoothstep(0.05, 0.95, d * 0.65 + alto * 0.4));
        c = mix(c, uOrla, f * 0.45 * (0.35 + 0.65 * d));
        c = mix(c, uNevoa, smoothstep(18.0, 40.0, vDist) * 0.6);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}
export { RUIDO };
