/**
 * @vitest-environment node
 */
// 30/11, parte P7 do plano dos Ativos: a migration 20270132900000 (viaturas: contrato, código, cartão, Via Verde, GPS, e a empresa utilizadora) lida como TEXTO, antes de qualquer
// push. Confere: CRLF por bytes 0x0D, uma só transação, as duas tabelas (RLS FORCE sem políticas e sem grants; nenhuma coluna com o número do cartão; os CHECK do cartão de 4
// dígitos, do IMEI de 15 e do contrato), o REVOKE explícito em tudo o que nasce (o pg_default_acl dá ALL a anon, authenticated e service_role), as cinco RPC (ATV81 a ATV83,
// fleet.view, fleet.manage e fleet.costs, ativos.edit na cedência de um ativo), as guardas de organização (a Frota não tem UNIQUE (id, organization_id): gatilho, sem mexer na Frota)
// e a recusa de nada mexer na Frota (nem RLS, nem vista, nem RPC, nem constraints). Erros de tipo do SQL só se apanham a correr (o push é atómico): aqui só se confere o texto.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// O nome não leva «ativo»: os testes das migrations de Ativos fecham a lista dos ficheiros que o têm.
const nome = "20270132900000_patrimonio_viaturas.sql";
const pasta = resolve(process.cwd(), "supabase/migrations");
const caminho = resolve(pasta, nome);
const bytes = existsSync(caminho) ? readFileSync(caminho) : Buffer.alloc(0);
const bruto = bytes.toString("utf8");
// Sem comentários, mas com as linhas e os espaços como estão.
const semComentarios = bruto.split(/\r?\n/).map((l) => l.replace(/--.*$/, "")).join("\n");
// Sem comentários e com os espaços colapsados (para as frases de SQL).
const sql = semComentarios.replace(/\s+/g, " ");

const TABELAS = ["viatura_patrimonio", "patrimonio_cedencia"] as const;
const INTERNAS = [
  "patrimonio_viatura_guarda()",
  "patrimonio_cedencia_guarda()",
  "patrimonio_cedidos_viaturas(uuid, date)",
  "patrimonio_cedidos_ativos(uuid, date)",
];
const RPC_NOVAS = [
  "rpc_viaturas_patrimonio_listar(uuid)",
  "rpc_viatura_patrimonio_gravar(uuid, uuid, jsonb)",
  "rpc_patrimonio_cedencia_gravar(uuid, uuid, uuid, uuid, date, date, text)",
  "rpc_patrimonio_cedencia_terminar(uuid, uuid, date)",
  "rpc_patrimonio_cedidos_listar(uuid)",
];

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

/** O bloco DO de conferir (do `DO $conferir$` ao seu fecho). */
const conferir = (): string => {
  const i = semComentarios.indexOf("DO $conferir$");
  if (i < 0) return "";
  const f = semComentarios.indexOf("$conferir$;", i + 10);
  return f < 0 ? "" : semComentarios.slice(i, f + 11);
};

const colapsar = (t: string): string => t.replace(/\s+/g, " ");
const ocorrencias = (texto: string, parte: string): number => (parte === "" ? 0 : texto.split(parte).length - 1);

