-- ==============================================================================
-- 20270190000000 — BMG Beta: a agenda à mão (30/12/2026)
-- ==============================================================================
-- Pedido: arrastar tarefas na Agenda e pôr vários técnicos na mesma tarefa.
-- 1. Mudar tarefas de dia ou de hora, com ou sem troca de técnico: ou muda tudo, ou não muda nada.
-- 2. Juntar um técnico a uma tarefa. Cada um tem a sua entrada, a sua saída e as suas horas, por isso é uma linha à parte, ligada à primeira (reforco_de).
-- 3. rotina_dia guarda o dia de onde a tarefa saiu: assim a geração da noite não volta a criar a que se mudou.
-- Não apaga nem altera dados. Precisa do «BMG 58» (se faltar, para e diz).
-- SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $antes$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'bmg_beta_tarefas' AND column_name = 'contrato_id') THEN
    RAISE EXCEPTION 'Falta correr primeiro o «BMG 58». Nada foi alterado.';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'bmg_beta_tarefas' AND column_name = 'reforco_de') THEN
    RAISE EXCEPTION 'Este SQL já foi corrido. Nada foi alterado.';
  END IF;
END;
$antes$;

-- ---------- 1. Colunas e índices ----------
ALTER TABLE public.bmg_beta_tarefas
  ADD COLUMN rotina_dia date NULL,
  ADD COLUMN reforco_de uuid NULL REFERENCES public.bmg_beta_tarefas (id) ON DELETE CASCADE,
  ADD CONSTRAINT bmg_beta_tarefas_reforco CHECK (reforco_de IS NULL OR reforco_de <> id);
COMMENT ON COLUMN public.bmg_beta_tarefas.rotina_dia IS 'O dia em que a rotina a tinha marcada, se alguém a mudou de dia ou de hora. Vazio: está onde nasceu.';
COMMENT ON COLUMN public.bmg_beta_tarefas.reforco_de IS 'Um técnico a mais na mesma tarefa: aponta para a primeira. Vazio: é a própria tarefa.';
CREATE INDEX bmg_beta_tarefas_reforco_idx ON public.bmg_beta_tarefas (reforco_de) WHERE reforco_de IS NOT NULL;

-- uma ocorrência por rotina e hora, sem contar os reforços nem as que se mudaram de sítio à mão
DROP INDEX public.bmg_beta_tarefas_rotina_inicio_key;
CREATE UNIQUE INDEX bmg_beta_tarefas_rotina_inicio_key ON public.bmg_beta_tarefas (rotina_id, inicio_previsto)
  WHERE rotina_id IS NOT NULL AND deleted_at IS NULL AND rotina_dia IS NULL AND reforco_de IS NULL;
CREATE INDEX bmg_beta_tarefas_rotina_idx ON public.bmg_beta_tarefas (rotina_id, inicio_previsto) WHERE rotina_id IS NOT NULL AND deleted_at IS NULL;

CREATE FUNCTION pg_temp.trocar(p_funcao regprocedure, p_trocas text[]) RETURNS void LANGUAGE plpgsql AS $function$
DECLARE
  v_def text := pg_get_functiondef(p_funcao);
  v_i   integer;
BEGIN
  FOR v_i IN 1 .. array_length(p_trocas, 1) LOOP
    IF (length(v_def) - length(replace(v_def, p_trocas[v_i][1], ''))) <> length(p_trocas[v_i][1]) THEN
      RAISE EXCEPTION 'T1: em % não se encontrou uma só vez «%».', p_funcao, p_trocas[v_i][1];
    END IF;
    v_def := replace(v_def, p_trocas[v_i][1], p_trocas[v_i][2]);
  END LOOP;
  EXECUTE v_def;
END;
$function$;

SELECT pg_temp.trocar('public.bmg_beta_gerar_tarefas_interno(uuid,date,uuid)'::regprocedure, ARRAY[
  [$a$AND (x.inicio_previsto AT TIME ZONE 'Europe/Lisbon')::date = d.dia)$a$,
   $a$AND x.reforco_de IS NULL
                          AND coalesce(x.rotina_dia, (x.inicio_previsto AT TIME ZONE 'Europe/Lisbon')::date) = d.dia)$a$],
  ['WHERE rotina_id IS NOT NULL AND deleted_at IS NULL DO NOTHING',
   'WHERE rotina_id IS NOT NULL AND deleted_at IS NULL AND rotina_dia IS NULL AND reforco_de IS NULL DO NOTHING']]);

