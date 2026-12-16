-- ==============================================================================
-- DEMO-f2d.sql — dados de DEMONSTRAÇÃO da F2d BMG (proposta publicada no portal do prospect)
-- ==============================================================================
-- Base: só RH (uetjghdkwbywbftedtth), via vault/auditoria-permissoes/rhq.ps1. NUNCA a principal.
-- Depende de 20270163300000 e da demonstração da F2 (leads [DEMO]).
--
-- Escrito pelas PRÓPRIAS RPC, como o administrador de sistema mais antigo com associação ativa na BMGest (o autor das outras
-- demonstrações), personificado com request.jwt.claims + SET LOCAL ROLE authenticated. Exceção, escrita diretamente e
-- anotada em bmg_demo_registos (para APAGAR-demo-f2d.sql), como na F5:
--   · a «conta» do prospect é um uuid FICTÍCIO (não existe em auth.users: ninguém entra com ela). Serve só para as RPC do
--     portal correrem como o prospect. Para testar o login e o SMS a sério: publicar a proposta de outra lead pela Edge
--     Function bmg-portal (ação publicar_proposta), com um email e um telemóvel de teste.
--
-- O que fica:
--  · A proposta apresentada da lead [DEMO] em Follow-up (LD-2026-0010, Torre Picoas Corporate) publicada no portal para o
--    contacto da lead (acesso de prospect «ativo» com a conta fictícia), já vista uma vez pelo prospect. Fica por decidir
--    (aceitar exige o código SMS da Edge Function).
-- Atenção: o email da lead demo é demo.followup@exemplo.pt. Não carregar em «Reenviar convite» nesta lead (a Edge Function
-- enviaria um email para esse endereço).
-- Remoção: APAGAR-demo-f2d.sql (correr ANTES de APAGAR-demo-f5/f4/f3/f2/fase1).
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
  v_bmgest uuid; v_actor uuid; v_lead uuid;
  v_conta uuid := gen_random_uuid();
  r jsonb; v_pub uuid; v_u uuid;
BEGIN
  IF to_regclass('public.bmg_op_publicacoes') IS NULL THEN RAISE EXCEPTION 'D1: falta a migração 20270163300000.'; END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_op_publicacoes WHERE demo) OR EXISTS (SELECT 1 FROM public.bmg_demo_registos WHERE tabela LIKE '%\_doisd') THEN
    RAISE EXCEPTION 'D2: já há demonstração da F2d (correr APAGAR-demo-f2d.sql antes de repetir).';
  END IF;
  -- a BMGest das leads [DEMO] (há outras empresas gestao_fm no ramo, p. ex. o BMLar Beta)
  SELECT id, organization_id INTO STRICT v_lead, v_bmgest FROM public.bmg_oportunidades
   WHERE demo AND numero = 'LD-2026-0010' AND deleted_at IS NULL AND resultado IS NULL;
  SELECT u.auth_user_id INTO STRICT v_actor FROM public.anew_users u JOIN public.anew_memberships m ON m.user_id = u.id
    JOIN public.anew_roles rr ON rr.id = m.role_id
   WHERE m.organization_id = v_bmgest AND m.status = 'active' AND rr.code = 'system_admin' AND u.deleted_at IS NULL
   ORDER BY u.created_at, u.id LIMIT 1;
  IF EXISTS (SELECT 1 FROM auth.users WHERE id = v_conta) THEN RAISE EXCEPTION 'D3: uuid fictício já existe.'; END IF;

  -- 1. o comercial publica a proposta apresentada na R2 (cria o acesso de prospect «convidado»)
  PERFORM pg_temp.quem(v_actor);
  r := public.bmg_publicar_proposta_portal(v_lead);
  v_pub := (r ->> 'publicacao_id')::uuid;
  v_u := (r ->> 'utilizador_id')::uuid;
  PERFORM pg_temp.quem(NULL);

  -- 2. conta FICTÍCIA ligada ao acesso (na app real: Edge Function bmg-portal, ação publicar_proposta)
  UPDATE public.bmg_portal_utilizadores SET auth_user_id = v_conta, estado = 'ativo', convidado_em = now(), conta_ligada_em = now(),
         privacidade_em = now()
   WHERE id = v_u AND auth_user_id IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'D4: o acesso do prospect já tinha conta: rever antes de continuar.'; END IF;
  INSERT INTO public.bmg_demo_registos (tabela, registo_id) VALUES ('conta_portal_doisd', v_conta), ('acesso_portal_doisd', v_u);

  -- 3. o prospect entra e vê a proposta (fica registada a 1.ª visualização)
  PERFORM pg_temp.quem(v_conta);
  r := public.bmg_portal_eu();
  IF NOT (r ->> 'acesso')::boolean OR jsonb_array_length(r -> 'propostas') <> 1 THEN
    RAISE EXCEPTION 'D5: o prospect não vê a proposta no portal (%).', r;
  END IF;
  r := public.bmg_portal_ler_proposta(v_pub);
  IF r ->> 'modo' <> 'cliente' OR r -> 'conteudo' IS NULL THEN RAISE EXCEPTION 'D6: a proposta não abre no portal.'; END IF;
  PERFORM pg_temp.quem(NULL);
END;
$demo$;

SELECT jsonb_build_object(
  'publicacoes_demo', (SELECT jsonb_agg(jsonb_build_object('lead', o.numero, 'publicacao_id', pb.id, 'estado', public.bmg_op_pub_estado(pb.id),
                         'email', u.email, 'acesso', u.estado, 'vista_em', pb.vista_em, 'valida_ate', pr.valida_ate))
                         FROM public.bmg_op_publicacoes pb JOIN public.bmg_oportunidades o ON o.id = pb.oportunidade_id
                         JOIN public.bmg_portal_utilizadores u ON u.id = pb.utilizador_id
                         JOIN public.bmg_op_propostas pr ON pr.id = pb.proposta_id WHERE pb.demo)) AS demo_f2d;

COMMIT;
