// BMLar Beta: o desenho 3D do que se constrói num piso, em geometrias fundidas (uma malha para as paredes todas, outra para os
// vidros, outra para as lajes, outra para as escadas e os elevadores). Importa three: só entra nos ficheiros do 3D.
// As contas de onde ficam as paredes, as portas e as janelas são as de regrasConstrucao.ts (pecasDaParede); aqui só se desenha.
// Tudo em coordenadas absolutas do piso, com o chão em y = 0 (quem usa põe o grupo à altura do piso).
import * as THREE from "three";
import { Malha, geometriaDoChao } from "./geometrias";
import { alturasDoPiso, ladoDoSegmento, type Vista } from "./regrasAcabamentos";
import {
  COR_FORA, MEDIDAS_LIGACAO, PEITORIL, chaoDaSala, corDaTelha, corDoAcabamento, ePadrao, pecasDaParede, projetar, segmentosDoPiso,
  type AberturaC, type IdAcab, type IdChao, type IdPadrao, type LigacaoC, type PisoC, type Ret, type SalaC, type TelhadoC,
} from "./regrasConstrucao";
import { LADRILHO, LADRILHO_PAREDE } from "./texturas";
import { ESTILOS_JANELA, ESTILOS_PORTA } from "./regrasVariantes";

/** A espessura com que as paredes se desenham (um nada mais do que a das regras: fica com mais corpo). */
export const ESP_DESENHO = 0.12;
/** A altura do vão de uma porta e do cimo de uma janela. */
export const ALT_VAO = 2.05;
/** Abaixo disto as paredes estão «em baixo»: vê-se o rasto da parede e a marca das portas e das janelas. */
export const ALT_RASTO = 0.5;
/** A altura a que o chão das salas se desenha acima do nível do piso (por cima da grelha e do relvado). */
export const Y_CHAO = 0.006;
const ALT_RODAPE = 0.09;
/** A folga com que a metade de fora de uma parede fica mais pequena (cabe dentro da parede da sala vizinha, sem as duas a piscar). */
const F = 0.004;
const ABRE = (70 * Math.PI) / 180;

const cor = (hex: string) => new THREE.Color(hex);
const AZUL = cor("#4462FF");
const CLARAO = cor("#DCE3FF");
const FORA = cor(COR_FORA);
/** A cor dos vértices de uma face com padrão: branca (a cor vem da textura). */
const SEM_TOM = cor("#FFFFFF");
const BRANCO = cor("#FBF9F4");
const ARO = cor("#F3EDE0");
const FOLHA = cor("#D2A671");
const FOLHA_TOPO = cor("#B58B58");
const SOLEIRA = cor("#B9A789");
const METAL = cor("#4A4F59");
const VIDRO = cor("#A8D4F2");
const VIDRO_RASTO = cor("#7DBDE8");
const LAJE = cor("#F1EBDD");
const DEGRAU = cor("#D7AE7A");
const ESPELHO = cor("#F3ECDD");
const BANZO = cor("#FBF7EE");
const CORRIMAO = cor("#8A6740");
const ACO = cor("#D3D9E0");
const ACO_PORTA = cor("#AEB7C2");
const CHAO_CABINE = cor("#7E8794");

/** As cores de cada estilo de porta e de janela (regrasVariantes). */
const COR_FOLHA: Record<string, THREE.Color> = Object.fromEntries(ESTILOS_PORTA.map((e) => [e.id, cor(e.cor)]));
const COR_CAIXILHO: Record<string, THREE.Color> = Object.fromEntries(ESTILOS_JANELA.map((e) => [e.id, cor(e.cor)]));
/** O estilo da porta ou da janela mais perto de (x, z) (a que abriu aquele vão), ou null. */
function estiloDoVao(aberturas: readonly AberturaC[], tipo: "porta" | "janela", x: number, z: number): string | null {
  let melhor: AberturaC | null = null, d = 1.2;
  for (const a of aberturas) {
    if (a.tipo !== tipo) continue;
    const dd = Math.hypot(a.x - x, a.z - z);
    if (dd < d) { d = dd; melhor = a; }
  }
  return melhor?.estilo ?? null;
}

/** O cimo de uma parede e o rodapé: a cor da tinta, mais escura. */
const maisEscura = (c: THREE.Color, f: number) => c.clone().multiplyScalar(f);

type Tramo = { de: number; ate: number; tipo: "cheia" | "janela" | "porta" };

