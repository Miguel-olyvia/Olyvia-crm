// BMLar Beta: as regras do ecrã do modo «Construir» (quem pode mexer em quê, onde pousa o que está na mão, o que o cliente pode
// gravar, os avisos e as dicas).
import { describe, expect, it, vi } from "vitest";
import {
  ESP_PAREDE, adicionarPiso, construcaoVazia, mudarPiso, novaAbertura, novaLigacao, novaParede, novaSala, pisoVazio, rodarAtivo,
  type Construcao, type ObjetoC, type PisoC,
} from "../regrasConstrucao";
import {
  FERRAMENTAS_DO_PAPEL, PREFIXO_BURACO, avisoDePisosSoltos, cabeALigacao, cabeOAtivo, contadores, dicaDoMomento, eEstrutura, itemCabe, juntarRecente, lerModoParedes,
  modelosDeEquipamento, moverObjeto, nivelAceitaEquipamento, nomeDeEquipamento, objetoPousado, ocupantesDoPiso, ondePorALigacao, ondePousa, pegadaDoAtivo, pintarSala, podeMexer,
  pousoComAjuda, seguinteModoParedes, sitioLivrePerto, soMudouOPermitido, textoDoBloqueio,
  type AcaoItem, type AlvoItem,
} from "../regrasConstrutor";

// Três modelos só dos testes (um que se encosta, um tapete e uma caixa), como no teste das regras da construção: o resto do catálogo fica igual.
vi.mock("../catalogo", async (original) => {
  const m = await original<typeof import("../catalogo")>();
  const extra: import("../catalogo").ModeloC[] = [
    { id: "teste_encosto", nome: "Teste encosto", categoria: "escritorio", larg: 1, prof: 0.4, alt: 2, pecas: [], encosto: "parede" },
    { id: "teste_tapete", nome: "Teste tapete", categoria: "decoracao", larg: 2, prof: 1.5, alt: 0.01, pecas: [], tapete: true },
    { id: "teste_caixa", nome: "Teste caixa", categoria: "escritorio", larg: 1, prof: 0.5, alt: 1, pecas: [] },
  ];
  return { ...m, modeloPorId: (id: string) => extra.find((e) => e.id === id) ?? m.modeloPorId(id) };
});

/** Um piso com uma sala de 6 por 4 m no canto (0, 0). */
function comSala(nivel = 0): PisoC {
  const p = pisoVazio(nivel);
  return { ...p, salas: [novaSala(p, 0, 0, 6, 4)!] };
}
const obj = (id: string, modelo: string, x: number, z: number, rot: ObjetoC["rot"] = 0): ObjetoC => ({ id, modelo, x, z, rot });

describe("podeMexer", () => {
  const acoes: AcaoItem[] = ["escolher", "criar", "mover", "rodar", "duplicar", "apagar", "mudar"];
  const estrutura: AlvoItem[] = ["sala", "parede", "abertura", "ligacao", "piso"];

  it("a equipa mexe em toda a estrutura; o cliente em nenhuma", () => {
    for (const t of estrutura) for (const a of acoes) {
      expect(podeMexer("equipa", t, a), `equipa ${t} ${a}`).toBe(true);
      expect(podeMexer("cliente", t, a), `cliente ${t} ${a}`).toBe(false);
      expect(eEstrutura(t)).toBe(true);
    }
  });

  it("os objetos de decoração são dos dois, para tudo", () => {
    for (const a of acoes) {
      expect(podeMexer("equipa", "objeto", a)).toBe(true);
      expect(podeMexer("cliente", { tipo: "objeto" }, a)).toBe(true);
    }
    expect(eEstrutura("objeto")).toBe(false);
    expect(eEstrutura("ativo")).toBe(false);
  });

  it("os equipamentos mudam-se de sítio e rodam-se; só a equipa junta e tira; ninguém duplica no editor", () => {
    for (const papel of ["equipa", "cliente"] as const) {
      expect(podeMexer(papel, "ativo", "escolher")).toBe(true);
      expect(podeMexer(papel, "ativo", "mover")).toBe(true);
      expect(podeMexer(papel, { tipo: "ativo" }, "rodar")).toBe(true);
      expect(podeMexer(papel, "ativo", "duplicar")).toBe(false);
      expect(podeMexer(papel, "ativo", "mudar")).toBe(false);
    }
    expect(podeMexer("equipa", "ativo", "criar")).toBe(true);
    expect(podeMexer("cliente", "ativo", "criar")).toBe(false);
    expect(podeMexer("equipa", "ativo", "apagar")).toBe(true);
    expect(podeMexer("cliente", "ativo", "apagar")).toBe(false);
  });

  it("sem item, nada", () => {
    expect(podeMexer("equipa", null, "escolher")).toBe(false);
    expect(podeMexer("equipa", undefined, "apagar")).toBe(false);
  });

  it("o cliente só tem a Mão, os Objetos e o Apagar; a equipa tem as oito ferramentas", () => {
    expect(FERRAMENTAS_DO_PAPEL.cliente).toEqual(["mao", "objeto", "apagar"]);
    expect(FERRAMENTAS_DO_PAPEL.equipa).toHaveLength(8);
    expect(FERRAMENTAS_DO_PAPEL.equipa).toContain("escadas");
  });
});

