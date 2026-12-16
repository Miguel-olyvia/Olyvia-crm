-- ==============================================================================
-- DEMO-f5.sql — dados de DEMONSTRAÇÃO da Fase 5 BMG (portal do cliente, relatório mensal, fotografias 360°)
-- ==============================================================================
-- Base: só RH (uetjghdkwbywbftedtth), via vault/auditoria-permissoes/rhq.ps1. NUNCA a principal.
-- Depende de 20270165000000…020000 e das demonstrações da F1 (edifícios demo) e da F4 (gestora Helena Matos [DEMO]).
--
-- Escrito pelas PRÓPRIAS RPC (testa-as), como o administrador de sistema mais antigo com associação ativa na BMGest
-- (o autor das outras demonstrações), personificado com request.jwt.claims + SET LOCAL ROLE authenticated. Exceções, escritas
-- diretamente e anotadas em bmg_demo_registos (para APAGAR-demo-f5.sql):
--   · a «conta» dos dois clientes ativos é um uuid FICTÍCIO (não existe em auth.users: ninguém entra com ela). Serve só para
--     as RPC do portal correrem como cliente. Para testar o login a sério: convidar um acesso pela Edge Function bmg-portal
--     (substitui a conta fictícia, porque essa conta não existe);
--   · o código SMS «verificado» da aprovação da estimativa (sms_otp_codes, código 000000) — na app real é a Edge Function
--     bmg-portal que o cria e verifica.
--
-- O que fica:
--  · Portal: 3 acessos [DEMO] — República 50 (ativo, aprova estimativas), São Bento 300 (ativo, aprova) e Torre Oriente
--    (convidado, ainda sem conta, não aprova).
--  · Pedidos pela conta da República: uma avaria (deu ocorrência OC-…, origem portal, por atribuir) e um pedido pendente.
--  · São Bento: uma corretiva [DEMO] da BM24 com estimativa enviada e APROVADA pelo cliente no portal (com código SMS).
--  · Relatórios: República 50 — outubro de 2026 ENVIADO e novembro de 2026 em RASCUNHO; Torre Oriente — outubro ENVIADO.
--  · 360°: paragens base na República, Torre Oriente e Castilho (sem fotografias) e um marcador «[DEMO] … (por carregar)».
-- Remoção: APAGAR-demo-f5.sql (correr ANTES de APAGAR-demo-f4/f3/f2/fase1).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION pg_temp.quem(p_uid uuid) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE 'RESET ROLE';
  IF p_uid IS NULL THEN PERFORM set_config('request.jwt.claims', '', true); RETURN; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
END;
$f$;

DO $demo$
DECLARE
  v_bmgest uuid; v_bm24 uuid;
  v_rep uuid; v_tor uuid; v_sb uuid; v_cas uuid;
  v_actor uuid;
  v_u_rep uuid; v_u_sb uuid; v_u_tor uuid;
  v_conta_rep uuid := gen_random_uuid(); v_conta_sb uuid := gen_random_uuid();
  v_esp uuid; v_oc uuid; v_est uuid; v_otp uuid; v_rel uuid;
  r jsonb;