describe(`migration ${nome}`, () => {
  it("existe, tem o carimbo certo (um só ficheiro, depois da última aplicada no remoto) e o nome não leva «ativo»", () => {
    expect(bytes.length).toBeGreaterThan(0);
    expect(nome).not.toMatch(/ativo/);
    expect(readdirSync(pasta).filter((f) => f.startsWith("20270132900000_"))).toEqual([nome]);
    // A última aplicada no remoto é a 20270132850000 (lido em schema_migrations a 30/11).
    expect(nome.slice(0, 14) > "20270132850000").toBe(true);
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

  it("o cabeçalho diz que é só da base de RH, que entra junto com o código, e não toca no supervisor de obra, no SMS nem nas permissões", () => {
    expect(bruto).toMatch(/Só base de RH/);
    expect(bruto).toMatch(/junto com o c[óo]digo/i);
    expect(bruto).not.toContain("20270130500000");
    expect(bruto).not.toMatch(/supervisor_de_obra/);
    expect(bruto).not.toMatch(/_shared/);
    // Nenhuma permissão nova: fleet.view, fleet.manage, fleet.costs e ativos.edit já existem.
    expect(sql).not.toMatch(/INSERT INTO public\.anew_(permissions|role_permissions)/);
  });

  it("é uma só transação, com lock_timeout, e sem apagar, refazer nem dar direitos a nada", () => {
    expect(sql.match(/\bBEGIN;/g)).toHaveLength(1);
    expect(sql.match(/\bCOMMIT;/g)).toHaveLength(1);
    expect(sql).toMatch(/SET LOCAL lock_timeout = '5s'/);
    for (const proibido of [
      /DROP TABLE/, /DROP COLUMN/, /DROP POLICY/, /DROP FUNCTION/, /DROP CONSTRAINT/, /CREATE POLICY/, /CREATE OR REPLACE FUNCTION/, /CREATE (OR REPLACE )?VIEW/,
      /GRANT [A-Z, ]+ ON TABLE/, /DELETE FROM/, /TRUNCATE TABLE/, /ALTER TABLE public\.ativo\b/,
    ]) {
      expect(sql).not.toMatch(proibido);
    }
    // Nada de GRANT a anon, nem a service_role, nem a PUBLIC.
    expect(sql).not.toMatch(/GRANT [^;]* TO (PUBLIC|anon|service_role)/);
  });

  it("não mexe na Frota: nenhuma tabela, constraint, gatilho, vista nem RPC dela (só se lê, e as permissões vêm de fn_fleet_assert e fn_fleet_can)", () => {
    expect(sql).not.toMatch(/ALTER TABLE public\.fleet_/);
    expect(sql).not.toMatch(/ON public\.fleet_(vehicles|compliance)\b/);
    expect(sql).not.toMatch(/CREATE (UNIQUE )?INDEX [^;]* ON public\.fleet_/);
    expect(sql).not.toMatch(/fleet_v_vehicles/);
    expect(sql).not.toMatch(/FUNCTION public\.(rpc|fn)_fleet_/);
    expect(sql).not.toMatch(/rpc_ativo_(criar|alterar|desativar)|rpc_hr_vinculo_terminar|fn_fleet_daily_alerts/);
    expect(sql).not.toMatch(/INSERT INTO public\.fleet_|UPDATE public\.fleet_|DELETE FROM public\.fleet_/);
    expect(sql).toContain("public.fn_fleet_assert(");
    expect(sql).toContain("public.fn_fleet_can(");
  });

  it("os RAISE EXCEPTION não usam % (a mensagem concatena-se), e as colunas do catálogo concatenam-se com ::text", () => {
    for (const r of sql.match(/RAISE EXCEPTION [^;]*;/g) ?? []) expect(r).not.toMatch(/(?<!%)%/);
    expect(sql).not.toMatch(/\b(contype|relkind|typtype|prokind|provolatile)\s*\|\|/);
    expect(sql).not.toMatch(/\|\|\s*(contype|relkind|typtype|prokind|provolatile)\b/);
  });

  it("os códigos de erro novos são ATV81 a ATV83 (sem buracos, sem repetir os das partes anteriores); o ATV60 só aparece como o que o gravar converte em ATV82", () => {
    const codigos = new Set(sql.match(/ATV\d{2}/g) ?? []);
    expect([...codigos].sort()).toEqual(["ATV60", "ATV81", "ATV82", "ATV83"]);
    expect(ocorrencias(sql, "ATV60")).toBe(1);
    expect(sql).toContain("IF SQLERRM <> 'ATV60' THEN");
    expect(sql).toMatch(/RAISE EXCEPTION 'ATV82' USING ERRCODE = 'P0001', DETAIL = v_det/);
  });

  it("guardas iniciais: as tabelas e as funções novas não existem, as dependências sim, e os códigos ATV81 a ATV83 não estão em nenhuma função", () => {
    const g = colapsar(semComentarios.slice(semComentarios.indexOf("DO $guardas$"), semComentarios.indexOf("$guardas$;")));
    expect(g).toContain("to_regclass('public.viatura_patrimonio') IS NOT NULL");
    expect(g).toContain("to_regclass('public.patrimonio_cedencia') IS NOT NULL");
    for (const f of [...INTERNAS, ...RPC_NOVAS].map((x) => x.slice(0, x.indexOf("(")))) expect(g, f).toContain(`'${f}'`);
    for (const dep of [
      "public.patrimonio_mesmo_grupo(uuid, uuid)", "public.patrimonio_pode(uuid, text)", "public.ativos_exigir(uuid, text)", "public.ativos_hoje()", "public.ativos_proximo_codigo(uuid, text, text)",
      "public.patrimonio_dado_texto(jsonb, text, integer)", "public.patrimonio_dado_inteiro(jsonb, text, integer, integer)", "public.patrimonio_dado_data(jsonb, text, date, date)",
      "public.fn_fleet_assert(uuid, text[], uuid)", "public.fn_fleet_can(uuid, text)",
    ]) {
      expect(g, dep).toContain(`to_regprocedure('${dep}') IS NULL`);
    }
    // As permissões que as RPC pedem existem (e nenhuma é criada aqui).
    expect(g).toMatch(/'fleet\.view'.*'fleet\.manage'.*'fleet\.costs'.*'ativos\.view'.*'ativos\.edit'/);
    // A chave única em que a chave estrangeira composta do ativo assenta.
    expect(g).toContain("ativo_id_org_key");
    // ATV81 a ATV83 ainda não estão em nenhuma função do esquema.
    expect(g).toMatch(/prosrc[^;]*ATV8\[123\]/);
  });
});

describe("as duas tabelas", () => {
  it("viatura_patrimonio é 1 para 1 com fleet_vehicles (vehicle_id é a chave) e guarda só o que o plano diz", () => {
    const t = colapsar(tabela("viatura_patrimonio"));
    expect(t).not.toBe("");
    expect(t).toMatch(/vehicle_id uuid PRIMARY KEY REFERENCES public\.fleet_vehicles\(id\) ON DELETE (CASCADE|RESTRICT)/);
    expect(t).toMatch(/organization_id uuid NOT NULL REFERENCES public\.anew_organizations\(id\)/);
    expect(t).toMatch(/\bcodigo text NOT NULL\b/);
    expect(t).toMatch(/\bcodigo_antigo text\b/);
    expect(t).toMatch(/\bcontrato_inicio date\b/);
    expect(t).toMatch(/\bcontrato_fim date\b/);
    expect(t).toMatch(/\bkm_contratados integer\b/);
    expect(t).toMatch(/\bcontrato_meses integer\b/);
    expect(t).toMatch(/\bmanutencao_incluida boolean NOT NULL DEFAULT false\b/);
    expect(t).toMatch(/\bseguro_incluido boolean NOT NULL DEFAULT false\b/);
    expect(t).toMatch(/\bcartao_combustivel_ultimos4 text\b/);
    expect(t).toMatch(/\bvia_verde_id text\b/);
    expect(t).toMatch(/\bgps_imei text\b/);
  });

  it("os CHECK: contrato (fim depois do início, meses 1 a 120, km maior que zero), cartão só com 4 dígitos, Via Verde alfanumérica de 4 a 40 e IMEI de 15 dígitos", () => {
    const t = colapsar(tabela("viatura_patrimonio"));
    expect(t).toMatch(/CHECK \(contrato_fim IS NULL OR contrato_inicio IS NULL OR contrato_fim > contrato_inicio\)/);
    expect(t).toMatch(/CHECK \(km_contratados IS NULL OR km_contratados > 0\)/);
    expect(t).toMatch(/CHECK \(contrato_meses IS NULL OR contrato_meses BETWEEN 1 AND 120\)/);
    expect(t).toContain("cartao_combustivel_ultimos4 IS NULL OR cartao_combustivel_ultimos4 ~ '^[0-9]{4}$'");
    expect(t).toContain("via_verde_id IS NULL OR via_verde_id ~ '^[A-Za-z0-9]{4,40}$'");
    expect(t).toContain("gps_imei IS NULL OR gps_imei ~ '^[0-9]{15}$'");
    expect(t).toMatch(/CHECK \(codigo = btrim\(codigo\) AND length\(codigo\) BETWEEN 1 AND 40\)/);
  });

  it("o código é único por organização (sem distinguir maiúsculas), e o código antigo não é único", () => {
    expect(sql).toMatch(/CREATE UNIQUE INDEX viatura_patrimonio_org_codigo_key ON public\.viatura_patrimonio \(organization_id, lower\(codigo\)\)/);
    expect(sql).not.toMatch(/UNIQUE[^;]*codigo_antigo/);
  });

  it("nenhuma coluna guarda o número completo do cartão, uma palavra-passe, um PIN ou uma chave", () => {
    for (const t of TABELAS) {
      for (const coluna of tabela(t).match(/^\s{2}([a-z_0-9]+)\s/gm) ?? []) {
        expect(coluna.trim(), `${t}.${coluna.trim()}`).not.toMatch(/(senha|password|passwd|pin|puk|segredo|secret|token|chave|key|numero_cartao|cartao_numero|pan)$/);
      }
    }
    // A única coluna do cartão é a dos últimos 4 dígitos.
    expect(colapsar(tabela("viatura_patrimonio")).match(/\bcartao\w*/g)).toEqual(["cartao_combustivel_ultimos4", "cartao_combustivel_ultimos4", "cartao_combustivel_ultimos4"]);
  });

  it("patrimonio_cedencia: a proprietária, a utilizadora, uma viatura OU um ativo (nunca os dois), outra empresa, datas coerentes, e uma só aberta por alvo", () => {
    const t = colapsar(tabela("patrimonio_cedencia"));
    expect(t).not.toBe("");
    expect(t).toMatch(/organization_id uuid NOT NULL REFERENCES public\.anew_organizations\(id\)/);
    expect(t).toMatch(/org_utilizadora_id uuid NOT NULL REFERENCES public\.anew_organizations\(id\)/);
    expect(t).toMatch(/vehicle_id uuid REFERENCES public\.fleet_vehicles\(id\)/);
    expect(t).toMatch(/\bativo_id uuid\b/);
    expect(t).toContain("FOREIGN KEY (ativo_id, organization_id) REFERENCES public.ativo(id, organization_id)");
    expect(t).toContain("CHECK (num_nonnulls(vehicle_id, ativo_id) = 1)");
    expect(t).toContain("CHECK (org_utilizadora_id <> organization_id)");
    expect(t).toMatch(/CHECK \(ate IS NULL OR ate >= desde\)/);
    expect(t).toMatch(/\bdesde date NOT NULL\b/);
    expect(t).toMatch(/\bate date\b/);
    expect(t).toMatch(/\bnota text\b/);
    expect(sql).toMatch(/CREATE UNIQUE INDEX patrimonio_cedencia_viatura_aberta_key ON public\.patrimonio_cedencia \(vehicle_id\) WHERE ate IS NULL AND vehicle_id IS NOT NULL/);
    expect(sql).toMatch(/CREATE UNIQUE INDEX patrimonio_cedencia_ativo_aberta_key ON public\.patrimonio_cedencia \(ativo_id\) WHERE ate IS NULL AND ativo_id IS NOT NULL/);
  });

  it("as duas: RLS ligada e FORCE, nenhuma política, e REVOKE ALL a PUBLIC, anon, authenticated e service_role (o pg_default_acl dá ALL a três deles)", () => {
    for (const t of TABELAS) {
      expect(sql).toContain(`ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;`);
      expect(sql).toContain(`ALTER TABLE public.${t} FORCE ROW LEVEL SECURITY;`);
      expect(sql).toContain(`REVOKE ALL ON TABLE public.${t} FROM PUBLIC, anon, authenticated, service_role;`);
    }
    expect(sql).not.toMatch(/CREATE POLICY/);
    // Nenhuma sequência nova (as chaves são uuid): nada a revogar nem a deixar.
    expect(sql).not.toMatch(/CREATE SEQUENCE|bigserial|serial\b|GENERATED [A-Z ]+ AS IDENTITY/);
  });

  it("cada tabela tem comentário (diz que não tem políticas nem grants e desde quando)", () => {
    for (const t of TABELAS) {
      const m = new RegExp(`COMMENT ON TABLE public\\.${t} IS '([^']*)'`).exec(sql);
      expect(m, t).not.toBeNull();
      expect(m?.[1], t).toMatch(/sem políticas e sem grants/);
      expect(m?.[1], t).toContain("20270132900000");
    }
  });
});

describe("os gatilhos e as funções internas", () => {
  it("as quatro funções internas não ficam executáveis por ninguém de fora (REVOKE ALL a PUBLIC, anon, authenticated e service_role)", () => {
    for (const f of INTERNAS) {
      expect(sql, f).toContain(`REVOKE ALL ON FUNCTION public.${f} FROM PUBLIC, anon, authenticated, service_role;`);
      expect(sql, f).not.toMatch(new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${f.slice(0, f.indexOf("("))}`));
    }
  });

  it("a guarda da viatura confirma a organização da viatura (a Frota não tem UNIQUE (id, organization_id)), a imutabilidade e a colisão do código com um ativo", () => {
    const f = colapsar(corpo("patrimonio_viatura_guarda"));
    expect(f).not.toBe("");
    expect(f).toContain("SECURITY DEFINER");
    expect(f).toContain("SET search_path = ''");
    expect(f).toMatch(/FROM public\.fleet_vehicles fv WHERE fv\.id = NEW\.vehicle_id AND fv\.organization_id = NEW\.organization_id/);
    expect(f).toContain("RAISE EXCEPTION 'ATV81'");
    expect(f).toMatch(/NEW\.vehicle_id IS DISTINCT FROM OLD\.vehicle_id OR NEW\.organization_id IS DISTINCT FROM OLD\.organization_id/);
    expect(f).toMatch(/FROM public\.ativo a WHERE a\.organization_id = NEW\.organization_id AND a\.codigo IS NOT NULL AND lower\(a\.codigo\) = lower\(NEW\.codigo\)/);
    expect(sql).toMatch(/CREATE TRIGGER trg_viatura_patrimonio_guarda BEFORE INSERT OR UPDATE ON public\.viatura_patrimonio FOR EACH ROW EXECUTE FUNCTION public\.patrimonio_viatura_guarda\(\)/);
  });

  it("a guarda da cedência: a viatura é da proprietária, só se termina, e as datas nunca se sobrepõem no mesmo alvo (com o trinco por alvo)", () => {
    const f = colapsar(corpo("patrimonio_cedencia_guarda"));
    expect(f).not.toBe("");
    expect(f).toContain("SECURITY DEFINER");
    expect(f).toContain("SET search_path = ''");
    expect(f).toMatch(/FROM public\.fleet_vehicles fv WHERE fv\.id = NEW\.vehicle_id AND fv\.organization_id = NEW\.organization_id/);
    expect(f).toContain("pg_advisory_xact_lock(hashtextextended('patrimonio_cedencia:'");
    expect(f).toMatch(/c\.desde <= coalesce\(NEW\.ate, 'infinity'::date\) AND NEW\.desde <= coalesce\(c\.ate, 'infinity'::date\)/);
    expect(f).toMatch(/c\.vehicle_id = NEW\.vehicle_id OR c\.ativo_id = NEW\.ativo_id/);
    expect(f).toContain("NEW.org_utilizadora_id IS DISTINCT FROM OLD.org_utilizadora_id");
    expect(f).toContain("RAISE EXCEPTION 'ATV83'");
    expect(sql).toMatch(/CREATE TRIGGER trg_patrimonio_cedencia_guarda BEFORE INSERT OR UPDATE ON public\.patrimonio_cedencia FOR EACH ROW EXECUTE FUNCTION public\.patrimonio_cedencia_guarda\(\)/);
  });

  it("as leituras das cedências a uma empresa não levam custos nem dados da Frota além da matrícula, marca, modelo e código", () => {
    for (const fn of ["patrimonio_cedidos_viaturas", "patrimonio_cedidos_ativos"]) {
      const f = colapsar(corpo(fn));
      expect(f, fn).not.toBe("");
      expect(f, fn).not.toMatch(/monthly_rent|renda|amount|valor|custo|odometer|km_/);
      expect(f, fn).toContain("c.org_utilizadora_id = p_org");
      expect(f, fn).toMatch(/c\.desde <= p_hoje AND \(c\.ate IS NULL OR c\.ate >= p_hoje\)/);
    }
    expect(colapsar(corpo("patrimonio_cedidos_viaturas"))).toMatch(/fv\.organization_id = c\.organization_id AND fv\.deleted_at IS NULL/);
    expect(colapsar(corpo("patrimonio_cedidos_ativos"))).toMatch(/a\.organization_id = c\.organization_id AND a\.estado = 'ativo'/);
  });
});

describe("as cinco RPC", () => {
  it("existem, são SECURITY DEFINER com search_path vazio, e só authenticated as executa (anon e service_role nunca)", () => {
    for (const r of RPC_NOVAS) {
      const nomeRpc = r.slice(0, r.indexOf("("));
      const f = colapsar(corpo(nomeRpc));
      expect(f, r).not.toBe("");
      expect(f, r).toContain("SECURITY DEFINER");
      expect(f, r).toContain("SET search_path = ''");
      expect(sql, r).toContain(`REVOKE ALL ON FUNCTION public.${r} FROM PUBLIC, anon, service_role;`);
      expect(sql, r).toContain(`GRANT EXECUTE ON FUNCTION public.${r} TO authenticated;`);
      expect(sql, r).toMatch(new RegExp(`COMMENT ON FUNCTION public\\.${nomeRpc.replace(/[()]/g, "")}\\(`));
    }
    expect(sql).not.toMatch(/GRANT EXECUTE ON FUNCTION [^;]* TO (PUBLIC|anon|service_role)/);
  });

  it("a lista pede fleet.view; a renda e o valor do seguro só com fleet.costs; o cartão, a Via Verde e o GPS só com fleet.manage", () => {
    const f = colapsar(corpo("rpc_viaturas_patrimonio_listar"));
    expect(f).toContain("PERFORM public.fn_fleet_assert(p_organization_id, ARRAY['fleet.view'])");
    expect(f).toContain("v_custos := public.fn_fleet_can(p_organization_id, 'fleet.costs')");
    expect(f).toContain("v_gerir := public.fn_fleet_can(p_organization_id, 'fleet.manage')");
    // Cada chave de custo só aparece dentro de um ramo condicionado (e só aí).
    expect(ocorrencias(f, "'renda_mensal'")).toBe(1);
    expect(ocorrencias(f, "'seguro_valor'")).toBe(1);
    expect(f).toMatch(/CASE WHEN v_custos THEN jsonb_build_object\('renda_mensal', fv\.monthly_rent, 'seguro_valor', seg\.amount\)/);
    expect(f).toMatch(/CASE WHEN v_gerir THEN jsonb_build_object\('cartao_combustivel_ultimos4', vp\.cartao_combustivel_ultimos4, 'via_verde_id', vp\.via_verde_id, 'gps_imei', vp\.gps_imei\)/);
    // Só viaturas da organização, vivas, e o seguro e a inspeção em vigor (is_current).
    expect(f).toMatch(/fv\.organization_id = p_organization_id AND fv\.deleted_at IS NULL/);
    expect(f).toMatch(/fc\.kind = 'insurance' AND fc\.is_current/);
    expect(f).toMatch(/fc\.kind = 'inspection' AND fc\.is_current/);
    expect(f).toContain("vp.organization_id = fv.organization_id");
    // As viaturas cedidas a esta organização vêm da leitura interna (sem custos), e as empresas do grupo só a quem gere.
    expect(f).toContain("public.patrimonio_cedidos_viaturas(p_organization_id, v_hoje)");
    expect(f).toMatch(/IF v_gerir THEN/);
    expect(f).toContain("public.patrimonio_mesmo_grupo(p_organization_id, o.id)");
    expect(f).toMatch(/LIMIT c_limite/);
  });

  it("gravar pede fleet.manage, recusa chaves desconhecidas, valida como os CHECK (ATV82) e gera o código pelo mesmo contador (ativos_proximo_codigo, pessoa e viatura)", () => {
    const f = colapsar(corpo("rpc_viatura_patrimonio_gravar"));
    expect(f).toContain("PERFORM public.fn_fleet_assert(p_organization_id, ARRAY['fleet.manage'])");
    expect(f).toMatch(/c_chaves constant text\[\] := ARRAY\['contrato_inicio', 'contrato_fim', 'contrato_meses', 'km_contratados', 'manutencao_incluida', 'seguro_incluido', 'cartao_combustivel_ultimos4', 'via_verde_id', 'gps_imei', 'codigo_antigo'\]/);
    expect(f).toContain("NOT (v_chave = ANY (c_chaves))");
    expect(f).toMatch(/FROM public\.fleet_vehicles fv WHERE fv\.id = p_vehicle_id AND fv\.organization_id = p_organization_id AND fv\.deleted_at IS NULL/);
    expect(f).toContain("RAISE EXCEPTION 'ATV81'");
    expect(f).toContain("pg_advisory_xact_lock(hashtextextended('viatura_patrimonio:'");
    expect(f).toContain("public.ativos_proximo_codigo(p_organization_id, 'pessoa', 'viatura')");
    // O cartão: só 4 dígitos, e quem o escreve completo recebe o motivo, não o número.
    expect(f).toContain("cartao_combustivel_ultimos4: guarde só os últimos 4 dígitos");
    expect(f).toMatch(/v_t !~ '\^\[0-9\]\{4\}\$'/);
    expect(f).toMatch(/v_t !~ '\^\[0-9\]\{15\}\$'/);
    expect(f).toMatch(/v_t !~ '\^\[A-Za-z0-9\]\{4,40\}\$'/);
    expect(f).toContain("patrimonio_dado_inteiro(p_dados, 'contrato_meses', 1, 120)");
    expect(f).toContain("patrimonio_dado_inteiro(p_dados, 'km_contratados', 1, 5000000)");
    // O ATV82 nunca devolve o valor recebido (o cartão não vai para a mensagem nem para o DETAIL).
    for (const r of f.match(/RAISE EXCEPTION 'ATV82'[^;]*;/g) ?? []) expect(r).not.toMatch(/p_dados ->>|v_t ::|\|\| v_t/);
    expect(f).toMatch(/updated_at = now\(\), updated_by = v_actor/);
  });

  it("a cedência: viatura com fleet.manage ou ativo com ativos.edit na proprietária, empresa do mesmo grupo (patrimonio_mesmo_grupo), e as datas validadas (ATV83)", () => {
    const f = colapsar(corpo("rpc_patrimonio_cedencia_gravar"));
    expect(f).toContain("num_nonnulls(p_vehicle_id, p_ativo_id) <> 1");
    expect(f).toContain("PERFORM public.fn_fleet_assert(p_organization_id, ARRAY['fleet.manage'])");
    expect(f).toContain("public.ativos_exigir(p_organization_id, 'ativos.edit')");
    expect(f).toContain("public.patrimonio_mesmo_grupo(p_organization_id, p_org_utilizadora_id)");
    expect(f).toMatch(/p_org_utilizadora_id = p_organization_id/);
    expect(f).toContain("RAISE EXCEPTION 'ATV83'");
    expect(f).toContain("RAISE EXCEPTION 'ATV81'");
    expect(f).toMatch(/INSERT INTO public\.patrimonio_cedencia \(organization_id, org_utilizadora_id, vehicle_id, ativo_id, desde, ate, nota, created_by\)/);
    // Não se pede nenhuma permissão na empresa utilizadora (a decisão é de quem cede) e o ativo cedido tem de estar ativo.
    expect(f).toMatch(/a\.estado = 'ativo'/);
  });

  it("terminar: só quem tem a permissão do alvo (fleet.manage na viatura, ativos.edit no ativo); nunca antes do início; uma terminada não se termina outra vez", () => {
    const f = colapsar(corpo("rpc_patrimonio_cedencia_terminar"));
    expect(f).toContain("public.fn_fleet_can(p_organization_id, 'fleet.manage') OR public.patrimonio_pode(p_organization_id, 'ativos.edit')");
    expect(f).toMatch(/FROM public\.patrimonio_cedencia c WHERE c\.id = p_id AND c\.organization_id = p_organization_id FOR UPDATE/);
    expect(f).toContain("RAISE EXCEPTION 'ATV83'");
    expect(f).toMatch(/UPDATE public\.patrimonio_cedencia c SET ate = /);
    // Só se muda o fim: nunca a empresa, o alvo nem o início.
    expect(f).not.toMatch(/SET [^;]*(org_utilizadora_id|vehicle_id|ativo_id|desde) =/);
  });

  it("as cedências recebidas: fleet.view para as viaturas e ativos.view para os ativos, cada uma só a quem a tem; sem nenhuma, recusa", () => {
    const f = colapsar(corpo("rpc_patrimonio_cedidos_listar"));
    expect(f).toContain("public.fn_fleet_can(p_organization_id, 'fleet.view')");
    expect(f).toContain("public.patrimonio_pode(p_organization_id, 'ativos.view')");
    expect(f).toContain("RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501'");
    expect(f).toContain("public.patrimonio_cedidos_viaturas(p_organization_id, v_hoje)");
    expect(f).toContain("public.patrimonio_cedidos_ativos(p_organization_id, v_hoje)");
    expect(f).toMatch(/CASE WHEN v_frota THEN/);
    expect(f).toMatch(/CASE WHEN v_ativos THEN/);
  });

  it("o ATV82 e o ATV83 dizem o motivo em pt-PT no DETAIL, com a chave à frente (para o ecrã a pôr no campo certo)", () => {
    const g = colapsar(corpo("rpc_viatura_patrimonio_gravar"));
    expect(g).toMatch(/DETAIL = 'contrato_fim: /);
    expect(g).toMatch(/DETAIL = 'gps_imei: /);
    const c = colapsar(corpo("rpc_patrimonio_cedencia_gravar"));
    expect(c).toMatch(/DETAIL = '[A-Za-zÀ-ÿ ]+/);
  });

  it("uma cedência começa hoje ou antes: um início depois de hoje (Europe/Lisbon, ativos_hoje) é ATV83 com a chave do campo (desde), e o ecrã não o oferece", () => {
    const c = colapsar(corpo("rpc_patrimonio_cedencia_gravar"));
    expect(c).toContain("v_hoje date := public.ativos_hoje()");
    expect(c).toMatch(/IF v_desde > v_hoje THEN RAISE EXCEPTION 'ATV83' USING ERRCODE = 'P0001', DETAIL = 'desde: Uma cedência começa hoje ou antes\.';/);
    // A data muito antiga continua recusada, e já não há margem para o futuro (a lista só mostra a cedência em vigor hoje).
    expect(c).toMatch(/v_desde < DATE '2000-01-01'/);
    expect(c).not.toMatch(/v_hoje \+ 365/);
  });

  it("o ATV83 diz a chave do campo no DETAIL (empresa, desde, ate, nota) para o ecrã o pôr junto do campo certo", () => {
    const c = colapsar(corpo("rpc_patrimonio_cedencia_gravar"));
    expect(c).toMatch(/DETAIL = 'empresa: A empresa utilizadora tem de ser outra empresa\.'/);
    expect(c).toMatch(/DETAIL = 'empresa: A empresa utilizadora não é do mesmo grupo\.'/);
    expect(c).toMatch(/DETAIL = 'desde: A data de início está fora do intervalo permitido\.'/);
    expect(c).toMatch(/DETAIL = 'ate: A data de fim não pode ser anterior ao início\.'/);
    expect(c).toMatch(/DETAIL = 'nota: A nota tem no máximo 500 caracteres, sem caracteres de controlo\.'/);
    const g = colapsar(corpo("patrimonio_cedencia_guarda"));
    expect(g).toMatch(/DETAIL = 'desde: Já está cedida nessas datas\.'/);
    const t = colapsar(corpo("rpc_patrimonio_cedencia_terminar"));
    expect(t).toMatch(/DETAIL = 'ate: A cedência não pode terminar antes de ter começado\.'/);
    expect(t).toMatch(/DETAIL = 'ate: A nova data de fim não pode ser depois da atual\.'/);
  });
});

describe("a conferência no fim e a cache do PostgREST", () => {
  it("termina com NOTIFY pgrst, a conferência e COMMIT, por esta ordem", () => {
    const iNotify = sql.indexOf("NOTIFY pgrst, 'reload schema';");
    const iConferir = sql.indexOf("DO $conferir$");
    const iCommit = sql.lastIndexOf("COMMIT;");
    expect(iNotify).toBeGreaterThan(0);
    expect(iConferir).toBeGreaterThan(iNotify);
    expect(iCommit).toBeGreaterThan(iConferir);
  });

  it("conferir: nenhum privilégio nas tabelas nem nas funções internas para anon, authenticated e service_role; RPC só de authenticated", () => {
    const c = colapsar(conferir());
    expect(c).not.toBe("");
    expect(c).toContain("has_table_privilege(v_papel, v_oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER')");
    expect(c).toContain("relrowsecurity AND c.relforcerowsecurity");
    expect(c).toContain("FROM pg_policy p WHERE p.polrelid = v_oid");
    expect(c).toContain("has_function_privilege(v_papel, v_oid, 'EXECUTE')");
    expect(c).toMatch(/p\.prosecdef AND 'search_path=""' = ANY \(p\.proconfig\)/);
    expect(c).toMatch(/has_function_privilege\('authenticated', p\.oid, 'EXECUTE'\) AND NOT has_function_privilege\('anon', p\.oid, 'EXECUTE'\) AND NOT has_function_privilege\('service_role', p\.oid, 'EXECUTE'\)/);
    expect(c).toContain("<> 5");
  });

  it("conferir: a Frota ficou como estava (o número de constraints e de gatilhos de fleet_vehicles é o da guarda inicial), e as RPC recusam um pedido sem sessão (42501)", () => {
    expect(colapsar(semComentarios)).toContain("set_config('patrimonio.vt_fleet_constraints'");
    const c = colapsar(conferir());
    expect(c).toContain("current_setting('patrimonio.vt_fleet_constraints'");
    expect(c).toContain("current_setting('patrimonio.vt_fleet_gatilhos'");
    for (const rpc of ["rpc_viaturas_patrimonio_listar", "rpc_viatura_patrimonio_gravar", "rpc_patrimonio_cedencia_gravar", "rpc_patrimonio_cedencia_terminar", "rpc_patrimonio_cedidos_listar"]) {
      expect(c, rpc).toMatch(new RegExp(`PERFORM public\\.${rpc}\\(`));
    }
    expect(c).toContain("EXCEPTION WHEN insufficient_privilege THEN NULL");
  });

  it("conferir: os CHECK recusam o cartão com mais de 4 dígitos, o IMEI errado, uma cedência a si própria e uma cedência sem alvo (tentativas que têm de falhar)", () => {
    const c = colapsar(conferir());
    expect(c).toMatch(/cartao_combustivel_ultimos4[^;]*'1234567890123456'/);
    expect(c).toMatch(/gps_imei[^;]*'12345'/);
    expect(c.match(/EXCEPTION WHEN check_violation THEN NULL/g)?.length ?? 0).toBeGreaterThanOrEqual(5);
    expect(c).toContain("INSERT INTO public.patrimonio_cedencia");
    // Nenhuma tentativa pode ficar gravada: se uma passar, a migration inteira desfaz-se.
    expect(c).toMatch(/RAISE EXCEPTION USING MESSAGE = 'VT\d\d: [^']*aceitou/);
  });

  it("não deixa dados nas tabelas novas: nenhuma escrita fora da conferência (os INSERT estão todos em tentativas protegidas, e só há INSERT nas RPC e nelas)", () => {
    const fora = semComentarios.replace(conferir(), "").replace(/CREATE FUNCTION[\s\S]*?\n\$\$;/g, "");
    expect(colapsar(fora)).not.toMatch(/INSERT INTO|UPDATE public\.|DELETE FROM/);
  });
});
