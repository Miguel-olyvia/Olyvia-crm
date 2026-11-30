// P3: as escritas do kit de peças e dos prazos, e as opções (fornecedores, marcas, modelos, valor de corte). Os nomes dos argumentos p_* batem
// EXACTAMENTE com a migration 20270132300000. Um código ATV (regra do registo) não vai para o registo de erros; um erro desconhecido vai. A
// leitura das opções é tolerante: uma RPC por aplicar ou uma recusa deixam o formulário sem fornecedores, sem estourar.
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
import { useAtivoDetalhesMutacoes } from "./useAtivoDetalhesMutacoes";
import { usePatrimonioOpcoes } from "./usePatrimonioOpcoes";

const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const envolver = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>;

beforeEach(() => {
  cliente.clear();
  m.rpc.mockReset();
  m.captura.mockReset();
  m.rpc.mockResolvedValue({ data: { id: "a1" }, error: null });
});

describe("useAtivoDetalhesMutacoes", () => {
  it("gravarKit chama rpc_ativo_kit_pecas_gravar com os p_* da migration e refaz as listas", async () => {
    const invalidar = vi.spyOn(cliente, "invalidateQueries");
    const { result } = renderHook(() => useAtivoDetalhesMutacoes(), { wrapper: envolver });
    const r = await result.current.gravarKit("a1", [{ descricao: "Broca", quantidade: 2, valor: 4.5 }, { descricao: "Berbequim", quantidade: 1, peca_ativo_id: "a9" }]);
    expect(m.rpc).toHaveBeenCalledWith("rpc_ativo_kit_pecas_gravar", {
      p_ativo_id: "a1", p_organization_id: "org-1", p_pecas: [{ descricao: "Broca", quantidade: 2, valor: 4.5 }, { descricao: "Berbequim", quantidade: 1, peca_ativo_id: "a9" }],
    });
    expect(r.ok).toBe(true);
    expect(invalidar).toHaveBeenCalledWith({ queryKey: [CHAVE_ATIVOS] });
  });

  it("registarPrazo chama rpc_ativo_prazo_registar com os p_* da migration", async () => {
    const { result } = renderHook(() => useAtivoDetalhesMutacoes(), { wrapper: envolver });
    const args = { p_tipo: "revisao", p_feito_em: "2026-06-01", p_proximo_em: null, p_periodicidade_meses: 12, p_horimetro: null, p_fornecedor_id: null, p_nota: null };
    const r = await result.current.registarPrazo("a1", args);
    expect(m.rpc).toHaveBeenCalledWith("rpc_ativo_prazo_registar", { p_ativo_id: "a1", p_organization_id: "org-1", ...args });
    expect(r.ok).toBe(true);
  });

  it("um ATV64 (peça que tem de ser um ativo) devolve ok:false com o texto traduzido, sem captureFlowError", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "ATV64", details: "texto da base" } });
    const { result } = renderHook(() => useAtivoDetalhesMutacoes(), { wrapper: envolver });
    const r = await result.current.gravarKit("a1", []);
    expect(r).toMatchObject({ ok: false, codigo: "ATV64", mensagem: "T:ativos.erro.ATV64" });
    expect(m.captura).not.toHaveBeenCalled();
  });

  it("um erro desconhecido vai para o registo de erros e diz o texto genérico", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    const { result } = renderHook(() => useAtivoDetalhesMutacoes(), { wrapper: envolver });
    const r = await result.current.registarPrazo("a1", { p_tipo: "seguro" });
    expect(r).toMatchObject({ ok: false, mensagem: "T:ativos.erro.generico" });
    expect(m.captura).toHaveBeenCalledTimes(1);
  });
});

