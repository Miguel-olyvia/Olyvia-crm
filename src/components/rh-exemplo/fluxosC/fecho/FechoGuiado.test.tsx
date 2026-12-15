// O «Fecho do mes guiado»: a accao final e o FecharReabrirMes de sempre (o mesmo handler, a mesma confirmacao, uma vez so), os
// «Resolver» levam as filas e ecras existentes, e a comparacao so aparece com o mes anterior fechado.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { LanguageProvider } from "@/contexts/LanguageContext";
import type { ArgsBloqueioDoFecho } from "@/lib/hr/resultadosFecho";

const estado = vi.hoisted(() => ({
  periodoAnterior: {} as Record<string, unknown>,
  leituraAnterior: {} as Record<string, unknown>,
  assinatura: null as null | { pagaFerias: boolean; pagaNatal: boolean },
}));

vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/rh-exemplo/hooks/horasExtraReal", () => ({ useHorasExtraAcoes: () => ({ detetar: vi.fn(), aExecutar: false }), hojeLisboa: () => "2026-12-15" }));
vi.mock("@/components/rh-exemplo/hooks/useProcessamentoResultados", async () => {
  const real = await vi.importActual<typeof import("@/lib/hr/resultadosFecho")>("@/lib/hr/resultadosFecho");
  return {
    motivoDeBloqueioDoFecho: real.motivoDeBloqueioDoFecho,
    resultadoDeLinhaGravada: real.resultadoDeLinhaGravada,
    useProcessamentoResultados: () => estado.leituraAnterior,
  };
});
vi.mock("@/components/rh-exemplo/hooks/useProcessamentoPeriodo", () => ({ useProcessamentoPeriodo: () => estado.periodoAnterior }));
vi.mock("@/components/rh-exemplo/hooks/useSubsidiosAssinatura", () => ({
  useSubsidiosAssinatura: () => ({ estado: "ok", leitura: estado.assinatura, reler: vi.fn(), aReler: false }),
}));
vi.mock("@/components/rh-exemplo/hooks/useSubsidiosConfig", () => ({ useSubsidiosConfig: () => ({ estado: "ok", config: null }) }));

import { HREF_FILA_DESVIOS } from "@/components/rh-exemplo/processamento/AvisosDeDesvios";
import { HREF_FILA_HORAS_EXTRA } from "@/components/rh-exemplo/processamento/AvisosDeHorasExtra";
import { FecharReabrirMes } from "../FecharReabrirMes";
import { FechoGuiado, type FechoGuiadoProps } from "./FechoGuiado";
import { HREF_CONFIGURACAO } from "./passosDoFecho";

const argsOk = (extra: Partial<ArgsBloqueioDoFecho> = {}): ArgsBloqueioDoFecho => ({
  direitosLidos: true,
  retribuicoes: "ok",
  codigos: "ok",
  regras: "ok",
  vinculos: "ok",
  subsidios: "ok",
  pessoasObrigatorias: ["p1", "p2"],
  comCalculo: () => true,
  assiduidadeIncompleta: () => false,
  desviosNaoLidos: () => false,
  horasExtraNaoLidas: () => false,
  horasExtraPendentes: () => 0,
  ...extra,
});
const SEM_AVISOS = { diasPorValidar: 0, assiduidadeIncompleta: 0, excessoPorDetetar: 0, horasExtraSemPermissao: 0, horasExtraEmAusenciaMin: 0, pessoasSemValor: 0 };

const resultado = (total: number, extra: Record<string, unknown> = {}) => ({
  valorHoraReal: 7.5, baseMes: total, divisorDuodecimos: 14, linhasAutomaticas: [], totalCodigosAutomaticos: 0, linhasRegra: [], totalRegras: 0,
  descontoFaltas: 0, subsidioAlimentacao: 0, subsidioFerias: 0, subsidioNatal: 0, lancamentosPontuais: 0, totalBrutoEstimado: total, avisos: [], ...extra,
});
const gravada = (pessoaId: string, total: number, totais: Record<string, number> = {}) => ({
  pessoa_id: pessoaId, valor_hora: 7.5, total_bruto: total, totais: { base_mes: total, ...totais }, linhas: [], avisos: [],
});

const aoAbrir = vi.fn<() => Promise<string | null>>();
const aoFechar = vi.fn<() => Promise<string | null>>();

