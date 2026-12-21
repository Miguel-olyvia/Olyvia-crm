-- ==============================================================================
-- BMLar Beta: o piso de um equipamento aceite escreve-se pelo nome (21/12/2026)
-- ==============================================================================
-- Na 20270168300000, ao aceitar um pedido de «juntar», o equipamento ficava com o piso em número («0»), em vez do nome
-- que a ficha e o ecrã usam («RC»). O 3D juntava-o ao piso certo, mas a etiqueta do piso passava a «0» e o código
-- do ativo saía SEDE-0-... em vez de SEDE-RC-...
--
--  1. A função bmg_beta_alteracao_ativo_decidir passa a escrever RC, Piso n, Cave ou Cave n (igual a nomeDoNivel no ecrã).
--     Mesma assinatura (5 argumentos), mesmas regras e mesmos erros. CREATE OR REPLACE mantém as permissões.
--  2. Corrige o único equipamento já criado assim: «Gerador TESTE pedido» na Sede Teste (teste de 21/12).
--     Antes, guarda-o em copias.bmg_beta_ativos_piso_20261221. O código (SEDE-0-ELET-001) não muda: só se gera ao criar.
--
-- Pode correr mais do que uma vez.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regprocedure('public.bmg_beta_alteracao_ativo_decidir(uuid, boolean, text, text, text)') IS NULL THEN
    RAISE EXCEPTION 'Falta a 20270168300000_bmg_beta_jogo.sql: corra-a primeiro.';
  END IF;
END;
$guardas$;

