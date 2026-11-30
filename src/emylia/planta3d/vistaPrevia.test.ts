// A vista de partida da pré-visualização de um produto: o enquadramento (a peça cabe SEMPRE com a mesma margem, seja uma torneira de 20 cm ou um roupeiro de 2 m), o perfil de cada tipo
// (de onde se vê, o que a rodeia) e a leitura do subtipo da torneira (lavatório, bidé, cozinha, duche). Puro: sem three nem React.
import { describe, expect, it } from "vitest";
import type { NoCat, TipoMockup } from "./catalogo3d";
import { cantos, projetar, type Ponto } from "./__fixtures__/projecaoPinhole";
import {
  ELEVACAO_MAX_GRAUS, FOV_PREVIA_GRAUS, MARGEM_PREVIA, PERFIL_DO_TIPO, PERFIS, aspetoDoCanvas, camaraParaAspeto, direcaoDe, enquadrarCaixa, perfilDaPrevia, textosDoProduto,
  type CaixaM, type IdPerfil, type V3,
} from "./vistaPrevia";

const IDS = Object.keys(PERFIS) as IdPerfil[];
const PEQUENA: CaixaM = { centro: [1, 0.95, 0.125], meia: [0.04, 0.1, 0.075] }; // uma torneira de 8 × 15 × 20 cm
const GRANDE: CaixaM = { centro: [1.5, 1, 0.4], meia: [1, 1, 0.3] }; // um roupeiro de 2 × 2 × 0,6 m

/** O maior |x| ou |y| (ecrã normalizado) entre os 8 cantos, vistos pela câmara que enquadrarCaixa devolveu. */
function extremoNoEcra(caixa: CaixaM, id: IdPerfil, aspeto = 1): { x: number; y: number; minProf: number } {
  const e = enquadrarCaixa(caixa, PERFIS[id], { fovGraus: FOV_PREVIA_GRAUS, aspeto });
  const ps = cantos(caixa.centro, caixa.meia).map((c) => projetar(c, e.pos, e.alvo, FOV_PREVIA_GRAUS, aspeto));
  return { x: Math.max(...ps.map((p) => Math.abs(p.x))), y: Math.max(...ps.map((p) => Math.abs(p.y))), minProf: Math.min(...ps.map((p) => p.profundidade)) };
}

