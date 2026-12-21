// BMLar Beta: o que o Rúben pediu ao testar o «Construir» (21/12): paredes que fecham uma área passam a sala, a cadeira senta-se à
// secretária, os pisos têm nome, e as portas entre duas salas desenham-se uma vez só.
import { describe, expect, it } from "vitest";
import {
  ALTURA_ANDAR, cabeNoPiso, construcaoVazia, copiarPiso, eAssento, eMesa, fecharSalas, lerConstrucao, lugaresDaMesa, mudarNomeDoPiso, nomeDoPiso,
  novaParede, pisoVazio, sentarJunto, adicionarPiso, type ObjetoC, type PisoC,
} from "../regrasConstrucao";
import { ondePousa } from "../regrasConstrutor";

const parede = (id: string, x1: number, z1: number, x2: number, z2: number) => ({ id, x1, z1, x2, z2 });
/** Quatro paredes soltas à volta de um retângulo. */
const quadrado = (x0: number, z0: number, x1: number, z1: number) => [
  parede("a", x0, z0, x1, z0), parede("b", x1, z0, x1, z1), parede("c", x1, z1, x0, z1), parede("d", x0, z1, x0, z0),
];

describe("paredes que fecham uma área passam a sala", () => {
  it("quatro paredes num retângulo: nasce a sala e as paredes do contorno deixam de ser soltas", () => {
    const p: PisoC = { ...pisoVazio(0), paredes: quadrado(0, 0, 4, 3) };
    const r = fecharSalas(p, p.paredes[3]);
    expect(r.novas).toHaveLength(1);
    expect(r.novas[0]).toMatchObject({ x: 0, z: 0, larg: 4, prof: 3, nome: "Sala 1", ativoId: null });
    expect(r.piso.salas).toHaveLength(1);
    expect(r.piso.paredes).toHaveLength(0);
    expect(r.irregulares).toBe(0);
  });

  it("uma parede que passa do canto fica com o bocado de fora", () => {
    const p: PisoC = { ...pisoVazio(0), paredes: [parede("a", -2, 0, 4, 0), parede("b", 4, 0, 4, 3), parede("c", 4, 3, 0, 3), parede("d", 0, 3, 0, 0)] };
    const r = fecharSalas(p, p.paredes[0]);
    expect(r.novas).toHaveLength(1);
    expect(r.piso.paredes).toEqual([{ id: "a", x1: -2, z1: 0, x2: 0, z2: 0 }]);
  });

  it("uma área encostada a uma sala que já existe também fecha (a parede da sala conta)", () => {
    const base: PisoC = { ...pisoVazio(0), salas: [{ id: "s0", nome: "Sala 1", x: 0, z: 0, larg: 4, prof: 4, chao: "mosaico", ativoId: null }] };
    const p: PisoC = { ...base, paredes: [parede("a", 4, 0, 7, 0), parede("b", 7, 0, 7, 4), parede("c", 7, 4, 4, 4)] };
    const r = fecharSalas(p, p.paredes[1]);
    expect(r.novas).toHaveLength(1);
    expect(r.novas[0]).toMatchObject({ x: 4, z: 0, larg: 3, prof: 4, nome: "Sala 2" });
    expect(r.piso.paredes).toHaveLength(0);
  });

  it("uma área em L não vira sala: conta como irregular", () => {
    const p: PisoC = {
      ...pisoVazio(0),
      paredes: [parede("a", 0, 0, 4, 0), parede("b", 4, 0, 4, 2), parede("c", 4, 2, 2, 2), parede("d", 2, 2, 2, 4), parede("e", 2, 4, 0, 4), parede("f", 0, 4, 0, 0)],
    };
    const r = fecharSalas(p, p.paredes[5]);
    expect(r.novas).toHaveLength(0);
    expect(r.irregulares).toBe(1);
    expect(r.piso.salas).toHaveLength(0);
  });

  it("paredes que não fecham nada não mudam o piso", () => {
    const p: PisoC = { ...pisoVazio(0), paredes: [parede("a", 0, 0, 4, 0), parede("b", 4, 0, 4, 3)] };
    expect(fecharSalas(p, p.paredes[1]).piso).toBe(p);
  });

  it("uma parede dentro de uma sala não cria salas novas", () => {
    const base: PisoC = { ...pisoVazio(0), salas: [{ id: "s0", nome: "Sala 1", x: 0, z: 0, larg: 6, prof: 4, chao: "mosaico", ativoId: null }] };
    const p: PisoC = { ...base, paredes: [parede("a", 3, 0, 3, 4), parede("x", 20, 20, 21, 20)] };
    expect(fecharSalas(p, p.paredes[0]).novas).toHaveLength(0);
  });

  it("um pátio entre salas que já existia não passa a sala por se desenhar uma parede noutro sítio", () => {
    const s = (id: string, x: number, z: number, larg: number, prof: number) => ({ id, nome: id, x, z, larg, prof, chao: "mosaico" as const, ativoId: null });
    // quatro salas à volta de um pátio de 2 por 2 (de 2 a 4)
    const base: PisoC = { ...pisoVazio(0), salas: [s("n", 0, 0, 6, 2), s("sul", 0, 4, 6, 2), s("o", 0, 2, 2, 2), s("e", 4, 2, 2, 2)] };
    const longe = novaParede(base, 20, 0, 20, 5)!;
    const p: PisoC = { ...base, paredes: [longe, parede("y", 30, 0, 30, 5)] };
    expect(fecharSalas(p, longe).novas).toHaveLength(0);
  });
});

