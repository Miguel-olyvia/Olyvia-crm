// P3b: a secção «Características» do detalhe de um ativo: os valores pela ordem da definição, as definições desativadas no fim, «Ficha incompleta: falta X» e o botão «Editar
// características» (só a quem edita), que grava por `rpc_ativo_campos_gravar` com o subtipo e só o que mudou.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { CamposTipoLidos, DefCampo } from "./lib/camposTipo";
import type { Ativo } from "./lib/tipos";

const m = vi.hoisted(() => ({ dados: null as unknown, estado: null as string | null, refazer: vi.fn(), gravarValores: vi.fn() }));
vi.mock("@/hooks/ativos/useCamposTipo", () => ({
  CHAVE_CAMPOS: "ativos-campos",
  useCamposTipo: () => ({ estado: m.estado ?? (m.dados ? "ok" : "indisponivel"), dados: m.dados, mensagem: null, refazer: m.refazer }),
}));
vi.mock("@/hooks/ativos/useCamposTipoMutacoes", () => ({ useCamposTipoMutacoes: () => ({ gravarValores: m.gravarValores }) }));

import { CaracteristicasDoAtivo } from "./CaracteristicasDoAtivo";

const def = (p: Partial<DefCampo> & Pick<DefCampo, "chave" | "tipoDado">): DefCampo => ({
  id: `id-${p.chave}`, grupo: "pessoa", tipo: "portatil", subtipoId: null, rotuloPt: p.chave, rotuloEn: null, ajudaPt: null, ajudaEn: null, opcoes: null, textoMax: null,
  minimo: null, maximo: null, casas: null, formato: null, unidade: null, obrigatorio: false, ordem: 10, ativo: true, nAtivos: null, nPorOpcao: {}, ...p,
});

const LIDOS: CamposTipoLidos = {
  subtipos: [{ id: "s-tablet", grupo: "pessoa", tipo: "portatil", chave: "tablet", rotuloPt: "Tablet", rotuloEn: null, ordem: 10, ativo: true }],
  defs: [
    def({ chave: "teclado", tipoDado: "lista", rotuloPt: "Teclado", ordem: 20, opcoes: [{ chave: "pt", rotuloPt: "Português", rotuloEn: null, ativa: true }] }),
    def({ chave: "processador", tipoDado: "texto", rotuloPt: "Processador", ordem: 10, obrigatorio: true }),
    def({ chave: "ecra", tipoDado: "numero", rotuloPt: "Ecrã", ordem: 30, unidade: "pol.", casas: 1 }),
    def({ chave: "antigo", tipoDado: "texto", rotuloPt: "Campo antigo", ordem: 40, ativo: false }),
  ],
  fixos: {}, podeConfigurar: false,
};

const ATIVO: Ativo = {
  id: "a1", grupo: "pessoa", tipo: "portatil", nome: "Portátil da Ana", codigo: "PES-1", numSerie: null, catEquipamentoId: null, dataCompra: "2026-01-15", valorCompra: 1200,
  valorResidual: 0, vidaMeses: 36, manutencaoAno: 0, centroCustoId: null, localizacao: null, notas: null, estado: "ativo", desativadoEm: null, desativadoMotivo: null,
  desativadoNota: null, catEquipamento: null, atribuicao: null, ligado: false, forma: "comprado", rendaMensal: null, inicioAluguer: null, fimAluguer: null, vidaOrigem: null,
  armazem: null, armazemLigado: false, ocupacoes: [], subtipoId: "s-tablet", camposTipo: { processador: "i7", teclado: "pt", ecra: 15.6, antigo: "restos" },
};

function ver(ativo: Ativo = ATIVO, podeEditar = true) {
  return render(<LanguageProvider><CaracteristicasDoAtivo ativo={ativo} podeEditar={podeEditar} /></LanguageProvider>);
}

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  m.dados = LIDOS;
  m.estado = null;
  m.refazer.mockReset();
  m.gravarValores.mockReset();
  m.gravarValores.mockResolvedValue({ ok: true });
});
afterEach(cleanup);

