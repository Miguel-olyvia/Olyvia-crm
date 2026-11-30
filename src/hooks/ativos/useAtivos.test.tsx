// A lista de ativos (`rpc_ativos_listar`) e as escritas. Cliente tolerante: RPC por aplicar = «indisponivel», sem permissão = «recusado»,
// um defeito = «erro» (e só esse vai para o registo de erros); o ecrã só recebe texto traduzido.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const m = vi.hoisted(() => ({ rpc: vi.fn(), captura: vi.fn(), semOrganizacao: false }));
vi.mock("@/lib/hr/hrDb", () => ({ hrRpc: (...a: unknown[]) => m.rpc(...a) }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: m.semOrganizacao ? null : { id: "org-1" } }) }));
vi.mock("@/lib/observability/captureFlowError", () => ({ captureFlowError: (...a: unknown[]) => m.captura(...a) }));
vi.mock("@/utils/friendlyError", () => ({ getLocalizedFallback: (k: string) => `T:${k}` }));

import { useAtivos } from "./useAtivos";
import { useAtivoMutacoes } from "./useAtivoMutacoes";
import { useAtivosOpcoes } from "./useAtivosOpcoes";

const cliente = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
const envolver = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente()}>{children}</QueryClientProvider>;

const ATIVO = {
  id: "a1", grupo: "estrutura", tipo: "mobiliario", nome: "Mesa", codigo: null, num_serie: null, cat_equipamento_id: null, data_compra: "2026-01-15",
  valor_compra: 1200, valor_residual: 0, vida_meses: 12, manutencao_ano: 0, centro_custo_id: null, localizacao: "Armazém", notas: null, estado: "ativo",
  desativado_em: null, desativado_motivo: null, desativado_nota: null, ligado: false,
};
const LISTA = {
  servico: [{ ...ATIVO, id: "s1", grupo: "servico", tipo: null, nome: "Berbequim 1", cat_equipamento_id: "c1", vida_meses: null, cat_equipamento: { id: "c1", nome: "Berbequim", vida_anos: 5, vida_horas: null, uso_ano_horas: null } }],
  estrutura: [ATIVO],
  pessoa: {
    ativos: [
      { ...ATIVO, id: "p1", grupo: "pessoa", tipo: "portatil", nome: "Portátil 1", ligado: true, atribuicao: { pessoa_equipamento_id: "pe1", pessoa_nome: "Ana Silva", entrega: "2026-02-01" } },
      { ...ATIVO, id: "p2", grupo: "pessoa", tipo: "telemovel", nome: "Telemóvel 1", atribuicao: null },
    ],
    rh_oculto: false,
  },
  centros_custo: [{ id: "cc1", nome: "Obras" }],
  pode_ver_armazens: true,
  truncado: false,
};

beforeEach(() => {
  m.rpc.mockReset();
  m.captura.mockReset();
  m.semOrganizacao = false;
});

