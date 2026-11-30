// 28/11: a iluminação do Visualizador3D, em dois conjuntos de números.
//  - «estudio»: a de sempre (planta, Estúdio da obra, casa toda). É a omissão: sem pedir nada, os números são exactamente os que o Visualizador3D tinha escritos.
//  - «fiel»: só a pré-visualização do produto (Previa3DProduto.tsx: a ficha e a vista de família «Familia com 3D»). Desenha a cor do produto fiel ao hex.
//
// Porquê: a luz de estúdio clareia. A «Antracite» #645E5E (100,94,94) aparecia a #B3ADAA (179,173,170), cerca de 1,8 vezes mais clara. Com ACES (exposição 1,08), hemisfério 0,95, luz principal 2,8,
// enchimento 0,8 e o ambiente a 1,05, a soma da luz difusa na face de cima é cerca de 2,2 vezes o albedo, e o ACES ainda a levanta (1,08 / 0,6).
//
// De onde vêm os números do «fiel» (medidos na réplica do browser com a cena da pré-visualização: three 0.171, Edge sem rede, placa 1,5x0,8x0,03 m, roughness 0,4, câmara de
// cenaDoProduto; ficheiros luz-fiel-medicao/resultado.json, variantes2.json, variantes3.json e calibracao-r0.4.json, fora do repositório): a luz fiel é linear (sem tone mapping), com a soma
// dos ganhos difusos da face de cima igual a 1, luzes brancas, sem enchimento e sem ambiente nos não metais. A variante G (hemisfério 2,08 e luz principal 1,4) é a que dá mais sombreado entre
// as faces: nos 8 hex medidos (#171717 ... #E1E1E1, azul e castanho) a face de cima fica a uma unidade ou menos do hex pedido (pior erro relativo 4,3 %, num preto de 23), e o controlo #645E5E sai #655F5F.
// As faces laterais ficam a 80-85 % do valor em sRGB, por isso a peça continua a ler-se em volume.

/** `estudio`: a luz de sempre. `fiel`: a cor desenhada fiel ao hex (só a pré-visualização do produto). */
export type Iluminacao = "estudio" | "fiel";

/** Sem importar o three (este ficheiro vai no código da ficha, o three só vai com o 3D): o Visualizador3D traduz. */
export type ModoToneMapping = "aces" | "nenhum";

export interface ParametrosIluminacao {
  toneMapping: ModoToneMapping;
  /** só conta com tone mapping */
  exposicao: number;
  hemisferio: { ceu: string; chao: string; intensidade: number };
  key: { cor: string; intensidade: number };
  /** a luz de enchimento (vem de trás e reflecte para a câmara); null: não se monta */
  fill: { cor: string; intensidade: number } | null;
  /** o mapa de reflexos do estúdio: `paraTodos` dá-o à cena (clareia os não metais); sem isso só os metais o levam, como mapa próprio do material */
  ambiente: { paraTodos: boolean; intensidade: number };
}

export const ILUMINACOES: Readonly<Record<Iluminacao, ParametrosIluminacao>> = {
  estudio: {
    toneMapping: "aces", exposicao: 1.08,
    hemisferio: { ceu: "#fffcf3", chao: "#878e84", intensidade: 0.95 },
    key: { cor: "#fffcf2", intensidade: 2.8 },
    fill: { cor: "#d8e5e1", intensidade: 0.8 },
    ambiente: { paraTodos: true, intensidade: 1.05 },
  },
  fiel: {
    toneMapping: "nenhum", exposicao: 1,
    hemisferio: { ceu: "#ffffff", chao: "#878e84", intensidade: 2.08 },
    key: { cor: "#ffffff", intensidade: 1.4 },
    fill: null,
    ambiente: { paraTodos: false, intensidade: 1.05 },
  },
};

/** Sem pedir nada, a iluminação é a de sempre. */
export function resolverIluminacao(i: Iluminacao | undefined): ParametrosIluminacao {
  return ILUMINACOES[i ?? "estudio"];
}

/** Ganho difuso de cada luz por unidade de intensidade, em luz linear na face de cima (calibracao-r0.4.json). O «fiel» soma 1. */
export const GANHO_DIFUSO_POR_UNIDADE = { hemisferio: 0.317, key: 0.242, fill: 0.307, ambiente: 0.94 } as const;

/** A partir de que `metalness` um material conta como metal: sem ambiente na cena ficaria quase preto, por isso leva o mapa de reflexos. */
export const LIMITE_METAL_FIEL = 0.5;

/** Um metal sem mapa de reflexos próprio (o metal da zona com contraste, ambienteMetal.ts, já o tem e fica como está). */
export function precisaAmbienteDeMetal(m: { metalness?: number; envMap?: unknown }): boolean {
  return (m.metalness ?? 0) >= LIMITE_METAL_FIEL && !m.envMap;
}
