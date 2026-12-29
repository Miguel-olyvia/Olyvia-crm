-- ==============================================================================
-- 20270182000000 — RH: as respostas às dúvidas do manual, e a BMInvest (29/12/2026)
-- ==============================================================================
-- 1. BMG Services: entram as regras salariais que o manual dá à BMGest (é a mesma empresa), desde 01/12/2026. Só troca a regra dos dados de teste;
--    se alguém já gravou outra, fica essa. O manual não dá valores para o quilómetro nem para as ajudas de custo: ficam os que lá estavam.
-- 2. BMInvest: empresa nova, só com o RH e os utilizadores. Fica à parte das outras quatro, para não aparecer nos edifícios nem nos técnicos.
--    Ninguém ganha acesso aqui: isso é o «BMG 50».
-- 3. Contratos a termo: renovam 6 meses, duas vezes, e depois passam a sem termo. Só onde a empresa ainda não escolheu nada.
-- 4. Avisos: o da renovação diz qual é e o que acontece a seguir (e quando a lei já a dá como efetiva); o do Relatório Único diz o prazo da lei;
--    o do certificado da baixa diz que a data é só um lembrete.
-- 5. Interprev: o email geral fica nos contactos da medicina do trabalho, onde estiver vazio.
-- Não apaga nada e pode correr duas vezes. SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TEMP TABLE bmg49 ON COMMIT DROP AS
SELECT o.id, o.name AS nome FROM public.anew_organizations o
 WHERE o.name IN ('BMG Services Beta', 'BMClean Beta', 'BM24 Beta', 'BMConcierge Beta') AND o.deleted_at IS NULL AND o.metadata ->> 'beta' = 'true';

DO $guardas$
BEGIN
  IF (SELECT count(*) FROM bmg49) <> 4 OR (SELECT count(DISTINCT nome) FROM bmg49) <> 4 THEN
    RAISE EXCEPTION 'G1: esperava as quatro empresas da BMG e encontrei: %. Nada foi alterado.', (SELECT coalesce(string_agg(nome, ', ' ORDER BY nome), 'nenhuma') FROM bmg49);
  END IF;
  IF to_regclass('public.hr_rh_config') IS NULL OR to_regclass('public.hr_regras_fim_contrato') IS NULL
     OR to_regprocedure('public.bmg_pascoa(integer)') IS NULL OR to_regprocedure('public.hr_avisos_candidatos(uuid,date)') IS NULL THEN
    RAISE EXCEPTION 'G2: falta correr primeiro os ficheiros «BMG 45» a «BMG 48». Nada foi alterado.';
  END IF;
  IF (SELECT count(*) FROM public.anew_organizations WHERE name = 'BMInvest Beta' AND deleted_at IS NULL) > 1 THEN
    RAISE EXCEPTION 'G3: há mais do que uma «BMInvest Beta». Nada foi alterado.';
  END IF;
END;
$guardas$;

-- ------------------------------------------------------------------------------------------------------------- BMInvest
DO $empresa$
DECLARE v_id uuid;
BEGIN
  SELECT o.id INTO v_id FROM public.anew_organizations o WHERE o.name = 'BMInvest Beta' AND o.deleted_at IS NULL;
  IF v_id IS NULL THEN
    INSERT INTO public.anew_organizations (name, type, description, status, is_fiscal, is_work_org, metadata)
    VALUES ('BMInvest Beta', 'empresa', 'Comercial e gerência. Só recursos humanos.', 'active', false, true, '{"beta": true}'::jsonb) RETURNING id INTO v_id;
    INSERT INTO public.org_perfil (organization_id, tipo_negocio, tema, cor_acento)
    SELECT v_id, 'holding', p.tema, NULL FROM public.org_perfil p JOIN bmg49 e ON e.id = p.organization_id WHERE e.nome = 'BMG Services Beta';
    -- Sem linha, um módulo antigo fica ligado: por isso entram todos, e só ficam ligados os que esta empresa usa.
    INSERT INTO public.org_modulos (organization_id, modulo, ativo)
    SELECT v_id, m.modulo, m.modulo IN ('home', 'users', 'bmg_rh', 'bmg_estetica')
      FROM (SELECT unnest(ARRAY['home', 'users', 'bmg_rh', 'bmg_estetica', 'crm', 'equipas-obra', 'tecnicos', 'catalogo', 'rh-exemplo', 'settings', 'platform', 'dashboard',
                                'atividades', 'operacao', 'cerebro', 'controlo-gestao', 'organizations', 'ativos', 'marketing', 'inventory', 'frota', 'rh-exemplo-eu', 'edificios',
                                'negocios', 'orcamentos', 'propostas', 'venda-direta', 'contratos-cliente', 'encomendas-cliente', 'modelos-contrato', 'modelos-orcamento', 'modelos-proposta']) AS modulo
            UNION SELECT x.modulo FROM public.org_modulos x) m;
  END IF;
  INSERT INTO bmg49 (id, nome) VALUES (v_id, 'BMInvest Beta');
