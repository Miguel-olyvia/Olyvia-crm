// A vista da família com 3D (ecrã): o 3D grande (Previa3DProduto, simulado aqui), as escolhas só com valores que existem, o produto real, as outras medidas e a escolha no
// endereço. Caso real: «Sanita GLAMIC BTW» (Cor Branco/Cinza × Tonalidade Brilho/Mate; existem 3 produtos e NÃO existe Cinza Brilho).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

const previa = vi.hoisted(() => ({ props: [] as Record<string, unknown>[] }));
vi.mock("@/contexts/LanguageContext", () => ({ useLanguage: () => ({ language: "pt", setLanguage: () => undefined }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { storage: { from: () => ({ getPublicUrl: (c: string) => ({ data: { publicUrl: `https://cdn.teste/${c}` } }) }) } } }));
vi.mock("@/emylia/Previa3DProduto", () => ({ Previa3DProduto: (p: Record<string, unknown>) => { previa.props.push(p); return <div data-testid="previa3d" />; } }));
const glbs = vi.hoisted(() => ({ ler: vi.fn() }));
vi.mock("@/emylia/glbCatalogoCache", () => ({ lerGlbsDoCatalogo: glbs.ler }));

import type { FamiliaVista } from "./escolhaVariacao";
import { A_COR, A_MED, A_TEX, A_TON, EIXO_COR, EIXO_MED, EIXO_TEX, SANITA, produto, valor } from "./fixturesFamiliaVista";
import { VerFamilia3D } from "./VerFamilia3D";

const ARVORE = [{ id: "n-s1", n: "Sanitas", pai: null }];
const Local = () => <p data-testid="local">{useLocation().pathname + useLocation().search}</p>;
const montar = (familia: FamiliaVista, url = "/catalogo/produtos/familias/f-sanita", focarTitulo = false, org?: string) => render(
  <MemoryRouter initialEntries={[url]}>
    <Routes><Route path="/catalogo/produtos/familias/:id" element={<><VerFamilia3D familia={familia} arvore={ARVORE} categoriasProduto={[{ id: "n-s1", origem: "s1" }]} focarTitulo={focarTitulo} org={org} /><Local /></>} /></Routes>
  </MemoryRouter>,
);
const ultima = () => previa.props[previa.props.length - 1]!;
const radios = (grupo: string) => within(screen.getByRole("radiogroup", { name: grupo })).getAllByRole("radio");
const marcado = (grupo: string) => { const r = radios(grupo).find((x) => x.getAttribute("aria-checked") === "true"); return r?.getAttribute("aria-label") ?? r?.textContent; };

beforeEach(() => { previa.props.length = 0; glbs.ler.mockReset(); glbs.ler.mockResolvedValue(null); });
afterEach(cleanup);

describe("VerFamilia3D: o que se mostra", () => {
  it("o nome da família, quantos produtos tem e a ligação de volta às famílias", () => {
    montar(SANITA);
    expect(screen.getByRole("heading", { level: 1, name: "SANITA GLAMIC BTW" })).toBeTruthy();
    expect(screen.getByText("3 produtos")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Famílias/ }).getAttribute("href")).toBe("/catalogo/produtos/familias");
  });

  it("só os valores que existem: Cor com Branco e Cinza, Tonalidade com Brilho e Mate (e nenhuma combinação inventada)", () => {
    montar(SANITA);
    expect(radios("Cor").map((r) => r.getAttribute("aria-label"))).toEqual(["Branco", "Cinza"]);
    expect(radios("Tonalidade").map((r) => r.textContent)).toEqual(["Brilho", "Mate"]);
    expect(screen.queryByText(/Cinza Brilho/)).toBeNull();
  });

  it("abre na escolha por omissão (Branco Brilho) com o produto real no cartão: referência e preço", () => {
    montar(SANITA);
    expect(marcado("Cor")).toBe("Branco");
    expect(marcado("Tonalidade")).toBe("Brilho");
    expect(screen.getByRole("heading", { name: "SANITA GLAMIC BTW BRANCO BRILHO" })).toBeTruthy();
    expect(screen.getByText("LS-S-0003-B-B")).toBeTruthy();
    expect(screen.getByText(/280,00\s€/)).toBeTruthy();
    expect(screen.getByText("Em stock: 0 unidades")).toBeTruthy();
  });

  it("a etiqueta por cima do 3D diz a escolha atual separada por « · »", () => {
    montar(SANITA);
    expect(screen.getByTestId("etiqueta-escolha").textContent).toBe("Branco · Brilho");
  });

  it("a nota da textura só aparece no eixo «Textura» (a textura escolhe o produto)", () => {
    montar(SANITA);
    expect(screen.queryByText("A textura escolhe o produto.")).toBeNull();
    const tex = [produto("1", { [A_TEX]: valor("Liso", { ordem: 1 }) }), produto("2", { [A_TEX]: valor("Pizarra", { ordem: 2 }) })];
    cleanup();
    montar({ ...SANITA, eixos: [EIXO_TEX], produtos: tex });
    expect(screen.getByText("A textura escolhe o produto.")).toBeTruthy();
  });

  it("uma família sem eixo de cor não mostra a secção «Cor»; os botões continuam a escolher o produto", () => {
    const tex = [produto("1", { [A_TEX]: valor("Liso", { ordem: 1 }) }, { sku: "S-1" }), produto("2", { [A_TEX]: valor("Pizarra", { ordem: 2 }) }, { sku: "S-2" })];
    montar({ ...SANITA, eixos: [EIXO_TEX], produtos: tex });
    expect(screen.queryByRole("radiogroup", { name: "Cor" })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Pizarra" }));
    expect(screen.getByText("S-2")).toBeTruthy();
  });

  it("uma família vazia diz-o (sem 3D nem escolhas)", () => {
    montar({ ...SANITA, produtos: [] });
    expect(screen.getByText("Esta família ainda não tem produtos.")).toBeTruthy();
    expect(screen.queryByTestId("previa3d")).toBeNull();
  });

  it("sem PVP nem stock na leitura (sem permissão) o cartão não tem essas linhas", () => {
    montar({ ...SANITA, veValores: false, veStock: false, produtos: SANITA.produtos.map((p) => ({ ...p, pvp: null, stock: null })) });
    expect(screen.queryByText("Preço de venda")).toBeNull();
    expect(screen.queryByText(/Em stock/)).toBeNull();
  });
});

