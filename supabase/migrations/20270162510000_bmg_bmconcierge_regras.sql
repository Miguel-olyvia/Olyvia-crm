-- ==============================================================================
-- 20270162510000 — BMG-Services: o serviço concierge (S4) passa a ser prestado pela BMConcierge
-- ==============================================================================
-- Decisão do utilizador (16/12/2026): a BMConcierge é uma empresa filha da BMGest (20270162500000). Tal como limpeza → BMClean
-- e manutencao → BM24, o concierge passa a ser da BMConcierge em todas as regras onde estava fixo na BMGest.
-- Depende de 20270162500000 (BMConcierge e org_perfil.tipo_negocio 'concierge') e de 20270162000000 (Fase 3).
--
-- O que muda (cada função parte da versão viva, tirada com pg_get_functiondef a 16/12; a guarda G3 aborta se a versão viva
-- já não for essa; o md5 compara-se sem CR, porque as funções da Fase 1 foram aplicadas com fins de linha CRLF):
--  1. bmg_edificio_orgs.papel aceita 'concierge' (CHECK alargado). Não há UPDATE de dados aqui.
--  2. bmg_servico_da_empresa: S4 → org_perfil.tipo_negocio 'concierge' (era 'gestao_fm'). Efeito: bmg_contrato_criar (e por
--     ela bmg_guardar_contrato e a conversão da lead ganha) só aceita S4 com a BMConcierge como empresa que presta.
--  3. bmg_contrato_criar: só a mensagem BMG007 («S1 BMGest, S2 BM24, S3 BMClean, S4 BMConcierge»).
--  4. bmg_ligar_empresa: aceita o papel 'concierge' (a empresa tem de ter tipo_negocio 'concierge', como já se exigia para
--     limpeza/manutenção).
--  5. bmg_ler_carteira e bmg_ler_edificio: «servicos» passa a incluir o papel 'concierge' das ligações ativas (mantém-se
--     também o indicador bmg_edificios.concierge, para edifícios com portaria ainda sem a BMConcierge ligada).
--  6. anew_permissions: a descrição de bmg.concierge.ver deixa de dizer «linha de serviço da BMGest».
-- Não muda: RLS (todas as políticas bmg_* já são por permissão na organização da linha e por edifícios da dona, por isso a
-- BMConcierge fica igual à BMClean: só leitura entre empresas, contratos só de leitura porque bmg_guardar_contrato e
-- bmg_ler_contratos exigem a dona 'gestao_fm', sem armazém central porque bmg_armazens_ocorrencia só lista armazéns da
-- própria empresa); bmg_guardar_contrato; bmg_ler_contratos; bmg_criar_ocorrencia; o indicador bmg_edificios.concierge.
-- Reversão: supabase/rascunhos/REVERTER-bmconcierge.sql.
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
DECLARE
  v_r record; v_md5 text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.org_perfil op JOIN public.org_modulos om ON om.organization_id = op.organization_id
                  AND om.modulo = 'bmg_edificios' AND om.ativo WHERE op.tipo_negocio = 'concierge') THEN
    RAISE EXCEPTION 'G1: falta 20270162500000 (BMConcierge).';
  END IF;
  IF (SELECT count(*) FROM public.org_perfil WHERE tipo_negocio = 'concierge') <> 1 THEN
    RAISE EXCEPTION 'G1: há mais do que uma empresa de concierge.';
  END IF;
  IF to_regclass('public.bmg_contratos') IS NULL THEN RAISE EXCEPTION 'G1: falta a Fase 3 (20270162000000).'; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.bmg_edificio_orgs'::regclass AND conname = 'bmg_edificio_orgs_papel_check') THEN
    RAISE EXCEPTION 'G2: o CHECK bmg_edificio_orgs_papel_check não existe com esse nome.';
  END IF;
  -- G3: as versões vivas são as que serviram de base (16/12/2026)
  FOR v_r IN SELECT * FROM (VALUES
      ('public.bmg_servico_da_empresa(text,uuid)',      '3291a6f565d82a6cf52b1d6a45948fb8'),
      ('public.bmg_contrato_criar(jsonb,text,uuid)',    '85e83a743df85e98773ed9b9f5773246'),
      ('public.bmg_ligar_empresa(uuid,uuid,text)',      'e3cf1fcfed445ff80f9c749efdf17d90'),
      ('public.bmg_ler_carteira(uuid,integer,integer)', '1f2e1dfd92e149b4ac7aeb9f307fd651'),
      ('public.bmg_ler_edificio(uuid)',                 'd98eb95681df6f081310bb89a22ecf5c')) AS x(sig, md5) LOOP
    IF to_regprocedure(v_r.sig) IS NULL THEN RAISE EXCEPTION 'G3: falta %.', v_r.sig; END IF;
    v_md5 := md5(replace(pg_get_functiondef(to_regprocedure(v_r.sig)), chr(13), ''));   -- sem CR: o fim de linha depende do ficheiro aplicado
    IF v_md5 <> v_r.md5 THEN
      RAISE EXCEPTION 'G3: % mudou desde 16/12 (md5 %). Refazer a partir da versão viva.', v_r.sig, v_md5;
    END IF;
  END LOOP;
