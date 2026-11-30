/**
 * @vitest-environment node
 */
// 30/11, parte P6 do plano dos Ativos: a migration 20270132850000 (documentos, fotos e a participação na perda) lida como TEXTO, antes de qualquer push. Confere: CRLF por
// bytes 0x0D, uma só transação, os dois buckets privados e fechados ao cliente, a tabela patrimonio_anexo (RLS FORCE sem políticas e sem grants, FK compostas, uma só
// chave de alvo, listas fechadas, 15 MB, hash), o REVOKE explícito em tudo o que nasce (o pg_default_acl dá ALL a anon, authenticated e service_role), as seis RPC só
// de service_role que a Edge Function patrimonio-anexo chama, as quatro substituições exactas (cada âncora uma só vez: patrimonio_ler_extra, rpc_ativo_desativar com o
// ATV80, rpc_licenca_ler e rpc_linha_ler) e o ATV79. Erros de tipo do SQL só se apanham a correr (o push é atómico): aqui só se confere o texto.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// O nome não leva «ativo»: os testes das migrations de Ativos fecham a lista dos ficheiros que o têm.
const nome = "20270132850000_patrimonio_anexos.sql";
const pasta = resolve(process.cwd(), "supabase/migrations");
const caminho = resolve(pasta, nome);
const bytes = existsSync(caminho) ? readFileSync(caminho) : Buffer.alloc(0);
const bruto = bytes.toString("utf8");
// Sem comentários, mas com as linhas e os espaços como estão (as âncoras dependem dos espaços exactos).
const semComentarios = bruto.split(/\r?\n/).map((l) => l.replace(/--.*$/, "")).join("\n");
// Sem comentários e com os espaços colapsados (para as frases de SQL).
const sql = semComentarios.replace(/\s+/g, " ");

const INTERNAS = [
  "patrimonio_anexos_json(uuid, text, uuid, boolean, boolean)",
  "patrimonio_anexo_org_do_alvo(text, uuid)",
  "patrimonio_anexo_autorizar(uuid, uuid, text, text, text)",
  "patrimonio_tem_participacao(uuid, uuid)",
  "patrimonio_ativo_desativado(uuid, uuid)",
];
const RPC_SERVICO = [
  "rpc_patrimonio_anexo_reservar(uuid, text, uuid, text, text, bigint, text)",
  "rpc_patrimonio_anexo_contexto(uuid, uuid)",
  "rpc_patrimonio_anexo_promover(uuid, uuid, text, text, bigint, text)",
  "rpc_patrimonio_anexo_descartar(uuid, uuid, text)",
  "rpc_patrimonio_anexo_remover(uuid, uuid)",
  "rpc_patrimonio_anexo_ver(uuid, uuid)",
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
    expect(readdirSync(pasta).filter((f) => f.startsWith("20270132850000_"))).toEqual([nome]);
    // A última aplicada no remoto é a 20270132700000 (lido em schema_migrations a 30/11).
    expect(nome.slice(0, 14) > "20270132700000").toBe(true);
  });

  it("usa CRLF em todas as linhas (bytes 0x0D, nunca grep)", () => {
    const quebras = bytes.filter((b) => b === 0x0a).length;
    const retornos = bytes.filter((b) => b === 0x0d).length;
    expect(quebras).toBeGreaterThan(100);
    expect(retornos).toBe(quebras);
  });

  it("é uma só transação, com lock_timeout, e não apaga nem repõe nada que já exista", () => {
    expect(sql).toMatch(/^ ?BEGIN; SET LOCAL lock_timeout/);
    expect(sql.trimEnd()).toMatch(/COMMIT;$/);
    expect(ocorrencias(sql, "BEGIN;")).toBe(1);
    expect(ocorrencias(sql, "COMMIT;")).toBe(1);
    expect(sql).not.toMatch(/DROP TABLE|DROP FUNCTION|TRUNCATE TABLE|DELETE FROM|DROP POLICY|DROP INDEX|ALTER TABLE [^;]* DROP /i);
    expect(sql).not.toMatch(/\bDROP SCHEMA\b|\bCASCADE\b/i);
  });

  it("não cria permissões nem dá permissões (a decisão do dono é só ao Super Admin, e esta parte usa as que já existem)", () => {
    expect(sql).not.toMatch(/INSERT INTO public\.anew_permissions|INSERT INTO public\.anew_role_permissions/i);
  });

  it("tem as guardas iniciais: as coisas novas ainda não existem, as dependências existem e as âncoras batem", () => {
    const guardas = blocoDo("guardas");
    expect(guardas).not.toBe("");
    // AN01 a tabela, as funções e os buckets ainda não existem.
    expect(guardas).toMatch(/AN01/);
    expect(guardas).toContain("to_regclass('public.patrimonio_anexo') IS NOT NULL");
    expect(guardas).toContain("storage.buckets");
    // AN02 as dependências: as quatro funções que se substituem, as internas das fases anteriores e a permissão por utilizador.
    expect(guardas).toMatch(/AN02/);
    for (const f of [
      "public.patrimonio_ler_extra(public.ativo, boolean, boolean, boolean)",
      "public.rpc_ativo_desativar(uuid, uuid, date, text, text)",
      "public.rpc_licenca_ler(uuid, uuid)",
      "public.rpc_linha_ler(uuid, uuid)",
      "public.has_anew_permission_in_org(uuid, text, uuid)",
    ]) expect(guardas, f).toContain(f);
    // AN03 as sete permissões que as regras usam já existem (nenhuma se cria aqui).
    expect(guardas).toMatch(/AN03/);
    for (const p of ["ativos.view", "ativos.edit", "ativos.custos.view", "ativos.licencas.view", "ativos.licencas.edit", "ativos.linhas.view", "ativos.linhas.edit", "hr.pessoas.retribuicao.view"]) {
      expect(guardas, p).toContain(`'${p}'`);
    }
    // AN04 as três chaves únicas (id, organization_id) em que as chaves compostas assentam.
    expect(guardas).toMatch(/AN04/);
    expect(guardas).toContain("to_regclass('public.ativo_eventos') IS NULL");
    for (const k of ["ativo_id_org_key", "licenca_id_org_key", "linha_comunicacao_id_org_key"]) expect(guardas, k).toContain(k);
    // AN05 as âncoras de cada substituição existem uma só vez e as funções ainda não falam de anexos.
    expect(guardas).toMatch(/AN05/);
    expect(guardas).toContain("patrimonio_anexo");
  });
});

