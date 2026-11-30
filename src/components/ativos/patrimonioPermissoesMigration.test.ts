/**
 * @vitest-environment node
 */
// 30/11, parte P1 do plano dos Ativos: a migration 20270132100000 (os custos escondidos na base e as permissões novas) lida como TEXTO,
// antes de qualquer push. Confere: CRLF por bytes 0x0D, uma só transação, só acrescenta, as 5 permissões novas (ativos.custos.view,
// ativos.licencas.view/edit, ativos.linhas.view/edit) com a concessão só aos dois papéis globais e a quem já tem ativos.view, as duas
// funções internas sem EXECUTE para ninguém, as substituições exactas em rpc_ativos_listar, rpc_ativo_ler, rpc_ativos_opcoes,
// rpc_ativo_criar e rpc_ativo_alterar (cada âncora com guarda de contagem igual a 1, uma âncora por função), e o conferir final.
// Erros de tipo do SQL só se apanham a correr (o push é atómico): aqui só se confere o texto.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// O nome não leva «ativo»: os testes das migrations de Ativos fecham a lista dos ficheiros que o têm.
const nome = "20270132100000_patrimonio_permissoes_custos.sql";
const pasta = resolve(process.cwd(), "supabase/migrations");
const caminho = resolve(pasta, nome);
const bytes = existsSync(caminho) ? readFileSync(caminho) : Buffer.alloc(0);
const bruto = bytes.toString("utf8");
// Sem comentários, mas com as linhas e os espaços como estão (as âncoras dependem dos espaços exactos).
const semComentarios = bruto.split(/\r?\n/).map((l) => l.replace(/--.*$/, "")).join("\n");
// Sem comentários e com os espaços colapsados (para as frases de SQL).
const sql = semComentarios.replace(/\s+/g, " ");

const PERMISSOES = ["ativos.custos.view", "ativos.licencas.view", "ativos.licencas.edit", "ativos.linhas.view", "ativos.linhas.edit"];
const CHAVES_DE_CUSTO = ["valor_compra", "valor_residual", "manutencao_ano", "renda_mensal"];

/** O bloco DO de uma função (do `DO $nome$` ao seu fecho), a partir do texto sem comentários. */
const blocoDo = (etiqueta: string): string => {
  const i = semComentarios.indexOf(`DO $${etiqueta}$`);
  if (i < 0) return "";
  const f = semComentarios.indexOf(`$${etiqueta}$;`, i + 10);
  return f < 0 ? "" : semComentarios.slice(i, f + etiqueta.length + 3);
};

/** Os pares âncora/substituição de um bloco: cada `$a$...$a$` aparece em pares (âncora, substituição). */
const pares = (bloco: string): string[] => [...bloco.matchAll(/\$a\$([\s\S]*?)\$a\$/g)].map((m) => m[1]);

