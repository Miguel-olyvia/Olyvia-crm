// P5: o separador «Linhas» do ecrã de Ativos (?aba=linhas, fora dos três grupos). O ecrã abre com ativos.view, ativos.licencas.view OU ativos.linhas.view e cada separador só
// aparece a quem o pode ver: quem só tem linhas não vê os ativos (nem a lista, nem os totais, nem «Registar ativo»); quem só tem ativos não vê as linhas; quem tem licenças e
// linhas mas não ativos vê os dois painéis em dois separadores.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// P3b: os campos por tipo (definições lidas na base) não fazem parte deste teste: a leitura vem «ainda não disponível» e o painel e o detalhe ficam como antes.
vi.mock("@/hooks/ativos/useCamposTipo", () => ({
  CHAVE_CAMPOS: "ativos-campos",
  useCamposTipo: () => ({ estado: "indisponivel", dados: null, mensagem: null, refazer: () => {} }),
}));
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { Link, MemoryRouter } from "react-router-dom";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { Ativo, AtivosLidos } from "@/components/ativos/lib/tipos";

const m = vi.hoisted(() => ({ permissoes: [] as string[], dados: null as unknown, usoAtivos: vi.fn(), painelLinhas: vi.fn() }));
vi.mock("@/hooks/useCountries", () => ({ useCountries: () => ({ countries: [], loading: false, error: null }) }));
vi.mock("@/hooks/ativos/useAtivos", () => ({
  useAtivos: (o: unknown) => { m.usoAtivos(o); return { estado: "ok", dados: m.dados, mensagem: null, aAtualizar: false, semOrganizacao: false, refazer: vi.fn() }; },
}));
vi.mock("@/hooks/ativos/useAtivoMutacoes", () => ({ useAtivoMutacoes: () => ({ criar: vi.fn(), alterar: vi.fn(), desativar: vi.fn(), reativar: vi.fn() }) }));
vi.mock("@/hooks/ativos/useAtivoLido", () => ({ useAtivoLido: () => ({ ativo: null, aCarregar: false, falhou: false }) }));
vi.mock("@/hooks/ativos/usePatrimonioOpcoes", () => ({ usePatrimonioOpcoes: () => ({ opcoes: null, aCarregar: false }) }));
vi.mock("@/hooks/ativos/useValorStockArmazem", () => ({ useValorStockArmazem: () => ({ valor: null, aCarregar: false, falhou: false }) }));
vi.mock("@/hooks/ativos/useRequisicoesMaquina", () => ({
  CHAVE_REQUISICOES_MAQUINA: "ativos-requisicoes",
  useRequisicoesMaquina: () => ({ requisicoes: [], aCarregar: false, indisponivel: false, truncado: false }),
}));
vi.mock("@/hooks/ativos/useMaquinasOpcoes", () => ({
  useMaquinasOpcoes: () => ({ opcoes: { armazens: [], pessoas: [], obras: [], checklistItens: [] }, aCarregar: false, erro: null }),
}));
vi.mock("@/hooks/ativos/useMaquinaMutacoes", () => ({ useMaquinaMutacoes: () => ({ definirArmazemCasa: vi.fn(), requisitar: vi.fn(), registarRegresso: vi.fn() }) }));
vi.mock("@/hooks/ativos/useAtivosPorDevolver", () => ({
  useAtivosPorDevolver: () => ({ estado: "recusado", dados: null, mensagem: null, aAtualizar: false, refazer: vi.fn() }),
}));
// P8: os alertas do património (a faixa) não são o assunto deste teste: sem alertas.
vi.mock("@/hooks/ativos/usePatrimonioAlertas", () => ({ CHAVE_ALERTAS_PATRIMONIO: "ativos-alertas", usePatrimonioAlertas: () => ({ alertas: [], aCarregar: false }) }));
vi.mock("@/hooks/ativos/useAtivosOpcoes", () => ({
  useAtivosOpcoes: () => ({ opcoes: { equipamentos: [], centrosCusto: [], armazens: [], podeVerArmazens: false }, erro: null, aCarregar: false }),
}));
vi.mock("@/components/ativos/LicencasPainel", () => ({ LicencasPainel: () => <div data-testid="painel-licencas" /> }));
vi.mock("@/components/ativos/LinhasPainel", () => ({ LinhasPainel: (p: unknown) => { m.painelLinhas(p); return <div data-testid="painel-linhas" />; } }));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({ hasPermission: (p: string) => m.permissoes.includes(p), hasAnyPermission: (p: string[]) => p.some((x) => m.permissoes.includes(x)), loading: false }),
}));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "org-1" }, isLoading: false }) }));

import Ativos from "./Ativos";

const VAZIO: AtivosLidos = { servico: [], estrutura: [], pessoa: [], rhOculto: false, podeVerArmazens: true, podeVerCustos: true, centrosCusto: [], truncado: false };

function ver(rota = "/ativos") {
  return render(
    <LanguageProvider>
      <MemoryRouter initialEntries={[rota]}><Ativos /></MemoryRouter>
    </LanguageProvider>,
  );
}

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  m.dados = VAZIO;
  m.usoAtivos.mockClear();
  m.painelLinhas.mockClear();
});
afterEach(cleanup);

