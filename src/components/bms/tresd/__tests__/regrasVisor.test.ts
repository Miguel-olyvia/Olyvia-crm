// BMLar Beta: as regras do visor 3D do edifício (cores, marcadores, pedidos à espera, tarefas entre leituras, textos do cartão).
import { describe, expect, it } from "vitest";
import { gerarPlanta, type AtivoPlanta } from "../regrasPlanta";
import {
  ESPERA_CONCLUSAO_MS, MEMORIA_VAZIA, NOME_COR, ORDEM_CORES, contarCores, coresDoVisor, dataCurta, estadoEmPalavras, fantasmasDoVisor, haTarefasASair,
  ladoDoCartao, marcadoresDoVisor, seguirTarefas, type SitioTarefa,
} from "../regrasVisor";

const barra = (cor: "verde" | "amarelo" | "vermelho" | "cinza", extra: { problema?: boolean; semRotina?: boolean; valor?: number } = {}) =>
  ({ cor, problema: false, semRotina: cor === "cinza", valor: 60, ...extra });

describe("cores do visor", () => {
  it("usa a cor da barra, e o problema ou o alerta do ativo são sempre vermelho", () => {
    const cores = coresDoVisor(
      ["a", "b", "c", "d", "e"],
      { a: barra("verde"), b: barra("amarelo"), c: barra("verde", { problema: true }), d: barra("cinza"), e: barra("verde") },
      { a: "ok", b: "ok", c: "ok", d: "ok", e: "avaria" },
    );
    expect(cores).toEqual({ a: "verde", b: "amarelo", c: "vermelho", d: "cinza", e: "vermelho" });
  });

  it("sem barra não inventa cor, a não ser que o ativo esteja em alerta", () => {
    expect(coresDoVisor(["a", "b"], null, { a: "ok", b: "reparacao" })).toEqual({ b: "vermelho" });
    expect(coresDoVisor(["a"], {}, { a: "ok" })).toEqual({});
  });

  it("conta os ativos de cada cor e tem nome para todas", () => {
    expect(contarCores({ a: "verde", b: "verde", c: "vermelho", d: "cinza" })).toEqual({ verde: 2, amarelo: 0, vermelho: 1, cinza: 1 });
    for (const c of ORDEM_CORES) expect(NOME_COR[c]).toBeTruthy();
  });
});

describe("marcadores do visor", () => {
  const base = { ids: ["a", "b", "c", "d"], barras: { a: barra("verde"), b: barra("verde", { problema: true }), c: barra("verde"), d: barra("verde") }, estados: { a: "ok", b: "ok", c: "fora_servico", d: "ok" } as const };

  it("marca os problemas e os que esperam pela BMG", () => {
    expect(marcadoresDoVisor({ ...base, aEsperaDeSair: new Set(["d"]), todos: false })).toEqual({ b: "problema", c: "problema", d: "espera" });
  });

  it("o problema ganha à espera", () => {
    expect(marcadoresDoVisor({ ...base, aEsperaDeSair: new Set(["b"]), todos: false }).b).toBe("problema");
  });

  it("na vista «Todos» ficam só os problemas", () => {
    expect(marcadoresDoVisor({ ...base, aEsperaDeSair: new Set(["d"]), todos: true })).toEqual({ b: "problema", c: "problema" });
  });

  it("um ativo em avaria leva o marcador mesmo sem a saúde lida", () => {
    expect(marcadoresDoVisor({ ids: ["c"], barras: null, estados: { c: "avaria" }, aEsperaDeSair: new Set(), todos: false })).toEqual({ c: "problema" });
  });
});

describe("equipamentos à espera da BMG", () => {
  const ativo = (id: string, piso: string): AtivoPlanta =>
    ({ id, codigo: null, nome: id, tipo: "espaco", categoria: null, subcategoria: null, piso, espaco_id: null, pos_x: null, pos_y: null, pos_z: null, area_m2: 20, estado: "ok" });
  const planta = gerarPlanta([ativo("e1", "RC"), ativo("e2", "Piso 1")]);
  const pedido = (extra: Record<string, unknown> = {}) => ({ pedidoId: "p1", nome: "AVAC da copa", forma: "avac", modelo: null, nivel: 1, x: 2, z: 3, rot: 90 as const, ...extra });

  it("põe o pedido no piso do nível pedido, com as medidas da forma", () => {
    const [f] = fantasmasDoVisor([pedido()], planta);
    expect(f).toMatchObject({ pedidoId: "p1", nome: "AVAC da copa", piso: "n:1", x: 2, z: 3, rot: 90, forma: "avac", larg: 1.2, prof: 0.8, alt: 1 });
  });

  it("não desenha um pedido para um piso que não existe", () => {
    expect(fantasmasDoVisor([pedido({ nivel: 7 })], planta)).toEqual([]);
  });

  it("mantém a posição dentro da laje e desconta a origem", () => {
    const [f] = fantasmasDoVisor([pedido({ x: 9999, z: -50 })], planta);
    expect(f!.x).toBe(planta.largura);
    expect(f!.z).toBe(0);
    const [g] = fantasmasDoVisor([pedido({ x: 12, z: 8 })], { ...planta, largura: 40, profundidade: 40, origemX: 10, origemZ: 5 });
    expect([g!.x, g!.z]).toEqual([2, 3]);
  });

  it("uma forma desconhecida desenha-se como uma caixa", () => {
    expect(fantasmasDoVisor([pedido({ forma: "nave" })], planta)[0]!.forma).toBe("caixa");
  });
});

