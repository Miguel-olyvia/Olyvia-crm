// BMG-Services (fase 1): a tabela das ocorrências (visual do protótipo) e o estado em linha: o seletor mostra só as passagens
// permitidas (o técnico avança, o responsável também recua, a corretiva sem estimativa aprovada não arranca) e chama a mesma
// escrita da ficha (useMudarEstadoOcorrencia).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { EstimativaResumo, OcorrenciaResumo } from "@/hooks/bmg/tipos";
import { ListaOcorrencias } from "./ListaOcorrencias";
import { passagensPermitidas } from "./regras";

const mutate = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/hooks/bmg/useOcorrencias", () => ({ useMudarEstadoOcorrencia: () => ({ mutate, isPending: false }) }));

const est = (estado: EstimativaResumo["estado"]): EstimativaResumo => ({ id: "e1", versao: 1, valor: 120, estado, enviada_em: null, decidida_em: null });
const oc = (p: Partial<OcorrenciaResumo> = {}): OcorrenciaResumo => ({
  id: "o1", numero: "OC-0001", edificio_id: "b1", edificio_nome: "Edifício Alfa", organization_id: "org1", empresa: "BM24",
  espaco_id: "s1", espaco_nome: "Garagem -1", equipamento_id: null, equipamento_nome: null, titulo: "Fuga de água", descricao: null,
  tipo: "pedido", prioridade: "alta", estado: "aberta", origem: "concierge", responsavel_pessoa_id: "p1", responsavel_nome: "Ana Marta Silva",
  criada_em: "2026-12-15T09:00:00Z", resolvida_em: null, sla_horas: 4, sla_limite: "2026-12-15T13:00:00Z", fora_contrato: false,
  orcamento_extra: null, estimativa: null, material_n: 0, pode_editar: true, pode_executar: true, pode_aprovar: false,
  reportado_por_nome: null, reportado_por_fracao: null, reportado_por_contacto: null, detetada_em: null, categoria: null,
  afeta_residentes: false, risco_seguranca: false, edificio_parado: false, acesso: null, acesso_notas: null, fotos_n: 0, ...p,
});

const desenhar = (itens: OcorrenciaResumo[], aoAbrir = vi.fn(), comEdificio = true) =>
  render(<MemoryRouter><ListaOcorrencias itens={itens} aoAbrir={aoAbrir} comEdificio={comEdificio} estadoEmLinha /></MemoryRouter>);
const opcoes = (s: HTMLElement) => within(s).getAllByRole("option").map((o) => o.textContent);

beforeEach(() => mutate.mockReset());
afterEach(cleanup);

describe("ListaOcorrencias (página)", () => {
  it("desenha as colunas do protótipo: ocorrência, edifício, empresa, prioridade, estado, SLA, responsável, origem, abrir", () => {
    const aoAbrir = vi.fn();
    desenhar([oc()], aoAbrir);
    const cab = screen.getAllByRole("columnheader").map((c) => c.textContent);
    expect(cab).toEqual(["Ocorrência", "Edifício", "Empresa", "Prioridade", "Estado", "SLA", "Responsável", "Origem", "Abrir"]);
    const linha = screen.getByTestId("bmg-linha-ocorrencia");
    expect(within(linha).getByText("Fuga de água")).toBeTruthy();
    expect(within(linha).getByText(/^Garagem -1 · /)).toBeTruthy();
    expect(within(linha).getByRole("link", { name: "Edifício Alfa" }).getAttribute("href")).toBe("/edificios/b1");
    expect(within(linha).getByText("BM24")).toBeTruthy();
    expect(within(linha).getByText("Alta")).toBeTruthy();
    expect(within(linha).getByText(/SLA ultrapassado|Faltam/)).toBeTruthy();
    expect(within(linha).getByText("AS")).toBeTruthy(); // avatar com as iniciais
    expect(within(linha).getByText("Ana Marta Silva")).toBeTruthy();
    expect(within(linha).getByText("Concierge")).toBeTruthy();
    fireEvent.click(within(linha).getByRole("button", { name: /Abrir ocorrência OC-0001 Fuga de água/ }));
    expect(aoAbrir).toHaveBeenCalledWith("o1");
  });

  it("o separador do edifício tem as suas colunas (sem edifício nem origem)", () => {
    desenhar([oc({ material_n: 3 })], vi.fn(), false);
    const cab = screen.getAllByRole("columnheader").map((c) => c.textContent);
    expect(cab).toEqual(["Título", "Espaço", "Empresa", "Prioridade", "Estado", "SLA", "Registada", "Responsável", "Material", "Abrir"]);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("vazio: estado ilustrado", () => {
    desenhar([]);
    expect(screen.getByText("Sem ocorrências")).toBeTruthy();
  });
});

describe("estado em linha", () => {
  it("responsável: avança e recua; muda pela mesma escrita sem abrir a linha", () => {
    const aoAbrir = vi.fn();
    desenhar([oc({ estado: "em_curso" })], aoAbrir);
    const s = screen.getByRole("combobox", { name: "Estado da ocorrência Fuga de água" });
    expect(opcoes(s)).toEqual(["Em curso", "Aberta", "Resolvida"]);
    fireEvent.change(s, { target: { value: "resolvida" } });
    expect(mutate).toHaveBeenCalledWith({ id: "o1", estado: "resolvida" });
    fireEvent.click(s);
    expect(aoAbrir).not.toHaveBeenCalled();
  });

  it("técnico (só executar): só avança, não recua", () => {
    desenhar([oc({ estado: "em_curso", pode_editar: false, pode_executar: true })]);
    expect(opcoes(screen.getByRole("combobox"))).toEqual(["Em curso", "Resolvida"]);
  });

  it("técnico com a ocorrência resolvida: sem seletor (só o responsável reabre)", () => {
    desenhar([oc({ estado: "resolvida", pode_editar: false, pode_executar: true })]);
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.getByText("Resolvida")).toBeTruthy();
  });

  it("corretiva sem estimativa aprovada: não deixa saltar a aprovação", () => {
    desenhar([oc({ tipo: "corretiva", estimativa: est("enviada") })]);
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.getByText("Aberta").closest("[title]")?.getAttribute("title")).toMatch(/aguarda aprovação/);
  });

  it("corretiva com estimativa aprovada: arranca", () => {
    desenhar([oc({ tipo: "corretiva", estimativa: est("aprovada") })]);
    expect(opcoes(screen.getByRole("combobox"))).toEqual(["Aberta", "Em curso", "Resolvida"]);
  });

  it("outra empresa: só leitura, sem seletor", () => {
    desenhar([oc({ pode_editar: false, pode_executar: false })]);
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.getByText("só leitura")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Ver ocorrência/ })).toBeTruthy();
  });

  it("passagensPermitidas segue podeMudarPara", () => {
    expect(passagensPermitidas(oc({ estado: "resolvida" }))).toEqual(["aberta", "em_curso"]);
    expect(passagensPermitidas(oc({ estado: "aberta", pode_editar: false }))).toEqual(["em_curso", "resolvida"]);
    expect(passagensPermitidas(oc({ tipo: "corretiva" }))).toEqual([]);
  });
});
