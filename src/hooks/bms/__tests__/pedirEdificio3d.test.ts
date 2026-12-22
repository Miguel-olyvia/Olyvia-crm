import { beforeEach, describe, expect, it, vi } from "vitest";

type Corpo = { fase: string; imagens: { dados: string }[]; plano?: { salas: { chave: string }[] } };
const pedidos: Corpo[] = [];
let responder: (c: Corpo) => unknown = () => ({});
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: async (_n: string, { body }: { body: Corpo }) => {
  pedidos.push(body); const r = responder(body) as { estado?: number; corpo?: unknown };
  return r.estado ? { data: null, error: { name: "FunctionsHttpError", context: { status: r.estado, json: async () => r.corpo } } } : { data: r, error: null };
} } } }));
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
