import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PessoaDaCasa } from "./regrasPessoal";
const f = vi.hoisted(() => ({ gravar: vi.fn(), ir: vi.fn(), mudar: vi.fn(), aviso: vi.fn() }));
vi.mock("@/hooks/bms/usePessoalBms", () => ({ useAcertarTecnico: () => ({ mutateAsync: f.gravar, isPending: false }) }));
vi.mock("@/hooks/bms/useBms", () => ({ mensagemErro: (e: Error) => e.message }));
vi.mock("@/hooks/use-toast", () => ({ toast: f.aviso }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ companies: [{ id: "c", name: "BMClean Beta" }, { id: "m", name: "BMG Services Beta" }], activeCompany: { id: "m" }, setActiveCompany: f.mudar }) }));
vi.mock("react-router-dom", async (o) => ({ ...(await o<object>()), useNavigate: () => f.ir }));
import { PessoasProntas } from "./PessoasProntas";
const p = (x: Partial<PessoaDaCasa> = {}): PessoaDaCasa => ({ id: "a", nome: "Ana Um", empresa_id: "c", empresa: "BMClean", na_mae: false, cargo: "Limpeza", cargo_tecnico: true, saida: null, recebe: true, conta: true, fornecedor: false,
  oficios: ["Vidros"], oficios_da_funcao: ["Vidros"], zona: "Lisboa", telefone: null, email: null, custo: true, horario: true, pode_editar: true, ...x });
const abrir = (l: PessoaDaCasa[]) => render(<MemoryRouter><PessoasProntas pessoas={l} empresas={[{ id: "c", nome: "BMClean" }]} estrelas={new Map()} /></MemoryRouter>);
beforeEach(() => { for (const x of Object.values(f)) x.mockReset(); f.gravar.mockResolvedValue(null); });

describe("PessoasProntas", () => {
  it("guarda a zona e as especialidades, também a que ficou escrita por juntar", async () => {
    abrir([p()]);
    fireEvent.click(screen.getByRole("button", { name: /Ana Um/ }));
    fireEvent.change(screen.getByLabelText("Zona"), { target: { value: " Porto " } });
    fireEvent.change(screen.getByLabelText("Especialidades"), { target: { value: "AVAC" } });
    fireEvent.click(screen.getByRole("button", { name: "Gravar" }));
    await waitFor(() => expect(f.gravar).toHaveBeenCalledWith({ pessoa: "a", zona: "Porto", oficios: ["Vidros", "AVAC"] }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });
  it("um erro fica à vista, com a janela aberta", async () => {
    f.gravar.mockRejectedValue(new Error("Sem permissão."));
    abrir([p()]);
    fireEvent.click(screen.getByRole("button", { name: /Ana Um/ }));
    fireEvent.click(screen.getByRole("button", { name: "Gravar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Sem permissão.");
  });
  it("leva à ficha na empresa certa", () => {
    abrir([p({ conta: false })]);
    fireEvent.click(screen.getByRole("button", { name: /Ana Um/ }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /Criar o acesso/ }));
    expect(f.mudar).toHaveBeenCalledWith({ id: "c", name: "BMClean Beta" });
    expect(f.ir).toHaveBeenCalledWith("/rh-exemplo/pessoas/a");
  });
  it("numa empresa que a conta não abre, avisa e não sai do sítio", () => {
    abrir([p({ conta: false, empresa_id: "z", empresa: "Outra" })]);
    fireEvent.click(screen.getByRole("button", { name: /Ana Um/ }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /Criar o acesso/ }));
    expect(f.ir).not.toHaveBeenCalled();
    expect(f.aviso).toHaveBeenCalled();
  });
  it("sem permissão só se vê", () => {
    abrir([p({ pode_editar: false })]);
    fireEvent.click(screen.getByRole("button", { name: /Ana Um/ }));
    expect(screen.queryByRole("button", { name: "Gravar" })).toBeNull();
    expect(screen.queryByLabelText("Zona")).toBeNull();
  });
});
