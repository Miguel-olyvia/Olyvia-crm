import { describe, expect, it } from "vitest";
import linhagem from "./linhagem.app.json";

/* Garantias do mapa de linhagem da app (gerado por scripts/controlo-gestao/preparar-linhagem.cjs). */
type No = { id: string; camada: string; nome: string | null };
const nos = linhagem.nos as No[];
const arestas = linhagem.arestas as [string, string, string | null][];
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

  it("todos os nós de extração citam a RPC cg_ler_*", () => {
    expect(nos.filter((n) => n.camada === "extracao" && !/cg_ler_/.test(String(n.nome))).map((n) => n.id)).toEqual([]);
  });
});
