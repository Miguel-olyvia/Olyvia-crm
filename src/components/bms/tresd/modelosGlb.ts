// BMLar Beta: o catálogo dos modelos em ficheiro (GLB em public/bmg-modelos). Puro: não importa three.
// Duas origens: o Furniture Kit da Kenney (CC0, cores lisas) para mobilar, e 20 modelos de equipamento técnico gerados com IA.
// As medidas no mundo (larg, prof, alt) saem da caixa nativa de cada ficheiro (modelosGlb.gerado.ts, escrito por
// scripts/bmg-modelos.mjs) vezes a escala, depois de rodar a frente para z positivo. Os ids ficam gravados nas plantas:
// NUNCA se muda nem se apaga um id que já exista; acrescenta-se.
import type { IdCategoria } from "./catalogo";
import { CAIXAS_GLB } from "./modelosGlb.gerado";

export interface ModeloGlb {
  /** Estável, minúsculas e sublinhados: «k_sofa», «ia_avac». */
  id: string;
  /** Como aparece no catálogo, em português de Portugal. */
  nome: string;
  categoria: IdCategoria;
  /** Endereço do ficheiro: «/bmg-modelos/kenney/loungeSofa.glb». */
  ficheiro: string;
  /** Metros, no mundo, já com a escala e a rotação de frente aplicadas: largura (x), profundidade (z) e altura (y). */
  larg: number;
  prof: number;
  alt: number;
  /** Multiplica as unidades nativas do ficheiro. */
  escala: number;
  /** Graus a rodar o ficheiro à volta do eixo vertical (rotation.y do three) para a frente ficar em z positivo. */
  rotY: number;
  /** Centro (x, z) e base (y) da caixa nativa, nas unidades do ficheiro: para centrar na origem e assentar no chão. */
  cx: number;
  cz: number;
  y0: number;
  /** Encosta-se à parede mais próxima, de costas para ela (as costas ficam no lado de z negativo). */
  encosto?: "parede";
  /** Fica no chão por baixo dos outros (tapetes): não ocupa lugar nem choca com nada. */
  tapete?: boolean;
  /** Palavras para a pesquisa, em minúsculas e sem acentos. */
  tags: readonly string[];
  /** A forma de ativo (regrasPlanta.Forma) que este modelo desenha, nos de IA: avac, elevador, quadro, extintor, ups. */
  forma?: string;
  /** O id de um modelo do catálogo antigo (catalogo.ts) que este substitui com vantagem. */
  substitui?: string;
  /** Altura sugerida da base acima do chão, em metros, nos que se penduram na parede (espelhos, armários de cima, split). */
  elev?: number;
  /** A miniatura já feita (imagem pequena em public/bmg-modelos/miniaturas): o catálogo usa-a sem descarregar o ficheiro. */
  miniatura?: string;
  origem: "kenney" | "ia";
}

/** Escala única do Furniture Kit: 1 unidade do ficheiro = 2 m (secretária 0,77 m, bancada 0,9 m, frigorífico 1,84 m). */
export const ESCALA_KENNEY = 2;

type Extra = Partial<Pick<ModeloGlb, "encosto" | "tapete" | "forma" | "substitui" | "elev">>;
const cm = (v: number) => Math.round(v * 100) / 100;

