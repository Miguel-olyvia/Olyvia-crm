-- 14/12 (Rúben: «precisamos de uma área de monitorização onde vemos todos os logins feitos e que páginas visitaram e quanto tempo etc»).
--
-- O registo da navegação na Olyvia: cada entrada, cada página visitada e o tempo ATIVO nela (separador visível e com uso).
-- Pensado para a base Micro do testarh, que está saturada:
--   · o browser junta as visitas e manda-as num só pedido, de minuto a minuto ou ao esconder/fechar a página (mon_registar);
--   · cada pedido é UM comando (INSERT … ON CONFLICT) sobre 1 a 3 linhas; sem gatilhos, sem auditoria (entity_audit_log não toca aqui);
--   · fillfactor 90: a mesma visita volta com mais segundos e a atualização fica na mesma página (HOT, sem mexer nos índices);
--   · uma tarefa diária apaga o que tem mais de 90 dias.
-- Desligado por omissão: só regista numa empresa em que alguém com «monitorizacao.view» o liga (mon_config). Os dados são de
-- colaboradores; ligar é decisão da empresa, depois de os informar.
--
-- Quem lê: só quem tem a permissão nova «monitorizacao.view» NA empresa (super_admin e system_admin globais, e o papel org_admin).
-- Cada empresa só vê a sua. As leituras são agregadas no servidor e paginadas (mon_resumo, mon_entradas, mon_pessoas, mon_paginas,
-- mon_sessao). A tabela não tem escrita direta para ninguém: só pelas funções.

-- ==============================================================================
-- 0. Guardas: o que isto usa tem de existir como se espera
-- ==============================================================================
DO $g$
BEGIN
  IF to_regprocedure('public.has_anew_permission_in_org(uuid, text, uuid)') IS NULL THEN
    RAISE EXCEPTION 'G0: falta public.has_anew_permission_in_org(uuid, text, uuid).';
  END IF;
  IF to_regprocedure('public.is_system_admin_user(uuid)') IS NULL THEN
    RAISE EXCEPTION 'G0: falta public.is_system_admin_user(uuid).';
  END IF;
  IF to_regclass('public.mon_visitas') IS NOT NULL OR to_regclass('public.mon_config') IS NOT NULL THEN
    RAISE EXCEPTION 'G0: mon_visitas ou mon_config já existem.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    RAISE EXCEPTION 'G0: falta a extensão pg_cron (a limpeza diária).';
  END IF;
END;
$g$;

-- ==============================================================================
-- 1. Permissão nova e quem a recebe
-- ==============================================================================
INSERT INTO public.anew_permissions
  (code, name, description, category, parent_code, display_order, is_dangerous, scope, supports_scope)
VALUES
  ('monitorizacao.view', 'Monitorização: ver as entradas e a navegação',
   'Ver quem entrou na Olyvia, as páginas que abriu e o tempo ativo em cada uma, e ligar ou desligar esse registo na empresa.',
   'platform', NULL, 795, false, 'organization', false)
ON CONFLICT (code) DO NOTHING;

DO $conceder$
DECLARE
  v_papel      text;
  v_role       uuid;
  v_n          integer;
  v_prev_claim text;
