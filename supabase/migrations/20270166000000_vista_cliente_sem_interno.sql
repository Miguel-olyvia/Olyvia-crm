-- ============================================================
-- 20270166000000 a vista do cliente sem os dados internos da obra
-- ============================================================
-- 16/12/2026 (peso da Mudelar na memória do Supabase, testarh).
--
-- O que se viu:
--   - neg_vista_cliente_guardar é a função que mais escreve na base: 41 MB de WAL em 1 711 chamadas desde 14/12 (22 % de tudo).
--     Cada vez que alguém abre os Negócios, o ecrã republica as vistas de todos os negócios com obra (131 chamadas em 20 s às 14:50,
--     com o pico de memória: 1,36 → 2,08 GB de memória comprometida e 12 → 30 ligações).
--   - As 131 vistas da Mudelar foram regravadas às 15:19 sem nenhuma obra ter mudado nas 8 horas antes: a vista muda conforme quem
--     a monta (outro browser, outro utilizador). A chave exata ainda não está isolada (ver o relatório de 16/12).
--   - Dentro de cada vista ia a obra inteira, também o que é só da equipa e do servidor: agentes (104 kB), aprendizagem (461 kB),
--     mudancasPlano (804 kB), cópias antes de juntar e a marca _leve. A aprendizagem e o mudancasPlano mudam conforme a obra foi lida
--     leve ou inteira. Medido a 16/12: o texto das vistas passa de 7,47 MB para 6,01 MB (134 das 168 vistas mudam). O portal não usa
--     nenhuma destas chaves, e não as devia ver (textos internos e ids dos técnicos).
--
-- O que muda:
--   1. Cópias: copias.negocio_vista_cliente_20261216 (a tabela inteira) e copias.funcoes_20261216 (a definição de
--      neg_vista_cliente_guardar antes desta migration).
--   2. neg_vista_cliente_guardar tira de d.obra as chaves agentes, aprendizagem, mudancasPlano, equipasReserva, copiaAntesDeJuntar,
--      copiasAntesDeJuntar e _leve ANTES de calcular a marca. Assim, um ecrã antigo (ainda sem a correção de vistaCliente.ts) que
--      publica a mesma vista com outros agentes, ou com a obra lida leve, dá a mesma marca e não regrava nada. O resto fica igual.
--   3. Limpa as vistas já gravadas (tira as mesmas chaves e recalcula a marca). Não mexe em atualizada_em nem em atualizada_por.
--   4. Verificações no fim: o número de vistas não muda, nenhuma fica com as chaves internas, as marcas batem certo.
--
-- Não mexe em ops_obra, nos planos das obras (1050 e 1015 incluídas), nem em nenhuma outra função.
-- Reversão (só como migration nova): repor a função a partir de copias.funcoes_20261216 e, se for preciso, as vistas a partir de
-- copias.negocio_vista_cliente_20261216 (o ecrã volta a publicá-las de qualquer forma na próxima abertura dos Negócios).
-- ============================================================
SET lock_timeout = '5s';
SET statement_timeout = '120s';

