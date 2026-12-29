// A entrada da Olyvia, o motor: um planeta pequeno que rola debaixo da ovelha enquanto o dia passa, e a casa dela à noite (o login).
// Não usa React: o PalcoEntrada diz-lhe onde se está e o que se passa no formulário, e ele trata do movimento.
import * as THREE from "three";
import type { EstadoPalco, Reacao } from "../palco";
import { Ceu } from "./ceu";
import { bola } from "./formas";
import { materialBarro, novosUniformes } from "./materiais";
import { Ovelha } from "./ovelha";
import { horaDoDia } from "./paleta";
import { FRENTE, PASSO, Planeta, RAIO } from "./planeta";

const FOV = 26, lim = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x)), rad = THREE.MathUtils.degToRad, suave = (x: number) => { const k = lim(x); return k * k * (3 - 2 * k); };
const seguir = (de: number, para: number, dt: number, r: number) => de + (para - de) * (1 - Math.exp(-dt * r));
interface Vista { y: number; alt: number; larg: number; elev: number; az: number; fx: number; fy: number }
const V = (y: number, alt: number, larg: number, elev: number, az: number, fx: number, fy: number): Vista => ({ y, alt, larg, elev, az, fx, fy });
/** O enquadramento em cada sítio: no ecrã largo a cena fica à direita do texto; no estreito, por cima ou por baixo dele. */
const LARGO = { planeta: V(2.25, 6.9, 7, 8, 0, 0.735, 0.52), paragem: V(4.0, 5.2, 4.4, 9, 0, 0.75, 0.56), casa: V(4.05, 3.7, 3.4, 5, 0, 0.77, 0.55) };
const ESTREITO = { planeta: V(1.6, 9.4, 6.3, 7, 0, 0.5, 0.72), paragem: V(4.0, 5, 3.4, 10, 0, 0.62, 0.33), casa: V(3.78, 4.7, 2.9, 4, 0, 0.56, 0.23) };
const mistura = (a: Vista, b: Vista, k: number): Vista => { const m = (x: number, y: number) => x + (y - x) * k; return V(m(a.y, b.y), m(a.alt, b.alt), m(a.larg, b.larg), m(a.elev, b.elev), m(a.az, b.az), m(a.fx, b.fx), m(a.fy, b.fy)); };
interface Nivel { px: number; erva: number; la: number; sombra: boolean }

export interface OpcoesMotor { /** Sem movimento: cada mudança é uma imagem parada. */ calmo: boolean; fraco: boolean; aoPronto?: () => void; aoErro?: () => void }
export class Motor {
  private r: THREE.WebGLRenderer; private cena = new THREE.Scene(); private cam = new THREE.PerspectiveCamera(FOV, 1, 0.5, 90); private u = novosUniformes(); private luz = new THREE.DirectionalLight("#ffffff", 1);
  private planeta: Planeta; private ceu: Ceu; private ovelha: Ovelha; private quadro = 0; private antes = 0; private t = 0; private largado = false; private obs: ResizeObserver;
  private e: EstadoPalco = { lugar: "casa", progresso: 0, gesto: "livre", olhar: null }; private volta = 0; private ang = 0; private vAng = 0; private hora = 0; private casa = 0; private longe = 1; private andado = 0; private primeira = true;
  private rato: { x: number; y: number } | null = null; private par = { x: 0, y: 0 }; private ultimaVez = 0; private sono = 1; private r0: Partial<Record<Reacao, number>> = {}; private certo = 0; private toque = 0; private pTopo = new THREE.Vector3(0, RAIO + 0.8, 0);
  private W = 1; private H = 1; private estreito = false; private bolinhas: THREE.InstancedMesh; private voam: { p: THREE.Vector3; v: THREE.Vector3; n: number; e: number }[] = []; private zes: THREE.Sprite[] = []; private lixo: { dispose(): void }[] = [];
  private niveis: Nivel[]; private nivel = 0; private medidas: number[] = []; /** Lento demais até no mínimo: fica uma imagem parada. */ private parado = false; private ray = new THREE.Raycaster(); private v = new THREE.Vector3(); private v2 = new THREE.Vector3(); private giro = 0;

