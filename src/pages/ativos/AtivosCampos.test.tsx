// P3b: o separador «Campos» do ecrã de Ativos (?aba=campos, fora dos três grupos), só para quem tem ativos.campos.config (o cliente esconde; a base recusa com 42501), e os
// filtros por característica da lista: um seletor por cada definição de lista ou sim/não dos tipos presentes, que filtra e o resumo conta.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { DefCampo } from "@/components/ativos/lib/camposTipo";
import type { Ativo, AtivosLidos } from "@/components/ativos/lib/tipos";

const m = vi.hoisted(() => ({ permissoes: [] as string[], dados: null as unknown, defs: [] as unknown[] }));
vi.mock("@/hooks/ativos/useCamposTipo", () => ({
  CHAVE_CAMPOS: "ativos-campos",
  useCamposTipo: () => ({ estado: "ok", dados: { defs: m.defs, subtipos: [], fixos: {}, podeConfigurar: true }, mensagem: null, refazer: () => {} }),
}));
vi.mock("@/hooks/useCountries", () => ({ useCountries: () => ({ countries: [], loading: false, error: null }) }));
vi.mock("@/hooks/ativos/useAtivos", () => ({
  useAtivos: () => ({ estado: "ok", dados: m.dados, mensagem: null, aAtualizar: false, semOrganizacao: false, refazer: vi.fn() }),
}));
vi.mock("@/hooks/ativos/useAtivoMutacoes", () => ({
  useAtivoMutacoes: () => ({ criar: vi.fn(), alterar: vi.fn(), desativar: vi.fn(), reativar: vi.fn(), definirSituacao: vi.fn() }),
}));
vi.mock("@/hooks/ativos/useAtivoLido", () => ({ useAtivoLido: () => ({ ativo: null, aCarregar: false, falhou: false }) }));
vi.mock("@/hooks/ativos/usePatrimonioOpcoes", () => ({ usePatrimonioOpcoes: () => ({ opcoes: null, aCarregar: false, falhou: false }) }));
vi.mock("@/hooks/ativos/useValorStockArmazem", () => ({ useValorStockArmazem: () => ({ valor: null, aCarregar: false, falhou: false }) }));
vi.mock("@/hooks/ativos/useRequisicoesMaquina", () => ({
  CHAVE_REQUISICOES_MAQUINA: "ativos-requisicoes",
  useRequisicoesMaquina: () => ({ requisicoes: [], aCarregar: false, indisponivel: false, truncado: false }),
}));
vi.mock("@/hooks/ativos/useMaquinasOpcoes", () => ({ useMaquinasOpcoes: () => ({ opcoes: null, aCarregar: false, erro: null }) }));
vi.mock("@/hooks/ativos/useMaquinaMutacoes", () => ({ useMaquinaMutacoes: () => ({ definirArmazemCasa: vi.fn(), requisitar: vi.fn(), registarRegresso: vi.fn() }) }));
vi.mock("@/hooks/ativos/useAtivosPorDevolver", () => ({
  useAtivosPorDevolver: () => ({ estado: "recusado", dados: null, mensagem: null, aAtualizar: false, refazer: vi.fn() }),
}));
// P8: os alertas do património (a faixa) não são o assunto deste teste: sem alertas.
vi.mock("@/hooks/ativos/usePatrimonioAlertas", () => ({ CHAVE_ALERTAS_PATRIMONIO: "ativos-alertas", usePatrimonioAlertas: () => ({ alertas: [], aCarregar: false }) }));
vi.mock("@/hooks/ativos/useAtivosOpcoes", () => ({
  useAtivosOpcoes: () => ({ opcoes: { equipamentos: [], centrosCusto: [], armazens: [], podeVerArmazens: false }, erro: null, aCarregar: false }),
}));
vi.mock("@/components/ativos/CamposConfigPainel", () => ({ CamposConfigPainel: () => <div data-testid="painel-campos" /> }));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({ hasPermission: (p: string) => m.permissoes.includes(p), hasAnyPermission: (p: string[]) => p.some((x) => m.permissoes.includes(x)), loading: false }),
}));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "org-1" }, isLoading: false }) }));

import Ativos from "./Ativos";

