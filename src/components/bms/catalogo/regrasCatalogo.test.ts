import { describe, expect, it } from "vitest";
import { SERVICOS, USOS_ESPACO } from "@/lib/bms/tipos";
import { TAXAS_DA_CASA } from "../gestao/mapaOrcamento";
import { EQUIPAMENTOS_COMUNS, POSTOS_COMUNS } from "../percurso/regrasLevantamento";
import type { Produto } from "../produtos/regrasProdutos";
import { O_QUE_INCLUI } from "./oQueInclui";
import { PERGUNTA_DA_LEAD, erroPrecos, formPrecos, fornecedoresDoServico, gruposDeAtivos, gruposDeConsumiveis, leadsDoServico, pessoasDoCatalogo, precosDoCatalogo, tabelaDePrecos, type AtivoCatalogo } from "./regrasCatalogo";

const P = { taxas: { limpeza: 10, manutencao: 15, concierge: 12 }, ritmo: 200, margem: 30 };
const a = (id: string, x: Partial<AtivoCatalogo> = {}): AtivoCatalogo => ({ id, edificio_id: "b1", tipo: "equipamento", nome: `Extintor ${id}`, categoria: "Incêndio", estado: "ok", area_m2: null, ...x });

describe("os serviços são os da ficha da lead", () => {
  it("cada um mostra a lista que se preenche no levantamento, sem cópia", () => {
    expect(PERGUNTA_DA_LEAD.limpeza.itens).toBe(USOS_ESPACO); expect(PERGUNTA_DA_LEAD.manutencao.itens).toBe(EQUIPAMENTOS_COMUNS); expect(PERGUNTA_DA_LEAD.concierge.itens).toBe(POSTOS_COMUNS);
  });
  it("contam-se as leads abertas de cada serviço", () => {
    const l = [{ servicos: ["limpeza", "manutencao"] as const, fase: "lead" }, { servicos: ["limpeza"] as const, fase: "perdido" }, { servicos: ["limpeza"] as const, fase: "em_servico" }];
    expect(leadsDoServico(l, "limpeza")).toBe(1); expect(leadsDoServico(l, "manutencao")).toBe(1); expect(leadsDoServico(l, "concierge")).toBe(0);
  });
});

describe("os preços", () => {
  it("onde falta o custo por hora entra o da casa, e diz-se qual", () => {
    const r = precosDoCatalogo({ taxas: { limpeza: 11 }, ritmo: 250, margem: 30 }, { limpeza: 11 });
    expect(r.precos.taxas).toEqual({ ...TAXAS_DA_CASA, limpeza: 11 }); expect(r.porConfirmar).toEqual(["manutencao", "concierge"]);
    expect(precosDoCatalogo(P, P.taxas).porConfirmar).toEqual([]);
  });
  it("a média das fichas abaixo do método da casa avisa; um valor gravado pela casa não", () => {
    const p = { taxas: { limpeza: 7.16, manutencao: 16.82 }, ritmo: 250, margem: 30 };
    expect(precosDoCatalogo(p).abaixo).toEqual(["limpeza"]); expect(precosDoCatalogo(p, { limpeza: 7.16 }).abaixo).toEqual([]);
  });
  it("a tabela de cada serviço sai das contas do orçamento, sempre acima do custo", () => {
    for (const { id } of SERVICOS) { const t = tabelaDePrecos(id, P); expect(t.length).toBeGreaterThan(2); for (const l of t) { expect(l.custo).toBeGreaterThan(0); expect(l.preco).toBeGreaterThan(l.custo); } }
    // 100 m² a 200 m² por hora é meia hora: 5 vezes por semana custa 5 vezes mais do que uma
    const [uteis, , semana] = tabelaDePrecos("limpeza", P); expect(uteis!.custo / semana!.custo).toBeCloseTo(5, 1);
    expect(tabelaDePrecos("manutencao", P).map((l) => l.nome)).toEqual([...EQUIPAMENTOS_COMUNS]);
  });
  it("não se gravam preços por metade", () => {
    const f = formPrecos({ ...P, taxas: { limpeza: 10 } }); expect(erroPrecos(f)).toMatch(/hora de manutenção/i);
    expect(erroPrecos({ ...formPrecos(P), ritmo: null })).toMatch(/metros/); expect(erroPrecos(formPrecos(P))).toBeNull();
  });
});