CREATE OR REPLACE FUNCTION public.bmg_beta_alteracao_ativo_decidir(
  p_id uuid, p_aceitar boolean, p_motivo text DEFAULT NULL, p_categoria text DEFAULT NULL, p_subcategoria text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SET search_path = ''
AS $function$
DECLARE
  r        public.bmg_beta_alteracoes_ativos%ROWTYPE;
  v_ativo  uuid;
  v_nome   text;
  v_x      numeric;
  v_z      numeric;
  v_nivel  integer;
  v_piso   text;
BEGIN
  SELECT * INTO r FROM public.bmg_beta_alteracoes_ativos WHERE id = p_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'BMS056: o pedido não existe ou não o pode decidir.' USING ERRCODE = '42501';
  END IF;
  -- às claras, e não só pela RLS: no dia em que o cliente puder ler os seus pedidos, continua a não os poder decidir
  IF NOT public.bmg_beta_pode_editar(r.organization_id) THEN
    RAISE EXCEPTION 'BMS056: o pedido não existe ou não o pode decidir.' USING ERRCODE = '42501';
  END IF;
  IF r.estado <> 'pendente' THEN
    RAISE EXCEPTION 'BMS051: este pedido já foi decidido por outra pessoa.' USING ERRCODE = '23514';
  END IF;

  IF NOT coalesce(p_aceitar, false) THEN
    UPDATE public.bmg_beta_alteracoes_ativos
       SET estado = 'recusada', motivo_recusa = left(btrim(coalesce(p_motivo, '')), 500)
     WHERE id = r.id;
    RETURN NULL;
  END IF;

  IF r.acao = 'apagar' THEN
    UPDATE public.bmg_beta_ativos SET deleted_at = now()
     WHERE id = r.ativo_id AND edificio_id = r.edificio_id AND organization_id = r.organization_id AND deleted_at IS NULL
    RETURNING id INTO v_ativo;
    IF v_ativo IS NULL THEN
      RAISE EXCEPTION 'BMS055: o equipamento já foi apagado. Recuse o pedido.' USING ERRCODE = '23514';
    END IF;
  ELSE
    v_nome := btrim(coalesce(r.dados ->> 'nome', ''));
    IF length(v_nome) NOT BETWEEN 1 AND 120
       OR jsonb_typeof(r.dados -> 'x') IS DISTINCT FROM 'number' OR jsonb_typeof(r.dados -> 'z') IS DISTINCT FROM 'number'
       OR jsonb_typeof(r.dados -> 'nivel') IS DISTINCT FROM 'number'
       OR coalesce(r.dados ->> 'nivel', '') !~ '^-?[0-9]{1,2}$'
       OR coalesce(r.dados ->> 'forma', '') NOT IN ('avac', 'elevador', 'quadro', 'extintor', 'ups', 'caixa') THEN
      RAISE EXCEPTION 'BMS057: os dados deste pedido não se conseguem ler. Recuse-o e crie o equipamento na ficha.' USING ERRCODE = '23514';
    END IF;
    v_x := round((r.dados ->> 'x')::numeric, 2);
    v_z := round((r.dados ->> 'z')::numeric, 2);
    v_nivel := (r.dados ->> 'nivel')::integer;
    IF abs(v_x) > 300 OR abs(v_z) > 300 OR v_nivel NOT BETWEEN -5 AND 60 THEN
      RAISE EXCEPTION 'BMS057: os dados deste pedido não se conseguem ler. Recuse-o e crie o equipamento na ficha.' USING ERRCODE = '23514';
    END IF;
    -- o piso escreve-se pelo nome, como na ficha e no ecrã (nomeDoNivel em regrasConstrucao.ts): RC, Piso n, Cave, Cave n
    v_piso := CASE WHEN v_nivel = 0 THEN 'RC' WHEN v_nivel = -1 THEN 'Cave' WHEN v_nivel < 0 THEN 'Cave ' || (-v_nivel) ELSE 'Piso ' || v_nivel END;
    INSERT INTO public.bmg_beta_ativos (organization_id, edificio_id, nome, tipo, categoria, subcategoria, piso, pos_x, pos_z)
    VALUES (r.organization_id, r.edificio_id, v_nome, 'equipamento',
            nullif(left(btrim(coalesce(p_categoria, '')), 80), ''), nullif(left(btrim(coalesce(p_subcategoria, '')), 80), ''),
            v_piso, v_x, v_z)
    RETURNING id INTO v_ativo;
  END IF;

  UPDATE public.bmg_beta_alteracoes_ativos SET estado = 'aceite' WHERE id = r.id;
  RETURN v_ativo;
END;
$function$;

-- 2. O gerador do teste de 21/12: cópia e correção
CREATE SCHEMA IF NOT EXISTS copias;
CREATE TABLE IF NOT EXISTS copias.bmg_beta_ativos_piso_20261221 AS
  SELECT a.* FROM public.bmg_beta_ativos a
   WHERE a.edificio_id = '2d3120f5-6086-44d6-a003-41ab06c37c13' AND a.nome = 'Gerador TESTE pedido' AND a.piso = '0';

UPDATE public.bmg_beta_ativos
   SET piso = 'RC'
 WHERE edificio_id = '2d3120f5-6086-44d6-a003-41ab06c37c13' AND nome = 'Gerador TESTE pedido' AND piso = '0' AND deleted_at IS NULL;

DO $verificar$
DECLARE
  v_def text;
  v_sobra integer;
BEGIN
  SELECT pg_get_functiondef('public.bmg_beta_alteracao_ativo_decidir(uuid, boolean, text, text, text)'::regprocedure) INTO v_def;
  IF position('v_piso' IN v_def) = 0 THEN
    RAISE EXCEPTION 'A função não ficou atualizada.';
  END IF;
  SELECT count(*) INTO v_sobra FROM public.bmg_beta_ativos
   WHERE edificio_id = '2d3120f5-6086-44d6-a003-41ab06c37c13' AND nome = 'Gerador TESTE pedido' AND piso = '0' AND deleted_at IS NULL;
  IF v_sobra > 0 THEN
    RAISE EXCEPTION 'O gerador de teste continua com o piso 0.';
  END IF;
END;
$verificar$;

COMMIT;
