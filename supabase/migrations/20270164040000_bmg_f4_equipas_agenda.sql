-- ==============================================================================
-- 20270164040000 — BMG-Services, Fase 4 (5/5): Equipas (afetação de pessoas aos edifícios, certificação comercial),
--                  Agenda operacional da semana, painel operacional da carteira, e bmg_desligar_empresa a contar com a Fase 4
-- ==============================================================================
-- Desenho: vault/olyvia-edificios/f4-desenho-bd.md. Depende de 20270164000000..030000.
-- As pessoas e os horários vêm do RH (pessoas, pessoas_horario_planeado, pessoas_vinculos_horas, pessoas_oficios) — só se lêem,
-- sem colunas novas no RH. A Agenda junta o que já existe: turnos da portaria (BMConcierge), tarefas de limpeza (BMClean),
-- revisões de equipamentos e inspeções (BM24, Fase 1), ocorrências abertas, backlog FM, prazos FM sem decisão e prazos de
-- denúncia dos contratos (gestor do edifício). Nada se grava na Agenda: é calculada.
--
-- O que cria (só objetos NOVOS, mais uma substituição guardada):
--  · bmg_equipa_atribuicoes: pessoa ↔ edifício com função (afeta, substituta, tecnico, concierge, supervisor, outro), formada
--    neste centro (data), desde/até. A empresa da linha é a da pessoa e tem de estar ligada ao edifício. No máximo uma afeta e
--    uma substituta ativas por edifício e empresa, e não podem ser a mesma pessoa.
--  · bmg_certificacoes: certificação comercial (Formado D+15 / Acompanhado D+30 / Autónomo D+45; testes por módulo ≥ 80 %,
--    roleplays, 4 execuções reais, recertificação). A fase calcula-se na leitura.
--  · bmg_agenda_blocos (interna), RPC bmg_atribuir_pessoa, bmg_terminar_atribuicao, bmg_guardar_certificacao, bmg_ler_agenda,
--    bmg_ler_equipas, bmg_ler_operacao_carteira.
--  · CREATE OR REPLACE bmg_desligar_empresa (guardada pelo md5 da versão viva): conta também as linhas da Fase 4 (com registos
--    a ligação fica com «até» em vez de ser apagada — as chaves das tabelas novas apontam para a ligação) e termina as
--    afetações ativas da empresa nesse edifício.
-- Quem pode: ver bmg.equipas.ver na empresa das pessoas · atribuir/certificar bmg.equipas.editar na empresa da pessoa ou na
-- dona do edifício. Na Agenda, sem bmg.equipas.ver cada um vê só os seus blocos (a sua ficha do RH).
-- Reversão: supabase/rascunhos/f4/REVERTER-f4.sql (secção 5; repõe a bmg_desligar_empresa anterior).
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_concierge_turnos') IS NULL OR to_regclass('public.bmg_fm_backlog') IS NULL
     OR to_regclass('public.bmg_limpeza_tarefas') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam 20270164010000..030000.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.anew_permissions WHERE code = 'bmg.equipas.editar') THEN
    RAISE EXCEPTION 'G1: falta 20270164000000.';
  END IF;
  IF md5(pg_get_functiondef('public.bmg_desligar_empresa(uuid, uuid)'::regprocedure)) <> 'eaa19e228b79b422d8795032fd5fc857' THEN
    RAISE EXCEPTION 'G3: bmg_desligar_empresa mudou desde o desenho da Fase 4 — rever antes de a substituir.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relname IN ('bmg_equipa_atribuicoes', 'bmg_certificacoes')) THEN
    RAISE EXCEPTION 'G2: já existem tabelas desta migração.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname IN ('bmg_agenda_blocos', 'bmg_atribuir_pessoa', 'bmg_terminar_atribuicao',
                'bmg_guardar_certificacao', 'bmg_ler_agenda', 'bmg_ler_equipas', 'bmg_ler_operacao_carteira', 'bmg_cert_fase')) THEN
    RAISE EXCEPTION 'G2: já há funções com estes nomes.';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. Tabelas
