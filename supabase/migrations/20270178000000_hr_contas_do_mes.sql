-- ==============================================================================
-- 20270178000000 — RH: as contas do mês, a baixa, as férias do 1.º ano e o início do horário (29/12/2026)
-- ==============================================================================
-- 1. Horas extra em dia de trabalho com duas percentagens: a 1.ª hora e as seguintes (he_pct_dia_util_seguintes). Vazio = todas à da 1.ª hora.
-- 2. Férias: acrescentar dias deixa de ser recusado pelo mínimo de 20. No ano de admissão o mínimo é 2 dias por mês completo, até 20.
-- 3. Horário: quem ainda não tem horário para trás pode começar na data do contrato, se esses dias não estiverem numa folha fechada.
-- 4. Nas quatro empresas da BMG (Beta): baixa médica, licença parental e doença de um familiar deixam de ser pagas pela empresa; passam a existir
--    os códigos que pagam as horas extra, o feriado e o descanso; só contam horas extra confirmadas, a partir de 01/12/2026; e a regra que tinha
--    50 % em dia de trabalho fica com 75 % nas horas seguintes.
-- Não apaga nada. SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.hr_regras_salariais') IS NULL
     OR to_regprocedure('public.hr_regras_salariais_guardar_core(uuid,date,jsonb,uuid)') IS NULL
     OR to_regprocedure('public.hr_regras_salariais_json(uuid,boolean)') IS NULL
     OR to_regprocedure('public.hr_horario_planeado_janela_imutavel()') IS NULL
     OR to_regprocedure('public.hr_horas_extra_evento(uuid,uuid,uuid,text,uuid,jsonb)') IS NULL THEN
    RAISE EXCEPTION 'G1: falta uma parte do RH nesta base. Nada foi alterado.';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'hr_regras_salariais' AND column_name = 'he_pct_dia_util_seguintes') THEN
    RAISE EXCEPTION 'G2: esta migração já correu.';
  END IF;
END;
$guardas$;

-- Troca um pedaço do corpo de uma função, mantendo dono, permissões e definições. Pára se o pedaço não estiver lá exatamente uma vez.
CREATE FUNCTION pg_temp.trocar(p_fn text, p_antes text, p_depois text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE v_def text;
BEGIN
  -- Colado no Windows, o texto pode trazer CRLF: compara-se sempre sem ele.
  p_antes := replace(p_antes, E'\r', ''); p_depois := replace(p_depois, E'\r', '');
  v_def := replace(pg_get_functiondef(p_fn::regprocedure), E'\r', '');
  IF (length(v_def) - length(replace(v_def, p_antes, ''))) / length(p_antes) <> 1 THEN
    RAISE EXCEPTION 'T1: a função % mudou e não sei onde mexer (%). Nada foi alterado.', p_fn, left(p_antes, 60);
  END IF;
  EXECUTE replace(v_def, p_antes, p_depois);
END;
$f$;

-- ==============================================================================
-- 1. Horas extra: a 1.ª hora e as seguintes
-- ==============================================================================
ALTER TABLE public.hr_regras_salariais
  ADD COLUMN he_pct_dia_util_seguintes numeric(5,2) NULL,
  ADD CONSTRAINT hr_regras_salariais_he_seguintes_intervalo CHECK (he_pct_dia_util_seguintes BETWEEN 0 AND 300);
COMMENT ON COLUMN public.hr_regras_salariais.he_pct_dia_util_seguintes IS
'Acréscimo (em %) das horas extra em dia de trabalho depois da primeira hora desse dia. NULL = todas à percentagem de he_pct_dia_util. Desde 20270178000000.';

-- Antes de a coluna passar a contar como histórico (mais abaixo): as regras da BMG em vigor com 50 % ficam com 75 % nas horas seguintes.
UPDATE public.hr_regras_salariais r
   SET he_pct_dia_util_seguintes = 75
  FROM public.anew_organizations o
 WHERE o.id = r.organization_id
   AND o.id IN ('00000000-0000-4000-9000-000000000001', '00000000-0000-4000-9000-000000000002', '00000000-0000-4000-9000-000000000003', '00000000-0000-4000-9000-000000000004')
   AND o.metadata ->> 'beta' = 'true'
   AND r.substituida_em IS NULL AND r.valido_ate IS NULL AND r.he_pct_dia_util = 50;

SELECT pg_temp.trocar('public.hr_regras_salariais_imutavel()', 'NEW.ajudas_custo_dia, NEW.created_at)', 'NEW.ajudas_custo_dia, NEW.he_pct_dia_util_seguintes, NEW.created_at)');
SELECT pg_temp.trocar('public.hr_regras_salariais_imutavel()', 'OLD.ajudas_custo_dia, OLD.created_at)', 'OLD.ajudas_custo_dia, OLD.he_pct_dia_util_seguintes, OLD.created_at)');
SELECT pg_temp.trocar('public.hr_regras_salariais_json(uuid,boolean)', $a$'he_pct_feriado',      r.he_pct_feriado,$a$,
  $d$'he_pct_dia_util_seguintes', r.he_pct_dia_util_seguintes,
           'he_pct_feriado',      r.he_pct_feriado,$d$);
SELECT pg_temp.trocar('public.hr_regras_salariais_guardar_core(uuid,date,jsonb,uuid)', $a$'ajudas_custo_dia', 'noturnas'];$a$, $d$'ajudas_custo_dia', 'noturnas',
                                      'he_pct_dia_util_seguintes'];$d$);
