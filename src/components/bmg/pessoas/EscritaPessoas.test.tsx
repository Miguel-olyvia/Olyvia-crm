// CRM → Pessoas BMG (fase 2, fatia B): as escritas pelo ecrã, com as RPC simuladas — nova pessoa (com «Ligar a»; BMG171 com
// «Abrir»; BMG170), editar só o que mudou, apagar com confirmação (BMG173), papel/influência/nota numa ligação (aviso do
// papel_efetivo), desligar só a manual, ligar a um edifício, o mapa de decisão (Decide/Filtra/Influencia) e registar contacto.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PessoasBmgPagina } from "./PessoasBmgPagina";
import { DialogoImportar } from "./DialogoImportar";
import type { PessoasLidas } from "./pessoasBmg";
import { AGORA, LIDAS, MANUEL, TERESA, ligEdificio } from "./fixturasPessoasBmg";
import { diaLisboa } from "./escritaPessoas";

type Resposta = { data?: unknown; error?: { code?: string; message: string; details?: string } };
const est = vi.hoisted(() => ({
  largo: true,
  lidas: null as unknown as PessoasLidas,
  respostas: {} as Record<string, Resposta>,
  chamadas: [] as { nome: string; p: Record<string, unknown> }[],
  toasts: [] as string[],
  semPerm: new Set<string>(),
  espera: null as Promise<void> | null,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (nome: string, p: Record<string, unknown>) => {
      est.chamadas.push({ nome, p });
      if (nome === "bmg_ler_pessoas") return { data: est.lidas, error: null };
      if (nome === "bmg_ler_proposta_portal") return { data: null, error: null };
      if (nome === "bmg_ler_leads") {
        return { data: { leads: [{ id: "la", numero: "LD-2026-0001", nome: "Torre Lumen", organization_id: "o1" }, { id: "lz", numero: "LD-2026-0009", nome: "Hotel Sol", organization_id: "o1" },
          { id: "lw", numero: "LD-2026-0010", nome: "Lead da BMClean", organization_id: "o2" }], pode_editar: true }, error: null };
      }
      if (nome === "bmg_ler_carteira") {
        return { data: { total: 3, limite: 200, offset: 0, itens: [{ id: "e1", nome: "Edifício Castilho 39", organization_id: "o1" },
          { id: "e2", nome: "Edifício Avenida 210", organization_id: "o1" }, { id: "e3", nome: "Edifício da BMClean", organization_id: "o2" },
          { id: "e4", nome: "Edifício Antigo", organization_id: "o1", estado: "terminado" }] }, error: null };
      }
      if (est.espera) await est.espera;
      const r = est.respostas[nome];
      if (r) return { data: r.data ?? null, error: r.error ?? null };
      return { data: null, error: { message: `inesperada ${nome}` } };
    },
    functions: {
      invoke: async (nome: string, o: { body: Record<string, unknown> }) => {
        est.chamadas.push({ nome: `fn:${nome}`, p: o.body });
        if (est.espera) await est.espera;
        const r = est.respostas[`fn:${nome}`];
        return r ? { data: r.data ?? null, error: r.error ?? null } : { data: null, error: { message: `inesperada fn:${nome}` } };
      },
    },
  },
}));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({
  activeCompany: { id: "o1", name: "BMGest" }, companies: [{ id: "o1", name: "BMGest" }, { id: "o2", name: "BMClean" }],
}) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ loading: false, hasPermission: (p: string) => !est.semPerm.has(p) }) }));
vi.mock("@/hooks/use-toast", () => ({ toast: (t: { description?: string }) => { est.toasts.push(t.description ?? ""); } }));

// a Checkbox do Radix mede-se com ResizeObserver (o jsdom não o tem)
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;

const MODULOS = { bmg_edificios: true };
function desenhar() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}><MemoryRouter><PessoasBmgPagina modulos={MODULOS} /></MemoryRouter></QueryClientProvider>);
}
const lista = () => screen.getByRole("region", { name: "Lista de pessoas" });
const ficha = () => screen.getByRole("complementary", { name: "Ficha da pessoa" });
const dialogo = () => screen.getByRole("dialog");
const escritas = (nome: string) => est.chamadas.filter((c) => c.nome === nome).map((c) => c.p);
const leituras = () => est.chamadas.filter((c) => c.nome === "bmg_ler_pessoas").length;
const escrever = (rotulo: string, valor: string) => fireEvent.change(within(dialogo()).getByLabelText(rotulo), { target: { value: valor } });
/** O menu «…» (da pessoa ou de uma ligação) e um item dele. */
function menu(dentro: HTMLElement, rotulo: string) {
  fireEvent.click(within(dentro).getByRole("button", { name: rotulo }));
  return within(dentro).getByRole("menu", { name: rotulo });
}
const itemMenu = (dentro: HTMLElement, rotulo: string, item: RegExp) => within(menu(dentro, rotulo)).getByRole("menuitem", { name: item });
const abrirMapa = (lead: string) => fireEvent.click(within(ficha()).getByRole("button", { name: `Mapa de decisão · Lead ${lead}` }));
async function escolher(nome: string) {
  await screen.findByRole("region", { name: "Lista de pessoas" });
  fireEvent.click(within(lista()).getByText(nome));
}

