import { describe, expect, it } from "vitest";
import { contaRepartida, contaUmaVez } from "./comoConta";
import type { AvulsoCusto } from "./custoMes";
import {
  composicaoDoCusto, custoDaPessoaNoMes, filtrarLinhas, montarLinhaCusto, ordenarLinhas, SEM_FILTRO, totaisDaOrganizacao,
  type ContextoCusto, type PessoaParaCusto,
} from "./custoOrganizacao";
import type { EquipamentoPessoa } from "./equipamentos";

const pessoa = (parcial: Partial<PessoaParaCusto> = {}): PessoaParaCusto => ({
  pessoaId: "p1", nome: "Inês Cardoso", cargo: "Gerente", centroId: "loc-porto", centro: "Loja Porto", filialId: "fil-porto", filial: "Porto",
  tipoContrato: "sem_termo", retribuicaoMes: 1200, horasSemanais: 40, seguroPct: 1.5, ...parcial,
});

const km: AvulsoCusto = {
  id: "a1", pessoaId: "p1", tipo: "pontual", data: "2026-09-09", conta: contaUmaVez(), descricao: "Visita", quantidade: 120,
  valorUnitario: 0.4, valor: 48, autor: "RH", criadoEm: "2026-09-09T10:00:00Z", anulado: null,
};
const ajuda: AvulsoCusto = { ...km, id: "a2", quantidade: 1, valorUnitario: 52, valor: 52 };
const portatil: EquipamentoPessoa = {
  id: "e1", pessoaId: "p1", tipo: "portatil", descricao: "Portátil", valor: 900, entrega: "2026-01-15", conta: contaRepartida(), estado: "atribuido",
  devolucao: null, estadoDevolucao: null, autor: "RH",
};

const contexto = (parcial: Partial<ContextoCusto> = {}): ContextoCusto => ({
  mes: "2026-09", avulsos: [km, ajuda], equipamentos: [portatil], excecoes: {}, ...parcial,
});

describe("o custo de uma pessoa num mês", () => {
  it("separa a TSU e o seguro do cargo sem perder um cêntimo: TSU 332,50 (sobre 1 200 + provisao 200, os avulsos ficam fora) + seguro 18 (1,5 % de 1 200) = 350,50", () => {
    const r = custoDaPessoaNoMes(pessoa(), contexto());
    expect(r.encargos).toBe(350.5);
    expect(r.seguro).toBe(18);
    expect(r.encargosTaxa).toBe(332.5);
    expect(r.provisao).toBe(200);
    expect(r.encargosTaxa + r.seguro).toBe(r.encargos);
  });

  it("o total é retribuição + avulsos + provisão + TSU + seguro + equipamentos (1200 + 100 + 200 + 332,50 + 18 + 25 = 1875,50)", () => {
    const r = custoDaPessoaNoMes(pessoa(), contexto());
    expect(r.avulsos).toBe(100);
    expect(r.outrosCustos).toBe(25);
    expect(r.nEquipamentos).toBe(1);
    expect(r.total).toBe(1875.5);
  });

  it("só conta o que é da pessoa: avulsos e equipamentos de outra pessoa ficam de fora", () => {
    const r = custoDaPessoaNoMes(pessoa(), contexto({ avulsos: [{ ...km, pessoaId: "p2" }], equipamentos: [{ ...portatil, pessoaId: "p2" }] }));
    expect(r).toMatchObject({ avulsos: 0, outrosCustos: 0, nEquipamentos: 0, total: 1750.5 });
  });

  it("a exceção de taxa da pessoa muda os encargos", () => {
    const r = custoDaPessoaNoMes(pessoa(), contexto({ excecoes: { p1: 10 } }));
    expect(r.encargosTaxa).toBe(140);
  });

  it("cargo sem seguro: sem seguro e o custo so leva a TSU", () => {
    const r = custoDaPessoaNoMes(pessoa({ seguroPct: null }), contexto({ avulsos: [], equipamentos: [] }));
    expect(r).toMatchObject({ seguro: 0, encargosTaxa: 332.5, total: 1732.5 });
  });

  it("cargo com 5 %: o seguro e 5 % do salario base, mesmo com avulsos na retribuicao", () => {
    const r = custoDaPessoaNoMes(pessoa({ seguroPct: 5 }), contexto());
    expect(r.seguro).toBe(60);
  });

  it("mês fechado sem valores gravados não leva horas feitas de exemplo; com horas gravadas usa-as", () => {
    const sem = custoDaPessoaNoMes(pessoa({ semValoresGravados: true, retribuicaoMes: null }), contexto({ horasRealizadas: new Map() }));
    expect(sem.horasFeitas).toBe(0);
    const com = custoDaPessoaNoMes(pessoa(), contexto({ horasRealizadas: new Map([["p1", 150]]) }));
    expect(com.horasFeitas).toBe(150);
  });

  it("sem retribuição o custo fica sem valor, mas o equipamento e os avulsos continuam a ser vistos", () => {
    const linha = montarLinhaCusto(pessoa({ retribuicaoMes: null }), contexto());
    expect(linha).toMatchObject({ retribuicao: null, total: null, porHora: null, avulsosMes: 100, equipamentosMes: 25, composicao: [] });
  });
});

