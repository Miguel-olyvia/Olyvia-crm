-- ==============================================================================
-- 20270183000000 — a BMInvest passa para dentro da BMG Services (29/12/2026)
-- ==============================================================================
-- 1. Hierarquia: a BMInvest Beta fica debaixo da BMG Services Beta, ao lado da BM24, da BMClean e da BMConcierge.
-- 2. Ponto e pessoas: quem gere a BMG Services passa a ver também as pessoas e as picagens da BMInvest.
-- 3. Mapa de orçamento: as pessoas da BMInvest contam como estrutura, tal como as da BMG Services (não prestam serviço em edifícios).
-- Não dá acesso a ninguém (isso foi o «BMG 50»), não apaga nada e pode correr duas vezes. Corre depois do «BMG 49».
-- SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $hierarquia$
DECLARE v_mae uuid; v_filha uuid; v_n integer;
BEGIN
  SELECT count(*), (array_agg(o.id))[1] INTO v_n, v_mae FROM public.anew_organizations o
   WHERE o.name = 'BMG Services Beta' AND o.deleted_at IS NULL AND o.metadata ->> 'beta' = 'true';
  IF v_n <> 1 THEN RAISE EXCEPTION 'H1: esperava uma «BMG Services Beta» e encontrei %. Nada foi alterado.', v_n; END IF;
  SELECT count(*), (array_agg(o.id))[1] INTO v_n, v_filha FROM public.anew_organizations o
   WHERE o.name = 'BMInvest Beta' AND o.deleted_at IS NULL AND o.metadata ->> 'beta' = 'true';
  IF v_n <> 1 THEN RAISE EXCEPTION 'H2: esperava uma «BMInvest Beta» e encontrei %. Corre primeiro o «BMG 49». Nada foi alterado.', v_n; END IF;
  IF EXISTS (SELECT 1 FROM public.anew_hierarchy h WHERE h.child_org_id = v_filha AND h.parent_org_id IS DISTINCT FROM v_mae) THEN
    RAISE EXCEPTION 'H3: a BMInvest já está dentro de outra empresa. Nada foi alterado.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.anew_hierarchy h WHERE h.parent_org_id = v_filha) THEN
    RAISE EXCEPTION 'H4: a BMInvest tem empresas dentro dela. Nada foi alterado.';
  END IF;
  INSERT INTO public.anew_hierarchy (parent_org_id, child_org_id, relationship_type, is_primary)
  SELECT v_mae, v_filha, 'parent_of', true
   WHERE NOT EXISTS (SELECT 1 FROM public.anew_hierarchy h WHERE h.parent_org_id = v_mae AND h.child_org_id = v_filha);
END;
$hierarquia$;

-- A mãe passa a contar também com a BMInvest (tipo «holding»). O resto fica como estava.
CREATE OR REPLACE FUNCTION public.bmg_beta_ponto_empresas(p_org uuid, OUT mae uuid, OUT empresas uuid[])
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_tipo text;
BEGIN
  empresas := '{}';
  -- o ponto anda com o RH da BMG Beta (módulo bmg_rh)
  IF p_org IS NULL OR NOT public.org_modulo_ativo(p_org, 'bmg_rh') THEN RETURN; END IF;
  SELECT op.tipo_negocio INTO v_tipo FROM public.org_perfil op WHERE op.organization_id = p_org;
  IF v_tipo = 'gestao_fm' THEN
    mae := p_org;
    empresas := ARRAY(SELECT p_org UNION SELECT h.child_org_id FROM public.anew_hierarchy h
                        JOIN public.org_perfil op ON op.organization_id = h.child_org_id AND op.tipo_negocio IN ('limpeza', 'manutencao', 'concierge', 'holding')
                       WHERE h.parent_org_id = p_org AND lower(h.relationship_type) = 'parent_of');
  ELSIF v_tipo IN ('limpeza', 'manutencao', 'concierge', 'holding') THEN
    empresas := ARRAY[p_org];
    SELECT h.parent_org_id INTO mae
      FROM public.anew_hierarchy h JOIN public.org_perfil op ON op.organization_id = h.parent_org_id AND op.tipo_negocio = 'gestao_fm'
     WHERE h.child_org_id = p_org AND lower(h.relationship_type) = 'parent_of'
     LIMIT 1;
  END IF;
END;
$function$;

DO $custo$
DECLARE
  v_def  text := pg_get_functiondef('public.bmg_beta_custo_pessoas(uuid)'::regprocedure);
  v_de   text := 'p.organization_id = v_mae AS da_mae';
  v_para text := '(p.organization_id = v_mae OR op.tipo_negocio IS NOT DISTINCT FROM ''holding'') AS da_mae';
BEGIN
  IF position(v_para IN v_def) > 0 THEN RETURN; END IF;
  IF (length(v_def) - length(replace(v_def, v_de, ''))) / length(v_de) <> 1 THEN
    RAISE EXCEPTION 'H5: a conta dos custos das pessoas não é a que eu esperava. Nada foi alterado.';
  END IF;
  EXECUTE replace(v_def, v_de, v_para);
END;
$custo$;

-- As empresas que ficam dentro da BMG Services.
SELECT f.name AS dentro_da_bmg_services FROM public.anew_hierarchy h
  JOIN public.anew_organizations m ON m.id = h.parent_org_id AND m.name = 'BMG Services Beta' AND m.deleted_at IS NULL
  JOIN public.anew_organizations f ON f.id = h.child_org_id AND f.deleted_at IS NULL ORDER BY f.name;
COMMIT;
