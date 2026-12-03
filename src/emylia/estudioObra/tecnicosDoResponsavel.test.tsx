// 30/11 (Rúben: «na parte das equipas ter a empresa, lá dentro a equipa, e lá dentro o Rafael; criar dentro do Rafael outros membros da
// sua equipa […] no detalhe da tarefa, meter em cada microtarefa o técnico que vai estar alocado; se levar 2 horas, com 2 técnicos leva só
// uma, e esse percentual também deve ser ajustado»): a hierarquia dentro da equipa, quem faz cada microtarefa e a duração a dividir.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { TECS, acoes } from "../motor";
import type { Ctx } from "../pecas";
import { avancoPeloTempo, diasDasMicro, duracaoDaMicro, horasCorridas, horasPorPessoa, mudarMicro, pesosDasMicro, ritmoDaTarefa, tarefaPelasMicro, type Micro } from "../microtarefas";
import { arvoreDaEquipa, chefeDe, definirEquipasObra, grupoDe, limparChefias, porNaChefia, tecnicosDe, type EquipaObra } from "../equipa/equipasObra";
import { obraDeExemplo } from "./exemploObra";
import { MicrotarefasTarefa } from "./MicrotarefasTarefa";

afterEach(() => { cleanup(); definirEquipasObra([], "local"); });

function obra() {
  const { S, d } = obraDeExemplo();
  const A = acoes(S, () => {}, (fn) => fn());
  A.role("operacoes");
  return { S, d, A, p: d.obra.plano! };
}

describe("a hierarquia dentro da equipa (o responsável e os técnicos dele)", () => {
  const E: EquipaObra = { id: "eq", nome: "Obras Rafael, Lda", membros: ["rafa", "a", "b", "c"], ativa: true };

  it("põe e tira técnicos por baixo de um responsável; todos continuam membros da equipa", () => {
    let e = porNaChefia(E, "a", "rafa");
    e = porNaChefia(e, "b", "rafa");
    expect(e.chefias).toEqual({ rafa: ["a", "b"] });
    expect(e.membros).toEqual(["rafa", "a", "b", "c"]);
    expect(arvoreDaEquipa(e)).toEqual([{ id: "rafa", tecnicos: ["a", "b"] }, { id: "c", tecnicos: [] }]);
    e = porNaChefia(e, "a", null);
    expect(e.chefias).toEqual({ rafa: ["b"] });
    expect(porNaChefia(e, "b", null).chefias).toBeUndefined();
  });

  it("um técnico só tem um responsável e não há cadeias", () => {
    let e = porNaChefia(porNaChefia(E, "a", "rafa"), "a", "c");
    expect(e.chefias).toEqual({ c: ["a"] });
    // o responsável que passa a técnico de outro leva os dele consigo
    e = porNaChefia(e, "c", "rafa");
    expect(e.chefias).toEqual({ rafa: ["c", "a"] });
    // lixo de fora: quem não é membro, o próprio, repetidos
    expect(limparChefias(["rafa", "a"], { rafa: ["a", "a", "rafa", "x"], x: ["a"], a: ["rafa"] })).toEqual({ rafa: ["a"] });
  });

  it("quem saiu da equipa sai da hierarquia", () => {
    definirEquipasObra([{ ...E, membros: ["rafa", "a"], chefias: { rafa: ["a", "b"] } }], "local");
    expect(tecnicosDe("rafa")).toEqual(["a"]);
    expect(chefeDe("a")).toBe("rafa");
    expect(chefeDe("rafa")).toBeNull();
  });

  it("quem pode fazer as microtarefas: o grupo do técnico da tarefa", () => {
    definirEquipasObra([{ ...E, chefias: { rafa: ["a", "b"] } }], "local");
    expect(grupoDe("rafa")).toEqual(["rafa", "a", "b"]); // o responsável e os dele (o «c» não)
    expect(grupoDe("a")).toEqual(["a", "rafa", "b"]);
    expect(grupoDe("c")).toEqual(["c", "rafa", "a", "b"]); // sem responsável nem técnicos: a equipa
    expect(grupoDe("isolado")).toEqual(["isolado"]);
    expect(grupoDe(null)).toEqual([]);
  });
});