describe("useAtivos: ler", () => {
  it("chama rpc_ativos_listar com a organização e separa os três grupos", async () => {
    m.rpc.mockResolvedValue({ data: LISTA, error: null });
    const { result } = renderHook(() => useAtivos({ incluirDesativados: false }), { wrapper: envolver });
    expect(result.current.estado).toBe("a_carregar");
    await waitFor(() => expect(result.current.estado).toBe("ok"));
    expect(m.rpc).toHaveBeenCalledWith("rpc_ativos_listar", { p_organization_id: "org-1", p_incluir_desativados: false });
    const d = result.current.dados!;
    expect(d.servico.map((a) => a.nome)).toEqual(["Berbequim 1"]);
    expect(d.servico[0].catEquipamento).toMatchObject({ id: "c1", nome: "Berbequim", vidaAnos: 5 });
    expect(d.estrutura.map((a) => a.nome)).toEqual(["Mesa"]);
    expect(d.pessoa.map((a) => a.nome)).toEqual(["Portátil 1", "Telemóvel 1"]);
    expect(d.pessoa[0].atribuicao).toEqual({ pessoaEquipamentoId: "pe1", pessoaNome: "Ana Silva", entrega: "2026-02-01" });
    expect(d.pessoa[1].atribuicao).toBeNull();
    expect(d.rhOculto).toBe(false);
    expect(d.podeVerArmazens).toBe(true);
    expect(d.centrosCusto).toEqual([{ id: "cc1", nome: "Obras" }]);
  });

  it("sem as chaves da A1 (forma, renda, ocupações, armazém) um ativo é comprado, sem ocupações e sem armazém", async () => {
    m.rpc.mockResolvedValue({ data: LISTA, error: null });
    const { result } = renderHook(() => useAtivos({}), { wrapper: envolver });
    await waitFor(() => expect(result.current.estado).toBe("ok"));
    expect(result.current.dados!.estrutura[0]).toMatchObject({ forma: "comprado", rendaMensal: null, inicioAluguer: null, fimAluguer: null, vidaOrigem: null, armazem: null, armazemLigado: false, ocupacoes: [] });
  });

  it("lê um alugado (renda e datas, sem compra), as ocupações com conta_desde e o armazém ligado", async () => {
    const alugado = {
      ...ATIVO, id: "r1", grupo: "pessoa", tipo: "viatura", nome: "Carrinha", data_compra: null, valor_compra: null, vida_meses: null,
      forma_aquisicao: "alugado", renda_mensal: "450.00", inicio_aluguer: "2026-01-01", fim_aluguer: null, armazem_ligado: false, ligado: true,
      ocupacoes: [
        { pessoa_equipamento_id: "o1", pessoa_id: "p1", entrega: "2026-01-01", devolucao: "2026-08-31", conta_desde: "2026-01-01" },
        { pessoa_equipamento_id: "o2", pessoa_id: null, entrega: "2026-08-31", devolucao: null, conta_desde: "2026-09-01" },
        { pessoa_equipamento_id: "", entrega: "2026-08-31" },
      ],
    };
    const armazem = {
      ...ATIVO, id: "w1", tipo: "instalacoes", nome: "Armazém Porto", forma_aquisicao: "alugado", data_compra: null, valor_compra: null, vida_meses: null,
      renda_mensal: 900, inicio_aluguer: "2025-01-01", fim_aluguer: "2030-12-31", armazem_ligado: true, warehouse_id: "wh1", warehouse_nome: "Porto", warehouse_apagado: false,
    };
    m.rpc.mockResolvedValue({ data: { ...LISTA, estrutura: [armazem], pessoa: { ...LISTA.pessoa, ativos: [alugado] } }, error: null });
    const { result } = renderHook(() => useAtivos({}), { wrapper: envolver });
    await waitFor(() => expect(result.current.estado).toBe("ok"));
    const d = result.current.dados!;
    expect(d.pessoa[0]).toMatchObject({ forma: "alugado", dataCompra: null, valorCompra: null, rendaMensal: 450, inicioAluguer: "2026-01-01", fimAluguer: null });
    expect(d.pessoa[0].ocupacoes).toEqual([
      { pessoaEquipamentoId: "o1", pessoaId: "p1", pessoaNome: null, estado: null, entrega: "2026-01-01", devolucao: "2026-08-31", contaDesde: "2026-01-01" },
      { pessoaEquipamentoId: "o2", pessoaId: null, pessoaNome: null, estado: null, entrega: "2026-08-31", devolucao: null, contaDesde: "2026-09-01" },
    ]);
    expect(d.estrutura[0]).toMatchObject({ forma: "alugado", rendaMensal: 900, fimAluguer: "2030-12-31", armazemLigado: true, armazem: { id: "wh1", nome: "Porto", apagado: false } });
  });

  it("um alugado sem início, ou um comprado sem data de compra, não tem conta legível e fica de fora", async () => {
    const semInicio = { ...ATIVO, id: "x1", forma_aquisicao: "alugado", renda_mensal: 10, data_compra: null, valor_compra: null, inicio_aluguer: null };
    const semData = { ...ATIVO, id: "x2", data_compra: null };
    m.rpc.mockResolvedValue({ data: { ...LISTA, estrutura: [semInicio, semData, ATIVO] }, error: null });
    const { result } = renderHook(() => useAtivos({}), { wrapper: envolver });
    await waitFor(() => expect(result.current.estado).toBe("ok"));
    expect(result.current.dados!.estrutura.map((a) => a.id)).toEqual(["a1"]);
  });

  it("a chave inclui o interruptor dos desativados: mudá-lo volta a pedir a lista", async () => {
    m.rpc.mockResolvedValue({ data: LISTA, error: null });
    const { result, rerender } = renderHook(({ inc }: { inc: boolean }) => useAtivos({ incluirDesativados: inc }), { wrapper: envolver, initialProps: { inc: false } });
    await waitFor(() => expect(result.current.estado).toBe("ok"));
    rerender({ inc: true });
    await waitFor(() => expect(m.rpc).toHaveBeenCalledWith("rpc_ativos_listar", { p_organization_id: "org-1", p_incluir_desativados: true }));
    expect(m.rpc).toHaveBeenCalledTimes(2);
  });

  it("lê a chave `ligado` (vem mesmo sem permissão do RH); ausente conta como não ligado", async () => {
    m.rpc.mockResolvedValue({ data: LISTA, error: null });
    const { result } = renderHook(() => useAtivos({}), { wrapper: envolver });
    await waitFor(() => expect(result.current.estado).toBe("ok"));
    expect(result.current.dados!.pessoa.map((a) => a.ligado)).toEqual([true, false]);
    expect(result.current.dados!.estrutura[0].ligado).toBe(false);
  });

  it("mudar o filtro (a chave) NÃO deita fora a lista: mantém os dados anteriores enquanto pede os novos", async () => {
    let resolver: (v: unknown) => void = () => {};
    m.rpc.mockResolvedValueOnce({ data: LISTA, error: null });
    const { result, rerender } = renderHook(({ inc }: { inc: boolean }) => useAtivos({ incluirDesativados: inc }), { wrapper: envolver, initialProps: { inc: false } });
    await waitFor(() => expect(result.current.estado).toBe("ok"));
    m.rpc.mockReturnValueOnce(new Promise((r) => { resolver = r; }));
    rerender({ inc: true });
    await waitFor(() => expect(m.rpc).toHaveBeenCalledTimes(2));
    expect(result.current.estado).toBe("ok");
    expect(result.current.dados).not.toBeNull();
    expect(result.current.dados!.estrutura).toHaveLength(1);
    expect(result.current.aAtualizar).toBe(true);
    resolver({ data: { ...LISTA, estrutura: [] }, error: null });
    await waitFor(() => expect(result.current.aAtualizar).toBe(false));
    expect(result.current.dados!.estrutura).toHaveLength(0);
  });

  it("uma releitura que falha com dados já na mão mantém os dados e traz a mensagem (não desmonta o ecrã)", async () => {
    m.rpc.mockResolvedValueOnce({ data: LISTA, error: null });
    const { result } = renderHook(() => useAtivos({}), { wrapper: envolver });
    await waitFor(() => expect(result.current.estado).toBe("ok"));
    m.rpc.mockResolvedValueOnce({ data: null, error: { code: "XX000", message: "boom" } });
    await act(async () => { result.current.refazer(); });
    await waitFor(() => expect(result.current.mensagem).toBe("T:ativos.erroLer"));
    expect(result.current.estado).toBe("ok");
    expect(result.current.dados).not.toBeNull();
  });

  it("rh_oculto: sem nomes (a base manda null) e o ecrã sabe porquê", async () => {
    m.rpc.mockResolvedValue({ data: { ...LISTA, pessoa: { ativos: [{ ...LISTA.pessoa.ativos[0], atribuicao: null }], rh_oculto: true } }, error: null });
    const { result } = renderHook(() => useAtivos({}), { wrapper: envolver });
    await waitFor(() => expect(result.current.estado).toBe("ok"));
    expect(result.current.dados!.rhOculto).toBe(true);
    expect(result.current.dados!.pessoa[0].atribuicao).toBeNull();
  });

  it("uma resposta sem chaves vira listas vazias (nunca rebenta)", async () => {
    m.rpc.mockResolvedValue({ data: {}, error: null });
    const { result } = renderHook(() => useAtivos({}), { wrapper: envolver });
    await waitFor(() => expect(result.current.estado).toBe("ok"));
    expect(result.current.dados).toMatchObject({ servico: [], estrutura: [], pessoa: [], rhOculto: false, truncado: false });
  });

  it.each([
    [{ code: "PGRST202", message: "Could not find the function public.rpc_ativos_listar" }],
    [{ code: "42883", message: "function does not exist" }],
  ])("RPC por aplicar (%j): «indisponivel», sem ir para o registo de erros", async (erro) => {
    m.rpc.mockResolvedValue({ data: null, error: erro });
    const { result } = renderHook(() => useAtivos({}), { wrapper: envolver });
    await waitFor(() => expect(result.current.estado).toBe("indisponivel"));
    expect(result.current.dados).toBeNull();
    expect(m.captura).not.toHaveBeenCalled();
  });

  it("42501: «recusado», com a mensagem traduzida e sem registo de erro", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "insufficient_privilege" } });
    const { result } = renderHook(() => useAtivos({}), { wrapper: envolver });
    await waitFor(() => expect(result.current.estado).toBe("recusado"));
    expect(result.current.mensagem).toBe("T:ativos.erro.verSemPermissao");
    expect(m.captura).not.toHaveBeenCalled();
  });

  it("um defeito é «erro», com texto traduzido, e vai para o registo", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom interno" } });
    const { result } = renderHook(() => useAtivos({}), { wrapper: envolver });
    await waitFor(() => expect(result.current.estado).toBe("erro"));
    expect(result.current.mensagem).toBe("T:ativos.erroLer");
    expect(result.current.mensagem).not.toContain("boom");
    expect(m.captura).toHaveBeenCalledTimes(1);
  });

  it("desligado (enabled false) ou sem organização não chama a base", () => {
    renderHook(() => useAtivos({ enabled: false }), { wrapper: envolver });
    m.semOrganizacao = true;
    const { result } = renderHook(() => useAtivos({}), { wrapper: envolver });
    expect(m.rpc).not.toHaveBeenCalled();
    expect(result.current.semOrganizacao).toBe(true);
  });
});

