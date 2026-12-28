import { describe, expect, it } from "vitest";
import type { ContratoGestao } from "./contasGestao";
import { cabeEm, corDoCliente, erroCusto, fazerMapa, formCusto, formDaLinha, lerValor, mosaico, ordenar, paraExcel, paraOObjetivo, porMes, servicoDoTitulo, type CustoPessoas, type CustoPrevisto, type DadosMapa, type RotinaMapa } from "./mapaOrcamento";

const contrato = (x: Partial<ContratoGestao> = {}): ContratoGestao => ({ id: "k", cliente_id: "a", titulo: "Limpeza", estado: "ativo", data_inicio: "2026-01-01", data_fim: null, tem_avenca: true, valor_avenca: 1000, periodicidade_pagamento: "mensal", ...x });
const rotina = (x: Partial<RotinaMapa> = {}): RotinaMapa => ({ contrato_id: "k", servico: "limpeza", frequencia: "semanal", dias_semana: [1], duracao_min: 60, data_inicio: "2026-01-01", data_fim: null, ...x });
const custo = (x: Partial<CustoPrevisto> = {}): CustoPrevisto => ({ id: "x", cliente_id: "a", servico: null, tipo: "fora", nome: "Elevadores", valor: 120, cada: "mes", fornecedor_id: null, faz_tudo: false, desde: "2026-01-01", ate: null, notas: null, ...x });
const gente = (l: Partial<CustoPessoas["lugares"][number]>[], x: Partial<CustoPessoas> = {}): CustoPessoas => ({ com_lugares: true, lugares: l.map((y) => ({ edificio_id: "e", cliente_id: "a", servico: "limpeza", custo: 500, pessoas: 1, sem_custo: 0, repartido: false, ...y })), sem_lugar: { custo: 0, pessoas: 0 }, estrutura: { custo: 0, pessoas: 0 }, sem_custo: 0, escondidas: 0, ...x });
const dados = (x: Partial<DadosMapa> = {}): DadosMapa => ({ contratos: [contrato()], rotinas: [], custos: [], pessoas: null, taxas: { limpeza: 10 }, hoje: "2026-12-28", ...x });
const um = (d: DadosMapa, so?: "limpeza" | "manutencao") => fazerMapa(d, so).clientes[0]!;

