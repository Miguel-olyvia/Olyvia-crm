// 30/11: a vista de partida da pré-visualização de um produto (a ficha, a vista de família e a miniatura da lista). Funções puras, sem three nem React.
// Uma torneira de lavatório não se vê como uma de duche, nem uma base de duche como um roupeiro: cada tipo tem um PERFIL (de onde se olha, se pousa numa bancada ou na parede, que parede a rodeia)
// e a câmara enquadra a caixa da peça com a MESMA margem em qualquer tamanho: a distância escala com a peça (homotetia), por isso uma torneira de 20 cm e um roupeiro de 2 m ocupam a mesma
// fracção do ecrã. Eixos do mundo (m): x largura, y altura, z profundidade; a frente da peça olha para +z.
import { caminhoDe, sem, type NoCat, type TipoMockup } from "./catalogo3d";

export type V3 = [number, number, number];
/** Uma caixa alinhada com os eixos: o centro e as meias-medidas (m). */
export interface CaixaM { centro: V3; meia: V3 }
/** De onde se olha: o azimute mede-se a partir de +z, a rodar para +x; a elevação, acima do horizonte. */
export interface AngulosVista { azimuteGraus: number; elevacaoGraus: number }
/** Uma caixa de cenário (a bancada, o bloco de louça): só geometria simples, mate, que recebe sombra e não faz. */
export interface CaixaContexto { centro: V3; tamanho: V3; cor: string }

/** O fov (graus) da câmara da ficha e da miniatura: o mesmo do Visualizador3D (câmara explícita). */
export const FOV_PREVIA_GRAUS = 35;
/** A margem: a peça ocupa, no máximo, 1/1,2 = 83 % do meio ecrã. */
export const MARGEM_PREVIA = 1.2;
export const DIST_MIN_M = 0.15, DIST_MAX_M = 25;
/** O zoom: não entra no objecto (um pouco mais do que o raio da caixa, e nunca a menos de 12 cm) e afasta-se, no máximo, 3 vezes a distância de partida. */
export const ZOOM_MIN_M = 0.12, FOLGA_RAIO = 1.1, ZOOM_AFASTAR = 3;
/** Nunca de cima a pique: com 90° o vector «direita» da câmara fica indefinido. */
export const ELEVACAO_MAX_GRAUS = 80;
/** Os cantos têm de ficar, no mínimo, a esta profundidade à frente da câmara (m). */
const PROFUNDIDADE_MIN_M = 0.05;

const RAD = Math.PI / 180;
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cruz = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unitario = (a: V3): V3 => { const n = Math.hypot(...a) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };
const limitar = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** O vector unitário do alvo para a câmara: (cos el · sen az, sen el, cos el · cos az), com a elevação entre 0 e 80°. */
export function direcaoDe(a: AngulosVista): V3 {
  const az = a.azimuteGraus * RAD, el = limitar(a.elevacaoGraus, 0, ELEVACAO_MAX_GRAUS) * RAD;
  return [Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)];
}

export interface Enquadramento { pos: V3; alvo: V3; dist: number; distMin: number; distMax: number; near: number; far: number }
export interface OpcoesEnquadramento { fovGraus: number; /** largura / altura do ecrã (omissão 1) */ aspeto?: number; /** omissão MARGEM_PREVIA */ margem?: number }

/**
 * A câmara que enquadra a caixa vista dos ângulos dados, em perspectiva e de forma exacta (cada um dos 8 cantos, não a esfera que os envolve): a menor distância a que todos
 * cabem com a margem. O canto limitante cai então a 1/margem do meio ecrã, seja a caixa de 15 cm ou de 2 m. O alvo é o centro da caixa.
 */
