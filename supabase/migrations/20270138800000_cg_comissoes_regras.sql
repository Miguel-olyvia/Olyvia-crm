-- ==============================================================================
-- 20270138800000 — Controlo de Gestão: comissões comerciais configuráveis · fatia S1 (regras)
-- ==============================================================================
-- Funcionalidade aprovada pelo utilizador («comissões comerciais configuráveis», fatias S1+S2 backend).
-- Só objetos NOVOS do Controlo de Gestão (cg_*) + 1 permissão nova. Lê os outros módulos (pessoas, hr_codigos_processamento,
-- hr_processamento_lancamentos, hr_periodos_processamento), não lhes mexe. Nenhuma função existente é alterada.
--
-- O QUE FAZ
--  1. cg_comissao_escaloes_erro(jsonb) -> text (IMMUTABLE): NULL se os escalões estão bem; senão um código:
--       vazio | demasiados | formato:<i> | intervalo:<i> | buraco:<i> | sobreposicao:<i> | aberto_no_meio:<i> | taxa:<i>
--     <i> = posição na lista a contar de 0 (como no JavaScript). Escalões: [{de, ate|null, taxa}] em percentagem, 2 casas,
--     intervalos [de, ate), 1..20 linhas, contíguos e por ordem, só o último pode ter ate null; de em [-100,100],
--     ate em (de,100], taxa em [0,100]. Chaves além de de/ate/taxa = formato. Lista que não é array = formato:0.
--  2. cg_comissao_regra_erro(jsonb) -> text (IMMUTABLE): validação da regra inteira (campos, combinações, escalões, exceções)
--     sem nada que dependa da organização. Códigos: formato | base | margem | modo | vencimento | estorno |
--     progressivo_so_margem | real_so_fim_obra | escaloes:<código> | excecoes | excecoes_demasiadas | excecao:<i>:pessoa |
--     excecao:<i>:<código dos escalões> | excecao_duplicada:<i>.
--  3. cg_comissao_aplicar(escalões, modo, base, venda, margem €) -> jsonb (IMMUTABLE):
--       {valor, margem_pct, escalao:{i,de,ate,taxa}|null, partes:[{i,de,ate,taxa,pontos,base,valor}], motivo}
--     margem_pct = round(100 × margem / venda, 2) (o mesmo número que o ecrã mostra; é este que escolhe o escalão).
--     única: escalão onde a margem cai; valor = round(base × taxa / 100, 2), base = margem € (base 'margem') ou venda.
--     progressivo: Σ round(venda × max(0, min(m, ate) − de) / 100 × taxa / 100, 2) (cada parte arredondada; o total é a
--     soma das partes, para bater certo com o que o ecrã mostra).
--     motivo: null | sem_venda | sem_margem | abaixo_1o_escalao | acima_ultimo_escalao (única, último escalão fechado) |
--     margem_negativa (decisão: margem negativa → comissão 0) | escaloes_invalidos | combinacao_invalida. Nunca negativo.
--  4. Tabelas cg_comissao_regras (versões por organização, imutáveis depois do mês em que entram em vigor) e
--     cg_comissao_excecoes (por versão e pessoa; a exceção só troca os escalões). RLS ligada sem políticas;
--     REVOKE ALL a PUBLIC/anon/authenticated; GRANT ALL a service_role. Sem FK para tabelas de outros módulos
--     (só anew_organizations, como cg_analista_acoes): pessoa e código de processamento são validados na RPC.
--  5. Permissão nova controlo_gestao.comissoes.gerir («Controlo de Gestão: configurar regras de comissão»), filha de
--     controlo_gestao.view, concedida aos papéis globais super_admin e system_admin (como 20270131100000).
--  6. RPCs (EXECUTE só authenticated; SECURITY DEFINER, search_path vazio, nomes qualificados):
--     · cg_comissao_regras_ler(p_org) — guarda cg_contexto → {pode_gerir, em_vigor_id, versoes[], codigos[], pessoas[]}
--     · cg_comissao_regras_gravar(p_org, p_regra) -> uuid — guarda cg_contexto + controlo_gestao.comissoes.gerir (42501);
--       validação 22023 com o código na mensagem: os da regra_erro + em_vigor_desde | retroativa | nota |
--       codigo_outra_org | pessoa_outra_org | versao_com_confirmadas.
--       Decisões: sem versões retroativas (em_vigor_desde ≥ 1.º dia do mês corrente em Lisboa); a versão da mesma data só
--       se substitui se não houver comissões confirmadas em meses ≥ essa data (lançamentos manuais não anulados com o
--       código da versão nos períodos de processamento desses meses; e, quando existir, a tabela da fatia S6
--       public.cg_comissao_confirmacoes(organization_id, mes)). As versões antigas nunca mudam.
--
-- Reversão: DROP FUNCTION das 6 funções; DROP TABLE cg_comissao_excecoes, cg_comissao_regras;
--           DELETE da permissão em anew_role_permissions e anew_permissions.
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

