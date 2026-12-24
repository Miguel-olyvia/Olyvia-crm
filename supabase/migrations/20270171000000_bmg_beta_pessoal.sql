-- ==============================================================================
-- 20270171000000 — BMG Beta: os recursos humanos ligados ao terreno (23/12/2026)
-- ==============================================================================
-- 1. bmg_beta_pessoal(org): quem trabalha nas quatro empresas e o que falta a cada pessoa para receber serviços (função de técnico, conta,
--    ofícios, custo por hora, horário, zona). Diz se há ou não há; não mostra salários nem horários.
-- 2. bmg_beta_tecnico_acertar(pessoa, zona, ofícios): a zona e os ofícios de um técnico, com a permissão que o RH já pede para isso.
-- 3. bmg_beta_sem_quem_va(org): os serviços marcados cujo técnico, depois de os receber, ficou de férias ou saiu.
-- Não cria tabelas nem altera dados ao correr. Não mexe em nada do RH. SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regprocedure('public.bmg_beta_ponto_empresas(uuid)') IS NULL OR to_regprocedure('public.bmg_beta_ponto_turnos(uuid,uuid,date)') IS NULL THEN
    RAISE EXCEPTION 'G1: falta correr primeiro o «BMG 13».';
  END IF;
  IF to_regclass('public.bmg_beta_fornecedor_tecnicos') IS NULL THEN
    RAISE EXCEPTION 'G1: falta correr primeiro o «BMG 14».';
  END IF;
  IF to_regprocedure('public.bmg_beta_pessoal(uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'G2: esta migração já correu.';
  END IF;
  IF to_regprocedure('public.rh_guardar_oficios_pessoa(uuid,uuid,uuid[])') IS NULL OR to_regprocedure('public.fn_rh_oficios_efetivos(uuid,uuid)') IS NULL
     OR to_regclass('public.pessoas_ausencias_dias') IS NULL THEN
    RAISE EXCEPTION 'G3: faltam os ofícios ou as ausências do RH.';
  END IF;
END;
$guardas$;

-- As fichas são do RH: vê as quatro empresas quem tem hr.pessoas.view na BMG Services, e uma empresa quem a tem nela. Editar na BMG Services não
-- chega. `empresas` diz de quais se está a responder: das outras, o ecrã não pode dizer que não têm ninguém.
CREATE FUNCTION public.bmg_beta_pessoal(p_org uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_uid      uuid := (SELECT auth.uid());
  v_mae      uuid;
  v_empresas uuid[];
  v_tudo     boolean;
  v_hoje     date := (now() AT TIME ZONE 'Europe/Lisbon')::date;
BEGIN
  IF v_uid IS NULL OR p_org IS NULL OR NOT public.bmg_beta_membro(p_org) THEN
    RAISE EXCEPTION 'BMS104: sem permissão para ver as pessoas desta empresa.' USING ERRCODE = '42501';
  END IF;
  SELECT e.mae, e.empresas INTO v_mae, v_empresas FROM public.bmg_beta_ponto_empresas(p_org) e;
  v_tudo := public.is_system_admin_user(v_uid) OR (v_mae IS NOT NULL AND public.has_anew_permission_in_org(v_uid, 'hr.pessoas.view', v_mae));
  v_empresas := ARRAY(SELECT x FROM unnest(v_empresas) x WHERE v_tudo OR public.has_anew_permission_in_org(v_uid, 'hr.pessoas.view', x));

  RETURN jsonb_build_object('empresas', to_jsonb(v_empresas), 'pessoas', coalesce((
    SELECT jsonb_agg(jsonb_build_object(
             'id', p.id, 'nome', p.nome_completo, 'empresa_id', p.organization_id, 'empresa', o.name, 'na_mae', p.organization_id = v_mae,
             'cargo', coalesce(c.nome, p.cargo), 'cargo_tecnico', coalesce(c.tecnico_obra, false) AND c.deleted_at IS NULL, 'saida', p.data_saida,
             'recebe', p.organization_id IS DISTINCT FROM v_mae AND x.tecnica,
             'conta', EXISTS (SELECT 1 FROM public.pessoas_contas pc WHERE pc.pessoa_id = p.id AND pc.estado = 'activa'),
             'fornecedor', EXISTS (SELECT 1 FROM public.bmg_beta_fornecedor_tecnicos t WHERE t.pessoa_id = p.id AND t.estado = 'aprovado'),
             'oficios', coalesce((SELECT jsonb_agg(s.nome ORDER BY s.nome) FROM public.fn_rh_oficios_efetivos(p.organization_id, p.id) e JOIN public.ops_skill s ON s.id = e.skill_id), '[]'::jsonb),
             'oficios_da_funcao', coalesce((SELECT jsonb_agg(s.nome ORDER BY s.nome) FROM public.fn_rh_oficios_efetivos(p.organization_id, p.id) e JOIN public.ops_skill s ON s.id = e.skill_id WHERE e.origem = 'cargo'), '[]'::jsonb),
             'zona', p.local_trabalho, 'telefone', p.telefone_trabalho, 'email', p.email_trabalho,
             'custo', coalesce(public.fn_rh_custo_hora_pessoa(p.organization_id, p.id), 0) > 0,
             -- basta um turno nos próximos 14 dias: quem está uma semana de férias continua a ter horário
             'horario', EXISTS (SELECT 1 FROM generate_series(0, 13) d CROSS JOIN LATERAL public.bmg_beta_ponto_turnos(p.id, p.organization_id, v_hoje + d) h),
             'pode_editar', public.has_anew_permission_in_org(v_uid, 'hr.pessoas.edit', p.organization_id) AND public.has_anew_permission_in_org(v_uid, 'hr.pessoas.laborais.edit', p.organization_id)
           ) ORDER BY (p.organization_id = v_mae), o.name, p.nome_completo)
      FROM public.pessoas p
      JOIN public.anew_organizations o ON o.id = p.organization_id
      LEFT JOIN public.hr_cargos c ON c.id = public.fn_rh_pessoa_cargo_vigente(p.id) AND c.organization_id = p.organization_id
      CROSS JOIN LATERAL (SELECT public.fn_rh_pessoa_tecnica(p.organization_id, p.id) AS tecnica) x
     WHERE p.organization_id = ANY (v_empresas) AND p.deleted_at IS NULL AND p.estado_registo = 'activo'
  ), '[]'::jsonb));
END;
$function$;

-- No RH a zona pede hr.pessoas.edit e os ofícios hr.pessoas.laborais.edit: aqui, as duas. Os ofícios vêm pelo nome: o que ainda não existir na empresa cria-se. Quem grava os ofícios é a função do RH, com as regras dela.
CREATE FUNCTION public.bmg_beta_tecnico_acertar(p_pessoa uuid, p_zona text, p_oficios text[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_uid      uuid := (SELECT auth.uid());
  v_empresa  uuid;
  v_nomes    text[];
  o          text;
BEGIN
  SELECT p.organization_id INTO v_empresa FROM public.pessoas p WHERE p.id = p_pessoa AND p.deleted_at IS NULL AND p.estado_registo = 'activo' FOR UPDATE;
  IF v_uid IS NULL OR v_empresa IS NULL OR NOT EXISTS (SELECT 1 FROM public.org_perfil op WHERE op.organization_id = v_empresa AND op.tipo_negocio IN ('limpeza', 'manutencao', 'concierge'))
     OR NOT public.org_modulo_ativo(v_empresa, 'bmg_rh') OR NOT public.has_anew_permission_in_org(v_uid, 'hr.pessoas.edit', v_empresa)
     OR NOT public.has_anew_permission_in_org(v_uid, 'hr.pessoas.laborais.edit', v_empresa) THEN
    RAISE EXCEPTION 'BMS104: sem permissão para editar esta pessoa nos recursos humanos da empresa dela.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.fn_rh_pessoa_tecnica(v_empresa, p_pessoa) THEN
    RAISE EXCEPTION 'BMS803: primeiro dá-lhe uma função de técnico, nos recursos humanos.' USING ERRCODE = '23514';
  END IF;
  v_nomes := ARRAY(SELECT DISTINCT ON (lower(btrim(n))) left(btrim(n), 80) FROM unnest(coalesce(p_oficios, '{}')) n WHERE btrim(coalesce(n, '')) <> '' ORDER BY lower(btrim(n)));
  -- com folga: os que vêm com a função também entram na conta
  IF cardinality(v_nomes) > 60 THEN
    RAISE EXCEPTION 'BMS803: são especialidades a mais. Escolhe até 60.' USING ERRCODE = '23514';
  END IF;
  UPDATE public.pessoas SET local_trabalho = nullif(left(btrim(coalesce(p_zona, '')), 120), '') WHERE id = p_pessoa;
  FOREACH o IN ARRAY v_nomes LOOP
    INSERT INTO public.ops_skill (organization_id, nome) SELECT v_empresa, o
     WHERE NOT EXISTS (SELECT 1 FROM public.ops_skill s WHERE s.organization_id = v_empresa AND lower(s.nome) = lower(o)) ON CONFLICT DO NOTHING;
  END LOOP;
  PERFORM public.rh_guardar_oficios_pessoa(v_empresa, p_pessoa,
    ARRAY(SELECT DISTINCT ON (lower(s.nome)) s.id FROM public.ops_skill s WHERE s.organization_id = v_empresa AND lower(s.nome) IN (SELECT lower(n) FROM unnest(v_nomes) n) ORDER BY lower(s.nome), s.id));
END;
$function$;

-- Só o que ainda não começou, nos próximos 60 dias. Diz «ausente» ou «saiu», nunca o motivo da ausência.
CREATE FUNCTION public.bmg_beta_sem_quem_va(p_org uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF p_org IS NULL OR NOT public.bmg_beta_membro(p_org) THEN
    RAISE EXCEPTION 'BMS104: só a BMG Services vê os serviços por reatribuir.' USING ERRCODE = '42501';
  END IF;
  -- quem só consulta não troca técnicos: não precisa de saber quem está ausente
  IF NOT public.bmg_beta_pode_editar(p_org) THEN RETURN '[]'::jsonb; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('tarefa_id', y.id, 'titulo', y.titulo, 'edificio_id', y.edificio_id, 'inicio_previsto', y.inicio_previsto, 'pessoa_id', y.tecnico_pessoa_id, 'tecnico_nome', y.tecnico_nome,
                                        'motivo', CASE WHEN y.saiu THEN 'saiu' ELSE 'ausente' END) ORDER BY y.inicio_previsto, y.id)
      FROM (SELECT t.id, t.titulo, t.edificio_id, t.inicio_previsto, t.tecnico_pessoa_id, t.tecnico_nome,
                   NOT EXISTS (SELECT 1 FROM public.pessoas p WHERE p.id = t.tecnico_pessoa_id AND p.deleted_at IS NULL AND p.estado_registo = 'activo'
                                  AND (p.data_saida IS NULL OR p.data_saida >= (t.inicio_previsto AT TIME ZONE 'Europe/Lisbon')::date)) AS saiu,
                   -- a mesma regra de quando se atribui: um dia inteiro de ausência em qualquer dia do serviço
                   EXISTS (SELECT 1 FROM public.pessoas_ausencias_dias d WHERE d.pessoa_id = t.tecnico_pessoa_id AND d.estado = 'aprovado'
                              AND d.data BETWEEN (t.inicio_previsto AT TIME ZONE 'Europe/Lisbon')::date
                                             AND ((t.inicio_previsto + make_interval(mins => t.duracao_min) - interval '1 second') AT TIME ZONE 'Europe/Lisbon')::date
                            GROUP BY d.data HAVING sum(d.fraccao_dia) >= 1) AS ausente
              FROM public.bmg_beta_tarefas t
             WHERE t.organization_id = p_org AND t.deleted_at IS NULL AND t.estado = 'atribuida' AND t.tecnico_pessoa_id IS NOT NULL
               AND t.inicio_previsto >= now() AND t.inicio_previsto < now() + interval '60 days') y
     WHERE y.saiu OR y.ausente), '[]'::jsonb);
END;
$function$;

REVOKE ALL ON FUNCTION public.bmg_beta_pessoal(uuid), public.bmg_beta_tecnico_acertar(uuid, text, text[]), public.bmg_beta_sem_quem_va(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bmg_beta_pessoal(uuid), public.bmg_beta_tecnico_acertar(uuid, text, text[]), public.bmg_beta_sem_quem_va(uuid) TO authenticated;

-- ==============================================================================
-- Ensaio: leituras, e uma gravação que se desfaz logo a seguir
-- ==============================================================================
DO $ensaio$
DECLARE
  q record; v_org uuid; r jsonb; p jsonb; v_ok boolean; v_n integer;
BEGIN
  FOR q IN SELECT DISTINCT op.organization_id, u.auth_user_id FROM public.org_perfil op
      JOIN public.anew_memberships m ON m.organization_id = op.organization_id AND m.status = 'active' AND m.role_is_client IS NOT TRUE
      JOIN public.anew_users u ON u.id = m.user_id AND u.deleted_at IS NULL AND u.auth_user_id IS NOT NULL
     WHERE op.tipo_negocio = 'gestao_fm' AND public.org_modulo_ativo(op.organization_id, 'bmg_rh') LIMIT 200
  LOOP
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', q.auth_user_id, 'role', 'authenticated')::text, true);
    IF public.bmg_beta_pode_editar(q.organization_id) AND (public.is_system_admin_user(q.auth_user_id) OR public.has_anew_permission_in_org(q.auth_user_id, 'hr.pessoas.view', q.organization_id)) THEN v_org := q.organization_id; EXIT; END IF;
  END LOOP;
  IF v_org IS NULL THEN
    PERFORM set_config('request.jwt.claims', '', true);
    RAISE NOTICE 'Ensaio saltado: não há quem edite e veja as pessoas na BMG Services.'; RETURN;
  END IF;
  r := public.bmg_beta_pessoal(v_org);
  -- quem aqui recebe serviços é exatamente quem a janela de atribuir mostra
  SELECT count(*) INTO v_n FROM public.bmg_beta_tecnicos(v_org) AS t(j) WHERE (t.j ->> 'empresa_id')::uuid IN (SELECT unnest(e.empresas) FROM public.bmg_beta_ponto_empresas(v_org) e);
  IF v_n <> (SELECT count(*) FROM jsonb_array_elements(r -> 'pessoas') x WHERE (x ->> 'recebe')::boolean) THEN RAISE EXCEPTION 'E1: os técnicos não batem certo: %', v_n; END IF;
  IF jsonb_typeof(public.bmg_beta_sem_quem_va(v_org)) <> 'array' THEN RAISE EXCEPTION 'E2'; END IF;
  -- acertar a zona e juntar uma especialidade: fica como se pediu, e depois desfaz-se
  SELECT x INTO p FROM jsonb_array_elements(r -> 'pessoas') x WHERE (x ->> 'recebe')::boolean AND (x ->> 'pode_editar')::boolean LIMIT 1;
  IF p IS NULL THEN RAISE NOTICE 'Ensaio de gravar saltado: ninguém com ficha de técnico que se possa editar.';
  ELSE
    BEGIN
      PERFORM public.bmg_beta_tecnico_acertar((p ->> 'id')::uuid, 'Zona do ensaio', ARRAY(SELECT jsonb_array_elements_text(p -> 'oficios')) || 'Especialidade do ensaio'::text);
      IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.bmg_beta_pessoal(v_org) -> 'pessoas') x
                      WHERE x ->> 'id' = p ->> 'id' AND x ->> 'zona' = 'Zona do ensaio' AND x -> 'oficios' ? 'Especialidade do ensaio' AND x -> 'oficios' @> (p -> 'oficios')) THEN
        RAISE EXCEPTION 'E5: a zona ou as especialidades não ficaram como se pediu.';
      END IF;
      RAISE EXCEPTION USING ERRCODE = 'BMSXX', MESSAGE = 'desfazer';
    EXCEPTION WHEN SQLSTATE 'BMSXX' THEN NULL;
    END;
  END IF;
  -- quem não é da casa não passa
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  v_ok := false;
  BEGIN PERFORM public.bmg_beta_pessoal(v_org); EXCEPTION WHEN insufficient_privilege THEN v_ok := true; END;
  IF NOT v_ok THEN RAISE EXCEPTION 'E3: a lista abriu a quem não é da casa'; END IF;
  v_ok := false;
  BEGIN PERFORM public.bmg_beta_sem_quem_va(v_org); EXCEPTION WHEN insufficient_privilege THEN v_ok := true; END;
  IF NOT v_ok THEN RAISE EXCEPTION 'E4: os serviços abriram a quem não é da casa'; END IF;
  PERFORM set_config('request.jwt.claims', '', true);
END;
$ensaio$;

DO $verificar$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.bmg_beta_pessoal(uuid)', 'public.bmg_beta_tecnico_acertar(uuid,text,text[])', 'public.bmg_beta_sem_quem_va(uuid)'] LOOP
    IF has_function_privilege('anon', f, 'EXECUTE') THEN RAISE EXCEPTION 'V1: % ficou aberta a quem não entrou.', f; END IF;
  END LOOP;
END;
$verificar$;

NOTIFY pgrst, 'reload schema';
COMMIT;
