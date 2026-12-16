-- ==============================================================================
-- DEMO-f3.sql — dados de DEMONSTRAÇÃO da Fase 3 BMG (contratos e faturação) nos edifícios de demonstração da Fase 1
-- ==============================================================================
-- Base: só RH (uetjghdkwbywbftedtth), via vault/auditoria-permissoes/rhq.ps1. NUNCA a principal.
-- Depende de 20270162000000…030000 e de DADOS-demo-fase1.sql (5 edifícios demo = true).
-- Tudo é escrito pelas PRÓPRIAS RPC (testa-as): bmg_guardar_contrato, bmg_atualizar_contrato, bmg_denunciar_contrato,
-- bmg_terminar_contrato, bmg_gerar_avencas, bmg_registar_fatura, bmg_registar_cobranca. Corre como o administrador de sistema
-- mais antigo com associação ativa na BMGest (o mesmo autor de DADOS-demo-fase1.sql), personificado com request.jwt.claims +
-- SET LOCAL ROLE authenticated. Nenhuma associação, papel ou permissão é criada.
-- Todas as linhas ficam com demo = true (herdado do edifício). Notas «[DEMO]» e números de fatura «FT DEMO-…».
-- Remoção: APAGAR-demo-fase1.sql (secção F3, apaga primeiro estes dados) ou só a F3 com APAGAR-demo-f3.sql.
--
-- O que cria (datas pensadas para «hoje» = 16/12/2026):
--  13 contratos  BMGest 3 (S1 FM) · BMConcierge 2 (S4 Concierge) · BM24 4 (S2) · BMClean 4 (S3)
--      (16/12: a BMConcierge é empresa, 20270162500000/510000; antes os 2 S4 eram da BMGest. Demonstração que já existia:
--       MOVER-demo-bmconcierge.sql. Antes dos contratos, a BMConcierge é ligada (bmg_ligar_empresa, papel 'concierge') aos
--       edifícios com portaria, caso DADOS-demo-fase1.sql seja anterior a 16/12.)
--      ativos 10 (4 a renovar nos próximos 60 dias), 1 denunciado (Castilho S2), 1 terminado (São Bento S1), 1 proposta (Roma S4)
--      1 sem renovação automática (Castilho S3), 1 trimestral (Torre S2)
--  1 atualização anual  Torre Oriente S1: IPC INE +2,40 % a 01/03/2026 (2400,00 → 2457,60)
--  33 avenças  outubro 12, novembro 11, dezembro 10 (geradas por bmg_gerar_avencas, empresa ativa BMGest)
--  8 faturas registadas (total com IVA 23 %)  BMGest 4 · BM24 2 · BMClean 2
--      pagas 5; parcial 1 (FT DEMO-BMG/2026/162); em atraso 1 (FT DEMO-CL/2026/091); por vencer 1 (FT DEMO-24/2026/203, mista)
--  6 cobranças · 1 extra de ocorrência faturado (OC-2026-0003 da BM24, República 50, 1450 €, em FT DEMO-24/2026/203)
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $demo$
DECLARE
  v_bmgest uuid; v_bm24 uuid; v_bmclean uuid; v_conc uuid;
  v_rep uuid; v_cas uuid; v_tor uuid; v_sb uuid; v_roma uuid;
  v_actor uuid;
  v_oc uuid;
  k jsonb := '{}'::jsonb;     -- chave → id do contrato
  f jsonb := '{}'::jsonb;     -- chave → id da fatura
  v_id uuid;
  j jsonb;

  -- avença de um contrato num mês
  av CONSTANT text := 'SELECT id FROM public.bmg_avencas WHERE contrato_id = $1 AND mes = $2';
  v_a1 uuid; v_a2 uuid;
