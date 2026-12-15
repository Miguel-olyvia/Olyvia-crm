// BMG-Services (fase 1): as contas da maquete 3D do edifício, sem three.js (portadas de `construir`, `definirCorte`, `aplicarNiveis`
// e `posicionarPins` do protótipo j3.js). O que se desenha está em PredioProcedural.tsx; aqui só números, para se poder testar.

export type TipoEspaco = "cave" | "rc" | "piso" | "cobertura" | "maquinas" | "elevador" | "outro";
export type EstiloFachada = "azulejo" | "pombalino" | "moderno" | "vidro";
export type TipoCobertura = "plana" | "telhado" | "mansarda";
export type Prioridade = "alta" | "media" | "baixa";

export interface EspacoMaquete {
  id: string;
  nome: string;
  tipo: TipoEspaco | string;
  nivel: number | null;
}

export interface EdificioMaquete {
  id: string;
  pisos: number | null;
  caves: number | null;
  fracoesPorPiso: number | null;
  estilo: string | null;
  cobertura: string | null;
  cor: string | null;
  largura: number | null;
  profundidade: number | null;
  alturaPiso: number | null;
  /** Com portaria (Concierge): o balcão no átrio. */
  concierge?: boolean;
  lat?: number | null;
  lng?: number | null;
}

export interface PinMaquete {
  id: string;
  espacoId: string;
  prioridade: Prioridade;
  titulo: string;
}

export interface EquipMaquete {
  id: string;
  espacoId: string | null;
  nome: string;
  tipo: string | null;
  estado: string | null;
}

export const ESTILOS: readonly { v: EstiloFachada; l: string }[] = [
  { v: "azulejo", l: "Lisboa antigo com azulejo" },
  { v: "pombalino", l: "Pombalino / Avenidas Novas" },
  { v: "moderno", l: "Moderno com bandas" },
  { v: "vidro", l: "Torre de vidro" },
];
export const COBERTURAS: readonly { v: TipoCobertura; l: string }[] = [
  { v: "plana", l: "Plana com platibanda" },
  { v: "telhado", l: "Telhado de quatro águas" },
  { v: "mansarda", l: "Mansarda" },
];

const limitar = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? ""));
  return Number.isFinite(n) ? n : 0;
};
const int = (v: unknown): number => Math.trunc(num(v));