describe("soMudouOPermitido", () => {
  function base(): Construcao {
    let p = comSala(0);
    p = { ...p, paredes: [novaParede(p, 1, 1, 3, 1)!] };
    p = { ...p, aberturas: [novaAbertura(p, "porta", 3, 0)!], ligacoes: [novaLigacao(p, "escada", 5, 2, 0)!], objetos: [obj("o1", "secretaria", 2, 2.5)] };
    return { v: 1, pisos: [p, pisoVazio(1)] };
  }

  it("a mesma construção passa", () => {
    const c = base();
    expect(soMudouOPermitido(c, c)).toBe(true);
    expect(soMudouOPermitido(c, JSON.parse(JSON.stringify(c)) as Construcao)).toBe(true);
  });

  it("juntar, mudar, rodar e apagar objetos passa; rodar um equipamento também", () => {
    const c = base();
    const comMais = mudarPiso(c, 0, (p) => ({ ...p, objetos: [...p.objetos, obj("o2", "cadeira", 4, 3, 90)] }));
    const semNenhum = mudarPiso(c, 0, (p) => ({ ...p, objetos: [] }));
    const noutroPiso = mudarPiso(c, 1, (p) => ({ ...p, objetos: [obj("o3", "cadeira", 1, 1)] }));
    expect(soMudouOPermitido(c, comMais)).toBe(true);
    expect(soMudouOPermitido(c, semNenhum)).toBe(true);
    expect(soMudouOPermitido(c, noutroPiso)).toBe(true);
    expect(soMudouOPermitido(c, rodarAtivo(c, "ativo-1"))).toBe(true);
  });

  it("qualquer mudança à estrutura chumba", () => {
    const c = base();
    const muda = (fn: (p: PisoC) => PisoC) => mudarPiso(c, 0, fn);
    expect(soMudouOPermitido(c, muda((p) => ({ ...p, salas: p.salas.map((s) => ({ ...s, larg: s.larg + 1 })) })))).toBe(false);
    expect(soMudouOPermitido(c, muda((p) => ({ ...p, salas: p.salas.map((s) => ({ ...s, nome: "Outra" })) })))).toBe(false);
    expect(soMudouOPermitido(c, muda((p) => pintarSala(p, p.salas[0]!.id, "azul")))).toBe(false);
    expect(soMudouOPermitido(c, muda((p) => ({ ...p, salas: p.salas.map((s) => ({ ...s, chao: "madeira" as const })) })))).toBe(false);
    expect(soMudouOPermitido(c, muda((p) => ({ ...p, salas: [] })))).toBe(false);
    expect(soMudouOPermitido(c, muda((p) => ({ ...p, paredes: [] })))).toBe(false);
    expect(soMudouOPermitido(c, muda((p) => ({ ...p, paredes: p.paredes.map((w) => ({ ...w, x2: w.x2 + 0.5 })) })))).toBe(false);
    expect(soMudouOPermitido(c, muda((p) => ({ ...p, aberturas: p.aberturas.map((a) => ({ ...a, tipo: "janela" as const })) })))).toBe(false);
    expect(soMudouOPermitido(c, muda((p) => ({ ...p, aberturas: [] })))).toBe(false);
    expect(soMudouOPermitido(c, muda((p) => ({ ...p, ligacoes: p.ligacoes.map((l) => ({ ...l, rot: 90 as const })) })))).toBe(false);
    expect(soMudouOPermitido(c, muda((p) => ({ ...p, ligacoes: [...p.ligacoes, { id: "nova", tipo: "elevador" as const, x: 20, z: 20, rot: 0 as const }] })))).toBe(false);
  });

  it("juntar, tirar ou trocar um piso chumba", () => {
    const c = base();
    expect(soMudouOPermitido(c, adicionarPiso(c, "cima")!.c)).toBe(false);
    expect(soMudouOPermitido(c, { ...c, pisos: [c.pisos[0]!] })).toBe(false);
    expect(soMudouOPermitido(c, { ...c, pisos: [c.pisos[0]!, pisoVazio(2)] })).toBe(false);
    expect(soMudouOPermitido(c, { ...c, pisos: [c.pisos[0]!, c.pisos[0]!] })).toBe(false);
  });

  it("a ordem das peças e dos pisos não conta; escrever a tinta de omissão numa sala que não a tinha conta como mudança", () => {
    const c = base();
    const p0 = c.pisos[0]!;
    const s2 = novaSala(p0, 10, 10, 13, 13)!;
    const a: Construcao = { ...c, pisos: [{ ...p0, salas: [...p0.salas, s2] }, c.pisos[1]!] };
    const b: Construcao = { ...c, pisos: [c.pisos[1]!, { ...p0, salas: [s2, ...p0.salas] }] };
    expect(soMudouOPermitido(a, b)).toBe(true);
    const comTinta = mudarPiso(a, 0, (p) => ({ ...p, salas: p.salas.map((s) => ({ ...s, tinta: "branco" as const })) }));
    expect(soMudouOPermitido(a, comTinta)).toBe(false);
  });
});

