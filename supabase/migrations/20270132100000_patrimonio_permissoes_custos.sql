-- 20270132100000: P1 do plano dos Ativos (30/11). Os custos dos ativos passam a ter permissão própria e deixam de sair a quem só pode ver o
-- registo; entram também as permissões das licenças e das linhas (só o catálogo e a concessão: os ecrãs e as tabelas vêm nas partes seguintes).
--
-- Só base de RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...). Lido no remoto a 30/11: a última migration aplicada é a das
-- requisições (20270132000000), por isso as âncoras abaixo são as do corpo real de rpc_ativos_listar e rpc_ativo_ler DEPOIS dela
-- (pg_get_functiondef). Só os dois papéis globais (super_admin e system_admin) têm hoje ativos.view; nenhum papel de organização.
--
-- !!! ENTRA JUNTO COM O CÓDIGO (src/components/ativos, src/pages/ativos, src/translations) !!! ------------------------------------------
--  Aplicada sozinha, quem tem ativos.view sem ativos.custos.view deixa de receber valor_compra, valor_residual, manutencao_ano e renda_mensal e o
--  ecrã antigo mostra 0 e totais a zero. A migration entra junto com o código novo. O código novo lê pode_ver_custos e diz «Sem permissão para ver custos». O código novo sem a migration
--  funciona (a chave pode_ver_custos ausente quer dizer que vê), mas deixa «Registar ativo» e «Editar» ligados a quem não deveria.
--
-- O QUE FAZ
--  1. Cinco permissões novas em anew_permissions (categoria assets, display_order 782 a 786): ativos.custos.view (ver os valores de compra,
--     residual, manutenção, rendas e mensalidades), ativos.licencas.view/edit e ativos.linhas.view/edit. Concedidas aos papéis globais super_admin
--     e system_admin; ativos.custos.view ainda a TODO o papel que já tem ativos.view, para ninguém perder o que vê hoje.
--  2. A descrição de ativos.view deixa de dizer que dá os valores.
--  3. Duas funções internas, sem EXECUTE para ninguém (REVOKE explícito: as permissões por omissão do Supabase dão EXECUTE a anon,
--     authenticated e service_role a toda a função nova): patrimonio_pode(org, permissão) e ativos_json_visivel(ativo, com_custos), que tira as
--     quatro chaves de valor quando não há permissão.
--  4. Cinco RPC existentes mudam por substituição exacta no corpo real (CREATE OR REPLACE com o texto de pg_get_functiondef: mantém o dono, o
--     SECURITY DEFINER, o search_path vazio e as ACL). Cada âncora tem de aparecer UMA só vez, senão a migration pára.
--      rpc_ativos_listar e rpc_ativo_ler: v_custos, ativos_json_visivel e a chave pode_ver_custos na resposta.
--      rpc_ativos_opcoes: as chaves compra e residual do catálogo só saem com ativos.custos.view.
--      rpc_ativo_criar e rpc_ativo_alterar: exigem também ativos.custos.view (registar ou alterar valores exige vê-los; 42501). A chamada fica
--      logo a seguir a ativos.edit, ANTES de qualquer RETURN (o alterar tem um RETURN cedo quando nenhum campo muda).
--  Não mexe: rpc_hr_equipamentos_* (o custo por pessoa continua atrás de hr.pessoas.retribuicao.view), cg_* (o Controlo de Gestão tem a sua
--  permissão), maquina_json (confirmado sem chaves de custo) nem as RPC de desativar, reativar, termos e por devolver.
--
-- Sem tabelas novas: nada a revogar em tabelas. Sem GRANT em lado nenhum.
-- COMO SE REVERTE: sem ficheiro de reversão nesta pasta, de propósito (estar na pasta é ser aplicada).

BEGIN;
SET LOCAL lock_timeout = '5s';

-- ------------------------------------------------------------------------------------------------ guardas iniciais
DO $guardas$
DECLARE
  v_n   integer;
  v_src text;
