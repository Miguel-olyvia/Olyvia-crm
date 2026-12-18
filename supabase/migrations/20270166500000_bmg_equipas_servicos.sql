-- ==============================================================================
-- 20270166500000 — BMG-Services: Equipas distribui os serviços pelas pessoas (o que aparece na Agenda)
-- ==============================================================================
-- Aprovada pelo utilizador (18/12/2026) para a base de RH.
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- Depende de 20270164010000..040000 (Fase 4), 20270160110000 (equipamentos/inspeções), 20270166300000 (bmg_editar_ocorrencia)
-- e 20270166400000 (Agenda em Gantt).
--
-- SÓ FUNÇÕES NOVAS — sem tabelas, colunas, nem substituição de funções existentes.
--
--  1. bmg_ler_servicos(p_org) → { servicos: [...], afetacoes: [...] }
--     Um serviço por linha ativa/aberta: tarefas de limpeza ativas, turnos da portaria em vigor ou futuros, equipamentos que
--     não estão fora de serviço (revisão), inspeções, backlog FM por concluir, ocorrências por resolver. Cada um com a pessoa
--     (vazio = por atribuir), a próxima vez na Agenda, atraso e pode_atribuir / pode_desatribuir.
--     Quem vê: o mesmo âmbito de bmg_ler_agenda/bmg_ler_equipas (bmg.equipas.ver nas empresas com o módulo ativo; p_org vazio =
--     todas) — sem ela BMG002. Além disso cada linha tem de passar a regra de leitura da própria tabela (a política SELECT:
--     limpeza bmg.limpeza.ver, turnos bmg.concierge.ver, equipamentos/inspeções bmg.manutencao.ver ou bmg.edificios.ver na
--     dona, backlog bmg.fm.ver, ocorrências bmg.ocorrencias.ver ou ver_grupo_edificio). Ou seja: interseção — nunca mostra
--     mais do que as leituras existentes já mostram.
--     pode_atribuir = as mesmas regras das funções de gravar (iguais a pode_pessoa de bmg_ler_agenda).
--  2. bmg_atribuir_servico(p_tipo, p_ref, p_pessoa) → {ok, tipo, ref_id, pessoa_id}
--     p_pessoa vazio = por atribuir (no turno → BMG140, o turno exige pessoa). Grava pela função de gravar de cada tipo, com
--     patch mínimo (todas aceitam patch parcial: só mudam as chaves presentes) — herda permissões e validações
--     (BMG002/003/004, pessoa ativa BMG014, sobreposição de turnos BMG064).
--  Erros novos: BMG140 (turno sem pessoa).
--
-- Reversão:
--   DROP FUNCTION public.bmg_atribuir_servico(text, uuid, uuid);
--   DROP FUNCTION public.bmg_ler_servicos(uuid);
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_agenda_ajustes') IS NULL THEN
    RAISE EXCEPTION 'G1: falta 20270166400000 (Agenda em Gantt).';
  END IF;
  IF to_regprocedure('public.bmg_editar_ocorrencia(uuid, jsonb)') IS NULL
     OR to_regprocedure('public.bmg_guardar_turno(jsonb)') IS NULL
     OR to_regprocedure('public.bmg_guardar_tarefa_limpeza(jsonb)') IS NULL
     OR to_regprocedure('public.bmg_guardar_equipamento(jsonb)') IS NULL
     OR to_regprocedure('public.bmg_guardar_inspecao(jsonb)') IS NULL
     OR to_regprocedure('public.bmg_guardar_backlog(jsonb)') IS NULL
     OR to_regprocedure('public.bmg_edificios_grupo_oc()') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam funções de gravar/ler de que esta migração depende.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname IN ('bmg_ler_servicos', 'bmg_atribuir_servico')) THEN
    RAISE EXCEPTION 'G2: bmg_ler_servicos/bmg_atribuir_servico já existem.';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. Leitura: serviços a distribuir + afetas/substitutas
