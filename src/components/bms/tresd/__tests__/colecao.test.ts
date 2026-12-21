import { describe, expect, it } from "vitest";
import { colecao, fechadas, naEpoca, pecasNovas, temaVisivel, type ContextoColecao } from "../regrasColecao";
import { lerConstrucao } from "../regrasConstrucao";

const q = (id: string, ganha: boolean, progresso = ganha ? 1 : 0.5) => ({ id, nome: id === "casa_arrumada" ? "Casa arrumada" : id, ganha, progresso });
const ctx = (x: Partial<ContextoColecao> = {}): ContextoColecao => ({ conquistas: [], estrelas: 0, hoje: "2026-12-21", ...x });

describe("coleção", () => {
  it("sem saúde só a moldura BMG está aberta", () => {
    const c = colecao(ctx());
    expect(c.ganhas).toBe(1);
    expect(c.pecas.find((p) => p.chave === "moldura:bmg")!.ganha).toBe(true);
    expect(fechadas(c.pecas, "padrao")).toEqual(new Map([
      ["azulejo_pt", "Ganha-se com a conquista «Casa arrumada»"],
      ["marmore", "Ganha-se com a conquista «Primeira semana a 90»"],
    ]));
  });

  it("as conquistas e as estrelas abrem as peças", () => {
    const c = colecao(ctx({ conquistas: [q("casa_arrumada", true), q("sem_avarias_criticas", false, 0.4)], estrelas: 4 }));
    const g = (k: string) => c.pecas.find((p) => p.chave === k)!;
    expect(g("padrao:azulejo_pt").ganha).toBe(true);
    expect(g("telha:cobre")).toMatchObject({ ganha: false, progresso: 0.4, comoGanhar: "Ganha-se com a conquista «sem_avarias_criticas»" });
    expect(g("moldura:estrelas").ganha).toBe(true);
    expect(g("moldura:dourada")).toMatchObject({ ganha: false, progresso: 0.8 });
    expect(g("tema:natal")).toMatchObject({ ganha: true, foraDeEpoca: false });
  });

  it("o Natal só se vê de 1 de dezembro a 6 de janeiro", () => {
    const natal = [[12, 1], [1, 6]] as const;
    expect(naEpoca("2026-12-01", natal)).toBe(true);
    expect(naEpoca("2027-01-06", natal)).toBe(true);
    expect(naEpoca("2027-01-07", natal)).toBe(false);
    expect(naEpoca("2026-11-30", natal)).toBe(false);
    expect(temaVisivel("natal", "2026-12-24")).toBe("natal");
    expect(temaVisivel("natal", "2027-03-01")).toBeNull();
    expect(colecao(ctx({ hoje: "2027-03-01" })).pecas.find((p) => p.tipo === "tema")!.foraDeEpoca).toBe(true);
  });

  it("festeja só o que se ganhou depois da primeira vez", () => {
    const antes = colecao(ctx({ conquistas: [q("casa_arrumada", true)] })).pecas;
    expect(pecasNovas(null, antes)).toEqual({ novas: [], guardar: ["padrao:azulejo_pt", "tema:natal"] });
    const depois = colecao(ctx({ conquistas: [q("casa_arrumada", true)], estrelas: 4 })).pecas;
    const r = pecasNovas(["padrao:azulejo_pt", "tema:natal"], depois);
    expect(r.novas.map((p) => p.chave)).toEqual(["moldura:estrelas"]);
    expect(r.guardar).toContain("moldura:estrelas");
  });

  it("a construção guarda o tema e ignora um que não existe", () => {
    const base = { v: 1, pisos: [{ nivel: 0, salas: [], paredes: [], aberturas: [], objetos: [], ligacoes: [] }] };
    expect(lerConstrucao({ ...base, tema: "natal" })?.tema).toBe("natal");
    expect(lerConstrucao({ ...base, tema: "pascoa" })?.tema).toBeUndefined();
  });
});
