-- ==============================================================================
-- REVERTER-f2e.sql — desfaz 20270163400000, 20270163410000 e 20270163420000 (diagnóstico estruturado por problemas)
-- ==============================================================================
-- Base: só RH (uetjghdkwbywbftedtth), via rhq.ps1. NUNCA a principal. SÓ COM APROVAÇÃO EXPRESSA.
-- Correr antes APAGAR-demo-f2e.sql se a demonstração foi carregada.
-- APAGA OS DADOS da F2e: os problemas das leads e a biblioteca de problemas típicos. As respostas antigas do diagnóstico
-- nunca foram tocadas (continuam em bmg_op_respostas), por isso o diagnóstico volta a ser exatamente o de antes.
-- Recusa se houver problemas que não sejam da migração nem da demonstração (trabalho real), salvo com
--   SET bmg.f2e_reverter_forcar = 'on'; antes de correr.
-- Repõe, byte a byte (pg_get_functiondef de 16/12/2026), as 6 funções alteradas, a descrição das variáveis diag.* e o
-- comentário de bmg_op_respostas; volta a pôr a secção do diagnóstico (cópia da v1) no rascunho do questionário, se houver.
-- Retira as 3 linhas de supabase_migrations.schema_migrations; os ficheiros supabase/migrations/2027016340*/41*/42* saem à
-- mão, no git.
-- ==============================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';
SELECT set_config('bmg.diag_legado', 'on', true);

DO $g$
DECLARE
  r record;
BEGIN
  IF to_regclass('public.bmg_op_problemas') IS NULL THEN RAISE EXCEPTION 'R1: a F2e não está aplicada.'; END IF;
  FOR r IN SELECT * FROM (VALUES
      ('public.bmg_quest_estado(uuid, text)', 'a8e2c87406fb04c381f40de6df44f2d0', '55000f20bb31ee2cd8fccfff079d5ac2'),
      ('public.bmg_op_bloqueios(uuid, integer)', '3691908c06601ee51571ced757ee7aeb', '88778d5f0b9a3051d467aa63dd19dcbb'),
      ('public.bmg_ler_lead(uuid)', '95b85fbc55060378e9f59a5369bccada', 'fc46e43017ebb9302162d97fa3772886'),
      ('public.bmg_op_proposta_conteudo(uuid)', '2730d6bd6f7948305df7e7e52bdaf491', '52e7c24c7a0999cd5f703ce9fa0e3621'),
      ('public.bmg_quest_questionarios()', '61e71e65520c9841d29cd7f8919c8d59', '4d21943172892d672629bb3999d8bc8c'),
      ('public.bmg_quest_criar_rascunho(uuid, uuid, text)', 'a2ef02cfc3a4060596cd9e9a10224b74', '1bfd27e9936781d4f04fe6ea161b18a1')) AS t(f, m_f2e, m_antes) LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.f))) <> r.m_f2e THEN
      RAISE EXCEPTION 'R2: % já não é a versão da F2e: rever antes de reverter.', r.f;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM public.bmg_op_problemas WHERE origem <> 'migracao' AND NOT demo)
     AND coalesce(current_setting('bmg.f2e_reverter_forcar', true), '') <> 'on' THEN
    RAISE EXCEPTION 'R3: há % problema(s) registados à mão nas leads: reverter apaga-os. Para forçar: SET bmg.f2e_reverter_forcar = ''on''.',
      (SELECT count(*) FROM public.bmg_op_problemas WHERE origem <> 'migracao' AND NOT demo);
  END IF;
END;
$g$;

-- 1. gatilhos do legado
DROP TRIGGER trg_bmg_op_respostas_20_diag_legado ON public.bmg_op_respostas;
DROP TRIGGER trg_bmg_quest_seccoes_20_diag_legado ON public.bmg_quest_seccoes;

