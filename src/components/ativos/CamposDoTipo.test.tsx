// P3b: os campos por tipo no painel de um ativo. Um controlo por tipo de dado, etiqueta e `aria-required`, o erro ligado ao campo, a lista com a opção desativada já guardada,
// o aviso de segredo enquanto se escreve, e o subtipo (só quando o tipo os tem). O aviso «Ao gravar perdem-se» vem do gancho do formulário (lib/camposTipo.test.ts).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { CamposDoTipo } from "./CamposDoTipo";
import { SeletorSubtipo } from "./SeletorSubtipo";
import type { DefCampo, Subtipo } from "./lib/camposTipo";

const def = (p: Partial<DefCampo> & Pick<DefCampo, "chave" | "tipoDado">): DefCampo => ({
  id: `id-${p.chave}`, grupo: "pessoa", tipo: "portatil", subtipoId: null, rotuloPt: p.chave, rotuloEn: null, ajudaPt: null, ajudaEn: null, opcoes: null, textoMax: null,
  minimo: null, maximo: null, casas: null, formato: null, unidade: null, obrigatorio: false, ordem: 10, ativo: true, nAtivos: null, nPorOpcao: {}, ...p,
});

const DEFS: DefCampo[] = [
  def({ chave: "processador", tipoDado: "texto", rotuloPt: "Processador", ajudaPt: "Marca e modelo", obrigatorio: true }),
  def({ chave: "ecra", tipoDado: "numero", rotuloPt: "Ecrã", unidade: "pol." }),
  def({ chave: "ano", tipoDado: "inteiro", rotuloPt: "Ano" }),
  def({ chave: "comprado_em", tipoDado: "data", rotuloPt: "Comprado em" }),
  def({ chave: "carregador", tipoDado: "sim_nao", rotuloPt: "Carregador" }),
  def({
    chave: "teclado", tipoDado: "lista", rotuloPt: "Teclado", rotuloEn: "Keyboard",
    opcoes: [{ chave: "pt", rotuloPt: "Português", rotuloEn: "Portuguese", ativa: true }, { chave: "es", rotuloPt: "Espanhol", rotuloEn: null, ativa: false }],
  }),
];

function ver(props: Partial<Parameters<typeof CamposDoTipo>[0]> = {}) {
  const mudar = vi.fn();
  render(<LanguageProvider><CamposDoTipo defs={DEFS} valores={{}} mudar={mudar} {...props} /></LanguageProvider>);
  return mudar;
}

beforeEach(() => { window.localStorage.setItem("language", "pt"); });
afterEach(cleanup);

