-- =============================================================================
-- 20270137900000: regras salariais do RH com os 10 valores OPCIONAIS.
-- Base de RH (uetjghdkwbywbftedtth).
-- =============================================================================
--
-- Pedido (11/12): nas Regras salariais, cada um dos 10 valores pode ficar por
-- preencher (subsidio_limite_min, subsidio_valor_hora, subsidio_valor_dia,
-- he_pct_dia_util, he_pct_feriado, he_pct_descanso, he_limite_anual_min,
-- iht_pct, km_valor, ajudas_custo_dia). A lista noturnas continua obrigatoria
-- (pode vir vazia).
--
-- O que muda:
--   1. hr_regras_salariais: DROP NOT NULL nas 10 colunas. Os CHECK de intervalo
--      ficam (CHECK aceita NULL); RLS, grants e triggers ficam iguais (o trigger
--      de imutabilidade compara com IS NOT DISTINCT FROM).
--   2. hr_regras_salariais_guardar_core: chave em falta ou null grava NULL; com
--      valor, as validacoes sao as de antes (numero, inteiro/duas casas,
--      intervalo). Corpo feito a partir da versao viva (md5 conferido abaixo).
--   3. hr_horas_extra_pessoa_ctx: com a regra sem he_limite_anual_min, a origem
--      passa a 'omissao' (o valor ja era 6000 por hr_horas_extra_limite_anual_min).
--   4. COMMENT de rpc_hr_regras_salariais_guardar e do core (deixam de dizer
--      «todas obrigatorias»). O corpo da rpc nao muda (nao valida os valores).
--
-- Ja tratam NULL e nao mudam: hr_regras_salariais_json, hr_regras_salariais_em,
-- hr_horas_extra_limite_anual_min (coalesce 6000), km/ajudas em
-- rpc_hr_processamento_lancamento_criar (valor NULL -> lancamento_valor_regra_zero),
-- hr_documento_variaveis.
--
-- Guardas: os md5 (sem \r) dos corpos vivos lidos a 11/12 tem de bater; senao
-- a migracao para sem mexer em nada. No fim confere nulidade, privilegios,
-- SECURITY DEFINER/search_path e os md5 novos.
-- =============================================================================

SET LOCAL lock_timeout = '5s';

DO $guarda$
DECLARE
  r record;
  v_md5 text;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('public.hr_regras_salariais_guardar_core(uuid,date,jsonb,uuid)', 'c8a8d177d869d173984722818d1c4101'),
    ('public.rpc_hr_regras_salariais_guardar(uuid,date,jsonb)',       '7f063b4e8c9f9d5072a5c75d7c44ccd2'),
    ('public.hr_horas_extra_pessoa_ctx(uuid,uuid,date)',              '0f2a96c200f741ff1e28e8a4cb3cbb55')
  ) AS t(fn, md5_sem_cr)
  LOOP
    IF pg_catalog.to_regprocedure(r.fn) IS NULL THEN
      RAISE EXCEPTION 'regras_opcionais_guarda: % nao existe.', r.fn;
    END IF;
    v_md5 := pg_catalog.md5(pg_catalog.replace(pg_catalog.pg_get_functiondef(pg_catalog.to_regprocedure(r.fn)), E'\r', ''));
    IF v_md5 IS DISTINCT FROM r.md5_sem_cr THEN
      RAISE EXCEPTION 'regras_opcionais_guarda: o corpo vivo de % mudou (md5 % em vez de %); refazer a migracao a partir da versao viva.',
        r.fn, v_md5, r.md5_sem_cr;
    END IF;
  END LOOP;
  IF (SELECT pg_catalog.count(*) FROM pg_catalog.pg_proc p
       WHERE p.pronamespace = 'public'::regnamespace
         AND p.proname IN ('hr_regras_salariais_guardar_core', 'rpc_hr_regras_salariais_guardar', 'hr_horas_extra_pessoa_ctx')) <> 3 THEN
    RAISE EXCEPTION 'regras_opcionais_guarda: ha overloads inesperados das funcoes a alterar.';
  END IF;
