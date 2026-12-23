import { describe, expect, it } from "vitest";
import { lerConstrucao, pisosSemLigacao, segmentosDoPiso, projetar, type PisoC } from "../tresd/regrasConstrucao";
import { usarAMedida } from "../tresd/regrasAMedida";
import { aparelhosNoDesenho, ativoDoVisto, ativosDoDesenho, comAspetosDe, comRotacoes, jaNaLista, lerResposta, montarEdificio, porJuntar, semOsJuntos, type EdificioLido, type PisoLido, type SalaLida } from "./regrasGerado";

const sala = (chave: string, tipo: string, x: number, z: number, larg: number, prof: number, mais: Partial<SalaLida> = {}): SalaLida => ({ chave, nome: chave, tipo, x, z, larg, prof, certeza: "alta", ...mais });
const piso = (nivel: number, salas: SalaLida[], mais: Partial<PisoLido> = {}): PisoLido => ({ nivel, salas, portas: [], janelas: [], equipamentos: [], ...mais });
const lido = (...pisos: PisoLido[]): EdificioLido => ({ resumo: "", medidas: "estimadas", pisos, duvidas: [] });
const semSobrepor = (p: PisoC) => p.salas.every((a, i) => p.salas.slice(i + 1).every((b) => a.x + a.larg <= b.x || b.x + b.larg <= a.x || a.z + a.prof <= b.z || b.z + b.prof <= a.z));
const portas = (p: PisoC) => p.aberturas.filter((a) => a.tipo === "porta");
/** As salas a que cada porta dá. */
const daPorta = (p: PisoC, a: { x: number; z: number }) => new Set(segmentosDoPiso(p).filter((s) => projetar(s, a.x, a.z).dist < 0.05).map((s) => s.salaId));

