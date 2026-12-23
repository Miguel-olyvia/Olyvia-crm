// BMG-Services (22/12): os acrescentos às Equipas — iniciais sem etiquetas, prazo relativo, chips como filtro, estado vazio da fila
// e o menu «Atribuir a…» (a mesma mutação do arrastar: bmg_atribuir_servico), com o rpcBmg simulado.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";

const estado = vi.hoisted(() => ({ rpc: vi.fn(), toast: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/contexts/CompanyContext", () => ({ useCompany: () => ({ activeCompany: { id: "o1", name: "BMClean" }, companies: [], isLoading: false }) }));
vi.mock("@/hooks/use-toast", () => ({ toast: estado.toast, useToast: () => ({ toast: estado.toast }) }));
vi.mock("@/hooks/bmg/rpcBmg", async (orig) => ({ ...(await orig<typeof import("@/hooks/bmg/rpcBmg")>()), rpcBmg: estado.rpc }));

import type { PessoaEquipa } from "@/hooks/bmg/tiposF4";
import type { ServicoEquipa } from "@/hooks/bmg/tiposServicos";
import { iniciais } from "../pecasVisuais";
import { QuadroDistribuicao } from "./QuadroDistribuicao";
import { pessoaCorresponde } from "./EquipasPagina";
import { destinoServico } from "./regrasEquipas";
import { diaLisboa, filtrarPorEstado, prazoRelativo, separarEtiquetas, textoHorasTurnos } from "./regrasDistribuicao";

const HOJE = "2026-12-22";

const serv = (x: Partial<ServicoEquipa> & Pick<ServicoEquipa, "tipo" | "ref_id" | "titulo">): ServicoEquipa => ({
  edificio_id: "e1", edificio_nome: "Edifício Sol", organization_id: "o1", empresa_nome: "BMClean", detalhe: null, pessoa_id: null, pessoa_nome: null,
  frequencia_dias: null, dia_semana: null, hora_inicio: null, hora_fim: null, proxima: null, atraso: false, pode_atribuir: true, ...x,
});
const pessoa = (x: Partial<PessoaEquipa> & Pick<PessoaEquipa, "pessoa_id" | "nome">): PessoaEquipa => ({
  primeiro_nome: null, cargo: "Técnica", telefone: null, email: null, horario: [], horas_semanais: null, oficios: [], edificios: [],
  blocos_semana: 7, carga_pct: 35, certificacao: null, ...x,
});

const HELENA = pessoa({ pessoa_id: "p1", nome: "Helena Matos [DEMO]", horas_semanais: 40 });
const RUI = pessoa({ pessoa_id: "p2", nome: "Rui Costa" });
const ELEVADOR = serv({ tipo: "revisao", ref_id: "s1", titulo: "Elevador A", proxima: "2027-03-31" });
const EXTINTORES = serv({ tipo: "inspecao", ref_id: "s2", titulo: "Extintores", proxima: "2026-12-19", atraso: true, pessoa_id: "p1", pessoa_nome: "Helena Matos [DEMO]" });
const FIXO = serv({ tipo: "backlog", ref_id: "s3", titulo: "Pintar hall", pessoa_id: "p2", pessoa_nome: "Rui Costa", pode_atribuir: false });

beforeAll(() => {
  // o Radix (menus/popovers) mede com ResizeObserver; o jsdom não o tem
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
  estado.rpc.mockReset();
  estado.rpc.mockImplementation(async (nome: string) => {
    if (nome === "bmg_ler_equipas") return { organization_id: "o1", empresa: "BMClean", hoje: HOJE, semana_inicio: "2026-12-21", pessoas: [HELENA, RUI], permissoes: { editar: true } };
    if (nome === "bmg_atribuir_servico") return null;
    throw new Error(`rpc inesperado ${nome}`);
  });
  estado.toast.mockReset();
});
afterEach(cleanup);

const Onde = () => { const l = useLocation(); return <output data-testid="onde">{l.pathname + l.search}</output>; };
const onde = () => screen.getByTestId("onde").textContent;

function desenhar(servicos: ServicoEquipa[], verEdificio = true) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}><MemoryRouter initialEntries={["/edificios/equipas"]}><Onde /><div className="bmg-mod">
      <QuadroDistribuicao empresas={[{ id: "o1", nome: "BMClean" }]} servicos={servicos} orgEquipas="o1" blocos={[]} dias={[]} hoje={HOJE}
        aoAtribuirServico={() => undefined} verEdificio={verEdificio} abertasDe={(id) => (id === "p2" ? 2 : 0)} />
    </div></MemoryRouter></QueryClientProvider>,
  );
}
const fila = () => screen.getByTestId("bmg-por-atribuir");
const chip = (nome: RegExp) => screen.getByRole("button", { name: nome });

