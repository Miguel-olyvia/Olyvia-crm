-- 20270133000000: P8 do plano dos Ativos (30/11). Os alertas do património: uma rotina diária que avisa NO SINO da Olyvia (e só aí; o ecrã dos Ativos mostra os mesmos avisos numa faixa) quando
-- uma licença está a renovar (60 e 15 dias, e em atraso), há lugares de licença sem ninguém há mais de 30 dias (uma vez por mês), o contrato de uma viatura está a acabar (90 e 30 dias), a
-- inspeção ou o seguro de uma viatura vencem (30 dias), a revisão de um equipamento chega (30 dias), a garantia de um ativo acaba (30 dias), e quem saiu da empresa ainda tem itens por
-- devolver (no dia seguinte e depois às segundas). A renovação automática das licenças avança sozinha na mesma rotina.
--
-- Só base de RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...). Lido no remoto a 30/11: a última migration aplicada é a 20270132900000 (viaturas); P1 a P7 estão aplicadas (licenças,
-- linhas, viaturas, prazos e garantia dos ativos existem). A base RH só tem as organizações do grupo de teste; cron.job tem 13 tarefas (a do RH às 01:15) e esta é a décima quarta, às 01:30.
--
-- !!! ENTRA JUNTO COM O CÓDIGO (src/components/ativos, src/pages/ativos, src/hooks/ativos, src/lib/notifications, src/translations) !!! ------------------------------------------------
--  A migration não muda nenhuma função que o ecrã já usa: só acrescenta. O código novo sem a migration funciona (a leitura dos alertas diz «indisponível» e a faixa não aparece). A
--  migration sem o código deixa o sino a funcionar (a ligação vai na própria notificação) mas sem a faixa nos Ativos nem a abertura do ativo por ?ativo=<id>.
--
-- O QUE FAZ
--  1. Uma tabela de rasto, patrimonio_aviso: cada aviso enviado (alvo, marco, referência e destinatário) fica registado com um índice único, por isso a rotina corre as vezes que for preciso e
--     NUNCA duplica (a segunda execução do mesmo dia não cria nada). RLS FORCE, nenhuma política e NENHUM GRANT: o pg_default_acl dá ALL a anon, authenticated e service_role a toda a tabela e
--     função nova, por isso o REVOKE é explícito em tudo o que nasce e a conferência final prova-o.
--  2. O histórico das licenças (patrimonio_eventos) aceita o evento licenca_renovada (a renovação automática): a CHECK dos tipos copia a lista que lá está e acrescenta esse tipo.
--  3. Oito funções internas, sem EXECUTE para ninguém de fora: a escolha dos alvos de cada marco (a MESMA que lê o ecrã), quem recebe, o texto do aviso, a notificação, o avanço das renovações
--     automáticas, a emissão de um marco e a rotina diária (só o postgres a executa: é o pg_cron que a chama; authenticated nunca).
--  4. Uma RPC de leitura para o ecrã, rpc_patrimonio_alertas (SECURITY DEFINER, search_path vazio, só authenticated): os alertas em vigor da organização, só das famílias que o utilizador pode ver
--     (licenças com ativos.licencas.view, viaturas com fleet.view, ativos com ativos.view), nunca custos, fornecedores nem contactos. Quem saiu com itens por devolver tem a sua faixa à parte.
--  5. A tarefa pg_cron patrimonio-rotina-diaria, às 01:30, criada uma só vez (pára se já existir).
--
-- Decisões do dono (30/11) que mandam sobre o plano: NENHUM email e nenhum envio agendado (só o sino e o ecrã dos Ativos); nenhuma permissão nova (usam-se as que já existem: quem gere as
-- licenças, a Frota, os ativos e as saídas recebe o aviso). A notificação grava-se com kind 'notification' porque é o que o sino lê (com o outro tipo o aviso nunca apareceria no sino).
-- Marcos: renovação a 60 dias (16 a 60), a 15 (0 a 15), em atraso (só sem renovação automática); lugares livres (a licença existe há mais de 30 dias; um aviso por mês); fim de contrato da viatura a
-- 90 (31 a 90) e a 30 (0 a 30); inspeção e seguro a 30 (0 a 30, em vigor e não isentos); revisão (o último registo dos prazos do ativo) e garantia a 30 (0 a 30); saída com itens por devolver (1 a 7
-- dias depois da saída, para recuperar uma rotina falhada) e depois todas as segundas. Fica de fora, por decisão do plano: o aviso de fim de fidelização das linhas (o documento não o pede) e a
-- requisição de armazém não devolvida (é da outra equipa).
--
-- Cada marco corre no seu sub-bloco: uma falha (um dado inesperado) regista um aviso, conta o erro no resultado e os outros marcos seguem; nada se desfaz por causa de um.
-- Não mexe: rpc_ativo_*, rpc_hr_vinculo_terminar, fn_fleet_daily_alerts, nenhuma RLS existente, nenhuma permissão, nenhuma coluna das tabelas existentes.
-- COMO SE REVERTE: sem ficheiro de reversão nesta pasta, de propósito (estar na pasta é ser aplicada). À mão: cron.unschedule('patrimonio-rotina-diaria') e largar as funções e a tabela novas.

BEGIN;
SET LOCAL lock_timeout = '5s';

-- ------------------------------------------------------------------------------------------------ guardas iniciais
DO $guardas$
DECLARE
  v_n   integer;
  v_t   text;
  v_def text;