describe("pintarSala", () => {
  it("pinta a sala pedida e deixa as outras", () => {
    const p0 = comSala();
    const s2 = novaSala(p0, 10, 0, 13, 3)!;
    const p = { ...p0, salas: [...p0.salas, s2] };
    const pintado = pintarSala(p, s2.id, "verde");
    expect(pintado.salas[1]!.tinta).toBe("verde");
    expect(pintado.salas[0]).toBe(p.salas[0]);
  });
  it("a mesma tinta (ou a de omissão numa sala por pintar) não muda nada", () => {
    const p = comSala();
    expect(pintarSala(p, p.salas[0]!.id, "branco")).toBe(p);
    const azul = pintarSala(p, p.salas[0]!.id, "azul");
    expect(pintarSala(azul, p.salas[0]!.id, "azul")).toBe(azul);
    expect(pintarSala(p, "nao-existe", "azul")).toBe(p);
  });
});

describe("ocupantes", () => {
  it("a pegada de um ativo roda e usa as medidas do modelo do catálogo, se houver", () => {
    expect(pegadaDoAtivo("forma-que-nao-existe", 2, 1, 0)).toEqual({ larg: 2, prof: 1 });
    expect(pegadaDoAtivo("forma-que-nao-existe", 2, 1, 90)).toEqual({ larg: 1, prof: 2 });
    expect(pegadaDoAtivo("forma-que-nao-existe", 2, 1, 180)).toEqual({ larg: 2, prof: 1 });
    // «avac» tem modelo no catálogo: as medidas dadas (9 × 9) não contam
    const avac = pegadaDoAtivo("avac", 9, 9, 0), rodado = pegadaDoAtivo("avac", 9, 9, 270);
    expect(avac.larg).toBeLessThan(9);
    expect(rodado).toEqual({ larg: avac.prof, prof: avac.larg });
  });
  it("os ocupantes de um piso são os ativos e os buracos", () => {
    const o = ocupantesDoPiso([{ id: "a", x: 1, z: 2, forma: "x", larg: 2, prof: 1, rot: 90 }], [{ x0: 4, z0: 0, x1: 5.5, z1: 3 }]);
    expect(o).toEqual([
      { id: "a", x: 1, z: 2, larg: 1, prof: 2 },
      { id: `${PREFIXO_BURACO}0`, x: 4.75, z: 1.5, larg: 1.5, prof: 3 },
    ]);
  });
});

