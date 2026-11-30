// «Requisitar máquina»: a lavadora sai às 9h com o Zé para a obra X. Todos os campos têm etiqueta, a saída e o regresso previsto vêm com
// valores por omissão (agora e as 18:00), a checklist é obrigatória, o destino é obra OU texto, e um erro da base aparece junto do campo
// com o foco nele. As opções e as escritas são simuladas. Data fixa: 30/11/2026 09:30.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { Ativo } from "./lib/tipos";
import { ITENS_CHECKLIST } from "./lib/requisicao";

const m = vi.hoisted(() => ({ requisitar: vi.fn(), opcoes: null as unknown, ligado: vi.fn() }));
vi.mock("@/hooks/ativos/useMaquinaMutacoes", () => ({ useMaquinaMutacoes: () => ({ requisitar: m.requisitar, registarRegresso: vi.fn(), definirArmazemCasa: vi.fn() }) }));
vi.mock("@/hooks/ativos/useMaquinasOpcoes", () => ({
  useMaquinasOpcoes: (ligado: boolean) => { m.ligado(ligado); return { opcoes: m.opcoes, aCarregar: false, erro: null }; },
}));

import { RequisitarMaquinaDialogo } from "./RequisitarMaquinaDialogo";

const OPCOES = {
  armazens: [{ id: "w1", codigo: "A1", nome: "Porto" }],
  pessoas: [{ id: "p1", nome: "Zé Silva" }, { id: "p2", nome: "Ana Costa" }],
  obras: [{ id: "o1", codigo: "OB-1", titulo: "Obra X", estado: "em_curso" }],
  checklistItens: [...ITENS_CHECKLIST],
};

const LAVADORA = {
  id: "a1", grupo: "servico", tipo: null, nome: "Lavadora", codigo: "SRV-1", numSerie: null, catEquipamentoId: "c1", dataCompra: "2026-01-15", valorCompra: 900,
  valorResidual: 0, vidaMeses: 60, manutencaoAno: 0, centroCustoId: null, localizacao: null, notas: null, estado: "ativo", desativadoEm: null, desativadoMotivo: null,
  desativadoNota: null, catEquipamento: null, atribuicao: null, ligado: false, forma: "comprado", rendaMensal: null, inicioAluguer: null, fimAluguer: null, vidaOrigem: null,
  armazem: null, armazemLigado: false, ocupacoes: [], armazemCasa: { id: "w1", nome: "Porto", apagado: false }, requisicaoAberta: null, ultimoRegressoEstado: null, ultimoRegressoEm: null,
} as Ativo;

