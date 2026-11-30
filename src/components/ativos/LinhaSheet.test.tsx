// «Registar linha» e «Editar linha» (P5): o formulário, só pelas RPC do desenho (simuladas). O número aceita as duas formas e segue já normalizado; a mensalidade, o
// operador e o aparelho só aparecem a quem pode vê-los; um erro da base fica no campo certo; ao editar só segue o que mudou; nada guarda PIN nem PUK.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { LinhaLida } from "./lib/linhas";

const m = vi.hoisted(() => ({ gravar: vi.fn(), patrimonio: vi.fn(), opcoes: vi.fn() }));
vi.mock("@/hooks/ativos/useLinhaMutacoes", () => ({
  useLinhaMutacoes: () => ({ gravar: m.gravar, cancelar: vi.fn(), atribuir: vi.fn(), devolver: vi.fn(), definirAparelho: vi.fn() }),
}));
vi.mock("@/hooks/ativos/usePatrimonioOpcoes", () => ({ usePatrimonioOpcoes: (ligado: boolean) => m.patrimonio(ligado) }));
vi.mock("@/hooks/ativos/useLinhas", () => ({ useLinhasOpcoes: (ligado: boolean) => m.opcoes(ligado) }));

import { LinhaSheet } from "./LinhaSheet";

const LIDA = {
  id: "n1", numero: "+351912345678", tipo: "voz", plano: "Tarifário Empresas 15", dadosGb: 20, dadosIlimitados: false, fidelizacaoAte: "2028-10-31", estado: "ativa", canceladaEm: null,
  notas: null, operadorId: "op1", operadorNome: "NOS", atribuida: true, atribuicaoId: "at1", atribuidaDesde: "2026-01-01", pessoaId: "p1", pessoaNome: "Ana", temAparelho: true,
  aparelhoId: "a1", aparelhoCodigo: "TLM-001", aparelhoNome: "iPhone 15", aparelhoEstado: "ativo", utilizadorDiferente: false, mensalidade: 15, moeda: "EUR",
  atribuicoes: [], eventos: [], podeVerCustos: true, podeEditar: true, podeVerFornecedores: true, podeVerNomes: true, podeVerAparelhos: true,
} as unknown as LinhaLida;

const aoFechar = vi.fn();
const aoGuardar = vi.fn();
function abrir(o: { linha?: LinhaLida | null; custos?: boolean; fornecedores?: boolean; aparelhos?: boolean } = {}) {
  return render(
    <LanguageProvider>
      <LinhaSheet
        aberto linha={o.linha ?? null} podeVerCustos={o.custos ?? true} podeVerFornecedores={o.fornecedores ?? true} podeVerAparelhos={o.aparelhos ?? true}
        aoFechar={aoFechar} aoGuardar={aoGuardar}
      />
    </LanguageProvider>,
  );
}
const escrever = (nome: string | RegExp, valor: string) => fireEvent.change(screen.getByLabelText(nome), { target: { value: valor } });
const guardar = () => fireEvent.click(screen.getByRole("button", { name: "Guardar linha" }));

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  m.gravar.mockReset().mockResolvedValue({ ok: true, id: "n9" });
  m.patrimonio.mockReset().mockReturnValue({ opcoes: { fornecedores: [{ id: "op1", nome: "NOS" }, { id: "op2", nome: "Vodafone" }], marcas: [], modelos: [], valorCorteKit: 100, podeVerFornecedores: true }, aCarregar: false, falhou: false, recusado: false });
  m.opcoes.mockReset().mockReturnValue({ opcoes: { pessoas: [], aparelhos: [{ id: "a1", codigo: "TLM-001", nome: "iPhone 15" }, { id: "a2", codigo: "TLM-002", nome: "Galaxy S24" }] }, aCarregar: false, falhou: false });
  aoFechar.mockReset();
  aoGuardar.mockReset();
});
afterEach(cleanup);

