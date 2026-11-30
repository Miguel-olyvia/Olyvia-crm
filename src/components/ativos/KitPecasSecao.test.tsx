// P3: o kit de peças de uma ferramenta, no detalhe do ativo. Mostra as peças (o valor só a quem vê custos) e, a quem edita, deixa substituir a
// lista inteira. Uma peça com número de série ou acima do valor de corte tem de ser ligada a um ativo (ATV64): o ecrã diz-o antes de enviar. As
// escritas são simuladas.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { ativoDaLinha, type Ativo, type PecaDoKit } from "./lib/tipos";

const m = vi.hoisted(() => ({ gravarKit: vi.fn() }));
vi.mock("@/hooks/ativos/useAtivoDetalhesMutacoes", () => ({ useAtivoDetalhesMutacoes: () => ({ gravarKit: m.gravarKit, registarPrazo: vi.fn() }) }));

import { KitPecasSecao } from "./KitPecasSecao";

const PECAS: PecaDoKit[] = [
  { id: "k1", descricao: "Chave inglesa", quantidade: 2, valor: 12.5, pecaAtivoId: null, pecaNome: null, pecaCodigo: null },
  { id: "k2", descricao: "Berbequim", quantidade: 1, valor: null, pecaAtivoId: "a9", pecaNome: "Berbequim Bosch", pecaCodigo: "FER-0009" },
];

function ferramenta(kitPecas: PecaDoKit[] = PECAS): Ativo {
  const a = ativoDaLinha({ id: "a1", grupo: "pessoa", tipo: "ferramentas", nome: "Caixa de ferramentas", forma_aquisicao: "comprado", data_compra: "2026-01-10", valor_compra: 200 });
  if (!a) throw new Error("ativo inválido no teste");
  return { ...a, kitPecas };
}
const candidato = (id: string, nome: string, codigo: string): Ativo => {
  const a = ativoDaLinha({ id, grupo: "pessoa", tipo: "ferramentas", nome, codigo, forma_aquisicao: "comprado", data_compra: "2026-01-10", valor_compra: 300 });
  if (!a) throw new Error("ativo inválido no teste");
  return a;
};
const CANDIDATOS = [candidato("a9", "Berbequim Bosch", "FER-0009"), candidato("a8", "Rebarbadora", "FER-0008")];

const aoGuardar = vi.fn();
function abrir(props: { ativo?: Ativo; podeEditar?: boolean; podeVerCustos?: boolean } = {}) {
  return render(
    <LanguageProvider>
      <KitPecasSecao ativo={props.ativo ?? ferramenta()} podeEditar={props.podeEditar ?? true} podeVerCustos={props.podeVerCustos ?? true} valorCorte={100} candidatos={CANDIDATOS} aoGuardar={aoGuardar} />
    </LanguageProvider>,
  );
}
const escrever = (nome: string | RegExp, valor: string) => fireEvent.change(screen.getByLabelText(nome), { target: { value: valor } });

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  m.gravarKit.mockReset().mockResolvedValue({ ok: true, id: "a1" });
  aoGuardar.mockReset();
});
afterEach(cleanup);

describe("KitPecasSecao: ler", () => {
  it("lista as peças com a quantidade; a peça ligada mostra o nome e o código do ativo", () => {
    abrir();
    const seccao = screen.getByRole("region", { name: "Kit de peças" });
    expect(within(seccao).getByText(/Chave inglesa/)).toBeInTheDocument();
    expect(within(seccao).getByText(/2 ×/)).toBeInTheDocument();
    expect(within(seccao).getByText(/Berbequim Bosch/)).toBeInTheDocument();
    expect(within(seccao).getByText(/FER-0009/)).toBeInTheDocument();
  });

  it("o valor da peça só aparece a quem vê custos", () => {
    abrir();
    expect(screen.getByText(/12,50/)).toBeInTheDocument();
    cleanup();
    abrir({ podeVerCustos: false, ativo: ferramenta([{ ...PECAS[0], valor: null }, PECAS[1]]) });
    expect(screen.queryByText(/12,50/)).not.toBeInTheDocument();
  });

  it("um kit sem peças diz-o", () => {
    abrir({ ativo: ferramenta([]) });
    expect(screen.getByText("O kit ainda não tem peças.")).toBeInTheDocument();
  });

  it("só edita quem pode editar E ver custos (substituir a lista sem ver os valores apagá-los-ia); sem custos diz porquê", () => {
    abrir({ podeEditar: false });
    expect(screen.queryByRole("button", { name: "Editar kit" })).not.toBeInTheDocument();
    cleanup();
    abrir({ podeVerCustos: false });
    expect(screen.queryByRole("button", { name: "Editar kit" })).not.toBeInTheDocument();
    expect(screen.getByText(/é preciso ver custos/)).toBeInTheDocument();
    cleanup();
    abrir();
    expect(screen.getByRole("button", { name: "Editar kit" })).toBeInTheDocument();
  });
});

