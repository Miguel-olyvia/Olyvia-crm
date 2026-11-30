// «Libertar lugar» e «Reatribuir» (P4): fecha um lugar de licença aberto, com a data e, ao reatribuir, a pessoa nova. Chama só rpc_licenca_lugar_fechar (simulada):
// o motivo, a data e a pessoa nova seguem para a base, os erros dela aparecem traduzidos, e a meio da gravação o diálogo não fecha.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { hojeLocal } from "@/lib/hr/custoBase";

const m = vi.hoisted(() => ({ fechar: vi.fn(), opcoes: vi.fn() }));
vi.mock("@/hooks/ativos/useLicencaMutacoes", () => ({
  useLicencaMutacoes: () => ({ fecharLugar: m.fechar, gravar: vi.fn(), cancelar: vi.fn(), atribuirLugar: vi.fn(), gravarRefaturacao: vi.fn() }),
}));
vi.mock("@/hooks/ativos/useLicencas", () => ({
  useLicencasOpcoes: (ligado: boolean) => m.opcoes(ligado),
}));

import { FecharLugarDialogo, type LugarAFechar } from "./FecharLugarDialogo";

const LUGAR: LugarAFechar = { id: "g1", descricao: "Microsoft 365", desde: "2026-01-02", pessoaAtualId: "p1" };
const OPCOES = {
  pessoas: [{ id: "p1", nome: "Ana Silva" }, { id: "p2", nome: "Rui Costa" }],
  dispositivos: [], responsaveis: [], empresasGrupo: [],
};

const aoFechar = vi.fn();
const aoFeito = vi.fn();
function abrir(modo: "libertar" | "reatribuir", lugar: LugarAFechar | null = LUGAR) {
  return render(
    <LanguageProvider>
      <FecharLugarDialogo lugar={lugar} modo={modo} aoFechar={aoFechar} aoFeito={aoFeito} />
    </LanguageProvider>,
  );
}
const campoData = () => screen.getByLabelText("Data") as HTMLInputElement;
const escolherPessoa = (id: string) => fireEvent.change(screen.getByLabelText("Nova pessoa"), { target: { value: id } });

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  m.fechar.mockReset().mockResolvedValue({ ok: true, id: "g1" });
  m.opcoes.mockReset().mockReturnValue({ opcoes: OPCOES, aCarregar: false, falhou: false });
  aoFechar.mockReset();
  aoFeito.mockReset();
});
afterEach(cleanup);

