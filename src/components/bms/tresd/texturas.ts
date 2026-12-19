// BMLar Beta: as texturas do 3D, todas desenhadas aqui (canvas 2D), sem ficheiros de imagem. Importa three: só entra nos ficheiros
// do 3D. O chão de cada acabamento (madeira em réguas, mosaico, alcatifa, cimento, azulejo, relva), o relvado de fora e o céu.
// Cada cena tem as suas (criarTexturas, dentro de useRecursos), feitas quando são precisas e libertadas ao desmontar.
// As texturas repetem-se sem costura; quem as usa dá as coordenadas em metros a dividir por LADRILHO (uma repetição).
import * as THREE from "three";
import { corDoChao, type IdChao } from "./regrasConstrucao";

/** Os metros que uma repetição da textura cobre, por acabamento. */
export const LADRILHO: Record<IdChao, number> = { madeira: 2.4, mosaico: 1.2, alcatifa: 1.5, cimento: 4, azulejo: 0.8, relva: 3 };
/** Os metros de uma repetição do relvado de fora. */
export const LADRILHO_RELVADO = 8;
/** As cores do céu (de cima para baixo) e do relvado. O fundo é quente e claro: o edifício fica como uma maquete num jardim. */
export const CEU = { cima: "#BFE2F4", meio: "#EAF4F0", baixo: "#FDF4E3" } as const;
export const COR_RELVADO = "#BBD99C";

type Rgb = [number, number, number];
const rgb = (hex: string): Rgb => {
  const n = parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const css = ([r, g, b]: Rgb, alfa = 1) => `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${alfa})`;
/** Uma cor mais clara (f > 1) ou mais escura (f < 1). */
const tom = (c: Rgb, f: number): Rgb => [Math.min(255, c[0] * f), Math.min(255, c[1] * f), Math.min(255, c[2] * f)];
const misturar = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/** Números ao acaso sempre iguais (a mesma semente dá o mesmo desenho: a textura não muda de uma abertura para a outra). */
function acaso(semente: number): () => number {
  let a = semente >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Pincel = CanvasRenderingContext2D;

/** Desenha a mesma coisa nas nove vizinhas, para o que sai por um lado entrar pelo outro (sem costura). */
function semCostura(T: number, fn: (dx: number, dy: number) => void) {
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) fn(i * T, j * T);
}

/** Manchas suaves, grandes, mais claras e mais escuras: tiram o ar de cor lisa. */
function manchas(c: Pincel, T: number, r: () => number, n: number, raio: number, clara: Rgb, escura: Rgb, alfa: number) {
  for (let i = 0; i < n; i++) {
    const x = r() * T, y = r() * T, R = raio * (0.6 + r() * 0.8), cor = r() < 0.5 ? clara : escura;
    semCostura(T, (dx, dy) => {
      const g = c.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, R);
      g.addColorStop(0, css(cor, alfa));
      g.addColorStop(1, css(cor, 0));
      c.fillStyle = g;
      c.fillRect(x + dx - R, y + dy - R, R * 2, R * 2);
    });
  }
}

/** Grão fino: pontinhos mais claros e mais escuros. */
function grao(c: Pincel, T: number, r: () => number, n: number, base: Rgb, forca: number, lado = 1) {
  for (let i = 0; i < n; i++) {
    c.fillStyle = css(tom(base, 1 + (r() - 0.5) * forca), 0.55);
    c.fillRect(Math.floor(r() * T), Math.floor(r() * T), lado, lado);
  }
}

