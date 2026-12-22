// BMG Services, o Mundo: a vida no edifício. Puro e testado (vida.test.ts). As pessoas andam mesmo pelo chão livre: há uma grelha
// de 25 cm com as paredes e os móveis, o caminho passa pelas portas, sentam-se nas cadeiras e trabalham à frente das coisas.
// As pessoas são de enfeite e não se gravam; os técnicos são os verdadeiros, com check-in.
import { eAssento, modeloPorId, pegadaDaLigacao, pegadaDoObjeto, type Ocupante, type PisoC, type SalaC } from "../../tresd/regrasConstrucao";
import { redeDoPiso, type Rede } from "./muros";

export interface Ponto { x: number; z: number }
const CELULA = 0.25;

/** O chão livre de um andar. */
export class Chao {
  readonly x0: number; readonly z0: number; readonly nx: number; readonly nz: number;
  private livre: Uint8Array;
  constructor(p: PisoC, ocupantes: readonly Ocupante[] = [], rede: Rede = redeDoPiso(p)) {
    const xs = p.salas.flatMap((s) => [s.x, s.x + s.larg]), zs = p.salas.flatMap((s) => [s.z, s.z + s.prof]);
    this.x0 = (xs.length ? Math.min(...xs) : 0) - 2; this.z0 = (zs.length ? Math.min(...zs) : 0) - 2;
    this.nx = Math.max(1, Math.ceil(((xs.length ? Math.max(...xs) : 0) + 2 - this.x0) / CELULA)); this.nz = Math.max(1, Math.ceil(((zs.length ? Math.max(...zs) : 0) + 2 - this.z0) / CELULA));
    this.livre = new Uint8Array(this.nx * this.nz).fill(1);
    const F = 0.13;
    const tapa = (x0: number, z0: number, x1: number, z1: number, folga = F) => {
      // as células com o centro dentro da mancha
      const i0 = Math.max(0, Math.ceil((x0 - folga - this.x0) / CELULA - 0.5)), i1 = Math.min(this.nx - 1, Math.floor((x1 + folga - this.x0) / CELULA - 0.5));
      const j0 = Math.max(0, Math.ceil((z0 - folga - this.z0) / CELULA - 0.5)), j1 = Math.min(this.nz - 1, Math.floor((z1 + folga - this.z0) / CELULA - 0.5));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) this.livre[j * this.nx + i] = 0;
    };
    for (const o of p.objetos) { const m = modeloPorId(o.modelo); if (!m || m.tapete || (m.elev ?? 0) > 1.2) continue; const f = pegadaDoObjeto(o); tapa(o.x - f.larg / 2, o.z - f.prof / 2, o.x + f.larg / 2, o.z + f.prof / 2, 0.06); }
    for (const o of ocupantes) tapa(o.x - o.larg / 2, o.z - o.prof / 2, o.x + o.larg / 2, o.z + o.prof / 2, 0.06);
    for (const l of p.ligacoes ?? []) { const r = pegadaDaLigacao(l); tapa(r.x0, r.z0, r.x1, r.z1, 0); }
    for (const m of rede.muros) if (m.y0 === 0) { const e = m.esp / 2; if (m.eixo === "x") tapa(m.de, m.c - e, m.ate, m.c + e); else tapa(m.c - e, m.de, m.c + e, m.ate); }
    // uma montra até ao chão não tem parede por baixo, mas ninguém a atravessa
    for (const v of rede.vaos) if (v.tipo === "janela" && v.base <= 0.02) { const l = v.larg / 2, e = v.esp / 2; if (v.eixo === "x") tapa(v.x - l, v.z - e, v.x + l, v.z + e); else tapa(v.x - e, v.z - l, v.x + e, v.z + l); }
    // a passagem de cada porta fica sempre aberta
    for (const v of rede.vaos) if (v.tipo === "porta") for (let d = -0.45; d <= 0.45; d += 0.1) { const c = v.eixo === "x" ? this.celula(v.x, v.z + d) : this.celula(v.x + d, v.z); if (c >= 0) this.livre[c] = 1; }
  }
  celula(x: number, z: number): number { const i = Math.floor((x - this.x0) / CELULA), j = Math.floor((z - this.z0) / CELULA); return i < 0 || j < 0 || i >= this.nx || j >= this.nz ? -1 : j * this.nx + i; }
  centro(c: number): Ponto { return { x: this.x0 + ((c % this.nx) + 0.5) * CELULA, z: this.z0 + (Math.floor(c / this.nx) + 0.5) * CELULA }; }
  aberto(x: number, z: number) { const c = this.celula(x, z); return c >= 0 && this.livre[c] === 1; }

  /** O ponto livre mais perto (até 1,5 m), ou null. */
  perto(x: number, z: number): Ponto | null {
    if (this.aberto(x, z)) return { x, z };
    let m: Ponto | null = null, d = 1.5;
    for (let dz = -1.5; dz <= 1.5; dz += CELULA) for (let dx = -1.5; dx <= 1.5; dx += CELULA) { const q = Math.hypot(dx, dz); if (q < d && this.aberto(x + dx, z + dz)) { d = q; m = { x: x + dx, z: z + dz }; } }
    return m;
  }
  private avista(a: Ponto, b: Ponto) { const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.1); for (let i = 1; i < n; i++) if (!this.aberto(a.x + ((b.x - a.x) * i) / n, a.z + ((b.z - a.z) * i) / n)) return false; return true; }

  /** O caminho mais curto pelo chão livre (A*), já sem as voltas a mais. null = não se chega lá. */
  caminho(de: Ponto, para: Ponto): Ponto[] | null {
    const a = this.perto(de.x, de.z), b = this.perto(para.x, para.z);
    if (!a || !b) return null;
    const ini = this.celula(a.x, a.z), fim = this.celula(b.x, b.z), n = this.nx * this.nz;
    if (ini === fim) return [b];
    const g = new Float32Array(n).fill(Infinity), veio = new Int32Array(n).fill(-1), fechado = new Uint8Array(n), monte: [number, number][] = [];
    const h = (c: number) => Math.hypot((c % this.nx) - (fim % this.nx), Math.floor(c / this.nx) - Math.floor(fim / this.nx));
    const mete = (f: number, c: number) => { let i = monte.push([f, c]) - 1; while (i) { const p = (i - 1) >> 1; if (monte[p]![0] <= monte[i]![0]) break; [monte[p], monte[i]] = [monte[i]!, monte[p]!]; i = p; } };
    const tira = () => { const t = monte[0]!, u = monte.pop()!; if (monte.length) { monte[0] = u; let i = 0; for (;;) { let k = i; for (const c of [2 * i + 1, 2 * i + 2]) if (c < monte.length && monte[c]![0] < monte[k]![0]) k = c; if (k === i) break; [monte[k], monte[i]] = [monte[i]!, monte[k]!]; i = k; } } return t[1]; };
    g[ini] = 0; mete(h(ini), ini);
    while (monte.length) {
      const c = tira();
      if (c === fim) break;
      if (fechado[c]) continue;
      fechado[c] = 1;
      const i = c % this.nx, j = Math.floor(c / this.nx);
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if ((!di && !dj) || i + di < 0 || j + dj < 0 || i + di >= this.nx || j + dj >= this.nz) continue;
        const k = c + dj * this.nx + di;
        if (!this.livre[k] || fechado[k] || (di && dj && (!this.livre[c + di] || !this.livre[c + dj * this.nx]))) continue;
        const v = g[c]! + (di && dj ? 1.4142 : 1);
        if (v < g[k]!) { g[k] = v; veio[k] = c; mete(v + h(k), k); }
      }
    }
    if (veio[fim] < 0) return null;
    const cru: Ponto[] = [b]; for (let c = veio[fim]!; c !== ini && c >= 0; c = veio[c]!) cru.push(this.centro(c));
    cru.push(a); cru.reverse();
    const out: Ponto[] = []; let i = 0;
    while (i < cru.length - 1) { let j = cru.length - 1; while (j > i + 1 && !this.avista(cru[i]!, cru[j]!)) j--; out.push(cru[j]!); i = j; }
    return out;
  }
}

