import { describe, expect, it } from "vitest";
import { escolherMomentos } from "./momentos";
import { PARADO, aComparar, deOutraDivisao, deslizou, emparelhar, encaixar, escolherSemPerder, juntarLido, juntarPassos, miniatura, novaVista, parteLida, passar, pontosDe, tamanhoDaGrelha, tirarLido, tonsGuardados, verAgora, type Lido, type Vista } from "./regrasLido";

const L = 320, A = 180;
/** Uma parede comprida com quadros e móveis ao acaso; a câmara vê um bocado dela a partir de (dx, dy). */
const parede = (() => {
  let s = 5; const acaso = () => { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  const W = 1400, H = 260, c = new Uint8Array(W * H).fill(150);
  for (let k = 0; k < 260; k++) { const x = Math.floor(acaso() * W), y = Math.floor(acaso() * H), w = 8 + Math.floor(acaso() * 40), h = 8 + Math.floor(acaso() * 30), v = Math.floor(acaso() * 255); for (let j = y; j < Math.min(H, y + h); j++) for (let i = x; i < Math.min(W, x + w); i++) c[j * W + i] = v; }
  return (dx: number, dy = 40) => Uint8Array.from({ length: L * A }, (_, i) => c[(Math.floor(i / L) + dy) * W + (i % L) + dx]!);
})();
const lisa = new Uint8Array(L * A).fill(180);
const ver = (v: Vista, c: Uint8Array, rumo: number | null = null) => { const p = pontosDe(c, L, A), mini = miniatura(c, L, A); verAgora(v, p, mini, rumo); return { p, mini }; };
const ler = (v: Vista, c: Uint8Array): Lido => { const { p, mini } = ver(v, c); return juntarLido(v, { t: 0, rumo: null, p, tons: tonsGuardados(mini, v) }, PARADO); };
const coluna = (v: Vista, x: number) => { const { gl, ga } = tamanhoDaGrelha(L, A); let s = 0; for (let y = 0; y < ga; y++) s += v.verde[y * gl + Math.floor(x * gl)]! >= 0.5 ? 1 : 0; return s / ga; };

describe("reconhecer o que já se viu", () => {
  it("a mesma parede um pouco ao lado encaixa no sítio certo", () => {
    const a = pontosDe(parede(300), L, A), b = pontosDe(parede(330), L, A), e = encaixar(a, b, emparelhar(a, b))!;
    expect(e).not.toBeNull();
    expect(passar(e.m, 160, 90)[0]).toBeGreaterThan(120); expect(passar(e.m, 160, 90)[0]).toBeLessThan(140);
  });
  it("outra parede não encaixa, e uma lisa não tem pontos", () => {
    const a = pontosDe(parede(0), L, A), b = pontosDe(parede(900), L, A);
    expect(encaixar(a, b, emparelhar(a, b))).toBeNull();
    expect(pontosDe(lisa, L, A).n).toBe(0);
  });
  it("sem cantos, vê-se para onde deslizou a imagem inteira", () => {
    const d = deslizou(miniatura(parede(300), L, A), miniatura(parede(320), L, A))!;
    expect(d[0]).toBeCloseTo(-20, -1); expect(Math.abs(d[1])).toBeLessThan(3);
    expect(deslizou(miniatura(lisa, L, A), miniatura(lisa, L, A))).toBeNull();
  });
});

describe("o verde", () => {
  it("começa vazio, e só depois de guardar fica verde", () => {
    const v = novaVista(L, A);
    ver(v, parede(300)); expect(parteLida(v.verde)).toBe(0);
    ler(v, parede(300)); ver(v, parede(300)); ver(v, parede(300));
    expect(parteLida(v.verde)).toBeGreaterThan(0.9);
  });
  it("ao virar, o lado novo fica por ler e o que já se leu segue as coisas", () => {
    const v = novaVista(L, A); ler(v, parede(300));
    for (let x = 300; x <= 460; x += 20) ver(v, parede(x));
    // metade da imagem é nova: está à direita
    expect(coluna(v, 0.15)).toBeGreaterThan(0.8); expect(coluna(v, 0.85)).toBe(0);
  });
  it("sai-se dali e apaga-se; volta-se e reconhece-se", () => {
    const v = novaVista(L, A); ler(v, parede(300));
    for (let k = 0; k < 6; k++) ver(v, parede(1000));
    expect(parteLida(v.verde)).toBe(0);
    for (let k = 0; k < 3; k++) ver(v, parede(306));
    expect(parteLida(v.verde)).toBeGreaterThan(0.5);
  });
  it("o sensor a dizer que não se rodou não deixa verde outra divisão", () => {
    const v = novaVista(L, A), { p, mini } = ver(v, parede(300), 90);
    juntarLido(v, { t: 0, rumo: 90, p, tons: tonsGuardados(mini, v) }, PARADO);
    ver(v, parede(300), 90); for (let k = 0; k < 4; k++) ver(v, parede(1000), 90);
    expect(parteLida(v.verde)).toBe(0);
  });
  it("um momento que afinal não se guardou deixa de contar", () => {
    const v = novaVista(L, A), k = ler(v, parede(300)); ver(v, parede(300)); tirarLido(v, k);
    for (let i = 0; i < 6; i++) ver(v, parede(300));
    expect([v.lidos.length, parteLida(v.verde)]).toEqual([0, 0]);
  });
  it("sem se saber por onde a imagem andou, não se inventa o sítio", () => { expect(juntarPassos(PARADO, null)).toBeNull(); expect(juntarPassos(PARADO, PARADO)).toEqual(PARADO); });
});

describe("com muitos momentos guardados", () => {
  it("compara poucos de cada vez, com os do mesmo lado, e acaba por passar por todos", () => {
    const lidos = Array.from({ length: 60 }, (_, i) => ({ rumo: i * 6, visto: 0 }) as Lido), todos = new Set<number>();
    expect(aComparar(lidos, 120, 1)).toContain(20);
    for (let v = 0; v < 60; v++) { const q = aComparar(lidos, 120, v); expect(q.length).toBeLessThanOrEqual(9); q.forEach((i) => todos.add(i)); }
    expect(todos.size).toBe(60);
  });
});

describe("os que seguem para o 3D", () => {
  it("nada do que ficou verde se perde: vinte parados não tiram o lugar à volta", () => {
    const v = novaVista(L, A), ms: { t: number; nitidez: number; conteudo: number; luz: number; marca: Uint8Array; lido: Lido; x: number }[] = [];
    let t = 0; const guardar = (x: number) => ms.push({ t: t++, nitidez: 100 + (x % 7), conteudo: 0.2, luz: 120, marca: new Uint8Array(144), lido: ler(v, parede(x)), x });
    for (let k = 0; k < 20; k++) guardar(100 + (k % 3));
    for (let x = 120; x <= 740; x += 20) if (x % 160 === 100) guardar(x); else ver(v, parede(x));
    const vai = escolherSemPerder(ms, 6).map((i) => ms[i]!.x);
    expect(vai.length).toBeGreaterThanOrEqual(3); expect(vai.length).toBeLessThanOrEqual(6);
    // o que foi visto vai de 100 a 1060, e cada imagem mostra 320: não pode ficar nenhum buraco
    const visto = new Set(vai.flatMap((x) => Array.from({ length: L / 20 }, (_, i) => Math.floor(x / 20) + i)));
    expect(Array.from({ length: 47 }, (_, i) => 5 + i).filter((q) => !visto.has(q)).length).toBeLessThanOrEqual(1);
    // a escolha antiga, só pelo tempo, dava quase todos os lugares a quem esteve parado
    expect(vai.filter((x) => x > 200).length).toBeGreaterThan(escolherMomentos(ms, 6).filter((i) => ms[i]!.x > 200).length - 1);
  });
  it("passar outra vez pelo mesmo sítio não se manda outra vez, mas cada divisão leva sempre algumas", () => {
    const v = novaVista(L, A), ms: { t: number; nitidez: number; conteudo: number; luz: number; marca: Uint8Array; lido: Lido }[] = [];
    let t = 0; const guardar = (x: number, onde = 1) => { const lido = ler(v, parede(x)); lido.onde = onde; ms.push({ t: t++, nitidez: 100, conteudo: 0.2, luz: 120, marca: new Uint8Array(144), lido }); };
    // a mesma parede para lá e para cá, três vezes
    for (let k = 0; k < 3; k++) { for (let x = 100; x <= 700; x += 40) guardar(x); for (let x = 700; x >= 100; x -= 40) guardar(x); }
    const vai = escolherSemPerder(ms, 40);
    expect(vai.length).toBeGreaterThanOrEqual(4); expect(vai.length).toBeLessThan(ms.length / 3);
    // uma segunda divisão com quatro imagens quase iguais: seguem as quatro
    for (let k = 0; k < 4; k++) guardar(900 + k, 2);
    expect(escolherSemPerder(ms, 40).filter((i) => ms[i]!.lido.onde === 2)).toHaveLength(4);
    // o que não se conseguiu ler segue sempre
    expect(escolherSemPerder(ms.map((m, i) => (i === 7 ? { ...m, lido: null } : m)), 40)).toContain(7);
  });
  it("se cabem todos, vão todos", () => { const v = novaVista(L, A), m = { t: 0, nitidez: 1, conteudo: 0.2, luz: 100, marca: new Uint8Array(144), lido: ler(v, parede(1)) }; expect(escolherSemPerder([m], 5)).toEqual([0]); });
});

describe("voltar a uma sala por onde já se passou", () => {
  const k = (onde: number | undefined, t = 0, sem = 0) => ({ k: { onde, t }, sem });
  it("diz qual é, só se se reconhecer mais dela do que da divisão de agora", () => {
    expect(deOutraDivisao({ postos: [k(1), k(1), k(3), k(2)] }, 3)).toBe(1);
    expect(deOutraDivisao({ postos: [k(1), k(3)] }, 3)).toBeNull();
    expect(deOutraDivisao({ postos: [k(1, 0, 9), k(undefined)] }, 3)).toBeNull();
  });
  it("o que se voltou a guardar com outro nome não esconde que é a mesma", () => {
    expect(deOutraDivisao({ postos: [k(1, 2), k(3, 30), k(3, 31)] }, 3, 29)).toBe(1);
    expect(deOutraDivisao({ postos: [k(1, 2), k(3, 10), k(3, 31)] }, 3, 29)).toBeNull();
  });
});
