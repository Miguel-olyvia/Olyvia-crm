// «Registar regresso»: a máquina volta às 18h com o horímetro e a checklist. Quem devolve vem por omissão de quem levantou, o horímetro é
// obrigatório se houve na saída, a descrição dos danos só aparece (e é obrigatória) com «Com danos» ou «Avariada», e há um aviso quando
// há itens NC com o estado Ok. As escritas são simuladas. Data fixa: 30/11/2026 17:40.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { ITENS_CHECKLIST, type Requisicao } from "./lib/requisicao";

const m = vi.hoisted(() => ({ regresso: vi.fn(), opcoes: null as unknown }));
vi.mock("@/hooks/ativos/useMaquinaMutacoes", () => ({ useMaquinaMutacoes: () => ({ registarRegresso: m.regresso, requisitar: vi.fn(), definirArmazemCasa: vi.fn() }) }));
vi.mock("@/hooks/ativos/useMaquinasOpcoes", () => ({ useMaquinasOpcoes: () => ({ opcoes: m.opcoes, aCarregar: false, erro: null }) }));

import { RegressoMaquinaDialogo } from "./RegressoMaquinaDialogo";

const OPCOES = {
  armazens: [],
  pessoas: [{ id: "p1", nome: "Zé Silva" }, { id: "p2", nome: "Ana Costa" }],
  obras: [],
  checklistItens: [...ITENS_CHECKLIST],
};

const REQ: Requisicao = {
  id: "r1", ativoId: "a1", ativoNome: "Lavadora", ativoCodigo: "SRV-1", armazemId: "w1", armazemNome: "Porto", pessoaId: "p1", pessoaNome: "Zé Silva",
  opsObraId: "o1", destino: "OB-1 - Obra X", saidaEm: new Date("2026-11-30T09:00:00Z").toISOString(), regressoPrevistoEm: new Date("2026-11-30T18:00:00Z").toISOString(),
  atrasada: false, horimetroSaida: 50, checklistSaida: null, acessoriosSaida: null, notasSaida: null, estado: "aberta", regressoEm: null, devolvidaPorPessoaId: null,
  devolvidaPorNome: null, horimetroRegresso: null, checklistRegresso: null, acessoriosRegresso: null, estadoRegresso: null, danosDescricao: null, notasRegresso: null,
  autorizadaPorNome: null, registadoPorNome: null,
};

