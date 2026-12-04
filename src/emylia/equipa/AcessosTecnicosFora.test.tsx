// 4/12: a área dos acessos dos técnicos de fora (Equipas de obra) e o módulo que fala com a base.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AcessosTecnicosFora } from "./AcessosTecnicosFora";
import { linkDoAcesso, mensagemDoErro, mensagemParaTecnico, origemDoLink, type ClienteRpc } from "./acessosTecnicos";
import { rotaDoTecnicoFora } from "@/components/SoTecnicoFora";

afterEach(cleanup);

const TECS = [
  { id: "p-ana", n: "Ana Costa", sk: "Ladrilhador", ferias: [] },
  { id: "p-rui", n: "Rui Pinto", sk: "Canalizador", ferias: [] },
  { id: "p-eva", n: "Eva Lopes", sk: "Pintor", ferias: [] },
];
const EQUIPAS = [{ id: "e1", nome: "Obras Lopes Lda", membros: ["p-eva", "p-rui"], ativa: true }];

function falsoRpc(linhas: unknown[], extra: Record<string, (a: Record<string, unknown>) => { data: unknown; error: { message: string } | null }> = {}) {
  const chamadas: Array<[string, Record<string, unknown>]> = [];
  const sb: ClienteRpc = {
    rpc: (fn, args) => {
      chamadas.push([fn, args]);
      if (extra[fn]) return Promise.resolve(extra[fn](args));
      if (fn === "neg_acessos_tecnicos_listar") return Promise.resolve({ data: linhas, error: null });
      return Promise.resolve({ data: null, error: null });
    },
  };
  return { sb, chamadas };
}

describe("acessos dos técnicos de fora: o módulo", () => {
  it("o link sai pelo olyvia-obra quando se está no testarh (atrás da proteção do Vercel)", () => {
    expect(origemDoLink({ origin: "https://olyvia-crm-env-testarh-bmgest.vercel.app", hostname: "olyvia-crm-env-testarh-bmgest.vercel.app" })).toBe("https://olyvia-obra-bmgest.vercel.app");
    expect(origemDoLink({ origin: "https://www.olyvia-ai.com", hostname: "www.olyvia-ai.com" })).toBe("https://www.olyvia-ai.com");
    expect(linkDoAcesso("abc123", "https://x.pt")).toBe("https://x.pt/acesso-tecnico/abc123");
  });

  it("os erros da base chegam em português; sem a migração diz qual falta", () => {
    expect(mensagemDoErro({ message: "pessoa_ja_tem_conta" })).toMatch(/já tem uma conta da empresa/);
    expect(mensagemDoErro({ message: "Could not find the function public.neg_acessos_tecnicos_listar" })).toMatch(/20270135100000/);
    expect(mensagemParaTecnico("Eva Lopes", "Mudelar", "https://x/l")).toBe("Olá Eva. A Mudelar deu-lhe acesso à Olyvia, para ver as suas tarefas nas obras e a sua agenda. Abra este link no telemóvel e escolha a sua password: https://x/l");
  });

  it("o técnico de fora só passa pelo /home, pelo login e pelo link", () => {
    expect(rotaDoTecnicoFora("/home")).toBe(true);
    expect(rotaDoTecnicoFora("/auth")).toBe(true);
    expect(rotaDoTecnicoFora("/acesso-tecnico/abc")).toBe(true);
    expect(rotaDoTecnicoFora("/negocios")).toBe(false);
    expect(rotaDoTecnicoFora("/tecnicos")).toBe(false);
    expect(rotaDoTecnicoFora("/equipas-obra")).toBe(false);
  });
});

