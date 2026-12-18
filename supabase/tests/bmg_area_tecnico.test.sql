-- ============================================================================================================================
-- Teste: «Área do técnico» — migração 20270166700000 (bmg_ler_meu_dia, bmg_limpeza_feita com fotos, bmg_registar_manutencao_feita,
-- bmg_anular_registo_manutencao, ocorrências só do responsável sem .ver, storage area-tecnico/, papéis dos técnicos).
-- Base: ramo RH (uetjghdkwbywbftedtth). NUNCA correr na produção (tzbfgwpckrfbqcolqxtm).
-- Correr:  powershell -NoProfile -ExecutionPolicy Bypass -File C:\Olyvia\vault\auditoria-permissoes\rhq.ps1 -SqlFile <este ficheiro>
--
-- Não deixa nada: tudo entre BEGIN … ROLLBACK. Usa a conta N (compras@bmlar.pt, hoje purchase_technician nas empresas BMG, sem
-- bmg.*): dentro da transação troca-lhe o papel em cada empresa e liga-a a fichas [DEMO] do RH. U = conta super_admin (regressão).
-- Resultado (último SELECT): json { falhas, ok, linhas: [caso | esperado | obtido | resultado] }.
-- ============================================================================================================================
BEGIN;

CREATE TEMP TABLE r (n serial, caso text, esperado text, obtido text, resultado text) ON COMMIT DROP;
CREATE TEMP TABLE ctx (k text PRIMARY KEY, v text) ON COMMIT DROP;