describe("useAtivoMutacoes", () => {
  const CAMPOS = { p_nome: "Mesa", p_tipo: "mobiliario" };

  it("criar: rpc_ativo_criar com a organização e o grupo; devolve o id", async () => {
    m.rpc.mockResolvedValue({ data: { id: "novo" }, error: null });
    const { result } = renderHook(() => useAtivoMutacoes(), { wrapper: envolver });
    let r: unknown;
    await act(async () => { r = await result.current.criar("estrutura", CAMPOS); });
    expect(m.rpc).toHaveBeenCalledWith("rpc_ativo_criar", { p_organization_id: "org-1", p_grupo: "estrutura", ...CAMPOS });
    expect(r).toEqual({ ok: true, id: "novo" });
  });

  it("alterar: rpc_ativo_alterar com id e organização, sem o grupo (é imutável), e com p_campos_novos para a base escrever a forma, a renda, as datas, a origem da vida e o armazém", async () => {
    m.rpc.mockResolvedValue({ data: { id: "a1" }, error: null });
    const { result } = renderHook(() => useAtivoMutacoes(), { wrapper: envolver });
    await act(async () => { await result.current.alterar("a1", CAMPOS); });
    const [fn, args] = m.rpc.mock.calls[0];
    expect(fn).toBe("rpc_ativo_alterar");
    expect(args).toEqual({ p_id: "a1", p_organization_id: "org-1", p_campos_novos: true, ...CAMPOS });
    expect(args).not.toHaveProperty("p_grupo");
  });

  it("desativar e reativar chamam as RPCs do desenho com os nomes exatos", async () => {
    m.rpc.mockResolvedValue({ data: {}, error: null });
    const { result } = renderHook(() => useAtivoMutacoes(), { wrapper: envolver });
    await act(async () => {
      await result.current.desativar("a1", { data: "2026-05-01", motivo: "vendido", nota: null });
      await result.current.reativar("a1");
    });
    expect(m.rpc.mock.calls).toEqual([
      ["rpc_ativo_desativar", { p_id: "a1", p_organization_id: "org-1", p_data: "2026-05-01", p_motivo: "vendido", p_nota: null }],
      ["rpc_ativo_reativar", { p_id: "a1", p_organization_id: "org-1" }],
    ]);
  });

  it("Ligar e Desligar saíram: a base já só responde ATV25, por isso o hook nem os oferece", () => {
    const { result } = renderHook(() => useAtivoMutacoes(), { wrapper: envolver });
    expect(result.current).not.toHaveProperty("ligarPessoa");
    expect(result.current).not.toHaveProperty("desligarPessoa");
  });

  it("reativar: o `aviso` da base (a quota ou a renda voltam a contar nos meses passados) passa para o ecrã", async () => {
    m.rpc.mockResolvedValue({ data: { id: "a1", estado: "ativo", alterado: true, aviso: "Reativar apagou a data de desativação." }, error: null });
    const { result } = renderHook(() => useAtivoMutacoes(), { wrapper: envolver });
    let r: unknown;
    await act(async () => { r = await result.current.reativar("a1"); });
    expect(r).toEqual({ ok: true, id: "a1", aviso: true });
  });

  it("reativar um ativo que já estava ativo não traz aviso", async () => {
    m.rpc.mockResolvedValue({ data: { id: "a1", estado: "ativo", alterado: false }, error: null });
    const { result } = renderHook(() => useAtivoMutacoes(), { wrapper: envolver });
    let r: unknown;
    await act(async () => { r = await result.current.reativar("a1"); });
    expect(r).toEqual({ ok: true, id: "a1" });
  });

  it("ATV30 (o armazém já tem outro ativo vivo) volta traduzido e junto do campo do armazém", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "ATV30", details: "Este armazém já tem outro ativo ativo." } });
    const { result } = renderHook(() => useAtivoMutacoes(), { wrapper: envolver });
    let r: unknown;
    await act(async () => { r = await result.current.reativar("a1"); });
    expect(r).toMatchObject({ ok: false, codigo: "ATV30", mensagem: "T:ativos.erro.ATV30" });
    expect(m.captura).not.toHaveBeenCalled();
  });

  it.each([
    ["ATV05", "T:ativos.erro.ATV05"], ["ATV09", "T:ativos.erro.ATV09"], ["ATV12", "T:ativos.erro.ATV12"], ["ATV17", "T:ativos.erro.ATV17"], ["ATV18", "T:ativos.erro.ATV18"],
  ])("a regra %s volta com o código e o texto traduzido (nunca o código em bruto)", async (codigo, texto) => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: codigo } });
    const { result } = renderHook(() => useAtivoMutacoes(), { wrapper: envolver });
    let r: unknown;
    await act(async () => { r = await result.current.criar("servico", CAMPOS); });
    expect(r).toMatchObject({ ok: false, codigo, mensagem: texto });
    expect(m.captura).not.toHaveBeenCalled();
  });

  it("ATV18, ATV16 e ATV03 mostram o DETAIL pt-PT da base (diz porquê); os outros códigos, o texto do ecrã", async () => {
    const { result } = renderHook(() => useAtivoMutacoes(), { wrapper: envolver });
    const chamar = async (message: string, details: string) => {
      m.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message, details } });
      let r: unknown;
      await act(async () => { r = await result.current.reativar("a1"); });
      return r;
    };
    expect(await chamar("ATV18", "Esta atribuição já foi devolvida.")).toMatchObject({ codigo: "ATV18", mensagem: "Esta atribuição já foi devolvida." });
    expect(await chamar("ATV16", "Indique a data e o motivo da desativação.")).toMatchObject({ mensagem: "Indique a data e o motivo da desativação." });
    expect(await chamar("ATV12", "Já existe um ativo com este código.")).toMatchObject({ mensagem: "T:ativos.erro.ATV12" });
    expect(await chamar("ATV18", "")).toMatchObject({ mensagem: "T:ativos.erro.ATV18" });
  });

  it("ATV03 diz o campo pelo DETAIL (código, série, localização, notas; senão o nome)", async () => {
    const { result } = renderHook(() => useAtivoMutacoes(), { wrapper: envolver });
    const chamar = async (details: string) => {
      m.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "ATV03", details } });
      let r: unknown;
      await act(async () => { r = await result.current.criar("servico", CAMPOS); });
      return r;
    };
    expect(await chamar("O código tem no máximo 40 caracteres.")).toMatchObject({ campo: "codigo", mensagem: "O código tem no máximo 40 caracteres." });
    expect(await chamar("O número de série tem no máximo 80 caracteres.")).toMatchObject({ campo: "numSerie" });
    expect(await chamar("A localização tem no máximo 120 caracteres.")).toMatchObject({ campo: "localizacao" });
    expect(await chamar("As notas têm no máximo 1000 caracteres.")).toMatchObject({ campo: "notas" });
    expect(await chamar("O nome é obrigatório e tem no máximo 120 caracteres.")).toMatchObject({ campo: "nome" });
  });

  it.each(["ATV14", "ATV15", "ATV17", "ATV18"])("%s (a lista mudou entretanto): a lista refaz-se sozinha", async (codigo) => {
    m.rpc.mockImplementation(async (fn: string) => (fn === "rpc_ativos_listar" ? { data: LISTA, error: null } : { data: null, error: { code: "P0001", message: codigo } }));
    const qc = cliente();
    const w = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    const lista = renderHook(() => useAtivos({}), { wrapper: w });
    await waitFor(() => expect(lista.result.current.estado).toBe("ok"));
    const mut = renderHook(() => useAtivoMutacoes(), { wrapper: w });
    await act(async () => { await mut.result.current.reativar("a1"); });
    await waitFor(() => expect(m.rpc.mock.calls.filter((c) => c[0] === "rpc_ativos_listar")).toHaveLength(2));
  });

  it("um erro de regra que não é de concorrência (ATV12) não refaz a lista", async () => {
    m.rpc.mockImplementation(async (fn: string) => (fn === "rpc_ativos_listar" ? { data: LISTA, error: null } : { data: null, error: { code: "P0001", message: "ATV12" } }));
    const qc = cliente();
    const w = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    const lista = renderHook(() => useAtivos({}), { wrapper: w });
    await waitFor(() => expect(lista.result.current.estado).toBe("ok"));
    const mut = renderHook(() => useAtivoMutacoes(), { wrapper: w });
    await act(async () => { await mut.result.current.criar("estrutura", CAMPOS); });
    expect(m.rpc.mock.calls.filter((c) => c[0] === "rpc_ativos_listar")).toHaveLength(1);
  });

  it("42501 é «sem permissão»; PGRST202 é «indisponível»; o resto é genérico e vai para o registo", async () => {
    const { result } = renderHook(() => useAtivoMutacoes(), { wrapper: envolver });
    const chamar = async (erro: unknown) => {
      m.rpc.mockResolvedValue({ data: null, error: erro });
      let r: unknown;
      await act(async () => { r = await result.current.reativar("a1"); });
      return r;
    };
    expect(await chamar({ code: "42501", message: "x" })).toMatchObject({ ok: false, mensagem: "T:ativos.erro.semPermissao" });
    expect(await chamar({ code: "PGRST202", message: "x" })).toMatchObject({ ok: false, mensagem: "T:ativos.erro.indisponivel" });
    expect(m.captura).not.toHaveBeenCalled();
    expect(await chamar({ code: "XX000", message: "boom" })).toMatchObject({ ok: false, mensagem: "T:ativos.erro.generico" });
    expect(m.captura).toHaveBeenCalledTimes(1);
  });

  it("uma exceção na chamada (rede) também é um resultado, não rebenta", async () => {
    m.rpc.mockRejectedValue(new Error("rede"));
    const { result } = renderHook(() => useAtivoMutacoes(), { wrapper: envolver });
    let r: unknown;
    await act(async () => { r = await result.current.reativar("a1"); });
    expect(r).toMatchObject({ ok: false, mensagem: "T:ativos.erro.generico" });
  });

  it("sem organização não chama a base", async () => {
    m.semOrganizacao = true;
    const { result } = renderHook(() => useAtivoMutacoes(), { wrapper: envolver });
    let r: unknown;
    await act(async () => { r = await result.current.reativar("a1"); });
    expect(r).toEqual({ ok: false, codigo: null, mensagem: "T:ativos.erro.semOrganizacao" });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("depois de escrever, a lista refaz-se (invalida «ativos»)", async () => {
    m.rpc.mockImplementation(async (fn: string) => (fn === "rpc_ativos_listar" ? { data: LISTA, error: null } : { data: { id: "x" }, error: null }));
    const qc = cliente();
    const w = ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
    const lista = renderHook(() => useAtivos({}), { wrapper: w });
    await waitFor(() => expect(lista.result.current.estado).toBe("ok"));
    const mut = renderHook(() => useAtivoMutacoes(), { wrapper: w });
    await act(async () => { await mut.result.current.criar("estrutura", CAMPOS); });
    await waitFor(() => expect(m.rpc.mock.calls.filter((c) => c[0] === "rpc_ativos_listar")).toHaveLength(2));
  });
});

