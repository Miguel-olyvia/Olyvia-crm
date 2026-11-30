// A vista da miniatura: o pedido diz de onde se vê a peça (o perfil do tipo, lido dos mesmos textos que a ficha), e a chave muda com ela (a mesma peça vista de outro lado é outra imagem).
import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({
  supabase: { storage: { from: (b: string) => ({ getPublicUrl: (p: string) => ({ data: { publicUrl: `https://cdn.teste/${b}/${p}` } }) }) } },
}));

import type { LeituraGlbs } from "../glbCatalogoCache";
import type { NoCat } from "../planta3d/catalogo3d";
import { modeloParaPrevia } from "../planta3d/previaProduto3d";
import { perfilDaPrevia, textosDoProduto } from "../planta3d/vistaPrevia";
import type { LinhaPaginaProduto } from "../real/produtosPaginados";
import { pedidoDaLinha } from "./pedidoMiniatura";

const GLB = "b6ffce4f-f630-4933-833a-008649757a33/aaaaaaaa-bbbb-4ccc-8ddd-000000000001.glb";
const linha = (extra: Partial<LinhaPaginaProduto> = {}): LinhaPaginaProduto => ({
  id: "p1", nome: "Misturadora CASSIO", sku: "SKU-1", sku_gerado: null, marca: null, categoria_id: "c1", categoria: null, subcategoria_id: "s1", subcategoria: null,
  modelo_id: "m1", modelo: "CASSIO", modelo_numero: 1, unidade: "un", custo: null, pvp: null, grossista: null, distribuidor: null, fornecedor: null, ativo: true, imagem: null,
  atributos_resumo: null, ...extra,
});
const leitura: LeituraGlbs = {
  categorias: [{ id: "c1", nome: "Casa de banho", ordem: 0, ativo: true, global: false, usados: null, sigla: null, subcategorias: [{ id: "s1", nome: "Torneiras", ordem: 0, ativo: true, global: false, usados: null, sigla: null }] }],
  modelos: [{ id: "m1", nome: "CASSIO", numero: 1, ativo: true, usados: 1, subcategoria: { id: "s1", nome: "Torneiras", sigla: null, ativo: true }, categoria: { id: "c1", nome: "Casa de banho", sigla: null }, modelo3d: null, glbCaminho: GLB }],
};
const arvore = (sub: string): { arvore: NoCat[]; no: string } => ({ arvore: [{ id: "t", n: "Torneiras", pai: null }, { id: "n", n: sub, pai: "t" }], no: "n" });

describe("pedidoDaLinha: a vista da miniatura", () => {
  it("o mesmo nome e GLB dão vista e chave diferentes conforme a subcategoria da árvore (lavatório e duche)", () => {
    const lav = pedidoDaLinha(linha(), leitura, [], arvore("Torneira Lavatorio"))!, duche = pedidoDaLinha(linha(), leitura, [], arvore("Torneira Duche"))!;
    expect([lav.vista, duche.vista]).toEqual(["torneira_lavatorio", "torneira_parede"]);
    expect(lav.chave).not.toBe(duche.chave);
    expect(lav.chave).toContain("|v:torneira_lavatorio");
    expect(duche.chave).toContain("|v:torneira_parede");
  });
  it("a vista é a que a ficha daria: perfilDaPrevia com os mesmos textos (nome e caminho da árvore, sem a sub)", () => {
    const ctx = arvore("Torneira Bidé"), p = pedidoDaLinha(linha(), leitura, [], ctx)!;
    const m = modeloParaPrevia({ nome: "Misturadora CASSIO", no: ctx.no, arvore: ctx.arvore, glbProprio: p.glbUrl });
    expect(p.vista).toBe(perfilDaPrevia(m.tipo, textosDoProduto({ nome: "Misturadora CASSIO", arvore: ctx.arvore, no: ctx.no })).id);
    expect(p.vista).toBe("torneira_bide");
  });
  it("sem contexto (sem árvore), uma torneira sem pistas é de lavatório; um produto desconhecido fica com a vista genérica", () => {
    expect(pedidoDaLinha(linha(), leitura, [])!.vista).toBe("torneira_lavatorio");
    expect(pedidoDaLinha(linha({ nome: "Parafuso" }), leitura, [])!.vista).toBe("generico");
  });
  it("dois SKUs com o mesmo desenho e a mesma vista continuam a partilhar a chave", () => {
    const a = pedidoDaLinha(linha(), leitura, [], arvore("Torneira Duche"))!, b = pedidoDaLinha(linha({ id: "p2", sku: "SKU-2", nome: "Misturadora CASSIO II" }), leitura, [], arvore("Torneira Duche"))!;
    expect(a.chave).toBe(b.chave);
  });
});
