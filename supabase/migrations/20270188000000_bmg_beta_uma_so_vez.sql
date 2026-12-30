-- BMG 58 (30/12/2026): orçar um trabalho que se faz uma só vez (ex.: dois técnicos, oito horas cada um, a lavar vidros).
-- O percurso é o de sempre (proposta, contrato, assinatura, pagamento), com três diferenças: um só pagamento, sem avença nem renovação, e ao
-- assinar nasce na agenda uma tarefa por técnico e por dia. Os custos do orçamento não entram na base: só as pessoas, as horas e o que se leva.
-- Uma só transação: ou entra tudo, ou não entra nada. As avenças que já existem não mudam.
BEGIN;
SET LOCAL lock_timeout = '10s';

-- ------------------------------------------------------------------------------------------------ 1. colunas
ALTER TABLE public.bmg_beta_propostas DROP CONSTRAINT bmg_beta_propostas_periodicidade_check;
ALTER TABLE public.bmg_beta_propostas ADD CONSTRAINT bmg_beta_propostas_periodicidade_check CHECK (periodicidade IN ('Mensal', 'Trimestral', 'Semestral', 'Anual', 'Única'));
ALTER TABLE public.bmg_beta_propostas ADD COLUMN trabalho jsonb;
ALTER TABLE public.bmg_beta_propostas ADD CONSTRAINT bmg_beta_propostas_trabalho_check
  CHECK ((periodicidade = 'Única') = (trabalho IS NOT NULL) AND (trabalho IS NULL OR (jsonb_typeof(trabalho) = 'object' AND octet_length(trabalho::text) <= 60000)));
COMMENT ON COLUMN public.bmg_beta_propostas.trabalho IS 'Só nas de uma só vez, e só para a equipa: {equipas:[{nome,servico,pessoas,min,dias,hora}],fds,leva:[{nome,qtd,unidade,tipo}]}.';

ALTER TABLE public.bmg_beta_negocios ADD COLUMN valor_unico numeric(12, 2) CHECK (valor_unico IS NULL OR valor_unico > 0);
ALTER TABLE public.bmg_beta_negocios ADD COLUMN concluido_em timestamptz;
COMMENT ON COLUMN public.bmg_beta_negocios.valor_unico IS 'O preço de um trabalho de uma só vez. Nesses, valor_mensal fica vazio.';
COMMENT ON COLUMN public.bmg_beta_negocios.concluido_em IS 'Trabalho de uma só vez feito e pago: deixa de contar em «Em serviço».';

ALTER TABLE public.bmg_beta_tarefas ADD COLUMN contrato_id uuid REFERENCES public.bmg_beta_contratos (id) ON DELETE SET NULL;
CREATE INDEX bmg_beta_tarefas_contrato ON public.bmg_beta_tarefas (contrato_id) WHERE contrato_id IS NOT NULL;
COMMENT ON COLUMN public.bmg_beta_tarefas.contrato_id IS 'O contrato de uma só vez de onde a tarefa nasceu (nas avenças, a ligação é a rotina).';

-- ------------------------------------------------------------------------------------------------ 2. o trabalho
/* O dia de trabalho número p_n a contar de p_inicio. O primeiro é sempre p_inicio; os seguintes saltam o fim de semana, a não ser que se trabalhe nele. */
CREATE FUNCTION public.bmg_beta_dia_de_trabalho(p_inicio date, p_n integer, p_fds boolean)
RETURNS date LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  SELECT CASE WHEN p_n <= 1 THEN p_inicio WHEN p_fds THEN p_inicio + (p_n - 1) ELSE (
    SELECT x.d FROM (SELECT p_inicio + g AS d FROM generate_series(1, p_n * 2 + 7) AS g) AS x
     WHERE extract(isodow FROM x.d) < 6 ORDER BY x.d OFFSET p_n - 2 LIMIT 1) END
$function$;

/* O dia em que se começa: o combinado ou, se já passou, o próximo dia de trabalho. */
CREATE FUNCTION public.bmg_beta_unica_inicio(p_dia date, p_hoje date, p_fds boolean)
RETURNS date LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  SELECT CASE WHEN p_dia >= p_hoje THEN p_dia ELSE public.bmg_beta_dia_de_trabalho(p_hoje, 2, p_fds) END
$function$;