BEGIN
  -- ---------------------------------------------------------------- guardas
  IF to_regclass('public.bmg_fotos') IS NULL OR to_regclass('public.bmg_portal_utilizadores') IS NULL THEN
    RAISE EXCEPTION 'D1: faltam as migrações da Fase 5.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_portal_utilizadores WHERE demo) OR EXISTS (SELECT 1 FROM public.bmg_relatorios WHERE demo)
     OR EXISTS (SELECT 1 FROM public.bmg_paragens WHERE demo) OR EXISTS (SELECT 1 FROM public.bmg_demo_registos WHERE tabela LIKE '%\_fase\_cinco') THEN
    RAISE EXCEPTION 'D2: já há demonstração da Fase 5 (correr APAGAR-demo-f5.sql antes de repetir).';
  END IF;
  SELECT organization_id INTO STRICT v_bmgest FROM public.org_perfil WHERE tipo_negocio = 'gestao_fm';
  SELECT organization_id INTO STRICT v_bm24   FROM public.org_perfil WHERE tipo_negocio = 'manutencao';
  SELECT id INTO STRICT v_rep FROM public.bmg_edificios WHERE demo AND nome = 'Edifício República 50'    AND organization_id = v_bmgest;
  SELECT id INTO STRICT v_tor FROM public.bmg_edificios WHERE demo AND nome = 'Torre Oriente D. João II' AND organization_id = v_bmgest;
  SELECT id INTO STRICT v_sb  FROM public.bmg_edificios WHERE demo AND nome = 'Edifício São Bento 300'   AND organization_id = v_bmgest;
  SELECT id INTO STRICT v_cas FROM public.bmg_edificios WHERE demo AND nome = 'Edifício Castilho 39'     AND organization_id = v_bmgest;
  SELECT u.auth_user_id INTO STRICT v_actor FROM public.anew_users u JOIN public.anew_memberships m ON m.user_id = u.id
    JOIN public.anew_roles rr ON rr.id = m.role_id
   WHERE m.organization_id = v_bmgest AND m.status = 'active' AND rr.code = 'system_admin' AND u.deleted_at IS NULL
   ORDER BY u.created_at, u.id LIMIT 1;
  IF NOT public.is_system_admin_user(v_actor) THEN RAISE EXCEPTION 'D3: o autor escolhido não é administrador de sistema.'; END IF;
  IF EXISTS (SELECT 1 FROM auth.users WHERE id IN (v_conta_rep, v_conta_sb)) THEN RAISE EXCEPTION 'D4: uuid fictício já existe.'; END IF;

  -- ---------------------------------------------------------------- 1. acessos ao portal (RPC da gestão)
  PERFORM pg_temp.quem(v_actor);
  v_u_rep := public.bmg_guardar_portal_utilizador(jsonb_build_object('organization_id', v_bmgest,
    'nome', 'Helena Marques [DEMO]', 'email', 'demo.portal.republica50@exemplo.invalid', 'telefone', '+351 910 000 301',
    'entidade', 'Administração do Condomínio República 50', 'cargo', 'Administradora', 'pode_aprovar', true,
    'edificios', jsonb_build_array(v_rep)));
  v_u_sb := public.bmg_guardar_portal_utilizador(jsonb_build_object('organization_id', v_bmgest,
    'nome', 'Fernando Rego [DEMO]', 'email', 'demo.portal.saobento300@exemplo.invalid', 'telefone', '+351 910 000 302',
    'entidade', 'Condomínio São Bento 300', 'cargo', 'Administrador', 'pode_aprovar', true,
    'edificios', jsonb_build_array(v_sb)));
  v_u_tor := public.bmg_guardar_portal_utilizador(jsonb_build_object('organization_id', v_bmgest,
    'nome', 'Patrícia Gomes [DEMO]', 'email', 'demo.portal.torreoriente@exemplo.invalid',
    'entidade', 'Condomínio Torre Oriente', 'cargo', 'Gestora do condomínio', 'pode_aprovar', false,
    'edificios', jsonb_build_array(v_tor)));
  PERFORM public.bmg_portal_preparar_convite(v_u_tor);       -- fica «convidado» (sem conta)
  PERFORM pg_temp.quem(NULL);

  -- contas FICTÍCIAS (não existem em auth.users) para as RPC do cliente correrem; anotadas
  UPDATE public.bmg_portal_utilizadores SET auth_user_id = v_conta_rep, estado = 'ativo', convidado_em = now() - interval '20 days',
         conta_ligada_em = now() - interval '19 days', privacidade_em = now() - interval '19 days' WHERE id = v_u_rep;
  UPDATE public.bmg_portal_utilizadores SET auth_user_id = v_conta_sb, estado = 'ativo', convidado_em = now() - interval '12 days',
         conta_ligada_em = now() - interval '11 days', privacidade_em = now() - interval '11 days' WHERE id = v_u_sb;
  INSERT INTO public.bmg_demo_registos (tabela, registo_id) VALUES ('conta_portal_fase_cinco', v_conta_rep), ('conta_portal_fase_cinco', v_conta_sb);

  -- ---------------------------------------------------------------- 2. pedidos pelo portal (conta da República)
  PERFORM pg_temp.quem(v_conta_rep);
  r := public.bmg_portal_eu();
  IF NOT (r ->> 'acesso')::boolean THEN RAISE EXCEPTION 'D5: a conta da República não tem acesso ao portal.'; END IF;
  SELECT s.id INTO v_esp FROM public.bmg_espacos s WHERE s.edificio_id = v_rep AND s.nome = 'Piso 3';
  r := public.bmg_portal_pedir(v_rep, jsonb_build_object('tipo', 'avaria', 'titulo', '[DEMO] Luz do patamar do 3.º andar fundida',
         'descricao', 'A luz do patamar não acende desde ontem à noite. Pedido feito pelo portal.', 'espaco_id', v_esp,
         'urgente', false));
  v_oc := (r ->> 'ocorrencia_id')::uuid;
  r := public.bmg_portal_pedir(v_rep, jsonb_build_object('tipo', 'pedido',
         'titulo', '[DEMO] Pedido de cópia do plano de manutenção de 2027',
         'descricao', 'Para apresentar na assembleia de condóminos de janeiro.'));
  IF r ->> 'estado' <> 'pendente' THEN RAISE EXCEPTION 'D6: o pedido devia ficar pendente.'; END IF;
  PERFORM pg_temp.quem(NULL);
  INSERT INTO public.bmg_demo_registos (tabela, registo_id) VALUES ('bmg_ocorrencias_fase_cinco', v_oc);

  -- ---------------------------------------------------------------- 3. corretiva com estimativa enviada (São Bento, BM24)
  PERFORM pg_temp.quem(v_actor);
  SELECT s.id INTO v_esp FROM public.bmg_espacos s WHERE s.edificio_id = v_sb AND s.tipo = 'cobertura' LIMIT 1;
  v_oc := public.bmg_criar_ocorrencia(jsonb_build_object('edificio_id', v_sb, 'organization_id', v_bm24, 'espaco_id', v_esp,
            'titulo', '[DEMO] Infiltração na caixa de escadas junto à cobertura', 'tipo', 'corretiva', 'prioridade', 'media',
            'origem', 'equipa', 'descricao', 'Mancha de humidade no teto do último piso. Proposta de impermeabilização parcial.'));
  v_est := public.bmg_guardar_estimativa(jsonb_build_object('ocorrencia_id', v_oc, 'valor', 780,
             'descricao', 'Impermeabilização parcial da platibanda (8 m²) e reparação do teto do piso 4.', 'enviar', true));
  PERFORM pg_temp.quem(NULL);
  INSERT INTO public.bmg_demo_registos (tabela, registo_id) VALUES ('bmg_ocorrencias_fase_cinco', v_oc);

  -- código SMS «verificado» (na app: Edge Function bmg-portal, ações enviar_codigo + verificar_codigo)
  INSERT INTO public.sms_otp_codes (phone_number, code, purpose, reference_id, reference_type, expires_at, verified_at, attempts,
                                    max_attempts, auth_user_id, ip_address, user_agent)
  VALUES ('+351910000302', '000000', 'bmg_estimativa_decisao', v_est, 'bmg_estimativa', now() + interval '5 minutes', now(), 1, 3,
          v_conta_sb, NULL, 'DEMO-f5')
  RETURNING id INTO v_otp;
  INSERT INTO public.bmg_demo_registos (tabela, registo_id) VALUES ('sms_otp_codes_fase_cinco', v_otp);

  PERFORM pg_temp.quem(v_conta_sb);
  r := public.bmg_portal_decidir_estimativa(v_est, true, '[DEMO] Aprovado na reunião da administração.');
  PERFORM pg_temp.quem(NULL);

  -- ---------------------------------------------------------------- 4. relatórios mensais
  PERFORM pg_temp.quem(v_actor);
  v_rel := public.bmg_guardar_relatorio(v_rep, date '2026-10-01', jsonb_build_object('satisfacao', 8.4,
             'resumo', '[DEMO] Mês tranquilo: revisões preventivas em dia e limpeza de vidros exteriores feita a 14 de outubro.'));
  PERFORM public.bmg_guardar_item_relatorio(v_rel, jsonb_build_object('tipo', 'destaque', 'texto', '[DEMO] Substituição das lâmpadas da garagem por LED', 'detalhe', 'Poupança estimada de 35 % no consumo das zonas comuns.'));
  PERFORM public.bmg_guardar_item_relatorio(v_rel, jsonb_build_object('tipo', 'decisao', 'texto', '[DEMO] Pintura da caixa de escadas', 'detalhe', 'Escolher entre as 3 propostas até 30/11.'));
  PERFORM public.bmg_enviar_relatorio(v_rep, date '2026-10-01');

  v_rel := public.bmg_guardar_relatorio(v_rep, date '2026-11-01', jsonb_build_object(
             'resumo', '[DEMO] Rascunho de novembro: falta rever os indicadores com a administração.'));
  PERFORM public.bmg_guardar_item_relatorio(v_rel, jsonb_build_object('tipo', 'risco', 'texto', '[DEMO] Infiltração na cobertura em observação', 'detalhe', 'Rever depois das chuvas.'));
  PERFORM public.bmg_guardar_item_relatorio(v_rel, jsonb_build_object('tipo', 'proximo', 'texto', '[DEMO] Inspeção ao elevador', 'detalhe', 'Marcada para a 2.ª semana de dezembro.'));

  PERFORM public.bmg_guardar_relatorio(v_tor, date '2026-10-01', jsonb_build_object('satisfacao', 7.6,
             'resumo', '[DEMO] Portaria reforçada ao fim de semana; bomba de pressurização em acompanhamento.'));
  PERFORM public.bmg_enviar_relatorio(v_tor, date '2026-10-01');

  -- ---------------------------------------------------------------- 5. fotografias 360° (estrutura, sem imagens reais)
  PERFORM public.bmg_garantir_paragens(v_rep);
  PERFORM public.bmg_garantir_paragens(v_tor);
  PERFORM public.bmg_garantir_paragens(v_cas);
  PERFORM public.bmg_registar_foto(jsonb_build_object('edificio_id', v_rep, 'tipo', 'normal', 'marcador', true,
            'legenda', '[DEMO] Fachada principal (fotografia por carregar)', 'tirada_em', '2026-12-01'));
  PERFORM pg_temp.quem(NULL);
