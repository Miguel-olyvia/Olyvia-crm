// aplicarCatalogo: o que vem da base (custos, estrutura, técnicos do RH) fica no Estado do motor, e não só nas stores.
// Antes (até 28/10) o S.custos e o S.tecnicos ficavam os do seed(): o orçamento contava a estrutura de exemplo e o Hoje repunha os
// técnicos de exemplo (garantirTecnicos), que depois se gravavam na obra sem pessoa do RH.
import { describe, expect, it } from "vitest";
import { estruturaHora, seed } from "../motor";
import { catalogo0 } from "../v2/catalogoModelo";
import { custos0, custosDe, garantirCustos } from "../v2/custosModelo";
import { lerCustos, ligarCustos } from "../v2/custosStore";
import { TECNICOS, garantirTecnicos } from "../equipa/tecnicos";
import { montarCatalogo } from "./catalogoReal";
import { linhasDe } from "./lerCatalogo";
import { aplicarCatalogo, carregarCatalogo } from "./carregarCatalogo";

const ORG = "11111111-1111-4111-a111-111111111111";
const PERFIL = "22222222-2222-4222-a222-222222222222";
const PESSOA = "33333333-3333-4333-a333-333333333333";

const linhas = (tecnicos = [{ id: PESSOA, nome: "Ana Sousa", custo_hora: 21.5, perfis: [PERFIL] }]) => linhasDe({
  parametros: { meses: 14, tsu: 23.75, seguros_ano: 713, horas_ano: 1345, horas_mes: 672, meses_desatualizado: 6, margem_minima: 28, margem_alvo: 35 },
  margemLinha: [], categorias: [],
  perfis: [{ id: PERFIL, chave: "canalizador", nome: "Canalizador", salario_referencia: 1100, ativo: true, custo_hora: 21.5, fonte: "rh", n: 1, nomes: ["Ana Sousa"], cargos: ["Técnico"] }],
  equipamentos: [],
  // uma estrutura muito diferente da de exemplo (3400 €/mês), para se ver de onde vem a taxa
  estrutura: [{ id: "44444444-4444-4444-a444-444444444444", nome: "Renda", categoria: "Renda", mensal: 900, ativo: true, ordem: 0 }],
  servicos: [], precosServico: [], passos: [], usosEquip: [], usosCons: [], produtos: [], precosProduto: [], fornecedores: [],
  tecnicos,
});

describe("aplicarCatalogo põe a base no Estado", () => {
  it("os custos do Estado são os da base: a estrutura conta no €/h e a store fica presa ao Estado", () => {
    const exemplo = estruturaHora(seed());
    const S = seed();
    const M = montarCatalogo(linhas(), catalogo0(), seed().svc);
    aplicarCatalogo(ORG, M, [], S);
    expect(S.custos).toBe(M.C);
    expect(custosDe(S)).toBe(M.C);
    expect(lerCustos()).toBe(M.C);
    expect(estruturaHora(S)).not.toBe(exemplo);
    expect(estruturaHora(S)).toBeLessThan(exemplo);
  });

  it("os técnicos são os do RH e o garantirTecnicos (Hoje, agenda) já não repõe os de exemplo", () => {
    const S = seed();
    aplicarCatalogo(ORG, montarCatalogo(linhas(), catalogo0(), seed().svc), [], S);
    expect(S.tecnicos!.map((t) => t.id)).toEqual([PESSOA]);
    garantirTecnicos(S);
    expect(TECNICOS.map((t) => t.id)).toEqual([PESSOA]);
    expect(S.tecnicos!.map((t) => t.id)).toEqual([PESSOA]);
  });

  it("uma organização sem técnicos no RH fica sem técnicos (não volta aos de exemplo)", () => {
    const S = seed();
    aplicarCatalogo(ORG, montarCatalogo(linhas([]), catalogo0(), seed().svc), [], S);
    garantirTecnicos(S);
    expect(S.tecnicos).toEqual([]);
    expect(TECNICOS).toEqual([]);
  });
});

// 11/11 (F1): nos Negócios um erro a ler o Catálogo (ex.: CT001) não para o ecrã: monta-se vazio e devolve-se o erro
describe("carregarCatalogo tolerante", () => {
  const sbErro = { rpc: async () => ({ data: null, error: { code: "CT001", message: "Sem permissão (services.view)." } }) } as never;
  it("com tolerante devolve o erro e um Catálogo vazio", async () => {
    const c = await carregarCatalogo(sbErro, ORG, seed(), { tolerante: true, semLinhasModelo: true });
    expect(c.erro).toBe("Não tem permissão para ver o Catálogo e custos desta organização.");
    expect(c.produtos).toEqual([]);
  });
  it("sem tolerante (a página do Catálogo) o erro sobe como antes", async () => {
    await expect(carregarCatalogo(sbErro, ORG, seed(), { semLinhasModelo: true })).rejects.toThrow("Não tem permissão");
  });
});

