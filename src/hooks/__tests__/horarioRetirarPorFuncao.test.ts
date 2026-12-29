import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * A política de leitura de `pessoas_horario_planeado` só mostra linhas com `deleted_at IS NULL`, e a base recusa um UPDATE que deixe a
 * linha fora dessa vista. Retirar uma linha do horário tem de ir por `rpc_hr_planeado_retirar`.
 */
describe("retirar uma linha do horário", () => {
  it.each(["usePessoa.ts", "usePessoaAfectacoes.ts"])("%s usa a função e nunca um UPDATE a deleted_at", (ficheiro) => {
    const fonte = readFileSync(resolve(__dirname, "..", ficheiro), "utf8");
    expect(fonte).toContain('hrRpc("rpc_hr_planeado_retirar"');
    const escritas = fonte.match(/hrFrom\("pessoas_horario_planeado"\)\s*\.update\(\{[^}]*\}/g) ?? [];
    expect(escritas.length).toBeGreaterThan(0);
    expect(escritas.filter((e) => e.includes("deleted_at"))).toEqual([]);
  });
});
