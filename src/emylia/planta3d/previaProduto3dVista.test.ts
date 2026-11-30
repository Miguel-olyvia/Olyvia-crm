// A cena da pré-visualização de um produto com a vista própria de cada tipo (vistaPrevia.ts): a torneira de lavatório pousa numa bancada e a de duche fica na parede, a coluna de duche vê-se
// inteira com o chão, a base de duche vê-se de cima, e o cenário nunca tapa a peça. Corre sem mocks, com a lógica real; o que o WebGL desenha só se vê ao vivo.
import { describe, expect, it } from "vitest";
import type { NoCat } from "./catalogo3d";
import { cantos, projetar, segmentoTocaCaixa, type Ponto } from "./__fixtures__/projecaoPinhole";
import { cenaDoProduto, modeloParaPrevia, type MedidaCm } from "./previaProduto3d";
import { FOV_PREVIA_GRAUS, MARGEM_PREVIA, PERFIS, camaraParaAspeto, perfilDaPrevia, textosDoProduto, type IdPerfil } from "./vistaPrevia";

interface Entrada { nome: string; sub?: string; arvore?: readonly NoCat[]; no?: string | null; medida?: MedidaCm; /** o perfil escolhido à mão (o classificador só dá «lavatorio_pousar» a um demo ou a uma escolha manual) */ perfil?: IdPerfil }
/** A cena como a ficha a monta: o modelo da pré-visualização, o perfil lido dos mesmos textos (textosDoProduto) e a cena desse perfil. */
function cena({ nome, sub, arvore = [], no = null, medida, perfil: forcado }: Entrada) {
  const m = modeloParaPrevia({ nome, sub, no, arvore, medida });
  const perfil = forcado ? PERFIS[forcado] : perfilDaPrevia(m.tipo, textosDoProduto({ sub, nome, arvore, no }));
  return { m, perfil, ...cenaDoProduto(m, perfil) };
}
const dist = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);
/** A distância das costas da peça à parede do fundo (y = 0 do plano): é 0 + a folga quando a peça encosta, e fica no meio da divisão quando não. */
const atrasDaPeca = (c: ReturnType<typeof cena>) => { const p = c.espaco.pecas[0]!; return p.y - p.profundidade / 2; };