describe("os buckets", () => {
  it("criam-se dois, privados, com limite de 15 MB e só pdf, jpeg, png e webp", () => {
    const i = sql.indexOf("INSERT INTO storage.buckets");
    expect(i).toBeGreaterThan(-1);
    const bloco = sql.slice(i, sql.indexOf(";", i));
    expect(bloco).toContain("'patrimonio-documentos'");
    expect(bloco).toContain("'patrimonio-documentos-quarantine'");
    expect(ocorrencias(bloco, "15728640")).toBe(2);
    expect(ocorrencias(bloco, "false")).toBe(2);
    expect(bloco).not.toMatch(/\btrue\b/);
    for (const mime of ["application/pdf", "image/jpeg", "image/png", "image/webp"]) expect(ocorrencias(bloco, `'${mime}'`), mime).toBe(2);
    expect(bloco).not.toMatch(/ON CONFLICT/);
  });

  it("uma política RESTRICTIVE fecha-os a anon e authenticated em todos os comandos (a leitura é só por URL assinado da Edge Function)", () => {
    const i = sql.indexOf('CREATE POLICY "patrimonio_documentos_fechados"');
    expect(i).toBeGreaterThan(-1);
    const bloco = sql.slice(i, sql.indexOf(";", i));
    expect(bloco).toContain("ON storage.objects");
    expect(bloco).toContain("AS RESTRICTIVE");
    expect(bloco).toContain("FOR ALL");
    expect(bloco).toMatch(/TO anon, authenticated/);
    expect(bloco).toContain("bucket_id NOT IN ('patrimonio-documentos', 'patrimonio-documentos-quarantine')");
    expect(ocorrencias(bloco, "NOT IN ('patrimonio-documentos', 'patrimonio-documentos-quarantine')")).toBe(2);
    // Nenhuma política permissiva de leitura directa.
    expect(sql).not.toMatch(/CREATE POLICY [^;]*patrimonio[^;]*FOR SELECT/i);
  });
});