const aoFechar = vi.fn();
const aoRegistado = vi.fn();
function abrir(req: Requisicao = REQ) {
  return render(
    <LanguageProvider>
      <RegressoMaquinaDialogo requisicao={req} aoFechar={aoFechar} aoRegistado={aoRegistado} />
    </LanguageProvider>,
  );
}
const campo = (nome: string | RegExp) => screen.getByLabelText(nome) as HTMLInputElement;
const confirmar = () => fireEvent.click(screen.getByRole("button", { name: "Registar regresso" }));
const marcarTodosOk = () => fireEvent.click(screen.getByRole("button", { name: "Marcar todos como OK" }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-30T17:40:00Z"));
  window.localStorage.setItem("language", "pt");
  m.regresso.mockReset().mockResolvedValue({ ok: true, id: "r1" });
  m.opcoes = OPCOES;
  aoFechar.mockReset();
  aoRegistado.mockReset();
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("RegressoMaquinaDialogo", () => {
  it("mostra a saída (quem, destino, horímetro) e traz quem levantou como quem devolve e agora como hora do regresso", () => {
    abrir();
    expect(screen.getByRole("dialog", { name: "Registar regresso" })).toBeInTheDocument();
    expect(screen.getByText(/Zé Silva/, { selector: "[data-testid='regresso-saida']" })).toBeInTheDocument();
    expect(screen.getByTestId("regresso-saida")).toHaveTextContent("OB-1 - Obra X");
    expect(campo(/Quem devolve/).value).toBe("p1");
    expect(campo(/Data e hora do regresso/).value).toBe("2026-11-30T17:40");
    expect(screen.getByText("Na saída: 50")).toBeInTheDocument();
  });

  it("no verão a hora do regresso por omissão é a de Lisboa, e o envio leva o instante absoluto", async () => {
    vi.setSystemTime(new Date("2026-07-15T16:40:00Z")); // 17:40 em Lisboa
    abrir({ ...REQ, saidaEm: "2026-07-15T08:00:00.000Z", regressoPrevistoEm: "2026-07-15T17:00:00.000Z", horimetroSaida: null });
    expect(campo(/Data e hora do regresso/).value).toBe("2026-07-15T17:40");
    expect(screen.getByTestId("regresso-saida")).toHaveTextContent("15/07 09:00");
    expect(screen.getByTestId("regresso-saida")).toHaveTextContent("15/07 18:00");
    marcarTodosOk();
    confirmar();
    await waitFor(() => expect(m.regresso).toHaveBeenCalledTimes(1));
    expect(m.regresso.mock.calls[0][1]).toMatchObject({ regressoEm: "2026-07-15T16:40:00.000Z" });
  });

  describe("quem devolve, quando quem levantou não está nas opções", () => {
    const SEM_ZE = { ...OPCOES, pessoas: [{ id: "p2", nome: "Ana Costa" }] };
    const escolhida = () => {
      const select = campo(/Quem devolve/) as unknown as HTMLSelectElement;
      return { valor: select.value, texto: select.selectedOptions[0]?.textContent ?? "" };
    };

    it("a pessoa que saiu da lista continua a aparecer pelo nome que a requisição traz, e é essa que se envia", async () => {
      m.opcoes = SEM_ZE;
      abrir({ ...REQ, horimetroSaida: null });
      expect(escolhida()).toEqual({ valor: "p1", texto: "Zé Silva" });
      marcarTodosOk();
      confirmar();
      await waitFor(() => expect(m.regresso).toHaveBeenCalledTimes(1));
      expect(m.regresso.mock.calls[0][1]).toMatchObject({ devolvidaPorPessoaId: "p1" });
    });

    it("enquanto as opções carregam, o select já mostra quem levantou (o que se vê é o que se envia)", async () => {
      m.opcoes = null;
      abrir({ ...REQ, horimetroSaida: null });
      expect(escolhida()).toEqual({ valor: "p1", texto: "Zé Silva" });
      marcarTodosOk();
      confirmar();
      await waitFor(() => expect(m.regresso).toHaveBeenCalledTimes(1));
      expect(m.regresso.mock.calls[0][1]).toMatchObject({ devolvidaPorPessoaId: "p1" });
    });

    it("quando a pessoa está nas opções não aparece duas vezes", () => {
      abrir();
      const select = campo(/Quem devolve/) as unknown as HTMLSelectElement;
      expect([...select.options].filter((o) => o.value === "p1")).toHaveLength(1);
    });

    it("sem pessoa na requisição o select abre em «Escolher pessoa» e o envio pede para escolher", async () => {
      abrir({ ...REQ, pessoaId: null, pessoaNome: null, horimetroSaida: null });
      expect(escolhida()).toEqual({ valor: "", texto: "Escolher pessoa" });
      marcarTodosOk();
      confirmar();
      await waitFor(() => expect(campo(/Quem devolve/)).toHaveFocus());
      expect(m.regresso).not.toHaveBeenCalled();
    });
  });

  it("o horímetro é obrigatório quando houve na saída e não pode ser menor", async () => {
    abrir();
    marcarTodosOk();
    confirmar();
    expect(await screen.findByText(/Indique o horímetro/)).toBeInTheDocument();
    expect(m.regresso).not.toHaveBeenCalled();
    await waitFor(() => expect(campo(/Horímetro ao regresso/)).toHaveFocus());
    fireEvent.change(campo(/Horímetro ao regresso/), { target: { value: "49" } });
    confirmar();
    expect(await screen.findByText(/não pode ser menor/)).toBeInTheDocument();
    expect(m.regresso).not.toHaveBeenCalled();
  });

  it("a descrição dos danos só aparece com «Com danos» ou «Avariada», e é obrigatória", async () => {
    abrir({ ...REQ, horimetroSaida: null });
    expect(screen.queryByLabelText(/Descrição dos danos/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: "Com danos" }));
    expect(screen.getByLabelText(/Descrição dos danos/)).toBeInTheDocument();
    marcarTodosOk();
    confirmar();
    expect(await screen.findByText(/Descreva os danos/)).toBeInTheDocument();
    expect(m.regresso).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("radio", { name: "Ok" }));
    expect(screen.queryByLabelText(/Descrição dos danos/)).not.toBeInTheDocument();
  });

  it("avisa, sem bloquear, quando há itens NC e o estado é Ok", () => {
    abrir({ ...REQ, horimetroSaida: null });
    fireEvent.click(within_primeiro_nc());
    expect(screen.getByText(/itens marcados como NC/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Registar regresso" })).toBeEnabled();
  });

  it("o envio chama registarRegresso com os valores (danos limpos quando o estado é Ok)", async () => {
    abrir();
    fireEvent.change(campo(/Quem devolve/), { target: { value: "p2" } });
    fireEvent.change(campo(/Horímetro ao regresso/), { target: { value: "52,5" } });
    marcarTodosOk();
    confirmar();
    await waitFor(() => expect(m.regresso).toHaveBeenCalledTimes(1));
    expect(m.regresso).toHaveBeenCalledWith("r1", {
      devolvidaPorPessoaId: "p2", regressoEm: new Date("2026-11-30T17:40:00Z").toISOString(), horimetroRegresso: 52.5,
      checklist: Object.fromEntries(ITENS_CHECKLIST.map((i) => [i, "ok"])), acessorios: null, estadoRegresso: "ok", danosDescricao: null, notas: null,
    });
    await waitFor(() => expect(aoFechar).toHaveBeenCalled());
    expect(aoRegistado).toHaveBeenCalledWith({ nome: "Lavadora" });
  });

  it("um erro ATV47 da base aparece junto do horímetro", async () => {
    m.regresso.mockResolvedValue({ ok: false, codigo: "ATV47", campo: "horimetro", mensagem: "O horímetro ao regresso é menor do que o da saída." });
    abrir();
    fireEvent.change(campo(/Horímetro ao regresso/), { target: { value: "60" } });
    marcarTodosOk();
    confirmar();
    const erro = await screen.findByText("O horímetro ao regresso é menor do que o da saída.");
    expect(campo(/Horímetro ao regresso/)).toHaveAttribute("aria-describedby", expect.stringContaining(erro.id));
    expect(aoFechar).not.toHaveBeenCalled();
  });
});

/** O NC do primeiro item da checklist (o resto do formulário já tem valores por omissão). */
function within_primeiro_nc(): HTMLElement {
  return screen.getAllByRole("radio", { name: "NC" })[0];
}
