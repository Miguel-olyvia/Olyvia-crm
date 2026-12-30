// O modelo da portaria no ecrã. Os valores são inventados: os da casa só existem na base.
import { describe, expect, it } from "vitest";
import { linhaLivre, orcamentoLivre, orcamentoNovo, postoNovo, trocarServico, type ContaPortaria, type ItemOrc, type Orcamento } from "./contas";
import { PARAMETROS, acertarTotal, acompanhar, aplicarConta, condicoesDe, entradaDaConta, estadoDe, margensDaPortaria, mudarPortaria, paraEcra, paraGuardar, pelaMargem, precoDaMargem, problemaDaPortaria, valorEm } from "./portaria";
import { dadosDaProposta } from "./unico";

const novo = (servicos: Orcamento["servicos"] = ["concierge"]) => orcamentoLivre(orcamentoNovo({ titulo: "Ensaio", servicos, valor: null, levantado: null, precos: { taxas: {}, ritmo: 250, margem: 20 }, hoje: "2030-01-01" }), 20);
const posto = (d: Partial<ItemOrc> = {}): ItemOrc => ({ ...postoNovo(0, "Portaria"), id: "p", ...d }), extra: ItemOrc = { ...linhaLivre("concierge", 0), id: "e", nome: "Telemóvel", custo: 10 };
const conta = (d: Partial<ContaPortaria> = {}): ContaPortaria => ({ gerencia: false, horas_dia: 100, horas_noite: 0, tabela: 1020, final: 1020, desconto: false, incompletas: 0, iva: 23, estado: "pode", pedido: null, linhas: [{ id: "p", dia: 100, noite: 0, tabela: 1000 }, { id: "e", dia: 0, noite: 0, tabela: 20 }], ...d } as ContaPortaria);
const com = (itens: ItemOrc[], d: Partial<Orcamento> = {}): Orcamento => ({ ...novo(), itens, ...d });

describe("o orçamento livre", () => {
  it("na portaria começa sem turnos, e nos outros com uma linha", () => {
    expect(novo().itens).toEqual([]); expect(novo().livre).toBe(true);
    expect(novo(["limpeza", "manutencao"]).itens.map((i) => i.servico).sort()).toEqual(["limpeza", "manutencao"]);
  });
  it("reabrir não tira um turno nem repete linhas", () => {
    const o = { ...novo(["concierge", "limpeza"]) }, c = { ...o, itens: [...o.itens, posto({ nome: "Receção" })] };
    expect(orcamentoLivre(c, 20).itens).toHaveLength(2);
  });
  it("juntar a portaria a meio também começa sem turnos", () => {
    const o = novo(["limpeza"]), y = trocarServico(o, "concierge", null, 20);
    expect(orcamentoLivre(y, 20, true).itens.filter((i) => i.servico === "concierge")).toEqual([]);
  });
});

describe("a conta da base no ecrã", () => {
  it("só pede a conta quando há portaria", () => {
    expect(entradaDaConta(novo(["limpeza"]))).toBeNull(); expect(entradaDaConta(novo())).toEqual({ itens: [], proposto: null });
    expect(JSON.stringify(entradaDaConta(com([posto({ custo: 77 }), extra])))).not.toContain("77");
  });
  it("reparte o preço final pelas linhas, ao cêntimo", () => {
    const v = aplicarConta(com([posto(), extra]), conta({ final: 900, desconto: true }));
    expect(Math.round(v.itens.reduce((s, i) => s + (i.preco ?? 0), 0) * 100)).toBe(90000);
  });
  it("sem turnos diz para os preencher, mesmo com um preço escrito", () => {
    const v = aplicarConta(com([]), conta({ linhas: [], final: 500 }));
    expect(estadoDe(v.conta!).texto).toBe("Preencher os turnos"); expect(problemaDaPortaria(v)?.passo).toBe("concierge");
  });
  it("o que segue para o cliente não leva custos nem margem", () => {
    const c = conta({ gerencia: true, linhas: [{ id: "p", dia: 100, noite: 0, tabela: 1000, custo: 654.32 }, { id: "e", dia: 0, noite: 0, tabela: 20, custo: 10 }], custos: { horas: 654.32, noite: 0, feriados: 0, extras: 10, custo: 664.32, minimo: 800, estrutura: 100, margem: 255.68, margem_pct: 0.25 } } as Partial<ContaPortaria>);
    const texto = JSON.stringify(dadosDaProposta(aplicarConta(com([posto(), extra]), c), false, "2030-01-01"));
    expect(texto).not.toMatch(/custo|margem|minimo|654|255\.68/i); expect(texto).toContain("1020");
  });
  it("as condições dizem o almoço e os feriados, até alguém as escrever", () => {
    expect(condicoesDe(com([posto({ almoco: false, min: 540, feriados: true })]))).toMatch(/7\. .*substituição[\s\S]*Os feriados estão incluídos[\s\S]*A hora de almoço não tem cobertura/);
    expect(condicoesDe(com([posto()], { condicoes: "1. À mão" }))).toBe("1. À mão");
  });
});

