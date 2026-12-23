// As contas da câmara do levantamento (22/12/2026): para onde olha o telemóvel, o que já se viu de cada sala, os contornos que o scanner
// desenha por cima da imagem e a legenda que segue com cada momento para o Claude. Puras, com testes; o ecrã é CamaraLevantamento.tsx.
import { diferenca, relogio, vazio, type Medida } from "./momentos";

const RAD = Math.PI / 180;
export const volta = (g: number): number => ((g % 360) + 360) % 360;
/** Quantos graus vão de `a` a `b`, pelo lado mais curto (-180 a 180). */
export const viragem = (a: number, b: number): number => volta(b - a + 180) - 180;

/**
 * Para onde aponta a câmara de trás, em graus no sentido dos ponteiros do relógio visto de cima, a partir dos ângulos do telemóvel
 * (deviceorientation). Serve com ele ao alto, ao baixo ou inclinado. null: aponta para o chão ou para o teto, não há direção.
 */
export function rumoDaCamara(alpha: number | null, beta: number | null, gamma: number | null): number | null {
  if (alpha == null || beta == null || gamma == null || ![alpha, beta, gamma].every(Number.isFinite)) return null;
  const a = alpha * RAD, b = beta * RAD, g = gamma * RAD;
  // o eixo que sai pelas costas do telemóvel, no referencial da Terra (este, norte)
  const este = -(Math.cos(a) * Math.sin(g) + Math.sin(a) * Math.sin(b) * Math.cos(g)), norte = -(Math.sin(a) * Math.sin(g) - Math.cos(a) * Math.sin(b) * Math.cos(g));
  return Math.hypot(este, norte) < 0.35 ? null : volta(Math.atan2(este, norte) / RAD);
}

/** A volta a uma sala, em fatias. */
export const FATIAS = 12;
export const fatiaDe = (rumo: number): number => Math.floor(volta(rumo) / (360 / FATIAS)) % FATIAS;
/** As fatias que se apanham de uma vez a olhar para `rumo` (a câmara vê para os lados). */
export const fatiasVistas = (rumo: number, abertura = 50): number[] => [...new Set([rumo - abertura / 2 + 1, rumo, rumo + abertura / 2 - 1].map(fatiaDe))];
/** Uma sala está vista com quase toda a volta: atrás da porta por onde se entra há sempre um canto que falta. */
export const salaVista = (fatias: ReadonlySet<number>): boolean => fatias.size >= FATIAS - 2;

/** Para que lado virar para ver o que falta, o mais perto primeiro. null: não falta nada. */
export function ladoQueFalta(fatias: ReadonlySet<number>, rumo: number): "em frente" | "à direita" | "à esquerda" | "atrás" | null {
  const faltam = Array.from({ length: FATIAS }, (_, i) => i).filter((i) => !fatias.has(i)).map((i) => viragem(rumo, (i + 0.5) * (360 / FATIAS))).sort((a, b) => Math.abs(a) - Math.abs(b)), g = faltam[0];
  return g === undefined ? null : Math.abs(g) < 25 ? "em frente" : Math.abs(g) > 135 ? "atrás" : g > 0 ? "à direita" : "à esquerda";
}

export interface Divisao { n: number; nome: string; piso: number }
export const NOMES_DIVISAO = ["Receção", "Corredor", "Escritório", "Sala de reuniões", "Copa", "Casa de banho", "Arrumos", "Sala técnica", "Loja", "Garagem", "Escadas", "Exterior"] as const;
export const nomeDaDivisao = (d: Divisao): string => d.nome || `Divisão ${d.n}`;

export interface Captura { t: number; divisao: Divisao; rumo: number | null; foto: boolean }
/** «Gravação das 15:42, aos 0:34 · divisão 2 (Copa) · piso 1 · virada a 90°». */
export function legenda(c: Captura, inicio: string): string {
  const nome = c.divisao.nome.replace(/\s+/g, " ").trim().slice(0, 40);
  return [`${c.foto ? "Fotografia" : "Gravação"} das ${inicio}, aos ${relogio(c.t)}`, `divisão ${c.divisao.n}${nome ? ` (${nome})` : ""}`, ...(c.divisao.piso ? [`piso ${c.divisao.piso}`] : []), ...(c.rumo == null ? [] : [`virada a ${Math.round(volta(c.rumo)) % 360}°`])].join(" · ");
}

