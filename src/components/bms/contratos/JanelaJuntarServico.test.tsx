import { act, fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
const m = vi.hoisted(() => ({ gravar: vi.fn() }));
vi.mock("@/hooks/bms/useBms", () => ({ useGravarNegocio: () => ({ mutateAsync: m.gravar, isPending: false }) }));
import type { Cliente, Edificio, Negocio } from "@/lib/bms/tipos";
import { JanelaJuntarServico } from "./JanelaJuntarServico";
import { negociosAAndar, tituloDoServico } from "./regrasContratos";
const cliente = { id: "c", nome: "Colégio", contacto_nome: "Ana", contacto_email: null, contacto_telefone: "210" } as Cliente;
const ed = (id: string, nome: string) => ({ id, nome, morada: null }) as Edificio;
const abrir = (edificios: Edificio[]) => { const criado = vi.fn(); render(<JanelaJuntarServico cliente={cliente} edificios={edificios} fechar={vi.fn()} criado={criado} />); return criado; };
const continuar = () => act(async () => { fireEvent.click(screen.getByRole("button", { name: "Continuar" })); });
vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
beforeEach(() => { m.gravar.mockReset().mockResolvedValue({ id: "n" }); });

describe("juntar um serviço a quem já é cliente", () => {
  it("com um só edifício não o pergunta, e segue para o levantamento", async () => {
    const criado = abrir([ed("e", "Sede")]); await continuar(); expect(screen.getByRole("alert")).toHaveTextContent("Escolhe pelo menos um serviço."); expect(m.gravar).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Limpeza" })); await continuar();
    expect(m.gravar.mock.calls[0]![0].dados).toMatchObject({ titulo: "Limpeza: Sede", cliente_id: "c", edificio_id: "e", servicos: ["limpeza"], fase: "orcamento", contacto_nome: "Ana" }); expect(criado).toHaveBeenCalledWith({ id: "n" }, false);
  });
  it("com vários, é preciso dizer qual; e pode ser uma só vez", async () => {
    const criado = abrir([ed("e", "Sede"), ed("f", "Loja")]); fireEvent.click(screen.getByRole("button", { name: "Limpeza" })); await continuar(); expect(screen.getByRole("alert")).toHaveTextContent("Escolhe o edifício.");
    fireEvent.click(screen.getByRole("button", { name: "Loja" })); fireEvent.click(screen.getByRole("button", { name: /Uma só vez/ })); await continuar(); expect(m.gravar.mock.calls[0]![0].dados.edificio_id).toBe("f"); expect(criado).toHaveBeenCalledWith({ id: "n" }, true);
  });
  it("sem edifícios cria na mesma: o levantamento pergunta onde é. Se a gravação falha, a janela fica", async () => {
    m.gravar.mockRejectedValueOnce(new Error("x")); const criado = abrir([]); fireEvent.click(screen.getByRole("button", { name: "Limpeza" })); await continuar(); expect(criado).not.toHaveBeenCalled(); expect(screen.getByRole("dialog")).toBeInTheDocument();
    await continuar(); expect(m.gravar.mock.calls[1]![0].dados).toMatchObject({ titulo: "Limpeza: Colégio" }); expect("edificio_id" in m.gravar.mock.calls[1]![0].dados).toBe(false);
  });
  it("o nome e o que ainda está a andar", () => {
    expect(tituloDoServico(["manutencao", "limpeza"], "Sede")).toBe("Limpeza e manutenção: Sede");
    const n = (id: string, x: Partial<Negocio>) => ({ id, fase: "orcamento", ...x }) as Negocio;
    expect(negociosAAndar([n("a", {}), n("b", { fase: "perdido" }), n("c", { fase: "em_servico" }), n("d", { renovado_por: "a" }), n("e", { fase: "contrato" })]).map((x) => x.id)).toEqual(["a", "e"]);
  });
});
