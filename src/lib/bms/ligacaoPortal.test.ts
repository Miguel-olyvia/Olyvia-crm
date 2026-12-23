import { afterEach, describe, expect, it, vi } from "vitest";
import { Portal, dbBms, desligarPortal, ligarPortal, orgDoPortal, type Resposta } from "./ligacaoPortal";

const DADOS = {
  org: "o1", cliente_id: "c1", ate: "2027-12-22", empresa: "BMG", percursos: [{ id: "p1" }], negocios: [], contratos: [], rotinas: [], avaliacoes: [], alteracoes: [], faturas: [],
  clientes: [{ id: "c1", organization_id: "o1", deleted_at: null }],
  edificios: [{ id: "e1", nome: "Torre" }, { id: "e2", nome: "Ágora" }],
  ativos: [{ id: "a1", edificio_id: "e1", piso: null, n: 2 }, { id: "a2", edificio_id: "e1", piso: "1", n: 10 }, { id: "a3", edificio_id: "e2", piso: "2", n: null }],
  pedidos: [{ id: "x", tipo: "avaria", created_at: "2025-01-01T00:00:00+00:00" }, { id: "y", tipo: "servico_pontual", created_at: "2026-12-01T10:00:00+00:00" }, { id: "z", tipo: "servico_pontual", created_at: "2025-01-01T00:00:00Z" }],
  tarefas: [{ id: "t1", inicio_previsto: "2026-12-22T09:00:00+00:00" }],
};
const montar = (resposta: (n: string, a: Record<string, unknown>) => Resposta = (n) => (n === "bmg_beta_portal_ver" ? { data: DADOS, error: null } : { data: { id: "novo" }, error: null })) => {
  const rpc = vi.fn(async (n: string, a: Record<string, unknown>) => resposta(n, a));
  let agora = 0;
  return { rpc, p: new Portal("cod", rpc, () => agora), passa: (ms: number) => { agora += ms; } };
};
const ids = async (q: PromiseLike<Resposta>) => (await q).data.map((l: { id: string }) => l.id);

describe("o portal pela ligação: ler", () => {
  it("filtra, ordena e pagina como a base", async () => {
    const { p } = montar();
    expect(await ids(p.from("bmg_beta_ativos").select().eq("edificio_id", "e1").is("deleted_at", null))).toEqual(["a1", "a2"]);
    expect(await ids(p.from("bmg_beta_ativos").select().order("piso", { nullsFirst: true }))).toEqual(["a1", "a2", "a3"]);
    expect(await ids(p.from("bmg_beta_ativos").select().order("n", { ascending: false }))).toEqual(["a3", "a2", "a1"]); // nulos primeiro ao descer
    expect(await ids(p.from("bmg_beta_ativos").select().order("id").range(1, 1))).toEqual(["a2"]);
    expect(await ids(p.from("bmg_beta_ativos").select().in("id", ["a1", "a3"]).neq("id", "a1"))).toEqual(["a3"]);
    expect(await ids(p.from("bmg_beta_ativos").select().not("piso", "is", null))).toEqual(["a2", "a3"]);
    expect(await ids(p.from("bmg_beta_edificios").select().order("nome"))).toEqual(["e2", "e1"]);
  });
  it("compara instantes escritos de maneiras diferentes", async () => {
    const { p } = montar();
    expect(await ids(p.from("bmg_beta_tarefas").select().gte("inicio_previsto", "2026-12-22T09:00:00.000Z").lt("inicio_previsto", "2026-12-22T09:00:00.001Z"))).toEqual(["t1"]);
  });
  it("percebe o «ou» que a Saúde usa", async () => {
    const { p } = montar();
    expect(await ids(p.from("bmg_beta_pedidos").select().or('tipo.eq.avaria,created_at.gte."2026-06-01T00:00:00.000Z"').order("id"))).toEqual(["x", "y"]);
    expect(() => p.from("bmg_beta_pedidos").or("titulo.ilike.*a*")).toThrow();
  });
  it("mostra como se paga, e «Já paguei» leva o código da ligação e volta a ler", async () => {
    const { p, rpc } = montar((n) => ({ data: n === "bmg_beta_portal_ver" ? { ...DADOS, como_pagar: "Transferência" } : null, error: null }));
    expect((await p.from("bmg_beta_definicoes").select("como_pagar").eq("organization_id", "o1").maybeSingle()).data).toEqual({ como_pagar: "Transferência" });
    expect((await p.chamar("bmg_beta_fatura_avisar", { p_fatura: "f1", p_codigo: "outro" })).error).toBeNull();
    expect(rpc).toHaveBeenLastCalledWith("bmg_beta_fatura_avisar", { p_fatura: "f1", p_codigo: "cod" });
    await p.from("bmg_beta_ativos").select();
    expect(rpc).toHaveBeenCalledTimes(3);
  });
  it("maybeSingle e single", async () => {
    const { p } = montar();
    expect((await p.from("bmg_beta_edificios").select().eq("id", "e1").maybeSingle()).data).toMatchObject({ nome: "Torre" });
    expect(await p.from("bmg_beta_edificios").select().eq("id", "nada").maybeSingle()).toEqual({ data: null, error: null });
    expect((await p.from("bmg_beta_edificios").select().eq("id", "nada").single()).error?.code).toBe("PGRST116");
  });
  it("vários pedidos ao mesmo tempo leem uma vez; passado um minuto lê-se outra vez", async () => {
    const { p, rpc, passa } = montar();
    await Promise.all([p.from("bmg_beta_ativos").select(), p.from("bmg_beta_edificios").select(), p.chamar("bmg_beta_percursos")]);
    expect(rpc).toHaveBeenCalledTimes(1);
    passa(61_000);
    await p.from("bmg_beta_ativos").select();
    expect(rpc).toHaveBeenCalledTimes(2);
  });
  it("uma leitura que falhou não fica guardada e o erro passa para quem pediu", async () => {
    let falha = true;
    const { p } = montar(() => (falha ? { data: null, error: { code: "42501", message: "BMS401: a ligação já não está ativa." } } : { data: DADOS, error: null }));
    expect((await p.from("bmg_beta_ativos").select()).error?.code).toBe("42501");
    falha = false;
    expect((await p.from("bmg_beta_ativos").select()).data).toHaveLength(3);
  });
  it("o que não é do cliente dá erro, não uma lista vazia", async () => {
    const { p } = montar();
    expect((await p.from("bmg_beta_definicoes").select()).error).not.toBeNull();
    expect((await p.chamar("bmg_beta_tecnicos")).error).not.toBeNull();
  });
});

