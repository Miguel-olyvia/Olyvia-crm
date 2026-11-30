// P3b: o separador «Campos» (configuração dos campos por tipo). Os campos FIXOS só se leem; a chave, o tipo de dado e o âmbito não mudam quando há valores; «Apagar» está desligado
// com o motivo; o nome que bate na regra do segredo avisa logo e não grava; as ações (subir, descer, desativar, apagar, sugeridos) chamam as RPC certas.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { prepararRadixNoJsdom } from "@/test/radixJsdomTeste";
import type { CamposTipoLidos, DefCampo } from "./lib/camposTipo";

const m = vi.hoisted(() => ({
  leitura: { estado: "ok", dados: null as unknown, mensagem: null as string | null, refazer: () => {} },
  gravarDefinicao: vi.fn(), apagarDefinicao: vi.fn(), ordenar: vi.fn(), gravarSubtipo: vi.fn(), apagarSubtipo: vi.fn(), aplicarSugeridos: vi.fn(),
}));
vi.mock("@/hooks/ativos/useCamposTipo", () => ({ CHAVE_CAMPOS: "ativos-campos", useCamposTipo: () => m.leitura }));
vi.mock("@/hooks/ativos/useCamposTipoMutacoes", () => ({
  useCamposTipoMutacoes: () => ({
    gravarDefinicao: m.gravarDefinicao, apagarDefinicao: m.apagarDefinicao, ordenar: m.ordenar, gravarSubtipo: m.gravarSubtipo, apagarSubtipo: m.apagarSubtipo,
    aplicarSugeridos: m.aplicarSugeridos, gravarValores: vi.fn(),
  }),
}));

import { CamposConfigPainel } from "./CamposConfigPainel";

const def = (p: Partial<DefCampo> & Pick<DefCampo, "chave" | "tipoDado">): DefCampo => ({
  id: `id-${p.chave}`, grupo: "pessoa", tipo: "telemovel", subtipoId: null, rotuloPt: p.chave, rotuloEn: null, ajudaPt: null, ajudaEn: null, opcoes: null, textoMax: null,
  minimo: null, maximo: null, casas: null, formato: null, unidade: null, obrigatorio: false, ordem: 10, ativo: true, nAtivos: 0, nPorOpcao: {}, ...p,
});

const LIDOS: CamposTipoLidos = {
  subtipos: [],
  defs: [
    def({ chave: "imei_2", tipoDado: "texto", rotuloPt: "IMEI 2", ordem: 10, nAtivos: 3, formato: "imei" }),
    def({ chave: "cor", tipoDado: "texto", rotuloPt: "Cor", ordem: 20, nAtivos: 0 }),
    def({ chave: "esim", tipoDado: "sim_nao", rotuloPt: "eSIM", ordem: 30, ativo: false, nAtivos: 0 }),
  ],
  fixos: { "pessoa/telemovel": ["marca", "modelo", "fornecedor_id", "garantia_ate", "codigo_antigo", "imei"] },
  podeConfigurar: true,
};

function ver() {
  return render(<LanguageProvider><CamposConfigPainel /></LanguageProvider>);
}
const linha = (chave: string) => screen.getByTestId(`def-${chave}`);

beforeAll(prepararRadixNoJsdom);
beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  m.leitura = { estado: "ok", dados: LIDOS, mensagem: null, refazer: () => {} };
  for (const f of [m.gravarDefinicao, m.apagarDefinicao, m.ordenar, m.gravarSubtipo, m.apagarSubtipo, m.aplicarSugeridos]) f.mockReset().mockResolvedValue({ ok: true });
});
afterEach(cleanup);