BEGIN
  -- AL01 A tabela nova ainda não existe.
  IF to_regclass('public.patrimonio_aviso') IS NOT NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'AL01: ja existe patrimonio_aviso';
  END IF;
  -- AL02 As funções novas ainda não existem.
  SELECT count(*) INTO v_n FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.proname::text IN ('patrimonio_perms_do_marco', 'patrimonio_destinatarios', 'patrimonio_notificar', 'patrimonio_aviso_texto', 'patrimonio_alvos',
                             'patrimonio_renovar_automaticas', 'patrimonio_emitir_marco', 'patrimonio_rotina_diaria', 'rpc_patrimonio_alertas');
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'AL02: ja existem funcoes desta migration: ' || v_n::text;
  END IF;
  -- AL03 As dependências existem: as funções dos Ativos e da Frota que se reutilizam (a regra única dos lugares em uso, as saídas por devolver, as permissões) e as tabelas que se lêem.
  IF to_regprocedure('public.patrimonio_licenca_em_uso(uuid)') IS NULL
     OR to_regprocedure('public.ativos_hoje()') IS NULL
     OR to_regprocedure('public.ativos_itens_por_devolver(uuid, uuid)') IS NULL
     OR to_regprocedure('public.patrimonio_pode(uuid, text)') IS NULL
     OR to_regprocedure('public.has_anew_permission_in_org(uuid, text, uuid)') IS NULL
     OR to_regprocedure('public.fn_fleet_can(uuid, text)') IS NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'AL03: falta uma funcao de que esta migration depende (P4, P5, P7, os Ativos ou a Frota)';
  END IF;
  FOREACH v_t IN ARRAY ARRAY['public.licenca', 'public.viatura_patrimonio', 'public.fleet_vehicles', 'public.fleet_compliance', 'public.ativo', 'public.ativo_prazo', 'public.pessoas',
                             'public.pessoas_contas', 'public.anew_users', 'public.anew_memberships', 'public.anew_role_permissions', 'public.anew_organizations',
                             'public.notifications', 'public.patrimonio_eventos'] LOOP
    IF to_regclass(v_t) IS NULL THEN
      RAISE EXCEPTION USING MESSAGE = 'AL03: falta a tabela ' || v_t;
    END IF;
  END LOOP;
  -- AL04 O pg_cron está instalado e a tarefa nova ainda não existe (pára, não a refaz).
  IF to_regclass('cron.job') IS NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'AL04: o pg_cron nao esta instalado';
  END IF;
  IF EXISTS (SELECT 1 FROM cron.job j WHERE j.jobname = 'patrimonio-rotina-diaria') THEN
    RAISE EXCEPTION USING MESSAGE = 'AL04: a tarefa patrimonio-rotina-diaria ja existe';
  END IF;
  -- AL05 As permissões de que os alertas dependem existem (nenhuma é criada aqui).
  SELECT count(*) INTO v_n FROM public.anew_permissions p
   WHERE p.code IN ('ativos.view', 'ativos.edit', 'ativos.licencas.view', 'ativos.licencas.edit', 'fleet.view', 'fleet.manage', 'hr.pessoas.vinculos.edit');
  IF v_n <> 7 THEN
    RAISE EXCEPTION USING MESSAGE = 'AL05: faltam permissoes dos Ativos, da Frota ou do RH: ' || v_n::text || ' de 7';
  END IF;
  -- AL06 O índice que impede duas notificações por resolver do mesmo tipo, alvo e utilizador existe (a notificação resolve a anterior antes de inserir).
  SELECT count(*) INTO v_n FROM pg_indexes i WHERE i.schemaname::text = 'public' AND i.indexname::text = 'notifications_dedup';
  IF v_n <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'AL06: falta o indice notifications_dedup';
  END IF;
  -- AL07 A CHECK dos tipos do histórico é a da P5 (já com as linhas) e ainda não conhece a renovação automática.
  SELECT pg_get_constraintdef(k.oid) INTO v_def FROM pg_constraint k WHERE k.conrelid = 'public.patrimonio_eventos'::regclass AND k.conname::text = 'patrimonio_eventos_tipo';
  IF v_def IS NULL OR position('linha_aparelho_alterado' IN v_def) = 0 OR position('licenca_renovada' IN v_def) > 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'AL07: patrimonio_eventos_tipo nao e a da P5 (esperava linha_aparelho_alterado e nao licenca_renovada)';
  END IF;
END
$guardas$;

-- ------------------------------------------------------------------------------------------------ 1. a tabela de rasto
-- Um aviso por alvo, marco, referência (a data a que o aviso diz respeito) e destinatário. Um alvo sem ninguém a receber fica registado uma só vez, sem destinatário.
CREATE TABLE public.patrimonio_aviso (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id      uuid NOT NULL REFERENCES public.anew_organizations(id) ON DELETE CASCADE,
  alvo_tipo            text NOT NULL,
  alvo_id              uuid NOT NULL,
  marco                text NOT NULL,
  referencia           date NOT NULL,
  destinatario_user_id uuid,
  estado               text NOT NULL,
  notification_id      uuid,
  em                   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT patrimonio_aviso_alvo_tipo CHECK (alvo_tipo IN ('licenca', 'viatura', 'ativo', 'pessoa')),
  CONSTRAINT patrimonio_aviso_marco CHECK (marco IN ('renovacao_60', 'renovacao_15', 'renovacao_atrasada', 'lugares_livres_30', 'viatura_fim_90', 'viatura_fim_30', 'inspecao_30', 'seguro_30', 'revisao_30', 'garantia_30', 'inativo_com_itens', 'inativo_semanal')),
  CONSTRAINT patrimonio_aviso_estado CHECK (estado IN ('enviado', 'sem_destinatario', 'falhou')),
  CONSTRAINT patrimonio_aviso_destinatario CHECK ((estado = 'sem_destinatario') = (destinatario_user_id IS NULL)),
  CONSTRAINT patrimonio_aviso_referencia CHECK (referencia >= DATE '2000-01-01' AND referencia <= DATE '2100-01-01')
);
-- Nunca dois avisos iguais para o mesmo destinatário (o nulo conta como um só: «sem destinatário» regista-se uma vez).
CREATE UNIQUE INDEX patrimonio_aviso_unico ON public.patrimonio_aviso (alvo_tipo, alvo_id, marco, referencia, coalesce(destinatario_user_id, '00000000-0000-0000-0000-000000000000'::uuid));
CREATE INDEX idx_patrimonio_aviso_org ON public.patrimonio_aviso (organization_id, em DESC);

ALTER TABLE public.patrimonio_aviso ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patrimonio_aviso FORCE ROW LEVEL SECURITY;

-- O pg_default_acl dá ALL a anon, authenticated e service_role a toda a tabela nova: revoga-se tudo (FORCE RLS sem políticas trava SELECT, INSERT, UPDATE e DELETE, mas não TRUNCATE nem REFERENCES).
REVOKE ALL ON TABLE public.patrimonio_aviso FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON TABLE public.patrimonio_aviso IS 'Rasto dos alertas do património já enviados (alvo, marco, referência e destinatário): o índice único impede que a rotina diária repita um aviso. Só a rotina escreve. RLS FORCE, sem políticas e sem grants. Desde 20270133000000.';

-- O histórico das licenças aceita a renovação automática. A regra de quem é o dono do evento e a lista de campos não mudam (a renovação é de licença e mexe em proxima_renovacao).
ALTER TABLE public.patrimonio_eventos DROP CONSTRAINT patrimonio_eventos_tipo;
ALTER TABLE public.patrimonio_eventos ADD CONSTRAINT patrimonio_eventos_tipo CHECK (tipo IN ('licenca_criada', 'licenca_alterada', 'licenca_cancelada', 'lugar_atribuido', 'lugar_libertado', 'lugar_reatribuido', 'refaturacao_alterada',
  'linha_criada', 'linha_alterada', 'linha_cancelada', 'linha_atribuida', 'linha_devolvida', 'linha_reatribuida', 'linha_aparelho_alterado', 'licenca_renovada'));