describe("enquadrarCaixa: a peça cabe com a MESMA margem, em qualquer tamanho e de qualquer lado", () => {
  const CASOS = IDS.flatMap((id) => [[id, "pequena", PEQUENA], [id, "grande", GRANDE]] as [IdPerfil, string, CaixaM][]);
  it.each(CASOS)("%s, peça %s: o canto limitante toca exactamente 1/margem do meio ecrã", (id, _nome, caixa) => {
    const r = extremoNoEcra(caixa, id);
    expect(r.minProf).toBeGreaterThan(0);
    expect(Math.max(r.x, r.y)).toBeCloseTo(1 / MARGEM_PREVIA, 6);
    expect(Math.max(r.x, r.y)).toBeLessThanOrEqual(1 / MARGEM_PREVIA + 1e-9);
  });
  it("o alvo é o centro da caixa e a câmara fica na direcção dos ângulos", () => {
    const e = enquadrarCaixa(PEQUENA, PERFIS.torneira_lavatorio, { fovGraus: FOV_PREVIA_GRAUS });
    expect(e.alvo).toEqual(PEQUENA.centro);
    const d = direcaoDe(PERFIS.torneira_lavatorio);
    for (let i = 0; i < 3; i++) expect(e.pos[i]).toBeCloseTo(PEQUENA.centro[i]! + d[i]! * e.dist, 9);
  });
  it("é uma homotetia: uma peça k vezes maior pede uma câmara k vezes mais longe (a torneira e o roupeiro ocupam o mesmo no ecrã)", () => {
    const k = 2 / 0.15;
    const a = enquadrarCaixa({ centro: [0, 0, 0], meia: [0.04, 0.1, 0.075] }, PERFIS.movel, { fovGraus: FOV_PREVIA_GRAUS });
    const b = enquadrarCaixa({ centro: [0, 0, 0], meia: [0.04 * k, 0.1 * k, 0.075 * k] }, PERFIS.movel, { fovGraus: FOV_PREVIA_GRAUS });
    expect(a.dist).toBeGreaterThan(0.15); // não bate no piso: é a conta exacta
    expect(b.dist / a.dist).toBeCloseTo(k, 6);
  });
  it("com um ecrã mais largo (aspeto 2) o limite horizontal fica dentro e o vertical toca a margem", () => {
    const r = extremoNoEcra(GRANDE, "movel", 2);
    expect(r.x).toBeLessThanOrEqual(1 / MARGEM_PREVIA + 1e-9);
    expect(r.y).toBeCloseTo(1 / MARGEM_PREVIA, 6);
  });
  it("um ecrã mais alto do que largo (aspeto 0,5) também cabe", () => {
    const r = extremoNoEcra(GRANDE, "banheira", 0.5);
    expect(r.x).toBeCloseTo(1 / MARGEM_PREVIA, 6);
    expect(r.y).toBeLessThanOrEqual(1 / MARGEM_PREVIA + 1e-9);
  });
  it("os limites do zoom: distMin ≤ dist ≤ distMax, distMax = 3 × dist, e não entra no objecto", () => {
    for (const id of IDS) for (const caixa of [PEQUENA, GRANDE]) {
      const e = enquadrarCaixa(caixa, PERFIS[id], { fovGraus: FOV_PREVIA_GRAUS });
      const raio = Math.hypot(...caixa.meia);
      expect(e.distMin).toBeLessThanOrEqual(e.dist);
      expect(e.distMax).toBeCloseTo(3 * e.dist, 9);
      expect(e.distMin).toBeGreaterThanOrEqual(Math.min(e.dist, raio * 1.1) - 1e-9);
      expect(e.near).toBeGreaterThan(0);
      expect(e.far).toBeGreaterThan(e.near);
    }
  });
  it("uma elevação de 90° não dá NaN (fica limitada)", () => {
    expect(ELEVACAO_MAX_GRAUS).toBeLessThan(90);
    const d = direcaoDe({ azimuteGraus: 0, elevacaoGraus: 90 });
    expect(d.every(Number.isFinite)).toBe(true);
    const e = enquadrarCaixa(PEQUENA, { azimuteGraus: 10, elevacaoGraus: 90 }, { fovGraus: FOV_PREVIA_GRAUS });
    for (const v of [...e.pos, ...e.alvo, e.dist, e.distMin, e.distMax, e.near, e.far]) expect(Number.isFinite(v)).toBe(true);
    const r = projetar(PEQUENA.centro as Ponto, e.pos, e.alvo, FOV_PREVIA_GRAUS);
    expect(Number.isFinite(r.x) && Number.isFinite(r.y)).toBe(true);
  });
  it("direcaoDe é unitária e olha para +z com azimute 0", () => {
    const d: V3 = direcaoDe({ azimuteGraus: 0, elevacaoGraus: 0 });
    expect(d[0]).toBeCloseTo(0); expect(d[1]).toBeCloseTo(0); expect(d[2]).toBeCloseTo(1);
    expect(Math.hypot(...direcaoDe({ azimuteGraus: 33, elevacaoGraus: 41 }))).toBeCloseTo(1, 12);
  });
});

