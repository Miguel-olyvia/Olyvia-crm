-- 20270168650000_crm_pessoas_sem_colaboradores_bmg.sql
--
-- CRM -> Pessoas: nas empresas BMG (org_perfil.tipo_negocio em gestao_fm,
-- manutencao, limpeza, concierge, holding) um colaborador - entidade ligada a
-- um utilizador com membership staff (role_is_client false/null) NESTA
-- empresa - deixa de aparecer como lead quando não é cliente
-- (client_since IS NULL) e não tem negócios.
--
-- Mudelar e qualquer empresa sem linha BMG em org_perfil: v_bmg = false e o
-- predicado novo é sempre verdadeiro - resultado igual ao atual.
--
-- Parte da definição VIVA da base do ramo RH (pg_get_functiondef em
-- 21/12/2026, md5 57f5a8d40fce72d6653b73a0b2447d21), que já inclui a etapa
-- pela fase do negócio (20261231400000, aplicada fora das migrações).
-- Só acrescenta: v_bmg (calculado uma vez) e o mesmo filtro em cand_r e
-- cand_n. Assinatura, INVOKER, STABLE, search_path, statement_timeout e
-- permissões iguais.
--
-- neg_resumo_quadro não muda: só mostra cartões de negócios, e o filtro só
-- esconde quem não tem negócios. fn_neg_pesquisa_pessoas não muda: devolve
-- ids que passam depois por cand_r/cand_n.

CREATE OR REPLACE FUNCTION public.neg_resumo_pessoas(p_organization_id uuid, p_papel text DEFAULT NULL::text, p_etapa text DEFAULT NULL::text, p_pesquisa text DEFAULT NULL::text, p_ordem text DEFAULT 'recentes'::text, p_depois_de_chave text DEFAULT NULL::text, p_depois_de_id uuid DEFAULT NULL::uuid, p_limite integer DEFAULT 50, p_atribuido_a uuid DEFAULT NULL::uuid, p_formulario_id uuid DEFAULT NULL::uuid, p_ultimo_resultado text DEFAULT NULL::text, p_voltou boolean DEFAULT NULL::boolean, p_atrasada boolean DEFAULT NULL::boolean)
 RETURNS TABLE(entity_id uuid, nome text, papel text, lead_id uuid, client_id uuid, assigned_to uuid, lead_status text, closure_result text, etapa text, negocios_abertos integer, negocios_ganhos integer, negocios_perdidos integer, fase_mais_avancada text, pronto_a_ganhar boolean, valor_em_jogo numeric, ultimo_contacto_em timestamp with time zone, proxima_visita_em timestamp with time zone, ultima_visita_feita_em timestamp with time zone, ultimo_negocio_em timestamp with time zone, por_ligar_contactos integer, por_ligar_visitas integer, por_ligar_levantamentos integer, chave_ordem text, ha_mais boolean, criado_em timestamp with time zone, qualificacao_tipo text, ultima_atividade_em timestamp with time zone, ultimo_contacto_lead_em timestamp with time zone, voltou_a_contactar boolean, origem text, origem_detalhe text, campanha_id uuid, campanha text, formulario_id uuid, formulario text, ultimo_resultado text, atrasada boolean)
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public', 'pg_temp'
 SET statement_timeout TO '5s'
AS $function$
#variable_conflict use_column
DECLARE
  v_ordem    text := COALESCE(p_ordem, 'recentes');
  v_pesquisa text := NULLIF(btrim(p_pesquisa), '');
  v_padrao   text;
  v_depois   timestamptz;
  v_momento  text;
  v_ents     uuid[];
  v_pesq     uuid[];
  v_filtro   uuid[];
  v_filtrar  boolean;
  v_conjunto boolean;
  v_uid      uuid := auth.uid();
  v_org      text := p_organization_id::text;
  v_kl       text[];
  v_kc       text[];
  -- «hoje» da regra de atraso: o dia civil de Lisboa
  v_hoje     date := (now() AT TIME ZONE 'Europe/Lisbon')::date;
  -- 20270168650000: empresa BMG (org_perfil.tipo_negocio). Calculado uma vez;
  -- sem linha em org_perfil (Mudelar e outras) fica false e nada muda.
  v_bmg      boolean;
