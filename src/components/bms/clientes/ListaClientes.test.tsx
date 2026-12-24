import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
const f = vi.hoisted(() => ({ clientes: [] as unknown[], edificios: undefined as unknown, lista: {} as Record<string, unknown>, empresas: null as unknown }));
vi.mock("@/hooks/bms/useBms", () => ({
  useClientes: () => ({ data: f.clientes }), useEdificios: () => ({ data: f.edificios }),
  useNegocios: () => ({ data: [{ cliente_id: "b", fase: "proposta" }] }), useSubempresas: () => ({ data: [{ id: "clean", nome: "BMClean Beta" }] }), useContagemAtivos: () => ({ data: new Map([["e1", { total: 3, comProblema: 2 }]]) }),
}));
vi.mock("@/hooks/bms/useClientesEmpresasBms", () => ({ useEmpresasDosClientes: () => ({ data: f.empresas }) }));
vi.mock("@/hooks/bms/useListaClientesBms", () => ({ useListaClientes: () => f.lista }));
vi.mock("@/hooks/bms/usePulseBms", () => ({ useAgora: () => new Date("2026-12-24T12:00:00Z") }));
vi.mock("./ClientesDaEmpresa", async () => { const { Input } = await import("@/components/ui/input"); return { Procurar: ({ valor, aoMudar }: { valor: string; aoMudar: (v: string) => void }) => <Input aria-label="Pesquisar clientes" value={valor} onChange={(e) => aoMudar(e.target.value)} />, MostrarMais: () => null }; });
import { ListaClientes } from "./ListaClientes";
const dados = {
  contratos: [{ id: "k", cliente_id: "a", titulo: "Avença anual", estado: "ativo", data_inicio: "2026-01-01", data_fim: "2027-08-21", tem_avenca: true, valor_avenca: 5400, periodicidade_pagamento: "mensal" }],
  rotinas: [{ id: "r", contrato_id: "k", edificio_id: "e1", servico: "limpeza", nome: "Limpeza da receção", frequencia: "diaria", dias_semana: [1, 2, 3, 4, 5], hora_inicio: "08:00:00" }],
  tarefas: [{ id: "t", cliente_id: "a", edificio_id: "e1", servico: "limpeza", titulo: "Limpeza da receção", inicio_previsto: "2026-12-24T18:00:00Z", duracao_min: 60, estado: "atribuida", tecnico_nome: "Ana Um", checkin_em: null, checkout_em: null }], pedidos: [], faturas: [],
};
const abrir = (em = "/bmg/clientes") => render(<MemoryRouter initialEntries={[em]}><ListaClientes /></MemoryRouter>);
const nomes = () => screen.getAllByRole("article").map((a) => a.getAttribute("aria-label"));
beforeEach(() => { f.edificios = [{ id: "e1", cliente_id: "a", nome: "Sede", morada: "Rua Um" }, { id: "e2", cliente_id: "a", nome: "Armazém", morada: null }]; f.clientes = [{ id: "c", nome: "Zé Lda" }, { id: "b", nome: "Beta Lda" }, { id: "a", nome: "Atlas", codigo: "300" }]; f.lista = { data: dados }; f.empresas = new Map([["a", [{ empresa_id: "clean", codigo: "77" }]]]); });