BEGIN
  -- ---------------------------------------------------------------- guardas
  IF to_regclass('public.bmg_contratos') IS NULL OR to_regclass('public.bmg_faturas') IS NULL THEN
    RAISE EXCEPTION 'D1: faltam as migrações da Fase 3 (20270162000000…).';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_contratos WHERE demo) OR EXISTS (SELECT 1 FROM public.bmg_faturas WHERE demo) THEN
    RAISE EXCEPTION 'D2: já há contratos/faturas de demonstração (correr APAGAR-demo-f3.sql antes de repetir).';
  END IF;
  SELECT id INTO STRICT v_bmgest  FROM public.anew_organizations WHERE name ILIKE 'BMGest,%'  AND deleted_at IS NULL;
  SELECT id INTO STRICT v_bm24    FROM public.anew_organizations WHERE name ILIKE 'BM24,%'    AND deleted_at IS NULL;
  SELECT id INTO STRICT v_bmclean FROM public.anew_organizations WHERE name ILIKE 'BMClean,%' AND deleted_at IS NULL;
  SELECT organization_id INTO STRICT v_conc FROM public.org_perfil WHERE tipo_negocio = 'concierge';
  SELECT id INTO STRICT v_rep  FROM public.bmg_edificios WHERE demo AND nome = 'Edifício República 50'     AND organization_id = v_bmgest;
  SELECT id INTO STRICT v_cas  FROM public.bmg_edificios WHERE demo AND nome = 'Edifício Castilho 39'      AND organization_id = v_bmgest;
  SELECT id INTO STRICT v_tor  FROM public.bmg_edificios WHERE demo AND nome = 'Torre Oriente D. João II'  AND organization_id = v_bmgest;
  SELECT id INTO STRICT v_sb   FROM public.bmg_edificios WHERE demo AND nome = 'Edifício São Bento 300'    AND organization_id = v_bmgest;
  SELECT id INTO STRICT v_roma FROM public.bmg_edificios WHERE demo AND nome = 'Edifício Roma 80'          AND organization_id = v_bmgest;
  SELECT id INTO STRICT v_oc FROM public.bmg_ocorrencias
   WHERE demo AND numero = 'OC-2026-0003' AND organization_id = v_bm24 AND edificio_id = v_rep AND fora_contrato AND orcamento_extra > 0;
  SELECT u.auth_user_id INTO STRICT v_actor FROM public.anew_users u JOIN public.anew_memberships m ON m.user_id = u.id
    JOIN public.anew_roles r ON r.id = m.role_id
   WHERE m.organization_id = v_bmgest AND m.status = 'active' AND r.code = 'system_admin' AND u.deleted_at IS NULL
   ORDER BY u.created_at, u.id LIMIT 1;
  IF NOT public.is_system_admin_user(v_actor) THEN RAISE EXCEPTION 'D3: o autor escolhido não é administrador de sistema.'; END IF;

  -- ---------------------------------------------------------------- personificar (as RPC verificam a permissão na BMGest)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_actor, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- ---------------------------------------------------------------- 0. BMConcierge ligada aos edifícios com portaria (idempotente)
  PERFORM public.bmg_ligar_empresa(e.id, v_conc, 'concierge')
     FROM public.bmg_edificios e WHERE e.demo AND e.concierge AND e.organization_id = v_bmgest AND e.deleted_at IS NULL;

  -- ---------------------------------------------------------------- 1. contratos
  -- BMGest
  k := k || jsonb_build_object('rep_s1', public.bmg_guardar_contrato(jsonb_build_object(
         'edificio_id', v_rep, 'organization_id', v_bmgest, 'servico_codigo', 'S1', 'valor_mensal_inicial', 1850,
         'inicio', '2026-01-01', 'estado', 'ativo', 'sla_urgente_h', 4, 'sla_normal_h', 48,
         'atualizacao_indice', 'ipc_ine', 'atualizacao_pct_prevista', 2.3,
         'notas', '[DEMO] Gestão técnica do edifício; renova a 01/01/2027.')));
  k := k || jsonb_build_object('tor_s1', public.bmg_guardar_contrato(jsonb_build_object(
         'edificio_id', v_tor, 'organization_id', v_bmgest, 'servico_codigo', 'S1', 'valor_mensal_inicial', 2400,
         'inicio', '2025-03-01', 'renovacao', '2027-03-01', 'estado', 'ativo', 'sla_urgente_h', 2, 'sla_normal_h', 24,
         'atualizacao_indice', 'ipc_ine', 'atualizacao_pct_prevista', 2.4,
         'notas', '[DEMO] Contrato de 2025, já renovado uma vez; atualizado pelo IPC em março de 2026.')));
  -- BMConcierge
  k := k || jsonb_build_object('tor_s4', public.bmg_guardar_contrato(jsonb_build_object(
         'edificio_id', v_tor, 'organization_id', v_conc, 'servico_codigo', 'S4', 'valor_mensal_inicial', 3200,
         'inicio', '2026-06-01', 'estado', 'ativo', 'atualizacao_indice', 'cct',
         'notas', '[DEMO] Receção 24 h (concierge).')));
  k := k || jsonb_build_object('roma_s4', public.bmg_guardar_contrato(jsonb_build_object(
         'edificio_id', v_roma, 'organization_id', v_conc, 'servico_codigo', 'S4', 'valor_mensal_inicial', 2100,
         'inicio', '2027-01-01', 'estado', 'proposta', 'atualizacao_indice', 'cct',
         'notas', '[DEMO] Proposta de concierge enviada à administração; à espera de assinatura.')));
  k := k || jsonb_build_object('sb_s1', public.bmg_guardar_contrato(jsonb_build_object(
         'edificio_id', v_sb, 'organization_id', v_bmgest, 'servico_codigo', 'S1', 'valor_mensal_inicial', 1150,
         'inicio', '2025-06-01', 'renovacao', '2027-06-01', 'estado', 'ativo', 'sla_urgente_h', 6, 'sla_normal_h', 72,
         'notas', '[DEMO] Revogado por acordo no fim de novembro.')));
  -- BM24
  k := k || jsonb_build_object('rep_s2', public.bmg_guardar_contrato(jsonb_build_object(
         'edificio_id', v_rep, 'organization_id', v_bm24, 'servico_codigo', 'S2', 'valor_mensal_inicial', 950,
         'inicio', '2026-02-01', 'estado', 'ativo', 'sla_urgente_h', 4, 'sla_normal_h', 48, 'consumiveis_modo', 'extra',
         'notas', '[DEMO] Manutenção preventiva e corretiva; consumíveis à parte.')));
  k := k || jsonb_build_object('tor_s2', public.bmg_guardar_contrato(jsonb_build_object(
         'edificio_id', v_tor, 'organization_id', v_bm24, 'servico_codigo', 'S2', 'valor_mensal_inicial', 1200,
         'periodicidade', 'trimestral', 'inicio', '2026-01-01', 'estado', 'ativo', 'sla_urgente_h', 2, 'sla_normal_h', 24,
         'notas', '[DEMO] Faturação trimestral (janeiro, abril, julho, outubro).')));
  k := k || jsonb_build_object('cas_s2', public.bmg_guardar_contrato(jsonb_build_object(
         'edificio_id', v_cas, 'organization_id', v_bm24, 'servico_codigo', 'S2', 'valor_mensal_inicial', 1050,
         'inicio', '2025-03-01', 'renovacao', '2027-03-01', 'estado', 'ativo', 'sla_urgente_h', 4, 'sla_normal_h', 48,
         'notas', '[DEMO] O hotel denunciou dentro do prazo.')));
  k := k || jsonb_build_object('sb_s2', public.bmg_guardar_contrato(jsonb_build_object(
         'edificio_id', v_sb, 'organization_id', v_bm24, 'servico_codigo', 'S2', 'valor_mensal_inicial', 680,
         'inicio', '2026-09-01', 'estado', 'ativo', 'sla_urgente_h', 8, 'sla_normal_h', 72,
         'notas', '[DEMO] Inclui o elevador do saguão.')));
  -- BMClean
  k := k || jsonb_build_object('rep_s3', public.bmg_guardar_contrato(jsonb_build_object(
         'edificio_id', v_rep, 'organization_id', v_bmclean, 'servico_codigo', 'S3', 'valor_mensal_inicial', 1300,
         'inicio', '2026-01-01', 'estado', 'ativo', 'atualizacao_indice', 'cct',
         'notas', '[DEMO] Limpeza diária das zonas comuns.')));
  k := k || jsonb_build_object('roma_s3', public.bmg_guardar_contrato(jsonb_build_object(
         'edificio_id', v_roma, 'organization_id', v_bmclean, 'servico_codigo', 'S3', 'valor_mensal_inicial', 890,
         'inicio', '2026-04-01', 'estado', 'ativo', 'atualizacao_indice', 'smn',
         'notas', '[DEMO] Limpeza da residência sénior.')));
  k := k || jsonb_build_object('tor_s3', public.bmg_guardar_contrato(jsonb_build_object(
         'edificio_id', v_tor, 'organization_id', v_bmclean, 'servico_codigo', 'S3', 'valor_mensal_inicial', 3400,
         'inicio', '2026-10-01', 'estado', 'ativo', 'atualizacao_indice', 'cct',
         'notas', '[DEMO] Começou a 01/10/2026.')));
  k := k || jsonb_build_object('cas_s3', public.bmg_guardar_contrato(jsonb_build_object(
         'edificio_id', v_cas, 'organization_id', v_bmclean, 'servico_codigo', 'S3', 'valor_mensal_inicial', 760,
         'inicio', '2026-03-01', 'estado', 'ativo', 'renovacao_automatica', false, 'atualizacao_indice', 'cct',
         'notas', '[DEMO] Sem renovação automática: termina a 28/02/2027 se não for renovado à mão.')));

  -- ---------------------------------------------------------------- 2. ações sobre contratos
  j := public.bmg_atualizar_contrato((k ->> 'tor_s1')::uuid, 'ipc_ine', 2.40, DATE '2026-03-01', DATE '2026-01-15',
                                     '[DEMO] Carta registada 2026/014', '[DEMO] Atualização anual pelo IPC INE');
  IF (j ->> 'valor_novo')::numeric <> 2457.60 THEN RAISE EXCEPTION 'D4: atualização deu %', j; END IF;
  j := public.bmg_denunciar_contrato((k ->> 'cas_s2')::uuid, DATE '2026-12-10', 'cliente', '[DEMO] O hotel vai internalizar a manutenção.');
  IF NOT (j ->> 'dentro_do_prazo')::boolean OR (j ->> 'fim_em')::date <> DATE '2027-02-28' THEN RAISE EXCEPTION 'D5: denúncia deu %', j; END IF;
  PERFORM public.bmg_terminar_contrato((k ->> 'sb_s1')::uuid, DATE '2026-11-30', '[DEMO] Revogação por acordo com o condomínio');

  -- ---------------------------------------------------------------- 3. avenças de outubro, novembro e dezembro (empresa ativa BMGest)
  j := public.bmg_gerar_avencas(v_bmgest, DATE '2026-10-01');
  IF (j ->> 'criadas')::integer <> 12 THEN RAISE EXCEPTION 'D6: outubro gerou %', j; END IF;
  j := public.bmg_gerar_avencas(v_bmgest, DATE '2026-11-01');
  IF (j ->> 'criadas')::integer <> 11 THEN RAISE EXCEPTION 'D6: novembro gerou %', j; END IF;
  j := public.bmg_gerar_avencas(v_bmgest, DATE '2026-12-01');
  IF (j ->> 'criadas')::integer <> 10 THEN RAISE EXCEPTION 'D6: dezembro gerou %', j; END IF;
  j := public.bmg_gerar_avencas(v_bmgest, DATE '2026-12-01');   -- idempotente
  IF (j ->> 'criadas')::integer <> 0 THEN RAISE EXCEPTION 'D6: a 2.ª geração de dezembro criou %', j; END IF;

  -- ---------------------------------------------------------------- 4. faturas registadas (n.º do software certificado; total com IVA)
  -- BMGest · República 50 · S1 outubro, novembro (pagas) e dezembro (parcial)
  EXECUTE av INTO STRICT v_a1 USING (k ->> 'rep_s1')::uuid, DATE '2026-10-01';
  f := f || jsonb_build_object('bmg_rep_out', public.bmg_registar_fatura(jsonb_build_object(
         'edificio_id', v_rep, 'organization_id', v_bmgest, 'numero', 'FT DEMO-BMG/2026/101', 'data_emissao', '2026-10-08',
         'valor_total', 2275.50, 'avencas', jsonb_build_array(v_a1), 'notas', '[DEMO] Avença FM de outubro')));
  EXECUTE av INTO STRICT v_a1 USING (k ->> 'rep_s1')::uuid, DATE '2026-11-01';
  f := f || jsonb_build_object('bmg_rep_nov', public.bmg_registar_fatura(jsonb_build_object(
         'edificio_id', v_rep, 'organization_id', v_bmgest, 'numero', 'FT DEMO-BMG/2026/134', 'data_emissao', '2026-11-10',
         'valor_total', 2275.50, 'avencas', jsonb_build_array(v_a1), 'notas', '[DEMO] Avença FM de novembro')));
  EXECUTE av INTO STRICT v_a1 USING (k ->> 'rep_s1')::uuid, DATE '2026-12-01';
  f := f || jsonb_build_object('bmg_rep_dez', public.bmg_registar_fatura(jsonb_build_object(
         'edificio_id', v_rep, 'organization_id', v_bmgest, 'numero', 'FT DEMO-BMG/2026/162', 'data_emissao', '2026-12-10',
         'valor_total', 2275.50, 'avencas', jsonb_build_array(v_a1), 'notas', '[DEMO] Avença FM de dezembro')));
  -- BMGest · Torre Oriente · S1 outubro + novembro numa só fatura (valor atualizado 2457,60) — paga
  EXECUTE av INTO STRICT v_a1 USING (k ->> 'tor_s1')::uuid, DATE '2026-10-01';
  EXECUTE av INTO STRICT v_a2 USING (k ->> 'tor_s1')::uuid, DATE '2026-11-01';
  f := f || jsonb_build_object('bmg_tor_out_nov', public.bmg_registar_fatura(jsonb_build_object(
         'edificio_id', v_tor, 'organization_id', v_bmgest, 'numero', 'FT DEMO-BMG/2026/118', 'data_emissao', '2026-11-03',
         'valor_total', 6045.70, 'avencas', jsonb_build_array(v_a1, v_a2), 'notas', '[DEMO] Avenças FM de outubro e novembro')));
  -- BMClean · República 50 · S3 outubro (paga) e novembro (em atraso)
  EXECUTE av INTO STRICT v_a1 USING (k ->> 'rep_s3')::uuid, DATE '2026-10-01';
  f := f || jsonb_build_object('cl_rep_out', public.bmg_registar_fatura(jsonb_build_object(
         'edificio_id', v_rep, 'organization_id', v_bmclean, 'numero', 'FT DEMO-CL/2026/077', 'data_emissao', '2026-10-09',
         'valor_total', 1599.00, 'avencas', jsonb_build_array(v_a1), 'notas', '[DEMO] Limpeza de outubro')));
  EXECUTE av INTO STRICT v_a1 USING (k ->> 'rep_s3')::uuid, DATE '2026-11-01';
  f := f || jsonb_build_object('cl_rep_nov', public.bmg_registar_fatura(jsonb_build_object(
         'edificio_id', v_rep, 'organization_id', v_bmclean, 'numero', 'FT DEMO-CL/2026/091', 'data_emissao', '2026-11-10',
         'valor_total', 1599.00, 'avencas', jsonb_build_array(v_a1), 'notas', '[DEMO] Limpeza de novembro (por cobrar)')));
  -- BM24 · Torre Oriente · S2 trimestral (outubro a dezembro) — paga
  EXECUTE av INTO STRICT v_a1 USING (k ->> 'tor_s2')::uuid, DATE '2026-10-01';
  f := f || jsonb_build_object('m24_tor_out', public.bmg_registar_fatura(jsonb_build_object(
         'edificio_id', v_tor, 'organization_id', v_bm24, 'numero', 'FT DEMO-24/2026/180', 'data_emissao', '2026-10-12',
         'valor_total', 4428.00, 'avencas', jsonb_build_array(v_a1), 'notas', '[DEMO] Manutenção do 4.º trimestre')));
  -- BM24 · República 50 · S2 dezembro + extra da OC-2026-0003 (fatura mista) — por vencer
  EXECUTE av INTO STRICT v_a1 USING (k ->> 'rep_s2')::uuid, DATE '2026-12-01';
  f := f || jsonb_build_object('m24_rep_dez', public.bmg_registar_fatura(jsonb_build_object(
         'edificio_id', v_rep, 'organization_id', v_bm24, 'numero', 'FT DEMO-24/2026/203', 'data_emissao', '2026-12-15',
         'valor_total', 2952.00, 'avencas', jsonb_build_array(v_a1), 'ocorrencias', jsonb_build_array(v_oc),
         'notas', '[DEMO] Avença de dezembro + extra fora de contrato')));

  -- ---------------------------------------------------------------- 5. cobranças
  PERFORM public.bmg_registar_cobranca(jsonb_build_object('fatura_id', f ->> 'bmg_rep_out', 'data', '2026-10-19', 'valor', 2275.50,
            'meio', 'transferencia', 'referencia', 'DEMO-TRF-1019', 'notas', '[DEMO]'));
  PERFORM public.bmg_registar_cobranca(jsonb_build_object('fatura_id', f ->> 'bmg_rep_nov', 'data', '2026-11-18', 'valor', 2275.50,
            'meio', 'transferencia', 'referencia', 'DEMO-TRF-1118', 'notas', '[DEMO]'));
  PERFORM public.bmg_registar_cobranca(jsonb_build_object('fatura_id', f ->> 'bmg_rep_dez', 'data', '2026-12-15', 'valor', 1000.00,
            'meio', 'transferencia', 'referencia', 'DEMO-TRF-1215', 'notas', '[DEMO] Pagamento parcial; o resto fica para janeiro.'));
  PERFORM public.bmg_registar_cobranca(jsonb_build_object('fatura_id', f ->> 'bmg_tor_out_nov', 'data', '2026-11-20', 'valor', 6045.70,
            'meio', 'debito_direto', 'referencia', 'DEMO-DD-1120', 'notas', '[DEMO]'));
  PERFORM public.bmg_registar_cobranca(jsonb_build_object('fatura_id', f ->> 'cl_rep_out', 'data', '2026-10-20', 'valor', 1599.00,
            'meio', 'multibanco', 'referencia', 'DEMO-MB-1020', 'notas', '[DEMO]'));
  PERFORM public.bmg_registar_cobranca(jsonb_build_object('fatura_id', f ->> 'm24_tor_out', 'data', '2026-10-30', 'valor', 4428.00,
            'meio', 'transferencia', 'referencia', 'DEMO-TRF-1030', 'notas', '[DEMO]'));

  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '', true);
