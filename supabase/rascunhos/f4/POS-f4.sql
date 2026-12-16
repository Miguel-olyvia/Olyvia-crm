-- ==============================================================================
-- POS-f4.sql — verificação da Fase 4 BMG depois de aplicada (e da DEMO-f4.sql). SÓ LEITURA: corre em BEGIN … ROLLBACK.
-- ==============================================================================
-- Base: só RH (uetjghdkwbywbftedtth), via rhq.ps1. Como POS-f3.sql, associa DENTRO da transação (desfeito no ROLLBACK) contas
-- de teste só da nike a papéis BMG: técnico de concierge (BMConcierge), gestor_fm (BMGest), responsavel_bm24 (BM24) e depois
-- responsavel_bmclean (BMClean). Usa também uma conta só da Mudelar. Devolve UMA linha com o resultado de cada verificação.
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
  k_con constant uuid := '460560eb-0b48-4d25-b5ed-97c61f68a963';   -- só nike → tecnico_de_concierge (BMConcierge) nesta transação
  k_fm  constant uuid := 'c49d5947-f11d-4115-94c2-7008714b2f63';   -- só nike → gestor_fm (BMGest)
  k_r24 constant uuid := '37069e32-c4ce-47f1-f42f-9e2a89eb92a3';   -- só nike → responsavel_bm24 (BM24), depois responsavel_bmclean
  k_mud constant uuid := '38519017-6ac9-4712-a80a-300a70e9d4e8';   -- Mudelar/comercial
  v_bmgest uuid; v_bm24 uuid; v_bmclean uuid; v_conc uuid; v_admin uuid;
  v_rep uuid; v_cas uuid; v_tor uuid; v_roma uuid; v_arr uuid; v_bc1 uuid; v_bc2 uuid;
  v_nuno uuid; v_joaquim uuid; v_rosa uuid; v_tar uuid; v_id uuid; v_id2 uuid; v_reg uuid;
  v_hoje date := public.bmg_hoje(); r1 jsonb; r2 jsonb; v_n bigint; v_n2 bigint; v_e text; v_e2 text;
