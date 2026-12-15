// O desenho do organograma em contas puras: de cima para baixo, pai centrado sobre os filhos, pessoas empilhadas por baixo
// do centro (subordinados recuados), nós fechados sem filhos à vista, e a mesma ordem da lista.
import { describe, expect, it } from "vitest";
import {
  MEDIDAS, ZOOM_MAXIMO, ZOOM_MINIMO, ajustarAoEcra, centrarNo, desenharOrganograma, noAVista, procurarNaArvore, zoomEm,
} from "@/components/rh-exemplo/organizacao/grafico/layout";
import { idsExpansiveis, listaVisivel } from "@/components/rh-exemplo/organizacao/arvore";
import { rodaAproxima, transformDaVista } from "@/components/rh-exemplo/organizacao/grafico/useVistaOrganograma";
import type { NoArvore, NoOrg, NoPessoa } from "@/components/rh-exemplo/organizacao/tipos";

const pessoa = (id: string, nome: string, filhos: NoPessoa[] = []): NoPessoa => ({
  id: `p:${id}`, tipo: "pessoa", pessoaId: id, nome, cargo: "Técnico", chefia: filhos.length > 0, reportaAId: null, reportaA: null, vinculo: null, filhos,
});
const org = (id: string, tipo: NoOrg["tipo"], nome: string, filhos: NoArvore[]): NoOrg => ({ id, tipo, nome, filhos, legais: 0, locais: tipo === "centro" ? filhos.length : null });

const arvore = (): NoOrg =>
  org("g", "grupo", "Grupo Aurora", [
    org("e", "empresa", "Aurora Lda", [
      org("f1", "filial", "Filial Lisboa", [
        org("c1", "centro", "Loja Lisboa", [pessoa("a", "Ana Chefe", [pessoa("b", "Bruno Sub"), pessoa("c", "Célia Sub")]), pessoa("d", "Dinis Solto")]),
        org("c2", "centro", "Armazém", [pessoa("x", "Xavier")]),
      ]),
      org("f2", "filial", "Filial Faro", [org("c3", "centro", "Loja Faro", [])]),
      { id: "semcentro:e", tipo: "semCentro", nome: "", total: 1, filhos: [pessoa("s", "Sílvia Sem")] },
    ]),
  ]);

const todos = (r: NoOrg) => new Set(idsExpansiveis(r));
const pos = (d: ReturnType<typeof desenharOrganograma>, id: string) => {
  const p = d.nos.find((n) => n.no.id === id);
  if (!p) throw new Error(`sem ${id}`);
  return p;
};
const centroX = (p: { x: number; largura: number }) => p.x + p.largura / 2;

describe("desenharOrganograma", () => {
  it("desenha todos os nós abertos pela mesma ordem da lista, com nível e pai", () => {
    const r = arvore();
    const d = desenharOrganograma(r, todos(r));
    expect(d.nos.map((n) => n.no.id)).toEqual(listaVisivel(r, todos(r)).map((v) => v.no.id));
    expect(pos(d, "g").nivel).toBe(1);
    expect(pos(d, "p:b").nivel).toBe(6);
    expect(pos(d, "p:b").paiId).toBe("p:a");
    expect(pos(d, "c1").paiId).toBe("f1");
  });

  it("de cima para baixo: cada filho abaixo do pai, e o pai centrado sobre a fila dos filhos", () => {
    const r = arvore();
    const d = desenharOrganograma(r, todos(r));
    const f1 = pos(d, "f1");
    const c1 = pos(d, "c1");
    const c2 = pos(d, "c2");
    expect(c1.y).toBeGreaterThan(f1.y + f1.altura);
    expect(c1.y).toBe(c2.y);
    expect(c2.x).toBeGreaterThanOrEqual(c1.x + c1.largura + MEDIDAS.espacoX);
    // Centrado sobre o espaço da fila (a pilha da Loja Lisboa, com o recuo, alarga um pouco o lugar dela).
    expect(Math.abs(centroX(f1) - (centroX(c1) + centroX(c2)) / 2)).toBeLessThanOrEqual(MEDIDAS.recuo / 2);
    // Nada se sobrepõe na mesma fila.
    const fila = d.nos.filter((n) => n.y === c1.y).sort((a, b) => a.x - b.x);
    fila.slice(1).forEach((n, i) => expect(n.x).toBeGreaterThanOrEqual((fila[i]?.x ?? 0) + (fila[i]?.largura ?? 0)));
  });

  it("as pessoas ficam empilhadas por baixo do centro, os subordinados recuados por baixo da chefia", () => {
    const r = arvore();
    const d = desenharOrganograma(r, todos(r));
    const c1 = pos(d, "c1");
    const [a, b, c, dd] = ["p:a", "p:b", "p:c", "p:d"].map((id) => pos(d, id));
    expect(a.y).toBe(c1.y + c1.altura + MEDIDAS.espacoPilha);
    expect(b.y).toBe(a.y + MEDIDAS.pessoaAltura + MEDIDAS.espacoEntrePessoas);
    expect(c.y).toBeGreaterThan(b.y);
    expect(dd.y).toBeGreaterThan(c.y);
    expect(b.x).toBe(a.x + MEDIDAS.recuo);
    expect(dd.x).toBe(a.x);
    // A pilha fica centrada debaixo do centro.
    expect(centroX(c1)).toBeCloseTo(a.x + (MEDIDAS.pessoaLargura + MEDIDAS.recuo) / 2, 5);
  });

  it("um nó fechado não desenha os filhos e a subárvore encolhe", () => {
    const r = arvore();
    const abertos = todos(r);
    abertos.delete("f1");
    const d = desenharOrganograma(r, abertos);
    expect(d.nos.some((n) => n.no.id === "c1")).toBe(false);
    expect(d.nos.some((n) => n.no.id === "p:a")).toBe(false);
    expect(d.largura).toBeLessThan(desenharOrganograma(r, todos(r)).largura);
    const soChefia = todos(r);
    soChefia.delete("p:a");
    const d2 = desenharOrganograma(r, soChefia);
    expect(d2.nos.some((n) => n.no.id === "p:a")).toBe(true);
    expect(d2.nos.some((n) => n.no.id === "p:b")).toBe(false);
  });

  it("só o grupo quando tudo está fechado; o tamanho inclui as margens", () => {
    const d = desenharOrganograma(arvore(), new Set());
    expect(d.nos).toHaveLength(1);
    expect(d.largura).toBe(MEDIDAS.noLargura + 2 * MEDIDAS.margem);
    expect(d.altura).toBe(MEDIDAS.noAltura + 2 * MEDIDAS.margem);
    expect(d.linhas).toHaveLength(0);
  });

  it("todos os nós cabem dentro do desenho e há uma linha por ligação", () => {
    const r = arvore();
    const d = desenharOrganograma(r, todos(r));
    for (const n of d.nos) {
      expect(n.x).toBeGreaterThanOrEqual(0);
      expect(n.x + n.largura).toBeLessThanOrEqual(d.largura);
      expect(n.y + n.altura).toBeLessThanOrEqual(d.altura);
    }
    // 1 por filho da estrutura + 1 por pilha + 1 por subordinado.
    const estrutura = d.nos.filter((n) => n.no.tipo !== "pessoa" && n.paiId !== null).length;
    const pilhas = 3; // Loja Lisboa, Armazém, Sem centro
    const subordinados = 2;
    expect(d.linhas).toHaveLength(estrutura + pilhas + subordinados);
  });
});

