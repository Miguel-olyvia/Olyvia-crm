import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DadosGestao } from "./contasGestao";
const f = vi.hoisted(() => ({ gestao: {} as Record<string, unknown> }));
vi.mock("@/hooks/bms/useGestaoBms", () => ({ MESES: 6, useGestao: () => f.gestao }));
vi.mock("@/hooks/bms/useBms", () => ({ useClientes: () => ({ data: [{ id: "a", nome: "Hotel" }], error: null }) }));
vi.mock("@/hooks/bms/useMapaOrcamento", () => ({ useMapaOrcamento: () => ({ dados: f.gestao.dados ? { contratos: (f.gestao.dados as DadosGestao).contratos, rotinas: [], custos: [], pessoas: null, taxas: {}, hoje: "2026-12-24" } : null, veCustos: true, semSql: false, erroPessoas: null, erro: null }), useGravarCusto: () => ({}), useApagarCusto: () => ({}) }));
vi.mock("@/hooks/bms/useOrcamentoBms", () => ({ usePrecosDeCasa: () => ({ precos: { margem: 30 }, erro: null, aLer: false }) }));
import { PaginaGestao } from "./PaginaGestao";
import { Fecho } from "./Pulso";
import { contasDoMes } from "./contasGestao";
const dados: DadosGestao = {
  hoje: "2026-12-24", estrelas: new Map(), custos: new Map([["p", { hora: 10 }]]),
  contratos: [{ id: "k", cliente_id: "a", titulo: "Avença", estado: "ativo", data_inicio: "2026-11-01", data_fim: null, tem_avenca: true, valor_avenca: 1000, periodicidade_pagamento: "mensal", linhas: [{ servico: "limpeza", valor: 1 }] }],
  faturas: [{ cliente_id: "a", contrato_id: "k", pedido_id: null, valor: 1000, total: 1230, vencimento: "2026-12-01", estado: "preparada", paga_em: null, created_at: "2026-11-25T10:00:00Z" }],
  tarefas: [{ id: "t", cliente_id: "a", servico: "limpeza", inicio_previsto: "2026-12-10T09:00:00Z", duracao_min: 600, estado: "concluida", tecnico_pessoa_id: "p", tecnico_nome: "Ana Um", checkin_em: null, checkout_em: null }],
};
const abrir = (x: Record<string, unknown> = {}, em = "/bmg/gestao") => { f.gestao = { dados, dia: "2026-12-24", primeiro: "2026-07", ehMae: true, pronto: true, semCobrancas: false, negocios: [], erro: null, ...x }; return render(<MemoryRouter initialEntries={[em]}><PaginaGestao /></MemoryRouter>); };
const numero = (n: string) => screen.getByRole("button", { name: new RegExp(`^\\d?${n}`) });
const separador = (n: string) => fireEvent.click(within(screen.getByRole("group", { name: "O que ver" })).getByRole("button", { name: n }));
beforeEach(() => { f.gestao = {}; });
afterEach(() => vi.useRealTimers());

