// BMLar Beta (18/12/2026): que modelo do catálogo desenha cada equipamento, pelas palavras da ficha (categoria, subcategoria e
// nome). A «forma» de regrasPlanta só conhece sete desenhos (um chiller e um split eram ambos «AVAC»); aqui cada equipamento fica
// com o modelo que se parece com ele. Puro: não importa three nem regrasPlanta (só o catálogo, que também é puro). Sem regra que sirva devolve null e quem chama usa
// o modelo da forma.
// As regras leem-se por ordem: as mais específicas primeiro («bomba de calor» antes de «bomba», «unidade exterior» antes de «AVAC»).

import { MODELOS, modeloPorId } from "./catalogo";

const semAcentos = (s: string): string => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/** [o que se procura no texto sem acentos, o id do modelo no catálogo]. Os ids nunca mudam (ficam gravados nas plantas). */
export const REGRAS_MODELO_DO_ATIVO: readonly (readonly [RegExp, string])[] = [
  [/unidade exterior|condensadora|compressor exterior/, "ac_exterior"],
  [/\bsplit\b|ar condicionado de parede|ar condicionado mural|fan[\s-]?coil|ventiloconvector/, "split_parede"],
  [/chiller|grupo de frio|arrefecedor/, "chiller"],
  [/caldeira|esquentador/, "caldeira"],
  [/termoacumulador|cilindro|\baqs\b|agua quente/, "termoacumulador"],
  [/deposito|reservatorio|cisterna/, "deposito_agua"],
  [/bomba de calor/, "avac"],
  [/\bbombas?\b|bombagem|hidropressor|pressurizacao/, "bomba"],
  [/gerador|eletrogeneo/, "gerador"],
  [/posto de transformacao|transformador|\bpt\b/, "posto_transformacao"],
  [/\bups\b|no[\s-]?break|bateria/, "ups"],
  [/bastidor|\brack\b|servidor|data ?center/, "bastidor_servidores"],
  [/router|wi[\s-]?fi|access point|ponto de acesso|\bswitch\b/, "router"],
  [/hidrante|marco de incendio/, "hidrante"],
  [/central de incendio|central de detec|\bsadi\b/, "central_incendio"],
  [/boca de incendio|carretel|\bria\b/, "boca_incendio"],
  [/sprinkler|aspersor/, "sprinkler"],
  [/sirene/, "sirene_alarme"],
  [/botao de alarme|botoneira/, "botao_alarme"],
  [/detec?tor/, "detetor_fumo"],
  [/extintor/, "extintor"],
  [/camara|cctv|videovigilancia/, "camara"],
  [/painel solar|paineis solares|fotovoltaic/, "painel_solar"],
  [/carregador|posto de carregamento|wallbox/, "posto_carregamento"],
  [/desfibrilh|\bdae\b|\bdea\b/, "desfibrilhador"],
  [/primeiros socorros/, "primeiros_socorros"],
  [/luz(es)? de emergencia|iluminacao de emergencia|bloco autonomo/, "luz_emergencia"],
  [/sinal de saida|saida de emergencia|sinaletica/, "sinal_saida"],
  [/luminaria|iluminacao|lampada/, "luminaria"],
  [/elevador|ascensor|monta[\s-]?cargas/, "elevador"],
  [/contador/, "contador"],
  [/quadro|\bqe\b|\bqgbt\b|disjuntor/, "quadro_eletrico"],
  [/controlo de acessos|leitor de (acessos|cartoes)|intercomunicador|video ?porteiro/, "leitor_acessos"],
  [/torniquete/, "torniquete"],
  [/cancela|barreira/, "cancela"],
  [/portas? automaticas?|porta de correr/, "porta_automatica"],
  [/portao|portoes/, "portao_garagem"],
  [/\buta\b|tratamento de ar/, "uta"],
  [/extrator|extracao|exaustao|ventilador/, "ventilador_cobertura"],
  [/bebedouro|dispensador de agua/, "bebedouro"],
  [/avac|ar condicionado|climatiz|\bvrv\b|\bvrf\b|ventila/, "avac"],
];