-- ==============================================================================
CREATE TABLE public.bmg_equipa_atribuicoes (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,                                   -- a empresa da pessoa (ligada ao edifício)
  edificio_id     uuid NOT NULL,
  pessoa_id       uuid NOT NULL,
  funcao          text NOT NULL CHECK (funcao IN ('afeta', 'substituta', 'tecnico', 'concierge', 'supervisor', 'outro')),
  formado_em      date NULL,                                       -- formada neste centro (data); vazio = ainda não
  desde           date NOT NULL DEFAULT CURRENT_DATE,
  ate             date NULL,                                       -- último dia (vazio = em curso)
  notas           text NULL CHECK (notas IS NULL OR length(notas) <= 1000),
  demo            boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  created_by      uuid NULL,
  updated_by      uuid NULL,
  CONSTRAINT bmg_equipa_atribuicoes_datas CHECK (ate IS NULL OR ate >= desde),
  CONSTRAINT bmg_equipa_atribuicoes_ligacao_fkey FOREIGN KEY (edificio_id, organization_id)
    REFERENCES public.bmg_edificio_orgs(edificio_id, organization_id),
  CONSTRAINT bmg_equipa_atribuicoes_pessoa_fkey FOREIGN KEY (pessoa_id, organization_id)
    REFERENCES public.pessoas(id, organization_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX bmg_equipa_atribuicoes_ativa_uq ON public.bmg_equipa_atribuicoes (edificio_id, pessoa_id, funcao) WHERE ate IS NULL;
CREATE UNIQUE INDEX bmg_equipa_atribuicoes_titular_uq ON public.bmg_equipa_atribuicoes (edificio_id, organization_id, funcao)
  WHERE ate IS NULL AND funcao IN ('afeta', 'substituta');
CREATE INDEX bmg_equipa_atribuicoes_ligacao_idx ON public.bmg_equipa_atribuicoes (edificio_id, organization_id);
CREATE INDEX bmg_equipa_atribuicoes_pessoa_idx ON public.bmg_equipa_atribuicoes (pessoa_id, organization_id);
CREATE INDEX bmg_equipa_atribuicoes_org_idx ON public.bmg_equipa_atribuicoes (organization_id);
COMMENT ON TABLE public.bmg_equipa_atribuicoes IS 'BMG Fase 4: quem trabalha em que edifício e com que função (pessoa do RH da empresa ligada). Escrita só por RPC.';

CREATE TABLE public.bmg_certificacoes (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  pessoa_id       uuid NOT NULL,
  programa        text NOT NULL DEFAULT 'comercial' CHECK (programa IN ('comercial')),
  inicio          date NOT NULL,                                   -- D0
  testes          jsonb NOT NULL DEFAULT '[]'::jsonb,               -- [{"modulo": "...", "nota": 0..100 | null}]
  roleplays       boolean[] NOT NULL DEFAULT ARRAY[false, false, false, false, false],
  execucoes       smallint NOT NULL DEFAULT 0 CHECK (execucoes BETWEEN 0 AND 999),
  meta_execucoes  smallint NOT NULL DEFAULT 4 CHECK (meta_execucoes BETWEEN 1 AND 50),
  recertificacao  date NULL,
  notas           text NULL CHECK (notas IS NULL OR length(notas) <= 2000),
  demo            boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  created_by      uuid NULL,
  updated_by      uuid NULL,
  CONSTRAINT bmg_certificacoes_testes CHECK (jsonb_typeof(testes) = 'array' AND jsonb_array_length(testes) <= 20),
  CONSTRAINT bmg_certificacoes_roleplays CHECK (cardinality(roleplays) <= 20),
  CONSTRAINT bmg_certificacoes_pessoa_programa_key UNIQUE (pessoa_id, programa),
  CONSTRAINT bmg_certificacoes_pessoa_fkey FOREIGN KEY (pessoa_id, organization_id)
    REFERENCES public.pessoas(id, organization_id) ON DELETE CASCADE
);
CREATE INDEX bmg_certificacoes_org_idx ON public.bmg_certificacoes (organization_id);
CREATE INDEX bmg_certificacoes_pessoa_org_idx ON public.bmg_certificacoes (pessoa_id, organization_id);
COMMENT ON TABLE public.bmg_certificacoes IS 'BMG Fase 4: certificação comercial (D+15 Formado, D+30 Acompanhado, D+45 Autónomo com testes ≥ 80 %, roleplays e execuções).';

CREATE TRIGGER trg_bmg_equipa_atribuicoes_updated_at BEFORE UPDATE ON public.bmg_equipa_atribuicoes
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_bmg_certificacoes_updated_at BEFORE UPDATE ON public.bmg_certificacoes
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_bmg_equipa_atribuicoes_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_equipa_atribuicoes
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();
CREATE TRIGGER trg_bmg_certificacoes_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_certificacoes
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();

REVOKE ALL ON public.bmg_equipa_atribuicoes, public.bmg_certificacoes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.bmg_equipa_atribuicoes, public.bmg_certificacoes TO authenticated;
GRANT ALL ON public.bmg_equipa_atribuicoes, public.bmg_certificacoes TO service_role;
ALTER TABLE public.bmg_equipa_atribuicoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_certificacoes      ENABLE ROW LEVEL SECURITY;
-- Afetações: bmg.equipas.ver na empresa da pessoa OU na dona do edifício.
CREATE POLICY bmg_equipa_atribuicoes_ler ON public.bmg_equipa_atribuicoes AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.equipas.ver'))
       OR edificio_id IN (SELECT public.bmg_edificios_dono_perm('bmg.equipas.ver')));
CREATE POLICY bmg_certificacoes_ler ON public.bmg_certificacoes AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.equipas.ver')));

-- ==============================================================================
-- 2. Auxiliares (internas)
-- ==============================================================================
CREATE FUNCTION public.bmg_cert_fase(p_inicio date, p_testes jsonb, p_roleplays boolean[], p_execucoes integer, p_meta integer)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  WITH d AS (SELECT public.bmg_hoje() - p_inicio AS dias),
       ok AS (SELECT NOT EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(p_testes, '[]'::jsonb)) t
                                  WHERE coalesce((t ->> 'nota')::numeric, 0) < 80)
                 AND NOT (false = ANY (coalesce(p_roleplays, '{}'::boolean[])))
                 AND coalesce(p_execucoes, 0) >= coalesce(p_meta, 4) AS v)
  SELECT CASE WHEN d.dias >= 45 AND ok.v THEN 'autonomo' WHEN d.dias >= 30 THEN 'acompanhado'
              WHEN d.dias >= 15 THEN 'formado' ELSE 'em_formacao' END
    FROM d, ok
$function$;

