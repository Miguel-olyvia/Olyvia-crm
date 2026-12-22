import { describe, expect, it } from "vitest";
import { MODELOS, modeloPorId } from "../catalogo";
import { MODELOS as TODOS } from "../catalogo";
import { categoriaRegistavel, categoriaDoModelo, idModeloDoAtivo, REGRAS_MODELO_DO_ATIVO } from "../modeloDoAtivo";
import { gerarPlanta, type AtivoPlanta } from "../regrasPlanta";

const eq = (nome: string, categoria: string | null = null, subcategoria: string | null = null) => idModeloDoAtivo({ tipo: "equipamento", nome, categoria, subcategoria });

describe("idModeloDoAtivo", () => {
  it("todos os modelos das regras existem no catálogo", () => {
    for (const [, id] of REGRAS_MODELO_DO_ATIVO) expect(modeloPorId(id), id).toBeTruthy();
  });
  it("um equipamento criado no editor (subcategoria = nome do modelo) volta a desenhar-se com o mesmo modelo, diga o nome o que disser", () => {
    const tecnicos = MODELOS.filter((m) => m.categoria === "tecnico" && !m.oculto && m.id !== "posto_atendimento" && m.id !== "equipamento_generico");
    expect(tecnicos.length).toBeGreaterThanOrEqual(35);
    for (const m of tecnicos) {
      expect(categoriaDoModelo(m.id), m.id).toBeTruthy();
      expect(eq("Máquina 3", categoriaDoModelo(m.id), m.nome), m.id).toBe(m.id);
      // e pelo nome do modelo sozinho, como alguém o escreveria na ficha
      expect(eq(m.nome), m.id).toBe(m.id);
    }
    expect(eq("Quadro do chiller", "Eletricidade", "Quadro elétrico")).toBe("quadro_eletrico");
    expect(categoriaDoModelo("cadeira")).toBeNull();
    expect(categoriaDoModelo("constructor")).toBeNull();
  });
  it("os tipos que faltavam: cada um com o seu desenho", () => {
    expect(eq("UTA 2 da cobertura")).toBe("uta");
    expect(eq("Ventilador de extração do WC")).toBe("ventilador_cobertura");
    expect(eq("Depósito de água da cave")).toBe("deposito_agua");
    expect(eq("PT do edifício")).toBe("posto_transformacao");
    expect(eq("Cancela da entrada")).toBe("cancela");
    expect(eq("Portão da garagem")).toBe("portao_garagem");
    expect(eq("Porta automática da receção")).toBe("porta_automatica");
    expect(eq("Iluminação de emergência do corredor")).toBe("luz_emergencia");
    expect(eq("Sprinklers do piso 2")).toBe("sprinkler");
    expect(eq("Luminárias do open space")).toBe("luminaria");
    expect(eq("Contador da água")).toBe("contador");
    expect(eq("Videoporteiro")).toBe("leitor_acessos");
    expect(eq("Sirene exterior")).toBe("sirene_alarme");
    expect(eq("Botoneira do piso 1")).toBe("botao_alarme");
    expect(eq("Caixa de primeiros socorros")).toBe("primeiros_socorros");
    expect(eq("Hidrante do parque")).toBe("hidrante");
  });
  it("reconhece o equipamento pelo nome, com e sem acentos", () => {
    expect(eq("Chiller da cobertura")).toBe("chiller");
    expect(eq("Split da sala 2")).toBe("split_parede");
    expect(eq("Unidade exterior VRV")).toBe("ac_exterior");
    expect(eq("Caldeira a gás")).toBe("caldeira");
    expect(eq("Grupo eletrogéneo")).toBe("gerador");
    expect(eq("Câmara da entrada")).toBe("camara");
    expect(eq("Boca de incêndio 3")).toBe("boca_incendio");
    expect(eq("Detetor de fumo do corredor")).toBe("detetor_fumo");
    expect(eq("Extintor 01")).toBe("extintor");
    expect(eq("DAE da receção")).toBe("desfibrilhador");
    expect(eq("Monta-cargas")).toBe("elevador");
    expect(eq("QGBT")).toBe("quadro_eletrico");
    expect(eq("Bastidor de rede")).toBe("bastidor_servidores");
    expect(eq("Painéis solares")).toBe("painel_solar");
  });
  it("as regras mais específicas ganham", () => {
    expect(eq("Bomba de calor")).toBe("avac");
    expect(eq("Bomba de água 2")).toBe("bomba");
    expect(eq("Central de incêndio")).toBe("central_incendio");
    expect(eq("Unidade exterior de ar condicionado")).toBe("ac_exterior");
  });
  it("o nome e a subcategoria contam antes da categoria", () => {
    expect(eq("Unidade 4", "AVAC", "Chiller")).toBe("chiller");
    expect(eq("Unidade 4", "AVAC")).toBe("avac");
    expect(eq("Gerador de emergência", "Elétrica")).toBe("gerador");
    expect(eq("UPS", "Elétrica")).toBe("ups");
  });
  it("não inventa: espaços, postos e nomes desconhecidos ficam sem modelo", () => {
    expect(idModeloDoAtivo({ tipo: "espaco", nome: "Sala do chiller" })).toBeNull();
    expect(idModeloDoAtivo({ tipo: "posto", nome: "Balcão" })).toBeNull();
    expect(eq("Máquina 7")).toBeNull();
    expect(eq("Bombeiros: contacto")).toBeNull();
  });
});

