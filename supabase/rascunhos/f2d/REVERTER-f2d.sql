-- ==============================================================================
-- REVERTER-f2d.sql — desfaz 20270163300000 (proposta guardada, congelada na R2 e publicada no portal do prospect)
-- ==============================================================================
-- Base: só RH (uetjghdkwbywbftedtth), via rhq.ps1. NUNCA a principal. SÓ COM APROVAÇÃO EXPRESSA.
-- Correr antes APAGAR-demo-f2d.sql se a demonstração foi carregada.
-- APAGA OS DADOS da F2d: textos ajustados das propostas, conteúdos congelados e publicações (com as aceitações e recusas do
-- portal). As linhas do histórico das leads («publicada no portal», «aceite/recusada pelo cliente») FICAM (são histórico).
-- Os acessos que só existiam como prospect são REVOGADOS antes (sem a publicação, a versão antiga de bmg_portal_eu deixava-os
-- entrar num portal vazio); a retenção RGPD da F5 anonimiza-os 12 meses depois. Os acessos com edifícios ficam.
-- Repõe, byte a byte (pg_get_functiondef de 16/12/2026), bmg_fechar_lead e bmg_portal_eu, e a restrição de
-- bmg_portal_registos.acao (os registos proposta_* são apagados). Retira a tarefa bmg-propostas-portal-diaria e a linha de
-- supabase_migrations.schema_migrations; o ficheiro supabase/migrations/20270163300000_* sai à mão, no git.
-- Edge Function bmg-portal: as ações publicar_proposta / enviar_codigo_proposta / verificar_codigo_proposta passam a falhar
-- (RPC inexistentes); se tiver sido publicada com elas, publicar de novo a versão anterior (git) da função.
-- ==============================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $g$
BEGIN
  IF to_regclass('public.bmg_op_publicacoes') IS NULL THEN RAISE EXCEPTION 'R1: a F2d não está aplicada.'; END IF;
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.bmg_fechar_lead(uuid, text, jsonb)'::regprocedure) <> 'f96aa36233805130e27ea1f84eaf7717'
     OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.bmg_portal_eu()'::regprocedure) <> '449905d9df127a882b30dbe306b59ec4' THEN
    RAISE EXCEPTION 'R2: bmg_fechar_lead ou bmg_portal_eu já não são as versões da F2d: rever antes de reverter.';
  END IF;
END;
$g$;

-- acessos só de prospect: revogados (antes de perder a ligação)
UPDATE public.bmg_portal_utilizadores u SET estado = 'revogado', revogado_em = now(),
       revogado_motivo = 'Acesso de prospect: F2d revertida'
 WHERE u.estado <> 'revogado'
   AND EXISTS (SELECT 1 FROM public.bmg_op_publicacoes pb WHERE pb.utilizador_id = u.id)
   AND NOT EXISTS (SELECT 1 FROM public.bmg_portal_edificios pe WHERE pe.utilizador_id = u.id);

SELECT cron.unschedule('bmg-propostas-portal-diaria') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'bmg-propostas-portal-diaria');

