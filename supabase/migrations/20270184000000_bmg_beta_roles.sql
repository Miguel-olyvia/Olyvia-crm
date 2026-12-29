-- ==============================================================================
-- 20270184000000 — BMG Beta: as roles das empresas da BMG (29/12/2026)
-- ==============================================================================
-- Pedido: ao convidar um utilizador para a BMG Services não havia nenhuma role para escolher. As roles de 20270160030000 são do Grupo BMLar
-- (BMGest, BM24, BMClean de produção); as empresas Beta nunca tiveram as suas.
-- Cria 8 roles na BMG Services. A BMClean, a BM24, a BMConcierge e a BMInvest, por baixo dela, usam as mesmas: não se repetem.
--   administrador_bmg       tudo na empresa, incluindo utilizadores e salários (menos denúncias). Só se dá o que se tem: por isso tem todo o RH
--   direcao_bmg             vê toda a operação, a gestão e os prémios; não vê o salário de cada pessoa
--   comercial_bmg           pipeline, clientes, orçamentos e propostas
--   gestor_operacoes_bmg    clientes, pedidos, tarefas, agenda, fornecedores, inventário e o ponto da equipa
--   financeiro_bmg          cobranças, faturas e controlo de gestão
--   recursos_humanos_bmg    todo o RH, com salários (menos denúncias); pode dar acesso a técnicos, responsáveis, só ponto e RH
--   responsavel_equipa_bmg  a equipa de uma empresa: técnicos, agenda, ponto e férias a aprovar
--   tecnico_bmg             limpeza, manutenção ou front desk: o trabalho do dia, o ponto e as suas férias
-- Nenhuma assina contratos (can_sign_contracts = false). Ninguém fica associado a nada: isso faz-se no convite.
-- Uma permissão que não exista nesta base fica de fora e aparece no resultado, na coluna em_falta.
-- «Colaborador (só ponto)» (20270175000000) fica criado nas cinco empresas, para também se poder escolher ao criar o acesso.
-- SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- Desfazer (se ninguém as tiver): DELETE FROM public.anew_roles WHERE organization_id = <BMG Services Beta> AND code IN (as oito).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TEMP TABLE t_roles_bmg (ordem integer, code text, name text, description text, perms text[]) ON COMMIT DROP;

DO $roles$
DECLARE
  k_mae uuid;
  k_eu  constant text[] := ARRAY['hr.pessoas.view.own', 'hr.pessoas.documentos.view.own', 'hr.ausencias.view.own', 'hr.ausencias.pedir', 'hr.assiduidade.view.own', 'hr.assiduidade.picar'];
  k_ver constant text[] := ARRAY['bmg.edificios.ver', 'bmg.ocorrencias.ver', 'bmg.manutencao.ver', 'bmg.limpeza.ver', 'bmg.concierge.ver', 'bmg.fm.ver', 'bmg.contratos.ver', 'bmg.relatorio.ver'];
  k_tec  constant text[] := ARRAY['bmg.edificios.ver', 'bmg.ocorrencias.ver', 'bmg.ocorrencias.criar', 'bmg.manutencao.ver', 'bmg.limpeza.ver', 'bmg.limpeza.registar', 'bmg.concierge.ver', 'bmg.concierge.registar'];
  k_resp constant text[] := ARRAY['bmg.ocorrencias.editar', 'bmg.manutencao.editar', 'bmg.limpeza.editar', 'bmg.concierge.editar', 'hr.assiduidade.view', 'hr.assiduidade.equipa.view', 'hr.assiduidade.picar.outros', 'hr.ausencias.aprovar.chefia'];
  r     record;
  v_id  uuid;
  v_n   integer;
