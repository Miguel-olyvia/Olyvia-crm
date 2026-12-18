// BMLar Beta: as regras do modo «Construir» (salas, paredes, portas e janelas, objetos, pisos e caves, escolher com o dedo, ler o
// que está gravado) e a planta do edifício feita a partir do que se construiu.
import { describe, expect, it } from "vitest";
import {
  ALT_PAREDE, COORD_MAX, LARGURA_ABERTURA, LIMITES, MODELOS, PEITORIL, adicionarPiso, alvosDosObjetos, apagarItem, construcaoDaPlanta, construcaoVazia, contarPecas, copiarPiso, duplicarObjeto, encaixar,
  encaixarAbertura, escolherItem, lerConstrucao, limitesDaConstrucao, medidasDaSala, modeloPorId, moverItem, mudarPiso, mudarSala, nivelNovo, nomeDoNivel, novaAbertura, novaParede,
  novaSala, novoObjeto, pecasDaParede, pegadaDoObjeto, pisoDaConstrucao, pisoVazio, pontoNoChao, redimensionarSala, removerPiso, rodarObjeto, segmentosDoPiso, temConteudo,
  type Construcao, type PisoC, type Raio,
} from "../regrasConstrucao";
import { gerarPlanta, type AtivoPlanta } from "../regrasPlanta";

let n = 0;
function ativo(p: Partial<AtivoPlanta> & { tipo: AtivoPlanta["tipo"] }): AtivoPlanta {
  n += 1;
  return {
    id: p.id ?? `id-${String(n).padStart(4, "0")}`, codigo: null, nome: `Ativo ${n}`, categoria: null, subcategoria: null, piso: null,
    espaco_id: null, pos_x: null, pos_y: null, pos_z: null, area_m2: null, estado: "ok", ...p,
  };
}
/** Um piso com uma sala de 4 por 3 m no canto (0, 0). */
function comSala(nivel = 0): PisoC {
  const p = pisoVazio(nivel);
  const s = novaSala(p, 0, 0, 4, 3)!;
  return { ...p, salas: [s] };
}
/** Um raio a pique sobre o ponto (x, z). */
const dePique = (x: number, z: number): Raio => ({ ox: x, oy: 20, oz: z, dx: 0, dy: -1, dz: 0 });

describe("salas e paredes", () => {
  it("encaixa na grelha de meio metro", () => {
    expect(encaixar(1.26)).toBe(1.5);
    expect(encaixar(-0.2)).toBe(0);
    expect(encaixar(1.13, 0.25)).toBe(1.25);
  });

  it("desenha uma sala em qualquer sentido do arrasto e dá-lhe nome", () => {
    const p = pisoVazio(0);
    const s = novaSala(p, 4.1, 2.9, 0.1, -0.1)!;
    expect(s).toMatchObject({ x: 0, z: 0, larg: 4, prof: 3, nome: "Sala 1", ativoId: null });
    expect(novaSala({ ...p, salas: [s] }, 5, 0, 8, 2)!.nome).toBe("Sala 2");
  });

  it("recusa uma sala com menos de 1 m de lado e uma parede com menos de meio metro", () => {
    expect(novaSala(pisoVazio(0), 0, 0, 0.4, 3)).toBeNull();
    expect(novaParede(pisoVazio(0), 0, 0, 0.2, 0)).toBeNull();
    expect(novaParede(pisoVazio(0), 0, 0, 3, 0)).toMatchObject({ x1: 0, z1: 0, x2: 3, z2: 0 });
  });

  it("uma parede quase direita fica direita; uma diagonal a sério fica diagonal", () => {
    expect(novaParede(pisoVazio(0), 0, 0, 6, 0.6)).toMatchObject({ x1: 0, z1: 0, x2: 6, z2: 0 });
    expect(novaParede(pisoVazio(0), 2, 0, 2.4, 5)).toMatchObject({ x1: 2, z1: 0, x2: 2, z2: 5 });
    expect(novaParede(pisoVazio(0), 0, 0, 3, 3)).toMatchObject({ x1: 0, z1: 0, x2: 3, z2: 3 });
  });

  it("uma sala tem quatro paredes; uma parede solta junta-se a elas", () => {
    const p = comSala();
    expect(segmentosDoPiso(p)).toHaveLength(4);
    const w = novaParede(p, 6, 0, 6, 4)!;
    expect(segmentosDoPiso({ ...p, paredes: [w] })).toHaveLength(5);
  });

  it("mudar o tamanho da sala respeita o mínimo", () => {
    const p = comSala();
    const id = p.salas[0]!.id;
    expect(redimensionarSala(p, id, 6, 3.5).salas[0]).toMatchObject({ larg: 6, prof: 3.5 });
    expect(redimensionarSala(p, id, 0.2, 3).salas[0]!.larg).toBeGreaterThanOrEqual(1);
  });
});

