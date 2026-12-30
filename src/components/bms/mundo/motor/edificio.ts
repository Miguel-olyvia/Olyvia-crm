// BMG Services, o Mundo: um andar do edifício em poucas malhas (estrutura, vidros, telhado) feitas da rede de paredes.
import * as THREE from "three";
import { zonasDoEdificio } from "../../tresd/regrasAcabamentos";
import {
  COR_FORA, buracosDoPiso, chaoDaSala, corDaTelha, corDoAcabamento, corDoChao, pegadaDaLigacao, TELHADO_POR_OMISSAO,
  type Construcao, type IdAcab, type LigacaoC, type PisoC, type Ret,
} from "../../tresd/regrasConstrucao";
import { Malha, type Corte, type Tinta } from "./malha";
import { PAD, padDaTelha, padDoAcab, padDoChao } from "./materiais";
import { ALTURA_MURO, redeDoPiso, semTapadas, type Muro, type Rede, type Vao } from "./muros";

export const ANDAR = 3;
const LAJE = ANDAR - ALTURA_MURO;
const cores = new Map<string, THREE.Color>();
export const cor = (hex: string): THREE.Color => { let c = cores.get(hex); if (!c) cores.set(hex, (c = new THREE.Color(hex))); return c; };
const lisa = (hex: string): Tinta => ({ cor: cor(hex), pad: PAD.liso });
/** O topo das paredes cortadas: escuro, como num corte de arquiteto. */
const TOPO: Tinta = lisa("#2C2B33");
const LAJE_COR = lisa("#DCD3C4");
const acabamento = (id: IdAcab | null): Tinta => (id ? { cor: cor(corDoAcabamento(id)), pad: padDoAcab(id) } : lisa(COR_FORA));

function corteDo(m: Pick<Muro, "eixo" | "salaMais" | "salaMenos" | "fixo">): Corte {
  const n = m.eixo === "x" ? ([0, 1] as const) : ([1, 0] as const);
  // sem salas (uma vedação) não tapa nada
  return [n[0], n[1], m.salaMais && !m.fixo ? 1 : 0, m.salaMenos && !m.fixo ? 1 : 0];
}

function muro(g: Malha, m: Muro) {
  const e = m.esp / 2, corte = corteDo(m), mais = acabamento(m.mais), menos = acabamento(m.menos);
  const f = { base: m.y0, corte, dentroP: m.salaMais ? (m.y0 === 0 ? 0.6 : 1) : 0, dentroN: m.salaMenos ? (m.y0 === 0 ? 0.6 : 1) : 0 };
  const verga = m.y0 > 0 ? lisa("#E9E1D2") : undefined, topo = m.peitoril ? lisa("#F5EFE4") : TOPO;
  if (m.eixo === "x") {
    g.caixa(m.de, m.y0, m.c - e, m.ate, m.y1, m.c + e, { zp: mais, zn: menos, topo, fundo: verga }, f);
    g.caixa(m.de, m.y0, m.c - e, m.ate, m.y1, m.c + e, { xp: menos, xn: menos }, { ...f, dentroP: 0, dentroN: 0 });
  } else {
    g.caixa(m.c - e, m.y0, m.de, m.c + e, m.y1, m.ate, { xp: mais, xn: menos, topo, fundo: verga }, f);
    g.caixa(m.c - e, m.y0, m.de, m.c + e, m.y1, m.ate, { zp: menos, zn: menos }, { ...f, dentroP: 0, dentroN: 0 });
  }
}

const PORTAS: Record<string, { folha: string; aro: string; vidro?: boolean; pad: number }> = {
  madeira: { folha: "#C69560", aro: "#F2EBDD", pad: PAD.madeiraMovel }, branca: { folha: "#F1ECE1", aro: "#F7F2E8", pad: PAD.liso },
  vidro: { folha: "#A8D4F2", aro: "#3A3F48", vidro: true, pad: PAD.liso }, metal: { folha: "#8E969F", aro: "#6C747D", pad: PAD.liso },
  aberta: { folha: "#F1ECE1", aro: "#EFE8DA", pad: PAD.liso },
};
const JANELAS: Record<string, { aro: string; quadricula?: boolean }> = { branca: { aro: "#FBF9F4" }, preta: { aro: "#2B2F36" }, madeira: { aro: "#A9794A" }, quadricula: { aro: "#F1ECE2", quadricula: true } };

