-- ==============================================================================
-- DEMO-f2b.sql — rascunho de DEMONSTRAÇÃO do questionário das leads (versão 2, por validar)
-- ==============================================================================
-- Base: só RH (uetjghdkwbywbftedtth), via vault/auditoria-permissoes/rhq.ps1. NUNCA a principal.
-- Depende de 20270163100000–120000. Escrito pelas PRÓPRIAS RPC, como o administrador de sistema mais antigo da BMGest
-- (o autor de DEMO-f2.sql), personificado. Fica em RASCUNHO: não muda nenhuma lead (só uma versão validada entra em vigor).
-- O que mostra no ecrã da Direção:
--  · ICP com uma 6.ª pergunta («Tem orçamento aprovado para o serviço») que conta para o gate;
--  · na Limpeza · operação, uma pergunta condicional («Lavagens da garagem por ano», só com garagem preenchida);
--  · no Concierge, uma escolha múltipla informativa («Serviços pedidos ao concierge»);
--  · ajuda nova numa pergunta do SQL.
-- Marca demo = true na versão, secções, linhas e perguntas (à parte, sem RPC). Remoção: f2/APAGAR-demo-f2.sql (versões demo).
-- ==============================================================================
BEGIN;

DO $demo$
DECLARE
  v_org uuid;
  v_actor uuid;
  v uuid;
  j jsonb;
BEGIN
  IF to_regclass('public.bmg_quest_versoes') IS NULL THEN RAISE EXCEPTION 'D1: a F2b não está aplicada.'; END IF;
  SELECT o.id INTO STRICT v_org FROM public.anew_organizations o JOIN public.org_perfil p ON p.organization_id = o.id
   WHERE o.name ILIKE 'BMGest,%' AND o.deleted_at IS NULL AND p.tipo_negocio = 'gestao_fm';
  IF EXISTS (SELECT 1 FROM public.bmg_quest_versoes WHERE organization_id = v_org AND estado = 'rascunho') THEN
    RAISE EXCEPTION 'D2: já há um rascunho do questionário (demo ou não): não lhe mexo.';
  END IF;
  SELECT u.auth_user_id INTO STRICT v_actor FROM public.anew_users u JOIN public.anew_memberships m ON m.user_id = u.id
    JOIN public.anew_roles ro ON ro.id = m.role_id
   WHERE m.organization_id = v_org AND m.status = 'active' AND ro.code = 'system_admin' AND u.deleted_at IS NULL
   ORDER BY u.created_at, u.id LIMIT 1;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', v_actor, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  v := public.bmg_quest_criar_rascunho(v_org, NULL,
         '[DEMO] Rascunho de teste: 6.ª pergunta no ICP, lavagens da garagem (condicional) e serviços do concierge. Não validar.');
  j := public.bmg_quest_guardar_pergunta(v, jsonb_build_object(
         'seccao_id', (SELECT id FROM public.bmg_quest_seccoes WHERE versao_id = v AND chave = 'icp'),
         'chave', 'orcamento', 'rotulo', 'Tem orçamento aprovado para o serviço', 'tipo', 'sim_nao', 'papel_gate', 'icp',
         'ajuda', '[DEMO] Pergunta de teste.'));
  j := public.bmg_quest_guardar_pergunta(v, jsonb_build_object(
         'seccao_id', (SELECT id FROM public.bmg_quest_seccoes WHERE versao_id = v AND chave = 'limpeza_operacao'),
         'chave', 'oper_lavagens', 'rotulo', 'Lavagens da garagem por ano', 'tipo', 'numero', 'unidade', 'vezes/ano',
         'minimo', 0, 'maximo', 52, 'decimais', 0, 'papel_gate', 'ficha',
         'visivel_se', jsonb_build_object('pergunta', 'oper_garagem', 'op', 'preenchida'),
         'ajuda', '[DEMO] Só aparece com a garagem preenchida.'));
  j := public.bmg_quest_guardar_pergunta(v, jsonb_build_object(
         'seccao_id', (SELECT id FROM public.bmg_quest_seccoes WHERE versao_id = v AND chave = 'concierge'),
         'chave', 'conc_servicos', 'rotulo', 'Serviços pedidos ao concierge', 'tipo', 'escolha_multipla',
         'opcoes', '[{"valor": "rececao", "rotulo": "Receção de visitas"}, {"valor": "correio", "rotulo": "Correio e encomendas"},
                    {"valor": "chaves", "rotulo": "Gestão de chaves"}, {"valor": "rondas", "rotulo": "Rondas"}]'::jsonb,
         'ajuda', '[DEMO] Informativa: não conta para a ficha.'));
  j := public.bmg_quest_guardar_pergunta(v, jsonb_build_object(
         'id', (SELECT id FROM public.bmg_quest_perguntas WHERE versao_id = v AND chave = 'decisor'),
         'ajuda', '[DEMO] Nome e cargo de quem assina.'));
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '', true);
  IF jsonb_array_length(public.bmg_quest_validacao(v)) > 0 THEN
    RAISE EXCEPTION 'D3: o rascunho de demonstração tem problemas: %', public.bmg_quest_validacao(v);
  END IF;

  UPDATE public.bmg_quest_versoes SET demo = true WHERE id = v;
  UPDATE public.bmg_quest_seccoes SET demo = true WHERE versao_id = v;
  UPDATE public.bmg_quest_linhas SET demo = true WHERE versao_id = v;
  UPDATE public.bmg_quest_perguntas SET demo = true WHERE versao_id = v;
  RAISE NOTICE 'rascunho [DEMO] do questionário: versão % (%), % perguntas', (SELECT versao FROM public.bmg_quest_versoes WHERE id = v), v,
    (SELECT count(*) FROM public.bmg_quest_perguntas WHERE versao_id = v);
END;
$demo$;

COMMIT;
