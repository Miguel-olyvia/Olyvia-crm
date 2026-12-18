// BMLar Beta (18/12/2026): as regras do modo «Construir» do 3D do edifício. Puras e testadas; não importam three.
// A pessoa constrói o edifício à mão, numa grelha: salas (retângulos com paredes), paredes soltas, portas e janelas (ficam na
// parede mais próxima), objetos genéricos de um catálogo (peças simples: caixas e cilindros) e vários pisos, com caves.
// Guarda-se em bmg_beta_plantas.dados (um JSON por edifício). O que se lê da base passa sempre por lerConstrucao (nunca se confia).
//
// COORDENADAS: metros, absolutas, no mesmo referencial das posições dos ativos (pos_x, pos_z): x para a direita, z para a frente.
// Podem ser negativas (constrói-se para qualquer lado); a planta (regrasPlanta.ts) calcula a origem e a laje a partir do que existe.
import type { AtivoPlanta, Planta } from "./regrasPlanta";

export const VERSAO_CONSTRUCAO = 1;
/** Salas e paredes encaixam de meio em meio metro; objetos, portas e janelas de 25 em 25 cm. */
export const GRELHA = 0.5;
export const GRELHA_FINA = 0.25;
/** Paredes baixas (vê-se o interior de cima, como numa maquete). */
export const ALT_PAREDE = 1.3;
export const ESP_PAREDE = 0.1;
/** Altura do peitoril de uma janela. */
export const PEITORIL = 0.8;
export const NIVEL_MIN = -5;
export const NIVEL_MAX = 60;
/** Nenhuma coordenada passa disto (uma planta lida da base com um número absurdo não estraga a cena). */
export const COORD_MAX = 300;
export const LADO_SALA_MIN = 1;
export const LADO_SALA_MAX = 80;
export const LIMITES = { pisos: 40, salas: 200, paredes: 400, aberturas: 400, objetos: 1500 } as const;

const arred = (v: number) => Math.round(v * 1000) / 1000 + 0; // «+ 0»: nunca devolve o zero negativo
const entre = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max);
/** Encaixa um valor na grelha (e nunca sai dos limites). */
export const encaixar = (v: number, passo: number = GRELHA) => arred(entre(Math.round(v / passo) * passo, -COORD_MAX, COORD_MAX));

// ---------------------------------------------------------------------------------------------------------------- tipos

export type IdChao = "madeira" | "alcatifa" | "mosaico" | "cimento" | "azulejo" | "relva";
export const CHAOS: readonly { id: IdChao; nome: string; cor: string }[] = [
  { id: "mosaico", nome: "Mosaico", cor: "#ECE8E0" },
  { id: "madeira", nome: "Madeira", cor: "#D8B98C" },
  { id: "alcatifa", nome: "Alcatifa", cor: "#B7C0CE" },
  { id: "cimento", nome: "Cimento", cor: "#BEBEB8" },
  { id: "azulejo", nome: "Azulejo", cor: "#CFE4E8" },
  { id: "relva", nome: "Relva", cor: "#A9CB9B" },
];
export const CHAO_POR_OMISSAO: IdChao = "mosaico";
export const corDoChao = (id: IdChao): string => CHAOS.find((c) => c.id === id)?.cor ?? CHAOS[0]!.cor;

export type Rot = 0 | 90 | 180 | 270;
export interface SalaC {
  id: string;
  nome: string;
  /** O canto de trás, à esquerda (o menor x e o menor z). */
  x: number;
  z: number;
  larg: number;
  prof: number;
  chao: IdChao;
  /** O ativo «espaço» que esta sala é (para as avarias, as tarefas e o boneco do técnico). */
  ativoId: string | null;
}
export interface ParedeC { id: string; x1: number; z1: number; x2: number; z2: number }
export type TipoAbertura = "porta" | "janela";
/** Uma porta ou uma janela: um ponto (o centro) em cima de uma parede. */
export interface AberturaC { id: string; tipo: TipoAbertura; x: number; z: number }
export interface ObjetoC { id: string; modelo: string; x: number; z: number; rot: Rot }
export interface PisoC { nivel: number; salas: SalaC[]; paredes: ParedeC[]; aberturas: AberturaC[]; objetos: ObjetoC[] }
export interface Construcao { v: 1; pisos: PisoC[] }

export const LARGURA_ABERTURA: Record<TipoAbertura, number> = { porta: 0.9, janela: 1.2 };

export type TipoItem = "sala" | "parede" | "abertura" | "objeto" | "ativo";
export interface ItemRef { tipo: TipoItem; id: string }

let contador = 0;
/** Um id curto e único (dentro de uma planta chega). */
export function novoId(prefixo: string): string {
  contador += 1;
  const acaso = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);
  return `${prefixo}_${acaso}${contador.toString(36)}`;
}

// ---------------------------------------------------------------------------------------------------------------- catálogo

/** Uma peça de um modelo: caixa ou cilindro, com o centro em (x, z) a contar do centro do modelo, e a base à altura y. */
export interface PecaModelo { f: "caixa" | "cil"; x: number; z: number; y: number; l: number; a: number; p: number; cor: string }
export type IdCategoria = "escritorio" | "convivio" | "wc" | "quarto" | "servico" | "exterior";
export const CATEGORIAS: readonly { id: IdCategoria; nome: string }[] = [
  { id: "escritorio", nome: "Escritório" },
  { id: "convivio", nome: "Copa e estar" },
  { id: "wc", nome: "Casa de banho" },
  { id: "quarto", nome: "Quarto" },
  { id: "servico", nome: "Serviço" },
  { id: "exterior", nome: "Exterior" },
];
export interface ModeloC {
  id: string;
  nome: string;
  categoria: IdCategoria;
  /** A pegada (x por z) e a altura, em metros, com o modelo virado para a frente (z positivo). */
  larg: number;
  prof: number;
  alt: number;
  pecas: PecaModelo[];
}

const C = { madeira: "#C9A97A", escuro: "#3A3F4A", grafite: "#2A2D33", branco: "#FFFFFF", claro: "#E3DED3", metal: "#9EA4AD", tecido: "#7C8AA5", azul: "#4462FF", verde: "#5E9C5A", barro: "#C47A4E", loica: "#F7F7F5", agua: "#CFE4E8", amarelo: "#F2C230", vermelho: "#C8102E", alcatrao: "#B4B4AE" };
const cx = (x: number, z: number, y: number, l: number, a: number, p: number, cor: string): PecaModelo => ({ f: "caixa", x, z, y, l, a, p, cor });
const ci = (x: number, z: number, y: number, d: number, a: number, cor: string): PecaModelo => ({ f: "cil", x, z, y, l: d, a, p: d, cor });

