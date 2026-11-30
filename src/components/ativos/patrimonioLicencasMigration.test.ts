/**
 * @vitest-environment node
 */
// 30/11, parte P4 do plano dos Ativos: a migration 20270132400000 (licenças e subscrições) lida como TEXTO, antes de qualquer push. Confere: CRLF por
// bytes 0x0D, uma só transação, as quatro tabelas (RLS FORCE sem políticas e sem grants, nenhuma coluna de segredo, a referência ao cofre que recusa
// o formato de uma chave de produto), o REVOKE explícito em tudo o que nasce (o pg_default_acl dá ALL a anon, authenticated e service_role), as oito RPC
// (ATV66 a ATV73, FOR UPDATE da licença antes de contar lugares, o trinco de hr_equipamentos nas que abrem um lugar a uma pessoa), a leitura extra do
// detalhe do ativo (as licenças só com p_lic e o custo só com p_custos) e as quatro substituições exactas (cada âncora uma só vez). Erros de tipo do SQL só
// se apanham a correr (o push é atómico): aqui só se confere o texto.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// O nome não leva «ativo»: os testes das migrations de Ativos fecham a lista dos ficheiros que o têm.
const nome = "20270132400000_patrimonio_licencas.sql";
const pasta = resolve(process.cwd(), "supabase/migrations");
const caminho = resolve(pasta, nome);
const bytes = existsSync(caminho) ? readFileSync(caminho) : Buffer.alloc(0);
const bruto = bytes.toString("utf8");
// Sem comentários, mas com as linhas e os espaços como estão (as âncoras dependem dos espaços exactos).
const semComentarios = bruto.split(/\r?\n/).map((l) => l.replace(/--.*$/, "")).join("\n");
// Sem comentários e com os espaços colapsados (para as frases de SQL).
const sql = semComentarios.replace(/\s+/g, " ");

