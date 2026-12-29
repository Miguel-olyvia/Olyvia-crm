import { afterEach, describe, expect, it, vi } from "vitest";
import { entradaTranslations } from "@/translations/entrada";
import { gestoDoLogin, palco } from "./palco";
import { progressoDoScroll } from "./progresso";

afterEach(() => palco.repor());

describe("o gesto da ovelha no login", () => {
  const o = { aEnviar: false, campo: null, aMostrar: false, recuperar: false } as const;
  it("lê o email, tapa os olhos na palavra-passe e espreita quando se mostra", () => {
    expect(gestoDoLogin(o)).toBe("livre");
    expect(gestoDoLogin({ ...o, campo: "email" })).toBe("le");
    expect(gestoDoLogin({ ...o, campo: "password" })).toBe("tapa");
    expect(gestoDoLogin({ ...o, campo: "password", aMostrar: true })).toBe("espreita");
  });
  it("a enviar corre, seja qual for o campo; a recuperar, pensa", () => {
    expect(gestoDoLogin({ ...o, campo: "password", aEnviar: true })).toBe("corre");
    expect(gestoDoLogin({ ...o, recuperar: true })).toBe("pensa");
  });
});

describe("o palco", () => {
  it("avisa quem ouve só quando muda alguma coisa, e deixa de avisar quem saiu", () => {
    const mudar = vi.fn(), reagir = vi.fn(), sair = palco.ouvir(mudar, reagir);
    palco.definir({ gesto: "le" }); palco.definir({ gesto: "le" }); palco.reagir("erro");
    expect(mudar).toHaveBeenCalledTimes(1); expect(reagir).toHaveBeenCalledWith("erro");
    sair(); palco.definir({ gesto: "tapa" }); palco.reagir("certo");
    expect(mudar).toHaveBeenCalledTimes(1); expect(reagir).toHaveBeenCalledTimes(1);
  });
});

describe("o scroll da entrada", () => {
  const topos = [0, 900, 1800, 2700];
  it("vai de 0 a 1, sem nunca andar para trás", () => {
    let antes = -1;
    for (let y = -50; y <= 2900; y += 10) { const p = progressoDoScroll(y, topos); expect(p).toBeGreaterThanOrEqual(antes); antes = p; }
    expect(progressoDoScroll(-50, topos)).toBe(0); expect(progressoDoScroll(2900, topos)).toBe(1);
  });
  it("descansa em cada paragem", () => {
    expect(progressoDoScroll(900, topos)).toBeCloseTo(1 / 3);
    expect(progressoDoScroll(980, topos)).toBeCloseTo(1 / 3);
  });
  it("sem paragens não rebenta", () => { expect(progressoDoScroll(100, [])).toBe(0); });
});

describe("os textos da entrada", () => {
  const { pt, ...outras } = entradaTranslations as Record<string, Record<string, string>>;
  it.each(Object.entries(outras))("%s tem as mesmas chaves e os mesmos {campos} do português", (_, tabela) => {
    expect(Object.keys(tabela).sort()).toEqual(Object.keys(pt).sort());
    const campos = (x: string) => (x.match(/\{\w+\}/g) ?? []).sort();
    for (const k of Object.keys(pt)) { expect(tabela[k].trim()).not.toBe(""); expect(campos(tabela[k])).toEqual(campos(pt[k])); }
  });
});
