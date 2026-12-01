// P7: o separador «Viaturas» do ecrã de Ativos (?aba=viaturas, fora dos três grupos). Aparece a quem vê os ativos E tem fleet.view (as viaturas continuam na Frota; a base é que decide
// o que cada um vê), abre o painel das viaturas da organização, e ?aba=viaturas abre-o logo. Sem fleet.view o separador não existe e o painel nem é montado.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// P3b: os campos por tipo (definições lidas na base) não fazem parte deste teste: a leitura vem «ainda não disponível» e o painel e o detalhe ficam como antes.
vi.mock("@/hooks/ativos/useCamposTipo", () => ({
  CHAVE_CAMPOS: "ativos-campos",
  useCamposTipo: () => ({ estado: "indisponivel", dados: null, mensagem: null, refazer: () => {} }),
}));
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { AtivosLidos } from "@/components/ativos/lib/tipos";

const m = vi.hoisted(() => ({ permissoes: [] as string[], dados: null as unknown, painelViaturas: vi.fn() }));
vi.mock("@/hooks/useCountries", () => ({ useCountries: () => ({ countries: [], loading: false, error: null }) }));
vi.mock("@/hooks/ativos/useAtivos", () => ({
  useAtivos: () => ({ estado: "ok", dados: m.dados, mensagem: null, aAtualizar: false, semOrganizacao: false, refazer: vi.fn() }),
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
vi.mock("@/components/ativos/LinhasPainel", () => ({ LinhasPainel: () => <div data-testid="painel-linhas" /> }));
vi.mock("@/components/ativos/ViaturasPainel", () => ({ ViaturasPainel: (p: unknown) => { m.painelViaturas(p); return <div data-testid="painel-viaturas" />; } }));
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
  m.painelViaturas.mockClear();
});
afterEach(cleanup);

describe("Ativos: o separador Viaturas", () => {
  it("com ativos.view e fleet.view aparece ao lado de Saídas, e abre o painel das viaturas da organização", () => {
    m.permissoes = ["ativos.view", "fleet.view"];
    ver();
    const separador = screen.getByRole("tab", { name: /Viaturas/ });
    expect(separador).toBeInTheDocument();
    expect(screen.queryByTestId("painel-viaturas")).not.toBeInTheDocument();
    fireEvent.mouseDown(separador);
    fireEvent.click(separador);
    expect(screen.getByTestId("painel-viaturas")).toBeInTheDocument();
    expect(m.painelViaturas).toHaveBeenLastCalledWith(expect.objectContaining({ organizationId: "org-1" }));
  });

  it("?aba=viaturas abre logo as viaturas", () => {
    m.permissoes = ["ativos.view", "fleet.view"];
    ver("/ativos?aba=viaturas");
    expect(screen.getByTestId("painel-viaturas")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Viaturas/ })).toHaveAttribute("aria-selected", "true");
  });

  it("sem fleet.view o separador não existe, e ?aba=viaturas não abre o painel (cai nos ativos)", () => {
    m.permissoes = ["ativos.view"];
    ver("/ativos?aba=viaturas");
    expect(screen.queryByRole("tab", { name: /Viaturas/ })).not.toBeInTheDocument();
    expect(screen.queryByTestId("painel-viaturas")).not.toBeInTheDocument();
    expect(m.painelViaturas).not.toHaveBeenCalled();
  });

  it("o separador diz o que é (contrato, código e empresa utilizadora) e não é um grupo de ativos: não leva contagem", () => {
    m.permissoes = ["ativos.view", "ativos.edit", "fleet.view"];
    ver();
    const separador = screen.getByRole("tab", { name: /Viaturas/ });
    expect(separador.textContent).toMatch(/Contrato, código e empresa utilizadora/);
    expect(within(separador).queryByText(/^\d+$/)).not.toBeInTheDocument();
  });

  it("os outros separadores continuam: Serviço, Estrutura, Pessoas, Saídas e, no fim, Viaturas", () => {
    m.permissoes = ["ativos.view", "fleet.view"];
    ver();
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
      expect.stringContaining("Serviço"), expect.stringContaining("Estrutura"), expect.stringContaining("Pessoas"), expect.stringContaining("Saídas"), expect.stringContaining("Viaturas"),
    ]);
  });

  it("só com fleet.view (sem nenhuma permissão dos ativos) não abre o ecrã: continua «Sem acesso»", () => {
    m.permissoes = ["fleet.view"];
    ver();
    expect(screen.getByText(/Sem acesso/i)).toBeInTheDocument();
    expect(screen.queryByTestId("painel-viaturas")).not.toBeInTheDocument();
  });
});