// 21/12: com a BMGest ativa (base sem Catálogo) a página mostrava os equipamentos e os ofícios de exemplo da Mudelar: o garantirCustos
// (ligarCustos) juntava os de custos0(). Numa empresa BMG (`semSementes`) ficam só os da base; nas outras, como antes.
describe("aplicarCatalogo sem as sementes da Mudelar (empresas BMG)", () => {
  const vazia = () => linhasDe({
    parametros: { meses: 14, tsu: 23.75, seguros_ano: 713, horas_ano: 1345, horas_mes: 672, meses_desatualizado: 6, margem_minima: 28, margem_alvo: 35 },
    margemLinha: [], categorias: [], perfis: [], equipamentos: [], estrutura: [],
    servicos: [], precosServico: [], passos: [], usosEquip: [], usosCons: [], produtos: [], precosProduto: [], fornecedores: [], tecnicos: [],
  });
  const sementes = custos0();

  it("BMG com a base vazia: 0 equipamentos e 0 perfis, também depois de voltar a garantir os custos", () => {
    const S = seed();
    aplicarCatalogo(ORG, montarCatalogo(vazia(), catalogo0(), seed().svc), [], S, true);
    expect(S.custos!.equip).toEqual([]);
    expect(S.custos!.perfis).toEqual([]);
    expect(lerCustos().equip).toEqual([]);
    expect(lerCustos().perfis).toEqual([]);
    // as sementes não voltam mais tarde (ex.: o motor ou outra leitura voltam a chamar o garantirCustos)
    expect(garantirCustos(S)).toBe(false);
    ligarCustos(S);
    expect(S.custos!.equip).toEqual([]);
    expect(S.custos!.perfis).toEqual([]);
  });

  it("BMG: fica o que está na base (um ofício) e as sementes não se juntam", () => {
    const S = seed();
    const L = linhas([]);
    aplicarCatalogo(ORG, montarCatalogo(L, catalogo0(), seed().svc), [], S, true);
    expect(S.custos!.perfis.map((p) => p.n)).toEqual(["Canalizador"]);
    expect(S.custos!.equip).toEqual([]);
  });

  it("não-BMG (como hoje): a base vazia recebe os perfis e os equipamentos de exemplo", () => {
    const S = seed();
    aplicarCatalogo(ORG, montarCatalogo(vazia(), catalogo0(), seed().svc), [], S);
    expect(S.semSementesCustos).toBeUndefined();
    expect(S.custos!.equip.map((e) => e.id)).toEqual(sementes.equip.map((e) => e.id));
    expect(S.custos!.perfis.map((p) => p.id)).toEqual(sementes.perfis.map((p) => p.id));
    expect(S.custos!.equip.length).toBeGreaterThan(0);
    expect(S.custos!.perfis.length).toBeGreaterThan(0);
  });

  it("a mesma página a trocar de BMG para a Mudelar volta a ter as sementes", () => {
    const S = seed();
    aplicarCatalogo(ORG, montarCatalogo(vazia(), catalogo0(), seed().svc), [], S, true);
    expect(S.custos!.equip).toEqual([]);
    aplicarCatalogo(ORG, montarCatalogo(vazia(), catalogo0(), seed().svc), [], S, false);
    expect(S.semSementesCustos).toBeUndefined();
    expect(S.custos!.equip.length).toBe(sementes.equip.length);
  });

  it("carregarCatalogo passa o semSementes até ao garantirCustos", async () => {
    const DADOS = { parametros: { meses: 14, tsu: 23.75, seguros_ano: 713, horas_ano: 1345, horas_mes: 672, meses_desatualizado: 6, margem_minima: 28, margem_alvo: 35 },
      margemLinha: [], categorias: [], perfis: [], equipamentos: [], estrutura: [],
      servicos: [], precosServico: [], passos: [], usosEquip: [], usosCons: [], produtos: [], precosProduto: [], fornecedores: [], tecnicos: [] };
    const sb = { rpc: async () => ({ data: DADOS, error: null }) } as never;
    const bmg = seed();
    await carregarCatalogo(sb, ORG, bmg, { semLinhasModelo: true, semSementes: true });
    expect(bmg.custos!.equip).toEqual([]);
    expect(bmg.custos!.perfis).toEqual([]);
    const outra = seed();
    await carregarCatalogo(sb, ORG, outra, { semLinhasModelo: true });
    expect(outra.custos!.equip.length).toBe(sementes.equip.length);
    expect(outra.custos!.perfis.length).toBe(sementes.perfis.length);
  });
});
