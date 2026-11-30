// A lista de licenças (P4): o produto, o modelo, os lugares contratados, em uso e livres, a renovação e, só com ativos.custos.view, o custo mensal e o custo
// dos lugares livres POR MOEDA (sem converter). Sem custos nada disso aparece: nem um euro, nem a palavra «custo».
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { LicencaLista } from "./lib/licencas";
import { ListaLicencas } from "./ListaLicencas";

const base = (o: Partial<LicencaLista> = {}): LicencaLista => ({
  id: "l1", produto: "Microsoft 365", fabricante: "Microsoft", modelo: "por_utilizador", lugaresContratados: 4, emUso: 3, livres: 1, periodicidade: "anual",
  proximaRenovacao: "2027-06-01", renovacaoAutomatica: true, meioPagamento: null, estado: "ativa", canceladaEm: null, notas: null, responsavelUserId: null, responsavelNome: "Rui Costa",
  fornecedorId: null, fornecedorNome: null, revendedorId: null, revendedorNome: null, custoUnitario: 132, moeda: "EUR", ...o,
});
const RUNWAY = base({ id: "l2", produto: "Runway", fabricante: null, modelo: "conta_empresa", lugaresContratados: null, emUso: 0, livres: null, periodicidade: "mensal", proximaRenovacao: "2026-11-01", renovacaoAutomatica: false, custoUnitario: 35, moeda: "USD", responsavelNome: null });
const CANCELADA = base({ id: "l3", produto: "Licença antiga", estado: "cancelada", canceladaEm: "2026-01-01", custoUnitario: 999, proximaRenovacao: null });

const aoAbrir = vi.fn();
function ver(licencas: LicencaLista[], podeVerCustos: boolean) {
  return render(
    <LanguageProvider>
      <ListaLicencas licencas={licencas} podeVerCustos={podeVerCustos} hoje="2026-11-30" aoAbrir={aoAbrir} />
    </LanguageProvider>,
  );
}

beforeEach(() => { window.localStorage.setItem("language", "pt"); aoAbrir.mockReset(); });
afterEach(cleanup);

describe("ListaLicencas com custos", () => {
  it("cada licença mostra o produto, o fabricante, o modelo e os lugares em uso e livres", () => {
    ver([base(), RUNWAY], true);
    const linha = screen.getByRole("button", { name: /Microsoft 365/ });
    expect(within(linha).getByText("Microsoft")).toBeInTheDocument();
    expect(within(linha).getByText("Por utilizador")).toBeInTheDocument();
    expect(within(linha).getByText("3 de 4 em uso")).toBeInTheDocument();
    expect(within(linha).getByText("1 livre")).toBeInTheDocument();
    const runway = screen.getByRole("button", { name: /Runway/ });
    expect(within(runway).getByText("Conta da empresa")).toBeInTheDocument();
    expect(within(runway).queryByText(/em uso/)).not.toBeInTheDocument();
  });

  it("o custo mensal de cada licença: 132 EUR por lugar por ano x 4 = 44 EUR por mês; Runway 35 USD por mês, em separado", () => {
    ver([base(), RUNWAY], true);
    expect(within(screen.getByRole("button", { name: /Microsoft 365/ })).getByText(/44,00\s*€/)).toBeInTheDocument();
    expect(within(screen.getByRole("button", { name: /Runway/ })).getByText(/35,00\s*US\$/)).toBeInTheDocument();
  });

  it("o resumo soma por moeda sem converter, e diz quanto custam os lugares livres; as canceladas não entram", () => {
    ver([base(), RUNWAY, CANCELADA], true);
    const resumo = screen.getByRole("region", { name: "Resumo das licenças" });
    expect(within(resumo).getByText("4")).toBeInTheDocument();
    expect(within(resumo).getByText(/44,00\s*€/)).toBeInTheDocument();
    expect(within(resumo).getByText(/35,00\s*US\$/)).toBeInTheDocument();
    expect(within(resumo).getByText(/11,00\s*€/)).toBeInTheDocument();
    expect(resumo.textContent).not.toMatch(/999/);
  });

  it("a renovação mostra a data, o estado e se é automática; vencida e a vencer destacam-se", () => {
    ver([base(), RUNWAY], true);
    const ms = screen.getByRole("button", { name: /Microsoft 365/ });
    expect(within(ms).getByText(/01\/06\/2027/)).toBeInTheDocument();
    expect(within(ms).getByText("Automática")).toBeInTheDocument();
    expect(within(ms).getByText("Em dia")).toBeInTheDocument();
    expect(within(screen.getByRole("button", { name: /Runway/ })).getByText("Vencida")).toBeInTheDocument();
  });

  it("uma licença cancelada diz-se cancelada e não conta nos lugares nem no custo", () => {
    ver([base(), CANCELADA], true);
    expect(within(screen.getByRole("button", { name: /Licença antiga/ })).getByText("Cancelada")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Resumo das licenças" }).textContent).not.toMatch(/999/);
  });
});

describe("ListaLicencas sem custos", () => {
  const SEM_CUSTO = [base({ custoUnitario: null, moeda: null }), { ...RUNWAY, custoUnitario: null, moeda: null }];

  it("não mostra valores nem a palavra «custo»: nem na lista, nem no resumo", () => {
    const { container } = ver(SEM_CUSTO, false);
    expect(container.textContent).not.toMatch(/€|\$|US\$/);
    expect(container.textContent).not.toMatch(/custo/i);
    expect(container.textContent).not.toMatch(/\d+,\d{2}/);
  });

  it("mostra mesmo assim os lugares contratados, em uso e livres e a renovação", () => {
    ver(SEM_CUSTO, false);
    const resumo = screen.getByRole("region", { name: "Resumo das licenças" });
    expect(within(resumo).getByText("Lugares contratados")).toBeInTheDocument();
    expect(within(resumo).getByText("Em uso")).toBeInTheDocument();
    expect(within(resumo).getByText("Livres")).toBeInTheDocument();
    expect(within(screen.getByRole("button", { name: /Microsoft 365/ })).getByText("3 de 4 em uso")).toBeInTheDocument();
  });

  it("mesmo que a resposta trouxesse um custo, sem permissão o ecrã não o mostra", () => {
    const { container } = ver([base()], false);
    expect(container.textContent).not.toMatch(/€/);
  });
});

describe("ListaLicencas: abrir", () => {
  it("clicar numa licença abre-a (com o elemento, para devolver o foco ao fechar)", () => {
    ver([base(), RUNWAY], true);
    const linha = screen.getByRole("button", { name: /Runway/ });
    fireEvent.click(linha);
    expect(aoAbrir).toHaveBeenCalledWith(expect.objectContaining({ id: "l2" }), linha);
  });

  it("cada licença é um botão com nome acessível e a lista tem nome", () => {
    ver([base(), RUNWAY], true);
    expect(screen.getByRole("list", { name: "Licenças" })).toBeInTheDocument();
    expect(screen.getAllByRole("button")).toHaveLength(2);
  });
});
