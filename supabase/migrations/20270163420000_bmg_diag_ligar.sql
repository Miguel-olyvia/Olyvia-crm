-- ==============================================================================
-- 20270163420000 — BMG-Services, F2e (3/3): ligar o diagnóstico estruturado — migração das respostas, perguntas antigas
--                  só de leitura, «o que falta», % do separador, ficha da lead e diapositivo 04 da proposta
-- ==============================================================================
-- Aplicada na base RH (uetjghdkwbywbftedtth) pela rhq.ps1, com registo manual em schema_migrations (sem db push).
-- Desenho: vault/olyvia-edificios/f2e-diagnostico.md. Depende de 20270163400000 e 20270163410000.
--
-- 1. Migração sem perda: as 3 respostas antigas (Problemas, Solução, Resultado) de cada lead passam a problemas
--    (origem «migracao», «vai para a proposta», serviço por escolher). Separa por linhas só quando é seguro: os 3 textos
--    com o mesmo número de linhas (2 a 4), sem linhas vazias nem espaços a mais; senão, 1 problema com os 3 textos inteiros.
--    As respostas antigas FICAM (bmg_op_respostas da versão 1), só para leitura: bmg_diag_ler/bmg_ler_lead -> legado.
-- 2. Perguntas antigas do diagnóstico: deixam de ser a fonte e ficam só de leitura.
--    · a versão 1 do questionário (validada, imutável) NÃO muda: as 3 perguntas continuam lá, com as respostas;
--    · um gatilho em bmg_op_respostas recusa escrever/apagar respostas a perguntas do diagnóstico (BMG110) — também pelas
--      RPC antigas (bmg_guardar_lead diag_*, bmg_quest_responder); apagar a lead (cascata) continua a funcionar;
--    · bmg_quest_questionarios() passa a ter 3 questionários (ICP, SQL, levantamento): o editor e a ficha deixam de mostrar
--      o diagnóstico como questionário e a validação deixa de exigir uma pergunta de gate do diagnóstico;
--    · as versões novas nascem sem a secção do diagnóstico (bmg_quest_criar_rascunho) e um gatilho recusa criar secções do
--      diagnóstico (BMG111). A secção do diagnóstico do rascunho que já existia ([DEMO] v2) é retirada;
--    · as variáveis diag.* ficam no catálogo, marcadas LEGADO.
-- 3. Funções existentes alteradas (CREATE OR REPLACE; cada uma comparada com pg_get_functiondef() da versão viva — a
--    migração aborta se alguma tiver mudado entretanto):
--    · bmg_quest_estado          'diagnostico' = pelo menos 1 problema completo (serviço, solução e resultado);
--    · bmg_op_bloqueios          o texto do aviso do diagnóstico (continua aviso, duro = false);
--    · bmg_ler_lead              diagnostico{problemas, solucao, resultado} = os problemas «vai para a proposta» (uma linha
--                                cada, o formato que gerarProposta() já lê) + itens[], estado, legado;
--    · bmg_op_proposta_conteudo  o conteúdo congelado na R2 lê o mesmo (os conteúdos já congelados não mudam: são imutáveis);
--    · bmg_quest_questionarios   sem o diagnóstico;
--    · bmg_quest_criar_rascunho  não copia a secção do diagnóstico.
-- 4. Prova dentro da migração: fotografa, para TODAS as leads, antes e depois (na mesma transação): ficha, ICP/SQL,
--    bloqueios das etapas 0–10 (sem a condição do diagnóstico), orçamento (bmg_op_calcular), cartão, conteúdo da proposta
--    em curso (sem o diagnóstico) e os textos do diapositivo 04. Aborta com uma única diferença.
-- O preço NÃO muda: nenhuma destas alterações toca no cálculo (bmg_op_calcular, Método, pacotes).
-- Reversão: supabase/rascunhos/f2e/REVERTER-f2e.sql (repõe as 6 funções byte a byte).
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
DECLARE
  r record;