-- 2. as 6 funções, como estavam
CREATE OR REPLACE FUNCTION public.bmg_quest_estado(p_op uuid, p_questionario text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_n integer; v_ok integer; v_nao integer;
BEGIN
  IF p_questionario = 'levantamento' THEN
    RETURN CASE WHEN (public.bmg_quest_ficha(p_op) ->> 'pct')::integer = 100 THEN 'ok' ELSE 'por' END;
  END IF;
  SELECT count(*), count(*) FILTER (WHERE g.ok), count(*) FILTER (WHERE g.valor = 'false'::jsonb)
    INTO v_n, v_ok, v_nao FROM public.bmg_quest_gate(p_op, p_questionario) g;
  RETURN CASE WHEN p_questionario IN ('icp', 'sql') AND v_nao > 0 THEN 'falha'
              WHEN v_ok = v_n THEN 'ok' ELSE 'por' END;
END;
$function$;

CREATE OR REPLACE FUNCTION public.bmg_op_bloqueios(p_op uuid, p_alvo integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  b jsonb := '[]'::jsonb;
  v_icp text; v_sql text;
  v_ficha jsonb;
  v_calc jsonb;
  v_pr public.bmg_op_propostas%ROWTYPE;
  v_falta text;
  v_n integer;
  v_diag text[];
BEGIN
  SELECT * INTO o FROM public.bmg_oportunidades WHERE id = p_op;
  v_icp := public.bmg_op_checklist_estado(p_op, 'icp');
  v_sql := public.bmg_op_checklist_estado(p_op, 'sql');
  IF p_alvo >= 1 AND v_icp <> 'ok' THEN
    SELECT count(*) INTO v_n FROM public.bmg_quest_gate(p_op, 'icp');
    b := b || jsonb_build_object('codigo', 'icp', 'titulo', 'Filtro ICP', 'separador', 'qualificacao',
      'texto', CASE WHEN v_n = 1 THEN 'A pergunta do filtro ICP tem de ser «sim»'
                    ELSE 'As ' || public.bmg_quest_extenso(v_n, true) || ' perguntas do filtro ICP têm de ser «sim»' END
               || ' para a lead passar a MQL.'
               || CASE WHEN v_icp = 'falha' THEN ' Há respostas «não»: classifique como Não qualificada, com motivo, e dê sempre resposta à lead.' ELSE '' END);
  END IF;
  IF p_alvo >= 3 AND v_sql <> 'ok' THEN
    SELECT string_agg(lower(g.rotulo), '; ' ORDER BY g.k) FILTER (WHERE NOT g.ok), count(*) INTO v_falta, v_n
      FROM public.bmg_quest_gate(p_op, 'sql') WITH ORDINALITY AS g(pergunta_id, chave, rotulo, valor, ok, k);
    b := b || jsonb_build_object('codigo', 'sql', 'titulo', 'Critérios SQL na R1', 'separador', 'qualificacao',
      'texto', 'Faltam critérios SQL (' || coalesce(v_falta, '') || '). Sem '
               || CASE WHEN v_n = 1 THEN 'ele' ELSE 'os ' || public.bmg_quest_extenso(v_n, false) END || ', a lead fica MQL em nutrição.');
  END IF;
  IF p_alvo >= 4 AND coalesce(o.classificacao, '') <> 'sql' THEN
    b := b || jsonb_build_object('codigo', 'classificacao', 'titulo', 'Visita de levantamento', 'separador', 'qualificacao',
      'texto', 'A visita de levantamento só se agenda com a lead classificada como SQL.');
  END IF;
  IF p_alvo >= 5 THEN
    IF o.visita_em IS NULL OR o.visita_em > public.bmg_hoje() THEN
      b := b || jsonb_build_object('codigo', 'visita', 'titulo', 'Visita de levantamento por fazer', 'separador', 'qualificacao',
        'texto', CASE WHEN o.visita_em IS NULL THEN 'Agende e faça a visita de levantamento: a ficha preenche-se na visita.'
                      ELSE 'A visita está marcada para ' || to_char(o.visita_em, 'DD/MM/YYYY') || ': só depois se passa ao diagnóstico.' END);
    END IF;
    v_ficha := public.bmg_op_ficha_itens(p_op);
    IF (v_ficha ->> 'pct')::integer < 100 THEN
      b := b || jsonb_build_object('codigo', 'ficha', 'titulo', 'Ficha de levantamento', 'separador', 'levantamento',
        'texto', 'A ficha está a ' || (v_ficha ->> 'pct') || ' %. Se faltar um elemento, é preferível voltar do que estimar.');
    END IF;
  END IF;
  IF p_alvo >= 6 AND public.bmg_quest_estado(p_op, 'diagnostico') <> 'ok' THEN
    v_diag := ARRAY(SELECT lower(g.rotulo) FROM public.bmg_quest_gate(p_op, 'diagnostico') WITH ORDINALITY AS g(pergunta_id, chave, rotulo, valor, ok, k)
                     ORDER BY g.k);
    b := b || jsonb_build_object('codigo', 'diagnostico', 'titulo', 'Diagnóstico', 'separador', 'diagnostico',
      'texto', 'Preencha ' || public.bmg_quest_lista(v_diag) || ': alimentam o diapositivo 04 da proposta.');
  END IF;
  IF p_alvo >= 7 THEN
    v_calc := public.bmg_op_calcular(p_op);
    IF NOT coalesce((v_calc ->> 'disponivel')::boolean, false) THEN
      b := b || jsonb_build_object('codigo', 'orcamento', 'titulo', 'Orçamento por calcular', 'separador', 'orcamento',
        'texto', CASE v_calc ->> 'motivo' WHEN 'sem_visita' THEN 'O orçamento só se calcula depois da visita de levantamento.'
                                          WHEN 'sem_metodo' THEN 'Ainda não há parâmetros do Método BMG.'
                                          ELSE 'Os parâmetros do Método BMG estão incompletos.' END);
    ELSE
      IF NOT coalesce((v_calc -> 'metodo' ->> 'validada')::boolean, false) THEN
        b := b || jsonb_build_object('codigo', 'metodo', 'titulo', 'Método BMG por validar', 'separador', 'orcamento',
          'texto', 'Os parâmetros do Método BMG ainda são valores de exemplo: a Direção tem de validar uma versão antes de a proposta sair.');
      END IF;
      IF NOT coalesce((v_calc ->> 'controlo_verde')::boolean, false) THEN
        b := b || jsonb_build_object('codigo', 'controlo', 'titulo', 'Folha CONTROLO', 'separador', 'orcamento',
          'texto', 'O pacote escolhido (' || o.pacote_escolhido || ') não está verde. Suba a margem ou registe a autorização da Direção.');
      END IF;
    END IF;
  END IF;
  IF p_alvo >= 8 THEN
    v_pr := public.bmg_op_proposta_atual(p_op);
    IF v_pr.r2_em IS NULL THEN
      b := b || jsonb_build_object('codigo', 'r2', 'titulo', 'R2 por agendar', 'separador', 'proposta',
        'texto', 'Agende a R2 antes de a proposta sair. A proposta apresenta-se na R2, nunca por email.');
    END IF;
    IF p_alvo >= 9 AND (v_pr.estado IS DISTINCT FROM 'apresentada') THEN
      b := b || jsonb_build_object('codigo', 'apresentada', 'titulo', 'Proposta por apresentar', 'separador', 'proposta',
        'texto', 'Registe a apresentação da proposta na R2 para começar o follow-up.');
    END IF;
  END IF;
  -- F2c (20270163200000): cada condição diz se é DURA (nunca se passa) ou só AVISO (passa-se com p_mesmo_assim).
  -- Aviso = preenchimento: ICP, SQL, classificação, ficha, diagnóstico e a visita só para entrar no Diagnóstico.
  -- Duro = a visita a partir do Orçamento (o orçamento precisa dela), orçamento calculado, Método validado, folha CONTROLO
  -- verde (aprovações da Direção), R2 agendada e proposta apresentada (congelamento na R2).
  RETURN coalesce((SELECT jsonb_agg(e.x || jsonb_build_object('duro',
                     NOT (e.x ->> 'codigo' IN ('icp', 'sql', 'classificacao', 'ficha', 'diagnostico')
                          OR (e.x ->> 'codigo' = 'visita' AND p_alvo <= 5))) ORDER BY e.k)
                     FROM jsonb_array_elements(b) WITH ORDINALITY AS e(x, k)), '[]'::jsonb);
END;
$function$;

CREATE OR REPLACE FUNCTION public.bmg_ler_lead(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  v_pr public.bmg_op_propostas%ROWTYPE;
  v_orc public.bmg_op_orcamentos%ROWTYPE;
  v_idx integer;
  v_ve boolean;
  v_calc jsonb;
  v_dn integer;
  v_versao uuid;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.ver', 'ver leads', false);
  v_idx := public.bmg_op_idx(o.etapa);
  v_ve := public.bmg_pode('bmg.custos.ver', o.organization_id) OR public.bmg_pode('bmg.metodo.ver', o.organization_id);
  v_versao := public.bmg_quest_versao_lead(o.id);
  v_pr := public.bmg_op_proposta_atual(o.id);
  IF v_pr.orcamento_id IS NOT NULL THEN SELECT * INTO v_orc FROM public.bmg_op_orcamentos WHERE id = v_pr.orcamento_id; END IF;
  v_calc := CASE WHEN v_orc.id IS NOT NULL THEN v_orc.calculo ELSE public.bmg_op_calcular(o.id) END;
  IF v_pr.estado = 'apresentada' THEN v_dn := public.bmg_hoje() - v_pr.apresentada_em; END IF;

  RETURN jsonb_build_object(
    'lead', jsonb_build_object(
      'id', o.id, 'numero', o.numero, 'organization_id', o.organization_id, 'nome', o.nome,
      'contacto_nome', o.contacto_nome, 'contacto_funcao', o.contacto_funcao, 'telefone', o.telefone, 'email', o.email,
      'origem', o.origem, 'direcao', o.direcao, 'decisor_cargo', o.decisor_cargo, 'nicho', o.nicho, 'modelo', o.modelo,
      'localizacao', o.localizacao, 'zona', o.zona, 'lat', o.lat, 'lng', o.lng, 'pisos', o.pisos, 'caves', o.caves,
      'fracoes_por_piso', o.fracoes_por_piso, 'estilo', o.estilo, 'nivel', o.nivel, 'servicos', to_jsonb(o.servicos),
      'etapa', o.etapa, 'etapa_idx', v_idx, 'etapa_desde', o.etapa_desde, 'coluna', coalesce(o.resultado, o.etapa),
      'classificacao', o.classificacao, 'motivo_classificacao', o.motivo_classificacao, 'resultado', o.resultado,
      'responsavel_pessoa_id', o.responsavel_pessoa_id,
      'responsavel_nome', (SELECT coalesce(nullif(btrim(p.nome_completo), ''), p.primeiro_nome) FROM public.pessoas p WHERE p.id = o.responsavel_pessoa_id),
      'proxima_acao', o.proxima_acao, 'r1_em', o.r1_em, 'visita_em', o.visita_em, 'notas', o.notas, 'demo', o.demo,
      'created_at', o.created_at, 'updated_at', o.updated_at),
    'qualificacao', jsonb_build_object(
      'icp', (SELECT jsonb_agg(jsonb_build_object('chave', q.chave, 'texto', q.rotulo,
                                                  'resposta', CASE WHEN q.tipo = 'sim_nao' THEN CASE r.valor WHEN 'true'::jsonb THEN 'sim' WHEN 'false'::jsonb THEN 'nao' END
                                                                   ELSE r.valor #>> '{}' END) ORDER BY s.ordem, q.ordem)
                FROM public.bmg_quest_perguntas q JOIN public.bmg_quest_seccoes s ON s.id = q.seccao_id
                LEFT JOIN public.bmg_op_respostas r ON r.oportunidade_id = o.id AND r.pergunta_id = q.id AND r.linha_chave = '' AND r.linha_id IS NULL
               WHERE q.versao_id = v_versao AND s.questionario = 'icp'),
      'sql', (SELECT jsonb_agg(jsonb_build_object('chave', q.chave, 'texto', q.rotulo,
                                                  'resposta', CASE WHEN q.tipo = 'sim_nao' THEN CASE r.valor WHEN 'true'::jsonb THEN 'sim' WHEN 'false'::jsonb THEN 'nao' END
                                                                   ELSE r.valor #>> '{}' END) ORDER BY s.ordem, q.ordem)
                FROM public.bmg_quest_perguntas q JOIN public.bmg_quest_seccoes s ON s.id = q.seccao_id
                LEFT JOIN public.bmg_op_respostas r ON r.oportunidade_id = o.id AND r.pergunta_id = q.id AND r.linha_chave = '' AND r.linha_id IS NULL
               WHERE q.versao_id = v_versao AND s.questionario = 'sql'),
      'icp_estado', public.bmg_op_checklist_estado(o.id, 'icp'), 'sql_estado', public.bmg_op_checklist_estado(o.id, 'sql'),
      'pode_agendar_visita', public.bmg_op_checklist_estado(o.id, 'sql') = 'ok' OR v_idx >= 3),
    'levantamento', jsonb_build_object(
      'oper', jsonb_build_object('utilizadores', public.bmg_quest_var(o.id, 'oper.utilizadores'), 'dias', public.bmg_quest_var(o.id, 'oper.dias'),
                                 'wc', public.bmg_quest_var(o.id, 'oper.wc'), 'cestos', public.bmg_quest_var(o.id, 'oper.cestos'),
                                 'contentores', public.bmg_quest_var(o.id, 'oper.contentores'),
                                 'garagem_m2', public.bmg_quest_var(o.id, 'oper.garagem_m2'),
                                 'alcatifa_m2', public.bmg_quest_var(o.id, 'oper.alcatifa_m2'),
                                 'distancia_km', public.bmg_quest_var(o.id, 'oper.distancia_km')),
      'fm_reporting', public.bmg_quest_var(o.id, 'fm_reporting'),
      'conc', jsonb_build_object('postos', public.bmg_quest_var(o.id, 'conc.postos'), 'horas_dia', public.bmg_quest_var(o.id, 'conc.horas_dia'),
                                 'dias_semana', public.bmg_quest_var(o.id, 'conc.dias_semana'),
                                 'seguranca_noturna', public.bmg_quest_var(o.id, 'conc.seguranca_noturna')),
      'trans', jsonb_build_object('nivel', public.bmg_quest_var(o.id, 'trans.nivel'), 'janelas', public.bmg_quest_var(o.id, 'trans.janelas'),
                                  'fronteira', public.bmg_quest_var(o.id, 'trans.fronteira')),
      'zonas', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', z.linha_id, 'zona', z.valores -> 'zonas.zona', 'area_m2', z.valores -> 'zonas.area_m2',
                                                             'cenario', z.valores -> 'zonas.cenario', 'vezes_semana', z.valores -> 'zonas.vezes_semana')
                                          ORDER BY z.ordem), '[]'::jsonb)
                  FROM public.bmg_quest_linhas_lead(o.id, 'zonas') z),
      'fm_tarefas', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', t.linha_id, 'tarefa', t.valores -> 'fm_tarefas.tarefa',
                                                                  'vezes_ano', t.valores -> 'fm_tarefas.vezes_ano', 'horas', t.valores -> 'fm_tarefas.horas')
                                               ORDER BY t.ordem), '[]'::jsonb)
                       FROM public.bmg_quest_linhas_lead(o.id, 'fm_tarefas') t),
      'sistemas', (SELECT jsonb_agg(jsonb_build_object('sistema', s.linha_chave, 'area', s.grupo, 'rotulo', s.rotulo,
                                                       'existe', CASE s.valores -> 'sistemas.existe' WHEN 'true'::jsonb THEN 'sim' WHEN 'false'::jsonb THEN 'nao' END,
                                                       'unidades', s.valores -> 'sistemas.unidades', 'executa', s.valores -> 'sistemas.executa',
                                                       'visitas_ano', s.valores -> 'sistemas.visitas_ano',
                                                       'horas_visita', s.valores -> 'sistemas.horas_visita',
                                                       'euro_visita', CASE WHEN v_ve THEN s.valores -> 'sistemas.euro_visita' END)
                                    ORDER BY s.ordem)
                     FROM public.bmg_quest_linhas_lead(o.id, 'sistemas') s),
      'fotos', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', ph.linha_id, 'caminho', ph.valores -> 'fotos.foto' -> 'caminho',
                                                             'legenda', ph.valores -> 'fotos.foto' -> 'legenda') ORDER BY ph.ordem), '[]'::jsonb)
                  FROM public.bmg_quest_linhas_lead(o.id, 'fotos') ph),
      'completude', public.bmg_op_ficha_itens(o.id)),
    'diagnostico', jsonb_build_object('problemas', public.bmg_quest_var(o.id, 'diag.problemas'),
      'solucao', public.bmg_quest_var(o.id, 'diag.solucao'), 'resultado', public.bmg_quest_var(o.id, 'diag.resultado'),
      'ok', public.bmg_quest_estado(o.id, 'diagnostico') = 'ok'),
    'orcamento', jsonb_build_object(
      'margens', jsonb_build_object('Good', o.margem_good, 'Better', o.margem_better, 'Best', o.margem_best),
      'pacote_escolhido', o.pacote_escolhido, 'pacotes_ajuste', o.pacotes_ajuste,
      'congelado', v_orc.id IS NOT NULL, 'congelado_em', v_orc.criado_em,
      'calculo', public.bmg_op_calc_publico(v_calc, v_ve)),
    'proposta', CASE WHEN v_pr.id IS NULL THEN NULL ELSE jsonb_build_object(
      'id', v_pr.id, 'versao', v_pr.versao, 'estado', v_pr.estado, 'slides', to_jsonb(v_pr.slides),
      'slides_prontos', (SELECT count(*) FROM unnest(v_pr.slides) s WHERE s),
      'r2_em', v_pr.r2_em, 'apresentada_em', v_pr.apresentada_em, 'valida_ate', v_pr.valida_ate,
      'd_mais', v_dn, 'alerta_d30', v_dn IS NOT NULL AND v_dn >= 30 AND o.resultado IS NULL,
      'preco_mensal', v_orc.preco_mensal, 'pacote', v_orc.pacote_escolhido,
      'followups', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', fu.id, 'dia', fu.dia, 'canal', fu.canal, 'previsto', fu.previsto,
                                                                 'feito_em', fu.feito_em, 'notas', fu.notas,
                                                                 'atrasado', fu.feito_em IS NULL AND fu.previsto < public.bmg_hoje())
                                              ORDER BY fu.dia), '[]'::jsonb)
                      FROM public.bmg_op_followups fu WHERE fu.proposta_id = v_pr.id),
      'versoes_anteriores', (SELECT count(*) FROM public.bmg_op_propostas WHERE oportunidade_id = o.id AND estado = 'substituida')) END,
    'fecho', jsonb_build_object(
      'resultado', o.resultado, 'fechada_em', o.fechada_em, 'motivo', o.fecho_motivo, 'fase', o.fecho_fase,
      'concorrente', o.fecho_concorrente, 'edificio_id', o.edificio_id,
      'edificio_nome', (SELECT e.nome FROM public.bmg_edificios e WHERE e.id = o.edificio_id),
      'arranque_em', o.arranque_em, 'avaliacao_em', o.avaliacao_em,
      'contratos', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'numero', k.numero, 'servico_codigo', k.servico_codigo,
                                                                 'servico_nome', k.servico_nome, 'empresa', public.bmg_nome_curto(k.organization_id),
                                                                 'valor_mensal_inicial', k.valor_mensal_inicial, 'estado', k.estado,
                                                                 'inicio', k.inicio, 'renovacao', k.renovacao)
                                              ORDER BY k.servico_codigo), '[]'::jsonb)
                      FROM public.bmg_contratos k WHERE k.oportunidade_id = o.id)),
    'reativacoes', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'meses', r.meses, 'data', r.data, 'feita_em', r.feita_em,
                                                                 'resultado', r.resultado) ORDER BY r.meses), '[]'::jsonb)
                      FROM public.bmg_op_reativacoes r WHERE r.oportunidade_id = o.id),
    'bloqueios_avancar', CASE WHEN o.resultado IS NULL AND v_idx < 10 THEN public.bmg_op_bloqueios(o.id, v_idx + 1) ELSE '[]'::jsonb END,
    'proxima_etapa', CASE WHEN o.resultado IS NULL AND v_idx < 10 THEN (public.bmg_op_etapas())[v_idx + 2] END,
    'historico', (SELECT coalesce(jsonb_agg(jsonb_build_object('tipo', h.tipo, 'texto', h.texto, 'etapa_de', h.etapa_de,
                                                               'etapa_para', h.etapa_para, 'em', h.em, 'por_nome', h.por_nome)
                                            ORDER BY h.em DESC), '[]'::jsonb)
                    FROM (SELECT * FROM public.bmg_op_historico WHERE oportunidade_id = o.id ORDER BY em DESC LIMIT 100) h),
    'permissoes', jsonb_build_object(
      'pode_editar', public.bmg_pode('bmg.comercial.editar', o.organization_id),
      'pode_autorizar', public.bmg_pode('bmg.comercial.autorizar_margem', o.organization_id),
      've_custos', v_ve,
      'orcamento_bloqueado', o.resultado IS NOT NULL OR coalesce(v_pr.estado = 'apresentada', false)));
