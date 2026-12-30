import { describe, expect, it } from "vitest";
import { feriadosPorAno } from "@/lib/bms/feriados";
import { rotinasDoContrato } from "../../contratos/planoServico";
import { detalheDoServico } from "../regrasDetalhe";
import { custoDe, ditosDoPosto, feriadosDoPosto, horasPorMes, itemPublico, lerDitos, orcamentoNovo, pesaNoPreco, podeParar, postoNovo, precoDe, type ItemOrc } from "./contas";

const o = { ...orcamentoNovo({ titulo: "Sede", servicos: ["concierge"], valor: null, levantado: null, precos: { taxas: { concierge: 10 }, ritmo: 250, margem: 0 }, hoje: "2026-12-30" }), data_inicio: "2027-01-01" };
// das 9h às 18h, nos dias úteis: 9 h de presença e 8 h pagas com a pausa
const posto = (d: Partial<ItemOrc> = {}): ItemOrc => ({ ...postoNovo(0, "Portaria"), min: 540, rotina: { freq: "diaria", dias: [1, 2, 3, 4, 5], hora: "09:00" }, almoco: true, feriados: undefined, ...d });
const DIAS = (5 * 52) / 12;

describe("a portaria à hora de almoço e nos feriados", () => {
  it("conta os feriados que calham nos dias do posto", () => {
    // em 2027: 1 jan (sex), 26 mar (sex), 27 mai (qui), 10 jun (qui), 5 out (ter), 1 nov (seg), 1 dez (qua), 8 dez (qua)
    expect(feriadosPorAno("2027-01-01", [1, 2, 3, 4, 5])).toBe(8);
    expect(feriadosPorAno("2027-01-01", [1, 2, 3, 4, 5, 6, 7])).toBe(13);
    expect(feriadosPorAno("2027-07-01", [1, 2, 3, 4, 5, 6, 7])).toBe(13);
  });
  it("sem almoço, tira uma hora por dia", () => {
    expect(horasPorMes(o, posto())).toBeCloseTo(DIAS * 9, 6);
    expect(horasPorMes(o, posto({ almoco: false }))).toBeCloseTo(DIAS * 8, 6);
    expect(pesaNoPreco(o, posto({ almoco: false }), "almoco")).toBeCloseTo(DIAS * 10, 1);
    expect(horasPorMes(o, posto({ almoco: false, qtd: 2 }))).toBeCloseTo(DIAS * 16, 6);
  });
  it("sem feriados não se pagam; com feriados paga-se a dobrar; por dizer fica como estava", () => {
    const normal = DIAS * 9 * 10, dia = (8 / 12) * 9 * 10;
    expect(custoDe(o, posto())).toBeCloseTo(normal, 1);
    expect(custoDe(o, posto({ feriados: false }))).toBeCloseTo(normal - dia, 1);
    expect(custoDe(o, posto({ feriados: true }))).toBeCloseTo(normal + dia, 1);
    expect(custoDe({ ...o, acrescimoFeriado: 50 }, posto({ feriados: true }))).toBeCloseTo(normal + dia / 2, 1);
    expect(pesaNoPreco(o, posto(), "feriados")).toBeCloseTo(2 * dia, 1);
  });
  it("os dois juntos: a pausa também conta no feriado", () => {
    expect(custoDe(o, posto({ almoco: false, feriados: true }))).toBeCloseTo((DIAS + 8 / 12) * 8 * 10, 1);
  });
  it("o preço escrito à mão não muda, mas o peso continua a ver-se", () => {
    const i = posto({ preco: 3000, almoco: false });
    expect(precoDe(o, i)).toBe(3000); expect(pesaNoPreco(o, i, "almoco")).toBeCloseTo(DIAS * 10, 1);
  });
  it("não há pausa em turnos curtos nem num posto de 24 horas, nem fora dos postos", () => {
    expect([240, 300, 301, 720, 1440].map((min) => podeParar({ tipo: "posto", min }))).toEqual([false, false, true, true, false]);
    expect(horasPorMes(o, posto({ min: 240, almoco: false }))).toBeCloseTo(DIAS * 4, 6);
    expect(feriadosDoPosto(o, { tipo: "area", rotina: posto().rotina })).toBe(0);
  });
  it("o cliente lê o que ficou combinado, e volta a ler-se do contrato", () => {
    const i = posto({ almoco: false, feriados: false, detalhe: "Entrada principal" }), p = itemPublico(o, i, "itens");
    expect(p.detalhe).toBe("Com 1 hora de pausa para almoço. Não inclui feriados. Entrada principal");
    expect(lerDitos(p.detalhe)).toEqual({ almoco: false, feriados: false, resto: "Entrada principal" });
    expect(lerDitos("Inclui feriados")).toEqual({ feriados: true, resto: "" });
    expect(lerDitos("Entrada principal")).toEqual({ resto: "Entrada principal" });
    expect(ditosDoPosto(posto({ almoco: undefined }))).toEqual([]);
    expect(detalheDoServico({ servico: "concierge", itens: [p] }).factos).toContainEqual({ rotulo: "por semana", valor: "40 h" });
  });
  it("o plano de serviço leva a pausa e os feriados do contrato", () => {
    const plano = (d: Partial<ItemOrc>) => rotinasDoContrato({ contratoId: "k", linhas: [{ servico: "concierge", descricao: "", valor: 1, itens: [itemPublico(o, posto(d), "itens")] }], edificio: { id: "e", nome: "Sede" }, ativos: [], rotinas: [], inicio: "2027-01-04" }).rotinas[0]!;
    expect(plano({ almoco: false, feriados: false })).toMatchObject({ feriados: false, pausa_min: 60, duracao_min: 540 });
    expect(plano({ almoco: true, feriados: true })).not.toHaveProperty("feriados");
    expect(plano({ almoco: true, feriados: true })).not.toHaveProperty("pausa_min");
  });
});
