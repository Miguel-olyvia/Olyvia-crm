/**
 * @vitest-environment node
 */
// 1/12: a migration 20270133200000 (o termo de responsabilidade ligado à entrega) lida como TEXTO, antes de qualquer push. Confere: CRLF por bytes 0x0D, uma só transação, o carimbo
// depois do último aplicado no remoto, a coluna nova e a FK composta (pessoa e organização), a UNIQUE de que a FK precisa, a coluna coberta pelas concessões por coluna, a emissão do
// termo a gravar a ligação, «Os meus equipamentos» a usar a ligação com o título só como recurso, o preenchimento dos termos antigos SÓ onde a correspondência é única (e o desligar e
// religar dos triggers de imutabilidade), e a conferência final. Erros de tipo do SQL só se apanham a correr (o push é atómico): aqui só se confere o texto.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// O nome não leva «ativo»: os testes das migrations de Ativos fecham a lista dos ficheiros que o têm.
const nome = "20270133200000_patrimonio_termo_da_entrega.sql";
const pasta = resolve(process.cwd(), "supabase/migrations");
const caminho = resolve(pasta, nome);
const bytes = existsSync(caminho) ? readFileSync(caminho) : Buffer.alloc(0);
const bruto = bytes.toString("utf8");
// Sem comentários, mas com as linhas e os espaços como estão.
const semComentarios = bruto.split(/\r?\n/).map((l) => l.replace(/--.*$/, "")).join("\n");
// Sem comentários e com os espaços colapsados (para as frases de SQL).
const sql = semComentarios.replace(/\s+/g, " ");

/** Um bloco DO (do `DO $x$` ao seu fecho). */
const blocoDo = (etiqueta: string): string => {
  const i = semComentarios.indexOf(`DO $${etiqueta}$`);
  if (i < 0) return "";
  const f = semComentarios.indexOf(`$${etiqueta}$;`, i + 10);
  return f < 0 ? "" : semComentarios.slice(i, f + etiqueta.length + 3);
};
const colapsar = (t: string): string => t.replace(/\s+/g, " ");

describe(`migration ${nome}`, () => {
  it("existe, tem o carimbo certo (um só ficheiro, depois da última aplicada no remoto) e o nome não leva «ativo»", () => {
    expect(bytes.length).toBeGreaterThan(0);
    expect(nome).not.toMatch(/ativo/);
    expect(readdirSync(pasta).filter((f) => f.startsWith("20270133200000_"))).toEqual([nome]);
    // A última aplicada no remoto é a 20270133100000 (lida em schema_migrations a 1/12).
    expect(nome.slice(0, 14) > "20270133100000").toBe(true);
  });

  it("usa CRLF em todas as linhas (contado por bytes 0x0D)", () => {
    let lf = 0;
    let cr = 0;
    for (const b of bytes) {
      if (b === 0x0a) lf++;
      if (b === 0x0d) cr++;
    }
    expect(lf).toBeGreaterThan(150);
    expect(cr).toBe(lf);
  });

  it("o cabeçalho diz que é só da base de RH, diz como se reverte, e não toca no supervisor de obra nem no SMS", () => {
    expect(bruto).toMatch(/Só base de RH/);
    expect(bruto).toMatch(/COMO SE REVERTE/);
    expect(bruto).not.toContain("20270130500000");
    expect(bruto).not.toMatch(/supervisor_de_obra/);
    expect(bruto).not.toMatch(/_shared/);
  });

  it("é uma só transação, com lock_timeout, sem tabelas novas nem apagar nada, e sem mexer em permissões, políticas ou vistas", () => {
    expect(sql.match(/\bBEGIN;/g)).toHaveLength(1);
    expect(sql.match(/\bCOMMIT;/g)).toHaveLength(1);
    expect(sql).toMatch(/SET LOCAL lock_timeout = '5s'/);
    for (const proibido of [
      /CREATE TABLE/, /CREATE SEQUENCE/, /DROP /, /DELETE FROM/, /TRUNCATE/, /CREATE POLICY/, /ALTER POLICY/, /ROW LEVEL SECURITY/, /CREATE (OR REPLACE )?VIEW/, /CREATE TRIGGER/,
      /EXPLAIN ANALYZE/i, /cron\./, /INSERT INTO/, /anew_(permissions|role_permissions)/, /ALTER TABLE public\.ativo\b/, /UPDATE public\.(ativo|pessoas_equipamentos)\b/,
    ]) {
      expect(sql).not.toMatch(proibido);
    }
    // Nada de GRANT a anon, a service_role ou a PUBLIC; nem a permissões de tabela inteira.
    expect(sql).not.toMatch(/GRANT [^;]* TO (PUBLIC|anon|service_role)/);
    expect(sql).not.toMatch(/GRANT (ALL|SELECT|INSERT|UPDATE|DELETE) ON TABLE/);
  });

  it("os RAISE EXCEPTION não usam % (a mensagem concatena-se), e as colunas do catálogo concatenam-se com ::text", () => {
    for (const r of sql.match(/RAISE EXCEPTION USING MESSAGE = [^;]*;/g) ?? []) expect(r).not.toMatch(/(?<!%)%/);
    expect(sql).not.toMatch(/\b(contype|relkind|typtype|prokind|provolatile|tgenabled|confdeltype)\s*\|\|/);
    expect(sql).not.toMatch(/\|\|\s*(contype|relkind|typtype|prokind|provolatile|tgenabled|confdeltype)\b/);
    // Os avisos por organização trazem um % por cada valor.
    expect(sql).toContain("RAISE NOTICE 'TL: % | recibos em vigor %, ligados %, por ligar por serem ambiguos %, sem correspondencia (nao sao termos de um ativo) %', r.org, r.recibos, r.ligados, r.ambiguos, r.sem_correspondencia;");
  });

  it("nenhum código ATV novo (a migration não cria erros de produto)", () => {
    expect(sql).not.toMatch(/ATV\d{2}/);
  });
});