END;
$guarda$;

-- ---- 1. Colunas opcionais ------------------------------------------------------
ALTER TABLE public.hr_regras_salariais
  ALTER COLUMN subsidio_limite_min DROP NOT NULL,
  ALTER COLUMN subsidio_valor_hora DROP NOT NULL,
  ALTER COLUMN subsidio_valor_dia  DROP NOT NULL,
  ALTER COLUMN he_pct_dia_util     DROP NOT NULL,
  ALTER COLUMN he_pct_feriado      DROP NOT NULL,
  ALTER COLUMN he_pct_descanso     DROP NOT NULL,
  ALTER COLUMN he_limite_anual_min DROP NOT NULL,
  ALTER COLUMN iht_pct             DROP NOT NULL,
  ALTER COLUMN km_valor            DROP NOT NULL,
  ALTER COLUMN ajudas_custo_dia    DROP NOT NULL;

-- ---- 2. hr_regras_salariais_guardar_core (a partir da versao viva) -------------
CREATE OR REPLACE FUNCTION public.hr_regras_salariais_guardar_core(_organization_id uuid, _valido_de date, _regra jsonb, _actor uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE
  k_chaves   constant text[] := ARRAY['subsidio_limite_min', 'subsidio_valor_hora', 'subsidio_valor_dia',
                                      'he_pct_dia_util', 'he_pct_feriado', 'he_pct_descanso',
                                      'he_limite_anual_min', 'iht_pct', 'km_valor', 'ajudas_custo_dia', 'noturnas'];
  k_max_faixas constant integer := 12;
  v_lista    text;
  v_c        record;
  v_num      numeric;
  v_f        record;
  v_ini_txt  text;
  v_fim_txt  text;
  v_inis     time[] := ARRAY[]::time[];
  v_fins     time[] := ARRAY[]::time[];
  v_pcts     numeric[] := ARRAY[]::numeric[];
  v_precos   numeric[] := ARRAY[]::numeric[];
  v_pct      numeric;
  v_preco    numeric;
  v_fechado  date;
  v_ult      record;
  v_antes    jsonb;
  v_id       uuid;
  i          integer;
BEGIN
  IF _organization_id IS NULL OR _valido_de IS NULL OR _regra IS NULL THEN
    RAISE EXCEPTION 'regras_salariais_dados_em_falta: organizacao, data de inicio e regra sao obrigatorias.'
      USING ERRCODE = '23502';
  END IF;
  IF _valido_de < DATE '2000-01-01' OR _valido_de > DATE '2100-12-31' THEN
    RAISE EXCEPTION 'regras_salariais_data_invalida: a data de inicio tem de estar entre 2000 e 2100 (recebido %).', _valido_de
      USING ERRCODE = '23514';
  END IF;
  IF pg_catalog.jsonb_typeof(_regra) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'regras_salariais_valor_invalido: a regra tem de ser um objecto JSON.' USING ERRCODE = '22023';
  END IF;

  -- Chaves: nenhuma desconhecida, tipos certos. Os 10 valores sao opcionais
  -- (chave em falta ou null = grava NULL, desde 20270137900000); so a lista
  -- noturnas e obrigatoria (pode vir vazia).
  SELECT string_agg(k, ', ' ORDER BY k) INTO v_lista
    FROM pg_catalog.jsonb_object_keys(_regra) AS k
   WHERE k <> ALL (k_chaves);
  IF v_lista IS NOT NULL THEN
    RAISE EXCEPTION 'regras_salariais_valor_invalido: chaves desconhecidas: %.', v_lista USING ERRCODE = '22023';
  END IF;
  SELECT string_agg(k, ', ') INTO v_lista
    FROM pg_catalog.unnest(k_chaves[11:11]) AS k
   WHERE pg_catalog.jsonb_typeof(_regra -> k) IS NULL OR pg_catalog.jsonb_typeof(_regra -> k) = 'null';
  IF v_lista IS NOT NULL THEN
    RAISE EXCEPTION 'regras_salariais_dados_em_falta: faltam valores: %.', v_lista USING ERRCODE = '23502';
  END IF;
  SELECT string_agg(k, ', ') INTO v_lista
    FROM pg_catalog.unnest(k_chaves[1:10]) AS k
   WHERE pg_catalog.jsonb_typeof(_regra -> k) NOT IN ('number', 'null');
  IF v_lista IS NOT NULL OR pg_catalog.jsonb_typeof(_regra -> 'noturnas') <> 'array' THEN
    RAISE EXCEPTION 'regras_salariais_valor_invalido: tem de ser numero: %; noturnas tem de ser uma lista.', coalesce(v_lista, '(todos numeros)')
      USING ERRCODE = '22023';
  END IF;

  -- Intervalos e casas decimais (os mesmos dos CHECK da tabela, que ficam como
  -- rede). A mensagem devolve o limite.
  FOR v_c IN
    SELECT * FROM (VALUES
      ('subsidio_limite_min', 1::numeric, 1440::numeric,  true),
      ('subsidio_valor_hora', 0::numeric, 10::numeric,    false),
      ('subsidio_valor_dia',  0::numeric, 50::numeric,    false),
      ('he_pct_dia_util',     0::numeric, 300::numeric,   false),
      ('he_pct_feriado',      0::numeric, 300::numeric,   false),
      ('he_pct_descanso',     0::numeric, 300::numeric,   false),
      ('he_limite_anual_min', 1::numeric, 24000::numeric, true),
      ('iht_pct',             0::numeric, 50::numeric,    false),
      ('km_valor',            0::numeric, 2::numeric,     false),
      ('ajudas_custo_dia',    0::numeric, 300::numeric,   false)
    ) AS t(chave, minimo, maximo, inteiro)
  LOOP
    v_num := (_regra ->> v_c.chave)::numeric;
    -- Valor em falta ou null: fica NULL, sem validar.
    CONTINUE WHEN v_num IS NULL;
    IF v_c.inteiro AND v_num <> pg_catalog.trunc(v_num) THEN
      RAISE EXCEPTION 'regras_salariais_valor_invalido: % tem de ser um numero inteiro de minutos (recebido %).', v_c.chave, v_num
        USING ERRCODE = '22023';
    END IF;
    IF NOT v_c.inteiro AND v_num <> pg_catalog.round(v_num, 2) THEN
      RAISE EXCEPTION 'regras_salariais_valor_invalido: % tem no maximo duas casas decimais (recebido %).', v_c.chave, v_num
        USING ERRCODE = '22023';
    END IF;
    IF v_num < v_c.minimo OR v_num > v_c.maximo THEN
      RAISE EXCEPTION 'regras_salariais_fora_de_intervalo: % tem de estar entre % e % (recebido %).',
        v_c.chave, v_c.minimo, v_c.maximo, v_num
        USING ERRCODE = '23514';
    END IF;
  END LOOP;

  -- Faixas noturnas: validadas antes de escrever; a sobreposicao e do trigger.
  IF pg_catalog.jsonb_array_length(_regra -> 'noturnas') > k_max_faixas THEN
    RAISE EXCEPTION 'regras_salariais_fora_de_intervalo: no maximo % faixas noturnas.', k_max_faixas USING ERRCODE = '23514';
  END IF;
  FOR v_f IN SELECT e.value AS faixa, e.ordinality AS n
               FROM pg_catalog.jsonb_array_elements(_regra -> 'noturnas') WITH ORDINALITY AS e
  LOOP
    IF pg_catalog.jsonb_typeof(v_f.faixa) IS DISTINCT FROM 'object'
       OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_object_keys(v_f.faixa) AS k
                   WHERE k NOT IN ('hora_inicio', 'hora_fim', 'percentagem', 'preco_hora'))
       OR pg_catalog.jsonb_typeof(v_f.faixa -> 'hora_inicio') IS DISTINCT FROM 'string'
       OR pg_catalog.jsonb_typeof(v_f.faixa -> 'hora_fim') IS DISTINCT FROM 'string' THEN
      RAISE EXCEPTION 'regras_salariais_faixa_invalida: a faixa % tem de ter hora_inicio e hora_fim (texto HH:MI) e percentagem ou preco_hora.', v_f.n
        USING ERRCODE = '22023';
    END IF;
    v_ini_txt := v_f.faixa ->> 'hora_inicio';
    v_fim_txt := v_f.faixa ->> 'hora_fim';
    -- Inicio de 00:00 a 23:59; fim de 00:00 a 24:00 (24:00 = fim do dia).
    IF v_ini_txt !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' OR v_fim_txt !~ '^(([01][0-9]|2[0-3]):[0-5][0-9]|24:00)$' THEN
      RAISE EXCEPTION 'regras_salariais_faixa_invalida: a faixa % tem horas fora do formato HH:MI, inicio ate 23:59 e fim ate 24:00 (% a %).', v_f.n, v_ini_txt, v_fim_txt
        USING ERRCODE = '22023';
    END IF;
    IF v_ini_txt = v_fim_txt THEN
      RAISE EXCEPTION 'regras_salariais_faixa_invalida: a faixa % comeca e acaba a mesma hora (%).', v_f.n, v_ini_txt
        USING ERRCODE = '22023';
    END IF;

    v_pct := NULL;
    v_preco := NULL;
    IF pg_catalog.jsonb_typeof(v_f.faixa -> 'percentagem') = 'number' THEN
      v_pct := (v_f.faixa ->> 'percentagem')::numeric;
    ELSIF coalesce(pg_catalog.jsonb_typeof(v_f.faixa -> 'percentagem'), 'null') <> 'null' THEN
      RAISE EXCEPTION 'regras_salariais_faixa_invalida: a percentagem da faixa % tem de ser numero.', v_f.n USING ERRCODE = '22023';
    END IF;
    IF pg_catalog.jsonb_typeof(v_f.faixa -> 'preco_hora') = 'number' THEN
      v_preco := (v_f.faixa ->> 'preco_hora')::numeric;
    ELSIF coalesce(pg_catalog.jsonb_typeof(v_f.faixa -> 'preco_hora'), 'null') <> 'null' THEN
      RAISE EXCEPTION 'regras_salariais_faixa_invalida: o preco_hora da faixa % tem de ser numero.', v_f.n USING ERRCODE = '22023';
    END IF;
    IF (v_pct IS NULL) = (v_preco IS NULL) THEN
      RAISE EXCEPTION 'regras_salariais_faixa_invalida: a faixa % tem de ter percentagem OU preco_hora (nunca os dois nem nenhum).', v_f.n
        USING ERRCODE = '22023';
    END IF;
    IF coalesce(v_pct, v_preco) <> pg_catalog.round(coalesce(v_pct, v_preco), 2) THEN
      RAISE EXCEPTION 'regras_salariais_valor_invalido: o valor da faixa % tem no maximo duas casas decimais.', v_f.n
        USING ERRCODE = '22023';
    END IF;
    IF v_pct IS NOT NULL AND (v_pct <= 0 OR v_pct > 300) THEN
      RAISE EXCEPTION 'regras_salariais_fora_de_intervalo: a percentagem da faixa % tem de ser maior que 0 e ate 300 (recebido %).', v_f.n, v_pct
        USING ERRCODE = '23514';
    END IF;
    IF v_preco IS NOT NULL AND (v_preco <= 0 OR v_preco > 50) THEN
      RAISE EXCEPTION 'regras_salariais_fora_de_intervalo: o preco por hora da faixa % tem de ser maior que 0 e ate 50 (recebido %).', v_f.n, v_preco
        USING ERRCODE = '23514';
    END IF;

    v_inis   := v_inis || v_ini_txt::time;
    v_fins   := v_fins || v_fim_txt::time;
    v_pcts   := v_pcts || v_pct;
    v_precos := v_precos || v_preco;
  END LOOP;

  -- Lock da organizacao (a mesma chave de abrir a folha e das regras do periodo
  -- da folha) e das folhas que acabam a partir da data: fechar uma folha a meio
  -- espera por esta transaccao.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('hr_periodos_processamento:' || _organization_id::text, 0));
  PERFORM 1 FROM public.hr_periodos_processamento pp
   WHERE pp.organization_id = _organization_id AND pp.data_fim >= _valido_de
     FOR SHARE;

  SELECT max(pp.data_fim) INTO v_fechado
    FROM public.hr_periodos_processamento pp
   WHERE pp.organization_id = _organization_id AND pp.estado = 'fechado';
  IF v_fechado IS NOT NULL AND v_fechado >= _valido_de THEN
    RAISE EXCEPTION
      'regras_salariais_periodo_fechado: ha uma folha fechada ate %; a regra nova so pode valer a partir de %.',
      v_fechado, v_fechado + 1
      USING ERRCODE = '23514';
  END IF;

  -- A versao em vigor mais recente (sempre a em aberto).
  SELECT r.id, r.valido_de INTO v_ult
    FROM public.hr_regras_salariais r
   WHERE r.organization_id = _organization_id AND r.substituida_em IS NULL
   ORDER BY r.valido_de DESC
   LIMIT 1
     FOR UPDATE;

  IF v_ult.id IS NOT NULL AND _valido_de < v_ult.valido_de THEN
    RAISE EXCEPTION
      'regras_salariais_data_anterior: ja ha uma versao que comeca em %; a nova tem de comecar nessa data (corrige-a) ou depois.',
      v_ult.valido_de
      USING ERRCODE = '23514';
  END IF;

  IF v_ult.id IS NOT NULL THEN
    v_antes := public.hr_regras_salariais_json(v_ult.id, false);
    IF _valido_de = v_ult.valido_de THEN
      -- Mesma data: a versao mais recente fica substituida (historico) e a nova
      -- toma o lugar dela.
      UPDATE public.hr_regras_salariais r
         SET substituida_em = pg_catalog.now(), substituida_por = _actor
       WHERE r.id = v_ult.id;
    ELSE
      -- Data posterior: fecha a versao em aberto no dia anterior.
      UPDATE public.hr_regras_salariais r
         SET valido_ate = _valido_de - 1
       WHERE r.id = v_ult.id;
      INSERT INTO public.hr_regras_salariais_eventos (organization_id, regra_id, accao, antes, depois, feito_por)
      VALUES (_organization_id, v_ult.id, 'fechar', v_antes, public.hr_regras_salariais_json(v_ult.id, false), _actor);
    END IF;
  END IF;

  INSERT INTO public.hr_regras_salariais
    (organization_id, valido_de, subsidio_limite_min, subsidio_valor_hora, subsidio_valor_dia,
     he_pct_dia_util, he_pct_feriado, he_pct_descanso, he_limite_anual_min,
     iht_pct, km_valor, ajudas_custo_dia, created_by)
  VALUES
    (_organization_id, _valido_de,
     ((_regra ->> 'subsidio_limite_min')::numeric)::integer,
     (_regra ->> 'subsidio_valor_hora')::numeric,
     (_regra ->> 'subsidio_valor_dia')::numeric,
     (_regra ->> 'he_pct_dia_util')::numeric,
     (_regra ->> 'he_pct_feriado')::numeric,
     (_regra ->> 'he_pct_descanso')::numeric,
     ((_regra ->> 'he_limite_anual_min')::numeric)::integer,
     (_regra ->> 'iht_pct')::numeric,
     (_regra ->> 'km_valor')::numeric,
     (_regra ->> 'ajudas_custo_dia')::numeric,
     _actor)
  RETURNING id INTO v_id;

  FOR i IN 1 .. coalesce(pg_catalog.array_length(v_inis, 1), 0) LOOP
    INSERT INTO public.hr_regras_salariais_noturnas (regra_id, hora_inicio, hora_fim, percentagem, preco_hora)
    VALUES (v_id, v_inis[i], v_fins[i], v_pcts[i], v_precos[i]);
  END LOOP;

  INSERT INTO public.hr_regras_salariais_eventos (organization_id, regra_id, accao, antes, depois, feito_por)
  VALUES (_organization_id, v_id,
          CASE WHEN v_ult.id IS NOT NULL AND _valido_de = v_ult.valido_de THEN 'corrigir' ELSE 'criar' END,
          CASE WHEN v_ult.id IS NOT NULL AND _valido_de = v_ult.valido_de THEN v_antes END,
          public.hr_regras_salariais_json(v_id, false), _actor);

  RETURN v_id;
