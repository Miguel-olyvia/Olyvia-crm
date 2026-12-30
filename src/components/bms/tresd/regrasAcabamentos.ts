// BMLar Beta (21/12/2026): os acabamentos do edifício no modo «Construir», como no jogo: pintar cada face de parede (por dentro e
// por fora, com tinta ou com um padrão), a fachada toda de uma vez e o telhado por cima do que não tem um piso em cima.
// Puras e testadas; não importam React nem three (o desenho está em construir3d.ts).
import {
  segmentosDoPiso, ePadrao, TINTAS,
  type Construcao, type IdAcab, type IdTinta, type LadosAcab, type PisoC, type Raio, type Ret, type SalaC,
} from "./regrasConstrucao";

export type Lado = 0 | 1 | 2 | 3;
/** Uma face de parede: um lado de uma sala (por dentro ou por fora) ou uma das faces de uma parede solta. */
export type FaceParede =
  | { tipo: "sala"; salaId: string; lado: Lado; dentro: boolean }
  | { tipo: "parede"; paredeId: string; face: 0 | 1 };

const SEM_LADOS: LadosAcab = [null, null, null, null];
const eTinta = (id: IdAcab): id is IdTinta => TINTAS.some((t) => t.id === id);

/** Os quatro lados de uma sala, pela ordem de segmentosDoPiso: trás, direita, frente, esquerda. */
export function ladosDaSala(s: Pick<SalaC, "x" | "z" | "larg" | "prof">): { x1: number; z1: number; x2: number; z2: number }[] {
  const x0 = s.x, z0 = s.z, x1 = s.x + s.larg, z1 = s.z + s.prof;
  return [
    { x1: x0, z1: z0, x2: x1, z2: z0 },
    { x1: x1, z1: z0, x2: x1, z2: z1 },
    { x1: x1, z1: z1, x2: x0, z2: z1 },
    { x1: x0, z1: z1, x2: x0, z2: z0 },
  ];
}

/** O lado da sala a que pertence um segmento dela (o que segmentosDoPiso deu), ou null. */
export function ladoDoSegmento(s: Pick<SalaC, "x" | "z" | "larg" | "prof">, seg: { x1: number; z1: number; x2: number; z2: number }): Lado | null {
  const i = ladosDaSala(s).findIndex((l) => Math.abs(l.x1 - seg.x1) < 1e-6 && Math.abs(l.z1 - seg.z1) < 1e-6 && Math.abs(l.x2 - seg.x2) < 1e-6 && Math.abs(l.z2 - seg.z2) < 1e-6);
  return i < 0 ? null : (i as Lado);
}

/** O acabamento que uma face tem agora (null: a tinta por omissão por dentro, a cor de fora por fora). */
export function acabDaFace(p: PisoC, f: FaceParede, fachada: IdAcab | null | undefined): IdAcab | null {
  if (f.tipo === "parede") return p.paredes.find((w) => w.id === f.paredeId)?.acab?.[f.face] ?? null;
  const s = p.salas.find((i) => i.id === f.salaId);
  if (!s) return null;
  return f.dentro ? s.dentro?.[f.lado] ?? s.tinta ?? null : s.fora?.[f.lado] ?? fachada ?? null;
}

const comLado = (l: LadosAcab | undefined, lado: Lado, acab: IdAcab): LadosAcab => {
  const novo = [...(l ?? SEM_LADOS)] as [IdAcab | null, IdAcab | null, IdAcab | null, IdAcab | null];
  novo[lado] = acab;
  return novo;
};

/** Pinta uma face (devolve o mesmo piso se a face já tinha esse acabamento, ou se não existe). */
export function pintarFace(p: PisoC, f: FaceParede, acab: IdAcab, fachada?: IdAcab | null): PisoC {
  if (acabDaFace(p, f, fachada) === acab) {
    // por dentro, sem acabamento próprio e com a tinta da sala igual: nada muda
    if (f.tipo !== "sala" || !f.dentro || p.salas.find((s) => s.id === f.salaId)?.dentro?.[f.lado] == null) return p;
  }
  if (f.tipo === "parede") {
    if (!p.paredes.some((w) => w.id === f.paredeId)) return p;
    return {
      ...p,
      paredes: p.paredes.map((w) => {
        if (w.id !== f.paredeId) return w;
        const acabs: [IdAcab | null, IdAcab | null] = [w.acab?.[0] ?? null, w.acab?.[1] ?? null];
        acabs[f.face] = acab;
        return { ...w, acab: acabs };
      }),
    };
  }
  if (!p.salas.some((s) => s.id === f.salaId)) return p;
  return {
    ...p,
    salas: p.salas.map((s) => (s.id !== f.salaId ? s : f.dentro ? { ...s, dentro: comLado(s.dentro, f.lado, acab) } : { ...s, fora: comLado(s.fora, f.lado, acab) })),
  };
}

