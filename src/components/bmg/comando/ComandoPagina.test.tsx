// O ecrã do Comando e o botão «decisões», com o rpcBmg simulado: aprovar grava, anular repõe, uma leitura que falha é dita.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const estado = vi.hoisted(() => ({ rpc: vi.fn(), toast: vi.fn(), perms: new Set<string>(), aprovado: false, ausencias: true }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "o1", name: "BMClean" }, companies: [], isLoading: false }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ loading: false, hasPermission: (p: string) => estado.perms.has(p) }) }));
vi.mock("@/hooks/use-toast", () => ({ toast: estado.toast, useToast: () => ({ toast: estado.toast }) }));
vi.mock("@/hooks/bmg/rpcBmg", async (orig) => ({ ...(await orig<typeof import("@/hooks/bmg/rpcBmg")>()), rpcBmg: estado.rpc }));

import { limparFeitos } from "@/hooks/bmg/useComando";
import { diaLisboa } from "../equipas/regrasDistribuicao";
import { BotaoDecisoes } from "./BotaoDecisoes";
import { ComandoPagina } from "./ComandoPagina";

const HOJE = diaLisboa();
const pagina = (itens: unknown[]) => ({ total: itens.length, limite: 200, offset: 0, itens });
const TODOS = [1, 2, 3, 4, 5, 6, 7].map((dia_semana) => ({ dia_semana, hora_inicio: "00:00", hora_fim: "23:59", nao_trabalha: false }));
const pessoa = (id: string) => ({ pessoa_id: id, nome: `${id} Lopes`, primeiro_nome: null, cargo: null, telefone: null, email: null, horario: TODOS, horas_semanais: 40, oficios: ["Limpeza"], edificios: [], blocos_semana: 0, carga_pct: 0, certificacao: null });

beforeAll(() => { globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver; });
beforeEach(() => {
  localStorage.clear(); limparFeitos(); estado.aprovado = false; estado.ausencias = true;
  estado.perms = new Set(["bmg.equipas.editar", "bmg.edificios.ver", "bmg.ocorrencias.ver", "bmg.tarefas.validar"]);
  estado.toast.mockReset(); estado.rpc.mockReset();
  estado.rpc.mockImplementation(async (nome: string, p: Record<string, unknown>) => {
    switch (nome) {
      case "bmg_ler_carteira": return pagina([{ id: "e1", nome: "Edifício Sol", lat: null, lng: null, organization_id: "o1", empresas: [], servicos: [], maquete: null }]);
      case "bmg_ler_equipas": return { organization_id: "o1", empresa: "BMClean", hoje: HOJE, semana_inicio: HOJE, pessoas: [pessoa("Ana"), pessoa("Bia")], permissoes: { editar: true } };
      case "bmg_ler_servicos": return { afetacoes: [], servicos: [{ tipo: "limpeza", ref_id: "l1", edificio_id: "e1", edificio_nome: "Edifício Sol", organization_id: "o1", empresa_nome: "BMClean", titulo: "Lavar o hall", detalhe: null,
        pessoa_id: estado.aprovado ? "Ana" : null, pessoa_nome: null, frequencia_dias: 7, dia_semana: null, hora_inicio: null, hora_fim: null, proxima: HOJE, atraso: false, pode_atribuir: true }] };
      case "bmg_ler_agenda": return { hoje: HOJE, inicio: p.p_inicio, dias: [], pessoas: [], blocos: [] };
      case "bmg_ler_ausencias": if (!estado.ausencias) throw new Error("falhou"); return [];
      case "bmg_ler_ocorrencias": return pagina([]);
      case "bmg_ler_operacao_carteira": return { hoje: HOJE, edificios: [] };
      case "bmg_ler_prazos_contratos": return [];
      case "bmg_contar_por_validar": return 2;
      case "bmg_atribuir_servico": estado.aprovado = p.p_pessoa !== null; return null;
      default: throw new Error(`rpc inesperado ${nome}`);
    }
  });
});
afterEach(cleanup);

const desenhar = (no: JSX.Element) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter>{no}</MemoryRouter></QueryClientProvider>);
const escritas = () => estado.rpc.mock.calls.filter(([n]) => n === "bmg_atribuir_servico").map(([, p]) => p);