END;
$function$
;

COMMENT ON FUNCTION public.hr_regras_salariais_guardar_core(uuid, date, jsonb, uuid) IS
'INTERNA (sem EXECUTE para ninguem; chamada por rpc_hr_regras_salariais_guardar, que faz o gate e a janela de datas). Valida a regra (sem chaves desconhecidas; os 10 valores sao opcionais: em falta ou null grava NULL; com valor: numero, intervalo, inteiro ou duas casas decimais; noturnas obrigatoria como lista, pode ser vazia; faixas), toma o lock da organizacao, recusa uma data em ou antes do fim de uma folha fechada (regras_salariais_periodo_fechado) ou antes da versao mais recente (regras_salariais_data_anterior). Mesma data da versao mais recente: marca-a substituida e cria a nova (evento corrigir, com o antes). Data posterior: fecha a em aberto no dia anterior (evento fechar) e cria a nova (evento criar). Devolve o id da versao nova. Valores opcionais desde 20270137900000.';

COMMENT ON FUNCTION public.rpc_hr_regras_salariais_guardar(uuid, date, jsonb) IS
'Grava uma versao das regras salariais a partir de _valido_de. _regra: {subsidio_limite_min, subsidio_valor_hora, subsidio_valor_dia, he_pct_dia_util, he_pct_feriado, he_pct_descanso, he_limite_anual_min, iht_pct, km_valor, ajudas_custo_dia, noturnas: [{hora_inicio "HH:MI", hora_fim "HH:MI", percentagem | preco_hora}]}. Os 10 valores sao opcionais (em falta ou null = por definir, grava NULL; com valor sao validados); noturnas e obrigatoria (lista, pode ser vazia). Data: do inicio da folha em curso ate 5 anos para a frente, e nunca em ou antes de uma folha fechada. Fecha a versao em vigor no dia anterior, ou, com a mesma data, substitui-a (fica no historico). Cada gravacao deixa eventos em hr_regras_salariais_eventos. Exige hr.vencimento.codigos.gerir (42501), verificada antes de ler qualquer dado. Devolve o id da versao.';

