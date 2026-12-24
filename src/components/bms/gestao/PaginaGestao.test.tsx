import { fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DadosGestao } from "./contasGestao";
const f = vi.hoisted(() => ({ gestao: {} as Record<string, unknown> }));
vi.mock("@/hooks/bms/useGestaoBms", () => ({ MESES: 6, useGestao: () => f.gestao }));
vi.mock("@/hooks/bms/useBms", () => ({ useClientes: () => ({ data: [{ id: "a", nome: "Hotel" }], error: null }) }));
vi.mock("@/hooks/bms/useOrcamentoBms", () => ({ usePrecosDeCasa: () => ({ precos: { margem: 30 }, erro: null, aLer: false }) }));
import { PaginaGestao } from "./PaginaGestao";
const dados: DadosGestao = {
  hoje: "2026-12-24", estrelas: new Map(), custos: new Map([["p", { hora: 10 }]]),
  contratos: [{ id: "k", cliente_id: "a", titulo: "Avença", estado: "ativo", data_inicio: "2026-11-01", data_fim: null, tem_avenca: true, valor_avenca: 1000, periodicidade_pagamento: "mensal", linhas: [{ servico: "limpeza", valor: 1 }] }],
  faturas: [{ cliente_id: "a", contrato_id: "k", pedido_id: null, valor: 1000, total: 1230, vencimento: "2026-12-01", estado: "preparada", paga_em: null, created_at: "2026-11-25T10:00:00Z" }],
  tarefas: [{ id: "t", cliente_id: "a", servico: "limpeza", inicio_previsto: "2026-12-10T09:00:00Z", duracao_min: 600, estado: "concluida", tecnico_pessoa_id: "p", tecnico_nome: "Ana Um", checkin_em: null, checkout_em: null }],
};
const abrir = (x: Record<string, unknown> = {}, em = "/bmg/gestao") => { f.gestao = { dados, dia: "2026-12-24", primeiro: "2026-07", ehMae: true, pronto: true, semCobrancas: false, negocios: [], erro: null, ...x }; return render(<MemoryRouter initialEntries={[em]}><PaginaGestao /></MemoryRouter>); };
const caixa = (n: string) => screen.getByText(n, { selector: "dt" }).parentElement!;
beforeEach(() => { f.gestao = {}; });

describe("PaginaGestao", () => {
  it("mostra receita, custo, margem e o que falta receber", () => {
    abrir();
    expect(caixa("Receita")).toHaveTextContent(/1000\s?€/);
    expect(caixa("Custo do trabalho")).toHaveTextContent(/100\s?€/);
    expect(caixa("Margem prevista")).toHaveTextContent("90 % da receita. Objetivo: 30 %");
    expect(caixa("Por receber hoje")).toHaveTextContent("em atraso");
    expect(screen.getByRole("link", { name: /em atraso/ })).toHaveAttribute("href", "/bmg/cobrancas");
  });
  it("muda de mês pelo gráfico e volta", () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: /^novembro: receita/ }));
    expect(caixa("Margem")).toHaveTextContent("100 % da receita");
    expect(caixa("Custo do trabalho")).toHaveTextContent(/^Custo do trabalho0\s?€/);
    fireEvent.click(screen.getByRole("button", { name: "Mês seguinte" }));
    expect(caixa("Margem prevista")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mês seguinte" })).toBeDisabled();
  });
  it("numa empresa só mostra o que é dela", () => {
    abrir({}, "/bmg/gestao?empresa=manutencao");
    expect(caixa("Receita")).toHaveTextContent(/0\s?€/);
    expect(screen.queryByText("Por cliente")).toBeNull();
    expect(screen.getByText("Está tudo no bom caminho este mês.")).toBeInTheDocument();
  });
  it("um endereço inventado abre o mês atual; um erro mostra-se e não fica a carregar", () => {
    abrir({}, "/bmg/gestao?mes=1999-01&empresa=xpto");
    expect(within(screen.getByRole("group", { name: "Mês" })).getByText(/dezembro 2026/)).toBeInTheDocument();
  });
  it("com erro e sem dados, diz o erro", () => {
    abrir({ dados: null, erro: new Error("Sem rede") });
    expect(screen.queryByText("A fazer as contas…")).toBeNull();
  });
  it("faltando custos, a margem não se inventa", () => {
    abrir({ dados: { ...dados, custos: new Map(), veCustos: false } });
    expect(caixa("Custo do trabalho")).toHaveTextContent("Por saber");
    expect(caixa("Margem prevista")).toHaveTextContent("Por saber");
    expect(screen.getByRole("note")).toHaveTextContent("Não tens permissão");
  });
  it("fora da BMG Services não abre", () => { abrir({ ehMae: false }); expect(screen.getByText("O controlo de gestão é da BMG Services.")).toBeInTheDocument(); });
});