BEGIN
  -- os papéis globais de sistema (protect_system_role_permissions pede a claim de service_role: LOCAL e reposta logo a seguir)
  FOREACH v_papel IN ARRAY ARRAY['super_admin', 'system_admin'] LOOP
    SELECT count(*) INTO v_n FROM public.anew_roles r
     WHERE r.code = v_papel AND r.is_system = true AND r.organization_id IS NULL AND r.deleted_at IS NULL;
    IF v_n <> 1 THEN
      RAISE EXCEPTION 'CONCEDER: % papéis % globais de sistema (esperado 1).', v_n, v_papel;
    END IF;
    SELECT r.id INTO v_role FROM public.anew_roles r
     WHERE r.code = v_papel AND r.is_system = true AND r.organization_id IS NULL AND r.deleted_at IS NULL;
    v_prev_claim := current_setting('request.jwt.claims', true);
    PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
    INSERT INTO public.anew_role_permissions (role_id, permission_code, created_by)
    VALUES (v_role, 'monitorizacao.view', NULL::uuid)
    ON CONFLICT (role_id, permission_code) DO NOTHING;
    PERFORM set_config('request.jwt.claims', CASE WHEN coalesce(v_prev_claim, '') = '' THEN '{}' ELSE v_prev_claim END, true);
  END LOOP;

  -- o administrador da empresa (papel org_admin, de cada organização que o tenha)
  v_prev_claim := current_setting('request.jwt.claims', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  INSERT INTO public.anew_role_permissions (role_id, permission_code, created_by)
  SELECT r.id, 'monitorizacao.view', NULL::uuid
    FROM public.anew_roles r
   WHERE r.code = 'org_admin' AND r.deleted_at IS NULL
  ON CONFLICT (role_id, permission_code) DO NOTHING;
  PERFORM set_config('request.jwt.claims', CASE WHEN coalesce(v_prev_claim, '') = '' THEN '{}' ELSE v_prev_claim END, true);
END;
$conceder$;

-- ==============================================================================
-- 2. As tabelas
-- ==============================================================================
-- Ligado ou não, por empresa (sem linha = desligado).
CREATE TABLE public.mon_config (
  organization_id uuid PRIMARY KEY REFERENCES public.anew_organizations(id) ON DELETE CASCADE,
  ligado          boolean NOT NULL DEFAULT false,
  mudado_em       timestamptz NOT NULL DEFAULT now(),
  mudado_por      uuid
);
COMMENT ON TABLE public.mon_config IS 'Monitorização da navegação: ligada ou não em cada empresa (sem linha = desligada). Só por mon_ligar.';

-- Uma linha por visita a uma página. O id vem do browser (a mesma visita volta com mais segundos).
-- «entrada» é o id da sessão de uso (o mesmo em todos os separadores do browser; nova ao fim de 30 min parado ou num login).
CREATE TABLE public.mon_visitas (
  id              uuid PRIMARY KEY,
  user_id         uuid NOT NULL,
  organization_id uuid NOT NULL,
  entrada         uuid NOT NULL,
  pagina          text NOT NULL CHECK (char_length(pagina) BETWEEN 1 AND 200),
  entrou          timestamptz NOT NULL,
  segundos        integer NOT NULL DEFAULT 0 CHECK (segundos BETWEEN 0 AND 86400),
  dispositivo     text NOT NULL CHECK (dispositivo IN ('telemovel', 'desktop')),
  login           boolean NOT NULL DEFAULT false
) WITH (fillfactor = 90);
COMMENT ON TABLE public.mon_visitas IS 'Monitorização: cada página visitada na Olyvia, com o tempo ativo (separador visível e em uso). Escrita só por mon_registar; leitura pelas mon_*; apaga-se ao fim de 90 dias.';
COMMENT ON COLUMN public.mon_visitas.pagina IS 'A rota sem ids (uuid e números passam a :id) e só com os parâmetros que dizem o ecrã (aba, vista, ver, ecra, tab).';
COMMENT ON COLUMN public.mon_visitas.login IS 'A primeira página depois de entrar com a palavra-passe.';

CREATE INDEX mon_visitas_org_entrou ON public.mon_visitas (organization_id, entrou DESC);
CREATE INDEX mon_visitas_user_entrou ON public.mon_visitas (user_id, entrou DESC);
CREATE INDEX mon_visitas_entrada ON public.mon_visitas (entrada);

ALTER TABLE public.mon_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mon_visitas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.mon_config, public.mon_visitas FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.mon_config, public.mon_visitas TO authenticated;

CREATE POLICY mon_visitas_ler ON public.mon_visitas FOR SELECT TO authenticated
  USING (public.has_anew_permission_in_org((SELECT auth.uid()), 'monitorizacao.view', organization_id));
CREATE POLICY mon_config_ler ON public.mon_config FOR SELECT TO authenticated
  USING (public.has_anew_permission_in_org((SELECT auth.uid()), 'monitorizacao.view', organization_id));

-- ==============================================================================
-- 3. Escrita: o lote do browser
-- ==============================================================================
-- p_lote: [{id, entrada, org, pagina, entrou, segundos, dispositivo, login}], no máximo 100.
-- Só grava para quem chama (auth.uid()), só em empresas de que é membro e com o registo ligado, e só datas dos últimos 3 dias.
-- A mesma visita outra vez: fica o maior número de segundos (enviar duas vezes não estraga nada).
-- Devolve {gravadas, ligado}: com ligado=false o browser deixa de enviar nessa sessão.
CREATE FUNCTION public.mon_registar(p_lote jsonb)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid  uuid := auth.uid();
  v_orgs uuid[];
  v_n    integer := 0;
BEGIN
  IF v_uid IS NULL OR p_lote IS NULL OR jsonb_typeof(p_lote) <> 'array' OR jsonb_array_length(p_lote) = 0 THEN
    RETURN jsonb_build_object('gravadas', 0, 'ligado', false);
  END IF;
  IF jsonb_array_length(p_lote) > 100 THEN
    RAISE EXCEPTION 'Lote grande demais (máximo 100).' USING ERRCODE = '22023';
  END IF;

  -- as empresas do lote em que esta pessoa pode registar: é membro (ou system admin) e o registo está ligado
  SELECT coalesce(array_agg(o.org), '{}') INTO v_orgs
    FROM (SELECT DISTINCT (x->>'org')::uuid AS org FROM jsonb_array_elements(p_lote) x WHERE x->>'org' IS NOT NULL) o
   WHERE EXISTS (SELECT 1 FROM public.mon_config c WHERE c.organization_id = o.org AND c.ligado)
     AND (EXISTS (SELECT 1 FROM public.anew_memberships m JOIN public.anew_users u ON u.id = m.user_id
                   WHERE u.auth_user_id = v_uid AND m.organization_id = o.org AND u.deleted_at IS NULL)
          OR public.is_system_admin_user(v_uid));

  IF cardinality(v_orgs) = 0 THEN
    RETURN jsonb_build_object('gravadas', 0, 'ligado', false);
  END IF;

  INSERT INTO public.mon_visitas AS v (id, user_id, organization_id, entrada, pagina, entrou, segundos, dispositivo, login)
  SELECT r.id, v_uid, r.org, r.entrada, left(r.pagina, 200), r.entrou, least(greatest(coalesce(r.segundos, 0), 0), 86400),
         CASE WHEN r.dispositivo = 'telemovel' THEN 'telemovel' ELSE 'desktop' END, coalesce(r.login, false)
    FROM jsonb_to_recordset(p_lote) AS r(id uuid, entrada uuid, org uuid, pagina text, entrou timestamptz, segundos integer, dispositivo text, login boolean)
   WHERE r.id IS NOT NULL AND r.entrada IS NOT NULL AND r.org = ANY (v_orgs)
     AND coalesce(r.pagina, '') <> ''
     AND r.entrou BETWEEN now() - interval '3 days' AND now() + interval '5 minutes'
  ON CONFLICT (id) DO UPDATE
     SET segundos = greatest(v.segundos, excluded.segundos)
   WHERE v.user_id = excluded.user_id AND excluded.segundos > v.segundos;
  GET DIAGNOSTICS v_n = ROW_COUNT;

  RETURN jsonb_build_object('gravadas', v_n, 'ligado', true);
END;
$$;
REVOKE ALL ON FUNCTION public.mon_registar(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mon_registar(jsonb) TO authenticated;

-- ==============================================================================
-- 4. Leitura: as empresas que quem chama pode ver
-- ==============================================================================
-- p_orgs NULL = todas as que pode ver. Nunca devolve uma empresa sem a permissão.
CREATE FUNCTION public.mon_orgs(p_orgs uuid[])
RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT coalesce(array_agg(o.id), '{}')
    FROM public.anew_organizations o
   WHERE o.deleted_at IS NULL
     AND (p_orgs IS NULL OR o.id = ANY (p_orgs))
     AND auth.uid() IS NOT NULL
     AND coalesce(public.has_anew_permission_in_org(auth.uid(), 'monitorizacao.view', o.id), false);
$$;
REVOKE ALL ON FUNCTION public.mon_orgs(uuid[]) FROM PUBLIC, anon, authenticated;

-- Liga ou desliga o registo numa empresa (só quem tem a permissão nela).
CREATE FUNCTION public.mon_ligar(p_org uuid, p_ligado boolean)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_org IS NULL OR NOT (p_org = ANY (public.mon_orgs(ARRAY[p_org]))) THEN
    RAISE EXCEPTION 'Sem permissão para a monitorização desta empresa.' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.mon_config (organization_id, ligado, mudado_em, mudado_por)
  VALUES (p_org, coalesce(p_ligado, false), now(), auth.uid())
  ON CONFLICT (organization_id) DO UPDATE SET ligado = excluded.ligado, mudado_em = excluded.mudado_em, mudado_por = excluded.mudado_por;
  RETURN jsonb_build_object('org', p_org, 'ligado', coalesce(p_ligado, false));
END;
$$;
REVOKE ALL ON FUNCTION public.mon_ligar(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mon_ligar(uuid, boolean) TO authenticated;

-- ==============================================================================
-- 5. Leitura: os números do topo, as empresas e as pessoas dos filtros
-- ==============================================================================
-- Os números são do período (p_desde, p_ate) e da pessoa (p_user), menos «entradas hoje» e «agora», que são sempre de hoje e de agora.
CREATE FUNCTION public.mon_resumo(p_orgs uuid[], p_desde timestamptz, p_ate timestamptz, p_user uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_orgs uuid[] := public.mon_orgs(p_orgs);
  v_hoje timestamptz := (date_trunc('day', now() AT TIME ZONE 'Europe/Lisbon')) AT TIME ZONE 'Europe/Lisbon';
  v_out  jsonb;
BEGIN
  IF auth.uid() IS NULL OR cardinality(v_orgs) = 0 THEN
    RAISE EXCEPTION 'Sem permissão para a monitorização.' USING ERRCODE = '42501';
  END IF;

  WITH per AS MATERIALIZED (
    SELECT v.entrada, v.user_id, v.segundos, v.dispositivo
      FROM public.mon_visitas v
     WHERE v.organization_id = ANY (v_orgs) AND v.entrou >= p_desde AND v.entrou < p_ate
       AND (p_user IS NULL OR v.user_id = p_user)
  ), ent AS (
    SELECT entrada, sum(segundos) AS s FROM per GROUP BY entrada
  )
  SELECT jsonb_build_object(
    'entradas',        (SELECT count(*) FROM ent),
    'pessoas',         (SELECT count(DISTINCT user_id) FROM per),
    'tempo_medio',     (SELECT coalesce(round(avg(s)), 0) FROM ent),
    'tempo_total',     (SELECT coalesce(sum(s), 0) FROM ent),
    'visitas',         (SELECT count(*) FROM per),
    'telemovel',       (SELECT count(DISTINCT entrada) FROM per WHERE dispositivo = 'telemovel'),
    'entradas_hoje',   (SELECT count(DISTINCT v.entrada) FROM public.mon_visitas v
                         WHERE v.organization_id = ANY (v_orgs) AND v.entrou >= v_hoje AND (p_user IS NULL OR v.user_id = p_user)),
    'agora',           (SELECT count(DISTINCT v.user_id) FROM public.mon_visitas v
                         WHERE v.organization_id = ANY (v_orgs) AND v.entrou >= now() - interval '1 day'
                           AND v.entrou + make_interval(secs => v.segundos) >= now() - interval '5 minutes'
                           AND (p_user IS NULL OR v.user_id = p_user)),
    'empresas',        (SELECT coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'nome', o.name,
                                                   'ligado', coalesce(c.ligado, false)) ORDER BY o.name), '[]')
                          FROM public.anew_organizations o LEFT JOIN public.mon_config c ON c.organization_id = o.id
                         WHERE o.id = ANY (public.mon_orgs(NULL))),
    'pessoas_lista',   (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.user_id, 'nome', p.nome) ORDER BY p.nome), '[]')
                          FROM (SELECT DISTINCT v.user_id, coalesce(u.name, 'Sem nome') AS nome
                                  FROM public.mon_visitas v
                                  LEFT JOIN LATERAL (SELECT uu.name FROM public.anew_users uu
                                                      WHERE uu.auth_user_id = v.user_id AND uu.deleted_at IS NULL LIMIT 1) u ON true
                                 WHERE v.organization_id = ANY (v_orgs) AND v.entrou >= now() - interval '90 days') p)
  ) INTO v_out;
  RETURN v_out;
