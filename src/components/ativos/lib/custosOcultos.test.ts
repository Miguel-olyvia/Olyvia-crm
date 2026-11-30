// P1 do plano dos Ativos: uma resposta SEM as chaves de custo (valor_compra, valor_residual, manutencao_ano, renda_mensal), como a base as
// devolve a quem não tem ativos.custos.view. Ausente quer dizer «sem permissão», nunca 0: nada se calcula com elas e nunca aparece 0 nem NaN.
import { describe, expect, it } from "vitest";
import { depreciacaoMensal, valorAtual, vidaEfetivaMeses } from "./valorAtivo";
import { contaDoAtivo } from "./amortizacaoAtivo";
import { fraseDepreciacao, totaisAtivos, vidaRestante } from "./resumoAtivo";
import { vidaDaLinha } from "./ativosUi";
import { ativoDaLinha, ativoLidoDaResposta, ativosLidosDaResposta, opcoesDaResposta, type Ativo } from "./tipos";

const SEM_CUSTOS = { id: "a1", grupo: "estrutura", tipo: "mobiliario", nome: "Mesa", codigo: "AT-1", data_compra: "2026-01-15", vida_meses: 12, forma_aquisicao: "comprado", estado: "ativo", ligado: false };
const ALUGADO_SEM_CUSTOS = { id: "a2", grupo: "estrutura", tipo: "mobiliario", nome: "Impressora", forma_aquisicao: "alugado", inicio_aluguer: "2026-01-01", fim_aluguer: "2026-12-31", estado: "ativo", ligado: false };

const lido = (l: Record<string, unknown>): Ativo => {
  const a = ativoDaLinha(l);
  if (!a) throw new Error("linha sem ativo");
  return a;
};

describe("ativoDaLinha sem as chaves de custo", () => {
  it("os quatro valores ficam ausentes (null), nunca 0", () => {
    const a = lido(SEM_CUSTOS);
    expect(a.valorCompra).toBeNull();
    expect(a.valorResidual).toBeNull();
    expect(a.manutencaoAno).toBeNull();
    expect(a.rendaMensal).toBeNull();
  });

  it("um alugado sem custos continua legível (as datas do contrato não são custos) e fica sem renda", () => {
    const a = lido(ALUGADO_SEM_CUSTOS);
    expect(a.forma).toBe("alugado");
    expect(a.rendaMensal).toBeNull();
    expect(a.inicioAluguer).toBe("2026-01-01");
    expect(a.fimAluguer).toBe("2026-12-31");
  });

  it("com as chaves, os valores lêem-se como antes (0 verdadeiro continua a ser 0)", () => {
    const a = lido({ ...SEM_CUSTOS, valor_compra: "1200.00", valor_residual: 0, manutencao_ano: "40" });
    expect(a.valorCompra).toBe(1200);
    expect(a.valorResidual).toBe(0);
    expect(a.manutencaoAno).toBe(40);
  });
});

describe("as contas com os valores ausentes", () => {
  it("não há conta, valor atual, depreciação nem vida efetiva (nada de NaN)", () => {
    const a = lido(SEM_CUSTOS);
    expect(contaDoAtivo(a)).toBeNull();
    expect(valorAtual(a, "2026-06")).toBeNull();
    expect(depreciacaoMensal(a)).toBeNull();
    expect(vidaEfetivaMeses(a)).toBeNull();
    expect(vidaRestante(a, "2026-06")).toBeNull();
    expect(vidaDaLinha(a, "2026-06")).toEqual({ tipo: "semTempo", pct: null });
    expect(fraseDepreciacao(a, "2026-06")).toEqual({ chave: "semVida" });
  });

  it("um alugado sem renda também não tem conta", () => {
    expect(contaDoAtivo(lido(ALUGADO_SEM_CUSTOS))).toBeNull();
  });

  it("os totais de uma lista sem custos não têm NaN nem Infinity, e a quantidade conta", () => {
    const t = totaisAtivos([lido(SEM_CUSTOS), lido(ALUGADO_SEM_CUSTOS)], "2026-06");
    for (const [k, v] of Object.entries(t)) expect(Number.isFinite(v), k).toBe(true);
    expect(t.quantidade).toBe(2);
    expect(t.valorAtual).toBe(0);
    expect(t.rendaMensal).toBe(0);
  });
});

describe("a resposta de rpc_ativos_listar", () => {
  const raiz = (extra: Record<string, unknown>) => ({ servico: [], estrutura: [SEM_CUSTOS], pessoa: { ativos: [], rh_oculto: false }, centros_custo: [], pode_ver_armazens: false, truncado: false, ...extra });

  it("pode_ver_custos falso: podeVerCustos falso e os ativos sem valores", () => {
    const d = ativosLidosDaResposta(raiz({ pode_ver_custos: false }));
    expect(d.podeVerCustos).toBe(false);
    expect(d.estrutura[0].valorCompra).toBeNull();
  });

  it("pode_ver_custos verdadeiro, ou a chave ausente (a base antiga): vê os custos", () => {
    expect(ativosLidosDaResposta(raiz({ pode_ver_custos: true })).podeVerCustos).toBe(true);
    expect(ativosLidosDaResposta(raiz({})).podeVerCustos).toBe(true);
  });

  it("uma resposta vazia ou estranha não rebenta e vê os custos por omissão", () => {
    expect(ativosLidosDaResposta(null).podeVerCustos).toBe(true);
  });
});

describe("as respostas de rpc_ativo_ler e rpc_ativos_opcoes sem custos", () => {
  it("o ativo lido sem custos tem os valores ausentes", () => {
    const a = ativoLidoDaResposta({ ...SEM_CUSTOS, pode_ver_custos: false, ocupacoes: [] });
    expect(a?.valorCompra).toBeNull();
    expect(a?.valorResidual).toBeNull();
  });

  it("as opções sem compra nem residual do catálogo ficam null, nunca 0", () => {
    const o = opcoesDaResposta({ equipamentos: [{ id: "e1", nome: "Berbequim", vida_anos: 5 }], centros_custo: [], armazens: [] });
    expect(o.equipamentos[0].compra).toBeNull();
    expect(o.equipamentos[0].residual).toBeNull();
  });
});
