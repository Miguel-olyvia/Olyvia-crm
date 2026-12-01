/**
 * @vitest-environment node
 */
// 30/11, parte P9 do plano dos Ativos: a migration 20270133100000 («Os meus equipamentos» e reportar uma avaria) lida como TEXTO, antes de qualquer push. Confere: CRLF por bytes 0x0D,
// uma só transação, o carimbo depois do último aplicado no remoto, as duas RPC (a leitura dos equipamentos de quem chama e o aviso de avaria), a permissão ANTES de ler (só
// hr.pessoas.view.own, nenhuma permissão nova), a pessoa lida da conta e nunca do pedido, NENHUM custo no que se devolve, a avaria como evento e notificação (sem mudar a situação
// do ativo, sem email), o REVOKE explícito (o pg_default_acl dá EXECUTE a anon, authenticated e service_role a toda a função nova) e a conferência final.
// Erros de tipo do SQL só se apanham a correr (o push é atómico): aqui só se confere o texto.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// O nome não leva «ativo»: os testes das migrations de Ativos fecham a lista dos ficheiros que o têm.
const nome = "20270133100000_patrimonio_minha_area.sql";
const pasta = resolve(process.cwd(), "supabase/migrations");
const caminho = resolve(pasta, nome);
const bytes = existsSync(caminho) ? readFileSync(caminho) : Buffer.alloc(0);
const bruto = bytes.toString("utf8");
// Sem comentários, mas com as linhas e os espaços como estão.
const semComentarios = bruto.split(/\r?\n/).map((l) => l.replace(/--.*$/, "")).join("\n");
// Sem comentários e com os espaços colapsados (para as frases de SQL).
const sql = semComentarios.replace(/\s+/g, " ");

const MEUS = "rpc_patrimonio_meus(uuid)";
const AVARIA = "rpc_patrimonio_avaria_reportar(uuid, uuid, text)";

/** O CREATE FUNCTION completo (cabeçalho e corpo entre `$$`) de uma função, a partir do texto sem comentários. */
const corpo = (fn: string): string => {
  const i = semComentarios.indexOf(`CREATE FUNCTION public.${fn}(`);
  if (i < 0) return "";
  const ini = semComentarios.indexOf("$$", i);
  const fim = semComentarios.indexOf("$$;", ini + 2);
  return fim < 0 ? "" : semComentarios.slice(i, fim + 3);
};

/** Um bloco DO (do `DO $x$` ao seu fecho). */
const blocoDo = (etiqueta: string): string => {
  const i = semComentarios.indexOf(`DO $${etiqueta}$`);
  if (i < 0) return "";
  const f = semComentarios.indexOf(`$${etiqueta}$;`, i + 10);
  return f < 0 ? "" : semComentarios.slice(i, f + etiqueta.length + 3);
};

const colapsar = (t: string): string => t.replace(/\s+/g, " ");
const nomeDe = (assinatura: string): string => assinatura.slice(0, assinatura.indexOf("("));

const TIPOS_DE_ANTES = ["criado", "alterado", "desativado", "reativado", "ligado", "desligado", "ocupacao_corrigida", "requisitado", "regressado", "situacao"];

