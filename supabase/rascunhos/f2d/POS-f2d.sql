-- ==============================================================================
-- POS-f2d.sql — verificação da F2d BMG (20270163300000 + DEMO-f2d.sql). SÓ LEITURA: corre em BEGIN … ROLLBACK.
-- ==============================================================================
-- Base: só RH (uetjghdkwbywbftedtth), via rhq.ps1. Como o POS-f2c, muda TEMPORARIAMENTE o papel da Catarina na BMGest para
-- comercial_bmg (o ROLLBACK desfaz). O administrador de sistema mais antigo da BMGest faz o que exige bmg.portal.gerir.
-- Contas do portal: a conta FICTÍCIA do prospect da DEMO-f2d (LD-2026-0010) e contas fictícias criadas aqui (desfeitas no
-- ROLLBACK). Leads [DEMO]: LD-2026-0008 (orçamento), 0009 (proposta apresentada), 0010 (publicada pela DEMO), 0011 (proposta
-- expirada) e 0013 (perdida). Uma linha por verificação: {ord, teste, ok, detalhe}. Tudo ok = como desenhado.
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
-- devolve a mensagem de erro (ou 'sem erro')
CREATE FUNCTION pg_temp.err(p_sql text) RETURNS text LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE p_sql;
  RETURN 'sem erro';
EXCEPTION WHEN OTHERS THEN
  RETURN left(SQLERRM, 160);
END;
$f$;
GRANT EXECUTE ON FUNCTION pg_temp.err(text) TO authenticated;
-- chaves proibidas no que o cliente vê
CREATE FUNCTION pg_temp.tem_custos(p jsonb) RETURNS boolean LANGUAGE sql AS $f$
  SELECT p::text ~ '"(custo_proprio|subcontratos|margem_pct|margem_efetiva|margens|cor|verde|autorizado|autorizacao|precisa_autorizacao|abaixo_piso|parametros|euro_visita|horas_visita|organization_id|pacotes_ajuste)":'
$f$;
GRANT EXECUTE ON FUNCTION pg_temp.tem_custos(jsonb) TO authenticated;

DO $pos$
DECLARE
  k_mud constant uuid := '38519017-6ac9-4712-a80a-300a70e9d4e8';   -- conta só da Mudelar (comercial)
  v_bmgest uuid; v_cat uuid; v_mem uuid; v_adm uuid;
  l8 uuid; l9 uuid; l10 uuid; l11 uuid; l13 uuid;
  v_contaB uuid; v_pubB uuid; v_uB uuid;
  v_contaA uuid := gen_random_uuid(); v_pubA uuid; v_uA uuid;
  v_contaB2 uuid := gen_random_uuid(); v_pubB2 uuid; v_uB2 uuid;
  v_helena uuid;
  r jsonb; r2 jsonb; c jsonb; e1 text; e2 text; e3 text; e4 text; v_n bigint; v_pk text; v_rec text; v_preco numeric; v_ed uuid;
  v_hist record; v_etapa text; v_hoje date := public.bmg_hoje();
