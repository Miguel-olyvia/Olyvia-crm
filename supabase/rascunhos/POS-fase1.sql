-- =============================================================================
-- POS-fase1.sql — verificações depois de aplicar a Fase 1 BMG + DADOS-demo (só leitura: BEGIN … ROLLBACK)
-- =============================================================================
-- Só base de RH (uetjghdkwbywbftedtth), via rhq.ps1. Devolve UMA linha JSON:
--   versoes     as 4 versões registadas em schema_migrations
--   contagens   linhas demo por tabela
--   papeis      bmg.ocorrencias.* dos papéis BMG
--   por_perfil  o que cada perfil vê (as contas de teste recebem o papel só dentro desta transação):
--               carteira, ocorrências visíveis (RLS), pode criar na ficha, pode executar/editar numa ocorrência da empresa
-- =============================================================================
BEGIN;

CREATE FUNCTION pg_temp.como(p_uid uuid, p_sql text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE r text;
BEGIN
  BEGIN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    EXECUTE p_sql INTO r;
    EXECUTE 'RESET ROLE';
    PERFORM set_config('request.jwt.claims', '{}', true);
    RETURN coalesce(r, '(null)');
  EXCEPTION WHEN OTHERS THEN
    RETURN 'ERRO: ' || SQLERRM;
  END;
END $f$;

CREATE TEMP TABLE t_out (k text, v jsonb) ON COMMIT DROP;

DO $pos$
DECLARE
  v_bmgest uuid; v_bm24 uuid; v_bmclean uuid; v_mudelar uuid;
  v_ed uuid; v_oc24 uuid; v_occl uuid;
  v_r record; v_perf jsonb := '[]'::jsonb; v_org uuid; v_oc uuid;
BEGIN
  SELECT id INTO STRICT v_bmgest  FROM public.anew_organizations WHERE name ILIKE 'BMGest,%' AND deleted_at IS NULL;
  SELECT id INTO STRICT v_bm24    FROM public.anew_organizations WHERE name ILIKE 'BM24,%' AND deleted_at IS NULL;
  SELECT id INTO STRICT v_bmclean FROM public.anew_organizations WHERE name ILIKE 'BMClean,%' AND deleted_at IS NULL;
  SELECT id INTO STRICT v_mudelar FROM public.anew_organizations WHERE name = 'Mudelar';
  SELECT id INTO v_ed FROM public.bmg_edificios WHERE demo AND nome = 'Edifício República 50';
  SELECT id INTO v_oc24 FROM public.bmg_ocorrencias WHERE demo AND organization_id = v_bm24 AND edificio_id = v_ed ORDER BY numero LIMIT 1;
  SELECT id INTO v_occl FROM public.bmg_ocorrencias WHERE demo AND organization_id = v_bmclean AND edificio_id = v_ed ORDER BY numero LIMIT 1;

  INSERT INTO t_out VALUES ('versoes', (SELECT jsonb_agg(version ORDER BY version) FROM supabase_migrations.schema_migrations
                                        WHERE version IN ('20270160100000', '20270160110000', '20270160120000', '20270160130000')));
  INSERT INTO t_out VALUES ('contagens', jsonb_build_object(
    'edificios', (SELECT count(*) FROM public.bmg_edificios WHERE demo), 'espacos', (SELECT count(*) FROM public.bmg_espacos WHERE demo),
    'equipamentos', (SELECT count(*) FROM public.bmg_equipamentos WHERE demo), 'inspecoes', (SELECT count(*) FROM public.bmg_inspecoes WHERE demo),
    'ocorrencias', (SELECT count(*) FROM public.bmg_ocorrencias WHERE demo), 'estimativas', (SELECT count(*) FROM public.bmg_estimativas WHERE demo),
    'registos', (SELECT jsonb_object_agg(tabela, n) FROM (SELECT tabela, count(*) n FROM public.bmg_demo_registos GROUP BY 1) x),
    'movimentos_oc', (SELECT count(*) FROM public.stock_movements WHERE document_number LIKE 'OC-%'
                        AND warehouse_id IN (SELECT registo_id FROM public.bmg_demo_registos WHERE tabela = 'warehouses'))));
  INSERT INTO t_out VALUES ('papeis', (SELECT jsonb_object_agg(r.code, (SELECT string_agg(replace(rp.permission_code, 'bmg.ocorrencias.', ''), '+' ORDER BY rp.permission_code)
                                                                    FROM public.anew_role_permissions rp WHERE rp.role_id = r.id AND rp.permission_code LIKE 'bmg.ocorrencias.%'))
                                      FROM public.anew_roles r WHERE r.organization_id IN (v_bmgest, v_bm24, v_bmclean) AND r.deleted_at IS NULL
                                       AND r.code IN ('gestor_fm', 'direcao_bmg', 'concierge', 'tecnico_de_manutencao', 'responsavel_bm24',
                                                      'tecnico_de_limpeza', 'responsavel_bmclean')));

  -- contas só da nike: papel BMG só dentro desta transação
  INSERT INTO public.anew_memberships (user_id, organization_id, role_id, status)
  SELECT u.id, x.org, r.id, 'active'
    FROM (VALUES ('c49d5947-f11d-4115-94c2-7008714b2f63'::uuid, v_bmgest, 'gestor_fm'),
                 ('cdf7f5f6-d3e6-4034-8331-1a3fd2bd05d7'::uuid, v_bm24, 'tecnico_de_manutencao'),
                 ('37069e32-c4ce-47f1-f42f-9e2a89eb92a3'::uuid, v_bm24, 'responsavel_bm24'),
                 ('2cb022af-e95b-4b5a-acad-65336333a908'::uuid, v_bmclean, 'tecnico_de_limpeza'),
                 ('007a341a-4bce-9626-1efa-4593c7804ea7'::uuid, v_bmclean, 'responsavel_bmclean')) AS x(uid, org, code)
    JOIN public.anew_users u ON u.auth_user_id = x.uid
    JOIN public.anew_roles r ON r.organization_id = x.org AND r.code = x.code AND r.deleted_at IS NULL;

  FOR v_r IN SELECT * FROM (VALUES
      ('Gestor FM (BMGest)',        'c49d5947-f11d-4115-94c2-7008714b2f63'::uuid, 'g'),
      ('Técnico manutenção (BM24)', 'cdf7f5f6-d3e6-4034-8331-1a3fd2bd05d7'::uuid, 'm'),
      ('Responsável BM24',          '37069e32-c4ce-47f1-f42f-9e2a89eb92a3'::uuid, 'm'),
      ('Técnico limpeza (BMClean)', '2cb022af-e95b-4b5a-acad-65336333a908'::uuid, 'c'),
      ('Responsável BMClean',       '007a341a-4bce-9626-1efa-4593c7804ea7'::uuid, 'c'),
      ('Mudelar (comercial)',       '38519017-6ac9-4712-a80a-300a70e9d4e8'::uuid, 'x'),
      ('De fora (só nike)',         '460560eb-0b48-4d25-b5ed-97c61f68a963'::uuid, 'x')) AS x(nome, uid, emp) ORDER BY 1 LOOP
    v_org := CASE v_r.emp WHEN 'g' THEN v_bmgest WHEN 'm' THEN v_bm24 WHEN 'c' THEN v_bmclean ELSE v_mudelar END;
    v_oc  := CASE v_r.emp WHEN 'c' THEN v_occl ELSE v_oc24 END;
    v_perf := v_perf || jsonb_build_array(jsonb_build_object(
      'perfil', v_r.nome,
      'carteira', pg_temp.como(v_r.uid, format('SELECT public.bmg_ler_carteira(%L) ->> ''total''', v_org)),
      'ocorrencias_rls', pg_temp.como(v_r.uid, 'SELECT count(*)::text FROM public.bmg_ocorrencias'),
      'edificios_rls', pg_temp.como(v_r.uid, 'SELECT count(*)::text FROM public.bmg_edificios'),
      'criar_na_ficha', pg_temp.como(v_r.uid, format('SELECT public.bmg_ler_edificio(%L) -> ''permissoes'' ->> ''criar_ocorrencia''', v_ed)),
      'ocorrencia_executar_editar', pg_temp.como(v_r.uid, format('SELECT (public.bmg_ler_ocorrencia(%L) -> ''ocorrencia'' ->> ''pode_executar'') || ''/'' || (public.bmg_ler_ocorrencia(%L) -> ''ocorrencia'' ->> ''pode_editar'')', v_oc, v_oc))));
  END LOOP;
  INSERT INTO t_out VALUES ('por_perfil', v_perf);
END;
$pos$;

SELECT jsonb_object_agg(k, v) AS resultado FROM t_out;

ROLLBACK;