DO $g$ BEGIN
  IF to_regclass('public.negocio_vista_cliente') IS NULL THEN
    RAISE EXCEPTION 'Falta a tabela negocio_vista_cliente.';
  END IF;
  IF to_regprocedure('public.neg_vista_cliente_guardar(uuid,uuid,jsonb)') IS NULL THEN
    RAISE EXCEPTION 'Falta neg_vista_cliente_guardar(uuid, uuid, jsonb).';
  END IF;
  -- a função na base tem de ser a de 20270122900000 (a última que a redefine); se alguém a mudou depois, rever antes de aplicar
  IF position('20270122900000: o auto de receção' IN pg_get_functiondef('public.neg_vista_cliente_guardar(uuid,uuid,jsonb)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'neg_vista_cliente_guardar não é a de 20270122900000: rever antes de aplicar 20270166000000.';
  END IF;
  IF position('20270166000000' IN pg_get_functiondef('public.neg_vista_cliente_guardar(uuid,uuid,jsonb)'::regprocedure)) > 0 THEN
    RAISE EXCEPTION '20270166000000 já está aplicada.';
  END IF;
  IF to_regclass('copias.negocio_vista_cliente_20261216') IS NOT NULL OR to_regclass('copias.funcoes_20261216') IS NOT NULL THEN
    RAISE EXCEPTION 'As cópias de 20270166000000 já existem: rever antes de aplicar.';
  END IF;
END $g$;

-- 1. Cópias
CREATE SCHEMA IF NOT EXISTS copias;
CREATE TABLE copias.negocio_vista_cliente_20261216 AS
  SELECT * FROM public.negocio_vista_cliente;
CREATE TABLE copias.funcoes_20261216 AS
  SELECT 'public.neg_vista_cliente_guardar(uuid,uuid,jsonb)'::text AS funcao,
         pg_get_functiondef('public.neg_vista_cliente_guardar(uuid,uuid,jsonb)'::regprocedure) AS definicao,
         now() AS copiada_em;
REVOKE ALL ON copias.negocio_vista_cliente_20261216, copias.funcoes_20261216 FROM PUBLIC, anon, authenticated;

-- 2. A função, igual à de 20270122900000 mais o passo 20270166000000
CREATE OR REPLACE FUNCTION public.neg_vista_cliente_guardar(p_org uuid, p_negocio_id uuid, p_vista jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_marca text;
  v_n     integer;
  v_velha jsonb;
BEGIN
  -- 20270111100000: a vista do cliente é publicada por quem lê o negócio inteiro; com a leitura reduzida (sem pessoas.view, com
  -- negocios.obra.executar) a vista sairia sem a proposta, o contrato e os pagamentos
  IF p_org IS NOT NULL AND public.fn_neg_so_execucao(p_org, 'pessoas.view') THEN
    RAISE EXCEPTION 'Sem permissão (pessoas.view): a vista do cliente é publicada por quem vê o negócio inteiro.' USING ERRCODE = 'CT001';
  END IF;
  IF p_org IS NULL OR p_negocio_id IS NULL
     OR NOT (public.fn_cat_pode(p_org, 'pessoas.edit') OR public.fn_cat_pode(p_org, 'negocios.obra.planear') OR public.fn_cat_pode(p_org, 'negocios.obra.executar')) THEN
    RAISE EXCEPTION 'Sem permissão (pessoas.edit ou negocios.obra).' USING ERRCODE = 'CT001';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.negocios n WHERE n.id = p_negocio_id AND n.organization_id = p_org AND n.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'Sem permissão (pessoas.edit ou negocios.obra).' USING ERRCODE = 'CT001';
  END IF;
  -- 20270112210000: só num negócio do seu âmbito (só-executar: as obras onde trabalha; senão o âmbito de pessoas.edit)
  IF NOT public.fn_neg_negocio_no_ambito(p_org, p_negocio_id, 'pessoas.edit') THEN
    RAISE EXCEPTION 'Sem permissão (pessoas.edit ou negocios.obra): este negócio está fora do seu âmbito.' USING ERRCODE = 'CT001';
  END IF;
  IF p_vista IS NULL OR jsonb_typeof(p_vista) IS DISTINCT FROM 'object' OR jsonb_typeof(p_vista -> 'd') IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Dados inválidos: a vista do cliente tem de ter o negócio (d).' USING ERRCODE = 'NE006';
  END IF;
  -- sem o estado dos materiais (quem gravou não tinha as encomendas carregadas): fica o da vista gravada, se for a mesma encomenda
  IF NOT (p_vista ? 'ec') THEN
    SELECT x.vista INTO v_velha FROM public.negocio_vista_cliente x WHERE x.negocio_id = p_negocio_id AND x.organization_id = p_org;
    IF v_velha ? 'ec' AND (v_velha #>> '{d,obra,ec,ref}') IS NOT NULL AND (v_velha #>> '{d,obra,ec,ref}') = (p_vista #>> '{d,obra,ec,ref}') THEN
      p_vista := p_vista || jsonb_build_object('ec', v_velha -> 'ec');
    END IF;
  END IF;
  -- 20270122900000: o auto de receção que o cliente vê é o da obra gravada (obra_guardar_negocio só o deixa emitir com as parcelas
  -- pagas), nunca o que veio na vista: um auto recusado pela obra não chega ao portal por aqui.
  IF jsonb_typeof(p_vista #> '{d,obra}') = 'object' THEN
    p_vista := jsonb_set(p_vista, '{d,obra}', ((p_vista #> '{d,obra}') - 'auto')
      || coalesce((SELECT jsonb_build_object('auto', o.estado_emylia->'auto') FROM public.ops_obra o
                   WHERE o.negocio_id = p_negocio_id AND o.organization_id = p_org AND jsonb_typeof(o.estado_emylia->'auto') = 'object'
                   LIMIT 1), '{}'::jsonb));
    -- 20270166000000: o que é só da equipa e do servidor não vai para o cliente (vistaCliente.ts OBRA_INTERNA tira as mesmas).
    -- Sai antes da marca: a mesma vista com outros agentes, ou com a obra lida leve, não se regrava.
    p_vista := jsonb_set(p_vista, '{d,obra}', (p_vista #> '{d,obra}')
      - ARRAY['agentes', 'aprendizagem', 'mudancasPlano', 'equipasReserva', 'copiaAntesDeJuntar', 'copiasAntesDeJuntar', '_leve']);
  END IF;
  IF octet_length(p_vista::text) > 6 * 1024 * 1024 THEN
    RAISE EXCEPTION 'Dados inválidos: a vista do cliente passa de 6 MB.' USING ERRCODE = 'NE006';
  END IF;
  v_marca := md5(p_vista::text);
  INSERT INTO public.negocio_vista_cliente AS x (negocio_id, organization_id, vista, marca, atualizada_em, atualizada_por)
  VALUES (p_negocio_id, p_org, p_vista, v_marca, now(), public.current_business_user_id())
  ON CONFLICT (negocio_id) DO UPDATE
     SET vista = EXCLUDED.vista, marca = EXCLUDED.marca, atualizada_em = now(), atualizada_por = EXCLUDED.atualizada_por
   WHERE x.marca IS DISTINCT FROM EXCLUDED.marca AND x.organization_id = EXCLUDED.organization_id;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN jsonb_build_object('gravada', v_n > 0, 'marca', v_marca);
END;
$function$;

REVOKE ALL ON FUNCTION public.neg_vista_cliente_guardar(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.neg_vista_cliente_guardar(uuid, uuid, jsonb) TO authenticated;

-- 3. As vistas já gravadas, sem as chaves internas (só as que as têm)
UPDATE public.negocio_vista_cliente x
   SET vista = jsonb_set(x.vista, '{d,obra}', (x.vista #> '{d,obra}')
                 - ARRAY['agentes', 'aprendizagem', 'mudancasPlano', 'equipasReserva', 'copiaAntesDeJuntar', 'copiasAntesDeJuntar', '_leve']),
       marca = md5(jsonb_set(x.vista, '{d,obra}', (x.vista #> '{d,obra}')
                 - ARRAY['agentes', 'aprendizagem', 'mudancasPlano', 'equipasReserva', 'copiaAntesDeJuntar', 'copiasAntesDeJuntar', '_leve'])::text)
 WHERE jsonb_typeof(x.vista #> '{d,obra}') = 'object'
   AND (x.vista #> '{d,obra}') ?| ARRAY['agentes', 'aprendizagem', 'mudancasPlano', 'equipasReserva', 'copiaAntesDeJuntar', 'copiasAntesDeJuntar', '_leve'];

-- 4. Verificações
DO $v$
DECLARE
  v_antes  integer;
  v_depois integer;
  v_resto  integer;
  v_marcas integer;
BEGIN
  SELECT count(*) INTO v_antes FROM copias.negocio_vista_cliente_20261216;
  SELECT count(*) INTO v_depois FROM public.negocio_vista_cliente;
  IF v_antes <> v_depois THEN
    RAISE EXCEPTION 'Verificação: % vistas antes e % depois.', v_antes, v_depois;
  END IF;
  SELECT count(*) INTO v_resto FROM public.negocio_vista_cliente x
   WHERE (x.vista #> '{d,obra}') ?| ARRAY['agentes', 'aprendizagem', 'mudancasPlano', 'equipasReserva', 'copiaAntesDeJuntar', 'copiasAntesDeJuntar', '_leve'];
  IF v_resto > 0 THEN
    RAISE EXCEPTION 'Verificação: % vistas ainda têm chaves internas da obra.', v_resto;
  END IF;
  SELECT count(*) INTO v_marcas FROM public.negocio_vista_cliente x WHERE x.marca IS DISTINCT FROM md5(x.vista::text);
  IF v_marcas > 0 THEN
    RAISE EXCEPTION 'Verificação: % vistas com a marca errada.', v_marcas;
  END IF;
  IF position('20270166000000' IN pg_get_functiondef('public.neg_vista_cliente_guardar(uuid,uuid,jsonb)'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'Verificação: a função nova não ficou gravada.';
  END IF;
END $v$;

COMMENT ON FUNCTION public.neg_vista_cliente_guardar(uuid, uuid, jsonb) IS
  'Grava a vista do cliente de um negócio (só se a marca mudou). 20270166000000: sem agentes, aprendizagem, mudancasPlano, equipasReserva, cópias e _leve da obra.';

-- O que ficou (para ver no resultado do SQL editor)
SELECT (SELECT count(*) FROM public.negocio_vista_cliente) AS vistas,
       (SELECT pg_size_pretty(sum(octet_length(vista::text))) FROM copias.negocio_vista_cliente_20261216) AS texto_antes,
       (SELECT pg_size_pretty(sum(octet_length(vista::text))) FROM public.negocio_vista_cliente) AS texto_depois,
       (SELECT pg_size_pretty(sum(pg_column_size(vista))) FROM copias.negocio_vista_cliente_20261216) AS guardado_antes,
       (SELECT pg_size_pretty(sum(pg_column_size(vista))) FROM public.negocio_vista_cliente) AS guardado_depois;
