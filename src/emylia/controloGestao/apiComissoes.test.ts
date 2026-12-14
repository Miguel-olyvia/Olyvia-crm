import { describe, expect, it, vi } from "vitest";
import { criarApiComissoes, ErroComissoes, normalizarRegra, traduzirErro, type Rpc } from "./comissoes/apiComissoes";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn() } }));

// 14/12 · comissões (S3/S4): os nomes e argumentos das RPCs do servidor e a tradução dos erros para português.
const rpcCom = (resp: { data?: unknown; error?: { code?: string; message?: string } | null }) => {
  const chamadas: [string, Record<string, unknown>][] = [];
  const rpc: Rpc = (fn, args) => { chamadas.push([fn, args]); return Promise.resolve({ data: resp.data ?? null, error: resp.error ?? null }); };
  return { rpc, chamadas };
};
const FORM = {
  em_vigor_desde: "2027-01", base: "margem", margem: "proposta", modo: "unica", vencimento: "fecho", estorno: true,
  escaloes: [{ de: "0", ate: "20", taxa: "2,5" }, { de: "20", ate: "", taxa: "4" }],
  excecoes: [{ pessoa_id: "p1", escaloes: [{ de: "0", ate: "", taxa: "3" }] }], codigo_processamento_id: "", nota: "  ",
};

describe("apiComissoes · RPCs", () => {
  it("lerRegras → cg_comissao_regras_ler(p_org)", async () => {
    const { rpc, chamadas } = rpcCom({ data: { pode_gerir: true, versoes: [] } });
    const api = criarApiComissoes({ org: "o1", podeGerir: false, rpc });
    expect(await api.lerRegras()).toEqual({ pode_gerir: true, versoes: [] });
    expect(chamadas).toEqual([["cg_comissao_regras_ler", { p_org: "o1" }]]);
  });

  it("gravarRegra → cg_comissao_regras_gravar(p_org, p_regra) com a regra normalizada", async () => {
    const { rpc, chamadas } = rpcCom({ data: "uuid-1" });
    const api = criarApiComissoes({ org: "o1", podeGerir: true, rpc });
    expect(await api.gravarRegra(FORM)).toBe("uuid-1");
    expect(chamadas[0]?.[0]).toBe("cg_comissao_regras_gravar");
    expect(chamadas[0]?.[1]).toEqual({
      p_org: "o1",
      p_regra: {
        em_vigor_desde: "2027-01-01", base: "margem", margem: "proposta", modo: "unica", vencimento: "fecho", estorno: true,
        escaloes: [{ de: 0, ate: 20, taxa: 2.5 }, { de: 20, ate: null, taxa: 4 }],
        excecoes: [{ pessoa_id: "p1", escaloes: [{ de: 0, ate: null, taxa: 3 }] }],
        codigo_processamento_id: null, nota: null,
      },
    });
  });

  it("simular → cg_comissoes_simular(p_org, p_regra, p_exemplo)", async () => {
    const { rpc, chamadas } = rpcCom({ data: { erro: null, exemplo: null, meses: [] } });
    const api = criarApiComissoes({ org: "o1", podeGerir: true, rpc });
    await api.simular(FORM, { venda: 10000, margem_pct: 30 });
    expect(chamadas[0]?.[0]).toBe("cg_comissoes_simular");
    expect(chamadas[0]?.[1]).toMatchObject({ p_org: "o1", p_exemplo: { venda: 10000, margem_pct: 30 }, p_regra: { base: "margem" } });
  });

  it("lerMes → cg_ler_comissoes(p_org, p_mes) e fica em cache", async () => {
    const { rpc, chamadas } = rpcCom({ data: { mes: "2026-11", ver_valores: true, comerciais: [] } });
    const api = criarApiComissoes({ org: "o1", podeGerir: true, rpc });
    expect(api.emCache("2026-11")).toBeUndefined();
    await api.lerMes("2026-11");
    expect(chamadas).toEqual([["cg_ler_comissoes", { p_org: "o1", p_mes: "2026-11" }]]);
    expect(api.emCache("2026-11")).toMatchObject({ mes: "2026-11" });
  });

  it("sem a função na base (PGRST202) as leituras devolvem null; gravar recusa com texto claro", async () => {
    const { rpc } = rpcCom({ error: { code: "PGRST202", message: "Could not find the function" } });
    const api = criarApiComissoes({ org: "o1", podeGerir: true, rpc });
    expect(await api.lerMes("2026-11")).toBeNull();
    expect(await api.lerRegras()).toBeNull();
    await expect(api.gravarRegra(FORM)).rejects.toThrow("As comissões ainda não estão instaladas nesta base de dados.");
  });

  it("podeGerir aceita uma função (lida na altura)", () => {
    let pode = false;
    const api = criarApiComissoes({ org: "o1", podeGerir: () => pode, rpc: rpcCom({}).rpc });
    expect(api.podeGerir()).toBe(false);
    pode = true;
    expect(api.podeGerir()).toBe(true);
  });
});