const aoFechar = vi.fn();
const aoRequisitado = vi.fn();
function abrir(ativo: Ativo = LAVADORA) {
  return render(
    <LanguageProvider>
      <RequisitarMaquinaDialogo ativo={ativo} aoFechar={aoFechar} aoRequisitado={aoRequisitado} />
    </LanguageProvider>,
  );
}
const campo = (nome: string | RegExp) => screen.getByLabelText(nome) as HTMLInputElement;
const confirmar = () => fireEvent.click(screen.getByRole("button", { name: "Registar saída" }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-30T09:30:00Z"));
  window.localStorage.setItem("language", "pt");
  m.requisitar.mockReset().mockResolvedValue({ ok: true, id: "r1" });
  m.opcoes = OPCOES;
  m.ligado.mockReset();
  aoFechar.mockReset();
  aoRequisitado.mockReset();
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("RequisitarMaquinaDialogo", () => {
  it("tem título e descrição, e todos os campos têm etiqueta acessível", () => {
    abrir();
    expect(screen.getByRole("dialog", { name: "Requisitar máquina" })).toBeInTheDocument();
    for (const nome of [/Quem levanta/, "Obra de destino", /^Saída/, /^Regresso previsto/, /^Horímetro à saída/, /^Acessórios entregues/, /^Notas/]) {
      expect(campo(nome)).toBeInTheDocument();
    }
    expect(screen.getByRole("radiogroup", { name: "Destino" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: "Checklist de saída" })).toBeInTheDocument();
    expect(screen.getByText(/Autorizado por/)).toBeInTheDocument();
  });

  it("só pede as opções com o diálogo aberto", () => {
    abrir();
    expect(m.ligado).toHaveBeenCalledWith(true);
  });

  it("por omissão a saída é agora e o regresso previsto é hoje às 18:00", () => {
    abrir();
    expect(campo(/^Saída/).value).toBe("2026-11-30T09:30");
    expect(campo(/^Regresso previsto/).value).toBe("2026-11-30T18:00");
  });

  it("no verão as horas por omissão são as de Lisboa, e o envio leva os instantes absolutos", async () => {
    vi.setSystemTime(new Date("2026-07-15T08:30:00Z")); // 09:30 em Lisboa
    abrir();
    expect(campo(/^Saída/).value).toBe("2026-07-15T09:30");
    expect(campo(/^Regresso previsto/).value).toBe("2026-07-15T18:00");
    fireEvent.change(campo(/Quem levanta/), { target: { value: "p1" } });
    fireEvent.change(campo("Obra de destino"), { target: { value: "o1" } });
    fireEvent.click(screen.getByRole("button", { name: "Marcar todos como OK" }));
    confirmar();
    await waitFor(() => expect(m.requisitar).toHaveBeenCalledTimes(1));
    expect(m.requisitar.mock.calls[0][1]).toMatchObject({ saidaEm: "2026-07-15T08:30:00.000Z", regressoPrevistoEm: "2026-07-15T17:00:00.000Z" });
  });

  it("a saída por omissão nunca é antes do último regresso da máquina", () => {
    abrir({ ...LAVADORA, ultimoRegressoEm: new Date("2026-11-30T09:45:00Z").toISOString() });
    expect(campo(/^Saída/).value).toBe("2026-11-30T09:45");
  });

  it("trocar entre Obra e Outro destino mostra o campo certo", () => {
    abrir();
    expect(screen.getByLabelText("Obra de destino")).toBeInTheDocument();
    expect(screen.queryByLabelText(/Destino \(texto livre\)/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Outro destino" }));
    expect(screen.getByLabelText(/Destino \(texto livre\)/)).toBeInTheDocument();
    expect(screen.queryByLabelText("Obra de destino")).not.toBeInTheDocument();
  });

  it("submeter com a checklist por responder mostra o erro, foca o primeiro campo com erro e não chama a RPC", async () => {
    abrir();
    fireEvent.change(campo(/Quem levanta/), { target: { value: "p1" } });
    fireEvent.change(campo("Obra de destino"), { target: { value: "o1" } });
    confirmar();
    expect(m.requisitar).not.toHaveBeenCalled();
    expect(await screen.findByText("Responda a todos os itens da checklist.")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toBeInTheDocument();
  });

  it("sem pessoa nem obra o foco vai para o primeiro campo com erro (Quem levanta)", async () => {
    abrir();
    confirmar();
    await waitFor(() => expect(campo(/Quem levanta/)).toHaveFocus());
    expect(m.requisitar).not.toHaveBeenCalled();
  });

  it("«Marcar todos como OK» e o envio chamam requisitar com os valores", async () => {
    abrir();
    fireEvent.change(campo(/Quem levanta/), { target: { value: "p1" } });
    fireEvent.change(campo("Obra de destino"), { target: { value: "o1" } });
    fireEvent.change(campo(/^Horímetro à saída/), { target: { value: "10,5" } });
    fireEvent.change(campo(/^Acessórios entregues/), { target: { value: "Mangueira" } });
    fireEvent.click(screen.getByRole("button", { name: "Marcar todos como OK" }));
    confirmar();
    await waitFor(() => expect(m.requisitar).toHaveBeenCalledTimes(1));
    expect(m.requisitar).toHaveBeenCalledWith("a1", {
      pessoaId: "p1", opsObraId: "o1", destinoTexto: null, saidaEm: new Date("2026-11-30T09:30:00Z").toISOString(),
      regressoPrevistoEm: new Date("2026-11-30T18:00:00Z").toISOString(), horimetroSaida: 10.5,
      checklist: Object.fromEntries(ITENS_CHECKLIST.map((i) => [i, "ok"])), acessorios: "Mangueira", notas: null,
    });
    await waitFor(() => expect(aoFechar).toHaveBeenCalled());
    expect(aoRequisitado).toHaveBeenCalledWith({ nome: "Lavadora" });
  });

  it("com outro destino envia o texto e nenhuma obra", async () => {
    abrir();
    fireEvent.change(campo(/Quem levanta/), { target: { value: "p2" } });
    fireEvent.click(screen.getByRole("radio", { name: "Outro destino" }));
    fireEvent.change(campo(/Destino \(texto livre\)/), { target: { value: "Cliente Silva, Braga" } });
    fireEvent.click(screen.getByRole("button", { name: "Marcar todos como OK" }));
    confirmar();
    await waitFor(() => expect(m.requisitar).toHaveBeenCalledTimes(1));
    expect(m.requisitar.mock.calls[0][1]).toMatchObject({ pessoaId: "p2", opsObraId: null, destinoTexto: "Cliente Silva, Braga" });
  });

  it("um erro ATV45 da base aparece junto das datas e o foco vai para a saída", async () => {
    m.requisitar.mockResolvedValue({ ok: false, codigo: "ATV45", campo: "datas", mensagem: "A saída não pode ser antes do último regresso." });
    abrir();
    fireEvent.change(campo(/Quem levanta/), { target: { value: "p1" } });
    fireEvent.change(campo("Obra de destino"), { target: { value: "o1" } });
    fireEvent.click(screen.getByRole("button", { name: "Marcar todos como OK" }));
    confirmar();
    const erro = await screen.findByText("A saída não pode ser antes do último regresso.");
    expect(campo(/^Saída/)).toHaveAttribute("aria-describedby", expect.stringContaining(erro.id));
    await waitFor(() => expect(campo(/^Saída/)).toHaveFocus());
    expect(aoFechar).not.toHaveBeenCalled();
  });

  it("avisa, sem bloquear, quando a última devolução foi registada como avariada", () => {
    abrir({ ...LAVADORA, ultimoRegressoEstado: "avariada" });
    expect(screen.getByText("A última devolução foi registada como avariada.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Registar saída" })).toBeEnabled();
  });
});