-- ==============================================================================
-- p_org = empresa (vazio = todas onde tem bmg.equipas.ver). Campos de cada serviço:
--   tipo ('limpeza'|'turno'|'revisao'|'inspecao'|'backlog'|'ocorrencia'), ref_id, edificio_id, edificio_nome, organization_id,
--   empresa_nome, titulo, detalhe, pessoa_id (null = por atribuir), pessoa_nome, frequencia_dias (limpeza), dia_semana 1-7,
--   hora_inicio/hora_fim 'HH24:MI' (turno), proxima (date), atraso, pode_atribuir, pode_desatribuir.
CREATE FUNCTION public.bmg_ler_servicos(p_org uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_hj date := public.bmg_hoje();
  v_orgs uuid[];
  -- leitura (as políticas SELECT de cada tabela)
  v_r_limp uuid[]; v_r_limp_ed uuid[]; v_r_conc uuid[]; v_r_conc_ed uuid[]; v_r_man uuid[]; v_r_ed_ed uuid[];
  v_r_fm uuid[]; v_r_oc uuid[]; v_r_oc_ed uuid[];
  -- escrita (as regras das funções de gravar)
  v_e_conc uuid[]; v_e_limp uuid[]; v_e_man uuid[]; v_e_fm uuid[]; v_e_oc uuid[];
  v_s jsonb; v_a jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  v_orgs := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.equipas.ver') o
                   WHERE public.org_modulo_ativo(o, 'bmg_edificios') AND (p_org IS NULL OR o = p_org));
  IF cardinality(v_orgs) = 0 THEN
    RAISE EXCEPTION 'BMG002: Sem permissão para ver as equipas desta empresa.' USING ERRCODE = '42501';
  END IF;

  v_r_limp    := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.limpeza.ver'));
  v_r_limp_ed := ARRAY(SELECT public.bmg_edificios_dono_perm('bmg.limpeza.ver'));
  v_r_conc    := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.concierge.ver'));
  v_r_conc_ed := ARRAY(SELECT public.bmg_edificios_dono_perm('bmg.concierge.ver'));
  v_r_man     := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.manutencao.ver'));
  v_r_ed_ed   := ARRAY(SELECT public.bmg_edificios_dono_perm('bmg.edificios.ver'));
  v_r_fm      := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.fm.ver'));
  v_r_oc      := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.ocorrencias.ver'));
  v_r_oc_ed   := ARRAY(SELECT public.bmg_edificios_grupo_oc());

  v_e_conc := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.concierge.editar') o WHERE public.org_modulo_ativo(o, 'bmg_edificios'));
  v_e_limp := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.limpeza.editar') o WHERE public.org_modulo_ativo(o, 'bmg_edificios'));
  v_e_man  := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.manutencao.editar') o WHERE public.org_modulo_ativo(o, 'bmg_edificios'));
  v_e_fm   := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.fm.editar') o WHERE public.org_modulo_ativo(o, 'bmg_edificios'));
  v_e_oc   := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.ocorrencias.editar') o WHERE public.org_modulo_ativo(o, 'bmg_edificios'));

  WITH u AS (
    -- limpeza: tarefas ativas; próxima como em bmg_agenda_blocos (em atraso → hoje)
    SELECT 'limpeza'::text AS tipo, lt.id AS ref_id, lt.edificio_id, lt.organization_id, lt.tarefa AS titulo,
           concat_ws(' · ', es.nome, 'cada ' || lt.frequencia_dias || CASE WHEN lt.frequencia_dias = 1 THEN ' dia' ELSE ' dias' END) AS detalhe,
           lt.responsavel_pessoa_id AS pessoa_id, lt.frequencia_dias::int AS frequencia_dias, NULL::int AS dia_semana,
           NULL::text AS hora_inicio, NULL::text AS hora_fim,
           greatest(coalesce(lt.ultima_em + lt.frequencia_dias, v_hj), v_hj) AS proxima,
           coalesce(lt.ultima_em + lt.frequencia_dias, v_hj) < v_hj AS atraso,
           (lt.organization_id = ANY (v_e_limp)
             OR (ed.organization_id = ANY (v_e_limp) AND public.org_modulo_ativo(lt.organization_id, 'bmg_edificios'))) AS pode
      FROM public.bmg_limpeza_tarefas lt
      JOIN public.bmg_edificios ed ON ed.id = lt.edificio_id
      LEFT JOIN public.bmg_espacos es ON es.id = lt.espaco_id
     WHERE lt.ativa AND lt.organization_id = ANY (v_orgs)
       AND (lt.organization_id = ANY (v_r_limp) OR lt.edificio_id = ANY (v_r_limp_ed))
    UNION ALL
    -- turnos da portaria em vigor ou futuros; próxima = o próximo dia da semana dentro da validade
    SELECT 'turno', t.id, t.edificio_id, t.organization_id, 'Portaria',
           (ARRAY['2.ª', '3.ª', '4.ª', '5.ª', '6.ª', 'Sábado', 'Domingo'])[t.dia_semana] || ' '
             || to_char(t.hora_inicio, 'HH24:MI') || '–' || to_char(t.hora_fim, 'HH24:MI'),
           t.pessoa_id, NULL, t.dia_semana::int, to_char(t.hora_inicio, 'HH24:MI'), to_char(t.hora_fim, 'HH24:MI'),
           x.d, false,
           (t.organization_id = ANY (v_e_conc)
             OR (ed.organization_id = ANY (v_e_conc) AND public.org_modulo_ativo(t.organization_id, 'bmg_edificios')))
      FROM public.bmg_concierge_turnos t
      JOIN public.bmg_edificios ed ON ed.id = t.edificio_id
      CROSS JOIN LATERAL (SELECT greatest(v_hj, coalesce(t.valido_de, v_hj)) AS de) f
      CROSS JOIN LATERAL (SELECT f.de + ((t.dia_semana - extract(isodow FROM f.de)::int + 7) % 7) AS d) x
     WHERE t.organization_id = ANY (v_orgs)
       AND (t.organization_id = ANY (v_r_conc) OR t.edificio_id = ANY (v_r_conc_ed))
       AND (t.valido_ate IS NULL OR t.valido_ate >= x.d)
    UNION ALL
    -- revisões: equipamentos que não estão fora de serviço
    SELECT 'revisao', q.id, q.edificio_id, q.organization_id, q.nome,
           nullif(concat_ws(' · ', replace(q.tipo, '_', ' '), es.nome), ''),
           q.tecnico_pessoa_id, NULL, NULL, NULL, NULL,
           q.proxima_revisao, coalesce(q.proxima_revisao < v_hj, false),
           q.organization_id = ANY (v_e_man)
      FROM public.bmg_equipamentos q
      LEFT JOIN public.bmg_espacos es ON es.id = q.espaco_id
     WHERE q.estado <> 'fora_servico' AND q.organization_id = ANY (v_orgs)
       AND (q.organization_id = ANY (v_r_man) OR q.edificio_id = ANY (v_r_ed_ed))
    UNION ALL
    -- inspeções
    SELECT 'inspecao', i.id, i.edificio_id, i.organization_id, replace(i.tipo, '_', ' '), i.entidade_inspetora,
           i.tecnico_pessoa_id, NULL, NULL, NULL, NULL,
           i.validade, coalesce(i.validade < v_hj, false),
           i.organization_id = ANY (v_e_man)
      FROM public.bmg_inspecoes i
     WHERE i.organization_id = ANY (v_orgs)
       AND (i.organization_id = ANY (v_r_man) OR i.edificio_id = ANY (v_r_ed_ed))
    UNION ALL
    -- backlog FM por concluir
    SELECT 'backlog', b.id, b.edificio_id, b.organization_id, b.intervencao,
           concat_ws(' · ', 'prioridade ' || b.prioridade, es.nome),
           b.responsavel_pessoa_id, NULL, NULL, NULL, NULL,
           b.data_prevista, coalesce(b.data_prevista < v_hj, false),
           b.organization_id = ANY (v_e_fm)
      FROM public.bmg_fm_backlog b
      LEFT JOIN public.bmg_espacos es ON es.id = b.espaco_id
     WHERE b.estado <> 'concluida' AND b.organization_id = ANY (v_orgs) AND b.organization_id = ANY (v_r_fm)
    UNION ALL
    -- ocorrências por resolver
    SELECT 'ocorrencia', o.id, o.edificio_id, o.organization_id, o.numero || ' · ' || o.titulo,
           concat_ws(' · ', 'prioridade ' || o.prioridade, replace(o.estado, '_', ' ')),
           o.responsavel_pessoa_id, NULL, NULL, NULL, NULL,
           (o.criada_em AT TIME ZONE 'Europe/Lisbon')::date,
           o.sla_horas IS NOT NULL AND o.criada_em + make_interval(hours => o.sla_horas) < now(),
           o.organization_id = ANY (v_e_oc)
      FROM public.bmg_ocorrencias o
     WHERE o.estado <> 'resolvida' AND o.organization_id = ANY (v_orgs)
       AND (o.organization_id = ANY (v_r_oc) OR o.edificio_id = ANY (v_r_oc_ed))
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'tipo', u.tipo, 'ref_id', u.ref_id, 'edificio_id', u.edificio_id, 'edificio_nome', e.nome,
           'organization_id', u.organization_id, 'empresa_nome', public.bmg_nome_curto(u.organization_id),
           'titulo', u.titulo, 'detalhe', u.detalhe,
           'pessoa_id', u.pessoa_id, 'pessoa_nome', CASE WHEN u.pessoa_id IS NOT NULL THEN public.bmg_pessoa_nome(u.pessoa_id) END,
           'frequencia_dias', u.frequencia_dias, 'dia_semana', u.dia_semana, 'hora_inicio', u.hora_inicio, 'hora_fim', u.hora_fim,
           'proxima', u.proxima, 'atraso', u.atraso,
           'pode_atribuir', coalesce(u.pode, false),
           'pode_desatribuir', coalesce(u.pode, false) AND u.tipo <> 'turno' AND u.pessoa_id IS NOT NULL)
           ORDER BY public.bmg_nome_curto(u.organization_id), e.nome, u.tipo, u.proxima NULLS LAST, u.titulo, u.ref_id), '[]'::jsonb)
    INTO v_s
    FROM u LEFT JOIN public.bmg_edificios e ON e.id = u.edificio_id;

  -- afetas e substitutas ativas (a mesma leitura de bmg_equipa_atribuicoes, dentro do âmbito)
  SELECT coalesce(jsonb_agg(jsonb_build_object('edificio_id', a.edificio_id, 'organization_id', a.organization_id,
                    'pessoa_id', a.pessoa_id, 'funcao', a.funcao)
                    ORDER BY a.edificio_id, a.organization_id, a.funcao), '[]'::jsonb)
    INTO v_a
    FROM public.bmg_equipa_atribuicoes a
   WHERE a.ate IS NULL AND a.funcao IN ('afeta', 'substituta') AND a.organization_id = ANY (v_orgs);

  RETURN jsonb_build_object('servicos', v_s, 'afetacoes', v_a);
