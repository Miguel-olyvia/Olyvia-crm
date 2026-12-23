// BMG-Services (fase 4): os separadores Limpeza e Concierge da ficha. O servidor decide (pode_* por linha e permissoes): o ecrã só
// esconde. «Feita hoje» só com pode_registar; o livro de ocorrências não se edita (só «Anular», com pode_anular, e o anulado fica
// riscado com o selo). Os erros da RPC vão para o toast (useEscritaBmg), por isso aqui as mutações são simuladas.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { FichaEdificio } from "@/hooks/bmg/tipos";
import type { EntradaLivro, IntervencaoBacklog, LeituraConcierge, LeituraFm, LeituraLimpeza, TarefaLimpeza, TurnoPortaria } from "@/hooks/bmg/tiposF4";
import { SeparadorLimpeza } from "./SeparadorLimpeza";
import { SeparadorConcierge } from "./SeparadorConcierge";
import { SeparadorFm } from "./SeparadorFm";
import { contadoresOperacao, nomesDeServico, textoHoje } from "./regrasFicha";

const estado = vi.hoisted(() => ({ limpeza: null as unknown, concierge: null as unknown, fm: null as unknown, feita: vi.fn(), anularLivro: vi.fn() }));

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/bmg/useOcorrencias", () => ({ usePessoasResumo: () => ({ pessoas: [], carregando: false }) }));
vi.mock("@/hooks/bmg/useLimpeza", () => {
  const m = () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false });
  return {
    useLimpeza: () => ({ dados: estado.limpeza, carregando: !estado.limpeza, emPreparacao: false, erro: null, recarregar: vi.fn() }),
    useGuardarTarefaLimpeza: m, useApagarTarefaLimpeza: m, useAnularLimpeza: m,
    useLimpezaFeita: () => ({ mutate: estado.feita, mutateAsync: estado.feita, isPending: false }),
  };
});
vi.mock("@/hooks/bmg/useConcierge", () => {
  const m = () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false });
  return {
    useConcierge: () => ({ dados: estado.concierge, carregando: false, emPreparacao: false, erro: null, recarregar: vi.fn() }),
    useGuardarTurno: m, useApagarTurno: m, useRegistarEncomenda: m, useEntregarEncomenda: m, useApagarEncomenda: m, useRegistarVisita: m,
    useApagarVisita: m, useRegistarLivro: m, useDefinirRetencao: m,
    useAnularLivro: () => ({ mutate: estado.anularLivro, mutateAsync: estado.anularLivro, isPending: false }),
  };
});

vi.mock("@/hooks/bmg/useFm", () => {
  const m = () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false });
  return {
    useFm: () => ({ dados: estado.fm, carregando: !estado.fm, emPreparacao: false, erro: null, recarregar: vi.fn() }),
    useApagarBacklog: m, useApagarPrazo: m, useDecidirPrazo: m, useGuardarBacklog: m, useGuardarPrazo: m,
  };
});

const hojeIso = new Date().toISOString().slice(0, 10);
const ficha = {
  edificio: { id: "e1", nome: "República 50", concierge: true, servicos: ["limpeza", "concierge"] },
  empresas: [{ org_id: "o3", nome_curto: "BMClean", papel: "limpeza" }, { org_id: "o4", nome_curto: "BMConcierge", papel: "concierge" }],
  espacos: [{ id: "rc", nome: "Hall", tipo: "rc", nivel: 0, notas: null }],
  equipamentos: [], inspecoes: [], ocorrencias: [], ocorrencias_total: 0,
  permissoes: {},
} as unknown as FichaEdificio;

const tarefa = (p: Partial<TarefaLimpeza>): TarefaLimpeza => ({
  id: "t1", organization_id: "o3", empresa: "BMClean", tarefa: "Aspirar hall", espaco_id: "rc", espaco_nome: "Hall", frequencia_dias: 1, ultima_em: null,
  proxima_em: hojeIso, dias_ate: -2, estado: "atraso", dias_atraso: 2, responsavel_pessoa_id: "p1", responsavel_nome: "Marta Reis", notas: null,
  feita_hoje: false, registo_hoje_id: null, pode_editar: false, pode_registar: true, ...p,
});

const leituraLimpeza = (tarefas: TarefaLimpeza[], editar = false): LeituraLimpeza => ({
  edificio_id: "e1", hoje: hojeIso, ver: true,
  resumo: { total: tarefas.length, atraso: tarefas.filter((t) => t.estado === "atraso").length, hoje: 0, em_dia: 0, feitas_hoje: 0 },
  faixa: { atraso: 1, dias: Array.from({ length: 14 }, (_, i) => ({ dia: `2026-12-${String(i + 1).padStart(2, "0")}`, hoje: i === 0, n: i % 3 })) },
  tarefas, registos_recentes: [], empresas_limpeza: [{ org_id: "o3", nome_curto: "BMClean" }] as LeituraLimpeza["empresas_limpeza"],
  permissoes: { editar, registar: true, orgs_editar: editar ? ["o3"] : [], orgs_registar: ["o3"] },
});