beforeEach(() => {
  window.localStorage.clear();
  window.sessionStorage.clear();
  est.largo = true;
  window.matchMedia = ((q: string) => ({ matches: est.largo, media: q, onchange: null, addListener() {}, removeListener() {},
    addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false })) as unknown as typeof window.matchMedia;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AGORA);
  est.lidas = LIDAS;
  est.respostas = {};
  est.chamadas = [];
  est.toasts = [];
  est.semPerm = new Set();
  est.espera = null;
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("Pessoas BMG: nova pessoa", () => {
  it("cria com «Ligar a» um edifício (papel e influência), volta a ler e avisa", async () => {
    est.respostas.bmg_guardar_pessoa = { data: { ok: true, id: "c-nova", criada: true, ligacao: null } };
    desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    fireEvent.click(screen.getByRole("button", { name: /Nova pessoa/ }));
    expect(within(dialogo()).getByRole("heading", { name: "Nova pessoa" })).toBeTruthy();
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Criar pessoa" }));
    expect(within(dialogo()).getByText("O nome é obrigatório.")).toBeTruthy();
    expect(escritas("bmg_guardar_pessoa")).toHaveLength(0);

    escrever("Nome", "  Rita Nunes ");
    escrever("Email", "rita@cliente.pt");
    escrever("Tipo", "edificio");
    await waitFor(() => expect(within(dialogo()).getByRole("option", { name: "Edifício Castilho 39" })).toBeTruthy());
    // só os edifícios cuja dona é a empresa ativa (o1)
    expect(within(dialogo()).queryByRole("option", { name: "Edifício da BMClean" })).toBeNull();
    escrever("Edifício", "e2");
    escrever("Papel", "condomino");
    escrever("Influência na decisão", "influencia");
    const antes = leituras();
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Criar pessoa" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(escritas("bmg_guardar_pessoa")).toEqual([{
      p_dados: { nome: "Rita Nunes", email: "rita@cliente.pt", ligar: { papel: "condomino", influencia: "influencia", edificio_id: "e2" } },
    }]);
    expect(est.toasts).toContain("Pessoa criada.");
    await waitFor(() => expect(leituras()).toBeGreaterThan(antes));
  });

  it("sem ligação: nasce na empresa ativa", async () => {
    est.respostas.bmg_guardar_pessoa = { data: { ok: true, id: "c-nova", criada: true, ligacao: null } };
    desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    fireEvent.click(screen.getByRole("button", { name: /Nova pessoa/ }));
    escrever("Nome", "Rui Sousa");
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Criar pessoa" }));
    await waitFor(() => expect(escritas("bmg_guardar_pessoa")).toEqual([{ p_dados: { nome: "Rui Sousa", organization_id: "o1" } }]));
  });

  it("BMG171: «Já existe uma pessoa com este email» e «Abrir» mostra essa pessoa", async () => {
    est.respostas.bmg_guardar_pessoa = { error: { code: "23505", message: "BMG171: Já existe a pessoa «Teresa Almeida» com o email…", details: "c-teresa" } };
    desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    fireEvent.change(screen.getByRole("searchbox", { name: "Procurar pessoa" }), { target: { value: "Paulo" } });
    fireEvent.click(screen.getByRole("button", { name: /Nova pessoa/ }));
    escrever("Nome", "Teresa A.");
    escrever("Email", "teresa@gestaocastilho.pt");
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Criar pessoa" }));
    expect((await within(dialogo()).findByRole("alert")).textContent).toContain("Já existe uma pessoa com este email.");
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Abrir" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(within(ficha()).getByRole("heading", { level: 2, name: "Teresa Almeida" })).toBeTruthy();
  });

  it("BMG170: é um colaborador", async () => {
    est.respostas.bmg_guardar_pessoa = { error: { code: "23514", message: "BMG170: «Rui Comercial» é colaborador das empresas BMG (pelo email)…" } };
    desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    fireEvent.click(screen.getByRole("button", { name: /Nova pessoa/ }));
    escrever("Nome", "Rui Comercial");
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Criar pessoa" }));
    // o texto do servidor (diz porquê: email, telefone ou nome)
    expect((await within(dialogo()).findByRole("alert")).textContent).toContain("«Rui Comercial» é colaborador das empresas BMG (pelo email)");
    expect(within(dialogo()).queryByRole("button", { name: "Abrir" })).toBeNull();
  });
});

