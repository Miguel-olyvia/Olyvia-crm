// BMLar Beta (21/12/2026): o ambiente das salas (estrelas e o que falta).
import { describe, expect, it } from "vitest";
import type { Construcao, ObjetoC, PisoC, SalaC } from "../regrasConstrucao";
import { ambienteDaSala, ambienteDoEdificio, equipamentosPorSala, estrelasDe, salasQueSubiram, tipoPeloNome } from "../regrasAmbiente";
import { estadoDosDesafios } from "../regrasDesafios";

const sala = (id: string, nome: string, extra: Partial<SalaC> = {}): SalaC => ({ id, nome, x: 0, z: 0, larg: 5, prof: 4, chao: "madeira", ativoId: null, ...extra });
const piso = (extra: Partial<PisoC> = {}): PisoC => ({ nivel: 0, salas: [], paredes: [], aberturas: [], objetos: [], ligacoes: [], ...extra });
const obj = (modelo: string, x: number, z: number): ObjetoC => ({ id: `${modelo}${x}${z}`, modelo, x, z, rot: 0 });

describe("ambiente das salas", () => {
  it("percebe o tipo pelo nome, sem acentos nem maiúsculas", () => {
    expect(tipoPeloNome("Receção")).toBe("rececao");
    expect(tipoPeloNome("WC Senhoras")).toBe("wc");
    expect(tipoPeloNome("Sala de Reuniões 2")).toBe("reunioes");
    expect(tipoPeloNome("Escritório Direção")).toBe("escritorio");
    expect(tipoPeloNome("Sala 3")).toBeNull();
  });
  it("uma sala vazia tem 0 estrelas e diz o que falta, do mais para o menos", () => {
    const s = sala("a", "Sala 1");
    const a = ambienteDaSala(piso({ salas: [s] }), s);
    expect(a.estrelas).toBe(0);
    expect(a.humor).toBe("triste");
    expect(a.faltas[0]!.id).toBe("essencial");
    expect(a.faltas.map((f) => f.pontos)).toEqual([...a.faltas.map((f) => f.pontos)].sort((x, y) => y - x));
    expect(a.faltas.find((f) => f.id === "porta")?.ferramenta).toBe("porta");
  });
  it("adivinha um escritório pelo que lá está", () => {
    const s = sala("a", "Sala 1");
    const a = ambienteDaSala(piso({ salas: [s], objetos: [obj("secretaria", 2, 2), obj("cadeira", 2, 3)] }), s);
    expect(a.tipo).toBe("escritorio");
    expect(a.adivinhado).toBe(true);
    expect(a.faltas.find((f) => f.id === "essencial")).toBeUndefined();
  });
  it("um escritório completo chega às 5 estrelas", () => {
    const s = sala("a", "Escritório", { tinta: "azul" });
    const p = piso({
      salas: [s],
      aberturas: [{ id: "p", tipo: "porta", x: 2, z: 0 }, { id: "j", tipo: "janela", x: 5, z: 2 }],
      objetos: [obj("secretaria", 2, 2), obj("cadeira", 2, 3), obj("candeeiro_pe", 4, 1), obj("planta", 1, 1)],
    });
    const a = ambienteDaSala(p, s);
    expect(a.pontos).toBe(100);
    expect(a.estrelas).toBe(5);
    expect(a.faltas).toEqual([]);
    expect(a.humor).toBe("feliz");
    expect(estadoDosDesafios({ v: 1, pisos: [p] }).feitos).toContain("cinco_estrelas");
  });
  it("uma casa de banho não pede janela: um candeeiro chega", () => {
    const s = sala("w", "WC", { larg: 2, prof: 2 });
    const a = ambienteDaSala(piso({ salas: [s], objetos: [obj("sanita", 0.5, 0.5), obj("lavatorio", 1.5, 0.5), obj("candeeiro_pe", 1.5, 1.5)] }), s);
    expect(a.faltas.find((f) => f.id === "janela")).toBeUndefined();
    expect(a.faltas.find((f) => f.id === "luz")).toBeUndefined();
  });
  it("móveis a mais tiram o ponto do espaço", () => {
    const s = sala("a", "Arrumos", { larg: 1.5, prof: 1.5 });
    const a = ambienteDaSala(piso({ salas: [s], objetos: [obj("estante", 0.4, 0.4), obj("estante", 1.1, 0.4), obj("estante", 0.4, 1.1), obj("estante", 1.1, 1.1)] }), s);
    expect(a.faltas.some((f) => f.id === "espaco")).toBe(true);
  });
  it("o edifício é a média pesada pela área, e as salas que sobem dão-se", () => {
    const c: Construcao = { v: 1, pisos: [piso({ salas: [sala("a", "Sala 1"), sala("b", "Sala 2", { x: 5 })] })] };
    expect(ambienteDoEdificio(c)).toMatchObject({ salas: 2, cinco: 0 });
    expect(ambienteDoEdificio({ v: 1, pisos: [piso()] }).pontos).toBe(0);
    expect(salasQueSubiram(new Map([["a", 1], ["b", 2]]), new Map([["a", 3], ["b", 2], ["c", 5]]))).toEqual([["a", 1, 3]]);
    expect([0, 9, 10, 30, 50, 70, 90, 100].map(estrelasDe)).toEqual([0, 0, 1, 2, 3, 4, 5, 5]);
  });
  it("com os equipamentos reais: um escritório sem climatização fica com essa falta (Juntar ou Pedir); com ela, volta aos 100", () => {
    const s = sala("a", "Escritório", { tinta: "azul", ativoId: "esp1" });
    const p = piso({
      salas: [s],
      aberturas: [{ id: "p", tipo: "porta", x: 2, z: 0 }, { id: "j", tipo: "janela", x: 5, z: 2 }],
      objetos: [obj("secretaria", 2, 2), obj("cadeira", 2, 3), obj("candeeiro_pe", 4, 1), obj("planta", 1, 1)],
    });
    const sem = ambienteDaSala(p, s, []);
    expect(sem.pontos).toBe(90);
    expect(sem.faltas).toEqual([expect.objectContaining({ id: "equipamento", forma: "avac", pontos: 10 })]);
    // ligado pelo espaço ou pela posição
    const porEspaco = equipamentosPorSala(p, [{ id: "q1", forma: "avac", espacoId: "esp1" }]);
    expect(porEspaco.get("a")).toEqual(["avac"]);
    const porSitio = equipamentosPorSala(p, [{ id: "q2", forma: "extintor", espacoId: null, x: 1, z: 1 }, { id: "q3", forma: "avac", espacoId: null, x: 40, z: 40 }]);
    expect(porSitio.get("a")).toEqual(["extintor"]);
    expect(ambienteDaSala(p, s, porEspaco.get("a")).pontos).toBe(100);
    // sem saber os equipamentos (undefined), a conta é só a da construção; numa casa de banho não se conta com climatização
    expect(ambienteDaSala(p, s).pontos).toBe(100);
    const wc = sala("w", "WC");
    expect(ambienteDaSala(piso({ salas: [wc] }), wc, []).faltas.some((f) => f.id === "equipamento")).toBe(false);
  });
});
