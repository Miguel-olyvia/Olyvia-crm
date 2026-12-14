// 14/12 (Rúben, na 1056: «temos de pôr as equipas também mais bonito e interativo, uma lista de duas colunas não funciona bem»):
// as regras da lista das equipas (equipa/listaEquipas.ts) e a lista no separador Equipa (EquipasNaObra).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(async () => ({ data: null, error: null })) } }));
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { TECS, acoes } from "../motor";
import type { Ctx } from "../pecas";
import { definirEquipasObra, type EquipaObra } from "../equipa/equipasObra";
import {
  FILTRO_VAZIO, diasDaEquipa, filtrarEquipas, focarEquipa, oficiosDasEquipas, textoCurtoDosDias, textoDosDias, useEquipaEmFoco, type LinhaEquipa,
} from "../equipa/listaEquipas";
import { obraDeExemplo } from "./exemploObra";
import { estadoVivo } from "./planoVivo";
import { EquipasNaObra } from "./EquipasNaObra";

const eqx = (id: string, nome: string, membros: string[]): EquipaObra => ({ id, nome, membros, ativa: true });
const linhaX = (e: EquipaObra, oficios: string[], dias: LinhaEquipa["dias"]): LinhaEquipa => ({ e, oficios, dias, tarefas: 0, horas: 0, reserva: false });
const nomes: Record<string, string> = { a: "Álvaro Gás", b: "Bruno Pinto", c: "Carla Luz" };

describe("as regras da lista das equipas", () => {
  it("cada dia: livre, alguém ocupado ou todos ocupados", () => {
    const ocupado = (m: string, iso: string) => (m === "a" && iso !== "d3") || (m === "b" && iso === "d2");
    expect(diasDaEquipa(["a", "b"], ["d1", "d2", "d3"], ocupado)).toEqual(["parte", "toda", "livre"]);
    expect(textoDosDias(["livre", "livre"])).toBe("Livre nos 2 dias que faltam desta obra");
    expect(textoDosDias(["toda", "toda"])).toBe("Ocupada nos 2 dias que faltam desta obra");
    expect(textoDosDias(["parte", "livre", "toda"])).toBe("Livre 1 de 3 dias desta obra");
    expect(textoDosDias([])).toBe("Esta obra já não tem dias por fazer");
    expect(textoCurtoDosDias(["toda"])).toBe("Ocupada no dia que falta");
    expect(textoCurtoDosDias(["livre", "livre", "livre"])).toBe("Livre nos 3 dias");
    expect(textoCurtoDosDias(["parte", "livre"])).toBe("Livre 1 de 2 dias");
  });
  it("procura sem acentos pelo nome, ofício ou pessoa; filtra livres e por ofício; ordena as mais livres primeiro", () => {
    const L = [
      linhaX(eqx("1", "Assimporgás", ["a"]), ["Técnico de gás"], ["parte", "parte"]),
      linhaX(eqx("2", "BM24", ["b"]), ["Eletricista"], ["livre", "livre"]),
      linhaX(eqx("3", "Habitar", ["c"]), ["Pintor", "Eletricista"], ["toda", "livre"]),
    ];
    const nomeDe = (id: string) => nomes[id];
    const ids = (f: Partial<typeof FILTRO_VAZIO>) => filtrarEquipas(L, { ...FILTRO_VAZIO, ...f }, nomeDe).map((l) => l.e.id);
    expect(ids({ q: "assimporgas" })).toEqual(["1"]);
    expect(ids({ q: "alvaro" })).toEqual(["1"]);
    expect(ids({ q: "eletri" })).toEqual(["2", "3"]);
    expect(ids({ livres: true })).toEqual(["2"]);
    expect(ids({ oficio: "Eletricista" })).toEqual(["2", "3"]);
    expect(ids({ ordem: "livres" })).toEqual(["2", "3", "1"]);
    expect(oficiosDasEquipas(L)).toEqual(["Eletricista", "Pintor", "Técnico de gás"]);
  });
});

