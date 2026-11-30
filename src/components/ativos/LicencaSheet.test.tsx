// «Registar licença» e «Editar licença» (P4): o formulário, só pelas RPC do desenho (simuladas). O campo da credencial avisa que não se escreve a palavra-passe
// nem a chave; o custo e o fornecedor só aparecem a quem pode vê-los; um erro da base fica no campo certo; ao editar só segue o que mudou.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { LicencaLida } from "./lib/licencas";

const m = vi.hoisted(() => ({ gravar: vi.fn(), patrimonio: vi.fn(), opcoes: vi.fn() }));
vi.mock("@/hooks/ativos/useLicencaMutacoes", () => ({
  useLicencaMutacoes: () => ({ gravar: m.gravar, cancelar: vi.fn(), atribuirLugar: vi.fn(), fecharLugar: vi.fn(), gravarRefaturacao: vi.fn() }),
}));
vi.mock("@/hooks/ativos/usePatrimonioOpcoes", () => ({ usePatrimonioOpcoes: (ligado: boolean) => m.patrimonio(ligado) }));
vi.mock("@/hooks/ativos/useLicencas", () => ({ useLicencasOpcoes: (ligado: boolean) => m.opcoes(ligado) }));

import { LicencaSheet } from "./LicencaSheet";

const LIDA = {
  id: "l1", produto: "Microsoft 365", fabricante: "Microsoft", modelo: "por_utilizador", lugaresContratados: 4, emUso: 1, livres: 3, periodicidade: "anual",
  proximaRenovacao: "2027-01-01", renovacaoAutomatica: true, meioPagamento: "cartao", estado: "ativa", canceladaEm: null, notas: null, responsavelUserId: null, responsavelNome: null,
  fornecedorId: null, fornecedorNome: null, revendedorId: null, revendedorNome: null, custoUnitario: 132, moeda: "EUR", cofreReferencia: "Cofre IT, pasta Microsoft",
  lugares: [], refaturacao: [], eventos: [], podeVerCustos: true, podeEditar: true, podeVerNomes: true, podeVerFornecedores: true,
} as unknown as LicencaLida;

const aoFechar = vi.fn();
const aoGuardar = vi.fn();
function abrir(o: { licenca?: LicencaLida | null; custos?: boolean; fornecedores?: boolean } = {}) {
  return render(
    <LanguageProvider>
      <LicencaSheet aberto licenca={o.licenca ?? null} podeVerCustos={o.custos ?? true} podeVerFornecedores={o.fornecedores ?? true} aoFechar={aoFechar} aoGuardar={aoGuardar} />
    </LanguageProvider>,
  );
}
const escrever = (nome: string | RegExp, valor: string) => fireEvent.change(screen.getByLabelText(nome), { target: { value: valor } });
const guardar = () => fireEvent.click(screen.getByRole("button", { name: "Guardar licença" }));

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  m.gravar.mockReset().mockResolvedValue({ ok: true, id: "l9" });
  m.patrimonio.mockReset().mockReturnValue({ opcoes: { fornecedores: [{ id: "f1", nome: "Ferragens Silva" }], marcas: [], modelos: [], valorCorteKit: 100, podeVerFornecedores: true }, aCarregar: false, falhou: false });
  m.opcoes.mockReset().mockReturnValue({ opcoes: { pessoas: [], dispositivos: [], responsaveis: [{ id: "u1", nome: "Rui Costa" }], empresasGrupo: [] }, aCarregar: false, falhou: false });
  aoFechar.mockReset();
  aoGuardar.mockReset();
});
afterEach(cleanup);