-- Blocos da Agenda das pessoas p_pessoas na semana que começa a p_ini (segunda). «Em atraso» passa para hoje (se hoje cair
-- na semana), como no protótipo.
CREATE FUNCTION public.bmg_agenda_blocos(p_ini date, p_pessoas uuid[])
RETURNS TABLE (pessoa_id uuid, dia date, tipo text, ref_id uuid, edificio_id uuid, titulo text, detalhe text, atraso boolean, ordem text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  WITH s AS (SELECT p_ini AS ini, p_ini + 6 AS fim, public.bmg_hoje() AS hj,
                    public.bmg_hoje() BETWEEN p_ini AND p_ini + 6 AS tem_hoje)
  -- turnos da portaria
  SELECT t.pessoa_id, d::date, 'turno', t.id, t.edificio_id,
         to_char(t.hora_inicio, 'HH24:MI') || '–' || to_char(t.hora_fim, 'HH24:MI') || ' · Portaria', NULL::text, false,
         '00' || to_char(t.hora_inicio, 'HH24MI')
    FROM s, public.bmg_concierge_turnos t
    CROSS JOIN LATERAL generate_series(s.ini, s.fim, interval '1 day') d
   WHERE t.pessoa_id = ANY (p_pessoas) AND extract(isodow FROM d) = t.dia_semana
     AND (t.valido_de IS NULL OR t.valido_de <= d::date) AND (t.valido_ate IS NULL OR t.valido_ate >= d::date)
  UNION ALL
  -- limpeza: em atraso → hoje; depois base + k × frequência
  SELECT x.responsavel_pessoa_id, x.base + k * x.frequencia_dias, 'limpeza', x.id, x.edificio_id, x.tarefa,
         CASE WHEN k = 0 AND x.atr THEN 'em atraso' END, k = 0 AND x.atr, '07'
    FROM (SELECT lt.*, (coalesce(lt.ultima_em + lt.frequencia_dias, s.hj) < s.hj) AS atr,
                 CASE WHEN coalesce(lt.ultima_em + lt.frequencia_dias, s.hj) < s.hj THEN s.hj
                      ELSE coalesce(lt.ultima_em + lt.frequencia_dias, s.hj) END AS base, s.ini, s.fim
            FROM s, public.bmg_limpeza_tarefas lt
           WHERE lt.ativa AND lt.responsavel_pessoa_id = ANY (p_pessoas)) x
    CROSS JOIN LATERAL generate_series(0, greatest(-1, (x.fim - x.base) / x.frequencia_dias)) k
   WHERE x.base + k * x.frequencia_dias BETWEEN x.ini AND x.fim
  UNION ALL
  -- revisões de equipamentos (técnico)
  SELECT q.tecnico_pessoa_id, CASE WHEN q.proxima_revisao < s.hj AND s.tem_hoje THEN s.hj ELSE q.proxima_revisao END,
         'revisao', q.id, q.edificio_id, 'Revisão · ' || q.nome, NULL, q.proxima_revisao < s.hj, '09'
    FROM s, public.bmg_equipamentos q
   WHERE q.tecnico_pessoa_id = ANY (p_pessoas) AND q.proxima_revisao IS NOT NULL AND q.estado <> 'fora_servico'
     AND (CASE WHEN q.proxima_revisao < s.hj AND s.tem_hoje THEN s.hj ELSE q.proxima_revisao END) BETWEEN s.ini AND s.fim
  UNION ALL
  -- inspeções (técnico)
  SELECT i.tecnico_pessoa_id, CASE WHEN i.validade < s.hj AND s.tem_hoje THEN s.hj ELSE i.validade END,
         'inspecao', i.id, i.edificio_id, 'Inspeção · ' || replace(i.tipo, '_', ' '), i.entidade_inspetora, i.validade < s.hj, '10'
    FROM s, public.bmg_inspecoes i
   WHERE i.tecnico_pessoa_id = ANY (p_pessoas) AND i.validade IS NOT NULL
     AND (CASE WHEN i.validade < s.hj AND s.tem_hoje THEN s.hj ELSE i.validade END) BETWEEN s.ini AND s.fim
  UNION ALL
  -- ocorrências abertas (responsável), no dia em que foram criadas; anteriores à semana → hoje
  SELECT o.responsavel_pessoa_id, x.d, 'ocorrencia', o.id, o.edificio_id, o.numero || ' · ' || o.titulo, 'ocorrência',
         o.sla_horas IS NOT NULL AND o.criada_em + make_interval(hours => o.sla_horas) < now(), '08'
    FROM s, public.bmg_ocorrencias o
    CROSS JOIN LATERAL (SELECT CASE WHEN (o.criada_em AT TIME ZONE 'Europe/Lisbon')::date < s.ini AND s.tem_hoje THEN s.hj
                                    ELSE (o.criada_em AT TIME ZONE 'Europe/Lisbon')::date END AS d) x
   WHERE o.responsavel_pessoa_id = ANY (p_pessoas) AND o.estado <> 'resolvida' AND x.d BETWEEN s.ini AND s.fim
  UNION ALL
  -- backlog FM (responsável ou, sem ele, o gestor do edifício)
  SELECT coalesce(b.responsavel_pessoa_id, e.gestor_pessoa_id), CASE WHEN b.data_prevista < s.hj AND s.tem_hoje THEN s.hj ELSE b.data_prevista END,
         'backlog', b.id, b.edificio_id, b.intervencao, 'backlog FM', b.data_prevista < s.hj, '05'
    FROM s, public.bmg_fm_backlog b JOIN public.bmg_edificios e ON e.id = b.edificio_id
   WHERE coalesce(b.responsavel_pessoa_id, e.gestor_pessoa_id) = ANY (p_pessoas) AND b.estado <> 'concluida' AND b.data_prevista IS NOT NULL
     AND (CASE WHEN b.data_prevista < s.hj AND s.tem_hoje THEN s.hj ELSE b.data_prevista END) BETWEEN s.ini AND s.fim
  UNION ALL
  -- prazos FM sem decisão (gestor do edifício), no termo
  SELECT e.gestor_pessoa_id, z.termo, 'prazo_fm', z.id, z.edificio_id, 'Termo · ' || z.descricao, z.entidade, z.termo < s.hj, '04'
    FROM s, public.bmg_fm_prazos z JOIN public.bmg_edificios e ON e.id = z.edificio_id
   WHERE e.gestor_pessoa_id = ANY (p_pessoas) AND z.decisao IS NULL AND z.termo BETWEEN s.ini AND s.fim
  UNION ALL
  -- prazo de denúncia dos contratos em vigor (gestor do edifício)
  SELECT e.gestor_pessoa_id, c.denuncia_ate, 'contrato', c.id, c.edificio_id,
         'Prazo de denúncia · ' || coalesce(public.bmg_nome_curto(c.organization_id), ''), c.numero, c.denuncia_ate < s.hj, '04'
    FROM s, public.bmg_contratos c JOIN public.bmg_edificios e ON e.id = c.edificio_id
   WHERE e.gestor_pessoa_id = ANY (p_pessoas) AND c.estado = 'ativo' AND c.denuncia_ate BETWEEN s.ini AND s.fim
$function$;

-- ==============================================================================
-- 3. RPC de escrita
-- ==============================================================================
-- p_dados: id (editar: funcao, formado_em, desde, notas) | pessoa_id + edificio_id + funcao (criar); formado_em, desde, notas.
CREATE FUNCTION public.bmg_atribuir_pessoa(p_dados jsonb)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_a public.bmg_equipa_atribuicoes%ROWTYPE;
  v_org uuid; v_ed uuid; v_dona uuid; v_pessoa uuid;
  v_c text;
BEGIN
  IF jsonb_typeof(p) <> 'object' THEN RAISE EXCEPTION 'BMG005: p_dados tem de ser um objeto.' USING ERRCODE = '22023'; END IF;
  IF v_id IS NULL THEN
    v_pessoa := nullif(p ->> 'pessoa_id', '')::uuid;
    v_ed := nullif(p ->> 'edificio_id', '')::uuid;
    SELECT organization_id INTO v_dona FROM public.bmg_edificios WHERE id = v_ed AND deleted_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002'; END IF;
    SELECT organization_id INTO v_org FROM public.pessoas WHERE id = v_pessoa;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Pessoa não encontrada.' USING ERRCODE = 'P0002'; END IF;
    PERFORM public.bmg_f4_exigir(ARRAY['bmg.equipas.editar'], v_org, v_dona, 'gerir as equipas');
    IF NOT public.bmg_pessoa_ativa(v_pessoa, v_org) THEN
      RAISE EXCEPTION 'BMG014: A pessoa tem de estar ativa no RH.' USING ERRCODE = '23514';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.bmg_edificio_orgs l WHERE l.edificio_id = v_ed AND l.organization_id = v_org
                      AND (l.ate IS NULL OR l.ate >= current_date)) THEN
      RAISE EXCEPTION 'BMG062: A empresa desta pessoa não está ligada ao edifício.' USING ERRCODE = '23514';
    END IF;
    INSERT INTO public.bmg_equipa_atribuicoes (organization_id, edificio_id, pessoa_id, funcao, desde, demo, created_by, updated_by)
    VALUES (v_org, v_ed, v_pessoa, coalesce(nullif(p ->> 'funcao', ''), 'outro'),
            coalesce(nullif(p ->> 'desde', '')::date, public.bmg_hoje()),
            (SELECT demo FROM public.bmg_edificios WHERE id = v_ed), auth.uid(), auth.uid())
    RETURNING id INTO v_id;
  ELSE
    SELECT * INTO v_a FROM public.bmg_equipa_atribuicoes WHERE id = v_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Afetação não encontrada.' USING ERRCODE = 'P0002'; END IF;
    PERFORM public.bmg_f4_exigir(ARRAY['bmg.equipas.editar'], v_a.organization_id,
                                 (SELECT organization_id FROM public.bmg_edificios WHERE id = v_a.edificio_id), 'gerir as equipas');
    IF v_a.ate IS NOT NULL THEN RAISE EXCEPTION 'BMG069: Esta afetação já terminou.' USING ERRCODE = '23514'; END IF;
  END IF;
  UPDATE public.bmg_equipa_atribuicoes a SET
    funcao     = CASE WHEN p ? 'funcao'     THEN coalesce(nullif(p ->> 'funcao', ''), 'outro') ELSE a.funcao END,
    formado_em = CASE WHEN p ? 'formado_em' THEN nullif(p ->> 'formado_em', '')::date ELSE a.formado_em END,
    desde      = CASE WHEN p ? 'desde'      THEN coalesce(nullif(p ->> 'desde', '')::date, a.desde) ELSE a.desde END,
    notas      = CASE WHEN p ? 'notas'      THEN nullif(p ->> 'notas', '') ELSE a.notas END,
    updated_by = auth.uid()
  WHERE a.id = v_id
  RETURNING * INTO v_a;
  IF v_a.funcao IN ('afeta', 'substituta') AND EXISTS (
       SELECT 1 FROM public.bmg_equipa_atribuicoes o
        WHERE o.id <> v_a.id AND o.edificio_id = v_a.edificio_id AND o.pessoa_id = v_a.pessoa_id
          AND o.funcao IN ('afeta', 'substituta') AND o.funcao <> v_a.funcao AND o.ate IS NULL) THEN
    RAISE EXCEPTION 'BMG062: A substituta tem de ser outra pessoa.' USING ERRCODE = '23514';
  END IF;
  IF v_a.funcao IN ('afeta', 'substituta') AND EXISTS (
       SELECT 1 FROM public.bmg_equipa_atribuicoes o
        WHERE o.id <> v_a.id AND o.edificio_id = v_a.edificio_id AND o.organization_id = v_a.organization_id AND o.funcao = v_a.funcao
          AND o.ate IS NOT NULL AND o.ate >= v_a.desde) THEN
    RAISE EXCEPTION 'BMG062: Já há uma % neste edifício até %.', CASE v_a.funcao WHEN 'afeta' THEN 'afeta' ELSE 'substituta' END,
      (SELECT to_char(max(o.ate), 'DD/MM/YYYY') FROM public.bmg_equipa_atribuicoes o
        WHERE o.edificio_id = v_a.edificio_id AND o.organization_id = v_a.organization_id AND o.funcao = v_a.funcao AND o.ate IS NOT NULL)
      USING ERRCODE = '23514';
  END IF;
  RETURN v_id;
