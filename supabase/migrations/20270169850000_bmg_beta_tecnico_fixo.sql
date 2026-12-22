-- ==============================================================================
-- 20270169850000 — BMG Beta: um técnico fixo em cada rotina (22/12/2026)
-- ==============================================================================
-- 1. Cada rotina passa a poder ter o seu técnico. As tarefas que ela gera entram logo na agenda dele.
-- 2. Se nesse dia ele está ausente ou já tem outra tarefa a essa hora, essa tarefa fica «Por atribuir», para a equipa escolher alguém.
-- 3. bmg_beta_rotinas_tecnico(rotinas, pessoa): dá (ou tira) o técnico a uma ou a muitas rotinas e passa-lhe as tarefas que ainda não
--    começaram. Quem já foi escolhido à mão para um dia (uma substituição) fica como está.
-- 4. As tarefas das quatro semanas seguintes passam a nascer sozinhas todas as noites (pg_cron), sem ninguém carregar em «Gerar».
-- 5. Já não nascem tarefas para uma hora que passou (uma rotina das 7 h criada às 15 h começa no dia seguinte).
-- Não apaga nem altera linhas que já existem: as rotinas de agora ficam sem técnico até alguém o escolher.
-- Reversão da tarefa da noite: SELECT cron.unschedule('bmg-beta-rotinas-diario');
-- SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regprocedure('public.bmg_beta_tarefa_recebida(uuid)') IS NULL THEN
    RAISE EXCEPTION 'G1: falta correr primeiro o «BMG 5» (20270169600000).';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    RAISE EXCEPTION 'G1: falta a extensão pg_cron.';
  END IF;
  IF to_regprocedure('public.bmg_beta_rotinas_tecnico(uuid[],uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'G2: esta migração já correu.';
  END IF;
END;
$guardas$;

-- ---------- 1. O técnico da rotina ----------
ALTER TABLE public.bmg_beta_rotinas
  ADD COLUMN tecnico_pessoa_id uuid NULL REFERENCES public.pessoas (id) ON DELETE SET NULL,
  ADD COLUMN tecnico_nome      text NULL CHECK (tecnico_nome IS NULL OR length(tecnico_nome) <= 200);
COMMENT ON COLUMN public.bmg_beta_rotinas.tecnico_pessoa_id IS 'O técnico fixo: as tarefas novas desta rotina nascem na agenda dele, se estiver livre.';
CREATE INDEX bmg_beta_rotinas_tecnico_idx ON public.bmg_beta_rotinas (tecnico_pessoa_id) WHERE tecnico_pessoa_id IS NOT NULL;

-- Uma pessoa que pode ser técnico desta mãe: ativa, de uma filha direta e com cargo de técnico (as regras de bmg_beta_atribuir_tarefa).
CREATE FUNCTION public.bmg_beta_tecnico_da_mae(p_org uuid, p_pessoa uuid)
RETURNS TABLE (nome text, empresa_id uuid) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT p.nome_completo::text, p.organization_id
    FROM public.pessoas p
   WHERE p.id = p_pessoa AND p.deleted_at IS NULL AND p.estado_registo = 'activo'
     AND EXISTS (SELECT 1 FROM public.anew_hierarchy h
                  WHERE h.parent_org_id = p_org AND h.child_org_id = p.organization_id AND lower(h.relationship_type) = 'parent_of')
     AND public.fn_rh_pessoa_tecnica(p.organization_id, p.id)
$function$;

-- O nome e a empresa vêm sempre da pessoa. Só se confirma a pessoa quando ela muda: quem saiu da empresa não impede de parar a rotina.
CREATE FUNCTION public.bmg_beta_trg_rotina_tecnico()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v record;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.tecnico_pessoa_id IS NOT DISTINCT FROM OLD.tecnico_pessoa_id THEN
    NEW.tecnico_nome := OLD.tecnico_nome;
    IF NEW.tecnico_pessoa_id IS NOT NULL AND NEW.empresa_responsavel_id IS NOT NULL
       AND NEW.empresa_responsavel_id IS DISTINCT FROM OLD.empresa_responsavel_id THEN
      RAISE EXCEPTION 'BMS103: a rotina tem um técnico fixo. Tire o técnico antes de mudar a empresa.' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.tecnico_pessoa_id IS NULL THEN
    NEW.tecnico_nome := NULL;
    -- a empresa veio com o técnico e sai com ele: volta a do serviço (a não ser que se tenha escolhido outra ao mesmo tempo)
    IF TG_OP = 'UPDATE' AND NEW.empresa_responsavel_id IS NOT DISTINCT FROM OLD.empresa_responsavel_id THEN
      NEW.empresa_responsavel_id := coalesce(
        (SELECT h.child_org_id FROM public.anew_hierarchy h JOIN public.org_perfil op ON op.organization_id = h.child_org_id AND op.tipo_negocio = NEW.servico
          WHERE h.parent_org_id = NEW.organization_id AND lower(h.relationship_type) = 'parent_of' LIMIT 1), NEW.empresa_responsavel_id);
    END IF;
    RETURN NEW;
  END IF;
  -- este gatilho corre antes das regras de acesso: sem isto, a resposta dizia a quem está de fora se uma pessoa é técnico da empresa
  IF (SELECT auth.uid()) IS NOT NULL AND NOT public.bmg_beta_pode_editar(NEW.organization_id) THEN
    RAISE EXCEPTION 'BMS104: sem permissão para mudar estas rotinas.' USING ERRCODE = '42501';
  END IF;
  SELECT x.nome, x.empresa_id INTO v FROM public.bmg_beta_tecnico_da_mae(NEW.organization_id, NEW.tecnico_pessoa_id) x;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'BMS104: essa pessoa não é técnico das subempresas.' USING ERRCODE = '23514';
  END IF;
  NEW.tecnico_nome := left(v.nome, 200);
  NEW.empresa_responsavel_id := v.empresa_id;
  RETURN NEW;
END;
$function$;
-- «a_tecnico» corre antes de «validar» (ordem alfabética): a empresa que fica é também validada
CREATE TRIGGER bmg_beta_rotinas_a_tecnico BEFORE INSERT OR UPDATE ON public.bmg_beta_rotinas
  FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_rotina_tecnico();

-- ---------- 2. Entregar as tarefas ao técnico da rotina ----------
-- Sem verificação de quem chama: só a usam a geração e a RPC de baixo. Uma a uma e pela hora, para duas tarefas à mesma hora não irem
-- as duas para a mesma pessoa. As regras são as de bmg_beta_atribuir_tarefa: ausência do dia inteiro ou outra tarefa a essa hora.
-- O que não se pode entregar fica «Por atribuir». Devolve quantas entregou.
CREATE FUNCTION public.bmg_beta_entregar_interno(p_tarefas uuid[])
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  g record; t record; v record;
  v_n integer := 0;
BEGIN
  FOR g IN
    SELECT DISTINCT r.organization_id AS org, r.tecnico_pessoa_id AS pessoa
      FROM public.bmg_beta_tarefas x JOIN public.bmg_beta_rotinas r ON r.id = x.rotina_id
     WHERE x.id = ANY (p_tarefas) AND r.tecnico_pessoa_id IS NOT NULL
     ORDER BY 2, 1
  LOOP
    -- o mesmo trinco de bmg_beta_atribuir_tarefa: ninguém lhe dá outra tarefa a meio
    PERFORM pg_advisory_xact_lock(hashtext('bmg_beta_tecnico:' || g.pessoa::text));
    SELECT x.nome, x.empresa_id INTO v FROM public.bmg_beta_tecnico_da_mae(g.org, g.pessoa) x;
    CONTINUE WHEN NOT FOUND;   -- já não é técnico: fica para a equipa
    FOR t IN
      SELECT x.id, x.inicio_previsto AS ini, x.inicio_previsto + make_interval(mins => x.duracao_min) AS fim
        FROM public.bmg_beta_tarefas x JOIN public.bmg_beta_rotinas r ON r.id = x.rotina_id
       WHERE x.id = ANY (p_tarefas) AND r.organization_id = g.org AND r.tecnico_pessoa_id = g.pessoa
         AND x.estado = 'por_atribuir' AND x.deleted_at IS NULL AND x.inicio_previsto > now()
       ORDER BY x.inicio_previsto, x.id
    LOOP
      UPDATE public.bmg_beta_tarefas x
         SET tecnico_pessoa_id = g.pessoa, tecnico_nome = left(v.nome, 200), atribuida_em = now(), estado = 'atribuida', empresa_responsavel_id = v.empresa_id
       WHERE x.id = t.id AND x.estado = 'por_atribuir' AND x.deleted_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM public.pessoas_ausencias_dias d
                          WHERE d.pessoa_id = g.pessoa AND d.estado = 'aprovado'
                            AND d.data BETWEEN (t.ini AT TIME ZONE 'Europe/Lisbon')::date AND ((t.fim - interval '1 second') AT TIME ZONE 'Europe/Lisbon')::date
                          GROUP BY d.data HAVING sum(d.fraccao_dia) >= 1)
         AND NOT EXISTS (SELECT 1 FROM public.bmg_beta_tarefas o
                          WHERE o.tecnico_pessoa_id = g.pessoa AND o.id <> t.id AND o.deleted_at IS NULL AND o.estado IN ('atribuida', 'em_curso')
                            -- uma tarefa dura no máximo um dia: não é preciso ler a história toda
                            AND o.inicio_previsto > t.ini - interval '25 hours' AND o.inicio_previsto < t.fim AND o.inicio_previsto + make_interval(mins => o.duracao_min) > t.ini);
      IF FOUND THEN
        v_n := v_n + 1;
      END IF;
    END LOOP;
  END LOOP;
  RETURN v_n;