SELECT pg_temp.trocar('public.hr_regras_salariais_guardar_core(uuid,date,jsonb,uuid)', 'pg_catalog.unnest(k_chaves[1:10]) AS k', 'pg_catalog.unnest(k_chaves[1:10] || k_chaves[12:12]) AS k');
SELECT pg_temp.trocar('public.hr_regras_salariais_guardar_core(uuid,date,jsonb,uuid)', $a$      ('he_pct_feriado',      0::numeric, 300::numeric,   false),$a$,
  $d$      ('he_pct_dia_util_seguintes', 0::numeric, 300::numeric, false),
      ('he_pct_feriado',      0::numeric, 300::numeric,   false),$d$);
SELECT pg_temp.trocar('public.hr_regras_salariais_guardar_core(uuid,date,jsonb,uuid)', 'iht_pct, km_valor, ajudas_custo_dia, created_by)', 'iht_pct, km_valor, ajudas_custo_dia, he_pct_dia_util_seguintes, created_by)');
SELECT pg_temp.trocar('public.hr_regras_salariais_guardar_core(uuid,date,jsonb,uuid)', $a$     (_regra ->> 'ajudas_custo_dia')::numeric,
$a$, $d$     (_regra ->> 'ajudas_custo_dia')::numeric,
     (_regra ->> 'he_pct_dia_util_seguintes')::numeric,
$d$);

-- ==============================================================================
-- 2. Férias: o mínimo no ano de admissão, e só para quem tira dias
-- ==============================================================================
CREATE FUNCTION public.hr_ausencias_minimo_gozavel(p_pessoa_id uuid, p_organization_id uuid, p_periodo_inicio date)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  -- Artigos 238.º e 239.º do Código do Trabalho: 20 dias úteis; no ano de admissão, 2 por cada mês completo de contrato, até 20.
  SELECT CASE WHEN e.inicio > p_periodo_inicio AND extract(year FROM e.inicio) = extract(year FROM p_periodo_inicio)
              THEN least(20, 2 * extract(month FROM pg_catalog.age(pg_catalog.make_date(extract(year FROM e.inicio)::int + 1, 1, 1), e.inicio)))
              ELSE 20 END::numeric
    FROM (SELECT min(v.data_inicio) AS inicio FROM public.pessoas_vinculos v
           WHERE v.pessoa_id = p_pessoa_id AND v.organization_id = p_organization_id AND v.deleted_at IS NULL) e
$$;
COMMENT ON FUNCTION public.hr_ausencias_minimo_gozavel(uuid, uuid, date) IS
'INTERNA. Dias úteis de férias que têm de ficar para gozar no período: 20, ou no ano de admissão 2 por mês completo de contrato (até 20). Desde 20270178000000.';
REVOKE ALL ON FUNCTION public.hr_ausencias_minimo_gozavel(uuid, uuid, date) FROM PUBLIC, anon, authenticated, service_role;

