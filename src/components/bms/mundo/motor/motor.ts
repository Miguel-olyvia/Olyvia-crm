// BMG Services, o Mundo: o motor. Uma só cena para tudo: ver o edifício, entrar num andar, construir. Não usa React; quem o usa
// diz-lhe o que há (a planta, os equipamentos, a hora, o que está na mão) e ele trata de o mostrar com movimento.
import * as THREE from "three";
import { modeloPorId } from "../../tresd/catalogo";
import { paredesTapadas } from "../../tresd/regrasDivisorias";
import type { IdCorObjeto } from "../../tresd/regrasVariantes";
import { pegadaDaLigacao, type Construcao, type Ocupante, type PisoC, type Raio, type Ret, type Rot } from "../../tresd/regrasConstrucao";
import { ANDAR, malhasDoAndar } from "./edificio";
import { Camara } from "./camara";
import { Gente } from "./gente";
import { Imagem, type Qualidade } from "./imagem";
import { ambienteDaHora, type Ambiente } from "./luz";
import { materialMaquete, materialPeca, materialSombra, novosUniformes, novosUniformesAndar, type UniformesAndar } from "./materiais";
import { naFaceDaParede, redeDoPiso, type Muro } from "./muros";
import { Natal, sitioDaArvore } from "./natal";
import { Estante } from "./pecas";
import { Terreno, carrinha, loteDe } from "./terreno";
import { Vida, lotacao, type Ponto } from "./vida";

export type VistaMundo = "fora" | "piso" | "camadas";
export type Paredes = "corte" | "altas" | "baixas";
/** Uma coisa pousada: um objeto da planta ou um equipamento. `apagado`: à espera (translúcido e a pulsar). */
export interface Coisa { id: string; modelo: string; cor?: IdCorObjeto | null; x: number; z: number; rot: Rot; espera?: boolean }
export interface Fantasma { tipo: "coisa"; modelo: string; cor?: IdCorObjeto | null; x: number; z: number; rot: Rot; cabe: boolean; larg: number; prof: number; alt: number }
/** Os riscos por cima do chão: a zona de uma sala a nascer, a seleção, a parede que se está a traçar. */
export interface Risco { id: string; x0: number; z0: number; x1: number; z1: number; cor: "azul" | "verde" | "vermelho" | "osso"; cheio?: number; muro?: number; cotas?: boolean; anda?: boolean; /** A altura a que se desenha: o que está em cima de uma mesa marca-se lá, e não no chão. */ y?: number }
export interface EstadoMundo { construcao: Construcao; nivel: number; vista: VistaMundo; paredes: Paredes; coisas: ReadonlyMap<number, readonly Coisa[]>; ocupantes: ReadonlyMap<number, readonly Ocupante[]>; hora: number; ocupacao: number; semente: string; /** Um tema da época. */ tema?: "natal" | null }

const seguir = (de: number, para: number, dt: number, r = 7) => (Math.abs(para - de) < 0.001 ? para : de + (para - de) * (1 - Math.exp(-dt * r)));
const molaPouso = (t: number) => (t >= 1 ? { y: 1, xz: 1 } : { y: 1 - Math.exp(-5.5 * t) * Math.cos(13 * t) * 0.34, xz: 1 + Math.exp(-5.5 * t) * Math.cos(13 * t) * 0.17 });
const COR_RISCO = { azul: "#4462FF", verde: "#2FA36B", vermelho: "#C4224A", osso: "#F5F0E8" } as const;

interface Grupo { malha: THREE.InstancedMesh; ids: string[]; material: THREE.Material }
interface Posto { alvo: Coisa; x: number; z: number; a: number; nasce: number }

