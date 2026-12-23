// BMG Services, o Mundo: os materiais da maquete. Um só shader para o edifício inteiro: os padrões (tijolo, tacos, azulejo...)
// desenham-se por contas, em metros, sem ficheiros de textura; o corte das paredes faz-se na placa gráfica, pela direção da câmara
// (rodar o edifício baixa e levanta as paredes aos poucos, sem refazer nada); e à noite o interior acende-se.
import * as THREE from "three";
import { partesDoAcab, type IdAcab, type IdChao, type IdChaoBase, type IdPadrao, type IdTelha } from "../../tresd/regrasConstrucao";

/** Os números dos padrões, iguais aos do shader. */
export const PAD = {
  liso: 0, tijolo: 1, pedra: 2, ripas: 3, riscas: 4, flores: 5, azulejo: 6, betao: 7, azulejoPt: 8, marmore: 9,
  mosaico: 10, tacos: 11, alcatifa: 12, cimento: 13, relva: 15, tabuas: 16, xadrez: 17, hidraulico: 18, granito: 19, telha: 20, ardosia: 21, zinco: 22, passeio: 24, asfalto: 25, madeiraMovel: 26, metro: 27,
} as const;
const DO_ACAB: Record<IdPadrao, number> = {
  tijolo: PAD.tijolo, pedra: PAD.pedra, madeira: PAD.ripas, riscas: PAD.riscas, flores: PAD.flores, azulejo: PAD.azulejo, betao: PAD.betao, azulejo_pt: PAD.azulejoPt, marmore: PAD.marmore, metro: PAD.metro,
};
export const padDoAcab = (id: IdAcab | null): number => (id ? DO_ACAB[partesDoAcab(id).base as IdPadrao] : undefined) ?? PAD.liso;
const DO_CHAO: Record<IdChaoBase, number> = { madeira: PAD.tacos, tabuas: PAD.tabuas, xadrez: PAD.xadrez, hidraulico: PAD.hidraulico, granito: PAD.granito, alcatifa: PAD.alcatifa, mosaico: PAD.mosaico, cimento: PAD.cimento, azulejo: PAD.azulejo, relva: PAD.relva };
export const padDoChao = (id: IdChao): number => DO_CHAO[partesDoAcab(id).base as IdChaoBase] ?? PAD.mosaico;
export const padDaTelha: Record<IdTelha, number> = { telha: PAD.telha, ardosia: PAD.ardosia, zinco: PAD.zinco, cobre: PAD.zinco, verde: PAD.telha };

/** O que muda em todos os materiais ao mesmo tempo (partilhado por referência). */
export interface Uniformes {
  uDir: { value: THREE.Vector2 };
  uNoite: { value: number };
  uTempo: { value: number };
  uLuzInterior: { value: THREE.Color };
}
export const novosUniformes = (): Uniformes => ({
  uDir: { value: new THREE.Vector2(0, -1) }, uNoite: { value: 0 }, uTempo: { value: 0 }, uLuzInterior: { value: new THREE.Color("#FFC98A") },
});
/** O que muda em cada andar. */
export interface UniformesAndar { uRecorte: { value: number }; uBaixo: { value: number }; uSumir: { value: number }; uAlto: { value: number } }
export const novosUniformesAndar = (): UniformesAndar => ({ uRecorte: { value: 0 }, uBaixo: { value: 0.5 }, uSumir: { value: 0 }, uAlto: { value: 2.8 } });

