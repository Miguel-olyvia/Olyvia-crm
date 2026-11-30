// P3b: os campos por tipo no painel de editar um ativo. Aparecem na secção recolhida (o subtipo e os campos do tipo), só levam à base o que mudou (`p_detalhes`: `subtipo_id` e
// `campos_tipo`), o erro da base (ATV87) fica no campo da chave, e sem as definições lidas nada se envia (nunca se apaga um valor por não se saber que campos há).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { CamposTipoLidos, DefCampo } from "./lib/camposTipo";
import type { Ativo } from "./lib/tipos";

const m = vi.hoisted(() => ({ criar: vi.fn(), alterar: vi.fn(), leitura: null as unknown }));
vi.mock("@/hooks/useCountries", () => ({ useCountries: () => ({ countries: [], loading: false, error: null }) }));
vi.mock("@/hooks/ativos/useAtivoMutacoes", () => ({ useAtivoMutacoes: () => ({ criar: m.criar, alterar: m.alterar }) }));
vi.mock("@/hooks/ativos/useAtivosOpcoes", () => ({
  useAtivosOpcoes: () => ({ opcoes: { equipamentos: [], centrosCusto: [], armazens: [], podeVerArmazens: false }, erro: null, aCarregar: false }),
}));
vi.mock("@/hooks/ativos/usePatrimonioOpcoes", () => ({ usePatrimonioOpcoes: () => ({ opcoes: null, aCarregar: false, falhou: false }) }));
vi.mock("@/hooks/ativos/useRequisicoesMaquina", () => ({ useRequisicoesMaquina: () => ({ requisicoes: [], aCarregar: false, indisponivel: false, truncado: false }) }));
vi.mock("@/hooks/ativos/useCamposTipo", () => ({
  CHAVE_CAMPOS: "ativos-campos",
  useCamposTipo: () => (m.leitura ?? { estado: "indisponivel", dados: null, mensagem: null, refazer: () => {} }),
}));

import { AtivoSheet } from "./AtivoSheet";

const def = (p: Partial<DefCampo> & Pick<DefCampo, "chave" | "tipoDado">): DefCampo => ({
  id: `id-${p.chave}`, grupo: "pessoa", tipo: "portatil", subtipoId: null, rotuloPt: p.chave, rotuloEn: null, ajudaPt: null, ajudaEn: null, opcoes: null, textoMax: null,
  minimo: null, maximo: null, casas: null, formato: null, unidade: null, obrigatorio: false, ordem: 10, ativo: true, nAtivos: null, nPorOpcao: {}, ...p,
});

const LIDOS: CamposTipoLidos = {
  subtipos: [
    { id: "s-tablet", grupo: "pessoa", tipo: "portatil", chave: "tablet", rotuloPt: "Tablet", rotuloEn: null, ordem: 10, ativo: true },
    { id: "s-pc", grupo: "pessoa", tipo: "portatil", chave: "pc_fixo", rotuloPt: "PC fixo", rotuloEn: null, ordem: 20, ativo: true },
  ],
  defs: [
    def({ chave: "processador", tipoDado: "texto", rotuloPt: "Processador", ordem: 10 }),
    def({ chave: "imei_dados", tipoDado: "texto", rotuloPt: "IMEI (dados móveis)", ordem: 20, formato: "imei", subtipoId: "s-tablet" }),
    def({ chave: "ecra", tipoDado: "numero", rotuloPt: "Ecrã", ordem: 30, casas: 1, unidade: "pol." }),
    def({ chave: "telemovel_cor", tipoDado: "texto", rotuloPt: "Cor do telemóvel", tipo: "telemovel", ordem: 10 }),
  ],
  fixos: {}, podeConfigurar: false,
};

const ATIVO: Ativo = {
  id: "a1", grupo: "pessoa", tipo: "portatil", nome: "Portátil da Ana", codigo: "PES-1", numSerie: null, catEquipamentoId: null, dataCompra: "2026-01-15", valorCompra: 1200,
  valorResidual: 0, vidaMeses: 36, manutencaoAno: 0, centroCustoId: null, localizacao: null, notas: null, estado: "ativo", desativadoEm: null, desativadoMotivo: null,
  desativadoNota: null, catEquipamento: null, atribuicao: null, ligado: false, forma: "comprado", rendaMensal: null, inicioAluguer: null, fimAluguer: null, vidaOrigem: "manual",
  armazem: null, armazemLigado: false, ocupacoes: [], subtipoId: null, camposTipo: { processador: "i7", ecra: 15.6 },
};

