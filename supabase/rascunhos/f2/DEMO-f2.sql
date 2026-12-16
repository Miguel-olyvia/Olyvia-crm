-- ==============================================================================
-- DEMO-f2.sql — dados de DEMONSTRAÇÃO da Fase 2 BMG (Método BMG e leads de edifícios)
-- ==============================================================================
-- Base: só RH (uetjghdkwbywbftedtth), via vault/auditoria-permissoes/rhq.ps1. NUNCA a principal.
-- Depende de 20270163000000 e 20270163010000 (e das Fases 0, 1 e 3).
-- Tudo é escrito pelas PRÓPRIAS RPC (testa-as), como o administrador de sistema mais antigo com associação ativa na BMGest
-- (o mesmo autor de DADOS-demo-fase1.sql e DEMO-f3.sql), personificado com request.jwt.claims + SET LOCAL ROLE authenticated.
-- Nenhuma associação, papel ou permissão é criada. Só a coluna demo = true é marcada à parte (sem RPC, de propósito).
-- Nomes e notas com «[DEMO]». Os valores do Método são CLARAMENTE DE TESTE (os do protótipo, que eram «de exemplo»).
-- Remoção: APAGAR-demo-f2.sql.
-- F2b (perguntas configuráveis, 20270163100000–120000): as mesmas RPC passam a gravar no questionário da versão 1 validada
-- (bmg_op_respostas); o rascunho [DEMO] do questionário (versão 2) cria-se depois com f2b/DEMO-f2b.sql.
--
-- O que cria (datas relativas a «hoje»):
--  Método BMG  v1 «[DEMO]» validada (21 valores de teste, composição automática) · v2 «[DEMO]» em rascunho (margem-alvo 36 %,
--              Best «escolhida»)
--  14 leads    Entrada · Não qualificada · MQL · R1 · SQL · Visita (agendada) · Diagnóstico · Orçamento (ficha completa, G/B/B
--              calculado, Good autorizado pela Direção) · Proposta (R2 agendada) · Follow-up (apresentada há 12 dias) ·
--              Fecho sem estado ao dia 30 (apresentada há 33 dias) · Ganha (edifício + contratos pelo gancho da F3) · Perdida ·
--              Reativável (com a reativação dos 3 meses feita)
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $demo$
DECLARE
  v_bmgest uuid;
  v_actor uuid;
  v_hoje date := (now() AT TIME ZONE 'Europe/Lisbon')::date;
  v1 uuid; v2 uuid;
  j jsonb;
  k jsonb := '{}'::jsonb;              -- chave → id da lead
  v_id uuid;
  v_alvo text;
  v_n integer;
  r record;
  icp_ok constant jsonb := '{"nicho": "sim", "dimensao": "sim", "necessidade": "sim", "localizacao": "sim", "contacto": "sim"}';
  sql_ok constant jsonb := '{"decisao": "sim", "urgencia": "sim", "decisor": "sim", "abertura": "sim", "proximo": "sim"}';
  f_esc jsonb; f_res jsonb; f_log jsonb;   -- fichas de levantamento (fichaExemplo do protótipo)
  d1 jsonb; d2 jsonb;                       -- diagnósticos
  marg constant jsonb := '{"margens": {"Good": 42, "Better": 43, "Best": 43}}';
  v_tipo text;
  v_fu record;
