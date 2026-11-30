-- ==============================================================================
-- 20270131800000_cg_cerebro_valores.sql
--
-- CONTROLO DE GESTÃO: no separador Cérebro, os nós do grafo (cg_ler_agentes, bloco "11")
-- passam a trazer os valores da nota do Cérebro (olyvia_conhecimento), para o painel os
-- mostrar ao clicar num ponto. Só leitura do Cérebro; nada é escrito.
--
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...).
--
-- COMO FOI FEITA: texto = pg_get_functiondef VIVO de cg_ler_agentes (ramo RH, 30/11/2026) com
-- trocas pontuais; a guarda G1 confirma o md5 vivo. CREATE OR REPLACE só desta função cg_*.
-- O bloco "10" e o resto do "11" (resumo, arestas, e as chaves antigas de cada nó) não mudam.
--
-- O QUE MUDA: cada nó de "11".nos ganha
--   chave          = olyvia_conhecimento.chave (= o id do nó = o ?no= de /cerebro: chaveDe() em
--                    grafoConhecimento.ts, usado por CerebroOlyvia.tsx l.182/234); null em temas/agentes
--   atualizado_em  = olyvia_conhecimento.atualizado_em
--   titulo         = os primeiros 160 caracteres do título da nota
--   texto          = os primeiros 600 caracteres do texto da nota
--   v              = os valores ESCALARES de dados: números, booleanos, null e textos até 120
--                    caracteres; cada array passa a uma contagem n_<chave>; objetos ficam de fora.
--                    Nunca saem chaves que pareçam dados pessoais ou salário/€ por pessoa
--                    (mail, telefone, nif, iban, morada, endereço, cliente, salário, retribuição,
--                    ordenado, vencimento, ch, custo_hora, eur_h). Hoje isso tira orcamento.cliente.
--   titulo, texto e v seguem a RLS de olyvia_conhecimento (olyvia_conhecimento_ler), que é mais
--   fina do que cg_contexto: guia sempre; resumo só com negocios.obra.planear ou .executar;
--   negocio/obra/orcamento só de negócio não apagado; custos só com quotes.view_costs
--   (has_anew_permission, como a RLS) e de negócio não apagado. Fora disso: null.
--   (cg_contexto usa fn_quote_custos_pode, que também aceita quotes.manage e o system_admin;
--    a RLS exige quotes.view_costs. Por isso não chega a cg_contexto.)
--   NOTA: titulo e texto trazem o nome do cliente, como em /cerebro.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

-- ---- Guardas ----------------------------------------------------------------------
DO $g$
DECLARE
  v_t text;
  v_c text;
BEGIN
  -- G1 Só se substitui a partir da definição viva conhecida (md5 de pg_get_functiondef no ramo RH, 30/11/2026).
  IF md5(pg_get_functiondef(to_regprocedure('public.cg_ler_agentes(uuid)'))) IS DISTINCT FROM '571cac1a5fd61e13d8cef474b5609eca' THEN
    RAISE EXCEPTION 'G1: a definição viva de public.cg_ler_agentes não é a esperada (md5 571cac1a5fd61e13d8cef474b5609eca). Partir da nova.';
  END IF;
  -- G2 Dependências novas.
  IF to_regprocedure('public.has_anew_permission(uuid, text)') IS NULL THEN
    RAISE EXCEPTION 'G2: falta public.has_anew_permission(uuid, text).';
  END IF;
  FOR v_t, v_c IN SELECT * FROM (VALUES
    ('olyvia_conhecimento', 'chave'), ('olyvia_conhecimento', 'titulo'), ('olyvia_conhecimento', 'texto'),
    ('olyvia_conhecimento', 'dados'), ('olyvia_conhecimento', 'atualizado_em'), ('negocios', 'numero'), ('negocios', 'deleted_at')) x(t, c) LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = to_regclass('public.' || v_t)
                    AND a.attname::text = v_c AND NOT a.attisdropped) THEN
      RAISE EXCEPTION 'G2: falta a coluna public.%.%.', v_t, v_c;
    END IF;
  END LOOP;
END;
$g$;