BEGIN
  IF p_organization_id IS NULL
     OR v_ordem NOT IN ('recentes', 'nome')
     OR (p_papel IS NOT NULL AND p_papel NOT IN ('lead', 'cliente'))
     OR (p_etapa IS NOT NULL AND p_etapa NOT IN ('nova', 'emContacto', 'visitaMarcada', 'qualificada', 'cliente'))
     OR p_limite IS NULL OR p_limite < 1 OR p_limite > 100
     OR (p_depois_de_chave IS NULL) <> (p_depois_de_id IS NULL)
     OR char_length(v_pesquisa) < 2 OR char_length(v_pesquisa) > 200
     OR (p_ultimo_resultado IS NOT NULL AND p_ultimo_resultado NOT IN
           ('atendeuInteressado', 'atendeuMaisTarde', 'naoAtendeu', 'semInteresse', 'numeroErrado', 'semContacto')) THEN
    RAISE EXCEPTION 'Valor inválido: organização, ordem, papel, etapa, limite (1 a 100), página, pesquisa (2 a 200 caracteres) ou resultado.'
      USING ERRCODE = 'NG009';
  END IF;

  v_bmg := EXISTS (
    SELECT 1 FROM public.org_perfil op
    WHERE op.organization_id = p_organization_id
      AND op.tipo_negocio IN ('gestao_fm', 'manutencao', 'limpeza', 'concierge', 'holding'));

  -- D1: sem linha de configuração visível, lista vazia.
  SELECT c.momento_ganho INTO v_momento
  FROM public.negocio_workflow_config c
  WHERE c.organization_id = p_organization_id;
  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- Âmbito em vigor: leads.view para as entidades lead, clients.view para as
  -- clientes (as mesmas chaves das políticas antigas de leads e de clientes).
  v_kl := CASE WHEN public.has_anew_permission(v_uid, 'leads.view')
               THEN public.crm_scope_keys('leads.view') ELSE ARRAY[]::text[] END;
  v_kc := CASE WHEN public.has_anew_permission(v_uid, 'clients.view')
               THEN public.crm_scope_keys('clients.view') ELSE ARRAY[]::text[] END;
  IF cardinality(v_kl) + cardinality(v_kc) = 0 THEN
    RETURN;
  END IF;

  IF v_pesquisa IS NOT NULL THEN
    v_padrao := '%' || replace(replace(replace(v_pesquisa, '\', '\\'), '%', '\%'), '_', '\_') || '%';
    -- nome, email e telefone: uma vez, pela auxiliar
    v_pesq := ARRAY(SELECT x.entity_id FROM public.fn_neg_pesquisa_pessoas(p_organization_id, v_pesquisa) x);
  END IF;
  IF v_ordem = 'recentes' AND p_depois_de_chave IS NOT NULL THEN
    BEGIN
      v_depois := p_depois_de_chave::timestamptz;
    EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN
      RAISE EXCEPTION 'Valor inválido: chave da página.' USING ERRCODE = 'NG009';
    END;
  END IF;

  -- Filtro de etapa: uma vez, por conjunto, para a organização.
  IF p_etapa IS NOT NULL THEN
    v_ents := ARRAY(
      SELECT e.id
      FROM public.anew_entities e
      LEFT JOIN (
        -- 20261231400000: o PRIMEIRO negócio aberto de cada pessoa (o mais
        -- antigo: created_at, id), numa passagem pelos abertos da organização
        SELECT DISTINCT ON (n.entity_id) n.entity_id AS ent, n.id AS neg
        FROM public.negocios n
        WHERE n.organization_id = p_organization_id AND n.estado = 'aberto' AND n.deleted_at IS NULL
        ORDER BY n.entity_id, n.created_at, n.id
      ) na ON na.ent = e.id
      LEFT JOIN LATERAL (
        -- 20261231400000: a fase desse negócio, pela regra da coluna do Quadro;
        -- só para quem tem negócio aberto e não é cliente (EXISTS por negocio_id)
        SELECT CASE
                 WHEN EXISTS (SELECT 1 FROM public.levantamentos lt
                             WHERE lt.negocio_id = na.neg AND lt.deleted_at IS NULL)
                   OR EXISTS (SELECT 1 FROM public.quotes q
                             WHERE q.negocio_id = na.neg AND q.deleted_at IS NULL)
                   OR EXISTS (SELECT 1 FROM public.proposals pr
                             WHERE pr.negocio_id = na.neg AND pr.deleted_at IS NULL AND pr.is_deleted IS NOT TRUE)
                   OR EXISTS (SELECT 1 FROM public.client_contracts cc
                             WHERE cc.negocio_id = na.neg AND cc.deleted_at IS NULL) THEN 'qualificada'
                 WHEN EXISTS (SELECT 1 FROM public.schedule_items s
                             WHERE s.negocio_id = na.neg
                               AND s.organization_id = p_organization_id
                               AND s.status <> 'cancelled'::public.schedule_item_status
                               AND s.time_off_type IS NULL AND s.vacation_id IS NULL) THEN 'visitaMarcada'
                 WHEN EXISTS (SELECT 1 FROM public.entity_interactions i
                             WHERE i.negocio_id = na.neg
                               AND i.organization_id = p_organization_id
                               AND i.interaction_type = 'call') THEN 'emContacto'
                 ELSE 'nova'
               END AS etapa_neg
        WHERE na.neg IS NOT NULL AND e.client_since IS NULL
      ) nf ON true
      LEFT JOIN (
        SELECT DISTINCT s.entity_id AS ent
        FROM public.schedule_items s
        WHERE s.organization_id = p_organization_id AND s.entity_id IS NOT NULL
          AND s.status <> 'cancelled'::public.schedule_item_status
          AND s.time_off_type IS NULL AND s.vacation_id IS NULL
      ) vi ON vi.ent = e.id
      LEFT JOIN (
        SELECT DISTINCT i.entity_id AS ent
        FROM public.entity_interactions i
        WHERE i.organization_id = p_organization_id AND i.interaction_type = 'call'
      ) co ON co.ent = e.id
      WHERE e.organization_id = p_organization_id AND e.deleted_at IS NULL
        AND CASE
              WHEN e.client_since IS NOT NULL THEN 'cliente'
              WHEN na.ent IS NOT NULL THEN COALESCE(nf.etapa_neg, 'qualificada')
              WHEN vi.ent IS NOT NULL THEN 'visitaMarcada'
              WHEN co.ent IS NOT NULL THEN 'emContacto'
              ELSE 'nova'
            END = p_etapa);
  END IF;

  -- Filtros (responsável, formulário, último resultado, voltou, atrasada):
  -- um conjunto, calculado uma vez para a organização, com as MESMAS
  -- expressões das colunas devolvidas abaixo.
  v_filtrar := p_atribuido_a IS NOT NULL OR p_formulario_id IS NOT NULL OR p_ultimo_resultado IS NOT NULL
               OR p_voltou IS NOT NULL OR p_atrasada IS NOT NULL;
  IF v_filtrar THEN
    v_filtro := ARRAY(
      SELECT e.id
      FROM public.anew_entities e
      LEFT JOIN (
        -- chamadas: uma passagem agrupada pelas da organização
        SELECT i.entity_id AS ent, max(i.interaction_at) AS ultimo,
               (array_agg(i.result ORDER BY i.interaction_at DESC, i.id DESC))[1] AS resultado
        FROM public.entity_interactions i
        WHERE (p_ultimo_resultado IS NOT NULL OR p_voltou IS NOT NULL)
          AND i.organization_id = p_organization_id AND i.interaction_type = 'call'
        GROUP BY i.entity_id
      ) ct ON ct.ent = e.id
      LEFT JOIN (
        -- formulário da campanha da entidade
        SELECT ca.id AS camp, ca.form_id AS fid
        FROM public.campaigns ca
        WHERE p_formulario_id IS NOT NULL AND ca.form_id IS NOT NULL
      ) fc ON fc.camp = e.campaign_id
      LEFT JOIN (
        -- sem campanha: o formulário da primeira submissão da pessoa
        SELECT DISTINCT ON (fs.entity_id) fs.entity_id AS ent, fs.form_id AS fid
        FROM public.form_submissions fs
        WHERE p_formulario_id IS NOT NULL
          AND fs.organization_id = p_organization_id AND fs.form_id IS NOT NULL
          AND fs.deleted_at IS NULL
        ORDER BY fs.entity_id, fs.created_at, fs.id
      ) f1 ON f1.ent = e.id
      LEFT JOIN (
        -- a visita por fazer mais antiga ainda por ligar a um negócio, por
        -- pessoa, depois do último negócio (as mesmas de vs, abaixo)
        SELECT si.entity_id AS ent, min(si.start_datetime) AS por_fazer_desde
        FROM public.schedule_items si
        LEFT JOIN (
          SELECT n.entity_id AS ent, max(n.created_at) AS ultimo_em
          FROM public.negocios n
          WHERE p_atrasada IS NOT NULL AND n.organization_id = p_organization_id AND n.deleted_at IS NULL
          GROUP BY n.entity_id
        ) un ON un.ent = si.entity_id
        WHERE p_atrasada IS NOT NULL
          AND si.organization_id = p_organization_id AND si.entity_id IS NOT NULL
          AND si.time_off_type IS NULL AND si.vacation_id IS NULL
          AND si.negocio_id IS NULL
          AND si.status NOT IN ('cancelled'::public.schedule_item_status, 'completed'::public.schedule_item_status)
          AND si.start_datetime > COALESCE(un.ultimo_em, '-infinity'::timestamptz)
        GROUP BY si.entity_id
      ) vf ON vf.ent = e.id
      WHERE e.organization_id = p_organization_id AND e.deleted_at IS NULL
        AND (p_atribuido_a IS NULL OR e.assigned_to = p_atribuido_a)
        AND (p_formulario_id IS NULL OR COALESCE(fc.fid, f1.fid) = p_formulario_id)
        AND (p_ultimo_resultado IS NULL
             OR (CASE WHEN ct.ultimo IS NULL THEN 'semContacto' ELSE ct.resultado END) = p_ultimo_resultado)
        AND (p_voltou IS NULL
             OR (e.last_activity_at IS NOT NULL
                 AND (ct.ultimo IS NULL OR e.last_activity_at > ct.ultimo)) = p_voltou)
        AND (CASE WHEN p_atrasada IS NULL THEN true
                  ELSE COALESCE(CASE WHEN e.client_since IS NULL AND e.closure_result IS NULL THEN
                                  (LEAST(public.fn_neg_proximo_contacto(p_organization_id, e.id), vf.por_fazer_desde)
                                   AT TIME ZONE 'Europe/Lisbon')::date < v_hoje END, false) = p_atrasada
             END));
    v_ents := CASE WHEN p_etapa IS NULL THEN v_filtro
                   ELSE ARRAY(SELECT unnest(v_ents) INTERSECT SELECT unnest(v_filtro)) END;
  END IF;
  v_conjunto := p_etapa IS NOT NULL OR v_filtrar;

  RETURN QUERY
  WITH cand_r AS (
    -- recentes: pelo índice (organization_id, GREATEST(created_at,
    -- last_activity_at) DESC, id DESC), com LIMIT antes dos agregados
    SELECT e.id AS ent, GREATEST(e.created_at, e.last_activity_at) AS k, NULL::text AS nm
    FROM public.anew_entities e
    WHERE v_ordem = 'recentes'
      AND e.organization_id = p_organization_id AND e.deleted_at IS NULL
      AND (p_papel IS NULL OR (p_papel = 'cliente') = (e.client_since IS NOT NULL))
      AND CASE WHEN e.client_since IS NULL THEN
                 (v_org || ':*' = ANY (v_kl)
                  OR v_org || ':' || e.assigned_to::text = ANY (v_kl)
                  OR v_org || ':' || e.created_by::text = ANY (v_kl))
               ELSE
                 (v_org || ':*' = ANY (v_kc)
                  OR v_org || ':' || e.assigned_to::text = ANY (v_kc)
                  OR v_org || ':' || e.created_by::text = ANY (v_kc))
          END
      AND (NOT v_conjunto OR e.id = ANY (v_ents))
      AND (v_padrao IS NULL OR e.id = ANY (v_pesq))
      AND (NOT v_bmg
           -- 20270168650000: na BMG, um colaborador (utilizador staff desta
           -- empresa) sem ser cliente e sem negócios não é lead do CRM
           OR e.client_since IS NOT NULL
           OR NOT EXISTS (SELECT 1
                          FROM public.anew_users u
                          JOIN public.anew_memberships m
                            ON m.user_id = u.id
                           AND m.organization_id = p_organization_id
                           AND COALESCE(m.role_is_client, false) = false
                          WHERE u.entity_id = e.id)
           OR EXISTS (SELECT 1 FROM public.negocios n
                      WHERE n.organization_id = p_organization_id AND n.entity_id = e.id
                        AND n.deleted_at IS NULL))
      AND (p_depois_de_id IS NULL
           OR (GREATEST(e.created_at, e.last_activity_at), e.id) < (v_depois, p_depois_de_id))
    ORDER BY GREATEST(e.created_at, e.last_activity_at) DESC, e.id DESC
    LIMIT p_limite + 1
  ), cand_n AS (
    -- nome: pelo índice (organization_id, COALESCE(lower(display_name), ''), id)
    SELECT e.id AS ent, NULL::timestamptz AS k, COALESCE(lower(e.display_name), '') AS nm
    FROM public.anew_entities e
    WHERE v_ordem = 'nome'
      AND e.organization_id = p_organization_id AND e.deleted_at IS NULL
      AND (p_papel IS NULL OR (p_papel = 'cliente') = (e.client_since IS NOT NULL))
      AND CASE WHEN e.client_since IS NULL THEN
                 (v_org || ':*' = ANY (v_kl)
                  OR v_org || ':' || e.assigned_to::text = ANY (v_kl)
                  OR v_org || ':' || e.created_by::text = ANY (v_kl))
               ELSE
                 (v_org || ':*' = ANY (v_kc)
                  OR v_org || ':' || e.assigned_to::text = ANY (v_kc)
                  OR v_org || ':' || e.created_by::text = ANY (v_kc))
          END
      AND (NOT v_conjunto OR e.id = ANY (v_ents))
      AND (v_padrao IS NULL OR e.id = ANY (v_pesq))
      AND (NOT v_bmg
           -- 20270168650000: na BMG, um colaborador (utilizador staff desta
           -- empresa) sem ser cliente e sem negócios não é lead do CRM
           OR e.client_since IS NOT NULL
           OR NOT EXISTS (SELECT 1
                          FROM public.anew_users u
                          JOIN public.anew_memberships m
                            ON m.user_id = u.id
                           AND m.organization_id = p_organization_id
                           AND COALESCE(m.role_is_client, false) = false
                          WHERE u.entity_id = e.id)
           OR EXISTS (SELECT 1 FROM public.negocios n
                      WHERE n.organization_id = p_organization_id AND n.entity_id = e.id
                        AND n.deleted_at IS NULL))
      AND (p_depois_de_id IS NULL
           OR (COALESCE(lower(e.display_name), ''), e.id) > (p_depois_de_chave, p_depois_de_id))
    ORDER BY COALESCE(lower(e.display_name), ''), e.id
    LIMIT p_limite + 1
  ), pagina AS (
    SELECT cd.ent, cd.k, cd.nm,
           row_number() OVER (ORDER BY
             CASE WHEN v_ordem = 'recentes' THEN cd.k END DESC,
             CASE WHEN v_ordem = 'recentes' THEN cd.ent END DESC,
             CASE WHEN v_ordem = 'nome' THEN cd.nm END ASC,
             CASE WHEN v_ordem = 'nome' THEN cd.ent END ASC) AS rn,
           count(*) OVER () AS lidas
    FROM (SELECT * FROM cand_r UNION ALL SELECT * FROM cand_n) cd
  )
  SELECT
    pg.ent::uuid,
    e2.display_name::text,
    (CASE WHEN e2.client_since IS NOT NULL THEN 'cliente' ELSE 'lead' END)::text,
    NULL::uuid,
    NULL::uuid,
    e2.assigned_to::uuid,
    NULL::text,
    -- a abordagem encerrada da entidade (semInteresse | obraInviavel), que a
    -- Lista mostra como estado à parte da etapa
    e2.closure_result::text,
    (CASE
       WHEN e2.client_since IS NOT NULL THEN 'cliente'
       WHEN COALESCE(ng.abertos, 0) > 0 THEN COALESCE(nf.etapa_neg, 'qualificada')
       WHEN COALESCE(vs.visitas, 0) > 0 THEN 'visitaMarcada'
       WHEN ct.ultimo IS NOT NULL THEN 'emContacto'
       ELSE 'nova'
     END)::text,
    COALESCE(ng.abertos, 0)::integer,
    COALESCE(ng.ganhos, 0)::integer,
    COALESCE(ng.perdidos, 0)::integer,
    fs.fase::text,
    COALESCE(vl.pronto, false)::boolean,
    vl.valor::numeric,
    ct.ultimo::timestamptz,
    vs.proxima::timestamptz,
    vs.ultima_feita::timestamptz,
    ng.ultimo_em::timestamptz,
    COALESCE(ct.por_ligar, 0)::integer,
    COALESCE(vs.por_ligar, 0)::integer,
    COALESCE(lv.por_ligar, 0)::integer,
    (CASE WHEN v_ordem = 'nome' THEN COALESCE(pg.nm, '')
          ELSE to_char(pg.k AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') END)::text,
    (pg.lidas > p_limite)::boolean,
    e2.created_at::timestamptz,
    NULL::text,
    e2.last_activity_at::timestamptz,
    NULL::timestamptz,
    (e2.last_activity_at IS NOT NULL
     AND (ct.ultimo IS NULL OR e2.last_activity_at > ct.ultimo))::boolean,
    og.onome::text,
    NULL::text,
    e2.campaign_id::uuid,
    cp.cnome::text,
    COALESCE(cp.fid, f1.fid)::uuid,
    (CASE WHEN cp.fid IS NOT NULL THEN cp.fnome ELSE f1.fnome END)::text,
    -- resultado da chamada mais recente (entity_interactions 'call'); nulo
    -- sem chamada (a UI diz «Sem contacto») ou com uma chamada sem resultado
    ct.resultado::text,
    -- atrasada: lead não encerrada cujo próximo contacto (a chamada agendada,
    -- fn_neg_proximo_contacto, ou a visita por fazer mais antiga ainda por
    -- ligar) é anterior a hoje em Lisboa. Cliente ou encerrada: nunca.
    COALESCE(CASE WHEN e2.client_since IS NULL AND e2.closure_result IS NULL THEN
               (LEAST(public.fn_neg_proximo_contacto(p_organization_id, pg.ent), vs.por_fazer_desde)
                AT TIME ZONE 'Europe/Lisbon')::date < v_hoje END, false)::boolean
  FROM pagina pg
  JOIN public.anew_entities e2 ON e2.id = pg.ent
  LEFT JOIN LATERAL (
    SELECT count(*) FILTER (WHERE n.estado = 'aberto')  AS abertos,
           count(*) FILTER (WHERE n.estado = 'ganho')   AS ganhos,
           count(*) FILTER (WHERE n.estado = 'perdido') AS perdidos,
           max(n.created_at) AS ultimo_em
    FROM public.negocios n
    WHERE n.organization_id = p_organization_id AND n.entity_id = pg.ent AND n.deleted_at IS NULL
  ) ng ON true
  LEFT JOIN LATERAL (
    -- 20261231400000: a etapa de quem tem negócio aberto é a fase do PRIMEIRO
    -- negócio aberto (o mais antigo: created_at, id), pela regra da coluna do
    -- Quadro. Uma leitura por (entity_id, organization_id) e EXISTS por
    -- negocio_id; nada para clientes nem para quem não tem negócio aberto.
    SELECT CASE
             WHEN EXISTS (SELECT 1 FROM public.levantamentos lt
                         WHERE lt.negocio_id = n1.neg AND lt.deleted_at IS NULL)
               OR EXISTS (SELECT 1 FROM public.quotes q
                         WHERE q.negocio_id = n1.neg AND q.deleted_at IS NULL)
               OR EXISTS (SELECT 1 FROM public.proposals pr
                         WHERE pr.negocio_id = n1.neg AND pr.deleted_at IS NULL AND pr.is_deleted IS NOT TRUE)
               OR EXISTS (SELECT 1 FROM public.client_contracts cc
                         WHERE cc.negocio_id = n1.neg AND cc.deleted_at IS NULL) THEN 'qualificada'
             WHEN EXISTS (SELECT 1 FROM public.schedule_items s
                         WHERE s.negocio_id = n1.neg
                           AND s.organization_id = p_organization_id
                           AND s.status <> 'cancelled'::public.schedule_item_status
                           AND s.time_off_type IS NULL AND s.vacation_id IS NULL) THEN 'visitaMarcada'
             WHEN EXISTS (SELECT 1 FROM public.entity_interactions i
                         WHERE i.negocio_id = n1.neg
                           AND i.organization_id = p_organization_id
                           AND i.interaction_type = 'call') THEN 'emContacto'
             ELSE 'nova'
           END AS etapa_neg
    FROM (SELECT n.id AS neg
          FROM public.negocios n
          WHERE n.organization_id = p_organization_id AND n.entity_id = pg.ent
            AND n.estado = 'aberto' AND n.deleted_at IS NULL
          ORDER BY n.created_at, n.id
          LIMIT 1) n1
    WHERE e2.client_since IS NULL
  ) nf ON true
  LEFT JOIN LATERAL (
    SELECT CASE
      WHEN EXISTS (SELECT 1 FROM public.client_contracts cc JOIN public.negocios n ON n.id = cc.negocio_id
                   WHERE n.organization_id = p_organization_id AND n.entity_id = pg.ent
                     AND n.estado = 'aberto' AND n.deleted_at IS NULL AND cc.deleted_at IS NULL) THEN 'contrato'
      WHEN EXISTS (SELECT 1 FROM public.proposals pr JOIN public.negocios n ON n.id = pr.negocio_id
                   WHERE n.organization_id = p_organization_id AND n.entity_id = pg.ent
                     AND n.estado = 'aberto' AND n.deleted_at IS NULL
                     AND pr.deleted_at IS NULL AND pr.is_deleted IS NOT TRUE) THEN 'proposta'
      WHEN EXISTS (SELECT 1 FROM public.quotes q JOIN public.negocios n ON n.id = q.negocio_id
                   WHERE n.organization_id = p_organization_id AND n.entity_id = pg.ent
                     AND n.estado = 'aberto' AND n.deleted_at IS NULL AND q.deleted_at IS NULL) THEN 'orcamento'
    END AS fase
  ) fs ON true
  LEFT JOIN LATERAL (
    SELECT sum(public.fn_neg_valor_negocio(n.id)) AS valor,
           bool_or(CASE
             WHEN v_momento = 'proposta_aceite' THEN EXISTS (
               SELECT 1 FROM public.proposals pr
               WHERE pr.negocio_id = n.id AND pr.status = 'accepted'
                 AND pr.deleted_at IS NULL AND pr.is_deleted IS NOT TRUE)
             WHEN v_momento = 'contrato_assinado' THEN EXISTS (
               SELECT 1 FROM public.client_contracts cc
               WHERE cc.negocio_id = n.id AND cc.status IN ('signed', 'assinado') AND cc.deleted_at IS NULL)
             ELSE false
           END) AS pronto
    FROM public.negocios n
    WHERE n.organization_id = p_organization_id AND n.entity_id = pg.ent
      AND n.estado = 'aberto' AND n.deleted_at IS NULL
  ) vl ON true
  LEFT JOIN LATERAL (
    SELECT max(i.interaction_at) AS ultimo,
           count(*) FILTER (WHERE i.negocio_id IS NULL
                              AND i.interaction_at > COALESCE(ng.ultimo_em, '-infinity'::timestamptz)) AS por_ligar,
           (array_agg(i.result ORDER BY i.interaction_at DESC, i.id DESC))[1] AS resultado
    FROM public.entity_interactions i
    WHERE i.entity_id = pg.ent AND i.organization_id = p_organization_id AND i.interaction_type = 'call'
  ) ct ON true
  LEFT JOIN LATERAL (
    -- visitas da entidade (índice entity_id, organization_id)
    SELECT min(si.start_datetime) FILTER (
             WHERE si.start_datetime >= now()
               AND si.status NOT IN ('cancelled'::public.schedule_item_status, 'completed'::public.schedule_item_status)) AS proxima,
           max(si.start_datetime) FILTER (WHERE si.status = 'completed'::public.schedule_item_status) AS ultima_feita,
           count(*) FILTER (WHERE si.status <> 'cancelled'::public.schedule_item_status) AS visitas,
           count(*) FILTER (WHERE si.negocio_id IS NULL
                              AND si.status <> 'cancelled'::public.schedule_item_status
                              AND si.start_datetime > COALESCE(ng.ultimo_em, '-infinity'::timestamptz)) AS por_ligar,
           min(si.start_datetime) FILTER (
             WHERE si.negocio_id IS NULL
               AND si.status NOT IN ('cancelled'::public.schedule_item_status, 'completed'::public.schedule_item_status)
               AND si.start_datetime > COALESCE(ng.ultimo_em, '-infinity'::timestamptz)) AS por_fazer_desde
    FROM public.schedule_items si
    WHERE si.entity_id = pg.ent
      AND si.organization_id = p_organization_id
      AND si.time_off_type IS NULL AND si.vacation_id IS NULL
  ) vs ON true
  LEFT JOIN LATERAL (
    SELECT count(*) AS por_ligar
    FROM public.levantamentos lt
    WHERE lt.organization_id = p_organization_id AND lt.entity_id = pg.ent
      AND lt.negocio_id IS NULL AND lt.deleted_at IS NULL
      AND lt.created_at > COALESCE(ng.ultimo_em, '-infinity'::timestamptz)
  ) lv ON true
  LEFT JOIN LATERAL (
    -- campanha da entidade e o seu formulário
    SELECT ca.name AS cnome, f.id AS fid, f.name AS fnome
    FROM public.campaigns ca
    LEFT JOIN public.forms f ON f.id = ca.form_id
    WHERE ca.id = e2.campaign_id
  ) cp ON true
  LEFT JOIN LATERAL (
    -- sem formulário de campanha: o da primeira submissão da pessoa
    SELECT f.id AS fid, f.name AS fnome
    FROM public.form_submissions fsb
    JOIN public.forms f ON f.id = fsb.form_id
    WHERE fsb.entity_id = pg.ent AND fsb.organization_id = p_organization_id
      AND fsb.deleted_at IS NULL
    ORDER BY fsb.created_at, fsb.id
    LIMIT 1
  ) f1 ON true
  LEFT JOIN LATERAL (
    SELECT ls.name AS onome
    FROM public.lead_sources ls
    WHERE ls.id = e2.origin_id
  ) og ON true
  WHERE pg.rn <= p_limite
  ORDER BY pg.rn;
END;
$function$;

REVOKE ALL ON FUNCTION public.neg_resumo_pessoas(p_organization_id uuid, p_papel text, p_etapa text, p_pesquisa text, p_ordem text, p_depois_de_chave text, p_depois_de_id uuid, p_limite integer, p_atribuido_a uuid, p_formulario_id uuid, p_ultimo_resultado text, p_voltou boolean, p_atrasada boolean) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.neg_resumo_pessoas(p_organization_id uuid, p_papel text, p_etapa text, p_pesquisa text, p_ordem text, p_depois_de_chave text, p_depois_de_id uuid, p_limite integer, p_atribuido_a uuid, p_formulario_id uuid, p_ultimo_resultado text, p_voltou boolean, p_atrasada boolean) TO authenticated;