END;
$$;
REVOKE ALL ON FUNCTION public.mon_resumo(uuid[], timestamptz, timestamptz, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mon_resumo(uuid[], timestamptz, timestamptz, uuid) TO authenticated;

-- ==============================================================================
-- 6. Leitura: a lista das entradas (paginada)
-- ==============================================================================
-- Uma linha por entrada: quem, empresa, quando começou e acabou, tempo ativo, páginas, dispositivo, se foi com a palavra-passe.
-- p_agora: só as entradas com uso nos últimos 5 minutos.
CREATE FUNCTION public.mon_entradas(p_orgs uuid[], p_desde timestamptz, p_ate timestamptz, p_user uuid DEFAULT NULL,
                                    p_agora boolean DEFAULT false, p_limite integer DEFAULT 50, p_offset integer DEFAULT 0)
RETURNS TABLE (entrada uuid, user_id uuid, nome text, empresa text, inicio timestamptz, fim timestamptz, segundos bigint,
               paginas bigint, dispositivo text, login boolean, total bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_orgs uuid[] := public.mon_orgs(p_orgs);
BEGIN
  IF auth.uid() IS NULL OR cardinality(v_orgs) = 0 THEN
    RAISE EXCEPTION 'Sem permissão para a monitorização.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  WITH g AS (
    SELECT v.entrada, min(v.user_id::text)::uuid AS user_id, min(v.organization_id::text)::uuid AS org,
           min(v.entrou) AS inicio, max(v.entrou + make_interval(secs => v.segundos)) AS fim,
           sum(v.segundos)::bigint AS segundos, count(*)::bigint AS paginas,
           CASE WHEN bool_or(v.dispositivo = 'telemovel') THEN 'telemovel' ELSE 'desktop' END AS dispositivo,
           bool_or(v.login) AS login
      FROM public.mon_visitas v
     WHERE v.organization_id = ANY (v_orgs) AND v.entrou >= p_desde AND v.entrou < p_ate
       AND (p_user IS NULL OR v.user_id = p_user)
     GROUP BY v.entrada
  ), f AS (
    SELECT g.*, count(*) OVER () AS total FROM g
     WHERE NOT coalesce(p_agora, false) OR g.fim >= now() - interval '5 minutes'
     ORDER BY g.inicio DESC
     LIMIT least(greatest(coalesce(p_limite, 50), 1), 200) OFFSET greatest(coalesce(p_offset, 0), 0)
  )
  SELECT f.entrada, f.user_id, coalesce(u.name, 'Sem nome'), o.name, f.inicio, f.fim, f.segundos, f.paginas, f.dispositivo, f.login, f.total
    FROM f
    LEFT JOIN LATERAL (SELECT uu.name FROM public.anew_users uu WHERE uu.auth_user_id = f.user_id AND uu.deleted_at IS NULL LIMIT 1) u ON true
    LEFT JOIN public.anew_organizations o ON o.id = f.org
   ORDER BY f.inicio DESC;
END;
$$;
REVOKE ALL ON FUNCTION public.mon_entradas(uuid[], timestamptz, timestamptz, uuid, boolean, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mon_entradas(uuid[], timestamptz, timestamptz, uuid, boolean, integer, integer) TO authenticated;

-- ==============================================================================
-- 7. Leitura: por pessoa (paginada)
-- ==============================================================================
CREATE FUNCTION public.mon_pessoas(p_orgs uuid[], p_desde timestamptz, p_ate timestamptz,
                                   p_limite integer DEFAULT 50, p_offset integer DEFAULT 0)
RETURNS TABLE (user_id uuid, nome text, entradas bigint, segundos bigint, paginas bigint, ultima timestamptz,
               telemovel bigint, total bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_orgs uuid[] := public.mon_orgs(p_orgs);
BEGIN
  IF auth.uid() IS NULL OR cardinality(v_orgs) = 0 THEN
    RAISE EXCEPTION 'Sem permissão para a monitorização.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  WITH g AS (
    SELECT v.user_id, count(DISTINCT v.entrada)::bigint AS entradas, sum(v.segundos)::bigint AS segundos,
           count(DISTINCT v.pagina)::bigint AS paginas, max(v.entrou + make_interval(secs => v.segundos)) AS ultima,
           count(DISTINCT v.entrada) FILTER (WHERE v.dispositivo = 'telemovel')::bigint AS telemovel
      FROM public.mon_visitas v
     WHERE v.organization_id = ANY (v_orgs) AND v.entrou >= p_desde AND v.entrou < p_ate
     GROUP BY v.user_id
  ), f AS (
    SELECT g.*, count(*) OVER () AS total FROM g
     ORDER BY g.segundos DESC, g.user_id
     LIMIT least(greatest(coalesce(p_limite, 50), 1), 200) OFFSET greatest(coalesce(p_offset, 0), 0)
  )
  SELECT f.user_id, coalesce(u.name, 'Sem nome'), f.entradas, f.segundos, f.paginas, f.ultima, f.telemovel, f.total
    FROM f
    LEFT JOIN LATERAL (SELECT uu.name FROM public.anew_users uu WHERE uu.auth_user_id = f.user_id AND uu.deleted_at IS NULL LIMIT 1) u ON true
   ORDER BY f.segundos DESC, f.user_id;
END;
$$;
REVOKE ALL ON FUNCTION public.mon_pessoas(uuid[], timestamptz, timestamptz, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mon_pessoas(uuid[], timestamptz, timestamptz, integer, integer) TO authenticated;

-- ==============================================================================
-- 8. Leitura: por página (paginada; p_user para as páginas de uma pessoa)
-- ==============================================================================
CREATE FUNCTION public.mon_paginas(p_orgs uuid[], p_desde timestamptz, p_ate timestamptz, p_user uuid DEFAULT NULL,
                                   p_limite integer DEFAULT 50, p_offset integer DEFAULT 0)
RETURNS TABLE (pagina text, visitas bigint, pessoas bigint, segundos bigint, media integer, total bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_orgs uuid[] := public.mon_orgs(p_orgs);
BEGIN
  IF auth.uid() IS NULL OR cardinality(v_orgs) = 0 THEN
    RAISE EXCEPTION 'Sem permissão para a monitorização.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  WITH g AS (
    SELECT v.pagina, count(*)::bigint AS visitas, count(DISTINCT v.user_id)::bigint AS pessoas,
           sum(v.segundos)::bigint AS segundos, round(avg(v.segundos))::integer AS media
      FROM public.mon_visitas v
     WHERE v.organization_id = ANY (v_orgs) AND v.entrou >= p_desde AND v.entrou < p_ate
       AND (p_user IS NULL OR v.user_id = p_user)
     GROUP BY v.pagina
  )
  SELECT g.pagina, g.visitas, g.pessoas, g.segundos, g.media, count(*) OVER ()
    FROM g
   ORDER BY g.segundos DESC, g.pagina
   LIMIT least(greatest(coalesce(p_limite, 50), 1), 200) OFFSET greatest(coalesce(p_offset, 0), 0);
END;
$$;
REVOKE ALL ON FUNCTION public.mon_paginas(uuid[], timestamptz, timestamptz, uuid, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mon_paginas(uuid[], timestamptz, timestamptz, uuid, integer, integer) TO authenticated;

-- ==============================================================================
-- 9. Leitura: a sequência de uma entrada
-- ==============================================================================
CREATE FUNCTION public.mon_sessao(p_entrada uuid)
RETURNS TABLE (pagina text, entrou timestamptz, segundos integer, dispositivo text, login boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_orgs uuid[] := public.mon_orgs(NULL);
BEGIN
  IF auth.uid() IS NULL OR cardinality(v_orgs) = 0 THEN
    RAISE EXCEPTION 'Sem permissão para a monitorização.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT v.pagina, v.entrou, v.segundos, v.dispositivo, v.login
    FROM public.mon_visitas v
   WHERE v.entrada = p_entrada AND v.organization_id = ANY (v_orgs)
   ORDER BY v.entrou
   LIMIT 500;
END;
$$;
REVOKE ALL ON FUNCTION public.mon_sessao(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mon_sessao(uuid) TO authenticated;

-- ==============================================================================
-- 10. Limpeza diária: mais de 90 dias sai (às 03:25, longe das outras limpezas das 03:00 a 03:50)
-- ==============================================================================
SELECT cron.schedule('mon-visitas-limpar', '25 3 * * *',
  $$DELETE FROM public.mon_visitas WHERE entrou < now() - interval '90 days'$$);