describe("usePatrimonioOpcoes", () => {
  it("lê fornecedores (id e nome), marcas, modelos e o valor de corte", async () => {
    m.rpc.mockResolvedValue({
      data: { fornecedores: [{ id: "f1", nome: "Ferragens Silva" }, { id: "f2" }, { nome: "sem id" }], marcas: ["Dell", "HP"], modelos: ["Latitude"], valor_corte_kit: 100 },
      error: null,
    });
    const { result } = renderHook(() => usePatrimonioOpcoes(true), { wrapper: envolver });
    await waitFor(() => expect(result.current.opcoes).not.toBeNull());
    expect(m.rpc).toHaveBeenCalledWith("rpc_patrimonio_opcoes", { p_organization_id: "org-1" });
    expect(result.current.opcoes).toEqual({ fornecedores: [{ id: "f1", nome: "Ferragens Silva" }, { id: "f2", nome: "f2" }], marcas: ["Dell", "HP"], modelos: ["Latitude"], valorCorteKit: 100, podeVerFornecedores: true });
    expect(result.current.falhou).toBe(false);
  });

  it("sem ligar não pede nada; uma RPC por aplicar não é um defeito (sem registo de erro) e deixa as opções por preencher", async () => {
    const { result: desligado } = renderHook(() => usePatrimonioOpcoes(false), { wrapper: envolver });
    expect(m.rpc).not.toHaveBeenCalled();
    expect(desligado.current.opcoes).toBeNull();
    m.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "Could not find the function" } });
    const { result } = renderHook(() => usePatrimonioOpcoes(true), { wrapper: envolver });
    await waitFor(() => expect(result.current.aCarregar).toBe(false));
    expect(result.current.opcoes).toBeNull();
    expect(m.captura).not.toHaveBeenCalled();
  });

  it("uma leitura que falhou (defeito ou RPC por aplicar) fica marcada como falhada, para o seletor de fornecedor o dizer; a que correu bem não", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    const { result } = renderHook(() => usePatrimonioOpcoes(true), { wrapper: envolver });
    await waitFor(() => expect(result.current.falhou).toBe(true));
    expect(result.current.opcoes).toBeNull();
    expect(m.captura).toHaveBeenCalledTimes(1);
    cliente.clear();
    m.rpc.mockResolvedValue({ data: { fornecedores: [], marcas: [], modelos: [], valor_corte_kit: 100 }, error: null });
    const { result: boa } = renderHook(() => usePatrimonioOpcoes(true), { wrapper: envolver });
    await waitFor(() => expect(boa.current.opcoes).not.toBeNull());
    expect(boa.current.falhou).toBe(false);
  });

  it("uma recusa por permissão (42501: falta ativos.view) fica marcada como recusada e não vai para o registo de erros; um defeito não é recusa", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "insufficient_privilege" } });
    const { result } = renderHook(() => usePatrimonioOpcoes(true), { wrapper: envolver });
    await waitFor(() => expect(result.current.falhou).toBe(true));
    expect(result.current.recusado).toBe(true);
    expect(result.current.opcoes).toBeNull();
    expect(m.captura).not.toHaveBeenCalled();
    cliente.clear();
    m.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    const { result: defeito } = renderHook(() => usePatrimonioOpcoes(true), { wrapper: envolver });
    await waitFor(() => expect(defeito.current.falhou).toBe(true));
    expect(defeito.current.recusado).toBe(false);
  });

  it("sem suppliers.view nem ativos.edit a base devolve a lista vazia e pode_ver_fornecedores falso, e as opções dizem-no", async () => {
    m.rpc.mockResolvedValue({ data: { fornecedores: [], marcas: ["Dell"], modelos: [], valor_corte_kit: 100, pode_ver_fornecedores: false }, error: null });
    const { result } = renderHook(() => usePatrimonioOpcoes(true), { wrapper: envolver });
    await waitFor(() => expect(result.current.opcoes).not.toBeNull());
    expect(result.current.opcoes?.fornecedores).toEqual([]);
    expect(result.current.opcoes?.podeVerFornecedores).toBe(false);
  });
});
