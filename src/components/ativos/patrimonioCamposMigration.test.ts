/**
 * @vitest-environment node
 */
// 30/11, parte P3 do plano dos Ativos: a migration 20270132300000 (campos da ficha, kit de peças e prazos) lida como TEXTO, antes de qualquer
// push. Confere: CRLF por bytes 0x0D, uma só transação, as colunas novas de ativo e as suas CHECK (IT só em portátil e eletrónica, horímetro só
// em serviço, IMEI de 15 dígitos), as duas tabelas novas (RLS FORCE sem políticas e sem grants, prazos só de acrescentar), a guarda do
// fornecedor (suppliers não tem UNIQUE (id, organization_id)), a lista fechada de patrimonio_detalhes_aplicar (ATV60 a ATV63), as três RPC novas
// (ATV64 e ATV65), a leitura extra de rpc_ativo_ler (que não deixa fugir custos nem licenças nem linhas a quem só tem ativos.view) e os direitos
// (REVOKE explícito em tudo o que nasce, por causa do pg_default_acl). Erros de tipo do SQL só se apanham a correr (o push é atómico): aqui só se
// confere o texto.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// O nome não leva «ativo»: os testes das migrations de Ativos fecham a lista dos ficheiros que o têm.
const nome = "20270132300000_patrimonio_campos.sql";
const pasta = resolve(process.cwd(), "supabase/migrations");
const caminho = resolve(pasta, nome);
const bytes = existsSync(caminho) ? readFileSync(caminho) : Buffer.alloc(0);
const bruto = bytes.toString("utf8");
// Sem comentários, mas com as linhas e os espaços como estão (as âncoras dependem dos espaços exactos).
const semComentarios = bruto.split(/\r?\n/).map((l) => l.replace(/--.*$/, "")).join("\n");
// Sem comentários e com os espaços colapsados (para as frases de SQL).
const sql = semComentarios.replace(/\s+/g, " ");

const COLUNAS = {
  marca: "text",
  modelo: "text",
  fornecedor_id: "uuid",
  garantia_ate: "date",
  codigo_antigo: "text",
  it_nome_pc: "text",
  it_sistema: "text",
  it_ram_gb: "smallint",
  it_disco_gb: "integer",
  horimetro_horas: "numeric(10,1)",
  horimetro_em: "date",
} as const;

