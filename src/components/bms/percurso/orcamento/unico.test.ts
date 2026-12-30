import { describe, expect, it } from "vitest";
import { PRECOS_BASE, orcamentoNovo, type EquipaUnica, type Orcamento, type Unico } from "./contas";
import {
  IDEIAS_TRABALHO, dadosDaProposta, diasDeTrabalho, diasParaResponder, equipaDaIdeia, equipaNova, genteDaEquipa, horarioDaEquipa, juntarMaterial, linhasDe, materialNovo, mudarUnico, problemaDoOrcamento, repartirPreco, resumirUnico,
  servicosDoTrabalho, tituloDoTrabalho, trocarModo, ultimoDia, unicoAtivo, unicoDaProposta,
} from "./unico";

const HOJE = "2026-12-30";
const base = (): Orcamento => orcamentoNovo({ titulo: "Hotel", servicos: ["manutencao"], valor: null, levantado: null, precos: { ...PRECOS_BASE, taxas: { limpeza: 9, manutencao: 12 } }, hoje: HOJE });
type Com = Orcamento & { unico: Unico };
const unico = (f: (u: Unico) => Unico = (u) => u): Com => mudarUnico(trocarModo(base(), true, HOJE, 30), f) as Com;
const VIDROS = IDEIAS_TRABALHO[0]!;
const vidros = (d: Partial<EquipaUnica> = {}): EquipaUnica => ({ ...equipaDaIdeia(VIDROS), ...d });
const comVidros = (f: (u: Unico) => Unico = (u) => u): Com => unico((u) => f({ ...u, equipas: [vidros()] }));

describe("o caso do Rúben: dois técnicos, oito horas cada um, a lavar vidros", () => {
  const o = comVidros((u) => ({ ...u, leva: [materialNovo("consumivel", "Detergente", { qtd: 5, unidade: "litro", custo: 2.4 }), materialNovo("nosso", "Escada"), materialNovo("alugado", "Plataforma", { custo: 90 })] }));
  it("conta 16 horas de trabalho e junta o que se gasta e o que se aluga", () => {
    const r = resumirUnico(o);
    expect([r.horas, r.gente, r.consumiveis, r.equipamento, r.custo, r.pessoas, r.tarefas]).toEqual([16, 144, 12, 90, 246, 2, 2]);
    expect(r.preco).toBe(351.43);
    expect(r.margem).toBeCloseTo(30, 1);
  });
  it("o preço escrito manda, e a margem é a que sobra", () => {
    const x = mudarUnico(o, (u) => ({ ...u, preco: 400 })) as Com;
    expect(resumirUnico(x)).toMatchObject({ preco: 400, ganho: 154 });
    expect(resumirUnico(x).margem).toBeCloseTo(38.5, 5);
  });
  it("o cliente lê as pessoas e as horas, e nenhum custo", () => {
    const [l] = linhasDe(o);
    expect(l).toMatchObject({ servico: "limpeza", descricao: "Lavagem de vidros", valor: 351.43 });
    expect(l!.itens!.map((i) => [i.nome, i.detalhe, i.valor])).toEqual([["Lavagem de vidros", "2 técnicos, 8 horas cada um, das 08:00 às 16:00", null], ["Produtos e equipamento", "Já incluídos no preço", null]]);
    const escondido = mudarUnico(o, (u) => ({ ...u, mostrarGente: false }));
    expect(linhasDe(escondido)[0]!.itens![0]!.detalhe).toBe("");
  });
  it("o que segue para a base não leva custos, taxas nem margens", () => {
    const d = dadosDaProposta(o, false, HOJE), t = JSON.stringify({ trabalho: d.trabalho, linhas: d.linhas });
    expect(d).toMatchObject({ periodicidade: "Única", duracao_meses: 1, titulo: "Lavagem de vidros", data_inicio: o.unico.dia });
    expect(d.trabalho).toEqual({ equipas: [{ nome: "Lavagem de vidros", servico: "limpeza", pessoas: 2, min: 480, dias: 1, hora: "08:00" }], fds: false, leva: [{ nome: "Detergente", qtd: 5, unidade: "litros", tipo: "consumivel" }, { nome: "Escada", qtd: 1, unidade: "un", tipo: "nosso" }, { nome: "Plataforma", qtd: 1, unidade: "un", tipo: "alugado" }] });
    expect(t).not.toMatch(/custo|margem|taxas|2\.4|246/);
    expect(d.linhas[0]!.itens!.reduce((s, i) => s + i.valor!, 0)).toBe(d.linhas[0]!.valor);
    expect(d.documento!.precos).toBe("servicos");
  });
  it("está pronto a enviar, sem m² nem levantamento", () => expect(problemaDoOrcamento(o, HOJE)).toBeNull());
});

