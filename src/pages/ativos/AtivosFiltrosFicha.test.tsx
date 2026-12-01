// P3: os filtros da ficha no ecrã «Ativos»: marca, modelo, fornecedor e garantia a terminar. Só aparecem quando há o que filtrar; filtram e o resumo
// conta; sem resultados dizem-no (a mensagem da ficha, não a da pesquisa) e um botão limpa-os todos; o do fornecedor só existe se a lista de
// fornecedores veio (sem permissão para os ver, vem vazia). A leitura e as escritas são simuladas.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// P3b: os campos por tipo (definições lidas na base) não fazem parte deste teste: a leitura vem «ainda não disponível» e o painel e o detalhe ficam como antes.
vi.mock("@/hooks/ativos/useCamposTipo", () => ({
  CHAVE_CAMPOS: "ativos-campos",
  useCamposTipo: () => ({ estado: "indisponivel", dados: null, mensagem: null, refazer: () => {} }),
}));
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { Ativo, AtivosLidos, OpcoesPatrimonio } from "@/components/ativos/lib/tipos";

const m = vi.hoisted(() => ({ permissoes: [] as string[], dados: null as unknown, patrimonio: null as unknown }));
vi.mock("@/hooks/useCountries", () => ({ useCountries: () => ({ countries: [], loading: false, error: null }) }));
vi.mock("@/hooks/ativos/useAtivos", () => ({
  useAtivos: () => ({ estado: "ok", dados: m.dados, mensagem: null, aAtualizar: false, semOrganizacao: false, refazer: vi.fn() }),
}));
vi.mock("@/hooks/ativos/useAtivoMutacoes", () => ({
  useAtivoMutacoes: () => ({ criar: vi.fn(), alterar: vi.fn(), desativar: vi.fn(), reativar: vi.fn(), definirSituacao: vi.fn() }),
}));
vi.mock("@/hooks/ativos/useAtivoLido", () => ({ useAtivoLido: () => ({ ativo: null, aCarregar: false, falhou: false }) }));
vi.mock("@/hooks/ativos/usePatrimonioOpcoes", () => ({ usePatrimonioOpcoes: () => m.patrimonio }));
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
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({ hasPermission: (p: string) => m.permissoes.includes(p), hasAnyPermission: (p: string[]) => p.some((x) => m.permissoes.includes(x)), loading: false }),
}));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "org-1" }, isLoading: false }) }));

import Ativos from "./Ativos";

const BASE: Ativo = {
  id: "x", grupo: "estrutura", tipo: "mobiliario", nome: "Mesa", codigo: null, numSerie: null, catEquipamentoId: null,
  dataCompra: "2026-01-15", valorCompra: 1200, valorResidual: 0, vidaMeses: 12, manutencaoAno: 0, centroCustoId: null,
  localizacao: "Armazém", notas: null, estado: "ativo", desativadoEm: null, desativadoMotivo: null, desativadoNota: null,
  catEquipamento: null, atribuicao: null, ligado: false, forma: "comprado", rendaMensal: null, inicioAluguer: null, fimAluguer: null, vidaOrigem: null, armazem: null, armazemLigado: false, ocupacoes: [],
};
const ativo = (p: Partial<Ativo>): Ativo => ({ ...BASE, ...p });

const COM_FICHA: AtivosLidos = {
  servico: [],
  estrutura: [
    ativo({ id: "e1", nome: "Mesa grande", marca: "Dell", modelo: "Latitude", fornecedorId: "f1", garantiaAte: "2026-07-01" }),
    ativo({ id: "e2", nome: "Cadeira", marca: "HP", modelo: "ProBook", fornecedorId: "f2", garantiaAte: "2028-01-01" }),
    ativo({ id: "e3", nome: "Estante" }),
  ],
  pessoa: [],
  rhOculto: false, podeVerArmazens: true, podeVerCustos: true, centrosCusto: [], truncado: false,
};
const SEM_FICHA: AtivosLidos = { ...COM_FICHA, estrutura: COM_FICHA.estrutura.map((a) => ({ ...BASE, id: a.id, nome: a.nome })) };

const FORNECEDORES: OpcoesPatrimonio = {
  fornecedores: [{ id: "f1", nome: "Ferragens Silva" }, { id: "f2", nome: "Informática Sul" }], marcas: [], modelos: [], valorCorteKit: 100, podeVerFornecedores: true,
};

