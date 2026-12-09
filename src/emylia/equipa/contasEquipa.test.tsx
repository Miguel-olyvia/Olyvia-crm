// 9/12: dar contas da empresa com função, mudar a função, desativar e reativar, na área «Acessos à Olyvia».
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { AcessosTecnicosFora } from "./AcessosTecnicosFora";
import type { ClienteRpc } from "./acessosTecnicos";
import { funcaoProposta, funcoesQueSeDao, palavraPasseDescartavel, type ContaDaEquipa, type GestaoContas } from "./contasEquipa";

afterEach(cleanup);

const TECS = [
  { id: "p-eva", n: "Eva Lopes", sk: "Pintor", ferias: [] },
  { id: "p-ana", n: "Ana Costa", sk: "Ladrilhador", ferias: [] },
];
const FUNCOES = [{ id: "r-tec", nome: "Técnico de obra", codigo: "tecnico_obra" }, { id: "r-sup", nome: "Supervisor de obra", codigo: "supervisor_obra" }];
const L = (o: Record<string, unknown>) => ({ pessoa_id: "", nome: "", email: "", estado: "conta", tipo: "conta", criado_em: null, expira_em: null, aceite_em: null, ultimo_acesso: null, conta_propria: null, ...o });

function falsoRpc(linhas: unknown[]) {
  const chamadas: Array<[string, Record<string, unknown>]> = [];
  const sb: ClienteRpc = {
    rpc: (fn, args) => {
      chamadas.push([fn, args]);
      if (fn === "neg_acessos_tecnicos_listar") return Promise.resolve({ data: linhas, error: null });
      if (fn === "neg_acesso_primeira_entrada_criar") return Promise.resolve({ data: "pr1m31r4pr1m31r4pr1m31r4", error: null });
      return Promise.resolve({ data: null, error: null });
    },
  };
  return { sb, chamadas };
}

function falsasContas(porEmail: Record<string, Partial<ContaDaEquipa>> = {}) {
  const c: GestaoContas = {
    aLer: false, erro: null, funcoes: FUNCOES, podeCriar: true,
    contaPorEmail: (e) => (porEmail[e] ? { utilizadorId: `u-${e}`, email: e, ativa: true, funcaoId: "r-tec", funcaoNome: "Técnico de obra", ultimoAcesso: null, podeMudarFuncao: true, podeDesativar: true, ...porEmail[e] } : null),
    emailDaFicha: (id) => (id === "p-eva" ? "eva@mudelar.pt" : ""),
    criarConta: vi.fn(async () => ({ ok: true as const })),
    mudarFuncao: vi.fn(async () => ({ ok: true as const })),
    desativar: vi.fn(async () => ({ ok: true as const })),
    reativar: vi.fn(async () => ({ ok: true as const })),
  };
  return c;
}

describe("contas da equipa: as regras", () => {
  it("só se dão funções da empresa (nem super administração, nem clientes, nem o técnico de fora)", () => {
    const r = funcoesQueSeDao([
      { id: "1", nome: "Super Admin", codigo: "super_admin" }, { id: "2", nome: "Client", codigo: "client" },
      { id: "3", nome: "Técnico de fora", codigo: "tecnico_fora" }, { id: "4", nome: "Técnico de obra", codigo: "tecnico_obra" },
      { id: "5", nome: "Comercial", codigo: "comercial" }, { id: "4", nome: "Técnico de obra", codigo: "tecnico_obra" },
    ]);
    expect(r.map((f) => f.nome)).toEqual(["Comercial", "Técnico de obra"]);
    expect(funcaoProposta(r)).toBe("4");
  });
  it("a palavra-passe da conta nova é longa e nunca se repete", () => {
    const a = palavraPasseDescartavel(), b = palavraPasseDescartavel();
    expect(a).toHaveLength(32);
    expect(a).not.toBe(b);
    for (const re of [/[A-Z]/, /[a-z]/, /[0-9]/, /[^A-Za-z0-9]/]) expect(a).toMatch(re);
  });
});