/** Uma porta ou uma janela: aro, folha e vidro, nas coordenadas da parede (u ao longo dela, w através). */
function vao(g: Malha, v: Malha, a: Vao) {
  const corte = corteDo({ eixo: a.eixo, salaMais: a.salaMais, salaMenos: a.salaMenos });
  const bloco = (m: Malha, u0: number, y0: number, w0: number, u1: number, y1: number, w1: number, t: Tinta, dentro = 0.95) => {
    const f = { base: y0, corte, dentro };
    const faces = { xp: t, xn: t, zp: t, zn: t, topo: t, fundo: t };
    if (a.eixo === "x") m.caixa(a.x + u0, y0, a.z + w0, a.x + u1, y1, a.z + w1, faces, f);
    else m.caixa(a.x + w0, y0, a.z + u0, a.x + w1, y1, a.z + u1, faces, f);
  };
  const L = a.larg / 2, e = a.esp / 2 + 0.02, T = Math.min(a.topo, ALTURA_MURO - 0.01);
  if (a.tipo === "porta") {
    const s = PORTAS[a.estilo ?? "madeira"] ?? PORTAS.madeira!, aro = lisa(s.aro), folha: Tinta = { cor: cor(s.folha), pad: s.pad };
    bloco(g, -L, 0, -e, -L + 0.06, T, e, aro); bloco(g, L - 0.06, 0, -e, L, T, e, aro); bloco(g, -L + 0.06, T - 0.06, -e, L - 0.06, T, e, aro);
    // uma passagem é só o vão; uma porta larga tem mais do que uma folha
    if (a.estilo === "aberta") return;
    const n = a.larg <= 1.25 ? 1 : a.larg <= 2.6 ? 2 : Math.ceil(a.larg / 1.2), F = (a.larg - 0.12) / n, preto = lisa("#3A3F48");
    for (let i = 0; i < n; i++) {
      const x0 = -L + 0.06 + i * F, x1 = x0 + F, puxaDir = n === 1 || i % 2 === 0, m = (T - 0.07) * 0.5;
      if (s.vidro) {
        for (const [u0, u1] of [[x0, x0 + 0.07], [x1 - 0.07, x1]] as const) bloco(g, u0, 0.02, -0.025, u1, T - 0.06, 0.025, preto);
        bloco(g, x0 + 0.07, 0.02, -0.025, x1 - 0.07, 0.14, 0.025, preto);
        bloco(v, x0 + 0.07, 0.14, -0.012, x1 - 0.07, T - 0.08, 0.012, lisa("#BFE0F0"));
      } else {
        bloco(g, x0 + (i ? 0.004 : 0), 0.015, -0.03, x1, T - 0.07, 0.03, folha);
        if (F > 0.4) { bloco(g, x0 + 0.11, 0.25, -0.042, x1 - 0.11, m - 0.07, 0.042, folha); bloco(g, x0 + 0.11, m + 0.08, -0.042, x1 - 0.11, T - 0.2, 0.042, folha); }
      }
      if (puxaDir) bloco(g, x1 - 0.14, 1.0, -0.085, x1 - 0.04, 1.035, 0.085, lisa("#C9A35A")); else bloco(g, x0 + 0.04, 1.0, -0.085, x0 + 0.14, 1.035, 0.085, lisa("#C9A35A"));
    }
  } else {
    const s = JANELAS[a.estilo ?? "branca"] ?? JANELAS.branca!, aro = lisa(s.aro), b = a.base, alto = T - b;
    if (b > 0.05) bloco(g, -L - 0.05, b - 0.03, -e - 0.05, L + 0.05, b + 0.02, e + 0.05, lisa("#EFE8DA"));
    bloco(g, -L, b, -0.05, -L + 0.06, T, 0.05, aro); bloco(g, L - 0.06, b, -0.05, L, T, 0.05, aro);
    bloco(g, -L + 0.06, b, -0.05, L - 0.06, b + 0.07, 0.05, aro); bloco(g, -L + 0.06, T - 0.06, -0.05, L - 0.06, T, 0.05, aro);
    // um prumo ao meio numa janela; numa montra, um a cada metro e meio
    const n = a.larg < 0.8 ? 1 : Math.max(2, Math.round(a.larg / 1.5)), F = a.larg / n;
    for (let i = 1; i < n; i++) bloco(g, -L + i * F - 0.025, b + 0.07, -0.04, -L + i * F + 0.025, T - 0.06, 0.04, aro);
    if (s.quadricula) {
      const q = Math.max(1, Math.round(alto / 0.65));
      for (let k = 1; k < q; k++) bloco(g, -L + 0.06, b + (alto * k) / q - 0.017, -0.03, L - 0.06, b + (alto * k) / q + 0.017, 0.03, aro);
      for (let i = 0; i < n; i++) bloco(g, -L + (i + 0.5) * F - 0.015, b + 0.07, -0.03, -L + (i + 0.5) * F + 0.015, T - 0.06, 0.03, aro);
    }
    bloco(v, -L + 0.06, b + 0.07, -0.012, L - 0.06, T - 0.06, 0.012, lisa("#A9D3EA"));
  }
}

