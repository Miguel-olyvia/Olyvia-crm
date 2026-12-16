-- ==============================================================================
-- 20270163500000 — BMG-Services, F2f: sistemas de manutenção da ficha da lead — «a verificar na visita», sugestões,
--                  «+ Outro sistema» na lead e lista-padrão editável pela Direção
-- ==============================================================================
-- Aplicada na base RH (uetjghdkwbywbftedtth) pela rhq.ps1, com registo manual em schema_migrations (sem db push).
-- Pedido do utilizador (16/12/2026, aprovado). Desenho: vault/olyvia-edificios/f2f-sistemas-manutencao.md.
-- Depende de 20270163100000–120000 (F2b), 20270163200000 (F2c), 20270163300000 (F2d) e 202701634* (F2e, diagnóstico).
--
-- 1. «A verificar na visita»: a pergunta ligada à variável sistemas.existe (só essa) aceita um 3.º valor, "verificar", em
--    TODAS as versões (também na v1, que é imutável e a que as 14 leads estão presas). As respostas true/false ficam iguais.
--    «A verificar» conta como respondida na ficha, mas NÃO entra no orçamento nem vira equipamento: bmg_quest_linhas_lead
--    (os valores de cálculo) lê-o como false, por isso bmg_op_calcular, bmg_fechar_lead e bmg_op_proposta_conteudo ficam
--    iguais. Aparece como AVISO: bmg_op_bloqueios (código por_verificar, duro = false, a partir do Diagnóstico) e
--    bmg_quest_ficha (chave avisos, só quando há algum).
-- 2. Sugestões («provável»): regras em meta.sugerir de cada linha de sistema, no modelo de versões (rascunho → validada).
--    Sem a chave (versões anteriores à F2f, como a v1) valem as regras de fábrica (bmg_quest_sugerir_fabrica). Semeadas
--    no rascunho em curso. RPC bmg_quest_sistemas_sugestoes. Uma sugestão nunca é uma resposta.
-- 3. «+ Outro sistema» na lead: linhas da própria lead numa secção «linhas» (bmg_op_linhas + rotulo/grupo/meta), com as
--    mesmas colunas. Entram no cálculo e viram equipamentos no «Ganha» (bmg_quest_linhas_lead devolve-as a seguir às fixas).
-- 4. Lista-padrão editável: bmg_quest_guardar_linha gera a chave a partir do nome, valida o tipo de equipamento, o espaço e
--    as regras ao gravar (BMG122); as colunas e as secções do cálculo não se apagam (BMG120). RPC bmg_quest_sistemas_catalogo.
-- Funções existentes alteradas (CREATE OR REPLACE a partir do pg_get_functiondef() vivo no momento da aplicação; a migração
-- aborta se alguma tiver mudado — G4): bmg_quest_normalizar, bmg_quest_gravar, bmg_quest_responder, bmg_quest_linhas_lead,
-- bmg_quest_ficha, bmg_quest_ler_lead, bmg_quest_guardar_linha, bmg_quest_apagar, bmg_quest_validacao,
-- bmg_guardar_levantamento (a RPC antiga não apaga os «outros sistemas»), bmg_op_bloqueios.
-- Prova dentro da migração: fotografa todas as leads antes e depois, na mesma transação (ficha, ICP/SQL, bloqueios 0–10,
-- orçamento, cartão, linhas de cálculo, estados, conteúdo da proposta em curso) e aborta com uma única diferença.
-- Coluna nova (anulável) em bmg_op_linhas: rotulo, grupo, meta. Nenhuma permissão nova. Erros novos BMG120–BMG123.
-- Reversão: supabase/rascunhos/f2f/REVERTER-f2f.sql.
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção, a seguir à F2e.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
DECLARE
  r record;
BEGIN
  IF to_regprocedure('public.bmg_quest_ficha(uuid)') IS NULL OR to_regprocedure('public.bmg_diag_cond(uuid, uuid, jsonb)') IS NULL
     OR to_regprocedure('public.bmg_op_proposta_conteudo(uuid)') IS NULL OR to_regclass('public.bmg_op_problemas') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam a F2b/F2d/F2e (202701631*, 20270163300000, 202701634*).';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'bmg_op_linhas'
                AND column_name IN ('rotulo', 'grupo', 'meta'))
     OR to_regprocedure('public.bmg_quest_sistemas_sugestoes(uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'G2: esta migração já correu.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_op_respostas WHERE valor = '"verificar"'::jsonb) THEN
    RAISE EXCEPTION 'G3: já há respostas «verificar».';
  END IF;
  -- a definição viva tem de ser a que serviu de base (pg_get_functiondef no momento da preparação)
  FOR r IN SELECT * FROM (VALUES
      ('public.bmg_quest_normalizar(public.bmg_quest_perguntas, jsonb)', '70f567396af5492911395fd2fb9cb718'),
      ('public.bmg_quest_gravar(public.bmg_oportunidades, public.bmg_quest_perguntas, text, uuid, jsonb)', '6d7e2e49815d3118fd5d6db3ddf22381'),
      ('public.bmg_quest_responder(uuid, uuid, jsonb, text)', '8da0274882415987304ed45390d21eea'),
      ('public.bmg_quest_linhas_lead(uuid, text)', 'b53d53a3213115ad078c33753c11d936'),
      ('public.bmg_quest_ficha(uuid)', 'a6a90910fd5de97b032db7a04d1f1d22'),
      ('public.bmg_quest_ler_lead(uuid)', '1853a7d480319ac0e409d0018619b7f3'),
      ('public.bmg_quest_guardar_linha(uuid, jsonb)', 'd8695cac3b71520359eb49a834b331b5'),
      ('public.bmg_quest_apagar(uuid, text, uuid)', 'e9c5c5db81f00b1b672c839fc92ac2a3'),
      ('public.bmg_quest_validacao(uuid)', '76e1f8813ed48dbed11f4501508d2a18'),
      ('public.bmg_guardar_levantamento(uuid, jsonb)', '950a67fc64fdeb119dad7dd47ef230e4'),
      ('public.bmg_op_bloqueios(uuid, integer)', '84490dd549c0ccd51ce6c7f8cf6628e5')
    ) AS x(f, md5) LOOP
    IF to_regprocedure(r.f) IS NULL OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = to_regprocedure(r.f)) <> r.md5 THEN
      RAISE EXCEPTION 'G4: % mudou desde a preparação (ou não existe): refazer o diff antes de substituir.', r.f;
    END IF;
  END LOOP;
END;
$guardas$;

-- ==============================================================================
-- 0. Fotografia ANTES (funções atuais), para todas as leads
-- ==============================================================================
CREATE TEMP TABLE t_f2f_antes (oportunidade_id uuid PRIMARY KEY, r jsonb) ON COMMIT DROP;
CREATE TEMP TABLE t_f2f_depois (oportunidade_id uuid PRIMARY KEY, r jsonb) ON COMMIT DROP;
CREATE FUNCTION pg_temp.f2f_foto(p_op uuid) RETURNS jsonb LANGUAGE sql STABLE AS $f$
  SELECT jsonb_build_object(
    'ficha', public.bmg_op_ficha_itens(p_op),
    'icp', public.bmg_op_checklist_estado(p_op, 'icp'), 'sql', public.bmg_op_checklist_estado(p_op, 'sql'),
    'estados', public.bmg_quest_estados_json(p_op),
    'bloqueios', (SELECT jsonb_agg(public.bmg_op_bloqueios(p_op, k) ORDER BY k) FROM generate_series(0, 10) k),
    'calculo', public.bmg_op_calcular(p_op),
    'cartao', public.bmg_op_card_json(p_op),
    'linhas', (SELECT jsonb_object_agg(g, (SELECT coalesce(jsonb_agg(to_jsonb(l) ORDER BY l.ordem, l.linha_chave), '[]'::jsonb)
                                             FROM public.bmg_quest_linhas_lead(p_op, g) l))
                 FROM unnest(ARRAY['sistemas', 'zonas', 'fm_tarefas', 'fotos']) g),
    'proposta', (SELECT public.bmg_op_proposta_conteudo(p.id) FROM public.bmg_op_propostas p
                  WHERE p.oportunidade_id = p_op AND p.estado <> 'substituida' ORDER BY p.versao DESC LIMIT 1))
$f$;
INSERT INTO t_f2f_antes SELECT o.id, pg_temp.f2f_foto(o.id) FROM public.bmg_oportunidades o;

-- ==============================================================================
-- 1. «+ Outro sistema»: as linhas da lead numa secção de linhas fixas levam nome, área e meta
-- ==============================================================================
ALTER TABLE public.bmg_op_linhas
  ADD COLUMN rotulo text NULL CHECK (rotulo IS NULL OR length(btrim(rotulo)) BETWEEN 1 AND 150),
  ADD COLUMN grupo  text NULL CHECK (grupo IS NULL OR length(grupo) <= 80),
  ADD COLUMN meta   jsonb NULL CHECK (meta IS NULL OR jsonb_typeof(meta) = 'object');
COMMENT ON COLUMN public.bmg_op_linhas.rotulo IS
  'F2f: só nas linhas da lead numa secção «linhas» («+ Outro sistema»: piscina, painéis solares…). Nas repetíveis fica NULL.';
COMMENT ON COLUMN public.bmg_op_linhas.grupo IS 'F2f: a área do «outro sistema» (como bmg_quest_linhas.grupo).';
COMMENT ON COLUMN public.bmg_op_linhas.meta IS
  'F2f: {"equipamento_tipo", "espaco_tipo"} do «outro sistema» — o equipamento que a lead ganha cria (como bmg_quest_linhas.meta).';

-- ==============================================================================
-- 2. Auxiliares novas
-- ==============================================================================
-- A pergunta desta variável aceita o 3.º estado «verificar» (sim / não / a verificar na visita). Só sistemas.existe.
CREATE FUNCTION public.bmg_quest_aceita_verificar(p_variavel text)
RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  SELECT coalesce(p_variavel = 'sistemas.existe', false)
$function$;

