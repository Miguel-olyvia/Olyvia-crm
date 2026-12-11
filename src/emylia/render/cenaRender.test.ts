import { describe, expect, it } from "vitest";
import { modeloDoProduto, type NoCat, type ProdutoCat } from "../planta3d/catalogo3d";
import type { Espaco, PecaProduto } from "../planta3d/modelo";
import { cameraDaCena, cenaDoEspaco, impressaoDoPedido, pedidoRender, pontoPanorama, textoCanonico } from "./cenaRender";

const arvore: NoCat[] = [{ id: "c", n: "Canalização", pai: null }, { id: "c1", n: "Louças e torneiras", pai: "c" }, { id: "k", n: "Carpintaria", pai: null }, { id: "k1", n: "Mobiliário", pai: "k" }];
const prod = (id: string, n: string, no: string, sub: string): ProdutoCat => ({ id, n, no, sub });
const sanita = modeloDoProduto(prod("s1", "Sanita de chão", "c1", "Sanitas"), arvore);
const espelho = modeloDoProduto(prod("e1", "Espelho 60x80", "k1", "Espelhos"), arvore);
const proprio = { ...modeloDoProduto(prod("g1", "Base de duche 80×120", "c1", "Bases Duche"), arvore, { g1: "https://x.supabase.co/storage/v1/object/public/catalogo-modelos3d/a/b.glb" }) };
const modelos = { s1: sanita, e1: espelho, g1: proprio };

const peca = (id: string, produtoId: string, x: number, y: number, extra: Partial<PecaProduto> = {}): PecaProduto => ({
  id, produtoId, x, y, rotacao: 0, paredeEncosto: null, largura: 0.4, profundidade: 0.6, montagem: "chao", altura: 0, espelhada: false, ...extra,
});
// 2,2 × 1,7 m, no sentido dos ponteiros do relógio no ecrã (y para baixo)
const espaco: Espaco = {
  tipo: "wc", nome: "Casa de banho", peDireito: 2.5,
  paredes: [
    { id: "p1", a: { x: 0, y: 0 }, b: { x: 2.2, y: 0 }, espessura: 0.12 },
    { id: "p2", a: { x: 2.2, y: 0 }, b: { x: 2.2, y: 1.7 }, espessura: 0.12 },
    { id: "p3", a: { x: 2.2, y: 1.7 }, b: { x: 0, y: 1.7 }, espessura: 0.12 },
    { id: "p4", a: { x: 0, y: 1.7 }, b: { x: 0, y: 0 }, espessura: 0.12 },
  ],
  aberturas: [{ id: "a1", tipo: "porta", parede: "p3", posicao: 0.4, largura: 0.75, altura: 2.05, peitoril: 0 }, { id: "a2", tipo: "janela", parede: "p2", posicao: 0.5, largura: 0.6, altura: 0.6, peitoril: 1.5 }],
  pecas: [peca("x1", "s1", 1.1, 0.33), peca("x2", "e1", 1.8, 0.03, { montagem: "parede", altura: 1.1, largura: 0.6, profundidade: 0.03 }), peca("x3", "g1", 0.6, 0.45)],
  revestimentos: { pavimento: "ceramico_claro", parede: "azulejo_branco" },
} as unknown as Espaco;

