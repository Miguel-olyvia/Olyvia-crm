-- =============================================================================
-- TESTE-bmg-fase0.sql — prova das 3 migrações da Fase 0 BMG (rascunhos em supabase/rascunhos/):
--   NOVO-20270160000000_bmg_org_perfil_modulos.sql
--   NOVO-20270160010000_bmg_permissoes.sql
--   NOVO-20270160020000_bmg_semente_grupo.sql
--   NOVO-20270160030000_bmg_papeis.sql
-- Só base de RH (uetjghdkwbywbftedtth), via vault/auditoria-permissoes/rhq.ps1. NUNCA a principal.
--
-- Este ficheiro tem só as verificações. Corre numa só transação, montada por TESTE-bmg-fase0.correr.sh:
--   BEGIN;
--   <os 4 rascunhos SEM as linhas «BEGIN;» e «COMMIT;»>
--   <este ficheiro>
--   ROLLBACK;
-- (o script confirma que não sobra nenhum COMMIT antes de enviar). A última instrução antes do ROLLBACK é o SELECT do
-- veredicto, que é o que o rhq.ps1 devolve. Nada fica gravado.
--
-- Contas (só ids; papéis lidos a 15/12/2026):
--   U_BMG  5f221a98-…  assistente_comercial na BMGest, no Grupo e na Mudelar (não-sistema; NÃO é membro da BM24)
--   U_MUD  38519017-…  comercial, só Mudelar
--   U_NAO  7cd43c7d-…  só nike (fora das duas árvores)
--   U_SYS  52b339f5-…  system_admin global; NÃO é membro da BM24
-- =============================================================================

CREATE TEMP TABLE t_res (n serial, caso text, ok boolean, detalhe text) ON COMMIT DROP;