const TABELAS = ["licenca", "licenca_lugar", "licenca_refaturacao", "patrimonio_eventos"] as const;
const INTERNAS = [
  "patrimonio_eventos_imutavel()",
  "patrimonio_mesmo_grupo(uuid, uuid)",
  "patrimonio_licenca_em_uso(uuid)",
  "patrimonio_licenca_json(public.licenca, boolean, boolean, integer)",
  "patrimonio_licenca_guarda()",
  "patrimonio_evento_licenca(uuid, uuid, text, uuid, text[])",
  "patrimonio_lugares_do_ativo_fechar(uuid, uuid, date, uuid)",
];
const RPC_NOVAS = [
  "rpc_licencas_listar(uuid, boolean)",
  "rpc_licencas_opcoes(uuid)",
  "rpc_licenca_ler(uuid, uuid)",
  "rpc_licenca_gravar(uuid, uuid, jsonb)",
  "rpc_licenca_cancelar(uuid, uuid, date)",
  "rpc_licenca_lugar_atribuir(uuid, uuid, uuid, uuid, date)",
  "rpc_licenca_lugar_fechar(uuid, uuid, date, text, uuid)",
  "rpc_licenca_refaturacao_gravar(uuid, uuid, jsonb)",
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
  it("existe, tem o carimbo certo (um só ficheiro, depois das permissões só do Super Admin) e o nome não leva «ativo»", () => {
    expect(bytes.length).toBeGreaterThan(0);
    expect(nome).not.toMatch(/ativo/);
    expect(readdirSync(pasta).filter((f) => f.startsWith("20270132400000_"))).toEqual([nome]);
    // A última aplicada no remoto é a 20270132350000 (lido em schema_migrations a 30/11).
    expect(nome.slice(0, 14) > "20270132350000").toBe(true);
  });

  it("usa CRLF em todas as linhas (contado por bytes 0x0D)", () => {
    let lf = 0;
    let cr = 0;
    for (const b of bytes) {
      if (b === 0x0a) lf++;
      if (b === 0x0d) cr++;
    }
    expect(lf).toBeGreaterThan(600);
    expect(cr).toBe(lf);
  });

  it("o cabeçalho diz que é só da base de RH, que entra junto com o código e que não toca no supervisor de obra nem no SMS", () => {
    expect(bruto).toMatch(/Só base de RH/);
    expect(bruto).toMatch(/junto com o c[óo]digo/i);
    expect(bruto).not.toContain("20270130500000");
    expect(bruto).not.toMatch(/supervisor_de_obra/);
    expect(bruto).not.toMatch(/_shared/);
  });

  it("é uma só transação, com lock_timeout, sem apagar nem refazer nada que exista (o único DELETE é o da lista de refaturação dentro da sua RPC)", () => {
    expect(sql.match(/\bBEGIN;/g)).toHaveLength(1);
    expect(sql.match(/\bCOMMIT;/g)).toHaveLength(1);
    expect(sql).toMatch(/SET LOCAL lock_timeout = '5s'/);
    for (const proibido of [/DROP TABLE/, /DROP COLUMN/, /DROP POLICY/, /DROP CONSTRAINT/, /DROP FUNCTION/, /CREATE POLICY/, /ALTER TABLE public\.ativo\b/, /GRANT [A-Z, ]+ ON TABLE/]) {
      expect(sql).not.toMatch(proibido);
    }
    expect(ocorrencias(sql, "DELETE FROM")).toBe(1);
    expect(corpo("rpc_licenca_refaturacao_gravar")).toContain("DELETE FROM public.licenca_refaturacao");
    expect(ocorrencias(sql, "BEFORE TRUNCATE")).toBe(1);
    expect(sql).toMatch(/BEFORE TRUNCATE ON public\.patrimonio_eventos/);
    // Nada de GRANT a anon, nem a service_role, nem a PUBLIC.
    expect(sql).not.toMatch(/GRANT [^;]* TO (PUBLIC|anon|service_role)/);
  });

  it("não refaz rpc_ativo_criar, rpc_ativo_alterar, rpc_hr_vinculo_terminar nem nada da Frota ou das requisições", () => {
    expect(sql).not.toMatch(/FUNCTION public\.rpc_ativo_(criar|alterar)\b/);
    expect(sql).not.toMatch(/rpc_hr_vinculo_terminar/);
    expect(sql).not.toMatch(/fleet_|maquina_|ativo_eventos/);
  });

  it("os RAISE EXCEPTION não usam % (a mensagem concatena-se), e as colunas do catálogo concatenam-se com ::text", () => {
    for (const r of sql.match(/RAISE EXCEPTION [^;]*;/g) ?? []) expect(r).not.toMatch(/(?<!%)%/);
    expect(sql).not.toMatch(/\b(contype|relkind|typtype|prokind|provolatile)\s*\|\|/);
    expect(sql).not.toMatch(/\|\|\s*(contype|relkind|typtype|prokind|provolatile)\b/);
  });

  it("os códigos de erro novos são ATV66 a ATV73 (sem buracos, sem repetir os das partes anteriores); o ATV60 só aparece como o que o gravar converte em ATV67", () => {
    const usados = new Set([...sql.matchAll(/'(ATV\d{2})'/g)].map((m) => m[1]));
    for (let n = 66; n <= 73; n += 1) expect(usados, `ATV${n}`).toContain(`ATV${n}`);
    // Os leitores de chaves da P3 lançam ATV60 e o gravar converte-o (uma só vez) em ATV67 com o mesmo motivo.
    expect(ocorrencias(sql, "'ATV60'")).toBe(1);
    for (const c of usados) expect(c === "ATV60" || (Number(c.slice(3)) >= 66 && Number(c.slice(3)) <= 73), c).toBe(true);
  });

  describe("guardas iniciais", () => {
    const guardas = blocoDo("guardas");
    it("param a migration se as tabelas ou as funções já existem, ou se falta a P1, a P3 ou uma âncora", () => {
      expect(guardas).not.toBe("");
      for (const t of TABELAS) expect(guardas, t).toContain(`public.${t}`);
      expect(guardas).toMatch(/LI01/);
      expect(guardas).toMatch(/LI02/);
      expect(guardas).toContain("patrimonio_pode(uuid, text)");
      expect(guardas).toContain("patrimonio_ler_extra(public.ativo, boolean, boolean, boolean)");
      expect(guardas).toContain("pessoas_id_org_key");
      expect(guardas).toContain("ativo_id_org_key");
      expect(guardas).toContain("ativos.licencas.view");
      expect(guardas).toContain("hr.pessoas.view");
      expect(guardas).toContain("AND fa.cancelled_at IS NULL");
      expect(guardas).toContain("pode_ver_fornecedores");
    });
  });

  describe("as tabelas", () => {
    it("as quatro têm RLS ligada e FORCE, nenhuma política, e REVOKE explícito para PUBLIC, anon, authenticated e service_role", () => {
      for (const t of TABELAS) {
        expect(sql, t).toContain(`ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;`);
        expect(sql, t).toContain(`ALTER TABLE public.${t} FORCE ROW LEVEL SECURITY;`);
        expect(sql, t).toContain(`REVOKE ALL ON TABLE public.${t} FROM PUBLIC, anon, authenticated, service_role;`);
      }
      expect(sql).toContain("REVOKE ALL ON SEQUENCE public.patrimonio_eventos_id_seq FROM PUBLIC, anon, authenticated, service_role;");
    });

    it("nenhuma coluna guarda palavra-passe, chave ou código: só a referência ao cofre", () => {
      const colunas = TABELAS.flatMap((t) => [...tabela(t).matchAll(/^ {2}(\w+) +[a-z]/gm)].map((m) => m[1]));
      expect(colunas.length).toBeGreaterThan(40);
      for (const c of colunas) expect(c, c).not.toMatch(/senha|password|passwd|segredo|secret|token|chave|key|codigo|serial/i);
      expect(colunas).toContain("cofre_referencia");
    });

    it("licenca: a empresa que paga, UNIQUE (id, organization_id), modelos e periodicidades fechados e os lugares só nos dois primeiros modelos", () => {
      const t = colapsar(tabela("licenca"));
      expect(t).toContain("organization_id uuid NOT NULL");
      expect(t).toContain("CONSTRAINT licenca_id_org_key UNIQUE (id, organization_id)");
      expect(t).toContain("FOREIGN KEY (fornecedor_id) REFERENCES public.suppliers(id)");
      expect(t).toContain("FOREIGN KEY (revendedor_id) REFERENCES public.suppliers(id)");
      expect(t).toContain("FOREIGN KEY (responsavel_user_id) REFERENCES public.anew_users(id)");
      expect(t).toContain("CHECK (modelo IN ('por_utilizador', 'por_dispositivo', 'por_uso', 'conta_empresa'))");
      expect(t).toContain("CHECK (periodicidade IN ('mensal', 'anual', 'por_uso'))");
      expect(t).toContain("CHECK (moeda IN ('EUR', 'USD'))");
      expect(t).toContain("moeda text NOT NULL DEFAULT 'EUR'");
      expect(t).toContain("renovacao_automatica boolean NOT NULL DEFAULT false");
      expect(t).toContain("CHECK (meio_pagamento IS NULL OR meio_pagamento IN ('debito_direto', 'cartao', 'transferencia'))");
      expect(t).toContain("CHECK (custo_unitario IS NULL OR (custo_unitario >= 0 AND custo_unitario <= 9999999999.99))");
      expect(t).toContain("CHECK ((modelo IN ('por_utilizador', 'por_dispositivo') AND lugares_contratados IS NOT NULL AND lugares_contratados BETWEEN 1 AND 1000000) OR (modelo IN ('por_uso', 'conta_empresa') AND lugares_contratados IS NULL))");
      expect(t).toContain("CHECK ((estado = 'ativa' AND cancelada_em IS NULL) OR (estado = 'cancelada' AND cancelada_em IS NOT NULL");
      expect(t).toMatch(/notas = btrim\(notas\) AND length\(notas\) BETWEEN 1 AND 1000/);
      expect(t).toMatch(/produto = btrim\(produto\) AND length\(produto\) BETWEEN 1 AND 120/);
    });

    it("pagar por uso não tem renovação, e a referência ao cofre recusa quebras de linha e o formato de uma chave de produto (5 grupos de 5, com hífen)", () => {
      const t = colapsar(tabela("licenca"));
      expect(t).toContain("CHECK (periodicidade <> 'por_uso' OR (renovacao_automatica = false AND proxima_renovacao IS NULL))");
      expect(t).toMatch(/cofre_referencia = btrim\(cofre_referencia\) AND length\(cofre_referencia\) BETWEEN 1 AND 200/);
      expect(t).toContain("cofre_referencia !~ '[[:cntrl:]]'");
      expect(t).toContain("cofre_referencia !~* '[A-Z0-9]{5}(-[A-Z0-9]{5}){4}'");
    });

    it("licenca_lugar: pessoa OU dispositivo, chaves compostas com a organização, coerência de ate e do motivo, e um só lugar ABERTO por pessoa e por dispositivo", () => {
      const t = colapsar(tabela("licenca_lugar"));
      expect(t).toContain("FOREIGN KEY (licenca_id, organization_id) REFERENCES public.licenca(id, organization_id)");
      expect(t).toContain("FOREIGN KEY (pessoa_id, organization_id) REFERENCES public.pessoas(id, organization_id)");
      expect(t).toContain("FOREIGN KEY (ativo_id, organization_id) REFERENCES public.ativo(id, organization_id)");
      expect(t).toContain("CHECK (num_nonnulls(pessoa_id, ativo_id) = 1)");
      expect(t).toContain("CHECK ((ate IS NULL AND fim_motivo IS NULL) OR (ate IS NOT NULL AND ate >= desde AND fim_motivo IN ('libertado', 'reatribuido')))");
      expect(sql).toContain("CREATE UNIQUE INDEX licenca_lugar_pessoa_aberto_key ON public.licenca_lugar (licenca_id, pessoa_id) WHERE ate IS NULL AND pessoa_id IS NOT NULL;");
      expect(sql).toContain("CREATE UNIQUE INDEX licenca_lugar_ativo_aberto_key ON public.licenca_lugar (licenca_id, ativo_id) WHERE ate IS NULL AND ativo_id IS NOT NULL;");
    });

    it("licenca_lugar: um índice parcial só dos lugares abertos, por licenca_id, para a contagem dos lugares em uso (a lista conta-os por licença); um índice não leva REVOKE, o da tabela mantém-se", () => {
      // O índice existe uma só vez, antes dos REVOKE da tabela (que cobrem tudo o que está nela), e a conferência verifica-o.
      expect(ocorrencias(sql, "CREATE INDEX idx_licenca_lugar_abertos ON public.licenca_lugar (licenca_id) WHERE ate IS NULL;")).toBe(1);
      expect(sql.indexOf("CREATE INDEX idx_licenca_lugar_abertos")).toBeLessThan(sql.indexOf("REVOKE ALL ON TABLE public.licenca_lugar FROM PUBLIC, anon, authenticated, service_role;"));
      // É a contagem de patrimonio_licenca_em_uso que o índice serve: licenca_id e ate IS NULL.
      const emUso = colapsar(corpo("patrimonio_licenca_em_uso"));
      expect(emUso).toContain("WHERE ll.licenca_id = p_licenca_id AND ll.ate IS NULL");
      const conferir = blocoDo("conferir");
      expect(conferir).toContain("LI39");
      expect(conferir).toContain("i.indexname::text = 'idx_licenca_lugar_abertos'");
      expect(conferir).toContain("i.indexdef::text LIKE '%(licenca_id) WHERE (ate IS NULL)%'");
    });

    it("licenca_refaturacao: chave (licenca_id, org_destino_id), percentagem de 0 a 100, nunca a própria empresa", () => {
      const t = colapsar(tabela("licenca_refaturacao"));
      expect(t).toContain("PRIMARY KEY (licenca_id, org_destino_id)");
      expect(t).toContain("CHECK (org_destino_id <> organization_id)");
      expect(t).toContain("CHECK (percentagem IS NULL OR (percentagem >= 0 AND percentagem <= 100))");
      expect(t).toContain("FOREIGN KEY (licenca_id, organization_id) REFERENCES public.licenca(id, organization_id)");
    });

    it("patrimonio_eventos: id bigint, lista fechada de tipos e de campos, e imutável por gatilho (UPDATE, DELETE e TRUNCATE)", () => {
      const t = colapsar(tabela("patrimonio_eventos"));
      expect(t).toContain("id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY");
      expect(t).toContain("campos text[] NOT NULL DEFAULT '{}'::text[]");
      expect(t).toContain("CHECK (num_nonnulls(licenca_id, linha_id) = 1)");
      for (const tipo of ["licenca_criada", "licenca_alterada", "licenca_cancelada", "lugar_atribuido", "lugar_libertado", "lugar_reatribuido", "refaturacao_alterada"]) {
        expect(t, tipo).toContain(`'${tipo}'`);
      }
      expect(t).toMatch(/campos <@ ARRAY\[/);
      expect(t).not.toMatch(/linha_id uuid[^,]* REFERENCES/);
      expect(sql).toMatch(/CREATE TRIGGER trg_patrimonio_eventos_sem_alterar BEFORE UPDATE OR DELETE ON public\.patrimonio_eventos FOR EACH ROW EXECUTE FUNCTION public\.patrimonio_eventos_imutavel\(\)/);
      expect(sql).toMatch(/CREATE TRIGGER trg_patrimonio_eventos_sem_truncate BEFORE TRUNCATE ON public\.patrimonio_eventos FOR EACH STATEMENT EXECUTE FUNCTION public\.patrimonio_eventos_imutavel\(\)/);
    });
  });

  describe("as funções internas", () => {
    it("todas têm REVOKE explícito para PUBLIC, anon, authenticated e service_role", () => {
      for (const f of INTERNAS) expect(sql, f).toContain(`REVOKE ALL ON FUNCTION public.${f} FROM PUBLIC, anon, authenticated, service_role;`);
    });

    it("patrimonio_mesmo_grupo sobe só as ligações principais, com limite de profundidade (um ciclo nunca fica em laço infinito)", () => {
      const f = colapsar(corpo("patrimonio_mesmo_grupo"));
      expect(f).toContain("WITH RECURSIVE");
      expect(f).toContain("h.is_primary");
      expect(f).toMatch(/s\.nivel < 10/);
      expect(f).toContain("search_path = ''");
    });

    it("«lugares em uso» tem uma só definição (patrimonio_licenca_em_uso), usada na lista, na atribuição e no gravar", () => {
      const f = colapsar(corpo("patrimonio_licenca_em_uso"));
      expect(f).toContain("ll.ate IS NULL");
      expect(f).toContain("a.estado = 'ativo'");
      for (const fn of ["rpc_licencas_listar", "rpc_licenca_lugar_atribuir", "rpc_licenca_gravar"]) {
        expect(corpo(fn), fn).toMatch(/patrimonio_licenca_em_uso\(/);
      }
      // Nenhuma outra conta de lugares em uso à parte.
      expect(ocorrencias(sql, "FROM public.licenca_lugar ll LEFT JOIN public.ativo a")).toBe(1);
    });

    it("o fornecedor e o revendedor são da mesma organização e não estão apagados (suppliers não tem UNIQUE (id, organization_id))", () => {
      const f = colapsar(corpo("patrimonio_licenca_guarda"));
      expect(f).toContain("SECURITY DEFINER");
      expect(f).toContain("s.organization_id = NEW.organization_id AND s.deleted_at IS NULL");
      expect(ocorrencias(f, "s.organization_id = NEW.organization_id")).toBe(2);
      expect(sql).toMatch(/CREATE TRIGGER trg_licenca_guarda BEFORE INSERT OR UPDATE OF fornecedor_id, revendedor_id ON public\.licenca/);
    });

    it("desativar um dispositivo fecha os lugares abertos dele (motivo «libertado») e regista o evento", () => {
      const f = colapsar(corpo("patrimonio_lugares_do_ativo_fechar"));
      expect(f).toContain("ll.ativo_id = p_ativo_id AND ll.ate IS NULL");
      expect(f).toContain("fim_motivo = 'libertado'");
      expect(f).toContain("greatest(ll.desde, p_data)");
      expect(f).toContain("'lugar_libertado'");
    });
  });

  describe("as oito RPC", () => {
    it("são SECURITY DEFINER com search_path vazio; REVOKE de PUBLIC, anon e service_role e GRANT só a authenticated, uma vez cada", () => {
      for (const f of RPC_NOVAS) {
        expect(sql, f).toContain(`REVOKE ALL ON FUNCTION public.${f} FROM PUBLIC, anon, service_role;`);
        expect(sql, f).toContain(`GRANT EXECUTE ON FUNCTION public.${f} TO authenticated;`);
      }
      for (const nomeRpc of ["rpc_licencas_listar", "rpc_licencas_opcoes", "rpc_licenca_ler", "rpc_licenca_gravar", "rpc_licenca_cancelar", "rpc_licenca_lugar_atribuir", "rpc_licenca_lugar_fechar", "rpc_licenca_refaturacao_gravar"]) {
        const f = colapsar(corpo(nomeRpc));
        expect(f, nomeRpc).toContain("SECURITY DEFINER");
        expect(f, nomeRpc).toContain("SET search_path = ''");
        expect(ocorrencias(sql, `CREATE FUNCTION public.${nomeRpc}(`), nomeRpc).toBe(1);
      }
    });

    it("cada uma exige a sua permissão logo à entrada: ver licenças nas leituras, editar licenças nas escritas", () => {
      for (const fn of ["rpc_licencas_listar", "rpc_licenca_ler"]) expect(colapsar(corpo(fn)), fn).toContain("ativos_exigir(p_organization_id, 'ativos.licencas.view')");
      for (const fn of ["rpc_licencas_opcoes", "rpc_licenca_gravar", "rpc_licenca_cancelar", "rpc_licenca_lugar_atribuir", "rpc_licenca_lugar_fechar", "rpc_licenca_refaturacao_gravar"]) {
        expect(colapsar(corpo(fn)), fn).toContain("ativos_exigir(p_organization_id, 'ativos.licencas.edit')");
      }
    });

    it("o custo e a moeda só saem com ativos.custos.view (um ramo CASE WHEN) e só se escrevem com essa permissão; o nome do fornecedor só com suppliers.view ou ativos.edit", () => {
      const json = colapsar(corpo("patrimonio_licenca_json"));
      expect(json).toContain("CASE WHEN coalesce(p_custos, false) THEN jsonb_build_object('custo_unitario', l.custo_unitario, 'moeda', l.moeda) ELSE '{}'::jsonb END");
      expect(ocorrencias(json, "jsonb_build_object('custo_unitario'")).toBe(1);
      expect(json.indexOf("l.custo_unitario")).toBeGreaterThan(json.indexOf("p_custos"));
      expect(json).toContain("CASE WHEN p_forn THEN");
      for (const fn of ["rpc_licencas_listar", "rpc_licenca_ler"]) {
        const f = colapsar(corpo(fn));
        expect(f, fn).toContain("patrimonio_pode(p_organization_id, 'ativos.custos.view')");
        expect(f, fn).toContain("patrimonio_pode(p_organization_id, 'suppliers.view') OR public.patrimonio_pode(p_organization_id, 'ativos.edit')");
        expect(f, fn).not.toMatch(/custo_unitario|\bmoeda\b/);
      }
      const gravar = colapsar(corpo("rpc_licenca_gravar"));
      expect(gravar).toContain("c_custos constant text[] := ARRAY['custo_unitario', 'moeda']");
      expect(gravar).toContain("IF v_chave = ANY (c_custos) THEN PERFORM public.ativos_exigir(p_organization_id, 'ativos.custos.view')");
      // A leitura mostra as percentagens só com custos; gravar a lista de refaturação exige-os também (senão apagava-as).
      expect(colapsar(corpo("rpc_licenca_ler"))).toContain("CASE WHEN v_custos THEN jsonb_build_object('percentagem', r.percentagem)");
      expect(colapsar(corpo("rpc_licenca_refaturacao_gravar"))).toContain("ativos_exigir(p_organization_id, 'ativos.custos.view')");
    });

    it("o nome de quem tem um lugar só com hr.pessoas.view ou ativos.licencas.edit; o código e o nome do dispositivo só com ativos.view", () => {
      const f = colapsar(corpo("rpc_licenca_ler"));
      expect(f).toContain("v_nomes := public.patrimonio_pode(p_organization_id, 'hr.pessoas.view') OR v_edit");
      expect(f).toContain("CASE WHEN v_nomes THEN ll.pessoa_id END");
      expect(f).toContain("CASE WHEN v_nomes THEN (SELECT pe.nome_completo");
      expect(f).toContain("v_ve_ativ := public.patrimonio_pode(p_organization_id, 'ativos.view')");
      expect(f).toContain("CASE WHEN v_ve_ativ THEN (SELECT a.codigo");
    });

    it("rpc_licenca_gravar: lista fechada de chaves, FOR UPDATE da licença, nunca baixa os lugares para menos dos em uso nem muda o modelo com lugares de outro tipo (ATV67)", () => {
      const f = colapsar(corpo("rpc_licenca_gravar"));
      expect(f).toContain("c_chaves constant text[] := ARRAY['produto', 'fabricante', 'fornecedor_id', 'revendedor_id', 'modelo', 'lugares_contratados', 'custo_unitario', 'periodicidade', 'moeda', 'proxima_renovacao', 'renovacao_automatica', 'meio_pagamento', 'responsavel_user_id', 'cofre_referencia', 'notas']");
      expect(f).toContain("l.id = p_id AND l.organization_id = p_organization_id FOR UPDATE");
      expect(f.indexOf("FOR UPDATE")).toBeLessThan(f.indexOf("patrimonio_licenca_em_uso("));
      expect(f).toContain("v_n.lugares_contratados < v_uso");
      expect(f).toMatch(/v_n\.modelo = 'por_utilizador' AND v_ab_a > 0/);
      expect(f).toMatch(/v_n\.modelo = 'por_dispositivo' AND v_ab_p > 0/);
      expect(f).toMatch(/v_n\.modelo IN \('por_uso', 'conta_empresa'\) AND v_ab_p \+ v_ab_a > 0/);
      // Os erros dos leitores de chaves da P3 (ATV60) saem como ATV67 com o mesmo DETAIL (a chave).
      expect(f).toContain("EXCEPTION WHEN SQLSTATE 'P0001' THEN IF SQLERRM <> 'ATV60' THEN RAISE; END IF; GET STACKED DIAGNOSTICS v_det = PG_EXCEPTION_DETAIL;");
      // O responsável é um utilizador ativo da organização; só quem pode ver fornecedores os escolhe.
      expect(f).toContain("am.organization_id = p_organization_id AND am.status = 'active'");
      expect(f).toContain("NOT v_forn");
      // Um só evento «alterada» com todos os campos mudados.
      expect(ocorrencias(f, "'licenca_alterada'")).toBe(1);
      expect(f).toContain("cardinality(v_campos) > 0");
    });

    it("a atribuição e a reatribuição tomam o trinco de hr_equipamentos (o da saída HRV14) antes de abrir o lugar a uma pessoa; a atribuição toma FOR UPDATE da licença antes de contar", () => {
      const atribuir = colapsar(corpo("rpc_licenca_lugar_atribuir"));
      const fechar = colapsar(corpo("rpc_licenca_lugar_fechar"));
      for (const f of [atribuir, fechar]) expect(f).toContain("pg_advisory_xact_lock(hashtextextended('hr_equipamentos:' || ");
      expect(atribuir).toContain("pg_advisory_xact_lock(hashtextextended('hr_equipamentos:' || p_pessoa_id::text, 0))");
      expect(fechar).toContain("pg_advisory_xact_lock(hashtextextended('hr_equipamentos:' || p_nova_pessoa_id::text, 0))");
      expect(atribuir.indexOf("FOR UPDATE")).toBeGreaterThan(0);
      expect(atribuir.indexOf("FOR UPDATE")).toBeLessThan(atribuir.indexOf("patrimonio_licenca_em_uso("));
      expect(atribuir.indexOf("pg_advisory_xact_lock")).toBeLessThan(atribuir.indexOf("INSERT INTO public.licenca_lugar"));
      // O dispositivo fica preso (FOR SHARE) contra uma desativação em simultâneo (que toma FOR UPDATE do ativo).
      expect(atribuir).toContain("a.estado = 'ativo' FOR SHARE");
      // O fechar toma a licença e depois o lugar, e só a seguir muda.
      expect(fechar.indexOf("FOR UPDATE")).toBeLessThan(fechar.indexOf("UPDATE public.licenca_lugar"));
    });

    it("a atribuição diz ATV69 se o lugar não serve ao modelo, ATV70 se a pessoa ou o dispositivo não servem ou já têm lugar, ATV68 sem lugares livres", () => {
      const f = colapsar(corpo("rpc_licenca_lugar_atribuir"));
      expect(f).toContain("v_l.modelo NOT IN ('por_utilizador', 'por_dispositivo')");
      expect(f).toMatch(/RAISE EXCEPTION 'ATV69'/);
      expect(f).toMatch(/RAISE EXCEPTION 'ATV68'/);
      expect(ocorrencias(f, "RAISE EXCEPTION 'ATV70'")).toBeGreaterThanOrEqual(4);
      expect(f).toContain("patrimonio_licenca_em_uso(p_licenca_id) >= v_l.lugares_contratados");
      // Uma pessoa que já saiu não recebe lugares.
      expect(f).toContain("p.data_saida IS NULL OR p.data_saida >= public.ativos_hoje()");
    });

    it("fechar: libertado ou reatribuido, a reatribuição fecha e abre na mesma transação, e só se reatribui de uma pessoa a outra (ATV71)", () => {
      const f = colapsar(corpo("rpc_licenca_lugar_fechar"));
      expect(f).toContain("v_motivo NOT IN ('libertado', 'reatribuido')");
      expect(f).toContain("v_data < v_ll.desde OR v_data > public.ativos_hoje()");
      expect(f).toContain("v_l.modelo <> 'por_utilizador' OR p_nova_pessoa_id = v_ll.pessoa_id");
      expect(f).toContain("INSERT INTO public.licenca_lugar (organization_id, licenca_id, pessoa_id, desde, created_by) VALUES (p_organization_id, v_lic_id, p_nova_pessoa_id, v_data, v_actor)");
      expect(f).toContain("'lugar_libertado' ELSE 'lugar_reatribuido'");
    });

    it("cancelar recusa com lugares abertos (ATV73) e a refaturação só aceita empresas do mesmo grupo (ATV72) até 20, sem repetir e com a soma até 100", () => {
      expect(colapsar(corpo("rpc_licenca_cancelar"))).toMatch(/ll\.ate IS NULL; IF v_n > 0 THEN RAISE EXCEPTION 'ATV73'/);
      const f = colapsar(corpo("rpc_licenca_refaturacao_gravar"));
      expect(f).toContain("c_max constant integer := 20");
      expect(f).toContain("NOT public.patrimonio_mesmo_grupo(p_organization_id, v_org)");
      expect(f).toMatch(/RAISE EXCEPTION 'ATV72'/);
      expect(f).toContain("v_org = ANY (v_vistos)");
      expect(f).toContain("IF v_soma > 100 THEN");
      expect(f).toContain("v_pct < 0 OR v_pct > 100");
    });

    it("a lista tem no máximo 500 licenças, ativas primeiro, e devolve pode_ver_custos, pode_editar e se está truncada", () => {
      const f = colapsar(corpo("rpc_licencas_listar"));
      expect(f).toContain("c_limite constant integer := 500");
      expect(f).toContain("LIMIT c_limite");
      expect(f).toContain("'truncado', v_total > c_limite");
      expect(f).toContain("'pode_ver_custos', v_custos");
      expect(f).toContain("'pode_editar', v_edit");
    });
  });

  describe("as substituições exactas", () => {
    const blocos = ["subs_ler_extra", "subs_itens", "subs_por_devolver", "subs_desativar"] as const;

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

    it("patrimonio_ler_extra: as licenças do dispositivo só com p_lic, e o custo só com p_custos (um ramo condicionado), sem nome de pessoa", () => {
      const p = pares(blocoDo("subs_ler_extra"));
      expect(p).toHaveLength(2);
      expect(p[0]).toBe("'pode_ver_fornecedores', q.pode_forn)");
      expect(p[1]).toContain("CASE WHEN coalesce(p_lic, false) THEN jsonb_build_object('licencas'");
      expect(p[1]).toContain("CASE WHEN coalesce(p_custos, false) THEN jsonb_build_object('custo_unitario', l.custo_unitario, 'periodicidade', l.periodicidade, 'moeda', l.moeda) ELSE '{}'::jsonb END");
      expect(p[1].indexOf("custo_unitario")).toBeGreaterThan(p[1].indexOf("p_custos"));
      expect(ocorrencias(p[1], "jsonb_build_object('custo_unitario'")).toBe(1);
      expect(p[1]).toContain("ll.ate IS NULL");
      expect(p[1]).not.toMatch(/pessoa|nome_completo/);
      // A assinatura de patrimonio_ler_extra não muda (a P3 deixou p_lic e p_lin reservados).
      expect(blocoDo("subs_ler_extra")).toContain("'public.patrimonio_ler_extra(public.ativo,boolean,boolean,boolean)'::regprocedure");
    });

    it("ativos_itens_por_devolver ganha um terceiro ramo «licenca» (codigo nulo, nome = produto, desde = o início do lugar), só de lugares abertos de uma pessoa", () => {
      const p = pares(blocoDo("subs_itens"));
      expect(p).toHaveLength(2);
      expect(p[0]).toBe("AND fa.cancelled_at IS NULL");
      expect(p[1]).toContain("<NL>  UNION ALL<NL>");
      expect(p[1]).toContain("SELECT ll.pessoa_id, 'licenca'::text, ll.id, l.id, NULL::text, l.produto, ll.desde");
      expect(p[1]).toContain("AND ll.pessoa_id IS NOT NULL");
      expect(p[1]).toContain("AND ll.ate IS NULL");
      expect(p[1]).toContain("(p_pessoa_id IS NULL OR ll.pessoa_id = p_pessoa_id)");
      // Mesma assinatura e mesmo TABLE: nenhum DROP, só o corpo real com a substituição.
      expect(blocoDo("subs_itens")).toContain("'public.ativos_itens_por_devolver(uuid,uuid)'::regprocedure");
    });

    it("rpc_ativos_por_devolver: v_ve_lic com ativos.licencas.view, os itens que o utilizador não pode ver contam sem dados (ocultos) e a lista só leva os visíveis", () => {
      const p = pares(blocoDo("subs_por_devolver"));
      expect(p).toHaveLength(10);
      expect(p[0]).toBe("v_ve_frota boolean;");
      expect(p[1]).toContain("v_ve_lic   boolean := coalesce(public.has_anew_permission_in_org(auth.uid(), 'ativos.licencas.view', p_organization_id), false);");
      expect(p[3]).toContain("(i.origem <> 'frota' OR v_ve_frota) AND (i.origem <> 'licenca' OR v_ve_lic) AS visivel");
      expect(p[4]).toBe("WHERE i.origem <> 'frota' OR v_ve_frota");
      expect(p[5]).toBe("WHERE i.origem IN ('ativo', 'frota', 'licenca')");
      expect(p[7]).toContain("FILTER (WHERE i.visivel) AS itens");
      expect(p[7]).toContain("count(*) FILTER (WHERE NOT i.visivel AND i.origem = 'licenca')::integer AS n_ocultos_licenca");
      expect(p[7]).toContain("count(*) FILTER (WHERE NOT i.visivel AND i.origem = 'frota')::integer AS n_ocultos_frota");
      expect(p[9]).toContain("'itens', coalesce(pp.itens, '[]'::jsonb)");
      expect(p[9]).toContain("'ocultos', jsonb_build_object('licenca', pp.n_ocultos_licenca, 'frota', pp.n_ocultos_frota)");
    });

    it("rpc_ativo_desativar liberta os lugares do dispositivo na mesma transação, antes do evento «desativado»", () => {
      const p = pares(blocoDo("subs_desativar"));
      expect(p).toHaveLength(2);
      expect(p[0]).toBe("PERFORM public.ativos_evento(p_organization_id, p_id, 'desativado', v_actor, NULL,");
      expect(p[1]).toContain("PERFORM public.patrimonio_lugares_do_ativo_fechar(p_organization_id, p_id, p_data, v_actor);<NL>  PERFORM public.ativos_evento(");
    });

    it("não há comentários dentro das substituições (o gerador de testes e a leitura por linhas não os saberiam separar do SQL)", () => {
      for (const b of blocos) for (const trecho of pares(blocoDo(b))) expect(trecho, b).not.toMatch(/--/);
    });
  });

  describe("fecho", () => {
    it("recarrega a cache do PostgREST e tem um bloco de conferência que corre as RPC sem sessão e as CHECK a recusar", () => {
      expect(sql).toContain("NOTIFY pgrst, 'reload schema';");
      const conferir = blocoDo("conferir");
      expect(conferir).not.toBe("");
      for (const c of ["LI30", "LI31", "LI32", "LI33", "LI34", "LI35", "LI36", "LI37", "LI38", "LI39"]) expect(conferir, c).toContain(c);
      // Sem sessão, cada uma das oito RPC recusa com 42501 antes de ler nada.
      expect(ocorrencias(conferir, "EXCEPTION WHEN insufficient_privilege THEN NULL;")).toBe(8);
      // Tabelas e internas: has_table_privilege e has_function_privilege a dar falso para anon, authenticated e service_role.
      expect(conferir).toContain("has_table_privilege(v_papel, v_oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')");
      expect(conferir).toContain("has_function_privilege(v_papel, v_oid, 'EXECUTE')");
      expect(conferir).toContain("has_sequence_privilege(v_papel, 'public.patrimonio_eventos_id_seq'::regclass");
      // O número de RPC SECURITY DEFINER só de authenticated.
      expect(conferir).toContain("IF v_n <> 8 THEN");
      // As CHECK a recusar o formato de uma chave de produto e a quebra de linha na referência ao cofre.
      expect(conferir).toContain("'ABCDE-12345-FGHIJ-67890-KLMNO'");
      expect(conferir).toContain("WHEN check_violation THEN NULL;");
    });
  });
});
