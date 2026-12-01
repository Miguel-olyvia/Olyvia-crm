// P8: os alertas do património no ecrã de Ativos. A faixa aparece por baixo do título quando a base devolve alertas; um alerta de licença ou de viatura leva ao separador (quando o
// separador existe), um alerta de ativo abre o detalhe do ativo, e a ligação `?ativo=<id>` (a que vem do sino) abre o detalhe logo. Quem só tem licenças vê os alertas como texto.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// P3b: os campos por tipo não fazem parte deste teste.
vi.mock("@/hooks/ativos/useCamposTipo", () => ({
  CHAVE_CAMPOS: "ativos-campos",
  useCamposTipo: () => ({ estado: "indisponivel", dados: null, mensagem: null, refazer: () => {} }),
}));
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { ativoDaLinha, type AtivosLidos } from "@/components/ativos/lib/tipos";
import type { AlertaPatrimonio } from "@/components/ativos/lib/alertasPatrimonio";

const m = vi.hoisted(() => ({ permissoes: [] as string[], dados: null as unknown, alertas: [] as unknown[], usoAlertas: vi.fn() }));
vi.mock("@/hooks/useCountries", () => ({ useCountries: () => ({ countries: [], loading: false, error: null }) }));
vi.mock("@/hooks/ativos/useAtivos", () => ({
  useAtivos: () => ({ estado: "ok", dados: m.dados, mensagem: null, aAtualizar: false, semOrganizacao: false, refazer: vi.fn() }),
}));
vi.mock("@/hooks/ativos/usePatrimonioAlertas", () => ({
  CHAVE_ALERTAS_PATRIMONIO: "ativos-alertas",
  usePatrimonioAlertas: (o: unknown) => { m.usoAlertas(o); return { alertas: m.alertas, aCarregar: false }; },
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
vi.mock("@/hooks/ativos/useAtivosOpcoes", () => ({
  useAtivosOpcoes: () => ({ opcoes: { equipamentos: [], centrosCusto: [], armazens: [], podeVerArmazens: false }, erro: null, aCarregar: false }),
}));
vi.mock("@/components/ativos/LicencasPainel", () => ({ LicencasPainel: () => <div data-testid="painel-licencas" /> }));
vi.mock("@/components/ativos/LinhasPainel", () => ({ LinhasPainel: () => <div data-testid="painel-linhas" /> }));
vi.mock("@/components/ativos/ViaturasPainel", () => ({ ViaturasPainel: () => <div data-testid="painel-viaturas" /> }));
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({ hasPermission: (p: string) => m.permissoes.includes(p), hasAnyPermission: (p: string[]) => p.some((x) => m.permissoes.includes(x)), loading: false }),
}));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "org-1" }, isLoading: false }) }));

import Ativos from "./Ativos";

const maquina = ativoDaLinha({ id: "a1", grupo: "servico", tipo: null, nome: "Berbequim Hilti", cat_equipamento_id: "c1", forma_aquisicao: "comprado", data_compra: "2026-01-10", valor_compra: 300, vida_meses: 60 });
const DADOS: AtivosLidos = { servico: maquina ? [maquina] : [], estrutura: [], pessoa: [], rhOculto: false, podeVerArmazens: true, podeVerCustos: true, centrosCusto: [], truncado: false };

const alerta = (extra: Partial<AlertaPatrimonio> = {}): AlertaPatrimonio => ({
  alvoTipo: "licenca", alvoId: "L1", marco: "renovacao_15", referencia: "2026-12-10", dias: 10, n: null, nome: "Microsoft 365", ...extra,
});

const arvore = (rota: string) => (
  <LanguageProvider>
    <MemoryRouter initialEntries={[rota]}><Ativos /></MemoryRouter>
  </LanguageProvider>
);

function ver(rota = "/ativos") {
  return render(arvore(rota));
}

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  m.dados = DADOS;
  m.alertas = [];
  m.usoAlertas.mockClear();
});
afterEach(cleanup);

