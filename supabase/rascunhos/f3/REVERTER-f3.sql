-- ==============================================================================
-- REVERTER-f3.sql — reversão das 4 migrações da Fase 3 (20270162000000…030000), pela ordem inversa
-- ==============================================================================
-- RASCUNHO (16/12/2026) — DESENHO, NÃO APLICAR sem aprovação do utilizador. SÓ base RH (uetjghdkwbywbftedtth).
-- ATENÇÃO: apaga os contratos, avenças, registos de faturas e cobranças BMG. Exportar antes se houver dados reais.
-- Cada secção é independente (pode reverter-se só a 4, ou a 3 e a 4, etc.), mas sempre de baixo para cima: 4 → 3 → 2 → 1.
-- Nenhum objeto que não seja da F3 é apagado; a secção 4 repõe as duas funções da Fase 1 tal como estavam vivas a 16/12.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

-- ------------------------------------------------------------------------------
-- 4. 20270162030000 — repor bmg_oc_json e bmg_ler_ocorrencias (definição viva de 16/12, md5 88dd919e… e ca81f293…)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.bmg_oc_json(p_id uuid, p_editar uuid[], p_executar uuid[], p_aprovar uuid[])
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT jsonb_build_object(
    'id', o.id, 'numero', o.numero, 'edificio_id', o.edificio_id, 'edificio_nome', e.nome,
    'organization_id', o.organization_id, 'empresa', public.bmg_nome_curto(o.organization_id),
    'espaco_id', o.espaco_id, 'espaco_nome', s.nome, 'equipamento_id', o.equipamento_id, 'equipamento_nome', q.nome,
    'titulo', o.titulo, 'descricao', o.descricao, 'tipo', o.tipo, 'prioridade', o.prioridade, 'estado', o.estado,
    'origem', o.origem, 'responsavel_pessoa_id', o.responsavel_pessoa_id, 'responsavel_nome', o.responsavel_nome,
    'criada_em', o.criada_em, 'resolvida_em', o.resolvida_em, 'sla_horas', o.sla_horas,
    'sla_limite', CASE WHEN o.sla_horas IS NULL THEN NULL ELSE o.criada_em + make_interval(hours => o.sla_horas) END,
    'fora_contrato', o.fora_contrato, 'orcamento_extra', o.orcamento_extra,
    'estimativa', (SELECT jsonb_build_object('id', x.id, 'versao', x.versao, 'valor', x.valor, 'estado', x.estado,
                                             'enviada_em', x.enviada_em, 'decidida_em', x.decidida_em)
                     FROM public.bmg_estimativas x WHERE x.ocorrencia_id = o.id ORDER BY x.versao DESC LIMIT 1),
    'material_n', (SELECT count(*) FROM public.bmg_ocorrencia_material m WHERE m.ocorrencia_id = o.id),
    'pode_editar', o.organization_id = ANY (p_editar),
    'pode_executar', o.organization_id = ANY (p_executar) OR o.organization_id = ANY (p_editar),
    'pode_aprovar', o.tipo = 'corretiva' AND (o.organization_id = ANY (p_aprovar) OR e.organization_id = ANY (p_aprovar))
                    AND coalesce((SELECT x.estado FROM public.bmg_estimativas x WHERE x.ocorrencia_id = o.id
                                   ORDER BY x.versao DESC LIMIT 1) = 'enviada', false))
  FROM public.bmg_ocorrencias o
  JOIN public.bmg_edificios e ON e.id = o.edificio_id
  LEFT JOIN public.bmg_espacos s ON s.id = o.espaco_id
  LEFT JOIN public.bmg_equipamentos q ON q.id = o.equipamento_id
  WHERE o.id = p_id
$function$;