describe("a linha e a composição", () => {
  it("o custo por hora é o total a dividir pelas horas previstas do mês", () => {
    const linha = montarLinhaCusto(pessoa(), contexto());
    // Setembro de 2026 tem 22 dias úteis: 22 x 40 / 5 = 176 h; 1875,50 / 176 = 10,66.
    expect(linha.porHora).toBe(10.66);
  });

  it("a composição tem uma percentagem por parte e fecha em 100 (com a tolerância de uma casa)", () => {
    const partes = montarLinhaCusto(pessoa(), contexto()).composicao;
    expect(partes.map((p) => p.chave)).toEqual(["retribuicao", "avulsos", "provisao", "encargos", "seguro", "equipamentos"]);
    expect(partes[0]).toMatchObject({ valor: 1200, pct: 64 });
    expect(Math.abs(partes.reduce((s, p) => s + p.pct, 0) - 100)).toBeLessThan(0.5);
  });

  it("sem custo para repartir não há composição", () => {
    expect(composicaoDoCusto({ retribuicao: 0, avulsos: 0, encargos: 0, seguro: 0, equipamentos: 0 }, 0)).toEqual([]);
    expect(composicaoDoCusto({ retribuicao: 0, avulsos: 0, encargos: 0, seguro: 0, equipamentos: 0 }, null)).toEqual([]);
  });
});

describe("os totais da organização", () => {
  const linhas = () => [
    montarLinhaCusto(pessoa(), contexto()),
    montarLinhaCusto(pessoa({ pessoaId: "p2", nome: "Rui Amaral", retribuicaoMes: 2000, centroId: "loc-lisboa", filialId: "fil-lisboa", tipoContrato: "termo_certo" }), contexto()),
    montarLinhaCusto(pessoa({ pessoaId: "p3", nome: "Ana Sem Salário", retribuicaoMes: null }), contexto()),
  ];

  it("somam as colunas e batem: retribuição + encargos + seguro + avulsos + equipamentos = custo total", () => {
    const t = totaisDaOrganizacao(linhas());
    expect(t.pessoas).toBe(3);
    expect(t.retribuicao).toBe(3200);
    expect(t.semValor).toBe(1);
    // 1875,50 (Inês) + 2917,50 (Rui: 2000 + 333,33 de provisão + 554,17 de TSU + 30 de seguro); quem não tem retribuição não soma.
    expect(t.total).toBe(4793);
    expect(t.provisao).toBe(533.33);
  });

  it("a soma das partes é o total (sem contar quem não tem retribuição)", () => {
    const t = totaisDaOrganizacao(linhas().slice(0, 2));
    expect(Math.round((t.retribuicao + t.encargos + t.seguro + t.avulsos + t.provisao + t.equipamentos) * 100)).toBe(Math.round(t.total * 100));
  });
});

describe("ordenar e filtrar", () => {
  const todas = () => [
    montarLinhaCusto(pessoa({ pessoaId: "p1", nome: "Inês Cardoso" }), contexto({ avulsos: [], equipamentos: [] })),
    montarLinhaCusto(pessoa({ pessoaId: "p2", nome: "Rui Amaral", retribuicaoMes: 2000, centroId: "loc-lisboa", centro: "Loja Lisboa", filialId: "fil-lisboa", tipoContrato: "termo_certo" }), contexto({ avulsos: [], equipamentos: [] })),
    montarLinhaCusto(pessoa({ pessoaId: "p3", nome: "André Silva", retribuicaoMes: null, centroId: null, centro: null }), contexto({ avulsos: [], equipamentos: [] })),
  ];

  it("ordena por custo total a descer com os vazios sempre no fim, e por nome com acentos", () => {
    expect(ordenarLinhas(todas(), "total", "desc").map((l) => l.nome)).toEqual(["Rui Amaral", "Inês Cardoso", "André Silva"]);
    expect(ordenarLinhas(todas(), "total", "asc").map((l) => l.nome)).toEqual(["Inês Cardoso", "Rui Amaral", "André Silva"]);
    expect(ordenarLinhas(todas(), "nome", "asc").map((l) => l.nome)).toEqual(["André Silva", "Inês Cardoso", "Rui Amaral"]);
  });

  it("não altera a lista de entrada", () => {
    const original = todas();
    const ids = original.map((l) => l.pessoaId);
    ordenarLinhas(original, "total", "desc");
    expect(original.map((l) => l.pessoaId)).toEqual(ids);
  });

  it("pesquisa por nome sem ligar a acentos nem maiúsculas", () => {
    const f = { texto: "ines", local: SEM_FILTRO, contrato: SEM_FILTRO };
    expect(filtrarLinhas(todas(), f).map((l) => l.nome)).toEqual(["Inês Cardoso"]);
    expect(filtrarLinhas(todas(), { ...f, texto: "  SILVA " }).map((l) => l.nome)).toEqual(["André Silva"]);
    expect(filtrarLinhas(todas(), { ...f, texto: "zzz" })).toEqual([]);
  });

  it("filtra por filial, por centro e por tipo de contrato, e combina os filtros", () => {
    const base = { texto: "", local: SEM_FILTRO, contrato: SEM_FILTRO };
    expect(filtrarLinhas(todas(), { ...base, local: "f:fil-lisboa" }).map((l) => l.nome)).toEqual(["Rui Amaral"]);
    expect(filtrarLinhas(todas(), { ...base, local: "l:loc-porto" }).map((l) => l.nome)).toEqual(["Inês Cardoso"]);
    expect(filtrarLinhas(todas(), { ...base, contrato: "termo_certo" }).map((l) => l.nome)).toEqual(["Rui Amaral"]);
    expect(filtrarLinhas(todas(), { ...base, local: "f:fil-porto", contrato: "termo_certo" })).toEqual([]);
  });
});
