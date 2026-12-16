// BMG-Services (fase 5): a área do cliente do portal (/portal-edificio). Sem sessão volta ao /auth; conta sem acesso vê o aviso e
// «Sair»; primeiro acesso aceita a privacidade; depois vê o seu edifício (só o que o servidor manda), faz pedidos e decide
// estimativas com código SMS (Edge Function bmg-portal + RPC). A rota fica fora dos guardas do CRM, da Mudelar e do fornecedor.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import appSource from "@/App.tsx?raw";
import { prepararRadixNoJsdom } from "@/test/radixJsdomTeste";
import type { LeituraPortal, PortalEu } from "@/hooks/bmg/tiposF5";
import type { LeituraPropostaPortal } from "@/hooks/bmg/tiposF2d";
import { leituraCongelada } from "@/test/propostaBmgFalso";
import { CLASSE_TEMA_BMG } from "@/hooks/useTemaEmpresa";
import { PortalCliente } from "./PortalCliente";

const estado = vi.hoisted(() => ({
  sessao: true,
  rpc: vi.fn(),
  invoke: vi.fn(),
  toast: vi.fn(),
  respostas: {} as Record<string, unknown>,
}));

vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: () => Promise.resolve({ data: { session: estado.sessao ? { user: { id: "c1" } } : null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
      signOut: vi.fn(() => Promise.resolve({ error: null })),
    },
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

const eu = (p: Partial<PortalEu> = {}): PortalEu => ({
  acesso: true, marca: "BMG-Services",
  utilizador: { id: "u1", nome: "Helena Marques", email: "h@x.pt", telefone: "+351 912 000 000", entidade: "Administração", cargo: null, pode_aprovar: true, privacidade_em: "2026-12-01T10:00:00Z" },
  edificios: [{ id: "e1", nome: "República 50", morada: "Av. da República 50" }],
  ...p,
});
const leitura = (): LeituraPortal => ({
  modo: "cliente", pre_visualizacao: false, marca: "BMG-Services",
  edificio: { id: "e1", nome: "República 50", morada: "Av. da República 50", cliente: "Administração República 50", maquete: null },
  gestor: { nome: "Rui Gestor", telefone: "+351 210 000 000" }, espacos: [{ id: "s1", nome: "Hall" }], servicos: ["manutencao"],
  ocorrencias: [{
    id: "o1", numero: "OC-2026-0001", titulo: "Bomba de água", servico: "Manutenção", espaco: "Cave", criada_em: "2026-12-10T10:00:00Z",
    resolvida_em: null, origem_portal: false, estado: "em_curso", estado_cliente: "Em tratamento", resposta_ate: null,
    estimativa: { id: "x1", versao: 1, valor: 450, descricao: "Substituir o vedante", estado: "enviada", enviada_em: "2026-12-11T10:00:00Z", decidida_em: null, pode_decidir: true },
  }],
  em_tratamento: 1,
  pedidos: [{ id: "p1", tipo: "pedido", titulo: "Cópia da ata", estado: "respondido", urgente: false, criado_em: "2026-12-12T10:00:00Z", resposta: "Enviada por email", tratado_em: "2026-12-12T12:00:00Z", ocorrencia_numero: null }],
  contratos: [{ id: "c1", numero: "CT-1", servico: "Manutenção", servico_nome: "Manutenção preventiva", valor_mensal: 320, periodicidade: "mensal", inicio: "2026-01-01", renovacao: "2027-01-01", renovacao_automatica: true, duracao_meses: 12, sla_urgente_h: 4, sla_normal_h: 48, estado: "ativo", fim_em: null }],
  faturas: [{ id: "f1", numero: "FT 2026/12", servico: "Manutenção", data_emissao: "2026-12-05", data_vencimento: "2026-12-20", valor: 320, referente: "2026-12", extras: 0, em_divida: 320, estado: "por_vencer" }],
  relatorios: [{ mes: "2026-10-01", versao: 1, enviado_em: "2026-11-03T10:00:00Z", retificado: false }],
  permissoes: { pedir: true, aprovar_estimativas: true },
});

function desenhar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={["/portal-edificio"]}>
        <Routes>
          <Route path="/portal-edificio" element={<PortalCliente />} />
          <Route path="/auth" element={<p>ecrã de login</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeAll(prepararRadixNoJsdom);
beforeEach(() => {
  estado.sessao = true; estado.rpc.mockReset(); estado.invoke.mockReset(); estado.toast.mockReset();
  estado.respostas = { bmg_portal_eu: eu(), bmg_portal_ler: leitura() };
});
afterEach(cleanup);

describe("/portal-edificio: entrada", () => {
  it("a rota está fora dos guardas do CRM, do portal da Mudelar e do portal do fornecedor", () => {
    const linhas = appSource.split(/\r?\n/);
    const i = linhas.findIndex((l) => l.includes('path="/portal-edificio"'));
    expect(linhas[i]).toContain('<Route path="/portal-edificio" element={<PortalEdificio />} />');
    // ao mesmo nível das rotas públicas: a linha anterior que abre um grupo de rotas é a do <Routes>, não um guarda
    const antes = linhas.slice(0, i).reverse().find((l) => /<Route element=|<Routes>/.test(l) || /^\s*<\/Route>/.test(l));
    expect(antes).toMatch(/<\/Route>/);
    // mesma indentação que a rota pública /auth (não está aninhada noutro <Route>)
    const auth = linhas.find((l) => l.includes('path="/auth"'))!;
    expect(linhas[i]!.search(/\S/)).toBe(auth.search(/\S/));
  });

  it("sem sessão: volta ao /auth", async () => {
    estado.sessao = false;
    desenhar();
    expect(await screen.findByText("ecrã de login")).toBeTruthy();
  });

  it("conta sem acesso (suspensa): aviso e «Sair», sem dados", async () => {
    estado.respostas.bmg_portal_eu = { acesso: false, estado: "suspenso" };
    desenhar();
    expect(await screen.findByText(/acesso ao portal está suspenso/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Sair/ })).toBeTruthy();
    expect(estado.rpc).not.toHaveBeenCalledWith("bmg_portal_ler", expect.anything());
  });

  it("primeiro acesso: aceitar a privacidade chama bmg_portal_aceitar_privacidade", async () => {
    estado.respostas.bmg_portal_eu = eu({ utilizador: { ...eu().utilizador!, privacidade_em: null } });
    estado.respostas.bmg_portal_aceitar_privacidade = "2026-12-16T10:00:00Z";
    desenhar();
    fireEvent.click(await screen.findByRole("button", { name: "Li e aceito" }));
    await waitFor(() => expect(estado.rpc).toHaveBeenCalledWith("bmg_portal_aceitar_privacidade", {}));
  });

  it("usa o tema BMG enquanto a página está aberta", async () => {
    const { unmount } = desenhar();
    await screen.findByRole("heading", { level: 2, name: "República 50" });
    expect(document.documentElement.classList.contains(CLASSE_TEMA_BMG)).toBe(true);
    unmount();
    expect(document.documentElement.classList.contains(CLASSE_TEMA_BMG)).toBe(false);
  });
});

describe("/portal-edificio: o seu edifício", () => {
  it("mostra o edifício, ocorrências, pedidos, contratos, faturas e relatórios (o que vem do servidor)", async () => {
    desenhar();
    expect(await screen.findByRole("heading", { level: 2, name: "República 50" })).toBeTruthy();
    expect(estado.rpc).toHaveBeenCalledWith("bmg_portal_ler", { p_edificio: "e1" });
    expect(screen.getByText("Bomba de água")).toBeTruthy();
    expect(screen.getByText(/Resposta:/).parentElement!.textContent).toContain("Enviada por email");
    expect(screen.getByText("Manutenção preventiva")).toBeTruthy();
    expect(screen.getByText("FT 2026/12")).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Abrir o relatório de outubro/ })).toBeTruthy();
    expect(screen.getByLabelText(/O que se passa/).matches(":disabled")).toBe(false);
  });

  it("«Enviar pedido» chama bmg_portal_pedir com o que o cliente escreveu", async () => {
    estado.respostas.bmg_portal_pedir = { pedido_id: "n1", estado: "convertido", ocorrencia_id: "o9", ocorrencia_numero: "OC-2026-0009" };
    desenhar();
    fireEvent.change(await screen.findByLabelText(/O que se passa/), { target: { value: "Luz fundida no 3.º" } });
    fireEvent.change(screen.getByLabelText("Urgência"), { target: { value: "s" } });
    fireEvent.change(screen.getByLabelText("Onde?"), { target: { value: "s1" } });
    fireEvent.click(screen.getByRole("button", { name: /Enviar pedido/ }));
    await waitFor(() => expect(estado.rpc).toHaveBeenCalledWith("bmg_portal_pedir", {
      p_edificio: "e1",
      p_dados: { tipo: "avaria", titulo: "Luz fundida no 3.º", descricao: null, espaco_id: "s1", urgente: true, servico: null },
    }));
    await waitFor(() => expect(estado.toast).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringMatching(/OC-2026-0009/) })));
  });

  it("aprovar a estimativa: código SMS pela Edge Function, verificação e depois a RPC de decisão", async () => {
    estado.invoke.mockImplementation((_n: string, o: { body: { action: string } }) =>
      Promise.resolve({ data: o.body.action === "enviar_codigo" ? { success: true, telefone_mascarado: "*****0000" } : { success: true, verified: true }, error: null }));
    estado.respostas.bmg_portal_decidir_estimativa = { estimativa_id: "x1", estado: "aprovada" };
    desenhar();
    fireEvent.click(await screen.findByRole("button", { name: "Aprovar" }));
    const dlg = await screen.findByRole("dialog");
    expect(estado.rpc).not.toHaveBeenCalledWith("bmg_portal_decidir_estimativa", expect.anything());
    fireEvent.click(within(dlg).getByRole("button", { name: "Enviar código por SMS" }));
    await waitFor(() => expect(estado.invoke).toHaveBeenCalledWith("bmg-portal", { body: { action: "enviar_codigo", estimativa_id: "x1" } }));
    fireEvent.change(await within(dlg).findByLabelText(/Código recebido/), { target: { value: "123456" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Confirmar aprovação" }));
    await waitFor(() => expect(estado.invoke).toHaveBeenCalledWith("bmg-portal", { body: { action: "verificar_codigo", estimativa_id: "x1", codigo: "123456" } }));
    await waitFor(() => expect(estado.rpc).toHaveBeenCalledWith("bmg_portal_decidir_estimativa", { p_estimativa: "x1", p_aprovada: true, p_nota: null }));
  });

  it("o SMS falha (função não publicada): toast com a mensagem e não decide", async () => {
    estado.invoke.mockResolvedValue({ data: null, error: { name: "FunctionsHttpError", message: "x", context: new Response(JSON.stringify({ code: "NOT_FOUND", message: "Requested function was not found" }), { status: 404 }) } });
    desenhar();
    fireEvent.click(await screen.findByRole("button", { name: "Recusar" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Enviar código por SMS" }));
    await waitFor(() => expect(estado.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive", description: expect.stringMatching(/ainda não está publicado/) })));
    expect(estado.rpc).not.toHaveBeenCalledWith("bmg_portal_decidir_estimativa", expect.anything());
  });

  it("sem «pode decidir» do servidor, não há botões de aprovar/recusar", async () => {
    const l = leitura();
    l.ocorrencias[0]!.estimativa!.pode_decidir = false;
    estado.respostas.bmg_portal_ler = l;
    desenhar();
    await screen.findByText("Bomba de água");
    expect(screen.queryByRole("button", { name: "Aprovar" })).toBeNull();
    expect(screen.getByText("Aguarda a sua decisão")).toBeTruthy();
  });
});

describe("/portal-edificio: a proposta do prospect (F2d)", () => {
  const prospect = (p: Partial<PortalEu> = {}): PortalEu => eu({
    tipo: "prospect", edificios: [],
    propostas: [{ publicacao_id: "pub1", nome: "Armazém Sacavém", morada: "Rua do Porto 3, Sacavém", estado: "publicada", publicada_em: "2026-12-19T10:00:00Z", valida_ate: "2027-01-17", pacote_aceite: null, decidida_em: null }],
    ...p,
  });
  const lida = (x: Partial<LeituraPropostaPortal> = {}) => leituraCongelada({ modo: "cliente", pre_visualizacao: false, pode_aceitar: true, pode_recusar: true, ...x });
  beforeEach(() => {
    estado.respostas = { bmg_portal_eu: prospect(), bmg_portal_ler_proposta: lida() };
  });

  it("o prospect vê a proposta congelada em diapositivos, sem custos, e a validade", async () => {
    desenhar();
    const palco = await screen.findByTestId("bmg-prop-palco");
    expect(within(palco).getByRole("heading", { level: 1, name: "Armazém Sacavém" })).toBeTruthy();
    expect(within(palco).getByText("Preparada para quem decide")).toBeTruthy();
    expect(estado.rpc).toHaveBeenCalledWith("bmg_portal_ler_proposta", { p_publicacao: "pub1" });
    expect(estado.rpc).not.toHaveBeenCalledWith("bmg_portal_ler", expect.anything());
    expect(screen.getByText(/Válida até 17\/01\/2027/)).toBeTruthy();
    // percorre os 13 diapositivos: nunca custos, margens, semáforo nem autorizações
    const seguinte = screen.getByRole("button", { name: "Diapositivo seguinte" });
    for (let k = 0; k < 13; k++) {
      const t = screen.getByTestId("bmg-prop-palco").textContent ?? "";
      expect(t.length).toBeGreaterThan(20);
      for (const proibido of [/margem/i, /custo/i, /semáforo/i, /autoriza/i]) expect(t).not.toMatch(proibido);
      if (k < 12) fireEvent.click(seguinte);
    }
    expect(within(screen.getByTestId("bmg-prop-palco")).getByRole("heading", { level: 2, name: "Próximos passos" })).toBeTruthy();
    // pacotes: Better (recomendado) escolhido; Good não estava verde → não se pode escolher
    expect(screen.getByRole("radio", { name: /Better/ }).getAttribute("aria-checked")).toBe("true");
    expect((screen.getByRole("radio", { name: /Good/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("button", { name: "Aceitar o pacote Better" })).toBeTruthy();
  });

  it("aceitar sem código não chama a RPC; com o código verificado aceita o pacote escolhido", async () => {
    estado.invoke.mockImplementation((_n: string, o: { body: { action: string } }) =>
      Promise.resolve({ data: o.body.action === "enviar_codigo_proposta" ? { success: true, telefone_mascarado: "*****0000" } : { success: true, verified: true }, error: null }));
    estado.respostas.bmg_portal_aceitar_proposta = { publicacao_id: "pub1", estado: "aceite", pacote: "Best", decidida_em: "2026-12-20T10:00:00Z" };
    desenhar();
    fireEvent.click(await screen.findByRole("radio", { name: /Best/ }));
    fireEvent.click(screen.getByRole("button", { name: "Aceitar o pacote Best" }));
    const dlg = await screen.findByRole("dialog");
    fireEvent.click(within(dlg).getByRole("button", { name: "Enviar código por SMS" }));
    await waitFor(() => expect(estado.invoke).toHaveBeenCalledWith("bmg-portal", { body: { action: "enviar_codigo_proposta", publicacao_id: "pub1" } }));
    fireEvent.click(await within(dlg).findByRole("button", { name: "Confirmar aceitação" }));
    expect(await within(dlg).findByRole("alert")).toBeTruthy();
    expect(estado.rpc).not.toHaveBeenCalledWith("bmg_portal_aceitar_proposta", expect.anything());
    expect(estado.invoke).not.toHaveBeenCalledWith("bmg-portal", expect.objectContaining({ body: expect.objectContaining({ action: "verificar_codigo_proposta" }) }));
    fireEvent.change(within(dlg).getByLabelText(/Código recebido/), { target: { value: "123456" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Confirmar aceitação" }));
    await waitFor(() => expect(estado.invoke).toHaveBeenCalledWith("bmg-portal", { body: { action: "verificar_codigo_proposta", publicacao_id: "pub1", codigo: "123456" } }));
    await waitFor(() => expect(estado.rpc).toHaveBeenCalledWith("bmg_portal_aceitar_proposta", { p_publicacao: "pub1", p_pacote: "Best" }));
  });

  it("código errado: a verificação falha e a RPC de aceitar não é chamada", async () => {
    estado.invoke.mockImplementation((_n: string, o: { body: { action: string } }) =>
      Promise.resolve(o.body.action === "enviar_codigo_proposta" ? { data: { success: true }, error: null }
        : { data: { error: "invalid_code", message: "Código incorreto. Restam 2 tentativas." }, error: null }));
    desenhar();
    fireEvent.click(await screen.findByRole("button", { name: "Aceitar o pacote Better" }));
    const dlg = await screen.findByRole("dialog");
    fireEvent.click(within(dlg).getByRole("button", { name: "Enviar código por SMS" }));
    fireEvent.change(await within(dlg).findByLabelText(/Código recebido/), { target: { value: "000000" } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Confirmar aceitação" }));
    await waitFor(() => expect(estado.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive", description: "Código incorreto. Restam 2 tentativas." })));
    expect(estado.rpc).not.toHaveBeenCalledWith("bmg_portal_aceitar_proposta", expect.anything());
  });

  it("recusar com motivo opcional chama bmg_portal_recusar_proposta", async () => {
    estado.respostas.bmg_portal_recusar_proposta = { publicacao_id: "pub1", estado: "recusada", decidida_em: "2026-12-20T10:00:00Z" };
    desenhar();
    fireEvent.click(await screen.findByRole("button", { name: "Recusar" }));
    const dlg = await screen.findByRole("dialog");
    fireEvent.change(within(dlg).getByLabelText(/Motivo/), { target: { value: "  Fica para o próximo ano  " } });
    fireEvent.click(within(dlg).getByRole("button", { name: "Recusar a proposta" }));
    await waitFor(() => expect(estado.rpc).toHaveBeenCalledWith("bmg_portal_recusar_proposta", { p_publicacao: "pub1", p_motivo: "Fica para o próximo ano" }));
  });

  it("depois de recusar: mostra a decisão e ainda deixa aceitar dentro da validade", async () => {
    estado.respostas.bmg_portal_ler_proposta = lida({ estado: "recusada", decidida_em: "2026-12-20T10:00:00Z", motivo_recusa: "Caro", pode_recusar: false });
    desenhar();
    expect(await screen.findByText(/Recusou esta proposta/)).toBeTruthy();
    expect(screen.getByText(/ainda a pode aceitar até 17\/01\/2027/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Aceitar o pacote Better" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Recusar" })).toBeNull();
  });

  it("aceite: mostra o pacote aceite e já não há ações", async () => {
    estado.respostas.bmg_portal_ler_proposta = lida({ estado: "aceite", pacote_aceite: "Best", decidida_em: "2026-12-20T10:00:00Z", pode_aceitar: false, pode_recusar: false });
    desenhar();
    expect(await screen.findByText(/Aceitou o pacote/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Aceitar/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Recusar" })).toBeNull();
  });

  it("prospect sem proposta visível (sem_proposta): mensagem clara, sem erro", async () => {
    estado.respostas.bmg_portal_eu = { acesso: false, estado: "sem_proposta" };
    desenhar();
    expect(await screen.findByRole("heading", { name: "Sem propostas disponíveis" })).toBeTruthy();
    expect(screen.getByText(/já não está disponível no portal/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Sair/ })).toBeTruthy();
  });

  it("cliente de edifício que também tem propostas vê as duas coisas", async () => {
    estado.respostas.bmg_portal_eu = prospect({ tipo: "cliente_e_prospect", edificios: [{ id: "e1", nome: "República 50", morada: "Av. da República 50" }] });
    estado.respostas.bmg_portal_ler = leitura();
    desenhar();
    expect(await screen.findByRole("heading", { level: 2, name: "República 50" })).toBeTruthy();
    expect(await screen.findByTestId("bmg-portal-proposta")).toBeTruthy();
    expect(estado.rpc).toHaveBeenCalledWith("bmg_portal_ler", { p_edificio: "e1" });
    expect(estado.rpc).toHaveBeenCalledWith("bmg_portal_ler_proposta", { p_publicacao: "pub1" });
  });
});