const PADROES_GLSL = /* glsl */ `
float h21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float ruido(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
float nuvem(vec2 p){ return ruido(p)*.5 + ruido(p*2.03)*.3 + ruido(p*4.1)*.2; }
// uma junta de largura w (metros) em cada múltiplo de t, já alisada pela distância
float junta(float v, float t, float w, float fw){ float d = abs(fract(v/t + .5) - .5) * t; return (1. - smoothstep(w*.5 - fw, w*.5 + fw, d)) * (1. - smoothstep(t*.25, t*.6, fw)); }
void padrao(int id, vec2 u, inout vec3 c, inout float rug, inout float alt){
  float fw = max(max(fwidth(u.x), fwidth(u.y)), 1e-5);
  float longe = 1. - smoothstep(.02, .09, fw);
  if (id == 0) { c *= 1. + (nuvem(u*3.) - .5) * .035; return; }
  if (id == 1) { // tijolo à portuguesa, com cada peça no seu tom
    float f = floor(u.y/.09); vec2 v = vec2(u.x + mod(f,2.)*.13, u.y); float k = h21(vec2(floor(v.x/.26), f));
    float j = max(junta(v.x,.26,.014,fw), junta(v.y,.09,.014,fw));
    c *= .84 + k*.34; c = mix(c, vec3(.83,.78,.70), j*.8); alt = -j; rug = .92; return; }
  if (id == 2) { // pedra aparelhada
    float f = floor(u.y/.32); vec2 v = vec2(u.x + h21(vec2(f,3.))*.7, u.y); float k = h21(vec2(floor(v.x/.62), f));
    float j = max(junta(v.x,.62,.016,fw), junta(v.y,.32,.016,fw));
    c *= .88 + k*.2 + (nuvem(u*9.)-.5)*.14*longe; c = mix(c, c*.62, j); alt = -j; rug = .9; return; }
  if (id == 3) { // ripado de madeira ao alto
    float k = h21(vec2(floor(u.x/.12), 1.)); float v = sin((u.y*3. + k*20. + nuvem(vec2(u.x*20.,u.y*1.6))*3.)*3.)*.5+.5;
    float j = junta(u.x,.12,.018,fw); c *= .86 + k*.2 + v*.07*longe; c = mix(c, c*.42, j); alt = -j; rug = .7; return; }
  if (id == 4) { float s = fract(u.x/.24); float b = smoothstep(.5-fw*4.,.5+fw*4.,abs(s-.5)*2.); c = mix(c, vec3(.97,.96,.93), b*.75); return; }
  if (id == 5) { // papel com raminhos
    vec2 g = u/.34; vec2 i = floor(g); g.x += mod(i.y,2.)*.5; i = floor(g); vec2 f = fract(g)-.5; float a = h21(i)*6.28; f = mat2(cos(a),-sin(a),sin(a),cos(a))*f;
    float an = atan(f.y,f.x), r = length(f); float p = smoothstep(.02,-.02, r - (.13+.05*cos(an*5.)))*longe;
    c = mix(c, mix(vec3(.86,.45,.42), vec3(.27,.38,1.), h21(i+7.)), p*.55); c = mix(c, vec3(.98,.86,.5), smoothstep(.05,.03,r)*longe*.8); return; }
  if (id == 6) { float j = max(junta(u.x,.2,.01,fw), junta(u.y,.2,.01,fw)); c *= .96 + h21(floor(u/.2))*.07; c = mix(c, vec3(.95), j*.7); alt = -j; rug = .28; return; }
  if (id == 7) { // betão com as marcas da cofragem
    float j = max(junta(u.x,1.2,.01,fw), junta(u.y,.9,.01,fw)); vec2 q = abs(fract(u/vec2(.6,.45))-.5); float f = smoothstep(.03,.022,length(q*vec2(.6,.45)));
    c *= .94 + (nuvem(u*2.4)-.5)*.2; c = mix(c, c*.7, max(j, f*longe)); alt = -j; rug = .88; return; }
  if (id == 8) { // azulejo português: quadrifólio a azul sobre branco
    vec2 g = u/.28, i = floor(g), f = fract(g)-.5; vec2 a = abs(f); float r = length(f);
    float p = smoothstep(.02,-.02, abs(r-.36)-.028) + smoothstep(.02,-.02, length(a-vec2(.2,.0))-.085) + smoothstep(.02,-.02, length(a-vec2(.0,.2))-.085) + smoothstep(.02,-.02, length(a-.5)-.15);
    p = clamp(p,0.,1.)*mix(.35,1.,longe); float j = max(junta(u.x,.28,.008,fw), junta(u.y,.28,.008,fw));
    c = mix(vec3(.94,.95,.96), c, p); c = mix(c, vec3(.8,.82,.84), j*.6); rug = .22; alt = -j*.6; return; }
  if (id == 9) { float v = abs(sin((u.x*1.1+u.y*1.7+nuvem(u*1.6)*3.4)*2.2)); c = mix(c, vec3(.58,.58,.6), pow(1.-v,9.)*.55); c *= .98+nuvem(u*3.)*.05; rug = .18; return; }
  if (id == 10) { float j = max(junta(u.x,.6,.012,fw), junta(u.y,.6,.012,fw)); c *= .965 + h21(floor(u/.6+.5))*.05 + (nuvem(u*5.)-.5)*.03; c = mix(c, c*.8, j); alt = -j; rug = .38; return; }
  if (id == 11) { // tacos em espinha
    float L = .48, W = .12; vec2 r = mat2(.7071,-.7071,.7071,.7071)*u; vec2 q = r/W; float n = L/W;
    float a = mod(floor(q.x)+floor(q.y), n*2.); bool d = a < n; vec2 s = d ? q : q.yx; float fx = floor(s.x), fy = floor(s.y);
    float k = h21(vec2(fy + (d?0.:91.), floor((s.x + mod(fy,n*2.)) / n)));
    float fw2 = fwidth(r.x)+fwidth(r.y); vec2 ff = fract(s); float e = min(ff.y,1.-ff.y)*W; float j = (1.-smoothstep(.002,.002+fw2,e))*(1.-smoothstep(.03,.1,fw2));
    float veio = nuvem(vec2(s.x*.6, s.y*5.)+k*30.);
    c *= .84 + k*.26 + (veio-.5)*.14*longe; c = mix(c, c*.55, j*.7); rug = .5; alt = -j; return; }
  if (id == 12) { float t = h21(floor(u*160.)); vec2 q = floor(u/.5); float m = mod(q.x+q.y,2.); c *= .95 + m*.045 + (t-.5)*.12*(1.-smoothstep(.004,.02,fw)); rug = 1.; return; }
  if (id == 13) { float j = max(junta(u.x,3.,.012,fw), junta(u.y,3.,.012,fw)); c *= .93 + (nuvem(u*1.3)-.5)*.2 + (nuvem(u*8.)-.5)*.06; c = mix(c, c*.75, j); rug = .55; alt = -j; return; }
  if (id == 15) { float n1 = nuvem(u*.7), n2 = ruido(u*26.); c = mix(c*.86, c*1.1, n1); c *= .95 + n2*.1*longe; rug = 1.; return; }
  if (id == 16) { // soalho: réguas compridas, cada uma no seu tom
    float f = floor(u.y/.14); vec2 v = vec2(u.x + h21(vec2(f,5.))*1.8, u.y); float k = h21(vec2(floor(v.x/1.8), f)); float j = max(junta(v.x,1.8,.006,fw), junta(v.y,.14,.007,fw));
    float veio = nuvem(vec2(v.x*1.4, u.y*22.) + k*30.); c *= .87 + k*.2 + (veio-.5)*.16*longe; c = mix(c, c*.5, j*.8); rug = .5; alt = -j; return; }
  if (id == 17) { // xadrez: a cor numa casa, claro na outra
    vec2 g = floor(u/.33); float m = mod(g.x+g.y,2.); float j = max(junta(u.x,.33,.008,fw), junta(u.y,.33,.008,fw)); c = mix(vec3(.93,.91,.87), c, mix(.5, m, 1.-smoothstep(.12,.3,fw))); c *= .97 + h21(g)*.05; c = mix(c, vec3(.72,.70,.66), j*.6); rug = .3; alt = -j; return; }
  if (id == 18) { // mosaico hidráulico: estrela e cantos na cor, fundo creme
    vec2 f = fract(u/.2)-.5; vec2 a = abs(f); float s = min(max(a.x,a.y), (a.x+a.y)*.7071); float r = length(a-.5); float w = fw*5.;
    float p = smoothstep(w,-w, s-.24)*(1.-smoothstep(w,-w, s-.1)) + smoothstep(w,-w, abs(r-.24)-.05); p = clamp(p,0.,1.); float lo = 1.-smoothstep(.02,.07,fw);
    float j = max(junta(u.x,.2,.005,fw), junta(u.y,.2,.005,fw)); c = mix(vec3(.90,.87,.80), c, mix(.42, p, lo)); c = mix(c, c*.82, j*.6); rug = .45; alt = -j*.5; return; }
  if (id == 19) { float g = h21(floor(u*110.)), g2 = h21(floor(u*47.)+9.); c *= 1. + ((g-.5)*.34 + (g2-.5)*.2)*(1.-smoothstep(.004,.03,fw)) + (nuvem(u*2.)-.5)*.06; float j = max(junta(u.x,.6,.005,fw), junta(u.y,.6,.005,fw)); c = mix(c, c*.75, j); rug = .22; alt = -j*.5; return; }
  if (id == 27) { // azulejo de metro, deitado e desencontrado
    float f = floor(u.y/.1); vec2 v = vec2(u.x + mod(f,2.)*.1, u.y); float j = max(junta(v.x,.2,.007,fw), junta(v.y,.1,.007,fw)); c *= .96 + h21(vec2(floor(v.x/.2),f))*.06; c = mix(c, c*.74, j*.8); rug = .2; alt = -j; return; }
  if (id == 20) { // telha de canudo
    float x = abs(fract(u.x/.22)-.5)*2.; float f = floor(u.y/.34), y = fract(u.y/.34); float k = h21(vec2(floor(u.x/.22),f));
    c *= (.74 + .34*sqrt(max(0.,1.-x*x))) * (.88+k*.2) * (.82+.18*smoothstep(0.,.16,y)); alt = sqrt(max(0.,1.-x*x))*1.2; rug = .85; return; }
  if (id == 21) { float f = floor(u.y/.24); vec2 v = vec2(u.x+mod(f,2.)*.15,u.y); float k = h21(vec2(floor(v.x/.3),f)); float j = max(junta(v.x,.3,.012,fw), junta(v.y,.24,.02,fw)); c *= .84+k*.3; c = mix(c,c*.5,j); alt=-j; rug=.6; return; }
  if (id == 22) { float d = abs(fract(u.x/.5)-.5)*.5; float j = 1.-smoothstep(.02,.02+fw,d); c *= .97+(nuvem(u*.8)-.5)*.1; c = mix(c,c*1.18,j); alt = j; rug=.4; return; }
  if (id == 24) { // calçada: cubinhos claros com ondas
    vec2 g = u/.16; float k = h21(floor(g)); float o = smoothstep(.06,-.06, abs(fract(u.y/2.4 + sin(u.x*2.1)*.14)-.5)-.1);
    float j = max(junta(u.x,.16,.02,fw), junta(u.y,.16,.02,fw)); c *= .92+k*.12*longe; c = mix(c, vec3(.3,.31,.35), o*.0); c = mix(c,c*.78,j); alt=-j; rug=.95; return; }
  if (id == 25) { c *= .95 + h21(floor(u*60.))*.1*longe; rug = .95; return; }
  if (id == 26) { float v = nuvem(vec2(u.x*2., u.y*16.)); c *= .94 + v*.1; rug = .55; return; }
}
`;