CREATE FUNCTION pg_temp.como(p_auth uuid, p_sql text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE v text;
BEGIN
  BEGIN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', p_auth, 'role', 'authenticated')::text, true);
    EXECUTE 'SET LOCAL ROLE authenticated';
    EXECUTE p_sql INTO v;
    EXECUTE 'RESET ROLE';
    RETURN 'OK|' || coalesce(v, '');
  EXCEPTION WHEN OTHERS THEN
    RETURN 'ERRO|' || SQLERRM;
  END;
END;
$f$;

CREATE FUNCTION pg_temp.ver(p_caso text, p_esperado text, p_obtido text) RETURNS void LANGUAGE sql AS $f$
  INSERT INTO r (caso, esperado, obtido, resultado)
  VALUES (p_caso, p_esperado, left(coalesce(p_obtido, '<null>'), 300), CASE WHEN coalesce(p_obtido, '<null>') LIKE p_esperado THEN 'ok' ELSE 'FALHA' END);
$f$;

-- o meu dia de N (falha o teste se der erro)
CREATE FUNCTION pg_temp.dia(p_dia date DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql AS $f$
DECLARE w text;
BEGIN
  w := pg_temp.como((SELECT c.v::uuid FROM ctx c WHERE c.k = 'N'), format('SELECT public.bmg_ler_meu_dia(%L)::text', p_dia));
  IF w NOT LIKE 'OK|%' THEN RAISE EXCEPTION 'bmg_ler_meu_dia falhou: %', w; END IF;
  RETURN substr(w, 4)::jsonb;
END;
$f$;

CREATE FUNCTION pg_temp.tarefa(p_d jsonb, p_tipo text, p_ref uuid) RETURNS jsonb LANGUAGE sql AS $f$
  SELECT e FROM jsonb_array_elements(p_d -> 'tarefas') e WHERE e ->> 'tipo' = p_tipo AND e ->> 'ref_id' = p_ref::text LIMIT 1
$f$;

-- papel de N numa empresa (troca o role_id da associação existente)
-- (sem sessão: os gatilhos de anew_memberships deixam o postgres mudar; com a claim de N recusavam «o próprio cargo»)
-- p_code NULL = repor o papel original (guardado em orig)
CREATE TEMP TABLE orig (org uuid PRIMARY KEY, role_id uuid) ON COMMIT DROP;
CREATE FUNCTION pg_temp.papel(p_org uuid, p_code text) RETURNS void LANGUAGE sql AS $f$
  SELECT set_config('request.jwt.claims', '{}', true);
  UPDATE public.anew_memberships m
     SET role_id = coalesce((SELECT r.id FROM public.anew_roles r WHERE r.organization_id = p_org AND r.code = p_code AND r.deleted_at IS NULL),
                            (SELECT o.role_id FROM orig o WHERE o.org = p_org AND p_code IS NULL))
   WHERE m.user_id = (SELECT c.v::uuid FROM ctx c WHERE c.k = 'N_ANEW') AND m.organization_id = p_org;
$f$;

INSERT INTO ctx VALUES
  ('U',       '08bb24a2-e11f-4f79-b4f7-c5125332da4a'),   -- super_admin (auth)
  ('N',       '3cd5ee04-4148-4fcd-96e5-91bddd317416'),   -- compras@bmlar.pt (auth)
  ('N_ANEW',  '52d11b64-c48b-4089-ae8b-d037464a4ea3'),
  ('BMCLEAN', 'd6e58e5c-dcc8-4915-b674-ac5aaa384016'),
  ('BM24',    '872abff2-043f-41e1-99dd-0a8e305ddecb'),
  ('BMGEST',  'bf3843c5-0dd3-4838-8ef9-7d4548ceec9c'),
  ('BMCONC',  '6b218c28-0916-4a81-82a0-f4bcf3d93103'),
  ('ROSA',    '8e24e216-7b87-4407-be2d-a7c6c53f4436'),   -- BMClean, auxiliar de limpeza
  ('FATIMA',  '8c438a5f-d4b2-474a-8ac3-164c92add36c'),   -- BMClean
  ('NUNO',    '2d51e8a8-c82d-45a0-9e2f-7f3e53d268b6'),   -- BM24, técnico
  ('CARLOS',  '08368436-eafc-46cd-8cd4-01c014d5d1ee'),   -- BM24, técnico
  ('JOAQUIM', '3e79b580-38e0-40a2-b125-abc5f08913bb');   -- BMConcierge, porteiro

INSERT INTO orig SELECT m.organization_id, m.role_id FROM public.anew_memberships m
 WHERE m.user_id = '52d11b64-c48b-4089-ae8b-d037464a4ea3' AND m.status = 'active';

DO $t$
DECLARE
  v_u uuid := (SELECT v::uuid FROM ctx WHERE k = 'U');
  v_n uuid := (SELECT v::uuid FROM ctx WHERE k = 'N');
  v_na uuid := (SELECT v::uuid FROM ctx WHERE k = 'N_ANEW');
  o_clean uuid := (SELECT v::uuid FROM ctx WHERE k = 'BMCLEAN');
  o_24 uuid := (SELECT v::uuid FROM ctx WHERE k = 'BM24');
  o_gest uuid := (SELECT v::uuid FROM ctx WHERE k = 'BMGEST');
  o_conc uuid := (SELECT v::uuid FROM ctx WHERE k = 'BMCONC');
  p_rosa uuid := (SELECT v::uuid FROM ctx WHERE k = 'ROSA');
  p_fat uuid := (SELECT v::uuid FROM ctx WHERE k = 'FATIMA');
  p_nuno uuid := (SELECT v::uuid FROM ctx WHERE k = 'NUNO');
  p_carlos uuid := (SELECT v::uuid FROM ctx WHERE k = 'CARLOS');
  p_joa uuid := (SELECT v::uuid FROM ctx WHERE k = 'JOAQUIM');
  v_hoje date := public.bmg_hoje();
  d jsonb; t jsonb; w text; v_reg uuid; v_reg2 uuid; v_oc uuid; v_oc2 uuid; v_oc3 uuid;
  l1 uuid; l2 uuid; e1 uuid; e2 uuid; i1 uuid; v_ed uuid;
  v_foto text; v_foto_fat text; v_ult date; v_prox date; v_val date;
BEGIN
  -- 0. papéis (depois da migração)
  PERFORM pg_temp.ver('0a técnico de limpeza: tecnico.area + limpeza.registar + executar, sem .ver/criar', 'true',
    (SELECT (bool_or(permission_code = 'bmg.tecnico.area') AND bool_or(permission_code = 'bmg.limpeza.registar')
             AND bool_or(permission_code = 'bmg.ocorrencias.executar')
             AND NOT bool_or(permission_code IN ('bmg.edificios.ver', 'bmg.ocorrencias.ver', 'bmg.limpeza.ver', 'bmg.ocorrencias.criar')))::text
       FROM public.anew_role_permissions rp JOIN public.anew_roles r ON r.id = rp.role_id WHERE r.organization_id = o_clean AND r.code = 'tecnico_de_limpeza'));
  PERFORM pg_temp.ver('0b técnico de manutenção: + manutencao.registar, sem manutencao.ver/editar', 'true',
    (SELECT (bool_or(permission_code = 'bmg.manutencao.registar') AND bool_or(permission_code = 'bmg.tecnico.area')
             AND NOT bool_or(permission_code IN ('bmg.manutencao.ver', 'bmg.manutencao.editar', 'bmg.edificios.ver')))::text
       FROM public.anew_role_permissions rp JOIN public.anew_roles r ON r.id = rp.role_id WHERE r.organization_id = o_24 AND r.code = 'tecnico_de_manutencao'));
  PERFORM pg_temp.ver('0c responsável BM24 mantém editar e ganha as duas', 'true',
    (SELECT (bool_or(permission_code = 'bmg.manutencao.editar') AND bool_or(permission_code = 'bmg.manutencao.registar')
             AND bool_or(permission_code = 'bmg.tecnico.area') AND bool_or(permission_code = 'bmg.ocorrencias.ver'))::text
       FROM public.anew_role_permissions rp JOIN public.anew_roles r ON r.id = rp.role_id WHERE r.organization_id = o_24 AND r.code = 'responsavel_bm24'));

  -- 1. sem permissões
  PERFORM pg_temp.ver('1a sem bmg.* → ler_meu_dia BMG002', 'ERRO|BMG002%', pg_temp.como(v_n, 'SELECT public.bmg_ler_meu_dia()::text'));

  -- ======================================================================================== 2. técnico de limpeza (Rosa)
  PERFORM pg_temp.papel(o_clean, 'tecnico_de_limpeza');
  PERFORM pg_temp.ver('2a com tecnico.area e sem ficha → sem_conta', 'OK|{"sem_conta": true}', pg_temp.como(v_n, 'SELECT public.bmg_ler_meu_dia()::text'));
  INSERT INTO public.pessoas_contas (pessoa_id, organization_id, anew_user_id) VALUES (p_rosa, o_clean, v_na);
  SELECT id INTO l1 FROM public.bmg_limpeza_tarefas WHERE responsavel_pessoa_id = p_rosa AND ativa ORDER BY id LIMIT 1;
  SELECT id INTO l2 FROM public.bmg_limpeza_tarefas WHERE responsavel_pessoa_id = p_fat AND ativa ORDER BY id LIMIT 1;
  UPDATE public.bmg_limpeza_tarefas SET ultima_em = NULL WHERE id IN (l1, l2);   -- «para hoje»
  DELETE FROM public.bmg_agenda_ajustes WHERE ref_id IN (l1, l2);
  d := pg_temp.dia();
  PERFORM pg_temp.ver('2b pessoa = Rosa', p_rosa::text, d -> 'pessoa' ->> 'pessoa_id');
  PERFORM pg_temp.ver('2c a limpeza de hoje da Rosa está por fazer', 'por_fazer', pg_temp.tarefa(d, 'limpeza', l1) ->> 'estado');
  PERFORM pg_temp.ver('2d não vê a da Fátima', '<null>', (pg_temp.tarefa(d, 'limpeza', l2))::text);
  PERFORM pg_temp.ver('2e só tarefas dela (responsável Rosa)', 'true',
    (SELECT coalesce(bool_and(e ->> 'tipo' = 'limpeza' AND (SELECT lt.responsavel_pessoa_id FROM public.bmg_limpeza_tarefas lt WHERE lt.id = (e ->> 'ref_id')::uuid) = p_rosa), true)::text
       FROM jsonb_array_elements(d -> 'tarefas') e));
  PERFORM pg_temp.ver('2f semana: 7 dias a partir de hoje', '7|' || v_hoje, jsonb_array_length(d -> 'semana') || '|' || (d -> 'semana' -> 0 ->> 'dia'));
  PERFORM pg_temp.ver('2g permissões', 'true',
    ((d -> 'permissoes') = '{"concierge_registar": false, "limpeza_registar": true, "manutencao_registar": false, "ocorrencias_executar": true}'::jsonb)::text);
  PERFORM pg_temp.ver('2h chave = tipo|ref|dia', 'limpeza|' || l1 || '|' || v_hoje, pg_temp.tarefa(d, 'limpeza', l1) ->> 'chave');

  -- fotografias: carregar no prefixo próprio sim, no de outra pessoa não
  v_foto := 'area-tecnico/' || o_clean || '/' || p_rosa || '/' || gen_random_uuid() || '.jpg';
  v_foto_fat := 'area-tecnico/' || o_clean || '/' || p_fat || '/' || gen_random_uuid() || '.jpg';
  PERFORM pg_temp.ver('2i storage: carregar no prefixo próprio', 'OK|' || v_foto,
    pg_temp.como(v_n, format('INSERT INTO storage.objects (bucket_id, name, metadata) VALUES (''bmg-fotos'', %L, ''{"mimetype":"image/jpeg","size":10}'') RETURNING name', v_foto)));
  PERFORM pg_temp.ver('2j storage: prefixo de outra pessoa recusado', 'ERRO|%row-level security%',
    pg_temp.como(v_n, format('INSERT INTO storage.objects (bucket_id, name) VALUES (''bmg-fotos'', %L) RETURNING name', v_foto_fat)));
  PERFORM pg_temp.ver('2k storage: lê a própria', 'OK|1', pg_temp.como(v_n, format('SELECT count(*)::text FROM storage.objects WHERE bucket_id = ''bmg-fotos'' AND name = %L', v_foto)));

  PERFORM pg_temp.ver('2l limpeza da Fátima → BMG002', 'ERRO|BMG002%',
    pg_temp.como(v_n, format('SELECT public.bmg_limpeza_feita(%L)::text', l2)));
  PERFORM pg_temp.ver('2m em nome de outra pessoa → BMG002', 'ERRO|BMG002%',
    pg_temp.como(v_n, format('SELECT public.bmg_limpeza_feita(%L, NULL, %L)::text', l1, p_fat)));
  PERFORM pg_temp.ver('2n foto de outra pessoa → BMG153', 'ERRO|BMG153%',
    pg_temp.como(v_n, format('SELECT public.bmg_limpeza_feita(%L, NULL, NULL, NULL, %L::jsonb)::text', l1, jsonb_build_array(v_foto_fat))));
  w := pg_temp.como(v_n, format('SELECT public.bmg_limpeza_feita(%L, NULL, NULL, %L, %L::jsonb)::text', l1, 'feito', jsonb_build_array(v_foto)));
  PERFORM pg_temp.ver('2o limpeza feita com fotografia', 'OK|%registo_id%', w);
  v_reg := (substr(w, 4)::jsonb ->> 'registo_id')::uuid;
  PERFORM pg_temp.ver('2p registo guarda fotos e pessoa', jsonb_build_array(v_foto)::text || '|' || p_rosa,
    (SELECT fotos::text || '|' || pessoa_id FROM public.bmg_limpeza_registos WHERE id = v_reg));
  d := pg_temp.dia();
  t := pg_temp.tarefa(d, 'limpeza', l1);
  PERFORM pg_temp.ver('2q no meu dia: feita, com registo, fotos e pode anular', 'feita|' || v_reg || '|true|' || jsonb_build_array(v_foto)::text,
    (t ->> 'estado') || '|' || (t ->> 'registo_id') || '|' || (t ->> 'pode_anular') || '|' || (t -> 'fotos')::text);
  PERFORM pg_temp.ver('2r compatível: chamada antiga de 4 argumentos (com editar, U)', 'OK|%registo_id%',
    pg_temp.como(v_u, format('SELECT public.bmg_limpeza_feita(%L, %L)::text', l2, v_hoje)));
  PERFORM pg_temp.ver('2s anular a própria', 'OK|%proxima_em%', pg_temp.como(v_n, format('SELECT public.bmg_anular_limpeza(%L, ''engano'')::text', v_reg)));
  PERFORM pg_temp.ver('2t volta a por fazer', 'por_fazer', pg_temp.tarefa(pg_temp.dia(), 'limpeza', l1) ->> 'estado');

  -- sem .ver: não lê ocorrências nem edifícios
  PERFORM pg_temp.ver('2u bmg_ler_ocorrencias sem .ver → vazio', 'OK|0',
    pg_temp.como(v_n, format('SELECT (public.bmg_ler_ocorrencias(%L) ->> ''total'')', o_clean)));
  PERFORM pg_temp.ver('2v tabela bmg_ocorrencias → 0 linhas', 'OK|0', pg_temp.como(v_n, 'SELECT count(*)::text FROM public.bmg_ocorrencias'));
  PERFORM pg_temp.ver('2w tabela bmg_edificios → 0 linhas', 'OK|0', pg_temp.como(v_n, 'SELECT count(*)::text FROM public.bmg_edificios'));
  PERFORM pg_temp.ver('2x tabela bmg_limpeza_tarefas → 0 linhas', 'OK|0', pg_temp.como(v_n, 'SELECT count(*)::text FROM public.bmg_limpeza_tarefas'));
  PERFORM pg_temp.ver('2y bmg_ler_agenda continua em so_proprio', 'OK|true',
    pg_temp.como(v_n, 'SELECT (public.bmg_ler_agenda(NULL, NULL) ->> ''so_proprio'')'));

  -- ======================================================================================== 3. técnico BM24 (Nuno)
  PERFORM pg_temp.papel(o_clean, NULL);
  DELETE FROM public.pessoas_contas WHERE anew_user_id = v_na AND pessoa_id = p_rosa;
  PERFORM pg_temp.papel(o_24, 'tecnico_de_manutencao');
  INSERT INTO public.pessoas_contas (pessoa_id, organization_id, anew_user_id) VALUES (p_nuno, o_24, v_na);
  SELECT id INTO e1 FROM public.bmg_equipamentos WHERE tecnico_pessoa_id = p_nuno AND estado <> 'fora_servico' ORDER BY id LIMIT 1;
  SELECT id INTO e2 FROM public.bmg_equipamentos WHERE tecnico_pessoa_id = p_carlos AND estado <> 'fora_servico' ORDER BY id LIMIT 1;
  SELECT id INTO i1 FROM public.bmg_inspecoes WHERE tecnico_pessoa_id = p_nuno ORDER BY id LIMIT 1;
  UPDATE public.bmg_equipamentos SET visitas_ano = 4, proxima_revisao = v_hoje, ultima_revisao = v_hoje - 90 WHERE id IN (e1, e2);
  UPDATE public.bmg_inspecoes SET validade = v_hoje, ultima = v_hoje - 365 WHERE id = i1;
  d := pg_temp.dia();
  PERFORM pg_temp.ver('3a revisão do Nuno por fazer, com equipamento', 'por_fazer|true',
    (pg_temp.tarefa(d, 'revisao', e1) ->> 'estado') || '|' || (pg_temp.tarefa(d, 'revisao', e1) -> 'equipamento' IS NOT NULL)::text);
  PERFORM pg_temp.ver('3b não vê a do Carlos', '<null>', (pg_temp.tarefa(d, 'revisao', e2))::text);
  PERFORM pg_temp.ver('3c inspeção do Nuno por fazer', 'por_fazer', pg_temp.tarefa(d, 'inspecao', i1) ->> 'estado');
  PERFORM pg_temp.ver('3d sem backlog/prazos/contratos', '0',
    (SELECT count(*)::text FROM jsonb_array_elements(d -> 'tarefas') e WHERE e ->> 'tipo' NOT IN ('turno', 'limpeza', 'ocorrencia', 'revisao', 'inspecao')));
  PERFORM pg_temp.ver('3e revisão do Carlos → BMG002', 'ERRO|BMG002%',
    pg_temp.como(v_n, format('SELECT public.bmg_registar_manutencao_feita(''revisao'', %L)::text', e2)));
  PERFORM pg_temp.ver('3f validade numa revisão → BMG005', 'ERRO|BMG005%',
    pg_temp.como(v_n, format('SELECT public.bmg_registar_manutencao_feita(''revisao'', %L, ''ok'', NULL, ''[]'', NULL, %L)::text', e1, v_hoje + 10)));
  PERFORM pg_temp.ver('3g dia futuro → BMG063', 'ERRO|BMG063%',
    pg_temp.como(v_n, format('SELECT public.bmg_registar_manutencao_feita(''revisao'', %L, ''ok'', NULL, ''[]'', %L)::text', e1, v_hoje + 1)));
  w := pg_temp.como(v_n, format('SELECT public.bmg_registar_manutencao_feita(''revisao'', %L, ''ok'', ''tudo bem'')::text', e1));
  PERFORM pg_temp.ver('3h revisão ok: próxima = hoje + 91', 'OK|%"proxima": "' || (v_hoje + 91) || '"%', w);
  v_reg := (substr(w, 4)::jsonb ->> 'registo_id')::uuid;
  PERFORM pg_temp.ver('3i equipamento: última = hoje, próxima = hoje + 91', v_hoje || '|' || (v_hoje + 91),
    (SELECT ultima_revisao || '|' || proxima_revisao FROM public.bmg_equipamentos WHERE id = e1));
  PERFORM pg_temp.ver('3j repetida no mesmo dia → BMG150', 'ERRO|BMG150%',
    pg_temp.como(v_n, format('SELECT public.bmg_registar_manutencao_feita(''revisao'', %L)::text', e1)));
  t := pg_temp.tarefa(pg_temp.dia(), 'revisao', e1);
  PERFORM pg_temp.ver('3k no meu dia: feita e pode anular', 'feita|' || v_reg || '|true', (t ->> 'estado') || '|' || (t ->> 'registo_id') || '|' || (t ->> 'pode_anular'));
  PERFORM pg_temp.ver('3l lê o próprio registo (RLS)', 'OK|1', pg_temp.como(v_n, 'SELECT count(*)::text FROM public.bmg_manutencao_registos'));
  PERFORM pg_temp.ver('3m anular repõe as datas', 'OK|%"repostas": true%',
    pg_temp.como(v_n, format('SELECT public.bmg_anular_registo_manutencao(%L, ''engano'')::text', v_reg)));
  PERFORM pg_temp.ver('3n datas de antes', (v_hoje - 90) || '|' || v_hoje,
    (SELECT ultima_revisao || '|' || proxima_revisao FROM public.bmg_equipamentos WHERE id = e1));
  PERFORM pg_temp.ver('3o anular outra vez → BMG068', 'ERRO|BMG068%',
    pg_temp.como(v_n, format('SELECT public.bmg_anular_registo_manutencao(%L, ''x'')::text', v_reg)));
  -- revisão sem visitas_ano: não mexe na próxima
  UPDATE public.bmg_equipamentos SET visitas_ano = NULL WHERE id = e1;
  w := pg_temp.como(v_n, format('SELECT public.bmg_registar_manutencao_feita(''revisao'', %L)::text', e1));
  PERFORM pg_temp.ver('3p sem visitas_ano: próxima igual', 'OK|%"proxima": "' || v_hoje || '"%', w);
  PERFORM pg_temp.como(v_n, format('SELECT public.bmg_anular_registo_manutencao(%L, ''t'')::text', (substr(w, 4)::jsonb ->> 'registo_id')));

  -- inspeção com anomalia e validade nova
  w := pg_temp.como(v_n, format('SELECT public.bmg_registar_manutencao_feita(''inspecao'', %L, ''anomalia'', ''porta não fecha'', ''[]'', NULL, %L)::text',
                                i1, v_hoje + 365));
  PERFORM pg_temp.ver('3q inspeção com anomalia: próxima = validade nova, ocorrência criada', 'OK|%"proxima": "' || (v_hoje + 365) || '"%',
    w || CASE WHEN w LIKE '%"ocorrencia_id": null%' THEN ' SEM OCORRENCIA' ELSE '' END);
  v_reg2 := (substr(w, 4)::jsonb ->> 'registo_id')::uuid;
  v_oc := (substr(w, 4)::jsonb ->> 'ocorrencia_id')::uuid;
  PERFORM pg_temp.ver('3r ocorrência: corretiva, equipa, responsável Nuno, aberta, mesma empresa/edifício', 'corretiva|equipa|' || p_nuno || '|aberta|true',
    (SELECT o.tipo || '|' || o.origem || '|' || o.responsavel_pessoa_id || '|' || o.estado || '|'
            || (o.organization_id = i.organization_id AND o.edificio_id = i.edificio_id)::text
       FROM public.bmg_ocorrencias o, public.bmg_inspecoes i WHERE o.id = v_oc AND i.id = i1));
  PERFORM pg_temp.ver('3s título por omissão', 'Anomalia na inspeção: %', (SELECT titulo FROM public.bmg_ocorrencias WHERE id = v_oc));
  PERFORM pg_temp.ver('3t inspeção: última = hoje, validade nova', v_hoje || '|' || (v_hoje + 365), (SELECT ultima || '|' || validade FROM public.bmg_inspecoes WHERE id = i1));
  PERFORM pg_temp.ver('3u anular inspeção repõe validade', 'OK|%"repostas": true%',
    pg_temp.como(v_n, format('SELECT public.bmg_anular_registo_manutencao(%L, ''engano'')::text', v_reg2)));
  PERFORM pg_temp.ver('3v datas da inspeção de antes', (v_hoje - 365) || '|' || v_hoje, (SELECT ultima || '|' || validade FROM public.bmg_inspecoes WHERE id = i1));
  PERFORM pg_temp.ver('3w a ocorrência fica, com nota', 'aberta|1',
    (SELECT o.estado || '|' || (SELECT count(*) FROM public.bmg_ocorrencia_eventos ev WHERE ev.ocorrencia_id = o.id AND ev.tipo = 'nota' AND ev.texto LIKE '%foi anulado%')
       FROM public.bmg_ocorrencias o WHERE o.id = v_oc));
  PERFORM pg_temp.ver('3x a anomalia aparece no meu dia como ocorrência', 'por_fazer|corretiva',
    (pg_temp.tarefa(pg_temp.dia(), 'ocorrencia', v_oc) ->> 'estado') || '|' || (pg_temp.tarefa(pg_temp.dia(), 'ocorrencia', v_oc) -> 'ocorrencia' ->> 'tipo'));

  -- ocorrências: o responsável atua sem .ver; noutras não
  SELECT edificio_id INTO v_ed FROM public.bmg_equipamentos WHERE id = e1;
  v_oc2 := (substr(pg_temp.como(v_u, format('SELECT public.bmg_criar_ocorrencia(%L::jsonb)::text',
              jsonb_build_object('organization_id', o_24, 'edificio_id', v_ed, 'titulo', 'Teste área técnico', 'tipo', 'pedido',
                                 'responsavel_pessoa_id', p_nuno))), 4))::uuid;
  v_oc3 := (substr(pg_temp.como(v_u, format('SELECT public.bmg_criar_ocorrencia(%L::jsonb)::text',
              jsonb_build_object('organization_id', o_24, 'edificio_id', v_ed, 'titulo', 'Teste do Carlos', 'tipo', 'pedido',
                                 'responsavel_pessoa_id', p_carlos))), 4))::uuid;
  PERFORM pg_temp.ver('3y ocorrência criada pela gestão (U)', 'true', (v_oc2 IS NOT NULL AND v_oc3 IS NOT NULL)::text);
  PERFORM pg_temp.ver('3z responsável: iniciar', 'OK|', pg_temp.como(v_n, format('SELECT public.bmg_mudar_estado_ocorrencia(%L, ''em_curso'')::text', v_oc2)));
  PERFORM pg_temp.ver('3aa responsável: nota', 'OK|', pg_temp.como(v_n, format('SELECT public.bmg_nota_ocorrencia(%L, ''a caminho'')::text', v_oc2)));
  PERFORM pg_temp.ver('3ab em curso no meu dia', 'em_curso', pg_temp.tarefa(pg_temp.dia(), 'ocorrencia', v_oc2) ->> 'estado');
  PERFORM pg_temp.ver('3ac responsável: concluir', 'OK|', pg_temp.como(v_n, format('SELECT public.bmg_mudar_estado_ocorrencia(%L, ''resolvida'', ''feito'')::text', v_oc2)));
  PERFORM pg_temp.ver('3ad concluída aparece como feita', 'feita', pg_temp.tarefa(pg_temp.dia(), 'ocorrencia', v_oc2) ->> 'estado');
  PERFORM pg_temp.ver('3ae reabrir sem editar → BMG002', 'ERRO|BMG002%', pg_temp.como(v_n, format('SELECT public.bmg_mudar_estado_ocorrencia(%L, ''aberta'')::text', v_oc2)));
  PERFORM pg_temp.ver('3af ocorrência de outro: estado → BMG002', 'ERRO|BMG002: Só pode%',
    pg_temp.como(v_n, format('SELECT public.bmg_mudar_estado_ocorrencia(%L, ''em_curso'')::text', v_oc3)));
  PERFORM pg_temp.ver('3ag ocorrência de outro: nota → BMG002', 'ERRO|BMG002: Só pode%',
    pg_temp.como(v_n, format('SELECT public.bmg_nota_ocorrencia(%L, ''x'')::text', v_oc3)));
  PERFORM pg_temp.ver('3ah ocorrência de outro: foto → BMG002', 'ERRO|BMG002: Só pode%',
    pg_temp.como(v_n, format('SELECT public.bmg_registar_foto_ocorrencia(%L::jsonb)::text',
                             jsonb_build_object('ocorrencia_id', v_oc3, 'caminho', 'oc/' || v_oc3 || '/' || gen_random_uuid() || '.jpg'))));
  PERFORM pg_temp.ver('3ai ocorrência de outro: material → BMG002', 'ERRO|BMG002: Só pode%',
    pg_temp.como(v_n, format('SELECT public.bmg_aplicar_material(%L, %L, %L, 1)::text', v_oc3, gen_random_uuid(), gen_random_uuid())));
  PERFORM pg_temp.ver('3aj própria: foto passa a permissão (falha só por não haver ficheiro)', 'ERRO|BMG077%',
    pg_temp.como(v_n, format('SELECT public.bmg_registar_foto_ocorrencia(%L::jsonb)::text',
                             jsonb_build_object('ocorrencia_id', v_oc, 'caminho', 'oc/' || v_oc || '/' || gen_random_uuid() || '.jpg'))));
  PERFORM pg_temp.ver('3ak corretiva sem estimativa → BMG010 (passa a permissão)', 'ERRO|BMG010%',
    pg_temp.como(v_n, format('SELECT public.bmg_mudar_estado_ocorrencia(%L, ''em_curso'')::text', v_oc)));
  PERFORM pg_temp.ver('3al gestão (U, editar) continua a atuar na de outro', 'OK|',
    pg_temp.como(v_u, format('SELECT public.bmg_nota_ocorrencia(%L, ''gestão'')::text', v_oc3)));

  -- ======================================================================================== 4. responsável BM24 (editar)
  PERFORM pg_temp.papel(o_24, 'responsavel_bm24');
  w := pg_temp.como(v_n, format('SELECT public.bmg_registar_manutencao_feita(''revisao'', %L)::text', e2));
  PERFORM pg_temp.ver('4a responsável regista a revisão do Carlos', 'OK|%registo_id%', w);
  v_reg := (substr(w, 4)::jsonb ->> 'registo_id')::uuid;
  PERFORM pg_temp.ver('4b pessoa do registo = a ficha da sessão na BM24 (Nuno)', p_nuno::text, (SELECT pessoa_id::text FROM public.bmg_manutencao_registos WHERE id = v_reg));
  UPDATE public.bmg_manutencao_registos SET registado_em = now() - interval '2 days', registado_por = v_u WHERE id = v_reg;
  PERFORM pg_temp.ver('4c com editar anula registo de outro e antigo', 'OK|%repostas%',
    pg_temp.como(v_n, format('SELECT public.bmg_anular_registo_manutencao(%L, ''gestão'')::text', v_reg)));
  PERFORM pg_temp.ver('4d responsável: atua em ocorrência de outro (tem ver/editar)', 'OK|',
    pg_temp.como(v_n, format('SELECT public.bmg_nota_ocorrencia(%L, ''resp'')::text', v_oc3)));
  -- técnico (só registar) não anula registo de outro nem com mais de 24 h
  PERFORM pg_temp.papel(o_24, 'tecnico_de_manutencao');
  w := pg_temp.como(v_n, format('SELECT public.bmg_registar_manutencao_feita(''revisao'', %L)::text', e1));
  v_reg := (substr(w, 4)::jsonb ->> 'registo_id')::uuid;
  UPDATE public.bmg_manutencao_registos SET registado_em = now() - interval '25 hours' WHERE id = v_reg;
  PERFORM pg_temp.ver('4e técnico: próprio com mais de 24 h → BMG002', 'ERRO|BMG002%',
    pg_temp.como(v_n, format('SELECT public.bmg_anular_registo_manutencao(%L, ''tarde'')::text', v_reg)));
  PERFORM pg_temp.ver('4f e já não aparece pode_anular', 'false', pg_temp.tarefa(pg_temp.dia(), 'revisao', e1) ->> 'pode_anular');

  -- ======================================================================================== 5. concierge (BMConcierge e BMGest)
  PERFORM pg_temp.papel(o_24, NULL);
  DELETE FROM public.pessoas_contas WHERE anew_user_id = v_na AND pessoa_id = p_nuno;
  PERFORM pg_temp.papel(o_conc, 'tecnico_de_concierge');
  INSERT INTO public.pessoas_contas (pessoa_id, organization_id, anew_user_id) VALUES (p_joa, o_conc, v_na);
  d := pg_temp.dia(v_hoje + 3);
  PERFORM pg_temp.ver('5a concierge: há turnos na semana', 'true', (SELECT (sum((s ->> 'n')::int) > 0)::text FROM jsonb_array_elements(d -> 'semana') s));
  PERFORM pg_temp.ver('5b permissões do técnico de concierge', 'true',
    ((d -> 'permissoes') = '{"concierge_registar": true, "limpeza_registar": false, "manutencao_registar": false, "ocorrencias_executar": true}'::jsonb)::text);
  SELECT pg_temp.dia(x.dia::date) INTO d FROM jsonb_array_elements(d -> 'semana') s, LATERAL (SELECT s ->> 'dia' AS dia) x
   WHERE (s ->> 'n')::int > 0 ORDER BY x.dia LIMIT 1;
  PERFORM pg_temp.ver('5c turnos do Joaquim, com hora e estado', 'true',
    (SELECT (count(*) > 0 AND bool_and(e ->> 'tipo' = 'turno' AND e ->> 'hora_inicio' ~ '^\d\d:\d\d$' AND e ->> 'estado' IN ('por_fazer', 'em_curso', 'feita')
             AND (SELECT t.pessoa_id FROM public.bmg_concierge_turnos t WHERE t.id = (e ->> 'ref_id')::uuid) = p_joa))::text
       FROM jsonb_array_elements(d -> 'tarefas') e));
  PERFORM pg_temp.ver('5d turno: morada e contactos são listas', 'true',
    (SELECT bool_and(jsonb_typeof(e -> 'contactos') = 'array' AND jsonb_typeof(e -> 'fotos') = 'array') ::text FROM jsonb_array_elements(d -> 'tarefas') e));
  PERFORM pg_temp.ver('5e concierge sem .ver: tabela dos turnos → 0', 'OK|0', pg_temp.como(v_n, 'SELECT count(*)::text FROM public.bmg_concierge_turnos'));
  PERFORM pg_temp.papel(o_conc, NULL);
  DELETE FROM public.pessoas_contas WHERE anew_user_id = v_na AND pessoa_id = p_joa;
  PERFORM pg_temp.papel(o_gest, 'concierge');
  PERFORM pg_temp.ver('5f concierge BMGest sem ficha → sem_conta', 'OK|{"sem_conta": true}', pg_temp.como(v_n, 'SELECT public.bmg_ler_meu_dia()::text'));
  PERFORM pg_temp.ver('5g concierge BMGest não cria ocorrências', 'ERRO|BMG002%',
    pg_temp.como(v_n, format('SELECT public.bmg_criar_ocorrencia(%L::jsonb)::text',
                             jsonb_build_object('organization_id', o_gest, 'edificio_id', v_ed, 'titulo', 'x'))));
  PERFORM pg_temp.papel(o_gest, NULL);

  -- ======================================================================================== 6. sem permissões de novo + regressão U
  PERFORM pg_temp.ver('6a sem permissões: registar manutenção → BMG002', 'ERRO|BMG002%',
    pg_temp.como(v_n, format('SELECT public.bmg_registar_manutencao_feita(''revisao'', %L)::text', e1)));
  PERFORM pg_temp.ver('6b sem permissões: limpeza feita → BMG002', 'ERRO|BMG002%', pg_temp.como(v_n, format('SELECT public.bmg_limpeza_feita(%L)::text', l1)));
  PERFORM pg_temp.ver('6c sem permissões: não lê registos de manutenção', 'OK|0', pg_temp.como(v_n, 'SELECT count(*)::text FROM public.bmg_manutencao_registos'));
  PERFORM pg_temp.ver('6d sem permissões: não lê a fotografia da Rosa', 'OK|0',
    pg_temp.como(v_n, format('SELECT count(*)::text FROM storage.objects WHERE bucket_id = ''bmg-fotos'' AND name = %L', v_foto)));
  PERFORM pg_temp.ver('6e U: ler_ocorrencias continua', 'OK|%', pg_temp.como(v_u, format('SELECT (public.bmg_ler_ocorrencias(%L) ->> ''total'')', o_24)));
  PERFORM pg_temp.ver('6f U: ler_agenda continua (não so_proprio)', 'OK|false', pg_temp.como(v_u, 'SELECT (public.bmg_ler_agenda(NULL, NULL) ->> ''so_proprio'')'));
  PERFORM pg_temp.ver('6g U: lê os registos de manutenção', 'OK|%', pg_temp.como(v_u, 'SELECT count(*)::text FROM public.bmg_manutencao_registos'));
END;
$t$;

SELECT json_build_object('falhas', (SELECT count(*) FROM r WHERE resultado <> 'ok'), 'ok', (SELECT count(*) FROM r WHERE resultado = 'ok'),
                         'linhas', (SELECT json_agg(n || ' | ' || caso || ' | ' || esperado || ' | ' || obtido || ' | ' || resultado ORDER BY n) FROM r)) AS resultado;

ROLLBACK;