describe("acessos dos técnicos de fora: a área", () => {
  it("mostra cada técnico com a empresa e o estado; quem tem acesso vem primeiro", async () => {
    const { sb } = falsoRpc([
      { pessoa_id: "p-rui", email: "rui@lopes.pt", estado: "ativo", criado_em: "2026-12-01T10:00:00Z", expira_em: "2026-12-15T10:00:00Z", aceite_em: "2026-12-02T10:00:00Z", ultimo_acesso: "2026-12-03T10:00:00Z", conta_propria: null },
      { pessoa_id: "p-ana", email: "ana@mudelar.pt", estado: "conta", criado_em: null, expira_em: null, aceite_em: null, ultimo_acesso: null, conta_propria: "Gestor de obra" },
    ]);
    render(<AcessosTecnicosFora sb={sb} org="org-1" empresa="Mudelar" tecs={TECS} equipas={EQUIPAS} origem="https://obra.test" />);
    const lista = await screen.findByRole("list", { name: "Técnicos e acessos" });
    const itens = within(lista).getAllByRole("listitem");
    expect(itens[0].getAttribute("aria-label")).toBe("Rui Pinto");
    expect(within(itens[0]).getByText(/Tem acesso · rui@lopes\.pt/)).toBeTruthy();
    expect(within(itens[0]).getByText(/Obras Lopes Lda/)).toBeTruthy();
    expect(within(itens[0]).getByRole("button", { name: /Tirar o acesso/ })).toBeTruthy();
    const ana = within(lista).getByRole("listitem", { name: "Ana Costa" });
    expect(within(ana).getByText(/Já tem conta da empresa \(Gestor de obra\)/)).toBeTruthy();
    expect(within(ana).queryByRole("button", { name: /Dar acesso/ })).toBeNull();
    const eva = within(lista).getByRole("listitem", { name: "Eva Lopes" });
    expect(within(eva).getByText("Sem acesso")).toBeTruthy();
  });

  it("«Dar acesso» pede o e-mail, cria o link e mostra-o para copiar ou mandar por WhatsApp", async () => {
    const { sb, chamadas } = falsoRpc([], { neg_acesso_tecnico_criar: () => ({ data: "c0d1g0c0d1g0c0d1g0c0d1g0", error: null }) });
    render(<AcessosTecnicosFora sb={sb} org="org-1" empresa="Mudelar" tecs={TECS} equipas={EQUIPAS} origem="https://obra.test" />);
    const eva = await screen.findByRole("listitem", { name: "Eva Lopes" });
    fireEvent.click(within(eva).getByRole("button", { name: /Dar acesso/ }));
    fireEvent.change(within(eva).getByRole("textbox", { name: /E-mail do técnico/ }), { target: { value: " Eva@Lopes.pt " } });
    fireEvent.click(within(eva).getByRole("button", { name: "Criar o link" }));
    await waitFor(() => expect(within(eva).getByLabelText("O link do acesso").textContent).toBe("https://obra.test/acesso-tecnico/c0d1g0c0d1g0c0d1g0c0d1g0"));
    expect(chamadas.find(([f]) => f === "neg_acesso_tecnico_criar")?.[1]).toEqual({ p_org: "org-1", p_pessoa: "p-eva", p_email: "eva@lopes.pt" });
    const wa = within(eva).getByRole("link", { name: /Mandar por WhatsApp/ }).getAttribute("href")!;
    expect(decodeURIComponent(wa)).toContain("https://obra.test/acesso-tecnico/c0d1g0c0d1g0c0d1g0c0d1g0");
    // depois de criar, volta a ler a lista
    expect(chamadas.filter(([f]) => f === "neg_acessos_tecnicos_listar")).toHaveLength(2);
  });

  it("o erro da base aparece e nada se mostra como criado", async () => {
    const { sb } = falsoRpc([], { neg_acesso_tecnico_criar: () => ({ data: null, error: { message: "email_de_outra_pessoa" } }) });
    render(<AcessosTecnicosFora sb={sb} org="org-1" empresa="Mudelar" tecs={TECS} equipas={EQUIPAS} />);
    const eva = await screen.findByRole("listitem", { name: "Eva Lopes" });
    fireEvent.click(within(eva).getByRole("button", { name: /Dar acesso/ }));
    fireEvent.change(within(eva).getByRole("textbox", { name: /E-mail do técnico/ }), { target: { value: "rui@lopes.pt" } });
    fireEvent.click(within(eva).getByRole("button", { name: "Criar o link" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/já está no acesso de outro técnico/);
    expect(screen.queryByLabelText("O link do acesso")).toBeNull();
  });

  it("«Tirar o acesso» pede confirmação; «Não» não tira", async () => {
    const tirar = vi.fn(() => ({ data: null, error: null }));
    const { sb } = falsoRpc([{ pessoa_id: "p-rui", email: "rui@lopes.pt", estado: "pendente", criado_em: null, expira_em: "2999-01-01T00:00:00Z", aceite_em: null, ultimo_acesso: null, conta_propria: null }], { neg_acesso_tecnico_tirar: tirar });
    render(<AcessosTecnicosFora sb={sb} org="org-1" empresa="Mudelar" tecs={TECS} equipas={EQUIPAS} />);
    const rui = await screen.findByRole("listitem", { name: "Rui Pinto" });
    expect(within(rui).getByText(/Link por abrir · rui@lopes\.pt/)).toBeTruthy();
    fireEvent.click(within(rui).getByRole("button", { name: /Tirar o acesso/ }));
    fireEvent.click(within(rui).getByRole("button", { name: "Não" }));
    expect(tirar).not.toHaveBeenCalled();
    fireEvent.click(within(rui).getByRole("button", { name: /Tirar o acesso/ }));
    fireEvent.click(within(screen.getByRole("alertdialog", { name: "Tirar o acesso de Rui Pinto?" })).getByRole("button", { name: "Sim, tirar o acesso" }));
    await waitFor(() => expect(tirar).toHaveBeenCalledWith({ p_org: "org-1", p_pessoa: "p-rui" }));
  });

  it("sem a migração aplicada, diz qual falta", async () => {
    const { sb } = falsoRpc([], { neg_acessos_tecnicos_listar: () => ({ data: null, error: { message: "Could not find the function public.neg_acessos_tecnicos_listar(p_org) in the schema cache" } }) });
    render(<AcessosTecnicosFora sb={sb} org="org-1" empresa="Mudelar" tecs={TECS} equipas={EQUIPAS} />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/20270135100000/);
  });
});