export const MODELOS: readonly ModeloC[] = [
  { id: "secretaria", nome: "Secretária", categoria: "escritorio", larg: 1.4, prof: 0.7, alt: 1.1, pecas: [
    cx(0, 0, 0.7, 1.4, 0.05, 0.7, C.madeira), cx(-0.66, 0, 0, 0.04, 0.7, 0.62, C.escuro), cx(0.66, 0, 0, 0.04, 0.7, 0.62, C.escuro),
    cx(0, -0.18, 0.75, 0.12, 0.08, 0.12, C.grafite), cx(0, -0.18, 0.83, 0.52, 0.3, 0.03, C.grafite)] },
  { id: "cadeira", nome: "Cadeira", categoria: "escritorio", larg: 0.5, prof: 0.5, alt: 0.9, pecas: [
    ci(0, 0, 0, 0.36, 0.05, C.metal), ci(0, 0, 0.05, 0.07, 0.37, C.metal), cx(0, 0.02, 0.42, 0.46, 0.08, 0.44, C.azul), cx(0, -0.2, 0.5, 0.44, 0.4, 0.06, C.azul)] },
  { id: "mesa_reuniao", nome: "Mesa de reuniões", categoria: "escritorio", larg: 2.4, prof: 1.1, alt: 0.75, pecas: [
    cx(0, 0, 0.7, 2.4, 0.05, 1.1, C.madeira), cx(-0.8, 0, 0, 0.1, 0.7, 0.7, C.escuro), cx(0.8, 0, 0, 0.1, 0.7, 0.7, C.escuro)] },
  { id: "armario", nome: "Armário", categoria: "escritorio", larg: 1.0, prof: 0.45, alt: 1.9, pecas: [
    cx(0, 0, 0, 1.0, 1.9, 0.45, C.claro), cx(0, 0.225, 0.05, 0.02, 1.8, 0.02, C.escuro)] },
  { id: "estante", nome: "Estante", categoria: "escritorio", larg: 1.0, prof: 0.35, alt: 1.8, pecas: [
    cx(-0.48, 0, 0, 0.04, 1.8, 0.35, C.madeira), cx(0.48, 0, 0, 0.04, 1.8, 0.35, C.madeira),
    cx(0, 0, 0.05, 0.92, 0.04, 0.33, C.madeira), cx(0, 0, 0.6, 0.92, 0.04, 0.33, C.madeira), cx(0, 0, 1.15, 0.92, 0.04, 0.33, C.madeira), cx(0, 0, 1.74, 0.92, 0.04, 0.33, C.madeira),
    cx(-0.2, 0, 0.64, 0.4, 0.28, 0.22, C.azul), cx(0.22, 0, 1.19, 0.3, 0.24, 0.22, C.vermelho)] },
  { id: "impressora", nome: "Impressora", categoria: "escritorio", larg: 0.6, prof: 0.6, alt: 1.0, pecas: [
    cx(0, 0, 0, 0.56, 0.7, 0.56, C.claro), cx(0, 0, 0.7, 0.6, 0.25, 0.6, C.grafite), cx(0, 0.2, 0.95, 0.4, 0.03, 0.2, C.branco)] },
  { id: "quadro_branco", nome: "Quadro branco", categoria: "escritorio", larg: 1.8, prof: 0.2, alt: 1.9, pecas: [
    cx(0, 0, 0.9, 1.8, 1.0, 0.04, C.branco), cx(-0.8, 0, 0, 0.05, 0.9, 0.2, C.metal), cx(0.8, 0, 0, 0.05, 0.9, 0.2, C.metal)] },
  { id: "balcao_rececao", nome: "Balcão de receção", categoria: "escritorio", larg: 2.0, prof: 0.7, alt: 1.1, pecas: [
    cx(0, 0.1, 0, 2.0, 1.05, 0.5, C.branco), cx(0, 0.1, 1.05, 2.0, 0.05, 0.56, C.madeira), cx(0, -0.25, 0.7, 1.9, 0.04, 0.3, C.madeira)] },

  { id: "sofa", nome: "Sofá", categoria: "convivio", larg: 1.8, prof: 0.85, alt: 0.8, pecas: [
    cx(0, 0.05, 0.12, 1.8, 0.3, 0.75, C.tecido), cx(0, -0.33, 0.42, 1.8, 0.38, 0.2, C.tecido), cx(-0.82, 0.05, 0.42, 0.16, 0.2, 0.75, C.tecido), cx(0.82, 0.05, 0.42, 0.16, 0.2, 0.75, C.tecido)] },
  { id: "poltrona", nome: "Poltrona", categoria: "convivio", larg: 0.85, prof: 0.85, alt: 0.8, pecas: [
    cx(0, 0.05, 0.12, 0.85, 0.3, 0.75, C.tecido), cx(0, -0.33, 0.42, 0.85, 0.38, 0.2, C.tecido), cx(-0.36, 0.05, 0.42, 0.13, 0.2, 0.75, C.tecido), cx(0.36, 0.05, 0.42, 0.13, 0.2, 0.75, C.tecido)] },
  { id: "mesa_centro", nome: "Mesa de centro", categoria: "convivio", larg: 1.0, prof: 0.6, alt: 0.4, pecas: [
    cx(0, 0, 0.34, 1.0, 0.05, 0.6, C.madeira), cx(0, 0, 0, 0.7, 0.34, 0.3, C.escuro)] },
  { id: "mesa_refeicao", nome: "Mesa de refeições", categoria: "convivio", larg: 1.2, prof: 0.8, alt: 0.75, pecas: [
    cx(0, 0, 0.7, 1.2, 0.05, 0.8, C.branco), ci(0, 0, 0, 0.12, 0.7, C.metal), ci(0, 0, 0, 0.5, 0.03, C.metal)] },
  { id: "bancada_copa", nome: "Bancada de copa", categoria: "convivio", larg: 1.8, prof: 0.6, alt: 1.1, pecas: [
    cx(0, 0, 0, 1.8, 0.86, 0.58, C.claro), cx(0, 0, 0.86, 1.8, 0.04, 0.6, C.grafite), cx(0.45, 0, 0.9, 0.5, 0.01, 0.38, C.metal), ci(0.45, -0.2, 0.9, 0.04, 0.2, C.metal)] },
  { id: "frigorifico", nome: "Frigorífico", categoria: "convivio", larg: 0.6, prof: 0.65, alt: 1.8, pecas: [
    cx(0, 0, 0, 0.6, 1.8, 0.62, "#D8DCE0"), cx(0.22, 0.32, 0.9, 0.03, 0.5, 0.03, C.grafite), cx(0, 0.315, 1.15, 0.58, 0.01, 0.01, C.grafite)] },
  { id: "maquina_cafe", nome: "Máquina de venda", categoria: "convivio", larg: 0.8, prof: 0.7, alt: 1.8, pecas: [
    cx(0, 0, 0, 0.8, 1.8, 0.7, C.vermelho), cx(-0.1, 0.35, 0.7, 0.5, 0.9, 0.01, C.grafite), cx(0.28, 0.35, 1.0, 0.14, 0.4, 0.01, C.claro)] },
  { id: "planta", nome: "Planta", categoria: "convivio", larg: 0.5, prof: 0.5, alt: 1.3, pecas: [
    ci(0, 0, 0, 0.34, 0.36, C.barro), ci(0, 0, 0.36, 0.06, 0.3, "#6B4A2B"), ci(0, 0, 0.6, 0.5, 0.45, C.verde), ci(0, 0, 1.05, 0.3, 0.25, C.verde)] },

  { id: "sanita", nome: "Sanita", categoria: "wc", larg: 0.4, prof: 0.65, alt: 0.8, pecas: [
    cx(0, 0.06, 0, 0.36, 0.4, 0.5, C.loica), cx(0, -0.24, 0.4, 0.38, 0.4, 0.16, C.loica), cx(0, 0.08, 0.4, 0.36, 0.03, 0.44, C.claro)] },
  { id: "lavatorio", nome: "Lavatório", categoria: "wc", larg: 0.6, prof: 0.45, alt: 0.95, pecas: [
    cx(0, -0.05, 0, 0.18, 0.72, 0.18, C.loica), cx(0, 0, 0.72, 0.6, 0.14, 0.45, C.loica), cx(0, 0.02, 0.86, 0.42, 0.01, 0.28, C.agua), ci(0, -0.17, 0.86, 0.04, 0.1, C.metal)] },
  { id: "duche", nome: "Base de duche", categoria: "wc", larg: 0.9, prof: 0.9, alt: 1.3, pecas: [
    cx(0, 0, 0, 0.9, 0.08, 0.9, C.loica), cx(0, 0.43, 0.08, 0.9, 1.2, 0.02, C.agua), ci(-0.35, -0.35, 0.08, 0.04, 1.2, C.metal)] },
  { id: "secador_maos", nome: "Secador de mãos", categoria: "wc", larg: 0.35, prof: 0.25, alt: 1.3, pecas: [
    cx(0, 0, 0.95, 0.3, 0.35, 0.22, C.metal)] },

  { id: "cama", nome: "Cama", categoria: "quarto", larg: 1.6, prof: 2.05, alt: 0.95, pecas: [
    cx(0, 0.02, 0, 1.6, 0.3, 2.0, C.madeira), cx(0, 0.02, 0.3, 1.56, 0.2, 1.96, C.branco), cx(0, -0.99, 0, 1.6, 0.95, 0.06, C.madeira),
    cx(-0.4, -0.72, 0.5, 0.6, 0.1, 0.38, C.claro), cx(0.4, -0.72, 0.5, 0.6, 0.1, 0.38, C.claro), cx(0, 0.45, 0.5, 1.58, 0.03, 1.0, C.tecido)] },
  { id: "mesa_cabeceira", nome: "Mesa de cabeceira", categoria: "quarto", larg: 0.45, prof: 0.4, alt: 0.75, pecas: [
    cx(0, 0, 0, 0.45, 0.5, 0.4, C.madeira), ci(0, 0, 0.5, 0.1, 0.12, C.metal), ci(0, 0, 0.62, 0.22, 0.13, C.amarelo)] },
  { id: "roupeiro", nome: "Roupeiro", categoria: "quarto", larg: 1.2, prof: 0.6, alt: 2.0, pecas: [
    cx(0, 0, 0, 1.2, 2.0, 0.6, C.madeira), cx(0, 0.3, 0.05, 0.02, 1.9, 0.02, C.escuro)] },

  { id: "escadas", nome: "Escadas", categoria: "servico", larg: 1.2, prof: 3.0, alt: 1.6, pecas:
    Array.from({ length: 8 }, (_, i) => cx(0, 1.3125 - i * 0.375, 0, 1.2, (i + 1) * 0.2, 0.375, i % 2 ? "#D9D5CC" : C.claro)) },
  { id: "carrinho_limpeza", nome: "Carrinho de limpeza", categoria: "servico", larg: 0.6, prof: 0.95, alt: 1.05, pecas: [
    cx(0, 0, 0.12, 0.56, 0.06, 0.9, C.metal), cx(0, 0.22, 0.18, 0.4, 0.4, 0.36, C.amarelo), cx(0, -0.24, 0.18, 0.4, 0.55, 0.36, C.azul),
    cx(0, -0.45, 0.18, 0.5, 0.85, 0.03, C.metal), ci(0.2, 0.36, 0.58, 0.03, 0.45, "#6B4A2B")] },
  { id: "caixote", nome: "Caixote do lixo", categoria: "servico", larg: 0.45, prof: 0.45, alt: 0.7, pecas: [
    ci(0, 0, 0, 0.4, 0.62, C.escuro), ci(0, 0, 0.62, 0.44, 0.06, C.grafite)] },
  { id: "bastidor", nome: "Bastidor de rede", categoria: "servico", larg: 0.6, prof: 0.8, alt: 2.0, pecas: [
    cx(0, 0, 0, 0.6, 2.0, 0.8, C.grafite), cx(0, 0.4, 0.3, 0.5, 1.5, 0.01, C.escuro), cx(-0.15, 0.41, 1.5, 0.05, 0.03, 0.01, C.verde), cx(0, 0.41, 1.5, 0.05, 0.03, 0.01, C.verde)] },
  { id: "palete", nome: "Palete com caixas", categoria: "servico", larg: 1.2, prof: 0.8, alt: 1.1, pecas: [
    cx(0, 0, 0, 1.2, 0.14, 0.8, C.madeira), cx(-0.3, 0, 0.14, 0.56, 0.5, 0.74, "#C9A56B"), cx(0.3, 0, 0.14, 0.56, 0.5, 0.74, "#C9A56B"), cx(0, 0, 0.64, 0.7, 0.45, 0.6, "#C9A56B")] },

  { id: "estacionamento", nome: "Lugar de estacionamento", categoria: "exterior", larg: 2.5, prof: 5.0, alt: 0.03, pecas: [
    cx(0, 0, 0, 2.5, 0.02, 5.0, C.alcatrao), cx(-1.2, 0, 0.02, 0.1, 0.01, 5.0, C.branco), cx(1.2, 0, 0.02, 0.1, 0.01, 5.0, C.branco)] },
  { id: "carro", nome: "Carro", categoria: "exterior", larg: 1.8, prof: 4.2, alt: 1.45, pecas: [
    cx(0, 0, 0.25, 1.8, 0.55, 4.2, C.azul), cx(0, -0.2, 0.8, 1.6, 0.6, 2.1, "#C9D4F5"),
    cx(-0.83, 1.35, 0, 0.14, 0.55, 0.62, C.grafite), cx(0.83, 1.35, 0, 0.14, 0.55, 0.62, C.grafite), cx(-0.83, -1.35, 0, 0.14, 0.55, 0.62, C.grafite), cx(0.83, -1.35, 0, 0.14, 0.55, 0.62, C.grafite)] },
  { id: "arvore", nome: "Árvore", categoria: "exterior", larg: 1.8, prof: 1.8, alt: 3.2, pecas: [
    ci(0, 0, 0, 0.3, 1.4, "#6B4A2B"), ci(0, 0, 1.2, 1.8, 1.2, C.verde), ci(0, 0, 2.4, 1.1, 0.8, C.verde)] },
  { id: "canteiro", nome: "Canteiro", categoria: "exterior", larg: 2.0, prof: 0.6, alt: 0.7, pecas: [
    cx(0, 0, 0, 2.0, 0.35, 0.6, C.claro), cx(0, 0, 0.35, 1.9, 0.35, 0.5, C.verde)] },
  { id: "banco_jardim", nome: "Banco de jardim", categoria: "exterior", larg: 1.6, prof: 0.55, alt: 0.85, pecas: [
    cx(0, 0.05, 0.4, 1.6, 0.06, 0.45, C.madeira), cx(0, -0.22, 0.46, 1.6, 0.4, 0.05, C.madeira), cx(-0.7, 0.05, 0, 0.06, 0.4, 0.45, C.escuro), cx(0.7, 0.05, 0, 0.06, 0.4, 0.45, C.escuro)] },
];
const MODELO_POR_ID = new Map(MODELOS.map((m) => [m.id, m]));
export const modeloPorId = (id: string): ModeloC | undefined => MODELO_POR_ID.get(id);