BEGIN
  -- PC01 As cinco permissões e a faixa 782 a 786 ainda não existem.
  SELECT count(*) INTO v_n FROM public.anew_permissions p WHERE p.code IN ('ativos.custos.view', 'ativos.licencas.view', 'ativos.licencas.edit', 'ativos.linhas.view', 'ativos.linhas.edit') OR p.display_order BETWEEN 782 AND 786;
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'PC01: ja existem permissoes novas ou a faixa 782-786 esta ocupada: ' || v_n::text;
  END IF;
  -- PC02 ativos.view e ativos.edit existem (a base destas permissões é a 20270126900000).
  SELECT count(*) INTO v_n FROM public.anew_permissions p WHERE p.code IN ('ativos.view', 'ativos.edit');
  IF v_n <> 2 THEN
    RAISE EXCEPTION USING MESSAGE = 'PC02: faltam ativos.view ou ativos.edit: ' || v_n::text;
  END IF;
  -- PC03 As funções novas ainda não existem.
  SELECT count(*) INTO v_n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname::text IN ('patrimonio_pode', 'ativos_json_visivel');
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'PC03: patrimonio_pode ou ativos_json_visivel ja existe: ' || v_n::text;
  END IF;
  -- PC04 As dependências existem.
  IF to_regprocedure('public.has_anew_permission_in_org(uuid, text, uuid)') IS NULL
     OR to_regprocedure('public.ativos_exigir(uuid, text)') IS NULL
     OR to_regprocedure('public.ativos_json(public.ativo)') IS NULL
     OR to_regprocedure('public.maquina_json(public.ativo)') IS NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'PC04: falta has_anew_permission_in_org, ativos_exigir, ativos_json ou maquina_json';
  END IF;
  -- PC05 ativos_json devolve as quatro chaves de valor (senão a lista de chaves a tirar não serve) e maquina_json não devolve nenhuma.
  SELECT p.prosrc::text INTO v_src FROM pg_proc p WHERE p.oid = to_regprocedure('public.ativos_json(public.ativo)');
  IF position($q$'valor_compra'$q$ IN v_src) = 0 OR position($q$'valor_residual'$q$ IN v_src) = 0
     OR position($q$'manutencao_ano'$q$ IN v_src) = 0 OR position($q$'renda_mensal'$q$ IN v_src) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'PC05: ativos_json deixou de devolver uma das quatro chaves de valor';
  END IF;
  SELECT p.prosrc::text INTO v_src FROM pg_proc p WHERE p.oid = to_regprocedure('public.maquina_json(public.ativo)');
  IF position('valor_compra' IN v_src) > 0 OR position('valor_residual' IN v_src) > 0
     OR position('manutencao_ano' IN v_src) > 0 OR position('renda_mensal' IN v_src) > 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'PC05: maquina_json devolve uma chave de custo; esconde-la tambem';
  END IF;
  -- PC06 As cinco RPC existem uma só vez, são SECURITY DEFINER e ainda não foram mexidas por esta migration.
  SELECT count(*) INTO v_n FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.prosecdef
     AND p.proname::text IN ('rpc_ativos_listar', 'rpc_ativo_ler', 'rpc_ativos_opcoes', 'rpc_ativo_criar', 'rpc_ativo_alterar')
     AND position('custos.view' IN p.prosrc::text) = 0 AND position('v_custos' IN p.prosrc::text) = 0;
  IF v_n <> 5 THEN
    RAISE EXCEPTION USING MESSAGE = 'PC06: as cinco RPC de ativos nao estao no estado esperado (encontradas ' || v_n::text || ' de 5)';
  END IF;
END
$guardas$;

-- ------------------------------------------------------------------------------------------------ 1. as permissões
INSERT INTO public.anew_permissions
  (code, name, description, category, parent_code, display_order, is_dangerous, scope, supports_scope)