describe("useAtivosOpcoes (os seletores)", () => {
  it("chama rpc_ativos_opcoes só quando está ligado e devolve equipamentos e centros de custo", async () => {
    m.rpc.mockResolvedValue({ data: { equipamentos: [{ id: "c1", nome: "Berbequim", vida_anos: 5, vida_horas: null }], centros_custo: [{ id: "cc1", nome: "Obras" }] }, error: null });
    renderHook(() => useAtivosOpcoes(false), { wrapper: envolver });
    expect(m.rpc).not.toHaveBeenCalled();
    const { result } = renderHook(() => useAtivosOpcoes(true), { wrapper: envolver });
    await waitFor(() => expect(result.current.opcoes).not.toBeNull());
    expect(m.rpc).toHaveBeenCalledWith("rpc_ativos_opcoes", { p_organization_id: "org-1" });
    expect(result.current.opcoes).toEqual({
      equipamentos: [{ id: "c1", nome: "Berbequim", vidaAnos: 5, vidaHoras: null, compra: null, residual: null }],
      centrosCusto: [{ id: "cc1", nome: "Obras" }],
      armazens: [],
      podeVerArmazens: false,
    });
  });

  it("os armazéns do Stock só vêm com inventory.view (a base manda a lista e pode_ver_armazens)", async () => {
    m.rpc.mockResolvedValue({
      data: { equipamentos: [], centros_custo: [], armazens: [{ id: "w1", codigo: "ARM1", nome: "Armazém Porto" }, { codigo: "sem id" }], pode_ver_armazens: true },
      error: null,
    });
    const { result } = renderHook(() => useAtivosOpcoes(true), { wrapper: envolver });
    await waitFor(() => expect(result.current.opcoes).not.toBeNull());
    expect(result.current.opcoes).toMatchObject({ armazens: [{ id: "w1", nome: "Armazém Porto", codigo: "ARM1" }], podeVerArmazens: true });
  });

  it("falha: sem opções e com mensagem traduzida", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "x" } });
    const { result } = renderHook(() => useAtivosOpcoes(true), { wrapper: envolver });
    await waitFor(() => expect(result.current.erro).toBe("T:ativos.opcoes.erro"));
    expect(result.current.opcoes).toBeNull();
  });
});

