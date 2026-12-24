-- ==============================================================================
-- 20270171100000 — BMG Beta: cada empresa vê os seus clientes (24/12/2026)
-- ==============================================================================
-- Os clientes são todos da BMG Services. Aqui diz-se que empresas trabalham em cada um, e com que número de cliente (a mesma casa pode ser o 173 na
-- BMGest e o 206 na BM24). A BMG Services vê todos; cada empresa de baixo vê só os seus: nome, contacto e edifícios. Não vê NIF, notas nem valores.
-- 1. bmg_beta_cliente_empresas: a ligação. 2. bmg_beta_clientes_da_empresa(org): a lista de uma empresa. 3. bmg_beta_cliente_empresas_gravar.
-- Dos edifícios vê o nome e a morada; só abre (planta, 3D, ativos) aqueles onde tem trabalho, como até aqui: as regras de leitura não mudam.
-- Não altera dados. SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_beta_clientes') IS NULL OR to_regclass('public.bmg_beta_tarefas') IS NULL THEN
    RAISE EXCEPTION 'G1: falta a operação da BMG Beta.';
  END IF;
  IF to_regclass('public.bmg_beta_cliente_empresas') IS NOT NULL THEN RAISE EXCEPTION 'G2: esta migração já correu.'; END IF;
END;
$guardas$;

CREATE TABLE public.bmg_beta_cliente_empresas (
  organization_id  uuid NOT NULL REFERENCES public.anew_organizations (id) ON DELETE RESTRICT,
  cliente_id       uuid NOT NULL,
  empresa_id       uuid NOT NULL REFERENCES public.anew_organizations (id) ON DELETE RESTRICT,
  -- o número de cliente nessa empresa. Não é único: nos ficheiros há números repetidos
  codigo           text NULL CHECK (codigo IS NULL OR length(btrim(codigo)) BETWEEN 1 AND 40),
  created_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid NULL DEFAULT auth.uid(),
  PRIMARY KEY (cliente_id, empresa_id),
  CONSTRAINT bmg_beta_cliente_empresas_cliente_fkey FOREIGN KEY (cliente_id, organization_id)
    REFERENCES public.bmg_beta_clientes (id, organization_id) ON DELETE CASCADE
);
CREATE INDEX bmg_beta_cliente_empresas_empresa_idx ON public.bmg_beta_cliente_empresas (empresa_id, cliente_id);
CREATE INDEX bmg_beta_cliente_empresas_org_idx ON public.bmg_beta_cliente_empresas (organization_id);

ALTER TABLE public.bmg_beta_cliente_empresas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bmg_beta_cliente_empresas FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.bmg_beta_cliente_empresas TO authenticated;
GRANT ALL ON public.bmg_beta_cliente_empresas TO service_role;
-- só a mãe lê a tabela (saber que outras empresas lá trabalham é dela); as outras leem pela função em baixo. Escreve-se só pela função.
CREATE POLICY bmg_beta_cliente_empresas_ler ON public.bmg_beta_cliente_empresas FOR SELECT TO authenticated
  USING (public.bmg_beta_membro(organization_id) AND public.org_modulo_ativo(organization_id, 'bmg_crm'));

