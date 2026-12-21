// BMG-Services (21/12): as ocorrências nos separadores Manutenção e Limpeza da ficha do edifício — o distintivo no cartão do
// equipamento, a secção «Ocorrências de manutenção» (com e sem), a abertura do detalhe existente, a ficha do equipamento
// (ocorrências e inspeções), os ícones de alterar/apagar a manter a ação e a secção «Ocorrências de limpeza».
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import type { Equipamento, FichaEdificio, Inspecao, OcorrenciaResumo } from "@/hooks/bmg/tipos";
import type { LeituraLimpeza } from "@/hooks/bmg/tiposF4";

const estado = vi.hoisted(() => ({ apagarEq: vi.fn(), limpeza: null as unknown }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/usePermissions", () => ({ usePermissions: () => ({ loading: false, hasPermission: () => false }) }));
vi.mock("@/hooks/bmg/useOcorrencias", () => ({
  usePessoasResumo: () => ({ pessoas: [], carregando: false }),
  useMudarEstadoOcorrencia: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/hooks/bmg/useEquipamentos", async (orig) => {
  const m = () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false });
  return {
    ...(await orig<typeof import("@/hooks/bmg/useEquipamentos")>()),
    useGuardarEquipamento: m, useGuardarInspecao: m, useApagarInspecao: m,
    useApagarEquipamento: () => ({ mutate: estado.apagarEq, isPending: false }),
  };
});
vi.mock("@/hooks/bmg/useLimpeza", () => {
  const m = () => ({ mutate: vi.fn(), mutateAsync: vi.fn(), isPending: false });
  return {
    useLimpeza: () => ({ dados: estado.limpeza, carregando: false, emPreparacao: false, erro: null, recarregar: vi.fn() }),
    useGuardarTarefaLimpeza: m, useApagarTarefaLimpeza: m, useAnularLimpeza: m, useLimpezaFeita: m,
  };
});

import { SeparadorManutencao } from "./SeparadorManutencao";
import { SeparadorLimpeza } from "./SeparadorLimpeza";
import { ocorrenciasLimpeza, ocorrenciasManutencao, textoAbertas } from "./OcorrenciasArea";

const hoje = new Date();
const dia = (d: number) => { const x = new Date(hoje); x.setDate(x.getDate() + d); return x.toISOString().slice(0, 10); };

const oc = (p: Partial<OcorrenciaResumo>): OcorrenciaResumo => ({
  id: "oc", numero: "OC-1", edificio_id: "e1", edificio_nome: "Castilho 39", organization_id: "o2", empresa: "BM24", espaco_id: "el", espaco_nome: "Caixa do elevador",
  equipamento_id: null, equipamento_nome: null, titulo: "Ocorrência", descricao: null, tipo: "corretiva", prioridade: "media", estado: "aberta", origem: "equipa",
  responsavel_pessoa_id: "pp1", responsavel_nome: "Rui Costa", criada_em: new Date(Date.now() - 3600e3).toISOString(), resolvida_em: null, sla_horas: 4,
  sla_limite: new Date(Date.now() + 3 * 3600e3).toISOString(), fora_contrato: false, orcamento_extra: null, estimativa: null, material_n: 0,
  pode_editar: true, pode_executar: true, pode_aprovar: false, reportado_por_nome: null, reportado_por_fracao: null, reportado_por_contacto: null,
  detetada_em: null, categoria: null, afeta_residentes: false, risco_seguranca: false, edificio_parado: false, acesso: null, acesso_notas: null, fotos_n: 0, ...p,
});

const eq = (p: Partial<Equipamento>): Equipamento => ({
  id: "q1", organization_id: "o2", empresa: "BM24", espaco_id: "el", espaco_nome: "Caixa do elevador", nome: "Elevador A", tipo: "elevador", marca: "Otis",
  ultima_revisao: dia(-30), proxima_revisao: dia(20), estado: "operacional", tecnico_pessoa_id: "t1", tecnico_nome: "Ana Lopes", visitas_ano: 12,
  subcontratado: false, custo_visita: 85, notas: null, pode_editar: true, ...p,
});

const insp = (p: Partial<Inspecao>): Inspecao => ({
  id: "i1", organization_id: "o2", empresa: "BM24", tipo: "Elevadores (IPO)", equipamento_id: "q1", equipamento_nome: "Elevador A", entidade_inspetora: "EIO",
  ultima: dia(-300), validade: dia(-2), tecnico_pessoa_id: null, tecnico_nome: null, notas: null, pode_editar: true, ...p,
});

const OCORRENCIAS: OcorrenciaResumo[] = [
  oc({ id: "a1", numero: "OC-11", titulo: "Elevador parado", equipamento_id: "q1", equipamento_nome: "Elevador A", prioridade: "alta" }),
  oc({ id: "a2", numero: "OC-12", titulo: "Ruído no elevador", equipamento_id: "q1", equipamento_nome: "Elevador A", prioridade: "baixa", estado: "em_curso" }),
  oc({ id: "a3", numero: "OC-13", titulo: "Fuga no WC", categoria: "canalizacao", espaco_nome: "Piso 2", fora_contrato: true, orcamento_extra: 120, responsavel_nome: null, responsavel_pessoa_id: null }),
  oc({ id: "a4", numero: "OC-14", titulo: "Hall sujo", categoria: "limpeza", empresa: "BMClean", espaco_nome: "Hall" }),
  oc({ id: "a5", numero: "OC-15", titulo: "Porta do bloco", categoria: "seguranca" }),
  oc({ id: "r1", numero: "OC-09", titulo: "Botoneira avariada", equipamento_id: "q1", equipamento_nome: "Elevador A", estado: "resolvida", resolvida_em: new Date(Date.now() - 86400e3).toISOString() }),
  oc({ id: "a6", numero: "OC-16", titulo: "Bomba a pingar", equipamento_id: "q2", equipamento_nome: "Bomba de água", prioridade: "media" }),
];

const ficha = (p: Partial<FichaEdificio> = {}): FichaEdificio => ({
  edificio: { id: "e1", nome: "Edifício Castilho 39" },
  empresas: [{ org_id: "o2", nome_curto: "BM24", papel: "manutencao" }],
  espacos: [],
  equipamentos: [eq({}), eq({ id: "q2", nome: "Bomba de água", tipo: "bomba_agua", espaco_nome: "Cave", proxima_revisao: dia(40), pode_editar: false }), eq({ id: "q3", nome: "Quadro elétrico", tipo: "quadro_eletrico", proxima_revisao: dia(60) })],
  inspecoes: [insp({}), insp({ id: "i2", tipo: "Extintores", equipamento_id: null, equipamento_nome: null, validade: dia(100) })],
  ocorrencias: OCORRENCIAS,
  ocorrencias_total: OCORRENCIAS.length,
  permissoes: { editar_manutencao: true, orgs_editar_manutencao: ["o2"], ver_custos: true },
  ...p,
} as unknown as FichaEdificio);

const comProvedores = (ui: ReactNode) => render(
  <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><MemoryRouter><div className="bmg-mod">{ui}</div></MemoryRouter></QueryClientProvider>,
);

// o formulário do equipamento (Checkbox do Radix) mede-se com ResizeObserver, que o jsdom não tem
class ResizeObserverFalso { observe() {} unobserve() {} disconnect() {} }
beforeEach(() => { estado.apagarEq.mockReset(); estado.limpeza = null; vi.stubGlobal("ResizeObserver", ResizeObserverFalso); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("regras das ocorrências por área", () => {
  it("manutenção = ligadas a equipamento + categorias técnicas, só por resolver; limpeza = categoria limpeza", () => {
    const f = ficha();
    expect(ocorrenciasManutencao(f).map((o) => o.id)).toEqual(["a1", "a3", "a6", "a2"]);
    expect(ocorrenciasLimpeza(f).map((o) => o.id)).toEqual(["a4"]);
  });
  it("o texto do distintivo: número de abertas e a prioridade mais alta", () => {
    expect(textoAbertas([oc({ prioridade: "alta" })])).toBe("1 aberta · alta");
    expect(textoAbertas([oc({ prioridade: "baixa" }), oc({ prioridade: "media" })])).toBe("2 abertas · média");
    expect(textoAbertas([oc({ estado: "resolvida" })])).toBe("");
  });
});

describe("Separador Manutenção: ocorrências", () => {
  it("distintivo no cartão: várias abertas abrem a ficha do equipamento; uma abre a ocorrência", () => {
    const abrir = vi.fn();
    comProvedores(<SeparadorManutencao ficha={ficha()} verCustos aoAbrirOcorrencia={abrir} />);
    const grelha = screen.getByRole("list", { name: "Saúde dos equipamentos" });
    const distintivos = within(grelha).getAllByTestId("bmg-eq-ocorrencias");
    expect(distintivos.map((d) => d.textContent)).toEqual(["2 abertas · alta", "1 aberta · média"]);
    // o quadro elétrico não tem ocorrências: sem distintivo
    expect(within(grelha).getAllByRole("listitem")).toHaveLength(3);
    fireEvent.click(distintivos[1]!);
    expect(abrir).toHaveBeenCalledWith("a6");
    fireEvent.click(distintivos[0]!);
    expect(abrir).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("bmg-ficha-equipamento")).toBeTruthy();
  });

  it("secção «Ocorrências de manutenção» com as colunas e a abrir o detalhe", () => {
    const abrir = vi.fn();
    comProvedores(<SeparadorManutencao ficha={ficha()} verCustos aoAbrirOcorrencia={abrir} />);
    const sec = screen.getByRole("region", { name: "Ocorrências de manutenção" });
    const linhas = within(sec).getAllByTestId("bmg-linha-oc-area");
    expect(linhas).toHaveLength(4);
    expect(within(sec).queryByText("Hall sujo")).toBeNull();
    expect(within(sec).queryByText("Porta do bloco")).toBeNull();
    const fuga = linhas.find((l) => l.textContent?.includes("Fuga no WC"))!;
    expect(fuga.textContent).toContain("OC-13");
    expect(fuga.textContent).toContain("Sim · 120,00");
    expect(fuga.textContent).toContain("Por atribuir");
    expect(fuga.textContent).toMatch(/Faltam/);
    fireEvent.click(fuga);
    expect(abrir).toHaveBeenLastCalledWith("a3");
    fireEvent.click(within(sec).getByRole("button", { name: "Abrir ocorrência OC-11 Elevador parado" }));
    expect(abrir).toHaveBeenLastCalledWith("a1");
  });

  it("sem ocorrências abertas de manutenção: o estado vazio", () => {
    comProvedores(<SeparadorManutencao ficha={ficha({ ocorrencias: [OCORRENCIAS[3]!, OCORRENCIAS[5]!] })} verCustos aoAbrirOcorrencia={vi.fn()} />);
    expect(screen.getByText("Sem ocorrências abertas de manutenção.")).toBeTruthy();
    expect(screen.queryByTestId("bmg-eq-ocorrencias")).toBeNull();
  });

  it("sem aoAbrirOcorrencia (sem acesso): nem secção nem distintivos", () => {
    comProvedores(<SeparadorManutencao ficha={ficha()} verCustos />);
    expect(screen.queryByRole("region", { name: "Ocorrências de manutenção" })).toBeNull();
    expect(screen.queryByTestId("bmg-eq-ocorrencias")).toBeNull();
  });
});

describe("Ficha do equipamento", () => {
  it("clicar na linha abre a ficha: dados, revisões, ocorrências abertas e anteriores, inspeções, técnico e custo", () => {
    const abrir = vi.fn();
    comProvedores(<SeparadorManutencao ficha={ficha()} verCustos aoAbrirOcorrencia={abrir} />);
    const linha = screen.getAllByTestId("bmg-linha-equipamento").find((l) => l.textContent?.includes("Elevador A"))!;
    fireEvent.click(within(linha).getAllByRole("cell")[1]!);
    const painel = screen.getByTestId("bmg-ficha-equipamento");
    expect(within(painel).getByText("Ana Lopes")).toBeTruthy();
    expect(within(painel).getByText(/85,00/)).toBeTruthy();
    expect(within(painel).getByText("Otis")).toBeTruthy();
    const ab = within(painel).getByTestId("bmg-eq-oc-abertas");
    expect(within(ab).getAllByRole("listitem")).toHaveLength(2);
    expect(within(within(painel).getByTestId("bmg-eq-oc-anteriores")).getByText("Botoneira avariada")).toBeTruthy();
    const ins = within(painel).getByTestId("bmg-eq-inspecoes");
    expect(within(ins).getByText("Elevadores (IPO)")).toBeTruthy();
    expect(within(ins).queryByText("Extintores")).toBeNull();
    expect(within(ins).getByText("Fora de prazo")).toBeTruthy();
    fireEvent.click(within(painel).getByRole("button", { name: "Abrir ocorrência OC-09 Botoneira avariada" }));
    expect(abrir).toHaveBeenCalledWith("r1");
    expect(screen.queryByTestId("bmg-ficha-equipamento")).toBeNull();
  });

  it("o cartão abre a ficha (também só leitura); sem custos não se mostra o custo/visita; «Alterar» só a quem altera", () => {
    comProvedores(<SeparadorManutencao ficha={ficha()} verCustos={false} aoAbrirOcorrencia={vi.fn()} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Ver a ficha de Bomba de água" })[0]!);
    const painel = screen.getByTestId("bmg-ficha-equipamento");
    expect(within(painel).queryByText("Custo/visita")).toBeNull();
    expect(within(painel).queryByRole("button", { name: "Alterar" })).toBeNull();
    expect(within(painel).getByText("Sem inspeções ligadas a este equipamento.")).toBeTruthy();
  });

  it("«Alterar» na ficha abre o formulário do equipamento", () => {
    comProvedores(<SeparadorManutencao ficha={ficha()} verCustos aoAbrirOcorrencia={vi.fn()} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Ver a ficha de Quadro elétrico" })[0]!);
    fireEvent.click(within(screen.getByTestId("bmg-ficha-equipamento")).getByRole("button", { name: "Alterar" }));
    expect(screen.getByRole("heading", { name: "Alterar equipamento" })).toBeTruthy();
  });

  it("os ícones de alterar e apagar mantêm a ação e não abrem a ficha", () => {
    comProvedores(<SeparadorManutencao ficha={ficha()} verCustos aoAbrirOcorrencia={vi.fn()} />);
    const linha = screen.getAllByTestId("bmg-linha-equipamento").find((l) => l.textContent?.includes("Elevador A"))!;
    fireEvent.click(within(linha).getByRole("button", { name: "Alterar Elevador A" }));
    expect(screen.queryByTestId("bmg-ficha-equipamento")).toBeNull();
    expect(screen.getByRole("heading", { name: "Alterar equipamento" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    fireEvent.click(within(linha).getByRole("button", { name: "Apagar Elevador A" }));
    expect(screen.queryByTestId("bmg-ficha-equipamento")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Apagar" }));
    expect(estado.apagarEq).toHaveBeenCalledWith("q1");
  });
});

describe("Separador Limpeza: ocorrências de limpeza", () => {
  const leitura = (): LeituraLimpeza => ({
    edificio_id: "e1", hoje: dia(0), ver: true, resumo: { total: 0, atraso: 0, hoje: 0, em_dia: 0, feitas_hoje: 0 },
    faixa: { atraso: 0, dias: [] }, tarefas: [], registos_recentes: [], empresas_limpeza: [{ org_id: "o3", nome_curto: "BMClean" }] as LeituraLimpeza["empresas_limpeza"],
    permissoes: { editar: false, registar: false, orgs_editar: [], orgs_registar: [] },
  });

  it("mostra só as de categoria limpeza e abre o detalhe", () => {
    estado.limpeza = leitura();
    const abrir = vi.fn();
    comProvedores(<SeparadorLimpeza ficha={ficha()} aoAbrirOcorrencia={abrir} />);
    const sec = screen.getByRole("region", { name: "Ocorrências de limpeza" });
    const linhas = within(sec).getAllByTestId("bmg-linha-oc-area");
    expect(linhas).toHaveLength(1);
    expect(linhas[0]!.textContent).toContain("Hall sujo");
    fireEvent.click(linhas[0]!);
    expect(abrir).toHaveBeenCalledWith("a4");
  });

  it("sem ocorrências de limpeza: o estado vazio", () => {
    estado.limpeza = leitura();
    comProvedores(<SeparadorLimpeza ficha={ficha({ ocorrencias: [OCORRENCIAS[0]!] })} aoAbrirOcorrencia={vi.fn()} />);
    expect(screen.getByText("Sem ocorrências abertas de limpeza.")).toBeTruthy();
  });
});