VALUES
  ('ativos.custos.view', 'Ativos: ver os custos',
   'Ver os valores de compra, os valores residuais, a manutenção por ano, as rendas e as mensalidades dos ativos, e os totais que deles se calculam. Sem esta permissão registar e editar ativos fica desligado, porque mexe nesses valores.',
   'assets', NULL, 782, false, 'organization', false),
  ('ativos.licencas.view', 'Ativos: ver as licenças e subscrições',
   'Ver as licenças e subscrições de software, os lugares em uso e quem os tem.',
   'assets', NULL, 783, false, 'organization', false),
  ('ativos.licencas.edit', 'Ativos: gerir licenças e subscrições',
   'Registar licenças e subscrições, atribuir e libertar lugares.',
   'assets', NULL, 784, true, 'organization', false),
  ('ativos.linhas.view', 'Ativos: ver as linhas de comunicações',
   'Ver as linhas de comunicações, os números e a quem estão atribuídas.',
   'assets', NULL, 785, false, 'organization', false),
  ('ativos.linhas.edit', 'Ativos: gerir linhas de comunicações',
   'Registar linhas de comunicações, atribuí-las e libertá-las.',
   'assets', NULL, 786, true, 'organization', false)
ON CONFLICT (code) DO NOTHING;

UPDATE public.anew_permissions SET name = 'Ativos: ver o registo', description = 'Ver a lista de ativos de serviço, de estrutura e de pessoas e o estado de cada um. Os valores só se veem com a permissão ativos.custos.view.' WHERE code = 'ativos.view';

-- As cinco aos papéis globais, no mesmo bloco da 20270126900000. protect_system_role_permissions só deixa escrever em papéis de sistema com a
-- claim de service_role: LOCAL e reposta logo a seguir. Nenhum gatilho é desligado.
DO $conceder_globais$
DECLARE
  v_papel      text;
  v_role       uuid;
  v_n          integer;
  v_prev_claim text;
BEGIN
  FOREACH v_papel IN ARRAY ARRAY['super_admin', 'system_admin'] LOOP
    SELECT count(*) INTO v_n FROM public.anew_roles r
     WHERE r.code = v_papel AND r.is_system = true AND r.organization_id IS NULL AND r.deleted_at IS NULL;
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'CONCEDER: papeis globais de sistema ' || v_papel || ': ' || v_n::text || ' (esperado 1)';
    END IF;
    SELECT r.id INTO v_role FROM public.anew_roles r
     WHERE r.code = v_papel AND r.is_system = true AND r.organization_id IS NULL AND r.deleted_at IS NULL;

    v_prev_claim := current_setting('request.jwt.claims', true);
    PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
    INSERT INTO public.anew_role_permissions (role_id, permission_code, created_by)
    SELECT v_role, c.code, NULL::uuid
      FROM unnest(ARRAY['ativos.custos.view', 'ativos.licencas.view', 'ativos.licencas.edit', 'ativos.linhas.view', 'ativos.linhas.edit']) AS c(code)
    ON CONFLICT (role_id, permission_code) DO NOTHING;
    PERFORM set_config('request.jwt.claims', CASE WHEN coalesce(v_prev_claim, '') = '' THEN '{}' ELSE v_prev_claim END, true);
  END LOOP;
END
$conceder_globais$;

-- ativos.custos.view a todo o papel que já tem ativos.view (lido na base: só os dois globais; se entretanto outro papel a recebeu, não perde o que vê).
DO $conceder_quem_ja_ve$
DECLARE
  v_prev_claim text;
BEGIN
  v_prev_claim := current_setting('request.jwt.claims', true);
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
  INSERT INTO public.anew_role_permissions (role_id, permission_code, created_by)
  SELECT rp.role_id, 'ativos.custos.view', NULL::uuid FROM public.anew_role_permissions rp WHERE rp.permission_code = 'ativos.view'
  ON CONFLICT (role_id, permission_code) DO NOTHING;
  PERFORM set_config('request.jwt.claims', CASE WHEN coalesce(v_prev_claim, '') = '' THEN '{}' ELSE v_prev_claim END, true);
END
$conceder_quem_ja_ve$;

-- ------------------------------------------------------------------------------------------------ 2. as duas funções internas
-- Só correm dentro das RPC (SECURITY DEFINER, dono postgres). Sem EXECUTE para ninguém de fora.
CREATE FUNCTION public.patrimonio_pode(p_org uuid, p_perm text)
RETURNS boolean
LANGUAGE sql STABLE
SET search_path = ''
AS $$
  SELECT coalesce(public.has_anew_permission_in_org(auth.uid(), p_perm, p_org), false)
