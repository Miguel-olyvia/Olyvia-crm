// 4/12: a página do link do técnico de fora (/acesso-tecnico/:codigo).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  getSession: vi.fn(),
  signUp: vi.fn(),
  signInWithPassword: vi.fn(),
  signOut: vi.fn(),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: h.rpc, auth: { getSession: h.getSession, signUp: h.signUp, signInWithPassword: h.signInWithPassword, signOut: h.signOut } },
}));

import AcessoTecnico from "./AcessoTecnico";

const CONVITE = { estado: "pendente", nome: "Eva Lopes", empresa: "Mudelar", email: "eva@lopes.pt" };
const assign = vi.fn();

function abrir() {
  return render(<MemoryRouter initialEntries={["/acesso-tecnico/codigo-de-teste-123456789"]}><Routes><Route path="/acesso-tecnico/:codigo" element={<AcessoTecnico />} /></Routes></MemoryRouter>);
}

beforeEach(() => {
  vi.stubGlobal("location", { ...window.location, assign });
  h.getSession.mockResolvedValue({ data: { session: null } });
  h.rpc.mockImplementation((fn: string) => Promise.resolve(fn === "neg_acesso_tecnico_ver" ? { data: CONVITE, error: null } : { data: { organization_id: "org-1" }, error: null }));
});
afterEach(() => { cleanup(); vi.clearAllMocks(); vi.unstubAllGlobals(); });