describe("FecharLugarDialogo", () => {
  it("não mostra nada sem lugar", () => {
    abrir("libertar", null);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("libertar: diz o produto, pede só a data (hoje por omissão) e não pede pessoa nem lê as opções", () => {
    abrir("libertar");
    expect(screen.getByRole("dialog", { name: "Libertar lugar" })).toBeInTheDocument();
    expect(screen.getByText(/Microsoft 365/)).toBeInTheDocument();
    expect(campoData().value).toBe(hojeLocal());
    expect(screen.queryByLabelText("Nova pessoa")).not.toBeInTheDocument();
    // As opções (pessoas) só se leem ao reatribuir.
    expect(m.opcoes).toHaveBeenLastCalledWith(false);
  });

  it("libertar: confirma com o motivo «libertado», a data e nenhuma pessoa nova; depois avisa e fecha", async () => {
    abrir("libertar");
    fireEvent.click(screen.getByRole("button", { name: "Libertar lugar" }));
    await waitFor(() => expect(m.fechar).toHaveBeenCalledTimes(1));
    expect(m.fechar).toHaveBeenCalledWith("g1", { data: hojeLocal(), motivo: "libertado", novaPessoaId: null });
    await waitFor(() => expect(aoFechar).toHaveBeenCalled());
    expect(aoFeito).toHaveBeenCalledWith({ modo: "libertar", descricao: "Microsoft 365" });
  });

  it("reatribuir: lista as pessoas sem a que já tem o lugar, e sem escolher uma não chama a base e põe o erro no campo", async () => {
    abrir("reatribuir");
    expect(m.opcoes).toHaveBeenLastCalledWith(true);
    const nomes = [...(screen.getByLabelText("Nova pessoa") as HTMLSelectElement).options].map((o) => o.textContent);
    expect(nomes).toContain("Rui Costa");
    expect(nomes).not.toContain("Ana Silva");
    fireEvent.click(screen.getByRole("button", { name: "Reatribuir" }));
    expect(await screen.findByText("Escolha a pessoa que fica com o lugar.")).toBeInTheDocument();
    expect(screen.getByLabelText("Nova pessoa")).toHaveAttribute("aria-invalid", "true");
    expect(m.fechar).not.toHaveBeenCalled();
  });

  it("reatribuir: confirma com o motivo «reatribuido» e a pessoa nova", async () => {
    abrir("reatribuir");
    escolherPessoa("p2");
    fireEvent.click(screen.getByRole("button", { name: "Reatribuir" }));
    await waitFor(() => expect(m.fechar).toHaveBeenCalledWith("g1", { data: hojeLocal(), motivo: "reatribuido", novaPessoaId: "p2" }));
    await waitFor(() => expect(aoFeito).toHaveBeenCalledWith({ modo: "reatribuir", descricao: "Microsoft 365" }));
  });

  it("a data não pode ser futura nem anterior ao início do lugar: o erro fica no campo e a base não é chamada", async () => {
    abrir("libertar");
    fireEvent.change(campoData(), { target: { value: "2020-01-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Libertar lugar" }));
    expect(await screen.findByText(/anterior ao início do lugar/)).toBeInTheDocument();
    expect(campoData()).toHaveAttribute("aria-invalid", "true");
    fireEvent.change(campoData(), { target: { value: "2999-01-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Libertar lugar" }));
    expect(await screen.findByText("Indique uma data válida, que não seja futura.")).toBeInTheDocument();
    expect(m.fechar).not.toHaveBeenCalled();
  });

  it("um erro da base aparece traduzido, o diálogo fica aberto e nada avisa de «feito»", async () => {
    m.fechar.mockResolvedValue({ ok: false, codigo: "ATV71", mensagem: "Este lugar já estava fechado." });
    abrir("libertar");
    fireEvent.click(screen.getByRole("button", { name: "Libertar lugar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Este lugar já estava fechado.");
    expect(aoFechar).not.toHaveBeenCalled();
    expect(aoFeito).not.toHaveBeenCalled();
  });

  it("reatribuir: a lista de pessoas diz «a carregar» ou que não foi possível ler, ligado ao campo", () => {
    m.opcoes.mockReturnValue({ opcoes: null, aCarregar: true, falhou: false });
    const a = abrir("reatribuir");
    const carregar = screen.getByText("A carregar…");
    expect(screen.getByLabelText("Nova pessoa").getAttribute("aria-describedby") ?? "").toContain(carregar.id);
    expect(screen.getByLabelText("Nova pessoa")).toHaveAttribute("aria-busy", "true");
    a.unmount();
    m.opcoes.mockReturnValue({ opcoes: null, aCarregar: false, falhou: true });
    abrir("reatribuir");
    const falhou = screen.getByText(/Não foi possível ler a lista/);
    expect(screen.getByLabelText("Nova pessoa").getAttribute("aria-describedby") ?? "").toContain(falhou.id);
  });

  it("a meio da gravação os botões ficam desligados (uma só chamada, mesmo com dois cliques)", async () => {
    let acabar: (v: unknown) => void = () => undefined;
    m.fechar.mockReturnValue(new Promise((r) => { acabar = r; }));
    abrir("libertar");
    const confirmar = screen.getByRole("button", { name: "Libertar lugar" });
    fireEvent.click(confirmar);
    fireEvent.click(confirmar);
    await waitFor(() => expect(confirmar).toBeDisabled());
    expect(screen.getByRole("button", { name: "Cancelar" })).toBeDisabled();
    expect(m.fechar).toHaveBeenCalledTimes(1);
    acabar({ ok: true });
    await waitFor(() => expect(aoFechar).toHaveBeenCalled());
  });
});