export type Conselho = "boa" | "devagar" | "escuro" | "perto";
/** Mais depressa do que isto (graus por segundo), a imagem sai arrastada. */
const DEPRESSA = 65;
/** O que dizer a quem filma. `melhor`: a nitidez de um bom momento há pouco tempo, para comparar com a de agora. */
export function conselho(m: Medida, melhor: number, grausPorSegundo: number | null): Conselho {
  if (m.luz < 40) return "escuro";
  if ((grausPorSegundo ?? 0) > DEPRESSA) return "devagar";
  if (vazio(m)) return "perto";
  return m.nitidez < melhor * 0.22 ? "devagar" : "boa";
}

/** Se vale a pena guardar este momento, ao lado do último que se guardou. */
export function eNovo(m: Medida & { t: number; rumo: number | null }, ultimo: (Medida & { t: number; rumo: number | null }) | null): boolean {
  if (vazio(m)) return false;
  if (!ultimo) return true;
  const dt = m.t - ultimo.t;
  if (dt < 0.45) return false;
  return dt > 2 || diferenca(m.marca, ultimo.marca) > 0.12 || (m.rumo != null && ultimo.rumo != null && Math.abs(viragem(ultimo.rumo, m.rumo)) > 14);
}

export interface Contornos {
  /** x, y, x, y… de 0 a 1. */
  pontos: Float32Array;
  /** Riscos direitos e compridos (cantos, ombreiras, tetos): [x0, y0, x1, y1] de 0 a 1. */
  linhas: [number, number, number, number][];
}
const FORTE = 22, PASSO = 4, MAX_PONTOS = 1500, MAX_LINHAS = 14;
/** O que o scanner pinta: os pontos onde a imagem muda e os riscos direitos. São contornos, não o nome das coisas. */
export function contornos(c: Uint8Array, l: number, a: number): Contornos {
  const pontos: number[] = [], linhas: Contornos["linhas"] = [];
  const gx = (x: number, y: number) => Math.abs(c[y * l + x + 1]! - c[y * l + x - 1]!), gy = (x: number, y: number) => Math.abs(c[(y + 1) * l + x]! - c[(y - 1) * l + x]!);
  for (let y = 2; y < a - 2 && pontos.length < MAX_PONTOS * 2; y += PASSO) for (let x = 2; x < l - 2; x++) if (gx(x, y) + gy(x, y) > FORTE) { pontos.push(x / l, y / a); x += PASSO - 1; }
  // ao longo de cada coluna (e de cada linha), o maior seguimento com contorno; a mesma aresta apanha-se em colunas vizinhas: fica uma
  const seguir = (fora: number, dentro: number, forca: (f: number, d: number) => number, junta: (f: number, d0: number, d1: number) => [number, number, number, number], minimo: number) => {
    const achadas: { f: number; d0: number; d1: number }[] = [];
    for (let f = 2; f < fora - 2; f++) {
      let ini = -1, falhas = 0, melhor = { f, d0: 0, d1: 0 };
      for (let d = 2; d <= dentro - 2; d++) {
        const forte = d < dentro - 2 && Math.max(forca(f, d), forca(f - 1, d)) > FORTE * 0.7;
        if (forte) { if (ini < 0) ini = d; falhas = 0; if (d - ini > melhor.d1 - melhor.d0) melhor = { f, d0: ini, d1: d }; }
        else if (ini >= 0 && ++falhas > 3) { ini = -1; falhas = 0; }
      }
      if (melhor.d1 - melhor.d0 > dentro * minimo) achadas.push(melhor);
    }
    const ficam: typeof achadas = [];
    for (const k of achadas.sort((p, q) => q.d1 - q.d0 - p.d1 + p.d0)) { if (ficam.length >= MAX_LINHAS / 2) break; if (!ficam.some((o) => Math.abs(o.f - k.f) < 7)) ficam.push(k); }
    linhas.push(...ficam.map((k) => junta(k.f, k.d0, k.d1)));
  };
  seguir(l, a, (x, y) => gx(x, y), (x, y0, y1) => [x / l, y0 / a, x / l, y1 / a], 0.3);
  seguir(a, l, (y, x) => gy(x, y), (y, x0, x1) => [x0 / l, y / a, x1 / l, y / a], 0.3);
  return { pontos: Float32Array.from(pontos), linhas };
}

/** Como a imagem da câmara enche o ecrã (object-cover): de 0 a 1 na imagem para pontos do ecrã. */
export function encher(vl: number, va: number, l: number, a: number): { k: number; dx: number; dy: number } {
  const k = Math.max(l / vl, a / va);
  return { k, dx: (l - vl * k) / 2, dy: (a - va * k) / 2 };
}
