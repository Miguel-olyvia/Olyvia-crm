import { describe, expect, it } from "vitest";
import { agruparPlano, fraseDoGrupo, gruposDoContrato, proporPlano, rotinasDoContrato } from "./planoServico";

const a = (id: string, tipo: "espaco" | "equipamento" | "posto", x: object = {}) => ({ id, tipo, edificio_id: "e1", nome: id, area_m2: null, incluido_contrato: true, ...x });
const propor = (ativos: ReturnType<typeof a>[], rotinas: object[] = [], hoje = "2026-12-22") => proporPlano({ edificios: [{ id: "e1", nome: "Torre" }], ativos, rotinas: rotinas as never, hoje });

describe("o plano de serviço", () => {
  it("espaços: uma limpeza por edifício, com o tempo pela área", () => {
    const [l, ...resto] = propor([a("s1", "espaco", { area_m2: 400 }), a("s2", "espaco", { area_m2: "350" })]);
    expect(resto).toEqual([]);
    expect(l).toMatchObject({ servico: "limpeza", ativo_id: null, duracao_min: 180, frequencia: "diaria", dias_semana: [1, 2, 3, 4, 5] });
    expect(propor([a("s", "espaco", { area_m2: 90_000 })])[0]!.duracao_min).toBe(480);
  });
  it("equipamentos: um trabalho para cada, seis por dia e nunca ao fim de semana", () => {
    const l = propor(Array.from({ length: 14 }, (_, i) => a(`q${i}`, "equipamento")), [], "2026-12-24"); // quinta
    expect(l).toHaveLength(14);
    expect([...new Set(l.map((r) => r.data_inicio))]).toEqual(["2026-12-28", "2026-12-29", "2026-12-30"]);
    expect(l.slice(0, 6).map((r) => r.hora_inicio)).toEqual(["08:30", "10:00", "11:30", "13:00", "14:30", "16:00"]);
  });
  it("não repete o que já tem rotina, nem mexe no que está fora do contrato", () => {
    const r = (x: object) => ({ edificio_id: "e1", ativo_id: null, servico: "limpeza", ativa: true, ...x });
    expect(propor([a("s", "espaco")], [r({})])).toEqual([]);
    expect(propor([a("s", "espaco")], [r({ ativa: false })])).toHaveLength(1);
    expect(propor([a("q", "equipamento"), a("w", "equipamento")], [r({ servico: "manutencao", ativo_id: "q" })]).map((x) => x.ativo_id)).toEqual(["w"]);
    expect(propor([a("q", "equipamento", { incluido_contrato: false })])).toEqual([]);
  });
  it("o que o cliente não contratou fica à parte, por escolher", () => {
    const propostas = propor([a("s", "espaco"), a("q", "equipamento"), a("p", "posto")]), ver = (x: object) => gruposDoContrato({ linhas: [{ servico: "limpeza" }], detalhado: false, combinadas: [], propostas, ...x }).map((g) => [g.servico, g.extra]);
    expect(ver({})).toEqual([["limpeza", undefined], ["manutencao", "servico"], ["concierge", "servico"]]);
    expect(ver({ linhas: null })).toEqual([["limpeza", undefined], ["manutencao", undefined], ["concierge", undefined]]);
    expect(ver({ detalhado: true })[0]).toEqual(["limpeza", "lista"]);
  });
  it("junta por edifício e serviço para confirmar", () => expect(agruparPlano(propor([a("q", "equipamento"), a("w", "equipamento"), a("p", "posto")])).map((g) => [g.servico, g.rotinas.length])).toEqual([["manutencao", 2], ["concierge", 1]]));
});