const BASE: Ativo = {
  id: "x", grupo: "pessoa", tipo: "portatil", nome: "Portátil", codigo: null, numSerie: null, catEquipamentoId: null, dataCompra: "2026-01-15", valorCompra: 1200, valorResidual: 0,
  vidaMeses: 12, manutencaoAno: 0, centroCustoId: null, localizacao: null, notas: null, estado: "ativo", desativadoEm: null, desativadoMotivo: null, desativadoNota: null,
  catEquipamento: null, atribuicao: null, ligado: false, forma: "comprado", rendaMensal: null, inicioAluguer: null, fimAluguer: null, vidaOrigem: null, armazem: null,
  armazemLigado: false, ocupacoes: [],
};
const ativo = (p: Partial<Ativo>): Ativo => ({ ...BASE, ...p });
const DADOS: AtivosLidos = {
  servico: [ativo({ id: "m1", grupo: "servico", tipo: null, nome: "Serra de bancada" })],
  estrutura: [ativo({ id: "e1", grupo: "estrutura", tipo: "eletronica", nome: "Impressora da sala" })],
  pessoa: [
    ativo({ id: "p1", nome: "Portátil da Ana", camposTipo: { teclado: "pt", carregador: true, processador: "Ryzen 7" } }),
    ativo({ id: "p2", nome: "Portátil do Rui", camposTipo: { teclado: "us", carregador: false } }),
    ativo({ id: "p3", nome: "Portátil sem ficha" }),
  ],
  rhOculto: false, podeVerArmazens: true, podeVerCustos: true, centrosCusto: [], truncado: false,
};

const def = (p: Partial<DefCampo> & Pick<DefCampo, "chave" | "tipoDado">): DefCampo => ({
  id: `id-${p.chave}`, grupo: "pessoa", tipo: "portatil", subtipoId: null, rotuloPt: p.chave, rotuloEn: null, ajudaPt: null, ajudaEn: null, opcoes: null, textoMax: null,
  minimo: null, maximo: null, casas: null, formato: null, unidade: null, obrigatorio: false, ordem: 10, ativo: true, nAtivos: null, nPorOpcao: {}, ...p,
});
const DEFS = [
  def({ chave: "teclado", tipoDado: "lista", rotuloPt: "Teclado", opcoes: [{ chave: "pt", rotuloPt: "Português", rotuloEn: null, ativa: true }, { chave: "us", rotuloPt: "Americano", rotuloEn: null, ativa: true }] }),
  def({ chave: "carregador", tipoDado: "sim_nao", rotuloPt: "Carregador", ordem: 20 }),
  def({ chave: "processador", tipoDado: "texto", rotuloPt: "Processador", ordem: 30 }),
  def({ chave: "antiga", tipoDado: "lista", rotuloPt: "Antiga", ativo: false, opcoes: [{ chave: "a", rotuloPt: "A", rotuloEn: null, ativa: true }] }),
];

function ver(rota = "/ativos") {
  return render(<LanguageProvider><MemoryRouter initialEntries={[rota]}><Ativos /></MemoryRouter></LanguageProvider>);
}
const abrirAba = (nome: RegExp) => {
  const aba = screen.getByRole("tab", { name: nome });
  fireEvent.mouseDown(aba);
  fireEvent.click(aba);
};
const abrirPessoas = () => abrirAba(/^Pessoas/);
const linha = (nome: string) => screen.queryByRole("button", { name: `Ver detalhe de ${nome}` });

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  m.permissoes = ["ativos.view", "ativos.edit"];
  m.dados = DADOS;
  m.defs = DEFS;
});
afterEach(cleanup);

describe("Ativos: o separador Campos", () => {
  it("com ativos.campos.config aparece ao lado dos outros e abre o painel de configuração", () => {
    m.permissoes = ["ativos.view", "ativos.campos.config"];
    ver();
    const separador = screen.getByRole("tab", { name: /^Campos/ });
    expect(screen.queryByTestId("painel-campos")).not.toBeInTheDocument();
    fireEvent.mouseDown(separador);
    fireEvent.click(separador);
    expect(screen.getByTestId("painel-campos")).toBeInTheDocument();
  });

  it("?aba=campos abre logo a configuração, a quem a pode ver", () => {
    m.permissoes = ["ativos.view", "ativos.campos.config"];
    ver("/ativos?aba=campos");
    expect(screen.getByTestId("painel-campos")).toBeInTheDocument();
  });

  it("sem ativos.campos.config o separador não existe, nem com ?aba=campos", () => {
    m.permissoes = ["ativos.view", "ativos.edit"];
    ver("/ativos?aba=campos");
    expect(screen.queryByRole("tab", { name: /^Campos/ })).not.toBeInTheDocument();
    expect(screen.queryByTestId("painel-campos")).not.toBeInTheDocument();
  });
});

