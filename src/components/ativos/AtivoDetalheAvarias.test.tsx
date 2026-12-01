// O detalhe do ativo e as avarias reportadas pelos colaboradores (eventos «avaria» do histórico, lidos de `rpc_ativo_ler`): uma secção «Avarias reportadas» só para quem gere os
// ativos, com a data e a descrição de cada uma, a mais recente primeiro, sem o nome de quem reportou, e com estado vazio. As leituras são simuladas.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("@/hooks/ativos/useCamposTipo", () => ({
  CHAVE_CAMPOS: "ativos-campos",
  useCamposTipo: () => ({ estado: "indisponivel", dados: null, mensagem: null, refazer: () => {} }),
}));
import { cleanup, render, screen, within } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { ativoDaLinha, ativoLidoDaResposta, type Ativo } from "./lib/tipos";

const m = vi.hoisted(() => ({ lido: vi.fn(), opcoes: vi.fn(), requisicoes: vi.fn() }));
vi.mock("@/hooks/ativos/useAtivoLido", () => ({ useAtivoLido: (...a: unknown[]) => m.lido(...a) }));
vi.mock("@/hooks/ativos/usePatrimonioOpcoes", () => ({ usePatrimonioOpcoes: (...a: unknown[]) => m.opcoes(...a) }));
vi.mock("@/hooks/ativos/useRequisicoesMaquina", () => ({ useRequisicoesMaquina: (...a: unknown[]) => m.requisicoes(...a) }));
vi.mock("@/hooks/ativos/useAtivoDetalhesMutacoes", () => ({ useAtivoDetalhesMutacoes: () => ({ gravarKit: vi.fn(), registarPrazo: vi.fn() }) }));
vi.mock("./ArmazemCasaSecao", () => ({ ArmazemCasaSecao: () => null }));
vi.mock("./ArmazemDoAtivoSecao", () => ({ ArmazemDoAtivoSecao: () => null }));
vi.mock("./RequisicaoMaquinaSecao", () => ({ RequisicaoMaquinaSecao: () => null }));

import { AtivoDetalhe } from "./AtivoDetalhe";

const LINHA = { id: "a1", grupo: "pessoa", tipo: "portatil", nome: "Portátil Ana", forma_aquisicao: "comprado", data_compra: "2026-01-10", valor_compra: 900, vida_meses: 36, fornecedor_id: "f1" };

const ativoDaLista = (): Ativo => {
  const a = ativoDaLinha(LINHA);
  if (!a) throw new Error("ativo inválido no teste");
  return a;
};

type Evento = Record<string, unknown>;
const avaria = (em: string, nota: string | null, extra: Evento = {}): Evento => ({ tipo: "avaria", em, campos: [], nota, actor_nome: null, ...extra });

const lidoCom = (eventos: Evento[]): Ativo | null => ativoLidoDaResposta({ ...LINHA, ligado: false, ocupacoes: [], pode_ver_fornecedores: true, eventos });

function ver(eventos: Evento[], opcoes: { podeEditar?: boolean; leitura?: "ok" | "carregar" | "falhou" } = {}) {
  const { podeEditar = true, leitura = "ok" } = opcoes;
  m.lido.mockReturnValue({ ativo: leitura === "ok" ? lidoCom(eventos) : null, aCarregar: leitura === "carregar", falhou: leitura === "falhou" });
  return render(
    <LanguageProvider>
      <AtivoDetalhe
        ativo={ativoDaLista()} mes="2026-06" hoje="2026-06-15" centrosCusto={[]} rhOculto={false} podeEditar={podeEditar} podeVerValorStock={false}
        aoFechar={vi.fn()} aoEditar={vi.fn()} aoDesativar={vi.fn()} aoReativar={vi.fn()}
      />
    </LanguageProvider>,
  );
}

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  m.lido.mockReset();
  m.opcoes.mockReset().mockReturnValue({ opcoes: null, aCarregar: false, falhou: false });
  m.requisicoes.mockReset().mockReturnValue({ requisicoes: [], aCarregar: false, indisponivel: false, truncado: false });
});
afterEach(cleanup);

