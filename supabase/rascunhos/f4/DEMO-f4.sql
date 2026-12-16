-- ==============================================================================
-- DEMO-f4.sql — dados de DEMONSTRAÇÃO da Fase 4 BMG (limpeza, concierge, FM, consumíveis, equipas) nos edifícios demo da F1
-- ==============================================================================
-- Base: só RH (uetjghdkwbywbftedtth), via vault/auditoria-permissoes/rhq.ps1. NUNCA a principal.
-- Depende de 20270164000000…040000, de DADOS-demo-fase1.sql (5 edifícios demo), da BMConcierge (20270162500000/510000) e de
-- MOVER-demo-bmconcierge.sql (BMConcierge ligada aos edifícios demo com portaria).
--
-- Pessoas: o RH da base tem só 1 pessoa nas empresas BMG (Ana Vitorino, financeira da BMClean — fica de fora). Criam-se as
-- MÍNIMAS para a demonstração, com «[DEMO]» no apelido, e o horário semanal no RH (pessoas_horario_planeado, a partir de hoje):
--   BMGest      Helena Matos [DEMO] (gestora FM, gestora dos 5 edifícios) · Pedro Lima [DEMO] (comercial, em certificação)
--   BMConcierge Joaquim Sousa [DEMO] · Marta Ferreira [DEMO] (porteiros)
--   BM24        Nuno Antunes [DEMO] · Carlos Reis [DEMO] (técnicos)
--   BMClean     Rosa Pires [DEMO] · Fátima Gomes [DEMO] (limpeza)
-- Pessoas e horários são escritos diretamente (o RH não tem RPC BMG) e anotados em bmg_demo_registos (para APAGAR-demo-f4.sql).
-- Tudo o resto é escrito pelas PRÓPRIAS RPC (testa-as), como o administrador de sistema mais antigo com associação ativa na
-- BMGest (o autor de DADOS-demo-fase1.sql), personificado com request.jwt.claims + SET LOCAL ROLE authenticated.
-- Remoção: APAGAR-demo-f4.sql.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $demo$
DECLARE
  v_bmgest uuid; v_bm24 uuid; v_bmclean uuid; v_conc uuid;
  v_rep uuid; v_cas uuid; v_tor uuid; v_sb uuid; v_roma uuid;
  v_arr_rep uuid; v_bc1 uuid; v_bc2 uuid; v_bc3 uuid; v_bc4 uuid;
  v_actor uuid;
  v_hoje date := public.bmg_hoje();
  p jsonb := '{}'::jsonb;          -- chave → pessoa
  t jsonb := '{}'::jsonb;          -- chave → tarefa de limpeza
  v_id uuid; x record; j jsonb;
