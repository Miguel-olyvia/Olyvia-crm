// P2: a forma de aquisicao ganha a modalidade (compra, permuta, oferta / renting, leasing, comodato). Zero so e aceite numa oferta (valor de
// compra) e num comodato (renda), e um comodato tem sempre renda zero. O formulario, a previa e a conta aceitam esses zeros e so esses.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { amortizadoAte, quotaDoMes, rendaDoMes, valorDoAtivoNoMes, type AtivoAlugadoConta, type AtivoCompradoConta } from "./contaAtivo";
import { previaDaConta } from "./previaAtivo";
import { argumentosDoAtivo, validarAtivo, type CamposAtivo } from "./validarAtivo";
import { valorAtual } from "./valorAtivo";

const COMPRADO: CamposAtivo = {
  grupo: "pessoa", nome: "Portátil", tipo: "portatil", catEquipamentoId: "", codigo: "", numSerie: "", dataCompra: "2026-03-01", valorCompra: "1200",
  valorResidual: "", vidaMeses: "36", manutencaoAno: "", centroCustoId: "", localizacao: "", notas: "", forma: "comprado", vidaOrigem: "manual",
  vidaCatalogoMeses: null, rendaMensal: "", inicioAluguer: "", fimAluguer: "", armazemId: "",
};
const ALUGADO: CamposAtivo = {
  ...COMPRADO, forma: "alugado", valorCompra: "", dataCompra: "", vidaMeses: "", rendaMensal: "450", inicioAluguer: "2026-01-01",
};

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-06-15T12:00:00")); });
afterEach(() => vi.useRealTimers());

describe("validarAtivo: zero só numa oferta (compra) e num comodato (renda)", () => {
  it("o valor de compra zero falha sem modalidade, em compra e em permuta; passa numa oferta", () => {
    expect(validarAtivo({ ...COMPRADO, valorCompra: "0" }).valorCompra).toBeDefined();
    expect(validarAtivo({ ...COMPRADO, valorCompra: "0", modalidade: "compra" }).valorCompra).toBeDefined();
    expect(validarAtivo({ ...COMPRADO, valorCompra: "0", modalidade: "permuta" }).valorCompra).toBeDefined();
    expect(validarAtivo({ ...COMPRADO, valorCompra: "0", modalidade: "oferta" })).toEqual({});
  });

  it("negativo nunca passa, nem numa oferta; uma oferta com valor (de mercado) também passa", () => {
    expect(validarAtivo({ ...COMPRADO, valorCompra: "-1", modalidade: "oferta" }).valorCompra).toBeDefined();
    expect(validarAtivo({ ...COMPRADO, valorCompra: "250", modalidade: "oferta" })).toEqual({});
  });

  it("uma oferta a zero tem residual zero (o residual não passa da compra)", () => {
    expect(validarAtivo({ ...COMPRADO, valorCompra: "0", modalidade: "oferta", valorResidual: "5" }).residual).toBeDefined();
  });

  it("a renda zero falha sem modalidade e em renting e leasing; passa num comodato", () => {
    expect(validarAtivo({ ...ALUGADO, rendaMensal: "0" }).renda).toBeDefined();
    expect(validarAtivo({ ...ALUGADO, rendaMensal: "0", modalidade: "renting" }).renda).toBeDefined();
    expect(validarAtivo({ ...ALUGADO, rendaMensal: "0", modalidade: "leasing" }).renda).toBeDefined();
    expect(validarAtivo({ ...ALUGADO, rendaMensal: "0", modalidade: "comodato" })).toEqual({});
  });

  it("um comodato tem sempre renda zero: com renda maior o erro é o da renda do comodato", () => {
    expect(validarAtivo({ ...ALUGADO, rendaMensal: "10", modalidade: "comodato" }).renda).toBe("ativos.val.rendaComodato");
  });

  it("uma modalidade que não é da forma (um renting num comprado, uma compra num alugado) é um erro da modalidade", () => {
    expect(validarAtivo({ ...COMPRADO, modalidade: "renting" }).modalidade).toBe("ativos.val.modalidade");
    expect(validarAtivo({ ...ALUGADO, modalidade: "compra" }).modalidade).toBe("ativos.val.modalidade");
    expect(validarAtivo({ ...COMPRADO, modalidade: "permuta" }).modalidade).toBeUndefined();
    expect(validarAtivo({ ...ALUGADO, modalidade: "leasing" }).modalidade).toBeUndefined();
  });

  it("o serviço nunca se aluga: uma forma «alugado» que sobrou num serviço não deixa passar uma modalidade de alugado", () => {
    const servico: CamposAtivo = { ...COMPRADO, grupo: "servico", tipo: "", catEquipamentoId: "c1", vidaMeses: "", forma: "alugado" };
    expect(validarAtivo({ ...servico, modalidade: "comodato" }).modalidade).toBe("ativos.val.modalidade");
    expect(validarAtivo({ ...servico, modalidade: "leasing" }).modalidade).toBe("ativos.val.modalidade");
    expect(validarAtivo({ ...servico, modalidade: "oferta" }).modalidade).toBeUndefined();
  });

  it("sem modalidade tudo se valida como antes (compra por omissão): quem não escolhe nada não vê erro novo", () => {
    expect(validarAtivo(COMPRADO)).toEqual({});
    expect(validarAtivo(ALUGADO)).toEqual({});
  });

  it("uma máquina de serviço (nunca alugada) valida-se como comprada, mesmo com a forma «alugado» esquecida, desde que não traga modalidade de aluguer", () => {
    const servico: CamposAtivo = { ...COMPRADO, grupo: "servico", tipo: "", catEquipamentoId: "c1", vidaMeses: "", forma: "alugado", valorCompra: "100" };
    expect(validarAtivo(servico)).toEqual({});
    // Uma modalidade de aluguer esquecida é um erro da modalidade (o ecrã limpa-a ao passar a serviço), nunca um comodato num serviço.
    expect(validarAtivo({ ...servico, modalidade: "comodato" })).toEqual({ modalidade: "ativos.val.modalidade" });
  });
});