END;
$function$;

CREATE OR REPLACE FUNCTION public.bmg_op_proposta_conteudo(p_proposta uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  pr public.bmg_op_propostas%ROWTYPE;
  o public.bmg_oportunidades%ROWTYPE;
  orc public.bmg_op_orcamentos%ROWTYPE;
  tx public.bmg_op_proposta_textos%ROWTYPE;
  c jsonb;
  v_versao uuid;
  v_notas text;
  v_pacotes jsonb;
  v_prev jsonb;
  v_resp text;
  v_morada text;
BEGIN
  SELECT * INTO pr FROM public.bmg_op_propostas WHERE id = p_proposta;
  IF NOT FOUND OR pr.orcamento_id IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO o FROM public.bmg_oportunidades WHERE id = pr.oportunidade_id;
  SELECT * INTO orc FROM public.bmg_op_orcamentos WHERE id = pr.orcamento_id;
  SELECT * INTO tx FROM public.bmg_op_proposta_textos WHERE oportunidade_id = o.id;
  c := orc.calculo;
  v_versao := public.bmg_quest_versao_lead(o.id);

  -- as notas só até onde o gerador as usa (1.ª frase = citação + até 5 linhas de «o que ouvimos»); o resto fica interno
  SELECT nullif(string_agg(x, E'\n' ORDER BY ord), '') INTO v_notas FROM (
    SELECT btrim(regexp_replace(t.x, '^\s*(?:[-–—*·]|\d+[.)])\s*', '')) AS x, row_number() OVER (ORDER BY t.ord) AS ord
      FROM regexp_split_to_table(coalesce(o.notas, ''), '\r?\n|;|•') WITH ORDINALITY AS t(x, ord)
     WHERE btrim(regexp_replace(t.x, '^\s*(?:[-–—*·]|\d+[.)])\s*', '')) <> '') s
   WHERE ord <= 6;

  v_pacotes := (SELECT coalesce(jsonb_agg(jsonb_build_object(
      'nivel', x ->> 'nivel', 'nome', coalesce(x ->> 'nome', x ->> 'nivel'), 'descricao', x -> 'descricao', 'servicos', x -> 'servicos',
      'preco_mensal', (x ->> 'preco_mensal')::numeric, 'preco_anual', (x ->> 'preco_anual')::numeric,
      'desconto_pct', coalesce((x ->> 'desconto_pct')::numeric, 0),
      'recomendado', x ->> 'nivel' = orc.pacote_escolhido,
      'pode_aceitar', coalesce((x ->> 'verde')::boolean, false) AND (x ->> 'preco_mensal')::numeric > 0) ORDER BY ord), '[]'::jsonb)
    FROM jsonb_array_elements(c -> 'pacotes') WITH ORDINALITY AS t(x, ord)
   WHERE coalesce((x ->> 'preco_mensal')::numeric, 0) > 0);
  v_prev := (SELECT coalesce(jsonb_agg(jsonb_build_object('servico_codigo', x ->> 'servico_codigo', 'servico_nome', x ->> 'servico_nome',
      'empresa', x ->> 'empresa', 'sla_urgente_h', (x ->> 'sla_urgente_h')::integer, 'sla_normal_h', (x ->> 'sla_normal_h')::integer) ORDER BY ord), '[]'::jsonb)
    FROM jsonb_array_elements(coalesce(c -> 'contratos_previstos', '[]'::jsonb)) WITH ORDINALITY AS t(x, ord));
  v_resp := (SELECT coalesce(nullif(btrim(p.nome_completo), ''), p.primeiro_nome) FROM public.pessoas p WHERE p.id = o.responsavel_pessoa_id);
  v_morada := nullif(concat_ws(' · ', nullif(btrim(o.localizacao), ''), nullif(btrim(o.zona), '')), '');

  RETURN jsonb_build_object(
    'formato', 1, 'marca', 'BMG-Services', 'congelado_em', now(),
    'resumo', jsonb_build_object(
      'numero', o.numero, 'nome', o.nome, 'morada', v_morada, 'contacto_nome', o.contacto_nome, 'contacto_funcao', o.contacto_funcao,
      'servicos', to_jsonb(ARRAY['S1'] || o.servicos), 'recomendado', orc.pacote_escolhido,
      'preco_recomendado', orc.preco_mensal, 'pacotes', v_pacotes,
      'proposta_versao', pr.versao, 'r2_em', pr.r2_em, 'apresentada_em', pr.apresentada_em, 'valida_ate', pr.valida_ate,
      'responsavel_nome', v_resp),
    'aceitaveis', (SELECT coalesce(jsonb_agg(x ->> 'nivel'), '[]'::jsonb) FROM jsonb_array_elements(v_pacotes) x WHERE (x ->> 'pode_aceitar')::boolean),
    'condicoes', jsonb_build_object('validade_dias', 30, 'inicio_dias_apos_adjudicacao', 15, 'duracao_meses', 12,
      'renovacao_automatica', true, 'aviso_denuncia_dias', 60, 'atualizacao_indice', 'ipc_ine', 'atualizacao_pct_prevista', 2.5,
      'valores', 'mensais, sem IVA'),
    'textos', coalesce(tx.textos, '{}'::jsonb),
    'gerados', tx.gerados,
    'detalhe', jsonb_build_object(
      'lead', jsonb_build_object('id', o.id, 'numero', o.numero, 'nome', o.nome, 'contacto_nome', o.contacto_nome,
        'contacto_funcao', o.contacto_funcao, 'decisor_cargo', o.decisor_cargo, 'modelo', o.modelo, 'localizacao', o.localizacao,
        'zona', o.zona, 'pisos', o.pisos, 'caves', o.caves, 'fracoes_por_piso', o.fracoes_por_piso, 'estilo', o.estilo,
        'nivel', o.nivel, 'servicos', to_jsonb(o.servicos), 'notas', v_notas, 'responsavel_nome', v_resp, 'resultado', NULL),
      'qualificacao', jsonb_build_object('sql', (SELECT coalesce(jsonb_agg(jsonb_build_object('chave', q.chave, 'resposta', 'sim') ORDER BY s.ordem, q.ordem), '[]'::jsonb)
          FROM public.bmg_quest_perguntas q JOIN public.bmg_quest_seccoes s ON s.id = q.seccao_id
          JOIN public.bmg_op_respostas r ON r.oportunidade_id = o.id AND r.pergunta_id = q.id AND r.linha_chave = '' AND r.linha_id IS NULL
         WHERE q.versao_id = v_versao AND s.questionario = 'sql' AND q.tipo = 'sim_nao' AND r.valor = 'true'::jsonb)),
      'levantamento', jsonb_build_object(
        'oper', jsonb_build_object('utilizadores', public.bmg_quest_var(o.id, 'oper.utilizadores'), 'dias', public.bmg_quest_var(o.id, 'oper.dias')),
        'conc', jsonb_build_object('postos', public.bmg_quest_var(o.id, 'conc.postos'), 'horas_dia', public.bmg_quest_var(o.id, 'conc.horas_dia'),
                                   'dias_semana', public.bmg_quest_var(o.id, 'conc.dias_semana'),
                                   'seguranca_noturna', public.bmg_quest_var(o.id, 'conc.seguranca_noturna')),
        'fm_reporting', public.bmg_quest_var(o.id, 'fm_reporting'),
        'zonas', (SELECT coalesce(jsonb_agg(jsonb_build_object('zona', z.valores -> 'zonas.zona', 'area_m2', z.valores -> 'zonas.area_m2',
                                                               'vezes_semana', z.valores -> 'zonas.vezes_semana') ORDER BY z.ordem), '[]'::jsonb)
                    FROM public.bmg_quest_linhas_lead(o.id, 'zonas') z),
        'fm_tarefas', (SELECT coalesce(jsonb_agg(jsonb_build_object('tarefa', t.valores -> 'fm_tarefas.tarefa',
                                                                    'vezes_ano', t.valores -> 'fm_tarefas.vezes_ano') ORDER BY t.ordem), '[]'::jsonb)
                         FROM public.bmg_quest_linhas_lead(o.id, 'fm_tarefas') t),
        'sistemas', (SELECT coalesce(jsonb_agg(jsonb_build_object('sistema', s.linha_chave, 'rotulo', s.rotulo, 'existe', 'sim',
                                                                  'unidades', s.valores -> 'sistemas.unidades',
                                                                  'executa', s.valores -> 'sistemas.executa') ORDER BY s.ordem), '[]'::jsonb)
                       FROM public.bmg_quest_linhas_lead(o.id, 'sistemas') s WHERE (s.valores ->> 'sistemas.existe')::boolean IS TRUE)),
      'diagnostico', jsonb_build_object('problemas', public.bmg_quest_var(o.id, 'diag.problemas') #>> '{}',
        'solucao', public.bmg_quest_var(o.id, 'diag.solucao') #>> '{}', 'resultado', public.bmg_quest_var(o.id, 'diag.resultado') #>> '{}'),
      'orcamento', jsonb_build_object('pacote_escolhido', orc.pacote_escolhido, 'congelado', true,
        'calculo', jsonb_build_object('disponivel', true, 'aviso_valores_exemplo', false, 'escolhido', orc.pacote_escolhido,
                                      'preco_escolhido', orc.preco_mensal, 'pacotes', v_pacotes, 'contratos_previstos', v_prev)),
      'proposta', jsonb_build_object('id', pr.id, 'versao', pr.versao, 'estado', 'apresentada', 'r2_em', pr.r2_em,
                                     'apresentada_em', pr.apresentada_em, 'valida_ate', pr.valida_ate)));
END;
$function$;

CREATE OR REPLACE FUNCTION public.bmg_quest_questionarios()
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  SELECT '[{"chave": "icp", "titulo": "Filtro ICP", "papel_gate": "icp", "separador": "qualificacao",
            "papel": "Conta para o ICP: todas «sim» → MQL; alguma «não» → Não qualificada"},
           {"chave": "sql", "titulo": "Critérios SQL na R1", "papel_gate": "sql", "separador": "qualificacao",
            "papel": "Conta para os critérios SQL: todas «sim» → SQL (avançar para SQL e agendar a visita)"},
           {"chave": "levantamento", "titulo": "Ficha de levantamento", "papel_gate": "ficha", "separador": "levantamento",
            "papel": "Obrigatória para avançar para Diagnóstico (ficha a 100 %)"},
           {"chave": "diagnostico", "titulo": "Diagnóstico", "papel_gate": "diagnostico", "separador": "diagnostico",
            "papel": "Obrigatória para avançar para Orçamento"}]'::jsonb
