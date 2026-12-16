// BMG-Services (fase 2): Parâmetros do Método BMG ligados a bmg_ler_metodo. Valores reais da versão, só o rascunho se edita
// (bmg.metodo.editar) e guarda só o que mudou, nova versão só sem rascunho, validar só com bmg.metodo.validar e com confirmação,
// aviso enquanto não houver versão validada, e a lista de versões.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { ParametrosPagina } from "./ParametrosPagina";
import type { MetodoLido, VersaoMetodo } from "@/hooks/bmg/tiposF2";

const m = () => ({ mutate: vi.fn(), mutateAsync: vi.fn().mockResolvedValue(null), isPending: false });
const est = vi.hoisted(() => ({ dados: null as unknown, versoesPedidas: [] as unknown[], h: {} as Record<string, { mutate: ReturnType<typeof vi.fn>; mutateAsync: ReturnType<typeof vi.fn>; isPending: boolean }> }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "o1", name: "BMGest" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ loading: false, hasPermission: () => true }) }));
vi.mock("@/hooks/bmg/useMetodo", () => ({
  useMetodo: (v: unknown) => { est.versoesPedidas.push(v); return { dados: est.dados, carregando: false, emPreparacao: false, erro: null, recarregar: vi.fn() }; },
  useCriarVersaoMetodo: () => est.h.criar, useGuardarParametros: () => est.h.guardar, useGuardarPacotesDef: () => est.h.pacotes,
  useValidarMetodo: () => est.h.validar, useApagarVersaoMetodo: () => est.h.apagar,
}));

const versao = (estado: VersaoMetodo["estado"], n = 1): VersaoMetodo => ({
  id: `v${n}`, versao: n, estado, nota: null, validado_por_nome: estado === "rascunho" ? null : "Direção BMG", validado_em: estado === "rascunho" ? null : "2026-12-10T10:00:00Z",
  substituida_em: null, demo: true, organization_id: "o1", created_at: "2026-12-01", em_falta: 0,
  parametros: [
    { chave: "margemAlvo", grupo: "Margens", rotulo: "Margem-alvo", unidade: "%", minimo: 0, maximo: 80, valor: 35 },
    { chave: "piso", grupo: "Margens", rotulo: "Piso de margem", unidade: "%", minimo: 0, maximo: 80, valor: 30 },
    { chave: "semanasMes", grupo: "Cobertura e calendário", rotulo: "Semanas por mês", unidade: "", minimo: 4, maximo: 5, valor: 4.33 },
  ],
  pacotes: [
    { nivel: "Good", nome: "Good", modo: "automatica", servicos: ["S3"], descricao: "FM e o serviço principal." },
    { nivel: "Better", nome: "Better", modo: "escolhida", servicos: ["S3", "S2"], descricao: null },
    { nivel: "Best", nome: "Best", modo: "automatica", servicos: ["S3", "S2", "S4"], descricao: null },
  ],
});
const lido = (v: VersaoMetodo, x: Partial<MetodoLido> = {}): MetodoLido => ({
  em_vigor: v.id, validada: v.estado === "validada", versao: v, pode_editar: true, pode_validar: true,
  versoes: [{ id: v.id, versao: v.versao, estado: v.estado, nota: null, validado_por_nome: v.validado_por_nome, validado_em: v.validado_em, substituida_em: null, demo: true }],
  ...x,
});

const desenhar = () => render(<MemoryRouter><ParametrosPagina /></MemoryRouter>);
beforeEach(() => { for (const k of ["criar", "guardar", "pacotes", "validar", "apagar"]) est.h[k] = m(); est.versoesPedidas = []; });
afterEach(cleanup);