/** A pegada do objeto no chão, já rodado. */
export function pegadaDoObjeto(o: Pick<ObjetoC, "modelo" | "rot">): { larg: number; prof: number; alt: number } {
  const m = modeloPorId(o.modelo);
  if (!m) return { larg: 0.6, prof: 0.6, alt: 0.6 };
  return o.rot === 90 || o.rot === 270 ? { larg: m.prof, prof: m.larg, alt: m.alt } : { larg: m.larg, prof: m.prof, alt: m.alt };
}
export const rodar = (r: Rot): Rot => (((r + 90) % 360) as Rot);

// ---------------------------------------------------------------------------------------------------------------- pisos

/** Um nível aceite: de meio em meio (a sobreloja é 0,5), entre a cave mais funda e a cobertura (99). */
export const nivelValido = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n >= NIVEL_MIN && n <= 99 && Number.isInteger(n * 2);

export function nomeDoNivel(n: number): string {
  if (n === 0) return "RC";
  if (n === 0.5) return "Sobreloja";
  if (n === -1) return "Cave";
  if (n < 0) return `Cave ${-n}`;
  if (n === 98) return "Sótão";
  if (n === 99) return "Cobertura";
  return `Piso ${n}`;
}

export const pisoVazio = (nivel: number): PisoC => ({ nivel, salas: [], paredes: [], aberturas: [], objetos: [] });
export const construcaoVazia = (): Construcao => ({ v: VERSAO_CONSTRUCAO, pisos: [pisoVazio(0)] });
export const temConteudo = (p: PisoC | null | undefined): boolean => !!p && p.salas.length + p.paredes.length + p.objetos.length > 0;
export const pisoDaConstrucao = (c: Construcao, nivel: number): PisoC | undefined => c.pisos.find((p) => p.nivel === nivel);
const ordenar = (pisos: PisoC[]) => [...pisos].sort((a, b) => a.nivel - b.nivel);

