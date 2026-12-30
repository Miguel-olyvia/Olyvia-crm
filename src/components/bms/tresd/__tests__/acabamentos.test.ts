// BMLar Beta (21/12/2026): os pisos juntos, o telhado e a pintura das paredes no modo «Construir».
import { describe, expect, it } from "vitest";
import {
  ALTURAS_PAREDE, ALTURA_ANDAR, ESP_LAJE, TELHADO_POR_OMISSAO, lerConstrucao,
  type Construcao, type PisoC, type Raio, type SalaC,
} from "../regrasConstrucao";
import {
  acabDaFace, chaveDasSalas, faceNoRaio, ladoDoSegmento, ladosDaSala, pintarFace, pintarFachada, pintarSalaToda, salaNoPonto, zonasATelhar, zonasDoEdificio,
} from "../regrasAcabamentos";
import { FERRAMENTAS_DO_PAPEL, botaoDaFerramenta, dicaDoMomento, pintarSala, soMudouOPermitido, temFerramenta } from "../regrasConstrutor";

const sala = (id: string, x: number, z: number, larg: number, prof: number, extra: Partial<SalaC> = {}): SalaC => ({ id, nome: id, x, z, larg, prof, chao: "mosaico", ativoId: null, ...extra });
const piso = (nivel: number, salas: SalaC[], extra: Partial<PisoC> = {}): PisoC => ({ nivel, salas, paredes: [], aberturas: [], objetos: [], ligacoes: [], ...extra });
/** Um raio horizontal à altura y, de (ox, oz) na direção (dx, dz). */
const raio = (ox: number, y: number, oz: number, dx: number, dz: number): Raio => ({ ox, oy: y, oz, dx, dy: 0, dz });

describe("os pisos juntos", () => {
  it("as paredes inteiras chegam à laje do piso de cima (sem fresta)", () => {
    expect(ALTURAS_PAREDE.cima + ESP_LAJE).toBeCloseTo(ALTURA_ANDAR, 6);
  });
});

describe("zonasATelhar", () => {
  it("sem piso por cima, as salas encostadas dão um só retângulo", () => {
    const p = piso(0, [sala("a", 0, 0, 5, 4), sala("b", 5, 0, 5, 4)]);
    expect(zonasATelhar(p, null)).toEqual([{ x0: 0, z0: 0, x1: 10, z1: 4 }]);
  });
  it("o que tem uma sala por cima não leva telhado", () => {
    const p = piso(0, [sala("a", 0, 0, 10, 4)]);
    const cima = piso(1, [sala("c", 0, 0, 4, 4)]);
    expect(zonasATelhar(p, cima)).toEqual([{ x0: 4, z0: 0, x1: 10, z1: 4 }]);
  });
  it("tudo coberto: sem telhado; sem salas: sem telhado", () => {
    expect(zonasATelhar(piso(0, [sala("a", 0, 0, 4, 4)]), piso(1, [sala("c", -1, -1, 6, 6)]))).toEqual([]);
    expect(zonasATelhar(piso(0, []), null)).toEqual([]);
  });
  it("em L: retângulos que não se sobrepõem e cobrem a área toda", () => {
    const p = piso(0, [sala("a", 0, 0, 6, 3), sala("b", 0, 3, 3, 3)]);
    const z = zonasATelhar(p, null);
    const area = z.reduce((s, r) => s + (r.x1 - r.x0) * (r.z1 - r.z0), 0);
    expect(area).toBeCloseTo(6 * 3 + 3 * 3, 6);
    for (let i = 0; i < z.length; i++) for (let j = i + 1; j < z.length; j++) {
      const a = z[i]!, b = z[j]!;
      expect(a.x1 <= b.x0 || b.x1 <= a.x0 || a.z1 <= b.z0 || b.z1 <= a.z0).toBe(true);
    }
  });
  it("zonasDoEdificio: cada piso com o de cima; as caves não levam telhado", () => {
    const m = zonasDoEdificio([piso(1, [sala("c", 0, 0, 4, 4)]), piso(-1, [sala("v", 0, 0, 10, 4)]), piso(0, [sala("a", 0, 0, 10, 4)])]);
    expect(m.get(-1)).toEqual([]);
    expect(m.get(0)).toEqual([{ x0: 4, z0: 0, x1: 10, z1: 4 }]);
    expect(m.get(1)).toEqual([{ x0: 0, z0: 0, x1: 4, z1: 4 }]);
  });
  it("chaveDasSalas só muda com a forma das salas", () => {
    const a = [piso(0, [sala("a", 0, 0, 5, 4)])];
    const b = [piso(0, [sala("a", 0, 0, 5, 4, { nome: "Outro", tinta: "azul" })], { objetos: [{ id: "o", modelo: "secretaria", x: 1, z: 1, rot: 0 }] })];
    expect(chaveDasSalas(a)).toBe(chaveDasSalas(b));
    expect(chaveDasSalas(a)).not.toBe(chaveDasSalas([piso(0, [sala("a", 0, 0, 6, 4)])]));
  });
});

