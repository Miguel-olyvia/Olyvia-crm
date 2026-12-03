// 2/12 (Rúben: «temos de ser super flexíveis: tarefas, divisões, microtarefas, técnicos»; «associar um técnico a tudo, opcionalmente»)
import { describe, expect, it } from "vitest";
import { destinosDaMicro, juntarContinuacao, microsEmTarefas, origemDaContinuacao, passarMicro, porqueNaoSepara, separarDivisao } from "./separarPlano";
import { tirarTarefa } from "./tarefasValidador";
import { ID_AREA, diasDasMicro, mudarMicro } from "./microtarefas";
import { gruposParaJuntar } from "./juntarServicos";
import type { Plano, Tarefa } from "./motor";
import { tarefasDaFase } from "./ordemPlano";

const t = (nome: string, x: Partial<Tarefa> = {}): Tarefa => ({ nome, sk: "Eletricista", svcs: [nome], dia: 0, dur: 1, h: 8, tec: "pb", fase: 2, mats: [], ...x } as Tarefa);
const junta = (): Tarefa => t("MO Modelo Remodelação Completa - Casa de banho comum · eletricidade", {
  nomeObra: "Eletricidade", dia: 2, dur: 5, h: 32, microFixa: true, microMao: true,
  areas: [{ nome: "Casa de banho comum", k: 0, de: 0, dias: 2, h: 16 }, { nome: "Cozinha", k: 1, de: 2, dias: 2, h: 12 }],
  micro: [{ id: 1, n: "Passar cabos", h: 10, area: "Casa de banho comum" }, { id: 2, n: "Aparelhagem", h: 6, area: "Casa de banho comum" },
    { id: 1 + ID_AREA, n: "Passar cabos", h: 8, area: "Cozinha" }, { id: 2 + ID_AREA, n: "Aparelhagem", h: 4, area: "Cozinha" }, { id: 3, n: "Quadro", h: 4 }],
});

describe("separar o que se juntou (2/12)", () => {
  it("uma divisão sai para uma tarefa própria, com as horas, os dias e as microtarefas dela; não se volta a juntar sozinha", () => {
    const p = { estado: "aprovado", dia: 0, tasks: [junta(), t("Pintura", { sk: "Pintor", fase: 4, dia: 9 })] } as unknown as Plano;
    const np = separarDivisao(p, 0, "Cozinha")!;
    const P = p.tasks[np], E = p.tasks[0];
    expect(P.nomeObra).toBe("Eletricidade");
    expect(P.areas?.map((a) => a.nome)).toEqual(["Cozinha"]);
    expect(P.h).toBe(12);
    expect(P.dia).toBe(4);
    expect(P.dur).toBe(2);
    expect(P.micro?.map((m) => m.n)).toEqual(["Passar cabos", "Aparelhagem"]);
    expect(P.svcs).toEqual([]);
    expect(E.h).toBe(20);
    expect(E.dur).toBe(3);
    expect(E.areas?.map((a) => a.nome)).toEqual(["Casa de banho comum"]);
    expect(E.micro?.map((m) => m.n)).toEqual(["Passar cabos", "Aparelhagem", "Quadro"]);
    expect(tarefasDaFase(p, 2)).toEqual([0, np]);
    expect(gruposParaJuntar(p)).toEqual([]);
    // só com uma divisão já não sai
    expect(porqueNaoSepara(p, 0, "Casa de banho comum")).toBe("Só tem esta divisão.");
  });
  it("não sai a divisão com microtarefas já marcadas pelo técnico", () => {
    const x = junta(); x.exec = { estado: "em curso", horas: 2, fotos: [], passos: [1 + ID_AREA] };
    const p = { estado: "em curso", dia: 3, tasks: [x] } as unknown as Plano;
    expect(porqueNaoSepara(p, 0, "Cozinha")).toBe("O técnico já marcou microtarefas desta divisão.");
    expect(separarDivisao(p, 0, "Cozinha")).toBeNull();
  });
  it("uma microtarefa passa para outra tarefa (as horas vão com ela) ou para uma tarefa só dela", () => {
    const p = { estado: "aprovado", dia: 0, tasks: [junta(), t("Iluminação", { dia: 8, h: 4, micro: [{ id: 1, n: "Focos", h: 4 }], microFixa: true })] } as unknown as Plano;
    expect(destinosDaMicro(p, 0)).toEqual([1]);
    expect(passarMicro(p, 0, 3, 1)).toBe(1);
    expect(p.tasks[1].micro?.map((m) => [m.n, m.id])).toEqual([["Focos", 1], ["Quadro", 2]]);
    expect(p.tasks[1].h).toBe(8);
    expect(p.tasks[0].h).toBe(28);
    const np = passarMicro(p, 0, 2, "nova")!;
    expect(p.tasks[np]).toMatchObject({ nomeObra: "Aparelhagem", h: 6, dur: 1, tec: "pb", fase: 2 });
    expect(p.tasks[0].micro?.some((m) => m.id === 2)).toBe(false);
  });
});

