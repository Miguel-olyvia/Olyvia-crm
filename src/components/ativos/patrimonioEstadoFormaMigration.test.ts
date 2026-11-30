/**
 * @vitest-environment node
 */
// 30/11, parte P2 do plano dos Ativos: a migration 20270132200000 (estado de uso e forma de aquisição) lida como TEXTO, antes de qualquer
// push. Confere: CRLF por bytes 0x0D, uma só transação, as colunas situacao e modalidade com as suas regras, a carga única da situação e o
// gatilho que dá a mesma regra a quem nasce depois, o gatilho diferido do custo zero, o gatilho da atribuição, as duas constraints de
// ativo_eventos (com guarda que compara o texto real), o RETURN cedo de rpc_ativo_alterar (p_detalhes aplicado ANTES dele), o ativos_validar
// que só aceita zero com a modalidade certa, a rpc_ativo_situacao_definir e os direitos (REVOKE explícito em tudo o que nasce, por causa do
// pg_default_acl). Erros de tipo do SQL só se apanham a correr (o push é atómico): aqui só se confere o texto.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// O nome não leva «ativo»: os testes das migrations de Ativos fecham a lista dos ficheiros que o têm.
const nome = "20270132200000_patrimonio_estado_forma.sql";
const pasta = resolve(process.cwd(), "supabase/migrations");
const caminho = resolve(pasta, nome);
const bytes = existsSync(caminho) ? readFileSync(caminho) : Buffer.alloc(0);
const bruto = bytes.toString("utf8");
// Sem comentários, mas com as linhas e os espaços como estão (as âncoras dependem dos espaços exactos).
const semComentarios = bruto.split(/\r?\n/).map((l) => l.replace(/--.*$/, "")).join("\n");
// Sem comentários e com os espaços colapsados (para as frases de SQL).
const sql = semComentarios.replace(/\s+/g, " ");
const colapsa = (s: string): string => s.replace(/\s+/g, " ");