describe("ondePousa e objetoPousado", () => {
  it("um objeto solto encaixa na grelha fina e cabe em chão livre", () => {
    const p = comSala();
    const r = ondePousa(p, { tipo: "objeto", modelo: "teste_caixa" }, 2.13, 2.06, 90, []);
    expect(r).toEqual({ x: 2.25, z: 2, rot: 90, encostado: false, cabe: true });
    const o = objetoPousado(p, "teste_caixa", r)!;
    expect(o).toMatchObject({ modelo: "teste_caixa", x: 2.25, z: 2, rot: 90 });
  });

  it("por cima de outro objeto, de um ativo ou de um buraco não cabe", () => {
    const p = { ...comSala(), objetos: [obj("o1", "teste_caixa", 2, 2)] };
    const mao = { tipo: "objeto", modelo: "teste_caixa" } as const;
    expect(ondePousa(p, mao, 2.25, 2, 0, []).cabe).toBe(false);
    expect(ondePousa(p, mao, 4, 2, 0, []).cabe).toBe(true);
    expect(ondePousa(p, mao, 4, 2, 0, [{ id: "a", x: 4.2, z: 2, larg: 1, prof: 1 }]).cabe).toBe(false);
    expect(ondePousa(p, mao, 4, 2, 0, ocupantesDoPiso([], [{ x0: 3.5, z0: 1, x1: 5, z1: 4 }])).cabe).toBe(false);
  });

  it("rodado pode caber onde de frente não cabia", () => {
    // um corredor de 0,75 m entre dois objetos: a caixa (1 × 0,5) só cabe ao comprido
    const p = { ...comSala(), objetos: [obj("o1", "teste_caixa", 1.5, 2, 90), obj("o2", "teste_caixa", 2.75, 2, 90)] };
    const mao = { tipo: "objeto", modelo: "teste_caixa" } as const;
    expect(ondePousa(p, mao, 2.125, 2, 0, []).cabe).toBe(false);
    expect(ondePousa(p, mao, 2.125, 2, 90, []).cabe).toBe(true);
  });

  it("um modelo que se encosta cola-se à parede e vira-se sozinho: a rotação da mão não conta", () => {
    const p = comSala();
    const r = ondePousa(p, { tipo: "objeto", modelo: "teste_encosto" }, 3, 0.3, 90, []);
    expect(r.encostado).toBe(true);
    expect(r.rot).toBe(0);
    expect(r.z).toBeCloseTo(ESP_PAREDE / 2 + 0.2, 5);
    expect(r.cabe).toBe(true);
    // o objeto nasce exatamente onde o fantasma estava (não volta a encaixar na grelha)
    expect(objetoPousado(p, "teste_encosto", r)).toMatchObject({ x: r.x, z: r.z, rot: 0 });
    // longe das paredes fica solto, com a rotação da mão
    expect(ondePousa(p, { tipo: "objeto", modelo: "teste_encosto" }, 3, 2, 90, [])).toMatchObject({ encostado: false, rot: 90 });
  });

  it("os tapetes cabem sempre, mesmo por baixo de outros objetos, e não tiram o lugar a ninguém", () => {
    const p = { ...comSala(), objetos: [obj("o1", "teste_caixa", 2, 2)] };
    expect(ondePousa(p, { tipo: "objeto", modelo: "teste_tapete" }, 2, 2, 0, [{ id: "a", x: 2, z: 2, larg: 1, prof: 1 }]).cabe).toBe(true);
    const comTapete = { ...comSala(), objetos: [obj("t", "teste_tapete", 2, 2)] };
    expect(ondePousa(comTapete, { tipo: "objeto", modelo: "teste_caixa" }, 2, 2, 0, []).cabe).toBe(true);
  });

  it("um modelo que não existe não cabe nem nasce", () => {
    const p = comSala();
    expect(ondePousa(p, { tipo: "objeto", modelo: "nao-existe" }, 2, 2, 0, []).cabe).toBe(false);
    expect(objetoPousado(p, "nao-existe", { x: 2, z: 2, rot: 0 })).toBeNull();
  });

  it("uma ligação encaixa de meio em meio metro e não cabe em cima de outra, de um objeto ou de um ativo; em cima de um buraco cabe", () => {
    const p = { ...comSala(), objetos: [obj("o1", "teste_caixa", 1, 1)] };
    const escada = { tipo: "ligacao", qual: "escada" } as const;
    expect(ondePousa(p, escada, 4.2, 2.2, 0, [])).toEqual({ x: 4, z: 2, rot: 0, encostado: false, cabe: true });
    expect(ondePousa(p, escada, 1, 1.5, 0, []).cabe).toBe(false);
    expect(ondePousa(p, escada, 4, 2, 0, [{ id: "a", x: 4, z: 2, larg: 0.6, prof: 0.6 }]).cabe).toBe(false);
    expect(ondePousa(p, escada, 4, 2, 0, ocupantesDoPiso([], [{ x0: 3.25, z0: 0.5, x1: 4.75, z1: 3.5 }])).cabe).toBe(true);
    const comEscada = { ...p, ligacoes: [novaLigacao(p, "escada", 4, 2, 0)!] };
    expect(ondePousa(comEscada, { tipo: "ligacao", qual: "elevador" }, 4.5, 2, 0, []).cabe).toBe(false);
    expect(cabeALigacao(comEscada, "escada", 4, 2, 0, [], comEscada.ligacoes[0]!.id)).toBe(true);
  });

  it("um equipamento novo pousa como um objeto", () => {
    const p = { ...comSala(), objetos: [obj("o1", "teste_caixa", 2, 2)] };
    expect(ondePousa(p, { tipo: "equipamento", modelo: "teste_caixa" }, 2, 2, 0, []).cabe).toBe(false);
    expect(ondePousa(p, { tipo: "equipamento", modelo: "teste_caixa" }, 4, 3, 0, []).cabe).toBe(true);
  });
});