-- funções alteradas: versões de 16/12/2026
CREATE OR REPLACE FUNCTION public.bmg_fechar_lead(p_id uuid, p_resultado text, p_dados jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  v_data date := coalesce(nullif(p ->> 'data', '')::date, public.bmg_hoje());
  v_pr public.bmg_op_propostas%ROWTYPE;
  v_orc public.bmg_op_orcamentos%ROWTYPE;
  b jsonb := '[]'::jsonb;
  v_motivo text; v_fase text; v_conc text;
  v_ed uuid;
  v_esc jsonb;
  v_ss text[];
  v_org uuid;
  v_inicio date := public.bmg_hoje() + 15;
  v_ct uuid;
  v_cts jsonb := '[]'::jsonb;
  v_eq integer := 0;
  v_lev_nivel text;
  r record;
  x jsonb;
  v_esp uuid;
  v_vis integer;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.editar', 'fechar leads');
  IF p_resultado IS NULL OR p_resultado NOT IN ('ganha', 'perdida', 'reativavel') THEN
    RAISE EXCEPTION 'BMG005: p_resultado inválido (ganha, perdida ou reativavel).' USING ERRCODE = '22023';
  END IF;
  IF o.resultado IN ('ganha', 'perdida') THEN
    RAISE EXCEPTION 'BMG054: A lead já está fechada (%).', o.resultado USING ERRCODE = '23514';
  END IF;
  IF o.resultado = 'reativavel' AND p_resultado = 'reativavel' THEN
    RAISE EXCEPTION 'BMG054: A lead já está reativável.' USING ERRCODE = '23514';
  END IF;
  IF v_data > public.bmg_hoje() THEN RAISE EXCEPTION 'BMG005: a data do fecho não pode ser futura.' USING ERRCODE = '22023'; END IF;

  -- ---------------------------------------------------------------- perdida
  IF p_resultado = 'perdida' THEN
    v_motivo := nullif(btrim(p ->> 'motivo'), '');
    v_fase := coalesce(nullif(p ->> 'fase', ''), o.etapa);
    v_conc := nullif(btrim(p ->> 'concorrente'), '');
    IF v_motivo IS NULL OR lower(regexp_replace(v_motivo, '[^[:alpha:]]', '', 'g')) IN ('preco', 'preço', 'price', 'caro') THEN
      RAISE EXCEPTION 'BMG063: Indique o motivo real da perda (não basta «preço»).' USING ERRCODE = '22023';
    END IF;
    IF v_conc IS NULL THEN RAISE EXCEPTION 'BMG063: Indique o concorrente.' USING ERRCODE = '22023'; END IF;
    IF public.bmg_op_idx(v_fase) IS NULL THEN RAISE EXCEPTION 'BMG005: fase inválida.' USING ERRCODE = '22023'; END IF;
    UPDATE public.bmg_oportunidades SET resultado = 'perdida', classificacao = 'perdida', fechada_em = v_data,
           fecho_motivo = left(v_motivo, 2000), fecho_fase = v_fase, fecho_concorrente = left(v_conc, 200),
           motivo_classificacao = left(v_motivo, 2000), updated_by = auth.uid()
     WHERE id = o.id;
    PERFORM public.bmg_op_hist(o.id, 'fecho', 'Lead perdida em «' || v_fase || '»: ' || v_motivo || ' (concorrente: ' || v_conc || ')');
    RETURN jsonb_build_object('ok', true, 'resultado', 'perdida', 'bloqueios', '[]'::jsonb);
  END IF;

  -- ---------------------------------------------------------------- reativável
  IF p_resultado = 'reativavel' THEN
    UPDATE public.bmg_oportunidades SET resultado = 'reativavel', classificacao = 'reativavel', fechada_em = v_data,
           fecho_motivo = nullif(left(btrim(p ->> 'motivo'), 2000), ''),
           motivo_classificacao = coalesce(nullif(left(btrim(p ->> 'motivo'), 2000), ''), motivo_classificacao),
           updated_by = auth.uid()
     WHERE id = o.id;
    INSERT INTO public.bmg_op_reativacoes AS r (oportunidade_id, organization_id, meses, data, demo)
    SELECT o.id, o.organization_id, m, (v_data + make_interval(months => m))::date, o.demo FROM unnest(ARRAY[3, 6, 12]) m
    ON CONFLICT (oportunidade_id, meses) DO UPDATE SET data = EXCLUDED.data, feita_em = NULL, resultado = NULL;
    PERFORM public.bmg_op_hist(o.id, 'fecho', 'Lead reativável: reativações aos 3, 6 e 12 meses criadas');
    RETURN jsonb_build_object('ok', true, 'resultado', 'reativavel', 'bloqueios', '[]'::jsonb,
      'reativacoes', (SELECT jsonb_agg(jsonb_build_object('id', id, 'meses', meses, 'data', data) ORDER BY meses)
                        FROM public.bmg_op_reativacoes WHERE oportunidade_id = o.id));
  END IF;

  -- ---------------------------------------------------------------- ganha
  IF o.resultado IS NOT NULL THEN
    RAISE EXCEPTION 'BMG054: Reabra a lead antes de a marcar como ganha.' USING ERRCODE = '23514';
  END IF;
  v_pr := public.bmg_op_proposta_atual(o.id);
  IF o.etapa <> 'fecho' THEN
    b := b || jsonb_build_object('codigo', 'etapa', 'titulo', 'Etapa Fecho', 'separador', 'fecho',
      'texto', 'A jornada avança passo a passo: leve a lead até «Fecho» antes de a marcar como ganha.');
  END IF;
  IF v_pr.estado IS DISTINCT FROM 'apresentada' THEN
    b := b || jsonb_build_object('codigo', 'apresentada', 'titulo', 'Proposta por apresentar', 'separador', 'proposta',
      'texto', 'Só se ganha uma lead com a proposta apresentada na R2.');
  ELSE
    SELECT * INTO v_orc FROM public.bmg_op_orcamentos WHERE id = v_pr.orcamento_id;
    IF NOT coalesce((v_orc.calculo ->> 'controlo_verde')::boolean, false) THEN
      b := b || jsonb_build_object('codigo', 'controlo', 'titulo', 'Folha CONTROLO', 'separador', 'orcamento',
        'texto', 'O pacote escolhido tem de estar verde.');
    END IF;
  END IF;
  IF nullif(btrim(o.localizacao), '') IS NULL THEN
    b := b || jsonb_build_object('codigo', 'morada', 'titulo', 'Localização', 'separador', 'resumo',
      'texto', 'Preencha a localização (morada): é a morada do edifício que vai ser criado.');
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_edificios e WHERE e.organization_id = o.organization_id AND e.deleted_at IS NULL
              AND lower(btrim(e.nome)) = lower(btrim(o.nome))) THEN
    b := b || jsonb_build_object('codigo', 'nome', 'titulo', 'Nome do edifício', 'separador', 'resumo',
      'texto', 'Já existe um edifício «' || o.nome || '» na carteira: mude o nome da lead antes de a ganhar.');
  END IF;
  IF jsonb_array_length(b) > 0 THEN
    RETURN jsonb_build_object('ok', false, 'resultado', NULL, 'bloqueios', b);
  END IF;

  v_esc := (SELECT pk FROM jsonb_array_elements(v_orc.calculo -> 'pacotes') pk WHERE pk ->> 'nivel' = v_orc.pacote_escolhido);
  v_ss := ARRAY(SELECT s FROM jsonb_array_elements_text(v_esc -> 'servicos') s);
  v_lev_nivel := public.bmg_quest_var(o.id, 'trans.nivel') #>> '{}';

  -- 1. edifício (dono = a BMGest da lead), «em arranque»
  INSERT INTO public.bmg_edificios (organization_id, nome, morada, zona, lat, lng, tipo, nivel, modelo, estado, concierge,
                                    admin_nome, contacto_nome, telefone, gestor_pessoa_id, notas, pisos, caves, fracoes_por_piso,
                                    estilo, cobertura, demo, created_by, updated_by)
  VALUES (o.organization_id, btrim(o.nome), btrim(o.localizacao), o.zona, o.lat, o.lng, o.nicho, coalesce(v_lev_nivel, o.nivel),
          o.modelo, 'em_arranque', 'S4' = ANY (v_ss), o.nome,
          btrim(o.contacto_nome || coalesce(' · ' || nullif(btrim(o.contacto_funcao), ''), '')), o.telefone,
          o.responsavel_pessoa_id, 'Criado a partir da lead ganha ' || o.numero || '.',
          o.pisos, o.caves, o.fracoes_por_piso, o.estilo, CASE WHEN o.estilo = 'azulejo' THEN 'telhado' ELSE 'plana' END,
          o.demo, auth.uid(), auth.uid())
  RETURNING id INTO v_ed;
  INSERT INTO public.bmg_edificio_orgs (edificio_id, edificio_org_id, organization_id, papel, created_by, demo)
  VALUES (v_ed, o.organization_id, o.organization_id, 'gestor', auth.uid(), o.demo);
  -- 2. empresas que prestam S2/S3/S4 (BM24, BMClean, BMConcierge), ligadas com o papel = tipo de negócio da empresa
  FOREACH x IN ARRAY ARRAY[jsonb_build_object('c', 'S2'), jsonb_build_object('c', 'S3'), jsonb_build_object('c', 'S4')] LOOP
    IF (x ->> 'c') = ANY (v_ss) THEN
      v_org := public.bmg_op_org_servico(o.organization_id, x ->> 'c');
      IF v_org IS NULL OR NOT public.org_modulo_ativo(v_org, 'bmg_edificios') THEN
        RAISE EXCEPTION 'BMG064: Não há empresa ativa para o serviço % (BM24/BMClean/BMConcierge).', x ->> 'c' USING ERRCODE = '23514';
      END IF;
      IF v_org <> o.organization_id THEN
        INSERT INTO public.bmg_edificio_orgs (edificio_id, edificio_org_id, organization_id, papel, created_by, demo)
        VALUES (v_ed, o.organization_id, v_org,
                (SELECT op.tipo_negocio FROM public.org_perfil op WHERE op.organization_id = v_org), auth.uid(), o.demo)
        ON CONFLICT (edificio_id, organization_id) DO NOTHING;
      END IF;
    END IF;
  END LOOP;
  -- 3. espaços base
  PERFORM public.bmg_garantir_espacos(v_ed);
  -- 4. equipamentos do levantamento (com S2 no pacote): um por sistema que existe
  IF 'S2' = ANY (v_ss) THEN
    v_org := public.bmg_op_org_servico(o.organization_id, 'S2');
    FOR r IN SELECT l.linha_chave AS sistema, l.rotulo, l.meta ->> 'equipamento_tipo' AS equipamento_tipo,
                    l.meta ->> 'espaco_tipo' AS espaco_tipo,
                    (l.valores ->> 'sistemas.unidades')::numeric::integer AS unidades,
                    (l.valores ->> 'sistemas.visitas_ano')::numeric::integer AS visitas_ano,
                    l.valores ->> 'sistemas.executa' AS executa,
                    (l.valores ->> 'sistemas.euro_visita')::numeric AS euro_visita
               FROM public.bmg_quest_linhas_lead(o.id, 'sistemas') l
              WHERE (l.valores ->> 'sistemas.existe')::boolean IS TRUE ORDER BY l.ordem LOOP
      v_vis := greatest(1, coalesce(r.visitas_ano, 1));
      SELECT id INTO v_esp FROM public.bmg_espacos WHERE edificio_id = v_ed AND tipo = r.espaco_tipo ORDER BY nivel DESC LIMIT 1;
      INSERT INTO public.bmg_equipamentos (organization_id, edificio_id, espaco_id, nome, tipo, proxima_revisao, estado, visitas_ano,
                                           subcontratado, custo_visita, notas, demo, created_by, updated_by)
      VALUES (v_org, v_ed, CASE WHEN r.espaco_tipo IS NULL THEN NULL ELSE v_esp END,
              left(r.rotulo || CASE WHEN coalesce(r.unidades, 0) > 1 THEN ' (' || r.unidades || ')' ELSE '' END, 150),
              r.equipamento_tipo, v_inicio + round(365.0 / v_vis)::integer, 'operacional', least(v_vis, 365),
              r.executa = 'subcontrato', CASE WHEN r.executa = 'subcontrato' THEN r.euro_visita END,
              'Do levantamento (' || o.numero || ') · executa ' || CASE WHEN r.executa = 'subcontrato' THEN 'subcontrato' ELSE 'BM24' END
                || ' · ' || v_vis || ' visitas por ano', o.demo, auth.uid(), auth.uid());
      v_eq := v_eq + 1;
      v_esp := NULL;
    END LOOP;
  END IF;
  -- 5. um contrato por serviço do pacote, pelo gancho da F3 (ativo, início a +15 dias, 12 meses, renovação automática)
  FOR x IN SELECT * FROM jsonb_array_elements(v_orc.calculo -> 'contratos_previstos') LOOP
    v_ct := public.bmg_contrato_criar(jsonb_build_object(
              'edificio_id', v_ed, 'organization_id', x ->> 'organization_id', 'servico_codigo', x ->> 'servico_codigo',
              'valor_mensal_inicial', (x ->> 'valor_mensal')::numeric, 'inicio', v_inicio, 'duracao_meses', 12,
              'renovacao_automatica', true, 'aviso_denuncia_dias', 60, 'estado', 'ativo',
              'sla_urgente_h', (x ->> 'sla_urgente_h')::integer, 'sla_normal_h', (x ->> 'sla_normal_h')::integer,
              'atualizacao_indice', 'ipc_ine', 'atualizacao_pct_prevista', 2.5,
              'notas', 'Pacote ' || v_orc.pacote_escolhido || ' da proposta da lead ' || o.numero
                       || CASE WHEN o.demo THEN ' [DEMO]' ELSE '' END || '.'),
            'lead_ganha', o.id);
    v_cts := v_cts || jsonb_build_object('id', v_ct, 'servico_codigo', x ->> 'servico_codigo', 'valor_mensal', x -> 'valor_mensal',
                                         'numero', (SELECT numero FROM public.bmg_contratos WHERE id = v_ct));
  END LOOP;
  -- 6. a lead
  UPDATE public.bmg_oportunidades SET resultado = 'ganha', fechada_em = v_data, edificio_id = v_ed,
         arranque_em = public.bmg_hoje() + 7, avaliacao_em = public.bmg_hoje() + 90,
         fecho_motivo = nullif(left(btrim(p ->> 'motivo'), 2000), ''), updated_by = auth.uid()
   WHERE id = o.id;
  PERFORM public.bmg_op_hist(o.id, 'fecho', 'Lead ganha: edifício, ' || jsonb_array_length(v_cts) || ' contratos'
    || CASE WHEN v_eq > 0 THEN ', ' || v_eq || ' equipamentos' ELSE '' END
    || ', reunião de arranque a ' || to_char(public.bmg_hoje() + 7, 'DD/MM/YYYY') || ' e avaliação aos 3 meses criados');
  RETURN jsonb_build_object('ok', true, 'resultado', 'ganha', 'bloqueios', '[]'::jsonb, 'edificio_id', v_ed,
                            'contratos', v_cts, 'equipamentos', v_eq,
                            'arranque_em', public.bmg_hoje() + 7, 'avaliacao_em', public.bmg_hoje() + 90);
