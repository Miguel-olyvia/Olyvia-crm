// P6: desativar um ativo como «perdido» (perda ou roubo) pede a participação anexada antes de confirmar. O abate, a venda e «outro» não pedem nada, e o auto de abate
// nunca se exige. Se a base não mandou a lista de anexos (base antiga), o ecrã não decide por ela: a base responde ATV80 e o texto aparece traduzido.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { AnexoPatrimonio } from "./lib/anexos";
import type { Ativo } from "./lib/tipos";

const m = vi.hoisted(() => ({
  desativar: vi.fn(), enviar: vi.fn(), descartarEnvio: vi.fn(), limparErros: vi.fn(),
  lido: null as unknown,
  lidoEstado: { aCarregar: false, falhou: false },
}));
vi.mock("@/hooks/ativos/useAtivoMutacoes", () => ({
  useAtivoMutacoes: () => ({ desativar: m.desativar, criar: vi.fn(), alterar: vi.fn(), reativar: vi.fn() }),
}));
vi.mock("@/hooks/ativos/useAtivoLido", () => ({ useAtivoLido: () => ({ ativo: m.lido, ...m.lidoEstado }) }));
vi.mock("@/hooks/ativos/useAnexarPatrimonio", () => ({
  useAnexarPatrimonio: () => ({ envios: {}, enviar: m.enviar, descartarEnvio: m.descartarEnvio, limparErros: m.limparErros }),
}));

import { DesativarAtivoDialog } from "./DesativarAtivoDialog";

const ATIVO = { id: "a1", nome: "Portátil Ana", grupo: "pessoa", estado: "ativo", dataCompra: "2026-01-10", inicioAluguer: null, ocupacoes: [] } as unknown as Ativo;
const PARTICIPACAO: AnexoPatrimonio = { id: "p1", tipo: "participacao", nomeOriginal: "participacao-psp.pdf", mime: "application/pdf", tamanho: 1000, criadoEm: "2026-11-30T10:00:00Z" };
const FOTO: AnexoPatrimonio = { id: "p2", tipo: "foto", nomeOriginal: "frente.jpg", mime: "image/jpeg", tamanho: 1000, criadoEm: "2026-11-30T10:00:00Z" };
const AUTO: AnexoPatrimonio = { id: "p3", tipo: "auto_abate", nomeOriginal: "auto.pdf", mime: "application/pdf", tamanho: 1000, criadoEm: "2026-11-30T10:00:00Z" };

const aoFechar = vi.fn();
const aoDesativar = vi.fn();
const arvore = (ativo: Ativo = ATIVO) => (
  <LanguageProvider>
    <DesativarAtivoDialog ativo={ativo} aoFechar={aoFechar} aoDesativar={aoDesativar} />
  </LanguageProvider>
);
function abrir(ativo: Ativo = ATIVO) {
  return render(arvore(ativo));
}
const dialogo = () => screen.getByRole("dialog", { name: "Desativar ativo" });
function escolherMotivo(nome: string) {
  fireEvent.keyDown(within(dialogo()).getByRole("combobox", { name: /Motivo/ }), { key: "Enter" });
  fireEvent.click(screen.getByRole("option", { name: nome }));
}
const confirmar = () => within(dialogo()).getByRole("button", { name: "Desativar ativo" });
// O que a base manda: a lista (sem o termo nem a participação a quem não vê a pessoa) e, à parte, o booleano «tem_participacao» (null: base antiga).
const lidoComAnexos = (anexos: AnexoPatrimonio[] | null) => ({
  ...ATIVO,
  ...(anexos === null ? { temParticipacao: null } : { anexos, temParticipacao: anexos.some((a) => a.tipo === "participacao") }),
});

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  m.desativar.mockReset().mockResolvedValue({ ok: true, id: "a1" });
  m.enviar.mockReset().mockResolvedValue({ ok: true, codigo: null, anexo: PARTICIPACAO });
  m.descartarEnvio.mockReset();
  m.limparErros.mockReset();
  m.lido = lidoComAnexos([]);
  m.lidoEstado = { aCarregar: false, falhou: false };
  aoFechar.mockReset();
  aoDesativar.mockReset();
});
afterEach(cleanup);