/** Monta um modelo a partir da caixa nativa do ficheiro. Lança erro se o ficheiro não estiver no ficheiro gerado. */
function montar(origem: "kenney" | "ia", nomeFicheiro: string, id: string, nome: string, categoria: IdCategoria, tags: readonly string[],
  medida: { escala: number } | { alt: number }, rotY: number, extra: Extra = {}): ModeloGlb {
  const ficheiro = `/bmg-modelos/${origem}/${nomeFicheiro}.glb`;
  const caixa = CAIXAS_GLB[ficheiro];
  if (!caixa) throw new Error(`modelosGlb: falta ${ficheiro} em modelosGlb.gerado.ts (correr node scripts/bmg-modelos.mjs)`);
  const [x0, y0, z0] = caixa.min;
  const [x1, y1, z1] = caixa.max;
  const escala = "escala" in medida ? medida.escala : Math.round((medida.alt / (y1 - y0)) * 10000) / 10000;
  const troca = Math.abs(rotY % 180) === 90;
  const lx = (x1 - x0) * escala, lz = (z1 - z0) * escala;
  return {
    id, nome, categoria, ficheiro, escala, rotY, tags, origem, ...extra,
    larg: cm(troca ? lz : lx), prof: cm(troca ? lx : lz), alt: cm((y1 - y0) * escala),
    cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, y0,
  };
}

// Kenney: a frente de cada peça está em z positivo no ficheiro (rotY 0), salvo as exceções marcadas.
const k = (f: string, id: string, nome: string, categoria: IdCategoria, tags: readonly string[], extra: Extra = {}, rotY = 0) =>
  montar("kenney", f, `k_${id}`, nome, categoria, tags, { escala: ESCALA_KENNEY }, rotY, extra);
// IA: a altura real decide a escala; a frente varia de ficheiro para ficheiro (rotY verificado um a um na bancada).
// Os de IA pesam ~400 KB cada: a miniatura do catálogo é um ficheiro à parte (Miniatura.tsx; feitas na bancada, ver
// scripts/bmg-modelos.mjs), para o catálogo não descarregar 8,5 MB só para mostrar os botões.
const ia = (f: string, nome: string, alt: number, rotY: number, tags: readonly string[], extra: Extra = {}, categoria: IdCategoria = "tecnico") =>
  ({ ...montar("ia", f, `ia_${f}`, nome, categoria, tags, { alt }, rotY, extra), miniatura: `/bmg-modelos/miniaturas/ia_${f}.webp` });

const PAREDE = { encosto: "parede" } as const;

