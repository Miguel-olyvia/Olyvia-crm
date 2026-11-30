// P2: a modalidade da forma de aquisição no painel «Registar ativo». Oferta (valor de compra) e comodato (renda) põem o zero sozinhos quando o
// campo está vazio e tiram-no ao sair; o zero que a modalidade pôs não é substituído pelo valor do catálogo nem fica escondido quando a forma muda;
// ao mudar a forma a modalidade volta à omissão; e os erros ATV55 e ATV56 da base aparecem junto do campo. As escritas e as opções são simuladas.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// P3b: os campos por tipo (definições lidas na base) não fazem parte deste teste: a leitura vem «ainda não disponível» e o painel e o detalhe ficam como antes.
vi.mock("@/hooks/ativos/useCamposTipo", () => ({
  CHAVE_CAMPOS: "ativos-campos",
  useCamposTipo: () => ({ estado: "indisponivel", dados: null, mensagem: null, refazer: () => {} }),
}));
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { OpcoesAtivo } from "./lib/tipos";

const m = vi.hoisted(() => ({ criar: vi.fn(), alterar: vi.fn() }));
vi.mock("@/hooks/useCountries", () => ({ useCountries: () => ({ countries: [], loading: false, error: null }) }));
vi.mock("@/hooks/ativos/useAtivoMutacoes", () => ({ useAtivoMutacoes: () => ({ criar: m.criar, alterar: m.alterar }) }));
const OPCOES: OpcoesAtivo = {
  equipamentos: [{ id: "c1", nome: "Berbequim", vidaAnos: 5, vidaHoras: null, compra: 300, residual: 30 }],
  centrosCusto: [],
  armazens: [],
  podeVerArmazens: false,
};
vi.mock("@/hooks/ativos/useAtivosOpcoes", () => ({ useAtivosOpcoes: () => ({ opcoes: OPCOES, erro: null, aCarregar: false }) }));
vi.mock("@/hooks/ativos/usePatrimonioOpcoes", () => ({ usePatrimonioOpcoes: () => ({ opcoes: null, aCarregar: false }) }));

import { AtivoSheet } from "./AtivoSheet";

function abrir(grupo: "servico" | "estrutura" | "pessoa") {
  return render(
    <LanguageProvider>
      <AtivoSheet aberto grupo={grupo} ativo={null} aoFechar={vi.fn()} aoGuardar={vi.fn()} />
    </LanguageProvider>,
  );
}