END;
$demo$;

SELECT jsonb_build_object(
  'acessos', (SELECT jsonb_agg(nome || ' · ' || estado || CASE WHEN pode_aprovar THEN ' · aprova' ELSE '' END ORDER BY nome) FROM public.bmg_portal_utilizadores WHERE demo),
  'pedidos', (SELECT jsonb_agg(p.titulo || ' · ' || p.estado || coalesce(' → ' || o.numero, '')) FROM public.bmg_portal_pedidos p
               LEFT JOIN public.bmg_ocorrencias o ON o.id = p.ocorrencia_id WHERE p.demo),
  'estimativa_portal', (SELECT jsonb_agg(x.estado || ' · ' || x.valor || ' · ' || x.decidida_por_nome) FROM public.bmg_estimativas x
                         WHERE x.ocorrencia_id IN (SELECT registo_id FROM public.bmg_demo_registos WHERE tabela = 'bmg_ocorrencias_fase_cinco')),
  'relatorios', (SELECT jsonb_agg(e.nome || ' · ' || to_char(r.mes, 'YYYY-MM') || ' · ' || r.estado ORDER BY e.nome, r.mes)
                   FROM public.bmg_relatorios r JOIN public.bmg_edificios e ON e.id = r.edificio_id WHERE r.demo),
  'envios', (SELECT count(*) FROM public.bmg_relatorio_envios WHERE demo),
  'paragens', (SELECT count(*) FROM public.bmg_paragens WHERE demo),
  'fotos', (SELECT count(*) FROM public.bmg_fotos WHERE demo)) AS demo_f5;

COMMIT;