const entrada = (p: Partial<EntradaLivro>): EntradaLivro => ({
  id: "l1", registado_em: new Date().toISOString(), tipo: "incidente", texto: "Porta da garagem encravada", pessoa_id: null, pessoa_nome: "Joaquim Lopes",
  registado_por_nome: "Joaquim Lopes", anulado: false, anulado_motivo: null, pode_anular: false, ...p,
});

const leituraConcierge = (livro: EntradaLivro[], registar = true): LeituraConcierge => ({
  edificio_id: "e1", tem_concierge: true, ver: true, hoje: hojeIso, dia_semana_hoje: 3,
  empresas_concierge: [{ org_id: "o4", nome_curto: "BMConcierge", retencao_meses: 12 }] as LeituraConcierge["empresas_concierge"],
  turnos: [], hoje_de_servico: [
    { turno_id: "x1", pessoa_id: "p1", nome: "Joaquim Lopes", primeiro_nome: "Joaquim", hora_inicio: "08:00", hora_fim: "16:00" },
    { turno_id: "x2", pessoa_id: "p2", nome: "Marta Reis", primeiro_nome: "Marta", hora_inicio: "16:00", hora_fim: "24:00" },
  ],
  kpis: { horas_semana: 112, horas_com_cobertura: 112, postos_simultaneos: 1, ocorrencias_mes: 1, encomendas_total: 0, visitas_total: 0, pedidos_atendidos: 0 },
  encomendas: { por_entregar: [], entregues_recentes: [] }, visitas: [], livro,
  permissoes: { editar: false, registar, orgs_editar: [], orgs_registar: registar ? ["o4"] : [], definir_retencao: false },
});

const desenhar = (el: JSX.Element) => render(<MemoryRouter>{el}</MemoryRouter>);
beforeEach(() => { estado.limpeza = null; estado.concierge = null; estado.fm = null; estado.feita.mockReset(); estado.anularLivro.mockReset(); });
afterEach(cleanup);