const ativo = (id: string, nome: string, extra: Record<string, unknown> = {}) =>
  ({ id, codigo: id, nome, tipo: "equipamento", categoria: null, subcategoria: null, piso: "RC", espaco_id: null, pos_x: null, pos_y: null, pos_z: null, area_m2: null, estado: "ok", ...extra }) as unknown as AtivoPlanta;

describe("gerarPlanta com o modelo de cada equipamento", () => {
  it("um chiller fica com o modelo e as medidas do chiller, todo dentro da laje", () => {
    const p = gerarPlanta([ativo("c1", "Chiller da cobertura", { categoria: "AVAC" }), ativo("x1", "Máquina 7")]);
    const c = p.porAtivo.c1!, m = modeloPorId("chiller")!;
    expect(c.modelo).toBe("chiller");
    expect([c.larg, c.prof, c.alt]).toEqual([m.larg, m.prof, m.alt]);
    const meio = Math.max(c.larg, c.prof) / 2;
    expect(c.x - meio).toBeGreaterThanOrEqual(0);
    expect(c.z - meio).toBeGreaterThanOrEqual(0);
    expect(c.x + meio).toBeLessThanOrEqual(p.largura);
    expect(c.z + meio).toBeLessThanOrEqual(p.profundidade);
    expect(p.porAtivo.x1!.modelo).toBeUndefined();
    expect(p.porAtivo.x1!.forma).toBe("caixa");
  });
});

describe("objetos do desenho que se registam como ativos", () => {
  it("cada um volta a desenhar-se com o mesmo modelo, e o nome dele não se repete", () => {
    const l = TODOS.filter((m) => !m.oculto && categoriaRegistavel(m.id));
    expect(l.length).toBeGreaterThan(80);
    expect(new Set(l.map((m) => m.nome)).size).toBe(l.length);
    for (const m of l) expect(idModeloDoAtivo({ tipo: "equipamento", nome: m.nome, categoria: categoriaRegistavel(m.id), subcategoria: m.nome }), m.id).toBe(m.id);
  });
  it("todos os ids existem no catálogo, e a mobília não se regista", () => {
    for (const id of ["k_televisao", "frigorifico", "termoacumulador", "maquina_cafe", "bastidor", "sanita"]) { expect(TODOS.some((m) => m.id === id), id).toBe(true); expect(categoriaRegistavel(id), id).toBeTruthy(); }
    for (const id of ["cadeira", "constructor", "planta"]) expect(categoriaRegistavel(id), id).toBeNull();
  });
});
