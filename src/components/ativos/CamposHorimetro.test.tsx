// P3: o horímetro manual da ficha de uma máquina de serviço. Mostra, por baixo, a última leitura vinda das requisições (só se lê, não se altera) ou diz
// porque não a mostra: a carregar, sem leituras, ou não lida. Num registo novo (sem máquina) não há requisições e o texto não as promete.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { DETALHES_VAZIOS, type DetalhesFicha } from "./lib/detalhesAtivo";

const m = vi.hoisted(() => ({ requisicoes: vi.fn() }));
vi.mock("@/hooks/ativos/useRequisicoesMaquina", () => ({ useRequisicoesMaquina: (...a: unknown[]) => m.requisicoes(...a) }));

import { CamposHorimetro } from "./CamposHorimetro";

const saida = (horas: number | null, em: string) => ({ saidaEm: em, horimetroSaida: horas, regressoEm: null, horimetroRegresso: null });
const mudar = vi.fn();

function abrir(props: { ativoId?: string | null; detalhes?: Partial<DetalhesFicha> } = {}) {
  return render(
    <LanguageProvider>
      <CamposHorimetro detalhes={{ ...DETALHES_VAZIOS, ...props.detalhes }} mudar={mudar} erro={() => null} ativoId={props.ativoId === undefined ? "a1" : props.ativoId} />
    </LanguageProvider>,
  );
}

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  mudar.mockReset();
  m.requisicoes.mockReset().mockReturnValue({ requisicoes: [], aCarregar: false, indisponivel: false, truncado: false });
});
afterEach(cleanup);

describe("CamposHorimetro", () => {
  it("mostra a última leitura das requisições, com as horas e o dia, e diz que não se altera aqui", () => {
    m.requisicoes.mockReturnValue({ requisicoes: [saida(100, "2026-05-01T09:00:00Z"), saida(1234.5, "2026-06-02T08:00:00Z")], aCarregar: false, indisponivel: false, truncado: false });
    abrir();
    expect(m.requisicoes).toHaveBeenCalledWith("a1", true);
    const linha = screen.getByTestId("horimetro-requisicoes");
    expect(linha).toHaveTextContent("Última leitura das requisições: 1234,5 h (02/06/2026)");
    expect(linha).toHaveTextContent("Não se altera aqui");
  });

  it("a leitura das requisições está ligada ao campo das horas (aria-describedby)", () => {
    m.requisicoes.mockReturnValue({ requisicoes: [saida(10, "2026-05-01T09:00:00Z")], aCarregar: false, indisponivel: false, truncado: false });
    abrir();
    expect(screen.getByLabelText(/^Horímetro/).getAttribute("aria-describedby") ?? "").toContain(screen.getByTestId("horimetro-requisicoes").id);
  });

  it("sem leituras nas requisições, diz-o (em vez de prometer uma leitura que não há)", () => {
    abrir();
    expect(screen.getByTestId("horimetro-requisicoes")).toHaveTextContent("Ainda não há leituras nas requisições desta máquina.");
  });

  it("enquanto lê as requisições diz que está a ler; se não as conseguiu ler diz-o", () => {
    m.requisicoes.mockReturnValue({ requisicoes: [], aCarregar: true, indisponivel: false, truncado: false });
    abrir();
    expect(screen.getByTestId("horimetro-requisicoes")).toHaveTextContent("A ler as requisições…");
    cleanup();
    m.requisicoes.mockReturnValue({ requisicoes: [], aCarregar: false, indisponivel: true, truncado: false });
    abrir();
    expect(screen.getByTestId("horimetro-requisicoes")).toHaveTextContent("Não foi possível ler as requisições.");
  });

  it("num registo novo (sem máquina) não pede requisições nem as menciona", () => {
    abrir({ ativoId: null });
    expect(m.requisicoes).not.toHaveBeenCalled();
    expect(screen.queryByTestId("horimetro-requisicoes")).not.toBeInTheDocument();
    expect(screen.queryByText(/requisições/)).not.toBeInTheDocument();
  });

  it("escrever as horas e a data continua a mexer só no formulário", () => {
    abrir();
    fireEvent.change(screen.getByLabelText(/^Horímetro/), { target: { value: "55" } });
    expect(mudar).toHaveBeenCalledWith({ horimetroHoras: "55" });
    fireEvent.change(screen.getByLabelText(/^Data da leitura/), { target: { value: "2026-06-01" } });
    expect(mudar).toHaveBeenCalledWith({ horimetroEm: "2026-06-01" });
  });
});
