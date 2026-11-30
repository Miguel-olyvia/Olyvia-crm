-- 20270132400000 · Equipas de obra com hierarquia (Rúben, 30/11: «na parte das equipas ter a empresa, lá dentro a equipa, e lá dentro o
-- Rafael; criar dentro do Rafael outros membros da sua equipa»).
-- Dentro de uma equipa (a empresa subcontratada), um membro pode ter técnicos dele: `chefias` = { responsável: [técnicos] }, tudo ids de
-- membros da própria equipa. A app usa-a para os mostrar por baixo do responsável e para escolher quem faz cada microtarefa.
-- Só junta a coluna e passa-a nas duas funções (o resto fica como em 20270112200000). Sem esta migration a app guarda a hierarquia no
-- browser de quem a fez.

ALTER TABLE public.neg_equipas_obra ADD COLUMN IF NOT EXISTS chefias jsonb NOT NULL DEFAULT '{}'::jsonb;
COMMENT ON COLUMN public.neg_equipas_obra.chefias IS 'Hierarquia dentro da equipa: { responsável (pessoa): [técnicos dele (pessoas)] }, só membros desta equipa (20270132400000).';

CREATE OR REPLACE FUNCTION public.neg_equipas_ler(p_org uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.fn_cat_exigir(p_org, 'pessoas.view');
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('id', e.id, 'nome', e.nome, 'membros', to_jsonb(e.membros), 'ativa', e.ativa, 'chefias', e.chefias) ORDER BY e.nome)
    FROM public.neg_equipas_obra e WHERE e.organization_id = p_org), '[]'::jsonb);
END $$;
REVOKE ALL ON FUNCTION public.neg_equipas_ler(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.neg_equipas_ler(uuid) TO authenticated, service_role;

-- gravar (a lista inteira): como antes, mais as chefias de cada equipa, limpas: o responsável e os técnicos têm de ser membros da equipa,
-- ninguém é técnico de si próprio, cada técnico fica com um só responsável e quem é técnico de alguém não tem técnicos.
CREATE OR REPLACE FUNCTION public.neg_equipas_guardar(p_org uuid, p_equipas jsonb)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_user uuid; e jsonb; v_ids uuid[] := '{}'; v_id uuid; v_membros uuid[]; v_todos uuid[] := '{}';
  v_chefias jsonb; v_postos text[]; v_subs text[]; c record;
BEGIN
  IF p_org IS NULL OR p_equipas IS NULL OR jsonb_typeof(p_equipas) <> 'array' OR jsonb_array_length(p_equipas) > 200 THEN
    RAISE EXCEPTION 'Equipas inválidas.' USING ERRCODE = 'NG009';
  END IF;
  v_user := public.fn_cat_exigir_uma(p_org, ARRAY['negocios.obra.planear', 'pessoas.edit']);
  FOR e IN SELECT x FROM jsonb_array_elements(p_equipas) x LOOP
    IF length(btrim(coalesce(e->>'nome', ''))) = 0 THEN RAISE EXCEPTION 'Cada equipa precisa de nome.' USING ERRCODE = 'NG009'; END IF;
    SELECT coalesce(array_agg(DISTINCT p.id), '{}') INTO v_membros
      FROM jsonb_array_elements_text(coalesce(e->'membros', '[]'::jsonb)) m
      JOIN public.pessoas p ON p.id::text = m AND p.organization_id = p_org AND p.deleted_at IS NULL;
    IF coalesce((e->>'ativa')::boolean, true) THEN
      IF v_todos && v_membros THEN RAISE EXCEPTION 'Uma pessoa só pode estar numa equipa (%).', e->>'nome' USING ERRCODE = 'NG009'; END IF;
      v_todos := v_todos || v_membros;
    END IF;
    -- 20270132400000: as chefias, só com membros desta equipa
    v_chefias := '{}'::jsonb; v_postos := '{}';
    IF jsonb_typeof(e->'chefias') = 'object' THEN
      FOR c IN SELECT k.key, k.value FROM jsonb_each(e->'chefias') k WHERE jsonb_typeof(k.value) = 'array' ORDER BY k.key LOOP
        CONTINUE WHEN NOT (c.key = ANY (SELECT m::text FROM unnest(v_membros) m)) OR c.key = ANY (v_postos);
        SELECT coalesce(array_agg(DISTINCT s.v), '{}') INTO v_subs
          FROM jsonb_array_elements_text(c.value) s(v)
          WHERE s.v <> c.key AND s.v = ANY (SELECT m::text FROM unnest(v_membros) m) AND NOT (s.v = ANY (v_postos)) AND NOT (v_chefias ? s.v);
        CONTINUE WHEN cardinality(v_subs) = 0;
        v_chefias := v_chefias || jsonb_build_object(c.key, to_jsonb(v_subs));
        v_postos := v_postos || v_subs;
      END LOOP;
    END IF;
    v_id := CASE WHEN coalesce(e->>'id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN (e->>'id')::uuid END;
    INSERT INTO public.neg_equipas_obra AS q (id, organization_id, nome, membros, ativa, chefias, atualizada_em, atualizada_por)
    VALUES (coalesce(v_id, gen_random_uuid()), p_org, btrim(e->>'nome'), v_membros, coalesce((e->>'ativa')::boolean, true), v_chefias, now(), v_user)
    ON CONFLICT (id) DO UPDATE SET nome = EXCLUDED.nome, membros = EXCLUDED.membros, ativa = EXCLUDED.ativa, chefias = EXCLUDED.chefias, atualizada_em = now(), atualizada_por = v_user
      WHERE q.organization_id = p_org
    RETURNING q.id INTO v_id;
    v_ids := v_ids || v_id;
  END LOOP;
  DELETE FROM public.neg_equipas_obra WHERE organization_id = p_org AND NOT (id = ANY (v_ids));
  RETURN public.neg_equipas_ler(p_org);
END $$;
REVOKE ALL ON FUNCTION public.neg_equipas_guardar(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.neg_equipas_guardar(uuid, jsonb) TO authenticated, service_role;
