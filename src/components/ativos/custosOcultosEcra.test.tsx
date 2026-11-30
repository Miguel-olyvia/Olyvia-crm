// P1 do plano dos Ativos: a lista e os totais com uma resposta SEM as chaves de custo (quem não tem ativos.custos.view). Mostram «Sem
// permissão para ver custos» e nunca 0, NaN nem um valor inventado. Com permissão, a lista e os totais ficam como estavam.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { ListaAtivos } from "./ListaAtivos";
import { TotaisGrupo } from "./TotaisGrupo";
import { ativoDaLinha, type Ativo } from "./lib/tipos";
import { totaisAtivos } from "./lib/resumoAtivo";

const COMPRADO = { id: "a1", grupo: "estrutura", tipo: "mobiliario", nome: "Mesa grande", codigo: "AT-1", data_compra: "2026-01-15", vida_meses: 12, forma_aquisicao: "comprado", estado: "ativo", ligado: false };
const ALUGADO = { id: "a2", grupo: "estrutura", tipo: "eletronica", nome: "Impressora", codigo: "AT-2", forma_aquisicao: "alugado", inicio_aluguer: "2026-01-01", fim_aluguer: "2026-12-31", estado: "ativo", ligado: false };

const ativo = (l: Record<string, unknown>): Ativo => {
  const a = ativoDaLinha(l);
  if (!a) throw new Error("linha sem ativo");
  return a;
};

const SEM_CUSTOS = [ativo(COMPRADO), ativo(ALUGADO)];
const COM_CUSTOS = [ativo({ ...COMPRADO, valor_compra: 1200, valor_residual: 0, manutencao_ano: 0 }), ativo({ ...ALUGADO, renda_mensal: 45 })];

const norm = (s: string | null) => (s ?? "").replace(/\p{Zs}/gu, " ");

beforeEach(() => { window.localStorage.setItem("language", "pt"); });
afterEach(() => cleanup());

function lista(ativos: readonly Ativo[], podeVerCustos: boolean) {
  return render(
    <LanguageProvider>
      <ListaAtivos grupo="estrutura" ativos={ativos} mes="2026-06" rhOculto={false} aoAbrir={() => undefined} podeVerCustos={podeVerCustos} />
    </LanguageProvider>,
  );
}

describe("ListaAtivos sem ativos.custos.view", () => {
  it("em vez do valor atual e da renda diz «Sem permissão para ver custos», sem 0, NaN nem euros", () => {
    const { container } = lista(SEM_CUSTOS, false);
    expect(screen.getAllByText("Sem permissão para ver custos")).toHaveLength(2);
    expect(screen.queryByTestId("valor-atual")).toBeNull();
    expect(screen.queryByTestId("valor-renda")).toBeNull();
    const texto = norm(container.textContent);
    expect(texto).not.toMatch(/NaN|Infinity|undefined/);
    expect(texto).not.toMatch(/\d[\d\s.]*,\d{2}\s*€/);
  });

  it("o nome e o código continuam à vista, e a linha continua a abrir o detalhe", () => {
    lista(SEM_CUSTOS, false);
    expect(screen.getByRole("button", { name: "Ver detalhe de Mesa grande" })).toBeInTheDocument();
    expect(screen.getByText(/AT-1/)).toBeInTheDocument();
  });

  it("o comprado não mostra a vida (depende do valor); o alugado mostra o fim do contrato (é uma data, não um custo)", () => {
    lista(SEM_CUSTOS, false);
    expect(screen.queryByText(/Sem prazo|Amortizado/i)).toBeNull();
    expect(screen.getByText(/12\/2026/)).toBeInTheDocument();
  });

  it("com ativos.custos.view mostra os valores como antes", () => {
    lista(COM_CUSTOS, true);
    expect(screen.queryByText("Sem permissão para ver custos")).toBeNull();
    expect(norm(screen.getByTestId("valor-atual").textContent)).toBe("600,00 €");
    expect(norm(screen.getByTestId("valor-renda").textContent)).toContain("45,00 €");
  });

  it("sem a prop (os usos antigos) continua a mostrar os valores", () => {
    render(
      <LanguageProvider>
        <ListaAtivos grupo="estrutura" ativos={COM_CUSTOS} mes="2026-06" rhOculto={false} aoAbrir={() => undefined} />
      </LanguageProvider>,
    );
    expect(screen.getByTestId("valor-atual")).toBeInTheDocument();
  });
});

