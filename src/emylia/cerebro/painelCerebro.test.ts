// 10/12: o painel do Cérebro (sem o grafo): os números, os filtros e as propostas parecidas juntas.
import { describe, expect, it } from "vitest";
import type { ObraCerebro } from "./grafoConhecimento";
import { agruparPropostas, feitosDaVista, indicadores, obrasDaVista, oQuePede, tipoDaProposta } from "./painelCerebro";

const degraus = { plano: 2, equipa: 2, materiais: 1, cliente: 1, margem: 1, aprendizagem: 0 } as const;
const obra = (numero: number, nome: string, propostas: ObraCerebro["propostas"], feitos: ObraCerebro["feitos"] = []): ObraCerebro =>
  ({ numero, nome, estado: "em curso", fim: "qui, 24 dez", propostas, feitos, degraus: { ...degraus } });

const OBRAS: ObraCerebro[] = [
  obra(1017, "Tiago Cunha", [
    { agente: "equipa", modo: "ver", titulo: "Preparação da obra não tem técnico" },
    { agente: "equipa", modo: "ver", titulo: "MO Modelo 1 · canalização não tem técnico" },
    { agente: "plano", modo: "pede", titulo: "Canalização está atrasada 1 dia útil" },
  ]),
  obra(1048, "Tiago Bandarra", [
    { agente: "plano", modo: "pede", titulo: "3 dias sem ninguém" },
    { agente: "materiais", modo: "pede", titulo: "Azulejo: a entrega chega depois do início" },
    { agente: "equipa", modo: "prazo", titulo: "Passar a pintura ao Luís" },
  ], [{ agente: "equipa", texto: "Avisou os técnicos", quando: "2026-12-10T09:12:00Z", auto: true }]),
  obra(1050, "Ana Lopes", []),
  obra(1060, "Rui Sá", [{ agente: "equipa", modo: "prazo", titulo: "Passar o reboco ao Rui" }],
    [{ agente: "plano", texto: "Fechou um buraco", quando: "2026-12-10T11:00:00Z", auto: true }]),
];

describe("os números do Cérebro", () => {
  it("contam decisões, propostas, as que se aplicam às 18h, o feito hoje e as obras", () => {
    expect(indicadores(OBRAS)).toEqual({ pede: 3, todas: 7, prazo: 2, feitas: 2, obrasComDecisao: 2, obrasComPropostas: 3 });
  });
  it("sem obras, tudo a zero", () => {
    expect(indicadores([])).toEqual({ pede: 0, todas: 0, prazo: 0, feitas: 0, obrasComDecisao: 0, obrasComPropostas: 0 });
  });
});

describe("as propostas parecidas juntam-se", () => {
  it("pelo tipo, sem os números nem o nome da tarefa", () => {
    expect(tipoDaProposta("MO Modelo 1 · canalização não tem técnico")).toBe("Tarefas sem técnico");
    expect(tipoDaProposta("MO Modelo 2 - Casa de Banho: Remoção de Banheira · montagem de louças e móveis não tem téc…")).toBe("Tarefas sem técnico");
    expect(tipoDaProposta("Canalização está atrasada 2 dias úteis")).toBe("Tarefas atrasadas");
    expect(tipoDaProposta("Pintura já leva mais 3 h do que o previsto")).toBe("Horas a mais nas tarefas");
    expect(tipoDaProposta("Uma coisa nova")).toBe("Uma coisa nova");
  });
  it("as que pedem decisão vêm primeiro, depois as maiores", () => {
    const g = agruparPropostas(OBRAS.flatMap((o) => o.propostas));
    expect(g[0].modo).toBe("pede");
    const sem = g.find((x) => x.tipo === "Tarefas sem técnico")!;
    expect(sem.propostas).toHaveLength(2);
    expect(g.indexOf(sem)).toBeGreaterThan(g.findIndex((x) => x.modo === "prazo"));
  });
  it("o que cada agente mais pede, com quantas pedem decisão", () => {
    expect(oQuePede(OBRAS, "plano")).toEqual([
      { tipo: "Dias sem ninguém na obra", n: 1, pede: 1 },
      { tipo: "Tarefas atrasadas", n: 1, pede: 1 },
    ]);
    expect(oQuePede(OBRAS, "cliente")).toEqual([]);
  });
});

describe("a lista das obras", () => {
  it("decisões: só as obras com decisões, a que tem mais primeiro", () => {
    const L = obrasDaVista(OBRAS, { vista: "pede", agente: null, texto: "" });
    expect(L.map((x) => [x.obra.numero, x.pede])).toEqual([[1048, 2], [1017, 1]]);
  });
  it("às 18h: só as que o agente aplica sozinho se ninguém recusar", () => {
    expect(obrasDaVista(OBRAS, { vista: "prazo", agente: null, texto: "" }).map((x) => x.obra.numero)).toEqual([1048, 1060]);
  });
  it("todas: as decisões primeiro; uma obra sem propostas não entra", () => {
    expect(obrasDaVista(OBRAS, { vista: "todas", agente: null, texto: "" }).map((x) => x.obra.numero)).toEqual([1048, 1017, 1060]);
  });
  it("filtra pelo agente e pelo nome ou número, sem acentos", () => {
    expect(obrasDaVista(OBRAS, { vista: "todas", agente: "materiais", texto: "" }).map((x) => x.obra.numero)).toEqual([1048]);
    expect(obrasDaVista(OBRAS, { vista: "todas", agente: null, texto: "sá" }).map((x) => x.obra.numero)).toEqual([1060]);
    expect(obrasDaVista(OBRAS, { vista: "todas", agente: null, texto: "1017" }).map((x) => x.obra.numero)).toEqual([1017]);
  });
  it("o feito hoje, do mais recente para o mais antigo, e por agente", () => {
    expect(feitosDaVista(OBRAS, null).map((x) => x.obra.numero)).toEqual([1060, 1048]);
    expect(feitosDaVista(OBRAS, "equipa").map((x) => x.texto)).toEqual(["Avisou os técnicos"]);
  });
});