describe("Pessoas BMG: nova pessoa (casos limite)", () => {
  it("BMG171 com uma pessoa que não está na lista: «Essa pessoa existe mas não está visível para si.»", async () => {
    est.respostas.bmg_guardar_pessoa = { error: { code: "23505", message: "BMG171: Já existe…", details: "c-outra-empresa" } };
    desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    fireEvent.click(screen.getByRole("button", { name: /Nova pessoa/ }));
    escrever("Nome", "X");
    escrever("Email", "x@y.pt");
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Criar pessoa" }));
    fireEvent.click(await within(dialogo()).findByRole("button", { name: "Abrir" }));
    expect(within(dialogo()).getByRole("alert").textContent).toContain("Essa pessoa existe mas não está visível para si.");
    expect(within(dialogo()).queryByRole("button", { name: "Abrir" })).toBeNull();
  });

  it("com o pedido em curso, Cancelar fica desativado e o diálogo não fecha", async () => {
    let soltar!: () => void;
    est.espera = new Promise<void>((ok) => { soltar = ok; });
    est.respostas.bmg_guardar_pessoa = { data: { ok: true, id: "c-nova", criada: true, ligacao: null } };
    desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    fireEvent.click(screen.getByRole("button", { name: /Nova pessoa/ }));
    escrever("Nome", "Rita");
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Criar pessoa" }));
    await waitFor(() => expect((within(dialogo()).getByRole("button", { name: "Cancelar" }) as HTMLButtonElement).disabled).toBe(true));
    fireEvent.keyDown(dialogo(), { key: "Escape" });
    expect(screen.getByRole("dialog")).toBeTruthy();
    soltar();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
});

describe("Pessoas BMG: editar e apagar", () => {
  it("editar envia só as chaves que mudaram", async () => {
    est.respostas.bmg_guardar_pessoa = { data: { ok: true, id: "c-paulo", criada: false, ligacao: null } };
    desenhar();
    await escolher("Paulo Matias");
    fireEvent.click(within(ficha()).getByRole("button", { name: /Editar/ }));
    expect((within(dialogo()).getByLabelText("Email") as HTMLInputElement).value).toBe("p.matias@lumen.pt");
    escrever("Cargo", "CEO e fundador");
    escrever("Notas", "Prefere telefone");
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(escritas("bmg_guardar_pessoa")).toEqual([{ p_dados: { id: "c-paulo", cargo: "CEO e fundador", notas: "Prefere telefone" } }]));
    expect(est.toasts).toContain("Pessoa guardada.");
  });

  it("editar sem mudanças fecha sem escrever", async () => {
    desenhar();
    await escolher("Paulo Matias");
    fireEvent.click(within(ficha()).getByRole("button", { name: /Editar/ }));
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(escritas("bmg_guardar_pessoa")).toHaveLength(0);
  });

  it("apagar pede confirmação; BMG173 mostra a mensagem do servidor na ficha", async () => {
    est.respostas.bmg_apagar_pessoa = { error: { code: "23514", message: "BMG173: «Paulo Matias» é o contacto de lead LD-2026-0001: mude o contacto na lead/edifício antes de apagar a pessoa." } };
    desenhar();
    await escolher("Paulo Matias");
    fireEvent.click(itemMenu(ficha(), "Mais ações para Paulo Matias", /Apagar/));
    const conf = screen.getByRole("alertdialog");
    expect(within(conf).getByText("Apagar Paulo Matias?")).toBeTruthy();
    fireEvent.click(within(conf).getByRole("button", { name: "Apagar" }));
    expect((await within(ficha()).findByRole("alert")).textContent)
      .toContain("«Paulo Matias» é o contacto de lead LD-2026-0001: mude o contacto na lead/edifício antes de apagar a pessoa.");
    expect(escritas("bmg_apagar_pessoa")).toEqual([{ p_id: "c-paulo" }]);
  });

  it("apagar com sucesso", async () => {
    est.respostas.bmg_apagar_pessoa = { data: { ok: true, id: "c-manuel", ligacoes_removidas: 0 } };
    desenhar();
    await escolher("Manuel Rocha");
    fireEvent.click(itemMenu(ficha(), "Mais ações para Manuel Rocha", /Apagar/));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Apagar" }));
    await waitFor(() => expect(est.toasts).toContain("Pessoa apagada."));
  });

  it("sem pode_editar: sem Editar, Apagar, Registar contacto nem ligar", async () => {
    est.lidas = { ...LIDAS, pessoas: LIDAS.pessoas.map((p) => ({ ...p, pode_editar: false, ligacoes: p.ligacoes.map((l) => ({ ...l, pode_editar: false })) })) };
    desenhar();
    await escolher("Paulo Matias");
    expect(within(ficha()).queryByRole("button", { name: /Editar|Apagar|Registar contacto|Ligar a|Mudar papel|Feito/ })).toBeNull();
    // o menu «…» da pessoa só copia; as ligações não têm menu
    expect(within(menu(ficha(), "Mais ações para Paulo Matias")).queryByRole("menuitem", { name: /Apagar/ })).toBeNull();
    expect(within(ficha()).queryByRole("button", { name: /^Mais ações em/ })).toBeNull();
  });
});

describe("Pessoas BMG: ligações", () => {
  it("ligação de campo sem manual: o papel parte de «contacto» — mudar só a influência envia papel contacto e não avisa", async () => {
    est.respostas.bmg_ligar_pessoa = { data: { ok: true, criada: true, papel: "contacto", papel_efetivo: "administrador", tipo: "edificio" } };
    desenhar();
    await escolher("Teresa Almeida");
    const ed = within(ficha()).getByText("Edifício Castilho 39", { selector: "p" }).closest("li") as HTMLElement;
    // de campo (administrador na ficha do edifício / portal) e sem manual: não se desliga aqui (item desativado com a explicação)
    const mm = menu(ed, "Mais ações em Edifício Castilho 39");
    expect(within(mm).getByText("Desligar: muda-se no formulário do edifício.").closest("[role=menuitem]")!.getAttribute("aria-disabled")).toBe("true");
    expect(within(mm).queryByRole("menuitem", { name: /^Desligar de/ })).toBeNull();
    fireEvent.click(within(mm).getByRole("menuitem", { name: /Mudar papel/ }));
    expect(within(dialogo()).getByRole("heading", { name: "Papel em Edifício Castilho 39" })).toBeTruthy();
    expect((within(dialogo()).getByLabelText("Papel") as HTMLSelectElement).value).toBe("contacto");
    expect(within(dialogo()).getByText(/O papel que conta agora \(«Administrador»\) vem do formulário do edifício/)).toBeTruthy();
    escrever("Influência na decisão", "filtra");
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(escritas("bmg_ligar_pessoa")).toEqual([{ p_dados: { contacto_id: "c-teresa", edificio_id: "e1", influencia: "filtra", papel: "contacto" } }]);
  });

  it("pedir um papel abaixo do que o campo dá: aviso (role=status) e foco em «Fechar»", async () => {
    est.respostas.bmg_ligar_pessoa = { data: { ok: true, criada: true, papel: "gestor", papel_efetivo: "administrador", tipo: "edificio" } };
    desenhar();
    await escolher("Teresa Almeida");
    const ed = within(ficha()).getByText("Edifício Castilho 39", { selector: "p" }).closest("li") as HTMLElement;
    fireEvent.click(itemMenu(ed, "Mais ações em Edifício Castilho 39", /Mudar papel/));
    escrever("Papel", "gestor");
    escrever("Nota", "Pede tudo por escrito");
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Guardar" }));
    const st = await within(dialogo()).findByRole("status");
    expect(st.textContent).toMatch(/o papel que conta continua «Administrador»: vem do formulário do edifício/);
    expect(escritas("bmg_ligar_pessoa")).toEqual([{
      p_dados: { contacto_id: "c-teresa", edificio_id: "e1", papel: "gestor", nota: "Pede tudo por escrito" },
    }]);
    const fechar = within(dialogo()).getByRole("button", { name: "Fechar" });
    await waitFor(() => expect(document.activeElement).toBe(fechar));
    fireEvent.click(fechar);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("sem permissão de editar leads nem edifícios: sem «+ Ligar a edifício ou lead»", async () => {
    est.semPerm = new Set(["bmg.comercial.editar", "bmg.edificios.editar"]);
    desenhar();
    await escolher("Manuel Rocha");
    expect(within(ficha()).queryByRole("button", { name: /Ligar a edifício ou lead/ })).toBeNull();
    expect(within(ficha()).getByRole("button", { name: /Registar contacto/ })).toBeTruthy();
  });

  it("com ligação manual: só envia o que mudou; «Desligar» passa o id da manual", async () => {
    const manual = { id: "lig-m1", papel: "contacto", influencia: "influencia", nota: null };
    est.lidas = { ...LIDAS, pessoas: [{ ...MANUEL, ligacoes: [ligEdificio({ id: "e1", nome: "Edifício Castilho 39", origens: ["edificio.contacto", "manual"], influencia: "influencia" }),
      ligEdificio({ id: "e2", nome: "Edifício Avenida 210", origens: ["manual"], manual })] }] };
    est.respostas.bmg_ligar_pessoa = { data: { ok: true, criada: false, papel: "contacto", papel_efetivo: "contacto", tipo: "edificio" } };
    est.respostas.bmg_desligar_pessoa = { data: { ok: true, pessoa_removida: false } };
    desenhar();
    await escolher("Manuel Rocha");
    const e2 = () => within(ficha()).getByText("Edifício Avenida 210", { selector: "p" }).closest("li") as HTMLElement;
    fireEvent.click(itemMenu(e2(), "Mais ações em Edifício Avenida 210", /Mudar papel/));
    escrever("Influência na decisão", "");
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(escritas("bmg_ligar_pessoa")).toEqual([{ p_dados: { contacto_id: "c-manuel", edificio_id: "e2", influencia: null } }]);

    fireEvent.click(itemMenu(e2(), "Mais ações em Edifício Avenida 210", /^Desligar de/));
    fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: "Desligar" }));
    await waitFor(() => expect(escritas("bmg_desligar_pessoa")).toEqual([{ p_ligacao: "lig-m1" }]));
    expect(est.toasts).toContain("Ligação retirada.");
  });

  it("«+ Ligar a edifício ou lead»: escolhe um alvo ainda não ligado; o erro do servidor fica no diálogo", async () => {
    est.respostas.bmg_ligar_pessoa = { error: { code: "23514", message: "BMG174: A pessoa «Manuel Rocha» é de outra empresa: só se liga a leads e edifícios da empresa dela." } };
    desenhar();
    await escolher("Manuel Rocha");
    fireEvent.click(within(ficha()).getByRole("button", { name: /Ligar a edifício ou lead/ }));
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Guardar" }));
    expect(within(dialogo()).getByText("Escolha se é um edifício ou uma lead.")).toBeTruthy();
    escrever("Tipo", "edificio");
    await waitFor(() => expect(within(dialogo()).getByRole("option", { name: "Edifício Avenida 210" })).toBeTruthy());
    // já ligado a e1: não aparece; o da BMClean (outra empresa) também não
    expect(within(dialogo()).queryByRole("option", { name: "Edifício Castilho 39" })).toBeNull();
    expect(within(dialogo()).queryByRole("option", { name: "Edifício da BMClean" })).toBeNull();
    escrever("Edifício", "e2");
    escrever("Papel", "porteiro");
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Guardar" }));
    expect((await within(dialogo()).findByRole("alert")).textContent).toContain("é de outra empresa");
    expect(escritas("bmg_ligar_pessoa")).toEqual([{ p_dados: { contacto_id: "c-manuel", edificio_id: "e2", papel: "porteiro" } }]);
  });
});