describe("a cena do render", () => {
  const c = cenaDoEspaco(espaco, modelos);
  it("leva as paredes com a normal para dentro e os troços à volta das aberturas", () => {
    expect(c.paredes).toHaveLength(4);
    expect(c.paredes[0].normal).toEqual([0, 1]); // a de cima: o interior fica para baixo (y+)
    // a porta parte a parede de baixo em esquerda, verga e direita
    expect(c.paredes[2].trocos.length).toBe(3);
    // a janela: esquerda, peitoril, verga, direita
    expect(c.paredes[1].trocos.length).toBe(4);
    expect(c.aberturas.map((a) => a.tipo)).toEqual(["porta", "janela"]);
    expect(c.pavimento.tipo).toBe("azulejo");
  });
  it("põe as partes do genérico onde a tabela da app as põe", () => {
    const s = c.pecas.find((p) => p.id === "x1")!;
    expect(s.modelo.k).toBe("generico");
    if (s.modelo.k !== "generico") return;
    expect(s.modelo.glb).toMatch(/^\/modelos3d\/genericos\/.+\.glb$/);
    expect(s.modelo.partes.length).toBeGreaterThan(2);
    // cada parte tem posição, escala e rotação; o corpo leva a cor do produto
    for (const p of s.modelo.partes) { expect(p.pos).toHaveLength(3); expect(p.esc).toHaveLength(3); expect(p.rot).toHaveLength(3); }
    expect(s.modelo.partes.filter((p) => p.mat === "corpo").every((p) => p.cor === s.cor)).toBe(true);
  });
  it("as peças de parede levam a altura ao chão; um GLB próprio escala-se", () => {
    expect(c.pecas.find((p) => p.id === "x2")!.z).toBe(1.1);
    expect(c.pecas.find((p) => p.id === "x3")!.modelo).toEqual({ k: "glb", glb: "https://x.supabase.co/storage/v1/object/public/catalogo-modelos3d/a/b.glb" });
  });
  it("11/12: o revestimento e o pavimento levam a foto do Catálogo (só https)", () => {
    const foto = "https://cdn.exemplo.pt/navona.jpg";
    const mat = (f: string) => ({ id: "estudio:n", nome: "Revestimento TRAVERTINO NAVONA", tipo: "azulejo" as const, cor: "#d9d9d6", modulo: 0.6, foto: f });
    const comFoto = cenaDoEspaco({ ...espaco, revestimentos: { ...espaco.revestimentos, materiais: { parede: mat(foto), pavimento: mat("http://x.pt/a.jpg") } } } as Espaco, modelos);
    expect(comFoto.parede.foto).toBe(foto);
    expect(comFoto.pavimento.foto).toBeUndefined();
    expect(c.parede.foto).toBeUndefined();
  });
  it("uma peça sem produto carregado fica uma caixa", () => {
    const sem = cenaDoEspaco({ ...espaco, pecas: [peca("z", "naoha", 1, 1)] } as Espaco, modelos);
    expect(sem.pecas[0].modelo).toEqual({ k: "caixa" });
  });
});

describe("a câmara", () => {
  it("fica dentro da divisão, num canto sem peças à frente, a olhar para o meio", () => {
    const c = cenaDoEspaco(espaco, modelos);
    const k = cameraDaCena(c);
    const [x, y, z] = k.posicao;
    expect(x).toBeGreaterThan(0); expect(x).toBeLessThan(2.2);
    expect(y).toBeGreaterThan(0); expect(y).toBeLessThan(1.7);
    expect(z).toBe(1.55);
    expect(k.alvo).toEqual([1.1, 0.85, 1]);
    // nunca em cima da sanita (0,9 a 1,3 em x, junto à parede de cima)
    expect(Math.hypot(x - 1.1, y - 0.33)).toBeGreaterThan(0.4);
    expect(k.lente).toBe(16);
  });
});

describe("o ponto do 360", () => {
  it("fica dentro da divisão, longe das peças e das paredes, a olhar para as peças", () => {
    const c = cenaDoEspaco(espaco, modelos);
    const { posicao: [x, y, z], alvo } = pontoPanorama(c);
    expect(x).toBeGreaterThan(0.4); expect(x).toBeLessThan(1.8);
    expect(y).toBeGreaterThan(0.4); expect(y).toBeLessThan(1.3);
    expect(z).toBe(1.55);
    // longe da sanita (1,1; 0,33) e da base de duche (0,6; 0,45)
    expect(Math.hypot(x - 1.1, y - 0.33)).toBeGreaterThan(0.45);
    expect(alvo[2]).toBe(1.2);
    expect(Math.hypot(alvo[0] - x, alvo[1] - y)).toBeGreaterThan(0.1);
  });
});

describe("a impressão digital", () => {
  it("não depende da ordem das chaves e muda quando o projeto muda", async () => {
    expect(textoCanonico({ b: 1, a: [2, { d: 3, c: 4 }] })).toBe(textoCanonico({ a: [2, { c: 4, d: 3 }], b: 1 }));
    const a = pedidoRender("WC", { espaco, modelos }, { espaco, modelos });
    const b = pedidoRender("WC", { espaco, modelos }, { espaco: { ...espaco, peDireito: 2.6 }, modelos });
    const ha = await impressaoDoPedido(a);
    expect(ha).toMatch(/^[0-9a-f]{64}$/);
    expect(await impressaoDoPedido(pedidoRender("WC", { espaco, modelos }, { espaco, modelos }))).toBe(ha);
    expect(await impressaoDoPedido(b)).not.toBe(ha);
    // um desenho melhor no computador das fotos (VERSAO_DESENHO) também pede uma foto nova
    expect(await impressaoDoPedido({ ...a, desenho: a.desenho + 1 })).not.toBe(ha);
  });
});
