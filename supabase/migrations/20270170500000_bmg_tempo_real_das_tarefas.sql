-- BMG-Services (23/12): o tempo real das tarefas — «Comecei» e «Terminei» no Hoje do técnico (só a base RH; levar na promoção).
--  1) bmg_tarefa_tempos: quanto demorou cada tarefa a cada pessoa. Uma a contar de cada vez; começar outra põe a anterior em pausa.
--  2) Começar é opcional: marcar «Feita» sem ter começado continua igual e fica sem tempo real.
--  3) O tempo fecha sozinho (gatilhos) quando a tarefa fica feita ou a ocorrência é concluída. Nenhuma função de gravar muda.
--  4) Um troço de mais de 12 horas é esquecimento: não conta e fica por confirmar.
--  5) As leituras do Hoje, da Agenda, do detalhe e do Por validar ganham campos. Cada pessoa vê os seus tempos; os dos outros só quem
--     já vê a tarefa na Agenda ou a valida. O tempo habitual é só uma sugestão: nunca muda a duração prevista sozinho.
-- Os turnos continuam no ponto do RH. O backlog FM não aparece no Hoje e fica de fora.
-- Reversão: repor as 4 leituras de 20270170400000 e anteriores, DROP dos 5 gatilhos, das funções novas e da tabela.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
DECLARE r record;
BEGIN
  IF to_regclass('public.bmg_tarefa_tempos') IS NOT NULL THEN RAISE EXCEPTION 'G1: bmg_tarefa_tempos já existe.'; END IF;
  FOR r IN SELECT * FROM (VALUES
    ('public.bmg_ler_meu_dia(date)', '452f1f0ff91462624ff6eb2772114031'),
    ('public.bmg_ler_agenda(uuid, date)', 'ff966f170b7edbccf238cd52573e2479'),
    ('public.bmg_ler_bloco(text, uuid)', '76b93462d783fe8b8ed29edd43eded4a'),
    ('public.bmg_ler_por_validar(uuid, text)', '739203702815bd8153964c29c71273c5')
  ) AS v(f, h) LOOP
    IF md5(pg_get_functiondef(r.f::regprocedure)) <> r.h THEN
      RAISE EXCEPTION 'G2: % mudou desde 23/12: rever antes de substituir.', r.f;
    END IF;
  END LOOP;
END;
$guardas$;

-- ==============================================================================
-- 1. O tempo real de cada tarefa: uma linha por vez que uma pessoa a faz
-- ==============================================================================
CREATE TABLE public.bmg_tarefa_tempos (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  edificio_id     uuid NOT NULL REFERENCES public.bmg_edificios(id) ON DELETE CASCADE,
  tipo            text NOT NULL CHECK (tipo IN ('limpeza', 'revisao', 'inspecao', 'ocorrencia')),
  ref_id          uuid NOT NULL,                       -- tarefa de limpeza, equipamento, inspeção ou ocorrência
  pessoa_id       uuid NOT NULL REFERENCES public.pessoas(id) ON DELETE CASCADE,
  comecada_em     timestamptz NOT NULL DEFAULT now(),
  a_contar_desde  timestamptz NULL,                    -- NULL = em pausa ou terminada
  acumulado_seg   integer NOT NULL DEFAULT 0 CHECK (acumulado_seg >= 0),
  por_confirmar   boolean NOT NULL DEFAULT false,      -- ficou aberta mais de 12 h: esse troço não conta
  corrigida       boolean NOT NULL DEFAULT false,      -- o tempo foi escrito à mão por quem a fez
  terminada_em    timestamptz NULL,
  minutos         integer NULL,                        -- o tempo real, ao terminar (NULL = por confirmar)
  previsto_min    integer NULL,                        -- a duração prevista nesse momento
  registo_id      uuid NULL,                           -- o registo feito (na ocorrência, a própria)
  CONSTRAINT bmg_tarefa_tempos_fim CHECK (terminada_em IS NULL OR a_contar_desde IS NULL),
  CONSTRAINT bmg_tarefa_tempos_registo CHECK ((terminada_em IS NULL) = (registo_id IS NULL))
);
CREATE UNIQUE INDEX bmg_tarefa_tempos_aberta_uq ON public.bmg_tarefa_tempos (tipo, ref_id, pessoa_id) WHERE terminada_em IS NULL;
CREATE UNIQUE INDEX bmg_tarefa_tempos_a_contar_uq ON public.bmg_tarefa_tempos (pessoa_id) WHERE a_contar_desde IS NOT NULL;
CREATE INDEX bmg_tarefa_tempos_ref_idx ON public.bmg_tarefa_tempos (tipo, ref_id, terminada_em DESC);
CREATE INDEX bmg_tarefa_tempos_registo_idx ON public.bmg_tarefa_tempos (registo_id) WHERE registo_id IS NOT NULL;
CREATE INDEX bmg_tarefa_tempos_edificio_idx ON public.bmg_tarefa_tempos (edificio_id);
COMMENT ON TABLE public.bmg_tarefa_tempos IS
  'BMG: tempo real das tarefas (Comecei / Terminei). Sem acesso direto: lê-se e escreve-se só pelas RPC. Desde 20270170500000.';
CREATE TRIGGER trg_bmg_tarefa_tempos_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_tarefa_tempos
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();
REVOKE ALL ON public.bmg_tarefa_tempos FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.bmg_tarefa_tempos TO service_role;
ALTER TABLE public.bmg_tarefa_tempos ENABLE ROW LEVEL SECURITY;

-- ==============================================================================
-- 2. Auxiliares internas
-- ==============================================================================
CREATE FUNCTION public.bmg_duracao_prevista(p_tipo text, p_ref uuid)
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT (CASE p_tipo WHEN 'limpeza'    THEN (SELECT duracao_min FROM public.bmg_limpeza_tarefas WHERE id = p_ref)
                      WHEN 'revisao'    THEN (SELECT duracao_min FROM public.bmg_equipamentos WHERE id = p_ref)
                      WHEN 'inspecao'   THEN (SELECT duracao_min FROM public.bmg_inspecoes WHERE id = p_ref)
                      WHEN 'ocorrencia' THEN (SELECT duracao_min FROM public.bmg_ocorrencias WHERE id = p_ref) END)::integer
$function$;

-- para o relógio destas linhas (abertas); um troço de mais de 12 h foi esquecimento: não conta e fica por confirmar
CREATE FUNCTION public.bmg_tempo_parar(p_ids uuid[])
RETURNS void LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
  UPDATE public.bmg_tarefa_tempos t
     SET acumulado_seg = t.acumulado_seg + CASE WHEN now() - t.a_contar_desde > interval '12 hours' THEN 0
                                                ELSE greatest(0, extract(epoch FROM now() - t.a_contar_desde))::integer END,
         por_confirmar = t.por_confirmar OR now() - t.a_contar_desde > interval '12 hours',
         a_contar_desde = NULL
   WHERE t.id = ANY (p_ids) AND t.a_contar_desde IS NOT NULL
$function$;

