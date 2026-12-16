// BMG-Services (fase 5): a gestão do Portal do cliente ligada à base. As RPC passam pelo supabase simulado (os hooks são os reais),
// para provar o nome e os parâmetros de cada chamada. «Convidar» chama a Edge Function bmg-portal e, se ela falhar (ex.: ainda não
// publicada), o toast mostra a mensagem e o botão continua lá. Revogar e recusar pedem confirmação (e motivo/resposta).
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { prepararRadixNoJsdom } from "@/test/radixJsdomTeste";
import type { AcessoPortal, LeituraPortal, LeituraPortalAcessos, PedidoPortalGestao } from "@/hooks/bmg/tiposF5";
import { PortalPagina } from "./PortalPagina";

const estado = vi.hoisted(() => ({
  rpc: vi.fn(),
  invoke: vi.fn(),
  toast: vi.fn(),
  respostas: {} as Record<string, unknown>,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (nome: string, params: unknown) => {
      estado.rpc(nome, params);
      const r = estado.respostas[nome];
      if (r instanceof Error) return Promise.resolve({ data: null, error: { message: r.message, code: "P0001" } });
      return Promise.resolve({ data: r ?? null, error: null });
    },
    functions: { invoke: (...a: unknown[]) => estado.invoke(...a) },
  },
}));
vi.mock("@/hooks/use-toast", () => ({ toast: (...a: unknown[]) => estado.toast(...a), useToast: () => ({ toast: estado.toast }) }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "o1", name: "BMGest" } }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ loading: false, hasPermission: () => true }) }));
vi.mock("@/hooks/bmg/useEdificios", () => ({
  useCarteira: () => ({ edificios: [{ id: "e1", nome: "República 50", maquete: null }], total: 1, carregando: false, emPreparacao: false, erro: null, recarregar: vi.fn() }),
}));

const acesso = (p: Partial<AcessoPortal>): AcessoPortal => ({
  id: "u1", nome: "Helena Marques", email: "helena@exemplo.pt", telefone: "+351 912 345 678", entidade: "Administração República 50", cargo: "Administradora",
  pode_aprovar: true, estado: "ativo", tem_conta: true, convidado_em: "2026-12-01T10:00:00Z", conta_ligada_em: "2026-12-01T10:05:00Z",
  ultimo_acesso_em: "2026-12-15T09:00:00Z", privacidade_em: "2026-12-01T10:06:00Z", revogado_em: null, revogado_motivo: null, demo: true,
  edificios: [{ edificio_id: "e1", nome: "República 50", desde: "2026-12-01", ate: null }], pedidos_pendentes: 1, ...p,
});
const pedido = (p: Partial<PedidoPortalGestao>): PedidoPortalGestao => ({
  id: "p1", edificio_id: "e1", edificio_nome: "República 50", autor_nome: "Helena Marques", tipo: "pedido", titulo: "Cópia da ata", descricao: null,
  espaco_nome: null, servico: null, urgente: false, estado: "pendente", resposta: null, criado_em: "2026-12-14T10:00:00Z", tratado_em: null,
  tratado_por_nome: null, ocorrencia_id: null, ocorrencia_numero: null, ...p,
});
const leitura = (): LeituraPortalAcessos => ({
  utilizadores: [acesso({}), acesso({ id: "u3", nome: "Patrícia Gomes", email: "patricia@exemplo.pt", estado: "convidado", tem_conta: false, ultimo_acesso_em: null, pedidos_pendentes: 0 })],
  pedidos: [pedido({}), pedido({ id: "p2", tipo: "avaria", titulo: "Luz do patamar", estado: "convertido", ocorrencia_id: "oc1", ocorrencia_numero: "OC-2026-0007", tratado_em: "2026-12-14T10:00:00Z" })],
  por_atribuir: [{ ocorrencia_id: "oc1", numero: "OC-2026-0007", titulo: "Luz do patamar", edificio_id: "e1", edificio_nome: "República 50", empresa: "BM24", criada_em: "2026-12-14T10:00:00Z", gestor_nome: "Rui" }],
  permissoes: { gerir: true },
});

