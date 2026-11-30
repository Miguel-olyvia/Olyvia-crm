// «Devolver linha», «Reatribuir» e «Cancelar linha» (P5): fecha o utilizador aberto de uma linha (a data e, ao reatribuir, a pessoa nova) ou cancela a linha. Chama só
// rpc_linha_devolver e rpc_linha_cancelar (simuladas). A data não é futura nem anterior ao início da atribuição; a pessoa nova não inclui quem tem a linha; um erro da base
// fica no diálogo, que continua aberto; a meio da gravação o diálogo não fecha.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { hojeLocal } from "@/lib/hr/custoBase";

const m = vi.hoisted(() => ({ devolver: vi.fn(), cancelar: vi.fn(), opcoes: vi.fn() }));
vi.mock("@/hooks/ativos/useLinhaMutacoes", () => ({
  useLinhaMutacoes: () => ({ devolver: m.devolver, cancelar: m.cancelar, gravar: vi.fn(), atribuir: vi.fn(), definirAparelho: vi.fn() }),
}));
vi.mock("@/hooks/ativos/useLinhas", () => ({ useLinhasOpcoes: (ligado: boolean) => m.opcoes(ligado) }));

import { FecharLinhaDialogo, type LinhaAFechar, type ModoDoFechoDeLinha } from "./FecharLinhaDialogo";

const ALVO: LinhaAFechar = { id: "at1", descricao: "+351 912 345 678 · Tarifário Empresas 15", desde: "2026-01-02", pessoaAtualId: "p1" };
const aoFechar = vi.fn();
const aoFeito = vi.fn();
const aoFecharFoco = vi.fn();

const TITULO: Record<ModoDoFechoDeLinha, string> = { devolver: "Devolver linha", reatribuir: "Reatribuir linha", cancelar: "Cancelar linha" };

function abrir(modo: ModoDoFechoDeLinha, alvo: LinhaAFechar | null = ALVO) {
  return render(
    <LanguageProvider>
      <FecharLinhaDialogo alvo={alvo} modo={modo} aoFechar={aoFechar} aoFeito={aoFeito} aoFecharFoco={aoFecharFoco} />
    </LanguageProvider>,
  );
}
const dialogo = (modo: ModoDoFechoDeLinha) => screen.getByRole("dialog", { name: TITULO[modo] });
const data = () => screen.getByLabelText(/^Data d[oa] (devolução|cancelamento)/);
const confirmar = (modo: ModoDoFechoDeLinha) => fireEvent.click(within(dialogo(modo)).getByRole("button", { name: modo === "reatribuir" ? "Reatribuir" : TITULO[modo] }));
const amanha = (): string => {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  m.devolver.mockReset().mockResolvedValue({ ok: true });
  m.cancelar.mockReset().mockResolvedValue({ ok: true });
  m.opcoes.mockReset().mockReturnValue({ opcoes: { pessoas: [{ id: "p1", nome: "Ana Silva" }, { id: "p2", nome: "Rui Costa" }], aparelhos: [] }, aCarregar: false, falhou: false });
  aoFechar.mockReset();
  aoFeito.mockReset();
  aoFecharFoco.mockReset();
});
afterEach(cleanup);