function totais(ativos: readonly Ativo[], podeVerCustos: boolean, grupo: "estrutura" | "pessoa" = "estrutura") {
  return render(
    <LanguageProvider>
      <TotaisGrupo grupo={grupo} totais={totaisAtivos(ativos, "2026-06")} podeVerCustos={podeVerCustos} parado={0} livres={3} />
    </LanguageProvider>,
  );
}

describe("TotaisGrupo sem ativos.custos.view", () => {
  it("o valor atual, a compra, o amortizado e as rendas desaparecem e fica a mensagem; a quantidade continua", () => {
    const { container } = totais(SEM_CUSTOS, false);
    expect(screen.getByText("Sem permissão para ver custos")).toBeInTheDocument();
    expect(screen.queryByTestId("total-atual")).toBeNull();
    expect(screen.queryByTestId("total-compra")).toBeNull();
    expect(screen.queryByTestId("total-amortizado")).toBeNull();
    expect(screen.queryByTestId("total-rendas")).toBeNull();
    expect(screen.queryByTestId("total-parado")).toBeNull();
    expect(screen.getByTestId("total-quantidade")).toHaveTextContent("2");
    const texto = norm(container.textContent);
    expect(texto).not.toMatch(/NaN|Infinity|undefined/);
    expect(texto).not.toMatch(/\d[\d\s.]*,\d{2}\s*€/);
  });

  it("em Pessoas os livres continuam (não são um custo)", () => {
    totais(SEM_CUSTOS, false, "pessoa");
    expect(screen.getByText("3")).toBeInTheDocument();
  });

  it("com ativos.custos.view mostra o valor atual e a compra", () => {
    totais(COM_CUSTOS, true);
    expect(screen.queryByText("Sem permissão para ver custos")).toBeNull();
    expect(norm(screen.getByTestId("total-atual").textContent)).toBe("600,00 €");
    expect(norm(screen.getByTestId("total-compra").textContent)).toBe("1200,00 €");
  });
});

describe("TotaisGrupo sem ativos.custos.view: as legendas do que os totais contam", () => {
  const PARCIAL = "Totais parciais: a lista foi cortada.";
  const SO_EM_USO = "Os totais contam só os ativos em uso.";

  function totaisComLegendas(parcial: boolean, soEmUso: boolean) {
    return render(
      <LanguageProvider>
        <TotaisGrupo grupo="estrutura" totais={totaisAtivos(SEM_CUSTOS, "2026-06")} podeVerCustos={false} parcial={parcial} soEmUso={soEmUso} />
      </LanguageProvider>,
    );
  }

  it("a lista cortada nos 2000 diz que a quantidade é parcial", () => {
    totaisComLegendas(true, false);
    expect(screen.getByText(PARCIAL)).toBeInTheDocument();
    expect(screen.queryByText(SO_EM_USO)).toBeNull();
  });

  it("com «Todos» ou «Desativados» diz que a quantidade conta só os ativos em uso", () => {
    totaisComLegendas(false, true);
    expect(screen.getByText(SO_EM_USO)).toBeInTheDocument();
    expect(screen.queryByText(PARCIAL)).toBeNull();
  });

  it("as duas condições juntas mostram as duas legendas, e continua sem valores", () => {
    totaisComLegendas(true, true);
    expect(screen.getByText(PARCIAL)).toBeInTheDocument();
    expect(screen.getByText(SO_EM_USO)).toBeInTheDocument();
    expect(screen.queryByTestId("total-atual")).toBeNull();
  });

  it("sem nenhuma das duas condições não aparece legenda", () => {
    totaisComLegendas(false, false);
    expect(screen.queryByText(PARCIAL)).toBeNull();
    expect(screen.queryByText(SO_EM_USO)).toBeNull();
  });
});
