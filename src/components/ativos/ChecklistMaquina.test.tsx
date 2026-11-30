// A checklist fixa de 5 itens (OK ou NC): um grupo de opções por item, navegável por teclado, com legenda, sem resposta por omissão e com
// «Marcar todos como OK». O erro liga-se ao conjunto por aria-describedby.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { LanguageProvider } from "@/contexts/LanguageContext";
import { ChecklistMaquina } from "./ChecklistMaquina";
import { ITENS_CHECKLIST, type RespostasChecklist } from "./lib/requisicao";

const aoMudar = vi.fn();

function Estado({ inicial = {}, erro = null }: { inicial?: RespostasChecklist; erro?: string | null }) {
  const [v, setV] = useState<RespostasChecklist>(inicial);
  return <ChecklistMaquina id="chk" legenda="Checklist de saída" valor={v} onChange={(n) => { aoMudar(n); setV(n); }} erro={erro} />;
}
const ver = (p: Parameters<typeof Estado>[0] = {}) => render(<LanguageProvider><Estado {...p} /></LanguageProvider>);

beforeEach(() => { window.localStorage.setItem("language", "pt"); aoMudar.mockReset(); });
afterEach(cleanup);

describe("ChecklistMaquina", () => {
  it("é um fieldset com a legenda e um grupo de opções por item, com OK e NC, sem nada marcado", () => {
    ver();
    expect(screen.getByRole("group", { name: "Checklist de saída" })).toBeInTheDocument();
    expect(screen.getAllByRole("radiogroup")).toHaveLength(ITENS_CHECKLIST.length);
    for (const nome of ["Limpa", "Funciona", "Sem danos visíveis", "Acessórios completos", "Mangueiras e cabos"]) {
      const grupo = screen.getByRole("radiogroup", { name: nome });
      expect(within(grupo).getByRole("radio", { name: "OK" })).not.toBeChecked();
      expect(within(grupo).getByRole("radio", { name: "NC" })).not.toBeChecked();
    }
  });

  it("cada item tem o seu nome de grupo de opções (escolher um não muda os outros) e as opções são rádios nativos", () => {
    ver();
    const limpa = within(screen.getByRole("radiogroup", { name: "Limpa" }));
    const funciona = within(screen.getByRole("radiogroup", { name: "Funciona" }));
    fireEvent.click(limpa.getByRole("radio", { name: "NC" }));
    fireEvent.click(funciona.getByRole("radio", { name: "OK" }));
    expect(limpa.getByRole("radio", { name: "NC" })).toBeChecked();
    expect(funciona.getByRole("radio", { name: "OK" })).toBeChecked();
    expect(aoMudar).toHaveBeenLastCalledWith({ limpa: "nc", funciona: "ok" });
    const nomes = new Set(screen.getAllByRole("radio").map((r) => (r as HTMLInputElement).name));
    expect(nomes.size).toBe(ITENS_CHECKLIST.length);
  });

  it("«Marcar todos como OK» responde a tudo", () => {
    ver({ inicial: { limpa: "nc" } });
    fireEvent.click(screen.getByRole("button", { name: "Marcar todos como OK" }));
    expect(aoMudar).toHaveBeenLastCalledWith(Object.fromEntries(ITENS_CHECKLIST.map((i) => [i, "ok"])));
    expect(screen.getAllByRole("radio", { name: "OK" }).every((r) => (r as HTMLInputElement).checked)).toBe(true);
  });

  it("o erro aparece e liga-se ao conjunto", () => {
    ver({ erro: "Responda a todos os itens." });
    const erro = screen.getByText("Responda a todos os itens.");
    expect(screen.getByRole("group", { name: "Checklist de saída" })).toHaveAttribute("aria-describedby", erro.id);
  });
});
