// BMG-Services (fase 5): o separador «Relatório mensal» e o «Fotografias 360°» da ficha, ligados à base (os hooks são os reais;
// o supabase é simulado). Os botões seguem `permissoes` do servidor; enviar pede confirmação; reabrir exige motivo.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { prepararRadixNoJsdom } from "@/test/radixJsdomTeste";
import type { FichaEdificio } from "@/hooks/bmg/tipos";
import type { LeituraFotos, LeituraRelatorio } from "@/hooks/bmg/tiposF5";
import { SeparadorRelatorio } from "./SeparadorRelatorio";
import { SeparadorFotos } from "../fotos/SeparadorFotos";

const estado = vi.hoisted(() => ({ rpc: vi.fn(), toast: vi.fn(), respostas: {} as Record<string, unknown> }));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (nome: string, params: unknown) => {
      estado.rpc(nome, params);
      const r = estado.respostas[nome];
      if (r instanceof Error) return Promise.resolve({ data: null, error: { message: r.message, code: "P0001" } });
      return Promise.resolve({ data: r ?? null, error: null });
    },
    storage: { from: () => ({ createSignedUrls: async (l: string[]) => ({ data: l.map((p) => ({ path: p, signedUrl: `https://x/${p}` })), error: null }), remove: vi.fn(async () => ({ error: null })) }) },
  },
}));
vi.mock("@/hooks/use-toast", () => ({ toast: (...a: unknown[]) => estado.toast(...a), useToast: () => ({ toast: estado.toast }) }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "o1", name: "BMGest" } }) }));

const relatorio = (p: Partial<LeituraRelatorio> = {}): LeituraRelatorio => ({
  relatorio_id: "r1", edificio_id: "e1", edificio_nome: "República 50", mes: "2026-11-01", estado: "rascunho", ao_vivo: true, versao: 1,
  resumo: "Mês calmo.", satisfacao: null, reaberto_motivo: null, enviado_em: null, enviado_por_nome: null, cliente_ve_versao: null,
  itens: [], envios: [],
  documento: {
    marca: "BMG-Services", mes: "2026-11-01",
    edificio: { id: "e1", nome: "República 50", morada: "Av. da República 50", cliente: "Administração", maquete: null },
    gestor: { nome: "Rui", telefone: null }, resumo_auto: "3 ocorrências resolvidas.",
    numeros: { resolvidas: 3, em_tratamento: 1, prioridades: 0, prioridades_concluidas: 0, decisoes: 0, material_linhas: 0, tem_concierge: false, encomendas: null, visitas: null },
    kpis: [], espacos: [], ocorrencias: [], riscos: [], decisoes: [], proximo_mes: [], resumo_gestor: "Mês calmo.", destaques: [],
  },
  permissoes: { editar: true, enviar: true, reabrir: false },
  ...p,
});

function comCliente(ui: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter>{ui}</MemoryRouter></QueryClientProvider>);
}

beforeAll(prepararRadixNoJsdom);
beforeEach(() => { estado.rpc.mockReset(); estado.toast.mockReset(); estado.respostas = {}; });
afterEach(cleanup);