describe("a margem de um cliente", () => {
  it("sem nada escrito nem marcado fica por saber e diz o que falta", () => {
    const c = um(dados());
    expect(c).toMatchObject({ avenca: 1000, certeza: "porsaber", pct: null, falta: ["quem faz a limpeza"] });
  });
  it("com rotinas conta as horas vezes a taxa e 3 % de produtos, por estimativa", () => {
    const c = um(dados({ rotinas: [rotina({ dias_semana: [1, 2, 3, 4, 5], frequencia: "diaria", duracao_min: 120 })] }));
    expect(c.horas).toBeCloseTo((5 * 52 / 12) * 2, 1);
    const p = c.linhas.find((l) => l.tipo === "pessoas")!, k = c.linhas.find((l) => l.tipo === "consumiveis")!;
    expect(p).toMatchObject({ origem: "horas", valor: Math.round(c.horas * 10 * 100) / 100 }); expect(k.valor).toBeCloseTo(p.valor * 0.03, 2);
    expect(c.certeza).toBe("estimado"); expect(c.pct).toBeCloseTo(((1000 - c.custo) / 1000) * 100, 6);
  });
  it("as pessoas colocadas valem mais do que as horas, e o que se escreve vale mais do que as pessoas", () => {
    const base = { rotinas: [rotina()], pessoas: gente([{ custo: 600 }, { edificio_id: "f", custo: 100 }]) };
    expect(um(dados(base)).linhas.filter((l) => l.tipo === "pessoas").map((l) => [l.origem, l.valor])).toEqual([["pessoas", 700]]);
    const c = um(dados({ ...base, custos: [custo({ tipo: "pessoas", valor: 650 }), custo({ id: "y", tipo: "consumiveis", valor: 20 })] }));
    expect(c.linhas.map((l) => l.origem)).toEqual(["mao", "mao"]); expect(c).toMatchObject({ custo: 670, margem: 330, certeza: "certo" }); expect(c.pct).toBeCloseTo(33, 6);
  });
  it("se as pessoas colocadas não chegam para as horas marcadas, contam as horas e diz-se porquê", () => {
    // 5 dias por semana, 4 horas por dia, a 10 € = 866,67 €
    const r = [rotina({ dias_semana: [1, 2, 3, 4, 5], frequencia: "diaria", duracao_min: 240 })], pessoas = (custo: number, x = {}) => um(dados({ rotinas: r, pessoas: gente([{ custo, ...x }]) })).linhas.find((l) => l.tipo === "pessoas")!;
    expect(pessoas(300)).toMatchObject({ origem: "horas", valor: 866.67 }); expect(pessoas(300).nota).toMatch(/custa 300.*não chega para estas horas/);
    expect(pessoas(600)).toMatchObject({ origem: "pessoas", valor: 600 });
    // muito acima: só se desconfia quando a pessoa se divide por vários edifícios
    expect(pessoas(2000)).toMatchObject({ origem: "pessoas", valor: 2000 });
    expect(pessoas(2000, { repartido: true })).toMatchObject({ origem: "horas", valor: 866.67 });
    // falta um salário: continua por saber
    expect(um(dados({ rotinas: r, pessoas: gente([{ custo: 300, sem_custo: 1 }]) })).certeza).toBe("porsaber");
  });
  it("um subcontratado que faz o serviço dispensa saber as pessoas", () => {
    const d = { contratos: [contrato({ titulo: "Manutenção do AVAC" })], rotinas: [rotina({ servico: "manutencao" })] };
    expect(um(dados({ ...d, custos: [custo({ servico: "manutencao", valor: 300, faz_tudo: true })] }))).toMatchObject({ custo: 300, margem: 700, certeza: "certo", falta: [] });
    // um extra soma-se às horas da nossa gente e, sem horas, não chega para saber a margem
    expect(um(dados({ ...d, custos: [custo({ servico: "manutencao", valor: 300 })] })).linhas.map((l) => l.tipo)).toEqual(["fora", "pessoas"]);
    expect(um(dados({ contratos: d.contratos, custos: [custo({ valor: 300 })] })).falta).toEqual(["quem faz a manutenção"]);
  });
  it("falta um salário, a periodicidade ou o valor: não se inventa a margem", () => {
    expect(um(dados({ pessoas: gente([{ sem_custo: 2 }]) }))).toMatchObject({ certeza: "porsaber", falta: ["o salário de 2 pessoas"], pct: null });
    expect(um(dados({ contratos: [contrato({ periodicidade_pagamento: null })], custos: [custo()] })).falta).toContain("de quanto em quanto tempo paga");
    expect(um(dados({ contratos: [contrato({ valor_avenca: null })] })).falta).toContain("o valor da avença");
  });
  it("só contam contratos ativos, e entram os que começam nos próximos dois meses", () => {
    const m = fazerMapa(dados({ contratos: [contrato({ id: "1", cliente_id: "fim", data_fim: "2026-12-01" }), contrato({ id: "2", cliente_id: "rasc", estado: "rascunho" }), contrato({ id: "3", cliente_id: "jan", data_inicio: "2027-01-04" }), contrato({ id: "4", cliente_id: "abr", data_inicio: "2027-04-01" })] }));
    expect(m.clientes.map((c) => c.id)).toEqual(["jan"]);
  });
  it("a avença e os custos passam todos a mês", () => {
    expect([porMes({ valor: 1200, cada: "ano" }), porMes({ valor: 300, cada: "trimestre" }), porMes({ valor: 60, cada: "semestre" })]).toEqual([100, 100, 10]);
    expect(um(dados({ contratos: [contrato({ valor_avenca: 3000, periodicidade_pagamento: "trimestral" })] })).avenca).toBe(1000);
  });
  it("numa só empresa, o que não diz de que serviço é divide-se pelo peso da avença", () => {
    const d = dados({ contratos: [contrato({ titulo: "Avença", linhas: [{ servico: "limpeza", valor: 750 }, { servico: "manutencao", valor: 250 }] })], custos: [custo({ valor: 100 }), custo({ id: "y", servico: "limpeza", valor: 40, tipo: "pessoas" })] });
    const c = um(d, "limpeza");
    expect(c.avenca).toBe(750); expect(c.linhas.find((l) => l.nome === "Elevadores" && l.tipo === "fora")!.valor).toBe(75); expect(um(d).avenca).toBe(1000);
  });
});

