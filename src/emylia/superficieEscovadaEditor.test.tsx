// 30/11: o editor das opções dos atributos aceita a superfície «Escovada» (decisão do dono): o seletor oferece-a, o resumo da lista di-lo e a gravação vai à base (cat_aspeto_opcao).
// O editor é só em português (não tem dicionário em inglês): o rótulo vem de rotuloDaSuperficie, o mesmo da lista.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

const base = vi.hoisted(() => ({ chamadas: [] as { f: string; a: Record<string, unknown> }[] }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: vi.fn(async (f: string, a: Record<string, unknown>) => { base.chamadas.push({ f, a }); return { data: { opcao: { id: "o", metal: false, superficie: "escovada" }, anterior: { metal: false, superficie: null } }, error: null }; }) },
}));

import { AspetoOpcaoCampos } from "./AspetoOpcaoCampos";
import { definirAspetoOpcao, resumoDoAspeto, rotuloDaSuperficie } from "./aspetoOpcaoDados";

beforeEach(() => { base.chamadas = []; });

describe("«Escovada» no seletor de superfície das opções", () => {
  it("o seletor oferece Nenhuma, Polida, Acetinada, Escovada e Mate, por esta ordem", () => {
    render(<AspetoOpcaoCampos metal={false} superficie={null} onMetal={() => undefined} onSuperficie={() => undefined} />);
    const nomes = screen.getAllByRole("radio").map((r) => r.getAttribute("aria-label") ?? r.textContent);
    expect(nomes.filter((n) => n && !/metal/i.test(n))).toEqual(["Nenhuma", "Polida", "Acetinada", "Escovada", "Mate"]);
  });
  it("escolher «Escovada» devolve «escovada»; uma opção já escovada vem marcada", () => {
    const escolhida: unknown[] = [];
    const { rerender } = render(<AspetoOpcaoCampos metal={false} superficie={null} onMetal={() => undefined} onSuperficie={(v) => escolhida.push(v)} />);
    fireEvent.click(screen.getByRole("radio", { name: "Escovada" }));
    expect(escolhida).toEqual(["escovada"]);
    rerender(<AspetoOpcaoCampos metal={false} superficie="escovada" onMetal={() => undefined} onSuperficie={() => undefined} />);
    expect(screen.getByRole("radio", { name: "Escovada" })).toBeChecked();
  });
});

describe("«Escovada» na gravação e na lista", () => {
  it("o rótulo e o resumo da lista", () => {
    expect(rotuloDaSuperficie("escovada")).toBe("Escovada");
    expect(resumoDoAspeto(true, "escovada")).toBe("Metal · Escovada");
    expect(resumoDoAspeto(false, "escovada")).toBe("Escovada");
  });
  it("definirAspetoOpcao manda 'escovada' à base e lê-a de volta", async () => {
    const r = await definirAspetoOpcao("b6ffce4f-f630-4933-833a-008649757a33", "o", { superficie: "escovada" });
    expect(base.chamadas).toHaveLength(1);
    expect(base.chamadas[0].a).toMatchObject({ p_opcao: "o", p_metal: null, p_superficie: "escovada" });
    expect(r).toEqual({ ok: true, v: { metal: false, superficie: "escovada", anterior: { metal: false, superficie: null } } });
  });
  it("continua a recusar uma superfície fora das quatro, sem ir à base, e a mensagem diz as quatro", async () => {
    const r = await definirAspetoOpcao("b6ffce4f-f630-4933-833a-008649757a33", "o", { superficie: "brilhante" as never });
    expect(base.chamadas).toHaveLength(0);
    expect(r).toMatchObject({ ok: false });
    expect(r.ok === false && r.erro).toMatch(/polida, acetinada, escovada ou mate/);
  });
});