describe("a divisão e quem a faz (2/12)", () => {
  it("a microtarefa muda de divisão (com um id novo dessa divisão)", () => {
    const x = junta();
    expect(mudarMicro(x, { k: "area", id: 3, area: "Cozinha" })).toBe("«Quadro» passou para Cozinha");
    const q = x.micro!.find((m) => m.n === "Quadro")!;
    expect(q.area).toBe("Cozinha");
    expect(Math.floor(q.id / ID_AREA)).toBe(1);
    expect(mudarMicro(x, { k: "area", id: q.id, area: null })).toBe("«Quadro» já não é de nenhuma divisão");
  });
  it("mudar o nome numa divisão muda-o nas outras e na lista base (Rúben: «muda em todo o lado»)", () => {
    const x = junta();
    x.microBase = [{ id: 1, n: "Passar cabos", h: 10 }, { id: 2, n: "Aparelhagem", h: 6 }];
    x.micro!.find((m) => m.id === 1 + ID_AREA)!.n = "Passar cabos (cozinha)";
    expect(mudarMicro(x, { k: "mudar", id: 1, n: "Passar cabos e tubos" })).toBe("«Passar cabos» passou a «Passar cabos e tubos» (em 2 divisões)");
    expect(x.micro!.filter((m) => m.n === "Passar cabos e tubos").map((m) => m.id)).toEqual([1, 1 + ID_AREA]);
    expect(x.microBase[0].n).toBe("Passar cabos e tubos");
    expect(x.micro!.find((m) => m.id === 3)!.n).toBe("Quadro");
    expect(mudarMicro(x, { k: "mudar", id: 3, n: "Quadro elétrico" })).toBe("«Quadro» passou a «Quadro elétrico»");
  });
  it("quem faz uma divisão inteira, e volta ao técnico da tarefa", () => {
    const x = junta();
    expect(mudarMicro(x, { k: "quemArea", area: "Cozinha", tecs: ["rh"] })).toContain("2 microtarefas");
    expect(x.micro!.filter((m) => m.area === "Cozinha").every((m) => m.tecs?.[0] === "rh")).toBe(true);
    expect(x.micro!.filter((m) => m.area !== "Cozinha").some((m) => m.tecs)).toBe(false);
    mudarMicro(x, { k: "quemArea", area: "Cozinha", tecs: [] });
    expect(x.micro!.some((m) => m.tecs)).toBe(false);
  });
  it("as microtarefas de uma divisão com dias marcados ficam dentro desses dias (1050: Cozinha 15 a 20 jan, micros a 8 jan)", () => {
    const x = junta();
    const D = diasDasMicro(x, x.micro!);
    expect([D.get(1 + ID_AREA), D.get(2 + ID_AREA)].every((d) => d! >= 2 && d! <= 3)).toBe(true);
    expect([D.get(1), D.get(2)].every((d) => d! >= 0 && d! <= 1)).toBe(true);
  });
});