function ver() {
  return render(
    <LanguageProvider>
      <MemoryRouter initialEntries={["/ativos"]}><Ativos /></MemoryRouter>
    </LanguageProvider>,
  );
}
const abrirEstrutura = () => {
  const aba = screen.getByRole("tab", { name: /^Estrutura/ });
  fireEvent.mouseDown(aba);
  fireEvent.click(aba);
};
const botaoDe = (nome: string) => screen.getByRole("button", { name: `Ver detalhe de ${nome}` });
const semLinha = (nome: string) => expect(screen.queryByRole("button", { name: `Ver detalhe de ${nome}` })).not.toBeInTheDocument();
const escolher = (rotulo: string, valor: string) => fireEvent.change(screen.getByLabelText(rotulo), { target: { value: valor } });
const valorDe = (rotulo: string) => (screen.getByLabelText(rotulo) as HTMLSelectElement).value;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-06-15T12:00:00"));
  window.localStorage.setItem("language", "pt");
  m.permissoes = ["ativos.view", "ativos.edit"];
  m.dados = COM_FICHA;
  m.patrimonio = { opcoes: FORNECEDORES, aCarregar: false, falhou: false };
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("Ativos: os filtros da ficha", () => {
  it("só aparecem quando há alguma marca, modelo, fornecedor ou garantia preenchidos", () => {
    ver();
    abrirEstrutura();
    for (const r of ["Marca", "Modelo", "Fornecedor", "Garantia"]) expect(screen.getByLabelText(r), r).toBeInTheDocument();
    cleanup();
    m.dados = SEM_FICHA;
    ver();
    abrirEstrutura();
    for (const r of ["Marca", "Modelo", "Fornecedor", "Garantia"]) expect(screen.queryByLabelText(r), r).not.toBeInTheDocument();
  });

  it("a marca filtra, sem repetir as opções, e o resumo conta", () => {
    ver();
    abrirEstrutura();
    const opcoes = Array.from((screen.getByLabelText("Marca") as HTMLSelectElement).options).map((o) => o.textContent);
    expect(opcoes).toEqual(["Todas as marcas", "Dell", "HP"]);
    escolher("Marca", "Dell");
    expect(botaoDe("Mesa grande")).toBeInTheDocument();
    semLinha("Cadeira");
    semLinha("Estante");
    expect(screen.getByTestId("ativos-resumo")).toHaveTextContent("1 de 3");
  });

  it("a garantia a terminar em 30 dias deixa só o que termina até lá", () => {
    ver();
    abrirEstrutura();
    escolher("Garantia", "30");
    expect(botaoDe("Mesa grande")).toBeInTheDocument();
    semLinha("Cadeira");
    semLinha("Estante");
  });

  it("o fornecedor filtra pelo nome que a base deu", () => {
    ver();
    abrirEstrutura();
    escolher("Fornecedor", "f2");
    expect(botaoDe("Cadeira")).toBeInTheDocument();
    semLinha("Mesa grande");
  });

  it("sem a lista de fornecedores (vazia, por falta de permissão) o filtro do fornecedor não existe, e os outros continuam", () => {
    m.patrimonio = { opcoes: { ...FORNECEDORES, fornecedores: [], podeVerFornecedores: false }, aCarregar: false, falhou: false };
    ver();
    abrirEstrutura();
    expect(screen.queryByLabelText("Fornecedor")).not.toBeInTheDocument();
    expect(screen.getByLabelText("Marca")).toBeInTheDocument();
  });

  it("sem resultados diz-o com a mensagem da ficha (não a da pesquisa) e o botão limpa todos os filtros da ficha", () => {
    ver();
    abrirEstrutura();
    escolher("Marca", "HP");
    escolher("Garantia", "30");
    expect(screen.getByText("Nenhum ativo tem esta marca, modelo, fornecedor ou garantia.")).toBeInTheDocument();
    expect(screen.queryByText("Nenhum ativo corresponde à pesquisa.")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Mostrar todos os campos da ficha" }));
    expect(valorDe("Marca")).toBe("");
    expect(valorDe("Garantia")).toBe("");
    expect(botaoDe("Mesa grande")).toBeInTheDocument();
    expect(botaoDe("Cadeira")).toBeInTheDocument();
    expect(botaoDe("Estante")).toBeInTheDocument();
    expect(screen.queryByText("Nenhum ativo tem esta marca, modelo, fornecedor ou garantia.")).not.toBeInTheDocument();
    expect(screen.getByTestId("ativos-resumo")).toHaveTextContent("3 de 3");
  });

  it("com pesquisa e filtro sem resultados, a mensagem é a da pesquisa e o botão da ficha continua à mão", () => {
    ver();
    abrirEstrutura();
    escolher("Marca", "HP");
    fireEvent.change(screen.getByLabelText("Procurar"), { target: { value: "mesa" } });
    expect(screen.getByText("Nenhum ativo corresponde à pesquisa.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mostrar todos os campos da ficha" })).toBeInTheDocument();
  });
});