describe("Pessoas BMG: mapa de decisão", () => {
  it("mostra Decide/Filtra/Influencia pela influência da ligação e define-a a partir do mapa", async () => {
    est.lidas = {
      ...LIDAS,
      pessoas: LIDAS.pessoas.map((p) => (p.id === "c-ana"
        ? { ...p, ligacoes: [{ ...p.ligacoes[0]!, id: "la", influencia: "filtra", nota: "Pediu comparação com o atual fornecedor" }] }
        : p)),
    };
    est.respostas.bmg_ligar_pessoa = { data: { ok: true, criada: true, papel: "decisor", papel_efetivo: "decisor", tipo: "lead" } };
    desenhar();
    await escolher("Paulo Matias");
    abrirMapa("Torre Lumen");
    const m = screen.getByRole("region", { name: "Mapa de decisão · Lead Torre Lumen" });
    expect(within(m).getByText("Filtra")).toBeTruthy();
    expect(within(m).getByText("Pediu comparação com o atual fornecedor")).toBeTruthy();
    fireEvent.click(within(m).getByRole("button", { name: "Definir a influência de Paulo Matias" }));
    expect(within(dialogo()).getByRole("heading", { name: "Mapa de decisão · Paulo Matias" })).toBeTruthy();
    escrever("Influência na decisão", "decide");
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // a ligação de Paulo à lead é de campo (sem manual): nasce a manual com «contacto» (o papel do campo não se copia)
    expect(escritas("bmg_ligar_pessoa")).toEqual([{ p_dados: { contacto_id: "c-paulo", oportunidade_id: "la", influencia: "decide", papel: "contacto" } }]);
  });
});

describe("Pessoas BMG: mapa de decisão (permissões e ligar)", () => {
  it("lápis só com a lead E a pessoa editáveis; sem ligação à lead, o diálogo diz que a vai ligar", async () => {
    est.lidas = { ...LIDAS, pessoas: LIDAS.pessoas.map((p) => (p.id === "c-ana" ? { ...p, pode_editar: false } : p)) };
    est.respostas.bmg_ligar_pessoa = { data: { ok: true, criada: true, papel: "contacto", papel_efetivo: "contacto", tipo: "lead" } };
    desenhar();
    await escolher("Teresa Almeida");
    abrirMapa("Castilho 39");
    const m = screen.getByRole("region", { name: "Mapa de decisão · Lead Castilho 39" });
    // Manuel está no edifício da lead ganha mas não ligado à lead
    fireEvent.click(within(m).getByRole("button", { name: "Definir a influência de Manuel Rocha" }));
    expect(within(dialogo()).getByText(/Manuel Rocha ainda não está ligada a esta lead: ao guardar, fica ligada a Castilho 39\./)).toBeTruthy();
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(escritas("bmg_ligar_pessoa")).toEqual([{ p_dados: { contacto_id: "c-manuel", oportunidade_id: "lb", papel: "contacto" } }]));
    cleanup();
    desenhar();
    await escolher("Paulo Matias");
    abrirMapa("Torre Lumen");
    const lumen = screen.getByRole("region", { name: "Mapa de decisão · Lead Torre Lumen" });
    expect(within(lumen).getByRole("button", { name: "Definir a influência de Paulo Matias" })).toBeTruthy();
    expect(within(lumen).queryByRole("button", { name: "Definir a influência de Ana Sobral" })).toBeNull();
  });
});

describe("Pessoas BMG: registar contacto", () => {
  it("canal, quando (agora por omissão, nunca futuro), resumo obrigatório, sobre uma ligação e próximo passo", async () => {
    est.respostas.bmg_registar_contacto = { data: { ok: true, id: "r9", contacto_id: "c-paulo" } };
    desenhar();
    await escolher("Paulo Matias");
    fireEvent.click(within(ficha()).getByRole("button", { name: /Registar contacto/ }));
    const quando = within(dialogo()).getByLabelText("Quando") as HTMLInputElement;
    expect(new Date(quando.value).getTime()).toBeLessThanOrEqual(AGORA.getTime());
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Registar" }));
    expect(within(dialogo()).getByText("O resumo é obrigatório.")).toBeTruthy();
    escrever("Quando", "2027-02-01T10:00");
    escrever("Resumo", "Ligou a pedir a proposta revista");
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Registar" }));
    expect(within(dialogo()).getByText("A data do contacto não pode ser futura.")).toBeTruthy();
    escrever("Quando", "2026-12-20T15:30");
    escrever("Canal", "reuniao");
    escrever("Sobre", "lead:la");
    escrever("Próximo passo", "Enviar a proposta revista");
    escrever("Data do próximo passo", "2026-12-19");
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Registar" }));
    expect(within(dialogo()).getByText("Não pode ser antes do dia do contacto.")).toBeTruthy();
    escrever("Data do próximo passo", "2027-01-05");
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Registar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(escritas("bmg_registar_contacto")).toEqual([{
      p_dados: {
        contacto_id: "c-paulo", canal: "reuniao", em: new Date("2026-12-20T15:30").toISOString(), resumo: "Ligou a pedir a proposta revista",
        oportunidade_id: "la", proximo_passo: "Enviar a proposta revista", proximo_em: "2027-01-05",
      },
    }]);
    expect(est.toasts).toContain("Contacto registado.");
  });

  it("BMG175 fica no diálogo", async () => {
    est.respostas.bmg_registar_contacto = { error: { code: "23514", message: "BMG175: «Paulo Matias» não está ligada a esta lead : ligue-a primeiro." } };
    desenhar();
    await escolher("Paulo Matias");
    fireEvent.click(within(ficha()).getByRole("button", { name: /Registar contacto/ }));
    escrever("Resumo", "Teste");
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Registar" }));
    expect((await within(dialogo()).findByRole("alert")).textContent).toContain("não está ligada a esta lead");
  });

  it("a ficha mostra os contactos registados (os 20 mais recentes de n_registos)", async () => {
    est.lidas = { ...LIDAS, pessoas: LIDAS.pessoas.map((p) => (p.id === "c-teresa" ? { ...TERESA, n_registos: 27 } : p)) };
    desenhar();
    await escolher("Teresa Almeida");
    const sec = within(ficha()).getByRole("region", { name: "Atividade 27 contactos registados" });
    expect(within(sec).getByText("Confirmou a limpeza de vidros em janeiro")).toBeTruthy();
    expect(within(sec).getByText("Mostram-se os 1 mais recentes de 27.")).toBeTruthy();
    // «Contactos» mostra o registo (e o aviso dos 20); «Portal» só o portal
    fireEvent.click(within(sec).getByRole("button", { name: "Contactos" }));
    expect(within(sec).getByText("Confirmou a limpeza de vidros em janeiro")).toBeTruthy();
    expect(within(sec).queryByText(/Lâmpadas fundidas/)).toBeNull();
    expect(within(sec).getByText("Mostram-se os 1 mais recentes de 27.")).toBeTruthy();
    fireEvent.click(within(sec).getByRole("button", { name: "Portal" }));
    expect(within(sec).getByText(/Ativou o acesso ao portal/)).toBeTruthy();
    expect(within(sec).queryByText("Confirmou a limpeza de vidros em janeiro")).toBeNull();
  });
});