function madeira(c: Pincel, T: number, base: Rgb) {
  const r = acaso(11);
  const filas = 12, h = T / filas;
  for (let f = 0; f < filas; f++) {
    // cada fila tem duas réguas; as juntas não ficam alinhadas com as da fila de cima
    const junta1 = (r() * 0.5 + (f % 2 ? 0.1 : 0.35)) * T, junta2 = junta1 + T * (0.42 + r() * 0.16);
    const cortes = [junta1 - T, junta2 - T, junta1, junta2, junta1 + T];
    // duas cores por fila: a régua que sai pela direita é a mesma que entra pela esquerda
    const cores = [0, 1].map(() => tom(misturar(base, [196, 150, 96], r() * 0.35), 0.93 + r() * 0.14));
    for (let k = 0; k < cortes.length - 1; k++) {
      const x0 = cortes[k]!, x1 = cortes[k + 1]!;
      const cor = cores[k % 2]!;
      c.fillStyle = css(cor);
      c.fillRect(x0, f * h, x1 - x0, h);
      // os veios: riscos finos ao comprido
      for (let v = 0; v < 5; v++) {
        c.fillStyle = css(tom(cor, r() < 0.5 ? 0.9 : 1.07), 0.35);
        c.fillRect(x0 + r() * (x1 - x0) * 0.6, f * h + 3 + r() * (h - 6), (x1 - x0) * (0.2 + r() * 0.5), 1);
      }
      c.fillStyle = css(tom(base, 0.62), 0.75);
      c.fillRect(x0, f * h, 1.5, h); // o topo da régua
    }
    c.fillStyle = css(tom(base, 0.66), 0.8);
    c.fillRect(0, f * h, T, 1.5); // a junta entre filas
    c.fillStyle = css(tom(base, 1.12), 0.35);
    c.fillRect(0, f * h + 1.5, T, 1);
  }
}

function mosaico(c: Pincel, T: number, base: Rgb) {
  const r = acaso(23);
  const n = 2, lado = T / n, junta = Math.max(2, T / 96);
  c.fillStyle = css(tom(base, 0.84));
  c.fillRect(0, 0, T, T);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const cor = tom(base, 0.97 + r() * 0.06);
    const x = i * lado + junta / 2, y = j * lado + junta / 2, l = lado - junta;
    const g = c.createLinearGradient(x, y, x + l, y + l);
    g.addColorStop(0, css(tom(cor, 1.03)));
    g.addColorStop(1, css(tom(cor, 0.97)));
    c.fillStyle = g;
    c.fillRect(x, y, l, l);
  }
  grao(c, T, r, 900, base, 0.1);
}

function alcatifa(c: Pincel, T: number, base: Rgb) {
  const r = acaso(37);
  c.fillStyle = css(base);
  c.fillRect(0, 0, T, T);
  manchas(c, T, r, 10, T * 0.3, tom(base, 1.08), tom(base, 0.92), 0.25);
  grao(c, T, r, 9000, base, 0.3, 2);
  // o pelo: tracinhos curtos em várias direções
  c.lineWidth = 1;
  for (let i = 0; i < 1400; i++) {
    const x = r() * T, y = r() * T, a = r() * Math.PI;
    c.strokeStyle = css(tom(base, r() < 0.5 ? 0.86 : 1.1), 0.35);
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + Math.cos(a) * 4, y + Math.sin(a) * 4);
    c.stroke();
  }
}

function cimento(c: Pincel, T: number, base: Rgb) {
  const r = acaso(41);
  c.fillStyle = css(base);
  c.fillRect(0, 0, T, T);
  manchas(c, T, r, 22, T * 0.28, tom(base, 1.07), tom(base, 0.9), 0.3);
  grao(c, T, r, 5000, base, 0.16);
  // as juntas de dilatação: uma cruz de 2 em 2 metros
  c.fillStyle = css(tom(base, 0.74), 0.7);
  for (const p of [0, T / 2]) { c.fillRect(p, 0, 2, T); c.fillRect(0, p, T, 2); }
}

function azulejo(c: Pincel, T: number, base: Rgb) {
  const r = acaso(53);
  const n = 4, lado = T / n, junta = Math.max(2, T / 110);
  c.fillStyle = "#FFFFFF";
  c.fillRect(0, 0, T, T);
  const claro = misturar(base, [255, 255, 255], 0.55);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const cor = tom((i + j) % 2 ? base : claro, 0.98 + r() * 0.04);
    const x = i * lado + junta / 2, y = j * lado + junta / 2, l = lado - junta;
    c.fillStyle = css(cor);
    c.fillRect(x, y, l, l);
    // o brilho da loiça: um canto mais claro
    const g = c.createLinearGradient(x, y, x + l * 0.7, y + l * 0.7);
    g.addColorStop(0, "rgba(255,255,255,0.4)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    c.fillStyle = g;
    c.fillRect(x, y, l, l);
  }
}

