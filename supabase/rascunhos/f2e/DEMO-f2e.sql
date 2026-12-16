-- ==============================================================================
-- DEMO-f2e.sql — dados de DEMONSTRAÇÃO da F2e BMG (diagnóstico por problemas)
-- ==============================================================================
-- Base: só RH (uetjghdkwbywbftedtth), via vault/auditoria-permissoes/rhq.ps1. NUNCA a principal.
-- Depende de 20270163400000/410000/420000 e da demonstração da F2 (leads [DEMO]).
--
-- Escrito pelas PRÓPRIAS RPC (bmg_diag_adicionar / editar / marcar_proposta), como o administrador de sistema mais antigo
-- com associação ativa na BMGest (o autor das outras demonstrações), personificado com request.jwt.claims + SET LOCAL ROLE
-- authenticated. Cada problema criado fica anotado em bmg_demo_registos (tabela 'problema_diag_doise'), para o
-- APAGAR-demo-f2e.sql apagar só estes (os problemas migrados do diagnóstico antigo ficam).
--
-- O que fica (só leads abertas):
--  · LD-2026-0003 (Hotelaria, S3+S4, sem diagnóstico antigo): 3 problemas da biblioteca + 1 manual com citação do cliente;
--    2 completos e 2 por completar; 3 na proposta.
--  · LD-2026-0004 (Seguradoras, em R1): 1 problema só com título (diagnóstico por completar: 0 %).
--  · LD-2026-0005 (Banca): 2 problemas da biblioteca completos (manutenção S2 e limpeza S3).
--  · LD-2026-0007 (Embaixada, em Diagnóstico, S3+S4): 4 problemas com zona e fotografia do levantamento, um deles de
--    manutenção (S2), que não está em nenhum pacote da lead → a cobertura mostra «fora do pacote»; 4 na proposta.
--  · LD-2026-0008 (Residência, Orçamento, Best): além do problema migrado (sem serviço), 2 problemas da biblioteca fora da
--    proposta.
-- Remoção: APAGAR-demo-f2e.sql.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE FUNCTION pg_temp.quem(p_uid uuid) RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  EXECUTE 'RESET ROLE';
  IF p_uid IS NULL THEN PERFORM set_config('request.jwt.claims', '', true); RETURN; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', p_uid, 'role', 'authenticated')::text, true);
  EXECUTE 'SET LOCAL ROLE authenticated';
END;
$f$;

CREATE TEMP TABLE t_demo (id uuid) ON COMMIT DROP;
GRANT ALL ON t_demo TO authenticated;

-- problema a partir da biblioteca em vigor (pelo código), com campos extra
CREATE FUNCTION pg_temp.da_bib(p_lead uuid, p_codigo text, p_extra jsonb DEFAULT '{}') RETURNS uuid LANGUAGE plpgsql AS $f$
DECLARE
  v_sug uuid;
  v_p uuid;
