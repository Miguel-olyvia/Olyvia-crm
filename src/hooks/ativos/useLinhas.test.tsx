// P5: as leituras e as escritas das linhas de comunicações. Os nomes dos argumentos p_* batem EXACTAMENTE com a migration 20270132700000. Cliente tolerante: uma RPC por
// aplicar é «indisponivel», uma recusa (42501) é «recusado» (nunca um defeito), só um defeito vai para o registo de erros. Um código ATV (regra do registo)
// devolve ok:false com o texto traduzido e, nos ATV75 a ATV77, o campo do formulário; o motivo da base sem a chave que o abre.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const m = vi.hoisted(() => ({ rpc: vi.fn(), captura: vi.fn() }));
vi.mock("@/lib/hr/hrDb", () => ({ hrRpc: (...a: unknown[]) => m.rpc(...a) }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "org-1" } }) }));
vi.mock("@/lib/observability/captureFlowError", () => ({ captureFlowError: (...a: unknown[]) => m.captura(...a) }));
vi.mock("@/utils/friendlyError", () => ({ getLocalizedFallback: (k: string) => `T:${k}` }));

import { CHAVE_ATIVOS } from "./useAtivos";
import { CHAVE_LINHAS, useLinhaLida, useLinhas, useLinhasOpcoes } from "./useLinhas";
import { useLinhaMutacoes } from "./useLinhaMutacoes";
import { CHAVE_POR_DEVOLVER } from "@/hooks/hr/chavesEquipamentos";

const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const envolver = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>;

const LISTA = {
  linhas: [{ id: "n1", numero: "+351912345678", tipo: "voz", estado: "ativa", plano: "Empresas 15", atribuida: true, tem_aparelho: false, mensalidade: 15, moeda: "EUR" }],
  total: 1, truncado: false, pode_ver_custos: true, pode_editar: true, pode_ver_fornecedores: true,
};

beforeEach(() => {
  cliente.clear();
  m.rpc.mockReset();
  m.captura.mockReset();
  m.rpc.mockResolvedValue({ data: { id: "n1" }, error: null });
});

describe("useLinhas", () => {
  it("chama rpc_linhas_listar com a organização e o pedido das canceladas, e lê a resposta", async () => {
    m.rpc.mockResolvedValue({ data: LISTA, error: null });
    const { result } = renderHook(() => useLinhas({ incluirCanceladas: false, enabled: true }), { wrapper: envolver });
    expect(result.current.estado).toBe("a_carregar");
    await waitFor(() => expect(result.current.estado).toBe("ok"));
    expect(m.rpc).toHaveBeenCalledWith("rpc_linhas_listar", { p_organization_id: "org-1", p_incluir_canceladas: false });
    expect(result.current.dados?.linhas[0]).toMatchObject({ id: "n1", numero: "+351912345678", mensalidade: 15 });
    expect(result.current.dados?.podeVerCustos).toBe(true);
  });

  it("não pede nada com enabled falso", () => {
    renderHook(() => useLinhas({ incluirCanceladas: false, enabled: false }), { wrapper: envolver });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("42501 é «recusado» e a RPC por aplicar (PGRST202) é «indisponivel», sem registo de defeito", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "insufficient_privilege" } });
    const a = renderHook(() => useLinhas({ incluirCanceladas: false, enabled: true }), { wrapper: envolver });
    await waitFor(() => expect(a.result.current.estado).toBe("recusado"));
    cliente.clear();
    m.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "Could not find the function" } });
    const b = renderHook(() => useLinhas({ incluirCanceladas: true, enabled: true }), { wrapper: envolver });
    await waitFor(() => expect(b.result.current.estado).toBe("indisponivel"));
    expect(m.captura).not.toHaveBeenCalled();
  });

  it("um defeito é «erro» e vai para o registo de erros", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    const { result } = renderHook(() => useLinhas({ incluirCanceladas: false, enabled: true }), { wrapper: envolver });
    await waitFor(() => expect(result.current.estado).toBe("erro"));
    expect(result.current.mensagem).toBe("T:ativos.lin.erroLer");
    expect(m.captura).toHaveBeenCalledTimes(1);
  });
});