const INTERNAS = [
  "patrimonio_json(public.ativo)",
  "patrimonio_detalhes_aplicar(uuid, uuid, uuid, jsonb, boolean)",
  "patrimonio_dado_texto(jsonb, text, integer)",
  "patrimonio_dado_inteiro(jsonb, text, integer, integer)",
  "patrimonio_dado_data(jsonb, text, date, date)",
  "patrimonio_valor_corte(uuid)",
  "patrimonio_fornecedor_guarda()",
  "patrimonio_prazo_imutavel()",
  "patrimonio_ler_extra(public.ativo, boolean, boolean, boolean)",
];
const RPC_NOVAS = [
  "rpc_ativo_kit_pecas_gravar(uuid, uuid, jsonb)",
  "rpc_ativo_prazo_registar(uuid, uuid, text, date, date, integer, numeric, uuid, text)",
  "rpc_patrimonio_opcoes(uuid)",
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

/** O CREATE [OR REPLACE] FUNCTION completo (cabeçalho e corpo entre `$$`) de uma função, a partir do texto sem comentários. */
const corpo = (fn: string): string => {
  let i = semComentarios.indexOf(`CREATE FUNCTION public.${fn}(`);
  if (i < 0) i = semComentarios.indexOf(`CREATE OR REPLACE FUNCTION public.${fn}(`);
  if (i < 0) return "";
  const ini = semComentarios.indexOf("$$", i);
  const fim = semComentarios.indexOf("$$;", ini + 2);
  return fim < 0 ? "" : semComentarios.slice(i, fim + 3);
};

const ocorrencias = (texto: string, parte: string): number => (parte === "" ? 0 : texto.split(parte).length - 1);

describe(`migration ${nome}`, () => {
  it("existe, tem o carimbo certo (um só ficheiro, depois da P2) e o nome não leva «ativo»", () => {
    expect(bytes.length).toBeGreaterThan(0);
    expect(nome).not.toMatch(/ativo/);
    const mesmoCarimbo = readdirSync(pasta).filter((f) => f.startsWith("20270132300000_"));
    expect(mesmoCarimbo).toEqual([nome]);
    // A última aplicada no remoto é a P2 (20270132200000, lido em schema_migrations a 30/11).
    expect(nome.slice(0, 14) > "20270132200000").toBe(true);
  });

  it("usa CRLF em todas as linhas (contado por bytes 0x0D)", () => {
    let lf = 0;
    let cr = 0;
    for (const b of bytes) {
      if (b === 0x0a) lf++;
      if (b === 0x0d) cr++;
    }
    expect(lf).toBeGreaterThan(400);
    expect(cr).toBe(lf);
  });

  it("o cabeçalho diz que é só da base de RH, que entra junto com o código e que não toca no supervisor de obra nem no SMS", () => {
    expect(bruto).toMatch(/Só base de RH/);
    expect(bruto).toMatch(/junto com o c[óo]digo|junto com o ecrã/);
    expect(bruto).not.toContain("20270130500000");
    expect(bruto).not.toMatch(/supervisor_de_obra/);
    expect(bruto).not.toMatch(/_shared/);
  });

  it("é uma só transação, com lock_timeout, e só apaga as peças do kit que vai substituir", () => {
    expect(sql.match(/\bBEGIN;/g)).toHaveLength(1);
    expect(sql.match(/\bCOMMIT;/g)).toHaveLength(1);
    expect(sql).toMatch(/SET LOCAL lock_timeout = '5s'/);
    for (const proibido of [/DROP TABLE/, /DROP COLUMN/, /DROP POLICY/, /DROP CONSTRAINT/, /DROP FUNCTION/, /CREATE POLICY/]) {
      expect(sql).not.toMatch(proibido);
    }
    // O único DELETE é o da substituição da lista do kit, dentro da sua RPC.
    expect(ocorrencias(sql, "DELETE FROM")).toBe(1);
    expect(corpo("rpc_ativo_kit_pecas_gravar")).toContain("DELETE FROM public.ativo_kit_peca");
    // O TRUNCATE só aparece como gatilho que o recusa em ativo_prazo (e na lista de privilégios que a conferência procura).
    expect(ocorrencias(sql, "BEFORE TRUNCATE")).toBe(1);
    expect(sql).not.toMatch(/\bTRUNCATE (TABLE|public)/);
    expect(sql).toMatch(/BEFORE TRUNCATE ON public\.ativo_prazo/);
  });

  it("não refaz rpc_ativo_criar nem rpc_ativo_alterar (o p_detalhes da P2 já as liga a patrimonio_detalhes_aplicar)", () => {
    expect(sql).not.toMatch(/FUNCTION public\.rpc_ativo_(criar|alterar)\b/);
    expect(sql).not.toMatch(/FUNCTION public\.rpc_ativos_listar\b/);
  });

  it("os RAISE EXCEPTION não usam % (a mensagem concatena-se), e nenhum depende de um % por escapar", () => {
    for (const r of sql.match(/RAISE EXCEPTION [^;]*;/g) ?? []) expect(r).not.toMatch(/(?<!%)%/);
  });

  it("as colunas do catálogo concatenam-se com ::text (as «char» e os nomes não se juntam a texto sem conversão)", () => {
    expect(sql).not.toMatch(/\b(contype|relkind|typtype|prokind|provolatile)\s*\|\|/);
    expect(sql).not.toMatch(/\|\|\s*(contype|relkind|typtype|prokind|provolatile)\b/);
    for (const m of sql.matchAll(/pg_get_constraintdef\([^)]*\)(.{0,8})/g)) expect(m[1]).toMatch(/^::text/);
  });

  it("os códigos de erro novos são ATV60 a ATV65 (sem buracos nem repetir os das requisições, ATV38 a ATV54), e só reutiliza ATV14, ATV15, ATV55, ATV56 e ATV57 (mais ATV08 e ATV20, que a conferência procura em ativos_validar)", () => {
    const usados = new Set([...sql.matchAll(/'(ATV\d{2})'/g)].map((m) => m[1]));
    for (let n = 60; n <= 65; n += 1) expect(usados, `ATV${n}`).toContain(`ATV${n}`);
    const novos = [...usados].filter((c) => Number(c.slice(3)) >= 38 && !["ATV55", "ATV56", "ATV57"].includes(c));
    expect(novos.sort()).toEqual(["ATV60", "ATV61", "ATV62", "ATV63", "ATV64", "ATV65"]);
    for (const c of usados) expect(["ATV08", "ATV14", "ATV15", "ATV20", "ATV55", "ATV56", "ATV57", "ATV60", "ATV61", "ATV62", "ATV63", "ATV64", "ATV65"], c).toContain(c);
  });

  describe("guardas iniciais", () => {
    const guardas = blocoDo("guardas");
    it("existem e param a migration se as colunas ou as tabelas já existem, se a P2 não está aplicada ou se um telemóvel tem número de série fora do formato", () => {
      expect(guardas).not.toBe("");
      expect(guardas).toMatch(/CP01/);
      expect(guardas).toContain("'marca'");
      expect(guardas).toContain("'horimetro_em'");
      expect(guardas).toMatch(/to_regclass\('public\.ativo_kit_peca'\)/);
      expect(guardas).toMatch(/to_regclass\('public\.ativo_prazo'\)/);
      expect(guardas).toMatch(/situacao/);
      expect(guardas).toMatch(/patrimonio_detalhes_aplicar/);
      expect(guardas).toMatch(/\[0-9\]\{15\}/);
      // As permissões das licenças e das linhas (P1) existem: patrimonio_ler_extra já as recebe.
      expect(guardas).toContain("ativos.licencas.view");
      expect(guardas).toContain("ativos.linhas.view");
    });
  });

  describe("as colunas e as regras novas de ativo", () => {
    it("as onze colunas, com o tipo do plano, todas opcionais (sem DEFAULT, sem NOT NULL)", () => {
      for (const [coluna, tipo] of Object.entries(COLUNAS)) {
        expect(sql, coluna).toMatch(new RegExp(`ADD COLUMN ${coluna} ${tipo.replace(/[()]/g, "\\$&")}(,|;)`));
      }
      expect(sql).not.toMatch(/ADD COLUMN \w+ [\w(),]+ (NOT NULL|DEFAULT)/);
    });

    it("marca (1 a 60), modelo (1 a 80), código antigo (1 a 60), sistema (1 a 60): sem espaços nas pontas nem caracteres de controlo", () => {
      for (const [campo, max] of [["marca", 60], ["modelo", 80], ["codigo_antigo", 60], ["it_sistema", 60]] as const) {
        expect(sql, campo).toMatch(new RegExp(`ADD CONSTRAINT ativo_${campo} CHECK \\(${campo} IS NULL OR \\(${campo} = btrim\\(${campo}\\) AND length\\(${campo}\\) BETWEEN 1 AND ${max} AND ${campo} !~ '\\[\\[:cntrl:\\]\\]'\\)\\)`));
      }
    });

    it("nome do computador: 1 a 63, só letras, dígitos e hífen; RAM 1 a 4096; disco 1 a 1000000; horímetro >= 0 e a data da leitura juntas", () => {
      expect(sql).toMatch(/ativo_it_nome_pc CHECK \(it_nome_pc IS NULL OR \(length\(it_nome_pc\) BETWEEN 1 AND 63 AND it_nome_pc ~ '\^\[A-Za-z0-9-\]\+\$'\)\)/);
      expect(sql).toMatch(/ativo_it_ram_gb CHECK \(it_ram_gb IS NULL OR it_ram_gb BETWEEN 1 AND 4096\)/);
      expect(sql).toMatch(/ativo_it_disco_gb CHECK \(it_disco_gb IS NULL OR it_disco_gb BETWEEN 1 AND 1000000\)/);
      expect(sql).toMatch(/ativo_horimetro_horas CHECK \(horimetro_horas IS NULL OR horimetro_horas >= 0\)/);
      expect(sql).toMatch(/ativo_horimetro_par CHECK \(\(horimetro_horas IS NULL\) = \(horimetro_em IS NULL\)\)/);
    });

    it("as datas novas ficam entre 2000-01-01 e 2100-01-01 (a garantia não se compara com a compra numa CHECK: é o ATV63 da função)", () => {
      expect(sql).toMatch(/ativo_garantia_ate CHECK \(garantia_ate IS NULL OR \(garantia_ate >= '2000-01-01' AND garantia_ate <= '2100-01-01'\)\)/);
      expect(sql).toMatch(/ativo_horimetro_em CHECK \(horimetro_em IS NULL OR \(horimetro_em >= '2000-01-01' AND horimetro_em <= '2100-01-01'\)\)/);
      expect(sql).not.toMatch(/CHECK \([^;]*garantia_ate [<>]=? (coalesce|data_compra|inicio_aluguer)/);
    });

    it("os campos de IT só em (pessoa, portátil) e (estrutura, eletrónica); o horímetro só no grupo serviço; o IMEI de um telemóvel tem 15 dígitos", () => {
      expect(sql).toMatch(/ativo_it_so_it CHECK \(\(it_nome_pc IS NULL AND it_sistema IS NULL AND it_ram_gb IS NULL AND it_disco_gb IS NULL\) OR \(grupo = 'pessoa' AND tipo = 'portatil'\) OR \(grupo = 'estrutura' AND tipo = 'eletronica'\)\)/);
      expect(sql).toMatch(/ativo_horimetro_so_servico CHECK \(\(horimetro_horas IS NULL AND horimetro_em IS NULL\) OR grupo = 'servico'\)/);
      expect(sql).toMatch(/ativo_imei_telemovel CHECK \(grupo IS DISTINCT FROM 'pessoa' OR tipo IS DISTINCT FROM 'telemovel' OR num_serie IS NULL OR num_serie ~ '\^\[0-9\]\{15\}\$'\)/);
    });

    it("o código antigo NÃO tem índice único (só serve para pesquisa); os índices são os do plano", () => {
      expect(sql).not.toMatch(/CREATE UNIQUE INDEX[^;]*codigo_antigo/);
      expect(sql).toMatch(/CREATE INDEX idx_ativo_org_marca ON public\.ativo \(organization_id, lower\(marca\)\) WHERE marca IS NOT NULL/);
      expect(sql).toMatch(/CREATE INDEX idx_ativo_org_modelo ON public\.ativo \(organization_id, lower\(modelo\)\) WHERE modelo IS NOT NULL/);
      expect(sql).toMatch(/CREATE INDEX idx_ativo_org_codigo_antigo ON public\.ativo \(organization_id, lower\(codigo_antigo\)\) WHERE codigo_antigo IS NOT NULL/);
      expect(sql).toMatch(/CREATE INDEX idx_ativo_org_garantia ON public\.ativo \(organization_id, garantia_ate\) WHERE garantia_ate IS NOT NULL AND estado = 'ativo'/);
      expect(sql).toMatch(/CREATE INDEX idx_ativo_fornecedor ON public\.ativo \(fornecedor_id\) WHERE fornecedor_id IS NOT NULL/);
    });

    it("o fornecedor é uma FK para suppliers(id) com ON DELETE RESTRICT, e um gatilho de guarda confirma a organização (suppliers não tem UNIQUE (id, organization_id))", () => {
      expect(sql).toMatch(/ativo_fornecedor_fkey FOREIGN KEY \(fornecedor_id\) REFERENCES public\.suppliers\(id\) ON DELETE RESTRICT/);
      const guarda = corpo("patrimonio_fornecedor_guarda");
      expect(guarda).toContain("SECURITY DEFINER");
      expect(guarda).toContain("SET search_path = ''");
      expect(guarda).toMatch(/s\.organization_id = NEW\.organization_id/);
      expect(guarda).toMatch(/s\.deleted_at IS NULL/);
      expect(guarda).toContain("'ATV61'");
      // Só quando o fornecedor muda: um fornecedor entretanto apagado no Compras não impede as outras edições.
      expect(guarda).toMatch(/NEW\.fornecedor_id IS NOT DISTINCT FROM OLD\.fornecedor_id/);
      expect(sql).toMatch(/CREATE TRIGGER trg_ativo_fornecedor_guarda BEFORE INSERT OR UPDATE OF fornecedor_id ON public\.ativo FOR EACH ROW WHEN \(NEW\.fornecedor_id IS NOT NULL\) EXECUTE FUNCTION public\.patrimonio_fornecedor_guarda\(\)/);
      expect(sql).toMatch(/CREATE TRIGGER trg_ativo_prazo_fornecedor_guarda BEFORE INSERT ON public\.ativo_prazo FOR EACH ROW WHEN \(NEW\.fornecedor_id IS NOT NULL\) EXECUTE FUNCTION public\.patrimonio_fornecedor_guarda\(\)/);
    });
  });

  describe("as tabelas novas", () => {
    it("ativo_kit_peca: FK composta para o ativo e para a peça, descrição 1 a 120, quantidade >= 1, valor >= 0, a ordem da lista e uma peça só num kit", () => {
      const t = sql.slice(sql.indexOf("CREATE TABLE public.ativo_kit_peca"), sql.indexOf("CREATE TABLE public.ativo_prazo"));
      expect(t).not.toBe("");
      expect(t).toMatch(/ativo_id uuid NOT NULL/);
      expect(t).toMatch(/FOREIGN KEY \(ativo_id, organization_id\) REFERENCES public\.ativo\(id, organization_id\) ON DELETE RESTRICT/);
      expect(t).toMatch(/FOREIGN KEY \(peca_ativo_id, organization_id\) REFERENCES public\.ativo\(id, organization_id\) ON DELETE RESTRICT/);
      expect(t).toMatch(/length\(descricao\) BETWEEN 1 AND 120/);
      expect(t).toMatch(/quantidade >= 1/);
      expect(t).toMatch(/valor IS NULL OR \(valor >= 0/);
      expect(t).toMatch(/posicao integer NOT NULL/);
      expect(t).toMatch(/peca_ativo_id IS NULL OR peca_ativo_id <> ativo_id/);
      expect(sql).toMatch(/CREATE UNIQUE INDEX ativo_kit_peca_peca_key ON public\.ativo_kit_peca \(organization_id, peca_ativo_id\) WHERE peca_ativo_id IS NOT NULL/);
      expect(sql).toMatch(/CREATE UNIQUE INDEX ativo_kit_peca_posicao_key ON public\.ativo_kit_peca \(ativo_id, posicao\)/);
    });

    it("ativo_prazo: tipo revisão, inspeção, seguro ou calibração; pelo menos uma data; próximo nunca antes do feito; periodicidade 1 a 120; nota até 500", () => {
      const t = sql.slice(sql.indexOf("CREATE TABLE public.ativo_prazo"), sql.indexOf("CREATE TABLE public.ativo_prazo") + 3000);
      expect(t).toMatch(/tipo IN \('revisao', 'inspecao', 'seguro', 'calibracao'\)/);
      expect(t).toMatch(/feito_em IS NOT NULL OR proximo_em IS NOT NULL/);
      expect(t).toMatch(/proximo_em >= feito_em/);
      expect(t).toMatch(/periodicidade_meses IS NULL OR periodicidade_meses BETWEEN 1 AND 120/);
      expect(t).toMatch(/length\(nota\) BETWEEN 1 AND 500/);
      expect(t).toMatch(/FOREIGN KEY \(ativo_id, organization_id\) REFERENCES public\.ativo\(id, organization_id\) ON DELETE RESTRICT/);
      expect(sql).toMatch(/CREATE INDEX idx_ativo_prazo_ativo ON public\.ativo_prazo \(organization_id, ativo_id, tipo, feito_em DESC\)/);
      expect(sql).toMatch(/CREATE INDEX idx_ativo_prazo_proximo ON public\.ativo_prazo \(organization_id, proximo_em\)/);
    });

    it("as duas têm RLS ligada e FORCE, nenhuma política e nenhum GRANT; REVOKE ALL a PUBLIC, anon, authenticated e service_role", () => {
      for (const t of ["ativo_kit_peca", "ativo_prazo"]) {
        expect(sql).toContain(`ALTER TABLE public.${t} ENABLE ROW LEVEL SECURITY;`);
        expect(sql).toContain(`ALTER TABLE public.${t} FORCE ROW LEVEL SECURITY;`);
        expect(sql).toContain(`REVOKE ALL ON TABLE public.${t} FROM PUBLIC, anon, authenticated, service_role;`);
      }
      expect(sql).not.toMatch(/CREATE POLICY/);
      expect(sql).not.toMatch(/GRANT [A-Z, ]+ ON TABLE/);
    });

    it("não há sequências novas (os ids são uuid), por isso nada a revogar nelas", () => {
      expect(sql).not.toMatch(/CREATE SEQUENCE/);
      expect(sql).not.toMatch(/\b(bigserial|serial|GENERATED [A-Z ]+ AS IDENTITY)\b/);
    });

    it("ativo_prazo só acrescenta: gatilho que recusa UPDATE, DELETE e TRUNCATE com 42501", () => {
      const f = corpo("patrimonio_prazo_imutavel");
      expect(f).toContain("42501");
      expect(sql).toMatch(/CREATE TRIGGER trg_ativo_prazo_sem_alterar BEFORE UPDATE OR DELETE ON public\.ativo_prazo FOR EACH ROW EXECUTE FUNCTION public\.patrimonio_prazo_imutavel\(\)/);
      expect(sql).toMatch(/CREATE TRIGGER trg_ativo_prazo_sem_truncate BEFORE TRUNCATE ON public\.ativo_prazo FOR EACH STATEMENT EXECUTE FUNCTION public\.patrimonio_prazo_imutavel\(\)/);
    });
  });

  describe("as funções internas", () => {
    it("patrimonio_json devolve as chaves novas e NÃO consulta suppliers por linha (o nome do fornecedor vem só de rpc_ativo_ler)", () => {
      const f = corpo("patrimonio_json");
      expect(f).not.toBe("");
      for (const k of ["situacao", "marca", "modelo", "fornecedor_id", "garantia_ate", "codigo_antigo", "it_nome_pc", "it_sistema", "it_ram_gb", "it_disco_gb", "horimetro_horas", "horimetro_em"]) {
        expect(f, k).toContain(`'${k}', r.${k}`);
      }
      // A modalidade efetiva da P2 (renting no alugado, compra no comprado) mantém-se.
      expect(f).toContain("'modalidade', coalesce(r.modalidade, CASE WHEN r.forma_aquisicao = 'alugado' THEN 'renting' ELSE 'compra' END)");
      expect(f).not.toMatch(/suppliers/);
      expect(f).not.toMatch(/fornecedor_nome/);
      for (const proibida of ["valor_compra", "valor_residual", "renda_mensal", "manutencao_ano"]) expect(f).not.toContain(proibida);
    });

    it("patrimonio_detalhes_aplicar: lista fechada com as doze chaves; chave fora dela é ATV57; ATV60 a ATV63", () => {
      const f = corpo("patrimonio_detalhes_aplicar");
      expect(f).not.toBe("");
      const lista = /c_chaves constant text\[\] := ARRAY\[([^\]]*)\]/.exec(f)?.[1] ?? "";
      const chaves = [...lista.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
      expect(chaves.sort()).toEqual([
        "codigo_antigo", "fornecedor_id", "garantia_ate", "horimetro_em", "horimetro_horas", "it_disco_gb", "it_nome_pc", "it_ram_gb", "it_sistema",
        "marca", "modalidade", "modelo",
      ]);
      for (const c of ["ATV55", "ATV56", "ATV57", "ATV60", "ATV61", "ATV62", "ATV63"]) expect(f, c).toContain(`'${c}'`);
      // Os campos de IT só em portátil e eletrónica, o horímetro só em serviço.
      expect(f).toMatch(/\(v_n\.grupo = 'pessoa' AND v_n\.tipo = 'portatil'\) OR \(v_n\.grupo = 'estrutura' AND v_n\.tipo = 'eletronica'\)/);
      expect(f).toMatch(/v_n\.horimetro_horas IS NOT NULL AND v_n\.grupo <> 'servico'/);
      // O fornecedor é da mesma organização e não está apagado.
      expect(f).toMatch(/s\.organization_id = p_org AND s\.deleted_at IS NULL/);
      // A garantia nunca antes da compra ou do início do aluguer, também quando só mudou a data de compra (p_dados vazio).
      expect(f).toMatch(/coalesce\(v_n\.data_compra, v_n\.inicio_aluguer\)/);
      expect(f).toMatch(/v_n\.garantia_ate < v_base/);
      // Um só UPDATE, e só com o que mudou; ao criar não devolve campos (o evento «criado» já diz tudo).
      expect(ocorrencias(f, "UPDATE public.ativo")).toBe(1);
      expect(f).toMatch(/coalesce\(p_novo, false\)/);
    });

    it("apagar só a data da leitura e manter as horas é ATV60 com DETAIL «horimetro_em: obrigatória com horas.», antes do UPDATE (e não a CHECK ativo_horimetro_par em bruto, 23514)", () => {
      const f = corpo("patrimonio_detalhes_aplicar");
      const raise = f.indexOf("horimetro_em: obrigatória com horas.");
      expect(raise).toBeGreaterThan(0);
      expect(raise).toBeLessThan(f.indexOf("UPDATE public.ativo"));
      // Ramo próprio do mesmo IF das horas vazias: horas sem data (depois de aplicar a data de hoje por omissão).
      expect(f).toMatch(/ELSIF v_n\.horimetro_em IS NULL THEN\s+RAISE EXCEPTION 'ATV60'[^;]*horimetro_em: obrigatória com horas\./s);
      expect(raise).toBeGreaterThan(f.indexOf("v_n.horimetro_em := v_hoje"));
    });

    it("a leitura da ficha não corre quando p_dados vem vazio? corre sempre a coerência da garantia (lê a linha antes de decidir)", () => {
      const f = corpo("patrimonio_detalhes_aplicar");
      expect(f.indexOf("SELECT * INTO v_a")).toBeGreaterThan(0);
      expect(f.indexOf("SELECT * INTO v_a")).toBeLessThan(f.indexOf("jsonb_typeof(p_dados) <> 'object'"));
      expect(f.indexOf("v_n.garantia_ate < v_base")).toBeGreaterThan(f.indexOf("jsonb_typeof(p_dados) <> 'object'"));
    });

    it("os três leitores de chaves validam o tipo JSON e dizem ATV60 com o nome da chave no DETAIL", () => {
      for (const fn of ["patrimonio_dado_texto", "patrimonio_dado_inteiro", "patrimonio_dado_data"]) {
        const f = corpo(fn);
        expect(f, fn).toContain("'ATV60'");
        expect(f, fn).toContain("jsonb_typeof(p_dados -> p_chave)");
        expect(f, fn).toContain("p_chave");
      }
      expect(corpo("patrimonio_dado_data")).toMatch(/\^\[0-9\]\{4\}-\[0-9\]\{2\}-\[0-9\]\{2\}\$/);
    });

    it("patrimonio_valor_corte lê anew_organizations.metadata->>'ativos_valor_corte' e usa 100 por omissão (texto que não é número vale 100)", () => {
      const f = corpo("patrimonio_valor_corte");
      expect(f).toContain("o.metadata ->> 'ativos_valor_corte'");
      expect(f).toMatch(/, 100\)/);
      expect(f).toMatch(/~ '/);
    });

    it("patrimonio_ler_extra recebe (ativo, custos, licenças, linhas); o valor das peças só sai num ramo condicionado a p_custos; o fornecedor só da mesma organização", () => {
      const f = corpo("patrimonio_ler_extra");
      expect(f).not.toBe("");
      expect(f).toMatch(/patrimonio_ler_extra\(r public\.ativo, p_custos boolean, p_lic boolean, p_lin boolean\)/);
      // A chave de custo aparece UMA vez e dentro de um CASE WHEN p_custos.
      expect(ocorrencias(f, "'valor'")).toBe(1);
      expect(f).toMatch(/CASE WHEN coalesce\(p_custos, false\) THEN jsonb_build_object\('valor', k\.valor\) ELSE '\{\}'::jsonb END/);
      for (const proibida of ["mensalidade", "valor_compra", "valor_residual", "renda_mensal", "manutencao_ano"]) expect(f).not.toContain(proibida);
      expect(f).toMatch(/s\.organization_id = r\.organization_id/);
      expect(f).toMatch(/'kit_pecas'/);
      expect(f).toMatch(/'prazos_ultimos'/);
      expect(f).toMatch(/'prazos'/);
      expect(f).toMatch(/LIMIT 20/);
      // p_lic e p_lin ficam reservados: P4 e P5 acrescentam o seu ramo sem refazer a assinatura nem rpc_ativo_ler.
      expect(bruto).toMatch(/P4 e P5/);
    });

    it("o nome do fornecedor só sai a quem tem suppliers.view OU ativos.edit (a política de suppliers exige suppliers.view; a função é SECURITY DEFINER); sem isso vem null, com a flag pode_ver_fornecedores", () => {
      const f = corpo("patrimonio_ler_extra");
      expect(f).toMatch(/patrimonio_pode\(r\.organization_id, 'suppliers\.view'\)/);
      expect(f).toMatch(/patrimonio_pode\(r\.organization_id, 'ativos\.edit'\)/);
      expect(f).toContain("'pode_ver_fornecedores'");
      // Os dois ramos do fornecedor estão atrás da permissão: CASE WHEN ... THEN (SELECT ... suppliers ...) ELSE NULL.
      expect(ocorrencias(f, "FROM public.suppliers s")).toBe(2);
      expect(f).toMatch(/'fornecedor_nome', CASE WHEN q\.pode_forn THEN \(SELECT s\.name FROM public\.suppliers s/);
      expect(f).toMatch(/'fornecedor_apagado', CASE WHEN q\.pode_forn THEN \(SELECT s\.deleted_at IS NOT NULL FROM public\.suppliers s/);
    });

    it("a conferência vê a chave pode_ver_fornecedores e que, sem sessão, o nome do fornecedor é null", () => {
      const c = blocoDo("conferir");
      expect(c).toMatch(/pode_ver_fornecedores/);
    });
  });

  describe("a ligação a rpc_ativo_ler (substituição única, sem fugas de custos)", () => {
    const bloco = blocoDo("subs_ler");
    const p = pares(bloco);
    it("uma só âncora, copiada do corpo real: o fim da expressão de retorno", () => {
      expect(bloco).not.toBe("");
      expect(p).toHaveLength(2);
      expect(p[0]).toBe("|| public.patrimonio_json(v_a);");
      expect(bloco).toMatch(/v_n <> 1/);
      expect(bloco).toMatch(/EF2[0-9]|CP2[0-9]/);
    });
    it("a substituição passa v_custos e as duas permissões novas, e nunca patrimonio_ler_extra sozinha", () => {
      const nova = p[1];
      expect(nova).toContain("public.patrimonio_ler_extra(v_a, v_custos,");
      expect(nova).toContain("public.patrimonio_pode(p_organization_id, 'ativos.licencas.view')");
      expect(nova).toContain("public.patrimonio_pode(p_organization_id, 'ativos.linhas.view')");
      expect(nova.startsWith("|| public.patrimonio_json(v_a) || ")).toBe(true);
    });
    it("a guarda inicial confirma que rpc_ativo_ler ainda não chama patrimonio_ler_extra e tem v_custos", () => {
      expect(blocoDo("guardas")).toMatch(/patrimonio_ler_extra/);
      expect(blocoDo("guardas")).toMatch(/v_custos/);
    });
  });

  describe("ativos_validar: IMEI e tipo com dados de IT", () => {
    const bloco = blocoDo("subs_validar");
    const p = pares(bloco);
    it("uma só âncora (a linha da localização, única no corpo real), e a substituição acrescenta o IMEI (ATV60) e o tipo com IT escrito (ATV62)", () => {
      expect(bloco).not.toBe("");
      expect(p).toHaveLength(2);
      expect(p[0]).toBe("v.localizacao := nullif(btrim(p_localizacao), '');");
      expect(p[1]).toContain("v.num_serie !~ '^[0-9]{15}$'");
      expect(p[1]).toContain("'ATV60'");
      expect(p[1]).toContain("'ATV62'");
      expect(p[1]).toContain("v_atual.it_nome_pc IS NOT NULL");
      expect(p[1].endsWith("v.localizacao := nullif(btrim(p_localizacao), '');")).toBe(true);
      expect(bloco).toMatch(/v_n <> 1/);
    });
  });

  describe("rpc_ativo_kit_pecas_gravar", () => {
    const f = corpo("rpc_ativo_kit_pecas_gravar");
    it("é SECURITY DEFINER com search_path vazio e exige ativos.edit E ativos.custos.view (substituir a lista sem ver os valores apagaria os valores)", () => {
      expect(f).not.toBe("");
      expect(f).toContain("SECURITY DEFINER");
      expect(f).toContain("SET search_path = ''");
      expect(f).toContain("public.ativos_exigir(p_organization_id, 'ativos.edit')");
      expect(f).toContain("public.ativos_exigir(p_organization_id, 'ativos.custos.view')");
      expect(f.indexOf("'ativos.edit'")).toBeLessThan(f.indexOf("'ativos.custos.view'"));
    });
    it("trinca o ativo com FOR UPDATE, só em ferramentas (ATV62), só em vigor (ATV15), no máximo 300 peças", () => {
      expect(f).toMatch(/FOR UPDATE/);
      expect(f).toMatch(/v_a\.grupo = 'pessoa' AND v_a\.tipo = 'ferramentas'/);
      expect(f).toContain("'ATV62'");
      expect(f).toContain("'ATV15'");
      expect(f).toMatch(/c_max constant integer := 300/);
    });
    it("peça com número de série ou valor acima do corte tem de ser um ativo da mesma organização (ATV64), e o corte vem de patrimonio_valor_corte", () => {
      expect(f).toContain("'ATV64'");
      expect(f).toMatch(/public\.patrimonio_valor_corte\(p_organization_id\)/);
      expect(f).toMatch(/> v_corte/);
      expect(f).toMatch(/num_serie/);
      expect(f).toMatch(/a\.organization_id = p_organization_id/);
      expect(f).toMatch(/WHEN unique_violation THEN/);
    });
    it("uma peça ligada a um ativo não guarda valor próprio (o valor é o do ativo)", () => {
      expect(f).toMatch(/CASE WHEN v_peca IS NULL THEN v_val END|v_peca IS NOT NULL THEN NULL/);
    });
    it("a lista é fechada: chaves descricao, quantidade, valor, num_serie e peca_ativo_id", () => {
      expect(f).toMatch(/ARRAY\['descricao', 'quantidade', 'valor', 'num_serie', 'peca_ativo_id'\]/);
    });
  });

  describe("rpc_ativo_prazo_registar", () => {
    const f = corpo("rpc_ativo_prazo_registar");
    it("assinatura do plano, SECURITY DEFINER, search_path vazio e ativos.edit", () => {
      expect(f).not.toBe("");
      expect(f.replace(/\s+/g, " ")).toMatch(/rpc_ativo_prazo_registar\(p_ativo_id uuid, p_organization_id uuid, p_tipo text, p_feito_em date, p_proximo_em date, p_periodicidade_meses integer, p_horimetro numeric, p_fornecedor_id uuid, p_nota text\)/);
      expect(f).toContain("SECURITY DEFINER");
      expect(f).toContain("SET search_path = ''");
      expect(f).toContain("public.ativos_exigir(p_organization_id, 'ativos.edit')");
    });
    it("calcula o próximo prazo pela periodicidade quando vem vazio, e recusa o resto com ATV65", () => {
      expect(f).toMatch(/make_interval\(months => p_periodicidade_meses\)/);
      expect(f).toContain("'ATV65'");
      expect(f).toContain("'ATV61'");
      expect(f).toContain("'ATV62'");
      expect(f).toMatch(/FOR UPDATE/);
      expect(f).toMatch(/INSERT INTO public\.ativo_prazo/);
    });
  });

  describe("rpc_patrimonio_opcoes", () => {
    const f = corpo("rpc_patrimonio_opcoes");
    it("ativos.view; fornecedores ativos da organização só com id e nome; marcas e modelos já usados; valor de corte do kit", () => {
      expect(f).not.toBe("");
      expect(f).toContain("public.ativos_exigir(p_organization_id, 'ativos.view')");
      expect(f).toMatch(/s\.organization_id = p_organization_id AND s\.deleted_at IS NULL/);
      expect(f).toMatch(/jsonb_build_object\('id', s\.id, 'nome', s\.name\)/);
      expect(f).toMatch(/'marcas'/);
      expect(f).toMatch(/'modelos'/);
      expect(f).toMatch(/'valor_corte_kit'/);
      expect(f).not.toMatch(/vat_number|email|phone|tax_id/);
    });

    it("a lista de fornecedores só sai a quem tem suppliers.view OU ativos.edit; sem isso a lista vem vazia e pode_ver_fornecedores é falso", () => {
      expect(f).toMatch(/v_pode := public\.patrimonio_pode\(p_organization_id, 'suppliers\.view'\) OR public\.patrimonio_pode\(p_organization_id, 'ativos\.edit'\)/);
      expect(f).toMatch(/IF v_pode THEN[\s\S]*FROM public\.suppliers s[\s\S]*ELSE v_forn := '\[\]'::jsonb; END IF;/);
      expect(f).toMatch(/'pode_ver_fornecedores', v_pode/);
      // Uma só leitura de suppliers, e só dentro do ramo permitido.
      expect(ocorrencias(f, "FROM public.suppliers s")).toBe(1);
      expect(f.indexOf("FROM public.suppliers s")).toBeGreaterThan(f.indexOf("IF v_pode THEN"));
    });
  });

  describe("direitos", () => {
    it("toda função interna nova: REVOKE ALL a PUBLIC, anon, authenticated e service_role (o pg_default_acl dá EXECUTE aos três a toda a função nova)", () => {
      for (const fn of INTERNAS) {
        expect(sql, fn).toContain(`REVOKE ALL ON FUNCTION public.${fn} FROM PUBLIC, anon, authenticated, service_role;`);
      }
    });
    it("as três RPC: REVOKE a PUBLIC, anon e service_role e GRANT EXECUTE só a authenticated", () => {
      for (const fn of RPC_NOVAS) {
        expect(sql, fn).toContain(`REVOKE ALL ON FUNCTION public.${fn} FROM PUBLIC, anon, service_role;`);
        expect(sql, fn).toContain(`GRANT EXECUTE ON FUNCTION public.${fn} TO authenticated;`);
      }
      expect(sql).not.toMatch(/GRANT [A-Z ,]+ ON FUNCTION [^;]* TO (anon|PUBLIC|service_role)/);
    });
    it("toda função nova é SECURITY DEFINER (as RPC e os gatilhos que tocam noutras tabelas) ou interna sem EXECUTE, e nenhuma deixa search_path por fixar", () => {
      const criadas = [...sql.matchAll(/CREATE (?:OR REPLACE )?FUNCTION public\.(\w+)\(/g)].map((m) => m[1]);
      expect(criadas.sort()).toEqual([
        "patrimonio_dado_data", "patrimonio_dado_inteiro", "patrimonio_dado_texto", "patrimonio_detalhes_aplicar", "patrimonio_fornecedor_guarda",
        "patrimonio_json", "patrimonio_ler_extra", "patrimonio_prazo_imutavel", "patrimonio_valor_corte", "rpc_ativo_kit_pecas_gravar",
        "rpc_ativo_prazo_registar", "rpc_patrimonio_opcoes",
      ]);
      for (const fn of criadas) expect(corpo(fn), fn).toContain("SET search_path = ''");
    });
  });

  describe("conferir (a migration pára se uma coisa ficou diferente do que se pretendia)", () => {
    const c = blocoDo("conferir");
    it("existe e usa has_table_privilege e has_function_privilege para os três papéis, em todas as tabelas e internas novas", () => {
      expect(c).not.toBe("");
      expect(c).toMatch(/has_table_privilege\(v_papel, v_oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER'\)/);
      expect(c).toMatch(/has_function_privilege\(v_papel, v_oid, 'EXECUTE'\)/);
      for (const papel of ["anon", "authenticated", "service_role"]) expect(c).toContain(`'${papel}'`);
      // Anon nunca executa uma RPC.
      expect(c).toMatch(/NOT has_function_privilege\('anon', p\.oid, 'EXECUTE'\)/);
    });
    it("confere RLS FORCE, colunas e CHECK, gatilhos, e que rpc_ativo_ler chama patrimonio_ler_extra uma só vez, depois de patrimonio_json", () => {
      expect(c).toMatch(/relforcerowsecurity/);
      expect(c).toMatch(/relrowsecurity/);
      expect(c).toMatch(/pg_trigger/);
      expect(c).toMatch(/patrimonio_ler_extra/);
      expect(c).toMatch(/information_schema\.columns/);
    });
    it("corre as funções de leitura sem escrever: os leitores recusam com ATV60, patrimonio_ler_extra não deixa o custo sair, e patrimonio_detalhes_aplicar recusa o que não serve ao tipo", () => {
      expect(c).toMatch(/patrimonio_dado_texto\(/);
      expect(c).toMatch(/patrimonio_dado_inteiro\(/);
      expect(c).toMatch(/patrimonio_dado_data\(/);
      expect(c).toMatch(/patrimonio_ler_extra\(/);
      expect(c).toMatch(/patrimonio_detalhes_aplicar\(/);
      // Nada de escrever na conferência: a chamada a patrimonio_detalhes_aplicar só leva dados que a recusam antes do UPDATE.
      expect(c).not.toMatch(/\bINSERT INTO\b/);
      expect(c).not.toMatch(/\bUPDATE public\./);
      expect(c).not.toMatch(/\bDELETE FROM\b/);
    });
    it("termina com NOTIFY pgrst e COMMIT", () => {
      expect(sql).toMatch(/NOTIFY pgrst, 'reload schema';/);
      expect(sql.indexOf("NOTIFY pgrst")).toBeLessThan(sql.lastIndexOf("COMMIT;"));
    });
  });

  describe("comentários", () => {
    it("tabelas, colunas e RPC novas têm COMMENT (quem lê o schema sabe o que cada uma é)", () => {
      for (const t of ["ativo_kit_peca", "ativo_prazo"]) expect(sql).toContain(`COMMENT ON TABLE public.${t} IS`);
      for (const c of ["marca", "modelo", "fornecedor_id", "garantia_ate", "codigo_antigo", "it_nome_pc", "horimetro_horas"]) expect(sql).toContain(`COMMENT ON COLUMN public.ativo.${c} IS`);
      for (const fn of RPC_NOVAS) expect(sql).toContain(`COMMENT ON FUNCTION public.${fn} IS`);
    });
  });
});
