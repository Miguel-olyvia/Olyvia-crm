// O painel «Linhas» (P5): a pesquisa e o filtro das canceladas, os estados da leitura (a carregar, erro, recusado, indisponível), o resumo sobre todas as linhas, o aviso de
// truncado, «Registar linha» só para quem edita, e o detalhe e o formulário que abrem. A leitura (useLinhas) é simulada; o detalhe e o formulário são substituídos por
// marcadores (têm testes próprios), para ver aqui só o que o painel lhes entrega.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { LinhaLista, LinhasLidas } from "./lib/linhas";

const m = vi.hoisted(() => ({ leitura: vi.fn(), detalhe: vi.fn(), folha: vi.fn(), refazer: vi.fn() }));
vi.mock("@/hooks/ativos/useLinhas", () => ({ useLinhas: (o: unknown) => m.leitura(o) }));
vi.mock("./LinhaDetalhe", () => ({
  LinhaDetalhe: (p: { linhaId: string | null }) => { m.detalhe(p); return <div data-testid="detalhe-stub">{p.linhaId ?? "fechado"}</div>; },
}));
vi.mock("./LinhaSheet", () => ({
  LinhaSheet: (p: { aberto: boolean; linha: { id: string } | null; aoGuardar: (a: { numero: string; edicao: boolean }) => void }) => {
    m.folha(p);
    return p.aberto
      ? <div data-testid="folha-stub">{p.linha ? `editar ${p.linha.id}` : "registar"}<button type="button" onClick={() => p.aoGuardar({ numero: "+351 912 345 678", edicao: false })}>guardar-stub</button></div>
      : null;
  },
}));

import { LinhasPainel } from "./LinhasPainel";

const linha = (o: Partial<LinhaLista> = {}): LinhaLista => ({
  id: "n1", numero: "+351912345678", tipo: "voz", plano: "Tarifário Empresas 15", dadosGb: 20, dadosIlimitados: false, fidelizacaoAte: null, estado: "ativa",
  canceladaEm: null, notas: null, operadorId: "op1", operadorNome: "NOS", atribuida: true, atribuicaoId: "at1", atribuidaDesde: "2026-01-01", pessoaId: "p1", pessoaNome: "Ana Silva",
  temAparelho: true, aparelhoId: "a1", aparelhoCodigo: "TLM-001", aparelhoNome: "iPhone 15", aparelhoEstado: "ativo", utilizadorDiferente: false, mensalidade: 15, moeda: "EUR", ...o,
});
const TRES = [
  linha(),
  linha({ id: "n2", numero: "+351934000002", plano: "Dados 50", operadorNome: "Vodafone", pessoaNome: "João Ração", pessoaId: "p2", aparelhoCodigo: "TLM-002", aparelhoNome: "Galaxy S24", mensalidade: 20 }),
  linha({ id: "n3", numero: "+351211000003", tipo: "fixa", plano: null, operadorNome: "MEO", atribuida: false, pessoaNome: null, pessoaId: null, temAparelho: false, aparelhoId: null, aparelhoCodigo: null, aparelhoNome: null, mensalidade: 10 }),
];
const lidas = (o: Partial<LinhasLidas> = {}): LinhasLidas => ({
  linhas: TRES, total: 3, truncado: false, podeVerCustos: true, podeEditar: true, podeVerFornecedores: true, podeVerNomes: true, podeVerAparelhos: true, ...o,
});
const ok = (dados: LinhasLidas, mensagem: string | null = null) => ({ estado: "ok", dados, mensagem, aAtualizar: false, refazer: m.refazer });
const semDados = (estado: string, mensagem: string | null = null) => ({ estado, dados: null, mensagem, aAtualizar: false, refazer: m.refazer });

function ver() {
  return render(
    <LanguageProvider>
      <LinhasPainel organizationId="org-1" hoje="2026-11-30" />
    </LanguageProvider>,
  );
}
const pesquisar = (texto: string) => fireEvent.change(screen.getByLabelText("Procurar linha"), { target: { value: texto } });
const botoesDeLinha = () => screen.queryAllByRole("button", { name: /\+\d/ }).filter((b) => b.closest("li"));

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  m.leitura.mockReset().mockReturnValue(ok(lidas()));
  m.detalhe.mockReset();
  m.folha.mockReset();
  m.refazer.mockReset();
});
afterEach(cleanup);

