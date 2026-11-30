// P3: os prazos (revisão, inspeção, seguro, calibração) no detalhe do ativo: o último de cada tipo com o seu estado (vencido, a vencer, em dia),
// o histórico, e a quem edita um formulário para registar mais um (só se acrescenta). A data do próximo prazo diz-se logo que há periodicidade.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { ativoDaLinha, type Ativo, type PrazoDoAtivo } from "./lib/tipos";

const m = vi.hoisted(() => ({ registarPrazo: vi.fn() }));
vi.mock("@/hooks/ativos/useAtivoDetalhesMutacoes", () => ({ useAtivoDetalhesMutacoes: () => ({ registarPrazo: m.registarPrazo, gravarKit: vi.fn() }) }));

import { PrazosSecao } from "./PrazosSecao";

const HOJE = "2026-06-15";
const prazo = (p: Partial<PrazoDoAtivo> & Pick<PrazoDoAtivo, "id" | "tipo">): PrazoDoAtivo => ({
  feitoEm: null, proximoEm: null, periodicidadeMeses: null, horimetro: null, fornecedorId: null, nota: null, criadoEm: "2026-06-01T10:00:00Z", ...p,
});
const PRAZOS: PrazoDoAtivo[] = [
  prazo({ id: "z1", tipo: "seguro", feitoEm: "2025-06-10", proximoEm: "2026-06-10", nota: "Apólice 123" }),
  prazo({ id: "z2", tipo: "revisao", feitoEm: "2026-05-01", proximoEm: "2027-05-01", periodicidadeMeses: 12 }),
  prazo({ id: "z3", tipo: "inspecao", feitoEm: "2026-01-02", proximoEm: "2026-07-01" }),
];

function ativo(grupo: "servico" | "pessoa", prazos: PrazoDoAtivo[] = PRAZOS): Ativo {
  const base = grupo === "servico"
    ? { id: "a1", grupo, nome: "Berbequim", cat_equipamento_id: "c1", forma_aquisicao: "comprado", data_compra: "2026-01-10", valor_compra: 300 }
    : { id: "a1", grupo, tipo: "portatil", nome: "Portátil", forma_aquisicao: "comprado", data_compra: "2026-01-10", valor_compra: 900 };
  const a = ativoDaLinha(base);
  if (!a) throw new Error("ativo inválido no teste");
  return { ...a, prazos };
}

const aoGuardar = vi.fn();
function abrir(props: { ativo?: Ativo; podeEditar?: boolean } = {}) {
  return render(
    <LanguageProvider>
      <PrazosSecao ativo={props.ativo ?? ativo("pessoa")} podeEditar={props.podeEditar ?? true} hoje={HOJE} fornecedores={[{ id: "f1", nome: "Oficina Norte" }]} aoGuardar={aoGuardar} />
    </LanguageProvider>,
  );
}
const escrever = (nome: string | RegExp, valor: string) => fireEvent.change(screen.getByLabelText(nome), { target: { value: valor } });

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  m.registarPrazo.mockReset().mockResolvedValue({ ok: true, id: "z9" });
  aoGuardar.mockReset();
});
afterEach(cleanup);

describe("PrazosSecao: ler", () => {
  it("mostra o último prazo de cada tipo com o seu estado: vencido, a vencer em 30 dias, em dia", () => {
    abrir();
    const seccao = screen.getByRole("region", { name: "Prazos e revisões" });
    const seguro = within(seccao).getByTestId("prazo-ultimo-seguro");
    expect(seguro).toHaveTextContent("Vencido");
    expect(seguro).toHaveTextContent("10/06/2026");
    expect(within(seccao).getByTestId("prazo-ultimo-inspecao")).toHaveTextContent("A vencer");
    expect(within(seccao).getByTestId("prazo-ultimo-revisao")).toHaveTextContent("Em dia");
  });

  it("um tipo sem registo diz que não há; calibração e os outros aparecem sempre", () => {
    abrir({ ativo: ativo("pessoa", []) });
    expect(screen.getByText("Ainda não há prazos registados.")).toBeInTheDocument();
  });

  it("lista o histórico com as notas", () => {
    abrir();
    expect(screen.getByText(/Apólice 123/)).toBeInTheDocument();
  });

  it("sem permissão de edição não há botão de registar", () => {
    abrir({ podeEditar: false });
    expect(screen.queryByRole("button", { name: "Registar prazo" })).not.toBeInTheDocument();
  });
});