function abrir(ativo: Ativo = ATIVO) {
  render(<LanguageProvider><AtivoSheet aberto grupo="pessoa" ativo={ativo} aoFechar={vi.fn()} aoGuardar={vi.fn()} /></LanguageProvider>);
}
// Um ativo com código (ou outro detalhe) já abre a secção; só se clica se estiver fechada.
const abrirDetalhes = () => {
  const botao = screen.getByRole("button", { name: /Mais detalhes/ });
  if (botao.getAttribute("aria-expanded") !== "true") fireEvent.click(botao);
};
const guardar = () => fireEvent.click(screen.getByRole("button", { name: /Guardar/ }));
const detalhesEnviados = () => (m.alterar.mock.calls[0]?.[1] as { p_detalhes?: Record<string, unknown> } | undefined)?.p_detalhes;

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  m.leitura = { estado: "ok", dados: LIDOS, mensagem: null, refazer: () => {} };
  m.alterar.mockReset().mockResolvedValue({ ok: true });
  m.criar.mockReset().mockResolvedValue({ ok: true });
});
afterEach(cleanup);

describe("AtivoSheet: os campos por tipo", () => {
  it("mostra o subtipo e os campos do tipo (e do subtipo escolhido), com os valores que o ativo já tem; os de outro tipo não", async () => {
    abrir();
    abrirDetalhes();
    expect(await screen.findByLabelText("Subtipo")).toBeInTheDocument();
    expect((screen.getByLabelText(/Processador/) as HTMLInputElement).value).toBe("i7");
    expect((screen.getByLabelText(/Ecrã/) as HTMLInputElement).value).toBe("15,6");
    expect(screen.queryByLabelText(/IMEI \(dados móveis\)/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Cor do telemóvel/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Subtipo"), { target: { value: "s-tablet" } });
    expect(screen.getByLabelText(/IMEI \(dados móveis\)/)).toBeInTheDocument();
  });

  it("só vai à base o que mudou: o subtipo e o valor escrito (p_detalhes)", async () => {
    abrir();
    abrirDetalhes();
    fireEvent.change(await screen.findByLabelText("Subtipo"), { target: { value: "s-tablet" } });
    fireEvent.change(screen.getByLabelText(/IMEI \(dados móveis\)/), { target: { value: "356938035643809" } });
    guardar();
    await waitFor(() => expect(m.alterar).toHaveBeenCalledTimes(1));
    expect(detalhesEnviados()).toEqual({ subtipo_id: "s-tablet", campos_tipo: { imei_dados: "356938035643809" } });
  });

  it("sem nada mudado não manda subtipo nem campos", async () => {
    abrir();
    abrirDetalhes();
    await screen.findByLabelText("Subtipo");
    fireEvent.change(screen.getByLabelText(/^Nome/, { selector: "#ativo-nome" }), { target: { value: "Portátil da Ana B" } });
    guardar();
    await waitFor(() => expect(m.alterar).toHaveBeenCalledTimes(1));
    expect(detalhesEnviados()).toBeUndefined();
  });

  it("mudar o subtipo manda null nos valores que deixam de servir e avisa antes de gravar", async () => {
    abrir({ ...ATIVO, subtipoId: "s-tablet", camposTipo: { processador: "i7", imei_dados: "356938035643809" } });
    abrirDetalhes();
    fireEvent.change(await screen.findByLabelText("Subtipo"), { target: { value: "s-pc" } });
    expect(screen.getByTestId("aviso-campos-perdem")).toHaveTextContent("Ao gravar perdem-se: IMEI (dados móveis)");
    guardar();
    await waitFor(() => expect(m.alterar).toHaveBeenCalledTimes(1));
    expect(detalhesEnviados()).toEqual({ subtipo_id: "s-pc", campos_tipo: { imei_dados: null } });
  });

  it("um valor inválido (IMEI com 14 dígitos) fica no campo e não vai à base; a secção recolhida abre", async () => {
    abrir({ ...ATIVO, subtipoId: "s-tablet" });
    abrirDetalhes();
    fireEvent.change(await screen.findByLabelText(/IMEI \(dados móveis\)/), { target: { value: "35693803564380" } });
    guardar();
    expect(await screen.findByText("Um IMEI tem 15 dígitos.")).toBeInTheDocument();
    expect(m.alterar).not.toHaveBeenCalled();
  });

  it("o erro da base (ATV87) fica no campo da chave que o DETAIL diz", async () => {
    m.alterar.mockResolvedValue({ ok: false, codigo: "ATV87", chaveCampoTipo: "processador", mensagem: "O valor de um campo não é válido." });
    abrir();
    abrirDetalhes();
    fireEvent.change(await screen.findByLabelText(/Processador/), { target: { value: "x" } });
    guardar();
    expect(await screen.findByText("O valor de um campo não é válido.")).toBeInTheDocument();
    expect(screen.getByLabelText(/Processador/)).toHaveAttribute("aria-invalid", "true");
  });

  it("sem as definições lidas (a carregar, recusadas ou a RPC por aplicar) não há secção e NADA se manda: um valor guardado nunca se apaga por não se saber que campos há", async () => {
    m.leitura = { estado: "indisponivel", dados: null, mensagem: null, refazer: () => {} };
    abrir();
    abrirDetalhes();
    expect(screen.queryByLabelText("Subtipo")).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/^Nome/, { selector: "#ativo-nome" }), { target: { value: "Portátil da Ana B" } });
    guardar();
    await waitFor(() => expect(m.alterar).toHaveBeenCalledTimes(1));
    expect(detalhesEnviados()).toBeUndefined();
  });
});

