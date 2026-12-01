// P2: o estado de uso no ecrã «Ativos». A etiqueta de cada linha diz o estado de uso (e a de antes fica quando a base não o devolve), o botão
// «Mudar situação» do detalhe só aparece a quem pode editar e com a situação lida da base, e o filtro por estado de uso: filtra, diz quando não
// há nenhum e limpa-se com um botão, e desaparece (limpando-se) se a base deixar de devolver a situação. A leitura e as escritas são simuladas.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// P3b: os campos por tipo (definições lidas na base) não fazem parte deste teste: a leitura vem «ainda não disponível» e o painel e o detalhe ficam como antes.
vi.mock("@/hooks/ativos/useCamposTipo", () => ({
  CHAVE_CAMPOS: "ativos-campos",
  useCamposTipo: () => ({ estado: "indisponivel", dados: null, mensagem: null, refazer: () => {} }),
}));
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { Ativo, AtivosLidos } from "@/components/ativos/lib/tipos";

const m = vi.hoisted(() => ({ permissoes: [] as string[], dados: null as unknown }));
vi.mock("@/hooks/useCountries", () => ({ useCountries: () => ({ countries: [], loading: false, error: null }) }));
vi.mock("@/hooks/ativos/useAtivos", () => ({
  useAtivos: () => ({ estado: "ok", dados: m.dados, mensagem: null, aAtualizar: false, semOrganizacao: false, refazer: vi.fn() }),
}));
vi.mock("@/hooks/ativos/useAtivoMutacoes", () => ({
  useAtivoMutacoes: () => ({ criar: vi.fn(), alterar: vi.fn(), desativar: vi.fn(), reativar: vi.fn(), definirSituacao: vi.fn() }),
}));
vi.mock("@/hooks/ativos/useAtivoLido", () => ({ useAtivoLido: () => ({ ativo: null, aCarregar: false, falhou: false }) }));
vi.mock("@/hooks/ativos/usePatrimonioOpcoes", () => ({ usePatrimonioOpcoes: () => ({ opcoes: null, aCarregar: false }) }));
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