describe("mover e largar", () => {
  it("moverObjeto encaixa na grelha e encosta os que se encostam", () => {
    const p = { ...comSala(), objetos: [obj("o1", "teste_caixa", 2, 2), obj("o2", "teste_encosto", 3, 2, 90)] };
    expect(moverObjeto(p, "o1", 3.1, 1.4).objetos[0]).toMatchObject({ x: 3, z: 1.5, rot: 0 });
    const encostado = moverObjeto(p, "o2", 0.3, 2).objetos[1]!;
    expect(encostado.rot).toBe(270);
    expect(encostado.x).toBeCloseTo(ESP_PAREDE / 2 + 0.2, 5);
    expect(moverObjeto(p, "o1", 2.05, 2.05)).toBe(p);
    expect(moverObjeto(p, "nao-existe", 1, 1)).toBe(p);
  });

  it("itemCabe: um objeto largado em cima de outro, de um ativo ou atravessado numa parede não cabe", () => {
    const p = { ...comSala(), objetos: [obj("o1", "teste_caixa", 2, 2), obj("o2", "teste_caixa", 2.5, 2)] };
    expect(itemCabe(p, { tipo: "objeto", id: "o2" }, [])).toBe(false);
    const longe = moverObjeto(p, "o2", 4.5, 3);
    expect(itemCabe(longe, { tipo: "objeto", id: "o2" }, [])).toBe(true);
    expect(itemCabe(longe, { tipo: "objeto", id: "o2" }, [{ id: "a", x: 4.5, z: 3, larg: 0.6, prof: 0.6 }])).toBe(false);
    expect(itemCabe(moverObjeto(p, "o2", 6, 2), { tipo: "objeto", id: "o2" }, [])).toBe(false); // em cima da parede da direita
  });

  it("itemCabe: uma ligação em cima de um objeto ou de um ativo não cabe; um ativo em cima de um objeto, de outro ativo ou de um buraco também não", () => {
    const base = { ...comSala(), objetos: [obj("o1", "teste_caixa", 1, 1)] };
    const l = novaLigacao(base, "elevador", 1.5, 1.5, 0)!;
    const p = { ...base, ligacoes: [l] };
    expect(itemCabe(p, { tipo: "ligacao", id: l.id }, [])).toBe(false);
    const livre = { ...base, ligacoes: [{ ...l, x: 4, z: 2 }] };
    expect(itemCabe(livre, { tipo: "ligacao", id: l.id }, [])).toBe(true);
    expect(itemCabe(livre, { tipo: "ligacao", id: l.id }, [{ id: "a", x: 4, z: 2, larg: 0.6, prof: 0.6 }])).toBe(false);

    const a = { id: "a", x: 1, z: 1, larg: 0.6, prof: 0.6 };
    expect(itemCabe(base, { tipo: "ativo", id: "a" }, [a])).toBe(false); // em cima do objeto
    const a2 = { ...a, x: 3, z: 3 };
    expect(itemCabe(base, { tipo: "ativo", id: "a" }, [a2])).toBe(true);
    expect(itemCabe(base, { tipo: "ativo", id: "a" }, [a2, { id: "b", x: 3.2, z: 3, larg: 0.6, prof: 0.6 }])).toBe(false);
    expect(itemCabe(base, { tipo: "ativo", id: "a" }, [a2, ...ocupantesDoPiso([], [{ x0: 2, z0: 2, x1: 4, z1: 4 }])])).toBe(false);
    expect(cabeOAtivo(base, { ...a, x: 6, z: 2 }, [])).toBe(false); // atravessado na parede
  });

  it("itemCabe: a estrutura cabe sempre, e o que já não existe também (não prende o arrasto)", () => {
    const p = comSala();
    expect(itemCabe(p, { tipo: "sala", id: p.salas[0]!.id }, [])).toBe(true);
    expect(itemCabe(p, { tipo: "objeto", id: "x" }, [])).toBe(true);
    expect(itemCabe(p, { tipo: "ativo", id: "x" }, [])).toBe(true);
  });
});

