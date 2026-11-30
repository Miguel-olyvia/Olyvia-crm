// O pedido de uma miniatura 3D, a partir de uma linha da lista de produtos: o GLB próprio, a cor e a textura (lidas do texto atributos_resumo) e a medida.
import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { storage: { from: (b: string) => ({ getPublicUrl: (p: string) => ({ data: { publicUrl: `https://cdn.teste/${b}/${p}` } }) }) } },
}));

import type { LeituraGlbs } from "../glbCatalogoCache";
import type { LinhaPaginaProduto } from "../real/produtosPaginados";
import type { AtributoDef } from "../v2/catalogoModelo";
import { medidaDosAtributos, modeloParaPrevia } from "../planta3d/previaProduto3d";
import { atributosDoResumo, medidaDoResumo, pedidoDaLinha } from "./pedidoMiniatura";

const ORG = "b6ffce4f-f630-4933-833a-008649757a33";
const GLB = `${ORG}/aaaaaaaa-bbbb-4ccc-8ddd-000000000001.glb`;
const FOTO = `${ORG}/cccccccc-bbbb-4ccc-8ddd-000000000009.webp`;

const DEFS: AtributoDef[] = [
  { id: "a-cor", codigo: "cor", nome: "Cor", tipo: "lista", temHex: true, ordem: 1, opcoes: [
    { id: "o-ant", valor: "ANTRACITA", nome: "Antracite", hex: "#645E5E", ordem: 1 }, { id: "o-bra", valor: "BRANCO", nome: "Branco", hex: "#FCFCFC", ordem: 2 } ] },
  { id: "a-tex", codigo: "textura", nome: "Textura", tipo: "lista", temHex: true, temFoto: true, ordem: 2, opcoes: [
    { id: "o-piz", valor: "PIZARRA", nome: "Pizarra", hex: null, ordem: 1, foto: FOTO }, { id: "o-lis", valor: "LISO", nome: "Liso", hex: null, ordem: 2 } ] },
  { id: "a-med", codigo: "medida", nome: "Medida", tipo: "medida", temHex: false, ordem: 3, opcoes: [] },
];

const linha = (extra: Partial<LinhaPaginaProduto> = {}): LinhaPaginaProduto => ({
  id: "p1", nome: "BASE DE DUCHE", sku: "SKU-1", sku_gerado: null, marca: null, categoria_id: "c1", categoria: null, subcategoria_id: "s1", subcategoria: null,
  modelo_id: "m1", modelo: "STONE PLUS", modelo_numero: 2, unidade: "un", custo: null, pvp: null, grossista: null, distribuidor: null, fornecedor: null, ativo: true, imagem: null,
  atributos_resumo: "Medida: 70×100 cm · Cor: ANTRACITA · Textura: Liso", ...extra,
});
const leitura = (glb: string | null = GLB): LeituraGlbs => ({
  categorias: [{ id: "c1", nome: "Casa de banho", ordem: 0, ativo: true, global: false, usados: null, sigla: null, subcategorias: [{ id: "s1", nome: "Bases", ordem: 0, ativo: true, global: false, usados: null, sigla: null }] }],
  modelos: [{ id: "m1", nome: "STONE PLUS", numero: 2, ativo: true, usados: 1, subcategoria: { id: "s1", nome: "Bases", sigla: null, ativo: true }, categoria: { id: "c1", nome: "Casa de banho", sigla: null }, modelo3d: null, glbCaminho: glb }],
});

describe("atributosDoResumo", () => {
  it("liga Cor e Textura às opções certas (sem acentos nem maiúsculas, por nome ou valor) e ignora rótulos desconhecidos", () => {
    const r = atributosDoResumo("Medida: 70×100 cm · Cor: ANTRACITA · Textura: pizarra · Puxador: Redondo", DEFS);
    expect(r).toEqual([{ atributoId: "a-cor", opcaoId: "o-ant" }, { atributoId: "a-tex", opcaoId: "o-piz" }]);
    expect(atributosDoResumo("cor: Antracite", DEFS)).toEqual([{ atributoId: "a-cor", opcaoId: "o-ant" }]);
    expect(atributosDoResumo("Cor: Verde", DEFS)).toEqual([]);
    expect(atributosDoResumo(null, DEFS)).toEqual([]);
  });
});

describe("medidaDoResumo", () => {
  it("70×100 cm dá 70 e 100; 700x1000 mm dá 70 e 100; sem medida dá null", () => {
    expect(medidaDoResumo("Cor: Branco · Medida: 70×100 cm")).toEqual({ larguraCm: 70, comprimentoCm: 100 });
    expect(medidaDoResumo("Medida: 700x1000 mm")).toEqual({ larguraCm: 70, comprimentoCm: 100 });
    expect(medidaDoResumo("Medida: 0,7 x 1 m")).toEqual({ larguraCm: 70, comprimentoCm: 100 });
    expect(medidaDoResumo("Medida: 70×100×8 cm")).toEqual({ larguraCm: 70, comprimentoCm: 100, espessuraCm: 8 });
    expect(medidaDoResumo("Medida: 700×1000×80 mm")).toEqual({ larguraCm: 70, comprimentoCm: 100, espessuraCm: 8 });
    expect(medidaDoResumo("Medida: 70–80×100–120 cm")).toEqual({ larguraCm: 80, comprimentoCm: 120 }); // intervalo: vale o limite superior, como na ficha
    expect(medidaDoResumo("Cor: Branco")).toBeNull();
    expect(medidaDoResumo(null)).toBeNull();
  });
});

