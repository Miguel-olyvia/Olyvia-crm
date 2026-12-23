import { beforeEach, describe, expect, it, vi } from "vitest";

type Corpo = { fase: string; guardar?: boolean; imagens: { dados: string }[]; plano?: { salas: { chave: string }[] } };
const pedidos: Corpo[] = [];
let responder: (c: Corpo) => unknown = () => ({});
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: async (_n: string, { body }: { body: Corpo }) => {
  pedidos.push(body); const r = (await responder(body)) as { estado?: number; corpo?: unknown };
  return r.estado ? { data: null, error: { name: "FunctionsHttpError", context: { status: r.estado, json: async () => r.corpo } } } : { data: r, error: null };
} } } }));
const { montarEdificio } = await import("@/components/bms/gerar/regrasGerado");
const { pedirDesenho } = await import("../pedirEdificio3d");

const imagens = (n: number) => Array.from({ length: n }, (_, i) => ({ origem: "foto" as const, dados: `p${i + 1}`, grande: `g${i + 1}` })) as never;
const sala = (chave: string, x: number, larg: number, im: number[]) => ({ chave, nome: chave, tipo: "loja", x, z: 0, larg, prof: 6, certeza: "alta", imagens: im });
const planta = (salas: object[]) => ({ fase: "planta", resumo: "", medidas: "estimadas", rumo_cima: 0, duvidas: [], pisos: [{ nivel: 0, salas, portas: [], janelas: [] }] });
const pormenor = (c: Corpo) => ({ fase: "detalhe", salas: c.plano!.salas.map((s) => ({ chave: s.chave })), coisas: [], equipamentos: [], duvidas: [] });
const pedir = (n = 4) => pedirDesenho({ edificioId: "e", imagens: imagens(n), notas: "" });
const detalhes = () => pedidos.filter((p) => p.fase === "detalhe");