export function enquadrarCaixa(caixa: CaixaM, angulos: AngulosVista, op: OpcoesEnquadramento): Enquadramento {
  const margem = op.margem ?? MARGEM_PREVIA, aspeto = op.aspeto ?? 1;
  const d = direcaoDe(angulos), f: V3 = [-d[0], -d[1], -d[2]];
  const r = unitario(cruz(f, [0, 1, 0])), u = cruz(r, f);
  const tanV = Math.tan((op.fovGraus * RAD) / 2), tanH = tanV * aspeto;
  let necessaria = 0;
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) {
    const v: V3 = [sx * caixa.meia[0], sy * caixa.meia[1], sz * caixa.meia[2]];
    const a = dot(v, d);
    necessaria = Math.max(necessaria, a + (Math.abs(dot(v, r)) * margem) / tanH, a + (Math.abs(dot(v, u)) * margem) / tanV, a + PROFUNDIDADE_MIN_M);
  }
  const dist = limitar(necessaria, DIST_MIN_M, DIST_MAX_M);
  const alvo: V3 = [caixa.centro[0], caixa.centro[1], caixa.centro[2]];
  const pos: V3 = [alvo[0] + d[0] * dist, alvo[1] + d[1] * dist, alvo[2] + d[2] * dist];
  const raio = Math.hypot(...caixa.meia);
  return {
    pos, alvo, dist,
    distMin: Math.min(dist, Math.max(ZOOM_MIN_M, raio * FOLGA_RAIO)), distMax: dist * ZOOM_AFASTAR,
    near: Math.max(dist - 2 * raio, dist / 100), far: dist + 2 * raio,
  };
}

/** O que a câmara precisa para se refazer com outro aspeto: a caixa enquadrada e os ângulos de onde se olha. */
export interface VistaDaCaixa extends AngulosVista { caixa: CaixaM }
/** Uma câmara pedida ao Visualizador3D; com `vista` pode refazer-se para o aspeto do canvas (camaraParaAspeto). */
interface CamaraPedida { chave: string; pos: V3; alvo: V3; distMin?: number; distMax?: number; fov?: number; vista?: VistaDaCaixa }

/**
 * 30/11: o enquadramento assume um aspeto (largura / altura) e o contentor da ficha é largo (2 a 3): uma banheira de 1,7 m ou uma base de duche de 1,5 m ficavam pequenas com o aspeto 1.
 * Devolve a câmara refeita para o aspeto dado (a mesma caixa, os mesmos ângulos, o mesmo fov e a mesma margem), com os limites do zoom que lhe correspondem. Sem `vista` (a cena do
 * revestimento) devolve a mesma câmara.
 */
export function camaraParaAspeto<C extends CamaraPedida>(c: C, aspeto: number): C {
  if (!c.vista) return c;
  const e = enquadrarCaixa(c.vista.caixa, c.vista, { fovGraus: c.fov ?? FOV_PREVIA_GRAUS, aspeto });
  return { ...c, pos: e.pos, alvo: e.alvo, distMin: e.distMin, distMax: e.distMax };
}

/** O aspeto, entre 0,25 e 4, do canvas: largura / altura em passos de 0,05 para baixo (a peça cabe sempre e redimensionar um pouco não refaz a câmara). Tamanho por medir ou inválido: 1. */
export function aspetoDoCanvas(largura: number, altura: number): number {
  if (!Number.isFinite(largura) || !Number.isFinite(altura) || largura <= 0 || altura <= 0) return 1;
  return limitar(Math.floor((largura / altura) * 20 + 1e-9) / 20, 0.25, 4);
}

/* ------------------------------------------------------------------ os perfis */
export type IdPerfil =
  | "torneira_lavatorio" | "torneira_bide" | "torneira_cozinha" | "torneira_parede" | "coluna_duche" | "base_duche" | "banheira" | "louca" | "pousar" | "movel" | "parede" | "generico";

