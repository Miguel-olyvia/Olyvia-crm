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
import { contagemVinculo, contratoDeHoje, definirVinculos, resumoVinculo, textoVinculo, tipoDoVinculo } from "../equipa/vinculoTecnicos";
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

describe("interno, subcontratado ou por definir (15/12)", () => {
  const c = (tipo_contrato: string, data_inicio: string, data_fim: string | null = null, estado = "activo") => ({ tipo_contrato, estado, data_inicio, data_fim });
  it("pelo cargo, pela entidade legal ou pelo contrato; sem nada disto, por definir", () => {
    const hoje = "2026-12-15", mudelar = { cargo: "Oficial Principal", entidade_legal_org_id: "org-mudelar" }, so = { cargo: "Oficial Principal" };
    expect(tipoDoVinculo({ cargo: "Subempreiteiro" }, [], hoje)).toBe("sub");
    expect(tipoDoVinculo({ cargo: "Técnico externo", entidade_legal_org_id: "x" }, [c("sem_termo", "2020-01-01")], hoje)).toBe("sub");
    expect(tipoDoVinculo(so, [c("prestacao_servicos", "2026-01-01")], hoje)).toBe("sub");
    expect(tipoDoVinculo(mudelar, [], hoje)).toBe("interno");
    expect(tipoDoVinculo(so, [c("sem_termo", "2020-01-01")], hoje)).toBe("interno");
    // o contrato a termo que passou a data sem renovação registada (como na Mudelar) continua a dizer interno
    expect(tipoDoVinculo(so, [c("termo_certo", "2024-01-01", "2025-01-01")], hoje)).toBe("interno");
    expect(tipoDoVinculo(so, [c("sem_termo", "2020-01-01", null, "terminado")], hoje)).toBe("indefinido");
    expect(tipoDoVinculo(so, [], hoje)).toBe("indefinido");
    // dois em vigor: o mais recente
    expect(contratoDeHoje([c("prestacao_servicos", "2025-01-01"), c("sem_termo", "2026-06-01")], hoje)?.tipo_contrato).toBe("sem_termo");
  });
  it("a equipa: de todos, mista ou por definir; os textos", () => {
    const de = (id: string) => ({ a: "interno", b: "sub", c: null } as const)[id as "a" | "b" | "c"];
    expect(resumoVinculo(["a", "b", "c"], de)).toEqual({ tipo: "mista", interno: 1, sub: 1, indefinido: 1 });
    expect(resumoVinculo(["b", "c"], de).tipo).toBe("sub");
    expect(resumoVinculo(["c"], de).tipo).toBe("indefinido");
    expect(textoVinculo("sub", "Assimporgás")).toBe("Subcontratado · Assimporgás");
    expect(textoVinculo("interno")).toBe("Interno");
    expect(textoVinculo("indefinido")).toBe("Por definir");
    expect(contagemVinculo({ interno: 2, sub: 1, indefinido: 0 })).toBe("2 internos · 1 subcontratado");
  });
  it("o filtro: internos ou subcontratados", () => {
    const L = [
      { ...linhaX(eqx("1", "Assimporgás", ["a"]), [], []), vinc: resumoVinculo(["a"], () => "sub") },
      { ...linhaX(eqx("2", "BM24", ["b"]), [], []), vinc: resumoVinculo(["b"], () => "interno") },
    ];
    const ids = (vinculo: typeof FILTRO_VAZIO.vinculo) => filtrarEquipas(L, { ...FILTRO_VAZIO, vinculo }, (x) => x).map((l) => l.e.id);
    expect(ids("sub")).toEqual(["1"]);
    expect(ids("interno")).toEqual(["2"]);
    expect(ids("todos")).toEqual(["1", "2"]);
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
  afterEach(() => { cleanup(); focarEquipa(null); definirVinculos(null); });

  it("15/12: a marca em cada equipa e pessoa, quantos de cada nesta obra, e o filtro Todos, Internos, Subcontratados", () => {
    const { S, d } = obraDeExemplo();
    const p = d.obra.plano!;
    const naObraTec = p.tasks.find((t) => t.tec && estadoVivo(t, p) !== "validada")!.tec!;
    const comTarefas = new Set(p.tasks.map((t) => t.tec));
    const livres = TECS.filter((x) => !comTarefas.has(x.id)).map((x) => x.id);
    expect(livres.length).toBeGreaterThan(1);
    definirVinculos({ [naObraTec]: "interno", [livres[0]]: "sub" });
    const A = acoes(S, () => {}, (fn) => fn());
    A.role("operacoes");
    const ctx = { S, A, run: (fn: () => void) => fn(), go: (fn: () => void) => () => fn(), q: "" } as unknown as Ctx;
    definirEquipasObra([
      eqx("eq-obra", "Equipa da Obra", [naObraTec]),
      eqx("eq-sub", "Assimporgás", [livres[0]]),
      ...["BMClean", "Habitar", "Equipa 9"].map((n, i) => eqx(`eq-${i}`, n, [livres[1 + (i % (livres.length - 1))]])),
    ], "local");
    render(<EquipasNaObra ctx={ctx} d={d} />);
    const cabeca = screen.getByText(/^Nesta obra/).textContent ?? "";
    expect(cabeca).toMatch(/· 1 interno( · \d+ por definir)?$/);
    const nesta = screen.getByRole("list", { name: "As equipas nesta obra" });
    expect(within(nesta).getAllByTitle("Interno").length).toBeGreaterThan(0);
    const outras = () => screen.getByRole("list", { name: "As outras equipas" });
    expect(within(outras()).getAllByTitle("Subcontratado").length).toBeGreaterThan(0);
    expect(within(outras()).getAllByTitle("Por definir").length).toBeGreaterThan(0);
    // não depende só da cor: o texto está lá (no title e para o leitor de ecrã)
    expect(screen.getByRole("button", { name: /^Assimporgás, 1 pessoa \(1 subcontratado\)\./ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Subcontratados" }));
    expect(within(outras()).getByText("Assimporgás")).toBeTruthy();
    expect(within(outras()).queryByText("BMClean")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Todos" }));
    expect(within(outras()).getByText("BMClean")).toBeTruthy();
  });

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