BEGIN
  -- ---------------------------------------------------------------- guardas
  IF to_regclass('public.bmg_oportunidades') IS NULL OR to_regclass('public.bmg_metodo_versoes') IS NULL THEN
    RAISE EXCEPTION 'D1: faltam as migrações da Fase 2 (20270163000000/010000).';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_oportunidades WHERE demo OR nome LIKE '[DEMO]%')
     OR EXISTS (SELECT 1 FROM public.bmg_metodo_versoes WHERE demo) THEN
    RAISE EXCEPTION 'D2: já há dados de demonstração da F2 (correr APAGAR-demo-f2.sql antes de repetir).';
  END IF;
  SELECT o.id INTO STRICT v_bmgest FROM public.anew_organizations o JOIN public.org_perfil p ON p.organization_id = o.id
   WHERE o.name ILIKE 'BMGest,%' AND o.deleted_at IS NULL AND p.tipo_negocio = 'gestao_fm';
  IF EXISTS (SELECT 1 FROM public.bmg_metodo_versoes WHERE organization_id = v_bmgest) THEN
    RAISE EXCEPTION 'D2: a BMGest já tem versões do Método BMG que não são de demonstração: não as misturo.';
  END IF;
  SELECT u.auth_user_id INTO STRICT v_actor FROM public.anew_users u JOIN public.anew_memberships m ON m.user_id = u.id
    JOIN public.anew_roles ro ON ro.id = m.role_id
   WHERE m.organization_id = v_bmgest AND m.status = 'active' AND ro.code = 'system_admin' AND u.deleted_at IS NULL
   ORDER BY u.created_at, u.id LIMIT 1;
  IF NOT public.is_system_admin_user(v_actor) THEN RAISE EXCEPTION 'D3: o autor escolhido não é administrador de sistema.'; END IF;

  -- ---------------------------------------------------------------- fichas de levantamento (fichaExemplo)
  SELECT jsonb_agg(jsonb_build_object(
           'sistema', d.chave,
           'existe', CASE WHEN d.chave IN ('pt', 'gas', 'caldeiras', 'esgoto') THEN 'nao' ELSE 'sim' END,
           'unidades', CASE d.chave WHEN 'extintores' THEN 40 WHEN 'elevadores' THEN 4 ELSE 1 + ((d.i - 1) % 3) END,
           'executa', CASE WHEN d.chave IN ('ria', 'sadi', 'chillers', 'legionela') THEN 'subcontrato' ELSE 'bm24' END,
           'visitas_ano', CASE WHEN d.chave = 'elevadores' THEN 12 ELSE 4 END, 'horas_visita', 2, 'euro_visita', 180) ORDER BY d.i)
    INTO j
    FROM (SELECT x.*, row_number() OVER (ORDER BY x.area_ordem, x.ordem) AS i FROM public.bmg_lev_sistema_def x) d;
  f_esc := jsonb_build_object(
    'zonas', '[{"zona": "Open space", "area_m2": 2400, "cenario": 2, "vezes_semana": 5},
               {"zona": "Salas de reunião", "area_m2": 420, "cenario": 2, "vezes_semana": 5},
               {"zona": "Receção e átrio", "area_m2": 260, "cenario": 1, "vezes_semana": 5},
               {"zona": "WC e copas", "area_m2": 190, "cenario": 1, "vezes_semana": 5}]'::jsonb,
    'oper', '{"utilizadores": 320, "dias": 5, "wc": 18, "cestos": 140, "contentores": 12, "garagem_m2": 1600, "alcatifa_m2": 900, "distancia_km": 6}'::jsonb,
    'fm_tarefas', '[{"tarefa": "Vistorias ao edifício", "vezes_ano": 24, "horas": 3}, {"tarefa": "Reuniões com o cliente", "vezes_ano": 12, "horas": 2},
                    {"tarefa": "Relatórios mensais", "vezes_ano": 12, "horas": 4}, {"tarefa": "Gestão de fornecedores", "vezes_ano": 12, "horas": 3},
                    {"tarefa": "Auditorias de serviço", "vezes_ano": 4, "horas": 6}]'::jsonb,
    'fm_reporting', '[DEMO] Relatório mensal com KPIs; reunião trimestral com a direção',
    'sistemas', j,
    'conc', '{"postos": 2, "horas_dia": 12, "dias_semana": 5, "seguranca_noturna": true}'::jsonb,
    'trans', '{"nivel": "Premium", "janelas": "[DEMO] Limpeza das 06:30 às 09:00 e depois das 19:00", "fronteira": "[DEMO] Fachada, cobertura e estrutura são do senhorio; interiores e sistemas são do cliente"}'::jsonb,
    'fotos', '[{"caminho": null, "legenda": "[DEMO] Átrio de entrada (fotografia por carregar)"}]'::jsonb);
  f_res := f_esc || jsonb_build_object(
    'zonas', '[{"zona": "Quartos (180)", "area_m2": 3600, "cenario": 2, "vezes_semana": 1},
               {"zona": "Zonas comuns e cozinhas", "area_m2": 850, "cenario": 2, "vezes_semana": 7},
               {"zona": "Receção e corredores", "area_m2": 1200, "cenario": 1, "vezes_semana": 5}]'::jsonb,
    'oper', '{"utilizadores": 190, "dias": 5, "wc": 18, "cestos": 140, "contentores": 12, "garagem_m2": 1600, "alcatifa_m2": 0, "distancia_km": 6}'::jsonb,
    'conc', '{"postos": 1, "horas_dia": 24, "dias_semana": 7, "seguranca_noturna": false}'::jsonb,
    'trans', '{"nivel": "Standard", "janelas": "[DEMO] Limpeza das 09:00 às 17:00; manutenção em dias úteis", "fronteira": "[DEMO] Fachada, cobertura e estrutura são do senhorio; interiores e sistemas são do cliente"}'::jsonb);
  f_log := f_esc || jsonb_build_object(
    'zonas', '[{"zona": "Escritórios", "area_m2": 900, "cenario": 2, "vezes_semana": 5},
               {"zona": "Balneários e WC", "area_m2": 180, "cenario": 1, "vezes_semana": 5},
               {"zona": "Cais e armazém (pó)", "area_m2": 4200, "cenario": 1, "vezes_semana": 2}]'::jsonb);
  d1 := '{"diag_problemas": "[DEMO] Três prestadores sem coordenação; reclamações dos residentes sobre a limpeza dos quartos; avarias repetidas no AVAC sem histórico.",
          "diag_solucao": "[DEMO] FM com interlocutor único, plano de limpeza por zona e frequência, manutenção preventiva com relatório mensal.",
          "diag_resultado": "[DEMO] Uma só fatura e um só contacto; reclamações abaixo de 2 por mês; disponibilidade do AVAC acima de 98 %."}';
  d2 := '{"diag_problemas": "[DEMO] Átrio com imagem pouco cuidada; resposta lenta a avarias; contratos de prestadores a renovar sem análise.",
          "diag_solucao": "[DEMO] Gestor FM dedicado, alçadas escritas, backlog priorizado e calendário de prazos legais e contratos.",
          "diag_resultado": "[DEMO] Nada caduca nem renova sem decisão; SLA cumprido acima de 95 %; satisfação acima de 8,0."}';

  -- ---------------------------------------------------------------- personificar
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_actor, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- ---------------------------------------------------------------- 1. Método BMG
  v1 := public.bmg_criar_versao_metodo(v_bmgest, NULL, '[DEMO] Valores de TESTE (os do protótipo). Não são os oficiais.');
  PERFORM public.bmg_guardar_parametros(v1, '{"racio1": 250, "racio2": 165, "racio3": 60, "eurHoraLimpeza": 11.5, "supervisao": 15,
    "taxaTecnico": 26, "taxaGestor": 34, "taxaConcierge": 11.2, "upPremium": 10, "upLuxury": 20, "margemAlvo": 35, "piso": 28,
    "margemSub": 20, "segNoturnaMes": 2900, "semanasMes": 4.33, "coberturaFolgas": 25, "desc2": 2, "desc3": 3,
    "piqueteUtil": 30, "piqueteFora": 60, "deslocacao": 35}'::jsonb);
  PERFORM public.bmg_validar_metodo(v1, '[DEMO] Validação de teste.');
  v2 := public.bmg_criar_versao_metodo(v_bmgest, NULL, '[DEMO] Rascunho de teste: margem-alvo a 36 % e Best escolhido.');
  PERFORM public.bmg_guardar_parametros(v2, '{"margemAlvo": 36}'::jsonb);
  PERFORM public.bmg_guardar_pacotes_def(v2, '[{"nivel": "Best", "nome": "Best", "modo": "escolhida", "servicos": ["S2", "S3", "S4"],
    "descricao": "[DEMO] Facility Management e todos os serviços pedidos (escolhida)."}]'::jsonb);

  -- ---------------------------------------------------------------- 2. leads (criação)
  FOR r IN SELECT * FROM (VALUES
    ('entrada',  '[DEMO] Clínica Saldanha 12',          'Rita Moura',       'Diretora administrativa', 'Site',            'inbound',  'COO',              'Corporate',                     'Av. Duque de Ávila 12, Lisboa',          'Saldanha',          38.7340, -9.1450, ARRAY['S3']),
    ('naoqual',  '[DEMO] Armazém Sacavém',              'Pedro Lima',       'Proprietário',            'Prospeção ativa', 'outbound', 'CEO',              'Logística',                     'Rua do Porto 3, Sacavém',               'Sacavém',           38.7930, -9.1060, ARRAY['S3']),
    ('mql',      '[DEMO] Hotel Baixa 21',               'Joana Reis',       'Diretora de operações',   'LinkedIn',        'outbound', 'COO',              'Hotelaria',                     'Rua Augusta 21, Lisboa',                'Baixa',             38.7110, -9.1370, ARRAY['S3', 'S4']),
    ('r1',       '[DEMO] Seguradora Avenidas',          'Nuno Faria',       'Facility Manager',        'Recomendação',    'inbound',  'Facility Manager', 'Seguradoras',                   'Av. da República 40, Lisboa',           'Avenidas Novas',    38.7400, -9.1460, ARRAY['S3', 'S2']),
    ('sql',      '[DEMO] Banco Marquês',                'Sofia Ramos',      'Procurement',             'Parceiro',        'inbound',  'Procurement',      'Banca',                         'Praça Marquês de Pombal 9, Lisboa',     'Marquês',           38.7250, -9.1500, ARRAY['S3', 'S2']),
    ('visita',   '[DEMO] Parque Empresarial Oeiras',    'Carlos Duarte',    'COO',                     'Evento',          'inbound',  'COO',              'Parques empresariais',          'Av. das Tecnologias 5, Oeiras',         'Oeiras',            38.7220, -9.3000, ARRAY['S3', 'S2', 'S4']),
    ('diag',     '[DEMO] Embaixada Lapa',               'Marta Silva',      'Chefe de gabinete',       'Recomendação',    'inbound',  'Board',            'Embaixadas',                    'Rua do Prior 7, Lisboa',                'Lapa',              38.7090, -9.1620, ARRAY['S3', 'S4']),
    ('orc',      '[DEMO] Residência de Estudantes Arroios', 'Sara Quintela', 'Diretora de operações',   'Evento',          'inbound',  'COO',              'Residências estudantes/sénior', 'Rua Pascoal de Melo 84, Lisboa',        'Arroios',           38.7338, -9.1350, ARRAY['S3', 'S2', 'S4']),
    ('proposta', '[DEMO] Escritórios Entrecampos',      'Tiago Neves',      'Facility Manager',        'LinkedIn',        'outbound', 'Facility Manager', 'Corporate',                     'Av. 5 de Outubro 200, Lisboa',          'Entrecampos',       38.7480, -9.1480, ARRAY['S3', 'S2']),
    ('followup', '[DEMO] Torre Picoas Corporate',       'Gonçalo Vidal',    'Facility Manager',        'LinkedIn',        'outbound', 'Facility Manager', 'Corporate',                     'Av. Fontes Pereira de Melo 38, Lisboa', 'Picoas',            38.7310, -9.1470, ARRAY['S3', 'S2']),
    ('d30',      '[DEMO] Centro de Congressos Tejo',    'Inês Pimentel',    'CEO',                     'Evento',          'inbound',  'CEO',              'Congressos e feiras',           'Rua do Bojador 5, Lisboa',              'Parque das Nações', 38.7660, -9.0930, ARRAY['S3', 'S4']),
    ('ganha',    '[DEMO] Residência Sénior Restelo',    'Miguel Sampaio',   'CEO',                     'Recomendação',    'inbound',  'CEO',              'Residências estudantes/sénior', 'Av. da Torre de Belém 22, Lisboa',      'Restelo',           38.7020, -9.2100, ARRAY['S3', 'S2', 'S4']),
    ('perdida',  '[DEMO] Marvila Living',               'Paula Areias',     'Board',                   'Prospeção ativa', 'outbound', 'Board',            'Promotores imobiliários',       'Rua do Açúcar 90, Lisboa',              'Marvila',           38.7440, -9.1020, ARRAY['S3']),
    ('reativ',   '[DEMO] Stand Automóvel Prior Velho',  'Bruno Leal',       'COO',                     'Site',            'inbound',  'COO',              'Stands automóveis',             'Rua da Indústria 4, Prior Velho',       'Prior Velho',       38.7880, -9.1200, ARRAY['S3', 'S2'])
  ) AS x(chave, nome, contacto, funcao, origem, direcao, decisor, nicho, local, zona, lat, lng, servicos) LOOP
    v_id := public.bmg_guardar_lead(jsonb_build_object(
      'organization_id', v_bmgest, 'nome', r.nome, 'contacto_nome', r.contacto, 'contacto_funcao', r.funcao,
      'telefone', '555 400 ' || lpad((100 + (SELECT count(*) FROM jsonb_object_keys(k)))::text, 3, '0'), 'email', 'demo.' || r.chave || '@exemplo.pt',
      'origem', r.origem, 'direcao', r.direcao, 'decisor_cargo', r.decisor, 'nicho', r.nicho, 'localizacao', r.local,
      'zona', r.zona, 'lat', r.lat, 'lng', r.lng, 'servicos', to_jsonb(r.servicos),
      'modelo', CASE WHEN r.nicho LIKE 'Residências%' THEN 'residencial' ELSE 'corporate' END,
      'pisos', CASE r.chave WHEN 'followup' THEN 16 WHEN 'orc' THEN 7 ELSE 4 END,
      'caves', CASE r.chave WHEN 'followup' THEN 3 ELSE 1 END,
      'estilo', CASE r.chave WHEN 'followup' THEN 'vidro' WHEN 'ganha' THEN 'pombalino' WHEN 'mql' THEN 'azulejo' ELSE 'moderno' END,
      'proxima_acao', v_hoje + 2,
      'notas', '[DEMO] Lead de teste da fase 2.'));
    k := k || jsonb_build_object(r.chave, v_id);
  END LOOP;

  -- marcar como demonstração (fora das RPC, de propósito: a coluna demo não se escreve pelo ecrã)
  EXECUTE 'RESET ROLE';
  UPDATE public.bmg_oportunidades SET demo = true WHERE id IN (SELECT (value #>> '{}')::uuid FROM jsonb_each(k));
  UPDATE public.bmg_metodo_versoes SET demo = true WHERE id IN (v1, v2);
  UPDATE public.bmg_metodo_parametros SET demo = true WHERE versao_id IN (v1, v2);
  UPDATE public.bmg_pacote_def SET demo = true WHERE versao_id IN (v1, v2);
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- ---------------------------------------------------------------- 3. qualificação
  -- Não qualificada: ICP com um «não»
  PERFORM public.bmg_responder_checklist((k ->> 'naoqual')::uuid, 'icp',
    '{"nicho": "sim", "dimensao": "nao", "necessidade": "sim", "localizacao": "sim", "contacto": "sim"}'::jsonb);
  PERFORM public.bmg_nao_qualificar((k ->> 'naoqual')::uuid, '[DEMO] Dimensão demasiado pequena para o modelo de FM. Respondido por email.');
  -- ICP para todas as que passam de Entrada; SQL para as que passam de R1
  FOR r IN SELECT key, (value #>> '{}')::uuid AS id FROM jsonb_each(k) WHERE key NOT IN ('entrada', 'naoqual') LOOP
    PERFORM public.bmg_responder_checklist(r.id, 'icp', icp_ok);
    IF r.key NOT IN ('mql', 'r1') THEN PERFORM public.bmg_responder_checklist(r.id, 'sql', sql_ok); END IF;
    PERFORM public.bmg_guardar_lead(jsonb_build_object('id', r.id, 'r1_em', CASE WHEN r.key = 'r1' THEN v_hoje + 3 ELSE v_hoje - 40 END,
      'motivo_classificacao', '[DEMO] Cumpre o ICP.'));
  END LOOP;
  -- visitas: agendada (futura) na «visita»; feitas nas restantes a partir daí
  PERFORM public.bmg_guardar_lead(jsonb_build_object('id', k ->> 'visita', 'visita_em', v_hoje + 5));
  FOR r IN SELECT key, (value #>> '{}')::uuid AS id FROM jsonb_each(k)
            WHERE key IN ('diag', 'orc', 'proposta', 'followup', 'd30', 'ganha', 'perdida', 'reativ') LOOP
    PERFORM public.bmg_guardar_lead(jsonb_build_object('id', r.id, 'visita_em', v_hoje - 30));
    PERFORM public.bmg_guardar_levantamento(r.id, CASE WHEN r.key IN ('orc', 'ganha') THEN f_res
                                                       WHEN r.key = 'reativ' THEN f_log ELSE f_esc END);
    IF r.key <> 'diag' THEN
      PERFORM public.bmg_guardar_lead(jsonb_build_object('id', r.id) || CASE WHEN r.key IN ('orc', 'ganha') THEN d1 ELSE d2 END);
      PERFORM public.bmg_guardar_orcamento_lead(r.id, marg);
    END IF;
  END LOOP;

  -- ---------------------------------------------------------------- 4. avançar passo a passo até à etapa de cada lead
  FOR r IN SELECT key, (value #>> '{}')::uuid AS id,
                  CASE key WHEN 'mql' THEN 'mql' WHEN 'r1' THEN 'r1' WHEN 'sql' THEN 'sql' WHEN 'visita' THEN 'visita_levantamento'
                           WHEN 'diag' THEN 'diagnostico' WHEN 'orc' THEN 'orcamento' WHEN 'perdida' THEN 'proposta'
                           WHEN 'reativ' THEN 'orcamento' ELSE 'proposta' END AS alvo
             FROM jsonb_each(k) WHERE key NOT IN ('entrada', 'naoqual') LOOP
    v_n := 0;
    LOOP
      EXIT WHEN (SELECT etapa FROM public.bmg_oportunidades WHERE id = r.id) = r.alvo;
      j := public.bmg_avancar_lead(r.id);
      IF NOT (j ->> 'ok')::boolean THEN RAISE EXCEPTION 'D4: % não avança para %: %', r.key, j ->> 'alvo', j -> 'bloqueios'; END IF;
      v_n := v_n + 1;
      IF v_n > 11 THEN RAISE EXCEPTION 'D4: ciclo em %', r.key; END IF;
    END LOOP;
  END LOOP;

  -- orçamento: Good da Arroios abaixo do alvo e autorizado pela Direção; Arroios escolhe o Best
  PERFORM public.bmg_guardar_orcamento_lead((k ->> 'orc')::uuid, '{"margens": {"Good": 33}, "pacote_escolhido": "Best"}'::jsonb);
  PERFORM public.bmg_autorizar_margem((k ->> 'orc')::uuid, 'Good', true);
  -- a ganha leva o Best (FM + Limpeza + Manutenção + Concierge): um contrato por cada um dos 4 serviços
  PERFORM public.bmg_guardar_orcamento_lead((k ->> 'ganha')::uuid, '{"pacote_escolhido": "Best"}'::jsonb);

  -- ---------------------------------------------------------------- 5. proposta, R2, apresentação, follow-up
  -- Proposta: R2 agendada, 9 de 13 diapositivos prontos
  PERFORM public.bmg_guardar_proposta((k ->> 'proposta')::uuid, jsonb_build_object('r2_em', v_hoje + 4,
    'slides', '[true, true, true, true, true, true, true, true, true, false, false, false, false]'::jsonb));
  -- Follow-up (apresentada há 12 dias), Fecho sem estado (há 33 dias), Ganha (há 20 dias), Perdida (há 25 dias)
  FOR r IN SELECT * FROM (VALUES ('followup', 12), ('d30', 33), ('ganha', 20), ('perdida', 25)) AS x(chave, dias) LOOP
    v_id := (k ->> r.chave)::uuid;
    PERFORM public.bmg_guardar_proposta(v_id, jsonb_build_object('r2_em', v_hoje - r.dias,
      'slides', '[true, true, true, true, true, true, true, true, true, true, true, true, true]'::jsonb));
    PERFORM public.bmg_apresentar_proposta(v_id, v_hoje - r.dias);   -- passa de «Proposta» a «R2»
    FOR v_fu IN SELECT fu.id, fu.dia FROM public.bmg_op_followups fu JOIN public.bmg_op_propostas p ON p.id = fu.proposta_id
                 WHERE p.oportunidade_id = v_id AND p.estado = 'apresentada' AND fu.previsto <= v_hoje ORDER BY fu.dia LOOP
      PERFORM public.bmg_marcar_followup(v_fu.id, true, '[DEMO] Feito.');
    END LOOP;
    v_alvo := CASE r.chave WHEN 'followup' THEN 'followup_r3' WHEN 'perdida' THEN 'followup_r3' ELSE 'fecho' END;
    LOOP
      EXIT WHEN (SELECT etapa FROM public.bmg_oportunidades WHERE id = v_id) = v_alvo;
      j := public.bmg_avancar_lead(v_id);
      IF NOT (j ->> 'ok')::boolean THEN RAISE EXCEPTION 'D5: % não avança: %', r.chave, j -> 'bloqueios'; END IF;
    END LOOP;
  END LOOP;

  -- ---------------------------------------------------------------- 6. fecho
  j := public.bmg_fechar_lead((k ->> 'ganha')::uuid, 'ganha', '{"motivo": "[DEMO] Interlocutor único e plano de arranque em 90 dias."}'::jsonb);
  IF NOT (j ->> 'ok')::boolean THEN RAISE EXCEPTION 'D6: a ganha não fechou: %', j -> 'bloqueios'; END IF;
  RAISE NOTICE 'ganha: edifício %, % contratos, % equipamentos', j ->> 'edificio_id', jsonb_array_length(j -> 'contratos'), j ->> 'equipamentos';
  PERFORM public.bmg_fechar_lead((k ->> 'perdida')::uuid, 'perdida', jsonb_build_object('data', v_hoje - 5,
    'motivo', '[DEMO] Escolheram prestador com equipa já presente na obra', 'fase', 'proposta', 'concorrente', '[DEMO] Concorrente A'));
  PERFORM public.bmg_fechar_lead((k ->> 'reativ')::uuid, 'reativavel', jsonb_build_object('data', v_hoje - 100,
    'motivo', '[DEMO] Orçamento congelado até ao próximo exercício'));
  PERFORM public.bmg_marcar_reativacao((SELECT id FROM public.bmg_op_reativacoes WHERE oportunidade_id = (k ->> 'reativ')::uuid AND meses = 3),
    true, '[DEMO] Contactado: orçamento continua congelado; voltar aos 6 meses.');

  -- ---------------------------------------------------------------- 7. marcar demo nas linhas filhas (criadas antes de a lead ser demo)
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '', true);
  UPDATE public.bmg_op_historico SET demo = true WHERE oportunidade_id IN (SELECT id FROM public.bmg_oportunidades WHERE demo) AND NOT demo;
  UPDATE public.bmg_op_checklist SET demo = true WHERE oportunidade_id IN (SELECT id FROM public.bmg_oportunidades WHERE demo) AND NOT demo;
  -- F2b (perguntas configuráveis): versão presa, linhas e respostas de cada lead (nascem já demo; isto é só a garantia)
  IF to_regclass('public.bmg_op_respostas') IS NOT NULL THEN
    EXECUTE 'UPDATE public.bmg_op_questionario SET demo = true WHERE oportunidade_id IN (SELECT id FROM public.bmg_oportunidades WHERE demo) AND NOT demo';
    EXECUTE 'UPDATE public.bmg_op_linhas SET demo = true WHERE oportunidade_id IN (SELECT id FROM public.bmg_oportunidades WHERE demo) AND NOT demo';
    EXECUTE 'UPDATE public.bmg_op_respostas SET demo = true WHERE oportunidade_id IN (SELECT id FROM public.bmg_oportunidades WHERE demo) AND NOT demo';
  END IF;

  -- ---------------------------------------------------------------- verificação
  SELECT count(*) INTO v_n FROM public.bmg_oportunidades WHERE demo;
  IF v_n <> 14 THEN RAISE EXCEPTION 'V1: % leads demo (esperado 14).', v_n; END IF;
  IF (SELECT count(DISTINCT coalesce(resultado, etapa)) FROM public.bmg_oportunidades WHERE demo) < 13 THEN
    RAISE EXCEPTION 'V2: as leads não ficaram espalhadas pelas colunas.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.bmg_contratos c JOIN public.bmg_oportunidades o ON o.id = c.oportunidade_id
                  WHERE o.demo AND c.origem = 'lead_ganha' AND c.demo) THEN
    RAISE EXCEPTION 'V3: a ganha não criou contratos pelo gancho.';
  END IF;
  RAISE NOTICE 'demo F2 criada: % leads; Método v1 validada, v2 rascunho', v_n;
END;
$demo$;

COMMIT;