describe("FecharLinhaDialogo: devolver", () => {
  it("fechado não mostra nada", () => {
    abrir("devolver", null);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("diz qual é a linha, só pede a data (hoje) e não lê as pessoas", () => {
    abrir("devolver");
    expect(dialogo("devolver")).toHaveTextContent("+351 912 345 678 · Tarifário Empresas 15");
    expect(data()).toHaveValue(hojeLocal());
    expect(data()).toHaveAttribute("min", "2026-01-02");
    expect(screen.queryByLabelText("Nova pessoa")).not.toBeInTheDocument();
    expect(m.opcoes).toHaveBeenLastCalledWith(false);
  });

  it("devolve a atribuição (não a linha) com a data e o motivo «devolvida», sem pessoa nova; avisa e fecha", async () => {
    abrir("devolver");
    fireEvent.change(data(), { target: { value: "2026-03-01" } });
    confirmar("devolver");
    await waitFor(() => expect(m.devolver).toHaveBeenCalledWith("at1", { data: "2026-03-01", motivo: "devolvida", novaPessoaId: null }));
    await waitFor(() => expect(aoFeito).toHaveBeenCalledWith({ modo: "devolver", descricao: ALVO.descricao }));
    expect(aoFechar).toHaveBeenCalledTimes(1);
    expect(m.cancelar).not.toHaveBeenCalled();
  });

  it("uma data futura é recusada no campo, sem chamar a base", async () => {
    abrir("devolver");
    fireEvent.change(data(), { target: { value: amanha() } });
    confirmar("devolver");
    expect(await screen.findByText("A data não pode ser futura.")).toBeInTheDocument();
    expect(data()).toHaveAttribute("aria-invalid", "true");
    expect(m.devolver).not.toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement).toBe(data()));
  });

  it("uma data anterior ao início da atribuição é recusada e diz a data de início", async () => {
    abrir("devolver");
    fireEvent.change(data(), { target: { value: "2025-12-31" } });
    confirmar("devolver");
    expect(await screen.findByText("A data não pode ser anterior ao início (02/01/2026).")).toBeInTheDocument();
    expect(m.devolver).not.toHaveBeenCalled();
  });

  it("a data igual ao início da atribuição serve", async () => {
    abrir("devolver");
    fireEvent.change(data(), { target: { value: "2026-01-02" } });
    confirmar("devolver");
    await waitFor(() => expect(m.devolver).toHaveBeenCalledWith("at1", expect.objectContaining({ data: "2026-01-02" })));
  });

  it("uma data que não existe (campo vazio) é recusada", async () => {
    abrir("devolver");
    fireEvent.change(data(), { target: { value: "" } });
    confirmar("devolver");
    expect(await screen.findByText("A data não pode ser futura.")).toBeInTheDocument();
    expect(m.devolver).not.toHaveBeenCalled();
  });

  it("sem data de início (desconhecida) não há data mínima nem recusa por ser anterior", async () => {
    abrir("devolver", { ...ALVO, desde: null });
    expect(data()).not.toHaveAttribute("min");
    fireEvent.change(data(), { target: { value: "2020-01-01" } });
    confirmar("devolver");
    await waitFor(() => expect(m.devolver).toHaveBeenCalledWith("at1", expect.objectContaining({ data: "2020-01-01" })));
  });

  it("um erro da base aparece num alerta, o diálogo fica aberto e a página não é avisada", async () => {
    m.devolver.mockResolvedValue({ ok: false, codigo: "ATV78", campo: null, mensagem: "a atribuição já estava fechada." });
    abrir("devolver");
    confirmar("devolver");
    expect(await screen.findByRole("alert")).toHaveTextContent("a atribuição já estava fechada.");
    expect(aoFechar).not.toHaveBeenCalled();
    expect(aoFeito).not.toHaveBeenCalled();
  });

  it("«Cancelar» fecha sem chamar a base", () => {
    abrir("devolver");
    fireEvent.click(within(dialogo("devolver")).getByRole("button", { name: "Cancelar" }));
    expect(aoFechar).toHaveBeenCalledTimes(1);
    expect(m.devolver).not.toHaveBeenCalled();
  });

  it("a meio da gravação não fecha (nem por Escape nem em Cancelar); depois de gravar avisa e fecha", async () => {
    let resolver: (r: { ok: boolean }) => void = () => {};
    m.devolver.mockReturnValue(new Promise((r) => { resolver = r; }));
    abrir("devolver");
    confirmar("devolver");
    await waitFor(() => expect(within(dialogo("devolver")).getByRole("button", { name: "Cancelar" })).toBeDisabled());
    expect(within(dialogo("devolver")).getByRole("button", { name: "Devolver linha" })).toBeDisabled();
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(within(dialogo("devolver")).getByRole("button", { name: "Cancelar" }));
    expect(aoFechar).not.toHaveBeenCalled();
    expect(m.devolver).toHaveBeenCalledTimes(1);
    resolver({ ok: true });
    await waitFor(() => expect(aoFeito).toHaveBeenCalledTimes(1));
    expect(aoFechar).toHaveBeenCalledTimes(1);
  });
});