describe("CamposDoTipo", () => {
  it("um controlo por tipo de dado, cada um com a sua etiqueta (a unidade no nome)", () => {
    ver();
    expect((screen.getByLabelText(/Processador/) as HTMLInputElement).type).toBe("text");
    expect((screen.getByLabelText(/Ecrã \(pol\.\)/) as HTMLInputElement).inputMode).toBe("decimal");
    expect((screen.getByLabelText(/^Ano/) as HTMLInputElement).inputMode).toBe("numeric");
    expect((screen.getByLabelText(/Comprado em/) as HTMLInputElement).type).toBe("date");
    expect(screen.getByLabelText(/Carregador/).tagName).toBe("SELECT");
    expect(screen.getByLabelText(/Teclado/).tagName).toBe("SELECT");
  });

  it("o obrigatório leva asterisco, aria-required e a ajuda ligada por aria-describedby", () => {
    ver();
    const campo = screen.getByLabelText(/Processador/);
    expect(campo).toHaveAttribute("aria-required", "true");
    expect(campo).toBeRequired();
    expect(campo.getAttribute("aria-describedby")).toContain("campo-tipo-processador-ajuda");
    expect(screen.getByText("Marca e modelo")).toBeInTheDocument();
    expect(screen.getByLabelText(/Ecrã/)).not.toHaveAttribute("aria-required");
  });

  it("o erro da validação (chave do texto) e o da base (texto pronto) ficam no campo certo, com aria-invalid e aria-describedby", () => {
    ver({ erros: { ecra: "ativos.campos.val.numero", processador: "Texto que a base devolveu" } });
    const ecra = screen.getByLabelText(/Ecrã/);
    expect(ecra).toHaveAttribute("aria-invalid", "true");
    expect(ecra.getAttribute("aria-describedby")).toContain("campo-tipo-ecra-erro");
    expect(screen.getByText(/Escreva um número dentro dos limites/)).toBeInTheDocument();
    expect(screen.getByText("Texto que a base devolveu")).toBeInTheDocument();
    expect(screen.getByLabelText(/Processador/)).toHaveAttribute("aria-invalid", "true");
  });

  it("escrever, escolher sim/não e escolher uma opção chamam mudar com o valor certo (sem resposta = null)", () => {
    const mudar = ver({ valores: { carregador: true } });
    fireEvent.change(screen.getByLabelText(/Processador/), { target: { value: "i7" } });
    expect(mudar).toHaveBeenLastCalledWith("processador", "i7");
    fireEvent.change(screen.getByLabelText(/Carregador/), { target: { value: "nao" } });
    expect(mudar).toHaveBeenLastCalledWith("carregador", false);
    fireEvent.change(screen.getByLabelText(/Carregador/), { target: { value: "" } });
    expect(mudar).toHaveBeenLastCalledWith("carregador", null);
    fireEvent.change(screen.getByLabelText(/Teclado/), { target: { value: "pt" } });
    expect(mudar).toHaveBeenLastCalledWith("teclado", "pt");
  });

  it("a lista só oferece as opções ativas; a desativada que o ativo já tem aparece marcada «(desativada)»", () => {
    ver();
    const opcoes = Array.from((screen.getByLabelText(/Teclado/) as HTMLSelectElement).options).map((o) => o.textContent);
    expect(opcoes).toEqual(["—", "Português"]);
    cleanup();
    ver({ valores: { teclado: "es" } });
    const comGuardada = Array.from((screen.getByLabelText(/Teclado/) as HTMLSelectElement).options).map((o) => o.textContent);
    expect(comGuardada).toEqual(["—", "Português", "Espanhol (desativada)"]);
    expect((screen.getByLabelText(/Teclado/) as HTMLSelectElement).value).toBe("es");
  });

  it("um texto com o formato de uma chave de produto avisa enquanto se escreve", () => {
    ver({ valores: { processador: "ABCDE-12345-FGHIJ-67890-KLMNO" } });
    expect(screen.getByText(/Parece uma chave de produto/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Processador/)).toHaveAttribute("aria-invalid", "true");
  });

  it("sem definições não mostra nada", () => {
    ver({ defs: [] });
    expect(screen.queryByTestId("campos-do-tipo")).not.toBeInTheDocument();
  });
});

describe("SeletorSubtipo", () => {
  const SUB: Subtipo[] = [
    { id: "s1", grupo: "pessoa", tipo: "portatil", chave: "tablet", rotuloPt: "Tablet", rotuloEn: "Tablet", ordem: 20, ativo: true },
    { id: "s2", grupo: "pessoa", tipo: "portatil", chave: "portatil", rotuloPt: "Portátil", rotuloEn: null, ordem: 10, ativo: true },
    { id: "s3", grupo: "pessoa", tipo: "portatil", chave: "antigo", rotuloPt: "Antigo", rotuloEn: null, ordem: 30, ativo: false },
  ];

  it("«Sem subtipo» é uma escolha, e os desativados não se oferecem (só o que o ativo já tem, marcado)", () => {
    const aoMudar = vi.fn();
    render(<LanguageProvider><SeletorSubtipo id="sub" subtipos={SUB} valor="" aoMudar={aoMudar} /></LanguageProvider>);
    const select = screen.getByLabelText("Subtipo") as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.textContent)).toEqual(["Sem subtipo", "Portátil", "Tablet"]);
    fireEvent.change(select, { target: { value: "s1" } });
    expect(aoMudar).toHaveBeenCalledWith("s1");
    cleanup();
    render(<LanguageProvider><SeletorSubtipo id="sub" subtipos={SUB} valor="s3" aoMudar={aoMudar} /></LanguageProvider>);
    expect(Array.from((screen.getByLabelText("Subtipo") as HTMLSelectElement).options).map((o) => o.textContent)).toContain("Antigo (desativado)");
  });

  it("um tipo sem subtipos não mostra o seletor", () => {
    render(<LanguageProvider><SeletorSubtipo id="sub" subtipos={[]} valor="" aoMudar={vi.fn()} /></LanguageProvider>);
    expect(screen.queryByLabelText("Subtipo")).not.toBeInTheDocument();
  });
});