END;
$function$;

-- ==============================================================================
-- 2. Escrita: atribuir (ou deixar por atribuir) um serviço
-- ==============================================================================
-- p_tipo  = limpeza | turno | revisao | inspecao | backlog | ocorrencia; p_ref = ref_id do serviço;
-- p_pessoa = pessoa do RH da empresa da linha (vazio = por atribuir; no turno → BMG140).
-- Grava pela função de gravar do tipo (patch só com o campo da pessoa) — herda permissões e validações.
CREATE FUNCTION public.bmg_atribuir_servico(p_tipo text, p_ref uuid, p_pessoa uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_tipo text := lower(btrim(coalesce(p_tipo, '')));
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  IF v_tipo NOT IN ('limpeza', 'turno', 'revisao', 'inspecao', 'backlog', 'ocorrencia') THEN
    RAISE EXCEPTION 'BMG005: tipo de serviço desconhecido (%).', coalesce(p_tipo, 'vazio') USING ERRCODE = '22023';
  END IF;
  IF p_ref IS NULL THEN
    RAISE EXCEPTION 'BMG005: o serviço é obrigatório.' USING ERRCODE = '22023';
  END IF;
  IF v_tipo = 'turno' AND p_pessoa IS NULL THEN
    RAISE EXCEPTION 'BMG140: O turno da portaria tem de ter uma pessoa — escolha quem o faz (não pode ficar por atribuir).'
      USING ERRCODE = '23514';
  END IF;

  IF v_tipo = 'limpeza' THEN
    PERFORM public.bmg_guardar_tarefa_limpeza(jsonb_build_object('id', p_ref, 'responsavel_pessoa_id', p_pessoa));
  ELSIF v_tipo = 'turno' THEN
    PERFORM public.bmg_guardar_turno(jsonb_build_object('id', p_ref, 'pessoa_id', p_pessoa));
  ELSIF v_tipo = 'revisao' THEN
    PERFORM public.bmg_guardar_equipamento(jsonb_build_object('id', p_ref, 'tecnico_pessoa_id', p_pessoa));
  ELSIF v_tipo = 'inspecao' THEN
    PERFORM public.bmg_guardar_inspecao(jsonb_build_object('id', p_ref, 'tecnico_pessoa_id', p_pessoa));
  ELSIF v_tipo = 'backlog' THEN
    PERFORM public.bmg_guardar_backlog(jsonb_build_object('id', p_ref, 'responsavel_pessoa_id', p_pessoa));
  ELSIF v_tipo = 'ocorrencia' THEN
    PERFORM public.bmg_editar_ocorrencia(p_ref, jsonb_build_object('responsavel_pessoa_id', p_pessoa));
  END IF;

  RETURN jsonb_build_object('ok', true, 'tipo', v_tipo, 'ref_id', p_ref, 'pessoa_id', p_pessoa);
END;
$function$;

-- ==============================================================================
-- 3. Privilégios (como as vizinhas)
-- ==============================================================================
REVOKE ALL ON FUNCTION public.bmg_ler_servicos(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_atribuir_servico(text, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_ler_servicos(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bmg_atribuir_servico(text, uuid, uuid) TO authenticated, service_role;

COMMIT;
