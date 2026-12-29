import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PaginaCatalogo } from "./PaginaCatalogo";

const ok = <T,>(data: T) => ({ data, error: null as unknown, isLoading: false });
const x = vi.hoisted(() => ({ ehMae: true, pode: true, gestao: true, taxas: {} as Record<string, number>, guardados: null as unknown, erroNegocios: null as unknown, gravar: vi.fn(), usouGestao: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ isSystemAdmin: false, hasPermission: (p: string) => p === "controlo_gestao.view" && x.gestao }) }));
vi.mock("@/hooks/bms/useBms", async (o) => ({
  ...(await o<object>()), useEscopoBms: () => ({ org: "o", ehMae: x.ehMae, pronto: true }),
  useClientes: () => ok([{ id: "c1", nome: "Atlântico" }, { id: "d", nome: "DEMONSTRAÇÃO (não é um cliente)" }]), useEdificios: () => ok([{ id: "b1", cliente_id: "c1" }, { id: "b9", cliente_id: "d" }]),
  useNegocios: () => (x.erroNegocios ? { data: undefined, error: x.erroNegocios } : ok([{ id: "n1", servicos: ["limpeza"], fase: "lead" }])), useSubempresas: () => ok([{ id: "e24", nome: "BM24", tipoNegocio: "manutencao" }]),
}));
vi.mock("@/hooks/bms/useCatalogoBms", () => ({ useAtivosDoCatalogo: () => ok([
  { id: "1", edificio_id: "b1", tipo: "equipamento", nome: "Elevador", categoria: "Elevadores", estado: "ok", area_m2: null }, { id: "2", edificio_id: "b9", tipo: "equipamento", nome: "Bomba", categoria: "Bombagem", estado: "ok", area_m2: null },
]) }));
vi.mock("@/hooks/bms/useFornecedoresBms", () => ({ useFornecedores: () => ok({ fornecedores: [{ id: "f1", nome: "Clima Exemplo", areas: ["avac"], primeira_escolha: [] }], servicos: [], tecnicos: [] }) }));
vi.mock("@/hooks/bms/useProdutosBms", () => ({ useInventario: () => ok({ pode: x.pode, semSql: false, produtos: x.pode ? [{ id: "p", nome: "Papel", categoria: "higiene", quantidade: 3, minimo: null, custo: 2, contado_em: "2026-12-01" }] : [] }) }));
vi.mock("@/hooks/bms/useOperacao", async (o) => ({ ...(await o<object>()), useTecnicosBeta: () => ok([{ pessoa_id: "t1", nome: "Rita Exemplo", empresa_id: "e24", empresa_nome: "BM24 Beta", cargo: "Eletricista", subcontratado: false }]) }));
vi.mock("@/hooks/bms/useOrcamentoBms", () => ({ usePrecosDeCasa: () => ({ precos: { taxas: x.taxas, ritmo: 250, margem: 30 }, guardados: x.guardados, aLer: false, erro: null }), useGravarModelos: () => ({ mutateAsync: x.gravar, isPending: false }) }));
vi.mock("@/hooks/bms/useGestaoBms", () => ({ useGestao: () => { x.usouGestao(); return { dados: null, erro: null }; } }));
vi.mock("@/hooks/bms/useMapaOrcamento", () => ({ useMapaOrcamento: () => ({ dados: null, erro: null, erroPessoas: null }) }));

const abrir = (url = "/bmg/servicos") => render(<MemoryRouter initialEntries={[url]}><PaginaCatalogo /></MemoryRouter>);
beforeEach(() => { Object.assign(x, { ehMae: true, pode: true, gestao: true, taxas: {}, guardados: null, erroNegocios: null, gravar: vi.fn().mockResolvedValue({}), usouGestao: vi.fn() }); });