function props(extra: Partial<FechoGuiadoProps> = {}, entrada: Partial<FechoGuiadoProps["entrada"]> = {}): FechoGuiadoProps {
  const periodo = "periodo" in entrada ? entrada.periodo ?? null : { estado: "aberto" as const };
  return {
    fecho: { mes: "2026-12", periodo, podeGerir: true, aGravar: false, aoAbrir, aoFechar, motivoBloqueio: null },
    entrada: { argsBloqueio: argsOk(), periodo, subsidiosAReler: false, avisos: SEM_AVISOS, ...entrada },
    ano: 2026,
    mes: 12,
    periodoId: periodo ? "per-12" : null,
    resultadosMostrados: new Map([
      ["p1", { resultado: resultado(1000) }],
      ["p2", { resultado: resultado(1200) }],
    ]),
    semRetribuicoes: false,
    semValoresGravados: false,
    pendentes: 0,
    aCalcularIds: new Set<string>(),
    pessoas: [{ id: "p1", nome_completo: "Ana Real" }, { id: "p2", nome_completo: "Bruno Real" }],
    ...extra,
  };
}

const abrir = (p: FechoGuiadoProps) =>
  render(<LanguageProvider><MemoryRouter><FechoGuiado {...p} /></MemoryRouter></LanguageProvider>);
const passoNaLista = (numero: number) =>
  within(screen.getByRole("list", { name: "Passos do fecho do mês" })).getByRole("button", { name: new RegExp(`^${numero}\\. `) });

beforeEach(() => {
  window.localStorage.setItem("language", "pt");
  aoAbrir.mockReset().mockResolvedValue(null);
  aoFechar.mockReset().mockResolvedValue(null);
  estado.periodoAnterior = { periodo: { id: "per-11", estado: "fechado" }, loading: false, recusado: false };
  estado.leituraAnterior = { estado: "ok", porPessoa: new Map(), antesDoRegisto: true, recarregar: vi.fn() };
  estado.assinatura = { pagaFerias: false, pagaNatal: false };
});
afterEach(cleanup);

