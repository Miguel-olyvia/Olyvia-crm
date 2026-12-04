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
    expect(mensagemDoErro({ message: "sem_permissao_sobre_a_conta" })).toMatch(/perfil acima do seu/);
    expect(mensagemDoErro({ message: "sem_permissao" })).toMatch(/Criar utilizadores/);
    expect(mensagemParaTecnico("Eva Lopes", "Mudelar", "https://x/l")).toBe("Olá Eva. Mudelar deu-lhe acesso à Olyvia, para ver as suas tarefas nas obras e a sua agenda. Abra este link no telemóvel e escolha a sua password: https://x/l");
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

describe("acessos à Olyvia: a área", () => {
  const L = (o: Record<string, unknown>) => ({ pessoa_id: "", nome: "", email: "", estado: "conta", tipo: "conta", criado_em: null, expira_em: null, aceite_em: null, ultimo_acesso: null, conta_propria: null, ...o });

  it("separa quem nunca entrou, os técnicos de fora e (recolhidos) os que já entram", async () => {
    const { sb } = falsoRpc([
      L({ pessoa_id: "p-rui", nome: "Rui Pinto", email: "rui@lopes.pt", estado: "ativo", tipo: "tecnico_fora", ultimo_acesso: "2026-12-03T10:00:00Z" }),
      L({ pessoa_id: "p-ana", nome: "Ana Costa", email: "ana@mudelar.pt", conta_propria: "Gestor de obra", ultimo_acesso: "2026-12-01T10:00:00Z" }),
      L({ pessoa_id: "p-sup", nome: "Rui Ferreira", email: "rf@mudelar.pt", conta_propria: "Supervisor de obra" }),
    ]);
    render(<AcessosTecnicosFora sb={sb} org="org-1" empresa="Mudelar" tecs={TECS} equipas={EQUIPAS} origem="https://obra.test" />);
    const nunca = await screen.findByRole("list", { name: "Têm conta e nunca entraram" });
    const sup = within(nunca).getByRole("listitem", { name: "Rui Ferreira" });
    expect(within(sup).getByText(/Supervisor de obra\) e ainda não escolheu a password/)).toBeTruthy();
    expect(within(sup).getByRole("button", { name: /Link da primeira entrada/ })).toBeTruthy();
    const fora = screen.getByRole("list", { name: "Técnicos e acessos" });
    const rui = within(fora).getByRole("listitem", { name: "Rui Pinto" });
    expect(within(rui).getByText(/Tem acesso · rui@lopes\.pt/)).toBeTruthy();
    expect(within(rui).getByText(/Obras Lopes Lda/)).toBeTruthy();
    expect(within(rui).getByRole("button", { name: /Tirar o acesso/ })).toBeTruthy();
    expect(screen.getByText("1 já entram com a conta da empresa")).toBeTruthy();
    // no «Dar acesso» só os técnicos sem conta nem acesso (a Eva)
    const opcoes = within(screen.getByRole("combobox", { name: "Técnico" })).getAllByRole("option").map((o) => o.textContent);
    expect(opcoes).toEqual(["Escolher…", "Eva Lopes · Pintor · Obras Lopes Lda"]);
  });

  it("«Dar acesso a um técnico de fora» cria o link e põe o foco em «Copiar o link»", async () => {
    const { sb, chamadas } = falsoRpc([], { neg_acesso_tecnico_criar: () => ({ data: "c0d1g0c0d1g0c0d1g0c0d1g0", error: null }) });
    render(<AcessosTecnicosFora sb={sb} org="org-1" empresa="Mudelar" tecs={TECS} equipas={EQUIPAS} origem="https://obra.test" />);
    fireEvent.change(await screen.findByRole("combobox", { name: "Técnico" }), { target: { value: "p-eva" } });
    fireEvent.change(screen.getByRole("textbox", { name: /E-mail do técnico/ }), { target: { value: " Eva@Lopes.pt " } });
    fireEvent.click(screen.getByRole("button", { name: "Criar o link" }));
    await waitFor(() => expect(screen.getByLabelText("O link do acesso").textContent).toBe("https://obra.test/acesso-tecnico/c0d1g0c0d1g0c0d1g0c0d1g0"));
    expect(chamadas.find(([f]) => f === "neg_acesso_tecnico_criar")?.[1]).toEqual({ p_org: "org-1", p_pessoa: "p-eva", p_email: "eva@lopes.pt" });
    await waitFor(() => expect(document.activeElement?.textContent).toMatch(/Copiar o link/));
    const wa = screen.getByRole("link", { name: /Mandar por WhatsApp/ }).getAttribute("href")!;
    expect(decodeURIComponent(wa)).toContain("Olá Eva. Mudelar deu-lhe acesso");
    expect(chamadas.filter(([f]) => f === "neg_acessos_tecnicos_listar")).toHaveLength(2);
  });

  it("«Link da primeira entrada» para quem tem conta e nunca entrou (o Rui supervisor)", async () => {
    const { sb, chamadas } = falsoRpc([L({ pessoa_id: "p-sup", nome: "Rui Ferreira", email: "rf@mudelar.pt", conta_propria: "Supervisor de obra" })],
      { neg_acesso_primeira_entrada_criar: () => ({ data: "pr1m31r4pr1m31r4pr1m31r4", error: null }) });
    render(<AcessosTecnicosFora sb={sb} org="org-1" empresa="Mudelar" tecs={TECS} equipas={EQUIPAS} origem="https://obra.test" />);
    fireEvent.click(await screen.findByRole("button", { name: /Link da primeira entrada/ }));
    await waitFor(() => expect(screen.getByLabelText("O link do acesso").textContent).toBe("https://obra.test/acesso-tecnico/pr1m31r4pr1m31r4pr1m31r4"));
    expect(chamadas.find(([f]) => f === "neg_acesso_primeira_entrada_criar")?.[1]).toEqual({ p_org: "org-1", p_pessoa: "p-sup" });
    expect(screen.getByText(/só serve uma vez, para escolher a password/)).toBeTruthy();
    const wa = decodeURIComponent(screen.getByRole("link", { name: /Mandar por WhatsApp/ }).getAttribute("href")!);
    expect(wa).toContain("Olá Rui. A sua conta da Olyvia na Mudelar está pronta.");
  });

  it("o erro de uma ação aparece junto da pessoa e a lista continua lá", async () => {
    const { sb } = falsoRpc([L({ pessoa_id: "p-sup", nome: "Rui Ferreira", email: "rf@mudelar.pt" })],
      { neg_acesso_primeira_entrada_criar: () => ({ data: null, error: { message: "ja_entrou" } }) });
    render(<AcessosTecnicosFora sb={sb} org="org-1" empresa="Mudelar" tecs={TECS} equipas={EQUIPAS} />);
    fireEvent.click(await screen.findByRole("button", { name: /Link da primeira entrada/ }));
    const sup = screen.getByRole("listitem", { name: "Rui Ferreira" });
    expect((await within(sup).findByRole("alert")).textContent).toMatch(/já entrou na Olyvia/);
    expect(screen.queryByLabelText("O link do acesso")).toBeNull();
  });

  it("«Tirar o acesso» pede confirmação com o foco no «Não»; «Não» não tira", async () => {
    const tirar = vi.fn(() => ({ data: null, error: null }));
    const { sb } = falsoRpc([L({ pessoa_id: "p-rui", nome: "Rui Pinto", email: "rui@lopes.pt", estado: "pendente", tipo: "tecnico_fora", expira_em: "2999-01-01T00:00:00Z" })], { neg_acesso_tecnico_tirar: tirar });
    render(<AcessosTecnicosFora sb={sb} org="org-1" empresa="Mudelar" tecs={TECS} equipas={EQUIPAS} />);
    const rui = await screen.findByRole("listitem", { name: "Rui Pinto" });
    expect(within(rui).getByText(/Link por abrir · rui@lopes\.pt/)).toBeTruthy();
    fireEvent.click(within(rui).getByRole("button", { name: /Tirar o acesso/ }));
    expect(document.activeElement?.textContent).toBe("Não");
    fireEvent.click(within(rui).getByRole("button", { name: "Não" }));
    expect(tirar).not.toHaveBeenCalled();
    fireEvent.click(within(rui).getByRole("button", { name: /Tirar o acesso/ }));
    fireEvent.click(within(screen.getByRole("group", { name: "Tirar o acesso de Rui Pinto?" })).getByRole("button", { name: "Sim, tirar o acesso" }));
    await waitFor(() => expect(tirar).toHaveBeenCalledWith({ p_org: "org-1", p_pessoa: "p-rui" }));
  });

  it("sem a migração aplicada, diz qual falta e deixa tentar de novo", async () => {
    const { sb, chamadas } = falsoRpc([], { neg_acessos_tecnicos_listar: () => ({ data: null, error: { message: "Could not find the function public.neg_acessos_tecnicos_listar(p_org) in the schema cache" } }) });
    render(<AcessosTecnicosFora sb={sb} org="org-1" empresa="Mudelar" tecs={TECS} equipas={EQUIPAS} />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/20270135100000/);
    fireEvent.click(screen.getByRole("button", { name: /Tentar de novo/ }));
    await waitFor(() => expect(chamadas.filter(([f]) => f === "neg_acessos_tecnicos_listar")).toHaveLength(2));
  });

  it("sem rede, o erro aparece e nada fica preso", async () => {
    const sb: ClienteRpc = { rpc: () => Promise.reject(new TypeError("Failed to fetch")) };
    render(<AcessosTecnicosFora sb={sb} org="org-1" empresa="Mudelar" tecs={TECS} equipas={EQUIPAS} />);
    expect((await screen.findByRole("alert")).textContent).toMatch(/Sem ligação/);
  });
});
