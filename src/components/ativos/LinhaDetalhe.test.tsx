// O detalhe de uma linha (P5): os estados da leitura (a ler, recusada, indisponível, erro), o que se vê conforme as permissões que a base diz (mensalidade, operador, nomes,
// aparelho), as ações («Atribuir linha», «Devolver linha», «Reatribuir», «Cancelar linha», «Mudar aparelho», «Editar») só para quem edita e numa linha que não está cancelada, e
// o aviso de «feito» com o foco. A leitura e as escritas são simuladas; os diálogos são os verdadeiros (têm testes próprios, aqui vê-se que chegam ao sítio certo).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { hojeLocal } from "@/lib/hr/custoBase";
import type { LinhaLida } from "./lib/linhas";

const m = vi.hoisted(() => ({
  leitura: vi.fn(), opcoes: vi.fn(), refazer: vi.fn(), atribuir: vi.fn(), devolver: vi.fn(), cancelar: vi.fn(), definirAparelho: vi.fn(),
}));
vi.mock("@/hooks/ativos/useLinhas", () => ({
  useLinhaLida: (id: string | null) => m.leitura(id),
  useLinhasOpcoes: (ligado: boolean) => m.opcoes(ligado),
}));
vi.mock("@/hooks/ativos/useLinhaMutacoes", () => ({
  useLinhaMutacoes: () => ({ atribuir: m.atribuir, devolver: m.devolver, cancelar: m.cancelar, definirAparelho: m.definirAparelho, gravar: vi.fn() }),
}));

import { LinhaDetalhe } from "./LinhaDetalhe";

const LIDA = {
  id: "n1", numero: "+351912345678", tipo: "voz", plano: "Tarifário Empresas 15", dadosGb: 20, dadosIlimitados: false, fidelizacaoAte: "2028-10-31", estado: "ativa", canceladaEm: null,
  notas: "Cartão na gaveta", operadorId: "op1", operadorNome: "NOS", atribuida: true, atribuicaoId: "at1", atribuidaDesde: "2026-01-02", pessoaId: "p1", pessoaNome: "Ana Silva",
  temAparelho: true, aparelhoId: "a1", aparelhoCodigo: "TLM-001", aparelhoNome: "iPhone 15", aparelhoEstado: "ativo", utilizadorDiferente: false, mensalidade: 15, moeda: "EUR",
  atribuicoes: [{ id: "at1", pessoaId: "p1", pessoaNome: "Ana Silva", desde: "2026-01-02", ate: null, fimMotivo: null }], eventos: [],
  podeVerCustos: true, podeEditar: true, podeVerFornecedores: true, podeVerNomes: true, podeVerAparelhos: true,
} as unknown as LinhaLida;
const lida = (o: Partial<LinhaLida> = {}): LinhaLida => ({ ...LIDA, ...o });
const SEM_UTILIZADOR: Partial<LinhaLida> = { atribuida: false, atribuicaoId: null, atribuidaDesde: null, pessoaId: null, pessoaNome: null, atribuicoes: [], utilizadorDiferente: null };

const aoFechar = vi.fn();
const aoEditar = vi.fn();
const ok = (linha: LinhaLida) => ({ estado: "ok", linha, mensagem: null, refazer: m.refazer });
const sem = (estado: string, mensagem: string | null = null) => ({ estado, linha: null, mensagem, refazer: m.refazer });

function ver(id: string | null = "n1") {
  return render(
    <LanguageProvider>
      <LinhaDetalhe linhaId={id} hoje="2026-11-30" aoFechar={aoFechar} aoEditar={aoEditar} />
    </LanguageProvider>,
  );
}
const botao = (nome: string) => screen.getByRole("button", { name: nome });

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  m.leitura.mockReset().mockReturnValue(ok(lida()));
  m.opcoes.mockReset().mockReturnValue({
    opcoes: { pessoas: [{ id: "p1", nome: "Ana Silva" }, { id: "p2", nome: "Rui Costa" }], aparelhos: [{ id: "a1", codigo: "TLM-001", nome: "iPhone 15" }, { id: "a2", codigo: "TLM-002", nome: "Galaxy S24" }] },
    aCarregar: false, falhou: false,
  });
  m.refazer.mockReset();
  m.atribuir.mockReset().mockResolvedValue({ ok: true });
  m.devolver.mockReset().mockResolvedValue({ ok: true });
  m.cancelar.mockReset().mockResolvedValue({ ok: true });
  m.definirAparelho.mockReset().mockResolvedValue({ ok: true });
  aoFechar.mockReset();
  aoEditar.mockReset();
});
afterEach(cleanup);

