// BMG-Services (fase 1): a posição do sol da maquete (sol.ts). Valores de referência para Lisboa: ao meio-dia solar a elevação é
// 90° − latitude ± declinação (≈ 74,7° no solstício de junho, ≈ 27,8° no de dezembro), com o sol a sul.
import { describe, expect, it } from "vitest";
import { LISBOA, dataDaHora, dirSol, horaAgora, horaTexto, luzDoDia, passoSuave, posSol } from "./sol";

// Meio-dia solar em Lisboa (−9,14°): ~12:37 UTC.
const meioDia = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d, 12, 37));

describe("posSol", () => {
  it("solstício de junho: ~74,7° de altura, a sul", () => {
    const { el, az } = posSol(meioDia(2026, 6, 21), LISBOA.lat, LISBOA.lng);
    expect(el).toBeGreaterThan(73.5);
    expect(el).toBeLessThan(76);
    expect(Math.abs(az - 180)).toBeLessThan(6);
  });

  it("solstício de dezembro: ~27,8° de altura, a sul", () => {
    const { el, az } = posSol(meioDia(2026, 12, 21), LISBOA.lat, LISBOA.lng);
    expect(el).toBeGreaterThan(26.5);
    expect(el).toBeLessThan(29);
    expect(Math.abs(az - 180)).toBeLessThan(6);
  });

  it("de manhã o sol está a nascente e à meia-noite abaixo do horizonte", () => {
    const manha = posSol(new Date(Date.UTC(2026, 5, 21, 8, 0)), LISBOA.lat, LISBOA.lng);
    expect(manha.az).toBeGreaterThan(60);
    expect(manha.az).toBeLessThan(110);
    expect(manha.el).toBeGreaterThan(10);
    expect(posSol(new Date(Date.UTC(2026, 5, 21, 0, 30)), LISBOA.lat, LISBOA.lng).el).toBeLessThan(-10);
  });

  it("o azimute fica sempre entre 0 e 360", () => {
    for (let h = 0; h < 24; h++) {
      const { az } = posSol(new Date(Date.UTC(2026, 2, 20, h)), LISBOA.lat, LISBOA.lng);
      expect(az).toBeGreaterThanOrEqual(0);
      expect(az).toBeLessThan(360);
    }
  });
});

describe("horas e direção", () => {
  it("horaAgora arredonda ao quarto de hora e fica entre 6h e 22h", () => {
    expect(horaAgora(new Date(2026, 0, 1, 14, 8))).toBe(14.25);
    expect(horaAgora(new Date(2026, 0, 1, 3, 0))).toBe(6);
    expect(horaAgora(new Date(2026, 0, 1, 23, 50))).toBe(22);
  });

  it("dataDaHora e horaTexto", () => {
    const d = dataDaHora(14.25, new Date(2026, 4, 10, 9, 0));
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()]).toEqual([2026, 4, 10, 14, 15]);
    expect(horaTexto(14.25)).toBe("14:15");
    expect(horaTexto(6)).toBe("06:00");
  });

  it("dirSol: unitário; sul = +z, este = +x, zénite = +y", () => {
    const [x, y, z] = dirSol(30, 123);
    expect(Math.hypot(x, y, z)).toBeCloseTo(1, 6);
    const sul = dirSol(0, 180);
    expect(sul[2]).toBeCloseTo(1, 6);
    expect(dirSol(0, 90)[0]).toBeCloseTo(1, 6);
    expect(dirSol(90, 0)[1]).toBeCloseTo(1, 6);
  });

  it("passoSuave é 0 antes, 1 depois e 0,5 a meio", () => {
    expect(passoSuave(0, 10, -5)).toBe(0);
    expect(passoSuave(0, 10, 15)).toBe(1);
    expect(passoSuave(0, 10, 5)).toBeCloseTo(0.5, 6);
  });
});

describe("luzDoDia", () => {
  const verao = new Date(2026, 5, 21, 12, 0);
  it("de dia há sol e as janelas não se acendem; à noite acendem-se e a luz é da lua", () => {
    const dia = luzDoDia(13.5, LISBOA.lat, LISBOA.lng, verao);
    const noite = luzDoDia(23.5, LISBOA.lat, LISBOA.lng, new Date(2026, 11, 21, 12, 0));
    // as horas são locais: em qualquer fuso razoável de teste, 13:30 de junho é dia e 23:30 de dezembro é noite em Lisboa
    if (Math.abs(new Date().getTimezoneOffset()) <= 180) {
      expect(dia.el).toBeGreaterThan(30);
      expect(dia.noite).toBeLessThan(0.05);
      expect(dia.descricao).toMatch(/^Sol a \d+° de altura$/);
      expect(noite.noite).toBeGreaterThan(0.95);
      expect(noite.cor).toBe("#9fb6ff");
      expect(noite.descricao).toBe("Noite");
    }
    for (const l of [dia, noite]) {
      expect(Math.hypot(...l.direcao)).toBeCloseTo(1, 6);
      expect(l.direcao[1]).toBeGreaterThan(0);
      expect(l.cor).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
});