/** Uma parede em troços ao longo dela: parede cheia, janela ou porta (o que as regras deixam em aberto é uma porta). */
function tramos(seg: { x1: number; z1: number; x2: number; z2: number }, comp: number, ux: number, uz: number, aberturas: readonly AberturaC[]): Tramo[] {
  const REF = 2.6; // a altura só serve para distinguir o peitoril da parede inteira
  const ocupados: Tramo[] = [];
  for (const pc of pecasDaParede(seg, aberturas, REF)) {
    if (pc.tipo === "folha" || (pc.tipo === "parede" && pc.alt < REF - 0.01)) continue;
    const s = (pc.x - seg.x1) * ux + (pc.z - seg.z1) * uz;
    ocupados.push({ de: s - pc.comp / 2, ate: s + pc.comp / 2, tipo: pc.tipo === "vidro" ? "janela" : "cheia" });
  }
  ocupados.sort((a, b) => a.de - b.de);
  const out: Tramo[] = [];
  let cursor = 0;
  for (const t of ocupados) {
    if (t.ate <= cursor + 0.005) continue;
    if (t.de - cursor > 0.2) { out.push({ de: cursor, ate: t.de, tipo: "porta" }); cursor = t.de; }
    out.push({ de: cursor, ate: t.ate, tipo: t.tipo }); // encosta ao troço anterior (os milímetros do arredondamento não abrem frestas)
    cursor = t.ate;
  }
  if (comp - cursor > 0.2) out.push({ de: cursor, ate: comp, tipo: "porta" });
  else if (out.length) out[out.length - 1]!.ate = comp;
  return out;
}

/** O que as paredes precisam de um piso (as regras só leem isto). */
export type Esqueleto = Pick<PisoC, "salas" | "paredes" | "aberturas">;

export interface RealceParedes {
  /** As salas a realçar (a escolhida no «Construir»; a do ativo escolhido na ficha). */
  salas: readonly (string | null | undefined)[];
  /** A parede solta escolhida. */
  parede: string | null;
}

/**
 * As paredes de um piso: uma geometria opaca (paredes com a tinta de cada sala, rodapés, aros, folhas das portas, caixilhos) e
 * outra translúcida (os vidros; com as paredes em baixo, o varrimento das portas).
 *  - a parede de uma sala tem duas metades: a de dentro leva a tinta da sala; a de fora, a cor de fora. Duas salas encostadas
 *    ficam cada uma com a sua cor do seu lado;
 *  - `alt` é a altura a que as paredes se mostram: em baixo (rasto), a meio (cortadas) ou em cima (com a padieira por cima dos vãos).
 */
export interface MalhasParedes {
  opaca: THREE.BufferGeometry | null;
  vidro: THREE.BufferGeometry | null;
  /** As faces com padrão (tijolo, pedra, papel...): uma geometria por padrão, com coordenadas de textura em metros. */
  padroes: { id: IdPadrao; geo: THREE.BufferGeometry }[];
}