export type Pose = "pe" | "sentado" | "trabalha";
export interface Sitio extends Ponto { ang: number; pose: Pose; salaId: string; chave: string; ate: Ponto }

const salaDe = (p: PisoC, x: number, z: number): SalaC | undefined => p.salas.find((s) => x > s.x && x < s.x + s.larg && z > s.z && z < s.z + s.prof);

/** Os sítios com interesse de um andar: as cadeiras (sentado) e a frente dos móveis (em pé, virado para eles). */
export function sitiosDoPiso(p: PisoC, chao: Chao): Sitio[] {
  const out: Sitio[] = [];
  for (const o of p.objetos) {
    const s = salaDe(p, o.x, o.z), m = modeloPorId(o.modelo);
    if (!s || !m || m.tapete) continue;
    const r = (o.rot * Math.PI) / 180, fx = -Math.sin(r), fz = Math.cos(r);
    if (eAssento(o.modelo)) {
      const ate = chao.perto(o.x, o.z);
      if (ate) out.push({ x: o.x, z: o.z, ang: Math.atan2(fx, fz), pose: "sentado", salaId: s.id, chave: o.id, ate });
      continue;
    }
    if (m.larg < 0.35 && m.alt < 0.5) continue;
    const d = m.prof / 2 + 0.38, x = o.x + fx * d, z = o.z + fz * d;
    if (chao.aberto(x, z) && salaDe(p, x, z)?.id === s.id) out.push({ x, z, ang: Math.atan2(-fx, -fz), pose: "trabalha", salaId: s.id, chave: o.id, ate: { x, z } });
  }
  for (const s of p.salas) for (const [i, k] of [0.3, 0.7].entries()) {
    const q = chao.perto(s.x + s.larg * k, s.z + s.prof * (1 - k * 0.8));
    if (q && salaDe(p, q.x, q.z)?.id === s.id) out.push({ ...q, ang: k * 6, pose: "pe", salaId: s.id, chave: `${s.id}#${i}`, ate: q });
  }
  return out;
}

