import { describe, expect, it } from "vitest";
import {
  PRECOS_BASE, acertarLevantamento, arrumarBlocos, comFrequencia, custoDe, horarioDoPosto, incluidos, itemPublico, lerRascunho, linhaLivre, minutosDaLinha, mover, mudarItem, mudarMargem, mudarRotinaComum, orcamentoDaAvenca, orcamentoDaPropostaAnterior, orcamentoNovo,
  ordenarItens, paraBase, precoDe, problema, repartir, resumir, textoRotina, trocarServico, vezesPorMes, type Levantado, type Orcamento, type Precos,
} from "./contas";

const LEV: Levantado = {
  edificio: "Sede",
  areas: [{ id: "s:1", nome: "Receção", piso: "RC", m2: 50, ativo: "a1" }, { id: "s:2", nome: "Copa", piso: "RC", m2: 25, ativo: null }],
  equipamentos: [{ id: "e1", nome: "Ar condicionado 1", subcategoria: null, piso: null }, { id: "e2", nome: "Ar condicionado 2", subcategoria: null, piso: null }, { id: "e3", nome: "Extintor", subcategoria: null, piso: null }],
  postos: [{ id: "p1", nome: "Portaria", horario: "08:00-20:00", pessoas_por_turno: 2, piso: null }],
};
const PRECOS: Precos = { taxas: { limpeza: 10, manutencao: 20, concierge: 9 }, ritmo: 250, margem: 30 };
const HOJE = "2026-12-23";
const novo = (d: Partial<Parameters<typeof orcamentoNovo>[0]> = {}): Orcamento => orcamentoNovo({ titulo: "Sede", servicos: ["limpeza", "manutencao", "concierge"], valor: null, levantado: LEV, precos: PRECOS, hoje: HOJE, ...d });

describe("o orçamento nasce do levantamento", () => {
  const o = novo();
  it("traz as áreas, os equipamentos juntos por tipo e os postos com o horário deles", () => {
    expect(incluidos(o, "limpeza").map((i) => [i.nome, i.m2])).toEqual([["Receção", 50], ["Copa", 25]]);
    expect(incluidos(o, "manutencao").map((i) => [i.nome, i.qtd, i.rotina?.freq])).toEqual([["Ar condicionado", 2, "trimestral"], ["Extintor", 1, "anual"]]);
    expect(incluidos(o, "concierge").map((i) => [i.nome, i.qtd, i.rotina?.hora, i.min])).toEqual([["Portaria", 2, "08:00", 720]]);
  });
  it("sem postos registados propõe um", () => expect(incluidos(novo({ servicos: ["concierge"], levantado: null })).map((i) => i.nome)).toEqual(["Receção"]));
  it("um só serviço herda o valor do negócio, ao cêntimo", () => {
    const x = novo({ servicos: ["limpeza"], valor: 100 });
    expect(resumir(x, incluidos(x)).preco).toBe(100);
    expect(precoDe(x, x.itens[0]!)).toBeCloseTo(66.67, 1);
    const semCusto = novo({ servicos: ["limpeza"], valor: 100, precos: PRECOS_BASE });
    expect(incluidos(semCusto).map((i) => precoDe(semCusto, i))).toEqual([66.67, 33.33]);
  });
  it("lê horários escritos à mão", () => {
    expect(horarioDoPosto("8h às 20h")).toMatchObject({ hora: "08:00", min: 720 });
    expect(horarioDoPosto("24 h, 7 dias")).toEqual({ hora: "00:00", min: 1440, dias: [1, 2, 3, 4, 5, 6, 7] });
    expect(horarioDoPosto("22:00-06:00")).toMatchObject({ hora: "22:00", min: 480 });
    expect(horarioDoPosto(null)).toEqual({ hora: "08:00", min: 480, dias: [1, 2, 3, 4, 5] });
    expect(horarioDoPosto("9:00-18:00, seg a sáb").dias).toEqual([1, 2, 3, 4, 5, 6]);
    expect(horarioDoPosto("9:00-18:00, seg e qui").dias).toEqual([1, 4]);
  });
});

