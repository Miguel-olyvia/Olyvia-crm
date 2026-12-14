// 14/12: «O plano gerado e o validado» com o resumo curto e as mudanças juntas por tarefa, com o nome curto do plano.
import { describe, expect, it } from "vitest";
import type { Diferenca } from "../planoAntesDepois";
import { porTarefa, resumoCurto } from "./antesDepoisVista";

const BANHO = "MO Modelo 3 - Casa de Banho: Remoção de Banheira ou Poliban + Elevação da Torneira + Revestimento até teto";
const l: Diferenca[] = [
  { tipo: "duracao", tarefa: `${BANHO} · demolição e remoção`, antes: "1 dia", depois: "2 dias" },
  { tipo: "horas", tarefa: `${BANHO} · demolição e remoção`, antes: "0.72 h", depois: "3 h" },
  { tipo: "inicio", tarefa: `${BANHO} · canalização`, antes: "dia 2", depois: "dia 3" },
  { tipo: "inicio", tarefa: "Instalação de Base de Duche", antes: "dia 6", depois: "dia 7" },
  { tipo: "microtarefas", tarefa: `${BANHO} · canalização`, antes: "as do Catálogo", depois: "6" },
];

describe("O plano gerado e o validado: a vista", () => {
  it("resume as mudanças numa linha curta", () => {
    expect(resumoCurto(l)).toBe("5 mudanças · 1 duração · 1 horas · 2 inícios · 1 microtarefas");
    expect(resumoCurto([])).toBe("sem mudanças ao plano gerado");
  });

  it("junta as mudanças por tarefa, com o nome curto do plano", () => {
    const G = porTarefa(l);
    expect(G.map((g) => g.curto)).toEqual(["Demolição e remoção", "Canalização", "Base de Duche"]);
    expect(G[0].nome).toBe(`${BANHO} · demolição e remoção`);
    expect(G.map((g) => g.mudancas.length)).toEqual([2, 2, 1]);
    expect(G.some((g) => g.repetido)).toBe(false);
  });

  it("com várias divisões, o nome leva a divisão; o que ainda se repete fica marcado", () => {
    const G = porTarefa([
      { tipo: "inicio", tarefa: "MO Modelo Remodelação Completa - Cozinha · eletricidade", antes: "dia 1", depois: "dia 2" },
      { tipo: "inicio", tarefa: "MO Modelo Remodelação Completa - WC · eletricidade", antes: "dia 1", depois: "dia 2" },
      { tipo: "horas", tarefa: "Mão de Obra - Pintura m2", antes: "2 h", depois: "3 h" },
      { tipo: "horas", tarefa: "Pintura", antes: "1 h", depois: "2 h" },
    ]);
    expect(G.map((g) => g.curto)).toEqual(["Eletricidade · cozinha", "Eletricidade · wc", "Pintura", "Pintura"]);
    expect(G.map((g) => g.repetido)).toEqual([false, false, true, true]);
  });
});
