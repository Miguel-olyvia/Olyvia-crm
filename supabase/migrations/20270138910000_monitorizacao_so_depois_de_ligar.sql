-- 14/12 (2.ª parte): mon_registar só grava visitas que começaram depois de se ligar o registo na empresa.
-- Motivo: os dados são de colaboradores; nada do que se passou antes de ligar (e de os informar) deve ficar guardado,
-- mesmo que um browser o tenha guardado e o mande depois. Só substitui a função; não toca em dados.
-- Aplicar no testarh (uetjgh). Produção: só quando se publicar a monitorização lá, a seguir à 20270138900000.

CREATE OR REPLACE FUNCTION public.mon_registar(p_lote jsonb)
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
     -- 14/12: só o que começou depois de se ligar o registo (nada de antes de as pessoas saberem)
     AND r.entrou >= (SELECT c.mudado_em FROM public.mon_config c WHERE c.organization_id = r.org)
  ON CONFLICT (id) DO UPDATE
     SET segundos = greatest(v.segundos, excluded.segundos)
   WHERE v.user_id = excluded.user_id AND excluded.segundos > v.segundos;
  GET DIAGNOSTICS v_n = ROW_COUNT;

  RETURN jsonb_build_object('gravadas', v_n, 'ligado', true);
END;
$$;


REVOKE ALL ON FUNCTION public.mon_registar(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mon_registar(jsonb) TO authenticated;

SELECT 'ok' AS estado, (SELECT count(*) FROM pg_proc WHERE proname = 'mon_registar') AS funcoes;
