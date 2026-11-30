// As escritas das requisições de máquinas, só pelas RPC do desenho: os nomes dos argumentos p_* batem EXACTAMENTE com a migration
// 20270132000000. Um código ATV (regra do registo) não vai para o registo de erros; um erro desconhecido vai.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";

const m = vi.hoisted(() => ({ rpc: vi.fn(), captura: vi.fn() }));
vi.mock("@/lib/hr/hrDb", () => ({ hrRpc: (...a: unknown[]) => m.rpc(...a) }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "org-1" } }) }));
vi.mock("@/lib/observability/captureFlowError", () => ({ captureFlowError: (...a: unknown[]) => m.captura(...a) }));
vi.mock("@/utils/friendlyError", () => ({ getLocalizedFallback: (k: string) => `T:${k}` }));

import { ITENS_CHECKLIST } from "@/components/ativos/lib/requisicao";
import { CHAVE_ATIVOS } from "./useAtivos";
import { CHAVE_REQUISICOES_MAQUINA } from "./useRequisicoesMaquina";
import { useMaquinaMutacoes } from "./useMaquinaMutacoes";

const checklist = Object.fromEntries(ITENS_CHECKLIST.map((i) => [i, "ok" as const])) as Record<(typeof ITENS_CHECKLIST)[number], "ok">;
const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const envolver = ({ children }: { children: ReactNode }) => <QueryClientProvider client={cliente}>{children}</QueryClientProvider>;

beforeEach(() => {
  m.rpc.mockReset();
  m.captura.mockReset();
  m.rpc.mockResolvedValue({ data: { id: "r1" }, error: null });
});

describe("useMaquinaMutacoes", () => {
  it("definirArmazemCasa chama rpc_maquina_armazem_definir com os p_* da migration", async () => {
    const { result } = renderHook(() => useMaquinaMutacoes(), { wrapper: envolver });
    const r = await result.current.definirArmazemCasa("a1", "w1");
    expect(m.rpc).toHaveBeenCalledWith("rpc_maquina_armazem_definir", { p_ativo_id: "a1", p_organization_id: "org-1", p_armazem_id: "w1" });
    expect(r.ok).toBe(true);
    await result.current.definirArmazemCasa("a1", null);
    expect(m.rpc).toHaveBeenLastCalledWith("rpc_maquina_armazem_definir", { p_ativo_id: "a1", p_organization_id: "org-1", p_armazem_id: null });
  });

  it("requisitar chama rpc_maquina_requisitar com os p_* exactos e as datas em ISO", async () => {
    const { result } = renderHook(() => useMaquinaMutacoes(), { wrapper: envolver });
    const saida = new Date(2026, 10, 30, 9, 0);
    const volta = new Date(2026, 10, 30, 18, 0);
    const r = await result.current.requisitar("a1", {
      pessoaId: "p1", opsObraId: "o1", destinoTexto: null, saidaEm: saida.toISOString(), regressoPrevistoEm: volta.toISOString(),
      horimetroSaida: 10.5, checklist, acessorios: "Mangueira", notas: null,
    });
    expect(m.rpc).toHaveBeenCalledWith("rpc_maquina_requisitar", {
      p_ativo_id: "a1", p_organization_id: "org-1", p_pessoa_id: "p1", p_ops_obra_id: "o1", p_destino_texto: null,
      p_saida_em: saida.toISOString(), p_regresso_previsto_em: volta.toISOString(), p_horimetro_saida: 10.5, p_checklist: checklist,
      p_acessorios: "Mangueira", p_notas: null,
    });
    expect(r).toMatchObject({ ok: true, id: "r1" });
  });

  it("registarRegresso chama rpc_maquina_regresso com os p_* exactos", async () => {
    const { result } = renderHook(() => useMaquinaMutacoes(), { wrapper: envolver });
    const quando = new Date(2026, 10, 30, 17, 40).toISOString();
    await result.current.registarRegresso("r1", {
      devolvidaPorPessoaId: "p2", regressoEm: quando, horimetroRegresso: 12, checklist, acessorios: null, estadoRegresso: "com_danos", danosDescricao: "Risco na lateral", notas: "x",
    });
    expect(m.rpc).toHaveBeenCalledWith("rpc_maquina_regresso", {
      p_requisicao_id: "r1", p_organization_id: "org-1", p_devolvida_por_pessoa_id: "p2", p_regresso_em: quando, p_horimetro_regresso: 12,
      p_checklist: checklist, p_acessorios: null, p_estado_regresso: "com_danos", p_danos_descricao: "Risco na lateral", p_notas: "x",
    });
  });

  it("um erro ATV42 devolve ok:false com a mensagem, sem captureFlowError, e refaz as listas", async () => {
    const invalidar = vi.spyOn(cliente, "invalidateQueries");
    m.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "ATV42", details: "Já existe uma requisição aberta." } });
    const { result } = renderHook(() => useMaquinaMutacoes(), { wrapper: envolver });
    const r = await result.current.requisitar("a1", {
      pessoaId: "p1", opsObraId: null, destinoTexto: "Cliente", saidaEm: "2026-11-30T09:00:00.000Z", regressoPrevistoEm: "2026-11-30T18:00:00.000Z",
      horimetroSaida: null, checklist, acessorios: null, notas: null,
    });
    expect(r).toMatchObject({ ok: false, codigo: "ATV42", mensagem: "T:ativos.erro.ATV42" });
    expect(m.captura).not.toHaveBeenCalled();
    expect(invalidar).toHaveBeenCalledWith({ queryKey: [CHAVE_ATIVOS] });
  });

  it("ATV45 diz o DETAIL da base e o campo das datas", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "ATV45", details: "A saída não pode ser antes do último regresso." } });
    const { result } = renderHook(() => useMaquinaMutacoes(), { wrapper: envolver });
    const r = await result.current.requisitar("a1", {
      pessoaId: "p1", opsObraId: "o1", destinoTexto: null, saidaEm: "x", regressoPrevistoEm: "y", horimetroSaida: null, checklist, acessorios: null, notas: null,
    });
    expect(r).toMatchObject({ ok: false, codigo: "ATV45", campo: "datas", mensagem: "A saída não pode ser antes do último regresso." });
  });

  it("um erro desconhecido vai para captureFlowError e dá a mensagem genérica", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    const { result } = renderHook(() => useMaquinaMutacoes(), { wrapper: envolver });
    const r = await result.current.definirArmazemCasa("a1", "w1");
    expect(r).toMatchObject({ ok: false, mensagem: "T:ativos.erro.generico" });
    expect(m.captura).toHaveBeenCalledTimes(1);
  });

  it("o sucesso invalida as chaves de ativos e de requisições", async () => {
    const invalidar = vi.spyOn(cliente, "invalidateQueries");
    invalidar.mockClear();
    const { result } = renderHook(() => useMaquinaMutacoes(), { wrapper: envolver });
    await result.current.definirArmazemCasa("a1", "w1");
    expect(invalidar).toHaveBeenCalledWith({ queryKey: [CHAVE_ATIVOS] });
    expect(invalidar).toHaveBeenCalledWith({ queryKey: [CHAVE_REQUISICOES_MAQUINA] });
  });
});
