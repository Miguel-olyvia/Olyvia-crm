import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: vi.fn() } } }));
import { cantos, faltaFechar, lerPlanta } from "../planta";
import {
  destinosDasDivisoes, escritasDaGravacao, escritasDeRepor, lerVersoes, nomeNovo, paredesFechadas, produtosDaObra, projetoDaLeitura,
  type DivisaoLida, type PecaLida,
} from "./plantaDocumentos";
import type { Negocio } from "../motor";

const P1 = "11111111-1111-4111-8111-111111111111", P2 = "22222222-2222-4222-8222-222222222222", P3 = "33333333-3333-4333-8333-333333333333";
const peca = (p: Partial<PecaLida>): PecaLida => ({ tipo: "sanita", x: 0, y: 0, w: 36, h: 55, estado: "novo", nome: "", produto: null, produtoNome: null, acompanha: [], confianca: 0.8, ...p });
const lida = (p: Partial<DivisaoLida> = {}): DivisaoLida => ({
  nome: "WC", corresponde_a: null, tipo: "Casa de banho", documento: 1, pagina: 1,
  paredes: [{ c: 234, r: "E" }, { c: 186, r: "S" }, { c: 234, r: "W" }, { c: 186, r: "N" }], confianca_paredes: 0.9, pe_direito_cm: 228,
  pecas: [], revestimento: null, pavimento: null, confianca_produtos: 0.7, notas: [], ...p,
});
const neg = (f: Record<string, string> = {}) => ({ id: 1151, nome: "Teste", f, linha: "wc" }) as unknown as Negocio;

describe("paredesFechadas", () => {
  it("deixa uma planta que fecha como está", () => {
    const r = paredesFechadas(lida().paredes);
    expect(r.falta).toBe(0);
    expect(r.paredes).toHaveLength(4);
  });
  it("junta paredes seguidas na mesma direção (70 + 138)", () => {
    const r = paredesFechadas([{ c: 215, r: "E" }, { c: 70, r: "S" }, { c: 138, r: "S" }, { c: 215, r: "W" }, { c: 208, r: "N" }]);
    expect(r.paredes).toEqual([{ c: 215, r: "E" }, { c: 208, r: "S" }, { c: 215, r: "W" }, { c: 208, r: "N" }]);
    expect(r.falta).toBe(0);
  });
  it("acerta uma diferença pequena (168 contra 169)", () => {
    const r = paredesFechadas([{ c: 273, r: "E" }, { c: 169, r: "S" }, { c: 273, r: "W" }, { c: 168, r: "N" }]);
    expect(r.falta).toBe(0);
    expect(faltaFechar(r.paredes)).toBeLessThanOrEqual(1);
  });
  it("fecha com uma parede nova quando falta muito e diz quanto", () => {
    const r = paredesFechadas([{ c: 200, r: "E" }, { c: 150, r: "S" }, { c: 120, r: "W" }, { c: 150, r: "N" }]);
    expect(r.falta).toBeGreaterThan(10);
    expect(faltaFechar(r.paredes)).toBeLessThanOrEqual(1);
  });
  it("com menos de três paredes não há planta", () => {
    expect(paredesFechadas([{ c: 200, r: "E" }]).falta).toBe(Infinity);
  });
});

