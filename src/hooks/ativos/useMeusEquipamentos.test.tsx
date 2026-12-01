// P9: «Os meus equipamentos» lê só por `rpc_patrimonio_meus(p_organization_id)` e a avaria escreve só por `rpc_patrimonio_avaria_reportar(p_organization_id, p_ativo_id, p_descricao)`.
// Cliente tolerante, como os outros dos Ativos: a RPC por aplicar é «indisponivel» e uma recusa é «recusado» (nenhuma é defeito); só um defeito vai para o registo de erros. A escrita
// nunca lança: devolve um resultado com a mensagem já traduzida (ATV84, o limite de ritmo ATV33, a recusa e o resto).
import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { ativosPatrimonioTranslations } from "@/translations/ativosPatrimonio";

const m = vi.hoisted(() => ({ rpc: vi.fn(), captura: vi.fn(), empresa: { id: "org-1" } as { id: string } | null }));
vi.mock("@/lib/hr/hrDb", () => ({ hrRpc: (...a: unknown[]) => m.rpc(...a) }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: m.empresa }) }));
vi.mock("@/lib/observability/captureFlowError", () => ({ captureFlowError: (...a: unknown[]) => m.captura(...a) }));

import { CHAVE_MEUS_EQUIPAMENTOS, useMeusEquipamentos, useReportarAvaria } from "./useMeusEquipamentos";

const cliente = new QueryClient({ defaultOptions: { queries: { retry: false } } });
const envolver = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={cliente}>
    <LanguageProvider>{children}</LanguageProvider>
  </QueryClientProvider>
);
const erroBase = (message: string, details: string | null = null, code = "P0001") => ({ data: null, error: { code, message, details, hint: null } });

const RESPOSTA = {
  tem_ficha: true,
  ativos: [{ id: "a1", codigo: "PES-0001", nome: "Portátil Dell", tipo: "portatil", num_serie: "SN1", desde: "2026-03-01", termo: "assinado" }],
  licencas: [], linhas: [], viaturas: [],
};

beforeEach(() => {
  cliente.clear();
  m.rpc.mockReset();
  m.captura.mockReset();
  m.empresa = { id: "org-1" };
  window.localStorage.setItem("language", "pt");
});

describe("useMeusEquipamentos", () => {
  it("chama rpc_patrimonio_meus só com a organização e devolve o que leu", async () => {
    m.rpc.mockResolvedValue({ data: RESPOSTA, error: null });
    const { result } = renderHook(() => useMeusEquipamentos(), { wrapper: envolver });
    expect(result.current.estado).toBe("a_carregar");
    await waitFor(() => expect(result.current.estado).toBe("ok"));
    expect(m.rpc).toHaveBeenCalledTimes(1);
    expect(m.rpc).toHaveBeenCalledWith("rpc_patrimonio_meus", { p_organization_id: "org-1" });
    expect(result.current.dados?.ativos.map((a) => a.nome)).toEqual(["Portátil Dell"]);
    expect(result.current.mensagem).toBeNull();
  });

  it("não pede nada sem organização ou com enabled falso", () => {
    m.empresa = null;
    renderHook(() => useMeusEquipamentos(), { wrapper: envolver });
    m.empresa = { id: "org-1" };
    renderHook(() => useMeusEquipamentos({ enabled: false }), { wrapper: envolver });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("a RPC por aplicar é «indisponivel» e a recusa é «recusado», sem registo de defeito", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "Could not find the function public.rpc_patrimonio_meus" } });
    const a = renderHook(() => useMeusEquipamentos(), { wrapper: envolver });
    await waitFor(() => expect(a.result.current.estado).toBe("indisponivel"));
    cliente.clear();
    m.rpc.mockResolvedValue({ data: null, error: { code: "42501", message: "insufficient_privilege" } });
    const b = renderHook(() => useMeusEquipamentos(), { wrapper: envolver });
    await waitFor(() => expect(b.result.current.estado).toBe("recusado"));
    expect(b.result.current.dados).toBeNull();
    expect(m.captura).not.toHaveBeenCalled();
  });

  it("um defeito vai para o registo de erros e o ecrã recebe texto traduzido", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    const { result } = renderHook(() => useMeusEquipamentos(), { wrapper: envolver });
    await waitFor(() => expect(result.current.estado).toBe("erro"));
    expect(m.captura).toHaveBeenCalledTimes(1);
    expect(result.current.mensagem).toBeTruthy();
    expect(result.current.mensagem).not.toMatch(/boom/);
  });

  it("a chave da leitura começa por «ativos-meus» (uma escrita que a invalide refaz a lista)", () => {
    expect(CHAVE_MEUS_EQUIPAMENTOS).toBe("ativos-meus");
  });
});