  constructor(private casaEl: HTMLElement, private o: OpcoesMotor) {
    this.r = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: "high-performance", stencil: false });
    const px = window.devicePixelRatio || 1;
    this.niveis = o.fraco ? [{ px: Math.min(px, 1.5), erva: 9, la: 12, sombra: true }, { px: 1, erva: 6, la: 8, sombra: true }, { px: 0.75, erva: 4, la: 6, sombra: false }] : [{ px: Math.min(px, 1.75), erva: 15, la: 22, sombra: true }, { px: Math.min(px, 1.15), erva: 10, la: 15, sombra: true }, { px: 0.85, erva: 6, la: 9, sombra: true }, { px: 0.65, erva: 4, la: 6, sombra: false }];
    const n = this.niveis[0];
    this.r.outputColorSpace = THREE.SRGBColorSpace; this.r.toneMapping = THREE.NeutralToneMapping; this.r.toneMappingExposure = 1.06; this.r.shadowMap.enabled = true; this.r.shadowMap.type = THREE.PCFSoftShadowMap;
    const c = this.r.domElement; c.style.cssText = "display:block;width:100%;height:100%"; c.setAttribute("aria-hidden", "true"); casaEl.appendChild(c);
    c.addEventListener("webglcontextlost", this.perdeu);
    this.luz.castShadow = true; this.luz.shadow.mapSize.setScalar(o.fraco ? 1024 : 2048); const s = this.luz.shadow.camera; s.left = s.bottom = -3.3; s.right = s.top = 3.3; s.near = 1; s.far = 20; this.luz.shadow.bias = -0.0012; this.luz.shadow.normalBias = 0.03; this.luz.shadow.radius = 5; this.luz.target.position.set(0, RAIO, 0);
    this.ceu = new Ceu(this.u, { detalhe: o.fraco ? 6 : 9, poucas: o.fraco }); this.planeta = new Planeta(this.u, { camadas: n.erva, lados: o.fraco ? 28 : 40, detalheLa: o.fraco ? 14 : 20, camadasLa: n.la }); this.ovelha = new Ovelha(this.u, { camadas: n.la, detalhe: o.fraco ? 14 : 20 });
    this.cena.add(this.luz, this.luz.target, this.ceu.grupo, this.planeta.grupo, this.ovelha.raiz); 
    const dono = new THREE.Group(); dono.position.y = RAIO + 0.02; dono.scale.setScalar(1.22); dono.add(this.ovelha.raiz); this.cena.add(dono);
    const g = bola(3), mb = materialBarro(this.u, { semSombra: true, brilho: 0.2 }); this.lixo.push(g, mb); this.bolinhas = new THREE.InstancedMesh(g, mb, 30); this.bolinhas.frustumCulled = false; this.cena.add(this.bolinhas);
    const cores = ["#ffffff", "#ffb3c7", "#ffd98a", "#d9c2ff"].map((x) => new THREE.Color(x)); for (let i = 0; i < 30; i++) { this.voam.push({ p: new THREE.Vector3(0, -50, 0), v: new THREE.Vector3(), n: -9, e: 0 }); this.bolinhas.setColorAt(i, cores[i % 4]); }
    this.fazerZes(); this.obs = new ResizeObserver(() => this.medir()); this.obs.observe(casaEl); this.medir(); document.addEventListener("visibilitychange", this.visivel);
    // primeiro compila-se tudo (sem engasgos), depois mostra-se
    void this.r.compileAsync(this.cena, this.cam).catch(() => undefined).then(() => { if (this.largado) return; this.antes = performance.now(); this.passo(0); this.o.aoPronto?.(); this.ligar(); });
  }
  private fazerZes() {
    const c = document.createElement("canvas"); c.width = c.height = 96; const x = c.getContext("2d")!; x.font = "800 78px system-ui, sans-serif"; x.textAlign = "center"; x.textBaseline = "middle"; x.lineWidth = 14; x.lineJoin = "round"; x.strokeStyle = "#7c3aed"; x.strokeText("z", 48, 46); x.fillStyle = "#fff"; x.fillText("z", 48, 46);
    const tx = new THREE.CanvasTexture(c); this.lixo.push(tx); for (let i = 0; i < 3; i++) { const m = new THREE.SpriteMaterial({ map: tx, transparent: true, depthWrite: false }); this.lixo.push(m); const s = new THREE.Sprite(m); this.zes.push(s); this.cena.add(s); }
  }
  private get quieto() { return this.o.calmo || this.parado; }

  // ------------------------------------------------------------------------------------------------ o que a página diz
  definir(e: EstadoPalco) {
    if (e.lugar !== this.e.lugar && e.lugar === "entrada" && !this.primeira) this.volta += 360; // de casa, segue-se em frente: a volta completa-se
    if (e.progresso !== this.e.progresso || e.gesto !== this.e.gesto || e.lugar !== this.e.lugar) this.ultimaVez = this.t;
    this.e = e; if (this.quieto) this.imagem();
  }
  reagir(q: Reacao) { this.ultimaVez = this.t; this.r0[q] = this.t; if (q === "erro") delete this.r0.certo; if (q === "certo" || q === "salto") this.festa(q === "certo" ? 26 : 10); if (this.quieto) this.imagem(); }
  /** O rato (ou o dedo), em píxeis do ecrã. */
  ponteiro(x: number, y: number) { if (this.rato && Math.hypot(this.rato.x - x, this.rato.y - y) > 3) this.ultimaVez = this.t; this.rato = { x, y }; }
  /** Um toque no ecrã: na ovelha, salta; no planeta, nasce uma flor. Diz se acertou em alguma coisa. */
  tocar(x: number, y: number): boolean {
    this.raio(x, y); const o = this.ray.ray, alvo = new THREE.Vector3();
    if (o.intersectSphere(new THREE.Sphere(this.pTopo, 0.72), alvo)) { this.reagir("salto"); return true; }
    if (o.intersectSphere(new THREE.Sphere(new THREE.Vector3(), RAIO + 0.08), alvo)) { this.ultimaVez = this.t; this.planeta.nascer(this.planeta.grupo.worldToLocal(alvo.clone()), this.quieto ? this.t - 9 : this.t); this.festaEm(alvo, 4); if (this.quieto) this.imagem(); return true; }
    return false;
  }
  private raio(x: number, y: number) { const b = this.casaEl.getBoundingClientRect(); this.ray.setFromCamera(new THREE.Vector2(((x - b.left) / b.width) * 2 - 1, 1 - ((y - b.top) / b.height) * 2), this.cam); }
  private festa(n: number) { this.festaEm(this.v2.set(0, RAIO + 0.7, 0.1), n); }
  private festaEm(p: THREE.Vector3, n: number) { if (this.quieto) return; for (let i = 0; i < n; i++) { const b = this.voam.reduce((a, x) => (x.n < a.n ? x : a)); b.p.copy(p); b.n = this.t + i * 0.0001; b.e = 0.03 + Math.random() * 0.045; const a = Math.random() * 6.28; b.v.set(Math.cos(a) * (0.5 + Math.random() * 1.1), 1.6 + Math.random() * 1.5, Math.sin(a) * 0.9 + 0.3); } }

  // ------------------------------------------------------------------------------------------------ o relógio
  private perdeu = (ev: Event) => { ev.preventDefault(); this.o.aoErro?.(); };
  private visivel = () => { if (document.hidden) this.desligar(); else this.ligar(); };
  private ligar() { if (this.largado || this.quadro || document.hidden) return; if (this.quieto) { this.imagem(); return; } this.antes = performance.now(); this.quadro = requestAnimationFrame(this.rodar); }
  private desligar() { cancelAnimationFrame(this.quadro); this.quadro = 0; }
  private rodar = (agora: number) => {
    this.quadro = requestAnimationFrame(this.rodar); const real = (agora - this.antes) / 1000; this.antes = agora; const dt = Math.min(0.05, Math.max(0.001, real)); this.t += dt; this.passo(dt); this.avaliar(real * 1000);
  };
  /** Uma imagem parada, já no fim do movimento. */
  private imagem() { if (this.largado) return; this.t += 3; this.passo(-1); }
  /** Se está lento, baixa a qualidade; no mínimo e ainda muito lento, pára. */
  private avaliar(ms: number) {
    if (this.t < 0.6 || ms > 400) return; this.medidas.push(ms); if (this.medidas.length < 45) return;
    const m = [...this.medidas].sort((a, b) => a - b)[22]; this.medidas = []; const ultimo = this.nivel === this.niveis.length - 1;
    if (m > 24 && !ultimo) { this.nivel++; const n = this.niveis[this.nivel]; this.planeta.camadas(n.erva); this.ovelha.camadas(n.la); this.luz.castShadow = n.sombra; this.medir(); }
    else if (m > 75 && ultimo) { this.parado = true; this.desligar(); this.imagem(); }
  }
  get qualidade() { return { nivel: this.nivel, parado: this.parado, desenhos: this.r.info.render.calls, triangulos: this.r.info.render.triangles }; }
  private medir() {
    const w = Math.max(1, this.casaEl.clientWidth), h = Math.max(1, this.casaEl.clientHeight); this.W = w; this.H = h; this.estreito = w <= h || (w < 900 && w / h <= 1.25); this.r.setPixelRatio(this.niveis[this.nivel].px); this.r.setSize(w, h, false); this.cam.aspect = w / h; if (this.quieto && !this.primeira) this.imagem();
  }

  // ------------------------------------------------------------------------------------------------ uma imagem
  private passo(dt: number) {
    const salta = dt <= 0, d = salta ? 0 : dt, t = this.t, e = this.e, emCasa = e.lugar === "casa", p = this.ovelha.pose, seg = (a: number, b: number, k: number) => (salta ? b : seguir(a, b, d, k));
    const prog = this.quieto ? Math.round(e.progresso * 5) / 5 : e.progresso;
    // o planeta rola: mola sem ressalto, com velocidade máxima (a viagem até casa é um galope)
    const alvo = this.volta + (emCasa ? 5 * PASSO : prog * 5 * PASSO); let vel = 0;
    if (salta) { this.ang = alvo; this.vAng = 0; } else {
      const falta = alvo - this.ang, tempo = Math.abs(falta) > 90 || emCasa ? 0.5 : 0.22, om = 2 / tempo, x = om * d, ex = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x), max = 210 * tempo, dif = lim(-falta, -max, max), al = this.ang - dif, tmp = (this.vAng + om * dif) * d, antes = this.ang;
      this.vAng = (this.vAng - om * tmp) * ex; this.ang = al + (dif + tmp) * ex; vel = (rad(this.ang - antes) * RAIO) / d; this.andado += rad(this.ang - antes) * RAIO;
    }
    this.planeta.grupo.quaternion.setFromAxisAngle(this.v.set(-Math.sin(rad(25)), 0, -Math.cos(rad(25))), rad(this.ang));
    const horaAlvo = emCasa ? 1 : prog; this.hora = seg(this.hora, horaAlvo, Math.abs(horaAlvo - this.hora) > 0.4 ? 1.7 : 4.5); this.casa = seg(this.casa, emCasa ? 1 : 0, 1.9); this.longe = seg(this.longe, emCasa ? 0 : 1 - suave(prog / 0.2), emCasa ? 2.4 : 5);
    // reações
    const desde = (q: Reacao) => (this.r0[q] == null ? 99 : t - this.r0[q]!), erro = desde("erro"), certo = desde("certo"), pulo = desde("salto"), parada = this.quieto;
    this.certo = seg(this.certo, certo < 30 ? 1 : 0, 3.2);
    const arco = (x: number, dur: number) => (x < dur && !parada ? Math.sin((x / dur) * Math.PI) : 0), pega = (x: number, dur: number) => (x < dur && !parada ? Math.sin((x / dur) * Math.PI * 2) * (1 - x / dur) : 0);
    // a hora, a luz e o céu
    const h = horaDoDia(this.hora), u = this.u; u.uT.value = t; u.uSolDir.value.copy(h.dir); u.uSol.value.copy(h.sol); u.uCeu.value.copy(h.ceu); u.uChao.value.copy(h.chao); u.uOrla.value.copy(h.orla); u.uNevoa.value.copy(h.horizonte); u.uNoite.value = h.noite; u.uNuvem.value.copy(h.nuvem); u.uNuvemSombra.value.copy(h.nuvemSombra);
    this.luz.position.set(0, RAIO, 0).addScaledVector(h.dir, 10);
    const perto = [0, 1, 2, 3, 4, 5].map((k) => { const a = (((this.ang - k * PASSO) % 360) + 540) % 360 - 180; return suave(1.25 - Math.abs(a) / 48); });
    this.planeta.mexer({ t, dt: d, perto, noite: h.noite, certo: this.certo }); u.uLampPos.value.copy(this.planeta.lampada); u.uLampCor.value.set("#ffae5c").multiplyScalar(h.noite * (2.1 + this.certo * 1.6) * (1 + Math.sin(t * 7) * 0.03));
    this.ceu.mexer(t, h, this.r.getPixelRatio(), parada);
    // a câmara
    const q = this.estreito ? ESTREITO : LARGO, vista = mistura(mistura(q.paragem, q.planeta, suave(this.longe)), q.casa, suave(this.casa)), rx = this.rato && !parada ? (this.rato.x / this.W) * 2 - 1 : 0, ry = this.rato && !parada ? (this.rato.y / this.H) * 2 - 1 : 0;
    this.par.x = seg(this.par.x, rx, 3); this.par.y = seg(this.par.y, ry, 3);
    const alt = Math.max(vista.alt, vista.larg / (this.W / this.H)) * (1 - this.certo * 0.16), dist = alt / 2 / Math.tan(rad(FOV / 2)), az = rad(vista.az + this.par.x * 7), el = rad(vista.elev + this.par.y * 3.5 + Math.sin(t * 0.4) * 0.35);
    this.cam.position.set(Math.sin(az) * Math.cos(el) * dist, vista.y + Math.sin(el) * dist, Math.cos(az) * Math.cos(el) * dist); this.cam.lookAt(0, vista.y, 0); this.cam.setViewOffset(this.W, this.H, (0.5 - vista.fx) * this.W, (0.5 - vista.fy) * this.H, this.W, this.H); this.cam.updateMatrixWorld();
    // a ovelha
    p.vel = seg(p.vel, Math.min(6, Math.abs(vel) + (e.gesto === "corre" && !parada ? 1.5 : 0)), 9); p.andado = this.andado; if (e.gesto === "corre" && !parada) this.andado += d * 1.3;
    const anda = lim(p.vel / 0.7) * (e.gesto === "corre" ? 0.15 : 1), rumo = Math.atan2(FRENTE.x, FRENTE.z), paraQuem = THREE.MathUtils.lerp(THREE.MathUtils.lerp(-0.62, -0.82, this.longe), this.estreito ? -0.1 : -0.34, this.casa); this.giro = seg(this.giro, THREE.MathUtils.lerp(paraQuem, vel < -0.4 ? rumo + Math.PI : rumo, anda), 7);
    const rodopio = certo < 0.85 && !parada ? suave(certo / 0.85) * Math.PI * 2 : 0; this.ovelha.raiz.rotation.y = this.giro + rodopio;
    // dorme na entrada até alguém chegar; sem ninguém por perto, volta a adormecer
    const acordada = emCasa || prog > 0.02 || (t > 2.6 && t - this.ultimaVez < 16); this.sono = seg(this.sono, acordada ? 0 : 1, acordada ? 3.4 : 1.1); p.sono = this.sono;
    const tapa = e.gesto === "tapa" || e.gesto === "espreita"; p.tapaE = seg(p.tapaE, tapa ? 1 : 0, 11); p.tapaD = seg(p.tapaD, e.gesto === "tapa" ? 1 : 0, 11); p.tombo = seg(p.tombo, e.gesto === "pensa" ? 0.3 : e.gesto === "espreita" ? -0.12 : 0, 5);
    p.nao = erro < 1 ? (parada ? 0.4 : Math.sin(erro * 21) * (1 - erro) * 0.9) : 0; p.triste = seg(p.triste, erro < 2.4 ? 1 : 0, 7); p.contente = seg(p.contente, certo < 4 || pulo < 1.1 ? 1 : 0, 9);
    p.salto = arco(certo, 0.85) * 0.85 + arco(pulo, 0.55) * 0.45; p.estica = pega(certo - 0.85 < 0 ? 9 : certo - 0.85, 0.4) * -0.9 + pega(pulo - 0.55 < 0 ? 9 : pulo - 0.55, 0.35) * -0.8 + p.salto * 0.35; p.tique = seg(p.tique, desde("tecla") < 0.09 ? 1 : Math.sin(t * 0.77) > 0.985 ? 1 : 0, 22); p.pestana = !parada && ((t * 0.27) % 1 > 0.972 || (t * 0.27 + 0.03) % 4 > 3.985) ? 1 : 0;
    this.olhar(seg, tapa);
    this.ovelha.arrepiar(pulo < 0.8 && !parada ? Math.sin((pulo / 0.8) * Math.PI) : 0); this.ovelha.mexer(t);
    // a mão no pelo
    if (this.rato && !parada) { this.raio(this.rato.x, this.rato.y); const na = this.ray.ray.intersectSphere(new THREE.Sphere(this.pTopo, 0.68), this.v); this.toque = seguir(this.toque, na ? 1 : 0, d, 8); if (na) this.v2.copy(this.v); this.ovelha.tocar(this.v2, this.toque); }
    this.particulas(t, d); this.r.render(this.cena, this.cam); this.primeira = false;
  }
  /** Para onde olha: o campo onde se escreve, ou o rato; sem nada, passeia os olhos. */
  private olhar(seg: (a: number, b: number, k: number) => number, tapa: boolean) {
    const p = this.ovelha.pose, alvo = this.e.olhar ?? (this.quieto ? null : this.rato); let x = Math.sin(this.t * 0.45) * 0.22, y = Math.sin(this.t * 0.31) * 0.06;
    if (alvo) { this.raio(alvo.x, alvo.y); this.ovelha.ondeEstaACabeca(this.pTopo); const r = this.ray.ray, k = (this.pTopo.z + 1.9 - r.origin.z) / r.direction.z; this.v.copy(r.origin).addScaledVector(r.direction, k).sub(this.pTopo); let a = Math.atan2(this.v.x, this.v.z) - this.giro; a = Math.atan2(Math.sin(a), Math.cos(a)); x = lim(a, -0.95, 0.95); y = lim(Math.atan2(this.v.y, Math.hypot(this.v.x, this.v.z)), -0.42, 0.4); }
    else this.ovelha.ondeEstaACabeca(this.pTopo);
    if (tapa) { x *= 0.55; y = y * 0.4 - 0.08; }
    p.olharX = seg(p.olharX, x, 6); p.olharY = seg(p.olharY, y, 6);
  }
  private particulas(t: number, d: number) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(); this.voam.forEach((b, i) => { const k = (t - b.n) / 1.15; if (k < 1 && k >= 0) { b.v.y -= 4.2 * d; b.p.addScaledVector(b.v, d); } this.bolinhas.setMatrixAt(i, m.compose(b.p, q, s.setScalar(k < 1 && k >= 0 ? b.e * Math.sin(Math.min(1, k * 1.1 + 0.12) * Math.PI) : 0.00001))); }); this.bolinhas.instanceMatrix.needsUpdate = true;
    this.zes.forEach((z, i) => { const k = (t * 0.28 + i / 3) % 1; z.visible = this.sono > 0.5; z.position.set(this.pTopo.x - 0.1 + Math.sin(k * 5 + i) * 0.1 + k * 0.3, this.pTopo.y + 0.45 + k * 1.05, this.pTopo.z + 0.1); z.scale.setScalar(0.14 + k * 0.2); z.material.opacity = Math.sin(k * Math.PI) * this.sono * 0.95; z.material.rotation = Math.sin(k * 4 + i) * 0.25; });
  }
  largar() {
    this.largado = true; this.desligar(); document.removeEventListener("visibilitychange", this.visivel); this.obs.disconnect(); const c = this.r.domElement; c.removeEventListener("webglcontextlost", this.perdeu);
    this.ovelha.largar(); this.planeta.largar(); this.ceu.largar(); this.bolinhas.dispose(); this.lixo.forEach((x) => x.dispose()); this.luz.dispose(); this.r.dispose(); this.r.forceContextLoss(); c.remove();
  }
}