describe("pedidoDaLinha", () => {
  it("a cor é o hex da opção ANTRACITA; o GLB é o do Modelo e a medida sai do texto; Liso não tem textura", () => {
    const p = pedidoDaLinha(linha(), leitura(), DEFS)!;
    expect(p.glbUrl).toBe(`https://cdn.teste/catalogo-modelos3d/${GLB}`);
    expect(p.cor).toBe("#645E5E");
    expect(p.medidas).toEqual({ larguraM: 1, profundidadeM: 0.7, alturaM: 0.06 });
    expect(p.texturaUrl).toBeUndefined();
  });
  it("a textura Pizarra com foto dá texturaUrl e tingir=true (há cor)", () => {
    const p = pedidoDaLinha(linha({ atributos_resumo: "Cor: ANTRACITA · Textura: Pizarra" }), leitura(), DEFS)!;
    expect(p.texturaUrl).toBe(`https://cdn.teste/catalogo-opcoes/${FOTO}`);
    expect(p.tingir).toBe(true);
  });
  it("dois SKUs do mesmo Modelo, cor e medida dão a MESMA chave; medida diferente dá chave diferente", () => {
    const a = pedidoDaLinha(linha(), leitura(), DEFS)!, b = pedidoDaLinha(linha({ id: "p2", sku: "SKU-2", nome: "BASE DE DUCHE EXTRA" }), leitura(), DEFS)!;
    expect(a.chave).toBe(b.chave);
    const c = pedidoDaLinha(linha({ atributos_resumo: "Medida: 80×120 cm · Cor: ANTRACITA" }), leitura(), DEFS)!;
    expect(c.chave).not.toBe(a.chave);
  });
  it("a base de duche «70×100 cm» pede as MESMAS dimensões que a ficha pediria (o maior lado é a largura, a altura vem da omissão do tipo: 6 cm)", () => {
    const p = pedidoDaLinha(linha(), leitura(), DEFS)!;
    // a ficha: medidaDosAtributos → modeloParaPrevia (dimensoesDaMedida com eixosPorOmissao) → o Visualizador escala o GLB próprio por largura, profundidade e altura da peça
    const medida = medidaDosAtributos([{ atributoId: "a-med", medida: { tipo: "2D", largura: 70, comprimento: 100, espessura: null, unidade: "cm" } }]);
    const m = modeloParaPrevia({ nome: "BASE DE DUCHE", no: null, arvore: [], medida, glbProprio: p.glbUrl });
    expect(m.tipo).toBe("base_duche");
    expect(p.medidas).toEqual({ larguraM: m.mockup3d.largura, profundidadeM: m.mockup3d.profundidade, alturaM: m.mockup3d.altura });
    expect(p.medidas).toEqual({ larguraM: 1, profundidadeM: 0.7, alturaM: 0.06 });
  });
  it("com a espessura no texto («70×100×8 cm») a altura é a espessura; a unidade do fim vale para as três", () => {
    const p = pedidoDaLinha(linha({ atributos_resumo: "Medida: 700×1000×80 mm" }), leitura(), DEFS)!;
    expect(p.medidas).toEqual({ larguraM: 1, profundidadeM: 0.7, alturaM: 0.08 });
  });
  it("o tipo vem do nome, como na ficha real (sem a subcategoria): um móvel com «40×160 cm» tem o comprimento na altura", () => {
    const p = pedidoDaLinha(linha({ nome: "MÓVEL COLUNA", subcategoria: "Móveis", atributos_resumo: "Medida: 40×160 cm" }), leitura(), DEFS)!;
    const m = modeloParaPrevia({ nome: "MÓVEL COLUNA", no: null, arvore: [], medida: { largura: 40, comprimento: 160 }, glbProprio: p.glbUrl });
    expect(p.medidas).toEqual({ larguraM: m.mockup3d.largura, profundidadeM: m.mockup3d.profundidade, alturaM: m.mockup3d.altura });
    expect(p.medidas!.alturaM).toBeCloseTo(1.6, 5);
  });
  it("os eixos da configuração 3D do produto, quando vêm, mandam sobre a omissão do tipo", () => {
    const eixos = { largura: "largura", altura: "comprimento", profundidade: "espessura" } as const;
    const p = pedidoDaLinha(linha({ atributos_resumo: "Medida: 70×100×8 cm" }), leitura(), DEFS, { eixos })!;
    expect(p.medidas).toEqual({ larguraM: 0.7, profundidadeM: 0.08, alturaM: 1 });
  });
  it("a medida entra na chave (as mesmas dimensões partilham a imagem; outras não)", () => {
    const a = pedidoDaLinha(linha(), leitura(), DEFS)!, b = pedidoDaLinha(linha({ atributos_resumo: "Medida: 100×70 cm · Cor: ANTRACITA" }), leitura(), DEFS)!;
    expect(b.chave).toBe(a.chave); // o maior lado é a largura nos dois: a mesma peça
    expect(pedidoDaLinha(linha({ atributos_resumo: "Cor: ANTRACITA" }), leitura(), DEFS)!.medidas).toBeUndefined();
  });
  it("sem GLB próprio (ou sem leitura, ou com modelo3d manual) dá null", () => {
    expect(pedidoDaLinha(linha(), leitura(null), DEFS)).toBeNull();
    expect(pedidoDaLinha(linha(), null, DEFS)).toBeNull();
    expect(pedidoDaLinha(linha({ modelo3d: "bide" }), leitura(), DEFS)).toBeNull();
  });
});