describe("DesativarAtivoDialog: a participação na perda", () => {
  it("«Perdido» sem participação anexada pede-a, mostra o campo de envio e não deixa confirmar", () => {
    abrir();
    escolherMotivo("Perdido");
    expect(screen.getByText("Para registar a perda ou o roubo anexe primeiro a participação.")).toBeInTheDocument();
    expect(screen.getByLabelText(/Participação/)).toBeInTheDocument();
    expect(confirmar()).toBeDisabled();
    fireEvent.click(confirmar());
    expect(m.desativar).not.toHaveBeenCalled();
  });

  it("uma foto ou um auto de abate não substituem a participação", () => {
    m.lido = lidoComAnexos([FOTO, AUTO]);
    abrir();
    escolherMotivo("Perdido");
    expect(confirmar()).toBeDisabled();
    expect(m.desativar).not.toHaveBeenCalled();
  });

  it("anexar a participação aqui envia-a ao ativo, com o tipo «participacao»", async () => {
    abrir();
    escolherMotivo("Perdido");
    const f = new File([new Uint8Array(100)], "participacao.pdf", { type: "application/pdf" });
    fireEvent.change(screen.getByLabelText(/Participação/), { target: { files: [f] } });
    fireEvent.click(screen.getByRole("button", { name: "Anexar participação" }));
    await waitFor(() => expect(m.enviar).toHaveBeenCalledWith("ativo", "a1", "participacao", f));
  });

  it("com a participação anexada diz qual é e deixa confirmar: a base recebe o motivo «perdido»", async () => {
    m.lido = lidoComAnexos([PARTICIPACAO]);
    abrir();
    escolherMotivo("Perdido");
    expect(screen.getByText(/Participação anexada: participacao-psp\.pdf/)).toBeInTheDocument();
    expect(screen.queryByText("Para registar a perda ou o roubo anexe primeiro a participação.")).not.toBeInTheDocument();
    expect(confirmar()).not.toBeDisabled();
    fireEvent.click(confirmar());
    await waitFor(() => expect(m.desativar).toHaveBeenCalledTimes(1));
    expect(m.desativar.mock.calls[0][0]).toBe("a1");
    expect(m.desativar.mock.calls[0][1]).toMatchObject({ motivo: "perdido", nota: null });
    await waitFor(() => expect(aoFechar).toHaveBeenCalledTimes(1));
    expect(aoDesativar).toHaveBeenCalledWith({ nome: "Portátil Ana" });
  });

  it("abatido, vendido e outro não pedem participação (e o auto de abate nunca se exige)", () => {
    for (const motivo of ["Abatido", "Vendido", "Outro"]) {
      abrir();
      escolherMotivo(motivo);
      expect(screen.queryByLabelText(/Participação/), motivo).not.toBeInTheDocument();
      expect(screen.queryByText(/anexe primeiro a participação/), motivo).not.toBeInTheDocument();
      expect(confirmar(), motivo).not.toBeDisabled();
      cleanup();
    }
  });

  it("trocar de «Perdido» para «Vendido» volta a deixar confirmar", () => {
    abrir();
    escolherMotivo("Perdido");
    expect(confirmar()).toBeDisabled();
    escolherMotivo("Vendido");
    expect(confirmar()).not.toBeDisabled();
  });

  it("se a base não mandou a lista de anexos (base antiga) o ecrã não bloqueia: é a base que responde, e o ATV80 aparece traduzido", async () => {
    m.lido = lidoComAnexos(null);
    m.desativar.mockResolvedValue({ ok: false, codigo: "ATV80", mensagem: "Para registar a perda ou o roubo anexe primeiro a participação." });
    abrir();
    escolherMotivo("Perdido");
    expect(confirmar()).not.toBeDisabled();
    fireEvent.click(confirmar());
    expect(await within(dialogo()).findByRole("alert")).toHaveTextContent("Para registar a perda ou o roubo anexe primeiro a participação.");
    expect(aoFechar).not.toHaveBeenCalled();
  });

  it("enquanto o ativo ainda se lê, o ecrã também não decide por palpite", () => {
    m.lido = null;
    m.lidoEstado = { aCarregar: true, falhou: false };
    abrir();
    escolherMotivo("Perdido");
    expect(confirmar()).not.toBeDisabled();
  });

  it("quem não vê a pessoa (a lista não traz a participação) sabe na mesma que ela existe, pela chave «tem_participacao», e pode confirmar", async () => {
    m.lido = { ...ATIVO, anexos: [], temParticipacao: true };
    abrir();
    escolherMotivo("Perdido");
    expect(within(dialogo()).getByRole("status")).toHaveTextContent("Participação anexada.");
    expect(confirmar()).not.toBeDisabled();
    expect(screen.queryByLabelText(/Participação \(/)).not.toBeInTheDocument();
    fireEvent.click(confirmar());
    await waitFor(() => expect(m.desativar).toHaveBeenCalledTimes(1));
  });

  it("a participação anexada anuncia-se num aviso de estado que já estava montado (role=status), com o nome quando a lista o traz", () => {
    m.lido = lidoComAnexos([PARTICIPACAO]);
    abrir();
    expect(within(dialogo()).getByRole("status")).toBeEmptyDOMElement();
    escolherMotivo("Perdido");
    expect(within(dialogo()).getByRole("status")).toHaveTextContent("Participação anexada: participacao-psp.pdf");
  });

  it("depois de anexar a participação (a leitura refaz e o campo de envio desaparece) o foco passa ao botão «Desativar ativo»", () => {
    const { rerender } = abrir();
    escolherMotivo("Perdido");
    expect(confirmar()).toBeDisabled();
    m.lido = lidoComAnexos([PARTICIPACAO]);
    rerender(arvore());
    expect(screen.queryByLabelText(/Participação \(/)).not.toBeInTheDocument();
    expect(within(dialogo()).getByRole("status")).toHaveTextContent(/Participação anexada/);
    expect(confirmar()).not.toBeDisabled();
    expect(confirmar()).toHaveFocus();
  });

  it("o botão desativado por falta de participação aponta para o texto que explica porquê (aria-describedby)", () => {
    abrir();
    escolherMotivo("Perdido");
    const ajuda = confirmar().getAttribute("aria-describedby");
    expect(ajuda).toBeTruthy();
    expect(document.getElementById(ajuda as string)).toHaveTextContent("Para registar a perda ou o roubo anexe primeiro a participação.");
    escolherMotivo("Vendido");
    expect(confirmar()).not.toHaveAttribute("aria-describedby");
  });

  it("enquanto a leitura do ativo carrega, «Perdido» diz que está a verificar se já há participação (e depois some)", () => {
    m.lido = null;
    m.lidoEstado = { aCarregar: true, falhou: false };
    const { rerender } = abrir();
    escolherMotivo("Perdido");
    expect(within(dialogo()).getByRole("status")).toHaveTextContent("A verificar se já há uma participação anexada…");
    m.lido = lidoComAnexos([]);
    m.lidoEstado = { aCarregar: false, falhou: false };
    rerender(arvore());
    expect(within(dialogo()).getByRole("status")).toBeEmptyDOMElement();
  });

  it("«Perdido» num ativo ainda atribuído avisa logo que a base vai recusar (devolva-o primeiro no RH), sem esperar pelo ATV17; abatido não avisa", () => {
    const atribuido = { ...ATIVO, ocupacoes: [{ pessoaEquipamentoId: "o1", pessoaId: null, pessoaNome: null, estado: "atribuido", entrega: "2026-02-01", devolucao: null, contaDesde: "2026-02-01" }] } as unknown as Ativo;
    m.lido = { ...atribuido, anexos: [], temParticipacao: false };
    abrir(atribuido);
    expect(screen.queryByText(/atribuído a uma pessoa/)).not.toBeInTheDocument();
    escolherMotivo("Perdido");
    expect(screen.getByText(/atribuído a uma pessoa/)).toHaveTextContent(/Devolva-o primeiro no RH/);
    escolherMotivo("Abatido");
    expect(screen.queryByText(/atribuído a uma pessoa/)).not.toBeInTheDocument();
  });

  it("um ativo já devolvido (nenhuma atribuição aberta) não leva esse aviso", () => {
    const devolvido = { ...ATIVO, ocupacoes: [{ pessoaEquipamentoId: "o1", pessoaId: null, pessoaNome: null, estado: "devolvido", entrega: "2026-02-01", devolucao: "2026-03-01", contaDesde: "2026-02-01" }] } as unknown as Ativo;
    m.lido = { ...devolvido, anexos: [], temParticipacao: false };
    abrir(devolvido);
    escolherMotivo("Perdido");
    expect(screen.queryByText(/atribuído a uma pessoa/)).not.toBeInTheDocument();
  });

  it("o campo de envio da participação tem etiqueta própria, com os formatos e o limite", () => {
    abrir();
    escolherMotivo("Perdido");
    const campo = screen.getByLabelText(/Participação/) as HTMLInputElement;
    expect(campo.type).toBe("file");
    expect(campo.accept).toBe("application/pdf,image/jpeg,image/png,image/webp");
    expect(screen.getByText(/PDF, JPG, PNG ou WebP, até 15 MB/)).toBeInTheDocument();
  });
});