describe("a tabela patrimonio_anexo", () => {
  const t = colapsar(tabela("patrimonio_anexo"));

  it("existe, com a chave de um só alvo (ativo, licença ou linha) por FK composta", () => {
    expect(t).not.toBe("");
    for (const c of ["id uuid PRIMARY KEY", "organization_id uuid NOT NULL", "ativo_id uuid", "licenca_id uuid", "linha_id uuid", "tipo text NOT NULL", "bucket text NOT NULL", "caminho text NOT NULL", "nome_original text NOT NULL", "mime text NOT NULL", "tamanho bigint NOT NULL", "hash_sha256 text", "quarentena boolean NOT NULL DEFAULT true", "apagado_em timestamptz", "created_at timestamptz NOT NULL DEFAULT now()", "created_by uuid", "caminho_quarentena text NOT NULL"]) {
      expect(t, c).toContain(c);
    }
    expect(t).toContain("FOREIGN KEY (ativo_id, organization_id) REFERENCES public.ativo(id, organization_id)");
    expect(t).toContain("FOREIGN KEY (licenca_id, organization_id) REFERENCES public.licenca(id, organization_id)");
    expect(t).toContain("FOREIGN KEY (linha_id, organization_id) REFERENCES public.linha_comunicacao(id, organization_id)");
    expect(t).toContain("num_nonnulls(ativo_id, licenca_id, linha_id) = 1");
    expect(t).not.toMatch(/ON DELETE CASCADE/);
  });

  it("as listas são fechadas: nove tipos, quatro formatos, no máximo 15 MB, e só o ativo tem participação, termo, apólice, garantia e foto", () => {
    expect(t).toContain("tipo IN ('fatura', 'contrato', 'termo', 'apolice', 'participacao', 'auto_abate', 'garantia', 'foto', 'outro')");
    expect(t).toContain("mime IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')");
    expect(t).toContain("tamanho > 0 AND tamanho <= 15728640");
    expect(t).toMatch(/ativo_id IS NOT NULL OR tipo IN \('fatura', 'contrato', 'outro'\)/);
  });

  it("o ficheiro é sempre da organização da linha: o caminho começa pelo organization_id, e o bucket diz se está na quarentena ou no final", () => {
    expect(t).toMatch(/caminho ~ \(?'\^' \|\| organization_id::text/);
    expect(t).toMatch(/quarentena AND bucket = 'patrimonio-documentos-quarantine'.*NOT quarentena AND bucket = 'patrimonio-documentos'/);
    expect(t).toMatch(/hash_sha256 IS NULL OR hash_sha256 ~ '\^\[0-9a-f\]\{64\}\$'/);
    // Só se promove com hash, e uma linha na quarentena nunca tem data de promoção.
    expect(t).toMatch(/quarentena OR hash_sha256 IS NOT NULL/);
    expect(t).toMatch(/quarentena = \(promovido_em IS NULL\)/);
    expect(t).toContain("UNIQUE (bucket, caminho)");
  });

  it("tem o índice por organização, ativo e tipo só das linhas não apagadas, e os índices dos outros dois alvos", () => {
    expect(sql).toMatch(/CREATE INDEX [a-z_]+ ON public\.patrimonio_anexo \(organization_id, ativo_id, tipo\) WHERE apagado_em IS NULL/);
    expect(sql).toMatch(/CREATE INDEX [a-z_]+ ON public\.patrimonio_anexo \(organization_id, licenca_id\) WHERE licenca_id IS NOT NULL AND apagado_em IS NULL/);
    expect(sql).toMatch(/CREATE INDEX [a-z_]+ ON public\.patrimonio_anexo \(organization_id, linha_id\) WHERE linha_id IS NOT NULL AND apagado_em IS NULL/);
  });

  it("RLS ligada e FORCE, nenhuma política e NENHUM privilégio (o pg_default_acl dá ALL a anon, authenticated e service_role)", () => {
    expect(sql).toContain("ALTER TABLE public.patrimonio_anexo ENABLE ROW LEVEL SECURITY;");
    expect(sql).toContain("ALTER TABLE public.patrimonio_anexo FORCE ROW LEVEL SECURITY;");
    expect(sql).toContain("REVOKE ALL ON TABLE public.patrimonio_anexo FROM PUBLIC, anon, authenticated, service_role;");
    expect(sql).not.toMatch(/CREATE POLICY [^;]* ON public\.patrimonio_anexo/);
    expect(sql).not.toMatch(/GRANT [A-Z, ]+ ON (TABLE )?public\.patrimonio_anexo/);
  });
});

describe("as funções internas", () => {
  it("nascem fechadas: REVOKE ALL a PUBLIC, anon, authenticated e service_role", () => {
    for (const f of INTERNAS) {
      expect(sql, f).toContain(`REVOKE ALL ON FUNCTION public.${f} FROM PUBLIC, anon, authenticated, service_role;`);
    }
  });

  it("a lista de anexos só devolve os confirmados e não apagados, e esconde a fatura e o contrato a quem não vê custos", () => {
    const c = colapsar(corpo("patrimonio_anexos_json"));
    expect(c).not.toBe("");
    expect(c).toContain("NOT a.quarentena");
    expect(c).toContain("a.apagado_em IS NULL");
    expect(c).toMatch(/coalesce\(p_custos, false\) OR a\.tipo NOT IN \('fatura', 'contrato'\)/);
    // O termo e a participação identificam a pessoa a quem o ativo estava entregue: só com a permissão de RH com que rpc_ativo_ler mostra essa pessoa.
    expect(c).toMatch(/coalesce\(p_rh, false\) OR a\.tipo NOT IN \('termo', 'participacao'\)/);
    expect(c).toContain("LIMIT 100");
    // Nunca o caminho, o bucket nem o hash: a lista não tem URL.
    expect(c).not.toMatch(/'caminho'|'bucket'|'hash_sha256'|'caminho_quarentena'/);
  });

  it("a autorização decide pelo alvo: ver exige a permissão de ver, escrever a de editar, e a fatura e o contrato exigem ativos.custos.view", () => {
    const c = colapsar(corpo("patrimonio_anexo_autorizar"));
    expect(c).not.toBe("");
    for (const p of ["ativos.view", "ativos.edit", "ativos.licencas.view", "ativos.licencas.edit", "ativos.linhas.view", "ativos.linhas.edit", "ativos.custos.view"]) {
      expect(c, p).toContain(`'${p}'`);
    }
    expect(c).toContain("public.has_anew_permission_in_org(p_uid,");
    expect(c).toContain("'alvo_nao_encontrado'");
    expect(c).toContain("'sem_permissao'");
    expect(c).toMatch(/p_tipo IN \('fatura', 'contrato'\)/);
    // Abrir o termo ou a participação exige a permissão de RH com que rpc_ativo_ler mostra a pessoa; sem ela é como se não existissem.
    expect(c).toMatch(/p_modo = 'ver' AND p_tipo IN \('termo', 'participacao'\) AND NOT coalesce\(public\.has_anew_permission_in_org\(p_uid, 'hr\.pessoas\.retribuicao\.view', p_org\), false\) THEN RETURN 'alvo_nao_encontrado'/);
    // Corre com SECURITY DEFINER e search_path vazio, e nunca usa auth.uid() (quem chama é a Edge Function, com a chave de serviço).
    expect(c).toMatch(/SECURITY DEFINER/);
    expect(c).toMatch(/SET search_path = ''/);
    expect(c).not.toContain("auth.uid()");
  });

  it("a participação válida é a confirmada, não apagada e promovida depois da última reativação; e o ativo desativado lê-se do estado", () => {
    const c = colapsar(corpo("patrimonio_tem_participacao"));
    expect(c).not.toBe("");
    expect(c).toContain("x.tipo = 'participacao' AND NOT x.quarentena AND x.apagado_em IS NULL");
    expect(c).toMatch(/x\.promovido_em > coalesce\(\(SELECT max\(ev\.em\) FROM public\.ativo_eventos ev WHERE ev\.organization_id = p_org AND ev\.ativo_id = p_ativo AND ev\.tipo = 'reativado'\), '-infinity'::timestamptz\)/);
    const d = colapsar(corpo("patrimonio_ativo_desativado"));
    expect(d).toContain("a.estado = 'desativado'");
    expect(d).toContain("a.organization_id = p_org");
  });

  it("a organização do alvo lê-se pela chave primária da própria linha, nunca do pedido", () => {
    const c = colapsar(corpo("patrimonio_anexo_org_do_alvo"));
    expect(c).toContain("FROM public.ativo");
    expect(c).toContain("FROM public.licenca");
    expect(c).toContain("FROM public.linha_comunicacao");
    expect(c).toMatch(/SECURITY DEFINER/);
  });
});

describe("as seis RPC só de service_role", () => {
  it("são SECURITY DEFINER, com search_path vazio, e só o service_role as executa (anon e authenticated nunca)", () => {
    for (const f of RPC_SERVICO) {
      const nomeFn = f.slice(0, f.indexOf("("));
      expect(corpo(nomeFn), nomeFn).not.toBe("");
      expect(colapsar(corpo(nomeFn)), nomeFn).toMatch(/SECURITY DEFINER/);
      expect(colapsar(corpo(nomeFn)), nomeFn).toMatch(/SET search_path = ''/);
      expect(sql, f).toContain(`REVOKE ALL ON FUNCTION public.${f} FROM PUBLIC, anon, authenticated;`);
      expect(sql, f).toContain(`GRANT EXECUTE ON FUNCTION public.${f} TO service_role;`);
    }
    expect(sql).not.toMatch(/GRANT EXECUTE ON FUNCTION public\.rpc_patrimonio_anexo_[a-z_]+\([^)]*\) TO (authenticated|anon|PUBLIC)/);
  });

  it("nenhuma lê a sessão do browser: quem pede vem como argumento (o auth uid que a Edge Function validou) e a organização vem sempre da linha", () => {
    for (const f of RPC_SERVICO) {
      const c = colapsar(corpo(f.slice(0, f.indexOf("("))));
      expect(c, f).toContain("p_auth_uid uuid");
      expect(c, f).not.toContain("auth.uid()");
      expect(c, f).not.toMatch(/p_organization_id/);
    }
  });

  it("reservar recusa com ATV79 o que não é um anexo (tipo, formato, tamanho, nome, tipo que o alvo não aceita), tem um tecto por alvo e cria a linha na quarentena", () => {
    const c = colapsar(corpo("rpc_patrimonio_anexo_reservar"));
    expect(c).toContain("RAISE EXCEPTION 'ATV79'");
    expect(c).toContain("p_tamanho > 15728640");
    expect(c).toMatch(/p_tipo NOT IN \('fatura', 'contrato', 'termo', 'apolice', 'participacao', 'auto_abate', 'garantia', 'foto', 'outro'\)/);
    expect(c).toMatch(/p_alvo <> 'ativo' AND p_tipo NOT IN \('fatura', 'contrato', 'outro'\)/);
    expect(c).toContain("patrimonio_anexo_org_do_alvo(p_alvo, p_alvo_id)");
    expect(c).toContain("patrimonio_anexo_autorizar(p_auth_uid, v_org, p_alvo, 'escrever', p_tipo)");
    expect(c).toContain("'anexo_limite_alvo'");
    expect(c).toContain("'patrimonio-documentos-quarantine'");
    expect(c).toMatch(/INSERT INTO public\.patrimonio_anexo/);
    // O autor é o utilizador da Olyvia dono do auth uid, e a quarentena é a única origem de uma linha nova.
    expect(c).toContain("public.anew_users");
  });

  it("reservar tranca o alvo ANTES de contar o tecto de 60 (reservas em simultâneo não o passam) e recusa num ativo desativado tudo menos o auto de abate", () => {
    const c = colapsar(corpo("rpc_patrimonio_anexo_reservar"));
    expect(c).toContain("pg_advisory_xact_lock(hashtextextended('patrimonio_anexo:' || p_alvo_id::text, 0))");
    expect(c.indexOf("pg_advisory_xact_lock")).toBeGreaterThan(-1);
    expect(c.indexOf("pg_advisory_xact_lock")).toBeLessThan(c.indexOf("SELECT count(*) INTO v_n"));
    expect(c).toContain("v_n >= 60");
    expect(c).toMatch(/IF p_alvo = 'ativo' AND p_tipo <> 'auto_abate' AND public\.patrimonio_ativo_desativado\(v_org, p_alvo_id\) THEN RETURN jsonb_build_object\('erro', 'anexo_ativo_desativado'\)/);
  });

  it("contexto, promover, descartar e remover só deixam mexer quem reservou (promover e descartar) e voltam a autorizar pelo alvo da linha", () => {
    for (const f of ["rpc_patrimonio_anexo_contexto", "rpc_patrimonio_anexo_promover", "rpc_patrimonio_anexo_descartar"]) {
      const c = colapsar(corpo(f));
      expect(c, f).toContain("created_by IS DISTINCT FROM v_anew");
      expect(c, f).toContain("'anexo_nao_encontrado'");
    }
    for (const f of ["rpc_patrimonio_anexo_contexto", "rpc_patrimonio_anexo_promover", "rpc_patrimonio_anexo_remover"]) {
      expect(colapsar(corpo(f)), f).toContain("patrimonio_anexo_autorizar(p_auth_uid, v_a.organization_id,");
    }
    const promover = colapsar(corpo("rpc_patrimonio_anexo_promover"));
    expect(promover).toContain("FOR UPDATE");
    expect(promover).toContain("quarentena = false");
    expect(promover).toContain("hash_sha256 = p_hash");
    expect(promover).toContain("'patrimonio-documentos'");
    // O caminho final tem de começar pela organização da linha e acabar no id do anexo.
    expect(promover).toContain("v_a.organization_id::text || '/'");
    expect(promover).toContain("RAISE EXCEPTION 'ATV79'");
    // A extensão do caminho final tem de condizer com o formato: pdf, jpg ou jpeg, png, webp (nunca um .pdf com image/png).
    expect(promover).toContain("CASE p_mime WHEN 'application/pdf' THEN 'pdf' WHEN 'image/jpeg' THEN '(jpg|jpeg)' WHEN 'image/png' THEN 'png' ELSE 'webp' END");
    expect(promover).not.toContain("\\.(pdf|jpg|png|webp)$");
    expect(tabela("patrimonio_anexo")).toContain("(bin|pdf|jpg|jpeg|png|webp)");
  });

  it("contexto e promover recusam num ativo desativado tudo menos o auto de abate (antes de a Edge Function copiar o objecto)", () => {
    for (const f of ["rpc_patrimonio_anexo_contexto", "rpc_patrimonio_anexo_promover"]) {
      const c = colapsar(corpo(f));
      expect(c, f).toMatch(/v_a\.ativo_id IS NOT NULL AND v_a\.tipo <> 'auto_abate' AND public\.patrimonio_ativo_desativado\(v_a\.organization_id, v_a\.ativo_id\) THEN RETURN jsonb_build_object\('erro', 'anexo_ativo_desativado'\)/);
    }
  });

  it("remover apaga a linha (apagado_em e apagado_por, nunca o DELETE), devolve onde estão os objectos e não deixa tirar a participação de um ativo já desativado", () => {
    const c = colapsar(corpo("rpc_patrimonio_anexo_remover"));
    expect(c).toContain("apagado_em = now()");
    expect(c).toContain("apagado_por = v_anew");
    expect(c).not.toMatch(/DELETE FROM public\.patrimonio_anexo/);
    expect(c).toContain("'bucket', v_a.bucket");
    expect(c).toContain("'caminho_quarentena'");
    // Num ativo desativado nada se remove (não só a participação e o auto de abate).
    expect(c).toMatch(/NOT v_a\.quarentena AND public\.patrimonio_ativo_desativado\(v_a\.organization_id, v_a\.ativo_id\) THEN/);
    expect(c).not.toMatch(/v_a\.tipo IN \('participacao', 'auto_abate'\)/);
    expect(c).toContain("'anexo_ativo_desativado'");
    // Prende o ativo contra uma desativação em simultâneo (o ATV80 lê esta linha).
    expect(c).toMatch(/FROM public\.ativo [a-z]+ WHERE [^;]* FOR UPDATE/);
  });

  it("ver só abre o que está confirmado e não apagado, e a fatura e o contrato só com ativos.custos.view", () => {
    const c = colapsar(corpo("rpc_patrimonio_anexo_ver"));
    expect(c).toMatch(/NOT FOUND OR v_a\.quarentena OR v_a\.apagado_em IS NOT NULL/);
    expect(c).toContain("patrimonio_anexo_autorizar(p_auth_uid, v_a.organization_id,");
    expect(c).toContain("'ver'");
    expect(c).toContain("'nome_original'");
  });
});

