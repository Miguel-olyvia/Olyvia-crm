// A página Negócios (Emylia ligada à base): lê os negócios da organização ativa, abrir não grava, e o "Novo negócio" nasce pela
// "Nova lead" do CRM, fica com o número da base e grava as partes da Emylia com neg_guardar_negocio.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
// 12/11: a página lê as visitas do negócio aberto com o React Query (useVisitasDoNegocio, eb14c0bd)
const comQuery = (ui: ReactNode) => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>;

const ORG = "11111111-1111-4111-a111-111111111111";
const rpc = vi.fn();
const gravarNovaLead = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (...a: unknown[]) => rpc(...a),
    from: (t: string) => (t === "schedule_items"
      // 29/10: as visitas do CRM (nenhuma, aqui)
      ? { select: () => { const q: Record<string, unknown> = {}; for (const m of ["eq", "neq", "not", "is", "gte"]) q[m] = () => q; q.lte = async () => ({ data: [], error: null }); return q; } }
      : { select: () => ({ eq: () => ({ single: async () => ({ data: { numero: 1201 }, error: null }), maybeSingle: async () => ({ data: null, error: null }) }) }) }),
  },
}));
// 4/12: o HojeTecnico pergunta se é técnico de fora (SoTecnicoFora → useCompanyOpcional); sem isto o ecrã do técnico rebentava no teste
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: ORG }, isLoading: false }), useCompanyOpcional: () => ({ activeCompany: { id: ORG }, isLoading: false, userType: null }) }));
// 04/11/2026: a página lê a permissão real de mandar ao portal (PermPortalNegocios); aqui tem-na toda (portal.manage)
// 09/11: `perfil` null: todas; senão, só essas (o técnico só pelo papel não tem nenhuma no perfil)
const perfil = vi.hoisted(() => ({ codigos: null as string[] | null }));
// 13/11: o modo de teste do super-admin (mostra «A ver como»/«Simular função»). Ligado por omissão (a maioria dos testes é super-admin);
// os testes de um utilizador sem privilégios desligam-no.
const modoTeste = vi.hoisted(() => ({ on: true }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ hasPermission: (c: string) => !perfil.codigos || perfil.codigos.includes(c), loading: false }) }));
vi.mock("@/hooks/pessoas/novaLead/gravarNovaLead", () => ({ gravarNovaLead: (...a: unknown[]) => gravarNovaLead(...a) }));
vi.mock("@/hooks/pessoas/novaLead/comerciaisNovaLead", () => ({ resolverOrgRaiz: async () => ORG, lerComerciais: async () => ({ users: [], tree: [] }) }));
const minha = vi.hoisted(() => ({ pessoaId: null as string | null, nome: "Rúben Carvalho" }));
vi.mock("@/hooks/useMinhaPessoa", () => ({ useMinhaPessoa: () => ({ ...minha, cargo: null, dataAdmissao: null, loading: false, semFicha: !minha.pessoaId }) }));

import NegociosEmylia from "../NegociosEmylia";
import { podeNeg } from "@/emylia/permissoes";

// 4/12: os separadores saíram do topo da página; as vistas abrem-se pelo menu lateral, que só muda o endereço. Aqui, um menu de teste faz o mesmo.
function Menu() {
  const n = useNavigate();
  return <>{([["Hoje", "?vista=hoje"], ["Negócios", ""], ["Operações", "?vista=operacoes"]] as const).map(([nome, q]) => (
    <button key={nome} type="button" aria-label={"Menu " + nome} onClick={() => n({ search: q })}>{nome}</button>
  ))}</>;
}
const irPeloMenu = (nome: "Hoje" | "Negócios" | "Operações") => fireEvent.click(screen.getByRole("button", { name: "Menu " + nome }));
/** A vista que a página mostra (data-vista na raiz). */
const vista = () => document.querySelector("[data-vista]")?.getAttribute("data-vista") ?? null;