describe("faces das paredes", () => {
  const s = sala("a", 0, 0, 4, 4);
  it("os lados de uma sala batem certo com os segmentos", () => {
    ladosDaSala(s).forEach((seg, i) => expect(ladoDoSegmento(s, seg)).toBe(i));
    expect(ladoDoSegmento(s, { x1: 9, z1: 9, x2: 10, z2: 10 })).toBeNull();
  });
  it("de dentro da sala, o raio apanha a face de dentro do lado para onde olha", () => {
    const p = piso(0, [s]);
    // do centro para trás (z negativo): lado 0, por dentro
    expect(faceNoRaio(p, raio(2, 1, 2, 0, -1), 2.8)).toEqual({ tipo: "sala", salaId: "a", lado: 0, dentro: true });
    // para a direita: lado 1
    expect(faceNoRaio(p, raio(2, 1, 2, 1, 0), 2.8)).toEqual({ tipo: "sala", salaId: "a", lado: 1, dentro: true });
  });
  it("de fora, apanha a face de fora", () => {
    const p = piso(0, [s]);
    expect(faceNoRaio(p, raio(2, 1, 9, 0, -1), 2.8)).toEqual({ tipo: "sala", salaId: "a", lado: 2, dentro: false });
  });
  it("entre duas salas encostadas, fica a de dentro da sala de onde se olha", () => {
    const p = piso(0, [s, sala("b", 4, 0, 4, 4)]);
    expect(faceNoRaio(p, raio(6, 1, 2, -1, 0), 2.8)).toEqual({ tipo: "sala", salaId: "b", lado: 3, dentro: true });
    expect(faceNoRaio(p, raio(2, 1, 2, 1, 0), 2.8)).toEqual({ tipo: "sala", salaId: "a", lado: 1, dentro: true });
  });
  it("acima das paredes que se veem, ou com o chão antes, não apanha nada", () => {
    const p = piso(0, [s]);
    expect(faceNoRaio(p, raio(2, 2, 2, 0, -1), 1.3)).toBeNull();
    // a olhar para baixo, a apontar para o chão no meio da sala
    expect(faceNoRaio(p, { ox: 2, oy: 5, oz: 2, dx: 0, dy: -1, dz: 0 }, 2.8)).toBeNull();
  });
  it("uma parede solta: a face do lado de quem olha", () => {
    const p = piso(0, [], { paredes: [{ id: "w", x1: 0, z1: 0, x2: 4, z2: 0 }] });
    expect(faceNoRaio(p, raio(2, 1, 3, 0, -1), 2.8)).toEqual({ tipo: "parede", paredeId: "w", face: 0 });
    expect(faceNoRaio(p, raio(2, 1, -3, 0, 1), 2.8)).toEqual({ tipo: "parede", paredeId: "w", face: 1 });
  });
});

describe("pintar", () => {
  const p = piso(0, [sala("a", 0, 0, 4, 4, { tinta: "verde" })], { paredes: [{ id: "w", x1: 5, z1: 0, x2: 9, z2: 0 }] });
  it("pinta uma face por dentro, por fora e de uma parede solta", () => {
    const d = pintarFace(p, { tipo: "sala", salaId: "a", lado: 1, dentro: true }, "tijolo");
    expect(d.salas[0]!.dentro).toEqual([null, "tijolo", null, null]);
    expect(acabDaFace(d, { tipo: "sala", salaId: "a", lado: 0, dentro: true }, null)).toBe("verde");
    const f = pintarFace(p, { tipo: "sala", salaId: "a", lado: 2, dentro: false }, "pedra");
    expect(f.salas[0]!.fora).toEqual([null, null, "pedra", null]);
    const w = pintarFace(p, { tipo: "parede", paredeId: "w", face: 1 }, "azul");
    expect(w.paredes[0]!.acab).toEqual([null, "azul"]);
  });
  it("devolve o mesmo piso quando nada muda", () => {
    expect(pintarFace(p, { tipo: "sala", salaId: "a", lado: 0, dentro: true }, "verde")).toBe(p);
    expect(pintarFace(p, { tipo: "sala", salaId: "x", lado: 0, dentro: true }, "azul")).toBe(p);
    expect(pintarFace(p, { tipo: "sala", salaId: "a", lado: 3, dentro: false }, "pedra", "pedra")).toBe(p);
  });
  it("a sala toda: a tinta lisa limpa as faces à parte; o padrão vai para os quatro lados", () => {
    const d = pintarFace(p, { tipo: "sala", salaId: "a", lado: 1, dentro: true }, "tijolo");
    const lisa = pintarSalaToda(d, "a", "rosa");
    expect(lisa.salas[0]!.tinta).toBe("rosa");
    expect(lisa.salas[0]!.dentro).toBeUndefined();
    expect(pintarSalaToda(p, "a", "riscas").salas[0]!.dentro).toEqual(["riscas", "riscas", "riscas", "riscas"]);
    expect(pintarSalaToda(p, "a", "verde")).toBe(p);
    // a tinta do painel da sala também limpa as faces à parte
    expect(pintarSala(d, "a", "verde").salas[0]!.dentro).toBeUndefined();
  });
  it("a fachada toda: fica na planta e as faces de fora à parte voltam a ela", () => {
    const c: Construcao = { v: 1, pisos: [pintarFace(p, { tipo: "sala", salaId: "a", lado: 2, dentro: false }, "pedra")] };
    const n = pintarFachada(c, "tijolo");
    expect(n.fachada).toBe("tijolo");
    expect(n.pisos[0]!.salas[0]!.fora).toBeUndefined();
    expect(pintarFachada(n, "tijolo")).toBe(n);
  });
  it("salaNoPonto: a sala do ponto (a mais pequena se houver uma dentro de outra)", () => {
    const q = piso(0, [sala("grande", 0, 0, 10, 10), sala("peq", 2, 2, 2, 2)]);
    expect(salaNoPonto(q, 3, 3)?.id).toBe("peq");
    expect(salaNoPonto(q, 8, 8)?.id).toBe("grande");
    expect(salaNoPonto(q, 20, 20)).toBeNull();
  });
});

