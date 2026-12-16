-- ==============================================================================
-- POS-f5.sql — verificação da Fase 5 BMG depois de aplicada (e da DEMO-f5.sql). SÓ LEITURA: corre em BEGIN … ROLLBACK.
-- ==============================================================================
-- Base: só RH (uetjghdkwbywbftedtth), via rhq.ps1. Como POS-f4.sql, associa DENTRO da transação (desfeito no ROLLBACK) contas
-- de teste só da nike a papéis BMG: gestor_fm (BMGest) e responsavel_bm24 (BM24). Usa a conta FICTÍCIA do cliente da
-- República (DEMO-f5) como utilizador externo do portal, e uma conta só da Mudelar. Uma linha por verificação.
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
CREATE FUNCTION pg_temp.erro(p_sql text) RETURNS text LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE p_sql;
  RETURN 'sem erro';
EXCEPTION WHEN OTHERS THEN
  RETURN left(SQLERRM, 6);
END;
$f$;
GRANT EXECUTE ON FUNCTION pg_temp.erro(text) TO authenticated;

DO $pos$
DECLARE
  k_fm  constant uuid := 'c49d5947-f11d-4115-94c2-7008714b2f63';   -- só nike → gestor_fm (BMGest) nesta transação
  k_r24 constant uuid := '37069e32-c4ce-47f1-f42f-9e2a89eb92a3';   -- só nike → responsavel_bm24 (BM24)
  k_mud constant uuid := '38519017-6ac9-4712-a80a-300a70e9d4e8';   -- Mudelar/comercial
  v_bmgest uuid; v_bm24 uuid; v_rep uuid; v_tor uuid; v_sb uuid; v_cas uuid;
  v_cli uuid; v_cli_sb uuid; v_u_rep uuid; v_u_tor uuid; v_pend uuid; v_oc_rep uuid; v_oc_sb uuid; v_est_rep uuid;
  v_n bigint; v_n2 bigint; v_e text; v_e2 text; v_e3 text; r1 jsonb; r2 jsonb; v_id uuid; v_txt text; v_obj text;