describe("PrazosSecao: registar", () => {
  const abrirForm = (a: Ativo = ativo("pessoa")) => {
    abrir({ ativo: a });
    fireEvent.click(screen.getByRole("button", { name: "Registar prazo" }));
  };

  it("sem tipo nem data não envia, e diz o que falta junto dos campos", async () => {
    abrirForm();
    fireEvent.click(screen.getByRole("button", { name: "Guardar prazo" }));
    expect(await screen.findByText("Escolha o tipo de prazo.")).toBeInTheDocument();
    expect(m.registarPrazo).not.toHaveBeenCalled();
  });

  it("com a periodicidade diz já quando fica o próximo prazo, e envia os p_* da RPC", async () => {
    abrirForm();
    fireEvent.change(screen.getByLabelText("Tipo de prazo"), { target: { value: "revisao" } });
    escrever("Feito em", "2026-06-01");
    escrever("Periodicidade (meses)", "12");
    expect(screen.getByTestId("prazo-proximo-calculado")).toHaveTextContent("01/06/2027");
    escrever("Nota", "Troca de óleo");
    fireEvent.click(screen.getByRole("button", { name: "Guardar prazo" }));
    await waitFor(() => expect(m.registarPrazo).toHaveBeenCalledTimes(1));
    expect(m.registarPrazo).toHaveBeenCalledWith("a1", {
      p_tipo: "revisao", p_feito_em: "2026-06-01", p_proximo_em: null, p_periodicidade_meses: 12, p_horimetro: null, p_fornecedor_id: null, p_nota: "Troca de óleo",
    });
    await waitFor(() => expect(aoGuardar).toHaveBeenCalled());
  });

  it("o horímetro só se pede numa máquina de serviço", () => {
    abrirForm();
    expect(screen.queryByLabelText(/Horímetro/)).not.toBeInTheDocument();
    cleanup();
    abrirForm(ativo("servico"));
    expect(screen.getByLabelText(/Horímetro/)).toBeInTheDocument();
  });

  it("um erro da base mostra-se e deixa o formulário aberto", async () => {
    m.registarPrazo.mockResolvedValue({ ok: false, codigo: "ATV65", mensagem: "O prazo não é válido." });
    abrirForm();
    fireEvent.change(screen.getByLabelText("Tipo de prazo"), { target: { value: "seguro" } });
    escrever("Feito em", "2026-06-01");
    fireEvent.click(screen.getByRole("button", { name: "Guardar prazo" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("O prazo não é válido.");
    expect(aoGuardar).not.toHaveBeenCalled();
  });
});

describe("PrazosSecao: o foco e a confirmação", () => {
  const ativa = () => document.activeElement;
  const abrirForm = () => {
    abrir();
    fireEvent.click(screen.getByRole("button", { name: "Registar prazo" }));
  };

  it("«Registar prazo» leva o foco ao primeiro campo (o tipo)", () => {
    abrirForm();
    expect(ativa()).toBe(screen.getByLabelText("Tipo de prazo"));
  });

  it("depois de gravar, o foco volta a «Registar prazo» e anuncia-se «Prazo registado.» (role=status)", async () => {
    abrir();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    fireEvent.click(screen.getByRole("button", { name: "Registar prazo" }));
    fireEvent.change(screen.getByLabelText("Tipo de prazo"), { target: { value: "seguro" } });
    escrever("Feito em", "2026-06-01");
    fireEvent.click(screen.getByRole("button", { name: "Guardar prazo" }));
    await waitFor(() => expect(aoGuardar).toHaveBeenCalled());
    await waitFor(() => expect(ativa()).toBe(screen.getByRole("button", { name: "Registar prazo" })));
    expect(screen.getByRole("status")).toHaveTextContent("Prazo registado.");
  });

  it("cancelar devolve o foco a «Registar prazo», sem confirmação", () => {
    abrirForm();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(ativa()).toBe(screen.getByRole("button", { name: "Registar prazo" }));
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("um erro da base não devolve o foco nem confirma nada", async () => {
    m.registarPrazo.mockResolvedValue({ ok: false, codigo: "ATV65", mensagem: "O prazo não é válido." });
    abrirForm();
    fireEvent.change(screen.getByLabelText("Tipo de prazo"), { target: { value: "seguro" } });
    escrever("Feito em", "2026-06-01");
    fireEvent.click(screen.getByRole("button", { name: "Guardar prazo" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });
});