describe("trocar entre todos os meses e uma só vez", () => {
  it("não perde nada de nenhum dos lados", () => {
    const o = comVidros(), mensal = trocarModo(o, false, HOJE, 30), outra = trocarModo(mensal, true, HOJE, 30);
    expect(unicoAtivo(mensal)).toBe(false);
    expect(mensal.documento.blocos.filter((b) => b.tipo === "servico").map((b) => b.id)).toEqual(["b-manutencao"]);
    expect(dadosDaProposta(mensal, false, HOJE).periodicidade).toBe("Mensal");
    expect(dadosDaProposta(mensal, false, HOJE)).not.toHaveProperty("trabalho");
    expect((outra as Com).unico.equipas).toEqual(o.unico.equipas);
    expect(outra.documento.blocos.filter((b) => b.tipo === "servico").map((b) => b.id)).toEqual(["b-limpeza"]);
  });
  it("um dia que já passou acerta-se ao voltar", () => {
    const velho = trocarModo(comVidros((u) => ({ ...u, dia: "2026-12-01" })), false, HOJE, 30);
    expect((trocarModo(velho, true, HOJE, 30) as Com).unico.dia > HOJE).toBe(true);
  });
});

describe("os dias", () => {
  it("saltam o fim de semana, a não ser que se trabalhe nele; o primeiro é sempre o combinado", () => {
    expect(diasDeTrabalho("2027-01-08", 3, false)).toEqual(["2027-01-08", "2027-01-11", "2027-01-12"]);
    expect(diasDeTrabalho("2027-01-08", 3, true)).toEqual(["2027-01-08", "2027-01-09", "2027-01-10"]);
    expect(diasDeTrabalho("2027-01-09", 2, false)).toEqual(["2027-01-09", "2027-01-11"]);
    expect(diasDeTrabalho("", 2, false)).toEqual([]);
  });
  it("acaba no último dia da equipa que fica mais tempo", () => expect(ultimoDia({ dia: "2027-01-08", fds: false, equipas: [vidros(), vidros({ dias: 2 })] })).toBe("2027-01-11"));
});

describe("os textos", () => {
  it("dizem as pessoas e as horas como se fala", () => {
    expect(genteDaEquipa({ pessoas: 1, min: 60, dias: 1 })).toBe("1 técnico, 1 hora");
    expect(genteDaEquipa({ pessoas: 3, min: 450, dias: 2 })).toBe("3 técnicos, 2 dias de 7 h 30 min cada um");
    expect(horarioDaEquipa({ hora: "22:00", min: 480 })).toBe("das 22:00 às 06:00");
  });
  it("o título junta os trabalhos, até alguém o escrever", () => {
    const u = unico((x) => ({ ...x, equipas: [vidros(), { ...equipaNova("manutencao"), nome: "Reparação" }] })).unico;
    expect(tituloDoTrabalho(u)).toBe("Lavagem de vidros e reparação");
    expect(tituloDoTrabalho({ ...u, titulo: "O meu" })).toBe("O meu");
    expect(servicosDoTrabalho(u)).toEqual(["limpeza", "manutencao"]);
  });
});

