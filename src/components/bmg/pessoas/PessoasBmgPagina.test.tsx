// CRM → Pessoas BMG (fase 2 + redesenho 22/12): o ecrã ligado a bmg_ler_pessoas (simulada). Uma só leitura, cartões por papel que
// filtram (em «Todas»), pesquisa, ficha com tel:/mailto:, ligações com as rotas reais, mapa de decisão dentro da ligação, fontes só
// com permissão, BMG002 = sem acesso e estados vazios. (Ecrã largo por omissão: o setup dos testes diz matchMedia sempre falso.)
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PessoasBmgPagina } from "./PessoasBmgPagina";
import { AGORA, LIDAS, LIDAS_SO_LEADS, PUBLICACAO_LUMEN } from "./fixturasPessoasBmg";

const est = vi.hoisted(() => ({
  largo: true, perms: new Set<string>(), recusar: false, falhar: null as null | { code: string; message: string }, org: "o1" as string | null, chamadas: [] as string[],
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (nome: string, p: Record<string, unknown>) => {
      est.chamadas.push(nome);
      switch (nome) {
        case "bmg_ler_pessoas":
          if (p.p_org !== "o1") return { data: null, error: { message: "org errada" } };
          if (est.falhar) return { data: null, error: est.falhar };
          if (est.recusar) return { data: null, error: { code: "42501", message: "BMG002: Sem permissão para ver as pessoas nesta empresa." } };
          // o servidor só devolve o que as permissões deixam (aqui: só leads, ou tudo)
          return { data: est.perms.has("bmg.portal.gerir") ? LIDAS : LIDAS_SO_LEADS, error: null };
        case "bmg_ler_proposta_portal": return { data: p.p_id === "la" ? PUBLICACAO_LUMEN : null, error: null };
        default: return { data: null, error: { message: `inesperada ${nome}` } };
      }
    },
  },
}));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: est.org ? { id: est.org, name: "BMGest" } : null }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ loading: false, hasPermission: (p: string) => est.perms.has(p) }) }));

const TODAS = ["bmg.comercial.ver", "bmg.comercial.editar", "bmg.edificios.ver", "bmg.portal.gerir"];
const MODULOS = { bmg_edificios: true };

