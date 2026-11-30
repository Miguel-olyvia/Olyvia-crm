/**
 * @vitest-environment node
 */
// 30/11: a migration 20270131250000 (um equipamento novo no catálogo cria o seu ativo de serviço) lida como TEXTO, antes de qualquer push.
// Confere: CRLF, cabeçalho, uma só transação, o gatilho só no INSERT de cat_equipamentos, o ativo pelo caminho do ecrã
// (ativos_criar_interno, grupo serviço, comprado, data de hoje, vida em meses gravada como «manual»), os casos em que não cria (com NOTICE),
// a função do gatilho sem execução direta, e as guardas. Erros de tipo do SQL só se apanham a correr (o push é atómico).
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// O nome não leva «ativo»: os testes das migrations de Ativos fecham a lista dos ficheiros que o têm.
const nome = "20270131250000_cat_equipamento_novo_trigger.sql";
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

  it("o cabeçalho diz que é só da base de RH e o que o ativo leva", () => {
    expect(bruto).toMatch(/Só base de RH/);
    expect(bruto).toMatch(/data de compra = hoje/);
    expect(bruto).toMatch(/Só no INSERT/);
  });

  it("é uma só transação e o gatilho corre só depois de inserir em cat_equipamentos, linha a linha", () => {
    expect(sql.match(/\bBEGIN;/g)).toHaveLength(1);
    expect(sql.match(/\bCOMMIT;/g)).toHaveLength(1);
    expect(sql).toContain("CREATE TRIGGER trg_cat_equipamento_novo_cria_ativo AFTER INSERT ON public.cat_equipamentos FOR EACH ROW");
    expect(sql).not.toMatch(/AFTER (INSERT OR )?UPDATE|BEFORE/);
  });

  it("o ativo nasce pelo caminho do ecrã: serviço, ligado ao equipamento, comprado, hoje, vida em meses «manual»", () => {
    expect(sql).toContain("PERFORM public.ativos_criar_interno(");
    expect(sql).toContain("'servico', left(btrim(regexp_replace(NEW.nome, '[[:cntrl:]]', ' ', 'g')), 120), NULL, NEW.id");
    expect(sql).toContain("public.ativos_hoje()");
    expect(sql).toContain("least(600, greatest(1, round(NEW.vida_anos * 12)))");
    expect(sql).toContain("CASE WHEN v_vida IS NULL THEN NULL ELSE 'manual' END, NULL, 'comprado'");
    expect(sql).toContain("least(round(coalesce(NEW.residual, 0), 2), round(NEW.compra, 2))");
  });

  it("não cria ativo (e diz porquê) se o equipamento nasce apagado, sem valor, ou sem utilizador autenticado", () => {
    for (const codigo of ["CEA01", "CEA02", "CEA03"]) expect(sql).toMatch(new RegExp(`RAISE NOTICE '${codigo}`));
  });

  it("a função do gatilho é SECURITY DEFINER com search_path vazio e não se chama diretamente", () => {
    expect(sql).toMatch(/cat_equipamento_novo_cria_ativo\(\) RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''/);
    expect(sql).toContain("REVOKE EXECUTE ON FUNCTION public.cat_equipamento_novo_cria_ativo() FROM PUBLIC, anon, authenticated");
    expect(sql).not.toMatch(/\bGRANT\b/);
    for (const codigo of ["CEA04", "CEA05", "CEA06"]) expect(sql).toContain(codigo);
  });

  it("nenhuma mensagem de RAISE usa %", () => {
    for (const r of sql.match(/RAISE (EXCEPTION|NOTICE) '[^']*'/g) ?? []) expect(r).not.toContain("%");
  });
});
