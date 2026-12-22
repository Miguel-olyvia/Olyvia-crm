-- ==============================================================================
-- 20270169400000 — BMG-Services, CRM → Pessoas, fase 2 (fatia E): «o portal usa a mesma pessoa»
-- ==============================================================================
-- Na ficha da pessoa (Pessoas) passa a haver «Convidar para o portal». Esta migração cria SÓ a RPC fina que o botão chama;
-- o acesso continua a ser criado pela RPC do Portal do cliente (bmg_guardar_portal_utilizador, sem alterações) e o email
-- continua a sair da Edge Function bmg-portal (ação «convidar»), como hoje no ecrã do portal.
--
-- Como era (análise de 22/12/2026, definições vivas): ao criar um acesso, o gatilho trg_bmg_portal_utilizadores_60_contactos
-- (bmg_contacto_sync_portal → bmg_contacto_resolver, p_atual NULL) procura a pessoa por email → telefone (≥ 6 dígitos) → nome +
-- entidade/edifício (este último só a pessoas SEM email nem telefone, porque o acesso tem sempre email). Logo:
--  · mesmo email (qualquer origem, incluindo 'manual' e 'importacao') → liga à pessoa existente (só preenche campos vazios);
--  · email diferente, mesmo telefone → liga à pessoa existente (fica com o email que já tinha);
--  · email diferente e telefone diferente/ausente → cria OUTRA pessoa (origem 'portal') = duplicado;
--  · email de colaborador das empresas BMG (bmg_contacto_interno) → não liga a ninguém.
-- A RPC nova evita o duplicado na origem: o acesso nasce com o email DA PESSOA escolhida (único por empresa em bmg_contactos),
-- e no fim confirma que o acesso ficou nessa pessoa — senão desfaz tudo.
--
-- RPC nova (SECURITY DEFINER, search_path '', EXECUTE só a authenticated/service_role):
--  · bmg_convidar_pessoa_portal(p_contacto uuid, p_dados jsonb DEFAULT '{}')
--      p_dados = { edificios: [uuid, …] (obrigatório, ≥ 1), pode_aprovar?: boolean (default false) }. Outras chaves → BMG005
--      (nome/email/telefone/entidade/cargo vêm SEMPRE da pessoa; para os mudar, edita-se a pessoa antes).
--      Devolve { contacto_id, utilizador_id, email, estado ('convidado'), edificios [uuid], pode_aprovar, telefone_ignorado,
--                convite_por_enviar: true }.
--      O email NÃO é enviado aqui: a seguir o ecrã chama a Edge Function bmg-portal { action: 'convidar', utilizador_id }.
--
-- Permissões (sem chaves novas; nada enfraquecido):
--  · bmg.portal.gerir na empresa da pessoa (= a empresa do acesso), verificada aqui primeiro (mensagem clara) e outra vez pela
--    própria bmg_guardar_portal_utilizador, chamada com o MESMO auth.uid() de quem convida;
--  · e ver a pessoa: com ligações a leads/edifícios, também bmg.comercial.ver OU bmg.edificios.ver na empresa (bmg_ler_pessoas só
--    mostra pessoas ligadas a quem vê as leads/edifícios; uma pessoa sem ligações é visível a quem tem bmg.portal.gerir).
--
-- Decisões:
--  · Edifícios: QUALQUER edifício vivo da empresa da pessoa (a validação é a da RPC do portal — BMG004 fora da empresa), não só os
--    ligados à pessoa: o ecrã do portal já permite isto a quem tem bmg.portal.gerir, e uma pessoa criada à mão muitas vezes ainda
--    não tem ligações. O ecrã deve pré-selecionar os edifícios ligados. O gatilho cria as ligações 'portal' aos escolhidos.
--  · Email obrigatório (o portal exige; bmg_contacto_email) → BMG005.
--  · Já tem acesso: acesso da pessoa não revogado e não anonimizado (convidado/ativo/suspenso, incluindo um acesso de prospect
--    da F2d) → BMG072 com DETAIL = id do acesso (o ecrã oferece «Reenviar convite» pela Edge Function ou abrir o portal). Um
--    acesso antigo revogado/anonimizado não impede (o novo toma o lugar na pessoa, regra de bmg_contacto_sync_portal).
--  · Outro acesso não revogado com o mesmo email na empresa (não ligado à pessoa) → BMG072 com DETAIL = id desse acesso
--    (antes caía no índice único e saía «BMG009: Já existe um registo igual»).
--  · Colaborador das empresas BMG pelo email/telefone/nome (bmg_contacto_interno, as mesmas regras do gatilho) → BMG170 (a Edge
--    Function recusaria a conta mais à frente; assim nem o acesso nasce).
--  · Telefone: o da pessoa no formato do portal (bmg_op_tel_portal, a mesma conversão da F2d); se não der, o acesso fica sem
--    telefone e devolve telefone_ignorado = true. pode_aprovar sem telefone válido → BMG073 (o código de bmg_portal_passar_a_cliente).
--  · Garantia: depois de criado o acesso, se o gatilho não o tiver posto na pessoa (ex.: aviso engolido fora do modo estrito),
--    corre bmg_contacto_sync_portal uma vez; se mesmo assim não ficar → BMG177 e a transação inteira desfaz-se (nem acesso nem
--    outra pessoa ficam).
--
-- Código novo: BMG177 o acesso não ficou na pessoa (não devia acontecer; desfaz tudo).
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção, depois de 20270169300000.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
DECLARE
  r record;
