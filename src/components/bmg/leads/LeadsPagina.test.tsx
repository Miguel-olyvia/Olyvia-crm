// BMG-Services (16/12): Leads de edifícios sem base de dados (fase 2). Estrutura do protótipo (herói, KPI, funil com as 11 etapas e os
// 3 resultados, ficha com 7 separadores), estado vazio honesto, ações desativadas «Disponível na fase 2», e a regra do Orçamento:
// só calcula depois da visita, com o botão (desativado) para agendar a visita.
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LeadsPagina } from "./LeadsPagina";
import { COLUNAS_FUNIL, ETAPAS } from "./regrasLeads";

afterEach(cleanup);
const desenhar = () => render(<MemoryRouter><LeadsPagina /></MemoryRouter>);

describe("Leads de edifícios (sem dados)", () => {
  it("herói, KPI a zero, estado vazio honesto e nenhuma lead inventada", () => {
    desenhar();
    expect(screen.getByRole("heading", { level: 1, name: "Leads de edifícios" })).toBeTruthy();
    expect(screen.getByText("0 em curso · 0 em proposta ou depois")).toBeTruthy();
    for (const k of ["Em curso", "MQL e SQL", "Valor mensal em proposta", "Ganhas"]) expect(screen.getAllByText(k).length).toBeGreaterThan(0);
    expect(screen.getByText("Ainda sem leads de edifícios.")).toBeTruthy();
    expect(screen.getByText("As leads chegam na fase 2.")).toBeTruthy();
    expect(document.querySelectorAll("article[data-lead]").length).toBe(0);
  });

  it("o funil tem as 11 etapas pela ordem do manual e as colunas Ganha, Perdida e Reativável, todas vazias", () => {
    desenhar();
    expect(ETAPAS).toHaveLength(11);
    const funil = screen.getByRole("list", { name: "Funil das leads de edifícios" });
    const colunas = within(funil).getAllByRole("listitem");
    expect(colunas.map((c) => c.getAttribute("data-etapa"))).toEqual([...COLUNAS_FUNIL]);
    expect(COLUNAS_FUNIL.slice(-3)).toEqual(["Ganha", "Perdida", "Reativável"]);
    for (const c of colunas) expect(within(c).getByText("Sem leads.")).toBeTruthy();
  });

  it("«Nova lead» desativada com a dica da fase 2; os botões de fase não fazem nada", () => {
    desenhar();
    const b = screen.getByRole("button", { name: /Nova lead/ });
    expect(b.getAttribute("aria-disabled")).toBe("true");
    expect(b.getAttribute("title")).toBe("Disponível na fase 2");
    fireEvent.click(b);
    const fase = Array.from(document.querySelectorAll("button[data-fase]"));
    expect(fase.length).toBeGreaterThan(0);
    expect(fase.every((x) => x.getAttribute("data-fase") === "2" && x.getAttribute("aria-disabled") === "true")).toBe(true);
  });

  it("KPI clicáveis como filtro (aria-pressed) e «Mostrar todas» volta atrás", () => {
    desenhar();
    const mql = screen.getByRole("button", { name: /Mostrar só as leads MQL e SQL/ });
    fireEvent.click(mql);
    expect(mql.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Mostrar todas" }));
    expect(mql.getAttribute("aria-pressed")).toBe("false");
  });

  it("a ficha da lead: jornada em 11 passos e os 7 separadores do protótipo", () => {
    desenhar();
    expect(within(screen.getByRole("list", { name: "Jornada comercial" })).getAllByRole("listitem")).toHaveLength(11);
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual([
      "Resumo", "Qualificação", "Ficha de levantamento", "Diagnóstico", "Orçamento · Método BMG", "Proposta", "Fecho",
    ]);
    expect(screen.getByText("Os 5 campos obrigatórios")).toBeTruthy();
  });

  it("Orçamento: só calcula depois da visita; antes mensagem e «Agendar a visita» desativado; pacotes Good/Better/Best sem dados", () => {
    desenhar();
    fireEvent.click(screen.getByRole("tab", { name: "Orçamento · Método BMG" }));
    const antes = screen.getByTestId("bmg-lead-orcamento-antes-visita");
    expect(within(antes).getByText(/só se calcula depois da visita de levantamento/)).toBeTruthy();
    const agendar = within(antes).getByRole("button", { name: /Agendar a visita de levantamento/ });
    expect(agendar.getAttribute("aria-disabled")).toBe("true");
    for (const p of ["Good", "Better", "Best"]) expect(screen.getByRole("heading", { name: p })).toBeTruthy();
    expect(screen.getAllByText("Sem dados").length).toBe(3);
    expect(screen.queryByText(/€\/mês/)).toBeNull();
  });

  it("Fecho com reativações aos 3, 6 e 12 meses; Proposta nunca por email", () => {
    desenhar();
    fireEvent.click(screen.getByRole("tab", { name: "Fecho" }));
    for (const m of ["3", "6", "12"]) expect(screen.getByText(m, { selector: "b" })).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: "Proposta" }));
    expect(screen.getByText("Nunca se envia uma proposta por email: apresenta-se na R2.")).toBeTruthy();
    expect((screen.getByRole("button", { name: /Enviar por email/ }) as HTMLButtonElement).disabled).toBe(true);
  });
});