describe("LinhaSheet: registar", () => {
  it("abre com o título de registar, e as notas avisam que não se escreve o PIN nem o PUK", () => {
    abrir();
    expect(screen.getByRole("dialog", { name: "Registar linha" })).toBeInTheDocument();
    expect(screen.getByText(/Não escreva aqui o PIN nem o PUK/)).toBeInTheDocument();
    // Nenhum campo pede PIN, PUK nem código.
    expect(screen.queryByLabelText(/PIN|PUK|código/i)).not.toBeInTheDocument();
  });

  it("sem ativos.custos.view não há mensalidade nem moeda; sem poder ver fornecedores não há operador; sem ativos.view não há aparelho", () => {
    abrir({ custos: false, fornecedores: false, aparelhos: false });
    expect(screen.queryByLabelText(/^Mensalidade/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Moeda")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Operador")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Aparelho")).not.toBeInTheDocument();
    expect(m.patrimonio).toHaveBeenLastCalledWith(false);
  });

  it("o título da secção só fala de custo a quem pode ver custos (sem ativos.custos.view é só «Dados»)", () => {
    const a = abrir({ custos: false });
    expect(screen.getByRole("heading", { name: "Dados" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /custo/i })).not.toBeInTheDocument();
    a.unmount();
    abrir({ custos: true });
    expect(screen.getByRole("heading", { name: "Dados e custo" })).toBeInTheDocument();
  });

  it("a meio da gravação o painel não fecha (nem por Escape nem em Cancelar); depois de gravar avisa e fecha", async () => {
    let resolver: (r: { ok: boolean; id: string }) => void = () => {};
    m.gravar.mockReturnValue(new Promise((r) => { resolver = r; }));
    abrir();
    escrever(/^Número/, "912345678");
    escrever(/^Tipo de linha/, "voz");
    guardar();
    await waitFor(() => expect(screen.getByRole("button", { name: "Cancelar" })).toBeDisabled());
    expect(screen.getByRole("button", { name: "Guardar linha" })).toBeDisabled();
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(aoFechar).not.toHaveBeenCalled();
    expect(m.gravar).toHaveBeenCalledTimes(1);
    resolver({ ok: true, id: "n9" });
    await waitFor(() => expect(aoGuardar).toHaveBeenCalledTimes(1));
    expect(aoFechar).toHaveBeenCalledTimes(1);
  });

  it("fora de uma gravação, Escape fecha o painel", () => {
    abrir();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(aoFechar).toHaveBeenCalledTimes(1);
  });

  it("com custos, fornecedores e aparelhos mostra-os", () => {
    abrir();
    expect(screen.getByLabelText(/^Mensalidade/)).toBeInTheDocument();
    expect(screen.getByLabelText("Moeda")).toBeInTheDocument();
    expect(screen.getByLabelText("Operador")).toBeInTheDocument();
    expect(screen.getByLabelText("Aparelho")).toBeInTheDocument();
  });

  it("ao registar não há campo de estado (a linha nasce ativa)", () => {
    abrir();
    expect(screen.queryByLabelText("Estado")).not.toBeInTheDocument();
  });

  it("vazio não grava: o número e o tipo ficam com erro junto do campo, e o foco vai para o primeiro", async () => {
    abrir();
    guardar();
    expect(await screen.findByText("Escreva o número da linha.")).toBeInTheDocument();
    expect(screen.getByLabelText(/^Número/)).toHaveAttribute("aria-invalid", "true");
    expect(m.gravar).not.toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText(/^Número/)));
  });

  it("um número que não é número é recusado no próprio campo, sem chamar a base", async () => {
    abrir();
    escrever(/^Número/, "12345");
    escrever(/^Tipo de linha/, "voz");
    guardar();
    expect(await screen.findByText(/Escreva um número de telefone/)).toBeInTheDocument();
    expect(m.gravar).not.toHaveBeenCalled();
  });

  it("os dados em GB desaparecem com «Dados ilimitados» (e o que lá estava sai com eles)", () => {
    abrir();
    escrever(/^Dados \(GB\)/, "20");
    fireEvent.click(screen.getByLabelText("Dados ilimitados"));
    expect(screen.queryByLabelText(/^Dados \(GB\)/)).not.toBeInTheDocument();
  });

  it("grava com p_dados (o número JÁ normalizado, os números convertidos) e depois avisa e fecha", async () => {
    abrir();
    escrever(/^Número/, " 912 345 678 ");
    escrever(/^Tipo de linha/, "voz");
    escrever(/^Mensalidade/, "15,00");
    escrever("Operador", "op1");
    escrever("Aparelho", "a2");
    guardar();
    await waitFor(() => expect(m.gravar).toHaveBeenCalledTimes(1));
    expect(m.gravar).toHaveBeenCalledWith(null, { numero: "+351912345678", tipo: "voz", operador_id: "op1", mensalidade: 15, moeda: "EUR", aparelho_ativo_id: "a2" });
    await waitFor(() => expect(aoFechar).toHaveBeenCalled());
    expect(aoGuardar).toHaveBeenCalledWith({ numero: "+351 912 345 678", edicao: false });
  });

  it("um número repetido (ATV76) aparece no campo do número, e o painel fica aberto", async () => {
    m.gravar.mockResolvedValue({ ok: false, codigo: "ATV76", campo: "numero", mensagem: "já existe uma linha ativa com este número." });
    abrir();
    escrever(/^Número/, "912345678");
    escrever(/^Tipo de linha/, "voz");
    guardar();
    expect(await screen.findByText("já existe uma linha ativa com este número.")).toBeInTheDocument();
    expect(screen.getByLabelText(/^Número/)).toHaveAttribute("aria-invalid", "true");
    expect(aoFechar).not.toHaveBeenCalled();
    expect(aoGuardar).not.toHaveBeenCalled();
  });

  it("um aparelho que não serve (ATV77) aparece no campo do aparelho; um erro sem campo vai para o aviso de baixo", async () => {
    m.gravar.mockResolvedValueOnce({ ok: false, codigo: "ATV77", campo: "aparelhoId", mensagem: "o aparelho tem de ser um telemóvel ativo desta organização." });
    abrir();
    escrever(/^Número/, "912345678");
    escrever(/^Tipo de linha/, "voz");
    escrever("Aparelho", "a2");
    guardar();
    expect(await screen.findByText("o aparelho tem de ser um telemóvel ativo desta organização.")).toBeInTheDocument();
    expect(screen.getByLabelText("Aparelho")).toHaveAttribute("aria-invalid", "true");
    m.gravar.mockResolvedValueOnce({ ok: false, codigo: null, campo: null, mensagem: "Algo falhou." });
    guardar();
    expect(await screen.findByRole("alert")).toHaveTextContent("Algo falhou.");
  });
});