describe("VerFamilia3D: escolher", () => {
  it("de Branco Brilho escolher Cinza passa ao produto existente Cinza Mate e avisa numa linha", () => {
    montar(SANITA);
    fireEvent.click(screen.getByRole("radio", { name: "Cinza" }));
    expect(marcado("Cor")).toBe("Cinza");
    expect(marcado("Tonalidade")).toBe("Mate");
    expect(screen.getByText("Cinza só existe em Mate: mudamos para Mate.")).toBeTruthy();
    expect(screen.getByText("LS-S-0003-C-M")).toBeTruthy();
    expect(within(screen.getByRole("article")).getByText(/450,00\s€/)).toBeTruthy();
  });

  it("uma combinação que existe não avisa, e o aviso anterior desaparece", () => {
    montar(SANITA);
    fireEvent.click(screen.getByRole("radio", { name: "Cinza" }));
    expect(screen.queryByText(/só existe em/)).not.toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Branco" }));
    expect(screen.queryByText(/só existe em/)).toBeNull();
    expect(screen.getByText("LS-S-0003-B-M")).toBeTruthy();
  });

  it("a escolha vai para o endereço (?cor=&tonalidade=), sem sair da página", () => {
    montar(SANITA);
    fireEvent.click(screen.getByRole("radio", { name: "Cinza" }));
    expect(screen.getByTestId("local").textContent).toBe("/catalogo/produtos/familias/f-sanita?cor=Cinza&tonalidade=Mate");
  });

  it("abre a escolha que o endereço traz; um valor que a família não tem passa ao mais próximo e AVISA (não se perde em silêncio)", () => {
    montar(SANITA, "/catalogo/produtos/familias/f-sanita?cor=Cinza&tonalidade=Mate");
    expect(screen.getByText("LS-S-0003-C-M")).toBeTruthy();
    cleanup();
    montar(SANITA, "/catalogo/produtos/familias/f-sanita?cor=Verde&tonalidade=Mate");
    expect(marcado("Tonalidade")).toBe("Mate");
    expect(screen.getByText("LS-S-0003-B-M")).toBeTruthy();
    expect(screen.getByText("Esta escolha não existe aqui: mudamos Cor para Branco.")).toBeTruthy();
  });

  it("um endereço com uma combinação que não existe (cor e textura de outra medida) passa ao mais próximo e avisa ao abrir", () => {
    montar(SANITA, "/catalogo/produtos/familias/f-sanita?cor=Cinza&tonalidade=Brilho");
    expect(screen.getByText("LS-S-0003-C-M")).toBeTruthy();
    expect(screen.getByText("Cinza só existe em Mate: mudamos para Mate.")).toBeTruthy();
  });

  it("um leitor de ecrã ouve o produto escolhido: «Cinza, Mate: referência, preço»", () => {
    montar(SANITA);
    expect(screen.queryByText(/LS-S-0003-C-M, /)).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Cinza" }));
    const regioes = screen.getAllByRole("status").map((s) => s.textContent);
    expect(regioes.some((x) => /^Cinza · Mate: LS-S-0003-C-M, 450,00\s€$/.test(x ?? ""))).toBe(true);
  });
});