EXCEPTION
  WHEN unique_violation THEN
    GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
    IF v_c = 'bmg_equipa_atribuicoes_titular_uq' THEN
      RAISE EXCEPTION 'BMG062: Este edifício já tem uma % ativa desta empresa — termine-a primeiro.',
        coalesce(nullif(p ->> 'funcao', ''), 'afetação') USING ERRCODE = '23505';
    ELSIF v_c = 'bmg_equipa_atribuicoes_ativa_uq' THEN
      RAISE EXCEPTION 'BMG009: Esta pessoa já tem esta função neste edifício.' USING ERRCODE = '23505';
    END IF;
    RAISE;
  WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
    IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22007', '22008', '22001', '23503') THEN
      RAISE;
    END IF;
    PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
    RETURN NULL;
END;
$function$;

-- Terminar uma afetação: «até» = p_ate (por omissão ontem). Se ainda não começou (ou começou hoje sem p_ate), apaga-a.
CREATE FUNCTION public.bmg_terminar_atribuicao(p_id uuid, p_ate date DEFAULT NULL)
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_a public.bmg_equipa_atribuicoes%ROWTYPE;
  v_ate date;
BEGIN
  SELECT * INTO v_a FROM public.bmg_equipa_atribuicoes WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Afetação não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_f4_exigir(ARRAY['bmg.equipas.editar'], v_a.organization_id,
                               (SELECT organization_id FROM public.bmg_edificios WHERE id = v_a.edificio_id), 'gerir as equipas');
  IF v_a.ate IS NOT NULL THEN RAISE EXCEPTION 'BMG069: Esta afetação já terminou.' USING ERRCODE = '23514'; END IF;
  v_ate := coalesce(p_ate, public.bmg_hoje() - 1);
  IF v_ate < v_a.desde THEN
    DELETE FROM public.bmg_equipa_atribuicoes WHERE id = p_id;
    RETURN 'apagada';
  END IF;
  UPDATE public.bmg_equipa_atribuicoes SET ate = v_ate, updated_by = auth.uid() WHERE id = p_id;
  RETURN 'terminada';