-- ---- Guardas -------------------------------------------------------------------
DO $g$
DECLARE
  v_x text;
  v_n integer;
BEGIN
  SELECT count(*) INTO v_n
    FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace
   WHERE ns.nspname = 'public'
     AND p.proname IN ('cg_comissao_escaloes_erro', 'cg_comissao_regra_erro', 'cg_comissao_aplicar',
                       'cg_comissao_regras_ler', 'cg_comissao_regras_gravar');
  IF v_n <> 0 THEN
    RAISE EXCEPTION 'G1: já existem % função(ões) com nomes desta migração. Investigar.', v_n;
  END IF;
  IF to_regclass('public.cg_comissao_regras') IS NOT NULL OR to_regclass('public.cg_comissao_excecoes') IS NOT NULL THEN
    RAISE EXCEPTION 'G1: as tabelas cg_comissao_* já existem.';
  END IF;
  FOREACH v_x IN ARRAY ARRAY['anew_organizations', 'anew_permissions', 'anew_role_permissions', 'anew_roles', 'anew_memberships',
                             'anew_users', 'pessoas', 'pessoas_contas', 'hr_codigos_processamento',
                             'hr_processamento_lancamentos', 'hr_periodos_processamento'] LOOP
    IF to_regclass('public.' || v_x) IS NULL THEN
      RAISE EXCEPTION 'G2: falta a tabela public.%.', v_x;
    END IF;
  END LOOP;
  FOREACH v_x IN ARRAY ARRAY['public.cg_contexto(uuid)', 'public.has_anew_permission_in_org_or_ancestor(uuid, text, uuid)', 'auth.uid()'] LOOP
    IF to_regprocedure(v_x) IS NULL THEN
      RAISE EXCEPTION 'G3: falta a função %.', v_x;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM public.anew_permissions WHERE code = 'controlo_gestao.view') THEN
    RAISE EXCEPTION 'G4: falta a permissão controlo_gestao.view (pai da nova).';
  END IF;
END;
$g$;

-- ==============================================================================
-- 1. Validação dos escalões
-- ==============================================================================
CREATE FUNCTION public.cg_comissao_escaloes_erro(p jsonb)
RETURNS text
LANGUAGE plpgsql IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  n integer;
  i integer;
  e jsonb;
  v_de numeric;
  v_ate numeric;
  v_tx numeric;
  v_prev numeric;
BEGIN
  IF p IS NULL OR jsonb_typeof(p) = 'null' THEN RETURN 'vazio'; END IF;
  IF jsonb_typeof(p) <> 'array' THEN RETURN 'formato:0'; END IF;
  n := jsonb_array_length(p);
  IF n = 0 THEN RETURN 'vazio'; END IF;
  IF n > 20 THEN RETURN 'demasiados'; END IF;
  FOR i IN 0 .. n - 1 LOOP
    e := p -> i;
    IF jsonb_typeof(e) <> 'object'
       OR jsonb_typeof(e -> 'de') IS DISTINCT FROM 'number'
       OR jsonb_typeof(e -> 'taxa') IS DISTINCT FROM 'number'
       OR (e ? 'ate' AND jsonb_typeof(e -> 'ate') NOT IN ('number', 'null'))
       OR EXISTS (SELECT 1 FROM jsonb_object_keys(e) k WHERE k NOT IN ('de', 'ate', 'taxa')) THEN
      RETURN 'formato:' || i;
    END IF;
    v_de := (e ->> 'de')::numeric;
    v_tx := (e ->> 'taxa')::numeric;
    v_ate := CASE WHEN jsonb_typeof(e -> 'ate') = 'number' THEN (e ->> 'ate')::numeric END;
    IF v_de <> round(v_de, 2) OR v_tx <> round(v_tx, 2) OR (v_ate IS NOT NULL AND v_ate <> round(v_ate, 2)) THEN
      RETURN 'formato:' || i;
    END IF;
    IF v_de < -100 OR v_de > 100 OR (v_ate IS NOT NULL AND (v_ate <= v_de OR v_ate > 100)) THEN
      RETURN 'intervalo:' || i;
    END IF;
    IF v_tx < 0 OR v_tx > 100 THEN
      RETURN 'taxa:' || i;
    END IF;
    IF v_ate IS NULL AND i < n - 1 THEN
      RETURN 'aberto_no_meio:' || i;
    END IF;
    IF i > 0 THEN
      IF v_de > v_prev THEN RETURN 'buraco:' || i; END IF;
      IF v_de < v_prev THEN RETURN 'sobreposicao:' || i; END IF;
    END IF;
    v_prev := v_ate;
  END LOOP;
  RETURN NULL;