$$;
REVOKE ALL ON FUNCTION public.patrimonio_pode(uuid, text) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.patrimonio_pode(uuid, text) IS 'Interna: o utilizador da sessão tem esta permissão na organização? (nunca NULL). Só chamada pelas RPC de ativos.';

-- Sem permissão (ou com NULL) tira as quatro chaves de valor; com permissão devolve ativos_json tal e qual.
CREATE FUNCTION public.ativos_json_visivel(r public.ativo, p_custos boolean)
RETURNS jsonb
LANGUAGE sql STABLE
SET search_path = ''
AS $$
  SELECT CASE WHEN coalesce(p_custos, false) THEN public.ativos_json(r)
              ELSE public.ativos_json(r) - ARRAY['valor_compra', 'valor_residual', 'manutencao_ano', 'renda_mensal']::text[] END
$$;
REVOKE ALL ON FUNCTION public.ativos_json_visivel(public.ativo, boolean) FROM PUBLIC, anon, authenticated, service_role;
COMMENT ON FUNCTION public.ativos_json_visivel(public.ativo, boolean) IS 'Interna: ativos_json sem valor_compra, valor_residual, manutencao_ano e renda_mensal quando o utilizador nao tem ativos.custos.view.';

-- ------------------------------------------------------------------------------------------------ 3. as RPC de leitura e de escrita
-- Substituição exacta no corpo real (pg_get_functiondef). Cada âncora tem de aparecer UMA só vez, senão a migration pára. As âncoras são
-- de uma só linha e o salto de linha das substituições escreve-se <NL> (virado em chr(10) à hora de aplicar), por causa dos fins de linha do ficheiro.
-- Uma âncora por função: o espaçamento do DECLARE e da atribuição de v_inv difere entre a listar e a ler.
DO $subs_listar$
DECLARE
  v_def   text := pg_get_functiondef('public.rpc_ativos_listar(uuid,boolean)'::regprocedure);
  v_pares text[] := ARRAY[
    $a$v_inv      boolean;$a$,
    $a$v_inv      boolean;<NL>  v_custos   boolean;$a$,
    $a$v_inv := coalesce(public.has_anew_permission_in_org(auth.uid(), 'inventory.view', p_organization_id), false);$a$,
    $a$v_inv := coalesce(public.has_anew_permission_in_org(auth.uid(), 'inventory.view', p_organization_id), false);<NL>  v_custos := public.patrimonio_pode(p_organization_id, 'ativos.custos.view');$a$,
    $a$public.ativos_json(s.r)$a$,
    $a$public.ativos_json_visivel(s.r, v_custos)$a$,
    $a$'truncado', v_trunc);$a$,
    $a$'truncado', v_trunc, 'pode_ver_custos', v_custos);$a$
  ];
  v_i     integer;
  v_n     integer;
BEGIN
  FOR v_i IN 1..array_length(v_pares, 1) BY 2 LOOP
    v_n := (length(v_def) - length(replace(v_def, v_pares[v_i], ''))) / length(v_pares[v_i]);
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'PC20: ancora ' || ((v_i + 1) / 2)::text || ' nao bate em rpc_ativos_listar (encontrada ' || v_n::text || ' vezes)';
    END IF;
    v_def := replace(v_def, v_pares[v_i], replace(v_pares[v_i + 1], '<NL>', chr(10)));
  END LOOP;
  EXECUTE v_def;
END
$subs_listar$;