export interface ApoioPerfil { alturaM: number; profundidadeM: number; cor: string }
export interface PerfilVista {
  id: IdPerfil; azimuteGraus: number; elevacaoGraus: number;
  /** a caixa que se enquadra: a da peça, ou a da peça até ao chão (a coluna de duche e o resguardo vêem-se inteiros, com o chão) */
  caixa: "peca" | "peca_e_chao";
  /** a peça encosta à parede do fundo (a face da parede está em y = 0 do plano; a peça fica a `folgaParedeM` dela); sem encosto (só o genérico) fica ao centro da divisão, como sempre */
  encosto: boolean; folgaParedeM: number;
  /** o bloco em que a peça pousa (bancada, louça); a altura dele é a base da peça */
  apoio: ApoioPerfil | null;
  parede: "azulejo_branco" | "tinta_branca";
  /** «apoio»: a peça pousa na altura do apoio; «modelo»: a altura de sempre (peças de parede à altura de omissão, as de chão no chão) */
  base: "apoio" | "modelo";
}

/** A folga das peças de chão e de parede à parede do fundo: 1 cm (encostadas, sem as faces coincidentes). As que pousam numa bancada deixam mais, para a bica. */
const FOLGA_PAREDE_M = 0.01;
const BANCADA_LAVATORIO: ApoioPerfil = { alturaM: 0.85, profundidadeM: 0.55, cor: "#e6e2da" };
const perfil = (p: Omit<PerfilVista, "encosto" | "folgaParedeM" | "apoio" | "parede" | "base"> & Partial<PerfilVista>): PerfilVista =>
  ({ encosto: false, folgaParedeM: 0, apoio: null, parede: "azulejo_branco", base: "modelo", ...p });

/** A tabela: o ângulo, a caixa, o encosto, o apoio e a parede de cada perfil. O alvo é sempre o centro da caixa enquadrada. */
export const PERFIS: Readonly<Record<IdPerfil, PerfilVista>> = {
  torneira_lavatorio: perfil({ id: "torneira_lavatorio", azimuteGraus: 20, elevacaoGraus: 30, caixa: "peca", encosto: true, folgaParedeM: 0.05, apoio: BANCADA_LAVATORIO, base: "apoio" }),
  torneira_bide: perfil({ id: "torneira_bide", azimuteGraus: 20, elevacaoGraus: 30, caixa: "peca", encosto: true, folgaParedeM: 0.05, apoio: { alturaM: 0.4, profundidadeM: 0.55, cor: "#f4f6f7" }, base: "apoio" }),
  torneira_cozinha: perfil({ id: "torneira_cozinha", azimuteGraus: 25, elevacaoGraus: 28, caixa: "peca", encosto: true, folgaParedeM: 0.05, apoio: { alturaM: 0.9, profundidadeM: 0.6, cor: "#d8d1bb" }, parede: "tinta_branca", base: "apoio" }),
  torneira_parede: perfil({ id: "torneira_parede", azimuteGraus: 15, elevacaoGraus: 12, caixa: "peca", encosto: true, folgaParedeM: FOLGA_PAREDE_M }),
  coluna_duche: perfil({ id: "coluna_duche", azimuteGraus: 0, elevacaoGraus: 8, caixa: "peca_e_chao", encosto: true, folgaParedeM: FOLGA_PAREDE_M }),
  base_duche: perfil({ id: "base_duche", azimuteGraus: 30, elevacaoGraus: 55, caixa: "peca", encosto: true, folgaParedeM: FOLGA_PAREDE_M }),
  banheira: perfil({ id: "banheira", azimuteGraus: 35, elevacaoGraus: 35, caixa: "peca", encosto: true, folgaParedeM: FOLGA_PAREDE_M }),
  louca: perfil({ id: "louca", azimuteGraus: 40, elevacaoGraus: 25, caixa: "peca", encosto: true, folgaParedeM: FOLGA_PAREDE_M }),
  pousar: perfil({ id: "pousar", azimuteGraus: 25, elevacaoGraus: 30, caixa: "peca", encosto: true, folgaParedeM: 0.08, apoio: BANCADA_LAVATORIO, base: "apoio" }),
  movel: perfil({ id: "movel", azimuteGraus: 20, elevacaoGraus: 15, caixa: "peca", encosto: true, folgaParedeM: FOLGA_PAREDE_M, parede: "tinta_branca" }),
  parede: perfil({ id: "parede", azimuteGraus: 15, elevacaoGraus: 10, caixa: "peca", encosto: true, folgaParedeM: FOLGA_PAREDE_M, parede: "tinta_branca" }),
  // a diagonal de sempre ([1, 0,6, 1]): 45° de azimute e atan2(0,6, √2) ≈ 22,99° de elevação; a peça fica ao centro da divisão
  generico: perfil({ id: "generico", azimuteGraus: 45, elevacaoGraus: (Math.atan2(0.6, Math.SQRT2) * 180) / Math.PI, caixa: "peca", parede: "tinta_branca" }),
};