END;
$$;

-- ==============================================================================
-- 2. Validação da regra (sem nada que dependa da organização)
-- ==============================================================================
CREATE FUNCTION public.cg_comissao_regra_erro(p jsonb)
RETURNS text
LANGUAGE plpgsql IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v_err text;
  e jsonb;
  i integer;
  n integer;
  v_vistos text[] := ARRAY[]::text[];
  v_pid text;
BEGIN
  IF p IS NULL OR jsonb_typeof(p) <> 'object' THEN RETURN 'formato'; END IF;
  IF jsonb_typeof(p -> 'base') IS DISTINCT FROM 'string' OR (p ->> 'base') NOT IN ('margem', 'venda') THEN RETURN 'base'; END IF;
  IF jsonb_typeof(p -> 'margem') IS DISTINCT FROM 'string' OR (p ->> 'margem') NOT IN ('proposta', 'real') THEN RETURN 'margem'; END IF;
  IF jsonb_typeof(p -> 'modo') IS DISTINCT FROM 'string' OR (p ->> 'modo') NOT IN ('unica', 'progressivo') THEN RETURN 'modo'; END IF;
  IF jsonb_typeof(p -> 'vencimento') IS DISTINCT FROM 'string' OR (p ->> 'vencimento') NOT IN ('fecho', 'pagamento', 'fim_obra') THEN RETURN 'vencimento'; END IF;
  IF p ? 'estorno' AND jsonb_typeof(p -> 'estorno') NOT IN ('boolean', 'null') THEN RETURN 'estorno'; END IF;
  IF p ->> 'modo' = 'progressivo' AND p ->> 'base' <> 'margem' THEN RETURN 'progressivo_so_margem'; END IF;
  IF p ->> 'margem' = 'real' AND p ->> 'vencimento' <> 'fim_obra' THEN RETURN 'real_so_fim_obra'; END IF;
  v_err := public.cg_comissao_escaloes_erro(p -> 'escaloes');
  IF v_err IS NOT NULL THEN RETURN 'escaloes:' || v_err; END IF;
  IF p ? 'excecoes' AND jsonb_typeof(p -> 'excecoes') <> 'null' THEN
    IF jsonb_typeof(p -> 'excecoes') <> 'array' THEN RETURN 'excecoes'; END IF;
    n := jsonb_array_length(p -> 'excecoes');
    IF n > 200 THEN RETURN 'excecoes_demasiadas'; END IF;
    FOR i IN 0 .. n - 1 LOOP
      e := p -> 'excecoes' -> i;
      IF jsonb_typeof(e) <> 'object' OR jsonb_typeof(e -> 'pessoa_id') IS DISTINCT FROM 'string'
         OR NOT pg_catalog.pg_input_is_valid(e ->> 'pessoa_id', 'uuid') THEN
        RETURN 'excecao:' || i || ':pessoa';
      END IF;
      v_err := public.cg_comissao_escaloes_erro(e -> 'escaloes');
      IF v_err IS NOT NULL THEN RETURN 'excecao:' || i || ':' || v_err; END IF;
      v_pid := lower(e ->> 'pessoa_id');
      IF v_pid = ANY (v_vistos) THEN RETURN 'excecao_duplicada:' || i; END IF;
      v_vistos := v_vistos || v_pid;
    END LOOP;
  END IF;
  RETURN NULL;
END;
$$;

-- ==============================================================================
-- 3. Aplicar os escalões a um negócio (função pura)
-- ==============================================================================
CREATE FUNCTION public.cg_comissao_aplicar(p_escaloes jsonb, p_modo text, p_base text, p_venda numeric, p_margem_eur numeric)
RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  r record;
  v_m numeric;
  v_de numeric;
  v_ate numeric;
  v_tx numeric;
  v_primeiro numeric;
  v_larg numeric;
  v_parte numeric;
  v_esc jsonb := NULL;
  v_partes jsonb := '[]'::jsonb;
  v_val numeric := 0;
  v_motivo text := NULL;