END;
$empresa$;

-- O ponto também para uma empresa que está sozinha (a BMInvest). As outras ficam como estavam.
CREATE OR REPLACE FUNCTION public.bmg_beta_ponto_empresas(p_org uuid, OUT mae uuid, OUT empresas uuid[])
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_tipo text;
BEGIN
  empresas := '{}';
  -- o ponto anda com o RH da BMG Beta (módulo bmg_rh)
  IF p_org IS NULL OR NOT public.org_modulo_ativo(p_org, 'bmg_rh') THEN RETURN; END IF;
  SELECT op.tipo_negocio INTO v_tipo FROM public.org_perfil op WHERE op.organization_id = p_org;
  IF v_tipo = 'gestao_fm' THEN
    mae := p_org;
    empresas := ARRAY(SELECT p_org UNION SELECT h.child_org_id FROM public.anew_hierarchy h
                        JOIN public.org_perfil op ON op.organization_id = h.child_org_id AND op.tipo_negocio IN ('limpeza', 'manutencao', 'concierge')
                       WHERE h.parent_org_id = p_org AND lower(h.relationship_type) = 'parent_of');
  ELSIF v_tipo IN ('limpeza', 'manutencao', 'concierge', 'holding') THEN
    empresas := ARRAY[p_org];
    SELECT h.parent_org_id INTO mae
      FROM public.anew_hierarchy h JOIN public.org_perfil op ON op.organization_id = h.parent_org_id AND op.tipo_negocio = 'gestao_fm'
     WHERE h.child_org_id = p_org AND lower(h.relationship_type) = 'parent_of'
     LIMIT 1;
  END IF;
END;
$function$;