const CATALOGO = {
  parametros: { meses: 14, tsu: 23.75, seguros_ano: 713, horas_ano: 1345, horas_mes: 672, meses_desatualizado: 6, margem_minima: 28, margem_alvo: 35 },
  margemLinha: [], categorias: [], perfis: [], equipamentos: [], estrutura: [], servicos: [], precosServico: [], passos: [], usosEquip: [], usosCons: [],
  produtos: [], precosProduto: [], fornecedores: [], tecnicos: [],
};
const NEGOCIO = {
  negocio: { id: "22222222-2222-4222-a222-222222222222", entity_id: "33333333-3333-4333-a333-333333333333", estado_crm: "aberto", fluxo_emylia: true,
    numero: 1101, titulo: "Marta Lima", telefone: "916 004 552", fase: 0, linha: "wc", linha_por_definir: false, servico_pedido: "WC social",
    morada_obra: "Odivelas", origem: "site", pedido_em: "2026-10-20T10:00:00", dono_papel: "comercial", estado: "aberto", motivo_perda: null,
    anulado_em: null, anulado_por: null, anulado_motivo: null, anulado_origem: null, fatura_numero: null, fatura_em: null, fatura_paga: false, recibo_numero: null, recibo_em: null },
  respostas: [], visitas: [], medidas: { pav: 0, par: 0, pts: 0, pcs: 0, ptf: null, ptq: null, necessidades: [], slot: "", fotos_total: 0, fotos_exterior: null, fotos_interior: null, fotos_area: null, fechada: false },
  servicos: [], produtos: null, partes_fora: null, orcamentos: [], contratos: [], faturas: null, historico: [{ ordem: 0, texto: "Pedido pelo site", tipo: "a", ocorrido_em: "2026-10-20T10:00:00" }],
};

