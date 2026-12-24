import { describe, expect, it } from "vitest";
import type { Tarefa } from "@/lib/bms/tiposOperacao";
import { LINHA_POR_ATRIBUIR, cabecalhoCurto, colocarBloco, diasDaSemana, faixas, horasDaRegua, porLinhaEDia, tituloSemana } from "./regrasAgendaBms";

type T = Pick<Tarefa, "id" | "inicio_previsto" | "duracao_min" | "tecnico_pessoa_id" | "estado">;
const t = (id: string, inicio: string, duracao = 60, pessoa: string | null = "p1"): T => ({
  id, inicio_previsto: inicio, duracao_min: duracao, tecnico_pessoa_id: pessoa, estado: pessoa ? "atribuida" : "por_atribuir",
});

describe("semana", () => {
  it("os 7 dias de segunda a domingo, também na passagem do ano", () => {
    expect(diasDaSemana("2026-12-18")).toEqual(["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"]);
    expect(diasDaSemana("2027-01-01")[0]).toBe("2026-12-28");
    expect(diasDaSemana("2027-01-01")[6]).toBe("2027-01-03");
  });

  it("cabeçalhos e título", () => {
    expect(cabecalhoCurto("2026-12-21")).toBe("Seg. 21");
    expect(cabecalhoCurto("2026-12-19")).toBe("Sáb. 19");
    expect(tituloSemana(diasDaSemana("2026-12-18"))).toBe("14 a 20 de dezembro");
    expect(tituloSemana(diasDaSemana("2027-01-01"))).toBe("28 de dezembro a 3 de janeiro");
  });
});

describe("por linha e por dia", () => {
  it("põe cada tarefa na linha do técnico ou em «Por atribuir», no dia de Lisboa", () => {
    const dias = diasDaSemana("2026-07-15");
    const mapa = porLinhaEDia(
      [
        t("b", "2026-07-15T10:00:00Z"),
        t("a", "2026-07-15T07:00:00Z"),
        t("livre", "2026-07-15T09:00:00Z", 60, null),
        // 23:30 UTC de domingo 19 de julho já é segunda 20 em Lisboa: fica fora desta semana.
        t("fora", "2026-07-19T23:30:00Z"),
      ],
      dias,
    );
    expect(mapa.get("p1|2026-07-15")?.map((x) => x.id)).toEqual(["a", "b"]);
    expect(mapa.get(`${LINHA_POR_ATRIBUIR}|2026-07-15`)?.map((x) => x.id)).toEqual(["livre"]);
    expect([...mapa.values()].flat().some((x) => x.id === "fora")).toBe(false);
  });
});

describe("colocar blocos na linha do tempo (06:00 às 22:00)", () => {
  it("uma tarefa das 09:00 às 10:00 (inverno, UTC+0)", () => {
    const c = colocarBloco(t("x", "2026-12-18T09:00:00Z", 60), "2026-12-18")!;
    expect(c.esquerda).toBeCloseTo((180 / 960) * 100);
    expect(c.largura).toBeCloseTo((60 / 960) * 100);
    expect(c.cortadaAntes).toBe(false);
    expect(c.cortadaDepois).toBe(false);
  });

  it("no verão usa a hora de Lisboa", () => {
    const c = colocarBloco(t("x", "2026-07-18T08:00:00Z", 60), "2026-07-18")!; // 09:00 em Lisboa
    expect(c.esquerda).toBeCloseTo((180 / 960) * 100);
  });

  it("corta o que começa antes das 06:00 e o que passa das 22:00", () => {
    const antes = colocarBloco(t("x", "2026-12-18T05:00:00Z", 120), "2026-12-18")!;
    expect(antes.esquerda).toBe(0);
    expect(antes.largura).toBeCloseTo((60 / 960) * 100);
    expect(antes.cortadaAntes).toBe(true);
    const depois = colocarBloco(t("y", "2026-12-18T20:00:00Z", 180), "2026-12-18")!;
    expect(depois.esquerda + depois.largura).toBeCloseTo(100);
    expect(depois.cortadaDepois).toBe(true);
  });

  it("fica de fora o que é todo antes das 06:00, depois das 22:00 ou de outro dia", () => {
    expect(colocarBloco(t("x", "2026-12-18T04:00:00Z", 60), "2026-12-18")).toBeNull();
    expect(colocarBloco(t("x", "2026-12-18T22:00:00Z", 60), "2026-12-18")).toBeNull();
    expect(colocarBloco(t("x", "2026-12-19T09:00:00Z", 60), "2026-12-18")).toBeNull();
  });

  it("uma tarefa de duração 0 tem largura mínima para se poder tocar", () => {
    const c = colocarBloco(t("x", "2026-12-18T12:00:00Z", 0), "2026-12-18")!;
    expect(c.largura).toBeGreaterThan(0);
  });
});

describe("faixas", () => {
  it("tarefas que se tocam ficam na mesma faixa; sobrepostas vão para outra", () => {
    const r = faixas([
      t("a", "2026-12-18T09:00:00Z", 60),
      t("b", "2026-12-18T10:00:00Z", 60),
      t("c", "2026-12-18T09:30:00Z", 60),
      t("d", "2026-12-18T10:30:00Z", 30),
    ]);
    expect(r.faixa.get("a")).toBe(0);
    expect(r.faixa.get("b")).toBe(0);
    expect(r.faixa.get("c")).toBe(1);
    expect(r.faixa.get("d")).toBe(1);
    expect(r.total).toBe(2);
  });

  it("sem tarefas há uma faixa", () => {
    expect(faixas([]).total).toBe(1);
  });

  it("a régua vai das 06 às 22", () => {
    expect(horasDaRegua(2)).toEqual([6, 8, 10, 12, 14, 16, 18, 20, 22]);
  });
});