/** Uma escada (dois lanços a direito, com guarda) ou a caixa de um elevador. */
function ligacao(g: Malha, v: Malha, l: LigacaoC) {
  const r = pegadaDaLigacao(l), larg = l.tipo === "escada" ? 1.5 : 2, prof = l.tipo === "escada" ? 3 : 2;
  const cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2, a = (l.rot * Math.PI) / 180, co = Math.round(Math.cos(a)), se = Math.round(Math.sin(a));
  const bloco = (m: Malha, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, t: Tinta) => {
    const p = [x0 * co - z0 * se, x0 * se + z0 * co, x1 * co - z1 * se, x1 * se + z1 * co] as const;
    m.caixa(cx + Math.min(p[0], p[2]), y0, cz + Math.min(p[1], p[3]), cx + Math.max(p[0], p[2]), y1, cz + Math.max(p[1], p[3]), { xp: t, xn: t, zp: t, zn: t, topo: t, fundo: t }, { dentro: 0.95 });
  };
  const w = larg / 2, d = prof / 2;
  if (l.tipo === "escada") {
    const n = 15, h = ANDAR / n, q = prof / n, degrau: Tinta = { cor: cor("#D6B083"), pad: PAD.madeiraMovel }, betao = lisa("#EDE5D6"), guarda = lisa("#2F3440");
    for (let i = 0; i < n; i++) {
      const z = -d + i * q, y = (i + 1) * h;
      bloco(g, -w + 0.09, Math.max(0, y - 0.34), z, w - 0.09, y - 0.045, z + q, betao);
      bloco(g, -w + 0.05, y - 0.045, z - 0.025, w - 0.05, y, z + q, degrau);
      if (i % 3 === 1) for (const x of [-w + 0.06, w - 0.084]) bloco(g, x, y, z + q / 2 - 0.012, x + 0.024, y + 0.9, z + q / 2 + 0.012, guarda);
    }
    // o corrimão, inclinado e inteiro
    const R = (x: number, y: number, z: number): [number, number, number] => [cx + x * co - z * se, y, cz + x * se + z * co], az: Tinta = lisa("#4462FF");
    const V = (x: number, y: number, z: number): [number, number, number] => [x * co - z * se, y, x * se + z * co], uv0 = [0, 0, 1, 0, 1, 1, 0, 1] as const, L = Math.hypot(ANDAR, prof), ny = prof / L, nz = -ANDAR / L;
    for (const x of [-w + 0.045, w - 0.105]) {
      const x1 = x + 0.06, y0 = h + 0.86, y1 = ANDAR + h * 0.4 + 0.86, e = 0.055;
      g.quad(R(x, y0 + e, -d), R(x, y1 + e, d), R(x1, y1 + e, d), R(x1, y0 + e, -d), V(0, ny, nz), uv0, az, { dentro: 0.95 });
      g.quad(R(x1, y0, -d), R(x1, y0 + e, -d), R(x1, y1 + e, d), R(x1, y1, d), V(1, 0, 0), uv0, az, { dentro: 0.95 });
      g.quad(R(x, y0 + e, -d), R(x, y0, -d), R(x, y1, d), R(x, y1 + e, d), V(-1, 0, 0), uv0, az, { dentro: 0.95 });
      g.quad(R(x1, y0, -d), R(x1, y1, d), R(x, y1, d), R(x, y0, -d), V(0, -ny, -nz), uv0, az, { dentro: 0.95 });
    }
  } else {
    const aro = lisa("#3A3F48"), aco = lisa("#C9CED4"), H = ANDAR - 0.02;
    for (const [x, z] of [[-w, -d], [w - 0.09, -d], [-w, d - 0.09], [w - 0.09, d - 0.09]] as const) bloco(g, x, 0, z, x + 0.09, H, z + 0.09, aro);
    bloco(g, -w + 0.09, 0, -d, w - 0.09, H, -d + 0.05, lisa("#E7E1D5"));
    bloco(v, -w + 0.02, 0.08, -d + 0.09, -w + 0.05, H - 0.05, d - 0.09, lisa("#BFE0F0")); bloco(v, w - 0.05, 0.08, -d + 0.09, w - 0.02, H - 0.05, d - 0.09, lisa("#BFE0F0"));
    bloco(g, -w + 0.2, 0.03, -d + 0.2, w - 0.2, 0.1, d - 0.16, aco); bloco(g, -w + 0.2, 2.25, -d + 0.2, w - 0.2, 2.33, d - 0.16, aco);
    bloco(g, -w + 0.2, 0.1, -d + 0.2, w - 0.2, 2.25, -d + 0.24, lisa("#4462FF"));
    bloco(g, -w + 0.09, 2.2, d - 0.09, w - 0.09, H, d - 0.03, aro);
    bloco(g, -w + 0.09, 0, d - 0.07, -w + 0.45, 2.2, d - 0.04, aco); bloco(g, w - 0.45, 0, d - 0.07, w - 0.09, 2.2, d - 0.04, aco);
    bloco(g, w - 0.075, 1.0, d - 0.01, w - 0.02, 1.2, d + 0.015, lisa("#F2C230"));
  }
}

