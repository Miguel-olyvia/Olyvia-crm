// 28/11 (a cor fiel ao hex no 3D da ficha): «Antracite» #645E5E aparecia a #B3ADAA na Olyvia. A pré-visualização do produto ganha uma iluminação própria («fiel»); a planta, o Estúdio da obra
// e a casa toda ficam na de sempre («estudio»). Estes testes fixam os dois conjuntos de números (sem WebGL: o jsdom não o tem; que a cor sai fiel mediu-se no browser, em calibracao-*.json).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { GANHO_DIFUSO_POR_UNIDADE, ILUMINACOES, LIMITE_METAL_FIEL, precisaAmbienteDeMetal, resolverIluminacao } from "./iluminacaoFiel";

describe("iluminação «estudio» (a de sempre: planta, Estúdio da obra, casa toda)", () => {
  it("é a omissão: sem pedir nada, saem exactamente os números que o Visualizador3D tinha escritos", () => {
    expect(resolverIluminacao(undefined)).toBe(ILUMINACOES.estudio);
    expect(resolverIluminacao("estudio")).toBe(ILUMINACOES.estudio);
    expect(ILUMINACOES.estudio).toEqual({
      toneMapping: "aces", exposicao: 1.08,
      hemisferio: { ceu: "#fffcf3", chao: "#878e84", intensidade: 0.95 },
      key: { cor: "#fffcf2", intensidade: 2.8 },
      fill: { cor: "#d8e5e1", intensidade: 0.8 },
      ambiente: { paraTodos: true, intensidade: 1.05 },
    });
  });
});

describe("iluminação «fiel» (a pré-visualização do produto: ficha e vista de família)", () => {
  it("é a variante G medida: sem tone mapping, hemisfério 2,08 e luz principal 1,4, ambos brancos, sem enchimento", () => {
    expect(resolverIluminacao("fiel")).toBe(ILUMINACOES.fiel);
    expect(ILUMINACOES.fiel).toEqual({
      toneMapping: "nenhum", exposicao: 1,
      hemisferio: { ceu: "#ffffff", chao: "#878e84", intensidade: 2.08 },
      key: { cor: "#ffffff", intensidade: 1.4 },
      fill: null,
      ambiente: { paraTodos: false, intensidade: 1.05 },
    });
  });
  it("a soma dos ganhos difusos da face de cima é 1: uma peça com o hex H desenha-se com o hex H", () => {
    const f = ILUMINACOES.fiel;
    const soma = f.hemisferio.intensidade * GANHO_DIFUSO_POR_UNIDADE.hemisferio + f.key.intensidade * GANHO_DIFUSO_POR_UNIDADE.key;
    expect(soma).toBeGreaterThan(0.99);
    expect(soma).toBeLessThan(1.01);
  });
  it("não clareia: a luz difusa total do «estudio» é bem mais de 1 (é daí que vinha o aclarar), a do «fiel» fica em 1", () => {
    const e = ILUMINACOES.estudio;
    const g = GANHO_DIFUSO_POR_UNIDADE;
    const estudio = e.hemisferio.intensidade * g.hemisferio + e.key.intensidade * g.key + (e.fill?.intensidade ?? 0) * g.fill + (e.ambiente.paraTodos ? e.ambiente.intensidade * g.ambiente : 0);
    expect(estudio).toBeGreaterThan(2);
  });
});

describe("metais no modo «fiel» (sem ambiente na cena, só eles levam o mapa de reflexos)", () => {
  it("só os materiais com metalness a partir de 0,5 e sem mapa próprio o pedem", () => {
    expect(LIMITE_METAL_FIEL).toBe(0.5);
    expect(precisaAmbienteDeMetal({ metalness: 1, envMap: null })).toBe(true);
    expect(precisaAmbienteDeMetal({ metalness: 0.5, envMap: null })).toBe(true);
    expect(precisaAmbienteDeMetal({ metalness: 0.49, envMap: null })).toBe(false);
    expect(precisaAmbienteDeMetal({ metalness: 0, envMap: null })).toBe(false);
    expect(precisaAmbienteDeMetal({ envMap: null })).toBe(false);
    // o metal da zona que já tem o mapa com contraste (ambienteMetal.ts) fica como está
    expect(precisaAmbienteDeMetal({ metalness: 1, envMap: {} })).toBe(false);
  });
});

// Quem liga o «fiel»: só a pré-visualização do produto (Previa3DProduto.tsx, que a ficha e a vista de família usam). Os outros usos do Visualizador3D não passam a prop.
function ficheirosTsx(pasta: string): string[] {
  return readdirSync(pasta).flatMap((n) => {
    const p = join(pasta, n);
    if (statSync(p).isDirectory()) return n === "node_modules" ? [] : ficheirosTsx(p);
    return /\.tsx$/.test(n) && !/\.test\.tsx$/.test(n) ? [p] : [];
  });
}
describe("quem passa a prop `iluminacao`", () => {
  it("só a Previa3DProduto; a planta, o Estúdio da obra e a casa toda não a passam", () => {
    const raiz = join(__dirname, "..");
    const quem = ficheirosTsx(raiz).filter((p) => /<Visualizador3D(Seguro)?\b[^>]*\biluminacao=|\n\s+iluminacao=/.test(readFileSync(p, "utf8")));
    expect(quem.map((p) => p.replace(/\\/g, "/").split("/").pop())).toEqual(["Previa3DProduto.tsx"]);
  });
});
