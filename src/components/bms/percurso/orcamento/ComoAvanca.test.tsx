import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ gravar: vi.fn(), trouxe: { gere: true, pessoas: [{ id: "p", nome: "Ana Silva", empresa: "BM24" }], escritas: [], aumentos: [] } as unknown }));
vi.mock("@/hooks/bms/useTrouxeBms", () => ({ useTrouxe: () => ({ data: m.trouxe }), useGravarTrouxe: () => ({ mutate: m.gravar, isPending: false }) }));
import { ComoAvanca } from "./ComoAvanca";
const base = { negocioId: "n", combinado: false, mudar: vi.fn(), quem: "", escrever: vi.fn(), contacto: "Rita Exemplo", inicio: "2027-01-01", unico: false, ajuste: false, podeCombinar: true };

describe("como avança o orçamento de quem já é cliente", () => {
  it("vai para o portal, a não ser que se diga que está combinado", () => {
    const { rerender } = render(<ComoAvanca {...base} />); expect(screen.getByRole("button", { name: /Enviar para o portal/ })).toHaveAttribute("aria-pressed", "true"); expect(screen.queryByLabelText(/Quem disse que sim/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Já está combinado/ })); expect(base.mudar).toHaveBeenCalledWith(true);
    rerender(<ComoAvanca {...base} combinado ajuste />); fireEvent.click(screen.getByRole("button", { name: "Foi Rita Exemplo" })); expect(base.escrever).toHaveBeenCalledWith("Rita Exemplo"); expect(screen.getByText(/1 de janeiro de 2027/)).toBeInTheDocument(); expect(screen.getByText(/acaba na véspera/)).toBeInTheDocument();
  });
  it("sem o SQL não oferece o que ainda não dá, mas deixa dizer quem conseguiu", () => {
    render(<ComoAvanca {...base} podeCombinar={false} />); expect(screen.queryByRole("button", { name: /Já está combinado/ })).toBeNull();
    fireEvent.change(screen.getByLabelText(/Quem conseguiu isto/), { target: { value: "ana" } }); fireEvent.click(screen.getByRole("button", { name: /Ana Silva/ })); expect(m.gravar).toHaveBeenCalledWith({ negocio: "n", quem: "p" });
  });
});