describe("contas da equipa: a área dos acessos", () => {
  it("dar acesso com uma função da empresa cria a conta e mostra logo o link da primeira entrada", async () => {
    const { sb, chamadas } = falsoRpc([]);
    const contas = falsasContas();
    render(<AcessosTecnicosFora sb={sb} org="org-1" empresa="Mudelar" tecs={TECS} equipas={[]} origem="https://obra.test" contas={contas} />);
    fireEvent.change(await screen.findByRole("combobox", { name: "Técnico" }), { target: { value: "p-eva" } });
    // o e-mail vem da ficha do RH
    expect((screen.getByRole("textbox", { name: /E-mail do técnico/ }) as HTMLInputElement).value).toBe("eva@mudelar.pt");
    fireEvent.change(screen.getByRole("combobox", { name: "Função" }), { target: { value: "r-tec" } });
    expect(screen.getByText(/Fica com a conta da empresa e esta função/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Criar o link" }));
    await waitFor(() => expect(screen.getByLabelText("O link do acesso").textContent).toBe("https://obra.test/acesso-tecnico/pr1m31r4pr1m31r4pr1m31r4"));
    expect(contas.criarConta).toHaveBeenCalledWith({ pessoaId: "p-eva", nome: "Eva Lopes", email: "eva@mudelar.pt", funcaoId: "r-tec" });
    expect(chamadas.find(([f]) => f === "neg_acesso_primeira_entrada_criar")?.[1]).toEqual({ p_org: "org-1", p_pessoa: "p-eva" });
    expect(chamadas.find(([f]) => f === "neg_acesso_tecnico_criar")).toBeUndefined();
    expect(screen.getByText(/só serve uma vez, para escolher a password/)).toBeTruthy();
  });

  it("sem escolher função, continua a ser o acesso de técnico de fora", async () => {
    const { sb, chamadas } = falsoRpc([]);
    const contas = falsasContas();
    render(<AcessosTecnicosFora sb={sb} org="org-1" empresa="Mudelar" tecs={TECS} equipas={[]} origem="https://obra.test" contas={contas} />);
    fireEvent.change(await screen.findByRole("combobox", { name: "Técnico" }), { target: { value: "p-eva" } });
    fireEvent.click(screen.getByRole("button", { name: "Criar o link" }));
    await waitFor(() => expect(chamadas.find(([f]) => f === "neg_acesso_tecnico_criar")).toBeTruthy());
    expect(contas.criarConta).not.toHaveBeenCalled();
  });

  it("o erro ao criar a conta aparece junto do formulário e não sai link", async () => {
    const { sb } = falsoRpc([]);
    const contas = falsasContas();
    contas.criarConta = vi.fn(async () => ({ ok: false as const, erro: "Este e-mail já tem conta." }));
    render(<AcessosTecnicosFora sb={sb} org="org-1" empresa="Mudelar" tecs={TECS} equipas={[]} origem="https://obra.test" contas={contas} />);
    fireEvent.change(await screen.findByRole("combobox", { name: "Técnico" }), { target: { value: "p-eva" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Função" }), { target: { value: "r-sup" } });
    fireEvent.click(screen.getByRole("button", { name: "Criar o link" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/já tem conta/);
    expect(screen.queryByLabelText("O link do acesso")).toBeNull();
  });

  it("muda a função de uma conta e desativa com confirmação", async () => {
    const { sb } = falsoRpc([L({ pessoa_id: "p-ana", nome: "Ana Costa", email: "ana@mudelar.pt", conta_propria: "Técnico de obra" })]);
    const contas = falsasContas({ "ana@mudelar.pt": {} });
    render(<AcessosTecnicosFora sb={sb} org="org-1" empresa="Mudelar" tecs={TECS} equipas={[]} origem="https://obra.test" contas={contas} />);
    const ana = await screen.findByRole("listitem", { name: "Ana Costa" });
    fireEvent.change(within(ana).getByRole("combobox", { name: "Função de Ana Costa" }), { target: { value: "r-sup" } });
    fireEvent.click(within(ana).getByRole("button", { name: "Guardar a função" }));
    await waitFor(() => expect(contas.mudarFuncao).toHaveBeenCalledWith("u-ana@mudelar.pt", "r-sup"));
    await waitFor(() => expect(within(ana).queryByRole("button", { name: "Guardar a função" })).toBeNull());
    fireEvent.click(within(ana).getByRole("button", { name: /Desativar/ }));
    const grupo = screen.getByRole("group", { name: "Desativar a conta de Ana Costa?" });
    expect(document.activeElement?.textContent).toBe("Não");
    fireEvent.click(within(grupo).getByRole("button", { name: "Sim, desativar" }));
    await waitFor(() => expect(contas.desativar).toHaveBeenCalledWith("u-ana@mudelar.pt"));
  });

  it("as contas desativadas ficam à parte, com «Reativar» e sem link da primeira entrada", async () => {
    const { sb } = falsoRpc([L({ pessoa_id: "p-ana", nome: "Ana Costa", email: "ana@mudelar.pt", conta_propria: "Comercial" })]);
    const contas = falsasContas({ "ana@mudelar.pt": { ativa: false } });
    render(<AcessosTecnicosFora sb={sb} org="org-1" empresa="Mudelar" tecs={TECS} equipas={[]} origem="https://obra.test" contas={contas} />);
    const lista = await screen.findByRole("list", { name: "Contas desativadas" });
    const ana = within(lista).getByRole("listitem", { name: "Ana Costa" });
    expect(screen.queryByRole("list", { name: "Têm conta e nunca entraram" })).toBeNull();
    fireEvent.click(within(ana).getByRole("button", { name: /Reativar/ }));
    await waitFor(() => expect(contas.reativar).toHaveBeenCalledWith("u-ana@mudelar.pt"));
  });
});