BEGIN
  IF p_venda IS NULL OR p_venda <= 0 THEN
    RETURN jsonb_build_object('valor', 0, 'margem_pct', NULL, 'escalao', NULL, 'partes', '[]'::jsonb, 'motivo', 'sem_venda');
  END IF;
  IF p_margem_eur IS NULL THEN
    RETURN jsonb_build_object('valor', 0, 'margem_pct', NULL, 'escalao', NULL, 'partes', '[]'::jsonb, 'motivo', 'sem_margem');
  END IF;
  v_m := round(100 * p_margem_eur / p_venda, 2);
  IF public.cg_comissao_escaloes_erro(p_escaloes) IS NOT NULL THEN
    RETURN jsonb_build_object('valor', 0, 'margem_pct', v_m, 'escalao', NULL, 'partes', '[]'::jsonb, 'motivo', 'escaloes_invalidos');
  END IF;
  IF p_modo IS NULL OR p_modo NOT IN ('unica', 'progressivo') OR p_base IS NULL OR p_base NOT IN ('margem', 'venda')
     OR (p_modo = 'progressivo' AND p_base <> 'margem') THEN
    RETURN jsonb_build_object('valor', 0, 'margem_pct', v_m, 'escalao', NULL, 'partes', '[]'::jsonb, 'motivo', 'combinacao_invalida');
  END IF;

  FOR r IN SELECT x.value AS e, (x.ordinality - 1)::integer AS i FROM jsonb_array_elements(p_escaloes) WITH ORDINALITY x ORDER BY x.ordinality LOOP
    v_de := (r.e ->> 'de')::numeric;
    v_tx := (r.e ->> 'taxa')::numeric;
    v_ate := CASE WHEN jsonb_typeof(r.e -> 'ate') = 'number' THEN (r.e ->> 'ate')::numeric END;
    IF r.i = 0 THEN v_primeiro := v_de; END IF;
    IF v_m >= v_de AND (v_ate IS NULL OR v_m < v_ate) THEN
      v_esc := jsonb_build_object('i', r.i, 'de', v_de, 'ate', v_ate, 'taxa', v_tx);
    END IF;
    IF p_modo = 'progressivo' THEN
      v_larg := greatest(0, least(v_m, coalesce(v_ate, v_m)) - v_de);
      IF v_larg > 0 THEN
        v_parte := round(p_venda * v_larg / 100 * v_tx / 100, 2);
        v_partes := v_partes || jsonb_build_array(jsonb_build_object('i', r.i, 'de', v_de, 'ate', v_ate, 'taxa', v_tx, 'pontos', v_larg,
                                                                     'base', round(p_venda * v_larg / 100, 2), 'valor', v_parte));
        v_val := v_val + v_parte;
      END IF;
    END IF;
  END LOOP;

  IF p_modo = 'unica' THEN
    IF v_esc IS NULL THEN
      v_motivo := CASE WHEN v_m < v_primeiro THEN 'abaixo_1o_escalao' ELSE 'acima_ultimo_escalao' END;
      v_val := 0;
    ELSE
      v_val := round(CASE WHEN p_base = 'margem' THEN p_margem_eur ELSE p_venda END * (v_esc ->> 'taxa')::numeric / 100, 2);
      v_partes := jsonb_build_array(v_esc || jsonb_build_object('base', CASE WHEN p_base = 'margem' THEN p_margem_eur ELSE p_venda END, 'valor', v_val));
    END IF;
  ELSIF v_m < v_primeiro THEN
    v_motivo := 'abaixo_1o_escalao';
  END IF;

  -- decisão: margem negativa → comissão 0 (em qualquer modo e base)
  IF p_margem_eur < 0 THEN
    v_val := 0;
    v_motivo := 'margem_negativa';
  END IF;
  RETURN jsonb_build_object('valor', greatest(v_val, 0), 'margem_pct', v_m, 'escalao', v_esc, 'partes', v_partes, 'motivo', v_motivo);
END;
$$;

