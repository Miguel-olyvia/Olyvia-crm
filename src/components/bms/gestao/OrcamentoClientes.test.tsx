import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fazerMapa, type DadosMapa } from "./mapaOrcamento";
const f = vi.hoisted(() => ({ gravar: vi.fn(), apagar: vi.fn() }));
vi.mock("@/hooks/bms/useMapaOrcamento", () => ({ useGravarCusto: () => ({ mutateAsync: f.gravar }), useApagarCusto: () => ({ mutateAsync: f.apagar, isPending: false }) }));
vi.mock("@/hooks/bms/useFornecedoresBms", () => ({ useFornecedores: () => ({ data: { fornecedores: [{ id: "f1", nome: "Elevadores Lda", ultimo_movimento_em: null }] }, error: null }) }));
import { OrcamentoClientes } from "./OrcamentoClientes";
const contrato = (id: string, valor: number) => ({ id: `k${id}`, cliente_id: id, titulo: "Limpeza", estado: "ativo", data_inicio: "2026-01-01", data_fim: null, tem_avenca: true, valor_avenca: valor, periodicidade_pagamento: "mensal" });
const dados: DadosMapa = {
  contratos: [contrato("a", 1000), contrato("b", 500)], pessoas: null, taxas: {}, hoje: "2026-12-28", rotinas: [{ contrato_id: "ka", servico: "limpeza", frequencia: "mensal", dias_semana: [], duracao_min: 600, data_inicio: "2026-01-01", data_fim: null }],
  custos: [{ id: "x", cliente_id: "a", servico: null, tipo: "fora", nome: "Vidros altos", valor: 800, cada: "mes", fornecedor_id: "f1", faz_tudo: false, desde: "2026-01-01", ate: null, notas: null }],
};
const abrir = (x: Partial<Parameters<typeof OrcamentoClientes>[0]> = {}, d = dados) => render(<MemoryRouter><OrcamentoClientes mapa={fazerMapa(d)} alvo={30} nome={(i) => ({ a: "Hotel", b: "Clínica" })[i] ?? i} hoje="2026-12-28" semSql={false} erroPessoas={null} escondidas={0} umaEmpresa={false} {...x} /></MemoryRouter>);
const linhaDe = (n: string) => within(screen.getByRole("region", { name: "Por cliente" })).getByRole("button", { name: new RegExp(`^${n}`) });
beforeEach(() => { f.gravar.mockReset().mockResolvedValue({}); f.apagar.mockReset().mockResolvedValue({}); });

describe("OrcamentoClientes", () => {
  it("mostra a margem de quem se sabe e diz quem falta, por mês e por ano", () => {
    abrir();
    const r = screen.getByRole("region", { name: "Margem prevista" });
    expect(r).toHaveTextContent(/11 %.*objetivo de 30 %/); expect(r).toHaveTextContent(/Falta 1, que paga 500\s?€ por mês/);
    fireEvent.click(within(r).getByRole("button", { name: "Ano" })); expect(r).toHaveTextContent(/Avenças por ano12\s?000\s?€/);
    expect(linhaDe("Clínica")).toHaveTextContent("Falta saber quem faz a limpeza");
  });
  it("filtra e procura", () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: /^Por saber/ })); expect(screen.queryByRole("button", { name: /^Hotel/ })).toBeNull(); expect(linhaDe("Clínica")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Procurar cliente"), { target: { value: "zzz" } }); expect(screen.getByText("Nenhum cliente com esse nome.")).toBeInTheDocument();
  });
  it("abre a conta do cliente, diz a origem de cada custo e o que falta para o objetivo", () => {
    abrir(); fireEvent.click(linhaDe("Hotel"));
    const j = screen.getByRole("dialog"); expect(j).toHaveTextContent("Pelas horas das rotinas"); expect(j).toHaveTextContent("Escrito pela equipa"); expect(j).toHaveTextContent(/Para deixar 30 % de margem/);
  });
  it("junta um custo ao cliente e volta à conta dele", async () => {
    abrir(); fireEvent.click(linhaDe("Clínica")); fireEvent.click(screen.getByRole("button", { name: "Juntar um custo" }));
    fireEvent.click(screen.getByRole("button", { name: "Gravar" })); expect(await screen.findByRole("alert")).toHaveTextContent("Falta dizer o que é."); expect(f.gravar).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Fornecedor"), { target: { value: "f1" } }); expect(screen.getByLabelText("O que é")).toHaveValue("Elevadores Lda");
    fireEvent.change(screen.getByLabelText("Quanto custa, sem IVA (€)"), { target: { value: "1.200,50" } }); fireEvent.click(screen.getByRole("button", { name: "Gravar" }));
    expect(await screen.findByText("O que custa")).toBeInTheDocument();
    expect(f.gravar).toHaveBeenCalledWith({ id: null, cliente: "b", form: expect.objectContaining({ tipo: "fora", nome: "Elevadores Lda", valor: "1.200,50", fornecedor_id: "f1" }) });
  });
  it("uma conta automática abre-se para escrever o valor certo, e uma escrita pode apagar-se", async () => {
    abrir(); fireEvent.click(linhaDe("Hotel")); fireEvent.click(screen.getByRole("button", { name: /10 h por mês.*Escrever o valor certo/ }));
    expect(screen.getByLabelText("O que é")).toHaveValue("Equipa"); expect(screen.queryByRole("button", { name: "Apagar" })).toBeNull(); fireEvent.click(screen.getByRole("button", { name: "Voltar" }));
    fireEvent.click(screen.getByRole("button", { name: /^Vidros altos.*Mudar/ })); fireEvent.click(screen.getByRole("button", { name: "Apagar" })); fireEvent.click(screen.getByRole("button", { name: "Apagar mesmo" }));
    expect(await screen.findByText("O que custa")).toBeInTheDocument(); expect(f.apagar).toHaveBeenCalledWith("x");
  });
  it("sem o SQL avisa e não deixa escrever; numa só empresa não há estrutura", () => {
    abrir({ semSql: true, umaEmpresa: true }); expect(screen.getByRole("note")).toHaveTextContent("BMG 40"); expect(screen.queryByRole("region", { name: "Estrutura da casa" })).toBeNull();
    fireEvent.click(linhaDe("Hotel")); expect(screen.queryByRole("button", { name: "Juntar um custo" })).toBeNull();
  });
});