describe("o link do técnico de fora", () => {
  it("um link que já não vale diz isso e não pede password", async () => {
    h.rpc.mockResolvedValueOnce({ data: { estado: "invalido" }, error: null });
    abrir();
    expect((await screen.findByRole("alert")).textContent).toMatch(/já não vale/);
    expect(screen.queryByLabelText(/password/i)).toBeNull();
  });

  it("sem conta: escolhe a password, cria a conta, aceita e abre o Hoje", async () => {
    h.signUp.mockResolvedValue({ data: { session: { user: { email: "eva@lopes.pt" } } }, error: null });
    abrir();
    expect(await screen.findByRole("heading", { name: "Olá Eva" })).toBeTruthy();
    expect(screen.getByText(/^Mudelar deu-lhe acesso/)).toBeTruthy();
    expect((screen.getByLabelText("O seu e-mail") as HTMLInputElement).value).toBe("eva@lopes.pt");
    fireEvent.change(screen.getByLabelText("Escolha uma password"), { target: { value: "curta" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar a password e entrar" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/pelo menos 8/);
    expect(h.signUp).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Mostrar" }));
    expect(screen.getByLabelText("Escolha uma password").getAttribute("type")).toBe("text");
    fireEvent.change(screen.getByLabelText("Escolha uma password"), { target: { value: "segredo-de-teste" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar a password e entrar" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/home"));
    expect(h.signUp).toHaveBeenCalledWith(expect.objectContaining({ email: "eva@lopes.pt", password: "segredo-de-teste" }));
    expect(h.rpc).toHaveBeenCalledWith("neg_acesso_tecnico_aceitar", { p_codigo: "codigo-de-teste-123456789" });
    expect(localStorage.getItem("activeCompanyId")).toBe("org-1");
  });

  it("o e-mail já tem conta: pede a password dessa conta e entra", async () => {
    h.signUp.mockResolvedValue({ data: { session: null, user: null }, error: null });
    h.signInWithPassword.mockResolvedValue({ data: {}, error: null });
    abrir();
    fireEvent.change(await screen.findByLabelText("Escolha uma password"), { target: { value: "segredo-de-teste" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar a password e entrar" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/já tem conta/);
    fireEvent.change(screen.getByLabelText("A sua password"), { target: { value: "a-de-sempre" } });
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/home"));
    expect(h.signInWithPassword).toHaveBeenCalledWith({ email: "eva@lopes.pt", password: "a-de-sempre" });
  });

  it("com outra conta aberta: pede para sair dela", async () => {
    h.getSession.mockResolvedValue({ data: { session: { user: { email: "gestor@mudelar.pt" } } } });
    abrir();
    expect(await screen.findByText(/Está com outra conta/)).toBeTruthy();
    expect(screen.getByText("gestor@mudelar.pt")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Sair desta conta/ })).toBeTruthy();
    expect(h.rpc).not.toHaveBeenCalledWith("neg_acesso_tecnico_aceitar", expect.anything());
  });

  it("o aceitar recusado (e-mail diferente) diz porquê e não entra", async () => {
    h.getSession.mockResolvedValue({ data: { session: { user: { email: "eva@lopes.pt" } } } });
    h.rpc.mockImplementation((fn: string) => Promise.resolve(fn === "neg_acesso_tecnico_ver" ? { data: CONVITE, error: null } : { data: null, error: { message: "link_expirado" } }));
    abrir();
    fireEvent.click(await screen.findByRole("button", { name: "Entrar" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/passou do prazo/);
    expect(assign).not.toHaveBeenCalled();
  });

  it("um acesso já ativo começa em «entrar» (só pede a password de sempre)", async () => {
    h.rpc.mockImplementation((fn: string) => Promise.resolve(fn === "neg_acesso_tecnico_ver" ? { data: { ...CONVITE, estado: "ativo", tipo: "tecnico_fora" }, error: null } : { data: { organization_id: "org-1" }, error: null }));
    abrir();
    expect(await screen.findByLabelText("A sua password")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Entrar" })).toBeTruthy();
  });

  it("sem rede: diz isso e deixa tentar de novo (não diz que o link não vale)", async () => {
    h.rpc.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    abrir();
    expect((await screen.findByRole("alert")).textContent).toMatch(/tente de novo/i);
    expect(screen.queryByText(/já não vale/)).toBeNull();
  });
});

describe("o link da primeira entrada (quem já tem conta e nunca entrou)", () => {
  const PRIMEIRA = { estado: "pendente", tipo: "primeira_entrada", nome: "Rui Ferreira", empresa: "Mudelar", email: "rui@mudelar.pt" };

  it("escolhe a password pelo link, entra com ela e abre a Olyvia (sem registo nem aceitar)", async () => {
    h.rpc.mockImplementation((fn: string) => Promise.resolve(
      fn === "neg_acesso_tecnico_ver" ? { data: PRIMEIRA, error: null }
        : fn === "neg_acesso_primeira_entrada_definir" ? { data: { organization_id: "org-m", email: "rui@mudelar.pt" }, error: null }
          : { data: null, error: { message: "não devia chamar" } }));
    h.signInWithPassword.mockResolvedValue({ data: {}, error: null });
    abrir();
    expect(await screen.findByText(/A sua conta da Olyvia na Mudelar está pronta/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Já tenho password" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Escolha uma password"), { target: { value: "nova-password-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar a password e entrar" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/home"));
    expect(h.rpc).toHaveBeenCalledWith("neg_acesso_primeira_entrada_definir", { p_codigo: "codigo-de-teste-123456789", p_password: "nova-password-1" });
    expect(h.signInWithPassword).toHaveBeenCalledWith({ email: "rui@mudelar.pt", password: "nova-password-1" });
    expect(h.signUp).not.toHaveBeenCalled();
    expect(h.rpc).not.toHaveBeenCalledWith("neg_acesso_tecnico_aceitar", expect.anything());
    expect(localStorage.getItem("activeCompanyId")).toBe("org-m");
  });

  it("a conta já entrou: diz porquê e não entra", async () => {
    h.rpc.mockImplementation((fn: string) => Promise.resolve(fn === "neg_acesso_tecnico_ver" ? { data: PRIMEIRA, error: null } : { data: null, error: { message: "ja_entrou" } }));
    abrir();
    fireEvent.change(await screen.findByLabelText("Escolha uma password"), { target: { value: "nova-password-1" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar a password e entrar" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/já entrou na Olyvia/);
    expect(h.signInWithPassword).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });

  it("um link da primeira entrada já usado não pede password", async () => {
    h.rpc.mockResolvedValueOnce({ data: { ...PRIMEIRA, estado: "ativo" }, error: null });
    abrir();
    expect((await screen.findByRole("alert")).textContent).toMatch(/já não vale/);
    expect(screen.queryByLabelText(/password/i)).toBeNull();
  });
});