function relva(c: Pincel, T: number, base: Rgb, flores: boolean) {
  const r = acaso(flores ? 67 : 71);
  c.fillStyle = css(base);
  c.fillRect(0, 0, T, T);
  manchas(c, T, r, 26, T * 0.22, tom(base, 1.08), tom(base, 0.9), 0.4);
  // as folhas: tracinhos quase a direito
  c.lineWidth = Math.max(1, T / 256);
  c.lineCap = "round";
  for (let i = 0; i < (flores ? 1500 : 2200); i++) {
    const x = r() * T, y = r() * T, a = -Math.PI / 2 + (r() - 0.5) * 1.1, comp = T / 64 + r() * (T / 50);
    c.strokeStyle = css(tom(base, r() < 0.55 ? 0.84 : 1.12), 0.5);
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + Math.cos(a) * comp, y + Math.sin(a) * comp);
    c.stroke();
  }
  if (!flores) return;
  // umas florinhas brancas e amarelas, poucas
  for (let i = 0; i < 26; i++) {
    const x = 8 + r() * (T - 16), y = 8 + r() * (T - 16), branca = r() < 0.6;
    c.fillStyle = branca ? "rgba(255,255,255,0.9)" : "rgba(255,221,87,0.95)";
    c.beginPath();
    c.arc(x, y, T / 200 + r() * (T / 300), 0, Math.PI * 2);
    c.fill();
    if (branca) {
      c.fillStyle = "rgba(255,206,64,0.95)";
      c.beginPath();
      c.arc(x, y, T / 520, 0, Math.PI * 2);
      c.fill();
    }
  }
}

/** Uma tela para desenhar (null onde não há canvas 2D: testes, browsers muito antigos). */
function tela(largura: number, altura: number): { el: HTMLCanvasElement; c: Pincel } | null {
  if (typeof document === "undefined") return null;
  try {
    const el = document.createElement("canvas");
    el.width = largura;
    el.height = altura;
    const c = el.getContext("2d");
    return c ? { el, c } : null;
  } catch {
    return null;
  }
}

function texturaQueRepete(T: number, desenhar: (c: Pincel, T: number) => void): THREE.CanvasTexture | null {
  const t = tela(T, T);
  if (!t) return null;
  desenhar(t.c, T);
  const tex = new THREE.CanvasTexture(t.el);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

const DESENHO_CHAO: Record<IdChao, { T: number; fn: (c: Pincel, T: number, base: Rgb) => void }> = {
  madeira: { T: 512, fn: madeira },
  mosaico: { T: 256, fn: mosaico },
  alcatifa: { T: 256, fn: alcatifa },
  cimento: { T: 512, fn: cimento },
  azulejo: { T: 256, fn: azulejo },
  relva: { T: 256, fn: (c, T, base) => relva(c, T, base, false) },
};

export interface Texturas {
  /** A textura do chão de um acabamento (null = sem canvas 2D: fica a cor lisa). */
  chao: (id: IdChao) => THREE.Texture | null;
  /** O relvado à volta do edifício. */
  relvado: () => THREE.Texture | null;
  /** O céu: um gradiente de cima para baixo, para o fundo da cena. */
  ceu: () => THREE.Texture | null;
  dispose: () => void;
}

/** As texturas de uma cena: feitas à primeira vez que se pedem e libertadas com `dispose`. */
export function criarTexturas(): Texturas {
  const feitas = new Map<string, THREE.Texture | null>();
  const uma = (chave: string, fazer: () => THREE.Texture | null) => {
    if (!feitas.has(chave)) feitas.set(chave, fazer());
    return feitas.get(chave) ?? null;
  };
  return {
    chao: (id) => uma(`chao:${id}`, () => {
      const d = DESENHO_CHAO[id] ?? DESENHO_CHAO.mosaico;
      return texturaQueRepete(d.T, (c, T) => d.fn(c, T, rgb(corDoChao(id))));
    }),
    relvado: () => uma("relvado", () => texturaQueRepete(512, (c, T) => relva(c, T, rgb(COR_RELVADO), true))),
    ceu: () => uma("ceu", () => {
      const t = tela(4, 256);
      if (!t) return null;
      const g = t.c.createLinearGradient(0, 0, 0, 256);
      g.addColorStop(0, CEU.cima);
      g.addColorStop(0.55, CEU.meio);
      g.addColorStop(1, CEU.baixo);
      t.c.fillStyle = g;
      t.c.fillRect(0, 0, 4, 256);
      const tex = new THREE.CanvasTexture(t.el);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    }),
    dispose: () => {
      feitas.forEach((t) => t?.dispose());
      feitas.clear();
    },
  };
}
