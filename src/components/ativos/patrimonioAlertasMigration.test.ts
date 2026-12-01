/**
 * @vitest-environment node
 */
// 30/11, parte P8 do plano dos Ativos: a migration 20270133000000 (os alertas do património: renovações de licenças, lugares livres, fim de contrato das viaturas, inspeção,
// seguro, revisão, garantia, e quem saiu com itens por devolver) lida como TEXTO, antes de qualquer push. Confere: CRLF por bytes 0x0D, uma só transação, a tabela de rasto
// (RLS FORCE sem políticas e sem grants, índice único anti-duplicado), o REVOKE explícito em tudo o que nasce (o pg_default_acl dá ALL/EXECUTE a anon, authenticated e
// service_role), a rotina diária SÓ do postgres (nunca de authenticated), cada marco isolado num sub-bloco (uma falha não desfaz os outros), a tarefa pg_cron criada uma só
// vez com guarda, NENHUM email (decisão do dono: só o sino e o ecrã), nenhuma permissão nova (decisão do dono: só ao Super Admin) e nenhum custo no que o ecrã lê.
// Erros de tipo do SQL só se apanham a correr (o push é atómico): aqui só se confere o texto.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// O nome não leva «ativo»: os testes das migrations de Ativos fecham a lista dos ficheiros que o têm.
const nome = "20270133000000_patrimonio_alertas.sql";
const pasta = resolve(process.cwd(), "supabase/migrations");
const caminho = resolve(pasta, nome);
const bytes = existsSync(caminho) ? readFileSync(caminho) : Buffer.alloc(0);
const bruto = bytes.toString("utf8");
// Sem comentários, mas com as linhas e os espaços como estão.
const semComentarios = bruto.split(/\r?\n/).map((l) => l.replace(/--.*$/, "")).join("\n");
// Sem comentários e com os espaços colapsados (para as frases de SQL).
const sql = semComentarios.replace(/\s+/g, " ");

const MARCOS = [
  "renovacao_60", "renovacao_15", "renovacao_atrasada", "lugares_livres_30", "viatura_fim_90", "viatura_fim_30",
  "inspecao_30", "seguro_30", "revisao_30", "garantia_30", "inativo_com_itens", "inativo_semanal",
] as const;
const INTERNAS = [
  "patrimonio_perms_do_marco(text)",
  "patrimonio_destinatarios(uuid[], text[])",
  "patrimonio_notificar(uuid, uuid, text, text, uuid, text, text, text, jsonb, text)",
  "patrimonio_aviso_texto(text, text, integer, integer, date)",
  "patrimonio_alvos(date, text, uuid)",
  "patrimonio_renovar_automaticas(date)",
  "patrimonio_emitir_marco(date, text)",
  "patrimonio_rotina_diaria(date)",
];
const RPC = "rpc_patrimonio_alertas(uuid)";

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

/** Um bloco DO (do `DO $x$` ao seu fecho). */
const blocoDo = (etiqueta: string): string => {
  const i = semComentarios.indexOf(`DO $${etiqueta}$`);
  if (i < 0) return "";
  const f = semComentarios.indexOf(`$${etiqueta}$;`, i + 10);
  return f < 0 ? "" : semComentarios.slice(i, f + etiqueta.length + 3);
};

const colapsar = (t: string): string => t.replace(/\s+/g, " ");
const ocorrencias = (texto: string, parte: string): number => (parte === "" ? 0 : texto.split(parte).length - 1);
const nomeDe = (assinatura: string): string => assinatura.slice(0, assinatura.indexOf("("));

