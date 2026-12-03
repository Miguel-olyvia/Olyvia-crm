// 2/12 (Rúben: «estamos a fazer muitos ajustes, em microtarefas e tarefas novas, com mais detalhe (pontos) dentro das microtarefas,
// preciso que aprendas»): o que uma obra ensina às microtarefas e às tarefas dos planos seguintes (aprendizagemPlano.ts).
import { describe, expect, it } from "vitest";
import { aplicarLicoesPlano, aplicarLicoesTarefa, aprenderPlanos, licoesParaTarefa } from "./aprendizagemPlano";
import { ID_AREA, listaMicro, type Micro } from "./microtarefas";
import type { Estado, Negocio, Plano, Tarefa } from "./motor";

const t = (nome: string, x: Partial<Tarefa> = {}): Tarefa => ({ nome, sk: "Pintor", svcs: [], dia: 0, dur: 2, h: 16, tec: "a", fase: 3, mats: [], ...x } as Tarefa);
const S = { svc: {}, deals: [] } as unknown as Estado;
const plano = (tasks: Tarefa[]) => ({ estado: "por aprovar", dia: 0, tasks } as unknown as Plano);
const obra = (id: number, tasks: Tarefa[]) => ({ id, obra: { plano: { ...plano(tasks), estado: "em curso" } } } as unknown as Negocio);

describe("as microtarefas aprendem-se com o que o gestor fez na obra (2/12)", () => {
  // a lista que o Catálogo dá à «Pintura» (as instruções de sempre, nos testes)
  const cat = listaMicro(t("Pintura"), S, plano([t("Pintura")]));
  it("o Catálogo tem uma lista para a pintura (para o teste ter com que comparar)", () => { expect(cat.length).toBeGreaterThanOrEqual(4); });

  const lista: Micro[] = [
    { ...cat[1], h: 2, hBase: 4, det: ["Lixar", "Limpar o pó"] }, // passa para primeiro, metade das horas, com pontos
    { id: 50, n: "Proteger as portas", h: 1 }, // juntada, depois da primeira
    { ...cat[0] },
    { ...cat[3], dias: 2 }, // com 2 dias de espera
  ]; // cat[2] tirada
  const a = obra(1050, [
    t("Pintura", { microMao: true, nomeObra: "Pintura das paredes", micro: lista }),
    t("Teto falso com focos LED", { sk: "Pladurista", fase: 2 }),
    t("Instalação de focos LED", { sk: "Eletricista", fase: 4, h: 4, dur: 1, nova: true, interna: true }),
  ]);

  it("aprende o nome, a ordem, as horas, os pontos, a espera, a juntada, a tirada e a tarefa nova", () => {
    const L = aprenderPlanos([a], S);
    const de = (tipo: string) => L.filter((x) => x.tipo === tipo);
    expect(de("nomeTarefa")[0]).toMatchObject({ para: "Pintura das paredes", aplica: true });
    // o nome novo junta as lições num grupo só (o nome da tarefa na obra)
    expect(new Set(L.filter((x) => x.chave === de("nomeTarefa")[0].chave).map((x) => x.tarefa))).toEqual(new Set(["Pintura das paredes"]));
    expect(de("horasMicro")[0]).toMatchObject({ micro: cat[1].n, razao: 0.5 });
    expect(de("pontosMicro")[0]).toMatchObject({ micro: cat[1].n, det: ["Lixar", "Limpar o pó"] });
    expect(de("esperaMicro")[0]).toMatchObject({ micro: cat[3].n, dias: 2 });
    expect(de("juntaMicro")[0]).toMatchObject({ micro: "Proteger as portas", depois: cat[1].n, h: 1 });
    expect(de("tiraMicro").map((x) => x.micro)).toEqual([cat[2].n, ...cat.slice(4).map((m) => m.n)]);
    expect(de("ordemMicro")).toHaveLength(1);
    expect(de("novaTarefa")[0]).toMatchObject({ para: "Instalação de focos LED", tarefa: "Teto falso com focos LED", aplica: true });
    expect(L.every((x) => x.texto)).toBe(true);
  });

  it("o plano novo nasce como o gestor deixou a obra", () => {
    const p = plano([t("Pintura"), t("Teto falso com focos LED", { sk: "Pladurista", fase: 2, dia: 3 })]);
    aplicarLicoesPlano(p, S, aprenderPlanos([a], S));
    const pin = p.tasks[0];
    expect(pin.nomeObra).toBe("Pintura das paredes");
    expect(pin.micro!.map((m) => m.n)).toEqual([cat[1].n, "Proteger as portas", cat[0].n, cat[3].n]);
    expect(pin.micro![0].det).toEqual(["Lixar", "Limpar o pó"]);
    expect(pin.micro![3].dias).toBe(2);
    expect(pin.licoes?.length).toBeGreaterThan(3);
    // a tarefa nova, logo a seguir ao teto falso
    expect(p.tasks.map((x) => x.nomeObra ?? x.nome)).toEqual(["Pintura das paredes", "Teto falso com focos LED", "Instalação de focos LED"]);
    expect(p.tasks[2]).toMatchObject({ dia: 5, h: 4, nova: true });
  });

  it("numa obra já planeada, diz o que mudaria sem mexer; aplicar muda a tarefa e depois já não há nada a dizer", () => {
    const p = plano([t("Pintura")]);
    const L = aprenderPlanos([a], S);
    const ditas = licoesParaTarefa(p.tasks[0], S, p, L);
    expect(ditas.length).toBeGreaterThan(3);
    expect(p.tasks[0].micro).toBeUndefined();
    aplicarLicoesTarefa(p.tasks[0], S, p, L.filter((x) => x.aplica));
    expect(licoesParaTarefa(p.tasks[0], S, p, L)).toEqual([]);
  });

  it("outra obra em que o gestor mexeu na lista e não fez o mesmo fica contra (empate: não vale sozinha)", () => {
    const b = obra(1051, [t("Pintura", { microMao: true, micro: cat.map((m) => ({ ...m })) })]);
    const L = aprenderPlanos([a, b], S);
    expect(L.find((x) => x.tipo === "pontosMicro")).toMatchObject({ contra: 1, aplica: false });
  });
});

