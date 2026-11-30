// P7: as leituras e as escritas das viaturas nos Ativos. Os nomes dos argumentos p_* batem EXACTAMENTE com a migration 20270132900000. Cliente tolerante: uma RPC por aplicar é
// «indisponivel», uma recusa (42501) é «recusado» (nunca um defeito), só um defeito vai para o registo de erros. Um código ATV (regra do registo) devolve ok:false com o texto
// traduzido e, no ATV82, o campo do formulário; o motivo da base sem a chave que o abre.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { tabelaFundida } from "@/translations/tabelaFundida";

const m = vi.hoisted(() => ({ rpc: vi.fn(), captura: vi.fn() }));
vi.mock("@/lib/hr/hrDb", () => ({ hrRpc: (...a: unknown[]) => m.rpc(...a) }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "org-1" } }) }));
vi.mock("@/lib/observability/captureFlowError", () => ({ captureFlowError: (...a: unknown[]) => m.captura(...a) }));
vi.mock("@/utils/friendlyError", () => ({ getLocalizedFallback: (k: string) => `T:${k}` }));

import { CHAVE_VIATURAS, useCedidosPatrimonio, useViaturasPatrimonio } from "./useViaturasPatrimonio";
import { useViaturaMutacoes } from "./useViaturaMutacoes";

const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const envolver = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={cliente}>
    <LanguageProvider>{children}</LanguageProvider>
  </QueryClientProvider>
);
const pt = (chave: string): string => tabelaFundida.pt[chave];

const LISTA = {
  viaturas: [{ id: "v1", matricula: "AA-11-BB", marca: "Renault", modelo: "Master", estado: "active", km_atuais: 1000, codigo: "BMG-VIA-26-0001" }],
  cedidas: [], total: 1, truncado: false, pode_gerir: true, pode_ver_custos: false, empresas_grupo: [],
};

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  cliente.clear();
  m.rpc.mockReset();
  m.captura.mockReset();
  m.rpc.mockResolvedValue({ data: { vehicle_id: "v1" }, error: null });
});

describe("useViaturasPatrimonio", () => {
  it("chama rpc_viaturas_patrimonio_listar só com a organização, e lê a resposta", async () => {
    m.rpc.mockResolvedValue({ data: LISTA, error: null });
    const { result } = renderHook(() => useViaturasPatrimonio({ enabled: true }), { wrapper: envolver });
    expect(result.current.estado).toBe("a_carregar");
    await waitFor(() => expect(result.current.estado).toBe("ok"));
    expect(m.rpc).toHaveBeenCalledWith("rpc_viaturas_patrimonio_listar", { p_organization_id: "org-1" });
    expect(result.current.dados?.viaturas[0]).toMatchObject({ id: "v1", matricula: "AA-11-BB", codigo: "BMG-VIA-26-0001" });
    expect(result.current.dados?.podeGerir).toBe(true);
  });

  it("não pede nada com enabled falso", () => {
    renderHook(() => useViaturasPatrimonio({ enabled: false }), { wrapper: envolver });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("42501 é «recusado» e a RPC por aplicar (PGRST202) é «indisponivel», sem registo de defeito", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "Sem permissão para esta ação na Frota." } });
    const a = renderHook(() => useViaturasPatrimonio({ enabled: true }), { wrapper: envolver });
    await waitFor(() => expect(a.result.current.estado).toBe("recusado"));
    cliente.clear();
    m.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "Could not find the function" } });
    const b = renderHook(() => useViaturasPatrimonio({ enabled: true }), { wrapper: envolver });
    await waitFor(() => expect(b.result.current.estado).toBe("indisponivel"));
    expect(m.captura).not.toHaveBeenCalled();
  });

  it("um defeito é «erro», com o texto traduzido, e vai para o registo de erros", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    const { result } = renderHook(() => useViaturasPatrimonio({ enabled: true }), { wrapper: envolver });
    await waitFor(() => expect(result.current.estado).toBe("erro"));
    expect(result.current.mensagem).toBe("T:ativos.via.erroLer");
    expect(m.captura).toHaveBeenCalledTimes(1);
  });
});

describe("useCedidosPatrimonio", () => {
  it("chama rpc_patrimonio_cedidos_listar e lê as viaturas e os ativos cedidos à organização", async () => {
    m.rpc.mockResolvedValue({
      data: { viaturas: [{ cedencia_id: "c1", vehicle_id: "v9", matricula: "ZZ-99-ZZ", marca: "Fiat", modelo: "Ducato", empresa_proprietaria: "BMGest", desde: "2026-01-01" }], ativos: [] },
      error: null,
    });
    const { result } = renderHook(() => useCedidosPatrimonio({ enabled: true }), { wrapper: envolver });
    await waitFor(() => expect(result.current.estado).toBe("ok"));
    expect(m.rpc).toHaveBeenCalledWith("rpc_patrimonio_cedidos_listar", { p_organization_id: "org-1" });
    expect(result.current.dados?.viaturas[0]).toMatchObject({ cedenciaId: "c1", matricula: "ZZ-99-ZZ", empresaProprietaria: "BMGest" });
  });

  it("uma recusa (nem fleet.view nem ativos.view) é «recusado»", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "insufficient_privilege" } });
    const { result } = renderHook(() => useCedidosPatrimonio({ enabled: true }), { wrapper: envolver });
    await waitFor(() => expect(result.current.estado).toBe("recusado"));
    expect(m.captura).not.toHaveBeenCalled();
  });
});