END;
$function$;

-- p_dados: pessoa_id (obrigatório; uma certificação por pessoa e programa), inicio, testes [{modulo, nota}], roleplays [bool],
-- execucoes, meta_execucoes, recertificacao, notas. Devolve o id.
CREATE FUNCTION public.bmg_guardar_certificacao(p_dados jsonb)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  v_pessoa uuid := nullif(p ->> 'pessoa_id', '')::uuid;
  v_org uuid; v_id uuid;
  v_c text;
BEGIN
  IF jsonb_typeof(p) <> 'object' THEN RAISE EXCEPTION 'BMG005: p_dados tem de ser um objeto.' USING ERRCODE = '22023'; END IF;
  SELECT organization_id INTO v_org FROM public.pessoas WHERE id = v_pessoa;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Pessoa não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_f4_exigir(ARRAY['bmg.equipas.editar'], v_org, NULL, 'gerir certificações');
  IF p ? 'testes' AND (jsonb_typeof(p -> 'testes') <> 'array' OR EXISTS (
       SELECT 1 FROM jsonb_array_elements(p -> 'testes') t
        WHERE jsonb_typeof(t) <> 'object' OR nullif(btrim(t ->> 'modulo'), '') IS NULL
           OR (nullif(t ->> 'nota', '') IS NOT NULL AND ((t ->> 'nota')::numeric < 0 OR (t ->> 'nota')::numeric > 100)))) THEN
    RAISE EXCEPTION 'BMG005: testes = lista de {modulo, nota 0 a 100}.' USING ERRCODE = '22023';
  END IF;
  IF p ? 'roleplays' AND jsonb_typeof(p -> 'roleplays') <> 'array' THEN
    RAISE EXCEPTION 'BMG005: roleplays = lista de verdadeiro/falso.' USING ERRCODE = '22023';
  END IF;
  SELECT id INTO v_id FROM public.bmg_certificacoes WHERE pessoa_id = v_pessoa AND programa = 'comercial' FOR UPDATE;
  IF v_id IS NULL THEN
    INSERT INTO public.bmg_certificacoes (organization_id, pessoa_id, inicio, created_by, updated_by)
    VALUES (v_org, v_pessoa, coalesce(nullif(p ->> 'inicio', '')::date, public.bmg_hoje()), auth.uid(), auth.uid())
    RETURNING id INTO v_id;
  END IF;
  UPDATE public.bmg_certificacoes c SET
    inicio         = CASE WHEN p ? 'inicio' THEN coalesce(nullif(p ->> 'inicio', '')::date, c.inicio) ELSE c.inicio END,
    testes         = CASE WHEN p ? 'testes' THEN (SELECT coalesce(jsonb_agg(jsonb_build_object('modulo', btrim(t ->> 'modulo'),
                                                     'nota', nullif(t ->> 'nota', '')::numeric)), '[]'::jsonb)
                                                FROM jsonb_array_elements(p -> 'testes') t) ELSE c.testes END,
    roleplays      = CASE WHEN p ? 'roleplays' THEN ARRAY(SELECT coalesce((r #>> '{}')::boolean, false) FROM jsonb_array_elements(p -> 'roleplays') r)
                          ELSE c.roleplays END,
    execucoes      = CASE WHEN p ? 'execucoes' THEN coalesce(nullif(p ->> 'execucoes', '')::smallint, 0) ELSE c.execucoes END,
    meta_execucoes = CASE WHEN p ? 'meta_execucoes' THEN coalesce(nullif(p ->> 'meta_execucoes', '')::smallint, 4) ELSE c.meta_execucoes END,
    recertificacao = CASE WHEN p ? 'recertificacao' THEN nullif(p ->> 'recertificacao', '')::date ELSE c.recertificacao END,
    notas          = CASE WHEN p ? 'notas' THEN nullif(p ->> 'notas', '') ELSE c.notas END,
    updated_by     = auth.uid()
  WHERE c.id = v_id;
  RETURN v_id;
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22007', '22008', '22001', '23503', '23505') THEN
    RAISE;
  END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
  RETURN NULL;
END;
$function$;

-- ==============================================================================
-- 4. RPC de leitura
-- ==============================================================================
-- Agenda da semana. p_org = empresa (vazio = todas onde tem bmg.equipas.ver); p_inicio = qualquer dia da semana (vazio = hoje).
-- Sem bmg.equipas.ver: só a própria pessoa (a ficha do RH ligada à conta).
CREATE FUNCTION public.bmg_ler_agenda(p_org uuid DEFAULT NULL, p_inicio date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_ini date := coalesce(p_inicio, public.bmg_hoje());
  v_orgs uuid[]; v_pessoas uuid[]; v_proprias uuid[]; v_so_proprio boolean := false;
  v_p jsonb; v_b jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  v_ini := v_ini - (extract(isodow FROM v_ini)::int - 1);
  v_orgs := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.equipas.ver') o
                   WHERE public.org_modulo_ativo(o, 'bmg_edificios') AND (p_org IS NULL OR o = p_org));
  v_proprias := ARRAY(SELECT pc.pessoa_id FROM public.pessoas_contas pc JOIN public.anew_users u ON u.id = pc.anew_user_id
                       WHERE u.auth_user_id = auth.uid() AND u.deleted_at IS NULL AND pc.revogada_em IS NULL
                         AND (p_org IS NULL OR pc.organization_id = p_org)
                         AND public.org_modulo_ativo(pc.organization_id, 'bmg_edificios')
                         AND public.bmg_pode('bmg.edificios.ver', pc.organization_id));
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

  SELECT coalesce(jsonb_agg(jsonb_build_object('dia', b.dia, 'pessoa_id', b.pessoa_id, 'tipo', b.tipo, 'ref_id', b.ref_id,
                    'edificio_id', b.edificio_id, 'edificio_nome', e.nome, 'titulo', b.titulo, 'detalhe', b.detalhe,
                    'atraso', b.atraso, 'ordem', b.ordem) ORDER BY b.dia, b.pessoa_id, b.ordem, b.titulo), '[]'::jsonb)
    INTO v_b
    FROM public.bmg_agenda_blocos(v_ini, v_pessoas) b LEFT JOIN public.bmg_edificios e ON e.id = b.edificio_id
   WHERE b.pessoa_id IS NOT NULL;

  SELECT coalesce(jsonb_agg(jsonb_build_object('pessoa_id', p.id, 'nome', public.bmg_pessoa_nome(p.id), 'primeiro_nome', p.primeiro_nome,
                    'cargo', p.cargo, 'organization_id', p.organization_id, 'empresa', public.bmg_nome_curto(p.organization_id),
                    'n_blocos', (SELECT count(*) FROM jsonb_array_elements(v_b) x WHERE (x ->> 'pessoa_id')::uuid = p.id),
                    'carga_pct', least(100, round((SELECT count(*) FROM jsonb_array_elements(v_b) x WHERE (x ->> 'pessoa_id')::uuid = p.id) * 100.0 / 20)))
                    ORDER BY public.bmg_nome_curto(p.organization_id), public.bmg_pessoa_nome(p.id)), '[]'::jsonb)
    INTO v_p
    FROM public.pessoas p WHERE p.id = ANY (v_pessoas);

  RETURN jsonb_build_object('inicio', v_ini, 'fim', v_ini + 6, 'hoje', public.bmg_hoje(),
                            'dias', (SELECT jsonb_agg(d::date ORDER BY d) FROM generate_series(v_ini, v_ini + 6, interval '1 day') d),
                            'so_proprio', v_so_proprio, 'pessoas', v_p, 'blocos', v_b);
END;
$function$;

-- Ecrã Equipas de uma empresa: pessoas ativas do RH com horário (RH), horas/semana, ofícios, edifícios (afetações e o que já
-- lhes está atribuído noutras tabelas), carga da semana (blocos ÷ 20) e certificação.
CREATE FUNCTION public.bmg_ler_equipas(p_org uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_hoje date := public.bmg_hoje();
  v_ini date := public.bmg_hoje() - (extract(isodow FROM public.bmg_hoje())::int - 1);
  v_pessoas uuid[]; v_blocos jsonb; v_r jsonb;
BEGIN
  PERFORM public.bmg_f4_exigir(ARRAY['bmg.equipas.ver'], p_org, NULL, 'ver as equipas');
  v_pessoas := ARRAY(SELECT p.id FROM public.pessoas p
                      WHERE p.organization_id = p_org AND p.deleted_at IS NULL AND p.estado_registo = 'activo'
                        AND (p.data_saida IS NULL OR p.data_saida >= v_hoje));
  SELECT coalesce(jsonb_object_agg(x.pessoa_id, x.n), '{}'::jsonb) INTO v_blocos
    FROM (SELECT b.pessoa_id, count(*) AS n FROM public.bmg_agenda_blocos(v_ini, v_pessoas) b GROUP BY b.pessoa_id) x;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'pessoa_id', p.id, 'nome', public.bmg_pessoa_nome(p.id), 'primeiro_nome', p.primeiro_nome, 'cargo', p.cargo,
           'telefone', p.telefone_trabalho, 'email', p.email_trabalho,
           'horario', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                                'dia_semana', CASE WHEN h.dia_semana = 0 THEN 7 ELSE h.dia_semana END,
                                'hora_inicio', to_char(h.hora_inicio, 'HH24:MI'), 'hora_fim', to_char(h.hora_fim, 'HH24:MI'),
                                'nao_trabalha', h.nao_trabalha)
                              ORDER BY CASE WHEN h.dia_semana = 0 THEN 7 ELSE h.dia_semana END, h.ordem, h.hora_inicio), '[]'::jsonb)
                         FROM public.pessoas_horario_planeado h
                        WHERE h.pessoa_id = p.id AND h.organization_id = p_org AND h.deleted_at IS NULL AND h.data IS NULL
                          AND h.dia_semana IS NOT NULL AND (h.valido_de IS NULL OR h.valido_de <= v_hoje)
                          AND (h.valido_ate IS NULL OR h.valido_ate >= v_hoje)),
           'horas_semanais', (SELECT v.horas_semanais_equivalentes FROM public.pessoas_vinculos_horas v
                               WHERE v.pessoa_id = p.id AND v.deleted_at IS NULL AND (v.valido_de IS NULL OR v.valido_de <= v_hoje)
                                 AND (v.valido_ate IS NULL OR v.valido_ate >= v_hoje)
                               ORDER BY v.valido_de DESC NULLS LAST LIMIT 1),
           'oficios', (SELECT coalesce(jsonb_agg(s.nome ORDER BY s.nome), '[]'::jsonb)
                         FROM public.pessoas_oficios po JOIN public.ops_skill s ON s.id = po.skill_id WHERE po.pessoa_id = p.id),
           'edificios', (SELECT coalesce(jsonb_agg(jsonb_build_object('edificio_id', z.edificio_id, 'nome', e.nome, 'funcoes', z.funcoes,
                                   'atribuicoes', z.atribs) ORDER BY e.nome), '[]'::jsonb)
                           FROM (SELECT y.edificio_id, jsonb_agg(DISTINCT y.funcao) AS funcoes,
                                        coalesce(jsonb_agg(jsonb_build_object('id', y.atrib_id, 'funcao', y.funcao, 'formado_em', y.formado_em,
                                                   'desde', y.desde)) FILTER (WHERE y.atrib_id IS NOT NULL), '[]'::jsonb) AS atribs
                                   FROM (SELECT a.edificio_id, a.funcao, a.id AS atrib_id, a.formado_em, a.desde
                                           FROM public.bmg_equipa_atribuicoes a
                                          WHERE a.pessoa_id = p.id AND (a.ate IS NULL OR a.ate >= v_hoje)
                                         UNION ALL SELECT lt.edificio_id, 'limpeza', NULL, NULL, NULL FROM public.bmg_limpeza_tarefas lt
                                          WHERE lt.responsavel_pessoa_id = p.id AND lt.ativa
                                         UNION ALL SELECT q.edificio_id, 'tecnico', NULL, NULL, NULL FROM public.bmg_equipamentos q
                                          WHERE q.tecnico_pessoa_id = p.id
                                         UNION ALL SELECT t.edificio_id, 'concierge', NULL, NULL, NULL FROM public.bmg_concierge_turnos t
                                          WHERE t.pessoa_id = p.id AND (t.valido_ate IS NULL OR t.valido_ate >= v_hoje)
                                         UNION ALL SELECT e2.id, 'gestor', NULL, NULL, NULL FROM public.bmg_edificios e2
                                          WHERE e2.gestor_pessoa_id = p.id AND e2.deleted_at IS NULL) y
                                  GROUP BY y.edificio_id) z
                           JOIN public.bmg_edificios e ON e.id = z.edificio_id AND e.deleted_at IS NULL),
           'blocos_semana', coalesce((v_blocos ->> p.id::text)::int, 0),
           'carga_pct', least(100, round(coalesce((v_blocos ->> p.id::text)::int, 0) * 100.0 / 20)),
           'certificacao', (SELECT jsonb_build_object('id', c.id, 'programa', c.programa, 'inicio', c.inicio, 'dias', v_hoje - c.inicio,
                                     'testes', c.testes, 'roleplays', to_jsonb(c.roleplays), 'execucoes', c.execucoes,
                                     'meta_execucoes', c.meta_execucoes, 'recertificacao', c.recertificacao, 'notas', c.notas,
                                     'fase', public.bmg_cert_fase(c.inicio, c.testes, c.roleplays, c.execucoes, c.meta_execucoes))
                              FROM public.bmg_certificacoes c WHERE c.pessoa_id = p.id AND c.programa = 'comercial'))
           ORDER BY public.bmg_pessoa_nome(p.id)), '[]'::jsonb)
    INTO v_r
    FROM public.pessoas p WHERE p.id = ANY (v_pessoas);

  RETURN jsonb_build_object('organization_id', p_org, 'empresa', public.bmg_nome_curto(p_org), 'hoje', v_hoje, 'semana_inicio', v_ini,
                            'pessoas', v_r,
                            'permissoes', jsonb_build_object('editar', public.bmg_f4_pode(ARRAY['bmg.equipas.editar'], p_org, NULL)));