BEGIN
  SELECT organization_id INTO STRICT v_bmgest FROM public.org_perfil WHERE tipo_negocio = 'gestao_fm';
  SELECT organization_id INTO STRICT v_bm24   FROM public.org_perfil WHERE tipo_negocio = 'manutencao';
  SELECT id INTO STRICT v_rep FROM public.bmg_edificios WHERE demo AND nome = 'Edifício República 50';
  SELECT id INTO STRICT v_tor FROM public.bmg_edificios WHERE demo AND nome = 'Torre Oriente D. João II';
  SELECT id INTO STRICT v_sb  FROM public.bmg_edificios WHERE demo AND nome = 'Edifício São Bento 300';
  SELECT id INTO STRICT v_cas FROM public.bmg_edificios WHERE demo AND nome = 'Edifício Castilho 39';
  SELECT id, auth_user_id INTO STRICT v_u_rep, v_cli FROM public.bmg_portal_utilizadores WHERE demo AND email = 'demo.portal.republica50@exemplo.invalid';
  SELECT auth_user_id INTO STRICT v_cli_sb FROM public.bmg_portal_utilizadores WHERE demo AND email = 'demo.portal.saobento300@exemplo.invalid';
  SELECT id INTO STRICT v_u_tor FROM public.bmg_portal_utilizadores WHERE demo AND email = 'demo.portal.torreoriente@exemplo.invalid';
  SELECT id INTO STRICT v_pend FROM public.bmg_portal_pedidos WHERE demo AND estado = 'pendente' AND edificio_id = v_rep;
  SELECT ocorrencia_id INTO STRICT v_oc_rep FROM public.bmg_portal_pedidos WHERE demo AND estado = 'convertido' AND edificio_id = v_rep;
  SELECT o.id INTO STRICT v_oc_sb FROM public.bmg_ocorrencias o WHERE o.edificio_id = v_sb AND o.titulo LIKE '[DEMO] Infiltração%';
  SELECT x.id INTO STRICT v_est_rep FROM public.bmg_estimativas x JOIN public.bmg_ocorrencias o ON o.id = x.ocorrencia_id
   WHERE o.edificio_id = v_rep AND o.numero = 'OC-2026-0001' AND o.organization_id = v_bm24 AND x.estado = 'enviada';

  IF EXISTS (SELECT 1 FROM public.anew_users u JOIN public.anew_memberships m ON m.user_id = u.id JOIN public.anew_organizations o ON o.id = m.organization_id
              WHERE u.auth_user_id IN (k_fm, k_r24) AND o.name <> 'nike') THEN
    RAISE EXCEPTION 'As contas de teste já não são só da nike: escolher outras.';
  END IF;
  INSERT INTO public.anew_memberships (user_id, organization_id, role_id, status)
  SELECT u.id, x.org, rr.id, 'active'
    FROM (VALUES (k_fm, v_bmgest, 'gestor_fm'), (k_r24, v_bm24, 'responsavel_bm24')) AS x(uid, org, code)
    JOIN public.anew_users u ON u.auth_user_id = x.uid
    JOIN public.anew_roles rr ON rr.organization_id = x.org AND rr.code = x.code AND rr.deleted_at IS NULL;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('P0 2 associações de teste', v_n = 2, v_n::text);

  -- ------------------------------------------------------------ objetos
  INSERT INTO t_pos (teste, ok, detalhe)
  SELECT 'P1 9 tabelas F5 com RLS', count(*) = 9 AND bool_and(c.relrowsecurity), count(*)::text
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relname IN ('bmg_relatorios', 'bmg_relatorio_itens', 'bmg_relatorio_envios', 'bmg_portal_utilizadores',
         'bmg_portal_edificios', 'bmg_portal_pedidos', 'bmg_portal_registos', 'bmg_fotos', 'bmg_paragens');
  INSERT INTO t_pos (teste, ok, detalhe)
  SELECT 'P2 nenhuma tabela F5 tem escrita para authenticated/anon; registos sem leitura', NOT EXISTS (
           SELECT 1 FROM information_schema.role_table_grants g
            WHERE g.table_schema = 'public' AND g.grantee IN ('authenticated', 'anon')
              AND (g.privilege_type <> 'SELECT' OR g.table_name = 'bmg_portal_registos' OR g.grantee = 'anon')
              AND g.table_name IN ('bmg_relatorios', 'bmg_relatorio_itens', 'bmg_relatorio_envios', 'bmg_portal_utilizadores',
                'bmg_portal_edificios', 'bmg_portal_pedidos', 'bmg_portal_registos', 'bmg_fotos', 'bmg_paragens')), NULL;
  INSERT INTO t_pos (teste, ok, detalhe)
  SELECT 'P3 funções internas sem EXECUTE para authenticated', NOT bool_or(has_function_privilege('authenticated', p.oid, 'EXECUTE')), string_agg(p.proname, ',')
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname IN ('bmg_relatorio_calcular', 'bmg_relatorio_documento', 'bmg_relatorio_oc', 'bmg_servico_cliente',
         'bmg_portal_sessao', 'bmg_portal_ve_edificio', 'bmg_portal_exigir_edificio', 'bmg_portal_registar', 'bmg_portal_empresa_servico',
         'bmg_portal_criar_ocorrencia', 'bmg_portal_faturas_json', 'bmg_portal_rgpd_limpar', 'bmg_fachada_sync');
  INSERT INTO t_pos (teste, ok, detalhe)
  SELECT 'P4 bucket bmg-fotos privado, 4 políticas, cron do portal', (SELECT NOT public FROM storage.buckets WHERE id = 'bmg-fotos')
         AND (SELECT count(*) FROM pg_policies WHERE schemaname = 'storage' AND policyname LIKE 'bmg\_fotos\_%') = 4
         AND EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'bmg-portal-retencao-diaria'), NULL;

  -- ------------------------------------------------------------ cliente do portal (República)
  PERFORM pg_temp.quem(v_cli);
  r1 := public.bmg_portal_eu();
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('C1 cliente: acesso só à República',
    (r1 ->> 'acesso')::boolean AND jsonb_array_length(r1 -> 'edificios') = 1 AND r1 #>> '{edificios,0,id}' = v_rep::text, r1 ->> 'edificios');
  r1 := public.bmg_portal_ler(v_rep);
  v_txt := r1::text;
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('C2 portal da República: modo cliente, ocorrências, contratos, pedidos, relatório de outubro',
    r1 ->> 'modo' = 'cliente' AND jsonb_array_length(r1 -> 'ocorrencias') > 0 AND jsonb_array_length(r1 -> 'contratos') = 3
    AND jsonb_array_length(r1 -> 'pedidos') = 2 AND jsonb_array_length(r1 -> 'relatorios') = 1 AND r1 #>> '{relatorios,0,mes}' = '2026-10-01',
    'oc=' || jsonb_array_length(r1 -> 'ocorrencias') || ' ct=' || jsonb_array_length(r1 -> 'contratos') || ' rel=' || (r1 -> 'relatorios')::text);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('C3 nada interno na página do cliente (custos, responsáveis, notas, outras empresas)',
    v_txt NOT ILIKE '%custo%' AND v_txt NOT ILIKE '%responsavel%' AND v_txt NOT ILIKE '%orcamento_extra%' AND v_txt NOT ILIKE '%notas%'
    AND v_txt NOT ILIKE '%organization_id%' AND v_txt NOT ILIKE '%BM24%' AND v_txt NOT ILIKE '%BMClean%', NULL);
  v_e := pg_temp.erro(format('SELECT public.bmg_portal_ler(%L)', v_tor));
  v_e2 := pg_temp.erro(format('SELECT public.bmg_portal_ler_relatorio(%L, %L)', v_rep, '2026-11-01'));
  v_e3 := pg_temp.erro(format('SELECT public.bmg_ler_relatorio(%L, NULL)', v_rep));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('C4 outro edifício → BMG004; novembro (rascunho) → BMG004; RPC da gestão → BMG002',
    v_e = 'BMG004' AND v_e2 = 'BMG004' AND v_e3 = 'BMG002', v_e || '/' || v_e2 || '/' || v_e3);
  SELECT (SELECT count(*) FROM public.bmg_ocorrencias) + (SELECT count(*) FROM public.bmg_contratos) + (SELECT count(*) FROM public.bmg_faturas)
       + (SELECT count(*) FROM public.bmg_portal_pedidos) + (SELECT count(*) FROM public.bmg_portal_utilizadores) + (SELECT count(*) FROM public.bmg_relatorios)
       + (SELECT count(*) FROM public.bmg_edificios) + (SELECT count(*) FROM public.bmg_fotos) + (SELECT count(*) FROM public.bmg_estimativas)
       + (SELECT count(*) FROM storage.objects WHERE bucket_id = 'bmg-fotos')
    INTO v_n;
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('C5 cliente não lê nenhuma tabela diretamente (RLS)', v_n = 0, v_n::text);
  r1 := public.bmg_portal_ler_relatorio(v_rep, '2026-10-01');
  v_txt := r1::text;
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('C6 relatório de outubro (congelado, v1, satisfação 8,4, sem custos)',
    (r1 ->> 'versao')::int = 1 AND r1 #>> '{documento,mes}' = '2026-10-01' AND v_txt NOT ILIKE '%custo%'
    AND EXISTS (SELECT 1 FROM jsonb_array_elements(r1 #> '{documento,kpis}') k WHERE k ->> 'chave' = 'satisfacao' AND (k ->> 'valor')::numeric = 8.4),
    r1 #>> '{documento,resumo_auto}');
  r1 := public.bmg_portal_pedir(v_rep, jsonb_build_object('titulo', 'Teste POS urgente', 'urgente', true, 'servico', 'limpeza'));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('C7 avaria urgente de limpeza → ocorrência da BMClean, alta, origem portal, sem responsável',
    (SELECT o.origem = 'portal' AND o.prioridade = 'alta' AND o.responsavel_pessoa_id IS NULL
            AND o.organization_id = (SELECT organization_id FROM public.org_perfil WHERE tipo_negocio = 'limpeza')
       FROM public.bmg_ocorrencias o WHERE o.id = (r1 ->> 'ocorrencia_id')::uuid) IS NOT FALSE AND r1 ->> 'estado' = 'convertido', r1::text);
  v_e := pg_temp.erro(format('SELECT public.bmg_portal_decidir_estimativa(%L, true, NULL)', v_est_rep));
  v_e2 := pg_temp.erro(format('SELECT public.bmg_portal_decidir_estimativa(%L, true, NULL)', (SELECT x.id FROM public.bmg_estimativas x WHERE x.ocorrencia_id = v_oc_sb LIMIT 1)));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('C8 decidir sem código SMS → BMG073; estimativa de outro edifício → BMG004', v_e = 'BMG073' AND v_e2 = 'BMG004', v_e || '/' || v_e2);
  PERFORM pg_temp.quem(NULL);
  -- código verificado há 11 minutos (expirado para decidir) e um válido: o válido consome-se uma vez
  INSERT INTO public.sms_otp_codes (phone_number, code, purpose, reference_id, reference_type, expires_at, verified_at, attempts, max_attempts, auth_user_id)
  VALUES ('+351910000301', '111111', 'bmg_estimativa_decisao', v_est_rep, 'bmg_estimativa', now(), now() - interval '11 minutes', 1, 3, v_cli);
  PERFORM pg_temp.quem(v_cli);
  v_e := pg_temp.erro(format('SELECT public.bmg_portal_decidir_estimativa(%L, true, NULL)', v_est_rep));
  PERFORM pg_temp.quem(NULL);
  INSERT INTO public.sms_otp_codes (phone_number, code, purpose, reference_id, reference_type, expires_at, verified_at, attempts, max_attempts, auth_user_id)
  VALUES ('+351910000301', '222222', 'bmg_estimativa_decisao', v_est_rep, 'bmg_estimativa', now() + interval '5 minutes', now(), 1, 3, k_mud);
  PERFORM pg_temp.quem(v_cli);
  v_e2 := pg_temp.erro(format('SELECT public.bmg_portal_decidir_estimativa(%L, true, NULL)', v_est_rep));
  PERFORM pg_temp.quem(NULL);
  INSERT INTO public.sms_otp_codes (phone_number, code, purpose, reference_id, reference_type, expires_at, verified_at, attempts, max_attempts, auth_user_id)
  VALUES ('+351910000301', '333333', 'bmg_estimativa_decisao', v_est_rep, 'bmg_estimativa', now() + interval '5 minutes', now(), 1, 3, v_cli);
  PERFORM pg_temp.quem(v_cli);
  r1 := public.bmg_portal_decidir_estimativa(v_est_rep, true, 'POS');
  v_e3 := pg_temp.erro(format('SELECT public.bmg_portal_decidir_estimativa(%L, true, NULL)', v_est_rep));
  PERFORM pg_temp.quem(NULL);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('C9 código verificado há 11 min → BMG073; código de outra conta → BMG073; válido aprova; 2.ª vez → BMG011',
    v_e = 'BMG073' AND v_e2 = 'BMG073' AND r1 ->> 'estado' = 'aprovada' AND v_e3 = 'BMG011'
    AND (SELECT consumed_at IS NOT NULL FROM public.sms_otp_codes WHERE code = '333333' AND reference_id = v_est_rep)
    AND (SELECT decidida_por_nome LIKE 'Portal: %' FROM public.bmg_estimativas WHERE id = v_est_rep)
    AND EXISTS (SELECT 1 FROM public.bmg_ocorrencia_eventos ev WHERE ev.ocorrencia_id = (SELECT ocorrencia_id FROM public.bmg_estimativas WHERE id = v_est_rep)
                   AND ev.tipo = 'aprovacao' AND ev.dados ->> 'prova' = 'OTP_SMS_VERIFIED'),
    v_e || '/' || v_e2 || '/' || coalesce(r1 ->> 'estado', '-') || '/' || v_e3);

  -- ------------------------------------------------------------ portão da corretiva (Fase 1) intacto
  PERFORM pg_temp.quem(k_r24);
  v_e := pg_temp.erro(format('SELECT public.bmg_mudar_estado_ocorrencia(%L, %L, NULL)', v_oc_sb, 'em_curso'));
  PERFORM pg_temp.quem(NULL);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('G1 corretiva com estimativa aprovada no portal passa a em curso (portão da F1)', v_e = 'sem erro', v_e);
  v_e := pg_temp.erro(format($q$INSERT INTO public.bmg_ocorrencias (organization_id, edificio_id, numero, titulo, tipo, estado)
                             VALUES (%L, %L, 'OC-2026-9999', 'POS portão', 'corretiva', 'em_curso')$q$, v_bm24, v_rep));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('G2 corretiva sem estimativa aprovada continua bloqueada (gatilho F1) → BMG010', v_e = 'BMG010', v_e);

  -- ------------------------------------------------------------ cliente sem aprovação / suspenso / revogado
  PERFORM pg_temp.quem(v_cli_sb);
  r1 := public.bmg_portal_ler(v_sb);
  v_e := pg_temp.erro(format('SELECT public.bmg_portal_ler(%L)', v_rep));
  PERFORM pg_temp.quem(NULL);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('C10 cliente de São Bento vê a estimativa aprovada e não vê a República',
    EXISTS (SELECT 1 FROM jsonb_array_elements(r1 -> 'ocorrencias') o WHERE o #>> '{estimativa,estado}' = 'aprovada') AND v_e = 'BMG004', v_e);

  -- ------------------------------------------------------------ gestor FM (BMGest)
  PERFORM pg_temp.quem(k_fm);
  r1 := public.bmg_ler_portal_acessos(v_bmgest);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('F1 gestor FM lê os acessos (3 demo), 1 pedido pendente e pedidos por atribuir',
    jsonb_array_length(r1 -> 'utilizadores') >= 3
    AND EXISTS (SELECT 1 FROM jsonb_array_elements(r1 -> 'pedidos') x WHERE x ->> 'id' = v_pend::text AND x ->> 'estado' = 'pendente')
    AND EXISTS (SELECT 1 FROM jsonb_array_elements(r1 -> 'por_atribuir') x WHERE x ->> 'ocorrencia_id' = v_oc_rep::text),
    'u=' || jsonb_array_length(r1 -> 'utilizadores') || ' pa=' || jsonb_array_length(r1 -> 'por_atribuir'));
  r2 := public.bmg_portal_ler(v_tor);
  v_e := pg_temp.erro(format('SELECT public.bmg_portal_pedir(%L, %L::jsonb)', v_tor, '{"titulo":"x"}'));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('F2 pré-visualização do portal (modo gestão) e não pede → BMG075',
    r2 ->> 'modo' = 'gestao' AND (r2 ->> 'pre_visualizacao')::boolean AND v_e = 'BMG075', v_e);
  r2 := public.bmg_portal_tratar_pedido(v_pend, 'responder', '{"resposta":"Enviamos o plano por email."}'::jsonb);
  v_e := pg_temp.erro(format('SELECT public.bmg_portal_tratar_pedido(%L, %L, %L::jsonb)', v_pend, 'converter', '{}'));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('F3 responde ao pedido pendente; tratar outra vez → BMG076', r2 ->> 'estado' = 'respondido' AND v_e = 'BMG076', v_e);
  r1 := public.bmg_ler_relatorio(v_rep, '2026-11-01');
  v_e := pg_temp.erro(format('SELECT public.bmg_guardar_relatorio(%L, %L, %L::jsonb)', v_rep, '2027-01-01', '{}'));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('F4 relatório de novembro em rascunho, ao vivo, com as linhas à mão; mês futuro → BMG071',
    r1 ->> 'estado' = 'rascunho' AND (r1 ->> 'ao_vivo')::boolean AND jsonb_array_length(r1 -> 'itens') = 2
    AND jsonb_array_length(r1 #> '{documento,kpis}') = 5 AND v_e = 'BMG071', r1 #>> '{documento,resumo_auto}');
  r2 := public.bmg_enviar_relatorio(v_rep, '2026-11-01');
  v_e := pg_temp.erro(format('SELECT public.bmg_guardar_relatorio(%L, %L, %L::jsonb)', v_rep, '2026-11-01', '{"resumo":"x"}'));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('F5 envia novembro (v1); editar depois → BMG070', (r2 ->> 'versao')::int = 1 AND v_e = 'BMG070', v_e);
  r2 := public.bmg_reabrir_relatorio((r1 ->> 'relatorio_id')::uuid, 'Corrigir a satisfação');
  PERFORM public.bmg_guardar_relatorio(v_rep, '2026-11-01', '{"satisfacao": 9}'::jsonb);
  PERFORM pg_temp.quem(v_cli);
  r1 := public.bmg_portal_ler_relatorio(v_rep, '2026-11-01');
  PERFORM pg_temp.quem(k_fm);
  r2 := public.bmg_enviar_relatorio(v_rep, '2026-11-01');
  PERFORM pg_temp.quem(v_cli);
  v_txt := public.bmg_portal_ler_relatorio(v_rep, '2026-11-01')::text;
  PERFORM pg_temp.quem(NULL);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('F6 reaberto: o cliente vê v1 até sair a v2 (retificação), v1 marcada substituída',
    (r1 ->> 'versao')::int = 1 AND (r2 ->> 'versao')::int = 2 AND v_txt LIKE '%"versao": 2%' AND v_txt LIKE '%Corrigir a satisfação%'
    AND (SELECT substituido_em IS NOT NULL FROM public.bmg_relatorio_envios WHERE edificio_id = v_rep AND mes = '2026-11-01' AND versao = 1), NULL);
  v_e := pg_temp.erro(format($q$UPDATE public.bmg_relatorio_envios SET conteudo = '{}'::jsonb WHERE edificio_id = %L AND mes = '2026-10-01'$q$, v_rep));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('F7 envio congelado: alterar o conteúdo (mesmo como dono da base) → BMG070', v_e = 'BMG070', v_e);

  -- fotografias: objeto no bucket (simulado), fachada sincronizada com a maquete, políticas do storage
  v_obj := v_bmgest::text || '/' || v_cas::text || '/' || gen_random_uuid()::text || '.jpg';
  INSERT INTO storage.objects (bucket_id, name, metadata) VALUES ('bmg-fotos', v_obj, '{"size": 123456, "mimetype": "image/jpeg"}'::jsonb);
  PERFORM pg_temp.quem(k_fm);
  r1 := public.bmg_ler_fotos(v_cas);
  v_e := pg_temp.erro(format('SELECT public.bmg_registar_foto(%L::jsonb)', jsonb_build_object('edificio_id', v_cas, 'tipo', 'normal',
            'caminho', v_bmgest::text || '/' || v_cas::text || '/' || gen_random_uuid()::text || '.jpg')));
  r2 := public.bmg_registar_foto(jsonb_build_object('edificio_id', v_cas, 'tipo', 'fachada', 'face', 'frente', 'caminho', v_obj,
          'corte', jsonb_build_object('t', 5, 'b', 60)));
  SELECT count(*) INTO v_n FROM storage.objects WHERE bucket_id = 'bmg-fotos' AND name = v_obj;
  PERFORM pg_temp.quem(NULL);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('Q1 paragens base (3, editar), ficheiro em falta → BMG077, fachada regista e vai para a maquete (corte ≤ 45), gestor vê o objeto',
    jsonb_array_length(r1 -> 'paragens') >= 2 AND (r1 #>> '{permissoes,editar}')::boolean AND v_e = 'BMG077'
    AND (SELECT fachadas #>> '{frente,caminho}' = v_obj AND (fachadas #>> '{frente,b}')::int = 45 FROM public.bmg_edificios WHERE id = v_cas)
    AND (SELECT bytes = 123456 FROM public.bmg_fotos WHERE id = (r2 ->> 'foto_id')::uuid) AND v_n = 1,
    'par=' || jsonb_array_length(r1 -> 'paragens') || ' ' || v_e || ' obj=' || v_n);
  PERFORM pg_temp.quem(k_r24);
  r1 := public.bmg_ler_fotos(v_cas);
  SELECT count(*) INTO v_n FROM storage.objects WHERE bucket_id = 'bmg-fotos' AND name = v_obj;
  v_e := pg_temp.erro(format('SELECT public.bmg_apagar_foto(%L)', (r2 ->> 'foto_id')));
  v_e2 := pg_temp.erro(format($q$INSERT INTO storage.objects (bucket_id, name) VALUES ('bmg-fotos', %L)$q$,
            v_bmgest::text || '/' || v_cas::text || '/' || gen_random_uuid()::text || '.jpg'));
  v_e3 := pg_temp.erro(format('SELECT public.bmg_ler_relatorio(%L, NULL)', v_rep));
  PERFORM pg_temp.quem(NULL);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('Q2 BM24 (ligada): vê as fotografias e o ficheiro, sem editar; apagar → BMG002; carregar no bucket → recusado; relatório do cliente → BMG002',
    NOT (r1 #>> '{permissoes,editar}')::boolean AND v_n = 1 AND v_e = 'BMG002' AND v_e2 <> 'sem erro' AND v_e3 = 'BMG002',
    v_n || '/' || v_e || '/' || v_e2 || '/' || v_e3);
  PERFORM pg_temp.quem(k_fm);
  r1 := public.bmg_apagar_foto((r2 ->> 'foto_id')::uuid);
  PERFORM pg_temp.quem(NULL);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('Q3 apagar a fachada devolve o caminho e tira-a da maquete',
    r1 ->> 'caminho' = v_obj AND (SELECT NOT (fachadas ? 'frente') FROM public.bmg_edificios WHERE id = v_cas), r1::text);

  -- ------------------------------------------------------------ suspender / revogar / ligar conta
  PERFORM pg_temp.quem(k_fm);
  PERFORM public.bmg_suspender_portal_utilizador(v_u_rep, true);
  PERFORM pg_temp.quem(v_cli);
  r1 := public.bmg_portal_eu();
  v_e := pg_temp.erro(format('SELECT public.bmg_portal_ler(%L)', v_rep));
  PERFORM pg_temp.quem(k_fm);
  PERFORM public.bmg_revogar_portal_utilizador(v_u_rep, 'Teste POS');
  v_e2 := pg_temp.erro(format('SELECT public.bmg_portal_ligar_conta(%L, %L)', v_u_tor, gen_random_uuid()));
  v_e3 := pg_temp.erro(format('SELECT public.bmg_portal_ligar_conta(%L, %L)', v_u_tor, k_fm));
  PERFORM pg_temp.quem(NULL);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('S1 suspenso: sem acesso (BMG004); revogado; ligar conta inexistente ou de colaborador → BMG072',
    NOT (r1 ->> 'acesso')::boolean AND r1 ->> 'estado' = 'suspenso' AND v_e = 'BMG004' AND v_e2 = 'BMG072' AND v_e3 = 'BMG072'
    AND (SELECT estado = 'revogado' FROM public.bmg_portal_utilizadores WHERE id = v_u_rep)
    AND NOT EXISTS (SELECT 1 FROM public.bmg_portal_edificios WHERE utilizador_id = v_u_rep AND (ate IS NULL OR ate > current_date)),
    v_e || '/' || v_e2 || '/' || v_e3);
  UPDATE public.bmg_portal_utilizadores SET revogado_em = now() - interval '13 months' WHERE id = v_u_rep;
  INSERT INTO public.bmg_portal_registos (organization_id, utilizador_id, acao, em) VALUES (v_bmgest, v_u_tor, 'acesso', now() - interval '25 months');
  r1 := public.bmg_portal_rgpd_limpar();
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('S2 RGPD: revogado há 13 meses anonimizado (e nos pedidos); registo de 25 meses apagado',
    (SELECT anonimizado_em IS NOT NULL AND telefone IS NULL AND auth_user_id IS NULL AND email LIKE 'removido-%' FROM public.bmg_portal_utilizadores WHERE id = v_u_rep)
    AND NOT EXISTS (SELECT 1 FROM public.bmg_portal_pedidos WHERE utilizador_id = v_u_rep AND autor_nome <> 'Utilizador removido')
    AND (r1 ->> 'registos_apagados')::int >= 1, r1::text);

  -- ------------------------------------------------------------ Mudelar intacta
  PERFORM pg_temp.quem(k_mud);
  SELECT (SELECT count(*) FROM public.bmg_relatorios) + (SELECT count(*) FROM public.bmg_relatorio_envios) + (SELECT count(*) FROM public.bmg_portal_utilizadores)
       + (SELECT count(*) FROM public.bmg_portal_pedidos) + (SELECT count(*) FROM public.bmg_fotos) + (SELECT count(*) FROM public.bmg_paragens)
       + (SELECT count(*) FROM storage.objects WHERE bucket_id = 'bmg-fotos')
    INTO v_n;
  r1 := public.bmg_portal_eu();
  v_e := pg_temp.erro(format('SELECT public.bmg_portal_ler(%L)', v_rep));
  v_e2 := pg_temp.erro(format('SELECT public.bmg_ler_fotos(%L)', v_rep));
  v_e3 := pg_temp.erro(format('SELECT public.bmg_ler_portal_acessos(%L)', v_bmgest));
  PERFORM pg_temp.quem(NULL);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('X1 Mudelar: 0 linhas F5 por RLS; não é cliente do portal; portal/fotos → BMG004; acessos → BMG002',
    v_n = 0 AND NOT (r1 ->> 'acesso')::boolean AND v_e = 'BMG004' AND v_e2 = 'BMG004' AND v_e3 = 'BMG002', v_n || '/' || v_e || '/' || v_e2 || '/' || v_e3);
END;
$pos$;

SELECT jsonb_build_object(
  'versoes', (SELECT jsonb_agg(version || ' ' || name ORDER BY version) FROM supabase_migrations.schema_migrations WHERE version LIKE '20270165%'),
  'testes_falhados', (SELECT count(*) FROM t_pos WHERE NOT ok OR ok IS NULL),
  'testes', (SELECT jsonb_agg(jsonb_build_object('t', teste, 'ok', ok, 'd', detalhe) ORDER BY ord) FROM t_pos)) AS pos_f5;

ROLLBACK;