END;
$function$;

CREATE OR REPLACE FUNCTION public.bmg_portal_eu()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_u uuid := public.bmg_portal_sessao();
  u public.bmg_portal_utilizadores%ROWTYPE;
BEGIN
  IF v_u IS NULL THEN
    RETURN jsonb_build_object('acesso', false,
      'estado', (SELECT x.estado FROM public.bmg_portal_utilizadores x WHERE x.auth_user_id = auth.uid() AND auth.uid() IS NOT NULL
                  ORDER BY (x.estado = 'revogado'), x.updated_at DESC LIMIT 1));
  END IF;
  SELECT * INTO u FROM public.bmg_portal_utilizadores WHERE id = v_u;
  IF u.ultimo_acesso_em IS NULL OR (u.ultimo_acesso_em AT TIME ZONE 'Europe/Lisbon')::date < public.bmg_hoje() THEN
    PERFORM public.bmg_portal_registar(u.id, 'acesso');
  END IF;
  UPDATE public.bmg_portal_utilizadores SET ultimo_acesso_em = now() WHERE id = u.id;
  RETURN jsonb_build_object('acesso', true, 'marca', 'BMG-Services',
    'utilizador', jsonb_build_object('id', u.id, 'nome', u.nome, 'email', u.email, 'telefone', u.telefone, 'entidade', u.entidade,
                                     'cargo', u.cargo, 'pode_aprovar', u.pode_aprovar, 'privacidade_em', u.privacidade_em),
    'edificios', coalesce((SELECT jsonb_agg(jsonb_build_object('id', e.id, 'nome', e.nome, 'morada', e.morada) ORDER BY e.nome)
                             FROM public.bmg_portal_edificios pe JOIN public.bmg_edificios e ON e.id = pe.edificio_id
                            WHERE pe.utilizador_id = u.id AND e.deleted_at IS NULL AND pe.desde <= public.bmg_hoje()
                              AND (pe.ate IS NULL OR pe.ate >= public.bmg_hoje())), '[]'::jsonb));
