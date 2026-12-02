// 2/12 (Rúben: «mais fácil e intuitiva»): o que há para arrumar no plano, numa frase com um botão
import { describe, expect, it, vi } from "vitest";
import { sugestoesDoPlano } from "./SugestoesPlano";
import type { Plano, Tarefa } from "../motor";

const t = (nome: string, x: Partial<Tarefa> = {}): Tarefa => ({ nome, sk: "Eletricista", svcs: [nome], dia: 0, dur: 1, h: 8, tec: "pb", fase: 2, mats: [], ...x } as Tarefa);

describe("sugestões do plano", () => {
  it("a preparação antes da demolição e os serviços por divisão, cada um com o seu botão", () => {
    const p = { estado: "aprovado", dia: 0, tasks: [
      t("Demolição e remoção", { sk: "Pedreiro", fase: 1, h: 20, dur: 3 }),
      t("MO Modelo Remodelação Completa - Casa de banho comum · eletricidade", { dia: 4 }),
      t("MO Modelo Remodelação Completa - Cozinha · eletricidade", { dia: 5 }),
    ] } as unknown as Plano;
    const juntar = vi.fn(), preparar = vi.fn();
    const S = sugestoesDoPlano(p, { juntar, preparar });
    expect(S.map((s) => s.botao)).toEqual(["Juntar a preparação", "Juntar"]);
    expect(S[1].texto).toBe("2 linhas são o mesmo trabalho em divisões diferentes. Ficam em 1 tarefa: Eletricidade.");
    S[0].fazer(); S[1].fazer();
    expect(preparar).toHaveBeenCalledWith(0);
    expect(juntar).toHaveBeenCalled();
    // quem não pode mexer no plano não vê sugestões
    expect(sugestoesDoPlano(p, {})).toEqual([]);
  });
});
