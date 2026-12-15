import { describe, expect, it } from "vitest";
import { mapaVazio, moduloVisivel } from "./modulosOrg";

describe("moduloVisivel", () => {
  it("mapa vazio (Mudelar): tudo visível menos os bmg_*", () => {
    for (const mapa of [{}, null, undefined]) {
      expect(moduloVisivel("inventory", mapa)).toBe(true);
      expect(moduloVisivel("frota", mapa)).toBe(true);
      expect(moduloVisivel("home", mapa)).toBe(true);
      expect(moduloVisivel("bmg_edificios", mapa)).toBe(false);
    }
  });

  it("módulos que já existem: só se escondem com false explícito", () => {
    const mapa = { frota: false, inventory: true };
    expect(moduloVisivel("frota", mapa)).toBe(false);
    expect(moduloVisivel("inventory", mapa)).toBe(true);
    expect(moduloVisivel("crm", mapa)).toBe(true);
  });

  it("módulos bmg_*: só aparecem com true explícito", () => {
    const mapa = { bmg_edificios: true, bmg_portal: false };
    expect(moduloVisivel("bmg_edificios", mapa)).toBe(true);
    expect(moduloVisivel("bmg_portal", mapa)).toBe(false);
    expect(moduloVisivel("bmg_metodo", mapa)).toBe(false);
  });

  it("valores que não são booleanos não ligam nem desligam nada", () => {
    const mapa = { frota: "false", bmg_edificios: "true", crm: null } as unknown as Record<string, boolean>;
    expect(moduloVisivel("frota", mapa)).toBe(true);
    expect(moduloVisivel("crm", mapa)).toBe(true);
    expect(moduloVisivel("bmg_edificios", mapa)).toBe(false);
  });
});

describe("mapaVazio", () => {
  it("sem chaves, null ou undefined", () => {
    expect(mapaVazio({})).toBe(true);
    expect(mapaVazio(null)).toBe(true);
    expect(mapaVazio(undefined)).toBe(true);
    expect(mapaVazio({ frota: false })).toBe(false);
  });
});