describe("Campos: o que se vê", () => {
  it("os campos fixos só se leem: etiqueta «fixo», sem botões nem campos de escrita", () => {
    ver();
    const fixos = screen.getByTestId("campos-fixos");
    for (const nome of ["Marca", "Modelo", "Fornecedor", "Garantia até", "Código antigo", "IMEI (número de série)"]) expect(within(fixos).getByText(nome), nome).toBeInTheDocument();
    expect(within(fixos).getAllByText("fixo")).toHaveLength(6);
    expect(within(fixos).queryAllByRole("button")).toHaveLength(0);
    expect(within(fixos).queryAllByRole("textbox")).toHaveLength(0);
  });

  it("os configuráveis mostram o tipo de dado, o obrigatório, o âmbito e quantos ativos têm valor; o desativado vem marcado", () => {
    ver();
    expect(linha("imei_2")).toHaveTextContent("Texto");
    expect(linha("imei_2")).toHaveTextContent("Todos os subtipos");
    expect(linha("imei_2")).toHaveTextContent("Ativos com valor: 3");
    expect(linha("esim")).toHaveTextContent("(desativado)");
    expect(within(linha("esim")).getByRole("button", { name: /^Reativar/ })).toBeInTheDocument();
  });

  it("a viatura e o fardamento aparecem desligados, com o porquê; as máquinas têm o seu tipo", () => {
    ver();
    expect(screen.getByRole("button", { name: "Viatura" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Fardamento" })).toBeDisabled();
    expect(screen.getByText("A viatura está na Frota: os campos dela são da Frota.")).toBeInTheDocument();
    expect(screen.getByText("O fardamento fica no Stock: não tem campos aqui.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Máquinas" })).toBeInTheDocument();
  });

  it("sem acesso (sem a permissão de configurar), com a leitura recusada ou a RPC por aplicar, diz-o", () => {
    m.leitura = { estado: "ok", dados: { ...LIDOS, podeConfigurar: false }, mensagem: null, refazer: () => {} };
    ver();
    expect(screen.getByText("Sem acesso à configuração dos campos")).toBeInTheDocument();
    cleanup();
    m.leitura = { estado: "indisponivel", dados: null, mensagem: null, refazer: () => {} };
    ver();
    expect(screen.getByText("Os campos por tipo ainda não estão disponíveis")).toBeInTheDocument();
  });
});

describe("Campos: apagar, ordenar e desativar", () => {
  it("Apagar está desligado com o motivo quando há ativos com valor; sem valores apaga (com confirmação)", async () => {
    ver();
    const comValores = within(linha("imei_2")).getByRole("button", { name: "Apagar IMEI 2" });
    expect(comValores).toBeDisabled();
    expect(comValores.getAttribute("aria-describedby")).toBe("apagar-motivo-imei_2");
    expect(screen.getByText("Há 3 ativos com valor neste campo: desative-o em vez de o apagar.")).toBeInTheDocument();
    const livre = within(linha("cor")).getByRole("button", { name: "Apagar Cor" });
    expect(livre).toBeEnabled();
    fireEvent.click(livre);
    fireEvent.click(await screen.findByRole("button", { name: "Apagar", hidden: false }));
    await waitFor(() => expect(m.apagarDefinicao).toHaveBeenCalledWith("id-cor"));
  });

  it("Subir e Descer são botões e mandam a lista inteira do tipo, na ordem nova", async () => {
    ver();
    expect(within(linha("imei_2")).getByRole("button", { name: "Subir IMEI 2" })).toBeDisabled();
    fireEvent.click(within(linha("imei_2")).getByRole("button", { name: "Descer IMEI 2" }));
    await waitFor(() => expect(m.ordenar).toHaveBeenCalledWith("pessoa", "telemovel", ["id-cor", "id-imei_2", "id-esim"]));
  });

  it("Desativar e Reativar mudam só o ativo", async () => {
    ver();
    fireEvent.click(within(linha("cor")).getByRole("button", { name: /^Desativar/ }));
    await waitFor(() => expect(m.gravarDefinicao).toHaveBeenCalledWith("id-cor", { ativo: false }));
    fireEvent.click(within(linha("esim")).getByRole("button", { name: /^Reativar/ }));
    await waitFor(() => expect(m.gravarDefinicao).toHaveBeenCalledWith("id-esim", { ativo: true }));
  });
});

describe("Campos: o diálogo de um campo", () => {
  it("com valores guardados, o identificador, o tipo de dado e o âmbito não mudam; sem valores, o identificador edita-se", async () => {
    ver();
    fireEvent.click(within(linha("imei_2")).getByRole("button", { name: "Editar IMEI 2" }));
    expect(await screen.findByLabelText("Identificador")).toBeDisabled();
    expect(screen.getByLabelText("Tipo de dado")).toBeDisabled();
    expect(screen.getByText(/Já há ativos com valor neste campo/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByLabelText("Identificador")).not.toBeInTheDocument());
    fireEvent.click(within(linha("cor")).getByRole("button", { name: "Editar Cor" }));
    expect(await screen.findByLabelText("Identificador")).toBeEnabled();
  });

  it("um nome ou identificador com cara de segredo avisa logo e não grava (palavra-passe, PIN, PUK, chaves, cartões)", async () => {
    ver();
    fireEvent.click(screen.getByRole("button", { name: "Novo campo" }));
    fireEvent.change(await screen.findByLabelText(/Nome do campo \(português\)/), { target: { value: "PIN do cartão SIM" } });
    expect(screen.getByTestId("aviso-segredo")).toHaveTextContent("Não se guardam palavras-passe, PIN, PUK, chaves nem números de cartão; os custos têm campos próprios.");
    fireEvent.click(screen.getByRole("button", { name: "Guardar campo" }));
    expect(m.gravarDefinicao).not.toHaveBeenCalled();
  });

  it("criar um campo gera o identificador do nome e manda tudo, com o que não serve ao tipo de dado a null", async () => {
    ver();
    fireEvent.click(screen.getByRole("button", { name: "Novo campo" }));
    fireEvent.change(await screen.findByLabelText(/Nome do campo \(português\)/), { target: { value: "Cor da capa" } });
    expect((screen.getByLabelText("Identificador") as HTMLInputElement).value).toBe("cor_da_capa");
    fireEvent.click(screen.getByRole("button", { name: "Guardar campo" }));
    await waitFor(() => expect(m.gravarDefinicao).toHaveBeenCalledTimes(1));
    expect(m.gravarDefinicao).toHaveBeenCalledWith(null, expect.objectContaining({
      grupo: "pessoa", tipo: "telemovel", subtipo_id: null, chave: "cor_da_capa", rotulo_pt: "Cor da capa", tipo_dado: "texto", obrigatorio: false,
      opcoes: null, minimo: null, maximo: null, casas: null, unidade: null, formato: null,
    }));
  });

  it("uma lista precisa de opções com nome; as opções têm Subir, Descer e Desativar em botões", async () => {
    ver();
    fireEvent.click(screen.getByRole("button", { name: "Novo campo" }));
    fireEvent.change(await screen.findByLabelText(/Nome do campo \(português\)/), { target: { value: "Operadora" } });
    fireEvent.change(screen.getByLabelText("Tipo de dado"), { target: { value: "lista" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar campo" }));
    expect(await screen.findByText("Uma lista precisa de pelo menos uma opção, com nome.")).toBeInTheDocument();
    expect(m.gravarDefinicao).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Acrescentar opção" }));
    fireEvent.change(screen.getByLabelText("Opção 1"), { target: { value: "Vodafone" } });
    fireEvent.click(screen.getByRole("button", { name: "Acrescentar opção" }));
    fireEvent.change(screen.getByLabelText("Opção 2"), { target: { value: "NOS" } });
    fireEvent.click(screen.getByRole("button", { name: "Subir opção 2" }));
    expect((screen.getByLabelText("Opção 1") as HTMLInputElement).value).toBe("NOS");
    fireEvent.click(screen.getByRole("button", { name: "Desativar opção 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar campo" }));
    await waitFor(() => expect(m.gravarDefinicao).toHaveBeenCalledTimes(1));
    expect(m.gravarDefinicao).toHaveBeenCalledWith(null, expect.objectContaining({
      tipo_dado: "lista",
      opcoes: [{ chave: "nos", rotulo_pt: "NOS", rotulo_en: null, ativa: false }, { chave: "vodafone", rotulo_pt: "Vodafone", rotulo_en: null, ativa: true }],
    }));
  });

  it("editar manda só o que mudou; sem mudanças fecha sem chamar a base", async () => {
    ver();
    fireEvent.click(within(linha("cor")).getByRole("button", { name: "Editar Cor" }));
    fireEvent.click(await screen.findByRole("button", { name: "Guardar campo" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Guardar campo" })).not.toBeInTheDocument());
    expect(m.gravarDefinicao).not.toHaveBeenCalled();
    fireEvent.click(within(linha("cor")).getByRole("button", { name: "Editar Cor" }));
    fireEvent.click(await screen.findByLabelText("Obrigatório"));
    fireEvent.click(screen.getByRole("button", { name: "Guardar campo" }));
    await waitFor(() => expect(m.gravarDefinicao).toHaveBeenCalledWith("id-cor", { obrigatorio: true }));
  });

  it("ligar o obrigatório diz quantos ativos ficam incompletos", async () => {
    m.gravarDefinicao.mockResolvedValue({ ok: true, incompletos: 4 });
    ver();
    fireEvent.click(within(linha("cor")).getByRole("button", { name: "Editar Cor" }));
    fireEvent.click(await screen.findByLabelText("Obrigatório"));
    fireEvent.click(screen.getByRole("button", { name: "Guardar campo" }));
    expect(await screen.findByText(/Ficam 4 ativos sem este campo obrigatório preenchido/)).toBeInTheDocument();
  });
});

describe("Campos: os sugeridos", () => {
  it("«Aplicar os campos sugeridos» só aparece numa organização sem nada, e diz quantos carregou", async () => {
    expect(screen.queryByRole("button", { name: "Aplicar os campos sugeridos" })).not.toBeInTheDocument();
    m.leitura = { estado: "ok", dados: { ...LIDOS, defs: [], fixos: LIDOS.fixos }, mensagem: null, refazer: () => {} };
    m.aplicarSugeridos.mockResolvedValue({ ok: true, inseridos: { subtipos: 15, campos: 47 } });
    ver();
    fireEvent.click(screen.getByRole("button", { name: "Aplicar os campos sugeridos" }));
    expect(await screen.findByText("Aplicados: 15 subtipos e 47 campos novos.")).toBeInTheDocument();
  });
});

describe("Campos: os subtipos ao mudar de tipo", () => {
  it("um «Novo subtipo» começado num tipo não sobrevive à mudança de tipo (senão gravava no tipo errado)", async () => {
    ver();
    fireEvent.click(screen.getByRole("button", { name: "Novo subtipo" }));
    fireEvent.change(screen.getByLabelText(/Nome do subtipo \(português\)/), { target: { value: "Tablet" } });
    fireEvent.click(screen.getByRole("button", { name: "Portátil" }));
    expect(screen.queryByLabelText(/Nome do subtipo \(português\)/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Novo subtipo" })).toBeInTheDocument();
    expect(m.gravarSubtipo).not.toHaveBeenCalled();
  });
});