describe("quem faz cada microtarefa: a duração divide-se", () => {
  const L: Micro[] = [{ id: 0, n: "Partir", h: 2, tecs: ["a", "b"] }, { id: 1, n: "Tirar o entulho", h: 2 }, { id: 2, n: "Limpar", h: 4, tecs: ["b"] }];

  it("2 horas com 2 técnicos demoram 1; cada um faz 1", () => {
    expect(duracaoDaMicro(L[0])).toBe(1);
    expect(duracaoDaMicro(L[1])).toBe(2);
    // 2/12: pessoas diferentes trabalham ao mesmo tempo: «Tirar o entulho» (do técnico da tarefa) corre com as outras; o «b» faz 1 + 4
    expect(horasCorridas(L)).toBe(5);
    expect(horasCorridas(L.map((m, i) => (i ? { ...m, apos: [i - 1] } : m)))).toBe(7); // com dependências, uma a seguir à outra: 1 + 2 + 4
    const H = horasPorPessoa(L, "rafa");
    expect(H.get("a")).toBe(1);
    expect(H.get("b")).toBe(5);
    expect(H.get("rafa")).toBe(2); // a que não tem ninguém é do técnico da tarefa
  });

  it("o percentual de cada microtarefa na tarefa segue a duração", () => {
    const P = pesosDasMicro(L);
    expect(P.get(0)).toBeCloseTo(1 / 7);
    expect(P.get(2)).toBeCloseTo(4 / 7);
    expect([...P.values()].reduce((a, x) => a + x, 0)).toBeCloseTo(1);
    expect(avancoPeloTempo(L, new Set([0]))).toBeCloseTo(1 / 7);
    expect(avancoPeloTempo(L, new Set([0, 1, 2]))).toBe(1);
    // sem horas na lista, todas pesam o mesmo
    expect(pesosDasMicro([{ id: 0, n: "x" }, { id: 1, n: "y" }]).get(0)).toBe(0.5);
  });

  it("os dias da tarefa contam o tempo que demora; as horas continuam o trabalho todo", () => {
    const sozinho: Micro[] = [{ id: 0, n: "A", h: 8 }, { id: 1, n: "B", h: 8 }];
    const t = { h: 16, dur: 2 };
    expect(tarefaPelasMicro(t, sozinho, ritmoDaTarefa(t, sozinho))).toEqual({ h: 16, dur: 2 });
    const aDois = sozinho.map((m) => ({ ...m, tecs: ["a", "b"] }));
    expect(tarefaPelasMicro(t, aDois, ritmoDaTarefa(t, sozinho))).toEqual({ h: 16, dur: 1 });
    // e voltar a um só repõe os dois dias
    expect(tarefaPelasMicro({ h: 16, dur: 1 }, sozinho, ritmoDaTarefa({ h: 16, dur: 1 }, aDois))).toEqual({ h: 16, dur: 2 });
  });

  it("nos dias da tarefa, uma microtarefa a dois ocupa metade do tempo", () => {
    const X: Micro[] = [{ id: 0, n: "A", h: 8 }, { id: 1, n: "B", h: 8 }, { id: 2, n: "C", h: 8 }];
    expect([...diasDasMicro({ dur: 3 }, X).values()]).toEqual([0, 1, 2]);
    // A e B a dois: 4 + 4 + 8 = 16 h corridas em 3 dias; A e B cabem no primeiro dia
    expect([...diasDasMicro({ dur: 3 }, X.map((m) => (m.id < 2 ? { ...m, tecs: ["a", "b"] } : { ...m, tecs: ["a"] }))).values()]).toEqual([0, 0, 1]);
    // 2/12: a C de outra pessoa (o técnico da tarefa) começa logo, ao mesmo tempo
    expect([...diasDasMicro({ dur: 3 }, X.map((m) => (m.id < 2 ? { ...m, tecs: ["a", "b"] } : m))).values()]).toEqual([0, 1, 0]);
  });

  it("mudarMicro guarda quem faz, sem repetidos, e [] volta ao técnico da tarefa", () => {
    const { p } = obra();
    const t = p.tasks.find((x) => !x.exec)!;
    t.micro = [{ id: 0, n: "Partir", h: 2 }];
    expect(mudarMicro(t, { k: "tecs", id: 0, tecs: ["a", "b", "a"] })).toMatch(/2 h ÷ 2 = 1 h/);
    expect(t.micro[0].tecs).toEqual(["a", "b"]);
    expect(mudarMicro(t, { k: "tecs", id: 0, tecs: ["a", "b"] })).toBeNull();
    expect(mudarMicro(t, { k: "tecs", id: 0, tecs: [] })).toMatch(/volta ao técnico da tarefa/);
    expect(t.micro[0].tecs).toBeUndefined();
  });
});