describe("Relatório mensal", () => {
  it("lê bmg_ler_relatorio do mês pedido e mostra o documento", async () => {
    estado.respostas.bmg_ler_relatorio = relatorio();
    comCliente(<SeparadorRelatorio edificioId="e1" mesInicial="2026-11-01" />);
    expect(await screen.findByTestId("bmg-documento-relatorio")).toBeTruthy();
    expect(estado.rpc).toHaveBeenCalledWith("bmg_ler_relatorio", { p_edificio: "e1", p_mes: "2026-11-01" });
    expect(screen.getByText("3 ocorrências resolvidas. Mês calmo.")).toBeTruthy();
  });

  it("enviar pede confirmação e só depois chama bmg_enviar_relatorio", async () => {
    estado.respostas.bmg_ler_relatorio = relatorio();
    estado.respostas.bmg_enviar_relatorio = { relatorio_id: "r1", versao: 1 };
    comCliente(<SeparadorRelatorio edificioId="e1" mesInicial="2026-11-01" />);
    fireEvent.click(await screen.findByRole("button", { name: /Enviar ao cliente/ }));
    const dlg = await screen.findByRole("alertdialog");
    expect(within(dlg).getByText(/fica congelado/)).toBeTruthy();
    expect(estado.rpc).not.toHaveBeenCalledWith("bmg_enviar_relatorio", expect.anything());
    fireEvent.click(within(dlg).getByRole("button", { name: "Enviar ao cliente" }));
    await waitFor(() => expect(estado.rpc).toHaveBeenCalledWith("bmg_enviar_relatorio", { p_edificio: "e1", p_mes: "2026-11-01" }));
  });

  it("enviado: sem editor; reabrir exige motivo e chama bmg_reabrir_relatorio", async () => {
    estado.respostas.bmg_ler_relatorio = relatorio({
      estado: "enviado", ao_vivo: false, enviado_em: "2026-12-02T10:00:00Z", cliente_ve_versao: 1,
      envios: [{ versao: 1, enviado_em: "2026-12-02T10:00:00Z", enviado_por_nome: "Rui", motivo_retificacao: null, substituido_em: null }],
      permissoes: { editar: false, enviar: false, reabrir: true },
    });
    estado.respostas.bmg_reabrir_relatorio = { relatorio_id: "r1", versao: 2 };
    comCliente(<SeparadorRelatorio edificioId="e1" mesInicial="2026-11-01" />);
    fireEvent.click(await screen.findByRole("button", { name: /Reabrir para corrigir/ }));
    expect(screen.queryByLabelText("Resumo do gestor")).toBeNull();
    expect(screen.queryByRole("button", { name: /Enviar ao cliente/ })).toBeNull();
    const dlg = await screen.findByRole("dialog");
    fireEvent.click(within(dlg).getByRole("button", { name: "Reabrir com este motivo" }));
    expect(await within(dlg).findByText("O motivo é obrigatório.")).toBeTruthy();
    fireEvent.change(within(dlg).getByLabelText("Motivo da correção"), { target: { value: "Faltava a ocorrência da garagem" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Reabrir com este motivo" }));
    await waitFor(() => expect(estado.rpc).toHaveBeenCalledWith("bmg_reabrir_relatorio", { p_id: "r1", p_motivo: "Faltava a ocorrência da garagem" }));
  });

  it("só leitura (bmg.relatorio.ver): documento sem botões de escrita", async () => {
    estado.respostas.bmg_ler_relatorio = relatorio({ permissoes: { editar: false, enviar: false, reabrir: false } });
    comCliente(<SeparadorRelatorio edificioId="e1" mesInicial="2026-11-01" />);
    await screen.findByTestId("bmg-documento-relatorio");
    expect(screen.queryByRole("button", { name: /Enviar ao cliente|Reabrir|Guardar rascunho|Criar rascunho/ })).toBeNull();
  });

  it("um erro do servidor aparece em toast com a mensagem dele", async () => {
    estado.respostas.bmg_ler_relatorio = relatorio();
    estado.respostas.bmg_enviar_relatorio = new Error("BMG091: O relatório já foi enviado.");
    comCliente(<SeparadorRelatorio edificioId="e1" mesInicial="2026-11-01" />);
    fireEvent.click(await screen.findByRole("button", { name: /Enviar ao cliente/ }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Enviar ao cliente" }));
    await waitFor(() => expect(estado.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive", description: "O relatório já foi enviado." })));
  });
});

const ficha = { edificio: { id: "e1", nome: "República 50" }, espacos: [{ id: "s1", nome: "Hall" }] } as unknown as FichaEdificio;
const fotos = (p: Partial<LeituraFotos> = {}): LeituraFotos => ({
  edificio_id: "e1", bucket: "bmg-fotos", prefixo: "o1/e1/",
  paragens: [
    { id: "p1", nome: "Hall de entrada", ordem: 1, espaco_id: "s1", espaco_nome: "Hall", foto: null, pontos: [{ tipo: "ocorrencia", id: "o1", texto: "OC-1 Luz fundida" }] },
    { id: "p2", nome: "Garagem", ordem: 2, espaco_id: null, espaco_nome: null, foto: { id: "f9", caminho: "o1/e1/pano.jpg", bytes: 10, legenda: null, tirada_em: "2026-12-01" }, pontos: [] },
  ],
  fotos: [], fachadas: {}, fotos_360_sem_paragem: [], permissoes: { editar: true }, ...p,
});

describe("Fotografias 360°", () => {
  it("lista as paragens; a paragem sem fotografia diz como carregar; a fotografia abre por URL assinado", async () => {
    estado.respostas.bmg_ler_fotos = fotos();
    comCliente(<SeparadorFotos ficha={ficha} />);
    expect(await screen.findByRole("heading", { level: 2, name: /Hall de entrada/ })).toBeTruthy();
    expect(estado.rpc).toHaveBeenCalledWith("bmg_ler_fotos", { p_edificio: "e1" });
    expect(screen.getByText("Ainda sem fotografia 360°")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Carregar foto 360°/ })).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "Pontos em Hall de entrada" })).getByText("OC-1 Luz fundida")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Garagem/ }));
    const img = await screen.findByRole("img", { name: "Fotografia 360° de Garagem" });
    expect(img.getAttribute("src")).toBe("https://x/o1/e1/pano.jpg");
    expect(img.getAttribute("width")).toBe("1600");
  });

  it("apagar a paragem pede confirmação e chama bmg_apagar_paragem", async () => {
    estado.respostas.bmg_ler_fotos = fotos();
    estado.respostas.bmg_apagar_paragem = { caminho: null };
    comCliente(<SeparadorFotos ficha={ficha} />);
    fireEvent.click(await screen.findByRole("button", { name: "Apagar a paragem Hall de entrada" }));
    expect(estado.rpc).not.toHaveBeenCalledWith("bmg_apagar_paragem", expect.anything());
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Apagar" }));
    await waitFor(() => expect(estado.rpc).toHaveBeenCalledWith("bmg_apagar_paragem", { p_id: "p1" }));
  });

  it("sem paragens: «Criar paragens base» chama bmg_garantir_paragens", async () => {
    estado.respostas.bmg_ler_fotos = fotos({ paragens: [] });
    estado.respostas.bmg_garantir_paragens = 9;
    comCliente(<SeparadorFotos ficha={ficha} />);
    fireEvent.click(await screen.findByRole("button", { name: "Criar paragens base" }));
    await waitFor(() => expect(estado.rpc).toHaveBeenCalledWith("bmg_garantir_paragens", { p_edificio: "e1" }));
  });

  it("sem permissão de editar (subsidiária): vê, sem carregar, alterar nem apagar", async () => {
    estado.respostas.bmg_ler_fotos = fotos({ permissoes: { editar: false } });
    comCliente(<SeparadorFotos ficha={ficha} />);
    await screen.findByRole("heading", { level: 2, name: /Hall de entrada/ });
    expect(screen.queryByRole("button", { name: /Carregar|Nova paragem|Apagar|Alterar|Adicionar fotografia/ })).toBeNull();
    expect(screen.getAllByText(/Só quem pode editar este edifício/).length).toBeGreaterThan(0);
  });
});
