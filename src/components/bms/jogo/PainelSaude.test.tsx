import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { SaudeEdificio } from "./regrasSaude";

const estado: { saude: SaudeEdificio | null; isLoading: boolean; error: unknown } = { saude: null, isLoading: false, error: null };
vi.mock("@/hooks/bms/useSaudeBms", () => ({ useSaudeDoEdificio: () => estado }));
const tocar = vi.fn();
vi.mock("./som", () => ({ tocar: (s: string) => tocar(s) }));

import { PainelSaude } from "./PainelSaude";

const base = (ganha: boolean): SaudeEdificio => ({
  valor: 72,
  estrelas: 3,
  partes: { emDia: 80, problemas: 60, inventario: 50 },
  barras: {},
  porPiso: { RC: 90, "1": 55 },
  contagens: { ativos: 4, verdes: 2, amarelos: 1, vermelhos: 1, semRotina: 0, problemasAbertos: 1 },
  conquistas: [{ id: "olho_atento", nome: "Olho atento", descricao: "d", ganha, progresso: ganha ? 1 : 0 }],
  sugestoes: [{ id: "rotina:a1", ativoId: "a1", texto: "«AVAC» não tem rotina.", pontos: 6, tipo: "rotina" }],
  sequenciaSemanas: 2,
  historico: [{ dia: "2026-12-17", valor: 70 }, { dia: "2026-12-18", valor: 72 }],
});

describe("PainelSaude", () => {
  beforeEach(() => {
    window.localStorage.clear();
    tocar.mockClear();
    estado.saude = null;
    estado.isLoading = false;
    estado.error = null;
  });

  it("mostra o número, a sequência, as contagens da equipa e a saúde por piso", () => {
    estado.saude = base(false);
    render(<PainelSaude edificioId="e1" vista="equipa" />);
    expect(screen.getByText("72")).toBeTruthy();
    expect(screen.getByText("2 semanas seguidas acima de 90")).toBeTruthy();
    expect(screen.getByText("Problemas abertos")).toBeTruthy();
    expect(screen.getByText("Saúde por piso")).toBeTruthy();
  });

  it("na vista do cliente não mostra as contagens internas e o «Pedir» chama aoPedir", () => {
    estado.saude = base(false);
    const aoPedir = vi.fn();
    render(<PainelSaude edificioId="e1" vista="cliente" aoPedir={aoPedir} />);
    expect(screen.queryByText("Problemas abertos")).toBeNull();
    expect(screen.getByText("A saúde do seu edifício")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Pedir: / }));
    expect(aoPedir).toHaveBeenCalledTimes(1);
  });

  it("tocar numa sugestão com ativo chama aoEscolherAtivo", () => {
    estado.saude = base(false);
    const escolher = vi.fn();
    render(<PainelSaude edificioId="e1" vista="equipa" aoEscolherAtivo={escolher} />);
    fireEvent.click(screen.getByRole("button", { name: /AVAC/ }));
    expect(escolher).toHaveBeenCalledWith("a1");
  });

  it("na primeira visita não festeja; quando uma conquista passa a ganha, toca o som uma vez", () => {
    estado.saude = base(false);
    const { rerender } = render(<PainelSaude edificioId="e1" vista="cliente" />);
    expect(tocar).not.toHaveBeenCalled();
    estado.saude = base(true);
    rerender(<PainelSaude edificioId="e1" vista="cliente" />);
    expect(tocar).toHaveBeenCalledWith("conquista");
    expect(screen.getByText("Nova conquista: Olho atento!")).toBeTruthy();
    estado.saude = { ...base(true) };
    rerender(<PainelSaude edificioId="e1" vista="cliente" />);
    expect(tocar).toHaveBeenCalledTimes(1);
  });

  it("edifício sem ativos: convite ao levantamento", () => {
    estado.saude = { ...base(false), contagens: { ativos: 0, verdes: 0, amarelos: 0, vermelhos: 0, semRotina: 0, problemasAbertos: 0 } };
    render(<PainelSaude edificioId="e1" vista="equipa" />);
    expect(screen.getByText(/Comece pelo levantamento/)).toBeTruthy();
  });
});
