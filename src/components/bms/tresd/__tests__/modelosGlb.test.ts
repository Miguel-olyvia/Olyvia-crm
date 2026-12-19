import { describe, expect, it } from "vitest";
import { CATEGORIAS } from "../catalogo";
import { MEDIDAS } from "../regrasPlanta";
import { CAIXAS_GLB } from "../modelosGlb.gerado";
import { MODELOS_GLB, glbDoAtivo, modeloGlbPorId } from "../modelosGlb";

// Os ficheiros que existem mesmo em public/bmg-modelos (só os nomes: o glob preguiçoso não carrega nada). Usa-se o glob do Vite
// e não node:fs porque o tsconfig da aplicação não tem os tipos de Node.
const EXISTENTES = new Set(Object.keys(import.meta.glob("/public/bmg-modelos/**/*.glb")).map((k) => k.replace(/^\/public/, "")));
const MINIATURAS = new Set(Object.keys(import.meta.glob("/public/bmg-modelos/miniaturas/*.webp")).map((k) => k.replace(/^\/public/, "")));

describe("modelos em ficheiro (GLB)", () => {
  it("os ids são únicos, estáveis e com prefixo da origem", () => {
    const ids = MODELOS_GLB.map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const m of MODELOS_GLB) {
      expect(m.id).toMatch(/^[a-z][a-z0-9_]*$/);
      expect(m.id.startsWith(m.origem === "kenney" ? "k_" : "ia_")).toBe(true);
      expect(modeloGlbPorId(m.id)).toBe(m);
    }
  });

  it("cada ficheiro existe em public/bmg-modelos e está no ficheiro gerado", () => {
    expect(EXISTENTES.size).toBe(Object.keys(CAIXAS_GLB).length);
    for (const m of MODELOS_GLB) {
      expect(m.ficheiro.startsWith(`/bmg-modelos/${m.origem}/`)).toBe(true);
      expect(EXISTENTES.has(m.ficheiro), m.ficheiro).toBe(true);
      expect(CAIXAS_GLB[m.ficheiro]).toBeDefined();
    }
  });

  it("as medidas são plausíveis e batem com a caixa nativa vezes a escala", () => {
    for (const m of MODELOS_GLB) {
      const c = CAIXAS_GLB[m.ficheiro];
      const lx = (c.max[0] - c.min[0]) * m.escala, ly = (c.max[1] - c.min[1]) * m.escala, lz = (c.max[2] - c.min[2]) * m.escala;
      const troca = Math.abs(m.rotY % 180) === 90;
      expect(Math.abs(m.larg - (troca ? lz : lx)), `${m.id} larg`).toBeLessThanOrEqual(0.02);
      expect(Math.abs(m.prof - (troca ? lx : lz)), `${m.id} prof`).toBeLessThanOrEqual(0.02);
      expect(Math.abs(m.alt - ly), `${m.id} alt`).toBeLessThanOrEqual(0.02);
      expect(m.rotY % 90).toBe(0);
      expect(m.y0).toBeCloseTo(c.min[1], 6);
      expect(m.cx).toBeCloseTo((c.min[0] + c.max[0]) / 2, 6);
      expect(m.cz).toBeCloseTo((c.min[2] + c.max[2]) / 2, 6);
      for (const v of [m.larg, m.prof]) {
        expect(v, `${m.id} pegada`).toBeGreaterThanOrEqual(0.05);
        expect(v, `${m.id} pegada`).toBeLessThanOrEqual(4);
      }
      // os tapetes são finos de propósito; tudo o resto tem pelo menos 5 cm de altura
      expect(m.alt, `${m.id} altura`).toBeGreaterThanOrEqual(m.tapete ? 0.005 : 0.05);
      expect(m.alt, `${m.id} altura`).toBeLessThanOrEqual(4);
    }
  });

  it("cada forma de ativo coberta cabe nas MEDIDAS da planta", () => {
    for (const forma of ["avac", "elevador", "quadro", "extintor", "ups"] as const) {
      const m = glbDoAtivo(forma);
      expect(m, forma).toBeDefined();
      if (!m) continue;
      expect(m.origem).toBe("ia");
      expect(m.larg).toBeLessThanOrEqual(MEDIDAS[forma].larg);
      expect(m.prof).toBeLessThanOrEqual(MEDIDAS[forma].prof);
      expect(m.alt).toBeLessThanOrEqual(MEDIDAS[forma].alt);
    }
    expect(glbDoAtivo("nada")).toBeUndefined();
  });

  it("nomes em português, categorias válidas e palavras de pesquisa sem acentos", () => {
    const categorias = new Set(CATEGORIAS.map((c) => c.id));
    const ingles = /\b(desk|chair|table|sofa corner|lamp|kitchen|bathroom|cabinet|toilet|shower|fridge|rug|plant|undefined|null)\b/i;
    for (const m of MODELOS_GLB) {
      expect(categorias.has(m.categoria), m.id).toBe(true);
      expect(m.nome.trim().length).toBeGreaterThan(2);
      expect(m.nome, m.id).not.toMatch(ingles);
      expect(m.tags.length).toBeGreaterThan(0);
      for (const t of m.tags) expect(t, m.id).toMatch(/^[a-z0-9 ]+$/);
    }
  });

  it("os de parede e os tapetes estão marcados", () => {
    for (const id of ["ia_split", "ia_quadro", "ia_central_incendio", "ia_boca_incendio", "ia_camara", "ia_desfibrilhador", "ia_sinal_saida", "k_espelho", "k_candeeiro_parede", "k_armario_parede"]) {
      expect(modeloGlbPorId(id)?.encosto, id).toBe("parede");
    }
    expect(MODELOS_GLB.filter((m) => m.tapete).every((m) => m.alt < 0.05)).toBe(true);
  });

  it("os modelos de IA têm a miniatura já feita, e o ficheiro existe", () => {
    for (const m of MODELOS_GLB) {
      if (m.origem === "ia") expect(m.miniatura, m.id).toBe(`/bmg-modelos/miniaturas/${m.id}.webp`);
      if (m.miniatura) expect(MINIATURAS.has(m.miniatura), m.miniatura).toBe(true);
    }
  });
});