describe("Pessoas BMG: dia em Lisboa", () => {
  it("o dia do contacto conta-se em Europe/Lisbon, como no servidor", () => {
    expect(diaLisboa(new Date("2026-12-20T23:30:00Z"))).toBe("2026-12-20");
    expect(diaLisboa(new Date("2026-07-20T23:30:00Z"))).toBe("2026-07-21");
  });
});

describe("Pessoas BMG: alvos da empresa da pessoa", () => {
  it("uma pessoa da BMClean só vê as leads e os edifícios da BMClean", async () => {
    est.lidas = { ...LIDAS, pessoas: [{ ...MANUEL, organization_id: "o2", ligacoes: [] }] };
    desenhar();
    await escolher("Manuel Rocha");
    fireEvent.click(within(ficha()).getByRole("button", { name: /Ligar a edifício ou lead/ }));
    escrever("Tipo", "lead");
    await waitFor(() => expect(within(dialogo()).getByRole("option", { name: "LD-2026-0010 · Lead da BMClean" })).toBeTruthy());
    expect(within(dialogo()).queryByRole("option", { name: /Torre Lumen/ })).toBeNull();
    escrever("Tipo", "edificio");
    await waitFor(() => expect(within(dialogo()).getByRole("option", { name: "Edifício da BMClean" })).toBeTruthy());
    expect(within(dialogo()).queryByRole("option", { name: "Edifício Avenida 210" })).toBeNull();
  });

  it("mapa de decisão: sem lápis para quem é de outra empresa e não está ligado à lead", async () => {
    est.lidas = { ...LIDAS, pessoas: LIDAS.pessoas.map((p) => (p.id === "c-manuel" ? { ...p, organization_id: "o2" } : p)) };
    desenhar();
    await escolher("Teresa Almeida");
    abrirMapa("Castilho 39");
    const m = screen.getByRole("region", { name: "Mapa de decisão · Lead Castilho 39" });
    expect(within(m).getByText("Manuel Rocha")).toBeTruthy();
    expect(within(m).queryByRole("button", { name: "Definir a influência de Manuel Rocha" })).toBeNull();
    expect(within(m).getByRole("button", { name: "Definir a influência de Teresa Almeida" })).toBeTruthy();
  });
});

describe("Pessoas BMG: desligar a cópia da lead ganha", () => {
  const comGanha = (manual: boolean) => ({
    ...LIDAS,
    pessoas: [{ ...MANUEL, ligacoes: [ligEdificio({
      id: "e2", nome: "Edifício Avenida 210", origens: manual ? ["lead.ganha", "manual"] : ["lead.ganha"], campo_ganha: { id: "lig-g1" },
      manual: manual ? { id: "lig-m1", papel: "contacto", influencia: null, nota: null } : null,
    })] }],
  });

  it("só a cópia da lead ganha: «Desligar» passa o id dela", async () => {
    est.lidas = comGanha(false);
    est.respostas.bmg_desligar_pessoa = { data: { ok: true, pessoa_removida: false } };
    desenhar();
    await escolher("Manuel Rocha");
    fireEvent.click(itemMenu(ficha(), "Mais ações em Edifício Avenida 210", /^Desligar de/));
    const conf = screen.getByRole("alertdialog");
    expect(within(conf).getByText(/a ligação veio da lead ganha/)).toBeTruthy();
    fireEvent.click(within(conf).getByRole("button", { name: "Desligar" }));
    await waitFor(() => expect(escritas("bmg_desligar_pessoa")).toEqual([{ p_ligacao: "lig-g1" }]));
    expect(est.toasts).toContain("Ligação retirada.");
  });

  it("manual + cópia da lead ganha: saem as duas (duas chamadas) e o toast diz isso", async () => {
    est.lidas = comGanha(true);
    est.respostas.bmg_desligar_pessoa = { data: { ok: true, pessoa_removida: false } };
    desenhar();
    await escolher("Manuel Rocha");
    fireEvent.click(itemMenu(ficha(), "Mais ações em Edifício Avenida 210", /^Desligar de/));
    const conf = screen.getByRole("alertdialog");
    expect(within(conf).getByText(/saem a ligação feita aqui e a que veio da lead ganha/)).toBeTruthy();
    fireEvent.click(within(conf).getByRole("button", { name: "Desligar" }));
    await waitFor(() => expect(escritas("bmg_desligar_pessoa")).toEqual([{ p_ligacao: "lig-m1" }, { p_ligacao: "lig-g1" }]));
    expect(est.toasts).toContain("Saíram as duas ligações (a feita aqui e a que veio da lead ganha).");
  });
});