BEGIN
  -- ---------------------------------------------------------------- guardas
  IF to_regclass('public.bmg_equipa_atribuicoes') IS NULL THEN RAISE EXCEPTION 'D1: faltam as migrações da Fase 4.'; END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_limpeza_tarefas WHERE demo) OR EXISTS (SELECT 1 FROM public.bmg_concierge_turnos WHERE demo)
     OR EXISTS (SELECT 1 FROM public.bmg_demo_registos WHERE tabela = 'pessoas') THEN
    RAISE EXCEPTION 'D2: já há demonstração da Fase 4 (correr APAGAR-demo-f4.sql antes de repetir).';
  END IF;
  SELECT organization_id INTO STRICT v_bmgest  FROM public.org_perfil WHERE tipo_negocio = 'gestao_fm';
  SELECT organization_id INTO STRICT v_bm24    FROM public.org_perfil WHERE tipo_negocio = 'manutencao';
  SELECT organization_id INTO STRICT v_bmclean FROM public.org_perfil WHERE tipo_negocio = 'limpeza';
  SELECT organization_id INTO STRICT v_conc    FROM public.org_perfil WHERE tipo_negocio = 'concierge';
  SELECT id INTO STRICT v_rep  FROM public.bmg_edificios WHERE demo AND nome = 'Edifício República 50'    AND organization_id = v_bmgest;
  SELECT id INTO STRICT v_cas  FROM public.bmg_edificios WHERE demo AND nome = 'Edifício Castilho 39'     AND organization_id = v_bmgest;
  SELECT id INTO STRICT v_tor  FROM public.bmg_edificios WHERE demo AND nome = 'Torre Oriente D. João II' AND organization_id = v_bmgest;
  SELECT id INTO STRICT v_sb   FROM public.bmg_edificios WHERE demo AND nome = 'Edifício São Bento 300'   AND organization_id = v_bmgest;
  SELECT id INTO STRICT v_roma FROM public.bmg_edificios WHERE demo AND nome = 'Edifício Roma 80'         AND organization_id = v_bmgest;
  IF NOT EXISTS (SELECT 1 FROM public.bmg_edificio_orgs WHERE edificio_id = v_rep AND organization_id = v_conc AND papel = 'concierge')
     OR NOT EXISTS (SELECT 1 FROM public.bmg_edificio_orgs WHERE edificio_id = v_tor AND organization_id = v_conc AND papel = 'concierge') THEN
    RAISE EXCEPTION 'D1: a BMConcierge não está ligada à República 50 / Torre Oriente (correr MOVER-demo-bmconcierge.sql).';
  END IF;
  SELECT a.id INTO STRICT v_arr_rep FROM public.bmg_arrecadacoes a JOIN public.warehouses w ON w.id = a.warehouse_id
   WHERE a.edificio_id = v_rep AND a.organization_id = v_bmclean AND w.code = 'DEMO-ARR-E1';
  SELECT id INTO STRICT v_bc1 FROM public.products WHERE sku = 'DEMO-BMG-BC-001';
  SELECT id INTO STRICT v_bc2 FROM public.products WHERE sku = 'DEMO-BMG-BC-002';
  SELECT id INTO STRICT v_bc3 FROM public.products WHERE sku = 'DEMO-BMG-BC-003';
  SELECT id INTO STRICT v_bc4 FROM public.products WHERE sku = 'DEMO-BMG-BC-004';
  SELECT u.auth_user_id INTO STRICT v_actor FROM public.anew_users u JOIN public.anew_memberships m ON m.user_id = u.id
    JOIN public.anew_roles r ON r.id = m.role_id
   WHERE m.organization_id = v_bmgest AND m.status = 'active' AND r.code = 'system_admin' AND u.deleted_at IS NULL
   ORDER BY u.created_at, u.id LIMIT 1;
  IF NOT public.is_system_admin_user(v_actor) THEN RAISE EXCEPTION 'D3: o autor escolhido não é administrador de sistema.'; END IF;

  -- ---------------------------------------------------------------- 1. pessoas [DEMO] no RH + horário semanal (a partir de hoje)
  FOR x IN SELECT * FROM (VALUES
      ('helena',  v_bmgest,  'Helena',  'Matos [DEMO]',    'Gestora FM',        '+351 910 000 101', '09:00', '18:00', 5),
      ('pedro',   v_bmgest,  'Pedro',   'Lima [DEMO]',     'Comercial',         '+351 910 000 102', '09:00', '18:00', 5),
      ('joaquim', v_conc,    'Joaquim', 'Sousa [DEMO]',    'Porteiro',          '+351 910 000 201', '08:00', '16:00', 6),
      ('marta',   v_conc,    'Marta',   'Ferreira [DEMO]', 'Rececionista',      '+351 910 000 202', '14:00', '22:00', 5),
      ('nuno',    v_bm24,    'Nuno',    'Antunes [DEMO]',  'Técnico de manutenção', '+351 910 000 301', '08:00', '17:00', 5),
      ('carlos',  v_bm24,    'Carlos',  'Reis [DEMO]',     'Técnico de manutenção', '+351 910 000 302', '08:00', '17:00', 5),
      ('rosa',    v_bmclean, 'Rosa',    'Pires [DEMO]',    'Auxiliar de limpeza',   '+351 910 000 401', '07:00', '15:00', 5),
      ('fatima',  v_bmclean, 'Fátima',  'Gomes [DEMO]',    'Auxiliar de limpeza',   '+351 910 000 402', '07:00', '15:00', 6)
    ) AS y(k, org, nome, apelido, cargo, tel, ini, fim, dias) LOOP
    INSERT INTO public.pessoas (organization_id, primeiro_nome, apelido, cargo, telefone_trabalho, data_admissao)
    VALUES (x.org, x.nome, x.apelido, x.cargo, x.tel, v_hoje - 200)
    RETURNING id INTO v_id;
    INSERT INTO public.bmg_demo_registos (tabela, registo_id) VALUES ('pessoas', v_id);
    p := p || jsonb_build_object(x.k, v_id);
    -- horário do RH: dia_semana 0 = domingo … 6 = sábado (convenção do RH); segunda a sexta (+ sábado se dias = 6)
    WITH h AS (
      INSERT INTO public.pessoas_horario_planeado (pessoa_id, organization_id, dia_semana, hora_inicio, hora_fim, nao_trabalha, ordem, valido_de)
      SELECT v_id, x.org, d, x.ini::time, x.fim::time, false, 1, CURRENT_DATE FROM generate_series(1, x.dias) d
      RETURNING id)
    INSERT INTO public.bmg_demo_registos (tabela, registo_id) SELECT 'pessoas_horario_planeado', h.id FROM h;
  END LOOP;

  -- ---------------------------------------------------------------- personificar
  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_actor, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';

  -- ---------------------------------------------------------------- 2. gestora FM dos edifícios, técnicos nos equipamentos/inspeções
  FOR x IN SELECT unnest(ARRAY[v_rep, v_cas, v_tor, v_sb, v_roma]) AS ed LOOP
    PERFORM public.bmg_guardar_edificio(jsonb_build_object('id', x.ed, 'gestor_pessoa_id', p ->> 'helena'));
  END LOOP;
  FOR x IN SELECT q.id, q.edificio_id FROM public.bmg_equipamentos q WHERE q.demo AND q.edificio_id IN (v_rep, v_cas, v_tor, v_sb) LOOP
    PERFORM public.bmg_guardar_equipamento(jsonb_build_object('id', x.id,
      'tecnico_pessoa_id', CASE WHEN x.edificio_id IN (v_rep, v_cas) THEN p ->> 'nuno' ELSE p ->> 'carlos' END));
  END LOOP;
  FOR x IN SELECT i.id, i.edificio_id FROM public.bmg_inspecoes i WHERE i.demo AND i.edificio_id IN (v_rep, v_cas, v_tor, v_sb) LOOP
    PERFORM public.bmg_guardar_inspecao(jsonb_build_object('id', x.id,
      'tecnico_pessoa_id', CASE WHEN x.edificio_id IN (v_rep, v_cas) THEN p ->> 'nuno' ELSE p ->> 'carlos' END));
  END LOOP;

  -- ---------------------------------------------------------------- 3. equipas: afetações aos edifícios
  FOR x IN SELECT * FROM (VALUES
      ('rosa', v_rep, 'afeta', v_hoje - 150), ('fatima', v_rep, 'substituta', v_hoje - 150),
      ('rosa', v_cas, 'afeta', v_hoje - 90),  ('fatima', v_tor, 'afeta', v_hoje - 120), ('rosa', v_tor, 'substituta', NULL),
      ('fatima', v_sb, 'afeta', v_hoje - 60), ('fatima', v_roma, 'afeta', NULL),
      ('nuno', v_rep, 'tecnico', NULL), ('nuno', v_cas, 'tecnico', NULL), ('carlos', v_tor, 'tecnico', NULL), ('carlos', v_sb, 'tecnico', NULL),
      ('joaquim', v_rep, 'concierge', v_hoje - 100), ('marta', v_rep, 'concierge', v_hoje - 100), ('marta', v_tor, 'concierge', v_hoje - 30),
      ('joaquim', v_tor, 'concierge', NULL)
    ) AS y(k, ed, funcao, formado) LOOP
    PERFORM public.bmg_atribuir_pessoa(jsonb_build_object('pessoa_id', p ->> x.k, 'edificio_id', x.ed, 'funcao', x.funcao,
      'formado_em', x.formado, 'desde', v_hoje - 180, 'notas', '[DEMO]'));
  END LOOP;
  PERFORM public.bmg_guardar_certificacao(jsonb_build_object('pessoa_id', p ->> 'pedro', 'inicio', v_hoje - 32,
    'testes', jsonb_build_array(jsonb_build_object('modulo', 'Método BMG e orçamento', 'nota', 84),
                                jsonb_build_object('modulo', 'Jornada comercial e gates', 'nota', 88),
                                jsonb_build_object('modulo', 'Serviços S1 a S4', 'nota', 79),
                                jsonb_build_object('modulo', 'Proposta e R2', 'nota', 82)),
    'roleplays', '[true, true, true, false, false]'::jsonb, 'execucoes', 2, 'recertificacao', v_hoje + 333,
    'notas', '[DEMO] Falta repetir o teste de Serviços (79 %).'));
  PERFORM public.bmg_guardar_certificacao(jsonb_build_object('pessoa_id', p ->> 'helena', 'inicio', v_hoje - 400,
    'testes', jsonb_build_array(jsonb_build_object('modulo', 'Método BMG e orçamento', 'nota', 92),
                                jsonb_build_object('modulo', 'Jornada comercial e gates', 'nota', 95),
                                jsonb_build_object('modulo', 'Serviços S1 a S4', 'nota', 90),
                                jsonb_build_object('modulo', 'Proposta e R2', 'nota', 88)),
    'roleplays', '[true, true, true, true, true]'::jsonb, 'execucoes', 4, 'recertificacao', v_hoje + 65, 'notas', '[DEMO]'));

  -- ---------------------------------------------------------------- 4. limpeza (BMClean): planos com tarefas em dia, para hoje e em atraso
  FOR x IN SELECT * FROM (VALUES
      ('rep_hall',  v_rep,  'Aspirar e lavar o hall de entrada',          1,  1,    'rosa'),
      ('rep_vid',   v_rep,  'Vidros da porta principal e caixilhos',      7,  10,   'rosa'),
      ('rep_esc',   v_rep,  'Lavar escadas e patamares',                  7,  3,    'rosa'),
      ('rep_lixo',  v_rep,  'Contentores do lixo e sala de resíduos',     2,  2,    'fatima'),
      ('rep_gar',   v_rep,  'Varrer a garagem',                           14, 20,   'fatima'),
      ('cas_hall',  v_cas,  'Hall e elevador',                            2,  2,    'rosa'),
      ('cas_esc',   v_cas,  'Escadas e corrimãos',                        7,  9,    'rosa'),
      ('tor_hall',  v_tor,  'Receção e átrio',                            1,  1,    'fatima'),
      ('tor_wc',    v_tor,  'Instalações sanitárias do piso 0',           1,  NULL, 'fatima'),
      ('tor_vid',   v_tor,  'Vidros interiores do átrio',                 14, 16,   'rosa'),
      ('sb_esc',    v_sb,   'Escadas e patamares',                        7,  5,    'fatima'),
      ('sb_porta',  v_sb,   'Porta de entrada e caixa do correio',        7,  8,    'fatima'),
      ('roma_hall', v_roma, 'Hall de entrada',                            3,  1,    'fatima'),
      ('roma_esc',  v_roma, 'Escadas',                                    7,  4,    'fatima')
    ) AS y(k, ed, tarefa, freq, dias_atras, resp) LOOP
    v_id := public.bmg_guardar_tarefa_limpeza(jsonb_build_object('edificio_id', x.ed, 'tarefa', x.tarefa, 'frequencia_dias', x.freq,
              'ultima_em', CASE WHEN x.dias_atras IS NOT NULL THEN v_hoje - x.dias_atras END,
              'responsavel_pessoa_id', p ->> x.resp, 'notas', '[DEMO]'));
    t := t || jsonb_build_object(x.k, v_id);
  END LOOP;
  -- feitas hoje (o hall da República e da Torre, a receção) e um registo de anteontem
  PERFORM public.bmg_limpeza_feita((t ->> 'rep_hall')::uuid, NULL, (p ->> 'rosa')::uuid, '[DEMO]');
  PERFORM public.bmg_limpeza_feita((t ->> 'tor_hall')::uuid, NULL, (p ->> 'fatima')::uuid, '[DEMO]');
  PERFORM public.bmg_limpeza_feita((t ->> 'cas_hall')::uuid, NULL, (p ->> 'rosa')::uuid, '[DEMO]');

  -- ---------------------------------------------------------------- 5. consumíveis: mínimos na arrecadação da República + 1 pedido de reposição
  PERFORM public.bmg_guardar_consumivel(v_arr_rep, v_bc1, 6, 12);   -- 4 ≤ 6 → abaixo do mínimo
  PERFORM public.bmg_guardar_consumivel(v_arr_rep, v_bc2, 2, 6);
  PERFORM public.bmg_guardar_consumivel(v_arr_rep, v_bc3, 4, 10);
  PERFORM public.bmg_guardar_consumivel(v_arr_rep, v_bc4, 3, 8);    -- 2 ≤ 3 → abaixo do mínimo
  PERFORM public.bmg_pedir_reposicao(v_arr_rep, v_bc1, NULL, '[DEMO] Pedido pela equipa da República 50.');

  -- ---------------------------------------------------------------- 6. concierge (BMConcierge): turnos, encomendas, visitas, livro
  FOR x IN SELECT * FROM (VALUES
      (v_rep, 1, '08:00', '16:00', 'joaquim'), (v_rep, 2, '08:00', '16:00', 'joaquim'), (v_rep, 3, '08:00', '16:00', 'joaquim'),
      (v_rep, 4, '08:00', '16:00', 'joaquim'), (v_rep, 5, '08:00', '16:00', 'joaquim'), (v_rep, 6, '09:00', '13:00', 'joaquim'),
      (v_rep, 1, '16:00', '22:00', 'marta'),   (v_rep, 2, '16:00', '22:00', 'marta'),   (v_rep, 3, '16:00', '22:00', 'marta'),
      (v_rep, 4, '16:00', '22:00', 'marta'),   (v_rep, 5, '16:00', '22:00', 'marta'),
      (v_tor, 1, '07:00', '15:00', NULL), (v_tor, 2, '07:00', '15:00', NULL), (v_tor, 3, '07:00', '15:00', NULL),
      (v_tor, 4, '07:00', '15:00', NULL), (v_tor, 5, '07:00', '15:00', NULL),
      (v_tor, 6, '08:00', '20:00', 'marta'), (v_tor, 7, '08:00', '20:00', 'joaquim'),
      (v_tor, 1, '22:00', '07:00', NULL)
    ) AS y(ed, dia, ini, fim, k) LOOP
    v_id := public.bmg_guardar_turno(jsonb_build_object('edificio_id', x.ed, 'dia_semana', x.dia, 'hora_inicio', x.ini, 'hora_fim', x.fim,
              'pessoa_id', p ->> x.k, 'notas', CASE WHEN x.k IS NULL THEN '[DEMO] Posto por preencher.' ELSE '[DEMO]' END));
  END LOOP;
  PERFORM public.bmg_registar_encomenda(jsonb_build_object('edificio_id', v_rep, 'destinatario', '3.º Esq. — Sr. Almeida', 'transportadora', 'CTT Expresso',
            'recebida_em', (now() - interval '3 days')::text, 'notas', '[DEMO] Caixa grande, guardada na arrecadação da portaria.'));
  PERFORM public.bmg_registar_encomenda(jsonb_build_object('edificio_id', v_rep, 'destinatario', '1.º Dto. — D. Fernanda', 'transportadora', 'DPD',
            'recebida_em', (now() - interval '5 hours')::text, 'notas', '[DEMO]'));
  PERFORM public.bmg_registar_encomenda(jsonb_build_object('edificio_id', v_rep, 'destinatario', '5.º Esq.', 'transportadora', 'Amazon',
            'notas', '[DEMO]'));
  v_id := public.bmg_registar_encomenda(jsonb_build_object('edificio_id', v_rep, 'destinatario', '2.º Dto. — Eng. Paulo', 'transportadora', 'UPS',
            'recebida_em', (now() - interval '2 days')::text, 'notas', '[DEMO]'));
  PERFORM public.bmg_entregar_encomenda(v_id, 'Eng. Paulo');
  v_id := public.bmg_registar_encomenda(jsonb_build_object('edificio_id', v_rep, 'destinatario', '4.º Esq.', 'transportadora', 'GLS',
            'recebida_em', (now() - interval '1 day')::text, 'notas', '[DEMO]'));
  PERFORM public.bmg_entregar_encomenda(v_id, 'Filha do morador');
  PERFORM public.bmg_registar_encomenda(jsonb_build_object('edificio_id', v_tor, 'destinatario', 'Escritório 7.º — Atlas Lda.', 'transportadora', 'DHL',
            'recebida_em', (now() - interval '6 hours')::text, 'notas', '[DEMO]'));

  PERFORM public.bmg_registar_visita(jsonb_build_object('edificio_id', v_rep, 'visitante_nome', 'Técnico da operadora de cabo', 'fracao', '3.º Dto.',
            'data', v_hoje, 'hora', '10:30', 'motivo', 'Instalação de fibra', 'notas', '[DEMO]'));
  PERFORM public.bmg_registar_visita(jsonb_build_object('edificio_id', v_rep, 'visitante_nome', 'Avaliador imobiliário', 'fracao', '1.º Esq.',
            'data', v_hoje, 'hora', '15:00', 'motivo', 'Avaliação para venda', 'notas', '[DEMO]'));
  PERFORM public.bmg_registar_visita(jsonb_build_object('edificio_id', v_rep, 'visitante_nome', 'Mudanças Rápidas, Lda.', 'fracao', '5.º Esq.',
            'data', v_hoje + 1, 'hora', '09:00', 'motivo', 'Mudança — reservar o elevador', 'notas', '[DEMO]'));
  PERFORM public.bmg_registar_visita(jsonb_build_object('edificio_id', v_tor, 'visitante_nome', 'Auditor da seguradora', 'fracao', 'Administração',
            'data', v_hoje, 'hora', '11:00', 'motivo', 'Vistoria anual', 'notas', '[DEMO]'));

  PERFORM public.bmg_registar_livro(jsonb_build_object('edificio_id', v_rep, 'tipo', 'passagem_turno', 'pessoa_id', p ->> 'joaquim',
            'registado_em', (now() - interval '1 day' - interval '2 hours')::text,
            'texto', '[DEMO] Passagem de turno: 2 encomendas por entregar; luz do patamar do 2.º andar fundida (comunicado à BM24).'));
  PERFORM public.bmg_registar_livro(jsonb_build_object('edificio_id', v_rep, 'tipo', 'incidente', 'pessoa_id', p ->> 'marta',
            'registado_em', (now() - interval '20 hours')::text,
            'texto', '[DEMO] Porta da garagem ficou aberta às 21h10; fechada manualmente.'));
  PERFORM public.bmg_registar_livro(jsonb_build_object('edificio_id', v_rep, 'tipo', 'registo', 'pessoa_id', p ->> 'joaquim',
            'texto', '[DEMO] Ronda das 09h sem anomalias.'));
  PERFORM public.bmg_registar_livro(jsonb_build_object('edificio_id', v_tor, 'tipo', 'registo', 'pessoa_id', p ->> 'marta',
            'registado_em', (now() - interval '2 days')::text, 'texto', '[DEMO] Entrega de chaves do 7.º ao novo inquilino.'));

  -- ---------------------------------------------------------------- 7. FM (BMGest): backlog e prazos
  FOR j IN SELECT * FROM jsonb_array_elements(jsonb_build_array(
      jsonb_build_object('edificio_id', v_rep, 'intervencao', 'Substituir iluminação das escadas por LED com sensor', 'prioridade', 'media',
                         'horizonte', '30_dias', 'estado', 'aguarda_3_propostas', 'estimativa', 1850, 'data_prevista', v_hoje + 20),
      jsonb_build_object('edificio_id', v_rep, 'intervencao', 'Impermeabilizar a cobertura (zona da caixa do elevador)', 'prioridade', 'alta',
                         'horizonte', 'imediato', 'estado', 'aguarda_aprovacao', 'estimativa', 6400, 'data_prevista', v_hoje - 4),
      jsonb_build_object('edificio_id', v_rep, 'intervencao', 'Pintura da caixa de escadas', 'prioridade', 'baixa',
                         'horizonte', '12_meses', 'estado', 'planeada', 'estimativa', 9200, 'data_prevista', v_hoje + 200),
      jsonb_build_object('edificio_id', v_rep, 'intervencao', 'Rever vedação da porta da garagem', 'prioridade', 'media',
                         'horizonte', '30_dias', 'estado', 'concluida', 'estimativa', 320, 'data_prevista', v_hoje - 10),
      jsonb_build_object('edificio_id', v_cas, 'intervencao', 'Reparar fissuras na fachada tardoz', 'prioridade', 'alta',
                         'horizonte', '90_dias', 'estado', 'aprovada', 'estimativa', 4300, 'data_prevista', v_hoje + 2),
      jsonb_build_object('edificio_id', v_tor, 'intervencao', 'Modernizar controlo de acessos da receção', 'prioridade', 'media',
                         'horizonte', '90_dias', 'estado', 'em_curso', 'estimativa', 7800, 'data_prevista', v_hoje + 45),
      jsonb_build_object('edificio_id', v_sb, 'intervencao', 'Limpeza e desobstrução de caleiras', 'prioridade', 'media',
                         'horizonte', '30_dias', 'estado', 'planeada', 'estimativa', 450, 'data_prevista', v_hoje + 1))) LOOP
    PERFORM public.bmg_guardar_backlog(j || jsonb_build_object('notas', '[DEMO]'));
  END LOOP;
  FOR j IN SELECT * FROM jsonb_array_elements(jsonb_build_array(
      jsonb_build_object('edificio_id', v_rep, 'tipo', 'contrato_prestador', 'descricao', 'Seguro multirriscos do condomínio',
                         'entidade', 'Seguradora Atlântica', 'termo', v_hoje + 40),
      jsonb_build_object('edificio_id', v_rep, 'tipo', 'prazo_legal', 'descricao', 'Inspeção periódica da instalação de gás',
                         'entidade', 'Entidade inspetora (DGEG)', 'termo', v_hoje + 200),
      jsonb_build_object('edificio_id', v_cas, 'tipo', 'contrato_prestador', 'descricao', 'Desinfestação e desratização',
                         'entidade', 'PragaZero, Lda.', 'termo', v_hoje + 25, 'decisao', 'renovar'),
      jsonb_build_object('edificio_id', v_tor, 'tipo', 'prazo_legal', 'descricao', 'Certificado energético (SCE)',
                         'entidade', 'ADENE', 'termo', v_hoje + 50),
      jsonb_build_object('edificio_id', v_tor, 'tipo', 'contrato_prestador', 'descricao', 'Manutenção do sistema de CCTV',
                         'entidade', 'SegurVisão', 'termo', v_hoje + 3))) LOOP
    PERFORM public.bmg_guardar_prazo(j || jsonb_build_object('notas', '[DEMO]'));
  END LOOP;

  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '', true);
  RAISE NOTICE 'demo F4: % pessoas, % tarefas', (SELECT count(*) FROM public.bmg_demo_registos WHERE tabela = 'pessoas'),
    (SELECT count(*) FROM public.bmg_limpeza_tarefas WHERE demo);
END;
$demo$;

COMMIT;