describe("as quatro substituições exactas (cada âncora uma só vez, senão a migration pára)", () => {
  const blocos = ["subs_ler_extra", "subs_desativar", "subs_licenca_ler", "subs_linha_ler"] as const;
  const FUNCOES: Record<(typeof blocos)[number], string> = {
    subs_ler_extra: "patrimonio_ler_extra(public.ativo,boolean,boolean,boolean)",
    subs_desativar: "rpc_ativo_desativar(uuid,uuid,date,text,text)",
    subs_licenca_ler: "rpc_licenca_ler(uuid,uuid)",
    subs_linha_ler: "rpc_linha_ler(uuid,uuid)",
  };

  it("lêem o corpo REAL com pg_functiondef, trocam texto de uma só linha, exigem exactamente uma ocorrência e executam o resultado", () => {
    for (const b of blocos) {
      const bloco = blocoDo(b);
      expect(bloco, b).not.toBe("");
      expect(bloco, b).toContain(`pg_get_functiondef('public.${FUNCOES[b]}'::regprocedure)`);
      expect(bloco, b).toContain("<> 1 THEN");
      expect(bloco, b).toContain("EXECUTE v_def;");
      expect(bloco, b).toContain("replace(v_pares[v_i + 1], '<NL>', chr(10))");
      const p = pares(bloco);
      expect(p.length % 2, b).toBe(0);
      for (let i = 0; i < p.length; i += 2) {
        expect(p[i], `${b}: âncora ${i / 2 + 1}`).not.toContain("\n");
        expect(p[i].length, `${b}: âncora ${i / 2 + 1}`).toBeGreaterThan(15);
        // A substituição guarda a âncora (só acrescenta).
        expect(p[i + 1], `${b}: substituição ${i / 2 + 1}`).toContain(p[i]);
      }
    }
  });

  it("o detalhe do ativo, da licença e da linha ganham a chave «anexos», sempre pela função que esconde faturas e contratos a quem não vê custos", () => {
    const ler = pares(blocoDo("subs_ler_extra"));
    expect(ler[1]).toContain("'anexos', public.patrimonio_anexos_json(r.organization_id, 'ativo', r.id, p_custos, public.patrimonio_pode(r.organization_id, 'hr.pessoas.retribuicao.view'))");
    // A chave «tem_participacao» (um booleano, não identifica ninguém) é do ecrã de desativar, que a precisa mesmo sem a permissão de RH.
    expect(ler[1]).toContain("'tem_participacao', public.patrimonio_tem_participacao(r.organization_id, r.id)");
    const lic = pares(blocoDo("subs_licenca_ler"));
    expect(lic[1]).toContain("'anexos', public.patrimonio_anexos_json(p_organization_id, 'licenca', v_l.id, v_custos, false)");
    const lin = pares(blocoDo("subs_linha_ler"));
    expect(lin[1]).toContain("'anexos', public.patrimonio_anexos_json(p_organization_id, 'linha', v_l.id, v_custos, false)");
  });

  it("a perda e o roubo pedem a participação: o ATV80 vem depois das recusas por atribuição (ATV17) e por data (ATV29), antes do UPDATE", () => {
    const p = pares(blocoDo("subs_desativar"));
    expect(p).toHaveLength(2);
    expect(p[0]).toBe("UPDATE public.ativo a");
    const nova = colapsar(p[1]);
    expect(nova).toContain("v_motivo = 'perdido'");
    // A regra da participação válida (confirmada, não apagada e promovida depois da última reativação) vive numa só função, que a leitura do ativo também usa.
    expect(nova).toContain("NOT public.patrimonio_tem_participacao(p_organization_id, p_id)");
    expect(nova).toContain("RAISE EXCEPTION 'ATV80'");
    expect(nova).toContain("Para registar a perda ou o roubo anexe primeiro a participação.");
    // O abate e a venda não exigem nada: a participação só se pede no motivo «perdido», e o auto de abate nunca se exige.
    expect(nova).not.toContain("'abatido'");
    expect(nova).not.toContain("auto_abate'");
    // Mesma assinatura: nunca duas versões.
    expect(sql).not.toMatch(/CREATE (OR REPLACE )?FUNCTION public\.rpc_ativo_desativar/);
    expect(sql).not.toMatch(/DROP FUNCTION/);
  });
});