interface Opcoes { corte?: UniformesAndar; vidro?: boolean; lados?: THREE.Side }

/** O material da maquete. Com `corte`, as paredes baixam pela direção da câmara e o andar pode desaparecer aos poucos. */
export function materialMaquete(u: Uniformes, o: Opcoes = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0, side: o.lados ?? THREE.FrontSide, transparent: !!o.vidro, opacity: o.vidro ? 0.38 : 1, depthWrite: !o.vidro });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u, o.corte ?? novosUniformesAndar());
    s.vertexShader = s.vertexShader
      .replace("#include <common>", `#include <common>\n${VERT_DECL}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${VERT_CORTE}\nvU = uv; vInfo = aInfo; vY = transformed.y;`);
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform float uNoite; uniform float uSumir; uniform vec3 uLuzInterior; varying vec2 vU; varying vec4 vInfo; varying float vY; varying float vTopo;\nfloat gRug; float gAlt;\n${PADROES_GLSL}\n${SUMIR}`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        if (vInfo.y > vTopo - .001) discard;
        sumir(uSumir);
        gRug = roughness; gAlt = 0.;
        if (vInfo.z > .5 && vInfo.x < .5 && vInfo.w > 1.5) { diffuseColor.rgb = vec3(.012,.012,.02); }
        else padrao(int(vInfo.x + .5), vU, diffuseColor.rgb, gRug, gAlt);
        // o rodapé: uma faixa clara em baixo, do lado de dentro
        if (vInfo.w > .4 && vInfo.w < .9 && vY < .09) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.93,.91,.87), .85);`)
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = gRug;")
      .replace("#include <normal_fragment_maps>", `
        { vec3 dx = dFdx(vViewPosition), dy = dFdy(vViewPosition); float ax = dFdx(gAlt), ay = dFdy(gAlt);
          vec3 r1 = cross(dy, normal), r2 = cross(normal, dx); float det = dot(dx, r1);
          vec3 g = sign(det) * (ax * r1 + ay * r2) * .004; normal = normalize(abs(det) * normal + g); }`)
      .replace("#include <emissivemap_fragment>", `totalEmissiveRadiance += diffuseColor.rgb * uLuzInterior * uNoite * step(.3, vInfo.w) * .62;`);
  };
  m.customProgramCacheKey = () => `maquete-${o.corte ? 1 : 0}-${o.vidro ? 1 : 0}`;
  return m;
}
const SUMIR = /* glsl */ `
void sumir(float q){ if (q <= 0.) return; vec2 p = mod(gl_FragCoord.xy, 4.); float b = mod(p.x*7. + p.y*11. + floor(p.x)*floor(p.y)*3., 16.)/16.; if (b < q) discard; }`;
const VERT_DECL = /* glsl */ `
attribute vec4 aInfo; attribute vec4 aLado; uniform vec2 uDir; uniform float uRecorte; uniform float uBaixo; uniform float uAlto;
varying vec2 vU; varying vec4 vInfo; varying float vY; varying float vTopo;`;
const VERT_CORTE = /* glsl */ `
vTopo = 99.;
if (dot(aLado.xy, aLado.xy) > .1) {
  float s = smoothstep(-.14, .14, dot(aLado.xy, uDir));
  float tapa = mix(aLado.w, aLado.z, s);
  vTopo = mix(uAlto, uBaixo, tapa * uRecorte);
  transformed.y = min(transformed.y, vTopo);
  if (tapa * uRecorte < .001) vTopo = 99.;
}`;