describe("a cadeira senta-se à secretária", () => {
  const sec: ObjetoC = { id: "o1", modelo: "secretaria", x: 5, z: 5, rot: 0 };
  const piso: PisoC = { ...pisoVazio(0), objetos: [sec] };

  it("sabe o que é assento e o que é mesa", () => {
    expect(eAssento("cadeira")).toBe(true);
    expect(eAssento("cadeira_visita")).toBe(true);
    expect(eAssento("banco_alto")).toBe(true);
    expect(eAssento("poltrona")).toBe(false);
    expect(eAssento("sofa")).toBe(false);
    expect(eMesa("secretaria")).toBe(true);
    expect(eMesa("mesa_reuniao")).toBe(true);
    expect(eMesa("mesa_centro")).toBe(false);
    expect(eMesa("mesa_cabeceira")).toBe(false);
    expect(eMesa("cadeira")).toBe(false);
    expect(lugaresDaMesa("secretaria")).toHaveLength(1);
    expect(lugaresDaMesa("mesa_reuniao").length).toBeGreaterThanOrEqual(6);
  });

  it("largada em cima da secretária, vai para a frente dela, virada para ela, e cabe", () => {
    const s = sentarJunto(piso, "cadeira", 5, 5.2)!;
    expect(s).not.toBeNull();
    expect(s.x).toBe(5);
    expect(s.z).toBeGreaterThan(5);
    expect(s.rot).toBe(180);
    const pouso = ondePousa(piso, { tipo: "objeto", modelo: "cadeira" }, 5, 5.2, 0, []);
    expect(pouso).toMatchObject({ x: s.x, z: s.z, rot: 180, cabe: true });
  });

  it("numa secretária rodada, o lugar roda com ela", () => {
    const rodada: PisoC = { ...pisoVazio(0), objetos: [{ ...sec, rot: 90 }] };
    const s = sentarJunto(rodada, "cadeira", 4.6, 5)!;
    expect(s.x).toBeLessThan(5);
    expect(s.z).toBe(5);
    expect(s.rot).toBe(270);
  });

  it("longe de mesas não se senta; e um lugar ocupado não serve", () => {
    expect(sentarJunto(piso, "cadeira", 12, 12)).toBeNull();
    const s = sentarJunto(piso, "cadeira", 5, 5.2)!;
    const ocupado: PisoC = { ...piso, objetos: [...piso.objetos, { id: "c1", modelo: "cadeira", x: s.x, z: s.z, rot: s.rot }] };
    expect(sentarJunto(ocupado, "cadeira", 5, 5.2)).toBeNull();
    // a própria cadeira (a ser arrastada) não ocupa o lugar
    expect(sentarJunto(ocupado, "cadeira", 5, 5.2, "c1")).not.toBeNull();
  });

  it("uma cadeira pode ficar por baixo de uma mesa, mas não por cima de outra cadeira", () => {
    expect(cabeNoPiso(piso, "cadeira", 5, 5.4, 180)).toBe(true);
    const comCadeira: PisoC = { ...piso, objetos: [...piso.objetos, { id: "c1", modelo: "cadeira", x: 8, z: 8, rot: 0 }] };
    expect(cabeNoPiso(comCadeira, "cadeira", 8.1, 8, 0)).toBe(false);
    // um armário continua a não caber em cima da secretária
    expect(cabeNoPiso(piso, "secretaria", 5.2, 5, 0)).toBe(false);
  });
});

describe("o nome dos pisos", () => {
  it("sem nome mostra o do nível; com nome, o nome", () => {
    expect(nomeDoPiso({ nivel: 0 })).toBe("RC");
    expect(nomeDoPiso({ nivel: 3, nome: "Coworking" })).toBe("Coworking");
    expect(nomeDoPiso({ nivel: 3, nome: "   " })).toBe("Piso 3");
  });

  it("muda, arruma os espaços, e tira-se com o texto vazio ou igual ao do nível", () => {
    const c = construcaoVazia();
    const com = mudarNomeDoPiso(c, 0, "  Receção   e  bar ");
    expect(com.pisos[0]!.nome).toBe("Receção e bar");
    expect(mudarNomeDoPiso(com, 0, "Receção e bar")).toBe(com);
    expect(mudarNomeDoPiso(com, 0, "").pisos[0]!.nome).toBeUndefined();
    expect(mudarNomeDoPiso(com, 0, "RC").pisos[0]!.nome).toBeUndefined();
    expect(mudarNomeDoPiso(c, 0, "x".repeat(80)).pisos[0]!.nome).toHaveLength(40);
    expect(mudarNomeDoPiso(c, 7, "Nada")).toBe(c);
  });

  it("fica gravado (lerConstrucao) e não se perde ao copiar outro piso para cima dele", () => {
    const c = mudarNomeDoPiso(adicionarPiso(construcaoVazia(), "cima")!.c, 1, "Open space");
    const lida = lerConstrucao(JSON.parse(JSON.stringify(c)))!;
    expect(lida.pisos.find((p) => p.nivel === 1)!.nome).toBe("Open space");
    expect(copiarPiso(lida, 0, 1).pisos.find((p) => p.nivel === 1)!.nome).toBe("Open space");
    expect(lerConstrucao({ v: 1, pisos: [{ nivel: 0, nome: 42 }] })!.pisos[0]!.nome).toBeUndefined();
  });

  it("os andares ficam a 3 m uns dos outros", () => {
    expect(ALTURA_ANDAR).toBe(3);
  });
});