-- ==============================================================================
-- 4. Tabelas
-- ==============================================================================
CREATE TABLE public.cg_comissao_regras (
  id                       uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id          uuid        NOT NULL REFERENCES public.anew_organizations(id) ON DELETE CASCADE,
  em_vigor_desde           date        NOT NULL CHECK (extract(day FROM em_vigor_desde) = 1),
  base                     text        NOT NULL CHECK (base IN ('margem', 'venda')),
  margem                   text        NOT NULL CHECK (margem IN ('proposta', 'real')),
  modo                     text        NOT NULL CHECK (modo IN ('unica', 'progressivo')),
  vencimento               text        NOT NULL CHECK (vencimento IN ('fecho', 'pagamento', 'fim_obra')),
  estorno                  boolean     NOT NULL DEFAULT true,
  escaloes                 jsonb       NOT NULL CHECK (public.cg_comissao_escaloes_erro(escaloes) IS NULL),
  codigo_processamento_id  uuid,
  nota                     text        CHECK (char_length(nota) <= 400),
  criado_em                timestamptz NOT NULL DEFAULT now(),
  criado_por               uuid,
  CONSTRAINT cg_comissao_regras_org_data_uk UNIQUE (organization_id, em_vigor_desde),
  CONSTRAINT cg_comissao_regras_progressivo_margem_ck CHECK (modo <> 'progressivo' OR base = 'margem'),
  CONSTRAINT cg_comissao_regras_real_fim_obra_ck CHECK (margem <> 'real' OR vencimento = 'fim_obra')
);

CREATE TABLE public.cg_comissao_excecoes (
  regra_id   uuid  NOT NULL REFERENCES public.cg_comissao_regras(id) ON DELETE CASCADE,
  pessoa_id  uuid  NOT NULL,
  escaloes   jsonb NOT NULL CHECK (public.cg_comissao_escaloes_erro(escaloes) IS NULL),
  PRIMARY KEY (regra_id, pessoa_id)
);

ALTER TABLE public.cg_comissao_regras ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cg_comissao_excecoes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cg_comissao_regras, public.cg_comissao_excecoes FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.cg_comissao_regras, public.cg_comissao_excecoes TO service_role;

-- ==============================================================================
-- 5. Permissão nova (só os papéis GLOBAIS super_admin e system_admin)
-- ==============================================================================
INSERT INTO public.anew_permissions
  (code, name, description, category, parent_code, display_order, is_dangerous, scope, supports_scope)
VALUES
  ('controlo_gestao.comissoes.gerir', 'Controlo de Gestão: configurar regras de comissão',
   'Criar novas versões da regra de comissão dos comerciais (escalões, base, vencimento, estorno e exceções por pessoa). As versões antigas nunca mudam.',
   'management_control', 'controlo_gestao.view', 791, false, 'organization', false)
ON CONFLICT (code) DO NOTHING;

DO $conceder$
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
      RAISE EXCEPTION 'CONCEDER: % papéis % globais de sistema (esperado 1).', v_n, v_papel;
    END IF;
    SELECT r.id INTO v_role FROM public.anew_roles r
     WHERE r.code = v_papel AND r.is_system = true AND r.organization_id IS NULL AND r.deleted_at IS NULL;
    -- protect_system_role_permissions só deixa escrever em papéis de sistema com a claim de service_role:
    -- LOCAL e reposta logo a seguir (padrão de 20270131100000). Nenhum trigger é desligado.
    v_prev_claim := current_setting('request.jwt.claims', true);
    PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
    INSERT INTO public.anew_role_permissions (role_id, permission_code, created_by)
    VALUES (v_role, 'controlo_gestao.comissoes.gerir', NULL::uuid)
    ON CONFLICT (role_id, permission_code) DO NOTHING;
    PERFORM set_config('request.jwt.claims', CASE WHEN coalesce(v_prev_claim, '') = '' THEN '{}' ELSE v_prev_claim END, true);
  END LOOP;
END;
$conceder$;

