// A lista de linhas (P5): o resumo (linhas em uso, sem utilizador e, só com custos, o custo mensal por moeda sem converter), a fidelização sem tom de alerta, o aviso de
// «o utilizador não é quem tem o aparelho» e o que NÃO se mostra sem permissão (nada com «€» nem a palavra «custo», operador, nomes).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { ListaLinhas } from "./ListaLinhas";
import type { LinhaLista } from "./lib/linhas";

const base = (o: Partial<LinhaLista> = {}): LinhaLista => ({
  id: "n1", numero: "+351912345678", tipo: "voz", plano: "Tarifário Empresas 15", dadosGb: 20, dadosIlimitados: false, fidelizacaoAte: "2028-10-31", estado: "ativa",
  canceladaEm: null, notas: null, operadorId: "op1", operadorNome: "NOS", atribuida: true, atribuicaoId: "at1", atribuidaDesde: "2026-01-01", pessoaId: "p1", pessoaNome: "Ana Silva",
  temAparelho: true, aparelhoId: "a1", aparelhoCodigo: "TLM-001", aparelhoNome: "iPhone 15", aparelhoEstado: "ativo", utilizadorDiferente: false, mensalidade: 15, moeda: "EUR", ...o,
});

const aoAbrir = vi.fn();
function ver(linhas: LinhaLista[], custos = true) {
  return render(
    <LanguageProvider>
      <ListaLinhas linhas={linhas} podeVerCustos={custos} hoje="2026-11-30" aoAbrir={aoAbrir} />
    </LanguageProvider>,
  );
}

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  aoAbrir.mockReset();
});
afterEach(cleanup);

describe("ListaLinhas: o resumo com a pesquisa", () => {
  it("calcula-se sobre todas as linhas lidas (linhasDoResumo), não só sobre as que a pesquisa deixa ver", () => {
    const todas = [base(), base({ id: "n2", numero: "+351912000002", atribuida: false, pessoaNome: null, pessoaId: null, mensalidade: 10 })];
    render(
      <LanguageProvider>
        <ListaLinhas linhas={[todas[0]]} linhasDoResumo={todas} podeVerCustos hoje="2026-11-30" aoAbrir={aoAbrir} />
      </LanguageProvider>,
    );
    const resumo = screen.getByRole("region", { name: "Resumo das linhas" });
    expect(within(resumo).getByText("Linhas em uso").nextSibling).toHaveTextContent("2");
    expect(within(resumo).getByText("Sem utilizador").nextSibling).toHaveTextContent("1");
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });
});

describe("ListaLinhas", () => {
  it("mostra o número formatado, o tipo, o operador e o plano, quem a usa, o aparelho e a fidelização", () => {
    ver([base()]);
    const linha = screen.getByRole("button", { name: /\+351 912 345 678/ });
    expect(within(linha).getByText("Voz · NOS · Tarifário Empresas 15")).toBeInTheDocument();
    expect(within(linha).getByText("Ana Silva")).toBeInTheDocument();
    expect(within(linha).getByText("TLM-001 · iPhone 15")).toBeInTheDocument();
    expect(within(linha).getByText("Fidelizada até 31/10/2028")).toBeInTheDocument();
    expect(within(linha).getByText("20 GB")).toBeInTheDocument();
  });

  it("a fidelização terminada diz-se terminada, sem tom de alerta", () => {
    ver([base({ fidelizacaoAte: "2026-01-31" })]);
    expect(screen.getByText("Fidelização terminada a 31/01/2026")).toBeInTheDocument();
  });

  it("clicar abre o detalhe da linha", () => {
    ver([base()]);
    fireEvent.click(screen.getByRole("button", { name: /\+351 912 345 678/ }));
    expect(aoAbrir).toHaveBeenCalledWith(expect.objectContaining({ id: "n1" }), expect.any(HTMLElement));
  });

  it("o resumo conta as linhas em uso e as sem utilizador, e soma o custo mensal por moeda (sem converter; as canceladas ficam de fora)", () => {
    ver([
      base(),
      base({ id: "n2", numero: "+351912000002", atribuida: false, pessoaNome: null, pessoaId: null, mensalidade: 10.5 }),
      base({ id: "n3", numero: "+351912000003", mensalidade: 7, moeda: "USD" }),
      base({ id: "n4", numero: "+351912000004", estado: "cancelada", canceladaEm: "2026-01-01", atribuida: false, mensalidade: 999 }),
    ]);
    const resumo = screen.getByRole("region", { name: "Resumo das linhas" });
    expect(within(resumo).getByText("Linhas em uso").nextSibling).toHaveTextContent("3");
    expect(within(resumo).getByText("Sem utilizador").nextSibling).toHaveTextContent("1");
    const custo = within(resumo).getByText("Custo mensal").closest("div") as HTMLElement;
    expect(custo.textContent).toMatch(/25,50/);
    expect(custo.textContent).toMatch(/7,00/);
    expect(custo.textContent).not.toMatch(/999/);
  });

  it("uma linha sem utilizador diz «Sem utilizador»; sem os nomes diz «Atribuída»", () => {
    ver([base({ id: "n2", numero: "+351912000002", atribuida: false, pessoaNome: null, pessoaId: null }), base({ pessoaNome: null, pessoaId: null })]);
    const sem = screen.getByRole("button", { name: /\+351 912 000 002/ });
    expect(within(sem).getByText("Sem utilizador")).toBeInTheDocument();
    const comUm = screen.getByRole("button", { name: /\+351 912 345 678/ });
    expect(within(comUm).getByText("Atribuída")).toBeInTheDocument();
  });

  it("o utilizador que não é quem tem o aparelho leva um aviso, aqui na lista", () => {
    ver([base({ utilizadorDiferente: true })]);
    expect(screen.getByText("Não é quem tem o telemóvel")).toBeInTheDocument();
    cleanup();
    ver([base({ utilizadorDiferente: false })]);
    expect(screen.queryByText("Não é quem tem o telemóvel")).not.toBeInTheDocument();
    cleanup();
    ver([base({ utilizadorDiferente: null })]);
    expect(screen.queryByText("Não é quem tem o telemóvel")).not.toBeInTheDocument();
  });

  it("sem ativos.custos.view não há mensalidade nem custo mensal: nada com «€» nem a palavra «custo»", () => {
    const { container } = ver([base({ mensalidade: null, moeda: null })], false);
    expect(container.textContent).not.toMatch(/€|custo/i);
    expect(screen.queryByText("por mês")).not.toBeInTheDocument();
  });

  it("uma linha cancelada ou suspensa diz-se, e a cancelada não mostra mensalidade", () => {
    ver([base({ estado: "suspensa" }), base({ id: "n4", numero: "+351912000004", estado: "cancelada", canceladaEm: "2026-01-01", mensalidade: 30 })]);
    expect(screen.getByText("Suspensa")).toBeInTheDocument();
    expect(screen.getByText("Cancelada")).toBeInTheDocument();
    const cancelada = screen.getByRole("button", { name: /\+351 912 000 004/ });
    expect(cancelada.textContent).not.toMatch(/30/);
  });
});
