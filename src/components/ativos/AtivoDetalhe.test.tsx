// P3: o detalhe do ativo e a leitura completa (`rpc_ativo_ler`), que passou a pedir-se sempre: o nome do fornecedor, o kit de peças e os prazos só vêm
// dela. Em TODOS os grupos o detalhe diz o que se passa com ela (a carregar, falhada) em vez de esconder essas partes sem aviso, e reserva o espaço
// enquanto carrega. As regras: o kit só existe em Pessoas > ferramentas; os prazos em qualquer grupo, mas só depois de a leitura estar feita.
// As leituras e as escritas são simuladas.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// P3b: os campos por tipo (definições lidas na base) não fazem parte deste teste: a leitura vem «ainda não disponível» e o painel e o detalhe ficam como antes.
vi.mock("@/hooks/ativos/useCamposTipo", () => ({
  CHAVE_CAMPOS: "ativos-campos",
  useCamposTipo: () => ({ estado: "indisponivel", dados: null, mensagem: null, refazer: () => {} }),
}));
import { cleanup, render, screen } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { ativoDaLinha, ativoLidoDaResposta, type Ativo } from "./lib/tipos";

const m = vi.hoisted(() => ({ lido: vi.fn(), opcoes: vi.fn(), requisicoes: vi.fn() }));
vi.mock("@/hooks/ativos/useAtivoLido", () => ({ useAtivoLido: (...a: unknown[]) => m.lido(...a) }));
vi.mock("@/hooks/ativos/usePatrimonioOpcoes", () => ({ usePatrimonioOpcoes: (...a: unknown[]) => m.opcoes(...a) }));
vi.mock("@/hooks/ativos/useRequisicoesMaquina", () => ({ useRequisicoesMaquina: (...a: unknown[]) => m.requisicoes(...a) }));
vi.mock("@/hooks/ativos/useAtivoDetalhesMutacoes", () => ({ useAtivoDetalhesMutacoes: () => ({ gravarKit: vi.fn(), registarPrazo: vi.fn() }) }));
// As secções que leem outras tabelas não são o assunto destes testes.
vi.mock("./ArmazemCasaSecao", () => ({ ArmazemCasaSecao: () => null }));
vi.mock("./ArmazemDoAtivoSecao", () => ({ ArmazemDoAtivoSecao: () => null }));
vi.mock("./RequisicaoMaquinaSecao", () => ({ RequisicaoMaquinaSecao: () => null }));

import { AtivoDetalhe } from "./AtivoDetalhe";

const LINHAS = {
  pessoa: { id: "a1", grupo: "pessoa", tipo: "portatil", nome: "Portátil Ana", forma_aquisicao: "comprado", data_compra: "2026-01-10", valor_compra: 900, vida_meses: 36, fornecedor_id: "f1", marca: "Dell" },
  ferramentas: { id: "a2", grupo: "pessoa", tipo: "ferramentas", nome: "Caixa de ferramentas", forma_aquisicao: "comprado", data_compra: "2026-01-10", valor_compra: 200, vida_meses: 36, fornecedor_id: "f1" },
  estrutura: { id: "a3", grupo: "estrutura", tipo: "mobiliario", nome: "Mesa grande", forma_aquisicao: "comprado", data_compra: "2026-01-10", valor_compra: 500, vida_meses: 60, fornecedor_id: "f1" },
  servico: { id: "a4", grupo: "servico", tipo: null, nome: "Berbequim", cat_equipamento_id: "c1", forma_aquisicao: "comprado", data_compra: "2026-01-10", valor_compra: 300, vida_meses: 60, fornecedor_id: "f1" },
} as const;
type Chave = keyof typeof LINHAS;

const ativo = (c: Chave): Ativo => {
  const a = ativoDaLinha(LINHAS[c]);
  if (!a) throw new Error("ativo inválido no teste");
  return a;
};
/** O mesmo ativo como `rpc_ativo_ler` o devolve: com o nome do fornecedor, o kit e os prazos. */
const lidoDe = (c: Chave, extra: Record<string, unknown> = {}): Ativo | null =>
  ativoLidoDaResposta({
    ...LINHAS[c], ligado: false, ocupacoes: [], fornecedor_nome: "Ferragens Silva", fornecedor_apagado: false, pode_ver_fornecedores: true,
    kit_pecas: [{ id: "k1", descricao: "Chave inglesa", quantidade: 2, peca_ativo_id: null }],
    prazos: [{ id: "z1", tipo: "seguro", feito_em: "2026-05-01", proximo_em: "2027-05-01", created_at: "2026-05-01T10:00:00Z" }],
    prazos_ultimos: { seguro: { id: "z1", tipo: "seguro", feito_em: "2026-05-01", proximo_em: "2027-05-01", created_at: "2026-05-01T10:00:00Z" } },
    ...extra,
  });