-- ==============================================================================
-- 6. RPCs
-- ==============================================================================
-- Versões (mais recentes primeiro) com exceções, códigos de processamento da organização e pessoas para as exceções.
-- em_vigor_id = versão com a maior data ≤ 1.º dia do mês corrente (Lisboa).
-- pessoas: fichas da organização não apagadas, sem saída (ou saída ≥ hoje), com conta ativa; perfil_comercial = a conta tem
-- o perfil «comercial» ativo e não-cliente na organização (regra de cg_ler_base.q3.comerciais_org, 20270133800000).
CREATE FUNCTION public.cg_comissao_regras_ler(p_org uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_mes date := date_trunc('month', (now() AT TIME ZONE 'Europe/Lisbon'))::date;
BEGIN
  PERFORM public.cg_contexto(p_org);
  RETURN jsonb_build_object(
    'pode_gerir', coalesce(public.has_anew_permission_in_org_or_ancestor(auth.uid(), 'controlo_gestao.comissoes.gerir', p_org), false),
    'em_vigor_id', (SELECT r.id FROM public.cg_comissao_regras r
                     WHERE r.organization_id = p_org AND r.em_vigor_desde <= v_mes
                     ORDER BY r.em_vigor_desde DESC LIMIT 1),
    'versoes', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'id', r.id, 'em_vigor_desde', r.em_vigor_desde, 'base', r.base, 'margem', r.margem, 'modo', r.modo,
               'vencimento', r.vencimento, 'estorno', r.estorno, 'escaloes', r.escaloes,
               'codigo_processamento_id', r.codigo_processamento_id, 'nota', r.nota, 'criado_em', r.criado_em, 'criado_por', r.criado_por,
               'excecoes', coalesce((SELECT jsonb_agg(jsonb_build_object('pessoa_id', x.pessoa_id, 'nome', p.nome_completo, 'escaloes', x.escaloes)
                                                      ORDER BY p.nome_completo NULLS LAST, x.pessoa_id)
                                       FROM public.cg_comissao_excecoes x
                                       LEFT JOIN public.pessoas p ON p.id = x.pessoa_id
                                      WHERE x.regra_id = r.id), '[]'::jsonb))
             ORDER BY r.em_vigor_desde DESC)
        FROM public.cg_comissao_regras r
       WHERE r.organization_id = p_org), '[]'::jsonb),
    'codigos', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', c.id, 'codigo', c.codigo, 'nome', c.nome, 'activo', c.activo) ORDER BY c.codigo, c.nome)
        FROM public.hr_codigos_processamento c
       WHERE c.organization_id = p_org), '[]'::jsonb),
    'pessoas', coalesce((
      SELECT jsonb_agg(jsonb_build_object('pessoa_id', z.id, 'nome', z.nome_completo, 'perfil_comercial', z.perfil)
                       ORDER BY z.perfil DESC, z.nome_completo)
        FROM (SELECT p.id, p.nome_completo,
                     bool_or(EXISTS (SELECT 1 FROM public.anew_memberships m JOIN public.anew_roles ro ON ro.id = m.role_id
                                      WHERE m.user_id = pc.anew_user_id AND m.organization_id = p_org AND m.status = 'active'
                                        AND m.role_is_client IS NOT TRUE AND ro.code = 'comercial' AND ro.deleted_at IS NULL)) AS perfil
                FROM public.pessoas p
                JOIN public.pessoas_contas pc ON pc.pessoa_id = p.id AND pc.organization_id = p_org
                                             AND pc.estado = 'activa' AND pc.revogada_em IS NULL
               WHERE p.organization_id = p_org AND p.deleted_at IS NULL
                 AND (p.data_saida IS NULL OR p.data_saida >= (now() AT TIME ZONE 'Europe/Lisbon')::date)
               GROUP BY p.id, p.nome_completo) z), '[]'::jsonb)
  );
END;
$$;

-- Grava uma versão nova (ou substitui a da mesma data, se ainda não houver comissões confirmadas desde essa data).
-- p_regra: {em_vigor_desde 'AAAA-MM-01' (ou 'AAAA-MM'), base, margem, modo, vencimento, estorno?, escaloes,
--           codigo_processamento_id?, nota?, excecoes?: [{pessoa_id, escaloes}]}
CREATE FUNCTION public.cg_comissao_regras_gravar(p_org uuid, p_regra jsonb)
RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_err text;
  v_txt text;
  v_desde date;
  v_mes date := date_trunc('month', (now() AT TIME ZONE 'Europe/Lisbon'))::date;
  v_cod uuid;
  v_nota text;
  v_antiga public.cg_comissao_regras%ROWTYPE;
  v_conf boolean := false;
  v_id uuid;
  e jsonb;