describe("custo, margem e preço", () => {
  const o = novo();
  it("conta as vezes por mês", () => {
    expect(vezesPorMes({ freq: "diaria", dias: [1, 2, 3, 4, 5], hora: "08:00" })).toBeCloseTo(21.67, 2);
    expect(vezesPorMes({ freq: "quinzenal", dias: [1], hora: "08:00" })).toBeCloseTo(2.17, 2);
    expect(vezesPorMes({ freq: "anual", dias: [], hora: "08:00" })).toBeCloseTo(0.083, 3);
    expect(vezesPorMes(null)).toBe(0);
  });
  it("a limpeza conta-se pelos m²; a manutenção por equipamento; o posto por pessoa", () => {
    const [rec] = incluidos(o, "limpeza"), [ac] = incluidos(o, "manutencao"), [p] = incluidos(o, "concierge");
    expect(minutosDaLinha(o, rec!)).toBe(12);
    expect(custoDe(o, rec!)).toBe(43.33); // 21,67 × 0,2 h × 10 €
    expect(precoDe(o, rec!)).toBe(61.9); // 43,33 ÷ 0,7
    expect(custoDe(o, ac!)).toBe(13.33); // 2 h de 3 em 3 meses a 20 €
    expect(custoDe(o, p!)).toBe(4554); // 2 pessoas × 12 h × 9 €, 260 dias por ano menos os 7 feriados que calham em dias úteis
  });
  it("sem o custo da hora não inventa: diz o que falta", () => {
    const x = novo({ precos: PRECOS_BASE });
    expect(resumir(x, incluidos(x))).toMatchObject({ semPreco: 5, margem: null });
    expect(problema(x, HOJE)).toMatchObject({ passo: "limpeza", texto: "Falta o custo de uma hora de trabalho." });
  });
  it("escrever o preço muda a margem; mexer na margem volta a calcular", () => {
    const id = incluidos(o, "limpeza")[0]!.id, x = mudarItem(o, id, { preco: 86.66 });
    expect(resumir(x, [x.itens[0]!]).margem).toBeCloseTo(50, 1);
    const y = mudarMargem(x, new Set([id]), 20);
    expect(precoDe(y, y.itens[0]!)).toBe(54.16);
  });
  it("acertar o total reparte por todas as linhas sem perder cêntimos", () => {
    const x = repartir(o, incluidos(o), 1000);
    expect(resumir(x, incluidos(x)).preco).toBe(1000);
    const zero = repartir(novo({ precos: PRECOS_BASE, servicos: ["limpeza"] }), [], 5);
    expect(resumir(zero, incluidos(zero)).semPreco).toBe(2);
  });
});

describe("rotinas", () => {
  it("mudar a comum não mexe nas que têm rotina própria", () => {
    let o = novo({ servicos: ["limpeza"], levantado: { ...LEV, areas: [...LEV.areas, { id: "s:3", nome: "Sala", piso: null, m2: 10, ativo: null }] } });
    const id = o.itens[1]!.id;
    o = mudarItem(o, id, { rotina: { freq: "semanal", dias: [2], hora: "07:00" } });
    o = mudarRotinaComum(o, "limpeza", comFrequencia(o.itens[0]!.rotina, "quinzenal"));
    expect(o.itens.map((i) => i.rotina?.freq)).toEqual(["quinzenal", "semanal", "quinzenal"]);
  });
  it("diz-se em linguagem de gente", () => {
    expect(textoRotina({ freq: "diaria", dias: [1, 2, 3, 4, 5], hora: "07:00", min: 30 })).toBe("Todos os dias úteis, às 07:00");
    expect(textoRotina({ freq: "semanal", dias: [5, 1, 3], hora: "07:00", min: 30 })).toBe("3 vezes por semana (seg, qua e sex), às 07:00");
    expect(textoRotina({ freq: "trimestral", dias: [], hora: "09:00", min: 30 })).toBe("De 3 em 3 meses");
    expect(textoRotina({ freq: "diaria", dias: [1, 2, 3, 4, 5, 6, 7], hora: "22:00", min: 480 }, true)).toBe("Todos os dias, das 22:00 às 06:00");
    expect(textoRotina({ freq: null, dias: [], hora: null, min: null })).toBe("");
  });
});