describe("projetoDaLeitura", () => {
  const v = lida({
    pecas: [
      peca({ tipo: "base", x: 3, y: 2, w: 74, h: 166, produto: P1, produtoNome: "Base ZEUS 166x74", acompanha: [{ categoria: "resguardo", produto: P2 }] }),
      peca({ tipo: "bide", x: 190, y: 10, estado: "sai", nome: "Bidé antigo" }),
      peca({ tipo: "sanita", x: 190, y: 120, estado: "fica", produto: P3 }),
      peca({ tipo: "porta", x: 100, y: 180, w: 70, h: 8, estado: "fica" }),
    ],
  });
  const r = projetoDaLeitura(v, neg(), { nome: "Casa de banho", prefixo: "", nova: false }, 1000);
  it("o antes tem o que já lá está e o que sai; o depois o que fica e o que é novo", () => {
    expect(r.projeto.antes.pecas.map((p) => p.tipo).sort()).toEqual(["bide", "porta", "sanita"]);
    expect(r.projeto.depois.pecas.map((p) => p.tipo).sort()).toEqual(["base", "porta", "sanita"]);
  });
  it("as peças do antes e do depois têm as mesmas ids", () => {
    const sanitaA = r.projeto.antes.pecas.find((p) => p.tipo === "sanita")!, sanitaD = r.projeto.depois.pecas.find((p) => p.tipo === "sanita")!;
    expect(sanitaA.id).toBe(sanitaD.id);
  });
  it("encosta as peças às paredes e põe a porta na linha da parede", () => {
    const base = r.projeto.depois.pecas.find((p) => p.tipo === "base")!;
    expect(base.x).toBe(0);
    expect(base.y).toBe(0);
    const sanita = r.projeto.depois.pecas.find((p) => p.tipo === "sanita")!;
    expect(sanita.x + sanita.w).toBe(234);
    const porta = r.projeto.depois.pecas.find((p) => p.tipo === "porta")!;
    const pts = cantos(r.projeto.depois.paredes);
    expect(Math.max(...pts.map((p) => p.y))).toBe(186);
    expect(porta.y + porta.h / 2).toBeCloseTo(186, 0);
  });
  it("os produtos ficam escolhidos, com o que vai com eles; o que sai não", () => {
    const base = r.projeto.depois.pecas.find((p) => p.tipo === "base")!;
    expect(r.projeto.escolhas[base.id]).toBe(P1);
    expect(r.projeto.acompanha[base.id]).toEqual({ resguardo: P2 });
    expect(Object.values(r.projeto.escolhas)).not.toContain(undefined);
    expect(base.nome).toBe("Base ZEUS 166x74");
  });
  it("o pé-direito, a divisão, a área e a origem", () => {
    expect(r.projeto.alturas.peDireito).toBe(228);
    expect(r.projeto.divisao).toBe("Casa de banho");
    expect(r.projeto.area).toEqual({ nome: "Casa de banho", prefixo: "" });
    expect(r.projeto.origem).toBe("documentos");
    expect(r.projeto.gravadoEm).toBe(1000);
  });
  it("a confiança é a menor das partes", () => {
    expect(r.confianca).toBe(0.7);
  });
  it("sem pé-direito lido usa o da visita, senão 250", () => {
    expect(projetoDaLeitura(lida({ pe_direito_cm: null }), neg({ diag_pe_direito_m: "2,40" }), { nome: "X", prefixo: "", nova: false }).projeto.alturas.peDireito).toBe(240);
    expect(projetoDaLeitura(lida({ pe_direito_cm: null }), neg(), { nome: "X", prefixo: "", nova: false }).projeto.alturas.peDireito).toBe(250);
  });
  it("avisa das peças sem produto da obra", () => {
    expect(r.avisos.join(" ")).not.toMatch(/Sem produto/);
    const s = projetoDaLeitura(lida({ pecas: [peca({ tipo: "movel" })] }), neg(), { nome: "X", prefixo: "", nova: false });
    expect(s.avisos.join(" ")).toMatch(/Sem produto da obra: móvel/);
  });
  it("com menos de três paredes não é válida e diz porquê", () => {
    const s2 = projetoDaLeitura(lida({ paredes: [{ c: 200, r: "E" }, { c: 100, r: "S" }] }), neg(), { nome: "X", prefixo: "", nova: false });
    expect(s2.valida).toBe(false);
    expect(s2.avisos.join(" ")).toMatch(/pelo menos três/);
    expect(r.valida).toBe(true);
  });
  it("um produto da obra sem ficha no Catálogo fica com o nome e diz que é genérico", () => {
    const s3 = projetoDaLeitura(lida({ pecas: [peca({ tipo: "movel", produtoNome: "Móvel Coimbra 120" })] }), neg(), { nome: "X", prefixo: "", nova: false });
    expect(s3.projeto.depois.pecas[0].nome).toBe("Móvel Coimbra 120");
    expect(s3.avisos.join(" ")).toMatch(/Sem ficha no Catálogo: Móvel Coimbra 120/);
    expect(s3.avisos.join(" ")).not.toMatch(/Sem produto da obra/);
  });
  it("a cozinha fica cozinha", () => {
    expect(projetoDaLeitura(lida({ tipo: "Cozinha" }), neg(), { nome: "Cozinha", prefixo: "div_coz_", nova: false }).projeto.divisao).toBe("Cozinha");
  });
});

describe("destinosDasDivisoes", () => {
  it("uma lida e um negócio com uma divisão: a principal", () => {
    expect(destinosDasDivisoes([lida()], neg())).toEqual([{ nome: "Casa de banho", prefixo: "", nova: false }]);
  });
  it("duas casas de banho lidas num negócio com uma: a primeira na principal, a outra nova", () => {
    const r = destinosDasDivisoes([lida({ nome: "WC Social" }), lida({ nome: "WC Suite" })], neg({ diag_tipo_area: "Casa de banho" }));
    expect(r[0]).toEqual({ nome: "Casa de banho", prefixo: "", nova: false });
    expect(r[1]).toEqual({ nome: "Casa de banho suite", prefixo: "", nova: true });
  });
  it("segue a divisão que a leitura disse", () => {
    const r = destinosDasDivisoes([lida({ nome: "Cozinha", tipo: "Cozinha", corresponde_a: "cozinha" })], neg({ diag_tipo_area: "Casa de banho, Cozinha" }));
    expect(r[0].nome).toBe("Cozinha");
    expect(r[0].prefixo).toMatch(/^div_/);
  });
  it("duas lidas com o mesmo nome não vão para o mesmo sítio", () => {
    const r = destinosDasDivisoes([lida({ nome: "Sala", tipo: "Outra" }), lida({ nome: "Sala", tipo: "Outra" })], neg({ diag_tipo_area: "Casa de banho" }));
    expect(r.map((x) => x.nome)).toEqual(["Sala", "Sala 2"]);
  });
});