SELECT pg_temp.trocar('public.hr_ausencias_minimo_legal_ferias()', 'IF v_gozavel < 20.00 THEN',
  $d$-- Só trava quem tira dias: acrescentar dias (ou anular uma venda) nunca deixa a pessoa com menos do que tinha.
  IF coalesce(CASE WHEN NEW.anulado_em IS NULL THEN NEW.dias END, 0)
       < (CASE WHEN TG_OP = 'UPDATE' THEN coalesce(CASE WHEN OLD.anulado_em IS NULL THEN OLD.dias END, 0) ELSE 0 END)
     AND v_gozavel < public.hr_ausencias_minimo_gozavel(NEW.pessoa_id, NEW.organization_id, NEW.periodo_inicio) THEN$d$);
SELECT pg_temp.trocar('public.rpc_hr_ausencia_ajustar_saldo(uuid,uuid,uuid,date,date,numeric,text,text,text)', 'IF v_gozavel < 20.00 THEN',
  'IF _dias < 0 AND v_gozavel < public.hr_ausencias_minimo_gozavel(_pessoa_id, _organization_id, _periodo_inicio) THEN');

-- ==============================================================================
-- 3. O primeiro horário pode começar na data do contrato
-- ==============================================================================
CREATE FUNCTION public.hr_horario_primeiro_desde(p_pessoa_id uuid, p_organization_id uuid, p_desde date)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p_desde IS NOT NULL
     AND (auth.uid() IS NULL OR public.has_anew_permission_in_org(auth.uid(), 'hr.pessoas.horario.edit', p_organization_id))
     -- nunca antes do primeiro contrato
     AND p_desde >= (SELECT min(v.data_inicio) FROM public.pessoas_vinculos v
                      WHERE v.pessoa_id = p_pessoa_id AND v.organization_id = p_organization_id AND v.deleted_at IS NULL)
     -- ainda não há horário nenhum para trás (as linhas desta mesma gravação não contam)
     AND NOT EXISTS (SELECT 1 FROM public.pessoas_horario_planeado h
                      WHERE h.pessoa_id = p_pessoa_id AND h.deleted_at IS NULL AND h.created_at < pg_catalog.now()
                        AND (h.data < CURRENT_DATE OR (h.dia_semana IS NOT NULL AND (h.valido_de IS NULL OR h.valido_de < CURRENT_DATE))))
     -- nem mexe numa folha já fechada
     AND NOT EXISTS (SELECT 1 FROM public.hr_periodos_processamento pp
                      WHERE pp.organization_id = p_organization_id AND pp.estado = 'fechado' AND pp.data_fim >= p_desde)