END;
$guardas$;

-- ---- 1. papel 'concierge' nas ligações edifício ↔ empresa
ALTER TABLE public.bmg_edificio_orgs DROP CONSTRAINT bmg_edificio_orgs_papel_check;
ALTER TABLE public.bmg_edificio_orgs ADD CONSTRAINT bmg_edificio_orgs_papel_check
  CHECK (papel IN ('gestor', 'manutencao', 'limpeza', 'concierge'));
COMMENT ON TABLE public.bmg_edificio_orgs IS
  'BMG Fase 1: empresas que operam no edifício (gestor = a dona; manutencao = BM24; limpeza = BMClean; concierge = BMConcierge). ate preenchido = ligação inativa. Peça central da visibilidade.';

-- ---- 2 a 5. funções
CREATE OR REPLACE FUNCTION public.bmg_servico_da_empresa(p_codigo text, p_org uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.org_perfil op
                  WHERE op.organization_id = p_org
                    AND op.tipo_negocio = CASE p_codigo WHEN 'S1' THEN 'gestao_fm' WHEN 'S4' THEN 'concierge'
                                                        WHEN 'S2' THEN 'manutencao' WHEN 'S3' THEN 'limpeza' END)
$function$;

CREATE OR REPLACE FUNCTION public.bmg_contrato_criar(p_dados jsonb, p_origem text DEFAULT 'manual'::text, p_oportunidade uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  v_ed public.bmg_edificios%ROWTYPE;
  v_org uuid := nullif(p ->> 'organization_id', '')::uuid;
  v_cod text := nullif(p ->> 'servico_codigo', '');
  v_serv uuid := nullif(p ->> 'service_id', '')::uuid;
  v_nome text := nullif(btrim(p ->> 'servico_nome'), '');
  v_inicio date := coalesce(nullif(p ->> 'inicio', '')::date, public.bmg_hoje());
  v_dur smallint := coalesce(nullif(p ->> 'duracao_meses', '')::smallint, 12);
  v_ren date := nullif(p ->> 'renovacao', '')::date;
  v_estado text := coalesce(nullif(p ->> 'estado', ''), 'proposta');
  v_ano integer := extract(year FROM public.bmg_hoje())::integer;
  v_id uuid;
BEGIN
  SELECT * INTO v_ed FROM public.bmg_edificios WHERE id = nullif(p ->> 'edificio_id', '')::uuid AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002'; END IF;
  IF v_org IS NULL THEN RAISE EXCEPTION 'BMG005: organization_id (empresa que presta o serviço) é obrigatório.' USING ERRCODE = '22023'; END IF;
  IF v_cod IS NULL OR v_cod NOT IN ('S1', 'S2', 'S3', 'S4') THEN
    RAISE EXCEPTION 'BMG005: servico_codigo inválido (S1, S2, S3 ou S4).' USING ERRCODE = '22023';
  END IF;
  IF NOT public.bmg_servico_da_empresa(v_cod, v_org) THEN
    RAISE EXCEPTION 'BMG007: O serviço não corresponde à empresa (S1 BMGest, S2 BM24, S3 BMClean, S4 BMConcierge).' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.bmg_edificio_orgs l
                  WHERE l.edificio_id = v_ed.id AND l.organization_id = v_org AND (l.ate IS NULL OR l.ate >= public.bmg_hoje())) THEN
    RAISE EXCEPTION 'BMG006: A empresa não está ligada a este edifício.' USING ERRCODE = '23514';
  END IF;
  IF v_estado NOT IN ('proposta', 'ativo') THEN
    RAISE EXCEPTION 'BMG005: um contrato novo nasce como proposta ou ativo.' USING ERRCODE = '22023';
  END IF;
  IF v_serv IS NOT NULL THEN
    SELECT coalesce(v_nome, s.name) INTO v_nome FROM public.services s
     WHERE s.id = v_serv AND s.organization_id = v_org AND s.deleted_at IS NULL AND s.is_deleted IS NOT TRUE;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Serviço do catálogo não encontrado nesta empresa.' USING ERRCODE = 'P0002'; END IF;
  END IF;
  v_nome := coalesce(v_nome, CASE v_cod WHEN 'S1' THEN 'Facility Management' WHEN 'S2' THEN 'Manutenção'
                                        WHEN 'S3' THEN 'Limpeza' ELSE 'Concierge' END);
  v_ren := coalesce(v_ren, (v_inicio + make_interval(months => v_dur))::date);
  IF v_estado = 'ativo' AND v_ren <= public.bmg_hoje() THEN
    RAISE EXCEPTION 'BMG005: a data de renovação de um contrato ativo tem de ser futura.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.bmg_contratos (organization_id, edificio_id, numero, servico_codigo, servico_nome, service_id,
                                    valor_mensal_inicial, periodicidade, inicio, duracao_meses, renovacao, renovacao_automatica,
                                    aviso_denuncia_dias, sla_urgente_h, sla_normal_h, consumiveis_modo, atualizacao_indice,
                                    atualizacao_pct_prevista, estado, ativado_em, origem, oportunidade_id, notas, demo,
                                    created_by, updated_by)
  VALUES (v_org, v_ed.id,
          'CT-' || v_ano || '-' || lpad(public.bmg_proximo_numero(v_org, 'CT', v_ano)::text, 4, '0'),
          v_cod, v_nome, v_serv,
          coalesce(nullif(p ->> 'valor_mensal_inicial', '')::numeric, 0),
          coalesce(nullif(p ->> 'periodicidade', ''), 'mensal'),
          v_inicio, v_dur, v_ren,
          coalesce((p ->> 'renovacao_automatica')::boolean, true),
          coalesce(nullif(p ->> 'aviso_denuncia_dias', '')::smallint, 60),
          nullif(p ->> 'sla_urgente_h', '')::smallint, nullif(p ->> 'sla_normal_h', '')::smallint,
          coalesce(nullif(p ->> 'consumiveis_modo', ''), 'incluido'),
          coalesce(nullif(p ->> 'atualizacao_indice', ''), 'ipc_ine'),
          nullif(p ->> 'atualizacao_pct_prevista', '')::numeric,
          v_estado, CASE WHEN v_estado = 'ativo' THEN public.bmg_hoje() END,
          coalesce(p_origem, 'manual'), p_oportunidade, nullif(p ->> 'notas', ''), v_ed.demo, auth.uid(), auth.uid())
  RETURNING id INTO v_id;

  PERFORM public.bmg_contrato_evento(v_id, 'criado',
    CASE WHEN p_origem = 'lead_ganha' THEN 'Contrato criado pela lead ganha' ELSE 'Contrato criado' END,
    jsonb_build_object('estado', v_estado, 'origem', coalesce(p_origem, 'manual')));
  IF v_estado = 'ativo' THEN PERFORM public.bmg_contrato_evento(v_id, 'ativado', 'Contrato ativo'); END IF;
  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.bmg_ligar_empresa(p_edificio uuid, p_org uuid, p_papel text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_e public.bmg_edificios%ROWTYPE;
BEGIN
  SELECT * INTO v_e FROM public.bmg_edificios WHERE id = p_edificio AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir('bmg.edificios.editar', v_e.organization_id, 'ligar empresas ao edifício');
  IF p_papel IS NULL OR p_papel NOT IN ('manutencao', 'limpeza', 'concierge') THEN
    RAISE EXCEPTION 'BMG005: papel inválido (manutencao, limpeza ou concierge).' USING ERRCODE = '22023';
  END IF;
  IF p_org IS NULL OR p_org = v_e.organization_id THEN
    RAISE EXCEPTION 'BMG007: O papel não corresponde ao tipo da empresa.' USING ERRCODE = '23514';
  END IF;
  IF NOT public.org_modulo_ativo(p_org, 'bmg_edificios') THEN
    RAISE EXCEPTION 'BMG003: O módulo Edifícios não está ativo nesta empresa.' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.org_perfil op WHERE op.organization_id = p_org AND op.tipo_negocio = p_papel) THEN
    RAISE EXCEPTION 'BMG007: O papel não corresponde ao tipo da empresa.' USING ERRCODE = '23514';
  END IF;
  INSERT INTO public.bmg_edificio_orgs AS l (edificio_id, edificio_org_id, organization_id, papel, created_by, demo)
  VALUES (v_e.id, v_e.organization_id, p_org, p_papel, auth.uid(), v_e.demo)
  ON CONFLICT (edificio_id, organization_id) DO UPDATE
     SET papel = EXCLUDED.papel, ate = NULL,
         desde = CASE WHEN l.ate IS NULL THEN l.desde ELSE current_date END;
