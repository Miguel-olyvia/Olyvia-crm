// CRM → Pessoas BMG (redesenho 22/12): a vista «A contactar» no ecrã — grupos e marcadores, KPI, ações rápidas (tel:/wa.me/mailto:),
// filtros que não trocam a pessoa aberta, o cartão do próximo passo com «Feito → registar», os atalhos de data, «Como correu?»,
// vistas guardadas, estado no URL, estados vazios, teclado (roving, «/») e o telemóvel (ficha como ecrã próprio).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PessoasBmgPagina } from "./PessoasBmgPagina";
import type { PessoasLidas, RegistoLido } from "./pessoasBmg";
import { AGORA, ANA, LIDAS, MANUEL, PAULO, TERESA } from "./fixturasPessoasBmg";
import { CHAVE_ACAO, chaveVistas } from "./aContactar";
import { paraLocal } from "./escritaPessoas";

type Resposta = { data?: unknown; error?: { code?: string; message: string } };
const est = vi.hoisted(() => ({
  largo: true,
  utilizador: "u1" as string | null,
  lidas: null as unknown as PessoasLidas,
  respostas: {} as Record<string, Resposta>,
  chamadas: [] as { nome: string; p: Record<string, unknown> }[],
  toasts: [] as string[],
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    auth: { getSession: async () => ({ data: { session: est.utilizador ? { user: { id: est.utilizador } } : null } }) },
    rpc: async (nome: string, p: Record<string, unknown>) => {
      est.chamadas.push({ nome, p });
      if (nome === "bmg_ler_pessoas") return { data: est.lidas, error: null };
      if (nome === "bmg_ler_proposta_portal") return { data: null, error: null };
      const r = est.respostas[nome];
      return r ? { data: r.data ?? null, error: r.error ?? null } : { data: null, error: { message: `inesperada ${nome}` } };
    },
  },
}));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "o1", name: "BMGest" }, companies: [{ id: "o1", name: "BMGest" }] }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ loading: false, hasPermission: () => true }) }));
vi.mock("@/hooks/use-toast", () => ({ toast: (t: { description?: string }) => { est.toasts.push(t.description ?? ""); } }));

const reg = (x: Partial<RegistoLido> & { id: string }): RegistoLido => ({
  canal: "telefone", em: "2026-12-10T10:00:00Z", resumo: "Falámos", proximo_passo: null, proximo_em: null, por_nome: "Rui Comercial",
  oportunidade_id: null, edificio_id: null, ...x,
});
/** Teresa em atraso (18/12), Ana hoje, Manuel quinta (24/12), Paulo só com a próxima ação da lead (05/01) e frio. */
const COM_FILA: PessoasLidas = {
  ...LIDAS,
  pessoas: [
    { ...ANA, registos: [reg({ id: "ra", em: "2026-12-20T10:00:00Z", resumo: "Pediu visita", proximo_passo: "Ligar a confirmar a visita", proximo_em: "2026-12-21", oportunidade_id: "lc" })], n_registos: 1, ultimo_contacto: "2026-12-20T10:00:00Z" },
    { ...MANUEL, registos: [reg({ id: "rm", proximo_passo: "Pedir as chaves", proximo_em: "2026-12-24", edificio_id: "e1" })], n_registos: 1, ultimo_contacto: "2026-12-10T10:00:00Z" },
    PAULO,
    { ...TERESA, registos: [reg({ id: "r1", em: "2026-12-18T10:00:00Z", resumo: "Confirmou a limpeza de vidros em janeiro", proximo_passo: "Enviar o orçamento dos vidros", proximo_em: "2026-12-18", edificio_id: "e1" })] },
  ],
};