-- O valor que o CÁLCULO lê: «verificar» = false (não entra no orçamento nem vira equipamento, tal como «não»).
CREATE FUNCTION public.bmg_quest_valor_calculo(p_variavel text, p_valor jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  SELECT CASE WHEN p_valor = '"verificar"'::jsonb AND public.bmg_quest_aceita_verificar(p_variavel) THEN 'false'::jsonb ELSE p_valor END
$function$;

-- Os sistemas da lead marcados «a verificar na visita» (visíveis), pela ordem do ecrã: ["Elevadores", "Piscina"].
CREATE FUNCTION public.bmg_quest_por_verificar(p_op uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT coalesce(jsonb_agg(coalesce(ql.rotulo, x.rotulo, r.linha_chave) ORDER BY coalesce(ql.ordem::integer, 1000 + x.ordem), r.linha_chave),
                  '[]'::jsonb)
    FROM public.bmg_op_respostas r
    JOIN public.bmg_quest_perguntas q ON q.id = r.pergunta_id
    LEFT JOIN public.bmg_quest_linhas ql ON r.linha_id IS NULL AND ql.seccao_id = q.seccao_id AND ql.chave = r.linha_chave
    LEFT JOIN public.bmg_op_linhas x ON x.id = r.linha_id
   WHERE r.oportunidade_id = p_op AND r.valor = '"verificar"'::jsonb
     AND q.versao_id = public.bmg_quest_versao_lead(p_op) AND public.bmg_quest_aceita_verificar(q.variavel)
     AND public.bmg_quest_visivel(p_op, q.id, r.linha_chave, r.linha_id,
                                  (SELECT o.servicos FROM public.bmg_oportunidades o WHERE o.id = p_op))
$function$;

-- «2 sistemas por verificar na visita (Elevadores e Piscina)»
CREATE FUNCTION public.bmg_quest_por_verificar_texto(p_lista jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  SELECT CASE WHEN jsonb_array_length(p_lista) = 1 THEN '1 sistema por verificar na visita'
              ELSE jsonb_array_length(p_lista) || ' sistemas por verificar na visita' END
         || ' (' || public.bmg_quest_lista(ARRAY(SELECT jsonb_array_elements_text(p_lista))) || ')'
$function$;

-- {avisos[], por_verificar[]} para a ficha, só quando há algum «a verificar» (senão {} — a ficha fica igual).
CREATE FUNCTION public.bmg_quest_ficha_avisos(p_op uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v jsonb := public.bmg_quest_por_verificar(p_op);
BEGIN
  IF jsonb_array_length(v) = 0 THEN RETURN '{}'::jsonb; END IF;
  RETURN jsonb_build_object('avisos', jsonb_build_array(public.bmg_quest_por_verificar_texto(v)), 'por_verificar', v);
END;
$function$;

-- Os tipos de equipamento e de espaço que a lead ganha pode criar (os CHECK de bmg_equipamentos.tipo e bmg_espacos.tipo).
CREATE FUNCTION public.bmg_quest_equip_tipos()
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  SELECT '[{"valor": "elevador", "rotulo": "Elevador"}, {"valor": "bomba_agua", "rotulo": "Bomba de água"},
           {"valor": "portao_garagem", "rotulo": "Portão de garagem"}, {"valor": "quadro_eletrico", "rotulo": "Quadro elétrico"},
           {"valor": "avac", "rotulo": "AVAC"}, {"valor": "extintores", "rotulo": "Extintores / incêndio"},
           {"valor": "grupo_gerador", "rotulo": "Grupo gerador"}, {"valor": "videoporteiro", "rotulo": "Videoporteiro / acessos"},
           {"valor": "outro", "rotulo": "Outro"}]'::jsonb
$function$;
CREATE FUNCTION public.bmg_quest_espaco_tipos()
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  SELECT '[{"valor": "cave", "rotulo": "Cave"}, {"valor": "rc", "rotulo": "R/C"}, {"valor": "piso", "rotulo": "Piso"},
           {"valor": "cobertura", "rotulo": "Cobertura"}, {"valor": "maquinas", "rotulo": "Casa das máquinas"},
           {"valor": "elevador", "rotulo": "Elevador"}, {"valor": "outro", "rotulo": "Outro"}]'::jsonb
$function$;

-- Uma chave livre na secção a partir do nome («Painéis solares» → paineis_solares; repetida → paineis_solares_2).
CREATE FUNCTION public.bmg_quest_chave_livre(p_seccao uuid, p_rotulo text)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  b text;
  k text;
  n integer := 1;
BEGIN
  b := btrim(regexp_replace(translate(lower(coalesce(p_rotulo, '')), 'áàâãäéèêëíìîïóòôõöúùûüçñ', 'aaaaaeeeeiiiiooooouuuucn'),
                            '[^a-z0-9]+', '_', 'g'), '_');
  IF b !~ '^[a-z]' THEN b := 's_' || b; END IF;
  b := rtrim(left(b, 34), '_');
  IF length(b) < 2 THEN b := 'sistema'; END IF;
  k := b;
  WHILE EXISTS (SELECT 1 FROM public.bmg_quest_linhas WHERE seccao_id = p_seccao AND chave = k) LOOP
    n := n + 1;
    k := b || '_' || n;
  END LOOP;
  RETURN k;
END;
$function$;

-- ------------------------------------------------------------------------------
-- Sugestões: regras («provável»)
-- ------------------------------------------------------------------------------
-- meta.sugerir de uma linha de sistema: {"modo": "alguma" (omissão) | "todas", "motivo": "texto opcional",
--   "condicoes": [ {"campo": "pisos|caves|fracoes_por_piso|modelo|nicho|nivel|estilo|zona", "op": "igual|diferente|maior|menor|em|contem|preenchida|vazia", "valor": …},
--                  {"servico": "S1|S2|S3|S4"},
--                  {"variavel": "oper.garagem_m2" | "pergunta": "chave", "linha": "…", "op": "igual|diferente|preenchida|vazia|contem|maior|menor", "valor": …} ]}
-- condicoes vazia = sugerir sempre. meta.sugerir = null = nunca. Sem a chave «sugerir» = as regras de fábrica.
CREATE FUNCTION public.bmg_quest_sugerir_fabrica()
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  SELECT '{
    "extintores": {"condicoes": [], "motivo": "Há extintores em praticamente todos os edifícios"},
    "quadros":    {"condicoes": [], "motivo": "Há quadros elétricos em praticamente todos os edifícios"},
    "elevadores": {"condicoes": [{"campo": "pisos", "op": "maior", "valor": 4}]},
    "hidro":      {"condicoes": [{"campo": "pisos", "op": "maior", "valor": 4}]},
    "ria":        {"condicoes": [{"campo": "pisos", "op": "maior", "valor": 8}]},
    "pt":         {"condicoes": [{"campo": "pisos", "op": "maior", "valor": 8}]},
    "esgoto":     {"condicoes": [{"campo": "caves", "op": "maior", "valor": 0}]},
    "portoes":    {"modo": "alguma", "condicoes": [{"campo": "caves", "op": "maior", "valor": 0},
                                                   {"variavel": "oper.garagem_m2", "op": "maior", "valor": 0}]},
    "chillers":   {"condicoes": [{"campo": "modelo", "op": "igual", "valor": "corporate"}]},
    "uta":        {"condicoes": [{"campo": "modelo", "op": "igual", "valor": "corporate"}]},
    "vrv":        {"condicoes": [{"campo": "modelo", "op": "igual", "valor": "corporate"}]},
    "sadi":       {"condicoes": [{"campo": "modelo", "op": "igual", "valor": "corporate"}]},
    "controlo":   {"modo": "alguma", "condicoes": [{"campo": "modelo", "op": "igual", "valor": "corporate"}, {"servico": "S4"}]},
    "gerador":    {"modo": "alguma", "condicoes": [{"campo": "nicho", "op": "em", "valor": ["Hotelaria", "Banca", "Seguradoras", "Embaixadas"]},
                                                   {"campo": "pisos", "op": "maior", "valor": 8}]},
    "ups":        {"condicoes": [{"campo": "nicho", "op": "em", "valor": ["Banca", "Seguradoras", "Embaixadas"]}]},
    "legionela":  {"condicoes": [{"campo": "nicho", "op": "em", "valor": ["Hotelaria", "Residências estudantes/sénior"]}]},
    "caldeiras":  {"condicoes": [{"campo": "nicho", "op": "em", "valor": ["Hotelaria", "Residências estudantes/sénior"]}]},
    "gas":        {"condicoes": [{"campo": "modelo", "op": "igual", "valor": "residencial"}]}
  }'::jsonb
$function$;

-- Os campos da lead que as regras podem ler (para o editor da Direção e para validar).
CREATE FUNCTION public.bmg_quest_sugerir_campos()
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  SELECT '[{"campo": "pisos", "rotulo": "Pisos", "tipo": "numero"},
           {"campo": "caves", "rotulo": "Caves", "tipo": "numero"},
           {"campo": "fracoes_por_piso", "rotulo": "Frações por piso", "tipo": "numero"},
           {"campo": "modelo", "rotulo": "Modelo", "tipo": "texto", "valores": ["corporate", "residencial"]},
           {"campo": "nicho", "rotulo": "Nicho", "tipo": "texto"},
           {"campo": "nivel", "rotulo": "Nível", "tipo": "texto", "valores": ["Standard", "Premium", "Luxury"]},
           {"campo": "estilo", "rotulo": "Estilo", "tipo": "texto", "valores": ["azulejo", "pombalino", "moderno", "vidro"]},
           {"campo": "zona", "rotulo": "Zona", "tipo": "texto"}]'::jsonb
$function$;

-- A regra que vale para uma linha: {regra, origem: 'versao' (meta.sugerir, mesmo que null) | 'fabrica' | null}.
CREATE FUNCTION public.bmg_quest_sugerir_regra(p_meta jsonb, p_chave text)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  SELECT CASE WHEN coalesce(p_meta, '{}'::jsonb) ? 'sugerir'
              THEN jsonb_build_object('regra', p_meta -> 'sugerir', 'origem', 'versao')
              WHEN public.bmg_quest_sugerir_fabrica() ? p_chave
              THEN jsonb_build_object('regra', public.bmg_quest_sugerir_fabrica() -> p_chave, 'origem', 'fabrica')
              ELSE jsonb_build_object('regra', NULL, 'origem', NULL) END
$function$;

-- Problemas de forma de uma regra (vazio = válida). As perguntas referidas têm de existir na versão p_versao.
CREATE FUNCTION public.bmg_quest_sugerir_problemas(p_versao uuid, p_regra jsonb)
RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  pr text[] := '{}';
  k text;
  c jsonb;
  v_op text;
  v_campo jsonb;
  q record;
  n integer;
BEGIN
  IF p_regra IS NULL OR jsonb_typeof(p_regra) = 'null' THEN RETURN pr; END IF;
  IF jsonb_typeof(p_regra) <> 'object' THEN RETURN ARRAY['a regra tem de ser um objeto']; END IF;
  FOR k IN SELECT jsonb_object_keys(p_regra) LOOP
    IF k NOT IN ('modo', 'condicoes', 'motivo') THEN pr := pr || ('chave desconhecida na regra: ' || k); END IF;
  END LOOP;
  IF p_regra ? 'modo' AND NOT (p_regra ->> 'modo' = ANY (ARRAY['alguma', 'todas'])) THEN
    pr := pr || 'o modo tem de ser «alguma» ou «todas»'::text;
  END IF;
  IF p_regra ? 'motivo' AND (jsonb_typeof(p_regra -> 'motivo') NOT IN ('string', 'null') OR length(p_regra ->> 'motivo') > 200) THEN
    pr := pr || 'o motivo é um texto até 200 carateres'::text;
  END IF;
  IF jsonb_typeof(p_regra -> 'condicoes') IS DISTINCT FROM 'array' THEN
    RETURN pr || 'faltam as condições (lista; vazia = sugerir sempre)'::text;
  END IF;
  IF jsonb_array_length(p_regra -> 'condicoes') > 10 THEN pr := pr || 'no máximo 10 condições'::text; END IF;
  FOR c IN SELECT x FROM jsonb_array_elements(p_regra -> 'condicoes') x LOOP
    IF jsonb_typeof(c) <> 'object' THEN pr := pr || 'cada condição é um objeto'::text; CONTINUE; END IF;
    n := (c ? 'campo')::integer + (c ? 'servico')::integer + (c ? 'variavel' OR c ? 'pergunta')::integer;
    IF n <> 1 THEN pr := pr || 'cada condição tem um (e só um) de: campo, servico, variavel/pergunta'::text; CONTINUE; END IF;
    v_op := coalesce(c ->> 'op', 'igual');
    IF c ? 'servico' THEN
      IF NOT (c ->> 'servico' = ANY (ARRAY['S1', 'S2', 'S3', 'S4'])) THEN pr := pr || 'servico só aceita S1, S2, S3 e S4'::text; END IF;
    ELSIF c ? 'campo' THEN
      SELECT x INTO v_campo FROM jsonb_array_elements(public.bmg_quest_sugerir_campos()) x WHERE x ->> 'campo' = c ->> 'campo';
      IF v_campo IS NULL THEN pr := pr || ('campo desconhecido: ' || coalesce(c ->> 'campo', '?')); CONTINUE; END IF;
      IF NOT (v_op = ANY (ARRAY['igual', 'diferente', 'maior', 'menor', 'em', 'contem', 'preenchida', 'vazia'])) THEN
        pr := pr || ('operador inválido: ' || v_op);
      ELSIF v_op IN ('maior', 'menor') AND (v_campo ->> 'tipo' <> 'numero' OR jsonb_typeof(c -> 'valor') IS DISTINCT FROM 'number') THEN
        pr := pr || ('«maior»/«menor» só em campos numéricos, com um número (' || (c ->> 'campo') || ')');
      ELSIF v_op = 'em' AND (jsonb_typeof(c -> 'valor') IS DISTINCT FROM 'array' OR jsonb_array_length(c -> 'valor') = 0) THEN
        pr := pr || ('«em» pede uma lista de valores (' || (c ->> 'campo') || ')');
      ELSIF v_op IN ('igual', 'diferente', 'contem') AND jsonb_typeof(c -> 'valor') NOT IN ('string', 'number') THEN
        pr := pr || ('falta o valor (' || (c ->> 'campo') || ')');
      END IF;
    ELSE
      IF NOT (v_op = ANY (ARRAY['igual', 'diferente', 'preenchida', 'vazia', 'contem', 'maior', 'menor'])) THEN
        pr := pr || ('operador inválido: ' || v_op);
      ELSIF v_op IN ('igual', 'diferente', 'contem', 'maior', 'menor') AND NOT c ? 'valor' THEN
        pr := pr || ('falta o valor na condição sobre ' || coalesce(c ->> 'variavel', c ->> 'pergunta'));
      ELSIF v_op IN ('maior', 'menor') AND jsonb_typeof(c -> 'valor') <> 'number' THEN
        pr := pr || ('«maior»/«menor» pedem um número (' || coalesce(c ->> 'variavel', c ->> 'pergunta') || ')');
      END IF;
      SELECT p.id, s.modo, s.id AS sid INTO q FROM public.bmg_quest_perguntas p JOIN public.bmg_quest_seccoes s ON s.id = p.seccao_id
       WHERE p.versao_id = p_versao
         AND ((c ? 'variavel' AND p.variavel = c ->> 'variavel') OR (NOT c ? 'variavel' AND p.chave = c ->> 'pergunta'))
       LIMIT 1;
      IF NOT FOUND THEN
        pr := pr || ('a pergunta ' || coalesce(c ->> 'variavel', c ->> 'pergunta') || ' não existe nesta versão do questionário');
      ELSIF c ? 'linha' AND (q.modo <> 'linhas' OR NOT EXISTS (SELECT 1 FROM public.bmg_quest_linhas y WHERE y.seccao_id = q.sid AND y.chave = c ->> 'linha')) THEN
        pr := pr || ('a linha ' || (c ->> 'linha') || ' não existe em ' || coalesce(c ->> 'variavel', c ->> 'pergunta'));
      END IF;
    END IF;
  END LOOP;
  RETURN pr;
END;
$function$;