$$;
COMMENT ON FUNCTION public.hr_horario_primeiro_desde(uuid, uuid, date) IS
'O primeiro horário de uma pessoa pode começar num dia já passado? Só se não houver nenhum horário para trás, nunca antes do primeiro contrato nem dentro de uma folha fechada, e só para quem pode editar horários. Usada por hr_horario_planeado_janela_imutavel. Desde 20270178000000.';
REVOKE ALL ON FUNCTION public.hr_horario_primeiro_desde(uuid, uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hr_horario_primeiro_desde(uuid, uuid, date) TO authenticated, service_role;

SELECT pg_temp.trocar('public.hr_horario_planeado_janela_imutavel()',
  'OR (NEW.dia_semana IS NOT NULL AND (NEW.valido_de IS NULL OR NEW.valido_de < CURRENT_DATE))',
  'OR (NEW.dia_semana IS NOT NULL AND (NEW.valido_de IS NULL OR NEW.valido_de < CURRENT_DATE)
             AND NOT public.hr_horario_primeiro_desde(NEW.pessoa_id, NEW.organization_id, NEW.valido_de))');

-- ==============================================================================
-- 4. As quatro empresas da BMG
-- ==============================================================================
DO $bmg$
DECLARE v_org record; v_desde constant date := DATE '2026-12-01'; v_autor uuid; v_auth uuid;
BEGIN
  FOR v_org IN SELECT o.id FROM public.anew_organizations o
                WHERE o.id IN ('00000000-0000-4000-9000-000000000001', '00000000-0000-4000-9000-000000000002', '00000000-0000-4000-9000-000000000003', '00000000-0000-4000-9000-000000000004')
                  AND o.metadata ->> 'beta' = 'true'
  LOOP
    -- Quem paga estes dias é a Segurança Social.
    UPDATE public.hr_ausencias_tipos t SET remunerada = false
     WHERE t.organization_id = v_org.id AND t.deleted_at IS NULL AND t.remunerada
       AND t.codigo IN ('BAIXA_MEDICA', 'LICENCA_PARENTAL', 'DOENCA_FAMILIAR');

    -- A percentagem que conta é a das regras salariais; a do código é só a de origem.
    INSERT INTO public.hr_codigos_processamento (organization_id, codigo, nome, descricao, activo, modo_calculo, percentagem, origem_automatica)
    SELECT v_org.id, c.codigo, c.nome, c.descricao, true, 'percentagem_hora_normal', c.pct, c.origem
      FROM (VALUES
        ('HEX', 'Horas extra em dia de trabalho', 'Paga a hora mais a percentagem das regras salariais.', 50::numeric, 'horas_extra'),
        ('HEF', 'Trabalho em dia feriado',        'Paga a hora mais a percentagem das regras salariais.', 100::numeric, 'feriado_trabalhado'),
        ('HED', 'Trabalho em dia de descanso',    'Paga a hora mais a percentagem das regras salariais.', 100::numeric, 'descanso_trabalhado')
      ) AS c(codigo, nome, descricao, pct, origem)
     WHERE NOT EXISTS (SELECT 1 FROM public.hr_codigos_processamento x
                        WHERE x.organization_id = v_org.id AND ((x.activo AND x.origem_automatica = c.origem) OR lower(btrim(x.codigo)) = lower(c.codigo)));

    -- Só contam as horas extra confirmadas. Não mexe em quem já escolheu, nem numa folha fechada.
    IF NOT EXISTS (SELECT 1 FROM public.hr_horas_extra_config c WHERE c.organization_id = v_org.id AND c.aprovacao_conta_desde IS NOT NULL)
       AND NOT EXISTS (SELECT 1 FROM public.hr_periodos_processamento pp WHERE pp.organization_id = v_org.id AND pp.estado = 'fechado' AND pp.data_fim >= v_desde) THEN
      -- Fica registado em nome de quem corre este ficheiro: o Rúben, ou quem gere a assiduidade desta empresa.
      SELECT u.id, u.auth_user_id INTO v_autor, v_auth FROM public.anew_users u
       WHERE u.deleted_at IS NULL AND u.auth_user_id IS NOT NULL AND public.has_anew_permission_in_org(u.auth_user_id, 'hr.assiduidade.gerir', v_org.id)
       ORDER BY (lower(u.name) LIKE 'rúben%' OR lower(u.name) LIKE 'ruben%') DESC, u.created_at, u.id LIMIT 1;
      IF v_autor IS NULL THEN
        RAISE NOTICE 'Ninguém gere a assiduidade de %: as horas extra dessa empresa ficam como estavam.', v_org.id;
        CONTINUE;
      END IF;
      INSERT INTO public.hr_horas_extra_config (organization_id, aprovacao_conta_desde, updated_by) VALUES (v_org.id, v_desde, v_autor)
      ON CONFLICT (organization_id) DO UPDATE SET aprovacao_conta_desde = EXCLUDED.aprovacao_conta_desde, updated_by = EXCLUDED.updated_by, updated_at = now();
      INSERT INTO public.pessoas_horas_extra_eventos (organization_id, pessoa_id, hora_extra_id, acao, ator_auth_uid, ator_id, dados)
      VALUES (v_org.id, NULL, NULL, 'config_alterada', v_auth, v_autor, jsonb_build_object('campo', 'aprovacao_conta_desde', 'antes', NULL, 'depois', v_desde));
    END IF;
  END LOOP;
END;
$bmg$;

DO $verificar$
BEGIN
  IF has_function_privilege('authenticated', 'public.hr_regras_salariais_guardar_core(uuid,date,jsonb,uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.hr_regras_salariais_json(uuid,boolean)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.hr_ausencias_minimo_gozavel(uuid,uuid,date)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.hr_horario_primeiro_desde(uuid,uuid,date)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.rpc_hr_ausencia_ajustar_saldo(uuid,uuid,uuid,date,date,numeric,text,text,text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.rpc_hr_ausencia_ajustar_saldo(uuid,uuid,uuid,date,date,numeric,text,text,text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V1: as permissões das funções não ficaram como deviam.';
  END IF;
END;
$verificar$;

NOTIFY pgrst, 'reload schema';
COMMIT;