/** Aplica uma mudança a um piso (os outros ficam como estão). */
export function mudarPiso(c: Construcao, nivel: number, fn: (p: PisoC) => PisoC): Construcao {
  return { ...c, pisos: c.pisos.map((p) => (p.nivel === nivel ? fn(p) : p)) };
}

/** O nível que «mais um andar» ou «mais uma cave» criava, ou null se já não dá. */
export function nivelNovo(c: Construcao, para: "cima" | "baixo"): number | null {
  if (c.pisos.length >= LIMITES.pisos) return null;
  const inteiros = c.pisos.map((p) => p.nivel).filter((n) => Number.isInteger(n) && n < 90);
  if (!inteiros.length) return 0;
  const n = para === "cima" ? Math.max(...inteiros) + 1 : Math.min(...inteiros) - 1;
  return n > NIVEL_MAX || n < NIVEL_MIN ? null : n;
}

/** Junta um piso por cima do mais alto ou por baixo do mais baixo (uma cave). */
export function adicionarPiso(c: Construcao, para: "cima" | "baixo"): { c: Construcao; nivel: number } | null {
  const nivel = nivelNovo(c, para);
  if (nivel == null || pisoDaConstrucao(c, nivel)) return null;
  return { c: { ...c, pisos: ordenar([...c.pisos, pisoVazio(nivel)]) }, nivel };
}

/** Copia as salas, as paredes, as portas, as janelas e os objetos de um piso para outro (por cima do que lá estiver). */
export function copiarPiso(c: Construcao, de: number, para: number): Construcao {
  const origem = pisoDaConstrucao(c, de);
  if (!origem || de === para || !pisoDaConstrucao(c, para)) return c;
  return mudarPiso(c, para, () => ({
    nivel: para,
    // as ligações aos ativos não se copiam: cada espaço só pode ser uma sala
    salas: origem.salas.map((s) => ({ ...s, id: novoId("s"), ativoId: null })),
    paredes: origem.paredes.map((p) => ({ ...p, id: novoId("p") })),
    aberturas: origem.aberturas.map((a) => ({ ...a, id: novoId("a") })),
    objetos: origem.objetos.map((o) => ({ ...o, id: novoId("o") })),
  }));
}

/** Tira um piso (nunca o último). */
export function removerPiso(c: Construcao, nivel: number): Construcao {
  if (c.pisos.length <= 1 || !pisoDaConstrucao(c, nivel)) return c;
  return { ...c, pisos: c.pisos.filter((p) => p.nivel !== nivel) };
}

// ---------------------------------------------------------------------------------------------------------------- paredes

export interface Segmento { x1: number; z1: number; x2: number; z2: number; salaId: string | null; paredeId: string | null }

/** Todas as paredes de um piso: os quatro lados de cada sala e as paredes soltas. */
export function segmentosDoPiso(p: PisoC): Segmento[] {
  const out: Segmento[] = [];
  for (const s of p.salas) {
    const x0 = s.x, z0 = s.z, x1 = s.x + s.larg, z1 = s.z + s.prof;
    out.push(
      { x1: x0, z1: z0, x2: x1, z2: z0, salaId: s.id, paredeId: null },
      { x1: x1, z1: z0, x2: x1, z2: z1, salaId: s.id, paredeId: null },
      { x1: x1, z1: z1, x2: x0, z2: z1, salaId: s.id, paredeId: null },
      { x1: x0, z1: z1, x2: x0, z2: z0, salaId: s.id, paredeId: null },
    );
  }
  for (const w of p.paredes) out.push({ x1: w.x1, z1: w.z1, x2: w.x2, z2: w.z2, salaId: null, paredeId: w.id });
  return out;
}

/** O ponto de um segmento mais perto de (x, z): a distância ao longo dele (`s`), a distância a ele e o comprimento. */
export function projetar(seg: Pick<Segmento, "x1" | "z1" | "x2" | "z2">, x: number, z: number): { s: number; dist: number; px: number; pz: number; comp: number } {
  const dx = seg.x2 - seg.x1, dz = seg.z2 - seg.z1;
  const comp = Math.hypot(dx, dz);
  if (comp < 1e-6) return { s: 0, dist: Math.hypot(x - seg.x1, z - seg.z1), px: seg.x1, pz: seg.z1, comp: 0 };
  const s = entre(((x - seg.x1) * dx + (z - seg.z1) * dz) / comp, 0, comp);
  const px = seg.x1 + (dx / comp) * s, pz = seg.z1 + (dz / comp) * s;
  return { s, dist: Math.hypot(x - px, z - pz), px, pz, comp };
}