BEGIN
  IF to_regclass('public.bmg_contactos') IS NULL OR to_regclass('public.bmg_portal_utilizadores') IS NULL
     OR to_regclass('public.bmg_portal_edificios') IS NULL OR to_regclass('public.bmg_contacto_ligacoes') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam as tabelas da Fase 5 (portal) / fatia A (20270169000000).';
  END IF;
  -- as funções de que esta depende têm de ser as definições vivas de 22/12/2026
  FOR r IN SELECT * FROM (VALUES
      ('public.bmg_guardar_portal_utilizador(jsonb)',        'c5813504e3f2fd67be2e511c4530b4bf'),
      ('public.bmg_contacto_sync_portal(uuid)',              '4d159f4cd09d5de1387173113ec3b3e2'),
      ('public.bmg_contacto_trg_portal()',                   '34352fb71a7231a40b8afeefc854da0e'),
      ('public.bmg_contacto_trg_portal_edificio()',          '3da51642a29b26dfa28f1d98515b1400'),
      ('public.bmg_contacto_resolver(uuid, text, text, text, text, uuid[], text, text, boolean, uuid)', '1178a2e90f059160e3af1b77fb00975e'),
      ('public.bmg_contacto_interno(uuid, text, text, text)', '9e2ebc9e6bc62a2e03b2a6d9b9e4fbe2'),
      ('public.bmg_contacto_email(text)',                    '164b77f1d6a2228e21ecb31e3b8e8b5f'),
      ('public.bmg_op_tel_portal(text)',                     '18e8ad0849410a7193dcc3a60daf7d6f'),
      ('public.bmg_exigir(text, uuid, text)',                '6d4a0397bf46722fb2f481667d295167'),
      ('public.bmg_pode(text, uuid)',                        '9effc0b6e48c09d6369c6b742d7245ed')) v(f, h)
  LOOP
    IF to_regprocedure(r.f) IS NULL THEN
      RAISE EXCEPTION 'G1: falta %.', r.f;
    END IF;
    IF (SELECT md5(p.prosrc) FROM pg_proc p WHERE p.oid = to_regprocedure(r.f)) IS DISTINCT FROM r.h THEN
      RAISE EXCEPTION 'G3: % mudou desde 22/12/2026: rever bmg_convidar_pessoa_portal.', r.f;
    END IF;
  END LOOP;
  -- os gatilhos que ligam o acesso à pessoa têm de existir e estar ativos
  IF (SELECT count(*) FROM pg_trigger t
       WHERE NOT t.tgisinternal AND t.tgenabled <> 'D'
         AND ((t.tgrelid = 'public.bmg_portal_utilizadores'::regclass AND t.tgname = 'trg_bmg_portal_utilizadores_60_contactos')
           OR (t.tgrelid = 'public.bmg_portal_edificios'::regclass AND t.tgname = 'trg_bmg_portal_edificios_60_contactos'))) <> 2 THEN
    RAISE EXCEPTION 'G1: faltam (ou estão desligados) os gatilhos de sincronização do portal com as pessoas.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname = 'bmg_convidar_pessoa_portal') THEN
    RAISE EXCEPTION 'G2: já existe bmg_convidar_pessoa_portal.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc WHERE prosrc ~ 'BMG177') THEN
    RAISE EXCEPTION 'G2: o código BMG177 já é usado por outra função.';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. bmg_convidar_pessoa_portal(p_contacto, p_dados)
