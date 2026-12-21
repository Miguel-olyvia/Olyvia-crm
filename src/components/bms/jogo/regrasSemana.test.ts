import { describe, expect, it } from "vitest";
import {
  costumaTerInspecao, diasEntre, estadoDaSemana, fotoDaSemana, lerGuardadoSemana, objetivosDaSemana, prazosDosAtivos, resumoDaSemana,
  segundaDe, sequenciaDeObjetivos, type AtivoPrazo, type EstadoSemana,
} from "./regrasSemana";

const at = (id: string, x: Partial<AtivoPrazo> = {}): AtivoPrazo => ({
  id, nome: id, tipo: "equipamento", categoria: null, inspecao_obrigatoria: null, proxima_inspecao: null, fim_garantia: null, ...x,
});
const est = (x: Partial<EstadoSemana> = {}): EstadoSemana => ({ valor: 60, problemas: [], semRotina: [], dados: [], inspecoes: [], ...x });

describe("datas", () => {
  it("conta dias e acha a segunda-feira", () => {
    expect(diasEntre("2026-12-21", "2027-01-01")).toBe(11);
    expect(diasEntre("2026-12-21", "2026-12-20")).toBe(-1);
    expect(segundaDe("2026-12-21")).toBe("2026-12-21"); // segunda
    expect(segundaDe("2026-12-27")).toBe("2026-12-21"); // domingo
    expect(segundaDe("2027-01-01")).toBe("2026-12-28");
  });
});

describe("prazos", () => {
  const hoje = "2026-12-21";
  it("vencido, em breve, futuro e sem data, do mais urgente ao mais folgado", () => {
    const p = prazosDosAtivos([
      at("futuro", { proxima_inspecao: "2027-06-01" }),
      at("breve", { proxima_inspecao: "2027-01-05" }),
      at("vencido", { proxima_inspecao: "2026-12-01" }),
      at("Extintor 01", { categoria: "Segurança" }),
      at("UPS"),
    ], hoje);
    expect(p.map((x) => `${x.ativoId}:${x.estado}`)).toEqual(["vencido:vencido", "Extintor 01:sem_data", "breve:em_breve", "futuro:futuro"]);
    expect(p[0]!.texto).toBe("Inspeção vencida há 20 dias (1 de dezembro)");
    expect(p[2]!.texto).toBe("Inspeção a 5 de janeiro, daqui a 15 dias");
    expect(p[1]!.texto).toBe("Costuma ter inspeção obrigatória: falta a data");
  });
  it("usa a regra escrita no ativo e ignora espaços", () => {
    const p = prazosDosAtivos([at("q", { inspecao_obrigatoria: "Elevador, IPO de 2 em 2 anos" }), at("s", { tipo: "espaco", nome: "Extintores" })], hoje);
    expect(p).toHaveLength(1);
    expect(p[0]!.texto).toBe("Falta a data da próxima inspeção (Elevador, IPO de 2 em 2 anos)");
  });
  it("garantia: avisa nos 60 dias antes e esquece a que já acabou", () => {
    const p = prazosDosAtivos([at("a", { fim_garantia: "2027-01-20" }), at("b", { fim_garantia: "2026-11-01" }), at("c", { fim_garantia: "2028-01-01" })], hoje);
    expect(p.map((x) => `${x.ativoId}:${x.estado}`)).toEqual(["a:em_breve", "c:futuro"]);
    expect(p[0]!.texto).toContain("vale a pena rever antes");
  });
  it("só equipamentos de tipos com inspeção costumam ter", () => {
    expect(costumaTerInspecao({ tipo: "equipamento", nome: "Caldeira da cave", categoria: null })).toBe(true);
    expect(costumaTerInspecao({ tipo: "equipamento", nome: "Ar condicionado", categoria: "AVAC" })).toBe(false);
  });
});