describe("quando se pode enviar", () => {
  const p = (c: Partial<ContaPortaria>, portaria: Orcamento["portaria"] = { proposto: 900, motivo: "Contrato longo" }) => problemaDaPortaria(aplicarConta(com([posto(), extra], { portaria }), conta(c)))?.texto ?? null;
  it("acima do mínimo segue; o desconto pede motivo", () => { expect(p({})).toBeNull(); expect(p({ desconto: true }, { proposto: 1000, motivo: "" })).toMatch(/motivo/); });
  it("abaixo do mínimo só com o sim da gerência", () => {
    const ped = (aprovado: boolean | null) => ({ id: "a", preco: 900, motivo: "x", pedido_nome: null, pedido_em: "", aprovado, decidido_nome: null, decidido_em: null, nota: null });
    expect(p({ estado: "aprovacao" })).toMatch(/precisa da aprovação/); expect(p({ estado: "aprovacao", pedido: ped(null) })).toMatch(/à espera/); expect(p({ estado: "aprovacao", pedido: ped(false) })).toMatch(/não aprovou/); expect(p({ estado: "aprovacao", pedido: ped(true) })).toBeNull();
  });
  it("abaixo do custo nunca", () => expect(p({ estado: "bloqueado" })).toMatch(/abaixo do custo/));
});

describe("acertos", () => {
  it("o total escrito fica no preço da portaria, ou nas outras linhas", () => {
    expect(acertarTotal(com([posto()]), 950, conta()).portaria?.proposto).toBe(950);
    const o = com([posto(), { ...linhaLivre("limpeza", 0), id: "l", nome: "Limpeza", preco: 100 }], { servicos: ["concierge", "limpeza"] });
    expect(acertarTotal(o, 1320, conta()).itens.find((i) => i.id === "l")!.preco).toBe(300);
  });
  it("o preço da barra acompanha os turnos, e o que se escreveu à mão fica", () => {
    const custos = { horas: 600, noite: 0, feriados: 0, extras: 0, custo: 600, minimo: 800, estrutura: 100, margem: 300, margem_pct: 0.3 }, c = conta({ tabela: 1000, final: 1000, custos });
    const o = pelaMargem(com([posto()]), c, 40); expect(o.portaria!.proposto).toBe(1200); expect(acompanhar(o, c)).toBe(o);
    const maior = conta({ tabela: 1100, final: 1200 }), y = acompanhar(o, maior); expect(y.portaria!.proposto).toBe(1320); expect(acompanhar(y, maior)).toBe(y); expect(acompanhar(y, c).portaria!.proposto).toBe(1200);
    const mao = mudarPortaria(o, { proposto: 1150 }); expect(acompanhar(mao, maior)).toBe(mao); expect(acompanhar({ ...o, intacto: true }, maior).portaria!.proposto).toBe(1200);
    expect(mudarPortaria(o, { motivo: "x" }).portaria!.fator).toBeCloseTo(1.2);
  });
  it("vale o valor mais recente que já começou", () => {
    const l = [{ id: "1", codigo: "P_X", valor: 1, desde: "2026-01-01" }, { id: "2", codigo: "P_X", valor: 2, desde: "2027-01-01" }];
    expect(valorEm(l, "P_X", "2026-12-31")?.valor).toBe(1); expect(valorEm(l, "P_X", "2027-01-01")?.valor).toBe(2); expect(valorEm(l, "P_X", "2025-01-01")).toBeNull();
  });
  it("as percentagens vão e voltam sem perder casas", () => { const p = PARAMETROS.flatMap((g) => g.itens).find((x) => x.unidade === "%")!; expect(paraGuardar(p, 12.34)).toBe(0.1234); expect(paraEcra(p, 0.1234)).toBe(12.34); expect(PARAMETROS.flatMap((g) => g.itens)).toHaveLength(22); });
  it("a barra da margem: o preço dá a margem pedida, já com a estrutura, e o mínimo não pede aprovação", () => {
    // 600 de custo, estrutura de 10% e margem mínima de 15%: o mínimo é 800
    const c = conta({ gerencia: true, tabela: 1000, final: 1000, custos: { horas: 600, noite: 0, feriados: 0, extras: 0, custo: 600, minimo: 800, estrutura: 100, margem: 300, margem_pct: 0.3 } });
    const m = margensDaPortaria(c, null)!; expect(m.agora).toBeCloseTo(30); expect(m.antes).toBeCloseTo(40); expect(m.minima).toBeCloseTo(15); expect(margensDaPortaria(c, 800)!.agora).toBeCloseTo(15);
    expect(precoDaMargem(c, 30)).toBe(1000); expect(precoDaMargem(c, 15)).toBeGreaterThanOrEqual(800);
    for (let x = 0; x <= m.maxima; x++) { const y = margensDaPortaria(c, precoDaMargem(c, x))!.agora; expect(y).toBeGreaterThanOrEqual(x - 1e-9); expect(Math.round(y)).toBe(x); }
    expect(margensDaPortaria(conta(), null)).toBeNull();
  });
});
