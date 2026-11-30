// «Por devolver» com linhas (P5): a linha aberta de quem sai aparece à parte do ativo, da licença e da frota (nunca com uma ligação para um ativo que não existe), com as
// ações «Devolver linha» e «Reatribuir» só para quem edita linhas; as linhas que o utilizador não pode ver contam sem dados e dizem a quem pedir.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { PorDevolver } from "@/components/ativos/lib/porDevolver";

const m = vi.hoisted(() => ({ devolver: vi.fn(), opcoes: vi.fn() }));
vi.mock("@/hooks/ativos/useLinhaMutacoes", () => ({
  useLinhaMutacoes: () => ({ devolver: m.devolver, gravar: vi.fn(), cancelar: vi.fn(), atribuir: vi.fn(), definirAparelho: vi.fn() }),
}));
vi.mock("@/hooks/ativos/useLinhas", () => ({ useLinhasOpcoes: (ligado: boolean) => m.opcoes(ligado) }));
vi.mock("@/hooks/ativos/useLicencaMutacoes", () => ({
  useLicencaMutacoes: () => ({ fecharLugar: vi.fn(), gravar: vi.fn(), cancelar: vi.fn(), atribuirLugar: vi.fn(), gravarRefaturacao: vi.fn() }),
}));
vi.mock("@/hooks/ativos/useLicencas", () => ({ useLicencasOpcoes: () => ({ opcoes: null, aCarregar: false, falhou: false }) }));

import { ItensPorDevolver, ListaPorDevolver } from "./ListaPorDevolver";

const ITEM_LINHA = { origem: "linha" as const, itemId: "at1", refId: "n1", codigo: "+351912345678", nome: "NOS · Tarifário Empresas 15", desde: "2026-01-02" };
const ITEM_ATIVO = { origem: "ativo" as const, itemId: "i1", refId: "a1", codigo: "NIKE-IT-LAP-26-0001", nome: "Portátil Dell", desde: "2026-06-01" };
const pessoa = (o: Record<string, unknown> = {}) => ({
  pessoaId: "p1", nome: "Ana Silva", saidaPrevista: "2026-12-09", origem: "fim_contrato" as const, diasRestantes: 12, vinculoId: "v1", nItens: 2,
  itens: [ITEM_ATIVO, ITEM_LINHA], ocultos: { licenca: 0, linha: 0, frota: 0 }, ...o,
});
const dados = (pessoas: unknown[]): PorDevolver => ({ hoje: "2026-11-27", dias: 90, detalhe: true, totalPessoas: pessoas.length, totalItens: 2, pessoas: pessoas as PorDevolver["pessoas"] });

function ver(d: PorDevolver, podeGerirLinhas: boolean) {
  return render(
    <LanguageProvider>
      <MemoryRouter><ListaPorDevolver dados={d} ligacaoFrota podeGerirLinhas={podeGerirLinhas} /></MemoryRouter>
    </LanguageProvider>,
  );
}

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  m.devolver.mockReset().mockResolvedValue({ ok: true });
  m.opcoes.mockReset().mockReturnValue({ opcoes: { pessoas: [{ id: "p1", nome: "Ana Silva" }, { id: "p2", nome: "Rui Costa" }], aparelhos: [] }, aCarregar: false, falhou: false });
});
afterEach(cleanup);

describe("a linha na lista por devolver", () => {
  it("aparece como «Linha», com o número e o plano, e sem nenhuma ligação para um ativo", () => {
    ver(dados([pessoa()]), true);
    const linha = screen.getByText("NOS · Tarifário Empresas 15").closest("li") as HTMLElement;
    expect(within(linha).getByText("Linha")).toBeInTheDocument();
    expect(within(linha).getByText("+351 912 345 678")).toBeInTheDocument();
    expect(within(linha).queryByRole("link")).not.toBeInTheDocument();
    // O ativo ao lado continua como «Ativo».
    const ativo = screen.getByText("Portátil Dell").closest("li") as HTMLElement;
    expect(within(ativo).getByText("Ativo")).toBeInTheDocument();
  });

  it("quem edita linhas vê «Devolver linha» e «Reatribuir» só nas linhas", () => {
    ver(dados([pessoa()]), true);
    expect(screen.getByRole("button", { name: "Devolver a linha NOS · Tarifário Empresas 15" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reatribuir a linha NOS · Tarifário Empresas 15" })).toBeInTheDocument();
    expect(screen.getAllByRole("button")).toHaveLength(2);
  });

  it("quem não edita linhas não vê nenhuma ação", () => {
    ver(dados([pessoa()]), false);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("«Devolver linha» abre o diálogo e devolve a atribuição certa (o id do item é o da atribuição)", async () => {
    ver(dados([pessoa()]), true);
    fireEvent.click(screen.getByRole("button", { name: "Devolver a linha NOS · Tarifário Empresas 15" }));
    const dialogo = await screen.findByRole("dialog", { name: "Devolver linha" });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Devolver linha" }));
    await waitFor(() => expect(m.devolver).toHaveBeenCalledWith("at1", expect.objectContaining({ motivo: "devolvida", novaPessoaId: null })));
  });

  it("«Reatribuir» abre o diálogo com as outras pessoas (sem a que sai) e reatribui", async () => {
    ver(dados([pessoa()]), true);
    fireEvent.click(screen.getByRole("button", { name: "Reatribuir a linha NOS · Tarifário Empresas 15" }));
    const dialogo = await screen.findByRole("dialog", { name: "Reatribuir linha" });
    // As opções da base trazem a pessoa que sai (Ana Silva): o diálogo não a oferece, só as outras.
    expect(within(dialogo).queryByRole("option", { name: "Ana Silva" })).not.toBeInTheDocument();
    expect(within(dialogo).getByRole("option", { name: "Rui Costa" })).toBeInTheDocument();
    fireEvent.change(within(dialogo).getByLabelText("Nova pessoa"), { target: { value: "p2" } });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Reatribuir" }));
    await waitFor(() => expect(m.devolver).toHaveBeenCalledWith("at1", expect.objectContaining({ motivo: "reatribuida", novaPessoaId: "p2" })));
  });

  it("os itens de uma só pessoa (o diálogo de Terminar do RH) têm as mesmas ações", () => {
    render(
      <LanguageProvider>
        <MemoryRouter><ItensPorDevolver itens={[ITEM_LINHA]} ligacaoFrota={false} nome="Ana Silva" podeGerirLinhas pessoaId="p1" /></MemoryRouter>
      </LanguageProvider>,
    );
    expect(screen.getByRole("button", { name: "Devolver a linha NOS · Tarifário Empresas 15" })).toBeInTheDocument();
  });
});

describe("as linhas que o utilizador não pode ver", () => {
  it("contam sem dados e dizem a quem pedir (uma e várias)", () => {
    ver(dados([pessoa({ itens: [], nItens: 1, ocultos: { licenca: 0, linha: 1, frota: 0 } })]), false);
    expect(screen.getByText(/1 linha por devolver/)).toBeInTheDocument();
    cleanup();
    ver(dados([pessoa({ itens: [], nItens: 3, ocultos: { licenca: 0, linha: 3, frota: 0 } })]), false);
    expect(screen.getByText(/3 linhas por devolver/)).toBeInTheDocument();
  });

  it("as de licenças e de linhas dizem-se à parte", () => {
    ver(dados([pessoa({ itens: [], nItens: 3, ocultos: { licenca: 2, linha: 1, frota: 0 } })]), false);
    expect(screen.getByText(/1 linha por devolver/)).toBeInTheDocument();
    expect(screen.getByText(/2 licenças por libertar/)).toBeInTheDocument();
  });
});
