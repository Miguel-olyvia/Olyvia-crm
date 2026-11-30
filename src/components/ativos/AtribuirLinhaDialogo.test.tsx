// «Atribuir linha» (P5): dá a linha a uma pessoa, só por rpc_linha_atribuir (simulada). A pessoa é obrigatória e a data não é futura; um erro da base fica no diálogo, que
// continua aberto; a meio da gravação o diálogo não fecha (nem por Escape nem em Cancelar). As opções só se leem com o diálogo aberto.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { hojeLocal } from "@/lib/hr/custoBase";

const m = vi.hoisted(() => ({ atribuir: vi.fn(), opcoes: vi.fn() }));
vi.mock("@/hooks/ativos/useLinhaMutacoes", () => ({
  useLinhaMutacoes: () => ({ atribuir: m.atribuir, gravar: vi.fn(), cancelar: vi.fn(), devolver: vi.fn(), definirAparelho: vi.fn() }),
}));
vi.mock("@/hooks/ativos/useLinhas", () => ({ useLinhasOpcoes: (ligado: boolean) => m.opcoes(ligado) }));

import { AtribuirLinhaDialogo, type LinhaAAtribuir } from "./AtribuirLinhaDialogo";

const LINHA: LinhaAAtribuir = { id: "n1", descricao: "+351 912 345 678 · Tarifário Empresas 15" };
const aoFechar = vi.fn();
const aoFeito = vi.fn();
const aoFecharFoco = vi.fn();

function abrir(linha: LinhaAAtribuir | null = LINHA) {
  return render(
    <LanguageProvider>
      <AtribuirLinhaDialogo linha={linha} aoFechar={aoFechar} aoFeito={aoFeito} aoFecharFoco={aoFecharFoco} />
    </LanguageProvider>,
  );
}
const dialogo = () => screen.getByRole("dialog", { name: "Atribuir linha" });
const pessoa = () => screen.getByLabelText("Pessoa");
const data = () => screen.getByLabelText(/^Desde/);
const confirmar = () => fireEvent.click(within(dialogo()).getByRole("button", { name: "Atribuir linha" }));
const amanha = (): string => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  m.atribuir.mockReset().mockResolvedValue({ ok: true });
  m.opcoes.mockReset().mockReturnValue({ opcoes: { pessoas: [{ id: "p1", nome: "Ana Silva" }, { id: "p2", nome: "Rui Costa" }], aparelhos: [] }, aCarregar: false, falhou: false });
  aoFechar.mockReset();
  aoFeito.mockReset();
  aoFecharFoco.mockReset();
});
afterEach(cleanup);

