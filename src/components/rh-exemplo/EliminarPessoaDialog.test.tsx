/**
 * «Eliminar pessoa» (soft delete) na ficha do RH:
 *  - o item do menu Mais só aparece com hr.pessoas.eliminar (e só onde a página sabe fechar a ficha e reler a lista);
 *  - o botão fica desativado até haver motivo E o nome escrito bater certo;
 *  - chama rpc_hr_pessoa_eliminar com o id e o motivo limpo, e só depois avisa quem chamou;
 *  - as recusas da base (contrato vivo, própria ficha, permissão, outro erro) ficam no ecrã e o diálogo não fecha.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

const { rpc, permissoes, captureFlowError } = vi.hoisted(() => ({
  rpc: vi.fn(),
  permissoes: { lista: [] as string[] },
  captureFlowError: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc, from: vi.fn() } }));
vi.mock("@/lib/observability/captureFlowError", () => ({ captureFlowError }));
vi.mock("@/hooks/useTranslation", () => ({
  useTranslation: () => ({
    language: "pt",
    t: (chave: string, p?: Record<string, unknown>) => (p ? `${chave} ${JSON.stringify(p)}` : chave),
  }),
}));
vi.mock("@/components/rh-exemplo/hooks/usePermissions", () => ({
  usePermissions: () => ({
    hasPermission: (c: string) => permissoes.lista.includes(c),
    hasAnyPermission: (cs: string[]) => cs.some((c) => permissoes.lista.includes(c)),
    permissions: permissoes.lista,
    loading: false,
  }),
}));
vi.mock("@/components/rh-exemplo/BotaoCriarAcesso", () => ({ BotaoCriarAcesso: () => null }));

import { chaveDoErro, EliminarPessoaDialog, nomeConfere } from "./EliminarPessoaDialog";
import { AcoesFicha } from "./ficha/AcoesFicha";

const NOME = "Armando Correia";

function montar() {
  const onFechar = vi.fn();
  const onEliminada = vi.fn();
  render(<EliminarPessoaDialog aberto pessoaId="p-1" nome={NOME} onFechar={onFechar} onEliminada={onEliminada} />);
  return { onFechar, onEliminada };
}

const motivo = () => screen.getByLabelText("rhForm.eliminar.motivo") as HTMLTextAreaElement;
const nome = () => screen.getByLabelText(`rhForm.eliminar.confirmar ${JSON.stringify({ nome: NOME })}`) as HTMLInputElement;
const botao = () => screen.getByRole("button", { name: "rhForm.eliminar.botao" }) as HTMLButtonElement;

function preencher(textoMotivo = "  Ficha criada por engano ", textoNome = "armando  correia") {
  fireEvent.change(motivo(), { target: { value: textoMotivo } });
  fireEvent.change(nome(), { target: { value: textoNome } });
}

beforeEach(() => {
  rpc.mockReset();
  captureFlowError.mockReset();
  permissoes.lista = [];
});

describe("EliminarPessoaDialog", () => {
  it("explica que a ficha sai das listas e o histórico fica", () => {
    montar();
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(screen.getByText("rhForm.eliminar.explicacao")).toBeTruthy();
    // O primeiro teste paga o arranque do Radix; com a máquina carregada passava dos 5 s.
  }, 20_000);

  it("o botão só fica ativo com motivo e o nome certo", () => {
    montar();
    expect(botao().disabled).toBe(true);
    fireEvent.change(motivo(), { target: { value: "Engano" } });
    expect(botao().disabled).toBe(true);
    fireEvent.change(nome(), { target: { value: "Armando" } });
    expect(botao().disabled).toBe(true);
    fireEvent.change(nome(), { target: { value: " ARMANDO correia " } });
    expect(botao().disabled).toBe(false);
    fireEvent.change(motivo(), { target: { value: "   " } });
    expect(botao().disabled).toBe(true);
  });

  it("chama a RPC com o id e o motivo limpo, e só então avisa quem chamou", async () => {
    rpc.mockResolvedValue({ data: { pessoa_id: "p-1", contas_revogadas: 1 }, error: null });
    const { onEliminada } = montar();
    preencher();
    fireEvent.click(botao());
    await waitFor(() => expect(onEliminada).toHaveBeenCalledTimes(1));
    expect(rpc).toHaveBeenCalledWith("rpc_hr_pessoa_eliminar", { p_pessoa_id: "p-1", p_motivo: "Ficha criada por engano" });
  });

  it("com contrato vivo mostra «Termine primeiro o contrato» e não fecha", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "HRE03", message: "contrato_vivo: Termine primeiro o contrato" } });
    const { onEliminada, onFechar } = montar();
    preencher();
    fireEvent.click(botao());
    expect(await screen.findByRole("alert")).toHaveTextContent("rhForm.eliminar.erro.contrato");
    expect(onEliminada).not.toHaveBeenCalled();
    expect(onFechar).not.toHaveBeenCalled();
    expect(captureFlowError).not.toHaveBeenCalled();
  });

  it("um erro inesperado é reportado e dito de forma genérica", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "XX000", message: "boom" } });
    montar();
    preencher();
    fireEvent.click(botao());
    expect(await screen.findByRole("alert")).toHaveTextContent("rhForm.eliminar.erro.generico");
    expect(captureFlowError).toHaveBeenCalledTimes(1);
  });

  it("cada recusa da base tem a sua mensagem", () => {
    expect(chaveDoErro({ code: "HRE03" })).toBe("rhForm.eliminar.erro.contrato");
    expect(chaveDoErro({ code: "HRE02" })).toBe("rhForm.eliminar.erro.propria");
    expect(chaveDoErro({ code: "HRE01" })).toBe("rhForm.eliminar.erro.motivo");
    expect(chaveDoErro({ code: "42501", message: "insufficient_privilege" })).toBe("rhForm.eliminar.erro.permissao");
    expect(chaveDoErro({ code: "XX000" })).toBe("rhForm.eliminar.erro.generico");
  });

  it("o nome confere sem maiúsculas nem espaços a mais, e nunca vazio", () => {
    expect(nomeConfere("  armando   CORREIA ", NOME)).toBe(true);
    expect(nomeConfere("Armando", NOME)).toBe(false);
    expect(nomeConfere("", "")).toBe(false);
  });
});

describe("AcoesFicha: «Eliminar pessoa» no menu Mais", () => {
  function abrirMenu(aoEliminar?: () => void) {
    render(
      <AcoesFicha
        temConta={false} pendencias={0} aoCriarAcesso={vi.fn()} aoEnviarConvite={vi.fn()} aoAbrirAba={vi.fn()} aoEliminar={aoEliminar}
      />,
    );
    const gatilho = screen.getByRole("button", { name: "rhForm.ficha.maisAjuda" });
    fireEvent.pointerDown(gatilho, { button: 0, ctrlKey: false });
  }

  it("sem hr.pessoas.eliminar o item não aparece", async () => {
    permissoes.lista = ["hr.pessoas.view"];
    abrirMenu(vi.fn());
    await screen.findAllByRole("menuitem");
    expect(screen.queryByRole("menuitem", { name: "rhForm.eliminar.acao" })).toBeNull();
  });

  it("com a permissão aparece e abre o diálogo", async () => {
    permissoes.lista = ["hr.pessoas.view", "hr.pessoas.eliminar"];
    const aoEliminar = vi.fn();
    abrirMenu(aoEliminar);
    const item = await screen.findByRole("menuitem", { name: "rhForm.eliminar.acao" });
    fireEvent.click(item);
    expect(aoEliminar).toHaveBeenCalledTimes(1);
  });

  it("onde a página não sabe fechar e reler (sem aoEliminar), não aparece nem com a permissão", async () => {
    permissoes.lista = ["hr.pessoas.view", "hr.pessoas.eliminar"];
    abrirMenu(undefined);
    await screen.findAllByRole("menuitem");
    expect(screen.queryByRole("menuitem", { name: "rhForm.eliminar.acao" })).toBeNull();
  });
});