describe("o que há, com quê e com quem", () => {
  it("os equipamentos juntam-se por categoria, com os edifícios e os nomes sem número; «Outro» fica no fim", () => {
    const g = gruposDeAtivos([a("1"), a("2", { edificio_id: "b2", estado: "avariado" }), a("3", { categoria: null, nome: "Coisa" }), a("4", { categoria: "Outro", nome: "Coisa 2" }), a("5", { categoria: "Outro" }), a("6", { tipo: "espaco" })], "equipamento");
    expect(g.map((x) => [x.nome, x.n, x.edificios, x.comProblema])).toEqual([["Incêndio", 2, 2, 1], ["Outro", 3, 1, 0]]); expect(g[0]!.exemplos).toEqual(["Extintor"]);
  });
  it("cada serviço traz só os consumíveis que gasta", () => {
    const p = (id: string, categoria: string, x = {}) => ({ id, nome: id, categoria, quantidade: 10, minimo: null, custo: 2, contado_em: "2026-12-01", ...x }) as unknown as Produto;
    const l = [p("a", "higiene"), p("b", "ferramentas"), p("c", "protecao")];
    expect(gruposDeConsumiveis(l, "limpeza").map((g) => g.id).sort()).toEqual(["higiene", "protecao"]); expect(gruposDeConsumiveis(l, "manutencao").map((g) => g.id).sort()).toEqual(["ferramentas", "protecao"]); expect(gruposDeConsumiveis(l)).toHaveLength(3);
  });
  it("os fornecedores entram pela área ou por terem alguém aceite; os de 1.ª escolha vêm primeiro", () => {
    const f = (id: string, areas: string[], primeira_escolha: string[] = []) => ({ id, nome: id, areas, primeira_escolha });
    const l = [f("Alfa", ["avac"]), f("Beta", ["eletricidade"], ["eletricidade"]), f("Gama", ["limpeza"]), f("Zeta", ["outro"])];
    expect(fornecedoresDoServico(l, "manutencao", new Set(["Zeta"])).map((x) => x.id)).toEqual(["Beta", "Alfa", "Zeta"]);
  });
  it("um técnico de fora com ficha conta uma vez só; quem ainda não foi aprovado não conta", () => {
    const casa = [{ pessoa_id: "p1", nome: "Um", empresa_id: "e", empresa_nome: "BM24 Beta", cargo: "AVAC", subcontratado: false }, { pessoa_id: "p2", nome: "Dois", empresa_id: "e", empresa_nome: "BM24 Beta", cargo: null, subcontratado: true }, { pessoa_id: "p3", nome: "Sem serviço", empresa_id: "x", empresa_nome: "X", cargo: null, subcontratado: false }];
    const fora = [{ id: "t2", pessoa_id: "p2", nome: "Dois", servico: "manutencao" as const, oficios: ["AVAC"], estado: "aprovado", fornecedor: "Clima" }, { id: "t4", pessoa_id: null, nome: "Quatro", servico: "limpeza" as const, oficios: [], estado: "proposto", fornecedor: "Clima" }];
    expect(pessoasDoCatalogo(casa, new Map([["e", "manutencao" as const]]), fora).map((p) => [p.nome, p.de, p.fora])).toEqual([["Dois", "Clima", true], ["Um", "BM24", false]]);
  });
});

describe("o que se faz em cada serviço", () => {
  it("os serviços de portaria e de limpeza dizem as tarefas, sem repetir nomes", () => {
    for (const s of ["concierge", "limpeza"] as const) { const l = O_QUE_INCLUI[s].map((x) => x.nome); expect(l.length).toBeGreaterThan(5); expect(new Set(l).size).toBe(l.length); expect(O_QUE_INCLUI[s].every((x) => x.quando)).toBe(true); }
  });
});