export function malhasDasParedes(piso: Esqueleto, altBase: number, realce: RealceParedes, fachada: IdAcab | null = null, recorte: { vista: Vista; baixa: number } | null = null): MalhasParedes {
  const op = new Malha(), vd = new Malha();
  const comPadrao = new Map<IdPadrao, Malha>();
  /** A malha onde vai uma face com este acabamento: a dos padrões (com textura) ou a de sempre. */
  const malhaDe = (acab: IdAcab | null): Malha => {
    if (!ePadrao(acab)) return op;
    let m = comPadrao.get(acab);
    if (!m) { m = new Malha(LADRILHO_PAREDE[acab] ?? 1); comPadrao.set(acab, m); }
    return m;
  };
  /** A cor dos vértices de uma face: a da tinta, ou branca se a textura do padrão a traz. */
  const corDe = (acab: IdAcab | null, semNada: THREE.Color) => (ePadrao(acab) ? SEM_TOM.clone() : acab ? cor(corDoAcabamento(acab)) : semNada.clone());
  const e = ESP_DESENHO;
  // com as paredes recortadas, cada parede tem a sua altura (as da frente em baixo, as do fundo inteiras)
  const alturaDe = alturasDoPiso(piso, recorte?.vista ?? null, altBase, recorte?.baixa ?? altBase);
  const salas = new Map(piso.salas.map((s) => [s.id, s]));
  const soltas = new Map(piso.paredes.map((w) => [w.id, w]));
  // Duas salas encostadas têm cada uma a sua parede no mesmo sítio: a porta entre elas abre-se nas duas, mas o aro, a soleira e a
  // folha desenham-se uma vez só (senão ficavam duas portas, uma para cada lado).
  const portasFeitas = new Set<string>();
  for (const seg of segmentosDoPiso(piso as PisoC)) {
    const dx = seg.x2 - seg.x1, dz = seg.z2 - seg.z1, comp = Math.hypot(dx, dz);
    if (comp < 0.05) continue;
    const alt = alturaDe(seg), rasto = alt < ALT_RASTO;
    const ux = dx / comp, uz = dz / comp, ang = Math.atan2(dz, dx);
    const sala = seg.salaId ? salas.get(seg.salaId) : undefined;
    // «dentro» é o lado do centro da sala (numa parede solta tanto faz)
    const lado = sala && (sala.x + sala.larg / 2 - seg.x1) * -uz + (sala.z + sala.prof / 2 - seg.z1) * ux < 0 ? -1 : 1;
    const dnx = -uz * lado, dnz = ux * lado;
    const destacada = sala ? realce.salas.includes(sala.id) : !!seg.paredeId && realce.parede === seg.paredeId;
    // os acabamentos das duas faces: numa sala, o de dentro (o do lado, ou a tinta da sala) e o de fora (o do lado, ou o da fachada);
    // numa parede solta, o de cada face (a 0 fica do lado da normal, que é «dentro» com lado = 1)
    const ladoSala = sala ? ladoDoSegmento(sala, seg) : null;
    const solta = seg.paredeId ? soltas.get(seg.paredeId) : undefined;
    const acabDentro: IdAcab | null = sala ? (ladoSala != null ? sala.dentro?.[ladoSala] : null) ?? sala.tinta ?? null : solta?.acab?.[0] ?? null;
    const acabFora: IdAcab | null = sala ? (ladoSala != null ? sala.fora?.[ladoSala] : null) ?? fachada : solta?.acab?.[1] ?? null;
    const duasFaces = !!sala || !!(solta?.acab?.[0] || solta?.acab?.[1]);
    const tinta = corDe(acabDentro, cor(corDoAcabamento("branco")));
    const fora = sala ? corDe(acabFora, FORA) : corDe(acabFora, cor(corDoAcabamento("branco")));
    if (destacada) { tinta.lerp(AZUL, sala ? 0.3 : 0.6); fora.lerp(AZUL, 0.3); }
    const topo = maisEscura(tinta, 0.74), foraTopo = maisEscura(fora, 0.74);
    const rodape = maisEscura(cor(corDoAcabamento(acabDentro ?? "branco")), 0.7), rodapeFora = maisEscura(cor(corDoAcabamento(acabFora ?? "branco")), 0.7);
    const malhaDentro = malhaDe(acabDentro), malhaFora = malhaDe(acabFora);
    /** O ponto a `s` metros do início da parede e a `d` metros para dentro. */
    const P = (s: number, d: number): [number, number] => [seg.x1 + ux * s + dnx * d, seg.z1 + uz * s + dnz * d];
    const peca = (alvo: Malha, s: number, d: number, y0: number, c: number, h: number, esp: number, lados: THREE.Color, cimo: THREE.Color | null = lados, a = ang) => {
      const [x, z] = P(s, d);
      alvo.caixa(x, y0, z, c, h, esp, a, lados, cimo);
    };
    /** Um troço de parede cheia, de y0 a y1. */
    const muro = (de: number, ate: number, y0: number, y1: number, comRodape: boolean) => {
      const h = y1 - y0, m = (de + ate) / 2;
      if (h <= 0.002 || ate - de < 0.005) return;
      if (!duasFaces) {
        peca(op, m, 0, y0, ate - de, h - 0.002, e, tinta, topo);
        if (comRodape) for (const d of [-1, 1]) peca(op, m, d * (e / 2 + 0.004), y0, ate - de, ALT_RODAPE, 0.02, rodape);
        return;
      }
      peca(malhaDentro, m, e / 4, y0, ate - de, h, e / 2, tinta, topo);
      // a metade de fora: numa sala, fecha o canto (estica até à ponta da parede vizinha) e é um nada mais pequena do que a de dentro
      const d0 = sala && de < 0.02 ? -(e / 2 - F) : de, d1 = sala && ate > comp - 0.02 ? comp + e / 2 - F : ate;
      peca(malhaFora, (d0 + d1) / 2, -(0.002 + e / 2 - F) / 2, y0, d1 - d0, h - F, e / 2 - F - 0.002, fora, foraTopo);
      if (comRodape) peca(op, m, e / 2 + 0.004, y0, ate - de, ALT_RODAPE, 0.02, rodape);
      if (comRodape && !sala) peca(op, m, -(e / 2 + 0.004), y0, ate - de, ALT_RODAPE, 0.02, rodapeFora);
    };
    for (const t of tramos(seg, comp, ux, uz, piso.aberturas)) {
      const m = (t.de + t.ate) / 2, larg = t.ate - t.de;
      if (t.tipo === "cheia") { muro(t.de, t.ate, 0, alt, !rasto); continue; }
      if (t.tipo === "janela") {
        if (rasto) {
          muro(t.de, t.ate, 0, alt, false);
          peca(op, m, 0, alt, larg - 0.06, 0.025, e * 0.55, VIDRO_RASTO);
          for (const s of [t.de + 0.03, t.ate - 0.03]) peca(op, s, 0, 0, 0.06, alt + 0.03, e + 0.03, BRANCO);
          continue;
        }
        muro(t.de, t.ate, 0, Math.min(PEITORIL, alt), true);
        if (alt <= PEITORIL + 0.1) continue;
        const cimo = Math.min(alt, ALT_VAO), fechada = alt >= ALT_VAO + 0.05;
        const y0 = PEITORIL + 0.04, h = cimo - y0 - (fechada ? 0.05 : 0);
        const [jx, jz] = P(m, 0);
        const estiloJ = estiloDoVao(piso.aberturas, "janela", jx, jz);
        const caixilho = (estiloJ && COR_CAIXILHO[estiloJ]) || BRANCO;
        peca(op, m, 0, PEITORIL, larg + 0.06, 0.04, e + 0.07, BRANCO); // o peitoril
        for (const s of [t.de + 0.025, t.ate - 0.025]) peca(op, s, 0, y0, 0.05, h, e * 0.75, caixilho); // as ombreiras
        peca(op, m, 0, y0, 0.035, h, 0.05, caixilho); // o pinázio ao meio
        if (estiloJ === "quadricula") {
          // a quadrícula: travessas a cada terço e mais dois pinázios
          for (const f of [1 / 3, 2 / 3]) peca(op, m, 0, y0 + h * f, larg - 0.06, 0.03, 0.05, caixilho);
          for (const f of [0.25, 0.75]) peca(op, t.de + larg * f, 0, y0, 0.03, h, 0.05, caixilho);
        }
        if (fechada) { peca(op, m, 0, cimo - 0.05, larg, 0.05, e * 0.75, caixilho); muro(t.de, t.ate, cimo, alt, false); }
        peca(vd, m, 0, y0, larg - 0.1, h, 0.03, VIDRO);
        continue;
      }
      // a porta: o aro, a soleira e a folha. Fechada, no plano da parede; com as paredes em baixo, aberta para dentro com o
      // varrimento no chão (como numa planta).
      const vao = Math.min(alt, ALT_VAO), fechada = alt >= ALT_VAO + 0.05;
      if (fechada) muro(t.de, t.ate, vao, alt, false);
      const [cx, cz] = P(m, 0);
      const chave = `${Math.round(cx * 20)}:${Math.round(cz * 20)}`;
      if (portasFeitas.has(chave)) continue;
      portasFeitas.add(chave);
      const altAro = rasto ? alt + 0.03 : vao;
      for (const s of [t.de + 0.025, t.ate - 0.025]) peca(op, s, 0, 0, 0.05, altAro, e + 0.03, ARO);
      peca(op, m, 0, 0, larg - 0.1, Y_CHAO + 0.008, e, SOLEIRA);
      if (fechada) peca(op, m, 0, vao - 0.05, larg - 0.1, 0.05, e + 0.03, ARO);
      const compFolha = larg - 0.1, angFolha = rasto ? ang + lado * ABRE : ang;
      const [hx, hz] = P(t.de + 0.05, 0);
      const altFolha = rasto ? alt : vao - (fechada ? 0.06 : 0) - 0.015;
      const estiloP = estiloDoVao(piso.aberturas, "porta", cx, cz);
      const fx = hx + (Math.cos(angFolha) * compFolha) / 2, fz = hz + (Math.sin(angFolha) * compFolha) / 2;
      if (estiloP === "vidro") {
        // folha de vidro com um caixilho fino de metal à volta
        vd.caixa(fx, 0.06, fz, compFolha - 0.08, altFolha - 0.1, 0.02, angFolha, VIDRO);
        for (const d of [-1, 1]) op.caixa(fx + Math.cos(angFolha) * d * (compFolha / 2 - 0.02), 0.015, fz + Math.sin(angFolha) * d * (compFolha / 2 - 0.02), 0.04, altFolha, 0.045, angFolha, METAL);
        for (const y of [0.015, 0.015 + altFolha - 0.05]) op.caixa(fx, y, fz, compFolha, 0.05, 0.045, angFolha, METAL);
      } else {
        const folha = (estiloP && COR_FOLHA[estiloP]) || FOLHA;
        op.caixa(fx, 0.015, fz, compFolha, altFolha, 0.045, angFolha, folha, estiloP ? maisEscura(folha, 0.8) : FOLHA_TOPO);
        if (estiloP === "metal" && altFolha > 1.1) {
          // a porta corta-fogo: a barra antipânico e o óculo
          for (const d of [-1, 1]) op.caixa(fx + dnx * d * 0.035, 1.0, fz + dnz * d * 0.035, compFolha * 0.75, 0.04, 0.03, angFolha, METAL);
        }
      }
      if (altFolha > 1.1) {
        // o puxador dos dois lados da folha fechada
        const px = hx + Math.cos(angFolha) * (compFolha - 0.1), pz = hz + Math.sin(angFolha) * (compFolha - 0.1);
        for (const d of [-1, 1]) op.caixa(px + dnx * d * 0.04, 0.98, pz + dnz * d * 0.04, 0.13, 0.035, 0.035, angFolha, METAL);
      }
      if (rasto) vd.leque(hx, hz, Y_CHAO + 0.012, compFolha, ang, angFolha, BRANCO);
    }
  }
  const padroes: MalhasParedes["padroes"] = [];
  comPadrao.forEach((m, id) => { const geo = m.geometria(); if (geo) padroes.push({ id, geo }); });
  return { opaca: op.geometria(), vidro: vd.geometria(), padroes };
}

