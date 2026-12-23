-- BMG-Services (23/12): bmg_ler_ausencias — quem falta e em que dias, para o «Comando» de Edifícios (só leitura, só a base RH).
--  - Vê quem vê as equipas (bmg.equipas.ver) numa empresa com o módulo bmg_edificios: as mesmas pessoas de bmg_ler_agenda.
--  - Só os dias aprovados no RH. Nunca devolve o tipo, o motivo nem o pedido: só a pessoa, o dia e a parte do dia (1 = dia inteiro).
--  - Sem permissão em nenhuma empresa: lista vazia (o ecrã funciona sem as faltas). No máximo 62 dias a partir de p_de.
BEGIN;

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
    FROM (SELECT d.pessoa_id, d.data, least(1, sum(coalesce(d.fraccao_dia, 1))) AS fraccao
            FROM public.pessoas_ausencias_dias d
            JOIN public.pessoas p ON p.id = d.pessoa_id AND p.organization_id = d.organization_id AND p.deleted_at IS NULL
           WHERE d.organization_id = ANY (v_orgs) AND d.estado = 'aprovado' AND d.data BETWEEN v_de AND v_ate
           GROUP BY d.pessoa_id, d.data) x;
  RETURN v_r;
END;
$function$;

REVOKE ALL ON FUNCTION public.bmg_ler_ausencias(uuid, date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_ler_ausencias(uuid, date, date) TO authenticated, service_role;

COMMIT;
