-- ==============================================================================
-- 20270168800000 — Parâmetros do Método BMG: referência real do custo/hora por perfil (só leitura)
-- ==============================================================================
-- Pedido do utilizador (21/12/2026): no cartão «Custo por perfil» dos Parâmetros do Método BMG, por baixo de cada €/h,
-- mostrar o custo/hora REAL das pessoas técnicas da empresa que faz o serviço (RH, hoje). Não muda nenhum cálculo.
--   taxaTecnico    → BM24        (org_perfil.tipo_negocio = 'manutencao')
--   eurHoraLimpeza → BMClean     ('limpeza')
--   taxaConcierge  → BMConcierge ('concierge')
--   taxaGestor     → sem referência (o RH não tem cargo/ofício de «Gestor FM»; não se inventa regra).
--
-- O que cria (só objetos NOVOS; nada existente é alterado):
--  · bmg_metodo_ref_custo_empresa(p_alvo, p_ver_valores) — interna (sem EXECUTE para anon/authenticated).
--  · bmg_metodo_ref_custos(p_org) — RPC de leitura (authenticated).
-- Regras (as MESMAS do separador Técnicos do Catálogo; nada reinventado):
--  · Por ofício: fn_cat_custo_hora_oficios_det (= fn_cat_custo_hora_oficio_det, a regra do Catálogo), só quando a fonte é
--    'rh' (média das pessoas técnicas com custo no RH). Fonte 'cargo'/'referencia'/'sem' não é «real»: 0 técnicos, sem €/h.
--  · Média da empresa: pessoas ativas com fn_rh_pessoa_tecnico_obra e custo fn_rh_custo_hora_pessoa (o €/h de cada pessoa
--    no Catálogo/RH).
-- Segurança:
--  · Exige bmg.metodo.ver em p_org (bmg_exigir, que também exige o módulo Edifícios ativo).
--  · p_org tem de estar numa árvore (anew_hierarchy) cuja raiz é holding BMG (org_perfil.tipo_negocio='holding'); só se leem
--    empresas dessa árvore, com o módulo Edifícios ativo (as «Beta» ficam de fora: outra árvore e módulo desligado).
--  · Nunca devolve nomes. Regra de privacidade (aprovada 21/12, «A»): sem hr.pessoas.retribuicao.view na empresa-alvo,
--    a média da empresa só sai com 3 ou mais técnicos (senão null, «oculto») e, por ofício, só a contagem de técnicos
--    (€/h sempre null, «oculto»): evita deduzir um salário por diferença entre médias. Com a permissão vê-se tudo.
-- Reversão: DROP FUNCTION public.bmg_metodo_ref_custos(uuid); DROP FUNCTION public.bmg_metodo_ref_custo_empresa(uuid, boolean);
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regprocedure('public.bmg_exigir(text, uuid, text)') IS NULL
     OR to_regprocedure('public.org_modulo_ativo(uuid, text)') IS NULL
     OR to_regprocedure('public.has_anew_permission_in_org(uuid, text, uuid)') IS NULL
     OR to_regprocedure('public.fn_cat_custo_hora_oficios_det(uuid)') IS NULL
     OR to_regprocedure('public.fn_rh_custo_hora_pessoa(uuid, uuid)') IS NULL
     OR to_regprocedure('public.fn_rh_pessoa_tecnico_obra(uuid, uuid)') IS NULL
     OR to_regclass('public.org_perfil') IS NULL OR to_regclass('public.anew_hierarchy') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam funções/tabelas de que esta migração depende.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.anew_permissions WHERE code = 'bmg.metodo.ver')
     OR NOT EXISTS (SELECT 1 FROM public.anew_permissions WHERE code = 'hr.pessoas.retribuicao.view') THEN
    RAISE EXCEPTION 'G1: faltam as permissões bmg.metodo.ver / hr.pessoas.retribuicao.view.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname IN ('bmg_metodo_ref_custos', 'bmg_metodo_ref_custo_empresa')) THEN
    RAISE EXCEPTION 'G2: já há funções com estes nomes (nunca CREATE OR REPLACE aqui).';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. Interna: a referência de uma empresa (sem verificação de permissões — só a RPC abaixo a chama)
-- ==============================================================================
CREATE FUNCTION public.bmg_metodo_ref_custo_empresa(p_alvo uuid, p_ver_valores boolean)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $f$
  WITH tec AS (
    -- as pessoas técnicas ativas da empresa e o €/h de cada uma (o mesmo do RH/Catálogo)
    SELECT public.fn_rh_custo_hora_pessoa(p_alvo, p.id) AS ch
      FROM public.pessoas p
     WHERE p.organization_id = p_alvo AND p.deleted_at IS NULL
       AND (p.data_saida IS NULL OR p.data_saida >= current_date)
       AND public.fn_rh_pessoa_tecnico_obra(p_alvo, p.id)
  ),
  emp AS (
    SELECT count(t.ch)::int AS n, (count(*) - count(t.ch))::int AS sem_custo, round(avg(t.ch), 2) AS media FROM tec t
  ),
  ofi AS (
    -- a regra do separador Técnicos do Catálogo; só a fonte 'rh' é real
    SELECT s.nome,
           CASE WHEN d.fonte = 'rh' THEN d.n ELSE 0 END AS n,
           CASE WHEN d.fonte = 'rh' THEN d.custo_hora END AS ch
      FROM public.fn_cat_custo_hora_oficios_det(p_alvo) d
      JOIN public.ops_skill s ON s.id = d.skill_id AND s.organization_id = p_alvo AND s.ativo
  )
  SELECT jsonb_build_object(
    'organization_id', p_alvo,
    'empresa', (SELECT o.name FROM public.anew_organizations o WHERE o.id = p_alvo),
    'tecnicos', e.n,
    'sem_custo', e.sem_custo,
    've_valores', p_ver_valores,
    'custo_hora', CASE WHEN p_ver_valores OR e.n >= 3 THEN e.media END,
    'oculto', NOT p_ver_valores AND e.n BETWEEN 1 AND 2,
    'oficios', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                   'oficio', x.nome,
                   'tecnicos', x.n,
                   'custo_hora', CASE WHEN p_ver_valores THEN x.ch END,
                   'oculto', NOT p_ver_valores)
                 ORDER BY x.n DESC, x.nome), '[]'::jsonb) FROM ofi x))
  FROM emp e
