-- ============================================================
-- 20270133900000 — Frota: valor de compra da viatura (sem IVA)
-- ============================================================
-- Pedido 03/12/2026: a ficha da viatura não tinha onde guardar o valor da viatura. Fica o valor de compra, sem data
--   (a data da 1.ª matrícula já existe). As viaturas ficam só na Frota (não se cria ativo ligado, ver 20270130200000).
--
-- O que faz:
--   1. fleet_vehicles.purchase_value numeric(12,2), NULL ou >= 0.
--   2. A coluna fica fechada ao authenticated como a renda (20270112801000): a tabela não tem SELECT ao nível da
--      tabela, só nas colunas concedidas, por isso uma coluna nova nasce sem leitura direta. A guarda confirma-o.
--   3. fn_fleet_valor_viaturas(): o valor só a quem tem fleet.costs (o mesmo critério de fn_fleet_custos_viaturas).
--   4. fleet_v_vehicles ganha purchase_value no fim (CREATE OR REPLACE VIEW só acrescenta colunas no fim); o resto
--      da vista é a definição em uso a 03/12/2026, igual, com security_invoker=true. As permissões da vista mantêm-se.
--   5. rpc_fleet_create_vehicle e rpc_fleet_update_vehicle passam a aceitar p_data.purchase_value. Não se reescrevem:
--      parte-se da definição viva (pg_get_functiondef) e acrescenta-se só o valor, para não perder correções
--      posteriores. Se o texto de referência não existir, a migração para (nada fica a meio).
--   Gravar o valor pede fleet.manage, como a renda. Ler pede fleet.costs.
-- Reversão: repor fleet_v_vehicles sem purchase_value; DROP FUNCTION fn_fleet_valor_viaturas();
--   reaplicar as RPCs sem purchase_value; ALTER TABLE fleet_vehicles DROP COLUMN purchase_value.
-- ============================================================
SET lock_timeout = '5s';

-- 1. Coluna ------------------------------------------------------------------
ALTER TABLE public.fleet_vehicles ADD COLUMN IF NOT EXISTS purchase_value numeric(12,2);
DO $c$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fleet_vehicles_purchase_value_check') THEN
    ALTER TABLE public.fleet_vehicles ADD CONSTRAINT fleet_vehicles_purchase_value_check
      CHECK (purchase_value IS NULL OR purchase_value >= 0);
  END IF;
END
$c$;
COMMENT ON COLUMN public.fleet_vehicles.purchase_value IS 'Valor de compra da viatura, sem IVA (€). Só se lê com fleet.costs (fn_fleet_valor_viaturas / fleet_v_vehicles).';

-- 2. Guarda: fechada como a renda ------------------------------------------------
DO $g$
BEGIN
  IF has_table_privilege('authenticated', 'public.fleet_vehicles', 'SELECT')
     OR has_column_privilege('authenticated', 'public.fleet_vehicles', 'purchase_value', 'SELECT') THEN
    RAISE EXCEPTION 'Guarda: o authenticated consegue ler fleet_vehicles.purchase_value diretamente (esperado: fechado como monthly_rent).';
  END IF;
END
$g$;

