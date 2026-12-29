import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";

const fila = vi.hoisted(() => ({ valor: {} as Record<string, unknown> }));
const pedidos = vi.hoisted(() => ({ valor: { estado: "pronto", dados: [] as unknown[] } }));
vi.mock("@/hooks/useTranslation", () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ hasPermission: () => true }) }));
vi.mock("@/hooks/useFilaDeTrabalho", () => ({ useFilaDeTrabalho: () => fila.valor }));
vi.mock("@/components/bms/rh/dadosRh", () => ({ lerTudo: vi.fn(), useLeitura: () => ({ ...pedidos.valor, reler: vi.fn() }) }));

import { FecharReabrirMes } from "./FecharReabrirMes";

const TUDO_LIDO = { horas_extra: "ok", justificacoes: "ok", desvios: "ok", desvios_a_validar: "ok" };
const base = { aCarregar: false, itens: [] as unknown[], fontes: TUDO_LIDO, periodo: { de: "2027-01-01", ate: "2027-01-31" } };
const aoFechar = vi.fn(async () => null);
const abrir = (intervalo = { de: "2026-12-01", ate: "2026-12-31" }) => {
  render(<MemoryRouter><FecharReabrirMes mes="2026-12" periodo={{ estado: "aberto" }} podeGerir aGravar={false} aoAbrir={vi.fn()} aoFechar={aoFechar} intervalo={intervalo} /></MemoryRouter>);
  fireEvent.click(screen.getByRole("button", { name: "rhFluxosC.proc.fecho.fechar" }));
  return screen.getByRole("button", { name: "rhFluxosC.proc.fecho.fechar" }) as HTMLButtonElement;
};
beforeEach(() => { aoFechar.mockClear(); fila.valor = { ...base }; pedidos.valor = { estado: "pronto", dados: [] }; });

describe("fechar o mês com coisas por decidir", () => {
  it("sem pendências fecha logo", async () => {
    const botao = abrir();
    await waitFor(() => expect(botao.disabled).toBe(false));
    fireEvent.click(botao);
    await waitFor(() => expect(aoFechar).toHaveBeenCalledTimes(1));
  });
  it("com pendências diz quais são e só fecha com o visto", () => {
    fila.valor = { ...base, itens: [{ tipo: "alerta", data: "2026-12-03" }, { tipo: "alerta", data: "2026-12-04" }] };
    const botao = abrir();
    expect(screen.getByText("2 dias com o ponto por esclarecer")).toBeTruthy();
    expect(botao.disabled).toBe(true);
    fireEvent.click(screen.getByRole("checkbox"));
    expect(botao.disabled).toBe(false);
  });
  it("uma leitura que falhou, ou um mês antigo, não passa por «sem pendências»", () => {
    fila.valor = { ...base, fontes: { ...TUDO_LIDO, desvios: "erro" } };
    expect(abrir().disabled).toBe(true);
    expect(screen.getByText(/Não foi possível ver todas/)).toBeTruthy();
  });
  it("um mês que a lista do ponto já não cobre também pede o visto", () => {
    expect(abrir({ de: "2026-10-01", ate: "2026-10-31" }).disabled).toBe(true);
  });
});
