// CRM → Pessoas BMG: o aviso e a janela «Possíveis duplicados» no ecrã, com as RPC simuladas. O servidor de teste tira a pessoa que
// saiu e os pares tratados das leituras seguintes, como a base fará.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PessoasBmgPagina } from "./PessoasBmgPagina";
import type { PessoasLidas } from "./pessoasBmg";
import type { ParLido } from "./duplicados";
import { AGORA, LIDAS, pessoa, portal } from "./fixturasPessoasBmg";

type Erro = { code?: string; message: string };
const est = vi.hoisted(() => ({
  lidas: null as unknown as PessoasLidas,
  pares: [] as unknown[],
  erroPares: null as { code?: string; message: string } | null,
  erroEscrita: null as { code?: string; message: string } | null,
  espera: null as Promise<void> | null,
  esperaPares: null as Promise<void> | null,
  chamadas: [] as { nome: string; p: Record<string, unknown> }[],
  toasts: [] as string[],
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (nome: string, p: Record<string, unknown>) => {
      est.chamadas.push({ nome, p });
      const pares = est.pares as ParLido[];
      if (nome === "bmg_ler_pessoas") return { data: est.lidas, error: null };
      if (nome === "bmg_ler_duplicados" && est.esperaPares) await est.esperaPares;
      if (nome === "bmg_guardar_pessoa") {
        est.lidas = { ...est.lidas, pessoas: est.lidas.pessoas.map((x) => (x.id === "r1" ? { ...x, cargo: "Porteira" } : x)) };
        return { data: { ok: true, id: "r1", criada: false, ligacao: null }, error: null };
      }
      if (nome === "bmg_ler_duplicados") return est.erroPares ? { data: null, error: est.erroPares } : { data: { total: pares.length, pares }, error: null };
      if (nome === "bmg_juntar_pessoas" || nome === "bmg_marcar_pessoas_distintas") {
        if (est.espera) await est.espera;
        if (est.erroEscrita) return { data: null, error: est.erroEscrita };
        if (nome === "bmg_marcar_pessoas_distintas") {
          est.pares = pares.filter((x) => !(x.a === p.p_a && x.b === p.p_b));
          return { data: { ok: true }, error: null };
        }
        const { sai_id, fica_id } = p.p_dados as { sai_id: string; fica_id: string };
        est.lidas = { ...est.lidas, pessoas: est.lidas.pessoas.filter((x) => x.id !== sai_id) };
        est.pares = pares.filter((x) => x.a !== sai_id && x.b !== sai_id);
        return { data: { ok: true, id: fica_id, juntada_id: sai_id, ligacoes: 1, registos: 0, portal_movido: false }, error: null };
      }
      return { data: null, error: null };
    },
  },
}));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "o1", name: "BMGest" }, companies: [{ id: "o1", name: "BMGest" }] }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ loading: false, hasPermission: () => true }) }));
vi.mock("@/hooks/use-toast", () => ({ toast: (t: { description?: string }) => { est.toasts.push(t.description ?? ""); } }));
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const J1 = pessoa({ id: "j1", nome: "João Reis", email: "joao@a.pt", telefone: "911 111 111", notas: "Liga de manhã", portal: portal({ utilizador_id: "u9" }) });
const J2 = pessoa({ id: "j2", nome: "João Reis", email: "joao@b.pt", telefone: "911111111", cargo: "Gerente", notas: "Prefere email", n_registos: 9 });
const R1 = pessoa({ id: "r1", nome: "Rita Nunes" });
const R2 = pessoa({ id: "r2", nome: "Rita Nunez" });
const PAR_R: ParLido = { a: "r1", b: "r2", motivos: ["nome_parecido"], forca: "provavel", pode_juntar: true, impedimento: null };
const PAR_J: ParLido = { a: "j1", b: "j2", motivos: ["telefone", "nome_igual"], forca: "forte", pode_juntar: true, impedimento: null };

