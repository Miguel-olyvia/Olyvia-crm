import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { DadosCG } from "@/hooks/controloGestao/useDadosCG";

// 10/12 · «a atualização da página não pode estar sempre a piscar e depois estou a fazer uma coisa e volta ao início da página».
// A página só redesenha com dados diferentes, espera que o utilizador esteja parado (30 s) e sem nada a meio, troca o painel de
// uma vez (a raiz nunca fica vazia) e repõe o scroll e os <details> abertos.

const h = vi.hoisted(() => ({
  estado: { dados: null as DadosCG | null },
  arrancar: vi.fn(),
}));

vi.mock("@/hooks/controloGestao/useDadosCG", () => ({
  useDadosCG: () => ({
    estado: h.estado.dados ? "ok" : "a_carregar", dados: h.estado.dados, org: "o1", refazer: vi.fn(), falhouAtualizar: false,
    aAtualizar: false, tentativasFalhadas: 0, tentativasMax: 4, falhasSecundarias: [],
  }),
}));
vi.mock("@/emylia/controloGestao/analista/motorApp", () => ({ criarMotorApp: () => ({}) }));
vi.mock("@fontsource-variable/bricolage-grotesque", () => ({}));
vi.mock("@/emylia/controloGestao/maquete/maquete.css", () => ({}));
// painel de mentira: um #view com o valor dos dados, três <details> e altura fixa; a gaveta fecha-se/abre-se pela classe
vi.mock("@/emylia/controloGestao/maquete/maquete.js", () => ({
  MARKUP: '<div id="app"><main id="view"></main><aside id="drawer"><div id="dB"></div></aside></div>',
  arrancarMaquete: (D: { v: number }, raiz: HTMLElement, opts: unknown) => {
    h.arrancar(D, opts);
    // como o browser: painel trocado sem a altura presa = scroll cortado; e a 1.ª rota sem manterScroll sobe ao topo
    const sc = raiz.closest<HTMLElement>("[data-sc]");
    if (sc && (!raiz.style.minHeight || !(opts as { manterScroll?: boolean }).manterScroll)) sc.scrollTop = 0;
    raiz.querySelector("#view")!.innerHTML = `<p id="valor">${D.v}</p>` + ["A", "B", "C"].map((s) => `<details><summary>${s}</summary><p>…</p></details>`).join("");
    return () => {};
  },
}));

import ControloGestao from "@/pages/ControloGestao";

const dados = (v: number, impressao = `i${v}`): DadosCG => ({ D: { v }, geradoEm: "2026-12-10T10:00:00Z", versao: `v${v}`, org: "o1", impressao });

function montar() {
  const r = render(<MemoryRouter><ControloGestao /></MemoryRouter>);
  const raiz = () => r.container.querySelector<HTMLElement>(".cg-root")!;
  return { ...r, raiz, refazer: () => r.rerender(<MemoryRouter><ControloGestao /></MemoryRouter>) };
}