describe(`migration ${nome}`, () => {
  it("existe, tem o carimbo certo (um só ficheiro, depois da última aplicada no remoto) e o nome não leva «ativo»", () => {
    expect(bytes.length).toBeGreaterThan(0);
    expect(nome).not.toMatch(/ativo/);
    expect(readdirSync(pasta).filter((f) => f.startsWith("20270133000000_"))).toEqual([nome]);
    // A última aplicada no remoto é a 20270132900000 (lido em schema_migrations a 30/11).
    expect(nome.slice(0, 14) > "20270132900000").toBe(true);
  });

  it("usa CRLF em todas as linhas (contado por bytes 0x0D)", () => {
    let lf = 0;
    let cr = 0;
    for (const b of bytes) {
      if (b === 0x0a) lf++;
      if (b === 0x0d) cr++;
    }
    expect(lf).toBeGreaterThan(300);
    expect(cr).toBe(lf);
  });

  it("o cabeçalho diz que é só da base de RH, que entra junto com o código, e não toca no supervisor de obra nem no SMS", () => {
    expect(bruto).toMatch(/Só base de RH/);
    expect(bruto).toMatch(/junto com o c[óo]digo/i);
    expect(bruto).not.toContain("20270130500000");
    expect(bruto).not.toMatch(/supervisor_de_obra/);
    expect(bruto).not.toMatch(/_shared/);
  });

  it("é uma só transação, com lock_timeout, e sem apagar nem refazer nada além da CHECK do histórico", () => {
    expect(sql.match(/\bBEGIN;/g)).toHaveLength(1);
    expect(sql.match(/\bCOMMIT;/g)).toHaveLength(1);
    expect(sql).toMatch(/SET LOCAL lock_timeout = '5s'/);
    for (const proibido of [
      /DROP TABLE/, /DROP COLUMN/, /DROP POLICY/, /DROP FUNCTION/, /CREATE POLICY/, /CREATE OR REPLACE FUNCTION/, /CREATE (OR REPLACE )?VIEW/,
      /GRANT [A-Z, ]+ ON TABLE/, /DELETE FROM/, /TRUNCATE TABLE/, /ALTER TABLE public\.ativo\b/, /EXPLAIN ANALYZE/i, /cron\.unschedule/,
    ]) {
      expect(sql).not.toMatch(proibido);
    }
    // O único DROP é o da CHECK dos tipos de evento, para a alargar com a renovação automática.
    expect(sql.match(/\bDROP [A-Z]+/g)).toEqual(["DROP CONSTRAINT"]);
    expect(sql).toContain("ALTER TABLE public.patrimonio_eventos DROP CONSTRAINT patrimonio_eventos_tipo;");
    // Nada de GRANT a anon, nem a service_role, nem a PUBLIC.
    expect(sql).not.toMatch(/GRANT [^;]* TO (PUBLIC|anon|service_role)/);
  });

  it("decisão do dono: NENHUM email (nem envio agendado) e nenhuma permissão nova (só se usam as que já existem)", () => {
    expect(sql).not.toMatch(/e-?mail|smtp|resend|net\.http|http_post|pg_net|sendgrid|send_?mail/i);
    expect(sql).not.toMatch(/INSERT INTO public\.anew_(permissions|role_permissions)/);
    expect(sql).not.toMatch(/UPDATE public\.anew_(permissions|role_permissions)/);
  });

  it("os RAISE EXCEPTION não usam % (a mensagem concatena-se), e as colunas do catálogo concatenam-se com ::text", () => {
    for (const r of sql.match(/RAISE EXCEPTION [^;]*;/g) ?? []) expect(r).not.toMatch(/(?<!%)%/);
    expect(sql).not.toMatch(/\b(contype|relkind|typtype|prokind|provolatile)\s*\|\|/);
    expect(sql).not.toMatch(/\|\|\s*(contype|relkind|typtype|prokind|provolatile)\b/);
    // Cada RAISE WARNING leva tantos argumentos quantos os % da mensagem.
    for (const r of sql.match(/RAISE WARNING '[^']*'(, [^;]*)?;/g) ?? []) {
      const mensagem = /RAISE WARNING '([^']*)'/.exec(r)?.[1] ?? "";
      const pedidos = (mensagem.match(/(?<!%)%(?!%)/g) ?? []).length;
      const dados = r.slice(r.indexOf(`'${mensagem}'`) + mensagem.length + 2).split(/,\s*(?=[A-Za-z_])/).filter((x) => x.trim() !== "" && x.trim() !== ";").length;
      expect(dados, r).toBe(pedidos);
    }
  });

  it("não usa códigos ATV novos (as recusas de permissão são 42501 e o resto é interno à rotina)", () => {
    expect(sql).not.toMatch(/ATV\d{2}/);
  });

  it("guardas iniciais: a tabela, as funções e a tarefa ainda não existem; as dependências, as permissões e o pg_cron existem; a CHECK do histórico é a esperada", () => {
    const g = colapsar(blocoDo("guardas"));
    expect(g).not.toBe("");
    expect(g).toContain("to_regclass('public.patrimonio_aviso') IS NOT NULL");
    for (const f of [...INTERNAS, RPC].map(nomeDe)) expect(g, f).toContain(`'${f}'`);
    for (const dep of [
      "public.patrimonio_licenca_em_uso(uuid)", "public.ativos_hoje()", "public.ativos_itens_por_devolver(uuid, uuid)", "public.patrimonio_pode(uuid, text)",
      "public.has_anew_permission_in_org(uuid, text, uuid)", "public.fn_fleet_can(uuid, text)",
    ]) {
      expect(g, dep).toContain(`to_regprocedure('${dep}') IS NULL`);
    }
    for (const t of ["licenca", "viatura_patrimonio", "fleet_vehicles", "fleet_compliance", "ativo", "ativo_prazo", "pessoas", "pessoas_contas", "anew_users", "anew_memberships", "anew_role_permissions", "notifications", "patrimonio_eventos"]) {
      expect(g, t).toContain(`'public.${t}'`);
    }
    // O pg_cron tem de estar instalado e a tarefa nova ainda não existe (pára, não a refaz).
    expect(g).toContain("to_regclass('cron.job') IS NULL");
    expect(g).toMatch(/FROM cron\.job j WHERE j\.jobname = 'patrimonio-rotina-diaria'/);
    // As permissões de que os alertas dependem existem e nenhuma é criada aqui.
    for (const p of ["ativos.view", "ativos.edit", "ativos.licencas.view", "ativos.licencas.edit", "fleet.view", "fleet.manage", "hr.pessoas.vinculos.edit"]) expect(g, p).toContain(`'${p}'`);
    // O índice anti-duplicado das notificações e a CHECK do histórico como estão.
    expect(g).toContain("notifications_dedup");
    expect(g).toContain("patrimonio_eventos_tipo");
    expect(g).toContain("linha_aparelho_alterado");
    expect(g).toContain("licenca_renovada");
  });
});