BEGIN
  PERFORM public.cg_contexto(p_org);
  IF NOT coalesce(public.has_anew_permission_in_org_or_ancestor(v_uid, 'controlo_gestao.comissoes.gerir', p_org), false) THEN
    RAISE EXCEPTION 'Sem permissão para configurar as regras de comissão.'
      USING ERRCODE = '42501', DETAIL = 'É precisa a permissão controlo_gestao.comissoes.gerir nesta organização (ou numa acima).';
  END IF;

  v_err := public.cg_comissao_regra_erro(p_regra);
  IF v_err IS NOT NULL THEN
    RAISE EXCEPTION '%', v_err USING ERRCODE = '22023', HINT = 'Regra de comissão inválida.';
  END IF;

  v_txt := CASE WHEN jsonb_typeof(p_regra -> 'em_vigor_desde') = 'string' THEN p_regra ->> 'em_vigor_desde' END;
  IF v_txt ~ '^[0-9]{4}-[0-9]{2}$' THEN v_txt := v_txt || '-01'; END IF;
  IF v_txt IS NULL OR v_txt !~ '^[0-9]{4}-[0-9]{2}-01$' OR NOT pg_catalog.pg_input_is_valid(v_txt, 'date') THEN
    RAISE EXCEPTION 'em_vigor_desde' USING ERRCODE = '22023', HINT = 'A data de entrada em vigor tem de ser o dia 1 de um mês (AAAA-MM-01).';
  END IF;
  v_desde := v_txt::date;
  IF v_desde < v_mes THEN
    RAISE EXCEPTION 'retroativa' USING ERRCODE = '22023', HINT = 'Não há versões retroativas: a regra só pode entrar em vigor neste mês ou num mês futuro.';
  END IF;

  IF jsonb_typeof(p_regra -> 'nota') = 'string' THEN
    v_nota := nullif(btrim(p_regra ->> 'nota'), '');
  ELSIF p_regra ? 'nota' AND jsonb_typeof(p_regra -> 'nota') <> 'null' THEN
    RAISE EXCEPTION 'nota' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_nota) > 400 THEN
    RAISE EXCEPTION 'nota' USING ERRCODE = '22023', HINT = 'A nota tem no máximo 400 caracteres.';
  END IF;

  IF p_regra ? 'codigo_processamento_id' AND jsonb_typeof(p_regra -> 'codigo_processamento_id') <> 'null' THEN
    IF jsonb_typeof(p_regra -> 'codigo_processamento_id') <> 'string'
       OR NOT pg_catalog.pg_input_is_valid(p_regra ->> 'codigo_processamento_id', 'uuid') THEN
      RAISE EXCEPTION 'codigo_outra_org' USING ERRCODE = '22023';
    END IF;
    v_cod := (p_regra ->> 'codigo_processamento_id')::uuid;
    IF NOT EXISTS (SELECT 1 FROM public.hr_codigos_processamento c WHERE c.id = v_cod AND c.organization_id = p_org) THEN
      RAISE EXCEPTION 'codigo_outra_org' USING ERRCODE = '22023', HINT = 'O código de processamento não é desta organização.';
    END IF;
  END IF;

  IF jsonb_typeof(p_regra -> 'excecoes') = 'array' THEN
    FOR e IN SELECT x FROM jsonb_array_elements(p_regra -> 'excecoes') x LOOP
      IF NOT EXISTS (SELECT 1 FROM public.pessoas p WHERE p.id = (e ->> 'pessoa_id')::uuid AND p.organization_id = p_org AND p.deleted_at IS NULL) THEN
        RAISE EXCEPTION 'pessoa_outra_org' USING ERRCODE = '22023', HINT = 'Exceção para uma pessoa que não é desta organização.';
      END IF;
    END LOOP;
  END IF;

  -- uma escrita de cada vez por organização
  PERFORM pg_advisory_xact_lock(hashtextextended('cg_comissao_regras:' || p_org::text, 0));

  SELECT * INTO v_antiga FROM public.cg_comissao_regras r WHERE r.organization_id = p_org AND r.em_vigor_desde = v_desde;
  IF FOUND THEN
    IF v_antiga.codigo_processamento_id IS NOT NULL THEN
      SELECT EXISTS (
        SELECT 1 FROM public.hr_processamento_lancamentos l
          JOIN public.hr_periodos_processamento pp ON pp.id = l.periodo_id
         WHERE l.organization_id = p_org AND pp.organization_id = p_org
           AND l.codigo_processamento_id = v_antiga.codigo_processamento_id
           AND l.tipo = 'manual' AND l.anulado_em IS NULL
           AND make_date(pp.ano, pp.mes, 1) >= v_desde) INTO v_conf;
    END IF;
    IF NOT v_conf AND to_regclass('public.cg_comissao_confirmacoes') IS NOT NULL THEN
      EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.cg_comissao_confirmacoes c WHERE c.organization_id = $1 AND c.mes >= $2)'
        INTO v_conf USING p_org, v_desde;
    END IF;
    IF v_conf THEN
      RAISE EXCEPTION 'versao_com_confirmadas' USING ERRCODE = '22023',
        HINT = 'Já há comissões confirmadas com esta versão: cria uma versão nova a partir do mês seguinte.';
    END IF;
    DELETE FROM public.cg_comissao_regras r WHERE r.id = v_antiga.id;
  END IF;

  INSERT INTO public.cg_comissao_regras (organization_id, em_vigor_desde, base, margem, modo, vencimento, estorno, escaloes,
                                         codigo_processamento_id, nota, criado_por)
  VALUES (p_org, v_desde, p_regra ->> 'base', p_regra ->> 'margem', p_regra ->> 'modo', p_regra ->> 'vencimento',
          coalesce((p_regra ->> 'estorno')::boolean, true), p_regra -> 'escaloes', v_cod, v_nota, v_uid)
  RETURNING id INTO v_id;

  IF jsonb_typeof(p_regra -> 'excecoes') = 'array' THEN
    INSERT INTO public.cg_comissao_excecoes (regra_id, pessoa_id, escaloes)
    SELECT v_id, (x ->> 'pessoa_id')::uuid, x -> 'escaloes' FROM jsonb_array_elements(p_regra -> 'excecoes') x;
  END IF;
  RETURN v_id;