describe("VerFamilia3D: teclado, leitor de ecrã e título", () => {
  const clip = vi.fn(async () => undefined);
  beforeEach(() => { clip.mockClear(); Object.defineProperty(navigator, "clipboard", { value: { writeText: clip }, configurable: true }); });

  it("«Referência copiada.» desaparece quando o produto muda (não fica a dizer que se copiou a referência nova)", async () => {
    montar(SANITA);
    fireEvent.click(screen.getByRole("button", { name: "Copiar a referência LS-S-0003-B-B" }));
    expect(await screen.findByText("Referência copiada.")).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Cinza" }));
    expect(screen.getByText("LS-S-0003-C-M")).toBeTruthy();
    expect(screen.queryByText("Referência copiada.")).toBeNull();
  });

  it("o cartão do produto vem ANTES de «Outras medidas» na ordem do DOM (quem usa o teclado não passa por 42 ligações para chegar ao preço)", () => {
    const med = { atributoId: A_MED, valor: null, unidade: "cm", texto: "70×100 cm" };
    const outras = [{ id: "f-sanita", nome: "S", atual: true, medida: "70×100 cm", medidaValor: null, unidade: "cm" }, { id: "f-2", nome: "S2", atual: false, medida: "80×120 cm", medidaValor: null, unidade: "cm" }];
    montar({ ...SANITA, outrasMedidas: outras, produtos: SANITA.produtos.map((p) => ({ ...p, medida: med, modelo: "GLAMIC" })) });
    const cartao = screen.getByRole("article"), seccao = screen.getByRole("region", { name: /Outras medidas/ });
    expect(cartao.compareDocumentPosition(seccao) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("com focarTitulo (veio de uma mudança de medida) o foco vai para o título, que se pode focar por programa", () => {
    montar(SANITA, undefined, true);
    const h1 = screen.getByRole("heading", { level: 1 });
    expect(h1.getAttribute("tabindex")).toBe("-1");
    expect(document.activeElement).toBe(h1);
  });

  it("sem focarTitulo o foco não se rouba (abrir pela lista não mexe no foco)", () => {
    montar(SANITA);
    expect(document.activeElement).toBe(document.body);
  });

  it("o título do separador diz a família: «<família> · Famílias», e repõe o anterior ao sair", () => {
    document.title = "Olyvia";
    const { unmount } = montar(SANITA);
    expect(document.title).toBe("SANITA GLAMIC BTW · Famílias");
    unmount();
    expect(document.title).toBe("Olyvia");
  });

  it("o aviso de troca anuncia-se numa região viva (a frase aparece depois de a região existir)", async () => {
    montar(SANITA, "/catalogo/produtos/familias/f-sanita?cor=Cinza&tonalidade=Brilho");
    const regiao = screen.getAllByRole("status").find((s) => /só existe em/.test(s.textContent ?? ""));
    expect(regiao?.textContent).toBe("Cinza só existe em Mate: mudamos para Mate.");
  });

  it("o cartão preso ao fundo no telemóvel não tapa o que tem o foco (os controlos têm margem de rolagem)", () => {
    montar(SANITA);
    expect(radios("Cor")[0]!.className).toContain("max-lg:scroll-mb-64");
  });
});

describe("VerFamilia3D: o 3D", () => {
  it("monta o Previa3DProduto maior (alturaClasse) com o nome, a subcategoria, o nó e a árvore do produto", () => {
    const p = SANITA.produtos.map((x) => ({ ...x, subcategoriaId: "s1", subcategoria: "Sanitas", categoriaId: "c1", categoria: "Louças" }));
    montar({ ...SANITA, produtos: p });
    expect(ultima()).toMatchObject({ nome: "SANITA GLAMIC BTW BRANCO BRILHO", sub: "Sanitas", no: "n-s1", arvore: ARVORE, cor: "#FCFCFC" });
    expect(String(ultima().alturaClasse)).toMatch(/h-\[/);
    expect(ultima().painelMedidas).toBeUndefined();
    expect(ultima().config3d).toBeUndefined();
  });

  it("trocar a cor muda só a cor do 3D (o mesmo componente, sem o remontar)", () => {
    montar(SANITA);
    expect(ultima().cor).toBe("#FCFCFC");
    fireEvent.click(screen.getByRole("radio", { name: "Cinza" }));
    expect(ultima().cor).toBe("#A3A3A3");
    expect(screen.getAllByTestId("previa3d")).toHaveLength(1);
  });

  it("a medida e a «Aplicação» do produto vão para o 3D (um revestimento só é superfície com eles)", () => {
    const med = { atributoId: A_MED, valor: { tipo: "2D", largura: 60, comprimento: 120, unidade: "cm" }, unidade: "cm", texto: "60×120 cm" };
    const ps = [produto("1", { [A_COR]: valor("Cinza", { hex: "#A3A3A3" }) }, { medida: med, aplicacao: { valor: "PAVIMENTO", nome: "Pavimento" } })];
    montar({ ...SANITA, eixos: [EIXO_COR, EIXO_MED], produtos: ps });
    expect(ultima()).toMatchObject({ medida: { largura: 60, comprimento: 120 }, medidaRevestimento: { ladoCm: [60, 120] }, aplicacao: "Pavimento" });
  });
});

describe("VerFamilia3D: o GLB próprio do Modelo", () => {
  const MODELO = "11111111-1111-4111-8111-111111111111", ORG = "22222222-2222-4222-8222-222222222222";
  const CAMINHO = `${ORG}/33333333-3333-4333-8333-333333333333.glb`;
  const comModelo = { ...SANITA, produtos: SANITA.produtos.map((p) => ({ ...p, modeloId: MODELO })) };
  const leitura = { categorias: [], modelos: [{ id: MODELO, nome: "STONE PLUS", numero: 2, ativo: true, usados: 1, subcategoria: { id: "s", nome: "Bases", ativo: true }, categoria: null, modelo3d: null, glbCaminho: CAMINHO }] };

  it("com a organização, o 3D recebe o GLB do Modelo do produto (glbProprio = URL público)", async () => {
    glbs.ler.mockResolvedValue(leitura);
    montar(comModelo, undefined, false, ORG);
    await waitFor(() => expect(ultima().glbProprio).toBe(`https://cdn.teste/${CAMINHO}`));
  });

  it("sem a organização, o glbProprio fica null (o 3D automático): a falha está na página que não a passa, não no componente", async () => {
    glbs.ler.mockResolvedValue(leitura);
    montar(comModelo);
    await Promise.resolve();
    expect(ultima().glbProprio).toBeNull();
    expect(glbs.ler).not.toHaveBeenCalled();
  });
});

describe("VerFamilia3D: medidas", () => {
  const medida = (id: string, texto: string, atual = false) => ({ id, nome: `Sanita ${texto}`, atual, medida: texto, medidaValor: null, unidade: "cm" });
  const outras = [medida("f-sanita", "70×100 cm", true), medida("f-outra", "80×120 cm")];

  it("a medida desta família escreve-se e as outras são ligações com a cor e a tonalidade no endereço", () => {
    const com = { ...SANITA, produtos: SANITA.produtos.map((p) => ({ ...p, modelo: "GLAMIC", medida: { atributoId: A_MED, valor: { tipo: "2D", largura: 70, comprimento: 100, unidade: "cm" }, unidade: "cm", texto: "70×100 cm" } })), outrasMedidas: outras };
    montar(com);
    expect(screen.getByText("Medida desta família: 70×100 cm")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Outras medidas do modelo de catálogo GLAMIC" })).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Cinza" }));
    expect(screen.getByRole("link", { name: /80×120 cm/ }).getAttribute("href")).toBe("/catalogo/produtos/familias/f-outra?cor=Cinza&tonalidade=Mate");
  });

  it("«Abrir produto» leva à ficha do produto escolhido", () => {
    montar(SANITA);
    expect(screen.getByRole("link", { name: /Abrir produto SANITA GLAMIC BTW BRANCO BRILHO/ }).getAttribute("href")).toBe("/catalogo/produtos/bb");
  });
});