describe("Ativos: a faixa dos alertas do património", () => {
  it("sem alertas não há faixa", () => {
    m.permissoes = ["ativos.view"];
    ver();
    expect(screen.queryByTestId("faixa-alertas-patrimonio")).not.toBeInTheDocument();
  });

  it("lê os alertas da organização ativa, só depois de as permissões carregarem e a quem vê alguma das três famílias", () => {
    m.permissoes = ["ativos.view"];
    ver();
    expect(m.usoAlertas).toHaveBeenLastCalledWith(expect.objectContaining({ organizationId: "org-1", enabled: true }));
    cleanup();
    m.permissoes = [];
    ver();
    expect(m.usoAlertas).toHaveBeenLastCalledWith(expect.objectContaining({ enabled: false }));
  });

  it("com alertas mostra a faixa por baixo do título", () => {
    m.permissoes = ["ativos.view", "ativos.licencas.view"];
    m.alertas = [alerta()];
    ver();
    const faixa = screen.getByTestId("faixa-alertas-patrimonio");
    expect(within(faixa).getByText(/Microsoft 365/)).toBeInTheDocument();
  });

  it("um alerta de licença abre o separador das licenças", () => {
    m.permissoes = ["ativos.view", "ativos.licencas.view"];
    m.alertas = [alerta()];
    ver();
    fireEvent.click(within(screen.getByTestId("faixa-alertas-patrimonio")).getByRole("button", { name: /Microsoft 365/ }));
    expect(screen.getByTestId("painel-licencas")).toBeInTheDocument();
  });

  it("um alerta de viatura abre o separador das viaturas", () => {
    m.permissoes = ["ativos.view", "fleet.view"];
    m.alertas = [alerta({ alvoTipo: "viatura", alvoId: "V1", marco: "inspecao_30", nome: "AA-11-BB", dias: 8 })];
    ver();
    fireEvent.click(within(screen.getByTestId("faixa-alertas-patrimonio")).getByRole("button", { name: /AA-11-BB/ }));
    expect(screen.getByTestId("painel-viaturas")).toBeInTheDocument();
  });

  it("um alerta de ativo abre o detalhe desse ativo, com o aviso do alerta lá dentro", () => {
    m.permissoes = ["ativos.view"];
    m.alertas = [alerta({ alvoTipo: "ativo", alvoId: "a1", marco: "garantia_30", nome: "Berbequim Hilti", dias: 9 })];
    ver();
    fireEvent.click(within(screen.getByTestId("faixa-alertas-patrimonio")).getByRole("button", { name: /Berbequim Hilti/ }));
    const detalhe = screen.getByRole("dialog");
    expect(within(detalhe).getByText("Berbequim Hilti")).toBeInTheDocument();
    expect(within(detalhe).getByTestId("detalhe-alerta-garantia_30")).toBeInTheDocument();
  });

  it("só com ativos.licencas.view (sem ativos) a faixa é texto simples, sem botões", () => {
    m.permissoes = ["ativos.licencas.view"];
    m.alertas = [alerta()];
    ver();
    const faixa = screen.getByTestId("faixa-alertas-patrimonio");
    expect(within(faixa).queryByRole("button")).not.toBeInTheDocument();
    expect(within(faixa).getByText(/Microsoft 365/)).toBeInTheDocument();
  });
});

describe("Ativos: ?ativo=<id> (a ligação do sino) abre o detalhe", () => {
  it("abre o detalhe do ativo pedido quando existe na lista", () => {
    m.permissoes = ["ativos.view"];
    ver("/ativos?ativo=a1");
    expect(within(screen.getByRole("dialog")).getByText("Berbequim Hilti")).toBeInTheDocument();
  });

  it("um identificador que não está na lista não abre nada nem parte o ecrã", () => {
    m.permissoes = ["ativos.view"];
    ver("/ativos?ativo=nao-existe");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Serviço/ })).toBeInTheDocument();
  });

  it("depois de fechar o detalhe não volta a abrir sozinho, nem quando a lista é relida (um objeto de dados novo)", () => {
    m.permissoes = ["ativos.view"];
    const { rerender } = ver("/ativos?ativo=a1");
    const detalhe = screen.getByRole("dialog");
    fireEvent.keyDown(detalhe, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    // A situação real: a lista é relida (por exemplo depois de uma escrita) e o `dados` muda de identidade, com a ligação ainda no endereço.
    const anteriores = m.dados;
    m.dados = { ...DADOS, servico: [...DADOS.servico] };
    expect(m.dados).not.toBe(anteriores);
    rerender(arvore("/ativos?ativo=a1"));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