describe("o que sai para o cliente", () => {
  const o = novo(), d = paraBase(o);
  it("nunca leva custo, margem nem o custo da hora", () => {
    const texto = JSON.stringify(d);
    for (const k of ["custo", "margem", "taxas", "ritmo", "refs"]) expect(texto).not.toContain(`"${k}"`);
  });
  it("o valor de cada serviço é a soma das linhas", () => {
    for (const l of d.linhas) expect(Math.round(l.itens!.reduce((s, i) => s + i.valor! * 100, 0))).toBe(Math.round(l.valor * 100));
  });
  it("só leva os ativos incluídos, e uma sala sem ativo não inventa um", () => {
    expect(d.linhas[0]!.itens!.map((i) => i.ativos)).toEqual([["a1"], []]);
    const ac = o.itens.find((i) => i.nome === "Ar condicionado")!, x = mudarItem(o, ac.id, { refs: ac.refs.map((r, k) => ({ ...r, fora: k === 0 })), qtd: 1 });
    expect(itemPublico(x, x.itens.find((i) => i.id === ac.id)!, "itens").ativos).toEqual(["e2"]);
  });
  it("numa base antiga vai como dantes", () => expect(Object.keys(paraBase(o, true).linhas[0]!)).toEqual(["servico", "descricao", "valor"]));
  it("os textos vazios não aparecem no documento", () => {
    const x = { ...o, documento: { ...o.documento, blocos: [{ id: "t", tipo: "texto" as const, titulo: " ", texto: "" }, ...o.documento.blocos] } };
    expect(paraBase(x).documento!.blocos.map((b) => b.tipo)).toEqual(["servico", "servico", "servico", "valor", "condicoes"]);
  });
});

describe("mexer sem perder nada", () => {
  it("tirar e voltar a pôr um serviço guarda as linhas dele", () => {
    const o = novo(), x = mudarItem(o, o.itens[0]!.id, { preco: 99 }), sem = trocarServico(x, "limpeza", LEV, 30);
    expect(sem.servicos).toEqual(["manutencao", "concierge"]);
    expect(sem.documento.blocos.some((b) => b.tipo === "servico" && b.servico === "limpeza")).toBe(false);
    const com = trocarServico(sem, "limpeza", LEV, 30);
    expect(precoDe(com, com.itens[0]!)).toBe(99);
    expect(com.documento.blocos.map((b) => b.tipo)).toEqual(["servico", "servico", "servico", "valor", "condicoes"]);
  });
  it("o documento nunca perde o valor nem as condições, nem repete um serviço", () => {
    const b = { id: "x", tipo: "servico" as const, servico: "limpeza" as const };
    expect(arrumarBlocos({ v: 1, precos: "itens", blocos: [b, { ...b, id: "y" }] }, ["limpeza"]).blocos.map((x) => x.tipo)).toEqual(["servico", "valor", "condicoes"]);
  });
  it("ordenar as linhas de um serviço não toca nos outros", () => {
    const o = novo(), l = incluidos(o, "limpeza").map((i) => i.id);
    const x = ordenarItens(o, mover(l, 0, 1));
    expect(x.itens.map((i) => i.nome)).toEqual(["Copa", "Receção", "Ar condicionado", "Extintor", "Portaria"]);
  });
  it("o levantamento mudou: entra o novo, sai o que já não existe e o resto fica como estava", () => {
    const o = mudarItem(novo(), "", {}), com = mudarItem(o, o.itens[0]!.id, { preco: 80 });
    const r = acertarLevantamento(com, { ...LEV, areas: [{ ...LEV.areas[0]!, m2: 60 }, { id: "s:9", nome: "Sala nova", piso: null, m2: 12, ativo: null }], equipamentos: [...LEV.equipamentos.slice(1), { id: "e4", nome: "Ar condicionado 3", subcategoria: null, piso: null }, { id: "e5", nome: "Elevador", subcategoria: null, piso: null }] }, 30);
    expect([r.entraram, r.sairam]).toEqual([3, 2]);
    expect(incluidos(r.o, "limpeza").map((i) => [i.nome, i.m2])).toEqual([["Receção", 60], ["Sala nova", 12]]);
    expect(precoDe(r.o, r.o.itens[0]!)).toBe(80);
    expect(incluidos(r.o, "manutencao").map((i) => [i.nome, i.qtd])).toEqual([["Ar condicionado", 2], ["Extintor", 1], ["Elevador", 1]]);
    expect(acertarLevantamento(com, LEV, 30).o).toBe(com);
  });
});

