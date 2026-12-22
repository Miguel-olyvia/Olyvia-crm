-- ==============================================================================
-- 20270169200000 — BMG-Services, CRM → Pessoas: bmg_ler_pessoas v3 (só leitura; três campos novos)
-- ==============================================================================
-- CREATE OR REPLACE de bmg_ler_pessoas a partir da definição VIVA (md5 do prosrc 858a88f62f1af12b12e0e4ca57f08fd8 = 20270169100000),
-- mesma assinatura, SECURITY DEFINER, search_path '', STABLE; CREATE OR REPLACE mantém dono e privilégios. Só estes acréscimos:
--  1. por pessoa  'organization_id' (a empresa da pessoa).
--  2. por ligação 'campo_ganha' { id } | null — a ligação com origem_campo 'lead.ganha' do par (só existe em ligações a edifícios),
--     para o ecrã a desligar com bmg_desligar_pessoa (que já a aceita: só recusa lead.contacto/edificio.admin/edificio.contacto/portal).
--  3. por ligação a lead 'ultimo_contacto' — o cálculo do ultimo_contacto da pessoa restrito a essa lead: max(datas reais da lead
--     (R1, visita, proposta apresentada, follow-ups feitos; só ≤ hoje; como no ultimo_contacto da pessoa, só quando a pessoa é o
--     contacto da lead — lead.contacto), registos visíveis com oportunidade_id = essa lead e em ≤ agora). Datas → 00:00 de Lisboa,
--     como o da pessoa (timestamptz). Sem nenhuma → null. Os pedidos do portal não contam (não são de lead).
-- Nada mais muda (o resto do jsonb é igual — ver supabase/tests/bmg_ler_pessoas_v3.test.sql).
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção, depois de 20270169100000.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  -- bmg_ler_pessoas tem de ser a versão de que esta migração parte (a viva em 22/12/2026 = 20270169100000)
  IF (SELECT md5(p.prosrc) FROM pg_proc p WHERE p.oid = 'public.bmg_ler_pessoas(uuid)'::regprocedure)
     IS DISTINCT FROM '858a88f62f1af12b12e0e4ca57f08fd8' THEN
    RAISE EXCEPTION 'G3: bmg_ler_pessoas mudou desde 20270169100000: refazer o CREATE OR REPLACE a partir da definição viva.';
  END IF;
  IF to_regprocedure('public.bmg_desligar_pessoa(uuid)') IS NULL THEN
    RAISE EXCEPTION 'G1: falta a fatia B (20270169100000).';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- bmg_ler_pessoas: a definição VIVA (= 20270169100000) + 'organization_id' por pessoa, 'campo_ganha' por ligação e