let url = "";
function Local() { url = useLocation().search; return null; }
function desenhar(rota = "/") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={[rota]}><PessoasBmgPagina modulos={{ bmg_edificios: true }} /><Local /></MemoryRouter></QueryClientProvider>);
}
const dialogo = () => screen.getByRole("dialog");
const escritas = (nome: string) => est.chamadas.filter((c) => c.nome === nome).map((c) => c.p);
const botao = (nome: string | RegExp) => within(dialogo()).getByRole("button", { name: nome }) as HTMLButtonElement;
const radio = (grupo: string, nome: RegExp) => within(within(dialogo()).getByRole("group", { name: grupo })).getByRole("radio", { name: nome }) as HTMLInputElement;
const titulo = (nome: string) => within(dialogo()).findByRole("heading", { level: 3, name: nome });
async function abrir(rota?: string) {
  desenhar(rota);
  fireEvent.click(await screen.findByRole("button", { name: /^Rever/ }));
}
const compararJoao = () => fireEvent.click(botao("Comparar João Reis e João Reis"));

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.matchMedia = ((q: string) => ({ matches: true, media: q, onchange: null, addListener() {}, removeListener() {},
    addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AGORA);
  est.lidas = { ...LIDAS, pessoas: [...LIDAS.pessoas, J1, J2, R1, R2] };
  est.pares = [PAR_R, PAR_J, { ...PAR_J, b: "nao-visivel" }];
  est.erroPares = null; est.erroEscrita = null; est.espera = null; est.esperaPares = null; est.chamadas = []; est.toasts = [];
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("aviso", () => {
  it("conta só os pares visíveis e abre a lista, com os fortes primeiro e o motivo em palavras", async () => {
    await abrir();
    expect(screen.getByTestId("aviso-duplicados").textContent).toContain("2 possíveis duplicados");
    const itens = within(within(dialogo()).getByRole("list", { name: "Pares por rever" })).getAllByRole("listitem");
    expect(itens.map((i) => i.getAttribute("data-par"))).toEqual(["j1|j2", "r1|r2"]);
    expect(itens[0]!.textContent).toContain("Mesmo telefone");
    expect(itens[0]!.textContent).toContain("Mesmo nome");
    expect(itens[1]!.textContent).toContain("Nome parecido");
  });
  it("sem permissão de editar não se pede a leitura", async () => {
    est.lidas = { ...est.lidas, permissoes: { ...est.lidas.permissoes, editar: false } };
    desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    expect(escritas("bmg_ler_duplicados")).toHaveLength(0);
    expect(screen.queryByTestId("aviso-duplicados")).toBeNull();
  });
  it.each<[string, Erro]>([
    ["a função ainda não existir", { code: "PGRST202", message: "Could not find the function" }],
    ["o servidor recusar", { message: "BMG003: falhou" }],
  ])("%s: não há aviso e a página continua igual", async (_n, erro) => {
    est.erroPares = erro;
    desenhar();
    await waitFor(() => expect(escritas("bmg_ler_duplicados")).toHaveLength(1));
    expect(await screen.findByRole("region", { name: "Lista de pessoas" })).toBeTruthy();
    expect(screen.queryByTestId("aviso-duplicados")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(est.toasts).toEqual([]);
  });
});

describe("as outras escritas da página", () => {
  it("não esperam pela leitura dos duplicados, que volta a pedir-se quando as pessoas mudam", async () => {
    desenhar("/?pessoa=r1");
    await screen.findByTestId("aviso-duplicados");
    const antes = escritas("bmg_ler_duplicados").length;
    est.esperaPares = new Promise(() => undefined); // nunca responde
    fireEvent.click(within(screen.getByRole("complementary", { name: "Ficha da pessoa" })).getByRole("button", { name: /^Editar/ }));
    fireEvent.change(within(dialogo()).getByLabelText("Cargo"), { target: { value: "Porteira" } });
    fireEvent.click(botao("Guardar"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(escritas("bmg_ler_duplicados")).toHaveLength(antes + 1));
  });
});

describe("comparar e juntar", () => {
  it("propõe quem tem portal, só pergunta o que é diferente e grava o que se escolheu; depois passa ao par seguinte", async () => {
    await abrir("/?pessoa=j2");
    compararJoao();
    expect(document.activeElement?.textContent).toBe("João Reis e João Reis");
    expect(radio("Quem fica", /Pessoa 1/).checked).toBe(true);
    expect(radio("Email", /joao@a\.pt/).checked).toBe(true);
    expect(radio("Notas", /as duas/).checked).toBe(true);
    // o mesmo telefone (escrito de outra maneira) e o cargo que só uma tem não se perguntam
    expect(within(within(dialogo()).getByRole("group", { name: "Telefone" })).queryByRole("radio")).toBeNull();
    expect(within(dialogo()).getByRole("group", { name: "Cargo" }).textContent).toContain("fica o que está preenchido");
    expect(dialogo().textContent).toContain("Não se pode desfazer.");
    fireEvent.click(radio("Email", /joao@b\.pt/));
    fireEvent.click(botao("Juntar"));
    await titulo("Rita Nunes e Rita Nunez");
    expect(escritas("bmg_juntar_pessoas")).toEqual([{ p_dados: {
      fica_id: "j1", sai_id: "j2", campos: { nome: "fica", email: "sai", telefone: "fica", entidade: "fica", cargo: "sai", notas: "ambas" },
    } }]);
    expect(est.toasts).toEqual(["Pessoas juntadas."]);
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Rita Nunes e Rita Nunez"));
    // a ficha aberta era a da pessoa que saiu
    expect(url).toContain("pessoa=j1");
  });

  it("trocar quem fica recalcula as omissões e avisa que o portal também passa", async () => {
    await abrir("/?pessoa=j2");
    compararJoao();
    fireEvent.click(radio("Email", /joao@b\.pt/));
    fireEvent.click(radio("Quem fica", /Pessoa 2/));
    expect(radio("Email", /joao@b\.pt/).checked).toBe(true);
    expect(dialogo().textContent).toContain("tal como o acesso ao portal");
    fireEvent.click(botao("Juntar"));
    await titulo("Rita Nunes e Rita Nunez");
    expect(escritas("bmg_juntar_pessoas")).toEqual([{ p_dados: {
      fica_id: "j2", sai_id: "j1", campos: { nome: "fica", email: "fica", telefone: "fica", entidade: "fica", cargo: "fica", notas: "ambas" },
    } }]);
    expect(url).toContain("pessoa=j2");
  });

  it("um duplo clique grava uma vez; durante a gravação não fecha nem muda de par", async () => {
    let soltar!: () => void;
    est.espera = new Promise<void>((ok) => { soltar = ok; });
    await abrir();
    compararJoao();
    const b = botao("Juntar");
    act(() => { b.click(); b.click(); });
    await waitFor(() => expect(botao("A juntar…").disabled).toBe(true));
    expect(botao("Não são a mesma pessoa").disabled).toBe(true);
    fireEvent.keyDown(dialogo(), { key: "Escape" });
    expect(within(dialogo()).getByRole("heading", { name: "João Reis e João Reis" })).toBeTruthy();
    soltar();
    await titulo("Rita Nunes e Rita Nunez");
    expect(escritas("bmg_juntar_pessoas")).toHaveLength(1);
  });

  it("o erro do servidor fica na janela, sem toast, e o par continua à vista", async () => {
    est.erroEscrita = { code: "23514", message: "BMG178: As duas pessoas têm acesso ao portal." };
    await abrir();
    compararJoao();
    fireEvent.click(botao("Juntar"));
    expect((await within(dialogo()).findByRole("alert")).textContent).toBe("As duas pessoas têm acesso ao portal.");
    expect(within(dialogo()).getByRole("heading", { name: "João Reis e João Reis" })).toBeTruthy();
    await waitFor(() => expect(botao("Juntar").disabled).toBe(false));
    expect(est.toasts).toEqual([]);
  });

  it.each([["portal", "Portal do cliente"], ["permissao", "Falta-lhe permissão"]] as const)("impedimento %s: «Juntar» desativado e a explicação", async (impedimento, texto) => {
    est.pares = [{ ...PAR_J, pode_juntar: false, impedimento }];
    await abrir();
    compararJoao();
    const b = botao("Juntar");
    expect(b.disabled).toBe(true);
    expect(document.getElementById(b.getAttribute("aria-describedby")!)?.textContent).toContain(texto);
    expect(botao("Não são a mesma pessoa").disabled).toBe(false);
  });
});

describe("não são a mesma pessoa", () => {
  it("na comparação passa ao seguinte; no fim fica a mensagem de vazio e o aviso sai", async () => {
    await abrir();
    compararJoao();
    fireEvent.click(botao("Não são a mesma pessoa"));
    await titulo("Rita Nunes e Rita Nunez");
    await waitFor(() => expect(botao("Não são a mesma pessoa").disabled).toBe(false));
    fireEvent.click(botao("Não são a mesma pessoa"));
    await titulo("Não há duplicados por rever.");
    expect(escritas("bmg_marcar_pessoas_distintas")).toEqual([{ p_a: "j1", p_b: "j2" }, { p_a: "r1", p_b: "r2" }]);
    expect(screen.queryByTestId("aviso-duplicados")).toBeNull();
  });
  it("na lista, o par sai mesmo que a leitura seguinte falhe", async () => {
    await abrir();
    est.erroPares = { message: "BMG003: falhou" };
    fireEvent.click(botao("Não são a mesma pessoa: Rita Nunes e Rita Nunez"));
    await titulo("1 par por rever");
    expect(dialogo().querySelector('[data-par="r1|r2"]')).toBeNull();
  });
});
