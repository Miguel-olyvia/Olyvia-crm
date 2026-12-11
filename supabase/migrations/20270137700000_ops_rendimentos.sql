-- =============================================================================
-- Operações — RENDIMENTOS DAS EQUIPAS (estrutura e funções, SEM DADOS).
-- Base de RH (uetjghdkwbywbftedtth). Cópia para colar à mão: Downloads «SQL rendimentos das equipas 2026-12-11.sql».
-- =============================================================================
--
-- Pedido (11/12, análise da gestora de obra ao plano da obra 1048): o tempo de uma tarefa depende da medida (m²) e de quem a faz. Em vez de
-- horas fixas por microtarefa, o plano gerado usa o rendimento da equipa (m² por hora, ou horas por casa de banho). Os supervisores dizem o
-- rendimento médio de hoje, por tarefa e por pessoa (o levantamento, no ecrã «Rendimentos das equipas» em /tecnicos).
-- Sem valores gravados, a app usa os da gestora, marcados «a confirmar pelos supervisores» (src/emylia/rendimentos.ts).
--
-- O que cria:
--   1. Tabela ops_rendimentos (fechada: RLS ligada, nenhum privilégio para anon nem authenticated; só as funções lêem e escrevem):
--        organization_id, tipo (o rendimento: demolicaoRevestimento, aplicacaoPavimento…), alvo («empresa», «tec:<id>» ou «equipa:<id>»),
--        valor, origem (gestora, supervisor, obra), confirmado, nota, quem (quem deu o valor), atualizado_em, atualizado_por.
--        Chave: (organization_id, tipo, alvo).
--   2. Duas funções SECURITY DEFINER (search_path fixo, filtro por organização dentro de cada uma):
--        ops_ler_rendimentos(p_org)              → {itens:[{tipo, alvo, valor, origem, confirmado, nota, quem, em}]}
--            Leitura: quem gere, supervisiona ou executa obras, ou vê o Catálogo.
--        ops_gravar_rendimentos(p_org, p_itens)  → o número de linhas gravadas ou apagadas
--            p_itens = [{tipo, alvo, valor, origem?, confirmado?, nota?, quem?}]; valor nulo ou 0 apaga a linha.
--            Escrita: negocios.obra.planear (gestor) ou negocios.obra.ver / negocios.tecnicos.ver (supervisor de obra).
--      Erros: CT001 sem permissão; CT002 dados inválidos.
--      Tetos: 500 itens por chamada; valor > 0 e < 1000; nota até 500; quem até 120.
--   3. Nenhum INSERT de dados.
--
-- Impacto: só uma tabela e duas funções novas. Nenhuma tabela, função ou ecrã existente muda. Pode correr-se mais de uma vez.
-- =============================================================================

SET lock_timeout = '5s';

DO $g$
DECLARE v_falta text;
BEGIN
  SELECT string_agg(s, ', ') INTO v_falta
  FROM unnest(ARRAY['public.fn_cat_exigir_uma(uuid,text[])', 'public.current_business_user_id()']) s
  WHERE to_regprocedure(s) IS NULL;
  IF v_falta IS NOT NULL THEN RAISE EXCEPTION 'Faltam funções (%).', v_falta; END IF;
  IF to_regclass('public.anew_organizations') IS NULL THEN RAISE EXCEPTION 'Falta a tabela anew_organizations.'; END IF;
END $g$;

-- ─── 1. A tabela ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.ops_rendimentos (
  organization_id uuid NOT NULL REFERENCES public.anew_organizations(id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo ~ '^[A-Za-z]{3,40}$'),
  alvo text NOT NULL CHECK (alvo = 'empresa' OR alvo ~ '^(tec|equipa):[A-Za-z0-9_.:@-]{1,80}$'),
  valor numeric(8,3) NOT NULL CHECK (valor > 0 AND valor < 1000),
  origem text NOT NULL DEFAULT 'supervisor' CHECK (origem IN ('gestora', 'supervisor', 'obra')),
  confirmado boolean NOT NULL DEFAULT false,
  nota text CHECK (nota IS NULL OR char_length(nota) <= 500),
  quem text CHECK (quem IS NULL OR char_length(quem) <= 120),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por uuid,
  PRIMARY KEY (organization_id, tipo, alvo)
);
ALTER TABLE public.ops_rendimentos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ops_rendimentos FROM anon, authenticated;