describe("Parâmetros do Método BMG", () => {
  it("versão validada: valores reais, só de leitura, sem guardar; «Nova versão» disponível", () => {
    est.dados = lido(versao("validada"));
    desenhar();
    const grupos = screen.getByTestId("bmg-parametros-grupos");
    expect(within(grupos).getByRole("region", { name: "Margens" })).toBeTruthy();
    const alvo = screen.getByLabelText("Margem-alvo") as HTMLInputElement;
    expect(alvo.value).toBe("35");
    expect(alvo.readOnly).toBe(true);
    expect((screen.getByLabelText("Semanas por mês") as HTMLInputElement).value).toBe("4,33");
    expect(screen.queryByRole("button", { name: /Guardar parâmetros/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Validar esta versão/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Editar pacotes/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Nova versão/ }));
    expect(est.h.criar!.mutate).toHaveBeenCalledTimes(1);
  });

  it("rascunho: edita e guarda só o que mudou; fora dos limites não guarda", () => {
    est.dados = lido(versao("rascunho", 2), { validada: false });
    desenhar();
    expect(screen.getByText(/Ainda não há uma versão validada pela Direção/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Nova versão/ })).toBeNull();
    const piso = screen.getByLabelText("Piso de margem") as HTMLInputElement;
    expect(piso.readOnly).toBe(false);
    fireEvent.change(piso, { target: { value: "95" } });
    expect((screen.getByRole("button", { name: /Guardar parâmetros/ }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(piso, { target: { value: "28,5" } });
    fireEvent.click(screen.getByRole("button", { name: /Guardar parâmetros/ }));
    expect(est.h.guardar!.mutate).toHaveBeenCalledWith({ versao: "v2", valores: { piso: 28.5 } });
  });

  it("validar: só com a permissão, com confirmação, e envia a nota", async () => {
    est.dados = lido(versao("rascunho", 2), { pode_validar: false });
    desenhar();
    expect(screen.queryByRole("button", { name: /Validar esta versão/ })).toBeNull();
    expect(screen.getByText("Só a Direção valida uma versão.")).toBeTruthy();
    cleanup();
    est.dados = lido(versao("rascunho", 2));
    desenhar();
    fireEvent.click(screen.getByRole("button", { name: /Validar esta versão/ }));
    expect(est.h.validar!.mutateAsync).not.toHaveBeenCalled();
    const dlg = screen.getByRole("dialog");
    fireEvent.change(within(dlg).getByLabelText(/Nota/), { target: { value: "Valores de 2027" } });
    fireEvent.click(within(dlg).getByRole("button", { name: /Validar esta versão/ }));
    expect(est.h.validar!.mutateAsync).toHaveBeenCalledWith({ versao: "v2", nota: "Valores de 2027" });
  });

  it("sem bmg.metodo.editar: o rascunho fica só de leitura e não há nova versão nem pacotes", () => {
    est.dados = lido(versao("rascunho", 2), { pode_editar: false, pode_validar: false });
    desenhar();
    expect((screen.getByLabelText("Margem-alvo") as HTMLInputElement).readOnly).toBe(true);
    expect(screen.queryByRole("button", { name: /Nova versão|Editar pacotes|Apagar rascunho|Guardar parâmetros/ })).toBeNull();
  });

  it("composição dos pacotes: FM sempre, automática ou escolhida; editar pacotes no rascunho envia os 3", async () => {
    est.dados = lido(versao("rascunho", 2));
    desenhar();
    const lista = screen.getByRole("list", { name: "Composição dos pacotes" });
    const pk = within(lista).getAllByRole("listitem");
    expect(pk.map((p) => p.getAttribute("data-pacote"))).toEqual(["Good", "Better", "Best"]);
    for (const p of pk) expect(within(p).getByText("Facility Management")).toBeTruthy();
    expect(within(pk[0]!).getByText("+ 1.º serviço pedido")).toBeTruthy();
    expect(within(pk[1]!).getByText("BM24")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Editar pacotes/ }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Guardar pacotes" }));
    expect(est.h.pacotes!.mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ versao: "v2", pacotes: expect.arrayContaining([expect.objectContaining({ nivel: "Better", modo: "escolhida" })]) }));
  });

  it("lista de versões: ver outra versão pede-a ao servidor", () => {
    const v = versao("validada");
    est.dados = lido(v, { versoes: [...lido(v).versoes, { id: "v0", versao: 0, estado: "substituida", nota: "antiga", validado_por_nome: "X", validado_em: "2026-11-01", substituida_em: "2026-12-10", demo: false }] });
    desenhar();
    const t = screen.getByRole("table", { name: "Versões dos parâmetros do Método BMG" });
    fireEvent.click(within(t).getByRole("button", { name: /Ver a versão 0/ }));
    expect(est.versoesPedidas[est.versoesPedidas.length - 1]).toBe("v0");
  });
});
