import { describe, expect, it } from "vitest";
import {
  agruparPorEdificio, arredondarAgora, caminhoHistorico, conquistasNovas, emPedacos, faixaSaude, juntarPorId, lerGuardadas,
  nomeSemBeta, tarefasDosPedidosEmFalta, textoSequencia, textoTendencia, type PedidoLido, type TarefaLida,
} from "./regrasLiga";
import type { AtivoSaude, Conquista, RotinaSaude } from "./regrasSaude";

const ativo = (id: string, edificio_id: string): AtivoSaude => ({
  id, edificio_id, nome: id, tipo: "equipamento", estado: "ok", criticidade: "media", piso: "RC", espaco_id: null, pos_x: null,
  categoria: null, marca: null, modelo: null, uso: null, area_m2: null, tipo_posto: null, horario: null,
});
const rotina = (id: string, edificio_id: string): RotinaSaude => ({
  id, edificio_id, ativo_id: null, servico: "manutencao", frequencia: "mensal", dias_semana: [], data_inicio: "2026-01-01", data_fim: null, ativa: true,
});
const tarefa = (id: string, edificio_id: string): TarefaLida => ({
  id, edificio_id, ativo_id: null, rotina_id: null, pedido_id: null, servico: "manutencao", estado: "concluida", checkout_em: "2026-12-01T10:00:00Z",
  empresa_responsavel_id: null, inicio_previsto: "2026-12-01T09:00:00Z",
});
const pedido = (id: string, edificio_id: string | null, ativo_id: string | null, extra: Partial<PedidoLido> = {}): PedidoLido => ({
  id, edificio_id, ativo_id, tipo: "avaria", titulo: id, estado: "recebido", origem: "portal", pre_visualizacao: false, tarefa_id: null,
  respondido_em: null, resposta_pre_visualizacao: false, created_at: "2026-12-01T10:00:00Z", updated_at: "2026-12-01T10:00:00Z", ...extra,
});
const conq = (id: string, ganha: boolean): Conquista => ({ id, nome: id, descricao: "", ganha, progresso: ganha ? 1 : 0.5 });

describe("agruparPorEdificio", () => {
  it("reparte cada linha pelo seu edifício e ignora os que não estão na lista", () => {
    const m = agruparPorEdificio(["e1", "e2"], {
      ativos: [ativo("a1", "e1"), ativo("a2", "e2"), ativo("a3", "e9")],
      rotinas: [rotina("r1", "e1"), rotina("r9", "e9")],
      tarefas: [tarefa("t1", "e2"), tarefa("t9", "e9")],
      pedidos: [pedido("p1", "e1", null), pedido("p9", "e9", null)],
    });
    expect([...m.keys()]).toEqual(["e1", "e2"]);
    expect(m.get("e1")!.ativos.map((a) => a.id)).toEqual(["a1"]);
    expect(m.get("e1")!.rotinas.map((r) => r.id)).toEqual(["r1"]);
    expect(m.get("e1")!.pedidos.map((p) => p.id)).toEqual(["p1"]);
    expect(m.get("e2")!.tarefas.map((t) => t.id)).toEqual(["t1"]);
    expect(m.get("e2")!.pedidos).toEqual([]);
  });

  it("um pedido sem edifício vai para o edifício do ativo; sem ativo conhecido fica de fora", () => {
    const m = agruparPorEdificio(["e1"], {
      ativos: [ativo("a1", "e1")], rotinas: [], tarefas: [],
      pedidos: [pedido("p1", null, "a1"), pedido("p2", null, "desconhecido"), pedido("p3", null, null)],
    });
    expect(m.get("e1")!.pedidos.map((p) => p.id)).toEqual(["p1"]);
  });

  it("um edifício sem nada fica com listas vazias (não desaparece da liga)", () => {
    const m = agruparPorEdificio(["e1"], { ativos: [], rotinas: [], tarefas: [], pedidos: [] });
    expect(m.get("e1")).toEqual({ ativos: [], rotinas: [], tarefas: [], pedidos: [] });
  });
});