END;
$function$;

CREATE OR REPLACE FUNCTION public.bmg_ler_carteira(p_org uuid, p_limite integer DEFAULT 200, p_offset integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_lim integer := least(greatest(coalesce(p_limite, 200), 1), 200);
  v_off integer := greatest(coalesce(p_offset, 0), 0);
  v_amb uuid[];
  v_ver_oc uuid[];
  v_grupo uuid[];
  v_total integer;
  v_itens jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.bmg_pode('bmg.edificios.ver', p_org) THEN
    RETURN jsonb_build_object('total', 0, 'limite', v_lim, 'offset', v_off, 'itens', '[]'::jsonb);
  END IF;
  v_amb := ARRAY(SELECT a FROM public.bmg_orgs_ambito(p_org) a
                  WHERE a IN (SELECT public.bmg_orgs_com_perm('bmg.edificios.ver')));
  v_ver_oc := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.ocorrencias.ver'));
  v_grupo := ARRAY(SELECT public.bmg_edificios_grupo_oc());

  SELECT count(*) INTO v_total FROM public.bmg_edificios e
   WHERE e.deleted_at IS NULL
     AND (e.organization_id = ANY (v_amb)
          OR EXISTS (SELECT 1 FROM public.bmg_edificio_orgs l WHERE l.edificio_id = e.id AND l.organization_id = ANY (v_amb)
                        AND (l.ate IS NULL OR l.ate >= current_date)));

  SELECT coalesce(jsonb_agg(j ORDER BY n, i), '[]'::jsonb) INTO v_itens
  FROM (
    SELECT e.nome AS n, e.id AS i, jsonb_build_object(
      'id', e.id, 'nome', e.nome, 'morada', e.morada, 'zona', e.zona, 'lat', e.lat, 'lng', e.lng, 'tipo', e.tipo,
      'nivel', e.nivel, 'modelo', e.modelo, 'estado', e.estado, 'organization_id', e.organization_id, 'foto_url', e.foto_url,
      'empresas', (SELECT coalesce(jsonb_agg(jsonb_build_object('org_id', l.organization_id, 'nome_curto', public.bmg_nome_curto(l.organization_id),
                                                                'papel', l.papel) ORDER BY (l.papel <> 'gestor'), l.papel), '[]'::jsonb)
                     FROM public.bmg_edificio_orgs l WHERE l.edificio_id = e.id AND (l.ate IS NULL OR l.ate >= current_date)),
      'servicos', (SELECT to_jsonb(coalesce(array_agg(s ORDER BY s), ARRAY[]::text[])) FROM (
                     SELECT l.papel AS s FROM public.bmg_edificio_orgs l
                      WHERE l.edificio_id = e.id AND l.papel IN ('limpeza', 'manutencao', 'concierge') AND (l.ate IS NULL OR l.ate >= current_date)
                     UNION SELECT 'concierge' WHERE e.concierge) z),
      'ocorrencias_abertas', (SELECT jsonb_build_object(
                                'total', count(*),
                                'alta', count(*) FILTER (WHERE o.prioridade = 'alta'),
                                'urgente', count(*) FILTER (WHERE o.prioridade = 'alta' AND o.sla_horas IS NOT NULL
                                                             AND o.criada_em + make_interval(hours => o.sla_horas) < now()))
                                FROM public.bmg_ocorrencias o
                               WHERE o.edificio_id = e.id AND o.estado IN ('aberta', 'em_curso')
                                 AND (o.organization_id = ANY (v_ver_oc) OR o.edificio_id = ANY (v_grupo))),
      'maquete', jsonb_build_object('pisos', e.pisos, 'caves', e.caves, 'fracoes_por_piso', e.fracoes_por_piso, 'estilo', e.estilo,
                                    'cobertura', e.cobertura, 'cor', e.cor, 'largura', e.largura, 'profundidade', e.profundidade,
                                    'altura_piso', e.altura_piso, 'ano', e.ano, 'fachadas', e.fachadas)
    ) AS j
    FROM public.bmg_edificios e
    WHERE e.id IN (SELECT c.id FROM public.bmg_edificios c
                    WHERE c.deleted_at IS NULL
                      AND (c.organization_id = ANY (v_amb)
                           OR EXISTS (SELECT 1 FROM public.bmg_edificio_orgs l WHERE l.edificio_id = c.id AND l.organization_id = ANY (v_amb)
                                         AND (l.ate IS NULL OR l.ate >= current_date)))
                    ORDER BY c.nome, c.id LIMIT v_lim OFFSET v_off)
  ) q;
  RETURN jsonb_build_object('total', v_total, 'limite', v_lim, 'offset', v_off, 'itens', v_itens);
END;
$function$;

CREATE OR REPLACE FUNCTION public.bmg_ler_edificio(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  e public.bmg_edificios%ROWTYPE;
  v_ver_man uuid[]; v_dono_ver boolean; v_custos uuid[]; v_ver_oc uuid[]; v_grupo boolean;
  v_editar uuid[]; v_executar uuid[]; v_aprovar uuid[]; v_criar uuid[]; v_man_ed uuid[];
  v_ligadas uuid[];
  v_oc jsonb; v_oc_total integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  SELECT * INTO e FROM public.bmg_edificios WHERE id = p_id AND deleted_at IS NULL;
  IF NOT FOUND OR p_id NOT IN (SELECT public.bmg_edificios_visiveis()) THEN
    RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  v_ligadas  := ARRAY(SELECT l.organization_id FROM public.bmg_edificio_orgs l WHERE l.edificio_id = p_id AND (l.ate IS NULL OR l.ate >= current_date));
  v_ver_man  := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.manutencao.ver'));
  v_dono_ver := public.bmg_pode('bmg.edificios.ver', e.organization_id);
  v_custos   := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.custos.ver'));
  v_ver_oc   := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.ocorrencias.ver'));
  v_grupo    := p_id IN (SELECT public.bmg_edificios_grupo_oc());
  v_editar   := ARRAY(SELECT x FROM public.bmg_orgs_com_perm('bmg.ocorrencias.editar') x WHERE public.org_modulo_ativo(x, 'bmg_edificios'));
  v_executar := ARRAY(SELECT public.bmg_orgs_executar());
  v_aprovar  := ARRAY(SELECT x FROM public.bmg_orgs_com_perm('bmg.ocorrencias.aprovar_estimativa') x WHERE public.org_modulo_ativo(x, 'bmg_edificios'));
  v_man_ed   := ARRAY(SELECT x FROM public.bmg_orgs_com_perm('bmg.manutencao.editar') x
                       WHERE x = ANY (v_ligadas) AND public.org_modulo_ativo(x, 'bmg_edificios'));
  v_criar    := CASE WHEN public.bmg_pode('bmg.ocorrencias.criar', e.organization_id) THEN v_ligadas
                     ELSE ARRAY(SELECT x FROM public.bmg_orgs_com_perm('bmg.ocorrencias.criar') x WHERE x = ANY (v_ligadas)) END;
  v_criar    := ARRAY(SELECT x FROM unnest(v_criar) x WHERE public.org_modulo_ativo(x, 'bmg_edificios'));

  SELECT count(*) INTO v_oc_total FROM public.bmg_ocorrencias o
   WHERE o.edificio_id = p_id AND (o.organization_id = ANY (v_ver_oc) OR v_grupo);
  SELECT coalesce(jsonb_agg(public.bmg_oc_json(t.id, v_editar, v_executar, v_aprovar) ORDER BY t.o1, t.o2, t.criada DESC, t.id), '[]'::jsonb) INTO v_oc
    FROM (SELECT o.id, array_position(ARRAY['aberta', 'em_curso', 'resolvida'], o.estado) AS o1,
                 array_position(ARRAY['alta', 'media', 'baixa'], o.prioridade) AS o2, o.criada_em AS criada
            FROM public.bmg_ocorrencias o
           WHERE o.edificio_id = p_id AND (o.organization_id = ANY (v_ver_oc) OR v_grupo)
           ORDER BY 2, 3, 4 DESC, 1 LIMIT 200) t;

  RETURN jsonb_build_object(
    'edificio', jsonb_build_object(
      'id', e.id, 'organization_id', e.organization_id, 'dono_nome_curto', public.bmg_nome_curto(e.organization_id),
      'nome', e.nome, 'morada', e.morada, 'zona', e.zona, 'lat', e.lat, 'lng', e.lng, 'tipo', e.tipo, 'nivel', e.nivel,
      'modelo', e.modelo, 'estado', e.estado, 'concierge', e.concierge, 'admin_nome', e.admin_nome, 'contacto_nome', e.contacto_nome,
      'telefone', e.telefone, 'gestor_pessoa_id', e.gestor_pessoa_id,
      'gestor_nome', (SELECT coalesce(nullif(btrim(p.nome_completo), ''), btrim(p.primeiro_nome || ' ' || p.apelido))
                        FROM public.pessoas p WHERE p.id = e.gestor_pessoa_id),
      'notas', e.notas, 'foto_url', e.foto_url,
      'servicos', (SELECT to_jsonb(coalesce(array_agg(s ORDER BY s), ARRAY[]::text[])) FROM (
                     SELECT l.papel AS s FROM public.bmg_edificio_orgs l
                      WHERE l.edificio_id = e.id AND l.papel IN ('limpeza', 'manutencao', 'concierge') AND (l.ate IS NULL OR l.ate >= current_date)
                     UNION SELECT 'concierge' WHERE e.concierge) z),
      'maquete', jsonb_build_object('pisos', e.pisos, 'caves', e.caves, 'fracoes_por_piso', e.fracoes_por_piso, 'estilo', e.estilo,
                                    'cobertura', e.cobertura, 'cor', e.cor, 'largura', e.largura, 'profundidade', e.profundidade,
                                    'altura_piso', e.altura_piso, 'ano', e.ano, 'fachadas', e.fachadas),
      'created_at', e.created_at, 'updated_at', e.updated_at),
    'empresas', (SELECT coalesce(jsonb_agg(jsonb_build_object('org_id', l.organization_id, 'nome_curto', public.bmg_nome_curto(l.organization_id),
                         'papel', l.papel, 'desde', l.desde, 'ate', l.ate, 'ativa', (l.ate IS NULL OR l.ate >= current_date))
                         ORDER BY (l.papel <> 'gestor'), l.papel), '[]'::jsonb)
                   FROM public.bmg_edificio_orgs l WHERE l.edificio_id = e.id),
    'espacos', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'nome', s.nome, 'tipo', s.tipo, 'nivel', s.nivel, 'notas', s.notas)
                         ORDER BY CASE s.tipo WHEN 'maquinas' THEN -1000 WHEN 'cobertura' THEN -999 WHEN 'elevador' THEN -998 ELSE -s.nivel END, s.nome), '[]'::jsonb)
                  FROM public.bmg_espacos s WHERE s.edificio_id = e.id),
    'equipamentos', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                         'id', q.id, 'organization_id', q.organization_id, 'empresa', public.bmg_nome_curto(q.organization_id),
                         'espaco_id', q.espaco_id, 'espaco_nome', s.nome, 'nome', q.nome, 'tipo', q.tipo, 'marca', q.marca,
                         'ultima_revisao', q.ultima_revisao, 'proxima_revisao', q.proxima_revisao, 'estado', q.estado,
                         'tecnico_pessoa_id', q.tecnico_pessoa_id,
                         'tecnico_nome', (SELECT coalesce(nullif(btrim(p.nome_completo), ''), btrim(p.primeiro_nome || ' ' || p.apelido))
                                            FROM public.pessoas p WHERE p.id = q.tecnico_pessoa_id),
                         'visitas_ano', q.visitas_ano, 'subcontratado', q.subcontratado,
                         'custo_visita', CASE WHEN q.organization_id = ANY (v_custos) THEN q.custo_visita END,
                         'notas', q.notas, 'pode_editar', q.organization_id = ANY (v_man_ed)) ORDER BY q.nome), '[]'::jsonb)
                       FROM public.bmg_equipamentos q LEFT JOIN public.bmg_espacos s ON s.id = q.espaco_id
                      WHERE q.edificio_id = e.id AND (q.organization_id = ANY (v_ver_man) OR v_dono_ver)),
    'inspecoes', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                         'id', i.id, 'organization_id', i.organization_id, 'empresa', public.bmg_nome_curto(i.organization_id),
                         'tipo', i.tipo, 'equipamento_id', i.equipamento_id, 'equipamento_nome', q.nome,
                         'entidade_inspetora', i.entidade_inspetora, 'ultima', i.ultima, 'validade', i.validade,
                         'tecnico_pessoa_id', i.tecnico_pessoa_id,
                         'tecnico_nome', (SELECT coalesce(nullif(btrim(p.nome_completo), ''), btrim(p.primeiro_nome || ' ' || p.apelido))
                                            FROM public.pessoas p WHERE p.id = i.tecnico_pessoa_id),
                         'notas', i.notas, 'pode_editar', i.organization_id = ANY (v_man_ed)) ORDER BY i.validade NULLS LAST, i.tipo), '[]'::jsonb)
                    FROM public.bmg_inspecoes i LEFT JOIN public.bmg_equipamentos q ON q.id = i.equipamento_id
                   WHERE i.edificio_id = e.id AND (i.organization_id = ANY (v_ver_man) OR v_dono_ver)),
    'ocorrencias', v_oc,
    'ocorrencias_total', v_oc_total,
    'permissoes', jsonb_build_object(
      'editar_edificio', public.bmg_pode('bmg.edificios.editar', e.organization_id) AND public.org_modulo_ativo(e.organization_id, 'bmg_edificios'),
      'gerir_empresas',  public.bmg_pode('bmg.edificios.editar', e.organization_id) AND public.org_modulo_ativo(e.organization_id, 'bmg_edificios'),
      'editar_espacos',  public.bmg_pode('bmg.edificios.editar', e.organization_id) AND public.org_modulo_ativo(e.organization_id, 'bmg_edificios'),
      'criar_ocorrencia', cardinality(v_criar) > 0, 'orgs_criar_ocorrencia', to_jsonb(v_criar),
      'orgs_executar_ocorrencia', to_jsonb(ARRAY(SELECT x FROM unnest(v_executar) x WHERE x = ANY (v_ligadas))),
      'editar_manutencao', cardinality(v_man_ed) > 0, 'orgs_editar_manutencao', to_jsonb(v_man_ed),
      'aprovar_estimativa', e.organization_id = ANY (v_aprovar) OR v_aprovar && v_ligadas,
      'ver_custos', v_custos && v_ligadas)
  );