BEGIN
  SELECT organization_id INTO STRICT v_bmgest FROM public.bmg_oportunidades WHERE demo AND numero = 'LD-2026-0010';
  SELECT u.auth_user_id, m.id INTO STRICT v_cat, v_mem FROM public.anew_users u JOIN public.anew_memberships m ON m.user_id = u.id
   WHERE u.email = 'catarina.ferreira@bmlar.pt' AND m.organization_id = v_bmgest;
  SELECT u.auth_user_id INTO STRICT v_adm FROM public.anew_users u JOIN public.anew_memberships m ON m.user_id = u.id
    JOIN public.anew_roles rr ON rr.id = m.role_id
   WHERE m.organization_id = v_bmgest AND m.status = 'active' AND rr.code = 'system_admin' AND u.deleted_at IS NULL
   ORDER BY u.created_at, u.id LIMIT 1;
  SELECT id INTO STRICT l8  FROM public.bmg_oportunidades WHERE demo AND numero = 'LD-2026-0008';
  SELECT id INTO STRICT l9  FROM public.bmg_oportunidades WHERE demo AND numero = 'LD-2026-0009';
  SELECT id INTO STRICT l10 FROM public.bmg_oportunidades WHERE demo AND numero = 'LD-2026-0010';
  SELECT id INTO STRICT l11 FROM public.bmg_oportunidades WHERE demo AND numero = 'LD-2026-0011';
  SELECT id INTO STRICT l13 FROM public.bmg_oportunidades WHERE demo AND numero = 'LD-2026-0013';
  SELECT pb.id, pb.utilizador_id, u.auth_user_id INTO STRICT v_pubB, v_uB, v_contaB
    FROM public.bmg_op_publicacoes pb JOIN public.bmg_portal_utilizadores u ON u.id = pb.utilizador_id
   WHERE pb.demo AND pb.oportunidade_id = l10 AND pb.estado <> 'revogada';
  SELECT auth_user_id INTO STRICT v_helena FROM public.bmg_portal_utilizadores WHERE demo AND email = 'demo.portal.republica50@exemplo.invalid';
  UPDATE public.anew_memberships SET role_id = (SELECT id FROM public.anew_roles WHERE organization_id = v_bmgest AND code = 'comercial_bmg')
   WHERE id = v_mem;

  -- ------------------------------------------------------------ 0. objetos
  INSERT INTO t_pos (teste, ok, detalhe)
  SELECT '00 3 tabelas novas com RLS e só SELECT para authenticated', count(*) = 3 AND bool_and(c2.relrowsecurity)
         AND NOT EXISTS (SELECT 1 FROM information_schema.role_table_grants g WHERE g.table_schema = 'public'
                          AND g.table_name IN ('bmg_op_proposta_textos', 'bmg_op_proposta_conteudos', 'bmg_op_publicacoes')
                          AND g.grantee IN ('authenticated', 'anon') AND (g.privilege_type <> 'SELECT' OR g.grantee = 'anon')), count(*)::text
    FROM pg_class c2 JOIN pg_namespace n ON n.oid = c2.relnamespace
   WHERE n.nspname = 'public' AND c2.relname IN ('bmg_op_proposta_textos', 'bmg_op_proposta_conteudos', 'bmg_op_publicacoes');
  INSERT INTO t_pos (teste, ok, detalhe)
  SELECT '01 funções internas sem EXECUTE para authenticated', NOT bool_or(has_function_privilege('authenticated', p.oid, 'EXECUTE')), string_agg(p.proname, ',')
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname IN ('bmg_op_tel_portal', 'bmg_op_proposta_conteudo', 'bmg_trg_proposta_congelar_conteudo',
         'bmg_op_pub_estado', 'bmg_portal_so_prospect', 'bmg_portal_propostas_json', 'bmg_op_contratos_pacote', 'bmg_op_hist_por',
         'bmg_op_validar_textos', 'bmg_portal_pub_do_cliente', 'bmg_op_pub_revogar', 'bmg_portal_propostas_limpar');
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('02 todas as propostas apresentadas têm conteúdo congelado, sem custos; tarefa diária',
    NOT EXISTS (SELECT 1 FROM public.bmg_op_propostas pr WHERE pr.estado = 'apresentada' AND pr.orcamento_id IS NOT NULL
                  AND NOT EXISTS (SELECT 1 FROM public.bmg_op_proposta_conteudos x WHERE x.proposta_id = pr.id))
    AND NOT EXISTS (SELECT 1 FROM public.bmg_op_proposta_conteudos x WHERE pg_temp.tem_custos(x.conteudo))
    AND EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'bmg-propostas-portal-diaria'),
    (SELECT count(*) FROM public.bmg_op_proposta_conteudos)::text);

  -- ------------------------------------------------------------ 1. textos ajustados (comercial)
  PERFORM pg_temp.quem(v_cat);
  r := public.bmg_guardar_proposta_textos(l8, '{"s03.titulo": "O que ouvimos [POS]", "s04.p1": "Problema [POS]"}'::jsonb);
  r2 := public.bmg_guardar_proposta_textos(l8, '{"s04.p1": null}'::jsonb, false, '{"s03.titulo": "O que ouvimos"}'::jsonb);
  c := public.bmg_ler_proposta_textos(l8);
  e1 := pg_temp.err(format('SELECT public.bmg_guardar_proposta_textos(%L, %L::jsonb)', l8, '{"x.y": "z"}'));
  e2 := pg_temp.err(format('SELECT public.bmg_guardar_proposta_textos(%L, %L::jsonb)', l10, '{"s03.titulo": "z"}'));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('10 textos: grava, junta, null apaga, chave inválida BMG005, proposta apresentada BMG055',
    (r2 ->> 'revisao')::int = (r ->> 'revisao')::int + 1 AND c -> 'textos' = '{"s03.titulo": "O que ouvimos [POS]"}'::jsonb
    AND (c ->> 'pode_editar')::boolean AND e1 LIKE 'BMG005%' AND e2 LIKE 'BMG055%', c::text || ' | ' || e1 || ' | ' || e2);

  -- ------------------------------------------------------------ 2. publicar antes da R2 / expirada / lead fechada
  e1 := pg_temp.err(format('SELECT public.bmg_publicar_proposta_portal(%L)', l8));
  e2 := pg_temp.err(format('SELECT public.bmg_publicar_proposta_portal(%L)', l11));
  e3 := pg_temp.err(format('SELECT public.bmg_publicar_proposta_portal(%L)', l13));
  r := public.bmg_ler_proposta_portal(l8);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('20 publicar antes da R2 → BMG080; proposta expirada → BMG081; lead perdida → BMG054',
    e1 LIKE 'BMG080%' AND e2 LIKE 'BMG081%' AND e3 LIKE 'BMG054%' AND NOT (r ->> 'pode_publicar')::boolean AND r ->> 'motivo_nao_publicar' = 'sem_r2',
    e1 || ' | ' || e2 || ' | ' || e3);

  -- ------------------------------------------------------------ 3. congelar na R2: LD-0009 recua até Proposta, ajusta textos e apresenta
  v_etapa := (SELECT etapa FROM public.bmg_oportunidades WHERE id = l9);
  WHILE (SELECT etapa FROM public.bmg_oportunidades WHERE id = l9) IN ('r2', 'followup_r3', 'fecho') LOOP
    PERFORM public.bmg_recuar_lead(l9);
  END LOOP;
  PERFORM public.bmg_guardar_proposta_textos(l9, '{"s11.recomendacao": "Recomendação ajustada [POS]"}'::jsonb, false,
                                             '{"s11.recomendacao": "Recomendamos o pacote Better.", "s01.titulo": "[DEMO] Escritórios Entrecampos"}'::jsonb);
  PERFORM public.bmg_guardar_proposta(l9, jsonb_build_object('r2_em', v_hoje));
  r := public.bmg_apresentar_proposta(l9);
  SELECT conteudo INTO c FROM public.bmg_op_proposta_conteudos WHERE proposta_id = (r ->> 'proposta_id')::uuid;
  e1 := pg_temp.err(format('SELECT public.bmg_guardar_proposta_textos(%L, %L::jsonb)', l9, '{"s11.recomendacao": "depois da R2"}'));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('30 apresentar na R2 congela o conteúdo com os textos ajustados, sem custos; depois os textos bloqueiam',
    c IS NOT NULL AND c #>> '{textos,s11.recomendacao}' = 'Recomendação ajustada [POS]' AND c #>> '{gerados,s01.titulo}' IS NOT NULL
    AND (c #>> '{resumo,valida_ate}')::date = v_hoje + 30 AND jsonb_array_length(c #> '{resumo,pacotes}') >= 1
    AND NOT pg_temp.tem_custos(c) AND e1 LIKE 'BMG055%',
    'etapa inicial ' || v_etapa || ' · v' || (c #>> '{resumo,proposta_versao}') || ' · ' || e1);
  PERFORM pg_temp.quem(NULL);
  e2 := pg_temp.err(format('UPDATE public.bmg_op_proposta_conteudos SET conteudo = %L::jsonb WHERE proposta_id = %L', '{}', (r ->> 'proposta_id')));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('31 o conteúdo congelado não se altera (nem pelo dono da base)', e2 LIKE 'BMG055%', e2);

  -- ------------------------------------------------------------ 4. publicar (comercial) e ligar a conta fictícia
  PERFORM pg_temp.quem(v_cat);
  r := public.bmg_publicar_proposta_portal(l9);
  v_pubA := (r ->> 'publicacao_id')::uuid; v_uA := (r ->> 'utilizador_id')::uuid;
  r2 := public.bmg_publicar_proposta_portal(l9);
  PERFORM pg_temp.quem(NULL);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('40 publicar depois da R2 cria o acesso de prospect; repetir devolve a mesma publicação',
    v_pubA IS NOT NULL AND NOT (r ->> 'ja_publicada')::boolean AND (r2 ->> 'ja_publicada')::boolean AND (r2 ->> 'publicacao_id')::uuid = v_pubA
    AND (SELECT estado = 'convidado' AND pode_aprovar = false AND telefone IS NOT NULL FROM public.bmg_portal_utilizadores WHERE id = v_uA),
    r::text);
  UPDATE public.bmg_portal_utilizadores SET auth_user_id = v_contaA, estado = 'ativo', conta_ligada_em = now() WHERE id = v_uA;

  -- ------------------------------------------------------------ 5. o prospect vê só a sua proposta, sem custos
  PERFORM pg_temp.quem(v_contaA);
  r := public.bmg_portal_eu();
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('50 bmg_portal_eu do prospect: acesso, tipo prospect, só a sua proposta, sem edifícios',
    (r ->> 'acesso')::boolean AND r ->> 'tipo' = 'prospect' AND jsonb_array_length(r -> 'propostas') = 1
    AND r #>> '{propostas,0,publicacao_id}' = v_pubA::text AND jsonb_array_length(r -> 'edificios') = 0, r::text);
  r := public.bmg_portal_ler_proposta(v_pubA);
  v_rec := r #>> '{conteudo,resumo,recomendado}';
  PERFORM pg_temp.quem(NULL);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('51 ler a proposta: modo cliente, conteúdo congelado, sem custos nem margens, vista registada',
    r ->> 'modo' = 'cliente' AND r ->> 'estado' = 'publicada' AND (r ->> 'pode_aceitar')::boolean AND NOT pg_temp.tem_custos(r)
    AND r::text NOT ILIKE '%custo%' AND r::text NOT ILIKE '%margem%'
    AND (SELECT vistas = 1 AND vista_em IS NOT NULL FROM public.bmg_op_publicacoes WHERE id = v_pubA),
    'recomendado ' || v_rec || ' · aceitaveis ' || (r -> 'aceitaveis')::text);
  PERFORM pg_temp.quem(v_contaA);
  e1 := pg_temp.err(format('SELECT public.bmg_portal_ler_proposta(%L)', v_pubB));
  e2 := pg_temp.err(format('SELECT public.bmg_portal_ler(%L)', (SELECT id FROM public.bmg_edificios WHERE demo LIMIT 1)));
  e3 := pg_temp.err(format('SELECT public.bmg_ler_proposta_portal(%L)', l9));
  e4 := pg_temp.err(format('SELECT public.bmg_portal_proposta_otp_alvo(%L)', v_pubB));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('52 proposta de outra lead → BMG004; edifícios → BMG004; RPC do comercial → BMG002; SMS de outra → BMG004',
    e1 LIKE 'BMG004%' AND e2 LIKE 'BMG004%' AND e3 LIKE 'BMG002%' AND e4 LIKE 'BMG004%', e1 || ' | ' || e2 || ' | ' || e3 || ' | ' || e4);
  SELECT (SELECT count(*) FROM public.bmg_oportunidades) + (SELECT count(*) FROM public.bmg_op_publicacoes)
       + (SELECT count(*) FROM public.bmg_op_proposta_conteudos) + (SELECT count(*) FROM public.bmg_op_proposta_textos)
       + (SELECT count(*) FROM public.bmg_op_orcamentos) + (SELECT count(*) FROM public.bmg_op_propostas)
       + (SELECT count(*) FROM public.bmg_portal_utilizadores) + (SELECT count(*) FROM public.bmg_edificios) INTO v_n;
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('53 o prospect não lê nenhuma tabela diretamente (RLS)', v_n = 0, v_n::text);
  r := public.bmg_portal_proposta_otp_alvo(v_pubA);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('54 alvo do SMS: o telemóvel do próprio acesso', r ->> 'telefone' IS NOT NULL, r ->> 'telefone');

  -- ------------------------------------------------------------ 6. aceitar com código SMS
  -- pacote a aceitar: um aceitável diferente do recomendado (testa o pré-preenchimento do fecho), senão o recomendado
  SELECT coalesce((SELECT x FROM jsonb_array_elements_text(c -> 'aceitaveis') x WHERE x <> v_rec LIMIT 1), v_rec) INTO v_pk;
  v_preco := (SELECT (x ->> 'preco_mensal')::numeric FROM jsonb_array_elements(c #> '{resumo,pacotes}') x WHERE x ->> 'nivel' = v_pk);
  e1 := pg_temp.err(format('SELECT public.bmg_portal_aceitar_proposta(%L, %L)', v_pubA, v_pk));
  e2 := pg_temp.err(format('SELECT public.bmg_portal_aceitar_proposta(%L, %L)', v_pubA, 'Ultra'));
  PERFORM pg_temp.quem(NULL);
  INSERT INTO public.sms_otp_codes (phone_number, code, purpose, reference_id, reference_type, expires_at, verified_at, attempts, max_attempts, auth_user_id)
  VALUES ('+351910000901', '111111', 'bmg_proposta_aceitar', v_pubA, 'bmg_proposta', now(), now() - interval '11 minutes', 1, 3, v_contaA),
         ('+351910000901', '222222', 'bmg_proposta_aceitar', v_pubA, 'bmg_proposta', now() + interval '5 minutes', now(), 1, 3, k_mud),
         ('+351910000901', '333333', 'bmg_proposta_aceitar', v_pubB, 'bmg_proposta', now() + interval '5 minutes', now(), 1, 3, v_contaA),
         ('+351910000901', '444444', 'bmg_estimativa_decisao', v_pubA, 'bmg_estimativa', now() + interval '5 minutes', now(), 1, 3, v_contaA);
  PERFORM pg_temp.quem(v_contaA);
  e3 := pg_temp.err(format('SELECT public.bmg_portal_aceitar_proposta(%L, %L)', v_pubA, v_pk));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('60 aceitar sem SMS / SMS expirado / SMS de outra conta / de outra proposta / de estimativa → BMG073; pacote inválido → BMG082',
    e1 LIKE 'BMG073%' AND e3 LIKE 'BMG073%' AND e2 LIKE 'BMG082%'
    AND (SELECT estado FROM public.bmg_op_publicacoes WHERE id = v_pubA) IS NULL,   -- (o prospect não lê a tabela)
    e1 || ' | ' || e2 || ' | ' || e3);
  PERFORM pg_temp.quem(NULL);
  INSERT INTO public.sms_otp_codes (phone_number, code, purpose, reference_id, reference_type, expires_at, verified_at, attempts, max_attempts, auth_user_id)
  VALUES ('+351910000901', '555555', 'bmg_proposta_aceitar', v_pubA, 'bmg_proposta', now() + interval '5 minutes', now(), 1, 3, v_contaA);
  v_etapa := (SELECT etapa FROM public.bmg_oportunidades WHERE id = l9);
  PERFORM pg_temp.quem(v_contaA);
  r := public.bmg_portal_aceitar_proposta(v_pubA, v_pk);
  e1 := pg_temp.err(format('SELECT public.bmg_portal_aceitar_proposta(%L, %L)', v_pubA, v_pk));
  e2 := pg_temp.err(format('SELECT public.bmg_portal_recusar_proposta(%L, NULL)', v_pubA));
  PERFORM pg_temp.quem(NULL);
  SELECT * INTO v_hist FROM public.bmg_op_historico WHERE oportunidade_id = l9 AND texto LIKE 'Proposta aceite pelo cliente no portal%' ORDER BY em DESC LIMIT 1;
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('61 com SMS válido: aceite (pacote, data, prova OTP), código gasto; 2.ª vez → BMG082',
    r ->> 'estado' = 'aceite' AND e1 LIKE 'BMG082%' AND e2 LIKE 'BMG082%'
    AND (SELECT estado = 'aceite' AND pacote_aceite = v_pk AND prova = 'OTP_SMS_VERIFIED' AND otp_id IS NOT NULL AND decidida_em IS NOT NULL
                AND preco_aceite = v_preco FROM public.bmg_op_publicacoes WHERE id = v_pubA)
    AND (SELECT consumed_at IS NOT NULL FROM public.sms_otp_codes WHERE code = '555555' AND reference_id = v_pubA)
    AND (SELECT consumed_at IS NULL FROM public.sms_otp_codes WHERE code = '222222' AND reference_id = v_pubA),
    'pacote ' || v_pk || ' · ' || e1);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('62 aceitar marca a lead e NÃO a ganha (resultado e etapa iguais; histórico do cliente)',
    (SELECT resultado IS NULL AND etapa = v_etapa FROM public.bmg_oportunidades WHERE id = l9)
    AND v_hist.tipo = 'proposta' AND v_hist.texto LIKE 'Proposta aceite pelo cliente no portal: pacote ' || v_pk || '%' AND v_hist.por_nome LIKE 'Portal: %',
    v_hist.texto || ' · ' || v_hist.por_nome);

  -- ------------------------------------------------------------ 7. o fecho pré-preenche o pacote aceite
  PERFORM pg_temp.quem(v_cat);
  r := public.bmg_ler_proposta_portal(l9);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('70 estado para o comercial: aceite, vista, pacote para o fecho = o aceite',
    r #>> '{publicacao,estado}' = 'aceite' AND r ->> 'pacote_para_fecho' = v_pk AND r #>> '{publicacao,vista_em}' IS NOT NULL
    AND r #>> '{publicacao,expira_em}' IS NOT NULL AND (r #>> '{acesso,prospect}')::boolean, r::text);
  WHILE (SELECT etapa FROM public.bmg_oportunidades WHERE id = l9) <> 'fecho' LOOP
    r2 := public.bmg_avancar_lead(l9, true);
    IF NOT coalesce((r2 ->> 'ok')::boolean, false) THEN RAISE EXCEPTION 'POS: LD-0009 não avança: %', r2; END IF;
  END LOOP;
  r := public.bmg_fechar_lead(l9, 'ganha', '{}'::jsonb);
  v_ed := (r ->> 'edificio_id')::uuid;
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('71 Ganha sem indicar o pacote usa o aceite no portal; contratos = preço desse pacote',
    (r ->> 'ok')::boolean AND r ->> 'pacote' = v_pk AND r ->> 'pacote_aceite_portal' = v_pk
    AND (SELECT sum((x ->> 'valor_mensal')::numeric) FROM jsonb_array_elements(r -> 'contratos') x) = v_preco
    AND jsonb_array_length(r -> 'contratos') = (SELECT jsonb_array_length(x -> 'servicos') FROM jsonb_array_elements(c #> '{resumo,pacotes}') x WHERE x ->> 'nivel' = v_pk),
    r::text);
  e1 := pg_temp.err(format('SELECT public.bmg_portal_passar_a_cliente(%L)', l9));
  PERFORM pg_temp.quem(v_adm);
  r := public.bmg_portal_passar_a_cliente(l9);
  PERFORM pg_temp.quem(v_contaA);
  r2 := public.bmg_portal_eu();
  e2 := pg_temp.err(format('SELECT public.bmg_portal_ler(%L)', v_ed));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('72 lead ganha: o MESMO acesso passa a cliente do edifício (portal.gerir; comercial → BMG002)',
    e1 LIKE 'BMG002%' AND (r ->> 'utilizador_id')::uuid = v_uA AND r2 ->> 'tipo' = 'cliente_e_prospect'
    AND jsonb_array_length(r2 -> 'edificios') = 1 AND r2 #>> '{edificios,0,id}' = v_ed::text AND e2 = 'sem erro',
    e1 || ' | ' || r2::text);

  -- ------------------------------------------------------------ 8. recusar (prospect da DEMO, LD-0010)
  PERFORM pg_temp.quem(v_contaB);
  r := public.bmg_portal_recusar_proposta(v_pubB, 'Ainda estamos a comparar propostas [POS]');
  r2 := public.bmg_portal_ler_proposta(v_pubB);
  e1 := pg_temp.err(format('SELECT public.bmg_portal_recusar_proposta(%L, NULL)', v_pubB));
  PERFORM pg_temp.quem(NULL);
  SELECT * INTO v_hist FROM public.bmg_op_historico WHERE oportunidade_id = l10 AND texto LIKE 'Proposta recusada%' ORDER BY em DESC LIMIT 1;
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('80 recusar com motivo: recusada, histórico, a lead continua (follow-up); ainda pode aceitar; 2.ª recusa → BMG082',
    r ->> 'estado' = 'recusada' AND r2 ->> 'estado' = 'recusada' AND (r2 ->> 'pode_aceitar')::boolean AND NOT (r2 ->> 'pode_recusar')::boolean
    AND e1 LIKE 'BMG082%' AND (SELECT resultado IS NULL FROM public.bmg_oportunidades WHERE id = l10)
    AND v_hist.texto LIKE 'Proposta recusada pelo cliente no portal: Ainda estamos%',
    coalesce(v_hist.texto, '-'));

  -- ------------------------------------------------------------ 9. revogar corta o acesso
  PERFORM pg_temp.quem(v_cat);
  r := public.bmg_despublicar_proposta_portal(l10, 'teste POS');
  PERFORM pg_temp.quem(v_contaB);
  r2 := public.bmg_portal_eu();
  e1 := pg_temp.err(format('SELECT public.bmg_portal_ler_proposta(%L)', v_pubB));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('90 retirar do portal: publicação e acesso de prospect revogados; eu → sem acesso; ler → BMG004',
    (r ->> 'acesso_revogado')::boolean AND NOT (r2 ->> 'acesso')::boolean AND r2 ->> 'estado' = 'revogado' AND e1 LIKE 'BMG004%',
    r::text || ' | ' || r2::text || ' | ' || e1);

  -- ------------------------------------------------------------ 10. republicar (acesso novo), expirar e perder cortam o acesso
  PERFORM pg_temp.quem(v_cat);
  r := public.bmg_publicar_proposta_portal(l10);
  v_pubB2 := (r ->> 'publicacao_id')::uuid; v_uB2 := (r ->> 'utilizador_id')::uuid;
  PERFORM pg_temp.quem(NULL);
  UPDATE public.bmg_portal_utilizadores SET auth_user_id = v_contaB2, estado = 'ativo', conta_ligada_em = now() WHERE id = v_uB2;
  PERFORM pg_temp.quem(v_contaB2);
  r := public.bmg_portal_eu();
  PERFORM pg_temp.quem(NULL);
  UPDATE public.bmg_op_propostas SET apresentada_em = apresentada_em - 60 WHERE id = (SELECT proposta_id FROM public.bmg_op_publicacoes WHERE id = v_pubB2);
  PERFORM pg_temp.quem(v_contaB2);
  r2 := public.bmg_portal_eu();
  e1 := pg_temp.err(format('SELECT public.bmg_portal_ler_proposta(%L)', v_pubB2));
  PERFORM pg_temp.quem(NULL);
  UPDATE public.bmg_op_propostas SET apresentada_em = apresentada_em + 60 WHERE id = (SELECT proposta_id FROM public.bmg_op_publicacoes WHERE id = v_pubB2);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('100 republicar depois de revogar cria um acesso novo; proposta expirada → sem acesso e BMG004',
    v_uB2 <> v_uB AND (r ->> 'acesso')::boolean AND NOT (r2 ->> 'acesso')::boolean AND r2 ->> 'estado' = 'sem_proposta' AND e1 LIKE 'BMG004%',
    r2::text || ' | ' || e1);
  PERFORM pg_temp.quem(v_cat);
  r := public.bmg_fechar_lead(l10, 'perdida', '{"motivo": "Ficou com o fornecedor atual por mais um ano [POS]", "concorrente": "Concorrente POS"}'::jsonb);
  PERFORM pg_temp.quem(v_contaB2);
  r2 := public.bmg_portal_eu();
  e1 := pg_temp.err(format('SELECT public.bmg_portal_ler_proposta(%L)', v_pubB2));
  PERFORM pg_temp.quem(NULL);
  r := public.bmg_portal_propostas_limpar();
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('101 lead perdida → sem acesso e BMG004; a limpeza diária revoga a publicação e o acesso de prospect',
    NOT (r2 ->> 'acesso')::boolean AND e1 LIKE 'BMG004%' AND (r ->> 'publicacoes_revogadas')::int >= 1
    AND (SELECT estado = 'revogada' FROM public.bmg_op_publicacoes WHERE id = v_pubB2)
    AND (SELECT estado = 'revogado' FROM public.bmg_portal_utilizadores WHERE id = v_uB2)
    AND (SELECT estado = 'aceite' FROM public.bmg_op_publicacoes WHERE id = v_pubA),
    r::text);

  -- ------------------------------------------------------------ 11. pré-visualização e Mudelar
  PERFORM pg_temp.quem(v_cat);
  v_n := (SELECT vistas FROM public.bmg_op_publicacoes WHERE id = v_pubA);
  r := public.bmg_portal_ler_proposta(v_pubA);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('110 pré-visualização do comercial: modo gestao, não conta como vista, não aceita',
    r ->> 'modo' = 'gestao' AND NOT (r ->> 'pode_aceitar')::boolean AND (SELECT vistas FROM public.bmg_op_publicacoes WHERE id = v_pubA) = v_n,
    r ->> 'modo');
  PERFORM pg_temp.quem(k_mud);
  r := public.bmg_portal_eu();
  e1 := pg_temp.err(format('SELECT public.bmg_portal_ler_proposta(%L)', v_pubA));
  e2 := pg_temp.err(format('SELECT public.bmg_ler_proposta_portal(%L)', l9));
  e3 := pg_temp.err(format('SELECT public.bmg_ler_propostas_portal(%L)', v_bmgest));
  e4 := pg_temp.err(format('SELECT public.bmg_guardar_proposta_textos(%L, %L::jsonb)', l8, '{"s03.titulo": "x"}'));
  SELECT (SELECT count(*) FROM public.bmg_op_publicacoes) + (SELECT count(*) FROM public.bmg_op_proposta_conteudos)
       + (SELECT count(*) FROM public.bmg_op_proposta_textos) INTO v_n;
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('111 Mudelar não vê nada: eu sem acesso, RPC → BMG004/BMG002, 0 linhas nas tabelas novas',
    NOT (r ->> 'acesso')::boolean AND e1 LIKE 'BMG004%' AND e2 LIKE 'BMG002%' AND e3 LIKE 'BMG002%' AND e4 LIKE 'BMG002%' AND v_n = 0,
    e1 || ' | ' || e2 || ' | ' || e3 || ' | ' || e4 || ' | ' || v_n);
  PERFORM pg_temp.quem(v_helena);
  r := public.bmg_portal_eu();
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('112 cliente da F5 (República) igual: acesso, 1 edifício, tipo cliente, sem propostas',
    (r ->> 'acesso')::boolean AND jsonb_array_length(r -> 'edificios') = 1 AND r ->> 'tipo' = 'cliente' AND r -> 'propostas' = '[]'::jsonb, r::text);
  PERFORM pg_temp.quem(NULL);
END;
$pos$;

SELECT jsonb_agg(jsonb_build_object('ord', ord, 'teste', teste, 'ok', ok, 'detalhe', left(detalhe, 400)) ORDER BY ord) AS pos_f2d,
       bool_and(ok) AS tudo_ok
  FROM t_pos;

ROLLBACK;