DO $subs_ler$
DECLARE
  v_def   text := pg_get_functiondef('public.rpc_ativo_ler(uuid,uuid)'::regprocedure);
  v_pares text[] := ARRAY[
    $a$v_inv     boolean;$a$,
    $a$v_inv     boolean;<NL>  v_custos  boolean;$a$,
    $a$v_inv  := coalesce(public.has_anew_permission_in_org(auth.uid(), 'inventory.view', p_organization_id), false);$a$,
    $a$v_inv  := coalesce(public.has_anew_permission_in_org(auth.uid(), 'inventory.view', p_organization_id), false);<NL>  v_custos := public.patrimonio_pode(p_organization_id, 'ativos.custos.view');$a$,
    $a$RETURN public.ativos_json(v_a) ||$a$,
    $a$RETURN public.ativos_json_visivel(v_a, v_custos) || jsonb_build_object('pode_ver_custos', v_custos) ||$a$
  ];
  v_i     integer;
  v_n     integer;
BEGIN
  FOR v_i IN 1..array_length(v_pares, 1) BY 2 LOOP
    v_n := (length(v_def) - length(replace(v_def, v_pares[v_i], ''))) / length(v_pares[v_i]);
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'PC21: ancora ' || ((v_i + 1) / 2)::text || ' nao bate em rpc_ativo_ler (encontrada ' || v_n::text || ' vezes)';
    END IF;
    v_def := replace(v_def, v_pares[v_i], replace(v_pares[v_i + 1], '<NL>', chr(10)));
  END LOOP;
  EXECUTE v_def;
END
$subs_ler$;

-- As opções: a compra e o residual do catálogo só saem com ativos.custos.view.
DO $subs_opcoes$
DECLARE
  v_def   text := pg_get_functiondef('public.rpc_ativos_opcoes(uuid)'::regprocedure);
  v_pares text[] := ARRAY[
    $a$v_inv boolean;$a$,
    $a$v_inv boolean;<NL>  v_custos boolean;$a$,
    $a$v_inv := coalesce(public.has_anew_permission_in_org(auth.uid(), 'inventory.view', p_organization_id), false);$a$,
    $a$v_inv := coalesce(public.has_anew_permission_in_org(auth.uid(), 'inventory.view', p_organization_id), false);<NL>  v_custos := public.patrimonio_pode(p_organization_id, 'ativos.custos.view');$a$,
    $a$'ativo', y.ativo, 'compra', y.compra, 'residual', y.residual) ORDER BY$a$,
    $a$'ativo', y.ativo) || CASE WHEN v_custos THEN jsonb_build_object('compra', y.compra, 'residual', y.residual) ELSE '{}'::jsonb END ORDER BY$a$,
    $a$'pode_ver_armazens', v_inv);$a$,
    $a$'pode_ver_armazens', v_inv, 'pode_ver_custos', v_custos);$a$
  ];
  v_i     integer;
  v_n     integer;
BEGIN
  FOR v_i IN 1..array_length(v_pares, 1) BY 2 LOOP
    v_n := (length(v_def) - length(replace(v_def, v_pares[v_i], ''))) / length(v_pares[v_i]);
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'PC22: ancora ' || ((v_i + 1) / 2)::text || ' nao bate em rpc_ativos_opcoes (encontrada ' || v_n::text || ' vezes)';
    END IF;
    v_def := replace(v_def, v_pares[v_i], replace(v_pares[v_i + 1], '<NL>', chr(10)));
  END LOOP;
  EXECUTE v_def;
END
$subs_opcoes$;

-- Registar e alterar valores exige vê-los. A chamada entra logo a seguir a ativos.edit, antes de qualquer RETURN.
DO $subs_criar$
DECLARE
  v_oid   oid;
  v_def   text;
  v_pares text[] := ARRAY[
    $a$v_actor := public.ativos_exigir(p_organization_id, 'ativos.edit');$a$,
    $a$v_actor := public.ativos_exigir(p_organization_id, 'ativos.edit');<NL>  PERFORM public.ativos_exigir(p_organization_id, 'ativos.custos.view');$a$
  ];
  v_n     integer;