describe("a tabela de rasto patrimonio_aviso", () => {
  const t = colapsar(tabela("patrimonio_aviso"));

  it("tem as colunas do plano e as CHECK de lista fechada (alvo, marco, estado)", () => {
    expect(t).not.toBe("");
    expect(t).toMatch(/organization_id uuid NOT NULL REFERENCES public\.anew_organizations\(id\)/);
    expect(t).toMatch(/\balvo_tipo text NOT NULL\b/);
    expect(t).toMatch(/\balvo_id uuid NOT NULL\b/);
    expect(t).toMatch(/\bmarco text NOT NULL\b/);
    expect(t).toMatch(/\breferencia date NOT NULL\b/);
    expect(t).toMatch(/\bdestinatario_user_id uuid\b/);
    expect(t).toMatch(/\bestado text NOT NULL\b/);
    expect(t).toMatch(/\bnotification_id uuid\b/);
    expect(t).toMatch(/\bem timestamptz NOT NULL DEFAULT now\(\)/);
    expect(t).toContain("CHECK (alvo_tipo IN ('licenca', 'viatura', 'ativo', 'pessoa'))");
    expect(t).toContain("CHECK (estado IN ('enviado', 'sem_destinatario', 'falhou'))");
    const marcosCheck = /CHECK \(marco IN \(([^)]*)\)\)/.exec(t)?.[1] ?? "";
    expect(marcosCheck.split(",").map((x) => x.trim().replace(/'/g, ""))).toEqual([...MARCOS]);
    // Sem destinatário se e só se o estado o diz.
    expect(t).toContain("(estado = 'sem_destinatario') = (destinatario_user_id IS NULL)");
  });

  it("o índice único anti-duplicado cobre alvo, marco, referência e destinatário (o nulo conta como um só)", () => {
    expect(sql).toMatch(/CREATE UNIQUE INDEX patrimonio_aviso_unico ON public\.patrimonio_aviso \(alvo_tipo, alvo_id, marco, referencia, coalesce\(destinatario_user_id, '00000000-0000-0000-0000-000000000000'::uuid\)\)/);
  });

  it("RLS ligada e FORCE, nenhuma política, REVOKE ALL a PUBLIC, anon, authenticated e service_role, nenhuma sequência", () => {
    expect(sql).toContain("ALTER TABLE public.patrimonio_aviso ENABLE ROW LEVEL SECURITY;");
    expect(sql).toContain("ALTER TABLE public.patrimonio_aviso FORCE ROW LEVEL SECURITY;");
    expect(sql).toContain("REVOKE ALL ON TABLE public.patrimonio_aviso FROM PUBLIC, anon, authenticated, service_role;");
    expect(sql).not.toMatch(/CREATE POLICY/);
    expect(sql).not.toMatch(/CREATE SEQUENCE|bigserial|serial\b|GENERATED [A-Z ]+ AS IDENTITY/);
    const m = /COMMENT ON TABLE public\.patrimonio_aviso IS '([^']*)'/.exec(sql);
    expect(m).not.toBeNull();
    expect(m?.[1]).toMatch(/sem políticas e sem grants/);
    expect(m?.[1]).toContain("20270133000000");
  });

  it("o histórico das licenças aceita o evento novo da renovação automática (a CHECK copia a lista que lá está e acrescenta licenca_renovada)", () => {
    expect(sql).toContain("ALTER TABLE public.patrimonio_eventos DROP CONSTRAINT patrimonio_eventos_tipo;");
    const novo = /ALTER TABLE public\.patrimonio_eventos ADD CONSTRAINT patrimonio_eventos_tipo CHECK \(tipo IN \(([^)]*)\)\)/.exec(sql)?.[1] ?? "";
    const tipos = novo.split(",").map((x) => x.trim().replace(/'/g, ""));
    expect(tipos).toEqual([
      "licenca_criada", "licenca_alterada", "licenca_cancelada", "lugar_atribuido", "lugar_libertado", "lugar_reatribuido", "refaturacao_alterada",
      "linha_criada", "linha_alterada", "linha_cancelada", "linha_atribuida", "linha_devolvida", "linha_reatribuida", "linha_aparelho_alterado", "licenca_renovada",
    ]);
    // A regra de quem é o dono do evento (linha_id) e a lista de campos não se mexem: licenca_renovada é de licença.
    expect(sql).not.toMatch(/patrimonio_eventos_tipo_dono|patrimonio_eventos_campos/);
  });
});

describe("as funções internas", () => {
  it("nenhuma fica executável por ninguém de fora (REVOKE ALL a PUBLIC, anon, authenticated e service_role) e nenhuma leva GRANT", () => {
    for (const f of INTERNAS) {
      expect(sql, f).toContain(`REVOKE ALL ON FUNCTION public.${f} FROM PUBLIC, anon, authenticated, service_role;`);
      expect(sql, f).not.toMatch(new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${nomeDe(f)}\\(`));
    }
  });

  it("todas têm search_path vazio e as que escrevem ou lêem para lá do chamador são SECURITY DEFINER", () => {
    for (const f of INTERNAS) {
      const c = colapsar(corpo(nomeDe(f)));
      expect(c, f).not.toBe("");
      expect(c, f).toContain("SET search_path = ''");
    }
    for (const f of ["patrimonio_notificar", "patrimonio_renovar_automaticas", "patrimonio_emitir_marco", "patrimonio_rotina_diaria"]) {
      expect(colapsar(corpo(f)), f).toContain("SECURITY DEFINER");
    }
  });

  it("a notificação vai para o SINO (kind notification, tipo patrimonio_<marco>) e resolve a anterior do mesmo tipo, alvo e utilizador por causa da notifications_dedup", () => {
    const f = colapsar(corpo("patrimonio_notificar"));
    expect(f).toMatch(/UPDATE public\.notifications n SET is_resolved = true, resolved_at = now\(\), resolved_reason = 'substituido' WHERE n\.type = p_type AND n\.entity_id = p_entity_id AND n\.user_id = p_user_id AND n\.is_resolved = false/);
    expect(f).toMatch(/INSERT INTO public\.notifications \(user_id, type, title, message, link, data, organization_id, entity_type, entity_id, priority, kind\)/);
    // O sino só lê kind = 'notification': com 'alert' o aviso não apareceria.
    expect(f).toMatch(/'notification'\s*\)\s*RETURNING id INTO v_id/);
    expect(f).not.toContain("'alert'");
    expect(f).toContain("RETURN v_id");
  });

  it("quem recebe: os membros ativos com a permissão do marco (nunca clientes), por organização e numa só consulta", () => {
    const f = colapsar(corpo("patrimonio_destinatarios"));
    expect(f).toMatch(/FROM public\.anew_memberships am JOIN public\.anew_users au ON au\.id = am\.user_id AND au\.deleted_at IS NULL JOIN public\.anew_role_permissions arp ON arp\.role_id = am\.role_id AND arp\.permission_code = ANY \(p_perms\)/);
    expect(f).toMatch(/am\.organization_id = ANY \(p_orgs\) AND am\.status = 'active' AND am\.role_is_client IS NOT TRUE AND au\.auth_user_id IS NOT NULL/);
  });

  it("a permissão de cada marco: licenças ativos.licencas.edit, viaturas fleet.manage, ativos ativos.edit, saídas hr.pessoas.vinculos.edit", () => {
    const f = colapsar(corpo("patrimonio_perms_do_marco"));
    expect(f).toContain("IMMUTABLE");
    expect(f).toMatch(/WHEN p_marco IN \('renovacao_60', 'renovacao_15', 'renovacao_atrasada', 'lugares_livres_30'\) THEN ARRAY\['ativos\.licencas\.edit'\]/);
    expect(f).toMatch(/WHEN p_marco IN \('viatura_fim_90', 'viatura_fim_30', 'inspecao_30', 'seguro_30'\) THEN ARRAY\['fleet\.manage'\]/);
    expect(f).toMatch(/WHEN p_marco IN \('revisao_30', 'garantia_30'\) THEN ARRAY\['ativos\.edit'\]/);
    expect(f).toMatch(/WHEN p_marco IN \('inativo_com_itens', 'inativo_semanal'\) THEN ARRAY\['hr\.pessoas\.vinculos\.edit'\]/);
    for (const m of MARCOS) expect(f, m).toContain(`'${m}'`);
  });

  it("o texto dos avisos traz um título e uma mensagem por marco, a ligação certa, e nenhum valor em euros nem custo", () => {
    const f = colapsar(corpo("patrimonio_aviso_texto"));
    expect(f).toContain("STABLE");
    for (const m of MARCOS) expect(f, m).toContain(`'${m}'`);
    expect(f).toContain("'/ativos?aba=licencas'");
    // As viaturas levam à Frota (quem as gere tem fleet.manage, não necessariamente ativos.view): o contrato às viaturas, a inspeção e o seguro aos documentos.
    expect(f).toContain("'/frota/viaturas'");
    expect(f).toContain("'/frota/documentos'");
    expect(f).not.toContain("'/ativos?aba=viaturas'");
    expect(f).toContain("'/ativos?aba=saidas'");
    expect(f).toContain("'/ativos'");
    expect(f).not.toMatch(/€|EUR|custo|mensalidade|renda|pre[çc]o|valor/i);
    for (const chave of ["'titulo'", "'mensagem'", "'link'", "'prioridade'"]) expect(f, chave).toContain(chave);
  });
});

describe("a escolha dos alvos de cada marco", () => {
  const f = colapsar(corpo("patrimonio_alvos"));

  it("devolve a organização, o alvo, a referência, o nome, os dias e a contagem, e aceita uma organização para a leitura do ecrã (sem varrer as outras)", () => {
    expect(f).not.toBe("");
    expect(f).toContain("STABLE");
    expect(f).toMatch(/RETURNS TABLE \(organization_id uuid, alvo_tipo text, alvo_id uuid, referencia date, nome text, dias integer, n integer, responsavel_id uuid\)/);
    // Cada ramo filtra pela organização pedida (nulo = todas, só a rotina).
    expect(ocorrencias(f, "p_org IS NULL OR")).toBeGreaterThanOrEqual(7);
    for (const m of MARCOS) expect(f, m).toContain(`'${m}'`);
  });

  it("as licenças: renovação a 60 (16 a 60 dias) e a 15 (0 a 15), em atraso só sem renovação automática; lugares livres pela regra única de lugares em uso", () => {
    expect(f).toMatch(/WHEN 'renovacao_60' THEN l\.proxima_renovacao - p_hoje BETWEEN 16 AND 60/);
    expect(f).toMatch(/WHEN 'renovacao_15' THEN l\.proxima_renovacao - p_hoje BETWEEN 0 AND 15/);
    expect(f).toMatch(/ELSE NOT l\.renovacao_automatica AND l\.proxima_renovacao < p_hoje END/);
    expect(f).toContain("l.estado = 'ativa'");
    expect(f).toContain("public.patrimonio_licenca_em_uso(l.id)");
    expect(f).toMatch(/l\.modelo IN \('por_utilizador', 'por_dispositivo'\)/);
    expect(f).toContain("l.lugares_contratados > u.n");
    // Livres há mais de 30 dias: a licença existe há mais de 30 dias (Europe/Lisbon), e a referência é o mês (um aviso por mês).
    expect(f).toMatch(/AT TIME ZONE 'Europe\/Lisbon'\)::date <= p_hoje - 30/);
    expect(f).toContain("date_trunc('month', p_hoje::timestamp)::date");
  });

  it("as viaturas: fim de contrato a 90 (31 a 90) e a 30 (0 a 30); inspeção e seguro em vigor, não isentos, a 30; só viaturas vivas e que não estão inativas nem vendidas", () => {
    expect(f).toMatch(/WHEN 'viatura_fim_90' THEN vp\.contrato_fim - p_hoje BETWEEN 31 AND 90 ELSE vp\.contrato_fim - p_hoje BETWEEN 0 AND 30 END/);
    expect(f).toMatch(/c\.is_current AND coalesce\(c\.is_exempt, false\) = false/);
    expect(f).toMatch(/c\.kind = CASE p_marco WHEN 'inspecao_30' THEN 'inspection' ELSE 'insurance' END/);
    expect(f).toMatch(/c\.valid_until - p_hoje BETWEEN 0 AND 30/);
    expect(ocorrencias(f, "v.deleted_at IS NULL AND v.status NOT IN ('inactive', 'sold')")).toBe(2);
  });

  it("os ativos: a revisão é o último registo do histórico dos prazos (tipo revisao) a 30 dias, e a garantia a 30 dias, só de ativos que continuam ativos", () => {
    expect(f).toMatch(/z\.tipo = 'revisao' ORDER BY z\.created_at DESC, z\.id DESC LIMIT 1/);
    expect(f).toMatch(/pz\.proximo_em - p_hoje BETWEEN 0 AND 30/);
    expect(f).toMatch(/a\.garantia_ate - p_hoje BETWEEN 0 AND 30/);
    expect(ocorrencias(f, "a.estado = 'ativo'")).toBeGreaterThanOrEqual(2);
  });

  it("quem saiu: no dia seguinte (janela de 7 dias para recuperar uma rotina falhada) e depois às segundas; as contagens vêm dos itens por devolver", () => {
    expect(f).toMatch(/WHEN 'inativo_com_itens' THEN p_hoje - p\.data_saida BETWEEN 1 AND 7/);
    expect(f).toMatch(/ELSE \(extract\(isodow FROM p_hoje\) = 1 AND p_hoje - p\.data_saida > 1\) END/);
    expect(f).toContain("public.ativos_itens_por_devolver(");
    expect(f).toContain("p.data_saida IS NOT NULL");
    expect(f).toContain("p.deleted_at IS NULL");
  });

  it("nenhum ramo lê custos, valores nem dados de contacto (só ids, nomes e datas)", () => {
    expect(f).not.toMatch(/custo_unitario|valor_compra|mensalidade|renda_mensal|monthly_rent|amount|email|telefone|cofre/);
  });
});

describe("a rotina diária", () => {
  const f = colapsar(corpo("patrimonio_rotina_diaria"));
  const e = colapsar(corpo("patrimonio_emitir_marco"));

  it("recebe o dia (por omissão o de Lisboa), avança as renovações automáticas ANTES dos alertas e corre os doze marcos pela ordem do plano", () => {
    expect(f).toMatch(/CREATE FUNCTION public\.patrimonio_rotina_diaria\(p_hoje date DEFAULT public\.ativos_hoje\(\)\)/);
    expect(f).toMatch(/RETURNS jsonb/);
    const ordem = f.indexOf("patrimonio_renovar_automaticas(p_hoje)");
    expect(ordem).toBeGreaterThan(0);
    expect(f.indexOf("patrimonio_emitir_marco(p_hoje")).toBeGreaterThan(ordem);
    const lista = /c_marcos constant text\[\] := ARRAY\[([^\]]*)\]/.exec(f)?.[1] ?? "";
    expect(lista.split(",").map((x) => x.trim().replace(/'/g, ""))).toEqual([...MARCOS]);
  });

  it("cada marco (e o avanço das renovações) corre no seu sub-bloco: uma falha regista o aviso e conta o erro, e os outros marcos seguem", () => {
    expect(ocorrencias(f, "EXCEPTION WHEN OTHERS THEN")).toBe(2);
    expect(ocorrencias(f, "RAISE WARNING")).toBe(2);
    expect(f).toContain("v_erros := v_erros + 1");
    expect(f).toMatch(/jsonb_build_object\('dia', p_hoje, 'renovadas', v_renovadas, 'avisos', v_avisos, 'erros', v_erros\)/);
  });

  it("a escrita faz-se só por aqui: avisos novos entram com ON CONFLICT DO NOTHING (a segunda execução não duplica) e cada alvo sem ninguém a receber fica registado", () => {
    expect(e).toMatch(/INSERT INTO public\.patrimonio_aviso \(organization_id, alvo_tipo, alvo_id, marco, referencia, destinatario_user_id, estado\)/);
    expect(e).toContain("ON CONFLICT DO NOTHING");
    expect(e).toContain("'sem_destinatario'");
    expect(e).toContain("public.patrimonio_notificar(");
    expect(e).toContain("public.patrimonio_destinatarios(");
    expect(e).toContain("public.patrimonio_alvos(p_hoje, p_marco, NULL)");
    // Chefia direta (só nas saídas) e responsável da licença (só nas licenças).
    expect(e).toMatch(/pc\.pessoa_id = p\.reporta_a_pessoa_id AND pc\.organization_id = p\.organization_id AND pc\.estado = 'activa'/);
    expect(e).toMatch(/au\.id = a\.responsavel_id/);
    // Os marcos de licença e de viatura nunca vão para a chefia: o ramo da chefia só corre para o alvo «pessoa».
    expect(e).toMatch(/a\.alvo_tipo = 'pessoa'/);
    // Um ativo abre-se pelo identificador (?ativo=), que é o que o ecrã dos Ativos sabe abrir; o tipo e a entidade da notificação levam o prefixo do património.
    expect(e).toContain("'/ativos?ativo=' || r.alvo_id::text");
    expect(e).toContain("'/rh-exemplo/pessoas/' || r.alvo_id::text");
    expect(e).toContain("'patrimonio_' || p_marco");
    expect(e).toContain("'patrimonio_' || r.alvo_tipo");
    // Estado do rasto e notificação ligada.
    expect(e).toMatch(/UPDATE public\.patrimonio_aviso SET notification_id = v_nid/);
  });

  it("a renovação automática avança de mês ou ano, em lotes e de uma vez (a partir da data que está, sem acumular passos), com evento licenca_renovada", () => {
    const r = colapsar(corpo("patrimonio_renovar_automaticas"));
    expect(r).toContain("l.renovacao_automatica");
    expect(r).toContain("l.estado = 'ativa'");
    expect(r).toMatch(/CASE l\.periodicidade WHEN 'anual' THEN 12 ELSE 1 END/);
    expect(r).toContain("l.proxima_renovacao < p_hoje");
    // Só atualiza se a data ainda for a que se leu (uma gravação ao mesmo tempo ganha).
    expect(r).toMatch(/l\.proxima_renovacao = f\.atual/);
    expect(r).toMatch(/INSERT INTO public\.patrimonio_eventos \(organization_id, licenca_id, tipo, actor, actor_auth_uid, campos\) SELECT [^;]*'licenca_renovada', NULL::uuid, NULL::uuid, ARRAY\['proxima_renovacao'\]/);
    expect(r).not.toMatch(/FOR\s+\w+\s+IN\b/);
  });
});

describe("a tarefa pg_cron", () => {
  it("cria-se uma só vez, às 01:30 todos os dias, com a rotina como comando, e pára se já existir", () => {
    expect(ocorrencias(sql, "cron.schedule(")).toBe(1);
    expect(sql).toMatch(/cron\.schedule\( 'patrimonio-rotina-diaria', '30 1 \* \* \*', \$cron\$SELECT public\.patrimonio_rotina_diaria\(\)\$cron\$ \)/);
    // A guarda que pára vem antes do agendamento (nada de unschedule: não se refaz uma tarefa que já existe).
    const guarda = sql.indexOf("tarefa patrimonio-rotina-diaria ja existe");
    expect(guarda).toBeGreaterThan(0);
    expect(guarda).toBeLessThan(sql.indexOf("cron.schedule("));
  });
});

describe("a leitura do ecrã: rpc_patrimonio_alertas", () => {
  const f = colapsar(corpo("rpc_patrimonio_alertas"));

  it("é SECURITY DEFINER com search_path vazio, só authenticated a executa, e recusa sem sessão ou sem nenhuma das três permissões de leitura", () => {
    expect(f).not.toBe("");
    expect(f).toContain("SECURITY DEFINER");
    expect(f).toContain("STABLE");
    expect(f).toContain("SET search_path = ''");
    expect(sql).toContain(`REVOKE ALL ON FUNCTION public.${RPC} FROM PUBLIC, anon, service_role;`);
    expect(sql).toContain(`GRANT EXECUTE ON FUNCTION public.${RPC} TO authenticated;`);
    expect(sql).toMatch(/COMMENT ON FUNCTION public\.rpc_patrimonio_alertas\(/);
    expect(f).toMatch(/IF v_uid IS NULL OR p_organization_id IS NULL THEN RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501'/);
    expect(f).toContain("public.patrimonio_pode(p_organization_id, 'ativos.licencas.view')");
    expect(f).toContain("public.patrimonio_pode(p_organization_id, 'ativos.view')");
    expect(f).toContain("public.fn_fleet_can(p_organization_id, 'fleet.view')");
    expect(f).toMatch(/IF NOT \(v_lic OR v_via OR v_ati\) THEN RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501'/);
  });

  it("cada família só vem a quem a pode ver (licenças, viaturas, ativos), as saídas ficam de fora (têm a sua faixa e o RH decide quem vê nomes), e a organização vai ao filtro", () => {
    expect(f).toMatch(/\(a\.alvo_tipo = 'licenca' AND v_lic\) OR \(a\.alvo_tipo = 'viatura' AND v_via\) OR \(a\.alvo_tipo = 'ativo' AND v_ati\)/);
    expect(f).toContain("public.patrimonio_alvos(v_hoje, m.marco, p_organization_id)");
    expect(f).not.toContain("'inativo_com_itens'");
    expect(f).not.toContain("'inativo_semanal'");
    expect(f).toMatch(/LIMIT 200/);
  });

  it("nunca devolve custos, valores, fornecedores nem contactos (só o que a faixa mostra)", () => {
    expect(f).not.toMatch(/custo|valor|mensalidade|renda|fornecedor|revendedor|cofre|email|telefone|moeda|amount/i);
    for (const chave of ["'alvo_tipo'", "'alvo_id'", "'marco'", "'referencia'", "'dias'", "'n'", "'nome'"]) expect(f, chave).toContain(chave);
  });
});

describe("o bloco de conferir", () => {
  const c = colapsar(blocoDo("conferir"));

  it("existe e prova os direitos: nenhuma tabela nem função interna fica acessível a anon, authenticated e service_role, e a RPC só a authenticated", () => {
    expect(c).not.toBe("");
    expect(c).toContain("has_table_privilege(");
    expect(c).toContain("has_function_privilege(");
    expect(c).toContain("'anon', 'authenticated', 'service_role'");
    for (const f of INTERNAS) expect(c, f).toContain(`'public.${f}'`);
    expect(c).toContain(`'public.${RPC}'`);
    expect(c).toMatch(/NOT has_function_privilege\('anon'/);
    expect(c).toMatch(/NOT has_function_privilege\('service_role'/);
    expect(c).toMatch(/has_function_privilege\('authenticated'/);
  });

  it("prova a tarefa (uma só, ativa, às 01:30), o RLS FORCE, a CHECK do histórico e uma função de cada nome", () => {
    expect(c).toMatch(/FROM cron\.job j WHERE j\.jobname = 'patrimonio-rotina-diaria'/);
    expect(c).toContain("j.schedule = '30 1 * * *'");
    expect(c).toContain("j.active");
    expect(c).toContain("relforcerowsecurity");
    expect(c).toContain("position('licenca_renovada' IN v_def)");
    expect(c).toMatch(/p\.proname::text = v_f/);
  });

  it("corre a escolha dos alvos de cada marco só a ler (apanha erros de tipo e de coluna), recusa um estado inventado, e NUNCA corre o que escreve nem notifica", () => {
    for (const m of MARCOS) expect(c, m).toContain(`'${m}'`);
    expect(c).toContain("public.patrimonio_alvos(");
    expect(c).toMatch(/INSERT INTO public\.patrimonio_aviso [^;]*'xpto'/);
    expect(c).toContain("EXCEPTION WHEN check_violation THEN NULL");
    for (const proibida of ["patrimonio_rotina_diaria(", "patrimonio_emitir_marco(", "patrimonio_renovar_automaticas(", "patrimonio_notificar("]) {
      expect(c, proibida).not.toContain(`PERFORM public.${proibida}`);
      expect(c, proibida).not.toContain(`SELECT public.${proibida}`);
    }
  });

  it("prova que a rotina não se pode chamar de fora (sem sessão a RPC recusa com 42501)", () => {
    expect(c).toMatch(/PERFORM public\.rpc_patrimonio_alertas\(gen_random_uuid\(\)\)/);
    expect(c).toContain("WHEN insufficient_privilege THEN NULL");
  });

  it("não deixa nada por mudar: NOTIFY pgrst no fim e COMMIT", () => {
    expect(sql).toContain("NOTIFY pgrst, 'reload schema';");
    expect(sql.indexOf("NOTIFY pgrst")).toBeLessThan(sql.lastIndexOf("COMMIT;"));
  });
});