/** O perfil de cada tipo (completo: o compilador obriga a cobrir todos; o que não tem perfil próprio fica «generico»). A torneira refina-se em perfilDaPrevia. */
export const PERFIL_DO_TIPO: Readonly<Record<TipoMockup, IdPerfil>> = {
  torneira: "torneira_lavatorio", torneira_cozinha: "torneira_cozinha", coluna_duche: "coluna_duche", resguardo: "coluna_duche", base_duche: "base_duche", banheira: "banheira",
  sanita: "louca", sanita_suspensa: "louca", bide: "louca", lavatorio: "louca", lavatorio_pousar: "pousar",
  movel_lavatorio: "movel", movel: "movel", coluna: "movel", armario_alto: "movel", roupeiro: "movel", frigorifico: "movel", fogao: "movel", eletro: "movel", bancada: "movel", secretaria: "movel",
  espelho: "parede", armario_espelho: "parede", quadro: "parede", radiador: "parede", toalheiro: "parede", candeeiro: "parede", prateleira: "parede", acessorio: "parede",
  caixa: "generico", cama: "generico", sofa: "generico", mesa: "generico", porta: "generico", janela: "generico", tampo: "generico", placa: "generico", sifao: "generico", lava_loica: "generico",
};

/** O subtipo de uma torneira, pelo texto (já sem acentos nem maiúsculas): a primeira regra que bate. */
const SUBTIPO_TORNEIRA: ReadonlyArray<readonly [RegExp, IdPerfil]> = [
  [/chuveiro higien/, "torneira_parede"],
  [/\bbides?\b/, "torneira_bide"],
  [/lavatorio|lavabo|pe alto|bica alta/, "torneira_lavatorio"],
  [/cozinha|lava-loica|lava loica/, "torneira_cozinha"],
  // «banho» sozinho não conta: o caminho «Casa de banho / Torneiras» mandava as torneiras sem subtipo para a de duche; a de banheira lê-se por «banheira»
  [/duche|chuveiro|banheira|encastr|termostat/, "torneira_parede"],
];

/**
 * O perfil da pré-visualização: o do tipo, e para uma torneira o do subtipo, lido dos `textos` pela ordem de fonte de tipoMockupDe (subcategoria, nome, caminho da árvore);
 * dentro de cada fonte vale a primeira regra que bate, e a primeira fonte que bate manda. Nenhuma bate: torneira de lavatório.
 */
export function perfilDaPrevia(tipo: TipoMockup, textos: readonly string[] = []): PerfilVista {
  if (tipo !== "torneira") return PERFIS[PERFIL_DO_TIPO[tipo]];
  for (const t of textos) {
    const s = sem(t);
    if (!s) continue;
    for (const [re, id] of SUBTIPO_TORNEIRA) if (re.test(s)) return PERFIS[id];
  }
  return PERFIS.torneira_lavatorio;
}

/** Os textos de onde se lê o subtipo (a mesma lista na ficha, na família e na miniatura): subcategoria, nome e caminho da árvore. */
export function textosDoProduto({ sub, nome, arvore, no }: { sub?: string | null; nome: string; arvore: readonly NoCat[]; no: string | null }): string[] {
  return [sub ?? "", nome, caminhoDe(arvore, no)];
}