describe("o nome aprendido não leva a medida da casa (2/12, 1050)", () => {
  it("«Demolição e remoção (13,8 m²)» ensina «Demolição e remoção»", async () => {
    const { semMedida } = await import("./aprendizagemPlano");
    expect(semMedida("Demolição e remoção (13,8 m²)")).toBe("Demolição e remoção");
    expect(semMedida("Pintura (120 m2)")).toBe("Pintura");
    expect(semMedida("Eletricidade")).toBe("Eletricidade");
    const L = aprenderPlanos([obra(7, [t("Demolição", { sk: "Servente", nomeObra: "Demolição e remoção (13,8 m²)" })])], S);
    expect(L.find((x) => x.tipo === "nomeTarefa")).toMatchObject({ para: "Demolição e remoção", de: "Demolição" });
  });
});

describe("nas tarefas com divisões, lê-se o que se fez em cada divisão (2/12, 1050)", () => {
  const base: Micro[] = [{ id: 1, n: "Picar", h: 4 }, { id: 2, n: "Remover", h: 2 }, { id: 3, n: "Limpar", h: 2 }];
  const dem = (micro: Micro[]) => t("Demolição de paredes", { sk: "Servente", fase: 1, microMao: true, microBase: base,
    areas: [{ nome: "Casa de banho comum", k: 0 }, { nome: "Cozinha", k: 1 }], micro });
  it("o que se mudou dentro das divisões aprende-se (antes só se via a base); o que só uma divisão tem fica registado", () => {
    // os pontos só na cozinha; «Remover» só na casa de banho; «Lareira» juntada na cozinha
    const micro: Micro[] = [
      { id: 1, n: "Picar", h: 2, area: "Casa de banho comum" }, { id: 2, n: "Remover", h: 1, area: "Casa de banho comum" },
      { id: 1 + ID_AREA, n: "Picar", h: 2, area: "Cozinha", det: ["Com martelo"] }, { id: 9 + ID_AREA, n: "Demolição de lareira", h: 1, area: "Cozinha" },
    ];
    const cat = listaMicro({ ...dem([]), micro: undefined, microBase: undefined, areas: undefined } as Tarefa, S, plano([]));
    const L = aprenderPlanos([obra(1050, [dem(micro)])], S);
    expect(L.find((x) => x.tipo === "juntaMicro" && x.micro === "Demolição de lareira")).toBeTruthy();
    if (cat.some((m) => m.n === "Picar")) expect(L.find((x) => x.tipo === "pontosMicro")).toMatchObject({ micro: "Picar", det: ["Com martelo"] });
    expect(L.find((x) => x.tipo === "divisaoMicro" && x.micro === "Remover")).toMatchObject({ divisao: "cozinha", aplica: false });
  });
});