-- ------------------------------------------------------------------------------------------------ 2. as funções internas
-- Quem deve receber o aviso de cada marco, pela permissão que já existe: licenças (ativos.licencas.edit), viaturas (fleet.manage), ativos (ativos.edit) e saídas (hr.pessoas.vinculos.edit).
-- Os avisos de licença vão também para o responsável da licença e os de saída para a chefia direta (isso resolve-se na emissão). Um marco desconhecido dá nulo.
CREATE FUNCTION public.patrimonio_perms_do_marco(p_marco text)
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_marco IN ('renovacao_60', 'renovacao_15', 'renovacao_atrasada', 'lugares_livres_30') THEN ARRAY['ativos.licencas.edit']
    WHEN p_marco IN ('viatura_fim_90', 'viatura_fim_30', 'inspecao_30', 'seguro_30') THEN ARRAY['fleet.manage']
    WHEN p_marco IN ('revisao_30', 'garantia_30') THEN ARRAY['ativos.edit']
    WHEN p_marco IN ('inativo_com_itens', 'inativo_semanal') THEN ARRAY['hr.pessoas.vinculos.edit']
    ELSE NULL
  END
$$;

-- Os logins (auth uid) dos membros ativos das organizações pedidas com alguma das permissões (nunca clientes): uma só consulta para todas as organizações do marco.
CREATE FUNCTION public.patrimonio_destinatarios(p_orgs uuid[], p_perms text[])
RETURNS TABLE (organization_id uuid, auth_user_id uuid)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT DISTINCT am.organization_id, au.auth_user_id
    FROM public.anew_memberships am
    JOIN public.anew_users au ON au.id = am.user_id AND au.deleted_at IS NULL
    JOIN public.anew_role_permissions arp ON arp.role_id = am.role_id AND arp.permission_code = ANY (p_perms)
   WHERE am.organization_id = ANY (p_orgs) AND am.status = 'active' AND am.role_is_client IS NOT TRUE AND au.auth_user_id IS NOT NULL
$$;

-- O texto de um aviso: título, mensagem, ligação e prioridade. Português, sem valores nem custos (só o nome, a data e os dias). p_dias é o que falta (negativo = em atraso); nas saídas é
-- há quantos dias a pessoa saiu; p_n é a contagem (lugares sem ninguém, ou itens por devolver).
CREATE FUNCTION public.patrimonio_aviso_texto(p_marco text, p_nome text, p_dias integer, p_n integer, p_referencia date)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  v_nome   text := coalesce(nullif(btrim(p_nome), ''), '(sem nome)');
  v_data   text := to_char(p_referencia::timestamp, 'DD/MM/YYYY');
  v_quando text := CASE
                     WHEN p_dias IS NULL THEN ''
                     WHEN p_dias < 0 THEN 'há ' || (-p_dias)::text || CASE WHEN p_dias = -1 THEN ' dia' ELSE ' dias' END
                     WHEN p_dias = 0 THEN 'hoje'
                     WHEN p_dias = 1 THEN 'amanhã'
                     ELSE 'daqui a ' || p_dias::text || ' dias'
                   END;
  v_saiu   text := CASE WHEN p_dias = 1 THEN 'ontem' ELSE 'há ' || coalesce(p_dias, 0)::text || ' dias' END;
  v_itens  text := CASE WHEN p_n = 1 THEN '1 item' ELSE coalesce(p_n, 0)::text || ' itens' END;
  v_lugares text := CASE WHEN p_n = 1 THEN '1 lugar' ELSE coalesce(p_n, 0)::text || ' lugares' END;
BEGIN
  RETURN CASE p_marco
    WHEN 'renovacao_60' THEN jsonb_build_object('titulo', 'Licença a renovar', 'mensagem', 'A licença ' || v_nome || ' renova ' || v_quando || ' (' || v_data || ').', 'link', '/ativos?aba=licencas', 'prioridade', 'medium')
    WHEN 'renovacao_15' THEN jsonb_build_object('titulo', 'Licença a renovar em breve', 'mensagem', 'A licença ' || v_nome || ' renova ' || v_quando || ' (' || v_data || ').', 'link', '/ativos?aba=licencas', 'prioridade', 'high')
    WHEN 'renovacao_atrasada' THEN jsonb_build_object('titulo', 'Licença com a renovação em atraso', 'mensagem', 'A renovação da licença ' || v_nome || ' estava prevista para ' || v_data || ' e não foi registada.', 'link', '/ativos?aba=licencas', 'prioridade', 'high')
    WHEN 'lugares_livres_30' THEN jsonb_build_object('titulo', 'Licença com lugares por usar', 'mensagem', 'A licença ' || v_nome || ' tem ' || v_lugares || ' contratado(s) sem ninguém atribuído.', 'link', '/ativos?aba=licencas', 'prioridade', 'low')
    WHEN 'viatura_fim_90' THEN jsonb_build_object('titulo', 'Contrato da viatura a terminar', 'mensagem', 'O contrato da viatura ' || v_nome || ' termina ' || v_quando || ' (' || v_data || ').', 'link', '/frota/viaturas', 'prioridade', 'medium')
    WHEN 'viatura_fim_30' THEN jsonb_build_object('titulo', 'Contrato da viatura a terminar em breve', 'mensagem', 'O contrato da viatura ' || v_nome || ' termina ' || v_quando || ' (' || v_data || ').', 'link', '/frota/viaturas', 'prioridade', 'high')
    WHEN 'inspecao_30' THEN jsonb_build_object('titulo', 'Inspeção da viatura a vencer', 'mensagem', 'A inspeção da viatura ' || v_nome || ' vence ' || v_quando || ' (' || v_data || ').', 'link', '/frota/documentos', 'prioridade', 'high')
    WHEN 'seguro_30' THEN jsonb_build_object('titulo', 'Seguro da viatura a vencer', 'mensagem', 'O seguro da viatura ' || v_nome || ' vence ' || v_quando || ' (' || v_data || ').', 'link', '/frota/documentos', 'prioridade', 'high')
    WHEN 'revisao_30' THEN jsonb_build_object('titulo', 'Revisão a fazer', 'mensagem', 'A revisão de ' || v_nome || ' está prevista ' || v_quando || ' (' || v_data || ').', 'link', '/ativos', 'prioridade', 'medium')
    WHEN 'garantia_30' THEN jsonb_build_object('titulo', 'Garantia a terminar', 'mensagem', 'A garantia de ' || v_nome || ' termina ' || v_quando || ' (' || v_data || ').', 'link', '/ativos', 'prioridade', 'medium')
    WHEN 'inativo_com_itens' THEN jsonb_build_object('titulo', 'Saída com itens por devolver', 'mensagem', v_nome || ' saiu ' || v_saiu || ' e ainda tem ' || v_itens || ' por devolver.', 'link', '/ativos?aba=saidas', 'prioridade', 'high')
    WHEN 'inativo_semanal' THEN jsonb_build_object('titulo', 'Itens por devolver de quem já saiu', 'mensagem', v_nome || ' saiu ' || v_saiu || ' e ainda tem ' || v_itens || ' por devolver.', 'link', '/ativos?aba=saidas', 'prioridade', 'medium')
    ELSE NULL
  END;