describe("a semana", () => {
  it("guarda a fotografia uma vez por semana", () => {
    const a = fotoDaSemana(null, "2026-12-23", est({ problemas: ["p1"] }));
    expect(a.guardar).toBe(true);
    expect(a.foto.semana).toBe("2026-12-21");
    const b = fotoDaSemana(a.foto, "2026-12-26", est());
    expect(b.guardar).toBe(false);
    expect(b.foto.problemas).toEqual(["p1"]);
    expect(fotoDaSemana(a.foto, "2026-12-28", est()).guardar).toBe(true);
  });

  it("três objetivos pela urgência, com o progresso contra a fotografia", () => {
    const foto = { ...est({ problemas: ["p1", "p2", "p3"], inspecoes: ["i1"], semRotina: ["r1", "r2"], dados: ["d1"] }), semana: "2026-12-21", dia: "2026-12-21" };
    const o = objetivosDaSemana(foto, est({ problemas: ["p3"], inspecoes: ["i1"], semRotina: ["r2"], dados: ["d1"] }));
    expect(o.map((x) => x.id)).toEqual(["problemas", "inspecoes", "rotinas"]);
    expect(o[0]).toMatchObject({ texto: "Resolver 2 problemas abertos", feitos: 2, alvo: 2, feito: true, porFazer: ["p3"] });
    expect(o[1]).toMatchObject({ texto: "Pôr em dia 1 inspeção", feitos: 0, feito: false });
    expect(o[2]).toMatchObject({ texto: "Dar rotina a 2 ativos", feitos: 1, alvo: 2 });
  });

  it("sem trabalho por fazer, o objetivo é a saúde a 90", () => {
    const foto = { ...est({ valor: 80 }), semana: "2026-12-21", dia: "2026-12-21" };
    expect(objetivosDaSemana(foto, est({ valor: 92 }))).toEqual([
      { id: "saude90", texto: "Pôr a saúde em 90 ou mais (está em 92)", feitos: 1, alvo: 1, feito: true, porFazer: [] },
    ]);
  });

  it("o estado vem das barras e dos prazos; os dados só para quem os completa", () => {
    const barras = {
      a: { ativoId: "a", valor: 0, cor: "vermelho", motivo: "", proxima: null, ultima: null, semRotina: false, problema: true },
      b: { ativoId: "b", valor: 50, cor: "cinza", motivo: "", proxima: null, ultima: null, semRotina: true, problema: false },
    } as const;
    const ativos = [at("a", { proxima_inspecao: "2026-01-01" }), at("b")];
    const prazos = prazosDosAtivos(ativos, "2026-12-21");
    const e = estadoDaSemana({ valor: 55, barras }, ativos, prazos, false);
    expect(e).toEqual({ valor: 55, problemas: ["a"], semRotina: ["b"], dados: [], inspecoes: ["a"] });
  });

  it("resumo: a diferença na saúde e o que se resolveu", () => {
    const foto = { ...est({ valor: 63, problemas: ["p1", "p2"], semRotina: ["r1"] }), semana: "2026-12-21", dia: "2026-12-23" };
    const r = resumoDaSemana(foto, est({ valor: 70, problemas: [] }));
    expect(r).toMatchObject({ desde: "quarta-feira", diferenca: 7, texto: "2 problemas resolvidos, 1 rotina nova" });
  });

  it("sequência: semanas seguidas com tudo cumprido", () => {
    expect(sequenciaDeObjetivos(["2026-12-07", "2026-12-14"], "2026-12-21", true)).toBe(3);
    expect(sequenciaDeObjetivos(["2026-12-07", "2026-12-14"], "2026-12-21", false)).toBe(2);
    expect(sequenciaDeObjetivos(["2026-11-30"], "2026-12-21", false)).toBe(0);
  });

  it("lê o guardado com cuidado", () => {
    expect(lerGuardadoSemana("{estragado")).toEqual({ foto: null, feitas: [] });
    expect(lerGuardadoSemana(JSON.stringify({ foto: { semana: "x" }, feitas: ["2026-12-14"] }))).toEqual({ foto: null, feitas: ["2026-12-14"] });
  });
});
