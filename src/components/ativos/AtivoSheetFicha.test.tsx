// P3: os campos da ficha no painel «Registar ativo» e «Editar ativo» (marca, modelo, fornecedor, garantia, código antigo, IT, horímetro e o IMEI do
// telemóvel). Cada campo só existe no tipo a que serve; o que se escreve vai à base num p_detalhes só com o que mudou; os erros da base (ATV60 a
// ATV63) saem traduzidos junto do campo. As escritas e as opções são simuladas.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
// P3b: os campos por tipo (definições lidas na base) não fazem parte deste teste: a leitura vem «ainda não disponível» e o painel e o detalhe ficam como antes.
vi.mock("@/hooks/ativos/useCamposTipo", () => ({
  CHAVE_CAMPOS: "ativos-campos",
  useCamposTipo: () => ({ estado: "indisponivel", dados: null, mensagem: null, refazer: () => {} }),
}));
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { ativoDaLinha, type Ativo, type OpcoesAtivo } from "./lib/tipos";

const m = vi.hoisted(() => ({ criar: vi.fn(), alterar: vi.fn(), patrimonio: vi.fn() }));
vi.mock("@/hooks/useCountries", () => ({ useCountries: () => ({ countries: [], loading: false, error: null }) }));
vi.mock("@/hooks/ativos/useAtivoMutacoes", () => ({ useAtivoMutacoes: () => ({ criar: m.criar, alterar: m.alterar }) }));
const OPCOES: OpcoesAtivo = {
  equipamentos: [{ id: "c1", nome: "Berbequim", vidaAnos: 5, vidaHoras: null, compra: 300, residual: 30 }],
  centrosCusto: [],
  armazens: [],
  podeVerArmazens: false,
};
vi.mock("@/hooks/ativos/useAtivosOpcoes", () => ({ useAtivosOpcoes: () => ({ opcoes: OPCOES, erro: null, aCarregar: false }) }));
const OPCOES_PATRIMONIO = {
  opcoes: { fornecedores: [{ id: "f1", nome: "Ferragens Silva" }, { id: "f2", nome: "Informática Sul" }], marcas: ["Dell", "HP"], modelos: ["Latitude"], valorCorteKit: 100, podeVerFornecedores: true },
  aCarregar: false, falhou: false,
};
vi.mock("@/hooks/ativos/usePatrimonioOpcoes", () => ({ usePatrimonioOpcoes: () => m.patrimonio() }));

import { AtivoSheet } from "./AtivoSheet";

function abrir(grupo: "servico" | "estrutura" | "pessoa", ativo: Ativo | null = null) {
  return render(
    <LanguageProvider>
      <AtivoSheet aberto grupo={grupo} ativo={ativo} aoFechar={vi.fn()} aoGuardar={vi.fn()} />
    </LanguageProvider>,
  );
}

const campo = (nome: RegExp | string) => screen.getByLabelText(nome) as HTMLInputElement;
const tem = (nome: RegExp | string) => screen.queryByLabelText(nome) !== null;
const escrever = (nome: RegExp | string, valor: string) => fireEvent.change(campo(nome), { target: { value: valor } });
function escolher(nome: RegExp, opcao: string) {
  fireEvent.keyDown(screen.getByRole("combobox", { name: nome }), { key: "Enter" });
  fireEvent.click(screen.getByRole("option", { name: opcao }));
}
const maisDetalhes = () => fireEvent.click(screen.getByRole("button", { name: /Mais detalhes/ }));
const guardar = () => fireEvent.click(screen.getByRole("button", { name: /^Guardar/ }));