-- ---- 3. hr_horas_extra_pessoa_ctx (a partir da versao viva) --------------------
CREATE OR REPLACE FUNCTION public.hr_horas_extra_pessoa_ctx(p_organization_id uuid, p_pessoa_id uuid, p_data date, OUT limite_min integer, OUT limite_origem text, OUT feriado_conta boolean, OUT pode boolean)
 RETURNS record
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
  v_pol text;
BEGIN
  SELECT v.politica_feriados INTO v_pol
    FROM public.pessoas_vinculos v
   WHERE v.pessoa_id = p_pessoa_id
     AND v.organization_id = p_organization_id
     AND v.deleted_at IS NULL
     AND public.hr_horas_extra_vinculo_em_vigor(v.estado)
   ORDER BY v.data_inicio DESC
   LIMIT 1;
  limite_min    := public.hr_horas_extra_limite_anual_min(p_organization_id, p_data);
  -- Sem regra em vigor ou regra sem limite anual (NULL): o limite e o de
  -- omissao (6000 min, de hr_horas_extra_limite_anual_min).
  limite_origem := CASE WHEN (public.hr_regras_salariais_em(p_organization_id, p_data) ->> 'he_limite_anual_min') IS NULL
                        THEN 'omissao' ELSE 'regra' END;
  feriado_conta := coalesce(v_pol, 'nao_laboral') <> 'trabalho_habitual';
  pode := coalesce((SELECT a.pode FROM public.pessoas_horas_extra_autorizacao a
                     WHERE a.pessoa_id = p_pessoa_id AND a.organization_id = p_organization_id), false);
