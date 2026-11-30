/**
 * @vitest-environment node
 */
// 30/11, parte P5 do plano dos Ativos: a migration 20270132700000 (linhas de comunicações) lida como TEXTO, antes de qualquer push. Confere: CRLF por bytes
// 0x0D, uma só transação, as duas tabelas (RLS FORCE sem políticas e sem grants, nenhuma coluna de PIN, PUK ou código, o número guardado em E.164 com CHECK e
// unicidade parcial), o REVOKE explícito em tudo o que nasce (o pg_default_acl dá ALL a anon, authenticated e service_role), as oito RPC (ATV74 a ATV78, o trinco
// de hr_equipamentos nas que abrem uma linha a uma pessoa), a leitura extra do detalhe do telemóvel (as linhas só com p_lin e a mensalidade só com p_custos) e as
// três substituições exactas (cada âncora uma só vez). Erros de tipo do SQL só se apanham a correr (o push é atómico): aqui só se confere o texto.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// O nome não leva «ativo»: os testes das migrations de Ativos fecham a lista dos ficheiros que o têm.
const nome = "20270132700000_patrimonio_linhas.sql";
const pasta = resolve(process.cwd(), "supabase/migrations");
const caminho = resolve(pasta, nome);
const bytes = existsSync(caminho) ? readFileSync(caminho) : Buffer.alloc(0);
const bruto = bytes.toString("utf8");
// Sem comentários, mas com as linhas e os espaços como estão (as âncoras dependem dos espaços exactos).
const semComentarios = bruto.split(/\r?\n/).map((l) => l.replace(/--.*$/, "")).join("\n");
// Sem comentários e com os espaços colapsados (para as frases de SQL).
const sql = semComentarios.replace(/\s+/g, " ");

const TABELAS = ["linha_comunicacao", "linha_atribuicao"] as const;
const INTERNAS = [
  "patrimonio_linha_normalizar(text)",
  "patrimonio_linha_json(public.linha_comunicacao, boolean, boolean, boolean, boolean)",
  "patrimonio_linha_guarda()",
  "patrimonio_linha_aparelho_validar(uuid, uuid)",
  "patrimonio_evento_linha(uuid, uuid, text, uuid, text[])",
];
const RPC_NOVAS = [
  "rpc_linhas_listar(uuid, boolean)",
  "rpc_linhas_opcoes(uuid)",
  "rpc_linha_ler(uuid, uuid)",
  "rpc_linha_gravar(uuid, uuid, jsonb)",
  "rpc_linha_cancelar(uuid, uuid, date)",
  "rpc_linha_atribuir(uuid, uuid, uuid, date)",
  "rpc_linha_devolver(uuid, uuid, date, text, uuid)",
  "rpc_linha_aparelho_definir(uuid, uuid, uuid)",
];

/** O bloco DO de uma função (do `DO $nome$` ao seu fecho), a partir do texto sem comentários. */
const blocoDo = (etiqueta: string): string => {
  const i = semComentarios.indexOf(`DO $${etiqueta}$`);
  if (i < 0) return "";
  const f = semComentarios.indexOf(`$${etiqueta}$;`, i + 10);
  return f < 0 ? "" : semComentarios.slice(i, f + etiqueta.length + 3);
};

/** Os pares âncora/substituição de um bloco: cada `$a$...$a$` aparece em pares (âncora, substituição). */
const pares = (bloco: string): string[] => [...bloco.matchAll(/\$a\$([\s\S]*?)\$a\$/g)].map((m) => m[1]);

/** O CREATE FUNCTION completo (cabeçalho e corpo entre `$$`) de uma função, a partir do texto sem comentários. */
const corpo = (fn: string): string => {
  const i = semComentarios.indexOf(`CREATE FUNCTION public.${fn}(`);
  if (i < 0) return "";
  const ini = semComentarios.indexOf("$$", i);
  const fim = semComentarios.indexOf("$$;", ini + 2);
  return fim < 0 ? "" : semComentarios.slice(i, fim + 3);
};

/** A definição de uma tabela (do `CREATE TABLE` ao `);`). */
const tabela = (t: string): string => {
  const i = semComentarios.indexOf(`CREATE TABLE public.${t} (`);
  if (i < 0) return "";
  const f = semComentarios.indexOf("\n);", i);
  return f < 0 ? "" : semComentarios.slice(i, f + 3);
};

const ocorrencias = (texto: string, parte: string): number => (parte === "" ? 0 : texto.split(parte).length - 1);
const colapsar = (t: string): string => t.replace(/\s+/g, " ");