describe("apiComissoes · tradução dos erros", () => {
  const casos: [{ code: string; message: string }, string][] = [
    [{ code: "42501", message: "Sem permissão para configurar as regras de comissão." }, "Não tens permissão para configurar as regras de comissão"],
    [{ code: "22023", message: "retroativa" }, "Não há versões retroativas"],
    [{ code: "22023", message: "versao_com_confirmadas" }, "Já há comissões confirmadas com esta versão"],
    [{ code: "22023", message: "progressivo_so_margem" }, "O modo progressivo só funciona com a base na margem."],
    [{ code: "22023", message: "real_so_fim_obra" }, "só vence no fim da obra"],
    [{ code: "22023", message: "escaloes:buraco:1" }, "Escalão 2: há um buraco"],
    [{ code: "22023", message: "escaloes:sobreposicao:2" }, "Escalão 3: sobrepõe-se ao anterior"],
    [{ code: "22023", message: "excecao:0:pessoa" }, "Exceção 1: escolhe a pessoa."],
    [{ code: "22023", message: "excecao:1:taxa:0" }, "Exceção 2 — Escalão 1: a taxa tem de estar entre 0 % e 100 %."],
    [{ code: "22023", message: "excecao_duplicada:1" }, "Exceção 2: essa pessoa já tem uma exceção."],
    [{ code: "22023", message: "codigo_outra_org" }, "O código de processamento não é desta empresa."],
    [{ code: "22023", message: "nota" }, "A nota tem no máximo 400 caracteres."],
    [{ code: "22023", message: "em_vigor_desde" }, "dia 1 de um mês"],
    [{ code: "22023", message: "mes_invalido" }, "O mês tem de ser AAAA-MM."],
    [{ code: "57014", message: "canceling statement due to statement timeout" }, "demorou demasiado"],
  ];
  it.each(casos)("%o", (erro, texto) => {
    const e = traduzirErro(erro);
    expect(e).toBeInstanceOf(ErroComissoes);
    expect(e.message).toContain(texto);
    expect(e.code).toBe(erro.code);
  });

  it("gravar com erro do servidor rejeita com o texto traduzido e o código", async () => {
    const api = criarApiComissoes({ org: "o1", podeGerir: true, rpc: rpcCom({ error: { code: "22023", message: "retroativa" } }).rpc });
    await expect(api.gravarRegra(FORM)).rejects.toMatchObject({ code: "22023", codigo: "retroativa", message: expect.stringContaining("retroativas") });
  });

  it("normalizarRegra: mês AAAA-MM → 1.º dia; vazio no «até» = sem limite; vírgula decimal; estorno por omissão", () => {
    const r = normalizarRegra({ em_vigor_desde: "2027-03", escaloes: [{ de: " 0 ", ate: "", taxa: "1,5" }] });
    expect(r).toMatchObject({ em_vigor_desde: "2027-03-01", base: "margem", margem: "proposta", modo: "unica", vencimento: "fecho", estorno: true,
      escaloes: [{ de: 0, ate: null, taxa: 1.5 }], excecoes: [], codigo_processamento_id: null, nota: null });
  });
});