CREATE FUNCTION public.bmg_beta_unica_dias(p_trabalho jsonb)
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  SELECT coalesce(max((e ->> 'dias')::integer), 1) FROM jsonb_array_elements(p_trabalho -> 'equipas') AS e
$function$;

/* Só passa o que se conhece, e dentro de limites. Um custo que venha por engano fica pelo caminho. */
CREATE FUNCTION public.bmg_beta_trabalho_limpo(p_trabalho jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = ''
AS $function$
DECLARE
  e         jsonb;
  m         jsonb;
  v_eq      jsonb := '[]'::jsonb;
  v_leva    jsonb := '[]'::jsonb;
  v_p       integer;
  v_min     integer;
  v_dias    integer;
  v_qtd     numeric;
  v_tarefas integer := 0;
BEGIN
  IF jsonb_typeof(p_trabalho -> 'equipas') IS DISTINCT FROM 'array' OR jsonb_array_length(p_trabalho -> 'equipas') NOT BETWEEN 1 AND 10 THEN
    RAISE EXCEPTION 'BMS201: diz quantas pessoas vão e quantas horas.' USING ERRCODE = '23514';
  END IF;
  FOR e IN SELECT x FROM jsonb_array_elements(p_trabalho -> 'equipas') AS x LOOP
    IF jsonb_typeof(e -> 'pessoas') IS DISTINCT FROM 'number' OR jsonb_typeof(e -> 'min') IS DISTINCT FROM 'number' OR jsonb_typeof(e -> 'dias') IS DISTINCT FROM 'number'
       OR (e ->> 'pessoas')::numeric NOT BETWEEN 1 AND 50 OR (e ->> 'min')::numeric NOT BETWEEN 5 AND 1440 OR (e ->> 'dias')::numeric NOT BETWEEN 1 AND 60 THEN
      RAISE EXCEPTION 'BMS201: confirma as pessoas, as horas por dia e os dias.' USING ERRCODE = '23514';
    END IF;
    v_p := (e ->> 'pessoas')::numeric::integer; v_min := (e ->> 'min')::numeric::integer; v_dias := (e ->> 'dias')::numeric::integer;
    IF coalesce(e ->> 'servico', '') NOT IN ('limpeza', 'manutencao', 'concierge') OR coalesce(e ->> 'hora', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' OR btrim(coalesce(e ->> 'nome', '')) = '' THEN
      RAISE EXCEPTION 'BMS201: falta o nome, o serviço ou a hora de uma equipa.' USING ERRCODE = '23514';
    END IF;
    v_tarefas := v_tarefas + v_p * v_dias;
    v_eq := v_eq || jsonb_build_object('nome', left(btrim(e ->> 'nome'), 160), 'servico', e ->> 'servico', 'pessoas', v_p, 'min', v_min, 'dias', v_dias, 'hora', e ->> 'hora');
  END LOOP;
  IF v_tarefas > 200 THEN
    RAISE EXCEPTION 'BMS201: são % tarefas na agenda, e o limite é 200. Divide em dois orçamentos.', v_tarefas USING ERRCODE = '23514';
  END IF;
  IF jsonb_typeof(p_trabalho -> 'leva') = 'array' THEN
    IF jsonb_array_length(p_trabalho -> 'leva') > 80 THEN
      RAISE EXCEPTION 'BMS201: são mais de 80 materiais. Junta os que são iguais.' USING ERRCODE = '23514';
    END IF;
    FOR m IN SELECT x FROM jsonb_array_elements(p_trabalho -> 'leva') AS x LOOP
      CONTINUE WHEN btrim(coalesce(m ->> 'nome', '')) = '' OR jsonb_typeof(m -> 'qtd') IS DISTINCT FROM 'number';
      v_qtd := round((m ->> 'qtd')::numeric, 2);
      CONTINUE WHEN v_qtd <= 0 OR v_qtd > 100000;
      v_leva := v_leva || jsonb_build_object('nome', left(btrim(m ->> 'nome'), 200), 'qtd', v_qtd, 'unidade', left(coalesce(m ->> 'unidade', 'un'), 20),
                                             'tipo', CASE WHEN m ->> 'tipo' IN ('nosso', 'alugado') THEN m ->> 'tipo' ELSE 'consumivel' END);
    END LOOP;
  END IF;
  RETURN jsonb_build_object('equipas', v_eq, 'fds', coalesce(p_trabalho -> 'fds' = 'true'::jsonb, false), 'leva', v_leva);
END;
$function$;

/* Ao assinar: acerta as datas, se o dia combinado já passou, e põe na agenda uma tarefa por pessoa e por dia, à espera de técnico. */
CREATE FUNCTION public.bmg_beta_unica_marcar(p_contrato uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  k         public.bmg_beta_contratos%ROWTYPE;
  p         public.bmg_beta_propostas%ROWTYPE;
  v_ed      uuid;
  v_inicio  date;
  v_fds     boolean;
  v_leva    text;
  v_n       integer;
BEGIN
  SELECT * INTO STRICT k FROM public.bmg_beta_contratos WHERE id = p_contrato;
  SELECT * INTO STRICT p FROM public.bmg_beta_propostas WHERE id = k.proposta_id;
  IF p.trabalho IS NULL OR EXISTS (SELECT 1 FROM public.bmg_beta_tarefas t WHERE t.contrato_id = k.id AND t.deleted_at IS NULL) THEN
    RETURN 0;
  END IF;
  SELECT n.edificio_id INTO v_ed FROM public.bmg_beta_negocios n JOIN public.bmg_beta_edificios e ON e.id = n.edificio_id AND e.cliente_id = k.cliente_id AND e.deleted_at IS NULL WHERE n.id = k.negocio_id;
  IF v_ed IS NULL THEN
    RAISE EXCEPTION 'BMS301: o edifício deste negócio já não existe. Escolhe outro no negócio e volta a assinar.' USING ERRCODE = '23514';
  END IF;
  v_fds := (p.trabalho ->> 'fds')::boolean;
  v_inicio := public.bmg_beta_unica_inicio(k.data_inicio, (now() AT TIME ZONE 'Europe/Lisbon')::date, v_fds);
  IF v_inicio <> k.data_inicio THEN
    PERFORM set_config('bmg_beta.fluxo', 'sim', true);
    UPDATE public.bmg_beta_contratos SET data_inicio = v_inicio, data_fim = public.bmg_beta_dia_de_trabalho(v_inicio, public.bmg_beta_unica_dias(p.trabalho), v_fds) WHERE id = k.id;
    PERFORM set_config('bmg_beta.fluxo', '', true);
  END IF;
  SELECT string_agg(replace(trim_scale((m.v ->> 'qtd')::numeric)::text, '.', ',') || CASE WHEN m.v ->> 'unidade' IN ('', 'un') THEN ' × ' ELSE ' ' || (m.v ->> 'unidade') || ' de ' END || (m.v ->> 'nome')
           || CASE m.v ->> 'tipo' WHEN 'alugado' THEN ' (alugado)' ELSE '' END, E'\n' ORDER BY m.n) INTO v_leva
    FROM jsonb_array_elements(p.trabalho -> 'leva') WITH ORDINALITY AS m(v, n);
  INSERT INTO public.bmg_beta_tarefas (organization_id, cliente_id, edificio_id, contrato_id, origem, servico, titulo, descricao, empresa_responsavel_id, inicio_previsto, duracao_min, estado)
  SELECT k.organization_id, k.cliente_id, v_ed, k.id, 'ordem', q.e ->> 'servico',
         (q.e ->> 'nome') || CASE WHEN (q.e ->> 'dias')::integer > 1 THEN format(' (dia %s de %s)', d.n, q.e ->> 'dias') ELSE '' END,
         nullif(left(concat_ws(E'\n\n', CASE WHEN (q.e ->> 'pessoas')::integer > 1 THEN format('Trabalho para %s pessoas ao mesmo tempo.', q.e ->> 'pessoas') END, 'Levar:' || E'\n' || v_leva), 4000), ''),
         (SELECT h.child_org_id FROM public.anew_hierarchy h JOIN public.org_perfil op ON op.organization_id = h.child_org_id AND op.tipo_negocio = q.e ->> 'servico'
           WHERE h.parent_org_id = k.organization_id AND lower(h.relationship_type) = 'parent_of' LIMIT 1),
         (public.bmg_beta_dia_de_trabalho(v_inicio, d.n, v_fds) + (q.e ->> 'hora')::time) AT TIME ZONE 'Europe/Lisbon', (q.e ->> 'min')::integer, 'por_atribuir'
    FROM jsonb_array_elements(p.trabalho -> 'equipas') WITH ORDINALITY AS q(e, o)
   CROSS JOIN LATERAL generate_series(1, (q.e ->> 'dias')::integer) AS d(n)
   CROSS JOIN LATERAL generate_series(1, (q.e ->> 'pessoas')::integer) AS s(n)
   ORDER BY d.n, q.o, s.n;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$function$;

-- ------------------------------------------------------------------------------------------------ 3. as funções que já existiam
-- Mudam só na linha que interessa: lê-se a que está na base, troca-se, e se a linha não estiver lá para tudo.
CREATE FUNCTION pg_temp.trocar(p_funcao regprocedure, p_trocas text[]) RETURNS void LANGUAGE plpgsql AS $function$
DECLARE
  v_def   text := pg_get_functiondef(p_funcao);
  v_i     integer;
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

-- enviar: um só pagamento, com o trabalho guardado e o valor no sítio certo do negócio
SELECT pg_temp.trocar('public.bmg_beta_proposta_enviar(uuid,uuid,text,jsonb)'::regprocedure, ARRAY[
  ['v_meses     integer;', 'v_meses     integer;
  v_trabalho  jsonb;'],
  [$a$WHEN 'Anual' THEN 12 END;$a$, $a$WHEN 'Anual' THEN 12 WHEN 'Única' THEN 1 END;
  IF v_per = 'Única' THEN
    v_trabalho := public.bmg_beta_trabalho_limpo(p_dados -> 'trabalho');
  END IF;$a$],
  ['codigo_criado_por, codigo_criado_em)', 'codigo_criado_por, codigo_criado_em, trabalho)'],
  [$a$coalesce((p_dados ->> 'duracao_meses')::integer, 12)$a$, $a$CASE WHEN v_per = 'Única' THEN 1 ELSE coalesce((p_dados ->> 'duracao_meses')::integer, 12) END$a$],
  ['END, v_cod_por, v_cod_em)', 'END, v_cod_por, v_cod_em, v_trabalho)'],
  ['valor_mensal = v_total,', $a$valor_mensal = CASE WHEN v_per = 'Única' THEN NULL ELSE v_total END, valor_unico = CASE WHEN v_per = 'Única' THEN v_total END, concluido_em = NULL,$a$]]);

-- um trabalho de uma só vez precisa de saber onde é, mas não de medir o edifício
SELECT pg_temp.trocar('public.bmg_beta_trg_proposta_levantamento()'::regprocedure, ARRAY[
  [$a$IF NEW.linhas @> '[{"servico":"limpeza"}]' AND$a$, $a$IF NEW.periodicidade <> 'Única' AND NEW.linhas @> '[{"servico":"limpeza"}]' AND$a$],
  [$a$IF NEW.linhas @> '[{"servico":"manutencao"}]' AND$a$, $a$IF NEW.periodicidade <> 'Única' AND NEW.linhas @> '[{"servico":"manutencao"}]' AND$a$]]);

-- aceitar: contrato sem avença, do primeiro ao último dia de trabalho
SELECT pg_temp.trocar('public.bmg_beta_percurso_agir_interno(text,uuid,text,text,boolean,uuid,timestamptz)'::regprocedure, ARRAY[
  ['v_inicio := greatest(p.data_inicio, v_hoje);', $a$v_inicio := CASE WHEN p.periodicidade = 'Única' THEN public.bmg_beta_unica_inicio(p.data_inicio, v_hoje, (p.trabalho ->> 'fds')::boolean) ELSE greatest(p.data_inicio, v_hoje) END;$a$],
  [$a$(v_inicio + make_interval(months => p.duracao_meses) - interval '1 day')::date, true, v_valor,$a$,
   $a$CASE WHEN p.periodicidade = 'Única' THEN public.bmg_beta_dia_de_trabalho(v_inicio, public.bmg_beta_unica_dias(p.trabalho), (p.trabalho ->> 'fds')::boolean)
                  ELSE (v_inicio + make_interval(months => p.duracao_meses) - interval '1 day')::date END, p.periodicidade <> 'Única', v_valor,$a$],
  [$a$'data_inicio', v_inicio, 'condicoes', p.condicoes)$a$, $a$'data_inicio', v_inicio, 'condicoes', p.condicoes)
               || CASE WHEN p.periodicidade = 'Única' THEN jsonb_build_object('data_fim', public.bmg_beta_dia_de_trabalho(v_inicio, public.bmg_beta_unica_dias(p.trabalho), (p.trabalho ->> 'fds')::boolean)) ELSE '{}'::jsonb END$a$]]);

-- a proposta diz também o último dia (e mais nada do trabalho: quem vai e o que leva é da equipa)
SELECT pg_temp.trocar('public.bmg_beta_percurso_base(uuid)'::regprocedure, ARRAY[
  [$a$'mensagem', p.mensagem, 'condicoes', p.condicoes,$a$, $a$'data_fim', CASE WHEN p.trabalho IS NOT NULL THEN public.bmg_beta_dia_de_trabalho(p.data_inicio, public.bmg_beta_unica_dias(p.trabalho), (p.trabalho ->> 'fds')::boolean) END,
      'mensagem', p.mensagem, 'condicoes', p.condicoes,$a$]]);

-- assinar: a agenda e um só pagamento
SELECT pg_temp.trocar('public.bmg_beta_contrato_assinar(uuid)'::regprocedure, ARRAY[
  ['INSERT INTO public.bmg_beta_faturas (', $a$IF p.periodicidade = 'Única' THEN
    PERFORM public.bmg_beta_unica_marcar(k.id);
    SELECT * INTO STRICT k FROM public.bmg_beta_contratos WHERE id = k.id;
  END IF;
  INSERT INTO public.bmg_beta_faturas ($a$],
  [$a$left(k.titulo || ': primeiro pagamento', 300)$a$, $a$left(k.titulo || CASE WHEN p.periodicidade = 'Única' THEN '' ELSE ': primeiro pagamento' END, 300)$a$],
  [$a$(k.data_inicio + make_interval(months => p.meses) - interval '1 day')::date$a$, $a$CASE WHEN p.periodicidade = 'Única' THEN k.data_fim ELSE (k.data_inicio + make_interval(months => p.meses) - interval '1 day')::date END$a$],
  ['p.iva_taxa, v_hoje + 8)', $a$p.iva_taxa, CASE WHEN p.periodicidade = 'Única' THEN greatest(v_hoje, least(v_hoje + 8, k.data_inicio - 1)) ELSE v_hoje + 8 END)$a$]]);

-- receber: as datas são as do trabalho, e o cliente não passa a ter avença
SELECT pg_temp.trocar('public.bmg_beta_fatura_receber_interno(uuid,text,uuid)'::regprocedure, ARRAY[
  [$a$v_inicio := greatest(k.data_inicio, (now() AT TIME ZONE 'Europe/Lisbon')::date);$a$, $a$v_inicio := CASE WHEN k.periodicidade_pagamento = 'Única' THEN k.data_inicio ELSE greatest(k.data_inicio, (now() AT TIME ZONE 'Europe/Lisbon')::date) END;$a$],
  ['WHERE id = k.cliente_id AND NOT tem_avenca;', $a$WHERE id = k.cliente_id AND NOT tem_avenca AND k.periodicidade_pagamento IS DISTINCT FROM 'Única';$a$]]);

-- arranjar uma vez um equipamento não o põe na avença
SELECT pg_temp.trocar('public.bmg_beta_trg_contrato_inclui()'::regprocedure, ARRAY[
  ['WHERE p.id = NEW.proposta_id AND', $a$WHERE p.id = NEW.proposta_id AND p.periodicidade <> 'Única' AND$a$]]);

-- se o contrato para ou o cliente desiste, o que ainda não se fez sai da agenda
SELECT pg_temp.trocar('public.bmg_beta_trg_contrato_parou()'::regprocedure, ARRAY[
  ['WHERE t.rotina_id IN (SELECT r.id FROM public.bmg_beta_rotinas r WHERE r.contrato_id = NEW.id AND r.organization_id = NEW.organization_id)',
   'WHERE (t.contrato_id = NEW.id OR t.rotina_id IN (SELECT r.id FROM public.bmg_beta_rotinas r WHERE r.contrato_id = NEW.id AND r.organization_id = NEW.organization_id))']]);
SELECT pg_temp.trocar('public.bmg_beta_trg_contrato_desistiu()'::regprocedure, ARRAY[
  ['RETURN NULL;', $a$UPDATE public.bmg_beta_tarefas SET deleted_at = now() WHERE contrato_id = NEW.id AND deleted_at IS NULL AND estado IN ('por_atribuir', 'atribuida');
  RETURN NULL;$a$]]);

-- todas as noites: o que está feito e pago fecha-se sozinho
SELECT pg_temp.trocar('public.bmg_beta_cobrancas_diario()'::regprocedure, ARRAY[
  ['FOR o IN SELECT DISTINCT x.organization_id', $a$WITH feitos AS (
    UPDATE public.bmg_beta_contratos v SET estado = 'terminado'
     WHERE v.estado = 'ativo' AND v.deleted_at IS NULL AND v.periodicidade_pagamento = 'Única' AND v.proposta_id IS NOT NULL AND v.data_fim < v_hoje
       AND NOT EXISTS (SELECT 1 FROM public.bmg_beta_tarefas t WHERE t.contrato_id = v.id AND t.deleted_at IS NULL AND t.estado NOT IN ('concluida', 'cancelada'))
    RETURNING v.negocio_id)
  UPDATE public.bmg_beta_negocios n SET concluido_em = now() FROM feitos WHERE n.id = feitos.negocio_id AND n.concluido_em IS NULL;
  FOR o IN SELECT DISTINCT x.organization_id$a$]]);

SELECT pg_temp.trocar('public.bmg_beta_contrato_renovar(uuid)'::regprocedure, ARRAY[
  [$a$IF k.estado NOT IN ('ativo', 'suspenso', 'terminado') THEN$a$, $a$IF k.periodicidade_pagamento = 'Única' THEN
    RAISE EXCEPTION 'BMS202: um trabalho de uma só vez não se renova. Faz um orçamento novo.' USING ERRCODE = '23514';
  END IF;
  IF k.estado NOT IN ('ativo', 'suspenso', 'terminado') THEN$a$]]);

-- a ligação de uma tarefa ao contrato não se escreve à mão
SELECT pg_temp.trocar('public.bmg_beta_trg_tarefas_guarda()'::regprocedure, ARRAY[
  ['OR NEW.rotina_id IS NOT NULL OR', 'OR NEW.contrato_id IS NOT NULL OR NEW.rotina_id IS NOT NULL OR'],
  ['NEW.organization_id, NEW.origem, NEW.rotina_id, NEW.pedido_id)', 'NEW.organization_id, NEW.origem, NEW.rotina_id, NEW.pedido_id, NEW.contrato_id)'],
  ['OLD.organization_id, OLD.origem, OLD.rotina_id, OLD.pedido_id)', 'OLD.organization_id, OLD.origem, OLD.rotina_id, OLD.pedido_id, OLD.contrato_id)']]);

-- ------------------------------------------------------------------------------------------------ 4. portas
REVOKE ALL ON FUNCTION public.bmg_beta_dia_de_trabalho(date, integer, boolean), public.bmg_beta_unica_inicio(date, date, boolean), public.bmg_beta_unica_dias(jsonb),
  public.bmg_beta_trabalho_limpo(jsonb), public.bmg_beta_unica_marcar(uuid) FROM PUBLIC, anon, authenticated, service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