/** A parede mais perto de um ponto (até `max` metros), para lá pôr uma porta ou uma janela. */
export function paredeMaisProxima(p: PisoC, x: number, z: number, max = 0.8): { seg: Segmento; s: number; dist: number; comp: number } | null {
  let melhor: { seg: Segmento; s: number; dist: number; comp: number } | null = null;
  for (const seg of segmentosDoPiso(p)) {
    const r = projetar(seg, x, z);
    if (r.comp < 0.5 || r.dist > max) continue;
    if (!melhor || r.dist < melhor.dist - 1e-9) melhor = { seg, s: r.s, dist: r.dist, comp: r.comp };
  }
  return melhor;
}

/** Tolerância para dizer que uma porta ou janela está em cima de uma parede. */
const EM_CIMA = 0.15;

/**
 * Onde fica uma porta ou janela posta perto de (x, z): em cima da parede mais próxima, de 25 em 25 cm ao longo dela, inteira dentro
 * da parede e sem pisar outra abertura. null = não há parede perto, a parede é curta de mais ou o sítio está ocupado.
 */
export function encaixarAbertura(p: PisoC, tipo: TipoAbertura, x: number, z: number, ignorarId?: string): { x: number; z: number } | null {
  const perto = paredeMaisProxima(p, x, z);
  if (!perto) return null;
  const larg = LARGURA_ABERTURA[tipo];
  const folga = larg / 2 + 0.1;
  if (perto.comp < larg + 0.2) return null;
  const s = entre(Math.round(perto.s / GRELHA_FINA) * GRELHA_FINA, folga, perto.comp - folga);
  const { seg, comp } = perto;
  const px = arred(seg.x1 + ((seg.x2 - seg.x1) / comp) * s), pz = arred(seg.z1 + ((seg.z2 - seg.z1) / comp) * s);
  for (const a of p.aberturas) {
    if (a.id === ignorarId) continue;
    if (Math.hypot(a.x - px, a.z - pz) < (LARGURA_ABERTURA[a.tipo] + larg) / 2) return null;
  }
  return { x: px, z: pz };
}

export interface PecaParede {
  tipo: "parede" | "vidro" | "folha";
  /** O centro da peça, no chão. */
  x: number;
  z: number;
  comp: number;
  /** O ângulo da peça no plano do piso (radianos, de x para z). */
  angulo: number;
  y0: number;
  alt: number;
  esp: number;
}

/**
 * As peças de uma parede já com as aberturas: troços de parede inteira, o peitoril e o vidro de cada janela, e a folha de cada
 * porta (aberta, presa a um dos lados do vão).
 */
export function pecasDaParede(seg: Pick<Segmento, "x1" | "z1" | "x2" | "z2">, aberturas: readonly AberturaC[], alt: number = ALT_PAREDE): PecaParede[] {
  const dx = seg.x2 - seg.x1, dz = seg.z2 - seg.z1;
  const comp = Math.hypot(dx, dz);
  if (comp < 0.05) return [];
  const ux = dx / comp, uz = dz / comp, angulo = Math.atan2(dz, dx);
  const cortes = aberturas
    .map((a) => ({ a, r: projetar(seg, a.x, a.z) }))
    .filter(({ r }) => r.dist <= EM_CIMA && r.s > 0.01 && r.s < comp - 0.01)
    .map(({ a, r }) => ({ tipo: a.tipo, de: Math.max(0, r.s - LARGURA_ABERTURA[a.tipo] / 2), ate: Math.min(comp, r.s + LARGURA_ABERTURA[a.tipo] / 2) }))
    .sort((p, q) => p.de - q.de);
  const out: PecaParede[] = [];
  const troco = (de: number, ate: number, tipo: PecaParede["tipo"], y0: number, h: number, esp: number) => {
    if (ate - de < 0.02 || h <= 0) return;
    const m = (de + ate) / 2;
    out.push({ tipo, x: arred(seg.x1 + ux * m), z: arred(seg.z1 + uz * m), comp: arred(ate - de), angulo, y0, alt: h, esp });
  };
  let cursor = 0;
  for (const c of cortes) {
    const de = Math.max(cursor, c.de);
    if (c.ate <= de) continue;
    troco(cursor, de, "parede", 0, alt, ESP_PAREDE);
    if (c.tipo === "janela") {
      troco(de, c.ate, "parede", 0, Math.min(PEITORIL, alt), ESP_PAREDE);
      troco(de, c.ate, "vidro", PEITORIL, alt - PEITORIL, 0.04);
    } else {
      // a folha: presa no início do vão e aberta 70 graus para um dos lados
      const larg = c.ate - de, a2 = angulo + (70 * Math.PI) / 180;
      out.push({ tipo: "folha", x: arred(seg.x1 + ux * de + (Math.cos(a2) * larg) / 2), z: arred(seg.z1 + uz * de + (Math.sin(a2) * larg) / 2), comp: arred(larg), angulo: a2, y0: 0, alt, esp: 0.05 });
    }
    cursor = c.ate;
  }
  troco(cursor, comp, "parede", 0, alt, ESP_PAREDE);
  return out;
}

/** Tira as portas e janelas que ficaram sem parede (depois de mover, encolher ou apagar uma sala ou uma parede). */
export function limparAberturas(p: PisoC): PisoC {
  const segs = segmentosDoPiso(p);
  const fica = p.aberturas.filter((a) => segs.some((s) => { const r = projetar(s, a.x, a.z); return r.comp >= 0.5 && r.dist <= EM_CIMA; }));
  return fica.length === p.aberturas.length ? p : { ...p, aberturas: fica };
}

// ---------------------------------------------------------------------------------------------------------------- criar

/** Uma sala nova pelos dois cantos de um arrasto (encaixada na grelha, com pelo menos 1 m de lado). null = pequena de mais. */
export function novaSala(p: PisoC, ax: number, az: number, bx: number, bz: number): SalaC | null {
  if (p.salas.length >= LIMITES.salas) return null;
  const x0 = encaixar(Math.min(ax, bx)), z0 = encaixar(Math.min(az, bz));
  const larg = arred(Math.min(LADO_SALA_MAX, encaixar(Math.max(ax, bx)) - x0)), prof = arred(Math.min(LADO_SALA_MAX, encaixar(Math.max(az, bz)) - z0));
  if (larg < LADO_SALA_MIN || prof < LADO_SALA_MIN) return null;
  return { id: novoId("s"), nome: nomeSalaSeguinte(p), x: x0, z: z0, larg, prof, chao: CHAO_POR_OMISSAO, ativoId: null };
}

