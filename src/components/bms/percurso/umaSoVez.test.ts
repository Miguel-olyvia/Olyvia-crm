// Um trabalho de uma só vez não é uma avença: não aparece «por mês», não se renova e não se confunde nas contas.
import { describe, expect, it } from "vitest";
import type { Contrato } from "@/lib/bms/tiposOperacao";
import { porLigar, type ContratoCobrado } from "../cobrancas/regrasCobrancas";
import { descreverAvenca } from "../contratos/regrasContratos";
import { avencaPorMes, contasDoMes, type ContratoGestao, type DadosGestao } from "../gestao/contasGestao";
import { contratosAAcabar } from "../gestao/pulsoGestao";
import { MINUTA_BASE, clausulasQueEntram, conferirProposta, escrever, espacosPorResolver, minutaPara, valoresDasVariaveis } from "./contrato/minuta";
import { htmlDoContrato } from "./imprimirContrato";
import { renovacaoDo } from "./regrasHistorico";
import { cadaQuanto, oQueMudou, type ConteudoContrato, type Percurso } from "./regrasPercurso";

const c: ConteudoContrato = {
  empresa: "BMG Services", cliente: { nome: "Escola", nif: null, morada: null }, titulo: "Lavagem de vidros", valor_mes: 300, valor_periodo: 300, iva_taxa: 23, periodicidade: "Única", duracao_meses: 1, data_inicio: "2027-01-12", data_fim: "2027-01-12", condicoes: "Combinado.",
  linhas: [{ servico: "limpeza", descricao: "", valor: 300, itens: [{ nome: "Lavagem de vidros", detalhe: "2 técnicos", qtd: 1, m2: null, valor: 300, freq: null, dias: [], hora: null, min: null, ativos: [] }] }],
};
const contrato = { id: "k", cliente_id: "c", titulo: "Vidros", estado: "ativo", data_inicio: "2027-01-12", data_fim: "2027-01-12", tem_avenca: true, valor_avenca: 300, periodicidade_pagamento: "Única", linhas: c.linhas } as ContratoGestao;

describe("um contrato de uma só vez", () => {
  const partes = { empresa: { nome: "BMG Services", nif: "", morada: "", representante: "" }, cliente: { nome: "Escola", nif: "", morada: "", representante: "" }, edificio: null };
  it("a minuta diz o dia e que se paga uma vez, sem meses nem espaços por preencher", () => {
    const v = valoresDasVariaveis(c, partes), t = escrever(clausulasQueEntram(minutaPara(MINUTA_BASE, true), c.linhas), v);
    const tudo = t.map((x) => `${x.titulo} ${x.texto}`).join("\n");
    expect(tudo).toContain("Paga-se uma só vez");
    expect(tudo).toContain("O trabalho faz-se a 12 de janeiro de 2027");
    expect(tudo).not.toMatch(/por mês|meses|rotina|periodicidade/i);
    for (const x of t) expect(espacosPorResolver(x.texto, v)).toEqual([]);
  });
  it("vários dias dizem-se do primeiro ao último", () => expect(valoresDasVariaveis({ ...c, data_fim: "2027-01-14" }, partes).duracao).toBe("de 12 de janeiro de 2027 a 14 de janeiro de 2027"));
  it("a minuta que a casa mudou fica como está, e a de origem vai e volta", () => {
    const minha = { ...MINUTA_BASE, clausulas: [{ id: "preco", titulo: "Preço", texto: "Paga-se como combinado." }] };
    expect(minutaPara(minha, true)).toEqual(minha);
    expect(minutaPara(minutaPara(MINUTA_BASE, true), false)).toEqual(MINUTA_BASE);
  });
  it("a conferência não fala de rotinas nem de meses", () => expect(conferirProposta(c).map((x) => x.texto).join(" ")).not.toMatch(/rotina|mês|dura/));
  it("a cópia para imprimir também não", () => {
    const h = htmlDoContrato({ contrato: { conteudo: c, assinado_nome: "Ana", assinado_em: "2027-01-05T10:00:00Z" } } as unknown as Percurso);
    expect(h).toContain("Paga uma só vez");
    expect(h).not.toMatch(/por mês|1 mês/);
  });
  it("o que mudou na proposta não diz «por mês»", () => {
    const l = (limpeza: number) => [{ ...c.linhas[0]!, valor: limpeza, itens: [] }, { servico: "manutencao" as const, descricao: "", valor: 50 }];
    const m = oQueMudou({ linhas: l(300), data_inicio: "2027-01-12", duracao_meses: 1, iva_taxa: 23, periodicidade: "Única", valor_mes: 350, meses: 1 } as never, { linhas: l(250), data_inicio: "2027-01-19", data_fim: "2027-01-19", duracao_meses: 1, iva_taxa: 23, periodicidade: "Única", valor_mes: 300, meses: 1 } as never, (d) => d, () => "");
    expect(m.join("\n")).not.toMatch(/por mês| {2}/);
    expect(m).toContain("Passa para 2027-01-19");
  });
});

describe("as contas", () => {
  it("não é avença, não falta ligá-lo às cobranças e não se renova", () => {
    expect(avencaPorMes(contrato)).toBe(0);
    expect(descreverAvenca(contrato as unknown as Contrato)).toMatch(/300,00.*uma só vez/);
    expect(cadaQuanto("Única")).toBe("uma só vez");
    expect(porLigar({ ...contrato, proposta_id: "p", cobranca_desde: null, iva_taxa: 23 } as ContratoCobrado, "2027-01-02")).toBe(false);
    expect(renovacaoDo(contrato, [], "2027-01-10")).toBeNull();
  });
  it("vale inteiro no mês em que se faz, fora das avenças, e não «está a acabar»", () => {
    const d = { hoje: "2027-01-10", contratos: [contrato], tarefas: [], faturas: [], custos: new Map(), estrelas: new Map() } as unknown as DadosGestao;
    const m = contasDoMes(d, "2027-01");
    expect(m.semPrazo).toEqual([]);
    expect(m.total.avencas).toBe(0);
    expect(m.total.receita).toBe(300);
    expect(contasDoMes(d, "2027-02").total.receita).toBe(0);
    expect(contratosAAcabar(d, new Set())).toEqual([]);
  });
});
