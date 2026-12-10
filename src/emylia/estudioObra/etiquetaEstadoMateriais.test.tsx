// 10/12/2026 (Rúben: «eu podia simplesmente clicar nas tags dos materiais e mudar para outra, por vezes eu já tenho o material mas o
// sistema ainda está atrasado porque alguém não atualizou. O gestor não pode ficar dependente disto»).
// No separador Materiais do Estúdio da obra, a etiqueta de cada material, de cada saída e de cada equipamento muda o estado com um
// clique. Fica na obra (matManual, eqManual), por cima do Inventário: a barra «garantidos», as saídas e os avisos seguem; o histórico
// diz de que estado para que estado; «Como o Inventário diz» volta atrás. Quem não planeia a obra (nem é o supervisor dela) não muda.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { acoes, type Aviso } from "../motor";
import type { Ctx } from "../pecas";
import { esquecerInventario } from "../inventario/loja";
import { aplicarManual, materiaisPorFase, type Mat } from "../obraOps";
import { EstudioObra } from "./EstudioObra";
import { obraDeExemplo } from "./exemploObra";

afterEach(() => { cleanup(); localStorage.clear(); });
beforeEach(() => { esquecerInventario(); });

function montar(role?: string) {
  const { S, d } = obraDeExemplo();
  if (role) (S as { role: string }).role = role;
  const avisos: Aviso[] = [];
  const A = acoes(S, (a) => avisos.push(a), (fn) => fn());
  const ctx = { S, A, run: (fn: () => void) => { fn(); r.rerender(<EstudioObra ctx={ctx} d={d} fechar={() => {}} />); }, go: (fn: () => void) => () => fn(), q: "" } as unknown as Ctx;
  const r = render(<EstudioObra ctx={ctx} d={d} fechar={() => {}} />);
  fireEvent.click(screen.getByRole("tab", { name: /Materiais/ }));
  return { S, A, d, avisos };
}
const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const OK = new Set(["na obra", "na carrinha", "reservado", "recebido"]);
const garantidos = () => within(screen.getByRole("region", { name: "O que chegou e o que falta" })).getAllByText(/^\d+ de \d+ garantidos$/)[0].textContent;

describe("o estado à mão (aplicarManual)", () => {
  const base: Mat = { n: "Base de Duche STONE PLUS 70x170", q: 1, un: "un", estado: "em falta" };
  it("para a frente: em falta → no armazém, marcado à mão, com o que o Inventário dizia", () => {
    const x = aplicarManual(base, { estado: "recebido", em: "2026-12-10" });
    expect(x).toMatchObject({ estado: "recebido", manual: true, doInv: "em falta" });
  });
  it("para trás: o que o Inventário dá na obra pode voltar a em falta (o Inventário adiantou-se)", () => {
    expect(aplicarManual({ ...base, estado: "na obra" }, { estado: "em falta" }).estado).toBe("em falta");
  });
  it("a caminho com data: chega nesse dia", () => {
    expect(aplicarManual(base, { estado: "a chegar", chega: "2026-12-29" })).toMatchObject({ estado: "a chegar", quando: "29/12", chega: "2026-12-29" });
  });
});

