import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ trouxe: null as unknown, mudar: vi.fn(), tirar: vi.fn(), rever: vi.fn() }));
vi.mock("@/hooks/bms/useHistoricoBms", () => ({ useRenovarContrato: () => ({ mutateAsync: m.rever, isPending: false }) }));
vi.mock("@/hooks/bms/useTrouxeBms", () => ({ useTrouxe: () => ({ data: m.trouxe }), useMudarAvenca: () => ({ mutateAsync: m.mudar, isPending: false }), useDesmarcarAvenca: () => ({ mutate: m.tirar, isPending: false }) }));
import type { Contrato } from "@/lib/bms/tiposOperacao";
import { AvencaDoContrato } from "./MudarAvenca";
const c = { id: "k", titulo: "Avença anual", estado: "ativo", tem_avenca: true, valor_avenca: 1000, periodicidade_pagamento: "Mensal", data_inicio: "2026-01-01", data_fim: null } as Contrato;
const dados = { gere: true, pessoas: [{ id: "p", nome: "Ana Silva", empresa: "BM24" }], escritas: [], aumentos: [] };
vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
beforeEach(() => { m.trouxe = dados; m.mudar.mockReset().mockResolvedValue("a"); m.tirar.mockReset(); });
describe("mudar a avença", () => {
  it("marca o valor novo com quem o conseguiu", async () => {
    render(<AvencaDoContrato contrato={c} />); fireEvent.click(screen.getByRole("button", { name: "Mudar a avença" }));
    fireEvent.click(screen.getByRole("button", { name: "Marcar" })); expect(m.mudar).not.toHaveBeenCalled(); expect(screen.getByRole("alert")).toHaveTextContent(/valor novo/);
    fireEvent.click(screen.getByRole("button", { name: "+5 %" })); fireEvent.change(screen.getByLabelText(/Quem conseguiu/), { target: { value: "ana" } }); fireEvent.click(screen.getByRole("button", { name: /Ana Silva/ }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Marcar" })); }); expect(m.mudar.mock.calls[0]![0]).toMatchObject({ contrato: "k", valor: 1050, quem: "p" }); expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("mudar também os serviços abre o orçamento aqui; com vários edifícios só se muda o valor", async () => {
    const abrir = vi.fn(); m.rever.mockResolvedValue("n9");
    const { rerender } = render(<AvencaDoContrato contrato={c} abrir={abrir} />); fireEvent.click(screen.getByRole("button", { name: "Mudar a avença" }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Mudar também os serviços/ })); }); expect(m.rever).toHaveBeenCalledWith("k"); expect(abrir).toHaveBeenCalledWith("n9"); expect(screen.queryByRole("dialog")).toBeNull();
    rerender(<AvencaDoContrato contrato={c} abrir={abrir} varios />); fireEvent.click(screen.getByRole("button", { name: "Mudar a avença" })); expect(screen.queryByRole("button", { name: /Mudar também os serviços/ })).toBeNull(); expect(screen.getByText(/vários edifícios/)).toBeInTheDocument();
  });
  it("numa descida não há quem ganhe", async () => {
    render(<AvencaDoContrato contrato={c} />); fireEvent.click(screen.getByRole("button", { name: "Mudar a avença" })); fireEvent.click(screen.getByRole("button", { name: "+5 %" }));
    fireEvent.change(screen.getByLabelText(/Quem conseguiu/), { target: { value: "ana" } }); fireEvent.click(screen.getByRole("button", { name: /Ana Silva/ })); fireEvent.change(screen.getByLabelText(/Valor novo/), { target: { value: "900" } });
    expect(screen.queryByText(/Quem conseguiu/)).toBeNull(); await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Marcar" })); }); expect(m.mudar.mock.calls[0]![0]).toMatchObject({ valor: 900, quem: null });
  });
  it("com uma marcada mostra-a e deixa tirar; sem o SQL ou num trabalho de uma vez não aparece nada", () => {
    m.trouxe = { ...dados, aumentos: [{ id: "a", contrato_id: "k", antes: 1000, depois: 1100, desde: "2027-01-01", aplicado: false, nota: null }] };
    const { container, rerender } = render(<AvencaDoContrato contrato={c} />); expect(screen.getByText(/1 de janeiro de 2027/)).toBeInTheDocument(); fireEvent.click(screen.getByRole("button", { name: "Tirar" })); expect(m.tirar).toHaveBeenCalled(); expect(screen.queryByRole("button", { name: "Mudar a avença" })).toBeNull();
    rerender(<AvencaDoContrato contrato={{ ...c, periodicidade_pagamento: "Única" }} />); expect(container).toBeEmptyDOMElement(); m.trouxe = null; rerender(<AvencaDoContrato contrato={{ ...c }} />); expect(container).toBeEmptyDOMElement();
  });
});