describe("PaginaGestao", () => {
  it("o pulso mostra os cinco números, o pior em título e leva a tratar dele", () => {
    abrir();
    expect(numero("Receita")).toHaveTextContent(/1000\s?€.*Bom.*Igual ao mês anterior/);
    expect(numero("Margem prevista")).toHaveTextContent(/90 %.*Bom.*Sobram 900\s?€\. Objetivo: 30 %/);
    expect(numero("Por receber hoje")).toHaveTextContent(/Crítico/);
    expect(numero("Chegadas a horas")).toHaveTextContent("Por saber");
    expect(screen.getByRole("heading", { level: 2, name: /1230\s?€ já passaram do prazo/ })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /^Como está a casa: Crítico/ })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /em atraso/ })).toHaveAttribute("href", "/bmg/cobrancas");
  });
  it("muda de mês pelo gráfico e volta", () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: /^novembro: receita/ }));
    expect(numero("Margem")).toHaveTextContent(/Por saber.*Ainda sem trabalho registado/);
    expect(screen.queryByText("Como o mês deve fechar")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Mês seguinte" }));
    expect(screen.getByText("Como o mês deve fechar")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mês seguinte" })).toBeDisabled();
  });
  it("os meses passam sozinhos até ao atual e param", () => {
    vi.useFakeTimers();
    abrir({}, "/bmg/gestao?mes=2026-10");
    fireEvent.click(screen.getByRole("button", { name: "Ver passar os meses" }));
    act(() => { vi.advanceTimersByTime(1900); });
    expect(screen.getByRole("group", { name: "Mês" })).toHaveTextContent("novembro 2026");
    act(() => { vi.advanceTimersByTime(1900); });
    expect(screen.getByRole("group", { name: "Mês" })).toHaveTextContent("dezembro 2026");
    expect(screen.getByRole("button", { name: "Ver passar os meses" })).toBeInTheDocument();
  });
  it("cada separador abre a sua parte", () => {
    abrir();
    separador("Orçamento"); expect(screen.getByRole("region", { name: "Por cliente" })).toHaveTextContent(/Hotel.*Por saber/); expect(screen.queryByRole("group", { name: "Mês" })).toBeNull();
    separador("Empresas"); expect(screen.getByText("Para onde vai cada euro")).toBeInTheDocument();
    separador("Clientes"); expect(screen.getByRole("img", { name: /1 clientes pela receita/ })).toBeInTheDocument();
    separador("Pessoas"); expect(screen.getByRole("table")).toHaveTextContent("Ana Um");
    separador("Dinheiro"); expect(screen.getByText("Até 30 dias de atraso")).toBeInTheDocument();
    separador("Ligações"); expect(screen.getByRole("link", { name: /Por receber.*1 fora do prazo/ })).toBeInTheDocument();
  });
  it("simular muda o painel e fechar repõe tudo", () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Simular" }));
    fireEvent.change(screen.getByRole("slider", { name: "Preço das avenças" }), { target: { value: "10" } });
    expect(numero("Receita")).toHaveTextContent(/1100\s?€/);
    expect(screen.getByText("Simulação")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reunião" })); expect(within(screen.getByRole("dialog")).getByText("Simulação")).toBeInTheDocument(); fireEvent.click(screen.getByRole("button", { name: "Sair do modo reunião" }));
    fireEvent.click(screen.getByRole("button", { name: "Fechar o simulador" }));
    expect(numero("Receita")).toHaveTextContent(/1000\s?€/);
    expect(screen.queryByText("Simulação")).toBeNull();
  });
  it("Ctrl K pergunta e responde", () => {
    abrir();
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    fireEvent.change(screen.getByLabelText("Procurar uma pergunta ou um cliente"), { target: { value: "paga mais" } });
    expect(screen.getByText(/^Hotel, com 1000\s?€ por mês: 100 % da receita\.$/)).toBeInTheDocument();
  });
  it("a reunião anda com as setas e acaba na última folha", () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Reunião" }));
    const j = within(screen.getByRole("dialog"));
    expect(j.getByRole("heading", { name: "Dezembro de 2026" })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(j.getByRole("heading", { name: "Receita" })).toBeInTheDocument();
    for (let i = 0; i < 20; i++) fireEvent.keyDown(window, { key: "ArrowRight" });
    fireEvent.click(j.getByRole("button", { name: "Terminar" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("numa empresa só mostra o que é dela, e não as dívidas", () => {
    abrir({}, "/bmg/gestao?empresa=manutencao");
    expect(numero("Receita")).toHaveTextContent(/0\s?€/);
    expect(numero("Serviços feitos")).toBeInTheDocument();
    expect(screen.getByText("Está tudo no bom caminho este mês.")).toBeInTheDocument();
    separador("Dinheiro"); expect(screen.getAllByText(/Vê-as em «Todas»/)).toHaveLength(2);
  });
  it("um endereço inventado abre o mês atual no pulso", () => {
    abrir({}, "/bmg/gestao?mes=1999-01&empresa=xpto&sep=zzz");
    expect(within(screen.getByRole("group", { name: "Mês" })).getByText(/dezembro 2026/)).toBeInTheDocument();
    expect(numero("Receita")).toBeInTheDocument();
  });
  it("com erro e sem dados, diz o erro", () => {
    abrir({ dados: null, erro: new Error("Sem rede") });
    expect(screen.getByRole("alert")).toHaveTextContent("Sem rede");
    expect(screen.queryByText("A fazer as contas…")).toBeNull();
  });
  it("faltando custos, a margem não se inventa", () => {
    abrir({ dados: { ...dados, custos: new Map(), veCustos: false } });
    expect(numero("Margem prevista")).toHaveTextContent(/Por saber.*Falta o custo de 1 serviço/);
    expect(screen.getByRole("note")).toHaveTextContent("Não tens permissão");
    separador("Empresas"); expect(screen.getByText(/não se sabe para onde vai cada euro/)).toBeInTheDocument();
  });
  it("sem trabalho no mês, o fecho mostra um mês do orçamento sem o misturar com a receita do mês", () => {
    const orcamento = { sabidos: { n: 46, avenca: 2000, custo: 1500, margem: 500, pct: 25, estimados: 0 }, porSaber: { n: 47, avenca: 900 } } as never;
    const { rerender } = render(<Fecho m={contasDoMes({ ...dados, tarefas: [] }, "2026-12")} alvo={30} orcamento={orcamento} />);
    expect(screen.getByText("Quanto deve sobrar num mês")).toBeInTheDocument();
    expect(screen.getByText("Pagam").parentElement).toHaveTextContent(/2000\s?€/);
    expect(screen.queryByText("Receita")).toBeNull();
    rerender(<Fecho m={contasDoMes(dados, "2026-12")} alvo={30} orcamento={orcamento} />);
    expect(screen.getByText("Como o mês deve fechar")).toBeInTheDocument();
    expect(screen.getByText("Receita").parentElement).toHaveTextContent(/1000\s?€/);
  });
  it("fora da BMG Services não abre", () => { abrir({ ehMae: false }); expect(screen.getByText("O controlo de gestão é da BMG Services.")).toBeInTheDocument(); });
});