describe("argumentosDoAtivo: p_detalhes só quando a modalidade mudou", () => {
  it("sem modalidade, os argumentos são os de sempre (sem p_detalhes)", () => {
    expect("p_detalhes" in argumentosDoAtivo(COMPRADO)).toBe(false);
    expect("p_detalhes" in argumentosDoAtivo({ ...COMPRADO, modalidade: "", modalidadeInicial: "" })).toBe(false);
  });

  it("ao criar, uma modalidade escolhida vai em p_detalhes, e o valor zero de uma oferta segue como 0", () => {
    const a = argumentosDoAtivo({ ...COMPRADO, valorCompra: "0", modalidade: "oferta" });
    expect(a.p_detalhes).toEqual({ modalidade: "oferta" });
    expect(a.p_valor_compra).toBe(0);
  });

  it("ao editar, igual à de abertura não vai; diferente vai; voltar à omissão limpa-a com null", () => {
    expect("p_detalhes" in argumentosDoAtivo({ ...COMPRADO, modalidade: "oferta", modalidadeInicial: "oferta" })).toBe(false);
    expect(argumentosDoAtivo({ ...COMPRADO, modalidade: "permuta", modalidadeInicial: "oferta" }).p_detalhes).toEqual({ modalidade: "permuta" });
    expect(argumentosDoAtivo({ ...COMPRADO, modalidade: "", modalidadeInicial: "oferta" }).p_detalhes).toEqual({ modalidade: null });
  });

  it("o comodato segue com renda 0", () => {
    const a = argumentosDoAtivo({ ...ALUGADO, rendaMensal: "0", modalidade: "comodato" });
    expect(a.p_renda_mensal).toBe(0);
    expect(a.p_detalhes).toEqual({ modalidade: "comodato" });
  });

  it("uma modalidade que ficou de uma forma que já não é a escolhida não segue", () => {
    expect("p_detalhes" in argumentosDoAtivo({ ...COMPRADO, modalidade: "comodato" })).toBe(false);
  });
});

describe("previaDaConta com custo zero", () => {
  it("uma oferta a zero e um comodato a zero dizem «sem custo» em vez de «perde 0,00 € por mês»", () => {
    expect(previaDaConta({ ...COMPRADO, valorCompra: "0", modalidade: "oferta" })).toEqual({ tipo: "semCusto", motivo: "oferta" });
    expect(previaDaConta({ ...ALUGADO, rendaMensal: "0", modalidade: "comodato" })).toEqual({ tipo: "semCusto", motivo: "comodato" });
  });

  it("zero sem a modalidade certa continua sem prévia (o formulário diz porquê no campo)", () => {
    expect(previaDaConta({ ...COMPRADO, valorCompra: "0" })).toBeNull();
    expect(previaDaConta({ ...ALUGADO, rendaMensal: "0", modalidade: "renting" })).toBeNull();
  });

  it("uma oferta com valor continua a ter a prévia do comprado", () => {
    expect(previaDaConta({ ...COMPRADO, valorCompra: "360", modalidade: "oferta" })).toMatchObject({ tipo: "comprado", quota: 10, meses: 36 });
  });
});

describe("a conta com custo zero (quota 0 numa oferta, renda 0 num comodato)", () => {
  const oferta: AtivoCompradoConta = { forma: "comprado", valorCompra: 0, valorResidual: 0, dataCompra: "2027-01-05", vidaMeses: 36, desativadoEm: null };
  const comodato: AtivoAlugadoConta = { forma: "alugado", rendaMensal: 0, inicioAluguer: "2026-01-01", fimAluguer: null, desativadoEm: null };

  it("uma oferta a zero não amortiza nada em mês nenhum", () => {
    for (const mes of ["2026-12", "2027-01", "2028-06", "2029-12", "2031-01"]) {
      expect(quotaDoMes(oferta, mes)).toBe(0);
      expect(valorDoAtivoNoMes(oferta, mes)).toBe(0);
    }
    expect(amortizadoAte(oferta, "2029-12")).toBe(0);
    expect(valorAtual({ ...oferta, valorCompra: 0 }, "2028-01")).toBe(0);
  });

  it("um comodato não paga renda em mês nenhum", () => {
    for (const mes of ["2025-12", "2026-01", "2028-06"]) {
      expect(rendaDoMes(comodato, mes)).toBe(0);
      expect(valorDoAtivoNoMes(comodato, mes)).toBe(0);
    }
  });
});