describe("portas e janelas", () => {
  it("só se põem em cima de uma parede, e ficam encostadas a ela", () => {
    const p = comSala();
    expect(novaAbertura(p, "porta", 2, 1.5)).toBeNull(); // a meio da sala
    const a = novaAbertura(p, "porta", 2.1, 0.3)!; // junto à parede de trás
    expect(a).toMatchObject({ tipo: "porta", z: 0 });
    expect(a.x).toBeCloseTo(2, 0);
  });

  it("não deixa a abertura sair pela ponta da parede", () => {
    const p = comSala();
    const a = encaixarAbertura(p, "janela", 0.1, 0)!;
    expect(a.x).toBeGreaterThanOrEqual(LARGURA_ABERTURA.janela / 2);
  });

  it("a porta abre um vão na parede e a janela deixa o peitoril", () => {
    const seg = { x1: 0, z1: 0, x2: 4, z2: 0 };
    const semNada = pecasDaParede(seg, []);
    expect(semNada).toHaveLength(1);
    expect(semNada[0]).toMatchObject({ tipo: "parede", comp: 4, alt: ALT_PAREDE });

    const comPorta = pecasDaParede(seg, [{ id: "a", tipo: "porta", x: 2, z: 0 }]);
    const paredes = comPorta.filter((x) => x.tipo === "parede");
    expect(paredes).toHaveLength(2);
    expect(paredes.reduce((s, x) => s + x.comp, 0)).toBeCloseTo(4 - LARGURA_ABERTURA.porta, 5);
    expect(comPorta.some((x) => x.tipo === "folha")).toBe(true);

    const comJanela = pecasDaParede(seg, [{ id: "b", tipo: "janela", x: 2, z: 0 }]);
    expect(comJanela.some((x) => x.tipo === "vidro" && x.y0 === PEITORIL)).toBe(true);
    expect(comJanela.some((x) => x.tipo === "parede" && x.alt === PEITORIL)).toBe(true);
  });

  it("uma abertura noutra parede não mexe nesta", () => {
    expect(pecasDaParede({ x1: 0, z1: 0, x2: 4, z2: 0 }, [{ id: "a", tipo: "porta", x: 2, z: 3 }])).toHaveLength(1);
  });

  it("mover a sala leva as portas; apagar a sala tira-as", () => {
    let p = comSala();
    const sala = p.salas[0]!;
    p = { ...p, aberturas: [novaAbertura(p, "porta", 2, 0)!] };
    const movido = moverItem(p, { tipo: "sala", id: sala.id }, 10, 5);
    expect(movido.salas[0]).toMatchObject({ x: 10, z: 5 });
    expect(movido.aberturas[0]).toMatchObject({ x: 12, z: 5 });
    expect(apagarItem(p, { tipo: "sala", id: sala.id }).aberturas).toHaveLength(0);
  });
});