/** «Sala 1», «Sala 2»…: o primeiro número que ainda não está em uso neste piso. */
export function nomeSalaSeguinte(p: PisoC): string {
  const usados = new Set(p.salas.map((s) => s.nome.trim().toLowerCase()));
  for (let i = 1; ; i++) if (!usados.has(`sala ${i}`)) return `Sala ${i}`;
}

/** Uma parede solta pelos dois pontos de um arrasto (encaixada na grelha, com pelo menos meio metro). */
/**
 * As pontas de uma parede desenhada com o dedo, na grelha. Um traço quase direito (até cerca de 10 graus de um eixo) fica mesmo
 * direito: ninguém consegue arrastar perfeitamente na horizontal. Mais inclinado do que isso, fica na diagonal que se desenhou.
 */
export function pontasDaParede(ax: number, az: number, bx: number, bz: number): { x1: number; z1: number; x2: number; z2: number } {
  const x1 = encaixar(ax), z1 = encaixar(az);
  let x2 = encaixar(bx), z2 = encaixar(bz);
  const dx = Math.abs(bx - ax), dz = Math.abs(bz - az);
  if (dz <= dx * 0.18) z2 = z1;
  else if (dx <= dz * 0.18) x2 = x1;
  return { x1, z1, x2, z2 };
}

export function novaParede(p: PisoC, ax: number, az: number, bx: number, bz: number): ParedeC | null {
  if (p.paredes.length >= LIMITES.paredes) return null;
  const w = { id: novoId("p"), ...pontasDaParede(ax, az, bx, bz) };
  return Math.hypot(w.x2 - w.x1, w.z2 - w.z1) < GRELHA ? null : w;
}

export function novaAbertura(p: PisoC, tipo: TipoAbertura, x: number, z: number): AberturaC | null {
  if (p.aberturas.length >= LIMITES.aberturas) return null;
  const onde = encaixarAbertura(p, tipo, x, z);
  return onde ? { id: novoId("a"), tipo, ...onde } : null;
}

export function novoObjeto(p: PisoC, modelo: string, x: number, z: number, rot: Rot): ObjetoC | null {
  if (p.objetos.length >= LIMITES.objetos || !modeloPorId(modelo)) return null;
  return { id: novoId("o"), modelo, x: encaixar(x, GRELHA_FINA), z: encaixar(z, GRELHA_FINA), rot };
}

// ---------------------------------------------------------------------------------------------------------------- mexer

/** O ponto de um item que anda com o arrasto: o canto da sala, a primeira ponta da parede, o centro do resto. */
export function ancoraDoItem(p: PisoC, ref: ItemRef): { x: number; z: number } | null {
  if (ref.tipo === "sala") { const s = p.salas.find((i) => i.id === ref.id); return s ? { x: s.x, z: s.z } : null; }
  if (ref.tipo === "parede") { const w = p.paredes.find((i) => i.id === ref.id); return w ? { x: w.x1, z: w.z1 } : null; }
  if (ref.tipo === "abertura") { const a = p.aberturas.find((i) => i.id === ref.id); return a ? { x: a.x, z: a.z } : null; }
  if (ref.tipo === "objeto") { const o = p.objetos.find((i) => i.id === ref.id); return o ? { x: o.x, z: o.z } : null; }
  return null;
}

const naLinha = (seg: Pick<Segmento, "x1" | "z1" | "x2" | "z2">, a: AberturaC) => { const r = projetar(seg, a.x, a.z); return r.comp >= 0.5 && r.dist <= EM_CIMA; };

/**
 * Põe a âncora de um item em (x, z). Uma sala ou uma parede levam consigo as suas portas e janelas; uma porta ou janela volta a
 * encaixar na parede mais próxima (se não houver, fica onde estava).
 */
export function moverItem(p: PisoC, ref: ItemRef, x: number, z: number): PisoC {
  if (ref.tipo === "sala") {
    const s = p.salas.find((i) => i.id === ref.id);
    if (!s) return p;
    const nx = encaixar(x), nz = encaixar(z), dx = nx - s.x, dz = nz - s.z;
    if (!dx && !dz) return p;
    const lados = segmentosDoPiso({ ...p, salas: [s], paredes: [] });
    const aberturas = p.aberturas.map((a) => (lados.some((l) => naLinha(l, a)) ? { ...a, x: arred(a.x + dx), z: arred(a.z + dz) } : a));
    return limparAberturas({ ...p, salas: p.salas.map((i) => (i.id === s.id ? { ...s, x: nx, z: nz } : i)), aberturas });
  }
  if (ref.tipo === "parede") {
    const w = p.paredes.find((i) => i.id === ref.id);
    if (!w) return p;
    const nx = encaixar(x), nz = encaixar(z), dx = nx - w.x1, dz = nz - w.z1;
    if (!dx && !dz) return p;
    const aberturas = p.aberturas.map((a) => (naLinha(w, a) ? { ...a, x: arred(a.x + dx), z: arred(a.z + dz) } : a));
    return limparAberturas({ ...p, paredes: p.paredes.map((i) => (i.id === w.id ? { ...w, x1: nx, z1: nz, x2: encaixar(w.x2 + dx), z2: encaixar(w.z2 + dz) } : i)), aberturas });
  }
  if (ref.tipo === "abertura") {
    const a = p.aberturas.find((i) => i.id === ref.id);
    const onde = a ? encaixarAbertura(p, a.tipo, x, z, a.id) : null;
    if (!a || !onde || (onde.x === a.x && onde.z === a.z)) return p;
    return { ...p, aberturas: p.aberturas.map((i) => (i.id === a.id ? { ...a, ...onde } : i)) };
  }
  if (ref.tipo === "objeto") {
    const nx = encaixar(x, GRELHA_FINA), nz = encaixar(z, GRELHA_FINA);
    return { ...p, objetos: p.objetos.map((o) => (o.id === ref.id && (o.x !== nx || o.z !== nz) ? { ...o, x: nx, z: nz } : o)) };
  }
  return p;
}

/** Muda a largura e a profundidade de uma sala (o canto de trás, à esquerda, fica no sítio). */
export function redimensionarSala(p: PisoC, id: string, larg: number, prof: number): PisoC {
  const l = entre(encaixar(larg), LADO_SALA_MIN, LADO_SALA_MAX), f = entre(encaixar(prof), LADO_SALA_MIN, LADO_SALA_MAX);
  return limparAberturas({ ...p, salas: p.salas.map((s) => (s.id === id ? { ...s, larg: l, prof: f } : s)) });
}

export function mudarSala(p: PisoC, id: string, dados: Partial<Pick<SalaC, "nome" | "chao" | "ativoId">>): PisoC {
  return {
    ...p,
    salas: p.salas.map((s) => {
      if (s.id === id) return { ...s, ...dados, nome: (dados.nome ?? s.nome).slice(0, 60) };
      // um espaço só pode ser uma sala: ligar noutra sala desliga desta
      return dados.ativoId && s.ativoId === dados.ativoId ? { ...s, ativoId: null } : s;
    }),
  };
}