const campo = (nome: RegExp) => screen.getByLabelText(nome) as HTMLInputElement;
const escrever = (nome: RegExp, valor: string) => fireEvent.change(campo(nome), { target: { value: valor } });
const modalidade = () => screen.getByRole("combobox", { name: /^Modalidade/ });
function escolher(nome: RegExp, opcao: string) {
  fireEvent.keyDown(screen.getByRole("combobox", { name: nome }), { key: "Enter" });
  fireEvent.click(screen.getByRole("option", { name: opcao }));
}
const guardar = () => fireEvent.click(screen.getByRole("button", { name: /^Guardar/ }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-06-15T12:00:00"));
  window.localStorage.setItem("language", "pt");
  m.criar.mockReset().mockResolvedValue({ ok: true, id: "novo" });
  m.alterar.mockReset().mockResolvedValue({ ok: true, id: "a1" });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("AtivoSheet: a modalidade e o zero", () => {
  it("comprado: a modalidade começa em «Compra»; escolher «Oferta» põe o valor a zero e diz que não custa nada", () => {
    abrir("estrutura");
    expect(modalidade()).toHaveTextContent("Compra");
    expect(campo(/Valor de compra/).value).toBe("");
    escolher(/^Modalidade/, "Oferta");
    expect(modalidade()).toHaveTextContent("Oferta");
    expect(campo(/Valor de compra/).value).toBe("0");
    expect(screen.getByTestId("previa-conta")).toHaveTextContent("Uma oferta a zero não custa nada por mês.");
  });

  it("sair da oferta tira o zero que ela pôs; um valor escrito antes de escolher a oferta fica como está", () => {
    abrir("estrutura");
    escolher(/^Modalidade/, "Oferta");
    escolher(/^Modalidade/, "Permuta");
    expect(campo(/Valor de compra/).value).toBe("");
    escrever(/Valor de compra/, "250");
    escolher(/^Modalidade/, "Oferta");
    expect(campo(/Valor de compra/).value).toBe("250");
  });

  it("alugado: «Comodato» põe a renda a zero e sair dela tira o zero", () => {
    abrir("pessoa");
    fireEvent.click(screen.getByRole("radio", { name: /Alugado/ }));
    expect(modalidade()).toHaveTextContent("Renting");
    escolher(/^Modalidade/, "Comodato");
    expect(campo(/Renda mensal/).value).toBe("0");
    expect(screen.getByTestId("previa-conta")).toHaveTextContent("Um comodato não paga renda");
    escolher(/^Modalidade/, "Leasing");
    expect(campo(/Renda mensal/).value).toBe("");
  });

  it("no serviço, o zero da oferta não é substituído pelo valor do catálogo ao escolher o equipamento", () => {
    abrir("servico");
    escolher(/^Modalidade/, "Oferta");
    expect(campo(/Valor de compra/).value).toBe("0");
    fireEvent.click(screen.getByRole("radio", { name: /Berbequim/ }));
    expect(campo(/Valor de compra/).value).toBe("0");
  });

  it("mudar a forma põe a modalidade na omissão e não deixa um zero escondido no campo que voltou a aparecer", () => {
    abrir("pessoa");
    escolher(/^Modalidade/, "Oferta");
    expect(campo(/Valor de compra/).value).toBe("0");
    fireEvent.click(screen.getByRole("radio", { name: /Alugado/ }));
    expect(modalidade()).toHaveTextContent("Renting");
    escolher(/^Modalidade/, "Comodato");
    expect(campo(/Renda mensal/).value).toBe("0");
    fireEvent.click(screen.getByRole("radio", { name: /Comprado/ }));
    expect(modalidade()).toHaveTextContent("Compra");
    expect(campo(/Valor de compra/).value).toBe("");
    fireEvent.click(screen.getByRole("radio", { name: /Alugado/ }));
    expect(campo(/Renda mensal/).value).toBe("");
  });

  it("passar a Serviço (que nunca se aluga) volta à forma comprado e limpa a modalidade de aluguer", () => {
    abrir("pessoa");
    fireEvent.click(screen.getByRole("radio", { name: /Alugado/ }));
    escolher(/^Modalidade/, "Comodato");
    fireEvent.click(screen.getByRole("radio", { name: /Serviço/ }));
    expect(modalidade()).toHaveTextContent("Compra");
    expect(screen.queryByLabelText(/Renda mensal/)).not.toBeInTheDocument();
  });

  it("uma oferta a zero segue para a base com o valor 0 e a modalidade em p_detalhes; sem escolher modalidade não vai p_detalhes", async () => {
    abrir("estrutura");
    escrever(/^Nome/, "Mesa");
    escolher(/^Tipo/, "Mobiliário");
    escolher(/^Modalidade/, "Oferta");
    guardar();
    await waitFor(() => expect(m.criar).toHaveBeenCalledTimes(1));
    expect(m.criar).toHaveBeenCalledWith("estrutura", expect.objectContaining({ p_valor_compra: 0, p_detalhes: { modalidade: "oferta" } }));
    cleanup();
    m.criar.mockClear();
    abrir("estrutura");
    escrever(/^Nome/, "Mesa");
    escolher(/^Tipo/, "Mobiliário");
    escrever(/Valor de compra/, "100");
    guardar();
    await waitFor(() => expect(m.criar).toHaveBeenCalledTimes(1));
    expect(m.criar.mock.calls[0][1]).not.toHaveProperty("p_detalhes");
  });
});

describe("AtivoSheet: os erros ATV55 e ATV56 da base ficam junto do campo", () => {
  function preencherEstrutura() {
    escrever(/^Nome/, "Mesa");
    escolher(/^Tipo/, "Mobiliário");
    escrever(/Valor de compra/, "100");
  }

  it("ATV55: a modalidade fica marcada como inválida e o texto aparece junto dela", async () => {
    m.criar.mockResolvedValue({ ok: false, codigo: "ATV55", mensagem: "Esta modalidade não serve para a forma de aquisição do ativo." });
    abrir("estrutura");
    preencherEstrutura();
    guardar();
    await waitFor(() => expect(modalidade()).toHaveAttribute("aria-invalid", "true"));
    expect(screen.getByText("Esta modalidade não serve para a forma de aquisição do ativo.")).toBeInTheDocument();
  });

  it("ATV56 num comprado: o erro fica no valor de compra", async () => {
    m.criar.mockResolvedValue({ ok: false, codigo: "ATV56", campo: "valorCompra", mensagem: "O custo zero só serve numa oferta (valor de compra) ou num comodato (renda)." });
    abrir("estrutura");
    preencherEstrutura();
    guardar();
    await waitFor(() => expect(campo(/Valor de compra/)).toHaveAttribute("aria-invalid", "true"));
    expect(screen.getByText(/O custo zero só serve numa oferta/)).toBeInTheDocument();
  });

  it("ATV56 num alugado: o erro fica na renda", async () => {
    m.criar.mockResolvedValue({ ok: false, codigo: "ATV56", campo: "renda", mensagem: "O custo zero só serve numa oferta (valor de compra) ou num comodato (renda)." });
    abrir("pessoa");
    fireEvent.click(screen.getByRole("radio", { name: /Alugado/ }));
    escrever(/^Nome/, "Portátil");
    escolher(/^Tipo/, "Portátil");
    escrever(/Renda mensal/, "300");
    guardar();
    await waitFor(() => expect(campo(/Renda mensal/)).toHaveAttribute("aria-invalid", "true"));
  });
});