BEGIN
  IF to_regclass('public.bmg_op_problemas') IS NULL OR to_regprocedure('public.bmg_diag_compat(uuid)') IS NULL
     OR to_regprocedure('public.bmg_diag_estado(uuid)') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam 20270163400000 e 20270163410000.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_op_problemas) THEN RAISE EXCEPTION 'G2: já há problemas: esta migração já correu?'; END IF;
  -- as funções a substituir têm de ser exatamente as que foram revistas (pg_get_functiondef a 16/12/2026)
  FOR r IN SELECT * FROM (VALUES
      ('public.bmg_quest_estado(uuid, text)',                  '55000f20bb31ee2cd8fccfff079d5ac2'),
      ('public.bmg_op_bloqueios(uuid, integer)',               '88778d5f0b9a3051d467aa63dd19dcbb'),
      ('public.bmg_ler_lead(uuid)',                            'fc46e43017ebb9302162d97fa3772886'),
      ('public.bmg_op_proposta_conteudo(uuid)',                '52e7c24c7a0999cd5f703ce9fa0e3621'),
      ('public.bmg_quest_questionarios()',                     '4d21943172892d672629bb3999d8bc8c'),
      ('public.bmg_quest_criar_rascunho(uuid, uuid, text)',    '1bfd27e9936781d4f04fe6ea161b18a1')) AS t(f, m) LOOP
    IF to_regprocedure(r.f) IS NULL OR md5(pg_get_functiondef(to_regprocedure(r.f))) <> r.m THEN
      RAISE EXCEPTION 'G3: % mudou desde a revisão (md5 esperado %): rever antes de substituir.', r.f, r.m;
    END IF;
  END LOOP;
  -- textos antigos que não cabem nos limites dos problemas
  IF EXISTS (SELECT 1 FROM public.bmg_oportunidades o
              WHERE length(public.bmg_quest_var(o.id, 'diag.problemas') #>> '{}') > 500
                 OR length(public.bmg_quest_var(o.id, 'diag.solucao') #>> '{}') > 2000
                 OR length(public.bmg_quest_var(o.id, 'diag.resultado') #>> '{}') > 2000) THEN
    RAISE EXCEPTION 'G4: há diagnósticos antigos maiores do que os limites (título 500, solução/resultado 2000): rever a migração.';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- 0. Fotografia ANTES (dono; funções internas)
-- ==============================================================================
CREATE TEMP TABLE t_f2e (fase text, numero text, r jsonb, PRIMARY KEY (fase, numero)) ON COMMIT DROP;
CREATE FUNCTION pg_temp.f2e_foto(p_fase text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE
  o record;
BEGIN
  FOR o IN SELECT id, numero FROM public.bmg_oportunidades LOOP
    INSERT INTO t_f2e VALUES (p_fase, o.numero, jsonb_build_object(
      'ficha', public.bmg_op_ficha_itens(o.id),
      'icp', public.bmg_op_checklist_estado(o.id, 'icp'), 'sql', public.bmg_op_checklist_estado(o.id, 'sql'),
      'quest_icp', public.bmg_quest_estado(o.id, 'icp'), 'quest_sql', public.bmg_quest_estado(o.id, 'sql'),
      'quest_ficha', public.bmg_quest_ficha(o.id),
      'bloqueios', (SELECT jsonb_agg((SELECT coalesce(jsonb_agg(e ORDER BY k2), '[]'::jsonb)
                                        FROM jsonb_array_elements(public.bmg_op_bloqueios(o.id, k)) WITH ORDINALITY AS t(e, k2)
                                       WHERE e ->> 'codigo' <> 'diagnostico') ORDER BY k)
                      FROM generate_series(0, 10) k),
      'calculo', public.bmg_op_calcular(o.id),
      'cartao', public.bmg_op_card_json(o.id),
      'conteudo', (SELECT (public.bmg_op_proposta_conteudo(p.id) - 'congelado_em') #- '{detalhe,diagnostico}'
                     FROM public.bmg_op_propostas p WHERE p.oportunidade_id = o.id AND p.estado <> 'substituida' AND p.orcamento_id IS NOT NULL),
      'slide04', CASE p_fase
                   WHEN 'antes' THEN jsonb_build_object('problemas', public.bmg_quest_var(o.id, 'diag.problemas') #>> '{}',
                                                        'solucao', public.bmg_quest_var(o.id, 'diag.solucao') #>> '{}',
                                                        'resultado', public.bmg_quest_var(o.id, 'diag.resultado') #>> '{}')
                   ELSE public.bmg_diag_compat(o.id) - 'itens' END,
      'slide04_conteudo', (SELECT (public.bmg_op_proposta_conteudo(p.id) #> '{detalhe,diagnostico}') - 'itens'
                             FROM public.bmg_op_propostas p WHERE p.oportunidade_id = o.id AND p.estado <> 'substituida' AND p.orcamento_id IS NOT NULL)));
  END LOOP;
  INSERT INTO t_f2e VALUES (p_fase, '_conteudos_congelados',
    (SELECT coalesce(jsonb_object_agg(c.proposta_id::text, md5(c.conteudo::text)), '{}'::jsonb) FROM public.bmg_op_proposta_conteudos c));
END;
$f$;
SELECT pg_temp.f2e_foto('antes');

-- ==============================================================================
-- 1. Perguntas antigas do diagnóstico: só de leitura
-- ==============================================================================
-- Respostas a perguntas de secções do diagnóstico: não se escrevem nem se apagam (exceto quando a própria lead é apagada,
-- em cascata, ou com bmg.diag_legado = on, que só a reversão e a semente usam).
CREATE FUNCTION public.bmg_diag_trg_respostas_legado()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF coalesce(current_setting('bmg.diag_legado', true), '') = 'on' THEN
    RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_quest_perguntas p JOIN public.bmg_quest_seccoes s ON s.id = p.seccao_id
              WHERE s.questionario = 'diagnostico'
                AND p.id IN (CASE WHEN TG_OP = 'INSERT' THEN NULL ELSE OLD.pergunta_id END,
                             CASE WHEN TG_OP = 'DELETE' THEN NULL ELSE NEW.pergunta_id END)) THEN
    IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM public.bmg_oportunidades o WHERE o.id = OLD.oportunidade_id) THEN
      RETURN OLD;   -- a lead foi apagada (cascata)
    END IF;
    RAISE EXCEPTION 'BMG110: O diagnóstico passou a ser feito por problemas (separador Diagnóstico): as respostas antigas ficam só para leitura.'
      USING ERRCODE = '23514';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$function$;
CREATE TRIGGER trg_bmg_op_respostas_20_diag_legado BEFORE INSERT OR UPDATE OR DELETE ON public.bmg_op_respostas
  FOR EACH ROW EXECUTE FUNCTION public.bmg_diag_trg_respostas_legado();

CREATE FUNCTION public.bmg_diag_trg_quest_seccao()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF NEW.questionario = 'diagnostico' AND coalesce(current_setting('bmg.diag_legado', true), '') <> 'on' THEN
    RAISE EXCEPTION 'BMG111: O diagnóstico já não é um questionário: os problemas típicos editam-se na biblioteca de problemas.'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER trg_bmg_quest_seccoes_20_diag_legado BEFORE INSERT OR UPDATE OF questionario ON public.bmg_quest_seccoes
  FOR EACH ROW EXECUTE FUNCTION public.bmg_diag_trg_quest_seccao();
REVOKE ALL ON FUNCTION public.bmg_diag_trg_respostas_legado() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_diag_trg_quest_seccao() FROM PUBLIC, anon, authenticated;

-- o rascunho que já existia ([DEMO] v2) foi copiado com a secção do diagnóstico: retira-se (é rascunho, sem respostas)
DELETE FROM public.bmg_quest_seccoes s
 WHERE s.questionario = 'diagnostico'
   AND EXISTS (SELECT 1 FROM public.bmg_quest_versoes v WHERE v.id = s.versao_id AND v.estado = 'rascunho');

UPDATE public.bmg_quest_variaveis
   SET descricao = 'LEGADO (F2e, 20270163420000): ' || descricao || ' — o diagnóstico passou a problemas (bmg_op_problemas); só leitura.'
 WHERE chave IN ('diag.problemas', 'diag.solucao', 'diag.resultado') AND descricao NOT LIKE 'LEGADO%';
COMMENT ON TABLE public.bmg_op_respostas IS
  'BMG Fase 2b: respostas das leads, ligadas à pergunta e à versão do questionário. Só por RPC. so_custos copia a pergunta '
  '(a política de leitura esconde-as a quem não vê custos). F2e: as respostas do diagnóstico (diag.*) são LEGADO, só leitura '
  '(gatilho trg_bmg_op_respostas_20_diag_legado, BMG110).';

-- ==============================================================================
-- 2. Migração das respostas antigas para problemas
-- ==============================================================================
DO $migrar$
DECLARE
  o record;
  a text; b text; c text;
  la text[]; lb text[]; lc text[];
  n integer;
  k integer;
BEGIN
  FOR o IN SELECT x.id, x.organization_id, x.demo FROM public.bmg_oportunidades x ORDER BY x.numero LOOP
    a := public.bmg_quest_var(o.id, 'diag.problemas') #>> '{}';
    b := public.bmg_quest_var(o.id, 'diag.solucao') #>> '{}';
    c := public.bmg_quest_var(o.id, 'diag.resultado') #>> '{}';
    CONTINUE WHEN num_nonnulls(nullif(btrim(a), ''), nullif(btrim(b), ''), nullif(btrim(c), '')) = 0;
    la := regexp_split_to_array(coalesce(a, ''), E'\n');
    lb := regexp_split_to_array(coalesce(b, ''), E'\n');
    lc := regexp_split_to_array(coalesce(c, ''), E'\n');
    n := cardinality(la);
    IF n BETWEEN 2 AND 4 AND cardinality(lb) = n AND cardinality(lc) = n
       AND NOT EXISTS (SELECT 1 FROM unnest(la || lb || lc) x WHERE x = '' OR x <> btrim(x) OR x ~ '\r') THEN
      FOR k IN 1..n LOOP
        INSERT INTO public.bmg_op_problemas (oportunidade_id, organization_id, titulo, solucao, resultado, ordem, na_proposta, origem, demo)
        VALUES (o.id, o.organization_id, la[k], lb[k], lc[k], k, true, 'migracao', o.demo);
      END LOOP;
    ELSE
      INSERT INTO public.bmg_op_problemas (oportunidade_id, organization_id, titulo, solucao, resultado, ordem, na_proposta, origem, demo)
      VALUES (o.id, o.organization_id, coalesce(nullif(btrim(a), ''), 'Problema por nomear (diagnóstico antigo)'),
              nullif(btrim(b), ''), nullif(btrim(c), ''), 1, true, 'migracao', o.demo);
    END IF;
  END LOOP;
END;
$migrar$;

-- ==============================================================================
-- 3. Funções existentes (versões vivas revistas; só muda o diagnóstico)
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.bmg_quest_estado(p_op uuid, p_questionario text)
 RETURNS text
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_n integer; v_ok integer; v_nao integer;
BEGIN
  IF p_questionario = 'levantamento' THEN
    RETURN CASE WHEN (public.bmg_quest_ficha(p_op) ->> 'pct')::integer = 100 THEN 'ok' ELSE 'por' END;
  END IF;
  -- F2e (20270163420000): o diagnóstico são os problemas da lead (bmg_op_problemas): ok = pelo menos 1 completo
  -- (serviço, solução e resultado). As perguntas antigas do diagnóstico ficam só para leitura e já não contam.
  IF p_questionario = 'diagnostico' THEN
    RETURN CASE WHEN (public.bmg_diag_estado(p_op) ->> 'ok')::boolean THEN 'ok' ELSE 'por' END;
  END IF;
  SELECT count(*), count(*) FILTER (WHERE g.ok), count(*) FILTER (WHERE g.valor = 'false'::jsonb)
    INTO v_n, v_ok, v_nao FROM public.bmg_quest_gate(p_op, p_questionario) g;
  RETURN CASE WHEN p_questionario IN ('icp', 'sql') AND v_nao > 0 THEN 'falha'
              WHEN v_ok = v_n THEN 'ok' ELSE 'por' END;
END;
$function$;

CREATE OR REPLACE FUNCTION public.bmg_op_bloqueios(p_op uuid, p_alvo integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  b jsonb := '[]'::jsonb;
  v_icp text; v_sql text;
  v_ficha jsonb;
  v_calc jsonb;
  v_pr public.bmg_op_propostas%ROWTYPE;
  v_falta text;
  v_n integer;
BEGIN
  SELECT * INTO o FROM public.bmg_oportunidades WHERE id = p_op;
  v_icp := public.bmg_op_checklist_estado(p_op, 'icp');
  v_sql := public.bmg_op_checklist_estado(p_op, 'sql');
  IF p_alvo >= 1 AND v_icp <> 'ok' THEN
    SELECT count(*) INTO v_n FROM public.bmg_quest_gate(p_op, 'icp');
    b := b || jsonb_build_object('codigo', 'icp', 'titulo', 'Filtro ICP', 'separador', 'qualificacao',
      'texto', CASE WHEN v_n = 1 THEN 'A pergunta do filtro ICP tem de ser «sim»'
                    ELSE 'As ' || public.bmg_quest_extenso(v_n, true) || ' perguntas do filtro ICP têm de ser «sim»' END
               || ' para a lead passar a MQL.'
               || CASE WHEN v_icp = 'falha' THEN ' Há respostas «não»: classifique como Não qualificada, com motivo, e dê sempre resposta à lead.' ELSE '' END);
  END IF;
  IF p_alvo >= 3 AND v_sql <> 'ok' THEN
    SELECT string_agg(lower(g.rotulo), '; ' ORDER BY g.k) FILTER (WHERE NOT g.ok), count(*) INTO v_falta, v_n
      FROM public.bmg_quest_gate(p_op, 'sql') WITH ORDINALITY AS g(pergunta_id, chave, rotulo, valor, ok, k);
    b := b || jsonb_build_object('codigo', 'sql', 'titulo', 'Critérios SQL na R1', 'separador', 'qualificacao',
      'texto', 'Faltam critérios SQL (' || coalesce(v_falta, '') || '). Sem '
               || CASE WHEN v_n = 1 THEN 'ele' ELSE 'os ' || public.bmg_quest_extenso(v_n, false) END || ', a lead fica MQL em nutrição.');
  END IF;
  IF p_alvo >= 4 AND coalesce(o.classificacao, '') <> 'sql' THEN
    b := b || jsonb_build_object('codigo', 'classificacao', 'titulo', 'Visita de levantamento', 'separador', 'qualificacao',
      'texto', 'A visita de levantamento só se agenda com a lead classificada como SQL.');
  END IF;
  IF p_alvo >= 5 THEN
    IF o.visita_em IS NULL OR o.visita_em > public.bmg_hoje() THEN
      b := b || jsonb_build_object('codigo', 'visita', 'titulo', 'Visita de levantamento por fazer', 'separador', 'qualificacao',
        'texto', CASE WHEN o.visita_em IS NULL THEN 'Agende e faça a visita de levantamento: a ficha preenche-se na visita.'
                      ELSE 'A visita está marcada para ' || to_char(o.visita_em, 'DD/MM/YYYY') || ': só depois se passa ao diagnóstico.' END);
    END IF;
    v_ficha := public.bmg_op_ficha_itens(p_op);
    IF (v_ficha ->> 'pct')::integer < 100 THEN
      b := b || jsonb_build_object('codigo', 'ficha', 'titulo', 'Ficha de levantamento', 'separador', 'levantamento',
        'texto', 'A ficha está a ' || (v_ficha ->> 'pct') || ' %. Se faltar um elemento, é preferível voltar do que estimar.');
    END IF;
  END IF;
  IF p_alvo >= 6 AND public.bmg_quest_estado(p_op, 'diagnostico') <> 'ok' THEN
    -- F2e (20270163420000): o diagnóstico são problemas; continua a ser aviso (duro = false, mais abaixo).
    b := b || jsonb_build_object('codigo', 'diagnostico', 'titulo', 'Diagnóstico', 'separador', 'diagnostico',
      'texto', CASE WHEN NOT EXISTS (SELECT 1 FROM public.bmg_op_problemas x WHERE x.oportunidade_id = p_op)
                    THEN 'Registe pelo menos um problema, com o serviço que o resolve, a solução e o resultado: alimentam o diapositivo 04 da proposta.'
                    ELSE 'Complete pelo menos um problema com o serviço que o resolve, a solução e o resultado: alimentam o diapositivo 04 da proposta.' END);
  END IF;
  IF p_alvo >= 7 THEN
    v_calc := public.bmg_op_calcular(p_op);
    IF NOT coalesce((v_calc ->> 'disponivel')::boolean, false) THEN
      b := b || jsonb_build_object('codigo', 'orcamento', 'titulo', 'Orçamento por calcular', 'separador', 'orcamento',
        'texto', CASE v_calc ->> 'motivo' WHEN 'sem_visita' THEN 'O orçamento só se calcula depois da visita de levantamento.'
                                          WHEN 'sem_metodo' THEN 'Ainda não há parâmetros do Método BMG.'
                                          ELSE 'Os parâmetros do Método BMG estão incompletos.' END);
    ELSE
      IF NOT coalesce((v_calc -> 'metodo' ->> 'validada')::boolean, false) THEN
        b := b || jsonb_build_object('codigo', 'metodo', 'titulo', 'Método BMG por validar', 'separador', 'orcamento',
          'texto', 'Os parâmetros do Método BMG ainda são valores de exemplo: a Direção tem de validar uma versão antes de a proposta sair.');
      END IF;
      IF NOT coalesce((v_calc ->> 'controlo_verde')::boolean, false) THEN
        b := b || jsonb_build_object('codigo', 'controlo', 'titulo', 'Folha CONTROLO', 'separador', 'orcamento',
          'texto', 'O pacote escolhido (' || o.pacote_escolhido || ') não está verde. Suba a margem ou registe a autorização da Direção.');
      END IF;
    END IF;
  END IF;
  IF p_alvo >= 8 THEN
    v_pr := public.bmg_op_proposta_atual(p_op);
    IF v_pr.r2_em IS NULL THEN
      b := b || jsonb_build_object('codigo', 'r2', 'titulo', 'R2 por agendar', 'separador', 'proposta',
        'texto', 'Agende a R2 antes de a proposta sair. A proposta apresenta-se na R2, nunca por email.');
    END IF;
    IF p_alvo >= 9 AND (v_pr.estado IS DISTINCT FROM 'apresentada') THEN
      b := b || jsonb_build_object('codigo', 'apresentada', 'titulo', 'Proposta por apresentar', 'separador', 'proposta',
        'texto', 'Registe a apresentação da proposta na R2 para começar o follow-up.');
    END IF;
  END IF;
  -- F2c (20270163200000): cada condição diz se é DURA (nunca se passa) ou só AVISO (passa-se com p_mesmo_assim).
  -- Aviso = preenchimento: ICP, SQL, classificação, ficha, diagnóstico e a visita só para entrar no Diagnóstico.
  -- Duro = a visita a partir do Orçamento (o orçamento precisa dela), orçamento calculado, Método validado, folha CONTROLO
  -- verde (aprovações da Direção), R2 agendada e proposta apresentada (congelamento na R2).
  RETURN coalesce((SELECT jsonb_agg(e.x || jsonb_build_object('duro',
                     NOT (e.x ->> 'codigo' IN ('icp', 'sql', 'classificacao', 'ficha', 'diagnostico')
                          OR (e.x ->> 'codigo' = 'visita' AND p_alvo <= 5))) ORDER BY e.k)
                     FROM jsonb_array_elements(b) WITH ORDINALITY AS e(x, k)), '[]'::jsonb);
END;
$function$;

CREATE OR REPLACE FUNCTION public.bmg_ler_lead(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  v_pr public.bmg_op_propostas%ROWTYPE;
  v_orc public.bmg_op_orcamentos%ROWTYPE;
  v_idx integer;
  v_ve boolean;
  v_calc jsonb;
  v_dn integer;
  v_versao uuid;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.ver', 'ver leads', false);
  v_idx := public.bmg_op_idx(o.etapa);
  v_ve := public.bmg_pode('bmg.custos.ver', o.organization_id) OR public.bmg_pode('bmg.metodo.ver', o.organization_id);
  v_versao := public.bmg_quest_versao_lead(o.id);
  v_pr := public.bmg_op_proposta_atual(o.id);
  IF v_pr.orcamento_id IS NOT NULL THEN SELECT * INTO v_orc FROM public.bmg_op_orcamentos WHERE id = v_pr.orcamento_id; END IF;
  v_calc := CASE WHEN v_orc.id IS NOT NULL THEN v_orc.calculo ELSE public.bmg_op_calcular(o.id) END;
  IF v_pr.estado = 'apresentada' THEN v_dn := public.bmg_hoje() - v_pr.apresentada_em; END IF;

  RETURN jsonb_build_object(
    'lead', jsonb_build_object(
      'id', o.id, 'numero', o.numero, 'organization_id', o.organization_id, 'nome', o.nome,
      'contacto_nome', o.contacto_nome, 'contacto_funcao', o.contacto_funcao, 'telefone', o.telefone, 'email', o.email,
      'origem', o.origem, 'direcao', o.direcao, 'decisor_cargo', o.decisor_cargo, 'nicho', o.nicho, 'modelo', o.modelo,
      'localizacao', o.localizacao, 'zona', o.zona, 'lat', o.lat, 'lng', o.lng, 'pisos', o.pisos, 'caves', o.caves,
      'fracoes_por_piso', o.fracoes_por_piso, 'estilo', o.estilo, 'nivel', o.nivel, 'servicos', to_jsonb(o.servicos),
      'etapa', o.etapa, 'etapa_idx', v_idx, 'etapa_desde', o.etapa_desde, 'coluna', coalesce(o.resultado, o.etapa),
      'classificacao', o.classificacao, 'motivo_classificacao', o.motivo_classificacao, 'resultado', o.resultado,
      'responsavel_pessoa_id', o.responsavel_pessoa_id,
      'responsavel_nome', (SELECT coalesce(nullif(btrim(p.nome_completo), ''), p.primeiro_nome) FROM public.pessoas p WHERE p.id = o.responsavel_pessoa_id),
      'proxima_acao', o.proxima_acao, 'r1_em', o.r1_em, 'visita_em', o.visita_em, 'notas', o.notas, 'demo', o.demo,
      'created_at', o.created_at, 'updated_at', o.updated_at),
    'qualificacao', jsonb_build_object(
      'icp', (SELECT jsonb_agg(jsonb_build_object('chave', q.chave, 'texto', q.rotulo,
                                                  'resposta', CASE WHEN q.tipo = 'sim_nao' THEN CASE r.valor WHEN 'true'::jsonb THEN 'sim' WHEN 'false'::jsonb THEN 'nao' END
                                                                   ELSE r.valor #>> '{}' END) ORDER BY s.ordem, q.ordem)
                FROM public.bmg_quest_perguntas q JOIN public.bmg_quest_seccoes s ON s.id = q.seccao_id
                LEFT JOIN public.bmg_op_respostas r ON r.oportunidade_id = o.id AND r.pergunta_id = q.id AND r.linha_chave = '' AND r.linha_id IS NULL
               WHERE q.versao_id = v_versao AND s.questionario = 'icp'),
      'sql', (SELECT jsonb_agg(jsonb_build_object('chave', q.chave, 'texto', q.rotulo,
                                                  'resposta', CASE WHEN q.tipo = 'sim_nao' THEN CASE r.valor WHEN 'true'::jsonb THEN 'sim' WHEN 'false'::jsonb THEN 'nao' END
                                                                   ELSE r.valor #>> '{}' END) ORDER BY s.ordem, q.ordem)
                FROM public.bmg_quest_perguntas q JOIN public.bmg_quest_seccoes s ON s.id = q.seccao_id
                LEFT JOIN public.bmg_op_respostas r ON r.oportunidade_id = o.id AND r.pergunta_id = q.id AND r.linha_chave = '' AND r.linha_id IS NULL
               WHERE q.versao_id = v_versao AND s.questionario = 'sql'),
      'icp_estado', public.bmg_op_checklist_estado(o.id, 'icp'), 'sql_estado', public.bmg_op_checklist_estado(o.id, 'sql'),
      'pode_agendar_visita', public.bmg_op_checklist_estado(o.id, 'sql') = 'ok' OR v_idx >= 3),
    'levantamento', jsonb_build_object(
      'oper', jsonb_build_object('utilizadores', public.bmg_quest_var(o.id, 'oper.utilizadores'), 'dias', public.bmg_quest_var(o.id, 'oper.dias'),
                                 'wc', public.bmg_quest_var(o.id, 'oper.wc'), 'cestos', public.bmg_quest_var(o.id, 'oper.cestos'),
                                 'contentores', public.bmg_quest_var(o.id, 'oper.contentores'),
                                 'garagem_m2', public.bmg_quest_var(o.id, 'oper.garagem_m2'),
                                 'alcatifa_m2', public.bmg_quest_var(o.id, 'oper.alcatifa_m2'),
                                 'distancia_km', public.bmg_quest_var(o.id, 'oper.distancia_km')),
      'fm_reporting', public.bmg_quest_var(o.id, 'fm_reporting'),
      'conc', jsonb_build_object('postos', public.bmg_quest_var(o.id, 'conc.postos'), 'horas_dia', public.bmg_quest_var(o.id, 'conc.horas_dia'),
                                 'dias_semana', public.bmg_quest_var(o.id, 'conc.dias_semana'),
                                 'seguranca_noturna', public.bmg_quest_var(o.id, 'conc.seguranca_noturna')),
      'trans', jsonb_build_object('nivel', public.bmg_quest_var(o.id, 'trans.nivel'), 'janelas', public.bmg_quest_var(o.id, 'trans.janelas'),
                                  'fronteira', public.bmg_quest_var(o.id, 'trans.fronteira')),
      'zonas', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', z.linha_id, 'zona', z.valores -> 'zonas.zona', 'area_m2', z.valores -> 'zonas.area_m2',
                                                             'cenario', z.valores -> 'zonas.cenario', 'vezes_semana', z.valores -> 'zonas.vezes_semana')
                                          ORDER BY z.ordem), '[]'::jsonb)
                  FROM public.bmg_quest_linhas_lead(o.id, 'zonas') z),
      'fm_tarefas', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', t.linha_id, 'tarefa', t.valores -> 'fm_tarefas.tarefa',
                                                                  'vezes_ano', t.valores -> 'fm_tarefas.vezes_ano', 'horas', t.valores -> 'fm_tarefas.horas')
                                               ORDER BY t.ordem), '[]'::jsonb)
                       FROM public.bmg_quest_linhas_lead(o.id, 'fm_tarefas') t),
      'sistemas', (SELECT jsonb_agg(jsonb_build_object('sistema', s.linha_chave, 'area', s.grupo, 'rotulo', s.rotulo,
                                                       'existe', CASE s.valores -> 'sistemas.existe' WHEN 'true'::jsonb THEN 'sim' WHEN 'false'::jsonb THEN 'nao' END,
                                                       'unidades', s.valores -> 'sistemas.unidades', 'executa', s.valores -> 'sistemas.executa',
                                                       'visitas_ano', s.valores -> 'sistemas.visitas_ano',
                                                       'horas_visita', s.valores -> 'sistemas.horas_visita',
                                                       'euro_visita', CASE WHEN v_ve THEN s.valores -> 'sistemas.euro_visita' END)
                                    ORDER BY s.ordem)
                     FROM public.bmg_quest_linhas_lead(o.id, 'sistemas') s),
      'fotos', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', ph.linha_id, 'caminho', ph.valores -> 'fotos.foto' -> 'caminho',
                                                             'legenda', ph.valores -> 'fotos.foto' -> 'legenda') ORDER BY ph.ordem), '[]'::jsonb)
                  FROM public.bmg_quest_linhas_lead(o.id, 'fotos') ph),
      'completude', public.bmg_op_ficha_itens(o.id)),
    -- F2e (20270163420000): problemas/solucao/resultado = os problemas «vai para a proposta», uma linha cada (o formato que o
    -- gerador da proposta já lê); itens = os mesmos, estruturados; estado = o «o que falta» e a %; legado = os 3 textos antigos.
    'diagnostico', public.bmg_diag_compat(o.id) || jsonb_build_object(
      'ok', public.bmg_quest_estado(o.id, 'diagnostico') = 'ok', 'estado', public.bmg_diag_estado(o.id), 'legado', public.bmg_diag_legado(o.id)),
    'orcamento', jsonb_build_object(
      'margens', jsonb_build_object('Good', o.margem_good, 'Better', o.margem_better, 'Best', o.margem_best),
      'pacote_escolhido', o.pacote_escolhido, 'pacotes_ajuste', o.pacotes_ajuste,
      'congelado', v_orc.id IS NOT NULL, 'congelado_em', v_orc.criado_em,
      'calculo', public.bmg_op_calc_publico(v_calc, v_ve)),
    'proposta', CASE WHEN v_pr.id IS NULL THEN NULL ELSE jsonb_build_object(
      'id', v_pr.id, 'versao', v_pr.versao, 'estado', v_pr.estado, 'slides', to_jsonb(v_pr.slides),
      'slides_prontos', (SELECT count(*) FROM unnest(v_pr.slides) s WHERE s),
      'r2_em', v_pr.r2_em, 'apresentada_em', v_pr.apresentada_em, 'valida_ate', v_pr.valida_ate,
      'd_mais', v_dn, 'alerta_d30', v_dn IS NOT NULL AND v_dn >= 30 AND o.resultado IS NULL,
      'preco_mensal', v_orc.preco_mensal, 'pacote', v_orc.pacote_escolhido,
      'followups', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', fu.id, 'dia', fu.dia, 'canal', fu.canal, 'previsto', fu.previsto,
                                                                 'feito_em', fu.feito_em, 'notas', fu.notas,
                                                                 'atrasado', fu.feito_em IS NULL AND fu.previsto < public.bmg_hoje())
                                              ORDER BY fu.dia), '[]'::jsonb)
                      FROM public.bmg_op_followups fu WHERE fu.proposta_id = v_pr.id),
      'versoes_anteriores', (SELECT count(*) FROM public.bmg_op_propostas WHERE oportunidade_id = o.id AND estado = 'substituida')) END,
    'fecho', jsonb_build_object(
      'resultado', o.resultado, 'fechada_em', o.fechada_em, 'motivo', o.fecho_motivo, 'fase', o.fecho_fase,
      'concorrente', o.fecho_concorrente, 'edificio_id', o.edificio_id,
      'edificio_nome', (SELECT e.nome FROM public.bmg_edificios e WHERE e.id = o.edificio_id),
      'arranque_em', o.arranque_em, 'avaliacao_em', o.avaliacao_em,
      'contratos', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', k.id, 'numero', k.numero, 'servico_codigo', k.servico_codigo,
                                                                 'servico_nome', k.servico_nome, 'empresa', public.bmg_nome_curto(k.organization_id),
                                                                 'valor_mensal_inicial', k.valor_mensal_inicial, 'estado', k.estado,
                                                                 'inicio', k.inicio, 'renovacao', k.renovacao)
                                              ORDER BY k.servico_codigo), '[]'::jsonb)
                      FROM public.bmg_contratos k WHERE k.oportunidade_id = o.id)),
    'reativacoes', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'meses', r.meses, 'data', r.data, 'feita_em', r.feita_em,
                                                                 'resultado', r.resultado) ORDER BY r.meses), '[]'::jsonb)
                      FROM public.bmg_op_reativacoes r WHERE r.oportunidade_id = o.id),
    'bloqueios_avancar', CASE WHEN o.resultado IS NULL AND v_idx < 10 THEN public.bmg_op_bloqueios(o.id, v_idx + 1) ELSE '[]'::jsonb END,
    'proxima_etapa', CASE WHEN o.resultado IS NULL AND v_idx < 10 THEN (public.bmg_op_etapas())[v_idx + 2] END,
    'historico', (SELECT coalesce(jsonb_agg(jsonb_build_object('tipo', h.tipo, 'texto', h.texto, 'etapa_de', h.etapa_de,
                                                               'etapa_para', h.etapa_para, 'em', h.em, 'por_nome', h.por_nome)
                                            ORDER BY h.em DESC), '[]'::jsonb)
                    FROM (SELECT * FROM public.bmg_op_historico WHERE oportunidade_id = o.id ORDER BY em DESC LIMIT 100) h),
    'permissoes', jsonb_build_object(
      'pode_editar', public.bmg_pode('bmg.comercial.editar', o.organization_id),
      'pode_autorizar', public.bmg_pode('bmg.comercial.autorizar_margem', o.organization_id),
      've_custos', v_ve,
      'orcamento_bloqueado', o.resultado IS NOT NULL OR coalesce(v_pr.estado = 'apresentada', false)));
