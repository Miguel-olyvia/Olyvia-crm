// P4: o separador «Licenças» do ecrã de Ativos (?aba=licencas, fora dos três grupos). O ecrã abre com ativos.view OU ativos.licencas.view e cada separador só
// aparece a quem o pode ver: quem só tem licenças não vê os ativos (nem a lista, nem os totais, nem «Registar ativo»); quem só tem ativos não vê as licenças.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// P3b: os campos por tipo (definições lidas na base) não fazem parte deste teste: a leitura vem «ainda não disponível» e o painel e o detalhe ficam como antes.
vi.mock("@/hooks/ativos/useCamposTipo", () => ({
  CHAVE_CAMPOS: "ativos-campos",
  useCamposTipo: () => ({ estado: "indisponivel", dados: null, mensagem: null, refazer: () => {} }),
}));
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { AtivosLidos } from "@/components/ativos/lib/tipos";

const m = vi.hoisted(() => ({ permissoes: [] as string[], dados: null as unknown, usoAtivos: vi.fn(), painel: vi.fn() }));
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
vi.mock("@/components/ativos/LicencasPainel", () => ({ LicencasPainel: (p: unknown) => { m.painel(p); return <div data-testid="painel-licencas" />; } }));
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
  m.painel.mockClear();
});
afterEach(cleanup);

describe("Ativos: o separador Licenças", () => {
  it("com ativos.view e ativos.licencas.view aparece ao lado de Saídas, e abre o painel das licenças da organização", () => {
    m.permissoes = ["ativos.view", "ativos.licencas.view"];
    ver();
    const separador = screen.getByRole("tab", { name: /Licenças/ });
    expect(separador).toBeInTheDocument();
    expect(screen.queryByTestId("painel-licencas")).not.toBeInTheDocument();
    fireEvent.mouseDown(separador);
    fireEvent.click(separador);
    expect(screen.getByTestId("painel-licencas")).toBeInTheDocument();
    expect(m.painel).toHaveBeenLastCalledWith(expect.objectContaining({ organizationId: "org-1" }));
  });

  it("?aba=licencas abre logo as licenças (a ligação que vem de fora)", () => {
    m.permissoes = ["ativos.view", "ativos.licencas.view"];
    ver("/ativos?aba=licencas");
    expect(screen.getByTestId("painel-licencas")).toBeInTheDocument();
  });

  it("só com ativos.view o separador Licenças não existe", () => {
    m.permissoes = ["ativos.view"];
    ver();
    expect(screen.queryByRole("tab", { name: /Licenças/ })).not.toBeInTheDocument();
  });

  it("só com ativos.licencas.view abre o painel das licenças e nada dos ativos: não lê a lista, não há separadores de grupos nem «Registar ativo»", () => {
    m.permissoes = ["ativos.licencas.view"];
    ver();
    expect(screen.getByTestId("painel-licencas")).toBeInTheDocument();
    expect(m.usoAtivos).toHaveBeenLastCalledWith(expect.objectContaining({ enabled: false }));
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Registar ativo" })).not.toBeInTheDocument();
    expect(screen.queryByText("Serviço")).not.toBeInTheDocument();
  });

  it("sem nenhuma das duas permissões diz que não tem acesso", () => {
    m.permissoes = [];
    ver();
    expect(screen.getByText(/Sem acesso/i)).toBeInTheDocument();
    expect(screen.queryByTestId("painel-licencas")).not.toBeInTheDocument();
  });
});