$function$;

CREATE OR REPLACE FUNCTION public.bmg_quest_criar_rascunho(p_org uuid, p_copiar_de uuid DEFAULT NULL::uuid, p_nota text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_origem uuid;
  v_id uuid;
  v_n integer;
  s record;
  v_s uuid;
BEGIN
  PERFORM public.bmg_quest_exigir_org(p_org, 'bmg.metodo.editar', 'preparar uma versão do questionário das leads');
  IF EXISTS (SELECT 1 FROM public.bmg_quest_versoes WHERE organization_id = p_org AND estado = 'rascunho') THEN
    RAISE EXCEPTION 'BMG101: Já há uma versão do questionário em rascunho: altere-a ou apague-a antes de criar outra.' USING ERRCODE = '23505';
  END IF;
  IF p_copiar_de IS NOT NULL THEN
    SELECT id INTO v_origem FROM public.bmg_quest_versoes WHERE id = p_copiar_de AND organization_id = p_org;
    IF v_origem IS NULL THEN RAISE EXCEPTION 'BMG004: Versão do questionário não encontrada.' USING ERRCODE = 'P0002'; END IF;
  ELSE
    v_origem := public.bmg_quest_em_vigor(p_org);
  END IF;
  IF p_nota IS NOT NULL AND length(p_nota) > 2000 THEN RAISE EXCEPTION 'BMG005: nota demasiado longa.' USING ERRCODE = '22023'; END IF;

  SELECT coalesce(max(versao), 0) + 1 INTO v_n FROM public.bmg_quest_versoes WHERE organization_id = p_org;
  INSERT INTO public.bmg_quest_versoes (organization_id, versao, estado, nota, created_by, updated_by)
  VALUES (p_org, v_n, 'rascunho', nullif(btrim(p_nota), ''), auth.uid(), auth.uid())
  RETURNING id INTO v_id;

  IF v_origem IS NULL THEN
    PERFORM public.bmg_quest_semear_v1(v_id);
    RETURN v_id;
  END IF;
  FOR s IN SELECT * FROM public.bmg_quest_seccoes WHERE versao_id = v_origem ORDER BY ordem LOOP
    INSERT INTO public.bmg_quest_seccoes (versao_id, organization_id, questionario, chave, titulo, ajuda, ordem, modo, separador,
                                          rotulo_item, visivel_se)
    VALUES (v_id, p_org, s.questionario, s.chave, s.titulo, s.ajuda, s.ordem, s.modo, s.separador, s.rotulo_item, s.visivel_se)
    RETURNING id INTO v_s;
    INSERT INTO public.bmg_quest_linhas (versao_id, organization_id, seccao_id, chave, rotulo, grupo, ordem, meta)
    SELECT v_id, p_org, v_s, l.chave, l.rotulo, l.grupo, l.ordem, l.meta FROM public.bmg_quest_linhas l WHERE l.seccao_id = s.id;
    INSERT INTO public.bmg_quest_perguntas (versao_id, organization_id, seccao_id, chave, rotulo, rotulo_item, ajuda, tipo, papel_gate,
                                            exige_positivo, unidade, minimo, maximo, decimais, opcoes, so_custos, variavel, visivel_se, ordem)
    SELECT v_id, p_org, v_s, p.chave, p.rotulo, p.rotulo_item, p.ajuda, p.tipo, p.papel_gate, p.exige_positivo, p.unidade, p.minimo,
           p.maximo, p.decimais, p.opcoes, p.so_custos, p.variavel, p.visivel_se, p.ordem
      FROM public.bmg_quest_perguntas p WHERE p.seccao_id = s.id;
  END LOOP;
  RETURN v_id;
END;
$function$;


-- 3. catálogo e comentários
UPDATE public.bmg_quest_variaveis
   SET descricao = regexp_replace(descricao, '^LEGADO \(F2e, 20270163420000\): (.*) — o diagnóstico passou a problemas \(bmg_op_problemas\); só leitura\.$', '\1')
 WHERE chave IN ('diag.problemas', 'diag.solucao', 'diag.resultado');
COMMENT ON TABLE public.bmg_op_respostas IS
  'BMG Fase 2b: respostas das leads, ligadas à pergunta e à versão do questionário. Só por RPC. so_custos copia a pergunta '
  '(a política de leitura esconde-as a quem não vê custos).';

-- 4. o rascunho do questionário volta a ter a secção do diagnóstico (copiada da versão validada), como antes
DO $rascunho$
DECLARE
  v record;
  s record;
  v_s uuid;
BEGIN
  FOR v IN SELECT r.id, r.organization_id, r.demo, (SELECT x.id FROM public.bmg_quest_versoes x WHERE x.organization_id = r.organization_id AND x.estado = 'validada') AS origem
             FROM public.bmg_quest_versoes r
            WHERE r.estado = 'rascunho' AND NOT EXISTS (SELECT 1 FROM public.bmg_quest_seccoes q WHERE q.versao_id = r.id AND q.questionario = 'diagnostico') LOOP
    FOR s IN SELECT * FROM public.bmg_quest_seccoes WHERE versao_id = v.origem AND questionario = 'diagnostico' LOOP
      INSERT INTO public.bmg_quest_seccoes (versao_id, organization_id, questionario, chave, titulo, ajuda, ordem, modo, separador, rotulo_item, visivel_se, demo)
      VALUES (v.id, v.organization_id, s.questionario, s.chave, s.titulo, s.ajuda, s.ordem, s.modo, s.separador, s.rotulo_item, s.visivel_se, v.demo)
      RETURNING id INTO v_s;
      INSERT INTO public.bmg_quest_perguntas (versao_id, organization_id, seccao_id, chave, rotulo, rotulo_item, ajuda, tipo, papel_gate,
                                              exige_positivo, unidade, minimo, maximo, decimais, opcoes, so_custos, variavel, visivel_se, ordem, demo)
      SELECT v.id, v.organization_id, v_s, p.chave, p.rotulo, p.rotulo_item, p.ajuda, p.tipo, p.papel_gate, p.exige_positivo, p.unidade, p.minimo,
             p.maximo, p.decimais, p.opcoes, p.so_custos, p.variavel, p.visivel_se, p.ordem, v.demo
        FROM public.bmg_quest_perguntas p WHERE p.seccao_id = s.id;
    END LOOP;
  END LOOP;
END;
$rascunho$;

-- 5. objetos novos
DO $drop$
DECLARE
  f text;
BEGIN
  FOR f IN SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname LIKE 'bmg\_diag\_%' AND p.proname NOT IN ('bmg_diag_bib_trg_imutavel', 'bmg_diag_trg_max_proposta',
                                                                                              'bmg_diag_trg_respostas_legado', 'bmg_diag_trg_quest_seccao') LOOP
    EXECUTE 'DROP FUNCTION ' || f;
  END LOOP;
END;
$drop$;
DROP TABLE public.bmg_op_problemas;
DROP TABLE public.bmg_diag_bib_itens;
DROP TABLE public.bmg_diag_bib_versoes;
DROP FUNCTION public.bmg_diag_bib_trg_imutavel();
DROP FUNCTION public.bmg_diag_trg_max_proposta();
DROP FUNCTION public.bmg_diag_trg_respostas_legado();
DROP FUNCTION public.bmg_diag_trg_quest_seccao();

DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('20270163400000', '20270163410000', '20270163420000');

-- 6. verificação
DO $v$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public.bmg_quest_estado(uuid, text)', 'a8e2c87406fb04c381f40de6df44f2d0', '55000f20bb31ee2cd8fccfff079d5ac2'),
      ('public.bmg_op_bloqueios(uuid, integer)', '3691908c06601ee51571ced757ee7aeb', '88778d5f0b9a3051d467aa63dd19dcbb'),
      ('public.bmg_ler_lead(uuid)', '95b85fbc55060378e9f59a5369bccada', 'fc46e43017ebb9302162d97fa3772886'),
      ('public.bmg_op_proposta_conteudo(uuid)', '2730d6bd6f7948305df7e7e52bdaf491', '52e7c24c7a0999cd5f703ce9fa0e3621'),
      ('public.bmg_quest_questionarios()', '61e71e65520c9841d29cd7f8919c8d59', '4d21943172892d672629bb3999d8bc8c'),
      ('public.bmg_quest_criar_rascunho(uuid, uuid, text)', 'a2ef02cfc3a4060596cd9e9a10224b74', '1bfd27e9936781d4f04fe6ea161b18a1')) AS t(f, m_f2e, m_antes) LOOP
    IF md5(pg_get_functiondef(to_regprocedure(r.f))) <> r.m_antes THEN
      RAISE EXCEPTION 'V1: % não ficou igual à versão de antes da F2e.', r.f;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname LIKE 'bmg\_diag\_%')
     OR to_regclass('public.bmg_op_problemas') IS NOT NULL THEN
    RAISE EXCEPTION 'V2: ficaram objetos da F2e.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_quest_variaveis WHERE descricao LIKE 'LEGADO%') THEN RAISE EXCEPTION 'V3: catálogo.'; END IF;
END;
$v$;

COMMIT;