CREATE OR REPLACE FUNCTION public.bmg_ler_ocorrencias(p_org uuid, p_filtros jsonb DEFAULT '{}'::jsonb, p_limite integer DEFAULT 50, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  f jsonb := coalesce(p_filtros, '{}'::jsonb);
  v_lim integer := least(greatest(coalesce(p_limite, 50), 1), 200);
  v_off integer := greatest(coalesce(p_offset, 0), 0);
  v_amb uuid[]; v_amb_grupo uuid[]; v_eds_grupo uuid[];
  v_editar uuid[]; v_executar uuid[]; v_aprovar uuid[];
  v_estado text := coalesce(nullif(f ->> 'estado', ''), 'abertas');
  v_ed uuid := nullif(f ->> 'edificio_id', '')::uuid;
  v_emp uuid := nullif(f ->> 'empresa_org_id', '')::uuid;
  v_q text := nullif(btrim(f ->> 'pesquisa'), '');
  v_total integer; v_kpis jsonb; v_itens jsonb;
  v_vazio jsonb;
BEGIN
  v_vazio := jsonb_build_object('total', 0, 'limite', v_lim, 'offset', v_off,
               'kpis', jsonb_build_object('abertas', 0, 'sla_ultrapassado', 0, 'sla_em_risco', 0, 'extras_por_faturar', 0),
               'itens', '[]'::jsonb);
  IF auth.uid() IS NULL OR p_org IS NULL THEN RETURN v_vazio; END IF;
  IF v_estado NOT IN ('abertas', 'aberta', 'em_curso', 'resolvida', 'todas') THEN
    RAISE EXCEPTION 'BMG005: filtro de estado invÃ¡lido.' USING ERRCODE = '22023';
  END IF;
  v_amb := ARRAY(SELECT a FROM public.bmg_orgs_ambito(p_org) a WHERE a IN (SELECT public.bmg_orgs_com_perm('bmg.ocorrencias.ver')));
  v_amb_grupo := ARRAY(SELECT a FROM public.bmg_orgs_ambito(p_org) a
                        WHERE a IN (SELECT public.bmg_orgs_com_perm('bmg.ocorrencias.ver_grupo_edificio')));
  IF cardinality(v_amb) = 0 AND cardinality(v_amb_grupo) = 0 THEN RETURN v_vazio; END IF;
  v_eds_grupo := ARRAY(SELECT DISTINCT l.edificio_id FROM public.bmg_edificio_orgs l
                        WHERE l.organization_id = ANY (v_amb_grupo) AND (l.ate IS NULL OR l.ate >= current_date));
  v_editar  := ARRAY(SELECT x FROM public.bmg_orgs_com_perm('bmg.ocorrencias.editar') x WHERE public.org_modulo_ativo(x, 'bmg_edificios'));
  v_executar := ARRAY(SELECT public.bmg_orgs_executar());
  v_aprovar := ARRAY(SELECT x FROM public.bmg_orgs_com_perm('bmg.ocorrencias.aprovar_estimativa') x WHERE public.org_modulo_ativo(x, 'bmg_edificios'));

  WITH base AS (
    SELECT o.id, o.estado, o.prioridade, o.tipo, o.titulo, o.numero, e.nome AS ed_nome, o.criada_em AS criada,
           CASE WHEN o.sla_horas IS NULL THEN NULL ELSE o.criada_em + make_interval(hours => o.sla_horas) END AS sla_lim,
           o.sla_horas AS sla_h, o.fora_contrato AS fora, o.orcamento_extra AS extra
      FROM public.bmg_ocorrencias o JOIN public.bmg_edificios e ON e.id = o.edificio_id
     WHERE (o.organization_id = ANY (v_amb) OR o.edificio_id = ANY (v_eds_grupo))
       AND (v_ed IS NULL OR o.edificio_id = v_ed)
       AND (v_emp IS NULL OR o.organization_id = v_emp)
  ), filtrada AS (
    SELECT * FROM base t
     WHERE (CASE v_estado WHEN 'abertas' THEN t.estado IN ('aberta', 'em_curso') WHEN 'todas' THEN true ELSE t.estado = v_estado END)
       AND (nullif(f ->> 'prioridade', '') IS NULL OR t.prioridade = f ->> 'prioridade')
       AND (nullif(f ->> 'tipo', '') IS NULL OR t.tipo = f ->> 'tipo')
       AND (v_q IS NULL OR t.titulo ILIKE '%' || v_q || '%' OR t.numero ILIKE '%' || v_q || '%' OR t.ed_nome ILIKE '%' || v_q || '%')
  ), pagina AS (
    SELECT * FROM filtrada
     ORDER BY sla_lim NULLS LAST, array_position(ARRAY['alta', 'media', 'baixa'], prioridade), criada DESC, id
     LIMIT v_lim OFFSET v_off
  )
  SELECT
    (SELECT jsonb_build_object(
       'abertas', count(*) FILTER (WHERE estado IN ('aberta', 'em_curso')),
       'sla_ultrapassado', count(*) FILTER (WHERE estado IN ('aberta', 'em_curso') AND sla_lim < now()),
       'sla_em_risco', count(*) FILTER (WHERE estado IN ('aberta', 'em_curso') AND sla_lim >= now()
                                        AND sla_lim - now() < make_interval(hours => sla_h) * 0.3),
       'extras_por_faturar', count(*) FILTER (WHERE fora AND extra > 0)) FROM base),
    (SELECT count(*) FROM filtrada),
    (SELECT coalesce(jsonb_agg(public.bmg_oc_json(t.id, v_editar, v_executar, v_aprovar)
                               ORDER BY t.sla_lim NULLS LAST, array_position(ARRAY['alta', 'media', 'baixa'], t.prioridade), t.criada DESC, t.id),
                     '[]'::jsonb) FROM pagina t)
    INTO v_kpis, v_total, v_itens;
  RETURN jsonb_build_object('total', v_total, 'limite', v_lim, 'offset', v_off, 'kpis', v_kpis, 'itens', v_itens);
END;
$function$;

DO $v4$
BEGIN
  IF md5(pg_get_functiondef('public.bmg_ler_ocorrencias(uuid,jsonb,integer,integer)'::regprocedure)) <> 'ca81f2939bf9cd6af70dbc48499dcf47'
     OR md5(pg_get_functiondef('public.bmg_oc_json(uuid,uuid[],uuid[],uuid[])'::regprocedure)) <> '88dd919e60913fb247c8eea4ab416660' THEN
    RAISE NOTICE 'R4: as definições repostas não dão o md5 de 16/12 (diferença de espaços?) — comparar à mão com pg_get_functiondef.';
  END IF;
END;
$v4$;

-- ------------------------------------------------------------------------------
-- 3. 20270162020000 — tarefa do cron
-- ------------------------------------------------------------------------------
SELECT cron.unschedule(jobid) FROM cron.job WHERE jobname = 'bmg-contratos-rotina-diaria';

-- ------------------------------------------------------------------------------
-- 2. 20270162010000 — faturação
-- ------------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_bmg_ocorrencias_20_extra_faturado ON public.bmg_ocorrencias;
DROP FUNCTION IF EXISTS public.bmg_ler_fatura(uuid);
DROP FUNCTION IF EXISTS public.bmg_ler_faturas(uuid, jsonb, integer, integer);
DROP FUNCTION IF EXISTS public.bmg_ler_faturacao(uuid, date);
DROP FUNCTION IF EXISTS public.bmg_anular_cobranca(uuid, text);
DROP FUNCTION IF EXISTS public.bmg_registar_cobranca(jsonb);
DROP FUNCTION IF EXISTS public.bmg_anular_fatura(uuid, text);
DROP FUNCTION IF EXISTS public.bmg_registar_fatura(jsonb);
DROP FUNCTION IF EXISTS public.bmg_anular_avenca(uuid, text, boolean);
DROP FUNCTION IF EXISTS public.bmg_gerar_avencas(uuid, date);
DROP FUNCTION IF EXISTS public.bmg_fatura_json(uuid, uuid[]);
DROP FUNCTION IF EXISTS public.bmg_fatura_estado_cobranca(text, numeric, numeric, date);
DROP FUNCTION IF EXISTS public.bmg_fatura_cobrado(uuid);
DROP FUNCTION IF EXISTS public.bmg_dia_util(uuid, date, integer);
DROP FUNCTION IF EXISTS public.bmg_e_feriado(uuid, date);
DROP FUNCTION IF EXISTS public.bmg_pascoa(integer);
DROP FUNCTION IF EXISTS public.bmg_trg_ocorrencia_extra_faturado();
DROP TABLE IF EXISTS public.bmg_cobrancas;
DROP TABLE IF EXISTS public.bmg_fatura_extras;
DROP TABLE IF EXISTS public.bmg_avencas;
DROP TABLE IF EXISTS public.bmg_faturas;

-- ------------------------------------------------------------------------------
-- 1. 20270162000000 — contratos
-- ------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.bmg_sla_contrato(uuid, uuid);
DROP FUNCTION IF EXISTS public.bmg_ler_prazos_contratos(uuid, uuid, integer);
DROP FUNCTION IF EXISTS public.bmg_ler_contrato(uuid);
DROP FUNCTION IF EXISTS public.bmg_ler_contratos(uuid, jsonb, integer, integer);
DROP FUNCTION IF EXISTS public.bmg_anular_atualizacao(uuid, text);
DROP FUNCTION IF EXISTS public.bmg_atualizar_contrato(uuid, text, numeric, date, date, text, text);
DROP FUNCTION IF EXISTS public.bmg_terminar_contrato(uuid, date, text);
DROP FUNCTION IF EXISTS public.bmg_retirar_denuncia(uuid, text);
DROP FUNCTION IF EXISTS public.bmg_denunciar_contrato(uuid, date, text, text);
DROP FUNCTION IF EXISTS public.bmg_renovar_contrato(uuid, text);
DROP FUNCTION IF EXISTS public.bmg_ativar_contrato(uuid);
DROP FUNCTION IF EXISTS public.bmg_guardar_contrato(jsonb);
DROP FUNCTION IF EXISTS public.bmg_rotina_contratos(uuid);
DROP FUNCTION IF EXISTS public.bmg_contrato_anular_avencas_depois(uuid, date);
DROP FUNCTION IF EXISTS public.bmg_contrato_criar(jsonb, text, uuid);
DROP FUNCTION IF EXISTS public.bmg_contrato_json(uuid, uuid[]);
DROP FUNCTION IF EXISTS public.bmg_contrato_evento(uuid, text, text, jsonb);
DROP FUNCTION IF EXISTS public.bmg_servico_da_empresa(text, uuid);
DROP FUNCTION IF EXISTS public.bmg_contrato_estado_vista(text, date);
DROP FUNCTION IF EXISTS public.bmg_contrato_valor_em(uuid, date);
DROP FUNCTION IF EXISTS public.bmg_hoje();
DROP TABLE IF EXISTS public.bmg_contrato_eventos;
DROP TABLE IF EXISTS public.bmg_contrato_atualizacoes;
DROP TABLE IF EXISTS public.bmg_contratos;
-- contador CT-AAAA-nnnn (tabela da Fase 1; só as linhas da série CT)
DELETE FROM public.bmg_contadores WHERE serie = 'CT';

-- registo das versões (só se tiverem sido registadas à mão, como nas Fases 0 e 1)
DELETE FROM supabase_migrations.schema_migrations
 WHERE version IN ('20270162000000', '20270162010000', '20270162020000', '20270162030000');

COMMIT;