BEGIN
  SELECT count(*), (array_agg(o.id))[1] INTO v_n, k_mae FROM public.anew_organizations o
   WHERE o.name = 'BMG Services Beta' AND o.deleted_at IS NULL AND o.metadata ->> 'beta' = 'true';
  IF v_n <> 1 THEN RAISE EXCEPTION 'G1: esperava uma empresa «BMG Services Beta» e encontrei %.', v_n; END IF;
  INSERT INTO t_roles_bmg VALUES
    (1, 'administrador_bmg', 'Administrador', 'Vê e muda tudo na empresa: comercial, operação, RH com salários, gestão e utilizadores.',
     ARRAY(SELECT p.code FROM public.anew_permissions p
            WHERE p.code <> 'system.manage' AND p.code NOT LIKE 'platform.%' AND p.code NOT LIKE 'hr.denuncias.%')),
    (2, 'direcao_bmg', 'Direção', 'Vê toda a operação, o controlo de gestão e os prémios. Não vê o salário de cada pessoa.',
     k_eu || k_ver || ARRAY['dashboard.view', 'controlo_gestao.view', 'controlo_gestao.comissoes.gerir', 'pessoas.view', 'clients.view', 'services.view', 'products.view', 'inventory.view', 'suppliers.view',
       'bmg.comercial.ver', 'bmg.comercial.editar', 'bmg.comercial.autorizar_margem', 'bmg.custos.ver', 'bmg.faturacao.ver', 'bmg.faturacao.ver_grupo', 'hr.pessoas.view', 'hr.pessoas.colocacao.view',
       'hr.assiduidade.view', 'hr.ausencias.view', 'hr.ausencias.aprovar.chefia']),
    (3, 'comercial_bmg', 'Comercial', 'Pipeline, clientes, orçamentos, propostas e contratos.',
     k_eu || ARRAY['bmg.comercial.ver', 'bmg.comercial.editar', 'bmg.edificios.ver', 'bmg.contratos.ver', 'bmg.metodo.ver', 'pessoas.view', 'clients.view', 'services.view', 'products.view']),
    (4, 'gestor_operacoes_bmg', 'Gestor de operações', 'Clientes e edifícios, pedidos, tarefas, agenda, técnicos, fornecedores e inventário.',
     k_eu || k_ver || ARRAY['bmg.edificios.editar', 'bmg.ocorrencias.criar', 'bmg.ocorrencias.editar', 'bmg.ocorrencias.aprovar_estimativa', 'bmg.manutencao.editar', 'bmg.limpeza.editar', 'bmg.concierge.editar',
       'bmg.fm.editar', 'bmg.portal.gerir', 'bmg.relatorio.publicar', 'clients.view', 'services.view', 'products.view', 'inventory.view', 'suppliers.view', 'hr.assiduidade.view', 'hr.ausencias.view']),
    (5, 'financeiro_bmg', 'Financeiro', 'Cobranças, faturas no TOConline, contratos e controlo de gestão.',
     k_eu || ARRAY['bmg.edificios.ver', 'bmg.contratos.ver', 'bmg.contratos.editar', 'bmg.faturacao.ver', 'bmg.faturacao.editar', 'bmg.faturacao.ver_grupo', 'bmg.custos.ver', 'negocios.registar_fatura',
       'controlo_gestao.view', 'clients.view', 'services.view', 'suppliers.view']),
    (6, 'recursos_humanos_bmg', 'Recursos humanos', 'Todo o RH, com salários. Dá acesso a técnicos, a responsáveis de equipa e a colegas de RH.',
     ARRAY(SELECT p.code FROM public.anew_permissions p WHERE p.code LIKE 'hr.%' AND p.code NOT LIKE 'hr.denuncias.%') || k_tec || k_resp || ARRAY['users.view', 'users.create', 'users.manage_roles', 'roles.view']),
    (7, 'responsavel_equipa_bmg', 'Responsável de equipa', 'A equipa de uma empresa: técnicos, agenda, edifícios, ponto e aprovar férias.',
     k_eu || k_tec || k_resp),
    (8, 'tecnico_bmg', 'Técnico', 'Limpeza, manutenção ou front desk: o trabalho do dia, o ponto e as suas férias.',
     k_eu || k_tec);

  IF to_regprocedure('public.bmg_beta_ponto_papel(uuid)') IS NULL THEN RAISE EXCEPTION 'G3: falta correr primeiro o «BMG 41» (os acessos ao ponto).'; END IF;
  IF EXISTS (SELECT 1 FROM public.anew_roles x JOIN t_roles_bmg t ON t.code = x.code WHERE x.organization_id = k_mae AND x.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'G2: estas roles já existem na BMG Services. Não é preciso correr outra vez.';
  END IF;

  FOR r IN SELECT * FROM t_roles_bmg ORDER BY ordem LOOP
    INSERT INTO public.anew_roles (code, name, description, can_sign_contracts, organization_id, created_by)
    VALUES (r.code, r.name, r.description, false, k_mae, NULL) RETURNING id INTO v_id;
    INSERT INTO public.anew_role_permissions (role_id, permission_code, created_by)
    SELECT v_id, p.code, NULL::uuid FROM public.anew_permissions p WHERE p.code = ANY (r.perms);
  END LOOP;

  PERFORM public.bmg_beta_ponto_papel(o.id) FROM public.anew_organizations o
   WHERE o.deleted_at IS NULL AND (o.id = k_mae OR o.id IN (SELECT h.child_org_id FROM public.anew_hierarchy h WHERE h.parent_org_id = k_mae));

  SELECT count(*) INTO v_n FROM public.anew_roles x JOIN t_roles_bmg t ON t.code = x.code
   WHERE x.organization_id = k_mae AND x.deleted_at IS NULL AND x.status = 'active' AND x.is_system IS NOT TRUE
     AND EXISTS (SELECT 1 FROM public.anew_role_permissions rp WHERE rp.role_id = x.id);
  IF v_n <> 8 THEN RAISE EXCEPTION 'V1: ficaram % roles em vez de 8.', v_n; END IF;
  IF EXISTS (SELECT 1 FROM public.anew_role_permissions rp JOIN public.anew_roles x ON x.id = rp.role_id
              WHERE x.organization_id = k_mae AND rp.permission_code = 'hr.pessoas.retribuicao.view' AND x.code IN (SELECT code FROM t_roles_bmg) AND x.code NOT IN ('administrador_bmg', 'recursos_humanos_bmg')) THEN
    RAISE EXCEPTION 'V2: há uma role a mais com acesso aos salários.';
  END IF;
END;
$roles$;

-- o resultado que se vê no editor (a tabela temporária desaparece no COMMIT, por isso lê-se para outra da sessão)
DROP TABLE IF EXISTS pg_temp.roles_bmg_feitas;
CREATE TEMP TABLE roles_bmg_feitas AS
SELECT t.ordem, t.name AS role, (SELECT count(*) FROM public.anew_role_permissions rp JOIN public.anew_roles x ON x.id = rp.role_id
                                  WHERE x.organization_id = (SELECT o.id FROM public.anew_organizations o WHERE o.name = 'BMG Services Beta' AND o.deleted_at IS NULL AND o.metadata ->> 'beta' = 'true')
                                    AND x.code = t.code AND x.deleted_at IS NULL) AS permissoes,
       (SELECT string_agg(DISTINCT c, ', ') FROM unnest(t.perms) c WHERE NOT EXISTS (SELECT 1 FROM public.anew_permissions p WHERE p.code = c)) AS em_falta
  FROM t_roles_bmg t;
COMMIT;

SELECT role, permissoes, em_falta FROM roles_bmg_feitas ORDER BY ordem;