describe("objetos", () => {
  it("o catálogo tem modelos com peças e medidas, sem ids repetidos", () => {
    expect(MODELOS.length).toBeGreaterThanOrEqual(25);
    expect(new Set(MODELOS.map((m) => m.id)).size).toBe(MODELOS.length);
    for (const m of MODELOS) {
      expect(m.pecas.length, m.id).toBeGreaterThan(0);
      expect(m.larg, m.id).toBeGreaterThan(0);
      expect(m.prof, m.id).toBeGreaterThan(0);
      // nenhuma peça sai da pegada do modelo (com 5 cm de folga)
      for (const pc of m.pecas) {
        expect(Math.abs(pc.x) + pc.l / 2, `${m.id} x`).toBeLessThanOrEqual(m.larg / 2 + 0.051);
        expect(Math.abs(pc.z) + pc.p / 2, `${m.id} z`).toBeLessThanOrEqual(m.prof / 2 + 0.051);
        expect(pc.y + pc.a, `${m.id} y`).toBeLessThanOrEqual(m.alt + 0.051);
      }
    }
  });

  it("pousa, roda, duplica e apaga", () => {
    let p = comSala();
    const o = novoObjeto(p, "secretaria", 1.13, 1.38, 0)!;
    expect(o).toMatchObject({ modelo: "secretaria", x: 1.25, z: 1.5, rot: 0 });
    expect(novoObjeto(p, "nao-existe", 1, 1, 0)).toBeNull();
    p = { ...p, objetos: [o] };
    const antes = pegadaDoObjeto(o);
    const rodado = rodarObjeto(p, o.id).objetos[0]!;
    expect(rodado.rot).toBe(90);
    expect(pegadaDoObjeto(rodado)).toMatchObject({ larg: antes.prof, prof: antes.larg });
    const d = duplicarObjeto(p, o.id)!;
    expect(d.p.objetos).toHaveLength(2);
    expect(d.id).not.toBe(o.id);
    expect(apagarItem(d.p, { tipo: "objeto", id: o.id }).objetos).toHaveLength(1);
  });

  it("não deixa passar do limite de objetos num piso", () => {
    const base = novoObjeto(pisoVazio(0), "cadeira", 0, 0, 0)!;
    const cheio: PisoC = { ...pisoVazio(0), objetos: Array.from({ length: LIMITES.objetos }, (_, i) => ({ ...base, id: `o${i}` })) };
    expect(novoObjeto(cheio, "cadeira", 1, 1, 0)).toBeNull();
  });
});

describe("pisos e caves", () => {
  it("dá nome aos níveis", () => {
    expect([0, 1, 12, -1, -2].map(nomeDoNivel)).toEqual(["RC", "Piso 1", "Piso 12", "Cave", "Cave 2"]);
  });

  it("junta andares para cima e caves para baixo, por ordem", () => {
    let c = construcaoVazia();
    expect(nivelNovo(c, "cima")).toBe(1);
    expect(nivelNovo(c, "baixo")).toBe(-1);
    c = adicionarPiso(c, "cima")!.c;
    c = adicionarPiso(c, "baixo")!.c;
    c = adicionarPiso(c, "baixo")!.c;
    expect(c.pisos.map((p) => p.nivel)).toEqual([-2, -1, 0, 1]);
  });

  it("copiar um piso dá ids novos e larga a ligação aos espaços", () => {
    let c: Construcao = { v: 1, pisos: [comSala(0), pisoVazio(1)] };
    c = mudarPiso(c, 0, (p) => mudarSala(p, p.salas[0]!.id, { ativoId: "esp-1" }));
    c = copiarPiso(c, 0, 1);
    const de = pisoDaConstrucao(c, 0)!, para = pisoDaConstrucao(c, 1)!;
    expect(para.salas).toHaveLength(1);
    expect(para.salas[0]!.id).not.toBe(de.salas[0]!.id);
    expect(para.salas[0]!.ativoId).toBeNull();
    expect(de.salas[0]!.ativoId).toBe("esp-1");
  });

  it("tirar um piso deixa sempre pelo menos um", () => {
    let c: Construcao = { v: 1, pisos: [comSala(0), pisoVazio(1)] };
    c = removerPiso(c, 1);
    expect(c.pisos.map((p) => p.nivel)).toEqual([0]);
    expect(removerPiso(c, 0).pisos).toHaveLength(1);
  });

  it("um piso só com portas não conta como construído", () => {
    expect(temConteudo(pisoVazio(0))).toBe(false);
    expect(temConteudo(comSala())).toBe(true);
  });
});

