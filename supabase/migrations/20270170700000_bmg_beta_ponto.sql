-- ==============================================================================
-- 20270170700000 — BMG Beta: picagem de ponto com localização nas quatro empresas (23/12/2026)
-- ==============================================================================
-- 1. Cada colaborador marca a sua entrada e a sua saída no telemóvel. A hora é sempre a do servidor, a ordem é verificada (não há duas
--    entradas seguidas) e a posição só se lê no momento de picar. Sem posição também se pica: fica dito que não a trazia.
-- 2. Quem se esqueceu da saída diz a que horas saiu. Fica à vista que a hora foi indicada depois.
-- 3. Quem tem a permissão hr.assiduidade.view na BMG Services vê quem está a trabalhar, onde, quem está atrasado e quem não marcou a
--    saída, nas quatro empresas; quem a tem só numa subempresa vê essa. Este ecrã mostra o sítio mais perto e a distância, nunca
--    coordenadas (na tabela do RH, as coordenadas continuam a ler-se com as permissões que o RH já tinha).
-- As picagens são as do RH (pessoas_picagens), com as horas calculadas pela função do RH. Não há tabela nova nem se muda nada do RH.
-- Não apaga nem altera dados.
-- SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_beta_tarefas') IS NULL OR to_regprocedure('public.bmg_beta_distancia_m(numeric,numeric,numeric,numeric)') IS NULL THEN
    RAISE EXCEPTION 'G1: falta a operação da BMG Beta (20270168000000).';
  END IF;
  IF to_regclass('public.v_hr_picagens_em_vigor') IS NULL OR to_regprocedure('public.hr_picagens_consolidar(uuid,uuid,date)') IS NULL
     OR to_regclass('public.hr_locais_trabalho') IS NULL THEN
    RAISE EXCEPTION 'G2: falta a assiduidade do RH.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'pessoas_horario_planeado' AND column_name = 'corrige_horario_id') THEN
    RAISE EXCEPTION 'G3: falta a correção dos horários do RH (corrige_horario_id).';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. Peças internas (ninguém as chama de fora)
-- ==============================================================================

-- As empresas que se veem a partir de uma: a mãe vê-se a si e às filhas diretas; uma filha só a si. Fora da BMG Beta: nenhuma.
CREATE OR REPLACE FUNCTION public.bmg_beta_ponto_empresas(p_org uuid, OUT mae uuid, OUT empresas uuid[])
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_tipo text;
BEGIN
  empresas := '{}';
  -- o ponto anda com o RH da BMG Beta (módulo bmg_rh)
  IF p_org IS NULL OR NOT public.org_modulo_ativo(p_org, 'bmg_rh') THEN RETURN; END IF;
  SELECT op.tipo_negocio INTO v_tipo FROM public.org_perfil op WHERE op.organization_id = p_org;
  IF v_tipo = 'gestao_fm' THEN
    mae := p_org;
    empresas := ARRAY(SELECT p_org UNION SELECT h.child_org_id FROM public.anew_hierarchy h
                        JOIN public.org_perfil op ON op.organization_id = h.child_org_id AND op.tipo_negocio IN ('limpeza', 'manutencao', 'concierge')
                       WHERE h.parent_org_id = p_org AND lower(h.relationship_type) = 'parent_of');
  ELSIF v_tipo IN ('limpeza', 'manutencao', 'concierge') THEN
    empresas := ARRAY[p_org];
    SELECT h.parent_org_id INTO mae
      FROM public.anew_hierarchy h JOIN public.org_perfil op ON op.organization_id = h.parent_org_id AND op.tipo_negocio = 'gestao_fm'
     WHERE h.child_org_id = p_org AND lower(h.relationship_type) = 'parent_of'
     LIMIT 1;
  END IF;
END;
$function$;

