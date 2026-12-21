// BMLar Beta (21/12/2026): as variantes (cores dos objetos, estilos das portas e janelas) e puxar as paredes de uma sala.
import { describe, expect, it } from "vitest";
import { MODELOS, modeloPorId } from "../catalogo";
import { lerConstrucao, novaAbertura, puxarSala, type PisoC, type SalaC } from "../regrasConstrucao";
import { soMudouOPermitido } from "../regrasConstrutor";
import { CORES_OBJETO, corPrincipal, estiloLido, pecasComCor, temCores } from "../regrasVariantes";

const sala = (id: string, x: number, z: number, larg: number, prof: number): SalaC => ({ id, nome: id, x, z, larg, prof, chao: "madeira", ativoId: null });
const piso = (extra: Partial<PisoC> = {}): PisoC => ({ nivel: 0, salas: [], paredes: [], aberturas: [], objetos: [], ligacoes: [], ...extra });

describe("cores dos objetos", () => {
  it("a maior parte dos modelos de peças tem uma cor principal", () => {
    const comPecas = MODELOS.filter((m) => !m.glb && m.pecas.length);
    const comCor = comPecas.filter((m) => corPrincipal(m));
    expect(comCor.length / comPecas.length).toBeGreaterThan(0.9);
  });
  it("trocar a cor muda só as peças da cor principal (o metal e o vidro ficam)", () => {
    const m = MODELOS.find((x) => !x.glb && x.pecas.some((p) => p.mat === "metal") && corPrincipal(x))!;
    const principal = corPrincipal(m)!;
    const novas = pecasComCor(m, "coral");
    const coral = CORES_OBJETO.find((c) => c.id === "coral")!.cor;
    m.pecas.forEach((p, i) => {
      const n = novas[i]!;
      if ((!p.mat || p.mat === "mate") && p.cor.toLowerCase() === principal) expect(n.cor).toBe(coral);
      else expect(n.cor).toBe(p.cor);
    });
    expect(pecasComCor(m, null)).toBe(m.pecas);
  });
  it("os modelos de ficheiro também têm cores (pinta-se o material principal)", () => {
    const glb = MODELOS.find((m) => m.glb);
    if (glb) expect(temCores(glb.id)).toBe(true);
    expect(temCores("nao-existe")).toBe(false);
  });
});

describe("estilos das portas e janelas", () => {
  it("só se guarda um estilo válido e diferente do de omissão", () => {
    expect(estiloLido("porta", "vidro")).toBe("vidro");
    expect(estiloLido("porta", "madeira")).toBeNull();
    expect(estiloLido("porta", "preta")).toBeNull();
    expect(estiloLido("janela", "preta")).toBe("preta");
    expect(estiloLido("janela", "<script>")).toBeNull();
  });
  it("uma porta nova leva o estilo escolhido", () => {
    const p = piso({ salas: [sala("a", 0, 0, 4, 4)] });
    expect(novaAbertura(p, "porta", 2, 0, "vidro")).toMatchObject({ tipo: "porta", estilo: "vidro" });
    expect(novaAbertura(p, "porta", 2, 0, "madeira")).not.toHaveProperty("estilo");
  });
  it("a cor e o estilo sobrevivem a guardar e ler; valores estranhos caem", () => {
    const c = lerConstrucao({
      v: 1,
      pisos: [{
        nivel: 0, salas: [sala("a", 0, 0, 4, 4)], paredes: [], ligacoes: [],
        aberturas: [{ id: "p1", tipo: "porta", x: 2, z: 0, estilo: "metal" }, { id: "j1", tipo: "janela", x: 0, z: 2, estilo: "xpto" }],
        objetos: [{ id: "o1", modelo: "planta", x: 1, z: 1, rot: 0, cor: "azul" }, { id: "o2", modelo: "planta", x: 2, z: 2, rot: 0, cor: "roxo-neon" }],
      }],
    });
    const p = c!.pisos[0]!;
    expect(p.aberturas.find((a) => a.id === "p1")?.estilo).toBe("metal");
    expect(p.aberturas.find((a) => a.id === "j1")).not.toHaveProperty("estilo");
    expect(p.objetos.find((o) => o.id === "o1")?.cor).toBe("azul");
    expect(p.objetos.find((o) => o.id === "o2")).not.toHaveProperty("cor");
  });
  it("o cliente pode mudar a cor de um objeto, mas não o estilo de uma porta", () => {
    const base = { v: 1 as const, pisos: [piso({ salas: [sala("a", 0, 0, 4, 4)], aberturas: [{ id: "p1", tipo: "porta" as const, x: 2, z: 0 }], objetos: [{ id: "o1", modelo: "planta", x: 1, z: 1, rot: 0 as const }] })] };
    const corNova = { ...base, pisos: [{ ...base.pisos[0]!, objetos: [{ ...base.pisos[0]!.objetos[0]!, cor: "verde" as const }] }] };
    const portaNova = { ...base, pisos: [{ ...base.pisos[0]!, aberturas: [{ ...base.pisos[0]!.aberturas[0]!, estilo: "vidro" }] }] };
    expect(soMudouOPermitido(base, corNova)).toBe(true);
    expect(soMudouOPermitido(base, portaNova)).toBe(false);
  });
  it("o sofá e a cadeira têm cores", () => {
    for (const id of ["sofa", "cadeira"]) if (modeloPorId(id)) expect(temCores(id)).toBe(true);
  });
});

describe("puxar as paredes de uma sala", () => {
  const p = piso({ salas: [sala("a", 0, 0, 4, 3)], aberturas: [{ id: "p1", tipo: "porta", x: 4, z: 1.5 }, { id: "j1", tipo: "janela", x: 2, z: 0 }] });
  it("puxar a parede da direita alarga a sala e leva a porta com ela", () => {
    const n = puxarSala(p, "a", 1, 6);
    expect(n.salas[0]).toMatchObject({ x: 0, larg: 6 });
    expect(n.aberturas.find((a) => a.id === "p1")).toMatchObject({ x: 6, z: 1.5 });
    expect(n.aberturas.find((a) => a.id === "j1")).toMatchObject({ x: 2, z: 0 });
  });
  it("puxar a parede de trás para trás aumenta a sala sem mexer na da frente", () => {
    const n = puxarSala(p, "a", 0, -2);
    expect(n.salas[0]).toMatchObject({ z: -2, prof: 5 });
    expect(n.aberturas.find((a) => a.id === "j1")).toMatchObject({ x: 2, z: -2 });
  });
  it("a sala não fica mais pequena do que o mínimo nem se vira do avesso", () => {
    const n = puxarSala(p, "a", 3, 10);
    expect(n.salas[0]!.larg).toBeGreaterThanOrEqual(1);
    expect(n.salas[0]!.x + n.salas[0]!.larg).toBe(4);
  });
  it("sem mudança devolve o mesmo piso", () => {
    expect(puxarSala(p, "a", 1, 4)).toBe(p);
    expect(puxarSala(p, "nao", 1, 9)).toBe(p);
  });
});
