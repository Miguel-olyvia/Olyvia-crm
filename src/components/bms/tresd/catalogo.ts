// BMLar Beta: o catálogo de modelos genéricos do modo «Construir» (mobília, equipamento técnico, exterior). Puro: não importa three.
// Cada modelo é um conjunto de peças simples com cor; quem desenha é pecas3d.tsx. Os ids dos modelos ficam gravados nas plantas
// (bmg_beta_plantas.dados): NUNCA se muda nem se apaga um id que já exista; acrescenta-se.
// Estilo: formas redondas, cores alegres e pormenores que se reconhecem de cima e a 3/4 (puxadores, almofadas, ecrãs acesos).
// Regra de ouro: todas as peças cabem na pegada larg × prof (centrada em 0,0) e na altura alt. O teste confirma.

import { juntarModelosGlb } from "./catalogoGlb";

/** A forma de uma peça: caixa, cilindro, esfera (elipsoide), cone e caixa de cantos redondos. */
export type FormaPeca = "caixa" | "cil" | "esf" | "cone" | "arr";
/** O acabamento: mate (por omissão), metal, vidro (translúcido) e luz (brilha: ecrãs, candeeiros, leds). */
export type MatPeca = "mate" | "metal" | "vidro" | "luz";
/**
 * Uma peça de um modelo, com o centro em (x, z) a contar do centro do modelo e a BASE à altura y. Mede l (em x) por a (altura) por
 * p (em z), em metros. `ry` roda a peça à volta do eixo vertical, em graus.
 */
export interface PecaModelo { f: FormaPeca; x: number; z: number; y: number; l: number; a: number; p: number; cor: string; ry?: number; /** A inclinação, em graus (o centro da peça não sai do sítio): deitada, encostada para trás. */ rx?: number; rz?: number; mat?: MatPeca }
export type IdCategoria = "escritorio" | "convivio" | "wc" | "quarto" | "restauracao" | "comercio" | "saude" | "desporto" | "servico" | "tecnico" | "decoracao" | "exterior";
export const CATEGORIAS: readonly { id: IdCategoria; nome: string }[] = [
  { id: "escritorio", nome: "Escritório" },
  { id: "convivio", nome: "Copa e estar" },
  { id: "wc", nome: "Casa de banho" },
  { id: "quarto", nome: "Quarto" },
  { id: "restauracao", nome: "Restauração" },
  { id: "comercio", nome: "Loja e montra" },
  { id: "saude", nome: "Saúde" },
  { id: "desporto", nome: "Ginásio" },
  { id: "servico", nome: "Serviço" },
  { id: "tecnico", nome: "Equipamento técnico" },
  { id: "decoracao", nome: "Decoração" },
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
  /** Encosta-se sozinho à parede mais próxima, de costas para ela (quadros, armários, sanitas, quadros elétricos). */
  encosto?: "parede";
  /** Fica no chão por baixo dos outros (tapetes, marcações): não ocupa lugar nem choca com nada. */
  tapete?: boolean;
  /** Palavras para a pesquisa, em minúsculas e sem acentos. */
  tags?: readonly string[];
  /** A forma de ativo (regrasPlanta.Forma) que este modelo desenha: «avac», «elevador», «quadro», «extintor», «ups», «balcao», «caixa». */
  forma?: string;
  /** O modelo em ficheiro (id em modelosGlb.MODELOS_GLB) que o desenha; as `pecas` ficam como reserva enquanto carrega ou se falhar. */
  glb?: string;
  /** Não aparece no catálogo (procurarModelos), mas continua a desenhar-se nas plantas que o têm (modeloPorId). */
  oculto?: boolean;
  /** Numa peça à medida que nasceu de um modelo do catálogo, qual (regrasAMedida). */
  base?: string;
  /** A altura da base acima do chão, em metros, nos que se penduram (só nos de ficheiro); `alt` conta do chão ao topo. */
  elev?: number;
  /** Multiplica o modelo em ficheiro, quando ele foi encolhido para caber na pegada antiga deste id (1 se não vier). */
  escalaGlb?: number;
  /** Nas peças à medida: quanto estica em x, y e z, e a cor da parte principal. */
  esticaGlb?: readonly [number, number, number];
  corGlb?: string;
}

// ---------------------------------------------------------------------------------------------------------------- paleta e ajudantes

/** A paleta do jogo: tons quentes e alegres, com o azul da BMG como cor de destaque. */
const C = {
  madeira: "#C9A97A", madeiraClara: "#E2C79F", madeiraEscura: "#8A5F3C", tronco: "#6B4A2B",
  escuro: "#3A3F4A", grafite: "#2A2D33", borracha: "#1F2125", branco: "#FFFFFF", claro: "#E3DED3", creme: "#F4EBDD", pedra: "#BDB7AB",
  metal: "#9EA4AD", aco: "#C3C8CF", painel: "#D7DCE2", frio: "#D8DCE0", tecido: "#7C8AA5", tecidoClaro: "#9AA7C2",
  azul: "#4462FF", azulCeu: "#8FC4F0", marinho: "#23306B", ecra: "#7FD4FF", vidro: "#BFE3F2", agua: "#CFE4E8",
  verde: "#5E9C5A", folha: "#6FBF5E", folhaEscura: "#3F8A47", menta: "#9ED9C3", relva: "#7DBE5A", turquesa: "#3FA7A0",
  barro: "#C47A4E", cartao: "#C9A56B", loica: "#F7F7F5",
  amarelo: "#F2C230", laranja: "#F28C38", vermelho: "#C8102E", vermelhoEscuro: "#A50D26", coral: "#F2766B", rosa: "#F4A7B9",
  rosaClaro: "#F7C3D0", rosaForte: "#E98AA5", lilas: "#B39DDB", luz: "#FFE9A8", alcatrao: "#B4B4AE", asfalto: "#6B6F75",
};

const pc = (f: FormaPeca, x: number, z: number, y: number, l: number, a: number, p: number, cor: string, mat?: MatPeca): PecaModelo => {
  const r: PecaModelo = { f, x, z, y, l, a, p, cor };
  if (mat) r.mat = mat;
  return r;
};
/** Caixa de arestas vivas. */
const cx = (x: number, z: number, y: number, l: number, a: number, p: number, cor: string, mat?: MatPeca) => pc("caixa", x, z, y, l, a, p, cor, mat);
/** Cilindro de pé, com diâmetro d. */
const ci = (x: number, z: number, y: number, d: number, a: number, cor: string, mat?: MatPeca) => pc("cil", x, z, y, d, a, d, cor, mat);
/** Caixa de cantos redondos (o «redondinho» do jogo). */
const ar = (x: number, z: number, y: number, l: number, a: number, p: number, cor: string, mat?: MatPeca) => pc("arr", x, z, y, l, a, p, cor, mat);
/** Elipsoide inscrito na caixa l × a × p (folhas, almofadas, rodas de lado, leds redondos). */
const es = (x: number, z: number, y: number, l: number, a: number, p: number, cor: string, mat?: MatPeca) => pc("esf", x, z, y, l, a, p, cor, mat);
/** Cone de pé com base de diâmetro d e altura a. */
const co = (x: number, z: number, y: number, d: number, a: number, cor: string, mat?: MatPeca) => pc("cone", x, z, y, d, a, d, cor, mat);
/** A mesma peça rodada à volta do eixo vertical (graus). */
const rod = (p: PecaModelo, ry: number): PecaModelo => ({ ...p, ry });

type Extra = Partial<Pick<ModeloC, "encosto" | "tapete" | "forma">>;
/** Um modelo: as tags vão numa só linha, separadas por vírgulas. */
const M = (id: string, nome: string, categoria: IdCategoria, larg: number, prof: number, alt: number, tags: string, pecas: PecaModelo[], extra: Extra = {}): ModeloC => ({
  id, nome, categoria, larg, prof, alt, pecas, tags: tags.split(",").map((t) => t.trim()).filter(Boolean), ...extra,
});
const PAREDE: Extra = { encosto: "parede" };
const TAPETE: Extra = { tapete: true };

/** Um carro de passageiros (1,8 × 4,2 m) da cor pedida. */
function carroDe(cor: string): PecaModelo[] {
  return [
    ar(0, 0, 0.22, 1.8, 0.55, 4.2, cor), ar(0, -0.25, 0.77, 1.6, 0.6, 2.2, cor),
    cx(0, 0.86, 0.82, 1.4, 0.45, 0.02, C.vidro, "vidro"), cx(0, -1.36, 0.82, 1.4, 0.42, 0.02, C.vidro, "vidro"),
    cx(-0.805, -0.25, 0.82, 0.01, 0.42, 1.9, C.vidro, "vidro"), cx(0.805, -0.25, 0.82, 0.01, 0.42, 1.9, C.vidro, "vidro"),
    ar(-0.82, 1.35, 0, 0.16, 0.5, 0.6, C.borracha), ar(0.82, 1.35, 0, 0.16, 0.5, 0.6, C.borracha),
    ar(-0.82, -1.35, 0, 0.16, 0.5, 0.6, C.borracha), ar(0.82, -1.35, 0, 0.16, 0.5, 0.6, C.borracha),
    es(-0.6, 2.08, 0.5, 0.3, 0.12, 0.04, C.luz, "luz"), es(0.6, 2.08, 0.5, 0.3, 0.12, 0.04, C.luz, "luz"),
    es(-0.65, -2.08, 0.55, 0.25, 0.1, 0.04, C.vermelho, "luz"), es(0.65, -2.08, 0.55, 0.25, 0.1, 0.04, C.vermelho, "luz"),
    cx(0, 2.07, 0.22, 1.7, 0.15, 0.06, C.grafite), cx(0, -2.07, 0.22, 1.7, 0.15, 0.06, C.grafite),
  ];
}

/** Uma cama com a cabeceira atrás (z negativo): largura l, comprimento prof, cabeceira com altura alt e 1 a 3 almofadas. */
function camaDe(l: number, prof: number, alt: number, edredao: string, manta: string, almofadas: 1 | 2 | 3): PecaModelo[] {
  const meio = prof / 2;
  const xs = almofadas === 1 ? [0] : almofadas === 2 ? [-l / 4 + 0.02, l / 4 - 0.02] : [-l / 3, 0, l / 3];
  const la = almofadas === 3 ? Math.min(0.6, l / 3 - 0.04) : Math.min(0.6, l / almofadas - 0.1);
  return [
    ar(0, 0.025, 0.08, l, 0.25, prof - 0.05, C.madeira),
    ci(-l / 2 + 0.06, meio - 0.06, 0, 0.06, 0.08, C.madeiraEscura), ci(l / 2 - 0.06, meio - 0.06, 0, 0.06, 0.08, C.madeiraEscura),
    ar(0, 0.045, 0.33, l - 0.06, 0.2, prof - 0.11, C.branco),
    ar(0, -meio + 0.035, 0, l, alt, 0.07, C.madeiraEscura),
    ar(0, -meio + 0.085, 0.5, l - 0.2, alt - 0.6, 0.03, C.tecido),
    ...xs.map((x) => ar(x, -meio + 0.33, 0.53, la, 0.14, 0.36, C.creme)),
    ar(0, 0.4, 0.53, l - 0.02, 0.05, prof * 0.58, edredao),
    ar(0, 0.4 - prof * 0.29 - 0.07, 0.53, l - 0.02, 0.07, 0.15, C.branco),
    ar(0, meio - 0.2, 0.58, l - 0.02, 0.02, 0.35, manta),
    es(0, -meio + 0.45, 0.6, 0.3, 0.22, 0.1, C.coral),
  ];
}

// ---------------------------------------------------------------------------------------------------------------- modelos