describe("regras dos acrescentos", () => {
  it("iniciais ignoram o texto entre [ ] e as palavras que não começam por letra", () => {
    expect(iniciais("Helena Matos [DEMO]")).toBe("HM");
    expect(iniciais("Ana Marta Silva")).toBe("AS");
    expect(iniciais("Rui 2.º Costa")).toBe("RC");
    expect(iniciais("Élia (substituta) Sá")).toBe("ÉS");
    expect(iniciais("3M Portugal")).toBe("3P");
    expect(iniciais("[DEMO]")).toBe("?"); // sem palavras válidas
    expect(iniciais("")).toBe("?");
  });

  it("separa as etiquetas do nome", () => {
    expect(separarEtiquetas("Helena Matos [DEMO]")).toEqual({ nome: "Helena Matos", etiquetas: ["DEMO"] });
    expect(separarEtiquetas("Rui Costa")).toEqual({ nome: "Rui Costa", etiquetas: [] });
    expect(separarEtiquetas("[DEMO]")).toEqual({ nome: "Sem nome", etiquetas: ["DEMO"] });
  });

  it("prazo relativo ao dia de hoje (e nada no turno nem na ocorrência)", () => {
    expect(prazoRelativo({ tipo: "revisao", proxima: "2027-03-31" }, HOJE)).toEqual({ texto: "em 99 dias", atrasado: false });
    expect(prazoRelativo({ tipo: "inspecao", proxima: "2026-12-19" }, HOJE)).toEqual({ texto: "há 3 dias", atrasado: true });
    expect(prazoRelativo({ tipo: "backlog", proxima: "2026-12-21" }, HOJE)).toEqual({ texto: "há 1 dia", atrasado: true });
    expect(prazoRelativo({ tipo: "limpeza", proxima: HOJE }, HOJE)).toEqual({ texto: "hoje", atrasado: false });
    // em atraso no servidor mas a data ainda não passou (limpeza em atraso: próxima = hoje) → «em atraso» a vermelho
    expect(prazoRelativo({ tipo: "limpeza", proxima: HOJE, atraso: true }, HOJE)).toEqual({ texto: "em atraso", atrasado: true });
    expect(prazoRelativo({ tipo: "revisao", proxima: "2026-12-30", atraso: true }, HOJE)).toEqual({ texto: "em atraso", atrasado: true });
    expect(prazoRelativo({ tipo: "inspecao", proxima: "2026-12-19", atraso: true }, HOJE)).toEqual({ texto: "há 3 dias", atrasado: true });
    expect(prazoRelativo({ tipo: "limpeza", proxima: "2026-12-23" }, HOJE)).toEqual({ texto: "amanhã", atrasado: false });
    expect(prazoRelativo({ tipo: "turno", proxima: "2026-12-23" }, HOJE)).toBeNull();
    expect(prazoRelativo({ tipo: "ocorrencia", proxima: "2026-12-01" }, HOJE)).toBeNull();
    expect(prazoRelativo({ tipo: "revisao", proxima: null }, HOJE)).toBeNull();
  });

  it("o dia de Lisboa não depende do fuso do browser", () => {
    expect(diaLisboa(new Date("2026-12-22T23:30:00Z"))).toBe("2026-12-22");
    expect(diaLisboa(new Date("2026-07-22T23:30:00Z"))).toBe("2026-07-23"); // verão: UTC+1
  });

  it("filtro dos chips e horas sobre o contrato", () => {
    const l = [ELEVADOR, EXTINTORES, serv({ tipo: "turno", ref_id: "t1", titulo: "Portaria" })];
    expect(filtrarPorEstado(l, "livres").map((s) => s.ref_id)).toEqual(["s1", "t1"]);
    expect(filtrarPorEstado(l, "atraso").map((s) => s.ref_id)).toEqual(["s2"]);
    expect(filtrarPorEstado(l, "vagos").map((s) => s.ref_id)).toEqual(["t1"]);
    expect(filtrarPorEstado(l, "")).toHaveLength(3);
    expect(textoHorasTurnos(56 * 60, 40)).toBe("56 / 40 h de turnos");
    expect(textoHorasTurnos(0, 40)).toBe("contrato 40 h/sem");
    expect(textoHorasTurnos(90, null)).toBe("2 h de turnos");
    expect(textoHorasTurnos(0, null)).toBe("");
  });

  it("pesquisa dos Cartões: nome sem etiqueta, cargo, ofícios e edifícios", () => {
    expect(pessoaCorresponde(HELENA, "helena")).toBe(true);
    expect(pessoaCorresponde(HELENA, "demo")).toBe(false);
    expect(pessoaCorresponde(HELENA, "tecnica")).toBe(true);
    expect(pessoaCorresponde(RUI, "helena")).toBe(false);
    expect(pessoaCorresponde(RUI, "")).toBe(true);
  });
});