describe("ListaClientes", () => {
  it("diz o contrato, as rotinas, o próximo serviço e o que precisa de alguém", () => {
    abrir();
    const a = screen.getByRole("article", { name: "Atlas" });
    expect(a).toHaveTextContent(/2 edifícios · n\.º 300BMClean/); expect(a).toHaveTextContent(/A seguirHoje às 18:00Limpeza da receção, Ana Um/); expect(a).toHaveTextContent(/5400\s?€ por mêsAté 21 ago 2027/i); expect(a).toHaveTextContent(/1 rotinaDias úteis/); expect(a).toHaveTextContent("2 equipamentos com problema");
    expect(screen.getByRole("article", { name: "Beta Lda" })).toHaveTextContent(/Sem contratoEm venda: proposta enviada/);
    expect(nomes()).toEqual(["Atlas", "Beta Lda", "Zé Lda"]);
  });
  it("abre ali mesmo com as rotinas e os serviços de cada edifício, e volta a fechar", () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Ver o que decorre em Atlas" }));
    expect(within(screen.getByRole("region", { name: "Rotinas" })).getByText("Sede · Dias úteis às 08:00")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Próximos serviços" })).getByText("Sede · Hoje às 18:00, Ana Um")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Fechar o que decorre em Atlas" }));
    expect(screen.queryByRole("region", { name: "Rotinas" })).toBeNull();
  });
  it("filtra com a contagem ao lado, e não mostra filtros vazios", () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: /^Em serviço\s*1$/ }));
    expect(nomes()).toEqual(["Atlas"]); expect(screen.queryByRole("button", { name: /^A decorrer/ })).toBeNull();
  });
  it("procura pela rotina, pela morada e pelo número na empresa", async () => {
    abrir(); const p = screen.getByLabelText("Pesquisar clientes");
    for (const v of ["rececao", "rua um", "77"]) { fireEvent.change(p, { target: { value: v } }); await waitFor(() => expect(nomes()).toEqual(["Atlas"])); fireEvent.change(p, { target: { value: "" } }); await waitFor(() => expect(nomes()).toHaveLength(3)); }
    fireEvent.change(p, { target: { value: "nada disto" } }); fireEvent.click(await screen.findByRole("button", { name: "Ver todos" })); expect(nomes()).toHaveLength(3); expect(p).toHaveValue("");
  });
  it("quem tem o texto no nome vem primeiro", () => { f.clientes = [...f.clientes, { id: "s", nome: "Sede do Norte" }]; abrir("/bmg/clientes?q=sede"); expect(nomes()).toEqual(["Sede do Norte", "Atlas"]); });
  it("a escrever depressa não se perde nenhuma letra", async () => {
    vi.useFakeTimers();
    try {
      abrir(); const p = screen.getByLabelText<HTMLInputElement>("Pesquisar clientes");
      for (const l of "atlas") { fireEvent.change(p, { target: { value: p.value + l } }); act(() => { vi.advanceTimersByTime(90); }); }
      expect(p).toHaveValue("atlas"); act(() => { vi.advanceTimersByTime(300); }); expect(p).toHaveValue("atlas"); expect(nomes()).toEqual(["Atlas"]);
    } finally { vi.useRealTimers(); }
  });
  it("um contrato que começa mais à frente diz quando e quanto, e não conta como sem contrato", () => {
    f.lista = { data: { ...dados, contratos: [{ ...dados.contratos[0], data_inicio: "2027-01-04", data_fim: null }], tarefas: [] } }; abrir();
    const a = screen.getByRole("article", { name: "Atlas" }); expect(a).toHaveTextContent(/5400\s?€ por mêsComeça a 4 jan 2027/i); expect(a).not.toHaveTextContent("Sem contrato");
    fireEvent.click(screen.getByRole("button", { name: "Ver o que decorre em Atlas" })); expect(within(screen.getByRole("region", { name: "Contrato" })).getByText("Começa a 4 de janeiro de 2027")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^A começar\s*1$/ })); expect(nomes()).toEqual(["Atlas"]); fireEvent.click(screen.getByRole("button", { name: /^Sem contrato\s*2$/ })); expect(nomes()).not.toContain("Atlas");
  });
  it("se o que decorre não se conseguir ler, diz o erro e a lista continua", () => { f.lista = { data: undefined, error: new Error("Sem rede") }; abrir(); expect(screen.getByRole("alert")).toHaveTextContent("Sem rede"); expect(nomes()).toHaveLength(3); expect(screen.queryByText("Sem contrato")).toBeNull(); });
  it("enquanto não se leem os edifícios, não diz que faltam", () => { const { unmount } = abrir(); expect(screen.getAllByText(/Falta o edifício/)).toHaveLength(2); unmount(); f.edificios = undefined; abrir(); expect(screen.queryByText(/Falta o edifício/)).toBeNull(); expect(screen.queryByText(/0 edifícios/)).toBeNull(); });
  it("o endereço guarda o filtro e a ordem", () => { abrir("/bmg/clientes?ver=venda&ordem=nome"); expect(nomes()).toEqual(["Beta Lda"]); expect(screen.getByRole("button", { name: "Ordenar: De A a Z" })).toBeInTheDocument(); });
});
