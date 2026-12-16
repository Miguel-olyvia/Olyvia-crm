-- ==============================================================================
-- 20270162030000 — BMG-Services, Fase 3 (4/4): as ocorrências passam a saber se o extra já foi faturado
-- ==============================================================================
-- Aplicada na base RH (uetjghdkwbywbftedtth) a 16/12/2026 pela rhq.ps1, com registo manual (sem db push). Depende de 20270162010000.
-- Ligação do protótipo (ligacoes.md): «Extra faturado → Ocorrência: a ocorrência mostra "extra X €, faturado a dd/mm" ou
-- "por faturar"», e o KPI «Extras por faturar» deixa de contar os que já foram faturados.
--
-- ÚNICA migração da F3 com CREATE OR REPLACE de funções EXISTENTES (da Fase 1, BMG). Partida da definição VIVA na base RH a
-- 16/12/2026 (pg_get_functiondef), não do ficheiro do repositório:
--   bmg_ler_ocorrencias(uuid,jsonb,integer,integer)  md5 ca81f2939bf9cd6af70dbc48499dcf47
--   bmg_oc_json(uuid,uuid[],uuid[],uuid[])           md5 88dd919e60913fb247c8eea4ab416660
-- A guarda aborta se alguma delas tiver mudado desde então. Diferenças (só acrescentos; nada sai):
--   · bmg_oc_json: + 'extra_faturado_em', 'extra_fatura_numero', 'extra_faturado_valor' (NULL se não faturado).
--   · bmg_ler_ocorrencias: na CTE base + coluna fat (extra faturado); KPI extras_por_faturar = fora AND extra > 0 AND NOT fat.
-- Assinaturas, SECURITY DEFINER, search_path e privilégios (CREATE OR REPLACE mantém os GRANT) iguais.
-- Reversão: REVERTER-f3.sql (secção 4) repõe as duas definições vivas de 16/12.
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_fatura_extras') IS NULL OR to_regclass('public.bmg_faturas') IS NULL THEN
    RAISE EXCEPTION 'G1: falta 20270162010000.';
  END IF;
  IF md5(pg_get_functiondef('public.bmg_ler_ocorrencias(uuid,jsonb,integer,integer)'::regprocedure)) <> 'ca81f2939bf9cd6af70dbc48499dcf47' THEN
    RAISE EXCEPTION 'G2: bmg_ler_ocorrencias mudou desde 16/12 — refazer este ficheiro a partir da definição viva.';
  END IF;
  IF md5(pg_get_functiondef('public.bmg_oc_json(uuid,uuid[],uuid[],uuid[])'::regprocedure)) <> '88dd919e60913fb247c8eea4ab416660' THEN
    RAISE EXCEPTION 'G2: bmg_oc_json mudou desde 16/12 — refazer este ficheiro a partir da definição viva.';
  END IF;
END;
$guardas$;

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
    -- F3: extra faturado (data de emissão e número da fatura registada; NULL = por faturar)
    'extra_faturado_em', xf.data_emissao, 'extra_fatura_numero', xf.numero, 'extra_faturado_valor', xf.valor,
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
  LEFT JOIN LATERAL (SELECT f.data_emissao, f.numero, fx.valor
                       FROM public.bmg_fatura_extras fx JOIN public.bmg_faturas f ON f.id = fx.fatura_id
                      WHERE fx.ocorrencia_id = o.id AND fx.estado = 'faturado' LIMIT 1) xf ON true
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
    RAISE EXCEPTION 'BMG005: filtro de estado inválido.' USING ERRCODE = '22023';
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
           o.sla_horas AS sla_h, o.fora_contrato AS fora, o.orcamento_extra AS extra,
           -- F3: extra já faturado (registo de fatura não anulado)
           EXISTS (SELECT 1 FROM public.bmg_fatura_extras fx WHERE fx.ocorrencia_id = o.id AND fx.estado = 'faturado') AS fat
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
       'extras_por_faturar', count(*) FILTER (WHERE fora AND extra > 0 AND NOT fat)) FROM base),
    (SELECT count(*) FROM filtrada),
    (SELECT coalesce(jsonb_agg(public.bmg_oc_json(t.id, v_editar, v_executar, v_aprovar)
                               ORDER BY t.sla_lim NULLS LAST, array_position(ARRAY['alta', 'media', 'baixa'], t.prioridade), t.criada DESC, t.id),
                     '[]'::jsonb) FROM pagina t)
    INTO v_kpis, v_total, v_itens;
  RETURN jsonb_build_object('total', v_total, 'limite', v_lim, 'offset', v_off, 'kpis', v_kpis, 'itens', v_itens);
END;
$function$;

DO $verificar$
BEGIN
  IF has_function_privilege('authenticated', 'public.bmg_oc_json(uuid,uuid[],uuid[],uuid[])', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_ler_ocorrencias(uuid,jsonb,integer,integer)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V1: os privilégios das funções de ocorrências mudaram.';
  END IF;
END;
$verificar$;

COMMIT;