describe("Ativos: os filtros por característica", () => {
  it("só aparecem as definições ativas de lista ou sim/não dos tipos presentes (não as de texto nem as desativadas)", () => {
    ver();
    abrirPessoas();
    fireEvent.click(screen.getByRole("button", { name: /^Características/ }));
    expect(screen.getByLabelText("Teclado")).toBeInTheDocument();
    expect(screen.getByLabelText("Carregador")).toBeInTheDocument();
    expect(screen.queryByLabelText("Processador")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Antiga")).not.toBeInTheDocument();
  });

  it("filtrar por uma opção deixa só os ativos com ela, o contador do filtro sobe e limpar volta a mostrar todos", () => {
    ver();
    abrirPessoas();
    fireEvent.click(screen.getByRole("button", { name: /^Características/ }));
    fireEvent.change(screen.getByLabelText("Teclado"), { target: { value: "us" } });
    expect(linha("Portátil do Rui")).toBeInTheDocument();
    expect(linha("Portátil da Ana")).not.toBeInTheDocument();
    expect(linha("Portátil sem ficha")).not.toBeInTheDocument();
    expect(screen.getByTestId("ativos-resumo")).toHaveTextContent("1 de 3");
    fireEvent.change(screen.getByLabelText("Carregador"), { target: { value: "sim" } });
    expect(linha("Portátil do Rui")).not.toBeInTheDocument();
    // A lista ficou vazia: o botão «Limpar as características» está na barra dos filtros (o primeiro) e também no estado vazio.
    expect(screen.getAllByRole("button", { name: "Limpar as características" })).toHaveLength(2);
    fireEvent.click(screen.getAllByRole("button", { name: "Limpar as características" })[0]);
    expect(linha("Portátil da Ana")).toBeInTheDocument();
    expect(linha("Portátil do Rui")).toBeInTheDocument();
    expect(linha("Portátil sem ficha")).toBeInTheDocument();
  });

  it("a pesquisa procura nos valores de texto dos campos", () => {
    ver();
    abrirPessoas();
    fireEvent.change(screen.getByLabelText("Procurar"), { target: { value: "ryzen" } });
    expect(linha("Portátil da Ana")).toBeInTheDocument();
    expect(linha("Portátil do Rui")).not.toBeInTheDocument();
  });

  it("sem definições (base antiga ou sem acesso) não há filtros nem erro", () => {
    m.defs = [];
    ver();
    abrirPessoas();
    expect(screen.queryByRole("button", { name: /^Características/ })).not.toBeInTheDocument();
    expect(linha("Portátil da Ana")).toBeInTheDocument();
  });
});

describe("Ativos: os filtros por característica valem só no separador onde foram escolhidos", () => {
  it("o Teclado escolhido em Pessoas não esvazia Estrutura nem Máquinas, e ao voltar a Pessoas o filtro continua", () => {
    ver();
    abrirPessoas();
    fireEvent.click(screen.getByRole("button", { name: /^Características/ }));
    fireEvent.change(screen.getByLabelText("Teclado"), { target: { value: "us" } });
    expect(linha("Portátil do Rui")).toBeInTheDocument();
    expect(linha("Portátil da Ana")).not.toBeInTheDocument();

    abrirAba(/^Estrutura/);
    expect(linha("Impressora da sala")).toBeInTheDocument();
    expect(screen.getByTestId("ativos-resumo")).toHaveTextContent("1 de 1");
    expect(screen.queryByRole("button", { name: /^Características/ })).not.toBeInTheDocument();

    abrirAba(/^Serviço/);
    expect(linha("Serra de bancada")).toBeInTheDocument();
    expect(screen.getByTestId("ativos-resumo")).toHaveTextContent("1 de 1");

    abrirPessoas();
    expect(linha("Portátil do Rui")).toBeInTheDocument();
    expect(linha("Portátil da Ana")).not.toBeInTheDocument();
    expect(screen.getByTestId("ativos-resumo")).toHaveTextContent("1 de 3");
  });

  it("quando só os filtros por característica esvaziam a lista, o texto é próprio e há um botão que os limpa", () => {
    ver();
    abrirPessoas();
    fireEvent.click(screen.getByRole("button", { name: /^Características/ }));
    fireEvent.change(screen.getByLabelText("Teclado"), { target: { value: "us" } });
    fireEvent.change(screen.getByLabelText("Carregador"), { target: { value: "sim" } });
    expect(screen.getByText("Nenhum ativo tem estas características.")).toBeInTheDocument();
    expect(screen.queryByText(/Nenhum ativo tem esta marca/)).not.toBeInTheDocument();
    expect(screen.getByTestId("ativos-resumo")).toHaveTextContent("0 de 3");
    // O botão «Limpar as características» existe na barra dos filtros e também no estado vazio: o do estado vazio é o último.
    const botoes = screen.getAllByRole("button", { name: "Limpar as características" });
    expect(botoes).toHaveLength(2);
    fireEvent.click(botoes[botoes.length - 1]);
    expect(linha("Portátil da Ana")).toBeInTheDocument();
    expect(linha("Portátil do Rui")).toBeInTheDocument();
    expect(screen.queryByText("Nenhum ativo tem estas características.")).not.toBeInTheDocument();
  });
});