describe("juntarPorId e emPedacos", () => {
  it("não repete ids e mantém a primeira", () => {
    expect(juntarPorId([{ id: "a", v: 1 }], [{ id: "a", v: 2 }, { id: "b", v: 3 }])).toEqual([{ id: "a", v: 1 }, { id: "b", v: 3 }]);
  });
  it("parte em pedaços do tamanho dado", () => {
    expect(emPedacos([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(emPedacos([], 3)).toEqual([]);
  });
});

describe("tarefasDosPedidosEmFalta", () => {
  it("só as das avarias com tarefa criada que não vieram na leitura", () => {
    const pedidos = [
      pedido("p1", "e1", null, { estado: "tarefa_criada", tarefa_id: "t1" }),
      pedido("p2", "e1", null, { estado: "tarefa_criada", tarefa_id: "t2" }),
      pedido("p3", "e1", null, { estado: "recebido", tarefa_id: "t3" }),
      pedido("p4", "e1", null, { tipo: "servico_pontual", estado: "tarefa_criada", tarefa_id: "t4" }),
    ];
    expect(tarefasDosPedidosEmFalta(pedidos, [{ id: "t1" }])).toEqual(["t2"]);
  });
});

describe("arredondarAgora", () => {
  it("arredonda para baixo ao passo", () => {
    expect(arredondarAgora(1_234_567, 1000)).toBe(1_234_000);
    expect(arredondarAgora(new Date(3_600_000 * 5 + 59_000), 3_600_000)).toBe(3_600_000 * 5);
  });
});

describe("faixa, sequência e tendência", () => {
  it("faixas com limites em 80 e 60", () => {
    expect(faixaSaude(80)).toBe("boa");
    expect(faixaSaude(79)).toBe("atencao");
    expect(faixaSaude(60)).toBe("atencao");
    expect(faixaSaude(59)).toBe("fraca");
  });
  it("sequência no singular, no plural e sem sequência", () => {
    expect(textoSequencia(1, false)).toBe("1 semana seguida acima de 90");
    expect(textoSequencia(3, true)).toBe("3 semanas seguidas acima de 90");
    expect(textoSequencia(0, true)).toMatch(/começa a sua sequência/);
  });
  it("tendência com sinal", () => {
    expect(textoTendencia(4)).toEqual({ texto: "+4", sentido: "sobe" });
    expect(textoTendencia(-2)).toEqual({ texto: "−2", sentido: "desce" });
    expect(textoTendencia(0).sentido).toBe("igual");
    expect(textoTendencia(null).sentido).toBe("sem");
  });
});

describe("conquistasNovas", () => {
  it("na primeira visita não festeja, só guarda", () => {
    expect(conquistasNovas(null, [conq("a", true), conq("b", false)])).toEqual({ novas: [], guardar: ["a"] });
  });
  it("festeja só as que passaram a ganhas e guarda tudo", () => {
    const r = conquistasNovas(["a"], [conq("a", true), conq("b", true), conq("c", false)]);
    expect(r.novas.map((c) => c.id)).toEqual(["b"]);
    expect(r.guardar).toEqual(["a", "b"]);
  });
  it("uma conquista que deixa de estar ganha continua guardada (não se festeja duas vezes)", () => {
    expect(conquistasNovas(["a"], [conq("a", false)])).toEqual({ novas: [], guardar: ["a"] });
  });
  it("lerGuardadas só aceita uma lista de textos", () => {
    expect(lerGuardadas(null)).toBeNull();
    expect(lerGuardadas("lixo")).toBeNull();
    expect(lerGuardadas('{"a":1}')).toBeNull();
    expect(lerGuardadas('["a","b"]')).toEqual(["a", "b"]);
  });
});

describe("caminhoHistorico", () => {
  it("sem pontos suficientes não há linha", () => {
    expect(caminhoHistorico([{ dia: "2026-12-01", valor: 50 }], 100, 40).d).toBe("");
  });
  it("100 fica em cima e 0 em baixo, de ponta a ponta", () => {
    const r = caminhoHistorico([{ dia: "2026-12-01", valor: 100 }, { dia: "2026-12-02", valor: 0 }], 100, 40, 0);
    expect(r.pontos).toEqual([{ x: 0, y: 0 }, { x: 100, y: 40 }]);
    expect(r.d).toBe("M0 0 L100 40");
  });
  it("valores fora de 0 a 100 ficam presos aos limites", () => {
    const r = caminhoHistorico([{ dia: "a", valor: 150 }, { dia: "b", valor: -5 }], 10, 10, 0);
    expect(r.pontos.map((p) => p.y)).toEqual([0, 10]);
  });
});

it("nomeSemBeta tira o sufixo do grupo de teste", () => {
  expect(nomeSemBeta("BMClean Beta")).toBe("BMClean");
  expect(nomeSemBeta("BM24")).toBe("BM24");
});