/** O telhado de uma zona retangular, com beiral. */
function telhado(g: Malha, z: Ret, c: Construcao, y: number) {
  const t = c.telhado ?? TELHADO_POR_OMISSAO, telha: Tinta = { cor: cor(corDaTelha(t.cor)), pad: padDaTelha[t.cor] }, b = 0.45;
  const branco = lisa("#F1EADC");
  if (t.forma === "plano") {
    const m = 0.1;
    g.caixa(z.x0 - m, y, z.z0 - m, z.x1 + m, y + 0.2, z.z1 + m, { xp: branco, xn: branco, zp: branco, zn: branco, topo: { cor: cor("#C9C2B4"), pad: PAD.cimento }, fundo: branco });
    const p = 0.16, h = 0.62;
    const faces = { xp: branco, xn: branco, zp: branco, zn: branco, topo: lisa(corDaTelha(t.cor)) };
    g.caixa(z.x0 - m, y + 0.2, z.z0 - m, z.x1 + m, y + h, z.z0 - m + p, faces); g.caixa(z.x0 - m, y + 0.2, z.z1 + m - p, z.x1 + m, y + h, z.z1 + m, faces);
    g.caixa(z.x0 - m, y + 0.2, z.z0 - m + p, z.x0 - m + p, y + h, z.z1 + m - p, faces); g.caixa(z.x1 + m - p, y + 0.2, z.z0 - m + p, z.x1 + m, y + h, z.z1 + m - p, faces);
    return;
  }
  const x0 = z.x0 - b, x1 = z.x1 + b, z0 = z.z0 - b, z1 = z.z1 + b, dx = x1 - x0, dz = z1 - z0, aoX = dx >= dz;
  const meio = (aoX ? dz : dx) / 2, inc = 0.52, h = Math.min(meio * inc, 3.4), y0 = y + 0.04, topo = y0 + h, comp = Math.hypot(meio, h);
  const quatro = t.forma === "quatro_aguas", rec = quatro ? Math.min(meio, (aoX ? dx : dz) / 2) : 0;
  // o forro e a testa
  g.caixa(x0, y - 0.06, z0, x1, y0, z1, { xp: branco, xn: branco, zp: branco, zn: branco, fundo: branco });
  // P troca os eixos quando a cumeeira corre em z: (u ao longo, w através)
  const P = (u: number, yy: number, w: number): [number, number, number] => (aoX ? [x0 + u, yy, (z0 + z1) / 2 + w] : [(x0 + x1) / 2 + w, yy, z1 - u]);
  const N = (u: number, yy: number, w: number): [number, number, number] => { const m = Math.hypot(u, yy, w); return aoX ? [u / m, yy / m, w / m] : [w / m, yy / m, -u / m]; };
  const U = aoX ? dx : dz;
  g.quad(P(0, y0, meio), P(U, y0, meio), P(U - rec, topo, 0), P(rec, topo, 0), N(0, meio, h), [0, 0, U, 0, U - rec, comp, rec, comp], telha);
  g.quad(P(U, y0, -meio), P(0, y0, -meio), P(rec, topo, 0), P(U - rec, topo, 0), N(0, meio, -h), [U, 0, 0, 0, rec, comp, U - rec, comp], telha);
  const pt: Tinta = quatro ? telha : acabamento(c.fachada ?? null), nx = quatro ? h : 1, ny = quatro ? rec : 0;
  g.tri(P(0, y0, -meio), P(0, y0, meio), P(rec, topo, 0), N(-nx, ny, 0), [-meio, 0, meio, 0, 0, quatro ? Math.hypot(rec, h) : h], pt);
  g.tri(P(U, y0, meio), P(U, y0, -meio), P(U - rec, topo, 0), N(nx, ny, 0), [-meio, 0, meio, 0, 0, quatro ? Math.hypot(rec, h) : h], pt);
  // a cumeeira
  const c0 = P(rec - 0.05, topo - 0.05, -0.09), c1 = P(U - rec + 0.05, topo + 0.07, 0.09);
  const cum: Tinta = { cor: cor(corDaTelha(t.cor)), pad: PAD.liso };
  g.caixa(Math.min(c0[0], c1[0]), c0[1], Math.min(c0[2], c1[2]), Math.max(c0[0], c1[0]), c1[1], Math.max(c0[2], c1[2]), { xp: cum, xn: cum, zp: cum, zn: cum, topo: cum });
}

