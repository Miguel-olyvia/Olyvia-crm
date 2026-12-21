// A página Catálogo e custos: lê o Catálogo da organização ativa (cat_ler_catalogo) e mostra o Catálogo da Emylia.
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "11111111-1111-4111-a111-111111111111" }, isLoading: false }) }));
// 29/10: a página lê as permissões (ficha do produto, armazéns em lote)
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ hasPermission: () => false }) }));

import CatalogoCustos from "../CatalogoCustos";
import { lerCustos, mudarCustos, reporCustos } from "@/emylia/v2/custosStore";
import { custos0 } from "@/emylia/v2/custosModelo";
import { CONTEXTO_VAZIO, OrgContextoContext, type OrgContexto } from "@/hooks/useOrgContexto";

const SVC = "55555555-5555-4555-a555-555555555555", OF = "66666666-6666-4666-a666-666666666666", PERFIL = "22222222-2222-4222-a222-222222222222";
const CATALOGO = {
  parametros: { meses: 14, tsu: 23.75, seguros_ano: 713, horas_ano: 1345, horas_mes: 672, meses_desatualizado: 6, margem_minima: 28, margem_alvo: 35 },
  margemLinha: [], categorias: [{ id: OF, name: "Canalização", parent_id: null, sort_order: 0 }],
  perfis: [{ id: PERFIL, chave: "canalizador", nome: "Canalizador", salario_referencia: 1100, ativo: true }],
  equipamentos: [], estrutura: [],
  servicos: [{ id: SVC, chave: "s-teste", name: "Ponto de água de teste", sku: "T1", unidade: "pt", service_category_id: OF, service_subcategory_id: null,
    linhas: ["wc"], medida: null, modo_preco: "tabela", margem: 35, justificacao_preco: null, fases: [], receita_origem: "editada", icone: null,
    exige_produto_categoria_id: null, exige_produto_medida: null, exige_produto_fator: null, exige_produto_arredondar: false, pergunta_manter: null,
    entulho_modo: null, entulho_m3: null, entulho_kg: null }],
  precosServico: [{ service_id: SVC, price: 95, valid_from: "2026-01-15", nota: null, vat_rate: null, created_at: null }],
  passos: [{ servico_id: SVC, ordem: 1, nome: "Execução", minutos_por_unidade: 90, minutos_fixos: 0, skill_id: PERFIL, fase: 1 }],
  usosEquip: [], usosCons: [], produtos: [], precosProduto: [], fornecedores: [], tecnicos: [],
};

describe("Catálogo e custos (ligado à base)", () => {
  beforeEach(() => { rpc.mockReset(); });
  afterEach(() => { reporCustos(); });
  it("lê o Catálogo da organização ativa e mostra o serviço", async () => {
    rpc.mockResolvedValue({ data: CATALOGO, error: null });
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><CatalogoCustos /></MemoryRouter></QueryClientProvider>);
    expect(await screen.findByText("Ponto de água de teste", {}, { timeout: 5000 })).toBeInTheDocument();
    expect(rpc).toHaveBeenCalledWith("cat_ler_catalogo", { p_org: "11111111-1111-4111-a111-111111111111" });
    // abrir não grava nada (nada mudou): só as leituras do Catálogo e das linhas do modelo (29/10). 16/11: os atributos lêem-se só nas definições
    // (cat_ler_atributos traria os valores de todos os produtos) e a lista de Produtos só se lê quando o separador abre (por páginas).
    await new Promise((r) => setTimeout(r, 1200));
    expect(rpc.mock.calls.map((c) => c[0]).sort()).toEqual(["cat_ler_atributos_definicoes", "cat_ler_catalogo", "cat_ler_modelos_gestao", "cat_ler_produtos_tabelas", "neg_ler_linhas_modelo"]);
  });
  it("sair da página com uma alteração por gravar (menos de 900 ms) grava-a ao desmontar", async () => {
    rpc.mockResolvedValue({ data: CATALOGO, error: null });
    const { unmount } = render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><CatalogoCustos /></MemoryRouter></QueryClientProvider>);
    expect(await screen.findByText("Ponto de água de teste", {}, { timeout: 5000 })).toBeInTheDocument();
    act(() => { mudarCustos((c) => { c.par.tsu = 30; }); });
    unmount();
    await waitFor(() => expect(rpc.mock.calls.map((c) => c[0])).toContain("cat_guardar_parametros"), { timeout: 700 });
  });
  it("sem permissão, diz porquê", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "CT001", message: "Sem permissão (services.view)." } });
    render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><CatalogoCustos /></MemoryRouter></QueryClientProvider>);
    expect(await screen.findByText("Não tem permissão para ver o Catálogo e custos desta organização.")).toBeInTheDocument();
  });
});

// 21/12: com a BMGest ativa (base sem Catálogo) apareciam os equipamentos e os ofícios de exemplo da Mudelar
describe("Catálogo e custos numa empresa BMG: sem as sementes da Mudelar", () => {
  const VAZIO = { ...CATALOGO, perfis: [], equipamentos: [], servicos: [], precosServico: [], passos: [] };
  const BMG: OrgContexto = { ...CONTEXTO_VAZIO, tema: "bmg", tipoNegocio: "gestao_fm" };
  const pagina = (ctx: OrgContexto) => <QueryClientProvider client={new QueryClient()}><MemoryRouter><OrgContextoContext.Provider value={ctx}><CatalogoCustos /></OrgContextoContext.Provider></MemoryRouter></QueryClientProvider>;
  beforeEach(() => { rpc.mockReset(); });
  afterEach(() => { reporCustos(); });
  it("BMG com a base vazia: 0 equipamentos e 0 ofícios", async () => {
    rpc.mockResolvedValue({ data: VAZIO, error: null });
    render(pagina(BMG));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("cat_ler_catalogo", { p_org: "11111111-1111-4111-a111-111111111111" }));
    await waitFor(() => { expect(lerCustos().equip).toEqual([]); expect(lerCustos().perfis).toEqual([]); });
  });
  it("o tipo BMG chega depois da primeira leitura: lê de novo e fica sem as sementes", async () => {
    rpc.mockResolvedValue({ data: VAZIO, error: null });
    mudarCustos((c) => { c.equip = []; }); // para se ver que a primeira leitura (ainda sem o tipo) juntou as sementes
    const r = render(pagina(CONTEXTO_VAZIO));
    await waitFor(() => expect(lerCustos().equip.length).toBe(custos0().equip.length));
    r.rerender(pagina(BMG));
    await waitFor(() => { expect(lerCustos().equip).toEqual([]); expect(lerCustos().perfis).toEqual([]); });
  });
  it("não-BMG (como hoje): a base vazia mostra os equipamentos e os ofícios de exemplo", async () => {
    rpc.mockResolvedValue({ data: VAZIO, error: null });
    render(pagina({ ...CONTEXTO_VAZIO, tipoNegocio: "obras" }));
    await waitFor(() => expect(lerCustos().equip.map((e) => e.id)).toEqual(custos0().equip.map((e) => e.id)));
    expect(lerCustos().perfis.map((p) => p.id)).toEqual(custos0().perfis.map((p) => p.id));
  });
});
