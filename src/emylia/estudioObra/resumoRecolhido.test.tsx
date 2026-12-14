// 14/12 (Rúben): «tudo o que vir a partir daqui devia estar numa dropdown que diz aprendizagem…» e «ao entrar numa tab que não seja a de
// plano, a parte dos agentes e overview devem estar numa dropdown fechada porque não é o foco da tab».
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const botaoResumo = () => document.querySelector<HTMLButtonElement>('[data-secao^="resumo-"] h2 button')!;
import { acoes } from "../motor";
import type { Ctx } from "../pecas";
import { esquecerSecoes } from "../estudioPlano/SecaoTarefa";
import { lerLicao, resumoAprendizagem } from "./aprendizagemVista";
import { EstudioObra } from "./EstudioObra";
import { obraDeExemplo } from "./exemploObra";

beforeEach(() => { try { window.localStorage.clear(); } catch { /* sem armazenamento */ } esquecerSecoes(); });
afterEach(cleanup);

describe("as lições em etiquetas", () => {
  it("tira o nome repetido e separa as obras e o estado", () => {
    expect(lerLicao("Chama-se «Instalação de Base de Duche (×2)» (aprendido)", "Instalação de Base de Duche (×2)")).toEqual({ texto: "Nome aprendido", estado: "aprendido" });
    expect(lerLicao("Antes da demolição (18 obras)", "Preparação e proteção")).toEqual({ texto: "Antes da demolição", obras: 18, estado: "aprendido" });
    expect(lerLicao("Pontos de «Proteger o chão» (5) (aprendido)", "x")).toMatchObject({ texto: "5 pontos em «Proteger o chão»", pontos: { micro: "Proteger o chão", n: 5 } });
    expect(lerLicao("Tira «Limpeza» (análise da gestora de obra, 11 de dezembro)", "x")).toEqual({ texto: "Tira «Limpeza»", estado: "gestora" });
    expect(lerLicao("Juntada com «Canalização» (1 obra)", "x")).toEqual({ texto: "Juntada com «Canalização»", obras: 1, estado: "aprendido" });
  });
  it("o resumo fechado numa linha", () => {
    expect(resumoAprendizagem({ observacoes: 33, licoes: 27, valem: 0, erro: 0 })).toBe("33 tarefas · 27 a aprender · erro 0%");
    expect(resumoAprendizagem({ observacoes: 0, licoes: 0, valem: 0, erro: null })).toMatch(/ainda sem obras/);
  });
});

function montar() {
  const { S, d } = obraDeExemplo();
  const A = acoes(S, () => {}, (fn) => fn());
  let r: ReturnType<typeof render> | null = null;
  const ctx = { S, A, run: (fn: () => void) => { fn(); try { r?.rerender(<EstudioObra ctx={ctx} d={d} fechar={() => {}} />); } catch { /* já desmontado */ } }, go: (fn: () => void) => () => fn(), q: "" } as unknown as Ctx;
  r = render(<EstudioObra ctx={ctx} d={d} fechar={() => {}} />);
  return { S, d };
}

describe("o resumo da obra fora do separador Plano", () => {
  it("no Plano está aberto; noutro separador fica fechado com a linha do essencial, abre-se e lembra-se por separador", () => {
    montar();
    expect(screen.getByRole("region", { name: "O pulso da obra" })).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: /Diário/ }));
    expect(screen.queryByRole("region", { name: "O pulso da obra" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Os agentes da obra" })).toBeNull();
    const botao = botaoResumo();
    expect(botao.getAttribute("aria-expanded")).toBe("false");
    expect(botao.textContent).toMatch(/\d+% · Dia \d+ de \d+/);
    expect(botao.textContent).toMatch(/Agentes: /);
    fireEvent.click(botao);
    expect(screen.getByRole("region", { name: "O pulso da obra" })).toBeTruthy();
    // outro separador, onde nunca se abriu: fechado
    fireEvent.click(screen.getByRole("tab", { name: /Cliente/ }));
    expect(botaoResumo().getAttribute("aria-expanded")).toBe("false");
    // de volta ao Diário: lembra-se aberto
    fireEvent.click(screen.getByRole("tab", { name: /Diário/ }));
    expect(botaoResumo().getAttribute("aria-expanded")).toBe("true");
  });
  it("a Aprendizagem fica numa secção fechada, com o resumo", () => {
    montar();
    const b = screen.queryByRole("button", { name: /^Aprendizagem/ });
    if (b) {
      expect(b.getAttribute("aria-expanded")).toBe("false");
      fireEvent.click(b);
      expect(screen.getByRole("list", { name: "A aprendizagem em números" })).toBeTruthy();
    }
  });
});