function desenhar(modulos: Record<string, boolean> = MODULOS) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}><MemoryRouter><PessoasBmgPagina modulos={modulos} /></MemoryRouter></QueryClientProvider>,
  );
}
const lista = () => screen.getByRole("region", { name: "Lista de pessoas" });
const nomesLista = () => within(lista()).getAllByRole("button").map((b) => b.querySelector(".font-semibold")?.textContent).filter(Boolean);
const ficha = () => screen.getByRole("complementary", { name: "Ficha da pessoa" });
const abrirMapa = (lead: string) => fireEvent.click(within(ficha()).getByRole("button", { name: `Mapa de decisão · Lead ${lead}` }));

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  est.largo = true;
  window.matchMedia = ((q: string) => ({ matches: est.largo, media: q, onchange: null, addListener() {}, removeListener() {},
    addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AGORA);
  est.perms = new Set(TODAS);
  est.recusar = false;
  est.falhar = null;
  est.org = "o1";
  est.chamadas = [];
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("Pessoas BMG: ecrã", () => {
  it("topo, nota dos colaboradores, cartões por papel e a lista sem internos", async () => {
    desenhar();
    expect(await screen.findByRole("region", { name: "Lista de pessoas" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1, name: "Pessoas" })).toBeTruthy();
    expect(screen.getByText("CRM · BMGest")).toBeTruthy();
    // a 2.ª frase do cabeçalho passou para o botão «i» (não se perde: desdobra)
    const info = screen.getByRole("button", { name: "Mais informação sobre Pessoas" });
    const nota = screen.getByText("Não inclui colaboradores nem utilizadores da Olyvia — esses estão em Recursos Humanos.");
    expect(info.getAttribute("aria-expanded")).toBe("false");
    expect(nota.hidden).toBe(true);
    fireEvent.click(info);
    expect(info.getAttribute("aria-expanded")).toBe("true");
    expect(nota.hidden).toBe(false);
    expect(info.getAttribute("aria-controls")).toBe(nota.id);
    // sem nada em atraso nem para hoje (nem vista usada antes): abre em «Todas»
    expect(screen.getByRole("button", { name: /Todas \(4\)/ }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: /A contactar \(0\)/ }).getAttribute("aria-pressed")).toBe("false");
    // a pesquisa diz tudo o que procura
    expect(screen.getByRole("searchbox", { name: "Procurar pessoa" }).getAttribute("placeholder")).toBe("Procurar nome, email, telefone, entidade, cargo, edifício ou lead");
    const papeis = within(screen.getByRole("region", { name: "Papéis" })).getAllByRole("button");
    expect(papeis.map((b) => b.querySelector(".bmg-kpi-l")?.textContent)).toEqual([
      "Decisores", "Administradores", "Gestores de contrato", "Condóminos", "Porteiros e concierge", "Outros contactos",
    ]);
    expect(nomesLista()).toEqual(["Ana Sobral", "Manuel Rocha", "Paulo Matias", "Teresa Almeida"]);
    // tudo numa leitura (mais a dos duplicados): nada das leituras antigas (uma por lead e por edifício) nem o aviso do limite de 100
    expect(est.chamadas.filter((c) => c !== "bmg_ler_proposta_portal")).toEqual(["bmg_ler_pessoas", "bmg_ler_duplicados"]);
    expect(screen.queryByText(/mais recentes/)).toBeNull();
    // «Importar contactos» ao lado de «+ Nova pessoa» (com permissoes.editar), como na maquete
    expect(screen.getByRole("button", { name: /Importar contactos/ })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Nova lead|Workflow/ })).toBeNull();
  });

  it("o cartão do papel filtra a lista; «Limpar filtros» limpa", async () => {
    desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    const decisores = within(screen.getByRole("region", { name: "Papéis" })).getAllByRole("button")[0]!;
    fireEvent.click(decisores);
    expect(decisores.getAttribute("aria-pressed")).toBe("true");
    expect(nomesLista()).toEqual(["Paulo Matias"]);
    // o filtro fica numa ficha removível
    expect(screen.getByRole("button", { name: "Tirar o filtro Papel: Decisores" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));
    expect(nomesLista()).toHaveLength(4);
  });

  it("pesquisa por nome, edifício e telefone", async () => {
    desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    const q = screen.getByRole("searchbox", { name: "Procurar pessoa" });
    fireEvent.change(q, { target: { value: "castilho" } });
    expect(nomesLista()).toEqual(["Manuel Rocha", "Teresa Almeida"]);
    fireEvent.change(q, { target: { value: "934 555" } });
    expect(nomesLista()).toEqual(["Ana Sobral"]);
    fireEvent.change(q, { target: { value: "zzz" } });
    expect(screen.getByText("Nenhuma pessoa com este filtro.")).toBeTruthy();
    // o estado vazio mostra o filtro e «Limpar filtros»
    expect(screen.getAllByRole("button", { name: "Tirar o filtro Pesquisa: «zzz»" }).length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByRole("button", { name: "Limpar filtros" })[0]!);
    expect(nomesLista()).toHaveLength(4);
  });

  it("ficha: telefone (tel:), email (mailto:), portal, avisos e as ligações com as rotas reais", async () => {
    desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    fireEvent.click(within(lista()).getByText("Teresa Almeida"));
    const f = ficha();
    expect(within(f).getByRole("heading", { level: 2, name: "Teresa Almeida" })).toBeTruthy();
    expect(within(f).getByRole("link", { name: /teresa@gestaocastilho\.pt/i }).getAttribute("href")).toBe("mailto:teresa%40gestaocastilho.pt"); // endereço codificado (encodeURIComponent)
    expect(within(f).getByText("Portal: pode aprovar")).toBeTruthy();
    expect(within(f).getByRole("note").textContent).toBe("1 pedido do portal por tratar.");
    expect(within(f).getByRole("link", { name: /Abrir a lead → Castilho 39/ }).getAttribute("href")).toBe("/edificios/leads/lb");
    expect(within(f).getByRole("link", { name: /Abrir o edifício → Edifício Castilho 39/ }).getAttribute("href")).toBe("/edificios/e1");
    // em «Atividade», uma só vez (o registo e o seu evento juntam-se), com o canal, quem registou e sobre o quê
    expect(within(f).getAllByText(/Confirmou a limpeza de vidros em janeiro/)).toHaveLength(1);
    const reg = f.querySelector("[data-registo=r1]") as HTMLElement;
    expect(reg.textContent).toContain("Telefone · por Rui Comercial · sobre Edifício Castilho 39");
    expect(within(f).getByText(/Lâmpadas fundidas no hall/)).toBeTruthy();
    expect(within(f).getByText("Castilho 39 · Edifício Castilho 39", { exact: false })).toBeTruthy();
    expect(within(f).getByText("Portal do cliente · desde 03/09/2026")).toBeTruthy();

    fireEvent.click(within(lista()).getByText("Paulo Matias"));
    const p = ficha();
    expect(within(p).getByRole("link", { name: /934 111 222/ }).getAttribute("href")).toBe("tel:934111222");
    expect(within(p).getByRole("link", { name: /p\.matias@lumen\.pt/ }).getAttribute("href")).toBe("mailto:p.matias%40lumen.pt");
    expect(within(p).getByText("Sem acesso ao portal")).toBeTruthy();
    // sem registos: o próximo passo é a próxima ação da lead (com a data)
    const passo = within(p).getByTestId("proximo-passo");
    expect(within(passo).getByText("05/01/2027")).toBeTruthy();
    expect(within(passo).getByText("Da próxima ação da lead")).toBeTruthy();
    // a temperatura escrita
    expect(within(p).getByText("último contacto há 41 dias", { exact: false })).toBeTruthy();
    expect(within(p).getAllByRole("note").map((n) => n.textContent)).toContain("Sem contacto há 41 dias (lead «Torre Lumen»).");
    // a publicação no portal (lida só para a pessoa escolhida) entra na linha do tempo e no mapa
    expect(await within(p).findByText(/Proposta vista no portal \(3 vezes\)/)).toBeTruthy();
  });

  it("mapa de decisão da lead da pessoa: decide, contactos e «Abrir a lead»", async () => {
    desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    fireEvent.click(within(lista()).getByText("Paulo Matias"));
    // fechado por omissão; abre-se na ligação à lead
    expect(screen.queryByRole("region", { name: "Mapa de decisão · Lead Torre Lumen" })).toBeNull();
    abrirMapa("Torre Lumen");
    const m = screen.getByRole("region", { name: "Mapa de decisão · Lead Torre Lumen" });
    expect((ficha().querySelector('[data-ligacao="lead:la"]') as HTMLElement).contains(m)).toBe(true);
    expect(within(m).getByText("Paulo Matias")).toBeTruthy();
    expect(within(m).getByText("Ana Sobral")).toBeTruthy();
    expect(within(m).getAllByText("Decide")).toHaveLength(1);
    expect(within(m).getByRole("link", { name: /Abrir a lead/ }).getAttribute("href")).toBe("/edificios/leads/la");
    expect(await within(m).findByText(/vista 3 vezes no portal/)).toBeTruthy();
  });

  it("mapa da lead ganha: entram as pessoas do edifício em que se tornou", async () => {
    desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    fireEvent.click(within(lista()).getByText("Teresa Almeida"));
    abrirMapa("Castilho 39");
    const m = screen.getByRole("region", { name: "Mapa de decisão · Lead Castilho 39" });
    expect(within(m).getByText("Manuel Rocha")).toBeTruthy();
    expect(within(m).getByText("Teresa Almeida")).toBeTruthy();
    expect(within(m).queryByText("Decide")).toBeNull();
  });

  it("«+ Nova pessoa» só com permissoes.editar da leitura; sem o módulo, sem ligações para /edificios/*", async () => {
    const { unmount } = desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    expect(screen.getByRole("button", { name: /Nova pessoa/ })).toBeTruthy();
    unmount();
    est.perms = new Set(["bmg.comercial.ver"]); // a leitura simulada devolve editar = false
    const outra = desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    expect(screen.queryByRole("button", { name: /Nova pessoa/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Importar contactos/ })).toBeNull();
    outra.unmount();
    est.perms = new Set(TODAS);
    desenhar({});
    await screen.findByRole("region", { name: "Lista de pessoas" });
    // sem o módulo Edifícios: sem ligações para /edificios/* (a guarda mandava para /home)
    expect(screen.queryByRole("link", { name: /Abrir a lead|Abrir o edifício/ })).toBeNull();
  });

  it("só pede as fontes que o perfil pode ler: sem bmg.portal.gerir não lê o portal nem diz «Sem acesso ao portal»", async () => {
    est.perms = new Set(["bmg.comercial.ver"]);
    desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    expect(est.chamadas.filter((c) => c === "bmg_ler_pessoas")).toHaveLength(1);
    expect(nomesLista()).toEqual(["Ana Sobral", "Paulo Matias", "Teresa Almeida"]);
    expect(screen.queryByText("Sem acesso ao portal")).toBeNull();
  });

  it("o servidor recusa (BMG002): o mesmo «sem acesso», sem toast", async () => {
    est.recusar = true;
    desenhar();
    expect(await screen.findByText("Sem acesso aos contactos dos clientes.")).toBeTruthy();
    expect(est.chamadas).toEqual(["bmg_ler_pessoas"]);
  });

  it("outro erro (timeout, BMG003): «Não foi possível ler os contactos» com «Tentar de novo», nunca «Ainda sem contactos»", async () => {
    for (const falha of [{ code: "57014", message: "canceling statement due to statement timeout" },
      { code: "42501", message: "BMG003: O módulo Edifícios não está ativo nesta empresa." }]) {
      est.falhar = falha;
      est.chamadas = [];
      const { unmount } = desenhar();
      // (os erros sem código BMG repetem uma vez, como todas as leituras do módulo)
      expect(await screen.findByText("Não foi possível ler os contactos. Tente de novo.", undefined, { timeout: 5000 })).toBeTruthy();
      expect(screen.queryByText("Ainda sem contactos de clientes.")).toBeNull();
      expect(screen.queryByText("Sem acesso aos contactos dos clientes.")).toBeNull();
      unmount();
    }
    // «Tentar de novo» volta a pedir e, se correr bem, mostra a lista
    est.falhar = { code: "57014", message: "canceling statement due to statement timeout" };
    est.chamadas = [];
    desenhar();
    const botao = await screen.findByRole("button", { name: "Tentar de novo" }, { timeout: 5000 });
    est.falhar = null;
    fireEvent.click(botao);
    expect(await screen.findByRole("region", { name: "Lista de pessoas" })).toBeTruthy();
    // 2 da primeira leitura (o erro sem código repete uma vez) + a de «Tentar de novo»
    expect(est.chamadas.filter((c) => c === "bmg_ler_pessoas")).toHaveLength(3);
  }, 20_000);

  it("a função ainda não existe na base: «Módulo em preparação», sem «Tentar de novo»", async () => {
    est.falhar = { code: "PGRST202", message: "Could not find the function public.bmg_ler_pessoas(p_org) in the schema cache" };
    desenhar();
    expect(await screen.findByText("Módulo em preparação")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Tentar de novo" })).toBeNull();
    expect(screen.queryByText("Ainda sem contactos de clientes.")).toBeNull();
  });

  it("sem empresa ativa (ainda a arrancar): a carregar, não «Sem acesso», e sem pedidos", async () => {
    est.org = null;
    desenhar();
    expect(screen.getByText("A juntar os contactos dos clientes…")).toBeTruthy();
    expect(screen.queryByText("Sem acesso aos contactos dos clientes.")).toBeNull();
    expect(est.chamadas).toEqual([]);
  });

  it("sem nenhuma permissão das fontes: estado vazio claro e nenhum pedido", async () => {
    est.perms = new Set();
    desenhar();
    expect(await screen.findByText("Sem acesso aos contactos dos clientes.")).toBeTruthy();
    expect(est.chamadas).toEqual([]);
  });
});
