// 14/12: «O plano gerado e o validado» com o resumo curto e as mudanças juntas por tarefa, com o nome curto do plano.
import { describe, expect, it } from "vitest";
import type { Diferenca } from "../planoAntesDepois";
import type { Micro } from "../microtarefas";
import { difMicro, linhaDe, numerosDe, porTarefa, ptNum, resumoCurto, resumoMicro } from "./antesDepoisVista";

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
    expect(resumoCurto(l)).toBe("5 mudanças · 2 inícios · 1 duração · 1 horas · 1 microtarefas");
    expect(numerosDe(l).map((n) => `${n.v} ${n.rot}`)).toEqual(["5 mudanças", "2 inícios", "1 duração", "1 horas", "1 microtarefas"]);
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

  it("números à portuguesa e a diferença à vista", () => {
    expect(ptNum("0.72 h")).toBe("0,72 h");
    expect(linhaDe({ tipo: "horas", tarefa: "x", antes: "0.72 h", depois: "1.5 h" })).toEqual({ tipo: "horas", antes: "0,72 h", depois: "1,5 h", dif: "+0,78 h", tom: "sobe" });
    expect(linhaDe({ tipo: "duracao", tarefa: "x", antes: "3 dias", depois: "1 dia" })).toMatchObject({ dif: "−2 dias", tom: "desce" });
    // o início em data por extenso, com quantos dias andou
    const data = (k: number) => ["seg, 7 dez", "ter, 8 dez", "qua, 9 dez"][k] ?? null;
    expect(linhaDe({ tipo: "inicio", tarefa: "x", antes: "dia 3", depois: "dia 1" }, data)).toMatchObject({ antes: "qua, 9 dez", depois: "seg, 7 dez", dif: "2 dias úteis mais cedo" });
    expect(linhaDe({ tipo: "inicio", tarefa: "x", antes: "dia 20", depois: "dia 21" })).toMatchObject({ antes: "dia 20", depois: "dia 21", dif: "1 dia mais tarde" });
    expect(linhaDe({ tipo: "tecnico", tarefa: "x", antes: "Paulo", depois: "Sérgio" })).toEqual({ tipo: "tecnico", antes: "Paulo", depois: "Sérgio" });
  });

  it("nas microtarefas, o que se acrescentou, tirou ou mudou face ao Catálogo", () => {
    const cat: Micro[] = [{ id: 0, n: "Proteger o chão", h: 1 }, { id: 1, n: "Picar azulejo", h: 3, ref: "r1" }, { id: 2, n: "Limpar", h: 1 }];
    const obra: Micro[] = [
      { id: 0, n: "Proteger o chão", h: 1.4 }, // só as horas repartidas mudaram: não conta
      { id: 1, n: "Picar o azulejo até ao tijolo", h: 4, hBase: 3, ref: "r1" },
      { id: 1 + 1000, n: "Picar o azulejo até ao tijolo", h: 4, ref: "r1", area: "WC" }, // a cópia de uma divisão: uma vez só
      { id: 3, n: "Proteger a base com cartão" },
    ];
    const m = difMicro(cat, obra);
    expect(m).toEqual({ juntadas: ["Proteger a base com cartão"], tiradas: ["Limpar"], mudadas: ["«Picar azulejo» passa a «Picar o azulejo até ao tijolo»", "«Picar o azulejo até ao tijolo»: 3 h → 4 h"] });
    expect(resumoMicro(m)).toBe("1 acrescentada · 1 tirada · 2 mudadas");
    expect(resumoMicro(difMicro(cat, cat))).toBe("as do Catálogo, sem mudanças");
  });
});