-- ─── 2. Ler ────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.ops_ler_rendimentos(p_org uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM public.fn_cat_exigir_uma(p_org, ARRAY['negocios.obra.planear', 'negocios.obra.ver', 'negocios.tecnicos.ver', 'negocios.obra.executar', 'services.view']);
  RETURN jsonb_build_object('itens', coalesce((
    SELECT jsonb_agg(jsonb_build_object('tipo', r.tipo, 'alvo', r.alvo, 'valor', r.valor, 'origem', r.origem, 'confirmado', r.confirmado,
                                        'nota', r.nota, 'quem', r.quem, 'em', r.atualizado_em) ORDER BY r.tipo, r.alvo)
    FROM public.ops_rendimentos r WHERE r.organization_id = p_org
  ), '[]'::jsonb));
END $$;

-- ─── 3. Gravar (linha a linha; valor nulo ou 0 apaga) ──────────────────────────
CREATE OR REPLACE FUNCTION public.ops_gravar_rendimentos(p_org uuid, p_itens jsonb)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_user uuid; v_n integer := 0; x jsonb; v_tipo text; v_alvo text; v_valor numeric; v_origem text; v_nota text; v_quem text;
BEGIN
  v_user := public.fn_cat_exigir_uma(p_org, ARRAY['negocios.obra.planear', 'negocios.obra.ver', 'negocios.tecnicos.ver']);
  IF p_itens IS NULL OR jsonb_typeof(p_itens) <> 'array' THEN RAISE EXCEPTION 'Os rendimentos têm de vir numa lista.' USING ERRCODE = 'CT002'; END IF;
  IF jsonb_array_length(p_itens) > 500 THEN RAISE EXCEPTION 'No máximo 500 rendimentos de cada vez.' USING ERRCODE = 'CT002'; END IF;
  FOR x IN SELECT value FROM jsonb_array_elements(p_itens) LOOP
    IF jsonb_typeof(x) <> 'object' THEN RAISE EXCEPTION 'Rendimento inválido.' USING ERRCODE = 'CT002'; END IF;
    v_tipo := btrim(coalesce(x->>'tipo', ''));
    v_alvo := btrim(coalesce(x->>'alvo', ''));
    IF v_tipo !~ '^[A-Za-z]{3,40}$' THEN RAISE EXCEPTION 'Tipo de rendimento inválido.' USING ERRCODE = 'CT002'; END IF;
    IF NOT (v_alvo = 'empresa' OR v_alvo ~ '^(tec|equipa):[A-Za-z0-9_.:@-]{1,80}$') THEN RAISE EXCEPTION 'A quem se aplica: empresa, um técnico ou uma equipa.' USING ERRCODE = 'CT002'; END IF;
    v_valor := CASE WHEN jsonb_typeof(x->'valor') = 'number' THEN (x->>'valor')::numeric END;
    IF v_valor IS NULL OR v_valor = 0 THEN
      DELETE FROM public.ops_rendimentos WHERE organization_id = p_org AND tipo = v_tipo AND alvo = v_alvo;
      v_n := v_n + 1;
      CONTINUE;
    END IF;
    IF v_valor < 0 OR v_valor >= 1000 THEN RAISE EXCEPTION 'O rendimento tem de ser maior que 0 e menor que 1000.' USING ERRCODE = 'CT002'; END IF;
    v_origem := coalesce(nullif(btrim(coalesce(x->>'origem', '')), ''), 'supervisor');
    IF v_origem NOT IN ('gestora', 'supervisor', 'obra') THEN RAISE EXCEPTION 'Origem inválida.' USING ERRCODE = 'CT002'; END IF;
    v_nota := nullif(btrim(coalesce(x->>'nota', '')), '');
    IF v_nota IS NOT NULL AND char_length(v_nota) > 500 THEN RAISE EXCEPTION 'A nota tem no máximo 500 caracteres.' USING ERRCODE = 'CT002'; END IF;
    v_quem := nullif(btrim(coalesce(x->>'quem', '')), '');
    IF v_quem IS NOT NULL AND char_length(v_quem) > 120 THEN RAISE EXCEPTION 'Quem deu o valor: até 120 caracteres.' USING ERRCODE = 'CT002'; END IF;
    INSERT INTO public.ops_rendimentos AS r (organization_id, tipo, alvo, valor, origem, confirmado, nota, quem, atualizado_em, atualizado_por)
    VALUES (p_org, v_tipo, v_alvo, v_valor, v_origem, CASE WHEN jsonb_typeof(x->'confirmado') = 'boolean' THEN (x->>'confirmado')::boolean ELSE v_origem = 'supervisor' END, v_nota, v_quem, now(), v_user)
    ON CONFLICT (organization_id, tipo, alvo) DO UPDATE
      SET valor = EXCLUDED.valor, origem = EXCLUDED.origem, confirmado = EXCLUDED.confirmado, nota = EXCLUDED.nota, quem = EXCLUDED.quem,
          atualizado_em = now(), atualizado_por = v_user;
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END $$;

REVOKE ALL ON FUNCTION public.ops_ler_rendimentos(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.ops_gravar_rendimentos(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ops_ler_rendimentos(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.ops_gravar_rendimentos(uuid, jsonb) TO authenticated;

-- ─── 4. Conferir ───────────────────────────────────────────────────────────────
SELECT 'ops_rendimentos' AS tabela, to_regclass('public.ops_rendimentos') IS NOT NULL AS existe,
       to_regprocedure('public.ops_ler_rendimentos(uuid)') IS NOT NULL AS ler,
       to_regprocedure('public.ops_gravar_rendimentos(uuid,jsonb)') IS NOT NULL AS gravar;