END
$$;

-- Grava uma notificação no sino (kind notification, o que o sino lê) e devolve o id. Antes resolve a anterior por resolver do mesmo tipo, alvo e utilizador, por causa da notifications_dedup.
CREATE FUNCTION public.patrimonio_notificar(p_org uuid, p_user_id uuid, p_type text, p_entity_type text, p_entity_id uuid, p_titulo text, p_mensagem text, p_link text, p_data jsonb, p_prioridade text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_id uuid;
BEGIN
  UPDATE public.notifications n
     SET is_resolved = true, resolved_at = now(), resolved_reason = 'substituido'
   WHERE n.type = p_type AND n.entity_id = p_entity_id AND n.user_id = p_user_id AND n.is_resolved = false;

  INSERT INTO public.notifications (user_id, type, title, message, link, data, organization_id, entity_type, entity_id, priority, kind)
  VALUES (p_user_id, p_type, p_titulo, p_mensagem, p_link, p_data, p_org, p_entity_type, p_entity_id, coalesce(p_prioridade, 'medium'), 'notification')
  RETURNING id INTO v_id;

  RETURN v_id;
END
$$;

-- Os alvos de cada marco. É a ÚNICA definição do que está a vencer: a rotina avisa o que ela devolve e o ecrã (rpc_patrimonio_alertas) mostra o mesmo. p_org nulo = todas as organizações (só a
-- rotina); com uma organização, cada ramo filtra por ela e nenhuma outra é lida. Cada marco só corre o seu ramo (o filtro por p_marco é constante). dias = o que falta (negativo em atraso; nas
-- saídas, há quantos dias saiu); n = lugares sem ninguém ou itens por devolver; responsavel_id = o utilizador responsável da licença. Só ids, nomes e datas: nunca custos nem contactos.
CREATE FUNCTION public.patrimonio_alvos(p_hoje date, p_marco text, p_org uuid)
RETURNS TABLE (organization_id uuid, alvo_tipo text, alvo_id uuid, referencia date, nome text, dias integer, n integer, responsavel_id uuid)
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  -- licenças: renovação a 60 e a 15 dias, e em atraso (só as que não renovam sozinhas)
  SELECT l.organization_id, 'licenca'::text, l.id, l.proxima_renovacao, l.produto, (l.proxima_renovacao - p_hoje)::integer, NULL::integer, l.responsavel_user_id
    FROM public.licenca l
   WHERE p_marco IN ('renovacao_60', 'renovacao_15', 'renovacao_atrasada')
     AND (p_org IS NULL OR l.organization_id = p_org)
     AND l.estado = 'ativa' AND l.proxima_renovacao IS NOT NULL
     AND CASE p_marco
           WHEN 'renovacao_60' THEN l.proxima_renovacao - p_hoje BETWEEN 16 AND 60
           WHEN 'renovacao_15' THEN l.proxima_renovacao - p_hoje BETWEEN 0 AND 15
           ELSE NOT l.renovacao_automatica AND l.proxima_renovacao < p_hoje END
  UNION ALL
  -- licenças: lugares contratados sem ninguém, numa licença com mais de 30 dias; a referência é o mês (um aviso por mês)
  SELECT l.organization_id, 'licenca'::text, l.id, date_trunc('month', p_hoje::timestamp)::date, l.produto, NULL::integer, (l.lugares_contratados - u.n)::integer, l.responsavel_user_id
    FROM public.licenca l
   CROSS JOIN LATERAL (SELECT public.patrimonio_licenca_em_uso(l.id) AS n) u
   WHERE p_marco = 'lugares_livres_30'
     AND (p_org IS NULL OR l.organization_id = p_org)
     AND l.estado = 'ativa' AND l.modelo IN ('por_utilizador', 'por_dispositivo') AND l.lugares_contratados IS NOT NULL
     AND (l.created_at AT TIME ZONE 'Europe/Lisbon')::date <= p_hoje - 30
     AND l.lugares_contratados > u.n
  UNION ALL
  -- viaturas: fim do contrato a 90 (31 a 90) e a 30 dias (0 a 30)
  SELECT v.organization_id, 'viatura'::text, v.id, vp.contrato_fim, v.plate, (vp.contrato_fim - p_hoje)::integer, NULL::integer, NULL::uuid
    FROM public.viatura_patrimonio vp
    JOIN public.fleet_vehicles v ON v.id = vp.vehicle_id AND v.organization_id = vp.organization_id
   WHERE p_marco IN ('viatura_fim_90', 'viatura_fim_30')
     AND (p_org IS NULL OR v.organization_id = p_org)
     AND v.deleted_at IS NULL AND v.status NOT IN ('inactive', 'sold') AND vp.contrato_fim IS NOT NULL
     AND CASE p_marco WHEN 'viatura_fim_90' THEN vp.contrato_fim - p_hoje BETWEEN 31 AND 90 ELSE vp.contrato_fim - p_hoje BETWEEN 0 AND 30 END
  UNION ALL
  -- viaturas: a inspeção e o seguro em vigor (não isentos) a vencer nos próximos 30 dias
  SELECT v.organization_id, 'viatura'::text, v.id, c.valid_until, v.plate, (c.valid_until - p_hoje)::integer, NULL::integer, NULL::uuid
    FROM public.fleet_compliance c
    JOIN public.fleet_vehicles v ON v.id = c.vehicle_id AND v.organization_id = c.organization_id
   WHERE p_marco IN ('inspecao_30', 'seguro_30')
     AND (p_org IS NULL OR v.organization_id = p_org)
     AND c.is_current AND coalesce(c.is_exempt, false) = false AND c.valid_until IS NOT NULL
     AND c.kind = CASE p_marco WHEN 'inspecao_30' THEN 'inspection' ELSE 'insurance' END
     AND c.valid_until - p_hoje BETWEEN 0 AND 30
     AND v.deleted_at IS NULL AND v.status NOT IN ('inactive', 'sold')
  UNION ALL
  -- ativos: a revisão é o último registo do histórico dos prazos (tipo revisao) do ativo
  SELECT a.organization_id, 'ativo'::text, a.id, pz.proximo_em, a.nome, (pz.proximo_em - p_hoje)::integer, NULL::integer, NULL::uuid
    FROM public.ativo a
    JOIN LATERAL (SELECT z.proximo_em FROM public.ativo_prazo z
                   WHERE z.ativo_id = a.id AND z.organization_id = a.organization_id AND z.tipo = 'revisao' ORDER BY z.created_at DESC, z.id DESC LIMIT 1) pz ON true
   WHERE p_marco = 'revisao_30'
     AND (p_org IS NULL OR a.organization_id = p_org)
     AND a.estado = 'ativo' AND pz.proximo_em IS NOT NULL AND pz.proximo_em - p_hoje BETWEEN 0 AND 30
  UNION ALL
  -- ativos: a garantia a terminar nos próximos 30 dias
  SELECT a.organization_id, 'ativo'::text, a.id, a.garantia_ate, a.nome, (a.garantia_ate - p_hoje)::integer, NULL::integer, NULL::uuid
    FROM public.ativo a
   WHERE p_marco = 'garantia_30'
     AND (p_org IS NULL OR a.organization_id = p_org)
     AND a.estado = 'ativo' AND a.garantia_ate IS NOT NULL AND a.garantia_ate - p_hoje BETWEEN 0 AND 30
  UNION ALL
  -- pessoas que saíram e ainda têm itens por devolver: nos 7 dias a seguir à saída (o dia seguinte, com folga para uma rotina falhada) e depois todas as segundas; a referência da
  -- primeira é o dia da saída e a da semanal é o dia da segunda
  SELECT p.organization_id, 'pessoa'::text, p.id, CASE p_marco WHEN 'inativo_com_itens' THEN p.data_saida ELSE p_hoje END, coalesce(p.nome_completo, 'Colaborador'), (p_hoje - p.data_saida)::integer, it.n, NULL::uuid
    FROM public.pessoas p
    JOIN (SELECT i.pessoa_id, count(*)::integer AS n
            FROM (SELECT DISTINCT o.organization_id FROM public.pessoas o
                   WHERE o.deleted_at IS NULL AND o.data_saida < p_hoje AND (p_org IS NULL OR o.organization_id = p_org)) g
           CROSS JOIN LATERAL public.ativos_itens_por_devolver(g.organization_id, NULL::uuid) i
           GROUP BY i.pessoa_id) it ON it.pessoa_id = p.id
   WHERE p_marco IN ('inativo_com_itens', 'inativo_semanal')
     AND (p_org IS NULL OR p.organization_id = p_org)
     AND p.deleted_at IS NULL AND p.data_saida IS NOT NULL
     AND CASE p_marco
           WHEN 'inativo_com_itens' THEN p_hoje - p.data_saida BETWEEN 1 AND 7
           ELSE (extract(isodow FROM p_hoje) = 1 AND p_hoje - p.data_saida > 1) END
$$;

-- As licenças com renovação automática cuja data já passou avançam sozinhas, de mês ou de ano (conforme a periodicidade), até à primeira data depois de hoje, de uma vez e a partir da
-- data que lá está (sem acumular passos). Cada avanço fica no histórico (licenca_renovada). Só atualiza se a data ainda for a que se leu (uma gravação feita ao mesmo tempo ganha).
CREATE FUNCTION public.patrimonio_renovar_automaticas(p_hoje date)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_n integer;
BEGIN
  WITH alvo AS (
    SELECT l.id, l.organization_id, l.proxima_renovacao AS atual,
           CASE l.periodicidade WHEN 'anual' THEN 12 ELSE 1 END AS passo,
           (extract(year FROM age(p_hoje, l.proxima_renovacao)) * 12 + extract(month FROM age(p_hoje, l.proxima_renovacao)))::integer AS meses
      FROM public.licenca l
     WHERE l.estado = 'ativa' AND l.renovacao_automatica AND l.periodicidade IN ('mensal', 'anual')
       AND l.proxima_renovacao IS NOT NULL AND l.proxima_renovacao < p_hoje
  ),
  calc AS (
    SELECT a.id, a.organization_id, a.atual, a.passo, (a.atual + make_interval(months => ((a.meses / a.passo) + 1) * a.passo))::date AS novo
      FROM alvo a
  ),
  f AS (
    SELECT c.id, c.organization_id, c.atual, CASE WHEN c.novo <= p_hoje THEN (c.novo + make_interval(months => c.passo))::date ELSE c.novo END AS data_nova
      FROM calc c
  ),
  upd AS (
    UPDATE public.licenca l
       SET proxima_renovacao = f.data_nova, updated_at = now()
      FROM f
     WHERE l.id = f.id AND l.proxima_renovacao = f.atual AND l.estado = 'ativa'
    RETURNING l.id, l.organization_id
  ),
  ev AS (
    INSERT INTO public.patrimonio_eventos (organization_id, licenca_id, tipo, actor, actor_auth_uid, campos)
    SELECT u.organization_id, u.id, 'licenca_renovada', NULL::uuid, NULL::uuid, ARRAY['proxima_renovacao']::text[] FROM upd u
    RETURNING 1
  )
  SELECT count(*)::integer INTO v_n FROM upd;
  RETURN coalesce(v_n, 0);
END
$$;

-- Emite um marco: escolhe os alvos, junta quem recebe (os membros com a permissão do marco, o responsável da licença e, nas saídas, a chefia direta), regista cada aviso novo no rasto (a
-- segunda execução do mesmo dia não cria nada: ON CONFLICT DO NOTHING) e grava a notificação de cada um. Devolve quantas notificações criou. Um alvo sem ninguém a receber fica registado uma só vez.
CREATE FUNCTION public.patrimonio_emitir_marco(p_hoje date, p_marco text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_perms text[] := public.patrimonio_perms_do_marco(p_marco);
  v_novos jsonb;
  r       record;
  v_txt   jsonb;
  v_link  text;
  v_nid   uuid;
  v_n     integer := 0;
BEGIN
  IF v_perms IS NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'patrimonio_emitir_marco: marco desconhecido: ' || coalesce(p_marco, '(nulo)');
  END IF;

  WITH al AS (
    SELECT x.* FROM public.patrimonio_alvos(p_hoje, p_marco, NULL) x
  ),
  dest AS (
    SELECT d.organization_id, d.auth_user_id
      FROM public.patrimonio_destinatarios((SELECT coalesce(array_agg(DISTINCT y.organization_id), '{}'::uuid[]) FROM al y), v_perms) d
  ),
  pares AS (
    SELECT a.organization_id, a.alvo_tipo, a.alvo_id, a.referencia, d.auth_user_id AS destino
      FROM al a JOIN dest d ON d.organization_id = a.organization_id
    UNION
    SELECT a.organization_id, a.alvo_tipo, a.alvo_id, a.referencia, au.auth_user_id
      FROM al a
      JOIN public.anew_users au ON au.id = a.responsavel_id AND au.deleted_at IS NULL AND au.auth_user_id IS NOT NULL
      JOIN public.anew_memberships am ON am.user_id = au.id AND am.organization_id = a.organization_id AND am.status = 'active' AND am.role_is_client IS NOT TRUE
    UNION
    SELECT a.organization_id, a.alvo_tipo, a.alvo_id, a.referencia, au.auth_user_id
      FROM al a
      JOIN public.pessoas p ON p.id = a.alvo_id AND p.organization_id = a.organization_id AND a.alvo_tipo = 'pessoa'
      JOIN public.pessoas_contas pc ON pc.pessoa_id = p.reporta_a_pessoa_id AND pc.organization_id = p.organization_id AND pc.estado = 'activa'
      JOIN public.anew_users au ON au.id = pc.anew_user_id AND au.deleted_at IS NULL AND au.auth_user_id IS NOT NULL
      JOIN public.anew_memberships am ON am.user_id = au.id AND am.organization_id = p.organization_id AND am.status = 'active' AND am.role_is_client IS NOT TRUE
  ),
  linhas AS (
    SELECT q.organization_id, q.alvo_tipo, q.alvo_id, q.referencia, q.destino FROM pares q
    UNION ALL
    SELECT a.organization_id, a.alvo_tipo, a.alvo_id, a.referencia, NULL::uuid
      FROM al a
     WHERE NOT EXISTS (SELECT 1 FROM pares q WHERE q.alvo_tipo = a.alvo_tipo AND q.alvo_id = a.alvo_id AND q.referencia = a.referencia)
  ),
  ins AS (
    INSERT INTO public.patrimonio_aviso (organization_id, alvo_tipo, alvo_id, marco, referencia, destinatario_user_id, estado)
    SELECT l.organization_id, l.alvo_tipo, l.alvo_id, p_marco, l.referencia, l.destino, CASE WHEN l.destino IS NULL THEN 'sem_destinatario' ELSE 'enviado' END
      FROM linhas l
    ON CONFLICT DO NOTHING
    RETURNING id, organization_id, alvo_tipo, alvo_id, referencia, destinatario_user_id
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('aviso_id', i.id, 'organization_id', i.organization_id, 'alvo_tipo', i.alvo_tipo, 'alvo_id', i.alvo_id, 'referencia', i.referencia,
                                               'destino', i.destinatario_user_id, 'nome', a.nome, 'dias', a.dias, 'n', a.n) ORDER BY i.id), '[]'::jsonb)
    INTO v_novos
    FROM ins i
    JOIN al a ON a.alvo_tipo = i.alvo_tipo AND a.alvo_id = i.alvo_id AND a.referencia = i.referencia
   WHERE i.destinatario_user_id IS NOT NULL;

  FOR r IN SELECT * FROM jsonb_to_recordset(v_novos) AS t(aviso_id uuid, organization_id uuid, alvo_tipo text, alvo_id uuid, referencia date, destino uuid, nome text, dias integer, n integer) LOOP
    v_txt := public.patrimonio_aviso_texto(p_marco, r.nome, r.dias, r.n, r.referencia);
    -- Um ativo abre-se pelo identificador (?ativo=) e quem saiu pela ficha da pessoa (que mostra os itens por devolver); as viaturas levam à Frota (quem as gere tem fleet.manage, e não
    -- necessariamente ativos.view); as licenças levam ao separador das licenças.
    v_link := CASE r.alvo_tipo WHEN 'ativo' THEN '/ativos?ativo=' || r.alvo_id::text WHEN 'pessoa' THEN '/rh-exemplo/pessoas/' || r.alvo_id::text ELSE v_txt ->> 'link' END;
    v_nid := public.patrimonio_notificar(r.organization_id, r.destino, 'patrimonio_' || p_marco, 'patrimonio_' || r.alvo_tipo, r.alvo_id, v_txt ->> 'titulo', v_txt ->> 'mensagem', v_link,
                                         jsonb_build_object('marco', p_marco, 'alvo_tipo', r.alvo_tipo, 'alvo_id', r.alvo_id, 'referencia', r.referencia), v_txt ->> 'prioridade');
    UPDATE public.patrimonio_aviso SET notification_id = v_nid WHERE id = r.aviso_id;
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END
$$;

-- A rotina diária (a tarefa pg_cron chama-a às 01:30). Primeiro avança as renovações automáticas, depois emite os doze marcos, cada um no seu sub-bloco: uma falha regista um aviso e
-- conta o erro, e os outros seguem. Devolve o dia, as licenças renovadas, as notificações criadas por marco e os erros. Só o postgres a executa.
CREATE FUNCTION public.patrimonio_rotina_diaria(p_hoje date DEFAULT public.ativos_hoje())
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c_marcos constant text[] := ARRAY['renovacao_60', 'renovacao_15', 'renovacao_atrasada', 'lugares_livres_30', 'viatura_fim_90', 'viatura_fim_30', 'inspecao_30', 'seguro_30', 'revisao_30', 'garantia_30', 'inativo_com_itens', 'inativo_semanal'];
  v_marco     text;
  v_n         integer;
  v_avisos    jsonb := '{}'::jsonb;
  v_renovadas integer := 0;
  v_erros     integer := 0;
BEGIN
  IF p_hoje IS NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'patrimonio_rotina_diaria: falta o dia';
  END IF;
  -- 1) as renovações automáticas avançam ANTES dos alertas (uma que renova sozinha nunca fica «em atraso»)
  BEGIN
    v_renovadas := public.patrimonio_renovar_automaticas(p_hoje);
  EXCEPTION WHEN OTHERS THEN
    v_erros := v_erros + 1;
    RAISE WARNING 'Rotina do patrimonio: o avanco das renovacoes falhou (SQLSTATE %): %', SQLSTATE, SQLERRM;
  END;
  -- 2) um marco de cada vez, cada um isolado
  FOREACH v_marco IN ARRAY c_marcos LOOP
    BEGIN
      v_n := public.patrimonio_emitir_marco(p_hoje, v_marco);
      v_avisos := v_avisos || jsonb_build_object(v_marco, v_n);
    EXCEPTION WHEN OTHERS THEN
      v_erros := v_erros + 1;
      RAISE WARNING 'Rotina do patrimonio: o marco % falhou (SQLSTATE %): %', v_marco, SQLSTATE, SQLERRM;
    END;
  END LOOP;
  RETURN jsonb_build_object('dia', p_hoje, 'renovadas', v_renovadas, 'avisos', v_avisos, 'erros', v_erros);