BEGIN
  SELECT organization_id INTO STRICT v_bmgest  FROM public.org_perfil WHERE tipo_negocio = 'gestao_fm';
  SELECT organization_id INTO STRICT v_bm24    FROM public.org_perfil WHERE tipo_negocio = 'manutencao';
  SELECT organization_id INTO STRICT v_bmclean FROM public.org_perfil WHERE tipo_negocio = 'limpeza';
  SELECT organization_id INTO STRICT v_conc    FROM public.org_perfil WHERE tipo_negocio = 'concierge';
  SELECT id INTO STRICT v_rep  FROM public.bmg_edificios WHERE demo AND nome = 'Edifício República 50';
  SELECT id INTO STRICT v_cas  FROM public.bmg_edificios WHERE demo AND nome = 'Edifício Castilho 39';
  SELECT id INTO STRICT v_tor  FROM public.bmg_edificios WHERE demo AND nome = 'Torre Oriente D. João II';
  SELECT id INTO STRICT v_roma FROM public.bmg_edificios WHERE demo AND nome = 'Edifício Roma 80';
  SELECT a.id INTO STRICT v_arr FROM public.bmg_arrecadacoes a JOIN public.warehouses w ON w.id = a.warehouse_id WHERE w.code = 'DEMO-ARR-E1';
  SELECT id INTO STRICT v_bc1 FROM public.products WHERE sku = 'DEMO-BMG-BC-001';
  SELECT id INTO STRICT v_bc2 FROM public.products WHERE sku = 'DEMO-BMG-BC-002';
  SELECT id INTO STRICT v_nuno FROM public.pessoas WHERE apelido = 'Antunes [DEMO]';
  SELECT id INTO STRICT v_joaquim FROM public.pessoas WHERE apelido = 'Sousa [DEMO]';
  SELECT id INTO STRICT v_rosa FROM public.pessoas WHERE apelido = 'Pires [DEMO]';
  SELECT u.auth_user_id INTO STRICT v_admin FROM public.anew_users u JOIN public.anew_memberships m ON m.user_id = u.id
    JOIN public.anew_roles r ON r.id = m.role_id
   WHERE m.organization_id = v_bmgest AND m.status = 'active' AND r.code = 'system_admin' AND u.deleted_at IS NULL
   ORDER BY u.created_at, u.id LIMIT 1;

  IF EXISTS (SELECT 1 FROM public.anew_users u JOIN public.anew_memberships m ON m.user_id = u.id JOIN public.anew_organizations o ON o.id = m.organization_id
              WHERE u.auth_user_id IN (k_con, k_fm, k_r24) AND o.name <> 'nike') THEN
    RAISE EXCEPTION 'As contas de teste já não são só da nike: escolher outras.';
  END IF;
  INSERT INTO public.anew_memberships (user_id, organization_id, role_id, status)
  SELECT u.id, x.org, r.id, 'active'
    FROM (VALUES (k_con, v_conc, 'tecnico_de_concierge'), (k_fm, v_bmgest, 'gestor_fm'), (k_r24, v_bm24, 'responsavel_bm24')) AS x(uid, org, code)
    JOIN public.anew_users u ON u.auth_user_id = x.uid
    JOIN public.anew_roles r ON r.organization_id = x.org AND r.code = x.code AND r.deleted_at IS NULL;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('P0 3 associações de teste', v_n = 3, v_n::text);

  -- ------------------------------------------------------------ objetos
  INSERT INTO t_pos (teste, ok, detalhe)
  SELECT 'P1 13 tabelas F4 com RLS e 1 política de leitura cada', count(*) = 13 AND bool_and(c.relrowsecurity)
           AND bool_and((SELECT count(*) FROM pg_policies pp WHERE pp.tablename = c.relname) = 1), count(*)::text
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relname IN ('bmg_limpeza_tarefas', 'bmg_limpeza_registos', 'bmg_consumos', 'bmg_reposicoes', 'bmg_config',
          'bmg_concierge_turnos', 'bmg_concierge_encomendas', 'bmg_concierge_visitas', 'bmg_concierge_livro', 'bmg_fm_backlog', 'bmg_fm_prazos',
          'bmg_equipa_atribuicoes', 'bmg_certificacoes');
  INSERT INTO t_pos (teste, ok, detalhe)
  SELECT 'P2 nenhuma tabela F4 tem escrita para authenticated/anon', NOT EXISTS (
           SELECT 1 FROM information_schema.role_table_grants g
            WHERE g.table_schema = 'public' AND g.grantee IN ('authenticated', 'anon') AND g.privilege_type <> 'SELECT'
              AND g.table_name IN ('bmg_limpeza_tarefas', 'bmg_limpeza_registos', 'bmg_consumos', 'bmg_reposicoes', 'bmg_config',
                'bmg_concierge_turnos', 'bmg_concierge_encomendas', 'bmg_concierge_visitas', 'bmg_concierge_livro', 'bmg_fm_backlog',
                'bmg_fm_prazos', 'bmg_equipa_atribuicoes', 'bmg_certificacoes')), NULL;
  INSERT INTO t_pos (teste, ok, detalhe)
  SELECT 'P3 cron da retenção RGPD', count(*) = 1, max(schedule) FROM cron.job WHERE jobname = 'bmg-portaria-retencao-diaria';
  INSERT INTO t_pos (teste, ok, detalhe)
  SELECT 'P4 funções internas sem EXECUTE para authenticated', NOT bool_or(has_function_privilege('authenticated', p.oid, 'EXECUTE')), string_agg(p.proname, ',')
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname IN ('bmg_f4_pode', 'bmg_f4_exigir', 'bmg_concierge_exigir', 'bmg_concierge_exigir_linha',
         'bmg_rgpd_limpar_portaria', 'bmg_agenda_blocos', 'bmg_cert_fase', 'bmg_retencao_portaria', 'bmg_turno_min');

  -- ------------------------------------------------------------ técnico de concierge (BMConcierge)
  PERFORM pg_temp.quem(k_con);
  r1 := public.bmg_ler_concierge(v_rep);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('C1 concierge lê a portaria da República (registar sim, editar não)',
    (r1 ->> 'ver')::boolean AND (r1 #>> '{permissoes,registar}')::boolean AND NOT (r1 #>> '{permissoes,editar}')::boolean
    AND jsonb_array_length(r1 #> '{encomendas,por_entregar}') = 3,
    (r1 -> 'permissoes')::text || ' enc=' || jsonb_array_length(r1 #> '{encomendas,por_entregar}'));
  v_id := public.bmg_registar_encomenda(jsonb_build_object('edificio_id', v_rep, 'destinatario', 'Teste POS'));
  PERFORM public.bmg_entregar_encomenda(v_id, 'Teste');
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('C2 regista e entrega encomenda (fica da BMConcierge)',
    (SELECT organization_id = v_conc AND entregue_em IS NOT NULL FROM public.bmg_concierge_encomendas WHERE id = v_id), NULL);
  v_e := pg_temp.erro(format('SELECT public.bmg_entregar_encomenda(%L)', v_id));
  v_e2 := pg_temp.erro(format('SELECT public.bmg_apagar_encomenda(%L)', v_id));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('C3 entregar 2× → BMG067; apagar sem editar → BMG002', v_e = 'BMG067' AND v_e2 = 'BMG002', v_e || '/' || v_e2);
  v_e := pg_temp.erro(format('SELECT public.bmg_guardar_turno(%L::jsonb)', jsonb_build_object('edificio_id', v_rep, 'dia_semana', 1, 'hora_inicio', '01:00', 'hora_fim', '02:00')));
  v_e2 := pg_temp.erro(format('SELECT public.bmg_registar_visita(%L::jsonb)', jsonb_build_object('edificio_id', v_cas, 'visitante_nome', 'X')));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('C4 turnos sem editar → BMG002; edifício sem concierge → BMG061', v_e = 'BMG002' AND v_e2 = 'BMG061', v_e || '/' || v_e2);
  v_id := public.bmg_registar_livro(jsonb_build_object('edificio_id', v_rep, 'texto', 'Teste POS'));
  PERFORM public.bmg_anular_livro(v_id, 'engano');
  SELECT id INTO v_id2 FROM public.bmg_concierge_livro WHERE edificio_id = v_rep AND anulado_em IS NULL AND registado_por <> auth.uid() LIMIT 1;
  v_e := pg_temp.erro(format('SELECT public.bmg_anular_livro(%L, %L)', v_id2, 'x'));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('C5 anula o próprio registo do livro; o de outro → BMG002',
    (SELECT anulado_em IS NOT NULL FROM public.bmg_concierge_livro WHERE id = v_id) AND v_e = 'BMG002', v_e);
  SELECT count(*) INTO v_n FROM public.bmg_limpeza_tarefas;
  SELECT count(*) INTO v_n2 FROM public.bmg_fm_backlog;
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('C6 concierge não vê limpeza nem FM (RLS)', v_n = 0 AND v_n2 = 0, v_n || '/' || v_n2);
  v_e := pg_temp.erro('SELECT public.bmg_ler_agenda(NULL, NULL)');
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('C7 agenda do técnico de concierge sem ficha do RH ligada → BMG002', v_e = 'BMG002', v_e);
  PERFORM pg_temp.quem(NULL);

  -- ------------------------------------------------------------ gestor FM (BMGest)
  PERFORM pg_temp.quem(k_fm);
  r1 := public.bmg_ler_concierge(v_rep);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('F1 gestor FM lê a portaria (dona) sem escrever',
    (r1 ->> 'ver')::boolean AND NOT (r1 #>> '{permissoes,registar}')::boolean, (r1 -> 'permissoes')::text);
  v_e := pg_temp.erro(format('SELECT public.bmg_registar_encomenda(%L::jsonb)', jsonb_build_object('edificio_id', v_rep, 'destinatario', 'X')));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('F2 gestor FM não regista encomendas → BMG002', v_e = 'BMG002', v_e);
  r1 := public.bmg_ler_fm(v_rep);
  v_id := public.bmg_guardar_backlog(jsonb_build_object('edificio_id', v_rep, 'intervencao', 'Teste POS', 'estado', 'concluida'));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('F3 ler_fm (backlog 4, 1 prazo em alerta) e guardar backlog concluído',
    (r1 ->> 'ver')::boolean AND jsonb_array_length(r1 -> 'backlog') = 4 AND (r1 ->> 'prazos_sem_decisao_60')::int = 1
    AND (SELECT concluida_em = v_hoje FROM public.bmg_fm_backlog WHERE id = v_id),
    'bl=' || jsonb_array_length(r1 -> 'backlog') || ' alerta=' || (r1 ->> 'prazos_sem_decisao_60'));
  SELECT id INTO v_id FROM public.bmg_fm_prazos WHERE edificio_id = v_rep AND decisao IS NULL AND termo < v_hoje + 60 LIMIT 1;
  PERFORM public.bmg_decidir_prazo(v_id, 'renegociar', 'pedir 3 propostas');
  v_e := pg_temp.erro(format('SELECT public.bmg_guardar_prazo(%L::jsonb)', jsonb_build_object('id', v_id, 'termo', v_hoje + 400)));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('F4 decidir prazo; mudar o termo limpa a decisão',
    v_e = 'sem erro' AND (SELECT decisao IS NULL AND notas LIKE '%pedir 3 propostas%' FROM public.bmg_fm_prazos WHERE id = v_id), v_e);
  r1 := public.bmg_ler_equipas(v_bmgest);
  r2 := public.bmg_ler_agenda(v_bmgest, NULL);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('F5 equipas da BMGest (2 [DEMO], horário do RH, certificação) e agenda',
    jsonb_array_length(r1 -> 'pessoas') >= 2
    AND EXISTS (SELECT 1 FROM jsonb_array_elements(r1 -> 'pessoas') x WHERE x #>> '{certificacao,fase}' = 'acompanhado')
    AND EXISTS (SELECT 1 FROM jsonb_array_elements(r1 -> 'pessoas') x WHERE jsonb_array_length(x -> 'horario') = 5)
    AND NOT (r2 ->> 'so_proprio')::boolean,
    'pessoas=' || jsonb_array_length(r1 -> 'pessoas') || ' blocos=' || jsonb_array_length(r2 -> 'blocos'));
  r1 := public.bmg_ler_operacao_carteira(NULL);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('F6 carteira operacional: ≥ 5 edifícios; República com encomendas e consumíveis abaixo',
    jsonb_array_length(r1 -> 'edificios') >= 5
    AND EXISTS (SELECT 1 FROM jsonb_array_elements(r1 -> 'edificios') x WHERE (x ->> 'edificio_id')::uuid = v_rep
                   AND (x ->> 'encomendas_por_entregar')::int >= 3 AND (x ->> 'consumiveis_abaixo')::int = 2),
    (SELECT x::text FROM jsonb_array_elements(r1 -> 'edificios') x WHERE (x ->> 'edificio_id')::uuid = v_rep));
  PERFORM pg_temp.quem(NULL);

  -- ------------------------------------------------------------ responsável BM24
  PERFORM pg_temp.quem(k_r24);
  r1 := public.bmg_ler_concierge(v_rep);
  r2 := public.bmg_ler_fm(v_rep);
  SELECT count(*) INTO v_n FROM public.bmg_concierge_encomendas;
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('M1 BM24 não vê portaria nem FM', NOT (r1 ->> 'ver')::boolean AND NOT (r2 ->> 'ver')::boolean AND v_n = 0,
    (r1 ->> 'ver') || '/' || (r2 ->> 'ver') || '/' || v_n);
  v_id := public.bmg_atribuir_pessoa(jsonb_build_object('pessoa_id', v_nuno, 'edificio_id', v_tor, 'funcao', 'tecnico'));
  v_e := pg_temp.erro(format('SELECT public.bmg_atribuir_pessoa(%L::jsonb)', jsonb_build_object('pessoa_id', v_nuno, 'edificio_id', v_roma, 'funcao', 'tecnico')));
  v_e2 := pg_temp.erro(format('SELECT public.bmg_atribuir_pessoa(%L::jsonb)', jsonb_build_object('pessoa_id', v_rosa, 'edificio_id', v_rep, 'funcao', 'outro')));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('M2 atribui técnico; empresa não ligada → BMG062; pessoa de outra empresa → BMG002',
    v_id IS NOT NULL AND v_e = 'BMG062' AND v_e2 = 'BMG002', v_e || '/' || v_e2);
  v_e := pg_temp.erro(format('SELECT public.bmg_terminar_atribuicao(%L)', v_id));
  v_e2 := pg_temp.erro(format('SELECT public.bmg_ler_equipas(%L)', v_bmclean));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('M3 terminar afetação de hoje = apagada; equipas da BMClean → BMG002',
    v_e = 'sem erro' AND NOT EXISTS (SELECT 1 FROM public.bmg_equipa_atribuicoes WHERE id = v_id) AND v_e2 = 'BMG002', v_e || '/' || v_e2);
  r1 := public.bmg_ler_agenda(NULL, NULL);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('M4 agenda da BM24: só pessoas da BM24, revisões/inspeções dos técnicos',
    NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r1 -> 'pessoas') x WHERE (x ->> 'organization_id')::uuid <> v_bm24)
    AND EXISTS (SELECT 1 FROM jsonb_array_elements(r1 -> 'blocos') x WHERE x ->> 'tipo' IN ('revisao', 'inspecao')),
    'pessoas=' || jsonb_array_length(r1 -> 'pessoas') || ' blocos=' || jsonb_array_length(r1 -> 'blocos'));
  v_e := pg_temp.erro(format('SELECT public.bmg_guardar_tarefa_limpeza(%L::jsonb)', jsonb_build_object('edificio_id', v_rep, 'tarefa', 'X')));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('M5 BM24 não planeia limpeza → BMG002', v_e = 'BMG002', v_e);
  PERFORM pg_temp.quem(NULL);

  -- ------------------------------------------------------------ responsável BMClean (a mesma conta, trocada de papel)
  UPDATE public.anew_memberships m SET organization_id = v_bmclean,
         role_id = (SELECT r.id FROM public.anew_roles r WHERE r.organization_id = v_bmclean AND r.code = 'responsavel_bmclean' AND r.deleted_at IS NULL)
   WHERE m.user_id = (SELECT id FROM public.anew_users WHERE auth_user_id = k_r24) AND m.organization_id = v_bm24;
  PERFORM pg_temp.quem(k_r24);
  r1 := public.bmg_ler_limpeza(v_rep, 14);
  SELECT id INTO v_tar FROM public.bmg_limpeza_tarefas WHERE edificio_id = v_rep AND tarefa = 'Lavar escadas e patamares';
  r2 := public.bmg_limpeza_feita(v_tar, NULL, NULL, 'POS');
  v_e := pg_temp.erro(format('SELECT public.bmg_limpeza_feita(%L)', v_tar));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('L1 limpeza da República: atraso ≥ 2, feitas hoje ≥ 1; «feita» 2× → BMG063',
    (r1 #>> '{resumo,atraso}')::int >= 2 AND (r1 #>> '{resumo,feitas_hoje}')::int >= 1 AND v_e = 'BMG063'
    AND (r2 ->> 'proxima_em')::date = v_hoje + 7, (r1 -> 'resumo')::text || ' ' || v_e);
  r2 := public.bmg_anular_limpeza((r2 ->> 'registo_id')::uuid, 'engano');
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('L2 anular repõe a última vez anterior',
    (r2 ->> 'ultima_em')::date = v_hoje - 3, r2::text);
  r1 := public.bmg_ler_consumiveis(v_rep);
  v_e := pg_temp.erro(format('SELECT public.bmg_pedir_reposicao(%L, %L)', v_arr, v_bc1));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('L3 consumíveis: 2 abaixo do mínimo, 1 pedido aberto; pedir outra vez → BMG065',
    (r1 ->> 'n_abaixo')::int = 2 AND v_e = 'BMG065', (r1 ->> 'n_abaixo') || ' ' || v_e);
  r2 := public.bmg_registar_consumo(v_arr, v_bc2, 1, 'POS');
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('L4 consumo baixa o stock pelo Inventário (CS-…, saldo 2 = mínimo → abaixo)',
    (r2 ->> 'documento') LIKE 'CS-%' AND (r2 ->> 'saldo_apos')::numeric = 2 AND (r2 ->> 'abaixo_minimo')::boolean, r2::text);
  PERFORM pg_temp.quem(NULL);

  -- ------------------------------------------------------------ Mudelar intacta
  PERFORM pg_temp.quem(k_mud);
  SELECT (SELECT count(*) FROM public.bmg_limpeza_tarefas) + (SELECT count(*) FROM public.bmg_concierge_livro) + (SELECT count(*) FROM public.bmg_fm_backlog)
       + (SELECT count(*) FROM public.bmg_equipa_atribuicoes) + (SELECT count(*) FROM public.bmg_reposicoes) + (SELECT count(*) FROM public.bmg_certificacoes)
    INTO v_n;
  v_e := pg_temp.erro('SELECT public.bmg_ler_agenda(NULL, NULL)');
  v_e2 := pg_temp.erro(format('SELECT public.bmg_ler_concierge(%L)', v_rep));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('X1 Mudelar: 0 linhas F4 por RLS; agenda → BMG002; edifício → BMG004',
    v_n = 0 AND v_e = 'BMG002' AND v_e2 = 'BMG004', v_n || '/' || v_e || '/' || v_e2);
  PERFORM pg_temp.quem(NULL);

  -- ------------------------------------------------------------ administrador: turno sobreposto, desligar empresa, retenção
  PERFORM pg_temp.quem(v_admin);
  v_e := pg_temp.erro(format('SELECT public.bmg_guardar_turno(%L::jsonb)', jsonb_build_object('edificio_id', v_tor, 'dia_semana', 1,
                         'hora_inicio', '10:00', 'hora_fim', '12:00', 'pessoa_id', v_joaquim)));
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('A1 turno sobreposto da mesma pessoa → BMG064', v_e = 'BMG064', v_e);
  PERFORM public.bmg_desligar_empresa(v_roma, v_bmclean);
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('A2 desligar BMClean da Roma: ligação fica com «até», afetações terminam',
    (SELECT ate IS NOT NULL FROM public.bmg_edificio_orgs WHERE edificio_id = v_roma AND organization_id = v_bmclean)
    AND NOT EXISTS (SELECT 1 FROM public.bmg_equipa_atribuicoes WHERE edificio_id = v_roma AND organization_id = v_bmclean AND ate IS NULL), NULL);
  PERFORM pg_temp.quem(NULL);
  INSERT INTO public.bmg_concierge_visitas (organization_id, edificio_id, visitante_nome, data, demo)
  VALUES (v_conc, v_rep, 'Visita antiga POS', v_hoje - 400, true);
  r1 := public.bmg_rgpd_limpar_portaria();
  INSERT INTO t_pos (teste, ok, detalhe) VALUES ('A3 retenção (12 meses) apaga a visita antiga e mantém as recentes',
    NOT EXISTS (SELECT 1 FROM public.bmg_concierge_visitas WHERE visitante_nome = 'Visita antiga POS')
    AND EXISTS (SELECT 1 FROM public.bmg_concierge_visitas WHERE edificio_id = v_rep), r1::text);
END;
$pos$;

SELECT jsonb_build_object(
  'versoes', (SELECT jsonb_agg(version || ' ' || name ORDER BY version) FROM supabase_migrations.schema_migrations WHERE version LIKE '20270164%'),
  'testes_falhados', (SELECT count(*) FROM t_pos WHERE NOT ok OR ok IS NULL),
  'testes', (SELECT jsonb_agg(jsonb_build_object('t', teste, 'ok', ok, 'd', detalhe) ORDER BY ord) FROM t_pos)) AS pos_f4;

ROLLBACK;