BEGIN
  SELECT i.id INTO v_sug FROM public.bmg_diag_bib_itens i JOIN public.bmg_diag_bib_versoes v ON v.id = i.versao_id
    JOIN public.bmg_oportunidades o ON o.organization_id = v.organization_id
   WHERE o.id = p_lead AND v.estado = 'validada' AND i.codigo = p_codigo;
  IF v_sug IS NULL THEN RAISE EXCEPTION 'D4: % não está na biblioteca em vigor.', p_codigo; END IF;
  v_p := (public.bmg_diag_adicionar(p_lead, '{}'::jsonb, v_sug) #>> '{problema,id}')::uuid;
  IF p_extra <> '{}'::jsonb THEN PERFORM public.bmg_diag_editar(v_p, p_extra); END IF;
  INSERT INTO t_demo VALUES (v_p);
  RETURN v_p;
END;
$f$;
CREATE FUNCTION pg_temp.manual(p_lead uuid, p_dados jsonb) RETURNS uuid LANGUAGE plpgsql AS $f$
DECLARE
  v_p uuid;
BEGIN
  v_p := (public.bmg_diag_adicionar(p_lead, p_dados) #>> '{problema,id}')::uuid;
  INSERT INTO t_demo VALUES (v_p);
  RETURN v_p;
END;
$f$;
GRANT EXECUTE ON FUNCTION pg_temp.da_bib(uuid, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION pg_temp.manual(uuid, jsonb) TO authenticated;

DO $demo$
DECLARE
  v_bmgest uuid; v_actor uuid;
  l3 uuid; l4 uuid; l5 uuid; l7 uuid; l8 uuid;
  z uuid[]; f uuid[];
  p uuid;
BEGIN
  IF to_regclass('public.bmg_op_problemas') IS NULL THEN RAISE EXCEPTION 'D1: faltam as migrações 2027016340*–42*.'; END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_demo_registos WHERE tabela = 'problema_diag_doise') THEN
    RAISE EXCEPTION 'D2: já há demonstração da F2e (correr APAGAR-demo-f2e.sql antes de repetir).';
  END IF;
  SELECT organization_id INTO STRICT v_bmgest FROM public.bmg_oportunidades WHERE demo AND numero = 'LD-2026-0007';
  SELECT u.auth_user_id INTO STRICT v_actor FROM public.anew_users u JOIN public.anew_memberships m ON m.user_id = u.id
    JOIN public.anew_roles rr ON rr.id = m.role_id
   WHERE m.organization_id = v_bmgest AND m.status = 'active' AND rr.code = 'system_admin' AND u.deleted_at IS NULL
   ORDER BY u.created_at, u.id LIMIT 1;
  SELECT id INTO STRICT l3 FROM public.bmg_oportunidades WHERE demo AND numero = 'LD-2026-0003' AND resultado IS NULL;
  SELECT id INTO STRICT l4 FROM public.bmg_oportunidades WHERE demo AND numero = 'LD-2026-0004' AND resultado IS NULL;
  SELECT id INTO STRICT l5 FROM public.bmg_oportunidades WHERE demo AND numero = 'LD-2026-0005' AND resultado IS NULL;
  SELECT id INTO STRICT l7 FROM public.bmg_oportunidades WHERE demo AND numero = 'LD-2026-0007' AND resultado IS NULL;
  SELECT id INTO STRICT l8 FROM public.bmg_oportunidades WHERE demo AND numero = 'LD-2026-0008' AND resultado IS NULL;
  z := ARRAY(SELECT x.linha_id FROM public.bmg_quest_linhas_lead(l7, 'zonas') x ORDER BY x.ordem);
  f := ARRAY(SELECT x.linha_id FROM public.bmg_quest_linhas_lead(l7, 'fotos') x ORDER BY x.ordem);
  IF cardinality(z) < 2 OR cardinality(f) < 1 THEN RAISE EXCEPTION 'D3: a LD-2026-0007 não tem zonas/fotografias do levantamento.'; END IF;

  PERFORM pg_temp.quem(v_actor);

  -- LD-2026-0003 · Hotelaria
  p := pg_temp.da_bib(l3, 'limp_qualidade', '{"espaco_texto": "Quartos e corredores dos pisos 2 a 5", "na_proposta": true}');
  p := pg_temp.da_bib(l3, 'port_emergencia', '{"na_proposta": true}');
  p := pg_temp.da_bib(l3, 'fm_comunicacao_tardia', '{"solucao": null, "resultado": null}');
  p := pg_temp.manual(l3, '{"titulo": "[DEMO] Hóspedes queixam-se do ruído do carro de limpeza de madrugada", "area": "limpeza", "gravidade": "baixa",
                           "prova_citacao": "«Já tivemos três reclamações no booking por causa do barulho às 7h.»", "servico": "S3", "na_proposta": true}');

  -- LD-2026-0004 · Seguradoras (R1): só o título
  p := pg_temp.manual(l4, '{"titulo": "[DEMO] Edifício-sede com três prestadores e nenhum responsável único", "area": "gestao_fm"}');

  -- LD-2026-0005 · Banca
  p := pg_temp.da_bib(l5, 'man_sem_preventiva', '{"gravidade": "alta", "na_proposta": true}');
  p := pg_temp.da_bib(l5, 'limp_substituicao', '{"na_proposta": true}');

  -- LD-2026-0007 · Embaixada (em Diagnóstico), com zonas e fotografias do levantamento
  p := pg_temp.da_bib(l7, 'port_sem_supervisao', jsonb_build_object('espaco_linha_id', z[1], 'prova_foto_linha_id', f[1], 'na_proposta', true,
                       'prova_citacao', '«O vigilante da noite está sozinho e ninguém confirma as rondas.»'));
  p := pg_temp.da_bib(l7, 'limp_superficies', jsonb_build_object('espaco_linha_id', z[2], 'na_proposta', true));
  p := pg_temp.da_bib(l7, 'port_emergencia', '{"na_proposta": true}');
  p := pg_temp.da_bib(l7, 'man_avac_avarias', jsonb_build_object('espaco_linha_id', z[cardinality(z)], 'na_proposta', true,
                       'prova_citacao', '«O ar condicionado da sala de reuniões avaria todos os verões.»'));

  -- LD-2026-0008 · Residência (Orçamento): problemas extra, fora da proposta (o migrado já lá está)
  p := pg_temp.da_bib(l8, 'man_elevadores');
  p := pg_temp.da_bib(l8, 'limp_consumiveis', '{"gravidade": "baixa"}');

  PERFORM pg_temp.quem(NULL);
  INSERT INTO public.bmg_demo_registos (tabela, registo_id) SELECT 'problema_diag_doise', id FROM t_demo;
END;
$demo$;

SELECT jsonb_agg(jsonb_build_object('lead', o.numero, 'estado', public.bmg_diag_estado(o.id),
         'problemas', (SELECT jsonb_agg(jsonb_build_object('titulo', left(p.titulo, 60), 'servico', p.servico, 'origem', p.origem, 'na_proposta', p.na_proposta)
                                        ORDER BY p.ordem) FROM public.bmg_op_problemas p WHERE p.oportunidade_id = o.id)) ORDER BY o.numero) AS demo_f2e
  FROM public.bmg_oportunidades o
 WHERE EXISTS (SELECT 1 FROM public.bmg_op_problemas p JOIN public.bmg_demo_registos d ON d.registo_id = p.id AND d.tabela = 'problema_diag_doise'
                WHERE p.oportunidade_id = o.id);

COMMIT;
