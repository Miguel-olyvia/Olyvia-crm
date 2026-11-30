import { describe, expect, it } from "vitest";
import linhagem from "./linhagem.app.json";
import processo from "./processo.json";

/* Garantias do mapa de linhagem da app (gerado por scripts/controlo-gestao/preparar-linhagem.cjs). */
type No = { id: string; camada: string; nome: string | null; tipo?: string | null; tecnico?: string | null };
type Aresta = [string, string, string | null, string?];
const nos = linhagem.nos as No[];
const arestas = linhagem.arestas as Aresta[];
const by = new Map(nos.map((n) => [n.id, n]));
const cam = (id: string) => by.get(id)!.camada;

describe("linhagem da app", () => {
  it("todas as arestas apontam para nós que existem", () => {
    expect(arestas.filter(([de, para]) => !by.has(de) || !by.has(para))).toEqual([]);
  });

  it("não há arestas fonte → indicador diretas", () => {
    expect(arestas.filter(([de, para]) => cam(de) === "fonte" && cam(para) === "indicador")).toEqual([]);
  });

  it("todo o indicador chega a uma fonte", () => {
    const ent = new Map(nos.map((n) => [n.id, [] as string[]]));
    arestas.forEach(([de, para]) => ent.get(para)!.push(de));
    const chega = (id: string) => {
      const vis = new Set([id]), p = [id];
      while (p.length) {
        const x = p.pop()!;
        if (cam(x) === "fonte") return true;
        for (const y of ent.get(x)!) if (!vis.has(y)) { vis.add(y); p.push(y); }
      }
      return false;
    };
    expect(nos.filter((n) => n.camada === "indicador" && !chega(n.id)).map((n) => n.id)).toEqual([]);
  });

  it("nenhum rótulo de aresta cita ficheiros da maquete", () => {
    expect(arestas.filter(([, , como]) => /\.sql\b|build\.py|build planoDe|dados\/extra/.test(como || ""))).toEqual([]);
  });

  it("todos os nós de extração citam a RPC cg_ler_* (no nome técnico)", () => {
    expect(nos.filter((n) => n.camada === "extracao" && !/cg_ler_/.test(String(n.tecnico))).map((n) => n.id)).toEqual([]);
  });

  it("o CEO lê nomes claros: nenhum nome tem tabelas, funções ou campos técnicos", () => {
    const tecnico = /cg_ler_|→|\w_\w|\(\)|\[\]|\bsB\b|\bfn_|^Ferramenta /;
    expect(nos.filter((n) => tecnico.test(String(n.nome))).map((n) => `${n.id}: ${n.nome}`)).toEqual([]);
  });

  it("não há arestas repetidas", () => {
    const ks = arestas.map(([de, para]) => `${de}→${para}`);
    expect(ks.length - new Set(ks).size).toBe(0);
  });
});

describe("camada processo", () => {
  const proc = nos.filter((n) => n.camada === "processo");

  it("tem todas as etapas e automações do processo.json, e só essas", () => {
    const esperado = [...processo.etapas, ...processo.automacoes].map((x) => x.id).sort();
    expect(proc.map((n) => n.id).sort()).toEqual(esperado);
    expect(proc.filter((n) => n.tipo !== (n.id.startsWith("p.") ? "etapa" : "automacao"))).toEqual([]);
  });

  it("todo o nó do processo liga a pelo menos uma fonte ou a outra etapa", () => {
    const liga = (id: string) => arestas.some(([de, para]) => (de === id && ["fonte", "processo"].includes(cam(para))) || (para === id && cam(de) === "processo"));
    expect(proc.filter((n) => !liga(n.id)).map((n) => n.id)).toEqual([]);
  });

  it("o processo só escreve em fontes e só se liga a fontes ou a outro passo do processo", () => {
    expect(arestas.filter(([de, para]) => cam(de) === "processo" && !["fonte", "processo"].includes(cam(para)))).toEqual([]);
    expect(arestas.filter(([de, para]) => cam(para) === "processo" && cam(de) !== "processo")).toEqual([]);
  });

  it("cada «escreve» do processo.json chega a um nó fonte", () => {
    const sai = new Map<string, string[]>();
    arestas.filter((a) => a[3] === "escreve").forEach(([de, , como]) => sai.set(de, [...(sai.get(de) || []), ...String(como).replace(/^escreve /, "").split(", ")]));
    const falta = [...processo.etapas, ...processo.automacoes].flatMap((x) => x.escreve.filter((w) => !(sai.get(x.id) || []).includes(w)).map((w) => `${x.id}:${w}`));
    expect(falta).toEqual([]);
  });

  it("cada «seguinte» do processo.json é uma aresta do tipo seguinte", () => {
    const falta = processo.etapas.flatMap((e) => e.seguinte.filter((s) => !arestas.some((a) => a[0] === e.id && a[1] === s && a[3] === "seguinte")).map((s) => `${e.id}→${s}`));
    expect(falta).toEqual([]);
  });

  it("as arestas do processo levam o tipo; as outras não", () => {
    expect(arestas.filter((a) => cam(a[0]) === "processo" && !a[3])).toEqual([]);
    expect(arestas.filter((a) => cam(a[0]) !== "processo" && a[3] != null)).toEqual([]);
  });
});