describe("Comando", () => {
  it("propõe, só grava ao aprovar, e anular repõe", async () => {
    desenhar(<ComandoPagina />);
    const cartao = await screen.findByTestId("decisao-livres");
    expect(escritas()).toEqual([]);
    fireEvent.click(within(cartao).getByRole("button", { name: "Aprovar" }));
    await waitFor(() => expect(screen.queryByTestId("decisao-livres")).toBeNull());
    expect(escritas()).toEqual([{ p_tipo: "limpeza", p_ref: "l1", p_pessoa: "Ana" }]);
    fireEvent.click(await screen.findByRole("button", { name: "Anular a última" }));
    await screen.findByTestId("decisao-livres");
    expect(escritas()[1]).toEqual({ p_tipo: "limpeza", p_ref: "l1", p_pessoa: null });
  });
  it("trocar a pessoa grava a escolhida", async () => {
    desenhar(<ComandoPagina />);
    const cartao = await screen.findByTestId("decisao-livres");
    fireEvent.click(within(cartao).getByRole("button", { name: "Ver e ajustar" }));
    fireEvent.change(within(cartao).getByLabelText("Quem faz: Lavar o hall, Edifício Sol"), { target: { value: "Bia" } });
    fireEvent.click(within(cartao).getByRole("button", { name: "Aprovar" }));
    await waitFor(() => expect(escritas()).toEqual([{ p_tipo: "limpeza", p_ref: "l1", p_pessoa: "Bia" }]));
  });
  it("se o servidor recusar diz porquê e não conta como feito", async () => {
    const antes = estado.rpc.getMockImplementation()!;
    estado.rpc.mockImplementation(async (n: string, p: Record<string, unknown>) => { if (n === "bmg_atribuir_servico") throw new Error("recusado"); return antes(n, p); });
    desenhar(<ComandoPagina />);
    fireEvent.click(within(await screen.findByTestId("decisao-livres")).getByRole("button", { name: "Aprovar" }));
    await waitFor(() => expect(estado.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Não foi possível aplicar", variant: "destructive" })));
    expect(screen.queryByText("O que já foi feito")).toBeNull();
  });
  it("mostra a ligação a Por validar; sem essa permissão nem pergunta", async () => {
    desenhar(<ComandoPagina />);
    expect(within(await screen.findByTestId("decisao-validar")).getByRole("link", { name: /Abrir a lista/ }).getAttribute("href")).toBe("/edificios/por-validar");
    cleanup(); estado.perms.delete("bmg.tarefas.validar"); estado.perms.delete("bmg.ocorrencias.ver"); estado.rpc.mockClear();
    desenhar(<ComandoPagina />);
    await screen.findByTestId("decisao-livres");
    expect(screen.queryByTestId("decisao-validar")).toBeNull();
    expect(estado.rpc.mock.calls.some(([n]) => n === "bmg_contar_por_validar" || n === "bmg_ler_ocorrencias")).toBe(false);
  });
  it("uma leitura que falha é dita e o resto continua", async () => {
    estado.ausencias = false;
    desenhar(<ComandoPagina />);
    await screen.findByTestId("decisao-livres", {}, { timeout: 4000 });
    expect(screen.getByRole("status").textContent).toContain("as ausências do RH");
  });
  it("pôr de lado esconde e pode voltar", async () => {
    desenhar(<ComandoPagina />);
    fireEvent.click(await screen.findByRole("button", { name: "Pôr de lado: 1 serviço por atribuir" }));
    expect(screen.queryByTestId("decisao-livres")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Voltar a mostrar" }));
    expect(screen.getByTestId("decisao-livres")).toBeTruthy();
  });
});

describe("botão «decisões»", () => {
  it("num edifício conta só as dele; sem permissão não aparece nem lê nada", async () => {
    desenhar(<BotaoDecisoes edificio={{ id: "e1", nome: "Edifício Sol" }} />);
    fireEvent.click(await screen.findByRole("button", { name: "1 decisão aqui" }, { timeout: 4000 }));
    expect(await screen.findByText("Decisões em Edifício Sol")).toBeTruthy();
    cleanup(); estado.perms.clear(); estado.rpc.mockClear();
    desenhar(<BotaoDecisoes />);
    await new Promise((r) => setTimeout(r, 900));
    expect(screen.queryByTestId("bmg-botao-decisoes")).toBeNull();
    expect(estado.rpc).not.toHaveBeenCalled();
  });
});