/** A categoria (por palavras) da ficha de um equipamento criado a partir de um modelo do catálogo. */
const CATEGORIA_DO_MODELO: Readonly<Record<string, string>> = {
  avac: "AVAC", split_parede: "AVAC", ac_exterior: "AVAC", chiller: "AVAC", caldeira: "AVAC", uta: "AVAC", ventilador_cobertura: "AVAC",
  termoacumulador: "Águas", bomba: "Águas", deposito_agua: "Águas", bebedouro: "Águas",
  quadro_eletrico: "Eletricidade", ups: "Eletricidade", gerador: "Eletricidade", posto_transformacao: "Eletricidade", painel_solar: "Eletricidade",
  posto_carregamento: "Eletricidade", luminaria: "Eletricidade", luz_emergencia: "Eletricidade", contador: "Eletricidade",
  elevador: "Elevadores",
  extintor: "Segurança contra incêndio", central_incendio: "Segurança contra incêndio", boca_incendio: "Segurança contra incêndio",
  detetor_fumo: "Segurança contra incêndio", sprinkler: "Segurança contra incêndio", sirene_alarme: "Segurança contra incêndio",
  botao_alarme: "Segurança contra incêndio", hidrante: "Segurança contra incêndio", sinal_saida: "Segurança contra incêndio",
  camara: "Segurança e acessos", leitor_acessos: "Segurança e acessos", cancela: "Segurança e acessos", portao_garagem: "Segurança e acessos",
  porta_automatica: "Segurança e acessos", torniquete: "Segurança e acessos",
  bastidor_servidores: "Informática", router: "Informática",
  desfibrilhador: "Saúde e emergência", primeiros_socorros: "Saúde e emergência",
};
/** O modelo do catálogo de onde nasceu uma peça à medida, ou ele próprio. */
const doCatalogo = (id: string): string => modeloPorId(id)?.base ?? id;
export function categoriaDoModelo(modelo: string): string | null {
  const id = doCatalogo(modelo);
  return Object.prototype.hasOwnProperty.call(CATEGORIA_DO_MODELO, id) ? CATEGORIA_DO_MODELO[id] : null;
}

/**
 * As peças de decoração que também são equipamentos a sério: postas no desenho são só móveis, mas podem registar-se como ativos
 * (22/12/2026). O que não está aqui nem na lista dos técnicos (cadeiras, mesas, plantas…) nunca vira ativo.
 */
const CATEGORIA_DO_OBJETO: Readonly<Record<string, string>> = {
  ...Object.fromEntries(["impressora", "ecra_reunioes", "k_monitor", "k_portatil", "tv_movel", "k_televisao", "k_coluna_som", "k_coluna_som_pequena"].map((id) => [id, "Eletrónica"])),
  ...Object.fromEntries(["triturador", "frigorifico", "maquina_cafe", "cafe_expresso", "microondas", "maquina_bebidas", "k_fogao", "k_placa_forno", "k_exaustor", "k_exaustor_grande", "k_frigorifico_americano",
    "k_frigorifico_encastrado", "k_micro_ondas", "k_liquidificadora", "k_torradeira", "minibar", "lavadora", "maquina_lavar", "k_maquina_secar", "k_lavar_secar_coluna", "fogao_industrial", "fritadeira",
    "maquina_loica", "vitrine_bolos", "aspirador"].map((id) => [id, "Eletrodomésticos"])),
  ...Object.fromEntries(["secador_maos", "dispensador_sabao", "dispensador_papel", "lava_loica", "sanita", "lavatorio", "duche", "urinol", "lavatorio_duplo", "banheira", "toalheiro", "fraldario", "k_sanita_quadrada",
    "k_lavatorio_movel", "k_duche_redondo", "aquario"].map((id) => [id, "Canalização e sanitários"])),
  portico: "Segurança e acessos", passadeira_corrida: "Ginásio", bicicleta_estatica: "Ginásio", empilhador: "Armazém", bastidor: "Informática",
};
/** A categoria com que um objeto do desenho se regista como ativo; `null` se não faz sentido registá-lo. */
export function categoriaRegistavel(modelo: string): string | null {
  const id = doCatalogo(modelo);
  return categoriaDoModelo(id) ?? (Object.prototype.hasOwnProperty.call(CATEGORIA_DO_OBJETO, id) ? CATEGORIA_DO_OBJETO[id]! : null);
}

/** Os equipamentos do catálogo pelo nome (sem acentos): a subcategoria de um equipamento criado no editor é o nome do modelo. */
let porNome: Map<string, string> | null = null;
function idPeloNome(texto: string): string | null {
  porNome ??= new Map(MODELOS.filter((m) => !m.oculto && !!categoriaRegistavel(m.id)).map((m) => [semAcentos(m.nome), m.id]));
  return porNome.get(texto) ?? null;
}

/** O id do modelo do catálogo que desenha este equipamento, ou null (espaços, postos e o que não se reconhece). */
export function idModeloDoAtivo(a: { tipo?: string | null; categoria?: string | null; subcategoria?: string | null; nome?: string | null }): string | null {
  if (a.tipo && a.tipo !== "equipamento") return null;
  // criado no editor: a subcategoria é o nome exato do modelo escolhido, e esse ganha a tudo o resto
  const exato = a.subcategoria ? idPeloNome(semAcentos(a.subcategoria.trim())) : null;
  if (exato) return exato;
  // a subcategoria e o nome dizem mais do que a categoria («AVAC» › «Chiller»): procura-se primeiro neles
  const fino = semAcentos([a.subcategoria, a.nome].filter(Boolean).join(" "));
  const largo = semAcentos(a.categoria ?? "");
  for (const texto of [fino, largo]) {
    if (!texto) continue;
    for (const [re, id] of REGRAS_MODELO_DO_ATIVO) if (re.test(texto)) return id;
  }
  return null;
}