describe("Ativos: o separador Linhas", () => {
  it("com ativos.view e ativos.linhas.view aparece ao lado de Saídas, e abre o painel das linhas da organização", () => {
    m.permissoes = ["ativos.view", "ativos.linhas.view"];
    ver();
    const separador = screen.getByRole("tab", { name: /Linhas/ });
    expect(separador).toBeInTheDocument();
    expect(screen.queryByTestId("painel-linhas")).not.toBeInTheDocument();
    fireEvent.mouseDown(separador);
    fireEvent.click(separador);
    expect(screen.getByTestId("painel-linhas")).toBeInTheDocument();
    expect(m.painelLinhas).toHaveBeenLastCalledWith(expect.objectContaining({ organizationId: "org-1" }));
  });

  it("?aba=linhas abre logo as linhas (a ligação do telemóvel)", () => {
    m.permissoes = ["ativos.view", "ativos.linhas.view"];
    ver("/ativos?aba=linhas");
    expect(screen.getByTestId("painel-linhas")).toBeInTheDocument();
  });

  it("só com ativos.view o separador Linhas não existe", () => {
    m.permissoes = ["ativos.view"];
    ver();
    expect(screen.queryByRole("tab", { name: /Linhas/ })).not.toBeInTheDocument();
  });

  it("só com ativos.linhas.view abre o painel das linhas e nada dos ativos: não lê a lista, não há separadores nem «Registar ativo»", () => {
    m.permissoes = ["ativos.linhas.view"];
    ver();
    expect(screen.getByTestId("painel-linhas")).toBeInTheDocument();
    expect(m.usoAtivos).toHaveBeenLastCalledWith(expect.objectContaining({ enabled: false }));
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Registar ativo" })).not.toBeInTheDocument();
    expect(screen.queryByText("Serviço")).not.toBeInTheDocument();
    expect(screen.queryByText(/Sem acesso/i)).not.toBeInTheDocument();
  });

  it("com licenças e linhas mas sem ativos.view são dois separadores (Licenças e Linhas), e nada dos ativos", () => {
    m.permissoes = ["ativos.licencas.view", "ativos.linhas.view"];
    ver();
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([expect.stringContaining("Licenças"), expect.stringContaining("Linhas")]);
    expect(screen.getByTestId("painel-licencas")).toBeInTheDocument();
    const linhas = screen.getByRole("tab", { name: /Linhas/ });
    fireEvent.mouseDown(linhas);
    fireEvent.click(linhas);
    expect(screen.getByTestId("painel-linhas")).toBeInTheDocument();
    expect(m.usoAtivos).toHaveBeenLastCalledWith(expect.objectContaining({ enabled: false }));
  });

  it("?aba=linhas abre logo as linhas também para quem não tem ativos.view mas tem as duas permissões do património", () => {
    m.permissoes = ["ativos.licencas.view", "ativos.linhas.view"];
    ver("/ativos?aba=linhas");
    expect(screen.getByTestId("painel-linhas")).toBeInTheDocument();
  });

  it("sem nenhuma das três permissões diz que não tem acesso", () => {
    m.permissoes = [];
    ver();
    expect(screen.getByText(/Sem acesso/i)).toBeInTheDocument();
    expect(screen.queryByTestId("painel-linhas")).not.toBeInTheDocument();
  });
});

// A ligação «Ver as linhas» do detalhe de um telemóvel navega para /ativos?aba=linhas COM o ecrã já montado: o separador tem de mudar e o detalhe tem de fechar.
const TELEMOVEL: Ativo = {
  id: "t1", grupo: "pessoa", tipo: "telemovel", nome: "Telemóvel 1", codigo: null, numSerie: null, catEquipamentoId: null,
  dataCompra: "2026-01-15", valorCompra: 500, valorResidual: 0, vidaMeses: 24, manutencaoAno: 0, centroCustoId: null,
  localizacao: null, notas: null, estado: "ativo", desativadoEm: null, desativadoMotivo: null, desativadoNota: null,
  catEquipamento: null, atribuicao: null, ligado: false, forma: "comprado", rendaMensal: null, inicioAluguer: null, fimAluguer: null, vidaOrigem: null, armazem: null, armazemLigado: false, ocupacoes: [],
};

function verComLigacao(rota = "/ativos") {
  return render(
    <LanguageProvider>
      <MemoryRouter initialEntries={[rota]}>
        <Link to="/ativos?aba=linhas">Ver as linhas</Link>
        <Ativos />
      </MemoryRouter>
    </LanguageProvider>,
  );
}

describe("Ativos: a ligação para ?aba=linhas com o ecrã já montado", () => {
  beforeEach(() => {
    m.permissoes = ["ativos.view", "ativos.linhas.view"];
    m.dados = { ...VAZIO, pessoa: [TELEMOVEL] };
  });

  it("muda para o separador Linhas e fecha o detalhe do telemóvel que estava aberto", async () => {
    verComLigacao();
    expect(screen.queryByTestId("painel-linhas")).not.toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("tab", { name: /Pessoas/ }));
    fireEvent.click(screen.getByRole("tab", { name: /Pessoas/ }));
    fireEvent.click(screen.getByRole("button", { name: "Ver detalhe de Telemóvel 1" }));
    expect(await screen.findByRole("dialog", { name: "Telemóvel 1" })).toBeInTheDocument();

    fireEvent.click(screen.getByText("Ver as linhas"));

    expect(await screen.findByTestId("painel-linhas")).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Telemóvel 1" })).not.toBeInTheDocument());
    expect(screen.getByRole("tab", { name: /Linhas/ })).toHaveAttribute("aria-selected", "true");
  });

  it("volta a funcionar depois de o separador ter mudado por clique (o endereço já era o mesmo)", async () => {
    verComLigacao("/ativos?aba=linhas");
    expect(screen.getByTestId("painel-linhas")).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole("tab", { name: /Serviço/ }));
    fireEvent.click(screen.getByRole("tab", { name: /Serviço/ }));
    expect(screen.queryByTestId("painel-linhas")).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("Ver as linhas"));

    expect(await screen.findByTestId("painel-linhas")).toBeInTheDocument();
  });
});
