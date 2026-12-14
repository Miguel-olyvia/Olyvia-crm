// 14/12: a pré-visualização de «Gerar pelos documentos» com uma leitura como a da obra 1151 (um WC 234 × 186 com base, sanita, bidé e
// porta): o que mostra, e que «Confirmar e gravar» põe o projeto e a planta no negócio, com a versão anterior guardada.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { acoes } from "../motor";
import type { Ctx } from "../pecas";
import { lerPlanta } from "../planta";
import { obraDeExemplo } from "./exemploObra";
import { Resultado } from "./PlantaPelosDocumentos";
import { lerVersoes, type Leitura } from "./plantaDocumentos";

afterEach(cleanup);
const P = "11111111-1111-4111-8111-111111111111";
const leitura = (over: Partial<Leitura> = {}): Leitura => ({
  motor: "claude:teste", lidos: [{ indice: 1, id: "d1", nome: "Plano de Obra.pdf", tipo: "pdf" }], fora: [{ nome: "Fotos.pptx", porque: "PowerPoint: exporte em PDF." }],
  planta_encontrada: true, documentos: [{ indice: 1, tem_planta: true, o_que_tem: "Folha do plano de obra com a planta cotada" }],
  divisoes: [{
    nome: "WC", corresponde_a: null, tipo: "Casa de banho", documento: 1, pagina: 1,
    paredes: [{ c: 234, r: "E" }, { c: 186, r: "S" }, { c: 234, r: "W" }, { c: 186, r: "N" }], confianca_paredes: 0.9, pe_direito_cm: 228,
    pecas: [
      { tipo: "base", x: 0, y: 0, w: 74, h: 166, estado: "novo", nome: "Base", produto: P, produtoNome: "Base ZEUS 166x74", acompanha: [], confianca: 0.85 },
      { tipo: "sanita", x: 198, y: 100, w: 36, h: 55, estado: "fica", nome: "Sanita", produto: null, produtoNome: null, acompanha: [], confianca: 0.6 },
      { tipo: "porta", x: 120, y: 182, w: 70, h: 8, estado: "fica", nome: "Porta", produto: null, produtoNome: null, acompanha: [], confianca: 0.7 },
    ],
    revestimento: null, pavimento: null, confianca_produtos: 0.4, notas: ["Murete 20x74 junto à base."],
  }],
  resumo: "Planta do WC no Plano de Obra.", nao_percebido: "", ...over,
});

function montar(r: Leitura) {
  const ex = obraDeExemplo();
  ex.S.role = "direcao";
  const A = acoes(ex.S, () => {}, (fn) => fn());
  const ctx = { S: ex.S, A, run: (fn: () => void) => fn(), go: (fn: () => void) => () => fn(), q: "" } as unknown as Ctx;
  const d = ex.d;
  d.f = { ...d.f, estudio: '{"antigo":true}', planta: '{"o":{"x":0,"y":0},"paredes":[],"pecas":[]}' };
  const gravado = vi.fn(), erro = vi.fn();
  render(<Resultado ctx={ctx} d={d} r={r} gravado={gravado} erro={erro} cancelar={() => {}} />);
  return { d: () => ex.S.deals.find((x) => x.id === d.id)!, gravado, erro };
}

describe("Gerar pelos documentos: a pré-visualização", () => {
  it("mostra o que leu, de onde, a confiança e as plantas", () => {
    montar(leitura());
    expect(screen.getByText("Planta do WC no Plano de Obra.")).toBeTruthy();
    expect(screen.getByText(/De «Plano de Obra.pdf», página 1/)).toBeTruthy();
    expect(screen.getByText(/Paredes: confiança alta \(90%\)/)).toBeTruthy();
    expect(screen.getByText(/Produtos: confiança baixa \(40%\)/)).toBeTruthy();
    expect(screen.getByText("Antes: como está")).toBeTruthy();
    expect(screen.getByText("Depois: como vai ficar")).toBeTruthy();
    expect(screen.getByText(/Murete 20x74/)).toBeTruthy();
    expect(screen.getByText(/1 ficaram de fora/)).toBeTruthy();
  });
  it("um WC lido numa obra de cozinha entra como divisão nova, sem tocar na cozinha", () => {
    const { d, gravado, erro } = montar(leitura());
    expect(screen.getByRole("combobox")).toHaveProperty("value", "Casa de banho");
    fireEvent.click(screen.getByRole("button", { name: /Confirmar e gravar/ }));
    expect(erro).not.toHaveBeenCalled();
    expect(gravado).toHaveBeenCalledWith(["Casa de banho"]);
    const f = d().f;
    expect(f.diag_tipo_area).toBe("Cozinha, Casa de banho");
    expect(JSON.parse(f.div_wc_estudio).origem).toBe("documentos");
    expect(lerPlanta(f.div_wc_planta)?.paredes).toHaveLength(4);
    expect(f.estudio).toBe('{"antigo":true}');
  });
  it("uma cozinha lida vai para a cozinha, e o que havia fica guardado para repor", () => {
    const r = leitura();
    r.divisoes[0] = { ...r.divisoes[0], nome: "Cozinha", tipo: "Cozinha", pecas: [{ ...r.divisoes[0].pecas[2] }] };
    const { d, gravado } = montar(r);
    fireEvent.click(screen.getByRole("button", { name: /Confirmar e gravar/ }));
    expect(gravado).toHaveBeenCalledWith(["Cozinha"]);
    const f = d().f;
    expect(JSON.parse(f.estudio).origem).toBe("documentos");
    expect(lerVersoes(f, "")[0].estudio).toBe('{"antigo":true}');
  });
  it("«Não gravar» desliga o botão", () => {
    montar(leitura());
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "__nao__" } });
    expect((screen.getByRole("button", { name: /Confirmar e gravar/ }) as HTMLButtonElement).disabled).toBe(true);
  });
  it("sem planta nos documentos, diz e não oferece gravar", () => {
    montar(leitura({ planta_encontrada: false, divisoes: [], resumo: "Só há fotografias da obra." }));
    expect(screen.getByText(/Não encontrei uma planta nos documentos/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Confirmar e gravar/ })).toBeNull();
  });
});