/** Cor #rrggbb válida, ou o creme do protótipo. */
export const corOk = (c: string | null | undefined): string => (/^#[0-9a-f]{6}$/i.test(c ?? "") ? (c as string) : "#f1d3a8");

/** Hash FNV-1a (a semente das texturas, sempre a mesma para o mesmo edifício). */
export function hash(s: string): number {
  let h = 2166136261;
  for (const c of String(s)) {
    h ^= c.charCodeAt(0);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Gerador pseudoaleatório xorshift em [0, 1). */
export function rng(seed: number): () => number {
  let x = seed >>> 0 || 1;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return ((x >>> 0) % 10000) / 10000;
  };
}

export interface Dimensoes {
  W: number;
  D: number;
  /** Altura de cada piso. */
  hp: number;
  /** Pisos acima do r/c. */
  N: number;
  /** Caves. */
  C: number;
  /** Frações por piso. */
  fpp: number;
  /** Altura do r/c. */
  hRC: number;
  /** Altura de cada cave. */
  hCv: number;
  /** Altura da fachada (r/c + pisos). */
  Hf: number;
  est: EstiloFachada;
  cob: TipoCobertura;
  cor: string;
  seed: number;
}

/** As medidas da maquete a partir dos dados do edifício (com os limites do protótipo). */
export function dimensoes(b: EdificioMaquete): Dimensoes {
  const W = limitar(num(b.largura) || 18, 8, 80);
  const D = limitar(num(b.profundidade) || 14, 9, 60);
  const hp = limitar(num(b.alturaPiso) || 3, 2.5, 5);
  const N = limitar(int(b.pisos), 0, 40);
  const C = limitar(int(b.caves), 0, 6);
  const fpp = limitar(int(b.fracoesPorPiso) || 2, 1, 8);
  const hRC = +(hp * 1.3).toFixed(2);
  const hCv = +(hp * 0.95).toFixed(2);
  const est: EstiloFachada = ESTILOS.some((s) => s.v === b.estilo) ? (b.estilo as EstiloFachada) : "pombalino";
  const cob: TipoCobertura = est === "vidro" ? "plana" : COBERTURAS.some((s) => s.v === b.cobertura) ? (b.cobertura as TipoCobertura) : "plana";
  return { W, D, hp, N, C, fpp, hRC, hCv, Hf: hRC + N * hp, est, cob, cor: corOk(b.cor), seed: hash(b.id) };
}

export interface Nivel {
  /** −C … −1 caves, 0 r/c, 1 … N pisos. */
  L: number;
  /** Ordem de baixo para cima (0 = a cave mais funda). */
  idx: number;
  y0: number;
  h: number;
}

/** Os níveis de baixo para cima: caves, r/c e pisos. */
export function niveis(d: Dimensoes): Nivel[] {
  const nv: Omit<Nivel, "idx">[] = [];
  for (let k = d.C; k >= 1; k--) nv.push({ L: -k, y0: -k * d.hCv, h: d.hCv });
  nv.push({ L: 0, y0: 0, h: d.hRC });
  for (let i = 1; i <= d.N; i++) nv.push({ L: i, y0: d.hRC + (i - 1) * d.hp, h: d.hp });
  return nv.map((n, idx) => ({ ...n, idx }));
}

/** Os torres de vidro altas recuam os dois últimos pisos. */
export const recuo = (d: Dimensoes, L: number): number => (d.est === "vidro" && d.N >= 8 && L > d.N - 2 ? 1.6 : 0);

/** O tipo do nível: piso, r/c ou cave. */
export const tipoDoNivel = (L: number): "piso" | "rc" | "cave" => (L > 0 ? "piso" : L === 0 ? "rc" : "cave");

export type TipoZona = "piso" | "hall" | "garagem" | "arrec";
export interface Zona {
  id: string | null;
  nome: string;
  x0: number;
  x1: number;
  kind: TipoZona;
}

/** As zonas de um nível (os espaços desse tipo e nível, lado a lado ao longo da largura); sem espaços, uma zona com o nome do nível. */
export function zonasDoNivel(d: Dimensoes, L: number, espacos: readonly EspacoMaquete[]): Zona[] {
  const rc = recuo(d, L);
  const Wl = d.W - 2 * rc;
  const tipo = tipoDoNivel(L);
  const zs = espacos.filter((s) => s.tipo === tipo && int(s.nivel) === L);
  const lista: (EspacoMaquete | null)[] = zs.length ? zs : [null];
  return lista.map((s, i, a) => {
    const x0 = -Wl / 2 + (i * Wl) / a.length;
    const x1 = -Wl / 2 + ((i + 1) * Wl) / a.length;
    const nome = s ? s.nome : tipo === "piso" ? `Piso ${L}` : tipo === "rc" ? "Rés-do-chão" : `Cave ${-L}`;
    const kind: TipoZona = tipo === "piso" ? "piso" : tipo === "rc" ? "hall" : /garagem|estacion/i.test(nome) ? "garagem" : "arrec";
    return { id: s ? s.id : null, nome, x0, x1, kind };
  });
}

/** Elevador e escadas (no núcleo, junto à fachada de trás). */
export const nucleo = (d: Dimensoes) => ({ ex: -1.5, ez: -d.D / 2 + 1.7, sx: 1.4, sz: -d.D / 2 + 2.1 });

/** A altura do topo da cobertura acima da laje. */
export function alturaCobertura(d: Dimensoes): number {
  if (d.cob === "telhado") return Math.min(d.W, d.D) * 0.27;
  if (d.cob === "mansarda") return 3;
  return 1.2;
}

export interface Ancora {
  /** Índice do nível (para o afastamento ao explodir); a cobertura e a casa das máquinas ficam acima do último. */
  idx: number;
  /** O nível do espaço (cobertura = N+1, máquinas = N+2). */
  L: number;
  /** Onde fica o pino. */
  pos: [number, number, number];
  /** Caixa do espaço (para o realce): [min, max]. */
  caixa: [[number, number, number], [number, number, number]];
  /** Atravessa todos os níveis (o elevador): não se afasta ao explodir. */
  span?: boolean;
}

/** Onde fica cada espaço na maquete (registo `reg` do protótipo). Espaços sem lugar (tipo/nível que não existe) ficam de fora. */
export function ancoras(d: Dimensoes, espacos: readonly EspacoMaquete[]): Record<string, Ancora> {
  const out: Record<string, Ancora> = {};
  const nv = niveis(d);
  for (const n of nv) {
    const rc = recuo(d, n.L);
    const Dl = d.D - 2 * rc;
    for (const z of zonasDoNivel(d, n.L, espacos)) {
      if (!z.id) continue;
      const cx = (z.x0 + z.x1) / 2;
      out[z.id] = {
        idx: n.idx, L: n.L,
        pos: [cx, n.y0 + n.h * 0.58, n.L >= 0 ? Dl / 2 + 0.3 : 0],
        caixa: [[z.x0, n.y0, -Dl / 2], [z.x1, n.y0 + n.h, Dl / 2]],
      };
    }
  }
  const { ex, ez } = nucleo(d);
  const elev = espacos.find((s) => s.tipo === "elevador");
  const i0 = nv.findIndex((n) => n.L === 0);
  if (elev) out[elev.id] = { idx: i0, L: 0, span: true, pos: [ex, d.hRC * 0.6, d.D / 2 + 0.3], caixa: [[ex - 1, -d.C * d.hCv, ez - 1.1], [ex + 1, d.Hf, ez + 1.1]] };
  const rT = recuo(d, d.N);
  const Wt = d.W - 2 * rT;
  const Dt = d.D - 2 * rT;
  const topo = alturaCobertura(d);
  const ci = nv.length;
  const cob = espacos.find((s) => s.tipo === "cobertura");
  if (cob) out[cob.id] = { idx: ci, L: d.N + 1, pos: [-Wt * 0.25, d.Hf + topo + 0.8, 0], caixa: [[-Wt / 2, d.Hf, -Dt / 2], [Wt / 2, d.Hf + topo + 0.5, Dt / 2]] };
  const maq = espacos.find((s) => s.tipo === "maquinas");
  if (maq) {
    const yT = d.Hf + 0.32;
    const hh = d.cob === "plana" ? 2.9 : d.cob === "telhado" ? topo * 0.8 + 1.4 : topo + 1.3;
    out[maq.id] = { idx: ci, L: d.N + 2, pos: [ex, yT + hh + 0.6, ez + 0.4], caixa: [[ex - 1.7, yT, ez - 1.2], [ex + 1.7, yT + hh, ez + 2]] };
  }
  return out;
}

/** O afastamento entre níveis ao explodir (t de 0 a 1). */
export const afastamento = (d: Dimensoes, idx: number, t: number): number => idx * Math.max(2.6, d.hp * 0.95) * t;

/**
 * O corte por níveis: `null` = tudo; senão o último nível que se vê (o de cima fica sem fachada para se ver a planta).
 * O controlo vai de −C (só a cave mais funda) a N+1 («Tudo»).
 */
export function normalizarCorte(d: Dimensoes, v: number): number | null {
  const x = limitar(Math.round(v), -d.C, d.N + 1);
  return x > d.N ? null : x;
}

/** O valor do controlo para um corte. */
export const valorDoCorte = (d: Dimensoes, corte: number | null): number => (corte === null ? d.N + 1 : corte);

/** «Tudo», «R/C», «Cave 2» ou «Piso 3». */
export function rotuloCorte(d: Dimensoes, corte: number | null): string {
  if (corte === null || corte > d.N) return "Tudo";
  if (corte === 0) return "R/C";
  return corte < 0 ? `Cave ${-corte}` : `Piso ${corte}`;
}

/** O nível aparece com este corte? */
export const nivelVisivel = (L: number, corte: number | null): boolean => corte === null || L <= corte;

/** O espaço aparece com este corte? (a cobertura e as máquinas só sem corte) */
export function espacoVisivel(d: Dimensoes, a: Ancora | undefined, corte: number | null): boolean {
  if (!a) return false;
  if (a.L > d.N) return corte === null;
  return corte === null || a.L <= corte;
}

/** Um pino de cave só se vê com o corte nessa cave (ou abaixo) ou com os pisos afastados (fica dentro do chão). */
export function pinoVisivel(d: Dimensoes, a: Ancora | undefined, corte: number | null, exp: number): boolean {
  if (!a || !espacoVisivel(d, a, corte)) return false;
  const subterraneo = a.L < 0 && !(corte !== null && corte <= a.L) && exp < 0.5;
  return !subterraneo;
}

const PESO: Record<Prioridade, number> = { alta: 0, media: 1, baixa: 2 };
/** Os pinos por prioridade (alta primeiro) e, em cada espaço, a ordem para os afastar uns dos outros. */
export function pinsOrdenados(pins: readonly PinMaquete[], ancs: Record<string, Ancora>): (PinMaquete & { k: number })[] {
  const cont: Record<string, number> = {};
  return [...pins]
    .filter((p) => ancs[p.espacoId])
    .sort((a, b) => PESO[a.prioridade] - PESO[b.prioridade])
    .map((p) => {
      const k = cont[p.espacoId] ?? 0;
      cont[p.espacoId] = k + 1;
      return { ...p, k };
    });
}

/** A posição da câmara e o alvo de cada vista (vista() do protótipo). */
export type Vista = "geral" | "frente" | "cobertura" | "rua" | "inicio";
export function vistaCamara(d: Dimensoes, tipo: Vista): { pos: [number, number, number]; alvo: [number, number, number] } {
  const R = Math.max(d.W, d.D, d.Hf * 0.8) + 6;
  switch (tipo) {
    case "frente": return { pos: [0, d.Hf * 0.45 + 2, d.D / 2 + R * 1.45], alvo: [0, d.Hf * 0.42, 0] };
    case "cobertura": return { pos: [R * 0.3, d.Hf + R * 1.2, R * 0.6], alvo: [0, d.Hf, 0] };
    case "rua": return { pos: [d.W * 0.42, 1.7, d.D / 2 + 13.5], alvo: [0, Math.min(d.Hf * 0.6, 16), d.D / 2 - 1] };
    case "inicio": return { pos: [R * 2.8, d.Hf + R * 1.8, R * 3.2], alvo: [0, d.Hf * 0.4, 0] };
    default: return { pos: [R * 1.15, d.Hf * 0.6 + R * 0.34, R * 1.35], alvo: [0, d.Hf * 0.4, 0] };
  }
}