/** Um portátil de pessoa pronto a gravar (só falta o que cada teste acrescenta). */
function portatil() {
  abrir("pessoa");
  escrever(/^Nome/, "Portátil Ana");
  escolher(/^Tipo/, "Portátil");
  escrever(/Valor de compra/, "900");
  maisDetalhes();
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-06-15T12:00:00"));
  window.localStorage.setItem("language", "pt");
  m.criar.mockReset().mockResolvedValue({ ok: true, id: "novo" });
  m.alterar.mockReset().mockResolvedValue({ ok: true, id: "a1" });
  m.patrimonio.mockReset().mockReturnValue(OPCOES_PATRIMONIO);
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("AtivoSheet: a ficha do equipamento", () => {
  it("em qualquer tipo há marca, modelo, fornecedor, garantia e código antigo", () => {
    abrir("estrutura");
    maisDetalhes();
    for (const nome of [/^Marca/, /^Modelo/, /^Fornecedor/, /^Garantia até/, /^Código antigo/]) expect(tem(nome), String(nome)).toBe(true);
  });

  it("os campos de IT só aparecem num portátil (pessoa) ou em eletrónica (estrutura)", () => {
    portatil();
    for (const nome of [/^Nome do computador/, /^Sistema operativo/, /^Memória RAM/, /^Disco/]) expect(tem(nome), String(nome)).toBe(true);
    cleanup();
    abrir("pessoa");
    escolher(/^Tipo/, "Telemóvel");
    maisDetalhes();
    expect(tem(/^Nome do computador/)).toBe(false);
    cleanup();
    abrir("estrutura");
    escolher(/^Tipo/, "Eletrónica");
    maisDetalhes();
    expect(tem(/^Nome do computador/)).toBe(true);
  });

  it("o horímetro só aparece numa máquina de serviço, com a data da leitura", () => {
    abrir("servico");
    maisDetalhes();
    expect(tem(/^Horímetro/)).toBe(true);
    expect(tem(/^Data da leitura/)).toBe(true);
    cleanup();
    portatil();
    expect(tem(/^Horímetro/)).toBe(false);
  });

  it("o fornecedor escolhe-se entre os da organização (e pode ficar vazio)", () => {
    portatil();
    const fornecedor = campo(/^Fornecedor/) as unknown as HTMLSelectElement;
    expect(Array.from(fornecedor.options).map((o) => o.textContent)).toEqual(["Sem fornecedor", "Ferragens Silva", "Informática Sul"]);
  });

  it("registar um portátil envia a ficha num p_detalhes, com os números como números", async () => {
    portatil();
    escrever(/^Marca/, "Dell");
    escrever(/^Modelo/, "Latitude 5440");
    fireEvent.change(campo(/^Fornecedor/), { target: { value: "f2" } });
    escrever(/^Garantia até/, "2028-06-15");
    escrever(/^Código antigo/, "PC-0007");
    escrever(/^Nome do computador/, "PC-ANA-01");
    escrever(/^Sistema operativo/, "Windows 11");
    escrever(/^Memória RAM/, "16");
    escrever(/^Disco/, "512");
    guardar();
    await waitFor(() => expect(m.criar).toHaveBeenCalledTimes(1));
    const [grupo, args] = m.criar.mock.calls[0] as [string, Record<string, unknown>];
    expect(grupo).toBe("pessoa");
    expect(args.p_detalhes).toEqual({
      marca: "Dell", modelo: "Latitude 5440", fornecedor_id: "f2", garantia_ate: "2028-06-15", codigo_antigo: "PC-0007",
      it_nome_pc: "PC-ANA-01", it_sistema: "Windows 11", it_ram_gb: 16, it_disco_gb: 512,
    });
  });

  it("sem escrever nada da ficha não vai p_detalhes (o registo é como antes)", async () => {
    portatil();
    guardar();
    await waitFor(() => expect(m.criar).toHaveBeenCalledTimes(1));
    expect((m.criar.mock.calls[0] as [string, Record<string, unknown>])[1]).not.toHaveProperty("p_detalhes");
  });

  it("um nome de computador com espaços não se envia: o erro fica junto do campo", async () => {
    portatil();
    escrever(/^Nome do computador/, "pc ana");
    guardar();
    expect(await screen.findByText(/só letras, dígitos e hífen/i)).toBeInTheDocument();
    expect(m.criar).not.toHaveBeenCalled();
    expect(campo(/^Nome do computador/)).toHaveAttribute("aria-invalid", "true");
  });

  it("uma garantia antes da data de compra não se envia", async () => {
    portatil();
    escrever(/^Garantia até/, "2025-01-01");
    guardar();
    expect(await screen.findByText(/não pode ser antes da compra/i)).toBeInTheDocument();
    expect(m.criar).not.toHaveBeenCalled();
  });

  it("o número de série de um telemóvel é o IMEI: 15 dígitos", async () => {
    abrir("pessoa");
    escrever(/^Nome/, "Telemóvel Rui");
    escolher(/^Tipo/, "Telemóvel");
    escrever(/Valor de compra/, "300");
    maisDetalhes();
    expect(screen.getByText(/IMEI/)).toBeInTheDocument();
    escrever(/^Número de série/, "12345");
    guardar();
    expect(await screen.findByText(/IMEI de um telemóvel tem 15 dígitos/)).toBeInTheDocument();
    expect(m.criar).not.toHaveBeenCalled();
    escrever(/^Número de série/, "356938035643809");
    guardar();
    await waitFor(() => expect(m.criar).toHaveBeenCalledTimes(1));
  });

  it("um erro ATV61 da base (fornecedor de outra organização ou apagado) sai junto do fornecedor", async () => {
    m.criar.mockResolvedValue({ ok: false, codigo: "ATV61", campo: "fornecedor", mensagem: "Este fornecedor já não existe nesta organização." });
    portatil();
    fireEvent.change(campo(/^Fornecedor/), { target: { value: "f1" } });
    guardar();
    expect(await screen.findByText("Este fornecedor já não existe nesta organização.")).toBeInTheDocument();
    expect(campo(/^Fornecedor/)).toHaveAttribute("aria-invalid", "true");
  });
});

describe("AtivoSheet: editar a ficha", () => {
  const portatilExistente = (): Ativo => {
    const a = ativoDaLinha({
      id: "a1", grupo: "pessoa", tipo: "portatil", nome: "Portátil Ana", forma_aquisicao: "comprado", data_compra: "2026-01-10", valor_compra: 900, vida_meses: 36, vida_origem: "manual",
      marca: "Dell", modelo: "Latitude", it_nome_pc: "PC-ANA-01", it_ram_gb: 16,
    });
    if (!a) throw new Error("ativo inválido no teste");
    return a;
  };

  it("abre com os campos preenchidos e a secção aberta; só vai à base o que mudou", async () => {
    abrir("pessoa", portatilExistente());
    expect(campo(/^Marca/).value).toBe("Dell");
    expect(campo(/^Memória RAM/).value).toBe("16");
    escrever(/^Memória RAM/, "32");
    guardar();
    await waitFor(() => expect(m.alterar).toHaveBeenCalledTimes(1));
    const [id, args] = m.alterar.mock.calls[0] as [string, Record<string, unknown>];
    expect(id).toBe("a1");
    expect(args.p_detalhes).toEqual({ it_ram_gb: 32 });
  });

  it("apagar a marca envia null", async () => {
    abrir("pessoa", portatilExistente());
    escrever(/^Marca/, "");
    guardar();
    await waitFor(() => expect(m.alterar).toHaveBeenCalledTimes(1));
    expect((m.alterar.mock.calls[0] as [string, Record<string, unknown>])[1].p_detalhes).toEqual({ marca: null });
  });
});

describe("AtivoSheet: o estado da lista de fornecedores", () => {
  const SEM_LISTA = { fornecedores: [], marcas: [], modelos: [], valorCorteKit: 100, podeVerFornecedores: true };

  it("a carregar: o campo diz «A carregar fornecedores…» (estado anunciado)", () => {
    m.patrimonio.mockReturnValue({ opcoes: null, aCarregar: true, falhou: false });
    abrir("estrutura");
    maisDetalhes();
    expect(screen.getByRole("status")).toHaveTextContent("A carregar fornecedores…");
  });

  it("falhou: o campo diz «Não foi possível carregar os fornecedores»", () => {
    m.patrimonio.mockReturnValue({ opcoes: null, aCarregar: false, falhou: true });
    abrir("estrutura");
    maisDetalhes();
    expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível carregar os fornecedores");
  });

  it("sem permissão (a base diz pode_ver_fornecedores falso, lista vazia): o campo explica o motivo", () => {
    m.patrimonio.mockReturnValue({ opcoes: { ...SEM_LISTA, podeVerFornecedores: false }, aCarregar: false, falhou: false });
    abrir("estrutura");
    maisDetalhes();
    expect(screen.getByRole("status")).toHaveTextContent(/suppliers\.view/);
  });

  it("lida com fornecedores: nenhum estado a dizer", () => {
    abrir("estrutura");
    maisDetalhes();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
