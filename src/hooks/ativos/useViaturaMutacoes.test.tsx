// As escritas das viaturas nos Ativos (P7), só pelas RPC do desenho. O resultado nunca lança: um ATV82 ou ATV83 com motivo conhecido mostra-se TRADUZIDO na língua do ecrã (o DETAIL em
// bruto, que é pt-PT, só como último recurso e só em pt); a recusa 42501 diz que falta a permissão da Frota; e depois de escrever as leituras refazem-se SEM esperar (o painel não fica
// preso a reler a lista inteira).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { LanguageProvider } from "@/contexts/LanguageContext";

const m = vi.hoisted(() => ({ rpc: vi.fn(), captura: vi.fn() }));
vi.mock("@/lib/hr/hrDb", () => ({ hrRpc: (...a: unknown[]) => m.rpc(...a) }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "org-1" } }) }));
vi.mock("@/lib/observability/captureFlowError", () => ({ captureFlowError: (...a: unknown[]) => m.captura(...a) }));

import { CHAVE_ALERTAS_PATRIMONIO } from "./usePatrimonioAlertas";
import { useViaturaMutacoes } from "./useViaturaMutacoes";
import { CHAVE_VIATURAS } from "./useViaturasPatrimonio";

const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const envolver = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={cliente}>
    <LanguageProvider>{children}</LanguageProvider>
  </QueryClientProvider>
);
const erroBase = (message: string, details: string | null = null, code = "P0001") => ({ data: null, error: { code, message, details, hint: null } });
const DADOS = { orgUtilizadoraId: "o2", desde: "2026-11-30", ate: null, nota: null };
const VIATURA = { vehicleId: "v1", ativoId: null };

beforeEach(() => {
  m.rpc.mockReset();
  m.captura.mockReset();
  m.rpc.mockResolvedValue({ data: { id: "c1" }, error: null });
  window.localStorage.setItem("language", "pt");
});

describe("useViaturaMutacoes: os motivos da base", () => {
  it("em pt um motivo conhecido de um ATV83 mostra-se no texto pt, e o campo vem da chave do DETAIL", async () => {
    m.rpc.mockResolvedValue(erroBase("ATV83", "desde: Uma cedência começa hoje ou antes."));
    const { result } = renderHook(() => useViaturaMutacoes(), { wrapper: envolver });
    const r = await result.current.ceder(VIATURA, DADOS);
    expect(r).toMatchObject({ ok: false, codigo: "ATV83", campoCedencia: "desde" });
    expect(r.mensagem).toMatch(/hoje ou antes/);
    expect(r.mensagem).not.toMatch(/^desde:/);
    expect(m.captura).not.toHaveBeenCalled();
  });

  it("com a interface em inglês o mesmo motivo aparece em inglês (nunca o DETAIL em português)", async () => {
    window.localStorage.setItem("language", "en");
    m.rpc.mockResolvedValue(erroBase("ATV83", "desde: Já está cedida nessas datas."));
    const { result } = renderHook(() => useViaturaMutacoes(), { wrapper: envolver });
    const r = await result.current.ceder(VIATURA, DADOS);
    expect(r.mensagem).toBeTruthy();
    expect(r.mensagem).not.toMatch(/cedida|nessas/);
    expect(r.mensagem).toMatch(/already lent/i);
    expect(r.campoCedencia).toBe("desde");
  });

  it("um motivo de ATV82 também se traduz (com os números), e o campo do contrato continua a vir da chave", async () => {
    window.localStorage.setItem("language", "en");
    m.rpc.mockResolvedValue(erroBase("ATV82", "km_contratados: inteiro entre 1 e 5000000."));
    const { result } = renderHook(() => useViaturaMutacoes(), { wrapper: envolver });
    const r = await result.current.gravar("v1", { km_contratados: 9 });
    expect(r.campo).toBe("kmContratados");
    expect(r.mensagem).toMatch(/1/);
    expect(r.mensagem).toMatch(/5000000/);
    expect(r.mensagem).not.toMatch(/inteiro/);
  });

  it("um motivo desconhecido: em pt mostra o DETAIL da base (último recurso); noutra língua cai no texto geral do código", async () => {
    m.rpc.mockResolvedValue(erroBase("ATV83", "Um motivo novo que o ecrã ainda não conhece."));
    const pt = renderHook(() => useViaturaMutacoes(), { wrapper: envolver });
    expect((await pt.result.current.ceder(VIATURA, DADOS)).mensagem).toBe("Um motivo novo que o ecrã ainda não conhece.");
    window.localStorage.setItem("language", "en");
    const en = renderHook(() => useViaturaMutacoes(), { wrapper: envolver });
    const r = await en.result.current.ceder(VIATURA, DADOS);
    expect(r.mensagem).toBe("The vehicle could not be lent. Check the company (same group) and the dates.");
  });

  it("a recusa 42501 diz que falta a permissão da Frota (e não a de gerir ativos), em pt e en, sem ir para o registo de erros", async () => {
    m.rpc.mockResolvedValue(erroBase("insufficient_privilege", "Não tem permissão.", "42501"));
    const pt = renderHook(() => useViaturaMutacoes(), { wrapper: envolver });
    const r = await pt.result.current.gravar("v1", {});
    expect(r.mensagem).toMatch(/Frota/);
    expect(r.mensagem).not.toBe("Não tem permissão para gerir ativos.");
    window.localStorage.setItem("language", "en");
    const en = renderHook(() => useViaturaMutacoes(), { wrapper: envolver });
    expect((await en.result.current.gravar("v1", {})).mensagem).toMatch(/Fleet/);
    expect(m.captura).not.toHaveBeenCalled();
  });
});

describe("useViaturaMutacoes: refazer as leituras", () => {
  it("depois de gravar devolve logo, sem esperar que a lista toda seja relida", async () => {
    const invalidar = vi.spyOn(cliente, "invalidateQueries").mockReturnValue(new Promise<void>(() => {}));
    const { result } = renderHook(() => useViaturaMutacoes(), { wrapper: envolver });
    const r = await result.current.terminarCedencia("c1", "2026-11-30");
    expect(r).toMatchObject({ ok: true });
    // As viaturas e, a seguir, os alertas do património (o contrato, a inspeção e o seguro mexem nos prazos), os dois sem esperar.
    expect(invalidar).toHaveBeenCalledTimes(2);
    expect(invalidar).toHaveBeenCalledWith({ queryKey: [CHAVE_VIATURAS] });
    expect(invalidar).toHaveBeenCalledWith({ queryKey: [CHAVE_ALERTAS_PATRIMONIO] });
    invalidar.mockRestore();
  });

  it("um ATV83 (a cedência mudou entretanto) também devolve logo e refaz a lista", async () => {
    const invalidar = vi.spyOn(cliente, "invalidateQueries").mockReturnValue(new Promise<void>(() => {}));
    m.rpc.mockResolvedValue(erroBase("ATV83", "Esta cedência já terminou."));
    const { result } = renderHook(() => useViaturaMutacoes(), { wrapper: envolver });
    const r = await result.current.terminarCedencia("c1", null);
    expect(r).toMatchObject({ ok: false, codigo: "ATV83" });
    expect(invalidar).toHaveBeenCalledTimes(2);
    invalidar.mockRestore();
  });
});
