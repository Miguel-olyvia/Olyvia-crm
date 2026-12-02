// 02/12 (20270133500000): os custos fixos (estrutura) vêm calculados dos módulos (Ativos, Frota, Licenças, Linhas) com `origem`.
// - montam-se no Catálogo com a origem, e o €/h é Σ mensal ÷ horas/mês (a fórmula de sempre);
// - o autosave do Catálogo NUNCA grava nem retira uma linha com origem (não existem em cat_estrutura);
// - estrutura vazia vinda da base = 0 €/h e lista vazia, nunca as linhas de exemplo (3.400 €);
// - os Estados das páginas reais não trazem as linhas de exemplo nem antes de a leitura chegar.
import { describe, expect, it } from "vitest";
import { seed } from "../motor";
import { estadoVazio } from "../estadoOrganizacao";
import { catalogo0 } from "../v2/catalogoModelo";
import { custos0, custosDe, garantirCustos, semEstruturaDeExemplo, taxaEstrutura, taxaEstruturaDe, totalEstrutura } from "../v2/custosModelo";
import { montarCatalogo } from "./catalogoReal";
import { aplicarCatalogo } from "./carregarCatalogo";
import { linhasDe } from "./lerCatalogo";
import { diferencasCatalogo, fotografar } from "./gravarCatalogo";

const ORG = "11111111-1111-4111-a111-111111111111";
const PAR = { meses: 14, tsu: 23.75, seguros_ano: 713, horas_ano: 1345, horas_mes: 672, meses_desatualizado: 6, margem_minima: 28, margem_alvo: 35 };
const MODULOS = [
  { id: "ativos:instalacoes", nome: "Armazéns e instalações", categoria: "Renda", mensal: 800, ativo: true, ordem: 10, origem: "ativos" },
  { id: "frota:viaturas", nome: "Viaturas", categoria: "Viaturas", mensal: 400, ativo: true, ordem: 50, origem: "frota" },
  { id: "licencas:software", nome: "Licenças de software", categoria: "Licenças e software", mensal: 80, ativo: true, ordem: 60, origem: "licencas" },
];
const montar = (estrutura: unknown[]) => montarCatalogo(linhasDe({ parametros: PAR, estrutura }), catalogo0(), {});
const foto = (M: ReturnType<typeof montar>) => fotografar({ C: M.C, K: M.K, svc: M.svc, margens: M.margens });

describe("estrutura calculada dos módulos", () => {
  it("monta as linhas com a origem e o €/h = Σ mensal ÷ horas/mês", () => {
    const M = montar(MODULOS);
    expect(M.C.estrutura.map((e) => [e.id, e.origem, e.mensal])).toEqual([
      ["ativos:instalacoes", "ativos", 800], ["frota:viaturas", "frota", 400], ["licencas:software", "licencas", 80],
    ]);
    expect(totalEstrutura(M.C)).toBe(1280);
    expect(taxaEstrutura(M.C)).toBeCloseTo(1280 / 672, 10);
  });

  it("o autosave nunca grava nem retira uma linha vinda dos módulos", () => {
    const M = montar(MODULOS), antes = foto(M), depois = foto(M);
    depois.C.estrutura[0].mensal = 999; // mexida (por exemplo num ecrã antigo)
    depois.C.estrutura = depois.C.estrutura.filter((e) => e.id !== "frota:viaturas"); // e uma retirada
    const chamadas = diferencasCatalogo(ORG, antes, depois, { ids: M.ids, produtos: [] });
    expect(chamadas.filter((c) => c.rpc === "cat_guardar_estrutura")).toEqual([]);
  });

  it("uma linha sem origem (da tabela antiga) continua a gravar-se como antes", () => {
    const id = "99999999-9999-4999-a999-999999999999";
    const M = montar([...MODULOS, { id, nome: "Renda", categoria: "Renda", mensal: 900, ativo: true, ordem: 0 }]);
    const antes = foto(M), depois = foto(M);
    depois.C.estrutura.find((e) => e.id === id)!.mensal = 950;
    const chamadas = diferencasCatalogo(ORG, antes, depois, { ids: M.ids, produtos: [] }).filter((c) => c.rpc === "cat_guardar_estrutura");
    expect(chamadas).toHaveLength(1);
    expect(chamadas[0].args).toMatchObject({ p_id: id, p_mensal: 950, p_apagar: false });
  });

  it("estrutura vazia vinda da base: 0 €/h e lista vazia, nunca as linhas de exemplo", () => {
    const M = montar([]);
    expect(M.C.estrutura).toEqual([]);
    expect(taxaEstrutura(M.C)).toBe(0);
    const S = seed();
    aplicarCatalogo(ORG, M, [], S);
    expect(S.custos!.estrutura).toEqual([]);
    expect(taxaEstruturaDe(S)).toBe(0);
  });

  it("os Estados das organizações reais não trazem a estrutura de exemplo, nem antes de ler a base", () => {
    expect(totalEstrutura(custos0())).toBe(3400); // o protótipo/demonstração continua com o exemplo
    expect(estadoVazio(ORG).custos!.estrutura).toEqual([]);
    expect(semEstruturaDeExemplo(seed()).custos!.estrutura).toEqual([]);
    // custos inválidos ou ausentes numa organização real: os de arranque sem a estrutura de exemplo
    const real: { custos?: ReturnType<typeof custos0>; semExemplos?: boolean } = { semExemplos: true };
    expect(custosDe(real).estrutura).toEqual([]);
    const estragado = { custos: { par: null } as never, semExemplos: true };
    expect(garantirCustos(estragado)).toBe(true);
    expect(estragado.custos.estrutura).toEqual([]);
    // sem a marca (protótipo), como antes
    expect(totalEstrutura(custosDe({}))).toBe(3400);
  });
});