-- 3. Leitura com fleet.costs ---------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_fleet_valor_viaturas()
 RETURNS TABLE(id uuid, purchase_value numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT v.id, v.purchase_value
  FROM public.fleet_vehicles v
  WHERE v.organization_id IN (SELECT public.get_user_visible_org_ids((SELECT auth.uid())))
    AND v.organization_id IN (SELECT public.get_user_permission_org_ids((SELECT auth.uid()), 'fleet.costs'))
$function$;
REVOKE ALL ON FUNCTION public.fn_fleet_valor_viaturas() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fn_fleet_valor_viaturas() TO authenticated, service_role;

-- 4. Vista ---------------------------------------------------------------------
CREATE OR REPLACE VIEW public.fleet_v_vehicles WITH (security_invoker = true) AS
 SELECT v.id,
    v.organization_id,
    v.plate,
    v.make,
    v.model,
    v.vehicle_type,
    v.vehicle_category,
    v.first_registration_on,
    v.fuel_type,
    v.ownership,
    v.lessor_supplier_id,
    (cr.monthly_rent)::numeric(12,2) AS monthly_rent,
    v.model_year,
    v.odometer_km,
    v.odometer_read_on,
    v.status,
    v.status_reason,
    v.required_licence,
    v.cost_center_id,
    v.cost_center_label,
    v.personal_use,
    v.is_pool,
    v.schedule_resource_id,
    v.warehouse_id,
    v.asset_id,
    a.id AS current_assignment_id,
    a.kind AS current_assignment_kind,
    a.driver_id AS current_driver_id,
    d.full_name AS current_driver_name,
    ins.valid_until AS insurance_until,
    ins.reference AS insurance_policy_no,
    ins.provider_supplier_id AS insurer_supplier_id,
    ipo.valid_until AS inspection_until,
    iuc.valid_until AS road_tax_until,
    COALESCE(iuc.is_exempt, false) AS road_tax_exempt,
    lc.valid_until AS contract_ends_on,
    p.every_km AS service_every_km,
    p.every_months AS service_every_months,
    p.last_km AS service_last_km,
    p.last_done_on AS service_last_on,
    (p.last_km + p.every_km) AS service_next_km,
    ((p.last_done_on + make_interval(months => p.every_months)))::date AS service_next_on,
    (pv.purchase_value)::numeric(12,2) AS purchase_value
   FROM fleet_vehicles v
     LEFT JOIN fleet_assignments a ON a.id = fn_fleet_assignment_at(v.id, CURRENT_DATE)
     LEFT JOIN fleet_drivers d ON d.id = a.driver_id
     LEFT JOIN fleet_compliance ins ON ins.vehicle_id = v.id AND ins.kind = 'insurance'::text AND ins.is_current
     LEFT JOIN fleet_compliance ipo ON ipo.vehicle_id = v.id AND ipo.kind = 'inspection'::text AND ipo.is_current
     LEFT JOIN fleet_compliance iuc ON iuc.vehicle_id = v.id AND iuc.kind = 'road_tax'::text AND iuc.is_current
     LEFT JOIN fleet_compliance lc ON lc.vehicle_id = v.id AND lc.kind = 'lease_contract'::text AND lc.is_current
     LEFT JOIN fleet_maintenance_plans p ON p.vehicle_id = v.id AND p.kind = 'service'::text AND p.is_active
     LEFT JOIN fn_fleet_custos_viaturas() cr(id, monthly_rent) ON cr.id = v.id
     LEFT JOIN fn_fleet_valor_viaturas() pv(id, purchase_value) ON pv.id = v.id
  WHERE v.deleted_at IS NULL;

-- 5. RPCs: acrescentar purchase_value à definição viva ----------------------------
DO $rpc$
DECLARE
  d0 text; d text;
  -- criar: validar antes do INSERT e gravar no UPDATE final (warehouse/recurso), que já corre sobre a viatura nova
  a1 text := 'INSERT INTO public.fleet_vehicles (organization_id, plate';
  b1 text := 'UPDATE public.fleet_vehicles SET warehouse_id = v_wh, schedule_resource_id = v_res WHERE id = v_id;';
  -- editar
  a2 text := 'notes              = CASE WHEN p_data ? ''notes'' THEN NULLIF(p_data ->> ''notes'', '''') ELSE notes END';
  val text := E'  IF NULLIF(p_data ->> ''purchase_value'', '''')::numeric < 0 THEN\n    RAISE EXCEPTION ''O valor da viatura não pode ser negativo.'' USING ERRCODE = ''check_violation'';\n  END IF;\n\n  ';
BEGIN
  -- rpc_fleet_create_vehicle
  d0 := pg_get_functiondef('public.rpc_fleet_create_vehicle(uuid,jsonb)'::regprocedure);
  IF position('purchase_value' IN d0) = 0 THEN
    IF (length(d0) - length(replace(d0, a1, ''))) / length(a1) <> 1 OR (length(d0) - length(replace(d0, b1, ''))) / length(b1) <> 1 THEN
      RAISE EXCEPTION 'Guarda: rpc_fleet_create_vehicle mudou (texto de referência não encontrado uma só vez). Rever à mão.';
    END IF;
    d := replace(d0, a1, val || a1);
    d := replace(d, b1, 'UPDATE public.fleet_vehicles SET warehouse_id = v_wh, schedule_resource_id = v_res, purchase_value = NULLIF(p_data ->> ''purchase_value'', '''')::numeric WHERE id = v_id;');
    EXECUTE d;
  END IF;

  -- rpc_fleet_update_vehicle
  d0 := pg_get_functiondef('public.rpc_fleet_update_vehicle(uuid,jsonb)'::regprocedure);
  IF position('purchase_value' IN d0) = 0 THEN
    IF (length(d0) - length(replace(d0, a2, ''))) / length(a2) <> 1 THEN
      RAISE EXCEPTION 'Guarda: rpc_fleet_update_vehicle mudou (texto de referência não encontrado uma só vez). Rever à mão.';
    END IF;
    d := replace(d0, 'PERFORM public.fn_fleet_assert(v.organization_id, ARRAY[''fleet.manage'']);',
                 'PERFORM public.fn_fleet_assert(v.organization_id, ARRAY[''fleet.manage'']);' || E'\n' || replace(val, E'\n\n  ', E'\n'));
    d := replace(d, a2, a2 || E',\n    purchase_value     = CASE WHEN p_data ? ''purchase_value'' THEN NULLIF(p_data ->> ''purchase_value'', '''')::numeric ELSE purchase_value END');
    EXECUTE d;
  END IF;
END
$rpc$;

NOTIFY pgrst, 'reload schema';