describe("lerConstrucao guarda os acabamentos e o telhado", () => {
  it("lê o que é válido e deixa cair o resto", () => {
    const c = lerConstrucao({
      v: 1,
      telhado: { forma: "quatro_aguas", cor: "nada" },
      fachada: "tijolo",
      pisos: [{
        nivel: 0,
        salas: [{ id: "a", x: 0, z: 0, larg: 4, prof: 4, chao: "mosaico", dentro: ["pedra", "xpto", null, "azul"], fora: [null, null, null, null] }],
        paredes: [{ id: "w", x1: 5, z1: 0, x2: 9, z2: 0, acab: ["riscas", 7] }],
      }],
    });
    expect(c?.telhado).toEqual({ forma: "quatro_aguas", cor: TELHADO_POR_OMISSAO.cor });
    expect(c?.fachada).toBe("tijolo");
    expect(c?.pisos[0]!.salas[0]!.dentro).toEqual(["pedra", null, null, "azul"]);
    expect(c?.pisos[0]!.salas[0]!.fora).toBeUndefined();
    expect(c?.pisos[0]!.paredes[0]!.acab).toEqual(["riscas", null]);
  });
  it("sem nada disto, a planta fica igual à de antes", () => {
    const c = lerConstrucao({ v: 1, telhado: "x", fachada: "roxo", pisos: [{ nivel: 0, salas: [{ id: "a", x: 0, z: 0, larg: 4, prof: 4 }] }] });
    expect(c && "telhado" in c).toBe(false);
    expect(c && "fachada" in c).toBe(false);
    expect(c?.pisos[0]!.salas[0]).not.toHaveProperty("dentro");
  });
});

describe("o cliente e as ferramentas", () => {
  const base: Construcao = { v: 1, pisos: [piso(0, [sala("a", 0, 0, 4, 4)])] };
  it("o cliente não muda o telhado nem a fachada", () => {
    expect(soMudouOPermitido(base, { ...base, telhado: { forma: "plano", cor: "zinco" } })).toBe(false);
    expect(soMudouOPermitido(base, { ...base, fachada: "tijolo" })).toBe(false);
    expect(soMudouOPermitido(base, { ...base })).toBe(true);
  });
  it("a equipa tem Pintar; a porta e a janela partilham um botão (oito botões)", () => {
    expect(FERRAMENTAS_DO_PAPEL.equipa).toContain("pintar");
    expect(FERRAMENTAS_DO_PAPEL.equipa).toHaveLength(8);
    expect(botaoDaFerramenta("janela")).toBe("porta");
    expect(temFerramenta("equipa", "janela")).toBe(true);
    expect(temFerramenta("cliente", "pintar")).toBe(false);
    expect(dicaDoMomento({ ferramenta: "pintar", papel: "equipa", naMao: null, sel: null })).toMatch(/parede/);
  });
});

describe("zonas ao ar livre", () => {
  const rua = sala("rua", 5, 0, 20, 6, { aberta: true });
  it("não levam telhado", () => expect(zonasATelhar(piso(0, [sala("a", 0, 0, 5, 4), rua]), null)).toEqual([{ x0: 0, z0: 0, x1: 5, z1: 4 }]));
  it("guardam-se e voltam a ler-se; outra coisa que não «sim» não conta", () => {
    const salas = lerConstrucao({ v: 1, pisos: [piso(0, [rua, { ...sala("b", 0, 0, 5, 4), aberta: "sim" } as unknown as SalaC])] })!.pisos[0]!.salas;
    expect(salas[0]!.aberta).toBe(true); expect("aberta" in salas[1]!).toBe(false);
  });
  it("abrir uma sala é mexer na planta: quem só arruma não pode", () => {
    const c = (a: SalaC): Construcao => ({ v: 1, pisos: [piso(0, [a])] }); expect(soMudouOPermitido(c(rua), c(rua))).toBe(true); expect(soMudouOPermitido(c(sala("rua", 5, 0, 20, 6)), c(rua))).toBe(false);
  });
});