BEGIN
  SELECT count(*) INTO v_n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname::text = 'rpc_ativo_criar';
  IF v_n <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'PC23: rpc_ativo_criar existe ' || v_n::text || ' vezes (esperado 1)';
  END IF;
  SELECT p.oid INTO v_oid FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname::text = 'rpc_ativo_criar';
  v_def := pg_get_functiondef(v_oid);
  v_n := (length(v_def) - length(replace(v_def, v_pares[1], ''))) / length(v_pares[1]);
  IF v_n <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'PC23: a ancora de ativos.edit nao bate em rpc_ativo_criar (encontrada ' || v_n::text || ' vezes)';
  END IF;
  EXECUTE replace(v_def, v_pares[1], replace(v_pares[2], '<NL>', chr(10)));
END
$subs_criar$;

DO $subs_alterar$
DECLARE
  v_oid   oid;
  v_def   text;
  v_pares text[] := ARRAY[
    $a$v_actor := public.ativos_exigir(p_organization_id, 'ativos.edit');$a$,
    $a$v_actor := public.ativos_exigir(p_organization_id, 'ativos.edit');<NL>  PERFORM public.ativos_exigir(p_organization_id, 'ativos.custos.view');$a$
  ];
  v_n     integer;
BEGIN
  SELECT count(*) INTO v_n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname::text = 'rpc_ativo_alterar';
  IF v_n <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'PC24: rpc_ativo_alterar existe ' || v_n::text || ' vezes (esperado 1)';
  END IF;
  SELECT p.oid INTO v_oid FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname::text = 'rpc_ativo_alterar';
  v_def := pg_get_functiondef(v_oid);
  v_n := (length(v_def) - length(replace(v_def, v_pares[1], ''))) / length(v_pares[1]);
  IF v_n <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'PC24: a ancora de ativos.edit nao bate em rpc_ativo_alterar (encontrada ' || v_n::text || ' vezes)';
  END IF;
  EXECUTE replace(v_def, v_pares[1], replace(v_pares[2], '<NL>', chr(10)));
END
$subs_alterar$;

-- ------------------------------------------------------------------------------------------------ conferir
DO $conferir$
DECLARE
  v_n     integer;
  v_def   text;
  v_f     text;
  v_oid   oid;
  v_papel text;
  v_reg   public.ativo;
  v_json  jsonb;
  v_chave text;