describe("LicencaSheet: registar", () => {
  it("abre com o título de registar, e o campo da credencial avisa que não se escreve a palavra-passe nem a chave", () => {
    abrir();
    expect(screen.getByRole("dialog", { name: "Registar licença" })).toBeInTheDocument();
    expect(screen.getByLabelText(/Onde está guardada a credencial/)).toBeInTheDocument();
    expect(screen.getByText(/Não escreva aqui a palavra-passe nem a chave de produto/)).toBeInTheDocument();
  });

  it("sem ativos.custos.view não há campos de custo nem de moeda; sem poder ver fornecedores não há fornecedor nem revendedor", () => {
    abrir({ custos: false, fornecedores: false });
    expect(screen.queryByLabelText(/^Custo/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Moeda")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Fornecedor")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Revendedor")).not.toBeInTheDocument();
    expect(m.patrimonio).toHaveBeenLastCalledWith(false);
  });

  it("com custos e fornecedores mostra-os", () => {
    abrir();
    expect(screen.getByLabelText(/^Custo/)).toBeInTheDocument();
    expect(screen.getByLabelText("Moeda")).toBeInTheDocument();
    expect(screen.getByLabelText("Fornecedor")).toBeInTheDocument();
    expect(screen.getByLabelText("Revendedor")).toBeInTheDocument();
  });

  it("vazio não grava: o produto, o modelo e a periodicidade ficam com erro junto do campo, e o foco vai para o primeiro", async () => {
    abrir();
    guardar();
    expect(await screen.findByText("Escreva o nome do produto.")).toBeInTheDocument();
    expect(screen.getByLabelText(/^Produto/)).toHaveAttribute("aria-invalid", "true");
    expect(m.gravar).not.toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText(/^Produto/)));
  });

  it("os lugares só aparecem nos modelos por utilizador e por dispositivo", () => {
    abrir();
    expect(screen.queryByLabelText(/^Lugares contratados/)).not.toBeInTheDocument();
    escrever(/^Modelo de licenciamento/, "por_utilizador");
    expect(screen.getByLabelText(/^Lugares contratados/)).toBeInTheDocument();
    escrever(/^Modelo de licenciamento/, "conta_empresa");
    expect(screen.queryByLabelText(/^Lugares contratados/)).not.toBeInTheDocument();
  });

  it("grava com p_dados (texto aparado, números convertidos) e depois avisa e fecha", async () => {
    abrir();
    escrever(/^Produto/, " Microsoft 365 ");
    escrever(/^Modelo de licenciamento/, "por_utilizador");
    escrever(/^Lugares contratados/, "4");
    escrever(/^Periodicidade/, "anual");
    escrever(/^Custo por lugar/, "132,50");
    guardar();
    await waitFor(() => expect(m.gravar).toHaveBeenCalledTimes(1));
    expect(m.gravar).toHaveBeenCalledWith(null, { produto: "Microsoft 365", modelo: "por_utilizador", lugares_contratados: 4, periodicidade: "anual", custo_unitario: 132.5, moeda: "EUR" });
    await waitFor(() => expect(aoFechar).toHaveBeenCalled());
    expect(aoGuardar).toHaveBeenCalledWith({ produto: "Microsoft 365", edicao: false });
  });

  it("a chave de produto na referência ao cofre é recusada no próprio campo, sem chamar a base", async () => {
    abrir();
    escrever(/^Produto/, "X");
    escrever(/^Modelo de licenciamento/, "conta_empresa");
    escrever(/^Periodicidade/, "mensal");
    escrever(/Onde está guardada a credencial/, "ABCDE-12345-FGHIJ-67890-KLMNO");
    guardar();
    expect(await screen.findByText(/nunca a chave de produto/)).toBeInTheDocument();
    expect(screen.getByLabelText(/Onde está guardada a credencial/)).toHaveAttribute("aria-invalid", "true");
    expect(m.gravar).not.toHaveBeenCalled();
  });

  it("um erro da base com campo (ATV67) aparece nesse campo, e um sem campo no aviso de baixo; o painel fica aberto", async () => {
    m.gravar.mockResolvedValue({ ok: false, codigo: "ATV67", campo: "produto", mensagem: "o produto é obrigatório." });
    abrir();
    escrever(/^Produto/, "X");
    escrever(/^Modelo de licenciamento/, "conta_empresa");
    escrever(/^Periodicidade/, "mensal");
    guardar();
    expect(await screen.findByText("o produto é obrigatório.")).toBeInTheDocument();
    expect(aoFechar).not.toHaveBeenCalled();
    m.gravar.mockResolvedValue({ ok: false, codigo: null, campo: null, mensagem: "Não tem permissão para esta ação." });
    guardar();
    expect(await screen.findByRole("alert")).toHaveTextContent("Não tem permissão para esta ação.");
  });
});

describe("LicencaSheet: editar", () => {
  it("abre com os valores da licença e a referência ao cofre", () => {
    abrir({ licenca: LIDA });
    expect(screen.getByRole("dialog", { name: "Editar licença" })).toBeInTheDocument();
    expect((screen.getByLabelText(/^Produto/) as HTMLInputElement).value).toBe("Microsoft 365");
    expect((screen.getByLabelText(/^Lugares contratados/) as HTMLInputElement).value).toBe("4");
    expect((screen.getByLabelText(/Onde está guardada a credencial/) as HTMLInputElement).value).toBe("Cofre IT, pasta Microsoft");
  });

  it("só segue o que mudou; o que se apaga vai a null", async () => {
    abrir({ licenca: LIDA });
    escrever(/^Lugares contratados/, "5");
    escrever(/Onde está guardada a credencial/, "");
    guardar();
    await waitFor(() => expect(m.gravar).toHaveBeenCalledWith("l1", { lugares_contratados: 5, cofre_referencia: null }));
    expect(aoGuardar).toHaveBeenCalledWith({ produto: "Microsoft 365", edicao: true });
  });

  it("sem nenhuma alteração não chama a base e fecha", async () => {
    abrir({ licenca: LIDA });
    guardar();
    await waitFor(() => expect(aoFechar).toHaveBeenCalled());
    expect(m.gravar).not.toHaveBeenCalled();
  });

  it("o modelo não se muda ao editar uma licença com lugares em uso: fica à vista mas desligado, com a explicação", () => {
    abrir({ licenca: { ...LIDA, emUso: 2 } as LicencaLida });
    expect(screen.getByLabelText(/^Modelo de licenciamento/)).toBeDisabled();
    expect(screen.getByText(/libertar os lugares/i)).toBeInTheDocument();
  });
});