describe("a lista das equipas no separador Equipa", () => {
  function montar() {
    const { S, d } = obraDeExemplo();
    const A = acoes(S, () => {}, (fn) => fn());
    A.role("operacoes");
    const ctx = { S, A, run: (fn: () => void) => fn(), go: (fn: () => void) => () => fn(), q: "" } as unknown as Ctx;
    // nesta obra: a equipa de quem tem a primeira tarefa; as outras, com quem não tem tarefas
    const p = d.obra.plano!;
    const naObraTec = p.tasks.find((t) => t.tec && estadoVivo(t, p) !== "validada")!.tec!;
    const comTarefas = new Set(d.obra.plano!.tasks.map((t) => t.tec));
    const livres = TECS.filter((x) => !comTarefas.has(x.id)).map((x) => x.id);
    definirEquipasObra([
      eqx("eq-obra", "Equipa da Obra", [naObraTec]),
      ...["Anlorbel", "BMClean", "Habitar", "Equipa 9"].map((n, i) => eqx(`eq-${i}`, n, [livres[i % livres.length]])),
    ], "local");
    render(<EquipasNaObra ctx={ctx} d={d} />);
    expect(livres.length).toBeGreaterThan(0);
    return { naObraTec };
  }
  beforeEach(() => window.localStorage.clear());
  afterEach(() => { cleanup(); focarEquipa(null); });

  it("primeiro quem está nesta obra; as outras numa lista de uma coluna, com «Trazer» por equipa", () => {
    montar();
    const nesta = screen.getByRole("list", { name: "As equipas nesta obra" });
    expect(within(nesta).getByText("Equipa da Obra")).toBeTruthy();
    expect(within(nesta).getByRole("button", { name: "Distribuir as tarefas pela Equipa da Obra" })).toBeTruthy();
    const outras = screen.queryByRole("list", { name: "As outras equipas" });
    if (outras) {
      expect(within(outras).queryByText("Equipa da Obra")).toBeNull();
      expect(within(outras).getAllByRole("button", { name: /^Trazer a .* para esta obra$/ }).length).toBeGreaterThan(0);
    }
  });

  it("tocar numa equipa abre os membros, com «Técnicos dele» e o lápis da pessoa", async () => {
    const { naObraTec } = montar();
    const linha = screen.getByRole("button", { name: /^Equipa da Obra, 1 pessoa\./ });
    expect(linha.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(linha);
    expect(linha.getAttribute("aria-expanded")).toBe("true");
    const nome = TECS.find((x) => x.id === naObraTec)!.n;
    expect(await screen.findByRole("button", { name: `Editar o nome e as funções de ${nome}` })).toBeTruthy();
    expect(screen.getByRole("button", { name: `Técnicos de ${nome}: juntar ou tirar` })).toBeTruthy();
  });

  it("procurar e limpar os filtros", () => {
    montar(); // 4 equipas fora da obra: a lista tem procura (só aparece com mais de 3)
    const caixa = screen.getByRole("searchbox", { name: "Procurar uma equipa" });
    fireEvent.change(caixa, { target: { value: "anlorbel" } });
    expect(within(screen.getByRole("list", { name: "As outras equipas" })).getAllByRole("listitem").filter((li) => li.parentElement?.getAttribute("aria-label") === "As outras equipas")).toHaveLength(1);
    fireEvent.change(caixa, { target: { value: "ninguem-tem-este-nome" } });
    fireEvent.click(screen.getByRole("button", { name: "Limpar os filtros" }));
    expect((caixa as HTMLInputElement).value).toBe("");
    const livres = screen.getByRole("button", { name: "Livres nestes dias" });
    fireEvent.click(livres);
    expect(livres.getAttribute("aria-pressed")).toBe("true");
  });

  it("o rato numa equipa põe-na em foco (a semana de cada pessoa pinta os dias dela)", () => {
    let visto: string | null = null;
    function Sonda() { const f = useEquipaEmFoco(); visto = f?.nome ?? null; return null; }
    render(<Sonda />);
    montar();
    const li = screen.getByRole("button", { name: /^Equipa da Obra, 1 pessoa\./ }).closest("li")!;
    act(() => { fireEvent.mouseEnter(li); });
    expect(visto).toBe("Equipa da Obra");
    act(() => { fireEvent.mouseLeave(li); });
    expect(visto).toBeNull();
  });
});