describe("no Estúdio: a tarefa segue quem faz as microtarefas", () => {
  it("pôr dois técnicos nas microtarefas encurta os dias e não mexe nas horas", () => {
    const { d, A, p } = obra();
    const ti = p.tasks.findIndex((x) => !x.exec && x.tec);
    const t = p.tasks[ti];
    t.micro = [{ id: 0, n: "Partir", h: 8 }, { id: 1, n: "Tirar o entulho", h: 8 }];
    t.h = 16; t.dur = 2;
    const fim0 = t.dia + t.dur;
    // 2/12: a 2.ª depende da 1.ª (senão, com outras pessoas, corriam ao mesmo tempo)
    A.microtarefas(d.id, ti, { k: "apos", id: 1, apos: [0] });
    expect(A.microtarefas(d.id, ti, { k: "tecs", id: 0, tecs: ["a", "b"] })).toBe(true);
    expect({ h: t.h, dur: t.dur }).toEqual({ h: 16, dur: 2 }); // 4 + 8 = 12 h corridas: ainda 2 dias
    expect(A.microtarefas(d.id, ti, { k: "tecs", id: 1, tecs: ["a", "b"] })).toBe(true);
    expect({ h: t.h, dur: t.dur }).toEqual({ h: 16, dur: 1 }); // 8 h corridas: 1 dia
    expect(t.dia + t.dur).toBe(fim0 - 1);
    expect(d.hist.some((x) => /com A e B|com a e b/i.test(JSON.stringify(x)))).toBe(true);
    // tirar as pessoas repõe os dois dias
    A.microtarefas(d.id, ti, { k: "tecs", id: 0, tecs: [] });
    A.microtarefas(d.id, ti, { k: "tecs", id: 1, tecs: [] });
    expect({ h: t.h, dur: t.dur }).toEqual({ h: 16, dur: 2 });
  });

  it("o painel deixa escolher entre o responsável e os técnicos dele e mostra a duração dividida", () => {
    const { S, d, A, p } = obra();
    const ti = p.tasks.findIndex((x) => !x.exec && x.tec);
    const t = p.tasks[ti], rafa = t.tec!;
    TECS.push({ ...(TECS.find((x) => x.id === rafa) as object), id: "t-aj1", n: "Ana Ajudante" } as never, { ...(TECS.find((x) => x.id === rafa) as object), id: "t-aj2", n: "Bruno Ajudante" } as never);
    definirEquipasObra([{ id: "eq", nome: "Empresa", membros: [rafa, "t-aj1", "t-aj2"], ativa: true, chefias: { [rafa]: ["t-aj1", "t-aj2"] } }], "local");
    try {
      t.micro = [{ id: 0, n: "Partir", h: 2 }, { id: 1, n: "Tirar o entulho", h: 2 }];
      t.h = 4; t.dur = 1;
      const ctx = { S, A, run: (fn: () => void) => { fn(); r.rerender(<MicrotarefasTarefa ctx={ctx} d={d} ti={ti} mexe cor="#000" />); }, go: (fn: () => void) => () => fn(), q: "" } as unknown as Ctx;
      const r = render(<MicrotarefasTarefa ctx={ctx} d={d} ti={ti} mexe cor="#000" />);
      fireEvent.click(screen.getByRole("button", { name: /^Quem faz «Partir»/ }));
      const grupo = screen.getByRole("group", { name: "Quem faz «Partir»" });
      expect(within(grupo).getAllByRole("button", { pressed: false })).toHaveLength(3); // o responsável e os dois técnicos dele (3/12: mais o botão «Outro técnico»)
      fireEvent.click(within(grupo).getByRole("button", { name: /Ana Ajudante/ }));
      fireEvent.click(within(screen.getByRole("group", { name: "Quem faz «Partir»" })).getByRole("button", { name: /Bruno Ajudante/ }));
      expect(t.micro[0].tecs).toEqual(["t-aj1", "t-aj2"]);
      expect(screen.getByText("÷ 2 = 1 h")).toBeTruthy();
      expect(within(screen.getByRole("group", { name: "Quem faz «Partir»" })).getByText(/33 % do tempo da tarefa/)).toBeTruthy();
      expect(screen.getByText(/Com as pessoas alocadas/)).toBeTruthy();
      const cada = screen.getByRole("list", { name: "Horas de cada pessoa nesta tarefa" });
      expect(within(cada).getByText(/Ana/)).toBeTruthy();
      expect(t.h).toBe(4); // as horas de trabalho não mudam
    } finally {
      TECS.splice(TECS.findIndex((x) => x.id === "t-aj1"), 1);
      TECS.splice(TECS.findIndex((x) => x.id === "t-aj2"), 1);
    }
  });

  // 2/12 (Rúben: «associar um técnico a tudo, opcionalmente»): mesmo sem equipa, qualquer técnico pode fazer uma microtarefa
  it("um técnico isolado (sem equipa) também escolhe quem faz, entre todos os técnicos", () => {
    const { S, d, A, p } = obra();
    const ti = p.tasks.findIndex((x) => !x.exec && x.tec);
    p.tasks[ti].micro = [{ id: 0, n: "Partir", h: 2 }];
    const ctx = { S, A, run: (fn: () => void) => fn(), go: (fn: () => void) => () => fn(), q: "" } as unknown as Ctx;
    render(<MicrotarefasTarefa ctx={ctx} d={d} ti={ti} mexe cor="#000" />);
    fireEvent.click(screen.getByRole("button", { name: /^Quem faz «Partir»/ }));
    // 3/12: numa janela com as equipas e as pessoas, em vez da lista do browser
    fireEvent.click(screen.getByRole("button", { name: "Outro técnico para «Partir»" }));
    expect(screen.getAllByRole("menuitemcheckbox").length).toBeGreaterThan(0);
  });
});