describe("montarEdificio", () => {
  it("encaixa na grelha, começa no canto e fecha a folga das paredes", () => {
    const r = montarEdificio(lido(piso(0, [sala("a", "escritorio", 10.1, 5.2, 4.9, 4.1), sala("b", "corredor", 15.4, 5.1, 2.2, 4.2)])))!;
    const [a, b] = r.construcao.pisos[0]!.salas;
    expect([a!.x, a!.z]).toEqual([0, 0]);
    expect(a!.x + a!.larg).toBe(b!.x);
    expect(r.salas).toBe(2);
  });
  it("uma faixa estreita que ninguém viu fecha-se ao meio, e diz-se; uma larga ou com medidas certas fica", () => {
    const duas = (z: number) => [sala("wc", "wc", 0, 0, 3, 2), sala("estar", "estar", 0, z, 3, 3)];
    const r = montarEdificio(lido(piso(0, duas(2.8))))!, [a, b] = r.construcao.pisos[0]!.salas;
    expect(a!.z + a!.prof).toBe(b!.z);
    expect(b!.z).toBeGreaterThan(2); expect(b!.z).toBeLessThan(2.8);
    expect(r.confirmar.some((t) => t.includes("sobrava uma faixa"))).toBe(true);
    const longe = montarEdificio(lido(piso(0, duas(3.5))))!, [c, d] = longe.construcao.pisos[0]!.salas;
    expect(d!.z - (c!.z + c!.prof)).toBeGreaterThan(1);
    const planta = montarEdificio({ ...lido(piso(0, duas(2.8))), medidas: "da_planta" })!, [e, f] = planta.construcao.pisos[0]!.salas;
    expect(f!.z - (e!.z + e!.prof)).toBeCloseTo(0.8, 5);
  });
  it("uma faixa com outra sala no meio não se fecha por cima dela", () => {
    const r = montarEdificio(lido(piso(0, [sala("a", "wc", 0, 0, 5, 2), sala("b", "estar", 0, 3, 5, 3), sala("arr", "arrumos", 3.5, 2, 1.5, 1)])))!;
    expect(semSobrepor(r.construcao.pisos[0]!)).toBe(true);
    expect(r.construcao.pisos[0]!.salas).toHaveLength(3);
  });
  it("salas sobrepostas ficam sem se pisar, e nenhuma pequena se perde", () => {
    const r = montarEdificio(lido(piso(0, [sala("grande", "escritorio", 0, 0, 12, 10), sala("wc", "wc", 0, 7, 3, 3), sala("copa", "copa", 8, 0, 5, 4)])))!;
    const p = r.construcao.pisos[0]!;
    expect(p.salas).toHaveLength(3);
    expect(semSobrepor(p)).toBe(true);
  });
  it("duas salas no mesmo sítio: fica uma e diz-se qual saiu", () => {
    const r = montarEdificio(lido(piso(0, [sala("a", "copa", 0, 0, 4, 4), sala("b", "reunioes", 0, 0, 4, 4)])))!;
    expect(r.construcao.pisos[0]!.salas).toHaveLength(1);
    expect(r.confirmar.some((t) => t.includes("ficou de fora"))).toBe(true);
  });
  it("a porta pedida fica na parede das duas salas, e há sempre porta para a rua no rés do chão", () => {
    const r = montarEdificio(lido(piso(0, [sala("a", "rececao", 0, 0, 5, 4), sala("b", "reunioes", 5, 0, 4, 4)], { portas: [{ de: "a", para: "b" }] })))!;
    const p = r.construcao.pisos[0]!;
    expect(portas(p)).toHaveLength(2);
    expect(portas(p).filter((x) => daPorta(p, x).size === 2)).toHaveLength(1);
    expect(r.confirmar.some((t) => t.includes("porta da rua"))).toBe(true);
  });
  it("com a porta da rua dita, não inventa outra", () => {
    const r = montarEdificio(lido(piso(0, [sala("a", "rececao", 0, 0, 5, 4)], { portas: [{ de: "a", para: "rua" }] })))!;
    expect(portas(r.construcao.pisos[0]!)).toHaveLength(1);
    expect(r.confirmar).toEqual([]);
  });
  it("sem portas nenhumas, chega-se a todas as salas na mesma", () => {
    const r = montarEdificio(lido(piso(1, [sala("c", "corredor", 0, 3, 12, 2), sala("a", "escritorio", 0, 0, 6, 3), sala("b", "escritorio", 6, 0, 6, 3), sala("d", "wc", 0, 5, 4, 3)])))!;
    expect(portas(r.construcao.pisos[0]!)).toHaveLength(3);
  });
  it("janelas só nas paredes que dão para fora", () => {
    const j = (lado: string) => montarEdificio(lido(piso(0, [sala("a", "arrumos", 0, 0, 6, 4), sala("b", "arrumos", 6, 0, 6, 4)], { janelas: [{ sala: "a", lado, quantas: 3 }] })))!.construcao.pisos[0]!.aberturas.filter((x) => x.tipo === "janela");
    expect(j("cima")).toHaveLength(3);
    expect(j("direita")).toHaveLength(0);
    expect(j("cima").every((x) => x.z === 0)).toBe(true);
  });
  it("uma escada liga os dois pisos", () => {
    const planta = [sala("s", "escadas", 0, 0, 3, 4), sala("a", "escritorio", 3, 0, 6, 4)];
    const r = montarEdificio(lido(piso(1, planta.map((s) => ({ ...s, chave: `${s.chave}1` }))), piso(0, planta)))!;
    expect(r.construcao.pisos.map((p) => p.nivel)).toEqual([0, 1]);
    expect(r.construcao.pisos[0]!.ligacoes).toHaveLength(1);
    expect(r.construcao.pisos[1]!.ligacoes).toHaveLength(0);
    expect(pisosSemLigacao(r.construcao)).toEqual([]);
  });
  it("mobila as salas e guarda os equipamentos longe uns dos outros e dentro da sala", () => {
    const r = montarEdificio(lido(piso(0, [sala("a", "escritorio", 0, 0, 8, 6)], { equipamentos: [
      { sala: "a", nome: "Ar condicionado", marca: "Daikin", certeza: "alta" }, { sala: "a", nome: "Extintor", marca: "", certeza: "baixa" }, { sala: "nao_ha", nome: "Quadro elétrico", marca: "", certeza: "media" },
    ] })))!;
    expect(r.construcao.pisos[0]!.objetos.length).toBeGreaterThan(5);
    expect(r.equipamentos).toHaveLength(3);
    expect(new Set(r.equipamentos.map((e) => `${e.x}|${e.z}`)).size).toBe(3);
    expect(r.equipamentos.every((e) => e.x > 0 && e.x < 8 && e.z > 0 && e.z < 6 && e.piso === "RC")).toBe(true);
    expect([...porJuntar(r.equipamentos, [{ nome: "Quadro Eletrico" }])]).toEqual(["e1"]);
    expect(ativoDoVisto(r.equipamentos[0]!)).toMatchObject({ nome: "Ar condicionado", marca: "Daikin", tipo: "equipamento", piso: "RC" });
  });
  it("aguenta disparates sem rebentar", () => {
    expect(montarEdificio(lido())).toBeNull();
    expect(montarEdificio(lido(piso(0, [sala("a", "x", Number.NaN, 0, 4, 4), sala("b", "x", 0, 0, -3, 4)])))).toBeNull();
    const r = montarEdificio(lido(piso(0, [sala("a", "outro", 0, 0, 5000, 0.1)], { portas: [{ de: "a", para: "a" }, { de: "z", para: "rua" }], janelas: [{ sala: "a", lado: "teto", quantas: 9 }] })))!;
    expect(r.construcao.pisos[0]!.salas[0]!.larg).toBe(80);
  });
  it("o que sai volta a ler-se igual da base", () => {
    const r = montarEdificio(lido(piso(0, [sala("a", "loja", 0, 0, 8, 6), sala("b", "wc", 8, 0, 2, 2)])))!;
    expect(lerConstrucao(JSON.parse(JSON.stringify(r.construcao)))).toEqual(r.construcao);
  });
});