END;
$function$;

-- Painel operacional: por edifício visível (filtro opcional por empresa dona/ligada), os números do dia de cada área que o
-- utilizador pode ver (null = sem acesso a essa área).
CREATE FUNCTION public.bmg_ler_operacao_carteira(p_org uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_hoje date := public.bmg_hoje();
  v_limp uuid[]; v_conc uuid[]; v_fm uuid[]; v_r jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  v_limp := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.limpeza.ver'));
  v_conc := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.concierge.ver'));
  v_fm   := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.fm.ver'));
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'edificio_id', e.id, 'nome', e.nome, 'concierge', EXISTS (SELECT 1 FROM public.bmg_edificio_orgs l WHERE l.edificio_id = e.id
                                                                       AND l.papel = 'concierge' AND (l.ate IS NULL OR l.ate >= current_date)),
           'gestor_nome', public.bmg_pessoa_nome(e.gestor_pessoa_id),
           'limpeza', (SELECT jsonb_build_object(
                         'atraso', count(*) FILTER (WHERE coalesce(lt.ultima_em + lt.frequencia_dias, v_hoje) < v_hoje),
                         'hoje', count(*) FILTER (WHERE coalesce(lt.ultima_em + lt.frequencia_dias, v_hoje) = v_hoje),
                         'total', count(*))
                         FROM public.bmg_limpeza_tarefas lt
                        WHERE lt.edificio_id = e.id AND lt.ativa AND (e.organization_id = ANY (v_limp) OR lt.organization_id = ANY (v_limp))),
           'consumiveis_abaixo', (SELECT count(*) FROM public.bmg_arrecadacoes a JOIN public.stocks s ON s.warehouse_id = a.warehouse_id
                                   WHERE a.edificio_id = e.id AND s.deleted_at IS NULL AND s.minimum_quantity > 0
                                     AND s.quantity <= s.minimum_quantity
                                     AND (e.organization_id = ANY (v_limp) OR a.organization_id = ANY (v_limp))),
           'encomendas_por_entregar', CASE WHEN e.organization_id = ANY (v_conc) OR EXISTS (
                                        SELECT 1 FROM public.bmg_edificio_orgs l WHERE l.edificio_id = e.id AND l.papel = 'concierge'
                                           AND l.organization_id = ANY (v_conc))
                                      THEN (SELECT count(*) FROM public.bmg_concierge_encomendas x
                                             WHERE x.edificio_id = e.id AND x.entregue_em IS NULL
                                               AND (e.organization_id = ANY (v_conc) OR x.organization_id = ANY (v_conc))) END,
           'backlog_aberto', CASE WHEN e.organization_id = ANY (v_fm)
                                  THEN (SELECT count(*) FROM public.bmg_fm_backlog b WHERE b.edificio_id = e.id AND b.estado <> 'concluida') END,
           'prazos_alerta', CASE WHEN e.organization_id = ANY (v_fm)
                                 THEN (SELECT count(*) FROM public.bmg_fm_prazos z WHERE z.edificio_id = e.id AND z.decisao IS NULL
                                          AND z.termo - v_hoje <= 60) END)
           ORDER BY e.nome), '[]'::jsonb)
    INTO v_r
    FROM public.bmg_edificios e
   WHERE e.deleted_at IS NULL AND e.id IN (SELECT public.bmg_edificios_visiveis())
     AND (p_org IS NULL OR e.organization_id = p_org
          OR EXISTS (SELECT 1 FROM public.bmg_edificio_orgs l WHERE l.edificio_id = e.id AND l.organization_id = p_org
                        AND (l.ate IS NULL OR l.ate >= current_date)));
  RETURN jsonb_build_object('hoje', v_hoje, 'edificios', v_r);