// ---------------------------------------------------------------------------------------------------------------- telhado

/** Quanto o telhado sai para fora das paredes (o beiral). */
export const BEIRAL = 0.35;
/** A inclinação das águas (30 graus) e o máximo que um telhado sobe acima das paredes. */
const INCLINACAO = Math.tan((30 * Math.PI) / 180);
const SUBIDA_MAX = 3.2;
const FAIXA = cor("#F7F3EA");

type P3 = readonly [number, number, number];

/** As águas do telhado (com textura de telhas) e o resto (empenas, platibandas, rufos) de um piso. */
export interface MalhasTelhado { telhas: THREE.BufferGeometry | null; resto: THREE.BufferGeometry | null }

/**
 * O telhado das zonas de um piso que não têm nada por cima (regrasAcabamentos.zonasATelhar): um por retângulo, assente no cimo das
 * paredes (`base`). Duas águas ao comprido do lado maior, quatro águas, ou plano com platibanda. As águas levam as coordenadas da
 * textura em metros (ao longo do beiral e pela água acima); a cor da telha vai nos vértices.
 */
export function malhasDoTelhado(zonas: readonly Ret[], t: TelhadoC, base: number, fachada: IdAcab | null): MalhasTelhado {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], cores: number[] = [];
  const resto = new Malha();
  const telha = cor(corDaTelha(t.cor));
  const cumeeira = maisEscura(telha, 0.72);
  const parede = fachada ? cor(corDoAcabamento(fachada)) : FORA.clone();
  const LAMBRIM = 0.06; // a espessura que as águas mostram de lado

  /** Uma água: um polígono plano (3 ou 4 pontos), com o beiral na direção `ex,ez` e a subida na direção horizontal `sx,sz`. */
  const agua = (pts: readonly P3[], ex: number, ez: number, sx: number, sz: number, inc: number) => {
    const a = pts[0]!, b = pts[1]!, c = pts[2]!;
    let nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
    let ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
    let nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const nn = Math.hypot(nx, ny, nz) || 1;
    nx /= nn; ny /= nn; nz /= nn;
    const virar = ny < 0;
    if (virar) { nx = -nx; ny = -ny; nz = -nz; }
    const e0 = Math.min(...pts.map((p) => p[0] * sx + p[2] * sz));
    const cos = 1 / Math.sqrt(1 + inc * inc);
    const meter = (p: P3) => {
      pos.push(p[0], p[1], p[2]);
      nor.push(nx, ny, nz);
      uv.push(p[0] * ex + p[2] * ez, (p[0] * sx + p[2] * sz - e0) / cos);
      cores.push(telha.r, telha.g, telha.b);
    };
    for (let i = 1; i < pts.length - 1; i++) {
      const tri = virar ? [pts[0]!, pts[i + 1]!, pts[i]!] : [pts[0]!, pts[i]!, pts[i + 1]!];
      tri.forEach(meter);
    }
  };
  /** Um triângulo virado para fora (para longe de `centro`). */
  const triFora = (a: P3, b: P3, c: P3, centro: P3, cr: THREE.Color) => {
    const n = [(b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])];
    const fora = n[0]! * (a[0] - centro[0]) + n[1]! * (a[1] - centro[1]) + n[2]! * (a[2] - centro[2]) >= 0;
    if (fora) resto.tri(a, b, c, cr); else resto.tri(a, c, b, cr);
  };

  for (const z of zonas) {
    const w = z.x1 - z.x0, d = z.z1 - z.z0;
    if (w < 0.5 || d < 0.5) continue;
    const o = BEIRAL;
    if (t.forma === "plano") {
      const cx = (z.x0 + z.x1) / 2, cz = (z.z0 + z.z1) / 2;
      resto.caixa(cx, base, cz, w + 0.2, 0.14, d + 0.2, 0, maisEscura(parede, 0.92), maisEscura(telha, 1.05));
      // a platibanda à volta
      const pb = 0.45, ep = 0.16;
      for (const [x, zz, c, rot] of [[cx, z.z0 - 0.1 + ep / 2, w + 0.2, 0], [cx, z.z1 + 0.1 - ep / 2, w + 0.2, 0], [z.x0 - 0.1 + ep / 2, cz, d + 0.2 - ep * 2, Math.PI / 2], [z.x1 + 0.1 - ep / 2, cz, d + 0.2 - ep * 2, Math.PI / 2]] as const) {
        resto.caixa(x, base + 0.14, zz, c, pb, ep, rot, parede, FAIXA);
      }
      continue;
    }
    // ao comprido do lado maior: «a» é esse eixo, «b» o outro; mundo(a, b, y) dá o ponto
    const aoX = w >= d;
    const a0 = aoX ? z.x0 : z.z0, a1 = aoX ? z.x1 : z.z1, b0 = aoX ? z.z0 : z.x0, b1 = aoX ? z.z1 : z.x1;
    const mundo = (a: number, b: number, y: number): P3 => (aoX ? [a, y, b] : [b, y, a]);
    const ea: [number, number] = aoX ? [1, 0] : [0, 1], eb: [number, number] = aoX ? [0, 1] : [1, 0];
    const meio = (b1 - b0) / 2, bm = (b0 + b1) / 2;
    const subida = Math.min(meio * INCLINACAO, SUBIDA_MAX), inc = subida / meio;
    const yB = base - o * inc, yC = base + subida;
    const centro: P3 = mundo((a0 + a1) / 2, bm, base + subida / 3);
    if (t.forma === "duas_aguas") {
      // as duas águas, do beiral à cumeeira
      agua([mundo(a0 - o, b1 + o, yB), mundo(a1 + o, b1 + o, yB), mundo(a1 + o, bm, yC), mundo(a0 - o, bm, yC)], ea[0], ea[1], -eb[0], -eb[1], inc);
      agua([mundo(a1 + o, b0 - o, yB), mundo(a0 - o, b0 - o, yB), mundo(a0 - o, bm, yC), mundo(a1 + o, bm, yC)], ea[0], ea[1], eb[0], eb[1], inc);
      // as empenas: o triângulo de parede por baixo de cada ponta
      for (const a of [a0 - ESP_DESENHO / 2, a1 + ESP_DESENHO / 2]) triFora(mundo(a, b0 - ESP_DESENHO / 2, base - 0.01), mundo(a, b1 + ESP_DESENHO / 2, base - 0.01), mundo(a, bm, yC - 0.04), centro, parede);
      // os rufos: as tábuas brancas ao longo das pontas e a cumeeira
      for (const a of [a0 - o, a1 + o]) for (const b of [b0 - o, b1 + o]) {
        const [x0, y0, z0] = mundo(a, b, yB), [x1, y1, z1] = mundo(a, bm, yC);
        resto.barra(x0, y0 - LAMBRIM, z0, x1, y1 - LAMBRIM, z1, 0.09, 0.12, FAIXA);
      }
      const [rx0, ry, rz0] = mundo(a0 - o, bm, yC), [rx1, , rz1] = mundo(a1 + o, bm, yC);
      resto.barra(rx0, ry, rz0, rx1, ry, rz1, 0.16, 0.08, cumeeira);
    } else {
      // quatro águas: a cumeeira encolhe meia largura de cada ponta (sem comprimento, é uma pirâmide)
      const ra0 = Math.min((a0 + a1) / 2, a0 + meio), ra1 = Math.max((a0 + a1) / 2, a1 - meio);
      agua([mundo(a0 - o, b1 + o, yB), mundo(a1 + o, b1 + o, yB), mundo(ra1, bm, yC), mundo(ra0, bm, yC)], ea[0], ea[1], -eb[0], -eb[1], inc);
      agua([mundo(a1 + o, b0 - o, yB), mundo(a0 - o, b0 - o, yB), mundo(ra0, bm, yC), mundo(ra1, bm, yC)], ea[0], ea[1], eb[0], eb[1], inc);
      agua([mundo(a0 - o, b0 - o, yB), mundo(a0 - o, b1 + o, yB), mundo(ra0, bm, yC)], eb[0], eb[1], ea[0], ea[1], inc);
      agua([mundo(a1 + o, b1 + o, yB), mundo(a1 + o, b0 - o, yB), mundo(ra1, bm, yC)], eb[0], eb[1], -ea[0], -ea[1], inc);
      // os rincões (das esquinas à cumeeira) e a cumeeira
      for (const [a, b, ra] of [[a0 - o, b0 - o, ra0], [a0 - o, b1 + o, ra0], [a1 + o, b0 - o, ra1], [a1 + o, b1 + o, ra1]] as const) {
        const [x0, y0, z0] = mundo(a, b, yB), [x1, y1, z1] = mundo(ra, bm, yC);
        resto.barra(x0, y0, z0, x1, y1, z1, 0.12, 0.07, cumeeira);
      }
      if (ra1 - ra0 > 0.01) { const [x0, y0, z0] = mundo(ra0, bm, yC), [x1, , z1] = mundo(ra1, bm, yC); resto.barra(x0, y0, z0, x1, y0, z1, 0.16, 0.08, cumeeira); }
    }
    // o beiral: a tábua branca ao longo das bordas de baixo das águas
    const bordas: [number, number, number, number][] = t.forma === "duas_aguas"
      ? [[a0 - o, b0 - o, a1 + o, b0 - o], [a0 - o, b1 + o, a1 + o, b1 + o]]
      : [[a0 - o, b0 - o, a1 + o, b0 - o], [a0 - o, b1 + o, a1 + o, b1 + o], [a0 - o, b0 - o, a0 - o, b1 + o], [a1 + o, b0 - o, a1 + o, b1 + o]];
    for (const [pa, pb, qa, qb] of bordas) {
      const [x0, y0, z0] = mundo(pa, pb, yB), [x1, , z1] = mundo(qa, qb, yB);
      resto.barra(x0, y0 - LAMBRIM - 0.06, z0, x1, y0 - LAMBRIM - 0.06, z1, 0.06, 0.14, FAIXA);
    }
  }
  let telhas: THREE.BufferGeometry | null = null;
  if (pos.length) {
    telhas = new THREE.BufferGeometry();
    telhas.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    telhas.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    telhas.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    telhas.setAttribute("color", new THREE.Float32BufferAttribute(cores, 3));
    telhas.computeBoundingSphere();
  }
  return { telhas, resto: resto.geometria() };
}