export interface Visual { roupa: string; calca: string; cabelo: string; pele: string; altura: number; comprido: boolean }
export interface Pessoa extends Ponto {
  id: string; ang: number; pose: Pose; anda: number; caminho: Ponto[]; espera: number; destino: Sitio | null; visual: Visual; tecnico: boolean; fase: number; sentado: number;
}
const ROUPAS = ["#3E6FB0", "#D0684C", "#6C9A72", "#E3B44C", "#8A6DB3", "#39465C", "#DB8AA3", "#57A3B8", "#F0E9DC", "#B9543F"];
const CALCAS = ["#2E3440", "#3B4A63", "#7A624E", "#5C6068", "#C7B79C"];
const CABELOS = ["#2B1D14", "#6B4226", "#C99A5B", "#1C1C1C", "#9A5A35", "#CFC6B8"];
const PELES = ["#F2CDB0", "#E3B08D", "#C68B63", "#9A6442", "#6F4630"];

export function aleatorio(semente: number): () => number { let s = semente >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; }; }

/** Quantas pessoas cabem num andar: uma por 9 m² até 22; daí em diante crescem devagar, até 40 (um centro comercial tem mais gente). */
export const lotacao = (p: PisoC, ocupacao: number) => { const n = p.salas.reduce((t, s) => t + (s.larg * s.prof) / 9, 0) * ocupacao; return Math.round(n <= 22 ? n : Math.min(40, 22 + (n - 22) / 6)); };

