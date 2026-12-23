// O que o scanner já leu (23/12/2026, Rúben: «não sei o que o sistema já compreendeu; e se metêssemos a verde o que ele já leu?»).
// Cada momento que se guarda deixa os seus pontos marcantes (cantos de móveis, quadros, ombreiras). A imagem de agora procura os mesmos
// pontos nos momentos guardados: onde os encontra, aquilo já está lido e fica verde, mesmo que a pessoa ande, volte atrás ou mude de sala.
// Tudo no telemóvel, sem IA. Verde quer dizer «ficou guardado nítido e segue para o 3D», não que já se sabe o nome das coisas. Puras, com testes.
import { escolherMomentos, type Momento } from "./momentos";
import { viragem } from "./regrasCamara";

export interface Pontos { n: number; x: Float32Array; y: Float32Array; /** 8 inteiros por ponto: 256 comparações de claro e escuro à volta dele. */ d: Int32Array }
/** Um ponto de cada quadrado destes, para ficarem espalhados pela imagem, e no máximo tantos: acima disto pesa num telemóvel e não ajuda. */
const QUADRADO = 13, MARGEM = 14, FORTE = 6, MAX_PONTOS = 180, PALAVRAS = 8;
/** A distância focal de um telemóvel a filmar, em partes do lado comprido da imagem. */
const FOCO = 0.78;