describe("nada se perde sem se dizer", () => {
  const eq = (sala: string, nome: string) => ({ sala, nome, marca: "", certeza: "alta" as const });
  it("avisa das salas sem tamanho, das grandes demais, dos pisos vazios e dos equipamentos sem sala", () => {
    const r = montarEdificio(lido(
      piso(0, [sala("a", "rececao", 0, 0, 120, 6), sala("b", "copa", 0, 10, 0, 4)], { equipamentos: [eq("zz", "Caldeira")] }),
      piso(1, [], { equipamentos: [eq("a", "Extintor")] }),
    ))!;
    for (const t of ["o máximo de uma sala", "«b» ficou de fora", "Piso 1: ficou de fora", "«Caldeira»"]) expect(r.confirmar.join("\n").toLowerCase()).toContain(t.toLowerCase());
  });
  it("com muitas dúvidas, as nossas vêm primeiro e diz-se quantas faltam", () => {
    const r = montarEdificio({ ...lido(piso(0, [sala("a", "copa", 0, 0, 4, 4), sala("b", "reunioes", 0, 0, 4, 4)])), duvidas: Array.from({ length: 20 }, (_, i) => `Dúvida ${i}`) })!;
    expect(r.confirmar).toHaveLength(12);
    expect(r.confirmar[0]).toContain("ficou de fora");
    expect(r.confirmar[11]).toContain("E mais");
  });
  it("sem a lista de ativos não se escolhe nenhum equipamento", () => {
    const r = montarEdificio(lido(piso(0, [sala("a", "tecnica", 0, 0, 4, 4)], { equipamentos: [eq("a", "Extintor")] })))!;
    expect(porJuntar(r.equipamentos, null).size).toBe(0);
    expect(jaNaLista(r.equipamentos, [{ nome: "extintor" }]).size).toBe(1);
  });
});

describe("os aparelhos que vieram como objetos", () => {
  it("um frigorífico visto como equipamento também leva categoria", () => { expect(montarEdificio(lido(piso(0, [sala("a", "copa", 0, 0, 4, 4)], { equipamentos: [{ sala: "a", nome: "Frigorífico branco", marca: "", certeza: "alta", modelo: "frigorifico", x: 1, z: 1, virado: "baixo" }] })))!.equipamentos[0]!.categoria).toBe("Eletrodomésticos"); });
  const peca = (nome: string) => usarAMedida({ nome, uso: "em_cima", pecas: [{ f: "caixa", x: 0, z: 0, y: 0.75, l: 0.6, a: 0.4, p: 0.05, cor: "#111111" }] })!, monitor = peca("Monitor preto"), suporte = peca("Suporte de portátil");
  const movel = (modelo: string, x: number) => ({ sala: "a", modelo, x, z: 1, virado: "baixo", exato: true });
  const feito = () => montarEdificio({ ...lido(piso(0, [sala("a", "escritorio", 0, 0, 6, 4, { vista: true })], { moveis: [movel(monitor.id, 1), movel(monitor.id, 3), movel(suporte.id, 5)] })), modelos: { [monitor.id]: monitor.a, [suporte.id]: suporte.a } })!;
  it("propõem-se como ativos, com nomes diferentes, e continuam no desenho", () => {
    const r = feito();
    expect(r.equipamentos.map((e) => [e.nome, e.categoria, e.sala])).toEqual([["Monitor preto", "Informática", "a"], ["Monitor preto 2", "Informática", "a"]]);
    expect(r.construcao.pisos[0]!.objetos).toHaveLength(3); expect(ativosDoDesenho(r.equipamentos)).toHaveLength(0);
    expect(porJuntar(r.equipamentos, []).size).toBe(2);
  });
  it("só os escolhidos saem do desenho, e o ativo fica com o aspeto do monitor", () => {
    const r = feito(), um = r.equipamentos.slice(0, 1), c = lerConstrucao(comRotacoes(semOsJuntos(r.construcao, um), um, () => "ativo-1"))!;
    expect(c.pisos[0]!.objetos).toHaveLength(2); expect(aparelhosNoDesenho(c)).toHaveLength(1);
    expect(c.vistas).toEqual({ "ativo-1": monitor.id }); expect(c.modelos![monitor.id]).toBeTruthy();
    const nova = montarEdificio(lido(piso(0, [sala("b", "copa", 0, 0, 4, 4)])))!.construcao, junta = lerConstrucao(comAspetosDe(nova, c))!;
    expect(junta.vistas).toEqual({ "ativo-1": monitor.id });
  });
});

describe("lerResposta", () => {
  it("só aceita o formato esperado e deita fora o que vier estragado", () => {
    expect(lerResposta(null)).toBeNull();
    expect(lerResposta({ erro: 1 })).toBeNull();
    const r = lerResposta({ resumo: 3, pisos: [{ nivel: 0, salas: [sala("a", "copa", 0, 0, 3, 3), { chave: "b" }, null], portas: "x" }] })!;
    expect(r.pisos[0]!.salas).toHaveLength(1);
    expect(r.pisos[0]!.portas).toEqual([]);
    expect(r.medidas).toBe("estimadas");
  });
});