END;
$$;

-- ==============================================================================
-- 7. Direitos
-- ==============================================================================
REVOKE ALL ON FUNCTION public.cg_comissao_escaloes_erro(jsonb), public.cg_comissao_regra_erro(jsonb),
                       public.cg_comissao_aplicar(jsonb, text, text, numeric, numeric)
  FROM PUBLIC, anon, authenticated, service_role;
-- o CHECK das tabelas chama a validação: quem escreve diretamente (service_role) tem de a poder executar
GRANT EXECUTE ON FUNCTION public.cg_comissao_escaloes_erro(jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.cg_comissao_regras_ler(uuid), public.cg_comissao_regras_gravar(uuid, jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.cg_comissao_regras_ler(uuid), public.cg_comissao_regras_gravar(uuid, jsonb) TO authenticated;

-- ==============================================================================
-- 8. Conferir
-- ==============================================================================
DO $conferir$
DECLARE
  v_n integer;
BEGIN
  IF NOT has_function_privilege('authenticated', 'public.cg_comissao_regras_ler(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.cg_comissao_regras_gravar(uuid, jsonb)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.cg_comissao_regras_ler(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.cg_comissao_regras_gravar(uuid, jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'C1: direitos de execução errados nas RPCs.';
  END IF;
  IF has_function_privilege('authenticated', 'public.cg_comissao_aplicar(jsonb, text, text, numeric, numeric)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.cg_comissao_regra_erro(jsonb)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.cg_comissao_escaloes_erro(jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'C2: funções internas executáveis por anon/authenticated.';
  END IF;
  IF has_table_privilege('authenticated', 'public.cg_comissao_regras', 'SELECT')
     OR has_table_privilege('anon', 'public.cg_comissao_excecoes', 'SELECT')
     OR has_table_privilege('authenticated', 'public.cg_comissao_excecoes', 'INSERT') THEN
    RAISE EXCEPTION 'C3: tabelas acessíveis a anon/authenticated.';
  END IF;
  SELECT count(*) INTO v_n FROM pg_class c WHERE c.oid IN ('public.cg_comissao_regras'::regclass, 'public.cg_comissao_excecoes'::regclass) AND c.relrowsecurity;
  IF v_n <> 2 THEN RAISE EXCEPTION 'C4: RLS não está ligada nas 2 tabelas.'; END IF;
  SELECT count(*) INTO v_n FROM pg_proc p
   WHERE p.oid IN (to_regprocedure('public.cg_comissao_regras_ler(uuid)'), to_regprocedure('public.cg_comissao_regras_gravar(uuid, jsonb)'))
     AND p.prosecdef AND 'search_path=""' = ANY (p.proconfig);
  IF v_n <> 2 THEN RAISE EXCEPTION 'C5: RPCs sem SECURITY DEFINER / search_path vazio.'; END IF;
  SELECT count(DISTINCT r.code) INTO v_n
    FROM public.anew_role_permissions rp JOIN public.anew_roles r ON r.id = rp.role_id
   WHERE rp.permission_code = 'controlo_gestao.comissoes.gerir'
     AND r.organization_id IS NULL AND r.is_system = true AND r.deleted_at IS NULL AND r.code IN ('super_admin', 'system_admin');
  IF v_n <> 2 THEN RAISE EXCEPTION 'C6: controlo_gestao.comissoes.gerir em % de 2 papéis globais.', v_n; END IF;
END;
$conferir$;

NOTIFY pgrst, 'reload schema';

COMMIT;