describe("useAtivos: máquinas de serviço (armazém de casa e requisição)", () => {
  const MAQUINA = {
    ...LISTA.servico[0], id: "m1", armazem_casa_id: "w1", armazem_casa_nome: "Porto", armazem_casa_apagado: false, ultimo_regresso_estado: "avariada", ultimo_regresso_em: "2026-11-29T17:00:00Z",
    requisicao_aberta: { id: "r1", pessoa_id: "p1", pessoa_nome: "Zé Silva", destino_texto: "OB-1 - Obra X", ops_obra_id: "o1", saida_em: "2026-11-30T09:00:00Z", regresso_previsto_em: "2026-11-30T18:00:00Z", atrasada: false },
  };

  it("lê armazem_casa_*, requisicao_aberta e ultimo_regresso_* de uma linha de serviço", async () => {
    m.rpc.mockResolvedValue({ data: { ...LISTA, servico: [MAQUINA] }, error: null });
    const { result } = renderHook(() => useAtivos({}), { wrapper: envolver });
    await waitFor(() => expect(result.current.estado).toBe("ok"));
    const a = result.current.dados!.servico[0];
    expect(a.armazemCasa).toEqual({ id: "w1", nome: "Porto", apagado: false });
    expect(a.requisicaoAberta).toMatchObject({ id: "r1", pessoaNome: "Zé Silva", destino: "OB-1 - Obra X", opsObraId: "o1", atrasada: false });
    expect(a.ultimoRegressoEstado).toBe("avariada");
    expect(a.ultimoRegressoEm).toBe("2026-11-29T17:00:00Z");
  });

  it("armazem_casa_do_catalogo: verdadeiro só quando a base o diz, e falso nas respostas antigas", async () => {
    m.rpc.mockResolvedValue({ data: { ...LISTA, servico: [{ ...MAQUINA, armazem_casa_do_catalogo: true }, { ...MAQUINA, id: "m2", armazem_casa_do_catalogo: false }, { ...MAQUINA, id: "m3" }] }, error: null });
    const { result } = renderHook(() => useAtivos({}), { wrapper: envolver });
    await waitFor(() => expect(result.current.estado).toBe("ok"));
    expect(result.current.dados!.servico.map((a) => a.armazemCasaDoCatalogo)).toEqual([true, false, false]);
  });

  it("uma máquina sem armazém de casa mas ligada a um equipamento com armazém também traz o aviso do catálogo", async () => {
    m.rpc.mockResolvedValue({ data: { ...LISTA, servico: [{ ...MAQUINA, armazem_casa_id: null, armazem_casa_nome: null, armazem_casa_do_catalogo: true }] }, error: null });
    const { result } = renderHook(() => useAtivos({}), { wrapper: envolver });
    await waitFor(() => expect(result.current.estado).toBe("ok"));
    const a = result.current.dados!.servico[0];
    expect(a.armazemCasa).toBeNull();
    expect(a.armazemCasaDoCatalogo).toBe(true);
  });

  it("o fixture antigo (sem as chaves novas) continua a dar null nesses campos e o resto igual", async () => {
    m.rpc.mockResolvedValue({ data: LISTA, error: null });
    const { result } = renderHook(() => useAtivos({}), { wrapper: envolver });
    await waitFor(() => expect(result.current.estado).toBe("ok"));
    const a = result.current.dados!.servico[0];
    expect(a).toMatchObject({ nome: "Berbequim 1", armazemCasa: null, requisicaoAberta: null, ultimoRegressoEstado: null, ultimoRegressoEm: null });
  });

  it("um armazém de casa apagado vem com apagado verdadeiro; uma requisição de forma errada vira null", async () => {
    const m2 = { ...MAQUINA, armazem_casa_apagado: true, requisicao_aberta: { id: 5 }, ultimo_regresso_estado: "perdida" };
    m.rpc.mockResolvedValue({ data: { ...LISTA, servico: [m2] }, error: null });
    const { result } = renderHook(() => useAtivos({}), { wrapper: envolver });
    await waitFor(() => expect(result.current.estado).toBe("ok"));
    const a = result.current.dados!.servico[0];
    expect(a.armazemCasa?.apagado).toBe(true);
    expect(a.requisicaoAberta).toBeNull();
    expect(a.ultimoRegressoEstado).toBeNull();
  });
});
