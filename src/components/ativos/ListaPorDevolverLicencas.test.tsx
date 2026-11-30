// «Por devolver» com licenças (P4): o lugar de licença aberto de quem sai aparece à parte do ativo e da frota (nunca com uma ligação para um ativo que não
// existe), com as ações «Libertar lugar» e «Reatribuir» só para quem edita licenças; os itens que o utilizador não pode ver contam sem dados e dizem a quem pedir.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { PorDevolver } from "@/components/ativos/lib/porDevolver";

const m = vi.hoisted(() => ({ fechar: vi.fn(), opcoes: vi.fn() }));
vi.mock("@/hooks/ativos/useLicencaMutacoes", () => ({
  useLicencaMutacoes: () => ({ fecharLugar: m.fechar, gravar: vi.fn(), cancelar: vi.fn(), atribuirLugar: vi.fn(), gravarRefaturacao: vi.fn() }),
}));
vi.mock("@/hooks/ativos/useLicencas", () => ({ useLicencasOpcoes: (ligado: boolean) => m.opcoes(ligado) }));

import { ItensPorDevolver, ListaPorDevolver } from "./ListaPorDevolver";

const ITEM_LICENCA = { origem: "licenca" as const, itemId: "g1", refId: "l1", codigo: null, nome: "Microsoft 365", desde: "2026-01-02" };
const ITEM_ATIVO = { origem: "ativo" as const, itemId: "i1", refId: "a1", codigo: "NIKE-IT-LAP-26-0001", nome: "Portátil Dell", desde: "2026-06-01" };
const pessoa = (o: Record<string, unknown> = {}) => ({
  pessoaId: "p1", nome: "Ana Silva", saidaPrevista: "2026-12-09", origem: "fim_contrato" as const, diasRestantes: 12, vinculoId: "v1", nItens: 2,
  itens: [ITEM_ATIVO, ITEM_LICENCA], ocultos: { licenca: 0, linha: 0, frota: 0 }, ...o,
});
const dados = (pessoas: unknown[]): PorDevolver => ({ hoje: "2026-11-27", dias: 90, detalhe: true, totalPessoas: pessoas.length, totalItens: 2, pessoas: pessoas as PorDevolver["pessoas"] });

function ver(d: PorDevolver, podeGerirLicencas: boolean) {
  return render(
    <LanguageProvider>
      <MemoryRouter><ListaPorDevolver dados={d} ligacaoFrota podeGerirLicencas={podeGerirLicencas} /></MemoryRouter>
    </LanguageProvider>,
  );
}

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  m.fechar.mockReset().mockResolvedValue({ ok: true });
  m.opcoes.mockReset().mockReturnValue({ opcoes: { pessoas: [{ id: "p2", nome: "Rui Costa" }], dispositivos: [], responsaveis: [], empresasGrupo: [] }, aCarregar: false, falhou: false });
});
afterEach(cleanup);

