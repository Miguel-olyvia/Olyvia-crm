// O armazém de casa de uma máquina de serviço, no detalhe: sem ativos.edit só o nome; com ativos.edit um campo com etiqueta e «Guardar»
// (desligado até mudar); um erro da base (ATV51: a máquina está requisitada) aparece por baixo do campo; um armazém apagado diz-o. As opções
// (até 2000 pessoas e 500 obras) só se pedem quando o campo ganha foco; e quando o armazém vem do equipamento do catálogo o campo fica desligado
// com o motivo à vista (a base recusaria com ATV54).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { Ativo } from "./lib/tipos";

const m = vi.hoisted(() => ({ definir: vi.fn(), opcoes: null as unknown, ligado: vi.fn() }));
vi.mock("@/hooks/ativos/useMaquinaMutacoes", () => ({ useMaquinaMutacoes: () => ({ definirArmazemCasa: m.definir, requisitar: vi.fn(), registarRegresso: vi.fn() }) }));
vi.mock("@/hooks/ativos/useMaquinasOpcoes", () => ({
  useMaquinasOpcoes: (ligado: boolean) => { m.ligado(ligado); return { opcoes: ligado ? m.opcoes : null, aCarregar: false, erro: null }; },
}));

import { ArmazemCasaSecao } from "./ArmazemCasaSecao";

const OPCOES = { armazens: [{ id: "w1", codigo: "A1", nome: "Porto" }, { id: "w2", codigo: null, nome: "Faro" }], pessoas: [], obras: [], checklistItens: [] };
const MAQUINA = {
  id: "a1", grupo: "servico", nome: "Lavadora", estado: "ativo", armazemCasa: { id: "w1", nome: "Porto", apagado: false }, requisicaoAberta: null, ultimoRegressoEstado: null,
} as unknown as Ativo;

function ver(ativo: Ativo, podeEditar: boolean) {
  return render(<LanguageProvider><ArmazemCasaSecao ativo={ativo} podeEditar={podeEditar} /></LanguageProvider>);
}

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  m.definir.mockReset().mockResolvedValue({ ok: true, id: "a1" });
  m.opcoes = OPCOES;
  m.ligado.mockReset();
});
afterEach(cleanup);