describe("o catálogo da BMG", () => {
  it("mostra os três serviços da lead, com o que se preenche e os preços", () => {
    abrir();
    const l = screen.getByRole("article", { name: "Limpeza" }); expect(within(l).getByText("Casa de banho")).toBeInTheDocument(); expect(within(l).getByText("Todos os dias úteis")).toBeInTheDocument(); expect(within(l).getByRole("link", { name: "1 lead" })).toHaveAttribute("href", "/bmg/pipeline");
    expect(screen.getByRole("article", { name: "Manutenção" })).toBeInTheDocument(); expect(screen.getByRole("article", { name: "Front desk" })).toBeInTheDocument();
  });
  it("a demonstração não conta nos equipamentos", () => {
    abrir("/bmg/servicos?v=equipamentos"); expect(screen.getByRole("heading", { name: "Elevadores" })).toBeInTheDocument(); expect(screen.queryByText("Bombagem")).toBeNull();
  });
  it("quem não vê custos não vê preços, margens nem o botão, e os contratos nem se leem", () => {
    x.pode = false; abrir();
    expect(screen.queryByText(/Preço por mês/)).toBeNull(); expect(screen.queryByRole("button", { name: /Acertar/ })).toBeNull(); expect(document.body.textContent).not.toContain("€"); expect(x.usouGestao).not.toHaveBeenCalled();
  });
  it("sem o controlo de gestão, vê os preços mas não o que se fatura", () => {
    x.gestao = false; abrir(); expect(screen.getAllByText(/Preço por mês/)).toHaveLength(3); expect(x.usouGestao).not.toHaveBeenCalled();
  });
  it("diz quando a média das fichas fica abaixo do método da casa; com os preços gravados não há aviso", () => {
    x.taxas = { limpeza: 7.16, manutencao: 16, concierge: 12 }; const r = abrir(); expect(screen.getByRole("status")).toHaveTextContent(/Limpeza: 7,16\s€ é a média das fichas, o método da casa diz 9,13\s€/); expect(screen.getByRole("status")).not.toHaveTextContent("Manutenção"); r.unmount();
    x.guardados = { taxas: x.taxas }; abrir(); expect(screen.queryByRole("status")).toBeNull();
  });
  it("avisa que o custo por hora está por confirmar e grava o que se acertar", async () => {
    abrir(); fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    const j = screen.getByRole("dialog"), campo = within(j).getByLabelText("Uma hora de limpeza"); fireEvent.change(campo, { target: { value: "10,5" } }); fireEvent.blur(campo);
    fireEvent.click(within(j).getByRole("button", { name: "Gravar" }));
    await waitFor(() => expect(x.gravar).toHaveBeenCalledWith({ precos: { taxas: { limpeza: 10.5, manutencao: 12.17, concierge: 9.13 }, ritmo: 250, margem: 30 } }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
  it("do cartão vai-se aos técnicos desse serviço, e procura-se sem acentos", () => {
    abrir(); fireEvent.click(within(screen.getByRole("article", { name: "Manutenção" })).getByRole("button", { name: "1 técnico" }));
    expect(screen.getByText("Rita Exemplo")).toBeInTheDocument(); fireEvent.click(screen.getByRole("button", { name: "Limpeza" })); expect(screen.queryByText("Rita Exemplo")).toBeNull();
  });
  it("as ligações juntam o que se mantém, os técnicos e os fornecedores", () => {
    abrir("/bmg/servicos?v=ligacoes&s=manutencao"); const m = screen.getByRole("article", { name: "Manutenção" });
    for (const t of ["Elevadores", "Eletricista", "Clima Exemplo"]) expect(within(m).getByText(t)).toBeInTheDocument(); expect(screen.queryByRole("article", { name: "Limpeza" })).toBeNull();
  });
  it("uma leitura que falha diz-se, sem números inventados; noutra empresa diz onde está", () => {
    x.erroNegocios = new Error("rede"); const r = abrir(); expect(screen.queryByRole("article")).toBeNull(); expect(screen.getByRole("alert")).toBeInTheDocument(); r.unmount();
    x.ehMae = false; abrir(); expect(screen.getByText("O catálogo está na BMG Services")).toBeInTheDocument();
  });
});