export function rodarObjeto(p: PisoC, id: string): PisoC {
  return { ...p, objetos: p.objetos.map((o) => (o.id === id ? { ...o, rot: rodar(o.rot) } : o)) };
}

/** Uma cópia do objeto, meio metro ao lado. Devolve também o id novo (para ficar escolhido). */
export function duplicarObjeto(p: PisoC, id: string): { p: PisoC; id: string } | null {
  const o = p.objetos.find((i) => i.id === id);
  if (!o || p.objetos.length >= LIMITES.objetos) return null;
  const novo = { ...o, id: novoId("o"), x: encaixar(o.x + GRELHA, GRELHA_FINA), z: encaixar(o.z + GRELHA, GRELHA_FINA) };
  return { p: { ...p, objetos: [...p.objetos, novo] }, id: novo.id };
}

export function apagarItem(p: PisoC, ref: ItemRef): PisoC {
  if (ref.tipo === "sala") return limparAberturas({ ...p, salas: p.salas.filter((s) => s.id !== ref.id) });
  if (ref.tipo === "parede") return limparAberturas({ ...p, paredes: p.paredes.filter((w) => w.id !== ref.id) });
  if (ref.tipo === "abertura") return { ...p, aberturas: p.aberturas.filter((a) => a.id !== ref.id) };
  if (ref.tipo === "objeto") return { ...p, objetos: p.objetos.filter((o) => o.id !== ref.id) };
  return p;
}

// ---------------------------------------------------------------------------------------------------------------- escolher com o dedo

export interface Raio { ox: number; oy: number; oz: number; dx: number; dy: number; dz: number }
/** Um volume tocável (um objeto do catálogo ou um ativo): centro no chão, pegada e altura. */
export interface CaixaAlvo { ref: ItemRef; x: number; z: number; larg: number; prof: number; alt: number; y?: number }

/** Onde o raio toca no plano do chão (y = `y`), ou null se não toca (a olhar para cima ou de lado). */
export function pontoNoChao(r: Raio, y = 0): { x: number; z: number } | null {
  if (Math.abs(r.dy) < 1e-6) return null;
  const t = (y - r.oy) / r.dy;
  return t <= 0 ? null : { x: r.ox + r.dx * t, z: r.oz + r.dz * t };
}

/** A distância ao longo do raio a que ele entra numa caixa alinhada aos eixos, ou null se não lhe toca. */
export function raioNaCaixa(r: Raio, cxm: number, czm: number, larg: number, prof: number, y0: number, y1: number): number | null {
  let tMin = 0, tMax = Infinity;
  const eixos: [number, number, number, number][] = [[r.ox, r.dx, cxm - larg / 2, cxm + larg / 2], [r.oy, r.dy, y0, y1], [r.oz, r.dz, czm - prof / 2, czm + prof / 2]];
  for (const [o, d, min, max] of eixos) {
    if (Math.abs(d) < 1e-9) { if (o < min || o > max) return null; continue; }
    const t1 = (min - o) / d, t2 = (max - o) / d;
    tMin = Math.max(tMin, Math.min(t1, t2));
    tMax = Math.min(tMax, Math.max(t1, t2));
    if (tMin > tMax) return null;
  }
  return tMin;
}

/** Os volumes tocáveis dos objetos de um piso (um objeto pequeno ou raso tem um alvo maior do que ele: dedo num telemóvel). */
export function alvosDosObjetos(p: PisoC): CaixaAlvo[] {
  return p.objetos.map((o) => {
    const f = pegadaDoObjeto(o);
    return { ref: { tipo: "objeto" as const, id: o.id }, x: o.x, z: o.z, larg: Math.max(0.7, f.larg), prof: Math.max(0.7, f.prof), alt: Math.max(0.5, f.alt) };
  });
}

/**
 * O que o dedo escolheu: primeiro os volumes (objetos e ativos, o mais perto da câmara), depois, pelo ponto no chão, uma porta
 * ou janela, uma parede solta e por fim a sala (a mais pequena, se houver salas dentro de salas).
 */
export function escolherItem(p: PisoC, alvos: readonly CaixaAlvo[], r: Raio): ItemRef | null {
  let melhor: { ref: ItemRef; t: number } | null = null;
  for (const a of alvos) {
    const t = raioNaCaixa(r, a.x, a.z, a.larg, a.prof, a.y ?? 0, (a.y ?? 0) + a.alt);
    if (t != null && (!melhor || t < melhor.t)) melhor = { ref: a.ref, t };
  }
  if (melhor) return melhor.ref;
  const chao = pontoNoChao(r);
  if (!chao) return null;
  let perto: { ref: ItemRef; d: number } | null = null;
  for (const a of p.aberturas) {
    const d = Math.hypot(a.x - chao.x, a.z - chao.z);
    if (d <= 0.55 && (!perto || d < perto.d)) perto = { ref: { tipo: "abertura", id: a.id }, d };
  }
  if (perto) return perto.ref;
  for (const w of p.paredes) {
    const d = projetar(w, chao.x, chao.z).dist;
    if (d <= 0.3 && (!perto || d < perto.d)) perto = { ref: { tipo: "parede", id: w.id }, d };
  }
  if (perto) return perto.ref;
  const dentro = p.salas.filter((s) => chao.x >= s.x && chao.x <= s.x + s.larg && chao.z >= s.z && chao.z <= s.z + s.prof).sort((a, b) => a.larg * a.prof - b.larg * b.prof);
  return dentro[0] ? { tipo: "sala", id: dentro[0].id } : null;
}

// ---------------------------------------------------------------------------------------------------------------- medidas

export interface Limites { minX: number; minZ: number; maxX: number; maxZ: number }

function alargar(l: Limites | null, x0: number, z0: number, x1: number, z1: number): Limites {
  return l
    ? { minX: Math.min(l.minX, x0, x1), minZ: Math.min(l.minZ, z0, z1), maxX: Math.max(l.maxX, x0, x1), maxZ: Math.max(l.maxZ, z0, z1) }
    : { minX: Math.min(x0, x1), minZ: Math.min(z0, z1), maxX: Math.max(x0, x1), maxZ: Math.max(z0, z1) };
}

export function limitesDoPiso(p: PisoC, base: Limites | null = null): Limites | null {
  let l = base;
  for (const s of p.salas) l = alargar(l, s.x, s.z, s.x + s.larg, s.z + s.prof);
  for (const w of p.paredes) l = alargar(l, w.x1, w.z1, w.x2, w.z2);
  for (const o of p.objetos) { const f = pegadaDoObjeto(o); l = alargar(l, o.x - f.larg / 2, o.z - f.prof / 2, o.x + f.larg / 2, o.z + f.prof / 2); }
  return l;
}

/** O retângulo que apanha tudo o que está construído, em todos os pisos. null = nada construído. */
export function limitesDaConstrucao(c: Construcao | null | undefined): Limites | null {
  let l: Limites | null = null;
  for (const p of c?.pisos ?? []) l = limitesDoPiso(p, l);
  return l;
}