describe("LinhaSheet: editar", () => {
  it("abre com o título de editar, os campos da linha (o número formatado) e o estado ativa ou suspensa", () => {
    abrir({ linha: LIDA });
    expect(screen.getByRole("dialog", { name: "Editar linha" })).toBeInTheDocument();
    expect(screen.getByLabelText(/^Número/)).toHaveValue("+351 912 345 678");
    expect(screen.getByLabelText(/^Mensalidade/)).toHaveValue("15");
    expect(screen.getByLabelText("Estado")).toHaveValue("ativa");
  });

  it("sem nenhuma alteração não chama a base e fecha", async () => {
    abrir({ linha: LIDA });
    guardar();
    await waitFor(() => expect(aoFechar).toHaveBeenCalled());
    expect(m.gravar).not.toHaveBeenCalled();
  });

  it("escrever o mesmo número de outra forma não é uma alteração", async () => {
    abrir({ linha: LIDA });
    escrever(/^Número/, "912345678");
    guardar();
    await waitFor(() => expect(aoFechar).toHaveBeenCalled());
    expect(m.gravar).not.toHaveBeenCalled();
  });

  it("só segue o que mudou (o que se apaga vai a null) e diz «atualizada»", async () => {
    abrir({ linha: LIDA });
    escrever(/^Plano/, "");
    escrever("Estado", "suspensa");
    escrever("Aparelho", "");
    guardar();
    await waitFor(() => expect(m.gravar).toHaveBeenCalledTimes(1));
    expect(m.gravar).toHaveBeenCalledWith("n1", { plano: null, estado: "suspensa", aparelho_ativo_id: null });
    await waitFor(() => expect(aoGuardar).toHaveBeenCalledWith({ numero: "+351 912 345 678", edicao: true }));
  });

  it("o aparelho atual fica na lista mesmo que a base já não o ofereça (um telemóvel desativado entretanto)", () => {
    m.opcoes.mockReturnValue({ opcoes: { pessoas: [], aparelhos: [{ id: "a2", codigo: "TLM-002", nome: "Galaxy S24" }] }, aCarregar: false, falhou: false });
    abrir({ linha: LIDA });
    expect(screen.getByRole("option", { name: "TLM-001 · iPhone 15" })).toBeInTheDocument();
    expect(screen.getByLabelText("Aparelho")).toHaveValue("a1");
  });
});
