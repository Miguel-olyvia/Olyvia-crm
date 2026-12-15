// A comparacao com o mes anterior do «Fecho do mes guiado»: limiar (5-30 %, 10 % por omissao), exclusao dos subsidios de ferias e
// de Natal (o de alimentacao fica), e so com o mes anterior FECHADO.
import { describe, expect, it } from "vitest";
import {
  LIMIAR_OMISSAO,
  abreSemSubsidios,
  brutoComparavel,
  compararMeses,
  estadoDaComparacao,
  limiarValido,
  mesAnterior,
  mesPagaSubsidios,
  ondeMudou,
  ordenarComparacao,
  totalComparavel,
  type ResultadoComparado,
} from "./comparacao";

const r = (extra: Partial<ResultadoComparado> = {}): ResultadoComparado => ({
  baseMes: 1000,
  totalCodigosAutomaticos: 0,
  descontoFaltas: 0,
  subsidioAlimentacao: 100,
  subsidioFerias: 0,
  subsidioNatal: 0,
  totalRegras: 0,
  lancamentosPontuais: 0,
  totalBrutoEstimado: 1100,
  ...extra,
});
const mapa = (entradas: Record<string, ResultadoComparado>) => new Map(Object.entries(entradas));

describe("limiar", () => {
  it("10 % por omissao, sempre inteiro entre 5 e 30", () => {
    expect(LIMIAR_OMISSAO).toBe(10);
    expect(limiarValido(2)).toBe(5);
    expect(limiarValido(45)).toBe(30);
    expect(limiarValido(12.4)).toBe(12);
    expect(limiarValido(Number.NaN)).toBe(10);
  });

  it("destaca a partir do limiar (inclusive), nos dois sentidos; abaixo nao", () => {
    const linhas = compararMeses({
      anterior: mapa({ a: r(), b: r(), c: r(), d: r() }),
      atual: mapa({ a: r({ totalBrutoEstimado: 1210 }), b: r({ totalBrutoEstimado: 990 }), c: r({ totalBrutoEstimado: 1199 }), d: r() }),
      ignorarSubsidios: false,
      limiar: 10,
    });
    const de = (id: string) => linhas.find((l) => l.pessoaId === id)!;
    expect(de("a")).toMatchObject({ destaque: true, diferenca: 110 });
    expect(de("a").variacaoPct).toBeCloseTo(10);
    expect(de("b").destaque).toBe(true);
    expect(de("c").destaque).toBe(false);
    expect(de("d")).toMatchObject({ destaque: false, diferenca: 0, ondeMudou: null });
  });

  it("mudar o limiar muda so o realce", () => {
    const args = { anterior: mapa({ a: r() }), atual: mapa({ a: r({ totalBrutoEstimado: 1199 }) }), ignorarSubsidios: false };
    expect(compararMeses({ ...args, limiar: 5 })[0].destaque).toBe(true);
    expect(compararMeses({ ...args, limiar: 30 })[0].destaque).toBe(false);
  });

  it("quem so existe num dos meses nao tem variacao nem destaque", () => {
    const linhas = compararMeses({ anterior: mapa({ saiu: r() }), atual: mapa({ entrou: r() }), ignorarSubsidios: false, limiar: 10 });
    expect(linhas.find((l) => l.pessoaId === "entrou")).toMatchObject({ presenca: "so_atual", anterior: null, variacaoPct: null, destaque: false });
    expect(linhas.find((l) => l.pessoaId === "saiu")).toMatchObject({ presenca: "so_anterior", atual: null, variacaoPct: null, destaque: false });
  });

  it("sem valor (sem retribuicao) nao conta como zero", () => {
    const [l] = compararMeses({ anterior: mapa({ a: r() }), atual: mapa({ a: r({ totalBrutoEstimado: null }) }), ignorarSubsidios: false, limiar: 10 });
    expect(l).toMatchObject({ atual: null, diferenca: null, variacaoPct: null, destaque: false });
  });

  it("ordena as fora do normal primeiro, depois pela maior variacao", () => {
    const linhas = compararMeses({
      anterior: mapa({ a: r(), b: r(), c: r() }),
      atual: mapa({ a: r({ totalBrutoEstimado: 1120 }), b: r({ totalBrutoEstimado: 1400 }), c: r({ totalBrutoEstimado: 1101 }) }),
      ignorarSubsidios: false,
      limiar: 10,
    });
    expect(ordenarComparacao(linhas, (id) => id).map((l) => l.pessoaId)).toEqual(["b", "a", "c"]);
  });
});