describe("o mapa inteiro", () => {
  const d = dados({
    contratos: [contrato({ id: "1", cliente_id: "a" }), contrato({ id: "2", cliente_id: "b", valor_avenca: 500 }), contrato({ id: "3", cliente_id: "c", valor_avenca: 2000 })],
    custos: [custo({ faz_tudo: true, valor: 800 }), custo({ id: "2", cliente_id: "b", faz_tudo: true, valor: 600 }), custo({ id: "e", cliente_id: null, tipo: "outro", nome: "Renda", valor: 1200, cada: "ano" })],
    pessoas: gente([], { estrutura: { custo: 3000, pessoas: 2 }, sem_lugar: { custo: 900, pessoas: 1 } }),
  });
  it("a margem é só de quem se sabe tudo, e os outros dizem-se à parte", () => {
    const m = fazerMapa(d);
    expect(m.sabidos).toMatchObject({ n: 2, avenca: 1500, custo: 1400, margem: 100, estimados: 0 }); expect(m.porSaber).toEqual({ n: 1, avenca: 2000 }); expect(m.avenca).toBe(3500);
  });
  it("a estrutura junta o escrito, a equipa da casa e quem não tem edifício; numa só empresa não aparece", () => {
    const m = fazerMapa(d);
    expect(m.estrutura.map((l) => l.valor)).toEqual([3000, 900, 100]); expect(m.custoEstrutura).toBe(4000); expect(fazerMapa(d, "limpeza").estrutura).toEqual([]);
    expect(fazerMapa({ ...d, custos: [custo({ cliente_id: null, tipo: "pessoas", valor: 2500 })] }).estrutura.map((l) => l.valor)).toEqual([2500, 900]);
  });
  it("a demonstração não conta", () => { expect(fazerMapa({ ...d, semContar: new Set(["c"]) })).toMatchObject({ avenca: 1500, porSaber: { n: 0, avenca: 0 } }); });
  it("cores, filtros e ordem: a pior margem primeiro e o que falta no fim", () => {
    const l = ordenar(fazerMapa(d).clientes, "margem", (x) => x);
    expect(l.map((c) => c.id)).toEqual(["b", "a", "c"]); expect(l.map((c) => corDoCliente(c, 30))).toEqual(["alerta", "aviso", "neutro"]); expect(corDoCliente(l[1]!, 15)).toBe("ok");
    expect(l.filter((c) => cabeEm(c, "abaixo", 30))).toHaveLength(2); expect(l.filter((c) => cabeEm(c, "porsaber", 30))).toHaveLength(1);
  });
  it("diz quanto falta para o objetivo", () => {
    const [b, a, c] = ordenar(fazerMapa(d).clientes, "margem", (x) => x);
    expect(paraOObjetivo(a!, 30)).toEqual({ preco: 1142.86, subir: 142.86, cortar: 100 }); expect(paraOObjetivo(b!, 30)!.cortar).toBe(250); expect(paraOObjetivo(c!, 30)).toBeNull(); expect(paraOObjetivo(a!, 15)).toBeNull();
  });
  it("o Excel leva uma linha por cliente e não inventa a margem que falta", () => {
    const x = paraExcel(fazerMapa(d), (i) => i.toUpperCase());
    expect(x.linhas).toHaveLength(3); expect(x.linhas[0]!.length).toBe(x.colunas.length); expect(x.linhas[0]).toEqual(["C", 2000, 0, 0, 0, 0, 0, 0, 0, null, null, "Por saber", "quem faz a limpeza"]);
  });
});

describe("as peças", () => {
  it("o mosaico enche o retângulo, sem sobrepor, com a área de cada valor", () => {
    const l = mosaico([500, 300, 100, 50, 30, 20, 0].map((valor, i) => ({ id: String(i), valor })), 2);
    expect(l).toHaveLength(6); expect(l.reduce((s, a) => s + a.w * a.h, 0)).toBeCloseTo(1e4, 3); expect((l[0]!.w * l[0]!.h) / 1e4).toBeCloseTo(0.5, 6);
    for (const [i, a] of l.entries()) { expect(a.x + a.w).toBeLessThanOrEqual(100.001); expect(a.y + a.h).toBeLessThanOrEqual(100.001); for (const b of l.slice(i + 1)) expect(Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0.001 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0.001).toBe(false); }
    expect(mosaico([], 2)).toEqual([]);
  });
  it("o título de um contrato em papel diz o serviço, se só falar de um", () => { expect([servicoDoTitulo("Limpeza de vidros"), servicoDoTitulo("Portaria (contrato 2)"), servicoDoTitulo("Limpeza e manutenção"), servicoDoTitulo("Avença")]).toEqual(["limpeza", "concierge", null, null]); });
  it("lê valores à portuguesa e recusa o resto", () => { expect(["1.234,50", "1234.5", "1 234,5 €", "1.200", "12,5"].map(lerValor)).toEqual([1234.5, 1234.5, 1234.5, 1200, 12.5]); expect(["", "abc", "-5", "1,2,3"].map(lerValor)).toEqual([null, null, null, null]); });
  it("o formulário diz o que falta e parte do valor de uma conta automática", () => {
    const f = formCusto(null, "2026-12-28"); expect(f.desde).toBe("2026-12-01"); expect(erroCusto(f)).toMatch(/Falta dizer/); expect(erroCusto({ ...f, nome: "x", valor: "a" })).toMatch(/valor/); expect(erroCusto({ ...f, nome: "x", valor: "0" })).toMatch(/maior do que zero/); expect(erroCusto({ ...f, nome: "x", valor: "10", ate: "2026-01-01" })).toMatch(/fim é antes/); expect(erroCusto({ ...f, nome: "x", valor: "10" })).toBeNull();
    const l = um(dados({ rotinas: [rotina()] })).linhas.find((x) => x.tipo === "pessoas")!; expect(formDaLinha(l, "2026-12-28")).toMatchObject({ tipo: "pessoas", servico: "limpeza", nome: "Equipa", valor: String(l.valor).replace(".", ",") });
  });
});