/** «4,5 × 3 m · 13,5 m²» */
export function medidasDaSala(larg: number, prof: number): string {
  const n = (v: number) => (Math.round(v * 100) / 100).toLocaleString("pt-PT", { maximumFractionDigits: 2 });
  return `${n(larg)} × ${n(prof)} m · ${n(larg * prof)} m²`;
}

/** Quantas coisas há construídas (para o resumo e para o texto do 3D). */
export function contarConstrucao(c: Construcao | null | undefined): { pisos: number; salas: number; objetos: number } {
  const pisos = (c?.pisos ?? []).filter(temConteudo);
  return { pisos: pisos.length, salas: pisos.reduce((s, p) => s + p.salas.length, 0), objetos: pisos.reduce((s, p) => s + p.objetos.length, 0) };
}

// ---------------------------------------------------------------------------------------------------------------- ler e começar

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? arred(entre(v, -COORD_MAX, COORD_MAX)) : null);
const texto = (v: unknown, max: number): string | null => (typeof v === "string" && v.length > 0 && v.length <= max ? v : null);
const lista = (v: unknown, max: number): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((i): i is Record<string, unknown> => !!i && typeof i === "object").slice(0, max) : []);

/**
 * A planta construída lida da base (JSON de fora): só passa o que tem a forma certa; o resto cai, sem rebentar. Números fora dos
 * limites encostam aos limites; modelos que já não existem no catálogo saem. null = não é uma planta.
 */
/** Quantas peças (pisos, salas, paredes, aberturas e objetos) tem um JSON de planta, lido ou por ler: serve para saber se a leitura deixou alguma de fora. */
export function contarPecas(json: unknown): number {
  const pisos = (json as { pisos?: unknown } | null)?.pisos;
  if (!Array.isArray(pisos)) return 0;
  let n = pisos.length;
  for (const p of pisos) for (const k of ["salas", "paredes", "aberturas", "objetos"] as const) {
    const l = (p as Record<string, unknown> | null)?.[k];
    if (Array.isArray(l)) n += l.length;
  }
  return n;
}

export function lerConstrucao(json: unknown): Construcao | null {
  if (!json || typeof json !== "object" || (json as { v?: unknown }).v !== VERSAO_CONSTRUCAO) return null;
  const pisos: PisoC[] = [];
  const vistos = new Set<number>();
  for (const bruto of lista((json as { pisos?: unknown }).pisos, LIMITES.pisos)) {
    const nivel = bruto.nivel;
    if (!nivelValido(nivel) || vistos.has(nivel)) continue;
    vistos.add(nivel);
    const ids = new Set<string>();
    const id = (v: unknown): string | null => { const t = texto(v, 40); if (!t || ids.has(t)) return null; ids.add(t); return t; };
    const piso = pisoVazio(nivel);
    const ligados = new Set<string>();
    for (const s of lista(bruto.salas, LIMITES.salas)) {
      const i = id(s.id), x = num(s.x), z = num(s.z), larg = num(s.larg), prof = num(s.prof);
      if (!i || x == null || z == null || larg == null || prof == null || larg < LADO_SALA_MIN || prof < LADO_SALA_MIN) continue;
      const ativo = texto(s.ativoId, 40);
      const ativoId = ativo && !ligados.has(ativo) ? ativo : null;
      if (ativoId) ligados.add(ativoId);
      piso.salas.push({
        id: i, nome: (texto(s.nome, 200) ?? "Sala").slice(0, 60), x, z, larg: Math.min(larg, LADO_SALA_MAX), prof: Math.min(prof, LADO_SALA_MAX),
        chao: CHAOS.some((c) => c.id === s.chao) ? (s.chao as IdChao) : CHAO_POR_OMISSAO, ativoId,
      });
    }
    for (const w of lista(bruto.paredes, LIMITES.paredes)) {
      const i = id(w.id), x1 = num(w.x1), z1 = num(w.z1), x2 = num(w.x2), z2 = num(w.z2);
      if (!i || x1 == null || z1 == null || x2 == null || z2 == null || Math.hypot(x2 - x1, z2 - z1) < GRELHA) continue;
      piso.paredes.push({ id: i, x1, z1, x2, z2 });
    }
    for (const a of lista(bruto.aberturas, LIMITES.aberturas)) {
      const i = id(a.id), x = num(a.x), z = num(a.z);
      if (!i || x == null || z == null || (a.tipo !== "porta" && a.tipo !== "janela")) continue;
      piso.aberturas.push({ id: i, tipo: a.tipo, x, z });
    }
    for (const o of lista(bruto.objetos, LIMITES.objetos)) {
      const i = id(o.id), x = num(o.x), z = num(o.z), modelo = texto(o.modelo, 40);
      if (!i || x == null || z == null || !modelo || !modeloPorId(modelo)) continue;
      piso.objetos.push({ id: i, modelo, x, z, rot: o.rot === 90 || o.rot === 180 || o.rot === 270 ? o.rot : 0 });
    }
    pisos.push(limparAberturas(piso));
  }
  return pisos.length ? { v: VERSAO_CONSTRUCAO, pisos: ordenar(pisos) } : null;
}

/**
 * O ponto de partida de quem constrói pela primeira vez: a planta automática que o 3D já mostrava (um piso por nível, uma sala por
 * cada ativo «espaço», já ligada a ele). Sem ativos, um rés-do-chão vazio.
 */
export function construcaoDaPlanta(planta: Planta, ativos: readonly Pick<AtivoPlanta, "id" | "nome">[]): Construcao {
  const nome = new Map(ativos.map((a) => [a.id, a.nome]));
  const pisos: PisoC[] = [];
  for (const p of planta.pisos) {
    if (!nivelValido(p.nivel) || pisos.length >= LIMITES.pisos) continue;
    const piso = pisoVazio(p.nivel);
    for (const id of p.ids) {
      const c = planta.porAtivo[id];
      if (!c || c.tipo !== "espaco" || piso.salas.length >= LIMITES.salas) continue;
      const larg = Math.max(LADO_SALA_MIN, encaixar(c.larg)), prof = Math.max(LADO_SALA_MIN, encaixar(c.prof));
      piso.salas.push({
        id: novoId("s"), nome: (nome.get(id) ?? "Sala").slice(0, 60), x: encaixar(c.x - c.larg / 2 + planta.origemX), z: encaixar(c.z - c.prof / 2 + planta.origemZ),
        larg, prof, chao: CHAO_POR_OMISSAO, ativoId: id,
      });
    }
    // a porta que a planta automática já desenhava: a meio da parede da frente de cada sala
    for (const s of piso.salas) {
      const onde = encaixarAbertura({ ...piso, salas: [s] }, "porta", s.x + s.larg / 2, s.z + s.prof);
      if (onde && !piso.aberturas.some((a) => Math.hypot(a.x - onde.x, a.z - onde.z) < 1)) piso.aberturas.push({ id: novoId("a"), tipo: "porta", ...onde });
    }
    pisos.push(piso);
  }
  return pisos.length ? { v: VERSAO_CONSTRUCAO, pisos: ordenar(pisos) } : construcaoVazia();
}