describe("escolher com o dedo", () => {
  it("o raio encontra o chão", () => {
    expect(pontoNoChao(dePique(2, 3))).toMatchObject({ x: 2, z: 3 });
    expect(pontoNoChao({ ox: 0, oy: 5, oz: 0, dx: 1, dy: 0, dz: 0 })).toBeNull(); // paralelo ao chão
  });

  it("um objeto ganha à sala onde está; fora de tudo não se escolhe nada", () => {
    let p = comSala();
    const o = novoObjeto(p, "secretaria", 2, 1.5, 0)!;
    p = { ...p, objetos: [o] };
    const alvos = alvosDosObjetos(p);
    expect(escolherItem(p, alvos, dePique(2, 1.5))).toEqual({ tipo: "objeto", id: o.id });
    expect(escolherItem(p, alvos, dePique(3.5, 2.5))).toEqual({ tipo: "sala", id: p.salas[0]!.id });
    expect(escolherItem(p, alvos, dePique(20, 20))).toBeNull();
  });

  it("uma porta e uma parede solta escolhem-se por cima delas", () => {
    let p = comSala();
    const a = novaAbertura(p, "porta", 2, 0)!;
    const w = novaParede(p, 8, 0, 8, 4)!;
    p = { ...p, aberturas: [a], paredes: [w] };
    expect(escolherItem(p, [], dePique(2, 0.05))).toEqual({ tipo: "abertura", id: a.id });
    expect(escolherItem(p, [], dePique(8.05, 2))).toEqual({ tipo: "parede", id: w.id });
  });
});

describe("medidas", () => {
  it("escreve as medidas da sala à portuguesa", () => {
    expect(medidasDaSala(4.5, 3)).toBe("4,5 × 3 m · 13,5 m²");
  });

  it("os limites juntam todos os pisos", () => {
    const c: Construcao = { v: 1, pisos: [comSala(0), { ...pisoVazio(1), salas: [novaSala(pisoVazio(1), -2, -1, 1, 1)!] }] };
    expect(limitesDaConstrucao(c)).toMatchObject({ minX: -2, minZ: -1, maxX: 4, maxZ: 3 });
    expect(limitesDaConstrucao(construcaoVazia())).toBeNull();
  });
});