function desenhar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter><div className="bmg-mod"><PortalPagina /></div></MemoryRouter></QueryClientProvider>);
}

beforeAll(prepararRadixNoJsdom);
beforeEach(() => {
  estado.rpc.mockReset(); estado.invoke.mockReset(); estado.toast.mockReset();
  estado.respostas = { bmg_ler_portal_acessos: leitura() };
});
afterEach(cleanup);

describe("Portal do cliente (gestão) — acessos", () => {
  it("lê bmg_ler_portal_acessos da empresa ativa e lista os acessos com estado, edifícios e «aprova estimativas»", async () => {
    desenhar();
    expect(await screen.findByText("Helena Marques", { selector: "b" })).toBeTruthy();
    expect(estado.rpc).toHaveBeenCalledWith("bmg_ler_portal_acessos", { p_org: "o1" });
    const linha = screen.getByText("Helena Marques", { selector: "b" }).closest("tr")!;
    expect(within(linha).getByText("Ativo")).toBeTruthy();
    expect(within(linha).getByText("República 50")).toBeTruthy();
    expect(within(linha).getByText("Sim (código SMS)")).toBeTruthy();
    expect(within(screen.getByText("Patrícia Gomes", { selector: "b" }).closest("tr")!).getByRole("button", { name: /Convidar/ })).toBeTruthy();
  });

  it("«Convidar» chama a Edge Function bmg-portal; se falhar (não publicada), o toast mostra a mensagem e o botão fica", async () => {
    estado.invoke.mockResolvedValue({ data: null, error: { name: "FunctionsFetchError", message: "Failed to send a request to the Edge Function" } });
    desenhar();
    const linha = (await screen.findByText("Patrícia Gomes", { selector: "b" })).closest("tr")!;
    fireEvent.click(within(linha).getByRole("button", { name: /Convidar/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Enviar convite" }));
    await waitFor(() => expect(estado.invoke).toHaveBeenCalled());
    expect(estado.invoke.mock.calls[0]![0]).toBe("bmg-portal");
    expect(estado.invoke.mock.calls[0]![1]).toEqual({ body: { action: "convidar", utilizador_id: "u3", login_url: `${window.location.origin}/auth` } });
    await waitFor(() => expect(estado.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive", description: expect.stringMatching(/ainda não está publicado/) })));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(within(linha).getByRole("button", { name: /Convidar/ })).toBeTruthy();
  });

  it("revogar pede confirmação (irreversível) e chama bmg_revogar_portal_utilizador com o motivo", async () => {
    estado.respostas.bmg_revogar_portal_utilizador = null;
    desenhar();
    fireEvent.click(await screen.findByRole("button", { name: "Revogar o acesso de Helena Marques" }));
    const dlg = await screen.findByRole("dialog");
    expect(within(dlg).getByText(/Não se desfaz/)).toBeTruthy();
    expect(estado.rpc).not.toHaveBeenCalledWith("bmg_revogar_portal_utilizador", expect.anything());
    fireEvent.change(within(dlg).getByLabelText(/Motivo/), { target: { value: "Saiu da administração" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Revogar acesso" }));
    await waitFor(() => expect(estado.rpc).toHaveBeenCalledWith("bmg_revogar_portal_utilizador", { p_id: "u1", p_motivo: "Saiu da administração" }));
  });

  it("um erro do servidor aparece em toast com a mensagem dele (sem o código BMGnnn)", async () => {
    estado.respostas.bmg_suspender_portal_utilizador = new Error("BMG072: Este acesso foi revogado.");
    desenhar();
    fireEvent.click(await screen.findByRole("button", { name: "Suspender o acesso de Helena Marques" }));
    await waitFor(() => expect(estado.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive", description: "Este acesso foi revogado." })));
  });
});

describe("Portal do cliente (gestão) — pedidos e registos", () => {
  it("só os pendentes têm ações; recusar exige motivo e chama bmg_portal_tratar_pedido", async () => {
    estado.respostas.bmg_portal_tratar_pedido = { estado: "recusado", ocorrencia_id: null };
    desenhar();
    fireEvent.click(await screen.findByRole("tab", { name: /Pedidos recebidos/ }));
    const cartaoPendente = screen.getByText("Cópia da ata").closest("li")!;
    const cartaoConvertido = screen.getAllByText("Luz do patamar")[0]!.closest("li")!;
    expect(within(cartaoConvertido).queryByRole("button", { name: "Recusar" })).toBeNull();
    expect(within(cartaoConvertido).getByRole("link", { name: /OC-2026-0007/ })).toBeTruthy();
    fireEvent.click(within(cartaoPendente).getByRole("button", { name: "Recusar" }));
    const dlg = await screen.findByRole("dialog");
    fireEvent.click(within(dlg).getByRole("button", { name: "Recusar pedido" }));
    expect(await within(dlg).findByText("Indique o motivo da recusa.")).toBeTruthy();
    expect(estado.rpc).not.toHaveBeenCalledWith("bmg_portal_tratar_pedido", expect.anything());
    fireEvent.change(within(dlg).getByLabelText(/Motivo/), { target: { value: "Não é connosco" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Recusar pedido" }));
    await waitFor(() => expect(estado.rpc).toHaveBeenCalledWith("bmg_portal_tratar_pedido", { p_id: "p1", p_acao: "recusar", p_dados: { resposta: "Não é connosco" } }));
  });

  it("converter envia o serviço e a prioridade", async () => {
    estado.respostas.bmg_portal_tratar_pedido = { estado: "convertido", ocorrencia_id: "oc9" };
    desenhar();
    fireEvent.click(await screen.findByRole("tab", { name: /Pedidos recebidos/ }));
    fireEvent.click(screen.getByRole("button", { name: "Converter em ocorrência" }));
    const dlg = await screen.findByRole("dialog");
    fireEvent.change(within(dlg).getByLabelText("Serviço"), { target: { value: "limpeza" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Criar a ocorrência" }));
    await waitFor(() => expect(estado.rpc).toHaveBeenCalledWith("bmg_portal_tratar_pedido", { p_id: "p1", p_acao: "converter", p_dados: { servico: "limpeza", prioridade: "media" } }));
  });

  it("registos de acesso: as datas de cada acesso", async () => {
    desenhar();
    fireEvent.click(await screen.findByRole("tab", { name: "Registos de acesso" }));
    expect(screen.getByRole("columnheader", { name: "Privacidade aceite" })).toBeTruthy();
    expect(screen.getAllByRole("row")).toHaveLength(3);
  });
});

describe("Portal do cliente (gestão) — ver como o cliente", () => {
  it("lê bmg_portal_ler em pré-visualização: marca BMG-Services e o formulário desativado", async () => {
    const p: LeituraPortal = {
      modo: "gestao", pre_visualizacao: true, marca: "BMG-Services",
      edificio: { id: "e1", nome: "República 50", morada: "Av. da República 50", cliente: "Administração República 50", maquete: null },
      gestor: { nome: "Rui Gestor", telefone: null }, espacos: [{ id: "s1", nome: "Hall" }], servicos: ["fm", "manutencao"],
      ocorrencias: [], em_tratamento: 0, pedidos: [], contratos: [], faturas: [],
      relatorios: [{ mes: "2026-10-01", versao: 1, enviado_em: "2026-11-03T10:00:00Z", retificado: false }],
      permissoes: { pedir: false, aprovar_estimativas: false },
    };
    estado.respostas.bmg_portal_ler = p;
    desenhar();
    fireEvent.click(await screen.findByRole("tab", { name: "Ver como o cliente" }));
    expect(await screen.findByRole("heading", { level: 2, name: "República 50" })).toBeTruthy();
    expect(estado.rpc).toHaveBeenCalledWith("bmg_portal_ler", { p_edificio: "e1" });
    expect(screen.getAllByText("BMG-Services").length).toBeGreaterThan(0);
    expect(screen.getByLabelText(/O que se passa/).matches(":disabled")).toBe(true);
    expect(screen.getByRole("button", { name: /Enviar pedido/ }).matches(":disabled")).toBe(true);
    expect(screen.getByText(/Na pré-visualização não se fazem pedidos/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Abrir o relatório de outubro/ })).toBeTruthy();
  });
});