$f$;
COMMENT ON FUNCTION public.bmg_metodo_ref_custo_empresa(uuid, boolean) IS
  'BMG Método: custo/hora real (RH, hoje) das pessoas técnicas de uma empresa, por ofício. Sem nomes; sem p_ver_valores: média só com 3+ técnicos e ofícios só com a contagem. Interna (só bmg_metodo_ref_custos).';

-- ==============================================================================
-- 2. RPC: as referências das empresas irmãs do Grupo
-- ==============================================================================
CREATE FUNCTION public.bmg_metodo_ref_custos(p_org uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO ''
AS $f$
DECLARE
  v_raiz uuid;
  v_arvore uuid[];
  v_out jsonb := '{}'::jsonb;
  v_tipo text;
  v_alvo uuid;
BEGIN
  PERFORM public.bmg_exigir('bmg.metodo.ver', p_org, 'ver o Método BMG');

  -- a raiz da árvore de p_org (sobe por anew_hierarchy) tem de ser a holding BMG
  WITH RECURSIVE acima AS (
    SELECT p_org AS id, 0 AS nivel
    UNION
    SELECT h.parent_org_id, a.nivel + 1 FROM public.anew_hierarchy h JOIN acima a ON h.child_org_id = a.id WHERE a.nivel < 10
  )
  SELECT a.id INTO v_raiz FROM acima a
   WHERE NOT EXISTS (SELECT 1 FROM public.anew_hierarchy h WHERE h.child_org_id = a.id)
   ORDER BY a.nivel DESC LIMIT 1;

  IF v_raiz IS NULL
     OR NOT EXISTS (SELECT 1 FROM public.org_perfil op WHERE op.organization_id = v_raiz AND op.tipo_negocio = 'holding')
     OR NOT EXISTS (SELECT 1 FROM public.org_perfil op WHERE op.organization_id = p_org) THEN
    RAISE EXCEPTION 'BMG002: Sem permissão para ver as referências de custo nesta empresa.' USING ERRCODE = '42501';
  END IF;

  WITH RECURSIVE abaixo AS (
    SELECT v_raiz AS id, 0 AS nivel
    UNION
    SELECT h.child_org_id, b.nivel + 1 FROM public.anew_hierarchy h JOIN abaixo b ON h.parent_org_id = b.id WHERE b.nivel < 10
  )
  SELECT array_agg(DISTINCT b.id) INTO v_arvore FROM abaixo b;

  FOREACH v_tipo IN ARRAY ARRAY['manutencao', 'limpeza', 'concierge'] LOOP
    SELECT o.id INTO v_alvo
      FROM public.anew_organizations o JOIN public.org_perfil op ON op.organization_id = o.id
     WHERE o.id = ANY (v_arvore) AND o.deleted_at IS NULL AND op.tipo_negocio = v_tipo
       AND public.org_modulo_ativo(o.id, 'bmg_edificios')
     ORDER BY o.name, o.id LIMIT 1;
    v_out := v_out || jsonb_build_object(v_tipo, CASE WHEN v_alvo IS NULL THEN NULL ELSE
               public.bmg_metodo_ref_custo_empresa(v_alvo,
                 public.has_anew_permission_in_org(auth.uid(), 'hr.pessoas.retribuicao.view', v_alvo)) END);
    v_alvo := NULL;
  END LOOP;

  RETURN jsonb_build_object('calculado_em', now(), 'empresas', v_out);
END;
$f$;
COMMENT ON FUNCTION public.bmg_metodo_ref_custos(uuid) IS
  'BMG Método (Parâmetros): referência real do custo/hora por perfil (BM24, BMClean, BMConcierge do mesmo Grupo). Exige bmg.metodo.ver. Só leitura.';

-- ==============================================================================
-- 3. Privilégios
-- ==============================================================================
REVOKE ALL ON FUNCTION public.bmg_metodo_ref_custo_empresa(uuid, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_metodo_ref_custo_empresa(uuid, boolean) TO service_role;
REVOKE ALL ON FUNCTION public.bmg_metodo_ref_custos(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_metodo_ref_custos(uuid) TO authenticated, service_role;

-- ==============================================================================
-- 4. Verificação final
-- ==============================================================================
DO $verificar$
BEGIN
  IF has_function_privilege('authenticated', 'public.bmg_metodo_ref_custo_empresa(uuid, boolean)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_metodo_ref_custo_empresa(uuid, boolean)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_metodo_ref_custos(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_metodo_ref_custos(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V1: privilégios de função errados.';
  END IF;
END;
$verificar$;

NOTIFY pgrst, 'reload schema';

COMMIT;