describe("LinhasPainel: os estados da leitura", () => {
  it("a carregar: diz que está a carregar e não mostra a lista nem «Registar linha»", () => {
    m.leitura.mockReturnValue(semDados("a_carregar"));
    ver();
    expect(screen.getByText("A carregar as linhas…")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Registar linha" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Procurar linha")).not.toBeInTheDocument();
  });

  it("indisponível (a leitura ainda não existe na base): diz-o, sem alerta de erro", () => {
    m.leitura.mockReturnValue(semDados("indisponivel"));
    ver();
    expect(screen.getByText("As linhas ainda não estão disponíveis")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Registar linha" })).not.toBeInTheDocument();
  });

  it("recusado (sem a permissão): diz «Sem acesso às linhas» e a quem pedir, e não é um erro", () => {
    m.leitura.mockReturnValue(semDados("recusado"));
    ver();
    expect(screen.getByText("Sem acesso às linhas")).toBeInTheDocument();
    expect(screen.getByText(/Peça-a a quem gere as permissões/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("erro: mostra a mensagem num alerta e «Tentar de novo» refaz a leitura", () => {
    m.leitura.mockReturnValue(semDados("erro", "Não foi possível ler as linhas. Tente novamente."));
    ver();
    expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível ler as linhas. Tente novamente.");
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(m.refazer).toHaveBeenCalledTimes(1);
  });

  it("uma releitura que falha com dados na mão deixa a lista e acrescenta o alerta", () => {
    m.leitura.mockReturnValue(ok(lidas(), "Não foi possível ler as linhas. Tente novamente."));
    ver();
    expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível ler as linhas");
    expect(botoesDeLinha()).toHaveLength(3);
  });

  it("lê com a organização e sem as canceladas, e liga-se sempre (o ecrã já decidiu quem a pode ver)", () => {
    ver();
    expect(m.leitura).toHaveBeenLastCalledWith({ organizationId: "org-1", incluirCanceladas: false, enabled: true });
  });
});

describe("LinhasPainel: a pesquisa e o filtro das canceladas", () => {
  it("sem pesquisa mostra todas e a contagem «3 de 3 linhas»", () => {
    ver();
    expect(botoesDeLinha()).toHaveLength(3);
    expect(screen.getByText("3 de 3 linhas")).toBeInTheDocument();
  });

  it("procura pelo número escrito de qualquer forma (com espaços, com indicativo e só uma parte)", () => {
    ver();
    pesquisar("912 345 678");
    expect(botoesDeLinha()).toHaveLength(1);
    pesquisar("+351934000002");
    expect(botoesDeLinha()).toHaveLength(1);
    expect(screen.getByRole("button", { name: /\+351 934 000 002/ })).toBeInTheDocument();
    pesquisar("934 000");
    expect(botoesDeLinha()).toHaveLength(1);
  });

  it("procura sem maiúsculas nem acentos no operador, no plano, em quem a usa e no aparelho", () => {
    ver();
    pesquisar("vodafone");
    expect(botoesDeLinha()).toHaveLength(1);
    pesquisar("empresas");
    expect(screen.getByRole("button", { name: /\+351 912 345 678/ })).toBeInTheDocument();
    pesquisar("joao racao");
    expect(screen.getByRole("button", { name: /\+351 934 000 002/ })).toBeInTheDocument();
    pesquisar("galaxy");
    expect(botoesDeLinha()).toHaveLength(1);
    pesquisar("TLM-001");
    expect(screen.getByRole("button", { name: /\+351 912 345 678/ })).toBeInTheDocument();
  });

  it("a contagem acompanha a pesquisa e o resumo continua a contar todas as linhas lidas, não só as que se veem", () => {
    ver();
    pesquisar("vodafone");
    expect(screen.getByText("1 de 3 linhas")).toBeInTheDocument();
    const resumo = screen.getByRole("region", { name: "Resumo das linhas" });
    // As três estão em uso e uma não tem utilizador, qualquer que seja a pesquisa.
    expect(within(resumo).getByText("Linhas em uso").nextSibling).toHaveTextContent("3");
    expect(within(resumo).getByText("Sem utilizador").nextSibling).toHaveTextContent("1");
  });

  it("sem resultados diz que nenhuma linha corresponde, e limpar a pesquisa traz a lista de volta", () => {
    ver();
    pesquisar("zzz");
    expect(screen.getByText("Nenhuma linha corresponde à pesquisa.")).toBeInTheDocument();
    expect(botoesDeLinha()).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Limpar pesquisa" }));
    expect(botoesDeLinha()).toHaveLength(3);
  });

  it("«Mostrar canceladas» muda o pedido à base (as canceladas não vêm por omissão)", () => {
    ver();
    fireEvent.click(screen.getByLabelText("Mostrar canceladas"));
    expect(m.leitura).toHaveBeenLastCalledWith({ organizationId: "org-1", incluirCanceladas: true, enabled: true });
  });

  it("acima do limite avisa que só se mostram as primeiras e que a pesquisa só procura nelas", () => {
    m.leitura.mockReturnValue(ok(lidas({ truncado: true, total: 812 })));
    ver();
    expect(screen.getByRole("note")).toHaveTextContent("Só se mostram as primeiras 500 de 812 linhas");
    pesquisar("zzz");
    expect(screen.getByText(/Nenhuma das 3 linhas à vista corresponde à pesquisa\. A pesquisa não procura nas 809 que não estão à vista\./)).toBeInTheDocument();
  });
});

describe("LinhasPainel: registar, abrir e avisar", () => {
  it("quem edita linhas vê «Registar linha», que abre o formulário vazio; depois de guardar o painel avisa", () => {
    ver();
    expect(m.folha).toHaveBeenLastCalledWith(expect.objectContaining({ aberto: false }));
    fireEvent.click(screen.getByRole("button", { name: "Registar linha" }));
    expect(screen.getByTestId("folha-stub")).toHaveTextContent("registar");
    fireEvent.click(screen.getByRole("button", { name: "guardar-stub" }));
    expect(screen.getByText("Linha +351 912 345 678 registada.")).toBeInTheDocument();
  });

  it("sem poder editar não há «Registar linha», nem com a lista vazia (diz que quem as gere ainda não registou nenhuma)", () => {
    m.leitura.mockReturnValue(ok(lidas({ podeEditar: false })));
    ver();
    expect(screen.queryByRole("button", { name: "Registar linha" })).not.toBeInTheDocument();
    cleanup();
    m.leitura.mockReturnValue(ok(lidas({ podeEditar: false, linhas: [], total: 0 })));
    ver();
    expect(screen.getByText("Ainda não há linhas registadas.")).toBeInTheDocument();
    expect(screen.getByText("Quem as gere ainda não registou nenhuma.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Registar linha" })).not.toBeInTheDocument();
  });

  it("com a lista vazia e permissão de editar o estado vazio oferece «Registar linha»", () => {
    m.leitura.mockReturnValue(ok(lidas({ linhas: [], total: 0 })));
    ver();
    expect(screen.getAllByRole("button", { name: "Registar linha" }).length).toBeGreaterThan(0);
    expect(screen.getByText("Ainda não há linhas registadas.")).toBeInTheDocument();
  });

  it("clicar numa linha abre o detalhe dessa linha", () => {
    ver();
    expect(screen.getByTestId("detalhe-stub")).toHaveTextContent("fechado");
    fireEvent.click(screen.getByRole("button", { name: /\+351 934 000 002/ }));
    expect(screen.getByTestId("detalhe-stub")).toHaveTextContent("n2");
  });

  it("sem custos o painel não mostra o custo mensal nem valores", () => {
    m.leitura.mockReturnValue(ok(lidas({ podeVerCustos: false, linhas: TRES.map((l) => ({ ...l, mensalidade: null, moeda: null })) })));
    ver();
    expect(screen.queryByText("Custo mensal")).not.toBeInTheDocument();
    expect(screen.queryByText(/€/)).not.toBeInTheDocument();
  });
});