/**
 * Pinta as quatro paredes de uma sala por dentro. Uma tinta lisa passa a ser a tinta da sala (e as faces pintadas à parte voltam a
 * ela); um padrão fica em cada lado. Devolve o mesmo piso se nada muda.
 */
export function pintarSalaToda(p: PisoC, salaId: string, acab: IdAcab): PisoC {
  const s = p.salas.find((i) => i.id === salaId);
  if (!s) return p;
  if (eTinta(acab)) {
    if ((s.tinta ?? "branco") === acab && !s.dentro) return p;
    return { ...p, salas: p.salas.map((i) => { if (i.id !== salaId) return i; const { dentro: _fora, ...resto } = i; return { ...resto, tinta: acab }; }) };
  }
  if (s.dentro?.every((l) => l === acab)) return p;
  return { ...p, salas: p.salas.map((i) => (i.id === salaId ? { ...i, dentro: [acab, acab, acab, acab] as LadosAcab } : i)) };
}

/** A fachada toda (todas as faces de fora, em todos os pisos) com um acabamento: as faces de fora pintadas à parte voltam a ela. */
export function pintarFachada(c: Construcao, acab: IdAcab): Construcao {
  const algumaFora = c.pisos.some((p) => p.salas.some((s) => s.fora));
  if (c.fachada === acab && !algumaFora) return c;
  return {
    ...c,
    fachada: acab,
    pisos: c.pisos.map((p) => (p.salas.some((s) => s.fora) ? { ...p, salas: p.salas.map((s) => { if (!s.fora) return s; const { fora: _f, ...resto } = s; return resto; }) } : p)),
  };
}

/** A sala onde está um ponto do chão (a mais pequena, se houver salas umas dentro das outras). */
export function salaNoPonto(p: PisoC, x: number, z: number): SalaC | null {
  let melhor: SalaC | null = null;
  for (const s of p.salas) {
    if (x < s.x || x > s.x + s.larg || z < s.z || z > s.z + s.prof) continue;
    if (!melhor || s.larg * s.prof < melhor.larg * melhor.prof) melhor = s;
  }
  return melhor;
}

// ---------------------------------------------------------------------------------------------------------------- recorte

/** Para onde a câmara olha, no chão (vetor unitário). */
export interface Vista { dx: number; dz: number }
type SegLike = { x1: number; z1: number; x2: number; z2: number; salaId?: string | null };

/** O centro do que está desenhado num piso (salas e paredes soltas). */
export function centroDoPiso(p: Pick<PisoC, "salas" | "paredes">): { x: number; z: number } {
  const xs = [...p.salas.flatMap((s) => [s.x, s.x + s.larg]), ...p.paredes.flatMap((w) => [w.x1, w.x2])];
  const zs = [...p.salas.flatMap((s) => [s.z, s.z + s.prof]), ...p.paredes.flatMap((w) => [w.z1, w.z2])];
  if (!xs.length) return { x: 0, z: 0 };
  return { x: (Math.min(...xs) + Math.max(...xs)) / 2, z: (Math.min(...zs) + Math.max(...zs)) / 2 };
}

/**
 * Paredes recortadas (como nos jogos de construção): baixa-se a parede que fica entre quem olha e o interior da sua sala; as do
 * fundo ficam inteiras. Numa sala, é a parede cujo interior fica para lá dela (a normal para dentro aponta para onde se olha);
 * uma parede solta baixa-se se estiver do lado de quem olha em relação ao centro do piso.
 */