END;
$function$;

-- ==============================================================================
-- 5. bmg_desligar_empresa: conta também as linhas da Fase 4 (substitui a versão de 20270160030000; md5 verificado acima)
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.bmg_desligar_empresa(p_edificio uuid, p_org uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_e public.bmg_edificios%ROWTYPE;
  v_tem boolean := false;
BEGIN
  SELECT * INTO v_e FROM public.bmg_edificios WHERE id = p_edificio AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir('bmg.edificios.editar', v_e.organization_id, 'desligar empresas do edifício');
  IF p_org = v_e.organization_id THEN
    RAISE EXCEPTION 'BMG008: Não se pode desligar a empresa dona do edifício.' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.bmg_edificio_orgs WHERE edificio_id = p_edificio AND organization_id = p_org) THEN
    RAISE EXCEPTION 'BMG006: A empresa não está ligada a este edifício.' USING ERRCODE = '23514';
  END IF;
  -- registos da empresa no edifício (as tabelas das migrações seguintes, se já existirem)
  IF to_regclass('public.bmg_equipamentos') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.bmg_equipamentos WHERE edificio_id = $1 AND organization_id = $2)
                 OR EXISTS (SELECT 1 FROM public.bmg_inspecoes WHERE edificio_id = $1 AND organization_id = $2)'
      INTO v_tem USING p_edificio, p_org;
  END IF;
  IF NOT v_tem AND to_regclass('public.bmg_ocorrencias') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.bmg_ocorrencias WHERE edificio_id = $1 AND organization_id = $2)
                 OR EXISTS (SELECT 1 FROM public.bmg_arrecadacoes WHERE edificio_id = $1 AND organization_id = $2)'
      INTO v_tem USING p_edificio, p_org;
  END IF;
  -- Fase 4: limpeza, portaria e afetações (as chaves destas tabelas apontam para a ligação)
  IF NOT v_tem THEN
    v_tem := EXISTS (SELECT 1 FROM public.bmg_limpeza_tarefas WHERE edificio_id = p_edificio AND organization_id = p_org)
          OR EXISTS (SELECT 1 FROM public.bmg_concierge_turnos WHERE edificio_id = p_edificio AND organization_id = p_org)
          OR EXISTS (SELECT 1 FROM public.bmg_concierge_encomendas WHERE edificio_id = p_edificio AND organization_id = p_org)
          OR EXISTS (SELECT 1 FROM public.bmg_concierge_visitas WHERE edificio_id = p_edificio AND organization_id = p_org)
          OR EXISTS (SELECT 1 FROM public.bmg_concierge_livro WHERE edificio_id = p_edificio AND organization_id = p_org)
          OR EXISTS (SELECT 1 FROM public.bmg_equipa_atribuicoes WHERE edificio_id = p_edificio AND organization_id = p_org);
  END IF;
  -- as afetações em curso desta empresa no edifício terminam hoje (ou apagam-se se ainda não tinham começado)
  DELETE FROM public.bmg_equipa_atribuicoes
   WHERE edificio_id = p_edificio AND organization_id = p_org AND ate IS NULL AND desde > current_date;
  UPDATE public.bmg_equipa_atribuicoes SET ate = current_date, updated_by = auth.uid()
   WHERE edificio_id = p_edificio AND organization_id = p_org AND ate IS NULL;
  IF v_tem THEN
    UPDATE public.bmg_edificio_orgs SET ate = greatest(current_date, desde)
     WHERE edificio_id = p_edificio AND organization_id = p_org;
  ELSE
    DELETE FROM public.bmg_edificio_orgs WHERE edificio_id = p_edificio AND organization_id = p_org;
  END IF;
END;
$function$;

-- ==============================================================================
-- 6. Privilégios das funções
-- ==============================================================================
DO $privs$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT p.oid::regprocedure AS f, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname IN ('bmg_cert_fase', 'bmg_agenda_blocos', 'bmg_atribuir_pessoa', 'bmg_terminar_atribuicao',
                    'bmg_guardar_certificacao', 'bmg_ler_agenda', 'bmg_ler_equipas', 'bmg_ler_operacao_carteira') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.f);
    IF r.proname NOT IN ('bmg_cert_fase', 'bmg_agenda_blocos') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.f);
    END IF;
  END LOOP;
END;
$privs$;

COMMIT;