describe("as outras microtarefas, cada uma numa tarefa própria (3/12, 1050: os móveis da cozinha)", () => {
  it("cada uma passa a uma tarefa na divisão escolhida, no dia em que estava, pela mesma ordem; o resto do plano não mexe", () => {
    const moveis = t("Móveis", { sk: "Carpinteiro", tec: "aa", dia: 10, dur: 8, h: 60, fase: 4, microFixa: true, microMao: true,
      areas: [{ nome: "Cozinha", k: 0 }],
      micro: [{ id: 1, n: "Montagem da base", h: 1, area: "Cozinha" }, { id: 2, n: "Armário 60cm", h: 8, tecs: ["aa"] }, { id: 3, n: "Armário 70cm", h: 14, tecs: ["aa"] }] });
    const pint = t("Pintura", { sk: "Pintor", fase: 4, dia: 3 });
    const p = { estado: "aprovado", dia: 0, tasks: [pint, moveis] } as unknown as Plano;
    const dm = diasDasMicro(moveis, moveis.micro!);
    const R = microsEmTarefas(p, 1, [2, 3], "Cozinha");
    expect(R.map((k) => p.tasks[k].nome)).toEqual(["Armário 60cm", "Armário 70cm"]);
    expect(R.map((k) => p.tasks[k].dia)).toEqual([10 + dm.get(2)!, 10 + dm.get(3)!]);
    expect(R.map((k) => p.tasks[k].areas?.map((a) => a.nome))).toEqual([["Cozinha"], ["Cozinha"]]);
    expect(R.map((k) => p.tasks[k].tec)).toEqual(["aa", "aa"]);
    expect(R.map((k) => p.tasks[k].h)).toEqual([8, 14]);
    expect(p.tasks[1].micro?.map((m) => m.n)).toEqual(["Montagem da base"]);
    expect(p.tasks[1].h).toBe(38);
    expect(p.tasks[0].dia).toBe(3);
    expect(tarefasDaFase(p, 4).slice(-3)).toEqual([1, ...R]);
  });
});

describe("desfazer a divisão dos dias (3/12, 1050)", () => {
  it("as duas continuações voltam à demolição: 1 + 3 + 1 dias e 9,5 + 29 + 9,5 h dão 5 dias e 48 h; o resto não mexe", () => {
    const N = "Demolição e remoção (13,8 m²)";
    const dem = t(N, { sk: "Servente", fase: 1, dia: 0, dur: 1, h: 9.5, exec: { estado: "em curso", horas: 3, fotos: [], passos: [] } as unknown as Tarefa["exec"] });
    const pint = t("Pintura", { sk: "Pintor", fase: 4, dia: 9, deps: [3] });
    const c1 = t(`${N} · continuação`, { sk: "Servente", fase: 1, dia: 2, dur: 3, h: 29, nova: true });
    const c2 = t(`${N} · continuação`, { sk: "Servente", fase: 1, dia: 2, dur: 1, h: 9.5, nova: true });
    const p = { estado: "em curso", dia: 2, tasks: [dem, pint, c1, c2] } as unknown as Plano;
    expect(origemDaContinuacao(p, 1)).toBeNull();
    expect(origemDaContinuacao(p, 3)).toBe(0);
    expect(juntarContinuacao(p, 3, tirarTarefa)).toBe(0);
    expect(juntarContinuacao(p, 2, tirarTarefa)).toBe(0);
    expect(p.tasks.map((x) => x.nome)).toEqual([N, "Pintura"]);
    expect([p.tasks[0].dia, p.tasks[0].dur, p.tasks[0].h]).toEqual([0, 5, 48]);
    expect(p.tasks[1].dia).toBe(9);
    // uma continuação já com trabalho não se junta
    const c3 = t(`${N} · continuação`, { sk: "Servente", fase: 1, dia: 5, dur: 1, h: 8, exec: { estado: "em curso", horas: 1, fotos: [], passos: [] } as unknown as Tarefa["exec"] });
    p.tasks.push(c3);
    expect(origemDaContinuacao(p, 2)).toBeNull();
  });
});