-- Os clientes de uma empresa de baixo: os que lhe foram ligados e aqueles onde já trabalha. Do cliente ligado vêm todos os edifícios; do outro, só
-- aqueles onde trabalha. «abre» diz em quais tem trabalho: são os que as regras de leitura lhe deixam abrir.
CREATE FUNCTION public.bmg_beta_clientes_da_empresa(p_org uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF (SELECT auth.uid()) IS NULL OR p_org IS NULL OR NOT public.bmg_beta_membro(p_org) OR NOT public.org_modulo_ativo(p_org, 'bmg_edificios_trabalho') THEN
    RAISE EXCEPTION 'BMS104: sem permissão para ver os clientes desta empresa.' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce((
    WITH trabalho AS (
      SELECT a.edificio_id FROM public.bmg_beta_ativos a WHERE a.empresa_responsavel_id = p_org AND a.deleted_at IS NULL
      UNION SELECT r.edificio_id FROM public.bmg_beta_rotinas r WHERE r.empresa_responsavel_id = p_org AND r.deleted_at IS NULL
      UNION SELECT t.edificio_id FROM public.bmg_beta_tarefas t WHERE t.empresa_responsavel_id = p_org AND t.deleted_at IS NULL
    ), dela AS (
      SELECT l.cliente_id, l.codigo, true AS ligado FROM public.bmg_beta_cliente_empresas l WHERE l.empresa_id = p_org
      UNION ALL
      SELECT DISTINCT e.cliente_id, NULL::text, false FROM trabalho w JOIN public.bmg_beta_edificios e ON e.id = w.edificio_id AND e.deleted_at IS NULL
       WHERE NOT EXISTS (SELECT 1 FROM public.bmg_beta_cliente_empresas l WHERE l.empresa_id = p_org AND l.cliente_id = e.cliente_id)
    )
    SELECT jsonb_agg(jsonb_build_object(
             'id', c.id, 'nome', c.nome, 'codigo', d.codigo, 'contacto_nome', c.contacto_nome, 'contacto_telefone', c.contacto_telefone, 'contacto_email', c.contacto_email,
             'edificios', coalesce((SELECT jsonb_agg(jsonb_build_object('id', e.id, 'nome', e.nome, 'sigla', e.sigla, 'morada', e.morada, 'abre', e.id IN (SELECT w.edificio_id FROM trabalho w)) ORDER BY e.nome)
                                      FROM public.bmg_beta_edificios e
                                     WHERE e.cliente_id = c.id AND e.deleted_at IS NULL AND (d.ligado OR e.id IN (SELECT w.edificio_id FROM trabalho w))), '[]'::jsonb)
           ) ORDER BY c.nome, c.id)
      FROM dela d JOIN public.bmg_beta_clientes c ON c.id = d.cliente_id AND c.deleted_at IS NULL
  ), '[]'::jsonb);
END;
$function$;

-- As empresas de um cliente, de uma vez: [{"empresa_id": "…", "codigo": "173"}]. O que não vier na lista sai.
CREATE FUNCTION public.bmg_beta_cliente_empresas_gravar(p_cliente uuid, p_empresas jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_org uuid;
BEGIN
  SELECT c.organization_id INTO v_org FROM public.bmg_beta_clientes c WHERE c.id = p_cliente AND c.deleted_at IS NULL FOR UPDATE;
  IF (SELECT auth.uid()) IS NULL OR v_org IS NULL OR NOT public.bmg_beta_pode_editar(v_org) THEN
    RAISE EXCEPTION 'BMS104: sem permissão para editar este cliente.' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(p_empresas) IS DISTINCT FROM 'array' OR jsonb_array_length(p_empresas) > 10 THEN
    RAISE EXCEPTION 'BMS901: a lista de empresas não está certa.' USING ERRCODE = '23514';
  END IF;
  IF (SELECT count(*) <> count(DISTINCT x ->> 'empresa_id') FROM jsonb_array_elements(p_empresas) x) THEN
    RAISE EXCEPTION 'BMS901: a mesma empresa está duas vezes na lista.' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_empresas) x
              WHERE NOT EXISTS (SELECT 1 FROM public.anew_hierarchy h
                                  JOIN public.org_perfil op ON op.organization_id = h.child_org_id AND op.tipo_negocio IN ('limpeza', 'manutencao', 'concierge')
                                 WHERE h.parent_org_id = v_org AND lower(h.relationship_type) = 'parent_of' AND h.child_org_id::text = x ->> 'empresa_id')) THEN
    RAISE EXCEPTION 'BMS901: só se podem ligar as empresas da BMG Services.' USING ERRCODE = '23514';
  END IF;
  DELETE FROM public.bmg_beta_cliente_empresas l
   WHERE l.cliente_id = p_cliente AND l.empresa_id::text NOT IN (SELECT x ->> 'empresa_id' FROM jsonb_array_elements(p_empresas) x);
  INSERT INTO public.bmg_beta_cliente_empresas (organization_id, cliente_id, empresa_id, codigo)
  SELECT v_org, p_cliente, (x ->> 'empresa_id')::uuid, nullif(left(btrim(coalesce(x ->> 'codigo', '')), 40), '')
    FROM jsonb_array_elements(p_empresas) x
  ON CONFLICT (cliente_id, empresa_id) DO UPDATE SET codigo = EXCLUDED.codigo;
END;
$function$;

