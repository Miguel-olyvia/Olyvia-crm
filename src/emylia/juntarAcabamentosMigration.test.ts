/**
 * @vitest-environment node
 */
// 30/11: a migration «o Acabamento antigo reparte-se pelo atributo certo e sai» (20270132600000), decisão final do dono,
// lida como TEXTO. Confere o que se pode conferir sem a correr: CRLF; a única mudança de esquema («escovada» na
// constraint e em cat_aspeto_opcao, com guarda); que todas as escritas de dados levam a organização Mudelar; que não
// há DELETE sem filtro nem junções ou mudanças de nome/sigla de opções; que as guardas ANTES vêm antes da primeira
// escrita e as DEPOIS depois da última; as contas das listas (1 655 valores; Acabamento 2 102; Superfície 9 515;
// Vidro 400) e os RAISE com o número certo de %. Erros de tipo do SQL só se apanham a correr na base.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const pasta = resolve(process.cwd(), "supabase/migrations");
const nome = "20270132600000_juntar_acabamentos_mudelar.sql";
const caminho = resolve(pasta, nome);
const bruto = existsSync(caminho) ? readFileSync(caminho, "utf8") : "";
/** Sem comentários de linha e com os espaços normalizados. */
const sql = bruto.split(/\r?\n/).map((l) => l.replace(/--.*$/, "")).join("\n").replace(/\s+/g, " ");
/** O esquema (antes do bloco de dados) e o bloco de dados da Mudelar. */
const inicioDados = sql.indexOf("DO $mig$");
const esquema = sql.slice(0, inicioDados);
const dados = sql.slice(inicioDados);
/** As instruções do bloco de dados (separadas por «;»), sem espaços nas pontas. */
const instrucoes = dados.split(";").map((s) => s.trim());
/** As escritas de dados em tabelas reais (UPDATE, DELETE e INSERT; as temporárias começam por _ja_). */
const escritas = instrucoes.filter((s) => /^(UPDATE|DELETE FROM|INSERT INTO) (?!_ja_)\w+/.test(s));

const ORG = "3242e925-da26-459a-8258-be04d904e355";

