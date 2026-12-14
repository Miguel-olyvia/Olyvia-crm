// 14/12 (Rúben: «este detalhe das tarefas é muito longo em scroll… dropdowns todas fechadas por default, cada uma com uma secção… tem de
// memorizar, quando fechar a janela e voltar a abrir deve lembrar do que tinha aberto»): o painel da tarefa no Estúdio da obra.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { acoes, definirPessoaLigada } from "../motor";
import type { Ctx } from "../pecas";
import { EstudioObra } from "../estudioObra/EstudioObra";
import { obraDeExemplo } from "../estudioObra/exemploObra";
import { chaveSecoes, esquecerSecoes } from "./SecaoTarefa";
import { opcoesDeDivisao } from "./AreasDaTarefa";

beforeEach(() => { window.localStorage.clear(); esquecerSecoes(); });
afterEach(() => { cleanup(); definirPessoaLigada(null); window.localStorage.clear(); esquecerSecoes(); });

function montar(prep?: (d: ReturnType<typeof obraDeExemplo>["d"]) => void) {
  const { S, d } = obraDeExemplo();
  prep?.(d);
  const A = acoes(S, () => {}, (fn) => fn());
  const ctx = { S, A, run: (fn: () => void) => { fn(); r.rerender(<EstudioObra ctx={ctx} d={d} fechar={() => {}} />); }, go: (fn: () => void) => () => fn(), q: "" } as unknown as Ctx;
  const r = render(<EstudioObra ctx={ctx} d={d} fechar={() => {}} />);
  return { S, d, r };
}
const painel = () => screen.getByRole("complementary", { name: "A tarefa" });
const secao = (nome: RegExp) => within(painel()).getByRole("button", { name: nome });
const abrirTarefa = (nome: RegExp) => fireEvent.click(screen.getByRole("button", { name: nome }));

