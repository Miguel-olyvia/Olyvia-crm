import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Produto } from "./regrasProdutos";
import { PaginaProdutos } from "./PaginaProdutos";

const x = vi.hoisted(() => ({ ehMae: true, inv: { data: undefined as unknown, error: null as unknown, isLoading: false }, mover: vi.fn(), gravar: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/bms/useBms", async (o) => ({ ...(await o<object>()), useEscopoBms: () => ({ org: "o", ehMae: x.ehMae, pronto: true }), useClientes: () => ({ data: [{ id: "c1", nome: "Atlântico Escritórios" }, { id: "c2", nome: "Outro" }], error: null, isLoading: false }) }));
vi.mock("@/hooks/bms/useFornecedoresBms", () => ({ useFornecedores: () => ({ data: { fornecedores: [{ id: "f1", nome: "Papelaria", contacto_nome: "Ana", telefone: "912345678", email: "a@exemplo.pt", vende_produtos: true }], produtos: [] }, error: null }) }));
vi.mock("@/hooks/bms/useProdutosBms", () => ({
  useInventario: () => x.inv, useSaidas: () => ({ data: [], error: null, isLoading: false }), useMovimentosDoProduto: () => ({ data: [], error: null, isLoading: false }),
  useMovimento: () => ({ mutateAsync: x.mover, isPending: false }), useGravarProduto: () => ({ mutateAsync: x.gravar, isPending: false }), useApagarProduto: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
const p = (id: string, nome: string, y: Partial<Produto> = {}): Produto => ({ id, nome, codigo: null, categoria: "higiene", unidade: "un", quantidade: 10, minimo: null, custo: 2, onde: null, fornecedor_id: "f1", fornecedor_produto_id: null, contado_em: null, notas: null, ...y } as Produto);
const abrir = (l: Produto[], y: object = {}, url = "/bmg/produtos") => { x.inv.data = { semSql: false, pode: true, produtos: l, ...y }; return render(<MemoryRouter initialEntries={[url]}><PaginaProdutos /></MemoryRouter>); };
beforeEach(() => { x.ehMae = true; x.inv.error = null; x.mover = vi.fn().mockResolvedValue({}); x.gravar = vi.fn().mockResolvedValue("novo"); });

describe("o inventário", () => {
  it("cada caso diz o que é: outra empresa, sem SQL, sem permissão, erro e vazio", () => {
    x.ehMae = false; let r = abrir([]); expect(screen.getByText("O inventário está na BMG Services")).toBeInTheDocument(); r.unmount(); x.ehMae = true;
    r = abrir([], { semSql: true }); expect(screen.getByText("Falta ligar o inventário")).toBeInTheDocument(); r.unmount();
    r = abrir([], { pode: false }); expect(screen.getByText("Sem permissão para ver o inventário")).toBeInTheDocument(); r.unmount();
    x.inv.error = new Error("rede"); r = abrir([p("a", "Papel")]); expect(screen.queryByText("Papel")).toBeNull(); r.unmount(); x.inv.error = null;
    abrir([]); expect(screen.getByText("O inventário está vazio")).toBeInTheDocument();
  });
  it("«a acabar» filtra e já traz a encomenda por fornecedor", () => {
    abrir([p("a", "Papel", { quantidade: 2, minimo: 5 }), p("b", "Luvas")]);
    fireEvent.click(screen.getByRole("button", { name: /a acabar/ }));
    expect(screen.queryByRole("button", { name: "Luvas" })).toBeNull();
    const s = within(screen.getByRole("region", { name: "A quem pedir" }));
    expect(s.getByText("8 unidades")).toBeInTheDocument();
    expect(decodeURIComponent(s.getByRole("link", { name: "WhatsApp" }).getAttribute("href")!)).toContain("- 8 unidades: Papel");
  });
  it("tirar para um cliente grava a quantidade e o cliente, e não deixa tirar mais do que há", async () => {
    abrir([p("a", "Papel")]);
    fireEvent.click(screen.getByRole("button", { name: "Tirar Papel" }));
    fireEvent.change(screen.getByLabelText("Quantos saem"), { target: { value: "11" } }); fireEvent.click(screen.getByRole("button", { name: "Gravar a saída" }));
    expect(screen.getByText(/Só há 10 unidades/)).toBeInTheDocument(); expect(x.mover).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Quantos saem"), { target: { value: "3" } });
    fireEvent.change(screen.getByLabelText(/Para que cliente/), { target: { value: "atlan" } }); fireEvent.click(screen.getByRole("button", { name: "Atlântico Escritórios" }));
    fireEvent.click(screen.getByRole("button", { name: "Gravar a saída" }));
    await waitFor(() => expect(x.mover).toHaveBeenCalledWith(expect.objectContaining({ produto: "a", tipo: "saida", quantidade: 3, cliente: "c1", custo: null })));
  });
  it("um produto novo conta-se logo; se a contagem falhar, tentar outra vez não o repete", async () => {
    x.mover.mockRejectedValueOnce(new Error("rede")); abrir([]);
    fireEvent.click(screen.getByRole("button", { name: "Novo produto" }));
    fireEvent.change(screen.getByLabelText("Produto"), { target: { value: "Pano azul" } }); fireEvent.change(screen.getByLabelText("Quantos há agora"), { target: { value: "6" } });
    fireEvent.click(screen.getByRole("button", { name: "Gravar" })); await waitFor(() => expect(x.mover).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole("button", { name: "Gravar" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Gravar" })); await waitFor(() => expect(x.mover).toHaveBeenCalledTimes(2));
    expect(x.gravar.mock.calls.map((c) => c[0].id)).toEqual([null, "novo"]);
    expect(x.mover).toHaveBeenLastCalledWith({ produto: "novo", tipo: "contagem", quantidade: 6 });
  });
  it("contar tudo de seguida: grava, salta e diz o que ficou por contar", async () => {
    abrir([p("a", "Papel", { quantidade: null }), p("b", "Sabão", { quantidade: null })]);
    fireEvent.click(screen.getByRole("button", { name: "Começar a contar" }));
    fireEvent.change(screen.getByLabelText("Quantos há"), { target: { value: "0" } }); fireEvent.click(screen.getByRole("button", { name: "Gravar e seguir" }));
    expect(await screen.findByText("2 de 2")).toBeInTheDocument(); expect(x.mover).toHaveBeenCalledWith({ produto: "a", tipo: "contagem", quantidade: 0 });
    fireEvent.click(screen.getByRole("button", { name: "Saltar" })); expect(screen.getByText("1 produto contado, 1 por contar.")).toBeInTheDocument();
  });
});