describe(`migration ${nome}`, () => {
  it("existe, tem o carimbo certo (um só ficheiro, depois das requisições) e o nome não leva «ativo»", () => {
    expect(bytes.length).toBeGreaterThan(0);
    expect(nome).not.toMatch(/ativo/);
    const mesmoCarimbo = readdirSync(pasta).filter((f) => f.startsWith("20270132100000_"));
    expect(mesmoCarimbo).toEqual([nome]);
    // A última aplicada no remoto é a das requisições (20270132000000, lido em schema_migrations a 30/11).
    expect(nome.slice(0, 14) > "20270132000000").toBe(true);
  });

  it("usa CRLF em todas as linhas (contado por bytes 0x0D)", () => {
    let lf = 0;
    let cr = 0;
    for (const b of bytes) {
      if (b === 0x0a) lf++;
      if (b === 0x0d) cr++;
    }
    expect(lf).toBeGreaterThan(100);
    expect(cr).toBe(lf);
  });

  it("o cabeçalho diz que é só da base de RH, que entra junto com o ecrã e que não toca no supervisor de obra", () => {
    expect(bruto).toMatch(/Só base de RH/);
    expect(bruto).toMatch(/junto com o c[óo]digo|junto com o ecrã/);
    expect(bruto).not.toContain("20270130500000");
    expect(bruto).not.toMatch(/supervisor_de_obra/);
  });

  it("é uma só transação, com lock_timeout, e só acrescenta (sem DROP, DELETE, TRUNCATE nem tabelas novas)", () => {
    expect(sql.match(/\bBEGIN;/g)).toHaveLength(1);
    expect(sql.match(/\bCOMMIT;/g)).toHaveLength(1);
    expect(sql).toMatch(/SET LOCAL lock_timeout = '5s'/);
    for (const proibido of [/DROP TABLE/, /DROP COLUMN/, /DROP FUNCTION/, /DROP POLICY/, /DELETE FROM/, /\bTRUNCATE\b/, /CREATE TABLE/, /ALTER TABLE/]) {
      expect(sql).not.toMatch(proibido);
    }
  });

  it("nenhum GRANT: as funções novas ficam sem direitos e as RPC existentes mantêm os que têm (CREATE OR REPLACE não mexe nas ACL)", () => {
    expect(sql).not.toMatch(/\bGRANT\b/);
  });

  it("os RAISE EXCEPTION não usam % (a mensagem concatena-se), e nenhum depende de um % por escapar", () => {
    for (const r of sql.match(/RAISE EXCEPTION [^;]*;/g) ?? []) expect(r).not.toMatch(/(?<!%)%/);
  });

  it("as colunas do catálogo concatenam-se com ::text (as «char» e os nomes não se juntam a texto sem conversão)", () => {
    expect(sql).not.toMatch(/\b(contype|relkind|typtype|prokind|provolatile)\s*\|\|/);
    expect(sql).not.toMatch(/\|\|\s*(contype|relkind|typtype|prokind|provolatile)\b/);
  });

  describe("as 5 permissões novas", () => {
    it("entram em anew_permissions (categoria assets, display_order 782 a 786, escopo da organização), com ON CONFLICT DO NOTHING", () => {
      const insercao = /INSERT INTO public\.anew_permissions \(code, name, description, category, parent_code, display_order, is_dangerous, scope, supports_scope\) VALUES (.*?) ON CONFLICT \(code\) DO NOTHING;/.exec(sql)?.[1] ?? "";
      expect(insercao).not.toBe("");
      PERMISSOES.forEach((c, i) => {
        expect(insercao, c).toContain(`('${c}'`);
        expect(insercao, c).toContain(`'assets', NULL, ${782 + i}, `);
      });
      expect(insercao.match(/'organization', false\)/g)).toHaveLength(5);
      // Ver não é perigoso; escrever é, como o ativos.edit.
      expect(insercao).toMatch(/'ativos\.custos\.view'[^()]*?,\s*'assets', NULL, 782, false,/);
      expect(insercao).toMatch(/'ativos\.licencas\.edit'[^()]*?,\s*'assets', NULL, 784, true,/);
      expect(insercao).toMatch(/'ativos\.linhas\.edit'[^()]*?,\s*'assets', NULL, 786, true,/);
    });

    it("uma guarda inicial para se alguma das cinco ou um display_order de 782 a 786 já existir", () => {
      expect(sql).toMatch(/FROM public\.anew_permissions p WHERE p\.code IN \('ativos\.custos\.view', 'ativos\.licencas\.view', 'ativos\.licencas\.edit', 'ativos\.linhas\.view', 'ativos\.linhas\.edit'\) OR p\.display_order BETWEEN 782 AND 786/);
    });

    it("são concedidas aos papéis globais super_admin e system_admin (mesmo bloco ARRAY da 20270126900000), com a claim de service_role só LOCAL", () => {
      const b = blocoDo("conceder_globais");
      expect(b).not.toBe("");
      expect(b).toMatch(/ARRAY\['super_admin', 'system_admin'\]/);
      for (const c of PERMISSOES) expect(b, c).toContain(`'${c}'`);
      expect(b).toMatch(/r\.is_system = true AND r\.organization_id IS NULL AND r\.deleted_at IS NULL/);
      expect(b).toContain("set_config('request.jwt.claims', '{\"role\":\"service_role\"}', true)");
      expect(b).toMatch(/ON CONFLICT \(role_id, permission_code\) DO NOTHING/);
    });

    it("ativos.custos.view vai ainda a TODO o papel que já tem ativos.view (ninguém perde o que vê), e só essa", () => {
      const b = blocoDo("conceder_quem_ja_ve");
      expect(b).not.toBe("");
      expect(b).toMatch(/SELECT rp\.role_id, 'ativos\.custos\.view', NULL::uuid FROM public\.anew_role_permissions rp WHERE rp\.permission_code = 'ativos\.view'/);
      for (const c of PERMISSOES.slice(1)) expect(b, c).not.toContain(c);
      expect(b).toContain("set_config('request.jwt.claims', '{\"role\":\"service_role\"}', true)");
      expect(b).toMatch(/ON CONFLICT \(role_id, permission_code\) DO NOTHING/);
    });

    it("a descrição de ativos.view deixa de dizer que dá os valores, e a de ativos.custos.view diz que são os valores", () => {
      expect(sql).toMatch(/UPDATE public\.anew_permissions SET name = '[^']+', description = '([^']+)' WHERE code = 'ativos\.view'/);
      const nova = /UPDATE public\.anew_permissions SET name = '[^']+', description = '([^']+)' WHERE code = 'ativos\.view'/.exec(sql)?.[1] ?? "";
      expect(nova).not.toMatch(/valores de compra|valor actual|valor atual/);
      expect(nova).toContain("ativos.custos.view");
      const custos = /\('ativos\.custos\.view', 'Ativos: [^']+', '([^']+)'/.exec(sql)?.[1] ?? "";
      expect(custos).toMatch(/compra/);
      expect(custos).toMatch(/residua/);
      expect(custos).toMatch(/manuten/);
      expect(custos).toMatch(/rendas/);
    });
  });

  describe("as duas funções internas", () => {
    it("patrimonio_pode(p_org, p_perm) é STABLE, search_path vazio e junta o coalesce(has_anew_permission_in_org(auth.uid(), ...), false)", () => {
      expect(sql).toMatch(/CREATE FUNCTION public\.patrimonio_pode\(p_org uuid, p_perm text\) RETURNS boolean LANGUAGE sql STABLE SET search_path = ''/);
      expect(sql).toContain("SELECT coalesce(public.has_anew_permission_in_org(auth.uid(), p_perm, p_org), false)");
    });

    it("ativos_json_visivel(r, p_custos) devolve ativos_json(r) e, sem custos (ou com NULL), tira exactamente as quatro chaves de valor", () => {
      expect(sql).toMatch(/CREATE FUNCTION public\.ativos_json_visivel\(r public\.ativo, p_custos boolean\) RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''/);
      expect(sql).toContain("CASE WHEN coalesce(p_custos, false) THEN public.ativos_json(r)");
      const tira = /public\.ativos_json\(r\) - ARRAY\[([^\]]*)\]::text\[\]/.exec(sql)?.[1] ?? "";
      expect([...tira.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]).sort()).toEqual([...CHAVES_DE_CUSTO].sort());
    });

    it("as duas ficam sem EXECUTE para ninguém: REVOKE explícito (as permissões por omissão do Supabase dão-lho), nunca GRANT", () => {
      expect(sql).toContain("REVOKE ALL ON FUNCTION public.patrimonio_pode(uuid, text) FROM PUBLIC, anon, authenticated, service_role");
      expect(sql).toContain("REVOKE ALL ON FUNCTION public.ativos_json_visivel(public.ativo, boolean) FROM PUBLIC, anon, authenticated, service_role");
    });

    it("uma guarda inicial: se alguma já existir, ou se ativos_json deixou de ter as quatro chaves, ou se maquina_json tem uma, a migration pára", () => {
      expect(sql).toMatch(/p\.proname::text IN \('patrimonio_pode', 'ativos_json_visivel'\)/);
      for (const c of CHAVES_DE_CUSTO) expect(sql).toContain(`'${c}'`);
      expect(sql).toMatch(/maquina_json/);
    });
  });

  describe("as substituições nas RPC de leitura e de escrita", () => {
    it("todas usam pg_get_functiondef do corpo real, contam a âncora e param se a contagem não é 1", () => {
      for (const assinatura of ["rpc_ativos_listar(uuid,boolean)", "rpc_ativo_ler(uuid,uuid)", "rpc_ativos_opcoes(uuid)", "rpc_ativo_criar", "rpc_ativo_alterar"]) {
        expect(sql, assinatura).toContain(assinatura);
      }
      expect(sql.match(/pg_get_functiondef\(/g)?.length).toBeGreaterThanOrEqual(5);
      expect(sql).toMatch(/<> 1 THEN RAISE EXCEPTION/);
      expect(sql).toMatch(/EXECUTE v_def/);
    });

    it("rpc_ativos_listar: uma âncora por pedido (a do DECLARE com os 6 espaços e a atribuição com um espaço só)", () => {
      const p = pares(blocoDo("subs_listar"));
      // Quatro substituições: declaração, atribuição, ativos_json e o fim do objecto; cada uma com âncora e substituto.
      expect(p).toHaveLength(8);
      expect(p[0]).toBe("v_inv      boolean;");
      expect(p[1]).toContain("v_inv      boolean;");
      expect(p[1]).toContain("v_custos   boolean;");
      expect(p[2]).toBe("v_inv := coalesce(public.has_anew_permission_in_org(auth.uid(), 'inventory.view', p_organization_id), false);");
      expect(p[3]).toContain("v_custos := public.patrimonio_pode(p_organization_id, 'ativos.custos.view');");
      expect(p[4]).toBe("public.ativos_json(s.r)");
      expect(p[5]).toBe("public.ativos_json_visivel(s.r, v_custos)");
      expect(p[6]).toBe("'truncado', v_trunc);");
      expect(p[7]).toBe("'truncado', v_trunc, 'pode_ver_custos', v_custos);");
    });

    it("rpc_ativo_ler: a âncora do DECLARE tem 5 espaços e a da atribuição dois antes do := (diferente da listar)", () => {
      const p = pares(blocoDo("subs_ler"));
      expect(p).toHaveLength(6);
      expect(p[0]).toBe("v_inv     boolean;");
      expect(p[1]).toContain("v_custos  boolean;");
      expect(p[2]).toBe("v_inv  := coalesce(public.has_anew_permission_in_org(auth.uid(), 'inventory.view', p_organization_id), false);");
      expect(p[3]).toContain("v_custos := public.patrimonio_pode(p_organization_id, 'ativos.custos.view');");
      expect(p[4]).toBe("RETURN public.ativos_json(v_a) ||");
      expect(p[5]).toBe("RETURN public.ativos_json_visivel(v_a, v_custos) || jsonb_build_object('pode_ver_custos', v_custos) ||");
    });

    it("rpc_ativos_opcoes: 'compra' e 'residual' do catálogo só saem com ativos.custos.view (obrigatório, não condicional)", () => {
      const p = pares(blocoDo("subs_opcoes"));
      expect(p.length).toBeGreaterThanOrEqual(8);
      const todas = p.join("\n");
      expect(todas).toContain("CASE WHEN v_custos THEN jsonb_build_object('compra', y.compra, 'residual', y.residual) ELSE '{}'::jsonb END");
      expect(todas).toContain("v_custos := public.patrimonio_pode(p_organization_id, 'ativos.custos.view');");
      expect(todas).toContain("'pode_ver_custos', v_custos");
    });

    it("rpc_ativo_criar e rpc_ativo_alterar exigem ativos.custos.view logo a seguir a ativos.edit (antes de qualquer RETURN, também o RETURN cedo do alterar)", () => {
      for (const [etiqueta, fn] of [["subs_criar", "rpc_ativo_criar"], ["subs_alterar", "rpc_ativo_alterar"]] as const) {
        const b = blocoDo(etiqueta);
        expect(b, fn).not.toBe("");
        const p = pares(b);
        expect(p, fn).toHaveLength(2);
        expect(p[0], fn).toBe("v_actor := public.ativos_exigir(p_organization_id, 'ativos.edit');");
        expect(p[1], fn).toContain("PERFORM public.ativos_exigir(p_organization_id, 'ativos.custos.view');");
      }
      // O conferir confirma, no corpo real, que a chamada aparece uma vez e antes do primeiro RETURN.
      expect(sql).toMatch(/position\('RETURN' IN [^)]*\)/);
    });

    it("nenhuma substituição pede a ninguém uma permissão nova nas RPC de desativar, reativar, ligar ou termos", () => {
      for (const f of ["rpc_ativo_desativar", "rpc_ativo_reativar", "rpc_ativos_termo_emitir", "rpc_ativos_por_devolver"]) expect(sql, f).not.toContain(f);
    });
  });

  describe("o conferir final", () => {
    it("confere as 5 permissões, as concessões, as descrições e que ninguém mais tem as quatro que não são de custos", () => {
      expect(sql).toMatch(/DO \$conferir\$/);
      for (const c of PERMISSOES) expect(sql, c).toContain(`'${c}'`);
      // Os quatro códigos que não são de custos só existem nos dois papéis globais: 4 códigos x 2 papéis = 8 linhas.
      expect(sql).toMatch(/<> 8 THEN/);
      // Cada papel que tem ativos.view tem ativos.custos.view.
      expect(sql).toMatch(/v\.permission_code = 'ativos\.view' AND NOT EXISTS \(SELECT 1 FROM public\.anew_role_permissions c WHERE c\.role_id = v\.role_id AND c\.permission_code = 'ativos\.custos\.view'\)/);
    });

    it("confere que as duas funções novas não se chamam de fora (anon, authenticated e service_role) e que as RPC não ficaram abertas a anon nem a service_role", () => {
      expect(sql).toMatch(/has_function_privilege\(v_papel, v_oid, 'EXECUTE'\)/);
      for (const papel of ["anon", "authenticated", "service_role"]) expect(sql).toContain(`'${papel}'`);
      for (const rpc of ["rpc_ativos_listar", "rpc_ativo_ler", "rpc_ativos_opcoes", "rpc_ativo_criar", "rpc_ativo_alterar"]) expect(sql, rpc).toContain(rpc);
      expect(sql).toMatch(/p\.prosecdef/);
      expect(sql).toContain("'search_path=\"\"' = ANY (p.proconfig)");
    });

    it("confere o comportamento de ativos_json_visivel numa linha construída (sem custos: nenhuma das quatro chaves; com custos: as quatro)", () => {
      expect(sql).toContain("jsonb_populate_record(NULL::public.ativo");
      expect(sql).toMatch(/ativos_json_visivel\(v_reg, false\)/);
      expect(sql).toMatch(/ativos_json_visivel\(v_reg, true\)/);
      expect(sql).toMatch(/ativos_json_visivel\(v_reg, NULL\)/);
    });

    it("confere que as leituras só chamam ativos_json_visivel (nenhum ativos_json cru), que a opções esconde o catálogo, e que maquina_json não traz custos", () => {
      expect(sql).toMatch(/ativos_json_visivel/);
      expect(sql).toMatch(/position\('public\.ativos_json\(' IN/);
      expect(sql).toMatch(/CASE WHEN v_custos THEN jsonb_build_object\(''compra''|CASE WHEN v_custos THEN jsonb_build_object\('compra'/);
      expect(sql).toMatch(/maquina_json/);
    });
  });
});