const FUNCOES_INTERNAS = [
  "patrimonio_json",
  "patrimonio_detalhes_aplicar",
  "patrimonio_situacao_inicial",
  "patrimonio_situacao_por_atribuicao",
  "patrimonio_custo_zero_coerente",
];
const RPC_NOVAS = ["rpc_ativo_situacao_definir", "rpc_ativo_criar", "rpc_ativo_alterar"];
const CAMPOS_NOVOS_EVENTOS = [
  "situacao", "modalidade", "marca", "modelo", "fornecedor_id", "garantia_ate", "codigo_antigo", "it_nome_pc", "it_sistema", "it_ram_gb",
  "it_disco_gb", "horimetro_horas", "horimetro_em",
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

const ocorrencias = (texto: string, parte: string): number => (parte === "" ? 0 : texto.split(parte).length - 1);

describe(`migration ${nome}`, () => {
  it("existe, tem o carimbo certo (um só ficheiro, depois das permissões de custos) e o nome não leva «ativo»", () => {
    expect(bytes.length).toBeGreaterThan(0);
    expect(nome).not.toMatch(/ativo/);
    const mesmoCarimbo = readdirSync(pasta).filter((f) => f.startsWith("20270132200000_"));
    expect(mesmoCarimbo).toEqual([nome]);
    // A última aplicada no remoto é a de P1 (20270132100000, lido em schema_migrations a 30/11).
    expect(nome.slice(0, 14) > "20270132100000").toBe(true);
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

  it("o cabeçalho diz que é só da base de RH, que entra junto com o código e que não toca no supervisor de obra nem no SMS", () => {
    expect(bruto).toMatch(/Só base de RH/);
    expect(bruto).toMatch(/junto com o c[óo]digo|junto com o ecrã/);
    expect(bruto).not.toContain("20270130500000");
    expect(bruto).not.toMatch(/supervisor_de_obra/);
    expect(bruto).not.toMatch(/_shared/);
  });

  it("é uma só transação, com lock_timeout, e não apaga dados (só as duas RPC e as constraints que se refazem)", () => {
    expect(sql.match(/\bBEGIN;/g)).toHaveLength(1);
    expect(sql.match(/\bCOMMIT;/g)).toHaveLength(1);
    expect(sql).toMatch(/SET LOCAL lock_timeout = '5s'/);
    for (const proibido of [/DROP TABLE/, /DROP COLUMN/, /DROP POLICY/, /DELETE FROM/, /\bTRUNCATE\b/, /CREATE TABLE/]) {
      expect(sql).not.toMatch(proibido);
    }
    // Os únicos DROP FUNCTION são os das duas assinaturas antigas (21 e 22 argumentos), para nunca ficarem duas versões.
    const drops = sql.match(/DROP FUNCTION [^;]*;/g) ?? [];
    expect(drops).toHaveLength(2);
    expect(drops.join(" ")).toMatch(/public\.rpc_ativo_criar\(/);
    expect(drops.join(" ")).toMatch(/public\.rpc_ativo_alterar\(/);
    // Só se largam as quatro constraints que se refazem (valor, renda e as duas de ativo_eventos).
    const dropsConstraint = sql.match(/DROP CONSTRAINT [a-z_]+/g) ?? [];
    expect(dropsConstraint.sort()).toEqual([
      "DROP CONSTRAINT ativo_eventos_campos", "DROP CONSTRAINT ativo_eventos_tipo_valido", "DROP CONSTRAINT ativo_renda_mensal", "DROP CONSTRAINT ativo_valor_compra",
    ]);
  });

  it("os RAISE EXCEPTION não usam % (a mensagem concatena-se), e nenhum depende de um % por escapar", () => {
    for (const r of sql.match(/RAISE EXCEPTION [^;]*;/g) ?? []) expect(r).not.toMatch(/(?<!%)%/);
  });

  it("as colunas do catálogo concatenam-se com ::text (as «char» e os nomes não se juntam a texto sem conversão)", () => {
    expect(sql).not.toMatch(/\b(contype|relkind|typtype|prokind|provolatile)\s*\|\|/);
    expect(sql).not.toMatch(/\|\|\s*(contype|relkind|typtype|prokind|provolatile)\b/);
    for (const m of sql.matchAll(/pg_get_constraintdef\([^)]*\)(.{0,8})/g)) expect(m[1]).toMatch(/^::text/);
  });

  describe("as colunas e as regras novas de ativo", () => {
    it("situacao: texto obrigatório com quatro valores e DEFAULT 'em_uso' (quem nasce depois é decidido pelo gatilho, não pelo DEFAULT)", () => {
      expect(sql).toMatch(/ALTER TABLE public\.ativo ADD COLUMN situacao text NOT NULL DEFAULT 'em_uso'/);
      expect(sql).toMatch(/ADD CONSTRAINT ativo_situacao_valida CHECK \(situacao IN \('em_uso', 'em_armazem', 'em_reparacao', 'a_devolver'\)\)/);
    });

    it("modalidade: opcional, coerente com a forma (compra, permuta, oferta no comprado; renting, leasing, comodato no alugado)", () => {
      expect(sql).toMatch(/ADD COLUMN modalidade text NULL/);
      expect(sql).toMatch(
        /ADD CONSTRAINT ativo_modalidade_coerente CHECK \(modalidade IS NULL OR \(forma_aquisicao = 'comprado' AND modalidade IN \('compra', 'permuta', 'oferta'\)\) OR \(forma_aquisicao = 'alugado' AND modalidade IN \('renting', 'leasing', 'comodato'\)\)\)/,
      );
    });

    it("HIGH 2: a regra «comodato com renda zero» NAO e um CHECK imediato (um comodato nunca passaria a renting/leasing); vive so no gatilho diferido", () => {
      expect(sql).not.toMatch(/ativo_comodato_sem_renda/);
      expect(sql).not.toMatch(/ADD CONSTRAINT [a-z_]* ?CHECK \([^;]*'comodato'[^;]*renda_mensal = 0/);
      const c = colapsa(corpo("patrimonio_custo_zero_coerente"));
      expect(c).toMatch(/v\.modalidade = 'comodato' AND v\.renda_mensal IS DISTINCT FROM 0/);
      expect(sql).toMatch(/FOR EACH ROW WHEN \(NEW\.valor_compra = 0 OR NEW\.renda_mensal = 0 OR NEW\.modalidade = 'comodato'\)/);
    });

    it("HIGH 2: comodato -> renting/leasing com renda > 0: o UPDATE dos campos antigos vem ANTES da nova modalidade e nao ha CHECK imediato no meio; o ATV56 sai no SET CONSTRAINTS IMMEDIATE, depois dos dois", () => {
      const c = colapsa(corpo("rpc_ativo_alterar"));
      const update = c.indexOf("UPDATE public.ativo a SET nome = v.nome");
      const aplicar = c.indexOf("patrimonio_detalhes_aplicar(");
      const imediato = c.indexOf("SET CONSTRAINTS public.patrimonio_custo_zero_coerente IMMEDIATE");
      expect(update).toBeGreaterThan(0);
      expect(aplicar).toBeGreaterThan(update);
      expect(imediato).toBeGreaterThan(aplicar);
      // A pre-verificacao do comodato usa a modalidade NOVA (v_modal), por isso um comodato que passa a renting nao e barrado.
      expect(c).toMatch(/v_modal = 'comodato' AND v\.renda_mensal IS DISTINCT FROM 0/);
      // Nenhum CHECK de ativo olha para a modalidade e para a renda ao mesmo tempo.
      for (const m of sql.matchAll(/ADD CONSTRAINT (ativo_[a-z_]+) CHECK \(([^;]*?)\);/g)) {
        if (m[1] === "ativo_modalidade_coerente" || m[1].startsWith("ativo_eventos")) continue;
        expect(m[2], m[1]).not.toMatch(/modalidade/);
      }
    });

    it("o valor de compra e a renda passam de > 0 para >= 0, mantendo o teto e o NULL da renda (alugado sem compra)", () => {
      expect(sql).toMatch(/ADD CONSTRAINT ativo_valor_compra CHECK \(\(?valor_compra >= 0 AND valor_compra <= 9999999999\.99\)?\)/);
      expect(sql).toMatch(/ADD CONSTRAINT ativo_renda_mensal CHECK \(renda_mensal IS NULL OR \(renda_mensal >= 0 AND renda_mensal <= 9999999999\.99\)\)/);
    });

    it("não cria o índice (organization_id, situacao): nenhuma consulta o usa", () => {
      expect(sql).not.toMatch(/idx_ativo_org_situacao/);
      expect(sql).not.toMatch(/CREATE INDEX/);
    });
  });

  describe("a carga da situação e o gatilho de quem nasce depois (têm de ser a MESMA regra)", () => {
    it("um único UPDATE de carga: estrutura em uso; pessoa com atribuição aberta em uso; o resto em armazém", () => {
      const carga = /UPDATE public\.ativo a SET situacao = (CASE .*? END)(?: WHERE| ;|;)/.exec(sql)?.[1] ?? "";
      expect(carga).not.toBe("");
      expect(ocorrencias(sql, "UPDATE public.ativo a SET situacao = CASE")).toBe(1);
      expect(carga).toMatch(/WHEN a\.grupo = 'estrutura' THEN 'em_uso'/);
      expect(carga).toMatch(/WHEN a\.grupo = 'pessoa' AND EXISTS \(SELECT 1 FROM public\.pessoas_equipamentos pe WHERE pe\.ativo_id = a\.id AND pe\.organization_id = a\.organization_id AND pe\.estado = 'atribuido'\) THEN 'em_uso'/);
      expect(carga).toMatch(/ELSE 'em_armazem' END/);
    });

    it("o gatilho BEFORE INSERT dá a situação inicial pela mesma regra: estrutura em uso, pessoa e serviço em armazém até à entrega", () => {
      const f = corpo("patrimonio_situacao_inicial");
      expect(f).not.toBe("");
      const c = colapsa(f);
      expect(c).toMatch(/NEW\.situacao := CASE WHEN NEW\.grupo = 'estrutura' THEN 'em_uso' ELSE 'em_armazem' END/);
      expect(sql).toMatch(/CREATE TRIGGER trg_ativo_situacao_inicial BEFORE INSERT ON public\.ativo FOR EACH ROW EXECUTE FUNCTION public\.patrimonio_situacao_inicial\(\)/);
      // A regra da carga e a do gatilho dão o mesmo resultado para os mesmos grupos.
      const carga = /UPDATE public\.ativo a SET situacao = (CASE .*? END)(?: WHERE| ;|;)/.exec(sql)?.[1] ?? "";
      expect(carga).toContain("a.grupo = 'estrutura' THEN 'em_uso'");
      expect(carga).toContain("ELSE 'em_armazem'");
    });

    it("a carga conta as linhas mexidas e confere o total (uma guarda), e o gatilho de updated_at fica como está", () => {
      expect(sql).toMatch(/GET DIAGNOSTICS v_n = ROW_COUNT/);
      expect(sql).not.toMatch(/DISABLE TRIGGER/i);
    });
  });

  describe("o custo zero (oferta e comodato) e o gatilho diferido", () => {
    it("CONSTRAINT TRIGGER DEFERRABLE INITIALLY DEFERRED sobre valor_compra, renda_mensal e modalidade", () => {
      expect(sql).toMatch(
        /CREATE CONSTRAINT TRIGGER patrimonio_custo_zero_coerente AFTER INSERT OR UPDATE OF valor_compra, renda_mensal, modalidade ON public\.ativo DEFERRABLE INITIALLY DEFERRED FOR EACH ROW/,
      );
    });

    it("HIGH 1: a função do gatilho diferido é SECURITY DEFINER com search_path vazio (corre no COMMIT com o papel activo nessa altura, que não lê public.ativo) e sem direitos para ninguém", () => {
      const c = colapsa(corpo("patrimonio_custo_zero_coerente"));
      expect(c).toMatch(/RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''/);
      expect(sql).toMatch(/REVOKE ALL ON FUNCTION public\.patrimonio_custo_zero_coerente\(\) FROM PUBLIC, anon, authenticated, service_role;/);
      // A prova de leitura: o corpo real de rpc_hr_equipamento_corrigir (A1) altera valor_compra e renda_mensal sem SET CONSTRAINTS,
      // por isso o gatilho so corre no COMMIT, e so passa se a funcao do gatilho nao depender do papel da sessao.
      const a1 = readFileSync(resolve(pasta, "20270129100000_ativos_a1.sql"), "utf8");
      const i = a1.indexOf("CREATE FUNCTION public.rpc_hr_equipamento_corrigir(");
      const corrigir = a1.slice(i, a1.indexOf("$$;", a1.indexOf("$$", i) + 2));
      expect(i).toBeGreaterThan(0);
      expect(corrigir).toMatch(/SECURITY DEFINER/);
      expect(corrigir).toMatch(/valor_compra = v\.valor_compra/);
      expect(corrigir).toMatch(/renda_mensal = v\.renda_mensal/);
      expect(corrigir).not.toMatch(/SET CONSTRAINTS/);
    });

    it("a função relê a linha VIVA (o diferido recebe a versão do evento, que o UPDATE seguinte já substituiu) e levanta ATV56", () => {
      const c = colapsa(corpo("patrimonio_custo_zero_coerente"));
      expect(c).not.toBe("");
      expect(c).toMatch(/FROM public\.ativo a WHERE a\.id = NEW\.id/);
      expect(c).toMatch(/valor_compra = 0 AND .*modalidade IS DISTINCT FROM 'oferta'/);
      expect(c).toMatch(/renda_mensal = 0 AND .*modalidade IS DISTINCT FROM 'comodato'/);
      expect(c).toMatch(/RAISE EXCEPTION 'ATV56'/);
    });

    it("ativos_validar só aceita zero com a modalidade certa (a da sessão, ou a guardada), mantendo ATV08 e ATV20 na hora para o RH", () => {
      const b = blocoDo("subs_validar");
      expect(b).not.toBe("");
      const p = pares(b).map(colapsa).join(" | ");
      expect(p).toContain("NOT (v_compra > 0 AND v_compra <= c_max)");
      expect(p).toMatch(/NOT \(v_compra >= 0 AND v_compra <= c_max AND \(v_compra > 0 OR coalesce\(nullif\(current_setting\('patrimonio\.modalidade', true\), ''\), v_atual\.modalidade, ''\) = 'oferta'\)\)/);
      expect(p).toContain("NOT (v_renda > 0 AND v_renda <= c_max)");
      expect(p).toMatch(/NOT \(v_renda >= 0 AND v_renda <= c_max AND \(v_renda > 0 OR coalesce\(nullif\(current_setting\('patrimonio\.modalidade', true\), ''\), v_atual\.modalidade, ''\) = 'comodato'\)\)/);
      expect(p).toMatch(/zero só numa oferta/);
      expect(p).toMatch(/zero só num comodato/);
      // O código dos erros não muda: o ecrã do RH e o do catálogo continuam a receber ATV08 e ATV20.
      expect(sql).not.toMatch(/RAISE EXCEPTION 'ATV08'[^;]*zero só numa oferta[^;]*ATV56/);
    });

    it("cada âncora de ativos_validar tem guarda de contagem igual a 1 e a função não perde a assinatura", () => {
      const b = blocoDo("subs_validar");
      expect(b).toMatch(/pg_get_functiondef\('public\.ativos_validar\(/);
      expect(b).toMatch(/IF v_n <> 1 THEN/);
      expect(b).toMatch(/RAISE EXCEPTION USING MESSAGE = 'EF2\d: ancora/);
      expect(pares(b).length % 2).toBe(0);
      expect(pares(b).length).toBeGreaterThanOrEqual(8);
    });
  });

  describe("a situação segue a atribuição", () => {
    it("gatilho AFTER INSERT OR UPDATE OF estado em pessoas_equipamentos, só com ativo ligado", () => {
      expect(sql).toMatch(
        /CREATE TRIGGER trg_patrimonio_situacao_por_atribuicao AFTER INSERT OR UPDATE OF estado ON public\.pessoas_equipamentos FOR EACH ROW WHEN \(NEW\.ativo_id IS NOT NULL\) EXECUTE FUNCTION public\.patrimonio_situacao_por_atribuicao\(\)/,
      );
    });

    it("atribuido põe em_uso; devolvido põe em_reparacao se vier danificado, senão em_armazem; só toca ativos em vigor e só muda o que mudou", () => {
      const f = corpo("patrimonio_situacao_por_atribuicao");
      expect(f).not.toBe("");
      const c = colapsa(f);
      expect(c).toMatch(/SECURITY DEFINER/);
      expect(c).toMatch(/SET search_path = ''/);
      expect(c).toMatch(/'em_uso'/);
      expect(c).toMatch(/CASE WHEN NEW\.estado_devolucao = 'danificado' THEN 'em_reparacao' ELSE 'em_armazem' END/);
      expect(c).toMatch(/a\.estado = 'ativo'/);
      expect(c).toMatch(/a\.situacao IS DISTINCT FROM/);
      // Uma devolução inserida já como devolvida (histórico) não mexe na situação de quem tem o ativo agora.
      expect(c).toMatch(/TG_OP = 'UPDATE'/);
      // A devolução faz-se por RH (bom, desgaste, danificado): não há «perdido» que inferir daqui.
      expect(c).not.toMatch(/perdido/);
    });
  });

  describe("ativo_eventos: tipo, campos e a nota", () => {
    it("uma guarda compara a definição REAL das duas constraints com a das requisições e pára se divergir", () => {
      const b = blocoDo("guardas");
      expect(b).not.toBe("");
      expect(colapsa(b)).toMatch(/pg_get_constraintdef\(k\.oid\)::text INTO v_def FROM pg_constraint k WHERE k\.conrelid = 'public\.ativo_eventos'::regclass AND k\.conname = 'ativo_eventos_tipo_valido'/);
      expect(colapsa(b)).toMatch(/pg_get_constraintdef\(k\.oid\)::text INTO v_def FROM pg_constraint k WHERE k\.conrelid = 'public\.ativo_eventos'::regclass AND k\.conname = 'ativo_eventos_campos'/);
      expect(b).toMatch(/v_def <> \$q\$CHECK/);
      expect(b).toContain("'ocupacao_corrigida'::text");
      expect(b).toContain("'armazem_casa_id'::text");
      expect(b).toContain("'requisitado'::text");
    });

    it("o tipo ganha 'situacao' e fica com os das requisições", () => {
      expect(sql).toMatch(
        /ADD CONSTRAINT ativo_eventos_tipo_valido CHECK \(tipo IN \('criado', 'alterado', 'desativado', 'reativado', 'ligado', 'desligado', 'ocupacao_corrigida', 'requisitado', 'regressado', 'situacao'\)\)/,
      );
    });

    it("os campos ganham situacao, modalidade e os da parte seguinte, com o limite igual ao tamanho da lista, e a regra da ocupação corrigida mantém-se", () => {
      const m = /ADD CONSTRAINT ativo_eventos_campos CHECK \((.*?)\);/.exec(sql)?.[1] ?? "";
      expect(m).not.toBe("");
      const lista = /campos <@ ARRAY\[(.*?)\]::text\[\]/.exec(m)?.[1] ?? "";
      const itens = [...lista.matchAll(/'([a-z_0-9]+)'/g)].map((x) => x[1]);
      expect(itens).toHaveLength(26 + CAMPOS_NOVOS_EVENTOS.length);
      expect(new Set(itens).size).toBe(itens.length);
      for (const c of [...CAMPOS_NOVOS_EVENTOS, "armazem_casa_id", "entrega", "devolucao", "warehouse_id", "vida_origem"]) expect(itens, c).toContain(c);
      expect(m).toContain(`cardinality(campos) <= ${itens.length}`);
      expect(m).toMatch(/AND \(tipo <> 'ocupacao_corrigida' OR \(cardinality\(campos\) >= 1 AND campos <@ ARRAY\['entrega', 'devolucao'\]::text\[\]\)\)/);
    });

    it("a nota de um evento (só a situação a usa): coluna opcional de 1 a 500 caracteres, sem caracteres de controlo", () => {
      expect(sql).toMatch(/ALTER TABLE public\.ativo_eventos ADD COLUMN nota text/);
      expect(sql).toMatch(/ADD CONSTRAINT ativo_eventos_nota CHECK \(nota IS NULL OR \(nota = btrim\(nota\) AND length\(nota\) BETWEEN 1 AND 500 AND nota !~ '\[\[:cntrl:\]\]'\)\)/);
    });
  });

  describe("patrimonio_json e as leituras", () => {
    it("devolve situacao e a modalidade EFETIVA (a guardada, ou compra/renting conforme a forma), sem nenhuma chave de custo", () => {
      const c = colapsa(corpo("patrimonio_json"));
      expect(c).not.toBe("");
      expect(c).toMatch(/'situacao', r\.situacao/);
      expect(c).toMatch(/'modalidade', coalesce\(r\.modalidade, CASE WHEN r\.forma_aquisicao = 'alugado' THEN 'renting' ELSE 'compra' END\)/);
      for (const chave of ["valor_compra", "valor_residual", "manutencao_ano", "renda_mensal"]) expect(c).not.toContain(chave);
      expect(c).not.toMatch(/FROM public\./);
    });

    it("rpc_ativos_listar e rpc_ativo_ler acrescentam patrimonio_json de forma aditiva, com uma âncora por função e contagem igual a 1", () => {
      const l = pares(blocoDo("subs_listar")).map(colapsa);
      expect(l).toEqual(["|| public.maquina_json(s.r) AS o", "|| public.maquina_json(s.r) || public.patrimonio_json(s.r) AS o"]);
      const r = pares(blocoDo("subs_ler")).map(colapsa);
      expect(r.slice(0, 2)).toEqual(["|| public.maquina_json(v_a);", "|| public.maquina_json(v_a) || public.patrimonio_json(v_a);"]);
      for (const b of [blocoDo("subs_listar"), blocoDo("subs_ler")]) {
        expect(b).toMatch(/IF v_n <> 1 THEN/);
        expect(b).toMatch(/EXECUTE v_def/);
      }
    });

    it("o histórico de rpc_ativo_ler passa a devolver a nota do evento, e só a quem tem ativos.edit (como o actor_nome), e só ela", () => {
      const r = pares(blocoDo("subs_ler")).map(colapsa);
      expect(r.join(" | ")).toContain("'campos', to_jsonb(z.campos), 'nota', CASE WHEN v_edit THEN z.nota END,");
      expect(r.join(" | ")).not.toContain("'nota', z.nota");
      expect(r.join(" | ")).toContain("ev.campos, ev.nota, u.name AS actor_nome");
    });
  });

  describe("rpc_ativo_criar e rpc_ativo_alterar: p_detalhes, uma só versão, e o RETURN cedo", () => {
    const criar = corpo("rpc_ativo_criar");
    const alterar = corpo("rpc_ativo_alterar");

    it("DROP das assinaturas de 21 e de 22 argumentos e CREATE com os mesmos mais p_detalhes jsonb DEFAULT NULL no fim", () => {
      const drops = sql.match(/DROP FUNCTION [^;]*;/g) ?? [];
      const dropCriar = drops.find((d) => d.includes("rpc_ativo_criar")) ?? "";
      const dropAlterar = drops.find((d) => d.includes("rpc_ativo_alterar")) ?? "";
      expect(dropCriar.split(",")).toHaveLength(21);
      expect(dropAlterar.split(",")).toHaveLength(22);
      expect(colapsa(criar)).toMatch(/p_fim_aluguer date DEFAULT NULL, p_detalhes jsonb DEFAULT NULL\)/);
      expect(colapsa(alterar)).toMatch(/p_campos_novos boolean DEFAULT false, p_detalhes jsonb DEFAULT NULL\)/);
      expect(criar).toMatch(/SECURITY DEFINER/);
      expect(alterar).toMatch(/SECURITY DEFINER/);
      expect(criar).toMatch(/SET search_path = ''/);
      expect(alterar).toMatch(/SET search_path = ''/);
    });

    it("mantêm o que a P1 pôs: ativos.custos.view logo a seguir a ativos.edit e uma só vez, antes de qualquer RETURN", () => {
      for (const f of [criar, alterar]) {
        expect(ocorrencias(f, "ativos.custos.view")).toBe(1);
        expect(f.indexOf("ativos.custos.view")).toBeGreaterThan(f.indexOf("ativos.edit"));
        expect(f.indexOf("ativos.custos.view")).toBeLessThan(f.indexOf("RETURN jsonb_build_object"));
        expect(f.indexOf("ativos.custos.view") - f.indexOf("ativos.edit")).toBeLessThan(120);
      }
    });

    it("rpc_ativo_alterar aplica p_detalhes ANTES do RETURN cedo (sem campos antigos mudados o p_detalhes não se perde) e junta os campos num só evento", () => {
      const c = colapsa(alterar);
      const aplicar = c.indexOf("patrimonio_detalhes_aplicar(");
      const retornoCedo = c.indexOf("'alterado', false");
      expect(aplicar).toBeGreaterThan(0);
      expect(retornoCedo).toBeGreaterThan(aplicar);
      // O RETURN cedo só vem depois de juntar o que o p_detalhes mudou e só se não mudou NADA.
      expect(c).toMatch(/v_campos := v_campos \|\| v_det/);
      expect(c).toMatch(/IF cardinality\(v_campos\) = 0 THEN RETURN jsonb_build_object\('id', p_id, 'alterado', false/);
      expect(c.indexOf("v_campos := v_campos || v_det")).toBeLessThan(retornoCedo);
      // Um só evento 'alterado' com todos os campos.
      expect(ocorrencias(c, "ativos_evento(")).toBe(1);
    });

    it("rpc_ativo_alterar só faz o UPDATE antigo se algum campo antigo mudou, e recusa renda diferente de zero num comodato com ATV56 antes de o UPDATE", () => {
      const c = colapsa(alterar);
      expect(c).toMatch(/IF cardinality\(v_campos\) > 0 THEN/);
      expect(c).toMatch(/v_modal = 'comodato' AND v\.renda_mensal IS DISTINCT FROM 0/);
      expect(c).toMatch(/RAISE EXCEPTION 'ATV56'/);
      expect(c.indexOf("RAISE EXCEPTION 'ATV56'")).toBeLessThan(c.indexOf("UPDATE public.ativo a"));
    });

    it("as duas dizem à sessão a modalidade com que vão validar o zero e limpam-na logo a seguir; o ATV56 sai DENTRO da função (SET CONSTRAINTS IMMEDIATE)", () => {
      for (const f of [criar, alterar]) {
        const c = colapsa(f);
        expect(c).toMatch(/set_config\('patrimonio\.modalidade', coalesce\(/);
        expect(c).toMatch(/set_config\('patrimonio\.modalidade', '', true\)/);
        expect(c).toMatch(/SET CONSTRAINTS public\.patrimonio_custo_zero_coerente IMMEDIATE/);
        expect(c).toMatch(/SET CONSTRAINTS public\.patrimonio_custo_zero_coerente DEFERRED/);
        expect(c.indexOf("patrimonio_detalhes_aplicar(")).toBeLessThan(c.indexOf("SET CONSTRAINTS public.patrimonio_custo_zero_coerente IMMEDIATE"));
      }
    });

    it("rpc_ativo_criar aplica p_detalhes depois de inserir (a modalidade ainda não entra no INSERT interno) e devolve {id, codigo}", () => {
      const c = colapsa(criar);
      expect(c.indexOf("ativos_criar_interno(")).toBeGreaterThan(0);
      expect(c.indexOf("patrimonio_detalhes_aplicar(")).toBeGreaterThan(c.indexOf("ativos_criar_interno("));
      expect(c).toMatch(/patrimonio_detalhes_aplicar\(p_organization_id, v\.id, v_actor, p_detalhes, true\)/);
      expect(c).toMatch(/RETURN jsonb_build_object\('id', v\.id, 'codigo', v\.codigo\)/);
    });
  });

  describe("patrimonio_detalhes_aplicar", () => {
    const f = corpo("patrimonio_detalhes_aplicar");
    const c = colapsa(f);

    it("devolve os campos mudados (quem chama regista UM só evento), e não regista evento por si", () => {
      expect(f).not.toBe("");
      expect(c).toMatch(/RETURNS text\[\]/);
      expect(c).not.toMatch(/ativos_evento\(|INSERT INTO public\.ativo_eventos/);
    });

    it("lista FECHADA de chaves (só modalidade nesta parte): chave desconhecida é ATV57; modalidade incoerente com a forma é ATV55; comodato com renda é ATV56", () => {
      expect(c).toMatch(/ARRAY\['modalidade'\]/);
      expect(c).toMatch(/RAISE EXCEPTION 'ATV57'/);
      expect(c).toMatch(/RAISE EXCEPTION 'ATV55'/);
      expect(c).toMatch(/RAISE EXCEPTION 'ATV56'/);
      expect(c).toMatch(/jsonb_typeof\(p_dados\) <> 'object'/);
      expect(c).toMatch(/'renting', 'leasing', 'comodato'/);
      expect(c).toMatch(/'compra', 'permuta', 'oferta'/);
    });

    it("só escreve se a modalidade mudou (a guardada, não a efetiva) e filtra sempre pela organização", () => {
      expect(c).toMatch(/UPDATE public\.ativo a SET modalidade = /);
      expect(c).toMatch(/a\.organization_id = p_org/);
      expect(c).toMatch(/IS DISTINCT FROM v_a\.modalidade|IS DISTINCT FROM a\.modalidade/);
    });
  });

  describe("rpc_ativo_situacao_definir", () => {
    const f = corpo("rpc_ativo_situacao_definir");
    const c = colapsa(f);

    it("assinatura (id, organização, situação, nota), SECURITY DEFINER com search_path vazio, exige ativos.edit e tranca o ativo", () => {
      expect(f).not.toBe("");
      expect(c).toMatch(/rpc_ativo_situacao_definir\(p_id uuid, p_organization_id uuid, p_situacao text, p_nota text\)/);
      expect(c).toMatch(/SECURITY DEFINER/);
      expect(c).toMatch(/SET search_path = ''/);
      expect(c).toMatch(/public\.ativos_exigir\(p_organization_id, 'ativos\.edit'\)/);
      expect(c).toMatch(/a\.id = p_id AND a\.organization_id = p_organization_id FOR UPDATE/);
    });

    it("ATV14 (não encontrado), ATV15 (desativado), ATV58 (situação inválida ou nota > 500) e ATV59 (em armazém com atribuição aberta)", () => {
      for (const codigo of ["ATV14", "ATV15", "ATV58", "ATV59"]) expect(c, codigo).toContain(`RAISE EXCEPTION '${codigo}'`);
      expect(c).toMatch(/NOT IN \('em_uso', 'em_armazem', 'em_reparacao', 'a_devolver'\)/);
      expect(c).toMatch(/length\(v_nota\) > 500/);
      expect(c).toMatch(/v_sit = 'em_armazem' AND EXISTS \(SELECT 1 FROM public\.pessoas_equipamentos pe WHERE pe\.ativo_id = p_id AND pe\.organization_id = p_organization_id AND pe\.estado = 'atribuido'\)/);
      expect(c).toMatch(/Devolva-o primeiro no RH/);
    });

    it("limite de ritmo igual ao do RH: 120 mudanças por hora por utilizador, ATV33, com trinco próprio, antes de qualquer escrita", () => {
      expect(c).toMatch(/c_limite constant integer := 120/);
      expect(c).toMatch(/pg_advisory_xact_lock\(hashtextextended\('ativos_situacao:' \|\| auth\.uid\(\)::text, 0\)\)/);
      expect(c).toMatch(/ev\.tipo = 'situacao' AND ev\.actor_auth_uid = auth\.uid\(\) AND ev\.em > now\(\) - interval '1 hour'/);
      expect(c).toMatch(/IF v_n >= c_limite THEN RAISE EXCEPTION 'ATV33'/);
      expect(c.indexOf("ATV33")).toBeGreaterThan(c.indexOf("ativos.edit"));
      expect(c.indexOf("ATV33")).toBeLessThan(c.indexOf("UPDATE public.ativo a SET situacao"));
      expect(c.indexOf("ATV33")).toBeLessThan(c.indexOf("INSERT INTO public.ativo_eventos"));
    });

    it("grava a situação e um evento 'situacao' (campos {situacao}, com a nota), por uma única via", () => {
      expect(c).toMatch(/UPDATE public\.ativo a SET situacao = v_sit, updated_by = v_actor/);
      expect(c).toMatch(/INSERT INTO public\.ativo_eventos \(organization_id, ativo_id, tipo, actor, actor_auth_uid, campos, nota\)/);
      expect(c).toMatch(/'situacao', v_actor, auth\.uid\(\), ARRAY\['situacao'\]::text\[\], v_nota/);
      expect(c).toMatch(/RETURN jsonb_build_object\('id', p_id, 'situacao', v_sit/);
    });
  });

  describe("direitos: REVOKE explícito em tudo o que nasce (pg_default_acl dá EXECUTE a anon, authenticated e service_role)", () => {
    it("as cinco internas perdem os direitos de todos os papéis", () => {
      for (const fn of FUNCOES_INTERNAS) {
        expect(sql, fn).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${fn}\\([^)]*\\) FROM PUBLIC, anon, authenticated, service_role;`));
      }
    });

    it("as três RPC perdem PUBLIC, anon e service_role e só authenticated executa", () => {
      for (const fn of RPC_NOVAS) {
        expect(sql, fn).toMatch(new RegExp(`REVOKE ALL ON FUNCTION public\\.${fn}\\([^)]*\\) FROM PUBLIC, anon, service_role;`));
        expect(sql, fn).toMatch(new RegExp(`GRANT EXECUTE ON FUNCTION public\\.${fn}\\([^)]*\\) TO authenticated;`));
      }
      expect(sql).not.toMatch(/GRANT [^;]* TO (anon|service_role|PUBLIC)/);
    });

    it("toda a função criada tem o seu REVOKE (nenhuma fica com os direitos por omissão)", () => {
      const criadas = [...sql.matchAll(/CREATE FUNCTION public\.([a-z_]+)\(/g)].map((m) => m[1]);
      expect(criadas.sort()).toEqual([...FUNCOES_INTERNAS, ...RPC_NOVAS].sort());
      for (const fn of criadas) expect(sql, fn).toContain(`REVOKE ALL ON FUNCTION public.${fn}(`);
    });

    it("sem tabelas nem sequências novas (nada a revogar nelas) e sem políticas novas", () => {
      expect(sql).not.toMatch(/CREATE TABLE|CREATE SEQUENCE|CREATE POLICY/);
    });
  });

  describe("o bloco de conferir e o fecho", () => {
    const b = blocoDo("conferir");

    it("existe, é o último antes do COMMIT e usa códigos EF3x", () => {
      expect(b).not.toBe("");
      expect(sql.indexOf("DO $conferir$")).toBeGreaterThan(sql.indexOf("CREATE FUNCTION public.rpc_ativo_situacao_definir("));
      expect(b).toMatch(/EF3\d/);
    });

    it("confere as colunas, a carga (nenhuma linha fica sem situação válida), as constraints e os gatilhos", () => {
      const c = colapsa(b);
      expect(c).toMatch(/information_schema\.columns|pg_attribute/);
      expect(c).toContain("situacao");
      expect(c).toContain("modalidade");
      expect(c).toContain("ativo_modalidade_coerente");
      expect(c).not.toContain("ativo_comodato_sem_renda");
      expect(c).toMatch(/k\.conname::text IN \('ativo_situacao_valida', 'ativo_modalidade_coerente'\)/);
      expect(c).toMatch(/p\.proname::text = 'patrimonio_custo_zero_coerente' AND p\.prosecdef/);
      expect(c).toContain("trg_ativo_situacao_inicial");
      expect(c).toContain("trg_patrimonio_situacao_por_atribuicao");
      expect(c).toContain("patrimonio_custo_zero_coerente");
    });

    it("confere as duas constraints de ativo_eventos (situacao, ocupacao_corrigida, armazem_casa_id e os campos novos presentes)", () => {
      const c = colapsa(b);
      expect(c).toMatch(/ativo_eventos_tipo_valido/);
      expect(c).toMatch(/ativo_eventos_campos/);
      for (const campo of ["'situacao'", "'ocupacao_corrigida'", "'armazem_casa_id'", "'horimetro_em'"]) expect(c, campo).toContain(campo);
    });

    it("confere UMA só função de cada nome para criar e alterar (pg_proc por nome = 1) e que as leituras mantêm v_custos e a P1", () => {
      const c = colapsa(b);
      expect(c).toMatch(/p\.proname::text = v_f/);
      expect(c).toMatch(/<> 1/);
      expect(c).toContain("rpc_ativo_criar");
      expect(c).toContain("rpc_ativo_alterar");
      expect(c).toContain("v_custos");
      expect(c).toContain("patrimonio_json");
    });

    it("confere os direitos: internas sem EXECUTE para anon, authenticated e service_role; RPC só para authenticated", () => {
      const c = colapsa(b);
      expect(c).toMatch(/has_function_privilege\(v_papel, v_oid, 'EXECUTE'\)/);
      expect(c).toContain("'anon', 'authenticated', 'service_role'");
      expect(c).toMatch(/NOT has_function_privilege\('anon'/);
      expect(c).toMatch(/NOT has_function_privilege\('service_role'/);
    });

    it("termina com NOTIFY pgrst, 'reload schema' (o DROP e CREATE das RPC não deixa a cache antiga) e os COMMENT das duas RPC reaplicados", () => {
      expect(sql).toMatch(/NOTIFY pgrst, 'reload schema';/);
      expect(sql.indexOf("NOTIFY pgrst")).toBeLessThan(sql.indexOf("COMMIT;"));
      expect(sql).toMatch(/COMMENT ON FUNCTION public\.rpc_ativo_criar\(/);
      expect(sql).toMatch(/COMMENT ON FUNCTION public\.rpc_ativo_alterar\(/);
    });
  });
});