describe("pisos soltos", () => {
  function quatroPisos(): Construcao {
    return { v: 1, pisos: [comSala(-1), comSala(0), comSala(1), comSala(2)] };
  }
  it("sem pisos soltos não há aviso", () => {
    expect(avisoDePisosSoltos(construcaoVazia())).toBeNull();
    expect(avisoDePisosSoltos({ v: 1, pisos: [comSala(0)] })).toBeNull();
  });
  it("avisa do piso solto mais perto do rés-do-chão e diz onde pôr a escada", () => {
    const c = quatroPisos();
    const a = avisoDePisosSoltos(c)!;
    expect([1, -1]).toContain(a.nivel);
    expect(a.texto).toMatch(/não tem escadas nem elevador \(e mais 2\)$/);
    // ligado o RC ao piso 1 e a cave ao RC, sobra o piso 2: a escada põe-se no piso 1
    let ligado = mudarPiso(c, 0, (p) => ({ ...p, ligacoes: [novaLigacao(p, "escada", 3, 2, 0)!] }));
    ligado = mudarPiso(ligado, -1, (p) => ({ ...p, ligacoes: [novaLigacao(p, "escada", 3, 2, 0)!] }));
    expect(avisoDePisosSoltos(ligado)).toEqual({ nivel: 2, irPara: 1, texto: "O Piso 2 não tem escadas nem elevador" });
  });
  it("uma ligação fica no piso de baixo: para um andar, no piso logo abaixo; para uma cave, na própria cave", () => {
    const c = quatroPisos();
    expect(ondePorALigacao(c, 2)).toBe(1);
    expect(ondePorALigacao(c, 1)).toBe(0);
    expect(ondePorALigacao(c, -1)).toBe(-1);
    expect(ondePorALigacao({ v: 1, pisos: [comSala(0), comSala(3)] }, 3)).toBe(0);
    expect(avisoDePisosSoltos({ v: 1, pisos: [comSala(0), comSala(-1)] })).toMatchObject({ nivel: -1, irPara: -1, texto: "A Cave não tem escadas nem elevador" });
  });
});