describe("contas ao cêntimo", () => {
  it("o preço reparte-se sem perder nem inventar", () => {
    expect(repartirPreco(100, [1, 1, 1])).toEqual([33.34, 33.33, 33.33]);
    expect(repartirPreco(100, [0, 0])).toEqual([50, 50]);
    expect(repartirPreco(351.43, [144])).toEqual([351.43]);
  });
  it("dois serviços somam o preço, e os itens somam o de cada um", () => {
    const d = dadosDaProposta(unico((x) => ({ ...x, preco: 333.33, equipas: [vidros(), vidros({ nome: "Alcatifas", min: 100 }), { ...equipaNova("manutencao"), nome: "Reparação" }], leva: [materialNovo("nosso", "Escada")] })), false, HOJE);
    expect(d.linhas.reduce((s, l) => s + Math.round(l.valor * 100), 0)).toBe(33333);
    for (const l of d.linhas) expect(l.itens!.reduce((s, i) => s + Math.round(i.valor! * 100), 0)).toBe(Math.round(l.valor * 100));
  });
  it("tocar outra vez no mesmo produto junta mais um", () => {
    const m = materialNovo("consumivel", "Pano", { produto: "p1", custo: 1 }), u = juntarMaterial(juntarMaterial(unico().unico, m), { ...m, id: "outro" });
    expect(u.leva).toHaveLength(1);
    expect(u.leva[0]!.qtd).toBe(2);
  });
});

describe("o que falta, e em que passo se resolve", () => {
  const p = (o: Orcamento) => { const x = problemaDoOrcamento(o, HOJE); return x && [x.passo, x.texto]; };
  it("diz uma coisa de cada vez", () => {
    expect(p(unico())).toEqual(["equipa", "Escolhe o trabalho a fazer."]);
    expect(p(comVidros((u) => ({ ...u, equipas: [vidros({ nome: " " })] })))).toEqual(["equipa", "Diz o que se vai fazer."]);
    expect(p(comVidros((u) => ({ ...u, equipas: [vidros({ servico: "concierge" })] })))).toEqual(["equipa", "Falta o custo de uma hora em «Lavagem de vidros»."]);
    expect(p(comVidros((u) => ({ ...u, dia: "2026-12-29" })))).toEqual(["equipa", "O dia escolhido já passou."]);
    expect(p(comVidros((u) => ({ ...u, equipas: [vidros({ pessoas: 50, dias: 5 })] })))![1]).toContain("250 tarefas");
    expect(p(comVidros((u) => ({ ...u, leva: [materialNovo("alugado", "Plataforma")] })))).toEqual(["material", "Falta o custo de «Plataforma»."]);
    expect(p(comVidros((u) => ({ ...u, condicoes: "" })))).toEqual(["documento", "Faltam as condições."]);
  });
  it("com o preço escrito à mão os custos deixam de ser precisos", () => expect(p(comVidros((u) => ({ ...u, preco: 300, leva: [materialNovo("alugado", "Plataforma")] })))).toBeNull());
});

it("uma proposta que já seguiu volta com o preço que o cliente viu", () => {
  const d = dadosDaProposta(comVidros((u) => ({ ...u, preco: 400 })), false, HOJE), u = unicoDaProposta({ ...d, trabalho: d.trabalho! }, HOJE, 30);
  expect(u).toMatchObject({ preco: 400, dia: d.data_inicio, titulo: "Lavagem de vidros" });
  expect(u.equipas[0]).toMatchObject({ pessoas: 2, min: 480 });
});
it("o cliente responde até à véspera do trabalho, e nunca em menos de um dia", () => {
  const o = comVidros((u) => ({ ...u, dia: "2027-01-06" }));
  expect(diasParaResponder({ ...o, validade_dias: 30 }, "2026-12-30")).toBe(6);
  expect(diasParaResponder({ ...o, validade_dias: 3 }, "2026-12-30")).toBe(3);
  expect(diasParaResponder({ ...o, validade_dias: 30 }, "2027-01-06")).toBe(1);
  expect(dadosDaProposta({ ...o, validade_dias: 30 }, false, "2026-12-30").validade_dias).toBe(6);
  expect(diasParaResponder({ ...trocarModo(o, false, HOJE, 30), validade_dias: 30 }, "2026-12-30")).toBe(30);
});