describe("ler o que está gravado", () => {
  it("devolve o mesmo que se gravou", () => {
    let p = comSala();
    p = { ...p, aberturas: [novaAbertura(p, "janela", 2, 0)!], objetos: [novoObjeto(p, "sofa", 2, 1.5, 90)!], paredes: [novaParede(p, 6, 0, 6, 3)!] };
    const c: Construcao = { v: 1, pisos: [pisoVazio(-1), p] };
    expect(lerConstrucao(JSON.parse(JSON.stringify(c)))).toEqual(c);
  });

  it("recusa o que não é uma planta", () => {
    for (const mau of [null, undefined, "x", 3, [], {}, { v: 2, pisos: [] }, { v: 1 }, { v: 1, pisos: "x" }]) expect(lerConstrucao(mau)).toBeNull();
  });

  it("deita fora o que vem estragado e mantém o resto", () => {
    const c = lerConstrucao({
      v: 1,
      pisos: [
        {
          nivel: 0,
          salas: [
            { id: "s1", nome: "Boa", x: 0, z: 0, larg: 4, prof: 3, chao: "madeira", ativoId: null },
            { id: "s2", nome: "Sem medidas", x: 0, z: 0, larg: "x", prof: 3 },
            { id: "s3", nome: "Longe", x: 99999, z: 0, larg: 4, prof: 3 },
            "lixo",
          ],
          paredes: [{ id: "w1", x1: 0, z1: 0, x2: 0, z2: 0 }],
          aberturas: [{ id: "a1", tipo: "portão", x: 0, z: 0 }],
          objetos: [{ id: "o1", modelo: "foguetao", x: 1, z: 1, rot: 0 }, { id: "o2", modelo: "cadeira", x: 1, z: 1, rot: 45 }],
        },
        { nivel: "primeiro", salas: [] },
        { nivel: 0, salas: [] },
      ],
    })!;
    expect(c.pisos).toHaveLength(1);
    const p = c.pisos[0]!;
    // a sala «longe» fica, mas dentro dos limites
    expect(p.salas.map((s) => s.id)).toEqual(["s1", "s3"]);
    expect(p.salas[1]!.x).toBeLessThanOrEqual(COORD_MAX);
    expect(p.paredes).toHaveLength(0);
    expect(p.aberturas).toHaveLength(0);
    expect(p.objetos.map((o) => o.id)).toEqual(["o2"]);
    expect([0, 90, 180, 270]).toContain(p.objetos[0]!.rot);
  });

  it("sabe quando a leitura deixou peças de fora", () => {
    const bruto = { v: 1, pisos: [{ nivel: 0, salas: [{ id: "s1", nome: "Boa", x: 0, z: 0, larg: 4, prof: 3 }, { id: "s2", larg: "x" }], objetos: [{ id: "o1", modelo: "foguetao", x: 1, z: 1 }] }] };
    const lido = lerConstrucao(bruto)!;
    expect(contarPecas(bruto)).toBe(4);
    expect(contarPecas(lido)).toBe(2);
    expect(contarPecas(JSON.parse(JSON.stringify(lido)))).toBe(contarPecas(lido));
    expect(contarPecas(null)).toBe(0);
  });

  it("um texto com marcas não passa para o nome da sala tal e qual sem limite", () => {
    const c = lerConstrucao({ v: 1, pisos: [{ nivel: 0, salas: [{ id: "s", nome: "x".repeat(500), x: 0, z: 0, larg: 2, prof: 2 }] }] })!;
    expect(c.pisos[0]!.salas[0]!.nome.length).toBeLessThanOrEqual(60);
  });
});