describe("FecharLinhaDialogo: reatribuir", () => {
  it("lê as pessoas (ligado) e não oferece quem já tem a linha, só as outras", () => {
    abrir("reatribuir");
    expect(m.opcoes).toHaveBeenLastCalledWith(true);
    const lista = screen.getByLabelText("Nova pessoa");
    expect(within(lista).queryByRole("option", { name: "Ana Silva" })).not.toBeInTheDocument();
    expect(within(lista).getByRole("option", { name: "Rui Costa" })).toBeInTheDocument();
  });

  it("sem escolher a pessoa não chama a base, põe o erro no campo e leva-lhe o foco", async () => {
    abrir("reatribuir");
    confirmar("reatribuir");
    expect(await screen.findByText("Escolha a nova pessoa.")).toBeInTheDocument();
    expect(screen.getByLabelText("Nova pessoa")).toHaveAttribute("aria-invalid", "true");
    expect(m.devolver).not.toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Nova pessoa")));
  });

  it("com a data e a pessoa por validar mostra os dois erros e o foco vai para a pessoa (o primeiro campo do formulário)", async () => {
    abrir("reatribuir");
    fireEvent.change(data(), { target: { value: amanha() } });
    confirmar("reatribuir");
    expect(await screen.findByText("A data não pode ser futura.")).toBeInTheDocument();
    expect(screen.getByText("Escolha a nova pessoa.")).toBeInTheDocument();
    expect(m.devolver).not.toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Nova pessoa")));
  });

  it("reatribui com o motivo «reatribuida» e a pessoa nova; avisa e fecha", async () => {
    abrir("reatribuir");
    fireEvent.change(screen.getByLabelText("Nova pessoa"), { target: { value: "p2" } });
    confirmar("reatribuir");
    await waitFor(() => expect(m.devolver).toHaveBeenCalledWith("at1", { data: hojeLocal(), motivo: "reatribuida", novaPessoaId: "p2" }));
    await waitFor(() => expect(aoFeito).toHaveBeenCalledWith({ modo: "reatribuir", descricao: ALVO.descricao }));
    expect(aoFechar).toHaveBeenCalledTimes(1);
  });

  it("a lista de pessoas diz «a carregar» ou que não foi possível ler, ligado ao campo", () => {
    m.opcoes.mockReturnValue({ opcoes: null, aCarregar: true, falhou: false });
    const a = abrir("reatribuir");
    expect(screen.getByText("A carregar as pessoas…")).toBeInTheDocument();
    expect(screen.getByLabelText("Nova pessoa")).toHaveAttribute("aria-busy", "true");
    a.unmount();
    m.opcoes.mockReturnValue({ opcoes: null, aCarregar: false, falhou: true });
    abrir("reatribuir");
    expect(screen.getByText("Não foi possível ler as pessoas. Tente novamente mais tarde.")).toBeInTheDocument();
  });
});

describe("FecharLinhaDialogo: cancelar a linha", () => {
  it("pede só a «Data do cancelamento» (hoje) e não lê as pessoas", () => {
    abrir("cancelar", { id: "n1", descricao: ALVO.descricao, desde: null });
    expect(screen.getByLabelText(/^Data do cancelamento/)).toHaveValue(hojeLocal());
    expect(screen.queryByLabelText("Nova pessoa")).not.toBeInTheDocument();
    expect(m.opcoes).toHaveBeenLastCalledWith(false);
  });

  it("cancela a LINHA (o id da linha, não o da atribuição) com a data; avisa e fecha", async () => {
    abrir("cancelar", { id: "n1", descricao: ALVO.descricao, desde: null });
    fireEvent.change(data(), { target: { value: "2026-05-02" } });
    confirmar("cancelar");
    await waitFor(() => expect(m.cancelar).toHaveBeenCalledWith("n1", "2026-05-02"));
    await waitFor(() => expect(aoFeito).toHaveBeenCalledWith({ modo: "cancelar", descricao: ALVO.descricao }));
    expect(aoFechar).toHaveBeenCalledTimes(1);
    expect(m.devolver).not.toHaveBeenCalled();
  });

  it("uma data futura é recusada e não chama a base", async () => {
    abrir("cancelar", { id: "n1", descricao: ALVO.descricao, desde: null });
    fireEvent.change(data(), { target: { value: amanha() } });
    confirmar("cancelar");
    expect(await screen.findByText("A data não pode ser futura.")).toBeInTheDocument();
    expect(m.cancelar).not.toHaveBeenCalled();
  });

  it("um erro da base aparece num alerta e o diálogo fica aberto", async () => {
    m.cancelar.mockResolvedValue({ ok: false, codigo: "ATV75", campo: null, mensagem: "uma linha cancelada já não se altera." });
    abrir("cancelar", { id: "n1", descricao: ALVO.descricao, desde: null });
    confirmar("cancelar");
    expect(await screen.findByRole("alert")).toHaveTextContent("uma linha cancelada já não se altera.");
    expect(aoFechar).not.toHaveBeenCalled();
  });
});