-- põe a contar (ou retoma) a tarefa desta pessoa; o que ela tinha a contar fica em pausa
CREATE FUNCTION public.bmg_tempo_contar(p_tipo text, p_ref uuid, p_org uuid, p_edificio uuid, p_pessoa uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  -- um toque de cada vez por pessoa
  PERFORM pg_advisory_xact_lock(hashtextextended('bmg_tempo:' || p_pessoa::text, 0));
  IF EXISTS (SELECT 1 FROM public.bmg_tarefa_tempos WHERE tipo = p_tipo AND ref_id = p_ref AND pessoa_id = p_pessoa
                AND a_contar_desde > now() - interval '12 hours') THEN
    RETURN;
  END IF;
  PERFORM public.bmg_tempo_parar(ARRAY(SELECT id FROM public.bmg_tarefa_tempos
    WHERE a_contar_desde IS NOT NULL AND (pessoa_id = p_pessoa OR pessoa_id IN (SELECT public.bmg_pessoas_da_sessao()))));
  UPDATE public.bmg_tarefa_tempos SET a_contar_desde = now()
   WHERE tipo = p_tipo AND ref_id = p_ref AND pessoa_id = p_pessoa AND terminada_em IS NULL;
  IF NOT FOUND THEN
    INSERT INTO public.bmg_tarefa_tempos (organization_id, edificio_id, tipo, ref_id, pessoa_id, a_contar_desde)
    VALUES (p_org, p_edificio, p_tipo, p_ref, p_pessoa, now());
  END IF;
END;
$function$;

-- a tarefa ficou feita: fecha o tempo de quem a teve aberta
CREATE FUNCTION public.bmg_tempo_fechar(p_tipo text, p_ref uuid, p_registo uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE v_ids uuid[] := ARRAY(SELECT id FROM public.bmg_tarefa_tempos WHERE tipo = p_tipo AND ref_id = p_ref AND terminada_em IS NULL);
BEGIN
  IF cardinality(v_ids) = 0 THEN RETURN; END IF;
  PERFORM public.bmg_tempo_parar(v_ids);
  UPDATE public.bmg_tarefa_tempos t
     SET terminada_em = now(), registo_id = p_registo, previsto_min = public.bmg_duracao_prevista(p_tipo, p_ref),
         minutos = CASE WHEN t.por_confirmar THEN NULL ELSE greatest(1, round(t.acumulado_seg / 60.0))::integer END
   WHERE t.id = ANY (v_ids);
END;
$function$;

CREATE FUNCTION public.bmg_tempo_json(t public.bmg_tarefa_tempos)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = ''
AS $function$
  SELECT jsonb_build_object('comecada_em', t.comecada_em, 'segundos', t.acumulado_seg,
    'a_contar_desde', CASE WHEN t.a_contar_desde > now() - interval '12 hours' THEN t.a_contar_desde END,
    'por_confirmar', t.por_confirmar OR coalesce(t.a_contar_desde <= now() - interval '12 hours', false))
$function$;

-- o tempo de um registo feito: previsto, real (soma de quem a fez) e se ficou por confirmar
CREATE FUNCTION public.bmg_tempo_do_registo(p_tipo text, p_ref uuid, p_registo uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT jsonb_build_object('previsto_min', coalesce((array_agg(t.previsto_min ORDER BY t.terminada_em DESC))[1], public.bmg_duracao_prevista(p_tipo, p_ref)),
                            'real_min', CASE WHEN bool_and(t.minutos IS NOT NULL) THEN sum(t.minutos)::integer END,
                            'tempo_por_confirmar', coalesce(bool_or(t.minutos IS NULL), false))
    FROM public.bmg_tarefa_tempos t WHERE t.tipo = p_tipo AND t.registo_id = p_registo
$function$;

-- quanto costuma demorar: a mediana das últimas 10 vezes (precisa de 3), arredondada a 5 minutos
CREATE FUNCTION public.bmg_tempo_habitual(p_tipo text, p_ref uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  WITH v AS (
    SELECT sum(t.minutos) AS m
      FROM public.bmg_tarefa_tempos t
     WHERE t.tipo = p_tipo AND t.ref_id = p_ref AND t.terminada_em IS NOT NULL AND p_tipo IN ('limpeza', 'revisao', 'inspecao')
       AND CASE WHEN p_tipo = 'limpeza' THEN EXISTS (SELECT 1 FROM public.bmg_limpeza_registos r WHERE r.id = t.registo_id AND r.anulado_em IS NULL)
                ELSE EXISTS (SELECT 1 FROM public.bmg_manutencao_registos r WHERE r.id = t.registo_id AND r.anulado_em IS NULL) END
     GROUP BY t.registo_id HAVING bool_and(t.minutos IS NOT NULL)
     ORDER BY max(t.terminada_em) DESC LIMIT 10)
  SELECT CASE WHEN count(*) >= 3 THEN jsonb_build_object('habitual_n', count(*),
           'habitual_min', least(1435, greatest(5, 5 * round(percentile_cont(0.5) WITHIN GROUP (ORDER BY m) / 5)::integer))) ELSE '{}'::jsonb END FROM v
$function$;

-- ==============================================================================
-- 3. Os botões do técnico: Comecei / Retomar, Pausar e corrigir o tempo
-- ==============================================================================
CREATE FUNCTION public.bmg_comecar_tarefa(p_tipo text, p_ref uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE v_org uuid; v_ed uuid; v_dona uuid; v_resp uuid; v_estado text; v_eu uuid; v_hoje date := public.bmg_hoje(); v_editar text; v_ativa boolean := true;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  IF p_tipo = 'limpeza' THEN
    SELECT organization_id, edificio_id, responsavel_pessoa_id, ativa INTO v_org, v_ed, v_resp, v_ativa FROM public.bmg_limpeza_tarefas WHERE id = p_ref;
  ELSIF p_tipo = 'revisao' THEN
    SELECT organization_id, edificio_id, tecnico_pessoa_id INTO v_org, v_ed, v_resp FROM public.bmg_equipamentos WHERE id = p_ref;
  ELSIF p_tipo = 'inspecao' THEN
    SELECT organization_id, edificio_id, tecnico_pessoa_id INTO v_org, v_ed, v_resp FROM public.bmg_inspecoes WHERE id = p_ref;
  ELSIF p_tipo = 'ocorrencia' THEN
    SELECT organization_id, edificio_id, responsavel_pessoa_id, estado INTO v_org, v_ed, v_resp, v_estado FROM public.bmg_ocorrencias WHERE id = p_ref;
  ELSE
    RAISE EXCEPTION 'BMG005: esta tarefa não tem tempo para contar.' USING ERRCODE = '22023';
  END IF;
  IF v_org IS NULL THEN RAISE EXCEPTION 'BMG004: Tarefa não encontrada.' USING ERRCODE = 'P0002'; END IF;
  v_dona := (SELECT organization_id FROM public.bmg_edificios WHERE id = v_ed);
  v_eu := public.bmg_pessoa_da_sessao(v_org);

  -- as mesmas regras de quem a pode marcar como feita
  IF p_tipo = 'ocorrencia' THEN
    PERFORM public.bmg_exigir_executar_oc(v_org, v_resp, 'começar');
    IF v_estado <> 'em_curso' THEN
      RAISE EXCEPTION 'BMG170: Inicie primeiro a ocorrência.' USING ERRCODE = '23514';
    END IF;
  ELSE
    v_editar := CASE WHEN p_tipo = 'limpeza' THEN 'bmg.limpeza.editar' ELSE 'bmg.manutencao.editar' END;
    PERFORM public.bmg_f4_exigir(ARRAY[replace(v_editar, 'editar', 'registar'), v_editar], v_org, v_dona, 'começar esta tarefa');
    IF NOT v_ativa THEN RAISE EXCEPTION 'BMG069: Esta tarefa está arquivada.' USING ERRCODE = '23514'; END IF;
    IF NOT public.bmg_f4_pode(ARRAY[v_editar], v_org, v_dona) AND (v_eu IS NULL OR (v_resp IS DISTINCT FROM v_eu
         AND NOT (p_tipo = 'limpeza' AND EXISTS (SELECT 1 FROM public.bmg_agenda_ajustes a
                   WHERE a.tipo = 'limpeza' AND a.ref_id = p_ref AND a.nova_pessoa_id = v_eu AND NOT a.cancelado
                     AND coalesce(a.novo_dia, a.dia_original) = v_hoje)))) THEN
      RAISE EXCEPTION 'BMG002: Só pode começar as tarefas que são suas.' USING ERRCODE = '42501';
    END IF;
    IF (p_tipo = 'limpeza' AND EXISTS (SELECT 1 FROM public.bmg_limpeza_registos r WHERE r.tarefa_id = p_ref AND r.feita_em = v_hoje AND r.anulado_em IS NULL))
       OR (p_tipo <> 'limpeza' AND EXISTS (SELECT 1 FROM public.bmg_manutencao_registos r WHERE r.tipo = p_tipo
             AND coalesce(r.inspecao_id, r.equipamento_id) = p_ref AND r.dia = v_hoje AND r.anulado_em IS NULL)) THEN
      RAISE EXCEPTION 'BMG063: Esta tarefa já está registada como feita hoje.' USING ERRCODE = '23505';
    END IF;
  END IF;
  IF v_eu IS NULL THEN
    RAISE EXCEPTION 'BMG171: A sua conta não está ligada a uma pessoa desta empresa: o tempo não se pode contar.' USING ERRCODE = '23514';
  END IF;
  PERFORM public.bmg_tempo_contar(p_tipo, p_ref, v_org, v_ed, v_eu);
END;
$function$;

CREATE FUNCTION public.bmg_pausar_tarefa(p_tipo text, p_ref uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE v_ids uuid[];
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  v_ids := ARRAY(SELECT id FROM public.bmg_tarefa_tempos WHERE tipo = p_tipo AND ref_id = p_ref AND terminada_em IS NULL
                    AND pessoa_id IN (SELECT public.bmg_pessoas_da_sessao()) FOR UPDATE);
  IF cardinality(v_ids) = 0 THEN RAISE EXCEPTION 'BMG172: Ainda não começou esta tarefa.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_tempo_parar(v_ids);
END;
$function$;

-- quem a está a fazer escreve o tempo certo antes de terminar (para o relógio)
CREATE FUNCTION public.bmg_corrigir_tempo(p_tipo text, p_ref uuid, p_minutos integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  IF p_minutos IS NULL OR p_minutos NOT BETWEEN 1 AND 1439 THEN
    RAISE EXCEPTION 'BMG005: o tempo tem de estar entre 1 minuto e 23h59.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.bmg_tarefa_tempos SET acumulado_seg = p_minutos * 60, a_contar_desde = NULL, por_confirmar = false, corrigida = true
   WHERE tipo = p_tipo AND ref_id = p_ref AND terminada_em IS NULL AND pessoa_id IN (SELECT public.bmg_pessoas_da_sessao());
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG172: Ainda não começou esta tarefa.' USING ERRCODE = 'P0002'; END IF;
END;
$function$;

-- ==============================================================================
-- 4. O tempo fecha sozinho quando a tarefa fica feita (os fluxos que já existem não mudam)
-- ==============================================================================
CREATE FUNCTION public.bmg_tempo_trg_registo()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE v_tipo text; v_ref uuid;
BEGIN
  IF TG_TABLE_NAME = 'bmg_limpeza_registos' THEN v_tipo := 'limpeza'; v_ref := NEW.tarefa_id;
  ELSE v_tipo := NEW.tipo; v_ref := coalesce(NEW.inspecao_id, NEW.equipamento_id); END IF;
  IF TG_OP = 'INSERT' THEN
    PERFORM public.bmg_tempo_fechar(v_tipo, v_ref, NEW.id);
  ELSIF NEW.validacao IS DISTINCT FROM 'correcao' THEN
    -- anulado por engano: a tarefa volta a estar por terminar, em pausa, com o tempo que tinha
    UPDATE public.bmg_tarefa_tempos t SET terminada_em = NULL, registo_id = NULL, minutos = NULL, previsto_min = NULL
     WHERE t.tipo = v_tipo AND t.registo_id = NEW.id
       AND NOT EXISTS (SELECT 1 FROM public.bmg_tarefa_tempos x WHERE x.tipo = t.tipo AND x.ref_id = t.ref_id AND x.pessoa_id = t.pessoa_id AND x.terminada_em IS NULL);
  END IF;
  RETURN NULL;
END;
$function$;
CREATE TRIGGER trg_bmg_limpeza_registos_95_tempo_ins AFTER INSERT ON public.bmg_limpeza_registos
  FOR EACH ROW WHEN (NEW.anulado_em IS NULL) EXECUTE FUNCTION public.bmg_tempo_trg_registo();
CREATE TRIGGER trg_bmg_limpeza_registos_95_tempo_upd AFTER UPDATE ON public.bmg_limpeza_registos
  FOR EACH ROW WHEN (OLD.anulado_em IS NULL AND NEW.anulado_em IS NOT NULL) EXECUTE FUNCTION public.bmg_tempo_trg_registo();
CREATE TRIGGER trg_bmg_manutencao_registos_95_tempo_ins AFTER INSERT ON public.bmg_manutencao_registos
  FOR EACH ROW WHEN (NEW.anulado_em IS NULL) EXECUTE FUNCTION public.bmg_tempo_trg_registo();
CREATE TRIGGER trg_bmg_manutencao_registos_95_tempo_upd AFTER UPDATE ON public.bmg_manutencao_registos
  FOR EACH ROW WHEN (OLD.anulado_em IS NULL AND NEW.anulado_em IS NOT NULL) EXECUTE FUNCTION public.bmg_tempo_trg_registo();

CREATE FUNCTION public.bmg_tempo_trg_ocorrencia()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF NEW.estado = 'resolvida' THEN
    PERFORM public.bmg_tempo_fechar('ocorrencia', NEW.id, NEW.id);
  ELSIF NEW.estado = 'em_curso' THEN
    -- só conta quando é a própria pessoa responsável a iniciar
    IF NEW.responsavel_pessoa_id IS NOT NULL AND NEW.responsavel_pessoa_id = public.bmg_pessoa_da_sessao(NEW.organization_id) THEN
      PERFORM public.bmg_tempo_contar('ocorrencia', NEW.id, NEW.organization_id, NEW.edificio_id, NEW.responsavel_pessoa_id);
    END IF;
  ELSE
    PERFORM public.bmg_tempo_parar(ARRAY(SELECT id FROM public.bmg_tarefa_tempos WHERE tipo = 'ocorrencia' AND ref_id = NEW.id AND terminada_em IS NULL));
  END IF;
  RETURN NULL;
END;
$function$;
CREATE TRIGGER trg_bmg_ocorrencias_95_tempo AFTER UPDATE ON public.bmg_ocorrencias
  FOR EACH ROW WHEN (OLD.estado IS DISTINCT FROM NEW.estado) EXECUTE FUNCTION public.bmg_tempo_trg_ocorrencia();

DO $priv$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['bmg_duracao_prevista(text, uuid)', 'bmg_tempo_parar(uuid[])', 'bmg_tempo_contar(text, uuid, uuid, uuid, uuid)',
    'bmg_tempo_fechar(text, uuid, uuid)', 'bmg_tempo_json(public.bmg_tarefa_tempos)', 'bmg_tempo_do_registo(text, uuid, uuid)',
    'bmg_tempo_habitual(text, uuid)', 'bmg_tempo_trg_registo()', 'bmg_tempo_trg_ocorrencia()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO service_role', f);
  END LOOP;
  FOREACH f IN ARRAY ARRAY['bmg_comecar_tarefa(text, uuid)', 'bmg_pausar_tarefa(text, uuid)', 'bmg_corrigir_tempo(text, uuid, integer)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated, service_role', f);
  END LOOP;
END;
$priv$;

-- ==============================================================================
-- 5. Leituras: só campos novos (Hoje, Agenda, detalhe da tarefa e Por validar)
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.bmg_ler_meu_dia(p_dia date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_hoje date := public.bmg_hoje();
  v_dia date := coalesce(p_dia, public.bmg_hoje());
  v_fim date;
  v_ini1 date; v_ini2 date;
  v_agora time := (now() AT TIME ZONE 'Europe/Lisbon')::time;
  v_orgs uuid[]; v_pessoas uuid[]; v_porgs uuid[]; v_p uuid;
  v_all jsonb; v_t jsonb; v_s jsonb; v_pessoa jsonb; v_perm jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  v_orgs := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.tecnico.area') o WHERE public.org_modulo_ativo(o, 'bmg_edificios'));
  IF cardinality(v_orgs) = 0 THEN
    RAISE EXCEPTION 'BMG002: Sem permissão para a área do técnico.' USING ERRCODE = '42501';
  END IF;
  SELECT array_agg(x.pessoa_id ORDER BY x.empresa, x.ligada_em), array_agg(x.organization_id ORDER BY x.empresa, x.ligada_em)
    INTO v_pessoas, v_porgs
    FROM (SELECT DISTINCT ON (pc.pessoa_id) pc.pessoa_id, pc.organization_id, pc.ligada_em, public.bmg_nome_curto(pc.organization_id) AS empresa
            FROM public.pessoas_contas pc JOIN public.anew_users u ON u.id = pc.anew_user_id
            JOIN public.pessoas p ON p.id = pc.pessoa_id AND p.deleted_at IS NULL
           WHERE u.auth_user_id = auth.uid() AND u.deleted_at IS NULL AND pc.revogada_em IS NULL AND pc.organization_id = ANY (v_orgs)
           ORDER BY pc.pessoa_id, pc.ligada_em DESC) x;
  IF v_pessoas IS NULL THEN RETURN jsonb_build_object('sem_conta', true); END IF;
  v_p := v_pessoas[1];
  v_fim := v_dia + 6;
  v_ini1 := v_dia - (extract(isodow FROM v_dia)::int - 1);
  v_ini2 := v_fim - (extract(isodow FROM v_fim)::int - 1);

  WITH bl AS (
    SELECT * FROM public.bmg_agenda_blocos(v_ini1, v_pessoas)
    UNION ALL
    SELECT * FROM public.bmg_agenda_blocos(v_ini2, v_pessoas) WHERE v_ini2 <> v_ini1
  ),
  -- correções pendentes (só quando hoje está na semana pedida): aparecem hoje como «corrigir»
  cr AS (
    SELECT DISTINCT ON (c.tipo, c.ref_id) c.* FROM (
      SELECT 'limpeza'::text AS tipo, r.tarefa_id AS ref_id, r.edificio_id, r.id AS reg_id, r.motivo_correcao AS motivo, r.validado_em AS em
        FROM public.bmg_limpeza_registos r JOIN public.bmg_limpeza_tarefas lt ON lt.id = r.tarefa_id AND lt.ativa
       WHERE r.validacao = 'correcao' AND r.pessoa_id = ANY (v_pessoas) AND r.validado_em >= now() - interval '30 days'
         AND public.org_modulo_ativo(r.organization_id, 'bmg_edificios')
         AND NOT EXISTS (SELECT 1 FROM public.bmg_limpeza_registos r2
                          WHERE r2.tarefa_id = r.tarefa_id AND r2.anulado_em IS NULL AND r2.registado_em >= r.validado_em)
      UNION ALL
      SELECT r.tipo, CASE WHEN r.tipo = 'revisao' THEN r.equipamento_id ELSE r.inspecao_id END, r.edificio_id, r.id, r.motivo_correcao, r.validado_em
        FROM public.bmg_manutencao_registos r
       WHERE r.validacao = 'correcao' AND r.pessoa_id = ANY (v_pessoas) AND r.validado_em >= now() - interval '30 days'
         AND public.org_modulo_ativo(r.organization_id, 'bmg_edificios')
         AND NOT EXISTS (SELECT 1 FROM public.bmg_manutencao_registos r2
                          WHERE r2.tipo = r.tipo AND coalesce(r2.inspecao_id, r2.equipamento_id) = coalesce(r.inspecao_id, r.equipamento_id)
                            AND r2.anulado_em IS NULL AND r2.registado_em >= r.validado_em)
      UNION ALL
      SELECT 'ocorrencia', o.id, o.edificio_id, NULL::uuid, o.motivo_correcao, o.validado_em
        FROM public.bmg_ocorrencias o
       WHERE o.validacao = 'correcao' AND o.estado <> 'resolvida' AND o.responsavel_pessoa_id = ANY (v_pessoas)
         AND public.org_modulo_ativo(o.organization_id, 'bmg_edificios')
    ) c
    WHERE v_hoje BETWEEN v_dia AND v_fim
    ORDER BY c.tipo, c.ref_id, c.em DESC
  ),
  -- por fazer / em curso (blocos da Agenda), sem as linhas que estão a corrigir
  b AS (SELECT bl.dia, bl.tipo, bl.ref_id, bl.edificio_id, bl.atraso, bl.hora_inicio, bl.hora_fim,
               false AS feito, NULL::uuid AS reg_id, NULL::timestamptz AS feita_em, NULL::uuid AS reg_por, NULL::timestamptz AS reg_em,
               NULL::jsonb AS reg_fotos, NULL::text AS validacao, NULL::text AS motivo, false AS corr, NULL::uuid AS corr_reg
          FROM bl
         WHERE bl.tipo IN ('turno', 'limpeza', 'ocorrencia', 'revisao', 'inspecao') AND bl.pessoa_id = ANY (v_pessoas)
           AND bl.dia BETWEEN v_dia AND v_fim AND public.org_modulo_ativo(bl.organization_id, 'bmg_edificios')
           AND NOT EXISTS (SELECT 1 FROM cr WHERE cr.tipo = bl.tipo AND cr.ref_id = bl.ref_id)),
  -- a corrigir (hoje)
  cc AS (SELECT v_hoje AS dia, cr.tipo, cr.ref_id, cr.edificio_id, false AS atraso, NULL::text AS hora_inicio, NULL::text AS hora_fim,
                false AS feito, NULL::uuid AS reg_id, NULL::timestamptz AS feita_em, NULL::uuid AS reg_por, NULL::timestamptz AS reg_em,
                NULL::jsonb AS reg_fotos, 'correcao'::text AS validacao, cr.motivo, true AS corr, cr.reg_id AS corr_reg
           FROM cr),
  -- feitas: limpeza
  lr AS (SELECT r.feita_em AS dia, 'limpeza'::text AS tipo, r.tarefa_id AS ref_id, r.edificio_id, false AS atraso,
                NULL::text AS hora_inicio, NULL::text AS hora_fim, true AS feito, r.id AS reg_id, r.registado_em AS feita_em,
                r.registado_por AS reg_por, r.registado_em AS reg_em, r.fotos AS reg_fotos, r.validacao, NULL::text AS motivo,
                false AS corr, NULL::uuid AS corr_reg
           FROM public.bmg_limpeza_registos r
          WHERE r.anulado_em IS NULL AND r.pessoa_id = ANY (v_pessoas) AND r.feita_em BETWEEN v_dia AND v_fim),
  -- feitas: revisões e inspeções
  mr AS (SELECT r.dia, r.tipo, CASE WHEN r.tipo = 'revisao' THEN r.equipamento_id ELSE r.inspecao_id END, r.edificio_id, false,
                NULL::text, NULL::text, true, r.id, r.registado_em, r.registado_por, r.registado_em, r.fotos, r.validacao, NULL::text,
                false, NULL::uuid
           FROM public.bmg_manutencao_registos r
          WHERE r.anulado_em IS NULL AND r.pessoa_id = ANY (v_pessoas) AND r.dia BETWEEN v_dia AND v_fim),
  -- feitas: ocorrências resolvidas nesse dia
  orr AS (SELECT (o.resolvida_em AT TIME ZONE 'Europe/Lisbon')::date, 'ocorrencia'::text, o.id, o.edificio_id, false,
                 NULL::text, NULL::text, true, NULL::uuid, o.resolvida_em, NULL::uuid, NULL::timestamptz, NULL::jsonb, o.validacao, NULL::text,
                 false, NULL::uuid
            FROM public.bmg_ocorrencias o
           WHERE o.responsavel_pessoa_id = ANY (v_pessoas) AND o.estado = 'resolvida'
             AND (o.resolvida_em AT TIME ZONE 'Europe/Lisbon')::date BETWEEN v_dia AND v_fim),
  u AS (SELECT DISTINCT ON (x.dia, x.tipo, x.ref_id) x.*
          FROM (SELECT * FROM b UNION ALL SELECT * FROM cc UNION ALL SELECT * FROM lr UNION ALL SELECT * FROM mr UNION ALL SELECT * FROM orr) x
         ORDER BY x.dia, x.tipo, x.ref_id, x.feito DESC, x.corr DESC, x.atraso DESC)
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'dia', u.dia,
           'chave', u.tipo || '|' || u.ref_id || '|' || u.dia,
           'tipo', u.tipo, 'ref_id', u.ref_id,
           'edificio_id', u.edificio_id, 'edificio_nome', e.nome, 'morada', e.morada,
           'espaco', es.nome,
           'titulo', CASE u.tipo WHEN 'turno' THEN 'Turno da portaria'
                                 WHEN 'limpeza' THEN lt.tarefa
                                 WHEN 'revisao' THEN 'Revisão · ' || q.nome
                                 WHEN 'inspecao' THEN 'Inspeção · ' || replace(i.tipo, '_', ' ')
                                 WHEN 'ocorrencia' THEN o.numero || ' · ' || o.titulo END,
           'detalhe', CASE u.tipo WHEN 'turno' THEN 'Portaria'
                                  WHEN 'limpeza' THEN 'cada ' || lt.frequencia_dias || CASE WHEN lt.frequencia_dias = 1 THEN ' dia' ELSE ' dias' END
                                  WHEN 'revisao' THEN nullif(concat_ws(' · ', replace(q.tipo, '_', ' '), q.marca), '')
                                  WHEN 'inspecao' THEN i.entidade_inspetora
                                  WHEN 'ocorrencia' THEN 'prioridade ' || o.prioridade END,
           'hora_inicio', u.hora_inicio, 'hora_fim', u.hora_fim,
           'atraso', u.atraso AND NOT u.feito,
           'estado', CASE WHEN u.feito THEN 'feita'
                          WHEN u.corr THEN 'corrigir'
                          WHEN u.tipo = 'ocorrencia' THEN CASE WHEN o.validacao = 'correcao' AND o.estado <> 'resolvida' THEN 'corrigir'
                                                               WHEN o.estado = 'em_curso' THEN 'em_curso'
                                                               WHEN o.estado = 'resolvida' THEN 'feita' ELSE 'por_fazer' END
                          WHEN u.tipo = 'turno' THEN
                            CASE WHEN u.dia < v_hoje THEN 'feita'
                                 WHEN u.dia > v_hoje THEN 'por_fazer'
                                 WHEN u.hora_fim::time > u.hora_inicio::time THEN
                                   CASE WHEN v_agora >= u.hora_fim::time THEN 'feita'
                                        WHEN v_agora >= u.hora_inicio::time THEN 'em_curso' ELSE 'por_fazer' END
                                 WHEN v_agora >= u.hora_inicio::time THEN 'em_curso' ELSE 'por_fazer' END
                          WHEN tp.id IS NOT NULL THEN 'em_curso'
                          ELSE 'por_fazer' END,
           -- o tempo: previsto, a contar e, na feita, o real
           'duracao_min', CASE WHEN u.tipo = 'turno' THEN NULL
                               WHEN u.hora_inicio IS NOT NULL AND u.hora_fim IS NOT NULL
                               THEN upper(public.bmg_turno_min(u.hora_inicio::time, u.hora_fim::time)) - lower(public.bmg_turno_min(u.hora_inicio::time, u.hora_fim::time))
                               ELSE public.bmg_duracao_prevista(u.tipo, u.ref_id) END,
           'tempo', CASE WHEN tp.id IS NOT NULL THEN public.bmg_tempo_json(tp) END,
           'real_min', CASE WHEN u.feito THEN public.bmg_tempo_do_registo(u.tipo, u.ref_id, coalesce(u.reg_id, u.ref_id)) -> 'real_min' END,
           'validacao', CASE WHEN u.tipo = 'ocorrencia' THEN o.validacao ELSE u.validacao END,
           'motivo_correcao', CASE WHEN u.tipo = 'ocorrencia' THEN CASE WHEN o.validacao = 'correcao' THEN o.motivo_correcao END
                                   ELSE u.motivo END,
           'registo_corrigido_id', u.corr_reg,
           'registo_id', u.reg_id, 'feita_em', u.feita_em,
           'pode_anular', CASE WHEN u.reg_id IS NULL THEN false
                               WHEN u.tipo = 'limpeza' THEN
                                 public.bmg_f4_pode(ARRAY['bmg.limpeza.editar'], lt.organization_id, e.organization_id)
                                 OR (u.reg_por = auth.uid() AND u.reg_em >= now() - interval '24 hours'
                                     AND public.bmg_f4_pode(ARRAY['bmg.limpeza.registar'], lt.organization_id, e.organization_id))
                               ELSE
                                 public.bmg_f4_pode(ARRAY['bmg.manutencao.editar'], coalesce(i.organization_id, q.organization_id), e.organization_id)
                                 OR (u.reg_por = auth.uid() AND u.reg_em >= now() - interval '24 hours'
                                     AND public.bmg_f4_pode(ARRAY['bmg.manutencao.registar'], coalesce(i.organization_id, q.organization_id), e.organization_id))
                               END,
           'fotos', CASE WHEN u.reg_fotos IS NOT NULL THEN u.reg_fotos
                         WHEN u.tipo = 'ocorrencia' THEN coalesce((SELECT jsonb_agg(f.caminho ORDER BY f.created_at, f.id)
                                                                     FROM public.bmg_ocorrencia_fotos f WHERE f.ocorrencia_id = o.id), '[]'::jsonb)
                         ELSE '[]'::jsonb END,
           'contactos', (SELECT coalesce(jsonb_agg(c.j ORDER BY c.ord, c.j ->> 'nome'), '[]'::jsonb) FROM (
                           SELECT 1 AS ord, jsonb_build_object('papel', 'Gestor do edifício', 'nome', public.bmg_pessoa_nome(g.id),
                                                               'telefone', g.telefone_trabalho) AS j
                             FROM public.pessoas g WHERE g.id = e.gestor_pessoa_id AND g.deleted_at IS NULL
                           UNION ALL
                           SELECT 2, jsonb_build_object('papel', 'Portaria', 'nome', public.bmg_pessoa_nome(pp.id), 'telefone', pp.telefone_trabalho)
                             FROM public.bmg_equipa_atribuicoes a JOIN public.pessoas pp ON pp.id = a.pessoa_id AND pp.deleted_at IS NULL
                            WHERE a.edificio_id = e.id AND a.funcao = 'concierge' AND (a.desde IS NULL OR a.desde <= u.dia)
                              AND (a.ate IS NULL OR a.ate >= u.dia) AND NOT (a.pessoa_id = ANY (v_pessoas))
                           UNION ALL
                           SELECT 3, jsonb_build_object('papel', 'Contacto do edifício',
                                                        'nome', coalesce(nullif(btrim(e.contacto_nome), ''), nullif(btrim(e.admin_nome), '')),
                                                        'telefone', nullif(btrim(e.telefone), ''))
                            WHERE e.id IS NOT NULL AND (nullif(btrim(e.telefone), '') IS NOT NULL OR nullif(btrim(e.contacto_nome), '') IS NOT NULL
                                                        OR nullif(btrim(e.admin_nome), '') IS NOT NULL)) c),
           'ocorrencia', CASE WHEN o.id IS NOT NULL THEN jsonb_build_object(
                           'numero', o.numero, 'estado', o.estado, 'prioridade', o.prioridade, 'tipo', o.tipo,
                           'sla_limite', CASE WHEN o.sla_horas IS NOT NULL THEN o.criada_em + make_interval(hours => o.sla_horas) END,
                           'descricao', o.descricao) END,
           'equipamento', CASE WHEN q.id IS NOT NULL THEN jsonb_build_object('nome', q.nome, 'tipo', q.tipo, 'marca', q.marca) END)
           ORDER BY u.dia, u.feito, NOT u.corr, coalesce(u.hora_inicio, '99'), u.atraso DESC,
                    array_position(ARRAY['turno', 'ocorrencia', 'limpeza', 'revisao', 'inspecao'], u.tipo), u.ref_id), '[]'::jsonb)
    INTO v_all
    FROM u
    LEFT JOIN public.bmg_edificios e ON e.id = u.edificio_id
    LEFT JOIN public.bmg_limpeza_tarefas lt ON u.tipo = 'limpeza' AND lt.id = u.ref_id
    LEFT JOIN public.bmg_inspecoes i ON u.tipo = 'inspecao' AND i.id = u.ref_id
    LEFT JOIN public.bmg_ocorrencias o ON u.tipo = 'ocorrencia' AND o.id = u.ref_id
    LEFT JOIN public.bmg_equipamentos q ON q.id = CASE u.tipo WHEN 'revisao' THEN u.ref_id WHEN 'inspecao' THEN i.equipamento_id
                                                              WHEN 'ocorrencia' THEN o.equipamento_id END
    LEFT JOIN public.bmg_tarefa_tempos tp ON NOT u.feito AND u.dia = v_hoje AND tp.tipo = u.tipo AND tp.ref_id = u.ref_id
         AND tp.terminada_em IS NULL AND tp.pessoa_id = ANY (v_pessoas)
    LEFT JOIN public.bmg_espacos es ON es.id = CASE u.tipo WHEN 'limpeza' THEN lt.espaco_id WHEN 'ocorrencia' THEN o.espaco_id
                                                           WHEN 'turno' THEN NULL ELSE q.espaco_id END;

  SELECT coalesce(jsonb_agg(t - 'dia'), '[]'::jsonb) INTO v_t FROM jsonb_array_elements(v_all) t WHERE (t ->> 'dia')::date = v_dia;
  SELECT jsonb_agg(jsonb_build_object('dia', d::date, 'n', (SELECT count(*) FROM jsonb_array_elements(v_all) t WHERE (t ->> 'dia')::date = d::date))
                   ORDER BY d)
    INTO v_s FROM generate_series(v_dia, v_fim, interval '1 day') d;

  SELECT jsonb_build_object('pessoa_id', p.id, 'nome', public.bmg_pessoa_nome(p.id), 'primeiro_nome', p.primeiro_nome, 'cargo', p.cargo,
                            'empresa', public.bmg_nome_curto(p.organization_id), 'organization_id', p.organization_id)
    INTO v_pessoa FROM public.pessoas p WHERE p.id = v_p;

  v_perm := jsonb_build_object(
    'limpeza_registar',     EXISTS (SELECT 1 FROM unnest(v_porgs) g WHERE public.bmg_pode('bmg.limpeza.registar', g) OR public.bmg_pode('bmg.limpeza.editar', g)),
    'manutencao_registar',  EXISTS (SELECT 1 FROM unnest(v_porgs) g WHERE public.bmg_pode('bmg.manutencao.registar', g) OR public.bmg_pode('bmg.manutencao.editar', g)),
    'ocorrencias_executar', EXISTS (SELECT 1 FROM unnest(v_porgs) g WHERE public.bmg_pode('bmg.ocorrencias.executar', g) OR public.bmg_pode('bmg.ocorrencias.editar', g)),
    'concierge_registar',   EXISTS (SELECT 1 FROM unnest(v_porgs) g WHERE public.bmg_pode('bmg.concierge.registar', g) OR public.bmg_pode('bmg.concierge.editar', g)));

  RETURN jsonb_build_object('dia', v_dia, 'hoje', v_hoje, 'pessoa', v_pessoa, 'tarefas', v_t, 'semana', v_s, 'permissoes', v_perm);
END;
$function$;

CREATE OR REPLACE FUNCTION public.bmg_ler_agenda(p_org uuid DEFAULT NULL::uuid, p_inicio date DEFAULT NULL::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_ini date := coalesce(p_inicio, public.bmg_hoje());
  v_orgs uuid[]; v_pessoas uuid[]; v_proprias uuid[]; v_so_proprio boolean := false;
  v_p jsonb; v_b jsonb;
  v_e_conc uuid[]; v_e_limp uuid[]; v_e_man uuid[]; v_e_fm uuid[]; v_e_oc uuid[];
  v_r_conc uuid[]; v_r_conc_ed uuid[]; v_vagos int;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  v_ini := v_ini - (extract(isodow FROM v_ini)::int - 1);
  v_orgs := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.equipas.ver') o
                   WHERE public.org_modulo_ativo(o, 'bmg_edificios') AND (p_org IS NULL OR o = p_org));
  v_proprias := ARRAY(SELECT pc.pessoa_id FROM public.pessoas_contas pc JOIN public.anew_users u ON u.id = pc.anew_user_id
                       WHERE u.auth_user_id = auth.uid() AND u.deleted_at IS NULL AND pc.revogada_em IS NULL
                         AND (p_org IS NULL OR pc.organization_id = p_org)
                         AND public.org_modulo_ativo(pc.organization_id, 'bmg_edificios')
                         AND (public.bmg_pode('bmg.edificios.ver', pc.organization_id) OR public.bmg_pode('bmg.tecnico.area', pc.organization_id)));
  IF cardinality(v_orgs) = 0 THEN
    IF cardinality(v_proprias) = 0 THEN
      RAISE EXCEPTION 'BMG002: Sem permissão para ver a agenda desta empresa.' USING ERRCODE = '42501';
    END IF;
    v_so_proprio := true;
    v_pessoas := v_proprias;
  ELSE
    v_pessoas := ARRAY(SELECT p.id FROM public.pessoas p
                        WHERE p.organization_id = ANY (v_orgs) AND p.deleted_at IS NULL AND p.estado_registo = 'activo'
                          AND (p.data_saida IS NULL OR p.data_saida >= v_ini)) || v_proprias;
  END IF;

  -- empresas (com o módulo ativo) onde a sessão pode gravar cada tipo de bloco
  v_e_conc := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.concierge.editar') o WHERE public.org_modulo_ativo(o, 'bmg_edificios'));
  v_e_limp := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.limpeza.editar') o WHERE public.org_modulo_ativo(o, 'bmg_edificios'));
  v_e_man  := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.manutencao.editar') o WHERE public.org_modulo_ativo(o, 'bmg_edificios'));
  v_e_fm   := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.fm.editar') o WHERE public.org_modulo_ativo(o, 'bmg_edificios'));
  v_e_oc   := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.ocorrencias.editar') o WHERE public.org_modulo_ativo(o, 'bmg_edificios'));
  -- turnos vagos: a mesma leitura da tabela dos turnos (bmg_concierge_turnos_ler); nunca em so_proprio
  v_r_conc    := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.concierge.ver'));
  v_r_conc_ed := ARRAY(SELECT public.bmg_edificios_dono_perm('bmg.concierge.ver'));

  SELECT coalesce(jsonb_agg(jsonb_build_object('dia', b.dia, 'pessoa_id', b.pessoa_id, 'tipo', b.tipo, 'ref_id', b.ref_id,
                    'edificio_id', b.edificio_id, 'edificio_nome', e.nome, 'titulo', b.titulo, 'detalhe', b.detalhe,
                    'atraso', b.atraso, 'ordem', b.ordem, 'duracao_min', b.duracao_min, 'tempo', CASE WHEN tp.id IS NOT NULL THEN public.bmg_tempo_json(tp) END, 'espaco', d.espaco, 'prioridade', d.prioridade,
                    'hora_inicio', b.hora_inicio, 'hora_fim', b.hora_fim, 'dia_original', b.dia_original, 'serie', b.serie,
                    'ajustado', b.ajustado, 'pode_dia', z.pode, 'pode_pessoa', z.pode, 'validacao', public.bmg_val_bloco(b.tipo, b.ref_id))
                    ORDER BY b.dia, b.pessoa_id, b.ordem, b.titulo), '[]'::jsonb)
    INTO v_b
    FROM public.bmg_agenda_blocos(v_ini, v_pessoas, NOT v_so_proprio) b LEFT JOIN public.bmg_edificios e ON e.id = b.edificio_id
    LEFT JOIN LATERAL public.bmg_bloco_resumo(b.tipo, b.ref_id) d ON true
    LEFT JOIN public.bmg_tarefa_tempos tp ON tp.tipo = b.tipo AND tp.ref_id = b.ref_id AND tp.pessoa_id = b.pessoa_id AND tp.terminada_em IS NULL
         AND (b.tipo <> 'limpeza' OR b.dia = public.bmg_hoje())
    CROSS JOIN LATERAL (SELECT coalesce(CASE b.tipo
             WHEN 'turno'      THEN b.organization_id = ANY (v_e_conc)
                                    OR (b.dona_id = ANY (v_e_conc) AND public.org_modulo_ativo(b.organization_id, 'bmg_edificios'))
             WHEN 'limpeza'    THEN b.organization_id = ANY (v_e_limp)
                                    OR (b.dona_id = ANY (v_e_limp) AND public.org_modulo_ativo(b.organization_id, 'bmg_edificios'))
             WHEN 'revisao'    THEN b.organization_id = ANY (v_e_man)
             WHEN 'inspecao'   THEN b.organization_id = ANY (v_e_man)
             WHEN 'backlog'    THEN b.organization_id = ANY (v_e_fm)
             WHEN 'ocorrencia' THEN b.organization_id = ANY (v_e_oc)
             ELSE false END, false) AS pode) z
   WHERE b.pessoa_id IS NOT NULL
      OR (b.pessoa_id IS NULL AND b.tipo = 'turno' AND NOT v_so_proprio
          AND public.org_modulo_ativo(b.organization_id, 'bmg_edificios')
          AND (p_org IS NULL OR b.organization_id = p_org OR b.dona_id = p_org)
          AND (b.organization_id = ANY (v_r_conc) OR b.edificio_id = ANY (v_r_conc_ed)));
  v_vagos := (SELECT count(*) FROM jsonb_array_elements(v_b) x WHERE x -> 'pessoa_id' = 'null'::jsonb);

  SELECT coalesce(jsonb_agg(jsonb_build_object('pessoa_id', p.id, 'nome', public.bmg_pessoa_nome(p.id), 'primeiro_nome', p.primeiro_nome,
                    'cargo', p.cargo, 'organization_id', p.organization_id, 'empresa', public.bmg_nome_curto(p.organization_id),
                    'n_blocos', coalesce(c.blocos, 0), 'carga_pct', coalesce(c.carga_pct, 0), 'minutos', coalesce(c.minutos, 0),
                    'sem_duracao', coalesce(c.sem_duracao, 0), 'minutos_semana', c.minutos_semana,
                    'minutos_dia', to_jsonb(public.bmg_horario_minutos(p.id, p.organization_id, v_ini)))
                    ORDER BY public.bmg_nome_curto(p.organization_id), public.bmg_pessoa_nome(p.id)), '[]'::jsonb)
    INTO v_p
    FROM public.pessoas p LEFT JOIN public.bmg_carga_semana(v_ini, v_pessoas) c ON c.pessoa_id = p.id WHERE p.id = ANY (v_pessoas);

  RETURN jsonb_build_object('inicio', v_ini, 'fim', v_ini + 6, 'hoje', public.bmg_hoje(),
                            'dias', (SELECT jsonb_agg(d::date ORDER BY d) FROM generate_series(v_ini, v_ini + 6, interval '1 day') d),
                            'so_proprio', v_so_proprio, 'pessoas', v_p, 'blocos', v_b, 'vagos_n', v_vagos);
END;
$function$;

CREATE OR REPLACE FUNCTION public.bmg_ler_bloco(p_tipo text, p_ref uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_minhas uuid[];
  v_org uuid; v_ed uuid; v_pessoa uuid; v_r jsonb; v_ver boolean := false; v_minha boolean;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  v_minhas := ARRAY(SELECT public.bmg_pessoas_da_sessao());

  IF p_tipo = 'limpeza' THEN
    SELECT t.organization_id, t.edificio_id, t.responsavel_pessoa_id,
           jsonb_build_object('notas', t.notas, 'frequencia_dias', t.frequencia_dias, 'espaco', s.nome, 'ultima_em', t.ultima_em)
           || coalesce((SELECT jsonb_build_object('ultima_em', r.feita_em, 'ultima_por', public.bmg_pessoa_nome(r.pessoa_id), 'ultima_nota', r.nota)
                          FROM public.bmg_limpeza_registos r WHERE r.tarefa_id = t.id AND r.anulado_em IS NULL
                         ORDER BY r.feita_em DESC, r.registado_em DESC LIMIT 1), '{}'::jsonb)
      INTO v_org, v_ed, v_pessoa, v_r
      FROM public.bmg_limpeza_tarefas t LEFT JOIN public.bmg_espacos s ON s.id = t.espaco_id WHERE t.id = p_ref;
    v_ver := v_org IN (SELECT public.bmg_orgs_com_perm('bmg.limpeza.ver')) OR v_ed IN (SELECT public.bmg_edificios_dono_perm('bmg.limpeza.ver'));
  ELSIF p_tipo = 'revisao' THEN
    SELECT q.organization_id, q.edificio_id, q.tecnico_pessoa_id,
           jsonb_build_object('notas', q.notas, 'espaco', s.nome, 'equipamento', q.nome, 'equipamento_tipo', q.tipo, 'marca', q.marca,
                              'equipamento_estado', q.estado, 'validade', q.proxima_revisao, 'visitas_ano', q.visitas_ano,
                              'subcontratado', q.subcontratado, 'ultima_em', q.ultima_revisao)
           || coalesce((SELECT jsonb_build_object('ultima_em', r.dia, 'ultima_por', public.bmg_pessoa_nome(r.pessoa_id), 'ultima_nota', r.nota)
                          FROM public.bmg_manutencao_registos r WHERE r.tipo = 'revisao' AND r.equipamento_id = q.id AND r.anulado_em IS NULL
                         ORDER BY r.dia DESC, r.registado_em DESC LIMIT 1), '{}'::jsonb)
      INTO v_org, v_ed, v_pessoa, v_r
      FROM public.bmg_equipamentos q LEFT JOIN public.bmg_espacos s ON s.id = q.espaco_id WHERE q.id = p_ref;
    v_ver := v_org IN (SELECT public.bmg_orgs_com_perm('bmg.manutencao.ver')) OR v_ed IN (SELECT public.bmg_edificios_dono_perm('bmg.edificios.ver'));
  ELSIF p_tipo = 'inspecao' THEN
    SELECT i.organization_id, i.edificio_id, i.tecnico_pessoa_id,
           jsonb_build_object('notas', i.notas, 'espaco', s.nome, 'equipamento', q.nome, 'equipamento_tipo', q.tipo, 'marca', q.marca,
                              'equipamento_estado', q.estado, 'validade', i.validade, 'entidade', i.entidade_inspetora, 'ultima_em', i.ultima)
           || coalesce((SELECT jsonb_build_object('ultima_em', r.dia, 'ultima_por', public.bmg_pessoa_nome(r.pessoa_id), 'ultima_nota', r.nota)
                          FROM public.bmg_manutencao_registos r WHERE r.tipo = 'inspecao' AND r.inspecao_id = i.id AND r.anulado_em IS NULL
                         ORDER BY r.dia DESC, r.registado_em DESC LIMIT 1), '{}'::jsonb)
      INTO v_org, v_ed, v_pessoa, v_r
      FROM public.bmg_inspecoes i LEFT JOIN public.bmg_equipamentos q ON q.id = i.equipamento_id
      LEFT JOIN public.bmg_espacos s ON s.id = q.espaco_id WHERE i.id = p_ref;
    v_ver := v_org IN (SELECT public.bmg_orgs_com_perm('bmg.manutencao.ver')) OR v_ed IN (SELECT public.bmg_edificios_dono_perm('bmg.edificios.ver'));
  ELSIF p_tipo = 'ocorrencia' THEN
    -- quem reportou e o contacto ficam na ficha da ocorrência
    SELECT o.organization_id, o.edificio_id, o.responsavel_pessoa_id,
           jsonb_build_object('notas', o.descricao, 'espaco', s.nome, 'equipamento', q.nome, 'marca', q.marca, 'prioridade', o.prioridade,
                              'estado', o.estado, 'origem', o.origem, 'categoria', o.categoria, 'criada_em', o.criada_em,
                              'sla_limite', CASE WHEN o.sla_horas IS NOT NULL THEN o.criada_em + make_interval(hours => o.sla_horas) END,
                              'acesso_notas', o.acesso_notas,
                              'fotos', (SELECT coalesce(jsonb_agg(f.caminho ORDER BY f.created_at, f.id), '[]'::jsonb)
                                          FROM public.bmg_ocorrencia_fotos f WHERE f.ocorrencia_id = o.id))
      INTO v_org, v_ed, v_pessoa, v_r
      FROM public.bmg_ocorrencias o LEFT JOIN public.bmg_espacos s ON s.id = o.espaco_id
      LEFT JOIN public.bmg_equipamentos q ON q.id = o.equipamento_id WHERE o.id = p_ref;
    v_ver := v_org IN (SELECT public.bmg_orgs_com_perm('bmg.ocorrencias.ver')) OR v_ed IN (SELECT public.bmg_edificios_grupo_oc());
  ELSIF p_tipo = 'backlog' THEN
    SELECT b.organization_id, b.edificio_id, coalesce(b.responsavel_pessoa_id, e.gestor_pessoa_id),
           jsonb_build_object('notas', b.notas, 'espaco', s.nome, 'prioridade', b.prioridade, 'estado', b.estado, 'horizonte', b.horizonte)
           -- a estimativa só a quem já vê o FM
           || CASE WHEN b.organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.fm.ver')) THEN jsonb_build_object('estimativa', b.estimativa) ELSE '{}'::jsonb END
      INTO v_org, v_ed, v_pessoa, v_r
      FROM public.bmg_fm_backlog b JOIN public.bmg_edificios e ON e.id = b.edificio_id
      LEFT JOIN public.bmg_espacos s ON s.id = b.espaco_id WHERE b.id = p_ref;
    v_ver := v_org IN (SELECT public.bmg_orgs_com_perm('bmg.fm.ver'));
  ELSIF p_tipo = 'turno' THEN
    SELECT t.organization_id, t.edificio_id, t.pessoa_id, jsonb_build_object('notas', t.notas)
      INTO v_org, v_ed, v_pessoa, v_r FROM public.bmg_concierge_turnos t WHERE t.id = p_ref;
    v_ver := v_org IN (SELECT public.bmg_orgs_com_perm('bmg.concierge.ver')) OR v_ed IN (SELECT public.bmg_edificios_dono_perm('bmg.concierge.ver'));
  ELSE
    RAISE EXCEPTION 'BMG005: tipo de bloco desconhecido (%).', coalesce(p_tipo, 'vazio') USING ERRCODE = '22023';
  END IF;

  -- é minha (também quando me foi passada só por um dia)
  v_minha := coalesce(v_pessoa = ANY (v_minhas), false)
    OR EXISTS (SELECT 1 FROM public.bmg_agenda_ajustes a WHERE a.tipo = p_tipo AND a.ref_id = p_ref AND a.nova_pessoa_id = ANY (v_minhas)
                  AND coalesce(a.novo_dia, a.dia_original) >= public.bmg_hoje() - 7);
  IF v_org IS NULL OR NOT public.org_modulo_ativo(v_org, 'bmg_edificios') OR NOT (coalesce(v_ver, false) OR v_minha) THEN
    RAISE EXCEPTION 'BMG004: Tarefa não encontrada.' USING ERRCODE = 'P0002';
  END IF;
  -- o tempo: o de agora e o da última vez a quem vê a tarefa no módulo (os próprios, sempre); o habitual só a quem a vê no módulo
  IF p_tipo IN ('limpeza', 'revisao', 'inspecao', 'ocorrencia') THEN
    v_r := v_r || jsonb_build_object(
      'tempo', (SELECT public.bmg_tempo_json(t) || jsonb_build_object('pessoa', public.bmg_pessoa_nome(t.pessoa_id)) FROM public.bmg_tarefa_tempos t
                 WHERE t.tipo = p_tipo AND t.ref_id = p_ref AND t.terminada_em IS NULL AND (coalesce(v_ver, false) OR t.pessoa_id = ANY (v_minhas))
                 ORDER BY t.a_contar_desde DESC NULLS LAST, t.comecada_em DESC LIMIT 1),
      'ultimo_real_min', (SELECT public.bmg_tempo_do_registo(p_tipo, p_ref, t.registo_id) -> 'real_min' FROM public.bmg_tarefa_tempos t
                           WHERE t.tipo = p_tipo AND t.ref_id = p_ref AND t.terminada_em IS NOT NULL AND (coalesce(v_ver, false) OR t.pessoa_id = ANY (v_minhas))
                           ORDER BY t.terminada_em DESC LIMIT 1))
      || CASE WHEN coalesce(v_ver, false) THEN public.bmg_tempo_habitual(p_tipo, p_ref) ELSE '{}'::jsonb END;
  END IF;
  RETURN v_r || (SELECT jsonb_build_object('edificio', e.nome, 'morada', e.morada) FROM public.bmg_edificios e WHERE e.id = v_ed);
END;
$function$;

CREATE OR REPLACE FUNCTION public.bmg_ler_por_validar(p_org uuid DEFAULT NULL::uuid, p_estado text DEFAULT 'por_validar'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_est text := lower(btrim(coalesce(p_estado, 'por_validar')));
  v_orgs uuid[]; v_eds uuid[]; v_amb uuid[]; v_minhas uuid[];
  v_hoje date := public.bmg_hoje();
  v_ini_hoje timestamptz := (public.bmg_hoje()::timestamp AT TIME ZONE 'Europe/Lisbon');
  v_itens jsonb; v_cont jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  IF v_est NOT IN ('por_validar', 'correcao', 'validada') THEN
    RAISE EXCEPTION 'BMG005: estado tem de ser «por_validar», «correcao» ou «validada».' USING ERRCODE = '22023';
  END IF;
  v_orgs := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.tarefas.validar') o WHERE public.org_modulo_ativo(o, 'bmg_edificios'));
  IF cardinality(v_orgs) = 0 THEN
    RAISE EXCEPTION 'BMG002: Sem permissão para validar tarefas.' USING ERRCODE = '42501';
  END IF;
  v_eds := ARRAY(SELECT e.id FROM public.bmg_edificios e WHERE e.deleted_at IS NULL AND e.organization_id = ANY (v_orgs));
  v_amb := CASE WHEN p_org IS NULL THEN NULL ELSE ARRAY(SELECT public.bmg_orgs_ambito(p_org)) END;
  v_minhas := ARRAY(SELECT public.bmg_pessoas_da_sessao());

  WITH b AS (
    SELECT x.* FROM public.bmg_val_base(NULL) x
     WHERE x.cat IN ('por_validar', 'correcao', 'validada')
       AND (x.organization_id = ANY (v_orgs) OR x.edificio_id = ANY (v_eds))
       AND public.org_modulo_ativo(x.organization_id, 'bmg_edificios')
       AND (v_amb IS NULL OR x.organization_id = ANY (v_amb) OR x.dona_id = ANY (v_amb))
  ),
  s AS (
    SELECT a.edificio_id, string_agg(DISTINCT public.bmg_pessoa_nome(a.pessoa_id), ', ') AS nomes,
           bool_or(a.pessoa_id = ANY (v_minhas)) AS sou
      FROM public.bmg_equipa_atribuicoes a
     WHERE a.funcao = 'supervisor' AND (a.desde IS NULL OR a.desde <= v_hoje) AND (a.ate IS NULL OR a.ate >= v_hoje)
       AND a.edificio_id IN (SELECT b.edificio_id FROM b)
     GROUP BY a.edificio_id
  )
  SELECT
    (SELECT coalesce(jsonb_agg(jsonb_build_object(
        'tipo', b.tipo, 'registo_id', b.id, 'ref_id', b.ref_id,
        'edificio_id', b.edificio_id, 'edificio_nome', e.nome,
        'organization_id', b.organization_id, 'empresa_nome', public.bmg_nome_curto(b.organization_id),
        'titulo', b.titulo, 'espaco', es.nome,
        'pessoa_id', b.pessoa_id, 'pessoa_nome', public.bmg_pessoa_nome(b.pessoa_id),
        'feita_em', b.feita_em, 'dia', b.dia, 'nota', b.nota, 'fotos', coalesce(b.fotos, '[]'::jsonb),
        'resultado', b.resultado, 'ocorrencia_criada_id', b.ocorrencia_criada_id,
        'validacao', b.validacao, 'motivo_correcao', b.motivo_correcao,
        'validado_por_nome', b.validado_por_nome, 'validado_em', b.validado_em,
        'horas_espera', round((extract(epoch FROM (CASE WHEN b.cat = 'por_validar' THEN now() ELSE coalesce(b.validado_em, now()) END
                                                    - b.feita_em)) / 3600.0)::numeric, 1),
        'atrasada', b.cat = 'por_validar' AND b.feita_em < now() - interval '48 hours',
        'supervisor_nome', s.nomes, 'sou_supervisor', coalesce(s.sou, false),
        'pode_validar', b.cat = 'por_validar'
                        AND NOT coalesce(b.pessoa_id = ANY (v_minhas), false)
                        AND b.registado_por IS DISTINCT FROM auth.uid())
        || public.bmg_tempo_do_registo(b.tipo, b.ref_id, b.id)
        ORDER BY CASE WHEN v_est = 'validada' THEN NULL ELSE NOT coalesce(s.sou, false) END,
                 CASE WHEN v_est = 'validada' THEN -extract(epoch FROM b.validado_em) ELSE extract(epoch FROM b.feita_em) END,
                 b.tipo, b.id), '[]'::jsonb)
       FROM (SELECT * FROM b WHERE b.cat = v_est ORDER BY CASE WHEN v_est = 'validada' THEN b.validado_em END DESC NULLS LAST, b.feita_em LIMIT 300) b
       LEFT JOIN s ON s.edificio_id = b.edificio_id
       LEFT JOIN public.bmg_edificios e ON e.id = b.edificio_id
       LEFT JOIN public.bmg_espacos es ON es.id = b.espaco_id),
    (SELECT jsonb_build_object('por_validar', count(*) FILTER (WHERE b.cat = 'por_validar'),
                               'correcao', count(*) FILTER (WHERE b.cat = 'correcao'),
                               'validadas_hoje', count(*) FILTER (WHERE b.cat = 'validada' AND b.validado_em >= v_ini_hoje),
                               'atrasadas', count(*) FILTER (WHERE b.cat = 'por_validar' AND b.feita_em < now() - interval '48 hours'))
       FROM b)
    INTO v_itens, v_cont;

  RETURN jsonb_build_object('estado', v_est, 'itens', v_itens, 'contagens', v_cont);
END;
$function$;

COMMIT;