describe("a etiqueta de cada material", () => {
  it("o gestor clica na etiqueta, escolhe «no armazém»: grava na obra, a barra sobe, o histórico diz de onde para onde; e volta atrás", () => {
    const { d } = montar();
    const falta = materiaisPorFase(d).flatMap((g) => g.itens).find((m) => !OK.has(m.estado));
    expect(falta).toBeTruthy();
    const antes = garantidos()!;
    const [ok0, n0] = antes.match(/\d+/g)!.map(Number);
    const sec = screen.getByRole("region", { name: "O que chegou e o que falta" });
    fireEvent.click(within(sec).getAllByRole("button", { name: new RegExp(`^Estado de ${esc(falta!.n)}:`) })[0]);
    fireEvent.click(screen.getByRole("button", { name: "no armazém" }));
    expect(d.obra.matManual?.[falta!.n]).toMatchObject({ estado: "recebido" });
    expect(materiaisPorFase(d).flatMap((g) => g.itens).find((m) => m.n === falta!.n)?.estado).toBe("recebido");
    expect(garantidos()).toBe(`${ok0 + 1} de ${n0} garantidos`);
    expect(d.hist[0].t).toMatch(new RegExp(`^Material ${esc(falta!.n)}: .+ → no armazém \\(à mão, `));
    // a etiqueta diz que foi à mão e, no menu, o que o Inventário diz e o voltar atrás
    fireEvent.click(within(sec).getAllByRole("button", { name: new RegExp(`^Estado de ${esc(falta!.n)}: no armazém \\(à mão\\)`) })[0]);
    expect(screen.getByText(/No Inventário:/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Como o Inventário diz" }));
    expect(d.obra.matManual?.[falta!.n]).toBeUndefined();
    expect(garantidos()).toBe(antes);
    expect(d.hist[0].t).toMatch(/→ como o Inventário diz/);
  });

  it("«a caminho» pede a data (opcional) e mostra «chega a»", () => {
    const { d } = montar();
    const falta = materiaisPorFase(d).flatMap((g) => g.itens).find((m) => !OK.has(m.estado))!;
    const sec = screen.getByRole("region", { name: "O que chegou e o que falta" });
    fireEvent.click(within(sec).getAllByRole("button", { name: new RegExp(`^Estado de ${esc(falta.n)}:`) })[0]);
    fireEvent.click(screen.getByRole("button", { name: /a caminho/ }));
    fireEvent.change(screen.getByLabelText(/chega a/), { target: { value: "2026-12-29" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    expect(d.obra.matManual?.[falta.n]).toMatchObject({ estado: "a chegar", chega: "2026-12-29" });
    expect(within(sec).getAllByRole("button", { name: new RegExp(`^Estado de ${esc(falta.n)}: chega a 29/12`) }).length).toBeGreaterThan(0);
  });

  it("Esc fecha só o menu; o Estúdio fica aberto", () => {
    montar();
    const sec = screen.getByRole("region", { name: "O que chegou e o que falta" });
    fireEvent.click(within(sec).getAllByRole("button", { name: /^Estado de / })[0]);
    const opcao = screen.getByRole("button", { name: "na obra" });
    fireEvent.keyDown(opcao, { key: "Escape" });
    expect(screen.queryByRole("button", { name: "na obra" })).toBeNull();
    expect(screen.getByRole("region", { name: "O que chegou e o que falta" })).toBeTruthy();
  });

  it("sem planear a obra (o técnico), a etiqueta não é um botão", () => {
    montar("tecnico");
    expect(screen.queryAllByRole("button", { name: /^Estado de / })).toEqual([]);
  });
});

describe("as saídas e os equipamentos", () => {
  it("a saída: «na obra» põe os materiais dela na obra; a etiqueta e a barra seguem", () => {
    const { d } = montar();
    const sec = screen.getByRole("region", { name: "Saídas para a obra" });
    const b = within(sec).getAllByRole("button", { name: /^Estado de Saída de / })[0];
    fireEvent.click(b);
    fireEvent.click(screen.getByRole("button", { name: /^na obra/ }));
    const naObra = Object.values(d.obra.matManual ?? {}).filter((x) => x.estado === "na obra");
    expect(naObra.length).toBeGreaterThan(0);
    expect(within(screen.getByRole("region", { name: "Saídas para a obra" })).getAllByRole("button", { name: /: na obra \(à mão\)/ }).length).toBe(1);
  });

  it("o equipamento: «já saiu» grava na obra (eqManual) e mostra-se na etiqueta", () => {
    const { d } = montar();
    const sec = screen.getByRole("region", { name: "Equipamentos" });
    const b = within(sec).getAllByRole("button", { name: /^Estado de / })[0];
    const n = b.getAttribute("aria-label")!.match(/^Estado de (.+?):/)![1];
    fireEvent.click(b);
    fireEvent.click(screen.getByRole("button", { name: "já saiu" }));
    expect(d.obra.eqManual?.[n]).toMatchObject({ estado: "já saiu" });
    expect(d.hist[0].t).toMatch(new RegExp(`^Equipamento ${esc(n)}: .+ → já saiu`));
  });
});