describe("Controlo de Gestão · atualização ao vivo", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date", "requestAnimationFrame", "cancelAnimationFrame", "performance"] });
    vi.setSystemTime(new Date("2026-12-10T10:00:00Z"));
    h.arrancar.mockClear();
    h.estado.dados = dados(1);
  });
  afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ""; });

  it("(a) dados iguais (mesma impressão) não redesenham: arrancarMaquete não volta a ser chamado", () => {
    const t = montar();
    expect(h.arrancar).toHaveBeenCalledTimes(1);
    expect(t.raiz().querySelector("#valor")!.textContent).toBe("1");
    // nova leitura, objeto novo e versão nova, mas os mesmos números
    h.estado.dados = { ...dados(1), versao: "v1b", geradoEm: "2026-12-10T10:00:20Z" };
    t.refazer();
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(h.arrancar).toHaveBeenCalledTimes(1);
  });

  it("(b) dados diferentes com o utilizador a mexer esperam; parado há 30 s entram", () => {
    const t = montar();
    // o utilizador mexe na página
    act(() => { document.dispatchEvent(new Event("pointermove")); });
    h.estado.dados = dados(2);
    t.refazer();
    expect(h.arrancar).toHaveBeenCalledTimes(1);
    // continua a mexer de 10 em 10 s: nunca entra
    for (let i = 0; i < 4; i++) {
      act(() => { vi.advanceTimersByTime(10_000); document.dispatchEvent(new Event("keydown")); });
      expect(h.arrancar).toHaveBeenCalledTimes(1);
    }
    expect(t.raiz().querySelector("#valor")!.textContent).toBe("1");
    // pára: 29 s ainda não, 31 s já
    act(() => { vi.advanceTimersByTime(29_000); });
    expect(h.arrancar).toHaveBeenCalledTimes(1);
    act(() => { vi.advanceTimersByTime(2_000); });
    expect(h.arrancar).toHaveBeenCalledTimes(2);
    expect(t.raiz().querySelector("#valor")!.textContent).toBe("2");
    // redesenho ao vivo: sem animação e sem scroll para o topo
    expect(h.arrancar.mock.calls[1][1]).toMatchObject({ semAnimacao: true, manterScroll: true });
    expect(h.arrancar.mock.calls[0][1]).toMatchObject({ semAnimacao: false, manterScroll: false });
  });

  it("(b) com a gaveta aberta ou a escrever num campo também espera, mesmo parado", () => {
    const t = montar();
    act(() => { document.dispatchEvent(new Event("pointerdown")); });
    t.raiz().querySelector("#drawer")!.classList.add("on");
    h.estado.dados = dados(2);
    t.refazer();
    act(() => { vi.advanceTimersByTime(60_000); });
    expect(h.arrancar).toHaveBeenCalledTimes(1);
    t.raiz().querySelector("#drawer")!.classList.remove("on");
    const campo = document.createElement("input");
    document.body.appendChild(campo);
    campo.focus();
    act(() => { vi.advanceTimersByTime(5_000); });
    expect(h.arrancar).toHaveBeenCalledTimes(1);
    campo.blur();
    act(() => { vi.advanceTimersByTime(2_000); });
    expect(h.arrancar).toHaveBeenCalledTimes(2);
  });

  it("(b) a 2.ª fase logo a seguir à abertura, sem o utilizador ter mexido, entra já", () => {
    const t = montar();
    h.estado.dados = dados(2);
    t.refazer();
    expect(h.arrancar).toHaveBeenCalledTimes(2);
  });

  it("(c) ao aplicar, o scroll do contentor e os <details> abertos mantêm-se", () => {
    const t = montar();
    // contentor com scroll à volta da raiz (como o conteúdo da app)
    const sc = document.createElement("div");
    sc.style.overflowY = "auto";
    sc.dataset.sc = "1";
    t.container.parentElement!.insertBefore(sc, t.container);
    sc.appendChild(t.container);
    Object.defineProperty(sc, "scrollHeight", { configurable: true, get: () => 5000 });
    Object.defineProperty(sc, "clientHeight", { configurable: true, get: () => 800 });
    // como o browser: com a raiz vazia (ou mais baixa) o scroll seria cortado para 0
    let topo = 0;
    Object.defineProperty(sc, "scrollTop", { configurable: true, get: () => topo, set: (v: number) => { topo = t.raiz().childNodes.length ? v : 0; } });
    sc.scrollTop = 1234;
    const ds = t.raiz().querySelectorAll("details");
    ds[1].open = true;
    act(() => { document.dispatchEvent(new Event("wheel")); });
    h.estado.dados = dados(2);
    t.refazer();
    act(() => { vi.advanceTimersByTime(31_000); });
    expect(h.arrancar).toHaveBeenCalledTimes(2);
    act(() => { vi.advanceTimersByTime(100); }); // os dois frames seguintes
    expect(sc.scrollTop).toBe(1234);
    const novos = t.raiz().querySelectorAll("details");
    expect([...novos].map((d) => d.open)).toEqual([false, true, false]);
    expect(t.raiz().style.minHeight).toBe(""); // a altura presa durante a troca é solta no fim
  });

  it("(d) a raiz nunca fica sem filhos durante a troca", async () => {
    const t = montar();
    const raiz = t.raiz();
    const vazia: number[] = [];
    const obs = new MutationObserver((ms) => {
      for (const m of ms) if (m.target === raiz && raiz.childNodes.length === 0) vazia.push(1);
    });
    obs.observe(raiz, { childList: true });
    // espia cada remoção: se alguma vez a raiz ficar vazia no meio da troca, regista
    const orig = raiz.removeChild.bind(raiz);
    raiz.removeChild = ((n: Node) => { const r = orig(n); if (raiz.childNodes.length === 0) vazia.push(2); return r; }) as typeof raiz.removeChild;
    const origRep = raiz.replaceChildren.bind(raiz);
    let trocas = 0;
    raiz.replaceChildren = ((...ns: (Node | string)[]) => { trocas++; if (ns.length === 0) vazia.push(3); origRep(...ns); if (raiz.childNodes.length === 0) vazia.push(4); }) as typeof raiz.replaceChildren;
    const antes = raiz.innerHTML;
    h.estado.dados = dados(2);
    t.refazer();
    await act(async () => { await Promise.resolve(); });
    obs.disconnect();
    expect(trocas).toBe(1);
    expect(vazia).toEqual([]);
    expect(raiz.innerHTML).not.toBe(antes);
    expect(raiz.childNodes.length).toBeGreaterThan(0);
  });
});
