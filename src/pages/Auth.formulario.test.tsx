// O formulário do /auth: o que se envia, o que se guarda e o que se diz quando corre mal.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { prepararRadixNoJsdom } from "@/test/radixJsdomTeste";
import Auth from "./Auth";

const s = vi.hoisted(() => ({ invoke: vi.fn(), setSession: vi.fn(), recuperar: vi.fn(), marcar: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: {
      getSession: () => Promise.resolve({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => undefined } } }),
      setSession: s.setSession, resetPasswordForEmail: s.recuperar,
    },
    functions: { invoke: s.invoke },
  },
}));
vi.mock("@/lib/monitorizacao/useRegistoNavegacao", () => ({ marcarLogin: s.marcar }));

const abrir = () => render(<LanguageProvider><MemoryRouter initialEntries={["/auth"]}><Auth /></MemoryRouter></LanguageProvider>);
const escrever = (email: string, password: string) => {
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: email } });
  fireEvent.change(screen.getByLabelText("Palavra-passe"), { target: { value: password } });
};
const enviar = () => fireEvent.submit(document.querySelector("form")!);
const recusa = (corpo: object) => ({ data: null, error: Object.assign(new Error("non-2xx"), { context: { json: async () => corpo } }) });

beforeAll(prepararRadixNoJsdom);
beforeEach(() => { localStorage.clear(); sessionStorage.clear(); vi.clearAllMocks(); s.setSession.mockResolvedValue({ error: null }); s.recuperar.mockResolvedValue({ error: null }); });
afterEach(cleanup);

describe("/auth: o formulário", () => {
  it("entra com o email limpo, esquece a empresa da sessão anterior e marca o login", async () => {
    localStorage.setItem("activeCompanyId", "outra"); s.invoke.mockResolvedValue({ data: { access_token: "a", refresh_token: "r" }, error: null });
    abrir(); escrever("  Ana@Empresa.PT ", "segredo-de-teste"); fireEvent.click(screen.getByRole("checkbox", { name: "Lembrar-me" })); enviar();
    await waitFor(() => expect(s.marcar).toHaveBeenCalledTimes(1));
    expect(s.invoke).toHaveBeenCalledWith("portal-login", { body: { email: "ana@empresa.pt", password: "segredo-de-teste" } });
    expect(s.setSession).toHaveBeenCalledWith({ access_token: "a", refresh_token: "r" });
    expect(localStorage.getItem("activeCompanyId")).toBeNull(); expect(sessionStorage.getItem("savedEmail")).toBe("ana@empresa.pt");
    expect(await screen.findByRole("button", { name: "A abrir a porta…" })).toBeEnabled();
  });
  it("diz o erro do servidor no cartão e deixa tentar outra vez", async () => {
    s.invoke.mockResolvedValue(recusa({ message: "Email ou password incorretos." }));
    abrir(); escrever("ana@empresa.pt", "errada"); enviar();
    expect(await screen.findByRole("alert")).toHaveTextContent("Email ou password incorretos."); expect(screen.getByRole("button", { name: "Entrar" })).toBeEnabled();
    expect(s.marcar).not.toHaveBeenCalled();
  });
  it("bloqueada, mostra a contagem só para esse email e não tranca o botão", async () => {
    s.invoke.mockResolvedValue(recusa({ message: "Demasiadas tentativas.", retry_after_seconds: 45 }));
    abrir(); escrever("ana@empresa.pt", "errada"); enviar();
    expect(await screen.findByRole("alert")).toHaveTextContent("Conta bloqueada por uns instantes"); expect(screen.getByRole("button", { name: "Entrar" })).toBeEnabled();
    escrever("rui@empresa.pt", "errada"); expect(screen.queryByText("Conta bloqueada por uns instantes")).toBeNull();
  });
  it("sem palavra-passe não pergunta ao servidor", async () => {
    abrir(); escrever("ana@empresa.pt", ""); enviar();
    expect(await screen.findByRole("alert")).toHaveTextContent("Escreva a sua palavra-passe."); expect(s.invoke).not.toHaveBeenCalled();
  });
  it("mostra e esconde a palavra-passe", () => {
    abrir(); expect(screen.getByLabelText("Palavra-passe")).toHaveAttribute("type", "password");
    fireEvent.click(screen.getByRole("button", { name: "Mostrar a palavra-passe" })); expect(screen.getByLabelText("Palavra-passe")).toHaveAttribute("type", "text");
  });
  it("«Esqueceu a palavra-passe?» pede o link para /reset-password e volta ao login", async () => {
    abrir(); escrever("ana@empresa.pt", ""); fireEvent.click(screen.getByRole("button", { name: "Esqueceu a palavra-passe?" })); enviar();
    await waitFor(() => expect(s.recuperar).toHaveBeenCalledWith("ana@empresa.pt", { redirectTo: `${window.location.origin}/reset-password` }));
    expect(await screen.findByRole("heading", { name: "Bem-vindo a casa" })).toBeInTheDocument();
  });
});