// os pares de pontos que se comparam: sempre os mesmos, espalhados ao acaso e mais juntos ao meio
const PARES = (() => {
  let s = 20261223;
  const acaso = () => { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  const um = () => Math.max(-12, Math.min(12, Math.round((acaso() + acaso() + acaso() - 1.5) * 13)));
  return Int8Array.from({ length: PALAVRAS * 32 * 4 }, um);
})();

/** Numa volta à sala a perspetiva estica os lados da imagem. Enrolada num cilindro, como nas fotografias panorâmicas, rodar é só deslizar. */
export function enrolar(x: number, y: number, l: number, a: number): [number, number] {
  const f = Math.max(l, a) * FOCO, u = (x - l / 2) / f;
  return [l / 2 + f * Math.atan(u), a / 2 + (y - a / 2) / Math.sqrt(1 + u * u)];
}

/** Os pontos marcantes de uma imagem em cinzento, já no cilindro. */
export function pontosDe(c: Uint8Array, l: number, a: number): Pontos {
  const L = l + 1, soma = new Int32Array(L * (a + 1)), xx = new Int32Array(L * (a + 1)), yy = new Int32Array(L * (a + 1)), xy = new Int32Array(L * (a + 1));
  for (let y = 0; y < a; y++) {
    let s = 0, sx = 0, sy = 0, sp = 0;
    for (let x = 0; x < l; x++) {
      const i = y * l + x, j = (y + 1) * L + x + 1, borda = x < 1 || y < 1 || x >= l - 1 || y >= a - 1;
      const gx = borda ? 0 : (c[i + 1]! - c[i - 1]!) >> 1, gy = borda ? 0 : (c[i + l]! - c[i - l]!) >> 1;
      s += c[i]!; sx += gx * gx; sy += gy * gy; sp += gx * gy;
      soma[j] = soma[j - L]! + s; xx[j] = xx[j - L]! + sx; yy[j] = yy[j - L]! + sy; xy[j] = xy[j - L]! + sp;
    }
  }
  const janela = (t: Int32Array, x: number, y: number, r: number) => t[(y + r + 1) * L + x + r + 1]! - t[(y - r) * L + x + r + 1]! - t[(y + r + 1) * L + x - r]! + t[(y - r) * L + x - r]!;
  const achados: [number, number, number][] = [];
  for (let qy = MARGEM; qy < a - MARGEM; qy += QUADRADO) for (let qx = MARGEM; qx < l - MARGEM; qx += QUADRADO) {
    let melhor = FORTE, bx = -1, by = -1;
    for (let y = qy; y < Math.min(qy + QUADRADO, a - MARGEM); y++) for (let x = qx; x < Math.min(qx + QUADRADO, l - MARGEM); x++) {
      const A = janela(xx, x, y, 2), B = janela(yy, x, y, 2);
      if (Math.min(A, B) / 25 <= melhor) continue;
      const C = janela(xy, x, y, 2), menor = ((A + B) / 2 - Math.sqrt(((A - B) / 2) ** 2 + C * C)) / 25;
      if (menor > melhor) { melhor = menor; bx = x; by = y; }
    }
    if (bx >= 0) achados.push([melhor, bx, by]);
  }
  if (achados.length > MAX_PONTOS) achados.sort((p, q) => q[0] - p[0]).length = MAX_PONTOS;
  const px = achados.map((k) => k[1]), py = achados.map((k) => k[2]), n = px.length, d = new Int32Array(n * PALAVRAS);
  for (let p = 0; p < n; p++) for (let w = 0, k = 0; w < PALAVRAS; w++) {
    let v = 0;
    for (let b = 0; b < 32; b++, k += 4) if (janela(soma, px[p]! + PARES[k]!, py[p]! + PARES[k + 1]!, 1) < janela(soma, px[p]! + PARES[k + 2]!, py[p]! + PARES[k + 3]!, 1)) v |= 1 << b;
    d[p * PALAVRAS + w] = v;
  }
  const no = px.map((x, i) => enrolar(x, py[i]!, l, a));
  return { n, x: Float32Array.from(no, (k) => k[0]), y: Float32Array.from(no, (k) => k[1]), d };
}

/** De 256 comparações, quantas podem falhar. */
const LONGE = 62;
const uns = (v: number) => { v -= (v >>> 1) & 0x55555555; v = (v & 0x33333333) + ((v >>> 2) & 0x33333333); return Math.imul((v + (v >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24; };

/** Os pares [ponto de `a`, ponto de `b`] que são a mesma coisa: o mais parecido nos dois sentidos, e bem mais do que o segundo. */
export function emparelhar(a: Pontos, b: Pontos): [number, number][] {
  const deB = new Int32Array(b.n).fill(-1), distB = new Int32Array(b.n).fill(999), deA = new Int32Array(a.n).fill(-1);
  for (let i = 0; i < a.n; i++) {
    let um = 999, dois = 999, qual = -1;
    for (let j = 0; j < b.n; j++) {
      let s = 0;
      for (let w = 0; w < PALAVRAS && s < dois; w++) s += uns(a.d[i * PALAVRAS + w]! ^ b.d[j * PALAVRAS + w]!);
      if (s < um) { dois = um; um = s; qual = j; } else if (s < dois) dois = s;
      if (s < distB[j]!) { distB[j] = s; deB[j] = i; }
    }
    if (um <= LONGE && um < dois * 0.85) deA[i] = qual;
  }
  const r: [number, number][] = [];
  for (let i = 0; i < a.n; i++) if (deA[i]! >= 0 && deB[deA[i]!] === i) r.push([i, deA[i]!]);
  return r;
}

/** De um ponto (x, y) da imagem guardada para a de agora: [ax + by + c, dx + ey + f]. */
export type Passagem = [number, number, number, number, number, number];
export const passar = (m: Passagem, x: number, y: number): [number, number] => [m[0] * x + m[1] * y + m[2], m[3] * x + m[4] * y + m[5]];

/** Quantos pontos têm de bater certo uns com os outros para se dizer que é o mesmo sítio. */
const CERTOS = 7;

/** Como a imagem `a` ficou dentro da `b`. null: não é o mesmo sítio, ou não há certeza. `certos`: os pares que concordam. */
export function encaixar(a: Pontos, b: Pontos, pares: readonly [number, number][]): { m: Passagem; certos: [number, number][] } | null {
  if (pares.length < CERTOS) return null;
  const erro = 9 * 9;
  let semente = 7, melhor: [number, number][] = [];
  const acaso = (n: number) => { semente = (Math.imul(semente, 1103515245) + 12345) & 0x7fffffff; return semente % n; };
  // dois pares dizem a posição, o tamanho e a inclinação; fica a hipótese com que mais pares concordam
  for (let k = 0; k < 70; k++) {
    const p = pares[acaso(pares.length)]!, q = pares[acaso(pares.length)]!;
    const ux = a.x[q[0]]! - a.x[p[0]]!, uy = a.y[q[0]]! - a.y[p[0]]!, vx = b.x[q[1]]! - b.x[p[1]]!, vy = b.y[q[1]]! - b.y[p[1]]!, u2 = ux * ux + uy * uy;
    if (u2 < 400) continue;
    const co = (ux * vx + uy * vy) / u2, se = (ux * vy - uy * vx) / u2, tam = Math.hypot(co, se);
    if (tam < 0.55 || tam > 1.8 || Math.abs(se) > tam * 0.45) continue;
    const c = b.x[p[1]]! - co * a.x[p[0]]! + se * a.y[p[0]]!, f = b.y[p[1]]! - se * a.x[p[0]]! - co * a.y[p[0]]!;
    const certos = pares.filter(([i, j]) => (co * a.x[i]! - se * a.y[i]! + c - b.x[j]!) ** 2 + (se * a.x[i]! + co * a.y[i]! + f - b.y[j]!) ** 2 < erro);
    if (certos.length > melhor.length) melhor = certos;
  }
  if (melhor.length < CERTOS || melhor.length < pares.length * 0.3) return null;
  const m = ajuste(a, b, melhor);
  return m ? { m, certos: melhor } : null;
}
/** A passagem que melhor serve a todos os pares (mínimos quadrados). */
function ajuste(a: Pontos, b: Pontos, pares: readonly [number, number][]): Passagem | null {
  const n = pares.length;
  let mx = 0, my = 0, mu = 0, mv = 0;
  for (const [i, j] of pares) { mx += a.x[i]! / n; my += a.y[i]! / n; mu += b.x[j]! / n; mv += b.y[j]! / n; }
  let xx = 0, yy = 0, xy = 0, xu = 0, yu = 0, xv = 0, yv = 0;
  for (const [i, j] of pares) { const x = a.x[i]! - mx, y = a.y[i]! - my, u = b.x[j]! - mu, v = b.y[j]! - mv; xx += x * x; yy += y * y; xy += x * y; xu += x * u; yu += y * u; xv += x * v; yv += y * v; }
  // um pouco de peso para não esticar quando os pontos estão quase todos em linha
  const s = (xu + yv) / Math.max(1, xx + yy), r = (xv - yu) / Math.max(1, xx + yy), peso = 0.08 * (xx + yy) + 1;
  const A = xx + peso, B = yy + peso, det = A * B - xy * xy;
  if (!(det > 0)) return null;
  const p = xu + peso * s, q = yu - peso * r, t = xv + peso * r, w = yv + peso * s;
  const m0 = (p * B - q * xy) / det, m1 = (q * A - p * xy) / det, m3 = (t * B - w * xy) / det, m4 = (w * A - t * xy) / det;
  const area = m0 * m4 - m1 * m3;
  return area < 0.25 || area > 4 ? null : [m0, m1, mu - m0 * mx - m1 * my, m3, m4, mv - m3 * mx - m4 * my];
}

/** O verde guarda-se em quadradinhos: 40 no lado comprido. */
export const GRELHA = 40;
export const tamanhoDaGrelha = (l: number, a: number): { gl: number; ga: number } => { const q = Math.max(l, a) / GRELHA; return { gl: Math.round(l / q), ga: Math.round(a / q) }; };
const compor = (d: Passagem, m: Passagem): Passagem => [d[0] * m[0] + d[1] * m[3], d[0] * m[1] + d[1] * m[4], d[0] * m[2] + d[1] * m[5] + d[2], d[3] * m[0] + d[4] * m[3], d[3] * m[1] + d[4] * m[4], d[3] * m[2] + d[4] * m[5] + d[5]];
/** Sem se mexer. */
export const PARADO: Passagem = [1, 0, 0, 0, 1, 0];

/** A imagem em ponto muito pequeno (um quarto), para ver para onde andou quando não há cantos que se reconheçam. */
export interface Mini { c: Uint8Array; l: number; a: number }
export function miniatura(c: Uint8Array, l: number, a: number): Mini {
  const ml = l >> 2, ma = a >> 2, r = new Uint8Array(ml * ma);
  for (let y = 0; y < ma; y++) for (let x = 0; x < ml; x++) { let s = 0; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) s += c[(y * 4 + j) * l + x * 4 + i]!; r[y * ml + x] = s >> 4; }
  return { c: r, l: ml, a: ma };
}
const PROCURA = 13;
/** Para onde deslizou a imagem inteira (em pontos). null: lisa, tremida ou outra coisa. */
export function deslizou(antes: Mini, agora: Mini): [number, number] | null {
  if (antes.l !== agora.l || antes.a !== agora.a) return null;
  const { l, a } = agora, n = 2 * PROCURA + 1, custos = new Float32Array(n * n);
  let melhor = 1e9, bx = 0, by = 0, soma = 0;
  for (let dy = -PROCURA; dy <= PROCURA; dy++) for (let dx = -PROCURA; dx <= PROCURA; dx++) {
    let s = 0, k = 0, dif = 0;
    for (let y = Math.max(0, dy); y < Math.min(a, a + dy); y += 2) for (let x = Math.max(0, dx); x < Math.min(l, l + dx); x += 2) { const v = agora.c[y * l + x]! - antes.c[(y - dy) * l + x - dx]!; s += Math.abs(v); dif += v; k++; }
    // numa parede sem nada que diga a altura, ganha o que menos anda
    const c = Math.max(0, s / k - Math.abs(dif / k) * 0.5) + 0.02 * Math.hypot(dx, dy);
    custos[(dy + PROCURA) * n + dx + PROCURA] = c; soma += c;
    if (c < melhor) { melhor = c; bx = dx; by = dy; }
  }
  if (Math.abs(bx) === PROCURA || Math.abs(by) === PROCURA || melhor > 9 || soma / (n * n) < melhor * 1.6 + 1) return null;
  const v = (dx: number, dy: number) => custos[(dy + PROCURA) * n + dx + PROCURA]!, fino = (m: number, p: number) => { const f = m + p - 2 * melhor; return f > 0 ? Math.max(-0.5, Math.min(0.5, (m - p) / (2 * f))) : 0; };
  return [(bx + fino(v(bx - 1, by), v(bx + 1, by))) * 4, (by + fino(v(bx, by - 1), v(bx, by + 1))) * 4];
}

export interface Lido { t: number; rumo: number | null; p: Pontos; /** O claro e o escuro de cada quadradinho, no cilindro. */ tons: Float32Array; /** Quando se reconheceu pela última vez. */ visto: number; /** Que quadradinhos dele se veem também noutros momentos. */ repetido: Map<Lido, Uint8Array>; /** O número da divisão onde se guardou. */ onde?: number }
/** Um momento guardado que está agora à vista: onde ficou na imagem e que parte dele se confirmou. */
interface Posto { k: Lido; m: Passagem; zona: Uint8Array; /** Há quantas medidas não se confirma. */ sem: number }
/** O que a câmara está a ver, ao lado do que já leu. */
export interface Vista { l: number; a: number; lidos: Lido[]; postos: Posto[]; cheia: Uint8Array; antes: { p: Pontos; mini: Mini; rumo: number | null } | null; verde: Float32Array; vez: number; /** Quanto a imagem andou na última medida. */ passo: Passagem | null }
export const novaVista = (l: number, a: number, lidos: Lido[] = []): Vista => { const { gl, ga } = tamanhoDaGrelha(l, a); return { l, a, lidos, postos: [], cheia: inteira(l, a), antes: null, verde: new Float32Array(gl * ga), vez: 0, passo: null }; };

/** Até onde, à volta de um ponto reconhecido, se conta como lido (em pontos da imagem pequena). */
const ALCANCE = 46;
/** Quantas medidas aguenta um momento sem se confirmar (uns 3 segundos). Se só o sensor disser para onde se andou, gasta-se mais depressa. */
const SEM_CONFIRMAR = 18, SO_SENSOR = 4;
/** A imagem e o sensor podem discordar isto (em pontos): quem anda também desloca a imagem. */
const DISCORDAM = 45;
/** Abaixo disto os tons já não condizem com os do momento guardado. */
const CONDIZ = 0.4;
/** Quantos momentos guardados se comparam em cada medida. */
const DE_CADA_VEZ = 9;
/** Os que vale a pena comparar agora: os que estão à vista, os últimos, os virados para o mesmo lado, e à vez um ou dois dos outros. */
export function aComparar(lidos: readonly Lido[], rumo: number | null, vez: number): number[] {
  const n = lidos.length, ficam = new Set<number>();
  if (n <= DE_CADA_VEZ) return lidos.map((_, i) => i);
  lidos.map((k, i) => [k.visto, i] as const).sort((a, b) => b[0] - a[0]).slice(0, 3).forEach(([, i]) => ficam.add(i));
  ficam.add(n - 1); ficam.add(n - 2);
  if (rumo != null) lidos.map((k, i) => [k.rumo == null ? 999 : Math.abs(((k.rumo - rumo + 540) % 360) - 180), i] as const).filter(([g]) => g < 40).sort((a, b) => a[0] - b[0]).forEach(([, i]) => { if (ficam.size < DE_CADA_VEZ - 2) ficam.add(i); });
  for (let k = 0; ficam.size < DE_CADA_VEZ && k < n; k++) ficam.add((vez * 2 + k) % n);
  return [...ficam];
}

/** O claro e o escuro de cada quadradinho: como se vê no ecrã (`aqui`) e enrolado no cilindro. */
function tonsDe(mini: Mini, v: Pick<Vista, "l" | "a">): { aqui: Float32Array; cilindro: Float32Array } {
  const { gl, ga } = tamanhoDaGrelha(v.l, v.a), q = v.l / gl, aqui = new Float32Array(gl * ga), soma = new Float32Array(gl * ga), conta = new Uint8Array(gl * ga), qm = mini.l / gl;
  for (let y = 0; y < ga; y++) for (let x = 0; x < gl; x++) {
    let s = 0, n = 0;
    for (let j = Math.floor(y * qm); j < Math.min(mini.a, (y + 1) * qm); j++) for (let i = Math.floor(x * qm); i < Math.min(mini.l, (x + 1) * qm); i++) { s += mini.c[j * mini.l + i]!; n++; }
    const t = n ? s / n : 0, [cx, cy] = enrolar((x + 0.5) * q, (y + 0.5) * q, v.l, v.a), o = Math.floor(cy / q) * gl + Math.floor(cx / q);
    aqui[y * gl + x] = t; soma[o]! += t; conta[o]!++;
  }
  // os poucos que ficam sem nada levam o do lado
  for (let i = 0; i < soma.length; i++) soma[i] = conta[i] ? soma[i]! / conta[i]! : i ? soma[i - 1]! : 0;
  return { aqui, cilindro: soma };
}
/** Quanto os tons de dois sítios condizem (-1 a 1). null: uma parede lisa, não há como saber. */
function parecido(a: readonly number[], b: readonly number[]): number | null {
  const n = a.length;
  if (n < 40) return null;
  let ma = 0, mb = 0, aa = 0, bb = 0, ab = 0;
  for (let i = 0; i < n; i++) { ma += a[i]! / n; mb += b[i]! / n; }
  for (let i = 0; i < n; i++) { const x = a[i]! - ma, y = b[i]! - mb; aa += x * x; bb += y * y; ab += x * y; }
  return Math.max(aa, bb) / n < 60 ? null : ab / Math.sqrt(Math.max(1, aa) * Math.max(1, bb));
}

/** Uma medida: vê para onde a câmara andou, procura o que já se leu e faz o verde de agora. */
export function verAgora(v: Vista, p: Pontos, mini: Mini, rumo: number | null): void {
  const { l, a, cheia } = v, { gl, ga } = tamanhoDaGrelha(l, a), q = l / gl;
  v.vez++;
  let so = 1, passo: Passagem | null = v.antes ? encaixar(v.antes.p, p, emparelhar(v.antes.p, p))?.m ?? null : null;
  if (!passo && v.antes) { const d = deslizou(v.antes.mini, mini); if (d) passo = [1, 0, d[0], 0, 1, d[1]]; }
  // o telemóvel sabe quanto rodou: serve quando a imagem não chega, e desmente-a quando se engana (reflexos, gente a passar)
  if (v.antes?.rumo != null && rumo != null) {
    const dx = -viragem(v.antes.rumo, rumo) * (Math.PI / 180) * Math.max(l, a) * FOCO;
    if (!passo || Math.abs(passar(passo, l / 2, a / 2)[0] - l / 2 - dx) > DISCORDAM) { passo = [1, 0, dx, 0, 1, 0]; so = SO_SENSOR; }
  }
  v.passo = passo; v.antes = { p, mini, rumo };
  const tons = tonsDe(mini, v);
  // sem saber para onde andou, o que estava à vista deixa de ter sítio certo: só volta se se reconhecer
  v.postos = passo ? v.postos.map((x) => ({ ...x, m: compor(passo, x.m), sem: x.sem + so })).filter((x) => x.sem <= SEM_CONFIRMAR) : [];
  for (const i of aComparar(v.lidos, rumo, v.vez)) {
    const k = v.lidos[i]!, e = encaixar(k.p, p, emparelhar(k.p, p));
    if (!e) continue;
    k.visto = v.vez;
    let x = v.postos.find((o) => o.k === k);
    if (!x) { x = { k, m: e.m, zona: new Uint8Array(gl * ga), sem: 0 }; v.postos.push(x); }
    x.m = e.m; x.sem = 0;
    // conta-se como lido o que está perto de um ponto que se reconheceu
    const r = Math.ceil(ALCANCE / q);
    for (const [j] of e.certos) {
      const cx = Math.floor(k.p.x[j]! / q), cy = Math.floor(k.p.y[j]! / q);
      for (let y = Math.max(0, cy - r); y <= Math.min(ga - 1, cy + r); y++) for (let z = Math.max(0, cx - r); z <= Math.min(gl - 1, cx + r); z++) if ((z - cx) ** 2 + (y - cy) ** 2 <= r * r && cheia[y * gl + z]) x.zona[y * gl + z] = 1;
    }
  }
  const novo = new Uint8Array(gl * ga);
  for (const posto of v.postos) {
    const { k, m: [m0, m1, m2, m3, m4, m5], zona, sem } = posto;
    const det = m0 * m4 - m1 * m3;
    if (!(det > 0.1)) continue;
    const onde: number[] = [], um: number[] = [], outro: number[] = [];
    for (let y = 0; y < ga; y++) for (let x = 0; x < gl; x++) {
      const [cx, cy] = enrolar((x + 0.5) * q, (y + 0.5) * q, l, a), u = cx - m2, w = cy - m5, ox = Math.floor((m4 * u - m1 * w) / det / q), oy = Math.floor((m0 * w - m3 * u) / det / q);
      if (ox >= 0 && oy >= 0 && ox < gl && oy < ga && zona[oy * gl + ox]) { onde.push(y * gl + x); um.push(k.tons[oy * gl + ox]!); outro.push(tons.aqui[y * gl + x]!); }
    }
    // o que se diz lido tem de continuar parecido com o que se guardou: ao passar uma porta já é outra coisa
    // (se nem a imagem nem os tons dizem nada, o sensor sozinho não chega)
    const igual = sem ? parecido(um, outro) : 1;
    if (igual == null ? so > 1 : igual < CONDIZ) { posto.sem = 99; continue; }
    for (const i of onde) novo[i] = 1;
  }
  v.postos = v.postos.filter((x) => x.sem < 99);
  // aparece depressa e apaga-se devagar: senão pisca
  const antes = v.verde, dx = passo ? Math.round(passo[2] / q) : 0, dy = passo ? Math.round(passo[5] / q) : 0;
  v.verde = antes.map((_, i) => { const x = (i % gl) - dx, y = Math.floor(i / gl) - dy, o = x >= 0 && y >= 0 && x < gl && y < ga ? antes[y * gl + x]! : 0; return novo[i] ? Math.min(1, o + 0.5) : o < 0.1 ? 0 : o * 0.45; });
}
/** Os quadradinhos do cilindro que a imagem enche (os cantos ficam de fora). */
function inteira(l: number, a: number): Uint8Array {
  const { gl, ga } = tamanhoDaGrelha(l, a), q = l / gl, r = new Uint8Array(gl * ga);
  for (let y = 0; y < ga * 2; y++) for (let x = 0; x < gl * 2; x++) { const [cx, cy] = enrolar((x + 0.5) * q / 2, (y + 0.5) * q / 2, l, a); r[Math.floor(cy / q) * gl + Math.floor(cx / q)] = 1; }
  return r;
}
/** Os quadradinhos de `um` que o `outro` também mostra, e não muito mais pequenos: o que se foi ver de perto não se troca pelo que se viu ao longe. */
function repetidos(v: Vista, um: Posto, outro: Posto): Uint8Array {
  const { gl, ga } = tamanhoDaGrelha(v.l, v.a), q = v.l / gl, [a, b, c, d, e, f] = outro.m, det = a * e - b * d, meu = um.m[0] * um.m[4] - um.m[1] * um.m[3], r = new Uint8Array(gl * ga);
  if (!(det > 0.1) || !(meu > 0.1) || Math.sqrt(meu / det) < 0.7) return r;
  for (let y = 0; y < ga; y++) for (let x = 0; x < gl; x++) {
    const [u, w] = passar(um.m, (x + 0.5) * q, (y + 0.5) * q), ox = Math.floor((e * (u - c) - b * (w - f)) / det / q), oy = Math.floor((a * (w - f) - d * (u - c)) / det / q);
    if (ox >= 0 && oy >= 0 && ox < gl && oy < ga && outro.zona[oy * gl + ox]) r[y * gl + x] = 1;
  }
  return r;
}
/** A parte de uma imagem que tem de ser nova para valer a pena mandá-la, e as que cada divisão leva sempre (medir uma sala pede vê-la de mais do que um sítio). */
const BASTA = 0.12, POR_DIVISAO = 4;
/** Até `n` momentos que seguem (posições em `ms`, por ordem): de cada vez o que mostra mais do que ainda não vai em nenhum, e para quando já nenhum traz novidade. Cada imagem a mais paga-se: passar três vezes pelo mesmo sítio não pode custar três vezes. O que ficou verde não se pode perder na escolha. */
export function escolherSemPerder<M extends Momento & { lido: Lido | null }>(ms: readonly M[], n: number, basta = BASTA): number[] {
  const ordem = [...ms].sort((a, b) => a.nitidez - b.nitidez), nota = new Map(ordem.map((m, i) => [m, 0.7 + (0.3 * i) / ordem.length])), ficam = new Set<number>();
  const ja = ms.map((m) => (m.lido ? new Uint8Array(GRELHA * GRELHA) : null)), falta: number[] = ms.map((m) => (m.lido ? 1 : 0));
  while (ficam.size < n) {
    let melhor = -1, valor = basta;
    ms.forEach((m, i) => { const x = falta[i]! * nota.get(m)!; if (x > valor && !ficam.has(i)) { valor = x; melhor = i; } });
    if (melhor < 0) break;
    ficam.add(melhor);
    const eu = ms[melhor]!.lido!;
    ms.forEach((m, i) => {
      const rep = m.lido?.repetido.get(eu), j = ja[i];
      if (!rep || !j) return;
      let s = 0;
      for (let k = 0; k < rep.length; k++) { if (rep[k]) j[k] = 1; s += j[k]!; }
      falta[i] = Math.max(0, 1 - s / rep.length);
    });
  }
  const juntar = (de: number[], quantos: number) => escolherMomentos(de.map((i) => ms[i]!), Math.min(quantos, n - ficam.size)).forEach((k) => ficam.add(de[k]!));
  // o que não se conseguiu ler não se sabe se é repetido: segue, se couber
  juntar(ms.map((_, i) => i).filter((i) => !ms[i]!.lido), n);
  for (const d of new Set(ms.map((m) => m.lido?.onde))) {
    const dela = ms.map((_, i) => i).filter((i) => ms[i]!.lido && ms[i]!.lido!.onde === d), tem = dela.filter((i) => ficam.has(i)).length;
    if (tem < POR_DIVISAO) juntar(dela.filter((i) => !ficam.has(i)), POR_DIVISAO - tem);
  }
  return [...ficam].sort((a, b) => a - b);
}
/** Guarda-se um momento: passa a estar todo lido. `desde`: como a imagem andou desde ele até agora (null: perdeu-se, e só fica verde quando se reconhecer). */
export function juntarLido(v: Vista, k: Omit<Lido, "visto" | "repetido">, desde: Passagem | null): Lido {
  const novo: Lido = { ...k, visto: v.vez, repetido: new Map() };
  if (desde) {
    const eu: Posto = { k: novo, m: desde, zona: v.cheia, sem: 0 };
    for (const x of v.postos) { novo.repetido.set(x.k, repetidos(v, eu, x)); x.k.repetido.set(novo, repetidos(v, x, eu)); }
  }
  v.lidos.push(novo);
  if (desde) v.postos.push({ k: novo, m: desde, zona: v.cheia.slice(), sem: 0 });
  return novo;
}
/** Um momento que afinal não se guardou deixa de contar como lido. */
export function tirarLido(v: Vista, k: Lido): void { v.lidos = v.lidos.filter((x) => x !== k); v.postos = v.postos.filter((x) => x.k !== k); for (const x of v.lidos) x.repetido.delete(k); }
/** Quantas medidas um momento pode estar sem se confirmar e ainda dizer onde se está. */
const AINDA = 6;
/** O que se vê agora foi guardado sobretudo noutra divisão: voltou-se a um sítio por onde já se passou. `desde`: o que se guardou na de agora a partir daí não conta (é a mesma sala outra vez, com outro nome). null: não. */
export function deOutraDivisao(v: { postos: readonly { k: Pick<Lido, "t" | "onde">; sem: number }[] }, aqui: number, desde = Infinity): number | null {
  const conta = new Map<number, number>();
  for (const { k, sem } of v.postos) if (sem <= AINDA && k.onde != null && !(k.onde === aqui && k.t >= desde)) conta.set(k.onde, (conta.get(k.onde) ?? 0) + 1);
  const daqui = conta.get(aqui) ?? 0; conta.delete(aqui);
  const [outra, n] = [...conta].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
  return n > daqui ? outra : null;
}
/** Os tons de um momento, para o guardar com `juntarLido`. */
export const tonsGuardados = (mini: Mini, v: Pick<Vista, "l" | "a">): Float32Array => tonsDe(mini, v).cilindro;
export const juntarPassos = (desde: Passagem | null, passo: Passagem | null): Passagem | null => (desde && passo ? compor(passo, desde) : null);
/** A parte da vista que já está lida (0 a 1). */
export const parteLida = (verde: Float32Array): number => { let s = 0; for (const x of verde) if (x >= 0.5) s++; return verde.length ? s / verde.length : 0; };