describe("Quadro: acrescentos", () => {
  it("prazo relativo nos cartões, selo DEMO, iniciais, carga com horas e selos no cabeçalho", async () => {
    desenhar([ELEVADOR, EXTINTORES, FIXO]);
    expect(within(fila()).getByText("em 99 dias")).toBeTruthy();
    const colunas = await screen.findAllByTestId("bmg-coluna-pessoa");
    const helena = colunas[0]!;
    const atrasado = within(helena).getByText("há 3 dias");
    expect(atrasado.className).toContain("--bmg-bad");
    expect(within(helena).getByTestId("bmg-etiqueta-pessoa").textContent).toContain("DEMO");
    expect(within(helena).getByText("HM")).toBeTruthy();
    expect(within(helena).getByText(/Carga 35% · contrato 40 h\/sem/)).toBeTruthy();
    expect(within(helena).getByTestId("bmg-selos-pessoa").textContent).toContain("1 em atraso");
    expect(within(colunas[1]!).getByTestId("bmg-selos-pessoa").textContent).toContain("2 ocorrências abertas");
    // explicação da carga num botão focável
    fireEvent.click(within(helena).getByRole("button", { name: /O que é a carga de Helena/ }));
    expect((await screen.findByRole("dialog")).textContent).toContain("horas marcadas");
  });

  it("chips como filtros (aria-pressed) e estado vazio com «Limpar»", async () => {
    desenhar([ELEVADOR, EXTINTORES, FIXO]);
    await screen.findAllByTestId("bmg-coluna-pessoa");
    const atraso = chip(/^\d+ em atraso$/);
    expect(atraso.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(atraso);
    expect(atraso.getAttribute("aria-pressed")).toBe("true");
    expect(within(fila()).getByText("Nada com estes filtros")).toBeTruthy();
    expect(screen.queryByText("Pintar hall")).toBeNull();
    expect(screen.getByText("Extintores")).toBeTruthy();
    const colunas = screen.getAllByTestId("bmg-coluna-pessoa");
    expect(within(colunas[1]!).getByTestId("bmg-escondidos").textContent).toBe("1 escondido pelos filtros");
    fireEvent.click(within(fila()).getByRole("button", { name: "Limpar os filtros" }));
    expect(within(screen.getAllByTestId("bmg-coluna-pessoa")[1]!).queryByTestId("bmg-escondidos")).toBeNull();
    expect(chip(/^\d+ em atraso$/).getAttribute("aria-pressed")).toBe("false");
    expect(within(fila()).getByText("Elevador A")).toBeTruthy();

    fireEvent.click(chip(/^\d+ por atribuir$/));
    expect(chip(/^\d+ por atribuir$/).getAttribute("aria-pressed")).toBe("true");
    expect(screen.queryByText("Extintores")).toBeNull();
    expect(within(fila()).getByText("Elevador A")).toBeTruthy();
    fireEvent.click(chip(/^\d+ por atribuir$/)); // segundo clique tira o filtro
    expect(screen.getByText("Extintores")).toBeTruthy();
  });

  it("fila vazia sem filtros: «Tudo atribuído»", async () => {
    desenhar([EXTINTORES]);
    expect(within(fila()).getByText("Tudo atribuído")).toBeTruthy();
    expect(within(fila()).queryByText("Nada com estes filtros")).toBeNull();
  });

  it("«Atribuir a…» chama a mesma mutação do arrastar e oferece «Desfazer»", async () => {
    desenhar([ELEVADOR, EXTINTORES, FIXO]);
    await screen.findAllByTestId("bmg-coluna-pessoa");
    const cartao = within(fila()).getAllByTestId("bmg-servico")[0]!;
    fireEvent.keyDown(within(cartao).getByRole("button", { name: "Atribuir «Elevador A» a…" }), { key: "Enter" });
    const menu = await screen.findByRole("menu");
    const itens = await within(menu).findAllByTestId("bmg-menu-pessoa");
    expect(itens.map((i) => i.textContent)).toEqual([expect.stringContaining("Helena Matos"), expect.stringContaining("Rui Costa")]);
    expect(within(menu).queryByTestId("bmg-menu-por-atribuir")).toBeNull(); // já está por atribuir
    fireEvent.click(itens[1]!);
    await waitFor(() => expect(estado.rpc).toHaveBeenCalledWith("bmg_atribuir_servico", { p_tipo: "revisao", p_ref: "s1", p_pessoa: "p2" }));
    await waitFor(() => expect(estado.toast).toHaveBeenCalledWith(expect.objectContaining({ title: "Serviço atribuído" })));
    const t = estado.toast.mock.calls.find((c) => c[0]?.title === "Serviço atribuído")![0];
    expect(t.action).toBeTruthy();
  });

  it("Enter no cartão abre o menu; «Deixar por atribuir» tira a pessoa", async () => {
    desenhar([ELEVADOR, EXTINTORES, FIXO]);
    const colunas = await screen.findAllByTestId("bmg-coluna-pessoa");
    const cartao = within(colunas[0]!).getAllByTestId("bmg-servico")[0]!;
    const arrastavel = cartao.querySelector("[aria-roledescription]") as HTMLElement;
    fireEvent.keyDown(arrastavel, { key: "Enter" });
    const menu = await screen.findByRole("menu");
    const itens = await within(menu).findAllByTestId("bmg-menu-pessoa");
    expect(itens[0]!.getAttribute("aria-disabled")).toBe("true"); // a própria pessoa
    fireEvent.click(within(menu).getByTestId("bmg-menu-por-atribuir"));
    await waitFor(() => expect(estado.rpc).toHaveBeenCalledWith("bmg_atribuir_servico", { p_tipo: "inspecao", p_ref: "s2", p_pessoa: null }));
  });

  it("sem permissão: cadeado com texto e sem menu", async () => {
    desenhar([FIXO]);
    const colunas = await screen.findAllByTestId("bmg-coluna-pessoa");
    const cartao = within(colunas[1]!).getAllByTestId("bmg-servico")[0]!;
    expect(within(cartao).getByRole("img", { name: "Sem permissão para mudar" })).toBeTruthy();
    expect(within(cartao).queryByTestId("bmg-servico-menu")).toBeNull();
  });

  it("sem menu «Atribuir a…» para serviços de empresas sem faixa no quadro (como o arrastar)", async () => {
    desenhar([serv({ tipo: "revisao", ref_id: "s9", titulo: "Bomba", organization_id: "o9", empresa_nome: "Outra" })]);
    const cartao = within(fila()).getAllByTestId("bmg-servico")[0]!;
    expect(within(cartao).queryByTestId("bmg-servico-menu")).toBeNull();
  });
});

describe("Abrir o próprio item (23/12)", () => {
  const corpo = (titulo: string) => screen.getByText(titulo).closest("[aria-label]") as HTMLElement;

  it("destino de cada tipo; sem ver edifícios só a ocorrência abre, na lista geral", () => {
    const d = (tipo: ServicoEquipa["tipo"], ver = true) => destinoServico({ tipo, ref_id: "x 1", edificio_id: "e1" }, ver);
    expect(d("ocorrencia")).toBe("/edificios/e1?separador=ocorrencias&ocorrencia=x%201");
    expect(d("revisao")).toBe("/edificios/e1?separador=manutencao&item=x%201");
    expect(d("inspecao")).toBe("/edificios/e1?separador=manutencao&item=x%201");
    expect(d("limpeza")).toBe("/edificios/e1?separador=limpeza&item=x%201");
    expect(d("turno")).toBe("/edificios/e1?separador=concierge&item=x%201");
    expect(d("backlog")).toBe("/edificios/e1?separador=fm&item=x%201");
    expect(d("ocorrencia", false)).toBe("/edificios/ocorrencias?ocorrencia=x%201");
    for (const t of ["revisao", "inspecao", "limpeza", "turno", "backlog"] as const) expect(d(t, false)).toBeNull();
  });

  it("clicar no cartão navega e a setinha é uma ligação com o mesmo destino", () => {
    desenhar([ELEVADOR]);
    expect(screen.getByRole("link", { name: "Abrir Elevador A" }).getAttribute("href")).toBe("/edificios/e1?separador=manutencao&item=s1");
    fireEvent.click(screen.getByText("Elevador A"));
    expect(onde()).toBe("/edificios/e1?separador=manutencao&item=s1");
  });

  it("Ctrl+clique abre noutro separador e não sai das Equipas", () => {
    const abrir = vi.spyOn(window, "open").mockReturnValue(null);
    desenhar([ELEVADOR]);
    fireEvent.click(screen.getByText("Elevador A"), { ctrlKey: true });
    expect(abrir).toHaveBeenCalledWith("/edificios/e1?separador=manutencao&item=s1", "_blank", "noopener");
    expect(onde()).toBe("/edificios/equipas");
    abrir.mockRestore();
  });

  it("o cartão com cadeado também abre", async () => {
    desenhar([FIXO]);
    fireEvent.click(await screen.findByText("Pintar hall"));
    expect(onde()).toBe("/edificios/e1?separador=fm&item=s3");
  });

  it("sem ver edifícios: nem navega nem mostra a setinha", () => {
    desenhar([ELEVADOR], false);
    fireEvent.click(screen.getByText("Elevador A"));
    expect(onde()).toBe("/edificios/equipas");
    expect(screen.queryByRole("link", { name: "Abrir Elevador A" })).toBeNull();
  });

  it("o «⋯» e as escolhas do menu não navegam; durante a gravação o cartão também não", async () => {
    let acabar: (v: null) => void = () => undefined;
    const base = estado.rpc.getMockImplementation()!;
    estado.rpc.mockImplementation((nome: string) => (nome === "bmg_atribuir_servico" ? new Promise((r) => { acabar = r; }) : base(nome)));
    desenhar([ELEVADOR]);
    const botao = screen.getByTestId("bmg-servico-menu");
    fireEvent.click(botao);
    expect(onde()).toBe("/edificios/equipas");
    fireEvent.keyDown(botao, { key: "Enter" });
    fireEvent.click((await screen.findAllByTestId("bmg-menu-pessoa"))[1]!);
    await waitFor(() => expect(corpo("Elevador A").getAttribute("aria-busy")).toBe("true"));
    fireEvent.click(screen.getByText("Elevador A"));
    expect(onde()).toBe("/edificios/equipas");
    acabar(null);
    await waitFor(() => expect(corpo("Elevador A").getAttribute("aria-busy")).toBeNull());
  });

  for (const fim of ["largar", "Escape"] as const) {
    it(`o clique a seguir a um arrasto (${fim}) não navega; o clique seguinte sim`, async () => {
      desenhar([ELEVADOR]);
      const c = corpo("Elevador A");
      fireEvent.pointerDown(c);
      fireEvent.mouseDown(c, { button: 0, clientX: 10, clientY: 10 });
      fireEvent.mouseMove(document, { clientX: 40, clientY: 40 });
      await waitFor(() => expect(screen.getAllByText("Elevador A")).toHaveLength(2)); // o cartão e o que se arrasta
      if (fim === "largar") fireEvent.mouseUp(document); else fireEvent.keyDown(document, { code: "Escape", key: "Escape" });
      await waitFor(() => expect(screen.getAllByText("Elevador A")).toHaveLength(1));
      // o dnd-kit só trava o clique durante 50 ms: passado esse tempo é a nossa guarda que conta
      await new Promise((r) => setTimeout(r, 80));
      fireEvent.click(corpo("Elevador A"));
      expect(onde()).toBe("/edificios/equipas");
      fireEvent.pointerDown(corpo("Elevador A"));
      fireEvent.click(corpo("Elevador A"));
      expect(onde()).toBe("/edificios/e1?separador=manutencao&item=s1");
    });
  }
});