END;
$function$;

-- objetos novos
DROP TRIGGER IF EXISTS trg_bmg_op_propostas_congelar_conteudo ON public.bmg_op_propostas;
DROP TRIGGER IF EXISTS trg_bmg_op_proposta_conteudos_imutavel ON public.bmg_op_proposta_conteudos;
DO $f$
DECLARE f record;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname IN (
              'bmg_trg_proposta_conteudo_imutavel', 'bmg_op_tel_portal', 'bmg_op_proposta_conteudo', 'bmg_trg_proposta_congelar_conteudo',
              'bmg_op_pub_estado', 'bmg_portal_so_prospect', 'bmg_portal_propostas_json', 'bmg_op_contratos_pacote', 'bmg_op_hist_por',
              'bmg_op_validar_textos', 'bmg_portal_pub_do_cliente', 'bmg_op_pub_revogar', 'bmg_portal_propostas_limpar',
              'bmg_ler_proposta_textos', 'bmg_guardar_proposta_textos', 'bmg_publicar_proposta_portal', 'bmg_despublicar_proposta_portal',
              'bmg_ler_proposta_portal', 'bmg_ler_propostas_portal', 'bmg_portal_passar_a_cliente', 'bmg_portal_preparar_convite_prospect',
              'bmg_portal_ligar_conta_prospect', 'bmg_portal_ler_proposta', 'bmg_portal_proposta_otp_alvo', 'bmg_portal_aceitar_proposta',
              'bmg_portal_recusar_proposta') LOOP
    EXECUTE format('DROP FUNCTION %s', f.sig);
  END LOOP;