describe("useLinhaLida", () => {
  it("chama rpc_linha_ler com o id e a organização; sem id não pede nada", async () => {
    m.rpc.mockResolvedValue({ data: { id: "n1", numero: "+351912345678", tipo: "voz", estado: "ativa", atribuicoes: [] }, error: null });
    const { result } = renderHook(() => useLinhaLida("n1"), { wrapper: envolver });
    await waitFor(() => expect(result.current.estado).toBe("ok"));
    expect(m.rpc).toHaveBeenCalledWith("rpc_linha_ler", { p_id: "n1", p_organization_id: "org-1" });
    expect(result.current.linha?.numero).toBe("+351912345678");
    m.rpc.mockClear();
    renderHook(() => useLinhaLida(null), { wrapper: envolver });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("um ATV74 (a linha já não existe) é «erro» sem registo de defeito", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "ATV74", details: "Linha não encontrada." } });
    const { result } = renderHook(() => useLinhaLida("n9"), { wrapper: envolver });
    await waitFor(() => expect(result.current.estado).toBe("erro"));
    expect(m.captura).not.toHaveBeenCalled();
  });
});

describe("useLinhasOpcoes", () => {
  it("lê as pessoas e os telemóveis só quando ligado; a recusa deixa as opções por preencher", async () => {
    m.rpc.mockResolvedValue({ data: { pessoas: [{ id: "p1", nome: "Ana" }], aparelhos: [{ id: "a1", codigo: "TLM-001", nome: "iPhone" }] }, error: null });
    const desligado = renderHook(() => useLinhasOpcoes(false), { wrapper: envolver });
    expect(m.rpc).not.toHaveBeenCalled();
    expect(desligado.result.current.opcoes).toBeNull();
    const { result } = renderHook(() => useLinhasOpcoes(true), { wrapper: envolver });
    await waitFor(() => expect(result.current.opcoes).not.toBeNull());
    expect(m.rpc).toHaveBeenCalledWith("rpc_linhas_opcoes", { p_organization_id: "org-1" });
    expect(result.current.opcoes?.aparelhos).toEqual([{ id: "a1", codigo: "TLM-001", nome: "iPhone" }]);
    cliente.clear();
    m.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "insufficient_privilege" } });
    const recusada = renderHook(() => useLinhasOpcoes(true), { wrapper: envolver });
    await waitFor(() => expect(recusada.result.current.falhou).toBe(true));
    expect(recusada.result.current.opcoes).toBeNull();
    expect(m.captura).not.toHaveBeenCalled();
  });
});

