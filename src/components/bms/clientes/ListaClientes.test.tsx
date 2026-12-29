import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
const f = vi.hoisted(() => ({ clientes: [] as unknown[], edificios: undefined as unknown, lista: {} as Record<string, unknown>, empresas: null as unknown, arquivo: null as unknown, achados: undefined as unknown, pedido: null as unknown }));
vi.mock("@/hooks/bms/useBms", () => ({
  useClientes: () => ({ data: f.clientes }), useEdificios: () => ({ data: f.edificios }),
  useNegocios: () => ({ data: [{ cliente_id: "b", fase: "proposta" }] }), useSubempresas: () => ({ data: [{ id: "clean", nome: "BMClean Beta" }] }), useContagemAtivos: () => ({ data: new Map([["e1", { total: 3, comProblema: 2 }]]) }),
}));
vi.mock("@/hooks/bms/useClientesEmpresasBms", () => ({ useEmpresasDosClientes: () => ({ data: f.empresas }) }));
vi.mock("@/hooks/bms/useListaClientesBms", () => ({ useListaClientes: () => f.lista }));
vi.mock("@/hooks/bms/useArquivoBms", () => ({ POR_PAGINA: 50, useResumoArquivo: () => ({ data: f.arquivo }), useProcurarArquivo: (p: unknown) => { f.pedido = p; return { data: f.achados }; } }));
vi.mock("@/hooks/bms/usePulseBms", () => ({ useAgora: () => new Date("2026-12-24T12:00:00Z") }));
vi.mock("../aovivo/MapaVivo", () => ({ default: () => null }));
vi.mock("./ClientesDaEmpresa", async () => { const { Input } = await import("@/components/ui/input"); return { Procurar: ({ valor, aoMudar }: { valor: string; aoMudar: (v: string) => void }) => <Input aria-label="Pesquisar clientes" value={valor} onChange={(e) => aoMudar(e.target.value)} />, MostrarMais: () => null }; });
import { ListaClientes } from "./ListaClientes";
const dados = {
  contratos: [{ id: "k", cliente_id: "a", titulo: "Avença anual", estado: "ativo", data_inicio: "2026-01-01", data_fim: "2027-08-21", tem_avenca: true, valor_avenca: 5400, periodicidade_pagamento: "mensal" }],
  rotinas: [{ id: "r", contrato_id: "k", edificio_id: "e1", servico: "limpeza", nome: "Limpeza da receção", frequencia: "diaria", dias_semana: [1, 2, 3, 4, 5], hora_inicio: "08:00:00" }],
  tarefas: [{ id: "t", cliente_id: "a", edificio_id: "e1", servico: "limpeza", titulo: "Limpeza da receção", inicio_previsto: "2026-12-24T18:00:00Z", duracao_min: 60, estado: "atribuida", tecnico_nome: "Ana Um", checkin_em: null, checkout_em: null }], pedidos: [], faturas: [],
};
const abrir = (em = "/bmg/clientes") => ver(`${em}${em.includes("?") ? "&" : "?"}modo=cartoes`);
const ver = (em: string) => render(<MemoryRouter initialEntries={[em]}><ListaClientes /></MemoryRouter>);
const nomes = () => screen.getAllByRole("article").map((a) => a.getAttribute("aria-label"));
beforeEach(() => { f.arquivo = null; f.achados = undefined; f.edificios = [{ id: "e1", cliente_id: "a", nome: "Sede", morada: "Rua Um" }, { id: "e2", cliente_id: "a", nome: "Armazém", morada: null }]; f.clientes = [{ id: "c", nome: "Zé Lda" }, { id: "b", nome: "Beta Lda" }, { id: "a", nome: "Atlas", codigo: "300" }]; f.lista = { data: dados }; f.empresas = new Map([["a", [{ empresa_id: "clean", codigo: "77" }]]]); });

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
  it("a demonstração fica à parte: não conta, tem o seu filtro e aparece a quem a procura", () => {
    f.clientes = [...f.clientes, { id: "d", nome: "DEMONSTRAÇÃO (não é um cliente)" }]; f.edificios = [...(f.edificios as unknown[]), { id: "e9", cliente_id: "d", nome: "Demonstração: Torre", morada: null }];
    const { unmount } = abrir(); expect(nomes()).toHaveLength(3); expect(screen.getByText("3 clientes · 2 edifícios")).toBeInTheDocument();
    const mostra = screen.getByRole("region", { name: "Edifícios de demonstração" }); expect(within(mostra).getByRole("link", { name: /^Torre/ })).toHaveAttribute("href", "/bmg/edificios/e9?ver=3d"); expect(within(mostra).getByRole("link", { name: /Abrir a ficha/ })).toHaveAttribute("href", "/bmg/clientes/d");
    fireEvent.click(screen.getByRole("button", { name: /^Demonstração\s*1$/ })); expect(screen.queryByRole("region", { name: "Edifícios de demonstração" })).toBeNull(); expect(nomes()).toEqual(["DEMONSTRAÇÃO (não é um cliente)"]); unmount();
    abrir("/bmg/clientes?q=torre"); expect(nomes()).toEqual(["DEMONSTRAÇÃO (não é um cliente)"]);
  });
  it("o endereço guarda o filtro e a ordem", () => { abrir("/bmg/clientes?ver=venda&ordem=nome"); expect(nomes()).toEqual(["Beta Lda"]); expect(screen.getByRole("button", { name: "Ordenar: De A a Z" })).toBeInTheDocument(); });
});