DO $bminvest$
DECLARE v_org uuid; v_mae uuid; v_autor uuid;
BEGIN
  SELECT id INTO STRICT v_org FROM bmg49 WHERE nome = 'BMInvest Beta';
  SELECT id INTO STRICT v_mae FROM bmg49 WHERE nome = 'BMG Services Beta';
  SELECT u.id INTO v_autor FROM public.anew_users u
   WHERE u.deleted_at IS NULL AND u.auth_user_id IS NOT NULL AND public.has_anew_permission_in_org(u.auth_user_id, 'hr.assiduidade.gerir', v_mae)
   ORDER BY (lower(u.name) LIKE 'rúben%' OR lower(u.name) LIKE 'ruben%') DESC, u.created_at, u.id LIMIT 1;
  IF v_autor IS NULL THEN RAISE EXCEPTION 'G4: ninguém gere a assiduidade da BMG Services. Nada foi alterado.'; END IF;

  -- Quem paga estes dias é a Segurança Social.
  UPDATE public.hr_ausencias_tipos t SET remunerada = false
   WHERE t.organization_id = v_org AND t.deleted_at IS NULL AND t.remunerada AND t.codigo IN ('BAIXA_MEDICA', 'LICENCA_PARENTAL', 'DOENCA_FAMILIAR');

  INSERT INTO public.hr_codigos_processamento (organization_id, codigo, nome, descricao, activo, modo_calculo, percentagem, origem_automatica)
  SELECT v_org, c.codigo, c.nome, 'Paga a hora mais a percentagem das regras salariais.', true, 'percentagem_hora_normal', c.pct, c.origem
    FROM (VALUES ('HEX', 'Horas extra em dia de trabalho', 50::numeric, 'horas_extra'), ('HEF', 'Trabalho em dia feriado', 100::numeric, 'feriado_trabalhado'),
                 ('HED', 'Trabalho em dia de descanso', 100::numeric, 'descanso_trabalhado')) AS c(codigo, nome, pct, origem)
   WHERE NOT EXISTS (SELECT 1 FROM public.hr_codigos_processamento x
                      WHERE x.organization_id = v_org AND ((x.activo AND x.origem_automatica = c.origem) OR lower(btrim(x.codigo)) = lower(c.codigo)));

  INSERT INTO public.hr_horas_extra_config (organization_id, aprovacao_conta_desde, updated_by) VALUES (v_org, DATE '2026-12-01', v_autor) ON CONFLICT (organization_id) DO NOTHING;
  INSERT INTO public.hr_rh_config (organization_id, smtp_organization_id) VALUES (v_org, v_mae) ON CONFLICT (organization_id) DO NOTHING;

  INSERT INTO public.schedule_holidays (organization_id, country_code, name, holiday_date, is_recurring, is_custom, created_by)
  SELECT v_org, 'PT', d.nome, d.dia, d.todos, false, v_autor FROM (
    SELECT f.dia, f.nome, true AS todos FROM (VALUES
      (DATE '2026-01-01', 'Ano Novo'), ('2026-04-25', 'Dia da Liberdade'), ('2026-05-01', 'Dia do Trabalhador'), ('2026-06-10', 'Dia de Portugal'),
      ('2026-08-15', 'Assunção de Nossa Senhora'), ('2026-10-05', 'Implantação da República'), ('2026-11-01', 'Todos os Santos'),
      ('2026-12-01', 'Restauração da Independência'), ('2026-12-08', 'Imaculada Conceição'), ('2026-12-25', 'Natal')) f(dia, nome)
    UNION ALL
    SELECT public.bmg_pascoa(a) + m.dias, m.nome, false
      FROM generate_series(2026, 2035) a CROSS JOIN (VALUES (-2, 'Sexta-feira Santa'), (0, 'Páscoa'), (60, 'Corpo de Deus')) m(dias, nome)) d
   WHERE NOT EXISTS (SELECT 1 FROM public.schedule_holidays h WHERE h.organization_id = v_org
                        AND CASE WHEN d.todos THEN h.is_recurring AND to_char(h.holiday_date, 'MM-DD') = to_char(d.dia, 'MM-DD') ELSE h.holiday_date = d.dia END);

  -- O manual só dá o valor da refeição. As horas extra ficam no mínimo que dá às outras empresas do grupo.
  IF NOT EXISTS (SELECT 1 FROM public.hr_regras_salariais x WHERE x.organization_id = v_org) THEN
    PERFORM public.hr_regras_salariais_guardar_core(v_org, DATE '2026-12-01',
      '{"subsidio_limite_min":300,"subsidio_valor_hora":0,"subsidio_valor_dia":10.46,"he_pct_dia_util":50,"he_pct_dia_util_seguintes":75,"he_pct_feriado":100,"he_pct_descanso":100,"noturnas":[{"hora_inicio":"21:00","hora_fim":"06:00","percentagem":25}]}'::jsonb, v_autor);
  END IF;
END;
$bminvest$;

-- ------------------------------------------------------------------------------------------- as regras da BMG Services
DO $bmgs$
DECLARE v_org uuid; v_autor uuid; v_regra record; v_fechado date; v_teste boolean := false;
BEGIN
  SELECT id INTO STRICT v_org FROM bmg49 WHERE nome = 'BMG Services Beta';
  SELECT u.id INTO v_autor FROM public.anew_users u
   WHERE u.deleted_at IS NULL AND u.auth_user_id IS NOT NULL AND public.has_anew_permission_in_org(u.auth_user_id, 'hr.assiduidade.gerir', v_org)
   ORDER BY (lower(u.name) LIKE 'rúben%' OR lower(u.name) LIKE 'ruben%') DESC, u.created_at, u.id LIMIT 1;
  SELECT r.id, r.valido_de INTO v_regra FROM public.hr_regras_salariais r
   WHERE r.organization_id = v_org AND r.substituida_em IS NULL AND r.valido_ate IS NULL ORDER BY r.valido_de DESC LIMIT 1;
  IF FOUND AND to_regclass('copias.bmg_rh_teste') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM copias.bmg_rh_teste t WHERE t.tabela = ''hr_regras_salariais'' AND t.id::text = $1 AND NOT t.real)' INTO v_teste USING v_regra.id::text;
  END IF;
  IF v_regra.id IS NULL OR v_teste THEN
    SELECT max(pp.data_fim) INTO v_fechado FROM public.hr_periodos_processamento pp WHERE pp.organization_id = v_org AND pp.estado = 'fechado';
    PERFORM public.hr_regras_salariais_guardar_core(v_org, greatest(DATE '2026-12-01', v_regra.valido_de, v_fechado + 1),
      coalesce(public.hr_regras_salariais_json(v_regra.id, false) - ARRAY['id', 'valido_de', 'valido_ate', 'criada_em', 'criada_por_nome', 'substituida_em'], '{}'::jsonb)
        || '{"subsidio_limite_min":300,"subsidio_valor_hora":0,"subsidio_valor_dia":6.15,"he_pct_dia_util":50,"he_pct_dia_util_seguintes":75,"he_pct_feriado":100,"he_pct_descanso":100,"iht_pct":25,"noturnas":[{"hora_inicio":"21:00","hora_fim":"06:00","percentagem":25}]}'::jsonb,
      v_autor);
  END IF;