export const MODELOS_GLB: readonly ModeloGlb[] = [
  // ---------------------------------------------------------------- escritório
  k("desk", "secretaria", "Secretária", "escritorio", ["mesa", "trabalho", "escritorio", "secretaria"], { substitui: "secretaria" }),
  k("deskCorner", "secretaria_canto", "Secretária de canto", "escritorio", ["mesa", "canto", "trabalho", "l"], { substitui: "secretaria_l" }),
  k("chairDesk", "cadeira_escritorio", "Cadeira de escritório", "escritorio", ["cadeira", "rodas", "giratoria", "trabalho"], { substitui: "cadeira" }),
  k("computerScreen", "monitor", "Monitor", "escritorio", ["ecra", "computador", "pc", "monitor"]),
  k("laptop", "portatil", "Portátil", "escritorio", ["computador", "portatil", "laptop", "pc"]),
  k("bookcaseOpen", "estante", "Estante", "escritorio", ["estante", "prateleiras", "livros", "arquivo"], { substitui: "estante" }),
  k("bookcaseOpenLow", "estante_baixa", "Estante baixa", "escritorio", ["estante", "prateleiras", "baixa"]),
  k("bookcaseClosed", "estante_fechada", "Estante fechada", "escritorio", ["estante", "armario", "arquivo"]),
  k("bookcaseClosedDoors", "armario_portas", "Armário de portas", "escritorio", ["armario", "portas", "arquivo", "arrumacao"], { substitui: "armario" }),
  k("bookcaseClosedWide", "estante_larga", "Estante larga", "escritorio", ["estante", "larga", "arquivo"]),

  // ---------------------------------------------------------------- copa e estar
  k("loungeSofa", "sofa", "Sofá de três lugares", "convivio", ["sofa", "estar", "espera", "sala"], { substitui: "sofa" }),
  k("loungeSofaLong", "sofa_chaise", "Sofá com chaise longue", "convivio", ["sofa", "chaise", "estar"]),
  k("loungeSofaCorner", "sofa_canto", "Sofá de canto", "convivio", ["sofa", "canto", "estar"], { substitui: "sofa_canto" }),
  k("loungeSofaOttoman", "pufe", "Pufe", "convivio", ["pufe", "banco", "estar"], { substitui: "pufe" }),
  k("loungeDesignSofa", "sofa_design", "Sofá de design", "convivio", ["sofa", "design", "moderno", "espera"]),
  k("loungeDesignSofaCorner", "sofa_design_canto", "Sofá de canto de design", "convivio", ["sofa", "canto", "design"]),
  k("loungeChair", "poltrona", "Poltrona", "convivio", ["poltrona", "cadeirao", "estar", "espera"], { substitui: "poltrona" }),
  k("loungeDesignChair", "poltrona_design", "Poltrona de design", "convivio", ["poltrona", "design", "moderna"]),
  k("loungeChairRelax", "cadeirao_reclinavel", "Cadeirão reclinável", "convivio", ["cadeirao", "reclinavel", "descanso"]),
  k("table", "mesa", "Mesa", "convivio", ["mesa", "refeicoes", "refeitorio", "copa"], { substitui: "mesa_refeicao" }),
  k("tableCloth", "mesa_toalha", "Mesa com toalha", "convivio", ["mesa", "toalha", "refeicoes"]),
  k("tableGlass", "mesa_vidro", "Mesa de vidro", "convivio", ["mesa", "vidro", "reunioes"]),
  k("tableCross", "mesa_pes_cruzados", "Mesa de pés cruzados", "convivio", ["mesa", "madeira", "refeicoes"]),
  k("tableCrossCloth", "mesa_pes_cruzados_toalha", "Mesa de pés cruzados com toalha", "convivio", ["mesa", "toalha"]),
  k("tableRound", "mesa_redonda", "Mesa redonda", "convivio", ["mesa", "redonda", "reunioes", "cafe"], { substitui: "mesa_redonda" }),
  k("tableCoffee", "mesa_centro", "Mesa de centro", "convivio", ["mesa", "centro", "baixa", "sala"], { substitui: "mesa_centro" }),
  k("tableCoffeeSquare", "mesa_centro_quadrada", "Mesa de centro quadrada", "convivio", ["mesa", "centro", "quadrada"]),
  k("tableCoffeeGlass", "mesa_centro_vidro", "Mesa de centro de vidro", "convivio", ["mesa", "centro", "vidro"]),
  k("tableCoffeeGlassSquare", "mesa_centro_vidro_quadrada", "Mesa de centro de vidro quadrada", "convivio", ["mesa", "centro", "vidro", "quadrada"]),
  k("sideTable", "aparador", "Aparador", "convivio", ["aparador", "consola", "movel"]),
  k("sideTableDrawers", "aparador_gavetas", "Aparador com gavetas", "convivio", ["aparador", "gavetas", "comoda"]),
  k("chair", "cadeira_madeira", "Cadeira de madeira", "convivio", ["cadeira", "madeira", "refeicoes"], { substitui: "cadeira_copa" }),
  k("chairCushion", "cadeira_almofada", "Cadeira com almofada", "convivio", ["cadeira", "almofada", "estofada"]),
  k("chairModernCushion", "cadeira_moderna", "Cadeira moderna", "convivio", ["cadeira", "moderna"]),
  k("chairModernFrameCushion", "cadeira_metal", "Cadeira de estrutura metálica", "convivio", ["cadeira", "metal", "moderna"]),
  k("chairRounded", "cadeira_redonda", "Cadeira de costas redondas", "convivio", ["cadeira", "redonda"]),
  k("bench", "banco_corrido", "Banco corrido", "convivio", ["banco", "corrido", "madeira"]),
  k("benchCushion", "banco_almofada", "Banco com almofada", "convivio", ["banco", "almofada"]),
  k("benchCushionLow", "banco_baixo", "Banco baixo com almofada", "convivio", ["banco", "baixo", "almofada"]),
  k("stoolBar", "banco_alto", "Banco alto", "convivio", ["banco", "alto", "bar", "balcao"], { substitui: "banco_alto" }),
  k("stoolBarSquare", "banco_alto_quadrado", "Banco alto quadrado", "convivio", ["banco", "alto", "bar"]),
  k("cabinetTelevision", "movel_tv", "Móvel de televisão", "convivio", ["movel", "televisao", "tv"]),
  k("cabinetTelevisionDoors", "movel_tv_portas", "Móvel de televisão com portas", "convivio", ["movel", "televisao", "tv", "portas"]),
  k("televisionModern", "televisao", "Televisão", "convivio", ["televisao", "tv", "ecra"]),
  k("speaker", "coluna_som", "Coluna de som", "convivio", ["coluna", "som", "musica"]),
  k("speakerSmall", "coluna_som_pequena", "Coluna de som pequena", "convivio", ["coluna", "som", "pequena"]),
  k("kitchenCabinet", "movel_cozinha", "Móvel de cozinha", "convivio", ["cozinha", "copa", "bancada", "movel"]),
  k("kitchenCabinetDrawer", "movel_cozinha_gavetas", "Móvel de cozinha com gavetas", "convivio", ["cozinha", "copa", "gavetas"]),
  k("kitchenCabinetCornerInner", "movel_cozinha_canto", "Móvel de cozinha de canto", "convivio", ["cozinha", "copa", "canto"]),
  k("kitchenCabinetCornerRound", "movel_cozinha_canto_redondo", "Móvel de cozinha de canto redondo", "convivio", ["cozinha", "copa", "canto", "redondo"]),
  k("kitchenSink", "lava_loica", "Lava-loiça", "convivio", ["lava", "loica", "cozinha", "copa", "pia"], { substitui: "lava_loica" }),
  k("kitchenStove", "fogao", "Fogão", "convivio", ["fogao", "forno", "cozinha"]),
  k("kitchenStoveElectric", "placa_forno", "Placa elétrica com forno", "convivio", ["placa", "eletrica", "forno", "cozinha"]),
  k("kitchenCabinetUpper", "armario_parede", "Armário de parede", "convivio", ["armario", "parede", "cozinha", "cima"], { ...PAREDE, elev: 1.4 }),
  k("kitchenCabinetUpperDouble", "armario_parede_duplo", "Armário de parede de duas portas", "convivio", ["armario", "parede", "cozinha", "duplo"], { ...PAREDE, elev: 1.4 }),
  k("kitchenCabinetUpperLow", "armario_parede_baixo", "Armário de parede baixo", "convivio", ["armario", "parede", "cozinha", "baixo"], { ...PAREDE, elev: 1.8 }),
  k("kitchenCabinetUpperCorner", "armario_parede_canto", "Armário de parede de canto", "convivio", ["armario", "parede", "canto"], { ...PAREDE, elev: 1.4 }),
  k("hoodModern", "exaustor", "Exaustor", "convivio", ["exaustor", "chamine", "cozinha"], { ...PAREDE, elev: 1.4 }),
  k("hoodLarge", "exaustor_grande", "Exaustor grande", "convivio", ["exaustor", "chamine", "cozinha"], { ...PAREDE, elev: 1.4 }),
  k("kitchenBar", "balcao_bar", "Balcão de bar", "convivio", ["balcao", "bar", "copa"]),
  k("kitchenBarEnd", "balcao_bar_topo", "Topo de balcão de bar", "convivio", ["balcao", "bar", "topo"]),
  k("kitchenFridge", "frigorifico", "Frigorífico", "convivio", ["frigorifico", "frio", "copa", "cozinha"], { substitui: "frigorifico" }),
  k("kitchenFridgeLarge", "frigorifico_americano", "Frigorífico americano", "convivio", ["frigorifico", "americano", "grande"]),
  k("kitchenFridgeSmall", "frigorifico_pequeno", "Frigorífico pequeno", "convivio", ["frigorifico", "pequeno", "minibar"], { substitui: "minibar" }),
  k("kitchenFridgeBuiltIn", "frigorifico_encastrado", "Frigorífico encastrado", "convivio", ["frigorifico", "encastrado"]),
  k("kitchenMicrowave", "micro_ondas", "Micro-ondas", "convivio", ["micro", "ondas", "microondas", "aquecer"]),
  k("kitchenCoffeeMachine", "maquina_cafe_balcao", "Máquina de café", "convivio", ["cafe", "maquina", "expresso"], { substitui: "cafe_expresso" }),
  k("kitchenBlender", "liquidificadora", "Liquidificadora", "convivio", ["liquidificadora", "batedora", "cozinha"]),
  k("toaster", "torradeira", "Torradeira", "convivio", ["torradeira", "pequeno", "almoco"]),

  // ---------------------------------------------------------------- casa de banho
  k("toilet", "sanita", "Sanita", "wc", ["sanita", "wc", "retrete", "sanitario"], { ...PAREDE, substitui: "sanita" }),
  k("toiletSquare", "sanita_quadrada", "Sanita quadrada", "wc", ["sanita", "wc", "quadrada"], PAREDE),
  k("bathroomSink", "lavatorio", "Lavatório de coluna", "wc", ["lavatorio", "lavabo", "wc", "coluna"], { ...PAREDE, substitui: "lavatorio" }),
  k("bathroomSinkSquare", "lavatorio_movel", "Lavatório com móvel", "wc", ["lavatorio", "lavabo", "movel"], PAREDE),
  k("bathroomCabinetDrawer", "movel_wc_gavetas", "Móvel de casa de banho com gavetas", "wc", ["movel", "gavetas", "wc"], PAREDE),
  k("bathroomCabinet", "armario_wc", "Armário de casa de banho", "wc", ["armario", "wc", "parede"], { ...PAREDE, elev: 1.2 }),
  k("bathroomMirror", "espelho", "Espelho", "wc", ["espelho", "wc", "parede"], { ...PAREDE, elev: 1.1, substitui: "espelho" }),
  k("shower", "duche", "Duche de canto", "wc", ["duche", "chuveiro", "polibanho", "canto"], { substitui: "duche" }),
  k("showerRound", "duche_redondo", "Duche de canto redondo", "wc", ["duche", "chuveiro", "redondo"]),
  k("bathtub", "banheira", "Banheira", "wc", ["banheira", "banho"], { substitui: "banheira" }),

  // ---------------------------------------------------------------- quarto
  k("bedDouble", "cama_casal", "Cama de casal", "quarto", ["cama", "casal", "dupla"], { substitui: "cama" }),
  k("bedSingle", "cama_solteiro", "Cama de solteiro", "quarto", ["cama", "solteiro", "individual"], { substitui: "cama_solteiro" }),
  k("bedBunk", "beliche", "Beliche", "quarto", ["beliche", "cama", "dormitorio"]),
  k("cabinetBed", "mesa_cabeceira", "Mesa de cabeceira", "quarto", ["mesa", "cabeceira", "mesinha"], { substitui: "mesa_cabeceira" }),
  k("cabinetBedDrawer", "mesa_cabeceira_gaveta", "Mesa de cabeceira com gaveta", "quarto", ["mesa", "cabeceira", "gaveta"]),
  k("cabinetBedDrawerTable", "mesinha_gaveta", "Mesinha com gaveta", "quarto", ["mesinha", "gaveta", "cabeceira"]),

  // ---------------------------------------------------------------- serviço
  k("trashcan", "caixote", "Caixote do lixo", "servico", ["lixo", "caixote", "papeleira", "residuos"], { substitui: "caixote" }),
  k("cardboardBoxClosed", "caixa_cartao", "Caixa de cartão", "servico", ["caixa", "cartao", "armazem", "encomenda"]),
  k("cardboardBoxOpen", "caixa_cartao_aberta", "Caixa de cartão aberta", "servico", ["caixa", "cartao", "aberta"]),
  k("washer", "maquina_lavar", "Máquina de lavar roupa", "servico", ["maquina", "lavar", "roupa", "lavandaria"], { substitui: "maquina_lavar" }),
  k("dryer", "maquina_secar", "Máquina de secar roupa", "servico", ["maquina", "secar", "roupa", "lavandaria"]),
  k("washerDryerStacked", "lavar_secar_coluna", "Máquina de lavar e secar em coluna", "servico", ["maquina", "lavar", "secar", "coluna", "lavandaria"]),

  // ---------------------------------------------------------------- decoração
  k("pottedPlant", "planta", "Planta em vaso", "decoracao", ["planta", "vaso", "verde"], { substitui: "planta" }),
  k("plantSmall1", "planta_pequena", "Planta pequena", "decoracao", ["planta", "pequena", "vaso"], { substitui: "planta_pequena" }),
  k("plantSmall2", "planta_pequena_2", "Planta pequena redonda", "decoracao", ["planta", "pequena", "vaso"]),
  k("plantSmall3", "suculenta", "Suculenta", "decoracao", ["planta", "suculenta", "cato", "vaso"], { substitui: "cato" }),
  k("lampSquareFloor", "candeeiro_pe", "Candeeiro de pé", "decoracao", ["candeeiro", "luz", "pe"], { substitui: "candeeiro_pe" }),
  k("lampRoundFloor", "candeeiro_pe_redondo", "Candeeiro de pé redondo", "decoracao", ["candeeiro", "luz", "pe", "redondo"]),
  k("lampSquareTable", "candeeiro_mesa", "Candeeiro de mesa", "decoracao", ["candeeiro", "luz", "mesa"]),
  k("lampRoundTable", "candeeiro_mesa_redondo", "Candeeiro de mesa redondo", "decoracao", ["candeeiro", "luz", "mesa", "redondo"]),
  k("lampWall", "candeeiro_parede", "Candeeiro de parede", "decoracao", ["candeeiro", "luz", "parede", "aplique"], { ...PAREDE, elev: 1.8 }),
  k("coatRackStanding", "bengaleiro", "Bengaleiro", "decoracao", ["bengaleiro", "cabide", "casacos"], { substitui: "bengaleiro" }),
  k("coatRack", "cabide_parede", "Cabide de parede", "decoracao", ["cabide", "parede", "casacos"], { ...PAREDE, elev: 1.5 }),
  k("rugRectangle", "tapete", "Tapete retangular", "decoracao", ["tapete", "carpete", "retangular"], { tapete: true, substitui: "tapete_retangular" }),
  k("rugRounded", "tapete_cantos_redondos", "Tapete de cantos redondos", "decoracao", ["tapete", "carpete"], { tapete: true }),
  k("rugSquare", "tapete_quadrado", "Tapete quadrado", "decoracao", ["tapete", "carpete", "quadrado"], { tapete: true }),
  k("rugRound", "tapete_redondo", "Tapete redondo", "decoracao", ["tapete", "carpete", "redondo"], { tapete: true, substitui: "tapete_redondo" }),
  k("rugDoormat", "tapete_entrada", "Tapete de entrada", "decoracao", ["tapete", "capacho", "entrada"], { tapete: true, substitui: "tapete_entrada" }),

  // ---------------------------------------------------------------- equipamento técnico (IA)
  ia("avac", "Unidade de climatização", 1.0, 0, ["avac", "ar", "condicionado", "climatizacao", "uta", "fancoil"], { forma: "avac", substitui: "avac" }),
  ia("split", "Ar condicionado de parede", 0.3, 0, ["ar", "condicionado", "split", "climatizacao", "parede"], { ...PAREDE, elev: 2.1, substitui: "split_parede" }),
  ia("unidade_exterior", "Unidade exterior de ar condicionado", 0.8, 0, ["ar", "condicionado", "exterior", "condensador", "bomba", "calor"], { substitui: "ac_exterior" }),
  ia("chiller", "Chiller", 1.6, 0, ["chiller", "frio", "climatizacao", "cobertura"], { substitui: "chiller" }),
  ia("caldeira", "Caldeira mural", 0.8, 0, ["caldeira", "aquecimento", "agua", "quente", "mural"], { ...PAREDE, elev: 1.0, substitui: "caldeira" }),
  ia("termoacumulador", "Termoacumulador", 1.2, 0, ["termoacumulador", "cilindro", "agua", "quente", "esquentador"], { substitui: "termoacumulador" }),
  ia("bomba", "Bomba de água", 0.6, 0, ["bomba", "agua", "pressurizacao", "circuladora"], { substitui: "bomba" }),
  ia("gerador", "Gerador", 1.5, 0, ["gerador", "grupo", "emergencia", "energia", "diesel"], { substitui: "gerador" }),
  ia("ups", "UPS", 1.2, 0, ["ups", "bateria", "energia", "no", "break"], { forma: "ups", substitui: "ups" }),
  ia("quadro", "Quadro elétrico", 0.65, 0, ["quadro", "eletrico", "disjuntores", "qe", "qgbt"], { ...PAREDE, forma: "quadro", elev: 0.9, substitui: "quadro_eletrico" }),
  ia("bastidor", "Bastidor de rede", 2.0, 0, ["bastidor", "rack", "rede", "servidor", "informatica"], { substitui: "bastidor_servidores" }),
  ia("central_incendio", "Central de deteção de incêndio", 0.5, 0, ["central", "incendio", "detecao", "alarme", "cdi"], { ...PAREDE, elev: 1.3, substitui: "central_incendio" }),
  ia("boca_incendio", "Boca de incêndio", 0.8, 0, ["boca", "incendio", "carretel", "ria", "mangueira"], { ...PAREDE, elev: 0.9, substitui: "boca_incendio" }),
  ia("extintor", "Extintor", 0.6, 0, ["extintor", "incendio", "fogo", "seguranca"], { forma: "extintor", substitui: "extintor" }),
  ia("elevador", "Elevador", 2.6, 0, ["elevador", "ascensor", "porta"], { ...PAREDE, forma: "elevador", substitui: "elevador" }),
  ia("camara", "Câmara de videovigilância", 0.25, 0, ["camara", "cctv", "videovigilancia", "seguranca"], { ...PAREDE, elev: 2.25, substitui: "camara" }),
  ia("painel_solar", "Painel solar", 1.2, 0, ["painel", "solar", "fotovoltaico", "energia"], { substitui: "painel_solar" }),
  ia("carregador", "Posto de carregamento elétrico", 1.5, 0, ["carregador", "carregamento", "eletrico", "carro", "wallbox"], { substitui: "posto_carregamento" }),
  ia("desfibrilhador", "Desfibrilhador", 0.45, 0, ["desfibrilhador", "dae", "emergencia", "saude"], { ...PAREDE, elev: 1.2, substitui: "desfibrilhador" }),
  ia("sinal_saida", "Sinal de saída de emergência", 0.3, 0, ["sinal", "saida", "emergencia", "evacuacao"], { ...PAREDE, elev: 2.1, substitui: "sinal_saida" }),
];

const POR_ID = new Map(MODELOS_GLB.map((m) => [m.id, m]));

/** O modelo em ficheiro com este id. */
export function modeloGlbPorId(id: string): ModeloGlb | undefined {
  return POR_ID.get(id);
}

/** O modelo em ficheiro que desenha um ativo com esta forma (regrasPlanta.Forma): avac, elevador, quadro, extintor, ups. */
export function glbDoAtivo(forma: string): ModeloGlb | undefined {
  return MODELOS_GLB.find((m) => m.forma === forma);
}
