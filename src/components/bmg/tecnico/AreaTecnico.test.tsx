// BMG-Services (18/12): o ecrã da área do técnico com o rpcBmg simulado (como ecrasSemDados.test.tsx): sem conta, em preparação, o dia
// (topo, atrasos, cartões, terminadas, mini-semana), «Feita» otimista com e sem erro do servidor, «Iniciar» uma ocorrência e o futuro
// só para ler.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const estado = vi.hoisted(() => ({
  rpc: vi.fn(),
  toast: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { storage: { from: () => ({ upload: vi.fn(), remove: vi.fn() }) } } }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "o1", name: "BMClean" }, isLoading: false }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ loading: false, hasPermission: () => false }) }));
vi.mock("@/hooks/use-toast", () => ({ toast: estado.toast }));
vi.mock("@/hooks/bmg/rpcBmg", async (orig) => ({
  ...(await orig<typeof import("@/hooks/bmg/rpcBmg")>()),
  rpcBmg: estado.rpc,
}));
vi.mock("@/components/rh-exemplo/hooks/useAssiduidadeDaPessoa", () => ({
  useAssiduidadeDaPessoa: () => ({
    picagens: [{ id: "pc1", data_local: hojeIso(), hora_local: "08:02:00", sentido: "entrada", estado: "valida", corrige_picagem_id: null }],
    planeado: [], loading: false, saving: false, picagensRecusadas: false, picar: vi.fn(),
  }),
}));
vi.mock("@/hooks/usePermissoesAssiduidade", () => ({ usePermissoesAssiduidade: () => ({ permissoes: { picar: true }, loading: false }) }));
vi.mock("@/hooks/useLocaisTrabalho", () => ({ useLocaisTrabalho: () => ({ locais: [], loading: false }) }));

import { ErroBmg } from "@/hooks/bmg/rpcBmg";
import { AreaTecnico } from "./AreaTecnico";

function hojeIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
const mais = (n: number) => {
  const d = new Date(); d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

const tarefa = (o: Record<string, unknown>) => ({
  chave: "x", tipo: "limpeza", ref_id: "r", edificio_id: "e1", edificio_nome: "República 50", morada: "Av. da República 50, Lisboa", espaco: "Hall",
  titulo: "Limpeza do hall", detalhe: null, hora_inicio: null, hora_fim: null, atraso: false, estado: "por_fazer", registo_id: null, feita_em: null,
  pode_anular: false, fotos: [], contactos: [], ocorrencia: null, equipamento: null, ...o,
});

const dia = (d = hojeIso(), extra: Record<string, unknown> = {}) => ({
  dia: d, hoje: hojeIso(),
  pessoa: { pessoa_id: "p1", nome: "Ana Sá", primeiro_nome: "Ana", cargo: "Auxiliar de limpeza", empresa: "BMClean", organization_id: "o1" },
  semana: [{ dia: hojeIso(), n: 4 }, { dia: mais(1), n: 2 }],
  permissoes: { limpeza_registar: true, manutencao_registar: true, ocorrencias_executar: true, concierge_registar: true },
  tarefas: [
    tarefa({ chave: "l1", ref_id: "lp1", titulo: "Limpeza do hall" }),
    tarefa({ chave: "l0", ref_id: "lp0", titulo: "Escadas", atraso: true }),
    tarefa({ chave: "t1", tipo: "turno", ref_id: "tu1", titulo: "Portaria manhã", hora_inicio: "08:00:00", hora_fim: "16:00:00",
      contactos: [{ papel: "Administração", nome: "Rui Matos", telefone: "912 000 111" }] }),
    tarefa({ chave: "o1", tipo: "ocorrencia", ref_id: "oc1", titulo: "OC-7 · Luz da garagem", detalhe: "prioridade alta", espaco: "Garagem -1",
      ocorrencia: { numero: "OC-7", estado: "aberta", prioridade: "alta", tipo: "pedido", sla_limite: null, descricao: "Lâmpada fundida." } }),
    tarefa({ chave: "f1", ref_id: "lp9", titulo: "Vidros da entrada", estado: "feita", feita_em: new Date().toISOString(), registo_id: "g9", pode_anular: true }),
  ],
  ...extra,
});

let respostas: Record<string, (p: Record<string, unknown>) => unknown>;
const desenhar = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter><AreaTecnico /></MemoryRouter></QueryClientProvider>);
};