describe("KitPecasSecao: editar", () => {
  const editarVazio = () => {
    abrir({ ativo: ferramenta([]) });
    fireEvent.click(screen.getByRole("button", { name: "Editar kit" }));
    fireEvent.click(screen.getByRole("button", { name: "Adicionar peça" }));
  };

  it("abre com as peças que lá estão, cada uma com os seus campos legendados", () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Editar kit" }));
    expect((screen.getByLabelText("Descrição da peça 1") as HTMLInputElement).value).toBe("Chave inglesa");
    expect((screen.getByLabelText("Quantidade da peça 1") as HTMLInputElement).value).toBe("2");
    expect((screen.getByLabelText("Valor da peça 1 (€)") as HTMLInputElement).value).toBe("12,50");
    expect((screen.getByLabelText("Ativo ligado à peça 2") as HTMLSelectElement).value).toBe("a9");
  });

  it("uma peça acima do valor de corte sem ativo ligado não se envia: o erro diz porquê, junto do campo", async () => {
    editarVazio();
    escrever("Descrição da peça 1", "Compressor");
    escrever("Valor da peça 1 (€)", "150");
    fireEvent.click(screen.getByRole("button", { name: "Guardar kit" }));
    expect(await screen.findByText(/tem de ser registada como ativo/)).toBeInTheDocument();
    expect(m.gravarKit).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Ativo ligado à peça 1")).toHaveAttribute("aria-invalid", "true");
  });

  it("uma peça com número de série também exige o ativo", async () => {
    editarVazio();
    escrever("Descrição da peça 1", "Berbequim");
    escrever("Número de série da peça 1", "SN-77");
    fireEvent.click(screen.getByRole("button", { name: "Guardar kit" }));
    expect(await screen.findByText(/tem de ser registada como ativo/)).toBeInTheDocument();
    expect(m.gravarKit).not.toHaveBeenCalled();
  });

  it("ligada a um ativo, a peça envia-se só com o id; as simples levam quantidade e valor", async () => {
    editarVazio();
    escrever("Descrição da peça 1", "Berbequim");
    fireEvent.change(screen.getByLabelText("Ativo ligado à peça 1"), { target: { value: "a8" } });
    fireEvent.click(screen.getByRole("button", { name: "Adicionar peça" }));
    escrever("Descrição da peça 2", "Broca 8 mm");
    escrever("Quantidade da peça 2", "5");
    escrever("Valor da peça 2 (€)", "2,5");
    fireEvent.click(screen.getByRole("button", { name: "Guardar kit" }));
    await waitFor(() => expect(m.gravarKit).toHaveBeenCalledTimes(1));
    expect(m.gravarKit).toHaveBeenCalledWith("a1", [
      { descricao: "Berbequim", quantidade: 1, peca_ativo_id: "a8" },
      { descricao: "Broca 8 mm", quantidade: 5, valor: 2.5 },
    ]);
    await waitFor(() => expect(aoGuardar).toHaveBeenCalled());
    // Depois de gravar volta à leitura.
    expect(screen.queryByRole("button", { name: "Guardar kit" })).not.toBeInTheDocument();
  });

  it("remover uma peça tira-a da lista; cancelar deita fora as alterações", () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Editar kit" }));
    fireEvent.click(screen.getByRole("button", { name: "Remover peça 1" }));
    expect(screen.getByLabelText("Descrição da peça 1")).toHaveValue("Berbequim");
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(screen.getByText(/Chave inglesa/)).toBeInTheDocument();
    expect(m.gravarKit).not.toHaveBeenCalled();
  });

  it("um erro da base mostra-se traduzido e deixa o kit aberto para corrigir", async () => {
    m.gravarKit.mockResolvedValue({ ok: false, codigo: "ATV64", mensagem: "Esta peça já está noutro kit." });
    editarVazio();
    escrever("Descrição da peça 1", "Broca");
    fireEvent.click(screen.getByRole("button", { name: "Guardar kit" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Esta peça já está noutro kit.");
    expect(screen.getByRole("button", { name: "Guardar kit" })).toBeInTheDocument();
    expect(aoGuardar).not.toHaveBeenCalled();
  });

  it("um clique duplo em «Guardar kit» envia uma só vez", async () => {
    let resolver: (v: { ok: boolean }) => void = () => {};
    m.gravarKit.mockReturnValue(new Promise((r) => { resolver = r; }));
    editarVazio();
    escrever("Descrição da peça 1", "Broca");
    const botao = screen.getByRole("button", { name: "Guardar kit" });
    fireEvent.click(botao);
    fireEvent.click(botao);
    expect(m.gravarKit).toHaveBeenCalledTimes(1);
    resolver({ ok: true });
    await waitFor(() => expect(aoGuardar).toHaveBeenCalled());
  });
});

describe("KitPecasSecao: o foco e a confirmação", () => {
  const ativa = () => document.activeElement;

  it("«Editar kit» leva o foco à descrição da primeira peça; sem peças, a «Adicionar peça»", () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Editar kit" }));
    expect(ativa()).toBe(screen.getByLabelText("Descrição da peça 1"));
    cleanup();
    abrir({ ativo: ferramenta([]) });
    fireEvent.click(screen.getByRole("button", { name: "Editar kit" }));
    expect(ativa()).toBe(screen.getByRole("button", { name: "Adicionar peça" }));
  });

  it("«Adicionar peça» leva o foco à descrição da peça nova", () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Editar kit" }));
    fireEvent.click(screen.getByRole("button", { name: "Adicionar peça" }));
    expect(screen.getByLabelText("Descrição da peça 3")).toBeInTheDocument();
    expect(ativa()).toBe(screen.getByLabelText("Descrição da peça 3"));
  });

  it("remover uma peça leva o foco à peça seguinte; remover a última, a «Adicionar peça»", () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Editar kit" }));
    fireEvent.click(screen.getByRole("button", { name: "Remover peça 1" }));
    // A peça que era a 2 (Berbequim) é agora a 1 e recebe o foco.
    expect(ativa()).toBe(screen.getByLabelText("Descrição da peça 1"));
    expect(screen.getByLabelText("Descrição da peça 1")).toHaveValue("Berbequim");
    fireEvent.click(screen.getByRole("button", { name: "Remover peça 1" }));
    expect(ativa()).toBe(screen.getByRole("button", { name: "Adicionar peça" }));
  });

  it("depois de gravar, o foco volta a «Editar kit» e anuncia-se «Kit de peças guardado.» (role=status)", async () => {
    abrir();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    fireEvent.click(screen.getByRole("button", { name: "Editar kit" }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar kit" }));
    await waitFor(() => expect(aoGuardar).toHaveBeenCalled());
    await waitFor(() => expect(ativa()).toBe(screen.getByRole("button", { name: "Editar kit" })));
    expect(screen.getByRole("status")).toHaveTextContent("Kit de peças guardado.");
  });

  it("cancelar também devolve o foco a «Editar kit», sem confirmação; abrir de novo limpa a confirmação", async () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Editar kit" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(ativa()).toBe(screen.getByRole("button", { name: "Editar kit" }));
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    fireEvent.click(screen.getByRole("button", { name: "Editar kit" }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar kit" }));
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Kit de peças guardado."));
    fireEvent.click(screen.getByRole("button", { name: "Editar kit" }));
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("um erro da base não devolve o foco nem confirma nada", async () => {
    m.gravarKit.mockResolvedValue({ ok: false, codigo: "ATV64", mensagem: "Esta peça já está noutro kit." });
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Editar kit" }));
    fireEvent.click(screen.getByRole("button", { name: "Guardar kit" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    expect(screen.queryByRole("button", { name: "Editar kit" })).not.toBeInTheDocument();
  });
});
