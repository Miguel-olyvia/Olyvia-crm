-- BMG-Services (23/12): registar a falta no RH a partir do «Comando» de Edifícios (só a base RH; levar na promoção).
--  1) bmg_ler_ausencias passa a ler também as faltas ativas do RH (pessoas_faltas), além das ausências aprovadas.
--     Continua a devolver só a pessoa, o dia e a parte do dia: nunca o tipo, o motivo nem a justificação. Quem lê é igual (bmg.equipas.ver).
--     Parte do dia de uma falta = horas em falta ÷ horas do horário nesse dia. Sem horário no RH conta o dia inteiro, salvo atraso e
--     saída antecipada, que contam meio dia.
--  2) hr.assiduidade.faltas.edit (marcar faltas) aos responsáveis da BM24, BMClean e BMConcierge, cada um só na sua empresa.
--     Muda-se depois em Perfis e permissões, como qualquer outra. Não dá hr.assiduidade.corrigir: anular continua a ser do RH.
-- Reversão: aplicar outra vez 20270170100000 e DELETE FROM anew_role_permissions WHERE permission_code = 'hr.assiduidade.faltas.edit'
--           AND role_id IN (os 3 papéis).
BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE OR REPLACE FUNCTION public.bmg_ler_ausencias(p_org uuid DEFAULT NULL, p_de date DEFAULT NULL, p_ate date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_de date := coalesce(p_de, public.bmg_hoje());
  v_ate date;
  v_orgs uuid[];
  v_r jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  v_ate := least(coalesce(p_ate, v_de + 14), v_de + 62);
  v_orgs := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.equipas.ver') o
                   WHERE public.org_modulo_ativo(o, 'bmg_edificios') AND (p_org IS NULL OR o = p_org));
  SELECT coalesce(jsonb_agg(jsonb_build_object('pessoa_id', x.pessoa_id, 'dia', x.data, 'fraccao', x.fraccao) ORDER BY x.data, x.pessoa_id), '[]'::jsonb)
    INTO v_r
    FROM (SELECT u.pessoa_id, u.data, least(1, round(sum(u.fraccao), 2)) AS fraccao
            FROM (SELECT d.pessoa_id, d.organization_id, d.data, coalesce(d.fraccao_dia, 1)::numeric AS fraccao
                    FROM public.pessoas_ausencias_dias d
                   WHERE d.organization_id = ANY (v_orgs) AND d.estado = 'aprovado' AND d.data BETWEEN v_de AND v_ate
                  UNION ALL
                  SELECT f.pessoa_id, f.organization_id, f.data,
                         coalesce((extract(epoch FROM f.hora_fim - f.hora_inicio) / 60)::numeric / nullif(h.minutos, 0),
                                  CASE WHEN f.motivo_codigo IN ('atraso', 'saida_antecipada') THEN 0.5 ELSE 1 END)
                    FROM public.pessoas_faltas f
                    LEFT JOIN LATERAL (
                      SELECT sum(extract(epoch FROM z.hora_fim - z.hora_inicio) / 60)::numeric AS minutos
                        FROM public.pessoas_horario_planeado z
                       WHERE z.pessoa_id = f.pessoa_id AND z.organization_id = f.organization_id AND z.deleted_at IS NULL
                         AND z.data IS NULL AND z.nao_trabalha IS NOT TRUE
                         AND z.dia_semana IN (extract(isodow FROM f.data)::int, extract(dow FROM f.data)::int)
                         AND (z.valido_de IS NULL OR z.valido_de <= f.data) AND (z.valido_ate IS NULL OR z.valido_ate >= f.data)) h ON true
                   WHERE f.organization_id = ANY (v_orgs) AND f.estado = 'activa' AND f.data BETWEEN v_de AND v_ate) u
            JOIN public.pessoas p ON p.id = u.pessoa_id AND p.organization_id = u.organization_id AND p.deleted_at IS NULL
           GROUP BY u.pessoa_id, u.data) x;
  RETURN v_r;
END;
$function$;

REVOKE ALL ON FUNCTION public.bmg_ler_ausencias(uuid, date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_ler_ausencias(uuid, date, date) TO authenticated, service_role;

DO $conceder$
DECLARE
  v_r record;
  v_id uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.anew_permissions WHERE code = 'hr.assiduidade.faltas.edit') THEN
    RAISE EXCEPTION 'G1: falta a permissão hr.assiduidade.faltas.edit.';
  END IF;
  FOR v_r IN SELECT * FROM (VALUES
      ('872abff2-043f-41e1-99dd-0a8e305ddecb'::uuid, 'responsavel_bm24'),
      ('d6e58e5c-dcc8-4915-b674-ac5aaa384016'::uuid, 'responsavel_bmclean'),
      ('6b218c28-0916-4a81-82a0-f4bcf3d93103'::uuid, 'responsavel_bmconcierge')) t(org, code)
  LOOP
    SELECT r.id INTO v_id FROM public.anew_roles r
     WHERE r.organization_id = v_r.org AND r.code = v_r.code AND r.deleted_at IS NULL AND r.is_system IS NOT TRUE AND r.status = 'active';
    IF NOT FOUND THEN RAISE EXCEPTION 'P1: papel % não encontrado na empresa %.', v_r.code, v_r.org; END IF;
    IF EXISTS (SELECT 1 FROM public.anew_memberships m WHERE m.role_id = v_id AND m.organization_id <> v_r.org) THEN
      RAISE EXCEPTION 'P2: o papel % tem associações fora da sua empresa.', v_r.code;
    END IF;
    INSERT INTO public.anew_role_permissions (role_id, permission_code, created_by) VALUES (v_id, 'hr.assiduidade.faltas.edit', NULL)
    ON CONFLICT (role_id, permission_code) DO NOTHING;
  END LOOP;
END;
$conceder$;

COMMIT;
