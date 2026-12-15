-- ==============================================================================
-- 20270160010000 — BMG-Services, Fase 0: permissões bmg.* (catálogo) e atribuição só a papéis exclusivos das empresas BMG
-- ==============================================================================
-- Plano: vault/olyvia-edificios/plano-implementacao-rh-pessoas.md (Fase 0); chaves de modelo-dados-bmg.md secção 5
-- (+ bmg.faturacao.ver_grupo, secção 9.2). RASCUNHO (15/12/2026): ainda não aprovado.
--
-- 1. 33 chaves bmg.* em anew_permissions, categoria 'bmg' (ON CONFLICT DO NOTHING; nenhuma chave existente muda).
-- 2. Atribuição em anew_role_permissions. Lido na base RH a 15/12: TODOS os papéis não-sistema usados nas 4 empresas BMG
--    pertencem ao Grupo BMLar, e vários deles (comercial, assistente_comercial, financeiro, purchase_technician,
--    gestor_de_obra, supervisor_de_obra, tecnico_de_obra) são TAMBÉM usados em associações da Mudelar. Como as permissões
--    valem para a conta inteira (get_user_context) e has_anew_permission_in_org olha só para o papel da associação, dar
--    bmg.* a esses papéis dava bmg.* a utilizadores da Mudelar. Por isso:
--      · papéis-alvo = códigos org_admin e org_editor cuja organization_id está na árvore do Grupo BMLar;
--      · ABORTA se algum papel-alvo for de sistema (organization_id nulo / is_system), estiver apagado, for de uma
--        organização fora da árvore (Mudelar incluída), ou tiver QUALQUER associação (de qualquer estado) numa organização
--        fora da árvore;
--      · os papéis partilhados com a Mudelar não recebem nada (ficam listados num NOTICE).
--    org_admin: todas as chaves. org_editor: todas menos as de Direção/custos (bmg.custos.ver, bmg.metodo.validar,
--    bmg.comercial.autorizar_margem, bmg.faturacao.ver_grupo) — o mesmo corte que hoje separa org_admin (tem
--    quotes.view_costs) de org_editor (não tem).
-- 3. Contratos só de leitura na BM24 e na BMClean: bmg.contratos.editar só vai para papéis SEM nenhuma associação na BM24 ou
--    na BMClean (o papel vale em todas as organizações onde é usado). Hoje org_admin e org_editor são usados na BM24/BMClean,
--    por isso NINGUÉM recebe bmg.contratos.editar por esta migração (fica para papéis próprios da BMGest, a decidir).
--    As RPC de escrita de contratos (Fase 3) devem também recusar na BM24/BMClean (org_perfil.tipo_negocio).
-- Os papéis globais (super_admin / system_admin) NÃO recebem nada; o administrador de sistema passa pelas políticas.
-- Reversão: DELETE FROM anew_role_permissions WHERE permission_code LIKE 'bmg.%';
--           DELETE FROM anew_permissions WHERE code LIKE 'bmg.%';
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.anew_permissions') IS NULL OR to_regclass('public.anew_role_permissions') IS NULL
     OR to_regclass('public.anew_roles') IS NULL OR to_regclass('public.anew_hierarchy') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam as tabelas de permissões/hierarquia.';
  END IF;
  IF to_regclass('public.org_modulos') IS NULL THEN
    RAISE EXCEPTION 'G1: falta 20270160000000 (org_perfil/org_modulos).';
  END IF;
  IF EXISTS (SELECT 1 FROM public.anew_permissions WHERE code LIKE 'bmg.%') THEN
    RAISE EXCEPTION 'G2: já há permissões bmg.* (migração já aplicada?).';
  END IF;
  IF EXISTS (SELECT 1 FROM public.anew_role_permissions WHERE permission_code LIKE 'bmg.%') THEN
    RAISE EXCEPTION 'G2: já há atribuições bmg.*.';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. Catálogo
-- ==============================================================================
INSERT INTO public.anew_permissions
  (code, name, description, category, parent_code, display_order, is_dangerous, scope, supports_scope)