-- 'ultimo_contacto' por ligação a lead.
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.bmg_ler_pessoas(p_org uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_leads   boolean;
  v_eds     boolean;
  v_portal  boolean;
  v_orgs_l  uuid[] := ARRAY[]::uuid[];
  v_orgs_e  uuid[] := ARRAY[]::uuid[];
  v_orgs    uuid[];
  v_editar  uuid[];
  v_ed_l    uuid[];
  v_ed_e    uuid[];
  v_hoje    date := public.bmg_hoje();
  v_pessoas jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000';
  END IF;
  IF p_org IS NULL OR NOT public.org_modulo_ativo(p_org, 'bmg_edificios') THEN
    RAISE EXCEPTION 'BMG003: O módulo Edifícios não está ativo nesta empresa.' USING ERRCODE = '42501';
  END IF;
  v_leads  := public.bmg_pode('bmg.comercial.ver', p_org);
  v_eds    := public.bmg_pode('bmg.edificios.ver', p_org);
  v_portal := public.bmg_pode('bmg.portal.gerir', p_org);
  IF NOT (v_leads OR v_eds OR v_portal) THEN
    RAISE EXCEPTION 'BMG002: Sem permissão para % nesta empresa.', 'ver as pessoas' USING ERRCODE = '42501';
  END IF;
  -- as mesmas empresas que bmg_ler_leads e bmg_ler_carteira leem
  IF v_leads THEN
    v_orgs_l := ARRAY(SELECT a FROM public.bmg_orgs_ambito(p_org) a
                       WHERE a IN (SELECT public.bmg_orgs_com_perm('bmg.comercial.ver')) AND public.org_modulo_ativo(a, 'bmg_comercial'));
  END IF;
  IF v_eds THEN
    v_orgs_e := ARRAY(SELECT a FROM public.bmg_orgs_ambito(p_org) a WHERE a IN (SELECT public.bmg_orgs_com_perm('bmg.edificios.ver')));
  END IF;
  v_orgs := ARRAY(SELECT unnest(v_orgs_l) UNION SELECT unnest(v_orgs_e) UNION SELECT p_org WHERE v_portal);
  v_editar := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.comercial.editar') UNION SELECT public.bmg_orgs_com_perm('bmg.edificios.editar'));
  -- (20270169100000) editar a ligação: as regras de bmg_ligar_pessoa / bmg_desligar_pessoa
  v_ed_l := ARRAY(SELECT a FROM public.bmg_orgs_com_perm('bmg.comercial.editar') a WHERE public.org_modulo_ativo(a, 'bmg_comercial'));
  v_ed_e := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.edificios.editar'));

  WITH
  eds AS (
    SELECT e.id FROM public.bmg_edificios e
     WHERE e.deleted_at IS NULL
       AND (e.organization_id = ANY (v_orgs_e)
            OR EXISTS (SELECT 1 FROM public.bmg_edificio_orgs eo WHERE eo.edificio_id = e.id AND eo.organization_id = ANY (v_orgs_e)
                          AND (eo.ate IS NULL OR eo.ate >= current_date)))
  ),
  pus AS (
    SELECT u.* FROM public.bmg_portal_utilizadores u
     WHERE v_portal AND u.organization_id = p_org AND u.anonimizado_em IS NULL
  ),
  lig AS (
    SELECT l.contacto_id, 'lead'::text AS tipo, l.oportunidade_id AS ref, l.papel, l.influencia, l.nota, l.origem_campo, l.created_at,
           l.id AS ligacao_id
      FROM public.bmg_contacto_ligacoes l
      JOIN public.bmg_oportunidades o ON o.id = l.oportunidade_id AND o.deleted_at IS NULL
     WHERE o.organization_id = ANY (v_orgs_l)
    UNION ALL
    SELECT l.contacto_id, 'edificio'::text, l.edificio_id, l.papel, l.influencia, l.nota, l.origem_campo, l.created_at, l.id
      FROM public.bmg_contacto_ligacoes l
     WHERE l.edificio_id IS NOT NULL
       AND (l.edificio_id IN (SELECT eds.id FROM eds)
            OR (l.origem_campo = 'portal'
                AND EXISTS (SELECT 1 FROM public.bmg_contactos c JOIN pus ON pus.id = c.portal_utilizador_id WHERE c.id = l.contacto_id)
                AND EXISTS (SELECT 1 FROM public.bmg_edificios e WHERE e.id = l.edificio_id AND e.deleted_at IS NULL)))
  ),
  pes AS (
    SELECT c.* FROM public.bmg_contactos c
     WHERE c.deleted_at IS NULL
       AND (c.id IN (SELECT lig.contacto_id FROM lig)
            OR c.portal_utilizador_id IN (SELECT pus.id FROM pus)
            OR (c.organization_id = ANY (v_orgs) AND c.portal_utilizador_id IS NULL
                AND NOT EXISTS (SELECT 1 FROM public.bmg_contacto_ligacoes x WHERE x.contacto_id = c.id)))
  ),
  lg AS (   -- uma ligação por pessoa e alvo: o papel mais forte das várias origens
    SELECT lig.contacto_id, lig.tipo, lig.ref,
           (array_agg(lig.papel ORDER BY public.bmg_contacto_papel_ordem(lig.papel), lig.created_at))[1] AS papel,
           (array_agg(lig.influencia ORDER BY public.bmg_contacto_papel_ordem(lig.papel), lig.created_at)
              FILTER (WHERE lig.influencia IS NOT NULL))[1] AS influencia,
           (array_agg(lig.nota ORDER BY lig.created_at DESC) FILTER (WHERE lig.nota IS NOT NULL))[1] AS nota,
           array_agg(DISTINCT coalesce(lig.origem_campo, 'manual')) AS origens,
           -- (20270169100000) a ligação manual do par (uma no máximo: bmg_contacto_ligacoes_lead_uq / _edificio_uq)
           (array_agg(jsonb_build_object('id', lig.ligacao_id, 'papel', lig.papel, 'influencia', lig.influencia, 'nota', lig.nota))
              FILTER (WHERE lig.origem_campo IS NULL))[1] AS manual,
           -- (20270169200000) a cópia 'lead.ganha' do par (uma no máximo: bmg_contacto_ligacoes_edificio_uq), para desligar
           (array_agg(lig.ligacao_id) FILTER (WHERE lig.origem_campo = 'lead.ganha'))[1] AS campo_ganha
      FROM lig GROUP BY lig.contacto_id, lig.tipo, lig.ref
  ),
  lj AS (
    SELECT lg.contacto_id, lg.tipo, lg.papel, coalesce(o.nome, e.nome) AS nome_ref,
           jsonb_build_object(
             'tipo', lg.tipo, 'id', lg.ref, 'nome', coalesce(o.nome, e.nome), 'papel', lg.papel, 'influencia', lg.influencia,
             'nota', lg.nota, 'origens', to_jsonb(lg.origens), 'manual', lg.manual,
             'campo_ganha', CASE WHEN lg.campo_ganha IS NOT NULL THEN jsonb_build_object('id', lg.campo_ganha) END,
             'pode_editar', CASE WHEN lg.tipo = 'lead' THEN coalesce(o.organization_id = ANY (v_ed_l), false)
                                 ELSE coalesce(e.organization_id = ANY (v_ed_e), false) END
           ) || CASE WHEN lg.tipo = 'lead' THEN jsonb_build_object(
             'numero', o.numero, 'etapa', o.etapa, 'resultado', o.resultado, 'proxima_acao', o.proxima_acao,
             'decisor_cargo', o.decisor_cargo, 'edificio_id', o.edificio_id, 'edificio_nome', eg.nome,
             'proposta_apresentada_em', CASE WHEN pr.estado = 'apresentada' THEN pr.apresentada_em END,
             'alerta_d30', pr.estado = 'apresentada' AND v_hoje - pr.apresentada_em >= 30 AND o.resultado IS NULL,
             'ultimo_contacto', uc.ultimo)
           ELSE jsonb_build_object('estado', e.estado, 'portal_desde', pe.desde, 'portal_ate', pe.ate) END AS j
      FROM lg
      LEFT JOIN public.bmg_oportunidades o ON lg.tipo = 'lead' AND o.id = lg.ref
      LEFT JOIN LATERAL (SELECT p.id, p.estado, p.apresentada_em FROM public.bmg_op_propostas p
                          WHERE lg.tipo = 'lead' AND p.oportunidade_id = lg.ref AND p.estado <> 'substituida' LIMIT 1) pr ON true
      -- (20270169200000) o último contacto da pessoa SÓ nesta lead: o cálculo do ultimo_contacto da pessoa (dl + rm) restrito à lead —
      --   as datas reais da lead (R1, visita, proposta apresentada, follow-ups feitos; só passadas), como no dl só quando a pessoa é o
      --   contacto da lead (lead.contacto), e os registos visíveis sobre esta lead (os de rg com oportunidade_id = a lead).
      LEFT JOIN LATERAL (
        SELECT greatest(
                 ((SELECT max(z.d) FILTER (WHERE z.d <= v_hoje) FROM (
                     SELECT o.r1_em AS d UNION ALL SELECT o.visita_em UNION ALL SELECT pr.apresentada_em
                     UNION ALL SELECT f.feito_em FROM public.bmg_op_followups f WHERE f.proposta_id = pr.id) z
                    WHERE 'lead.contacto' = ANY (lg.origens))::timestamp AT TIME ZONE 'Europe/Lisbon'),
                 (SELECT max(r.em) FROM public.bmg_contacto_registos r
                   WHERE r.contacto_id = lg.contacto_id AND r.oportunidade_id = lg.ref AND r.deleted_at IS NULL AND r.em <= now())
               ) AS ultimo
         WHERE lg.tipo = 'lead'
      ) uc ON true
      LEFT JOIN public.bmg_edificios eg ON lg.tipo = 'lead' AND eg.id = o.edificio_id AND eg.deleted_at IS NULL
      LEFT JOIN public.bmg_edificios e ON lg.tipo = 'edificio' AND e.id = lg.ref
      LEFT JOIN LATERAL (SELECT x.desde, x.ate FROM public.bmg_contactos c
                           JOIN pus ON pus.id = c.portal_utilizador_id
                           JOIN public.bmg_portal_edificios x ON x.utilizador_id = pus.id AND x.edificio_id = lg.ref
                          WHERE lg.tipo = 'edificio' AND c.id = lg.contacto_id LIMIT 1) pe ON true
  ),
  dl AS (   -- datas reais da lead do contacto (só passadas): R1, visita, proposta apresentada, follow-ups feitos
    SELECT lig.contacto_id, max(x.d) AS ultimo,
           min(o.proxima_acao) FILTER (WHERE o.resultado IS NULL) AS proxima_acao
      FROM lig
      JOIN public.bmg_oportunidades o ON o.id = lig.ref
      LEFT JOIN LATERAL (SELECT p.id, p.apresentada_em FROM public.bmg_op_propostas p
                          WHERE p.oportunidade_id = o.id AND p.estado <> 'substituida' LIMIT 1) pr ON true
      LEFT JOIN LATERAL (
        SELECT max(z.d) FILTER (WHERE z.d <= v_hoje) AS d FROM (
          SELECT o.r1_em AS d UNION ALL SELECT o.visita_em UNION ALL SELECT pr.apresentada_em
          UNION ALL SELECT f.feito_em FROM public.bmg_op_followups f WHERE f.proposta_id = pr.id) z
      ) x ON true
     WHERE lig.tipo = 'lead' AND lig.origem_campo = 'lead.contacto'
     GROUP BY lig.contacto_id
  ),
  dp AS (   -- pedidos do portal do acesso da pessoa
    SELECT c.id AS contacto_id, max(pd.created_at) AS ultimo, count(*) FILTER (WHERE pd.estado = 'pendente') AS pendentes
      FROM pes c JOIN pus ON pus.id = c.portal_utilizador_id
      JOIN public.bmg_portal_pedidos pd ON pd.utilizador_id = pus.id
     GROUP BY c.id
  ),
  rg AS (   -- registos visíveis: gerais, ou sobre uma lead/edifício que o utilizador vê
    SELECT r.* FROM public.bmg_contacto_registos r
     WHERE r.deleted_at IS NULL AND r.contacto_id IN (SELECT pes.id FROM pes)
       AND ((r.oportunidade_id IS NULL AND r.edificio_id IS NULL)
            OR (r.oportunidade_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.bmg_oportunidades o WHERE o.id = r.oportunidade_id
                                                            AND o.deleted_at IS NULL AND o.organization_id = ANY (v_orgs_l)))
            OR (r.edificio_id IS NOT NULL AND r.edificio_id IN (SELECT eds.id FROM eds)))
  ),
  rm AS (
    SELECT rg.contacto_id, max(rg.em) FILTER (WHERE rg.em <= now()) AS ultimo, count(*) AS n FROM rg GROUP BY rg.contacto_id
  ),
  -- (20270169100000) os eventos do ecrã antigo (pessoasBmg.ts: registoDeLead / registoDePortal) + os contactos registados.
  --   Lead: só a pessoa que é o contacto da lead (lead.contacto, como o ecrã antigo e o dl) e só leads visíveis (lig = comercial.ver);
  --   portal: só com bmg.portal.gerir (pus); registos: os visíveis (rg). Só datas reais: R1, visita e follow-ups até hoje.
  ldc AS (
    SELECT DISTINCT lig.contacto_id, lig.ref AS op FROM lig WHERE lig.tipo = 'lead' AND lig.origem_campo = 'lead.contacto'
  ),
  ev0 AS (
    SELECT ldc.contacto_id, o.created_at AS ts, to_jsonb(o.created_at) AS em, 'Entrada' AS tipo,
           'Lead «' || o.nome || '» criada' || coalesce(' (' || nullif(btrim(o.origem), '') || ')', '') AS texto, 'marco' AS tom
      FROM ldc JOIN public.bmg_oportunidades o ON o.id = ldc.op
    UNION ALL
    SELECT ldc.contacto_id, h.em, to_jsonb(h.em), 'Etapa',
           'Lead «' || o.nome || '» em «' || coalesce((ARRAY['Entrada', 'MQL', 'R1', 'SQL', 'Visita de levantamento', 'Diagnóstico', 'Orçamento',
                                                             'Proposta', 'R2', 'Follow-up / R3', 'Fecho'])[array_position(public.bmg_op_etapas(), h.etapa_para)],
                                                      h.etapa_para) || '»', 'marco'
      FROM ldc JOIN public.bmg_oportunidades o ON o.id = ldc.op
      CROSS JOIN LATERAL (SELECT x.em, x.etapa_para FROM public.bmg_op_historico x
                           WHERE x.oportunidade_id = ldc.op AND x.tipo = 'etapa' AND x.etapa_para IS NOT NULL ORDER BY x.em DESC LIMIT 100) h
    UNION ALL
    SELECT ldc.contacto_id, o.r1_em::timestamp AT TIME ZONE 'Europe/Lisbon', to_jsonb(o.r1_em), 'Reunião', 'R1', 'contacto'
      FROM ldc JOIN public.bmg_oportunidades o ON o.id = ldc.op WHERE o.r1_em <= v_hoje
    UNION ALL
    SELECT ldc.contacto_id, o.visita_em::timestamp AT TIME ZONE 'Europe/Lisbon', to_jsonb(o.visita_em), 'Visita', 'Visita de levantamento', 'contacto'
      FROM ldc JOIN public.bmg_oportunidades o ON o.id = ldc.op WHERE o.visita_em <= v_hoje
    UNION ALL
    SELECT ldc.contacto_id, pr.apresentada_em::timestamp AT TIME ZONE 'Europe/Lisbon', to_jsonb(pr.apresentada_em), 'Proposta',
           'Proposta' || coalesce(' ' || oc.pacote_escolhido, '') || ' apresentada na R2', 'contacto'
      FROM ldc
      JOIN LATERAL (SELECT p.id, p.apresentada_em, p.orcamento_id FROM public.bmg_op_propostas p
                     WHERE p.oportunidade_id = ldc.op AND p.estado <> 'substituida' LIMIT 1) pr ON true
      LEFT JOIN public.bmg_op_orcamentos oc ON oc.id = pr.orcamento_id
     WHERE pr.apresentada_em IS NOT NULL
    UNION ALL
    SELECT ldc.contacto_id, f.feito_em::timestamp AT TIME ZONE 'Europe/Lisbon', to_jsonb(f.feito_em), 'Follow-up',
           'Follow-up D+' || f.dia || coalesce(' (' || nullif(f.canal, '') || ')', ''), 'contacto'
      FROM ldc
      JOIN LATERAL (SELECT p.id FROM public.bmg_op_propostas p
                     WHERE p.oportunidade_id = ldc.op AND p.estado <> 'substituida' LIMIT 1) pr ON true
      JOIN public.bmg_op_followups f ON f.proposta_id = pr.id
     WHERE f.feito_em <= v_hoje
    UNION ALL
    SELECT ldc.contacto_id, o.fechada_em::timestamp AT TIME ZONE 'Europe/Lisbon', to_jsonb(o.fechada_em), 'Fecho',
           'Lead ' || CASE o.resultado WHEN 'ganha' THEN 'ganha' WHEN 'perdida' THEN 'perdida' WHEN 'reativavel' THEN 'reativável'
                                       ELSE o.resultado END, 'marco'
      FROM ldc JOIN public.bmg_oportunidades o ON o.id = ldc.op WHERE o.resultado IS NOT NULL AND o.fechada_em IS NOT NULL
    UNION ALL
    SELECT ldc.contacto_id, k.inicio::timestamp AT TIME ZONE 'Europe/Lisbon', to_jsonb(k.inicio), 'Contrato',
           'Contrato ' || k.numero || ' · ' || k.servico_nome || coalesce(' (' || public.bmg_nome_curto(k.organization_id) || ')', ''), 'marco'
      FROM ldc JOIN public.bmg_contratos k ON k.oportunidade_id = ldc.op WHERE k.inicio IS NOT NULL
    UNION ALL
    SELECT c.id, z.ts, to_jsonb(z.ts), 'Portal', z.texto, 'portal'
      FROM pes c JOIN pus pu ON pu.id = c.portal_utilizador_id
      CROSS JOIN LATERAL (VALUES (pu.convidado_em, 'Convidado para o portal do cliente'),
                                 (pu.conta_ligada_em, 'Ativou o acesso ao portal'),
                                 (pu.ultimo_acesso_em, 'Último acesso ao portal'),
                                 (pu.revogado_em, 'Acesso revogado' || coalesce(': ' || nullif(btrim(pu.revogado_motivo), ''), ''))) z(ts, texto)
     WHERE z.ts IS NOT NULL
    UNION ALL
    SELECT c.id, pd.created_at, to_jsonb(pd.created_at), CASE WHEN pd.tipo = 'avaria' THEN 'Avaria' ELSE 'Pedido' END,
           pd.titulo || ' (' || e.nome || ')', 'ocorrencia'
      FROM pes c JOIN pus pu ON pu.id = c.portal_utilizador_id
      JOIN public.bmg_portal_pedidos pd ON pd.utilizador_id = pu.id
      JOIN public.bmg_edificios e ON e.id = pd.edificio_id
    UNION ALL
    SELECT rg.contacto_id, rg.em, to_jsonb(rg.em),
           CASE rg.canal WHEN 'telefone' THEN 'Telefone' WHEN 'email' THEN 'Email' WHEN 'reuniao' THEN 'Reunião' WHEN 'visita' THEN 'Visita'
                         WHEN 'whatsapp' THEN 'WhatsApp' ELSE 'Contacto' END,
           rg.resumo || coalesce(' · Próximo passo: ' || rg.proximo_passo, ''), 'contacto'
      FROM rg WHERE rg.em <= now()
  ),
  ea AS (   -- mais recente primeiro, no máximo 200 por pessoa, sem repetidos (o ecrã antigo tirava em|texto repetidos)
    SELECT y.contacto_id,
           jsonb_agg(jsonb_build_object('em', y.em, 'tipo', y.tipo, 'texto', y.texto, 'tom', y.tom) ORDER BY y.ts DESC, y.texto) AS eventos
      FROM (SELECT x.*, row_number() OVER (PARTITION BY x.contacto_id ORDER BY x.ts DESC, x.texto) AS rn
              FROM (SELECT DISTINCT ev0.* FROM ev0 WHERE ev0.texto IS NOT NULL) x) y
     WHERE y.rn <= 200
     GROUP BY y.contacto_id
  ),
  -- (20270169100000) todas as entidades da pessoa, sem repetidos pelo nome normalizado: a da ficha, a do portal (portal.gerir), as
  --   leads e os edifícios ligados visíveis.
  en AS (
    SELECT z.contacto_id, jsonb_agg(z.ent ORDER BY z.ord, z.ent) AS entidades
      FROM (SELECT DISTINCT ON (y.contacto_id, public.bmg_contacto_norm(y.ent)) y.contacto_id, y.ent, y.ord
              FROM (SELECT c.id AS contacto_id, btrim(c.entidade) AS ent, 0 AS ord FROM pes c
                    UNION ALL
                    SELECT c.id, btrim(pu.entidade), 1 FROM pes c JOIN pus pu ON pu.id = c.portal_utilizador_id
                    UNION ALL
                    SELECT lj.contacto_id, btrim(lj.nome_ref), CASE WHEN lj.tipo = 'lead' THEN 2 ELSE 3 END FROM lj) y
             WHERE nullif(y.ent, '') IS NOT NULL
             ORDER BY y.contacto_id, public.bmg_contacto_norm(y.ent), y.ord) z
     GROUP BY z.contacto_id
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id, 'organization_id', c.organization_id, 'nome', c.nome, 'email', c.email, 'telefone', c.telefone, 'entidade', c.entidade, 'cargo', c.cargo,
           'notas', c.notas, 'origem', c.origem, 'demo', c.demo, 'criado_em', c.created_at,
           'papel', coalesce((SELECT lj.papel FROM lj WHERE lj.contacto_id = c.id ORDER BY public.bmg_contacto_papel_ordem(lj.papel) LIMIT 1),
                             public.bmg_contacto_papel(c.cargo, NULL)),
           'ligacoes', coalesce((SELECT jsonb_agg(lj.j ORDER BY (lj.tipo = 'edificio'), lj.nome_ref) FROM lj WHERE lj.contacto_id = c.id),
                                '[]'::jsonb),
           'ultimo_contacto', greatest((dl.ultimo::timestamp AT TIME ZONE 'Europe/Lisbon'), dp.ultimo, rm.ultimo),
           'proxima_acao', dl.proxima_acao,
           'portal', CASE WHEN pu.id IS NOT NULL THEN jsonb_build_object(
                       'utilizador_id', pu.id, 'estado', pu.estado, 'pode_aprovar', pu.pode_aprovar, 'tem_conta', pu.auth_user_id IS NOT NULL,
                       'convidado_em', pu.convidado_em, 'conta_ligada_em', pu.conta_ligada_em, 'ultimo_acesso_em', pu.ultimo_acesso_em,
                       'revogado_em', pu.revogado_em, 'pedidos_pendentes', coalesce(dp.pendentes, 0)) END,
           'registos', coalesce((SELECT jsonb_agg(jsonb_build_object('id', z.id, 'canal', z.canal, 'em', z.em, 'resumo', z.resumo,
                                                                     'proximo_passo', z.proximo_passo, 'proximo_em', z.proximo_em,
                                                                     'por_nome', z.por_nome, 'oportunidade_id', z.oportunidade_id,
                                                                     'edificio_id', z.edificio_id) ORDER BY z.em DESC)
                                   FROM (SELECT * FROM rg WHERE rg.contacto_id = c.id ORDER BY rg.em DESC LIMIT 20) z), '[]'::jsonb),
           'n_registos', coalesce(rm.n, 0),
           'eventos', coalesce(ea.eventos, '[]'::jsonb),
           'entidades', coalesce(en.entidades, '[]'::jsonb),
           'pode_editar', c.organization_id = ANY (v_editar)
         ) ORDER BY c.nome_norm, c.id), '[]'::jsonb)
    INTO v_pessoas
    FROM pes c
    LEFT JOIN dl ON dl.contacto_id = c.id
    LEFT JOIN dp ON dp.contacto_id = c.id
    LEFT JOIN rm ON rm.contacto_id = c.id
    LEFT JOIN ea ON ea.contacto_id = c.id
    LEFT JOIN en ON en.contacto_id = c.id
    LEFT JOIN pus pu ON pu.id = c.portal_utilizador_id;

  RETURN jsonb_build_object(
    'pessoas', v_pessoas,
    'total', jsonb_array_length(v_pessoas),
    'permissoes', jsonb_build_object('leads', v_leads, 'edificios', v_eds, 'portal', v_portal, 'editar', p_org = ANY (v_editar)));
END;
$function$;

-- ==============================================================================
-- Verificação final
-- ==============================================================================
DO $verificar$
BEGIN
  IF NOT has_function_privilege('authenticated', 'public.bmg_ler_pessoas(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_ler_pessoas(uuid)', 'EXECUTE')
     OR NOT (SELECT prosecdef FROM pg_proc WHERE oid = 'public.bmg_ler_pessoas(uuid)'::regprocedure) THEN
    RAISE EXCEPTION 'V1: privilégios/SECURITY DEFINER errados em bmg_ler_pessoas.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = 'public.bmg_ler_pessoas(uuid)'::regprocedure
                    AND prosrc LIKE '%''organization_id'', c.organization_id%' AND prosrc LIKE '%''campo_ganha'', CASE%'
                    AND prosrc LIKE '%''ultimo_contacto'', uc.ultimo%' AND prosrc LIKE '%''manual'', lg.manual%'
                    AND prosrc LIKE '%''eventos'', coalesce(ea.eventos%') THEN
    RAISE EXCEPTION 'V3: bmg_ler_pessoas sem os campos da v3.';
  END IF;
END;
$verificar$;

COMMIT;