describe("pedir o 3D em duas voltas", () => {
  beforeEach(() => { pedidos.length = 0; vi.spyOn(console, "warn").mockImplementation(() => {}); });
  it("cada sala vai com as imagens dela, em grande", async () => {
    responder = (c) => (c.fase === "planta" ? planta([sala("a", 0, 12, [1, 2]), sala("b", 12, 12, [3])]) : pormenor(c));
    const { lido } = await pedir();
    expect(detalhes().map((p) => p.imagens.map((i) => i.dados))).toEqual([["g1", "g2"], ["g3"]]);
    expect(lido.avisos).toEqual([]);
  });
  it("não repete o que ia falhar outra vez e, no limite da hora, pára e diz porquê", async () => {
    responder = (c) => (c.fase === "planta" ? planta([sala("a", 0, 12, [1])]) : { error: "Não aceitou.", deVez: true });
    expect((await pedir()).lido.avisos!.join()).toContain("Não aceitou."); expect(detalhes()).toHaveLength(1);
    pedidos.length = 0; responder = (c) => (c.fase === "planta" ? planta(Array.from({ length: 6 }, (_, i) => sala(`s${i}`, i * 12, 12, [1]))) : { estado: 429, corpo: { error: "Já houve 60 tentativas." } });
    expect((await pedir()).lido.avisos!.join()).toContain("Já houve 60"); expect(detalhes().length).toBeLessThanOrEqual(4);
  });
  it("a maior vai à frente e as outras esperam por ela, para as instruções iguais só se pagarem uma vez", async () => {
    let soltar = (_: unknown) => {};
    responder = (c) => (c.fase === "planta" ? planta([sala("a", 0, 12, [1]), sala("b", 12, 12, [2, 3]), sala("c", 24, 12, [4])]) : c.plano!.salas[0]!.chave === "b" ? new Promise((ok) => { soltar = () => ok(pormenor(c)); }) : pormenor(c));
    const tudo = pedir(); await new Promise((ok) => setTimeout(ok, 30));
    expect(detalhes().map((p) => p.plano!.salas[0]!.chave)).toEqual(["b"]); expect(detalhes()[0]!.guardar).toBe(true);
    soltar(null); expect((await tudo).lido.avisos).toEqual([]); expect(detalhes()).toHaveLength(3);
    // se ela demorar, as outras não ficam paradas
    pedidos.length = 0; const outra = pedirDesenho({ edificioId: "e", imagens: imagens(4), notas: "", espera: 10 }); await new Promise((ok) => setTimeout(ok, 60));
    expect(detalhes()).toHaveLength(3); soltar(null); await outra;
  });
  it("vai mostrando: primeiro a planta vazia, depois cada parte que se acaba de ver, e o fim é igual", async () => {
    const coisas = (c: Corpo) => ({ ...pormenor(c), coisas: [{ sala: c.plano!.salas[0]!.chave, nome: "Mesa", modelo: "secretaria", uso: "mesa", cor: "", pecas: [], lugares: [`${c.plano!.salas[0]!.chave === "a" ? 6 : 18} 3 baixo`], quantos: 1 }] });
    responder = (c) => (c.fase === "planta" ? planta([sala("a", 0, 12, [1, 2]), sala("b", 12, 12, [3])]) : c.plano!.salas[0]!.chave === "b" ? { error: "Não aceitou.", deVez: true } : coisas(c));
    const ditos: string[] = [], vistos: { salas: { nome: string; estado: string }[]; lido: { pisos: { moveis?: unknown[] }[] } }[] = [];
    const { lido } = await pedirDesenho({ edificioId: "e", imagens: imagens(4), notas: "", aoVer: (m) => vistos.push(m), aoAndar: (x) => ditos.push(x) });
    expect(vistos.map((m) => m.salas.map((s) => s.estado).join())).toEqual(["por_ver,por_ver", "vista,por_ver", "vista,falhou"]);
    expect(vistos.map((m) => m.lido.pisos[0]!.moveis!.length)).toEqual([0, 1, 1]);
    expect(ditos.slice(1)).toEqual(["A ver de perto «a». 0 de 2 partes vistas.", "A ver de perto «b». 1 de 2 partes vistas."]);
    // por ver não leva a mobília do costume; no fim, a sala que falhou leva
    expect(montarEdificio(vistos[0]!.lido as never)!.construcao.pisos[0]!.objetos).toEqual([]);
    expect(lido.pisos[0]!.salas.map((s) => s.vista)).toEqual([true, false]);
    responder = (c) => (c.fase === "planta" ? planta([sala("a", 0, 12, [1, 2]), sala("b", 12, 12, [3])]) : c.plano!.salas[0]!.chave === "b" ? { error: "Não aceitou.", deVez: true } : coisas(c));
    expect((await pedir()).lido).toEqual(lido);
  });
  it("uma sala só não guarda nada: guardar custa mais do que ler uma vez", async () => {
    responder = (c) => (c.fase === "planta" ? planta([sala("a", 0, 12, [1])]) : pormenor(c));
    await pedir(); expect(detalhes()[0]!.guardar).toBe(false);
  });
  it("salas com coisas a mais para uma resposta vão em duas", async () => {
    responder = (c) => (c.fase === "planta" ? planta([sala("a", 0, 4, [1]), sala("b", 4, 4, [2])]) : c.plano!.salas.length > 1 ? { error: "Coisas a mais.", deVez: true, motivo: "grande" } : pormenor(c));
    const { lido } = await pedir();
    expect(detalhes().map((p) => p.plano!.salas.map((s) => s.chave).join())).toEqual(["a,b", "a", "b"]); expect(lido.avisos).toEqual([]);
  });
  it("com a função antiga seguem 20, e as salas usam essas mesmas; um pedido estragado não se repete", async () => {
    responder = (c) => (c.fase === "planta" ? (c.imagens.length > 20 ? { estado: 400, corpo: { error: "Pedido inválido." } } : planta([sala("a", 0, 12, [2])])) : pormenor(c));
    const { cortadas } = await pedir(40), segunda = pedidos[1]!.imagens[1]!.dados;
    expect(cortadas).toBe(20); expect(detalhes()[0]!.imagens[0]!.dados).toBe(segunda.replace("p", "g"));
    pedidos.length = 0; responder = () => ({ estado: 400, corpo: { error: "Pedido inválido.", campos: ["imagens.3"] } });
    await expect(pedir(40)).rejects.toThrow("Pedido inválido."); expect(pedidos).toHaveLength(1);
  });
});