-- ==============================================================================
CREATE FUNCTION public.bmg_convidar_pessoa_portal(p_contacto uuid, p_dados jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  c public.bmg_contactos%ROWTYPE;
  v_email text;
  v_tel text;
  v_aprovar boolean;
  v_eds jsonb;
  v_u uuid;
  v_outro uuid;
  v_estado text;
  v_ligada uuid;
  k text;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000';
  END IF;
  IF jsonb_typeof(p) <> 'object' THEN RAISE EXCEPTION 'BMG005: p_dados tem de ser um objeto.' USING ERRCODE = '22023'; END IF;
  FOR k IN SELECT jsonb_object_keys(p) LOOP
    IF k NOT IN ('edificios', 'pode_aprovar') THEN
      RAISE EXCEPTION 'BMG005: % não se envia aqui (os dados vêm da pessoa: edite a pessoa antes de convidar).', k USING ERRCODE = '22023';
    END IF;
  END LOOP;
  v_eds := p -> 'edificios';
  IF v_eds IS NULL OR jsonb_typeof(v_eds) <> 'array' OR jsonb_array_length(v_eds) = 0 THEN
    RAISE EXCEPTION 'BMG005: escolha pelo menos um edifício.' USING ERRCODE = '22023';
  END IF;
  IF p ? 'pode_aprovar' AND jsonb_typeof(p -> 'pode_aprovar') NOT IN ('boolean', 'null') THEN
    RAISE EXCEPTION 'BMG005: pode_aprovar tem de ser verdadeiro ou falso.' USING ERRCODE = '22023';
  END IF;
  v_aprovar := coalesce((p ->> 'pode_aprovar')::boolean, false);

  SELECT * INTO c FROM public.bmg_contactos WHERE id = p_contacto AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Pessoa não encontrada.' USING ERRCODE = 'P0002'; END IF;

  -- permissões: as do convite do portal, na empresa da pessoa (= a empresa do acesso) …
  PERFORM public.bmg_exigir('bmg.portal.gerir', c.organization_id, 'convidar para o portal do cliente');
  -- … e ver a pessoa (bmg_ler_pessoas: uma pessoa ligada a leads/edifícios só aparece a quem os vê)
  IF EXISTS (SELECT 1 FROM public.bmg_contacto_ligacoes l WHERE l.contacto_id = c.id)
     AND NOT (public.bmg_pode('bmg.comercial.ver', c.organization_id) OR public.bmg_pode('bmg.edificios.ver', c.organization_id)) THEN
    RAISE EXCEPTION 'BMG002: Sem permissão para % nesta empresa.', 'ver esta pessoa' USING ERRCODE = '42501';
  END IF;

  -- já tem acesso em vigor?
  IF c.portal_utilizador_id IS NOT NULL THEN
    SELECT u.estado INTO v_estado FROM public.bmg_portal_utilizadores u
     WHERE u.id = c.portal_utilizador_id AND u.estado <> 'revogado' AND u.anonimizado_em IS NULL;
    IF FOUND THEN
      RAISE EXCEPTION 'BMG072: Esta pessoa já tem acesso ao portal (%): reenvie o convite ou gira o acesso no Portal do cliente.', v_estado
        USING ERRCODE = '23514', DETAIL = c.portal_utilizador_id::text;
    END IF;
  END IF;

  v_email := public.bmg_contacto_email(c.email);
  IF v_email IS NULL THEN
    RAISE EXCEPTION 'BMG005: A pessoa precisa de email para ter acesso ao portal: acrescente o email na ficha.' USING ERRCODE = '22023';
  END IF;
  SELECT u.id INTO v_outro FROM public.bmg_portal_utilizadores u
   WHERE u.organization_id = c.organization_id AND u.email = v_email AND u.estado <> 'revogado' LIMIT 1;
  IF v_outro IS NOT NULL THEN
    RAISE EXCEPTION 'BMG072: Já existe um acesso ao portal com o email %: gira-o no Portal do cliente.', v_email
      USING ERRCODE = '23514', DETAIL = v_outro::text;
  END IF;
  IF public.bmg_contacto_interno(c.organization_id, v_email, nullif(btrim(c.telefone), ''), c.nome) THEN
    RAISE EXCEPTION 'BMG170: Esta pessoa é colaboradora das empresas BMG (email): o portal do cliente é só para clientes.' USING ERRCODE = '23514';
  END IF;

  v_tel := public.bmg_op_tel_portal(c.telefone);
  IF v_aprovar AND v_tel IS NULL THEN
    RAISE EXCEPTION 'BMG073: Para aprovar estimativas a pessoa precisa de um telefone válido (9 a 20 dígitos).' USING ERRCODE = '22023';
  END IF;

  -- o acesso nasce pela RPC do portal (validações, permissões, edifícios e demo dela); o gatilho liga-o a esta pessoa pelo email
  v_u := public.bmg_guardar_portal_utilizador(jsonb_build_object(
           'organization_id', c.organization_id, 'nome', c.nome, 'email', v_email, 'telefone', v_tel,
           'entidade', c.entidade, 'cargo', c.cargo, 'pode_aprovar', v_aprovar, 'edificios', v_eds));

  SELECT x.portal_utilizador_id INTO v_ligada FROM public.bmg_contactos x WHERE x.id = c.id;
  IF v_ligada IS DISTINCT FROM v_u THEN
    PERFORM public.bmg_contacto_sync_portal(v_u);
    SELECT x.portal_utilizador_id INTO v_ligada FROM public.bmg_contactos x WHERE x.id = c.id;
  END IF;
  IF v_ligada IS DISTINCT FROM v_u THEN
    RAISE EXCEPTION 'BMG177: O acesso não ficou ligado a esta pessoa: nada foi gravado. Tente outra vez.' USING ERRCODE = '23514';
  END IF;

  RETURN jsonb_build_object(
    'contacto_id', c.id,
    'utilizador_id', v_u,
    'email', v_email,
    'estado', (SELECT u.estado FROM public.bmg_portal_utilizadores u WHERE u.id = v_u),
    'edificios', coalesce((SELECT jsonb_agg(pe.edificio_id ORDER BY pe.created_at, pe.edificio_id) FROM public.bmg_portal_edificios pe
                            WHERE pe.utilizador_id = v_u AND (pe.ate IS NULL OR pe.ate >= current_date)), '[]'::jsonb),
    'pode_aprovar', v_aprovar,
    'telefone_ignorado', c.telefone IS NOT NULL AND btrim(c.telefone) <> '' AND v_tel IS NULL,
    'convite_por_enviar', true);
END;
$function$;

COMMENT ON FUNCTION public.bmg_convidar_pessoa_portal(uuid, jsonb) IS
  'BMG CRM → Pessoas: cria o acesso ao portal do cliente para ESTA pessoa (dados da pessoa; p_dados = {edificios, pode_aprovar}) pela bmg_guardar_portal_utilizador e garante bmg_contactos.portal_utilizador_id na pessoa. Não envia o email: a seguir, Edge Function bmg-portal {action: convidar, utilizador_id}.';

-- ==============================================================================
-- 2. Privilégios
-- ==============================================================================
REVOKE ALL ON FUNCTION public.bmg_convidar_pessoa_portal(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_convidar_pessoa_portal(uuid, jsonb) TO authenticated, service_role;

-- ==============================================================================
-- 3. Verificação final
-- ==============================================================================
DO $verificar$
BEGIN
  IF NOT has_function_privilege('authenticated', 'public.bmg_convidar_pessoa_portal(uuid, jsonb)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_convidar_pessoa_portal(uuid, jsonb)', 'EXECUTE')
     OR NOT (SELECT prosecdef FROM pg_proc WHERE oid = 'public.bmg_convidar_pessoa_portal(uuid, jsonb)'::regprocedure) THEN
    RAISE EXCEPTION 'V1: privilégios/SECURITY DEFINER errados em bmg_convidar_pessoa_portal.';
  END IF;
  -- a RPC do portal ficou como estava
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.bmg_guardar_portal_utilizador(jsonb)'::regprocedure)
     IS DISTINCT FROM 'c5813504e3f2fd67be2e511c4530b4bf' THEN
    RAISE EXCEPTION 'V2: bmg_guardar_portal_utilizador mudou.';
  END IF;
END;
$verificar$;

COMMIT;