export function paredeCortada(seg: SegLike, sala: Pick<SalaC, "x" | "z" | "larg" | "prof"> | undefined, centro: { x: number; z: number }, v: Vista): boolean {
  const dx = seg.x2 - seg.x1, dz = seg.z2 - seg.z1, comp = Math.hypot(dx, dz);
  if (comp < 1e-6) return false;
  const mx = (seg.x1 + seg.x2) / 2, mz = (seg.z1 + seg.z2) / 2;
  if (sala) {
    let nx = -dz / comp, nz = dx / comp;
    if ((sala.x + sala.larg / 2 - mx) * nx + (sala.z + sala.prof / 2 - mz) * nz < 0) { nx = -nx; nz = -nz; }
    return nx * v.dx + nz * v.dz > 0.2;
  }
  return -((mx - centro.x) * v.dx + (mz - centro.z) * v.dz) > 0.5;
}

/** A altura de cada parede de um piso: `alta`, ou `baixa` nas recortadas (sem vista, todas altas). */
export function alturasDoPiso(p: Pick<PisoC, "salas" | "paredes">, v: Vista | null, alta: number, baixa: number): (seg: SegLike) => number {
  if (!v) return () => alta;
  const salas = new Map(p.salas.map((s) => [s.id, s]));
  const centro = centroDoPiso(p);
  return (seg) => (paredeCortada(seg, seg.salaId ? salas.get(seg.salaId) : undefined, centro, v) ? baixa : alta);
}

/** A vista arredondada a 16 direções (para não refazer as paredes a cada grau que a câmara roda). */
export function vistaArredondada(dx: number, dz: number): Vista | null {
  const n = Math.hypot(dx, dz);
  if (n < 1e-6) return null;
  const passo = (2 * Math.PI) / 16;
  const a = Math.round(Math.atan2(dz, dx) / passo) * passo;
  return { dx: Math.round(Math.cos(a) * 1e6) / 1e6, dz: Math.round(Math.sin(a) * 1e6) / 1e6 };
}

/**
 * A face de parede que o raio apanha primeiro (até à altura `alt` das paredes que se veem), ou null se antes apanha o chão (y = 0)
 * ou não apanha nada. Uma parede entre duas salas tem dois lados no mesmo sítio: fica o da sala que está do lado de quem olha (por
 * dentro); sem nenhuma desse lado, é a face de fora.
 */
export function faceNoRaio(p: PisoC, r: Raio, alt: number | ((seg: SegLike) => number)): FaceParede | null {
  const tChao = Math.abs(r.dy) > 1e-9 ? -r.oy / r.dy : Infinity;
  type Toque = { t: number; seg: { salaId: string | null; paredeId: string | null; x1: number; z1: number; x2: number; z2: number }; frente: number; nx: number; nz: number };
  const toques: Toque[] = [];
  const salas = new Map(p.salas.map((s) => [s.id, s]));
  for (const seg of segmentosDoPiso(p)) {
    const dx = seg.x2 - seg.x1, dz = seg.z2 - seg.z1, comp = Math.hypot(dx, dz);
    if (comp < 0.05) continue;
    const ux = dx / comp, uz = dz / comp, nx = -uz, nz = ux;
    const den = r.dx * nx + r.dz * nz;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((seg.x1 - r.ox) * nx + (seg.z1 - r.oz) * nz) / den;
    if (t <= 0) continue;
    const hx = r.ox + r.dx * t, hy = r.oy + r.dy * t, hz = r.oz + r.dz * t;
    const s = (hx - seg.x1) * ux + (hz - seg.z1) * uz;
    const a = typeof alt === "number" ? alt : alt(seg);
    if (s < -0.06 || s > comp + 0.06 || hy < 0 || hy > a + 0.02) continue;
    // de que lado do plano está quem olha (+1: do lado da normal)
    const frente = (r.ox - seg.x1) * nx + (r.oz - seg.z1) * nz >= 0 ? 1 : -1;
    toques.push({ t, seg, frente, nx, nz });
  }
  if (!toques.length) return null;
  const tMin = Math.min(...toques.map((k) => k.t));
  if (tMin > tChao + 1e-6) return null;
  const perto = toques.filter((k) => k.t <= tMin + 0.03);
  let fora: FaceParede | null = null, solta: FaceParede | null = null;
  for (const k of perto) {
    if (k.seg.paredeId) { solta ??= { tipo: "parede", paredeId: k.seg.paredeId, face: k.frente > 0 ? 0 : 1 }; continue; }
    const s = k.seg.salaId ? salas.get(k.seg.salaId) : undefined;
    if (!s) continue;
    const ladoCerto = ladoDoSegmento(s, k.seg) ?? ladoPorNormal(k.nx, k.nz);
    const centro = (s.x + s.larg / 2 - k.seg.x1) * k.nx + (s.z + s.prof / 2 - k.seg.z1) * k.nz >= 0 ? 1 : -1;
    if (centro === k.frente) return { tipo: "sala", salaId: s.id, lado: ladoCerto, dentro: true };
    fora ??= { tipo: "sala", salaId: s.id, lado: ladoCerto, dentro: false };
  }
  return fora ?? solta;
}