type Leitura = "ok" | "carregar" | "falhou" | "recusada";
function ver(c: Chave, leitura: Leitura, podeEditar = false) {
  m.lido.mockReturnValue({
    ativo: leitura === "ok" ? lidoDe(c) : null,
    aCarregar: leitura === "carregar",
    falhou: leitura === "falhou",
  });
  return render(
    <LanguageProvider>
      <AtivoDetalhe
        ativo={ativo(c)} mes="2026-06" hoje="2026-06-15" centrosCusto={[]} rhOculto={false} podeEditar={podeEditar} podeVerValorStock={false}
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

describe("AtivoDetalhe: a leitura completa em cada grupo", () => {
  it.each(["pessoa", "ferramentas", "estrutura", "servico"] as const)("%s: a carregar, mostra o estado (com o espaço reservado) e ainda nenhum kit nem prazos", (c) => {
    ver(c, "carregar");
    const estado = screen.getByTestId("detalhe-leitura-carregar");
    expect(estado).toHaveTextContent("A carregar a ficha completa…");
    expect(estado).toHaveAttribute("role", "status");
    expect(estado).toHaveAttribute("aria-busy", "true");
    // O espaço fica reservado (altura mínima), para o conteúdo não fazer saltar a página quando chega.
    expect(estado.className).toMatch(/min-h-/);
    expect(screen.queryByTestId("detalhe-kit")).not.toBeInTheDocument();
    expect(screen.queryByTestId("detalhe-prazos")).not.toBeInTheDocument();
  });

  it.each(["pessoa", "ferramentas", "estrutura", "servico"] as const)("%s: se a leitura falhou, diz o que não aparece (fornecedor, kit, prazos) em vez de o esconder sem aviso", (c) => {
    ver(c, "falhou");
    const aviso = screen.getByTestId("detalhe-leitura-falhou");
    expect(aviso).toHaveTextContent("Não foi possível ler a ficha completa");
    expect(aviso).toHaveTextContent(/fornecedor.*kit.*prazos/i);
    expect(screen.queryByTestId("detalhe-leitura-carregar")).not.toBeInTheDocument();
    expect(screen.queryByTestId("detalhe-kit")).not.toBeInTheDocument();
    expect(screen.queryByTestId("detalhe-prazos")).not.toBeInTheDocument();
  });

  it("uma leitura recusada ou por aplicar (sem ativo e sem defeito) diz o mesmo que uma falhada", () => {
    ver("estrutura", "recusada");
    expect(screen.getByTestId("detalhe-leitura-falhou")).toBeInTheDocument();
  });

  it("lida: sem estado a dizer, com o nome do fornecedor", () => {
    ver("estrutura", "ok");
    expect(screen.queryByTestId("detalhe-leitura-carregar")).not.toBeInTheDocument();
    expect(screen.queryByTestId("detalhe-leitura-falhou")).not.toBeInTheDocument();
    expect(screen.getByTestId("detalhe-fornecedor")).toHaveTextContent("Ferragens Silva");
  });

  it("o fornecedor da ficha acompanha a leitura: a carregar, a falhar e lido", () => {
    ver("estrutura", "carregar");
    expect(screen.getByTestId("detalhe-fornecedor")).toHaveTextContent("A carregar…");
    cleanup();
    ver("estrutura", "falhou");
    expect(screen.getByTestId("detalhe-fornecedor")).toHaveTextContent("Não foi possível ler o nome");
  });
});

describe("AtivoDetalhe: o que existe em cada tipo", () => {
  it("o kit de peças só existe numa ferramenta de Pessoas", () => {
    ver("ferramentas", "ok");
    expect(screen.getByTestId("detalhe-kit")).toBeInTheDocument();
    for (const c of ["pessoa", "estrutura", "servico"] as const) {
      cleanup();
      ver(c, "ok");
      expect(screen.queryByTestId("detalhe-kit"), c).not.toBeInTheDocument();
    }
  });

  it("os prazos existem em todos os grupos, mas só depois de a leitura estar feita", () => {
    for (const c of ["pessoa", "ferramentas", "estrutura", "servico"] as const) {
      cleanup();
      ver(c, "ok");
      expect(screen.getByTestId("detalhe-prazos"), c).toBeInTheDocument();
      expect(screen.getByTestId("prazo-ultimo-seguro"), c).toHaveTextContent("Em dia");
    }
    cleanup();
    ver("servico", "carregar");
    expect(screen.queryByTestId("detalhe-prazos")).not.toBeInTheDocument();
  });

  it("os botões de registar e de editar só aparecem a quem edita um ativo em vigor", () => {
    ver("ferramentas", "ok", false);
    expect(screen.queryByRole("button", { name: "Registar prazo" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Editar kit" })).not.toBeInTheDocument();
  });
});