-- ==============================================================================
-- cg_ler_agentes (texto = definição viva + as trocas do cabeçalho; só muda o bloco "11")
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.cg_ler_agentes(p_org uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  -- 20270131800000: os valores das notas do Cérebro seguem a RLS olyvia_conhecimento_ler
  v_custos boolean := public.has_anew_permission(auth.uid(), 'quotes.view_costs');
  v_resumo boolean := public.has_anew_permission(auth.uid(), 'negocios.obra.planear')
                      OR public.has_anew_permission(auth.uid(), 'negocios.obra.executar');
BEGIN
  PERFORM public.cg_contexto(p_org);

  RETURN jsonb_build_object(
    -- extra/sql/10
    '10', (
      with m as (select p_org o),
      colab as (select distinct lower(btrim(u.email)) em
                from public.anew_memberships am join public.anew_users u on u.id = am.user_id
                where am.organization_id = p_org and am.status = 'active' and am.role_is_client is not true
                  and u.deleted_at is null and nullif(btrim(u.email), '') is not null),
      k as (select c.* from public.olyvia_conhecimento c, m where c.organization_id = m.o),
      ob as (select k.numero, k.dados, k.atualizado_em, case when n.titulo ~* '(teste|claude|demo|fsdfdas|ffffff|bhhbyhb)' then 'teste' when (exists (select 1 from public.anew_entities ce join colab on colab.em = lower(btrim(ce.email)) where ce.id = n.entity_id) or exists (select 1 from public.anew_entity_emails cx join colab on colab.em = lower(btrim(cx.email)) where cx.entity_id = n.entity_id)) then 'interno' else 'real' end qual
             from k left join public.negocios n on n.numero = k.numero and n.organization_id = (select o from m) where k.tipo = 'obra'),
      pr as (select ob.numero, ob.qual, lower(p->>'agente') agente, coalesce(p->>'modo','pede') modo from ob, jsonb_array_elements(case when jsonb_typeof(ob.dados->'propostas')='array' then ob.dados->'propostas' else '[]' end) p),
      fe as (select o.codigo, f->>'q' q, lower(f->>'agente') agente, coalesce((f->>'auto')::boolean, true) auto, f->>'quem' quem, f ? 'desfeito' desfeito
             from public.ops_obra o, m, jsonb_array_elements(case when jsonb_typeof(o.estado_emylia->'agentes'->'feitos')='array' then o.estado_emylia->'agentes'->'feitos' else '[]' end) f
             where o.organization_id = m.o and exists (select 1 from public.negocios nv where nv.id = o.negocio_id and nv.organization_id = m.o and nv.deleted_at is null)),
      dg as (select o.codigo, d.key agente, d.value::int degrau from public.ops_obra o, m, jsonb_each_text(case when jsonb_typeof(o.estado_emylia->'agentes'->'degraus')='object' then o.estado_emylia->'agentes'->'degraus' else '{}' end) d where o.organization_id = m.o and exists (select 1 from public.negocios nv where nv.id = o.negocio_id and nv.organization_id = m.o and nv.deleted_at is null))
      select json_build_object(
       'gerado_em', now(),
       'notas_por_tipo', (select json_agg(x) from (select tipo, count(*) n, min(atualizado_em) de, max(atualizado_em) ate from k group by 1 order by 2 desc) x),
       'ultima_escrita', (select max(atualizado_em) from k),
       'resumo_do_dia', (select json_build_object('atualizado_em', atualizado_em, 'obras', dados->'obras', 'decisoes_a_espera', dados->'decisoes', 'feitos_hoje_pelos_agentes', dados->'feitos', 'volta', dados->'volta', 'origem', dados->'origem')
           from k where tipo = 'resumo' order by atualizado_em desc limit 1),
       'obras', (select json_agg(x order by numero) from (select numero, qual, dados->>'estado' estado, (dados->>'decisoes')::int decisoes_registadas,
           (select count(*) from pr where pr.numero = ob.numero and modo = 'pede') pedem_decisao,
           (select count(*) from pr where pr.numero = ob.numero and modo = 'prazo') aplicam_ao_fim_do_dia,
           (select count(*) from pr where pr.numero = ob.numero and modo = 'ja') aplicam_ja,
           (select count(*) from pr where pr.numero = ob.numero and modo = 'ver') so_observam,
           jsonb_array_length(case when jsonb_typeof(dados->'feitos')='array' then dados->'feitos' else '[]' end) feitos_hoje,
           dados->'degraus' degraus from ob) x),
       'propostas_por_agente', (select json_agg(x) from (select agente, count(*) total, count(*) filter (where modo='pede') pedem, count(*) filter (where modo='prazo') prazo,
           count(*) filter (where modo='ja') ja, count(*) filter (where modo='ver') ver, count(distinct numero) obras from pr group by 1 order by 2 desc) x),
       'decisoes_a_espera_total', (select count(*) from pr where modo = 'pede'),
       'decisoes_a_espera_obras_reais', (select count(*) from pr where modo = 'pede' and qual = 'real'),
       'feitos_historico', (select json_build_object('total', count(*), 'desfeitos', count(*) filter (where desfeito),
           'sozinhos', count(*) filter (where auto), 'aprovados_por_pessoa', count(*) filter (where not auto),
           'por_agente', (select json_object_agg(agente, c) from (select agente, count(*) c from fe group by 1) y),
           'por_dia', (select json_agg(z order by dia) from (select left(q,10) dia, count(*) n, count(*) filter (where auto) sozinhos, count(*) filter (where not auto) aprovados from fe group by 1) z)) from fe),
       'recusadas', (select coalesce(sum((select count(*) from jsonb_object_keys(case when jsonb_typeof(o.estado_emylia->'agentes'->'recusadas')='object' then o.estado_emylia->'agentes'->'recusadas' else '{}' end))),0) from public.ops_obra o, m where o.organization_id = m.o and exists (select 1 from public.negocios nv where nv.id = o.negocio_id and nv.organization_id = m.o and nv.deleted_at is null)),
       'propostas_vistas', (select coalesce(sum((select count(*) from jsonb_object_keys(case when jsonb_typeof(o.estado_emylia->'agentes'->'vistos')='object' then o.estado_emylia->'agentes'->'vistos' else '{}' end))),0) from public.ops_obra o, m where o.organization_id = m.o and exists (select 1 from public.negocios nv where nv.id = o.negocio_id and nv.organization_id = m.o and nv.deleted_at is null)),
       'degraus_mudados_a_mao', (select coalesce(json_agg(x),'[]') from (select agente, degrau, count(*) obras from dg group by 1,2) x),
       'degraus_de_origem', json_build_object('plano',2,'equipa',2,'materiais',1,'cliente',1,'margem',1,'aprendizagem',0),
       'avisos_sino_agentes', (select json_build_object('n', count(*), 'por_ler', count(*) filter (where not coalesce(is_read,false))) from public.notifications, m where organization_id = m.o and type = 'agentes_decisoes')
      )
    )::jsonb,
    -- extra/sql/11
    '11', (
      with m as (select p_org o),
      colab as (select distinct lower(btrim(u.email)) em
                from public.anew_memberships am join public.anew_users u on u.id = am.user_id
                where am.organization_id = p_org and am.status = 'active' and am.role_is_client is not true
                  and u.deleted_at is null and nullif(btrim(u.email), '') is not null),
      k as (select c.chave, c.tipo, c.numero, c.titulo, c.texto, c.dados, c.atualizado_em from public.olyvia_conhecimento c, m
            where c.organization_id = m.o and c.tipo in ('guia','resumo','negocio','obra','orcamento','custos')),
      kn as (select distinct on (id) * from (select coalesce(chave, tipo || ':' || coalesce(numero::text, titulo)) id, * from k) z order by id),
      temas(id, titulo, re) as (values ('tema:negocios','Negocios','neg[óo]cio|proposta|or[çc]amento|fases? d'), ('tema:obras','Obras','\mobras?\M|plano|gantt|est[úu]dio'),
            ('tema:agentes','Agentes','agente|degrau|autonomia|aprend'), ('tema:voz','Voz e chat','\mvoz\M|falar|chat|ovelha'), ('tema:portal','Portal do cliente','portal')),
      agentes(id, nome) as (values ('plano','Plano'),('equipa','Equipa'),('materiais','Materiais'),('cliente','Cliente'),('margem','Margem'),('aprendizagem','Aprendizagem')),
      neg as (select numero, case when titulo ~* '(teste|claude|demo|fsdfdas|ffffff|bhhbyhb)' then 'teste' when (exists (select 1 from public.anew_entities ce join colab on colab.em = lower(btrim(ce.email)) where ce.id = negocios.entity_id) or exists (select 1 from public.anew_entity_emails cx join colab on colab.em = lower(btrim(cx.email)) where cx.entity_id = negocios.entity_id)) then 'interno' else 'real' end qual from public.negocios, m where organization_id = m.o),
      guia_t as (select g.id, t.id tema from kn g join temas t on g.titulo ~* t.re where g.tipo = 'guia'),
      guia_f as (select g.id, t.id tema from kn g join temas t on split_part(g.texto, '. ', 1) ~* t.re where g.tipo = 'guia' and g.id not in (select id from guia_t)),
      guia_e as (select id, tema from guia_t union all select id, tema from guia_f
                 union all select id, 'tema:obras' from kn where tipo = 'guia' and id not in (select id from guia_t) and id not in (select id from guia_f)),
      pr as (select kn.numero, a.id agente, bool_or(coalesce(p->>'modo','pede') = 'pede') pede
             from kn, jsonb_array_elements(case when jsonb_typeof(kn.dados->'propostas')='array' then kn.dados->'propostas' else '[]' end) p
             join agentes a on lower(p->>'agente') in (a.id, lower(a.nome)) where kn.tipo = 'obra' group by 1,2
             union all
             select kn.numero, a.id, false from kn, jsonb_array_elements(case when jsonb_typeof(kn.dados->'feitos')='array' then kn.dados->'feitos' else '[]' end) f
             join agentes a on lower(f->>'agente') in (a.id, lower(a.nome)) where kn.tipo = 'obra'),
      e0 as (
        select id de, 'tema:negocios' para, 'tema' tipo, false ativa from kn where tipo = 'negocio'
        union all select x.id, coalesce(n.id, case when x.tipo = 'obra' then 'tema:obras' else 'tema:negocios' end), case when n.id is null then 'tema' else 'negocio' end, false
          from kn x left join kn n on n.tipo = 'negocio' and n.numero = x.numero where x.tipo in ('orcamento','custos','obra')
        union all select o.id, c.id, 'negocio', false from kn c join kn o on o.tipo = 'orcamento' and o.numero = c.numero where c.tipo = 'custos'
        union all select id, 'tema:obras', 'tema', false from kn where tipo = 'obra'
        union all select id, 'tema:obras', 'tema', false from kn where tipo = 'resumo'
        union all select id, 'tema:agentes', 'tema', false from kn where tipo = 'resumo'
        union all select id, tema, 'tema', false from guia_e
        union all select 'agente:' || a.id, 'tema:agentes', 'tema', false from agentes a where exists (select 1 from kn where tipo in ('obra','resumo'))
        union all select r.id, o.id, 'resumo', false from kn r, kn o where r.tipo = 'resumo' and o.tipo = 'obra'
        union all select 'agente:' || pr.agente, o.id, 'agente', bool_or(pr.pede) from pr join kn o on o.tipo = 'obra' and o.numero = pr.numero group by pr.agente, o.id),
      tcom as (select distinct t from (select de t from e0 union select para from e0) z where t like 'tema:%'),
      e1 as (select * from e0 union all
             select a, b, 'tema', false from (values ('tema:portal','tema:negocios'),('tema:voz','tema:agentes'),('tema:obras','tema:agentes'),('tema:negocios','tema:obras')) v(a,b)
             where a in (select t from tcom) and b in (select t from tcom)),
      ed as (select least(de,para) de, greatest(de,para) para, min(tipo) tipo, bool_or(ativa) ativa from e1 where de <> para group by 1,2),
      nos as (
        select kn.id, kn.tipo, kn.numero, case when kn.tipo = 'guia' then kn.titulo when kn.tipo = 'resumo' then 'O dia das obras' else initcap(kn.tipo) || ' ' || kn.numero end rotulo,
               case when kn.tipo = 'obra' then coalesce((select count(*) from pr where pr.numero = kn.numero and pr.pede), 0) else 0 end decisoes_flag,
               (select qual from neg where neg.numero = kn.numero) qualidade,
        kn.chave, kn.atualizado_em, case kn.tipo when 'guia' then true when 'resumo' then v_resumo when 'custos' then v_custos and exists (select 1 from public.negocios nv where nv.organization_id = (select m.o from m) and nv.numero = kn.numero and nv.deleted_at is null) when 'negocio' then exists (select 1 from public.negocios nv where nv.organization_id = (select m.o from m) and nv.numero = kn.numero and nv.deleted_at is null) when 'obra' then exists (select 1 from public.negocios nv where nv.organization_id = (select m.o from m) and nv.numero = kn.numero and nv.deleted_at is null) when 'orcamento' then exists (select 1 from public.negocios nv where nv.organization_id = (select m.o from m) and nv.numero = kn.numero and nv.deleted_at is null) else false end vis,
        kn.titulo tit, kn.texto txt, kn.dados dd
        from kn
        union all select t.id, 'tema', null, t.titulo, 0, null, null, null::timestamptz, false, null, null, null::jsonb from temas t where t.id in (select t from tcom)
        union all select 'agente:' || a.id, 'agente', null, a.nome, 0, null, null, null::timestamptz, false, null, null, null::jsonb from agentes a where exists (select 1 from kn where tipo in ('obra','resumo'))),
      nos_g as (select n.*, (select count(*) from ed where ed.de = n.id or ed.para = n.id) grau from nos n)
      select json_build_object(
       'gerado_em', now(),
       'regra', 'montarGrafo() em src/emylia/cerebro/grafoConhecimento.ts; decisoes_flag = n.o de agentes que pedem decisao nessa obra',
       'resumo', json_build_object('nos', (select count(*) from nos_g), 'arestas', (select count(*) from ed),
           'nos_por_tipo', (select json_object_agg(tipo, c) from (select tipo, count(*) c from nos_g group by 1) x),
           'arestas_por_tipo', (select json_object_agg(tipo, c) from (select tipo, count(*) c from ed group by 1) x),
           'arestas_ativas', (select count(*) from ed where ativa),
           'grau_medio', (select round(avg(grau),2) from nos_g), 'nos_isolados', (select count(*) from nos_g where grau = 0)),
       'nos', (select json_agg(json_build_object('id', id, 'tipo', tipo, 'numero', numero, 'rotulo', rotulo, 'grau', grau, 'qualidade', qualidade, 'agentes_a_pedir', decisoes_flag, 'chave', chave, 'atualizado_em', atualizado_em, 'titulo', case when vis then left(tit, 160) end, 'texto', case when vis then left(txt, 600) end, 'v', case when vis then coalesce((select jsonb_object_agg(case when jsonb_typeof(d.value) = 'array' then 'n_' || d.key else d.key end, case when jsonb_typeof(d.value) = 'array' then to_jsonb(jsonb_array_length(d.value)) else d.value end) from jsonb_each(case when jsonb_typeof(dd) = 'object' then dd else '{}'::jsonb end) d where (jsonb_typeof(d.value) in ('number', 'boolean', 'null', 'array') or (jsonb_typeof(d.value) = 'string' and length(d.value #>> '{}') <= 120)) and lower(d.key) !~ '(mail|telefone|telemovel|phone|nif|iban|morada|endereco|address|cliente|salari|retribui|ordenado|vencimento|^ch$|custo_?hora|eur_?h)'), '{}'::jsonb) end) order by tipo, numero) from nos_g),
       'arestas', (select json_agg(json_build_object('de', de, 'para', para, 'tipo', tipo, 'ativa', ativa)) from ed)
      )
    )::jsonb
  );
END;
$function$;

-- Direitos (CREATE OR REPLACE mantém-nos; repetidos por segurança)
REVOKE ALL ON FUNCTION public.cg_ler_agentes(uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.cg_ler_agentes(uuid) TO authenticated;

-- ==============================================================================
-- Conferir
-- ==============================================================================
DO $conferir$
BEGIN
  IF NOT has_function_privilege('authenticated', 'public.cg_ler_agentes(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.cg_ler_agentes(uuid)', 'EXECUTE')
     OR has_function_privilege('service_role', 'public.cg_ler_agentes(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'C1: direitos de execução errados em cg_ler_agentes.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc p WHERE p.oid = to_regprocedure('public.cg_ler_agentes(uuid)') AND p.prosecdef
                   AND p.provolatile = 's' AND 'search_path=""' = ANY (p.proconfig)
                   AND p.prosrc LIKE '%v_custos%' AND p.prosrc LIKE '%''atualizado_em'', atualizado_em%') THEN
    RAISE EXCEPTION 'C2: cg_ler_agentes não ficou com os valores do Cérebro.';
  END IF;
END;
$conferir$;

COMMIT;