describe("o painel da tarefa em secções", () => {
  it("o cabeçalho e o estado com «Validar» ficam à vista; as secções começam fechadas, com um resumo", () => {
    montar();
    abrirTarefa(/^Canalização: feita/);
    expect(within(painel()).getByRole("heading", { name: /Canalização/ })).toBeTruthy();
    expect(within(painel()).getByRole("button", { name: "Validar" })).toBeTruthy();
    for (const nome of [/^Datas/, /^Quem faz/, /^Indicações para a equipa/, /^Horas e registos/]) {
      expect(secao(nome).getAttribute("aria-expanded")).toBe("false");
    }
    // fechada: o resumo diz o essencial (o dia e os dias; quem faz)
    expect(secao(/^Datas/).textContent).toMatch(/\d+ dias?/);
    expect(secao(/^Quem faz/).textContent).toMatch(/·/);
    // o que está dentro de uma secção fechada não se vê
    expect(within(painel()).queryByRole("button", { name: "Começa: mais" })).toBeNull();
  });

  it("abrir uma secção mostra-a; fechar o painel e abrir outra tarefa lembra o que estava aberto", () => {
    montar();
    abrirTarefa(/^Canalização: feita/);
    fireEvent.click(secao(/^Datas/));
    expect(secao(/^Datas/).getAttribute("aria-expanded")).toBe("true");
    expect(within(painel()).getByRole("button", { name: "Começa: mais" })).toBeTruthy();
    fireEvent.click(within(painel()).getByRole("button", { name: "Fechar a tarefa" }));

    abrirTarefa(/^Montagem de móveis: por começar/);
    expect(secao(/^Datas/).getAttribute("aria-expanded")).toBe("true");
    expect(secao(/^Quem faz/).getAttribute("aria-expanded")).toBe("false");
    // fechar volta a esconder e também fica lembrado
    fireEvent.click(secao(/^Datas/));
    expect(secao(/^Datas/).getAttribute("aria-expanded")).toBe("false");
    expect(JSON.parse(window.localStorage.getItem(chaveSecoes()) ?? "[]")).toEqual([]);
  });

  it("recarregar a página (o browser lê de novo) mantém as secções abertas; cada conta tem as suas", () => {
    definirPessoaLigada({ id: "p-ana", nome: "Ana" });
    const { r } = montar();
    abrirTarefa(/^Canalização: feita/);
    fireEvent.click(secao(/^Quem faz/));
    fireEvent.click(secao(/^Horas e registos/));
    r.unmount();
    esquecerSecoes(); // como uma página nova: só o que está no localStorage

    montar();
    abrirTarefa(/^Canalização: feita/);
    expect(secao(/^Quem faz/).getAttribute("aria-expanded")).toBe("true");
    expect(secao(/^Horas e registos/).getAttribute("aria-expanded")).toBe("true");
    expect(secao(/^Datas/).getAttribute("aria-expanded")).toBe("false");
    cleanup();

    // outra pessoa no mesmo browser começa com tudo fechado
    definirPessoaLigada({ id: "p-rui", nome: "Rui" });
    montar();
    abrirTarefa(/^Canalização: feita/);
    expect(secao(/^Quem faz/).getAttribute("aria-expanded")).toBe("false");
  });

  it("sem armazenamento (ou com o valor estragado) não rebenta: tudo fechado", () => {
    window.localStorage.setItem(chaveSecoes(), "{isto não é json");
    esquecerSecoes();
    montar();
    abrirTarefa(/^Canalização: feita/);
    expect(secao(/^Datas/).getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(secao(/^Datas/));
    expect(secao(/^Datas/).getAttribute("aria-expanded")).toBe("true");
  });

  it("cada secção é um botão com aria-controls para o conteúdo", () => {
    montar();
    abrirTarefa(/^Canalização: feita/);
    const b = secao(/^Quem faz/);
    expect(b.tagName).toBe("BUTTON");
    const corpo = document.getElementById(b.getAttribute("aria-controls")!);
    expect(corpo?.hidden).toBe(true);
    fireEvent.click(b);
    expect(corpo?.hidden).toBe(false);
  });
});

// 14/12 (Rúben: «agora falta escolher divisões»): «Onde se faz» aparece sempre a quem planeia, mesmo numa casa com uma divisão só
describe("escolher as divisões da tarefa", () => {
  it("as opções: as do negócio e as das outras tarefas, sem repetir", () => {
    expect(opcoesDeDivisao(["WC Social"], ["Suite", "wc social", " Suite ", "Cozinha"])).toEqual(["WC Social", "Suite", "Cozinha"]);
    expect(opcoesDeDivisao([], [])).toEqual([]);
  });

  it("sem nenhuma escolhida, a secção está lá («Por escolher»); escolher e escrever outra grava e fica no resumo", () => {
    const { d } = montar();
    abrirTarefa(/^Montagem de móveis: por começar/);
    const ti = d.obra.plano!.tasks.findIndex((t) => t.nome === "Montagem de móveis");
    expect(d.obra.plano!.tasks[ti].areas ?? []).toHaveLength(0);
    expect(secao(/^Onde se faz/).textContent).toMatch(/Por escolher/);
    fireEvent.click(secao(/^Onde se faz/));
    const grupo = within(painel()).getByRole("group", { name: "As áreas da casa" });
    const primeira = within(grupo).getAllByRole("button", { pressed: false })[0];
    const nome = primeira.textContent!.trim();
    fireEvent.click(primeira);
    expect(d.obra.plano!.tasks[ti].areas?.map((a) => a.nome)).toEqual([nome]);
    // outra, escrita à mão
    fireEvent.click(within(painel()).getByRole("button", { name: /Outra divisão/ }));
    const campo = within(painel()).getByRole("textbox", { name: "Nome da divisão" });
    fireEvent.change(campo, { target: { value: "WC Suite" } });
    fireEvent.submit(campo.closest("form")!);
    expect(d.obra.plano!.tasks[ti].areas?.map((a) => a.nome)).toEqual([nome, "WC Suite"]);
    // fechar a secção: o resumo diz as divisões
    fireEvent.click(secao(/^Onde se faz/));
    expect(secao(/^Onde se faz/).textContent).toContain(`${nome}, WC Suite`);
  });

  it("a divisão que está noutra tarefa do plano aparece como opção (ex.: as zonas do Infraspeak)", () => {
    montar((d) => { const c = d.obra.plano!.tasks.find((t) => t.nome === "Canalização")!; c.areas = [{ nome: "Marquise", k: 0 }]; });
    abrirTarefa(/^Montagem de móveis: por começar/);
    fireEvent.click(secao(/^Onde se faz/));
    const grupo = within(painel()).getByRole("group", { name: "As áreas da casa" });
    expect(within(grupo).getByRole("button", { name: "Marquise", pressed: false })).toBeTruthy();
  });
});