VALUES
  ('bmg.edificios.ver',                     'BMG: ver edifícios',                    'Ver a carteira de edifícios, a ficha, os espaços e a maquete da empresa.', 'bmg', NULL, 900, false, 'organization', false),
  ('bmg.edificios.editar',                  'BMG: editar edifícios',                 'Criar e alterar edifícios, espaços e dados do edifício.', 'bmg', 'bmg.edificios.ver', 901, false, 'organization', false),
  ('bmg.ocorrencias.ver',                   'BMG: ver ocorrências',                  'Ver as ocorrências da empresa.', 'bmg', NULL, 902, false, 'organization', false),
  ('bmg.ocorrencias.criar',                 'BMG: criar ocorrências',                'Abrir ocorrências.', 'bmg', 'bmg.ocorrencias.ver', 903, false, 'organization', false),
  ('bmg.ocorrencias.editar',                'BMG: editar ocorrências',               'Atribuir, mudar o estado, registar material e fechar ocorrências.', 'bmg', 'bmg.ocorrencias.ver', 904, false, 'organization', false),
  ('bmg.ocorrencias.aprovar_estimativa',    'BMG: registar aprovação de estimativa', 'Registar que o cliente aprovou a estimativa de uma corretiva.', 'bmg', 'bmg.ocorrencias.ver', 905, false, 'organization', false),
  ('bmg.ocorrencias.ver_grupo_edificio',    'BMG: ver ocorrências do edifício gerido', 'O FM vê as ocorrências das outras empresas do grupo nos edifícios que gere.', 'bmg', 'bmg.ocorrencias.ver', 906, false, 'organization', false),
  ('bmg.manutencao.ver',                    'BMG: ver manutenção',                   'Ver planos de manutenção, equipamentos e inspeções.', 'bmg', NULL, 907, false, 'organization', false),
  ('bmg.manutencao.editar',                 'BMG: editar manutenção',                'Alterar planos de manutenção, equipamentos e inspeções.', 'bmg', 'bmg.manutencao.ver', 908, false, 'organization', false),
  ('bmg.limpeza.ver',                       'BMG: ver limpeza',                      'Ver planos e registos de limpeza.', 'bmg', NULL, 909, false, 'organization', false),
  ('bmg.limpeza.editar',                    'BMG: editar limpeza',                   'Alterar planos de limpeza.', 'bmg', 'bmg.limpeza.ver', 910, false, 'organization', false),
  ('bmg.limpeza.registar',                  'BMG: registar limpeza',                 'Registar a execução da limpeza.', 'bmg', 'bmg.limpeza.ver', 911, false, 'organization', false),
  ('bmg.concierge.ver',                     'BMG: ver concierge',                    'Ver turnos, portaria e livro do concierge (linha de serviço da BMGest).', 'bmg', NULL, 912, false, 'organization', false),
  ('bmg.concierge.editar',                  'BMG: editar concierge',                 'Alterar turnos e configuração do concierge.', 'bmg', 'bmg.concierge.ver', 913, false, 'organization', false),
  ('bmg.concierge.registar',                'BMG: registar no concierge',            'Registar no livro da portaria e visitas.', 'bmg', 'bmg.concierge.ver', 914, false, 'organization', false),
  ('bmg.fm.ver',                            'BMG: ver gestão FM',                    'Ver o backlog e a gestão de facility management.', 'bmg', NULL, 915, false, 'organization', false),
  ('bmg.fm.editar',                         'BMG: editar gestão FM',                 'Alterar o backlog FM.', 'bmg', 'bmg.fm.ver', 916, false, 'organization', false),
  ('bmg.fm.avaliacao',                      'BMG: avaliação FM',                     'Fazer a avaliação periódica (3 meses) do edifício.', 'bmg', 'bmg.fm.ver', 917, false, 'organization', false),
  ('bmg.comercial.ver',                     'BMG: ver comercial',                    'Ver oportunidades, levantamentos e orçamentos BMG.', 'bmg', NULL, 918, false, 'organization', false),
  ('bmg.comercial.editar',                  'BMG: editar comercial',                 'Trabalhar oportunidades, levantamentos e orçamentos BMG.', 'bmg', 'bmg.comercial.ver', 919, false, 'organization', false),
  ('bmg.comercial.autorizar_margem',        'BMG: autorizar margem abaixo do piso',  'Autorizar uma proposta com margem abaixo do piso.', 'bmg', 'bmg.comercial.ver', 920, true, 'organization', false),
  ('bmg.metodo.ver',                        'BMG: ver Método BMG',                   'Ver os parâmetros do Método BMG.', 'bmg', NULL, 921, false, 'organization', false),
  ('bmg.metodo.editar',                     'BMG: editar Método BMG',                'Preparar uma nova versão dos parâmetros do Método BMG.', 'bmg', 'bmg.metodo.ver', 922, false, 'organization', false),
  ('bmg.metodo.validar',                    'BMG: validar Método BMG',               'Validar uma versão do Método BMG (Direção).', 'bmg', 'bmg.metodo.ver', 923, true, 'organization', false),
  ('bmg.contratos.ver',                     'BMG: ver contratos',                    'Ver os contratos-avença da empresa.', 'bmg', NULL, 924, false, 'organization', false),
  ('bmg.contratos.editar',                  'BMG: editar contratos',                 'Criar, renovar, atualizar e denunciar contratos-avença.', 'bmg', 'bmg.contratos.ver', 925, false, 'organization', false),
  ('bmg.faturacao.ver',                     'BMG: ver faturação',                    'Ver a faturação mensal e os extras da empresa.', 'bmg', NULL, 926, false, 'organization', false),
  ('bmg.faturacao.editar',                  'BMG: editar faturação',                 'Gerar a faturação mensal e lançar extras.', 'bmg', 'bmg.faturacao.ver', 927, false, 'organization', false),
  ('bmg.faturacao.ver_grupo',               'BMG: ver faturação do grupo',           'A BMGest vê contratos e faturas de todas as empresas do grupo.', 'bmg', 'bmg.faturacao.ver', 928, true, 'organization', false),
  ('bmg.custos.ver',                        'BMG: ver custos e margens',             'Ver custos, margens, custo de visita e faturas de fornecedor.', 'bmg', NULL, 929, true, 'organization', false),
  ('bmg.relatorio.ver',                     'BMG: ver relatório mensal',             'Ver o relatório mensal do edifício.', 'bmg', NULL, 930, false, 'organization', false),
  ('bmg.relatorio.publicar',                'BMG: publicar relatório mensal',        'Publicar o relatório mensal para o cliente.', 'bmg', 'bmg.relatorio.ver', 931, false, 'organization', false),
  ('bmg.portal.gerir',                      'BMG: gerir portal do cliente',          'Dar e retirar acessos ao portal do cliente e escolher o que se publica.', 'bmg', NULL, 932, false, 'organization', false)