describe("useViaturaMutacoes", () => {
  it("gravar chama rpc_viatura_patrimonio_gravar com p_vehicle_id, p_dados e a organização, e refaz as leituras", async () => {
    const { result } = renderHook(() => useViaturaMutacoes(), { wrapper: envolver });
    const refazer = vi.spyOn(cliente, "invalidateQueries");
    let r: Awaited<ReturnType<typeof result.current.gravar>> | undefined;
    await act(async () => { r = await result.current.gravar("v1", { km_contratados: 120000 }); });
    expect(m.rpc).toHaveBeenCalledWith("rpc_viatura_patrimonio_gravar", { p_vehicle_id: "v1", p_dados: { km_contratados: 120000 }, p_organization_id: "org-1" });
    expect(r).toEqual({ ok: true });
    expect(refazer).toHaveBeenCalledWith({ queryKey: [CHAVE_VIATURAS] });
  });

  it("ceder uma viatura chama rpc_patrimonio_cedencia_gravar com todos os argumentos (o ativo a nulo) e devolve o id", async () => {
    m.rpc.mockResolvedValue({ data: { id: "c1" }, error: null });
    const { result } = renderHook(() => useViaturaMutacoes(), { wrapper: envolver });
    let r: Awaited<ReturnType<typeof result.current.ceder>> | undefined;
    await act(async () => { r = await result.current.ceder({ vehicleId: "v1", ativoId: null }, { orgUtilizadoraId: "o2", desde: "2026-12-01", ate: null, nota: "Obra" }); });
    expect(m.rpc).toHaveBeenCalledWith("rpc_patrimonio_cedencia_gravar", {
      p_vehicle_id: "v1", p_ativo_id: null, p_org_utilizadora_id: "o2", p_desde: "2026-12-01", p_ate: null, p_nota: "Obra", p_organization_id: "org-1",
    });
    expect(r).toEqual({ ok: true, id: "c1" });
  });

  it("terminar chama rpc_patrimonio_cedencia_terminar com p_id e p_ate (nulo = hoje)", async () => {
    const { result } = renderHook(() => useViaturaMutacoes(), { wrapper: envolver });
    await act(async () => { await result.current.terminarCedencia("c1", null); });
    expect(m.rpc).toHaveBeenCalledWith("rpc_patrimonio_cedencia_terminar", { p_id: "c1", p_ate: null, p_organization_id: "org-1" });
  });

  it("um ATV82 devolve ok:false, o campo do formulário e o motivo da base sem a chave; não vai para o registo de defeitos", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "ATV82", details: "gps_imei: o IMEI tem 15 dígitos." } });
    const { result } = renderHook(() => useViaturaMutacoes(), { wrapper: envolver });
    let r: Awaited<ReturnType<typeof result.current.gravar>> | undefined;
    await act(async () => { r = await result.current.gravar("v1", { gps_imei: "12" }); });
    expect(r).toMatchObject({ ok: false, codigo: "ATV82", campo: "gpsImei", mensagem: pt("ativos.via.motivo.imei") });
    expect(m.captura).not.toHaveBeenCalled();
  });

  it("um ATV83 (cedência inválida) diz o motivo da base; um ATV81 (a viatura já não existe) usa o texto do código e refaz a lista", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "ATV83", details: "A empresa utilizadora não é do mesmo grupo." } });
    const { result } = renderHook(() => useViaturaMutacoes(), { wrapper: envolver });
    let r: Awaited<ReturnType<typeof result.current.ceder>> | undefined;
    await act(async () => { r = await result.current.ceder({ vehicleId: "v1", ativoId: null }, { orgUtilizadoraId: "o9", desde: null, ate: null, nota: null }); });
    expect(r).toMatchObject({ ok: false, codigo: "ATV83", mensagem: pt("ativos.via.motivo.foraDoGrupo") });
    const refazer = vi.spyOn(cliente, "invalidateQueries");
    m.rpc.mockResolvedValue({ data: null, error: { code: "P0001", message: "ATV81", details: "Viatura não encontrada." } });
    await act(async () => { r = await result.current.gravar("v1", {}); });
    expect(r).toMatchObject({ ok: false, codigo: "ATV81", mensagem: pt("ativos.erro.ATV81") });
    expect(refazer).toHaveBeenCalledWith({ queryKey: [CHAVE_VIATURAS] });
  });

  it("uma recusa (42501) diz que falta a permissão; um defeito vai para o registo de erros com texto genérico", async () => {
    const { result } = renderHook(() => useViaturaMutacoes(), { wrapper: envolver });
    m.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "Sem permissão para esta ação na Frota." } });
    let r: Awaited<ReturnType<typeof result.current.gravar>> | undefined;
    await act(async () => { r = await result.current.gravar("v1", {}); });
    expect(r).toMatchObject({ ok: false, mensagem: pt("ativos.via.erro.semPermissaoFrota") });
    expect(m.captura).not.toHaveBeenCalled();
    m.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    await act(async () => { r = await result.current.gravar("v1", {}); });
    expect(r).toMatchObject({ ok: false, mensagem: pt("ativos.erro.generico") });
    expect(m.captura).toHaveBeenCalledTimes(1);
  });
});