describe("perfilDaPrevia: uma torneira de lavatório, de bidé, de cozinha e de duche não se vêem da mesma maneira", () => {
  const perfil = (tipo: TipoMockup, ...textos: string[]) => perfilDaPrevia(tipo, textos).id;
  it("torneira: o subtipo vem do caminho da árvore, do nome ou da subcategoria", () => {
    expect(perfil("torneira", "", "Misturadora X", "Torneiras / Torneira Lavatorio")).toBe("torneira_lavatorio");
    expect(perfil("torneira", "", "Misturadora X", "Torneiras / Torneira Pé Alto")).toBe("torneira_lavatorio");
    for (const c of ["Torneira Duche", "Torneira Banheira", "Torneira Encastre", "Chuveiro Higiénico"]) expect(perfil("torneira", "", "Misturadora X", `Torneiras / ${c}`)).toBe("torneira_parede");
    expect(perfil("torneira", "", "Misturadora X", "Torneiras / Torneira Bidé")).toBe("torneira_bide");
    expect(perfil("torneira", "", "Misturadora X", "Torneiras / Torneira de cozinha")).toBe("torneira_cozinha");
  });
  it("o caminho «Casa de banho / Torneiras» não faz de uma torneira sem subtipo uma torneira de duche (a palavra «banho» sozinha não conta)", () => {
    expect(perfil("torneira", "", "Misturadora CASSIO", "Casa de banho / Torneiras")).toBe("torneira_lavatorio");
    expect(perfil("torneira", "", "Misturadora CASSIO", "Casa de Banho")).toBe("torneira_lavatorio");
    expect(perfil("torneira", "Torneiras", "Misturadora X", "Casa de banho / Torneiras")).toBe("torneira_lavatorio");
  });
  it("«banheira» e «duche» continuam a mandar para a parede, mesmo dentro de «Casa de banho»", () => {
    expect(perfil("torneira", "", "Misturadora CASSIO", "Casa de banho / Torneira Banheira")).toBe("torneira_parede");
    expect(perfil("torneira", "", "Misturadora CASSIO", "Casa de banho / Torneira Duche")).toBe("torneira_parede");
    expect(perfil("torneira", "Torneira Banheira", "Misturadora X", "")).toBe("torneira_parede");
  });
  it("sem pistas (um nome como «Misturadora CASSIO») é uma torneira de lavatório", () => {
    expect(perfil("torneira", "", "Misturadora CASSIO", "")).toBe("torneira_lavatorio");
    expect(perfil("torneira")).toBe("torneira_lavatorio");
  });
  it("a subcategoria manda sobre o nome, e o nome sobre o caminho", () => {
    expect(perfil("torneira", "Torneira Duche", "Torneira de lavatório X", "")).toBe("torneira_parede");
    expect(perfil("torneira", "", "Torneira de lavatório X", "Torneiras / Torneira Duche")).toBe("torneira_lavatorio");
  });
  it("o chuveiro higiénico ganha ao bidé («chuveiro higienico para bide»)", () => { expect(perfil("torneira", "", "Chuveiro higiénico para bidé", "")).toBe("torneira_parede"); });
  it("«bide» é palavra inteira: «bidefix» não conta", () => { expect(perfil("torneira", "", "Misturadora bidefix", "")).toBe("torneira_lavatorio"); });
  it("o tipo torneira_cozinha não lê texto nenhum", () => { expect(perfil("torneira_cozinha", "Torneira Duche", "lavatório")).toBe("torneira_cozinha"); });
  it("os outros tipos têm o seu perfil: coluna e resguardo de duche, base de duche, banheira, louça, móvel, parede e o genérico", () => {
    expect(perfil("coluna_duche")).toBe("coluna_duche");
    expect(perfil("resguardo")).toBe("coluna_duche");
    expect(perfil("base_duche")).toBe("base_duche");
    expect(perfil("banheira")).toBe("banheira");
    for (const t of ["sanita", "sanita_suspensa", "bide", "lavatorio"] as const) expect(perfil(t)).toBe("louca");
    expect(perfil("lavatorio_pousar")).toBe("pousar");
    for (const t of ["movel_lavatorio", "movel", "coluna", "armario_alto", "roupeiro", "frigorifico", "fogao", "eletro", "bancada", "secretaria"] as const) expect(perfil(t)).toBe("movel");
    for (const t of ["espelho", "armario_espelho", "quadro", "radiador", "toalheiro", "candeeiro", "prateleira", "acessorio"] as const) expect(perfil(t)).toBe("parede");
    for (const t of ["caixa", "cama", "sofa", "mesa", "porta", "janela", "tampo", "placa", "sifao", "lava_loica"] as const) expect(perfil(t)).toBe("generico");
  });
  it("todos os perfis menos o genérico encostam à parede do fundo, com uma folga pequena (a parede começa em y = 0)", () => {
    for (const id of IDS) {
      const p = PERFIS[id];
      if (id === "generico") { expect(p.encosto).toBe(false); continue; }
      expect(p.encosto, id).toBe(true);
      expect(p.folgaParedeM, id).toBeGreaterThanOrEqual(0);
      expect(p.folgaParedeM, id).toBeLessThanOrEqual(0.1);
    }
    // as peças de chão e de parede (sem apoio) ficam a 1 cm da parede; as que pousam numa bancada deixam o espaço da bica
    for (const id of ["torneira_parede", "coluna_duche", "base_duche", "banheira", "louca", "movel", "parede"] as IdPerfil[]) expect(PERFIS[id].folgaParedeM, id).toBeCloseTo(0.01, 9);
  });
  it("todos os tipos têm um perfil que existe, e todos os perfis têm ângulos válidos", () => {
    for (const id of Object.values(PERFIL_DO_TIPO)) expect(PERFIS[id].id).toBe(id);
    for (const p of Object.values(PERFIS)) { expect(p.elevacaoGraus).toBeGreaterThanOrEqual(0); expect(p.elevacaoGraus).toBeLessThanOrEqual(ELEVACAO_MAX_GRAUS); }
  });
  it("a torneira de lavatório vê-se de mais alto do que a de duche, e a base de duche de cima (≥ 50°)", () => {
    expect(PERFIS.torneira_lavatorio.elevacaoGraus).toBeGreaterThan(PERFIS.torneira_parede.elevacaoGraus);
    expect(PERFIS.base_duche.elevacaoGraus).toBeGreaterThanOrEqual(50);
  });
  it("só o genérico fica sem encosto, como hoje; os que pousam num apoio têm a medida dele", () => {
    expect(PERFIS.generico.encosto).toBe(false);
    expect(PERFIS.generico.azimuteGraus).toBe(45);
    expect(PERFIS.generico.elevacaoGraus).toBeCloseTo((Math.atan2(0.6, Math.SQRT2) * 180) / Math.PI, 6);
    expect(PERFIS.torneira_lavatorio.apoio?.alturaM).toBe(0.85);
    expect(PERFIS.torneira_bide.apoio?.alturaM).toBe(0.4);
    expect(PERFIS.torneira_cozinha.apoio?.alturaM).toBe(0.9);
    expect(PERFIS.pousar.apoio?.alturaM).toBe(0.85);
    expect(PERFIS.torneira_parede.apoio).toBeNull();
    expect(PERFIS.coluna_duche.caixa).toBe("peca_e_chao");
  });
});