/** O ângulo (radianos, de x para z) da parede onde está uma porta ou uma janela. */
export function anguloDaAbertura(piso: Esqueleto, a: Pick<AberturaC, "x" | "z">): number {
  let melhor = { dist: Infinity, ang: 0 };
  for (const seg of segmentosDoPiso(piso as PisoC)) {
    const r = projetar(seg, a.x, a.z);
    if (r.comp >= 0.5 && r.dist < melhor.dist) melhor = { dist: r.dist, ang: Math.atan2(seg.z2 - seg.z1, seg.x2 - seg.x1) };
  }
  return melhor.ang;
}

/** O chão de cada sala em retângulos, já sem os buracos das escadas e dos elevadores do piso de baixo. */
export function chaoDoPiso(salas: readonly SalaC[], buracos: readonly Ret[]): { salaId: string; chao: IdChao; rets: Ret[] }[] {
  return salas.map((s) => ({ salaId: s.id, chao: s.chao, rets: chaoDaSala(s, buracos) }));
}

/** As lajes das salas (só os lados: por cima fica o chão com o acabamento). */
export function malhaDasLajes(chao: readonly { rets: readonly Ret[] }[], espessura = 0.2): THREE.BufferGeometry | null {
  const m = new Malha();
  for (const s of chao) for (const r of s.rets) m.caixa((r.x0 + r.x1) / 2, -espessura, (r.z0 + r.z1) / 2, r.x1 - r.x0, espessura, r.z1 - r.z0, 0, LAJE, null);
  return m.geometria();
}