describe("o plano que vem do contrato", () => {
  const item = (nome: string, x: object = {}) => ({ nome, detalhe: "", qtd: 1, m2: null, valor: 10, freq: "diaria" as const, dias: [1, 2, 3, 4, 5], hora: "07:00", min: 60, ativos: [], ...x });
  const ativos = ["q", "w", "p1", "p2"].map((id) => ({ id, edificio_id: "e1", nome: `Ativo ${id}` }));
  const fazer = (linhas: object[], rotinas: object[] = []) => rotinasDoContrato({ contratoId: "k", linhas: linhas as never, edificio: { id: "e1", nome: "Torre" }, ativos, rotinas: rotinas as never, inicio: "2026-12-23" });
  it("a limpeza à mesma hora é uma visita só, e outra hora é outra visita", () => {
    const { rotinas } = fazer([{ servico: "limpeza", descricao: "", valor: 1, itens: [item("Sala"), item("Copa", { detalhe: "RC" }), item("Vidros", { freq: "mensal", hora: null })] }]);
    expect(rotinas.map((r) => [r.nome, r.frequencia, r.dias_semana.length, r.duracao_min, r.ativo_id])).toEqual([["Limpeza: Sala, Copa", "diaria", 5, 120, null], ["Limpeza: Vidros", "mensal", 0, 60, null]]);
    expect(rotinas[0]!.descricao).toBe("Sala\nCopa, RC");
    expect(agruparPlano(rotinas)).toHaveLength(1);
  });
  it("mais de oito horas de limpeza reparte-se por pessoas, cada uma com o seu técnico", () => {
    const { rotinas } = fazer([{ servico: "limpeza", descricao: "", valor: 1, itens: [item("Tudo", { min: 1000 })] }]);
    expect(rotinas.map((r) => r.duracao_min)).toEqual([335, 335, 335]);
    expect(agruparPlano(rotinas).map(fraseDoGrupo)[1]).toBe("Pessoa 2 de 3. Todos os dias úteis, às 07:00. 5 h 35 min de cada vez.");
  });
  it("a manutenção: uma rotina por equipamento, com o tempo repartido", () => {
    const { rotinas, tratados } = fazer([{ servico: "manutencao", descricao: "", valor: 1, itens: [item("Extintores", { qtd: 2, freq: "anual", dias: [], hora: null, min: 40, ativos: ["q", "w"] })] }]);
    expect(rotinas.map((r) => [r.nome, r.ativo_id, r.duracao_min, r.frequencia, r.hora_inicio, r.data_inicio])).toEqual([["Manutenção: Ativo q", "q", 20, "anual", "08:30", "2026-12-24"], ["Manutenção: Ativo w", "w", 20, "anual", "10:00", "2026-12-24"]]);
    expect(tratados).toHaveLength(2);
  });
  it("front desk: uma rotina por pessoa e, em 24 horas, por turno", () => {
    const um = fazer([{ servico: "concierge", descricao: "", valor: 1, itens: [item("Receção", { qtd: 2, hora: "08:00", min: 540, ativos: ["p1", "p2"] })] }]).rotinas;
    expect(um.map((r) => [r.nome, r.ativo_id, r.duracao_min])).toEqual([["Posto: Receção 1", "p1", 540], ["Posto: Receção 2", "p2", 540]]);
    expect(agruparPlano(um)).toHaveLength(2);
    const dia = fazer([{ servico: "concierge", descricao: "", valor: 1, itens: [item("Portaria", { hora: "08:00", min: 1440, dias: [5], freq: "semanal", ativos: ["p1"] })] }]).rotinas;
    expect(dia.map((r) => [r.hora_inicio, r.dias_semana, r.data_inicio, r.duracao_min])).toEqual([["08:00", [5], "2026-12-23", 480], ["16:00", [5], "2026-12-23", 480], ["00:00", [6], "2026-12-24", 480]]);
  });
  it("criar só uma parte, ou renovar com mais trabalho, deixa à vista o que falta", () => {
    const l = [{ servico: "limpeza", descricao: "", valor: 1, itens: [item("Sala"), item("Vidros", { freq: "mensal", hora: null })] }, { servico: "manutencao", descricao: "", valor: 1, itens: [item("Q", { freq: "anual", dias: [], hora: null, ativos: ["q"] }), item("W", { freq: "anual", dias: [], hora: null, ativos: ["w"] })] }];
    const r = (x: object) => ({ edificio_id: "e1", ativo_id: null, servico: "limpeza", ativa: true, contrato_id: "k", frequencia: "diaria", dias_semana: [5, 4, 3, 2, 1], hora_inicio: "07:00:00", ...x });
    const parte = fazer(l, [r({}), r({ servico: "manutencao", ativo_id: "q", frequencia: "anual", dias_semana: [], hora_inicio: "15:00:00" })]);
    expect(parte.rotinas.map((x) => x.nome)).toEqual(["Limpeza: Vidros", "Manutenção: W"]);
    expect(parte.diferentes).toBe(0);
    // a que a equipa mudou de hora conta como feita, mas diz-se
    const mudada = fazer([{ ...l[0]!, itens: [item("Sala")] }], [r({ hora_inicio: "09:00:00" })]);
    expect([mudada.rotinas.length, mudada.diferentes]).toEqual([0, 1]);
    // uma rotina do edifício inteiro trata de todos os equipamentos
    expect(fazer([l[1]!], [r({ servico: "manutencao" })]).rotinas).toEqual([]);
  });
  it("o que já está marcado não se repete, e uma linha sem rotina não leva outra por cima", () => {
    const l = [{ servico: "limpeza", descricao: "", valor: 1, itens: [item("Sala")] }], r = (x: object) => ({ edificio_id: "e1", ativo_id: null, servico: "limpeza", ativa: true, contrato_id: "k", ...x });
    expect(fazer(l, [r({})]).rotinas).toEqual([]);
    expect(fazer(l, [r({ contrato_id: "outro" })]).rotinas).toEqual([]);
    expect(fazer(l, [r({ ativa: false })]).rotinas).toHaveLength(1);
    const sem = fazer([{ servico: "manutencao", descricao: "", valor: 1, itens: [item("Q", { freq: null, ativos: ["q"] })] }]);
    expect(sem.rotinas).toEqual([]);
    expect(proporPlano({ edificios: [{ id: "e1", nome: "Torre" }], ativos: [a("q", "equipamento"), a("w", "equipamento")], rotinas: sem.tratados, hoje: "2026-12-23" }).map((x) => x.ativo_id)).toEqual(["w"]);
  });
});