/** O material das sombras com o mesmo corte (senão uma parede baixa continuava a fazer sombra de parede inteira). */
export function materialSombra(u: Uniformes, corte: UniformesAndar): THREE.MeshDepthMaterial {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u, corte);
    s.vertexShader = s.vertexShader.replace("#include <common>", `#include <common>\n${VERT_DECL}`).replace("#include <begin_vertex>", `#include <begin_vertex>\n${VERT_CORTE}\nvInfo = aInfo;`);
    s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\nvarying vec4 vInfo; varying float vTopo;`).replace("#include <map_fragment>", "if (vInfo.y > vTopo - .001) discard;");
  };
  m.customProgramCacheKey = () => "maquete-sombra";
  return m;
}

/** O material das peças (mobília, equipamento, árvores): cor por vértice, brilho próprio e contorno macio. Serve em instâncias. */
export function materialPeca(u: Uniformes, sumir: { value: number }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u, { uSumir: sumir });
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nattribute vec3 aMat; varying vec3 vMat;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvMat = aMat;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform float uNoite; uniform float uSumir; uniform vec3 uLuzInterior; varying vec3 vMat;\n${SUMIR}`)
      .replace("#include <color_fragment>", "#include <color_fragment>\nsumir(uSumir);")
      .replace("#include <roughnessmap_fragment>", "float roughnessFactor = vMat.x;")
      .replace("#include <emissivemap_fragment>", "totalEmissiveRadiance += diffuseColor.rgb * (vMat.y * (.55 + uNoite * 1.6) + uLuzInterior * uNoite * vMat.z * .55);");
  };
  m.customProgramCacheKey = () => "maquete-peca";
  return m;
}