export interface MalhasAndar { estrutura: THREE.BufferGeometry; vidro: THREE.BufferGeometry | null; telhado: THREE.BufferGeometry | null; rede: Rede }

/** As malhas de um andar, com y = 0 no chão dele. */
export function malhasDoAndar(c: Construcao, p: PisoC, terreo: boolean): MalhasAndar {
  const g = new Malha(), v = new Malha(), t = new Malha();
  const rede = redeDoPiso(p, c.fachada ?? null), buracos = buracosDoPiso(c, p.nivel);
  for (const s of p.salas) {
    const chao: Tinta = { cor: cor(corDoChao(s.chao)), pad: padDoChao(s.chao) };
    for (const r of chaoDaSala(s, buracos)) g.caixa(r.x0, -LAJE, r.z0, r.x1, 0, r.z1, { topo: chao, fundo: LAJE_COR }, { dentro: s.aberta ? 0 : 0.95 });
    // a testa da laje, à volta da sala (uma faixa fina, com a espessura das paredes)
    const e = 0.1;
    g.caixa(s.x - e, -LAJE, s.z - e, s.x + s.larg + e, -0.002, s.z + s.prof + e, { xp: LAJE_COR, xn: LAJE_COR, zp: LAJE_COR, zn: LAJE_COR });
    if (terreo) g.caixa(s.x - 0.28, -LAJE, s.z - 0.28, s.x + s.larg + 0.28, -0.1, s.z + s.prof + 0.28, { xp: LAJE_COR, xn: LAJE_COR, zp: LAJE_COR, zn: LAJE_COR, topo: { cor: cor("#D5CCBC"), pad: PAD.cimento } });
  }
  for (const b of buracos) for (const [x0, z0, x1, z1] of [[b.x0 - 0.05, b.z0 - 0.05, b.x1 + 0.05, b.z0], [b.x0 - 0.05, b.z1, b.x1 + 0.05, b.z1 + 0.05], [b.x0 - 0.05, b.z0, b.x0, b.z1], [b.x1, b.z0, b.x1 + 0.05, b.z1]] as const)
    g.caixa(x0, -LAJE, z0, x1, 0.03, z1, { xp: LAJE_COR, xn: LAJE_COR, zp: LAJE_COR, zn: LAJE_COR, topo: lisa("#4462FF") }, { dentro: 0.95 });
  semTapadas(rede.muros, p).forEach((m) => muro(g, m));
  rede.vaos.forEach((a) => vao(g, v, a));
  for (const w of rede.tortos) {
    const dx = w.x2 - w.x1, dz = w.z2 - w.z1, L = Math.hypot(dx, dz), nx = -dz / L, nz = dx / L, e = w.esp / 2, corte: Corte = [nx, nz, w.dentro ? 1 : 0, w.dentro ? 1 : 0];
    const A = (s: number, y: number, u: number): [number, number, number] => [w.x1 + (dx / L) * s + nx * u, y, w.z1 + (dz / L) * s + nz * u];
    const H = ALTURA_MURO, f = { corte, dentro: w.dentro ? 0.6 : 0 };
    g.quad(A(0, 0, e), A(L, 0, e), A(L, H, e), A(0, H, e), [nx, 0, nz], [0, 0, L, 0, L, H, 0, H], acabamento(w.a), f);
    g.quad(A(L, 0, -e), A(0, 0, -e), A(0, H, -e), A(L, H, -e), [-nx, 0, -nz], [L, 0, 0, 0, 0, H, L, H], acabamento(w.b), f);
    g.quad(A(0, H, e), A(L, H, e), A(L, H, -e), A(0, H, -e), [0, 1, 0], [0, 0, L, 0, L, 1, 0, 1], TOPO, { ...f, topo: true });
    g.quad(A(L, 0, e), A(L, 0, -e), A(L, H, -e), A(L, H, e), [dx / L, 0, dz / L], [0, 0, 1, 0, 1, H, 0, H], acabamento(w.a), f);
    g.quad(A(0, 0, -e), A(0, 0, e), A(0, H, e), A(0, H, -e), [-dx / L, 0, -dz / L], [0, 0, 1, 0, 1, H, 0, H], acabamento(w.a), f);
  }
  (p.ligacoes ?? []).forEach((l) => ligacao(g, v, l));
  for (const z of zonasDoEdificio(c.pisos).get(p.nivel) ?? []) telhado(t, z, c, ALTURA_MURO);
  return { estrutura: g.geometria(), vidro: v.vazia ? null : v.geometria(), telhado: t.vazia ? null : t.geometria(), rede };
}