function escolher(nome: RegExp, opcao: string) {
  fireEvent.keyDown(screen.getByRole("combobox", { name: nome }), { key: "Enter" });
  fireEvent.click(screen.getByRole("option", { name: opcao }));
}

describe("AtivoSheet: o aviso «Ao gravar perdem-se» e a secção «Mais detalhes»", () => {
  it("em edição a secção abre sozinha quando o ativo já tem subtipo ou valores dos campos por tipo, e fica fechada quando não tem nada", () => {
    abrir({ ...ATIVO, codigo: null });
    expect(screen.getByRole("button", { name: /Mais detalhes/ })).toHaveAttribute("aria-expanded", "true");
    cleanup();
    abrir({ ...ATIVO, codigo: null, camposTipo: {} });
    expect(screen.getByRole("button", { name: /Mais detalhes/ })).toHaveAttribute("aria-expanded", "false");
    cleanup();
    abrir({ ...ATIVO, codigo: null, camposTipo: {}, subtipoId: "s-tablet" });
    expect(screen.getByRole("button", { name: /Mais detalhes/ })).toHaveAttribute("aria-expanded", "true");
  });

  it("mudar o tipo com a secção fechada mostra o aviso junto do tipo (sem abrir «Mais detalhes») e manda null nos valores que se perdem", async () => {
    abrir({ ...ATIVO, codigo: null });
    const botao = screen.getByRole("button", { name: /Mais detalhes/ });
    fireEvent.click(botao);
    expect(botao).toHaveAttribute("aria-expanded", "false");
    escolher(/^Tipo/, "Telemóvel");
    expect(screen.getByTestId("aviso-campos-perdem")).toHaveTextContent("Ao gravar perdem-se: Processador, Ecrã");
    expect(screen.queryByLabelText(/Processador/)).not.toBeInTheDocument();
    guardar();
    await waitFor(() => expect(m.alterar).toHaveBeenCalledTimes(1));
    expect(detalhesEnviados()).toEqual({ campos_tipo: { processador: null, ecra: null } });
  });
});

describe("AtivoSheet: a leitura das definições dos campos", () => {
  it("enquanto as definições se leem diz-o e não grava (um obrigatório ou um valor guardado ficaria às cegas)", () => {
    m.leitura = { estado: "a_carregar", dados: null, mensagem: null, refazer: () => {} };
    abrir({ ...ATIVO, codigo: null, camposTipo: {} });
    expect(screen.getByTestId("campos-a-carregar")).toHaveTextContent("A carregar as características…");
    expect(screen.getByRole("button", { name: /Guardar/ })).toBeDisabled();
    fireEvent.submit(screen.getByRole("button", { name: /Guardar/ }).closest("form") as HTMLFormElement);
    expect(m.alterar).not.toHaveBeenCalled();
  });

  it("se a leitura falhou diz-o, com «Tentar de novo», e não grava até as definições chegarem", () => {
    const refazer = vi.fn();
    m.leitura = { estado: "erro", dados: null, mensagem: "x", refazer };
    abrir({ ...ATIVO, codigo: null, camposTipo: {} });
    expect(screen.getByTestId("campos-erro-leitura")).toHaveTextContent("Não foi possível ler os campos deste tipo de ativo");
    expect(screen.getByRole("button", { name: /Guardar/ })).toBeDisabled();
    fireEvent.submit(screen.getByRole("button", { name: /Guardar/ }).closest("form") as HTMLFormElement);
    expect(m.alterar).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(refazer).toHaveBeenCalledTimes(1);
  });

  it("uma recusa ou a base sem a função (indisponível) não bloqueia: sem definições nada se envia, e grava-se como antes", async () => {
    m.leitura = { estado: "recusado", dados: null, mensagem: null, refazer: () => {} };
    abrir({ ...ATIVO, codigo: null, camposTipo: {} });
    expect(screen.queryByTestId("campos-erro-leitura")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Guardar/ })).toBeEnabled();
    fireEvent.change(screen.getByLabelText(/^Nome/, { selector: "#ativo-nome" }), { target: { value: "Portátil B" } });
    guardar();
    await waitFor(() => expect(m.alterar).toHaveBeenCalledTimes(1));
  });
});