describe("cenaDoProduto: a torneira de lavatório e a de duche não são a mesma cena", () => {
  const lav = cena({ nome: "Torneira X", sub: "Torneira Lavatorio" }), duche = cena({ nome: "Torneira X", sub: "Torneira Duche" });
  it("têm as mesmas medidas (é o mesmo tipo) mas perfis diferentes", () => {
    expect(lav.m.dimensoes).toEqual(duche.m.dimensoes);
    expect([lav.perfil.id, duche.perfil.id]).toEqual(["torneira_lavatorio", "torneira_parede"]);
  });
  it("a de lavatório pousa numa bancada a 0,85 m, encostada à parede do fundo (folga de 5 cm)", () => {
    expect(lav.contexto).toHaveLength(1);
    const [bancada] = lav.contexto;
    expect(bancada!.centro[1] + bancada!.tamanho[1] / 2).toBeCloseTo(0.85, 9); // o topo da bancada
    const peca = lav.espaco.pecas[0]!;
    expect(peca.altura).toBeCloseTo(0.85, 9);
    expect(peca.y - peca.profundidade / 2).toBeCloseTo(0.05, 9);
    expect(peca.paredeEncosto).toBeNull();
    expect(peca.rotacao).toBe(0);
    expect(lav.espaco.revestimentos.parede).toBe("azulejo_branco");
    expect(lav.espaco.revestimentos.pavimento).toBe("ceramico_claro");
  });
  it("a bancada cobre a peça (mais larga e mais funda) e a peça fica sobre ela, no meio", () => {
    const [b] = lav.contexto, p = lav.espaco.pecas[0]!;
    expect(b!.tamanho[0]).toBeGreaterThanOrEqual(p.largura + 0.7 - 1e-9);
    expect(b!.centro[0]).toBeCloseTo(p.x, 9);
    expect(b!.centro[2] - b!.tamanho[2] / 2).toBeCloseTo(0, 9); // encosta à parede do fundo (z = 0)
    expect(b!.centro[2] + b!.tamanho[2] / 2).toBeGreaterThan(p.y + p.profundidade / 2);
    expect(b!.cor).toMatch(/^#[0-9a-f]{6}$/i);
  });
  it("a de duche não tem apoio nenhum, fica a 1 m (a altura de omissão), encostada à parede do fundo e com azulejo na parede", () => {
    expect(duche.contexto).toEqual([]);
    expect(duche.espaco.pecas[0]!.altura).toBeCloseTo(1, 9);
    expect(atrasDaPeca(duche)).toBeCloseTo(PERFIS.torneira_parede.folgaParedeM, 9);
    expect(duche.espaco.revestimentos.parede).toBe("azulejo_branco");
  });
  it("a câmara refaz-se (chave e posição diferentes) quando só muda o perfil, e a de lavatório olha de mais alto", () => {
    expect(lav.camara.chave).not.toBe(duche.camara.chave);
    expect(lav.camara.pos).not.toEqual(duche.camara.pos);
    const elev = (c: typeof lav) => (Math.asin((c.camara.pos[1] - c.camara.alvo[1]) / dist(c.camara.pos, c.camara.alvo)) * 180) / Math.PI;
    expect(elev(lav)).toBeCloseTo(30, 6);
    expect(elev(duche)).toBeCloseTo(12, 6);
    expect(lav.camara.fov).toBe(FOV_PREVIA_GRAUS);
  });
  it("a câmara não depende do nome: o mesmo perfil e as mesmas medidas dão a mesma chave", () => {
    const outra = cena({ nome: "Misturadora CASSIO", sub: "Torneira Lavatorio" });
    expect(outra.camara.chave).toBe(lav.camara.chave);
  });
  it("a torneira de bidé pousa a 40 cm; a de cozinha numa bancada de 90 cm", () => {
    const bide = cena({ nome: "Torneira X", sub: "Torneira Bidé" }), coz = cena({ nome: "Torneira de cozinha X" });
    expect(bide.perfil.id).toBe("torneira_bide"); expect(bide.espaco.pecas[0]!.altura).toBeCloseTo(0.4, 9); expect(bide.contexto).toHaveLength(1);
    expect(coz.perfil.id).toBe("torneira_cozinha"); expect(coz.espaco.pecas[0]!.altura).toBeCloseTo(0.9, 9); expect(coz.contexto).toHaveLength(1);
    expect(coz.espaco.revestimentos.parede).toBe("tinta_branca");
  });
  it("o mesmo nome dá a mesma cena de lavatório quando a árvore o diz (o caminho conta, como na ficha real que não preenche a sub)", () => {
    const arvore: NoCat[] = [{ id: "t", n: "Torneiras", pai: null }, { id: "d", n: "Torneira Duche", pai: "t" }];
    expect(cena({ nome: "Misturadora CASSIO", arvore, no: "d" }).perfil.id).toBe("torneira_parede");
    expect(cena({ nome: "Misturadora CASSIO" }).perfil.id).toBe("torneira_lavatorio");
  });
});

describe("cenaDoProduto: as peças encostam à parede do fundo, e não flutuam no meio da divisão", () => {
  const ENCOSTADAS: [IdPerfil, Entrada][] = [
    ["torneira_parede", { nome: "Torneira X", sub: "Torneira Duche" }], ["coluna_duche", { nome: "Coluna de duche X" }], ["base_duche", { nome: "Base de duche 80x150" }],
    ["banheira", { nome: "Banheira Oval 170x75" }], ["louca", { nome: "Sanita X" }], ["movel", { nome: "Roupeiro X", medida: { largura: 200, comprimento: 200, espessura: 60 } }],
    ["parede", { nome: "Espelho LED 80x70" }], ["pousar", { nome: "Lavatório de pousar 50x40", perfil: "pousar" }],
    ["torneira_lavatorio", { nome: "Torneira X", sub: "Torneira Lavatorio" }], ["torneira_bide", { nome: "Torneira X", sub: "Torneira Bidé" }], ["torneira_cozinha", { nome: "Torneira de cozinha X" }],
  ];
  it.each(ENCOSTADAS)("%s: as costas da peça ficam à folga do perfil da parede do fundo", (id, entrada) => {
    const c = cena(entrada);
    expect(c.perfil.id).toBe(id);
    expect(c.perfil.encosto).toBe(true);
    expect(atrasDaPeca(c)).toBeCloseTo(c.perfil.folgaParedeM, 9);
    expect(atrasDaPeca(c)).toBeLessThanOrEqual(0.1); // nunca no meio da divisão
    const p = c.espaco.pecas[0]!, ys = c.espaco.paredes.flatMap((q) => [q.a.y, q.b.y]);
    expect(Math.min(...ys)).toBe(0);
    expect(p.y).toBeLessThan((Math.max(...ys) - Math.min(...ys)) / 2); // mais perto do fundo do que do meio
  });
  it("a peça não sai da divisão pelos lados nem pela frente (a divisão cresce com a profundidade da peça)", () => {
    for (const [, entrada] of ENCOSTADAS) {
      const c = cena(entrada), p = c.espaco.pecas[0]!, xs = c.espaco.paredes.flatMap((q) => [q.a.x, q.b.x]), ys = c.espaco.paredes.flatMap((q) => [q.a.y, q.b.y]);
      expect(p.x - p.largura / 2).toBeGreaterThanOrEqual(Math.min(...xs) - 1e-9);
      expect(p.x + p.largura / 2).toBeLessThanOrEqual(Math.max(...xs) + 1e-9);
      expect(p.y + p.profundidade / 2).toBeLessThanOrEqual(Math.max(...ys) + 1e-9);
    }
  });
  it("a câmara continua a olhar para o centro da caixa da peça encostada (o alvo acompanha a peça, não o meio da divisão)", () => {
    const c = cena({ nome: "Banheira Oval 170x75" }), p = c.espaco.pecas[0]!;
    expect(c.camara.alvo[0]).toBeCloseTo(p.x, 9);
    expect(c.camara.alvo[2]).toBeCloseTo(p.y, 9);
  });
});

describe("cenaDoProduto: a bancada acompanha a profundidade da peça (como já acompanha a largura)", () => {
  it("um lavatório de pousar de 60 cm de fundo cabe na bancada, com 5 cm de folga à frente e à folga da parede atrás", () => {
    const c = cena({ nome: "Lavatório de pousar 60x60", perfil: "pousar", medida: { largura: 60, comprimento: 60, espessura: 15 } });
    const p = c.espaco.pecas[0]!, b = c.contexto[0]!;
    expect(p.profundidade).toBeCloseTo(0.6, 9);
    expect(b.centro[2] - b.tamanho[2] / 2).toBeCloseTo(0, 9); // a bancada encosta à parede do fundo
    expect(b.centro[2] + b.tamanho[2] / 2).toBeGreaterThanOrEqual(p.y + p.profundidade / 2 + 0.05 - 1e-9); // a frente da peça não sai da bancada
    expect(b.tamanho[2]).toBeGreaterThan(PERFIS.pousar.apoio!.profundidadeM); // e a de 55 cm de sempre já não chegava
  });
  it("uma peça pouco funda fica com a profundidade do perfil (55 cm), e a divisão tem lugar para a bancada", () => {
    const c = cena({ nome: "Torneira X", sub: "Torneira Lavatorio" }), b = c.contexto[0]!;
    expect(b.tamanho[2]).toBeCloseTo(PERFIS.torneira_lavatorio.apoio!.profundidadeM, 9);
    const ys = c.espaco.paredes.flatMap((q) => [q.a.y, q.b.y]);
    expect(b.centro[2] + b.tamanho[2] / 2).toBeLessThanOrEqual(Math.max(...ys) + 1e-9);
  });
  it("a bancada funda continua a não tapar a peça nem a câmara (o segmento câmara-alvo não a atravessa)", () => {
    const c = cena({ nome: "Lavatório de pousar 60x60", perfil: "pousar", medida: { largura: 60, comprimento: 60, espessura: 15 } });
    for (const b of c.contexto) expect(segmentoTocaCaixa(c.camara.pos, c.camara.alvo, b.centro, [b.tamanho[0] / 2, b.tamanho[1] / 2, b.tamanho[2] / 2])).toBe(false);
    const p = c.espaco.pecas[0]!, ys = c.espaco.paredes.flatMap((q) => [q.a.y, q.b.y]);
    expect(b0(c).centro[2] + b0(c).tamanho[2] / 2).toBeLessThanOrEqual(Math.max(...ys) + 1e-9);
    expect(p.y).toBeGreaterThan(0);
  });
});
const b0 = (c: ReturnType<typeof cena>) => c.contexto[0]!;

describe("cenaDoProduto: a câmara leva a vista (a caixa e os ângulos) para o Visualizador3D a refazer com o aspeto real", () => {
  it("camara.vista traz a caixa enquadrada e os ângulos do perfil, e é a que gerou pos e alvo", () => {
    const c = cena({ nome: "Banheira Oval 170x75" }), v = c.camara.vista;
    expect(v.azimuteGraus).toBe(PERFIS.banheira.azimuteGraus);
    expect(v.elevacaoGraus).toBe(PERFIS.banheira.elevacaoGraus);
    expect(v.caixa.centro).toEqual(c.camara.alvo);
    expect(camaraParaAspeto(c.camara, 1).pos[0]).toBeCloseTo(c.camara.pos[0], 9);
  });
  it("com um ecrã largo a câmara de uma banheira aproxima-se (a peça enche mais) e a de uma torneira fica onde estava", () => {
    const banheira = cena({ nome: "Banheira Oval 170x75" }), torneira = cena({ nome: "Torneira X", sub: "Torneira Lavatorio" });
    const db = dist(banheira.camara.pos, banheira.camara.alvo), dl = dist(camaraParaAspeto(banheira.camara, 2.5).pos, banheira.camara.alvo);
    expect(dl).toBeLessThan(db * 0.9);
    expect(dist(camaraParaAspeto(torneira.camara, 2.5).pos, torneira.camara.alvo)).toBeCloseTo(dist(torneira.camara.pos, torneira.camara.alvo), 9);
  });
});

describe("cenaDoProduto: a coluna de duche vê-se inteira com o chão, a base de duche de cima", () => {
  it("coluna de duche: o ponto do chão por baixo da peça cai dentro do ecrã (a caixa vai até ao chão)", () => {
    const c = cena({ nome: "Coluna de duche X" });
    expect(c.perfil.id).toBe("coluna_duche");
    const p = c.espaco.pecas[0]!;
    const chao = projetar([p.x, 0, p.y], c.camara.pos, c.camara.alvo, c.camara.fov);
    expect(chao.profundidade).toBeGreaterThan(0);
    expect(Math.abs(chao.x)).toBeLessThanOrEqual(1 / MARGEM_PREVIA + 1e-9);
    expect(Math.abs(chao.y)).toBeLessThanOrEqual(1 / MARGEM_PREVIA + 1e-9);
    // e o topo da peça também
    const topo = projetar([p.x, p.altura + c.m.dimensoes.alturaCm / 100, p.y], c.camara.pos, c.camara.alvo, c.camara.fov);
    expect(Math.abs(topo.y)).toBeLessThanOrEqual(1 / MARGEM_PREVIA + 1e-9);
    expect(c.camara.alvo[1]).toBeCloseTo((p.altura + c.m.dimensoes.alturaCm / 100) / 2, 9); // o centro de chão a topo
  });
  it("base de duche 80×150: a câmara está bem acima do alvo (elevação ≥ 50°) e a peça cabe", () => {
    const c = cena({ nome: "Base de duche 80x150" });
    expect(c.perfil.id).toBe("base_duche");
    const elev = (Math.asin((c.camara.pos[1] - c.camara.alvo[1]) / dist(c.camara.pos, c.camara.alvo)) * 180) / Math.PI;
    expect(elev).toBeGreaterThanOrEqual(50);
    const p = c.espaco.pecas[0]!, a = c.m.dimensoes.alturaCm / 100;
    for (const q of cantos([p.x, p.altura + a / 2, p.y], [p.largura / 2, a / 2, p.profundidade / 2])) {
      const e = projetar(q, c.camara.pos, c.camara.alvo, c.camara.fov);
      expect(Math.max(Math.abs(e.x), Math.abs(e.y))).toBeLessThanOrEqual(1 / MARGEM_PREVIA + 1e-9);
    }
  });
});

describe("cenaDoProduto: o cenário não tapa a peça", () => {
  const PRODUTOS: [IdPerfil, Entrada][] = [
    ["torneira_lavatorio", { nome: "Torneira X", sub: "Torneira Lavatorio" }], ["torneira_bide", { nome: "Torneira X", sub: "Torneira Bidé" }], ["torneira_cozinha", { nome: "Torneira de cozinha X" }],
    ["torneira_parede", { nome: "Torneira X", sub: "Torneira Duche" }], ["coluna_duche", { nome: "Coluna de duche X" }], ["base_duche", { nome: "Base de duche 80x150" }],
    ["banheira", { nome: "Banheira Oval 170x75" }], ["louca", { nome: "Sanita X" }], ["pousar", { nome: "Lavatório de pousar 50x40", perfil: "pousar" }], ["movel", { nome: "Roupeiro X", medida: { largura: 200, comprimento: 200, espessura: 60 } }],
    ["parede", { nome: "Espelho LED 80x70" }], ["generico", { nome: "Parafuso" }],
  ];
  it.each(PRODUTOS)("%s: a câmara não está dentro de nenhuma caixa nem o segmento até ao alvo a atravessa", (id, entrada) => {
    const c = cena(entrada);
    expect(c.perfil.id).toBe(id);
    for (const b of c.contexto) {
      const meia: Ponto = [b.tamanho[0] / 2, b.tamanho[1] / 2, b.tamanho[2] / 2];
      expect(segmentoTocaCaixa(c.camara.pos, c.camara.alvo, b.centro, meia)).toBe(false);
    }
  });
  it("e o mesmo com uma peça pequena (5 cm) e uma grande (4 m)", () => {
    for (const medida of [{ largura: 5, comprimento: 5, espessura: 5 }, { largura: 400, comprimento: 400, espessura: 400 }]) {
      for (const sub of ["Torneira Lavatorio", "Torneira Bidé"]) {
        const c = cena({ nome: "Torneira X", sub, medida });
        for (const b of c.contexto) expect(segmentoTocaCaixa(c.camara.pos, c.camara.alvo, b.centro, [b.tamanho[0] / 2, b.tamanho[1] / 2, b.tamanho[2] / 2])).toBe(false);
      }
    }
  });
});

// O que o Visualizador3D exige da cena (Camaras em Visualizador3D.tsx): as paredes dão a caixa, a câmara explícita tem de ficar entre o minDistance (distMin) e o maxDistance (maior × 4 + 6)
// dos controlos, e a peça cabe na divisão. Os mesmos casos de previaProduto3d.test.ts, agora com as vistas por tipo.
describe("cenaDoProduto com perfis cumpre as pré-condições do visualizador, sem mocks", () => {
  const CASOS: Entrada[] = [
    { nome: "Torneira Lavatorio X" }, { nome: "Torneira Duche X" }, { nome: "Coluna de duche X" }, { nome: "Base de duche 80x150" },
    { nome: "Torneira Teste", medida: { largura: 5, comprimento: 5, espessura: 5 } }, { nome: "Torneira Lavatorio X", medida: { largura: 400, comprimento: 400, espessura: 400 } },
    { nome: "Lavatório de pousar 50x40", perfil: "pousar" }, { nome: "Torneira de cozinha X" }, { nome: "Roupeiro", medida: { largura: 400, comprimento: 400, espessura: 400 } },
  ];
  it.each(CASOS)("%j", (entrada) => {
    const { espaco, modelos, camara } = cena(entrada);
    expect(espaco.paredes).toHaveLength(4);
    const xs = espaco.paredes.map((p) => p.a.x), ys = espaco.paredes.map((p) => p.a.y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const maior = Math.max(x1 - x0, y1 - y0, 1);
    for (const v of [x0, x1, y0, y1, maior, espaco.peDireito, camara.distMin, camara.distMax, ...camara.pos, ...camara.alvo]) expect(Number.isFinite(v)).toBe(true);
    const d = dist(camara.pos, camara.alvo);
    expect(d).toBeGreaterThanOrEqual(camara.distMin);
    expect(d).toBeGreaterThanOrEqual(0.15);
    expect(d).toBeLessThanOrEqual(maior * 4 + 6);
    const peca = espaco.pecas[0]!, m = modelos[peca.produtoId]!;
    expect(peca.x - peca.largura / 2).toBeGreaterThanOrEqual(x0);
    expect(peca.x + peca.largura / 2).toBeLessThanOrEqual(x1);
    expect(peca.y - peca.profundidade / 2).toBeGreaterThanOrEqual(y0);
    expect(peca.y + peca.profundidade / 2).toBeLessThanOrEqual(y1);
    expect(peca.altura + m.dimensoes.alturaCm / 100).toBeLessThanOrEqual(espaco.peDireito);
  });
});

describe("cenaDoProduto: o perfil genérico fica como estava", () => {
  it("a peça ao centro da divisão quadrada e sem contexto", () => {
    const c = cena({ nome: "Parafuso" });
    expect(c.perfil).toBe(PERFIS.generico);
    const xs = c.espaco.paredes.map((p) => p.a.x), ys = c.espaco.paredes.map((p) => p.a.y);
    const p = c.espaco.pecas[0]!;
    expect(p.x).toBeCloseTo((Math.min(...xs) + Math.max(...xs)) / 2, 9);
    expect(p.y).toBeCloseTo((Math.min(...ys) + Math.max(...ys)) / 2, 9);
    expect(c.contexto).toEqual([]);
    expect(c.espaco.revestimentos.parede).toBe("tinta_branca");
  });
  it("com encosto, a peça fica encostada ao fundo (mudança pedida): y = folga + profundidade / 2", () => {
    const c = cena({ nome: "Torneira X", sub: "Torneira Lavatorio" }), p = c.espaco.pecas[0]!;
    expect(p.y).toBeCloseTo(PERFIS.torneira_lavatorio.folgaParedeM + p.profundidade / 2, 9);
  });
});