/** Se está pendurado na parede (e não pousado no chão ao pé dela), a profundidade dele. */
const pendurado = (id: string): number | null => { const m = modeloPorId(id); return m?.encosto === "parede" && Math.min(m.elev ?? 9, ...m.pecas.map((p) => p.y)) >= 0.6 ? m.prof : null; };
/** Um andar: a estrutura, o telhado, as coisas e as pessoas. */
class Andar {
  readonly grupo = new THREE.Group(); readonly unif: UniformesAndar = novosUniformesAndar(); readonly unifTelhado: UniformesAndar = novosUniformesAndar();
  private mEst: THREE.MeshStandardMaterial; private mVid: THREE.MeshStandardMaterial; private mTel: THREE.MeshStandardMaterial; private mSom: THREE.MeshDepthMaterial; private mPeca: THREE.MeshStandardMaterial;
  private muros: readonly Muro[] = [];
  private est: THREE.Mesh; private vid: THREE.Mesh; private tel: THREE.Mesh;
  private grupos = new Map<string, Grupo>(); private postos = new Map<string, Posto>(); private coisas = new THREE.Group(); private assinatura = "";
  readonly gente: Gente; vida: Vida | null = null; /** Vê-se por dentro. */ dentro = false; chaveVida = ""; piso: PisoC | null = null; chaveEst = "";
  alvo = { y: 0, sumir: 0, recorte: 0, baixo: 0.5, telhado: 0 }; y = 0;
  constructor(readonly nivel: number, private m: Motor) {
    const u = m.unif;
    this.mEst = materialMaquete(u, { corte: this.unif }); this.mVid = materialMaquete(u, { corte: this.unif, vidro: true }); this.mVid.roughness = 0.08; this.mVid.envMapIntensity = 1.6;
    this.mTel = materialMaquete(u, { corte: this.unifTelhado, lados: THREE.DoubleSide }); this.mSom = materialSombra(u, this.unif); this.mPeca = materialPeca(u, this.unif.uSumir);
    const vazio = () => new THREE.BufferGeometry();
    this.est = new THREE.Mesh(vazio(), this.mEst); this.est.castShadow = this.est.receiveShadow = true; this.est.customDepthMaterial = this.mSom;
    this.vid = new THREE.Mesh(vazio(), this.mVid); this.vid.renderOrder = 3; this.tel = new THREE.Mesh(vazio(), this.mTel); this.tel.castShadow = this.tel.receiveShadow = true;
    for (const o of [this.est, this.vid, this.tel]) o.frustumCulled = false;
    this.gente = new Gente(u); this.grupo.add(this.est, this.vid, this.tel, this.coisas, this.gente.grupo);
  }
  refazer(c: Construcao, p: PisoC, terreo: boolean) {
    const g = malhasDoAndar(c, p, terreo);
    this.est.geometry.dispose(); this.vid.geometry.dispose(); this.tel.geometry.dispose();
    this.est.geometry = g.estrutura; this.vid.visible = !!g.vidro; this.vid.geometry = g.vidro ?? new THREE.BufferGeometry(); this.tel.userData.tem = !!g.telhado; this.tel.geometry = g.telhado ?? new THREE.BufferGeometry();
    this.piso = p; this.muros = redeDoPiso(p).muros;
  }
  /** Diz que coisas há. As novas caem com um salto; as que mudam de sítio deslizam. */
  porCoisas(lista: readonly Coisa[], agora: number, comSalto: boolean) {
    const ids = new Set<string>();
    for (const lida of lista) {
      const prof = pendurado(lida.modelo), c = prof == null ? lida : naFaceDaParede(this.muros, lida, prof);
      ids.add(c.id);
      const p = this.postos.get(c.id), a = (-c.rot * Math.PI) / 180;
      if (!p) this.postos.set(c.id, { alvo: c, x: c.x, z: c.z, a, nasce: comSalto ? agora : -10 });
      else { let d = a - p.a; d = ((((d + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI; if (Math.abs(p.alvo.x - c.x) + Math.abs(p.alvo.z - c.z) > 0.001 || p.alvo.modelo !== c.modelo) p.nasce = agora; p.alvo = c; if (Math.abs(d) > 0.01) p.a = a - d; (p as Posto & { ra?: number }).ra = a; }
    }
    for (const id of [...this.postos.keys()]) if (!ids.has(id)) this.postos.delete(id);
    const ass = lista.map((c) => `${c.id}:${c.modelo}:${c.cor ?? ""}:${c.espera ? 1 : 0}`).join(",");
    if (ass !== this.assinatura) { this.assinatura = ass; this.montar(); }
    this.mexe = true;
  }
  mexe = true;
  montar() {
    this.grupos.forEach((g) => { g.malha.dispose(); this.coisas.remove(g.malha); }); this.grupos.clear();
    const por = new Map<string, Coisa[]>();
    this.postos.forEach((p) => { const k = `${Estante.chave(p.alvo.modelo, p.alvo.cor)}|${p.alvo.espera ? 1 : 0}`; const l = por.get(k); if (l) l.push(p.alvo); else por.set(k, [p.alvo]); });
    por.forEach((l, k) => {
      const c = l[0]!, pc = this.m.estante.ver(c.modelo, c.cor ?? null), mat = c.espera ? this.m.matEspera : pc.mapa ? this.m.comMapa(pc.mapa, this.unif.uSumir, this.nivel) : this.mPeca;
      const im = new THREE.InstancedMesh(pc.geo, mat, l.length); im.castShadow = !c.espera; im.receiveShadow = true; im.frustumCulled = false;
      this.grupos.set(k, { malha: im, ids: l.map((x) => x.id), material: mat }); this.coisas.add(im);
    });
    this.mexe = true;
  }
  usa(chave: string) { for (const k of this.grupos.keys()) if (k.startsWith(`${chave}|`)) return true; return false; }
  private m4 = new THREE.Matrix4(); private e = new THREE.Euler(); private q = new THREE.Quaternion(); private p = new THREE.Vector3(); private s = new THREE.Vector3();
  /** Um passo da animação. Devolve [mexeu, a sombra mudou]. */
  passo(dt: number, agora: number): [boolean, boolean] {
    let mexeu = false, sombra = false;
    const a = this.alvo, U = this.unif, antes = this.y + U.uSumir.value * 3 + U.uRecorte.value * 5 + U.uBaixo.value * 7 + this.unifTelhado.uSumir.value * 11;
    this.y = seguir(this.y, a.y, dt); U.uSumir.value = seguir(U.uSumir.value, a.sumir, dt, 9); U.uRecorte.value = seguir(U.uRecorte.value, a.recorte, dt); U.uBaixo.value = seguir(U.uBaixo.value, a.baixo, dt); this.unifTelhado.uSumir.value = seguir(this.unifTelhado.uSumir.value, a.telhado, dt, 9);
    if (Math.abs(this.y + U.uSumir.value * 3 + U.uRecorte.value * 5 + U.uBaixo.value * 7 + this.unifTelhado.uSumir.value * 11 - antes) > 1e-6) mexeu = sombra = true;
    this.grupo.position.y = this.y;
    const v = U.uSumir.value < 0.98; this.grupo.visible = v; this.tel.visible = !!this.tel.userData.tem && this.unifTelhado.uSumir.value < 0.98;
    this.est.castShadow = U.uSumir.value < 0.5; this.tel.castShadow = this.unifTelhado.uSumir.value < 0.5; this.coisas.visible = v;
    if (this.mexe) {
      let ainda = false;
      this.grupos.forEach((g) => {
        g.ids.forEach((id, i) => {
          const p = this.postos.get(id)!, ra = (p as Posto & { ra?: number }).ra ?? p.a, t = (agora - p.nasce) / 0.55, m = molaPouso(t);
          p.x = seguir(p.x, p.alvo.x, dt, 22); p.z = seguir(p.z, p.alvo.z, dt, 22); p.a = seguir(p.a, ra, dt, 16);
          if (t < 1 || p.x !== p.alvo.x || p.z !== p.alvo.z || p.a !== ra) ainda = true;
          const escondida = this.m.escondidas.has(id) ? 0 : 1;
          g.malha.setMatrixAt(i, this.m4.compose(this.p.set(p.x, 0.004, p.z), this.q.setFromEuler(this.e.set(0, p.a, 0)), this.s.set(m.xz * escondida, m.y * escondida, m.xz * escondida)));
        });
        g.malha.instanceMatrix.needsUpdate = true;
      });
      this.mexe = ainda; mexeu = sombra = true;
    }
    return [mexeu, sombra];
  }
  /** De noite a telha perde a cor do sol. */
  noite(n: number) { this.mTel.color.setRGB(1 - n * 0.45, 1 - n * 0.32, 1 - n * 0.12); }
  largar() { this.grupos.forEach((g) => g.malha.dispose()); [this.est, this.vid, this.tel].forEach((m) => m.geometry.dispose()); [this.mEst, this.mVid, this.mTel, this.mSom, this.mPeca].forEach((m) => m.dispose()); this.gente.largar(); }
}

export interface OpcoesMotor { qualidade?: Qualidade; calmo?: boolean; aoErro?: (motivo: "contexto") => void }

export class Motor {
  readonly unif = novosUniformes(); readonly camara = new Camara(); readonly estante: Estante;
  readonly escondidas = new Set<string>(); readonly matEspera: THREE.MeshStandardMaterial;
  private r: THREE.WebGLRenderer; private cena = new THREE.Scene(); private img: Imagem; private terreno: Terreno; private andares = new Map<number, Andar>();
  private sol = new THREE.DirectionalLight("#fff", 3); private hemi = new THREE.HemisphereLight("#fff", "#ccc", 1.2); private ceu: THREE.Mesh; private amb: Ambiente = ambienteDaHora(11);
  private estado: EstadoMundo | null = null; private quadro = 0; private antes = 0; private agora = 0; private sujo = true; private sombraSuja = true; private vivo = true; private tela: HTMLCanvasElement;
  private riscos = new THREE.Group(); private fant = new THREE.Group(); private fantMalha: THREE.Mesh | null = null; private fantChave = ""; private fantAlvo: Fantasma | null = null; private matF: THREE.MeshStandardMaterial; private po: Poeira;
  private carr: THREE.Mesh; private carrX = 1; private temCarrinha = false; private mapas = new Map<string, THREE.MeshStandardMaterial>(); private obs: ResizeObserver; private horaV = 11; private terrenoY = 0; private grelha: THREE.Mesh; private porIniciar = true;
  /** Chama-se depois de cada quadro: é onde as etiquetas em HTML seguem o 3D. */
  aoDesenhar: ((m: Motor) => void) | null = null;
  readonly qualidade: Qualidade;

  constructor(private caixa: HTMLElement, private op: OpcoesMotor = {}) {
    const toque = matchMedia("(pointer: coarse)").matches, menor = Math.min(screen.width, screen.height);
    this.qualidade = op.qualidade ?? (toque ? (menor < 600 ? "baixa" : "media") : "alta");
    this.r = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance", stencil: false });
    this.r.shadowMap.enabled = true; this.r.shadowMap.type = THREE.PCFSoftShadowMap; this.r.shadowMap.autoUpdate = false; this.r.toneMapping = THREE.NoToneMapping; this.r.info.autoReset = false;
    this.tela = this.r.domElement; Object.assign(this.tela.style, { display: "block", width: "100%", height: "100%", touchAction: "none", outline: "none" }); caixa.appendChild(this.tela);
    this.tela.addEventListener("webglcontextlost", this.perdeu);
    this.img = new Imagem(this.r, this.qualidade);
    this.estante = new Estante((k) => { this.andares.forEach((a) => { if (a.usa(k)) a.montar(); }); if (this.fantChave.startsWith(k)) { this.fantChave = ""; this.fantasma(this.fantAlvo); } this.sombraSuja = this.sujo = true; this.pedir(); });
    this.matEspera = new THREE.MeshStandardMaterial({ color: "#4462FF", transparent: true, opacity: 0.42, depthWrite: false, emissive: "#4462FF", emissiveIntensity: 0.35 });
    this.matF = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, emissive: "#2FA36B", emissiveIntensity: 0.3, transparent: true, opacity: 0.92 });
    // o céu: um degradê por trás de tudo, da cor da hora
    this.ceu = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ depthTest: false, depthWrite: false, uniforms: { a: { value: new THREE.Color() }, b: { value: new THREE.Color() } }, vertexShader: "varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 1., 1.); }", fragmentShader: "varying vec2 v; uniform vec3 a, b; void main(){ gl_FragColor = vec4(mix(b, a, smoothstep(.0, 1., v.y)), 1.); }" }));
    this.ceu.frustumCulled = false; this.ceu.renderOrder = -100; this.cena.add(this.ceu);
    const s = this.sol.shadow; s.mapSize.setScalar(this.qualidade === "alta" ? 4096 : this.qualidade === "media" ? 2048 : 1024); s.bias = -0.0004; s.normalBias = 0.035; s.radius = 3; this.sol.castShadow = true;
    this.cena.add(this.sol, this.sol.target, this.hemi);
    this.reflexos();
    this.terreno = new Terreno(this.unif); this.cena.add(this.terreno.grupo);
    this.carr = new THREE.Mesh(carrinha(), materialPeca(this.unif, { value: 0 })); this.carr.castShadow = this.carr.receiveShadow = true; this.carr.visible = false; this.terreno.grupo.parent!.add(this.carr);
    const gg = new THREE.PlaneGeometry(1, 1); gg.rotateX(-Math.PI / 2);
    this.grelha = new THREE.Mesh(gg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { f: { value: 0 } }, vertexShader: "varying vec2 p; void main(){ vec4 w = modelMatrix*vec4(position,1.); p = w.xz; gl_Position = projectionMatrix*viewMatrix*w; }", fragmentShader: "varying vec2 p; uniform float f; float l(vec2 q, float t, float w){ vec2 g = abs(fract(q/t+.5)-.5)*t; vec2 fw = fwidth(q); vec2 a = 1.-smoothstep(vec2(w)*.5, vec2(w)*.5+fw*1.2, g); return max(a.x,a.y); } void main(){ float a = max(l(p,.5,.008)*.22, l(p,1.,.014)*.5); gl_FragColor = vec4(.267,.384,1., a*f); }" }));
    this.grelha.renderOrder = 2; this.grelha.visible = false; this.cena.add(this.grelha, this.riscos, this.fant);
    this.po = new Poeira(); this.cena.add(this.po.malha);
    this.obs = new ResizeObserver(() => this.medir()); this.obs.observe(caixa); this.medir();
    document.addEventListener("visibilitychange", this.pedir);
  }
  private perdeu = (e: Event) => { e.preventDefault(); if (this.vivo) this.op.aoErro?.("contexto"); };
  private reflexos() {
    const c = new THREE.Scene(), g = new THREE.SphereGeometry(10, 24, 16), m = new THREE.ShaderMaterial({ side: THREE.BackSide, vertexShader: "varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }", fragmentShader: "varying vec3 d; void main(){ vec3 n = normalize(d); vec3 c = mix(vec3(.62,.55,.46), vec3(.86,.92,1.05), smoothstep(-.2,.5,n.y)); c += vec3(1.4,1.25,1.)*smoothstep(.9,.97,dot(n, normalize(vec3(.5,.7,.4)))); gl_FragColor = vec4(c,1.); }" });
    c.add(new THREE.Mesh(g, m)); const p = new THREE.PMREMGenerator(this.r), t = p.fromScene(c, 0.02); this.cena.environment = t.texture; this.cena.environmentIntensity = 0.28; g.dispose(); m.dispose(); p.dispose();
  }
  comMapa(t: THREE.Texture, sumir: { value: number }, nivel: number): THREE.MeshStandardMaterial {
    const k = `${t.uuid}|${nivel}`; let m = this.mapas.get(k);
    if (!m) { m = materialPeca(this.unif, sumir); m.map = t; m.customProgramCacheKey = () => "maquete-peca-mapa"; this.mapas.set(k, m); }
    return m;
  }

  // ------------------------------------------------------------------------------------------------------------ o que há

  /** Atualiza o mundo. Só refaz o que mudou. */
  definir(e: EstadoMundo) {
    const a = this.estado, primeiro = this.porIniciar; this.estado = e;
    const pisos = [...e.construcao.pisos].sort((p, q) => p.nivel - q.nivel), terreo = Math.max(0, pisos.findIndex((p) => p.nivel >= 0)), escolhido = Math.max(0, pisos.findIndex((p) => p.nivel === e.nivel));
    const vistos = new Set<number>(), idx = (n: number) => pisos.findIndex((p) => p.nivel === n);
    pisos.forEach((p, i) => {
      vistos.add(p.nivel);
      let an = this.andares.get(p.nivel);
      const novo = !an;
      if (!an) { an = new Andar(p.nivel, this); this.andares.set(p.nivel, an); this.cena.add(an.grupo); }
      const abaixo = pisos[i - 1], cima = pisos[i + 1];
      const chave = [p.salas, p.paredes, p.aberturas, p.ligacoes, abaixo?.ligacoes, cima?.salas, e.construcao.fachada, e.construcao.telhado].map(ref).join("|") + tapadas(p);
      if (chave !== an.chaveEst) { an.chaveEst = chave; an.refazer(e.construcao, p, i === terreo); this.sombraSuja = true; }
      an.piso = p; an.porCoisas(e.coisas.get(p.nivel) ?? [], this.agora, !primeiro && !novo && a?.nivel === e.nivel && p.nivel === e.nivel);
      // onde fica e como se vê
      const t = an.alvo, camadas = e.vista === "camadas";
      t.y = (i - terreo) * ANDAR + (camadas ? (i - terreo) * 2.6 : 0); t.sumir = 0; t.recorte = 0; t.telhado = 0; t.baixo = e.paredes === "baixas" ? 0.18 : 0.62;
      if (e.vista === "piso") { if (i > escolhido) { t.sumir = 1; t.y += 2.4; t.telhado = 1; } else if (i === escolhido) { t.recorte = e.paredes === "altas" ? 0 : 1; t.telhado = 1; } }
      if (camadas) { t.recorte = 1; t.telhado = 1; }
      if (e.paredes === "baixas" && i === escolhido && e.vista === "piso") an.unif.uBaixo.value = Math.min(an.unif.uBaixo.value, 0.62);
      if (novo) { an.y = t.y + (primeiro ? 0 : 3); if (primeiro) { an.unif.uSumir.value = t.sumir; an.unif.uRecorte.value = t.recorte; an.unif.uBaixo.value = t.baixo; an.unifTelhado.uSumir.value = t.telhado; } }
      // as pessoas: só se veem (e só andam) nos andares abertos. Ao passar do edifício aberto para um andar são as mesmas, no mesmo
      // sítio: a vida do andar guarda-se, e só se revê se a planta ou o número de pessoas mudarem.
      const dentro = (e.vista === "piso" && i === escolhido) || camadas, quantas = lotacao(p, e.ocupacao);
      const kv = `${[p.salas, p.paredes, p.aberturas, p.objetos, p.ligacoes].map(ref).join("|")}|${(e.ocupantes.get(p.nivel) ?? []).map((o) => `${o.id}${o.x},${o.z},${o.larg}`).join(";")}|${quantas}`;
      if (dentro !== an.dentro || (dentro && kv !== an.chaveVida)) {
        const andar = an; this.vidaPorFazer.set(p.nivel, () => {
          andar.dentro = dentro; andar.gente.grupo.visible = dentro;
          if (!dentro || kv === andar.chaveVida) return;
          andar.chaveVida = kv;
          if (andar.vida) andar.vida.rever(p, e.ocupantes.get(p.nivel) ?? [], quantas, this.op.calmo);
          else if (quantas + this.tecnicos.length > 0) andar.vida = new Vida(p, e.ocupantes.get(p.nivel) ?? [], quantas, idx(p.nivel) + 3);
          this.porTecnicos();
        });
        // quem já lá estava aparece logo com o andar; as pessoas novas esperam que ele assente
        this.quandoVida = this.agora + (primeiro || an.vida ? 0 : 0.5);
      } else this.vidaPorFazer.delete(p.nivel);
    });
    this.andares.forEach((an, n) => { if (!vistos.has(n)) { this.cena.remove(an.grupo); an.largar(); this.andares.delete(n); this.sombraSuja = true; } });
    const t = pisos[terreo], ocup: Ret[] = t ? t.salas.map((s) => ({ x0: s.x, z0: s.z, x1: s.x + s.larg, z1: s.z + s.prof })) : [];
    const todos = pisos.flatMap((p) => [...p.salas.map((s) => ({ x0: s.x, z0: s.z, x1: s.x + s.larg, z1: s.z + s.prof })), ...p.paredes.map((w) => ({ x0: Math.min(w.x1, w.x2), z0: Math.min(w.z1, w.z2), x1: Math.max(w.x1, w.x2), z1: Math.max(w.z1, w.z2) })), ...(p.ligacoes ?? []).map(pegadaDaLigacao)]);
    this.caixaEd = todos.length ? { x0: Math.min(...todos.map((r) => r.x0)), z0: Math.min(...todos.map((r) => r.z0)), x1: Math.max(...todos.map((r) => r.x1)), z1: Math.max(...todos.map((r) => r.z1)) } : null;
    const l = loteDe(this.caixaEd);
    const foraDoChao = (e.coisas.get(t?.nivel ?? 0) ?? []).filter((c) => !ocup.some((o) => c.x > o.x0 && c.x < o.x1 && c.z > o.z0 && c.z < o.z1)).map((c) => ({ x0: c.x - 1, z0: c.z - 1, x1: c.x + 1, z1: c.z + 1 }));
    // os pisos de cima podem sair para fora do rés do chão: ali não nascem árvores, que furavam o soalho
    pisos.forEach((p) => { if (t && p.nivel > t.nivel) p.salas.forEach((q) => foraDoChao.push({ x0: q.x - 1.2, z0: q.z - 1.2, x1: q.x + q.larg + 1.2, z1: q.z + q.prof + 1.2 })); });
    const natal = e.tema === "natal" && !!t && !!this.caixaEd && t.nivel >= 0;
    if (natal && !this.natal) { this.natal = new Natal(); this.cena.add(this.natal.grupo); this.sombraSuja = true; } else if (!natal && this.natal) { this.natal.largar(); this.natal = null; this.sombraSuja = true; }
    if (this.natal && t && this.caixaEd) { this.natal.por(t, this.caixaEd); this.natal.nevar(e.vista === "fora" && !this.op.calmo); const s = sitioDaArvore(t, this.caixaEd); foraDoChao.push({ x0: s.x - 1.6, z0: s.z - 1.6, x1: s.x + 5, z1: s.z + 5 }); pisos.forEach((p) => { const an = this.andares.get(p.nivel); if (an) this.natal!.luzesDo(p, an.grupo).visible = an.alvo.recorte === 0 && an.alvo.sumir === 0; }); }
    if (this.terreno.definir(l, [...ocup, ...foraDoChao], e.semente)) this.sombraSuja = true;
    this.camara.definirCentro(l.cx, l.cz); this.camara.limites.raio = l.raio + 8; this.camara.limites.max = 60 + l.raio * 4;
    // as caves: a base da maquete desce para se ver lá dentro
    const nCaves = terreo; this.alvoTerreno = e.vista === "camadas" ? -nCaves * (ANDAR + 2.6) : e.vista === "piso" && escolhido < terreo ? (escolhido - terreo) * ANDAR : 0;
    if (primeiro) { this.terrenoY = this.alvoTerreno; this.horaV = e.hora; }
    this.nPisos = pisos.length; this.iTerreo = terreo; this.iEscolhido = escolhido; this.porIniciar = false;
    this.sujo = true; this.pedir();
  }
  private natal: Natal | null = null;
  private vidaPorFazer = new Map<number, () => void>(); private quandoVida = 0; private alvoTerreno = 0; private caixaEd: Ret | null = null; private nPisos = 1; private iTerreo = 0; private iEscolhido = 0;
  private tecnicos: readonly { id: string; nivel: number; x: number; z: number }[] = [];
  /** Os técnicos em serviço (com check-in): entram pela porta e a carrinha da BMG fica à porta. */
  definirTecnicos(t: readonly { id: string; nivel: number; x: number; z: number }[]) { const vinha = this.temCarrinha; this.tecnicos = t; this.temCarrinha = t.length > 0; if (this.temCarrinha && !vinha) this.carrX = 1; this.andares.forEach((a) => { if (t.some((q) => q.nivel === a.nivel) && !a.vida && a.piso && a.dentro) a.vida = new Vida(a.piso, this.estado?.ocupantes.get(a.nivel) ?? [], 0); }); this.porTecnicos(); this.pedir(); }
  private porTecnicos() {
    this.andares.forEach((a) => {
      if (!a.vida || !a.piso) return;
      const meus = this.tecnicos.filter((t) => t.nivel === a.nivel);
      a.vida.tirarTecnicos(new Set(meus.map((t) => t.id)));
      for (const t of meus) { const porta = a.piso.aberturas.filter((b) => b.tipo === "porta").sort((p, q) => q.z - p.z)[0]; a.vida.tecnico(t.id, t, porta ? { x: porta.x, z: porta.z } : null); }
      a.gente.escrever(a.vida.pessoas);
    });
  }
  /** Onde está uma pessoa agora (para a etiqueta do técnico a seguir). */
  pessoa(id: string): { nivel: number; x: number; z: number } | null { for (const a of this.andares.values()) { const p = a.vida?.pessoas.find((q) => q.id === id); if (p) return { nivel: a.nivel, x: p.x, z: p.z }; } return null; }

  // ------------------------------------------------------------------------------------------------------------ a mão

  esconder(ids: readonly string[]) { this.escondidas.clear(); ids.forEach((i) => this.escondidas.add(i)); this.andares.forEach((a) => { a.mexe = true; }); this.pedir(); }
  /** O que está na mão: segue o dedo com peso, inclina-se ao andar e fica verde ou vermelho. */
  fantasma(f: Fantasma | null) {
    this.fantAlvo = f;
    if (!f) { if (this.fantMalha) { this.fant.remove(this.fantMalha); this.fantMalha = null; this.fantChave = ""; } this.pedir(); return; }
    const k = Estante.chave(f.modelo, f.cor);
    if (k !== this.fantChave || !this.fantMalha) {
      const p = this.estante.ver(f.modelo, f.cor ?? null); if (this.fantMalha) this.fant.remove(this.fantMalha); else { this.fant.position.set(f.x, this.yDo() + 0.7, f.z); this.fant.rotation.set(0, (-f.rot * Math.PI) / 180, 0); }
      this.matF.map = p.mapa; this.matF.needsUpdate = true; this.fantMalha = new THREE.Mesh(p.geo, this.matF); this.fantMalha.renderOrder = 6; this.fant.add(this.fantMalha); this.fantChave = k;
    }
    this.matF.emissive.set(f.cabe ? "#2FA36B" : "#E0264F"); this.matF.emissiveIntensity = f.cabe ? 0.22 : 0.6;
    this.pedir();
  }
  private yDo() { return (this.iEscolhido - this.iTerreo) * ANDAR; }
  /** Pó a sair de baixo do que pousou. */
  poeira(x: number, z: number, larg = 0.6, prof = 0.6, cor = "#E9DFCC") { if (!this.op.calmo) this.po.soltar(x, this.yDo(), z, larg, prof, cor); this.pedir(); }
  festejar(x: number, z: number) { if (!this.op.calmo) this.po.papelinhos(x, this.yDo() + 1.2, z); this.pedir(); }

  verGrelha(v: boolean) { this.alvoGrelha = v ? 1 : 0; this.pedir(); }
  private alvoGrelha = 0; private matR = new Map<string, THREE.Material>();
  /** Os riscos no chão do andar escolhido. */
  riscar(l: readonly Risco[]) {
    this.riscos.children.forEach((o) => { o.traverse((m) => { if (m instanceof THREE.Mesh) m.geometry.dispose(); }); }); this.riscos.clear();
    const mat = (cor: keyof typeof COR_RISCO, op: number) => { const k = `${cor}${op}`; let m = this.matR.get(k); if (!m) this.matR.set(k, (m = new THREE.MeshBasicMaterial({ color: COR_RISCO[cor], transparent: true, opacity: op, depthWrite: false, depthTest: op > 0.6 ? false : true, side: THREE.DoubleSide }))); return m; };
    for (const r of l) {
      const x0 = Math.min(r.x0, r.x1), x1 = Math.max(r.x0, r.x1), z0 = Math.min(r.z0, r.z1), z1 = Math.max(r.z0, r.z1), g = new THREE.Group(), e = 0.05;
      const barra = (a0: number, b0: number, a1: number, b1: number, y: number, op: number, alt = 0.012) => { const m = new THREE.Mesh(new THREE.BoxGeometry(Math.max(e, a1 - a0), alt, Math.max(e, b1 - b0)), mat(r.cor, op)); m.position.set((a0 + a1) / 2, y + alt / 2, (b0 + b1) / 2); m.renderOrder = 8; g.add(m); };
      if (r.cheio && x1 - x0 > 0.01 && z1 - z0 > 0.01) barra(x0, z0, x1, z1, 0.02, r.cheio);
      const f = e / 2; barra(x0 - f, z0 - f, x1 + f, z0 + f, 0.035, 0.95); barra(x0 - f, z1 - f, x1 + f, z1 + f, 0.035, 0.95); barra(x0 - f, z0, x0 + f, z1, 0.035, 0.95); barra(x1 - f, z0, x1 + f, z1, 0.035, 0.95);
      if (r.muro) { const w = 0.1; for (const q of x1 - x0 < 0.02 || z1 - z0 < 0.02 ? [[x0, z0, x1, z1]] : [[x0, z0, x1, z0], [x0, z1, x1, z1], [x0, z0, x0, z1], [x1, z0, x1, z1]]) barra(q[0]! - w / 2, q[1]! - w / 2, q[2]! + w / 2, q[3]! + w / 2, 0.03, 0.3, r.muro); }
      if (r.cotas) {
        // cotas, como num desenho de arquiteto
        const d = 0.55, t = 0.12;
        if (x1 - x0 > 0.3) { barra(x0, z1 + d - 0.015, x1, z1 + d + 0.015, 0.03, 0.9); for (const x of [x0, x1]) barra(x - 0.02, z1 + d - t, x + 0.02, z1 + d + t, 0.03, 0.9); }
        if (z1 - z0 > 0.3) { barra(x1 + d - 0.015, z0, x1 + d + 0.015, z1, 0.03, 0.9); for (const z of [z0, z1]) barra(x1 + d - t, z - 0.02, x1 + d + t, z + 0.02, 0.03, 0.9); }
      }
      g.position.y = r.y ?? 0; this.riscos.add(g);
    }
    this.pedir();
  }

  // ------------------------------------------------------------------------------------------------------------ olhar e tocar

  private rc = new THREE.Raycaster(); private v2 = new THREE.Vector2(); private v3 = new THREE.Vector3();
  /** O raio de um ponto do ecrã, com y = 0 no chão do andar escolhido (é como as regras o querem). */
  raio(cx: number, cy: number, y = this.yDo()): Raio {
    const b = this.tela.getBoundingClientRect(); this.v2.set(((cx - b.left) / b.width) * 2 - 1, -((cy - b.top) / b.height) * 2 + 1); this.rc.setFromCamera(this.v2, this.camara.cam);
    const o = this.rc.ray.origin, d = this.rc.ray.direction; return { ox: o.x, oy: o.y - y, oz: o.z, dx: d.x, dy: d.y, dz: d.z };
  }
  noChao(cx: number, cy: number, y = this.yDo()): Ponto | null { const r = this.raio(cx, cy, y); if (r.dy > -0.02) return null; const t = -r.oy / r.dy; return { x: r.ox + r.dx * t, z: r.oz + r.dz * t }; }
  /** O andar em que se tocou, visto de fora. */
  andarNoRaio(cx: number, cy: number): number | null {
    let melhor: number | null = null, d = Infinity;
    this.andares.forEach((a) => { if (!a.piso || !a.grupo.visible) return; const r = this.raio(cx, cy, a.y); for (const s of a.piso.salas) { const t = caixaNoRaio(r, s.x, 0, s.z, s.x + s.larg, s.aberta ? 0.05 : 2.8, s.z + s.prof); if (t != null && t < d) { d = t; melhor = a.nivel; } } });
    return melhor;
  }
  /** Onde um ponto do edifício aparece na caixa (pixels). null = atrás da câmara ou andar escondido. */
  noEcra(nivel: number, x: number, y: number, z: number): { x: number; y: number; perto: number } | null {
    const a = this.andares.get(nivel); if (!a || a.unif.uSumir.value > 0.4) return null;
    this.v3.set(x, y + a.y, z).project(this.camara.cam); if (this.v3.z > 1) return null;
    return { x: ((this.v3.x + 1) / 2) * this.larg, y: ((1 - this.v3.y) / 2) * this.alt, perto: this.v3.z };
  }
  private larg = 1; private alt = 1;
  /** Volta a desenhar mesmo que nada mexa (mudaram as etiquetas). */
  redesenhar() { this.sujo = true; this.pedir(); }
  get tamanho() { return { w: this.larg, h: this.alt }; }
  get elemento() { return this.tela; }
  /** O chão do piso à vista: pode ser bem mais pequeno do que o edifício todo. Uma sala só não enche o ecrã. */
  private caixaDoPiso(): Ret | null {
    const l = this.estado?.construcao.pisos.find((p) => p.nivel === this.estado!.nivel)?.salas; if (!l?.length) return null;
    const b = { x0: Math.min(...l.map((s) => s.x)), z0: Math.min(...l.map((s) => s.z)), x1: Math.max(...l.map((s) => s.x + s.larg)), z1: Math.max(...l.map((s) => s.z + s.prof)) }, fx = Math.max(0, 7 - (b.x1 - b.x0)) / 2, fz = Math.max(0, 7 - (b.z1 - b.z0)) / 2;
    return { x0: b.x0 - fx, z0: b.z0 - fz, x1: b.x1 + fx, z1: b.z1 + fz };
  }
  private enquadrado: Ret | null = null;
  /** Enquadra o que está escolhido. */
  enquadrar(p: { az?: number; el?: number; ja?: boolean; zona?: Ret | null } = {}) {
    const e = this.estado, chao = e?.vista === "piso" ? this.caixaDoPiso() : null, b = p.zona ?? chao ?? this.caixaEd ?? { x0: 0, z0: 0, x1: 12, z1: 8 }; if (!e) return; this.enquadrado = chao;
    const w = b.x1 - b.x0, d = b.z1 - b.z0, camadas = e.vista === "camadas", passo = ANDAR + (camadas ? 2.6 : 0), acima = this.nPisos - this.iTerreo;
    const el = p.el ?? (e.vista === "piso" ? 0.86 : camadas ? 0.5 : 0.52), y0 = camadas ? -this.iTerreo * passo : 0, H = e.vista === "piso" ? 1.6 : (camadas ? this.nPisos : acima) * passo + (camadas ? 0 : 1.6);
    const y = e.vista === "piso" ? this.yDo() + 0.4 : y0 + H * (camadas ? 0.5 : 0.42), m = p.zona ? 1.5 : e.vista === "fora" ? 5 : 2;
    const dist = this.camara.paraCaber(w + m, d + m, H, el, p.az);
    this.camara.limites.max = Math.max(160, dist * 1.15); // um prédio alto precisa de mais distância
    this.camara.ir({ x: (b.x0 + b.x1) / 2, z: (b.z0 + b.z1) / 2, y, el, az: p.az, dist }, p.ja); this.pedir();
  }

  /** Mudou o andar mas não a vista: a câmara sobe ou desce com a cabina, sem perder o sítio para onde olhava. Se o chão novo é
   *  de outro tamanho ou fica noutro sítio, enquadra-o. */
  acompanharAndar() {
    const n = this.caixaDoPiso(), a = this.enquadrado;
    if (n && a) { const maior = (q: Ret) => Math.max(q.x1 - q.x0, q.z1 - q.z0), k = maior(n) / maior(a), d = Math.hypot(n.x0 + n.x1 - a.x0 - a.x1, n.z0 + n.z1 - a.z0 - a.z1) / 2; if (k > 1.25 || k < 0.8 || d > 2.5) { this.enquadrar(); return; } }
    this.camara.ir({ y: this.yDo() + 0.4 }); this.pedir(); }

  // ------------------------------------------------------------------------------------------------------------ o quadro

  private medir() {
    const w = Math.max(1, this.caixa.clientWidth), h = Math.max(1, this.caixa.clientHeight), max = this.qualidade === "alta" ? 2 : this.qualidade === "media" ? 1.6 : 1.5;
    this.larg = w; this.alt = h; this.dpr = Math.min(devicePixelRatio || 1, max) * this.escala; this.r.setPixelRatio(this.dpr); this.r.setSize(w, h, false); Object.assign(this.tela.style, { width: "100%", height: "100%" });
    this.img.medida(Math.round(w * this.dpr), Math.round(h * this.dpr)); this.camara.medida(w, h); this.sujo = true; this.pedir();
  }
  private dpr = 1; private escala = 1; private lentos = 0; private rapidos = 0; private ultimo = 0;
  pedir = () => { if (this.vivo && !this.quadro && !document.hidden) this.quadro = requestAnimationFrame(this.passo); };
  private passo = (t: number) => {
    this.quadro = 0; if (!this.vivo) return;
    // escondido noutra vista da ficha: descansa até voltar a ter tamanho (medir pede o quadro seguinte)
    if (this.larg < 2) { this.antes = 0; return; }
    const bruto = this.antes ? (t - this.antes) / 1000 : 0.016, dt = Math.min(0.05, bruto || 0.016); this.antes = t; this.agora += dt;
    let mexe = this.sujo; this.sujo = false;
    const e = this.estado;
    if (e) { let d = (e.hora - this.horaV) % 24; if (d > 12) d -= 24; if (d < -12) d += 24; if (Math.abs(d) > 0.01) { this.horaV += d * (1 - Math.exp(-dt * 3)); mexe = this.sombraSuja = true; } }
    if (this.camara.passo(dt)) { mexe = true; const d = this.camara.direcao; if (Math.abs(d.x - this.unif.uDir.value.x) + Math.abs(d.z - this.unif.uDir.value.y) > 0.004) { this.unif.uDir.value.set(d.x, d.z); if (e?.vista !== "fora") this.sombraSuja = true; } }
    if (this.vidaPorFazer.size && this.agora >= this.quandoVida) { this.vidaPorFazer.forEach((f) => f()); this.vidaPorFazer.clear(); mexe = true; }
    let gente = !!this.natal && e?.vista === "fora" && !this.op.calmo;
    if (this.natal) { this.natal.grupo.position.y = this.terrenoY; this.natal.mNeve.uniforms.t!.value = this.agora; this.natal.mNeve.uniforms.k!.value = this.dpr * (this.alt / 800); }
    this.andares.forEach((a) => { const [m, s] = a.passo(dt, this.agora); mexe ||= m; this.sombraSuja ||= s; if (a.vida && a.dentro && a.vida.pessoas.length && a.grupo.visible && !this.op.calmo) { a.vida.passo(dt); a.gente.escrever(a.vida.pessoas); gente = true; } });
    const ty = seguir(this.terrenoY, this.alvoTerreno, dt); if (ty !== this.terrenoY) { this.terrenoY = ty; mexe = this.sombraSuja = true; } this.terreno.grupo.position.y = ty;
    // a carrinha chega pela rua e estaciona
    const cx = seguir(this.carrX, this.temCarrinha ? 0 : -1, dt, 1.6); this.carr.visible = this.temCarrinha || this.carrX > -0.97; if (cx !== this.carrX) { this.carrX = cx; mexe = this.sombraSuja = true; }
    this.carr.position.set(this.terreno.rua.x1 - 4 + cx * 26, ty - 0.23, this.terreno.rua.z - 0.35); this.carr.rotation.y = Math.PI;
    const g = this.grelha.material as THREE.ShaderMaterial, gf = seguir(g.uniforms.f!.value as number, this.alvoGrelha, dt, 8); if (gf !== g.uniforms.f!.value) { g.uniforms.f!.value = gf; mexe = true; } this.grelha.visible = gf > 0.01; this.grelha.position.set(this.camara.q.alvo.x, this.yDo() + 0.012, this.camara.q.alvo.z); this.grelha.scale.setScalar(70);
    this.riscos.position.y = this.yDo();
    if (this.fantAlvo && this.fantMalha) {
      const f = this.fantAlvo, p = this.fant.position, vx = f.x - p.x, vz = f.z - p.z, ra = (-f.rot * Math.PI) / 180; let da = ra - this.fant.rotation.y; da = ((((da + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
      const k = 1 - Math.exp(-dt * 20), y = this.yDo() + 0.16 + Math.sin(this.agora * 4) * 0.025; p.x += vx * k; p.z += vz * k; p.y += (y - p.y) * k; this.fant.rotation.y += da * (1 - Math.exp(-dt * 17));
      const inc = (v: number) => THREE.MathUtils.clamp(v * 0.35, -0.22, 0.22), c = Math.cos(this.fant.rotation.y), s = Math.sin(this.fant.rotation.y); this.fantMalha.rotation.x = seguir(this.fantMalha.rotation.x, inc(vz * c + vx * s), dt, 14); this.fantMalha.rotation.z = seguir(this.fantMalha.rotation.z, -inc(vx * c - vz * s), dt, 14); mexe = true;
    }
    if (this.po.passo(dt)) mexe = true;
    if (this.matEspera.userData.usa !== false && e && [...e.coisas.values()].some((l) => l.some((c) => c.espera))) { this.matEspera.opacity = 0.38 + Math.sin(this.agora * 3) * 0.14; mexe = true; }
    // com o mundo parado, a vida corre a 30 quadros por segundo e o resto descansa
    if (mexe || (gente && t - this.ultimo > 30)) { this.desenhar(); if (mexe) this.medirRitmo(bruto); this.ultimo = t; }
    if (mexe || gente || this.vidaPorFazer.size) this.pedir(); else this.antes = 0;
  };
  /** Se o aparelho não acompanha, desenha-se com menos pontos (até metade) antes de perder a fluidez. */
  private medirRitmo(dt: number) {
    if (dt > 0.2) return;
    if (dt > 0.03) { this.lentos++; this.rapidos = 0; } else { this.rapidos++; if (this.rapidos > 20) this.lentos = 0; }
    if (this.lentos > 24 && this.escala > 0.55) { this.escala *= 0.85; this.lentos = 0; this.medir(); }
  }
  private desenhar() {
    const a = (this.amb = ambienteDaHora(this.horaV)), b = this.caixaEd ?? { x0: 0, z0: 0, x1: 12, z1: 8 }, cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2;
    this.unif.uNoite.value = a.noite; this.terreno.noite(a.noite); this.andares.forEach((x) => x.noite(a.noite)); this.unif.uTempo.value = this.agora; this.sol.color.copy(a.sol); this.sol.intensity = a.solForca; this.hemi.color.copy(a.ceu); this.hemi.groundColor.copy(a.chao); this.hemi.intensity = a.hemi * 1.05; this.cena.environmentIntensity = 0.3 - a.noite * 0.18;
    const u = (this.ceu.material as THREE.ShaderMaterial).uniforms; (u.a!.value as THREE.Color).copy(a.fundoCima); (u.b!.value as THREE.Color).copy(a.fundoBaixo);
    if (this.sombraSuja) {
      const R = Math.max(b.x1 - b.x0, b.z1 - b.z0) / 2 + 17 + this.nPisos * 1.5, s = this.sol.shadow.camera; this.sol.target.position.set(cx, 0, cz); this.sol.position.copy(a.dir).multiplyScalar(120).add(this.sol.target.position); this.sol.target.updateMatrixWorld();
      s.left = s.bottom = -R; s.right = s.top = R; s.near = 20; s.far = 240; s.updateProjectionMatrix(); this.r.shadowMap.needsUpdate = true; this.sombraSuja = false;
    }
    this.r.info.reset(); this.img.desenhar(this.cena, this.camara.cam, a.exposicao, a.noite); this.aoDesenhar?.(this);
  }
  get contas() { const i = this.r.info; return { desenhos: i.render.calls, triangulos: i.render.triangles, dpr: this.dpr, aEspera: this.estante.aEspera, qualidade: this.qualidade }; }

  /** Uma fotografia do que se vê, a `k` vezes os pontos do ecrã. */
  foto(k = 2): HTMLCanvasElement {
    const w = Math.round(this.larg * k), h = Math.round(this.alt * k), f = Math.min(1, 4096 / Math.max(w, h)), c = document.createElement("canvas"); c.width = Math.round(w * f); c.height = Math.round(h * f);
    this.r.setPixelRatio(1); this.r.setSize(c.width, c.height, false); this.img.medida(c.width, c.height); this.desenhar(); c.getContext("2d")!.drawImage(this.tela, 0, 0); this.medir(); this.desenhar(); return c;
  }
  largar() {
    this.vivo = false; cancelAnimationFrame(this.quadro); this.obs.disconnect(); document.removeEventListener("visibilitychange", this.pedir); this.tela.removeEventListener("webglcontextlost", this.perdeu);
    this.andares.forEach((a) => a.largar()); this.terreno.largar(); this.natal?.largar(); this.estante.largar(); this.img.largar(); this.po.largar(); this.mapas.forEach((m) => m.dispose()); this.matR.forEach((m) => m.dispose()); this.matF.dispose(); this.matEspera.dispose(); this.cena.environment?.dispose(); this.carr.geometry.dispose(); this.r.dispose(); this.r.forceContextLoss(); this.tela.remove();
  }
}

/** Uma marca por referência: diz se um pedaço da planta mudou sem o percorrer. */
const marcas = new WeakMap<object, number>(); let nMarca = 0;
/** As divisórias que fazem de parede: se uma mudar de sítio, a parede por trás dela refaz-se. */
const postas = new WeakMap<object, string>();
const tapadas = (p: PisoC): string => { let s = postas.get(p.objetos); if (s == null) postas.set(p.objetos, (s = JSON.stringify(paredesTapadas(p)))); return s; };
const ref = (o: unknown): string => { if (o == null || typeof o !== "object") return String(o); let n = marcas.get(o); if (!n) marcas.set(o, (n = ++nMarca)); return `#${n}`; };

export function caixaNoRaio(r: Raio, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): number | null {
  let a = 0, b = Infinity;
  for (const [o, d, p, q] of [[r.ox, r.dx, x0, x1], [r.oy, r.dy, y0, y1], [r.oz, r.dz, z0, z1]] as const) { if (Math.abs(d) < 1e-9) { if (o < p || o > q) return null; continue; } const t = (p - o) / d, u = (q - o) / d; a = Math.max(a, Math.min(t, u)); b = Math.min(b, Math.max(t, u)); if (a > b) return null; }
  return a;
}

/** Pó e papelinhos: bolinhas que nascem, abrem e desaparecem. */
class Poeira {
  readonly malha: THREE.InstancedMesh; private g: { x: number; y: number; z: number; vx: number; vy: number; vz: number; t: number; dur: number; s: number; papel: boolean; gira: number }[] = []; private n = 0;
  constructor() { const geo = new THREE.IcosahedronGeometry(0.5, 1); this.malha = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.85 }), 160); this.malha.count = 0; this.malha.frustumCulled = false; this.malha.renderOrder = 7; this.malha.setColorAt(0, new THREE.Color("#fff")); }
  private mete(p: Omit<Poeira["g"][number], "t">, cor: string) { const i = this.n++ % 160; this.g[i] = { ...p, t: 0 }; this.malha.setColorAt(i, new THREE.Color(cor)); this.malha.instanceColor!.needsUpdate = true; }
  soltar(x: number, y: number, z: number, l: number, p: number, cor: string) { for (let i = 0; i < 14; i++) { const a = (i / 14) * 6.28, c = Math.cos(a), s = Math.sin(a); this.mete({ x: x + (c * l) / 2, y: y + 0.06, z: z + (s * p) / 2, vx: c * 1.1, vy: 0.35 + Math.random() * 0.3, vz: s * 1.1, dur: 0.5 + Math.random() * 0.25, s: 0.1 + Math.random() * 0.1, papel: false, gira: 0 }, cor); } }
  papelinhos(x: number, y: number, z: number) { const c = ["#4462FF", "#F2C230", "#C4224A", "#5E9C5A", "#F5F0E8"]; for (let i = 0; i < 60; i++) { const a = Math.random() * 6.28, v = 1 + Math.random() * 2.4; this.mete({ x, y, z, vx: Math.cos(a) * v, vy: 3 + Math.random() * 3, vz: Math.sin(a) * v, dur: 1.5 + Math.random() * 0.7, s: 0.09, papel: true, gira: Math.random() * 6 }, c[i % 5]!); } }
  private o = new THREE.Object3D();
  passo(dt: number): boolean {
    let vivas = 0;
    this.g.forEach((p, i) => { p.t += dt; const k = p.t / p.dur, o = this.o; if (k >= 1) o.scale.setScalar(0); else { vivas++; const f = p.papel ? 0.985 : 0.93; p.vx *= f; p.vz *= f; p.vy = p.papel ? p.vy - dt * 6.5 : p.vy * 0.95; p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt; o.position.set(p.x, p.y, p.z); if (p.papel) { p.gira += dt * 9; o.rotation.set(p.gira, p.gira * 0.7, 0); o.scale.set(p.s, p.s * 0.2, p.s * 1.4).multiplyScalar(1 - k * k); } else { o.rotation.set(0, 0, 0); o.scale.setScalar(p.s * (0.6 + k * 1.6) * (1 - k * k)); } } o.updateMatrix(); this.malha.setMatrixAt(i, o.matrix); });
    this.malha.count = vivas ? this.g.length : 0; this.malha.instanceMatrix.needsUpdate = true; return vivas > 0;
  }
  largar() { this.malha.geometry.dispose(); (this.malha.material as THREE.Material).dispose(); this.malha.dispose(); }
}