ON CONFLICT (code) DO NOTHING;

-- ==============================================================================
-- 2. Atribuição
-- ==============================================================================
DO $conceder$
DECLARE
  v_grupo    uuid;
  v_mudelar  uuid;
  v_arvore   uuid[];
  v_filhas   uuid[];          -- BM24 e BMClean: contratos só de leitura
  v_n        integer;
  v_r        record;
  k_direcao  constant text[] := ARRAY['bmg.custos.ver', 'bmg.metodo.validar', 'bmg.comercial.autorizar_margem', 'bmg.faturacao.ver_grupo'];
  v_partilhados text;
BEGIN
  -- a raiz: Grupo BMLar, holding, sem pai, não apagada
  SELECT count(*) INTO v_n FROM public.anew_organizations o
   WHERE o.name = 'Grupo BMLar' AND o.type = 'holding' AND o.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.anew_hierarchy h WHERE h.child_org_id = o.id);
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'A1: % organizações «Grupo BMLar» holding de topo (esperado 1).', v_n;
  END IF;
  SELECT o.id INTO v_grupo FROM public.anew_organizations o
   WHERE o.name = 'Grupo BMLar' AND o.type = 'holding' AND o.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.anew_hierarchy h WHERE h.child_org_id = o.id);

  WITH RECURSIVE arv AS (
    SELECT v_grupo AS id
    UNION
    SELECT h.child_org_id FROM public.anew_hierarchy h JOIN arv a ON a.id = h.parent_org_id
  )
  SELECT array_agg(id) INTO v_arvore FROM arv;

  SELECT count(*) INTO v_n FROM public.anew_organizations o WHERE o.name = 'Mudelar';
  IF v_n <> 1 THEN
    RAISE EXCEPTION 'A2: % organizações «Mudelar» (esperado 1).', v_n;
  END IF;
  SELECT o.id INTO v_mudelar FROM public.anew_organizations o WHERE o.name = 'Mudelar';
  IF v_mudelar = ANY (v_arvore) THEN
    RAISE EXCEPTION 'A3: a Mudelar está na árvore do Grupo BMLar.';
  END IF;
  IF array_length(v_arvore, 1) <> 4 THEN
    RAISE EXCEPTION 'A4: a árvore do Grupo BMLar tem % organizações (esperado 4).', array_length(v_arvore, 1);
  END IF;

  SELECT array_agg(o.id) INTO v_filhas FROM public.anew_organizations o
   WHERE o.id = ANY (v_arvore) AND (o.name ILIKE 'BM24%' OR o.name ILIKE 'BMClean%');
  IF coalesce(array_length(v_filhas, 1), 0) <> 2 THEN
    RAISE EXCEPTION 'A5: BM24/BMClean não encontradas na árvore (%).', coalesce(array_length(v_filhas, 1), 0);
  END IF;

  -- papéis-alvo
  CREATE TEMP TABLE t_bmg_alvos ON COMMIT DROP AS
  SELECT r.id, r.code, r.organization_id, r.is_system, r.deleted_at,
         EXISTS (SELECT 1 FROM public.anew_memberships m WHERE m.role_id = r.id AND NOT (m.organization_id = ANY (v_arvore))) AS fora,
         EXISTS (SELECT 1 FROM public.anew_memberships m WHERE m.role_id = r.id AND m.organization_id = ANY (v_filhas))      AS nas_filhas
    FROM public.anew_roles r
   WHERE r.code IN ('org_admin', 'org_editor')
     AND r.organization_id = ANY (v_arvore)
     AND r.deleted_at IS NULL;

  SELECT count(*) INTO v_n FROM t_bmg_alvos;
  IF v_n = 0 THEN
    RAISE EXCEPTION 'A6: nenhum papel org_admin/org_editor na árvore do Grupo BMLar.';
  END IF;
  FOR v_r IN SELECT * FROM t_bmg_alvos LOOP
    IF v_r.organization_id IS NULL OR v_r.is_system IS TRUE THEN
      RAISE EXCEPTION 'A7: o papel % (%) é de sistema.', v_r.code, v_r.id;
    END IF;
    IF v_r.organization_id = v_mudelar OR NOT (v_r.organization_id = ANY (v_arvore)) THEN
      RAISE EXCEPTION 'A8: o papel % (%) não é da árvore do Grupo BMLar.', v_r.code, v_r.id;
    END IF;
    IF v_r.fora THEN
      RAISE EXCEPTION 'A9: o papel % (%) tem associações fora do Grupo BMLar (ex.: Mudelar): dar-lhe bmg.* passava para lá.', v_r.code, v_r.id;
    END IF;
  END LOOP;

  -- informação: os papéis do Grupo que ficam sem bmg.* por serem partilhados com organizações de fora
  SELECT string_agg(DISTINCT r.code, ', ' ORDER BY r.code) INTO v_partilhados
    FROM public.anew_roles r
   WHERE r.organization_id = ANY (v_arvore) AND r.deleted_at IS NULL
     AND EXISTS (SELECT 1 FROM public.anew_memberships m WHERE m.role_id = r.id AND NOT (m.organization_id = ANY (v_arvore)));
  RAISE NOTICE 'bmg.*: papéis do Grupo partilhados com organizações de fora, sem atribuição: %', coalesce(v_partilhados, '(nenhum)');

  INSERT INTO public.anew_role_permissions (role_id, permission_code, created_by)
  SELECT a.id, p.code, NULL::uuid
    FROM t_bmg_alvos a
    CROSS JOIN public.anew_permissions p
   WHERE p.code LIKE 'bmg.%'
     AND (a.code = 'org_admin' OR NOT (p.code = ANY (k_direcao)))
     AND (p.code <> 'bmg.contratos.editar' OR NOT a.nas_filhas)
  ON CONFLICT (role_id, permission_code) DO NOTHING;

  -- ==========================================================================
  -- Verificação final
  -- ==========================================================================
  SELECT count(*) INTO v_n FROM public.anew_permissions WHERE code LIKE 'bmg.%';
  IF v_n <> 33 THEN
    RAISE EXCEPTION 'V1: % chaves bmg.* (esperado 33).', v_n;
  END IF;
  -- nenhum papel de sistema nem de fora da árvore tem bmg.*
  IF EXISTS (SELECT 1 FROM public.anew_role_permissions rp JOIN public.anew_roles r ON r.id = rp.role_id
              WHERE rp.permission_code LIKE 'bmg.%'
                AND (r.organization_id IS NULL OR r.is_system IS TRUE OR NOT (r.organization_id = ANY (v_arvore)))) THEN
    RAISE EXCEPTION 'V2: bmg.* num papel de sistema ou de fora do Grupo BMLar.';
  END IF;
  -- nenhuma associação fora da árvore (Mudelar incluída) dá bmg.*
  IF EXISTS (SELECT 1 FROM public.anew_role_permissions rp JOIN public.anew_memberships m ON m.role_id = rp.role_id
              WHERE rp.permission_code LIKE 'bmg.%' AND NOT (m.organization_id = ANY (v_arvore))) THEN
    RAISE EXCEPTION 'V3: bmg.* chegaria a uma associação fora do Grupo BMLar.';
  END IF;
  -- contratos só de leitura na BM24/BMClean
  IF EXISTS (SELECT 1 FROM public.anew_role_permissions rp JOIN public.anew_memberships m ON m.role_id = rp.role_id
              WHERE rp.permission_code = 'bmg.contratos.editar' AND m.organization_id = ANY (v_filhas)) THEN
    RAISE EXCEPTION 'V4: bmg.contratos.editar chegaria à BM24/BMClean.';
  END IF;
END;
$conceder$;

COMMIT;