BEGIN
  -- PC30 As cinco permissões existem, na categoria assets, com display_order 782 a 786.
  SELECT count(DISTINCT p.code) INTO v_n FROM public.anew_permissions p
   WHERE p.code IN ('ativos.custos.view', 'ativos.licencas.view', 'ativos.licencas.edit', 'ativos.linhas.view', 'ativos.linhas.edit')
     AND p.category = 'assets' AND p.display_order BETWEEN 782 AND 786 AND p.scope = 'organization';
  IF v_n <> 5 THEN
    RAISE EXCEPTION USING MESSAGE = 'PC30: permissoes novas bem formadas: ' || v_n::text || ' de 5';
  END IF;
  -- PC31 A descrição de ativos.view já não promete os valores e aponta para ativos.custos.view.
  SELECT p.description INTO v_def FROM public.anew_permissions p WHERE p.code = 'ativos.view';
  IF v_def IS NULL OR position('valores de compra' IN v_def) > 0 OR position('ativos.custos.view' IN v_def) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'PC31: a descricao de ativos.view nao ficou como esperado';
  END IF;
  -- PC32 Os quatro códigos que não são de custos só estão nos dois papéis globais: 4 x 2 = 8 linhas.
  SELECT count(*) INTO v_n
    FROM public.anew_role_permissions rp LEFT JOIN public.anew_roles r ON r.id = rp.role_id
   WHERE rp.permission_code IN ('ativos.licencas.view', 'ativos.licencas.edit', 'ativos.linhas.view', 'ativos.linhas.edit')
     AND r.organization_id IS NULL AND r.is_system = true AND r.code IN ('super_admin', 'system_admin');
  IF v_n <> 8 THEN
    RAISE EXCEPTION USING MESSAGE = 'PC32: licencas e linhas nos papeis globais: ' || v_n::text || ' linhas (esperadas 8)';
  END IF;
  SELECT count(*) INTO v_n FROM public.anew_role_permissions rp
   WHERE rp.permission_code IN ('ativos.licencas.view', 'ativos.licencas.edit', 'ativos.linhas.view', 'ativos.linhas.edit');
  IF v_n <> 8 THEN
    RAISE EXCEPTION USING MESSAGE = 'PC32: licencas e linhas concedidas a mais papeis: ' || v_n::text || ' linhas (esperadas 8)';
  END IF;
  -- PC33 Todo o papel que tem ativos.view tem ativos.custos.view (ninguém perdeu o que via), e os dois globais têm as cinco.
  SELECT count(*) INTO v_n FROM public.anew_role_permissions v
   WHERE v.permission_code = 'ativos.view'
     AND NOT EXISTS (SELECT 1 FROM public.anew_role_permissions c WHERE c.role_id = v.role_id AND c.permission_code = 'ativos.custos.view');
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'PC33: papeis com ativos.view sem ativos.custos.view: ' || v_n::text;
  END IF;
  SELECT count(*) INTO v_n
    FROM public.anew_role_permissions rp JOIN public.anew_roles r ON r.id = rp.role_id
   WHERE rp.permission_code IN ('ativos.custos.view', 'ativos.licencas.view', 'ativos.licencas.edit', 'ativos.linhas.view', 'ativos.linhas.edit')
     AND r.organization_id IS NULL AND r.is_system = true AND r.code IN ('super_admin', 'system_admin');
  IF v_n <> 10 THEN
    RAISE EXCEPTION USING MESSAGE = 'PC33: as cinco permissoes nos dois papeis globais: ' || v_n::text || ' linhas (esperadas 10)';
  END IF;

  -- PC34 As duas funções internas não se chamam de fora (anon, authenticated, service_role); as cinco RPC não ficaram abertas a anon nem a service_role.
  FOREACH v_f IN ARRAY ARRAY['public.patrimonio_pode(uuid, text)', 'public.ativos_json_visivel(public.ativo, boolean)'] LOOP
    v_oid := to_regprocedure(v_f);
    IF v_oid IS NULL THEN
      RAISE EXCEPTION USING MESSAGE = 'PC34: falta a funcao ' || v_f;
    END IF;
    FOREACH v_papel IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF has_function_privilege(v_papel, v_oid, 'EXECUTE') THEN
        RAISE EXCEPTION USING MESSAGE = 'PC34: a funcao interna ' || v_f || ' ficou executavel por ' || v_papel;
      END IF;
    END LOOP;
  END LOOP;
  SELECT count(*) INTO v_n FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.proname::text IN ('rpc_ativos_listar', 'rpc_ativo_ler', 'rpc_ativos_opcoes', 'rpc_ativo_criar', 'rpc_ativo_alterar')
     AND p.prosecdef AND 'search_path=""' = ANY (p.proconfig)
     AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
     AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE');
  IF v_n <> 5 THEN
    RAISE EXCEPTION USING MESSAGE = 'PC34: as cinco RPC de ativos tem de ser SECURITY DEFINER, com search_path vazio, so de authenticated (encontradas ' || v_n::text || ' de 5)';
  END IF;

  -- PC35 O comportamento de ativos_json_visivel numa linha construída: sem custos (ou NULL) nenhuma das quatro chaves, com custos as quatro.
  v_reg := jsonb_populate_record(NULL::public.ativo, jsonb_build_object('valor_compra', 1200, 'valor_residual', 100, 'manutencao_ano', 40, 'renda_mensal', 45));
  FOREACH v_chave IN ARRAY ARRAY['valor_compra', 'valor_residual', 'manutencao_ano', 'renda_mensal'] LOOP
    v_json := public.ativos_json_visivel(v_reg, false);
    IF v_json ? v_chave THEN
      RAISE EXCEPTION USING MESSAGE = 'PC35: ativos_json_visivel(false) deixou a chave ' || v_chave;
    END IF;
    v_json := public.ativos_json_visivel(v_reg, NULL);
    IF v_json ? v_chave THEN
      RAISE EXCEPTION USING MESSAGE = 'PC35: ativos_json_visivel(NULL) deixou a chave ' || v_chave;
    END IF;
    v_json := public.ativos_json_visivel(v_reg, true);
    IF NOT (v_json ? v_chave) THEN
      RAISE EXCEPTION USING MESSAGE = 'PC35: ativos_json_visivel(true) perdeu a chave ' || v_chave;
    END IF;
  END LOOP;
  IF NOT (public.ativos_json_visivel(v_reg, false) ? 'forma_aquisicao') OR NOT (public.ativos_json_visivel(v_reg, false) ? 'nome') THEN
    RAISE EXCEPTION USING MESSAGE = 'PC35: ativos_json_visivel(false) tirou chaves que nao sao de custos';
  END IF;

  -- PC36 As duas leituras já não chamam ativos_json cru, usam ativos_json_visivel uma vez e v_custos, e devolvem pode_ver_custos.
  FOREACH v_f IN ARRAY ARRAY['public.rpc_ativos_listar(uuid,boolean)', 'public.rpc_ativo_ler(uuid,uuid)'] LOOP
    SELECT p.prosrc::text INTO v_def FROM pg_proc p WHERE p.oid = v_f::regprocedure AND p.prosecdef;
    IF v_def IS NULL
       OR position('public.ativos_json(' IN v_def) > 0
       OR (length(v_def) - length(replace(v_def, 'ativos_json_visivel', ''))) / length('ativos_json_visivel') <> 1
       OR position('public.patrimonio_pode(p_organization_id, ''ativos.custos.view'')' IN v_def) = 0
       OR position('''pode_ver_custos'', v_custos' IN v_def) = 0
       OR (length(v_def) - length(replace(v_def, 'maquina_json', ''))) / length('maquina_json') <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'PC36: uma leitura de ativos nao ficou como esperado: ' || v_f;
    END IF;
  END LOOP;
  -- PC37 As opções só devolvem a compra e o residual dentro do ramo condicionado por v_custos, e uma só vez.
  SELECT p.prosrc::text INTO v_def FROM pg_proc p WHERE p.oid = 'public.rpc_ativos_opcoes(uuid)'::regprocedure AND p.prosecdef;
  IF v_def IS NULL
     OR position('CASE WHEN v_custos THEN jsonb_build_object(''compra'', y.compra, ''residual'', y.residual)' IN v_def) = 0
     OR (length(v_def) - length(replace(v_def, 'y.compra', ''))) / length('y.compra') <> 1
     OR (length(v_def) - length(replace(v_def, 'y.residual', ''))) / length('y.residual') <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'PC37: rpc_ativos_opcoes nao esconde a compra e o residual do catalogo';
  END IF;
  -- PC38 O criar e o alterar exigem ativos.custos.view uma só vez e ANTES do primeiro RETURN (o alterar tem um RETURN cedo).
  FOREACH v_f IN ARRAY ARRAY['rpc_ativo_criar', 'rpc_ativo_alterar'] LOOP
    SELECT p.prosrc::text INTO v_def FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname::text = v_f AND p.prosecdef;
    IF v_def IS NULL
       OR (length(v_def) - length(replace(v_def, 'ativos.custos.view', ''))) / length('ativos.custos.view') <> 1
       OR position('ativos.custos.view' IN v_def) > position('ativos.edit' IN v_def) + 80
       OR position('ativos.custos.view' IN v_def) > position('RETURN' IN v_def) THEN
      RAISE EXCEPTION USING MESSAGE = 'PC38: ' || v_f || ' nao exige ativos.custos.view logo a seguir a ativos.edit e antes do primeiro RETURN';
    END IF;
  END LOOP;
  -- PC39 maquina_json continua sem nenhuma chave de custo.
  SELECT p.prosrc::text INTO v_def FROM pg_proc p WHERE p.oid = 'public.maquina_json(public.ativo)'::regprocedure;
  IF position('valor_compra' IN v_def) > 0 OR position('valor_residual' IN v_def) > 0 OR position('manutencao_ano' IN v_def) > 0 OR position('renda_mensal' IN v_def) > 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'PC39: maquina_json devolve uma chave de custo';
  END IF;
END
$conferir$;

COMMIT;