END
$$;

-- Nenhuma função interna fica executável por ninguém de fora (só o postgres, dono, e o pg_cron que corre como ele).
REVOKE ALL ON FUNCTION public.patrimonio_perms_do_marco(text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_destinatarios(uuid[], text[]) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_notificar(uuid, uuid, text, text, uuid, text, text, text, jsonb, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_aviso_texto(text, text, integer, integer, date) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_alvos(date, text, uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_renovar_automaticas(date) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_emitir_marco(date, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_rotina_diaria(date) FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION public.patrimonio_rotina_diaria(date) IS 'INTERNA. A rotina diária dos alertas do património (avança as renovações automáticas e emite os doze marcos para o sino, cada um isolado). Só o postgres executa; o pg_cron chama-a às 01:30. Desde 20270133000000.';
COMMENT ON FUNCTION public.patrimonio_alvos(date, text, uuid) IS 'INTERNA. Os alvos de cada marco dos alertas do património: a única definição do que está a vencer, lida pela rotina e pelo ecrã. Desde 20270133000000.';

-- ------------------------------------------------------------------------------------------------ 3. a leitura do ecrã
-- Os alertas em vigor da organização, para a faixa dos Ativos: só as famílias que o utilizador pode ver (licenças com ativos.licencas.view, viaturas com fleet.view, ativos com ativos.view),
-- nunca custos, fornecedores nem contactos, e nunca quem saiu (tem a sua faixa). No máximo 200, os mais próximos primeiro.
CREATE FUNCTION public.rpc_patrimonio_alertas(p_organization_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid  uuid := auth.uid();
  v_hoje date := public.ativos_hoje();
  v_lic  boolean;
  v_via  boolean;
  v_ati  boolean;
  v_res  jsonb;
BEGIN
  IF v_uid IS NULL OR p_organization_id IS NULL THEN
    RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501', DETAIL = 'Não tem permissão para ver os alertas do património.';
  END IF;
  v_lic := public.patrimonio_pode(p_organization_id, 'ativos.licencas.view');
  v_via := public.fn_fleet_can(p_organization_id, 'fleet.view');
  v_ati := public.patrimonio_pode(p_organization_id, 'ativos.view');
  IF NOT (v_lic OR v_via OR v_ati) THEN
    RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501', DETAIL = 'Não tem permissão para ver os alertas do património.';
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object('alvo_tipo', x.alvo_tipo, 'alvo_id', x.alvo_id, 'marco', x.marco, 'referencia', x.referencia, 'dias', x.dias, 'n', x.n, 'nome', x.nome)
                           ORDER BY x.dias NULLS LAST, x.nome, x.alvo_id), '[]'::jsonb)
    INTO v_res
    FROM (SELECT m.marco, a.alvo_tipo, a.alvo_id, a.referencia, a.dias, a.n, a.nome
            FROM unnest(ARRAY['renovacao_atrasada', 'renovacao_15', 'renovacao_60', 'lugares_livres_30', 'viatura_fim_30', 'viatura_fim_90', 'inspecao_30', 'seguro_30', 'revisao_30', 'garantia_30']) AS m(marco)
           CROSS JOIN LATERAL public.patrimonio_alvos(v_hoje, m.marco, p_organization_id) a
           WHERE (a.alvo_tipo = 'licenca' AND v_lic) OR (a.alvo_tipo = 'viatura' AND v_via) OR (a.alvo_tipo = 'ativo' AND v_ati)
           ORDER BY a.dias NULLS LAST, a.nome, a.alvo_id
           LIMIT 200) x;

  RETURN jsonb_build_object('hoje', v_hoje, 'alertas', v_res);
END
$$;

REVOKE ALL ON FUNCTION public.rpc_patrimonio_alertas(uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_patrimonio_alertas(uuid) TO authenticated;
COMMENT ON FUNCTION public.rpc_patrimonio_alertas(uuid) IS 'Os alertas do património em vigor numa organização (renovações, lugares por usar, contratos, inspeções, seguros, revisões e garantias), só das famílias que o utilizador pode ver e sem custos. Desde 20270133000000.';

-- ------------------------------------------------------------------------------------------------ 4. a tarefa diária (uma só vez: pára se já existir)
DO $agendar$
BEGIN
  IF EXISTS (SELECT 1 FROM cron.job j WHERE j.jobname = 'patrimonio-rotina-diaria') THEN
    RAISE EXCEPTION USING MESSAGE = 'AL08: a tarefa patrimonio-rotina-diaria ja existe (nao se refaz)';
  END IF;
  PERFORM cron.schedule(
    'patrimonio-rotina-diaria',
    '30 1 * * *',
    $cron$SELECT public.patrimonio_rotina_diaria()$cron$
  );
END
$agendar$;

-- ------------------------------------------------------------------------------------------------ conferir (nada de escrever dados: só se lê e se prova)
DO $conferir$
DECLARE
  v_n     integer;
  v_f     text;
  v_m     text;
  v_oid   oid;
  v_papel text;
  v_def   text;
BEGIN
  -- AL20 A tabela: RLS ligada e FORCE, nenhum direito a anon, authenticated nem service_role (o pg_default_acl dá ALL aos três), nenhuma política, e a CHECK do estado a recusar um inventado.
  SELECT count(*) INTO v_n FROM pg_class c WHERE c.oid = 'public.patrimonio_aviso'::regclass AND c.relrowsecurity AND c.relforcerowsecurity;
  IF v_n <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'AL20: patrimonio_aviso tem de ter RLS ligada e FORCE';
  END IF;
  FOREACH v_papel IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF has_table_privilege(v_papel, 'public.patrimonio_aviso'::regclass, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') THEN
      RAISE EXCEPTION USING MESSAGE = 'AL20: patrimonio_aviso ficou acessivel a ' || v_papel;
    END IF;
  END LOOP;
  SELECT count(*) INTO v_n FROM pg_policies pol WHERE pol.schemaname::text = 'public' AND pol.tablename::text = 'patrimonio_aviso';
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'AL20: patrimonio_aviso nao devia ter politicas: ' || v_n::text;
  END IF;
  BEGIN
    INSERT INTO public.patrimonio_aviso (organization_id, alvo_tipo, alvo_id, marco, referencia, destinatario_user_id, estado)
    VALUES (gen_random_uuid(), 'licenca', gen_random_uuid(), 'renovacao_60', DATE '2026-12-01', gen_random_uuid(), 'xpto');
    RAISE EXCEPTION USING MESSAGE = 'AL20: a tabela aceitou um estado inventado';
  EXCEPTION WHEN check_violation THEN NULL;
  END;

  -- AL21 As funções internas não se chamam de fora: nenhuma é executável por anon, authenticated nem service_role. A RPC do ecrã só por authenticated.
  FOREACH v_f IN ARRAY ARRAY['public.patrimonio_perms_do_marco(text)', 'public.patrimonio_destinatarios(uuid[], text[])',
                             'public.patrimonio_notificar(uuid, uuid, text, text, uuid, text, text, text, jsonb, text)', 'public.patrimonio_aviso_texto(text, text, integer, integer, date)',
                             'public.patrimonio_alvos(date, text, uuid)', 'public.patrimonio_renovar_automaticas(date)', 'public.patrimonio_emitir_marco(date, text)',
                             'public.patrimonio_rotina_diaria(date)'] LOOP
    v_oid := to_regprocedure(v_f);
    IF v_oid IS NULL THEN
      RAISE EXCEPTION USING MESSAGE = 'AL21: falta a funcao ' || v_f;
    END IF;
    FOREACH v_papel IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF has_function_privilege(v_papel, v_oid, 'EXECUTE') THEN
        RAISE EXCEPTION USING MESSAGE = 'AL21: a funcao interna ' || v_f || ' ficou executavel por ' || v_papel;
      END IF;
    END LOOP;
  END LOOP;
  SELECT count(*) INTO v_n FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname::text = 'rpc_patrimonio_alertas'
     AND p.prosecdef AND 'search_path=""' = ANY (p.proconfig)
     AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
     AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE');
  IF v_n <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'AL21: rpc_patrimonio_alertas tem de ser SECURITY DEFINER, com search_path vazio, so de authenticated';
  END IF;
  -- E uma só função de cada nome (nunca duas versões).
  IF to_regprocedure('public.rpc_patrimonio_alertas(uuid)') IS NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'AL21: falta a funcao public.rpc_patrimonio_alertas(uuid)';
  END IF;
  FOREACH v_f IN ARRAY ARRAY['patrimonio_perms_do_marco', 'patrimonio_destinatarios', 'patrimonio_notificar', 'patrimonio_aviso_texto', 'patrimonio_alvos', 'patrimonio_renovar_automaticas',
                             'patrimonio_emitir_marco', 'patrimonio_rotina_diaria', 'rpc_patrimonio_alertas'] LOOP
    SELECT count(*) INTO v_n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname::text = v_f;
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'AL21: ' || v_f || ' existe ' || v_n::text || ' vezes (esperado 1)';
    END IF;
  END LOOP;

  -- AL22 A tarefa: uma só, ativa, às 01:30, com a rotina como comando.
  SELECT count(*) INTO v_n FROM cron.job j WHERE j.jobname = 'patrimonio-rotina-diaria' AND j.schedule = '30 1 * * *' AND j.active AND j.command LIKE '%patrimonio_rotina_diaria()%';
  IF v_n <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'AL22: a tarefa patrimonio-rotina-diaria nao ficou agendada as 01:30 (encontradas ' || v_n::text || ')';
  END IF;

  -- AL23 O histórico das licenças aceita a renovação automática e continua a conhecer os tipos das linhas.
  SELECT pg_get_constraintdef(k.oid) INTO v_def FROM pg_constraint k WHERE k.conrelid = 'public.patrimonio_eventos'::regclass AND k.conname::text = 'patrimonio_eventos_tipo';
  IF v_def IS NULL OR position('licenca_renovada' IN v_def) = 0 OR position('linha_aparelho_alterado' IN v_def) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'AL23: patrimonio_eventos_tipo nao ficou com licenca_renovada e os tipos das linhas';
  END IF;
  -- As quatro CHECK do histórico (tipos, dono do evento, campos e um só dono) continuam todas lá.
  SELECT count(*) INTO v_n FROM pg_constraint k WHERE k.conrelid = 'public.patrimonio_eventos'::regclass AND k.contype::text = 'c';
  IF v_n <> 4 THEN
    RAISE EXCEPTION USING MESSAGE = 'AL23: as CHECK de patrimonio_eventos ficaram em ' || v_n::text || ' de 4';
  END IF;

  -- AL24 A escolha dos alvos de cada marco, só a ler (apanha erros de tipo e de coluna que um teste de texto não vê), o texto e as permissões de cada marco.
  FOREACH v_m IN ARRAY ARRAY['renovacao_60', 'renovacao_15', 'renovacao_atrasada', 'lugares_livres_30', 'viatura_fim_90', 'viatura_fim_30', 'inspecao_30', 'seguro_30', 'revisao_30',
                             'garantia_30', 'inativo_com_itens', 'inativo_semanal'] LOOP
    PERFORM count(*) FROM public.patrimonio_alvos(public.ativos_hoje(), v_m, NULL);
    IF public.patrimonio_perms_do_marco(v_m) IS NULL THEN
      RAISE EXCEPTION USING MESSAGE = 'AL24: o marco ' || v_m || ' nao tem permissoes';
    END IF;
    IF public.patrimonio_aviso_texto(v_m, 'Teste', 5, 2, DATE '2026-12-01') ->> 'titulo' IS NULL THEN
      RAISE EXCEPTION USING MESSAGE = 'AL24: o marco ' || v_m || ' nao tem texto';
    END IF;
  END LOOP;
  IF public.patrimonio_perms_do_marco('marco_inventado') IS NOT NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'AL24: um marco inventado tem permissoes';
  END IF;

  -- AL25 Sem sessão (auth.uid() nulo) a RPC do ecrã recusa com 42501 antes de ler o que quer que seja.
  BEGIN
    PERFORM public.rpc_patrimonio_alertas(gen_random_uuid());
    RAISE EXCEPTION USING MESSAGE = 'AL25: rpc_patrimonio_alertas aceitou um pedido sem sessao';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END
$conferir$;

NOTIFY pgrst, 'reload schema';

COMMIT;