describe("guardas iniciais", () => {
  const g = colapsar(blocoDo("guardas"));

  it("a ligação ainda não existe (coluna, restrições e índices), as tabelas e as duas funções existem, uma só de cada", () => {
    expect(g).not.toBe("");
    expect(g).toContain("k.column_name::text = 'pessoa_equipamento_id'");
    for (const c of ["pessoas_documentos_entrega_fkey", "pessoas_documentos_entrega_so_recibo", "pessoas_equipamentos_id_pessoa_org_key"]) expect(g, c).toContain(`'${c}'`);
    expect(g).toContain("idx_pessoas_documentos_entrega");
    for (const t of ["pessoas_documentos", "pessoas_equipamentos", "ativo", "anew_organizations"]) expect(g, t).toContain(`'public.${t}'`);
    expect(g).toContain("to_regprocedure('public.rpc_ativos_termo_emitir(uuid, uuid, text, uuid)') IS NULL");
    expect(g).toContain("to_regprocedure('public.rpc_patrimonio_meus(uuid)') IS NULL");
    expect(g).toContain("v_n <> 2");
  });

  it("as âncoras da definição real aparecem UMA só vez e as funções ainda não falam da ligação", () => {
    expect(g).toContain("pg_get_functiondef('public.rpc_ativos_termo_emitir(uuid, uuid, text, uuid)'::regprocedure)");
    expect(g).toContain("pg_get_functiondef('public.rpc_patrimonio_meus(uuid)'::regprocedure)");
    // Três âncoras, cada uma contada pelo comprimento antes e depois de a retirar.
    expect(g.match(/\/ length\(v_anc\) <> 1/g)).toHaveLength(3);
    expect(g).toContain("$a$pessoa_id, organization_id, modelo_id,$a$");
    expect(g).toContain("$a$v_linha.pessoa_id, p_organization_id, v_modelo.id,$a$");
    expect(g).toContain("right(d.titulo, length(' · ' || coalesce(a.codigo, a.nome))) = ' · ' || coalesce(a.codigo, a.nome)");
    // O parâmetro p_pessoa_equipamento_id já existe na função: a guarda olha à coluna no INSERT, não ao nome solto.
    expect(g).toContain("position('modelo_id, pessoa_equipamento_id,' IN v_def) > 0");
    expect(g).toContain("position('d.pessoa_equipamento_id' IN v_def) > 0");
  });

  it("confere que a tabela só tem concessões por coluna para authenticated e que os triggers esperados existem e estão ativos (dez)", () => {
    expect(g).toContain("has_table_privilege('authenticated', 'public.pessoas_documentos', 'SELECT')");
    expect(g).toContain("t.tgenabled::text = 'O'");
    expect(g).toContain("v_n <> 10");
    expect(g).toContain("'trg_pessoas_documentos_assinado_imutavel'");
    expect(g).toContain("'trg_pessoas_documentos_updated_at'");
  });
});

