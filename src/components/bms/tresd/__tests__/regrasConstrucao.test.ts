// BMLar Beta: as regras do modo «Construir» (salas, paredes, portas e janelas, objetos, pisos e caves, escolher com o dedo, ler o
// que está gravado) e a planta do edifício feita a partir do que se construiu.
import { describe, expect, it, vi } from "vitest";
import {
  ALT_PAREDE, COORD_MAX, LARGURA_ABERTURA, LIMITES, MODELOS, PEITORIL, adicionarPiso, alvosDosObjetos, apagarItem, construcaoDaPlanta, construcaoVazia, contarPecas, copiarPiso, duplicarObjeto, encaixar,
  encaixarAbertura, escolherItem, lerConstrucao, limitesDaConstrucao, medidasDaSala, modeloPorId, moverItem, mudarPiso, mudarSala, nivelNovo, nomeDoNivel, novaAbertura, novaParede,
  novaSala, novoObjeto, pecasDaParede, pegadaDoObjeto, pisoDaConstrucao, pisoVazio, pontoNoChao, redimensionarSala, removerPiso, rodarObjeto, segmentosDoPiso, temConteudo,
  type Construcao, type PisoC, type Raio,
} from "../regrasConstrucao";
import { usarAMedida } from "../regrasAMedida";
import {
  ALTURAS_PAREDE, ALT_PORTA, ESP_PAREDE, MAX_LIGACOES, MAX_ROTACOES, alvosDasLigacoes, ancoraDoItem, buracosDoPiso, cabeLigacao, cabeNoPiso, cabeOcupante, chaoDaSala,
  encostarObjeto, limitesDoPiso, novaLigacao, pegadaDaLigacao, pisosSemLigacao, rodarAtivo, rodarLigacao, rotDoAtivo,
  type LigacaoC, type ModoParedes, type Ret, type Rot,
} from "../regrasConstrucao";
import { gerarPlanta, type AtivoPlanta } from "../regrasPlanta";