describe(`migration ${nome}`, () => {
  it("existe, tem o carimbo certo (um só ficheiro, depois da última aplicada no remoto) e o nome não leva «ativo»", () => {
    expect(bytes.length).toBeGreaterThan(0);
    expect(nome).not.toMatch(/ativo/);
    expect(readdirSync(pasta).filter((f) => f.startsWith("20270132700000_"))).toEqual([nome]);
    // A última aplicada no remoto é a 20270132650000 (lido em schema_migrations a 30/11).
    expect(nome.slice(0, 14) > "20270132650000").toBe(true);
  });

  it("usa CRLF em todas as linhas (contado por bytes 0x0D)", () => {
    let lf = 0;
    let cr = 0;
    for (const b of bytes) {
      if (b === 0x0a) lf++;
      if (b === 0x0d) cr++;
    }
    expect(lf).toBeGreaterThan(500);
    expect(cr).toBe(lf);
  });

  it("o cabeçalho diz que é só da base de RH, que entra junto com o código, e não toca no supervisor de obra, no SMS nem nas permissões", () => {
    expect(bruto).toMatch(/Só base de RH/);
    expect(bruto).toMatch(/junto com o c[óo]digo/i);
    expect(bruto).not.toContain("20270130500000");
    expect(bruto).not.toMatch(/supervisor_de_obra/);
    expect(bruto).not.toMatch(/_shared/);
    // As permissões ativos.linhas.* já existem e são só do Super Admin: esta migration não cria nem dá permissões.
    expect(sql).not.toMatch(/INSERT INTO public\.anew_(permissions|role_permissions)/);
  });

  it("é uma só transação, com lock_timeout, sem apagar nem refazer nada que exista (o único DROP CONSTRAINT é o das duas CHECK de patrimonio_eventos que se alargam)", () => {
    expect(sql.match(/\bBEGIN;/g)).toHaveLength(1);
    expect(sql.match(/\bCOMMIT;/g)).toHaveLength(1);
    expect(sql).toMatch(/SET LOCAL lock_timeout = '5s'/);
    for (const proibido of [/DROP TABLE/, /DROP COLUMN/, /DROP POLICY/, /DROP FUNCTION/, /CREATE POLICY/, /ALTER TABLE public\.ativo\b/, /GRANT [A-Z, ]+ ON TABLE/, /DELETE FROM/, /TRUNCATE TABLE/]) {
      expect(sql).not.toMatch(proibido);
    }
    expect(ocorrencias(sql, "DROP CONSTRAINT")).toBe(2);
    expect(sql).toContain("ALTER TABLE public.patrimonio_eventos DROP CONSTRAINT patrimonio_eventos_tipo");
    expect(sql).toContain("DROP CONSTRAINT patrimonio_eventos_campos");
    // Nada de GRANT a anon, nem a service_role, nem a PUBLIC.
    expect(sql).not.toMatch(/GRANT [^;]* TO (PUBLIC|anon|service_role)/);
  });

  it("não refaz rpc_ativo_criar, rpc_ativo_alterar, rpc_hr_vinculo_terminar, rpc_ativo_desativar nem nada da Frota ou das requisições", () => {
    expect(sql).not.toMatch(/FUNCTION public\.rpc_ativo_(criar|alterar|desativar)\b/);
    expect(sql).not.toMatch(/rpc_hr_vinculo_terminar|rpc_ativo_desativar|rpc_ativo_alterar/);
    expect(sql).not.toMatch(/fleet_|maquina_|ativo_eventos/);
  });

  it("os RAISE EXCEPTION não usam % (a mensagem concatena-se), e as colunas do catálogo concatenam-se com ::text", () => {
    for (const r of sql.match(/RAISE EXCEPTION [^;]*;/g) ?? []) expect(r).not.toMatch(/(?<!%)%/);
    expect(sql).not.toMatch(/\b(contype|relkind|typtype|prokind|provolatile)\s*\|\|/);
    expect(sql).not.toMatch(/\|\|\s*(contype|relkind|typtype|prokind|provolatile)\b/);
  });

  it("os códigos de erro novos são ATV74 a ATV78 (sem buracos, sem repetir os das partes anteriores); o ATV60 só aparece como o que o gravar converte em ATV75", () => {
    const usados = new Set([...sql.matchAll(/'(ATV\d{2})'/g)].map((m) => m[1]));
    for (let n = 74; n <= 78; n += 1) expect(usados, `ATV${n}`).toContain(`ATV${n}`);
    // Os leitores de chaves da P3 lançam ATV60 e o gravar converte-o (uma só vez) em ATV75 com o mesmo motivo.
    expect(ocorrencias(sql, "'ATV60'")).toBe(1);
    for (const c of usados) expect(c === "ATV60" || (Number(c.slice(3)) >= 74 && Number(c.slice(3)) <= 78), c).toBe(true);
  });

  describe("guardas iniciais", () => {
    const guardas = blocoDo("guardas");
    it("param a migration se as tabelas ou as funções já existem, ou se falta a P4, a P1 ou uma âncora", () => {
      expect(guardas).not.toBe("");
      for (const t of TABELAS) expect(guardas, t).toContain(`public.${t}`);
      expect(guardas).toMatch(/LN01/);
      expect(guardas).toMatch(/LN02/);
      expect(guardas).toContain("patrimonio_pode(uuid, text)");
      expect(guardas).toContain("patrimonio_ler_extra(public.ativo, boolean, boolean, boolean)");
      expect(guardas).toContain("pessoas_id_org_key");
      expect(guardas).toContain("ativo_id_org_key");
      expect(guardas).toContain("ativos.linhas.view");
      expect(guardas).toContain("ativos.linhas.edit");
      expect(guardas).toContain("hr.pessoas.view");
      expect(guardas).toContain("licenca_lugar");
      expect(guardas).toContain("patrimonio_eventos_tipo");
      expect(guardas).toContain("position('ativos.linhas.view' IN v_src) > 0");
      expect(guardas).toContain("ll.ate IS NULL");
    });
  });

  describe("as tabelas", () => {
    it("as duas têm RLS ligada e FORCE, nenhuma política, e REVOKE explícito para PUBLIC, anon, authenticated e service_role", () => {
      for (const t of TABELAS) {
        expect(sql, t).toContain(`ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;`);
        expect(sql, t).toContain(`ALTER TABLE public.${t} FORCE ROW LEVEL SECURITY;`);
        expect(sql, t).toContain(`REVOKE ALL ON TABLE public.${t} FROM PUBLIC, anon, authenticated, service_role;`);
      }
    });

    it("nenhuma coluna guarda PIN, PUK, palavra-passe, chave ou código", () => {
      const colunas = TABELAS.flatMap((t) => [...tabela(t).matchAll(/^ {2}(\w+) +[a-z]/gm)].map((m) => m[1]));
      expect(colunas.length).toBeGreaterThan(25);
      for (const c of colunas) expect(c, c).not.toMatch(/senha|password|passwd|segredo|secret|token|chave|key|codigo|serial|(^|_)pin(_|$)|(^|_)puk(_|$)/i);
      expect(colunas).toContain("numero");
      expect(colunas).toContain("mensalidade");
    });

    it("linha_comunicacao: a empresa que paga, UNIQUE (id, organization_id), tipos e estados fechados, o número só em E.164 e o aparelho por chave composta", () => {
      const t = colapsar(tabela("linha_comunicacao"));
      expect(t).toContain("organization_id uuid NOT NULL");
      expect(t).toContain("CONSTRAINT linha_comunicacao_id_org_key UNIQUE (id, organization_id)");
      expect(t).toContain("FOREIGN KEY (operador_id) REFERENCES public.suppliers(id)");
      expect(t).toContain("FOREIGN KEY (aparelho_ativo_id, organization_id) REFERENCES public.ativo(id, organization_id)");
      expect(t).toContain("CHECK (tipo IN ('voz', 'dados', 'fixa', 'central'))");
      expect(t).toContain("CHECK (estado IN ('ativa', 'suspensa', 'cancelada'))");
      expect(t).toContain("CHECK (moeda IN ('EUR', 'USD'))");
      expect(t).toContain("moeda text NOT NULL DEFAULT 'EUR'");
      expect(t).toContain("dados_ilimitados boolean NOT NULL DEFAULT false");
      // O número fica normalizado na base (E.164 com +, 9 a 15 dígitos): '912345678' e '+351912345678' nunca são dois números.
      expect(t).toContain("CHECK (numero ~ '^\\+[0-9]{9,15}$')");
      expect(t).toContain("CHECK (mensalidade IS NULL OR (mensalidade >= 0 AND mensalidade <= 99999999.99))");
      expect(t).toContain("CHECK (dados_gb IS NULL OR (dados_gb >= 0 AND dados_gb <= 99999.99))");
      expect(t).toContain("CHECK (NOT dados_ilimitados OR dados_gb IS NULL)");
      expect(t).toMatch(/plano = btrim\(plano\) AND length\(plano\) BETWEEN 1 AND 120/);
      expect(t).toMatch(/notas = btrim\(notas\) AND length\(notas\) BETWEEN 1 AND 1000/);
      expect(t).toContain("CHECK ((estado <> 'cancelada' AND cancelada_em IS NULL) OR (estado = 'cancelada' AND cancelada_em IS NOT NULL");
    });

    it("um número só se repete se a linha anterior estiver cancelada (índice único parcial), e há índices para o aparelho e o operador", () => {
      expect(sql).toContain("CREATE UNIQUE INDEX linha_comunicacao_numero_key ON public.linha_comunicacao (organization_id, numero) WHERE estado <> 'cancelada';");
      expect(sql).toContain("CREATE INDEX idx_linha_comunicacao_aparelho ON public.linha_comunicacao (aparelho_ativo_id, organization_id) WHERE aparelho_ativo_id IS NOT NULL;");
      expect(sql).toContain("CREATE INDEX idx_linha_comunicacao_operador ON public.linha_comunicacao (operador_id) WHERE operador_id IS NOT NULL;");
    });

    it("linha_atribuicao: chaves compostas com a organização, coerência de ate e do motivo, e UM SÓ utilizador aberto por linha", () => {
      const t = colapsar(tabela("linha_atribuicao"));
      expect(t).toContain("FOREIGN KEY (linha_id, organization_id) REFERENCES public.linha_comunicacao(id, organization_id)");
      expect(t).toContain("FOREIGN KEY (pessoa_id, organization_id) REFERENCES public.pessoas(id, organization_id)");
      expect(t).toContain("pessoa_id uuid NOT NULL");
      expect(t).toContain("CHECK ((ate IS NULL AND fim_motivo IS NULL) OR (ate IS NOT NULL AND ate >= desde AND fim_motivo IN ('devolvida', 'reatribuida')))");
      expect(sql).toContain("CREATE UNIQUE INDEX linha_atribuicao_aberta_key ON public.linha_atribuicao (linha_id) WHERE ate IS NULL;");
      expect(sql).toMatch(/CREATE INDEX idx_linha_atribuicao_pessoa_aberta ON public\.linha_atribuicao \(organization_id, pessoa_id\) WHERE ate IS NULL;/);
    });

    it("patrimonio_eventos: as duas CHECK alargam-se (tipos e campos da linha, sem perder os das licenças), ganha a chave composta da linha e a regra de quem é o dono do evento", () => {
      expect(sql).toMatch(/ALTER TABLE public\.patrimonio_eventos ADD CONSTRAINT patrimonio_eventos_tipo CHECK \(tipo IN \(/);
      for (const tipo of ["licenca_criada", "licenca_alterada", "licenca_cancelada", "lugar_atribuido", "lugar_libertado", "lugar_reatribuido", "refaturacao_alterada",
        "linha_criada", "linha_alterada", "linha_cancelada", "linha_atribuida", "linha_devolvida", "linha_reatribuida", "linha_aparelho_alterado"]) {
        expect(sql, tipo).toContain(`'${tipo}'`);
      }
      const campos = sql.slice(sql.indexOf("ADD CONSTRAINT patrimonio_eventos_campos"), sql.indexOf("ADD CONSTRAINT patrimonio_eventos_campos") + 1500);
      for (const campo of ["produto", "refaturacao", "numero", "tipo", "operador_id", "plano", "dados_gb", "dados_ilimitados", "mensalidade", "fidelizacao_ate", "aparelho_ativo_id", "pessoa_id", "fim_motivo"]) {
        expect(campos, campo).toContain(`'${campo}'`);
      }
      expect(sql).toContain("ADD CONSTRAINT patrimonio_eventos_linha_fkey FOREIGN KEY (linha_id, organization_id) REFERENCES public.linha_comunicacao(id, organization_id) ON DELETE RESTRICT");
      expect(sql).toMatch(/ADD CONSTRAINT patrimonio_eventos_tipo_dono CHECK \(\(linha_id IS NOT NULL\) = \(tipo IN \('linha_criada'/);
      expect(sql).toMatch(/CREATE INDEX idx_patrimonio_eventos_linha ON public\.patrimonio_eventos \(organization_id, linha_id, id DESC\) WHERE linha_id IS NOT NULL;/);
    });
  });

  describe("as funções internas", () => {
    it("todas têm REVOKE explícito para PUBLIC, anon, authenticated e service_role", () => {
      for (const f of INTERNAS) expect(sql, f).toContain(`REVOKE ALL ON FUNCTION public.${f} FROM PUBLIC, anon, authenticated, service_role;`);
    });

    it("patrimonio_linha_normalizar guarda sempre E.164: tira separadores, 9 dígitos ficam com +351, 00 vira +, e o resto não é número (nulo)", () => {
      const f = colapsar(corpo("patrimonio_linha_normalizar"));
      expect(f).toContain("IMMUTABLE");
      expect(f).toContain("search_path = ''");
      expect(f).toContain("regexp_replace(p_texto, '[[:space:].()-]', '', 'g')");
      expect(f).toContain("WHEN s ~ '^\\+[0-9]{9,15}$' THEN s");
      expect(f).toContain("WHEN s ~ '^[0-9]{9}$' THEN '+351' || s");
      expect(f).toContain("WHEN s ~ '^00[0-9]{9,15}$' THEN '+' || substr(s, 3)");
      expect(f).toContain("ELSE NULL END");
    });

    it("o operador é um fornecedor da mesma organização e não está apagado (suppliers não tem UNIQUE (id, organization_id))", () => {
      const f = colapsar(corpo("patrimonio_linha_guarda"));
      expect(f).toContain("SECURITY DEFINER");
      expect(f).toContain("s.organization_id = NEW.organization_id AND s.deleted_at IS NULL");
      expect(sql).toMatch(/CREATE TRIGGER trg_linha_guarda BEFORE INSERT OR UPDATE OF operador_id ON public\.linha_comunicacao FOR EACH ROW WHEN \(NEW\.operador_id IS NOT NULL\)/);
    });

    it("o aparelho tem de ser um telemóvel ativo do grupo pessoa, da mesma organização (ATV77), preso com FOR SHARE", () => {
      const f = colapsar(corpo("patrimonio_linha_aparelho_validar"));
      expect(f).toContain("a.grupo = 'pessoa' AND a.tipo = 'telemovel' AND a.estado = 'ativo' FOR SHARE");
      expect(f).toContain("a.organization_id = p_org");
      expect(f).toMatch(/RAISE EXCEPTION 'ATV77'/);
    });

    it("a linha em JSON: a mensalidade e a moeda só com custos (um ramo CASE WHEN), o operador só com p_forn, os nomes só com p_nomes e o aparelho só com p_ativ", () => {
      const f = colapsar(corpo("patrimonio_linha_json"));
      expect(f).toContain("CASE WHEN coalesce(p_custos, false) THEN jsonb_build_object('mensalidade', l.mensalidade, 'moeda', l.moeda) ELSE '{}'::jsonb END");
      expect(ocorrencias(f, "'mensalidade'")).toBe(1);
      expect(f.indexOf("l.mensalidade")).toBeGreaterThan(f.indexOf("p_custos"));
      expect(f).toContain("'operador_nome', CASE WHEN p_forn THEN");
      expect(f).toContain("'pessoa_nome', CASE WHEN p_nomes THEN");
      expect(f).toContain("'aparelho_nome', CASE WHEN p_ativ THEN");
      // O aviso de «o utilizador da linha não é quem tem o aparelho» só sai a quem vê os nomes.
      expect(f).toContain("'utilizador_diferente', CASE WHEN p_nomes AND");
      expect(f).toContain("pe.estado = 'atribuido'");
    });
  });

  describe("as oito RPC", () => {
    it("são SECURITY DEFINER com search_path vazio; REVOKE de PUBLIC, anon e service_role e GRANT só a authenticated, uma vez cada", () => {
      for (const f of RPC_NOVAS) {
        expect(sql, f).toContain(`REVOKE ALL ON FUNCTION public.${f} FROM PUBLIC, anon, service_role;`);
        expect(sql, f).toContain(`GRANT EXECUTE ON FUNCTION public.${f} TO authenticated;`);
      }
      for (const nomeRpc of ["rpc_linhas_listar", "rpc_linhas_opcoes", "rpc_linha_ler", "rpc_linha_gravar", "rpc_linha_cancelar", "rpc_linha_atribuir", "rpc_linha_devolver", "rpc_linha_aparelho_definir"]) {
        const f = colapsar(corpo(nomeRpc));
        expect(f, nomeRpc).toContain("SECURITY DEFINER");
        expect(f, nomeRpc).toContain("SET search_path = ''");
        expect(ocorrencias(sql, `CREATE FUNCTION public.${nomeRpc}(`), nomeRpc).toBe(1);
      }
    });

    it("cada uma exige a sua permissão logo à entrada: ver linhas nas leituras, editar linhas nas escritas", () => {
      for (const fn of ["rpc_linhas_listar", "rpc_linha_ler"]) expect(colapsar(corpo(fn)), fn).toContain("ativos_exigir(p_organization_id, 'ativos.linhas.view')");
      for (const fn of ["rpc_linhas_opcoes", "rpc_linha_gravar", "rpc_linha_cancelar", "rpc_linha_atribuir", "rpc_linha_devolver", "rpc_linha_aparelho_definir"]) {
        expect(colapsar(corpo(fn)), fn).toContain("ativos_exigir(p_organization_id, 'ativos.linhas.edit')");
      }
    });

    it("a mensalidade só sai e só se escreve com ativos.custos.view; o nome do operador só com suppliers.view ou ativos.edit; o nome de quem tem a linha só com hr.pessoas.view ou ativos.linhas.edit", () => {
      for (const fn of ["rpc_linhas_listar", "rpc_linha_ler"]) {
        const f = colapsar(corpo(fn));
        expect(f, fn).toContain("patrimonio_pode(p_organization_id, 'ativos.custos.view')");
        expect(f, fn).toContain("patrimonio_pode(p_organization_id, 'suppliers.view') OR public.patrimonio_pode(p_organization_id, 'ativos.edit')");
        expect(f, fn).toContain("v_nomes := public.patrimonio_pode(p_organization_id, 'hr.pessoas.view') OR v_edit");
        expect(f, fn).toContain("v_ativ := public.patrimonio_pode(p_organization_id, 'ativos.view')");
        expect(f, fn).not.toMatch(/mensalidade/);
      }
      const gravar = colapsar(corpo("rpc_linha_gravar"));
      expect(gravar).toContain("c_custos constant text[] := ARRAY['mensalidade', 'moeda']");
      expect(gravar).toContain("IF v_chave = ANY (c_custos) THEN PERFORM public.ativos_exigir(p_organization_id, 'ativos.custos.view')");
      expect(gravar).toContain("NOT v_forn");
      // Escolher um aparelho exige ativos.view (senão uma linha serviria para sondar que ativos existem).
      expect(gravar).toContain("PERFORM public.ativos_exigir(p_organization_id, 'ativos.view')");
    });

    it("rpc_linha_gravar: lista fechada de chaves, número normalizado na base (ATV75 se não é número, ATV76 se repete), FOR UPDATE ao alterar, um só evento «alterada» e um só RETURN depois de aplicar tudo", () => {
      const f = colapsar(corpo("rpc_linha_gravar"));
      expect(f).toContain("c_chaves constant text[] := ARRAY['numero', 'tipo', 'operador_id', 'plano', 'dados_gb', 'dados_ilimitados', 'mensalidade', 'moeda', 'fidelizacao_ate', 'estado', 'aparelho_ativo_id', 'notas']");
      expect(f).toContain("public.patrimonio_linha_normalizar(");
      expect(f).toContain("l.id = p_id AND l.organization_id = p_organization_id FOR UPDATE");
      expect(f).toContain("x.estado <> 'cancelada' AND x.id IS DISTINCT FROM p_id");
      expect(f).toMatch(/EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'ATV76'/);
      expect(f).toContain("EXCEPTION WHEN SQLSTATE 'P0001' THEN IF SQLERRM <> 'ATV60' THEN RAISE; END IF; GET STACKED DIAGNOSTICS v_det = PG_EXCEPTION_DETAIL;");
      expect(ocorrencias(f, "'linha_alterada'")).toBe(1);
      expect(ocorrencias(f, "'linha_criada'")).toBe(1);
      expect(f).toContain("cardinality(v_campos) > 0");
      // Uma linha cancelada não se altera, e o estado só vai a ativa ou suspensa (cancelar é à parte).
      expect(f).toContain("v_l.estado = 'cancelada'");
      expect(f).toContain("ARRAY['ativa', 'suspensa']");
      // Só muda o aparelho com a validação ATV77 quando o aparelho mudou (um aparelho entretanto desativado não impede editar o resto).
      expect(f).toContain("patrimonio_linha_aparelho_validar(");
      expect(f).toContain("IS DISTINCT FROM v_l.aparelho_ativo_id");
    });

    it("a atribuição e a devolução com reatribuição tomam o trinco de hr_equipamentos (o da saída HRV14) antes de abrir a linha a uma pessoa, depois do FOR UPDATE da linha", () => {
      const atribuir = colapsar(corpo("rpc_linha_atribuir"));
      const devolver = colapsar(corpo("rpc_linha_devolver"));
      expect(atribuir).toContain("pg_advisory_xact_lock(hashtextextended('hr_equipamentos:' || p_pessoa_id::text, 0))");
      expect(devolver).toContain("pg_advisory_xact_lock(hashtextextended('hr_equipamentos:' || p_nova_pessoa_id::text, 0))");
      expect(atribuir.indexOf("FOR UPDATE")).toBeGreaterThan(0);
      expect(atribuir.indexOf("FOR UPDATE")).toBeLessThan(atribuir.indexOf("pg_advisory_xact_lock"));
      expect(atribuir.indexOf("pg_advisory_xact_lock")).toBeLessThan(atribuir.indexOf("INSERT INTO public.linha_atribuicao"));
      expect(devolver.indexOf("FOR UPDATE")).toBeLessThan(devolver.indexOf("UPDATE public.linha_atribuicao"));
      expect(devolver.indexOf("pg_advisory_xact_lock")).toBeLessThan(devolver.indexOf("INSERT INTO public.linha_atribuicao"));
      // A atribuição da linha não toca em pessoas_equipamentos: a linha e o aparelho mudam de pessoa em momentos diferentes.
      expect(sql).not.toMatch(/(INSERT INTO|UPDATE) public\.pessoas_equipamentos/);
    });

    it("atribuir: ATV78 se a linha está cancelada, já tem utilizador, a pessoa não serve (já saiu) ou a data é futura; ATV74 se a linha não existe", () => {
      const f = colapsar(corpo("rpc_linha_atribuir"));
      expect(f).toMatch(/RAISE EXCEPTION 'ATV74'/);
      expect(ocorrencias(f, "RAISE EXCEPTION 'ATV78'")).toBeGreaterThanOrEqual(5);
      expect(f).toContain("v_l.estado = 'cancelada'");
      expect(f).toContain("la.linha_id = p_linha_id AND la.organization_id = p_organization_id AND la.ate IS NULL");
      expect(f).toContain("p.data_saida IS NULL OR p.data_saida >= public.ativos_hoje()");
      expect(f).toContain("'linha_atribuida'");
    });

    it("devolver: devolvida ou reatribuida, a reatribuição fecha e abre na mesma transação, só de uma pessoa a outra, e a data não é antes do início nem futura (ATV78)", () => {
      const f = colapsar(corpo("rpc_linha_devolver"));
      expect(f).toContain("v_motivo NOT IN ('devolvida', 'reatribuida')");
      expect(f).toContain("v_data < v_la.desde OR v_data > public.ativos_hoje()");
      expect(f).toContain("p_nova_pessoa_id = v_la.pessoa_id");
      expect(f).toContain("INSERT INTO public.linha_atribuicao (organization_id, linha_id, pessoa_id, desde, created_by) VALUES (p_organization_id, v_linha_id, p_nova_pessoa_id, v_data, v_actor)");
      expect(f).toContain("'linha_devolvida' ELSE 'linha_reatribuida'");
    });

    it("cancelar fecha o utilizador aberto na mesma transação (a linha cancelada nunca fica a bloquear a saída de ninguém), e não aceita data futura", () => {
      const f = colapsar(corpo("rpc_linha_cancelar"));
      expect(f).toContain("FOR UPDATE");
      expect(f).toContain("v_data > public.ativos_hoje()");
      expect(f).toContain("UPDATE public.linha_atribuicao la SET ate = greatest(la.desde, v_data), fim_motivo = 'devolvida'");
      expect(f).toContain("'linha_cancelada'");
      expect(f).toContain("estado = 'cancelada'");
    });

    it("gravar: o operador e o aparelho pedem a permissão sempre que a chave vem em p_dados, mesmo a nulo (apagar também é decidir)", () => {
      const f = colapsar(corpo("rpc_linha_gravar"));
      // O operador: só a permissão, sem o «valor não nulo» como condição.
      expect(f).toContain("IF NOT v_forn THEN RAISE EXCEPTION 'insufficient_privilege'");
      expect(f).not.toContain("v_t IS NOT NULL AND NOT v_forn");
      // O aparelho: ativos.view logo ao entrar no ramo da chave, antes de olhar para o valor.
      expect(f).toContain("ELSE PERFORM public.ativos_exigir(p_organization_id, 'ativos.view'); IF v_t IS NOT NULL THEN");
    });

    it("definir o aparelho: ativos.view para escolher OU tirar (também com p_ativo_id nulo), antes de qualquer outra decisão", () => {
      const f = colapsar(corpo("rpc_linha_aparelho_definir"));
      const iPermissao = f.indexOf("PERFORM public.ativos_exigir(p_organization_id, 'ativos.view')");
      expect(iPermissao).toBeGreaterThan(-1);
      expect(iPermissao).toBeLessThan(f.indexOf("IF p_ativo_id IS NOT NULL THEN"));
    });

    it("definir o aparelho: ativos.view para escolher, ATV77 se não serve, nulo desliga, e o evento regista o campo", () => {
      const f = colapsar(corpo("rpc_linha_aparelho_definir"));
      expect(f).toContain("PERFORM public.ativos_exigir(p_organization_id, 'ativos.view')");
      expect(f).toContain("public.patrimonio_linha_aparelho_validar(p_organization_id, p_ativo_id)");
      expect(f).toContain("'linha_aparelho_alterado'");
      expect(f).toContain("ARRAY['aparelho_ativo_id']");
      expect(f).toMatch(/RAISE EXCEPTION 'ATV74'/);
    });

    it("a lista tem no máximo 500 linhas, ativas primeiro, e devolve as permissões e se está truncada", () => {
      const f = colapsar(corpo("rpc_linhas_listar"));
      expect(f).toContain("c_limite constant integer := 500");
      expect(f).toContain("LIMIT c_limite");
      expect(f).toContain("'truncado', v_total > c_limite");
      for (const chave of ["'pode_ver_custos', v_custos", "'pode_editar', v_edit", "'pode_ver_fornecedores', v_forn", "'pode_ver_nomes', v_nomes", "'pode_ver_aparelhos', v_ativ"]) expect(f, chave).toContain(chave);
    });

    it("as opções (só quem edita linhas): as pessoas ativas e os telemóveis ativos (estes só com ativos.view), com limite", () => {
      const f = colapsar(corpo("rpc_linhas_opcoes"));
      expect(f).toContain("p.data_saida IS NULL OR p.data_saida >= public.ativos_hoje()");
      expect(f).toContain("a.grupo = 'pessoa' AND a.tipo = 'telemovel' AND a.estado = 'ativo'");
      expect(f).toContain("IF public.patrimonio_pode(p_organization_id, 'ativos.view') THEN");
      expect(f).toContain("c_limite constant integer := 1000");
    });
  });

  describe("as substituições exactas", () => {
    const blocos = ["subs_ler_extra", "subs_itens", "subs_por_devolver"] as const;

    it("cada bloco tem âncoras em pares, cada âncora é verificada uma só vez e o corpo real vem de pg_get_functiondef", () => {
      for (const b of blocos) {
        const bloco = blocoDo(b);
        expect(bloco, b).not.toBe("");
        expect(bloco, b).toContain("pg_get_functiondef(");
        expect(bloco, b).toMatch(/v_n <> 1 THEN/);
        expect(bloco, b).toContain("EXECUTE v_def;");
        const p = pares(bloco);
        expect(p.length % 2, b).toBe(0);
        expect(p.length, b).toBeGreaterThanOrEqual(2);
        // Cada âncora é de uma só linha (o salto de linha das substituições escreve-se <NL>).
        for (let i = 0; i < p.length; i += 2) expect(p[i], `${b} âncora ${i / 2 + 1}`).not.toMatch(/[\r\n]/);
      }
    });

    it("patrimonio_ler_extra: as linhas do telemóvel só com p_lin, a mensalidade só com p_custos (um ramo condicionado), o operador só com q.pode_forn e o nome de quem a usa só com a permissão", () => {
      const p = pares(blocoDo("subs_ler_extra"));
      expect(p).toHaveLength(2);
      expect(p[0]).toBe("AND ll.ate IS NULL), '[]'::jsonb)) ELSE '{}'::jsonb END");
      expect(p[1].startsWith(p[0])).toBe(true);
      expect(p[1]).toContain("CASE WHEN coalesce(p_lin, false) THEN jsonb_build_object('linhas'");
      expect(p[1]).toContain("CASE WHEN coalesce(p_custos, false) THEN jsonb_build_object('mensalidade', lc.mensalidade, 'moeda', lc.moeda) ELSE '{}'::jsonb END");
      expect(p[1].indexOf("mensalidade")).toBeGreaterThan(p[1].indexOf("p_custos"));
      expect(ocorrencias(p[1], "'mensalidade'")).toBe(1);
      expect(p[1]).toContain("'operador_nome', CASE WHEN q.pode_forn THEN");
      expect(p[1]).toContain("public.patrimonio_pode(r.organization_id, 'hr.pessoas.view') OR public.patrimonio_pode(r.organization_id, 'ativos.linhas.edit')");
      expect(p[1]).toContain("lc.estado <> 'cancelada'");
      // A assinatura de patrimonio_ler_extra não muda (a P3 deixou p_lin reservado) e rpc_ativo_ler já a chama com a permissão das linhas.
      expect(blocoDo("subs_ler_extra")).toContain("'public.patrimonio_ler_extra(public.ativo,boolean,boolean,boolean)'::regprocedure");
    });

    it("ativos_itens_por_devolver ganha o quarto ramo «linha» (codigo = número, nome = operador e plano, só do utilizador aberto), com o operador só para quem pode vê-lo", () => {
      const p = pares(blocoDo("subs_itens"));
      expect(p).toHaveLength(2);
      expect(p[0]).toBe("AND ll.ate IS NULL");
      expect(p[1].startsWith("AND ll.ate IS NULL<NL>  UNION ALL<NL>")).toBe(true);
      expect(p[1]).toContain("SELECT la.pessoa_id, 'linha'::text, la.id, l.id, l.numero,");
      expect(p[1]).toContain("concat_ws(' · ', (SELECT s.name FROM public.suppliers s WHERE s.id = l.operador_id AND s.organization_id = l.organization_id), l.plano)");
      expect(p[1]).toContain("'suppliers.view', p_org");
      expect(p[1]).toContain("'ativos.edit', p_org");
      expect(p[1]).toContain("AND (p_pessoa_id IS NULL OR la.pessoa_id = p_pessoa_id)");
      expect(p[1]).toContain("AND la.ate IS NULL");
      // Mesma assinatura e mesmo TABLE: nenhum DROP, só o corpo real com a substituição.
      expect(blocoDo("subs_itens")).toContain("'public.ativos_itens_por_devolver(uuid,uuid)'::regprocedure");
    });

    it("rpc_ativos_por_devolver: v_ve_lin com ativos.linhas.view, a origem «linha» na lista, nas visíveis (a seguir à licença) e nos ocultos contados sem dados", () => {
      const p = pares(blocoDo("subs_por_devolver"));
      expect(p).toHaveLength(10);
      expect(p[0]).toBe("'ativos.licencas.view', p_organization_id), false);");
      expect(p[1]).toContain("v_ve_lin   boolean := coalesce(public.has_anew_permission_in_org(auth.uid(), 'ativos.linhas.view', p_organization_id), false);");
      expect(p[2]).toBe("AND (i.origem <> 'licenca' OR v_ve_lic) AS visivel");
      expect(p[3]).toBe("AND (i.origem <> 'licenca' OR v_ve_lic) AND (i.origem <> 'linha' OR v_ve_lin) AS visivel");
      expect(p[4]).toBe("WHERE i.origem IN ('ativo', 'frota', 'licenca')");
      expect(p[5]).toBe("WHERE i.origem IN ('ativo', 'frota', 'licenca', 'linha')");
      expect(p[6]).toBe("count(*) FILTER (WHERE NOT i.visivel AND i.origem = 'frota')::integer AS n_ocultos_frota");
      expect(p[7]).toContain("count(*) FILTER (WHERE NOT i.visivel AND i.origem = 'linha')::integer AS n_ocultos_linha");
      expect(p[7]).toContain("count(*) FILTER (WHERE NOT i.visivel AND i.origem = 'frota')::integer AS n_ocultos_frota");
      expect(p[8]).toBe("'licenca', pp.n_ocultos_licenca, 'frota', pp.n_ocultos_frota");
      expect(p[9]).toBe("'licenca', pp.n_ocultos_licenca, 'linha', pp.n_ocultos_linha, 'frota', pp.n_ocultos_frota");
    });

    it("não há comentários dentro das substituições (o gerador de testes e a leitura por linhas não os saberiam separar do SQL)", () => {
      for (const b of blocos) for (const trecho of pares(blocoDo(b))) expect(trecho, b).not.toMatch(/--/);
    });
  });

  describe("fecho", () => {
    it("recarrega a cache do PostgREST e tem um bloco de conferência que corre as RPC sem sessão, o normalizador, as CHECK a recusar e os direitos", () => {
      expect(sql).toContain("NOTIFY pgrst, 'reload schema';");
      const conferir = blocoDo("conferir");
      expect(conferir).not.toBe("");
      for (const c of ["LN30", "LN31", "LN32", "LN33", "LN34", "LN35", "LN36", "LN37", "LN38", "LN39", "LN40"]) expect(conferir, c).toContain(c);
      // Sem sessão, cada uma das oito RPC recusa com 42501 antes de ler nada.
      expect(ocorrencias(conferir, "EXCEPTION WHEN insufficient_privilege THEN NULL;")).toBe(8);
      // Tabelas e internas: has_table_privilege e has_function_privilege a dar falso para anon, authenticated e service_role.
      // O MAINTAIN (PostgreSQL 17) também conta: VACUUM, ANALYZE e REINDEX não ficam para ninguém (o remoto é PostgreSQL 17).
      expect(conferir).toContain("has_table_privilege(v_papel, v_oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN')");
      expect(conferir).toContain("has_function_privilege(v_papel, v_oid, 'EXECUTE')");
      // O número de RPC SECURITY DEFINER só de authenticated.
      expect(conferir).toContain("IF v_n <> 8 THEN");
      // As CHECK a recusar o que não serve.
      expect(conferir).toContain("WHEN check_violation THEN NULL;");
      expect(conferir).toContain("'912345678'");
      // O normalizador a correr: as duas formas do mesmo número dão o mesmo resultado.
      expect(conferir).toContain("public.patrimonio_linha_normalizar('912 345 678')");
      expect(conferir).toContain("public.patrimonio_linha_normalizar('+351 912 345 678')");
      // O quarto ramo e os ocultos.
      expect(conferir).toContain("n_ocultos_linha");
      expect(conferir).toContain("linha_atribuicao");
    });
  });
});
