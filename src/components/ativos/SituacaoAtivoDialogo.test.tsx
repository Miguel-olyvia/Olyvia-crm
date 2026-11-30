// «Mudar situação» de um ativo (P2): em uso, em armazém, em reparação ou a devolver, com uma nota opcional. Um ativo atribuído a uma pessoa não
// vai para armazém daqui (a base recusa com ATV59: devolve-se no RH). As escritas são simuladas.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { Ativo } from "./lib/tipos";

const m = vi.hoisted(() => ({ definir: vi.fn() }));
vi.mock("@/hooks/ativos/useAtivoMutacoes", () => ({
  useAtivoMutacoes: () => ({ definirSituacao: m.definir, criar: vi.fn(), alterar: vi.fn(), desativar: vi.fn(), reativar: vi.fn() }),
}));

import { SituacaoAtivoDialogo } from "./SituacaoAtivoDialogo";

const ATIVO = { id: "a1", nome: "Portátil Ana", grupo: "pessoa", estado: "ativo", situacao: "em_uso", ligado: true } as unknown as Ativo;

const aoFechar = vi.fn();
const aoMudada = vi.fn();
function abrir(ativo: Ativo | null = ATIVO) {
  return render(
    <LanguageProvider>
      <SituacaoAtivoDialogo ativo={ativo} aoFechar={aoFechar} aoMudada={aoMudada} />
    </LanguageProvider>,
  );
}
const radio = (nome: string | RegExp) => screen.getByRole("radio", { name: nome }) as HTMLInputElement;
const confirmar = () => fireEvent.click(screen.getByRole("button", { name: "Guardar situação" }));

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  m.definir.mockReset().mockResolvedValue({ ok: true, id: "a1" });
  aoFechar.mockReset();
  aoMudada.mockReset();
});
afterEach(cleanup);