describe("Separador Limpeza", () => {
  it("faixa de calor e «Feita hoje» só nas tarefas com pode_registar; sem editar não há «Nova tarefa»", () => {
    estado.limpeza = leituraLimpeza([
      tarefa({}),
      tarefa({ id: "t2", tarefa: "Vidros da entrada", pode_registar: false, estado: "em_dia", dias_atraso: 0 }),
      tarefa({ id: "t3", tarefa: "Escadas", feita_hoje: true, estado: "em_dia", dias_atraso: 0, registo_hoje_id: "r3" }),
    ]);
    desenhar(<SeparadorLimpeza ficha={ficha} />);
    expect(screen.getByTestId("bmg-faixa-limpeza")).toBeTruthy();
    const b = screen.getByRole("button", { name: "Feita hoje: Aspirar hall" });
    expect(screen.queryByRole("button", { name: "Feita hoje: Vidros da entrada" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Feita hoje: Escadas" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Nova tarefa/ })).toBeNull();
    fireEvent.click(b);
    expect(estado.feita).toHaveBeenCalledTimes(1);
    expect(estado.feita.mock.calls[0]![0]).toMatchObject({ tarefa: "t1" });
  });

  it("com editar do servidor aparece «Nova tarefa»", () => {
    estado.limpeza = leituraLimpeza([tarefa({ pode_editar: true })], true);
    desenhar(<SeparadorLimpeza ficha={ficha} />);
    expect(screen.getByRole("button", { name: /Nova tarefa/ })).toBeTruthy();
  });
});

describe("Separador Concierge: o livro não se edita", () => {
  it("sem pode_anular: nem editar nem anular; o anulado fica riscado com o selo e o motivo", () => {
    estado.concierge = leituraConcierge([
      entrada({}),
      entrada({ id: "l2", texto: "Entrada errada", anulado: true, anulado_motivo: "registo em duplicado" }),
    ], false);
    desenhar(<SeparadorConcierge ficha={ficha} />);
    const livro = screen.getByTestId("bmg-livro");
    expect(within(livro).queryByRole("button", { name: /Editar/ })).toBeNull();
    expect(within(livro).queryByRole("button", { name: /Anular/ })).toBeNull();
    expect(within(livro).getAllByText("Anulado").length).toBeGreaterThan(0);
    expect(within(livro).getByText("Entrada errada").closest(".bmg-riscado")).toBeTruthy();
    expect(within(livro).getByText(/registo em duplicado/)).toBeTruthy();
  });

  it("com pode_anular: «Anular» pede o motivo e não há edição", () => {
    estado.concierge = leituraConcierge([entrada({ pode_anular: true })]);
    desenhar(<SeparadorConcierge ficha={ficha} />);
    const livro = screen.getByTestId("bmg-livro");
    expect(within(livro).queryByRole("button", { name: /Editar/ })).toBeNull();
    fireEvent.click(within(livro).getByRole("button", { name: /Anular/ }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByLabelText(/Motivo/)).toBeTruthy();
  });
});

describe("regras da operação (fase 4)", () => {
  it("contadores, «Hoje: Joaquim, Marta» e a linha Hoje do herói", () => {
    const l = leituraLimpeza([tarefa({}), tarefa({ id: "t2", estado: "em_dia", dias_atraso: 0 })]);
    const c = leituraConcierge([]);
    const k = contadoresOperacao({ limpeza: l, consumiveis: null, concierge: c, contratos: null });
    expect(k.limpeza?.n).toBe(1);
    expect(k.limpeza?.tom).toBe("quente");
    expect(nomesDeServico(c.hoje_de_servico)).toBe("Joaquim, Marta");
    const f = { ...ficha, ocorrencias: [], inspecoes: [], equipamentos: [] } as unknown as FichaEdificio;
    expect(textoHoje(f, undefined, { limpezasAtraso: 2, encomendas: 1 }).texto).toMatch(/2 limpezas em atraso · 1 encomenda na portaria/);
  });
});

describe("o item pedido pelas Equipas (?item=)", () => {
  const scroll = vi.fn();
  beforeEach(() => { scroll.mockReset(); Element.prototype.scrollIntoView = scroll; });
  afterEach(() => { delete (Element.prototype as Partial<Element>).scrollIntoView; vi.unstubAllGlobals(); });
  const marcadas = () => [...document.querySelectorAll(".bmg-item-destacado")];
  const turno = (p: Partial<TurnoPortaria>): TurnoPortaria => ({
    id: "x1", organization_id: "o4", empresa: "BMConcierge", dia_semana: 1, hora_inicio: "08:00", hora_fim: "16:00", atravessa_meia_noite: false,
    pessoa_id: null, pessoa_nome: "Joaquim", valido_de: null, valido_ate: null, em_vigor: true, notas: null, pode_editar: false, ...p,
  } as TurnoPortaria);
  const intervencao = (id: string, nome: string) => ({
    id, intervencao: nome, espaco_id: null, espaco_nome: null, prioridade: "media", horizonte: "30_dias", estado: "planeada", data_prevista: null,
    atrasada: false, estimativa: null, responsavel_pessoa_id: null, responsavel_nome: null, notas: null,
  } as unknown as IntervencaoBacklog);

  it("limpeza: só a tarefa pedida, com os dados a chegar depois e um só scroll", () => {
    const { rerender } = desenhar(<SeparadorLimpeza ficha={ficha} item="t2" />);
    expect(scroll).not.toHaveBeenCalled();
    estado.limpeza = leituraLimpeza([tarefa({ pode_editar: true }), tarefa({ id: "t2", tarefa: "Vidros da entrada", pode_editar: true })], true);
    rerender(<MemoryRouter><SeparadorLimpeza ficha={ficha} item="t2" /></MemoryRouter>);
    expect(marcadas()).toHaveLength(1);
    expect(marcadas()[0]!.textContent).toContain("Vidros da entrada");
    expect(marcadas()[0]!.getAttribute("aria-current")).toBe("true");
    rerender(<MemoryRouter><SeparadorLimpeza ficha={ficha} item="t2" /></MemoryRouter>);
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(scroll).toHaveBeenCalledWith({ block: "center", behavior: "smooth" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("turno: destaca-o, editável ou não, sem abrir o formulário; respeita «reduzir movimento»", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    estado.concierge = { ...leituraConcierge([]), turnos: [turno({}), turno({ id: "x2", dia_semana: 2, pessoa_nome: "Marta", pode_editar: true })] };
    for (const [id, nome] of [["x1", "Joaquim"], ["x2", "Marta"]] as const) {
      desenhar(<SeparadorConcierge ficha={ficha} item={id} />);
      expect(marcadas()).toHaveLength(1);
      expect(marcadas()[0]!.textContent).toContain(nome);
      expect(screen.queryByRole("dialog")).toBeNull();
      cleanup();
    }
    expect(scroll).toHaveBeenLastCalledWith({ block: "center", behavior: "auto" });
  });

  it("backlog: destaca a intervenção", () => {
    estado.fm = { edificio_id: "e1", ver: true, backlog: [intervencao("b1", "Pintar hall"), intervencao("b2", "Trocar bomba")], prazos: [], permissoes: { editar: true } } as LeituraFm;
    desenhar(<SeparadorFm ficha={ficha} item="b2" />);
    expect(marcadas()).toHaveLength(1);
    expect(marcadas()[0]!.textContent).toContain("Trocar bomba");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("sem item, item inexistente ou sem scrollIntoView no browser: nada rebenta", () => {
    estado.limpeza = leituraLimpeza([tarefa({})]);
    desenhar(<SeparadorLimpeza ficha={ficha} />);
    expect(marcadas()).toHaveLength(0);
    cleanup();
    desenhar(<SeparadorLimpeza ficha={ficha} item="nada" />);
    expect(marcadas()).toHaveLength(0);
    expect(scroll).not.toHaveBeenCalled();
    cleanup();
    delete (Element.prototype as Partial<Element>).scrollIntoView;
    desenhar(<SeparadorLimpeza ficha={ficha} item="t1" />);
    expect(marcadas()).toHaveLength(1);
  });
});