describe("useLinhaMutacoes", () => {
  it("gravar (criar) chama rpc_linha_gravar com p_id nulo e p_dados; refaz as linhas", async () => {
    const invalidar = vi.spyOn(cliente, "invalidateQueries");
    const { result } = renderHook(() => useLinhaMutacoes(), { wrapper: envolver });
    const r = await result.current.gravar(null, { numero: "+351912345678", tipo: "voz" });
    expect(m.rpc).toHaveBeenCalledWith("rpc_linha_gravar", { p_id: null, p_organization_id: "org-1", p_dados: { numero: "+351912345678", tipo: "voz" } });
    expect(r).toEqual({ ok: true, id: "n1" });
    expect(invalidar).toHaveBeenCalledWith({ queryKey: [CHAVE_LINHAS] });
  });

  it("gravar (alterar) leva o id; atribuir, devolver, cancelar e definir o aparelho chamam a RPC certa com os p_* da migration", async () => {
    const { result } = renderHook(() => useLinhaMutacoes(), { wrapper: envolver });
    await result.current.gravar("n1", { plano: null });
    expect(m.rpc).toHaveBeenLastCalledWith("rpc_linha_gravar", { p_id: "n1", p_organization_id: "org-1", p_dados: { plano: null } });
    await result.current.atribuir("n1", "p1", "2026-11-30");
    expect(m.rpc).toHaveBeenLastCalledWith("rpc_linha_atribuir", { p_linha_id: "n1", p_organization_id: "org-1", p_pessoa_id: "p1", p_desde: "2026-11-30" });
    await result.current.devolver("at1", { data: "2026-11-30", motivo: "reatribuida", novaPessoaId: "p2" });
    expect(m.rpc).toHaveBeenLastCalledWith("rpc_linha_devolver", { p_atribuicao_id: "at1", p_organization_id: "org-1", p_data: "2026-11-30", p_motivo: "reatribuida", p_nova_pessoa_id: "p2" });
    await result.current.cancelar("n1", "2026-11-30");
    expect(m.rpc).toHaveBeenLastCalledWith("rpc_linha_cancelar", { p_id: "n1", p_organization_id: "org-1", p_data: "2026-11-30" });
    await result.current.definirAparelho("n1", null);
    expect(m.rpc).toHaveBeenLastCalledWith("rpc_linha_aparelho_definir", { p_linha_id: "n1", p_organization_id: "org-1", p_ativo_id: null });
  });

  it("uma escrita bem sucedida refaz também o detalhe do ativo (as linhas do telemóvel) e as saídas por devolver", async () => {
    const invalidar = vi.spyOn(cliente, "invalidateQueries");
    const { result } = renderHook(() => useLinhaMutacoes(), { wrapper: envolver });
    await result.current.devolver("at1", { data: "2026-11-30", motivo: "devolvida", novaPessoaId: null });
    expect(invalidar).toHaveBeenCalledWith({ queryKey: [CHAVE_ATIVOS] });
    expect(invalidar).toHaveBeenCalledWith({ queryKey: [CHAVE_POR_DEVOLVER, "org-1"] });
  });

  it("um ATV76 devolve o campo do número e o motivo da base sem a chave; um ATV78 usa o motivo da base e não leva campo", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "ATV76", details: "numero: já existe uma linha ativa com este número." } });
    const { result } = renderHook(() => useLinhaMutacoes(), { wrapper: envolver });
    const r = await result.current.gravar(null, { numero: "+351912345678", tipo: "voz" });
    expect(r).toMatchObject({ ok: false, codigo: "ATV76", campo: "numero", mensagem: "já existe uma linha ativa com este número." });
    expect(m.captura).not.toHaveBeenCalled();
    m.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "ATV78", details: "A linha já tem utilizador. Devolva-a antes de a atribuir a outra pessoa." } });
    const s = await result.current.atribuir("n1", "p1", null);
    expect(s).toMatchObject({ ok: false, codigo: "ATV78", campo: null, mensagem: "A linha já tem utilizador. Devolva-a antes de a atribuir a outra pessoa." });
  });

  it("uma linha que mudou entretanto (ATV74, ATV78) refaz a lista sozinha", async () => {
    const invalidar = vi.spyOn(cliente, "invalidateQueries");
    m.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "ATV78", details: "Esta atribuição já estava fechada." } });
    const { result } = renderHook(() => useLinhaMutacoes(), { wrapper: envolver });
    await result.current.devolver("at1", { data: "2026-11-30", motivo: "devolvida", novaPessoaId: null });
    expect(invalidar).toHaveBeenCalledWith({ queryKey: [CHAVE_LINHAS] });
  });

  it("uma recusa (42501) diz que não tem permissão, e um erro desconhecido vai para o registo e diz o texto genérico", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "insufficient_privilege" } });
    const { result } = renderHook(() => useLinhaMutacoes(), { wrapper: envolver });
    expect(await result.current.cancelar("n1", null)).toMatchObject({ ok: false, mensagem: "T:ativos.erro.semPermissao" });
    expect(m.captura).not.toHaveBeenCalled();
    m.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    expect(await result.current.cancelar("n1", null)).toMatchObject({ ok: false, mensagem: "T:ativos.erro.generico" });
    expect(m.captura).toHaveBeenCalledTimes(1);
  });
});
