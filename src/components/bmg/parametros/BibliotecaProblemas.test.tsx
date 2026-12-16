// BMG-Services (F2e, 16/12): a biblioteca de problemas típicos (Parâmetros › «Problemas típicos»), ligada a bmg_diag_bib_*.
// O rascunho edita-se (gravação automática, só a chave alterada), validar só para a Direção (bmg.metodo.validar), versões
// validadas e quem só pode ver leem sem controlos de edição, e o separador abre-se pelo endereço (?sep=problemas).
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { BibliotecaProblemas } from "./BibliotecaProblemas";
import { ParametrosPagina } from "./ParametrosPagina";
import type { BibliotecaLida, VersaoBib } from "@/hooks/bmg/tiposDiag";

type Fn = Mock<(...a: unknown[]) => unknown>;
const rpc = vi.hoisted(() => ({ fn: null as unknown as Fn, toast: null as unknown as Fn }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/bmg/rpcBmg", async (original) => ({ ...(await original<typeof import("@/hooks/bmg/rpcBmg")>()), rpcBmg: (...a: unknown[]) => rpc.fn(...a) }));
vi.mock("@/hooks/use-toast", () => ({ toast: (...a: unknown[]) => rpc.toast(...a), useToast: () => ({ toasts: [] }) }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "o1", name: "BMGest" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ loading: false, hasPermission: () => true }) }));

const versao = (estado: VersaoBib["estado"], n = 1): VersaoBib => ({
  id: `b${n}`, versao: n, estado, nota: null, validado_por_nome: estado === "rascunho" ? null : "Direção BMG", validado_em: estado === "rascunho" ? null : "2026-12-16T10:00:00Z",
  substituida_em: null, demo: true,
  itens: [
    { id: "i1", codigo: "p_elevador", titulo: "Elevador parado sem resposta", area: "manutencao", gravidade: "alta", servico: "S2", solucao: "Manutenção preventiva", resultado: "Resposta em 4 h", regras: { servicos: ["S2"] }, ordem: 1, leads: 3 },
    { id: "i2", codigo: "p_atrio", titulo: "Átrio sujo", area: "limpeza", gravidade: "media", servico: null, solucao: null, resultado: null, regras: {}, ordem: 2, leads: 0 },
  ],
  problemas: estado === "rascunho" ? [{ codigo: "incompleto", item: "p_atrio", texto: "«Átrio sujo»: precisa do serviço que o resolve, da solução e do resultado sugeridos." }] : [],
});
const lido = (v: VersaoBib, x: Partial<BibliotecaLida> = {}): BibliotecaLida => ({
  em_vigor: v.estado === "validada" ? v.id : "b1", rascunho: v.estado === "rascunho" ? v.id : null,
  versoes: [{ id: v.id, versao: v.versao, estado: v.estado, nota: null, validado_por_nome: v.validado_por_nome, validado_em: v.validado_em, substituida_em: null, demo: true, itens: v.itens.length }],
  versao: v, opcoes: null, pode_editar: true, pode_validar: true, ...x,
});

let bib: BibliotecaLida;
const arvore = (n: JSX.Element, rota = "/") => (
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <MemoryRouter initialEntries={[rota]}><div className="bmg-mod">{n}</div></MemoryRouter>
  </QueryClientProvider>
);
const chamadas = (nome: string) => rpc.fn.mock.calls.filter((c) => c[0] === nome);

beforeEach(() => {
  bib = lido(versao("rascunho", 2));
  rpc.toast = vi.fn<(...a: unknown[]) => unknown>();
  rpc.fn = vi.fn<(...a: unknown[]) => unknown>().mockImplementation(async (nome: unknown) => {
    if (nome === "bmg_diag_bib_ler") return bib;
    if (nome === "bmg_quest_ler") return { variaveis: [], versoes: [], versao: null, em_vigor: null, rascunho: null, pode_editar: true, pode_validar: true };
    return null;
  });
});
afterEach(cleanup);