describe(`migration ${nome}`, () => {
  it("existe, tem o carimbo certo (um só ficheiro, depois da última aplicada no remoto) e o nome não leva «ativo»", () => {
    expect(bytes.length).toBeGreaterThan(0);
    expect(nome).not.toMatch(/ativo/);
    expect(readdirSync(pasta).filter((f) => f.startsWith("20270133100000_"))).toEqual([nome]);
    // A última aplicada no remoto é a 20270133000000 (alertas; lido em schema_migrations a 30/11).
    expect(nome.slice(0, 14) > "20270133000000").toBe(true);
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

  it("o cabeçalho diz que é só da base de RH, que entra junto com o código, e não toca no supervisor de obra nem no SMS", () => {
    expect(bruto).toMatch(/Só base de RH/);
    expect(bruto).toMatch(/junto com o c[óo]digo/i);
    expect(bruto).not.toContain("20270130500000");
    expect(bruto).not.toMatch(/supervisor_de_obra/);
    expect(bruto).not.toMatch(/_shared/);
  });

  it("é uma só transação, com lock_timeout, sem tabelas nem sequências novas e sem mexer em nada que já exista além da CHECK dos tipos de evento", () => {
    expect(sql.match(/\bBEGIN;/g)).toHaveLength(1);
    expect(sql.match(/\bCOMMIT;/g)).toHaveLength(1);
    expect(sql).toMatch(/SET LOCAL lock_timeout = '5s'/);
    for (const proibido of [
      /CREATE TABLE/, /CREATE SEQUENCE/, /DROP TABLE/, /DROP COLUMN/, /DROP POLICY/, /DROP FUNCTION/, /CREATE POLICY/, /CREATE OR REPLACE FUNCTION/, /CREATE (OR REPLACE )?VIEW/,
      /GRANT [A-Z, ]+ ON TABLE/, /DELETE FROM/, /TRUNCATE/, /ALTER TABLE public\.ativo\b/, /EXPLAIN ANALYZE/i, /cron\./, /UPDATE public\.ativo\b/,
    ]) {
      expect(sql).not.toMatch(proibido);
    }
    // O único DROP é o da CHECK dos tipos de evento, para a alargar com a avaria.
    expect(sql.match(/\bDROP [A-Z]+/g)).toEqual(["DROP CONSTRAINT"]);
    expect(sql).toContain("ALTER TABLE public.ativo_eventos DROP CONSTRAINT ativo_eventos_tipo_valido;");
    // Nada de GRANT a anon, nem a service_role, nem a PUBLIC.
    expect(sql).not.toMatch(/GRANT [^;]* TO (PUBLIC|anon|service_role)/);
  });

  it("decisões do dono: NENHUM email (nem envio agendado) e nenhuma permissão nova (usam-se as que já existem)", () => {
    expect(sql).not.toMatch(/e-?mail|smtp|resend|net\.http|http_post|pg_net|sendgrid|send_?mail|scheduled_emails/i);
    expect(sql).not.toMatch(/INSERT INTO public\.anew_(permissions|role_permissions)/);
    expect(sql).not.toMatch(/UPDATE public\.anew_(permissions|role_permissions)/);
  });

  it("os RAISE EXCEPTION não usam % (a mensagem concatena-se), e as colunas do catálogo concatenam-se com ::text", () => {
    for (const r of sql.match(/RAISE EXCEPTION USING MESSAGE = [^;]*;/g) ?? []) expect(r).not.toMatch(/(?<!%)%/);
    expect(sql).not.toMatch(/\b(contype|relkind|typtype|prokind|provolatile)\s*\|\|/);
    expect(sql).not.toMatch(/\|\|\s*(contype|relkind|typtype|prokind|provolatile)\b/);
  });

  it("os códigos ATV: só o ATV84 (novo, desta parte) e o ATV33 (o limite de ritmo que já existe nos Ativos); nenhum outro", () => {
    const usados = [...new Set(sql.match(/ATV\d{2}/g) ?? [])].sort();
    expect(usados).toEqual(["ATV33", "ATV84"]);
  });

  it("guardas iniciais: as funções novas ainda não existem; as dependências, as tabelas e as permissões existem; a CHECK dos tipos é a de antes e ainda não conhece a avaria", () => {
    const g = colapsar(blocoDo("guardas"));
    expect(g).not.toBe("");
    for (const f of [MEUS, AVARIA].map(nomeDe)) expect(g, f).toContain(`'${f}'`);
    for (const dep of [
      "public.hr_pessoa_do_utilizador(uuid, uuid)", "public.patrimonio_pode(uuid, text)", "public.patrimonio_destinatarios(uuid[], text[])",
      "public.patrimonio_notificar(uuid, uuid, text, text, uuid, text, text, text, jsonb, text)", "public.ativos_hoje()", "public.has_anew_permission_in_org(uuid, text, uuid)",
    ]) {
      expect(g, dep).toContain(`to_regprocedure('${dep}') IS NULL`);
    }
    for (const t of [
      "ativo", "ativo_eventos", "pessoas", "pessoas_contas", "pessoas_equipamentos", "pessoas_documentos", "licenca", "licenca_lugar", "linha_comunicacao", "linha_atribuicao",
      "fleet_assignments", "fleet_drivers", "fleet_vehicles", "viatura_patrimonio", "suppliers", "anew_users", "notifications",
    ]) {
      expect(g, t).toContain(`'public.${t}'`);
    }
    // As permissões de que depende existem e nenhuma é criada aqui.
    for (const p of ["hr.pessoas.view.own", "ativos.edit", "suppliers.view", "hr.pessoas.retribuicao.view"]) expect(g, p).toContain(`'${p}'`);
    expect(g).toContain("v_n <> 4");
    // O índice anti-duplicado das notificações e a CHECK dos tipos como estão.
    expect(g).toContain("notifications_dedup");
    expect(g).toContain("ativo_eventos_tipo_valido");
    expect(g).toContain("position('situacao' IN v_def) = 0");
    expect(g).toContain("position('avaria' IN v_def) > 0");
  });
});

describe("a CHECK dos tipos de evento (ativo_eventos_tipo_valido)", () => {
  const alterar = /ALTER TABLE public\.ativo_eventos ADD CONSTRAINT ativo_eventos_tipo_valido CHECK \(tipo IN \(([^)]*)\)\);/.exec(sql);
  const lista = (alterar?.[1] ?? "").split(",").map((x) => x.trim().replace(/'/g, ""));

  it("copia os dez tipos que lá estão (pela mesma ordem) e acrescenta a avaria no fim", () => {
    expect(alterar).not.toBeNull();
    expect(lista).toEqual([...TIPOS_DE_ANTES, "avaria"]);
  });

  it("a conferência final prova os onze tipos e que as outras três CHECK do histórico (campos, ligação coerente, nota) continuam todas lá", () => {
    const c = colapsar(blocoDo("conferir"));
    expect(c).toContain("ativo_eventos_tipo_valido");
    for (const tipo of [...TIPOS_DE_ANTES, "avaria"]) expect(c, tipo).toContain(`'${tipo}'`);
    expect(c).toMatch(/k\.contype::text = 'c'/);
    expect(c).toContain("v_n <> 4");
  });
});

describe(`${MEUS}: os equipamentos de quem chama`, () => {
  const c = corpo(nomeDe(MEUS));
  const colapsado = colapsar(c);

  it("é SECURITY DEFINER, STABLE, com search_path vazio, só recebe a organização (nunca a pessoa) e devolve jsonb", () => {
    expect(c).not.toBe("");
    expect(colapsado).toContain("CREATE FUNCTION public.rpc_patrimonio_meus(p_organization_id uuid)");
    expect(colapsado).toContain("RETURNS jsonb");
    expect(colapsado).toMatch(/\bSTABLE\b/);
    expect(colapsado).toContain("SECURITY DEFINER");
    expect(colapsado).toContain("SET search_path = ''");
    expect(colapsado).not.toMatch(/p_pessoa/);
  });

  it("exige hr.pessoas.view.own (e só ela) ANTES de ler qualquer coisa, com 42501", () => {
    const iPermissao = colapsado.indexOf("'hr.pessoas.view.own'");
    expect(iPermissao).toBeGreaterThan(0);
    expect(colapsado.indexOf("FROM public.")).toBeGreaterThan(iPermissao);
    expect(colapsado).toMatch(/RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501'/);
    // Nenhuma outra permissão dá acesso à lista de quem chama; as duas de leitura de fornecedores só decidem o nome do operador.
    const permissoes = [...new Set([...colapsado.matchAll(/'((?:hr|ativos|fleet|suppliers)\.[a-z_.]+)'/g)].map((m) => m[1]))].sort();
    expect(permissoes).toEqual(["ativos.edit", "hr.pessoas.view.own", "suppliers.view"]);
  });

  it("a pessoa vem da conta de quem chama (hr_pessoa_do_utilizador com auth.uid()), e sem ficha devolve tem_ficha falso e listas vazias", () => {
    expect(colapsado).toContain("public.hr_pessoa_do_utilizador(v_uid, p_organization_id)");
    expect(colapsado).toContain("auth.uid()");
    expect(colapsado).toMatch(/jsonb_build_object\('tem_ficha', false, 'ativos', '\[\]'::jsonb, 'licencas', '\[\]'::jsonb, 'linhas', '\[\]'::jsonb, 'viaturas', '\[\]'::jsonb\)/);
    expect(colapsado).toContain("'tem_ficha', true");
  });

  it("cada tabela lida filtra pela organização e pela pessoa de quem chama (não há leitura da organização inteira)", () => {
    for (const filtro of [
      "pe.organization_id = p_organization_id AND pe.pessoa_id = v_pessoa AND pe.estado = 'atribuido'",
      "ll.organization_id = p_organization_id AND ll.pessoa_id = v_pessoa AND ll.ate IS NULL",
      "la.organization_id = p_organization_id AND la.pessoa_id = v_pessoa AND la.ate IS NULL",
      "fa.organization_id = p_organization_id AND fd.pessoa_id = v_pessoa",
    ]) {
      expect(colapsado, filtro).toContain(filtro);
    }
    // A viatura só conta depois de começar, e nunca devolvida nem cancelada (as mesmas regras de ativos_itens_por_devolver).
    expect(colapsado).toContain("fa.starts_on <= v_hoje AND fa.returned_on IS NULL AND fa.cancelled_at IS NULL");
    expect(colapsado).toContain("fv.deleted_at IS NULL");
  });

  it("NUNCA devolve custos: nenhuma coluna de valor, renda, mensalidade, preço, fatura, contrato, fidelização ou plano", () => {
    for (const proibida of [
      "valor_compra", "valor_residual", "renda_mensal", "mensalidade", "custo", "preco", "preço", "fatura", "contrato", "fideliza", "plano", "lugares_contratados", "vida_meses",
      "patrimonio_anexo", "licenca_refaturacao", "contrato_inicio", "contrato_fim", "km_contratados", "cartao_combustivel", "via_verde", "gps_imei", "retribuicao", "niss", "iban",
    ]) {
      expect(colapsado.toLowerCase(), proibida).not.toContain(proibida);
    }
    // As chaves que saem são só estas.
    const chaves = [...new Set([...colapsado.matchAll(/'([a-z_]+)', (?:a\.|pe\.|ll\.|la\.|l\.|fa\.|fv\.|vp\.|\(|CASE|v_|true|false|'\[\]')/g)].map((m) => m[1]))].sort();
    expect(chaves).toEqual(["ativos", "codigo", "desde", "descricao", "id", "licencas", "linhas", "matricula", "nome", "num_serie", "numero", "operador", "produto", "termo", "tipo", "tem_ficha", "viaturas"].sort());
  });

  it("o termo só sai como estado (assinado ou por assinar), lido dos documentos DA PRÓPRIA pessoa, ligado ao ativo pelo título e depois da entrega; nunca o conteúdo", () => {
    expect(colapsado).toContain("d.pessoa_id = pe.pessoa_id AND d.organization_id = pe.organization_id AND d.tipo = 'recibo' AND d.deleted_at IS NULL");
    expect(colapsado).toContain("d.estado IN ('a_aguardar_assinatura', 'assinado')");
    expect(colapsado).toContain("d.emitido_em >= pe.created_at");
    expect(colapsado).toMatch(/right\(d\.titulo, length\(' · ' \|\| coalesce\(a\.codigo, a\.nome\)\)\) = ' · ' \|\| coalesce\(a\.codigo, a\.nome\)/);
    expect(colapsado).toContain("'assinado'");
    expect(colapsado).toContain("'por_assinar'");
    expect(colapsado).not.toContain("corpo_html");
    expect(colapsado).not.toContain("ficheiro_caminho");
    expect(colapsado).not.toContain("assinatura_");
  });

  it("o nome do operador de uma linha só sai com suppliers.view ou ativos.edit (decisão do dono), do fornecedor da MESMA organização e não apagado", () => {
    expect(colapsado).toMatch(/v_ver_operador boolean/);
    expect(colapsado).toContain("public.patrimonio_pode(p_organization_id, 'suppliers.view') OR public.patrimonio_pode(p_organization_id, 'ativos.edit')");
    expect(colapsado).toContain("s.id = l.operador_id AND s.organization_id = l.organization_id AND s.deleted_at IS NULL");
    expect(colapsado).toMatch(/CASE WHEN v_ver_operador THEN \(SELECT s\.name FROM public\.suppliers s/);
  });

  it("limita cada lista (200) e ordena com desempate, para a resposta ser sempre a mesma e pequena", () => {
    expect(colapsado.match(/LIMIT 200/g)?.length).toBe(4);
    expect(colapsado).not.toMatch(/ORDER BY [^)]*\)\s*LIMIT 200\s*\)\s*LIMIT/);
  });

  it("o REVOKE explícito (PUBLIC, anon, service_role) e o GRANT EXECUTE só a authenticated; o comentário diz que não leva custos", () => {
    expect(sql).toContain(`REVOKE ALL ON FUNCTION public.${MEUS} FROM PUBLIC, anon, service_role;`);
    expect(sql).toContain(`GRANT EXECUTE ON FUNCTION public.${MEUS} TO authenticated;`);
    const m = new RegExp(`COMMENT ON FUNCTION public\\.${MEUS.replace(/[()]/g, "\\$&")} IS '([^']*)'`).exec(sql);
    expect(m?.[1]).toMatch(/nunca custos/);
    expect(m?.[1]).toContain("20270133100000");
  });
});

describe(`${AVARIA}: o aviso de avaria`, () => {
  const c = corpo(nomeDe(AVARIA));
  const colapsado = colapsar(c);

  it("é SECURITY DEFINER, VOLATILE (escreve), com search_path vazio, com os três argumentos do plano, e devolve jsonb", () => {
    expect(c).not.toBe("");
    expect(colapsado).toContain("CREATE FUNCTION public.rpc_patrimonio_avaria_reportar(p_organization_id uuid, p_ativo_id uuid, p_descricao text)");
    expect(colapsado).toContain("RETURNS jsonb");
    expect(colapsado).not.toMatch(/\bSTABLE\b|\bIMMUTABLE\b/);
    expect(colapsado).toContain("SECURITY DEFINER");
    expect(colapsado).toContain("SET search_path = ''");
  });

  it("exige hr.pessoas.view.own ANTES de ler ou escrever, e a pessoa vem da conta (nunca do pedido)", () => {
    const iPermissao = colapsado.indexOf("'hr.pessoas.view.own'");
    expect(iPermissao).toBeGreaterThan(0);
    expect(colapsado.indexOf("FROM public.")).toBeGreaterThan(iPermissao);
    expect(colapsado.indexOf("INSERT INTO")).toBeGreaterThan(iPermissao);
    expect(colapsado).toMatch(/RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501'/);
    expect(colapsado).toContain("public.hr_pessoa_do_utilizador(v_uid, p_organization_id)");
    expect(colapsado).not.toMatch(/p_pessoa/);
  });

  it("só aceita um ativo ATRIBUÍDO a quem chama (a pessoa da conta, atribuição em curso) e recusa o resto com o ATV84, sem dizer se o ativo existe", () => {
    expect(colapsado).toContain("pe.organization_id = p_organization_id AND pe.ativo_id = p_ativo_id AND pe.pessoa_id = v_pessoa AND pe.estado = 'atribuido'");
    expect(colapsado).toMatch(/IF NOT FOUND THEN RAISE EXCEPTION 'ATV84' USING ERRCODE = 'P0001', DETAIL = '[^']*';/);
    // Sem ficha é o mesmo ATV84 (nada é seu).
    expect(colapsado).toMatch(/IF v_pessoa IS NULL THEN RAISE EXCEPTION 'ATV84'/);
    expect(colapsado.match(/ATV84/g)?.length).toBeGreaterThanOrEqual(3);
  });

  it("a descrição: os caracteres de controlo viram espaços, apara-se, e tem de ter entre 5 e 500 caracteres (ATV84); é o que fica no evento", () => {
    expect(colapsado).toContain("regexp_replace(coalesce(p_descricao, ''), '[[:cntrl:]]+', ' ', 'g')");
    expect(colapsado).toContain("btrim(");
    expect(colapsado).toMatch(/v_desc IS NULL OR length\(v_desc\) < 5 OR length\(v_desc\) > 500/);
    // Respeita a CHECK da coluna nota (aparada, 1 a 500, sem controlo).
    expect(colapsado).toContain("v_desc");
  });

  it("limita o ritmo (20 por hora por utilizador, com trinco próprio, antes de escrever) com o ATV33 que já existe", () => {
    expect(colapsado).toContain("pg_advisory_xact_lock(hashtextextended('patrimonio_avaria:' || v_uid::text, 0))");
    expect(colapsado).toMatch(/ev\.tipo = 'avaria' AND ev\.actor_auth_uid = v_uid AND ev\.em > now\(\) - interval '1 hour'/);
    expect(colapsado).toContain("c_limite constant integer := 20");
    expect(colapsado).toMatch(/IF v_n >= c_limite THEN RAISE EXCEPTION 'ATV33'/);
    expect(colapsado.indexOf("ATV33")).toBeLessThan(colapsado.indexOf("INSERT INTO"));
  });

  it("regista o evento «avaria» no ativo (o actor é o utilizador de quem chama, a nota é a descrição) e NÃO muda o ativo nem a sua situação", () => {
    expect(colapsado).toMatch(/INSERT INTO public\.ativo_eventos \(organization_id, ativo_id, tipo, actor, actor_auth_uid, campos, nota\) VALUES \(p_organization_id, p_ativo_id, 'avaria', NULL, v_uid, '\{\}'::text\[\], v_desc\)/);
    // o ator fica vazio: o histórico do ativo (rpc_ativo_ler) mostra actor_nome a quem tem ativos.edit, mesmo sem a permissão de RH
    expect(colapsado).not.toMatch(/'avaria', v_anew/);
    expect(colapsado).not.toMatch(/UPDATE public\./);
    expect(colapsado).not.toMatch(/\bsituacao\b/);
    expect(colapsado).not.toMatch(/em_reparacao/);
    // Nenhum outro INSERT além do evento (a notificação passa por patrimonio_notificar).
    expect(colapsado.match(/INSERT INTO/g)).toHaveLength(1);
  });

  it("avisa só quem tem ativos.edit (uma notificação por pessoa, nunca quem a reportou), pelo sino, com a ligação ao ativo; sem email", () => {
    expect(colapsado).toContain("public.patrimonio_destinatarios(ARRAY[p_organization_id], ARRAY['ativos.edit'])");
    expect(colapsado).toContain("d.auth_user_id <> v_uid");
    expect(colapsado).toMatch(/public\.patrimonio_notificar\(p_organization_id, r\.auth_user_id, 'patrimonio_avaria_' \|\| v_evento::text, 'patrimonio_ativo', p_ativo_id,/);
    expect(colapsado).toContain("'/ativos?ativo=' || p_ativo_id::text");
    expect(colapsado).toMatch(/'high'\)/);
    // Devolve quantas pessoas foram avisadas (a pessoa que reporta vê se ficou alguém a saber).
    expect(colapsado).toMatch(/'avisados', v_avisados/);
  });

  it("a mensagem leva o código e o nome do ativo e a descrição; o título leva o código", () => {
    expect(colapsado).toContain("p.nome_completo");
    expect(colapsado).toMatch(/'Avaria reportada: ' \|\| /);
  });

  it("o nome de quem reportou só vai a quem tem hr.pessoas.retribuicao.view (a regra do rpc_ativo_ler); aos outros vai o texto sem nome", () => {
    // A decisão é por destinatário, dentro do ciclo, e a falta de resposta da permissão conta como «não pode».
    expect(colapsado).toMatch(/coalesce\(public\.has_anew_permission_in_org\(r\.auth_user_id, 'hr\.pessoas\.retribuicao\.view', p_organization_id\), false\)/);
    expect(colapsado).toMatch(/CASE WHEN v_quem IS NOT NULL AND coalesce\(public\.has_anew_permission_in_org\([^)]*\), false\) THEN v_quem ELSE 'Um colaborador' END \|\| ' reportou uma avaria em '/);
    const iCiclo = colapsado.indexOf("FOR r IN");
    expect(colapsado.indexOf("has_anew_permission_in_org")).toBeGreaterThan(iCiclo);
    // Nenhuma mensagem leva o nome sem passar por essa decisão.
    expect(colapsado.match(/v_quem/g)?.length).toBeLessThanOrEqual(4);
    expect(colapsado).not.toMatch(/coalesce\(v_quem, 'Um colaborador'\)/);
  });

  it("cada avaria tem a sua notificação: o tipo leva o id do evento (a chave do notifications_dedup deixa de coincidir), e o evento é lido do INSERT", () => {
    expect(colapsado).toMatch(/INSERT INTO public\.ativo_eventos \([^)]*\) VALUES \([^)]*\) RETURNING id INTO v_evento;/);
    expect(colapsado).toContain("v_evento bigint");
    // O tipo antigo, igual para todas as avarias do mesmo ativo, já não se usa (a segunda tirava a primeira do sino).
    expect(colapsado).not.toContain("'patrimonio_avaria',");
    // Os outros alertas não mudam: esta migration não redefine patrimonio_notificar.
    expect(sql).not.toMatch(/FUNCTION public\.patrimonio_notificar\(/);
    expect(sql.match(/patrimonio_notificar/g)?.length).toBeGreaterThan(0);
  });

  it("o REVOKE explícito (PUBLIC, anon, service_role) e o GRANT EXECUTE só a authenticated", () => {
    expect(sql).toContain(`REVOKE ALL ON FUNCTION public.${AVARIA} FROM PUBLIC, anon, service_role;`);
    expect(sql).toContain(`GRANT EXECUTE ON FUNCTION public.${AVARIA} TO authenticated;`);
    const m = new RegExp(`COMMENT ON FUNCTION public\\.${AVARIA.replace(/[()]/g, "\\$&")} IS '([^']*)'`).exec(sql);
    expect(m?.[1]).toMatch(/não muda a situação/);
    expect(m?.[1]).toContain("20270133100000");
  });
});

describe("a conferência final", () => {
  const c = colapsar(blocoDo("conferir"));

  it("existe, e prova os direitos das duas RPC: authenticated pode, anon e service_role não; uma só função de cada nome", () => {
    expect(c).not.toBe("");
    for (const fn of [MEUS, AVARIA]) expect(c, fn).toContain(`'public.${fn}'`);
    expect(c).toMatch(/has_function_privilege\('authenticated', p\.oid, 'EXECUTE'\)/);
    expect(c).toMatch(/NOT has_function_privilege\('anon', p\.oid, 'EXECUTE'\) AND NOT has_function_privilege\('service_role', p\.oid, 'EXECUTE'\)/);
    expect(c).toContain("p.prosecdef");
    expect(c).toContain("'search_path=\"\"' = ANY (p.proconfig)");
    for (const f of ["rpc_patrimonio_meus", "rpc_patrimonio_avaria_reportar"]) expect(c, f).toContain(`'${f}'`);
    expect(c).toMatch(/existe ' \|\| v_n::text \|\| ' vezes/);
  });

  it("prova que nenhuma tabela nem sequência nasceu (não há grants por omissão para limpar) e que as colunas que a avaria escreve e lê existem", () => {
    for (const col of ["organization_id", "ativo_id", "tipo", "actor", "actor_auth_uid", "campos", "nota", "pessoa_id", "estado", "created_at", "nome_completo"]) {
      expect(c, col).toContain(`'${col}'`);
    }
  });

  it("corre a leitura dos equipamentos como um utilizador real que tem a permissão e uma ficha ligada (só lê), e confere que a resposta não traz nenhuma chave de custo", () => {
    expect(c).toContain("set_config('request.jwt.claim.sub'");
    expect(c).toContain("set_config('request.jwt.claims'");
    expect(c).toContain("public.rpc_patrimonio_meus(");
    expect(c).toMatch(/v_resp \? 'tem_ficha'/);
    // Sem utilizador assim, a prova não corre (não é erro): a migration não depende de dados.
    expect(c).toMatch(/IF v_uid IS NOT NULL THEN/);
    // A prova nunca escreve: a avaria não se chama aqui (escreve eventos e notificações).
    expect(c).not.toMatch(/PERFORM public\.rpc_patrimonio_avaria_reportar/);
  });

  it("termina com o recarregamento do esquema do PostgREST, e a migration acaba em COMMIT", () => {
    expect(sql).toContain("NOTIFY pgrst, 'reload schema';");
    expect(sql.trim().endsWith("COMMIT;")).toBe(true);
  });
});