describe("tarefas entre duas leituras", () => {
  const t = (id: string): SitioTarefa => ({ tarefaId: id, piso: "n:0", x: 1, z: 2 });
  const NADA = new Set<string>();

  it("a primeira leitura nunca festeja", () => {
    const r = seguirTarefas(MEMORIA_VAZIA, [t("a")], new Set(["z"]), 0);
    expect(r.festejar).toEqual([]);
    expect(Object.keys(r.mem.emCurso)).toEqual(["a"]);
  });

  it("festeja uma vez quando a tarefa sai e aparece concluída", () => {
    const um = seguirTarefas(MEMORIA_VAZIA, [t("a"), t("b")], NADA, 0);
    const dois = seguirTarefas(um.mem, [t("b")], new Set(["a"]), 30_000);
    expect(dois.festejar).toEqual([t("a")]);
    const tres = seguirTarefas(dois.mem, [t("b")], new Set(["a"]), 60_000);
    expect(tres.festejar).toEqual([]);
  });

  it("espera pela leitura das concluídas quando ela chega depois", () => {
    const um = seguirTarefas(MEMORIA_VAZIA, [t("a")], NADA, 0);
    const dois = seguirTarefas(um.mem, [], NADA, 30_000);
    expect(dois.festejar).toEqual([]);
    expect(haTarefasASair(dois.mem)).toBe(true);
    const tres = seguirTarefas(dois.mem, [], new Set(["a"]), 45_000);
    expect(tres.festejar).toEqual([t("a")]);
    expect(haTarefasASair(tres.mem)).toBe(false);
  });

  it("uma tarefa cancelada (nunca aparece concluída) esquece-se sem festa", () => {
    const um = seguirTarefas(MEMORIA_VAZIA, [t("a")], NADA, 0);
    const dois = seguirTarefas(um.mem, [], NADA, 30_000);
    const tres = seguirTarefas(dois.mem, [], NADA, 30_000 + ESPERA_CONCLUSAO_MS + 1);
    expect(tres.festejar).toEqual([]);
    expect(haTarefasASair(tres.mem)).toBe(false);
    // se aparecer concluída mais tarde, já não festeja
    expect(seguirTarefas(tres.mem, [], new Set(["a"]), 999_999).festejar).toEqual([]);
  });

  it("uma tarefa que volta a estar em curso deixa de estar a sair", () => {
    const um = seguirTarefas(MEMORIA_VAZIA, [t("a")], NADA, 0);
    const dois = seguirTarefas(um.mem, [], NADA, 30_000);
    const tres = seguirTarefas(dois.mem, [t("a")], NADA, 60_000);
    expect(haTarefasASair(tres.mem)).toBe(false);
    expect(seguirTarefas(tres.mem, [t("a")], new Set(["a"]), 90_000).festejar).toEqual([]);
  });
});

describe("textos do cartão", () => {
  it("diz o estado por palavras", () => {
    expect(estadoEmPalavras(barra("verde"), "ok")).toEqual({ cor: "verde", texto: "Em dia" });
    expect(estadoEmPalavras(barra("amarelo"), "ok")?.cor).toBe("amarelo");
    expect(estadoEmPalavras(barra("vermelho", { valor: 0 }), "ok")).toEqual({ cor: "vermelho", texto: "Atrasado" });
    expect(estadoEmPalavras(barra("vermelho", { problema: true }), "ok")?.texto).toBe("Com problema por resolver");
    expect(estadoEmPalavras(barra("cinza"), "ok")).toEqual({ cor: "cinza", texto: "Sem rotina" });
  });

  it("o estado de alerta do ativo ganha, mesmo sem barra", () => {
    expect(estadoEmPalavras(null, "avaria")).toEqual({ cor: "vermelho", texto: "Com avaria" });
    expect(estadoEmPalavras(barra("verde"), "fora_servico")?.cor).toBe("vermelho");
  });

  it("sem barra e sem alerta não afirma nada", () => {
    expect(estadoEmPalavras(null, "ok")).toBeNull();
    expect(estadoEmPalavras(undefined, "ok")).toBeNull();
  });

  it("escreve as datas por extenso, curtas, no dia de Lisboa", () => {
    const agora = new Date("2026-12-18T12:00:00Z");
    expect(dataCurta(new Date("2026-12-03T10:00:00Z"), agora)).toBe("3 de dezembro");
    expect(dataCurta(new Date("2027-01-12T10:00:00Z"), agora)).toBe("12 de janeiro de 2027");
    // 23:30 UTC de 30 de junho já é 1 de julho em Lisboa (hora de verão)
    expect(dataCurta(new Date("2026-06-30T23:30:00Z"), agora)).toBe("1 de julho");
    expect(dataCurta(null, agora)).toBeNull();
    expect(dataCurta(new Date("nada"), agora)).toBeNull();
  });

  it("põe o cartão do lado contrário ao toque", () => {
    expect(ladoDoCartao(0.9)).toBe("esquerda");
    expect(ladoDoCartao(0.2)).toBe("direita");
    expect(ladoDoCartao(null)).toBe("direita");
    expect(ladoDoCartao(Number.NaN)).toBe("direita");
  });
});
