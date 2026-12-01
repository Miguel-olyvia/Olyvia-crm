// As avarias que os colaboradores reportam (evento «avaria» do histórico de um ativo, criado por rpc_patrimonio_avaria_reportar): como se lêem da resposta de rpc_ativo_ler.
// Só a data e a descrição; nunca quem reportou (a base grava o evento sem autor de propósito e o ecrã não o procura).
import { describe, expect, it } from "vitest";
import { avariaDia, avariasDaResposta } from "./avarias";
import { ativoLidoDaResposta } from "./tipos";

const avaria = (em: string, nota: string | null, extra: Record<string, unknown> = {}) => ({ tipo: "avaria", em, campos: [], nota, actor_nome: null, ...extra });

describe("avariasDaResposta", () => {
  it("devolve só os eventos «avaria», com a data e a descrição, do mais recente para o mais antigo", () => {
    const r = avariasDaResposta({
      eventos: [
        { tipo: "situacao", em: "2026-11-29T10:00:00+00:00", campos: [], nota: "Foi para reparação", actor_nome: "Rita" },
        avaria("2026-11-28T09:00:00+00:00", "O ecrã não liga"),
        avaria("2026-11-30T09:00:00+00:00", "Bateria a inchar"),
        { tipo: "criado", em: "2026-01-01T09:00:00+00:00", campos: [], nota: null, actor_nome: "Rita" },
      ],
    });
    expect(r).toEqual([
      { em: "2026-11-30T09:00:00+00:00", descricao: "Bateria a inchar" },
      { em: "2026-11-28T09:00:00+00:00", descricao: "O ecrã não liga" },
    ]);
  });

  it("ordena mesmo que a base venha fora de ordem, e desempata pela ordem em que vieram", () => {
    const r = avariasDaResposta({
      eventos: [avaria("2026-11-01T09:00:00+00:00", "A"), avaria("2026-11-05T09:00:00+00:00", "B"), avaria("2026-11-05T09:00:00+00:00", "C")],
    });
    expect(r?.map((x) => x.descricao)).toEqual(["B", "C", "A"]);
  });

  it("nunca guarda o nome de quem reportou nem outro campo do evento", () => {
    const r = avariasDaResposta({ eventos: [avaria("2026-11-30T09:00:00+00:00", "Não carrega", { actor_nome: "Ana Silva", actor: "u1", id: 7 })] });
    expect(r).toEqual([{ em: "2026-11-30T09:00:00+00:00", descricao: "Não carrega" }]);
    expect(JSON.stringify(r)).not.toContain("Ana");
  });

  it("quem não gere os ativos recebe a nota a nulo: sem descrição não há avaria para mostrar", () => {
    expect(avariasDaResposta({ eventos: [avaria("2026-11-30T09:00:00+00:00", null), avaria("2026-11-29T09:00:00+00:00", "")] })).toEqual([]);
  });

  it("deita fora o que não tem data legível ou tem o tipo mal escrito", () => {
    const r = avariasDaResposta({
      eventos: [
        avaria("", "sem data"), { tipo: "avaria", nota: "sem em" }, { tipo: "Avaria", em: "2026-11-30T09:00:00+00:00", nota: "tipo errado" },
        "lixo", null, avaria("2026-11-30T09:00:00+00:00", "esta fica"),
      ],
    });
    expect(r).toEqual([{ em: "2026-11-30T09:00:00+00:00", descricao: "esta fica" }]);
  });

  it("sem lista de eventos (base antiga ou resposta estranha) devolve null; com a lista vazia, uma lista vazia", () => {
    expect(avariasDaResposta({})).toBeNull();
    expect(avariasDaResposta(null)).toBeNull();
    expect(avariasDaResposta({ eventos: "x" })).toBeNull();
    expect(avariasDaResposta({ eventos: [] })).toEqual([]);
  });
});

describe("avariaDia", () => {
  it("mostra o dia em Lisboa (DD/MM/AAAA), não o dia UTC", () => {
    expect(avariaDia("2026-11-30T09:00:00+00:00")).toBe("30/11/2026");
    // Verão: 23:30 UTC já é o dia seguinte em Lisboa.
    expect(avariaDia("2026-06-30T23:30:00+00:00")).toBe("01/07/2026");
    // Inverno: 23:30 UTC é ainda o mesmo dia.
    expect(avariaDia("2026-12-31T23:30:00+00:00")).toBe("31/12/2026");
  });

  it("uma data ilegível devolve o texto como veio, sem rebentar", () => {
    expect(avariaDia("ontem")).toBe("ontem");
  });
});

describe("ativoLidoDaResposta", () => {
  it("traz as avarias da leitura completa (e nada nas respostas que não as têm)", () => {
    const base = { id: "a1", grupo: "pessoa", tipo: "portatil", nome: "Portátil", forma_aquisicao: "comprado", data_compra: "2026-01-10", valor_compra: 900, vida_meses: 36 };
    expect(ativoLidoDaResposta({ ...base, eventos: [avaria("2026-11-30T09:00:00+00:00", "Ecrã partido")] })?.avarias).toEqual([{ em: "2026-11-30T09:00:00+00:00", descricao: "Ecrã partido" }]);
    expect(ativoLidoDaResposta(base)?.avarias).toBeNull();
  });
});