beforeEach(() => {
  respostas = { bmg_ler_meu_dia: (p) => dia((p.p_dia as string | null) ?? hojeIso()) };
  estado.rpc.mockReset();
  estado.rpc.mockImplementation(async (nome: string, p: Record<string, unknown>) => {
    const r = respostas[nome];
    if (!r) throw new ErroBmg({ code: "PGRST202", message: `Could not find the function ${nome}` });
    return r(p);
  });
  estado.toast.mockReset();
});
afterEach(cleanup);

describe("Área do técnico", () => {
  it("sem conta ligada: o aviso, como o do técnico de obra", async () => {
    respostas.bmg_ler_meu_dia = () => ({ sem_conta: true });
    desenhar();
    expect(await screen.findByText("A sua conta não está ligada a uma pessoa do RH")).toBeTruthy();
  });

  it("sem a função na base: «Módulo em preparação», sem toast", async () => {
    delete (respostas as Record<string, unknown>).bmg_ler_meu_dia;
    desenhar();
    expect(await screen.findByText("Módulo em preparação")).toBeTruthy();
    expect(estado.toast).not.toHaveBeenCalled();
  });

  it("o dia: saudação, resumo, atrasos em cima, turno com o ponto, terminadas e mini-semana", async () => {
    desenhar();
    expect(await screen.findByRole("heading", { level: 1, name: /, Ana$/ })).toBeTruthy();
    expect(screen.getByText("Hoje tem 4 tarefas em 1 edifício.")).toBeTruthy();
    const atraso = screen.getByRole("region", { name: /Em atraso/ });
    expect(within(atraso).getByRole("article", { name: /Escadas/ })).toBeTruthy();
    const dodia = screen.getByRole("region", { name: "Tarefas do dia" });
    expect(within(dodia).getAllByRole("article").map((a) => a.getAttribute("data-tarefa"))).toEqual(["t1", "o1", "l1"]);
    const turno = screen.getByRole("article", { name: /Portaria manhã/ });
    expect(within(turno).getByText("Entrou às 08:02")).toBeTruthy();
    expect(within(turno).getByRole("button", { name: /Sair do serviço/ })).toBeTruthy();
    expect(within(turno).getByRole("button", { name: /Registar encomenda/ })).toBeTruthy();
    expect(within(turno).getByRole("link", { name: /Ligar a Rui Matos/ }).getAttribute("href")).toBe("tel:912000111");
    expect(within(turno).getByRole("link", { name: /Mapa/ }).getAttribute("href")).toContain("google.com/maps/search");
    const oc = screen.getByRole("article", { name: /Luz da garagem/ });
    expect(within(oc).getByRole("heading", { level: 3 }).textContent).toBe("OC-7 · Luz da garagem");
    expect(within(oc).queryByText("prioridade alta")).toBeNull();
    expect(within(oc).getByText("Prioridade alta")).toBeTruthy();
    expect(within(oc).getByText("Lâmpada fundida.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: /Terminadas hoje/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Anular Vidros da entrada" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Agora" }).textContent).toMatch(/Em atraso/);
    expect(screen.getByRole("button", { name: /Amanhã: 2 tarefas/ })).toBeTruthy();
  });

  it("«Feita» numa limpeza: folha, grava com bmg_limpeza_feita e passa logo a terminada", async () => {
    let soltar: (v: unknown) => void = () => {};
    respostas.bmg_limpeza_feita = () => new Promise((r) => { soltar = r; });
    desenhar();
    const cartao = await screen.findByRole("article", { name: /Limpeza do hall/ });
    fireEvent.click(within(cartao).getByRole("button", { name: "Feita" }));
    const folha = await screen.findByRole("dialog");
    fireEvent.click(within(folha).getByRole("button", { name: "Tudo limpo." }));
    fireEvent.click(within(folha).getByRole("button", { name: /Marcar como feita/ }));
    await waitFor(() => expect(estado.rpc).toHaveBeenCalledWith("bmg_limpeza_feita", { p_tarefa: "lp1", p_dia: hojeIso(), p_pessoa: null, p_nota: "Tudo limpo.", p_fotos: [] }));
    // otimista: já está nas terminadas antes de o servidor responder
    await waitFor(() => expect(screen.queryByRole("article", { name: /Limpeza do hall/ })).toBeNull());
    expect(screen.getByRole("heading", { name: /Terminadas hoje · 2/ })).toBeTruthy();
    soltar({ registo_id: "g1" });
    await waitFor(() => expect(estado.toast).toHaveBeenCalledWith(expect.objectContaining({ description: "Limpeza feita: Limpeza do hall." })));
  });

  it("se o servidor recusar, a tarefa volta a estar por fazer e o toast diz porquê", async () => {
    respostas.bmg_limpeza_feita = () => { throw new ErroBmg({ message: "BMG031: Esta limpeza já foi registada." }); };
    desenhar();
    const cartao = await screen.findByRole("article", { name: /Limpeza do hall/ });
    fireEvent.click(within(cartao).getByRole("button", { name: "Feita" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: /Marcar como feita/ }));
    await waitFor(() => expect(estado.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: "destructive", description: "Esta limpeza já foi registada." })));
    expect(await screen.findByRole("article", { name: /Limpeza do hall/ })).toBeTruthy();
  });

  it("ocorrência: «Iniciar» chama bmg_mudar_estado_ocorrencia e o cartão passa a «Concluir»", async () => {
    respostas.bmg_mudar_estado_ocorrencia = () => new Promise(() => {});
    desenhar();
    const oc = await screen.findByRole("article", { name: /Luz da garagem/ });
    fireEvent.click(within(oc).getByRole("button", { name: /Iniciar/ }));
    await waitFor(() => expect(estado.rpc).toHaveBeenCalledWith("bmg_mudar_estado_ocorrencia", { p_id: "oc1", p_estado: "em_curso", p_nota: null }));
    expect(await within(screen.getByRole("article", { name: /Luz da garagem/ })).findByRole("button", { name: /Concluir/ })).toBeTruthy();
  });

  it("18/12: a tarefa devolvida aparece em «A corrigir» com o motivo e volta a ter «Feita»; as terminadas dizem se já foram validadas", async () => {
    respostas.bmg_ler_meu_dia = (p) => {
      const d = dia((p.p_dia as string | null) ?? hojeIso());
      d.tarefas = [
        ...d.tarefas.filter((x) => x.chave !== "f1"),
        tarefa({ chave: "c1", ref_id: "lp5", titulo: "Contentores", estado: "corrigir", validacao: "correcao", motivo_correcao: "Falta a fotografia dos contentores lavados." }),
        tarefa({ chave: "f1", ref_id: "lp9", titulo: "Vidros da entrada", estado: "feita", feita_em: new Date().toISOString(), registo_id: "g9", pode_anular: true, validacao: "validada" }),
        tarefa({ chave: "f2", ref_id: "lp8", titulo: "Elevador limpo", estado: "feita", feita_em: new Date().toISOString(), registo_id: "g8", validacao: "por_validar" }),
      ];
      return d;
    };
    desenhar();
    const corrigir = await screen.findByRole("region", { name: /A corrigir/ });
    const c = within(corrigir).getByRole("article", { name: /Contentores/ });
    expect(within(c).getByTestId("motivo-correcao").textContent).toContain("Falta a fotografia dos contentores lavados.");
    expect(within(c).getByText("A corrigir")).toBeTruthy();
    expect(within(c).getByRole("button", { name: "Feita" })).toBeTruthy();
    expect(screen.getByRole("region", { name: "Agora" }).textContent).toMatch(/A corrigir/);
    const feitas = screen.getByRole("heading", { name: /Terminadas hoje/ }).closest("section")!;
    const linhas = within(feitas).getAllByRole("listitem");
    expect(linhas.find((l) => l.textContent?.includes("Vidros da entrada"))?.textContent).toContain("Validada");
    expect(linhas.find((l) => l.textContent?.includes("Elevador limpo"))?.textContent).toContain("Por validar");
  });

  it("amanhã: lê o dia seguinte e fica só para ler", async () => {
    desenhar();
    fireEvent.click(await screen.findByRole("button", { name: "Dia seguinte" }));
    await waitFor(() => expect(estado.rpc).toHaveBeenCalledWith("bmg_ler_meu_dia", { p_dia: mais(1) }));
    expect((await screen.findByRole("note")).textContent).toMatch(/ainda não chegou/);
    expect(screen.queryByRole("button", { name: "Feita" })).toBeNull();
    expect(screen.getByRole("button", { name: "Voltar a hoje" })).toBeTruthy();
  });
});