describe("nomeNovo", () => {
  it("WC → Casa de banho", () => {
    expect(nomeNovo({ nome: "WC Suite", tipo: "Casa de banho" })).toBe("Casa de banho suite");
    expect(nomeNovo({ nome: "WC", tipo: "Casa de banho" })).toBe("Casa de banho");
    expect(nomeNovo({ nome: "Cozinha", tipo: "Cozinha" })).toBe("Cozinha");
  });
});

describe("gravar e repor", () => {
  const proj = projetoDaLeitura(lida(), neg(), { nome: "Casa de banho", prefixo: "", nova: false }, 5).projeto;
  it("guarda o que havia como versão e grava o projeto e a planta", () => {
    const f = { estudio: '{"velho":1}', planta: '{"o":{"x":0,"y":0},"paredes":[],"pecas":[]}' };
    const w = Object.fromEntries(escritasDaGravacao(neg(f), [{ destino: { nome: "Casa de banho", prefixo: "", nova: false }, projeto: proj }], 99).escritas);
    expect(JSON.parse(w.estudio).origem).toBe("documentos");
    expect(lerPlanta(w.planta)?.paredes).toHaveLength(4);
    const vs = lerVersoes(w, "");
    expect(vs).toHaveLength(1);
    expect(vs[0]).toMatchObject({ em: 99, estudio: f.estudio, planta: f.planta });
  });
  it("sem nada antes, não guarda versão vazia", () => {
    const w = Object.fromEntries(escritasDaGravacao(neg({}), [{ destino: { nome: "Casa de banho", prefixo: "", nova: false }, projeto: proj }]).escritas);
    expect(w.estudio_versoes).toBeUndefined();
  });
  it("uma divisão nova entra no negócio e grava com o prefixo dela", () => {
    const w = escritasDaGravacao(neg({ diag_tipo_area: "Casa de banho" }), [{ destino: { nome: "Casa de banho suite", prefixo: "", nova: true }, projeto: proj }]).escritas;
    expect(w[0]).toEqual(["diag_tipo_area", "Casa de banho, Casa de banho suite"]);
    const chaves = w.map(([k]) => k);
    expect(chaves.some((k) => /^div_[a-z0-9]+_estudio$/.test(k))).toBe(true);
    const e = JSON.parse(w.find(([k]) => /_estudio$/.test(k))![1]);
    expect(e.area.prefixo).toMatch(/^div_/);
  });
  it("diz que divisões gravou", () => {
    const r = escritasDaGravacao(neg({ diag_tipo_area: "Casa de banho" }), [{ destino: { nome: "Casa de banho suite", prefixo: "", nova: true }, projeto: proj }]);
    expect(r.gravadas).toEqual(["Casa de banho suite"]);
    expect(r.falhadas).toEqual([]);
  });
  it("guarda só as 3 últimas versões", () => {
    let f: Record<string, string> = { estudio: "a", planta: "a" };
    for (let i = 0; i < 5; i++) f = { ...f, ...Object.fromEntries(escritasDaGravacao(neg(f), [{ destino: { nome: "Casa de banho", prefixo: "", nova: false }, projeto: proj }], i).escritas) };
    expect(lerVersoes(f, "")).toHaveLength(3);
  });
  it("repor troca a atual pela guardada (e dá para voltar)", () => {
    const f = { estudio: "novo", planta: "pn", estudio_versoes: JSON.stringify([{ em: 1, origem: "x", estudio: "velho", planta: "pv" }]) };
    const w = Object.fromEntries(escritasDeRepor(f, { nome: "Casa de banho", principal: true, prefixo: "" }, 7)!);
    expect(w.estudio).toBe("velho");
    expect(w.planta).toBe("pv");
    expect(lerVersoes(w, "")[0]).toMatchObject({ estudio: "novo", planta: "pn" });
    expect(escritasDeRepor({}, { nome: "Casa de banho", principal: true, prefixo: "" })).toBeNull();
  });
  it("versões estragadas leem-se como nenhuma", () => {
    expect(lerVersoes({ estudio_versoes: "{x" }, "")).toEqual([]);
  });
});

describe("produtosDaObra", () => {
  it("junta Necessidades, encomenda e orçamento sem repetir", () => {
    const d = {
      visita: { prod: [{ id: P1, n: "Base ZEUS", q: 1, un: "un" }, { id: P1, n: "Base ZEUS", q: 1 }] },
      obra: { ec: { linhas: [{ id: P2, n: "Sanita Rock", q: 1, un: "un", falta: 0 }, { id: "x", n: "base zeus" }] } },
      orc: { linhas: [{ t: "mat", d: "Revestimento Artic Moka", custo: 1, preco: 1 }, { t: "svc", sid: "pint", q: 1 }, { t: "mat", d: "" }] },
    } as unknown as Negocio;
    const r = produtosDaObra(d);
    expect(r.map((x) => x.n)).toEqual(["Base ZEUS", "Sanita Rock", "Revestimento Artic Moka"]);
    expect(r[2].id).toBeNull();
  });
});