END;
$function$;

CREATE OR REPLACE FUNCTION public.bmg_op_proposta_conteudo(p_proposta uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  pr public.bmg_op_propostas%ROWTYPE;
  o public.bmg_oportunidades%ROWTYPE;
  orc public.bmg_op_orcamentos%ROWTYPE;
  tx public.bmg_op_proposta_textos%ROWTYPE;
  c jsonb;
  v_versao uuid;
  v_notas text;
  v_pacotes jsonb;
  v_prev jsonb;
  v_resp text;
  v_morada text;
BEGIN
  SELECT * INTO pr FROM public.bmg_op_propostas WHERE id = p_proposta;
  IF NOT FOUND OR pr.orcamento_id IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO o FROM public.bmg_oportunidades WHERE id = pr.oportunidade_id;
  SELECT * INTO orc FROM public.bmg_op_orcamentos WHERE id = pr.orcamento_id;
  SELECT * INTO tx FROM public.bmg_op_proposta_textos WHERE oportunidade_id = o.id;
  c := orc.calculo;
  v_versao := public.bmg_quest_versao_lead(o.id);

  -- as notas só até onde o gerador as usa (1.ª frase = citação + até 5 linhas de «o que ouvimos»); o resto fica interno
  SELECT nullif(string_agg(x, E'\n' ORDER BY ord), '') INTO v_notas FROM (
    SELECT btrim(regexp_replace(t.x, '^\s*(?:[-–—*·]|\d+[.)])\s*', '')) AS x, row_number() OVER (ORDER BY t.ord) AS ord
      FROM regexp_split_to_table(coalesce(o.notas, ''), '\r?\n|;|•') WITH ORDINALITY AS t(x, ord)
     WHERE btrim(regexp_replace(t.x, '^\s*(?:[-–—*·]|\d+[.)])\s*', '')) <> '') s
   WHERE ord <= 6;

  v_pacotes := (SELECT coalesce(jsonb_agg(jsonb_build_object(
      'nivel', x ->> 'nivel', 'nome', coalesce(x ->> 'nome', x ->> 'nivel'), 'descricao', x -> 'descricao', 'servicos', x -> 'servicos',
      'preco_mensal', (x ->> 'preco_mensal')::numeric, 'preco_anual', (x ->> 'preco_anual')::numeric,
      'desconto_pct', coalesce((x ->> 'desconto_pct')::numeric, 0),
      'recomendado', x ->> 'nivel' = orc.pacote_escolhido,
      'pode_aceitar', coalesce((x ->> 'verde')::boolean, false) AND (x ->> 'preco_mensal')::numeric > 0) ORDER BY ord), '[]'::jsonb)
    FROM jsonb_array_elements(c -> 'pacotes') WITH ORDINALITY AS t(x, ord)
   WHERE coalesce((x ->> 'preco_mensal')::numeric, 0) > 0);
  v_prev := (SELECT coalesce(jsonb_agg(jsonb_build_object('servico_codigo', x ->> 'servico_codigo', 'servico_nome', x ->> 'servico_nome',
      'empresa', x ->> 'empresa', 'sla_urgente_h', (x ->> 'sla_urgente_h')::integer, 'sla_normal_h', (x ->> 'sla_normal_h')::integer) ORDER BY ord), '[]'::jsonb)
    FROM jsonb_array_elements(coalesce(c -> 'contratos_previstos', '[]'::jsonb)) WITH ORDINALITY AS t(x, ord));
  v_resp := (SELECT coalesce(nullif(btrim(p.nome_completo), ''), p.primeiro_nome) FROM public.pessoas p WHERE p.id = o.responsavel_pessoa_id);
  v_morada := nullif(concat_ws(' · ', nullif(btrim(o.localizacao), ''), nullif(btrim(o.zona), '')), '');

  RETURN jsonb_build_object(
    'formato', 1, 'marca', 'BMG-Services', 'congelado_em', now(),
    'resumo', jsonb_build_object(
      'numero', o.numero, 'nome', o.nome, 'morada', v_morada, 'contacto_nome', o.contacto_nome, 'contacto_funcao', o.contacto_funcao,
      'servicos', to_jsonb(ARRAY['S1'] || o.servicos), 'recomendado', orc.pacote_escolhido,
      'preco_recomendado', orc.preco_mensal, 'pacotes', v_pacotes,
      'proposta_versao', pr.versao, 'r2_em', pr.r2_em, 'apresentada_em', pr.apresentada_em, 'valida_ate', pr.valida_ate,
      'responsavel_nome', v_resp),
    'aceitaveis', (SELECT coalesce(jsonb_agg(x ->> 'nivel'), '[]'::jsonb) FROM jsonb_array_elements(v_pacotes) x WHERE (x ->> 'pode_aceitar')::boolean),
    'condicoes', jsonb_build_object('validade_dias', 30, 'inicio_dias_apos_adjudicacao', 15, 'duracao_meses', 12,
      'renovacao_automatica', true, 'aviso_denuncia_dias', 60, 'atualizacao_indice', 'ipc_ine', 'atualizacao_pct_prevista', 2.5,
      'valores', 'mensais, sem IVA'),
    'textos', coalesce(tx.textos, '{}'::jsonb),
    'gerados', tx.gerados,
    'detalhe', jsonb_build_object(
      'lead', jsonb_build_object('id', o.id, 'numero', o.numero, 'nome', o.nome, 'contacto_nome', o.contacto_nome,
        'contacto_funcao', o.contacto_funcao, 'decisor_cargo', o.decisor_cargo, 'modelo', o.modelo, 'localizacao', o.localizacao,
        'zona', o.zona, 'pisos', o.pisos, 'caves', o.caves, 'fracoes_por_piso', o.fracoes_por_piso, 'estilo', o.estilo,
        'nivel', o.nivel, 'servicos', to_jsonb(o.servicos), 'notas', v_notas, 'responsavel_nome', v_resp, 'resultado', NULL),
      'qualificacao', jsonb_build_object('sql', (SELECT coalesce(jsonb_agg(jsonb_build_object('chave', q.chave, 'resposta', 'sim') ORDER BY s.ordem, q.ordem), '[]'::jsonb)
          FROM public.bmg_quest_perguntas q JOIN public.bmg_quest_seccoes s ON s.id = q.seccao_id
          JOIN public.bmg_op_respostas r ON r.oportunidade_id = o.id AND r.pergunta_id = q.id AND r.linha_chave = '' AND r.linha_id IS NULL
         WHERE q.versao_id = v_versao AND s.questionario = 'sql' AND q.tipo = 'sim_nao' AND r.valor = 'true'::jsonb)),
      'levantamento', jsonb_build_object(
        'oper', jsonb_build_object('utilizadores', public.bmg_quest_var(o.id, 'oper.utilizadores'), 'dias', public.bmg_quest_var(o.id, 'oper.dias')),
        'conc', jsonb_build_object('postos', public.bmg_quest_var(o.id, 'conc.postos'), 'horas_dia', public.bmg_quest_var(o.id, 'conc.horas_dia'),
                                   'dias_semana', public.bmg_quest_var(o.id, 'conc.dias_semana'),
                                   'seguranca_noturna', public.bmg_quest_var(o.id, 'conc.seguranca_noturna')),
        'fm_reporting', public.bmg_quest_var(o.id, 'fm_reporting'),
        'zonas', (SELECT coalesce(jsonb_agg(jsonb_build_object('zona', z.valores -> 'zonas.zona', 'area_m2', z.valores -> 'zonas.area_m2',
                                                               'vezes_semana', z.valores -> 'zonas.vezes_semana') ORDER BY z.ordem), '[]'::jsonb)
                    FROM public.bmg_quest_linhas_lead(o.id, 'zonas') z),
        'fm_tarefas', (SELECT coalesce(jsonb_agg(jsonb_build_object('tarefa', t.valores -> 'fm_tarefas.tarefa',
                                                                    'vezes_ano', t.valores -> 'fm_tarefas.vezes_ano') ORDER BY t.ordem), '[]'::jsonb)
                         FROM public.bmg_quest_linhas_lead(o.id, 'fm_tarefas') t),
        'sistemas', (SELECT coalesce(jsonb_agg(jsonb_build_object('sistema', s.linha_chave, 'rotulo', s.rotulo, 'existe', 'sim',
                                                                  'unidades', s.valores -> 'sistemas.unidades',
                                                                  'executa', s.valores -> 'sistemas.executa') ORDER BY s.ordem), '[]'::jsonb)
                       FROM public.bmg_quest_linhas_lead(o.id, 'sistemas') s WHERE (s.valores ->> 'sistemas.existe')::boolean IS TRUE)),
      -- F2e (20270163420000): o diapositivo 04 = os problemas «vai para a proposta», pela ordem (+ itens estruturados).
      'diagnostico', public.bmg_diag_compat(o.id),
      'orcamento', jsonb_build_object('pacote_escolhido', orc.pacote_escolhido, 'congelado', true,
        'calculo', jsonb_build_object('disponivel', true, 'aviso_valores_exemplo', false, 'escolhido', orc.pacote_escolhido,
                                      'preco_escolhido', orc.preco_mensal, 'pacotes', v_pacotes, 'contratos_previstos', v_prev)),
      'proposta', jsonb_build_object('id', pr.id, 'versao', pr.versao, 'estado', 'apresentada', 'r2_em', pr.r2_em,
                                     'apresentada_em', pr.apresentada_em, 'valida_ate', pr.valida_ate)));
END;
$function$;

CREATE OR REPLACE FUNCTION public.bmg_quest_questionarios()
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
  SELECT '[{"chave": "icp", "titulo": "Filtro ICP", "papel_gate": "icp", "separador": "qualificacao",
            "papel": "Conta para o ICP: todas «sim» → MQL; alguma «não» → Não qualificada"},
           {"chave": "sql", "titulo": "Critérios SQL na R1", "papel_gate": "sql", "separador": "qualificacao",
            "papel": "Conta para os critérios SQL: todas «sim» → SQL (avançar para SQL e agendar a visita)"},
           {"chave": "levantamento", "titulo": "Ficha de levantamento", "papel_gate": "ficha", "separador": "levantamento",
            "papel": "Obrigatória para avançar para Diagnóstico (ficha a 100 %)"}]'::jsonb
  -- F2e (20270163420000): o diagnóstico deixou de ser um questionário (passou a problemas: bmg_diag_*). As perguntas antigas
  -- ficam na versão 1, só para leitura (bmg_diag_ler -> legado).