describe("a accao final e o FecharReabrirMes de sempre", () => {
  it("abre no passo «Fechar e gravar» com o botao de hoje, uma vez so, e o clique passa pela confirmacao para o MESMO handler", async () => {
    abrir(props());
    expect(passoNaLista(8)).toHaveAttribute("aria-current", "step");
    expect(screen.getAllByRole("button", { name: "Fechar o mês" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Fechar o mês" }));
    const confirmacao = screen.getByRole("alertdialog");
    expect(aoFechar).not.toHaveBeenCalled();
    fireEvent.click(within(confirmacao).getByRole("button", { name: "Fechar o mês" }));
    await waitFor(() => expect(aoFechar).toHaveBeenCalledTimes(1));
  });

  it("e o proprio componente FecharReabrirMes, com as props tal e qual", () => {
    const p = props();
    const { container } = abrir(p);
    const sozinho = render(<LanguageProvider><FecharReabrirMes {...p.fecho} /></LanguageProvider>);
    // O mesmo botao (mesmo texto, mesmas classes), gerado pelo mesmo componente.
    const doGuiado = within(container).getByRole("button", { name: "Fechar o mês" });
    const doOriginal = within(sozinho.container).getByRole("button", { name: "Fechar o mês" });
    expect(doGuiado.className).toBe(doOriginal.className);
  });

  it("com motivo de bloqueio: o botao fica aria-disabled, com o MESMO texto ligado, e nao confirma", () => {
    const texto = "Não se pode fechar: falta o cálculo de 1 pessoa(s). Espere que termine.";
    const p = props({}, { argsBloqueio: argsOk({ comCalculo: (id) => id !== "p2" }) });
    abrir({ ...p, fecho: { ...p.fecho, motivoBloqueio: texto } });
    const botao = screen.getByRole("button", { name: "Fechar o mês" });
    expect(botao).toHaveAttribute("aria-disabled", "true");
    expect(botao).toHaveAccessibleDescription(texto);
    // O texto aparece uma vez (o do botao); o passo bloqueado aparece na lista, sem o repetir.
    expect(screen.getAllByText(texto)).toHaveLength(1);
    expect(passoNaLista(6)).toHaveTextContent("Bloqueia o fecho");
    fireEvent.click(botao);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("sem periodo: abre no passo 1 com «Abrir período» do mesmo componente", async () => {
    abrir(props({}, { periodo: null }));
    expect(passoNaLista(1)).toHaveAttribute("aria-current", "step");
    fireEvent.click(screen.getByRole("button", { name: "Abrir período" }));
    await waitFor(() => expect(aoAbrir).toHaveBeenCalledTimes(1));
  });

  it("cenario A: com periodo aberto, o botao e o motivo continuam visiveis em qualquer passo (uma vez so)", () => {
    const texto = "Não se pode fechar: falta o cálculo de 1 pessoa(s). Espere que termine.";
    const p = props({}, { argsBloqueio: argsOk({ comCalculo: (id) => id !== "p2" }) });
    const { container } = abrir({ ...p, fecho: { ...p.fecho, motivoBloqueio: texto } });
    for (const numero of [1, 4, 6, 7, 8]) {
      fireEvent.click(passoNaLista(numero));
      expect(passoNaLista(numero)).toHaveAttribute("aria-current", "step");
      const botoes = screen.getAllByRole("button", { name: "Fechar o mês" });
      expect(botoes).toHaveLength(1);
      expect(botoes[0]).toHaveAccessibleDescription(texto);
      expect(container.querySelectorAll("#fecho-bloqueio")).toHaveLength(1);
    }
  });

  it("cenario B: sem periodo, fixa o passo 1 e abre; com o periodo aberto o «Fechar o mês» aparece no mesmo sitio", async () => {
    const semPeriodo = props({}, { periodo: null });
    const { rerender } = abrir(semPeriodo);
    fireEvent.click(passoNaLista(1));
    const barra = screen.getByTestId("fecho-guiado-acao");
    fireEvent.click(within(barra).getByRole("button", { name: "Abrir período" }));
    await waitFor(() => expect(aoAbrir).toHaveBeenCalledTimes(1));
    // O separador volta a renderizar com o periodo aberto: a seleccao fica no passo 1, a accao muda para fechar.
    rerender(<LanguageProvider><MemoryRouter><FechoGuiado {...props()} /></MemoryRouter></LanguageProvider>);
    expect(passoNaLista(1)).toHaveAttribute("aria-current", "step");
    expect(screen.getByTestId("fecho-guiado-acao")).toBe(barra);
    expect(within(barra).getAllByRole("button", { name: "Fechar o mês" })).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Abrir período" })).not.toBeInTheDocument();
  });

  it("sem permissao de gerir ou periodo fechado: nao ha botao", () => {
    const p = props();
    abrir({ ...p, fecho: { ...p.fecho, podeGerir: false } });
    expect(screen.queryByRole("button", { name: "Fechar o mês" })).not.toBeInTheDocument();
    cleanup();
    abrir(props({}, { periodo: { estado: "fechado" } }));
    expect(screen.queryByRole("button", { name: "Fechar o mês" })).not.toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "8");
  });
});

describe("resolver", () => {
  it("horas extra por decidir: Resolver leva a fila das horas extra", () => {
    abrir(props({}, { argsBloqueio: argsOk({ horasExtraPendentes: (id) => (id === "p1" ? 2 : 0) }) }));
    fireEvent.click(passoNaLista(5));
    expect(screen.getByRole("link", { name: /Resolver/ })).toHaveAttribute("href", HREF_FILA_HORAS_EXTRA);
    expect(screen.getByText(/1 pessoa\(s\) têm horas extra por decidir/)).toBeInTheDocument();
  });

  it("dias por validar: aviso (o passo nao bloqueia) com Resolver para a fila dos desvios", () => {
    abrir(props({}, { avisos: { ...SEM_AVISOS, diasPorValidar: 4 } }));
    expect(passoNaLista(4)).toHaveTextContent("Com avisos, não bloqueia");
    fireEvent.click(passoNaLista(4));
    expect(screen.getByRole("link", { name: /Resolver/ })).toHaveAttribute("href", HREF_FILA_DESVIOS);
    expect(screen.getByText(/4 dia\(s\) por validar/)).toBeInTheDocument();
  });

  it("codigos por ler: Resolver leva a Configuracao › Codigos", () => {
    abrir(props({}, { argsBloqueio: argsOk({ codigos: "erro" }) }));
    fireEvent.click(passoNaLista(2));
    expect(screen.getByRole("link", { name: /Resolver/ })).toHaveAttribute("href", HREF_CONFIGURACAO.codigos);
  });

  it("no passo final, «Ver o passo» abre o passo que falta", () => {
    abrir(props({}, { argsBloqueio: argsOk({ assiduidadeIncompleta: (id) => id === "p1" }) }));
    fireEvent.click(screen.getByRole("button", { name: /Ver o passo: Assiduidade de todos/ }));
    expect(passoNaLista(3)).toHaveAttribute("aria-current", "step");
    expect(screen.getByText(/a assiduidade de 1 pessoa\(s\) só se leu em parte/)).toBeInTheDocument();
  });
});

describe("comparar com o mes anterior", () => {
  it("mes anterior fechado: realca quem varia a partir de 10 %", () => {
    estado.leituraAnterior = { estado: "ok", porPessoa: new Map([["p1", gravada("p1", 1000)], ["p2", gravada("p2", 1000)]]), antesDoRegisto: false, recarregar: vi.fn() };
    abrir(props());
    fireEvent.click(passoNaLista(7));
    expect(screen.getByText("1 fora do normal")).toBeInTheDocument();
    const bruno = screen.getByRole("rowheader", { name: /Bruno Real/ });
    expect(bruno).toHaveTextContent("fora do normal");
    expect(screen.getByRole("rowheader", { name: /Ana Real/ })).not.toHaveTextContent("fora do normal");
    // O limiar muda so no ecra.
    fireEvent.change(screen.getByLabelText("Destacar a partir de"), { target: { value: "30" } });
    expect(screen.getByText("0 fora do normal")).toBeInTheDocument();
  });

  it("mes do subsidio: abre com ferias e Natal ignorados, e pode voltar a inclui-los", () => {
    estado.assinatura = { pagaFerias: false, pagaNatal: true };
    estado.leituraAnterior = { estado: "ok", porPessoa: new Map([["p1", gravada("p1", 1000)]]), antesDoRegisto: false, recarregar: vi.fn() };
    abrir(props({ resultadosMostrados: new Map([["p1", { resultado: resultado(2000, { baseMes: 1000, subsidioNatal: 1000 }) }]]) }));
    fireEvent.click(passoNaLista(7));
    const interruptor = screen.getByRole("switch", { name: "Ignorar os subsídios de férias e de Natal" });
    expect(interruptor).toHaveAttribute("aria-checked", "true");
    expect(screen.getByText("0 fora do normal")).toBeInTheDocument();
    fireEvent.click(interruptor);
    expect(screen.getByText("1 fora do normal")).toBeInTheDocument();
  });

  it("mes aberto: quem ainda esta a calcular aparece «A calcular», nao «Só no mês anterior»", () => {
    estado.leituraAnterior = { estado: "ok", porPessoa: new Map([["p1", gravada("p1", 1000)], ["p2", gravada("p2", 1000)], ["p3", gravada("p3", 900)]]), antesDoRegisto: false, recarregar: vi.fn() };
    abrir(props({
      pendentes: 1,
      aCalcularIds: new Set(["p2"]),
      resultadosMostrados: new Map([["p1", { resultado: resultado(1000) }]]),
      pessoas: [{ id: "p1", nome_completo: "Ana Real" }, { id: "p2", nome_completo: "Bruno Real" }, { id: "p3", nome_completo: "Carla Saiu" }],
    }));
    fireEvent.click(passoNaLista(7));
    expect(screen.getByRole("rowheader", { name: /Bruno Real/ }).closest("tr")).toHaveTextContent("A calcular");
    expect(screen.getByRole("rowheader", { name: /Bruno Real/ }).closest("tr")).not.toHaveTextContent("Só no mês anterior");
    // Quem ja nao esta (nao e calculo a correr) continua «Só no mês anterior».
    expect(screen.getByRole("rowheader", { name: /Carla Saiu/ }).closest("tr")).toHaveTextContent("Só no mês anterior");
  });

  it("mes anterior por fechar: nao compara", () => {
    estado.periodoAnterior = { periodo: { id: "per-11", estado: "aberto" }, loading: false, recusado: false };
    abrir(props());
    fireEvent.click(passoNaLista(7));
    expect(screen.getByText(/Sem mês anterior fechado para comparar/)).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("sem permissao para os resultados: diz-se, sem tabela nem zeros", () => {
    estado.leituraAnterior = { estado: "recusado", porPessoa: new Map(), antesDoRegisto: false, recarregar: vi.fn() };
    abrir(props());
    fireEvent.click(passoNaLista(7));
    expect(screen.getByText(/Não tem permissão para ver os resultados gravados/)).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("marcar como revisto conclui o passo 7 e volta ao passo final", () => {
    abrir(props());
    fireEvent.click(passoNaLista(7));
    fireEvent.click(screen.getByRole("button", { name: "Marcar como revisto" }));
    expect(passoNaLista(7)).toHaveTextContent("Concluído");
    expect(passoNaLista(8)).toHaveAttribute("aria-current", "step");
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "7");
  });
});