/** O lado de uma sala pela direção da parede (a normal aponta para dentro: trás +z, direita -x, frente -z, esquerda +x). */
function ladoPorNormal(nx: number, nz: number): Lado {
  if (nz > 0.5) return 0;
  if (nx < -0.5) return 1;
  if (nz < -0.5) return 2;
  return 3;
}

// ---------------------------------------------------------------------------------------------------------------- telhado

/**
 * As zonas de um piso que levam telhado: o chão das salas que não tem uma sala do piso de cima por cima, juntas nos maiores
 * retângulos que der (um telhado por retângulo, como no jogo). Os retângulos não se sobrepõem.
 */
export function zonasATelhar(piso: Pick<PisoC, "salas">, deCima: Pick<PisoC, "salas"> | null): Ret[] {
  // o que está ao ar livre não leva telhado; mas um terraço por cima de uma sala tapa-a
  const cobertas = piso.salas.filter((s) => !s.aberta);
  if (!cobertas.length) return [];
  const cima = deCima?.salas ?? [];
  const xs = [...new Set([...cobertas, ...cima].flatMap((s) => [s.x, s.x + s.larg]))].sort((a, b) => a - b);
  const zs = [...new Set([...cobertas, ...cima].flatMap((s) => [s.z, s.z + s.prof]))].sort((a, b) => a - b);
  const nx = xs.length - 1, nz = zs.length - 1;
  if (nx <= 0 || nz <= 0) return [];
  const dentro = (l: readonly Pick<SalaC, "x" | "z" | "larg" | "prof">[], x: number, z: number) => l.some((s) => x > s.x && x < s.x + s.larg && z > s.z && z < s.z + s.prof);
  const livre = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const cx = (xs[i]! + xs[i + 1]!) / 2, cz = (zs[j]! + zs[j + 1]!) / 2;
    livre[j * nx + i] = dentro(cobertas, cx, cz) && !dentro(cima, cx, cz) ? 1 : 0;
  }
  const out: Ret[] = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    if (!livre[j * nx + i]) continue;
    let i1 = i;
    while (i1 + 1 < nx && livre[j * nx + i1 + 1]) i1++;
    let j1 = j;
    const filaLivre = (jj: number) => { for (let k = i; k <= i1; k++) if (!livre[jj * nx + k]) return false; return true; };
    while (j1 + 1 < nz && filaLivre(j1 + 1)) j1++;
    for (let jj = j; jj <= j1; jj++) for (let k = i; k <= i1; k++) livre[jj * nx + k] = 0;
    out.push({ x0: xs[i]!, z0: zs[j]!, x1: xs[i1 + 1]!, z1: zs[j1 + 1]! });
  }
  return out;
}

/** O que leva telhado em cada piso do edifício (as caves não levam), pelo nível. */
export function zonasDoEdificio(pisos: readonly Pick<PisoC, "nivel" | "salas">[]): Map<number, Ret[]> {
  const ordem = [...pisos].sort((a, b) => a.nivel - b.nivel);
  const out = new Map<number, Ret[]>();
  ordem.forEach((p, i) => out.set(p.nivel, p.nivel >= 0 ? zonasATelhar(p, ordem[i + 1] ?? null) : []));
  return out;
}

/** Uma chave que só muda quando muda a forma das salas (para não refazer os telhados a cada objeto arrastado). */
export const chaveDasSalas = (pisos: readonly Pick<PisoC, "nivel" | "salas">[]): string =>
  pisos.map((p) => `${p.nivel}:${p.salas.map((s) => `${s.x},${s.z},${s.larg},${s.prof}`).join(";")}`).join("|");

/** Se um acabamento leva textura (os padrões) ou é só cor. */
export const levaTextura = (id: IdAcab | null | undefined): boolean => ePadrao(id);