-- Corre um SELECT de um valor como authenticated com o sub dado (NULL = sem utilizador) e devolve-o em texto.
CREATE FUNCTION pg_temp.t_como(p_uid uuid, p_sql text) RETURNS text
LANGUAGE plpgsql AS $f$
DECLARE v text;
BEGIN
  PERFORM set_config('request.jwt.claims',
    CASE WHEN p_uid IS NULL THEN '{"role":"authenticated"}' ELSE json_build_object('sub', p_uid, 'role', 'authenticated')::text END, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  BEGIN
    EXECUTE p_sql INTO v;
  EXCEPTION WHEN OTHERS THEN
    v := 'ERRO: ' || SQLERRM;
  END;
  EXECUTE 'RESET ROLE';
  PERFORM set_config('request.jwt.claims', '', true);
  RETURN v;
END;
$f$;

CREATE FUNCTION pg_temp.t_ok(p_ok boolean, p_caso text, p_detalhe text DEFAULT NULL) RETURNS void
LANGUAGE sql AS $f$ INSERT INTO t_res (caso, ok, detalhe) VALUES (p_caso, coalesce(p_ok, false), p_detalhe) $f$;

DO $teste$
DECLARE
  k_bmg constant uuid := '5f221a98-9589-4851-b984-2fd4712cf824';
  k_mud constant uuid := '38519017-6ac9-4712-a80a-300a70e9d4e8';
  k_nao constant uuid := '7cd43c7d-e7ab-4a4f-81ba-e43fc3830573';
  k_sys constant uuid := '52b339f5-e272-4454-8da0-879efc0f8fd5';
  k_neutro constant jsonb := '{"tema":null,"cor_acento":null,"tipo_negocio":null,"modulos":{}}';
  v_grupo uuid; v_bmgest uuid; v_bm24 uuid; v_bmclean uuid; v_mudelar uuid;
  v_txt text; v_j jsonb; v_n int;
BEGIN
  SELECT id INTO v_grupo   FROM public.anew_organizations WHERE name = 'Grupo BMLar';
  SELECT id INTO v_bmgest  FROM public.anew_organizations WHERE name ILIKE 'BMGest,%';
  SELECT id INTO v_bm24    FROM public.anew_organizations WHERE name ILIKE 'BM24,%';
  SELECT id INTO v_bmclean FROM public.anew_organizations WHERE name ILIKE 'BMClean,%';
  SELECT id INTO v_mudelar FROM public.anew_organizations WHERE name = 'Mudelar';

  -- ---------------------------------------------------------------- 0. pressupostos das contas
  PERFORM pg_temp.t_ok(public.is_system_admin_user(k_sys) AND NOT public.is_system_admin_user(k_bmg)
                       AND NOT public.is_system_admin_user(k_mud) AND NOT public.is_system_admin_user(k_nao),
                       '00 contas: só U_SYS é administrador de sistema');
  PERFORM pg_temp.t_ok(
    EXISTS (SELECT 1 FROM public.anew_users u JOIN public.anew_memberships m ON m.user_id = u.id
             WHERE u.auth_user_id = k_bmg AND m.organization_id = v_bmgest AND m.status = 'active' AND NOT m.role_is_client)
    AND NOT EXISTS (SELECT 1 FROM public.anew_users u JOIN public.anew_memberships m ON m.user_id = u.id
             WHERE u.auth_user_id IN (k_bmg, k_sys) AND m.organization_id = v_bm24)
    AND NOT EXISTS (SELECT 1 FROM public.anew_users u JOIN public.anew_memberships m ON m.user_id = u.id
             WHERE u.auth_user_id = k_mud AND m.organization_id <> v_mudelar),
    '00 contas: U_BMG membro da BMGest; U_BMG e U_SYS fora da BM24; U_MUD só Mudelar');

  -- ---------------------------------------------------------------- 1. linhas das 4 empresas
  PERFORM pg_temp.t_ok(
    (SELECT count(*) FROM public.org_perfil) = 4
    AND EXISTS (SELECT 1 FROM public.org_perfil WHERE organization_id = v_grupo   AND tipo_negocio = 'holding'    AND tema = 'bmg' AND cor_acento IS NULL)
    AND EXISTS (SELECT 1 FROM public.org_perfil WHERE organization_id = v_bmgest  AND tipo_negocio = 'gestao_fm'  AND tema = 'bmg' AND cor_acento IS NULL)
    AND EXISTS (SELECT 1 FROM public.org_perfil WHERE organization_id = v_bm24    AND tipo_negocio = 'manutencao' AND tema = 'bmg' AND cor_acento = '#3FA9F5')
    AND EXISTS (SELECT 1 FROM public.org_perfil WHERE organization_id = v_bmclean AND tipo_negocio = 'limpeza'    AND tema = 'bmg' AND cor_acento = '#2FC6A0'),
    '01 org_perfil: 4 linhas certas');
  SELECT count(*) INTO v_n FROM public.org_modulos;
  PERFORM pg_temp.t_ok(v_n = 140 AND (SELECT count(DISTINCT organization_id) FROM public.org_modulos) = 4,
    '01 org_modulos: 140 linhas em 4 empresas', v_n::text);
  SELECT string_agg(format('%s:%s', CASE organization_id WHEN v_grupo THEN 'grupo' WHEN v_bmgest THEN 'bmgest' WHEN v_bm24 THEN 'bm24' ELSE 'bmclean' END, modulo), ' ' ORDER BY modulo, organization_id)
    INTO v_txt FROM public.org_modulos WHERE ativo AND modulo IN ('frota', 'organizations', 'dashboard');
  PERFORM pg_temp.t_ok(
        public.org_modulo_ativo(v_bm24, 'frota') AND NOT public.org_modulo_ativo(v_bmclean, 'frota')
    AND NOT public.org_modulo_ativo(v_bmgest, 'frota')
    AND public.org_modulo_ativo(v_bmgest, 'inventory') AND public.org_modulo_ativo(v_bm24, 'inventory') AND public.org_modulo_ativo(v_bmclean, 'inventory')
    AND NOT public.org_modulo_ativo(v_grupo, 'operacao') AND NOT public.org_modulo_ativo(v_bmgest, 'equipas-obra') AND NOT public.org_modulo_ativo(v_bm24, 'tecnicos')
    AND public.org_modulo_ativo(v_bmgest, 'bmg_metodo') AND public.org_modulo_ativo(v_grupo, 'bmg_portal')
    AND public.org_modulo_ativo(v_bm24, 'bmg_edificios') AND public.org_modulo_ativo(v_bmclean, 'bmg_contratos')
    AND NOT public.org_modulo_ativo(v_bm24, 'bmg_comercial') AND NOT public.org_modulo_ativo(v_bmclean, 'bmg_faturacao')
    AND NOT public.org_modulo_ativo(v_bm24, 'bmg_portal') AND NOT public.org_modulo_ativo(v_bmclean, 'bmg_metodo'),
    '01 módulos por empresa (frota, inventário, obra, bmg_*)', v_txt);

  SELECT string_agg(format('%s@%s=%s', m.modulo, left(o.name, 6), m.ativo), ' ' ORDER BY m.modulo, o.name) INTO v_txt
    FROM public.org_modulos m JOIN public.anew_organizations o ON o.id = m.organization_id
   WHERE m.modulo IN ('negocios','orcamentos','propostas','venda-direta','contratos-cliente','encomendas-cliente',
                      'modelos-contrato','modelos-orcamento','modelos-proposta') AND m.ativo;
  PERFORM pg_temp.t_ok(
    (SELECT count(*) FROM public.org_modulos WHERE NOT ativo AND modulo IN ('negocios','orcamentos','propostas','venda-direta',
       'contratos-cliente','encomendas-cliente','modelos-contrato','modelos-orcamento','modelos-proposta')) = 36
    AND NOT public.org_modulo_ativo(v_bmgest, 'negocios') AND NOT public.org_modulo_ativo(v_grupo, 'venda-direta')
    AND NOT public.org_modulo_ativo(v_bm24, 'encomendas-cliente') AND NOT public.org_modulo_ativo(v_bmclean, 'modelos-proposta')
    AND public.org_modulo_ativo(v_mudelar, 'negocios') AND public.org_modulo_ativo(v_mudelar, 'modelos-orcamento'),
    '01 itens com chave própria: 9 x 4 desligados nas BMG; na Mudelar ligados (sem linha)', v_txt);
  PERFORM pg_temp.t_ok((SELECT count(*) FROM public.org_modulos WHERE modulo = 'rh-exemplo-eu' AND ativo) = 4,
    '01 rh-exemplo-eu ligado nas 4 empresas');

  -- ---------------------------------------------------------------- 2. Mudelar sem linhas
  PERFORM pg_temp.t_ok(NOT EXISTS (SELECT 1 FROM public.org_perfil WHERE organization_id = v_mudelar)
                       AND NOT EXISTS (SELECT 1 FROM public.org_modulos WHERE organization_id = v_mudelar),
                       '02 Mudelar: zero linhas em org_perfil e org_modulos');

  -- ---------------------------------------------------------------- 3. rpc_org_contexto
  v_j := pg_temp.t_como(k_bmg, format('SELECT public.rpc_org_contexto(%L)::text', v_bmgest))::jsonb;
  PERFORM pg_temp.t_ok(v_j ->> 'tema' = 'bmg' AND v_j ->> 'tipo_negocio' = 'gestao_fm' AND v_j -> 'cor_acento' = 'null'::jsonb
                       AND (SELECT count(*) FROM jsonb_object_keys(v_j -> 'modulos')) = 35
                       AND (v_j -> 'modulos' ->> 'operacao')::boolean = false AND (v_j -> 'modulos' ->> 'bmg_comercial')::boolean = true,
                       '03 membro da BMGest: tema bmg, gestao_fm, 35 módulos', left(v_j::text, 200));
  v_j := pg_temp.t_como(k_bmg, format('SELECT public.rpc_org_contexto(%L)::text', v_mudelar))::jsonb;
  PERFORM pg_temp.t_ok(v_j = k_neutro, '03 a mesma conta na Mudelar: neutro', v_j::text);
  v_j := pg_temp.t_como(k_bmg, format('SELECT public.rpc_org_contexto(%L)::text', v_bm24))::jsonb;
  PERFORM pg_temp.t_ok(v_j = k_neutro, '03 a mesma conta na BM24 (não é membro): neutro', v_j::text);
  v_j := pg_temp.t_como(k_mud, format('SELECT public.rpc_org_contexto(%L)::text', v_mudelar))::jsonb;
  PERFORM pg_temp.t_ok(v_j = k_neutro, '03 membro da Mudelar na Mudelar: neutro', v_j::text);
  v_j := pg_temp.t_como(k_mud, format('SELECT public.rpc_org_contexto(%L)::text', v_bmgest))::jsonb;
  PERFORM pg_temp.t_ok(v_j = k_neutro, '03 membro da Mudelar na BMGest: neutro', v_j::text);
  v_j := pg_temp.t_como(k_nao, format('SELECT public.rpc_org_contexto(%L)::text', v_bmgest))::jsonb;
  PERFORM pg_temp.t_ok(v_j = k_neutro, '03 não-membro (nike) na BMGest: neutro', v_j::text);
  v_j := pg_temp.t_como(k_sys, format('SELECT public.rpc_org_contexto(%L)::text', v_bm24))::jsonb;
  PERFORM pg_temp.t_ok(v_j ->> 'tema' = 'bmg' AND v_j ->> 'cor_acento' = '#3FA9F5' AND v_j ->> 'tipo_negocio' = 'manutencao'
                       AND (v_j -> 'modulos' ->> 'frota')::boolean,
                       '03 administrador de sistema na BM24 (sem associação): vê o contexto', left(v_j::text, 200));
  v_j := pg_temp.t_como(NULL, format('SELECT public.rpc_org_contexto(%L)::text', v_bmgest))::jsonb;
  PERFORM pg_temp.t_ok(v_j = k_neutro, '03 sessão sem utilizador: neutro', v_j::text);
  v_j := pg_temp.t_como(k_bmg, 'SELECT public.rpc_org_contexto(NULL)::text')::jsonb;
  PERFORM pg_temp.t_ok(v_j = k_neutro, '03 organização nula: neutro', v_j::text);
  v_j := pg_temp.t_como(k_bmg, format('SELECT public.rpc_org_contexto(%L)::text', gen_random_uuid()))::jsonb;
  PERFORM pg_temp.t_ok(v_j = k_neutro, '03 organização inexistente: neutro', v_j::text);
  PERFORM pg_temp.t_ok(NOT has_function_privilege('anon', 'public.rpc_org_contexto(uuid)', 'EXECUTE')
                       AND has_function_privilege('authenticated', 'public.rpc_org_contexto(uuid)', 'EXECUTE')
                       AND NOT has_function_privilege('anon', 'public.org_modulo_ativo(uuid, text)', 'EXECUTE')
                       AND NOT has_function_privilege('anon', 'public.org_minhas_organizacoes()', 'EXECUTE'),
                       '03 EXECUTE: authenticated sim, anon não');

  -- ---------------------------------------------------------------- 4. RLS das tabelas
  v_txt := pg_temp.t_como(k_mud, 'SELECT (SELECT count(*) FROM public.org_perfil) || ''/'' || (SELECT count(*) FROM public.org_modulos)');
  PERFORM pg_temp.t_ok(v_txt = '0/0', '04 RLS: membro da Mudelar não lê nenhuma linha', v_txt);
  v_txt := pg_temp.t_como(k_nao, 'SELECT (SELECT count(*) FROM public.org_perfil) || ''/'' || (SELECT count(*) FROM public.org_modulos)');
  PERFORM pg_temp.t_ok(v_txt = '0/0', '04 RLS: não-membro não lê nenhuma linha', v_txt);
  v_txt := pg_temp.t_como(k_bmg, 'SELECT (SELECT count(*) FROM public.org_perfil) || ''/'' || (SELECT count(*) FROM public.org_modulos)');
  PERFORM pg_temp.t_ok(v_txt = '2/70', '04 RLS: membro da BMGest e do Grupo lê as 2 empresas dele', v_txt);
  v_txt := pg_temp.t_como(k_sys, 'SELECT (SELECT count(*) FROM public.org_perfil) || ''/'' || (SELECT count(*) FROM public.org_modulos)');
  PERFORM pg_temp.t_ok(v_txt = '4/140', '04 RLS: administrador de sistema lê tudo', v_txt);
  v_txt := pg_temp.t_como(k_bmg, format('INSERT INTO public.org_modulos (organization_id, modulo, ativo) VALUES (%L, ''x-teste'', true) RETURNING ''gravou''', v_bmgest));
  PERFORM pg_temp.t_ok(v_txt LIKE 'ERRO:%', '04 authenticated não escreve em org_modulos', v_txt);
  v_txt := pg_temp.t_como(k_sys, format('UPDATE public.org_perfil SET tema = ''olyvia'' WHERE organization_id = %L RETURNING ''gravou''', v_bm24));
  PERFORM pg_temp.t_ok(v_txt LIKE 'ERRO:%', '04 nem o administrador de sistema escreve pelo cliente', v_txt);

  -- ---------------------------------------------------------------- 5. org_modulo_ativo (semântica)
  PERFORM pg_temp.t_ok(public.org_modulo_ativo(v_mudelar, 'operacao') AND public.org_modulo_ativo(v_mudelar, 'frota')
                       AND NOT public.org_modulo_ativo(v_mudelar, 'bmg_edificios'),
                       '05 sem linhas (Mudelar): existentes ligados, bmg_* desligado');
  PERFORM pg_temp.t_ok(NOT public.org_modulo_ativo(v_bmgest, 'operacao') AND public.org_modulo_ativo(v_bmgest, 'bmg_edificios'),
                       '05 com linha: vale a linha (false num existente, true num bmg_*)');
  PERFORM pg_temp.t_ok(public.org_modulo_ativo(v_bm24, 'seccao-futura') AND NOT public.org_modulo_ativo(v_bm24, 'bmg_futuro'),
                       '05 chave sem linha numa empresa BMG: existente ligado, bmg_* desligado');
  PERFORM pg_temp.t_ok(NOT public.org_modulo_ativo(NULL, 'inventory') AND NOT public.org_modulo_ativo(v_bm24, NULL),
                       '05 argumentos nulos: false');
  PERFORM pg_temp.t_ok(public.org_modulo_ativo(v_bm24, 'bmgx') AND public.org_modulo_ativo(v_bm24, 'bmg-x'),
                       '05 só o prefixo exato bmg_ conta como chave BMG (bmgx / bmg-x = existentes)');
  v_txt := pg_temp.t_como(k_mud, format('SELECT public.org_modulo_ativo(%L, ''operacao'')::text || ''/'' || public.org_modulo_ativo(%L, ''bmg_edificios'')::text', v_bmgest, v_bmgest));
  PERFORM pg_temp.t_ok(v_txt = 'true/false', '05 invoker: quem não é da BMGest só vê o valor por omissão (sem fuga)', v_txt);
  v_txt := pg_temp.t_como(k_bmg, format('SELECT public.org_modulo_ativo(%L, ''operacao'')::text || ''/'' || public.org_modulo_ativo(%L, ''bmg_edificios'')::text', v_bmgest, v_bmgest));
  PERFORM pg_temp.t_ok(v_txt = 'false/true', '05 invoker: membro da BMGest vê o valor real', v_txt);

  -- ---------------------------------------------------------------- 6. permissões bmg.*
  PERFORM pg_temp.t_ok((SELECT count(*) FROM public.anew_permissions WHERE code LIKE 'bmg.%' AND category = 'bmg') = 33,
                       '06 33 chaves bmg.* na categoria bmg');
  SELECT string_agg(format('%s=%s', r.code, (SELECT count(*) FROM public.anew_role_permissions rp WHERE rp.role_id = r.id AND rp.permission_code LIKE 'bmg.%')), ' ' ORDER BY r.code)
    INTO v_txt FROM public.anew_roles r WHERE r.organization_id = v_grupo AND EXISTS (SELECT 1 FROM public.anew_role_permissions rp WHERE rp.role_id = r.id AND rp.permission_code LIKE 'bmg.%');
  PERFORM pg_temp.t_ok(v_txt = 'org_admin=32 org_editor=28', '06 só org_admin (32) e org_editor (28) do Grupo recebem bmg.*', v_txt);
  SELECT string_agg(r.code, ' ' ORDER BY r.code) INTO v_txt FROM public.anew_role_permissions rp JOIN public.anew_roles r ON r.id = rp.role_id
   WHERE rp.permission_code = 'bmg.contratos.editar' AND r.organization_id = v_bmgest;
  PERFORM pg_temp.t_ok(v_txt = 'direcao_bmg financeiro_bmg'
                       AND (SELECT count(*) FROM public.anew_role_permissions WHERE permission_code = 'bmg.contratos.editar') = 2,
                       '06 bmg.contratos.editar só em direcao_bmg e financeiro_bmg (BMGest)', v_txt);
  PERFORM pg_temp.t_ok(NOT EXISTS (SELECT 1 FROM public.anew_role_permissions rp JOIN public.anew_memberships m ON m.role_id = rp.role_id
                                    WHERE rp.permission_code LIKE 'bmg.%' AND m.organization_id = v_mudelar),
                       '06 nenhuma associação da Mudelar dá bmg.*');
  PERFORM pg_temp.t_ok(NOT EXISTS (SELECT 1 FROM public.anew_role_permissions rp JOIN public.anew_roles r ON r.id = rp.role_id
                                    WHERE rp.permission_code LIKE 'bmg.%' AND (r.organization_id IS NULL OR r.is_system)),
                       '06 nenhum papel de sistema recebe bmg.*');
  v_txt := pg_temp.t_como(k_mud, 'SELECT (SELECT count(*) FROM jsonb_array_elements_text(public.get_user_context() -> ''permissions'') p WHERE p LIKE ''bmg.%'')::text');
  PERFORM pg_temp.t_ok(v_txt = '0', '06 get_user_context de um membro da Mudelar: zero bmg.*', v_txt);
  v_txt := pg_temp.t_como(k_bmg, 'SELECT (SELECT count(*) FROM jsonb_array_elements_text(public.get_user_context() -> ''permissions'') p WHERE p LIKE ''bmg.%'')::text');
  PERFORM pg_temp.t_ok(v_txt = '0', '06 conta partilhada BMG+Mudelar (assistente_comercial) fica sem bmg.*', v_txt);

  -- ---------------------------------------------------------------- 7. papéis BMG novos (20270160030000)
  -- Expectativa escrita aqui à parte (não lida da migração). Para cada papel: U_MUD (só Mudelar, comercial) recebe uma associação
  -- com o papel na empresa dele, dentro da transação; compara has_anew_permission_in_org com a expectativa em TODOS os códigos
  -- relevantes (as 33 bmg.* + as não-bmg usadas pelos 9 papéis), na empresa do papel, nas outras empresas BMG e na Mudelar.
  PERFORM pg_temp.t_ok((SELECT count(*) FROM public.anew_roles r
                         WHERE r.organization_id IN (v_bmgest, v_bm24, v_bmclean) AND r.deleted_at IS NULL AND NOT r.is_system
                           AND r.code IN ('comercial_bmg','gestor_fm','financeiro_bmg','concierge','direcao_bmg','tecnico_de_manutencao',
                                          'responsavel_bm24','tecnico_de_limpeza','responsavel_bmclean')) = 9
                       AND NOT EXISTS (SELECT 1 FROM public.anew_roles r WHERE r.organization_id IN (v_mudelar, v_grupo)
                           AND r.code IN ('comercial_bmg','gestor_fm','financeiro_bmg','concierge','direcao_bmg','tecnico_de_manutencao',
                                          'responsavel_bm24','tecnico_de_limpeza','responsavel_bmclean')),
                       '07 9 papéis criados nas empresas certas; nenhum na Mudelar nem no Grupo');
  PERFORM pg_temp.t_ok(NOT EXISTS (SELECT 1 FROM public.anew_memberships m JOIN public.anew_roles r ON r.id = m.role_id
                                    WHERE r.organization_id IN (v_bmgest, v_bm24, v_bmclean)
                                      AND r.code IN ('comercial_bmg','gestor_fm','financeiro_bmg','concierge','direcao_bmg','tecnico_de_manutencao',
                                                     'responsavel_bm24','tecnico_de_limpeza','responsavel_bmclean')),
                       '07 ninguém foi associado aos papéis novos');

  DECLARE
    a  text[] := ARRAY['hr.pessoas.view.own','hr.pessoas.documentos.view.own','hr.ausencias.view.own','hr.ausencias.pedir',
                       'hr.assiduidade.view.own','hr.assiduidade.picar','scheduling.items.view'];
    ch text[] := ARRAY['hr.assiduidade.equipa.view','hr.ausencias.aprovar.chefia'];
    v_u uuid; v_todos text[]; v_role uuid; v_org uuid; v_memb uuid; v_mud_antes jsonb; v_mal text; v_e record;
  BEGIN
    CREATE TEMP TABLE t_esp (k text, code text, perms text[]) ON COMMIT DROP;
    INSERT INTO t_esp VALUES
      ('bmgest','comercial_bmg', ARRAY['bmg.comercial.ver','bmg.comercial.editar','bmg.metodo.ver','bmg.metodo.editar','bmg.edificios.ver',
        'bmg.contratos.ver','bmg.ocorrencias.ver','scheduling.items.create','scheduling.items.edit','pessoas.view','clients.view',
        'leads.view','leads.create','leads.edit','services.view','products.view'] || a),
      ('bmgest','gestor_fm', ARRAY['bmg.edificios.ver','bmg.edificios.editar','bmg.ocorrencias.ver','bmg.ocorrencias.criar','bmg.ocorrencias.editar',
        'bmg.ocorrencias.aprovar_estimativa','bmg.ocorrencias.ver_grupo_edificio','bmg.manutencao.ver','bmg.limpeza.ver','bmg.fm.ver',
        'bmg.fm.editar','bmg.fm.avaliacao','bmg.contratos.ver','bmg.relatorio.ver','bmg.relatorio.publicar','bmg.portal.gerir',
        'scheduling.items.create','scheduling.items.edit','scheduling.resources.view','dashboard.view','inventory.view','warehouses.view',
        'clients.view'] || a),
      ('bmgest','financeiro_bmg', ARRAY['bmg.contratos.ver','bmg.contratos.editar','bmg.faturacao.ver','bmg.faturacao.editar',
        'bmg.faturacao.ver_grupo','bmg.custos.ver','bmg.edificios.ver','dashboard.view','clients.view'] || a),
      ('bmgest','concierge', ARRAY['bmg.concierge.ver','bmg.concierge.registar','bmg.edificios.ver','bmg.ocorrencias.ver','bmg.ocorrencias.criar'] || a),
      ('bmgest','direcao_bmg', ARRAY(SELECT code FROM public.anew_permissions WHERE code LIKE 'bmg.%')
        || ARRAY['dashboard.view','controlo_gestao.view','pessoas.view','clients.view','leads.view','services.view','products.view',
                 'inventory.view','warehouses.view','hr.pessoas.view'] || a),
      ('bm24','tecnico_de_manutencao', ARRAY['bmg.edificios.ver','bmg.ocorrencias.ver','bmg.ocorrencias.criar','bmg.ocorrencias.editar',
        'bmg.manutencao.ver','bmg.manutencao.editar','inventory.view','warehouses.view','fleet.self'] || a),
      ('bm24','responsavel_bm24', ARRAY['bmg.edificios.ver','bmg.ocorrencias.ver','bmg.ocorrencias.criar','bmg.ocorrencias.editar',
        'bmg.manutencao.ver','bmg.manutencao.editar','bmg.contratos.ver','bmg.relatorio.ver','inventory.view','warehouses.view',
        'fleet.self','fleet.view'] || ch || a),
      ('bmclean','tecnico_de_limpeza', ARRAY['bmg.edificios.ver','bmg.ocorrencias.ver','bmg.ocorrencias.criar','bmg.limpeza.ver',
        'bmg.limpeza.registar','inventory.view','warehouses.view'] || a),
      ('bmclean','responsavel_bmclean', ARRAY['bmg.limpeza.ver','bmg.limpeza.editar','bmg.limpeza.registar','bmg.ocorrencias.ver',
        'bmg.ocorrencias.criar','bmg.ocorrencias.editar','bmg.contratos.ver','bmg.relatorio.ver','bmg.edificios.ver',
        'inventory.view','warehouses.view'] || ch || a);

    SELECT array_agg(DISTINCT c) INTO v_todos FROM (
      SELECT code AS c FROM public.anew_permissions WHERE code LIKE 'bmg.%'
      UNION SELECT unnest(perms) FROM t_esp
      UNION SELECT unnest(ARRAY['fleet.manage','fleet.costs','inventory.edit','inventory.adjust','users.create','roles.edit',
                                'hr.pessoas.retribuicao.view','quotes.view_costs','system.manage'])) x;
    SELECT id INTO v_u FROM public.anew_users WHERE auth_user_id = k_mud;

    -- o que U_MUD tem hoje na Mudelar, para todos os códigos
    SELECT jsonb_object_agg(c, public.has_anew_permission_in_org(k_mud, c, v_mudelar)) INTO v_mud_antes FROM unnest(v_todos) c;

    FOR v_e IN SELECT * FROM t_esp LOOP
      v_org := CASE v_e.k WHEN 'bmgest' THEN v_bmgest WHEN 'bm24' THEN v_bm24 ELSE v_bmclean END;
      SELECT r.id INTO v_role FROM public.anew_roles r WHERE r.organization_id = v_org AND r.code = v_e.code AND r.deleted_at IS NULL;
      INSERT INTO public.anew_memberships (user_id, organization_id, role_id, status, relationship_type, join_method)
      VALUES (v_u, v_org, v_role, 'active', 'MEMBER', 'teste_bmg') RETURNING id INTO v_memb;

      -- na empresa do papel: exatamente o esperado
      SELECT string_agg(c || CASE WHEN public.has_anew_permission_in_org(k_mud, c, v_org) THEN '+' ELSE '-' END, ' ')
        INTO v_mal FROM unnest(v_todos) c
       WHERE public.has_anew_permission_in_org(k_mud, c, v_org) IS DISTINCT FROM (c = ANY (v_e.perms));
      PERFORM pg_temp.t_ok(v_mal IS NULL, format('07 %s: permissões certas na própria empresa (%s)', v_e.code, cardinality(ARRAY(SELECT DISTINCT unnest(v_e.perms)))), v_mal);

      -- nas outras empresas BMG e no Grupo: nada
      SELECT string_agg(DISTINCT c, ' ') INTO v_mal FROM unnest(v_todos) c, unnest(ARRAY[v_grupo, v_bmgest, v_bm24, v_bmclean]) o
       WHERE o <> v_org AND public.has_anew_permission_in_org(k_mud, c, o);
      PERFORM pg_temp.t_ok(v_mal IS NULL, format('07 %s: nada nas outras empresas do grupo', v_e.code), v_mal);

      -- na Mudelar: tudo igual ao que já tinha; nenhum bmg.*
      SELECT string_agg(c, ' ') INTO v_mal FROM unnest(v_todos) c
       WHERE public.has_anew_permission_in_org(k_mud, c, v_mudelar) IS DISTINCT FROM (v_mud_antes ->> c)::boolean
          OR (c LIKE 'bmg.%' AND public.has_anew_permission_in_org(k_mud, c, v_mudelar));
      PERFORM pg_temp.t_ok(v_mal IS NULL, format('07 %s: nada muda na Mudelar', v_e.code), v_mal);

      DELETE FROM public.anew_memberships WHERE id = v_memb;
    END LOOP;
  END;
END;
$teste$;

SELECT json_build_object(
  'veredicto', CASE WHEN bool_and(ok) THEN 'TESTE_OK' ELSE 'FALHOU' END,
  'ok', count(*) FILTER (WHERE ok), 'falhas', count(*) FILTER (WHERE NOT ok),
  'casos', json_agg(json_build_object('caso', caso, 'ok', ok, 'detalhe', detalhe) ORDER BY n)
) AS resultado
FROM t_res;
