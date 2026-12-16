-- ==============================================================================
-- REVERTER-f4.sql — desfaz a Fase 4 BMG (20270164000000…040000) na base RH — SÓ COM APROVAÇÃO EXPRESSA
-- ==============================================================================
-- Base: só RH (uetjghdkwbywbftedtth), via rhq.ps1. NUNCA a principal.
-- APAGA OS DADOS da Fase 4 (limpeza, consumos/reposições, portaria, FM, equipas, certificações). Correr antes APAGAR-demo-f4.sql
-- (pessoas [DEMO], mínimos das arrecadações e gestora/técnicos nos edifícios da F1) se a demonstração foi carregada.
-- O stock e os movimentos do Inventário (consumos CS-…) ficam: são movimentos reais do Inventário.
-- Ordem inversa: 5 → 1. Repõe a bmg_desligar_empresa anterior (md5 eaa19e228b79b422d8795032fd5fc857) e retira as linhas
-- de supabase_migrations.schema_migrations e os ficheiros de supabase/migrations/20270164* (à mão, no git).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

-- 5. Equipas, Agenda e bmg_desligar_empresa
DROP FUNCTION IF EXISTS public.bmg_ler_operacao_carteira(uuid), public.bmg_ler_equipas(uuid), public.bmg_ler_agenda(uuid, date),
  public.bmg_guardar_certificacao(jsonb), public.bmg_terminar_atribuicao(uuid, date), public.bmg_atribuir_pessoa(jsonb),
  public.bmg_agenda_blocos(date, uuid[]), public.bmg_cert_fase(date, jsonb, boolean[], integer, integer);
CREATE OR REPLACE FUNCTION public.bmg_desligar_empresa(p_edificio uuid, p_org uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_e public.bmg_edificios%ROWTYPE;
  v_tem boolean := false;
BEGIN
  SELECT * INTO v_e FROM public.bmg_edificios WHERE id = p_edificio AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir('bmg.edificios.editar', v_e.organization_id, 'desligar empresas do edifício');
  IF p_org = v_e.organization_id THEN
    RAISE EXCEPTION 'BMG008: Não se pode desligar a empresa dona do edifício.' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.bmg_edificio_orgs WHERE edificio_id = p_edificio AND organization_id = p_org) THEN
    RAISE EXCEPTION 'BMG006: A empresa não está ligada a este edifício.' USING ERRCODE = '23514';
  END IF;
  -- registos da empresa no edifício (as tabelas das migrações seguintes, se já existirem)
  IF to_regclass('public.bmg_equipamentos') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.bmg_equipamentos WHERE edificio_id = $1 AND organization_id = $2)
                 OR EXISTS (SELECT 1 FROM public.bmg_inspecoes WHERE edificio_id = $1 AND organization_id = $2)'
      INTO v_tem USING p_edificio, p_org;
  END IF;
  IF NOT v_tem AND to_regclass('public.bmg_ocorrencias') IS NOT NULL THEN
    EXECUTE 'SELECT EXISTS (SELECT 1 FROM public.bmg_ocorrencias WHERE edificio_id = $1 AND organization_id = $2)
                 OR EXISTS (SELECT 1 FROM public.bmg_arrecadacoes WHERE edificio_id = $1 AND organization_id = $2)'
      INTO v_tem USING p_edificio, p_org;
  END IF;
  IF v_tem THEN
    UPDATE public.bmg_edificio_orgs SET ate = greatest(current_date, desde)
     WHERE edificio_id = p_edificio AND organization_id = p_org;
  ELSE
    DELETE FROM public.bmg_edificio_orgs WHERE edificio_id = p_edificio AND organization_id = p_org;
  END IF;
END;
$function$
;

DROP TABLE IF EXISTS public.bmg_certificacoes, public.bmg_equipa_atribuicoes;

-- 4. FM
DROP FUNCTION IF EXISTS public.bmg_ler_fm(uuid), public.bmg_apagar_prazo(uuid), public.bmg_decidir_prazo(uuid, text, text),
  public.bmg_guardar_prazo(jsonb), public.bmg_apagar_backlog(uuid), public.bmg_guardar_backlog(jsonb);