-- A minha ficha: primeiro na empresa onde estou, depois nas filhas. Só com a ligação da conta ativa e a ficha por arquivar.
CREATE OR REPLACE FUNCTION public.bmg_beta_ponto_eu(p_org uuid, OUT pessoa uuid, OUT empresa uuid, OUT nome text, OUT empresa_nome text, OUT mae uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_empresas uuid[];
BEGIN
  IF (SELECT auth.uid()) IS NULL OR NOT public.bmg_beta_membro(p_org) THEN
    RAISE EXCEPTION 'BMS104: tem de entrar na Olyvia com a conta desta empresa.' USING ERRCODE = '42501';
  END IF;
  SELECT e.mae, e.empresas INTO mae, v_empresas FROM public.bmg_beta_ponto_empresas(p_org) e;
  SELECT p.id, p.organization_id, p.nome_completo, o.name INTO pessoa, empresa, nome, empresa_nome
    FROM public.pessoas_contas pc
    JOIN public.anew_users u ON u.id = pc.anew_user_id AND u.deleted_at IS NULL
    JOIN public.pessoas p ON p.id = pc.pessoa_id AND p.deleted_at IS NULL AND p.estado_registo = 'activo'
    JOIN public.anew_organizations o ON o.id = p.organization_id
   WHERE u.auth_user_id = (SELECT auth.uid()) AND pc.estado = 'activa' AND pc.revogada_em IS NULL AND p.organization_id = ANY (v_empresas)
   ORDER BY (p.organization_id = p_org) DESC, p.organization_id
   LIMIT 1;
END;
$function$;

CREATE OR REPLACE FUNCTION public.bmg_beta_ponto_fuso(p_org uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT coalesce((SELECT nullif(btrim(s.timezone), '') FROM public.schedule_settings s WHERE s.organization_id = p_org LIMIT 1), 'Europe/Lisbon')
$function$;

-- O horário de um dia, como o RH o tem: uma exceção desse dia vale mais do que a regra da semana; o que foi corrigido já não conta.
CREATE OR REPLACE FUNCTION public.bmg_beta_ponto_turnos(p_pessoa uuid, p_empresa uuid, p_dia date)
RETURNS TABLE (id uuid, inicio time, fim time) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  WITH vivos AS (
    SELECT hp.id, hp.data, hp.dia_semana, hp.nao_trabalha, hp.hora_inicio, hp.hora_fim
      FROM public.pessoas_horario_planeado hp
     WHERE hp.pessoa_id = p_pessoa AND hp.organization_id = p_empresa AND hp.deleted_at IS NULL
       AND (hp.data = p_dia OR (hp.dia_semana = extract(dow FROM p_dia)::int
                                AND (hp.valido_de IS NULL OR hp.valido_de <= p_dia) AND (hp.valido_ate IS NULL OR hp.valido_ate >= p_dia)))
       AND NOT EXISTS (SELECT 1 FROM public.pessoas_horario_planeado c WHERE c.corrige_horario_id = hp.id AND c.deleted_at IS NULL)
  )
  SELECT v.id, v.hora_inicio, v.hora_fim
    FROM vivos v
   WHERE NOT v.nao_trabalha AND ((v.data IS NOT NULL) = EXISTS (SELECT 1 FROM vivos x WHERE x.data IS NOT NULL))
   ORDER BY v.hora_inicio
$function$;

-- O sítio conhecido mais perto (local de trabalho do RH ou edifício), até p_max metros. Sem posição, ou sem nada perto: nulo.
-- Primeiro um quadrado à volta da posição (contas simples), e só a quem fica lá dentro se mede a distância certa.
CREATE OR REPLACE FUNCTION public.bmg_beta_ponto_sitio(p_empresa uuid, p_mae uuid, p_lat numeric, p_lng numeric, p_max integer)
RETURNS json LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT json_build_object('nome', s.nome, 'distancia_m', s.d)
    FROM (SELECT x.nome, public.bmg_beta_distancia_m(p_lat, p_lng, x.lat, x.lng) AS d
            FROM (SELECT l.nome, l.latitude AS lat, l.longitude AS lng FROM public.hr_locais_trabalho l
                   WHERE l.organization_id IN (p_empresa, p_mae) AND l.deleted_at IS NULL AND l.activo
                  UNION ALL
                  SELECT e.nome, e.latitude, e.longitude FROM public.bmg_beta_edificios e
                   WHERE e.organization_id = p_mae AND e.deleted_at IS NULL) x
           WHERE x.lat BETWEEN p_lat - p_max / 111000.0 AND p_lat + p_max / 111000.0
             AND x.lng BETWEEN p_lng - p_max / (111000.0 * greatest(cos(radians(p_lat::float8)), 0.1)::numeric)
                           AND p_lng + p_max / (111000.0 * greatest(cos(radians(p_lat::float8)), 0.1)::numeric)
          OFFSET 0) s
   WHERE p_lat IS NOT NULL AND p_lng IS NOT NULL AND s.d <= p_max
   ORDER BY s.d, s.nome
   LIMIT 1
$function$;

-- Escreve uma picagem do RH e refaz as horas dos dias em que ela mexe (num turno que passa a meia-noite são dois: p_par é a outra ponta).
-- Se o RH recusar essas horas (já lá há um intervalo validado, ou uma falta), a picagem fica na mesma: ninguém deixa de poder sair.
-- Devolve se as horas ficaram certas: quando não ficam, o ecrã di-lo.
CREATE OR REPLACE FUNCTION public.bmg_beta_ponto_escrever(p_pessoa uuid, p_empresa uuid, p_sentido text, p_momento timestamptz,
  p_lat numeric, p_lng numeric, p_precisao integer, p_origem text, p_par timestamptz)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_fuso text := public.bmg_beta_ponto_fuso(p_empresa);
  v_dia  date := (p_momento AT TIME ZONE v_fuso)::date;
  v_hora time := (p_momento AT TIME ZONE v_fuso)::time;
  v_u    uuid;
  v_certas boolean := true;
  v_d    date;
BEGIN
  SELECT u.id INTO v_u FROM public.anew_users u WHERE u.auth_user_id = (SELECT auth.uid()) AND u.deleted_at IS NULL LIMIT 1;
  INSERT INTO public.pessoas_picagens (pessoa_id, organization_id, momento, data_local, hora_local, sentido, planeado_id, origem,
                                       latitude, longitude, precisao_metros, registado_por_anew_user_id, registado_por_pessoa_id, created_by)
  VALUES (p_pessoa, p_empresa, p_momento, v_dia, v_hora, p_sentido,
          (SELECT t.id FROM public.bmg_beta_ponto_turnos(p_pessoa, p_empresa, v_dia) t WHERE v_hora >= t.inicio AND v_hora < t.fim ORDER BY t.inicio LIMIT 1),
          p_origem, p_lat, p_lng, p_precisao, v_u, public.hr_pessoa_do_utilizador((SELECT auth.uid()), p_empresa), v_u);
  FOR v_d IN SELECT DISTINCT x FROM unnest(ARRAY[v_dia, (p_par AT TIME ZONE v_fuso)::date]) x WHERE x IS NOT NULL ORDER BY x LOOP
    BEGIN
      PERFORM public.hr_picagens_consolidar(p_pessoa, p_empresa, v_d);
    EXCEPTION WHEN raise_exception OR check_violation OR unique_violation OR exclusion_violation THEN
      v_certas := false;
      RAISE WARNING 'Ponto: a picagem ficou, mas as horas de % estão por acertar no RH: %', v_d, SQLERRM;
    END;
  END LOOP;
  RETURN v_certas;
END;
$function$;

REVOKE ALL ON FUNCTION public.bmg_beta_ponto_empresas(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_beta_ponto_eu(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_beta_ponto_fuso(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_beta_ponto_turnos(uuid, uuid, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_beta_ponto_sitio(uuid, uuid, numeric, numeric, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_beta_ponto_escrever(uuid, uuid, text, timestamptz, numeric, numeric, integer, text, timestamptz) FROM PUBLIC, anon, authenticated;

-- ==============================================================================
-- 2. O meu ponto
-- ==============================================================================

-- A minha ficha, o horário de hoje e as minhas picagens dos últimos 14 dias. Sem ficha ligada à conta: pessoa nula.
CREATE OR REPLACE FUNCTION public.bmg_beta_ponto_meu(p_org uuid)
RETURNS json LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  eu     record;
  v_hoje date;
BEGIN
  SELECT * INTO eu FROM public.bmg_beta_ponto_eu(p_org);
  IF eu.pessoa IS NULL THEN
    RETURN json_build_object('agora', now(), 'pessoa', NULL, 'turnos', '[]'::json, 'picagens', '[]'::json);
  END IF;
  v_hoje := (now() AT TIME ZONE public.bmg_beta_ponto_fuso(eu.empresa))::date;
  RETURN json_build_object(
    'agora', now(),
    'pessoa', json_build_object('id', eu.pessoa, 'nome', eu.nome, 'empresa_id', eu.empresa, 'empresa_nome', eu.empresa_nome),
    'turnos', coalesce((SELECT json_agg(json_build_object('inicio', to_char(t.inicio, 'HH24:MI'), 'fim', to_char(t.fim, 'HH24:MI')) ORDER BY t.inicio)
                          FROM public.bmg_beta_ponto_turnos(eu.pessoa, eu.empresa, v_hoje) t), '[]'::json),
    'picagens', coalesce((SELECT json_agg(json_build_object('id', p.id, 'momento', p.momento, 'sentido', p.sentido,
                                            'depois', p.created_at - p.momento > interval '5 minutes',
                                            'com_posicao', p.latitude IS NOT NULL,
                                            'sitio', public.bmg_beta_ponto_sitio(eu.empresa, eu.mae, p.latitude, p.longitude, 200)) ORDER BY p.momento)
                            FROM public.v_hr_picagens_em_vigor p
                           WHERE p.pessoa_id = eu.pessoa AND p.organization_id = eu.empresa AND p.data_local >= v_hoje - 14), '[]'::json));
END;
$function$;

-- Picar. A hora é a do servidor. p_momento só serve para dizer a que horas se saiu, quando a saída ficou por marcar.
-- BMS601 já tem a entrada marcada · BMS602 não tem entrada por fechar · BMS603 a hora não pode ser · BMS604 conta sem ficha · BMS605 passaram horas a mais.
CREATE OR REPLACE FUNCTION public.bmg_beta_ponto_picar(p_org uuid, p_sentido text, p_lat numeric DEFAULT NULL, p_lng numeric DEFAULT NULL,
  p_precisao integer DEFAULT NULL, p_momento timestamptz DEFAULT NULL)
RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  eu        record;
  u         record;
  v_agora   timestamptz;
  v_momento timestamptz;
  v_fuso    text;
  v_aberta  boolean;
  v_ok_pos  boolean;
  v_certas  boolean;
BEGIN
  IF p_sentido IS NULL OR p_sentido NOT IN ('entrada', 'saida') THEN
    RAISE EXCEPTION 'BMS603: marca-se uma entrada ou uma saída.' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO eu FROM public.bmg_beta_ponto_eu(p_org);
  IF eu.pessoa IS NULL THEN
    RAISE EXCEPTION 'BMS604: a tua conta ainda não está ligada a uma ficha de colaborador. Pede à empresa para a ligar.' USING ERRCODE = '42501';
  END IF;
  -- dois toques seguidos não fazem duas picagens
  PERFORM pg_advisory_xact_lock(hashtext('bmg_beta_ponto:' || eu.pessoa::text));
  v_agora := clock_timestamp();
  v_fuso := public.bmg_beta_ponto_fuso(eu.empresa);

  SELECT p.momento, p.sentido INTO u FROM public.v_hr_picagens_em_vigor p
   WHERE p.pessoa_id = eu.pessoa AND p.organization_id = eu.empresa AND p.momento <= v_agora
   ORDER BY p.momento DESC, p.sentido DESC LIMIT 1;
  v_aberta := coalesce(u.sentido = 'entrada', false);

  IF p_sentido = 'entrada' THEN
    IF p_momento IS NOT NULL THEN
      RAISE EXCEPTION 'BMS603: a entrada marca-se à hora a que chegas.' USING ERRCODE = '23514';
    END IF;
    IF v_aberta AND u.momento > v_agora - interval '16 hours' THEN
      RAISE EXCEPTION 'BMS601: já tens a entrada marcada às %.', to_char(u.momento AT TIME ZONE v_fuso, 'HH24:MI') USING ERRCODE = '23514';
    END IF;
    v_momento := v_agora;
  ELSE
    IF NOT v_aberta THEN
      RAISE EXCEPTION 'BMS602: não tens nenhuma entrada por fechar.' USING ERRCODE = '23514';
    END IF;
    IF p_momento IS NULL AND u.momento <= v_agora - interval '16 hours' THEN
      RAISE EXCEPTION 'BMS605: a entrada já tem mais de 16 horas. Diz a que horas saíste.' USING ERRCODE = '23514';
    END IF;
    v_momento := coalesce(p_momento, v_agora);
    IF v_momento <= u.momento OR v_momento > v_agora OR v_momento > u.momento + interval '16 hours' THEN
      RAISE EXCEPTION 'BMS603: a saída tem de ser depois da entrada, até 16 horas, e não pode ser no futuro.' USING ERRCODE = '23514';
    END IF;
  END IF;

  -- uma posição só diz respeito a agora; o que vier estragado conta como «sem posição»
  v_ok_pos := p_momento IS NULL AND p_lat BETWEEN -90 AND 90 AND p_lng BETWEEN -180 AND 180;
  v_certas := public.bmg_beta_ponto_escrever(eu.pessoa, eu.empresa, p_sentido, v_momento,
    CASE WHEN v_ok_pos THEN p_lat END, CASE WHEN v_ok_pos THEN p_lng END, CASE WHEN v_ok_pos AND p_precisao BETWEEN 0 AND 100000 THEN p_precisao END,
    'app', CASE WHEN p_sentido = 'saida' THEN u.momento END);
  RETURN (public.bmg_beta_ponto_meu(p_org)::jsonb || jsonb_build_object('horas_por_acertar', NOT v_certas))::json;
END;
$function$;

-- ==============================================================================
-- 3. A equipa
-- ==============================================================================

-- O dia de cada colaborador. Vê: o administrador, quem tem hr.assiduidade.view na BMG Services (as quatro empresas) e quem a tem na
-- empresa da pessoa. Ser da equipa da BMG Services não chega: são dados de pessoas. Nunca devolve coordenadas. `pode_acertar`: hr.assiduidade.picar.outros nessa empresa, ou administrador.
CREATE OR REPLACE FUNCTION public.bmg_beta_ponto_equipa(p_org uuid, p_dia date DEFAULT NULL)
RETURNS json LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_uid      uuid := (SELECT auth.uid());
  v_mae      uuid;
  v_empresas uuid[];
  v_ve       uuid[];
  v_acerta   uuid[];
  v_admin    boolean;
  v_dia      date;
BEGIN
  IF v_uid IS NULL OR NOT public.bmg_beta_membro(p_org) THEN
    RAISE EXCEPTION 'BMS104: tem de entrar na Olyvia com a conta desta empresa.' USING ERRCODE = '42501';
  END IF;
  SELECT e.mae, e.empresas INTO v_mae, v_empresas FROM public.bmg_beta_ponto_empresas(p_org) e;
  v_admin := public.is_system_admin_user(v_uid);
  v_ve := ARRAY(SELECT x FROM unnest(v_empresas) x
                 WHERE v_admin OR (v_mae IS NOT NULL AND public.has_anew_permission_in_org(v_uid, 'hr.assiduidade.view', v_mae))
                    OR public.has_anew_permission_in_org(v_uid, 'hr.assiduidade.view', x));
  v_acerta := ARRAY(SELECT x FROM unnest(v_ve) x WHERE v_admin OR public.has_anew_permission_in_org(v_uid, 'hr.assiduidade.picar.outros', x));
  v_dia := coalesce(p_dia, (now() AT TIME ZONE 'Europe/Lisbon')::date);

  RETURN json_build_object('agora', now(), 'dia', v_dia, 'pode_ver', cardinality(v_ve) > 0, 'pessoas', coalesce((
    SELECT json_agg(json_build_object(
             'pessoa_id', p.id, 'nome', p.nome_completo, 'empresa_id', p.organization_id, 'empresa_nome', o.name,
             'cargo', coalesce(c.nome, p.cargo), 'telefone', p.telefone_trabalho,
             'tem_conta', EXISTS (SELECT 1 FROM public.pessoas_contas pc WHERE pc.pessoa_id = p.id AND pc.estado = 'activa' AND pc.revogada_em IS NULL),
             'pode_acertar', p.organization_id = ANY (v_acerta),
             'ausente', coalesce((SELECT sum(d.fraccao_dia) >= 1 FROM public.pessoas_ausencias_dias d WHERE d.pessoa_id = p.id AND d.data = v_dia AND d.estado = 'aprovado'), false),
             'turnos', coalesce((SELECT json_agg(json_build_object('inicio', to_char(t.inicio, 'HH24:MI'), 'fim', to_char(t.fim, 'HH24:MI')) ORDER BY t.inicio)
                                   FROM public.bmg_beta_ponto_turnos(p.id, p.organization_id, v_dia) t), '[]'::json),
             'primeira_tarefa', (SELECT min(x.inicio_previsto) FROM public.bmg_beta_tarefas x
                                  WHERE x.tecnico_pessoa_id = p.id AND x.deleted_at IS NULL AND x.estado IN ('atribuida', 'em_curso', 'concluida')
                                    AND x.inicio_previsto >= (v_dia::timestamp AT TIME ZONE 'Europe/Lisbon') AND x.inicio_previsto < ((v_dia + 1)::timestamp AT TIME ZONE 'Europe/Lisbon')),
             -- a véspera vem junta (um turno da noite entra num dia e sai no outro), e hoje também a entrada que ficou aberta há mais dias
             'picagens', coalesce((SELECT json_agg(json_build_object('id', q.id, 'momento', q.momento, 'sentido', q.sentido,
                                             'depois', q.created_at - q.momento > interval '5 minutes', 'com_posicao', q.latitude IS NOT NULL,
                                             'sitio', public.bmg_beta_ponto_sitio(p.organization_id, v_mae, q.latitude, q.longitude, 5000)) ORDER BY q.momento)
                                     FROM public.v_hr_picagens_em_vigor q
                                    WHERE q.pessoa_id = p.id AND q.organization_id = p.organization_id AND q.data_local BETWEEN v_dia - 31 AND v_dia + 1
                                      AND (q.data_local >= v_dia - 1 OR (q.sentido = 'entrada' AND v_dia >= (now() AT TIME ZONE 'Europe/Lisbon')::date
                                           AND NOT EXISTS (SELECT 1 FROM public.v_hr_picagens_em_vigor z WHERE z.pessoa_id = q.pessoa_id AND z.momento > q.momento)))), '[]'::json))
             ORDER BY o.name, p.nome_completo)
      FROM public.pessoas p
      JOIN public.anew_organizations o ON o.id = p.organization_id
      LEFT JOIN public.hr_cargos c ON c.id = public.fn_rh_pessoa_cargo_vigente(p.id) AND c.organization_id = p.organization_id
     WHERE p.organization_id = ANY (v_ve) AND p.deleted_at IS NULL AND p.estado_registo = 'activo'
       -- os técnicos de fora sem conta não picam o ponto: não contam como quem falta
       AND NOT (EXISTS (SELECT 1 FROM public.pessoas_vinculos w WHERE w.pessoa_id = p.id AND w.organization_id = p.organization_id AND w.tipo_contrato = 'prestacao_servicos' AND w.estado = 'activo' AND w.deleted_at IS NULL)
                AND NOT EXISTS (SELECT 1 FROM public.pessoas_contas pc WHERE pc.pessoa_id = p.id AND pc.estado = 'activa' AND pc.revogada_em IS NULL))), '[]'::json));
END;
$function$;

-- A empresa marca o que ficou por marcar a um colaborador. Fica escrito quem o fez (origem «manual_rh»). Para um período que falta
-- inteiro, marca-se primeiro a entrada e depois a saída.
CREATE OR REPLACE FUNCTION public.bmg_beta_ponto_acertar(p_org uuid, p_pessoa uuid, p_sentido text, p_momento timestamptz)
RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_uid     uuid := (SELECT auth.uid());
  v_empresa uuid;
  a         record;
  d         record;
  v_certas  boolean;
BEGIN
  IF v_uid IS NULL OR NOT public.bmg_beta_membro(p_org) THEN
    RAISE EXCEPTION 'BMS104: tem de entrar na Olyvia com a conta desta empresa.' USING ERRCODE = '42501';
  END IF;
  SELECT p.organization_id INTO v_empresa FROM public.pessoas p
   WHERE p.id = p_pessoa AND p.deleted_at IS NULL AND p.estado_registo = 'activo'
     AND p.organization_id = ANY ((SELECT e.empresas FROM public.bmg_beta_ponto_empresas(p_org) e)::uuid[]);
  IF v_empresa IS NULL OR NOT (public.is_system_admin_user(v_uid) OR public.has_anew_permission_in_org(v_uid, 'hr.assiduidade.picar.outros', v_empresa)) THEN
    RAISE EXCEPTION 'BMS104: não tens permissão para marcar o ponto desta pessoa.' USING ERRCODE = '42501';
  END IF;
  IF p_sentido IS NULL OR p_sentido NOT IN ('entrada', 'saida') OR p_momento IS NULL OR p_momento > now() OR p_momento < now() - interval '31 days' THEN
    RAISE EXCEPTION 'BMS603: escolhe uma hora que já passou, até há 31 dias.' USING ERRCODE = '23514';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('bmg_beta_ponto:' || p_pessoa::text));
  SELECT q.momento, q.sentido INTO a FROM public.v_hr_picagens_em_vigor q
   WHERE q.pessoa_id = p_pessoa AND q.organization_id = v_empresa AND q.momento <= p_momento ORDER BY q.momento DESC LIMIT 1;
  SELECT q.momento, q.sentido INTO d FROM public.v_hr_picagens_em_vigor q
   WHERE q.pessoa_id = p_pessoa AND q.organization_id = v_empresa AND q.momento > p_momento ORDER BY q.momento LIMIT 1;
  IF p_sentido = 'saida' THEN
    IF a.sentido IS DISTINCT FROM 'entrada' OR p_momento <= a.momento OR p_momento > a.momento + interval '16 hours' OR d.sentido IS NOT DISTINCT FROM 'saida' THEN
      RAISE EXCEPTION 'BMS602: a essa hora não há nenhuma entrada por fechar.' USING ERRCODE = '23514';
    END IF;
  ELSIF (a.sentido IS NOT DISTINCT FROM 'entrada' AND a.momento > p_momento - interval '16 hours') OR (d.sentido IS NOT DISTINCT FROM 'entrada' AND d.momento < p_momento + interval '1 minute') THEN
    RAISE EXCEPTION 'BMS601: a essa hora já havia uma entrada marcada.' USING ERRCODE = '23514';
  END IF;
  v_certas := public.bmg_beta_ponto_escrever(p_pessoa, v_empresa, p_sentido, p_momento, NULL, NULL, NULL, 'manual_rh',
    CASE WHEN p_sentido = 'saida' THEN a.momento WHEN d.sentido = 'saida' AND d.momento <= p_momento + interval '16 hours' THEN d.momento END);
  RETURN json_build_object('horas_por_acertar', NOT v_certas);
END;
$function$;

REVOKE ALL ON FUNCTION public.bmg_beta_ponto_meu(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.bmg_beta_ponto_picar(uuid, text, numeric, numeric, integer, timestamptz) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.bmg_beta_ponto_equipa(uuid, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.bmg_beta_ponto_acertar(uuid, uuid, text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bmg_beta_ponto_meu(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_beta_ponto_picar(uuid, text, numeric, numeric, integer, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_beta_ponto_equipa(uuid, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_beta_ponto_acertar(uuid, uuid, text, timestamptz) TO authenticated;

-- ==============================================================================
-- 4. Ensaio: pica, repete, sai, e desfaz tudo
-- ==============================================================================
DO $ensaio$
DECLARE
  v_org uuid; v_user uuid; v_u uuid; v_pessoa uuid; r json; v_ok boolean; v_n integer;
BEGIN
  SELECT m.organization_id, u.auth_user_id, u.id INTO v_org, v_user, v_u
    FROM public.org_perfil op JOIN public.anew_memberships m ON m.organization_id = op.organization_id AND m.status = 'active' AND m.role_is_client IS NOT TRUE
    JOIN public.anew_users u ON u.id = m.user_id AND u.deleted_at IS NULL AND u.auth_user_id IS NOT NULL
   WHERE op.tipo_negocio = 'gestao_fm' AND public.org_modulo_ativo(op.organization_id, 'bmg_rh')
     AND NOT EXISTS (SELECT 1 FROM public.pessoas_contas pc JOIN public.pessoas p ON p.id = pc.pessoa_id
                      WHERE pc.anew_user_id = u.id AND pc.estado = 'activa' AND EXISTS (SELECT 1 FROM public.v_hr_picagens_em_vigor q WHERE q.pessoa_id = p.id))
   LIMIT 1;
  IF v_user IS NULL THEN RAISE NOTICE 'Ensaio saltado: não há quem o faça na BMG Services.'; RETURN; END IF;
  BEGIN
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    r := public.bmg_beta_ponto_equipa(v_org);
    IF (r ->> 'pode_ver')::boolean IS DISTINCT FROM (public.is_system_admin_user(v_user) OR EXISTS (
         SELECT 1 FROM unnest((SELECT e.empresas FROM public.bmg_beta_ponto_empresas(v_org) e)) x WHERE public.has_anew_permission_in_org(v_user, 'hr.assiduidade.view', x))) THEN
      RAISE EXCEPTION 'E1: quem vê a equipa não bate certo com as permissões';
    END IF;
    IF r::text ~ 'latitude|longitude' THEN RAISE EXCEPTION 'E2: saíram coordenadas'; END IF;
    r := public.bmg_beta_ponto_meu(v_org);
    IF r ->> 'pessoa' IS NULL THEN
      -- sem ficha ligada não se pica
      v_ok := false;
      BEGIN PERFORM public.bmg_beta_ponto_picar(v_org, 'entrada'); EXCEPTION WHEN insufficient_privilege THEN v_ok := true; END;
      IF NOT v_ok THEN RAISE EXCEPTION 'E3: picou sem ficha'; END IF;
    ELSE
      v_ok := false;
      BEGIN PERFORM public.bmg_beta_ponto_picar(v_org, 'saida'); EXCEPTION WHEN check_violation THEN v_ok := true; END;
      IF NOT v_ok THEN RAISE EXCEPTION 'E4: saiu sem ter entrado'; END IF;
      r := public.bmg_beta_ponto_picar(v_org, 'entrada', 38.7, -9.1, 12);
      v_n := json_array_length(r -> 'picagens');
      IF v_n <> 1 OR (r #>> '{picagens,0,com_posicao}')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'E5: %', r; END IF;
      v_ok := false;
      BEGIN PERFORM public.bmg_beta_ponto_picar(v_org, 'entrada'); EXCEPTION WHEN check_violation THEN v_ok := true; END;
      IF NOT v_ok THEN RAISE EXCEPTION 'E6: duas entradas seguidas'; END IF;
      PERFORM pg_sleep(0.01);
      r := public.bmg_beta_ponto_picar(v_org, 'saida', 200, 0);
      IF json_array_length(r -> 'picagens') <> 2 OR (r #>> '{picagens,1,com_posicao}')::boolean IS NOT FALSE THEN RAISE EXCEPTION 'E7: %', r; END IF;
    END IF;
    RAISE EXCEPTION 'ENSAIO_OK';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'ENSAIO_OK' THEN RAISE; END IF;
  END;
  PERFORM set_config('request.jwt.claims', '', true);
END;
$ensaio$;

DO $verificar$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['bmg_beta_ponto_empresas','bmg_beta_ponto_eu','bmg_beta_ponto_fuso','bmg_beta_ponto_turnos','bmg_beta_ponto_sitio','bmg_beta_ponto_escrever'] LOOP
    IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                WHERE n.nspname = 'public' AND p.proname = f AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE'))) THEN
      RAISE EXCEPTION 'V1: % ficou aberta.', f;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname LIKE 'bmg\_beta\_ponto\_%' AND has_function_privilege('anon', p.oid, 'EXECUTE')) THEN
    RAISE EXCEPTION 'V2: há funções do ponto abertas a quem não entrou.';
  END IF;
END;
$verificar$;

NOTIFY pgrst, 'reload schema';
COMMIT;