END;
$function$;

-- A geração de sempre (20270168000000), com duas mudanças: só cria o que ainda está por vir e entrega as tarefas novas ao técnico da
-- rotina. Só as novas: uma tarefa a que a equipa tirou o técnico não volta para ele na noite seguinte.
CREATE OR REPLACE FUNCTION public.bmg_beta_gerar_tarefas_interno(p_org uuid, p_ate date DEFAULT NULL, p_rotina uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_hoje date := (now() AT TIME ZONE 'Europe/Lisbon')::date;
  v_ate  date;
  v_ids  uuid[];
BEGIN
  IF p_org IS NULL THEN
    RETURN 0;
  END IF;
  v_ate := least(coalesce(p_ate, v_hoje + 28), v_hoje + 120);
  IF v_ate < v_hoje THEN
    RETURN 0;
  END IF;

  -- a mesma ordem de bmg_beta_rotinas_tecnico: a geração da noite e uma troca de técnico não ficam presas uma na outra
  PERFORM 1 FROM public.bmg_beta_rotinas r
   WHERE r.organization_id = p_org AND r.ativa AND r.deleted_at IS NULL AND (p_rotina IS NULL OR r.id = p_rotina)
   ORDER BY r.id FOR KEY SHARE;

  WITH novas AS (
    INSERT INTO public.bmg_beta_tarefas (organization_id, cliente_id, edificio_id, ativo_id, origem, rotina_id, servico, titulo, descricao,
                                         especialidade, empresa_responsavel_id, inicio_previsto, duracao_min, estado)
    SELECT r.organization_id, c.cliente_id, r.edificio_id, r.ativo_id, 'rotina', r.id, r.servico, r.nome, r.descricao,
           r.especialidade, r.empresa_responsavel_id, (d.dia + r.hora_inicio) AT TIME ZONE 'Europe/Lisbon', r.duracao_min, 'por_atribuir'
      FROM public.bmg_beta_rotinas r
      JOIN public.bmg_beta_contratos c ON c.id = r.contrato_id AND c.organization_id = r.organization_id
     CROSS JOIN LATERAL public.bmg_beta_datas_rotina(r.frequencia, r.dias_semana, r.data_inicio,
                                                     greatest(v_hoje, r.data_inicio, c.data_inicio),
                                                     least(v_ate, r.data_fim, c.data_fim)) AS d(dia)
     WHERE r.organization_id = p_org AND r.ativa AND r.deleted_at IS NULL
       AND c.estado = 'ativo' AND c.deleted_at IS NULL
       AND (p_rotina IS NULL OR r.id = p_rotina)
       AND (d.dia + r.hora_inicio) AT TIME ZONE 'Europe/Lisbon' > now()
       -- uma ocorrência por rotina e por dia: se a hora mudou sem passar pelo «refazer», não se cria outra no mesmo dia
       AND NOT EXISTS (SELECT 1 FROM public.bmg_beta_tarefas x
                        WHERE x.rotina_id = r.id AND x.deleted_at IS NULL
                          AND (x.inicio_previsto AT TIME ZONE 'Europe/Lisbon')::date = d.dia)
    ON CONFLICT (rotina_id, inicio_previsto) WHERE rotina_id IS NOT NULL AND deleted_at IS NULL DO NOTHING
    RETURNING id
  )
  SELECT coalesce(array_agg(n.id), '{}'::uuid[]) INTO v_ids FROM novas n;

  IF cardinality(v_ids) > 0 THEN
    PERFORM public.bmg_beta_entregar_interno(v_ids);
  END IF;
  RETURN cardinality(v_ids);
END;
$function$;

-- ---------- 3. Dar um técnico a uma ou a muitas rotinas ----------
-- p_pessoa nulo tira o técnico. Mexe só nas tarefas por vir que ainda não começaram e que estão sem ninguém ou com o técnico que sai.
-- Repetir com o mesmo técnico volta a tentar as que ficaram por entregar. Devolve {tarefas: quantas estavam em causa, entregues: quantas ficaram com ele}.
CREATE FUNCTION public.bmg_beta_rotinas_tecnico(p_rotinas uuid[], p_pessoa uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_pedidas   uuid[] := ARRAY(SELECT DISTINCT x FROM unnest(p_rotinas) AS x WHERE x IS NOT NULL);
  v_orgs      uuid[];
  v_n         integer;
  v_ids       uuid[];
  v_entregues integer := 0;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'BMS104: tem de entrar na Olyvia.' USING ERRCODE = '42501';
  END IF;
  IF cardinality(v_pedidas) NOT BETWEEN 1 AND 150 THEN
    RAISE EXCEPTION 'BMS105: escolha entre 1 e 150 rotinas de cada vez.' USING ERRCODE = '23514';
  END IF;
  SELECT count(*), array_agg(DISTINCT r.organization_id) INTO v_n, v_orgs
    FROM public.bmg_beta_rotinas r WHERE r.id = ANY (v_pedidas) AND r.deleted_at IS NULL;
  IF v_n <> cardinality(v_pedidas) OR cardinality(v_orgs) <> 1 OR NOT public.bmg_beta_pode_editar(v_orgs[1]) THEN
    RAISE EXCEPTION 'BMS104: sem permissão para mudar estas rotinas.' USING ERRCODE = '42501';
  END IF;

  PERFORM 1 FROM public.bmg_beta_rotinas r WHERE r.id = ANY (v_pedidas) ORDER BY r.id FOR UPDATE;

  -- antes de mudar a rotina, enquanto ela ainda diz quem é o técnico que sai
  SELECT coalesce(array_agg(s.id), '{}'::uuid[]) INTO v_ids FROM (
    SELECT t.id
      FROM public.bmg_beta_tarefas t JOIN public.bmg_beta_rotinas r ON r.id = t.rotina_id
     WHERE t.rotina_id = ANY (v_pedidas) AND t.deleted_at IS NULL AND t.inicio_previsto > now()
       AND t.estado IN ('por_atribuir', 'atribuida')
       AND (t.tecnico_pessoa_id IS NULL OR (t.tecnico_pessoa_id = r.tecnico_pessoa_id AND t.tecnico_pessoa_id IS DISTINCT FROM p_pessoa))
     ORDER BY t.id
       FOR UPDATE OF t) s;

  UPDATE public.bmg_beta_rotinas r SET tecnico_pessoa_id = p_pessoa
   WHERE r.id = ANY (v_pedidas) AND r.tecnico_pessoa_id IS DISTINCT FROM p_pessoa;

  UPDATE public.bmg_beta_tarefas t
     SET tecnico_pessoa_id = NULL, tecnico_nome = NULL, atribuida_em = NULL, estado = 'por_atribuir',
         empresa_responsavel_id = coalesce(r.empresa_responsavel_id, t.empresa_responsavel_id)
    FROM public.bmg_beta_rotinas r
   WHERE t.id = ANY (v_ids) AND r.id = t.rotina_id;

  IF p_pessoa IS NOT NULL AND cardinality(v_ids) > 0 THEN
    v_entregues := public.bmg_beta_entregar_interno(v_ids);
  END IF;
  RETURN jsonb_build_object('tarefas', cardinality(v_ids), 'entregues', v_entregues);
END;
$function$;

-- ---------- 4. Todas as noites ----------
-- Só cria o que falta até 28 dias (a geração não repete). Uma empresa que falhe não pára as outras; o erro fica no registo da base.
CREATE FUNCTION public.bmg_beta_rotinas_diario()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o        uuid;
  v_n      integer := 0;
  v_ok     integer := 0;
  v_falhas integer := 0;
BEGIN
  FOR o IN SELECT DISTINCT c.organization_id FROM public.bmg_beta_contratos c
            WHERE c.estado = 'ativo' AND c.deleted_at IS NULL AND public.org_modulo_ativo(c.organization_id, 'bmg_crm') LOOP
    BEGIN
      v_n := v_n + public.bmg_beta_gerar_tarefas_interno(o, NULL, NULL);
      v_ok := v_ok + 1;
    EXCEPTION WHEN OTHERS THEN
      v_falhas := v_falhas + 1;
      RAISE WARNING 'bmg_beta_rotinas_diario: a empresa % falhou: % (%)', o, SQLERRM, SQLSTATE;
    END;
  END LOOP;
  -- se nada correu bem, a noite fica marcada como falhada em cron.job_run_details, e não como feita
  IF v_falhas > 0 AND v_ok = 0 THEN RAISE EXCEPTION 'bmg_beta_rotinas_diario: falharam todas as empresas (%).', v_falhas; END IF;
  RETURN v_n;
END;
$function$;

-- ---------- 5. Permissões ----------
REVOKE ALL ON FUNCTION public.bmg_beta_tecnico_da_mae(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_beta_trg_rotina_tecnico() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_beta_entregar_interno(uuid[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_beta_gerar_tarefas_interno(uuid, date, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_beta_rotinas_diario() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_beta_rotinas_tecnico(uuid[], uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bmg_beta_tecnico_da_mae(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.bmg_beta_entregar_interno(uuid[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.bmg_beta_gerar_tarefas_interno(uuid, date, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.bmg_beta_rotinas_diario() TO service_role;
GRANT EXECUTE ON FUNCTION public.bmg_beta_rotinas_tecnico(uuid[], uuid) TO authenticated, service_role;

-- ---------- 6. Ensaio com dados inventados, desfeito no fim ----------
-- Usa dois técnicos que já existem (não lhes muda nada) e datas daqui a três meses, para não bater na agenda verdadeira.
DO $ensaio$
DECLARE
  v_org uuid; v_user uuid; v_cli uuid; v_ed uuid; v_k uuid; v_r uuid; v_r2 uuid; v_a uuid; v_b uuid; v_t uuid; v_n integer; r jsonb; v_ok boolean;
  v_seg date := date_trunc('week', now() + interval '91 days')::date;
BEGIN
  FOR v_org, v_user IN
    SELECT m.organization_id, u.auth_user_id
      FROM public.org_perfil op JOIN public.anew_memberships m ON m.organization_id = op.organization_id AND m.status = 'active' AND m.role_is_client IS NOT TRUE
      JOIN public.anew_users u ON u.id = m.user_id AND u.deleted_at IS NULL AND u.auth_user_id IS NOT NULL
     WHERE op.tipo_negocio = 'gestao_fm' AND public.org_modulo_ativo(op.organization_id, 'bmg_crm')
  LOOP
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    v_ok := public.bmg_beta_pode_editar(v_org);
    EXIT WHEN v_ok;
  END LOOP;
  IF v_ok IS NOT TRUE THEN RAISE EXCEPTION 'E0: não há ninguém que possa editar na BMG Services para o ensaio.'; END IF;
  SELECT p.id INTO v_a FROM public.pessoas p CROSS JOIN LATERAL public.bmg_beta_tecnico_da_mae(v_org, p.id) x
   WHERE NOT EXISTS (SELECT 1 FROM public.pessoas_ausencias_dias d WHERE d.pessoa_id = p.id AND d.data BETWEEN v_seg AND v_seg + 6) ORDER BY p.id LIMIT 1;
  SELECT p.id INTO v_b FROM public.pessoas p CROSS JOIN LATERAL public.bmg_beta_tecnico_da_mae(v_org, p.id) x
   WHERE p.id <> v_a AND NOT EXISTS (SELECT 1 FROM public.pessoas_ausencias_dias d WHERE d.pessoa_id = p.id AND d.data BETWEEN v_seg AND v_seg + 6) ORDER BY p.id LIMIT 1;
  IF v_b IS NULL THEN
    RAISE NOTICE 'Ensaio saltado: são precisos dois técnicos nas subempresas. A migração fica feita à mesma.';
    RETURN;
  END IF;
  BEGIN
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    INSERT INTO public.bmg_beta_clientes (organization_id, nome) VALUES (v_org, 'ENSAIO TECNICO') RETURNING id INTO v_cli;
    INSERT INTO public.bmg_beta_edificios (organization_id, cliente_id, nome, sigla) VALUES (v_org, v_cli, 'ENSAIO TECNICO', 'ENSTEC') RETURNING id INTO v_ed;
    INSERT INTO public.bmg_beta_contratos (organization_id, cliente_id, titulo, estado, data_inicio, data_fim) VALUES (v_org, v_cli, 'ENSAIO TECNICO', 'ativo', v_seg, v_seg + 6) RETURNING id INTO v_k;
    -- cinco dias, às 3 da manhã; e outra rotina à mesma hora à segunda-feira
    INSERT INTO public.bmg_beta_rotinas (organization_id, contrato_id, edificio_id, servico, nome, frequencia, hora_inicio, duracao_min, data_inicio, tecnico_pessoa_id)
    VALUES (v_org, v_k, v_ed, 'limpeza', 'ENSAIO 1', 'diaria', '03:00', 60, v_seg, v_a) RETURNING id INTO v_r;
    INSERT INTO public.bmg_beta_rotinas (organization_id, contrato_id, edificio_id, servico, nome, frequencia, dias_semana, hora_inicio, duracao_min, data_inicio)
    VALUES (v_org, v_k, v_ed, 'limpeza', 'ENSAIO 2', 'semanal', ARRAY[1], '03:30', 60, v_seg) RETURNING id INTO v_r2;
    IF (SELECT x.tecnico_nome IS NULL OR x.empresa_responsavel_id IS NULL FROM public.bmg_beta_rotinas x WHERE x.id = v_r) THEN RAISE EXCEPTION 'E1: a rotina ficou sem o nome ou sem a empresa do técnico'; END IF;

    PERFORM public.bmg_beta_gerar_tarefas_interno(v_org, v_seg + 6, v_r);
    PERFORM public.bmg_beta_gerar_tarefas_interno(v_org, v_seg + 6, v_r2);
    SELECT count(*) INTO v_n FROM public.bmg_beta_tarefas t WHERE t.rotina_id = v_r AND t.estado = 'atribuida' AND t.tecnico_pessoa_id = v_a AND t.deleted_at IS NULL;
    IF v_n <> 5 THEN RAISE EXCEPTION 'E2: % tarefas na agenda do técnico, e deviam ser 5', v_n; END IF;
    IF (SELECT count(*) FROM public.bmg_beta_tarefas t WHERE t.rotina_id = v_r2 AND t.estado = 'por_atribuir') <> 1 THEN RAISE EXCEPTION 'E3: a rotina sem técnico não ficou por atribuir'; END IF;
    IF public.bmg_beta_gerar_tarefas_interno(v_org, v_seg + 6, v_r) <> 0 THEN RAISE EXCEPTION 'E4: gerou duas vezes'; END IF;

    -- está ocupado à segunda-feira: fica por atribuir
    r := public.bmg_beta_rotinas_tecnico(ARRAY[v_r2], v_a);
    IF r <> '{"tarefas":1,"entregues":0}'::jsonb THEN RAISE EXCEPTION 'E5: %', r; END IF;
    -- uma substituição à mão na terça-feira; muda o técnico da rotina: os outros quatro dias passam, a terça-feira fica
    SELECT t.id INTO v_t FROM public.bmg_beta_tarefas t WHERE t.rotina_id = v_r AND (t.inicio_previsto AT TIME ZONE 'Europe/Lisbon')::date = v_seg + 1;
    PERFORM public.bmg_beta_atribuir_tarefa(v_t, v_b);
    r := public.bmg_beta_rotinas_tecnico(ARRAY[v_r], NULL);
    IF r <> '{"tarefas":4,"entregues":0}'::jsonb OR (SELECT t.tecnico_pessoa_id FROM public.bmg_beta_tarefas t WHERE t.id = v_t) IS DISTINCT FROM v_b THEN RAISE EXCEPTION 'E6: %', r; END IF;
    r := public.bmg_beta_rotinas_tecnico(ARRAY[v_r, v_r2], v_b);
    IF r <> '{"tarefas":5,"entregues":4}'::jsonb THEN RAISE EXCEPTION 'E7: %', r; END IF;

    -- mudar a hora refaz as tarefas, já com o técnico da rotina
    UPDATE public.bmg_beta_rotinas SET hora_inicio = '05:00' WHERE id = v_r;
    PERFORM public.bmg_beta_rotina_refazer(v_r);
    IF (SELECT count(*) FROM public.bmg_beta_tarefas t WHERE t.rotina_id = v_r AND t.deleted_at IS NULL AND t.tecnico_pessoa_id = v_b) <> 5 THEN RAISE EXCEPTION 'E8: refazer perdeu o técnico'; END IF;

    v_ok := false;
    BEGIN PERFORM public.bmg_beta_rotinas_tecnico(ARRAY[v_r], gen_random_uuid()); EXCEPTION WHEN check_violation THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E9: aceitou alguém que não é técnico'; END IF;
    v_ok := false;
    PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
    BEGIN PERFORM public.bmg_beta_rotinas_tecnico(ARRAY[v_r], v_a); EXCEPTION WHEN insufficient_privilege THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E10: mudou o técnico sem sessão'; END IF;
    RAISE EXCEPTION 'ENSAIO_OK';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'ENSAIO_OK' THEN RAISE; END IF;
  END;
  PERFORM set_config('request.jwt.claims', '', true);
  IF EXISTS (SELECT 1 FROM public.bmg_beta_clientes WHERE nome = 'ENSAIO TECNICO') THEN RAISE EXCEPTION 'E11: o ensaio deixou dados'; END IF;
END;
$ensaio$;

SELECT cron.schedule('bmg-beta-rotinas-diario', '40 2 * * *', $cron$SELECT public.bmg_beta_rotinas_diario()$cron$);

DO $verificar$
BEGIN
  IF has_function_privilege('anon', 'public.bmg_beta_rotinas_tecnico(uuid[],uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_beta_rotinas_tecnico(uuid[],uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_beta_entregar_interno(uuid[])', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_beta_gerar_tarefas_interno(uuid,date,uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_beta_rotinas_diario()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_beta_tecnico_da_mae(uuid,uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V1: as permissões não ficaram como deviam.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'bmg-beta-rotinas-diario') THEN
    RAISE EXCEPTION 'V2: a tarefa da noite não ficou marcada.';
  END IF;
END;
$verificar$;

NOTIFY pgrst, 'reload schema';
COMMIT;
