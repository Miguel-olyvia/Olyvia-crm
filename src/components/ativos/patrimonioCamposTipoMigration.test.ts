/**
 * @vitest-environment node
 */
// 30/11, parte P3b do plano dos Ativos: a migration 20270132650000 (campos por tipo de ativo, configuráveis sem migration) lida como TEXTO, antes de
// qualquer push. Confere: CRLF por bytes 0x0D, uma só transação, as três tabelas novas (RLS FORCE sem políticas e sem grants, também a sequência), o
// REVOKE explícito em tudo o que nasce (o pg_default_acl dá ALL e EXECUTE a anon, authenticated e service_role), as CHECK (chave, reservadas, segredo,
// tipo de dado, unidade), as duas colunas novas em ativo, o gatilho diferido do subtipo, as substituições exactas (cada âncora uma só vez, com guarda
// contra a versão da P3), que NENHUMA das funções das requisições, da lista, do detalhe, de criar ou de alterar é substituída, a permissão nova só no
// Super Admin e a carga só na nike. Erros de tipo do SQL só se apanham a correr (o push é atómico): aqui só se confere o texto.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { textoEhSegredo } from "./lib/segredo";

// O nome não leva «ativo»: os testes das migrations de Ativos fecham a lista dos ficheiros que o têm.
const nome = "20270132650000_patrimonio_campos_tipo.sql";
const pasta = resolve(process.cwd(), "supabase/migrations");
const caminho = resolve(pasta, nome);
const bytes = existsSync(caminho) ? readFileSync(caminho) : Buffer.alloc(0);
const bruto = bytes.toString("utf8");
const semComentarios = bruto.split(/\r?\n/).map((l) => l.replace(/--.*$/, "")).join("\n");
const sql = semComentarios.replace(/\s+/g, " ");

const NIKE = "b6ffce4f-f630-4933-833a-008649757a33";
const MUDELAR_RH = "3242e925-da26-459a-8258-be04d904e355";
const TABELAS = ["ativo_subtipo", "ativo_campo_def", "ativo_campo_def_evento"] as const;
const INTERNAS = [
  "patrimonio_texto_segredo(text)",
  "patrimonio_valor_segredo(text)",
  "patrimonio_chaves_reservadas()",
  "patrimonio_campos_fixos(text, text)",
  "patrimonio_campo_def_validar(public.ativo_campo_def)",
  "patrimonio_campo_def_guarda()",
  "patrimonio_campo_valor_validar(public.ativo_campo_def, jsonb)",
  "patrimonio_campos_aplicar(uuid, text, text, uuid, jsonb, jsonb, boolean)",
  "patrimonio_subtipo_coerente()",
  "patrimonio_campo_evento(uuid, uuid, uuid, text, uuid, text[])",
  "patrimonio_campos_sugeridos()",
  "patrimonio_campos_sugeridos_inserir(uuid, uuid)",
];
const RPC_NOVAS = [
  "rpc_patrimonio_campos_ler(uuid)",
  "rpc_ativo_campos_gravar(uuid, uuid, uuid, jsonb)",
  "rpc_ativo_campo_def_gravar(uuid, uuid, jsonb)",
  "rpc_ativo_campo_def_apagar(uuid, uuid)",
  "rpc_ativo_campo_def_ordenar(uuid, text, text, uuid[])",
  "rpc_ativo_subtipo_gravar(uuid, uuid, jsonb)",
  "rpc_ativo_subtipo_apagar(uuid, uuid)",
  "rpc_patrimonio_campos_sugeridos_aplicar(uuid)",
];

const blocoDo = (etiqueta: string): string => {
  const i = semComentarios.indexOf(`DO $${etiqueta}$`);
  if (i < 0) return "";
  const f = semComentarios.indexOf(`$${etiqueta}$;`, i + 10);
  return f < 0 ? "" : semComentarios.slice(i, f + etiqueta.length + 3);
};
const pares = (bloco: string): string[] => [...bloco.matchAll(/\$a\$([\s\S]*?)\$a\$/g)].map((m) => m[1]);
const corpo = (fn: string): string => {
  const i = semComentarios.indexOf(`CREATE FUNCTION public.${fn}(`);
  if (i < 0) return "";
  const ini = semComentarios.indexOf("$$", i);
  const fim = semComentarios.indexOf("$$;", ini + 2);
  return fim < 0 ? "" : semComentarios.slice(i, fim + 3);
};
const tabela = (t: string): string => {
  const i = semComentarios.indexOf(`CREATE TABLE public.${t} (`);
  if (i < 0) return "";
  const f = semComentarios.indexOf("\n);", i);
  return f < 0 ? "" : semComentarios.slice(i, f + 3).replace(/\s+/g, " ");
};