END;
$demo$;

-- resumo por empresa (uma linha; é o que a rhq.ps1 devolve)
SELECT jsonb_object_agg(x.empresa, x.r ORDER BY x.empresa) AS demo_f3
  FROM (SELECT public.bmg_nome_curto(o.id) AS empresa, jsonb_build_object(
          'contratos', (SELECT jsonb_object_agg(estado, n) FROM (SELECT estado, count(*) n FROM public.bmg_contratos WHERE demo AND organization_id = o.id GROUP BY estado) s),
          'em_renovacao_60d', (SELECT count(*) FROM public.bmg_contratos WHERE demo AND organization_id = o.id
                                AND public.bmg_contrato_estado_vista(estado, renovacao) = 'em_renovacao'),
          'atualizacoes', (SELECT count(*) FROM public.bmg_contrato_atualizacoes WHERE demo AND organization_id = o.id),
          'avencas', (SELECT jsonb_object_agg(to_char(mes, 'YYYY-MM'), n) FROM (SELECT mes, count(*) n FROM public.bmg_avencas WHERE demo AND organization_id = o.id GROUP BY mes) s),
          'avencas_faturadas', (SELECT count(*) FROM public.bmg_avencas WHERE demo AND organization_id = o.id AND estado = 'faturada'),
          'faturas', (SELECT jsonb_object_agg(cob, n) FROM (SELECT public.bmg_fatura_estado_cobranca(t.estado, t.valor_total, public.bmg_fatura_cobrado(t.id), t.data_vencimento) cob, count(*) n
                                                            FROM public.bmg_faturas t WHERE t.demo AND t.organization_id = o.id GROUP BY 1) s),
          'cobrancas', (SELECT count(*) FROM public.bmg_cobrancas WHERE demo AND organization_id = o.id),
          'extras_faturados', (SELECT count(*) FROM public.bmg_fatura_extras WHERE demo AND organization_id = o.id AND estado = 'faturado')) AS r
          FROM public.anew_organizations o
         WHERE o.id IN (SELECT organization_id FROM public.org_perfil WHERE tipo_negocio IN ('gestao_fm', 'manutencao', 'limpeza', 'concierge'))) x;

COMMIT;