// Dois modelos só dos testes (o catálogo real ainda pode não ter tapetes nem modelos que se encostam): o resto do catálogo fica igual.
vi.mock("../catalogo", async (original) => {
  const m = await original<typeof import("../catalogo")>();
  const extra: import("../catalogo").ModeloC[] = [
    { id: "teste_encosto", nome: "Teste encosto", categoria: "escritorio", larg: 1, prof: 0.4, alt: 2, pecas: [], encosto: "parede" },
    { id: "teste_tapete", nome: "Teste tapete", categoria: "decoracao", larg: 2, prof: 1.5, alt: 0.01, pecas: [], tapete: true },
  ];
  return { ...m, modeloPorId: (id: string) => extra.find((e) => e.id === id) ?? m.modeloPorId(id) };
});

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

  it("o vazio de uma peça deixa tocar no que está atrás", () => {
    // uma janela interior com dois postes até ao teto: por cima do vidro não há nada, e a cadeira está atrás
    const cx = (x: number, y: number, l: number, a: number, p: number) => ({ f: "caixa" as const, x, z: 0, y, l, a, p, cor: "#2f7d4f" });
    const janela = usarAMedida({ nome: "Janela interior", uso: "solto", pecas: [cx(-1, 0, 0.05, 2.4, 0.05), cx(1, 0, 0.05, 2.4, 0.05), cx(0, 0.9, 2, 0.8, 0.04)] })!.id;
    for (const rot of [0, 90] as const) {
      const p = { ...comSala(), objetos: [{ id: "j", modelo: janela, x: 2, z: 2, rot }, { id: "c", modelo: "cadeira", x: rot ? 1 : 2, z: rot ? 2 : 1, rot: 0 as const }] }, al = alvosDosObjetos(p);
      const olhar = (y: number, ate: number) => (rot ? { ox: 4, oy: y, oz: 2, dx: -3, dy: ate - y, dz: 0 } : { ox: 2, oy: y, oz: 4, dx: 0, dy: ate - y, dz: -3 });
      expect(escolherItem(p, al, olhar(5, 0.4)), `por cima ${rot}`).toEqual({ tipo: "objeto", id: "c" });
      expect(escolherItem(p, al, olhar(1.3, 1.3)), `no vidro ${rot}`).toEqual({ tipo: "objeto", id: "j" });
      expect(escolherItem({ ...p, objetos: [p.objetos[0]!] }, al.slice(0, 1), olhar(5, 0.4)), `sem nada atrás ${rot}`).toEqual({ tipo: "objeto", id: "j" });
    }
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

// ---------------------------------------------------------------------------------------------------------------- jogo

const lig = (tipo: LigacaoC["tipo"], x: number, z: number, rot: Rot = 0, id = `l-${x}-${z}`): LigacaoC => ({ id, tipo, x, z, rot });
const area = (rs: readonly Ret[]) => rs.reduce((s, r) => s + (r.x1 - r.x0) * (r.z1 - r.z0), 0);
const sobrepoem = (a: Ret, b: Ret) => a.x0 < b.x1 - 1e-9 && b.x0 < a.x1 - 1e-9 && a.z0 < b.z1 - 1e-9 && b.z0 < a.z1 - 1e-9;
/** Para onde olha a frente de um objeto com esta rotação (pecas3d: rotation y = -rot). */
const frente = (rot: Rot) => {
  const a = (-rot * Math.PI) / 180;
  // a frente com rot 0 é (0, 0, 1); rodada à volta de y por `a`: x' = sen(a), z' = cos(a)
  return { x: Math.round(Math.sin(a)), z: Math.round(Math.cos(a)) };
};
const comLigacoes = (p: PisoC, ...l: LigacaoC[]): PisoC => ({ ...p, ligacoes: [...p.ligacoes, ...l] });

describe("escadas e elevadores", () => {
  it("uma ligação nova encaixa na grelha de meio metro, também nos negativos", () => {
    const l = novaLigacao(pisoVazio(0), "escada", 1.2, -0.3, 90)!;
    expect(l).toMatchObject({ tipo: "escada", x: 1, z: -0.5, rot: 90 });
    expect(pegadaDaLigacao(l)).toEqual({ x0: -0.5, z0: -1.25, x1: 2.5, z1: 0.25 });
    expect(pegadaDaLigacao({ ...l, rot: 0 })).toEqual({ x0: 0.25, z0: -2, x1: 1.75, z1: 1 });
  });

  it("não deixa pôr uma ligação em cima de outra, mas encostada sim; e tem limite", () => {
    const p = comLigacoes(pisoVazio(0), lig("escada", 0, 0));
    expect(novaLigacao(p, "elevador", 0.5, 1, 0)).toBeNull();
    expect(novaLigacao(p, "escada", 1.5, 0, 0)).not.toBeNull(); // as pegadas tocam-se em x = 0,75
    const cheio = { ...pisoVazio(0), ligacoes: Array.from({ length: MAX_LIGACOES }, (_, i) => lig("elevador", i * 3, 0)) };
    expect(novaLigacao(cheio, "elevador", -50, -50, 0)).toBeNull();
  });

  it("roda à volta do centro, e não roda se rodada ficava em cima de outra", () => {
    let p = comLigacoes(pisoVazio(0), lig("escada", 0, 0, 0, "a"));
    p = rodarLigacao(p, "a");
    expect(p.ligacoes[0]).toMatchObject({ x: 0, z: 0, rot: 90 });
    expect(rodarLigacao(rodarLigacao(rodarLigacao(p, "a"), "a"), "a").ligacoes[0]!.rot).toBe(0);
    // uma escada ao lado: deitada já tocava nela
    const apertado = comLigacoes(pisoVazio(0), lig("escada", 0, 0, 0, "a"), lig("escada", 1.5, 0, 0, "b"));
    expect(rodarLigacao(apertado, "a")).toBe(apertado);
    expect(rodarLigacao(apertado, "nada")).toBe(apertado);
  });

  it("move, ancora, escolhe e apaga uma ligação como os outros itens", () => {
    const p = comLigacoes(pisoVazio(0), lig("escada", 0, 0, 0, "a"), lig("elevador", 5, 0, 0, "b"));
    const ref = { tipo: "ligacao" as const, id: "a" };
    expect(ancoraDoItem(p, ref)).toEqual({ x: 0, z: 0 });
    const movida = moverItem(p, ref, -2.2, -3.9);
    expect(movida.ligacoes[0]).toMatchObject({ x: -2, z: -4 });
    // para cima do elevador não vai
    expect(moverItem(p, ref, 4.6, 0.2)).toBe(p);
    expect(apagarItem(p, ref).ligacoes.map((l) => l.id)).toEqual(["b"]);
    expect(escolherItem(p, [], dePique(0.2, 1.2))).toEqual(ref);
    expect(escolherItem(p, alvosDasLigacoes(p), dePique(5, 0.5))).toEqual({ tipo: "ligacao", id: "b" });
    expect(alvosDasLigacoes(p)[0]).toMatchObject({ x: 0, z: 0, larg: 1.5, prof: 3 });
  });

  it("uma ligação conta como conteúdo, entra nos limites e nas peças", () => {
    const p = comLigacoes(pisoVazio(1), lig("elevador", -3, 4));
    expect(temConteudo(p)).toBe(true);
    expect(limitesDoPiso(p)).toEqual({ minX: -4, minZ: 3, maxX: -2, maxZ: 5 });
    expect(contarPecas({ v: 1, pisos: [p] })).toBe(2);
  });

  it("os buracos de um piso vêm das ligações do piso imediatamente abaixo que exista", () => {
    const c: Construcao = {
      v: 1, pisos: [comLigacoes(pisoVazio(-1), lig("elevador", 0, 0)), comLigacoes(pisoVazio(0), lig("escada", 2, 2, 90)), pisoVazio(2)],
    };
    expect(buracosDoPiso(c, 2)).toEqual([{ x0: 0.5, z0: 1.25, x1: 3.5, z1: 2.75 }]);
    expect(buracosDoPiso(c, 0)).toEqual([{ x0: -1, z0: -1, x1: 1, z1: 1 }]);
    expect(buracosDoPiso(c, -1)).toEqual([]);
  });
});

describe("o chão das salas com buracos", () => {
  const sala = { x: -2, z: -1, larg: 6, prof: 4 };

  it("sem buracos ou com um buraco fora da sala, a sala inteira", () => {
    expect(chaoDaSala(sala, [])).toEqual([{ x0: -2, z0: -1, x1: 4, z1: 3 }]);
    expect(chaoDaSala(sala, [{ x0: 10, z0: 10, x1: 12, z1: 12 }])).toEqual([{ x0: -2, z0: -1, x1: 4, z1: 3 }]);
    // encostado à sala por fora também não fura
    expect(chaoDaSala(sala, [{ x0: 4, z0: 0, x1: 6, z1: 2 }])).toHaveLength(1);
  });

  it("um buraco que tapa a sala toda deixa o chão vazio", () => {
    expect(chaoDaSala(sala, [{ x0: -5, z0: -5, x1: 10, z1: 10 }])).toEqual([]);
  });

  const confirmar = (rs: Ret[], buracos: Ret[], esperada: number) => {
    expect(area(rs)).toBeCloseTo(esperada, 6);
    for (let i = 0; i < rs.length; i++) {
      for (let j = i + 1; j < rs.length; j++) expect(sobrepoem(rs[i]!, rs[j]!)).toBe(false);
      for (const b of buracos) expect(sobrepoem(rs[i]!, b)).toBe(false);
      expect(rs[i]!.x0).toBeGreaterThanOrEqual(sala.x);
      expect(rs[i]!.x1).toBeLessThanOrEqual(sala.x + sala.larg);
    }
  };

  it("um buraco no meio: quatro retângulos que não se sobrepõem e cobrem o resto", () => {
    const b = [{ x0: 0, z0: 0, x1: 1.5, z1: 3 }];
    const rs = chaoDaSala(sala, b);
    expect(rs).toHaveLength(3); // o buraco toca na parede do fundo (z = 3): não há faixa atrás
    confirmar(rs, b, 24 - 4.5);
    const meio = [{ x0: 0, z0: 0, x1: 1, z1: 1 }];
    expect(chaoDaSala(sala, meio)).toHaveLength(4);
    confirmar(chaoDaSala(sala, meio), meio, 23);
  });

  it("buracos a meio fora da sala e dois buracos", () => {
    const b = [{ x0: -3, z0: -2, x1: -1, z1: 0 }, { x0: 2, z0: 2, x1: 5, z1: 5 }];
    confirmar(chaoDaSala(sala, b), b, 24 - 1 - 2);
  });
});

describe("pisos sem ligação", () => {
  const comSalaEm = (nivel: number, ...l: LigacaoC[]) => comLigacoes(comSala(nivel), ...l);

  it("um andar sem escada fica sem ligação; com escada no de baixo, não", () => {
    expect(pisosSemLigacao({ v: 1, pisos: [comSalaEm(0), comSalaEm(1)] })).toEqual([1]);
    expect(pisosSemLigacao({ v: 1, pisos: [comSalaEm(0, lig("escada", 1, 1)), comSalaEm(1)] })).toEqual([]);
    expect(pisosSemLigacao({ v: 1, pisos: [comSalaEm(0)] })).toEqual([]);
    expect(pisosSemLigacao(construcaoVazia())).toEqual([]);
  });

  it("as caves chegam-se pela escada da cave (sobe para o rés-do-chão)", () => {
    expect(pisosSemLigacao({ v: 1, pisos: [comSalaEm(-2), comSalaEm(-1), comSalaEm(0)] })).toEqual([-2, -1]);
    expect(pisosSemLigacao({ v: 1, pisos: [comSalaEm(-2, lig("escada", 1, 1)), comSalaEm(-1, lig("escada", 1, 1)), comSalaEm(0)] })).toEqual([]);
    expect(pisosSemLigacao({ v: 1, pisos: [comSalaEm(-2, lig("escada", 1, 1)), comSalaEm(-1), comSalaEm(0)] })).toEqual([-2, -1]);
  });

  it("liga ao piso de cima que exista (salta níveis que não existem) e para num piso vazio sem escada", () => {
    expect(pisosSemLigacao({ v: 1, pisos: [comSalaEm(0, lig("escada", 1, 1)), comSalaEm(3)] })).toEqual([]);
    expect(pisosSemLigacao({ v: 1, pisos: [comSalaEm(0, lig("escada", 1, 1)), pisoVazio(1), comSalaEm(2)] })).toEqual([2]);
    expect(pisosSemLigacao({ v: 1, pisos: [comSalaEm(0, lig("escada", 1, 1)), comLigacoes(pisoVazio(1), lig("elevador", 1, 1)), comSalaEm(2)] })).toEqual([]);
  });

  it("sem rés-do-chão com conteúdo, parte do piso mais baixo que tenha", () => {
    expect(pisosSemLigacao({ v: 1, pisos: [pisoVazio(0), comSalaEm(1, lig("escada", 1, 1)), comSalaEm(2), comSalaEm(4)] })).toEqual([4]);
  });

  it("tirar um piso leva as ligações dele e mantém as rotações", () => {
    const c: Construcao = { v: 1, pisos: [comSalaEm(0, lig("escada", 1, 1)), comSalaEm(1, lig("escada", 1, 1)), comSalaEm(2)], rotacoes: { x: 90 } };
    const sem1 = removerPiso(c, 1);
    expect(sem1.rotacoes).toEqual({ x: 90 });
    expect(pisosSemLigacao(sem1)).toEqual([]); // a escada do 0 passa a dar para o 2
    expect(pisosSemLigacao(removerPiso(c, 0))).toEqual([]);
  });
});

describe("colisões", () => {
  /** Sala de 4 por 3 m em (0, 0), com uma secretária ao meio. */
  const base = () => ({ ...comSala(), objetos: [{ id: "o1", modelo: "secretaria", x: 2, z: 1.5, rot: 0 as Rot }] });

  it("modelo desconhecido não cabe; num sítio livre cabe", () => {
    expect(cabeNoPiso(pisoVazio(0), "nao_existe", 0, 0, 0)).toBe(false);
    expect(cabeNoPiso(pisoVazio(0), "secretaria", -10, -10, 0)).toBe(true);
  });

  it("não fica em cima de outro objeto, a não ser dele próprio; encostado cabe", () => {
    const p = base();
    // (uma mesa de apoio de 0,5 por 0,5; as cadeiras entram por baixo das mesas: construirFeedback.test.ts)
    expect(cabeNoPiso(p, "mesa_apoio", 2, 1.5, 0)).toBe(false);
    expect(cabeNoPiso(p, "secretaria", 2.25, 1.5, 0, { ignorar: "o1" })).toBe(true);
    // a secretária vai de x 1,3 a 2,7: uma mesa de apoio (0,5) com o centro em 3,0 fica a tocar (com a folga de 2 cm)
    expect(cabeNoPiso(p, "mesa_apoio", 3, 1.5, 0)).toBe(true);
    expect(cabeNoPiso(p, "mesa_apoio", 2.75, 1.5, 0)).toBe(false);
  });

  it("a pegada roda com o objeto", () => {
    const p = base();
    // deitada (rot 90) a secretária mede 0,7 em x: a 1,05 de distância em x não toca na outra (que vai até 1,3)
    expect(cabeNoPiso(p, "secretaria", 0.9, 1.5, 90)).toBe(true);
    expect(cabeNoPiso(p, "secretaria", 0.9, 1.5, 0)).toBe(false);
  });

  it("os tapetes cabem sempre e não tapam o lugar de ninguém", () => {
    const p = { ...base(), objetos: [...base().objetos, { id: "t", modelo: "teste_tapete", x: 1, z: 1, rot: 0 as Rot }] };
    expect(cabeNoPiso(p, "teste_tapete", 2, 1.5, 0)).toBe(true);
    expect(cabeNoPiso(p, "cadeira", 0.75, 0.75, 0)).toBe(true);
  });

  it("não fica em cima de uma ligação nem de um ativo", () => {
    const p = comLigacoes(pisoVazio(0), lig("escada", 0, 0));
    expect(cabeNoPiso(p, "cadeira", 0, 1, 0)).toBe(false);
    expect(cabeNoPiso(p, "cadeira", 1.25, 1, 0)).toBe(true);
    const ocupantes = [{ id: "eq", x: -3, z: -3, larg: 1, prof: 1 }];
    expect(cabeNoPiso(p, "cadeira", -3.25, -3, 0, { ocupantes })).toBe(false);
    expect(cabeNoPiso(p, "cadeira", -4.25, -3, 0, { ocupantes })).toBe(true);
  });

  it("não fica atravessado numa parede, mas encostado a ela cabe", () => {
    const p = comSala();
    expect(cabeNoPiso(p, "armario", 2, 0, 0)).toBe(false);
    expect(cabeNoPiso(p, "armario", 2, ESP_PAREDE / 2 + 0.225, 0)).toBe(true);
    expect(cabeNoPiso(p, "armario", 2, -(ESP_PAREDE / 2 + 0.225), 0)).toBe(true);
    // rodado, encostado à parede de x = 4
    expect(cabeNoPiso(p, "armario", 4 - ESP_PAREDE / 2 - 0.225, 1.5, 90)).toBe(true);
    expect(cabeNoPiso(p, "armario", 4 - ESP_PAREDE / 2 - 0.225, 1.5, 0)).toBe(false);
    // parede diagonal solta
    const diag = { ...pisoVazio(0), paredes: [{ id: "d", x1: -2, z1: -2, x2: 2, z2: 2 }] };
    expect(cabeNoPiso(diag, "cadeira", 0, 0, 0)).toBe(false);
    expect(cabeNoPiso(diag, "cadeira", 1, -1, 0)).toBe(true);
  });

  it("uma ligação não fica em cima de objetos, de outras ligações, nem atravessada numa parede", () => {
    const p = comLigacoes(base(), lig("elevador", -3, 0, 0, "e"));
    expect(cabeLigacao(p, "escada", 2, 1.5, 0)).toBe(false);
    expect(cabeLigacao(p, "escada", -2.5, 0, 0)).toBe(false);
    expect(cabeLigacao(p, "elevador", -2.5, 0, 0, "e")).toBe(true);
    expect(cabeLigacao(p, "escada", 0.5, 1.5, 0)).toBe(false); // atravessava a parede da sala
    const comTapete = { ...pisoVazio(0), objetos: [{ id: "t", modelo: "teste_tapete", x: 0, z: 0, rot: 0 as Rot }] };
    expect(cabeLigacao(comTapete, "escada", 0, 0, 90)).toBe(true);
  });

  it("um ativo não fica em cima de objetos, ligações nem paredes", () => {
    const p = comLigacoes(base(), lig("elevador", -3, 0, 0, "e"));
    expect(cabeOcupante(p, { id: "a", x: 1, z: 1, larg: 0.6, prof: 0.6 })).toBe(true);
    expect(cabeOcupante(p, { id: "a", x: 2, z: 1.5, larg: 0.6, prof: 0.6 })).toBe(false);
    expect(cabeOcupante(p, { id: "a", x: 2, z: 1.5, larg: 0.6, prof: 0.6 }, "o1")).toBe(true);
    expect(cabeOcupante(p, { id: "a", x: -3, z: 0.5, larg: 0.6, prof: 0.6 })).toBe(false);
    expect(cabeOcupante(p, { id: "a", x: 4, z: 1.5, larg: 0.6, prof: 0.6 })).toBe(false);
    expect(cabeOcupante(p, { id: "a", x: 3.6, z: 1.5, larg: 0.6, prof: 0.6 })).toBe(true);
  });
});

describe("encostar à parede", () => {
  /** A parede (ponto do segmento mais perto) fica atrás do objeto: o produto da frente pela direção da parede é negativo. */
  const deCostas = (r: { x: number; z: number; rot: Rot }, wx: number, wz: number) => {
    const f = frente(r.rot);
    return (wx - r.x) * f.x + (wz - r.z) * f.z < 0;
  };

  it("encosta as costas à face da parede, do lado onde está o ponto, e vira-se para o outro lado", () => {
    const p = comSala();
    const dentro = encostarObjeto(p, "teste_encosto", 2.1, 0.3, 90);
    expect(dentro).toEqual({ x: 2, z: 0.25, rot: 0, encostado: true });
    expect(deCostas(dentro, 2, 0)).toBe(true);
    const fora = encostarObjeto(p, "teste_encosto", 2, -0.3, 0);
    expect(fora).toEqual({ x: 2, z: -0.25, rot: 180, encostado: true });
    expect(deCostas(fora, 2, 0)).toBe(true);
    const direita = encostarObjeto(p, "teste_encosto", 3.7, 1.6, 0);
    expect(direita).toEqual({ x: 3.75, z: 1.5, rot: 90, encostado: true });
    expect(deCostas(direita, 4, 1.5)).toBe(true);
    const esquerda = encostarObjeto(p, "teste_encosto", 0.2, 1.6, 0);
    expect(esquerda).toEqual({ x: 0.25, z: 1.5, rot: 270, encostado: true });
    expect(deCostas(esquerda, 0, 1.5)).toBe(true);
    for (const r of [dentro, fora, direita, esquerda]) expect(cabeNoPiso(p, "teste_encosto", r.x, r.z, r.rot)).toBe(true);
  });

  it("desliza ao longo da parede sem passar das pontas, também nos negativos", () => {
    const p = { ...pisoVazio(0), paredes: [{ id: "w", x1: 0, z1: 0, x2: 2, z2: 0 }, { id: "v", x1: -3, z1: 2, x2: -3, z2: -2 }] };
    expect(encostarObjeto(p, "teste_encosto", 1.9, 0.3, 0)).toEqual({ x: 1.5, z: 0.25, rot: 0, encostado: true });
    const neg = encostarObjeto(p, "teste_encosto", -3.4, -0.6, 0);
    expect(neg).toEqual({ x: -3.25, z: -0.5, rot: 90, encostado: true });
    expect(deCostas(neg, -3, -0.5)).toBe(true);
    // parede mais curta do que o objeto: fica ao meio
    const curta = { ...pisoVazio(0), paredes: [{ id: "c", x1: 0, z1: 0, x2: 0.5, z2: 0 }] };
    expect(encostarObjeto(curta, "teste_encosto", 0.4, 0.2, 0)).toMatchObject({ x: 0.25, encostado: true });
  });

  it("longe da parede, numa diagonal ou sem encosto: só a grelha fina, a mesma rotação", () => {
    const p = comSala();
    expect(encostarObjeto(p, "teste_encosto", 2.1, 1.4, 90)).toEqual({ x: 2, z: 1.5, rot: 90, encostado: false });
    expect(encostarObjeto(p, "secretaria", 2.1, 0.3, 90)).toEqual({ x: 2, z: 0.25, rot: 90, encostado: false });
    expect(encostarObjeto(p, "nao_existe", 2.1, 0.3, 180)).toEqual({ x: 2, z: 0.25, rot: 180, encostado: false });
    const diag = { ...pisoVazio(0), paredes: [{ id: "d", x1: 0, z1: 0, x2: 3, z2: 3 }] };
    expect(encostarObjeto(diag, "teste_encosto", 1.6, 1.4, 0).encostado).toBe(false);
  });
});

describe("paredes de altura variável", () => {
  const seg = { x1: 0, z1: 0, x2: 6, z2: 0 };
  const aberturas = [{ id: "p", tipo: "porta" as const, x: 1.5, z: 0 }, { id: "j", tipo: "janela" as const, x: 4, z: 0 }];

  it("nas três alturas nenhuma peça tem altura nula ou negativa nem passa do topo", () => {
    for (const modo of Object.keys(ALTURAS_PAREDE) as ModoParedes[]) {
      const alt = ALTURAS_PAREDE[modo];
      const pecas = pecasDaParede(seg, aberturas, alt);
      expect(pecas.length).toBeGreaterThan(0);
      for (const pc of pecas) {
        expect(pc.alt).toBeGreaterThan(0);
        expect(pc.y0).toBeGreaterThanOrEqual(0);
        expect(pc.y0 + pc.alt).toBeLessThanOrEqual(alt + 1e-9);
      }
    }
  });

  it("em baixo não há vidro nem lintel; a meio é a maquete de sempre; em cima há lintel por cima da porta e da janela", () => {
    const baixo = pecasDaParede(seg, aberturas, ALTURAS_PAREDE.baixo);
    expect(baixo.some((x) => x.tipo === "vidro")).toBe(false);
    expect(baixo.every((x) => x.y0 === 0)).toBe(true);
    expect(pecasDaParede(seg, aberturas, ALTURAS_PAREDE.meio)).toEqual(pecasDaParede(seg, aberturas));
    const cima = pecasDaParede(seg, aberturas, ALTURAS_PAREDE.cima);
    const linteis = cima.filter((x) => x.tipo === "parede" && x.y0 === ALT_PORTA);
    expect(linteis).toHaveLength(2);
    expect(linteis[0]!.alt).toBeCloseTo(ALTURAS_PAREDE.cima - ALT_PORTA, 6);
    expect(cima.find((x) => x.tipo === "folha")!.alt).toBe(ALT_PORTA);
    expect(cima.find((x) => x.tipo === "vidro")).toMatchObject({ y0: PEITORIL, alt: ALT_PORTA - PEITORIL });
  });
});

describe("rotação dos ativos e ler o que está gravado", () => {
  it("roda um ativo de 90 em 90 graus; sem registo fica a 0", () => {
    let c = construcaoVazia();
    expect(rotDoAtivo(c, "a")).toBe(0);
    c = rodarAtivo(rodarAtivo(c, "a"), "a");
    expect(rotDoAtivo(c, "a")).toBe(180);
    expect(rotDoAtivo(rodarAtivo(rodarAtivo(c, "a"), "a"), "a")).toBe(0);
    expect(rotDoAtivo(null, "a")).toBe(0);
  });

  it("copiar, mudar e juntar pisos não perde as rotações nem as ligações do destino", () => {
    let c: Construcao = { ...construcaoVazia(), rotacoes: { a: 90 } };
    c = adicionarPiso(c, "cima")!.c;
    c = mudarPiso(c, 0, () => comLigacoes(comSala(0), lig("escada", 1, 1)));
    c = mudarPiso(c, 1, (p) => comLigacoes(p, lig("elevador", 3, 3, 0, "e")));
    const copiada = copiarPiso(c, 0, 1);
    expect(copiada.rotacoes).toEqual({ a: 90 });
    expect(pisoDaConstrucao(copiada, 1)!.ligacoes.map((l) => l.id)).toEqual(["e"]);
    expect(pisoDaConstrucao(copiada, 1)!.salas).toHaveLength(1);
  });

  it("lê ligações, tintas e rotações, e deixa cair o que não presta", () => {
    const json = JSON.parse(JSON.stringify({
      v: 1,
      pisos: [{
        nivel: 0,
        salas: [{ id: "s1", nome: "A", x: 0, z: 0, larg: 4, prof: 3, chao: "madeira", tinta: "azul" }, { id: "s2", nome: "B", x: 5, z: 0, larg: 2, prof: 2, tinta: "neon" }],
        ligacoes: [
          { id: "l1", tipo: "escada", x: 1, z: 1, rot: 90 },
          { id: "l2", tipo: "elevador", x: 1, z: 1, rot: 0 }, // em cima da l1
          { id: "l3", tipo: "foguetao", x: 10, z: 10 },
          { id: "l4", tipo: "elevador", x: "1", z: 10 },
          { id: "l5", tipo: "elevador", x: -10, z: -10, rot: 45 },
          { id: "s1", tipo: "elevador", x: 20, z: 20 }, // id repetido
          "lixo",
        ],
      }],
    }));
    json.rotacoes = JSON.parse('{"a": 90, "b": 45, "c": "180", "__proto__": 90, "d": 0, "e": 270}');
    json.rotacoes["x".repeat(41)] = 90;
    const c = lerConstrucao(json)!;
    const p = c.pisos[0]!;
    expect(p.ligacoes).toEqual([{ id: "l1", tipo: "escada", x: 1, z: 1, rot: 90 }, { id: "l5", tipo: "elevador", x: -10, z: -10, rot: 0 }]);
    expect(p.salas[0]!.tinta).toBe("azul");
    expect("tinta" in p.salas[1]!).toBe(false);
    expect(c.rotacoes).toEqual({ a: 90, d: 0, e: 270 });
    expect(Object.getPrototypeOf(c.rotacoes)).toBe(Object.prototype);
  });

  it("tem limite de ligações por piso e de rotações", () => {
    const muitas = Array.from({ length: MAX_LIGACOES + 5 }, (_, i) => ({ id: `l${i}`, tipo: "elevador", x: i * 3, z: 0, rot: 0 }));
    const rot: Record<string, number> = {};
    for (let i = 0; i < MAX_ROTACOES + 10; i++) rot[`a${i}`] = 90;
    const c = lerConstrucao({ v: 1, pisos: [{ nivel: 0, ligacoes: muitas }], rotacoes: rot })!;
    expect(c.pisos[0]!.ligacoes).toHaveLength(MAX_LIGACOES);
    expect(Object.keys(c.rotacoes!)).toHaveLength(MAX_ROTACOES);
    expect(lerConstrucao({ v: 1, pisos: [{ nivel: 0 }], rotacoes: [90, 180] })!.rotacoes).toBeUndefined();
  });

  it("uma planta antiga (sem ligações, tintas nem rotações) lê-se igual; uma nova faz a ida e volta", () => {
    const antiga = { v: 1, pisos: [{ nivel: 0, salas: [{ id: "s1", nome: "A", x: 0, z: 0, larg: 4, prof: 3, chao: "mosaico", ativoId: null }], paredes: [], aberturas: [], objetos: [] }] };
    expect(lerConstrucao(antiga)).toStrictEqual({ v: 1, pisos: [{ ...antiga.pisos[0], ligacoes: [] }] });
    const nova: Construcao = {
      v: 1, rotacoes: { a: 270 },
      pisos: [{ ...comLigacoes(comSala(0), lig("escada", -1, -1.5, 180, "l")), salas: [{ ...comSala(0).salas[0]!, tinta: "verde" }] }, comSala(1)],
    };
    expect(lerConstrucao(JSON.parse(JSON.stringify(nova)))).toStrictEqual(nova);
    expect(contarPecas(JSON.parse(JSON.stringify(nova)))).toBe(contarPecas(lerConstrucao(JSON.parse(JSON.stringify(nova)))));
  });

  it("começar pela planta automática dá pisos com a lista de ligações vazia", () => {
    const c = construcaoDaPlanta(gerarPlanta([ativo({ tipo: "espaco", piso: "RC" })]), []);
    expect(c.pisos.every((p) => Array.isArray(p.ligacoes) && p.ligacoes.length === 0)).toBe(true);
  });

  it("a planta dá a cada ativo a rotação da construção (0 por omissão) sem trocar a largura e a profundidade", () => {
    const eq = ativo({ id: "eq-r", tipo: "equipamento", piso: "RC", pos_x: 2, pos_z: 2 });
    const outro = ativo({ id: "eq-s", tipo: "equipamento", piso: "RC", pos_x: 5, pos_z: 2 });
    const sem = gerarPlanta([eq, outro]);
    const com = gerarPlanta([eq, outro], { construcao: { ...construcaoVazia(), rotacoes: { "eq-r": 90 } } });
    expect(sem.porAtivo["eq-r"]!.rot).toBe(0);
    expect(com.porAtivo["eq-r"]!.rot).toBe(90);
    expect(com.porAtivo["eq-s"]!.rot).toBe(0);
    expect(com.porAtivo["eq-r"]!.larg).toBe(sem.porAtivo["eq-r"]!.larg);
    expect(com.porAtivo["eq-r"]!.prof).toBe(sem.porAtivo["eq-r"]!.prof);
  });
});
