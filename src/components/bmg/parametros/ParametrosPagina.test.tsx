// BMG-Services (16/12): Parâmetros do Método BMG sem base de dados (fase 2). Estrutura do protótipo (7 grupos, composição dos
// pacotes Good/Better/Best, validação pela Direção) e a lista de versões; valores a «—» (nenhum valor de exemplo) e ações
// desativadas com «Disponível na fase 2».
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { ParametrosPagina } from "./ParametrosPagina";
import { GRUPOS_PARAMETROS, PACOTES_METODO } from "./regrasParametros";

afterEach(cleanup);
const desenhar = () => render(<MemoryRouter><ParametrosPagina /></MemoryRouter>);

describe("Parâmetros do Método BMG (sem dados)", () => {
  it("cabeçalho e estado vazio honesto", () => {
    desenhar();
    expect(screen.getByRole("heading", { level: 1, name: "Parâmetros do Método BMG" })).toBeTruthy();
    expect(screen.getByText("Ainda sem parâmetros.")).toBeTruthy();
    expect(screen.getByText("Ainda sem versões dos parâmetros.")).toBeTruthy();
    expect(screen.getByText("As versões chegam na fase 2.")).toBeTruthy();
  });

  it("os 7 grupos do protótipo, com todos os campos vazios e desativados (nenhum valor de exemplo)", () => {
    desenhar();
    expect(GRUPOS_PARAMETROS.map((g) => g.titulo)).toEqual([
      "Margens", "Rácios de limpeza (m²/h)", "Custo por perfil (€/h)", "Uplift por nível (% nos salários)", "Cobertura e calendário",
      "Descontos de integração (%)", "Piquete e deslocação",
    ]);
    const grupos = screen.getByTestId("bmg-parametros-grupos");
    for (const g of GRUPOS_PARAMETROS) {
      const s = within(grupos).getByRole("region", { name: g.titulo });
      for (const p of g.parametros) {
        const campo = within(s).getByLabelText(p.rotulo) as HTMLInputElement;
        expect(campo.disabled).toBe(true);
        expect(campo.value).toBe("");
        expect(campo.placeholder).toBe("—");
      }
    }
    expect(grupos.querySelectorAll("[data-parametro]").length).toBe(GRUPOS_PARAMETROS.reduce((a, g) => a + g.parametros.length, 0));
    expect(grupos.textContent ?? "").not.toMatch(/\d+,\d|\b(25|28|30|15)\b/);
  });

  it("composição dos pacotes: Good, Better e Best, o FM sempre, sem composição definida", () => {
    desenhar();
    const lista = screen.getByRole("list", { name: "Composição dos pacotes" });
    const pacotes = within(lista).getAllByRole("listitem");
    expect(pacotes.map((p) => p.getAttribute("data-pacote"))).toEqual([...PACOTES_METODO]);
    for (const p of pacotes) {
      expect(within(p).getByText("Facility Management")).toBeTruthy();
      expect(within(p).getByText("Ainda sem composição definida.")).toBeTruthy();
    }
  });

  it("validação pela Direção vazia e desativada", () => {
    desenhar();
    expect((screen.getByLabelText("Valores validados pela Direção") as HTMLInputElement).disabled).toBe(true);
    expect((screen.getByLabelText("Validado por") as HTMLInputElement).disabled).toBe(true);
  });

  it("as ações que precisam de base de dados estão desativadas com a dica da fase 2 e não fazem nada", () => {
    desenhar();
    for (const nome of [/Nova versão/, /Editar pacotes/, /Validar esta versão/]) {
      const b = screen.getByRole("button", { name: nome });
      expect(b.getAttribute("aria-disabled")).toBe("true");
      expect(b.getAttribute("title")).toBe("Disponível na fase 2");
      fireEvent.click(b);
    }
    expect(screen.getByRole("heading", { level: 1, name: "Parâmetros do Método BMG" })).toBeTruthy();
  });
});