describe("o que só algumas divisões têm não vai para uma obra sem elas (3/12, 1015)", () => {
  const base: Micro[] = [{ id: 1, n: "Picar", h: 4 }, { id: 2, n: "Remover", h: 2 }];
  const areas = [{ nome: "Casa de banho", k: 0 }, { nome: "Cozinha", k: 1 }, { nome: "Sala", k: 2 }];
  const micro: Micro[] = [
    { id: 1, n: "Picar", h: 2, area: "Casa de banho" }, { id: 2, n: "Remover", h: 1, area: "Casa de banho" },
    { id: 7, n: "Desmontagem de tampos", h: 0.06, area: "Casa de banho" }, { id: 8, n: "Remoção de pavimentos", area: "Casa de banho" },
    { id: 1 + ID_AREA, n: "Picar", h: 2, area: "Cozinha" }, { id: 2 + ID_AREA, n: "Remover", h: 1, area: "Cozinha" },
    { id: 7 + ID_AREA, n: "Desmontagem de tampos", h: 0.26, area: "Cozinha" }, { id: 8 + ID_AREA, n: "Remoção de pavimentos", area: "Cozinha", dias: 1 },
    { id: 9 + ID_AREA, n: "Desmontagem de eletrodomésticos", h: 0.26, area: "Cozinha" },
    { id: 1 + 2 * ID_AREA, n: "Picar", h: 2, area: "Sala" }, { id: 10 + 2 * ID_AREA, n: "Demolição de lareira", h: 1, area: "Sala" },
  ];
  const a = obra(1050, [t("Demolição", { sk: "Servente", fase: 1, microMao: true, microBase: base, areas, micro })]);
  const L = aprenderPlanos([a], S);

  it("a lareira fica só para a sala e os eletrodomésticos só para a cozinha", () => {
    expect(L.find((x) => x.tipo === "juntaMicro" && x.micro === "Demolição de lareira")).toMatchObject({ soEm: ["sala"] });
    expect(L.find((x) => x.tipo === "juntaMicro" && x.micro === "Desmontagem de eletrodomésticos")?.texto).toContain("só na cozinha");
  });

  it("numa casa de banho entra só o que a casa de banho tinha, com as horas e a espera de lá (mínimo 15 min)", () => {
    const tb = t("Demolição", { sk: "Servente", fase: 1, nomeObra: "Demolição da casa de banho comum" });
    const p = plano([tb]);
    aplicarLicoesTarefa(tb, S, p, L.filter((x) => x.aplica));
    const nomes = (tb.micro ?? []).map((m) => m.n);
    expect(nomes).not.toContain("Demolição de lareira");
    expect(nomes).not.toContain("Desmontagem de eletrodomésticos");
    expect(tb.micro!.find((m) => m.n === "Desmontagem de tampos")?.h).toBe(0.25);
    expect(tb.micro!.find((m) => m.n === "Remoção de pavimentos")?.dias ?? 0).toBe(0);
  });

  it("sem saber as divisões, o que é só de algumas divisões não entra", () => {
    const tx = t("Demolição", { sk: "Servente", fase: 1 });
    aplicarLicoesTarefa(tx, S, plano([tx]), L.filter((x) => x.aplica));
    expect((tx.micro ?? []).map((m) => m.n)).not.toContain("Demolição de lareira");
  });

  it("numa cozinha entram os eletrodomésticos, com a espera da cozinha", () => {
    const tc = t("Demolição", { sk: "Servente", fase: 1, nomeObra: "Demolição da cozinha" });
    aplicarLicoesTarefa(tc, S, plano([tc]), L.filter((x) => x.aplica));
    const nomes = (tc.micro ?? []).map((m) => m.n);
    expect(nomes).toContain("Desmontagem de eletrodomésticos");
    expect(nomes).not.toContain("Demolição de lareira");
    expect(tc.micro!.find((m) => m.n === "Remoção de pavimentos")?.dias).toBe(1);
  });
});

describe("os serviços juntados e as divisões com os passos genéricos não ensinam (3/12, 1015)", () => {
  const areas = [{ nome: "Casa de banho comum", k: 0 }, { nome: "Cozinha", k: 1 }];
  const ele = t("Eletricidade", { sk: "Eletricista", fase: 2, microMao: true, areas, juntadas: ["Eletricidade · casa de banho", "Eletricidade · cozinha", "Mão de Obra - Quadro Elétrico"],
    micro: [
      // a casa de banho ficou com os passos genéricos (sem horas): o gestor não a trabalhou
      { id: 1, n: "Marcar caixas e tomadas", area: "Casa de banho comum" }, { id: 2, n: "Testar o circuito e o diferencial", area: "Casa de banho comum" },
      { id: 1 + ID_AREA, n: "Passar o tubo", h: 2, area: "Cozinha" },
      // o serviço do contrato, sem divisão
      { id: 9, n: "Instalação do quadro elétrico", h: 15 },
    ] });
  const L = aprenderPlanos([obra(1050, [ele])], S);
  it("não aprende o quadro do contrato nem os passos genéricos", () => {
    const juntas = L.filter((x) => x.tipo === "juntaMicro").map((x) => x.micro);
    expect(juntas).not.toContain("Instalação do quadro elétrico");
    expect(juntas).not.toContain("Marcar caixas e tomadas");
    expect(L.find((x) => x.tipo === "juntaMicro" && x.micro === "Passar o tubo")).toMatchObject({ soEm: ["cozinha"] });
  });
  it("o que se tirou só vale para a cozinha (a divisão trabalhada)", () => {
    const tiras = L.filter((x) => x.tipo === "tiraMicro");
    expect(tiras.every((x) => x.soEm?.join() === "cozinha")).toBe(true);
    const tb = t("Eletricidade", { sk: "Eletricista", fase: 2, nomeObra: "Eletricidade da casa de banho" });
    const antes = listaMicro(tb, S, plano([tb])).map((m) => m.n);
    aplicarLicoesTarefa(tb, S, plano([tb]), L.filter((x) => x.aplica));
    expect((tb.micro ?? listaMicro(tb, S, plano([tb]))).map((m) => m.n)).toEqual(antes);
  });
});