const MODELOS_PECAS: readonly ModeloC[] = [
  // ============================================================ escritório (e receção)
  M("secretaria", "Secretária", "escritorio", 1.4, 0.7, 1.1, "mesa, secretaria, escritorio, posto de trabalho, computador, monitor", [
    ar(0, 0, 0.7, 1.4, 0.05, 0.7, C.madeiraClara),
    cx(-0.67, 0, 0, 0.04, 0.7, 0.62, C.escuro),
    ar(0.45, 0.05, 0.05, 0.4, 0.6, 0.55, C.branco), cx(0.45, 0.335, 0.45, 0.16, 0.02, 0.02, C.metal, "metal"), cx(0.45, 0.335, 0.2, 0.16, 0.02, 0.02, C.metal, "metal"),
    cx(0, -0.2, 0.75, 0.2, 0.02, 0.14, C.grafite), ci(0, -0.22, 0.77, 0.04, 0.08, C.grafite),
    ar(0, -0.22, 0.82, 0.6, 0.28, 0.04, C.grafite), cx(0, -0.195, 0.84, 0.54, 0.24, 0.01, C.ecra, "luz"),
    ar(0, 0.1, 0.75, 0.42, 0.02, 0.14, C.branco), es(0.3, 0.12, 0.75, 0.06, 0.03, 0.09, C.branco),
    ci(-0.45, 0.05, 0.75, 0.08, 0.1, C.coral),
    ci(-0.55, -0.2, 0.75, 0.1, 0.1, C.barro), es(-0.55, -0.2, 0.83, 0.18, 0.18, 0.18, C.folha),
  ]),
  M("cadeira", "Cadeira", "escritorio", 0.5, 0.5, 0.9, "cadeira, escritorio, giratoria, assento", [
    cx(0, 0, 0.04, 0.46, 0.04, 0.06, C.grafite), cx(0, 0, 0.04, 0.06, 0.04, 0.46, C.grafite),
    es(-0.21, 0, 0, 0.06, 0.06, 0.06, C.borracha), es(0.21, 0, 0, 0.06, 0.06, 0.06, C.borracha),
    es(0, -0.21, 0, 0.06, 0.06, 0.06, C.borracha), es(0, 0.21, 0, 0.06, 0.06, 0.06, C.borracha),
    ci(0, 0, 0.08, 0.06, 0.32, C.metal, "metal"),
    ar(0, 0.03, 0.4, 0.48, 0.09, 0.44, C.azul), ar(0, -0.2, 0.5, 0.44, 0.4, 0.07, C.azul),
    cx(-0.22, 0.02, 0.49, 0.04, 0.11, 0.04, C.grafite), cx(0.22, 0.02, 0.49, 0.04, 0.11, 0.04, C.grafite),
    ar(-0.22, 0.04, 0.6, 0.05, 0.03, 0.24, C.grafite), ar(0.22, 0.04, 0.6, 0.05, 0.03, 0.24, C.grafite),
  ]),
  M("mesa_reuniao", "Mesa de reuniões", "escritorio", 2.4, 1.1, 0.75, "mesa, reuniao, sala de reunioes, conferencia", [
    ar(0, 0, 0.69, 2.4, 0.05, 1.1, C.madeira),
    cx(-0.8, 0, 0, 0.3, 0.03, 0.8, C.grafite), cx(0.8, 0, 0, 0.3, 0.03, 0.8, C.grafite),
    ar(-0.8, 0, 0.03, 0.12, 0.66, 0.6, C.grafite), ar(0.8, 0, 0.03, 0.12, 0.66, 0.6, C.grafite),
    cx(0, 0, 0.74, 0.4, 0.01, 0.12, C.grafite),
    cx(-0.6, 0.25, 0.74, 0.3, 0.01, 0.22, C.grafite), cx(0.6, -0.25, 0.74, 0.3, 0.01, 0.22, C.grafite),
    cx(0.2, 0.3, 0.74, 0.2, 0.01, 0.28, C.amarelo),
  ]),
  M("armario", "Armário", "escritorio", 1.0, 0.45, 1.9, "armario, arrumacao, portas, escritorio", [
    cx(0, 0, 0, 0.96, 0.05, 0.4, C.grafite),
    ar(0, -0.01, 0.05, 1.0, 1.83, 0.43, C.creme),
    cx(0, 0, 1.88, 1.0, 0.02, 0.45, C.madeira),
    cx(-0.245, 0.21, 0.1, 0.48, 1.74, 0.01, C.branco), cx(0.245, 0.21, 0.1, 0.48, 1.74, 0.01, C.branco),
    cx(-0.03, 0.219, 0.85, 0.02, 0.3, 0.012, C.metal, "metal"), cx(0.03, 0.219, 0.85, 0.02, 0.3, 0.012, C.metal, "metal"),
    cx(0, 0.219, 1.2, 0.04, 0.04, 0.012, C.amarelo, "metal"),
  ], PAREDE),
  M("estante", "Estante", "escritorio", 1.0, 0.35, 1.8, "estante, livros, prateleiras, biblioteca", [
    ar(-0.48, 0, 0, 0.04, 1.8, 0.35, C.madeira), ar(0.48, 0, 0, 0.04, 1.8, 0.35, C.madeira),
    cx(0, -0.16, 0, 0.92, 1.78, 0.02, C.creme),
    cx(0, 0, 0.05, 0.92, 0.04, 0.33, C.madeira), cx(0, 0, 0.6, 0.92, 0.04, 0.33, C.madeira), cx(0, 0, 1.15, 0.92, 0.04, 0.33, C.madeira), cx(0, 0, 1.74, 0.92, 0.04, 0.33, C.madeira),
    cx(-0.34, 0, 0.09, 0.06, 0.3, 0.24, C.azul), cx(-0.27, 0, 0.09, 0.06, 0.27, 0.24, C.amarelo), cx(-0.2, 0, 0.09, 0.06, 0.32, 0.24, C.coral),
    ar(0.22, 0, 0.09, 0.36, 0.24, 0.26, C.cartao),
    cx(-0.3, 0, 0.64, 0.05, 0.3, 0.22, C.menta), cx(-0.24, 0, 0.64, 0.05, 0.26, 0.22, C.lilas),
    ci(0.25, 0, 0.64, 0.14, 0.14, C.branco), es(0.25, 0, 0.74, 0.26, 0.24, 0.24, C.folha),
    es(-0.25, 0, 1.19, 0.2, 0.2, 0.2, C.azulCeu), cx(0.22, 0, 1.19, 0.3, 0.26, 0.22, C.vermelho),
  ], PAREDE),
  M("impressora", "Impressora", "escritorio", 0.6, 0.6, 1.0, "impressora, fotocopiadora, multifuncoes, papel, scanner", [
    ar(0, 0, 0, 0.56, 0.6, 0.56, C.claro),
    cx(0, 0.285, 0.15, 0.5, 0.01, 0.01, C.grafite), cx(0, 0.285, 0.4, 0.5, 0.01, 0.01, C.grafite),
    ar(0, 0, 0.6, 0.6, 0.3, 0.6, C.branco),
    ar(0, -0.03, 0.9, 0.56, 0.06, 0.5, C.grafite),
    cx(0.18, 0.24, 0.9, 0.16, 0.04, 0.1, C.ecra, "luz"),
    cx(0, 0.25, 0.72, 0.4, 0.02, 0.08, C.claro), cx(0, 0.22, 0.74, 0.32, 0.02, 0.12, C.branco),
    es(-0.2, 0.29, 0.8, 0.03, 0.03, 0.02, C.folha, "luz"),
  ]),
  M("quadro_branco", "Quadro branco", "escritorio", 1.8, 0.2, 1.9, "quadro, branco, reuniao, apresentacao, marcadores", [
    cx(-0.8, 0, 0, 0.06, 0.04, 0.2, C.grafite), cx(0.8, 0, 0, 0.06, 0.04, 0.2, C.grafite),
    cx(-0.8, 0, 0.04, 0.05, 0.86, 0.05, C.metal, "metal"), cx(0.8, 0, 0.04, 0.05, 0.86, 0.05, C.metal, "metal"),
    ar(0, 0, 0.9, 1.8, 1.0, 0.05, C.branco),
    cx(0, 0.04, 0.9, 1.6, 0.03, 0.06, C.aco, "metal"),
    cx(-0.3, 0.05, 0.93, 0.12, 0.02, 0.02, C.azul), cx(-0.1, 0.05, 0.93, 0.12, 0.02, 0.02, C.vermelho),
    cx(-0.4, 0.03, 1.5, 0.5, 0.03, 0.005, C.azul), cx(-0.45, 0.03, 1.4, 0.4, 0.03, 0.005, C.azul),
    cx(0.2, 0.03, 1.2, 0.12, 0.25, 0.005, C.amarelo), cx(0.36, 0.03, 1.2, 0.12, 0.4, 0.005, C.coral), cx(0.52, 0.03, 1.2, 0.12, 0.55, 0.005, C.folha),
  ]),
  M("balcao_rececao", "Balcão de receção", "escritorio", 2.0, 0.7, 1.1, "balcao, rececao, entrada, front desk, atendimento", [
    ar(0, 0.12, 0, 2.0, 1.02, 0.42, C.branco),
    ar(0, 0.12, 1.02, 2.0, 0.06, 0.46, C.madeira),
    cx(0, 0.335, 0.35, 1.9, 0.12, 0.01, C.azul),
    es(0, 0.335, 0.55, 0.25, 0.25, 0.01, C.amarelo),
    cx(0, -0.22, 0.72, 1.9, 0.04, 0.26, C.madeiraClara),
    ar(-0.4, -0.2, 0.76, 0.5, 0.3, 0.03, C.grafite), cx(-0.4, -0.22, 0.78, 0.45, 0.25, 0.01, C.ecra, "luz"),
    cx(0.4, -0.22, 0.76, 0.18, 0.06, 0.14, C.grafite),
    es(0.6, 0.2, 1.08, 0.08, 0.02, 0.08, C.aco, "metal"),
    cx(-0.75, 0.15, 1.08, 0.2, 0.02, 0.14, C.coral),
  ]),
  M("secretaria_l", "Secretária em L", "escritorio", 1.6, 1.4, 1.1, "mesa, secretaria, canto, l, escritorio, direcao", [
    ar(0, -0.35, 0.7, 1.6, 0.05, 0.7, C.branco), ar(0.45, 0.35, 0.7, 0.7, 0.05, 0.7, C.branco),
    cx(-0.78, -0.35, 0, 0.04, 0.7, 0.66, C.grafite), cx(0.45, 0.68, 0, 0.66, 0.7, 0.04, C.grafite),
    ar(0.55, -0.3, 0.05, 0.4, 0.6, 0.5, C.menta), cx(0.55, -0.04, 0.45, 0.16, 0.02, 0.02, C.metal, "metal"), cx(0.55, -0.04, 0.25, 0.16, 0.02, 0.02, C.metal, "metal"),
    ci(-0.2, -0.6, 0.75, 0.05, 0.08, C.grafite), ar(-0.2, -0.6, 0.82, 0.6, 0.28, 0.04, C.grafite), cx(-0.2, -0.578, 0.84, 0.54, 0.24, 0.01, C.ecra, "luz"),
    cx(0.45, 0.35, 0.75, 0.34, 0.02, 0.24, C.aco, "metal"), cx(0.45, 0.24, 0.77, 0.34, 0.22, 0.015, C.grafite),
    ar(-0.2, -0.2, 0.75, 0.42, 0.02, 0.14, C.branco), ci(-0.65, -0.2, 0.75, 0.08, 0.1, C.amarelo),
  ]),
  M("secretaria_pe", "Secretária de pé", "escritorio", 1.4, 0.7, 1.5, "mesa, secretaria, de pe, elevatoria, regulavel, ergonomica", [
    cx(-0.55, 0, 0, 0.08, 0.05, 0.66, C.grafite), cx(0.55, 0, 0, 0.08, 0.05, 0.66, C.grafite),
    cx(-0.55, 0, 0.05, 0.08, 0.95, 0.08, C.grafite, "metal"), cx(0.55, 0, 0.05, 0.08, 0.95, 0.08, C.grafite, "metal"),
    ar(0, 0, 1.0, 1.4, 0.05, 0.7, C.madeiraClara),
    ci(0, -0.22, 1.05, 0.05, 0.07, C.grafite), ar(0, -0.22, 1.12, 0.6, 0.34, 0.04, C.grafite), cx(0, -0.198, 1.14, 0.54, 0.3, 0.01, C.ecra, "luz"),
    ar(0, 0.1, 1.05, 0.42, 0.02, 0.14, C.branco),
    cx(0.6, 0.33, 0.95, 0.1, 0.04, 0.03, C.ecra, "luz"),
    ar(0, 0.2, 0, 0.8, 0.02, 0.3, C.grafite),
  ]),
  M("mesa_partilhada", "Mesa partilhada (4 lugares)", "escritorio", 2.8, 1.4, 1.2, "mesa, bench, partilhada, open space, coworking, quatro lugares", [
    ar(0, 0, 0.7, 2.8, 0.05, 1.4, C.branco),
    ar(0, 0, 0.75, 2.6, 0.4, 0.04, C.menta),
    cx(-1.36, 0, 0, 0.06, 0.7, 1.3, C.grafite), cx(1.36, 0, 0, 0.06, 0.7, 1.3, C.grafite), cx(0, 0, 0, 0.06, 0.7, 1.3, C.grafite),
    ar(-0.65, 0.22, 0.8, 0.55, 0.3, 0.04, C.grafite), cx(-0.65, 0.243, 0.82, 0.5, 0.26, 0.01, C.ecra, "luz"),
    ar(0.65, 0.22, 0.8, 0.55, 0.3, 0.04, C.grafite), cx(0.65, 0.243, 0.82, 0.5, 0.26, 0.01, C.ecra, "luz"),
    ar(-0.65, -0.22, 0.8, 0.55, 0.3, 0.04, C.grafite), cx(-0.65, -0.243, 0.82, 0.5, 0.26, 0.01, C.ecra, "luz"),
    ar(0.65, -0.22, 0.8, 0.55, 0.3, 0.04, C.grafite), cx(0.65, -0.243, 0.82, 0.5, 0.26, 0.01, C.ecra, "luz"),
  ]),
  M("cadeira_visita", "Cadeira de visitas", "escritorio", 0.5, 0.52, 0.85, "cadeira, visitas, espera, assento", [
    ci(-0.2, -0.2, 0, 0.035, 0.43, C.madeiraEscura), ci(0.2, -0.2, 0, 0.035, 0.43, C.madeiraEscura),
    ci(-0.2, 0.2, 0, 0.035, 0.43, C.madeiraEscura), ci(0.2, 0.2, 0, 0.035, 0.43, C.madeiraEscura),
    ar(0, 0.02, 0.43, 0.48, 0.07, 0.46, C.coral),
    cx(-0.2, -0.22, 0.43, 0.03, 0.12, 0.03, C.madeiraEscura), cx(0.2, -0.22, 0.43, 0.03, 0.12, 0.03, C.madeiraEscura),
    ar(0, -0.22, 0.5, 0.46, 0.35, 0.06, C.coral),
  ]),
  M("cacifos", "Cacifos", "escritorio", 0.9, 0.5, 1.8, "cacifos, locker, balneario, vestiario, arrumacao", [
    ar(0, -0.01, 0, 0.9, 1.8, 0.46, C.claro),
    cx(-0.3, 0.226, 0.05, 0.28, 0.85, 0.008, C.azul), cx(0, 0.226, 0.05, 0.28, 0.85, 0.008, C.menta), cx(0.3, 0.226, 0.05, 0.28, 0.85, 0.008, C.amarelo),
    cx(-0.3, 0.226, 0.92, 0.28, 0.83, 0.008, C.coral), cx(0, 0.226, 0.92, 0.28, 0.83, 0.008, C.lilas), cx(0.3, 0.226, 0.92, 0.28, 0.83, 0.008, C.azulCeu),
    cx(-0.21, 0.235, 0.45, 0.03, 0.05, 0.01, C.metal, "metal"), cx(0.09, 0.235, 0.45, 0.03, 0.05, 0.01, C.metal, "metal"), cx(0.39, 0.235, 0.45, 0.03, 0.05, 0.01, C.metal, "metal"),
    cx(-0.21, 0.235, 1.3, 0.03, 0.05, 0.01, C.metal, "metal"), cx(0.09, 0.235, 1.3, 0.03, 0.05, 0.01, C.metal, "metal"), cx(0.39, 0.235, 1.3, 0.03, 0.05, 0.01, C.metal, "metal"),
  ], PAREDE),
  M("bengaleiro", "Bengaleiro", "escritorio", 0.5, 0.5, 1.8, "bengaleiro, cabide, casacos, chapeus, entrada", [
    ci(0, 0, 0, 0.42, 0.04, C.grafite),
    ci(0, 0, 0.04, 0.05, 1.66, C.madeiraEscura), es(0, 0, 1.68, 0.09, 0.09, 0.09, C.madeiraEscura),
    cx(0, 0, 1.55, 0.34, 0.03, 0.03, C.madeiraEscura), cx(0, 0, 1.5, 0.03, 0.03, 0.34, C.madeiraEscura),
    es(0.13, 0.06, 1.0, 0.2, 0.56, 0.16, C.coral), es(-0.12, -0.05, 1.15, 0.14, 0.4, 0.12, C.azul),
    ci(-0.15, 0.12, 0.04, 0.03, 0.6, C.marinho), es(-0.15, 0.12, 0.5, 0.1, 0.18, 0.1, C.marinho),
  ]),
  M("arquivo", "Arquivo de gavetas", "escritorio", 0.5, 0.6, 1.3, "arquivo, gavetas, pastas, documentos, ficheiro", [
    ar(0, 0, 0, 0.5, 1.3, 0.58, C.aco),
    cx(0, 0.292, 0.05, 0.44, 0.28, 0.008, C.claro), cx(0, 0.292, 0.37, 0.44, 0.28, 0.008, C.claro),
    cx(0, 0.292, 0.69, 0.44, 0.28, 0.008, C.claro), cx(0, 0.292, 1.01, 0.44, 0.28, 0.008, C.claro),
    cx(0, 0.297, 0.25, 0.16, 0.025, 0.006, C.grafite, "metal"), cx(0, 0.297, 0.57, 0.16, 0.025, 0.006, C.grafite, "metal"),
    cx(0, 0.297, 0.89, 0.16, 0.025, 0.006, C.grafite, "metal"), cx(0, 0.297, 1.21, 0.16, 0.025, 0.006, C.grafite, "metal"),
  ], PAREDE),
  M("cabine_acustica", "Cabine acústica", "escritorio", 1.1, 1.1, 2.2, "cabine, telefonica, acustica, chamadas, foco, phone booth", [
    cx(0, 0, 0, 1.1, 0.08, 1.1, C.grafite),
    ar(0, -0.5, 0.08, 1.1, 2.02, 0.1, C.marinho),
    ar(-0.5, 0, 0.08, 0.1, 2.02, 1.1, C.marinho), ar(0.5, 0, 0.08, 0.1, 2.02, 1.1, C.marinho),
    cx(0, 0.53, 0.08, 0.9, 2.02, 0.04, C.vidro, "vidro"), cx(0.35, 0.54, 1.0, 0.03, 0.3, 0.02, C.aco, "metal"),
    cx(0, -0.44, 0.6, 0.8, 1.2, 0.02, C.lilas),
    ar(0, -0.3, 0.08, 0.7, 0.4, 0.3, C.coral), ar(0, -0.32, 0.95, 0.7, 0.04, 0.25, C.madeiraClara),
    ar(0, 0, 2.1, 1.1, 0.1, 1.1, C.marinho), cx(0, 0, 2.08, 0.5, 0.02, 0.5, C.luz, "luz"),
  ]),
  M("mesa_redonda", "Mesa redonda", "escritorio", 1.0, 1.0, 0.75, "mesa, redonda, reuniao pequena, cafe", [
    ci(0, 0, 0, 0.5, 0.04, C.grafite), ci(0, 0, 0.04, 0.1, 0.65, C.grafite, "metal"),
    ci(0, 0, 0.69, 1.0, 0.04, C.madeiraClara),
    cx(-0.2, 0.2, 0.73, 0.2, 0.01, 0.28, C.amarelo), cx(0.25, -0.1, 0.73, 0.3, 0.02, 0.22, C.aco, "metal"),
    ci(0, -0.25, 0.73, 0.06, 0.02, C.branco), ci(0.1, 0.25, 0.73, 0.08, 0.02, C.coral),
  ]),
  M("ecra_reunioes", "Ecrã de reuniões", "escritorio", 1.6, 0.6, 1.9, "ecra, televisao, tv, videoconferencia, apresentacao, monitor", [
    cx(0, 0, 0, 0.9, 0.05, 0.6, C.grafite),
    es(-0.4, -0.25, 0, 0.05, 0.05, 0.05, C.borracha), es(0.4, -0.25, 0, 0.05, 0.05, 0.05, C.borracha),
    es(-0.4, 0.25, 0, 0.05, 0.05, 0.05, C.borracha), es(0.4, 0.25, 0, 0.05, 0.05, 0.05, C.borracha),
    cx(0, -0.05, 0.05, 0.12, 1.0, 0.08, C.grafite, "metal"),
    cx(0, 0.05, 0.85, 0.9, 0.08, 0.08, C.grafite),
    ar(0, 0, 0.95, 1.6, 0.92, 0.06, C.grafite), cx(0, 0.031, 0.99, 1.52, 0.84, 0.01, C.ecra, "luz"),
    cx(0, 0, 1.87, 0.2, 0.03, 0.05, C.grafite),
  ]),
  M("triturador", "Destruidora de papel", "escritorio", 0.4, 0.3, 0.7, "destruidora, triturador, papel, confidencial", [
    ar(0, 0, 0, 0.4, 0.55, 0.3, C.grafite),
    cx(0, 0.145, 0.15, 0.3, 0.25, 0.01, C.vidro, "vidro"), es(0, 0.12, 0.15, 0.26, 0.15, 0.02, C.branco),
    ar(0, 0, 0.55, 0.4, 0.12, 0.3, C.claro),
    cx(0, 0, 0.67, 0.26, 0.01, 0.03, C.borracha), cx(0.14, 0.1, 0.67, 0.03, 0.01, 0.03, C.folha, "luz"),
  ]),
  M("biombo", "Divisória acústica", "escritorio", 1.6, 0.4, 1.5, "divisoria, biombo, painel, separador, acustica", [
    cx(-0.6, 0, 0, 0.06, 0.08, 0.4, C.grafite), cx(0.6, 0, 0, 0.06, 0.08, 0.4, C.grafite),
    ar(0, 0, 0.08, 1.6, 1.4, 0.06, C.menta), cx(0, 0, 1.48, 1.6, 0.02, 0.07, C.grafite),
    cx(-0.4, 0.032, 1.0, 0.2, 0.26, 0.004, C.amarelo), cx(-0.1, 0.032, 1.05, 0.2, 0.2, 0.004, C.coral), cx(0.3, 0.032, 0.9, 0.3, 0.22, 0.004, C.branco),
  ]),
  M("bloco_gavetas", "Bloco de gavetas", "escritorio", 0.4, 0.55, 0.62, "gavetas, bloco, gaveteiro, rodas", [
    es(-0.14, -0.2, 0, 0.04, 0.04, 0.04, C.borracha), es(0.14, -0.2, 0, 0.04, 0.04, 0.04, C.borracha),
    es(-0.14, 0.2, 0, 0.04, 0.04, 0.04, C.borracha), es(0.14, 0.2, 0, 0.04, 0.04, 0.04, C.borracha),
    ar(0, 0, 0.04, 0.4, 0.58, 0.54, C.branco),
    cx(0, 0.272, 0.08, 0.36, 0.16, 0.006, C.menta), cx(0, 0.272, 0.26, 0.36, 0.16, 0.006, C.menta), cx(0, 0.272, 0.44, 0.36, 0.16, 0.006, C.menta),
  ]),
  M("torniquete", "Torniquete", "escritorio", 0.9, 1.2, 1.05, "torniquete, controlo de acessos, entrada, seguranca, cancela, rececao", [
    ar(-0.3, 0, 0, 0.3, 1.0, 1.2, C.aco, "metal"),
    cx(-0.3, 0, 1.0, 0.3, 0.04, 1.2, C.grafite),
    cx(-0.3, 0.45, 1.04, 0.2, 0.01, 0.15, C.ecra, "luz"),
    cx(-0.3, 0.595, 0.8, 0.15, 0.08, 0.01, C.folha, "luz"),
    cx(-0.147, 0, 0.6, 0.006, 0.06, 1.1, C.azul),
    cx(0.05, 0, 0.4, 0.4, 0.6, 0.02, C.vidro, "vidro"),
  ]),
  M("portico", "Pórtico detetor de metais", "escritorio", 0.9, 0.6, 2.2, "detetor, metais, portico, seguranca, rececao, controlo", [
    cx(0, 0, 0, 0.7, 0.01, 0.5, C.grafite),
    ar(-0.4, 0, 0, 0.1, 2.1, 0.6, C.claro), ar(0.4, 0, 0, 0.1, 2.1, 0.6, C.claro),
    ar(0, 0, 2.05, 0.9, 0.15, 0.6, C.claro),
    cx(-0.347, 0, 0.3, 0.006, 1.6, 0.06, C.folha, "luz"), cx(0.347, 0, 0.3, 0.006, 1.6, 0.06, C.folha, "luz"),
    cx(0, 0.295, 2.08, 0.3, 0.08, 0.01, C.ecra, "luz"),
    cx(-0.4, 0.295, 1.7, 0.1, 0.15, 0.01, C.azul), cx(0.4, 0.295, 1.7, 0.1, 0.15, 0.01, C.azul),
  ]),

  // ============================================================ copa e estar
  M("sofa", "Sofá", "convivio", 1.8, 0.85, 0.8, "sofa, estar, lounge, espera, tres lugares", [
    ci(-0.8, -0.33, 0, 0.06, 0.08, C.madeiraEscura), ci(0.8, -0.33, 0, 0.06, 0.08, C.madeiraEscura),
    ci(-0.8, 0.33, 0, 0.06, 0.08, C.madeiraEscura), ci(0.8, 0.33, 0, 0.06, 0.08, C.madeiraEscura),
    ar(0, 0.05, 0.08, 1.8, 0.3, 0.75, C.tecido),
    ar(0, -0.32, 0.3, 1.8, 0.5, 0.2, C.tecido),
    ar(-0.81, 0.05, 0.3, 0.18, 0.3, 0.75, C.tecido), ar(0.81, 0.05, 0.3, 0.18, 0.3, 0.75, C.tecido),
    ar(-0.36, 0.1, 0.38, 0.72, 0.12, 0.6, C.tecidoClaro), ar(0.36, 0.1, 0.38, 0.72, 0.12, 0.6, C.tecidoClaro),
    ar(-0.36, -0.17, 0.48, 0.7, 0.3, 0.14, C.tecidoClaro), ar(0.36, -0.17, 0.48, 0.7, 0.3, 0.14, C.tecidoClaro),
    es(-0.55, -0.06, 0.5, 0.25, 0.25, 0.1, C.amarelo), es(0.55, -0.06, 0.5, 0.25, 0.25, 0.1, C.coral),
  ]),
  M("poltrona", "Poltrona", "convivio", 0.85, 0.85, 0.8, "poltrona, cadeirao, estar, lounge, leitura", [
    ci(-0.36, -0.33, 0, 0.06, 0.08, C.madeiraEscura), ci(0.36, -0.33, 0, 0.06, 0.08, C.madeiraEscura),
    ci(-0.36, 0.33, 0, 0.06, 0.08, C.madeiraEscura), ci(0.36, 0.33, 0, 0.06, 0.08, C.madeiraEscura),
    ar(0, 0.05, 0.08, 0.85, 0.3, 0.75, C.turquesa),
    ar(0, -0.32, 0.3, 0.85, 0.5, 0.2, C.turquesa),
    ar(-0.355, 0.05, 0.3, 0.14, 0.32, 0.75, C.turquesa), ar(0.355, 0.05, 0.3, 0.14, 0.32, 0.75, C.turquesa),
    ar(0, 0.1, 0.38, 0.56, 0.12, 0.6, C.menta), ar(0, -0.17, 0.48, 0.55, 0.3, 0.14, C.menta),
    es(0, -0.06, 0.52, 0.24, 0.24, 0.1, C.amarelo),
  ]),
  M("mesa_centro", "Mesa de centro", "convivio", 1.0, 0.6, 0.55, "mesa, centro, mesa baixa, estar, sala", [
    ci(-0.42, -0.22, 0, 0.05, 0.34, C.madeiraEscura), ci(0.42, -0.22, 0, 0.05, 0.34, C.madeiraEscura),
    ci(-0.42, 0.22, 0, 0.05, 0.34, C.madeiraEscura), ci(0.42, 0.22, 0, 0.05, 0.34, C.madeiraEscura),
    cx(0, 0, 0.1, 0.9, 0.03, 0.5, C.madeiraClara),
    cx(-0.2, 0.05, 0.13, 0.28, 0.05, 0.2, C.coral), cx(-0.2, 0.05, 0.18, 0.24, 0.04, 0.18, C.azul),
    ar(0, 0, 0.34, 1.0, 0.06, 0.6, C.madeiraClara),
    cx(-0.2, 0.05, 0.4, 0.3, 0.01, 0.22, C.amarelo),
    es(0.25, 0, 0.4, 0.22, 0.08, 0.22, C.branco),
    es(0.22, 0.02, 0.44, 0.08, 0.08, 0.08, C.laranja), es(0.29, -0.02, 0.44, 0.08, 0.08, 0.08, C.folha),
  ]),
  M("mesa_refeicao", "Mesa de refeições", "convivio", 1.2, 0.8, 0.75, "mesa, refeicoes, jantar, copa, cantina, almoco", [
    ci(0, 0, 0, 0.6, 0.03, C.grafite), ci(0, 0, 0.03, 0.12, 0.64, C.aco, "metal"),
    ar(0, 0, 0.67, 1.2, 0.04, 0.8, C.branco),
    cx(-0.3, 0.22, 0.71, 0.36, 0.005, 0.26, C.menta), cx(0.3, -0.22, 0.71, 0.36, 0.005, 0.26, C.coral),
    ci(-0.3, 0.22, 0.715, 0.22, 0.015, C.loica), ci(0.3, -0.22, 0.715, 0.22, 0.015, C.loica),
    es(0, 0, 0.71, 0.16, 0.04, 0.16, C.laranja),
  ]),
  M("bancada_copa", "Bancada de copa", "convivio", 1.8, 0.6, 1.1, "bancada, copa, cozinha, kitchenette, armarios", [
    cx(0, 0, 0, 1.76, 0.08, 0.5, C.grafite),
    ar(0, 0, 0.08, 1.8, 0.78, 0.56, C.branco),
    cx(-0.6, 0.285, 0.12, 0.56, 0.7, 0.01, C.menta), cx(0, 0.285, 0.12, 0.56, 0.7, 0.01, C.menta), cx(0.6, 0.285, 0.12, 0.56, 0.7, 0.01, C.menta),
    cx(-0.6, 0.293, 0.7, 0.14, 0.02, 0.014, C.metal, "metal"), cx(0, 0.293, 0.7, 0.14, 0.02, 0.014, C.metal, "metal"), cx(0.6, 0.293, 0.7, 0.14, 0.02, 0.014, C.metal, "metal"),
    cx(0, 0, 0.86, 1.8, 0.04, 0.6, C.madeira),
    cx(0.45, 0, 0.9, 0.5, 0.01, 0.38, C.aco, "metal"),
    ci(0.45, -0.22, 0.9, 0.04, 0.2, C.aco, "metal"), cx(0.45, -0.15, 1.06, 0.03, 0.03, 0.14, C.aco, "metal"),
    es(-0.5, -0.05, 0.9, 0.16, 0.18, 0.16, C.vermelho), cx(-0.1, 0.05, 0.9, 0.3, 0.02, 0.2, C.madeiraClara),
  ], PAREDE),
  M("frigorifico", "Frigorífico", "convivio", 0.6, 0.65, 1.8, "frigorifico, geladeira, copa, cozinha, frio", [
    ar(0, -0.01, 0, 0.6, 1.8, 0.62, C.frio),
    cx(0, 0.3, 0.05, 0.58, 1.02, 0.02, C.branco), cx(0, 0.3, 1.1, 0.58, 0.68, 0.02, C.branco),
    cx(0.24, 0.315, 0.65, 0.03, 0.4, 0.02, C.aco, "metal"), cx(0.24, 0.315, 1.15, 0.03, 0.3, 0.02, C.aco, "metal"),
    cx(-0.12, 0.312, 1.3, 0.14, 0.08, 0.005, C.ecra, "luz"),
    cx(-0.15, 0.312, 0.8, 0.12, 0.14, 0.004, C.amarelo),
    es(-0.15, 0.314, 0.6, 0.06, 0.06, 0.01, C.coral), es(-0.02, 0.314, 0.72, 0.06, 0.06, 0.01, C.azul),
  ], PAREDE),
  M("maquina_cafe", "Máquina de venda", "convivio", 0.8, 0.7, 1.8, "maquina de venda, vending, snacks, bebidas, copa", [
    ar(0, -0.02, 0, 0.8, 1.8, 0.66, C.vermelho),
    cx(-0.1, 0.3, 0.7, 0.48, 0.12, 0.02, C.amarelo), cx(-0.1, 0.3, 0.95, 0.48, 0.12, 0.02, C.azul),
    cx(-0.1, 0.3, 1.2, 0.48, 0.12, 0.02, C.folha), cx(-0.1, 0.3, 1.45, 0.48, 0.12, 0.02, C.laranja),
    cx(-0.1, 0.32, 0.6, 0.52, 1.0, 0.02, C.vidro, "vidro"),
    cx(0.28, 0.32, 1.0, 0.16, 0.45, 0.02, C.grafite), cx(0.28, 0.332, 1.15, 0.1, 0.15, 0.005, C.ecra, "luz"),
    cx(-0.1, 0.32, 0.15, 0.5, 0.25, 0.02, C.grafite),
    cx(0, 0.32, 1.68, 0.7, 0.1, 0.02, C.luz, "luz"),
  ], PAREDE),
  M("cafe_expresso", "Máquina de café", "convivio", 0.6, 0.5, 1.45, "cafe, maquina de cafe, expresso, copa, pausa", [
    ar(0, 0, 0, 0.6, 0.9, 0.5, C.madeira), cx(0, 0, 0.9, 0.6, 0.03, 0.5, C.grafite),
    ar(0, -0.03, 0.93, 0.36, 0.45, 0.36, C.grafite),
    cx(0, 0.1, 1.1, 0.1, 0.05, 0.1, C.aco, "metal"), ci(0, 0.12, 0.97, 0.07, 0.07, C.branco),
    cx(0, 0.152, 1.25, 0.16, 0.07, 0.005, C.ecra, "luz"),
    ci(0, -0.08, 1.38, 0.14, 0.06, C.vidro, "vidro"),
    ci(0.22, 0.1, 0.93, 0.07, 0.15, C.branco), es(-0.22, 0.1, 0.93, 0.08, 0.08, 0.08, C.amarelo),
  ], PAREDE),
  M("microondas", "Móvel com micro-ondas", "convivio", 0.6, 0.5, 1.3, "micro-ondas, microondas, aquecer, copa, cozinha", [
    ar(0, 0, 0, 0.6, 0.9, 0.48, C.branco), cx(0, 0.245, 0.06, 0.56, 0.8, 0.01, C.azulCeu),
    cx(0, 0, 0.9, 0.6, 0.03, 0.5, C.madeira),
    ar(0, -0.02, 0.93, 0.5, 0.3, 0.4, C.aco, "metal"),
    cx(-0.06, 0.185, 0.98, 0.3, 0.2, 0.01, C.grafite, "vidro"),
    cx(0.17, 0.185, 0.98, 0.1, 0.2, 0.01, C.grafite), cx(0.17, 0.192, 1.15, 0.06, 0.03, 0.004, C.ecra, "luz"),
    es(0, 0, 1.23, 0.2, 0.06, 0.14, C.coral),
  ], PAREDE),
  M("maquina_bebidas", "Máquina de bebidas", "convivio", 0.8, 0.7, 1.8, "maquina de bebidas, refrigerantes, vending, agua, copa", [
    ar(0, -0.02, 0, 0.8, 1.76, 0.66, C.azul), cx(0, -0.02, 1.76, 0.8, 0.04, 0.66, C.branco),
    cx(-0.1, 0.32, 0.5, 0.55, 1.15, 0.02, C.ecra, "luz"),
    cx(-0.25, 0.335, 0.7, 0.1, 0.5, 0.01, C.vermelho), cx(-0.1, 0.335, 0.75, 0.1, 0.45, 0.01, C.laranja), cx(0.05, 0.335, 0.7, 0.1, 0.5, 0.01, C.folha),
    cx(0.3, 0.32, 1.0, 0.12, 0.3, 0.02, C.grafite), es(0.3, 0.335, 0.85, 0.06, 0.06, 0.02, C.amarelo),
    cx(0, 0.32, 0.15, 0.5, 0.2, 0.02, C.grafite),
  ], PAREDE),
  M("bebedouro", "Bebedouro", "convivio", 0.35, 0.35, 1.3, "bebedouro, agua, garrafao, dispensador de agua", [
    ar(0, 0, 0, 0.32, 1.0, 0.32, C.branco), cx(0, 0.161, 0.3, 0.28, 0.04, 0.005, C.azul),
    cx(0, 0.12, 0.6, 0.22, 0.02, 0.1, C.grafite), ci(0, 0.11, 0.62, 0.06, 0.08, C.branco),
    cx(-0.06, 0.165, 0.75, 0.04, 0.06, 0.02, C.azul), cx(0.06, 0.165, 0.75, 0.04, 0.06, 0.02, C.vermelho),
    ci(0, 0, 1.0, 0.28, 0.26, C.agua, "vidro"), ci(0, 0, 1.26, 0.1, 0.04, C.azul),
  ]),
  M("lava_loica", "Lava-loiça", "convivio", 1.2, 0.6, 1.15, "lava-loica, lava loica, pia, lavar, copa, cozinha", [
    cx(0, 0, 0, 1.16, 0.08, 0.5, C.grafite), ar(0, 0, 0.08, 1.2, 0.78, 0.56, C.branco),
    cx(-0.29, 0.285, 0.12, 0.56, 0.7, 0.01, C.coral), cx(0.29, 0.285, 0.12, 0.56, 0.7, 0.01, C.coral),
    cx(-0.05, 0.293, 0.7, 0.02, 0.14, 0.014, C.metal, "metal"), cx(0.05, 0.293, 0.7, 0.02, 0.14, 0.014, C.metal, "metal"),
    cx(0, 0, 0.86, 1.2, 0.04, 0.6, C.aco, "metal"), cx(-0.2, 0.02, 0.9, 0.5, 0.01, 0.36, C.grafite, "metal"),
    ci(-0.2, -0.24, 0.9, 0.04, 0.24, C.aco, "metal"), cx(-0.2, -0.16, 1.1, 0.03, 0.03, 0.16, C.aco, "metal"),
    cx(0.25, 0.02, 0.91, 0.02, 0.18, 0.18, C.loica), cx(0.32, 0.02, 0.91, 0.02, 0.18, 0.18, C.loica),
    ci(0.45, -0.2, 0.9, 0.06, 0.16, C.folha), cx(0.35, -0.2, 0.9, 0.08, 0.03, 0.05, C.amarelo),
  ], PAREDE),
  M("mesa_alta", "Mesa alta", "convivio", 0.7, 0.7, 1.25, "mesa alta, bar, pe alto, copa, cafe", [
    ci(0, 0, 0, 0.5, 0.04, C.grafite), ci(0, 0, 0.04, 0.08, 1.02, C.grafite, "metal"),
    ci(0, 0, 0.3, 0.36, 0.02, C.aco, "metal"),
    ci(0, 0, 1.06, 0.7, 0.04, C.madeiraClara),
    ci(0, 0, 1.1, 0.08, 0.08, C.branco), es(0, 0, 1.15, 0.12, 0.1, 0.12, C.rosa),
    ci(0.18, 0.1, 1.1, 0.06, 0.1, C.laranja), ci(-0.15, -0.12, 1.1, 0.06, 0.1, C.vidro, "vidro"),
  ]),
  M("banco_alto", "Banco alto", "convivio", 0.42, 0.42, 0.78, "banco alto, banco, bar, mocho, copa", [
    cx(-0.14, -0.14, 0, 0.035, 0.7, 0.035, C.madeiraEscura), cx(0.14, -0.14, 0, 0.035, 0.7, 0.035, C.madeiraEscura),
    cx(-0.14, 0.14, 0, 0.035, 0.7, 0.035, C.madeiraEscura), cx(0.14, 0.14, 0, 0.035, 0.7, 0.035, C.madeiraEscura),
    cx(0, 0.14, 0.25, 0.3, 0.025, 0.025, C.grafite, "metal"), cx(0, -0.14, 0.25, 0.3, 0.025, 0.025, C.grafite, "metal"),
    cx(-0.14, 0, 0.25, 0.025, 0.025, 0.3, C.grafite, "metal"), cx(0.14, 0, 0.25, 0.025, 0.025, 0.3, C.grafite, "metal"),
    ci(0, 0, 0.7, 0.4, 0.08, C.amarelo),
  ]),
  M("cadeira_copa", "Cadeira de copa", "convivio", 0.45, 0.5, 0.82, "cadeira, copa, refeitorio, cantina, cozinha", [
    ci(-0.18, -0.18, 0, 0.035, 0.44, C.madeiraClara), ci(0.18, -0.18, 0, 0.035, 0.44, C.madeiraClara),
    ci(-0.18, 0.18, 0, 0.035, 0.44, C.madeiraClara), ci(0.18, 0.18, 0, 0.035, 0.44, C.madeiraClara),
    ar(0, 0.03, 0.44, 0.44, 0.05, 0.42, C.menta),
    cx(-0.15, -0.2, 0.44, 0.025, 0.1, 0.025, C.madeiraClara), cx(0.15, -0.2, 0.44, 0.025, 0.1, 0.025, C.madeiraClara),
    ar(0, -0.2, 0.5, 0.42, 0.3, 0.04, C.menta),
  ]),
  M("sofa_canto", "Sofá de canto", "convivio", 2.4, 1.8, 0.8, "sofa, canto, chaise longue, estar, lounge", [
    ci(-1.14, -0.84, 0, 0.06, 0.08, C.madeiraEscura), ci(-1.14, -0.12, 0, 0.06, 0.08, C.madeiraEscura),
    ci(1.14, 0.84, 0, 0.06, 0.08, C.madeiraEscura), ci(0.42, 0.84, 0, 0.06, 0.08, C.madeiraEscura),
    ar(0, -0.48, 0.08, 2.4, 0.3, 0.84, C.tecido), ar(0.78, 0.42, 0.08, 0.84, 0.3, 0.96, C.tecido),
    ar(0, -0.8, 0.3, 2.4, 0.5, 0.2, C.tecido), ar(-1.11, -0.48, 0.3, 0.18, 0.28, 0.84, C.tecido),
    ar(-0.75, -0.42, 0.38, 0.66, 0.12, 0.6, C.tecidoClaro), ar(-0.05, -0.42, 0.38, 0.66, 0.12, 0.6, C.tecidoClaro),
    ar(0.78, 0.12, 0.38, 0.76, 0.12, 1.48, C.tecidoClaro),
    ar(-0.75, -0.65, 0.48, 0.62, 0.3, 0.14, C.tecidoClaro), ar(-0.05, -0.65, 0.48, 0.62, 0.3, 0.14, C.tecidoClaro), ar(0.75, -0.65, 0.48, 0.62, 0.3, 0.14, C.tecidoClaro),
    es(-0.95, -0.5, 0.5, 0.25, 0.25, 0.1, C.amarelo), es(1.0, -0.5, 0.5, 0.25, 0.25, 0.1, C.coral),
  ]),
  M("pufe", "Pufe", "convivio", 0.5, 0.5, 0.42, "pufe, puff, banco baixo, estar, assento", [
    ci(0, 0, 0, 0.44, 0.02, C.grafite),
    ci(0, 0, 0.02, 0.5, 0.34, C.laranja),
    ci(0, 0, 0.08, 0.5, 0.02, C.creme), ci(0, 0, 0.18, 0.5, 0.02, C.creme),
    es(0, 0, 0.28, 0.5, 0.14, 0.5, C.laranja),
    es(0, 0, 0.39, 0.06, 0.03, 0.06, C.creme),
  ]),
  M("tv_movel", "Televisão com móvel", "convivio", 1.6, 0.45, 1.25, "televisao, tv, movel, estar, ecra, sala", [
    ci(-0.7, -0.15, 0, 0.04, 0.06, C.grafite), ci(0.7, -0.15, 0, 0.04, 0.06, C.grafite),
    ci(-0.7, 0.15, 0, 0.04, 0.06, C.grafite), ci(0.7, 0.15, 0, 0.04, 0.06, C.grafite),
    ar(0, 0, 0.06, 1.6, 0.42, 0.45, C.madeiraClara),
    cx(-0.4, 0.222, 0.1, 0.76, 0.34, 0.005, C.branco), cx(0.4, 0.222, 0.1, 0.76, 0.34, 0.005, C.branco),
    cx(0, -0.05, 0.48, 0.3, 0.08, 0.18, C.grafite),
    ar(0, -0.05, 0.56, 1.3, 0.68, 0.05, C.grafite), cx(0, -0.022, 0.6, 1.22, 0.6, 0.01, C.ecra, "luz"),
    es(0.5, 0.1, 0.48, 0.2, 0.06, 0.14, C.branco), cx(-0.5, 0.1, 0.48, 0.05, 0.02, 0.15, C.grafite),
  ], PAREDE),
  M("tapete_retangular", "Tapete", "convivio", 2.0, 1.4, 0.02, "tapete, carpete, estar, sala", [
    cx(0, 0, 0, 2.0, 0.012, 1.4, C.creme),
    cx(0, 0, 0.012, 1.8, 0.004, 1.2, C.coral),
    cx(0, 0, 0.016, 1.5, 0.003, 0.9, C.creme),
    cx(0, 0.3, 0.017, 1.5, 0.003, 0.08, C.marinho), cx(0, -0.3, 0.017, 1.5, 0.003, 0.08, C.marinho),
    ci(0, 0, 0.017, 0.4, 0.003, C.amarelo),
  ], TAPETE),
  M("tapete_redondo", "Tapete redondo", "convivio", 1.6, 1.6, 0.02, "tapete, redondo, carpete, estar", [
    ci(0, 0, 0, 1.6, 0.012, C.menta),
    ci(0, 0, 0.012, 1.3, 0.002, C.branco),
    ci(0, 0, 0.014, 1.0, 0.002, C.azulCeu),
    ci(0, 0, 0.016, 0.7, 0.002, C.branco),
    ci(0, 0, 0.018, 0.4, 0.002, C.amarelo),
  ], TAPETE),
  M("mesa_apoio", "Mesa de apoio", "convivio", 0.5, 0.5, 0.7, "mesa de apoio, mesinha, candeeiro, estar", [
    ci(0, 0, 0, 0.3, 0.03, C.grafite), ci(0, 0, 0.03, 0.04, 0.47, C.grafite, "metal"),
    ci(0, 0, 0.5, 0.5, 0.03, C.madeiraClara),
    ci(0.1, 0, 0.53, 0.1, 0.03, C.grafite), ci(0.1, 0, 0.56, 0.02, 0.06, C.grafite),
    ci(0.1, 0, 0.6, 0.16, 0.1, C.luz, "luz"),
    cx(-0.1, 0.05, 0.53, 0.16, 0.03, 0.2, C.lilas),
  ]),
  M("mesa_bancos", "Mesa com bancos", "convivio", 2.0, 1.6, 0.75, "mesa, bancos, refeitorio, cantina, piquenique, copa", [
    cx(-0.85, 0, 0, 0.06, 0.71, 0.7, C.grafite), cx(0.85, 0, 0, 0.06, 0.71, 0.7, C.grafite),
    ar(0, 0, 0.71, 2.0, 0.04, 0.8, C.madeiraClara),
    cx(-0.8, -0.62, 0, 0.05, 0.42, 0.3, C.grafite), cx(0.8, -0.62, 0, 0.05, 0.42, 0.3, C.grafite),
    cx(-0.8, 0.62, 0, 0.05, 0.42, 0.3, C.grafite), cx(0.8, 0.62, 0, 0.05, 0.42, 0.3, C.grafite),
    ar(0, -0.62, 0.42, 1.9, 0.05, 0.34, C.madeiraClara), ar(0, 0.62, 0.42, 1.9, 0.05, 0.34, C.madeiraClara),
  ]),

  // ============================================================ casa de banho
  M("sanita", "Sanita", "wc", 0.4, 0.65, 0.8, "sanita, wc, retrete, casa de banho, autoclismo", [
    ar(0, 0.06, 0, 0.3, 0.36, 0.42, C.loica),
    es(0, 0.08, 0.18, 0.38, 0.24, 0.48, C.loica),
    es(0, 0.1, 0.38, 0.26, 0.03, 0.32, C.agua),
    ar(0, 0.08, 0.4, 0.38, 0.03, 0.48, C.branco),
    ar(0, -0.245, 0.4, 0.38, 0.38, 0.15, C.loica), ci(0, -0.245, 0.78, 0.07, 0.02, C.aco, "metal"),
    cx(0, -0.14, 0.43, 0.34, 0.3, 0.03, C.branco),
  ], PAREDE),
  M("lavatorio", "Lavatório", "wc", 0.6, 0.45, 0.95, "lavatorio, lavar maos, wc, casa de banho, torneira", [
    ar(0, -0.05, 0, 0.2, 0.72, 0.2, C.loica),
    ar(0, 0, 0.72, 0.6, 0.14, 0.45, C.loica),
    es(0, 0.03, 0.8, 0.42, 0.06, 0.3, C.agua),
    ci(0, -0.16, 0.86, 0.04, 0.08, C.aco, "metal"), cx(0, -0.12, 0.92, 0.03, 0.025, 0.1, C.aco, "metal"),
    cx(0, -0.18, 0.94, 0.06, 0.01, 0.02, C.aco, "metal"),
    es(0.22, -0.15, 0.86, 0.08, 0.04, 0.05, C.rosa),
  ], PAREDE),
  M("duche", "Base de duche", "wc", 0.9, 0.9, 2.1, "duche, chuveiro, banho, wc, balneario", [
    ar(0, 0, 0, 0.9, 0.08, 0.9, C.loica), ci(0, 0, 0.08, 0.1, 0.005, C.aco, "metal"),
    cx(0, 0.43, 0.08, 0.9, 1.9, 0.02, C.vidro, "vidro"), cx(0.43, 0, 0.08, 0.02, 1.9, 0.86, C.vidro, "vidro"),
    cx(0, 0.43, 1.96, 0.9, 0.03, 0.04, C.aco, "metal"),
    ci(-0.35, -0.38, 0.08, 0.04, 1.9, C.aco, "metal"), cx(-0.33, -0.35, 1.95, 0.04, 0.02, 0.1, C.aco, "metal"),
    ci(-0.28, -0.3, 1.9, 0.22, 0.03, C.aco, "metal"),
    cx(-0.3, -0.4, 1.1, 0.25, 0.02, 0.1, C.aco), ci(-0.35, -0.4, 1.12, 0.06, 0.15, C.azulCeu), ci(-0.25, -0.4, 1.12, 0.06, 0.12, C.rosa),
  ]),
  M("secador_maos", "Secador de mãos", "wc", 0.35, 0.25, 1.3, "secador, maos, wc, casa de banho, ar", [
    cx(0, -0.12, 0.9, 0.34, 0.4, 0.01, C.claro),
    ar(0, -0.02, 0.95, 0.3, 0.32, 0.2, C.branco),
    cx(0, 0.083, 1.0, 0.26, 0.2, 0.01, C.aco, "metal"),
    cx(0, 0.02, 0.93, 0.2, 0.03, 0.12, C.grafite),
    es(0, 0.085, 1.22, 0.04, 0.04, 0.01, C.ecra, "luz"),
    es(-0.06, 0.087, 1.1, 0.03, 0.04, 0.005, C.azul), es(0.06, 0.087, 1.1, 0.03, 0.04, 0.005, C.azul),
  ], PAREDE),
  M("urinol", "Urinol", "wc", 0.4, 0.35, 1.2, "urinol, mictorio, wc, casa de banho, homens", [
    cx(0, -0.165, 0.4, 0.36, 0.8, 0.02, C.azulCeu),
    ar(0, -0.05, 0.45, 0.36, 0.6, 0.22, C.loica),
    es(0, 0.03, 0.45, 0.34, 0.25, 0.22, C.loica),
    es(0, 0.04, 0.5, 0.1, 0.02, 0.06, C.menta),
    ci(0, -0.1, 1.05, 0.05, 0.1, C.aco, "metal"), es(0, -0.1, 1.14, 0.06, 0.04, 0.06, C.aco, "metal"),
  ], PAREDE),
  M("dispensador_sabao", "Dispensador de sabão", "wc", 0.15, 0.15, 1.3, "sabao, dispensador, doseador, gel, wc, higiene", [
    cx(0, -0.07, 1.0, 0.12, 0.28, 0.01, C.claro),
    ar(0, -0.02, 1.02, 0.11, 0.24, 0.09, C.branco), ar(0, -0.02, 1.26, 0.11, 0.02, 0.09, C.azul),
    cx(0, 0.027, 1.1, 0.06, 0.08, 0.005, C.rosa, "vidro"),
    ar(0, 0.04, 1.03, 0.07, 0.04, 0.04, C.aco, "metal"), es(0, 0.04, 1.0, 0.02, 0.025, 0.02, C.rosa),
  ], PAREDE),
  M("dispensador_papel", "Dispensador de papel", "wc", 0.3, 0.15, 1.6, "papel, toalhas, dispensador, wc, higiene, maos", [
    cx(0, -0.07, 1.1, 0.3, 0.5, 0.01, C.claro),
    ar(0, -0.01, 1.15, 0.28, 0.4, 0.12, C.branco),
    cx(0, 0.052, 1.2, 0.24, 0.3, 0.005, C.aco, "metal"), cx(0, 0.056, 1.42, 0.12, 0.04, 0.004, C.azul),
    cx(0, 0.056, 1.17, 0.14, 0.02, 0.004, C.grafite),
    cx(0, 0.02, 1.08, 0.2, 0.07, 0.01, C.branco),
  ], PAREDE),
  M("lavatorio_duplo", "Bancada de lavatórios", "wc", 1.4, 0.5, 1.0, "lavatorios, bancada, duplo, wc, casa de banho, hotel", [
    ar(0, 0, 0.2, 1.4, 0.6, 0.5, C.madeira),
    cx(-0.35, 0.245, 0.3, 0.6, 0.4, 0.01, C.madeiraClara), cx(0.35, 0.245, 0.3, 0.6, 0.4, 0.01, C.madeiraClara),
    cx(0, 0, 0.8, 1.4, 0.04, 0.5, C.branco),
    es(-0.35, 0.03, 0.8, 0.42, 0.1, 0.32, C.loica), es(0.35, 0.03, 0.8, 0.42, 0.1, 0.32, C.loica),
    es(-0.35, 0.03, 0.86, 0.32, 0.03, 0.22, C.agua), es(0.35, 0.03, 0.86, 0.32, 0.03, 0.22, C.agua),
    ci(-0.35, -0.2, 0.84, 0.04, 0.12, C.aco, "metal"), ci(0.35, -0.2, 0.84, 0.04, 0.12, C.aco, "metal"),
    cx(-0.35, -0.15, 0.93, 0.03, 0.025, 0.1, C.aco, "metal"), cx(0.35, -0.15, 0.93, 0.03, 0.025, 0.1, C.aco, "metal"),
    es(0, -0.15, 0.84, 0.08, 0.05, 0.05, C.rosa),
  ], PAREDE),
  M("banheira", "Banheira", "wc", 1.7, 0.75, 0.6, "banheira, banho, wc, casa de banho, hotel", [
    ar(0, 0, 0, 1.7, 0.55, 0.75, C.loica),
    cx(0.05, 0.02, 0.48, 1.4, 0.05, 0.56, C.agua, "vidro"),
    ci(-0.75, 0, 0.55, 0.04, 0.05, C.aco, "metal"), cx(-0.7, 0, 0.57, 0.12, 0.025, 0.03, C.aco, "metal"),
    es(0.3, 0.1, 0.5, 0.4, 0.1, 0.3, C.branco), es(0.55, -0.05, 0.5, 0.25, 0.08, 0.2, C.branco),
    es(-0.2, 0.05, 0.52, 0.06, 0.06, 0.08, C.amarelo),
    ar(0.74, 0, 0.45, 0.12, 0.12, 0.3, C.branco),
  ], PAREDE),
  M("toalheiro", "Toalheiro aquecido", "wc", 0.5, 0.12, 1.3, "toalheiro, toalhas, aquecido, wc, casa de banho", [
    ci(-0.22, 0, 0.4, 0.03, 0.9, C.aco, "metal"), ci(0.22, 0, 0.4, 0.03, 0.9, C.aco, "metal"),
    cx(0, 0, 0.45, 0.44, 0.025, 0.025, C.aco, "metal"), cx(0, 0, 0.65, 0.44, 0.025, 0.025, C.aco, "metal"),
    cx(0, 0, 0.85, 0.44, 0.025, 0.025, C.aco, "metal"), cx(0, 0, 1.05, 0.44, 0.025, 0.025, C.aco, "metal"), cx(0, 0, 1.25, 0.44, 0.025, 0.025, C.aco, "metal"),
    cx(0, 0.04, 0.7, 0.34, 0.55, 0.03, C.menta),
  ], PAREDE),
  M("fraldario", "Fraldário", "wc", 0.9, 0.6, 1.08, "fraldario, muda fraldas, bebe, wc, familia", [
    ar(0, 0, 0, 0.9, 0.85, 0.58, C.branco),
    cx(0, 0.295, 0.1, 0.8, 0.3, 0.01, C.azulCeu), cx(0, 0.295, 0.45, 0.8, 0.3, 0.01, C.menta),
    ar(0, 0.02, 0.85, 0.8, 0.08, 0.52, C.rosa),
    ar(0, -0.28, 0.85, 0.9, 0.15, 0.04, C.azulCeu), ar(-0.43, 0, 0.85, 0.04, 0.15, 0.6, C.azulCeu), ar(0.43, 0, 0.85, 0.04, 0.15, 0.6, C.azulCeu),
    es(0.25, 0.05, 0.93, 0.12, 0.12, 0.1, C.amarelo),
  ], PAREDE),
  M("caixote_wc", "Caixote higiénico", "wc", 0.25, 0.25, 0.35, "caixote, lixo, higienico, wc, pedal", [
    ci(0, 0, 0, 0.25, 0.02, C.grafite),
    ci(0, 0, 0.02, 0.24, 0.28, C.branco), ci(0, 0, 0.15, 0.245, 0.03, C.rosa),
    es(0, 0, 0.26, 0.24, 0.08, 0.24, C.branco), es(0, 0, 0.33, 0.04, 0.02, 0.04, C.aco, "metal"),
    cx(0, 0.1, 0, 0.1, 0.03, 0.05, C.aco, "metal"),
  ]),

  // ============================================================ quarto (hotel)
  M("cama", "Cama", "quarto", 1.6, 2.05, 0.95, "cama, casal, quarto, hotel, dormir", camaDe(1.6, 2.05, 0.95, C.azulCeu, C.amarelo, 2)),
  M("mesa_cabeceira", "Mesa de cabeceira", "quarto", 0.45, 0.4, 0.75, "mesa de cabeceira, cabeceira, candeeiro, quarto, hotel", [
    ci(-0.18, -0.15, 0, 0.03, 0.06, C.madeiraEscura), ci(0.18, -0.15, 0, 0.03, 0.06, C.madeiraEscura),
    ci(-0.18, 0.15, 0, 0.03, 0.06, C.madeiraEscura), ci(0.18, 0.15, 0, 0.03, 0.06, C.madeiraEscura),
    ar(0, 0, 0.06, 0.45, 0.44, 0.38, C.madeiraClara),
    cx(0, 0.193, 0.3, 0.4, 0.16, 0.01, C.madeira), es(0, 0.194, 0.36, 0.05, 0.03, 0.012, C.aco, "metal"),
    ci(0.08, -0.05, 0.5, 0.1, 0.04, C.branco), ci(0.08, -0.05, 0.54, 0.02, 0.08, C.aco, "metal"),
    ci(0.08, -0.05, 0.6, 0.2, 0.15, C.luz, "luz"),
    cx(-0.12, 0.08, 0.5, 0.15, 0.03, 0.2, C.coral),
  ]),
  M("roupeiro", "Roupeiro", "quarto", 1.2, 0.6, 2.0, "roupeiro, guarda-roupa, armario, quarto, hotel", [
    cx(0, 0, 0, 1.16, 0.05, 0.54, C.madeiraEscura),
    ar(0, -0.01, 0.05, 1.2, 1.93, 0.56, C.madeiraClara),
    cx(0, 0, 1.98, 1.2, 0.02, 0.6, C.madeira),
    cx(-0.3, 0.28, 0.1, 0.58, 1.83, 0.01, C.creme), cx(0.3, 0.28, 0.1, 0.58, 1.83, 0.01, C.creme),
    cx(0.3, 0.287, 0.4, 0.4, 1.2, 0.004, C.vidro, "metal"),
    cx(-0.05, 0.292, 0.9, 0.02, 0.3, 0.012, C.aco, "metal"), cx(0.05, 0.292, 0.9, 0.02, 0.3, 0.012, C.aco, "metal"),
  ], PAREDE),
  M("cama_solteiro", "Cama de solteiro", "quarto", 0.95, 2.05, 0.95, "cama, solteiro, individual, quarto, hotel", camaDe(0.95, 2.05, 0.95, C.menta, C.coral, 1)),
  M("cama_king", "Cama de casal grande", "quarto", 1.9, 2.15, 1.1, "cama, king, casal, grande, suite, quarto, hotel", camaDe(1.9, 2.15, 1.1, C.lilas, C.creme, 3)),
  M("minibar", "Minibar", "quarto", 0.5, 0.5, 0.85, "minibar, frigorifico, bar, quarto, hotel, bebidas", [
    ar(0, -0.01, 0, 0.5, 0.83, 0.47, C.grafite),
    ci(-0.1, 0.15, 0.1, 0.07, 0.22, C.folha), ci(0, 0.15, 0.1, 0.07, 0.25, C.laranja), ci(0.1, 0.15, 0.1, 0.07, 0.2, C.vermelho),
    cx(0, 0.1, 0.42, 0.4, 0.02, 0.25, C.aco),
    ci(-0.08, 0.15, 0.44, 0.07, 0.12, C.azul), ci(0.06, 0.15, 0.44, 0.07, 0.12, C.amarelo),
    cx(0, 0.05, 0.7, 0.3, 0.02, 0.1, C.luz, "luz"),
    cx(0, 0.24, 0.08, 0.42, 0.6, 0.01, C.vidro, "vidro"),
    cx(0, 0, 0.83, 0.5, 0.02, 0.48, C.madeira),
  ], PAREDE),
  M("comoda", "Cómoda", "quarto", 1.2, 0.5, 1.05, "comoda, gavetas, quarto, hotel, arrumacao", [
    ci(-0.54, -0.19, 0, 0.04, 0.06, C.madeiraEscura), ci(0.54, -0.19, 0, 0.04, 0.06, C.madeiraEscura),
    ci(-0.54, 0.19, 0, 0.04, 0.06, C.madeiraEscura), ci(0.54, 0.19, 0, 0.04, 0.06, C.madeiraEscura),
    ar(0, 0, 0.06, 1.2, 0.72, 0.48, C.branco),
    cx(0, 0.243, 0.1, 1.12, 0.2, 0.008, C.menta), cx(0, 0.243, 0.33, 1.12, 0.2, 0.008, C.menta), cx(0, 0.243, 0.56, 1.12, 0.2, 0.008, C.menta),
    es(0, 0.247, 0.19, 0.08, 0.025, 0.006, C.aco, "metal"), es(0, 0.247, 0.42, 0.08, 0.025, 0.006, C.aco, "metal"), es(0, 0.247, 0.65, 0.08, 0.025, 0.006, C.aco, "metal"),
    cx(0, 0, 0.78, 1.2, 0.03, 0.5, C.madeira),
    ci(0.4, -0.05, 0.81, 0.12, 0.15, C.azulCeu), es(0.4, -0.05, 0.94, 0.16, 0.1, 0.16, C.rosa),
    cx(-0.35, -0.1, 0.81, 0.18, 0.22, 0.02, C.amarelo),
  ], PAREDE),
  M("toucador", "Toucador", "quarto", 1.0, 0.45, 1.6, "toucador, espelho, maquilhagem, quarto, hotel", [
    ci(-0.45, -0.18, 0, 0.04, 0.72, C.madeiraEscura), ci(0.45, -0.18, 0, 0.04, 0.72, C.madeiraEscura),
    ci(-0.45, 0.18, 0, 0.04, 0.72, C.madeiraEscura), ci(0.45, 0.18, 0, 0.04, 0.72, C.madeiraEscura),
    cx(0, 0.2, 0.6, 0.5, 0.1, 0.02, C.madeira),
    ar(0, 0, 0.72, 1.0, 0.04, 0.45, C.madeiraClara),
    es(0, -0.2, 0.76, 0.6, 0.82, 0.03, C.madeiraEscura), es(0, -0.18, 0.8, 0.5, 0.72, 0.01, C.vidro, "metal"),
    ci(0.3, 0, 0.76, 0.05, 0.1, C.rosa), cx(-0.3, 0.05, 0.76, 0.06, 0.03, 0.18, C.lilas),
  ], PAREDE),
  M("porta_malas", "Porta-malas", "quarto", 0.7, 0.45, 0.6, "porta-malas, mala, bagagem, quarto, hotel", [
    cx(-0.3, 0, 0, 0.04, 0.43, 0.4, C.madeiraEscura), cx(0.3, 0, 0, 0.04, 0.43, 0.4, C.madeiraEscura),
    cx(0, -0.18, 0.2, 0.6, 0.03, 0.03, C.madeiraEscura), cx(0, 0.18, 0.2, 0.6, 0.03, 0.03, C.madeiraEscura),
    cx(0, -0.12, 0.43, 0.64, 0.02, 0.05, C.marinho), cx(0, 0.12, 0.43, 0.64, 0.02, 0.05, C.marinho),
    ar(0, 0, 0.45, 0.6, 0.14, 0.42, C.coral), cx(0, 0, 0.59, 0.16, 0.01, 0.04, C.grafite),
  ]),
  M("cofre", "Cofre", "quarto", 0.45, 0.4, 0.45, "cofre, seguranca, quarto, hotel, valores", [
    cx(-0.18, -0.15, 0, 0.04, 0.02, 0.04, C.borracha), cx(0.18, -0.15, 0, 0.04, 0.02, 0.04, C.borracha),
    cx(-0.18, 0.13, 0, 0.04, 0.02, 0.04, C.borracha), cx(0.18, 0.13, 0, 0.04, 0.02, 0.04, C.borracha),
    ar(0, -0.02, 0.02, 0.45, 0.42, 0.36, C.grafite),
    cx(0, 0.165, 0.04, 0.38, 0.37, 0.01, C.escuro),
    es(0.08, 0.18, 0.2, 0.08, 0.08, 0.02, C.aco, "metal"),
    cx(-0.08, 0.175, 0.28, 0.1, 0.08, 0.01, C.ecra, "luz"), es(-0.08, 0.18, 0.22, 0.02, 0.02, 0.01, C.folha, "luz"),
  ]),
  M("berco", "Berço", "quarto", 0.7, 1.25, 0.95, "berco, bebe, cama de grades, quarto, hotel, familia", [
    ci(-0.32, -0.58, 0, 0.05, 0.95, C.branco), ci(0.32, -0.58, 0, 0.05, 0.95, C.branco),
    ci(-0.32, 0.58, 0, 0.05, 0.95, C.branco), ci(0.32, 0.58, 0, 0.05, 0.95, C.branco),
    cx(0, 0, 0.35, 0.6, 0.05, 1.12, C.branco), ar(0, 0, 0.4, 0.6, 0.1, 1.12, C.azulCeu),
    ar(0, -0.58, 0.35, 0.6, 0.6, 0.04, C.branco), ar(0, 0.58, 0.35, 0.6, 0.6, 0.04, C.branco),
    cx(-0.32, 0, 0.88, 0.03, 0.04, 1.12, C.branco), cx(0.32, 0, 0.88, 0.03, 0.04, 1.12, C.branco),
    cx(-0.32, 0, 0.5, 0.02, 0.38, 1.12, C.vidro, "vidro"), cx(0.32, 0, 0.5, 0.02, 0.38, 1.12, C.vidro, "vidro"),
    cx(0, 0.2, 0.5, 0.56, 0.03, 0.6, C.rosa), es(0.1, -0.35, 0.5, 0.15, 0.15, 0.12, C.amarelo),
  ]),

  // ============================================================ serviço e limpeza
  M("escadas", "Escadas", "servico", 1.2, 3.0, 1.6, "escadas, degraus, subir, piso, acesso", [
    ...Array.from({ length: 8 }, (_, i) => ar(0, 1.3125 - i * 0.375, 0, 1.2, (i + 1) * 0.2, 0.375, i % 2 ? C.madeiraClara : C.madeira)),
    ...Array.from({ length: 8 }, (_, i) => cx(0, 1.3125 - i * 0.375 + 0.1675, (i + 1) * 0.2 - 0.01, 1.16, 0.01, 0.04, C.grafite)),
  ]),
  M("carrinho_limpeza", "Carrinho de limpeza", "servico", 0.6, 0.95, 1.05, "carrinho, limpeza, higiene, empregada, produtos", [
    es(-0.24, -0.4, 0, 0.08, 0.1, 0.08, C.borracha), es(0.24, -0.4, 0, 0.08, 0.1, 0.08, C.borracha),
    es(-0.24, 0.4, 0, 0.08, 0.1, 0.08, C.borracha), es(0.24, 0.4, 0, 0.08, 0.1, 0.08, C.borracha),
    ar(0, 0, 0.1, 0.56, 0.05, 0.9, C.aco, "metal"),
    ar(0, 0.22, 0.15, 0.42, 0.55, 0.4, C.amarelo),
    ar(0, -0.25, 0.15, 0.48, 0.6, 0.38, C.azul),
    cx(0, -0.46, 0.15, 0.5, 0.9, 0.03, C.aco, "metal"),
    ci(-0.12, -0.25, 0.75, 0.08, 0.18, C.folha), ci(0, -0.25, 0.75, 0.08, 0.2, C.rosa), ci(0.12, -0.25, 0.75, 0.08, 0.16, C.azulCeu),
    ci(0.2, 0.35, 0.6, 0.03, 0.45, C.tronco),
  ]),
  M("caixote", "Caixote do lixo", "servico", 0.45, 0.45, 0.7, "caixote, lixo, papeleira, residuos, pedal", [
    ci(0, 0, 0, 0.42, 0.03, C.grafite),
    ci(0, 0, 0.03, 0.4, 0.53, C.folhaEscura),
    cx(0, 0.2, 0.3, 0.12, 0.12, 0.01, C.branco),
    ci(0, 0, 0.55, 0.44, 0.03, C.grafite),
    es(0, 0, 0.56, 0.44, 0.14, 0.44, C.folha),
    cx(0, 0.2, 0, 0.12, 0.04, 0.05, C.grafite),
  ]),
  M("bastidor", "Bastidor de rede", "servico", 0.6, 0.8, 2.0, "bastidor, rack, rede, informatica, switch, servidor", [
    ar(0, -0.01, 0, 0.6, 2.0, 0.76, C.grafite),
    cx(0, 0.37, 0.4, 0.48, 0.08, 0.02, C.escuro), cx(0, 0.37, 0.7, 0.48, 0.08, 0.02, C.escuro), cx(0, 0.37, 1.0, 0.48, 0.08, 0.02, C.escuro),
    cx(0, 0.37, 1.3, 0.48, 0.08, 0.02, C.escuro), cx(0, 0.37, 1.6, 0.48, 0.08, 0.02, C.escuro),
    cx(-0.15, 0.382, 0.43, 0.04, 0.02, 0.004, C.folha, "luz"), cx(-0.15, 0.382, 1.03, 0.04, 0.02, 0.004, C.folha, "luz"), cx(-0.15, 0.382, 1.63, 0.04, 0.02, 0.004, C.amarelo, "luz"),
    cx(0, 0.392, 0.1, 0.5, 1.8, 0.01, C.vidro, "vidro"),
  ]),
  M("palete", "Palete com caixas", "servico", 1.2, 0.8, 1.1, "palete, caixas, armazem, mercadoria, stock", [
    cx(0, -0.35, 0, 1.2, 0.1, 0.1, C.madeiraEscura), cx(0, 0, 0, 1.2, 0.1, 0.1, C.madeiraEscura), cx(0, 0.35, 0, 1.2, 0.1, 0.1, C.madeiraEscura),
    cx(0, 0, 0.1, 1.2, 0.04, 0.8, C.madeira),
    ar(-0.3, 0, 0.14, 0.56, 0.45, 0.74, C.cartao), ar(0.3, 0, 0.14, 0.56, 0.45, 0.74, C.cartao),
    ar(0, 0, 0.59, 0.7, 0.45, 0.6, C.cartao),
    cx(0, 0, 1.04, 0.06, 0.01, 0.6, C.amarelo),
    cx(-0.3, 0.372, 0.3, 0.2, 0.12, 0.004, C.branco),
  ]),
  M("balde_esfregona", "Balde e esfregona", "servico", 0.45, 0.45, 1.25, "balde, esfregona, limpeza, chao, lavar", [
    ci(0, 0.03, 0, 0.36, 0.3, C.azul),
    ci(0, 0.03, 0.28, 0.32, 0.01, C.agua),
    es(-0.18, 0.03, 0.25, 0.04, 0.04, 0.04, C.grafite), es(0.18, 0.03, 0.25, 0.04, 0.04, 0.04, C.grafite),
    cx(0, -0.1, 0.3, 0.2, 0.1, 0.12, C.amarelo),
    es(0.04, 0.05, 0.12, 0.18, 0.18, 0.18, C.branco),
    ci(0.04, 0.05, 0.2, 0.03, 1.05, C.aco, "metal"),
  ]),
  M("sinal_piso", "Sinal de piso molhado", "servico", 0.35, 0.35, 0.65, "sinal, piso molhado, aviso, cuidado, limpeza", [
    ci(0, 0, 0, 0.34, 0.03, C.amarelo),
    co(0, 0, 0.03, 0.3, 0.6, C.amarelo),
    ci(0, 0, 0.22, 0.2, 0.05, C.grafite), ci(0, 0, 0.42, 0.12, 0.03, C.grafite),
    es(0, 0, 0.6, 0.05, 0.05, 0.05, C.grafite),
  ]),
  M("ecoponto_interior", "Ecoponto", "servico", 1.2, 0.45, 0.85, "ecoponto, reciclagem, lixo, papel, plastico, vidro, separacao", [
    ar(-0.4, 0, 0, 0.38, 0.75, 0.42, C.azul), ar(0, 0, 0, 0.38, 0.75, 0.42, C.amarelo), ar(0.4, 0, 0, 0.38, 0.75, 0.42, C.verde),
    ar(-0.4, 0, 0.75, 0.38, 0.08, 0.44, C.marinho), ar(0, 0, 0.75, 0.38, 0.08, 0.44, C.laranja), ar(0.4, 0, 0.75, 0.38, 0.08, 0.44, C.folhaEscura),
    ci(-0.4, 0.05, 0.83, 0.12, 0.02, C.grafite), ci(0, 0.05, 0.83, 0.12, 0.02, C.grafite), ci(0.4, 0.05, 0.83, 0.12, 0.02, C.grafite),
    cx(-0.4, 0.212, 0.45, 0.18, 0.12, 0.005, C.branco), cx(0, 0.212, 0.45, 0.18, 0.12, 0.005, C.branco), cx(0.4, 0.212, 0.45, 0.18, 0.12, 0.005, C.branco),
  ]),
  M("contentor_lixo", "Contentor do lixo", "servico", 1.25, 1.05, 1.35, "contentor, lixo, residuos, rodas, indiferenciado", [
    es(-0.5, -0.4, 0, 0.12, 0.12, 0.12, C.borracha), es(0.5, -0.4, 0, 0.12, 0.12, 0.12, C.borracha),
    es(-0.5, 0.4, 0, 0.12, 0.12, 0.12, C.borracha), es(0.5, 0.4, 0, 0.12, 0.12, 0.12, C.borracha),
    ar(0, 0, 0.1, 1.2, 1.0, 1.0, C.verde),
    cx(0, 0.502, 0.5, 0.3, 0.3, 0.005, C.branco),
    cx(0, 0.51, 0.95, 0.8, 0.05, 0.03, C.grafite),
    ar(0, 0, 1.1, 1.25, 0.12, 1.05, C.folhaEscura), cx(0, 0, 1.22, 0.6, 0.04, 0.06, C.grafite),
  ]),
  M("aspirador", "Aspirador", "servico", 0.4, 0.6, 0.45, "aspirador, limpeza, po, alcatifa", [
    es(-0.15, 0, 0, 0.08, 0.12, 0.12, C.borracha), es(0.15, 0, 0, 0.08, 0.12, 0.12, C.borracha),
    es(0, 0.05, 0.06, 0.36, 0.3, 0.42, C.vermelho),
    ar(0, 0.05, 0.25, 0.2, 0.08, 0.2, C.grafite),
    ar(0, -0.2, 0.15, 0.08, 0.08, 0.18, C.grafite),
    ci(0, -0.26, 0, 0.04, 0.45, C.aco, "metal"),
  ]),
  M("lavadora", "Lavadora de pavimento", "servico", 0.6, 1.1, 1.2, "lavadora, maquina de lavar chao, pavimento, limpeza industrial", [
    ci(0, 0.25, 0, 0.5, 0.12, C.grafite),
    es(-0.24, -0.25, 0, 0.12, 0.15, 0.12, C.borracha), es(0.24, -0.25, 0, 0.12, 0.15, 0.12, C.borracha),
    ar(0, 0.1, 0.15, 0.56, 0.6, 0.8, C.amarelo),
    ar(0, 0.1, 0.75, 0.5, 0.15, 0.6, C.grafite),
    es(0, 0.3, 0.9, 0.1, 0.1, 0.1, C.laranja, "luz"),
    cx(0, -0.45, 0.4, 0.06, 0.75, 0.06, C.grafite), cx(0, -0.45, 1.12, 0.5, 0.06, 0.06, C.grafite),
    cx(0, -0.41, 0.95, 0.2, 0.1, 0.02, C.ecra, "luz"),
  ]),
  M("prateleira_armazem", "Estante de armazém", "servico", 2.0, 0.6, 2.2, "estante, prateleira, armazem, arrumos, stock, caixas", [
    cx(-0.97, -0.27, 0, 0.06, 2.2, 0.06, C.azul), cx(0.97, -0.27, 0, 0.06, 2.2, 0.06, C.azul),
    cx(-0.97, 0.27, 0, 0.06, 2.2, 0.06, C.azul), cx(0.97, 0.27, 0, 0.06, 2.2, 0.06, C.azul),
    cx(0, 0, 0.1, 1.9, 0.05, 0.56, C.laranja), cx(0, 0, 0.8, 1.9, 0.05, 0.56, C.laranja), cx(0, 0, 1.5, 1.9, 0.05, 0.56, C.laranja), cx(0, 0, 2.1, 1.9, 0.05, 0.56, C.laranja),
    ar(-0.5, 0, 0.15, 0.6, 0.4, 0.5, C.cartao), ar(0.3, 0, 0.15, 0.7, 0.5, 0.5, C.cartao),
    ar(-0.4, 0, 0.85, 0.5, 0.35, 0.45, C.azulCeu), ar(0.4, 0, 0.85, 0.6, 0.5, 0.5, C.cartao),
    ar(-0.1, 0, 1.55, 0.8, 0.4, 0.5, C.cartao), ci(0.65, 0, 1.55, 0.35, 0.45, C.azul),
  ], PAREDE),
  M("empilhador", "Empilhador", "servico", 1.2, 2.4, 2.2, "empilhador, empilhadora, armazem, paletes, carga", [
    ar(0.5, 0.25, 0, 0.2, 0.4, 0.4, C.borracha), ar(-0.5, 0.25, 0, 0.2, 0.4, 0.4, C.borracha),
    ar(0.5, -0.85, 0, 0.2, 0.35, 0.35, C.borracha), ar(-0.5, -0.85, 0, 0.2, 0.35, 0.35, C.borracha),
    ar(0, -0.3, 0.15, 1.1, 0.7, 1.6, C.amarelo),
    ar(0, -0.95, 0.15, 1.1, 0.8, 0.45, C.grafite),
    ar(0, -0.45, 0.85, 0.5, 0.15, 0.45, C.grafite), ar(0, -0.7, 0.85, 0.5, 0.45, 0.1, C.grafite),
    ci(0, 0.15, 1.2, 0.3, 0.03, C.grafite),
    cx(-0.5, 0.3, 0.85, 0.06, 1.25, 0.06, C.grafite), cx(0.5, 0.3, 0.85, 0.06, 1.25, 0.06, C.grafite),
    cx(-0.5, -0.85, 0.85, 0.06, 1.25, 0.06, C.grafite), cx(0.5, -0.85, 0.85, 0.06, 1.25, 0.06, C.grafite),
    cx(0, -0.28, 2.1, 1.06, 0.05, 1.25, C.grafite), es(0, -0.28, 2.15, 0.1, 0.05, 0.1, C.laranja, "luz"),
    cx(0, 0.55, 0.1, 0.8, 2.1, 0.08, C.grafite, "metal"),
    cx(-0.25, 0.9, 0.05, 0.12, 0.05, 0.6, C.aco, "metal"), cx(0.25, 0.9, 0.05, 0.12, 0.05, 0.6, C.aco, "metal"),
  ]),
  M("porta_paletes", "Porta-paletes", "servico", 0.55, 1.6, 1.25, "porta-paletes, porta paletes, transpaleta, armazem, carga", [
    cx(-0.17, 0.25, 0.02, 0.16, 0.07, 1.1, C.laranja), cx(0.17, 0.25, 0.02, 0.16, 0.07, 1.1, C.laranja),
    es(-0.17, 0.75, 0, 0.06, 0.06, 0.06, C.borracha), es(0.17, 0.75, 0, 0.06, 0.06, 0.06, C.borracha),
    ar(0, -0.48, 0, 0.5, 0.25, 0.3, C.laranja),
    ci(0, -0.45, 0.2, 0.1, 0.25, C.aco, "metal"),
    ci(0, -0.55, 0.25, 0.05, 0.85, C.grafite), ar(0, -0.55, 1.1, 0.3, 0.12, 0.05, C.grafite),
  ]),
  M("carrinho_roupa", "Carrinho de roupa", "servico", 0.7, 1.0, 1.1, "carrinho, roupa, lavandaria, toalhas, hotel, housekeeping", [
    es(-0.28, -0.42, 0, 0.08, 0.1, 0.08, C.borracha), es(0.28, -0.42, 0, 0.08, 0.1, 0.08, C.borracha),
    es(-0.28, 0.42, 0, 0.08, 0.1, 0.08, C.borracha), es(0.28, 0.42, 0, 0.08, 0.1, 0.08, C.borracha),
    cx(0, 0, 0.1, 0.66, 0.05, 0.96, C.aco),
    ar(0, 0, 0.15, 0.6, 0.74, 0.9, C.lilas), ar(0, 0, 0.89, 0.66, 0.05, 0.96, C.aco, "metal"),
    ar(-0.15, 0.2, 0.94, 0.28, 0.08, 0.3, C.branco), ar(0.15, 0.2, 0.94, 0.28, 0.08, 0.3, C.branco), ar(0, -0.2, 0.94, 0.3, 0.08, 0.3, C.menta),
    cx(0, -0.48, 0.6, 0.5, 0.4, 0.03, C.aco, "metal"),
  ]),
  M("escadote", "Escadote", "servico", 0.5, 0.7, 1.6, "escadote, escada, manutencao, subir, ferramenta", [
    cx(-0.22, 0.25, 0, 0.04, 1.5, 0.04, C.aco, "metal"), cx(0.22, 0.25, 0, 0.04, 1.5, 0.04, C.aco, "metal"),
    cx(-0.22, -0.25, 0, 0.04, 1.5, 0.04, C.aco, "metal"), cx(0.22, -0.25, 0, 0.04, 1.5, 0.04, C.aco, "metal"),
    cx(0, 0.2, 0.3, 0.44, 0.03, 0.14, C.aco, "metal"), cx(0, 0.2, 0.65, 0.44, 0.03, 0.14, C.aco, "metal"), cx(0, 0.2, 1.0, 0.44, 0.03, 0.14, C.aco, "metal"),
    cx(0, -0.2, 1.0, 0.44, 0.03, 0.2, C.laranja),
    ar(0, 0, 1.5, 0.5, 0.1, 0.6, C.laranja),
  ]),
  M("maquina_lavar", "Máquina de lavar roupa", "servico", 0.6, 0.6, 0.85, "maquina de lavar, lavar roupa, lavandaria, roupa", [
    cx(0, 0, 0, 0.56, 0.04, 0.54, C.grafite),
    ar(0, 0, 0.04, 0.6, 0.81, 0.58, C.branco),
    cx(0, 0.292, 0.7, 0.56, 0.12, 0.01, C.claro),
    cx(0.1, 0.296, 0.72, 0.16, 0.06, 0.006, C.ecra, "luz"), es(-0.18, 0.295, 0.72, 0.07, 0.07, 0.01, C.aco, "metal"),
    cx(-0.17, 0.295, 0.62, 0.18, 0.05, 0.01, C.claro),
    es(0, 0.293, 0.2, 0.4, 0.4, 0.012, C.aco, "metal"), es(0, 0.296, 0.24, 0.3, 0.3, 0.008, C.agua, "vidro"),
  ], PAREDE),
  M("carrinho_ferramentas", "Carrinho de ferramentas", "servico", 0.7, 0.45, 1.0, "ferramentas, carrinho, oficina, manutencao, tecnico", [
    es(-0.3, -0.18, 0, 0.08, 0.1, 0.08, C.borracha), es(0.3, -0.18, 0, 0.08, 0.1, 0.08, C.borracha),
    es(-0.3, 0.18, 0, 0.08, 0.1, 0.08, C.borracha), es(0.3, 0.18, 0, 0.08, 0.1, 0.08, C.borracha),
    ar(0, 0, 0.1, 0.7, 0.8, 0.43, C.vermelho),
    cx(0, 0.218, 0.15, 0.64, 0.14, 0.006, C.vermelhoEscuro), cx(0, 0.218, 0.33, 0.64, 0.14, 0.006, C.vermelhoEscuro),
    cx(0, 0.218, 0.51, 0.64, 0.14, 0.006, C.vermelhoEscuro), cx(0, 0.218, 0.69, 0.64, 0.14, 0.006, C.vermelhoEscuro),
    cx(0, 0, 0.9, 0.7, 0.02, 0.45, C.grafite),
    cx(-0.1, 0, 0.92, 0.25, 0.03, 0.05, C.aco, "metal"), cx(0.15, 0.05, 0.92, 0.04, 0.04, 0.3, C.madeira),
  ]),

  // ============================================================ equipamento técnico (o coração do negócio)
  M("avac", "Unidade de AVAC", "tecnico", 1.2, 0.8, 1.0, "avac, ar condicionado, climatizacao, uta, bomba de calor, ventilacao", [
    cx(0, 0, 0, 1.14, 0.08, 0.74, C.grafite),
    ar(0, 0, 0.08, 1.2, 0.82, 0.78, C.claro),
    cx(-0.25, 0.395, 0.2, 0.6, 0.55, 0.01, C.metal),
    cx(0.4, 0.395, 0.55, 0.2, 0.15, 0.01, C.azul), es(0.4, 0.395, 0.35, 0.04, 0.04, 0.01, C.folha, "luz"),
    ci(-0.3, 0, 0.9, 0.42, 0.06, C.grafite), ci(0.3, 0, 0.9, 0.42, 0.06, C.grafite),
    cx(-0.3, 0, 0.96, 0.38, 0.02, 0.05, C.aco, "metal"), cx(-0.3, 0, 0.96, 0.05, 0.02, 0.38, C.aco, "metal"),
    cx(0.3, 0, 0.96, 0.38, 0.02, 0.05, C.aco, "metal"), cx(0.3, 0, 0.96, 0.05, 0.02, 0.38, C.aco, "metal"),
  ], { forma: "avac" }),
  M("elevador", "Elevador", "tecnico", 1.6, 1.6, 2.7, "elevador, ascensor, monta-cargas, subir, pisos", [
    ar(0, -0.02, 0, 1.6, 2.55, 1.56, C.creme),
    cx(0, 0, 2.55, 1.6, 0.15, 1.6, C.grafite),
    cx(0, 0.75, 0, 1.2, 0.02, 0.1, C.aco, "metal"),
    cx(-0.25, 0.79, 0.05, 0.48, 2.05, 0.02, C.aco, "metal"), cx(0.25, 0.79, 0.05, 0.48, 2.05, 0.02, C.aco, "metal"),
    cx(0, 0.785, 2.1, 1.1, 0.15, 0.03, C.grafite), cx(0, 0.795, 2.13, 0.3, 0.08, 0.01, C.ecra, "luz"),
    cx(0, 0.785, 2.3, 1.6, 0.12, 0.03, C.azul),
    cx(0.65, 0.79, 1.0, 0.1, 0.3, 0.01, C.aco), es(0.65, 0.795, 1.05, 0.04, 0.04, 0.01, C.luz, "luz"), es(0.65, 0.795, 1.15, 0.04, 0.04, 0.01, C.luz, "luz"),
  ], { forma: "elevador" }),
  M("quadro_eletrico", "Quadro elétrico", "tecnico", 0.8, 0.25, 1.8, "quadro eletrico, quadro, eletricidade, disjuntores, qe, qgbt", [
    cx(0, 0, 0, 0.76, 0.1, 0.2, C.grafite),
    ar(0, 0, 0.1, 0.8, 1.7, 0.23, C.claro),
    cx(0, 0.118, 0.15, 0.74, 1.6, 0.01, C.painel),
    cx(0, 0.12, 1.0, 0.55, 0.08, 0.006, C.grafite), cx(0, 0.12, 1.2, 0.55, 0.08, 0.006, C.grafite), cx(0, 0.12, 1.4, 0.55, 0.08, 0.006, C.grafite),
    cx(0, 0.122, 0.9, 0.6, 0.7, 0.004, C.vidro, "vidro"),
    cx(0, 0.122, 1.65, 0.12, 0.1, 0.004, C.amarelo),
    cx(0.3, 0.122, 0.7, 0.03, 0.08, 0.004, C.grafite),
    es(-0.25, 0.122, 1.68, 0.03, 0.03, 0.004, C.folha, "luz"), es(-0.18, 0.122, 1.68, 0.03, 0.03, 0.004, C.vermelho, "luz"),
  ], { ...PAREDE, forma: "quadro" }),
  M("extintor", "Extintor", "tecnico", 0.3, 0.3, 0.6, "extintor, incendio, fogo, seguranca, emergencia", [
    cx(0, -0.12, 0.2, 0.16, 0.35, 0.03, C.grafite), cx(0, -0.14, 0.56, 0.12, 0.04, 0.02, C.vermelho),
    ci(0, 0.02, 0, 0.2, 0.02, C.grafite),
    ci(0, 0.02, 0.02, 0.18, 0.42, C.vermelho), es(0, 0.02, 0.38, 0.18, 0.12, 0.18, C.vermelho),
    cx(0, 0.112, 0.15, 0.1, 0.14, 0.004, C.branco),
    ci(0, 0.02, 0.48, 0.05, 0.06, C.grafite), cx(0.02, 0.02, 0.53, 0.12, 0.02, 0.03, C.grafite),
    es(0.05, 0.1, 0.44, 0.04, 0.04, 0.02, C.branco),
    cx(-0.06, 0.1, 0.15, 0.03, 0.35, 0.03, C.grafite), cx(-0.06, 0.1, 0.12, 0.04, 0.04, 0.04, C.grafite),
  ], { ...PAREDE, forma: "extintor" }),
  M("ups", "UPS", "tecnico", 0.6, 0.8, 1.2, "ups, no-break, bateria, energia, socorrida", [
    cx(0, 0, 0, 0.56, 0.04, 0.74, C.escuro),
    ar(0, 0, 0.04, 0.6, 1.16, 0.78, C.grafite),
    cx(0, 0.392, 0.1, 0.54, 1.0, 0.01, C.escuro),
    cx(0, 0.397, 0.95, 0.3, 0.12, 0.004, C.ecra, "luz"),
    cx(-0.12, 0.397, 0.75, 0.06, 0.1, 0.004, C.folha, "luz"), cx(-0.04, 0.397, 0.75, 0.06, 0.1, 0.004, C.folha, "luz"),
    cx(0.04, 0.397, 0.75, 0.06, 0.1, 0.004, C.folha, "luz"), cx(0.12, 0.397, 0.75, 0.06, 0.1, 0.004, C.metal),
    es(0.2, 0.397, 0.62, 0.05, 0.05, 0.004, C.azul, "luz"),
    cx(0, 0.397, 0.2, 0.4, 0.3, 0.004, C.escuro),
    cx(-0.18, 0.397, 1.1, 0.08, 0.06, 0.004, C.amarelo),
  ], { forma: "ups" }),
  M("posto_atendimento", "Posto de atendimento", "tecnico", 1.8, 0.6, 1.05, "posto, atendimento, balcao, front desk, rececao, concierge", [
    ar(0, 0.08, 0, 1.8, 0.99, 0.44, C.branco),
    cx(0, 0.295, 0.3, 1.7, 0.1, 0.01, C.azul),
    ar(0, 0.08, 0.99, 1.8, 0.06, 0.44, C.madeira),
    cx(0, -0.22, 0.72, 1.7, 0.04, 0.16, C.madeiraClara),
    ar(-0.4, -0.22, 0.76, 0.44, 0.26, 0.03, C.grafite), cx(-0.4, -0.24, 0.78, 0.4, 0.22, 0.01, C.ecra, "luz"),
    cx(-0.4, -0.27, 0.76, 0.3, 0.02, 0.06, C.branco),
    es(0.4, -0.22, 0.76, 0.08, 0.05, 0.08, C.aco, "metal"), cx(0.6, -0.22, 0.76, 0.2, 0.03, 0.12, C.coral),
  ], { forma: "balcao" }),
  M("equipamento_generico", "Equipamento técnico", "tecnico", 0.6, 0.6, 0.9, "equipamento, tecnico, maquina, aparelho, generico, caixa", [
    cx(0, 0, 0, 0.56, 0.06, 0.54, C.grafite),
    ar(0, 0, 0.06, 0.6, 0.84, 0.58, C.claro),
    cx(0, 0.292, 0.12, 0.5, 0.7, 0.006, C.painel),
    cx(0, 0.296, 0.18, 0.36, 0.2, 0.004, C.grafite),
    cx(0, 0.296, 0.62, 0.22, 0.1, 0.004, C.ecra, "luz"),
    es(-0.15, 0.296, 0.64, 0.03, 0.03, 0.004, C.folha, "luz"), es(0.15, 0.296, 0.64, 0.03, 0.03, 0.004, C.amarelo, "luz"),
    cx(0.15, 0.296, 0.42, 0.08, 0.08, 0.004, C.amarelo),
  ], { forma: "caixa" }),
  M("split_parede", "Ar condicionado de parede", "tecnico", 0.9, 0.25, 2.3, "ar condicionado, split, avac, climatizacao, parede", [
    cx(-0.4, -0.105, 0, 0.06, 1.7, 0.04, C.claro), ci(-0.4, -0.1, 1.7, 0.04, 0.3, C.branco),
    cx(0.3, -0.11, 1.3, 0.06, 0.12, 0.02, C.branco), cx(0.3, -0.098, 1.34, 0.04, 0.05, 0.004, C.ecra, "luz"),
    ar(0, -0.02, 2.0, 0.9, 0.3, 0.2, C.branco),
    cx(0, 0.07, 2.02, 0.8, 0.05, 0.04, C.claro), cx(0, 0.09, 2.03, 0.78, 0.02, 0.04, C.aco),
    es(0.35, 0.082, 2.15, 0.03, 0.03, 0.006, C.ecra, "luz"),
  ], PAREDE),
  M("ac_exterior", "Unidade exterior de AVAC", "tecnico", 0.9, 0.4, 0.75, "ar condicionado, unidade exterior, condensadora, avac, compressor", [
    cx(-0.35, 0, 0, 0.08, 0.08, 0.38, C.grafite), cx(0.35, 0, 0, 0.08, 0.08, 0.38, C.grafite),
    ar(0, 0, 0.08, 0.9, 0.67, 0.38, C.claro),
    es(-0.12, 0.19, 0.18, 0.5, 0.5, 0.01, C.grafite),
    cx(-0.12, 0.195, 0.41, 0.4, 0.04, 0.006, C.aco, "metal"), cx(-0.12, 0.195, 0.25, 0.04, 0.36, 0.006, C.aco, "metal"),
    cx(0.32, 0.192, 0.3, 0.14, 0.2, 0.01, C.aco),
  ]),
  M("chiller", "Chiller", "tecnico", 3.0, 1.2, 1.8, "chiller, agua gelada, avac, climatizacao, cobertura", [
    cx(0, 0, 0, 2.9, 0.1, 1.1, C.grafite),
    ar(0, 0, 0.1, 3.0, 1.4, 1.2, C.claro),
    cx(0, 0.595, 0.3, 2.6, 0.9, 0.01, C.metal), cx(-1.3, 0.595, 0.9, 0.3, 0.4, 0.01, C.azul),
    ci(-1.0, 0, 1.5, 0.7, 0.2, C.grafite), ci(0, 0, 1.5, 0.7, 0.2, C.grafite), ci(1.0, 0, 1.5, 0.7, 0.2, C.grafite),
    ci(-1.0, 0, 1.7, 0.62, 0.02, C.aco, "metal"), ci(0, 0, 1.7, 0.62, 0.02, C.aco, "metal"), ci(1.0, 0, 1.7, 0.62, 0.02, C.aco, "metal"),
    ci(1.3, -0.4, 1.5, 0.12, 0.3, C.azulCeu), ci(1.1, -0.4, 1.5, 0.12, 0.3, C.vermelho),
  ]),
  M("caldeira", "Caldeira mural", "tecnico", 0.5, 0.4, 1.6, "caldeira, aquecimento, gas, agua quente, avac", [
    ci(-0.15, -0.05, 0.55, 0.03, 0.35, C.aco, "metal"), ci(-0.05, -0.05, 0.55, 0.03, 0.35, C.aco, "metal"),
    ci(0.05, -0.05, 0.55, 0.03, 0.35, C.aco, "metal"), ci(0.15, -0.05, 0.55, 0.03, 0.35, C.aco, "metal"),
    ar(0, -0.05, 0.9, 0.45, 0.7, 0.3, C.branco),
    cx(0, 0.105, 1.0, 0.36, 0.12, 0.01, C.claro), cx(-0.05, 0.11, 1.03, 0.14, 0.06, 0.006, C.ecra, "luz"),
    es(0.1, 0.11, 1.05, 0.04, 0.04, 0.006, C.azul), es(0.16, 0.11, 1.05, 0.04, 0.04, 0.006, C.vermelho),
    es(0, 0.105, 1.35, 0.06, 0.1, 0.01, C.laranja, "luz"),
  ], PAREDE),
  M("termoacumulador", "Termoacumulador", "tecnico", 0.5, 0.5, 1.5, "termoacumulador, cilindro, agua quente, esquentador, boiler", [
    ci(0, 0, 0, 0.4, 0.05, C.grafite),
    ci(0, 0, 0.05, 0.48, 1.3, C.branco), es(0, 0, 1.25, 0.48, 0.2, 0.48, C.branco),
    ci(0, 0, 0.9, 0.49, 0.04, C.azulCeu),
    es(0, 0.235, 0.6, 0.08, 0.08, 0.02, C.aco, "metal"), es(0, 0.235, 0.75, 0.03, 0.03, 0.02, C.vermelho, "luz"),
    ci(-0.1, 0, 1.4, 0.04, 0.1, C.azul, "metal"), ci(0.1, 0, 1.4, 0.04, 0.1, C.vermelho, "metal"),
  ]),
  M("bomba", "Grupo de bombagem", "tecnico", 1.0, 0.6, 0.8, "bomba, bombagem, agua, pressurizacao, hidraulica", [
    cx(0, 0, 0, 1.0, 0.08, 0.6, C.grafite),
    ar(-0.25, 0.05, 0.08, 0.3, 0.3, 0.3, C.azul), ar(0.25, 0.05, 0.08, 0.3, 0.3, 0.3, C.azul),
    ci(-0.25, -0.18, 0.08, 0.18, 0.25, C.aco, "metal"), ci(0.25, -0.18, 0.08, 0.18, 0.25, C.aco, "metal"),
    ci(-0.25, -0.18, 0.33, 0.06, 0.22, C.aco, "metal"), ci(0.25, -0.18, 0.33, 0.06, 0.22, C.aco, "metal"),
    cx(0, -0.18, 0.55, 0.9, 0.1, 0.1, C.aco, "metal"),
    es(0.4, -0.18, 0.65, 0.08, 0.08, 0.03, C.branco), ci(-0.4, -0.18, 0.65, 0.12, 0.04, C.vermelho),
    ar(0, 0.15, 0.5, 0.2, 0.25, 0.15, C.claro),
  ]),
  M("gerador", "Gerador", "tecnico", 2.0, 1.0, 1.4, "gerador, energia, emergencia, diesel, grupo gerador", [
    cx(0, 0, 0, 1.9, 0.15, 0.9, C.grafite),
    ar(0, 0, 0.15, 2.0, 1.15, 1.0, C.amarelo),
    cx(-0.6, 0.495, 0.4, 0.6, 0.6, 0.01, C.grafite), cx(0.6, 0.495, 0.4, 0.6, 0.6, 0.01, C.grafite),
    cx(0, 0.495, 0.7, 0.3, 0.3, 0.01, C.grafite), cx(0, 0.498, 0.85, 0.2, 0.1, 0.004, C.ecra, "luz"),
    cx(-0.5, 0, 1.3, 0.06, 0.06, 0.6, C.grafite), cx(0.3, 0, 1.3, 0.06, 0.06, 0.6, C.grafite),
    ci(0.7, -0.25, 1.3, 0.12, 0.1, C.aco, "metal"),
  ]),
  M("bastidor_servidores", "Bastidor de servidores", "tecnico", 0.6, 1.0, 2.0, "servidores, bastidor, rack, datacenter, informatica, rede", [
    ar(0, 0, 0, 0.6, 2.0, 0.98, C.grafite),
    cx(0, 0.492, 0.08, 0.54, 1.84, 0.01, C.escuro),
    cx(-0.1, 0.4985, 0.3, 0.3, 0.02, 0.003, C.ecra, "luz"), cx(-0.1, 0.4985, 0.6, 0.3, 0.02, 0.003, C.folha, "luz"),
    cx(-0.1, 0.4985, 0.9, 0.3, 0.02, 0.003, C.ecra, "luz"), cx(-0.1, 0.4985, 1.2, 0.3, 0.02, 0.003, C.folha, "luz"),
    cx(-0.1, 0.4985, 1.5, 0.3, 0.02, 0.003, C.ecra, "luz"), cx(-0.1, 0.4985, 1.8, 0.3, 0.02, 0.003, C.amarelo, "luz"),
    cx(0.18, 0.4985, 1.0, 0.04, 0.2, 0.003, C.aco, "metal"),
  ]),
  M("router", "Router e Wi-Fi", "tecnico", 0.35, 0.15, 1.7, "router, wifi, internet, rede, access point", [
    cx(0, -0.06, 1.35, 0.34, 0.3, 0.02, C.claro),
    cx(0, 0, 1.38, 0.34, 0.02, 0.14, C.claro),
    ar(0, 0, 1.4, 0.28, 0.05, 0.12, C.branco),
    ci(-0.1, -0.04, 1.45, 0.015, 0.2, C.grafite), ci(0.1, -0.04, 1.45, 0.015, 0.2, C.grafite), ci(0, -0.04, 1.45, 0.015, 0.22, C.grafite),
    cx(-0.06, 0.061, 1.42, 0.02, 0.01, 0.004, C.folha, "luz"), cx(0, 0.061, 1.42, 0.02, 0.01, 0.004, C.folha, "luz"), cx(0.06, 0.061, 1.42, 0.02, 0.01, 0.004, C.ecra, "luz"),
  ], PAREDE),
  M("central_incendio", "Central de incêndio", "tecnico", 0.5, 0.15, 1.7, "central de incendio, deteccao, alarme, incendio, seguranca", [
    cx(0, -0.07, 1.05, 0.5, 0.65, 0.01, C.claro),
    ar(0, -0.01, 1.1, 0.5, 0.55, 0.12, C.vermelho),
    cx(0, 0.052, 1.42, 0.3, 0.1, 0.006, C.ecra, "luz"),
    es(-0.15, 0.052, 1.3, 0.03, 0.03, 0.006, C.folha, "luz"), es(-0.08, 0.052, 1.3, 0.03, 0.03, 0.006, C.amarelo, "luz"), es(-0.01, 0.052, 1.3, 0.03, 0.03, 0.006, C.luz, "luz"),
    cx(0.1, 0.052, 1.2, 0.2, 0.1, 0.006, C.claro), cx(-0.17, 0.052, 1.18, 0.04, 0.06, 0.006, C.amarelo),
  ], PAREDE),
  M("boca_incendio", "Boca de incêndio (carretel)", "tecnico", 0.75, 0.3, 1.6, "boca de incendio, carretel, ria, mangueira, incendio", [
    ar(0, -0.01, 0.8, 0.75, 0.75, 0.28, C.vermelho),
    es(0, 0.11, 0.9, 0.5, 0.5, 0.04, C.vermelhoEscuro), es(0, 0.125, 0.95, 0.4, 0.4, 0.02, C.amarelo), es(0, 0.13, 1.1, 0.08, 0.08, 0.01, C.aco, "metal"),
    cx(0, 0.135, 0.86, 0.65, 0.63, 0.01, C.vidro, "vidro"), cx(0.3, 0.142, 1.2, 0.04, 0.08, 0.01, C.grafite),
    cx(0, -0.13, 1.55, 0.25, 0.05, 0.02, C.branco),
  ], PAREDE),
  M("detetor_fumo", "Detetor de fumo", "tecnico", 0.15, 0.15, 2.6, "detetor de fumo, detetor, incendio, alarme, teto", [
    ci(0, 0, 2.55, 0.14, 0.05, C.branco), ci(0, 0, 2.54, 0.15, 0.01, C.claro),
    ci(0, 0, 2.52, 0.12, 0.03, C.branco), ci(0, 0, 2.51, 0.06, 0.01, C.claro),
    es(0.03, 0.03, 2.51, 0.02, 0.01, 0.02, C.vermelho, "luz"),
  ]),
  M("camara", "Câmara de vigilância", "tecnico", 0.25, 0.35, 2.5, "camara, vigilancia, cctv, seguranca, video", [
    cx(0, -0.165, 2.2, 0.12, 0.2, 0.02, C.branco), cx(0, -0.08, 2.3, 0.04, 0.04, 0.17, C.branco),
    ar(0, 0.04, 2.25, 0.14, 0.12, 0.26, C.branco), cx(0, 0.04, 2.37, 0.18, 0.02, 0.26, C.claro),
    es(0, 0.165, 2.27, 0.08, 0.08, 0.02, C.grafite), es(0.05, 0.165, 2.33, 0.02, 0.02, 0.01, C.vermelho, "luz"),
  ], PAREDE),
  M("painel_solar", "Painel solar", "tecnico", 1.1, 1.8, 0.9, "painel solar, fotovoltaico, energia, solar, cobertura", [
    cx(-0.5, 0.8, 0, 0.05, 0.3, 0.05, C.aco, "metal"), cx(0.5, 0.8, 0, 0.05, 0.3, 0.05, C.aco, "metal"),
    cx(-0.5, -0.8, 0, 0.05, 0.84, 0.05, C.aco, "metal"), cx(0.5, -0.8, 0, 0.05, 0.84, 0.05, C.aco, "metal"),
    cx(0, 0.63, 0.3, 1.06, 0.04, 0.42, C.marinho, "metal"), cx(0, 0.21, 0.48, 1.06, 0.04, 0.42, C.marinho, "metal"),
    cx(0, -0.21, 0.66, 1.06, 0.04, 0.42, C.marinho, "metal"), cx(0, -0.63, 0.84, 1.06, 0.04, 0.42, C.marinho, "metal"),
    cx(0, 0.63, 0.34, 1.0, 0.005, 0.02, C.azulCeu), cx(0, 0.21, 0.52, 1.0, 0.005, 0.02, C.azulCeu),
    cx(0, -0.21, 0.7, 1.0, 0.005, 0.02, C.azulCeu), cx(0, -0.63, 0.88, 1.0, 0.005, 0.02, C.azulCeu),
  ]),
  M("posto_carregamento", "Posto de carregamento elétrico", "tecnico", 0.45, 0.35, 1.5, "carregador, carregamento, veiculo eletrico, tomada, posto, ev", [
    cx(0, 0, 0, 0.4, 0.08, 0.3, C.grafite),
    ar(0, 0, 0.08, 0.3, 1.4, 0.22, C.branco),
    cx(0, 0.112, 0.3, 0.26, 1.0, 0.01, C.folha), cx(0, 0.118, 1.1, 0.2, 0.14, 0.006, C.ecra, "luz"),
    ar(0, 0.13, 0.8, 0.12, 0.12, 0.06, C.grafite),
    es(0.18, 0, 0.6, 0.08, 0.4, 0.2, C.grafite),
    cx(0, 0, 1.48, 0.3, 0.02, 0.22, C.folha, "luz"),
  ]),
  M("desfibrilhador", "Desfibrilhador (DAE)", "tecnico", 0.45, 0.2, 1.6, "desfibrilhador, dae, emergencia, primeiros socorros, saude", [
    ar(0, -0.01, 1.0, 0.42, 0.5, 0.18, C.folha),
    ar(0, 0.02, 1.08, 0.26, 0.3, 0.1, C.amarelo),
    cx(0, 0.085, 1.05, 0.34, 0.4, 0.01, C.vidro, "vidro"),
    es(0.17, 0.06, 1.46, 0.04, 0.04, 0.04, C.vermelho, "luz"),
    cx(0, -0.08, 1.52, 0.3, 0.08, 0.02, C.folha), es(0, -0.068, 1.54, 0.06, 0.05, 0.004, C.branco),
  ], PAREDE),
  M("sinal_saida", "Sinal de saída", "tecnico", 0.4, 0.1, 2.4, "saida, sinal, emergencia, evacuacao, luz", [
    cx(-0.12, -0.03, 2.33, 0.02, 0.07, 0.02, C.aco, "metal"), cx(0.12, -0.03, 2.33, 0.02, 0.07, 0.02, C.aco, "metal"),
    ar(0, 0, 2.15, 0.38, 0.18, 0.06, C.branco),
    cx(0, 0.032, 2.17, 0.34, 0.14, 0.006, C.folha, "luz"),
    cx(0.05, 0.036, 2.22, 0.12, 0.03, 0.004, C.branco), es(-0.08, 0.036, 2.2, 0.04, 0.08, 0.004, C.branco),
  ], PAREDE),

  // 18/12 (noite): o resto do que a BM24 mantém num edifício, desenhado por nós (sem ficheiro)
  M("uta", "Unidade de tratamento de ar (UTA)", "tecnico", 2.4, 1.0, 1.5, "uta, tratamento de ar, ventilacao, avac, ar novo, cobertura", [
    cx(0, 0, 0, 2.3, 0.1, 0.9, C.grafite),
    ar(0, 0, 0.1, 2.4, 1.1, 0.96, C.painel),
    cx(-0.8, 0.485, 0.2, 0.7, 0.9, 0.01, C.aco, "metal"), cx(0, 0.485, 0.2, 0.7, 0.9, 0.01, C.aco, "metal"), cx(0.8, 0.485, 0.2, 0.7, 0.9, 0.01, C.aco, "metal"),
    cx(-0.5, 0.493, 0.6, 0.04, 0.12, 0.006, C.grafite), cx(0.3, 0.493, 0.6, 0.04, 0.12, 0.006, C.grafite), cx(1.1, 0.493, 0.6, 0.04, 0.12, 0.006, C.grafite),
    cx(0.8, 0.493, 0.95, 0.25, 0.1, 0.006, C.ecra, "luz"),
    ci(-0.7, 0, 1.2, 0.5, 0.3, C.aco, "metal"), ci(0.7, 0, 1.2, 0.5, 0.3, C.aco, "metal"),
  ]),
  M("ventilador_cobertura", "Ventilador de extração", "tecnico", 0.8, 0.8, 0.7, "ventilador, extracao, extrator, exaustao, cobertura, ventilacao", [
    cx(0, 0, 0, 0.8, 0.15, 0.8, C.grafite),
    ci(0, 0, 0.15, 0.6, 0.3, C.aco, "metal"),
    ci(0, 0, 0.45, 0.76, 0.05, C.grafite),
    es(0, 0, 0.5, 0.7, 0.2, 0.7, C.painel),
  ]),
  M("deposito_agua", "Depósito de água", "tecnico", 1.4, 1.4, 1.9, "deposito, agua, reservatorio, cisterna, tanque", [
    ci(0, 0, 0, 1.2, 0.1, C.grafite),
    ci(0, 0, 0.1, 1.36, 1.5, C.azulCeu), es(0, 0, 1.4, 1.36, 0.4, 1.36, C.azulCeu),
    ci(0, 0, 0.55, 1.4, 0.06, C.azul), ci(0, 0, 1.15, 1.4, 0.06, C.azul),
    ci(0, 0, 1.78, 0.4, 0.08, C.grafite),
    ci(0.5, 0.45, 0.15, 0.1, 0.25, C.aco, "metal"),
  ]),
  M("posto_transformacao", "Posto de transformação", "tecnico", 2.2, 1.4, 2.1, "posto de transformacao, pt, transformador, media tensao, energia, eletricidade", [
    cx(0, 0, 0, 2.2, 0.15, 1.4, C.pedra),
    ar(0, 0, 0.15, 2.1, 1.8, 1.3, C.claro),
    cx(0, 0, 1.95, 2.2, 0.1, 1.4, C.grafite),
    cx(-0.5, 0.655, 0.25, 0.8, 1.5, 0.01, C.metal), cx(0.5, 0.655, 0.25, 0.8, 1.5, 0.01, C.metal),
    cx(-0.5, 0.663, 1.3, 0.5, 0.25, 0.006, C.grafite), cx(0.5, 0.663, 1.3, 0.5, 0.25, 0.006, C.grafite),
    cx(0, 0.655, 1.0, 0.16, 0.16, 0.01, C.amarelo),
  ]),
  M("cancela", "Cancela de estacionamento", "tecnico", 3.2, 0.4, 1.15, "cancela, barreira, estacionamento, parque, garagem, acesso, entrada", [
    ar(-1.4, 0, 0, 0.4, 1.05, 0.4, C.amarelo), cx(-1.4, 0, 1.05, 0.4, 0.05, 0.4, C.grafite),
    cx(0.2, 0, 0.85, 2.8, 0.1, 0.06, C.branco),
    cx(-0.5, 0, 0.848, 0.3, 0.104, 0.064, C.vermelho), cx(0.3, 0, 0.848, 0.3, 0.104, 0.064, C.vermelho), cx(1.1, 0, 0.848, 0.3, 0.104, 0.064, C.vermelho),
    es(-1.4, 0.196, 0.7, 0.1, 0.1, 0.008, C.folha, "luz"),
    ci(1.5, 0, 0, 0.08, 0.85, C.grafite),
  ]),
  M("porta_automatica", "Porta automática", "tecnico", 2.0, 0.2, 2.3, "porta automatica, porta de correr, entrada, vidro, sensor", [
    cx(0, 0, 2.1, 2.0, 0.2, 0.2, C.grafite),
    cx(-0.97, 0, 0, 0.06, 2.1, 0.12, C.aco, "metal"), cx(0.97, 0, 0, 0.06, 2.1, 0.12, C.aco, "metal"),
    cx(-0.47, 0, 0, 0.9, 2.1, 0.03, C.vidro, "vidro"), cx(0.47, 0, 0, 0.9, 2.1, 0.03, C.vidro, "vidro"),
    cx(-0.03, 0, 0, 0.04, 2.1, 0.05, C.aco, "metal"), cx(0.03, 0, 0, 0.04, 2.1, 0.05, C.aco, "metal"),
    es(0, 0.097, 2.18, 0.1, 0.05, 0.006, C.ecra, "luz"),
  ]),
  M("portao_garagem", "Portão de garagem", "tecnico", 2.8, 0.25, 2.4, "portao, garagem, seccionado, automatismo, entrada, estacionamento", [
    cx(-1.34, 0, 0, 0.12, 2.2, 0.2, C.grafite), cx(1.34, 0, 0, 0.12, 2.2, 0.2, C.grafite),
    cx(0, 0, 2.2, 2.8, 0.2, 0.25, C.grafite),
    cx(0, 0, 0, 2.56, 0.54, 0.06, C.painel), cx(0, 0, 0.55, 2.56, 0.54, 0.06, C.painel),
    cx(0, 0, 1.1, 2.56, 0.54, 0.06, C.painel), cx(0, 0, 1.65, 2.56, 0.54, 0.06, C.painel),
    cx(0, 0.032, 1.77, 1.6, 0.3, 0.006, C.vidro, "vidro"),
    es(1.34, 0.105, 2.05, 0.08, 0.08, 0.01, C.laranja, "luz"),
  ]),
  M("luz_emergencia", "Luz de emergência", "tecnico", 0.35, 0.1, 2.35, "luz de emergencia, iluminacao de emergencia, bloco autonomo, emergencia, seguranca", [
    ar(0, 0, 2.2, 0.35, 0.12, 0.08, C.branco),
    cx(0, 0.042, 2.22, 0.3, 0.07, 0.006, C.luz, "luz"),
    es(0.15, 0.042, 2.295, 0.02, 0.02, 0.006, C.folha, "luz"),
  ], PAREDE),
  M("sprinkler", "Sprinkler", "tecnico", 0.15, 0.15, 2.6, "sprinkler, aspersor, incendio, extincao automatica, teto", [
    ci(0, 0, 2.56, 0.12, 0.04, C.aco, "metal"),
    ci(0, 0, 2.47, 0.03, 0.09, C.aco, "metal"),
    es(0, 0, 2.49, 0.035, 0.05, 0.035, C.vermelho),
    ci(0, 0, 2.455, 0.1, 0.012, C.aco, "metal"),
  ]),
  M("luminaria", "Luminária de teto", "tecnico", 1.2, 0.3, 2.6, "luminaria, iluminacao, luz, led, teto, lampada", [
    cx(0, 0, 2.54, 1.2, 0.06, 0.3, C.branco),
    cx(0, 0, 2.525, 1.12, 0.02, 0.22, C.luz, "luz"),
  ]),
  M("contador", "Contador (água, luz ou gás)", "tecnico", 0.4, 0.2, 1.6, "contador, agua, luz, gas, eletricidade, leitura, consumo", [
    ar(0, -0.01, 1.05, 0.4, 0.5, 0.18, C.claro),
    cx(0, 0.082, 1.35, 0.24, 0.1, 0.006, C.ecra, "luz"),
    es(0, 0.082, 1.12, 0.14, 0.14, 0.006, C.aco, "metal"),
    ci(-0.1, -0.02, 0.85, 0.04, 0.2, C.aco, "metal"), ci(0.1, -0.02, 0.85, 0.04, 0.2, C.aco, "metal"),
  ], PAREDE),
  M("leitor_acessos", "Leitor de acessos e intercomunicador", "tecnico", 0.2, 0.08, 1.55, "controlo de acessos, leitor, cartao, intercomunicador, videoporteiro, campainha, porta", [
    ar(0, 0, 1.25, 0.16, 0.28, 0.06, C.grafite),
    cx(0, 0.032, 1.42, 0.1, 0.07, 0.004, C.ecra, "luz"),
    es(0, 0.032, 1.3, 0.05, 0.05, 0.004, C.aco, "metal"),
    es(0.05, 0.032, 1.505, 0.015, 0.015, 0.004, C.folha, "luz"),
  ], PAREDE),
  M("sirene_alarme", "Sirene de alarme", "tecnico", 0.3, 0.15, 2.5, "sirene, alarme, intrusao, incendio, seguranca, aviso", [
    ar(0, -0.01, 2.2, 0.3, 0.22, 0.12, C.vermelho),
    es(0, 0.052, 2.24, 0.14, 0.14, 0.02, C.branco),
    es(0, -0.01, 2.4, 0.12, 0.1, 0.1, C.laranja, "luz"),
  ], PAREDE),
  M("botao_alarme", "Botão de alarme de incêndio", "tecnico", 0.15, 0.08, 1.5, "botao de alarme, botoneira, incendio, alarme manual, emergencia", [
    ar(0, 0, 1.35, 0.13, 0.13, 0.05, C.vermelho),
    cx(0, 0.027, 1.38, 0.08, 0.07, 0.004, C.branco),
    es(0, 0.031, 1.4, 0.03, 0.03, 0.004, C.grafite),
  ], PAREDE),
  M("primeiros_socorros", "Caixa de primeiros socorros", "tecnico", 0.4, 0.15, 1.65, "primeiros socorros, farmacia, caixa, emergencia, saude, curativos", [
    ar(0, 0, 1.3, 0.4, 0.32, 0.14, C.branco),
    cx(0, 0.072, 1.435, 0.16, 0.05, 0.004, C.folha), cx(0, 0.0725, 1.38, 0.05, 0.16, 0.004, C.folha),
  ], PAREDE),
  M("hidrante", "Hidrante exterior", "tecnico", 0.4, 0.4, 0.9, "hidrante, marco de incendio, exterior, bombeiros, agua, incendio", [
    ci(0, 0, 0, 0.3, 0.06, C.grafite),
    ci(0, 0, 0.06, 0.2, 0.6, C.vermelho), es(0, 0, 0.56, 0.24, 0.24, 0.24, C.vermelho),
    ci(0, 0, 0.79, 0.08, 0.06, C.aco, "metal"),
    cx(0.13, 0, 0.4, 0.1, 0.1, 0.1, C.vermelhoEscuro), cx(-0.13, 0, 0.4, 0.1, 0.1, 0.1, C.vermelhoEscuro), cx(0, 0.13, 0.4, 0.1, 0.1, 0.1, C.aco, "metal"),
  ]),

  // ============================================================ decoração
  M("planta", "Planta", "decoracao", 0.5, 0.5, 1.3, "planta, vaso, verde, decoracao, interior", [
    ci(0, 0, 0, 0.36, 0.34, C.barro), ci(0, 0, 0.32, 0.4, 0.05, C.barro), ci(0, 0, 0.36, 0.32, 0.02, C.tronco),
    ci(0, 0, 0.36, 0.05, 0.4, C.tronco),
    es(0, 0, 0.55, 0.46, 0.45, 0.46, C.folha), es(-0.1, 0.06, 0.85, 0.3, 0.3, 0.3, C.folhaEscura),
    es(0.1, -0.06, 0.9, 0.28, 0.3, 0.28, C.folha), es(0, 0, 1.05, 0.26, 0.25, 0.26, C.folhaEscura),
  ]),
  M("planta_pequena", "Planta pequena", "decoracao", 0.3, 0.3, 0.55, "planta, pequena, vaso, flor, decoracao", [
    ci(0, 0, 0, 0.22, 0.2, C.branco), ci(0, 0, 0.18, 0.24, 0.03, C.menta), ci(0, 0, 0.2, 0.2, 0.01, C.tronco),
    es(0, 0, 0.2, 0.28, 0.22, 0.28, C.folha), es(-0.05, 0.03, 0.33, 0.16, 0.16, 0.16, C.folhaEscura),
    es(0.05, -0.03, 0.36, 0.14, 0.15, 0.14, C.folha), es(0.02, 0.05, 0.45, 0.07, 0.07, 0.07, C.rosa),
  ]),
  M("palmeira", "Palmeira de interior", "decoracao", 0.8, 0.8, 2.0, "palmeira, planta grande, vaso, verde, decoracao", [
    ci(0, 0, 0, 0.45, 0.45, C.branco), ci(0, 0, 0.38, 0.47, 0.04, C.grafite),
    ci(0, 0, 0.45, 0.08, 1.1, C.tronco),
    es(0, 0, 1.4, 0.8, 0.2, 0.3, C.folha), es(0, 0, 1.45, 0.3, 0.2, 0.8, C.folhaEscura),
    rod(es(0, 0, 1.5, 0.7, 0.15, 0.25, C.folha), 45), rod(es(0, 0, 1.52, 0.7, 0.15, 0.25, C.folhaEscura), -45),
    es(0, 0, 1.6, 0.6, 0.3, 0.6, C.folha), es(0, 0, 1.8, 0.3, 0.2, 0.3, C.folhaEscura),
  ]),
  M("cato", "Cato", "decoracao", 0.35, 0.35, 0.9, "cato, cacto, planta, vaso, deserto, decoracao", [
    ci(0, 0, 0, 0.3, 0.25, C.barro), ci(0, 0, 0.24, 0.26, 0.01, C.creme),
    ci(0, 0, 0.25, 0.14, 0.5, C.verde), es(0, 0, 0.68, 0.14, 0.14, 0.14, C.verde),
    es(0.07, 0, 0.45, 0.1, 0.06, 0.06, C.verde), ci(0.12, 0, 0.45, 0.07, 0.2, C.verde), es(0.12, 0, 0.62, 0.07, 0.07, 0.07, C.verde),
    ci(-0.1, 0, 0.55, 0.07, 0.15, C.verde), es(-0.1, 0, 0.67, 0.07, 0.07, 0.07, C.verde),
    es(0, 0, 0.8, 0.08, 0.06, 0.08, C.rosa),
  ]),
  M("vaso_flores", "Floreira", "decoracao", 0.6, 0.3, 0.6, "floreira, flores, vaso, jardineira, decoracao", [
    ar(0, 0, 0, 0.6, 0.3, 0.3, C.branco), cx(0, 0, 0.29, 0.56, 0.01, 0.26, C.tronco),
    es(0, 0, 0.25, 0.58, 0.2, 0.28, C.folha),
    es(-0.2, 0.05, 0.4, 0.1, 0.1, 0.1, C.rosa), es(-0.08, -0.05, 0.4, 0.1, 0.1, 0.1, C.amarelo), es(0.05, 0.04, 0.4, 0.1, 0.1, 0.1, C.coral),
    es(0.18, -0.04, 0.4, 0.1, 0.1, 0.1, C.lilas), es(0.24, 0.06, 0.38, 0.1, 0.1, 0.08, C.branco),
  ]),
  M("quadro_parede", "Quadro (paisagem)", "decoracao", 0.9, 0.06, 1.9, "quadro, pintura, paisagem, arte, parede, decoracao", [
    cx(0, 0, 1.2, 0.9, 0.65, 0.04, C.madeiraEscura),
    cx(0, 0.024, 1.25, 0.8, 0.55, 0.006, C.azulCeu),
    es(-0.15, 0.026, 1.25, 0.5, 0.25, 0.004, C.folha), es(0.2, 0.026, 1.25, 0.5, 0.2, 0.004, C.folhaEscura),
    es(0.25, 0.026, 1.6, 0.12, 0.12, 0.004, C.amarelo), es(-0.2, 0.026, 1.62, 0.2, 0.08, 0.004, C.branco),
    cx(0, 0, 1.87, 0.3, 0.03, 0.06, C.grafite),
  ], PAREDE),
  M("quadro_abstrato", "Quadro abstrato", "decoracao", 0.7, 0.05, 1.8, "quadro, abstrato, arte, pintura, parede, decoracao", [
    cx(0, 0, 1.0, 0.7, 0.8, 0.03, C.branco), cx(0, 0.016, 1.04, 0.62, 0.72, 0.004, C.creme),
    es(-0.12, 0.02, 1.4, 0.3, 0.3, 0.004, C.coral), cx(0.12, 0.02, 1.1, 0.2, 0.4, 0.004, C.azul),
    es(0.1, 0.02, 1.5, 0.15, 0.15, 0.004, C.amarelo), cx(-0.15, 0.02, 1.12, 0.25, 0.06, 0.004, C.marinho),
  ], PAREDE),
  M("candeeiro_pe", "Candeeiro de pé", "decoracao", 0.45, 0.45, 1.65, "candeeiro, luz, iluminacao, lampada, pe", [
    ci(0, 0, 0, 0.32, 0.04, C.grafite), ci(0, 0, 0.04, 0.12, 0.03, C.aco, "metal"),
    ci(0, 0, 0.04, 0.03, 1.3, C.aco, "metal"), es(0.02, 0, 0.7, 0.04, 0.06, 0.04, C.grafite),
    ci(0, 0, 1.3, 0.42, 0.32, C.luz, "luz"), ci(0, 0, 1.62, 0.2, 0.02, C.creme),
  ]),
  M("candeeiro_arco", "Candeeiro de arco", "decoracao", 1.4, 0.4, 2.0, "candeeiro, arco, luz, iluminacao, sala", [
    cx(-0.55, 0, 0, 0.3, 0.06, 0.3, C.branco),
    ci(-0.55, 0, 0.06, 0.04, 1.82, C.aco, "metal"),
    cx(-0.02, 0, 1.84, 1.06, 0.04, 0.04, C.aco, "metal"),
    ci(0.5, 0, 1.72, 0.03, 0.12, C.aco, "metal"),
    es(0.5, 0, 1.48, 0.4, 0.28, 0.4, C.luz, "luz"), es(0.5, 0, 1.46, 0.12, 0.08, 0.12, C.branco, "luz"),
  ]),
  M("relogio", "Relógio de parede", "decoracao", 0.4, 0.06, 2.0, "relogio, horas, parede, decoracao", [
    es(0, 0, 1.6, 0.4, 0.4, 0.04, C.marinho),
    es(0, 0.022, 1.63, 0.34, 0.34, 0.006, C.branco),
    cx(0, 0.026, 1.91, 0.02, 0.03, 0.003, C.grafite), cx(0, 0.026, 1.66, 0.02, 0.03, 0.003, C.grafite),
    cx(0.14, 0.026, 1.79, 0.03, 0.02, 0.003, C.grafite), cx(-0.14, 0.026, 1.79, 0.03, 0.02, 0.003, C.grafite),
    cx(0, 0.027, 1.79, 0.02, 0.1, 0.004, C.grafite), cx(0.04, 0.027, 1.79, 0.08, 0.02, 0.004, C.grafite),
    es(0, 0.028, 1.785, 0.03, 0.03, 0.004, C.coral),
  ], PAREDE),
  M("espelho", "Espelho", "decoracao", 0.7, 0.05, 1.9, "espelho, parede, wc, entrada, decoracao", [
    ar(0, 0, 0.8, 0.7, 1.1, 0.03, C.madeira),
    cx(0, 0.017, 0.86, 0.6, 0.98, 0.004, C.vidro, "metal"),
    cx(0, 0, 0.76, 0.5, 0.03, 0.05, C.madeiraClara),
    es(-0.2, 0, 1.82, 0.06, 0.06, 0.04, C.luz, "luz"), es(0, 0, 1.82, 0.06, 0.06, 0.04, C.luz, "luz"), es(0.2, 0, 1.82, 0.06, 0.06, 0.04, C.luz, "luz"),
  ], PAREDE),
  M("aquario", "Aquário", "decoracao", 1.0, 0.4, 1.3, "aquario, peixes, agua, decoracao, espera", [
    ar(0, 0, 0, 1.0, 0.75, 0.4, C.marinho),
    cx(0, 0, 0.75, 0.94, 0.05, 0.34, C.creme),
    es(-0.3, -0.08, 0.8, 0.1, 0.35, 0.06, C.folha), es(0.32, 0.06, 0.8, 0.08, 0.3, 0.06, C.folhaEscura), es(0.1, -0.05, 0.8, 0.18, 0.1, 0.12, C.pedra),
    es(0, 0.05, 1.0, 0.1, 0.05, 0.03, C.laranja), es(0.15, -0.05, 1.08, 0.08, 0.04, 0.03, C.amarelo), es(-0.15, 0, 0.95, 0.08, 0.04, 0.03, C.coral),
    cx(0, 0, 0.75, 0.96, 0.5, 0.36, C.agua, "vidro"),
    cx(0, 0, 1.25, 1.0, 0.05, 0.4, C.grafite),
  ]),
  M("escultura", "Escultura", "decoracao", 0.5, 0.5, 1.5, "escultura, arte, estatua, pedestal, decoracao", [
    cx(0, 0, 0, 0.44, 0.04, 0.44, C.grafite),
    ar(0, 0, 0.04, 0.4, 0.86, 0.4, C.branco), cx(0, 0.202, 0.6, 0.16, 0.06, 0.004, C.aco, "metal"),
    rod(ar(0, 0, 0.9, 0.25, 0.25, 0.25, C.coral), 45),
    es(0, 0, 1.15, 0.25, 0.25, 0.25, C.amarelo), es(0, 0, 1.4, 0.1, 0.1, 0.1, C.azul),
  ]),
  M("jardim_vertical", "Jardim vertical", "decoracao", 1.2, 0.2, 2.0, "jardim vertical, parede verde, plantas, verde, decoracao", [
    cx(0, 0, 0, 1.2, 0.2, 0.2, C.grafite),
    cx(0, -0.08, 0.2, 1.2, 1.8, 0.04, C.madeiraEscura),
    ...[0.3, 0.7, 1.1, 1.5].flatMap((y, j) => [-0.4, 0, 0.4].map((x, i) => es(x, 0, y, 0.35, 0.3, 0.18, (i + j) % 2 ? C.folha : C.folhaEscura))),
  ], PAREDE),
  M("placa_empresa", "Placa com logótipo", "decoracao", 1.2, 0.06, 2.0, "placa, logotipo, logo, marca, empresa, rececao, parede", [
    ar(0, 0, 1.2, 1.2, 0.6, 0.04, C.marinho),
    cx(-0.3, 0.024, 1.42, 0.1, 0.18, 0.008, C.branco), cx(-0.1, 0.024, 1.42, 0.1, 0.18, 0.008, C.branco), cx(0.1, 0.024, 1.42, 0.1, 0.18, 0.008, C.branco),
    cx(0.3, 0.024, 1.42, 0.1, 0.18, 0.008, C.azul), cx(0, 0.024, 1.32, 0.8, 0.03, 0.008, C.amarelo),
    es(-0.4, 0, 1.85, 0.08, 0.06, 0.04, C.luz, "luz"), es(0.4, 0, 1.85, 0.08, 0.06, 0.04, C.luz, "luz"),
  ], PAREDE),
  M("prateleira_parede", "Prateleira de parede", "decoracao", 1.0, 0.25, 1.8, "prateleira, parede, livros, decoracao, arrumacao", [
    cx(-0.4, -0.1, 1.1, 0.03, 0.1, 0.05, C.grafite), cx(0.4, -0.1, 1.1, 0.03, 0.1, 0.05, C.grafite),
    cx(-0.4, -0.1, 1.5, 0.03, 0.1, 0.05, C.grafite), cx(0.4, -0.1, 1.5, 0.03, 0.1, 0.05, C.grafite),
    cx(0, 0, 1.2, 1.0, 0.03, 0.25, C.madeiraClara), cx(0, 0, 1.6, 1.0, 0.03, 0.25, C.madeiraClara),
    cx(-0.35, 0, 1.23, 0.05, 0.25, 0.18, C.azul), cx(-0.29, 0, 1.23, 0.05, 0.22, 0.18, C.coral), cx(-0.23, 0, 1.23, 0.05, 0.24, 0.18, C.amarelo),
    ci(0.3, 0, 1.23, 0.12, 0.1, C.branco), es(0.3, 0, 1.3, 0.18, 0.16, 0.18, C.folha),
    cx(0, -0.02, 1.63, 0.2, 0.16, 0.02, C.amarelo), ci(-0.3, 0, 1.63, 0.1, 0.15, C.lilas),
  ], PAREDE),
  M("tapete_entrada", "Tapete de entrada", "decoracao", 1.2, 0.8, 0.02, "tapete, entrada, capacho, porta, limpar pes", [
    cx(0, 0, 0, 1.2, 0.012, 0.8, C.grafite),
    cx(0, 0, 0.012, 1.1, 0.004, 0.7, C.marinho),
    cx(0, -0.2, 0.016, 1.0, 0.003, 0.06, C.azul), cx(0, 0, 0.016, 1.0, 0.003, 0.06, C.azul), cx(0, 0.2, 0.016, 1.0, 0.003, 0.06, C.azul),
    cx(0, 0, 0.019, 0.3, 0.001, 0.1, C.amarelo),
  ], TAPETE),
  M("vaso_decorativo", "Vaso decorativo", "decoracao", 0.4, 0.4, 1.0, "vaso, jarra, flores, ramos, decoracao", [
    es(0, 0, 0, 0.36, 0.55, 0.36, C.coral), es(0, 0, 0.2, 0.37, 0.05, 0.37, C.amarelo),
    ci(0, 0, 0.5, 0.14, 0.15, C.coral), ci(0, 0, 0.63, 0.18, 0.03, C.coral),
    ci(-0.03, 0, 0.6, 0.015, 0.3, C.tronco), ci(0.04, 0.02, 0.6, 0.015, 0.35, C.tronco),
    es(-0.03, 0, 0.88, 0.1, 0.1, 0.1, C.branco), es(0.05, 0.02, 0.92, 0.08, 0.08, 0.08, C.rosa),
  ]),

  // ============================================================ exterior
  M("estacionamento", "Lugar de estacionamento", "exterior", 2.5, 5.0, 0.03, "estacionamento, lugar, parque, carro, garagem", [
    cx(0, 0, 0, 2.5, 0.015, 5.0, C.asfalto),
    cx(-1.2, 0, 0.015, 0.1, 0.01, 5.0, C.branco), cx(1.2, 0, 0.015, 0.1, 0.01, 5.0, C.branco),
    cx(0, -2.45, 0.015, 2.3, 0.01, 0.1, C.branco),
    cx(0, -2.2, 0.015, 1.4, 0.012, 0.15, C.amarelo),
    cx(0, 1.8, 0.015, 0.4, 0.01, 0.6, C.branco),
  ], TAPETE),
  M("estacionamento_acessivel", "Lugar para mobilidade reduzida", "exterior", 3.5, 5.0, 0.03, "estacionamento, deficientes, mobilidade reduzida, acessivel, lugar", [
    cx(0, 0, 0, 3.5, 0.015, 5.0, C.asfalto),
    cx(-1.7, 0, 0.015, 0.1, 0.01, 5.0, C.branco), cx(1.7, 0, 0.015, 0.1, 0.01, 5.0, C.branco),
    cx(-0.45, 0, 0.015, 2.4, 0.008, 4.9, C.azul), cx(-0.45, 0, 0.023, 0.6, 0.006, 0.6, C.branco),
    cx(1.15, -1, 0.015, 0.9, 0.01, 0.12, C.branco), cx(1.15, 0, 0.015, 0.9, 0.01, 0.12, C.branco), cx(1.15, 1, 0.015, 0.9, 0.01, 0.12, C.branco),
  ], TAPETE),
  M("passadeira", "Passadeira", "exterior", 3.0, 4.0, 0.02, "passadeira, zebra, peoes, travessia, estrada", [
    cx(0, 0, 0, 3.0, 0.01, 4.0, C.asfalto),
    cx(0, -1.6, 0.01, 3.0, 0.008, 0.4, C.branco), cx(0, -0.8, 0.01, 3.0, 0.008, 0.4, C.branco), cx(0, 0, 0.01, 3.0, 0.008, 0.4, C.branco),
    cx(0, 0.8, 0.01, 3.0, 0.008, 0.4, C.branco), cx(0, 1.6, 0.01, 3.0, 0.008, 0.4, C.branco),
  ], TAPETE),
  M("carro", "Carro", "exterior", 1.8, 4.2, 1.45, "carro, automovel, viatura, azul, estacionamento", carroDe(C.azul)),
  M("carro_vermelho", "Carro vermelho", "exterior", 1.8, 4.2, 1.45, "carro, automovel, viatura, vermelho", carroDe(C.coral)),
  M("carro_branco", "Carro branco", "exterior", 1.8, 4.2, 1.45, "carro, automovel, viatura, branco", carroDe(C.claro)),
  M("carro_amarelo", "Carro amarelo", "exterior", 1.8, 4.2, 1.45, "carro, automovel, viatura, amarelo, taxi", carroDe(C.amarelo)),
  M("carrinha", "Carrinha", "exterior", 2.0, 5.2, 2.3, "carrinha, furgao, viatura, servico, tecnico, equipa", [
    ar(0.9, 1.9, 0, 0.2, 0.6, 0.7, C.borracha), ar(-0.9, 1.9, 0, 0.2, 0.6, 0.7, C.borracha),
    ar(0.9, -1.8, 0, 0.2, 0.6, 0.7, C.borracha), ar(-0.9, -1.8, 0, 0.2, 0.6, 0.7, C.borracha),
    ar(0, -0.5, 0.3, 2.0, 1.95, 4.2, C.branco), ar(0, 2.05, 0.3, 1.96, 1.25, 1.1, C.branco),
    cx(0, 1.61, 1.55, 1.8, 0.55, 0.02, C.vidro, "vidro"),
    cx(-0.997, -0.5, 0.9, 0.006, 0.3, 4.0, C.azul), cx(0.997, -0.5, 0.9, 0.006, 0.3, 4.0, C.azul),
    es(-0.7, 2.58, 0.9, 0.3, 0.15, 0.04, C.luz, "luz"), es(0.7, 2.58, 0.9, 0.3, 0.15, 0.04, C.luz, "luz"),
    es(-0.8, -2.58, 1.0, 0.2, 0.3, 0.04, C.vermelho, "luz"), es(0.8, -2.58, 1.0, 0.2, 0.3, 0.04, C.vermelho, "luz"),
    cx(0, 2.57, 0.3, 1.9, 0.18, 0.06, C.grafite), cx(0, -2.57, 0.3, 1.9, 0.18, 0.06, C.grafite),
  ]),
  M("bicicleta", "Bicicleta", "exterior", 0.6, 1.8, 1.0, "bicicleta, bike, ciclismo, mobilidade", [
    es(0, 0.55, 0, 0.06, 0.66, 0.66, C.borracha), es(0, -0.55, 0, 0.06, 0.66, 0.66, C.borracha),
    es(0, 0.55, 0.08, 0.07, 0.5, 0.5, C.aco, "metal"), es(0, -0.55, 0.08, 0.07, 0.5, 0.5, C.aco, "metal"),
    cx(0, 0, 0.45, 0.04, 0.04, 0.8, C.coral), cx(0, -0.1, 0.25, 0.04, 0.2, 0.04, C.coral),
    ci(0, -0.25, 0.45, 0.03, 0.4, C.aco, "metal"), ar(0, -0.25, 0.85, 0.12, 0.05, 0.25, C.grafite),
    ci(0, 0.45, 0.33, 0.03, 0.62, C.coral), cx(0, 0.45, 0.95, 0.55, 0.03, 0.04, C.grafite),
    ar(0, 0.62, 0.7, 0.3, 0.2, 0.25, C.amarelo),
    cx(0, 0, 0.25, 0.3, 0.03, 0.08, C.grafite),
  ]),
  M("suporte_bicicletas", "Suporte de bicicletas", "exterior", 2.0, 0.6, 0.8, "suporte, bicicletas, parque, bike, estacionamento", [
    cx(0, 0, 0, 2.0, 0.03, 0.6, C.pedra),
    ...[-0.75, -0.25, 0.25, 0.75].flatMap((x) => [
      ci(x, -0.25, 0.03, 0.05, 0.67, C.azul, "metal"), ci(x, 0.25, 0.03, 0.05, 0.67, C.azul, "metal"), cx(x, 0, 0.7, 0.05, 0.05, 0.55, C.azul, "metal"),
    ]),
  ]),
  M("arbusto", "Arbusto", "exterior", 1.0, 1.0, 0.9, "arbusto, sebe, planta, jardim, verde", [
    es(0, 0, 0, 1.0, 0.7, 1.0, C.folha),
    es(-0.2, 0.15, 0.3, 0.55, 0.55, 0.55, C.folhaEscura), es(0.22, -0.1, 0.35, 0.5, 0.5, 0.5, C.folha), es(0.05, 0.25, 0.4, 0.4, 0.45, 0.4, C.folhaEscura),
    es(-0.1, -0.2, 0.75, 0.08, 0.08, 0.08, C.rosa), es(0.25, 0.15, 0.78, 0.08, 0.08, 0.08, C.amarelo), es(0, 0.05, 0.8, 0.08, 0.08, 0.08, C.branco),
  ]),
  M("arvore", "Árvore", "exterior", 1.8, 1.8, 3.2, "arvore, jardim, sombra, verde, natureza", [
    ci(0, 0, 0, 0.6, 0.02, C.relva),
    ci(0, 0, 0, 0.26, 1.6, C.tronco),
    es(0, 0, 1.2, 1.7, 1.3, 1.7, C.folha),
    es(-0.3, 0.2, 1.9, 1.0, 0.9, 1.0, C.folhaEscura), es(0.3, -0.2, 2.0, 0.9, 0.9, 0.9, C.folha),
    es(0, 0, 2.5, 0.7, 0.7, 0.7, C.folhaEscura),
  ]),
  M("arvore_flor", "Árvore de flor", "exterior", 1.4, 1.4, 2.6, "arvore, flor, cerejeira, rosa, jardim", [
    ci(0, 0, 0, 1.2, 0.01, C.rosaClaro),
    ci(0, 0, 0, 0.2, 1.3, C.tronco),
    es(0, 0, 1.1, 1.4, 1.4, 1.4, C.rosa),
    es(0.3, 0.2, 1.6, 0.7, 0.7, 0.7, C.rosaClaro), es(-0.3, -0.2, 1.5, 0.7, 0.8, 0.7, C.rosaForte),
    es(0, 0, 2.1, 0.6, 0.5, 0.6, C.rosa),
  ]),
  M("pinheiro", "Pinheiro", "exterior", 1.6, 1.6, 4.0, "pinheiro, arvore, conifera, jardim, natal", [
    ci(0, 0, 0, 0.5, 0.02, C.tronco),
    ci(0, 0, 0, 0.25, 0.9, C.tronco),
    co(0, 0, 0.6, 1.6, 1.4, C.folhaEscura), co(0, 0, 1.4, 1.3, 1.3, C.verde),
    co(0, 0, 2.2, 1.0, 1.2, C.folhaEscura), co(0, 0, 3.0, 0.6, 1.0, C.verde),
  ]),
  M("sebe", "Sebe", "exterior", 2.0, 0.6, 1.0, "sebe, arbusto, vedacao, jardim, verde", [
    cx(0, 0, 0, 2.0, 0.15, 0.6, C.pedra),
    ar(0, 0, 0, 2.0, 0.9, 0.6, C.folhaEscura),
    es(-0.65, 0, 0.55, 0.6, 0.45, 0.6, C.folha), es(0, 0, 0.55, 0.6, 0.45, 0.6, C.folha), es(0.65, 0, 0.55, 0.6, 0.45, 0.6, C.folha),
    es(-0.4, 0.26, 0.5, 0.08, 0.08, 0.06, C.branco), es(0.3, 0.26, 0.6, 0.08, 0.08, 0.06, C.amarelo),
  ]),
  M("canteiro", "Canteiro", "exterior", 2.0, 0.6, 0.7, "canteiro, floreira, flores, jardim, plantas", [
    ar(0, 0, 0, 2.0, 0.4, 0.6, C.pedra), cx(0, 0, 0.39, 1.9, 0.02, 0.5, C.tronco),
    es(-0.65, 0, 0.3, 0.6, 0.4, 0.48, C.folha), es(0, 0, 0.3, 0.6, 0.4, 0.48, C.folhaEscura), es(0.65, 0, 0.3, 0.6, 0.4, 0.48, C.folha),
    es(-0.8, 0.1, 0.55, 0.1, 0.1, 0.1, C.rosa), es(-0.3, -0.1, 0.55, 0.1, 0.1, 0.1, C.amarelo),
    es(0.3, 0.1, 0.55, 0.1, 0.1, 0.1, C.coral), es(0.8, -0.05, 0.55, 0.1, 0.1, 0.1, C.lilas),
  ]),
  M("banco_jardim", "Banco de jardim", "exterior", 1.6, 0.55, 0.85, "banco, jardim, exterior, sentar, parque", [
    cx(-0.7, 0.02, 0, 0.08, 0.42, 0.5, C.grafite), cx(0.7, 0.02, 0, 0.08, 0.42, 0.5, C.grafite),
    cx(0, 0.2, 0.42, 1.6, 0.04, 0.12, C.madeira), cx(0, 0.06, 0.42, 1.6, 0.04, 0.12, C.madeira), cx(0, -0.08, 0.42, 1.6, 0.04, 0.12, C.madeira),
    cx(-0.7, -0.24, 0.42, 0.06, 0.4, 0.04, C.grafite), cx(0.7, -0.24, 0.42, 0.06, 0.4, 0.04, C.grafite),
    cx(0, -0.24, 0.52, 1.6, 0.1, 0.04, C.madeira), cx(0, -0.24, 0.66, 1.6, 0.1, 0.04, C.madeira),
    ar(-0.72, 0.02, 0.6, 0.06, 0.04, 0.45, C.grafite), ar(0.72, 0.02, 0.6, 0.06, 0.04, 0.45, C.grafite),
  ]),
  M("guarda_sol", "Guarda-sol", "exterior", 2.4, 2.4, 2.5, "guarda-sol, chapeu de sol, sombra, esplanada, terraco", [
    ci(0, 0, 0, 0.5, 0.08, C.grafite), ci(0, 0, 0.08, 0.05, 2.2, C.branco),
    ci(0, 0, 1.9, 2.36, 0.06, C.rosa),
    co(0, 0, 1.95, 2.4, 0.5, C.coral), co(0, 0, 2.2, 1.1, 0.25, C.branco),
    es(0, 0, 2.42, 0.06, 0.08, 0.06, C.branco),
  ]),
  M("mesa_esplanada", "Mesa de esplanada com cadeiras", "exterior", 1.7, 0.7, 0.85, "mesa, esplanada, cadeiras, terraco, cafe, exterior", [
    ci(0, 0, 0, 0.4, 0.03, C.grafite), ci(0, 0, 0.03, 0.06, 0.69, C.grafite),
    ci(0, 0, 0.72, 0.7, 0.03, C.branco),
    ci(0.1, 0.1, 0.75, 0.06, 0.1, C.laranja), ci(-0.12, -0.05, 0.75, 0.06, 0.08, C.vidro, "vidro"),
    cx(-0.6, 0, 0, 0.05, 0.42, 0.36, C.grafite), cx(0.6, 0, 0, 0.05, 0.42, 0.36, C.grafite),
    ar(-0.6, 0, 0.42, 0.4, 0.05, 0.42, C.menta), ar(0.6, 0, 0.42, 0.4, 0.05, 0.42, C.menta),
    ar(-0.8, 0, 0.47, 0.05, 0.38, 0.4, C.menta), ar(0.8, 0, 0.47, 0.05, 0.38, 0.4, C.menta),
  ]),
  M("fonte", "Fonte", "exterior", 2.0, 2.0, 1.4, "fonte, agua, chafariz, jardim, praca", [
    ci(0, 0, 0, 2.0, 0.4, C.pedra), ci(0, 0, 0.4, 1.8, 0.02, C.agua, "vidro"),
    es(0.6, 0.2, 0.42, 0.2, 0.02, 0.2, C.folha), es(-0.5, -0.4, 0.42, 0.18, 0.02, 0.18, C.folha),
    ci(0, 0, 0.4, 0.25, 0.5, C.pedra), ci(0, 0, 0.9, 0.9, 0.1, C.pedra), ci(0, 0, 1.0, 0.8, 0.01, C.agua, "vidro"),
    ci(0, 0, 1.0, 0.08, 0.3, C.agua, "vidro"), es(0, 0, 1.25, 0.2, 0.15, 0.2, C.agua, "vidro"),
  ]),
  M("papeleira", "Papeleira", "exterior", 0.5, 0.5, 1.0, "papeleira, caixote, lixo, rua, exterior", [
    cx(0, -0.15, 0, 0.2, 0.04, 0.2, C.grafite), ci(0, -0.15, 0, 0.06, 1.0, C.grafite),
    ci(0, 0.05, 0.3, 0.38, 0.55, C.verde), cx(0, 0.243, 0.55, 0.12, 0.12, 0.006, C.branco),
    ci(0, 0.05, 0.82, 0.4, 0.04, C.grafite), ci(0, 0.05, 0.84, 0.34, 0.03, C.grafite),
  ]),
  M("candeeiro_rua", "Candeeiro de rua", "exterior", 0.5, 1.2, 4.2, "candeeiro, rua, iluminacao, poste, luz, exterior", [
    ci(0, -0.4, 0, 0.3, 0.3, C.grafite), ci(0, -0.4, 0.3, 0.12, 3.7, C.grafite), ci(0, -0.4, 1.2, 0.16, 0.06, C.marinho),
    cx(0, -0.05, 3.85, 0.08, 0.08, 0.8, C.grafite),
    ar(0, 0.35, 3.82, 0.35, 0.15, 0.45, C.grafite), cx(0, 0.35, 3.8, 0.3, 0.02, 0.4, C.luz, "luz"),
    es(0, -0.4, 4.0, 0.16, 0.2, 0.16, C.grafite),
  ]),
  M("relvado", "Relvado", "exterior", 4.0, 4.0, 0.03, "relvado, relva, jardim, verde, chao", [
    cx(0, 0, 0, 4.0, 0.015, 4.0, C.relva),
    ci(-1.2, -1.0, 0.015, 0.6, 0.01, C.folha), ci(1.0, 1.2, 0.015, 0.7, 0.01, C.folha), ci(0.8, -1.3, 0.015, 0.5, 0.01, C.folha), ci(-1.1, 1.3, 0.015, 0.6, 0.01, C.folha),
    ci(-0.5, 0.4, 0.015, 0.08, 0.01, C.branco), ci(0.4, -0.3, 0.015, 0.08, 0.01, C.amarelo), ci(0.1, 0.9, 0.015, 0.08, 0.01, C.rosa),
  ], TAPETE),
  M("mota", "Mota", "exterior", 0.8, 2.0, 1.2, "mota, scooter, motociclo, moto, viatura", [
    es(0, 0.65, 0, 0.1, 0.55, 0.55, C.borracha), es(0, -0.65, 0, 0.1, 0.55, 0.55, C.borracha),
    ar(0, -0.2, 0.3, 0.4, 0.4, 1.0, C.vermelho), ar(0, -0.3, 0.7, 0.34, 0.1, 0.65, C.grafite),
    ar(0, 0.45, 0.3, 0.3, 0.6, 0.2, C.vermelho), es(0, 0.58, 0.75, 0.15, 0.12, 0.05, C.luz, "luz"),
    ci(0, 0.5, 0.9, 0.05, 0.15, C.grafite), cx(0, 0.5, 1.05, 0.7, 0.04, 0.05, C.grafite),
    es(-0.3, 0.5, 1.12, 0.08, 0.06, 0.02, C.aco, "metal"), es(0.3, 0.5, 1.12, 0.08, 0.06, 0.02, C.aco, "metal"),
    ar(0, -0.75, 0.8, 0.4, 0.3, 0.3, C.branco),
  ]),
  M("pilaretes", "Pilaretes", "exterior", 1.6, 0.2, 0.9, "pilaretes, pilarete, balizadores, protecao, passeio", [
    ci(-0.7, 0, 0, 0.16, 0.8, C.grafite), ci(0, 0, 0, 0.16, 0.8, C.grafite), ci(0.7, 0, 0, 0.16, 0.8, C.grafite),
    ci(-0.7, 0, 0.6, 0.17, 0.06, C.amarelo), ci(0, 0, 0.6, 0.17, 0.06, C.amarelo), ci(0.7, 0, 0.6, 0.17, 0.06, C.amarelo),
    es(-0.7, 0, 0.74, 0.16, 0.14, 0.16, C.grafite), es(0, 0, 0.74, 0.16, 0.14, 0.16, C.grafite), es(0.7, 0, 0.74, 0.16, 0.14, 0.16, C.grafite),
  ]),
  M("ecoponto_rua", "Ecoponto de rua", "exterior", 4.2, 1.6, 1.8, "ecoponto, reciclagem, vidrao, papelao, embalao, rua", [
    ar(-1.4, 0, 0, 1.3, 1.5, 1.5, C.azul), ar(0, 0, 0, 1.3, 1.5, 1.5, C.amarelo), ar(1.4, 0, 0, 1.3, 1.5, 1.5, C.verde),
    es(-1.4, 0, 1.2, 1.3, 0.5, 1.5, C.azul), es(0, 0, 1.2, 1.3, 0.5, 1.5, C.amarelo), es(1.4, 0, 1.2, 1.3, 0.5, 1.5, C.verde),
    ci(-1.4, 0, 1.6, 0.3, 0.15, C.grafite), ci(0, 0, 1.6, 0.3, 0.15, C.grafite), ci(1.4, 0, 1.6, 0.3, 0.15, C.grafite),
  ]),
  // ============================================================ 21/12/2026: para todos os negócios (restaurantes, lojas, imobiliárias, clínicas, ginásios, hotéis)
  M("fogao_industrial", "Fogão industrial", "restauracao", 1.2, 0.8, 1.1, "fogao, cozinha, industrial, bicos, restaurante, chef, cozinhar", [
    cx(0, 0, 0, 1.2, 0.85, 0.8, C.aco, "metal"), cx(0, 0, 0.85, 1.2, 0.05, 0.8, C.grafite),
    ci(-0.3, -0.12, 0.9, 0.28, 0.03, C.borracha), ci(0.3, -0.12, 0.9, 0.28, 0.03, C.borracha), ci(-0.3, 0.2, 0.9, 0.28, 0.03, C.borracha), ci(0.3, 0.2, 0.9, 0.28, 0.03, C.borracha),
    ci(-0.3, -0.12, 0.93, 0.14, 0.02, C.laranja, "luz"), ci(0.3, 0.2, 0.93, 0.14, 0.02, C.laranja, "luz"),
    ci(0.3, 0.2, 0.95, 0.24, 0.14, C.aco, "metal"), ci(-0.3, -0.12, 0.95, 0.26, 0.08, C.grafite),
    cx(0, 0.39, 0.15, 1.0, 0.5, 0.02, C.grafite), cx(0, 0.39, 0.6, 0.6, 0.03, 0.02, C.aco, "metal"),
    es(-0.42, 0.39, 0.74, 0.06, 0.06, 0.02, C.borracha), es(-0.14, 0.39, 0.74, 0.06, 0.06, 0.02, C.borracha), es(0.14, 0.39, 0.74, 0.06, 0.06, 0.02, C.borracha), es(0.42, 0.39, 0.74, 0.06, 0.06, 0.02, C.borracha),
    cx(0, -0.38, 0.9, 1.2, 0.2, 0.04, C.aco, "metal"),
  ], PAREDE),
  M("fritadeira", "Fritadeira", "restauracao", 0.5, 0.7, 1.0, "fritadeira, fritar, batatas, cozinha, restaurante, oleo", [
    cx(0, 0, 0, 0.5, 0.85, 0.7, C.aco, "metal"), cx(0, 0, 0.85, 0.46, 0.05, 0.62, C.grafite), cx(0, 0.02, 0.88, 0.38, 0.02, 0.46, C.amarelo, "luz"),
    cx(0, 0.25, 0.9, 0.06, 0.1, 0.06, C.borracha), cx(0, 0.34, 0.3, 0.4, 0.3, 0.02, C.grafite), es(0.15, 0.34, 0.7, 0.05, 0.05, 0.02, C.vermelho, "luz"),
  ], PAREDE),
  M("bancada_inox", "Bancada de inox", "restauracao", 1.6, 0.7, 0.95, "bancada, inox, cozinha, preparacao, restaurante, trabalho", [
    cx(0, 0, 0.88, 1.6, 0.04, 0.7, C.aco, "metal"),
    ci(-0.75, -0.3, 0, 0.05, 0.88, C.metal, "metal"), ci(0.75, -0.3, 0, 0.05, 0.88, C.metal, "metal"), ci(-0.75, 0.3, 0, 0.05, 0.88, C.metal, "metal"), ci(0.75, 0.3, 0, 0.05, 0.88, C.metal, "metal"),
    cx(0, 0, 0.18, 1.5, 0.03, 0.6, C.aco, "metal"), ci(-0.4, 0, 0.21, 0.3, 0.2, C.aco, "metal"), ar(0.3, 0, 0.21, 0.5, 0.2, 0.4, C.branco),
    cx(-0.3, 0.05, 0.92, 0.45, 0.02, 0.3, C.madeiraClara), es(0.4, 0, 0.92, 0.28, 0.03, 0.28, C.loica), es(-0.25, 0.05, 0.94, 0.08, 0.01, 0.08, C.vermelho),
  ], PAREDE),
  M("maquina_loica", "Máquina de lavar loiça", "restauracao", 0.7, 0.75, 1.6, "maquina, lavar loica, cozinha, restaurante, industrial", [
    cx(0, 0, 0, 0.7, 0.85, 0.75, C.aco, "metal"), ar(0, 0, 0.85, 0.66, 0.6, 0.7, C.aco, "metal"),
    cx(0, 0.36, 1.0, 0.4, 0.04, 0.03, C.grafite), cx(0.2, 0.365, 0.6, 0.2, 0.08, 0.02, C.ecra, "luz"), cx(0, 0, 1.45, 0.5, 0.15, 0.5, C.metal),
  ], PAREDE),
  M("balcao_cafe", "Balcão de café", "restauracao", 2.4, 0.8, 1.15, "balcao, bar, cafe, restaurante, bebidas, copos, cerveja, pastelaria", [
    ar(0, 0.1, 0, 2.4, 1.05, 0.5, C.madeiraEscura), ar(0, 0.05, 1.05, 2.4, 0.06, 0.7, C.madeira),
    cx(0, -0.32, 0, 2.4, 0.9, 0.16, C.grafite), cx(0, 0.37, 0.2, 2.3, 0.04, 0.04, C.aco, "metal"), cx(0, 0.355, 0.95, 2.3, 0.03, 0.01, C.luz, "luz"),
    ci(-0.6, -0.25, 1.11, 0.08, 0.04, C.aco, "metal"), ci(-0.45, -0.25, 1.11, 0.08, 0.04, C.aco, "metal"),
    ci(0.3, -0.25, 1.11, 0.07, 0.04, C.vidro, "vidro"), ci(0.42, -0.25, 1.11, 0.07, 0.04, C.vidro, "vidro"), ci(0.9, 0.1, 1.11, 0.16, 0.03, C.loica),
  ]),
  M("garrafeira", "Garrafeira", "restauracao", 1.0, 0.35, 1.9, "garrafeira, vinhos, garrafas, bar, restaurante, adega", [
    ar(-0.48, 0, 0, 0.04, 1.9, 0.35, C.madeiraEscura), ar(0.48, 0, 0, 0.04, 1.9, 0.35, C.madeiraEscura), cx(0, -0.16, 0, 0.92, 1.88, 0.02, C.grafite),
    cx(0, 0, 0.05, 0.92, 0.03, 0.33, C.madeira), cx(0, 0, 0.5, 0.92, 0.03, 0.33, C.madeira), cx(0, 0, 0.95, 0.92, 0.03, 0.33, C.madeira), cx(0, 0, 1.4, 0.92, 0.03, 0.33, C.madeira), cx(0, 0, 1.85, 0.92, 0.03, 0.33, C.madeira),
    ...[0.08, 0.53, 0.98, 1.43].flatMap((y, j) => [-0.35, -0.21, -0.07, 0.07, 0.21, 0.35].map((x, i) => ci(x, 0.05, y, 0.07, 0.3, [C.verde, C.vermelhoEscuro, C.amarelo][(i + j) % 3]!, "vidro"))),
  ], PAREDE),
  M("mesa_bistro", "Mesa de café", "restauracao", 0.7, 0.7, 0.85, "mesa, bistro, cafe, restaurante, redonda, pastelaria", [
    ci(0, 0, 0, 0.45, 0.04, C.grafite), ci(0, 0, 0.04, 0.06, 0.68, C.grafite), ci(0, 0, 0.72, 0.7, 0.03, C.madeira),
    ci(0, 0, 0.75, 0.06, 0.1, C.vidro, "vidro"), es(0, 0, 0.8, 0.08, 0.05, 0.08, C.coral),
  ]),
  M("cadeira_bistro", "Cadeira de restaurante", "restauracao", 0.45, 0.5, 0.85, "cadeira, restaurante, bistro, cafe, madeira, assento", [
    ci(-0.18, -0.18, 0, 0.04, 0.44, C.madeiraEscura), ci(0.18, -0.18, 0, 0.04, 0.44, C.madeiraEscura), ci(-0.18, 0.18, 0, 0.04, 0.44, C.madeiraEscura), ci(0.18, 0.18, 0, 0.04, 0.44, C.madeiraEscura),
    ar(0, 0.02, 0.44, 0.44, 0.05, 0.44, C.madeira), ar(0, -0.21, 0.49, 0.42, 0.36, 0.04, C.madeira), cx(0, -0.21, 0.6, 0.3, 0.08, 0.045, C.coral),
  ]),
  M("vitrine_bolos", "Vitrine refrigerada", "restauracao", 1.5, 0.8, 1.3, "vitrine, bolos, pastelaria, frio, montra, cafe, restaurante, sobremesas", [
    ar(0, 0, 0, 1.5, 0.85, 0.8, C.branco), cx(0, 0.395, 0.2, 1.4, 0.4, 0.01, C.coral), cx(0, 0.05, 0.85, 1.46, 0.43, 0.66, C.vidro, "vidro"),
    ci(-0.5, 0.05, 0.86, 0.22, 0.12, C.rosa), ci(-0.17, 0.05, 0.86, 0.22, 0.12, C.madeiraEscura), ci(0.17, 0.05, 0.86, 0.22, 0.12, C.amarelo), ci(0.5, 0.05, 0.86, 0.22, 0.12, C.creme),
    es(-0.5, 0.05, 0.98, 0.06, 0.05, 0.06, C.vermelho), es(0.5, 0.05, 0.98, 0.06, 0.05, 0.06, C.folha),
  ]),
  M("quadro_menu", "Quadro do menu", "restauracao", 0.6, 0.5, 1.5, "quadro, menu, ardosia, restaurante, cafe, prato do dia, cavalete", [
    cx(-0.25, 0.1, 0, 0.04, 1.4, 0.04, C.madeira), cx(0.25, 0.1, 0, 0.04, 1.4, 0.04, C.madeira), cx(0, -0.2, 0, 0.04, 1.35, 0.04, C.madeira),
    ar(0, 0.1, 0.6, 0.55, 0.8, 0.04, C.grafite),
    cx(0, 0.125, 1.25, 0.36, 0.04, 0.005, C.amarelo), cx(-0.05, 0.125, 1.1, 0.34, 0.025, 0.005, C.branco), cx(-0.05, 0.125, 0.98, 0.3, 0.025, 0.005, C.branco), cx(-0.05, 0.125, 0.86, 0.34, 0.025, 0.005, C.branco),
  ]),
  M("balcao_loja", "Balcão com caixa", "comercio", 1.6, 0.7, 1.25, "balcao, loja, caixa, registadora, pagamento, comercio, atendimento, multibanco", [
    ar(0, 0, 0, 1.6, 0.95, 0.7, C.branco), ar(0, 0, 0.95, 1.6, 0.05, 0.7, C.madeira), cx(0, 0.345, 0.4, 1.5, 0.1, 0.01, C.azul),
    ar(0.4, -0.1, 1.0, 0.4, 0.12, 0.35, C.grafite), ar(0.4, -0.22, 1.12, 0.3, 0.12, 0.03, C.grafite), cx(0.4, -0.2, 1.13, 0.26, 0.09, 0.01, C.ecra, "luz"),
    ar(-0.1, 0.1, 1.0, 0.12, 0.05, 0.18, C.grafite), es(-0.45, 0, 1.0, 0.3, 0.2, 0.15, C.amarelo),
  ]),
  M("gondola", "Gôndola", "comercio", 1.2, 0.9, 1.6, "gondola, prateleira, loja, supermercado, mercearia, produtos, comercio, expositor", [
    cx(0, 0, 0, 1.2, 0.1, 0.9, C.grafite), cx(0, 0, 0.1, 1.2, 1.5, 0.06, C.painel),
    ...[0.1, 0.5, 0.9, 1.3].flatMap((y) => [-0.25, 0.25].map((z) => cx(0, z, y, 1.18, 0.03, 0.38, C.branco))),
    ...[0.13, 0.53, 0.93].flatMap((y, j) => [-0.25, 0.25].flatMap((z) => [-0.42, -0.14, 0.14, 0.42].map((x, i) => ar(x, z, y, 0.22, 0.24, 0.3, [C.coral, C.amarelo, C.azulCeu, C.menta, C.lilas][(i + j) % 5]!)))),
  ]),
  M("expositor_parede", "Expositor de parede", "comercio", 1.2, 0.4, 2.0, "expositor, prateleiras, vidro, loja, montra, comercio, produtos", [
    cx(0, -0.18, 0, 1.2, 2.0, 0.04, C.creme), cx(0, 0, 0, 1.2, 0.3, 0.4, C.madeira),
    ...[0.6, 1.05, 1.5].map((y) => cx(0, 0, y, 1.15, 0.02, 0.36, C.vidro, "vidro")),
    ...[0.62, 1.07, 1.52].flatMap((y, j) => [-0.38, 0, 0.38].map((x, i) => ar(x, 0, y, 0.2, 0.22, 0.18, [C.rosa, C.azul, C.amarelo, C.verde][(i + j) % 4]!))),
    cx(0, -0.15, 1.93, 1.1, 0.03, 0.02, C.luz, "luz"),
  ], PAREDE),
  M("manequim", "Manequim", "comercio", 0.5, 0.4, 1.8, "manequim, loja, roupa, montra, moda, comercio", [
    ci(0, 0, 0, 0.35, 0.03, C.grafite), ci(0, 0, 0.03, 0.03, 0.45, C.aco, "metal"), co(0, 0, 0.45, 0.4, 0.4, C.marinho),
    ar(0, 0, 0.8, 0.34, 0.55, 0.2, C.coral), ar(-0.21, 0, 0.85, 0.07, 0.45, 0.08, C.coral), ar(0.21, 0, 0.85, 0.07, 0.45, 0.08, C.coral),
    ci(0, 0, 1.35, 0.08, 0.1, C.creme), es(0, 0, 1.45, 0.2, 0.26, 0.2, C.creme),
  ]),
  M("arara_roupa", "Arara de roupa", "comercio", 1.2, 0.5, 1.6, "arara, roupa, cabides, loja, moda, comercio", [
    cx(-0.55, 0, 0, 0.06, 0.04, 0.5, C.grafite), cx(0.55, 0, 0, 0.06, 0.04, 0.5, C.grafite),
    ci(-0.55, 0, 0.04, 0.04, 1.5, C.aco, "metal"), ci(0.55, 0, 0.04, 0.04, 1.5, C.aco, "metal"), cx(0, 0, 1.5, 1.14, 0.03, 0.03, C.aco, "metal"),
    ...[-0.4, -0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3, 0.4].map((x, i) => ar(x, 0, 0.75, 0.09, 0.72, 0.42, [C.coral, C.azul, C.creme, C.verde, C.amarelo, C.lilas][i % 6]!)),
  ]),
  M("provador", "Provador", "comercio", 1.0, 1.0, 2.1, "provador, cabine, loja, roupa, cortina, espelho, moda", [
    cx(-0.48, 0, 0, 0.04, 2.0, 1.0, C.claro), cx(0.48, 0, 0, 0.04, 2.0, 1.0, C.claro), cx(0, -0.48, 0, 0.92, 2.0, 0.04, C.claro),
    ar(0, 0.47, 0.1, 0.92, 1.9, 0.05, C.marinho), cx(0, 0.47, 2.0, 1.0, 0.03, 0.03, C.aco, "metal"),
    cx(0, -0.45, 0.5, 0.4, 1.2, 0.02, C.vidro, "vidro"), ci(0.25, -0.2, 0, 0.3, 0.45, C.madeira),
  ]),
  M("montra_imoveis", "Montra de imóveis", "comercio", 1.6, 0.3, 1.9, "montra, imoveis, imobiliaria, anuncios, casas, venda, arrendamento, apartamentos", [
    cx(-0.7, 0, 0, 0.08, 0.2, 0.3, C.grafite), cx(0.7, 0, 0, 0.08, 0.2, 0.3, C.grafite), ar(0, -0.1, 0.2, 1.6, 1.6, 0.08, C.branco),
    ...[0.45, 0.9, 1.35].flatMap((y, j) => [-0.52, 0, 0.52].flatMap((x, i) => [
      cx(x, -0.055, y, 0.42, 0.32, 0.01, [C.azulCeu, C.menta, C.rosaClaro][(i + j) % 3]!),
      cx(x, -0.045, y + 0.08, 0.2, 0.12, 0.01, C.creme), cx(x, -0.045, y + 0.2, 0.22, 0.04, 0.01, C.barro), cx(x, -0.045, y + 0.02, 0.36, 0.04, 0.01, C.azul),
    ])),
    cx(0, -0.055, 1.72, 1.5, 0.12, 0.01, C.azul),
  ], PAREDE),
  M("maqueta", "Maqueta do empreendimento", "comercio", 1.6, 1.2, 1.3, "maqueta, maquete, empreendimento, imobiliaria, projeto, predio, casas, urbanizacao", [
    ar(0, 0, 0, 1.5, 0.8, 1.1, C.branco), cx(0, 0, 0.8, 1.46, 0.03, 1.06, C.relva), cx(0, 0, 0.85, 1.5, 0.45, 1.1, C.vidro, "vidro"),
    cx(0, 0.15, 0.83, 1.4, 0.005, 0.12, C.asfalto),
    ar(-0.45, -0.25, 0.83, 0.3, 0.35, 0.3, C.creme), cx(-0.45, -0.25, 1.18, 0.32, 0.03, 0.32, C.barro),
    ar(0.05, -0.2, 0.83, 0.35, 0.25, 0.4, C.claro), cx(0.05, -0.2, 1.08, 0.37, 0.03, 0.42, C.barro),
    ar(0.5, 0.35, 0.83, 0.25, 0.32, 0.25, C.creme), es(-0.55, 0.38, 0.83, 0.14, 0.18, 0.14, C.folha), es(-0.2, 0.4, 0.83, 0.12, 0.15, 0.12, C.folhaEscura),
  ]),
  M("marquesa", "Marquesa", "saude", 0.7, 1.9, 0.9, "marquesa, maca, clinica, consultorio, medico, saude, fisioterapia, estetica", [
    ar(0, 0, 0, 0.5, 0.55, 1.6, C.claro), ar(0, 0.1, 0.55, 0.7, 0.12, 1.6, C.turquesa), ar(0, -0.75, 0.6, 0.7, 0.25, 0.35, C.turquesa),
    cx(0, 0.1, 0.67, 0.5, 0.01, 1.5, C.branco), es(0, -0.72, 0.8, 0.4, 0.08, 0.2, C.branco),
  ]),
  M("dentista", "Cadeira de dentista", "saude", 0.8, 1.8, 1.5, "dentista, clinica, dentaria, saude, consultorio, estomatologia", [
    ci(0, 0.2, 0, 0.5, 0.1, C.branco), ci(0, 0.2, 0.1, 0.18, 0.35, C.aco, "metal"),
    ar(0, 0.2, 0.45, 0.65, 0.15, 0.6, C.turquesa), ar(0, -0.25, 0.55, 0.6, 0.45, 0.3, C.turquesa), ar(0, 0.65, 0.35, 0.55, 0.12, 0.5, C.turquesa),
    ci(0.33, -0.7, 0, 0.08, 1.3, C.branco), es(0.2, -0.7, 1.3, 0.3, 0.15, 0.2, C.luz, "luz"), cx(-0.25, 0.55, 0.75, 0.3, 0.03, 0.25, C.aco, "metal"),
  ]),
  M("armario_medicamentos", "Armário de medicamentos", "saude", 0.9, 0.4, 1.9, "armario, medicamentos, farmacia, clinica, saude, enfermaria", [
    ar(0, 0, 0, 0.9, 1.9, 0.4, C.branco),
    ...[0.95, 1.25].flatMap((y) => [-0.25, 0, 0.25].map((x, i) => ar(x, 0.05, y, 0.16, 0.18, 0.2, [C.coral, C.azulCeu, C.amarelo][i]!))),
    cx(-0.22, 0.195, 0.9, 0.42, 0.9, 0.01, C.vidro, "vidro"), cx(0.22, 0.195, 0.9, 0.42, 0.9, 0.01, C.vidro, "vidro"),
    cx(0, 0.198, 1.65, 0.2, 0.06, 0.004, C.verde), cx(0, 0.198, 1.58, 0.06, 0.2, 0.004, C.verde),
  ], PAREDE),
  M("passadeira_corrida", "Passadeira de corrida", "desporto", 0.8, 1.9, 1.4, "passadeira, corrida, ginasio, cardio, treino, fitness", [
    ar(0, 0.1, 0, 0.8, 0.18, 1.7, C.grafite), cx(0, 0.15, 0.18, 0.6, 0.02, 1.5, C.borracha),
    cx(-0.35, -0.75, 0.18, 0.06, 1.0, 0.08, C.aco, "metal"), cx(0.35, -0.75, 0.18, 0.06, 1.0, 0.08, C.aco, "metal"),
    ar(0, -0.78, 1.15, 0.7, 0.2, 0.24, C.grafite), cx(0, -0.68, 1.2, 0.4, 0.12, 0.02, C.ecra, "luz"),
  ]),
  M("bicicleta_estatica", "Bicicleta estática", "desporto", 0.6, 1.2, 1.3, "bicicleta, estatica, spinning, ginasio, cardio, fitness", [
    cx(0, 0, 0, 0.5, 0.06, 1.1, C.grafite), es(0, 0.3, 0.12, 0.08, 0.45, 0.45, C.vermelho), cx(0, 0, 0.06, 0.08, 0.7, 0.12, C.vermelho),
    cx(0, -0.25, 0.06, 0.06, 0.8, 0.06, C.aco, "metal"), ar(0, -0.25, 0.85, 0.22, 0.08, 0.3, C.borracha),
    cx(0, 0.35, 0.06, 0.06, 0.95, 0.06, C.aco, "metal"), cx(0, 0.35, 1.0, 0.5, 0.04, 0.06, C.grafite), ar(0, 0.4, 1.1, 0.25, 0.15, 0.1, C.grafite),
    es(-0.15, 0.05, 0.35, 0.1, 0.05, 0.12, C.borracha), es(0.15, 0.05, 0.35, 0.1, 0.05, 0.12, C.borracha),
  ]),
  M("banco_musculacao", "Banco de musculação", "desporto", 0.6, 1.6, 1.4, "banco, musculacao, pesos, supino, ginasio, fitness", [
    cx(0, 0.6, 0, 0.5, 0.42, 0.06, C.aco, "metal"), cx(0, -0.35, 0, 0.5, 0.42, 0.06, C.aco, "metal"), ar(0, 0.1, 0.42, 0.3, 0.1, 1.2, C.borracha),
    cx(-0.28, -0.6, 0, 0.04, 1.3, 0.06, C.aco, "metal"), cx(0.28, -0.6, 0, 0.04, 1.3, 0.06, C.aco, "metal"), cx(0, -0.6, 1.115, 0.6, 0.03, 0.03, C.aco, "metal"),
    es(-0.27, -0.6, 0.98, 0.05, 0.3, 0.3, C.grafite), es(0.27, -0.6, 0.98, 0.05, 0.3, 0.3, C.grafite),
  ]),
  M("suporte_halteres", "Suporte de halteres", "desporto", 1.4, 0.5, 1.0, "halteres, pesos, ginasio, musculacao, fitness", [
    cx(-0.65, 0, 0, 0.06, 0.9, 0.45, C.grafite), cx(0.65, 0, 0, 0.06, 0.9, 0.45, C.grafite),
    cx(0, 0.05, 0.45, 1.3, 0.04, 0.3, C.aco, "metal"), cx(0, -0.08, 0.75, 1.3, 0.04, 0.3, C.aco, "metal"),
    ...[-0.5, -0.3, -0.1, 0.1, 0.3, 0.5].flatMap((x) => [es(x, 0.05, 0.49, 0.16, 0.12, 0.12, C.borracha), es(x, -0.08, 0.79, 0.14, 0.1, 0.1, C.vermelho)]),
  ], PAREDE),
  M("colchao_ioga", "Tapete de ioga", "desporto", 0.65, 1.8, 0.03, "tapete, ioga, yoga, pilates, ginasio, alongamentos", [
    ar(0, 0, 0, 0.65, 0.02, 1.8, C.lilas), cx(0, -0.8, 0.02, 0.6, 0.005, 0.05, C.rosaForte),
  ], TAPETE),
  M("carrinho_bagagem", "Carrinho de bagagem", "servico", 0.7, 1.1, 1.8, "carrinho, bagagem, malas, hotel, rececao, alojamento", [
    es(-0.3, -0.5, 0, 0.08, 0.1, 0.08, C.borracha), es(0.3, -0.5, 0, 0.08, 0.1, 0.08, C.borracha), es(-0.3, 0.5, 0, 0.08, 0.1, 0.08, C.borracha), es(0.3, 0.5, 0, 0.08, 0.1, 0.08, C.borracha),
    cx(0, 0, 0.1, 0.7, 0.05, 1.1, C.aco, "metal"), ci(-0.3, 0, 0.15, 0.05, 1.6, C.amarelo, "metal"), ci(0.3, 0, 0.15, 0.05, 1.6, C.amarelo, "metal"), cx(0, 0, 1.72, 0.65, 0.05, 0.05, C.amarelo, "metal"),
    ar(0, 0.25, 0.15, 0.5, 0.6, 0.25, C.coral), ar(0, -0.2, 0.15, 0.45, 0.45, 0.3, C.marinho), ar(0, -0.2, 0.6, 0.35, 0.3, 0.25, C.verde),
  ]),
];
/**
 * O catálogo final: os modelos de peças e os modelos em ficheiro (catalogoGlb.ts). Os que têm `glb` desenham-se com o ficheiro e as
 * medidas são as dele; os `oculto` não se mostram no catálogo mas resolvem-se pelo id.
 */