END;
$bmgs$;

-- ------------------------------------------------------------------------------------------------ renovações e contactos
INSERT INTO public.hr_regras_fim_contrato (organization_id, ativo, dias_aviso, renovacao_automatica, max_renovacoes, duracao_renovacao_valor, duracao_renovacao_unidade, ao_atingir_limite)
SELECT e.id, true, 30, true, 2, 6, 'meses', 'converter_sem_termo' FROM bmg49 e
ON CONFLICT (organization_id) DO NOTHING;

UPDATE public.hr_rh_config c SET contactos = c.contactos || '{"medicina": "geral@interprev.pt"}'::jsonb
  FROM bmg49 e WHERE e.id = c.organization_id AND nullif(btrim(coalesce(c.contactos ->> 'medicina', '')), '') IS NULL;

-- ------------------------------------------------------------------------------------------------------------------ avisos
-- O que acontece a um contrato a termo se ninguém decidir nada, em palavras.
-- As renovações somadas não podem passar a duração do contrato inicial (artigo 149.º do Código do Trabalho): se passarem, a lei dá a pessoa como
-- efetiva a partir dessa renovação (artigo 147.º). A folga de 3 dias é para os meses de tamanho diferente.
CREATE OR REPLACE FUNCTION public.hr_contrato_renovacao_texto(p_vinculo uuid) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE v record; r record; v_que text := public.hr_contrato_o_que_acontece(p_vinculo); v_inicial date; v_novo date; v_limite date;
BEGIN
  SELECT x.data_inicio, x.data_fim, coalesce(x.renovacoes_realizadas, 0) AS feitas INTO v FROM public.pessoas_vinculos x WHERE x.id = p_vinculo;
  IF v.data_fim IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO r FROM public.hr_contrato_regra_efectiva(p_vinculo);
  IF v_que = 'converte_sem_termo' THEN
    RETURN 'Já teve ' || CASE WHEN v.feitas = 1 THEN 'a renovação prevista' ELSE 'as ' || v.feitas || ' renovações previstas' END || ': se ninguém decidir, a pessoa passa a efetiva.';
  END IF;
  IF v_que IS DISTINCT FROM 'renova_automaticamente' THEN RETURN NULL; END IF;
  SELECT coalesce(min(h.data_fim_anterior), v.data_fim) INTO v_inicial FROM public.hr_contrato_renovacoes h WHERE h.vinculo_id = p_vinculo AND h.tipo <> 'conversao_sem_termo';
  v_novo := (v.data_fim + 1 + CASE WHEN r.duracao_valor IS NULL THEN age(v_inicial + 1, v.data_inicio)
                                   WHEN r.duracao_unidade = 'dias' THEN make_interval(days => r.duracao_valor) ELSE make_interval(months => r.duracao_valor) END)::date - 1;
  v_limite := (v_inicial + 1 + age(v_inicial + 1, v.data_inicio))::date - 1;
  RETURN 'Se ninguém decidir, renova sozinho até ' || to_char(v_novo, 'DD/MM/YYYY') || ' (renovação ' || (v.feitas + 1) || ' de ' || r.max_renovacoes || ').'
    || CASE WHEN v_novo > v_limite + 3 THEN ' Atenção: com esta, as renovações passam a duração do contrato inicial e, pela lei, a pessoa fica logo efetiva. Confirme com os advogados.' ELSE '' END;