END;
$f$;
DROP TABLE IF EXISTS public.bmg_op_publicacoes;
DROP TABLE IF EXISTS public.bmg_op_proposta_conteudos;
DROP TABLE IF EXISTS public.bmg_op_proposta_textos;

-- registos do portal: restrição da F5
DELETE FROM public.bmg_portal_registos WHERE acao LIKE 'proposta\_%';
ALTER TABLE public.bmg_portal_registos DROP CONSTRAINT bmg_portal_registos_acao_check;
ALTER TABLE public.bmg_portal_registos ADD CONSTRAINT bmg_portal_registos_acao_check CHECK (acao IN ('convite', 'conta_ligada', 'acesso',
  'privacidade', 'pedido', 'estimativa_aprovada', 'estimativa_recusada', 'suspenso', 'reativado', 'revogado', 'dados_alterados'));

-- códigos SMS das propostas (já não servem)
DELETE FROM public.sms_otp_codes WHERE reference_type = 'bmg_proposta';

DO $v$
BEGIN
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.bmg_fechar_lead(uuid, text, jsonb)'::regprocedure) <> '0cab8a2a4481d2270886b2119b159e85'
     OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.bmg_portal_eu()'::regprocedure) <> 'c5677858344a0abe1d798a5b680d3d96' THEN
    RAISE EXCEPTION 'V1: as funções repostas não coincidem com as de 16/12/2026.';
  END IF;
END;
$v$;

DELETE FROM supabase_migrations.schema_migrations WHERE version = '20270163300000';

COMMIT;
