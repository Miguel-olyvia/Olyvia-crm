// BMLar Beta: os desenhos que o 3D faz por si, em peças simples como as do catálogo (puro: não importa three). Quem as funde e
// desenha é geometrias.ts e pecas3d.tsx.
//  - a pessoa (o técnico de colete e capacete; quem está no posto, de casaco azul): formas redondas, sem cara de ninguém;
//  - os equipamentos e os postos que ainda não têm modelo no catálogo, feitos à medida do ativo (largura, profundidade e altura).
// A frente é o lado de z positivo, como no catálogo.
import type { FormaPeca, PecaModelo } from "./catalogo";

/** Uma peça como as do catálogo, mais a cápsula («cap»: cilindro de pontas redondas), que só os desenhos daqui usam. */
export type PecaDesenho = Omit<PecaModelo, "f"> & { f: FormaPeca | "cap" };

const P = (f: PecaDesenho["f"], x: number, z: number, y: number, l: number, a: number, p: number, cor: string, mat?: PecaModelo["mat"]): PecaDesenho =>
  (mat ? { f, x, z, y, l, a, p, cor, mat } : { f, x, z, y, l, a, p, cor });

const PELE = "#E2B690", CABELO = "#5A3E2B", CALCA = "#39404D", SAPATO = "#23262D";
const COLETE = "#F58A1F", FAIXA = "#FFE38A", CAPACETE = "#FFD21F", CASACO = "#4462FF", CAMISA = "#FFFFFF";

/** Onde o braço que acena prende ao corpo (o ombro direito). */
export const OMBRO = { x: 0.225, y: 1.02, z: 0 } as const;
export const ALTURA_FIGURA = 1.5;

/** O corpo de uma pessoa, sem o braço direito (esse desenha-se à parte, para poder acenar). */
export function pecasDaFigura(tecnico: boolean, cores: { roupa?: string; calca?: string; cabelo?: string } = {}): PecaDesenho[] {
  const roupa = tecnico ? COLETE : cores.roupa ?? CASACO;
  const CALCA_ = cores.calca ?? CALCA, CABELO_ = cores.cabelo ?? CABELO;
  const pecas: PecaDesenho[] = [
    P("esf", -0.085, 0.03, 0, 0.13, 0.08, 0.22, SAPATO), P("esf", 0.085, 0.03, 0, 0.13, 0.08, 0.22, SAPATO),
    P("cap", -0.085, 0, 0.04, 0.125, 0.54, 0.125, CALCA_), P("cap", 0.085, 0, 0.04, 0.125, 0.54, 0.125, CALCA_),
    P("cap", 0, 0, 0.5, 0.37, 0.58, 0.27, roupa),
    P("cap", -OMBRO.x, 0, 0.55, 0.105, 0.48, 0.105, roupa), P("esf", -OMBRO.x, 0, 0.47, 0.1, 0.1, 0.1, PELE),
    P("esf", 0, 0, 1.1, 0.31, 0.32, 0.31, PELE),
    P("esf", -0.058, 0.142, 1.25, 0.04, 0.05, 0.03, SAPATO), P("esf", 0.058, 0.142, 1.25, 0.04, 0.05, 0.03, SAPATO),
  ];
  if (tecnico) {
    pecas.push(
      P("cil", 0, 0, 0.7, 0.38, 0.05, 0.28, FAIXA), P("cil", 0, 0, 0.84, 0.38, 0.05, 0.28, FAIXA),
      P("esf", 0, -0.005, 1.26, 0.35, 0.24, 0.35, CAPACETE), P("cil", 0, 0.03, 1.335, 0.41, 0.025, 0.43, CAPACETE),
    );
  } else {
    pecas.push(P("esf", 0, -0.025, 1.25, 0.325, 0.2, 0.33, CABELO_), P("cap", 0, 0.105, 0.72, 0.1, 0.3, 0.08, CAMISA));
  }
  return pecas;
}

/** O braço direito, pendurado do ombro (a origem é o ombro). */
export function pecasDoBraco(tecnico: boolean, roupa?: string): PecaDesenho[] {
  return [P("cap", 0, 0, -0.47, 0.105, 0.48, 0.105, tecnico ? COLETE : roupa ?? CASACO), P("esf", 0, 0, -0.55, 0.1, 0.1, 0.1, PELE)];
}

const ACO = "#D9DEE4", GRAFITE = "#2F333B", CINZA = "#8A919C", CLARO = "#F3F1EC", MADEIRA = "#CFA871", VERMELHO = "#E0392B";
const VERDE_LED = "#57E38A", AZUL_LED = "#7FB2FF", AMARELO = "#FFCB2E";

/**
 * O desenho de um equipamento ou de um posto que não tem modelo no catálogo, à medida do ativo: `l` (x) por `p` (z) por `a` (altura).
 * As formas são as de regrasPlanta.ts (Forma); uma forma que não se conhece desenha-se como «caixa».
 */