describe("migration 20270132650000: campos por tipo de ativo (P3b)", () => {
  it("existe, tem o carimbo certo (um só ficheiro, depois da última aplicada) e o nome não leva «ativo»", () => {
    expect(existsSync(caminho)).toBe(true);
    expect(nome.includes("ativo")).toBe(false);
    expect(readdirSync(pasta).filter((f) => f.startsWith("20270132650000_"))).toEqual([nome]);
    // A última aplicada no remoto é a 20270132600000, juntar_acabamentos_mudelar (lido em schema_migrations a 30/11).
    expect(nome.slice(0, 14) > "20270132600000").toBe(true);
  });

  it("usa CRLF em todas as linhas (bytes 0x0D) e termina com uma quebra de linha", () => {
    const lf = bytes.filter((b) => b === 0x0a).length;
    const cr = bytes.filter((b) => b === 0x0d).length;
    expect(lf).toBeGreaterThan(300);
    expect(cr).toBe(lf);
  });

  it("corre numa só transação, com lock_timeout, e a guarda inicial pára se já existir qualquer coisa", () => {
    expect(sql.trim()).toMatch(/^BEGIN; SET LOCAL lock_timeout = '5s';/);
    expect(sql.trim().endsWith("COMMIT;")).toBe(true);
    expect((sql.match(/\bBEGIN;/g) ?? []).length).toBe(1);
    expect((sql.match(/\bCOMMIT;/g) ?? []).length).toBe(1);
    const g = blocoDo("guardas").replace(/\s+/g, " ");
    expect(g).toContain("to_regclass('public.ativo_subtipo')");
    expect(g).toContain("information_schema.columns");
    expect(g).toContain("'subtipo_id', 'campos_tipo'");
    expect(g).toContain("ativos.campos.config");
    expect(g).toContain("display_order = 787");
    // A guarda confirma que as funções que se mexem são as da P3 (ainda sem campos_tipo).
    expect(g).toContain("patrimonio_detalhes_aplicar");
    expect(g).toContain("patrimonio_json");
    expect(g).toContain("pg_get_constraintdef");
    expect(g).toContain("ocupacao_corrigida");
    expect(g).toContain("armazem_casa_id");
  });

  it("as três tabelas novas: RLS ligada e FORCE, nenhuma política, REVOKE ALL a PUBLIC, anon, authenticated e service_role (e à sequência do identity)", () => {
    expect(sql).not.toMatch(/CREATE POLICY/i);
    expect(sql).not.toMatch(/GRANT (SELECT|INSERT|UPDATE|DELETE|ALL)/i);
    for (const t of TABELAS) {
      expect(sql, t).toContain(`ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;`);
      expect(sql, t).toContain(`ALTER TABLE public.${t} FORCE ROW LEVEL SECURITY;`);
      expect(sql, t).toContain(`REVOKE ALL ON TABLE public.${t} FROM PUBLIC, anon, authenticated, service_role;`);
    }
    expect(sql).toContain("REVOKE ALL ON SEQUENCE public.ativo_campo_def_evento_id_seq FROM PUBLIC, anon, authenticated, service_role;");
  });

  it("ativo_subtipo: grupo e tipo coerentes com ativo_tipo_coerente (sem viatura nem fardamento), chave imutável com regex, sem segredo, únicas", () => {
    const t = tabela("ativo_subtipo");
    expect(t).toContain("grupo IN ('pessoa', 'estrutura', 'servico')");
    expect(t).toContain("'telemovel', 'portatil', 'ferramentas', 'outro'");
    expect(t).toContain("'instalacoes', 'mobiliario', 'eletronica', 'outro'");
    expect(t).not.toContain("viatura");
    expect(t).not.toContain("fardamento");
    expect(t).toContain("grupo = 'servico' AND tipo IS NULL");
    expect(t).toContain("chave ~ '^[a-z][a-z0-9_]{1,39}$'");
    expect(t).toContain("rotulo_pt");
    expect(t).toContain("ativo_subtipo_sem_segredo CHECK (NOT public.patrimonio_texto_segredo(chave) AND NOT public.patrimonio_texto_segredo(rotulo_pt)");
    expect(t).toContain("UNIQUE (id, organization_id)");
    expect(t).toContain("FOREIGN KEY (organization_id) REFERENCES public.anew_organizations(id)");
    expect(sql).toMatch(/CREATE UNIQUE INDEX \w+ ON public\.ativo_subtipo \(organization_id, grupo, \(coalesce\(tipo, '-'\)\), chave\)/);
  });

  it("ativo_campo_def: tipo de dado, opções só em lista, limites por tipo de dado, formato fechado, unidade sem €/EUR/USD/%, chave fora das reservadas e sem segredo", () => {
    const t = tabela("ativo_campo_def");
    expect(t).toContain("tipo_dado IN ('texto', 'numero', 'inteiro', 'data', 'sim_nao', 'lista')");
    expect(t).toContain("(tipo_dado = 'lista') = (opcoes IS NOT NULL)");
    expect(t).toContain("jsonb_typeof(opcoes) = 'array'");
    expect(t).toContain("jsonb_array_length(opcoes) BETWEEN 1 AND 100");
    expect(t).toContain("texto_max BETWEEN 1 AND 500");
    expect(t).toContain("minimo <= maximo");
    expect(t).toContain("casas BETWEEN 0 AND 4");
    expect(t).toContain("formato IN ('imei', 'mac', 'ipv4')");
    // A unidade recusa €, $, %, eur e tudo o que começa por eur (euros) e usd.
    expect(t).toContain("unidade !~* '(€|\\$|%|\\meur\\w*|\\musd\\M)'");
    // Um teto nos limites: um número de cartão de 16 dígitos não cabe num campo numérico (o patrimonio_valor_segredo só corre em texto).
    expect(t).toContain("ativo_campo_def_limites_teto CHECK ((minimo IS NULL OR abs(minimo) <= 1e12) AND (maximo IS NULL OR abs(maximo) <= 1e12))");
    expect(t).toContain("chave <> ALL (public.patrimonio_chaves_reservadas())");
    expect(t).toContain("ativo_campo_def_sem_segredo CHECK (NOT public.patrimonio_texto_segredo(chave)");
    expect(t).toContain("ajuda_pt");
    expect(t).toContain("ajuda_en");
    expect(t).toContain("FOREIGN KEY (subtipo_id, organization_id) REFERENCES public.ativo_subtipo(id, organization_id) ON DELETE RESTRICT");
    expect(t).toContain("UNIQUE (id, organization_id)");
    expect(sql).toMatch(/CREATE UNIQUE INDEX \w+ ON public\.ativo_campo_def \(organization_id, grupo, \(coalesce\(tipo, '-'\)\), chave\)/);
    expect(sql).toMatch(/CREATE INDEX \w+ ON public\.ativo_campo_def \(organization_id, grupo, tipo\)/);
  });

  it("o histórico das definições só se acrescenta (UPDATE, DELETE e TRUNCATE recusados) e não depende de patrimonio_eventos", () => {
    const t = tabela("ativo_campo_def_evento");
    expect(t).toContain("GENERATED ALWAYS AS IDENTITY");
    expect(t).toContain("tipo IN ('criado', 'alterado', 'desativado', 'reativado', 'apagado')");
    expect(t).not.toContain("REFERENCES public.ativo_campo_def(");
    expect(t).not.toContain("patrimonio_eventos");
    expect(sql).toContain("BEFORE UPDATE OR DELETE ON public.ativo_campo_def_evento");
    expect(sql).toContain("BEFORE TRUNCATE ON public.ativo_campo_def_evento");
  });

  it("ativo ganha subtipo_id e campos_tipo (jsonb NOT NULL DEFAULT '{}', teto de 8 KB), a chave composta e o gatilho diferido de coerência", () => {
    expect(sql).toContain("ALTER TABLE public.ativo ADD COLUMN subtipo_id uuid, ADD COLUMN campos_tipo jsonb NOT NULL DEFAULT '{}'::jsonb;");
    expect(sql).toContain("jsonb_typeof(campos_tipo) = 'object' AND octet_length(campos_tipo::text) <= 8192");
    expect(sql).toContain("FOREIGN KEY (subtipo_id, organization_id) REFERENCES public.ativo_subtipo(id, organization_id) ON DELETE RESTRICT");
    expect(sql).toMatch(/CREATE INDEX \w+ ON public\.ativo \(organization_id, subtipo_id\) WHERE subtipo_id IS NOT NULL/);
    expect(sql).toMatch(/CREATE CONSTRAINT TRIGGER patrimonio_subtipo_coerente AFTER INSERT OR UPDATE OF subtipo_id, grupo, tipo ON public\.ativo DEFERRABLE INITIALLY DEFERRED FOR EACH ROW/);
    expect(corpo("patrimonio_subtipo_coerente")).toContain("ATV88");
  });

  it("ativo_eventos_campos: lista real da P2 mais subtipo_id e campos_tipo, mantendo a regra de ocupacao_corrigida, com cardinalidade 41", () => {
    const b = blocoDo("eventos_campos").replace(/\s+/g, " ");
    expect(b).toContain("pg_get_constraintdef");
    expect(b).toContain("DROP CONSTRAINT ativo_eventos_campos");
    expect(b).toContain("ADD CONSTRAINT ativo_eventos_campos");
    expect(b).toContain("''subtipo_id''::text, ''campos_tipo''::text");
    expect(b).toContain("<= 41");
    // Parte do texto REAL (nunca de uma cópia): a regra de ocupacao_corrigida e armazem_casa_id mantêm-se; a conferência final confirma-o.
    expect(b).toContain("replace(replace(v_def,");
    expect(b).not.toContain("ocupacao_corrigida");
    expect(b).toContain("ativo_eventos_tipo_valido");
    const c = blocoDo("conferir").replace(/\s+/g, " ");
    expect(c).toContain("position('ocupacao_corrigida' IN v_def) = 0");
    expect(c).toContain("position('armazem_casa_id' IN v_def) = 0");
  });

  it("substitui só patrimonio_detalhes_aplicar e patrimonio_json, cada âncora uma só vez, e NÃO toca nas requisições, na lista, no detalhe, em criar nem em alterar", () => {
    for (const etiqueta of ["subs_json", "subs_detalhes"]) {
      const b = blocoDo(etiqueta);
      const p = pares(b);
      expect(p.length, etiqueta).toBeGreaterThanOrEqual(2);
      expect(p.length % 2, etiqueta).toBe(0);
      expect(b, etiqueta).toContain("pg_get_functiondef");
      expect(b, etiqueta).toContain("<> 1");
      expect(b, etiqueta).toContain("EXECUTE v_def;");
    }
    const json = pares(blocoDo("subs_json")).join(" ");
    expect(json).toContain("'subtipo_id', r.subtipo_id, 'campos_tipo', r.campos_tipo");
    const det = pares(blocoDo("subs_detalhes")).join(" ");
    expect(det).toContain("'subtipo_id', 'campos_tipo'");
    expect(det).toContain("public.patrimonio_campos_aplicar(");
    expect(det).toContain("subtipo_id = v_n.subtipo_id, campos_tipo = v_n.campos_tipo");
    expect(det).toContain("THEN 'subtipo_id' END");
    expect(det).toContain("THEN 'campos_tipo' END");
    // Nenhuma outra função existente é recriada.
    for (const fn of ["rpc_ativos_listar", "rpc_ativo_ler", "rpc_ativo_criar", "rpc_ativo_alterar", "ativos_json", "ativos_validar", "patrimonio_ler_extra", "maquina_json"]) {
      expect(sql, fn).not.toMatch(new RegExp(`CREATE (OR REPLACE )?FUNCTION public\\.${fn}\\(`));
      expect(sql, fn).not.toContain(`pg_get_functiondef('public.${fn}(`);
    }
    // As leituras da lista e do detalhe já chamam patrimonio_json e ele não ganha consulta por linha: nenhuma subconsulta nem junção nas âncoras.
    expect(json).not.toMatch(/SELECT|FROM|JOIN/i);
  });

  it("os valores só se aplicam no corpo de patrimonio_detalhes_aplicar, antes do RETURN, e a coerência corre sempre (também sem p_dados)", () => {
    const det = pares(blocoDo("subs_detalhes")).join("\n");
    expect(det).toContain("v_base := coalesce(v_n.data_compra, v_n.inicio_aluguer);");
    // O subtipo ativo e do mesmo grupo e tipo, ou o que o ativo já tinha.
    expect(det).toContain("s.grupo = v_n.grupo AND s.tipo IS NOT DISTINCT FROM v_n.tipo");
    expect(det).toContain("(s.ativo OR v_n.subtipo_id = v_a.subtipo_id)");
    // Só exige os obrigatórios num ativo novo ou quando campos_tipo vem no pedido.
    expect(det).toContain("coalesce(p_novo, false) OR coalesce(jsonb_typeof(p_dados) = 'object' AND p_dados ? 'campos_tipo', false)");
  });

  it("patrimonio_campos_aplicar: lê as definições uma vez, ATV86 a ATV89, null apaga, desativada só apaga, coerência final e teto de 8 KB", () => {
    const f = corpo("patrimonio_campos_aplicar").replace(/\s+/g, " ");
    expect((f.match(/FROM public\.ativo_campo_def/g) ?? []).length).toBe(1);
    expect(f).toContain("jsonb_object_agg(d.chave, to_jsonb(d))");
    // O ATV86 e o ATV87 de um valor vêm de patrimonio_campo_valor_validar (a única regra de valor), que a função chama por cada chave mudada.
    for (const c of ["ATV87", "ATV88", "ATV89"]) expect(f, c).toContain(c);
    expect(f).toContain("public.patrimonio_campo_valor_validar(v_def, v_raw)");
    expect(f).toContain("split_part(v_err, '|', 1)");
    expect(f).toContain("v := v - v_chave");
    expect(f).toContain("NOT v_def.ativo");
    expect(f).toContain("octet_length(v::text) > 8192");
    expect(f).toContain("apague estes valores antes de mudar o tipo ou o subtipo");
    expect(f).not.toMatch(/\bRAISE EXCEPTION '[^']*%/);
  });

  it("o validador de valores trata cada tipo de dado, os três formatos fechados e o segredo (ATV86), sem regex escrita pelo utilizador", () => {
    const f = corpo("patrimonio_campo_valor_validar").replace(/\s+/g, " ");
    for (const w of ["'texto'", "'numero'", "'inteiro'", "'data'", "'sim_nao'", "'lista'", "'imei'", "'mac'", "'ipv4'"]) expect(f, w).toContain(w);
    expect(f).toContain("public.patrimonio_valor_segredo(");
    expect(f).toContain("ATV86");
    expect(f).toContain("ATV87");
    expect(f).toContain("coalesce(p_def.texto_max, 120)");
    expect(f).toContain("coalesce(p_def.casas, 2)");
    expect(f).toContain("'2000-01-01'");
    expect(f).toContain("'2100-01-01'");
  });

  it("o segredo: palavras-passe, PIN, PUK, chaves, cartões e custos; o valor: chave de produto, chave do BitLocker e número de cartão (Luhn)", () => {
    const t = corpo("patrimonio_texto_segredo").replace(/\s+/g, " ");
    for (const w of ["pin|puk", "password", "senha", "token", "cvv", "cartao", "valor|custo|preco|renda|mensalidade|iva", "palavra_?passe", "product_?key", "bitlocker_?key", "recovery_?key",
      // Os termos de custo e de segredo que a primeira versão deixava passar (price, cost, amount, fee, rent, montante, despesa, pagamento, aluguer, prestacao; passcode, pincode, api_key, chave_wifi, wifi_key).
      "passcode|pincode|price|cost|amount|fee|rent|montante|despesa|pagamento|aluguer|prestacao", "api_?key", "chave_?wi_?fi", "wi_?fi_?key"]) expect(t, w).toContain(w);
    expect(t).toContain("translate(");
    expect(t).not.toContain("unaccent");
    expect(t).toContain("IMMUTABLE");
    const v = corpo("patrimonio_valor_segredo").replace(/\s+/g, " ");
    expect(v).toContain("[A-Z0-9]{5}(-[A-Z0-9]{5}){4}");
    expect(v).toContain("[0-9]{6}(-[0-9]{6}){7}");
    expect(v).toContain("{15,18}");
    expect(v).toContain("IMMUTABLE");
  });

  it("as RPC novas: SECURITY DEFINER, search_path vazio, só authenticated, cada uma com a sua permissão; o gravar das características não exige custos", () => {
    for (const r of RPC_NOVAS) {
      expect(sql, r).toContain(`REVOKE ALL ON FUNCTION public.${r} FROM PUBLIC, anon, service_role;`);
      expect(sql, r).toContain(`GRANT EXECUTE ON FUNCTION public.${r} TO authenticated;`);
    }
    const ler = corpo("rpc_patrimonio_campos_ler").replace(/\s+/g, " ");
    expect(ler).toContain("ativos_exigir(p_organization_id, 'ativos.view')");
    expect(ler).toContain("patrimonio_pode(p_organization_id, 'ativos.campos.config')");
    const gravar = corpo("rpc_ativo_campos_gravar").replace(/\s+/g, " ");
    expect(gravar).toContain("ativos_exigir(p_organization_id, 'ativos.edit')");
    expect(gravar).not.toContain("ativos.custos.view");
    expect(gravar).toContain("FOR UPDATE");
    expect(gravar).toContain("ATV14");
    expect(gravar).toContain("ATV15");
    expect(gravar).toContain("'subtipo_id', p_subtipo_id, 'campos_tipo', p_campos");
    expect(gravar).toContain("ativos_evento(p_organization_id, p_ativo_id, 'alterado'");
    // O contrato (p_subtipo_id nulo limpa o subtipo; p_campos nulo exige os obrigatórios) fica escrito no COMMENT da RPC.
    const comentario = /COMMENT ON FUNCTION public\.rpc_ativo_campos_gravar\(uuid, uuid, uuid, jsonb\) IS\s*'([\s\S]*?)';/.exec(semComentarios)?.[1] ?? "";
    expect(comentario).toContain("p_subtipo_id é SEMPRE aplicado (null limpa o subtipo");
    expect(comentario).toContain("p_campos só leva o que muda (null apaga uma chave");
    expect(comentario).toContain("se for null, conta como pedido de campos e exige os obrigatórios (ATV89)");
    for (const fn of ["rpc_ativo_campo_def_gravar", "rpc_ativo_campo_def_apagar", "rpc_ativo_campo_def_ordenar", "rpc_ativo_subtipo_gravar", "rpc_ativo_subtipo_apagar", "rpc_patrimonio_campos_sugeridos_aplicar"]) {
      expect(corpo(fn).replace(/\s+/g, " "), fn).toContain("'ativos.campos.config'");
    }
    for (const r of [...RPC_NOVAS]) {
      const nomeFn = r.slice(0, r.indexOf("("));
      expect(corpo(nomeFn), nomeFn).toMatch(/SECURITY DEFINER\s+SET search_path = ''/);
    }
  });

  it("as definições: chave, grupo, tipo, subtipo e tipo de dado só mudam sem valores (ATV90); apertar limites só se todos os valores passarem; apagar só sem valores", () => {
    const g = corpo("rpc_ativo_campo_def_gravar").replace(/\s+/g, " ");
    expect(g).toContain("ATV90");
    expect(g).toContain("(v_n.chave, v_n.grupo, v_n.tipo, v_n.subtipo_id, v_n.tipo_dado) IS DISTINCT FROM (v_a.chave, v_a.grupo, v_a.tipo, v_a.subtipo_id, v_a.tipo_dado)");
    expect(g).toContain("patrimonio_campo_valor_validar(v_n,");
    expect(g).toContain("pg_advisory_xact_lock");
    expect(g).toContain("'incompletos'");
    expect(g).toMatch(/jsonb_populate_record\(v_a, p_dados\)/);
    expect(g).toContain("EXCEPTION WHEN check_violation");
    expect(g).toContain("WHEN unique_violation");
    expect(g).toContain("v_uso >= 60");
    const a = corpo("rpc_ativo_campo_def_apagar").replace(/\s+/g, " ");
    expect(a).toContain("ATV90");
    expect(a).toContain("'apagado'");
    const s = corpo("rpc_ativo_subtipo_apagar").replace(/\s+/g, " ");
    expect(s).toContain("ATV90");
    const o = corpo("rpc_ativo_campo_def_ordenar").replace(/\s+/g, " ");
    expect(o).toContain("ATV85");
  });

  it("os códigos novos são ATV85 a ATV90, cada um aparece, e não se repete nenhum dos de outras partes (ATV55 a ATV84)", () => {
    const codigos = new Set([...semComentarios.matchAll(/ATV(\d{2})/g)].map((m) => Number(m[1])));
    for (const n of [85, 86, 87, 88, 89, 90]) expect(codigos.has(n), `ATV${n}`).toBe(true);
    const fora = [...codigos].filter((n) => n >= 55 && n <= 84);
    expect(fora).toEqual([]);
    expect([...codigos].filter((n) => n > 90)).toEqual([]);
  });

  it("a permissão ativos.campos.config (categoria assets, 787) só vai para o Super Admin, com a claim de service_role só à volta do INSERT e reposta", () => {
    expect(sql).toMatch(/INSERT INTO public\.anew_permissions \(code, name, description, category, parent_code, display_order, is_dangerous, scope, supports_scope\) VALUES \('ativos\.campos\.config'/);
    expect(sql).toContain("'assets', NULL, 787");
    const b = blocoDo("conceder").replace(/\s+/g, " ");
    expect(b).toContain("r.code = 'super_admin'");
    expect(b).not.toContain("system_admin");
    expect(b).toContain("set_config('request.jwt.claims', '{\"role\":\"service_role\"}', true)");
    expect(b).toContain("v_prev_claim");
    expect(b).toContain("count(*)");
    // O System Admin e os outros papéis nunca a recebem.
    expect(sql).not.toMatch(/system_admin/);
  });

  it("a carga dos subtipos e campos sugeridos é na nike e na Mudelar do RH (só se existe e ainda não tem definições), por patrimonio_campos_sugeridos_inserir; nada nas outras", () => {
    expect(sql).toContain(`'${NIKE}'`);
    expect(sql).toContain(`'${MUDELAR_RH}'`);
    // Nenhuma outra organização: só os dois identificadores (a nike e a Mudelar do RH).
    expect((sql.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g) ?? []).filter((u) => u !== NIKE && u !== MUDELAR_RH)).toEqual([]);
    const b = blocoDo("carga_nike").replace(/\s+/g, " ");
    expect(b).toContain("patrimonio_campos_sugeridos_inserir(");
    expect(b).toContain(NIKE);
    expect(b).not.toContain(MUDELAR_RH);
    const m = blocoDo("carga_mudelar").replace(/\s+/g, " ");
    expect(m).toContain("patrimonio_campos_sugeridos_inserir(v_mud, NULL::uuid)");
    expect(m).toContain(MUDELAR_RH);
    // A guarda: a organização existe nesta base E ainda não tem definições nem subtipos (nunca se altera o que a organização já mudou).
    expect(m).toContain("EXISTS (SELECT 1 FROM public.anew_organizations o WHERE o.id = v_mud)");
    expect(m).toContain("NOT EXISTS (SELECT 1 FROM public.ativo_campo_def d WHERE d.organization_id = v_mud)");
    expect(m).toContain("NOT EXISTS (SELECT 1 FROM public.ativo_subtipo s WHERE s.organization_id = v_mud)");
    expect(m).toMatch(/IF EXISTS .* AND NOT EXISTS .* AND NOT EXISTS .* THEN v_res :=/);
    // A conferência final deixa a carga tocar só estas duas organizações.
    const c = blocoDo("conferir").replace(/\s+/g, " ");
    expect(c).toContain("d.organization_id NOT IN (v_nike, v_mud)");
    expect(c).toContain("s.organization_id NOT IN (v_nike, v_mud)");
    expect(sql).toContain("ON CONFLICT DO NOTHING");
  });

  it("o gatilho diferido do subtipo é SECURITY DEFINER (corre no COMMIT como authenticated, sem direitos nas tabelas), com search_path vazio, e relê a linha VIVA", () => {
    const f = corpo("patrimonio_subtipo_coerente").replace(/\s+/g, " ");
    expect(f).toMatch(/LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''/);
    // Relê a linha viva e não usa o NEW do evento posto em fila (traz o tipo novo e o subtipo antigo de um UPDATE intermédio).
    expect(f).toContain("FROM public.ativo a WHERE a.id = NEW.id");
    expect(f).toContain("IF NOT FOUND OR v_subtipo IS NULL THEN RETURN NULL;");
    expect(f).not.toMatch(/NEW\.(subtipo_id|grupo|tipo|organization_id)/);
    expect(f).toContain("s.grupo = v_grupo AND s.tipo IS NOT DISTINCT FROM v_tipo");
    expect(f.indexOf("NOT FOUND")).toBeLessThan(f.indexOf("ATV88"));
    // Sem EXECUTE para ninguém, e a conferência final confirma SECURITY DEFINER e search_path vazio.
    expect(sql).toContain("REVOKE ALL ON FUNCTION public.patrimonio_subtipo_coerente() FROM PUBLIC, anon, authenticated, service_role;");
    const c = blocoDo("conferir").replace(/\s+/g, " ");
    expect(c).toContain("p.proname::text = 'patrimonio_subtipo_coerente' AND p.prosecdef AND 'search_path=\"\"' = ANY (p.proconfig)");
  });

  it("patrimonio_campos_aplicar: null (ou texto vazio) apaga qualquer chave GUARDADA antes de olhar para a definição, e só os não nulos passam pelas validações", () => {
    const f = corpo("patrimonio_campos_aplicar").replace(/\s+/g, " ");
    const iVazio = f.indexOf("v_vazio := jsonb_typeof(v_raw) = 'null'");
    const iApaga = f.indexOf("IF v_vazio AND v ? v_chave THEN v := v - v_chave; CONTINUE; END IF;");
    const iDef = f.indexOf("v_defj := v_defs -> v_chave;");
    const iNaoExiste = f.indexOf("este campo não existe neste tipo de ativo");
    const iSubtipo = f.indexOf("este campo não serve ao subtipo do ativo");
    const iDesativado = f.indexOf("NOT v_def.ativo");
    const iValida = f.indexOf("patrimonio_campo_valor_validar(v_def, v_raw)");
    expect(iVazio).toBeGreaterThan(-1);
    // A ordem: calcula o vazio, apaga a chave guardada, e só depois procura a definição, confirma o subtipo, o desativado e o valor.
    expect([iVazio, iApaga, iDef, iNaoExiste, iSubtipo, iDesativado, iValida]).toEqual([iVazio, iApaga, iDef, iNaoExiste, iSubtipo, iDesativado, iValida].sort((a, b) => a - b));
    expect(iApaga).toBeGreaterThan(-1);
    // Um null numa chave que não está guardada continua a passar pela definição (ATV88 se não existe no tipo) e nunca valida nem desativa nada.
    expect(f).toContain("IF v_vazio THEN CONTINUE; END IF;");
    expect(f.indexOf("IF v_vazio THEN CONTINUE;")).toBeLessThan(iDesativado);
  });

  it("os campos sugeridos: nenhuma chave nem rótulo com nome de segredo ou de custo, nenhuma chave reservada, nenhum obrigatório, viatura e fardamento fora", () => {
    const m = /\$sug\$([\s\S]*?)\$sug\$/.exec(semComentarios);
    expect(m).not.toBeNull();
    const dados = JSON.parse(m![1]) as {
      subtipos: { grupo: string; tipo: string | null; chave: string; rotulo_pt: string; rotulo_en: string }[];
      campos: { grupo: string; tipo: string | null; subtipo: string | null; chave: string; rotulo_pt: string; rotulo_en: string; tipo_dado: string; obrigatorio?: boolean; opcoes?: { chave: string; rotulo_pt: string }[] }[];
    };
    expect(dados.campos.length).toBeGreaterThan(40);
    const reservadas = new Set(["id", "organization_id", "grupo", "tipo", "nome", "codigo", "num_serie", "marca", "modelo", "localizacao", "notas", "estado", "situacao", "modalidade",
      "fornecedor_id", "garantia_ate", "codigo_antigo", "it_nome_pc", "it_sistema", "it_ram_gb", "it_disco_gb", "horimetro_horas", "horimetro_em", "subtipo_id", "campos_tipo",
      "imei", "subtipo", "operador", "linha", "numero_linha", "matricula", "licenca"]);
    for (const c of dados.campos) {
      for (const txt of [c.chave, c.rotulo_pt, c.rotulo_en, ...(c.opcoes ?? []).flatMap((o) => [o.chave, o.rotulo_pt])]) expect(textoEhSegredo(txt), `${c.chave}: ${txt}`).toBe(false);
      expect(reservadas.has(c.chave), c.chave).toBe(false);
      expect(c.obrigatorio, c.chave).toBeUndefined();
      expect(c.chave).toMatch(/^[a-z][a-z0-9_]{1,39}$/);
      expect(["viatura", "fardamento"]).not.toContain(c.tipo);
    }
    for (const s of dados.subtipos) {
      expect(textoEhSegredo(s.chave) || textoEhSegredo(s.rotulo_pt), s.chave).toBe(false);
      expect(["viatura", "fardamento"]).not.toContain(s.tipo);
    }
    // Uma chave tem um só significado dentro do tipo: nunca repetida no mesmo grupo e tipo.
    const vistas = new Set<string>();
    for (const c of dados.campos) {
      const k = `${c.grupo}/${c.tipo}/${c.chave}`;
      expect(vistas.has(k), k).toBe(false);
      vistas.add(k);
    }
    // O telemóvel não ganha operador, PIN nem PUK (são da linha, P5).
    expect(dados.campos.filter((c) => c.tipo === "telemovel").map((c) => c.chave)).toEqual(["imei_2", "armazenamento_gb", "cor", "sistema", "esim", "capa_pelicula"]);
  });

  it("nenhuma coluna das tabelas novas guarda um segredo, e a conferência final corre os validadores sem escrever nada", () => {
    for (const t of TABELAS) {
      const def = tabela(t);
      const colunas = [...def.matchAll(/(?:^|\(|, )(\w+) (?:uuid|text|jsonb|smallint|numeric|boolean|bigint|timestamptz|text\[\])\b/g)].map((m) => m[1]);
      for (const c of colunas) expect(textoEhSegredo(c), `${t}.${c}`).toBe(false);
    }
    const c = blocoDo("conferir").replace(/\s+/g, " ");
    expect(c).toContain("has_table_privilege");
    expect(c).toContain("has_sequence_privilege");
    expect(c).toContain("has_function_privilege");
    for (const caso of ["pin", "pin_sim", "puk", "palavra_passe", "senha", "product_key", "cartao", "valor", "custo"]) expect(c, caso).toContain(`'${caso}'`);
    for (const caso of ["pintura", "chave_armario", "imei_2", "endereco_ip"]) expect(c, caso).toContain(`'${caso}'`);
    expect(c).toContain("'4111 1111 1111 1111'");
    expect(c).toContain("'XXXXX-XXXXX-XXXXX-XXXXX-XXXXX'");
    expect(c).toContain("insufficient_privilege");
    expect(c).toContain("check_violation");
  });

  it("direitos: todas as funções internas sem EXECUTE para ninguém de fora; NOTIFY pgrst no fim; comentário em tabelas e RPC", () => {
    for (const f of INTERNAS) expect(sql, f).toContain(`REVOKE ALL ON FUNCTION public.${f} FROM PUBLIC, anon, authenticated, service_role;`);
    expect(sql).toContain("NOTIFY pgrst, 'reload schema';");
    for (const t of TABELAS) expect(sql, t).toContain(`COMMENT ON TABLE public.${t} IS`);
    for (const r of RPC_NOVAS) expect(sql, r).toContain(`COMMENT ON FUNCTION public.${r} IS`);
  });

  it("higiene: nenhum % solto dentro de RAISE, nenhuma concatenação de coluna \"char\" sem ::text, sem console nem any", () => {
    // O texto das mensagens junta-se com ||; nenhum literal de RAISE leva % (era preciso escapá-lo).
    for (const l of semComentarios.split("\n").filter((x) => /RAISE EXCEPTION/.test(x))) {
      const literais = [...l.matchAll(/'((?:[^']|'')*)'/g)].map((m) => m[1]);
      for (const lit of literais) expect(lit.includes("%"), l).toBe(false);
    }
    expect(sql).not.toMatch(/contype\s*\|\||\|\|\s*contype\b|relkind\s*\||typtype\s*\|/);
    expect(bruto).not.toMatch(/console\.log/);
  });
});