describe("Negócios (Emylia ligada à base)", { timeout: 20000 }, () => {
  beforeEach(() => {
    rpc.mockReset(); gravarNovaLead.mockReset(); perfil.codigos = null; modoTeste.on = true;
    // 4/12: o «Modo de teste» (com o «A ver como») começa fechado; aqui abre-se, como o super-admin o deixa nesta sessão do browser
    sessionStorage.setItem("olyvia.modoTeste.aberto", "1");
    rpc.mockImplementation(async (fn: string) => {
      // 30/10 (20270101340000): os papéis do RH; aqui, quem vê todos (pessoas.edit pelo perfil da Olyvia)
      if (fn === "neg_meus_papeis") return { data: { papeis: [], pessoa: null, todos: true }, error: null };
      if (fn === "fn_modo_teste_para_mim") return { data: modoTeste.on, error: null };
      // 17/11: os Negócios leem o Catálogo LEVE (cat_ler_catalogo_servicos); a leitura inteira só serve de reserva
      if (fn === "cat_ler_catalogo_servicos" || fn === "cat_ler_catalogo") return { data: CATALOGO, error: null };
      if (fn === "neg_ler_negocios") return { data: [NEGOCIO], error: null };
      // 20261231999000: as obras dos negócios lêem-se ao lado (aqui, nenhuma)
      if (fn === "obra_ler_negocios") return { data: [], error: null };
      // 11/12: ao abrir, as obras vêm com a hora do servidor (obra_ler_negocios_desde sem «desde»)
      if (fn === "obra_ler_negocios_desde") return { data: { agora: "2026-12-11T11:00:00.000Z", obras: [] }, error: null };
      // 4/11: as sugestões do formulário (migration por aplicar): sem a função, os negócios abrem na mesma
      if (fn === "neg_sugestoes_formulario") return { data: null, error: { code: "PGRST202" } };
      // 28/10: a agenda do RH (as ausências aprovadas dos técnicos)
      if (fn === "rh_agenda_tecnicos") return { data: [], error: null };
      if (fn === "neg_guardar_negocio") return { data: { negocio_id: "x" }, error: null };
      // 5/11: as permissões das ações (podeNeg) leem-se por fn_cat_pode, como o servidor decide; aqui, todas concedidas
      if (fn === "fn_cat_pode") return { data: true, error: null };
      return { data: null, error: { message: "inesperado: " + fn } };
    });
    gravarNovaLead.mockResolvedValue({ entityId: "44444444-4444-4444-a444-444444444444", leadId: null, negocioId: "55555555-5555-4555-a555-555555555555" });
  });

  // 11/12 (desempenho, 20270138400000): a página abre com os negócios ativos e junta os concluídos a seguir, por trás
  it("lê primeiro os ativos (neg_ler_negocios_parte) e junta os concluídos a seguir, sem gravar nada", async () => {
    const CONCLUIDO = { ...NEGOCIO, negocio: { ...NEGOCIO.negocio, id: "99999999-9999-4999-a999-999999999999", numero: 1500, titulo: "Obra antiga" } };
    const base = rpc.getMockImplementation()!;
    rpc.mockImplementation(async (fn: string, args?: { p_concluidas?: boolean }) => {
      if (fn === "neg_ler_negocios_parte") return { data: args?.p_concluidas ? [CONCLUIDO] : [NEGOCIO], error: null };
      if (fn === "obra_ler_negocios_parte") return { data: { agora: "2026-12-11T11:00:00.000Z", obras: [] }, error: null };
      return base(fn, args);
    });
    render(comQuery(<MemoryRouter><NegociosEmylia /></MemoryRouter>));
    await waitFor(() => expect(screen.queryAllByText("Marta Lima").length).toBeGreaterThan(0), { timeout: 8000 });
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("neg_ler_negocios_parte", { p_org: ORG, p_concluidas: true }), { timeout: 8000 });
    expect(rpc).toHaveBeenCalledWith("neg_ler_negocios_parte", { p_org: ORG, p_concluidas: false });
    expect(rpc.mock.calls.filter(([fn]) => fn === "neg_ler_negocios")).toHaveLength(0);
    await waitFor(() => expect(screen.queryAllByText(/Obra antiga/).length).toBeGreaterThan(0), { timeout: 8000 });
    expect(rpc.mock.calls.filter(([fn]) => fn === "neg_guardar_negocio")).toHaveLength(0);
  });

  // 17/11: cat_ler_catalogo trazia os 29 785 produtos da Mudelar (32 MB, statement timeout). Os Negócios leem a versão leve e não a inteira.
  it("lê o Catálogo LEVE (cat_ler_catalogo_servicos) e não o inteiro (cat_ler_catalogo)", async () => {
    render(comQuery(<MemoryRouter><NegociosEmylia /></MemoryRouter>));
    await waitFor(() => expect(screen.queryAllByText("Marta Lima").length).toBeGreaterThan(0), { timeout: 8000 });
    expect(rpc).toHaveBeenCalledWith("cat_ler_catalogo_servicos", { p_org: ORG });
    expect(rpc.mock.calls.filter(([fn]) => fn === "cat_ler_catalogo")).toHaveLength(0);
  });

  it("lê os negócios da organização ativa e abrir um negócio não grava nada", async () => {
    render(comQuery(<MemoryRouter><NegociosEmylia /></MemoryRouter>));
    await waitFor(() => { if (!screen.queryAllByText("Marta Lima").length) throw new Error(document.body.textContent?.slice(0, 600) ?? ""); }, { timeout: 8000 });
    expect(rpc).toHaveBeenCalledWith("neg_ler_negocios", { p_org: ORG });
    fireEvent.click(screen.getAllByText("Marta Lima")[0]);
    await new Promise((r) => setTimeout(r, 300));
    expect(rpc.mock.calls.filter(([fn]) => fn === "neg_guardar_negocio")).toHaveLength(0);
    expect(rpc.mock.calls.filter(([fn]) => fn === "obra_guardar_negocio")).toHaveLength(0);
  });

  // 12/11 (Rúben: «quero voltar atrás e manda para a página inicial»): o ecrã vai para o endereço, e o «voltar» volta ao ecrã anterior
  it("abrir um negócio põe-no no endereço; voltar atrás volta à lista; o endereço abre o negócio", async () => {
    const onde = { pesquisa: "", voltar: () => {} };
    function Espia() { const l = useLocation(), n = useNavigate(); onde.pesquisa = l.search; onde.voltar = () => n(-1); return null; }
    render(comQuery(<MemoryRouter initialEntries={["/negocios"]}><Menu /><NegociosEmylia /><Espia /></MemoryRouter>));
    await waitFor(() => expect(screen.queryAllByText("Marta Lima").length).toBeGreaterThan(0), { timeout: 8000 });
    fireEvent.click(screen.getAllByText("Marta Lima")[0]);
    await waitFor(() => expect(onde.pesquisa).toBe("?negocio=1101"));
    expect(screen.getByRole("heading", { level: 1, name: "Marta Lima" })).toBeTruthy();
    irPeloMenu("Operações");
    await waitFor(() => expect(onde.pesquisa).toBe("?vista=operacoes"));
    await waitFor(() => expect(vista()).toBe("operacoes"));
    onde.voltar();
    await waitFor(() => expect(screen.queryByRole("heading", { level: 1, name: "Marta Lima" })).toBeTruthy());
    expect(onde.pesquisa).toBe("?negocio=1101");
    onde.voltar();
    await waitFor(() => expect(screen.queryByRole("heading", { level: 1, name: "Marta Lima" })).toBeNull());
    expect(onde.pesquisa).toBe("");
    expect(rpc.mock.calls.filter(([fn]) => fn === "neg_guardar_negocio")).toHaveLength(0);
  });

  it("um endereço com um negócio que não existe abre a lista e limpa o endereço", async () => {
    const onde = { pesquisa: "" };
    function Espia() { onde.pesquisa = useLocation().search; return null; }
    render(comQuery(<MemoryRouter initialEntries={["/negocios?negocio=999&passo=orc"]}><NegociosEmylia /><Espia /></MemoryRouter>));
    await waitFor(() => expect(screen.queryAllByText("Marta Lima").length).toBeGreaterThan(0), { timeout: 8000 });
    await waitFor(() => expect(onde.pesquisa).toBe(""));
  });

  // 30/10 (20270101340000): os papéis vêm do RH. A Inês, só Financeiro, vê-se a si própria e não escolhe os outros papéis
  it("17/11: as vistas vêm só das permissões do perfil: o Financeiro pela permissão, sem o Comercial/Jurídico que o RH ainda devolva", async () => {
    const antes = rpc.getMockImplementation()!;
    const financeiro = new Set(["negocios.validar_pagamento", "negocios.registar_fatura", "pessoas.view"]);
    rpc.mockImplementation(async (fn: string, ...r: unknown[]) => fn === "neg_meus_papeis"
      ? { data: { papeis: ["comercial", "juridico"], pessoa: { id: "p1", nome: "Inês Lourenço" }, todos: false }, error: null }
      : fn === "fn_cat_pode" ? { data: financeiro.has((r[0] as { p_perm: string }).p_perm), error: null }
      : antes(fn, ...r));
    render(comQuery(<MemoryRouter><NegociosEmylia /></MemoryRouter>));
    await waitFor(() => expect(screen.queryAllByText("Marta Lima").length).toBeGreaterThan(0), { timeout: 8000 });
    const sel = screen.getByLabelText("A ver como") as HTMLSelectElement;
    expect([...sel.options].map((o) => o.textContent)).toEqual(["Inês · Financeiro"]);
    expect(sel.value).toBe("financeiro");
  });

  it("17/11: quem vê todos não tem o Jurídico no «A ver como»", async () => {
    render(comQuery(<MemoryRouter><NegociosEmylia /></MemoryRouter>));
    await waitFor(() => expect(screen.queryAllByText("Marta Lima").length).toBeGreaterThan(0), { timeout: 8000 });
    const sel = screen.getByLabelText("A ver como") as HTMLSelectElement;
    expect([...sel.options].map((o) => o.value)).toEqual(["comercial", "direcao", "financeiro", "armazem", "operacoes", "tecnico"]);
  });

  // 11/12 (desempenho): os negócios pedem-se logo ao abrir, antes de se saberem as permissões (a base recusa-os a quem não as tem); o que
  // conta é que não se mostram nem se montam
  it("sem permissões do Negócio no perfil (e sem o perfil que vê todos): diz o que falta e não mostra os negócios", async () => {
    modoTeste.on = false; // utilizador normal, sem o andaime de teste
    const antes = rpc.getMockImplementation()!;
    // 17/11: um papel que a base ainda devolva do RH (o Comercial) já não chega: sem permissões, nenhuma vista
    rpc.mockImplementation(async (fn: string, ...r: unknown[]) => fn === "neg_meus_papeis"
      ? { data: { papeis: ["comercial"], pessoa: { id: "p2", nome: "Helena Brandão" }, todos: false }, error: null }
      : fn === "fn_cat_pode" ? { data: false, error: null }
      : antes(fn, ...r));
    render(comQuery(<MemoryRouter><NegociosEmylia /></MemoryRouter>));
    await waitFor(() => expect(screen.getByText("Não tem nenhum papel no Negócio. Peça um perfil com permissões do Negócio.")).toBeTruthy(), { timeout: 8000 });
    expect(screen.queryAllByText("Marta Lima").length).toBe(0);
    expect(rpc.mock.calls.some(([fn]) => fn === "neg_sugestoes_formulario")).toBe(false);
  });

  it("o Hoje e as Operações abrem na página (Fase 3), também como técnico, sem o aviso de ecrã por ligar e sem gravar", async () => {
    render(comQuery(<MemoryRouter><Menu /><NegociosEmylia /></MemoryRouter>));
    await waitFor(() => expect(screen.queryAllByText("Marta Lima").length).toBeGreaterThan(0), { timeout: 8000 });
    irPeloMenu("Operações");
    await waitFor(() => expect(vista()).toBe("operacoes"));
    irPeloMenu("Hoje");
    await waitFor(() => expect(vista()).toBe("hoje"));
    fireEvent.change(screen.getByLabelText("A ver como"), { target: { value: "tecnico" } });
    await new Promise((r) => setTimeout(r, 300));
    expect(vista()).toBe("hoje");
    expect(screen.queryByText("Este ecrã ainda não está ligado")).toBeNull();
    expect(rpc.mock.calls.filter(([fn]) => fn === "neg_guardar_negocio" || fn === "obra_guardar_negocio")).toHaveLength(0);
  });

  it("um negócio novo nasce pela Nova lead do CRM, fica com o número da base e grava", async () => {
    render(comQuery(<MemoryRouter><NegociosEmylia /></MemoryRouter>));
    await waitFor(() => expect(screen.queryAllByText("Marta Lima").length).toBeGreaterThan(0), { timeout: 8000 });
    fireEvent.click(screen.getByRole("button", { name: /Novo negócio/ }));
    // o formulário aparece no quadro do computador e no do telemóvel: usa-se o primeiro
    await waitFor(() => expect(screen.queryAllByLabelText("Nome").length).toBeGreaterThan(0));
    fireEvent.change(screen.getAllByLabelText("Nome")[0], { target: { value: "Rui Costa" } });
    fireEvent.change(screen.getAllByLabelText("Telefone ou email")[0], { target: { value: "912 345 678" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Criar" })[0]);
    await waitFor(() => expect(rpc.mock.calls.some(([fn]) => fn === "neg_guardar_negocio")).toBe(true), { timeout: 5000 });
    expect(gravarNovaLead).toHaveBeenCalledTimes(1);
    // 23/11: o telefone do cartão rápido vai com o indicativo (+351) e o email vazio (o «Telefone ou email» separa-se)
    expect(gravarNovaLead.mock.calls[0][0]).toMatchObject({ organizationId: ORG, dados: { displayName: "Rui Costa", telefone: "+351912345678", email: "" } });
    const [, args] = rpc.mock.calls.find(([fn]) => fn === "neg_guardar_negocio")!;
    expect(args).toMatchObject({ p_org: ORG, p_negocio_id: "55555555-5555-4555-a555-555555555555" });
    expect((args as { p_linhas: { negocio: { numero: number; titulo: string } } }).p_linhas.negocio).toMatchObject({ numero: 1201, titulo: "Rui Costa" });
  });
  // 09/11 (20270111100000): o técnico só com negocios.obra.executar e negocios.obra.materiais (sem pessoas.view): só o Hoje e as Operações,
  // sem as ligações, e sem pedir o que a base lhe recusa
  it("só com executar: abre no Hoje, as Operações abrem e os Negócios não, sem as RPCs recusadas e sem gravar o negócio", async () => {
    perfil.codigos = [];
    const antes = rpc.getMockImplementation()!;
    rpc.mockImplementation(async (fn: string, ...r: unknown[]) => {
      if (fn === "neg_meus_papeis") return { data: { papeis: ["tecnico"], pessoa: { id: "p3", nome: "Hugo Neves" }, todos: false }, error: null };
      if (fn === "fn_cat_pode") return { data: ["negocios.obra.executar", "negocios.obra.materiais"].includes((r[0] as { p_perm: string }).p_perm), error: null };
      if (fn === "neg_historico_autores" || fn === "neg_rececoes_ler" || fn === "neg_respostas_ler" || fn === "neg_gestores_obra") return { data: [], error: null };
      return antes(fn, ...r);
    });
    render(comQuery(<MemoryRouter><Menu /><NegociosEmylia /></MemoryRouter>));
    await waitFor(() => expect(vista()).toBe("hoje"), { timeout: 8000 });
    await waitFor(() => expect(rpc.mock.calls.some(([fn]) => fn === "neg_ler_negocios")).toBe(true), { timeout: 8000 });
    await new Promise((r) => setTimeout(r, 300));
    expect(vista()).toBe("hoje"); // os Negócios (a vista por omissão) pedem pessoas.view: fica no Hoje
    const recusadas = ["neg_dados_pagamento_ler", "neg_sugestoes_formulario", "neg_ler_campos_config", "rpc_client_order_list_readiness",
      "neg_ler_linhas_modelo", "neg_guardar_negocio", "neg_vista_cliente_guardar"];
    expect(rpc.mock.calls.filter(([fn]) => recusadas.includes(fn as string)).map(([fn]) => fn)).toEqual([]);
    expect(screen.queryByText(/Não gravou/)).toBeNull();
    irPeloMenu("Operações");
    await waitFor(() => expect(vista()).toBe("operacoes"));
    // pedir os Negócios pelo endereço não os abre a quem não os pode ver: volta ao Hoje
    irPeloMenu("Negócios");
    await waitFor(() => expect(vista()).toBe("hoje"));
  });

  // 4/12 (Rúben: «parece que tenho um site a abrir dentro do site»): sem separadores nem ligações no topo; o andaime de teste fica atrás de
  // um botão «Modo de teste», fechado por omissão, que mostra os seletores na própria linha
  it("4/12: sem barra de vistas no topo; o «Modo de teste» começa fechado e abre o «A ver como» na linha", async () => {
    sessionStorage.removeItem("olyvia.modoTeste.aberto");
    render(comQuery(<MemoryRouter><NegociosEmylia /></MemoryRouter>));
    await waitFor(() => expect(screen.queryAllByText("Marta Lima").length).toBeGreaterThan(0), { timeout: 8000 });
    expect(screen.queryByRole("navigation", { name: "Vistas" })).toBeNull();
    for (const n of ["Hoje", "Operações", "Pessoas", "Inventário", "Equipas de obra", "Catálogo e custos"]) expect(screen.queryByRole("button", { name: n })).toBeNull();
    const botao = await screen.findByRole("button", { name: "Modo de teste" });
    expect(botao.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByLabelText("A ver como")).toBeNull();
    fireEvent.click(botao);
    expect(botao.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("group", { name: "Modo de teste" })).toBeTruthy();
    expect(screen.getByLabelText("A ver como")).toBeTruthy();
    expect(sessionStorage.getItem("olyvia.modoTeste.aberto")).toBe("1");
    fireEvent.click(botao);
    expect(screen.queryByLabelText("A ver como")).toBeNull();
    expect(sessionStorage.getItem("olyvia.modoTeste.aberto")).toBe("0");
  });

  it("4/12: um utilizador sem o andaime de teste não vê o «Modo de teste»", async () => {
    modoTeste.on = false;
    render(comQuery(<MemoryRouter><NegociosEmylia /></MemoryRouter>));
    await waitFor(() => expect(screen.queryAllByText("Marta Lima").length).toBeGreaterThan(0), { timeout: 8000 });
    await new Promise((r) => setTimeout(r, 300));
    expect(screen.queryByRole("button", { name: "Modo de teste" })).toBeNull();
    expect(screen.queryByLabelText("A ver como")).toBeNull();
  });

  // 5/11: em /negocios as ações decidem-se pelas permissões reais (fn_cat_pode, como o servidor), e não pela tabela fixa do papel escolhido
  describe("permissões reais (fn_cat_pode)", () => {
    // o jsdom não tem scrollIntoView (o passo seguinte da fase rola até ao título)
    beforeEach(() => { if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => undefined; });
    /** O negócio na fase do pagamento, com a fatura registada e por pagar: o passo é «Validar à mão» (finance.validate_payment). */
    const NEGOCIO_A_PAGAR = { ...NEGOCIO, negocio: { ...NEGOCIO.negocio, fase: 4, fatura_numero: "FT 2026/77", fatura_em: "2026-10-30T10:00:00" } };
    const comValidar = (validar: boolean) => {
      const antes = rpc.getMockImplementation()!;
      rpc.mockImplementation(async (fn: string, ...r: unknown[]) => {
        if (fn === "neg_ler_negocios") return { data: [NEGOCIO_A_PAGAR], error: null };
        if (fn === "fn_cat_pode") return { data: (r[0] as { p_perm: string }).p_perm === "negocios.validar_pagamento" ? validar : true, error: null };
        return antes(fn, ...r);
      });
    };
    const abrirComo = async (papel: string) => {
      render(comQuery(<MemoryRouter><NegociosEmylia /></MemoryRouter>));
      await waitFor(() => expect(screen.queryAllByText("Marta Lima").length).toBeGreaterThan(0), { timeout: 8000 });
      fireEvent.change(screen.getByLabelText("A ver como"), { target: { value: papel } });
      fireEvent.click(screen.getAllByText("Marta Lima")[0]);
      await waitFor(() => expect(screen.queryAllByText(/FT 2026\/77/).length).toBeGreaterThan(0));
      // o passo «Pagamento» da fase Financeiro: «Validar à mão» (a fatura registada, sem ligação ao TOConline)
      fireEvent.click(screen.getAllByRole("button", { name: "Pagamento" })[0]);
      await waitFor(() => expect(botaoValidar().length).toBeGreaterThan(0));
    };
    const botaoValidar = () => screen.queryAllByRole("button", { name: "Validar à mão" }) as HTMLButtonElement[];

    it("sem negocios.validar_pagamento na base, validar o pagamento não se oferece (o botão fica desligado e diz porquê), mesmo como Financeiro", async () => {
      comValidar(false);
      await abrirComo("financeiro");
      expect(botaoValidar().every((b) => b.disabled)).toBe(true);
      expect(screen.queryAllByText(/Só o Financeiro ou a Direção validam pagamentos/).length).toBeGreaterThan(0);
      expect(podeNeg("financeiro", "finance.validate_payment")).toBe(false);
      expect(podeNeg("direcao", "finance.validate_payment")).toBe(false);
    });

    it("com negocios.validar_pagamento na base, validar o pagamento oferece-se; e o papel escolhido (Comercial) não o tira", async () => {
      comValidar(true);
      await abrirComo("financeiro");
      expect(botaoValidar().length).toBeGreaterThan(0);
      expect(botaoValidar().some((b) => !b.disabled)).toBe(true);
      fireEvent.change(screen.getByLabelText("A ver como"), { target: { value: "comercial" } });
      await waitFor(() => expect((screen.getByLabelText("A ver como") as HTMLSelectElement).value).toBe("comercial"));
      // o «A ver como» escolhe de quem é cada passo; o que se pode fazer é o que a base diz (o Comercial da tabela fixa não validava)
      expect(podeNeg("comercial", "finance.validate_payment")).toBe(true);
    });

    it("enquanto as permissões se leem, diz «A ler os negócios…» e não mostra os negócios", async () => {
      modoTeste.on = false; // utilizador normal, sem o andaime de teste
      const antes = rpc.getMockImplementation()!;
      let soltar!: () => void;
      const espera = new Promise<void>((r) => { soltar = r; });
      rpc.mockImplementation(async (fn: string, ...r: unknown[]) => {
        if (fn === "fn_cat_pode") { await espera; return { data: true, error: null }; }
        return antes(fn, ...r);
      });
      render(comQuery(<MemoryRouter><NegociosEmylia /></MemoryRouter>));
      await waitFor(() => expect(rpc.mock.calls.some(([fn]) => fn === "neg_ler_negocios")).toBe(true), { timeout: 8000 });
      await new Promise((r) => setTimeout(r, 300));
      expect(screen.getByText("A ler os negócios…")).toBeTruthy();
      expect(screen.queryAllByText("Marta Lima")).toHaveLength(0);
      soltar();
      await waitFor(() => expect(screen.queryAllByText("Marta Lima").length).toBeGreaterThan(0), { timeout: 8000 });
    });

    it("se a leitura das permissões falhar, diz-se, com «Tentar de novo», que volta a ler", async () => {
      const antes = rpc.getMockImplementation()!;
      let falhar = true;
      rpc.mockImplementation(async (fn: string, ...r: unknown[]) => {
        if (fn === "fn_cat_pode") return falhar ? { data: null, error: { message: "sem rede" } } : { data: true, error: null };
        return antes(fn, ...r);
      });
      render(comQuery(<MemoryRouter><NegociosEmylia /></MemoryRouter>));
      const tentar = await screen.findByRole("button", { name: "Tentar de novo" }, { timeout: 8000 });
      expect(screen.queryAllByText("Marta Lima")).toHaveLength(0);
      falhar = false;
      fireEvent.click(tentar);
      await waitFor(() => expect(screen.queryAllByText("Marta Lima").length).toBeGreaterThan(0), { timeout: 8000 });
      expect(screen.queryByRole("button", { name: "Tentar de novo" })).toBeNull();
    });
  });
});
