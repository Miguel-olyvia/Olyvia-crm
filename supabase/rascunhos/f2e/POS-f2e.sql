-- ==============================================================================
-- POS-f2e.sql — verificação da F2e BMG (20270163400000/410000/420000: diagnóstico por problemas). SÓ LEITURA: BEGIN … ROLLBACK.
-- ==============================================================================
-- Base: só RH (uetjghdkwbywbftedtth), via rhq.ps1. Como o POS-f2d, muda TEMPORARIAMENTE o papel da Catarina na BMGest
-- (comercial_bmg; depois gestor_fm e financeiro_bmg) — o ROLLBACK desfaz. O administrador de sistema mais antigo da BMGest
-- faz de Direção. Começa por tirar os problemas da DEMO-f2e (só nesta transação), para não depender dela.
-- Leads [DEMO]: LD-2026-0001 (só S3), 0007 (Embaixada, em Diagnóstico, S3+S4), 0008 (Orçamento, Best, S2+S3+S4),
-- 0009 (proposta apresentada), 0010 (S2, proposta congelada), 0012 (ganha) e 0013 (Promotores imobiliários).
-- Uma linha por verificação: {ord, teste, ok, detalhe}. Tudo ok = como desenhado.
-- ==============================================================================
BEGIN;

CREATE TEMP TABLE t_pos (ord serial, teste text, ok boolean, detalhe text) ON COMMIT DROP;
GRANT ALL ON t_pos TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE t_pos_ord_seq TO authenticated;

CREATE FUNCTION pg_temp.quem(p_uid uuid) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE 'RESET ROLE';
  IF p_uid IS NULL THEN PERFORM set_config('request.jwt.claims', '', true); RETURN; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
END;
$f$;
CREATE FUNCTION pg_temp.err(p_sql text) RETURNS text LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE p_sql;
  RETURN 'sem erro';
EXCEPTION WHEN OTHERS THEN
  RETURN left(SQLERRM, 160);
END;
$f$;
GRANT EXECUTE ON FUNCTION pg_temp.err(text) TO authenticated;

DO $pos$
DECLARE
  k_mud constant uuid := '38519017-6ac9-4712-a80a-300a70e9d4e8';   -- conta só da Mudelar (comercial)
  v_bmgest uuid; v_cat uuid; v_mem uuid; v_adm uuid;
  l1 uuid; l7 uuid; l8 uuid; l9 uuid; l10 uuid; l12 uuid; l13 uuid;
  v_bib1 uuid; v_bib2 uuid; v_q uuid; v_item uuid;
  p1 uuid; p2 uuid; p3 uuid; p4 uuid; p5 uuid; p6 uuid;
  z7 uuid; z8 uuid; f7 uuid;
  r jsonb; r2 jsonb; c jsonb; c2 jsonb; e1 text; e2 text; e3 text; e4 text; e5 text; e6 text; v_n bigint; v_ok boolean; v_txt text;
  v_hoje date := public.bmg_hoje();
  v_calc0 jsonb;