-- Aplica uma regra a uma lead: {aplica, motivos[]}. As condições sobre respostas leem a versão do questionário da lead e
-- só contam respostas visíveis (bmg_diag_cond, a mesma leitura das sugestões do diagnóstico).
CREATE FUNCTION public.bmg_quest_sugerir_avaliar(p_op uuid, p_regra jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  v_versao uuid;
  c jsonb;
  v_op text;
  w jsonb;
  v_txt text;
  v_num numeric;
  v_rot text;
  v_mot text;
  m text[] := '{}';
  v_todas boolean;
  v_n integer := 0;
  v_ok boolean;
BEGIN
  IF p_regra IS NULL OR jsonb_typeof(p_regra) <> 'object' OR jsonb_typeof(p_regra -> 'condicoes') IS DISTINCT FROM 'array' THEN
    RETURN jsonb_build_object('aplica', false, 'motivos', '[]'::jsonb);
  END IF;
  SELECT * INTO o FROM public.bmg_oportunidades WHERE id = p_op;
  IF NOT FOUND THEN RETURN jsonb_build_object('aplica', false, 'motivos', '[]'::jsonb); END IF;
  IF jsonb_array_length(p_regra -> 'condicoes') = 0 THEN
    RETURN jsonb_build_object('aplica', true, 'motivos', jsonb_build_array(coalesce(nullif(btrim(p_regra ->> 'motivo'), ''), 'Habitual em qualquer edifício')));
  END IF;
  v_todas := coalesce(p_regra ->> 'modo', 'alguma') = 'todas';
  v_versao := public.bmg_quest_versao_lead(p_op);
  FOR c IN SELECT x FROM jsonb_array_elements(p_regra -> 'condicoes') x LOOP
    v_mot := NULL;
    v_op := coalesce(c ->> 'op', 'igual');
    w := c -> 'valor';
    IF c ? 'servico' THEN
      IF c ->> 'servico' = 'S1' OR c ->> 'servico' = ANY (coalesce(o.servicos, '{}'::text[])) THEN
        v_mot := 'Serviço pedido: ' || (c ->> 'servico');
      END IF;
    ELSIF c ? 'campo' THEN
      v_txt := CASE c ->> 'campo' WHEN 'pisos' THEN o.pisos::text WHEN 'caves' THEN o.caves::text
                                  WHEN 'fracoes_por_piso' THEN o.fracoes_por_piso::text WHEN 'modelo' THEN o.modelo
                                  WHEN 'nicho' THEN o.nicho WHEN 'nivel' THEN o.nivel WHEN 'estilo' THEN o.estilo
                                  WHEN 'zona' THEN o.zona END;
      v_rot := coalesce((SELECT x ->> 'rotulo' FROM jsonb_array_elements(public.bmg_quest_sugerir_campos()) x
                          WHERE x ->> 'campo' = c ->> 'campo'), c ->> 'campo');
      v_num := CASE WHEN v_txt ~ '^-?[0-9]+(\.[0-9]+)?$' THEN v_txt::numeric END;
      v_ok := CASE v_op
           WHEN 'igual'      THEN v_txt IS NOT NULL AND lower(v_txt) = lower(w #>> '{}')
           WHEN 'diferente'  THEN v_txt IS NULL OR lower(v_txt) <> lower(w #>> '{}')
           WHEN 'maior'      THEN v_num IS NOT NULL AND jsonb_typeof(w) = 'number' AND v_num > (w #>> '{}')::numeric
           WHEN 'menor'      THEN v_num IS NOT NULL AND jsonb_typeof(w) = 'number' AND v_num < (w #>> '{}')::numeric
           WHEN 'em'         THEN v_txt IS NOT NULL AND jsonb_typeof(w) = 'array'
                                  AND EXISTS (SELECT 1 FROM jsonb_array_elements_text(w) y WHERE lower(btrim(y)) = lower(btrim(v_txt)))
           WHEN 'contem'     THEN v_txt IS NOT NULL AND position(lower(w #>> '{}') IN lower(v_txt)) > 0
           WHEN 'preenchida' THEN nullif(btrim(v_txt), '') IS NOT NULL
           WHEN 'vazia'      THEN nullif(btrim(v_txt), '') IS NULL
           ELSE false END;
      IF v_ok THEN
        v_mot := v_rot || CASE v_op WHEN 'maior' THEN ' > ' || (w #>> '{}') WHEN 'menor' THEN ' < ' || (w #>> '{}')
                                    WHEN 'diferente' THEN ' ≠ ' || (w #>> '{}') WHEN 'preenchida' THEN ' preenchido'
                                    WHEN 'vazia' THEN ' por preencher' ELSE ': ' || v_txt END;
      END IF;
    ELSE
      v_mot := public.bmg_diag_cond(p_op, v_versao, c);
    END IF;
    IF v_mot IS NOT NULL THEN
      v_n := v_n + 1;
      m := m || v_mot;
    ELSIF v_todas THEN
      RETURN jsonb_build_object('aplica', false, 'motivos', '[]'::jsonb);
    END IF;
  END LOOP;
  IF v_n = 0 THEN RETURN jsonb_build_object('aplica', false, 'motivos', '[]'::jsonb); END IF;
  IF nullif(btrim(p_regra ->> 'motivo'), '') IS NOT NULL THEN m := (p_regra ->> 'motivo') || m; END IF;
  RETURN jsonb_build_object('aplica', true, 'motivos', to_jsonb(m));
END;
$function$;

-- A meta de uma linha fixa ao gravar (bmg_quest_guardar_linha). Na secção dos sistemas: tipo de equipamento (omissão
-- «outro»), espaço e regras de sugestão validados (BMG122). Nas outras secções de linhas fica como veio.
CREATE FUNCTION public.bmg_quest_linha_meta(p_seccao uuid, p_meta jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_versao uuid;
  m jsonb := coalesce(p_meta, '{}'::jsonb);
  pr text[];
BEGIN
  IF jsonb_typeof(m) <> 'object' THEN RAISE EXCEPTION 'BMG005: meta tem de ser um objeto.' USING ERRCODE = '22023'; END IF;
  SELECT versao_id INTO v_versao FROM public.bmg_quest_seccoes WHERE id = p_seccao;
  IF p_seccao IS DISTINCT FROM public.bmg_quest_seccao_grupo(v_versao, 'sistemas') THEN RETURN m; END IF;
  IF nullif(m ->> 'equipamento_tipo', '') IS NULL THEN m := m || '{"equipamento_tipo": "outro"}'::jsonb; END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.bmg_quest_equip_tipos()) x WHERE x ->> 'valor' = m ->> 'equipamento_tipo') THEN
    RAISE EXCEPTION 'BMG122: Tipo de equipamento inválido: %.', m ->> 'equipamento_tipo' USING ERRCODE = '22023';
  END IF;
  IF nullif(m ->> 'espaco_tipo', '') IS NULL THEN
    m := m || '{"espaco_tipo": null}'::jsonb;
  ELSIF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.bmg_quest_espaco_tipos()) x WHERE x ->> 'valor' = m ->> 'espaco_tipo') THEN
    RAISE EXCEPTION 'BMG122: Espaço inválido: %.', m ->> 'espaco_tipo' USING ERRCODE = '22023';
  END IF;
  pr := public.bmg_quest_sugerir_problemas(v_versao, m -> 'sugerir');
  IF cardinality(pr) > 0 THEN
    RAISE EXCEPTION 'BMG122: Regra de sugestão inválida: %.', array_to_string(pr, ' · ') USING ERRCODE = '22023';
  END IF;
  RETURN m;
END;
$function$;

-- ==============================================================================
-- 3. Funções existentes (CREATE OR REPLACE a partir do pg_get_functiondef vivo; assinaturas, retornos e privilégios iguais)
-- ==============================================================================
-- public.bmg_quest_normalizar(public.bmg_quest_perguntas, jsonb)
CREATE OR REPLACE FUNCTION public.bmg_quest_normalizar(p_q bmg_quest_perguntas, p_valor jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
DECLARE
  t text := jsonb_typeof(p_valor);
  s text;
  n numeric;
  d date;
  o jsonb;
  a jsonb := '[]'::jsonb;
  e jsonb;
  v_cam text; v_leg text;
BEGIN
  IF p_valor IS NULL OR t = 'null' THEN RETURN NULL; END IF;
  IF t IN ('string', 'number', 'boolean') THEN s := btrim(p_valor #>> '{}'); END IF;
  IF p_q.tipo NOT IN ('escolha_multipla', 'foto') AND t IN ('object', 'array') THEN
    RAISE EXCEPTION 'BMG005: %: valor inválido.', p_q.rotulo USING ERRCODE = '22023';
  END IF;
  IF t = 'string' AND s = '' AND p_q.tipo <> 'foto' THEN RETURN NULL; END IF;

  CASE p_q.tipo
  WHEN 'sim_nao' THEN
    IF t = 'boolean' THEN RETURN p_valor; END IF;
    IF lower(s) IN ('sim', 's', 'true', 't', 'yes', 'y', 'on', '1') THEN RETURN 'true'::jsonb; END IF;
    IF lower(s) IN ('nao', 'não', 'n', 'false', 'f', 'no', 'off', '0') THEN RETURN 'false'::jsonb; END IF;
    -- F2f: 3.º estado «a verificar na visita», só na pergunta de sistemas.existe
    IF public.bmg_quest_aceita_verificar(p_q.variavel)
       AND lower(s) IN ('verificar', 'a verificar', 'a_verificar', 'por verificar', 'por_verificar', '?') THEN
      RETURN '"verificar"'::jsonb;
    END IF;
    RAISE EXCEPTION 'BMG005: %: responda sim ou não.', p_q.rotulo USING ERRCODE = '22023';
  WHEN 'numero' THEN
    IF t = 'boolean' THEN RAISE EXCEPTION 'BMG005: %: tem de ser um número.', p_q.rotulo USING ERRCODE = '22023'; END IF;
    IF t = 'string' AND s ~ '^-?[0-9]*,[0-9]+$' THEN s := replace(s, ',', '.'); END IF;   -- vírgula decimal
    BEGIN
      n := s::numeric;
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'BMG005: %: tem de ser um número.', p_q.rotulo USING ERRCODE = '22023';
    END;
    IF p_q.decimais IS NOT NULL THEN n := round(n, p_q.decimais); END IF;
    IF (p_q.minimo IS NOT NULL AND n < p_q.minimo) OR (p_q.maximo IS NOT NULL AND n > p_q.maximo) THEN
      RAISE EXCEPTION 'BMG005: %: tem de estar entre % e %.', p_q.rotulo, coalesce(p_q.minimo::text, '—'), coalesce(p_q.maximo::text, '—')
        USING ERRCODE = '22023';
    END IF;
    RETURN to_jsonb(n);
  WHEN 'texto', 'texto_longo' THEN
    IF length(s) > coalesce(p_q.maximo, 4000) THEN
      RAISE EXCEPTION 'BMG005: %: no máximo % carateres.', p_q.rotulo, coalesce(p_q.maximo, 4000)::integer USING ERRCODE = '22023';
    END IF;
    RETURN to_jsonb(s);
  WHEN 'data' THEN
    BEGIN
      d := s::date;
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'BMG005: %: data inválida (AAAA-MM-DD).', p_q.rotulo USING ERRCODE = '22023';
    END;
    RETURN to_jsonb(to_char(d, 'YYYY-MM-DD'));
  WHEN 'escolha_unica' THEN
    SELECT x INTO o FROM jsonb_array_elements(coalesce(p_q.opcoes, '[]'::jsonb)) x
     WHERE lower(x -> 'valor' #>> '{}') = lower(s) LIMIT 1;
    IF o IS NULL AND s ~ '^-?[0-9]+(\.[0-9]+)?$' THEN
      SELECT x INTO o FROM jsonb_array_elements(coalesce(p_q.opcoes, '[]'::jsonb)) x
       WHERE jsonb_typeof(x -> 'valor') = 'number' AND (x ->> 'valor')::numeric = round(s::numeric) LIMIT 1;
    END IF;
    IF o IS NULL THEN RAISE EXCEPTION 'BMG005: %: opção inválida.', p_q.rotulo USING ERRCODE = '22023'; END IF;
    RETURN o -> 'valor';
  WHEN 'escolha_multipla' THEN
    IF t <> 'array' THEN RAISE EXCEPTION 'BMG005: %: tem de ser uma lista de opções.', p_q.rotulo USING ERRCODE = '22023'; END IF;
    FOR e IN SELECT * FROM jsonb_array_elements(p_valor) LOOP
      SELECT x INTO o FROM jsonb_array_elements(coalesce(p_q.opcoes, '[]'::jsonb)) x
       WHERE lower(x -> 'valor' #>> '{}') = lower(e #>> '{}') LIMIT 1;
      IF o IS NULL THEN RAISE EXCEPTION 'BMG005: %: opção inválida.', p_q.rotulo USING ERRCODE = '22023'; END IF;
    END LOOP;
    -- pela ordem das opções, sem repetidos
    SELECT coalesce(jsonb_agg(x -> 'valor' ORDER BY k), '[]'::jsonb) INTO a
      FROM jsonb_array_elements(coalesce(p_q.opcoes, '[]'::jsonb)) WITH ORDINALITY AS t2(x, k)
     WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(p_valor) y WHERE lower(y #>> '{}') = lower(x -> 'valor' #>> '{}'));
    RETURN CASE WHEN jsonb_array_length(a) = 0 THEN NULL ELSE a END;
  WHEN 'foto' THEN
    IF t <> 'object' THEN RAISE EXCEPTION 'BMG005: %: {caminho, legenda}.', p_q.rotulo USING ERRCODE = '22023'; END IF;
    v_leg := nullif(btrim(p_valor ->> 'legenda'), '');
    v_cam := nullif(btrim(p_valor ->> 'caminho'), '');
    IF v_leg IS NULL THEN RAISE EXCEPTION 'BMG005: cada fotografia precisa de legenda.' USING ERRCODE = '22023'; END IF;
    IF length(v_leg) > coalesce(p_q.maximo, 300) OR coalesce(length(v_cam), 0) > 500 THEN
      RAISE EXCEPTION 'BMG005: %: legenda ou caminho demasiado longos.', p_q.rotulo USING ERRCODE = '22023';
    END IF;
    RETURN jsonb_build_object('caminho', v_cam, 'legenda', v_leg);
  ELSE
    RAISE EXCEPTION 'BMG005: tipo de pergunta desconhecido.' USING ERRCODE = '22023';
  END CASE;
END;
$function$;

-- public.bmg_quest_gravar(public.bmg_oportunidades, public.bmg_quest_perguntas, text, uuid, jsonb)
CREATE OR REPLACE FUNCTION public.bmg_quest_gravar(p_op bmg_oportunidades, p_q bmg_quest_perguntas, p_linha_chave text, p_linha_id uuid, p_valor jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_modo text;
  v jsonb;
  v_lc text := coalesce(p_linha_chave, '');
BEGIN
  IF p_q.versao_id IS DISTINCT FROM public.bmg_quest_versao_lead(p_op.id)
     OR NOT EXISTS (SELECT 1 FROM public.bmg_op_questionario WHERE oportunidade_id = p_op.id AND versao_id = p_q.versao_id) THEN
    RAISE EXCEPTION 'BMG105: A pergunta não é da versão do questionário desta lead.' USING ERRCODE = '22023';
  END IF;
  SELECT modo INTO v_modo FROM public.bmg_quest_seccoes WHERE id = p_q.seccao_id;
  IF v_modo = 'simples' AND (v_lc <> '' OR p_linha_id IS NOT NULL)
     OR v_modo = 'linhas' AND NOT (
          (p_linha_id IS NULL AND EXISTS (SELECT 1 FROM public.bmg_quest_linhas WHERE seccao_id = p_q.seccao_id AND chave = v_lc))
          -- F2f: «+ Outro sistema» da própria lead (bmg_op_linhas nesta secção de linhas)
          OR (v_lc = '' AND p_linha_id IS NOT NULL
              AND EXISTS (SELECT 1 FROM public.bmg_op_linhas WHERE id = p_linha_id AND oportunidade_id = p_op.id
                                                               AND seccao_id = p_q.seccao_id)))
     OR v_modo = 'repetivel' AND (v_lc <> '' OR p_linha_id IS NULL
                                  OR NOT EXISTS (SELECT 1 FROM public.bmg_op_linhas WHERE id = p_linha_id AND oportunidade_id = p_op.id
                                                                                       AND seccao_id = p_q.seccao_id)) THEN
    RAISE EXCEPTION 'BMG105: Linha inválida para a pergunta «%».', p_q.rotulo USING ERRCODE = '22023';
  END IF;
  v := public.bmg_quest_normalizar(p_q, p_valor);
  IF v IS NULL THEN
    DELETE FROM public.bmg_op_respostas
     WHERE oportunidade_id = p_op.id AND pergunta_id = p_q.id AND linha_chave = v_lc AND linha_id IS NOT DISTINCT FROM p_linha_id;
    RETURN NULL;
  END IF;
  INSERT INTO public.bmg_op_respostas AS r (oportunidade_id, organization_id, versao_id, pergunta_id, linha_chave, linha_id, valor,
                                            so_custos, por, demo)
  VALUES (p_op.id, p_op.organization_id, p_q.versao_id, p_q.id, v_lc, p_linha_id, v, p_q.so_custos, auth.uid(), p_op.demo)
  ON CONFLICT ON CONSTRAINT bmg_op_respostas_uq DO UPDATE
     SET valor = EXCLUDED.valor, respondida_em = now(), por = EXCLUDED.por
   WHERE r.valor IS DISTINCT FROM EXCLUDED.valor;
  RETURN v;
END;
$function$;

-- public.bmg_quest_responder(uuid, uuid, jsonb, text)
CREATE OR REPLACE FUNCTION public.bmg_quest_responder(p_id uuid, p_pergunta uuid, p_valor jsonb, p_linha text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  q public.bmg_quest_perguntas%ROWTYPE;
  s public.bmg_quest_seccoes%ROWTYPE;
  v_versao uuid;
  v_lc text := '';
  v_li uuid;
  v jsonb;
  v_antes text;
  v_depois text;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.editar', 'responder ao questionário da lead');
  v_versao := public.bmg_quest_fixar(o);
  SELECT * INTO q FROM public.bmg_quest_perguntas WHERE id = p_pergunta AND versao_id = v_versao;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'BMG105: A pergunta não é da versão do questionário desta lead.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO s FROM public.bmg_quest_seccoes WHERE id = q.seccao_id;
  PERFORM public.bmg_op_exigir_aberta(o, s.questionario = 'levantamento');
  IF q.so_custos AND NOT (public.bmg_pode('bmg.custos.ver', o.organization_id) OR public.bmg_pode('bmg.metodo.ver', o.organization_id)) THEN
    RAISE EXCEPTION 'BMG106: Esta resposta é um custo: só quem vê custos a preenche.' USING ERRCODE = '42501';
  END IF;
  IF s.modo = 'linhas' THEN
    -- F2f: um «outro sistema» da lead vem pelo id (uuid); as linhas fixas pela chave
    IF p_linha ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      v_li := p_linha::uuid;
    ELSE
      v_lc := coalesce(p_linha, '');
    END IF;
  ELSIF s.modo = 'repetivel' THEN
    BEGIN
      v_li := p_linha::uuid;
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'BMG105: Linha inválida para a pergunta «%».', q.rotulo USING ERRCODE = '22023';
    END;
  ELSIF nullif(p_linha, '') IS NOT NULL THEN
    RAISE EXCEPTION 'BMG105: Esta pergunta não tem linhas.' USING ERRCODE = '22023';
  END IF;
  v_antes := public.bmg_quest_estado(o.id, s.questionario);
  v := public.bmg_quest_gravar(o, q, v_lc, v_li, p_valor);
  v_depois := public.bmg_quest_estado(o.id, s.questionario);
  IF v_depois IS DISTINCT FROM v_antes THEN
    PERFORM public.bmg_op_hist(o.id, CASE s.questionario WHEN 'levantamento' THEN 'levantamento' WHEN 'diagnostico' THEN 'editada' ELSE 'checklist' END,
      CASE s.questionario WHEN 'icp' THEN 'Filtro ICP: ' WHEN 'sql' THEN 'Critérios SQL: ' WHEN 'levantamento' THEN 'Ficha de levantamento: '
                          ELSE 'Diagnóstico: ' END
      || CASE v_depois WHEN 'ok' THEN 'completo' WHEN 'falha' THEN 'com resposta «não»' ELSE 'por completar' END);
  END IF;
  RETURN jsonb_build_object('pergunta_id', q.id, 'linha', nullif(coalesce(v_li::text, v_lc), ''), 'valor', v,
                            'estados', public.bmg_quest_estados_json(o.id));
END;
$function$;

-- public.bmg_quest_linhas_lead(uuid, text)
CREATE OR REPLACE FUNCTION public.bmg_quest_linhas_lead(p_op uuid, p_grupo text)
 RETURNS TABLE(linha_id uuid, linha_chave text, ordem integer, rotulo text, grupo text, meta jsonb, valores jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_sec uuid := public.bmg_quest_seccao_grupo(public.bmg_quest_versao_lead(p_op), p_grupo);
  v_modo text;
BEGIN
  IF v_sec IS NULL THEN RETURN; END IF;
  SELECT modo INTO v_modo FROM public.bmg_quest_seccoes WHERE id = v_sec;
  IF v_modo = 'linhas' THEN
    -- F2f: as linhas fixas da versão e, a seguir (ordem 1000+), os «outros sistemas» da lead (bmg_op_linhas nesta secção).
    -- São os valores do CÁLCULO: «a verificar» (sistemas.existe) lê-se false — não entra no orçamento nem vira equipamento.
    RETURN QUERY
      SELECT t.lid, t.lch, t.ord, t.rot, t.grp, t.met, t.val FROM (
        SELECT NULL::uuid AS lid, ql.chave AS lch, ql.ordem::integer AS ord, ql.rotulo AS rot, ql.grupo AS grp, ql.meta AS met,
               coalesce((SELECT jsonb_object_agg(q.variavel, public.bmg_quest_valor_calculo(q.variavel, r.valor))
                           FROM public.bmg_quest_perguntas q
                           JOIN public.bmg_op_respostas r ON r.pergunta_id = q.id AND r.oportunidade_id = p_op
                                                         AND r.linha_chave = ql.chave AND r.linha_id IS NULL
                          WHERE q.seccao_id = v_sec AND q.variavel IS NOT NULL), '{}'::jsonb) AS val
          FROM public.bmg_quest_linhas ql WHERE ql.seccao_id = v_sec
        UNION ALL
        SELECT x.id, NULL::text, 1000 + x.ordem, x.rotulo, x.grupo, coalesce(x.meta, '{}'::jsonb),
               coalesce((SELECT jsonb_object_agg(q.variavel, public.bmg_quest_valor_calculo(q.variavel, r.valor))
                           FROM public.bmg_quest_perguntas q
                           JOIN public.bmg_op_respostas r ON r.pergunta_id = q.id AND r.oportunidade_id = p_op
                                                         AND r.linha_chave = '' AND r.linha_id = x.id
                          WHERE q.seccao_id = v_sec AND q.variavel IS NOT NULL), '{}'::jsonb)
          FROM public.bmg_op_linhas x WHERE x.oportunidade_id = p_op AND x.seccao_id = v_sec) t
      ORDER BY t.ord;
  ELSE
    RETURN QUERY
      SELECT l.id, NULL::text, l.ordem::integer, NULL::text, NULL::text, '{}'::jsonb,
             coalesce((SELECT jsonb_object_agg(q.variavel, r.valor) FROM public.bmg_quest_perguntas q
                         JOIN public.bmg_op_respostas r ON r.pergunta_id = q.id AND r.oportunidade_id = p_op AND r.linha_id = l.id
                        WHERE q.seccao_id = v_sec AND q.variavel IS NOT NULL), '{}'::jsonb)
        FROM public.bmg_op_linhas l WHERE l.oportunidade_id = p_op AND l.seccao_id = v_sec ORDER BY l.ordem;
  END IF;
END;
$function$;

-- public.bmg_quest_ficha(uuid)
CREATE OR REPLACE FUNCTION public.bmg_quest_ficha(p_op uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_versao uuid := public.bmg_quest_versao_lead(p_op);
  v_serv text[];
  it jsonb := '[]'::jsonb;
  s record;
  q record;
  l record;
  r record;
  v_ok boolean;
  v_n integer;
  v_k integer;
BEGIN
  SELECT o.servicos INTO v_serv FROM public.bmg_oportunidades o WHERE o.id = p_op;
  FOR s IN SELECT * FROM public.bmg_quest_seccoes WHERE versao_id = v_versao AND questionario = 'levantamento' ORDER BY ordem LOOP
    IF NOT public.bmg_quest_cond(p_op, v_versao, s.visivel_se, v_serv, NULL, '', NULL) THEN CONTINUE; END IF;
    IF s.modo = 'simples' THEN
      FOR q IN SELECT * FROM public.bmg_quest_perguntas WHERE seccao_id = s.id AND papel_gate = 'ficha' ORDER BY ordem LOOP
        IF NOT public.bmg_quest_visivel(p_op, q.id, '', NULL, v_serv) THEN CONTINUE; END IF;
        it := it || jsonb_build_object('item', coalesce(q.rotulo_item, q.rotulo),
                                       'ok', public.bmg_quest_ok(q.tipo, q.papel_gate, q.exige_positivo, public.bmg_quest_valor(p_op, q.id, '', NULL)),
                                       'separador', s.separador);
      END LOOP;
    ELSIF NOT EXISTS (SELECT 1 FROM public.bmg_quest_perguntas WHERE seccao_id = s.id AND papel_gate = 'ficha') THEN
      CONTINUE;
    ELSIF s.modo = 'repetivel' THEN
      v_ok := EXISTS (SELECT 1 FROM public.bmg_op_linhas x WHERE x.oportunidade_id = p_op AND x.seccao_id = s.id);
      IF v_ok THEN
        <<linhas>>
        FOR r IN SELECT x.id FROM public.bmg_op_linhas x WHERE x.oportunidade_id = p_op AND x.seccao_id = s.id ORDER BY x.ordem LOOP
          FOR q IN SELECT * FROM public.bmg_quest_perguntas WHERE seccao_id = s.id AND papel_gate = 'ficha' ORDER BY ordem LOOP
            IF public.bmg_quest_visivel(p_op, q.id, '', r.id, v_serv)
               AND NOT public.bmg_quest_ok(q.tipo, q.papel_gate, q.exige_positivo, public.bmg_quest_valor(p_op, q.id, '', r.id)) THEN
              v_ok := false;
              EXIT linhas;
            END IF;
          END LOOP;
        END LOOP;
      END IF;
      it := it || jsonb_build_object('item', coalesce(s.rotulo_item, s.titulo), 'ok', v_ok, 'separador', s.separador);
    ELSE   -- linhas fixas: um item por linha
      -- F2f: e um por cada «outro sistema» da lead (bmg_op_linhas nesta secção), a seguir às linhas fixas
      FOR l IN SELECT y.chave, NULL::uuid AS lid, y.rotulo, y.ordem::integer AS ordem FROM public.bmg_quest_linhas y WHERE y.seccao_id = s.id
               UNION ALL
               SELECT ''::text, x.id, x.rotulo, 1000 + x.ordem FROM public.bmg_op_linhas x
                WHERE x.oportunidade_id = p_op AND x.seccao_id = s.id
               ORDER BY 4 LOOP
        v_ok := true;
        FOR q IN SELECT * FROM public.bmg_quest_perguntas WHERE seccao_id = s.id AND papel_gate = 'ficha' ORDER BY ordem LOOP
          IF public.bmg_quest_visivel(p_op, q.id, l.chave, l.lid, v_serv)
             AND NOT public.bmg_quest_ok(q.tipo, q.papel_gate, q.exige_positivo, public.bmg_quest_valor(p_op, q.id, l.chave, l.lid)) THEN
            v_ok := false;
            EXIT;
          END IF;
        END LOOP;
        it := it || jsonb_build_object('item', coalesce(s.rotulo_item, '') || l.rotulo, 'ok', v_ok, 'separador', s.separador);
      END LOOP;
    END IF;
  END LOOP;
  v_n := jsonb_array_length(it);
  SELECT count(*) INTO v_k FROM jsonb_array_elements(it) x WHERE (x ->> 'ok')::boolean;
  -- F2f: {avisos, por_verificar} só quando há sistemas «a verificar na visita» (senão a ficha fica igual)
  RETURN public.bmg_quest_ficha_avisos(p_op) || jsonb_build_object('itens', it, 'pct', CASE WHEN v_n = 0 THEN 0 ELSE round(v_k * 100.0 / v_n)::integer END,
                            'em_falta', (SELECT coalesce(jsonb_agg(x -> 'item'), '[]'::jsonb) FROM jsonb_array_elements(it) x
                                          WHERE NOT (x ->> 'ok')::boolean));
END;
$function$;

-- public.bmg_quest_ler_lead(uuid)
CREATE OR REPLACE FUNCTION public.bmg_quest_ler_lead(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  v_versao uuid;
  v_ve boolean;
  v_ed boolean;
  v_apres boolean;
  v_serv text[];
  qq jsonb;
  s record;
  q record;
  l record;
  v_secs jsonb;
  v_def jsonb;
  e jsonb;
  v_pergs jsonb;
  v_lins jsonb;
  v_resp jsonb;
  v_val jsonb;
  v_vis boolean;
  v_qs jsonb := '[]'::jsonb;
  v_est jsonb;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.ver', 'ver leads', false);
  v_versao := public.bmg_quest_versao_lead(o.id);
  v_ve := public.bmg_pode('bmg.custos.ver', o.organization_id) OR public.bmg_pode('bmg.metodo.ver', o.organization_id);
  v_ed := public.bmg_pode('bmg.comercial.editar', o.organization_id);
  v_apres := EXISTS (SELECT 1 FROM public.bmg_op_propostas p WHERE p.oportunidade_id = o.id AND p.estado = 'apresentada');
  v_serv := o.servicos;
  v_est := public.bmg_quest_estados_json(o.id);

  FOR qq IN SELECT * FROM jsonb_array_elements(public.bmg_quest_questionarios()) LOOP
    v_secs := '[]'::jsonb;
    FOR s IN SELECT * FROM public.bmg_quest_seccoes WHERE versao_id = v_versao AND questionario = qq ->> 'chave' ORDER BY ordem LOOP
      -- a definição das perguntas (colunas, nas secções de linhas); nas simples junta-se a resposta a cada uma
      v_def := public.bmg_quest_seccao_json(s.id) -> 'perguntas';
      v_pergs := '[]'::jsonb;
      v_lins := '[]'::jsonb;
      IF s.modo = 'simples' THEN
        FOR e IN SELECT x FROM jsonb_array_elements(v_def) x LOOP
          SELECT * INTO q FROM public.bmg_quest_perguntas WHERE id = (e ->> 'id')::uuid;
          v_val := public.bmg_quest_valor(o.id, q.id, '', NULL);
          v_vis := public.bmg_quest_visivel(o.id, q.id, '', NULL, v_serv);
          v_pergs := v_pergs || jsonb_build_array(e || jsonb_build_object(
                       'visivel', v_vis,
                       'resposta', CASE WHEN q.so_custos AND NOT v_ve THEN NULL ELSE v_val END,
                       'oculta', q.so_custos AND NOT v_ve AND v_val IS NOT NULL,
                       'ok', public.bmg_quest_ok(q.tipo, q.papel_gate, q.exige_positivo, v_val)));
        END LOOP;
      ELSE
        v_pergs := v_def;
        FOR l IN SELECT x.id AS linha_id, x.ordem, NULL::text AS chave, NULL::text AS rotulo, NULL::text AS grupo, NULL::jsonb AS meta
                   FROM public.bmg_op_linhas x WHERE s.modo = 'repetivel' AND x.oportunidade_id = o.id AND x.seccao_id = s.id
                 UNION ALL
                 SELECT NULL::uuid, y.ordem, y.chave, y.rotulo, y.grupo, y.meta
                   FROM public.bmg_quest_linhas y WHERE s.modo = 'linhas' AND y.seccao_id = s.id
                 UNION ALL   -- F2f: os «outros sistemas» da lead, a seguir às linhas fixas
                 SELECT z.id, 1000 + z.ordem, NULL::text, z.rotulo, z.grupo, coalesce(z.meta, '{}'::jsonb)
                   FROM public.bmg_op_linhas z WHERE s.modo = 'linhas' AND z.oportunidade_id = o.id AND z.seccao_id = s.id
                 ORDER BY 2 LOOP
          v_resp := '{}'::jsonb;
          FOR q IN SELECT * FROM public.bmg_quest_perguntas WHERE seccao_id = s.id ORDER BY ordem LOOP
            v_val := public.bmg_quest_valor(o.id, q.id, coalesce(l.chave, ''), l.linha_id);
            v_resp := v_resp || jsonb_build_object(q.chave, jsonb_build_object(
              'valor', CASE WHEN q.so_custos AND NOT v_ve THEN NULL ELSE v_val END,
              'oculta', q.so_custos AND NOT v_ve AND v_val IS NOT NULL,
              'visivel', public.bmg_quest_visivel(o.id, q.id, coalesce(l.chave, ''), l.linha_id, v_serv),
              'ok', public.bmg_quest_ok(q.tipo, q.papel_gate, q.exige_positivo, v_val)));
          END LOOP;
          v_lins := v_lins || jsonb_build_array(jsonb_build_object('id', l.linha_id, 'chave', l.chave, 'rotulo', l.rotulo, 'grupo', l.grupo,
                                                 'meta', l.meta, 'ordem', l.ordem, 'respostas', v_resp)
                    || CASE WHEN s.modo = 'linhas' AND l.linha_id IS NOT NULL THEN '{"outro": true}'::jsonb ELSE '{}'::jsonb END);
        END LOOP;
      END IF;
      v_secs := v_secs || jsonb_build_array(jsonb_build_object(
        'id', s.id, 'chave', s.chave, 'titulo', s.titulo, 'ajuda', s.ajuda, 'ordem', s.ordem, 'modo', s.modo, 'separador', s.separador,
        'rotulo_item', s.rotulo_item, 'visivel_se', s.visivel_se,
        'visivel', public.bmg_quest_cond(o.id, v_versao, s.visivel_se, v_serv, NULL, '', NULL),
        'perguntas', v_pergs, 'linhas', v_lins)
        -- F2f: a secção dos sistemas aceita «+ Outro sistema» e diz quais estão «a verificar na visita»
        || CASE WHEN s.id = public.bmg_quest_seccao_grupo(v_versao, 'sistemas')
                THEN jsonb_build_object('aceita_outros', true, 'por_verificar', public.bmg_quest_por_verificar(o.id)) ELSE '{}'::jsonb END);
    END LOOP;
    v_qs := v_qs || jsonb_build_array(qq || jsonb_build_object(
      'estado', CASE qq ->> 'chave' WHEN 'levantamento' THEN CASE WHEN (v_est -> 'ficha' ->> 'pct')::integer = 100 THEN 'ok' ELSE 'por' END
                                    ELSE v_est ->> (qq ->> 'chave') END,
      'pode_responder', v_ed AND o.resultado IS NULL AND NOT (qq ->> 'chave' = 'levantamento' AND v_apres),
      'seccoes', v_secs));
  END LOOP;

  RETURN jsonb_build_object(
    'lead_id', o.id,
    'versao', (SELECT jsonb_build_object('id', v.id, 'versao', v.versao, 'estado', v.estado, 'validado_em', v.validado_em,
                                         'fixada', q2.oportunidade_id IS NOT NULL, 'fixada_em', q2.fixada_em)
                 FROM public.bmg_quest_versoes v LEFT JOIN public.bmg_op_questionario q2 ON q2.oportunidade_id = o.id
                WHERE v.id = v_versao),
    'versao_em_vigor', public.bmg_quest_em_vigor(o.organization_id),
    'desatualizada', v_versao IS DISTINCT FROM public.bmg_quest_em_vigor(o.organization_id),
    'servicos', to_jsonb(ARRAY['S1'] || o.servicos),
    'estados', v_est,
    'questionarios', v_qs,
    'permissoes', jsonb_build_object('pode_editar', v_ed, 've_custos', v_ve, 'fechada', o.resultado IS NOT NULL,
                                     'proposta_apresentada', v_apres));
END;
$function$;

-- public.bmg_quest_guardar_linha(uuid, jsonb)
CREATE OR REPLACE FUNCTION public.bmg_quest_guardar_linha(p_versao uuid, p_dados jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v public.bmg_quest_versoes%ROWTYPE;
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_sec uuid := nullif(p ->> 'seccao_id', '')::uuid;
  v_c text;
BEGIN
  v := public.bmg_quest_rascunho(p_versao, 'alterar o questionário das leads');
  IF jsonb_typeof(p) <> 'object' THEN RAISE EXCEPTION 'BMG005: p_dados tem de ser um objeto.' USING ERRCODE = '22023'; END IF;
  IF p ? 'meta' AND jsonb_typeof(p -> 'meta') <> 'object' THEN RAISE EXCEPTION 'BMG005: meta tem de ser um objeto.' USING ERRCODE = '22023'; END IF;
  IF v_id IS NULL THEN
    IF v_sec IS NULL OR NOT EXISTS (SELECT 1 FROM public.bmg_quest_seccoes WHERE id = v_sec AND versao_id = v.id AND modo = 'linhas') THEN
      RAISE EXCEPTION 'BMG004: Secção de linhas não encontrada neste rascunho.' USING ERRCODE = 'P0002';
    END IF;
    INSERT INTO public.bmg_quest_linhas (versao_id, organization_id, seccao_id, chave, rotulo, grupo, ordem, meta, demo)
    -- F2f: sem chave, gera-se a partir do nome; a meta dos sistemas valida-se já (tipo, espaço, regras de sugestão)
    VALUES (v.id, v.organization_id, v_sec, coalesce(nullif(lower(btrim(p ->> 'chave')), ''), public.bmg_quest_chave_livre(v_sec, p ->> 'rotulo')),
            btrim(p ->> 'rotulo'), nullif(btrim(p ->> 'grupo'), ''),
            coalesce(nullif(p ->> 'ordem', '')::smallint, (SELECT coalesce(max(ordem), 0) + 1 FROM public.bmg_quest_linhas WHERE seccao_id = v_sec)),
            public.bmg_quest_linha_meta(v_sec, coalesce(p -> 'meta', '{}'::jsonb)), v.demo)
    RETURNING id INTO v_id;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM public.bmg_quest_linhas WHERE id = v_id AND versao_id = v.id) THEN
      RAISE EXCEPTION 'BMG004: Linha não encontrada neste rascunho.' USING ERRCODE = 'P0002';
    END IF;
    UPDATE public.bmg_quest_linhas x SET
      chave  = CASE WHEN p ? 'chave' THEN lower(btrim(p ->> 'chave')) ELSE x.chave END,
      rotulo = CASE WHEN p ? 'rotulo' THEN btrim(p ->> 'rotulo') ELSE x.rotulo END,
      grupo  = CASE WHEN p ? 'grupo' THEN nullif(btrim(p ->> 'grupo'), '') ELSE x.grupo END,
      ordem  = CASE WHEN p ? 'ordem' THEN (p ->> 'ordem')::smallint ELSE x.ordem END,
      meta   = CASE WHEN p ? 'meta' THEN public.bmg_quest_linha_meta(x.seccao_id, p -> 'meta') ELSE x.meta END
    WHERE x.id = v_id;
  END IF;
  RETURN public.bmg_quest_seccao_json((SELECT seccao_id FROM public.bmg_quest_linhas WHERE id = v_id));
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22001', '23503', '23505') THEN RAISE; END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
  RETURN NULL;
END;
$function$;

-- public.bmg_quest_apagar(uuid, text, uuid)
CREATE OR REPLACE FUNCTION public.bmg_quest_apagar(p_versao uuid, p_tipo text, p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v public.bmg_quest_versoes%ROWTYPE;
  v_n integer;
BEGIN
  v := public.bmg_quest_rascunho(p_versao, 'alterar o questionário das leads');
  -- F2f: as perguntas que entram no cálculo do orçamento (e as secções que as têm) não se apagam
  IF p_tipo IN ('pergunta', 'seccao') AND EXISTS (
       SELECT 1 FROM public.bmg_quest_perguntas q JOIN public.bmg_quest_variaveis x ON x.chave = q.variavel AND x.calculo
        WHERE q.versao_id = v.id AND ((p_tipo = 'pergunta' AND q.id = p_id) OR (p_tipo = 'seccao' AND q.seccao_id = p_id))) THEN
    RAISE EXCEPTION 'BMG120: %', CASE p_tipo WHEN 'pergunta'
      THEN 'Esta pergunta entra no cálculo do orçamento: não se apaga (pode mudar o texto, a ajuda e a ordem).'
      ELSE 'Esta secção tem perguntas que entram no cálculo do orçamento: não se apaga.' END USING ERRCODE = '23514';
  END IF;
  CASE p_tipo
    WHEN 'seccao'   THEN DELETE FROM public.bmg_quest_seccoes   WHERE id = p_id AND versao_id = v.id;
    WHEN 'pergunta' THEN DELETE FROM public.bmg_quest_perguntas WHERE id = p_id AND versao_id = v.id;
    WHEN 'linha'    THEN DELETE FROM public.bmg_quest_linhas    WHERE id = p_id AND versao_id = v.id;
    ELSE RAISE EXCEPTION 'BMG005: p_tipo inválido (seccao, pergunta ou linha).' USING ERRCODE = '22023';
  END CASE;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n = 0 THEN RAISE EXCEPTION 'BMG004: Não encontrado neste rascunho.' USING ERRCODE = 'P0002'; END IF;
END;
$function$;

-- public.bmg_quest_validacao(uuid)
CREATE OR REPLACE FUNCTION public.bmg_quest_validacao(p_versao uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  pr jsonb := '[]'::jsonb;
  qq jsonb;
  r record;
  q record;
  x record;
  ref record;
  c jsonb;
  v_ch text;
  v_n integer;
  k_eq constant text[] := ARRAY['elevador', 'bomba_agua', 'portao_garagem', 'quadro_eletrico', 'avac', 'extintores', 'grupo_gerador',
                                'videoporteiro', 'outro'];
  k_esp constant text[] := ARRAY['cave', 'rc', 'piso', 'cobertura', 'maquinas', 'elevador', 'outro'];
BEGIN
  -- 1. cada questionário tem pelo menos uma pergunta que conta para o seu gate
  FOR qq IN SELECT * FROM jsonb_array_elements(public.bmg_quest_questionarios()) LOOP
    IF NOT EXISTS (SELECT 1 FROM public.bmg_quest_perguntas p JOIN public.bmg_quest_seccoes s ON s.id = p.seccao_id
                    WHERE p.versao_id = p_versao AND s.questionario = qq ->> 'chave' AND p.papel_gate = qq ->> 'papel_gate') THEN
      pr := pr || jsonb_build_object('codigo', 'sem_gate', 'texto',
        '«' || (qq ->> 'titulo') || '» precisa de pelo menos uma pergunta que conte para o gate.');
    END IF;
  END LOOP;
  -- 2. secções
  FOR r IN SELECT * FROM public.bmg_quest_seccoes WHERE versao_id = p_versao ORDER BY questionario, ordem LOOP
    IF NOT EXISTS (SELECT 1 FROM public.bmg_quest_perguntas WHERE seccao_id = r.id) THEN
      pr := pr || jsonb_build_object('codigo', 'seccao_vazia', 'texto', 'A secção «' || r.titulo || '» não tem perguntas.');
    END IF;
    IF r.modo = 'linhas' AND NOT EXISTS (SELECT 1 FROM public.bmg_quest_linhas WHERE seccao_id = r.id) THEN
      pr := pr || jsonb_build_object('codigo', 'seccao_sem_linhas', 'texto', 'A secção «' || r.titulo || '» é de linhas mas não tem linhas.');
    END IF;
    c := r.visivel_se;
    IF c IS NOT NULL AND c <> '{}'::jsonb THEN
      IF c ? 'servico' THEN
        IF NOT (c ->> 'servico' = ANY (ARRAY['S1', 'S2', 'S3', 'S4'])) THEN
          pr := pr || jsonb_build_object('codigo', 'condicao', 'texto', 'Secção «' || r.titulo || '»: serviço inválido na condição.');
        END IF;
      ELSE
        SELECT p.*, s.modo AS smodo INTO ref FROM public.bmg_quest_perguntas p JOIN public.bmg_quest_seccoes s ON s.id = p.seccao_id
         WHERE p.versao_id = p_versao AND p.chave = c ->> 'pergunta';
        IF NOT FOUND OR ref.smodo <> 'simples' OR ref.seccao_id = r.id
           OR NOT (coalesce(c ->> 'op', 'igual') = ANY (ARRAY['igual', 'diferente', 'preenchida', 'vazia', 'contem'])) THEN
          pr := pr || jsonb_build_object('codigo', 'condicao', 'texto',
            'Secção «' || r.titulo || '»: a condição tem de ser um serviço ou uma pergunta simples de outra secção.');
        END IF;
      END IF;
    END IF;
  END LOOP;
  -- 3. perguntas
  FOR q IN SELECT p.*, s.questionario, s.modo AS smodo, s.visivel_se AS svis, s.titulo AS stitulo
             FROM public.bmg_quest_perguntas p JOIN public.bmg_quest_seccoes s ON s.id = p.seccao_id
            WHERE p.versao_id = p_versao ORDER BY s.questionario, s.ordem, p.ordem LOOP
    IF q.papel_gate IS NOT NULL AND q.papel_gate <> (CASE q.questionario WHEN 'levantamento' THEN 'ficha' ELSE q.questionario END) THEN
      pr := pr || jsonb_build_object('codigo', 'papel', 'texto', '«' || q.rotulo || '»: o papel no gate não é deste questionário.');
    END IF;
    IF q.papel_gate IN ('icp', 'sql') AND q.tipo <> 'sim_nao' THEN
      pr := pr || jsonb_build_object('codigo', 'tipo_gate', 'texto', '«' || q.rotulo || '»: no ICP e no SQL, só perguntas sim/não contam para o gate.');
    END IF;
    IF q.tipo IN ('escolha_unica', 'escolha_multipla')
       AND (q.opcoes IS NULL OR jsonb_array_length(q.opcoes) < 2
            OR EXISTS (SELECT 1 FROM jsonb_array_elements(q.opcoes) o
                        WHERE jsonb_typeof(o) <> 'object' OR NOT (o ? 'valor') OR jsonb_typeof(o -> 'valor') NOT IN ('string', 'number')
                           OR nullif(btrim(o ->> 'rotulo'), '') IS NULL)
            OR (SELECT count(DISTINCT lower(o -> 'valor' #>> '{}')) FROM jsonb_array_elements(q.opcoes) o) <> jsonb_array_length(q.opcoes)) THEN
      pr := pr || jsonb_build_object('codigo', 'opcoes', 'texto',
        '«' || q.rotulo || '»: precisa de pelo menos 2 opções {valor, rotulo}, sem valores repetidos.');
    END IF;
    IF q.tipo NOT IN ('numero', 'texto', 'texto_longo', 'foto') AND (q.minimo IS NOT NULL OR q.maximo IS NOT NULL) THEN
      pr := pr || jsonb_build_object('codigo', 'limites', 'texto', '«' || q.rotulo || '»: mínimo/máximo só em números e textos.');
    END IF;
    -- condição
    c := q.visivel_se;
    IF c IS NOT NULL AND c <> '{}'::jsonb THEN
      IF c ? 'servico' THEN
        IF NOT (c ->> 'servico' = ANY (ARRAY['S1', 'S2', 'S3', 'S4'])) THEN
          pr := pr || jsonb_build_object('codigo', 'condicao', 'texto', '«' || q.rotulo || '»: serviço inválido na condição.');
        END IF;
      ELSE
        SELECT p.*, s.modo AS smodo INTO ref FROM public.bmg_quest_perguntas p JOIN public.bmg_quest_seccoes s ON s.id = p.seccao_id
         WHERE p.versao_id = p_versao AND p.chave = c ->> 'pergunta';
        IF NOT FOUND OR ref.id = q.id
           OR NOT (coalesce(c ->> 'op', 'igual') = ANY (ARRAY['igual', 'diferente', 'preenchida', 'vazia', 'contem']))
           OR (coalesce(c ->> 'op', 'igual') IN ('igual', 'diferente', 'contem') AND NOT (c ? 'valor'))
           OR (ref.smodo <> 'simples' AND ref.seccao_id <> q.seccao_id) THEN
          pr := pr || jsonb_build_object('codigo', 'condicao', 'texto',
            '«' || q.rotulo || '»: a condição tem de apontar para outra pergunta simples (ou da mesma linha), com op e valor válidos.');
        END IF;
      END IF;
      -- ciclos (segue a cadeia de condições)
      v_ch := q.chave; v_n := 0;
      LOOP
        SELECT p.visivel_se ->> 'pergunta' INTO v_ch FROM public.bmg_quest_perguntas p WHERE p.versao_id = p_versao AND p.chave = v_ch;
        v_n := v_n + 1;
        EXIT WHEN v_ch IS NULL OR v_n > 8;
        IF v_ch = q.chave THEN
          pr := pr || jsonb_build_object('codigo', 'ciclo', 'texto', '«' || q.rotulo || '»: as condições formam um ciclo.');
          EXIT;
        END IF;
      END LOOP;
      IF v_n > 8 THEN pr := pr || jsonb_build_object('codigo', 'ciclo', 'texto', '«' || q.rotulo || '»: cadeia de condições longa demais.'); END IF;
    END IF;
    -- variável
    IF q.variavel IS NOT NULL THEN
      SELECT * INTO x FROM public.bmg_quest_variaveis WHERE chave = q.variavel;
      IF x.questionario <> q.questionario OR x.modo <> q.smodo OR NOT (q.tipo = ANY (x.tipos)) THEN
        pr := pr || jsonb_build_object('codigo', 'variavel', 'texto', '«' || q.rotulo || '»: a variável ' || q.variavel
          || ' pede ' || x.modo || ' (' || array_to_string(x.tipos, ' ou ') || ') no questionário ' || x.questionario || '.');
      END IF;
      IF x.calculo AND ((x.servico IS NULL AND q.svis IS NOT NULL AND q.svis <> '{}'::jsonb)
                        OR (x.servico IS NOT NULL AND q.svis IS DISTINCT FROM jsonb_build_object('servico', x.servico))) THEN
        pr := pr || jsonb_build_object('codigo', 'variavel_servico', 'texto', 'A secção «' || q.stitulo || '» entra no orçamento: tem de '
          || CASE WHEN x.servico IS NULL THEN 'aparecer sempre.' ELSE 'aparecer só com o serviço ' || x.servico || '.' END);
      END IF;
      IF x.opcoes_permitidas IS NOT NULL AND EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(q.opcoes, '[]'::jsonb)) o
                                                      WHERE NOT (x.opcoes_permitidas @> jsonb_build_array(o -> 'valor'))) THEN
        pr := pr || jsonb_build_object('codigo', 'variavel_opcoes', 'texto', '«' || q.rotulo || '»: as opções só podem ser '
          || (SELECT string_agg(e #>> '{}', ', ') FROM jsonb_array_elements(x.opcoes_permitidas) e) || ' (o cálculo lê estes valores).');
      END IF;
    END IF;
  END LOOP;
  -- 4. variáveis do cálculo: todas presentes; as do mesmo grupo na mesma secção
  FOR x IN SELECT * FROM public.bmg_quest_variaveis WHERE calculo ORDER BY ordem LOOP
    IF NOT EXISTS (SELECT 1 FROM public.bmg_quest_perguntas WHERE versao_id = p_versao AND variavel = x.chave) THEN
      pr := pr || jsonb_build_object('codigo', 'variavel_em_falta', 'texto', 'Falta a pergunta do cálculo «' || x.descricao || '» (' || x.chave || ').');
    END IF;
  END LOOP;
  FOR r IN SELECT vv.grupo FROM public.bmg_quest_perguntas p JOIN public.bmg_quest_variaveis vv ON vv.chave = p.variavel
            WHERE p.versao_id = p_versao AND vv.grupo IS NOT NULL GROUP BY vv.grupo HAVING count(DISTINCT p.seccao_id) > 1 LOOP
    pr := pr || jsonb_build_object('codigo', 'variavel_grupo', 'texto', 'As perguntas de «' || r.grupo || '» têm de ficar na mesma secção.');
  END LOOP;
  -- 5. linhas dos sistemas: o equipamento e o espaço que a lead ganha cria
  FOR r IN SELECT l.* FROM public.bmg_quest_linhas l
            WHERE l.seccao_id = public.bmg_quest_seccao_grupo(p_versao, 'sistemas')
              AND (NOT (coalesce(l.meta ->> 'equipamento_tipo', '') = ANY (k_eq))
                   OR (l.meta ->> 'espaco_tipo' IS NOT NULL AND NOT (l.meta ->> 'espaco_tipo' = ANY (k_esp)))) LOOP
    pr := pr || jsonb_build_object('codigo', 'linha_meta', 'texto', 'Sistema «' || r.rotulo || '»: tipo de equipamento ('
      || array_to_string(k_eq, ', ') || ') ou espaço (' || array_to_string(k_esp, ', ') || ') inválido.');
  END LOOP;
  -- F2f: regras de sugestão dos sistemas (meta.sugerir)
  FOR r IN SELECT l.* FROM public.bmg_quest_linhas l
            WHERE l.seccao_id = public.bmg_quest_seccao_grupo(p_versao, 'sistemas') AND l.meta ? 'sugerir'
            ORDER BY l.ordem LOOP
    FOR v_ch IN SELECT unnest(public.bmg_quest_sugerir_problemas(p_versao, r.meta -> 'sugerir')) LOOP
      pr := pr || jsonb_build_object('codigo', 'linha_sugerir', 'texto', 'Sistema «' || r.rotulo || '»: ' || v_ch || '.');
    END LOOP;
  END LOOP;
  RETURN pr;
END;
$function$;

-- public.bmg_guardar_levantamento(uuid, jsonb)
CREATE OR REPLACE FUNCTION public.bmg_guardar_levantamento(p_id uuid, p_ficha jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  f jsonb := coalesce(p_ficha, '{}'::jsonb);
  e jsonb;
  m record;
  g record;
  v_k integer;
  v_c text;
  v_versao uuid;
  v_sec uuid;
  v_lin uuid;
  q public.bmg_quest_perguntas%ROWTYPE;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.editar', 'preencher a ficha de levantamento');
  PERFORM public.bmg_op_exigir_aberta(o, true);
  IF jsonb_typeof(f) <> 'object' THEN RAISE EXCEPTION 'BMG005: p_ficha tem de ser um objeto.' USING ERRCODE = '22023'; END IF;
  v_versao := public.bmg_quest_fixar(o);

  -- campos simples: parte.chave → variável
  FOR m IN SELECT * FROM (VALUES
      ('oper', 'utilizadores', 'oper.utilizadores'), ('oper', 'dias', 'oper.dias'), ('oper', 'wc', 'oper.wc'), ('oper', 'cestos', 'oper.cestos'),
      ('oper', 'contentores', 'oper.contentores'), ('oper', 'garagem_m2', 'oper.garagem_m2'), ('oper', 'alcatifa_m2', 'oper.alcatifa_m2'),
      ('oper', 'distancia_km', 'oper.distancia_km'), (NULL, 'fm_reporting', 'fm_reporting'),
      ('conc', 'postos', 'conc.postos'), ('conc', 'horas_dia', 'conc.horas_dia'), ('conc', 'dias_semana', 'conc.dias_semana'),
      ('conc', 'seguranca_noturna', 'conc.seguranca_noturna'),
      ('trans', 'nivel', 'trans.nivel'), ('trans', 'janelas', 'trans.janelas'), ('trans', 'fronteira', 'trans.fronteira')) AS x(parte, chave, variavel) LOOP
    e := CASE WHEN m.parte IS NULL THEN f ELSE coalesce(f -> m.parte, '{}'::jsonb) END;
    IF jsonb_typeof(e) <> 'object' OR NOT (e ? m.chave) THEN CONTINUE; END IF;
    SELECT * INTO q FROM public.bmg_quest_perguntas WHERE versao_id = v_versao AND variavel = m.variavel;
    IF NOT FOUND THEN CONTINUE; END IF;
    PERFORM public.bmg_quest_gravar(o, q, '', NULL, e -> m.chave);
  END LOOP;

  -- listas repetíveis: cada lista enviada substitui as linhas da lead
  FOR g IN SELECT * FROM (VALUES
      ('zonas', 'zonas', ARRAY['zona', 'area_m2', 'cenario', 'vezes_semana']),
      ('fm_tarefas', 'fm_tarefas', ARRAY['tarefa', 'vezes_ano', 'horas']),
      ('fotos', 'fotos', NULL::text[])) AS x(lista, grupo, campos) LOOP
    IF NOT (f ? g.lista) THEN CONTINUE; END IF;
    IF jsonb_typeof(f -> g.lista) <> 'array' THEN
      RAISE EXCEPTION 'BMG005: % tem de ser uma lista.', g.lista USING ERRCODE = '22023';
    END IF;
    v_sec := public.bmg_quest_seccao_grupo(v_versao, g.grupo);
    IF v_sec IS NULL THEN CONTINUE; END IF;
    DELETE FROM public.bmg_op_linhas WHERE oportunidade_id = o.id AND seccao_id = v_sec;
    v_k := 0;
    FOR e IN SELECT * FROM jsonb_array_elements(f -> g.lista) LOOP
      v_k := v_k + 1;
      IF g.lista = 'fotos' AND nullif(btrim(e ->> 'legenda'), '') IS NULL THEN
        RAISE EXCEPTION 'BMG005: cada fotografia precisa de legenda.' USING ERRCODE = '22023';
      END IF;
      INSERT INTO public.bmg_op_linhas (oportunidade_id, organization_id, seccao_id, ordem, por, demo)
      VALUES (o.id, o.organization_id, v_sec, v_k, auth.uid(), o.demo)
      RETURNING id INTO v_lin;
      IF g.lista = 'fotos' THEN
        SELECT * INTO q FROM public.bmg_quest_perguntas WHERE versao_id = v_versao AND variavel = 'fotos.foto';
        IF FOUND THEN
          PERFORM public.bmg_quest_gravar(o, q, '', v_lin, jsonb_build_object('caminho', e -> 'caminho', 'legenda', e -> 'legenda'));
        END IF;
      ELSE
        FOR m IN SELECT unnest(g.campos) AS chave LOOP
          IF jsonb_typeof(e) <> 'object' OR NOT (e ? m.chave) THEN CONTINUE; END IF;
          SELECT * INTO q FROM public.bmg_quest_perguntas WHERE versao_id = v_versao AND variavel = g.grupo || '.' || m.chave;
          IF FOUND THEN PERFORM public.bmg_quest_gravar(o, q, '', v_lin, e -> m.chave); END IF;
        END LOOP;
      END IF;
    END LOOP;
  END LOOP;

  -- sistemas (linhas fixas): a lista enviada substitui as respostas; sem «existe» = por responder
  IF f ? 'sistemas' THEN
    IF jsonb_typeof(f -> 'sistemas') <> 'array' THEN RAISE EXCEPTION 'BMG005: sistemas tem de ser uma lista.' USING ERRCODE = '22023'; END IF;
    v_sec := public.bmg_quest_seccao_grupo(v_versao, 'sistemas');
    IF v_sec IS NOT NULL THEN
      DELETE FROM public.bmg_op_respostas r USING public.bmg_quest_perguntas qq
       WHERE r.oportunidade_id = o.id AND r.pergunta_id = qq.id AND qq.seccao_id = v_sec
         AND r.linha_id IS NULL;   -- F2f: os «outros sistemas» da lead não são da lista antiga: ficam
      FOR e IN SELECT * FROM jsonb_array_elements(f -> 'sistemas') LOOP
        IF nullif(e ->> 'existe', '') IS NULL THEN CONTINUE; END IF;   -- por responder = sem linha
        IF NOT EXISTS (SELECT 1 FROM public.bmg_quest_linhas WHERE seccao_id = v_sec AND chave = e ->> 'sistema') THEN
          RAISE EXCEPTION 'BMG005: sistema desconhecido: %.', e ->> 'sistema' USING ERRCODE = '22023';
        END IF;
        FOR m IN SELECT unnest(ARRAY['existe', 'unidades', 'executa', 'visitas_ano', 'horas_visita', 'euro_visita']) AS chave LOOP
          IF NOT (e ? m.chave) THEN CONTINUE; END IF;
          SELECT * INTO q FROM public.bmg_quest_perguntas WHERE versao_id = v_versao AND variavel = 'sistemas.' || m.chave;
          IF FOUND THEN PERFORM public.bmg_quest_gravar(o, q, e ->> 'sistema', NULL, e -> m.chave); END IF;
        END LOOP;
      END LOOP;
    END IF;
  END IF;
  PERFORM public.bmg_op_hist(o.id, 'levantamento', 'Ficha de levantamento atualizada');
  RETURN public.bmg_op_ficha_itens(o.id);
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22007', '22008', '22001', '23503', '23505') THEN RAISE; END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
  RETURN NULL;
END;
$function$;

-- public.bmg_op_bloqueios(uuid, integer)
CREATE OR REPLACE FUNCTION public.bmg_op_bloqueios(p_op uuid, p_alvo integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_verif jsonb;
  o public.bmg_oportunidades%ROWTYPE;
  b jsonb := '[]'::jsonb;
  v_icp text; v_sql text;
  v_ficha jsonb;
  v_calc jsonb;
  v_pr public.bmg_op_propostas%ROWTYPE;
  v_falta text;
  v_n integer;
BEGIN
  SELECT * INTO o FROM public.bmg_oportunidades WHERE id = p_op;
  v_icp := public.bmg_op_checklist_estado(p_op, 'icp');
  v_sql := public.bmg_op_checklist_estado(p_op, 'sql');
  IF p_alvo >= 1 AND v_icp <> 'ok' THEN
    SELECT count(*) INTO v_n FROM public.bmg_quest_gate(p_op, 'icp');
    b := b || jsonb_build_object('codigo', 'icp', 'titulo', 'Filtro ICP', 'separador', 'qualificacao',
      'texto', CASE WHEN v_n = 1 THEN 'A pergunta do filtro ICP tem de ser «sim»'
                    ELSE 'As ' || public.bmg_quest_extenso(v_n, true) || ' perguntas do filtro ICP têm de ser «sim»' END
               || ' para a lead passar a MQL.'
               || CASE WHEN v_icp = 'falha' THEN ' Há respostas «não»: classifique como Não qualificada, com motivo, e dê sempre resposta à lead.' ELSE '' END);
  END IF;
  IF p_alvo >= 3 AND v_sql <> 'ok' THEN
    SELECT string_agg(lower(g.rotulo), '; ' ORDER BY g.k) FILTER (WHERE NOT g.ok), count(*) INTO v_falta, v_n
      FROM public.bmg_quest_gate(p_op, 'sql') WITH ORDINALITY AS g(pergunta_id, chave, rotulo, valor, ok, k);
    b := b || jsonb_build_object('codigo', 'sql', 'titulo', 'Critérios SQL na R1', 'separador', 'qualificacao',
      'texto', 'Faltam critérios SQL (' || coalesce(v_falta, '') || '). Sem '
               || CASE WHEN v_n = 1 THEN 'ele' ELSE 'os ' || public.bmg_quest_extenso(v_n, false) END || ', a lead fica MQL em nutrição.');
  END IF;
  IF p_alvo >= 4 AND coalesce(o.classificacao, '') <> 'sql' THEN
    b := b || jsonb_build_object('codigo', 'classificacao', 'titulo', 'Visita de levantamento', 'separador', 'qualificacao',
      'texto', 'A visita de levantamento só se agenda com a lead classificada como SQL.');
  END IF;
  IF p_alvo >= 5 THEN
    IF o.visita_em IS NULL OR o.visita_em > public.bmg_hoje() THEN
      b := b || jsonb_build_object('codigo', 'visita', 'titulo', 'Visita de levantamento por fazer', 'separador', 'qualificacao',
        'texto', CASE WHEN o.visita_em IS NULL THEN 'Agende e faça a visita de levantamento: a ficha preenche-se na visita.'
                      ELSE 'A visita está marcada para ' || to_char(o.visita_em, 'DD/MM/YYYY') || ': só depois se passa ao diagnóstico.' END);
    END IF;
    v_ficha := public.bmg_op_ficha_itens(p_op);
    IF (v_ficha ->> 'pct')::integer < 100 THEN
      b := b || jsonb_build_object('codigo', 'ficha', 'titulo', 'Ficha de levantamento', 'separador', 'levantamento',
        'texto', 'A ficha está a ' || (v_ficha ->> 'pct') || ' %. Se faltar um elemento, é preferível voltar do que estimar.');
    END IF;
    -- F2f: sistemas «a verificar na visita» (não entram no orçamento) — aviso
    v_verif := public.bmg_quest_por_verificar(p_op);
    IF jsonb_array_length(v_verif) > 0 THEN
      b := b || jsonb_build_object('codigo', 'por_verificar', 'titulo', 'Sistemas por verificar', 'separador', 'levantamento',
        'texto', public.bmg_quest_por_verificar_texto(v_verif) || '. Não entram no orçamento enquanto não se confirmar se existem.');
    END IF;
  END IF;
  IF p_alvo >= 6 AND public.bmg_quest_estado(p_op, 'diagnostico') <> 'ok' THEN
    -- F2e (20270163420000): o diagnóstico são problemas; continua a ser aviso (duro = false, mais abaixo).
    b := b || jsonb_build_object('codigo', 'diagnostico', 'titulo', 'Diagnóstico', 'separador', 'diagnostico',
      'texto', CASE WHEN NOT EXISTS (SELECT 1 FROM public.bmg_op_problemas x WHERE x.oportunidade_id = p_op)
                    THEN 'Registe pelo menos um problema, com o serviço que o resolve, a solução e o resultado: alimentam o diapositivo 04 da proposta.'
                    ELSE 'Complete pelo menos um problema com o serviço que o resolve, a solução e o resultado: alimentam o diapositivo 04 da proposta.' END);
  END IF;
  IF p_alvo >= 7 THEN
    v_calc := public.bmg_op_calcular(p_op);
    IF NOT coalesce((v_calc ->> 'disponivel')::boolean, false) THEN
      b := b || jsonb_build_object('codigo', 'orcamento', 'titulo', 'Orçamento por calcular', 'separador', 'orcamento',
        'texto', CASE v_calc ->> 'motivo' WHEN 'sem_visita' THEN 'O orçamento só se calcula depois da visita de levantamento.'
                                          WHEN 'sem_metodo' THEN 'Ainda não há parâmetros do Método BMG.'
                                          ELSE 'Os parâmetros do Método BMG estão incompletos.' END);
    ELSE
      IF NOT coalesce((v_calc -> 'metodo' ->> 'validada')::boolean, false) THEN
        b := b || jsonb_build_object('codigo', 'metodo', 'titulo', 'Método BMG por validar', 'separador', 'orcamento',
          'texto', 'Os parâmetros do Método BMG ainda são valores de exemplo: a Direção tem de validar uma versão antes de a proposta sair.');
      END IF;
      IF NOT coalesce((v_calc ->> 'controlo_verde')::boolean, false) THEN
        b := b || jsonb_build_object('codigo', 'controlo', 'titulo', 'Folha CONTROLO', 'separador', 'orcamento',
          'texto', 'O pacote escolhido (' || o.pacote_escolhido || ') não está verde. Suba a margem ou registe a autorização da Direção.');
      END IF;
    END IF;
  END IF;
  IF p_alvo >= 8 THEN
    v_pr := public.bmg_op_proposta_atual(p_op);
    IF v_pr.r2_em IS NULL THEN
      b := b || jsonb_build_object('codigo', 'r2', 'titulo', 'R2 por agendar', 'separador', 'proposta',
        'texto', 'Agende a R2 antes de a proposta sair. A proposta apresenta-se na R2, nunca por email.');
    END IF;
    IF p_alvo >= 9 AND (v_pr.estado IS DISTINCT FROM 'apresentada') THEN
      b := b || jsonb_build_object('codigo', 'apresentada', 'titulo', 'Proposta por apresentar', 'separador', 'proposta',
        'texto', 'Registe a apresentação da proposta na R2 para começar o follow-up.');
    END IF;
  END IF;
  -- F2c (20270163200000): cada condição diz se é DURA (nunca se passa) ou só AVISO (passa-se com p_mesmo_assim).
  -- Aviso = preenchimento: ICP, SQL, classificação, ficha, diagnóstico e a visita só para entrar no Diagnóstico.
  -- Duro = a visita a partir do Orçamento (o orçamento precisa dela), orçamento calculado, Método validado, folha CONTROLO
  -- verde (aprovações da Direção), R2 agendada e proposta apresentada (congelamento na R2).
  RETURN coalesce((SELECT jsonb_agg(e.x || jsonb_build_object('duro',
                     NOT (e.x ->> 'codigo' IN ('icp', 'sql', 'classificacao', 'ficha', 'diagnostico', 'por_verificar')
                          OR (e.x ->> 'codigo' = 'visita' AND p_alvo <= 5))) ORDER BY e.k)
                     FROM jsonb_array_elements(b) WITH ORDINALITY AS e(x, k)), '[]'::jsonb);
END;
$function$;


-- ==============================================================================
-- 4. RPC novas
-- ==============================================================================
-- Sugestões «provável» para os sistemas da lead. As regras são as da versão do questionário EM VIGOR (a configuração
-- aprovada pela Direção), linha a linha pela chave; sem a chave «sugerir» valem as de fábrica. As condições leem a lead
-- e as respostas dela. Uma sugestão nunca é uma resposta: o comercial confirma (bmg_quest_responder).
-- Devolve {seccao_id, visivel, versao_regras{id, versao}, sugestoes[{linha, rotulo, grupo, motivos[], origem, resposta,
-- pendente}]}. pendente = sem resposta ou «a verificar».
CREATE FUNCTION public.bmg_quest_sistemas_sugestoes(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  v_versao uuid;
  v_vigor uuid;
  v_sec uuid;
  v_existe uuid;
  l record;
  v_regra jsonb;
  a jsonb;
  v_val jsonb;
  v_out jsonb := '[]'::jsonb;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.ver', 'ver leads', false);
  v_versao := public.bmg_quest_versao_lead(o.id);
  v_vigor := public.bmg_quest_em_vigor(o.organization_id);
  v_sec := public.bmg_quest_seccao_grupo(v_versao, 'sistemas');
  IF v_sec IS NULL THEN
    RETURN jsonb_build_object('seccao_id', NULL, 'visivel', false, 'versao_regras', NULL, 'sugestoes', '[]'::jsonb);
  END IF;
  SELECT id INTO v_existe FROM public.bmg_quest_perguntas WHERE versao_id = v_versao AND variavel = 'sistemas.existe';
  FOR l IN SELECT y.chave, y.rotulo, y.grupo, y.ordem, y.meta,
                  (SELECT z.meta FROM public.bmg_quest_linhas z
                    WHERE z.seccao_id = public.bmg_quest_seccao_grupo(v_vigor, 'sistemas') AND z.chave = y.chave) AS meta_vigor
             FROM public.bmg_quest_linhas y WHERE y.seccao_id = v_sec ORDER BY y.ordem, y.chave LOOP
    v_regra := public.bmg_quest_sugerir_regra(coalesce(l.meta_vigor, l.meta), l.chave);
    a := public.bmg_quest_sugerir_avaliar(o.id, v_regra -> 'regra');
    CONTINUE WHEN NOT (a ->> 'aplica')::boolean;
    v_val := public.bmg_quest_valor(o.id, v_existe, l.chave, NULL);
    v_out := v_out || jsonb_build_object('linha', l.chave, 'rotulo', l.rotulo, 'grupo', l.grupo, 'motivos', a -> 'motivos',
                                     'origem', v_regra ->> 'origem', 'resposta', v_val,
                                     'pendente', v_val IS NULL OR v_val = '"verificar"'::jsonb);
  END LOOP;
  RETURN jsonb_build_object(
    'seccao_id', v_sec,
    'visivel', public.bmg_quest_cond(o.id, v_versao, (SELECT visivel_se FROM public.bmg_quest_seccoes WHERE id = v_sec), o.servicos, NULL, '', NULL),
    'versao_regras', (SELECT jsonb_build_object('id', v.id, 'versao', v.versao) FROM public.bmg_quest_versoes v WHERE v.id = v_vigor),
    'sugestoes', v_out);
END;
$function$;

-- A lista de sistemas de uma versão para o editor da Direção (e para o ecrã): áreas, tipos de equipamento e de espaço,
-- colunas (as do cálculo protegidas), linhas com o tipo de equipamento, o espaço e a regra de sugestão que vale.
-- Permissões como bmg_quest_ler: bmg.metodo.ver (todas as versões) ou bmg.comercial.ver (só a versão em vigor).
CREATE FUNCTION public.bmg_quest_sistemas_catalogo(p_org uuid, p_versao uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_met boolean := public.bmg_pode('bmg.metodo.ver', p_org);
  v public.bmg_quest_versoes%ROWTYPE;
  v_sec uuid;
BEGIN
  PERFORM public.bmg_quest_exigir_org(p_org, CASE WHEN v_met THEN 'bmg.metodo.ver' ELSE 'bmg.comercial.ver' END, 'ver o questionário das leads');
  SELECT * INTO v FROM public.bmg_quest_versoes WHERE id = coalesce(p_versao, public.bmg_quest_em_vigor(p_org)) AND organization_id = p_org;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Versão do questionário não encontrada.' USING ERRCODE = 'P0002'; END IF;
  IF v.estado <> 'validada' AND NOT v_met THEN
    RAISE EXCEPTION 'BMG002: Sem permissão para ver versões do questionário que não estão em vigor.' USING ERRCODE = '42501';
  END IF;
  v_sec := public.bmg_quest_seccao_grupo(v.id, 'sistemas');
  RETURN jsonb_build_object(
    'versao', jsonb_build_object('id', v.id, 'versao', v.versao, 'estado', v.estado),
    'seccao_id', v_sec,
    'editavel', v.estado = 'rascunho' AND public.bmg_pode('bmg.metodo.editar', p_org),
    'areas', (SELECT coalesce(jsonb_agg(t.grupo ORDER BY t.o), '[]'::jsonb)
                FROM (SELECT l.grupo, min(l.ordem) AS o FROM public.bmg_quest_linhas l
                       WHERE l.seccao_id = v_sec AND l.grupo IS NOT NULL GROUP BY l.grupo) t),
    'equipamento_tipos', public.bmg_quest_equip_tipos(),
    'espaco_tipos', public.bmg_quest_espaco_tipos(),
    'regras_campos', public.bmg_quest_sugerir_campos(),
    'colunas', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'chave', p.chave, 'rotulo', p.rotulo, 'variavel', p.variavel,
                                                             'protegida', coalesce(x.calculo, false),
                                                             'aceita_verificar', public.bmg_quest_aceita_verificar(p.variavel))
                                          ORDER BY p.ordem), '[]'::jsonb)
                  FROM public.bmg_quest_perguntas p LEFT JOIN public.bmg_quest_variaveis x ON x.chave = p.variavel
                 WHERE p.seccao_id = v_sec),
    'linhas', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                         'id', l.id, 'chave', l.chave, 'rotulo', l.rotulo, 'grupo', l.grupo, 'ordem', l.ordem,
                         'equipamento_tipo', l.meta ->> 'equipamento_tipo', 'espaco_tipo', l.meta ->> 'espaco_tipo',
                         'sugerir', r.x -> 'regra', 'sugerir_origem', r.x ->> 'origem') ORDER BY l.ordem, l.chave), '[]'::jsonb)
                 FROM public.bmg_quest_linhas l CROSS JOIN LATERAL (SELECT public.bmg_quest_sugerir_regra(l.meta, l.chave) AS x) r
                WHERE l.seccao_id = v_sec));
END;
$function$;

-- «+ Outro sistema» na lead: p_dados {rotulo (obrigatório), grupo (omissão «Outros sistemas»), equipamento_tipo (omissão
-- «outro»), espaco_tipo, existe (opcional: true | false | "verificar")}. Fica na secção dos sistemas da versão da lead,
-- com as mesmas colunas (bmg_quest_responder com p_linha = o id). Devolve {id, ordem, rotulo, grupo, meta, estados}.
-- Remover: bmg_quest_linha_remover(p_id, id).
CREATE FUNCTION public.bmg_quest_sistema_adicionar(p_id uuid, p_dados jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  v_versao uuid;
  v_sec uuid;
  v_rot text;
  v_grupo text;
  v_meta jsonb;
  v_id uuid;
  v_ord smallint;
  v_antes text;
  v_depois text;
  q public.bmg_quest_perguntas%ROWTYPE;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.editar', 'responder ao questionário da lead');
  IF jsonb_typeof(p) <> 'object' THEN RAISE EXCEPTION 'BMG005: p_dados tem de ser um objeto.' USING ERRCODE = '22023'; END IF;
  v_versao := public.bmg_quest_fixar(o);
  v_sec := public.bmg_quest_seccao_grupo(v_versao, 'sistemas');
  IF v_sec IS NULL THEN RAISE EXCEPTION 'BMG121: Esta versão do questionário não tem a lista de sistemas.' USING ERRCODE = '22023'; END IF;
  PERFORM public.bmg_op_exigir_aberta(o, true);
  v_rot := nullif(btrim(p ->> 'rotulo'), '');
  v_grupo := coalesce(nullif(btrim(p ->> 'grupo'), ''), 'Outros sistemas');
  IF v_rot IS NULL OR length(v_rot) > 150 OR length(v_grupo) > 80 THEN
    RAISE EXCEPTION 'BMG121: Indique o nome do sistema (até 150 carateres) e a área (até 80).' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_quest_linhas WHERE seccao_id = v_sec AND lower(rotulo) = lower(v_rot))
     OR EXISTS (SELECT 1 FROM public.bmg_op_linhas WHERE oportunidade_id = o.id AND seccao_id = v_sec AND lower(rotulo) = lower(v_rot)) THEN
    RAISE EXCEPTION 'BMG121: «%» já está na lista de sistemas desta lead: responda nessa linha.', v_rot USING ERRCODE = '23505';
  END IF;
  IF (SELECT count(*) FROM public.bmg_op_linhas WHERE oportunidade_id = o.id AND seccao_id = v_sec) >= 30 THEN
    RAISE EXCEPTION 'BMG123: No máximo 30 outros sistemas por lead.' USING ERRCODE = '22023';
  END IF;
  v_meta := jsonb_build_object('equipamento_tipo', coalesce(nullif(p ->> 'equipamento_tipo', ''), 'outro'),
                               'espaco_tipo', nullif(p ->> 'espaco_tipo', ''));
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.bmg_quest_equip_tipos()) x WHERE x ->> 'valor' = v_meta ->> 'equipamento_tipo')
     OR (v_meta ->> 'espaco_tipo' IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.bmg_quest_espaco_tipos()) x WHERE x ->> 'valor' = v_meta ->> 'espaco_tipo')) THEN
    RAISE EXCEPTION 'BMG121: Tipo de equipamento ou espaço inválido.' USING ERRCODE = '22023';
  END IF;
  v_antes := public.bmg_quest_estado(o.id, 'levantamento');
  SELECT coalesce(max(ordem), 0) + 1 INTO v_ord FROM public.bmg_op_linhas WHERE oportunidade_id = o.id AND seccao_id = v_sec;
  INSERT INTO public.bmg_op_linhas (oportunidade_id, organization_id, seccao_id, ordem, por, demo, rotulo, grupo, meta)
  VALUES (o.id, o.organization_id, v_sec, v_ord, auth.uid(), o.demo, v_rot, v_grupo, v_meta)
  RETURNING id INTO v_id;
  IF p ? 'existe' AND jsonb_typeof(p -> 'existe') <> 'null' THEN
    SELECT * INTO q FROM public.bmg_quest_perguntas WHERE versao_id = v_versao AND variavel = 'sistemas.existe';
    IF FOUND THEN PERFORM public.bmg_quest_gravar(o, q, '', v_id, p -> 'existe'); END IF;
  END IF;
  v_depois := public.bmg_quest_estado(o.id, 'levantamento');
  IF v_depois IS DISTINCT FROM v_antes THEN
    PERFORM public.bmg_op_hist(o.id, 'levantamento', 'Ficha de levantamento: ' || CASE v_depois WHEN 'ok' THEN 'completo' ELSE 'por completar' END);
  END IF;
  RETURN jsonb_build_object('id', v_id, 'ordem', v_ord, 'rotulo', v_rot, 'grupo', v_grupo, 'meta', v_meta,
                            'estados', public.bmg_quest_estados_json(o.id));
END;
$function$;

-- Alterar um «outro sistema» da lead: p_dados {rotulo, grupo, equipamento_tipo, espaco_tipo} (só as chaves enviadas).
-- Devolve {id, ordem, rotulo, grupo, meta}.
CREATE FUNCTION public.bmg_quest_sistema_editar(p_id uuid, p_linha uuid, p_dados jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  x public.bmg_op_linhas%ROWTYPE;
  v_rot text;
  v_grupo text;
  v_meta jsonb;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.editar', 'responder ao questionário da lead');
  IF jsonb_typeof(p) <> 'object' THEN RAISE EXCEPTION 'BMG005: p_dados tem de ser um objeto.' USING ERRCODE = '22023'; END IF;
  SELECT l.* INTO x FROM public.bmg_op_linhas l JOIN public.bmg_quest_seccoes s ON s.id = l.seccao_id
   WHERE l.id = p_linha AND l.oportunidade_id = o.id AND s.modo = 'linhas';
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Outro sistema não encontrado nesta lead.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_op_exigir_aberta(o, true);
  v_rot := CASE WHEN p ? 'rotulo' THEN nullif(btrim(p ->> 'rotulo'), '') ELSE x.rotulo END;
  v_grupo := CASE WHEN p ? 'grupo' THEN coalesce(nullif(btrim(p ->> 'grupo'), ''), 'Outros sistemas') ELSE x.grupo END;
  IF v_rot IS NULL OR length(v_rot) > 150 OR length(coalesce(v_grupo, '')) > 80 THEN
    RAISE EXCEPTION 'BMG121: Indique o nome do sistema (até 150 carateres) e a área (até 80).' USING ERRCODE = '22023';
  END IF;
  IF lower(v_rot) <> lower(coalesce(x.rotulo, ''))
     AND (EXISTS (SELECT 1 FROM public.bmg_quest_linhas WHERE seccao_id = x.seccao_id AND lower(rotulo) = lower(v_rot))
          OR EXISTS (SELECT 1 FROM public.bmg_op_linhas WHERE oportunidade_id = o.id AND seccao_id = x.seccao_id AND id <> x.id
                                                          AND lower(rotulo) = lower(v_rot))) THEN
    RAISE EXCEPTION 'BMG121: «%» já está na lista de sistemas desta lead.', v_rot USING ERRCODE = '23505';
  END IF;
  v_meta := coalesce(x.meta, '{}'::jsonb)
            || CASE WHEN p ? 'equipamento_tipo' THEN jsonb_build_object('equipamento_tipo', coalesce(nullif(p ->> 'equipamento_tipo', ''), 'outro')) ELSE '{}'::jsonb END
            || CASE WHEN p ? 'espaco_tipo' THEN jsonb_build_object('espaco_tipo', nullif(p ->> 'espaco_tipo', '')) ELSE '{}'::jsonb END;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.bmg_quest_equip_tipos()) e WHERE e ->> 'valor' = coalesce(v_meta ->> 'equipamento_tipo', 'outro'))
     OR (v_meta ->> 'espaco_tipo' IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.bmg_quest_espaco_tipos()) e WHERE e ->> 'valor' = v_meta ->> 'espaco_tipo')) THEN
    RAISE EXCEPTION 'BMG121: Tipo de equipamento ou espaço inválido.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.bmg_op_linhas SET rotulo = v_rot, grupo = v_grupo, meta = v_meta WHERE id = x.id;
  RETURN jsonb_build_object('id', x.id, 'ordem', x.ordem, 'rotulo', v_rot, 'grupo', v_grupo, 'meta', v_meta);
END;
$function$;

-- ==============================================================================
-- 5. Privilégios das funções novas
-- ==============================================================================
DO $privs$
DECLARE
  f text;
  k_int constant text[] := ARRAY['public.bmg_quest_aceita_verificar(text)', 'public.bmg_quest_valor_calculo(text, jsonb)',
    'public.bmg_quest_por_verificar(uuid)', 'public.bmg_quest_por_verificar_texto(jsonb)', 'public.bmg_quest_ficha_avisos(uuid)',
    'public.bmg_quest_equip_tipos()', 'public.bmg_quest_espaco_tipos()', 'public.bmg_quest_chave_livre(uuid, text)',
    'public.bmg_quest_sugerir_fabrica()', 'public.bmg_quest_sugerir_campos()', 'public.bmg_quest_sugerir_regra(jsonb, text)',
    'public.bmg_quest_sugerir_problemas(uuid, jsonb)', 'public.bmg_quest_sugerir_avaliar(uuid, jsonb)',
    'public.bmg_quest_linha_meta(uuid, jsonb)'];
  k_rpc constant text[] := ARRAY['public.bmg_quest_sistemas_sugestoes(uuid)', 'public.bmg_quest_sistemas_catalogo(uuid, uuid)',
    'public.bmg_quest_sistema_adicionar(uuid, jsonb)', 'public.bmg_quest_sistema_editar(uuid, uuid, jsonb)'];
BEGIN
  FOREACH f IN ARRAY k_int || k_rpc LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
  FOREACH f IN ARRAY k_rpc LOOP
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
  END LOOP;
END;
$privs$;

-- ==============================================================================
-- 6. Semente: as regras de fábrica no rascunho em curso (a «versão seguinte»), à vista e editáveis pela Direção
-- ==============================================================================
-- Só nas linhas de sistema do rascunho que ainda não têm a chave «sugerir». As versões validadas não mudam (imutáveis):
-- para elas valem as mesmas regras de fábrica até a Direção validar uma versão com as suas.
UPDATE public.bmg_quest_linhas l
   SET meta = l.meta || jsonb_build_object('sugerir', public.bmg_quest_sugerir_fabrica() -> l.chave)
  FROM public.bmg_quest_versoes v
 WHERE v.id = l.versao_id AND v.estado = 'rascunho'
   AND l.seccao_id = public.bmg_quest_seccao_grupo(v.id, 'sistemas')
   AND public.bmg_quest_sugerir_fabrica() ? l.chave AND NOT l.meta ? 'sugerir';

-- ==============================================================================
-- 7. Fotografia DEPOIS e comparação (aborta com uma única diferença)
-- ==============================================================================
INSERT INTO t_f2f_depois SELECT o.id, pg_temp.f2f_foto(o.id) FROM public.bmg_oportunidades o;
DO $comparar$
DECLARE
  r record;
  n integer := 0;
BEGIN
  FOR r IN SELECT a.oportunidade_id, k.key
             FROM t_f2f_antes a JOIN t_f2f_depois d USING (oportunidade_id)
             CROSS JOIN LATERAL jsonb_object_keys(a.r || d.r) AS k(key)
            WHERE (a.r -> k.key) IS DISTINCT FROM (d.r -> k.key) LOOP
    RAISE WARNING 'F2f: diferença em % (%)', r.oportunidade_id, r.key;
    n := n + 1;
  END LOOP;
  IF n > 0 OR (SELECT count(*) FROM t_f2f_antes) <> (SELECT count(*) FROM t_f2f_depois) THEN
    RAISE EXCEPTION 'V0: % diferenças entre antes e depois: nada foi aplicado.', n;
  END IF;
END;
$comparar$;

-- ==============================================================================
-- 8. Verificação final
-- ==============================================================================
DO $verificar$
DECLARE
  v uuid;
BEGIN
  IF has_function_privilege('authenticated', 'public.bmg_quest_sugerir_avaliar(uuid, jsonb)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_quest_linha_meta(uuid, jsonb)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_quest_sistemas_sugestoes(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_quest_sistema_adicionar(uuid, jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V1: privilégios de função errados.';
  END IF;
  -- as funções substituídas mantêm o proacl (CREATE OR REPLACE): as RPC continuam para authenticated, as internas não
  IF NOT has_function_privilege('authenticated', 'public.bmg_quest_responder(uuid, uuid, jsonb, text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_quest_ficha(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_op_bloqueios(uuid, integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V2: privilégios das funções substituídas mudaram.';
  END IF;
  -- as versões validadas continuam sem problemas; as regras de fábrica são válidas na v1
  FOR v IN SELECT id FROM public.bmg_quest_versoes WHERE estado = 'validada' LOOP
    IF jsonb_array_length(public.bmg_quest_validacao(v)) > 0 THEN
      RAISE EXCEPTION 'V3: a versão validada % ficou com problemas: %', v, public.bmg_quest_validacao(v);
    END IF;
    IF EXISTS (SELECT 1 FROM jsonb_each(public.bmg_quest_sugerir_fabrica()) e
                WHERE cardinality(public.bmg_quest_sugerir_problemas(v, e.value)) > 0) THEN
      RAISE EXCEPTION 'V4: as regras de fábrica têm problemas na versão %.', v;
    END IF;
  END LOOP;
  -- a versão validada continua imutável
  BEGIN
    UPDATE public.bmg_quest_linhas SET meta = meta || '{"sugerir": null}'::jsonb
     WHERE versao_id = (SELECT id FROM public.bmg_quest_versoes WHERE estado = 'validada' LIMIT 1);
    RAISE EXCEPTION 'V5: a versão validada deixou-se alterar.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END;
$verificar$;

COMMIT;
