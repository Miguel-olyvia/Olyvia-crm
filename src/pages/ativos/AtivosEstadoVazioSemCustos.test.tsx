// P1 do plano dos Ativos: o estado vazio de um separador (nenhum ativo registado) para quem pode editar. Com custos, «Registar ativo» (o
// primeiro); sem custos (a base não devolve podeVerCustos), o botão não aparece e o motivo explica porquê, porque registar mexe nos valores.
// Ficheiro à parte: Ativos.test.tsx já passa das 800 linhas.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// P3b: os campos por tipo (definições lidas na base) não fazem parte deste teste: a leitura vem «ainda não disponível» e o painel e o detalhe ficam como antes.
vi.mock("@/hooks/ativos/useCamposTipo", () => ({
  CHAVE_CAMPOS: "ativos-campos",
  useCamposTipo: () => ({ estado: "indisponivel", dados: null, mensagem: null, refazer: () => {} }),
}));
import { cleanup, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { AtivosLidos } from "@/components/ativos/lib/tipos";

const m = vi.hoisted(() => ({ permissoes: [] as string[], dados: null as unknown }));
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
vi.mock("@/hooks/usePermissions", () => ({
  usePermissions: () => ({ hasPermission: (p: string) => m.permissoes.includes(p), hasAnyPermission: (p: string[]) => p.some((x) => m.permissoes.includes(x)), loading: false }),
}));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "org-1" }, isLoading: false }) }));

import Ativos from "./Ativos";

const VAZIO: AtivosLidos = {
  servico: [], estrutura: [], pessoa: [], rhOculto: false, podeVerArmazens: true, podeVerCustos: true, centrosCusto: [], truncado: false,
};
const EDITAR = ["ativos.view", "ativos.edit"];

function ver() {
  return render(
    <LanguageProvider>
      <MemoryRouter initialEntries={["/ativos"]}><Ativos /></MemoryRouter>
    </LanguageProvider>,
  );
}

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  m.permissoes = EDITAR;
  m.dados = VAZIO;
});
afterEach(() => cleanup());

describe("Ativos: estado vazio para quem pode editar", () => {
  it("com custos oferece «Registar ativo» no próprio estado vazio", () => {
    ver();
    const vazio = within(screen.getByTestId("estado-vazio"));
    expect(vazio.getByRole("button", { name: "Registar ativo" })).toBeEnabled();
    expect(vazio.queryByText(/ativos\.custos\.view/)).not.toBeInTheDocument();
  });

  it("sem custos não oferece o botão e explica que registar também pede ver custos", () => {
    m.dados = { ...VAZIO, podeVerCustos: false };
    ver();
    const vazio = within(screen.getByTestId("estado-vazio"));
    expect(vazio.queryByRole("button", { name: "Registar ativo" })).not.toBeInTheDocument();
    expect(vazio.getByText(/também pede ver custos \(ativos\.custos\.view\)/)).toBeInTheDocument();
    expect(vazio.queryByText("Quem tem permissão para editar pode registar o primeiro.")).not.toBeInTheDocument();
  });

  it("só com ativos.view (sem editar) o estado vazio diz que quem edita pode registar, com ou sem custos", () => {
    m.permissoes = ["ativos.view"];
    m.dados = { ...VAZIO, podeVerCustos: false };
    ver();
    const vazio = within(screen.getByTestId("estado-vazio"));
    expect(vazio.getByText("Quem tem permissão para editar pode registar o primeiro.")).toBeInTheDocument();
    expect(vazio.queryByRole("button", { name: "Registar ativo" })).not.toBeInTheDocument();
  });
});