BEGIN
  SELECT organization_id INTO STRICT v_bmgest FROM public.bmg_oportunidades WHERE demo AND numero = 'LD-2026-0010';
  SELECT u.auth_user_id, m.id INTO STRICT v_cat, v_mem FROM public.anew_users u JOIN public.anew_memberships m ON m.user_id = u.id
   WHERE u.email = 'catarina.ferreira@bmlar.pt' AND m.organization_id = v_bmgest;
  SELECT u.auth_user_id INTO STRICT v_adm FROM public.anew_users u JOIN public.anew_memberships m ON m.user_id = u.id
    JOIN public.anew_roles rr ON rr.id = m.role_id
   WHERE m.organization_id = v_bmgest AND m.status = 'active' AND rr.code = 'system_admin' AND u.deleted_at IS NULL
   ORDER BY u.created_at, u.id LIMIT 1;
  SELECT id INTO STRICT l1  FROM public.bmg_oportunidades WHERE demo AND numero = 'LD-2026-0001';
  SELECT id INTO STRICT l7  FROM public.bmg_oportunidades WHERE demo AND numero = 'LD-2026-0007';
  SELECT id INTO STRICT l8  FROM public.bmg_oportunidades WHERE demo AND numero = 'LD-2026-0008';
  SELECT id INTO STRICT l9  FROM public.bmg_oportunidades WHERE demo AND numero = 'LD-2026-0009';
  SELECT id INTO STRICT l10 FROM public.bmg_oportunidades WHERE demo AND numero = 'LD-2026-0010';
  SELECT id INTO STRICT l12 FROM public.bmg_oportunidades WHERE demo AND numero = 'LD-2026-0012';
  SELECT id INTO STRICT l13 FROM public.bmg_oportunidades WHERE demo AND numero = 'LD-2026-0013';
  v_bib1 := public.bmg_diag_bib_em_vigor(v_bmgest);
  SELECT z.linha_id INTO z7 FROM public.bmg_quest_linhas_lead(l7, 'zonas') z ORDER BY z.ordem LIMIT 1;
  SELECT z.linha_id INTO z8 FROM public.bmg_quest_linhas_lead(l8, 'zonas') z ORDER BY z.ordem LIMIT 1;
  SELECT f.linha_id INTO f7 FROM public.bmg_quest_linhas_lead(l7, 'fotos') f ORDER BY f.ordem LIMIT 1;
  v_calc0 := public.bmg_op_calcular(l8);   -- o preço da 0008 antes de lhe juntar problemas
  -- sem a demonstração (só nesta transação)
  DELETE FROM public.bmg_op_problemas WHERE origem <> 'migracao';
  UPDATE public.anew_memberships SET role_id = (SELECT id FROM public.anew_roles WHERE organization_id = v_bmgest AND code = 'comercial_bmg')
   WHERE id = v_mem;

  -- ------------------------------------------------------------ 0. objetos
  INSERT INTO t_pos (teste, ok, detalhe)
  SELECT '00 3 tabelas novas com RLS e só SELECT para authenticated; 15 RPC; internas sem EXECUTE; gatilhos',
         count(*) = 3 AND bool_and(c2.relrowsecurity)
         AND NOT EXISTS (SELECT 1 FROM information_schema.role_table_grants g WHERE g.table_schema = 'public'
                          AND g.table_name IN ('bmg_diag_bib_versoes', 'bmg_diag_bib_itens', 'bmg_op_problemas')
                          AND g.grantee IN ('authenticated', 'anon') AND (g.privilege_type <> 'SELECT' OR g.grantee = 'anon'))
         AND (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
               WHERE n.nspname = 'public' AND p.proname LIKE 'bmg\_diag\_%' AND has_function_privilege('authenticated', p.oid, 'EXECUTE')) = 15
         AND NOT has_function_privilege('authenticated', 'public.bmg_diag_compat(uuid)', 'EXECUTE')
         AND NOT has_function_privilege('authenticated', 'public.bmg_diag_aplicar(public.bmg_oportunidades, public.bmg_op_problemas, jsonb)', 'EXECUTE')
         AND (SELECT count(*) FROM pg_trigger WHERE tgname IN ('trg_bmg_op_respostas_20_diag_legado', 'trg_bmg_quest_seccoes_20_diag_legado',
                                                               'trg_bmg_diag_bib_itens_10_imutavel', 'trg_bmg_op_problemas_10_max_proposta')) = 4,
         count(*)::text
    FROM pg_class c2 JOIN pg_namespace n ON n.oid = c2.relnamespace
   WHERE n.nspname = 'public' AND c2.relname IN ('bmg_diag_bib_versoes', 'bmg_diag_bib_itens', 'bmg_op_problemas');

  -- ------------------------------------------------------------ 1. biblioteca v1
  e1 := pg_temp.err(format('UPDATE public.bmg_diag_bib_itens SET titulo = titulo || %L WHERE versao_id = %L', ' x', v_bib1));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('01 biblioteca v1 validada: 24 problemas típicos completos, regras válidas, imutável (BMG112)',
    (SELECT estado = 'validada' AND versao = 1 FROM public.bmg_diag_bib_versoes WHERE id = v_bib1)
    AND (SELECT count(*) FROM public.bmg_diag_bib_itens WHERE versao_id = v_bib1) = 24
    AND public.bmg_diag_bib_validacao(v_bib1) = '[]'::jsonb
    AND (SELECT count(DISTINCT area) FROM public.bmg_diag_bib_itens WHERE versao_id = v_bib1) = 5
    AND e1 LIKE 'BMG112%', e1);

  -- ------------------------------------------------------------ 2. migração sem perda
  SELECT count(*) INTO v_n FROM public.bmg_oportunidades o
   WHERE num_nonnulls(public.bmg_quest_var(o.id, 'diag.problemas'), public.bmg_quest_var(o.id, 'diag.solucao'), public.bmg_quest_var(o.id, 'diag.resultado')) > 0
     AND (public.bmg_diag_compat(o.id) ->> 'problemas') IS NOT DISTINCT FROM (public.bmg_quest_var(o.id, 'diag.problemas') #>> '{}')
     AND (public.bmg_diag_compat(o.id) ->> 'solucao') IS NOT DISTINCT FROM (public.bmg_quest_var(o.id, 'diag.solucao') #>> '{}')
     AND (public.bmg_diag_compat(o.id) ->> 'resultado') IS NOT DISTINCT FROM (public.bmg_quest_var(o.id, 'diag.resultado') #>> '{}')
     AND public.bmg_diag_legado(o.id) IS NOT NULL;
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('02 migração: cada lead com diagnóstico antigo tem problemas (origem migracao, na proposta, sem serviço) e o diapositivo 04 lê os mesmos textos; legado legível',
    v_n = (SELECT count(*) FROM public.bmg_oportunidades o WHERE num_nonnulls(public.bmg_quest_var(o.id, 'diag.problemas'),
                public.bmg_quest_var(o.id, 'diag.solucao'), public.bmg_quest_var(o.id, 'diag.resultado')) > 0)
    AND v_n = (SELECT count(DISTINCT oportunidade_id) FROM public.bmg_op_problemas WHERE origem = 'migracao')
    AND NOT EXISTS (SELECT 1 FROM public.bmg_op_problemas WHERE origem = 'migracao' AND (servico IS NOT NULL OR NOT na_proposta)),
    v_n || ' leads');

  -- ------------------------------------------------------------ 3. perguntas antigas só de leitura
  SELECT p.id INTO STRICT v_q FROM public.bmg_quest_perguntas p WHERE p.versao_id = public.bmg_quest_versao_lead(l7) AND p.variavel = 'diag.solucao';
  PERFORM pg_temp.quem(v_cat);
  e1 := pg_temp.err(format('SELECT public.bmg_guardar_lead(%L::jsonb)', jsonb_build_object('id', l7, 'diag_problemas', 'novo')));
  e2 := pg_temp.err(format('SELECT public.bmg_quest_responder(%L, %L, %L::jsonb)', l7, v_q, '"x"'));
  e3 := pg_temp.err(format('SELECT public.bmg_quest_responder(%L, %L, NULL)', l8, v_q));
  PERFORM pg_temp.quem(NULL);
  e4 := pg_temp.err(format('DELETE FROM public.bmg_op_respostas WHERE oportunidade_id = %L AND pergunta_id = %L', l8, v_q));
  BEGIN
    DELETE FROM public.bmg_oportunidades WHERE id = l1;   -- a cascata da lead apagada passa
    v_ok := NOT EXISTS (SELECT 1 FROM public.bmg_op_respostas WHERE oportunidade_id = l1);
    RAISE EXCEPTION 'desfazer';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'desfazer' THEN v_ok := false; v_txt := SQLERRM; END IF;
  END;
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('03 respostas antigas do diagnóstico só de leitura: bmg_guardar_lead diag_*, bmg_quest_responder e DELETE → BMG110; apagar a lead (cascata) passa',
    e1 LIKE 'BMG110%' AND e2 LIKE 'BMG110%' AND e3 LIKE 'BMG110%' AND e4 LIKE 'BMG110%' AND v_ok,
    e1 || ' | ' || e2 || ' | ' || e3 || ' | ' || e4 || ' | ' || coalesce(v_txt, 'cascata ok'));

  -- ------------------------------------------------------------ 4. o diagnóstico saiu do questionário configurável
  PERFORM pg_temp.quem(v_adm);
  r := public.bmg_quest_ler_lead(l7);
  r2 := public.bmg_quest_ler(v_bmgest, NULL);
  SELECT id INTO v_q FROM public.bmg_quest_versoes WHERE organization_id = v_bmgest AND estado = 'rascunho';
  IF v_q IS NOT NULL THEN PERFORM public.bmg_quest_apagar_rascunho(v_q); END IF;
  v_q := public.bmg_quest_criar_rascunho(v_bmgest, NULL, 'POS-f2e');
  e1 := pg_temp.err(format('SELECT public.bmg_quest_guardar_seccao(%L, %L::jsonb)', v_q, '{"questionario": "diagnostico", "chave": "diag2", "titulo": "Diag"}'));
  e2 := pg_temp.err(format('SELECT public.bmg_quest_validar(%L)', v_q));
  PERFORM pg_temp.quem(NULL);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('04 questionário: 3 questionários (sem diagnóstico) na ficha e no editor; rascunho novo sem a secção; secção de diagnóstico → BMG111; o rascunho valida-se sem gate de diagnóstico',
    jsonb_array_length(r -> 'questionarios') = 3 AND NOT (r -> 'questionarios') @> '[{"chave": "diagnostico"}]'
    AND r #>> '{estados,diagnostico}' IN ('ok', 'por')
    AND jsonb_array_length(r2 #> '{versao,questionarios}') = 3
    AND NOT EXISTS (SELECT 1 FROM public.bmg_quest_seccoes WHERE versao_id = v_q AND questionario = 'diagnostico')
    AND (SELECT count(*) FROM public.bmg_quest_perguntas WHERE versao_id = v_q) = 40
    AND e1 LIKE 'BMG111%' AND e2 = 'sem erro',
    e1 || ' | ' || e2);

  -- ------------------------------------------------------------ 5. sugestões
  PERFORM pg_temp.quem(v_cat);
  r := public.bmg_diag_sugestoes(l10);
  r2 := public.bmg_diag_sugestoes(l7);
  c := public.bmg_diag_sugestoes(l13);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('05 sugestões: regras por resposta (elevadores existe, com motivo), por serviço visível (a 0007 sem S2 não recebe manutenção) e por nicho',
    EXISTS (SELECT 1 FROM jsonb_array_elements(r) x WHERE x ->> 'codigo' = 'man_elevadores' AND x -> 'motivos' ? 'Elevadores: Existe = sim')
    AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r2) x WHERE x ->> 'servico' = 'S2')
    AND EXISTS (SELECT 1 FROM jsonb_array_elements(r2) x WHERE x ->> 'codigo' = 'port_sem_supervisao' AND x -> 'motivos' ? 'Nicho: Embaixadas')
    AND EXISTS (SELECT 1 FROM jsonb_array_elements(c) x WHERE x ->> 'codigo' = 'fm_pos_venda')
    AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r) x WHERE x ->> 'codigo' = 'fm_pos_venda')
    AND (r -> 0 ->> 'gravidade') = 'alta',
    jsonb_array_length(r) || ' / ' || jsonb_array_length(r2) || ' / ' || jsonb_array_length(c));

  -- ------------------------------------------------------------ 6. adicionar a partir de uma sugestão
  -- 0007 sem problemas: o aviso do diagnóstico pede para registar
  c := (SELECT x FROM jsonb_array_elements(public.bmg_ler_lead(l7) -> 'bloqueios_avancar') x WHERE x ->> 'codigo' = 'diagnostico');
  SELECT x ->> 'id' INTO v_txt FROM jsonb_array_elements(r2) x WHERE x ->> 'codigo' = 'port_emergencia';
  r := public.bmg_diag_adicionar(l7, '{}'::jsonb, v_txt::uuid);
  p1 := (r #>> '{problema,id}')::uuid;
  e1 := pg_temp.err(format('SELECT public.bmg_diag_adicionar(%L, %L::jsonb, %L)', l7, '{}', v_txt));
  e2 := pg_temp.err(format('SELECT public.bmg_diag_adicionar(%L, %L::jsonb, %L)', l7, '{}', gen_random_uuid()));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('06 sugestão → problema completo (origem sugestao), o diagnóstico fica ok, sai das sugestões; repetir BMG117; inexistente BMG116; o aviso antes dizia «Registe…» e era aviso',
    r #>> '{problema,origem}' = 'sugestao' AND (r #>> '{problema,completo}')::boolean AND r #>> '{problema,servico}' = 'S4'
    AND (r #>> '{estado,ok}')::boolean AND (r #>> '{estado,pct}')::int = 100
    AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.bmg_diag_sugestoes(l7)) x WHERE x ->> 'codigo' = 'port_emergencia')
    AND e1 LIKE 'BMG117%' AND e2 LIKE 'BMG116%'
    AND c ->> 'texto' LIKE 'Registe pelo menos um problema%' AND NOT (c ->> 'duro')::boolean
    AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.bmg_ler_lead(l7) -> 'bloqueios_avancar') x WHERE x ->> 'codigo' = 'diagnostico'),
    e1 || ' | ' || e2);

  -- ------------------------------------------------------------ 7. autosave campo a campo
  r := public.bmg_diag_adicionar(l7, '{"titulo": "  [POS] Receção sem registo de visitantes  "}'::jsonb);
  p2 := (r #>> '{problema,id}')::uuid;
  c := r;
  r := public.bmg_diag_editar(p2, '{"servico": "s4"}'::jsonb);
  c2 := r;
  PERFORM public.bmg_diag_editar(p2, '{"solucao": "Registo de entradas no posto"}'::jsonb);
  r := public.bmg_diag_editar(p2, jsonb_build_object('resultado', 'Visitantes registados', 'espaco_linha_id', z7, 'prova_foto_linha_id', f7,
                                                     'prova_citacao', '«Ninguém sabe quem entra»', 'gravidade', 'ALTA', 'area', 'portaria'));
  e1 := pg_temp.err(format('SELECT public.bmg_diag_editar(%L, %L::jsonb)', p2, '{"titulo": "  "}'));
  e2 := pg_temp.err(format('SELECT public.bmg_diag_editar(%L, %L::jsonb)', p2, '{"area": "jardinagem"}'));
  e3 := pg_temp.err(format('SELECT public.bmg_diag_editar(%L, %L::jsonb)', p2, '{"servico": "S9"}'));
  e4 := pg_temp.err(format('SELECT public.bmg_diag_editar(%L, %L::jsonb)', p2, '{"ordem": 3}'));
  e5 := pg_temp.err(format('SELECT public.bmg_diag_editar(%L, %L::jsonb)', p2, jsonb_build_object('espaco_linha_id', z8)));
  e6 := pg_temp.err(format('SELECT public.bmg_diag_editar(%L, %L::jsonb)', p2, jsonb_build_object('solucao', repeat('x', 2001))));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('07 autosave: manual (título aparado), cada campo grava sozinho, completo só com serviço+solução+resultado; zona e fotografia desta lead; erros BMG005/BMG118',
    c #>> '{problema,titulo}' = '[POS] Receção sem registo de visitantes' AND c #> '{problema,falta}' = '["serviço", "solução", "resultado"]'
    AND c2 #>> '{problema,servico}' = 'S4' AND c2 #> '{problema,falta}' = '["solução", "resultado"]'
    AND (r #>> '{problema,completo}')::boolean AND r #>> '{problema,gravidade}' = 'alta' AND r #>> '{problema,area}' = 'portaria'
    AND r #>> '{problema,espaco_rotulo}' IS NOT NULL AND (r #>> '{problema,prova_foto,id}')::uuid = f7
    AND e1 LIKE 'BMG005%' AND e2 LIKE 'BMG005%' AND e3 LIKE 'BMG005%' AND e4 LIKE 'BMG005%' AND e5 LIKE 'BMG118%' AND e6 LIKE 'BMG005%',
    e1 || ' | ' || e2 || ' | ' || e3 || ' | ' || e4 || ' | ' || e5 || ' | ' || e6);

  -- ------------------------------------------------------------ 8. estado e percentagem
  r := public.bmg_diag_adicionar(l7, '{"titulo": "[POS] incompleto 1", "na_proposta": true}'::jsonb);  p3 := (r #>> '{problema,id}')::uuid;
  r := public.bmg_diag_adicionar(l7, '{"titulo": "[POS] incompleto 2", "servico": "S3"}'::jsonb);     p4 := (r #>> '{problema,id}')::uuid;
  r := public.bmg_diag_ler(l7);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('08 % do separador = problemas completos ÷ problemas (2 de 4 = 50); «o que falta» lista os incompletos',
    (r #>> '{estado,n}')::int = 4 AND (r #>> '{estado,completos}')::int = 2 AND (r #>> '{estado,pct}')::int = 50
    AND jsonb_array_length(r #> '{estado,em_falta}') = 2 AND (r #>> '{estado,ok}')::boolean
    AND jsonb_array_length(r -> 'espacos') >= 1 AND jsonb_array_length(r -> 'fotos') >= 1 AND (r #>> '{permissoes,pode_editar}')::boolean,
    (r -> 'estado')::text);

  -- ------------------------------------------------------------ 9. no máximo 4 na proposta
  PERFORM public.bmg_diag_marcar_proposta(p1, true);
  PERFORM public.bmg_diag_marcar_proposta(p2, true);
  r := public.bmg_diag_marcar_proposta(p4, true);
  r2 := public.bmg_diag_adicionar(l7, '{"titulo": "[POS] quinto"}'::jsonb);  p5 := (r2 #>> '{problema,id}')::uuid;
  e1 := pg_temp.err(format('SELECT public.bmg_diag_marcar_proposta(%L, true)', p5));
  e2 := pg_temp.err(format('SELECT public.bmg_diag_adicionar(%L, %L::jsonb)', l7, '{"titulo": "[POS] sexto", "na_proposta": true}'));
  PERFORM public.bmg_diag_marcar_proposta(p3, false);
  e3 := pg_temp.err(format('SELECT public.bmg_diag_marcar_proposta(%L, true)', p5));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('09 diapositivo 04: no máximo 4 problemas na proposta (5.º → BMG113, também ao criar); tirar um liberta o lugar',
    (r #>> '{estado,na_proposta}')::int = 4 AND e1 LIKE 'BMG113%' AND e2 LIKE 'BMG113%' AND e3 = 'sem erro'
    AND (SELECT count(*) FROM public.bmg_op_problemas WHERE oportunidade_id = l7 AND na_proposta) = 4,
    e1 || ' | ' || e2 || ' | ' || e3);

  -- ------------------------------------------------------------ 10. ordem e diapositivo 04
  r := public.bmg_diag_ordenar(l7, ARRAY[p5, p4, p2, p1, p3]);
  c := public.bmg_ler_lead(l7) -> 'diagnostico';
  e1 := pg_temp.err(format('SELECT public.bmg_diag_ordenar(%L, %L::uuid[])', l7, ARRAY[p5, p4]));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('10 ordenar: o diapositivo 04 (bmg_ler_lead.diagnostico) segue a ordem nova, uma linha por problema, «A preencher» onde falta; lista incompleta → BMG005',
    r -> 'problemas' -> 0 ->> 'id' = p5::text
    AND c ->> 'problemas' = '[POS] quinto' || E'\n' || '[POS] incompleto 2' || E'\n' || '[POS] Receção sem registo de visitantes' || E'\n'
                             || 'Portaria sem procedimentos de emergência treinados'
    AND split_part(c ->> 'solucao', E'\n', 1) = 'A preencher' AND split_part(c ->> 'solucao', E'\n', 3) = 'Registo de entradas no posto'
    AND jsonb_array_length(c -> 'itens') = 4 AND c #>> '{itens,0,ordem}' = '1' AND c ? 'legado' AND (c ->> 'ok')::boolean
    AND e1 LIKE 'BMG005%',
    left(c::text, 300) || ' | ' || e1);

  -- ------------------------------------------------------------ 11. cobertura
  r := public.bmg_diag_adicionar(l1, '{"titulo": "[POS] precisa de concierge", "servico": "S4", "solucao": "s", "resultado": "r"}'::jsonb);
  c := public.bmg_diag_cobertura(l1);
  PERFORM public.bmg_diag_adicionar(l8, '{"titulo": "[POS] S1", "servico": "S1", "solucao": "s", "resultado": "r"}'::jsonb);
  PERFORM public.bmg_diag_adicionar(l8, '{"titulo": "[POS] S2", "servico": "S2", "solucao": "s", "resultado": "r"}'::jsonb);
  PERFORM public.bmg_diag_adicionar(l8, '{"titulo": "[POS] S3", "servico": "S3", "solucao": "s", "resultado": "r"}'::jsonb);
  c2 := public.bmg_diag_cobertura(l8);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('11 cobertura por pacote: serviços sem problema e problemas fora do pacote (com avisos do escolhido); pacotes compostos como no orçamento',
    c ->> 'escolhido' = 'Better'
    AND (SELECT x -> 'servicos' = '["S1", "S3"]'::jsonb AND x -> 'fora_do_pacote' -> 0 ->> 'servico' = 'S4'
                AND (x -> 'sem_problema') @> '[{"codigo": "S1"}, {"codigo": "S3"}]' AND NOT (x ->> 'coberto')::boolean
           FROM jsonb_array_elements(c -> 'pacotes') x WHERE x ->> 'nivel' = 'Better')
    AND jsonb_array_length(c -> 'avisos') = 3
    AND c2 ->> 'escolhido' = 'Best'
    AND (SELECT (x -> 'sem_problema') = '[{"codigo": "S4", "nome": "Concierge"}]'::jsonb FROM jsonb_array_elements(c2 -> 'pacotes') x WHERE x ->> 'nivel' = 'Best')
    AND (SELECT jsonb_array_length(x -> 'fora_do_pacote') = 0 FROM jsonb_array_elements(c2 -> 'pacotes') x WHERE x ->> 'nivel' = 'Best')
    AND (SELECT x -> 'fora_do_pacote' -> 0 ->> 'servico' = 'S2' FROM jsonb_array_elements(c2 -> 'pacotes') x WHERE x ->> 'nivel' = 'Good')
    AND jsonb_array_length(c2 -> 'sem_servico') = 1,
    left(c::text, 300));

  -- ------------------------------------------------------------ 12. preço intacto
  PERFORM pg_temp.quem(NULL);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('12 o diagnóstico não mexe no preço: bmg_op_calcular da 0008 igual antes e depois de lhe juntar 3 problemas; nenhuma função de preço lê os problemas',
    public.bmg_op_calcular(l8) = v_calc0
    AND (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public'
          AND p.proname IN ('bmg_op_calcular', 'bmg_ler_orcamento', 'bmg_guardar_orcamento_lead')
          AND pg_get_functiondef(p.oid) ILIKE '%bmg_op_problemas%') = 0
    AND (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public'
          AND p.proname LIKE 'bmg\_diag\_%' AND pg_get_functiondef(p.oid) ~* '(update|insert into|delete from)\s+public\.(bmg_oportunidades|bmg_op_orcamentos|bmg_metodo|bmg_pacote_def|bmg_op_autorizacoes)') = 0,
    'sem referências cruzadas');

  DELETE FROM public.bmg_op_problemas WHERE oportunidade_id = l8 AND origem <> 'migracao';

  -- ------------------------------------------------------------ 13. avisos e avançar
  PERFORM pg_temp.quem(v_cat);
  c := (SELECT x FROM jsonb_array_elements(public.bmg_ler_lead(l8) -> 'bloqueios_avancar') x WHERE x ->> 'codigo' = 'diagnostico');
  BEGIN
    PERFORM pg_temp.quem(NULL);
    DELETE FROM public.bmg_op_problemas WHERE oportunidade_id = l7;
    PERFORM pg_temp.quem(v_cat);
    r := public.bmg_avancar_lead(l7);
    r2 := public.bmg_avancar_lead(l7, true);
    RAISE EXCEPTION 'SIM' USING DETAIL = jsonb_build_object('r', r, 'r2', r2)::text;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_txt = PG_EXCEPTION_DETAIL;
    IF SQLERRM <> 'SIM' THEN v_txt := '{"erro": ' || to_jsonb(SQLERRM)::text || '}'; END IF;
  END;
  PERFORM pg_temp.quem(v_cat);
  r := v_txt::jsonb;
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('13 diagnóstico continua aviso: sem problemas a 0007 não avança sozinha mas avança «mesmo assim»; a 0008 (migrado, sem serviço) mostra «Complete…»',
    NOT (r #>> '{r,ok}')::boolean AND (r #>> '{r,pode_avancar_mesmo_assim}')::boolean
    AND (r -> 'r' -> 'bloqueios') @> '[{"codigo": "diagnostico", "duro": false}]'
    AND (r #>> '{r2,ok}')::boolean AND r #>> '{r2,etapa}' = 'orcamento'
    AND c ->> 'texto' LIKE 'Complete pelo menos um problema%' AND NOT (c ->> 'duro')::boolean,
    left(r::text, 300));

  -- ------------------------------------------------------------ 14. proposta: conteúdo congelado na R2
  PERFORM pg_temp.quem(NULL);
  c := (SELECT x.conteudo #> '{detalhe,diagnostico}' FROM public.bmg_op_proposta_conteudos x
          JOIN public.bmg_op_propostas p ON p.id = x.proposta_id WHERE p.oportunidade_id = l10 AND p.estado = 'apresentada');
  PERFORM pg_temp.quem(v_cat);
  PERFORM public.bmg_diag_adicionar(l9, '{"titulo": "[POS] Prob A", "servico": "S2", "solucao": "Sol A", "resultado": "Res A", "na_proposta": true}'::jsonb);
  WHILE (SELECT etapa FROM public.bmg_oportunidades WHERE id = l9) IN ('r2', 'followup_r3', 'fecho') LOOP
    PERFORM public.bmg_recuar_lead(l9);
  END LOOP;
  PERFORM public.bmg_guardar_proposta(l9, jsonb_build_object('r2_em', v_hoje));
  r := public.bmg_apresentar_proposta(l9);
  PERFORM pg_temp.quem(NULL);
  c2 := (SELECT conteudo #> '{detalhe,diagnostico}' FROM public.bmg_op_proposta_conteudos WHERE proposta_id = (r ->> 'proposta_id')::uuid);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('14 R2: o conteúdo congelado leva os problemas «vai para a proposta» pela ordem (com itens); os conteúdos já congelados não mudaram',
    c2 -> 'itens' -> -1 ->> 'titulo' = '[POS] Prob A' AND c2 ->> 'problemas' LIKE '%' || E'\n' || '[POS] Prob A'
    AND split_part(c2 ->> 'solucao', E'\n', 2) = 'Sol A' AND jsonb_array_length(c2 -> 'itens') = 2
    AND NOT (c ? 'itens') AND c ->> 'problemas' LIKE '[DEMO]%',
    left(c2::text, 300));

  -- ------------------------------------------------------------ 15. lead fechada
  PERFORM pg_temp.quem(v_cat);
  e1 := pg_temp.err(format('SELECT public.bmg_diag_adicionar(%L, %L::jsonb)', l12, '{"titulo": "x"}'));
  r := public.bmg_diag_ler(l12);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('15 lead fechada (ganha): ler sim, escrever BMG054',
    e1 LIKE 'BMG054%' AND NOT (r #>> '{permissoes,pode_editar}')::boolean AND (r #>> '{permissoes,fechada}')::boolean, e1);

  -- ------------------------------------------------------------ 16. biblioteca: comercial edita o rascunho, só a Direção valida
  r := public.bmg_diag_bib_ler(v_bmgest, NULL);
  v_bib2 := public.bmg_diag_bib_criar_rascunho(v_bmgest, NULL, 'POS-f2e');
  e1 := pg_temp.err(format('SELECT public.bmg_diag_bib_criar_rascunho(%L)', v_bmgest));
  r2 := public.bmg_diag_bib_guardar_item(v_bib2, '{"titulo": "[POS] Jardins sem manutenção", "area": "outra", "servico": "S1",
                                                   "solucao": "Plano de jardinagem", "resultado": "Jardins cuidados", "regras": {"nichos": ["Embaixadas"]}}'::jsonb);
  v_item := (r2 ->> 'id')::uuid;
  e2 := pg_temp.err(format('SELECT public.bmg_diag_bib_guardar_item(%L, %L::jsonb)', v_bib2,
                           '{"titulo": "x", "area": "outra", "regras": {"perguntas": [{"variavel": "nao.existe", "op": "igual", "valor": 1}]}}'));
  e3 := pg_temp.err(format('SELECT public.bmg_diag_bib_guardar_item(%L, %L::jsonb)', v_bib2, '{"titulo": "[POS] incompleto", "area": "limpeza"}'));
  e4 := pg_temp.err(format('SELECT public.bmg_diag_bib_validar(%L)', v_bib2));
  e5 := pg_temp.err(format('SELECT public.bmg_diag_bib_guardar_item(%L, %L::jsonb)', v_bib2, jsonb_build_object('id', v_item, 'codigo', 'outro')));
  PERFORM pg_temp.quem(v_adm);
  e6 := pg_temp.err(format('SELECT public.bmg_diag_bib_validar(%L)', v_bib2));
  PERFORM public.bmg_diag_bib_apagar_item(v_bib2, (SELECT id FROM public.bmg_diag_bib_itens WHERE versao_id = v_bib2 AND titulo = '[POS] incompleto'));
  c := public.bmg_diag_bib_validar(v_bib2, 'validada no POS');
  PERFORM pg_temp.quem(v_cat);
  c2 := public.bmg_diag_sugestoes(l7);
  PERFORM pg_temp.quem(NULL);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('16 biblioteca: comercial cria rascunho (2.º → BMG114) e grava itens (código gerado, fixo; regras inválidas → BMG005); valida só a Direção (BMG002), incompleto → BMG115; v2 passa a alimentar as sugestões',
    jsonb_array_length(r -> 'versoes') >= 1 AND NOT (r ->> 'pode_validar')::boolean AND (r ->> 'pode_editar')::boolean
    AND e1 LIKE 'BMG114%' AND r2 ->> 'codigo' = 'p_pos_jardins_sem_manutencao'
    AND e2 LIKE 'BMG005%' AND e3 = 'sem erro' AND e4 LIKE 'BMG002%' AND e5 LIKE 'BMG005%' AND e6 LIKE 'BMG115%'
    AND c ->> 'estado' = 'validada' AND (SELECT estado FROM public.bmg_diag_bib_versoes WHERE id = v_bib1) = 'substituida'
    AND public.bmg_diag_bib_em_vigor(v_bmgest) = v_bib2
    AND EXISTS (SELECT 1 FROM jsonb_array_elements(c2) x WHERE x ->> 'codigo' = 'p_pos_jardins_sem_manutencao')
    AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(c2) x WHERE x ->> 'codigo' = 'port_emergencia'),
    e1 || ' | ' || e2 || ' | ' || e4 || ' | ' || e5 || ' | ' || e6);
  e1 := pg_temp.err(format('UPDATE public.bmg_diag_bib_itens SET titulo = %L WHERE versao_id = %L', 'x', v_bib2));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('17 a v2 validada fica imutável (BMG112)', e1 LIKE 'BMG112%', e1);

  -- ------------------------------------------------------------ 18. sem permissão: Gestor FM e Financeiro
  UPDATE public.anew_memberships SET role_id = (SELECT id FROM public.anew_roles WHERE organization_id = v_bmgest AND code = 'gestor_fm') WHERE id = v_mem;
  PERFORM pg_temp.quem(v_cat);
  e1 := pg_temp.err(format('SELECT public.bmg_diag_ler(%L)', l7));
  e2 := pg_temp.err(format('SELECT public.bmg_diag_bib_ler(%L)', v_bmgest));
  e3 := pg_temp.err(format('SELECT public.bmg_diag_editar(%L, %L::jsonb)', p2, '{"titulo": "x"}'));
  SELECT count(*) INTO v_n FROM public.bmg_op_problemas;
  PERFORM pg_temp.quem(NULL);
  UPDATE public.anew_memberships SET role_id = (SELECT id FROM public.anew_roles WHERE organization_id = v_bmgest AND code = 'financeiro_bmg') WHERE id = v_mem;
  PERFORM pg_temp.quem(v_cat);
  e4 := pg_temp.err(format('SELECT public.bmg_diag_sugestoes(%L)', l7));
  e5 := pg_temp.err(format('SELECT public.bmg_diag_bib_criar_rascunho(%L)', v_bmgest));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('18 Gestor FM e Financeiro (sem bmg.comercial.* nem bmg.metodo.*): BMG002 em tudo e 0 problemas visíveis',
    e1 LIKE 'BMG002%' AND e2 LIKE 'BMG002%' AND e3 LIKE 'BMG002%' AND e4 LIKE 'BMG002%' AND e5 LIKE 'BMG002%' AND v_n = 0,
    e1 || ' | ' || e2 || ' | ' || e3 || ' | ' || e4 || ' | ' || e5);

  -- ------------------------------------------------------------ 19. Mudelar não vê nada
  PERFORM pg_temp.quem(k_mud);
  e1 := pg_temp.err(format('SELECT public.bmg_diag_ler(%L)', l7));
  e2 := pg_temp.err(format('SELECT public.bmg_diag_bib_ler(%L)', v_bmgest));
  e3 := pg_temp.err(format('SELECT public.bmg_diag_adicionar(%L, %L::jsonb)', l7, '{"titulo": "x"}'));
  e4 := pg_temp.err(format('SELECT public.bmg_diag_bib_validar(%L)', v_bib2));
  SELECT (SELECT count(*) FROM public.bmg_op_problemas) + (SELECT count(*) FROM public.bmg_diag_bib_itens) + (SELECT count(*) FROM public.bmg_diag_bib_versoes) INTO v_n;
  PERFORM pg_temp.quem(NULL);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('19 Mudelar não vê nada: RPC → BMG002, 0 linhas nas tabelas novas',
    e1 LIKE 'BMG002%' AND e2 LIKE 'BMG002%' AND e3 LIKE 'BMG002%' AND e4 LIKE 'BMG002%' AND v_n = 0,
    e1 || ' | ' || e2 || ' | ' || e3 || ' | ' || e4 || ' | ' || v_n);

  -- ------------------------------------------------------------ 20. histórico
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('20 histórico: acrescentar/retirar problemas e «Diagnóstico: completo / por completar» ficam registados',
    EXISTS (SELECT 1 FROM public.bmg_op_historico WHERE oportunidade_id = l7 AND texto LIKE 'Diagnóstico: problema acrescentado da biblioteca%')
    AND EXISTS (SELECT 1 FROM public.bmg_op_historico WHERE oportunidade_id = l7 AND texto = 'Diagnóstico: completo'),
    (SELECT string_agg(DISTINCT left(texto, 40), ' / ') FROM public.bmg_op_historico WHERE oportunidade_id = l7 AND texto LIKE 'Diagnóstico%'));
END;
$pos$;

SELECT jsonb_agg(jsonb_build_object('ord', ord, 'teste', teste, 'ok', coalesce(ok, false), 'detalhe', left(detalhe, 400)) ORDER BY ord) AS pos_f2e,
       bool_and(coalesce(ok, false)) AS tudo_ok
  FROM t_pos;

ROLLBACK;