describe("procurarNaArvore", () => {
  it("encontra sem acentos, pela ordem da árvore, e devolve o caminho até cada resultado", () => {
    const r = arvore();
    const { achados, caminho } = procurarNaArvore(r, "SUB");
    expect(achados).toEqual(["p:b", "p:c"]);
    expect([...caminho].sort()).toEqual(["c1", "e", "f1", "g", "p:a"].sort());
    expect(procurarNaArvore(r, "armazem").achados).toEqual(["c2"]);
    expect(procurarNaArvore(r, "  ").achados).toEqual([]);
    expect(procurarNaArvore(r, "zzz").achados).toEqual([]);
  });
});

describe("zoom e enquadramento", () => {
  it("o zoom mantém parado o ponto do cursor e fica entre 25 % e 200 %", () => {
    const v = { x: 10, y: 20, escala: 1 };
    const z = zoomEm(v, 100, 100, 2);
    // O ponto do desenho debaixo do cursor antes e depois é o mesmo.
    expect((100 - v.x) / v.escala).toBeCloseTo((100 - z.x) / z.escala, 6);
    expect(zoomEm(v, 0, 0, 10).escala).toBe(ZOOM_MAXIMO);
    expect(zoomEm(v, 0, 0, 0.01).escala).toBe(ZOOM_MINIMO);
  });

  it("ajustar ao ecrã cabe tudo, nunca acima de 100 %, e não faz nada sem tamanho", () => {
    expect(ajustarAoEcra({ largura: 2000, altura: 500 }, 1000, 600)).toEqual({ escala: 0.5, x: 0, y: 0 });
    expect(ajustarAoEcra({ largura: 400, altura: 300 }, 1000, 600)?.escala).toBe(1);
    expect(ajustarAoEcra({ largura: 400, altura: 300 }, 0, 0)).toBeNull();
  });

  it("centrar põe o meio do nó no meio do ecrã; noAVista sabe se está dentro", () => {
    const no = { x: 500, y: 300, largura: 240, altura: 60 };
    const v = centrarNo({ x: 0, y: 0, escala: 0.5 }, no, 800, 600);
    expect(v.escala).toBe(0.9);
    expect(v.x + (no.x + no.largura / 2) * v.escala).toBeCloseTo(400, 6);
    expect(v.y + (no.y + no.altura / 2) * v.escala).toBeCloseTo(300, 6);
    expect(noAVista(v, no, 800, 600)).toBe(true);
    expect(noAVista({ x: 0, y: 0, escala: 1 }, { ...no, x: 2000 }, 800, 600)).toBe(false);
  });
});

describe("roda e transform", () => {
  it("a roda só aproxima com Ctrl ou ⌘ (a pinça do trackpad chega com Ctrl)", () => {
    expect(rodaAproxima({ ctrlKey: false, metaKey: false })).toBe(false);
    expect(rodaAproxima({ ctrlKey: true, metaKey: false })).toBe(true);
    expect(rodaAproxima({ ctrlKey: false, metaKey: true })).toBe(true);
  });

  it("o transform é deslocação e depois escala, a partir do canto", () => {
    expect(transformDaVista({ x: 12, y: -3.5, escala: 0.8 })).toBe("translate(12px, -3.5px) scale(0.8)");
  });
});
