-- ==============================================================================
-- APAGAR-demo-f4.sql — remove SÓ a demonstração da Fase 4 BMG — com aprovação
-- ==============================================================================
-- Base: só RH (uetjghdkwbywbftedtth), via rhq.ps1. NUNCA a principal.
-- Apaga: as linhas da F4 com demo = true e TODAS as linhas da F4 dos edifícios de demonstração (incluindo as criadas depois por
-- utilizadores a testar); repõe os mínimos/máximos das arrecadações demo (0 / 0, como na F1); tira a gestora e os técnicos [DEMO] dos
-- edifícios, equipamentos, inspeções e ocorrências demo; e apaga as pessoas [DEMO] e os horários anotados em bmg_demo_registos.
-- Os edifícios, as arrecadações e o stock da Fase 1 ficam (APAGAR-demo-fase1.sql trata deles).
-- Guarda: aborta sem apagar se alguma linha a apagar for de uma organização fora do Grupo BMLar (a Mudelar incluída) ou se
-- uma pessoa anotada não tiver «[DEMO]» no apelido.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $apagar_f4$
DECLARE
  v_grupo uuid; v_arvore uuid[]; v_eds uuid[]; v_pes uuid[]; v_whs uuid[];
BEGIN
  IF to_regclass('public.bmg_equipa_atribuicoes') IS NULL THEN RAISE EXCEPTION 'A0: a Fase 4 não está aplicada.'; END IF;
  SELECT o.id INTO STRICT v_grupo FROM public.anew_organizations o
   WHERE o.name = 'Grupo BMLar' AND o.type = 'holding' AND o.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.anew_hierarchy h WHERE h.child_org_id = o.id);
  WITH RECURSIVE arv AS (SELECT v_grupo AS id UNION SELECT h.child_org_id FROM public.anew_hierarchy h JOIN arv a ON a.id = h.parent_org_id)
  SELECT array_agg(id) INTO v_arvore FROM arv;

  v_eds := ARRAY(SELECT id FROM public.bmg_edificios WHERE demo);
  v_pes := ARRAY(SELECT registo_id FROM public.bmg_demo_registos WHERE tabela = 'pessoas');
  v_whs := ARRAY(SELECT a.warehouse_id FROM public.bmg_arrecadacoes a WHERE a.edificio_id = ANY (v_eds));

  IF EXISTS (SELECT 1 FROM public.pessoas WHERE id = ANY (v_pes) AND (apelido NOT LIKE '%[DEMO]%' OR NOT (organization_id = ANY (v_arvore)))) THEN
    RAISE EXCEPTION 'A1: há pessoas anotadas sem «[DEMO]» ou fora do Grupo BMLar. Nada foi apagado.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_limpeza_tarefas WHERE (demo OR edificio_id = ANY (v_eds)) AND NOT (organization_id = ANY (v_arvore)))
     OR EXISTS (SELECT 1 FROM public.bmg_concierge_turnos WHERE (demo OR edificio_id = ANY (v_eds)) AND NOT (organization_id = ANY (v_arvore)))
     OR EXISTS (SELECT 1 FROM public.bmg_fm_backlog WHERE (demo OR edificio_id = ANY (v_eds)) AND NOT (organization_id = ANY (v_arvore)))
     OR EXISTS (SELECT 1 FROM public.bmg_equipa_atribuicoes WHERE (demo OR edificio_id = ANY (v_eds)) AND NOT (organization_id = ANY (v_arvore))) THEN
    RAISE EXCEPTION 'A1: há linhas a apagar fora do Grupo BMLar. Nada foi apagado.';
  END IF;

  -- F4 nos edifícios demo (ordem das chaves)
  DELETE FROM public.bmg_limpeza_registos WHERE demo OR edificio_id = ANY (v_eds);
  DELETE FROM public.bmg_limpeza_tarefas WHERE demo OR edificio_id = ANY (v_eds);
  DELETE FROM public.bmg_reposicoes WHERE demo OR warehouse_id = ANY (v_whs);
  DELETE FROM public.bmg_consumos WHERE demo OR warehouse_id = ANY (v_whs);
  DELETE FROM public.bmg_concierge_turnos WHERE demo OR edificio_id = ANY (v_eds);
  DELETE FROM public.bmg_concierge_encomendas WHERE demo OR edificio_id = ANY (v_eds);
  DELETE FROM public.bmg_concierge_visitas WHERE demo OR edificio_id = ANY (v_eds);
  DELETE FROM public.bmg_concierge_livro WHERE demo OR edificio_id = ANY (v_eds);
  DELETE FROM public.bmg_fm_backlog WHERE demo OR edificio_id = ANY (v_eds);
  DELETE FROM public.bmg_fm_prazos WHERE demo OR edificio_id = ANY (v_eds);
  DELETE FROM public.bmg_equipa_atribuicoes WHERE demo OR edificio_id = ANY (v_eds) OR pessoa_id = ANY (v_pes);
  DELETE FROM public.bmg_certificacoes WHERE demo OR pessoa_id = ANY (v_pes);

  -- mínimos/máximos das arrecadações demo (o stock e os movimentos da F1 ficam)
  UPDATE public.stocks SET minimum_quantity = 0, maximum_quantity = 0 WHERE warehouse_id = ANY (v_whs);

  -- pessoas [DEMO] fora das linhas da F1
  UPDATE public.bmg_edificios SET gestor_pessoa_id = NULL WHERE gestor_pessoa_id = ANY (v_pes);
  UPDATE public.bmg_equipamentos SET tecnico_pessoa_id = NULL WHERE tecnico_pessoa_id = ANY (v_pes);
  UPDATE public.bmg_inspecoes SET tecnico_pessoa_id = NULL WHERE tecnico_pessoa_id = ANY (v_pes);
  UPDATE public.bmg_ocorrencias SET responsavel_pessoa_id = NULL WHERE responsavel_pessoa_id = ANY (v_pes);

  DELETE FROM public.pessoas_horario_planeado WHERE id IN (SELECT registo_id FROM public.bmg_demo_registos WHERE tabela = 'pessoas_horario_planeado')
                                                 OR pessoa_id = ANY (v_pes);
  DELETE FROM public.pessoas WHERE id = ANY (v_pes);
  DELETE FROM public.bmg_demo_registos WHERE tabela IN ('pessoas', 'pessoas_horario_planeado');

  IF EXISTS (SELECT 1 FROM public.bmg_limpeza_tarefas WHERE demo) OR EXISTS (SELECT 1 FROM public.bmg_concierge_turnos WHERE demo)
     OR EXISTS (SELECT 1 FROM public.bmg_fm_backlog WHERE demo) OR EXISTS (SELECT 1 FROM public.bmg_equipa_atribuicoes WHERE demo)
     OR EXISTS (SELECT 1 FROM public.pessoas WHERE id = ANY (v_pes)) THEN
    RAISE EXCEPTION 'V1: ficaram linhas de demonstração da F4.';
  END IF;
  RAISE NOTICE 'demo F4 apagada: % pessoas', cardinality(v_pes);
END;
$apagar_f4$;

COMMIT;
