/**
 * @vitest-environment node
 */
// 30/11: a migration 20270132000000 (requisições do armazém: armazém de casa das máquinas de serviço, requisição com saída e regresso,
// checklist fixa) lida como TEXTO, antes de qualquer push. Confere: CRLF, uma só transação, só acrescenta (sem DROP TABLE/COLUMN/FUNCTION,
// DELETE, TRUNCATE), as duas constraints de ativo_eventos refeitas com as listas antigas mais as novas, a coluna e as FKs, a tabela fechada
// (RLS forçada, sem direitos a ninguém), as cinco RPC (definer, search_path vazio, permissão certa, só authenticated), os códigos ATV38 a ATV54,
// a substituição exacta em rpc_ativos_listar e rpc_ativo_ler, e o conferir final. Erros de tipo do SQL só se apanham a correr (o push é atómico).
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ITENS_CHECKLIST } from "./lib/requisicao";

// O nome não leva «ativo»: os testes das migrations de Ativos fecham a lista dos ficheiros que o têm.
const nome = "20270132000000_maquinas_requisicoes.sql";
const pasta = resolve(process.cwd(), "supabase/migrations");
const caminho = resolve(pasta, nome);
const bytes = existsSync(caminho) ? readFileSync(caminho) : Buffer.alloc(0);
const bruto = bytes.toString("utf8");
const sql = bruto.split(/\r?\n/).map((l) => l.replace(/--.*$/, "")).join("\n").replace(/\s+/g, " ");

const a1 = readFileSync(resolve(pasta, "20270129100000_ativos_a1.sql"), "utf8");
// As listas vêm dos ADD CONSTRAINT da A1 (a primeira ocorrência do nome está numa guarda, não na definição).
const listaA1 = (rotulo: "ativo_eventos_tipo_valido" | "ativo_eventos_campos"): string[] => {
  const i = a1.indexOf(`ADD CONSTRAINT ${rotulo} CHECK`);
  const resto = i < 0 ? "" : a1.slice(i);
  const bloco = (rotulo === "ativo_eventos_tipo_valido" ? /tipo IN \(([^)]*)\)/ : /ARRAY\[([\s\S]*?)\]/).exec(resto)?.[1] ?? "";
  return [...bloco.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
};

/** O corpo de uma função pelo nome (do CREATE FUNCTION ao fim do bloco $$). */
const funcao = (n: string): string => {
  const i = sql.indexOf(`CREATE FUNCTION public.${n}(`);
  return i < 0 ? "" : sql.slice(i, sql.indexOf("$$;", sql.indexOf("$$", i + 40)) + 3);
};

const RPCS = ["rpc_maquinas_opcoes", "rpc_maquina_armazem_definir", "rpc_maquina_requisitar", "rpc_maquina_regresso", "rpc_maquina_requisicoes_listar"];