END;
$function$;

-- ---- 6. descrição da permissão
UPDATE public.anew_permissions
   SET description = 'Ver turnos, portaria e livro do concierge (BMConcierge; na dona do edifício, os dos seus edifícios).'
 WHERE code = 'bmg.concierge.ver';

COMMENT ON TABLE public.bmg_contratos IS
  'BMG Fase 3: contrato-avença, um por serviço (S1 FM BMGest, S2 Manutenção BM24, S3 Limpeza BMClean, S4 Concierge BMConcierge) e edifício. organization_id = empresa que presta. Escrita só por RPC (bmg.contratos.editar na dona do edifício).';

DO $verificacao$
DECLARE
  v_conc uuid; v_bmgest uuid;
BEGIN
  SELECT organization_id INTO STRICT v_conc FROM public.org_perfil WHERE tipo_negocio = 'concierge';
  SELECT organization_id INTO STRICT v_bmgest FROM public.org_perfil WHERE tipo_negocio = 'gestao_fm';
  IF NOT public.bmg_servico_da_empresa('S4', v_conc) OR public.bmg_servico_da_empresa('S4', v_bmgest)
     OR NOT public.bmg_servico_da_empresa('S1', v_bmgest) THEN
    RAISE EXCEPTION 'V1: bmg_servico_da_empresa não ficou S4 = BMConcierge, S1 = BMGest.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.bmg_edificio_orgs'::regclass AND conname = 'bmg_edificio_orgs_papel_check'
                  AND pg_get_constraintdef(oid) LIKE '%''concierge''%') THEN
    RAISE EXCEPTION 'V2: o CHECK do papel não aceita concierge.';
  END IF;
END;
$verificacao$;

COMMIT;