describe("o portal pela ligação: agir", () => {
  it("cada escrita vai pela ação certa, com o código", async () => {
    const { p, rpc } = montar();
    await p.from("bmg_beta_pedidos").insert({ titulo: "Lâmpada" }).select().single();
    expect(rpc).toHaveBeenLastCalledWith("bmg_beta_portal_agir", { p_codigo: "cod", p_acao: "pedido", p_dados: { titulo: "Lâmpada" } });
    await p.from("bmg_beta_pedidos").update({ estado: "aceite", destino: "fatura" }).eq("id", "x").eq("valor_proposto", 80).select().maybeSingle();
    expect(rpc).toHaveBeenLastCalledWith("bmg_beta_portal_agir", { p_codigo: "cod", p_acao: "responder", p_dados: { pedido_id: "x", aceitar: true, destino: "fatura", motivo: undefined, valor: 80 } });
    await p.from("bmg_beta_plantas").update({ dados: { v: 1 } }).eq("edificio_id", "e1").eq("versao", 3).select().maybeSingle();
    expect(rpc).toHaveBeenLastCalledWith("bmg_beta_portal_agir", { p_codigo: "cod", p_acao: "planta", p_dados: { edificio_id: "e1", versao: 3, dados: { v: 1 } } });
    await p.from("bmg_beta_ativos").update({ pos_x: 1, pos_z: 2 }).eq("id", "a1").select().single();
    expect(rpc).toHaveBeenLastCalledWith("bmg_beta_portal_agir", { p_codigo: "cod", p_acao: "mover", p_dados: { ativo_id: "a1", x: 1, z: 2 } });
  });
  it("depois de agir lê-se tudo outra vez", async () => {
    const { p, rpc } = montar();
    await p.ler(); await p.from("bmg_beta_pedidos").insert({}).select(); await p.ler();
    expect(rpc.mock.calls.filter((c) => c[0] === "bmg_beta_portal_ver")).toHaveLength(2);
  });
  it("o que o cliente não pode mudar nem chega à base", async () => {
    const { p, rpc } = montar();
    for (const q of [p.from("bmg_beta_ativos").update({ nome: "x" }).eq("id", "a1"), p.from("bmg_beta_ativos").delete().eq("id", "a1"), p.from("bmg_beta_contratos").update({ estado: "ativo" }).eq("id", "k"), p.from("bmg_beta_pedidos").update({ estado: "recebido" }).eq("id", "x")])
      expect((await q).error).not.toBeNull();
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("qual está ligado", () => {
  const { p } = montar();
  afterEach(() => desligarPortal(p));
  it("com o portal aberto os ecrãs leem por ele; um portal antigo não desliga o novo", async () => {
    expect(orgDoPortal()).toBeNull();
    ligarPortal(p, "o1");
    expect(orgDoPortal()).toBe("o1");
    expect((await dbBms.from("bmg_beta_edificios").select("*")).data).toHaveLength(2);
    desligarPortal(montar().p);
    expect(orgDoPortal()).toBe("o1");
  });
});