-- estas duas colunas só se escrevem pelos botões
SELECT pg_temp.trocar('public.bmg_beta_trg_tarefas_guarda()'::regprocedure, ARRAY[
  ['OR NEW.contrato_id IS NOT NULL OR', 'OR NEW.contrato_id IS NOT NULL OR NEW.rotina_dia IS NOT NULL OR NEW.reforco_de IS NOT NULL OR'],
  ['NEW.pedido_id, NEW.contrato_id)', 'NEW.pedido_id, NEW.contrato_id, NEW.rotina_dia, NEW.reforco_de)'],
  ['OLD.pedido_id, OLD.contrato_id)', 'OLD.pedido_id, OLD.contrato_id, OLD.rotina_dia, OLD.reforco_de)']]);

-- o técnico fixo da rotina ocupa sempre o primeiro lugar: não entra nem sai dos reforços, que se escolhem à mão
SELECT pg_temp.trocar('public.bmg_beta_entregar_interno(uuid[])'::regprocedure, ARRAY[
  [$a$WHERE x.id = ANY (p_tarefas) AND r.organization_id = g.org AND r.tecnico_pessoa_id = g.pessoa$a$,
   $a$WHERE x.id = ANY (p_tarefas) AND x.reforco_de IS NULL AND r.organization_id = g.org AND r.tecnico_pessoa_id = g.pessoa$a$]]);
SELECT pg_temp.trocar('public.bmg_beta_rotinas_tecnico(uuid[],uuid)'::regprocedure, ARRAY[
  ['WHERE t.rotina_id = ANY (v_pedidas) AND t.deleted_at IS NULL', 'WHERE t.rotina_id = ANY (v_pedidas) AND t.reforco_de IS NULL AND t.deleted_at IS NULL']]);

-- cancelar a tarefa cancela também os reforços que ainda não começaram: ninguém vai a um trabalho que já não existe
SELECT pg_temp.trocar('public.bmg_beta_tarefa_cancelar(uuid,text)'::regprocedure, ARRAY[
  [$a$UPDATE public.bmg_beta_tarefas SET estado = 'cancelada', motivo_cancelamento = v_motivo WHERE id = t.id;$a$,
   $a$UPDATE public.bmg_beta_tarefas SET estado = 'cancelada', motivo_cancelamento = v_motivo
   WHERE id = t.id OR (reforco_de = t.id AND deleted_at IS NULL AND estado IN ('por_atribuir', 'atribuida'));$a$]]);

