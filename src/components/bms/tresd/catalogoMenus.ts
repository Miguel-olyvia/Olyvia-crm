// BMLar Beta (21/12/2026): os menus do catálogo do modo «Construir», como nos jogos de construção: o mesmo catálogo visto por
// divisão (onde se usa), por função (o que é: assentos, mesas, arrumação…) e por negócio (o que um restaurante, uma loja, uma
// imobiliária… costuma ter). Puro: não importa three nem React.
import { CATEGORIAS, MODELOS, procurarModelos, type IdCategoria, type ModeloC } from "./catalogo";

export type TipoMenu = "divisao" | "funcao" | "negocio";
export const TIPOS_MENU: readonly { id: TipoMenu; nome: string }[] = [
  { id: "divisao", nome: "Divisão" },
  { id: "funcao", nome: "Função" },
  { id: "negocio", nome: "Negócio" },
];

// ---------------------------------------------------------------------------------------------------------------- função

export type IdFuncao =
  | "assentos" | "mesas" | "camas" | "arrumacao" | "eletrodomesticos" | "canalizacao" | "iluminacao" | "eletronica"
  | "plantas" | "decoracao" | "montras" | "divisorias" | "limpeza" | "carga" | "desporto" | "tecnico" | "exterior" | "outros";
export const FUNCOES: readonly { id: IdFuncao; nome: string }[] = [
  { id: "assentos", nome: "Assentos" },
  { id: "mesas", nome: "Mesas e balcões" },
  { id: "arrumacao", nome: "Arrumação" },
  { id: "eletrodomesticos", nome: "Eletrodomésticos" },
  { id: "canalizacao", nome: "Canalização" },
  { id: "camas", nome: "Camas e macas" },
  { id: "iluminacao", nome: "Iluminação" },
  { id: "eletronica", nome: "Eletrónica" },
  { id: "plantas", nome: "Plantas" },
  { id: "decoracao", nome: "Decoração" },
  { id: "montras", nome: "Montras e quadros" },
  { id: "divisorias", nome: "Divisórias e acessos" },
  { id: "limpeza", nome: "Limpeza e lixo" },
  { id: "carga", nome: "Carga e armazém" },
  { id: "desporto", nome: "Desporto" },
  { id: "tecnico", nome: "Técnico" },
  { id: "exterior", nome: "Exterior" },
  { id: "outros", nome: "Outros" },
];

/** Se o modelo é (pelo id, por uma palavra do id ou pelas palavras-chave) uma destas coisas («k_cadeirao_x» tem «cadeirao»). */
const e = (m: ModeloC, ...p: string[]) => {
  const partes = m.id.split("_");
  return p.some((x) => m.id === x || m.id.startsWith(`${x}_`) || (!x.includes("_") && partes.includes(x)) || (m.tags ?? []).includes(x));
};

/** A função de um modelo (uma só: a primeira regra que bate, por esta ordem). */
export function funcaoDoModelo(m: ModeloC): IdFuncao {
  if (m.categoria === "tecnico") return "tecnico";
  if (m.categoria === "exterior") return "exterior";
  if (m.categoria === "desporto") return "desporto";
  if (e(m, "sanita", "lavatorio", "lavatorios", "duche", "urinol", "banheira", "lava_loica", "bebedouro", "toalheiro", "fraldario")) return "canalizacao";
  if (e(m, "caixote", "caixote_wc", "limpeza", "balde", "sinal_piso", "ecoponto", "ecoponto_interior", "contentor", "lixo", "esfregona")) return "limpeza";
  if (e(m, "palete", "empilhador", "porta_paletes", "carrinho", "escadote", "cartao", "escadas")) return "carga";
  if (e(m, "quadro_branco", "quadro_menu", "montra", "montra_imoveis", "maqueta", "manequim")) return "montras";
  if (e(m, "cabine", "cabine_acustica", "biombo", "torniquete", "portico", "provador")) return "divisorias";
  if (e(m, "cama", "berco", "marquesa", "maca")) return "camas";
  if (e(m, "frigorifico", "fogao", "fritadeira", "forno", "microondas", "cafe_expresso", "vitrine", "minibar", "maquina", "maquina_lavar", "aspirador", "lavadora", "dispensador", "exaustor", "liquidificadora", "torradeira", "secador", "secador_maos", "triturador")) return "eletrodomesticos";
  if (e(m, "candeeiro", "luz", "iluminacao")) return "iluminacao";
  if (e(m, "cadeira", "cadeirao", "sofa", "poltrona", "pufe", "banco", "banco_alto", "dentista", "assento")) return "assentos";
  if (e(m, "mesa", "mesinha", "secretaria", "balcao", "bancada", "toucador")) return "mesas";
  if (e(m, "ecra", "tv", "televisao", "impressora", "computador", "coluna", "som")) return "eletronica";
  if (e(m, "armario", "estante", "cacifos", "arquivo", "prateleira", "roupeiro", "comoda", "garrafeira", "gondola", "expositor", "arara", "bloco_gavetas", "cofre", "aparador", "movel", "bengaleiro", "porta_malas")) return "arrumacao";
  if (e(m, "planta", "palmeira", "cato", "vaso", "jardim", "floreira")) return "plantas";
  if (m.categoria === "decoracao" || m.tapete) return "decoracao";
  return "outros";
}