describe("pequenas coisas do ecrã", () => {
  it("as paredes lembram-se da escolha; um valor estranho dá «recortadas»", () => {
    expect(lerModoParedes("cima")).toBe("cima");
    expect(lerModoParedes("baixo")).toBe("baixo");
    expect(lerModoParedes("meio")).toBe("meio");
    expect(lerModoParedes("recorte")).toBe("recorte");
    // por omissão, recortadas (como nos jogos de construção)
    expect(lerModoParedes(null)).toBe("recorte");
    expect(lerModoParedes("__proto__")).toBe("recorte");
    expect(seguinteModoParedes("recorte")).toBe("cima");
    expect(seguinteModoParedes("cima")).toBe("meio");
    expect(seguinteModoParedes("meio")).toBe("baixo");
    expect(seguinteModoParedes("baixo")).toBe("recorte");
  });
  it("o sítio livre mais perto: o próprio ponto se couber; senão procura à volta; null se não houver lugar", () => {
    const p = comSala();
    const mao = { tipo: "objeto" as const, modelo: "teste_caixa" };
    expect(sitioLivrePerto(p, mao, 3, 2, 0, [])).toEqual({ x: 3, z: 2 });
    // o ponto está ocupado por um equipamento: sai um sítio ao lado, que cabe, a menos de 2 m
    const ocupado = [{ id: "a", x: 3, z: 2, larg: 1.2, prof: 1.2 }];
    expect(ondePousa(p, mao, 3, 2, 0, ocupado).cabe).toBe(false);
    const perto = sitioLivrePerto(p, mao, 3, 2, 0, ocupado);
    expect(perto).not.toBeNull();
    expect(ondePousa(p, mao, perto!.x, perto!.z, 0, ocupado).cabe).toBe(true);
    expect(Math.hypot(perto!.x - 3, perto!.z - 2)).toBeLessThan(2);
    // tudo tapado à volta: não inventa
    expect(sitioLivrePerto(p, mao, 3, 2, 0, [{ id: "a", x: 3, z: 2, larg: 200, prof: 200 }], 4)).toBeNull();
  });
  it("pouso com ajuda: em cima de outro objeto fica mesmo ao lado, na mesma sala; sem lugar, diz no que bate", () => {
    const base = comSala();
    const p: PisoC = { ...base, objetos: [{ id: "o1", modelo: "teste_caixa", x: 3, z: 2, rot: 0 }] };
    const mao = { tipo: "objeto" as const, modelo: "teste_caixa" };
    const r = pousoComAjuda(p, mao, 3, 2, 0, []);
    expect(r.desviou).toBe(true);
    expect(r.pouso.cabe).toBe(true);
    expect(r.bloqueio).toEqual({ tipo: "objeto", id: "o1", modelo: "teste_caixa" });
    expect(Math.hypot(r.pouso.x - 3, r.pouso.z - 2)).toBeLessThanOrEqual(1.5 * Math.SQRT2);
    expect(r.pouso.x).toBeGreaterThan(0); expect(r.pouso.x).toBeLessThan(6);
    // no sítio livre não há desvio
    expect(pousoComAjuda(p, mao, 1, 1, 0, []).desviou).toBe(false);
    // um equipamento enorme tapa tudo: não pousa, e diz no que bate
    const tapado = pousoComAjuda(p, mao, 5, 3, 0, [{ id: "eq", x: 3, z: 2, larg: 40, prof: 40 }]);
    expect(tapado.pouso.cabe).toBe(false);
    expect(textoDoBloqueio(tapado.bloqueio, () => "AVAC da sala")).toBe("Não cabe aqui: bate em AVAC da sala.");
    expect(textoDoBloqueio({ tipo: "objeto", id: "o1", modelo: "teste_caixa" })).toBe("Não cabe aqui: bate em «Teste caixa».");
    expect(textoDoBloqueio({ tipo: "parede" })).toMatch(/parede/);
  });
  it("os recentes: o último primeiro, sem repetidos, no máximo oito", () => {
    expect(juntarRecente(["a", "b", "c"], "b")).toEqual(["b", "a", "c"]);
    expect(juntarRecente(["1", "2", "3", "4", "5", "6", "7", "8"], "9")).toEqual(["9", "1", "2", "3", "4", "5", "6", "7"]);
  });
  it("os equipamentos que se podem juntar: todos os técnicos à vista, com forma pedível ou sem forma (vão como caixa)", () => {
    const lista = modelosDeEquipamento();
    expect(lista.length).toBeGreaterThanOrEqual(35);
    for (const m of lista) {
      expect(m.categoria, m.id).toBe("tecnico");
      expect(["avac", "elevador", "quadro", "extintor", "ups", "caixa"], m.id).toContain(m.forma ?? "caixa");
    }
    const ids = lista.map((m) => m.id);
    for (const id of ["chiller", "gerador", "uta", "deposito_agua", "posto_transformacao", "sprinkler", "luz_emergencia"]) expect(ids, id).toContain(id);
    expect(ids).not.toContain("posto_atendimento");
  });
  it("o nome de um equipamento: limpo, obrigatório e até 120 letras", () => {
    expect(nomeDeEquipamento("  AVAC   da  sala 2 ")).toBe("AVAC da sala 2");
    expect(nomeDeEquipamento("   ")).toBeNull();
    expect(nomeDeEquipamento("x".repeat(300))).toHaveLength(120);
  });
  it("só se junta equipamento em pisos de nível inteiro entre a cave 5 e o piso 60 (o que o pedido aceita)", () => {
    for (const n of [-5, -1, 0, 1, 60]) expect(nivelAceitaEquipamento(n)).toBe(true);
    for (const n of [0.5, 98, 99, -6, 61, Number.NaN]) expect(nivelAceitaEquipamento(n)).toBe(false);
  });
  it("os contadores, com singular e plural", () => {
    expect(contadores({ salas: [], objetos: [] }, 0)).toBe("0 salas · 0 objetos · 0 equipamentos");
    const p = { ...comSala(), objetos: [obj("o", "cadeira", 1, 1)] };
    expect(contadores(p, 1)).toBe("1 sala · 1 objeto · 1 equipamento");
    expect(contadores({ ...p, objetos: [...p.objetos, obj("o2", "cadeira", 2, 1)] }, 3)).toBe("1 sala · 2 objetos · 3 equipamentos");
  });
  it("a dica muda com a ferramenta e com o que está na mão ou escolhido", () => {
    const d = (m: Partial<Parameters<typeof dicaDoMomento>[0]>) => dicaDoMomento({ ferramenta: "mao", papel: "equipa", naMao: null, sel: null, ...m });
    expect(d({ ferramenta: "objeto" })).toMatch(/catálogo/);
    expect(d({ ferramenta: "objeto", naMao: "objeto" })).toMatch(/pousar/);
    expect(d({ ferramenta: "objeto", naMao: "equipamento" })).toMatch(/equipamento/);
    expect(d({ ferramenta: "escadas", naMao: "ligacao" })).toMatch(/piso de cima/);
    expect(d({ sel: "objeto" })).toMatch(/Arraste/);
    expect(d({})).not.toBe(d({ papel: "cliente" }));
    const todas = new Set(FERRAMENTAS_DO_PAPEL.equipa.map((f) => d({ ferramenta: f })));
    expect(todas.size).toBe(8);
    for (const t of todas) expect(t.length).toBeLessThanOrEqual(80);
  });
});