REVOKE ALL ON FUNCTION public.bmg_beta_clientes_da_empresa(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.bmg_beta_cliente_empresas_gravar(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bmg_beta_clientes_da_empresa(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_beta_cliente_empresas_gravar(uuid, jsonb) TO authenticated;

-- ==============================================================================
-- Ensaio: liga um cliente a uma empresa, lê como ela e desfaz tudo
-- ==============================================================================
DO $ensaio$
DECLARE
  q record; v_ok boolean; v_cli uuid; v_emp uuid; v_org uuid; r jsonb;
BEGIN
  SELECT c.id, c.organization_id, h.child_org_id INTO v_cli, v_org, v_emp
    FROM public.bmg_beta_clientes c
    JOIN public.anew_hierarchy h ON h.parent_org_id = c.organization_id AND lower(h.relationship_type) = 'parent_of'
    JOIN public.org_perfil op ON op.organization_id = h.child_org_id AND op.tipo_negocio IN ('limpeza', 'manutencao', 'concierge')
   WHERE c.deleted_at IS NULL AND public.org_modulo_ativo(h.child_org_id, 'bmg_edificios_trabalho') LIMIT 1;
  IF v_cli IS NULL THEN RAISE NOTICE 'Ensaio saltado: não há clientes ou empresas.'; RETURN; END IF;
  FOR q IN SELECT u.auth_user_id FROM public.anew_memberships m JOIN public.anew_users u ON u.id = m.user_id AND u.deleted_at IS NULL AND u.auth_user_id IS NOT NULL
            WHERE m.organization_id = v_org AND m.status = 'active' AND m.role_is_client IS NOT TRUE LIMIT 200
  LOOP
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', q.auth_user_id, 'role', 'authenticated')::text, true);
    v_ok := public.bmg_beta_pode_editar(v_org) AND public.bmg_beta_membro(v_emp);
    EXIT WHEN v_ok;
  END LOOP;
  IF v_ok IS NOT TRUE THEN
    PERFORM set_config('request.jwt.claims', '', true);
    RAISE NOTICE 'Ensaio saltado: ninguém edita na BMG Services e é também da empresa.'; RETURN;
  END IF;
  BEGIN
    PERFORM public.bmg_beta_cliente_empresas_gravar(v_cli, jsonb_build_array(jsonb_build_object('empresa_id', v_emp, 'codigo', ' 173 ')));
    SELECT x INTO r FROM jsonb_array_elements(public.bmg_beta_clientes_da_empresa(v_emp)) x WHERE x ->> 'id' = v_cli::text;
    IF r IS NULL OR r ->> 'codigo' IS DISTINCT FROM '173' OR r ? 'nif' OR r ? 'notas' THEN RAISE EXCEPTION 'E1: a empresa não vê o cliente como devia: %', r; END IF;
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_cliente_empresas_gravar(v_cli, jsonb_build_array(jsonb_build_object('empresa_id', gen_random_uuid())));
    EXCEPTION WHEN check_violation THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E2: ligou uma empresa que não é da BMG Services'; END IF;
    PERFORM public.bmg_beta_cliente_empresas_gravar(v_cli, '[]'::jsonb);
    IF EXISTS (SELECT 1 FROM public.bmg_beta_cliente_empresas l WHERE l.cliente_id = v_cli) THEN RAISE EXCEPTION 'E3: a ligação não saiu'; END IF;
    RAISE EXCEPTION USING ERRCODE = 'BMSXX', MESSAGE = 'desfazer';
  EXCEPTION WHEN SQLSTATE 'BMSXX' THEN NULL;
  END;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  v_ok := false;
  BEGIN PERFORM public.bmg_beta_clientes_da_empresa(v_emp); EXCEPTION WHEN insufficient_privilege THEN v_ok := true; END;
  IF NOT v_ok THEN RAISE EXCEPTION 'E4: os clientes abriram a quem não é da empresa'; END IF;
  PERFORM set_config('request.jwt.claims', '', true);
END;
$ensaio$;

DO $verificar$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.bmg_beta_clientes_da_empresa(uuid)', 'public.bmg_beta_cliente_empresas_gravar(uuid,jsonb)'] LOOP
    IF has_function_privilege('anon', f, 'EXECUTE') THEN RAISE EXCEPTION 'V1: % ficou aberta a quem não entrou.', f; END IF;
  END LOOP;
  IF has_table_privilege('authenticated', 'public.bmg_beta_cliente_empresas', 'INSERT, UPDATE, DELETE') OR has_table_privilege('anon', 'public.bmg_beta_cliente_empresas', 'SELECT') THEN
    RAISE EXCEPTION 'V2: a ligação ficou aberta demais.';
  END IF;
END;
$verificar$;

NOTIFY pgrst, 'reload schema';
COMMIT;
