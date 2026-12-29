import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Frio } from "./regrasColdCalls";
const m = vi.hoisted(() => ({ frios: null as unknown, chamada: vi.fn(), pedir: vi.fn(), mae: true, parou: false, ver: vi.fn() }));
vi.mock("@/hooks/bms/useBms", () => ({ useEscopoBms: () => ({ org: "o", ehMae: m.mae, pronto: true }), mensagemErro: (e: Error) => e.message }));
vi.mock("@/hooks/bms/useColdCallsBms", () => {
  const escreve = { mutateAsync: vi.fn(), isPending: false };
  return {
    useFrios: () => ({ data: m.frios, error: null }), useEstadoFrios: () => ({ data: { gastos: 295, limite: 300, pode_limite: false, hoje: 3 } }), useChamadasFrias: () => ({ data: [] }), useTelemoveisAChegar: () => ({ erro: null, parou: m.parou, aVer: false, ver: m.ver }), useApolloLigado: () => ({ data: false }),
    useChamadaFria: () => ({ mutateAsync: m.chamada, isPending: false }), usePedirContacto: () => ({ mutateAsync: m.pedir, isPending: false }), useGravarFrio: () => escreve, useTirarFrio: () => escreve, useLimiteApollo: () => escreve, useJuntarFrios: () => escreve, procurarNoApollo: vi.fn(),
  };
});
import { PaginaColdCalls } from "./PaginaColdCalls";
const f = (id: string, x: Partial<Frio> = {}): Frio => ({ id, apollo_id: null, nome: id, cargo: null, empresa: "Hotel", empresa_site: null, empresa_telefone: null, setor: null, trabalhadores: null, cidade: null, telefone: "912345678", email: null, linkedin: null, notas: null, estado: "por_ligar", chamadas: 0, ultima_chamada_em: null, proximo_contacto: null, negocio_id: null, tem_email: null, tem_telemovel: null, revelado_em: null, telemovel: "nao_pedido", created_at: `2026-12-0${id.length}T10:00:00Z`, ...x });
const abrir = (v = "") => render(<QueryClientProvider client={new QueryClient()}><MemoryRouter initialEntries={[`/bmg/cold-calls${v}`]}><PaginaColdCalls /></MemoryRouter></QueryClientProvider>);
beforeEach(() => { m.mae = true; m.frios = [f("Ana"), f("Rita")]; m.chamada.mockReset().mockResolvedValue("n1"); m.pedir.mockReset().mockResolvedValue({ encontrou: true, a_chegar: false }); window.scrollTo = vi.fn() as never; });
describe("cold calls", () => {
  it("liga ao primeiro da fila e regista a chamada com o dia", async () => {
    abrir(); expect(screen.getByRole("link", { name: /Ligar a Ana/ })).toHaveAttribute("href", "tel:+351912345678");
    fireEvent.click(screen.getByRole("button", { name: "Não atendeu" })); await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Gravar e seguir" })); });
    expect(m.chamada).toHaveBeenCalledWith({ id: "Ana", resultado: "nao_atendeu", nota: "", volta: expect.stringMatching(/^\d{4}-\d\d-\d\d$/) });
  });
  it("com interesse não pede dia e mostra a lead", async () => {
    abrir(); fireEvent.click(screen.getByRole("button", { name: "Tem interesse" })); await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Criar a lead" })); });
    expect(m.chamada.mock.calls[0]![0]).toMatchObject({ resultado: "interessado", volta: null }); expect(screen.getByRole("status")).toHaveTextContent("«Hotel» já é uma lead");
  });
  it("saltar passa ao seguinte e o saltado fica para o fim", () => { abrir(); fireEvent.click(screen.getByRole("button", { name: /Saltar/ })); expect(screen.getByRole("heading", { name: "Rita" })).toBeInTheDocument(); fireEvent.click(screen.getByRole("button", { name: /Saltar/ })); expect(screen.getByRole("heading", { name: "Ana" })).toBeInTheDocument(); });
  it("sem créditos que cheguem, o telemóvel não se pede; o email sim", async () => {
    m.frios = [f("Ana", { apollo_id: "a".repeat(24), telefone: null, empresa_telefone: "213000000" })]; abrir();
    expect(screen.getByRole("button", { name: /telemóvel/ })).toBeDisabled(); await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Pedir o email/ })); }); expect(m.pedir).toHaveBeenCalledWith({ frio: "Ana", telemovel: false });
  });
  it("sem o SQL, sem a chave e numa subempresa diz o que se passa", () => {
    m.frios = null; const a = abrir(); expect(screen.getByText(/BMG 56/)).toBeInTheDocument(); a.unmount(); m.frios = []; const b = abrir(); expect(screen.getByText(/APOLLO_API_KEY/)).toBeInTheDocument(); b.unmount(); m.mae = false; abrir(); expect(screen.getByText(/são da BMG Services/)).toBeInTheDocument();
  });
  it("quem já tem a conversa fechada ainda pode pedir para não ser contactado", async () => {
    m.frios = [f("Ana", { estado: "interessado" })]; abrir("?v=lista"); fireEvent.click(screen.getByRole("button", { name: /Fechados/ })); fireEvent.click(screen.getByRole("button", { name: /Ana/ })); const j = within(screen.getByRole("dialog"));
    fireEvent.click(j.getByRole("button", { name: "Não voltar a ligar" })); expect(m.chamada).not.toHaveBeenCalled(); await act(async () => { fireEvent.click(j.getByRole("button", { name: /não ligar mais/ })); }); expect(m.chamada.mock.calls[0]![0]).toMatchObject({ id: "Ana", resultado: "nao_ligar" });
  });
  it("quando deixa de perguntar pelo telemóvel, há um botão para ver", () => { m.parou = true; m.frios = [f("Ana", { apollo_id: "a".repeat(24), telemovel: "a_chegar", empresa_telefone: "213000000", telefone: null })]; abrir(); fireEvent.click(screen.getByRole("button", { name: "Ver se já chegou" })); expect(m.ver).toHaveBeenCalled(); m.parou = false; });
  it("na lista, quem pediu para não ser contactado não se pode ligar nem corrigir", () => { m.frios = [f("Ana", { estado: "nao_ligar" })]; abrir("?v=lista"); fireEvent.click(screen.getByRole("button", { name: /Fechados/ })); fireEvent.click(screen.getByRole("button", { name: /Ana/ })); const j = within(screen.getByRole("dialog")); expect(j.queryByRole("link", { name: /Ligar/ })).toBeNull(); expect(j.queryByRole("button", { name: "Corrigir" })).toBeNull(); });
});