describe("SituacaoAtivoDialogo", () => {
  it("não mostra nada sem ativo", () => {
    abrir(null);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("abre com as quatro situações como botões de opção, cada uma com a sua legenda, e a atual marcada", () => {
    abrir();
    expect(screen.getByRole("dialog", { name: "Mudar situação" })).toBeInTheDocument();
    expect(screen.getAllByRole("radio")).toHaveLength(4);
    expect(radio(/Em uso/).checked).toBe(true);
    expect(screen.getByText(/Está com alguém ou a ser usado/)).toBeInTheDocument();
    expect(screen.getByText(/Está parado num armazém/)).toBeInTheDocument();
    expect(screen.getByText(/Está numa reparação/)).toBeInTheDocument();
    expect(screen.getByText(/Tem de voltar/)).toBeInTheDocument();
  });

  it("o foco entra no primeiro campo do diálogo (a situação atual)", async () => {
    abrir();
    await waitFor(() => expect(document.activeElement).toBe(radio(/Em uso/)));
  });

  it("um ativo atribuído a uma pessoa não pode ir para armazém: a opção fica desligada e diz porquê", () => {
    abrir();
    expect(radio(/Em armazém/).disabled).toBe(true);
    expect(screen.getByText(/Devolva-o primeiro no RH/)).toBeInTheDocument();
    expect(radio(/Em reparação/).disabled).toBe(false);
  });

  it("um ativo que ninguém tem pode ir para armazém", () => {
    abrir({ ...ATIVO, ligado: false, situacao: "em_armazem" } as Ativo);
    expect(radio(/Em armazém/).disabled).toBe(false);
    expect(radio(/Em armazém/).checked).toBe(true);
  });

  it("guardar a situação de hoje não chama a base e avisa", async () => {
    abrir();
    confirmar();
    expect(await screen.findByRole("alert")).toHaveTextContent("Escolha uma situação diferente da atual");
    expect(m.definir).not.toHaveBeenCalled();
  });

  it("escolher outra situação com nota envia o ativo, a situação e a nota aparada, avisa a página e fecha", async () => {
    abrir();
    fireEvent.click(radio(/Em reparação/));
    fireEvent.change(screen.getByLabelText(/Nota/), { target: { value: "  Ecrã partido  " } });
    confirmar();
    await waitFor(() => expect(m.definir).toHaveBeenCalledTimes(1));
    expect(m.definir).toHaveBeenCalledWith("a1", "em_reparacao", "Ecrã partido");
    await waitFor(() => expect(aoFechar).toHaveBeenCalledTimes(1));
    expect(aoMudada).toHaveBeenCalledWith({ nome: "Portátil Ana", situacao: "em_reparacao" });
  });

  it("sem nota a nota vai a null", async () => {
    abrir();
    fireEvent.click(radio(/A devolver/));
    confirmar();
    await waitFor(() => expect(m.definir).toHaveBeenCalledWith("a1", "a_devolver", null));
  });

  it("uma nota com mais de 500 caracteres não vai à base: o erro fica junto do campo (aria-invalid, aria-describedby e foco) e não no aviso geral", async () => {
    abrir();
    fireEvent.click(radio(/Em reparação/));
    const nota = screen.getByLabelText(/Nota/);
    fireEvent.change(nota, { target: { value: "x".repeat(501) } });
    confirmar();
    await waitFor(() => expect(nota).toHaveAttribute("aria-invalid", "true"));
    const ids = (nota.getAttribute("aria-describedby") ?? "").split(" ");
    expect(ids.map((i) => document.getElementById(i)?.textContent ?? "").join(" ")).toMatch(/500/);
    await waitFor(() => expect(document.activeElement).toBe(nota));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(m.definir).not.toHaveBeenCalled();
  });

  it("corrigir a nota tira o erro do campo", async () => {
    abrir();
    fireEvent.click(radio(/Em reparação/));
    const nota = screen.getByLabelText(/Nota/);
    fireEvent.change(nota, { target: { value: "x".repeat(501) } });
    confirmar();
    await waitFor(() => expect(nota).toHaveAttribute("aria-invalid", "true"));
    fireEvent.change(nota, { target: { value: "curta" } });
    expect(nota).not.toHaveAttribute("aria-invalid");
  });

  it("o erro da base aparece traduzido, o diálogo fica aberto e nada é avisado", async () => {
    m.definir.mockResolvedValue({ ok: false, codigo: "ATV59", mensagem: "Este ativo está atribuído a uma pessoa: devolva-o primeiro no RH." });
    abrir();
    fireEvent.click(radio(/Em reparação/));
    confirmar();
    expect(await screen.findByRole("alert")).toHaveTextContent("devolva-o primeiro no RH");
    expect(aoFechar).not.toHaveBeenCalled();
    expect(aoMudada).not.toHaveBeenCalled();
  });

  it("dois cliques seguidos só enviam uma vez", async () => {
    let resolver: (v: { ok: boolean }) => void = () => undefined;
    m.definir.mockReturnValue(new Promise((r) => { resolver = r; }));
    abrir();
    fireEvent.click(radio(/Em reparação/));
    confirmar();
    confirmar();
    expect(m.definir).toHaveBeenCalledTimes(1);
    resolver({ ok: true });
    await waitFor(() => expect(aoFechar).toHaveBeenCalledTimes(1));
  });

  it("a meio da gravação o diálogo não fecha: nem por Escape, nem por Cancelar (desligado)", async () => {
    let resolver: (v: { ok: boolean }) => void = () => undefined;
    m.definir.mockReturnValue(new Promise((r) => { resolver = r; }));
    abrir();
    fireEvent.click(radio(/Em reparação/));
    confirmar();
    await waitFor(() => expect(screen.getByRole("button", { name: "Cancelar" })).toBeDisabled());
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(aoFechar).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    resolver({ ok: true });
    await waitFor(() => expect(aoFechar).toHaveBeenCalledTimes(1));
  });

  it("depois de um erro da base o diálogo volta a poder fechar", async () => {
    m.definir.mockResolvedValue({ ok: false, codigo: "ATV14", mensagem: "Ativo não encontrado." });
    abrir();
    fireEvent.click(radio(/Em reparação/));
    confirmar();
    await screen.findByRole("alert");
    expect(screen.getByRole("button", { name: "Cancelar" })).not.toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(aoFechar).toHaveBeenCalledTimes(1);
  });

  it("cancelar fecha sem escrever", () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(aoFechar).toHaveBeenCalledTimes(1);
    expect(m.definir).not.toHaveBeenCalled();
  });
});