describe("conferir (corre dentro da transação: se algo falhar, nada fica)", () => {
  const c = blocoDo("conferir");

  it("existe e vem depois da recarga da cache do PostgREST", () => {
    expect(c).not.toBe("");
    expect(sql.indexOf("NOTIFY pgrst, 'reload schema'")).toBeGreaterThan(-1);
    expect(sql.indexOf("NOTIFY pgrst, 'reload schema'")).toBeLessThan(sql.indexOf("DO $conferir$"));
  });

  it("confere a tabela (RLS FORCE, sem políticas, sem privilégios para ninguém de fora) e que os buckets ficaram privados", () => {
    expect(c).toContain("relrowsecurity AND c.relforcerowsecurity");
    expect(c).toContain("has_table_privilege(v_papel, v_oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN')");
    expect(c).toContain("b.public");
    expect(c).toContain("b.file_size_limit");
    expect(c).toContain("patrimonio_documentos_fechados");
  });

  it("confere as internas fechadas e as seis RPC (só service_role, SECURITY DEFINER, search_path vazio, uma só de cada nome)", () => {
    expect(c).toContain("has_function_privilege(v_papel, v_oid, 'EXECUTE')");
    for (const f of RPC_SERVICO) expect(c, f).toContain(f.slice(0, f.indexOf("(")));
    expect(c).toMatch(/has_function_privilege\('service_role', p\.oid, 'EXECUTE'\)/);
    expect(c).toMatch(/NOT has_function_privilege\('anon', p\.oid, 'EXECUTE'\)/);
    expect(c).toMatch(/NOT has_function_privilege\('authenticated', p\.oid, 'EXECUTE'\)/);
    for (const f of ["patrimonio_ler_extra", "rpc_ativo_desativar", "rpc_licenca_ler", "rpc_linha_ler"]) expect(c, f).toContain(`'${f}'`);
    expect(c).toMatch(/existe ' \|\| v_n::text \|\| ' vezes \(esperado 1\)/);
  });

  it("as substituições mantiveram os direitos: as duas leituras e a desativação continuam sem EXECUTE para anon e service_role, e a interna fechada a todos", () => {
    expect(c).toContain("rpc_ativo_desativar(uuid, uuid, date, text, text)");
    expect(c).toMatch(/has_function_privilege\('anon', to_regprocedure\(v_f\), 'EXECUTE'\)|has_function_privilege\(v_papel, to_regprocedure\(v_f\), 'EXECUTE'\)/);
  });

  it("corre as CHECK a recusar o que não serve e a RPC de reservar sem alvo", () => {
    expect(c).toContain("check_violation");
    expect(c).toMatch(/INSERT INTO public\.patrimonio_anexo/);
    // Uma reserva num alvo que não existe responde alvo_nao_encontrado e um pedido inválido sobe ATV79.
    expect(c).toContain("alvo_nao_encontrado");
    expect(c).toContain("ATV79");
  });

  it("confere as guardas novas: lock do tecto, extensão pelo formato, ativo desativado e a permissão de RH ao abrir o termo e a participação", () => {
    expect(c).toContain("AN38");
    expect(c).toContain("pg_advisory_xact_lock");
    expect(c).toContain("CASE p_mime WHEN");
    expect(c).toContain("patrimonio_ativo_desativado");
    expect(c).toContain("hr.pessoas.retribuicao.view");
    expect(c).toContain("patrimonio_tem_participacao");
  });

  it("confere o texto das quatro substituições: a chave «anexos» nas três leituras e o ATV80 na desativação", () => {
    expect(c).toContain("'anexos'");
    expect(c).toContain("ATV80");
    expect(c).toContain("patrimonio_anexos_json");
    expect(c).toContain("kit_pecas");
    // Uma leitura sem custos nunca traz a chave de uma fatura nem de um contrato.
    expect(c).toMatch(/fatura/);
  });
});

describe("o que a migration NÃO faz", () => {
  it("não mexe nas requisições, na Frota, nos alertas, nas permissões nem na saída do colaborador (HRV14)", () => {
    expect(sql).not.toMatch(/rpc_hr_vinculo_terminar|ativos_itens_por_devolver|rpc_ativos_por_devolver/);
    expect(sql).not.toMatch(/fleet_|cg_ler|pg_cron|cron\.schedule/);
    expect(sql).not.toMatch(/rpc_ativo_criar|rpc_ativo_alterar/);
    expect(sql).not.toMatch(/ALTER TABLE public\.(ativo|licenca|linha_comunicacao|patrimonio_eventos)\b/);
  });

  it("diz no cabeçalho que entra junto com o código, só na base de RH, e como se reverte", () => {
    expect(bruto).toMatch(/ENTRA JUNTO COM O C[ÓO]DIGO/);
    expect(bruto).toMatch(/patrimonio-anexo/);
    expect(bruto).toMatch(/uetjghdkwbywbftedtth/);
    expect(bruto).toMatch(/COMO SE REVERTE/);
    expect(bruto).toMatch(/ATV79/);
    expect(bruto).toMatch(/ATV80/);
  });
});