/** As linhas de um INSERT INTO <temporária> VALUES (...), (...); como listas de campos em texto. */
function linhas(tabela: string): string[][] {
  const m = dados.match(new RegExp(`INSERT INTO ${tabela} VALUES (.*?);`));
  if (!m) return [];
  return [...m[1].matchAll(/\(((?:[^()']|'(?:[^']|'')*')*)\)/g)].map((l) =>
    [...l[1].matchAll(/'(?:[^']|'')*'|[^,]+/g)].map((c) => c[0].trim().replace(/^'|'$/g, "")),
  );
}

/** O corpo de cat_aspeto_opcao (entre os $function$), sem CR, como o pg_proc.prosrc o guarda. */
function corpoDaFuncao(): string {
  const i = bruto.indexOf("CREATE OR REPLACE FUNCTION public.cat_aspeto_opcao");
  const s = bruto.indexOf("$function$", i) + "$function$".length;
  return bruto.slice(s, bruto.indexOf("$function$", s)).replace(/\r/g, "");
}

describe(`migration ${nome}`, () => {
  it("existe e usa CRLF, como os outros ficheiros do projeto", () => {
    expect(bruto.length).toBeGreaterThan(0);
    expect(bruto.includes("\r\n")).toBe(true);
    expect(/[^\r]\n/.test(bruto)).toBe(false);
  });

  it("o cabeçalho diz que é só da base de RH, que DEPENDE de código novo, a decisão do dono e o db push", () => {
    expect(bruto).toContain("SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth)");
    expect(bruto).toContain("DEPENDE DE CÓDIGO NOVO (publicar JUNTOS)");
    expect(bruto).not.toContain("NÃO DEPENDE DE CÓDIGO NOVO");
    for (const f of ["catalogoModelo.ts", "aspetoZonas.ts", "AspetoOpcaoCampos.tsx", "aspetoOpcaoDados.ts", "GestaoAtributos.tsx"]) expect(bruto).toContain(f);
    expect(bruto).toContain("DECISÃO DO DONO ANTES DE APLICAR");
    expect(bruto).toContain("supabase migration list --linked");
    expect(bruto).toContain("REVERSÃO: fora da pasta das migrations");
  });

  it("esquema: só «escovada» na constraint e em cat_aspeto_opcao, com guarda antes", () => {
    expect(inicioDados).toBeGreaterThan(0);
    // a guarda E0 vem antes do ALTER e do CREATE
    const guarda = esquema.indexOf("RAISE EXCEPTION 'E0: a constraint");
    const alter = esquema.indexOf("ALTER TABLE public.attribute_option_group_values DROP CONSTRAINT IF EXISTS attribute_option_group_values_superficie_check");
    const criar = esquema.indexOf("CREATE OR REPLACE FUNCTION public.cat_aspeto_opcao(p_org uuid, p_opcao uuid, p_metal boolean, p_superficie text)");
    expect(guarda).toBeGreaterThan(0);
    expect(alter).toBeGreaterThan(guarda);
    expect(criar).toBeGreaterThan(alter);
    expect(esquema).toContain("CHECK (superficie IS NULL OR superficie IN ('polida', 'acetinada', 'escovada', 'mate'))");
    expect(esquema).toContain("c_fn_antes constant text := '55f0533c4c2366d4a2941d17737a7d72'");
    // só estas peças de DDL, e nenhuma no bloco de dados
    expect(sql.match(/\bALTER TABLE\b/g)).toHaveLength(2);
    expect(sql.match(/\bALTER TABLE (\S+)/g)?.every((a) => a === "ALTER TABLE public.attribute_option_group_values")).toBe(true);
    expect(sql.match(/\bCREATE (OR REPLACE )?FUNCTION\b/g)).toHaveLength(1);
    expect(sql).not.toMatch(/\b(DROP FUNCTION|DROP TRIGGER|CREATE TRIGGER|DROP TABLE (?!IF EXISTS pg_temp\.)|CREATE TABLE (?!_ja_)|ALTER FUNCTION)\b/);
    expect(sql.match(/\b(GRANT|REVOKE) [^;]*;/g)).toEqual([
      "REVOKE ALL ON FUNCTION public.cat_aspeto_opcao(uuid,uuid,boolean,text) FROM PUBLIC, anon;",
      "GRANT EXECUTE ON FUNCTION public.cat_aspeto_opcao(uuid,uuid,boolean,text) TO authenticated, service_role;",
    ]);
    expect(dados).not.toMatch(/\b(ALTER TABLE|CREATE OR REPLACE|COMMENT ON|GRANT|REVOKE)\b/);
  });

  it("cat_aspeto_opcao aceita escovada e a guarda conhece o md5 do corpo novo", () => {
    const corpo = corpoDaFuncao();
    expect(corpo).toContain("IF v_sup NOT IN ('polida', 'acetinada', 'escovada', 'mate') THEN");
    expect(corpo).not.toContain("NOT IN ('polida', 'acetinada', 'mate')");
    const md5 = createHash("md5").update(corpo, "utf8").digest("hex");
    expect(esquema).toContain(`c_fn_depois constant text := '${md5}'`);
    expect(md5).not.toBe("55f0533c4c2366d4a2941d17737a7d72");
  });

  it("dados: só toca a Mudelar; sai por NOTICE antes de escrever se a organização ou os atributos não existem", () => {
    expect(dados).toContain(`c_org constant uuid := '${ORG}'`);
    const semOrg = dados.indexOf("não existe nesta base — nada a fazer.', c_org; RETURN;");
    const semAtributos = dados.indexOf("não existem aqui — nada a fazer.'; RETURN;");
    const primeiraEscrita = dados.indexOf(escritas[0]);
    expect(semOrg).toBeGreaterThan(0);
    expect(semAtributos).toBeGreaterThan(semOrg);
    expect(primeiraEscrita).toBeGreaterThan(semAtributos);
    expect(dados).toMatch(/RAISE NOTICE 'juntar_acabamentos: já aplicada/);
    expect(dados).toMatch(/RAISE EXCEPTION 'juntar_acabamentos: estado a meio/);
  });

  it("todas as escritas de dados levam a organização (10: 1 DELETE, 2 INSERT, 7 UPDATE) e só nestas 5 tabelas", () => {
    expect(escritas).toHaveLength(10);
    for (const s of escritas) expect({ s, org: /organization_id = c_org|c_org, '?vidro|c_a_vidro, c_org/.test(s) }).toEqual({ s, org: true });
    expect(escritas.filter((s) => s.startsWith("DELETE"))).toHaveLength(1);
    expect(escritas.filter((s) => s.startsWith("INSERT"))).toHaveLength(2);
    expect(escritas.filter((s) => s.startsWith("UPDATE"))).toHaveLength(7);
    const tabelas = new Set(escritas.map((s) => s.match(/^(?:UPDATE|DELETE FROM|INSERT INTO) (\w+)/)?.[1]));
    expect([...tabelas].sort()).toEqual([
      "attribute_option_group_values", "attribute_option_groups", "product_attribute_values", "product_attributes", "product_family_axes",
    ]);
  });

  it("não há DELETE sem filtro: só as opções a 0, uma a uma; o Acabamento antigo sai por soft delete", () => {
    const deletes = instrucoes.filter((s) => /^DELETE\b/i.test(s));
    expect(deletes).toHaveLength(1);
    expect(deletes[0]).toMatch(/^DELETE FROM attribute_option_group_values o USING _ja_zero d, attribute_option_groups g WHERE o\.id = d\.id/);
    expect(deletes[0]).toMatch(/NOT EXISTS/);
    expect(deletes[0]).toContain("g.id IN (c_g_cor, c_g_acor, c_g_acab)");
    expect(sql).not.toMatch(/\bTRUNCATE\b/i);
    expect(sql).not.toMatch(/DELETE FROM (product_attributes|attribute_option_groups|product_attribute_values|product_family_axes)\b/);
    const soft = escritas.find((s) => s.startsWith("UPDATE product_attributes a SET deleted_at"));
    expect(soft).toContain("SET deleted_at = now(), deleted_by = NULL WHERE a.id = c_a_acab AND a.organization_id = c_org AND a.deleted_at IS NULL");
  });

  it("nenhuma opção se junta nem muda de nome, texto ou sigla; products e SKU não se tocam; nenhuma opção nova", () => {
    expect(sql).not.toMatch(/SET (display_name|sigla|value_text|code|sku_ordem|sku|foto_path)\b/);
    expect(sql).not.toMatch(/, (display_name|sigla|value_text|foto_path) = /);
    expect(sql).not.toMatch(/\bUPDATE (public\.)?products\b/i);
    expect(sql).not.toMatch(/cat_gerar_sku_produto\(/);
    expect(dados).not.toMatch(/INSERT INTO attribute_option_group_values/);
    // os valores de produto só mudam de atributo (o texto fica)
    const pav = escritas.find((s) => s.startsWith("UPDATE product_attribute_values"));
    expect(pav).toMatch(/^UPDATE product_attribute_values v SET attribute_id = m\.a_new FROM _ja_mover m, products p WHERE v\.attribute_id = c_a_acab/);
    // as opções só mudam de grupo e de aspeto
    const opc = escritas.filter((s) => s.startsWith("UPDATE attribute_option_group_values"));
    expect(opc.map((s) => s.match(/ SET (.*?) (FROM|WHERE) /)?.[1])).toEqual([
      "group_id = x.g_new, is_metal = x.is_metal, superficie = x.superficie, hex_color = x.hex",
      "superficie = 'escovada'",
    ]);
    // corpo e frente não se tocam
    expect(dados).not.toMatch(/c_[ag]_(corpo|frente|acorpo|afrente)\b/);
    expect(sql.match(/CREATE TEMP TABLE (\w+)/g)?.every((c) => / _ja_/.test(c))).toBe(true);
  });

  it("guardas ANTES vêm todas antes da primeira escrita; guardas DEPOIS todas depois da última", () => {
    const primeira = dados.indexOf(escritas[0]);
    const ultima = dados.indexOf(escritas[escritas.length - 1]);
    for (const g of ["G0", "G1", "G2", "G3", "G4", "G5", "G6", "G7", "G8", "G9", "G10", "G11"]) {
      const i = dados.indexOf(`RAISE EXCEPTION '${g}:`);
      expect({ g, antes: i > 0 && i < primeira }).toEqual({ g, antes: true });
    }
    for (const c of ["C1", "C2", "C3", "C4", "C5", "C6", "C7", "C8", "C9"]) {
      const i = dados.indexOf(`RAISE EXCEPTION '${c}:`);
      expect({ c, depois: i > ultima }).toEqual({ c, depois: true });
    }
    // cada escrita confere o número de linhas logo a seguir
    expect(dados.match(/GET DIAGNOSTICS v_n = ROW_COUNT/g)).toHaveLength(escritas.length);
  });

  it("as guardas leem os números de 30/11 (totais, impressões digitais das opções a 0, referências)", () => {
    for (const n of [
      "c_pav_total constant integer := 101014", "c_pav_prod constant integer := 31893", "c_produtos constant integer := 32338",
      "c_opcoes constant integer := 619", "c_opcoes_fim constant integer := 458", "c_grupos constant integer := 19",
      "c_grupos_fim constant integer := 20", "c_eixos constant integer := 1409", "c_atributos constant integer := 20",
      "c_atrib_fim constant integer := 21", "c_vivos_fim constant integer := 18", "c_reescritas constant integer := 1655",
      "c_apagar constant integer := 161", "c_membros constant integer := 14637", "c_bicolores constant integer := 8",
      "c_sku_vidro constant integer := 21", "c_ordem_vidro constant integer := 18", "c_sku_marriot constant text := 'TM-TL-0003-CRD'",
    ]) expect(dados).toContain(n);
    expect(dados).toContain("(c_g_cor, 36, '0ce93e54c3f6202ac9fff1029f0e35cb')");
    expect(dados).toContain("(c_g_acor, 124, '1b77e3ad6ee0fd737fb710ffcdbb05e4')");
    expect(dados).toContain("(c_g_acab, 1, 'ec07084cdfe706160a0c331783969339')");
    for (const t of [
      "product_attribute_value_prices", "product_attribute_price_ranges", "product_attribute_organizations", "category_attributes",
      "category_attribute_palettes", "product_config_slots", "product_config_slot_options", "product_config_rules", "product_codes",
      "cat_config_3d", "quote_lines", "purchase_order_items", "quote_template_items", "ops_ordem_tarefa_medicao", "ops_obra_tarefa",
      "ops_obra_servico_tarefa",
    ]) expect(dados).toContain(`FROM ${t} x`);
    expect(dados).toContain("PERFORM set_config('app.audit_source', c_fonte, true);");
    expect(sql).toMatch(/SET lock_timeout = '5s';/);
  });

  it("as 8 opções vão para o atributo certo, cada uma com o seu nome e sigla, e o aspeto da decisão", () => {
    const mover = linhas("_ja_mover");
    expect(mover).toHaveLength(8);
    expect(mover.reduce((s, l) => s + Number(l[8]), 0)).toBe(1655);
    const por = Object.fromEntries(mover.map((l) => [l[1], l.slice(2, 9)]));
    expect(por).toEqual({
      Cromado: ["CRD", "c_a_acor", "c_g_acor", "true", "polida", "#CFD3D6", "856"],
      Polido: ["PL", "c_a_ton", "c_g_ton", "false", "polida", "NULL", "22"],
      Escovado: ["ESC", "c_a_ton", "c_g_ton", "false", "escovada", "NULL", "11"],
      Mate: ["MAT", "c_a_ton", "c_g_ton", "false", "mate", "NULL", "9"],
      Natural: ["NAT", "c_a_ton", "c_g_ton", "false", "mate", "NULL", "280"],
      Antiderrapante: ["AD", "c_a_ton", "c_g_ton", "false", "mate", "NULL", "74"],
      PVD: ["PVD", "c_a_ton", "c_g_ton", "false", "acetinada", "NULL", "3"],
      "Frost Plus": ["FP", "c_a_vidro", "c_g_vidro", "false", "NULL", "NULL", "400"],
    });
    // a superfície final de cada opção da Superfície: as que chegam como em _ja_mover; ESCOVADO passa a escovada
    const sup = Object.fromEntries(linhas("_ja_sup").map((l) => [l[0], l[2]]));
    expect(sup).toEqual({ BRILHO: "polida", MATE: "mate", ESCOVADO: "escovada", Polido: "polida", Escovado: "escovada", Mate: "mate", Natural: "mate", Antiderrapante: "mate", PVD: "acetinada" });
    for (const l of mover.filter((x) => x[3] === "c_a_ton")) expect({ o: l[1], s: sup[l[1]] }).toEqual({ o: l[1], s: l[6] });
  });

  it("as contas fecham: o que entra em cada opção é o que sai do Acabamento antigo; por atributo também", () => {
    const mover = linhas("_ja_mover");
    const alvo = linhas("_ja_alvo");
    expect(alvo).toHaveLength(12);
    for (const l of alvo) {
      const entra = mover.filter((m) => m[3] === l[0] && m[1] === l[1]).reduce((s, m) => s + Number(m[8]), 0);
      expect({ opcao: l[1], depois: Number(l[3]) }).toEqual({ opcao: l[1], depois: Number(l[2]) + entra });
    }
    const soma = (a: string): number => alvo.filter((l) => l[0] === a).reduce((s, l) => s + Number(l[3]), 0);
    expect(soma("c_a_ton")).toBe(9515);
    expect(soma("c_a_vidro")).toBe(400);
    const attr = Object.fromEntries(linhas("_ja_attr").map((l) => [l[1], l.slice(5).map(Number)]));
    expect(attr).toEqual({ acabamento: [9, 0, 1655, 0], acabamento_cor: [144, 21, 1246, 2102], tonalidade: [3, 9, 9116, 9515], cor: [93, 57, 15747, 15747] });
    // as opções: 619 − 161 a 0 = 458; Acabamento 144 − 124 + 1; Superfície 3 + 6; Cor 93 − 36
    expect(619 - 161).toBe(458);
    expect(144 - 124 + 1).toBe(21);
    expect(1246 + 856).toBe(2102);
  });

  it("os códigos que o 3D lê ficam: só mudam os nomes «Acabamento» e «Superfície»; o Vidro nasce como cat_guardar_atributo", () => {
    expect(dados).toContain("(c_a_acor, 'acabamento_cor', 'Acabamento da cor', 'Acabamento',");
    expect(dados).toContain("(c_a_ton, 'tonalidade', 'Tonalidade', 'Superfície',");
    expect(dados).toContain("a.code = 'acabamento_cor' AND a.label = 'Acabamento' AND a.has_aspect");
    expect(dados).toContain("a.code = 'tonalidade' AND a.label = 'Superfície' AND a.has_aspect");
    expect(dados).toContain("VALUES (c_a_vidro, c_org, 'vidro', 'Vidro', 'select'::public.attribute_type, 'list', false, false, true,");
    expect(dados).toContain("false, NULL, NULL, 'none', 'none', false, false, v_sku_entra, NULL, c_ordem_vidro, v_criador)");
    expect(dados).toContain("VALUES (c_g_vidro, c_a_vidro, c_org, 'Vidro', c_ordem_vidro, true, v_criador)");
    // os nomes repetidos à vista são só os dois que o dono decidiu manter
    expect(dados).toContain("IF v_n <> 2 OR v_txt <> 'escovado, mate' THEN");
  });

  it("os RAISE com % estão certos (tantos % como parâmetros)", () => {
    const raises = [...sql.matchAll(/RAISE (?:EXCEPTION|NOTICE|WARNING) '((?:[^']|'')*)'([^;]*);/g)];
    expect(raises.length).toBeGreaterThan(40);
    for (const m of raises) {
      const marcas = (m[1].replace(/%%/g, "").match(/%/g) ?? []).length;
      let nivel = 0;
      const partes = [""];
      for (const ch of m[2].split("USING")[0]) {
        if (ch === "(") nivel++;
        if (ch === ")") nivel--;
        if (ch === "," && nivel === 0) partes.push("");
        else partes[partes.length - 1] += ch;
      }
      const params = partes.filter((x) => x.trim()).length;
      expect({ msg: m[1], marcas }).toEqual({ msg: m[1], marcas: params });
    }
  });

  it("nenhuma migration de reversão desta, nenhum carimbo repetido e o nome não tem «ativo»", () => {
    expect(readdirSync(pasta).filter((f) => /juntar_acabamentos/.test(f))).toEqual([nome]);
    expect(readdirSync(pasta).filter((f) => f.startsWith("20270132600000_"))).toHaveLength(1);
    expect(nome).not.toMatch(/ativo/i);
  });
});