describe("AtivoDetalhe: avarias reportadas", () => {
  it("a quem gere os ativos mostra a secção, com a data e a descrição de cada avaria, a mais recente primeiro", () => {
    ver([
      avaria("2026-11-30T09:00:00+00:00", "Bateria a inchar"),
      { tipo: "situacao", em: "2026-11-29T10:00:00+00:00", campos: [], nota: "Foi para reparação", actor_nome: "Rita" },
      avaria("2026-11-28T09:00:00+00:00", "O ecrã não liga"),
    ]);
    const secao = screen.getByRole("region", { name: "Avarias reportadas" });
    const itens = within(secao).getAllByRole("listitem");
    expect(itens).toHaveLength(2);
    expect(itens[0]).toHaveTextContent("30/11/2026");
    expect(itens[0]).toHaveTextContent("Bateria a inchar");
    expect(itens[1]).toHaveTextContent("28/11/2026");
    expect(itens[1]).toHaveTextContent("O ecrã não liga");
    // A lista tem nome acessível e a nota de que não diz quem reportou.
    expect(within(secao).getByRole("list", { name: "Avarias reportadas, da mais recente para a mais antiga" })).toBeInTheDocument();
    expect(secao).toHaveTextContent("Não dizem quem os fez.");
    expect(screen.queryByTestId("detalhe-avarias-vazio")).not.toBeInTheDocument();
  });

  it("não mostra, nem procura, o nome de quem reportou (nem o do autor de outro evento)", () => {
    ver([avaria("2026-11-30T09:00:00+00:00", "Não carrega", { actor_nome: "Ana Silva", actor: "u-ana" })]);
    const secao = screen.getByRole("region", { name: "Avarias reportadas" });
    expect(secao).toHaveTextContent("Não carrega");
    expect(secao).not.toHaveTextContent("Ana Silva");
  });

  it("sem avarias, mostra o estado vazio (e só os eventos de outros tipos não contam)", () => {
    ver([{ tipo: "criado", em: "2026-01-01T09:00:00+00:00", campos: [], nota: null, actor_nome: "Rita" }, { tipo: "situacao", em: "2026-11-29T10:00:00+00:00", campos: [], nota: "Em armazém", actor_nome: "Rita" }]);
    const secao = screen.getByRole("region", { name: "Avarias reportadas" });
    expect(within(secao).getByTestId("detalhe-avarias-vazio")).toHaveTextContent("Ninguém reportou avarias neste equipamento.");
    expect(within(secao).queryAllByRole("listitem")).toHaveLength(0);
    expect(secao).not.toHaveTextContent("Em armazém");
  });

  it("quem não gere os ativos não vê a secção, mesmo que a resposta trouxesse a descrição", () => {
    ver([avaria("2026-11-30T09:00:00+00:00", "Bateria a inchar")], { podeEditar: false });
    expect(screen.queryByRole("region", { name: "Avarias reportadas" })).not.toBeInTheDocument();
    expect(screen.queryByText("Bateria a inchar")).not.toBeInTheDocument();
    expect(screen.queryByText("Avarias reportadas")).not.toBeInTheDocument();
  });

  it("enquanto a ficha carrega, ou se a leitura falhou, não mostra a secção (não promete o que ainda não leu)", () => {
    ver([avaria("2026-11-30T09:00:00+00:00", "Bateria a inchar")], { leitura: "carregar" });
    expect(screen.queryByRole("region", { name: "Avarias reportadas" })).not.toBeInTheDocument();
    cleanup();
    ver([avaria("2026-11-30T09:00:00+00:00", "Bateria a inchar")], { leitura: "falhou" });
    expect(screen.queryByRole("region", { name: "Avarias reportadas" })).not.toBeInTheDocument();
  });

  it("se a base não mandou os eventos (base antiga), não mostra a secção", () => {
    m.lido.mockReturnValue({ ativo: ativoLidoDaResposta({ ...LINHA, ligado: false, ocupacoes: [], pode_ver_fornecedores: true }), aCarregar: false, falhou: false });
    render(
      <LanguageProvider>
        <AtivoDetalhe
          ativo={ativoDaLista()} mes="2026-06" hoje="2026-06-15" centrosCusto={[]} rhOculto={false} podeEditar podeVerValorStock={false}
          aoFechar={vi.fn()} aoEditar={vi.fn()} aoDesativar={vi.fn()} aoReativar={vi.fn()}
        />
      </LanguageProvider>,
    );
    expect(screen.queryByRole("region", { name: "Avarias reportadas" })).not.toBeInTheDocument();
  });

  it("em inglês: título, nota e estado vazio traduzidos", () => {
    window.localStorage.setItem("language", "en");
    ver([]);
    const secao = screen.getByRole("region", { name: "Reported faults" });
    expect(secao).toHaveTextContent("They do not say who sent them.");
    expect(within(secao).getByTestId("detalhe-avarias-vazio")).toHaveTextContent("Nobody has reported a fault on this equipment.");
  });

  it("em inglês, a lista tem a descrição e a data", () => {
    window.localStorage.setItem("language", "en");
    ver([avaria("2026-11-30T09:00:00+00:00", "Screen is cracked")]);
    const secao = screen.getByRole("region", { name: "Reported faults" });
    expect(within(secao).getByRole("list", { name: "Reported faults, newest first" })).toBeInTheDocument();
    expect(within(secao).getByRole("listitem")).toHaveTextContent("30/11/2026");
    expect(within(secao).getByRole("listitem")).toHaveTextContent("Screen is cracked");
  });
});