describe("useReportarAvaria", () => {
  it("chama rpc_patrimonio_avaria_reportar com a organização, o ativo e a descrição, e devolve quantas pessoas foram avisadas", async () => {
    m.rpc.mockResolvedValue({ data: { id: "a1", reportado: true, avisados: 2 }, error: null });
    const { result } = renderHook(() => useReportarAvaria(), { wrapper: envolver });
    const r = await result.current.reportar("a1", "Não liga");
    expect(m.rpc).toHaveBeenCalledWith("rpc_patrimonio_avaria_reportar", { p_organization_id: "org-1", p_ativo_id: "a1", p_descricao: "Não liga" });
    expect(r).toEqual({ ok: true, avisados: 2 });
  });

  it("sem organização não chama a base e diz porquê", async () => {
    m.empresa = null;
    const { result } = renderHook(() => useReportarAvaria(), { wrapper: envolver });
    const r = await result.current.reportar("a1", "Não liga");
    expect(r.ok).toBe(false);
    expect(r.mensagem).toBeTruthy();
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("o ATV84 mostra o texto próprio (na língua do ecrã) e nunca o DETAIL em bruto; não é defeito", async () => {
    m.rpc.mockResolvedValue(erroBase("ATV84", "Este equipamento não está atribuído a si."));
    const { result } = renderHook(() => useReportarAvaria(), { wrapper: envolver });
    const r = await result.current.reportar("a1", "Não liga");
    expect(r).toMatchObject({ ok: false, codigo: "ATV84" });
    expect(r.mensagem).toBe(ativosPatrimonioTranslations.pt["ativos.erro.ATV84"]);
    expect(m.captura).not.toHaveBeenCalled();
    window.localStorage.setItem("language", "en");
    const en = renderHook(() => useReportarAvaria(), { wrapper: envolver });
    const re = await en.result.current.reportar("a1", "Não liga");
    expect(re.mensagem).toBe(ativosPatrimonioTranslations.en["ativos.erro.ATV84"]);
    expect(re.mensagem).not.toBe(r.mensagem);
  });

  it("depois de reportar, e em ATV84, a lista dos equipamentos refaz-se (sem esperar por ela); noutros erros não", async () => {
    const meus = vi.fn();
    m.rpc.mockImplementation((nome: string) => (nome === "rpc_patrimonio_meus" ? meus() : Promise.resolve({ data: { avisados: 1 }, error: null })));
    meus.mockResolvedValue({ data: RESPOSTA, error: null });
    const { result } = renderHook(() => ({ lista: useMeusEquipamentos(), avaria: useReportarAvaria() }), { wrapper: envolver });
    await waitFor(() => expect(result.current.lista.estado).toBe("ok"));
    expect(meus).toHaveBeenCalledTimes(1);

    // A refeita pode demorar para sempre: o resultado da avaria não espera por ela.
    meus.mockReturnValue(new Promise(() => undefined));
    const ok = await result.current.avaria.reportar("a1", "Não liga");
    expect(ok.ok).toBe(true);
    await waitFor(() => expect(meus).toHaveBeenCalledTimes(2));

    m.rpc.mockImplementation((nome: string) => (nome === "rpc_patrimonio_meus" ? meus() : Promise.resolve(erroBase("ATV84", "Este equipamento não está atribuído a si."))));
    const atv = await result.current.avaria.reportar("a1", "Não liga");
    expect(atv).toMatchObject({ ok: false, codigo: "ATV84" });
    await waitFor(() => expect(meus).toHaveBeenCalledTimes(3));

    // Um limite de ritmo não diz nada sobre a lista: não a refaz.
    m.rpc.mockImplementation((nome: string) => (nome === "rpc_patrimonio_meus" ? meus() : Promise.resolve(erroBase("ATV33", "Demasiados avisos"))));
    await result.current.avaria.reportar("a1", "Não liga");
    await new Promise((r) => setTimeout(r, 30));
    expect(meus).toHaveBeenCalledTimes(3);
  });

  it("o limite de ritmo (ATV33) tem texto próprio das avarias, não o das correções", async () => {
    m.rpc.mockResolvedValue(erroBase("ATV33", "Demasiados avisos de avaria na última hora. Tente mais tarde."));
    const { result } = renderHook(() => useReportarAvaria(), { wrapper: envolver });
    const r = await result.current.reportar("a1", "Não liga");
    expect(r).toMatchObject({ ok: false, codigo: "ATV33" });
    expect(r.mensagem).toMatch(/avaria/i);
    expect(r.mensagem).not.toMatch(/correções/);
  });

  it("uma recusa (42501) diz que falta a permissão e a RPC por aplicar diz que ainda não está disponível; nenhuma é defeito; um defeito vai para o registo", async () => {
    m.rpc.mockResolvedValue(erroBase("insufficient_privilege", null, "42501"));
    const { result } = renderHook(() => useReportarAvaria(), { wrapper: envolver });
    expect((await result.current.reportar("a1", "Não liga")).ok).toBe(false);
    m.rpc.mockResolvedValue(erroBase("Could not find the function", null, "PGRST202"));
    expect((await result.current.reportar("a1", "Não liga")).ok).toBe(false);
    expect(m.captura).not.toHaveBeenCalled();
    m.rpc.mockResolvedValue(erroBase("boom", null, "XX000"));
    const r = await result.current.reportar("a1", "Não liga");
    expect(r.ok).toBe(false);
    expect(r.mensagem).not.toMatch(/boom/);
    expect(m.captura).toHaveBeenCalledTimes(1);
  });

  it("uma exceção ao chamar nunca lança: devolve o texto geral e regista o defeito", async () => {
    m.rpc.mockRejectedValue(new Error("rede"));
    const { result } = renderHook(() => useReportarAvaria(), { wrapper: envolver });
    const r = await result.current.reportar("a1", "Não liga");
    expect(r.ok).toBe(false);
    expect(r.mensagem).not.toMatch(/rede/);
    expect(m.captura).toHaveBeenCalledTimes(1);
  });
});
