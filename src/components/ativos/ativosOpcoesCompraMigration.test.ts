/**
 * @vitest-environment node
 */
// 30/11: a migration 20270130430000 (rpc_ativos_opcoes devolve a compra e o residual do catálogo) lida como TEXTO, antes de qualquer push.
// Confere o que se pode conferir sem a correr: CRLF, cabeçalho (só RH, aditiva), nenhuma mudança de assinatura nem de direitos (sem DROP,
// GRANT ou REVOKE), os dois trechos exatos que se substituem e as guardas. Erros de tipo do SQL só se apanham a correr (o push é atómico).
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// O nome não leva «ativos_»: os testes das migrations de Ativos fecham a lista dos ficheiros que o têm.
const nome = "20270130430000_opcoes_equipamento_compra_residual.sql";
const caminho = resolve(process.cwd(), "supabase/migrations", nome);
const bytes = existsSync(caminho) ? readFileSync(caminho) : Buffer.alloc(0);
const bruto = bytes.toString("utf8");
const sql = bruto.split(/\r?\n/).map((l) => l.replace(/--.*$/, "")).join("\n").replace(/\s+/g, " ");

describe(`migration ${nome}`, () => {
  it("existe e usa CRLF em todas as linhas (contado por bytes 0x0D)", () => {
    expect(bytes.length).toBeGreaterThan(0);
    let lf = 0;
    let cr = 0;
    for (const b of bytes) {
      if (b === 0x0a) lf++;
      if (b === 0x0d) cr++;
    }
    expect(cr).toBe(lf);
  });

  it("o cabeçalho diz que é só da base de RH e aditiva, e onde o ecrã a usa", () => {
    expect(bruto).toMatch(/Só base de RH/);
    expect(bruto).toMatch(/Aditiva/);
    expect(bruto).toContain("AtivoSheet.tsx");
  });

  it("é uma só transação e não mexe na assinatura nem nos direitos (sem DROP, GRANT, REVOKE nem ALTER)", () => {
    expect(sql.match(/\bBEGIN;/g)).toHaveLength(1);
    expect(sql.match(/\bCOMMIT;/g)).toHaveLength(1);
    for (const proibido of [/\bDROP\b/, /\bGRANT\b/, /\bREVOKE\b/, /\bALTER\b/]) expect(sql).not.toMatch(proibido);
  });

  it("substitui só os dois trechos exatos da definição real, e pára se um não estiver lá uma só vez", () => {
    expect(sql).toContain("pg_get_functiondef(v_oid)");
    expect(sql).toContain("e.uso_ano_horas, e.ativo");
    expect(sql).toContain("e.uso_ano_horas, e.ativo, e.compra, e.residual");
    expect(sql).toContain("''ativo'', y.ativo, ''compra'', y.compra, ''residual'', y.residual)");
    expect(sql).toMatch(/v_n1 <> 1 OR v_n2 <> 1 THEN RAISE EXCEPTION 'AOC04/);
    expect(sql).toContain("EXECUTE v_novo");
  });

  it("repetida não faz nada (já devolve a compra) e confere no fim as chaves, a guarda e os atributos", () => {
    expect(sql).toMatch(/position\('y\.compra' IN v_def\) > 0 THEN RAISE NOTICE 'AOC03/);
    for (const codigo of ["AOC05", "AOC06", "AOC07", "AOC08"]) expect(sql).toContain(codigo);
    expect(sql).toContain("ativos_exigir");
    expect(sql).toContain("prosecdef");
  });

  it("não usa % numa mensagem de RAISE além dos marcadores dos argumentos", () => {
    const raises = sql.match(/RAISE EXCEPTION '[^']*'/g) ?? [];
    for (const r of raises) expect((r.match(/%/g) ?? []).length).toBe(r.includes("AOC04") ? 2 : 0);
  });
});