$function$;

CREATE OR REPLACE FUNCTION public.bmg_quest_criar_rascunho(p_org uuid, p_copiar_de uuid DEFAULT NULL::uuid, p_nota text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_origem uuid;
  v_id uuid;
  v_n integer;
  s record;
  v_s uuid;
  v_guc text;
BEGIN
  PERFORM public.bmg_quest_exigir_org(p_org, 'bmg.metodo.editar', 'preparar uma versão do questionário das leads');
  IF EXISTS (SELECT 1 FROM public.bmg_quest_versoes WHERE organization_id = p_org AND estado = 'rascunho') THEN
    RAISE EXCEPTION 'BMG101: Já há uma versão do questionário em rascunho: altere-a ou apague-a antes de criar outra.' USING ERRCODE = '23505';
  END IF;
  IF p_copiar_de IS NOT NULL THEN
    SELECT id INTO v_origem FROM public.bmg_quest_versoes WHERE id = p_copiar_de AND organization_id = p_org;
    IF v_origem IS NULL THEN RAISE EXCEPTION 'BMG004: Versão do questionário não encontrada.' USING ERRCODE = 'P0002'; END IF;
  ELSE
    v_origem := public.bmg_quest_em_vigor(p_org);
  END IF;
  IF p_nota IS NOT NULL AND length(p_nota) > 2000 THEN RAISE EXCEPTION 'BMG005: nota demasiado longa.' USING ERRCODE = '22023'; END IF;

  SELECT coalesce(max(versao), 0) + 1 INTO v_n FROM public.bmg_quest_versoes WHERE organization_id = p_org;
  INSERT INTO public.bmg_quest_versoes (organization_id, versao, estado, nota, created_by, updated_by)
  VALUES (p_org, v_n, 'rascunho', nullif(btrim(p_nota), ''), auth.uid(), auth.uid())
  RETURNING id INTO v_id;

  -- F2e (20270163420000): o diagnóstico já não é um questionário: as versões novas nascem sem a secção do diagnóstico.
  IF v_origem IS NULL THEN
    v_guc := current_setting('bmg.diag_legado', true);
    PERFORM set_config('bmg.diag_legado', 'on', true);
    PERFORM public.bmg_quest_semear_v1(v_id);
    DELETE FROM public.bmg_quest_seccoes WHERE versao_id = v_id AND questionario = 'diagnostico';
    PERFORM set_config('bmg.diag_legado', coalesce(v_guc, ''), true);
    RETURN v_id;
  END IF;
  FOR s IN SELECT * FROM public.bmg_quest_seccoes WHERE versao_id = v_origem AND questionario <> 'diagnostico' ORDER BY ordem LOOP
    INSERT INTO public.bmg_quest_seccoes (versao_id, organization_id, questionario, chave, titulo, ajuda, ordem, modo, separador,
                                          rotulo_item, visivel_se)
    VALUES (v_id, p_org, s.questionario, s.chave, s.titulo, s.ajuda, s.ordem, s.modo, s.separador, s.rotulo_item, s.visivel_se)
    RETURNING id INTO v_s;
    INSERT INTO public.bmg_quest_linhas (versao_id, organization_id, seccao_id, chave, rotulo, grupo, ordem, meta)
    SELECT v_id, p_org, v_s, l.chave, l.rotulo, l.grupo, l.ordem, l.meta FROM public.bmg_quest_linhas l WHERE l.seccao_id = s.id;
    INSERT INTO public.bmg_quest_perguntas (versao_id, organization_id, seccao_id, chave, rotulo, rotulo_item, ajuda, tipo, papel_gate,
                                            exige_positivo, unidade, minimo, maximo, decimais, opcoes, so_custos, variavel, visivel_se, ordem)
    SELECT v_id, p_org, v_s, p.chave, p.rotulo, p.rotulo_item, p.ajuda, p.tipo, p.papel_gate, p.exige_positivo, p.unidade, p.minimo,
           p.maximo, p.decimais, p.opcoes, p.so_custos, p.variavel, p.visivel_se, p.ordem
      FROM public.bmg_quest_perguntas p WHERE p.seccao_id = s.id;
  END LOOP;
  RETURN v_id;
END;
$function$;


-- ==============================================================================
-- 4. Prova: DEPOIS = ANTES (fora do diagnóstico) e o diapositivo 04 igual
-- ==============================================================================
SELECT pg_temp.f2e_foto('depois');
DO $prova$
DECLARE
  r record;
  v_n integer := 0;
  v_lista text := '';
BEGIN
  FOR r IN SELECT a.numero, k.chave
             FROM t_f2e a JOIN t_f2e d ON d.numero = a.numero AND d.fase = 'depois'
             CROSS JOIN LATERAL (SELECT x AS chave FROM jsonb_object_keys(a.r) x
                                 UNION SELECT x FROM jsonb_object_keys(d.r) x) k
            WHERE a.fase = 'antes' AND (a.r -> k.chave) IS DISTINCT FROM (d.r -> k.chave)
            ORDER BY 1, 2 LOOP
    v_n := v_n + 1;
    v_lista := v_lista || ' ' || r.numero || '/' || r.chave;
  END LOOP;
  IF (SELECT count(*) FROM t_f2e WHERE fase = 'antes') <> (SELECT count(*) FROM t_f2e WHERE fase = 'depois') THEN
    RAISE EXCEPTION 'P1: o número de leads mudou.';
  END IF;
  IF v_n > 0 THEN RAISE EXCEPTION 'P1: % diferença(s) fora do diagnóstico ou no diapositivo 04:%', v_n, v_lista; END IF;
  -- cada lead com diagnóstico antigo tem agora pelo menos 1 problema, todos «vai para a proposta» e sem serviço inventado
  IF EXISTS (SELECT 1 FROM public.bmg_oportunidades o
              WHERE num_nonnulls(public.bmg_quest_var(o.id, 'diag.problemas'), public.bmg_quest_var(o.id, 'diag.solucao'),
                                 public.bmg_quest_var(o.id, 'diag.resultado')) > 0
                AND NOT EXISTS (SELECT 1 FROM public.bmg_op_problemas p WHERE p.oportunidade_id = o.id))
     OR EXISTS (SELECT 1 FROM public.bmg_op_problemas WHERE origem <> 'migracao' OR servico IS NOT NULL OR NOT na_proposta) THEN
    RAISE EXCEPTION 'P2: migração incompleta.';
  END IF;
  -- as perguntas antigas ficaram só de leitura
  BEGIN
    UPDATE public.bmg_op_respostas x SET valor = x.valor
      FROM public.bmg_quest_perguntas q WHERE q.id = x.pergunta_id AND q.variavel = 'diag.problemas';
    IF FOUND THEN RAISE EXCEPTION 'P3: as respostas antigas do diagnóstico deixaram-se alterar.'; END IF;
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  IF jsonb_array_length(public.bmg_quest_questionarios()) <> 3 THEN RAISE EXCEPTION 'P4: questionários.'; END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_quest_seccoes s JOIN public.bmg_quest_versoes v ON v.id = s.versao_id
              WHERE v.estado = 'rascunho' AND s.questionario = 'diagnostico') THEN
    RAISE EXCEPTION 'P5: ficou um rascunho com a secção do diagnóstico.';
  END IF;
  RAISE NOTICE 'F2e: % problemas migrados em % leads; 0 diferenças fora do diagnóstico.',
    (SELECT count(*) FROM public.bmg_op_problemas), (SELECT count(DISTINCT oportunidade_id) FROM public.bmg_op_problemas);
END;
$prova$;

COMMIT;