describe("CaracteristicasDoAtivo", () => {
  it("mostra o subtipo e os valores preenchidos pela ordem da definição, e o de uma definição desativada no fim, marcado", () => {
    ver();
    expect(screen.getByRole("heading", { name: "Características" })).toBeInTheDocument();
    expect(screen.getByTestId("detalhe-subtipo")).toHaveTextContent("Tablet");
    const ordem = Array.from(document.querySelectorAll("dd[data-testid^='detalhe-campo-']")).map((e) => e.getAttribute("data-testid"));
    expect(ordem).toEqual(["detalhe-campo-processador", "detalhe-campo-teclado", "detalhe-campo-ecra", "detalhe-campo-antigo"]);
    expect(screen.getByTestId("detalhe-campo-teclado")).toHaveTextContent("Português");
    expect(screen.getByTestId("detalhe-campo-ecra")).toHaveTextContent("15,6 pol.");
    expect(screen.getByText(/Campo antigo \(campo desativado\)/)).toBeInTheDocument();
  });

  it("«Ficha incompleta: falta X» quando um obrigatório não tem valor (ativos antigos e os criados pelo RH)", () => {
    ver({ ...ATIVO, camposTipo: { teclado: "pt" } });
    expect(screen.getByTestId("ficha-incompleta")).toHaveTextContent("Ficha incompleta: falta Processador");
    cleanup();
    ver();
    expect(screen.queryByTestId("ficha-incompleta")).not.toBeInTheDocument();
  });

  it("o botão «Editar características» só aparece a quem edita", () => {
    ver(ATIVO, false);
    expect(screen.queryByRole("button", { name: "Editar características" })).not.toBeInTheDocument();
    cleanup();
    ver(ATIVO, true);
    expect(screen.getByRole("button", { name: "Editar características" })).toBeInTheDocument();
  });

  it("sem definições e sem valores não há secção; sem a leitura (base antiga ou sem acesso) também não", () => {
    m.dados = { ...LIDOS, defs: [], subtipos: [] };
    const { container } = ver({ ...ATIVO, subtipoId: null, camposTipo: {} });
    expect(container).toBeEmptyDOMElement();
    cleanup();
    m.dados = null;
    const sem = ver();
    expect(sem.container).toBeEmptyDOMElement();
  });

  it("o diálogo grava só o que mudou: o subtipo e os valores (null apaga), por rpc_ativo_campos_gravar", async () => {
    ver();
    fireEvent.click(screen.getByRole("button", { name: "Editar características" }));
    const processador = await screen.findByLabelText(/Processador/);
    expect((processador as HTMLInputElement).value).toBe("i7");
    fireEvent.change(processador, { target: { value: "i9" } });
    fireEvent.change(screen.getByLabelText(/Ecrã/), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(m.gravarValores).toHaveBeenCalledTimes(1));
    expect(m.gravarValores).toHaveBeenCalledWith("a1", "s-tablet", { processador: "i9", ecra: null });
  });

  it("um valor inválido não vai à base: o erro fica no campo", async () => {
    ver();
    fireEvent.click(screen.getByRole("button", { name: "Editar características" }));
    fireEvent.change(await screen.findByLabelText(/Ecrã/), { target: { value: "abc" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(await screen.findByText(/Escreva um número dentro dos limites/)).toBeInTheDocument();
    expect(m.gravarValores).not.toHaveBeenCalled();
  });

  it("o erro da base (ATV87) fica no campo da chave que o DETAIL diz", async () => {
    m.gravarValores.mockResolvedValue({ ok: false, codigo: "ATV87", chave: "processador", mensagem: "O valor de um campo não é válido." });
    ver();
    fireEvent.click(screen.getByRole("button", { name: "Editar características" }));
    fireEvent.change(await screen.findByLabelText(/Processador/), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(await screen.findByText("O valor de um campo não é válido.")).toBeInTheDocument();
    expect(screen.getByLabelText(/Processador/)).toHaveAttribute("aria-invalid", "true");
  });
});

describe("CaracteristicasDoAtivo: a leitura das definições falhou", () => {
  it("diz que não foi possível ler os campos, com «Tentar de novo» que refaz a leitura (em vez de a secção desaparecer sem explicação)", () => {
    m.dados = null;
    m.estado = "erro";
    ver();
    expect(screen.getByTestId("caracteristicas-erro-leitura")).toHaveTextContent("Não foi possível ler os campos deste tipo de ativo");
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(m.refazer).toHaveBeenCalledTimes(1);
  });

  it("uma recusa ou a base sem a função não é erro: nada aparece", () => {
    m.dados = null;
    m.estado = "recusado";
    const { container } = ver();
    expect(container).toBeEmptyDOMElement();
  });
});