/** O chão das salas por acabamento: uma geometria por cada um que o piso tenha, com as coordenadas da textura em metros. */
export function geometriasDoChao(chao: readonly { chao: IdChao; rets: readonly Ret[] }[]): { id: IdChao; geo: THREE.BufferGeometry }[] {
  const porChao = new Map<IdChao, Ret[]>();
  for (const s of chao) { const l = porChao.get(s.chao); if (l) l.push(...s.rets); else porChao.set(s.chao, [...s.rets]); }
  const out: { id: IdChao; geo: THREE.BufferGeometry }[] = [];
  porChao.forEach((rets, id) => { const geo = geometriaDoChao(rets, Y_CHAO, LADRILHO[id] ?? 1); if (geo) out.push({ id, geo }); });
  return out;
}

/**
 * As escadas e os elevadores de um piso, numa geometria só.
 *  - escada: degraus a sério até `alturaPiso` (o último fica à face do piso de cima), banzos e corrimão dos dois lados. Com rot 0
 *    sobe para z positivo; a rotação é a dos objetos (90 graus = um quarto de volta no sentido dos ponteiros, vista de cima);
 *  - elevador: cabine com portas (viradas para z positivo com rot 0), botoneira e, com as paredes em cima, teto.
 */
export function malhaDasLigacoes(ligacoes: readonly LigacaoC[], alturaPiso: number, alt: number, selId: string | null): THREE.BufferGeometry | null {
  const m = new Malha();
  const H = Math.max(1, alturaPiso);
  for (const l of ligacoes) {
    const med = MEDIDAS_LIGACAO[l.tipo] ?? MEDIDAS_LIGACAO.escada;
    const teta = (-l.rot * Math.PI) / 180, c = Math.cos(teta), s = Math.sin(teta);
    const sel = l.id === selId;
    const tom = (base: THREE.Color) => (sel ? base.clone().lerp(CLARAO, 0.4) : base); // escolhida: aclara num azul muito claro (com o azul cheio a madeira ficava lilás)
    /** Do referencial da ligação (centro na origem, rot 0) para o do piso. */
    const mundo = (lx: number, lz: number): [number, number] => [l.x + lx * c + lz * s, l.z - lx * s + lz * c];
    /** Uma caixa de pé: `cx` por `cz` no chão (com rot 0), a base em y0. */
    const caixa = (lx: number, y0: number, lz: number, cx: number, h: number, cz: number, lados: THREE.Color, cimo: THREE.Color = lados) => {
      const [x, z] = mundo(lx, lz);
      m.caixa(x, y0, z, cx, h, cz, -teta, tom(lados), tom(cimo), y0 > 0.05);
    };
    const barra = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, larg: number, h: number, cb: THREE.Color) => {
      const [ax, az] = mundo(x0, z0), [bx, bz] = mundo(x1, z1);
      m.barra(ax, y0, az, bx, y1, bz, larg, h, tom(cb));
    };
    if (l.tipo === "escada") {
      const n = Math.max(6, Math.round(H / 0.18)), sobe = H / n, anda = med.prof / n, z0 = -med.prof / 2, lado = med.larg / 2 - 0.05;
      for (let i = 0; i < n; i++) {
        const cimo = (i + 1) * sobe, base = Math.max(0, i * sobe - 0.1);
        caixa(0, base, z0 + (i + 0.5) * anda, med.larg - 0.18, cimo - base, anda, ESPELHO, DEGRAU);
      }
      for (const lx of [-lado, lado]) {
        barra(lx, -0.06, z0, lx, H - 0.06, z0 + med.prof, 0.08, 0.34, BANZO);
        barra(lx, 0.92, z0, lx, H + 0.92, z0 + med.prof, 0.07, 0.07, CORRIMAO);
        const postes = 6;
        for (let k = 0; k <= postes; k++) {
          const t = k / postes, y = t * H;
          caixa(lx, y, z0 + 0.03 + t * (med.prof - 0.06), 0.045, 0.9, 0.045, BANZO);
        }
      }
      continue;
    }
    // o elevador
    const hx = med.larg / 2, hz = med.prof / 2, par = 0.08;
    const altCabine = Math.min(2.3, Math.max(1.1, alt)), comTeto = alt >= 2.3;
    const azul = AZUL;
    caixa(0, 0, 0, med.larg, 0.04, med.prof, CHAO_CABINE, CHAO_CABINE);
    caixa(0, 0.04, -hz + par / 2, med.larg, altCabine - 0.04, par, ACO, maisEscura(ACO, 0.8)); // o fundo
    for (const sx of [-1, 1]) {
      caixa(sx * (hx - par / 2), 0.04, 0, par, altCabine - 0.04, med.prof - par * 2, ACO, maisEscura(ACO, 0.8)); // os lados
      caixa(sx * (hx - 0.19), 0.04, hz - par / 2, 0.38, altCabine - 0.04, par, azul, maisEscura(azul, 0.8)); // as ombreiras da frente
      // as duas folhas da porta, fechadas, um nada recuadas
      const largFolha = hx - 0.38 - 0.008;
      caixa(sx * (largFolha / 2 + 0.008), 0.04, hz - par / 2 - 0.015, largFolha, Math.min(altCabine, ALT_VAO) - 0.04, 0.04, ACO_PORTA, maisEscura(ACO_PORTA, 0.8));
    }
    if (altCabine > ALT_VAO + 0.04) caixa(0, ALT_VAO, hz - par / 2, med.larg - 0.76, altCabine - ALT_VAO, par, azul); // a padieira
    barra(-hx + 0.25, 0.95, -hz + par + 0.05, hx - 0.25, 0.95, -hz + par + 0.05, 0.04, 0.04, METAL); // o varão lá dentro
    // a botoneira: uma placa escura com dois botões claros, na ombreira da direita
    caixa(hx - 0.19, 0.95, hz + 0.012, 0.11, 0.26, 0.025, METAL);
    caixa(hx - 0.19, 1.12, hz + 0.03, 0.045, 0.045, 0.015, cor("#FFD95A"));
    caixa(hx - 0.19, 1.02, hz + 0.03, 0.045, 0.045, 0.015, BRANCO);
    if (comTeto) caixa(0, altCabine, 0, med.larg, 0.06, med.prof, ACO, maisEscura(ACO, 0.9));
  }
  return m.geometria();
}