describe("Biblioteca de problemas típicos", () => {
  it("rascunho: lista, o que falta para validar, editar grava só a chave alterada", async () => {
    render(arvore(<BibliotecaProblemas />));
    const lista = await screen.findByRole("list", { name: "Problemas típicos" });
    expect(within(lista).getByText("Elevador parado sem resposta")).toBeTruthy();
    expect(screen.getByTestId("bmg-diag-bib-problemas").textContent).toMatch(/Átrio sujo/);
    fireEvent.click(within(lista).getByRole("button", { name: /Átrio sujo/, expanded: false }));
    const grupo = await screen.findByRole("group", { name: "Serviço que resolve" });
    fireEvent.click(within(grupo).getByRole("button", { name: /S3 Limpeza/ }));
    await waitFor(() => expect(chamadas("bmg_diag_bib_guardar_item")).toHaveLength(1));
    expect(chamadas("bmg_diag_bib_guardar_item")[0]![1]).toEqual({ p_versao: "b2", p_dados: { id: "i2", servico: "S3" } });
  });

  it("regras de sugestão: um nicho grava as regras do problema típico", async () => {
    render(arvore(<BibliotecaProblemas />));
    const lista = await screen.findByRole("list", { name: "Problemas típicos" });
    fireEvent.click(within(lista).getByRole("button", { name: /Elevador parado/, expanded: false }));
    fireEvent.click(await screen.findByRole("button", { name: "Corporate" }));
    await waitFor(() => expect(chamadas("bmg_diag_bib_guardar_item")).toHaveLength(1));
    expect(chamadas("bmg_diag_bib_guardar_item")[0]![1]).toEqual({ p_versao: "b2", p_dados: { id: "i1", regras: { nichos: ["Corporate"], servicos: ["S2"] } } });
  });

  it("a Direção valida (com confirmação)", async () => {
    render(arvore(<BibliotecaProblemas />));
    fireEvent.click(await screen.findByRole("button", { name: "Validar biblioteca" }));
    fireEvent.click(await screen.findByRole("button", { name: "Validar biblioteca" }));
    await waitFor(() => expect(chamadas("bmg_diag_bib_validar")).toHaveLength(1));
    expect(chamadas("bmg_diag_bib_validar")[0]![1]).toEqual({ p_versao: "b2", p_nota: null });
  });

  it("quem não é da Direção não valida: sem botão e com o aviso", async () => {
    bib = lido(versao("rascunho", 2), { pode_validar: false });
    render(arvore(<BibliotecaProblemas />));
    await screen.findByRole("list", { name: "Problemas típicos" });
    expect(screen.queryByRole("button", { name: /Validar/ })).toBeNull();
    expect(screen.getByTestId("bmg-diag-bib-so-direcao").textContent).toMatch(/Só a Direção valida/);
    // mas edita o rascunho
    expect(screen.getByLabelText("Novo problema típico")).toBeTruthy();
  });

  it("quem só pode ver lê a versão em vigor sem controlos de edição", async () => {
    bib = lido(versao("validada", 1), { pode_editar: false, pode_validar: false, versoes: [] });
    render(arvore(<BibliotecaProblemas />));
    const lista = await screen.findByRole("list", { name: "Problemas típicos" });
    expect(screen.queryByRole("button", { name: /Novo rascunho|Validar|Apagar|Subir|Arrastar/ })).toBeNull();
    expect(screen.queryByLabelText("Novo problema típico")).toBeNull();
    fireEvent.click(within(lista).getByRole("button", { name: /Elevador parado/, expanded: false }));
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(screen.getByText("Manutenção preventiva")).toBeTruthy();
  });

  it("versão validada com permissão de editar: só leitura e «Novo rascunho»", async () => {
    bib = lido(versao("validada", 1));
    render(arvore(<BibliotecaProblemas />));
    fireEvent.click(await screen.findByRole("button", { name: "Novo rascunho" }));
    await waitFor(() => expect(chamadas("bmg_diag_bib_criar_rascunho")).toHaveLength(1));
    expect(screen.queryByLabelText("Novo problema típico")).toBeNull();
  });

  it("Parâmetros: o separador «Problemas típicos» abre pelo endereço", async () => {
    render(arvore(<ParametrosPagina />, "/edificios/parametros?sep=problemas"));
    expect(await screen.findByTestId("bmg-parametros-problemas")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Problemas típicos" }).getAttribute("aria-pressed")).toBe("true");
    expect(await screen.findByTestId("bmg-diag-biblioteca")).toBeTruthy();
  });
});