describe("o lugar de licença na lista por devolver", () => {
  it("aparece como «Licença», com o produto e sem código, e sem nenhuma ligação para um ativo", () => {
    ver(dados([pessoa()]), true);
    const linha = screen.getByText("Microsoft 365").closest("li") as HTMLElement;
    expect(within(linha).getByText("Licença")).toBeInTheDocument();
    expect(within(linha).queryByRole("link")).not.toBeInTheDocument();
    // O ativo ao lado continua como «Ativo».
    const ativo = screen.getByText("Portátil Dell").closest("li") as HTMLElement;
    expect(within(ativo).getByText("Ativo")).toBeInTheDocument();
  });

  it("quem edita licenças vê «Libertar lugar» e «Reatribuir» só nos lugares de licença", () => {
    ver(dados([pessoa()]), true);
    expect(screen.getByRole("button", { name: "Libertar lugar de Microsoft 365" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reatribuir lugar de Microsoft 365" })).toBeInTheDocument();
    expect(screen.getAllByRole("button")).toHaveLength(2);
  });

  it("quem não edita licenças não vê nenhuma ação", () => {
    ver(dados([pessoa()]), false);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("«Libertar lugar» abre o diálogo e liberta o lugar certo", async () => {
    ver(dados([pessoa()]), true);
    fireEvent.click(screen.getByRole("button", { name: "Libertar lugar de Microsoft 365" }));
    const dialogo = await screen.findByRole("dialog", { name: "Libertar lugar" });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Libertar lugar" }));
    await waitFor(() => expect(m.fechar).toHaveBeenCalledWith("g1", expect.objectContaining({ motivo: "libertado", novaPessoaId: null })));
  });

  it("«Reatribuir» abre o diálogo com as outras pessoas (sem a que sai)", async () => {
    ver(dados([pessoa()]), true);
    fireEvent.click(screen.getByRole("button", { name: "Reatribuir lugar de Microsoft 365" }));
    const dialogo = await screen.findByRole("dialog", { name: "Reatribuir lugar" });
    fireEvent.change(within(dialogo).getByLabelText("Nova pessoa"), { target: { value: "p2" } });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Reatribuir" }));
    await waitFor(() => expect(m.fechar).toHaveBeenCalledWith("g1", expect.objectContaining({ motivo: "reatribuido", novaPessoaId: "p2" })));
  });

  it("os itens de uma só pessoa (o diálogo de Terminar do RH) têm as mesmas ações", () => {
    render(
      <LanguageProvider>
        <MemoryRouter><ItensPorDevolver itens={[ITEM_LICENCA]} ligacaoFrota nome="Ana Silva" podeGerirLicencas pessoaId="p1" /></MemoryRouter>
      </LanguageProvider>,
    );
    expect(screen.getByRole("button", { name: "Libertar lugar de Microsoft 365" })).toBeInTheDocument();
  });
});

describe("o foco e o aviso depois de libertar um lugar na saída", () => {
  const OUTRA = { origem: "licenca" as const, itemId: "g2", refId: "l2", codigo: null, nome: "Figma", desde: "2026-02-02" };
  const arvore = (itens: unknown[]) => (
    <LanguageProvider>
      <MemoryRouter><ItensPorDevolver itens={itens as never} ligacaoFrota nome="Ana Silva" podeGerirLicencas pessoaId="p1" /></MemoryRouter>
    </LanguageProvider>
  );

  it("libertar o primeiro leva o foco ao lugar seguinte, e o aviso (role=status) diz «Lugar libertado.»", async () => {
    const r = render(arvore([ITEM_LICENCA, OUTRA]));
    fireEvent.click(screen.getByRole("button", { name: "Libertar lugar de Microsoft 365" }));
    m.fechar.mockImplementation(async () => { r.rerender(arvore([OUTRA])); return { ok: true }; });
    fireEvent.click(within(await screen.findByRole("dialog", { name: "Libertar lugar" })).getByRole("button", { name: "Libertar lugar" }));
    const aviso = await screen.findByText("Lugar libertado.");
    expect(aviso).toHaveAttribute("role", "status");
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole("button", { name: "Libertar lugar de Figma" })));
  });

  it("libertar o último leva o foco ao aviso, que fica à vista", async () => {
    const r = render(arvore([ITEM_LICENCA]));
    fireEvent.click(screen.getByRole("button", { name: "Libertar lugar de Microsoft 365" }));
    m.fechar.mockImplementation(async () => { r.rerender(arvore([])); return { ok: true }; });
    fireEvent.click(within(await screen.findByRole("dialog", { name: "Libertar lugar" })).getByRole("button", { name: "Libertar lugar" }));
    const aviso = await screen.findByText("Lugar libertado.");
    await waitFor(() => expect(document.activeElement).toBe(aviso));
  });

  it("reatribuir diz «Lugar reatribuído.»", async () => {
    const r = render(arvore([ITEM_LICENCA, OUTRA]));
    fireEvent.click(screen.getByRole("button", { name: "Reatribuir lugar de Microsoft 365" }));
    m.fechar.mockImplementation(async () => { r.rerender(arvore([OUTRA])); return { ok: true }; });
    const dialogo = await screen.findByRole("dialog", { name: "Reatribuir lugar" });
    fireEvent.change(within(dialogo).getByLabelText("Nova pessoa"), { target: { value: "p2" } });
    fireEvent.click(within(dialogo).getByRole("button", { name: "Reatribuir" }));
    expect(await screen.findByText("Lugar reatribuído.")).toHaveAttribute("role", "status");
  });

  it("desistir (Cancelar) não muda o foco para a lista nem deixa aviso", async () => {
    render(arvore([ITEM_LICENCA, OUTRA]));
    const botao = screen.getByRole("button", { name: "Libertar lugar de Microsoft 365" });
    botao.focus();
    fireEvent.click(botao);
    fireEvent.click(within(await screen.findByRole("dialog", { name: "Libertar lugar" })).getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.queryByText("Lugar libertado.")).not.toBeInTheDocument();
    await waitFor(() => expect(document.activeElement).toBe(botao));
  });
});

describe("os itens que o utilizador não pode ver", () => {
  it("uma pessoa que só tem licenças escondidas continua na lista, e diz a quem pedir", () => {
    ver(dados([pessoa({ itens: [], nItens: 1, ocultos: { licenca: 1, linha: 0, frota: 0 } })]), false);
    expect(screen.getByText("Ana Silva")).toBeInTheDocument();
    expect(screen.getByText("1 licença por libertar: peça a quem gere as licenças.")).toBeInTheDocument();
    expect(screen.getByText("1 item por devolver")).toBeInTheDocument();
  });

  it("o plural e a frota dizem a quem pedir (a quem gere a Frota)", () => {
    ver(dados([pessoa({ itens: [], nItens: 3, ocultos: { licenca: 2, linha: 0, frota: 1 } })]), false);
    expect(screen.getByText("2 licenças por libertar: peça a quem gere as licenças.")).toBeInTheDocument();
    expect(screen.getByText("1 viatura por devolver: peça a quem gere a Frota.")).toBeInTheDocument();
  });

  it("sem itens escondidos não aparece nenhum aviso", () => {
    ver(dados([pessoa()]), true);
    expect(screen.queryByText(/por libertar: peça/)).not.toBeInTheDocument();
    expect(screen.queryByText(/por devolver: peça/)).not.toBeInTheDocument();
  });
});