describe("AtribuirLinhaDialogo", () => {
  it("fechado não mostra nada e não lê as pessoas", () => {
    abrir(null);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(m.opcoes).not.toHaveBeenCalled();
  });

  it("aberto diz qual é a linha, lê as pessoas (ligado) e pré-preenche a data com hoje", () => {
    abrir();
    expect(dialogo()).toHaveTextContent("+351 912 345 678 · Tarifário Empresas 15");
    expect(m.opcoes).toHaveBeenLastCalledWith(true);
    expect(data()).toHaveValue(hojeLocal());
    expect(within(pessoa()).getByRole("option", { name: "Rui Costa" })).toBeInTheDocument();
  });

  it("sem escolher a pessoa não chama a base, põe o erro no campo e leva-lhe o foco", async () => {
    abrir();
    confirmar();
    expect(await screen.findByText("Escolha a pessoa.")).toBeInTheDocument();
    expect(pessoa()).toHaveAttribute("aria-invalid", "true");
    expect(m.atribuir).not.toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement).toBe(pessoa()));
  });

  it("uma data futura é recusada no campo da data, sem chamar a base", async () => {
    abrir();
    fireEvent.change(pessoa(), { target: { value: "p2" } });
    fireEvent.change(data(), { target: { value: amanha() } });
    confirmar();
    expect(await screen.findByText("A data não pode ser futura.")).toBeInTheDocument();
    expect(data()).toHaveAttribute("aria-invalid", "true");
    expect(m.atribuir).not.toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement).toBe(data()));
  });

  it("uma data que não existe (campo vazio) também é recusada", async () => {
    abrir();
    fireEvent.change(pessoa(), { target: { value: "p2" } });
    fireEvent.change(data(), { target: { value: "" } });
    confirmar();
    expect(await screen.findByText("A data não pode ser futura.")).toBeInTheDocument();
    expect(m.atribuir).not.toHaveBeenCalled();
  });

  it("atribui com a linha, a pessoa e a data, avisa a página e fecha", async () => {
    abrir();
    fireEvent.change(pessoa(), { target: { value: "p2" } });
    fireEvent.change(data(), { target: { value: "2026-01-15" } });
    confirmar();
    await waitFor(() => expect(m.atribuir).toHaveBeenCalledWith("n1", "p2", "2026-01-15"));
    await waitFor(() => expect(aoFeito).toHaveBeenCalledWith({ descricao: LINHA.descricao }));
    expect(aoFechar).toHaveBeenCalledTimes(1);
  });

  it("«Cancelar» fecha sem chamar a base", () => {
    abrir();
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Cancelar" }));
    expect(aoFechar).toHaveBeenCalledTimes(1);
    expect(m.atribuir).not.toHaveBeenCalled();
    expect(aoFeito).not.toHaveBeenCalled();
  });

  it("um erro da base aparece num alerta, o diálogo fica aberto e a página não é avisada", async () => {
    m.atribuir.mockResolvedValue({ ok: false, codigo: "ATV78", campo: null, mensagem: "a linha já tem utilizador." });
    abrir();
    fireEvent.change(pessoa(), { target: { value: "p2" } });
    confirmar();
    expect(await screen.findByRole("alert")).toHaveTextContent("a linha já tem utilizador.");
    expect(aoFechar).not.toHaveBeenCalled();
    expect(aoFeito).not.toHaveBeenCalled();
  });

  it("um erro sem mensagem diz o texto genérico", async () => {
    m.atribuir.mockResolvedValue({ ok: false, codigo: null, campo: null });
    abrir();
    fireEvent.change(pessoa(), { target: { value: "p2" } });
    confirmar();
    expect(await screen.findByRole("alert")).toHaveTextContent("Não foi possível concluir. Tente novamente.");
  });

  it("a lista de pessoas diz «a carregar» ou que não foi possível ler, ligado ao campo", () => {
    m.opcoes.mockReturnValue({ opcoes: null, aCarregar: true, falhou: false });
    const a = abrir();
    expect(screen.getByText("A carregar as pessoas…")).toBeInTheDocument();
    expect(pessoa()).toHaveAttribute("aria-busy", "true");
    a.unmount();
    m.opcoes.mockReturnValue({ opcoes: null, aCarregar: false, falhou: true });
    abrir();
    expect(screen.getByText("Não foi possível ler as pessoas. Tente novamente mais tarde.")).toBeInTheDocument();
  });

  it("a meio da gravação não fecha (nem por Escape nem em Cancelar) e o botão não se repete; depois de gravar avisa e fecha", async () => {
    let resolver: (r: { ok: boolean }) => void = () => {};
    m.atribuir.mockReturnValue(new Promise((r) => { resolver = r; }));
    abrir();
    fireEvent.change(pessoa(), { target: { value: "p2" } });
    confirmar();
    await waitFor(() => expect(within(dialogo()).getByRole("button", { name: "Cancelar" })).toBeDisabled());
    expect(within(dialogo()).getByRole("button", { name: "Atribuir linha" })).toBeDisabled();
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(within(dialogo()).getByRole("button", { name: "Cancelar" }));
    expect(aoFechar).not.toHaveBeenCalled();
    expect(m.atribuir).toHaveBeenCalledTimes(1);
    resolver({ ok: true });
    await waitFor(() => expect(aoFeito).toHaveBeenCalledTimes(1));
    expect(aoFechar).toHaveBeenCalledTimes(1);
  });
});