function desenhar(url = "/") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={[url]}><PessoasBmgPagina modulos={{ bmg_edificios: true }} /></MemoryRouter></QueryClientProvider>);
}
const lista = () => screen.getByRole("region", { name: "Lista de pessoas" });
const ficha = () => screen.getByRole("complementary", { name: "Ficha da pessoa" });
const dialogo = () => screen.getByRole("dialog");
const nomesLista = () => within(lista()).getAllByRole("button").map((b) => b.querySelector(".font-semibold")?.textContent).filter(Boolean);
const vista = (nome: RegExp) => screen.getByRole("button", { name: nome });
function visibilidade(estado: "hidden" | "visible") {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => estado });
  act(() => { document.dispatchEvent(new Event("visibilitychange")); });
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  est.largo = true;
  est.utilizador = "u1";
  window.matchMedia = ((q: string) => ({ matches: est.largo, media: q, onchange: null, addListener() {}, removeListener() {},
    addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AGORA);
  est.lidas = COM_FILA;
  est.respostas = {};
  est.chamadas = [];
  est.toasts = [];
});
afterEach(() => { cleanup(); vi.useRealTimers(); Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" }); });

describe("Pessoas BMG: «A contactar»", () => {
  it("abre em «A contactar» (há atraso/hoje): linha de hoje, grupos, marcadores, temperatura e ações rápidas só com dados", async () => {
    desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    expect(vista(/A contactar \(3\)/).getAttribute("aria-pressed")).toBe("true");
    expect(vista(/Todas \(4\)/).getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByText(/· 1 em atraso, 1 hoje$/)).toBeTruthy();
    expect(within(lista()).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Em atraso1", "Hoje1", "Esta semana1"]);
    expect(nomesLista()).toEqual(["Teresa Almeida", "Ana Sobral", "Manuel Rocha"]);
    const linha = (id: string) => lista().querySelector(`[data-pessoa="${id}"]`)!.closest("li") as HTMLElement;
    expect(linha("c-teresa").textContent).toContain("há 3 d");
    expect(linha("c-teresa").textContent).toContain("Enviar o orçamento dos vidros · Edifício Castilho 39");
    expect(linha("c-ana").textContent).toContain("Hoje");
    expect(linha("c-manuel").textContent).toContain("Qui 24");
    expect(linha("c-ana").querySelector("[data-temperatura]")!.textContent).toBe("Quente");
    expect(within(linha("c-ana")).getByRole("link", { name: "Ligar a Ana Sobral" }).getAttribute("href")).toBe("tel:934555010");
    expect(within(linha("c-ana")).getByRole("link", { name: "WhatsApp para Ana Sobral" }).getAttribute("href")).toBe("https://wa.me/351934555010");
    expect(within(linha("c-ana")).getByRole("link", { name: "Email para Ana Sobral" }).getAttribute("href")).toBe("mailto:ana.sobral%40lumen.pt");
    // Manuel só tem telefone (com menos de 9 dígitos não há WhatsApp; aqui tem 9): sem email
    expect(within(linha("c-manuel")).queryByRole("link", { name: /Email para/ })).toBeNull();
    // Teresa não tem telefone: nem Ligar nem WhatsApp
    expect(within(linha("c-teresa")).queryByRole("link", { name: /Ligar a|WhatsApp/ })).toBeNull();
    expect(screen.getByText("3 pessoas · vista A contactar")).toBeTruthy();
  });

  it("KPI: «Em atraso» mostra só esse grupo; «Sem contacto >30 dias» passa a «Todas» com Temperatura: Frio", async () => {
    desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    const kpis = screen.getByRole("region", { name: "A contactar" });
    const atraso = within(kpis).getByRole("button", { name: /Mostrar só os passos em atraso/ });
    fireEvent.click(atraso);
    expect(atraso.getAttribute("aria-pressed")).toBe("true");
    expect(nomesLista()).toEqual(["Teresa Almeida"]);
    fireEvent.click(atraso);
    expect(nomesLista()).toHaveLength(3);
    const frios = within(kpis).getByRole("button", { name: /sem contacto há mais de 30 dias/ });
    expect(frios.querySelector(".bmg-kpi-n")!.textContent).toBe("1");
    fireEvent.click(frios);
    expect(vista(/^Todas/).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Tirar o filtro Temperatura: Frio" })).toBeTruthy();
    expect(nomesLista()).toEqual(["Paulo Matias"]);
  });

  it("abrir uma pessoa leva o foco ao nome; mudar o filtro não a troca e avisa «não cumpre a vista atual · Mostrar na mesma»", async () => {
    desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    fireEvent.click(within(lista()).getByText("Teresa Almeida"));
    const h2 = within(ficha()).getByRole("heading", { level: 2, name: "Teresa Almeida" });
    await waitFor(() => expect(document.activeElement).toBe(h2));
    fireEvent.change(screen.getByRole("searchbox", { name: "Procurar pessoa" }), { target: { value: "Ana" } });
    expect(nomesLista()).toEqual(["Ana Sobral"]);
    expect(within(ficha()).getByRole("heading", { level: 2, name: "Teresa Almeida" })).toBeTruthy();
    expect(within(lista()).getByText(/não cumpre a vista atual/).textContent).toContain("Teresa Almeida");
    expect(screen.getByText("1 pessoa · vista A contactar")).toBeTruthy();
    fireEvent.click(within(lista()).getByRole("button", { name: "Mostrar na mesma" }));
    expect(within(lista()).getByText("fora da vista")).toBeTruthy();
    expect(within(lista()).queryByText(/não cumpre a vista atual/)).toBeNull();
  });

  it("cartão «Próximo passo»: texto, data, atraso, origem; «Feito → registar» abre o registo sobre a mesma ligação, com atalhos de data", async () => {
    est.respostas.bmg_registar_contacto = { data: { ok: true, id: "r9" } };
    desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    fireEvent.click(within(lista()).getByText("Teresa Almeida"));
    const c = within(ficha()).getByTestId("proximo-passo");
    expect(c.textContent).toContain("Enviar o orçamento dos vidros");
    expect(within(c).getByText("18/12/2026")).toBeTruthy();
    expect(within(c).getByText("em atraso há 3 dias")).toBeTruthy();
    expect(within(c).getByText("Do último contacto registado (por Rui Comercial)")).toBeTruthy();
    fireEvent.click(within(c).getByRole("button", { name: "Feito → registar" }));
    expect((within(dialogo()).getByLabelText("Sobre") as HTMLSelectElement).value).toBe("edificio:e1");
    const data = within(dialogo()).getByLabelText("Data do próximo passo") as HTMLInputElement;
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Amanhã" }));
    expect(data.value).toBe("2026-12-22");
    fireEvent.click(within(dialogo()).getByRole("button", { name: "+3 dias" }));
    expect(data.value).toBe("2026-12-24");
    fireEvent.click(within(dialogo()).getByRole("button", { name: "+1 semana" }));
    expect(data.value).toBe("2026-12-28");
    expect(within(dialogo()).getByRole("button", { name: "+1 semana" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.change(within(dialogo()).getByLabelText("Resumo"), { target: { value: "Orçamento enviado" } });
    // duas vezes seguidas: só uma escrita
    const form = within(dialogo()).getByRole("form", { name: "Registar contacto" });
    fireEvent.submit(form);
    fireEvent.submit(form);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const escritas = est.chamadas.filter((x) => x.nome === "bmg_registar_contacto");
    expect(escritas).toHaveLength(1);
    expect(escritas[0]!.p).toMatchObject({ p_dados: { contacto_id: "c-teresa", edificio_id: "e1", proximo_em: "2026-12-28", resumo: "Orçamento enviado" } });
  });

  it("menu «…»: copiar telefone e email com «Copiado»; Apagar separado no fim", async () => {
    const escritos: string[] = [];
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (t: string) => { escritos.push(t); } } });
    desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    fireEvent.click(within(lista()).getByText("Ana Sobral"));
    fireEvent.click(within(ficha()).getByRole("button", { name: "Mais ações para Ana Sobral" }));
    const m = within(ficha()).getByRole("menu", { name: "Mais ações para Ana Sobral" });
    expect(within(m).getAllByRole("menuitem").map((i) => i.textContent)).toEqual(["Copiar telefone", "Copiar email", "Apagar Ana Sobral"]);
    expect(within(m).getByRole("separator")).toBeTruthy();
    fireEvent.click(within(m).getByRole("menuitem", { name: "Copiar telefone" }));
    await waitFor(() => expect(est.toasts).toContain("Telefone: 934555010"));
    expect(escritos).toEqual(["934555010"]);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("a ficha mostrada por omissão (a 1.ª da lista) não fica presa: acompanha a lista ao mudar o filtro", async () => {
    desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    expect(within(ficha()).getByRole("heading", { level: 2, name: "Teresa Almeida" })).toBeTruthy();
    fireEvent.click(within(screen.getByRole("region", { name: "A contactar" })).getByRole("button", { name: /passos de hoje/ }));
    expect(nomesLista()).toEqual(["Ana Sobral"]);
    expect(within(ficha()).getByRole("heading", { level: 2, name: "Ana Sobral" })).toBeTruthy();
    expect(within(lista()).queryByText(/não cumpre a vista atual/)).toBeNull();
  });

  it("cartão: a próxima ação da lead continua à vista quando o passo vem de um registo", async () => {
    est.lidas = { ...COM_FILA, pessoas: COM_FILA.pessoas.map((p) => (p.id === "c-teresa" ? { ...p, proxima_acao: "2027-01-12" } : p)) };
    desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    fireEvent.click(within(lista()).getByText("Teresa Almeida"));
    const c = within(ficha()).getByTestId("proximo-passo");
    expect(c.textContent).toContain("Enviar o orçamento dos vidros");
    expect(c.querySelector("[data-proxima-lead]")!.textContent).toBe("Próxima ação da lead · 12/01/2027");
  });

  it("«Sem data»: recolhido por omissão («Sem data (n)»), fora do contador; só sem data, o vazio diz isso", async () => {
    const semData = (p: (typeof COM_FILA.pessoas)[number]) => ({ ...p, registos: p.registos.map((r) => ({ ...r, proximo_em: null })) });
    est.lidas = { ...COM_FILA, pessoas: COM_FILA.pessoas.map((p) => (p.id === "c-manuel" ? semData(p) : p)) };
    const { unmount } = desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    expect(vista(/A contactar \(2\)/)).toBeTruthy();
    const botao = within(lista()).getByRole("button", { name: "Sem data (1)" });
    expect(botao.getAttribute("aria-expanded")).toBe("false");
    expect(nomesLista()).toEqual(["Teresa Almeida", "Ana Sobral"]);
    fireEvent.click(botao);
    expect(nomesLista()).toEqual(["Teresa Almeida", "Ana Sobral", "Manuel Rocha"]);
    unmount();
    est.lidas = { ...COM_FILA, pessoas: COM_FILA.pessoas.filter((p) => p.id !== "c-paulo").map(semData) };
    desenhar("/?vista=contactar");
    await screen.findByRole("region", { name: "Lista de pessoas" });
    expect(vista(/A contactar \(0\)/)).toBeTruthy();
    expect(within(lista()).getByText("Nada com data em atraso, hoje ou esta semana.")).toBeTruthy();
    expect(within(lista()).getByText("Só há 3 passos sem data: estão em «Sem data», aqui em baixo.")).toBeTruthy();
    expect(within(lista()).getByRole("button", { name: "Sem data (3)" })).toBeTruthy();
    expect(lista().querySelectorAll("[data-linha]")).toHaveLength(0);
  });

  it("uma só ligação editável: o registo é sobre ela por omissão", async () => {
    desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    fireEvent.click(within(lista()).getByText("Ana Sobral"));
    fireEvent.click(within(ficha()).getByRole("button", { name: /Registar contacto/ }));
    expect((within(dialogo()).getByLabelText("Sobre") as HTMLSelectElement).value).toBe("lead:lc");
  });
});

describe("Pessoas BMG: «Como correu?»", () => {
  async function ligarAAna() {
    desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    fireEvent.click(within(lista()).getByText("Ana Sobral"));
    fireEvent.click(within(ficha()).getAllByRole("link", { name: "Ligar a Ana Sobral" })[0]!);
    expect(JSON.parse(window.sessionStorage.getItem(CHAVE_ACAO)!)).toMatchObject({ pessoaId: "c-ana", canal: "telefone", hora: AGORA.getTime() });
  }

  it("fora mais de 10 s: barra não modal (aviso em aria-live sempre montado); «Registar» abre o registo com o canal e a hora; registado, esquece", async () => {
    est.respostas.bmg_registar_contacto = { data: { ok: true, id: "r9" } };
    await ligarAAna();
    visibilidade("hidden");
    vi.setSystemTime(AGORA.getTime() + 95_000);
    visibilidade("visible");
    const barra = await screen.findByTestId("bmg-como-correu");
    const aviso = screen.getByTestId("bmg-como-correu-aviso");
    expect(aviso.getAttribute("role")).toBe("status");
    expect(aviso.textContent).toBe("Como correu a chamada com Ana Sobral?");
    expect(within(barra).getByText("Como correu a chamada com Ana Sobral?")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull(); // não é modal
    // também no cartão do próximo passo, enquanto pendente
    expect(within(ficha()).getByRole("button", { name: "Registar a chamada de há 2 min" })).toBeTruthy();
    fireEvent.click(within(barra).getByRole("button", { name: "Registar" }));
    expect((within(dialogo()).getByLabelText("Canal") as HTMLSelectElement).value).toBe("telefone");
    expect((within(dialogo()).getByLabelText("Quando") as HTMLInputElement).value).toBe(paraLocal(AGORA));
    fireEvent.change(within(dialogo()).getByLabelText("Resumo"), { target: { value: "Confirmou a visita" } });
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Registar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(est.chamadas.find((x) => x.nome === "bmg_registar_contacto")!.p).toMatchObject({
      p_dados: { contacto_id: "c-ana", canal: "telefone", em: new Date(paraLocal(AGORA)).toISOString(), oportunidade_id: "lc" },
    });
    expect(window.sessionStorage.getItem(CHAVE_ACAO)).toBeNull();
    expect(screen.queryByTestId("bmg-como-correu")).toBeNull();
    // a região aria-live continua montada, agora vazia
    expect(screen.getByTestId("bmg-como-correu-aviso").textContent).toBe("");
    expect(within(ficha()).queryByRole("button", { name: /Registar a chamada/ })).toBeNull();
  });

  it("menos de 10 s fora: nada; Esc esconde e não volta a perguntar por essa chamada (o cartão continua); «Agora não» esquece", async () => {
    await ligarAAna();
    visibilidade("hidden");
    vi.setSystemTime(AGORA.getTime() + 5_000);
    visibilidade("visible");
    expect(screen.queryByTestId("bmg-como-correu")).toBeNull();
    visibilidade("hidden");
    vi.setSystemTime(AGORA.getTime() + 60_000);
    visibilidade("visible");
    expect(await screen.findByTestId("bmg-como-correu")).toBeTruthy();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByTestId("bmg-como-correu")).toBeNull();
    expect(JSON.parse(window.sessionStorage.getItem(CHAVE_ACAO)!)).toMatchObject({ pessoaId: "c-ana", perguntada: true });
    visibilidade("hidden");
    vi.setSystemTime(AGORA.getTime() + 120_000);
    visibilidade("visible");
    expect(screen.queryByTestId("bmg-como-correu")).toBeNull();
    expect(within(ficha()).getByRole("button", { name: /Registar a chamada de há/ })).toBeTruthy();
    // uma chamada nova volta a perguntar; «Agora não» esquece
    fireEvent.click(within(ficha()).getAllByRole("link", { name: "Ligar a Ana Sobral" })[0]!);
    visibilidade("hidden");
    vi.setSystemTime(AGORA.getTime() + 200_000);
    visibilidade("visible");
    fireEvent.click(within(await screen.findByTestId("bmg-como-correu")).getByRole("button", { name: "Agora não" }));
    expect(screen.queryByTestId("bmg-como-correu")).toBeNull();
    expect(window.sessionStorage.getItem(CHAVE_ACAO)).toBeNull();
    expect(within(ficha()).queryByRole("button", { name: /Registar a chamada/ })).toBeNull();
  });

  it("sem pode_editar: não pergunta", async () => {
    est.lidas = { ...COM_FILA, pessoas: COM_FILA.pessoas.map((p) => ({ ...p, pode_editar: false })) };
    await ligarAAna();
    visibilidade("hidden");
    vi.setSystemTime(AGORA.getTime() + 60_000);
    visibilidade("visible");
    expect(screen.queryByTestId("bmg-como-correu")).toBeNull();
  });
});

describe("Pessoas BMG: filtros, vistas e URL", () => {
  it("popover com contagens; guardar a vista, limpar, voltar a aplicar e apagar (localStorage por utilizador e empresa)", async () => {
    desenhar("/?vista=todas");
    await screen.findByRole("region", { name: "Lista de pessoas" });
    fireEvent.click(screen.getByRole("button", { name: "Temperatura" }));
    const painel = screen.getByRole("dialog", { name: "Filtrar por Temperatura" });
    const opcoes = within(painel).getAllByRole("button").map((b) => b.textContent);
    expect(opcoes).toEqual(["Quente3", "Frio1"]); // só as opções com alguém
    fireEvent.click(within(painel).getByRole("button", { name: /^Frio/ }));
    expect(nomesLista()).toEqual(["Paulo Matias"]);
    fireEvent.click(screen.getByRole("button", { name: /^Vistas/ }));
    const vs = screen.getByRole("dialog", { name: "Vistas guardadas" });
    fireEvent.change(within(vs).getByLabelText("Nome da vista"), { target: { value: "Frios" } });
    fireEvent.click(within(vs).getByRole("button", { name: "Guardar" }));
    // a chave é deste utilizador nesta empresa
    expect(JSON.parse(window.localStorage.getItem(chaveVistas("u1", "o1"))!)).toMatchObject([{ nome: "Frios", vista: "todas", filtros: { temperatura: "frio" } }]);
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    expect(nomesLista()).toHaveLength(4);
    fireEvent.click(within(screen.getByRole("dialog", { name: "Vistas guardadas" })).getByRole("button", { name: "Frios" }));
    expect(nomesLista()).toEqual(["Paulo Matias"]);
    fireEvent.click(screen.getByRole("button", { name: /^Vistas/ }));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Vistas guardadas" })).getByRole("button", { name: "Apagar a vista Frios" }));
    expect(JSON.parse(window.localStorage.getItem(chaveVistas("u1", "o1"))!)).toEqual([]);
  });

  it("sem saber quem é o utilizador, «Guardar» a vista fica desativado (e não grava)", async () => {
    est.utilizador = null;
    desenhar("/?vista=todas&temp=frio");
    await screen.findByRole("region", { name: "Lista de pessoas" });
    fireEvent.click(screen.getByRole("button", { name: /^Vistas/ }));
    const vs = screen.getByRole("dialog", { name: "Vistas guardadas" });
    fireEvent.change(within(vs).getByLabelText("Nome da vista"), { target: { value: "Frios" } });
    expect((within(vs).getByRole("button", { name: "Guardar" }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(vs).getByText(/as vistas guardam-se por utilizador/)).toBeTruthy();
    fireEvent.submit(within(vs).getByLabelText("Nome da vista").closest("form")!);
    expect(Object.keys(window.localStorage).filter((k) => k.startsWith("bmg-pessoas:vistas"))).toEqual([]);
  });

  it("filtro de ligação que já não existe (outra empresa / vista antiga): não conta e sai do URL", async () => {
    desenhar("/?vista=todas&lig=lead:nao-existe");
    await screen.findByRole("region", { name: "Lista de pessoas" });
    expect(nomesLista()).toHaveLength(4);
    expect(screen.queryByRole("button", { name: /Tirar o filtro Edifício ou lead/ })).toBeNull();
  });

  it("o URL traz a vista, os filtros e a pessoa (o Voltar repõe o ecrã)", async () => {
    desenhar("/?vista=todas&temp=frio&pessoa=c-teresa");
    await screen.findByRole("region", { name: "Lista de pessoas" });
    expect(vista(/^Todas/).getAttribute("aria-pressed")).toBe("true");
    expect(nomesLista()).toEqual(["Paulo Matias"]);
    expect(within(ficha()).getByRole("heading", { level: 2, name: "Teresa Almeida" })).toBeTruthy();
    expect(within(lista()).getByText(/não cumpre a vista atual/)).toBeTruthy();
  });

  it("«Todas»: último contacto escrito e todos os avisos contados («Dia 30 +1»)", async () => {
    desenhar("/?vista=todas");
    await screen.findByRole("region", { name: "Lista de pessoas" });
    const paulo = lista().querySelector('[data-pessoa="c-paulo"]') as HTMLElement;
    expect(paulo.textContent).toContain("Último contacto há 41 dias");
    expect(paulo.textContent).toContain("Dia 30 +1");
    expect(paulo.querySelector("[data-temperatura]")!.textContent).toBe("Frio");
  });

  it("fila limpa: «Nada em atraso nem para hoje.» com a ligação para quem está sem contacto há mais de 30 dias", async () => {
    est.lidas = LIDAS;
    desenhar("/?vista=contactar");
    await screen.findByRole("region", { name: "Lista de pessoas" });
    expect(within(lista()).getByText("Nada em atraso nem para hoje.")).toBeTruthy();
    fireEvent.click(within(lista()).getByRole("button", { name: "Ver 1 pessoa sem contacto há mais de 30 dias" }));
    expect(vista(/^Todas/).getAttribute("aria-pressed")).toBe("true");
    expect(nomesLista()).toEqual(["Paulo Matias"]);
  });

  it("sem nenhum passo marcado: estado vazio próprio", async () => {
    est.lidas = { ...LIDAS, pessoas: LIDAS.pessoas.map((p) => ({ ...p, proxima_acao: null })) };
    desenhar("/?vista=contactar");
    await screen.findByRole("region", { name: "Lista de pessoas" });
    expect(within(lista()).getByText("Ainda sem próximos passos marcados.")).toBeTruthy();
  });
});

describe("Pessoas BMG: teclado e telemóvel", () => {
  it("uma só paragem de Tab na lista; ↑/↓ andam; «/» vai à pesquisa (não quando se escreve noutro campo)", async () => {
    desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    const linhas = [...lista().querySelectorAll<HTMLElement>("[data-linha]")];
    expect(linhas.map((l) => l.tabIndex)).toEqual([0, -1, -1]);
    linhas[0]!.focus();
    fireEvent.keyDown(linhas[0]!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(linhas[1]);
    // o tabIndex vem do estado (React), não de setAttribute: sobrevive a um novo desenho
    expect([...lista().querySelectorAll<HTMLElement>("[data-linha]")].map((l) => l.tabIndex)).toEqual([-1, 0, -1]);
    fireEvent.click(within(screen.getByRole("region", { name: "A contactar" })).getByRole("button", { name: /passos desta semana/ }));
    fireEvent.click(within(screen.getByRole("region", { name: "A contactar" })).getByRole("button", { name: /passos desta semana/ }));
    expect([...lista().querySelectorAll<HTMLElement>("[data-linha]")].map((l) => l.tabIndex)).toEqual([-1, 0, -1]);
    linhas.splice(0, linhas.length, ...lista().querySelectorAll<HTMLElement>("[data-linha]"));
    linhas[1]!.focus();
    fireEvent.keyDown(linhas[1]!, { key: "End" });
    expect(document.activeElement).toBe(linhas[2]);
    fireEvent.keyDown(linhas[2]!, { key: "ArrowUp" });
    expect(document.activeElement).toBe(linhas[1]);
    fireEvent.keyDown(document.body, { key: "/" });
    expect(document.activeElement).toBe(screen.getByRole("searchbox", { name: "Procurar pessoa" }));
  });

  it("< 1024 px: só a lista; a pessoa abre num ecrã próprio com «Voltar à lista» e a barra de ações em baixo", async () => {
    est.largo = false;
    desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    expect(screen.queryByRole("complementary", { name: "Ficha da pessoa" })).toBeNull();
    fireEvent.click(within(lista()).getByText("Ana Sobral"));
    expect(within(ficha()).getByRole("heading", { level: 2, name: "Ana Sobral" })).toBeTruthy();
    expect(screen.queryByRole("region", { name: "Lista de pessoas" })).toBeNull();
    const barra = within(ficha()).getByRole("navigation", { name: "Ações rápidas" });
    expect(within(barra).getByRole("link", { name: "Ligar a Ana Sobral" })).toBeTruthy();
    expect(within(barra).getByRole("button", { name: /Registar/ })).toBeTruthy();
    fireEvent.click(within(ficha()).getByRole("button", { name: "Voltar à lista" }));
    expect(await screen.findByRole("region", { name: "Lista de pessoas" })).toBeTruthy();
    expect(screen.queryByRole("complementary", { name: "Ficha da pessoa" })).toBeNull();
  });
});