describe("LinhaDetalhe: os estados da leitura", () => {
  it("fechado não lê nada nem mostra nada", () => {
    m.leitura.mockReturnValue(sem("a_carregar"));
    ver(null);
    expect(m.leitura).toHaveBeenLastCalledWith(null);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("a ler: diz «A ler a linha…» e não mostra ações", () => {
    m.leitura.mockReturnValue(sem("a_carregar"));
    ver();
    expect(screen.getByText("A ler a linha…")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Editar" })).not.toBeInTheDocument();
  });

  it("recusada (sem permissão): «Sem acesso a esta linha», sem alerta de erro", () => {
    m.leitura.mockReturnValue(sem("recusado"));
    ver();
    expect(screen.getByText("Sem acesso a esta linha")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("indisponível (a leitura ainda não existe na base): di-lo", () => {
    m.leitura.mockReturnValue(sem("indisponivel"));
    ver();
    expect(screen.getByText("As linhas ainda não estão disponíveis")).toBeInTheDocument();
  });

  it("erro: a mensagem num alerta e «Tentar de novo» refaz a leitura", () => {
    m.leitura.mockReturnValue(sem("erro", "Não foi possível ler a linha. Tente novamente."));
    ver();
    expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível ler a linha. Tente novamente.");
    fireEvent.click(botao("Tentar de novo"));
    expect(m.refazer).toHaveBeenCalledTimes(1);
  });
});

describe("LinhaDetalhe: o que se vê conforme as permissões", () => {
  it("com tudo: o número, os dados, a mensalidade, o operador, quem a usa e o aparelho", () => {
    ver();
    const d = screen.getByRole("dialog", { name: "+351 912 345 678" });
    expect(d).toHaveTextContent("Voz · NOS · Tarifário Empresas 15");
    expect(within(d).getByText("Operador").parentElement).toHaveTextContent("NOS");
    expect(within(d).getByText("20 GB")).toBeInTheDocument();
    expect(within(d).getByText(/Mensalidade/)).toBeInTheDocument();
    expect(within(d).getByText(/15,00.*por mês/)).toBeInTheDocument();
    expect(within(d).getByText("Cartão na gaveta")).toBeInTheDocument();
    expect(screen.getByTestId("lin-det-utilizador")).toHaveTextContent("Ana Silva");
    expect(screen.getByTestId("lin-det-aparelho")).toHaveTextContent("TLM-001 · iPhone 15");
  });

  it("sem ativos.custos.view (a base não manda a mensalidade) não há mensalidade nem «€»", () => {
    m.leitura.mockReturnValue(ok(lida({ podeVerCustos: false, mensalidade: null, moeda: null })));
    ver();
    expect(screen.queryByText(/Mensalidade/)).not.toBeInTheDocument();
    expect(screen.queryByText(/€/)).not.toBeInTheDocument();
  });

  it("sem poder ver fornecedores não há operador (a base manda-o nulo)", () => {
    m.leitura.mockReturnValue(ok(lida({ podeVerFornecedores: false, operadorId: null, operadorNome: null })));
    ver();
    expect(screen.queryByText("Operador")).not.toBeInTheDocument();
    expect(screen.getByRole("dialog")).not.toHaveTextContent("NOS");
  });

  it("sem os nomes (sem hr.pessoas.view nem ativos.linhas.edit) diz «Atribuída» em vez de quem a usa", () => {
    m.leitura.mockReturnValue(ok(lida({ podeVerNomes: false, pessoaNome: null, pessoaId: null, podeEditar: false, atribuicoes: [{ id: "at0", pessoaId: null, pessoaNome: null, desde: "2025-01-01", ate: "2025-12-31", fimMotivo: "devolvida" }] })));
    ver();
    expect(screen.getByTestId("lin-det-utilizador")).toHaveTextContent("Atribuída");
    expect(screen.queryByText("Ana Silva")).not.toBeInTheDocument();
    // Os utilizadores anteriores também aparecem sem nome.
    expect(within(screen.getByRole("list", { name: "Utilizadores anteriores" })).getByText("Atribuída")).toBeInTheDocument();
  });

  it("sem ativos.view diz só «Com aparelho», sem o código nem o nome, e não oferece «Mudar aparelho»", () => {
    m.leitura.mockReturnValue(ok(lida({ podeVerAparelhos: false, aparelhoId: null, aparelhoCodigo: null, aparelhoNome: null })));
    ver();
    expect(screen.getByTestId("lin-det-aparelho")).toHaveTextContent("Com aparelho");
    expect(screen.queryByText(/TLM-001/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Mudar aparelho" })).not.toBeInTheDocument();
  });

  it("uma linha sem aparelho di-lo; um aparelho desativado entretanto leva a nota", () => {
    m.leitura.mockReturnValue(ok(lida({ temAparelho: false, aparelhoId: null, aparelhoCodigo: null, aparelhoNome: null })));
    const a = ver();
    expect(screen.getByTestId("lin-det-aparelho")).toHaveTextContent("Sem aparelho");
    a.unmount();
    m.leitura.mockReturnValue(ok(lida({ aparelhoEstado: "desativado" })));
    ver();
    expect(screen.getByTestId("lin-det-aparelho")).toHaveTextContent("(aparelho desativado)");
  });

  it("quando quem usa a linha não é quem tem o telemóvel mostra o aviso", () => {
    m.leitura.mockReturnValue(ok(lida({ utilizadorDiferente: true })));
    ver();
    expect(screen.getByText(/Quem usa esta linha não é a pessoa que tem o telemóvel/)).toBeInTheDocument();
  });

  it("a fidelização diz se está a decorrer ou terminada; as alterações do histórico e os utilizadores anteriores aparecem", () => {
    m.leitura.mockReturnValue(ok(lida({
      fidelizacaoAte: "2026-01-31",
      eventos: [{ id: 1, tipo: "linha_criada", actorNome: "Marta", em: "2026-01-02T10:00:00Z" }] as unknown as LinhaLida["eventos"],
      atribuicoes: [
        { id: "at1", pessoaId: "p1", pessoaNome: "Ana Silva", desde: "2026-02-01", ate: null, fimMotivo: null },
        { id: "at0", pessoaId: "p3", pessoaNome: "Zé Antigo", desde: "2025-01-01", ate: "2025-12-31", fimMotivo: "reatribuida" },
      ],
    })));
    ver();
    expect(screen.getByText("Fidelização terminada")).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Utilizadores anteriores" })).getByText("Zé Antigo")).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Histórico de alterações" })).getByText("Linha registada")).toBeInTheDocument();
  });
});

describe("LinhaDetalhe: quem pode agir", () => {
  it("sem podeEditar não há nenhuma ação (nem Editar, nem Cancelar, nem Devolver, nem Mudar aparelho)", () => {
    m.leitura.mockReturnValue(ok(lida({ podeEditar: false })));
    ver();
    for (const nome of ["Editar", "Cancelar linha", "Devolver linha", "Reatribuir linha", "Mudar aparelho", "Atribuir linha"]) {
      expect(screen.queryByRole("button", { name: nome }), nome).not.toBeInTheDocument();
    }
  });

  it("uma linha cancelada não tem ações e diz quando foi cancelada", () => {
    m.leitura.mockReturnValue(ok(lida({ estado: "cancelada", canceladaEm: "2026-05-02", ...SEM_UTILIZADOR })));
    ver();
    expect(screen.getByText("Cancelada a 02/05/2026.")).toBeInTheDocument();
    for (const nome of ["Editar", "Cancelar linha", "Devolver linha", "Reatribuir linha", "Mudar aparelho", "Atribuir linha"]) {
      expect(screen.queryByRole("button", { name: nome }), nome).not.toBeInTheDocument();
    }
  });

  it("com utilizador: «Devolver linha», «Reatribuir linha», «Editar» e «Cancelar linha»; sem «Atribuir linha»", () => {
    ver();
    for (const nome of ["Devolver linha", "Reatribuir linha", "Editar", "Cancelar linha", "Mudar aparelho"]) expect(botao(nome)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Atribuir linha" })).not.toBeInTheDocument();
  });

  it("sem utilizador: «Atribuir linha», e nada de devolver nem reatribuir", () => {
    m.leitura.mockReturnValue(ok(lida(SEM_UTILIZADOR)));
    ver();
    expect(botao("Atribuir linha")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Devolver linha" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reatribuir linha" })).not.toBeInTheDocument();
    expect(screen.getByTestId("lin-det-utilizador")).toHaveTextContent("Sem utilizador");
  });

  it("uma linha atribuída sem o id da atribuição não oferece devolver nem reatribuir (não haveria o que fechar)", () => {
    m.leitura.mockReturnValue(ok(lida({ atribuicaoId: null, atribuicoes: [] })));
    ver();
    expect(screen.queryByRole("button", { name: "Devolver linha" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Reatribuir linha" })).not.toBeInTheDocument();
    // Cancelar e editar não dependem da atribuição.
    expect(botao("Cancelar linha")).toBeInTheDocument();
  });

  it("o id da atribuição pode vir da atribuição aberta do histórico", async () => {
    m.leitura.mockReturnValue(ok(lida({ atribuicaoId: null, atribuicoes: [{ id: "atX", pessoaId: "p1", pessoaNome: "Ana Silva", desde: "2026-01-02", ate: null, fimMotivo: null }] })));
    ver();
    fireEvent.click(botao("Devolver linha"));
    fireEvent.click(within(await screen.findByRole("dialog", { name: "Devolver linha" })).getByRole("button", { name: "Devolver linha" }));
    await waitFor(() => expect(m.devolver).toHaveBeenCalledWith("atX", expect.objectContaining({ motivo: "devolvida" })));
  });

  it("«Editar» entrega a linha lida a quem abre o formulário", () => {
    ver();
    fireEvent.click(botao("Editar"));
    expect(aoEditar).toHaveBeenCalledWith(expect.objectContaining({ id: "n1" }));
  });
});

describe("LinhaDetalhe: atribuir, devolver, reatribuir e cancelar", () => {
  it("«Atribuir linha» abre o diálogo, atribui e o aviso «Linha atribuída.» recebe o foco (o botão que abriu desapareceu)", async () => {
    m.leitura.mockReturnValue(ok(lida(SEM_UTILIZADOR)));
    ver();
    fireEvent.click(botao("Atribuir linha"));
    const dialogo = await screen.findByRole("dialog", { name: "Atribuir linha" });
    fireEvent.change(within(dialogo).getByLabelText("Pessoa"), { target: { value: "p2" } });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Atribuir linha" }));
    await waitFor(() => expect(m.atribuir).toHaveBeenCalledWith("n1", "p2", hojeLocal()));
    const aviso = await screen.findByText("Linha atribuída.");
    expect(aviso).toHaveAttribute("role", "status");
    await waitFor(() => expect(document.activeElement).toBe(aviso));
  });

  it("«Devolver linha» devolve a atribuição com a data e diz «Linha devolvida.», com o foco no aviso", async () => {
    ver();
    fireEvent.click(botao("Devolver linha"));
    const dialogo = await screen.findByRole("dialog", { name: "Devolver linha" });
    // A data mínima é o início da atribuição aberta.
    expect(within(dialogo).getByLabelText(/^Data da devolução/)).toHaveAttribute("min", "2026-01-02");
    fireEvent.click(within(dialogo).getByRole("button", { name: "Devolver linha" }));
    await waitFor(() => expect(m.devolver).toHaveBeenCalledWith("at1", { data: hojeLocal(), motivo: "devolvida", novaPessoaId: null }));
    const aviso = await screen.findByText("Linha devolvida.");
    await waitFor(() => expect(document.activeElement).toBe(aviso));
  });

  it("«Reatribuir linha» não oferece a pessoa que tem a linha e reatribui à escolhida", async () => {
    ver();
    fireEvent.click(botao("Reatribuir linha"));
    const dialogo = await screen.findByRole("dialog", { name: "Reatribuir linha" });
    const lista = within(dialogo).getByLabelText("Nova pessoa");
    expect(within(lista).queryByRole("option", { name: "Ana Silva" })).not.toBeInTheDocument();
    fireEvent.change(lista, { target: { value: "p2" } });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Reatribuir" }));
    await waitFor(() => expect(m.devolver).toHaveBeenCalledWith("at1", { data: hojeLocal(), motivo: "reatribuida", novaPessoaId: "p2" }));
    expect(await screen.findByText("Linha reatribuída.")).toBeInTheDocument();
  });

  it("«Cancelar linha» cancela a linha (o id da linha) e diz «Linha cancelada.»", async () => {
    ver();
    fireEvent.click(botao("Cancelar linha"));
    const dialogo = await screen.findByRole("dialog", { name: "Cancelar linha" });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Cancelar linha" }));
    await waitFor(() => expect(m.cancelar).toHaveBeenCalledWith("n1", hojeLocal()));
    const aviso = await screen.findByText("Linha cancelada.");
    await waitFor(() => expect(document.activeElement).toBe(aviso));
  });

  it("desistir de um diálogo devolve o foco ao botão que o abriu, sem nenhum aviso", async () => {
    ver();
    const abrir = botao("Cancelar linha");
    fireEvent.click(abrir);
    const dialogo = await screen.findByRole("dialog", { name: "Cancelar linha" });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Cancelar linha" })).not.toBeInTheDocument());
    await waitFor(() => expect(document.activeElement).toBe(abrir));
    expect(m.cancelar).not.toHaveBeenCalled();
    // A região de estado existe sempre, vazia, para que o aviso seguinte seja anunciado.
    expect(screen.getAllByRole("status").some((r) => r.textContent === "")).toBe(true);
  });
});

describe("LinhaDetalhe: mudar o aparelho", () => {
  it("«Mudar aparelho» abre o seletor com o foco nele e guarda o aparelho escolhido", async () => {
    ver();
    fireEvent.click(botao("Mudar aparelho"));
    const seletor = screen.getByRole("combobox", { name: "Aparelho" });
    await waitFor(() => expect(document.activeElement).toBe(seletor));
    expect(seletor).toHaveValue("a1");
    fireEvent.change(seletor, { target: { value: "a2" } });
    fireEvent.click(botao("Guardar aparelho"));
    await waitFor(() => expect(m.definirAparelho).toHaveBeenCalledWith("n1", "a2"));
    expect(await screen.findByText("Aparelho guardado.")).toBeInTheDocument();
    // O botão que abriu o seletor volta e recebe o foco.
    await waitFor(() => expect(document.activeElement).toBe(botao("Mudar aparelho")));
  });

  it("escolher «Nenhum» tira o aparelho (nulo)", async () => {
    ver();
    fireEvent.click(botao("Mudar aparelho"));
    fireEvent.change(screen.getByRole("combobox", { name: "Aparelho" }), { target: { value: "" } });
    fireEvent.click(botao("Guardar aparelho"));
    await waitFor(() => expect(m.definirAparelho).toHaveBeenCalledWith("n1", null));
  });

  it("sem escolher outro aparelho não chama a base e fecha o seletor", async () => {
    ver();
    fireEvent.click(botao("Mudar aparelho"));
    fireEvent.click(botao("Guardar aparelho"));
    await waitFor(() => expect(screen.queryByRole("combobox", { name: "Aparelho" })).not.toBeInTheDocument());
    expect(m.definirAparelho).not.toHaveBeenCalled();
  });

  it("um erro da base (ATV77) aparece junto do seletor, que continua aberto", async () => {
    m.definirAparelho.mockResolvedValue({ ok: false, codigo: "ATV77", campo: "aparelhoId", mensagem: "o aparelho tem de ser um telemóvel ativo desta organização." });
    ver();
    fireEvent.click(botao("Mudar aparelho"));
    fireEvent.change(screen.getByRole("combobox", { name: "Aparelho" }), { target: { value: "a2" } });
    fireEvent.click(botao("Guardar aparelho"));
    expect(await screen.findByText("o aparelho tem de ser um telemóvel ativo desta organização.")).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Aparelho" })).toHaveAttribute("aria-invalid", "true");
    expect(screen.queryByText("Aparelho guardado.")).not.toBeInTheDocument();
  });

  it("«Cancelar» fecha o seletor sem gravar e devolve o foco ao botão", async () => {
    ver();
    fireEvent.click(botao("Mudar aparelho"));
    fireEvent.click(within(screen.getByRole("combobox", { name: "Aparelho" }).closest("form") as HTMLElement).getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("combobox", { name: "Aparelho" })).not.toBeInTheDocument());
    expect(m.definirAparelho).not.toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement).toBe(botao("Mudar aparelho")));
  });
});