/** A vida de um andar. Muda no sítio: corre em cada quadro. */
export class Vida {
  pessoas: Pessoa[] = [];
  private chao: Chao; private sitios: Sitio[]; private rnd: () => number; private seguinte = 0;
  constructor(p: PisoC, ocupantes: readonly Ocupante[], quantas: number, semente = 7) {
    this.rnd = aleatorio(semente * 7919 + 11);
    this.chao = new Chao(p, ocupantes); this.sitios = sitiosDoPiso(p, this.chao);
    for (let i = 0; i < quantas; i++) {
      const s = this.escolher(null, i < quantas * 0.7);
      if (!s) break;
      this.pessoas.push(this.pessoa(`p${this.seguinte++}`, s, false));
    }
  }
  /** O andar mudou, ou o número de pessoas: quem cá está fica onde está. Só se mexe quem perdeu o sítio ou ficou dentro de um móvel. */
  rever(p: PisoC, ocupantes: readonly Ocupante[], quantas: number, /** Sem movimento: quem muda de sítio aparece logo lá. */ parado = false) {
    this.chao = new Chao(p, ocupantes); this.sitios = sitiosDoPiso(p, this.chao);
    const porChave = new Map(this.sitios.map((s) => [s.chave, s])), usados = new Set<string>();
    let n = 0;
    this.pessoas = this.pessoas.filter((q) => {
      if (q.tecnico) return true;
      if (n >= quantas) return false;
      n++;
      const s = q.destino && !usados.has(q.destino.chave) ? porChave.get(q.destino.chave) : undefined, fica = !!s && Math.hypot(s.x - q.destino!.x, s.z - q.destino!.z) < 0.05;
      if (fica && !q.caminho.length) { q.destino = s; usados.add(s.chave); return true; }
      // o sítio mudou, saiu, ou ia a caminho por um chão que já não é o mesmo: parte de onde está
      const aqui = this.chao.perto(q.x, q.z);
      if (!aqui) return false;
      q.destino = null; q.caminho = []; q.pose = "pe";
      const novo = s ?? this.escolher(q), c = novo ? this.chao.caminho(aqui, novo.ate) : null;
      if (novo && c) { q.destino = novo; q.caminho = c; usados.add(novo.chave); } else q.espera = 1;
      if (parado && q.destino) { const d = q.destino; Object.assign(q, { x: d.x, z: d.z, ang: d.ang, pose: d.pose, sentado: d.pose === "sentado" ? 1 : 0, caminho: [] }); }
      return true;
    });
    for (; n < quantas; n++) { const s = this.escolher(null); if (!s) break; this.pessoas.push(this.pessoa(`p${this.seguinte++}`, s, false)); }
  }
  private um<T>(l: readonly T[]): T { return l[Math.floor(this.rnd() * l.length)]!; }
  private pessoa(id: string, s: Sitio, tecnico: boolean): Pessoa {
    const visual = { roupa: this.um(ROUPAS), calca: this.um(CALCAS), cabelo: this.um(CABELOS), pele: this.um(PELES), altura: 0.93 + this.rnd() * 0.12, comprido: this.rnd() > 0.5 };
    return { id, x: s.x, z: s.z, ang: s.ang, pose: s.pose, anda: 0, caminho: [], espera: 2 + this.rnd() * 14, destino: s, tecnico, fase: this.rnd() * 6, sentado: s.pose === "sentado" ? 1 : 0, visual };
  }
  private escolher(eu: Pessoa | null, sentar = this.rnd() < 0.55): Sitio | null {
    const usados = new Set(this.pessoas.filter((p) => p !== eu).map((p) => p.destino?.chave)), livres = this.sitios.filter((s) => !usados.has(s.chave) && s.chave !== eu?.destino?.chave);
    const q = livres.filter((s) => (s.pose === "sentado") === sentar);
    return q.length ? this.um(q) : livres.length ? this.um(livres) : null;
  }
  /** Um técnico verdadeiro entra pela porta mais perto e vai trabalhar à frente do equipamento. */
  tecnico(id: string, alvo: Ponto, entrada: Ponto | null) {
    if (this.pessoas.some((p) => p.id === id)) return;
    const ate = this.chao.perto(alvo.x, alvo.z) ?? alvo, sitio: Sitio = { ...ate, ang: Math.atan2(alvo.x - ate.x, alvo.z - ate.z), pose: "trabalha", salaId: "", chave: `t:${id}`, ate };
    const p = this.pessoa(id, sitio, true), vem = entrada ? this.chao.caminho(entrada, ate) : null;
    p.espera = Infinity; p.visual = { ...p.visual, roupa: "#4462FF", calca: "#232B4A", altura: 1 };
    if (entrada && vem) { p.x = entrada.x; p.z = entrada.z; p.caminho = vem; p.pose = "pe"; }
    this.pessoas.push(p);
  }
  tirarTecnicos(ficam: ReadonlySet<string>) { this.pessoas = this.pessoas.filter((p) => !p.tecnico || ficam.has(p.id)); }

  passo(dt: number) {
    const d = Math.min(dt, 0.1);
    for (const p of this.pessoas) {
      p.fase += d;
      if (p.caminho.length) {
        p.sentado = Math.max(0, p.sentado - d * 4);
        const a = p.caminho[0]!, dx = a.x - p.x, dz = a.z - p.z, q = Math.hypot(dx, dz), v = 1.15 * d;
        p.anda = Math.min(1, p.anda + d * 5); p.pose = "pe";
        if (q <= v) { p.x = a.x; p.z = a.z; p.caminho.shift(); } else { p.x += (dx / q) * v; p.z += (dz / q) * v; p.ang = virar(p.ang, Math.atan2(dx, dz), d * 9); }
        continue;
      }
      p.anda = Math.max(0, p.anda - d * 6);
      if (p.destino) {
        const s = p.destino, k = 1 - Math.exp(-d * 7);
        p.x += (s.x - p.x) * k; p.z += (s.z - p.z) * k; p.ang = virar(p.ang, s.ang, d * 7); p.pose = s.pose;
        p.sentado = s.pose === "sentado" ? Math.min(1, p.sentado + d * 3) : Math.max(0, p.sentado - d * 4);
      }
      p.espera -= d;
      if (p.espera <= 0) {
        const s = this.escolher(p), c = s ? this.chao.caminho(p.destino?.ate ?? p, s.ate) : null;
        if (s && c) { p.destino = s; p.caminho = c; }
        p.espera = 7 + this.rnd() * 20;
      }
    }
  }
}
function virar(de: number, para: number, max: number): number { const P = Math.PI * 2; let d = ((((para - de + Math.PI) % P) + P) % P) - Math.PI; if (Math.abs(d) > max) d = Math.sign(d) * max; return de + d; }