describe("LicencaSheet: campos escondidos", () => {
  it("mudar para um modelo sem lugares depois de escrever os lugares limpa-os: grava sem lugares e sem erro num campo que já não se vê", async () => {
    abrir();
    escrever(/^Produto/, "Runway");
    escrever(/^Modelo de licenciamento/, "por_utilizador");
    escrever(/^Lugares contratados/, "5");
    escrever(/^Modelo de licenciamento/, "conta_empresa");
    escrever(/^Periodicidade/, "mensal");
    guardar();
    await waitFor(() => expect(m.gravar).toHaveBeenCalledTimes(1));
    expect(m.gravar).toHaveBeenCalledWith(null, { produto: "Runway", modelo: "conta_empresa", periodicidade: "mensal" });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("voltar a um modelo com lugares mostra o campo vazio (o valor antigo não fica escondido à espera)", () => {
    abrir();
    escrever(/^Modelo de licenciamento/, "por_utilizador");
    escrever(/^Lugares contratados/, "5");
    escrever(/^Modelo de licenciamento/, "por_uso");
    escrever(/^Modelo de licenciamento/, "por_dispositivo");
    expect((screen.getByLabelText(/^Lugares contratados/) as HTMLInputElement).value).toBe("");
  });

  it("um erro num campo escondido aparece no aviso geral, em vez de o Guardar não fazer nada", async () => {
    // Uma licença que a base deu com a renovação preenchida e a pagar por uso: os dois campos da renovação não se veem.
    abrir({ licenca: { ...LIDA, periodicidade: "por_uso", proximaRenovacao: "2027-01-01", renovacaoAutomatica: true, emUso: 0 } as LicencaLida });
    expect(screen.queryByLabelText(/^Próxima renovação/)).not.toBeInTheDocument();
    guardar();
    const alerta = await screen.findByRole("alert");
    expect(alerta).toHaveTextContent("Pagar por uso não tem data de renovação.");
    expect(alerta).toHaveTextContent("Pagar por uso não tem renovação automática.");
    expect(m.gravar).not.toHaveBeenCalled();
  });
});

describe("LicencaSheet: as listas que ainda carregam ou não chegaram", () => {
  it("o responsável diz «a carregar» enquanto a lista não chega, ligado ao campo", () => {
    m.opcoes.mockReturnValue({ opcoes: null, aCarregar: true, falhou: false });
    abrir();
    const campo = screen.getByLabelText(/^Responsável/);
    const texto = screen.getByText("A carregar responsáveis…");
    expect(campo.getAttribute("aria-describedby") ?? "").toContain(texto.id);
    expect(campo).toHaveAttribute("aria-busy", "true");
  });

  it("o responsável diz que não foi possível carregar a lista, ligado ao campo", () => {
    m.opcoes.mockReturnValue({ opcoes: null, aCarregar: false, falhou: true });
    abrir();
    const campo = screen.getByLabelText(/^Responsável/);
    const texto = screen.getByText(/Não foi possível carregar os responsáveis/);
    expect(campo.getAttribute("aria-describedby") ?? "").toContain(texto.id);
  });

  it("quem pode ver fornecedores mas não pode ver ativos (a lista é recusada) lê a razão, não uma falha", () => {
    m.patrimonio.mockReturnValue({ opcoes: null, aCarregar: false, falhou: true, recusado: true });
    abrir();
    const razoes = screen.getAllByText(/lista de fornecedores só se vê com a permissão de ver ativos/i);
    expect(razoes).toHaveLength(2); // o fornecedor e o revendedor
    expect(screen.queryByText(/Não foi possível carregar os fornecedores/)).not.toBeInTheDocument();
    const campo = screen.getByLabelText("Fornecedor");
    const razao = razoes[0];
    expect(campo.getAttribute("aria-describedby") ?? "").toContain(razao.id);
  });

  it("uma falha que não é de permissão continua a dizer que não foi possível carregar os fornecedores", () => {
    m.patrimonio.mockReturnValue({ opcoes: null, aCarregar: false, falhou: true, recusado: false });
    abrir();
    expect(screen.getAllByText(/Não foi possível carregar os fornecedores/).length).toBeGreaterThan(0);
  });
});