-- ---------- 2. Mudar de dia, de hora ou de técnico ----------
-- p_dia e p_hora vazios: fica como está. p_trocar: o técnico passa a ser p_pessoa (vazio: fica por atribuir). Sem p_trocar, cada uma fica com o seu.
-- As regras de quem pode ir (ausente, ocupado, técnico da casa) são as de bmg_beta_atribuir_tarefa. Se uma não puder, não muda nenhuma.
CREATE FUNCTION public.bmg_beta_tarefas_mudar(p_tarefas uuid[], p_dia date DEFAULT NULL, p_hora time DEFAULT NULL, p_trocar boolean DEFAULT false, p_pessoa uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_ids    uuid[] := ARRAY(SELECT DISTINCT x FROM unnest(p_tarefas) AS x WHERE x IS NOT NULL ORDER BY x);
  v_hoje   date := (now() AT TIME ZONE 'Europe/Lisbon')::date;
  t        public.bmg_beta_tarefas;
  v_local  timestamp;
  v_inicio timestamptz;
  v_fica   uuid;
  v_n      integer := 0;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'BMS104: tem de entrar na Olyvia.' USING ERRCODE = '42501';
  END IF;
  IF cardinality(v_ids) NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'BMS105: escolha entre 1 e 50 tarefas de cada vez.' USING ERRCODE = '23514';
  END IF;
  IF p_dia < v_hoje THEN
    RAISE EXCEPTION 'BMS105: esse dia já passou.' USING ERRCODE = '23514';
  END IF;
  IF p_dia > v_hoje + 400 THEN
    RAISE EXCEPTION 'BMS105: esse dia está longe de mais.' USING ERRCODE = '23514';
  END IF;

  PERFORM 1 FROM public.bmg_beta_tarefas x WHERE x.id = ANY (v_ids) ORDER BY x.id FOR UPDATE;
  -- os trincos dos técnicos sempre pela mesma ordem: duas mudanças ao mesmo tempo não se bloqueiam uma à outra
  PERFORM pg_advisory_xact_lock(z.k) FROM (
    SELECT DISTINCT hashtext('bmg_beta_tecnico:' || p.pessoa::text) AS k
      FROM (SELECT x.tecnico_pessoa_id AS pessoa FROM public.bmg_beta_tarefas x WHERE x.id = ANY (v_ids) UNION SELECT p_pessoa) p
     WHERE p.pessoa IS NOT NULL ORDER BY 1) z;

  FOR t IN SELECT * FROM public.bmg_beta_tarefas x WHERE x.id = ANY (v_ids) AND x.deleted_at IS NULL ORDER BY x.id LOOP
    IF NOT public.bmg_beta_pode_editar(t.organization_id) THEN
      RAISE EXCEPTION 'BMS104: só a BMG Services muda as tarefas.' USING ERRCODE = '42501';
    END IF;
    IF t.estado NOT IN ('por_atribuir', 'atribuida') THEN
      RAISE EXCEPTION 'BMS105: uma tarefa «%» já não se muda.', public.bmg_beta_nome_estado(t.estado) USING ERRCODE = '23514';
    END IF;
    v_local := t.inicio_previsto AT TIME ZONE 'Europe/Lisbon';
    -- sem dia nem hora novos fica o mesmo instante (na noite em que muda a hora, ir e voltar não dava o mesmo)
    v_inicio := CASE WHEN p_dia IS NULL AND p_hora IS NULL THEN t.inicio_previsto
                     ELSE (coalesce(p_dia, v_local::date) + coalesce(p_hora, v_local::time)) AT TIME ZONE 'Europe/Lisbon' END;
    v_fica := CASE WHEN p_trocar THEN p_pessoa ELSE t.tecnico_pessoa_id END;

    IF v_inicio <> t.inicio_previsto THEN
      -- sai o técnico, muda a hora e volta a entrar: assim a hora nova passa sempre pelas regras de ausência e de ocupado
      IF t.tecnico_pessoa_id IS NOT NULL THEN
        PERFORM public.bmg_beta_atribuir_tarefa(t.id, NULL);
      END IF;
      UPDATE public.bmg_beta_tarefas x
         SET inicio_previsto = v_inicio,
             rotina_dia = CASE WHEN t.rotina_id IS NOT NULL AND t.reforco_de IS NULL THEN coalesce(t.rotina_dia, v_local::date) ELSE t.rotina_dia END
       WHERE x.id = t.id;
      IF v_fica IS NOT NULL THEN
        PERFORM public.bmg_beta_atribuir_tarefa(t.id, v_fica);
      END IF;
      v_n := v_n + 1;
    ELSIF v_fica IS DISTINCT FROM t.tecnico_pessoa_id THEN
      PERFORM public.bmg_beta_atribuir_tarefa(t.id, v_fica);
      v_n := v_n + 1;
    END IF;
  END LOOP;

  IF (SELECT count(*) FROM public.bmg_beta_tarefas x WHERE x.id = ANY (v_ids) AND x.deleted_at IS NULL) <> cardinality(v_ids) THEN
    RAISE EXCEPTION 'BMS104: uma destas tarefas já não existe. Atualize a página.' USING ERRCODE = '42501';
  END IF;
  RETURN v_n;
END;
$function$;

-- ---------- 3. Mais um técnico na mesma tarefa ----------
CREATE FUNCTION public.bmg_beta_tarefa_juntar(p_tarefa uuid, p_pessoa uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  t      public.bmg_beta_tarefas;
  v_r    public.bmg_beta_tarefas;
  v_raiz uuid;
  v_id   uuid;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'BMS104: tem de entrar na Olyvia.' USING ERRCODE = '42501';
  END IF;
  SELECT coalesce(x.reforco_de, x.id) INTO v_raiz FROM public.bmg_beta_tarefas x WHERE x.id = p_tarefa AND x.deleted_at IS NULL;
  -- a rotina antes da tarefa, como em quem muda a rotina: assim nunca se bloqueiam uma à outra
  PERFORM 1 FROM public.bmg_beta_rotinas r WHERE r.id = (SELECT x.rotina_id FROM public.bmg_beta_tarefas x WHERE x.id = v_raiz) FOR KEY SHARE;
  -- o trinco é na primeira: dois pedidos ao mesmo tempo não passam os dois o limite
  SELECT * INTO v_r FROM public.bmg_beta_tarefas x WHERE x.id = v_raiz FOR UPDATE;
  SELECT * INTO t FROM public.bmg_beta_tarefas x WHERE x.id = p_tarefa AND x.deleted_at IS NULL;
  IF t.id IS NULL OR NOT public.bmg_beta_pode_editar(t.organization_id) THEN
    RAISE EXCEPTION 'BMS104: só a BMG Services junta técnicos.' USING ERRCODE = '42501';
  END IF;
  IF t.estado NOT IN ('por_atribuir', 'atribuida', 'em_curso') THEN
    RAISE EXCEPTION 'BMS105: a uma tarefa «%» já não se juntam técnicos.', public.bmg_beta_nome_estado(t.estado) USING ERRCODE = '23514';
  END IF;
  IF v_r.deleted_at IS NOT NULL OR v_r.estado = 'cancelada' THEN
    RAISE EXCEPTION 'BMS105: a primeira tarefa foi cancelada. Já não se juntam técnicos.' USING ERRCODE = '23514';
  END IF;
  IF (SELECT count(*) FROM public.bmg_beta_tarefas x WHERE x.reforco_de = v_raiz AND x.deleted_at IS NULL AND x.estado <> 'cancelada') >= 11 THEN
    RAISE EXCEPTION 'BMS105: uma tarefa leva no máximo 12 técnicos.' USING ERRCODE = '23514';
  END IF;

  -- um pedido aceite cobra-se uma vez: o reforço não leva a ligação ao pedido
  INSERT INTO public.bmg_beta_tarefas (organization_id, cliente_id, edificio_id, ativo_id, origem, rotina_id, contrato_id, servico, titulo, descricao,
                                       especialidade, empresa_responsavel_id, inicio_previsto, duracao_min, estado, reforco_de)
  VALUES (t.organization_id, t.cliente_id, t.edificio_id, t.ativo_id, CASE WHEN t.origem = 'pedido' THEN 'ordem' ELSE t.origem END, t.rotina_id, t.contrato_id, t.servico, t.titulo, t.descricao,
          t.especialidade, t.empresa_responsavel_id, t.inicio_previsto, t.duracao_min, 'por_atribuir', v_raiz)
  RETURNING id INTO v_id;
  -- se este não puder ir, não fica o lugar a meio
  IF p_pessoa IS NOT NULL THEN
    PERFORM public.bmg_beta_atribuir_tarefa(v_id, p_pessoa);
  END IF;
  RETURN v_id;
END;
$function$;

-- Já não é preciso: só um reforço que ainda não começou. A primeira tarefa cancela-se, com o motivo, como sempre.
CREATE FUNCTION public.bmg_beta_tarefa_dispensar(p_tarefa uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  t public.bmg_beta_tarefas;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'BMS104: tem de entrar na Olyvia.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO t FROM public.bmg_beta_tarefas x WHERE x.id = p_tarefa AND x.deleted_at IS NULL FOR UPDATE;
  IF t.id IS NULL OR NOT public.bmg_beta_pode_editar(t.organization_id) THEN
    RAISE EXCEPTION 'BMS104: só a BMG Services tira técnicos.' USING ERRCODE = '42501';
  END IF;
  IF t.reforco_de IS NULL OR t.estado NOT IN ('por_atribuir', 'atribuida') THEN
    RAISE EXCEPTION 'BMS105: só se tira um técnico a mais que ainda não começou.' USING ERRCODE = '23514';
  END IF;
  UPDATE public.bmg_beta_tarefas x SET deleted_at = now() WHERE x.id = t.id;
END;
$function$;

-- ---------- 4. Portas ----------
REVOKE ALL ON FUNCTION public.bmg_beta_tarefas_mudar(uuid[], date, time, boolean, uuid), public.bmg_beta_tarefa_juntar(uuid, uuid), public.bmg_beta_tarefa_dispensar(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_beta_tarefas_mudar(uuid[], date, time, boolean, uuid), public.bmg_beta_tarefa_juntar(uuid, uuid), public.bmg_beta_tarefa_dispensar(uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