END;
$function$
;

COMMENT ON FUNCTION public.hr_horas_extra_pessoa_ctx(uuid, uuid, date) IS
'INTERNA. Contexto de uma pessoa: limite anual da regra salarial em vigor em p_data (origem regra), ou 6000 min sem regra ou com a regra sem limite anual (NULL) (origem omissao); se o feriado conta (politica_feriados do vinculo em vigor HOJE <> trabalho_habitual) e se pode fazer horas extra. Nao le nenhum limite anual por contrato nem hr_horas_extra_config.ano_min. Desde 20270109700000; origem omissao com limite NULL desde 20270137900000.';

-- ---- 4. Conferir ---------------------------------------------------------------
DO $conferir$
DECLARE
  r record;
  v_md5 text;
  v_presas text;
BEGIN
  SELECT pg_catalog.string_agg(a.attname, ', ') INTO v_presas
    FROM pg_catalog.pg_attribute a
   WHERE a.attrelid = 'public.hr_regras_salariais'::regclass
     AND a.attname IN ('subsidio_limite_min', 'subsidio_valor_hora', 'subsidio_valor_dia', 'he_pct_dia_util',
                       'he_pct_feriado', 'he_pct_descanso', 'he_limite_anual_min', 'iht_pct', 'km_valor', 'ajudas_custo_dia')
     AND a.attnotnull;
  IF v_presas IS NOT NULL THEN
    RAISE EXCEPTION 'regras_opcionais_conferir: colunas ainda NOT NULL: %.', v_presas;
  END IF;

  FOR r IN SELECT * FROM (VALUES
    ('public.hr_regras_salariais_guardar_core(uuid,date,jsonb,uuid)', false, false, false, '036cf844c4d70266b590edc31fe9613a'),
    ('public.rpc_hr_regras_salariais_guardar(uuid,date,jsonb)',       true,  false, true,  '7f063b4e8c9f9d5072a5c75d7c44ccd2'),
    ('public.hr_horas_extra_pessoa_ctx(uuid,uuid,date)',              false, false, false, 'f0c9f7684af1b7b5a3f57d7e47f52795')
  ) AS t(fn, auth_exec, anon_exec, secdef, md5_novo)
  LOOP
    IF pg_catalog.has_function_privilege('authenticated', r.fn, 'EXECUTE') IS DISTINCT FROM r.auth_exec
       OR pg_catalog.has_function_privilege('anon', r.fn, 'EXECUTE') IS DISTINCT FROM r.anon_exec
       OR pg_catalog.has_function_privilege('public', r.fn, 'EXECUTE') THEN
      RAISE EXCEPTION 'regras_opcionais_conferir: privilegios de EXECUTE mudaram em %.', r.fn;
    END IF;
    IF (SELECT p.prosecdef IS DISTINCT FROM r.secdef
               OR p.proconfig IS DISTINCT FROM ARRAY['search_path=""']
               OR pg_catalog.pg_get_userbyid(p.proowner) <> 'postgres'
          FROM pg_catalog.pg_proc p WHERE p.oid = pg_catalog.to_regprocedure(r.fn)) THEN
      RAISE EXCEPTION 'regras_opcionais_conferir: SECURITY DEFINER, search_path ou dono mudaram em %.', r.fn;
    END IF;
    v_md5 := pg_catalog.md5(pg_catalog.replace(pg_catalog.pg_get_functiondef(pg_catalog.to_regprocedure(r.fn)), E'\r', ''));
    IF v_md5 IS DISTINCT FROM r.md5_novo THEN
      RAISE EXCEPTION 'regras_opcionais_conferir: o corpo novo de % nao e o esperado (md5 % em vez de %).', r.fn, v_md5, r.md5_novo;
    END IF;
  END LOOP;
END;
$conferir$;