describe("a planta do edifício com o que se construiu", () => {
  const sala = ativo({ id: "esp-a", tipo: "espaco", nome: "Receção", piso: "RC", area_m2: 20 });
  const outra = ativo({ id: "esp-b", tipo: "espaco", nome: "Arquivo", piso: "RC" });
  const avac = ativo({ id: "eq-a", tipo: "equipamento", nome: "AVAC", espaco_id: "esp-a" });
  const ups = ativo({ id: "eq-b", tipo: "equipamento", nome: "UPS", piso: "Piso 1" });
  const todos = [sala, outra, avac, ups];

  it("sem construção, nada muda: a origem é zero e nenhum piso é construído", () => {
    const p = gerarPlanta(todos);
    expect(p.origemX).toBe(0);
    expect(p.origemZ).toBe(0);
    expect(p.pisos.every((x) => x.construido === null)).toBe(true);
    expect(gerarPlanta(todos, { construcao: construcaoVazia() })).toEqual(p);
  });

  it("a primeira planta do Construir sai da automática: uma sala por espaço, ligada, com porta", () => {
    const c = construcaoDaPlanta(gerarPlanta(todos), todos);
    const rc = pisoDaConstrucao(c, 0)!;
    expect(rc.salas.map((s) => s.ativoId).sort()).toEqual(["esp-a", "esp-b"]);
    expect(rc.salas.find((s) => s.ativoId === "esp-a")!.nome).toBe("Receção");
    expect(rc.aberturas.filter((a) => a.tipo === "porta")).toHaveLength(2);
    // o piso 1 só tem um equipamento: não há salas para lá pôr
    expect(pisoDaConstrucao(c, 1)?.salas ?? []).toHaveLength(0);
  });

  it("num piso construído, o espaço ligado é a sala; o que não tem sala não aparece", () => {
    const rc: PisoC = { ...pisoVazio(0), salas: [{ ...novaSala(pisoVazio(0), 10, 20, 16, 24)!, ativoId: "esp-a" }] };
    const p = gerarPlanta(todos, { construcao: { v: 1, pisos: [rc] } });
    const piso = p.pisos.find((x) => x.chave === "n:0")!;
    expect(piso.construido).toBe(rc);
    const col = p.porAtivo["esp-a"]!;
    expect(col.construida).toBe(true);
    expect(col).toMatchObject({ larg: 6, prof: 4 });
    // o centro da sala, a contar do canto da laje
    expect(col.x + p.origemX).toBeCloseTo(13, 5);
    expect(col.z + p.origemZ).toBeCloseTo(22, 5);
    expect(p.porAtivo["esp-b"]).toBeUndefined();
    // o equipamento do espaço ligado fica dentro da sala
    const eq = p.porAtivo["eq-a"]!;
    expect(eq.x + p.origemX).toBeGreaterThan(10);
    expect(eq.x + p.origemX).toBeLessThan(16);
    expect(eq.z + p.origemZ).toBeGreaterThan(20);
    expect(eq.z + p.origemZ).toBeLessThan(24);
    // o piso 1 continua automático
    expect(p.pisos.find((x) => x.chave === "n:1")!.construido).toBeNull();
    expect(p.porAtivo["eq-b"]).toBeDefined();
  });

  it("uma cave construída aparece como piso, mesmo sem ativos lá", () => {
    const cave: PisoC = { ...pisoVazio(-1), salas: [novaSala(pisoVazio(-1), 0, 0, 5, 5)!] };
    const p = gerarPlanta(todos, { construcao: { v: 1, pisos: [cave] } });
    expect(p.pisos.map((x) => x.chave)).toEqual(["n:-1", "n:0", "n:1"]);
    expect(p.pisos[0]).toMatchObject({ nome: "Cave", indice: 0 });
    expect(p.terreo).toBe("n:0");
  });

  it("a posição gravada de um equipamento é absoluta: fica onde está, com coordenadas negativas e tudo", () => {
    const rc: PisoC = { ...pisoVazio(0), salas: [novaSala(pisoVazio(0), -6, -4, 2, 2)!] };
    const eq = ativo({ id: "eq-c", tipo: "equipamento", piso: "RC", pos_x: -3, pos_z: -1 });
    const p = gerarPlanta([eq], { construcao: { v: 1, pisos: [rc] } });
    expect(p.porAtivo["eq-c"]!.x + p.origemX).toBeCloseTo(-3, 5);
    expect(p.porAtivo["eq-c"]!.z + p.origemZ).toBeCloseTo(-1, 5);
    expect(p.largura).toBeGreaterThanOrEqual(8);
  });

  it("a mesma construção dá sempre a mesma planta", () => {
    const c = construcaoDaPlanta(gerarPlanta(todos), todos);
    const fixo = JSON.parse(JSON.stringify(c)) as Construcao;
    expect(gerarPlanta(todos, { construcao: fixo })).toEqual(gerarPlanta([...todos].reverse(), { construcao: fixo }));
  });

  it("não há modelo do catálogo sem nome", () => {
    expect(modeloPorId("secretaria")?.nome).toBeTruthy();
  });
});