END $f$;
REVOKE ALL ON FUNCTION public.hr_contrato_renovacao_texto(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.hr_contrato_renovacao_texto(uuid) TO service_role;

DO $avisos$
DECLARE
  d text := replace(pg_get_functiondef('public.hr_avisos_candidatos(uuid,date)'::regprocedure), E'\r', '');
  v_trocas text[][] := ARRAY[
    [$a$'Já passou o prazo de 15 dias para a empresa avisar. Sem acordo, o contrato renova a ' || to_char(g.data_fim, 'DD/MM/YYYY') || '.' END,$a$,
     $b$'Já passou o prazo de 15 dias para a empresa avisar. Sem acordo, o contrato continua depois de ' || to_char(g.data_fim, 'DD/MM/YYYY') || '.' END
             || coalesce(' ' || public.hr_contrato_renovacao_texto(g.vinculo_id), ''),$b$],
    [$a$|| '. Junte o certificado.',$a$,
     $b$|| '. Junte o certificado. A lei não marca os dias: esta data é só um lembrete.',$b$],
    [$a$'Quem entrega é a empresa de medicina do trabalho. Confirme com ela a data e os dados em falta.'$a$,
     $b$'Entrega-se de 16 de março a 15 de abril, mas o prazo pode ser adiado: em 2026 foi até 31 de maio. Quem entrega é a empresa de medicina do trabalho: confirme com ela a data e os dados em falta.'$b$],
    [$a$make_date(extract(year FROM p_hoje)::int, 2, 15) AND make_date(extract(year FROM p_hoje)::int, 4, 30)$a$,
     $b$make_date(extract(year FROM p_hoje)::int, 2, 15) AND make_date(extract(year FROM p_hoje)::int, 5, 31)$b$]];
  i integer; v_antes text; v_depois text;
BEGIN
  IF position('hr_contrato_renovacao_texto' IN d) = 0 THEN
    FOR i IN 1 .. array_length(v_trocas, 1) LOOP
      v_antes := replace(v_trocas[i][1], E'\r', ''); v_depois := replace(v_trocas[i][2], E'\r', '');
      IF (length(d) - length(replace(d, v_antes, ''))) / length(v_antes) <> 1 THEN RAISE EXCEPTION 'A1: a troca % dos avisos não bate certo. Nada foi alterado.', i; END IF;
      d := replace(d, v_antes, v_depois);
    END LOOP;
    EXECUTE d;
  END IF;
END;
$avisos$;

DO $verificar$
DECLARE v_falta text;
BEGIN
  SELECT string_agg(e.nome, ', ' ORDER BY e.nome) INTO v_falta FROM bmg49 e
   WHERE NOT EXISTS (SELECT 1 FROM public.hr_rh_config c WHERE c.organization_id = e.id)
      OR NOT EXISTS (SELECT 1 FROM public.hr_regras_fim_contrato f WHERE f.organization_id = e.id)
      OR NOT EXISTS (SELECT 1 FROM public.hr_regras_salariais x WHERE x.organization_id = e.id AND x.substituida_em IS NULL AND x.valido_ate IS NULL)
      OR cardinality(public.hr_horas_extra_feriados(e.id, DATE '2027-01-01', DATE '2027-12-31')) < 13;
  IF v_falta IS NOT NULL THEN RAISE EXCEPTION 'V1: ficou alguma coisa por pôr em: %. Nada foi alterado.', v_falta; END IF;
  IF EXISTS (SELECT 1 FROM bmg49 e JOIN public.org_modulos m ON m.organization_id = e.id
              WHERE e.nome = 'BMInvest Beta' AND m.ativo AND m.modulo LIKE 'bmg\_%' AND m.modulo NOT IN ('bmg_rh', 'bmg_estetica')) THEN
    RAISE NOTICE 'A BMInvest tem mais módulos ligados do que os do RH: alguém os ligou depois.';
  END IF;
END;
$verificar$;

-- O que ficou em cada empresa.
SELECT e.nome AS empresa, x.valido_de AS regras_desde, x.subsidio_valor_dia AS refeicao_por_dia, x.he_pct_dia_util || ' / ' || coalesce(x.he_pct_dia_util_seguintes::text, '-') AS extra_1a_e_seguintes,
       f.max_renovacoes || ' x ' || coalesce(f.duracao_renovacao_valor || ' ' || f.duracao_renovacao_unidade, 'igual à inicial') AS renovacoes, f.ao_atingir_limite AS depois,
       c.contactos ->> 'medicina' AS medicina
  FROM bmg49 e JOIN public.hr_regras_salariais x ON x.organization_id = e.id AND x.substituida_em IS NULL AND x.valido_ate IS NULL
  JOIN public.hr_regras_fim_contrato f ON f.organization_id = e.id JOIN public.hr_rh_config c ON c.organization_id = e.id ORDER BY e.nome;

NOTIFY pgrst, 'reload schema';
COMMIT;