export const MODELOS: readonly ModeloC[] = juntarModelosGlb(MODELOS_PECAS);
const MODELO_POR_ID = new Map(MODELOS.map((m) => [m.id, m]));
/** As peças à medida dos edifícios abertos (regrasAMedida.ts). O id sai do conteúdo: nunca muda o desenho de um id. */
const A_MEDIDA = new Map<string, ModeloC>();
export const guardarModelo = (m: ModeloC): void => { if (!MODELO_POR_ID.has(m.id)) A_MEDIDA.set(m.id, m); };
export const modeloPorId = (id: string): ModeloC | undefined => MODELO_POR_ID.get(id) ?? A_MEDIDA.get(id);

const semAcentos = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

/** O texto onde se procura cada modelo (nome, id e tags, sem acentos), calculado uma vez. */
const TEXTO_PESQUISA = new Map(MODELOS.map((m) => [m.id, semAcentos([m.nome, m.id.replace(/_/g, " "), ...(m.tags ?? [])].join(" | "))]));

/**
 * Os modelos de uma categoria (ou de todas) que batem com o texto procurado. Com várias palavras, todas têm de aparecer (no nome,
 * no id ou nas palavras-chave). Ordem: primeiro os que têm o nome a começar pelo texto, depois os que o têm no nome, depois o resto.
 */
export function procurarModelos(texto: string, categoria: IdCategoria | null): ModeloC[] {
  const q = semAcentos(texto);
  const palavras = q.split(/\s+/).filter(Boolean);
  const lista = MODELOS.filter((m) => !m.oculto && (!categoria || m.categoria === categoria) && palavras.every((p) => (TEXTO_PESQUISA.get(m.id) ?? "").includes(p)));
  if (!q) return lista;
  const peso = (m: ModeloC) => {
    const nome = semAcentos(m.nome);
    if (nome.startsWith(q)) return 0;
    if (nome.includes(q)) return 1;
    if (palavras.every((p) => nome.includes(p))) return 2;
    return 3;
  };
  return lista.map((m, i) => ({ m, i, w: peso(m) })).sort((a, b) => a.w - b.w || a.i - b.i).map((r) => r.m);
}

/** O modelo que desenha um ativo com esta forma (regrasPlanta.Forma), se o catálogo o tiver: primeiro o que tem ficheiro. */
export function modeloDoAtivo(forma: string): ModeloC | undefined {
  return MODELOS.find((m) => m.forma === forma && m.glb) ?? MODELOS.find((m) => m.forma === forma);
}