describe("subsidios de ferias e de Natal", () => {
  const comFerias = r({ subsidioFerias: 1000, totalBrutoEstimado: 2100 });

  it("ignorar tira ferias e Natal mas deixa o subsidio de alimentacao", () => {
    expect(brutoComparavel(comFerias, true)).toBe(1100);
    expect(brutoComparavel(r({ subsidioNatal: 500, totalBrutoEstimado: 1600 }), true)).toBe(1100);
    expect(brutoComparavel(comFerias, false)).toBe(2100);
    // O de alimentacao nunca sai: 1100 = base 1000 + alimentacao 100.
    expect(brutoComparavel(r(), true)).toBe(1100);
  });

  it("a exclusao aplica-se aos dois meses: o mes do subsidio deixa de parecer fora do normal", () => {
    const args = { anterior: mapa({ a: r() }), atual: mapa({ a: comFerias }), limiar: 10 };
    expect(compararMeses({ ...args, ignorarSubsidios: false })[0].destaque).toBe(true);
    expect(compararMeses({ ...args, ignorarSubsidios: true })[0]).toMatchObject({ destaque: false, diferenca: 0 });
    // E o mes a seguir ao subsidio (pago no anterior) tambem.
    expect(compararMeses({ anterior: mapa({ a: comFerias }), atual: mapa({ a: r() }), limiar: 10, ignorarSubsidios: true })[0].diferenca).toBe(0);
    expect(totalComparavel([comFerias, r()], true)).toBe(2200);
  });

  it("onde mudou: a coluna com a maior diferenca; os subsidios ignorados nao contam", () => {
    expect(ondeMudou(r(), r({ descontoFaltas: 80, totalBrutoEstimado: 1020 }), false)).toBe("faltas");
    expect(ondeMudou(r(), comFerias, false)).toBe("subsidios");
    expect(ondeMudou(r(), comFerias, true)).toBeNull();
  });

  it("o mes paga os subsidios: com periodo pela decisao da base; sem periodo pelo mes da configuracao (se ligada)", () => {
    expect(mesPagaSubsidios(6, { pagaFerias: true, pagaNatal: false }, null)).toBe(true);
    expect(mesPagaSubsidios(6, { pagaFerias: false, pagaNatal: false }, { ativoDesde: "2026-01-01", feriasMes: 6, natalMes: 11 })).toBe(false);
    expect(mesPagaSubsidios(11, null, { ativoDesde: "2026-01-01", feriasMes: 6, natalMes: 11 })).toBe(true);
    expect(mesPagaSubsidios(7, null, { ativoDesde: "2026-01-01", feriasMes: 6, natalMes: 11 })).toBe(false);
    expect(mesPagaSubsidios(6, null, { ativoDesde: null, feriasMes: 6, natalMes: 11 })).toBe(false);
    expect(mesPagaSubsidios(6, null, null)).toBe(false);
  });

  it("abre sem os subsidios quando este mes os paga ou o anterior os pagou; senao abre com eles", () => {
    expect(abreSemSubsidios(true, [r()])).toBe(true);
    expect(abreSemSubsidios(false, [r({ subsidioNatal: 300, totalBrutoEstimado: 1400 })])).toBe(true);
    expect(abreSemSubsidios(false, [r()])).toBe(false);
  });
});

describe("so com o mes anterior fechado", () => {
  const base = {
    atualRecusado: false,
    atualSemValores: false,
    periodoAnterior: { loading: false, recusado: false, periodo: { estado: "fechado" } },
    leituraAnterior: { estado: "ok" as const, antesDoRegisto: false },
  };

  it("janeiro compara com dezembro do ano anterior", () => {
    expect(mesAnterior(2027, 1)).toEqual({ ano: 2026, mes: 12 });
    expect(mesAnterior(2026, 12)).toEqual({ ano: 2026, mes: 11 });
  });

  it("anterior aberto ou inexistente: nao ha comparacao", () => {
    expect(estadoDaComparacao({ ...base, periodoAnterior: { loading: false, recusado: false, periodo: { estado: "aberto" } }, leituraAnterior: { estado: "inactivo", antesDoRegisto: false } })).toBe("sem_anterior");
    expect(estadoDaComparacao({ ...base, periodoAnterior: { loading: false, recusado: false, periodo: null }, leituraAnterior: { estado: "inactivo", antesDoRegisto: false } })).toBe("sem_anterior");
  });

  it("sem permissao (resultados ou retribuicoes): recusado, nunca zeros", () => {
    expect(estadoDaComparacao({ ...base, leituraAnterior: { estado: "recusado", antesDoRegisto: false } })).toBe("recusado");
    expect(estadoDaComparacao({ ...base, atualRecusado: true })).toBe("recusado");
    expect(estadoDaComparacao({ ...base, periodoAnterior: { loading: false, recusado: true, periodo: null } })).toBe("recusado");
  });

  it("fechado antes do registo: sem valores gravados; erro e a carregar dizem-se a parte", () => {
    expect(estadoDaComparacao({ ...base, leituraAnterior: { estado: "ok", antesDoRegisto: true } })).toBe("antes_do_registo");
    expect(estadoDaComparacao({ ...base, leituraAnterior: { estado: "erro", antesDoRegisto: false } })).toBe("erro");
    expect(estadoDaComparacao({ ...base, leituraAnterior: { estado: "a_carregar", antesDoRegisto: false } })).toBe("a_carregar");
    expect(estadoDaComparacao({ ...base, atualSemValores: true })).toBe("sem_valores");
    expect(estadoDaComparacao(base)).toBe("ok");
  });
});