describe(`migration ${nome}`, () => {
  it("existe, tem o carimbo certo (um só ficheiro) e o nome não leva «ativo»", () => {
    expect(bytes.length).toBeGreaterThan(0);
    expect(nome).not.toMatch(/ativo/);
    const mesmoCarimbo = readdirSync(pasta).filter((f) => f.startsWith("20270132000000_"));
    expect(mesmoCarimbo).toEqual([nome]);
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

  it("o cabeçalho diz que é só da base de RH e que as RPC de leitura ganham campos de forma aditiva", () => {
    expect(bruto).toMatch(/Só base de RH/);
    expect(bruto).toMatch(/aditiv/);
  });

  it("é uma só transação, só acrescenta, e não referencia a migration do supervisor de obra", () => {
    expect(sql.match(/\bBEGIN;/g)).toHaveLength(1);
    expect(sql.match(/\bCOMMIT;/g)).toHaveLength(1);
    for (const proibido of [/DROP TABLE/, /DROP COLUMN/, /DROP FUNCTION/, /DELETE FROM/, /\bTRUNCATE (TABLE )?public/]) {
      expect(sql).not.toMatch(proibido);
    }
    expect(sql).not.toMatch(/GRANT [^;]*service_role/);
    expect(bruto).not.toContain("20270130500000");
    expect(bruto).not.toMatch(/supervisor_de_obra/);
  });

  it("os únicos DROP CONSTRAINT são os de ativo_eventos, cada um com o ADD logo a seguir", () => {
    const drops = [...sql.matchAll(/ALTER TABLE ([\w.]+) DROP CONSTRAINT (\w+);/g)].map((m) => `${m[1]}.${m[2]}`);
    expect(drops).toEqual(["public.ativo_eventos.ativo_eventos_tipo_valido", "public.ativo_eventos.ativo_eventos_campos"]);
    for (const c of ["ativo_eventos_tipo_valido", "ativo_eventos_campos"]) {
      expect(sql).toMatch(new RegExp(`DROP CONSTRAINT ${c}; ALTER TABLE public\\.ativo_eventos ADD CONSTRAINT ${c} CHECK`));
    }
    // Os DROP TRIGGER são só dos gatilhos novos desta migration.
    for (const t of sql.match(/DROP TRIGGER IF EXISTS (\w+)/g) ?? []) {
      expect(t).toMatch(/trg_maquina_requisicao_|trg_ativo_desativar_requisitada|trg_cat_equipamento_armazem_casa/);
    }
  });

  it("as listas novas de ativo_eventos têm todos os valores antigos (lidos da A1) mais requisitado, regressado e armazem_casa_id", () => {
    const tiposAntigos = listaA1("ativo_eventos_tipo_valido");
    const camposAntigos = listaA1("ativo_eventos_campos");
    expect(tiposAntigos).toContain("ocupacao_corrigida");
    expect(camposAntigos).toContain("devolucao");
    const tipo = /ADD CONSTRAINT ativo_eventos_tipo_valido CHECK \( ?tipo IN \(([^)]*)\)/.exec(sql)?.[1] ?? "";
    const campos = /ADD CONSTRAINT ativo_eventos_campos CHECK \(([\s\S]*?)\); /.exec(sql)?.[1] ?? "";
    for (const v of [...tiposAntigos, "requisitado", "regressado"]) expect(tipo).toContain(`'${v}'`);
    for (const v of [...camposAntigos, "armazem_casa_id"]) expect(campos).toContain(`'${v}'`);
    expect(campos).toContain("tipo <> 'ocupacao_corrigida'");
    expect(campos).toMatch(/cardinality\(campos\) <= 26/);
  });

  it("a coluna armazem_casa_id tem FK composta para warehouses, CHECK só serviço e não toca em warehouse_id", () => {
    expect(sql).toContain("ADD COLUMN armazem_casa_id uuid");
    expect(sql).toMatch(/ativo_armazem_casa_fkey FOREIGN KEY \(armazem_casa_id, organization_id\) REFERENCES public\.warehouses \(id, organization_id\) ON DELETE RESTRICT/);
    expect(sql).toMatch(/ativo_armazem_casa_so_servico CHECK \(armazem_casa_id IS NULL OR grupo = 'servico'\)/);
    expect(sql).not.toContain("ativo_armazem_coerente");
    expect(sql).not.toContain("ativo_warehouse_fkey");
    expect(sql).not.toMatch(/ALTER TABLE public\.ativo [^;]*warehouse_id/);
  });

  it("a tabela maquina_requisicao: FKs compostas, índice único parcial, horímetro e RLS forçada sem direitos a ninguém", () => {
    expect(sql).toContain("CREATE TABLE public.maquina_requisicao");
    expect(sql).toMatch(/FOREIGN KEY \(pessoa_id, organization_id\) REFERENCES public\.pessoas \(id, organization_id\) ON DELETE RESTRICT/);
    expect(sql).toMatch(/FOREIGN KEY \(devolvida_por_pessoa_id, organization_id\) REFERENCES public\.pessoas \(id, organization_id\) ON DELETE RESTRICT/);
    expect(sql).toMatch(/FOREIGN KEY \(ativo_id, organization_id\) REFERENCES public\.ativo \(id, organization_id\) ON DELETE RESTRICT/);
    expect(sql).toMatch(/ops_obra_id\) REFERENCES public\.ops_obra \(id\) ON DELETE SET NULL/);
    expect(sql).toMatch(/CREATE UNIQUE INDEX maquina_requisicao_uma_aberta ON public\.maquina_requisicao \(ativo_id\) WHERE estado = 'aberta'/);
    expect(sql).toContain("horimetro_regresso >= horimetro_saida");
    expect(sql).toContain("estado <> 'devolvida' OR horimetro_saida IS NULL OR horimetro_regresso IS NOT NULL");
    expect(sql).toContain("ALTER TABLE public.maquina_requisicao ENABLE ROW LEVEL SECURITY");
    expect(sql).toContain("ALTER TABLE public.maquina_requisicao FORCE ROW LEVEL SECURITY");
    expect(sql).toContain("REVOKE ALL ON TABLE public.maquina_requisicao FROM PUBLIC, anon, authenticated, service_role");
    expect(sql).not.toMatch(/CREATE POLICY [^;]* FOR DELETE/);
  });

  it("o historico não se altera nem se apaga: gatilhos de UPDATE, DELETE e TRUNCATE com ATV53", () => {
    expect(sql).toMatch(/trg_maquina_requisicao_guarda BEFORE UPDATE ON public\.maquina_requisicao/);
    expect(sql).toMatch(/trg_maquina_requisicao_sem_apagar BEFORE DELETE ON public\.maquina_requisicao FOR EACH ROW/);
    expect(sql).toMatch(/trg_maquina_requisicao_sem_truncate BEFORE TRUNCATE ON public\.maquina_requisicao FOR EACH STATEMENT/);
    expect(sql).toMatch(/trg_ativo_desativar_requisitada BEFORE UPDATE OF estado ON public\.ativo/);
    expect(funcao("maquina_requisicao_guarda")).toContain("ATV53");
    expect(funcao("maquina_desativar_guarda")).toContain("ATV51");
  });

  it("cada rpc_maquina* é SECURITY DEFINER com search_path vazio, pede a permissão certa e só o authenticated executa", () => {
    for (const r of RPCS) {
      const f = funcao(r);
      expect(f, r).not.toBe("");
      expect(f, r).toMatch(/SECURITY DEFINER SET search_path = ''/);
      expect(f, r).toContain(r === "rpc_maquina_requisicoes_listar" ? "'ativos.view'" : "'ativos.edit'");
      expect(f, r).toContain("public.ativos_exigir(p_organization_id,");
      expect(sql, r).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${r}\\([^)]*\\) FROM PUBLIC, anon`));
      expect(sql, r).toMatch(new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${r}\\([^)]*\\) TO authenticated`));
    }
  });

  it("as funções internas (maquina_json, checklist, gatilhos) ficam sem GRANT a authenticated", () => {
    for (const f of ["maquina_json", "maquina_checklist_itens", "maquina_checklist_valida", "maquina_pessoa_valida", "maquina_limpar", "maquina_requisicao_guarda", "maquina_desativar_guarda"]) {
      expect(sql, f).toMatch(new RegExp(`REVOKE (ALL|EXECUTE) ON FUNCTION public\\.${f}\\([^)]*\\) FROM PUBLIC, anon, authenticated, service_role`));
      expect(sql, f).not.toMatch(new RegExp(`GRANT [^;]* ON FUNCTION public\\.${f}`));
    }
  });

  it("os códigos ATV38 a ATV54 aparecem todos como RAISE EXCEPTION com P0001, e nenhum RAISE usa %", () => {
    for (let n = 38; n <= 54; n++) expect(sql, `ATV${n}`).toMatch(new RegExp(`RAISE EXCEPTION 'ATV${n}' USING ERRCODE = 'P0001'`));
    for (const r of sql.match(/RAISE (EXCEPTION|NOTICE) '[^']*'/g) ?? []) expect(r).not.toContain("%");
  });

  it("os itens de maquina_checklist_itens são os de ITENS_CHECKLIST do ecrã, pela mesma ordem", () => {
    const f = funcao("maquina_checklist_itens");
    const itens = [...(/ARRAY\[([^\]]*)\]/.exec(f)?.[1] ?? "").matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect(itens).toEqual([...ITENS_CHECKLIST]);
  });

  it("a substituição em rpc_ativos_listar e rpc_ativo_ler usa pg_get_functiondef, a âncora exacta e para se a contagem não é 1", () => {
    expect(sql).toContain("pg_get_functiondef('public.rpc_ativos_listar(uuid,boolean)'::regprocedure)");
    expect(sql).toContain("pg_get_functiondef('public.rpc_ativo_ler(uuid,uuid)'::regprocedure)");
    expect(bruto).toContain("'warehouse_apagado', CASE WHEN v_inv AND w.id IS NOT NULL THEN w.deleted_at IS NOT NULL END) AS o");
    expect(bruto).toContain("|| public.maquina_json(s.r) AS o");
    expect(bruto).toContain("'eventos', v_eventos);");
    expect(bruto).toContain("'eventos', v_eventos) || public.maquina_json(v_a);");
    expect(sql).toMatch(/MRQ2\d: /);
    expect(sql.match(/<> 1 THEN RAISE EXCEPTION 'MRQ2\d/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it("o CREATE OR REPLACE do gatilho do catálogo lê NEW.warehouse_id, tem CEA07 e repete o REVOKE", () => {
    expect(sql).toContain("CREATE OR REPLACE FUNCTION public.cat_equipamento_novo_cria_ativo()");
    expect(sql).toContain("NEW.warehouse_id");
    expect(sql).toMatch(/RAISE NOTICE 'CEA07/);
    expect(sql).toContain("SELECT * INTO v_novo FROM public.ativos_criar_interno(");
    expect(sql).toContain("REVOKE EXECUTE ON FUNCTION public.cat_equipamento_novo_cria_ativo() FROM PUBLIC, anon, authenticated");
    for (const c of ["CEA01", "CEA02", "CEA03"]) expect(sql).toMatch(new RegExp(`RAISE NOTICE '${c}`));
  });

  it("a carga só herda para ativos de serviço sem armazém de casa e não escreve eventos", () => {
    expect(sql).toMatch(/UPDATE public\.ativo a SET armazem_casa_id = e\.warehouse_id FROM public\.cat_equipamentos e, public\.warehouses w WHERE a\.grupo = 'servico' AND a\.armazem_casa_id IS NULL/);
    expect(sql).toMatch(/GET DIAGNOSTICS/);
  });

  // 30/11, o dono: «já existe a ligação do equipamento ao armazém» (cat_equipamentos.warehouse_id). O armazém de casa da máquina nasce dessa
  // ligação e não a contraria: o equipamento novo passa-o (CEA07), editar o armazém do equipamento acompanha as máquinas ligadas, e escolher
  // à mão um armazém diferente do que o equipamento tem é recusado (ATV54).
  it("o armazém de casa acompanha o do equipamento do catálogo e não o contraria (ATV54)", () => {
    const g = funcao("cat_equipamento_armazem_casa_sincroniza");
    expect(g).not.toBe("");
    expect(g).toMatch(/SECURITY DEFINER/);
    expect(g).toMatch(/SET search_path = ''/);
    expect(g).toContain("UPDATE public.ativo a SET armazem_casa_id = NEW.warehouse_id");
    expect(g).toContain("a.cat_equipamento_id = NEW.id");
    expect(g).toContain("a.grupo = 'servico'");
    expect(g).toContain("w.deleted_at IS NULL");
    expect(sql).toMatch(/CREATE TRIGGER trg_cat_equipamento_armazem_casa AFTER UPDATE OF warehouse_id ON public\.cat_equipamentos FOR EACH ROW WHEN \(OLD\.warehouse_id IS DISTINCT FROM NEW\.warehouse_id\)/);
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.cat_equipamento_armazem_casa_sincroniza\(\) FROM PUBLIC, anon, authenticated, service_role/);
    const d = funcao("rpc_maquina_armazem_definir");
    expect(d).toContain("ATV54");
    expect(d).toContain("cat_equipamentos");
    expect(d).toContain("e.warehouse_id");
    // A recusa só vale quando o armazém do equipamento serve (existe, é da organização, não está apagado nem é viatura).
    expect(d).toContain("w.deleted_at IS NULL");
  });

  // O ecrã tem de saber ANTES de o utilizador escolher que o armazém vem do catálogo (senão só descobre com o ATV54): a leitura diz-o.
  it("maquina_json diz se o armazém vem do catálogo (aditivo), com a mesma condição que o ATV54 recusa", () => {
    const j = funcao("maquina_json");
    expect(j).not.toBe("");
    // As chaves de sempre ficam, e a nova existe nos dois ramos (outros grupos: null; serviço: calculada).
    expect(j.match(/'armazem_casa_do_catalogo'/g)?.length).toBe(2);
    expect(j).toContain("'armazem_casa_id', NULL, 'armazem_casa_nome', NULL, 'armazem_casa_apagado', NULL, 'armazem_casa_do_catalogo', NULL");
    expect(j).toContain("'armazem_casa_apagado', coalesce(v_apagado, false)");
    // A condição é a do ATV54: equipamento da mesma organização com armazém que serve (não apagado, não viatura).
    expect(j).toContain("FROM public.cat_equipamentos e JOIN public.warehouses w ON w.id = e.warehouse_id AND w.organization_id = e.organization_id");
    expect(j).toContain("e.id = r.cat_equipamento_id AND e.organization_id = r.organization_id");
    expect(j).toContain("w.deleted_at IS NULL AND NOT coalesce(w.is_vehicle, false)");
    const d = funcao("rpc_maquina_armazem_definir");
    expect(d).toContain("w.deleted_at IS NULL AND NOT coalesce(w.is_vehicle, false)");
    expect(d).toContain("v_a.cat_equipamento_id IS NOT NULL");
    // Continua sem GRANT (só as RPC definer a chamam) e é lida uma vez por cada leitura (MRQ15).
    expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.maquina_json\(public\.ativo\) FROM PUBLIC, anon, authenticated, service_role/);
  });

  it("a requisição recusa saída futura e obra que não seja planeada ou em curso", () => {
    const f = funcao("rpc_maquina_requisitar");
    expect(f).toContain("interval '10 minutes'");
    expect(f).toContain("ob.estado IN ('planeada', 'em_curso')");
    expect(f).toContain("WHEN unique_violation");
  });

  it("as guardas iniciais e o conferir final existem", () => {
    for (let n = 1; n <= 9; n++) expect(sql).toContain(`MRQ0${n}`);
    for (let n = 10; n <= 19; n++) expect(sql).toContain(`MRQ${n}`);
    expect(sql).toContain("MRQ22");
    expect(sql).toContain("relforcerowsecurity");
    expect(sql).toContain("has_table_privilege");
    expect(sql).toContain("trg_cat_equipamento_novo_cria_ativo");
  });
});