describe("a coluna, a chave e a ligação", () => {
  it("pessoas_equipamentos ganha UNIQUE (id, pessoa_id, organization_id), o mesmo desenho de pessoas_vinculos", () => {
    expect(sql).toContain("ALTER TABLE public.pessoas_equipamentos ADD CONSTRAINT pessoas_equipamentos_id_pessoa_org_key UNIQUE (id, pessoa_id, organization_id);");
  });

  it("a coluna é uuid, nula, com FK composta pela pessoa e pela organização, sem ação ao apagar (um documento assinado é imutável)", () => {
    expect(sql).toContain("ALTER TABLE public.pessoas_documentos ADD COLUMN pessoa_equipamento_id uuid;");
    const fk = /ADD CONSTRAINT pessoas_documentos_entrega_fkey FOREIGN KEY \(pessoa_equipamento_id, pessoa_id, organization_id\) REFERENCES public\.pessoas_equipamentos \(id, pessoa_id, organization_id\);/.exec(sql);
    expect(fk).not.toBeNull();
    expect(sql).not.toMatch(/pessoas_documentos_entrega_fkey[^;]*ON (DELETE|UPDATE)/);
    expect(sql).not.toMatch(/pessoa_equipamento_id uuid (NOT NULL|REFERENCES|DEFAULT)/);
  });

  it("só um recibo se liga a uma entrega (CHECK), e há um índice parcial na coluna", () => {
    expect(sql).toContain("CHECK (pessoa_equipamento_id IS NULL OR tipo = 'recibo');");
    expect(sql).toContain("CREATE INDEX idx_pessoas_documentos_entrega ON public.pessoas_documentos (pessoa_equipamento_id) WHERE pessoa_equipamento_id IS NOT NULL;");
  });

  it("a coluna fica coberta pelas concessões por coluna: GRANT SELECT só dessa coluna, só a authenticated; e há comentário", () => {
    expect(sql).toContain("GRANT SELECT (pessoa_equipamento_id) ON TABLE public.pessoas_documentos TO authenticated;");
    expect(sql.match(/\bGRANT SELECT \(/g)).toHaveLength(1);
    expect(sql).toMatch(/COMMENT ON COLUMN public\.pessoas_documentos\.pessoa_equipamento_id IS '/);
    // Nada de REVOKE sobre a tabela (as concessões das outras colunas ficam como estão).
    expect(sql).not.toMatch(/REVOKE [^;]* ON TABLE/);
  });
});

describe("rpc_ativos_termo_emitir grava a ligação", () => {
  const b = colapsar(blocoDo("emitir"));

  it("troca só a lista de colunas e a de valores do INSERT, lidas da definição real, e executa o resultado", () => {
    expect(b).not.toBe("");
    expect(b).toContain("pg_get_functiondef('public.rpc_ativos_termo_emitir(uuid, uuid, text, uuid)'::regprocedure)");
    expect(b).toContain("replace(v_def, $a$pessoa_id, organization_id, modelo_id,$a$, $a$pessoa_id, organization_id, modelo_id, pessoa_equipamento_id,$a$)");
    expect(b).toContain("replace(v_novo, $a$v_linha.pessoa_id, p_organization_id, v_modelo.id,$a$, $a$v_linha.pessoa_id, p_organization_id, v_modelo.id, p_pessoa_equipamento_id,$a$)");
    expect(b).toContain("IF v_novo = v_def");
    expect(b).toContain("EXECUTE v_novo;");
    // Duas trocas só.
    expect(b.match(/replace\(/g)).toHaveLength(2);
  });

  it("repete o REVOKE e o GRANT: só authenticated", () => {
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.rpc_ativos_termo_emitir(uuid, uuid, text, uuid) FROM PUBLIC, anon, service_role;");
    expect(sql).toContain("GRANT EXECUTE ON FUNCTION public.rpc_ativos_termo_emitir(uuid, uuid, text, uuid) TO authenticated;");
  });
});

describe("rpc_patrimonio_meus usa a ligação direta", () => {
  const b = colapsar(blocoDo("meus"));

  it("troca só a linha do título: ligado a esta entrega, OU sem ligação e a bater pelo título (o título fica como recurso)", () => {
    expect(b).not.toBe("");
    expect(b).toContain("pg_get_functiondef('public.rpc_patrimonio_meus(uuid)'::regprocedure)");
    expect(b).toContain("'AND (d.pessoa_equipamento_id = pe.id OR (d.pessoa_equipamento_id IS NULL AND ' || v_core || ')))'");
    expect(b).toContain("right(d.titulo, length(' · ' || coalesce(a.codigo, a.nome))) = ' · ' || coalesce(a.codigo, a.nome)");
    expect(b).toContain("IF v_novo = v_def");
    expect(b).toContain("EXECUTE v_novo;");
    expect(b.match(/replace\(/g)).toHaveLength(1);
  });

  it("repete o REVOKE e o GRANT: só authenticated", () => {
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.rpc_patrimonio_meus(uuid) FROM PUBLIC, anon, service_role;");
    expect(sql).toContain("GRANT EXECUTE ON FUNCTION public.rpc_patrimonio_meus(uuid) TO authenticated;");
  });
});

describe("ligar os termos que já existem", () => {
  const b = colapsar(blocoDo("ligar"));

  it("usa a regra atual do título (recibo, em vigor, a aguardar assinatura ou assinado, depois da entrega) e SÓ liga onde a correspondência é única", () => {
    expect(b).not.toBe("");
    expect(b).toContain("d.tipo = 'recibo' AND d.deleted_at IS NULL AND d.estado IN ('a_aguardar_assinatura', 'assinado') AND d.pessoa_equipamento_id IS NULL");
    expect(b).toContain("d.emitido_em >= pe.created_at");
    expect(b).toContain("right(d.titulo, length(' · ' || coalesce(a.codigo, a.nome))) = ' · ' || coalesce(a.codigo, a.nome)");
    // Considera todas as entregas da pessoa com ativo (não só as atuais), para o ambíguo não se ligar à primeira que aparece.
    expect(b).toContain("pe.ativo_id IS NOT NULL");
    expect(b).not.toContain("pe.estado = 'atribuido'");
    // Único = exatamente uma entrega candidata.
    expect(b).toContain("GROUP BY c.doc HAVING count(*) = 1");
    expect(b).toContain("UPDATE public.pessoas_documentos d SET pessoa_equipamento_id = u.pe FROM unicos u WHERE d.id = u.doc;");
    // Só escreve a coluna nova.
    expect(b.match(/\bSET [a-z_]+ =/g)).toEqual(["SET pessoa_equipamento_id ="]);
    expect(b).toContain("GET DIAGNOSTICS v_n = ROW_COUNT");
  });

  it("desliga e volta a ligar, dentro do mesmo bloco, só os dois triggers que o preenchimento tem de contornar (imutabilidade do assinado e data de atualização)", () => {
    const desligar = b.match(/DISABLE TRIGGER [a-z_]+/g) ?? [];
    const ligar = b.match(/ENABLE TRIGGER [a-z_]+/g) ?? [];
    expect(desligar.map((x) => x.replace("DISABLE TRIGGER ", ""))).toEqual(["trg_pessoas_documentos_assinado_imutavel", "trg_pessoas_documentos_updated_at"]);
    expect(ligar.map((x) => x.replace("ENABLE TRIGGER ", ""))).toEqual(["trg_pessoas_documentos_assinado_imutavel", "trg_pessoas_documentos_updated_at"]);
    // Nunca DISABLE TRIGGER ALL, nem fora deste bloco, nem session_replication_role (que desligaria também as FK).
    expect(sql.match(/DISABLE TRIGGER/g)).toHaveLength(2);
    expect(sql.match(/ENABLE TRIGGER/g)).toHaveLength(2);
    expect(sql).not.toMatch(/TRIGGER ALL|TRIGGER USER|session_replication_role/i);
    // Desliga antes do UPDATE e volta a ligar depois.
    expect(b.indexOf("DISABLE TRIGGER")).toBeLessThan(b.indexOf("UPDATE public.pessoas_documentos"));
    expect(b.lastIndexOf("DISABLE TRIGGER")).toBeLessThan(b.indexOf("UPDATE public.pessoas_documentos"));
    expect(b.indexOf("UPDATE public.pessoas_documentos")).toBeLessThan(b.indexOf("ENABLE TRIGGER"));
  });

  it("o preenchimento corre depois das duas funções e antes da conferência", () => {
    expect(sql.indexOf("DO $ligar$")).toBeGreaterThan(sql.indexOf("DO $meus$"));
    expect(sql.indexOf("DO $ligar$")).toBeLessThan(sql.indexOf("DO $conferir$"));
  });
});

describe("conferir", () => {
  const c = colapsar(blocoDo("conferir"));

  it("prova a coluna, a UNIQUE, a FK (sem ação ao apagar), a CHECK e o índice", () => {
    expect(c).not.toBe("");
    expect(c).toContain("k.data_type::text = 'uuid' AND k.is_nullable::text = 'YES'");
    expect(c).toContain("k.confdeltype::text = 'a'");
    expect(c).toContain("position('(pessoa_equipamento_id, pessoa_id, organization_id)' IN v_def) = 0");
    expect(c).toContain("position('pessoas_equipamentos(id, pessoa_id, organization_id)' IN v_def) = 0");
    expect(c).toContain("'pessoas_documentos_entrega_so_recibo'");
    expect(c).toContain("'pessoas_equipamentos_id_pessoa_org_key'");
    expect(c).toContain("'idx_pessoas_documentos_entrega'");
  });

  it("prova as concessões por coluna (todas menos as três fechadas, e a nova coberta) e que os dez triggers voltaram", () => {
    expect(c).toContain("v_n <> v_cols - 3");
    for (const col of ["corpo_html", "assinatura_ip", "assinatura_user_agent"]) expect(c, col).toContain(`'${col}', 'SELECT'`);
    expect(c).toContain("has_column_privilege('authenticated', 'public.pessoas_documentos', 'pessoa_equipamento_id', 'SELECT')");
    expect(c).toContain("has_column_privilege('anon', 'public.pessoas_documentos', 'pessoa_equipamento_id', 'SELECT')");
    expect(c.match(/t\.tgenabled::text = 'O'/g)).toHaveLength(1);
    expect(c).toContain("os triggers ativos de pessoas_documentos sao");
    expect(c).toContain("(esperado 10)");
  });

  it("prova as duas funções (SECURITY DEFINER, search_path vazio, só authenticated, uma só de cada) e o que cada uma passou a fazer", () => {
    expect(c).toContain("p.prosecdef AND 'search_path=\"\"' = ANY (p.proconfig)");
    expect(c).toContain("has_function_privilege('authenticated', p.oid, 'EXECUTE')");
    expect(c).toContain("NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE')");
    expect(c).toContain("position('modelo_id, pessoa_equipamento_id,' IN v_def) = 0 OR position('v_modelo.id, p_pessoa_equipamento_id,' IN v_def) = 0");
    expect(c).toContain("position('d.pessoa_equipamento_id = pe.id' IN v_def) = 0");
    expect(c).toContain("position('right(d.titulo' IN v_def) = 0");
  });

  it("prova que o preenchimento seguiu a regra (único = ligado, ambíguo = por ligar) e diz, por organização, quantos ficaram ligados e quantos não", () => {
    expect(c).toContain("(n.c = 1 AND d.pessoa_equipamento_id IS DISTINCT FROM n.pe1) OR (n.c > 1 AND d.pessoa_equipamento_id IS NOT NULL)");
    expect(c).toContain("JOIN public.anew_organizations o ON o.id = e.organization_id");
    expect(c).toContain("count(*) FILTER (WHERE e.pessoa_equipamento_id IS NOT NULL) AS ligados");
    expect(c).toContain("count(*) FILTER (WHERE n.c > 1) AS ambiguos");
    expect(c).toContain("count(*) FILTER (WHERE n.c IS NULL) AS sem_correspondencia");
    expect(c).toContain("GROUP BY o.name");
  });

  it("corre a leitura como um utilizador real (só lê) e analisa a condição nova do termo mesmo sem dados (WHERE false)", () => {
    expect(c).toContain("v_resp := public.rpc_patrimonio_meus(v_org);");
    expect(c).toContain("set_config('request.jwt.claim.sub', v_uid::text, true)");
    expect(c).toContain("WHERE false) z;");
    expect(c).toContain("AND (d.pessoa_equipamento_id = pe.id OR (d.pessoa_equipamento_id IS NULL AND right(d.titulo");
    // A conferência não escreve dados.
    expect(c).not.toMatch(/\b(INSERT|UPDATE|DELETE)\b/);
  });

  it("acaba com a recarga do esquema do PostgREST e o COMMIT", () => {
    expect(sql).toMatch(/NOTIFY pgrst, 'reload schema'; COMMIT;/);
  });
});