export function pecasDoAtivo(forma: string, l: number, p: number, a: number): PecaDesenho[] {
  const f = p / 2; // a frente
  switch (forma) {
    case "extintor": {
      const d = Math.min(l, p) * 0.72;
      return [
        P("cap", 0, 0, 0, d, a * 0.8, d, VERMELHO), P("cil", 0, 0, a * 0.42, d * 1.03, a * 0.16, d * 1.03, CLARO),
        P("cil", 0, 0, a * 0.78, d * 0.4, a * 0.12, d * 0.4, GRAFITE), P("caixa", d * 0.2, 0, a * 0.9, d * 0.8, a * 0.06, d * 0.22, GRAFITE),
        P("cap", -d * 0.56, 0, a * 0.2, d * 0.14, a * 0.62, d * 0.14, GRAFITE),
      ];
    }
    case "avac": return [
      P("caixa", -l * 0.36, 0, 0, l * 0.1, a * 0.08, p * 0.8, GRAFITE), P("caixa", l * 0.36, 0, 0, l * 0.1, a * 0.08, p * 0.8, GRAFITE),
      P("arr", 0, 0, a * 0.07, l, a * 0.93, p, CLARO),
      P("esf", -l * 0.14, f - 0.01, a * 0.2, Math.min(l * 0.58, a * 0.7), Math.min(l * 0.58, a * 0.7), 0.07, GRAFITE),
      P("esf", -l * 0.14, f + 0.015, a * 0.2 + Math.min(l * 0.58, a * 0.7) * 0.36, Math.min(l, a) * 0.18, Math.min(l, a) * 0.18, 0.05, CINZA),
      ...[0.2, 0.34, 0.48, 0.62, 0.76].map((t) => P("caixa", l * 0.33, f, a * t, l * 0.2, a * 0.035, 0.02, CINZA)),
      P("caixa", l * 0.33, f, a * 0.88, l * 0.06, a * 0.03, 0.02, VERDE_LED, "luz"),
    ];
    case "elevador": return [
      P("arr", 0, 0, 0, l, a, p, ACO),
      P("caixa", 0, f, 0, l * 0.74, a * 0.8, 0.03, "#4462FF"),
      P("caixa", -l * 0.165, f + 0.012, 0.02, l * 0.315, a * 0.77, 0.03, "#B4BDC8", "metal"), P("caixa", l * 0.165, f + 0.012, 0.02, l * 0.315, a * 0.77, 0.03, "#B4BDC8", "metal"),
      P("caixa", 0, f + 0.012, a * 0.84, l * 0.22, a * 0.05, 0.02, AZUL_LED, "luz"),
      P("caixa", l * 0.43, f + 0.005, a * 0.36, l * 0.06, a * 0.1, 0.02, GRAFITE), P("caixa", l * 0.43, f + 0.018, a * 0.41, l * 0.03, l * 0.03, 0.01, AMARELO, "luz"),
    ];
    case "quadro": return [
      P("arr", 0, 0, 0, l, a, p, "#C9CED6"),
      P("caixa", 0, f, a * 0.06, l * 0.86, a * 0.88, 0.02, "#E2E6EB"),
      P("caixa", l * 0.33, f + 0.015, a * 0.46, l * 0.06, a * 0.1, 0.03, GRAFITE, "metal"),
      P("caixa", -l * 0.12, f + 0.012, a * 0.62, l * 0.3, l * 0.3, 0.01, AMARELO), P("caixa", -l * 0.12, f + 0.018, a * 0.62 + l * 0.07, l * 0.05, l * 0.16, 0.01, GRAFITE),
      P("caixa", -l * 0.2, f + 0.012, a * 0.86, l * 0.07, l * 0.07, 0.01, VERDE_LED, "luz"), P("caixa", -l * 0.06, f + 0.012, a * 0.86, l * 0.07, l * 0.07, 0.01, VERMELHO, "luz"),
    ];
    case "ups": return [
      P("arr", 0, 0, 0, l, a, p, "#3A3F4A"),
      P("caixa", 0, f, a * 0.55, l * 0.8, a * 0.36, 0.02, "#555C69"),
      P("caixa", 0, f + 0.012, a * 0.72, l * 0.5, a * 0.12, 0.01, AZUL_LED, "luz"),
      ...[-0.2, 0, 0.2].map((t) => P("caixa", l * t, f + 0.012, a * 0.6, l * 0.08, l * 0.08, 0.01, VERDE_LED, "luz")),
      ...[0.12, 0.22, 0.32, 0.42].map((t) => P("caixa", 0, f, a * t, l * 0.76, a * 0.03, 0.015, GRAFITE)),
    ];
    case "balcao": return [
      P("arr", 0, p * 0.1, 0, l, a * 0.95, p * 0.8, CLARO),
      P("caixa", 0, p * 0.1 + p * 0.4, 0, l * 0.96, a * 0.12, 0.02, "#4462FF"),
      P("arr", 0, 0.02, a * 0.95, l + 0.06, a * 0.05, p + 0.04, MADEIRA),
      P("caixa", 0, -p * 0.2, a * 0.66, l * 0.9, 0.04, p * 0.5, MADEIRA),
      P("caixa", l * 0.22, -p * 0.05, a, 0.1, 0.07, 0.1, GRAFITE), P("arr", l * 0.22, -p * 0.05, a + 0.07, 0.46, 0.28, 0.035, GRAFITE),
      P("caixa", l * 0.22, -p * 0.05 - 0.02, a + 0.09, 0.42, 0.24, 0.01, AZUL_LED, "luz"),
    ];
    default: return [
      P("arr", 0, 0, 0, l, a, p, "#7E8CA3"),
      P("caixa", 0, 0, a, l * 0.8, 0.02, p * 0.8, "#A9B4C6"),
      P("caixa", 0, f, a * 0.5, l * 0.7, a * 0.3, 0.02, "#5D6A80"),
      P("caixa", l * 0.2, f + 0.012, a * 0.68, l * 0.1, l * 0.1, 0.01, VERDE_LED, "luz"),
    ];
  }
}

/** Quem pediu ao sistema menos movimento não vê animações (pop, aceno, marcadores a flutuar). */
export const semMovimento = (): boolean => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