describe("Pessoas BMG: importar contactos", () => {
  const resposta = (simulado: boolean, linhas: unknown[], c: Partial<Record<string, number>>) => ({
    data: { simulado, total: linhas.length, criar: 0, juntar: 0, ignorar: 0, erros: 0, avisos: 0, ...c, linhas },
  });
  const csv = (texto: string) => new File([texto], "contactos.csv", { type: "text/csv" });

  it("ficheiro → colunas adivinhadas → pré-visualização (simular) → Importar N → resultado e linhas com erro", async () => {
    est.respostas.bmg_importar_pessoas = resposta(true, [
      { linha: 1, acao: "criar" }, { linha: 2, acao: "juntar", contacto_id: "c-teresa", aviso: "mantidos: telefone" },
      { linha: 3, acao: "erro", motivo: "BMG005: email inválido («x@»)." },
    ], { criar: 1, juntar: 1, erros: 1, avisos: 1 });
    desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    fireEvent.click(screen.getByRole("button", { name: /Importar contactos/ }));
    expect(within(dialogo()).getByRole("button", { name: /Descarregar o modelo/ })).toBeTruthy();
    fireEvent.change(within(dialogo()).getByLabelText("Ficheiro"), { target: { files: [csv(
      "Nome;E-mail;Telemóvel;Edifício;Papel\nRita Nunes;rita@x.pt;912000111;Edifício Avenida 210;Condómina\nTeresa Almeida;teresa@gestaocastilho.pt;;;\nX;x@;;;\n",
    )] } });
    await waitFor(() => expect(within(dialogo()).getByText(/Passo 2 de 3/)).toBeTruthy());
    expect((within(dialogo()).getByLabelText("Nome (obrigatório)") as HTMLSelectElement).value).toBe("0");
    expect((within(dialogo()).getByLabelText("Email") as HTMLSelectElement).value).toBe("1");
    expect((within(dialogo()).getByLabelText("Telefone") as HTMLSelectElement).value).toBe("2");
    expect((within(dialogo()).getByLabelText("Entidade") as HTMLSelectElement).value).toBe("-1");
    fireEvent.click(within(dialogo()).getByRole("button", { name: /Pré-visualizar/ }));
    await waitFor(() => expect(within(dialogo()).getByText(/Passo 3 de 3/)).toBeTruthy());
    expect(escritas("bmg_importar_pessoas")).toEqual([{
      p_org: "o1", p_simular: true, p_linhas: [
        { nome: "Rita Nunes", email: "rita@x.pt", telefone: "912000111", edificio: "Edifício Avenida 210", papel: "condomino" },
        { nome: "Teresa Almeida", email: "teresa@gestaocastilho.pt" },
        { nome: "X", email: "x@" },
      ],
    }]);
    const linhaErro = within(dialogo()).getByRole("row", { name: /^4 X Erro/ });
    expect(linhaErro.textContent).toContain("email inválido («x@»).");
    expect(linhaErro.textContent).not.toContain("BMG005");
    // filtro por ação
    fireEvent.change(within(dialogo()).getByLabelText("Mostrar"), { target: { value: "juntar" } });
    expect(within(dialogo()).getAllByRole("row")).toHaveLength(2);
    expect(within(dialogo()).getByText("mantidos: telefone")).toBeTruthy();

    est.respostas.bmg_importar_pessoas = resposta(false, [
      { linha: 1, acao: "criar", contacto_id: "c-rita" }, { linha: 2, acao: "juntar", contacto_id: "c-teresa" }, { linha: 3, acao: "erro", motivo: "BMG005: email inválido («x@»)." },
    ], { criar: 1, juntar: 1, erros: 1 });
    const antes = leituras();
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Importar 2" }));
    await waitFor(() => expect(within(dialogo()).getByText("Importação concluída.")).toBeTruthy());
    expect(escritas("bmg_importar_pessoas").at(-1)).toMatchObject({ p_org: "o1", p_simular: false });
    expect(within(dialogo()).getByRole("button", { name: /Descarregar as 1 linhas com erro/ })).toBeTruthy();
    expect(est.toasts.at(-1)).toBe("Importação: 1 criadas, 1 juntadas, 0 ignoradas, 1 com erro.");
    await waitFor(() => expect(leituras()).toBeGreaterThan(antes));
  });

  it("sem a coluna do nome não pré-visualiza; erro do servidor fica no diálogo", async () => {
    est.respostas.bmg_importar_pessoas = { error: { code: "42501", message: "BMG002: Sem permissão para importar pessoas nesta empresa." } };
    desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    fireEvent.click(screen.getByRole("button", { name: /Importar contactos/ }));
    fireEvent.change(within(dialogo()).getByLabelText("Ficheiro"), { target: { files: [csv("Coisa;Email\nRita;r@x.pt\n")] } });
    await waitFor(() => expect(within(dialogo()).getByText(/Passo 2 de 3/)).toBeTruthy());
    fireEvent.click(within(dialogo()).getByRole("button", { name: /Pré-visualizar/ }));
    expect(within(dialogo()).getByRole("alert").textContent).toBe("Escolha a coluna do nome.");
    expect(escritas("bmg_importar_pessoas")).toHaveLength(0);
    fireEvent.change(within(dialogo()).getByLabelText("Nome (obrigatório)"), { target: { value: "0" } });
    fireEvent.click(within(dialogo()).getByRole("button", { name: /Pré-visualizar/ }));
    expect((await within(dialogo()).findByRole("alert")).textContent).toBe("Sem permissão para importar pessoas nesta empresa.");
  });

  it("a meio da gravação não fecha (Escape nem Cancelar)", async () => {
    est.respostas.bmg_importar_pessoas = resposta(true, [{ linha: 1, acao: "criar" }], { criar: 1 });
    desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    fireEvent.click(screen.getByRole("button", { name: /Importar contactos/ }));
    fireEvent.change(within(dialogo()).getByLabelText("Ficheiro"), { target: { files: [csv("Nome\nRita\n")] } });
    await waitFor(() => expect(within(dialogo()).getByText(/Passo 2 de 3/)).toBeTruthy());
    fireEvent.click(within(dialogo()).getByRole("button", { name: /Pré-visualizar/ }));
    await waitFor(() => expect(within(dialogo()).getByText(/Passo 3 de 3/)).toBeTruthy());
    let soltar!: () => void;
    est.espera = new Promise<void>((ok) => { soltar = ok; });
    est.respostas.bmg_importar_pessoas = resposta(false, [{ linha: 1, acao: "criar" }], { criar: 1 });
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Importar 1" }));
    await waitFor(() => expect((within(dialogo()).getByRole("button", { name: "Cancelar" }) as HTMLButtonElement).disabled).toBe(true));
    fireEvent.keyDown(dialogo(), { key: "Escape" });
    expect(screen.getByRole("dialog")).toBeTruthy();
    soltar();
    await waitFor(() => expect(within(dialogo()).getByText("Importação concluída.")).toBeTruthy());
  });

  const abrirComFicheiro = async (f: File) => {
    desenhar();
    await screen.findByRole("region", { name: "Lista de pessoas" });
    fireEvent.click(screen.getByRole("button", { name: /Importar contactos/ }));
    const input = within(dialogo()).getByLabelText("Ficheiro") as HTMLInputElement;
    fireEvent.change(input, { target: { files: [f] } });
    return input;
  };

  it("mais de 1000 linhas: não avança e diz para dividir; o input fica limpo (o mesmo ficheiro volta a disparar)", async () => {
    const input = await abrirComFicheiro(csv(`Nome\n${Array.from({ length: 1001 }, (_, i) => `P${i}`).join("\n")}\n`));
    expect((await within(dialogo()).findByRole("alert")).textContent).toContain("Máximo 1000 linhas por ficheiro — divida o ficheiro");
    expect(input.value).toBe("");
    expect(within(dialogo()).queryByText(/Passo 2 de 3/)).toBeNull();
  });

  it("1000 linhas vão numa só chamada; se a gravação falhar, diz que não foi gravado nada", async () => {
    est.respostas.bmg_importar_pessoas = resposta(true, [{ linha: 1, acao: "criar" }], { total: 1000, criar: 1000 });
    await abrirComFicheiro(csv(`Nome\n${Array.from({ length: 1000 }, (_, i) => `P${i}`).join("\n")}\n`));
    await waitFor(() => expect(within(dialogo()).getByText(/Passo 2 de 3/)).toBeTruthy());
    fireEvent.click(within(dialogo()).getByRole("button", { name: /Pré-visualizar/ }));
    await waitFor(() => expect(within(dialogo()).getByText(/Passo 3 de 3/)).toBeTruthy());
    expect(escritas("bmg_importar_pessoas")).toHaveLength(1);
    expect((escritas("bmg_importar_pessoas")[0]!.p_linhas as unknown[]).length).toBe(1000);
    est.respostas.bmg_importar_pessoas = { error: { code: "57014", message: "canceling statement due to statement timeout" } };
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Importar 1000" }));
    expect((await within(dialogo()).findByRole("alert")).textContent).toMatch(/^Não foi gravado nada: /);
    expect(escritas("bmg_importar_pessoas")).toHaveLength(2);
  });

  it("a empresa fica a de quando se abriu, mesmo que a ativa mude com o diálogo aberto", async () => {
    est.respostas.bmg_importar_pessoas = resposta(true, [{ linha: 1, acao: "criar" }], { criar: 1 });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const el = (org: string) => <QueryClientProvider client={qc}><DialogoImportar org={org} aoFechar={() => {}} /></QueryClientProvider>;
    const { rerender } = render(el("o1"));
    fireEvent.change(within(dialogo()).getByLabelText("Ficheiro"), { target: { files: [csv("Nome\nRita\n")] } });
    await waitFor(() => expect(within(dialogo()).getByText(/Passo 2 de 3/)).toBeTruthy());
    rerender(el("o2"));
    fireEvent.click(within(dialogo()).getByRole("button", { name: /Pré-visualizar/ }));
    await waitFor(() => expect(within(dialogo()).getByText(/Passo 3 de 3/)).toBeTruthy());
    expect(escritas("bmg_importar_pessoas")[0]).toMatchObject({ p_org: "o1" });
  });
});