DROP TABLE IF EXISTS public.bmg_fm_prazos, public.bmg_fm_backlog;

-- 3. Concierge
DO $c$ BEGIN
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'bmg-portaria-retencao-diaria') THEN PERFORM cron.unschedule('bmg-portaria-retencao-diaria'); END IF;
END $c$;
DROP FUNCTION IF EXISTS public.bmg_ler_concierge(uuid), public.bmg_rgpd_limpar_portaria(), public.bmg_definir_retencao_portaria(uuid, integer),
  public.bmg_anular_livro(uuid, text), public.bmg_registar_livro(jsonb), public.bmg_apagar_visita(uuid), public.bmg_registar_visita(jsonb),
  public.bmg_apagar_encomenda(uuid), public.bmg_entregar_encomenda(uuid, text), public.bmg_registar_encomenda(jsonb),
  public.bmg_apagar_turno(uuid), public.bmg_guardar_turno(jsonb), public.bmg_turno_min(time, time), public.bmg_retencao_portaria(uuid),
  public.bmg_concierge_exigir_linha(uuid, uuid, text[], text), public.bmg_concierge_exigir(uuid, uuid, text[], text);
DROP TABLE IF EXISTS public.bmg_concierge_livro, public.bmg_concierge_visitas, public.bmg_concierge_encomendas, public.bmg_concierge_turnos,
  public.bmg_config;

-- 2. Limpeza e consumíveis
DROP FUNCTION IF EXISTS public.bmg_ler_reposicoes(uuid, jsonb, integer, integer), public.bmg_produtos_arrecadacao(uuid, text, integer),
  public.bmg_ler_consumiveis(uuid), public.bmg_ler_limpeza(uuid, integer), public.bmg_tratar_reposicao(uuid, text, uuid, text),
  public.bmg_pedir_reposicao(uuid, uuid, numeric, text), public.bmg_registar_consumo(uuid, uuid, numeric, text),
  public.bmg_guardar_consumivel(uuid, uuid, numeric, numeric), public.bmg_criar_arrecadacao(uuid, uuid, text),
  public.bmg_anular_limpeza(uuid, text), public.bmg_limpeza_feita(uuid, date, uuid, text), public.bmg_apagar_tarefa_limpeza(uuid),
  public.bmg_guardar_tarefa_limpeza(jsonb), public.bmg_pessoa_da_sessao(uuid), public.bmg_pessoa_nome(uuid),
  public.bmg_f4_exigir(text[], uuid, uuid, text), public.bmg_f4_pode(text[], uuid, uuid);
DROP TABLE IF EXISTS public.bmg_reposicoes, public.bmg_consumos, public.bmg_limpeza_registos, public.bmg_limpeza_tarefas;

-- 1. Permissões (bmg.equipas.* e bmg.concierge.ver do gestor_fm)
SELECT set_config('request.jwt.claims', '{"role":"service_role"}', true);   -- super_admin/system_admin são papéis de sistema (como em 20270164000000)
DELETE FROM public.anew_role_permissions WHERE permission_code IN ('bmg.equipas.ver', 'bmg.equipas.editar');
DELETE FROM public.anew_role_permissions rp USING public.anew_roles r, public.org_perfil op
 WHERE rp.role_id = r.id AND r.code = 'gestor_fm' AND op.organization_id = r.organization_id AND op.tipo_negocio = 'gestao_fm'
   AND rp.permission_code = 'bmg.concierge.ver';
DELETE FROM public.anew_permissions WHERE code IN ('bmg.equipas.editar', 'bmg.equipas.ver');

SELECT set_config('request.jwt.claims', '', true);
DELETE FROM supabase_migrations.schema_migrations WHERE version IN ('20270164000000', '20270164010000', '20270164020000', '20270164030000', '20270164040000');

DO $v$ BEGIN
  IF md5(pg_get_functiondef('public.bmg_desligar_empresa(uuid, uuid)'::regprocedure)) <> 'eaa19e228b79b422d8795032fd5fc857' THEN
    RAISE EXCEPTION 'V1: bmg_desligar_empresa não ficou igual à anterior.';
  END IF;
END $v$;

COMMIT;
