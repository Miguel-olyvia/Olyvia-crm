// P8: a faixa dos alertas do património no topo dos Ativos (e o aviso no detalhe de um ativo). Só aparece com alertas; ícone E texto (nunca só cor); cada alerta é um botão quando o
// ecrã o sabe abrir (o separador das licenças ou das viaturas, ou o ativo), e texto simples quando não. Mostra os mais urgentes e conta os restantes.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { FaixaAlertasPatrimonio, AvisosAlertaAtivo, MAXIMO_VISIVEIS } from "./FaixaAlertasPatrimonio";
import type { AlertaPatrimonio } from "./lib/alertasPatrimonio";

const alerta = (extra: Partial<AlertaPatrimonio> = {}): AlertaPatrimonio => ({
  alvoTipo: "licenca", alvoId: "L1", marco: "renovacao_15", referencia: "2026-12-10", dias: 10, n: null, nome: "Microsoft 365", ...extra,
});

function ver(alertas: readonly AlertaPatrimonio[], opcoes: { aba?: (a: string) => void; ativo?: (id: string, el: HTMLElement) => void } = {}) {
  return render(
    <LanguageProvider>
      <FaixaAlertasPatrimonio alertas={alertas} aoAbrirAba={opcoes.aba} aoAbrirAtivo={opcoes.ativo} />
    </LanguageProvider>,
  );
}

beforeEach(() => window.localStorage.setItem("language", "pt"));
afterEach(cleanup);

describe("FaixaAlertasPatrimonio", () => {
  it("sem alertas não mostra nada", () => {
    const { container } = ver([]);
    expect(container).toBeEmptyDOMElement();
  });

  it("com alertas é uma faixa com papel de estado, um título que conta os alertas e uma linha por alerta com o nome e os dias", () => {
    ver([alerta(), alerta({ alvoTipo: "viatura", alvoId: "V1", marco: "inspecao_30", nome: "AA-11-BB", dias: 1 })]);
    const faixa = screen.getByTestId("faixa-alertas-patrimonio");
    expect(faixa).toHaveAttribute("role", "status");
    expect(within(faixa).getByText("2 avisos do património")).toBeInTheDocument();
    expect(within(faixa).getByText(/Microsoft 365/)).toBeInTheDocument();
    expect(within(faixa).getByText(/Renovação da licença/)).toBeInTheDocument();
    expect(within(faixa).getByText(/daqui a 10 dias/)).toBeInTheDocument();
    expect(within(faixa).getByText(/AA-11-BB/)).toBeInTheDocument();
    expect(within(faixa).getByText(/amanhã/)).toBeInTheDocument();
  });

  it("no singular diz «1 aviso do património»", () => {
    ver([alerta()]);
    expect(screen.getByText("1 aviso do património")).toBeInTheDocument();
  });

  it("uma renovação em atraso diz há quantos dias, e os lugares por usar dizem quantos (singular e plural)", () => {
    ver([alerta({ marco: "renovacao_atrasada", dias: -3, alvoId: "L2", nome: "Adobe" }), alerta({ marco: "lugares_livres_30", dias: null, n: 1, alvoId: "L3", nome: "Slack" }), alerta({ marco: "lugares_livres_30", dias: null, n: 4, alvoId: "L4", nome: "Zoom" })]);
    expect(screen.getByText(/Adobe.*há 3 dias/)).toBeInTheDocument();
    expect(screen.getByText(/Slack.*1 lugar sem ninguém/)).toBeInTheDocument();
    expect(screen.getByText(/Zoom.*4 lugares sem ninguém/)).toBeInTheDocument();
  });

  it("mostra os mais urgentes primeiro e, acima do máximo, diz quantos ficaram de fora", () => {
    const muitos = Array.from({ length: MAXIMO_VISIVEIS + 3 }, (_, i) => alerta({ alvoId: `L${i}`, nome: `Lic ${i}`, dias: 50 - i }));
    ver(muitos);
    const faixa = screen.getByTestId("faixa-alertas-patrimonio");
    expect(within(faixa).getAllByRole("listitem")).toHaveLength(MAXIMO_VISIVEIS);
    expect(within(faixa).getByText("e mais 3")).toBeInTheDocument();
    // O de menos dias (o último da lista de entrada) entra nos visíveis.
    expect(within(faixa).getByText(/Lic 7/)).toBeInTheDocument();
    expect(within(faixa).queryByText(/Lic 0\b/)).not.toBeInTheDocument();
  });

  it("uma licença ou uma viatura abre o separador, com o botão que o ecrã dá", () => {
    const aba = vi.fn();
    ver([alerta(), alerta({ alvoTipo: "viatura", alvoId: "V1", marco: "viatura_fim_30", nome: "BB-22-CC", dias: 20 })], { aba });
    fireEvent.click(screen.getByRole("button", { name: /Microsoft 365/ }));
    expect(aba).toHaveBeenLastCalledWith("licencas");
    fireEvent.click(screen.getByRole("button", { name: /BB-22-CC/ }));
    expect(aba).toHaveBeenLastCalledWith("viaturas");
  });

  it("um ativo abre-se pelo identificador, com o botão que o abriu (para devolver o foco)", () => {
    const ativo = vi.fn();
    ver([alerta({ alvoTipo: "ativo", alvoId: "A1", marco: "garantia_30", nome: "Portátil Ana", dias: 12 })], { ativo });
    const botao = screen.getByRole("button", { name: /Portátil Ana/ });
    fireEvent.click(botao);
    expect(ativo).toHaveBeenCalledWith("A1", botao);
  });

  it("sem quem os abra (quem só vê licenças) os alertas são texto simples, sem botões", () => {
    ver([alerta(), alerta({ alvoTipo: "ativo", alvoId: "A1", marco: "garantia_30", nome: "Portátil Ana" })]);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByText(/Portátil Ana/)).toBeInTheDocument();
  });

  it("não mostra custos, valores nem emails: só o nome, a família e os dias", () => {
    ver([alerta()]);
    expect(screen.getByTestId("faixa-alertas-patrimonio").textContent).not.toMatch(/€|EUR|USD|@/);
  });
});

describe("AvisosAlertaAtivo (no detalhe do ativo)", () => {
  it("sem alertas não mostra nada; com alertas mostra um aviso por alerta, com o marco no identificador de teste", () => {
    const { container, rerender } = render(<LanguageProvider><AvisosAlertaAtivo alertas={[]} /></LanguageProvider>);
    expect(container).toBeEmptyDOMElement();
    rerender(<LanguageProvider><AvisosAlertaAtivo alertas={[alerta({ alvoTipo: "ativo", alvoId: "A1", marco: "garantia_30", nome: "Portátil Ana", dias: 7 }), alerta({ alvoTipo: "ativo", alvoId: "A1", marco: "revisao_30", nome: "Portátil Ana", dias: 2 })]} /></LanguageProvider>);
    expect(screen.getByTestId("detalhe-alerta-garantia_30")).toHaveTextContent(/Garantia a terminar.*daqui a 7 dias/);
    expect(screen.getByTestId("detalhe-alerta-revisao_30")).toHaveTextContent(/Revisão a fazer.*daqui a 2 dias/);
  });
});