describe("a entrada", () => {
  it("sem nada pedido abre «Ao vivo»; com uma pesquisa ou um filtro abre logo a lista", () => {
    const { unmount } = ver("/bmg/clientes"); expect(screen.getByRole("button", { name: "Ao vivo", pressed: true })).toBeInTheDocument(); expect(screen.queryByRole("table")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Clientes" })); expect(screen.getByRole("table")).toBeInTheDocument(); unmount();
    ver("/bmg/clientes?ver=tratar"); expect(screen.getByRole("button", { name: "Clientes", pressed: true })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Todos/ })); expect(screen.getByRole("button", { name: "Clientes", pressed: true })).toBeInTheDocument();
  });
});

describe("a tabela, os edifícios e o arquivo", () => {
  const linhas = () => within(screen.getByRole("table")).getAllByRole("row").slice(1);
  it("abre em tabela, com o contrato e o próximo serviço de cada um, e ordena pela coluna", () => {
    ver("/bmg/clientes?vista=clientes");
    expect(screen.queryByRole("article")).toBeNull(); expect(linhas()).toHaveLength(3);
    expect(linhas()[0]).toHaveTextContent(/Atlasn\.º 300 · 2 edifícios/); expect(linhas()[0]).toHaveTextContent(/5400\s?€ \/mêsaté 21 ago 2027/); expect(linhas()[0]).toHaveTextContent(/Hoje às 18:00/); expect(linhas()[0]).toHaveTextContent("BMClean 77");
    fireEvent.click(within(screen.getByRole("table")).getByRole("button", { name: "Cliente" }));
    expect(linhas().map((l) => within(l).getByRole("link").textContent)).toEqual(["Atlas", "Beta Lda", "Zé Lda"]); expect(screen.getByRole("columnheader", { name: "Cliente" })).toHaveAttribute("aria-sort", "ascending");
    expect(screen.queryByRole("columnheader", { name: "Arquivo" })).toBeNull(); expect(screen.queryByRole("button", { name: "Arquivo" })).toBeNull();
  });
  it("com o arquivo, quem não tem contrato divide-se em três", () => {
    f.clientes = [...f.clientes, { id: "p", nome: "Papel Lda" }];
    f.arquivo = new Map([["c", { n: 9, contratos: 1, propostas: 2, de: 2019, ate: 2023 }], ["p", { n: 1, contratos: 0, propostas: 1, de: 2025, ate: 2025 }]]);
    ver("/bmg/clientes?vista=clientes");
    const linha = (n: string) => linhas().find((l) => l.textContent!.startsWith(n))!;
    expect(linha("Zé Lda")).toHaveTextContent(/Já foi cliente.*9 ficheiros2019 a 2023/); expect(linha("Papel Lda")).toHaveTextContent(/Só propostas.*1 ficheiro2025/); expect(linha("Beta Lda")).toHaveTextContent("Em venda");
    expect(screen.queryByRole("button", { name: /^Sem contrato/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /^Já foram clientes\s*1$/ })); expect(linhas()).toHaveLength(1); expect(linhas()[0]).toHaveTextContent("Zé Lda");
  });
  it("com centenas, mostra 50 de cada vez, e mudar o filtro volta à primeira página", () => {
    f.clientes = Array.from({ length: 120 }, (_, i) => ({ id: `x${i}`, nome: `Cliente ${String(i + 1).padStart(3, "0")}` })); f.lista = { data: { ...dados, contratos: [], rotinas: [], tarefas: [] } };
    ver("/bmg/clientes?ordem=nome"); expect(linhas()).toHaveLength(50); expect(screen.getByRole("button", { name: "Página anterior" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Página seguinte" })); fireEvent.click(screen.getByRole("button", { name: "Página seguinte" }));
    expect(screen.getByText("101 a 120 de 120")).toBeInTheDocument(); expect(linhas()).toHaveLength(20); expect(screen.getByRole("button", { name: "Página seguinte" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: /^Sem contrato/ })); expect(screen.getByText("1 a 50 de 120")).toBeInTheDocument();
  });
  it("uma página que já não existe mostra a última", () => { ver("/bmg/clientes?pag=9"); expect(linhas()).toHaveLength(3); });
  it("os edifícios vêm todos, com o cliente, e procuram-se pela morada", () => {
    ver("/bmg/clientes?vista=edificios&q=rua um"); expect(linhas()).toHaveLength(1); expect(linhas()[0]).toHaveTextContent(/SedeRua UmAtlas3 ativos2 problemas/);
  });
  it("o arquivo procura na base com o que se escolheu", () => {
    f.arquivo = new Map([["a", { n: 1, contratos: 1, propostas: 0, de: 2024, ate: 2026 }]]);
    f.achados = { total: 1, linhas: [{ id: "d", cliente_id: "a", cliente: "Atlas", empresa_id: null, tipo: "contrato", titulo: "Contrato de limpeza", numero: "12", data: "2024-03-01", valor: 325, valor_por: "mes", servicos: ["limpeza"], situacao: "assinado", inicio: null, fim: null, descricao: null, quantidade: 1, origem: "dropbox", caminho: "Pasta/01. Clientes/Atlas/Contrato & anexo.pdf" }] };
    ver("/bmg/clientes?vista=arquivo&q=atlas&tipo=contratos&ano=2024&empresa=clean");
    expect(f.pedido).toEqual({ texto: "atlas", grupo: "contratos", empresa: "clean", ano: 2024, pagina: 0 });
    expect(screen.getByText("1 documento")).toBeInTheDocument(); expect(screen.getByText("Assinado")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Abrir Contrato de limpeza na Dropbox" })).toHaveAttribute("href", "https://www.dropbox.com/work/Pasta/01.%20Clientes/Atlas?preview=Contrato%20%26%20anexo.pdf");
    expect(screen.getByRole("link", { name: "Atlas" })).toHaveAttribute("href", "/bmg/clientes/a?sep=historico");
  });
  it("sem o SQL, pedir o arquivo pelo endereço mostra os clientes", () => { ver("/bmg/clientes?vista=arquivo"); expect(linhas()).toHaveLength(3); });
});