const COM_SITUACAO: AtivosLidos = {
  servico: [],
  estrutura: [
    ativo({ id: "e1", nome: "Mesa grande", situacao: "em_armazem" }),
    ativo({ id: "e2", nome: "Cadeira", situacao: "em_reparacao" }),
    ativo({ id: "e3", nome: "Estante", situacao: "em_uso" }),
  ],
  pessoa: [],
  rhOculto: false, podeVerArmazens: true, podeVerCustos: true, centrosCusto: [], truncado: false,
};
const SEM_SITUACAO: AtivosLidos = {
  ...COM_SITUACAO,
  estrutura: COM_SITUACAO.estrutura.map((a) => ({ ...a, situacao: undefined })),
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
const item = (nome: string) => botaoDe(nome).closest("li") as HTMLElement;
const filtroUso = () => screen.getByLabelText("Estado de uso") as HTMLSelectElement;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-06-15T12:00:00"));
  window.localStorage.setItem("language", "pt");
  m.permissoes = ["ativos.view", "ativos.edit"];
  m.dados = COM_SITUACAO;
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("Ativos: a etiqueta de estado de uso", () => {
  it("cada linha diz o estado de uso que a base devolve", () => {
    ver();
    abrirEstrutura();
    expect(within(item("Mesa grande")).getByTestId("estado-etiqueta")).toHaveTextContent("Em armazém");
    expect(within(item("Cadeira")).getByTestId("estado-etiqueta")).toHaveTextContent("Em reparação");
    expect(within(item("Estante")).getByTestId("estado-etiqueta")).toHaveTextContent("Em uso");
  });

  it("sem a situação da base (migration por aplicar) fica a etiqueta de sempre, sem inventar um estado de uso", () => {
    m.dados = SEM_SITUACAO;
    ver();
    abrirEstrutura();
    expect(within(item("Mesa grande")).getByTestId("estado-etiqueta")).toHaveTextContent("Em uso");
    expect(within(item("Cadeira")).getByTestId("estado-etiqueta")).toHaveTextContent("Em uso");
  });
});

describe("Ativos: o botão «Mudar situação» do detalhe", () => {
  const abrirDetalhe = async (nome: string) => {
    fireEvent.click(botaoDe(nome));
    return screen.findByRole("dialog", { name: nome });
  };

  it("aparece a quem pode editar, com a situação lida, e abre o diálogo", async () => {
    ver();
    abrirEstrutura();
    const d = within(await abrirDetalhe("Cadeira"));
    fireEvent.click(d.getByRole("button", { name: "Mudar situação" }));
    expect(await screen.findByRole("dialog", { name: "Mudar situação" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /Em reparação/ })).toBeChecked();
  });

  it("não aparece a quem só pode ver", async () => {
    m.permissoes = ["ativos.view"];
    ver();
    abrirEstrutura();
    const d = within(await abrirDetalhe("Cadeira"));
    expect(d.queryByRole("button", { name: "Mudar situação" })).not.toBeInTheDocument();
  });

  it("não aparece sem a situação da base", async () => {
    m.dados = SEM_SITUACAO;
    ver();
    abrirEstrutura();
    const d = within(await abrirDetalhe("Cadeira"));
    expect(d.queryByRole("button", { name: "Mudar situação" })).not.toBeInTheDocument();
    expect(d.getByRole("button", { name: "Editar" })).toBeInTheDocument();
  });
});

describe("Ativos: o filtro por estado de uso", () => {
  it("só aparece quando a base devolve a situação, e oferece «todos» e os sete estados", () => {
    ver();
    abrirEstrutura();
    expect(Array.from(filtroUso().options).map((o) => o.textContent)).toEqual([
      "Todos os estados de uso", "Em uso", "Em armazém", "Em reparação", "A devolver", "Emprestado", "Perdido ou roubado", "Abatido",
    ]);
    cleanup();
    m.dados = SEM_SITUACAO;
    ver();
    abrirEstrutura();
    expect(screen.queryByLabelText("Estado de uso")).not.toBeInTheDocument();
  });

  it("escolher um estado deixa só os ativos desse estado, e o resumo conta-os", () => {
    ver();
    abrirEstrutura();
    fireEvent.change(filtroUso(), { target: { value: "emReparacao" } });
    expect(screen.queryByRole("button", { name: "Ver detalhe de Mesa grande" })).not.toBeInTheDocument();
    expect(botaoDe("Cadeira")).toBeInTheDocument();
    expect(screen.getByTestId("ativos-resumo")).toHaveTextContent("1 de 3");
  });

  it("um estado sem nenhum ativo diz que o filtro não tem resultados e um botão limpa-o", () => {
    ver();
    abrirEstrutura();
    fireEvent.change(filtroUso(), { target: { value: "aDevolver" } });
    expect(screen.getByText("Nenhum ativo tem este estado de uso.")).toBeInTheDocument();
    expect(screen.queryByText("Nenhum ativo corresponde à pesquisa.")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Mostrar todos os estados de uso" }));
    expect(filtroUso().value).toBe("todos");
    expect(botaoDe("Cadeira")).toBeInTheDocument();
    expect(screen.queryByText("Nenhum ativo tem este estado de uso.")).not.toBeInTheDocument();
  });

  it("com pesquisa e filtro sem resultados, a mensagem é a da pesquisa e o botão do filtro continua à mão", () => {
    ver();
    abrirEstrutura();
    fireEvent.change(filtroUso(), { target: { value: "emReparacao" } });
    fireEvent.change(screen.getByLabelText("Procurar"), { target: { value: "mesa" } });
    expect(screen.getByText("Nenhum ativo corresponde à pesquisa.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Mostrar todos os estados de uso" })).toBeInTheDocument();
  });

  it("se a base deixa de devolver a situação, o filtro desaparece e o estado aplicado limpa-se (a lista não fica vazia sem saída)", () => {
    const { rerender } = ver();
    abrirEstrutura();
    fireEvent.change(filtroUso(), { target: { value: "emReparacao" } });
    expect(screen.queryByRole("button", { name: "Ver detalhe de Mesa grande" })).not.toBeInTheDocument();
    m.dados = SEM_SITUACAO;
    rerender(
      <LanguageProvider>
        <MemoryRouter initialEntries={["/ativos"]}><Ativos /></MemoryRouter>
      </LanguageProvider>,
    );
    expect(screen.queryByLabelText("Estado de uso")).not.toBeInTheDocument();
    expect(botaoDe("Mesa grande")).toBeInTheDocument();
    expect(botaoDe("Cadeira")).toBeInTheDocument();
    expect(screen.getByTestId("ativos-resumo")).toHaveTextContent("3 de 3");
  });
});