describe("Pessoas BMG: convidar para o portal", () => {
  const CONVITE_OK = { data: { success: true, message: "Convite enviado para p.matias@lumen.pt." } };
  const criado = (x: Record<string, unknown> = {}) => ({ data: {
    contacto_id: "c-paulo", utilizador_id: "u9", email: "p.matias@lumen.pt", estado: "convidado", edificios: ["e2"], pode_aprovar: false,
    telefone_ignorado: false, convite_por_enviar: true, ...x,
  } });
  const comPaulo = (x: Partial<typeof LIDAS.pessoas[number]> = {}) => {
    const paulo = LIDAS.pessoas.find((p) => p.id === "c-paulo")!;
    est.lidas = { ...LIDAS, pessoas: LIDAS.pessoas.map((p) => (p.id === "c-paulo" ? { ...paulo,
      ligacoes: [...paulo.ligacoes, ligEdificio({ id: "e2", nome: "Edifício Avenida 210", origens: ["manual"] })], ...x } : p)) };
  };
  const abrirConvite = async () => {
    await escolher("Paulo Matias");
    fireEvent.click(within(ficha()).getByRole("button", { name: /Convidar para o portal/ }));
    await waitFor(() => expect(within(dialogo()).getByRole("checkbox", { name: "Edifício Castilho 39" })).toBeTruthy());
  };
  const marcado = (nome: string) => within(dialogo()).getByRole("checkbox", { name: nome }).getAttribute("data-state") === "checked";

  it("edifícios da empresa da pessoa (sem terminados), ligados pré-escolhidos; cria o acesso e envia o convite", async () => {
    comPaulo();
    est.respostas.bmg_convidar_pessoa_portal = criado();
    est.respostas["fn:bmg-portal"] = CONVITE_OK;
    desenhar();
    await abrirConvite();
    expect(marcado("Edifício Avenida 210")).toBe(true);
    expect(marcado("Edifício Castilho 39")).toBe(false);
    expect(within(dialogo()).queryByRole("checkbox", { name: "Edifício da BMClean" })).toBeNull();
    expect(within(dialogo()).queryByRole("checkbox", { name: "Edifício Antigo" })).toBeNull();
    fireEvent.click(within(dialogo()).getByRole("checkbox", { name: "Edifício Castilho 39" }));
    fireEvent.click(within(dialogo()).getByRole("checkbox", { name: "Pode aprovar estimativas" }));
    const antes = leituras();
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Convidar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(escritas("bmg_convidar_pessoa_portal")).toEqual([{ p_contacto: "c-paulo", p_dados: { edificios: ["e2", "e1"], pode_aprovar: true } }]);
    expect(escritas("fn:bmg-portal")).toMatchObject([{ action: "convidar", utilizador_id: "u9" }]);
    expect(est.toasts).toContain("Convite enviado para p.matias@lumen.pt.");
    await waitFor(() => expect(leituras()).toBeGreaterThan(antes));
  });

  it("telefone com menos de 9 dígitos: «Pode aprovar» desativado (o portal não o aceita)", async () => {
    comPaulo({ telefone: "21 000" });
    desenhar();
    await abrirConvite();
    expect((within(dialogo()).getByRole("checkbox", { name: "Pode aprovar estimativas" }) as HTMLButtonElement).disabled).toBe(true);
    expect(within(dialogo()).getByText(/não é válido \(9 a 20 dígitos\)/)).toBeTruthy();
  });

  it("smtp_warning no passo 2: o acesso ficou mas o email não saiu → «Reenviar convite», não «Convite enviado»", async () => {
    comPaulo();
    est.respostas.bmg_convidar_pessoa_portal = criado();
    est.respostas["fn:bmg-portal"] = { data: { success: true, smtp_warning: true, message: "Conta ligada, mas o email não foi enviado (SMTP)." } };
    desenhar();
    await abrirConvite();
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Convidar" }));
    expect((await within(dialogo()).findByRole("alert")).textContent).toBe("Acesso criado, mas o convite não foi enviado: Conta ligada, mas o email não foi enviado (SMTP).");
    expect(within(dialogo()).getByRole("button", { name: "Reenviar convite" })).toBeTruthy();
    expect(within(dialogo()).queryByText("Convite enviado.")).toBeNull();
  });

  it("BMG072: acesso da pessoa suspenso ou de outra entrada («gira-o no Portal do cliente») não oferece reenviar", async () => {
    comPaulo();
    est.respostas.bmg_convidar_pessoa_portal = { error: { code: "23514", message: "BMG072: Esta pessoa já tem acesso ao portal (suspenso): reenvie o convite ou gira o acesso no Portal do cliente.", details: "u7" } };
    desenhar();
    await abrirConvite();
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Convidar" }));
    expect((await within(dialogo()).findByRole("alert")).textContent).toContain("(suspenso)");
    expect(within(dialogo()).queryByRole("button", { name: "Reenviar convite" })).toBeNull();
    est.respostas.bmg_convidar_pessoa_portal = { error: { code: "23514", message: "BMG072: Já existe um acesso ao portal com o email p.matias@lumen.pt: gira-o no Portal do cliente.", details: "u8" } };
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Convidar" }));
    expect(await within(dialogo()).findByText(/gira-o no Portal do cliente/)).toBeTruthy();
    expect(within(dialogo()).queryByRole("button", { name: "Reenviar convite" })).toBeNull();
    expect(escritas("fn:bmg-portal")).toHaveLength(0);
  });

  it("pessoa de outra empresa (filha): nada sobre o portal, só a nota de onde se gere", async () => {
    comPaulo({ organization_id: "o2" });
    desenhar();
    await escolher("Paulo Matias");
    expect(within(ficha()).queryByRole("button", { name: /Convidar para o portal/ })).toBeNull();
    expect(within(ficha()).queryByText(/Sem acesso ao portal/)).toBeNull();
    expect(within(ficha()).getByText("O portal desta pessoa gere-se na empresa BMClean.")).toBeTruthy();
  });

  it("nenhum edifício escolhido não envia; sem telefone «Pode aprovar» fica desativado com a explicação", async () => {
    comPaulo({ telefone: null, ligacoes: LIDAS.pessoas.find((p) => p.id === "c-paulo")!.ligacoes });
    desenhar();
    await abrirConvite();
    const aprovar = within(dialogo()).getByRole("checkbox", { name: "Pode aprovar estimativas" }) as HTMLButtonElement;
    expect(aprovar.disabled).toBe(true);
    expect(within(dialogo()).getByText(/Precisa de telefone/)).toBeTruthy();
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Convidar" }));
    expect(within(dialogo()).getByRole("alert").textContent).toBe("Escolha pelo menos um edifício.");
    expect(escritas("bmg_convidar_pessoa_portal")).toHaveLength(0);
  });

  it("o convite falha: «Acesso criado, mas o convite não foi enviado» e «Reenviar convite» só repete o passo 2; avisa o telefone ignorado", async () => {
    comPaulo();
    est.respostas.bmg_convidar_pessoa_portal = criado({ telefone_ignorado: true });
    est.respostas["fn:bmg-portal"] = { error: { message: "Falhou o envio" } };
    desenhar();
    await abrirConvite();
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Convidar" }));
    expect((await within(dialogo()).findByRole("alert")).textContent).toMatch(/^Acesso criado, mas o convite não foi enviado: /);
    expect(within(dialogo()).getByText(/o acesso ficou sem telefone/)).toBeTruthy();
    est.respostas["fn:bmg-portal"] = CONVITE_OK;
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Reenviar convite" }));
    await waitFor(() => expect(within(dialogo()).getByText("Convite enviado.")).toBeTruthy());
    expect(escritas("bmg_convidar_pessoa_portal")).toHaveLength(1);
    expect(escritas("fn:bmg-portal")).toMatchObject([{ utilizador_id: "u9" }, { utilizador_id: "u9" }]);
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Fechar" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("BMG072 da própria pessoa, convidada: a mensagem do servidor e «Reenviar convite» para esse id", async () => {
    comPaulo();
    est.respostas.bmg_convidar_pessoa_portal = { error: { code: "23514", message: "BMG072: Esta pessoa já tem acesso ao portal (convidado): reenvie o convite ou gira o acesso no Portal do cliente.", details: "u7" } };
    est.respostas["fn:bmg-portal"] = CONVITE_OK;
    desenhar();
    await abrirConvite();
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Convidar" }));
    expect((await within(dialogo()).findByRole("alert")).textContent).toBe("Esta pessoa já tem acesso ao portal (convidado): reenvie o convite ou gira o acesso no Portal do cliente.");
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Reenviar convite" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(escritas("fn:bmg-portal")).toMatchObject([{ action: "convidar", utilizador_id: "u7" }]);
  });

  it("a meio do pedido não fecha", async () => {
    comPaulo();
    est.respostas.bmg_convidar_pessoa_portal = criado();
    est.respostas["fn:bmg-portal"] = CONVITE_OK;
    desenhar();
    await abrirConvite();
    let soltar!: () => void;
    est.espera = new Promise<void>((ok) => { soltar = ok; });
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Convidar" }));
    await waitFor(() => expect((within(dialogo()).getByRole("button", { name: "Cancelar" }) as HTMLButtonElement).disabled).toBe(true));
    fireEvent.keyDown(dialogo(), { key: "Escape" });
    expect(screen.getByRole("dialog")).toBeTruthy();
    soltar();
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("na ficha: sem email o botão está desativado («Precisa de email»); convidado → «Reenviar convite»; com acesso ativo, nada; sem portal.gerir, nada", async () => {
    est.respostas["fn:bmg-portal"] = CONVITE_OK;
    desenhar();
    await escolher("Manuel Rocha");
    const b = within(ficha()).getByRole("button", { name: /Convidar para o portal/ }) as HTMLButtonElement;
    expect(b.disabled).toBe(true);
    expect(within(ficha()).getByText(/Precisa de email/)).toBeTruthy();
    fireEvent.click(within(lista()).getByText("Teresa Almeida"));
    expect(within(ficha()).queryByRole("button", { name: /Convidar para o portal|Reenviar convite/ })).toBeNull();
    fireEvent.click(within(lista()).getByText("Ana Sobral"));
    expect(within(ficha()).queryByRole("button", { name: /Convidar para o portal/ })).toBeNull();
    fireEvent.click(within(ficha()).getByRole("button", { name: "Reenviar convite" }));
    await waitFor(() => expect(escritas("fn:bmg-portal")).toMatchObject([{ action: "convidar", utilizador_id: "u2" }]));
    cleanup();
    est.lidas = { ...LIDAS, permissoes: { ...LIDAS.permissoes, portal: false } };
    desenhar();
    await escolher("Paulo Matias");
    expect(within(ficha()).queryByRole("button", { name: /Convidar para o portal/ })).toBeNull();
  });
});