// ---------------------------------------------------------------------------------------------------------------- negócio

export type IdNegocio = "escritorio" | "restaurante" | "loja" | "imobiliaria" | "hotel" | "clinica" | "ginasio" | "condominio";
interface Negocio {
  id: IdNegocio;
  nome: string;
  /** As divisões do catálogo que este negócio costuma ter. */
  categorias: readonly IdCategoria[];
  /** Modelos de outras divisões que também usa. */
  mais?: readonly string[];
  /** Modelos destas divisões que não lhe dizem respeito. */
  sem?: readonly string[];
}
export const NEGOCIOS: readonly Negocio[] = [
  { id: "escritorio", nome: "Escritórios", categorias: ["escritorio", "convivio", "wc", "decoracao", "tecnico", "servico"] },
  { id: "restaurante", nome: "Restaurantes e cafés", categorias: ["restauracao", "convivio", "wc", "decoracao", "tecnico", "servico"], mais: ["mesa_esplanada", "guarda_sol", "balcao_rececao"] },
  { id: "loja", nome: "Lojas", categorias: ["comercio", "wc", "decoracao", "tecnico", "servico"], sem: ["montra_imoveis", "maqueta"], mais: ["torniquete", "portico", "cadeira_visita"] },
  {
    id: "imobiliaria", nome: "Imobiliárias", categorias: ["comercio", "escritorio", "decoracao", "wc", "tecnico"],
    sem: ["balcao_loja", "gondola", "expositor_parede", "manequim", "arara_roupa", "provador"], mais: ["sofa", "poltrona", "mesa_centro", "cafe_expresso", "bebedouro"],
  },
  { id: "hotel", nome: "Hotéis e alojamento", categorias: ["quarto", "convivio", "wc", "restauracao", "decoracao", "servico", "tecnico"], mais: ["balcao_rececao", "cadeira_visita", "cacifos"] },
  { id: "clinica", nome: "Clínicas", categorias: ["saude", "wc", "decoracao", "tecnico"], mais: ["balcao_rececao", "cadeira_visita", "secretaria", "cadeira", "sofa", "bebedouro", "biombo", "arquivo"] },
  { id: "ginasio", nome: "Ginásios", categorias: ["desporto", "wc", "decoracao", "tecnico"], mais: ["balcao_rececao", "cacifos", "bebedouro", "banco_alto", "maquina_bebidas", "espelho"] },
  { id: "condominio", nome: "Condomínios", categorias: ["exterior", "servico", "tecnico", "decoracao"], mais: ["cacifos", "bengaleiro"] },
];

/** Se um modelo faz parte do que um negócio costuma ter. */
export function doNegocio(m: ModeloC, n: IdNegocio): boolean {
  const neg = NEGOCIOS.find((x) => x.id === n);
  if (!neg) return false;
  if (neg.mais?.includes(m.id)) return true;
  return neg.categorias.includes(m.categoria) && !neg.sem?.includes(m.id);
}

// ---------------------------------------------------------------------------------------------------------------- os menus

export interface Separador { id: string; nome: string }
/** Os separadores de cada menu (só os que têm modelos). */
export function separadoresDoMenu(t: TipoMenu): Separador[] {
  const visiveis = MODELOS.filter((m) => !m.oculto);
  if (t === "divisao") return CATEGORIAS.filter((c) => visiveis.some((m) => m.categoria === c.id));
  if (t === "funcao") return FUNCOES.filter((f) => visiveis.some((m) => funcaoDoModelo(m) === f.id));
  return NEGOCIOS.map(({ id, nome }) => ({ id, nome })).filter((n) => visiveis.some((m) => doNegocio(m, n.id as IdNegocio)));
}

/** Os modelos de um separador de um menu que batem com o texto (a pesquisa e a ordem são as de procurarModelos). */
export function modelosDoMenu(texto: string, t: TipoMenu, separador: string | null): ModeloC[] {
  if (t === "divisao") return procurarModelos(texto, (separador as IdCategoria | null) ?? null);
  const todos = procurarModelos(texto, null);
  if (!separador) return todos;
  if (t === "funcao") return todos.filter((m) => funcaoDoModelo(m) === separador);
  // num negócio, primeiro o que é dele (a cozinha num restaurante), depois o resto pela ordem das divisões
  const neg = NEGOCIOS.find((x) => x.id === separador);
  if (!neg) return [];
  const ordem = (m: ModeloC) => (neg.mais?.includes(m.id) ? neg.categorias.length : neg.categorias.indexOf(m.categoria));
  return todos.filter((m) => doNegocio(m, neg.id)).map((m, i) => ({ m, i, o: ordem(m) })).sort((a, b) => a.o - b.o || a.i - b.i).map((x) => x.m);
}