describe("camaraParaAspeto: o enquadramento da ficha refaz-se com o aspeto REAL do canvas (largo, não quadrado)", () => {
  const BANHEIRA: CaixaM = { centro: [1, 0.3, 0.5], meia: [0.85, 0.3, 0.375] }; // 1,7 × 0,6 × 0,75 m
  const TORNEIRA: CaixaM = { centro: [1, 0.95, 0.125], meia: [0.04, 0.1, 0.075] };
  const camara = (caixa: CaixaM, id: IdPerfil) => {
    const e = enquadrarCaixa(caixa, PERFIS[id], { fovGraus: FOV_PREVIA_GRAUS });
    return { chave: id, pos: e.pos, alvo: e.alvo, distMin: e.distMin, distMax: e.distMax, fov: FOV_PREVIA_GRAUS, vista: { caixa, azimuteGraus: PERFIS[id].azimuteGraus, elevacaoGraus: PERFIS[id].elevacaoGraus } };
  };
  const extremo = (caixa: CaixaM, c: { pos: V3; alvo: V3 }, aspeto: number) => {
    const ps = cantos(caixa.centro, caixa.meia).map((q) => projetar(q, c.pos, c.alvo, FOV_PREVIA_GRAUS, aspeto));
    return { x: Math.max(...ps.map((p) => Math.abs(p.x))), y: Math.max(...ps.map((p) => Math.abs(p.y))) };
  };
  it.each([["banheira", BANHEIRA], ["torneira_lavatorio", TORNEIRA]] as [IdPerfil, CaixaM][])("%s com aspeto 2,5: toca a margem (1/1,2)", (id, caixa) => {
    const quadrada = camara(caixa, id), larga = camaraParaAspeto(quadrada, 2.5);
    const r = extremo(caixa, larga, 2.5), antes = extremo(caixa, quadrada, 2.5);
    expect(Math.max(r.x, r.y)).toBeCloseTo(1 / MARGEM_PREVIA, 6);
    // a peça larga (banheira) enchia pouco um ecrã largo com a câmara de aspeto 1; a alta e estreita (torneira) já era limitada na vertical e fica igual
    if (id === "banheira") expect(Math.max(antes.x, antes.y)).toBeLessThan(1 / MARGEM_PREVIA - 0.05);
    else expect(Math.max(antes.x, antes.y)).toBeCloseTo(1 / MARGEM_PREVIA, 6);
    expect(larga.alvo).toEqual(quadrada.alvo);
    expect(larga.fov).toBe(FOV_PREVIA_GRAUS);
    expect(larga.distMax).toBeCloseTo(3 * Math.hypot(larga.pos[0] - larga.alvo[0], larga.pos[1] - larga.alvo[1], larga.pos[2] - larga.alvo[2]), 9);
    expect(larga.distMin).toBeLessThanOrEqual(Math.hypot(larga.pos[0] - larga.alvo[0], larga.pos[1] - larga.alvo[1], larga.pos[2] - larga.alvo[2]));
  });
  it("a banheira e a torneira ficam com a MESMA margem no ecrã largo", () => {
    const b = camaraParaAspeto(camara(BANHEIRA, "banheira"), 2.5), t = camaraParaAspeto(camara(TORNEIRA, "torneira_lavatorio"), 2.5);
    const eb = extremo(BANHEIRA, b, 2.5), et = extremo(TORNEIRA, t, 2.5);
    expect(Math.max(eb.x, eb.y)).toBeCloseTo(Math.max(et.x, et.y), 6);
  });
  it("o aspeto 1 deixa a câmara como está, e sem `vista` (a cena do revestimento) devolve a mesma câmara", () => {
    const c = camara(BANHEIRA, "banheira");
    const igual = camaraParaAspeto(c, 1);
    for (let i = 0; i < 3; i++) { expect(igual.pos[i]).toBeCloseTo(c.pos[i]!, 9); expect(igual.alvo[i]).toBeCloseTo(c.alvo[i]!, 9); }
    const { vista: _v, ...sem } = c;
    expect(camaraParaAspeto(sem, 2.5)).toBe(sem);
  });
  it("um ecrã estreito (aspeto 0,5) também cabe", () => {
    const c = camaraParaAspeto(camara(BANHEIRA, "banheira"), 0.5), r = extremo(BANHEIRA, c, 0.5);
    expect(Math.max(r.x, r.y)).toBeCloseTo(1 / MARGEM_PREVIA, 6);
  });
  it("aspetoDoCanvas: largura / altura, para baixo em passos de 0,05 (a peça cabe sempre); tamanho ainda por medir ou absurdo dá 1 ou fica dentro de 0,25 a 4", () => {
    expect(aspetoDoCanvas(500, 200)).toBeCloseTo(2.5, 9);
    expect(aspetoDoCanvas(503, 200)).toBeCloseTo(2.5, 9); // 2,515 desce para 2,5
    expect(aspetoDoCanvas(500, 500)).toBe(1);
    expect(aspetoDoCanvas(0, 0)).toBe(1);
    expect(aspetoDoCanvas(300, 0)).toBe(1);
    expect(aspetoDoCanvas(Number.NaN, 200)).toBe(1);
    expect(aspetoDoCanvas(5000, 100)).toBe(4);
    expect(aspetoDoCanvas(100, 5000)).toBe(0.25);
  });
});

describe("textosDoProduto: a mesma lista na ficha e na miniatura", () => {
  it("sub, nome e caminho da árvore, por esta ordem; sem sub fica vazio", () => {
    const arvore: NoCat[] = [{ id: "a", n: "Torneiras", pai: null }, { id: "b", n: "Torneira Duche", pai: "a" }];
    expect(textosDoProduto({ sub: "Sub", nome: "Nome", arvore, no: "b" })).toEqual(["Sub", "Nome", "Torneiras / Torneira Duche"]);
    expect(textosDoProduto({ nome: "Nome", arvore: [], no: null })).toEqual(["", "Nome", ""]);
  });
});