describe("partir de uma proposta que já se enviou", () => {
  const base = { titulo: "Sede", servicos: ["limpeza"] as const, valor: null, levantado: LEV, precos: PRECOS, hoje: HOJE };
  const p = { periodicidade: "Mensal" as const, data_inicio: "2027-01-10", iva_taxa: 23, duracao_meses: 12, mensagem: "Olá", condicoes: "C" };
  it("de antes das linhas: o valor reparte-se pelo levantamento", () => {
    const o = orcamentoDaPropostaAnterior({ ...p, linhas: [{ servico: "limpeza", descricao: "Tudo", valor: 300 }] }, base);
    expect(resumir(o, incluidos(o)).preco).toBe(300);
    expect(incluidos(o)).toHaveLength(2);
    expect(paraBase(o).linhas[0]!.descricao).toBe("Tudo");
  });
  it("sem levantamento fica uma linha com o valor", () => {
    const o = orcamentoDaPropostaAnterior({ ...p, linhas: [{ servico: "limpeza", descricao: "", valor: 300 }] }, { ...base, levantado: null });
    expect(incluidos(o).map((i) => [i.nome, precoDe(o, i)])).toEqual([["Serviço", 300]]);
    expect(problema(o, HOJE)).toBeNull();
  });
  it("com as linhas: volta tudo igual, e o levantamento reconhece as áreas", () => {
    const antes = repartir(novo(), incluidos(novo()), 0), o1 = novo(), d = paraBase(o1);
    expect(antes).toBeTruthy();
    const o = orcamentoDaPropostaAnterior({ ...p, linhas: d.linhas, documento: d.documento }, base);
    expect(paraBase(o).linhas.map((l) => l.valor)).toEqual(d.linhas.map((l) => l.valor));
    expect(paraBase(o).linhas[1]!.itens).toEqual(d.linhas[1]!.itens);
    const r = acertarLevantamento(o, LEV, 30);
    expect([r.entraram, r.sairam]).toEqual([0, 0]);
    expect(incluidos(r.o, "limpeza").map((i) => i.refs[0]?.id)).toEqual(["s:1", "s:2"]);
  });
  it("só com os totais à vista, reparte-se outra vez", () => {
    const d = paraBase(novo()), linhas = d.linhas.map((l) => ({ ...l, itens: l.itens!.map((i) => ({ ...i, valor: null })) }));
    const o = orcamentoDaPropostaAnterior({ ...p, linhas }, base);
    expect(paraBase(o).linhas.map((l) => l.valor)).toEqual(d.linhas.map((l) => l.valor));
  });
});

describe("o que falta para enviar", () => {
  it("aponta o passo e a linha", () => {
    const o = novo(), livre = linhaLivre("limpeza", 30);
    expect(problema(o, HOJE)).toBeNull();
    expect(problema({ ...o, servicos: [] }, HOJE)?.passo).toBe("edificio");
    expect(problema({ ...o, itens: [...o.itens, livre] }, HOJE)).toMatchObject({ passo: "limpeza", item: livre.id });
    expect(problema({ ...o, itens: o.itens.filter((i) => i.servico !== "concierge") }, HOJE)).toMatchObject({ passo: "concierge" });
    expect(problema({ ...o, data_inicio: "2026-01-01" }, HOJE)?.passo).toBe("linhas");
    expect(problema({ ...o, condicoes: " " }, HOJE)?.passo).toBe("documento");
  });
  it("um rascunho estragado não se abre", () => {
    expect(lerRascunho({ v: 1 })).toBeNull();
    expect(lerRascunho(null)).toBeNull();
    expect(lerRascunho(JSON.parse(JSON.stringify(novo())))).not.toBeNull();
  });
});

describe("mudar a avença de quem não tem proposta na plataforma", () => {
  it("parte do que o cliente paga hoje, seja qual for o número de serviços", () => {
    const o = orcamentoDaAvenca({ titulo: "Sede", servicos: ["limpeza", "manutencao", "concierge"], valor: 5400, levantado: LEV, precos: PRECOS, hoje: HOJE }, 5400);
    expect(resumir(o, incluidos(o)).preco).toBe(5400); expect(o.itens.length).toBeGreaterThan(3);
  });
});