describe("ArmazemCasaSecao", () => {
  it("sem ativos.edit mostra só o nome, sem campo nem botão, e não pede as opções", () => {
    ver(MAQUINA, false);
    expect(screen.getByText("Armazém de casa")).toBeInTheDocument();
    expect(screen.getByText("Porto")).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Guardar/ })).not.toBeInTheDocument();
    expect(m.ligado).toHaveBeenCalledWith(false);
  });

  it("sem armazém de casa diz «Sem armazém de casa»", () => {
    ver({ ...MAQUINA, armazemCasa: null } as Ativo, false);
    expect(screen.getByText("Sem armazém de casa")).toBeInTheDocument();
  });

  it("um armazém apagado mostra a etiqueta «Armazém apagado»", () => {
    ver({ ...MAQUINA, armazemCasa: { id: "w1", nome: "Porto", apagado: true } } as Ativo, false);
    expect(screen.getByText(/Armazém apagado/)).toBeInTheDocument();
  });

  it("com ativos.edit há um campo com etiqueta e Guardar desligado até mudar; Guardar chama definirArmazemCasa", async () => {
    ver(MAQUINA, true);
    const campo = screen.getByLabelText("Armazém de casa da máquina") as HTMLSelectElement;
    expect(campo.value).toBe("w1");
    const guardar = screen.getByRole("button", { name: "Guardar armazém" });
    expect(guardar).toBeDisabled();
    fireEvent.focus(campo);
    fireEvent.change(campo, { target: { value: "w2" } });
    expect(guardar).toBeEnabled();
    fireEvent.click(guardar);
    await waitFor(() => expect(m.definir).toHaveBeenCalledWith("a1", "w2"));
  });

  it("escolher «Sem armazém de casa» envia null", async () => {
    ver(MAQUINA, true);
    fireEvent.change(screen.getByLabelText("Armazém de casa da máquina"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar armazém" }));
    await waitFor(() => expect(m.definir).toHaveBeenCalledWith("a1", null));
  });

  it("o erro ATV51 aparece por baixo do campo e liga-se a ele", async () => {
    m.definir.mockResolvedValue({ ok: false, codigo: "ATV51", campo: null, mensagem: "A máquina está requisitada: não pode ficar sem armazém de casa." });
    ver(MAQUINA, true);
    const campo = screen.getByLabelText("Armazém de casa da máquina");
    fireEvent.change(campo, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar armazém" }));
    const erro = await screen.findByText("A máquina está requisitada: não pode ficar sem armazém de casa.");
    expect(campo).toHaveAttribute("aria-describedby", expect.stringContaining(erro.id));
  });

  describe("as opções só se pedem quando o campo ganha foco", () => {
    const textos = (campo: HTMLElement) => [...(campo as HTMLSelectElement).options].map((o) => o.textContent);

    it("ao abrir o detalhe não pede nada: o campo mostra só «Sem armazém de casa» e o armazém atual", () => {
      ver(MAQUINA, true);
      expect(m.ligado).not.toHaveBeenCalledWith(true);
      expect(textos(screen.getByLabelText("Armazém de casa da máquina"))).toEqual(["Sem armazém de casa", "Porto"]);
    });

    it("ao focar o campo pede as opções e os armazéns aparecem", () => {
      ver(MAQUINA, true);
      const campo = screen.getByLabelText("Armazém de casa da máquina");
      fireEvent.focus(campo);
      expect(m.ligado).toHaveBeenCalledWith(true);
      expect(textos(campo)).toEqual(["Sem armazém de casa", "Porto (A1)", "Faro"]);
    });

    it("sem ativos.edit nunca pede as opções, nem a focar", () => {
      ver(MAQUINA, false);
      expect(m.ligado).not.toHaveBeenCalledWith(true);
    });
  });

  describe("o armazém vem do equipamento do catálogo", () => {
    const DO_CATALOGO = { ...MAQUINA, armazemCasaDoCatalogo: true } as unknown as Ativo;
    const MOTIVO = "Vem do equipamento do catálogo; muda-se no catálogo.";

    it("o campo fica desligado, com o armazém atual e o motivo à vista ligado ao campo", () => {
      ver(DO_CATALOGO, true);
      const campo = screen.getByLabelText("Armazém de casa da máquina") as HTMLSelectElement;
      expect(campo).toBeDisabled();
      expect(campo.value).toBe("w1");
      const motivo = screen.getByText(MOTIVO);
      expect(campo).toHaveAttribute("aria-describedby", expect.stringContaining(motivo.id));
      expect(screen.getByRole("button", { name: "Guardar armazém" })).toBeDisabled();
    });

    it("não pede as opções (não há nada a escolher) nem a focar", () => {
      ver(DO_CATALOGO, true);
      fireEvent.focus(screen.getByLabelText("Armazém de casa da máquina"));
      expect(m.ligado).not.toHaveBeenCalledWith(true);
    });

    it("uma máquina ainda sem armazém de casa, ligada a um equipamento com armazém, também fica desligada com o motivo", () => {
      ver({ ...DO_CATALOGO, armazemCasa: null } as Ativo, true);
      const campo = screen.getByLabelText("Armazém de casa da máquina") as HTMLSelectElement;
      expect(campo).toBeDisabled();
      expect(campo.value).toBe("");
      expect(screen.getByText(MOTIVO)).toBeInTheDocument();
    });

    it("sem a marca do catálogo o campo continua livre e sem o motivo", () => {
      ver(MAQUINA, true);
      expect(screen.getByLabelText("Armazém de casa da máquina")).toBeEnabled();
      expect(screen.queryByText(MOTIVO)).not.toBeInTheDocument();
    });
  });
});
