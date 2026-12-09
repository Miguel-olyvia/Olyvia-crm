// 9/12: o funil por cima da Lista de Negócios (funilNegocios.ts).
import { describe, expect, it } from "vitest";
import type { LinhaH } from "./historicoNegocios";
import { contarAtencao, funilDe, idadeDe, parado, prontoParaVisita, semValor } from "./funilNegocios";
import { CHAVE_CONTACTO_CONCLUIDO } from "./permissoes";

const L = (id: number, fase: number, extra: Partial<LinhaH> = {}, f: Record<string, string> = {}): LinhaH => ({
  id, d: { fase, f } as unknown as LinhaH["d"], nome: `N${id}`, servico: "", linha: "", local: "", origem: "", comercial: "",
  fase, estado: "aberto", valor: null, entrada: null, ultima: null, ultimoTexto: "", parado: 0, eventos: 0, motivo: "", procura: "", ...extra,
});

describe("o funil", () => {
  const ls = [
    L(1, 0, { parado: 9 }), L(2, 0), L(3, 1, {}, { [CHAVE_CONTACTO_CONCLUIDO]: "sim" }), L(4, 3, { valor: 5000 }), L(5, 3),
    L(6, 5, { estado: "ganho", valor: 12000, parado: null }), L(7, 3, { estado: "perdido", parado: null }),
  ];
  it("conta cada fase com o valor e os parados", () => {
    const f = funilDe(ls);
    expect(f).toHaveLength(6);
    expect(f[0]).toMatchObject({ nome: "Por contactar", n: 2, parados: 1, valor: 0 });
    expect(f[3]).toMatchObject({ nome: "Negócio", n: 3, valor: 5000 });
    expect(f[5]).toMatchObject({ n: 1, valor: 12000, parados: 0 });
  });
  it("o que precisa de alguém só conta os abertos", () => {
    expect(contarAtencao(ls)).toEqual({ parados: 1, prontos: 1, semValor: 1 });
    expect(parado(L(8, 2, { estado: "ganho", parado: 30 }))).toBe(false);
    expect(prontoParaVisita(ls[2])).toBe(true);
    expect(semValor(ls[4])).toBe(true);
    expect(semValor(ls[3])).toBe(false);
  });
  it("a idade do último acontecimento", () => {
    expect([idadeDe(null), idadeDe(0), idadeDe(2), idadeDe(3), idadeDe(6), idadeDe(7), idadeDe(40)]).toEqual([null, "recente", "recente", "morno", "morno", "parado", "parado"]);
  });
});
