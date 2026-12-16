-- ==============================================================================
-- 20270163010000 — BMG-Services, Fase 2 (2/2): Leads de edifícios (jornada do manual), ficha de levantamento, orçamento
--                  Good/Better/Best pelo Método BMG (folha CONTROLO), proposta, follow-up, fecho e reativações
-- ==============================================================================
-- Aplicada na base RH (uetjghdkwbywbftedtth) pela rhq.ps1, com registo manual em schema_migrations (sem db push).
-- Desenho para o utilizador: vault/olyvia-edificios/f2-desenho-bd.md. Protótipo: vault/olyvia-edificios/index.html (leadBase,
-- fichaItens, calcular, bloqueiosPara, moverLeadPara, fecharLead, converterLeadBMG, contratosPrevistos, levantamentoParaEdificio,
-- propostaInfo, vLeadsBMG, vLead e separadores). Depende de 20270163000000 (Método BMG), das Fases 0, 1 e 3 e da BMConcierge (20270162500000/510000).
-- NÃO usa as tabelas de leads da Mudelar (leads, anew_leads, pipeline v2, lead_workflow_stages): tabela própria.
--
-- O que cria (só objetos NOVOS; a única alteração a um objeto existente é a FK bmg_contratos.oportunidade_id → bmg_oportunidades,
-- prevista pela Fase 3 «sem FK até a F2 existir»; nenhuma tabela, política ou função da Mudelar é tocada):
--  · Catálogos: bmg_checklist_def (ICP 5 + SQL 5), bmg_lev_sistema_def (18 sistemas das 6 áreas de manutenção).
--  · Tabelas: bmg_oportunidades, bmg_op_checklist, bmg_levantamentos, bmg_lev_zonas, bmg_lev_fm_tarefas, bmg_lev_sistemas,
--    bmg_lev_fotos, bmg_op_autorizacoes, bmg_op_orcamentos, bmg_op_propostas, bmg_op_followups, bmg_op_reativacoes,
--    bmg_op_historico.
--  · Auxiliares internas: bmg_op_etapas, bmg_op_idx, bmg_op_obter, bmg_op_hist, bmg_op_org_servico, bmg_op_checklist_estado,
--    bmg_op_ficha_itens, bmg_op_calcular, bmg_op_calc_publico, bmg_op_proposta_atual, bmg_op_exigir_aberta, bmg_op_bloqueios,
--    bmg_op_card_json.
--  · RPC de escrita: bmg_guardar_lead, bmg_responder_checklist, bmg_nao_qualificar, bmg_avancar_lead, bmg_recuar_lead,
--    bmg_guardar_levantamento, bmg_guardar_orcamento_lead, bmg_autorizar_margem, bmg_guardar_proposta, bmg_apresentar_proposta,
--    bmg_marcar_followup, bmg_fechar_lead, bmg_reabrir_lead, bmg_marcar_reativacao, bmg_apagar_lead.
--  · RPC de leitura: bmg_ler_leads, bmg_ler_lead, bmg_ler_orcamento.
-- Regras (as do manual/protótipo):
--  · A lead é da BMGest (gestao_fm, módulo bmg_comercial). Ler: bmg.comercial.ver; trabalhar: bmg.comercial.editar; autorizar
--    margem abaixo do alvo/piso: bmg.comercial.autorizar_margem (Direção). Custos e margem efetiva só com bmg.custos.ver ou
--    bmg.metodo.ver (o preço e o semáforo veem-se sempre).
--  · etapa = a ÚNICA verdade da jornada (11 etapas); só muda pelas RPC; avança UM passo de cada vez (bmg_avancar_lead) com os
--    gates do manual; recua um passo sem gates. Ganha/Perdida/Reativável é o resultado (coluna à parte), não uma etapa.
--  · Gates para chegar à etapa de índice i: i≥1 ICP 5×sim; i≥3 SQL 5×sim; i≥4 classificada SQL; i≥5 visita feita (data ≤ hoje)
--    e ficha a 100 %; i≥6 diagnóstico (3 campos); i≥7 orçamento calculado, Método BMG VALIDADO e pacote escolhido verde
--    (margem ≥ alvo, ou autorizada pela Direção); i≥8 R2 agendada; i≥9 proposta apresentada na R2.
--  · O orçamento só calcula depois da visita (visita_em ≤ hoje), a partir da ficha de levantamento e da versão do Método em vigor.
--  · Apresentar a proposta congela o orçamento (bmg_op_orcamentos, com a versão do Método) e cria o follow-up D+3/D+6/D+9;
--    validade 30 dias; «sem estado ao dia 30» = alerta. Enquanto a proposta estiver apresentada, a ficha e o orçamento ficam
--    bloqueados (recuar para Proposta substitui a proposta e desbloqueia).
--  · Ganha (só em Fecho, com a proposta apresentada e o pacote congelado verde) cria, numa transação: o edifício (dono = BMGest,
--    «em arranque»), as ligações BM24/BMClean/BMConcierge, os espaços base, os equipamentos do levantamento (S2) e UM CONTRATO POR SERVIÇO
--    do pacote pelo gancho da F3 bmg_contrato_criar(p_dados, 'lead_ganha', oportunidade) — ativos, início a +15 dias, 12 meses,
--    renovação automática, denúncia 60 dias, IPC INE. Regista a reunião de arranque (+7 d) e a avaliação aos 3 meses (+90 d).
--  · Perdida exige motivo real (não só «preço»), fase e concorrente. Reativável cria as reativações aos 3, 6 e 12 meses.
-- Erros novos: BMG054–BMG064 (ver f2-desenho-bd.md); reutiliza BMG001–BMG009/BMG014.
-- Reversão: supabase/rascunhos/f2/REVERTER-f2.sql (secção 2).
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_metodo_versoes') IS NULL OR to_regprocedure('public.bmg_metodo_em_vigor(uuid)') IS NULL THEN
    RAISE EXCEPTION 'G1: falta 20270163000000 (Método BMG).';
  END IF;
  IF to_regclass('public.bmg_contratos') IS NULL OR to_regclass('public.bmg_equipamentos') IS NULL
     OR to_regprocedure('public.bmg_contrato_criar(jsonb, text, uuid)') IS NULL
     OR to_regprocedure('public.bmg_garantir_espacos(uuid)') IS NULL
     OR to_regprocedure('public.bmg_proximo_numero(uuid, text, integer)') IS NULL
     OR to_regprocedure('public.bmg_hoje()') IS NULL
     OR to_regprocedure('public.bmg_orgs_ambito(uuid)') IS NULL
     OR to_regprocedure('public.bmg_pessoa_ativa(uuid, uuid)') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam as Fases 1 e 3.';
  END IF;
  IF (SELECT count(*) FROM public.anew_permissions
       WHERE code IN ('bmg.comercial.ver', 'bmg.comercial.editar', 'bmg.comercial.autorizar_margem', 'bmg.custos.ver',
                      'bmg.metodo.ver')) <> 5 THEN
    RAISE EXCEPTION 'G1: faltam permissões bmg.comercial.* / bmg.custos.ver / bmg.metodo.ver.';
  END IF;
  -- a BMConcierge (empresa do S4) tem de existir, filha da BMGest, com o módulo bmg_edificios (20270162500000/510000)
  IF NOT EXISTS (SELECT 1 FROM public.org_perfil op JOIN public.anew_hierarchy h ON h.child_org_id = op.organization_id
                   JOIN public.org_perfil pai ON pai.organization_id = h.parent_org_id AND pai.tipo_negocio = 'gestao_fm'
                  WHERE op.tipo_negocio = 'concierge' AND public.org_modulo_ativo(op.organization_id, 'bmg_edificios'))
     OR NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.bmg_edificio_orgs'::regclass
                     AND conname = 'bmg_edificio_orgs_papel_check' AND pg_get_constraintdef(oid) LIKE '%concierge%') THEN
    RAISE EXCEPTION 'G1: falta a BMConcierge (20270162500000 e 20270162510000).';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_contratos WHERE oportunidade_id IS NOT NULL) THEN
    RAISE EXCEPTION 'G1: há contratos com oportunidade_id preenchido antes da F2 (a FK nova falharia).';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.bmg_contratos'::regclass AND conname = 'bmg_contratos_oportunidade_fkey') THEN
    RAISE EXCEPTION 'G2: a FK bmg_contratos_oportunidade_fkey já existe.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relname IN (
                'bmg_checklist_def', 'bmg_lev_sistema_def', 'bmg_oportunidades', 'bmg_op_checklist', 'bmg_levantamentos',
                'bmg_lev_zonas', 'bmg_lev_fm_tarefas', 'bmg_lev_sistemas', 'bmg_lev_fotos', 'bmg_op_autorizacoes',
                'bmg_op_orcamentos', 'bmg_op_propostas', 'bmg_op_followups', 'bmg_op_reativacoes', 'bmg_op_historico')) THEN
    RAISE EXCEPTION 'G2: já existem tabelas desta migração.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND (p.proname LIKE 'bmg\_op\_%' OR p.proname IN (
                'bmg_guardar_lead', 'bmg_responder_checklist', 'bmg_nao_qualificar', 'bmg_avancar_lead', 'bmg_recuar_lead',
                'bmg_guardar_levantamento', 'bmg_guardar_orcamento_lead', 'bmg_autorizar_margem', 'bmg_guardar_proposta',
                'bmg_apresentar_proposta', 'bmg_marcar_followup', 'bmg_fechar_lead', 'bmg_reabrir_lead', 'bmg_marcar_reativacao',
                'bmg_apagar_lead', 'bmg_ler_leads', 'bmg_ler_lead', 'bmg_ler_orcamento'))) THEN
    RAISE EXCEPTION 'G2: já há funções com estes nomes (nunca CREATE OR REPLACE aqui).';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. Catálogos (texto do manual; sem dados de clientes)
-- ==============================================================================
CREATE TABLE public.bmg_checklist_def (
  tipo   text NOT NULL CHECK (tipo IN ('icp', 'sql')),
  chave  text NOT NULL CHECK (chave ~ '^[a-z_]{2,30}$'),
  texto  text NOT NULL CHECK (length(texto) BETWEEN 1 AND 200),
  ordem  smallint NOT NULL,
  PRIMARY KEY (tipo, chave)
);
INSERT INTO public.bmg_checklist_def (tipo, chave, texto, ordem) VALUES
  ('icp', 'nicho',       'O nicho está no ICP da BMG-Services?', 1),
  ('icp', 'dimensao',    'Dimensão e capacidade financeira compatíveis?', 2),
  ('icp', 'necessidade', 'A necessidade é compatível com os nossos serviços?', 3),
  ('icp', 'localizacao', 'Localização dentro da área de operação (Lisboa ou Porto)?', 4),
  ('icp', 'contacto',    'O contacto é relevante (decide ou influencia)?', 5),
  ('sql', 'decisao',     'Decisão prevista em 30 a 90 dias', 1),
  ('sql', 'urgencia',    'Há urgência real', 2),
  ('sql', 'decisor',     'O decisor está envolvido', 3),
  ('sql', 'abertura',    'Abertura a receber proposta', 4),
  ('sql', 'proximo',     'Próximo passo definido', 5);
COMMENT ON TABLE public.bmg_checklist_def IS 'BMG Fase 2: perguntas do filtro ICP e critérios SQL (manual). Mudar o texto não precisa de migração.';

CREATE TABLE public.bmg_lev_sistema_def (
  chave             text PRIMARY KEY CHECK (chave ~ '^[a-z_]{2,30}$'),
  area              text NOT NULL,
  area_ordem        smallint NOT NULL,
  ordem             smallint NOT NULL,
  rotulo            text NOT NULL,
  equipamento_tipo  text NOT NULL DEFAULT 'outro' CHECK (equipamento_tipo IN ('elevador', 'bomba_agua', 'portao_garagem',
                      'quadro_eletrico', 'avac', 'extintores', 'grupo_gerador', 'videoporteiro', 'outro')),
  espaco_tipo       text NULL CHECK (espaco_tipo IS NULL OR espaco_tipo IN ('cave', 'rc', 'piso', 'cobertura', 'maquinas', 'elevador', 'outro'))
);
INSERT INTO public.bmg_lev_sistema_def (chave, area, area_ordem, ordem, rotulo, equipamento_tipo, espaco_tipo) VALUES
  ('extintores', 'Deteção e combate a incêndio', 1, 1, 'Extintores',                     'extintores',      NULL),
  ('ria',        'Deteção e combate a incêndio', 1, 2, 'Rede de incêndio armada',        'extintores',      NULL),
  ('sadi',       'Deteção e combate a incêndio', 1, 3, 'Deteção automática (SADI)',      'extintores',      NULL),
  ('chillers',   'Climatização',                 2, 1, 'Chillers / bombas de calor',     'avac',            'cobertura'),
  ('uta',        'Climatização',                 2, 2, 'Unidades de tratamento de ar',   'avac',            'cobertura'),
  ('vrv',        'Climatização',                 2, 3, 'Split / VRV',                    'avac',            NULL),
  ('elevadores', 'Acessos',                      3, 1, 'Elevadores',                     'elevador',        'elevador'),
  ('portoes',    'Acessos',                      3, 2, 'Portões e barreiras',            'portao_garagem',  'cave'),
  ('controlo',   'Acessos',                      3, 3, 'Controlo de acessos',            'videoporteiro',   NULL),
  ('quadros',    'Elétrica e energia',           4, 1, 'Quadros elétricos',              'quadro_eletrico', 'maquinas'),
  ('pt',         'Elétrica e energia',           4, 2, 'Posto de transformação',         'quadro_eletrico', 'maquinas'),
  ('gerador',    'Elétrica e energia',           4, 3, 'Grupo gerador',                  'grupo_gerador',   'maquinas'),
  ('ups',        'Elétrica e energia',           4, 4, 'UPS',                            'quadro_eletrico', 'maquinas'),
  ('hidro',      'Águas',                        5, 1, 'Grupos hidropressores',          'bomba_agua',      'cave'),
  ('esgoto',     'Águas',                        5, 2, 'Bombas de esgoto',               'bomba_agua',      'cave'),
  ('legionela',  'Águas',                        5, 3, 'Tratamento de água / legionela', 'outro',           NULL),
  ('gas',        'Gás',                          6, 1, 'Rede de gás',                    'outro',           NULL),
  ('caldeiras',  'Gás',                          6, 2, 'Caldeiras',                      'outro',           NULL);
COMMENT ON TABLE public.bmg_lev_sistema_def IS
  'BMG Fase 2: os 18 sistemas das 6 áreas de manutenção da ficha de levantamento, com o tipo de equipamento e o espaço que a lead ganha cria (LEV_TIPO_EQ/LEV_ESP_EQ do protótipo).';

-- ==============================================================================
-- 2. Tabelas da lead
-- ==============================================================================
CREATE TABLE public.bmg_oportunidades (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id       uuid NOT NULL REFERENCES public.anew_organizations(id),
  numero                text NOT NULL CHECK (numero ~ '^LD-[0-9]{4}-[0-9]{4,}$'),
  nome                  text NOT NULL CHECK (length(btrim(nome)) BETWEEN 1 AND 150),
  contacto_nome         text NOT NULL CHECK (length(btrim(contacto_nome)) BETWEEN 1 AND 200),
  contacto_funcao       text NULL CHECK (contacto_funcao IS NULL OR length(contacto_funcao) <= 120),
  telefone              text NULL CHECK (telefone IS NULL OR length(telefone) <= 40),
  email                 text NULL CHECK (email IS NULL OR length(email) <= 200),
  origem                text NULL CHECK (origem IS NULL OR length(origem) <= 80),
  direcao               text NOT NULL DEFAULT 'inbound' CHECK (direcao IN ('inbound', 'outbound')),
  decisor_cargo         text NULL CHECK (decisor_cargo IS NULL OR length(decisor_cargo) <= 80),
  nicho                 text NULL CHECK (nicho IS NULL OR length(nicho) <= 80),
  modelo                text NOT NULL DEFAULT 'corporate' CHECK (modelo IN ('corporate', 'residencial')),
  localizacao           text NULL CHECK (localizacao IS NULL OR length(localizacao) <= 300),
  zona                  text NULL CHECK (zona IS NULL OR length(zona) <= 120),
  lat                   numeric(9,6) NULL CHECK (lat IS NULL OR lat BETWEEN -90 AND 90),
  lng                   numeric(9,6) NULL CHECK (lng IS NULL OR lng BETWEEN -180 AND 180),
  pisos                 smallint NOT NULL DEFAULT 5 CHECK (pisos BETWEEN 0 AND 40),
  caves                 smallint NOT NULL DEFAULT 1 CHECK (caves BETWEEN 0 AND 6),
  fracoes_por_piso      smallint NOT NULL DEFAULT 2 CHECK (fracoes_por_piso BETWEEN 1 AND 8),
  estilo                text NOT NULL DEFAULT 'moderno' CHECK (estilo IN ('azulejo', 'pombalino', 'moderno', 'vidro')),
  nivel                 text NOT NULL DEFAULT 'Standard' CHECK (nivel IN ('Standard', 'Premium', 'Luxury')),
  servicos              text[] NOT NULL DEFAULT ARRAY['S3']::text[] CHECK (servicos <@ ARRAY['S2', 'S3', 'S4']::text[]),
  etapa                 text NOT NULL DEFAULT 'entrada' CHECK (etapa IN ('entrada', 'mql', 'r1', 'sql', 'visita_levantamento',
                          'diagnostico', 'orcamento', 'proposta', 'r2', 'followup_r3', 'fecho')),
  etapa_desde           timestamptz NOT NULL DEFAULT now(),
  classificacao         text NULL CHECK (classificacao IS NULL OR classificacao IN ('nao_qualificada', 'mql', 'sql', 'perdida', 'reativavel')),
  motivo_classificacao  text NULL CHECK (motivo_classificacao IS NULL OR length(motivo_classificacao) <= 2000),
  resultado             text NULL CHECK (resultado IS NULL OR resultado IN ('ganha', 'perdida', 'reativavel')),
  fechada_em            date NULL,
  fecho_motivo          text NULL CHECK (fecho_motivo IS NULL OR length(fecho_motivo) <= 2000),
  fecho_fase            text NULL,
  fecho_concorrente     text NULL CHECK (fecho_concorrente IS NULL OR length(fecho_concorrente) <= 200),
  responsavel_pessoa_id uuid NULL,
  proxima_acao          date NULL,
  r1_em                 date NULL,
  visita_em             date NULL,
  diag_problemas        text NULL CHECK (diag_problemas IS NULL OR length(diag_problemas) <= 4000),
  diag_solucao          text NULL CHECK (diag_solucao IS NULL OR length(diag_solucao) <= 4000),
  diag_resultado        text NULL CHECK (diag_resultado IS NULL OR length(diag_resultado) <= 4000),
  pacote_escolhido      text NOT NULL DEFAULT 'Better' CHECK (pacote_escolhido IN ('Good', 'Better', 'Best')),
  margem_good           numeric(5,2) NOT NULL DEFAULT 38   CHECK (margem_good BETWEEN 0 AND 80),
  margem_better         numeric(5,2) NOT NULL DEFAULT 38.5 CHECK (margem_better BETWEEN 0 AND 80),
  margem_best           numeric(5,2) NOT NULL DEFAULT 39   CHECK (margem_best BETWEEN 0 AND 80),
  pacotes_ajuste        jsonb NULL CHECK (pacotes_ajuste IS NULL OR jsonb_typeof(pacotes_ajuste) = 'object'),
  edificio_id           uuid NULL REFERENCES public.bmg_edificios(id) ON DELETE SET NULL,
  arranque_em           date NULL,
  avaliacao_em          date NULL,
  notas                 text NULL CHECK (notas IS NULL OR length(notas) <= 4000),
  demo                  boolean NOT NULL DEFAULT false,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  created_by            uuid NULL,
  updated_by            uuid NULL,
  deleted_at            timestamptz NULL,
  CONSTRAINT bmg_oportunidades_id_org_key UNIQUE (id, organization_id),
  CONSTRAINT bmg_oportunidades_numero_uq UNIQUE (organization_id, numero),
  CONSTRAINT bmg_oportunidades_responsavel_fkey FOREIGN KEY (responsavel_pessoa_id, organization_id)
    REFERENCES public.pessoas(id, organization_id) ON DELETE SET NULL (responsavel_pessoa_id),
  CONSTRAINT bmg_oportunidades_fecho CHECK ((resultado IS NULL) = (fechada_em IS NULL)),
  CONSTRAINT bmg_oportunidades_perdida CHECK (resultado IS DISTINCT FROM 'perdida'
                                               OR (fecho_motivo IS NOT NULL AND fecho_concorrente IS NOT NULL AND fecho_fase IS NOT NULL)),
  CONSTRAINT bmg_oportunidades_fecho_fase CHECK (fecho_fase IS NULL OR fecho_fase IN ('entrada', 'mql', 'r1', 'sql',
    'visita_levantamento', 'diagnostico', 'orcamento', 'proposta', 'r2', 'followup_r3', 'fecho'))
);
CREATE INDEX bmg_oportunidades_org_idx ON public.bmg_oportunidades (organization_id) WHERE deleted_at IS NULL;
CREATE INDEX bmg_oportunidades_abertas_idx ON public.bmg_oportunidades (organization_id, etapa) WHERE resultado IS NULL AND deleted_at IS NULL;
CREATE INDEX bmg_oportunidades_responsavel_idx ON public.bmg_oportunidades (responsavel_pessoa_id) WHERE responsavel_pessoa_id IS NOT NULL;
CREATE INDEX bmg_oportunidades_edificio_idx ON public.bmg_oportunidades (edificio_id) WHERE edificio_id IS NOT NULL;
CREATE INDEX bmg_oportunidades_demo_idx ON public.bmg_oportunidades (demo) WHERE demo;
COMMENT ON TABLE public.bmg_oportunidades IS
  'BMG Fase 2: lead de edifício (jornada do manual). etapa = única verdade, só por RPC; resultado = ganha/perdida/reativável. Organização = BMGest.';

CREATE TABLE public.bmg_op_checklist (
  oportunidade_id  uuid NOT NULL,
  organization_id  uuid NOT NULL,
  tipo             text NOT NULL,
  chave            text NOT NULL,
  resposta         text NOT NULL CHECK (resposta IN ('sim', 'nao')),
  respondida_em    timestamptz NOT NULL DEFAULT now(),
  por              uuid NULL,
  demo             boolean NOT NULL DEFAULT false,
  PRIMARY KEY (oportunidade_id, tipo, chave),
  CONSTRAINT bmg_op_checklist_def_fkey FOREIGN KEY (tipo, chave) REFERENCES public.bmg_checklist_def(tipo, chave),
  CONSTRAINT bmg_op_checklist_op_fkey FOREIGN KEY (oportunidade_id, organization_id)
    REFERENCES public.bmg_oportunidades(id, organization_id) ON DELETE CASCADE
);
CREATE INDEX bmg_op_checklist_fk_idx ON public.bmg_op_checklist (oportunidade_id, organization_id);
CREATE INDEX bmg_op_checklist_org_idx ON public.bmg_op_checklist (organization_id);
CREATE INDEX bmg_op_checklist_def_idx ON public.bmg_op_checklist (tipo, chave);

-- Ficha de levantamento: campos únicos (1:1)
CREATE TABLE public.bmg_levantamentos (
  oportunidade_id         uuid PRIMARY KEY,
  organization_id         uuid NOT NULL,
  utilizadores            integer NULL CHECK (utilizadores IS NULL OR utilizadores BETWEEN 0 AND 100000),
  dias_operacao           smallint NULL CHECK (dias_operacao IS NULL OR dias_operacao BETWEEN 0 AND 7),
  wc                      integer NULL CHECK (wc IS NULL OR wc BETWEEN 0 AND 10000),
  cestos                  integer NULL CHECK (cestos IS NULL OR cestos BETWEEN 0 AND 100000),
  contentores             integer NULL CHECK (contentores IS NULL OR contentores BETWEEN 0 AND 10000),
  garagem_m2              numeric(10,2) NULL CHECK (garagem_m2 IS NULL OR garagem_m2 BETWEEN 0 AND 1000000),
  alcatifa_m2             numeric(10,2) NULL CHECK (alcatifa_m2 IS NULL OR alcatifa_m2 BETWEEN 0 AND 1000000),
  distancia_km            numeric(7,2) NULL CHECK (distancia_km IS NULL OR distancia_km BETWEEN 0 AND 10000),
  fm_reporting            text NULL CHECK (fm_reporting IS NULL OR length(fm_reporting) <= 2000),
  conc_postos             smallint NULL CHECK (conc_postos IS NULL OR conc_postos BETWEEN 0 AND 20),
  conc_horas_dia          numeric(4,1) NULL CHECK (conc_horas_dia IS NULL OR conc_horas_dia BETWEEN 0 AND 24),
  conc_dias_semana        smallint NULL CHECK (conc_dias_semana IS NULL OR conc_dias_semana BETWEEN 0 AND 7),
  conc_seguranca_noturna  boolean NULL,
  nivel                   text NULL CHECK (nivel IS NULL OR nivel IN ('Standard', 'Premium', 'Luxury')),
  janelas                 text NULL CHECK (janelas IS NULL OR length(janelas) <= 1000),
  fronteira               text NULL CHECK (fronteira IS NULL OR length(fronteira) <= 2000),
  demo                    boolean NOT NULL DEFAULT false,
  updated_at              timestamptz NOT NULL DEFAULT now(),
  updated_by              uuid NULL,
  CONSTRAINT bmg_levantamentos_op_fkey FOREIGN KEY (oportunidade_id, organization_id)
    REFERENCES public.bmg_oportunidades(id, organization_id) ON DELETE CASCADE
);
CREATE INDEX bmg_levantamentos_fk_idx ON public.bmg_levantamentos (oportunidade_id, organization_id);
CREATE INDEX bmg_levantamentos_org_idx ON public.bmg_levantamentos (organization_id);

CREATE TABLE public.bmg_lev_zonas (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  oportunidade_id  uuid NOT NULL,
  organization_id  uuid NOT NULL,
  ordem            smallint NOT NULL DEFAULT 0,
  zona             text NULL CHECK (zona IS NULL OR length(zona) <= 150),
  area_m2          numeric(10,2) NULL CHECK (area_m2 IS NULL OR area_m2 BETWEEN 0 AND 1000000),
  cenario          smallint NULL CHECK (cenario IS NULL OR cenario BETWEEN 1 AND 3),
  vezes_semana     numeric(4,1) NULL CHECK (vezes_semana IS NULL OR vezes_semana BETWEEN 0 AND 21),
  demo             boolean NOT NULL DEFAULT false,
  CONSTRAINT bmg_lev_zonas_op_fkey FOREIGN KEY (oportunidade_id, organization_id)
    REFERENCES public.bmg_oportunidades(id, organization_id) ON DELETE CASCADE
);
CREATE INDEX bmg_lev_zonas_fk_idx ON public.bmg_lev_zonas (oportunidade_id, organization_id);
CREATE INDEX bmg_lev_zonas_org_idx ON public.bmg_lev_zonas (organization_id);

CREATE TABLE public.bmg_lev_fm_tarefas (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  oportunidade_id  uuid NOT NULL,
  organization_id  uuid NOT NULL,
  ordem            smallint NOT NULL DEFAULT 0,
  tarefa           text NULL CHECK (tarefa IS NULL OR length(tarefa) <= 150),
  vezes_ano        numeric(6,1) NULL CHECK (vezes_ano IS NULL OR vezes_ano BETWEEN 0 AND 3650),
  horas            numeric(6,2) NULL CHECK (horas IS NULL OR horas BETWEEN 0 AND 1000),
  demo             boolean NOT NULL DEFAULT false,
  CONSTRAINT bmg_lev_fm_tarefas_op_fkey FOREIGN KEY (oportunidade_id, organization_id)
    REFERENCES public.bmg_oportunidades(id, organization_id) ON DELETE CASCADE
);
CREATE INDEX bmg_lev_fm_tarefas_fk_idx ON public.bmg_lev_fm_tarefas (oportunidade_id, organization_id);
CREATE INDEX bmg_lev_fm_tarefas_org_idx ON public.bmg_lev_fm_tarefas (organization_id);

CREATE TABLE public.bmg_lev_sistemas (
  oportunidade_id  uuid NOT NULL,
  organization_id  uuid NOT NULL,
  sistema          text NOT NULL REFERENCES public.bmg_lev_sistema_def(chave),
  existe           text NOT NULL CHECK (existe IN ('sim', 'nao')),
  unidades         integer NULL CHECK (unidades IS NULL OR unidades BETWEEN 0 AND 100000),
  executa          text NULL CHECK (executa IS NULL OR executa IN ('bm24', 'subcontrato')),
  visitas_ano      smallint NULL CHECK (visitas_ano IS NULL OR visitas_ano BETWEEN 0 AND 365),
  horas_visita     numeric(6,2) NULL CHECK (horas_visita IS NULL OR horas_visita BETWEEN 0 AND 1000),
  euro_visita      numeric(10,2) NULL CHECK (euro_visita IS NULL OR euro_visita BETWEEN 0 AND 1000000),
  demo             boolean NOT NULL DEFAULT false,
  PRIMARY KEY (oportunidade_id, sistema),
  CONSTRAINT bmg_lev_sistemas_op_fkey FOREIGN KEY (oportunidade_id, organization_id)
    REFERENCES public.bmg_oportunidades(id, organization_id) ON DELETE CASCADE
);
CREATE INDEX bmg_lev_sistemas_fk_idx ON public.bmg_lev_sistemas (oportunidade_id, organization_id);
CREATE INDEX bmg_lev_sistemas_org_idx ON public.bmg_lev_sistemas (organization_id);
CREATE INDEX bmg_lev_sistemas_def_idx ON public.bmg_lev_sistemas (sistema);

CREATE TABLE public.bmg_lev_fotos (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  oportunidade_id  uuid NOT NULL,
  organization_id  uuid NOT NULL,
  ordem            smallint NOT NULL DEFAULT 0,
  caminho          text NULL CHECK (caminho IS NULL OR length(caminho) <= 500),
  legenda          text NOT NULL CHECK (length(btrim(legenda)) BETWEEN 1 AND 300),
  demo             boolean NOT NULL DEFAULT false,
  CONSTRAINT bmg_lev_fotos_op_fkey FOREIGN KEY (oportunidade_id, organization_id)
    REFERENCES public.bmg_oportunidades(id, organization_id) ON DELETE CASCADE
);
CREATE INDEX bmg_lev_fotos_fk_idx ON public.bmg_lev_fotos (oportunidade_id, organization_id);
CREATE INDEX bmg_lev_fotos_org_idx ON public.bmg_lev_fotos (organization_id);

-- Autorização da Direção para um pacote abaixo da margem-alvo, válida só para a margem com que foi dada.
CREATE TABLE public.bmg_op_autorizacoes (
  oportunidade_id      uuid NOT NULL,
  organization_id      uuid NOT NULL,
  nivel                text NOT NULL CHECK (nivel IN ('Good', 'Better', 'Best')),
  margem_pct           numeric(5,2) NOT NULL,
  autorizado_por       uuid NULL,
  autorizado_por_nome  text NOT NULL,
  autorizado_em        timestamptz NOT NULL DEFAULT now(),
  demo                 boolean NOT NULL DEFAULT false,
  PRIMARY KEY (oportunidade_id, nivel),
  CONSTRAINT bmg_op_autorizacoes_op_fkey FOREIGN KEY (oportunidade_id, organization_id)
    REFERENCES public.bmg_oportunidades(id, organization_id) ON DELETE CASCADE
);
CREATE INDEX bmg_op_autorizacoes_fk_idx ON public.bmg_op_autorizacoes (oportunidade_id, organization_id);
CREATE INDEX bmg_op_autorizacoes_org_idx ON public.bmg_op_autorizacoes (organization_id);

-- Orçamento congelado (ao apresentar a proposta): o cálculo completo e a versão do Método usada.
CREATE TABLE public.bmg_op_orcamentos (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  oportunidade_id   uuid NOT NULL,
  organization_id   uuid NOT NULL,
  versao            integer NOT NULL CHECK (versao >= 1),
  metodo_versao_id  uuid NOT NULL REFERENCES public.bmg_metodo_versoes(id),
  pacote_escolhido  text NOT NULL CHECK (pacote_escolhido IN ('Good', 'Better', 'Best')),
  preco_mensal      numeric(12,2) NOT NULL CHECK (preco_mensal >= 0),
  calculo           jsonb NOT NULL CHECK (jsonb_typeof(calculo) = 'object'),
  criado_em         timestamptz NOT NULL DEFAULT now(),
  por               uuid NULL,
  por_nome          text NULL,
  demo              boolean NOT NULL DEFAULT false,
  CONSTRAINT bmg_op_orcamentos_id_org_key UNIQUE (id, organization_id),
  CONSTRAINT bmg_op_orcamentos_uq UNIQUE (oportunidade_id, versao),
  CONSTRAINT bmg_op_orcamentos_op_fkey FOREIGN KEY (oportunidade_id, organization_id)
    REFERENCES public.bmg_oportunidades(id, organization_id) ON DELETE CASCADE
);
CREATE INDEX bmg_op_orcamentos_fk_idx ON public.bmg_op_orcamentos (oportunidade_id, organization_id);
CREATE INDEX bmg_op_orcamentos_org_idx ON public.bmg_op_orcamentos (organization_id);
CREATE INDEX bmg_op_orcamentos_metodo_idx ON public.bmg_op_orcamentos (metodo_versao_id);

CREATE TABLE public.bmg_op_propostas (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  oportunidade_id  uuid NOT NULL,
  organization_id  uuid NOT NULL,
  versao           integer NOT NULL CHECK (versao >= 1),
  estado           text NOT NULL DEFAULT 'preparacao' CHECK (estado IN ('preparacao', 'apresentada', 'substituida')),
  slides           boolean[] NOT NULL DEFAULT array_fill(false, ARRAY[13]) CHECK (cardinality(slides) = 13),
  r2_em            date NULL,
  apresentada_em   date NULL,
  valida_ate       date GENERATED ALWAYS AS (apresentada_em + 30) STORED,
  orcamento_id     uuid NULL,
  substituida_em   timestamptz NULL,
  demo             boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid NULL,
  updated_by       uuid NULL,
  CONSTRAINT bmg_op_propostas_id_org_key UNIQUE (id, organization_id),
  CONSTRAINT bmg_op_propostas_uq UNIQUE (oportunidade_id, versao),
  CONSTRAINT bmg_op_propostas_op_fkey FOREIGN KEY (oportunidade_id, organization_id)
    REFERENCES public.bmg_oportunidades(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT bmg_op_propostas_orc_fkey FOREIGN KEY (orcamento_id, organization_id)
    REFERENCES public.bmg_op_orcamentos(id, organization_id),
  CONSTRAINT bmg_op_propostas_apresentada CHECK (estado = 'preparacao' OR apresentada_em IS NOT NULL OR estado = 'substituida'),
  CONSTRAINT bmg_op_propostas_apresentada_orc CHECK ((apresentada_em IS NULL) = (orcamento_id IS NULL)),
  CONSTRAINT bmg_op_propostas_substituida CHECK ((estado = 'substituida') = (substituida_em IS NOT NULL))
);
CREATE UNIQUE INDEX bmg_op_propostas_uma_atual_uq ON public.bmg_op_propostas (oportunidade_id) WHERE estado <> 'substituida';
CREATE INDEX bmg_op_propostas_fk_idx ON public.bmg_op_propostas (oportunidade_id, organization_id);
CREATE INDEX bmg_op_propostas_org_idx ON public.bmg_op_propostas (organization_id);
CREATE INDEX bmg_op_propostas_orc_idx ON public.bmg_op_propostas (orcamento_id, organization_id) WHERE orcamento_id IS NOT NULL;

CREATE TABLE public.bmg_op_followups (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  proposta_id      uuid NOT NULL,
  organization_id  uuid NOT NULL,
  dia              smallint NOT NULL CHECK (dia IN (3, 6, 9)),
  canal            text NOT NULL CHECK (length(canal) BETWEEN 1 AND 80),
  previsto         date NOT NULL,
  feito_em         date NULL,
  notas            text NULL CHECK (notas IS NULL OR length(notas) <= 2000),
  demo             boolean NOT NULL DEFAULT false,
  CONSTRAINT bmg_op_followups_uq UNIQUE (proposta_id, dia),
  CONSTRAINT bmg_op_followups_proposta_fkey FOREIGN KEY (proposta_id, organization_id)
    REFERENCES public.bmg_op_propostas(id, organization_id) ON DELETE CASCADE
);
CREATE INDEX bmg_op_followups_fk_idx ON public.bmg_op_followups (proposta_id, organization_id);
CREATE INDEX bmg_op_followups_org_idx ON public.bmg_op_followups (organization_id);

CREATE TABLE public.bmg_op_reativacoes (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  oportunidade_id  uuid NOT NULL,
  organization_id  uuid NOT NULL,
  meses            smallint NOT NULL CHECK (meses IN (3, 6, 12)),
  data             date NOT NULL,
  feita_em         date NULL,
  resultado        text NULL CHECK (resultado IS NULL OR length(resultado) <= 1000),
  demo             boolean NOT NULL DEFAULT false,
  CONSTRAINT bmg_op_reativacoes_uq UNIQUE (oportunidade_id, meses),
  CONSTRAINT bmg_op_reativacoes_op_fkey FOREIGN KEY (oportunidade_id, organization_id)
    REFERENCES public.bmg_oportunidades(id, organization_id) ON DELETE CASCADE
);
CREATE INDEX bmg_op_reativacoes_fk_idx ON public.bmg_op_reativacoes (oportunidade_id, organization_id);
CREATE INDEX bmg_op_reativacoes_org_idx ON public.bmg_op_reativacoes (organization_id);
CREATE INDEX bmg_op_reativacoes_data_idx ON public.bmg_op_reativacoes (data) WHERE feita_em IS NULL;

CREATE TABLE public.bmg_op_historico (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  oportunidade_id  uuid NOT NULL,
  organization_id  uuid NOT NULL,
  tipo             text NOT NULL CHECK (tipo IN ('criada', 'editada', 'etapa', 'classificacao', 'checklist', 'levantamento',
                                                 'orcamento', 'autorizacao', 'proposta', 'apresentada', 'followup', 'fecho',
                                                 'reaberta', 'reativacao', 'apagada')),
  texto            text NULL CHECK (texto IS NULL OR length(texto) <= 4000),
  etapa_de         text NULL,
  etapa_para       text NULL,
  em               timestamptz NOT NULL DEFAULT now(),
  por              uuid NULL,
  por_nome         text NULL,
  demo             boolean NOT NULL DEFAULT false,
  CONSTRAINT bmg_op_historico_op_fkey FOREIGN KEY (oportunidade_id, organization_id)
    REFERENCES public.bmg_oportunidades(id, organization_id) ON DELETE CASCADE
);
CREATE INDEX bmg_op_historico_op_em_idx ON public.bmg_op_historico (oportunidade_id, em DESC);
CREATE INDEX bmg_op_historico_fk_idx ON public.bmg_op_historico (oportunidade_id, organization_id);
CREATE INDEX bmg_op_historico_org_idx ON public.bmg_op_historico (organization_id);

-- a FK prevista pela Fase 3 (contratos criados pela lead ganha)
ALTER TABLE public.bmg_contratos
  ADD CONSTRAINT bmg_contratos_oportunidade_fkey FOREIGN KEY (oportunidade_id)
  REFERENCES public.bmg_oportunidades(id) ON DELETE SET NULL;

-- gatilhos comuns
CREATE TRIGGER trg_bmg_oportunidades_updated_at BEFORE UPDATE ON public.bmg_oportunidades
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_bmg_levantamentos_updated_at BEFORE UPDATE ON public.bmg_levantamentos
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_bmg_op_propostas_updated_at BEFORE UPDATE ON public.bmg_op_propostas
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
DO $trg$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['bmg_oportunidades', 'bmg_op_checklist', 'bmg_levantamentos', 'bmg_lev_zonas', 'bmg_lev_fm_tarefas',
                           'bmg_lev_sistemas', 'bmg_lev_fotos', 'bmg_op_autorizacoes', 'bmg_op_orcamentos', 'bmg_op_propostas',
                           'bmg_op_followups', 'bmg_op_reativacoes', 'bmg_op_historico'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OF organization_id ON public.%I FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo()',
                   'trg_' || t || '_00_org_modulo', t);
  END LOOP;
END;
$trg$;

-- privilégios de tabela: só leitura a authenticated
REVOKE ALL ON public.bmg_checklist_def, public.bmg_lev_sistema_def, public.bmg_oportunidades, public.bmg_op_checklist,
              public.bmg_levantamentos, public.bmg_lev_zonas, public.bmg_lev_fm_tarefas, public.bmg_lev_sistemas, public.bmg_lev_fotos,
              public.bmg_op_autorizacoes, public.bmg_op_orcamentos, public.bmg_op_propostas, public.bmg_op_followups,
              public.bmg_op_reativacoes, public.bmg_op_historico
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.bmg_checklist_def, public.bmg_lev_sistema_def, public.bmg_oportunidades, public.bmg_op_checklist,
                public.bmg_levantamentos, public.bmg_lev_zonas, public.bmg_lev_fm_tarefas, public.bmg_lev_sistemas, public.bmg_lev_fotos,
                public.bmg_op_autorizacoes, public.bmg_op_orcamentos, public.bmg_op_propostas, public.bmg_op_followups,
                public.bmg_op_reativacoes, public.bmg_op_historico
  TO authenticated;
GRANT ALL ON public.bmg_checklist_def, public.bmg_lev_sistema_def, public.bmg_oportunidades, public.bmg_op_checklist,
             public.bmg_levantamentos, public.bmg_lev_zonas, public.bmg_lev_fm_tarefas, public.bmg_lev_sistemas, public.bmg_lev_fotos,
             public.bmg_op_autorizacoes, public.bmg_op_orcamentos, public.bmg_op_propostas, public.bmg_op_followups,
             public.bmg_op_reativacoes, public.bmg_op_historico
  TO service_role;

-- ==============================================================================
-- 3. RLS (só leitura; escrita só por RPC)
-- ==============================================================================
DO $rls$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['bmg_checklist_def', 'bmg_lev_sistema_def', 'bmg_oportunidades', 'bmg_op_checklist', 'bmg_levantamentos',
                           'bmg_lev_zonas', 'bmg_lev_fm_tarefas', 'bmg_lev_sistemas', 'bmg_lev_fotos', 'bmg_op_autorizacoes',
                           'bmg_op_orcamentos', 'bmg_op_propostas', 'bmg_op_followups', 'bmg_op_reativacoes', 'bmg_op_historico'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
  END LOOP;
  -- tabelas da lead: bmg.comercial.ver na empresa da lead (o orçamento congelado tem custos: também custos.ver ou metodo.ver)
  FOREACH t IN ARRAY ARRAY['bmg_oportunidades', 'bmg_op_checklist', 'bmg_levantamentos', 'bmg_lev_zonas', 'bmg_lev_fm_tarefas',
                           'bmg_lev_sistemas', 'bmg_lev_fotos', 'bmg_op_autorizacoes', 'bmg_op_propostas', 'bmg_op_followups',
                           'bmg_op_reativacoes', 'bmg_op_historico'] LOOP
    EXECUTE format('CREATE POLICY %I ON public.%I AS PERMISSIVE FOR SELECT TO authenticated '
                   'USING (organization_id IN (SELECT public.bmg_orgs_com_perm(''bmg.comercial.ver'')))', t || '_ler', t);
  END LOOP;
END;
$rls$;
CREATE POLICY bmg_op_orcamentos_ler ON public.bmg_op_orcamentos AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.comercial.ver'))
       AND (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.custos.ver'))
            OR organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.metodo.ver'))));
CREATE POLICY bmg_checklist_def_ler ON public.bmg_checklist_def AS PERMISSIVE FOR SELECT TO authenticated
USING ((SELECT EXISTS (SELECT 1 FROM public.bmg_orgs_com_perm('bmg.comercial.ver'))));
CREATE POLICY bmg_lev_sistema_def_ler ON public.bmg_lev_sistema_def AS PERMISSIVE FOR SELECT TO authenticated
USING ((SELECT EXISTS (SELECT 1 FROM public.bmg_orgs_com_perm('bmg.comercial.ver'))));

-- ==============================================================================
-- 4. Auxiliares internas (sem EXECUTE para clientes)
-- ==============================================================================
CREATE FUNCTION public.bmg_op_etapas()
RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  SELECT ARRAY['entrada', 'mql', 'r1', 'sql', 'visita_levantamento', 'diagnostico', 'orcamento', 'proposta', 'r2', 'followup_r3', 'fecho']
$function$;

-- índice 0..10 da etapa (NULL se não for etapa)
CREATE FUNCTION public.bmg_op_idx(p_etapa text)
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  SELECT array_position(public.bmg_op_etapas(), p_etapa) - 1
$function$;

-- A lead (viva) com verificação de sessão, módulo bmg_comercial e permissão na empresa da lead. p_bloquear = FOR UPDATE.
CREATE FUNCTION public.bmg_op_obter(p_id uuid, p_perm text, p_acao text, p_bloquear boolean DEFAULT true)
RETURNS public.bmg_oportunidades LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
BEGIN
  IF p_bloquear THEN
    SELECT * INTO o FROM public.bmg_oportunidades WHERE id = p_id AND deleted_at IS NULL FOR UPDATE;
  ELSE
    SELECT * INTO o FROM public.bmg_oportunidades WHERE id = p_id AND deleted_at IS NULL;
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Lead não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir(p_perm, o.organization_id, p_acao);
  IF NOT public.org_modulo_ativo(o.organization_id, 'bmg_comercial') THEN
    RAISE EXCEPTION 'BMG003: O módulo Comercial (leads de edifícios) não está ativo nesta empresa.' USING ERRCODE = '42501';
  END IF;
  RETURN o;
END;
$function$;

CREATE FUNCTION public.bmg_op_hist(p_op uuid, p_tipo text, p_texto text, p_de text DEFAULT NULL, p_para text DEFAULT NULL)
RETURNS void LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
  INSERT INTO public.bmg_op_historico (oportunidade_id, organization_id, tipo, texto, etapa_de, etapa_para, por, por_nome, demo)
  SELECT o.id, o.organization_id, p_tipo, left(p_texto, 4000), p_de, p_para, auth.uid(), coalesce(public.bmg_nome_utilizador(), 'Sistema'), o.demo
    FROM public.bmg_oportunidades o WHERE o.id = p_op
$function$;

-- Empresa que presta o serviço (decisão do utilizador 16/12: a BMConcierge é uma empresa, filha da BMGest):
-- S1 = a própria BMGest; S2 = a filha de manutenção (BM24); S3 = a filha de limpeza (BMClean); S4 = a filha de concierge
-- (BMConcierge, 20270162500000/510000). Sem filha desse tipo devolve NULL (a lead ganha recusa com BMG064).
CREATE FUNCTION public.bmg_op_org_servico(p_bmgest uuid, p_codigo text)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT CASE WHEN p_codigo = 'S1' THEN p_bmgest ELSE
    (SELECT h.child_org_id FROM public.anew_hierarchy h
       JOIN public.org_perfil op ON op.organization_id = h.child_org_id
       JOIN public.anew_organizations o ON o.id = h.child_org_id AND o.deleted_at IS NULL
      WHERE h.parent_org_id = p_bmgest
        AND op.tipo_negocio = CASE p_codigo WHEN 'S2' THEN 'manutencao' WHEN 'S3' THEN 'limpeza' WHEN 'S4' THEN 'concierge' END
      ORDER BY o.created_at LIMIT 1) END
$function$;

-- 'ok' (5 × sim), 'falha' (algum não) ou 'por' (por responder)
CREATE FUNCTION public.bmg_op_checklist_estado(p_op uuid, p_tipo text)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM public.bmg_op_checklist c WHERE c.oportunidade_id = p_op AND c.tipo = p_tipo AND c.resposta = 'nao') THEN 'falha'
    WHEN (SELECT count(*) FROM public.bmg_op_checklist c WHERE c.oportunidade_id = p_op AND c.tipo = p_tipo AND c.resposta = 'sim')
         = (SELECT count(*) FROM public.bmg_checklist_def d WHERE d.tipo = p_tipo) THEN 'ok'
    ELSE 'por' END
$function$;

-- Itens da ficha de levantamento (fichaItens do protótipo) e % completa: {itens:[{item, ok}], pct, em_falta:[item]}.
CREATE FUNCTION public.bmg_op_ficha_itens(p_op uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_serv text[];
  lv public.bmg_levantamentos%ROWTYPE;
  it jsonb := '[]'::jsonb;
  d record;
  v_ok boolean;
  v_n integer;
  v_k integer;
BEGIN
  SELECT servicos INTO v_serv FROM public.bmg_oportunidades WHERE id = p_op;
  SELECT * INTO lv FROM public.bmg_levantamentos WHERE oportunidade_id = p_op;
  IF 'S3' = ANY (v_serv) THEN
    v_ok := EXISTS (SELECT 1 FROM public.bmg_lev_zonas z WHERE z.oportunidade_id = p_op)
            AND NOT EXISTS (SELECT 1 FROM public.bmg_lev_zonas z WHERE z.oportunidade_id = p_op
                             AND (coalesce(z.area_m2, 0) <= 0 OR z.cenario IS NULL OR coalesce(z.vezes_semana, 0) <= 0));
    it := it || jsonb_build_object('item', 'Zonas de limpeza com área e cenário', 'ok', v_ok, 'separador', 'limpeza');
    it := it || jsonb_build_array(
      jsonb_build_object('item', 'N.º de utilizadores', 'ok', lv.utilizadores IS NOT NULL, 'separador', 'limpeza'),
      jsonb_build_object('item', 'Dias de operação por semana', 'ok', lv.dias_operacao IS NOT NULL, 'separador', 'limpeza'),
      jsonb_build_object('item', 'N.º de WC', 'ok', lv.wc IS NOT NULL, 'separador', 'limpeza'),
      jsonb_build_object('item', 'Cestos', 'ok', lv.cestos IS NOT NULL, 'separador', 'limpeza'),
      jsonb_build_object('item', 'Contentores', 'ok', lv.contentores IS NOT NULL, 'separador', 'limpeza'),
      jsonb_build_object('item', 'Garagem lavável (m²)', 'ok', lv.garagem_m2 IS NOT NULL, 'separador', 'limpeza'),
      jsonb_build_object('item', 'Alcatifa (m²)', 'ok', lv.alcatifa_m2 IS NOT NULL, 'separador', 'limpeza'),
      jsonb_build_object('item', 'Distância (km)', 'ok', lv.distancia_km IS NOT NULL, 'separador', 'limpeza'));
  END IF;
  v_ok := EXISTS (SELECT 1 FROM public.bmg_lev_fm_tarefas t WHERE t.oportunidade_id = p_op)
          AND NOT EXISTS (SELECT 1 FROM public.bmg_lev_fm_tarefas t WHERE t.oportunidade_id = p_op
                           AND (nullif(btrim(t.tarefa), '') IS NULL OR coalesce(t.vezes_ano, 0) <= 0));
  it := it || jsonb_build_array(
    jsonb_build_object('item', 'Tarefas de gestão FM', 'ok', v_ok, 'separador', 'fm'),
    jsonb_build_object('item', 'Requisitos de reporting', 'ok', nullif(btrim(lv.fm_reporting), '') IS NOT NULL, 'separador', 'fm'));
  IF 'S2' = ANY (v_serv) THEN
    FOR d IN SELECT sd.chave, sd.rotulo, s.existe, s.unidades, s.executa, s.visitas_ano, s.horas_visita, s.euro_visita
               FROM public.bmg_lev_sistema_def sd
               LEFT JOIN public.bmg_lev_sistemas s ON s.oportunidade_id = p_op AND s.sistema = sd.chave
              ORDER BY sd.area_ordem, sd.ordem LOOP
      v_ok := d.existe = 'nao'
              OR (d.existe = 'sim' AND coalesce(d.unidades, 0) > 0 AND coalesce(d.visitas_ano, 0) > 0
                  AND CASE WHEN d.executa = 'subcontrato' THEN coalesce(d.euro_visita, 0) > 0 ELSE coalesce(d.horas_visita, 0) > 0 END);
      it := it || jsonb_build_object('item', 'Manutenção · ' || d.rotulo, 'ok', coalesce(v_ok, false), 'separador', 'manutencao');
    END LOOP;
  END IF;
  IF 'S4' = ANY (v_serv) THEN
    it := it || jsonb_build_array(
      jsonb_build_object('item', 'Concierge · Postos simultâneos', 'ok', lv.conc_postos IS NOT NULL, 'separador', 'concierge'),
      jsonb_build_object('item', 'Concierge · Horas por dia', 'ok', lv.conc_horas_dia IS NOT NULL, 'separador', 'concierge'),
      jsonb_build_object('item', 'Concierge · Dias por semana', 'ok', lv.conc_dias_semana IS NOT NULL, 'separador', 'concierge'),
      jsonb_build_object('item', 'Concierge · Segurança noturna', 'ok', lv.conc_seguranca_noturna IS NOT NULL, 'separador', 'concierge'));
  END IF;
  it := it || jsonb_build_array(
    jsonb_build_object('item', 'Nível do edifício', 'ok', lv.nivel IS NOT NULL, 'separador', 'transversal'),
    jsonb_build_object('item', 'Janelas de intervenção', 'ok', nullif(btrim(lv.janelas), '') IS NOT NULL, 'separador', 'transversal'),
    jsonb_build_object('item', 'Fronteira de responsabilidade com o senhorio', 'ok', nullif(btrim(lv.fronteira), '') IS NOT NULL,
                       'separador', 'transversal'),
    jsonb_build_object('item', 'Fotografias legendadas', 'ok', EXISTS (SELECT 1 FROM public.bmg_lev_fotos f WHERE f.oportunidade_id = p_op),
                       'separador', 'fotos'));
  v_n := jsonb_array_length(it);
  SELECT count(*) INTO v_k FROM jsonb_array_elements(it) x WHERE (x ->> 'ok')::boolean;
  RETURN jsonb_build_object('itens', it, 'pct', CASE WHEN v_n = 0 THEN 0 ELSE round(v_k * 100.0 / v_n)::integer END,
                            'em_falta', (SELECT coalesce(jsonb_agg(x -> 'item'), '[]'::jsonb) FROM jsonb_array_elements(it) x
                                          WHERE NOT (x ->> 'ok')::boolean));
END;
$function$;

-- Método BMG: o cálculo do protótipo (calcular + contratosPrevistos). FONTE DE VERDADE do orçamento.
-- p_versao NULL = a versão em vigor da empresa (validada; senão o rascunho, com aviso). Devolve sempre um objeto:
--   {disponivel:false, motivo:'sem_visita'|'sem_metodo'|'metodo_incompleto'} ou o cálculo completo (ver f2-desenho-bd.md).
CREATE FUNCTION public.bmg_op_calcular(p_op uuid, p_versao uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  lv public.bmg_levantamentos%ROWTYPE;
  vv public.bmg_metodo_versoes%ROWTYPE;
  c jsonb;
  v_versao uuid;
  v_nivel text;
  v_up numeric;
  h_sem numeric; limp_p numeric;
  mp numeric := 0; ms numeric := 0; hv numeric := 0;
  hfm numeric; fm_p numeric;
  hc numeric; conc_p numeric; conc_s numeric := 0;
  sp jsonb; ss_s jsonb;      -- custo próprio e subcontratos por serviço
  ints text[];
  v_ajuste jsonb;
  d public.bmg_pacote_def%ROWTYPE;
  n text;
  ss text[];
  v_p numeric; v_s numeric; v_m numeric; v_base numeric; v_desc numeric; v_preco numeric; v_ef numeric; v_cor text;
  v_aut public.bmg_op_autorizacoes%ROWTYPE;
  v_autorizado boolean; v_verde boolean;
  pacotes jsonb := '[]'::jsonb;
  v_esc jsonb;
  v_tot numeric; v_soma numeric; v_val numeric;
  previstos jsonb := '[]'::jsonb;
  e text;
  r record;
  k_sla constant jsonb := '{"S1": [8, 48], "S2": [4, 48], "S3": [24, 72], "S4": [2, 24]}'::jsonb;
  k_nome constant jsonb := '{"S1": "Facility Management", "S2": "Manutenção", "S3": "Limpeza", "S4": "Concierge"}'::jsonb;
  servicos_out jsonb := '[]'::jsonb;
  v_org_s uuid;
BEGIN
  SELECT * INTO o FROM public.bmg_oportunidades WHERE id = p_op;
  IF NOT FOUND THEN RETURN jsonb_build_object('disponivel', false, 'motivo', 'sem_lead'); END IF;
  IF o.visita_em IS NULL OR o.visita_em > public.bmg_hoje() THEN
    RETURN jsonb_build_object('disponivel', false, 'motivo', 'sem_visita', 'visita_em', o.visita_em);
  END IF;
  v_versao := coalesce(p_versao, public.bmg_metodo_em_vigor(o.organization_id));
  IF v_versao IS NULL THEN RETURN jsonb_build_object('disponivel', false, 'motivo', 'sem_metodo'); END IF;
  SELECT * INTO vv FROM public.bmg_metodo_versoes WHERE id = v_versao AND organization_id = o.organization_id;
  IF NOT FOUND THEN RETURN jsonb_build_object('disponivel', false, 'motivo', 'sem_metodo'); END IF;
  c := public.bmg_metodo_valores(v_versao);
  IF (SELECT count(*) FROM public.bmg_metodo_param_def x WHERE NOT (c ? x.chave)) > 0 THEN
    RETURN jsonb_build_object('disponivel', false, 'motivo', 'metodo_incompleto',
                              'metodo', jsonb_build_object('versao_id', vv.id, 'versao', vv.versao, 'estado', vv.estado));
  END IF;
  SELECT * INTO lv FROM public.bmg_levantamentos WHERE oportunidade_id = p_op;

  v_nivel := coalesce(lv.nivel, o.nivel);
  v_up := CASE v_nivel WHEN 'Luxury' THEN (c ->> 'upLuxury')::numeric / 100 WHEN 'Premium' THEN (c ->> 'upPremium')::numeric / 100 ELSE 0 END;

  -- S3 Limpeza: Σ área ÷ rácio do cenário × vezes por semana
  SELECT coalesce(sum(coalesce(z.area_m2, 0)
                      / coalesce(nullif(CASE coalesce(z.cenario, 1) WHEN 2 THEN (c ->> 'racio2')::numeric
                                                                    WHEN 3 THEN (c ->> 'racio3')::numeric
                                                                    ELSE (c ->> 'racio1')::numeric END, 0), 250)
                      * coalesce(z.vezes_semana, 0)), 0)
    INTO h_sem FROM public.bmg_lev_zonas z WHERE z.oportunidade_id = p_op;
  limp_p := h_sem * (c ->> 'semanasMes')::numeric * (c ->> 'eurHoraLimpeza')::numeric * (1 + v_up)
            * (1 + (c ->> 'supervisao')::numeric / 100);

  -- S2 Manutenção: BM24 (horas × €/h técnico) ou subcontrato (€ por visita)
  FOR r IN SELECT * FROM public.bmg_lev_sistemas s WHERE s.oportunidade_id = p_op AND s.existe = 'sim' LOOP
    IF r.executa = 'subcontrato' THEN
      ms := ms + coalesce(r.unidades, 0) * coalesce(r.visitas_ano, 0) * coalesce(r.euro_visita, 0) / 12;
    ELSE
      mp := mp + coalesce(r.unidades, 0) * coalesce(r.visitas_ano, 0) * coalesce(r.horas_visita, 0)
                 * (c ->> 'taxaTecnico')::numeric * (1 + v_up) / 12;
      hv := hv + coalesce(r.unidades, 0) * coalesce(r.visitas_ano, 0) * coalesce(r.horas_visita, 0);
    END IF;
  END LOOP;

  -- S1 FM: Σ vezes por ano × horas × €/h gestor ÷ 12
  SELECT coalesce(sum(coalesce(t.vezes_ano, 0) * coalesce(t.horas, 0)), 0) INTO hfm
    FROM public.bmg_lev_fm_tarefas t WHERE t.oportunidade_id = p_op;
  fm_p := hfm * (c ->> 'taxaGestor')::numeric * (1 + v_up) / 12;

  -- S4 Concierge: postos × h/dia × dias × semanas × (1 + folgas) × €/h; segurança noturna subcontratada
  hc := coalesce(lv.conc_postos, 0) * coalesce(lv.conc_horas_dia, 0) * coalesce(lv.conc_dias_semana, 0)
        * (c ->> 'semanasMes')::numeric * (1 + (c ->> 'coberturaFolgas')::numeric / 100);
  conc_p := hc * (c ->> 'taxaConcierge')::numeric * (1 + v_up);
  IF lv.conc_seguranca_noturna IS TRUE THEN conc_s := (c ->> 'segNoturnaMes')::numeric; END IF;

  sp := jsonb_build_object('S1', fm_p, 'S2', mp, 'S3', limp_p, 'S4', conc_p);
  ss_s := jsonb_build_object('S1', 0, 'S2', ms, 'S3', 0, 'S4', conc_s);

  FOREACH e IN ARRAY ARRAY['S1', 'S3', 'S2', 'S4'] LOOP
    IF e = 'S1' OR e = ANY (o.servicos) THEN
      servicos_out := servicos_out || jsonb_build_object(
        'codigo', e, 'nome', k_nome ->> e,
        'base', CASE e WHEN 'S1' THEN round(hfm)::text || ' h/ano de gestão'
                       WHEN 'S3' THEN replace(round(h_sem, 1)::text, '.', ',') || ' h/semana'
                       WHEN 'S2' THEN round(hv)::text || ' h/ano BM24'
                       ELSE round(hc)::text || ' h/mês com cobertura' END,
        'custo_proprio', round((sp ->> e)::numeric, 2), 'subcontratos', round((ss_s ->> e)::numeric, 2));
    END IF;
  END LOOP;

  -- serviços pedidos pela lead, pela ordem do protótipo (PK_SERV = Limpeza, Manutenção, Concierge)
  ints := ARRAY(SELECT x FROM unnest(ARRAY['S3', 'S2', 'S4']) WITH ORDINALITY AS t(x, ord) WHERE x = ANY (o.servicos) ORDER BY ord);

  FOREACH n IN ARRAY ARRAY['Good', 'Better', 'Best'] LOOP
    v_ajuste := o.pacotes_ajuste -> n;
    SELECT * INTO d FROM public.bmg_pacote_def WHERE versao_id = v_versao AND nivel = n;
    IF v_ajuste IS NOT NULL AND jsonb_typeof(v_ajuste) = 'array' THEN
      ss := ARRAY(SELECT x FROM unnest(ARRAY['S3', 'S2', 'S4']) WITH ORDINALITY AS t(x, ord)
                   WHERE v_ajuste ? x ORDER BY ord);
    ELSIF d.modo = 'escolhida' THEN
      ss := ARRAY(SELECT x FROM unnest(ints) WITH ORDINALITY AS t(x, ord) WHERE x = ANY (d.servicos) ORDER BY ord);
    ELSE
      ss := ints[1:CASE n WHEN 'Good' THEN 1 WHEN 'Better' THEN 2 ELSE 99 END];
    END IF;
    ss := ARRAY['S1'] || coalesce(ss, '{}'::text[]);

    SELECT coalesce(sum((sp ->> x)::numeric), 0), coalesce(sum((ss_s ->> x)::numeric), 0) INTO v_p, v_s FROM unnest(ss) x;
    v_m := least(greatest(CASE n WHEN 'Good' THEN o.margem_good WHEN 'Better' THEN o.margem_better ELSE o.margem_best END, 0), 80) / 100;
    v_base := (CASE WHEN v_m < 1 THEN v_p / (1 - v_m) ELSE v_p END) + v_s / (1 - (c ->> 'margemSub')::numeric / 100);
    v_desc := CASE WHEN cardinality(ss) >= 3 THEN (c ->> 'desc3')::numeric / 100
                   WHEN cardinality(ss) = 2 THEN (c ->> 'desc2')::numeric / 100 ELSE 0 END;
    v_preco := v_base * (1 - v_desc);
    v_ef := CASE WHEN v_preco > 0 THEN (v_preco - v_p - v_s) / v_preco ELSE 0 END;
    v_cor := CASE WHEN v_preco <= 0 THEN 'neutro'
                  WHEN v_ef >= (c ->> 'margemAlvo')::numeric / 100 THEN 'verde'
                  WHEN v_ef >= (c ->> 'piso')::numeric / 100 THEN 'amarelo'
                  ELSE 'vermelho' END;
    SELECT * INTO v_aut FROM public.bmg_op_autorizacoes a
     WHERE a.oportunidade_id = p_op AND a.nivel = n
       AND a.margem_pct = CASE n WHEN 'Good' THEN o.margem_good WHEN 'Better' THEN o.margem_better ELSE o.margem_best END;
    v_autorizado := v_cor <> 'verde' AND v_aut.oportunidade_id IS NOT NULL AND v_preco > 0;
    v_verde := v_preco > 0 AND (v_cor = 'verde' OR v_autorizado);

    pacotes := pacotes || jsonb_build_object(
      'nivel', n, 'nome', coalesce(d.nome, n), 'descricao', d.descricao, 'modo', coalesce(d.modo, 'automatica'),
      'ajustado', v_ajuste IS NOT NULL AND jsonb_typeof(v_ajuste) = 'array',
      'servicos', to_jsonb(ss),
      'custo_proprio', round(v_p, 2), 'subcontratos', round(v_s, 2),
      'margem_pct', CASE n WHEN 'Good' THEN o.margem_good WHEN 'Better' THEN o.margem_better ELSE o.margem_best END,
      'desconto_pct', round(v_desc * 100, 2),
      'preco_mensal', round(v_preco, 2), 'preco_anual', round(v_preco * 12, 2),
      'margem_efetiva', round(v_ef, 4), 'cor', v_cor,
      'autorizado', v_autorizado,
      'autorizacao', CASE WHEN v_aut.oportunidade_id IS NULL THEN NULL
                          ELSE jsonb_build_object('por_nome', v_aut.autorizado_por_nome, 'em', v_aut.autorizado_em,
                                                  'margem_pct', v_aut.margem_pct) END,
      'precisa_autorizacao', v_preco > 0 AND v_cor IN ('amarelo', 'vermelho'),
      'abaixo_piso', v_cor = 'vermelho',
      'verde', v_verde);
  END LOOP;

  -- contratos previstos: o preço do pacote escolhido repartido pelo peso de cada serviço (o resto dos cêntimos vai para o FM)
  SELECT x INTO v_esc FROM jsonb_array_elements(pacotes) x WHERE x ->> 'nivel' = o.pacote_escolhido;
  SELECT coalesce(sum((sp ->> s)::numeric + (ss_s ->> s)::numeric), 0) INTO v_tot
    FROM jsonb_array_elements_text(v_esc -> 'servicos') s;
  IF v_tot > 0 AND (v_esc ->> 'preco_mensal')::numeric > 0 THEN
    v_soma := 0;
    FOR e IN SELECT s FROM jsonb_array_elements_text(v_esc -> 'servicos') s LOOP
      v_val := round((v_esc ->> 'preco_mensal')::numeric * ((sp ->> e)::numeric + (ss_s ->> e)::numeric) / v_tot, 2);
      v_soma := v_soma + v_val;
      v_org_s := public.bmg_op_org_servico(o.organization_id, e);
      previstos := previstos || jsonb_build_object(
        'servico_codigo', e, 'servico_nome', k_nome ->> e, 'organization_id', v_org_s, 'empresa', public.bmg_nome_curto(v_org_s),
        'valor_mensal', v_val, 'sla_urgente_h', (k_sla -> e ->> 0)::integer, 'sla_normal_h', (k_sla -> e ->> 1)::integer);
    END LOOP;
    -- acerto dos cêntimos no S1
    previstos := (SELECT jsonb_agg(CASE WHEN x ->> 'servico_codigo' = 'S1'
                                        THEN jsonb_set(x, '{valor_mensal}', to_jsonb((x ->> 'valor_mensal')::numeric
                                                                                     + (v_esc ->> 'preco_mensal')::numeric - v_soma))
                                        ELSE x END ORDER BY ord)
                    FROM jsonb_array_elements(previstos) WITH ORDINALITY AS t(x, ord));
  END IF;

  RETURN jsonb_build_object(
    'disponivel', true, 'motivo', NULL,
    'metodo', jsonb_build_object('versao_id', vv.id, 'versao', vv.versao, 'estado', vv.estado, 'validada', vv.estado = 'validada',
                                 'demo', vv.demo),
    'aviso_valores_exemplo', vv.estado <> 'validada',
    'nivel', v_nivel, 'uplift_pct', round(v_up * 100, 2),
    'parametros', jsonb_build_object('margemAlvo', c -> 'margemAlvo', 'piso', c -> 'piso', 'margemSub', c -> 'margemSub',
                                     'racio1', c -> 'racio1', 'racio2', c -> 'racio2', 'racio3', c -> 'racio3',
                                     'eurHoraLimpeza', c -> 'eurHoraLimpeza', 'supervisao', c -> 'supervisao',
                                     'semanasMes', c -> 'semanasMes', 'coberturaFolgas', c -> 'coberturaFolgas'),
    'servicos', servicos_out,
    'pacotes', pacotes,
    'escolhido', o.pacote_escolhido,
    'preco_escolhido', v_esc -> 'preco_mensal',
    'controlo_verde', coalesce((v_esc ->> 'verde')::boolean, false),
    'contratos_previstos', previstos,
    'calculado_em', now());
END;
$function$;

-- Tira os custos e a margem efetiva de um cálculo, para quem não tem bmg.custos.ver nem bmg.metodo.ver.
CREATE FUNCTION public.bmg_op_calc_publico(p_calc jsonb, p_ve_custos boolean)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  SELECT CASE WHEN p_ve_custos OR p_calc IS NULL OR NOT coalesce((p_calc ->> 'disponivel')::boolean, false) THEN p_calc
    ELSE (p_calc - 'parametros')
         || jsonb_build_object(
              'servicos', (SELECT coalesce(jsonb_agg(x - 'custo_proprio' - 'subcontratos'), '[]'::jsonb)
                             FROM jsonb_array_elements(p_calc -> 'servicos') x),
              'pacotes', (SELECT coalesce(jsonb_agg(x - 'custo_proprio' - 'subcontratos' - 'margem_efetiva'), '[]'::jsonb)
                            FROM jsonb_array_elements(p_calc -> 'pacotes') x),
              'custos_ocultos', true)
    END
$function$;

CREATE FUNCTION public.bmg_op_proposta_atual(p_op uuid)
RETURNS public.bmg_op_propostas LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT * FROM public.bmg_op_propostas WHERE oportunidade_id = p_op AND estado <> 'substituida' LIMIT 1
$function$;

-- Lead aberta e (p_orcamento) sem proposta apresentada: a ficha e o orçamento só mudam assim.
CREATE FUNCTION public.bmg_op_exigir_aberta(p_op public.bmg_oportunidades, p_orcamento boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF p_op.resultado IS NOT NULL THEN
    RAISE EXCEPTION 'BMG054: A lead está fechada (%): reabra-a primeiro.', p_op.resultado USING ERRCODE = '23514';
  END IF;
  IF p_orcamento AND EXISTS (SELECT 1 FROM public.bmg_op_propostas p WHERE p.oportunidade_id = p_op.id AND p.estado = 'apresentada') THEN
    RAISE EXCEPTION 'BMG055: A proposta já foi apresentada: para mudar a ficha ou o orçamento, recue a lead para «Proposta».'
      USING ERRCODE = '23514';
  END IF;
END;
$function$;

-- Gates para a lead CHEGAR à etapa de índice p_alvo (bloqueiosPara do protótipo): [{codigo, titulo, texto, separador}].
CREATE FUNCTION public.bmg_op_bloqueios(p_op uuid, p_alvo integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  b jsonb := '[]'::jsonb;
  v_icp text; v_sql text;
  v_ficha jsonb;
  v_calc jsonb;
  v_pr public.bmg_op_propostas%ROWTYPE;
  v_falta text;
BEGIN
  SELECT * INTO o FROM public.bmg_oportunidades WHERE id = p_op;
  v_icp := public.bmg_op_checklist_estado(p_op, 'icp');
  v_sql := public.bmg_op_checklist_estado(p_op, 'sql');
  IF p_alvo >= 1 AND v_icp <> 'ok' THEN
    b := b || jsonb_build_object('codigo', 'icp', 'titulo', 'Filtro ICP', 'separador', 'qualificacao',
      'texto', 'As cinco perguntas do filtro ICP têm de ser «sim» para a lead passar a MQL.'
               || CASE WHEN v_icp = 'falha' THEN ' Há respostas «não»: classifique como Não qualificada, com motivo, e dê sempre resposta à lead.' ELSE '' END);
  END IF;
  IF p_alvo >= 3 AND v_sql <> 'ok' THEN
    SELECT string_agg(lower(d.texto), '; ' ORDER BY d.ordem) INTO v_falta FROM public.bmg_checklist_def d
     WHERE d.tipo = 'sql' AND NOT EXISTS (SELECT 1 FROM public.bmg_op_checklist c WHERE c.oportunidade_id = p_op AND c.tipo = 'sql'
                                                                                    AND c.chave = d.chave AND c.resposta = 'sim');
    b := b || jsonb_build_object('codigo', 'sql', 'titulo', 'Critérios SQL na R1', 'separador', 'qualificacao',
      'texto', 'Faltam critérios SQL (' || coalesce(v_falta, '') || '). Sem os cinco, a lead fica MQL em nutrição.');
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
  IF p_alvo >= 6 AND (nullif(btrim(o.diag_problemas), '') IS NULL OR nullif(btrim(o.diag_solucao), '') IS NULL
                      OR nullif(btrim(o.diag_resultado), '') IS NULL) THEN
    b := b || jsonb_build_object('codigo', 'diagnostico', 'titulo', 'Diagnóstico', 'separador', 'diagnostico',
      'texto', 'Preencha problemas, solução e resultado: alimentam o diapositivo 04 da proposta.');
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
  RETURN b;
END;
$function$;

-- Cartão da lead (lista/kanban). Preço: o congelado na proposta apresentada; senão o vivo a partir de «Orçamento».
CREATE FUNCTION public.bmg_op_card_json(p_op uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  v_idx integer;
  v_pr public.bmg_op_propostas%ROWTYPE;
  v_preco numeric;
  v_calc jsonb;
  v_dn integer;
  v_ficha jsonb;
BEGIN
  SELECT * INTO o FROM public.bmg_oportunidades WHERE id = p_op;
  v_idx := public.bmg_op_idx(o.etapa);
  v_pr := public.bmg_op_proposta_atual(p_op);
  IF v_pr.estado = 'apresentada' THEN
    SELECT preco_mensal INTO v_preco FROM public.bmg_op_orcamentos WHERE id = v_pr.orcamento_id;
    v_dn := public.bmg_hoje() - v_pr.apresentada_em;
  ELSIF v_idx >= 6 THEN
    v_calc := public.bmg_op_calcular(p_op);
    IF coalesce((v_calc ->> 'disponivel')::boolean, false) THEN v_preco := (v_calc ->> 'preco_escolhido')::numeric; END IF;
  END IF;
  v_ficha := public.bmg_op_ficha_itens(p_op);
  RETURN jsonb_build_object(
    'id', o.id, 'numero', o.numero, 'nome', o.nome, 'organization_id', o.organization_id,
    'nicho', o.nicho, 'direcao', o.direcao, 'origem', o.origem, 'contacto_nome', o.contacto_nome, 'decisor_cargo', o.decisor_cargo,
    'zona', o.zona, 'localizacao', o.localizacao, 'servicos', to_jsonb(ARRAY['S1'] || o.servicos),
    'etapa', o.etapa, 'etapa_idx', v_idx, 'coluna', coalesce(o.resultado, o.etapa), 'etapa_desde', o.etapa_desde,
    'classificacao', o.classificacao, 'resultado', o.resultado, 'fechada_em', o.fechada_em,
    'responsavel_pessoa_id', o.responsavel_pessoa_id,
    'responsavel_nome', (SELECT coalesce(nullif(btrim(p.nome_completo), ''), p.primeiro_nome) FROM public.pessoas p WHERE p.id = o.responsavel_pessoa_id),
    'proxima_acao', o.proxima_acao,
    'gates', jsonb_build_object('icp', public.bmg_op_checklist_estado(p_op, 'icp'), 'sql', public.bmg_op_checklist_estado(p_op, 'sql'),
                                'ficha', (v_ficha ->> 'pct')::integer = 100),
    'ficha_pct', (v_ficha ->> 'pct')::integer,
    'preco_mensal', round(v_preco, 2),
    'proposta_apresentada_em', CASE WHEN v_pr.estado = 'apresentada' THEN v_pr.apresentada_em END,
    'd_mais', v_dn, 'valida_ate', CASE WHEN v_pr.estado = 'apresentada' THEN v_pr.valida_ate END,
    'alerta_d30', v_dn IS NOT NULL AND v_dn >= 30 AND o.resultado IS NULL,
    'reativacoes', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'meses', r.meses, 'data', r.data, 'feita_em', r.feita_em)
                                              ORDER BY r.meses), '[]'::jsonb)
                      FROM public.bmg_op_reativacoes r WHERE r.oportunidade_id = p_op AND o.resultado = 'reativavel'),
    'fecho_fase', o.fecho_fase, 'fecho_concorrente', o.fecho_concorrente,
    'edificio_id', o.edificio_id, 'demo', o.demo);
END;
$function$;

-- ==============================================================================
-- 5. RPC de escrita
-- ==============================================================================
-- Criar (sem id: organization_id, nome e contacto_nome obrigatórios) ou alterar (com id: só as chaves presentes).
-- Não aceita etapa/classificacao/resultado (só pelas RPC da jornada). A visita só se marca com os 5 critérios SQL.
CREATE FUNCTION public.bmg_guardar_lead(p_dados jsonb)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_org uuid;
  o public.bmg_oportunidades%ROWTYPE;
  v_ano integer := extract(year FROM public.bmg_hoje())::integer;
  v_serv text[];
  v_c text;
  k text;
  v_livres constant text[] := ARRAY['notas', 'proxima_acao', 'responsavel_pessoa_id'];
  v_orc constant text[] := ARRAY['servicos', 'nivel'];
BEGIN
  IF jsonb_typeof(p) <> 'object' THEN RAISE EXCEPTION 'BMG005: p_dados tem de ser um objeto.' USING ERRCODE = '22023'; END IF;
  FOREACH k IN ARRAY ARRAY['etapa', 'classificacao', 'resultado', 'numero', 'organization_id_novo', 'edificio_id', 'fechada_em', 'demo'] LOOP
    IF p ? k AND NOT (k = 'organization_id_novo') THEN
      RAISE EXCEPTION 'BMG005: % não se altera aqui (só pelas ações da jornada).', k USING ERRCODE = '22023';
    END IF;
  END LOOP;

  IF v_id IS NULL THEN
    v_org := nullif(p ->> 'organization_id', '')::uuid;
    PERFORM public.bmg_exigir('bmg.comercial.editar', v_org, 'criar leads');
    IF NOT public.org_modulo_ativo(v_org, 'bmg_comercial')
       OR NOT EXISTS (SELECT 1 FROM public.org_perfil op WHERE op.organization_id = v_org AND op.tipo_negocio = 'gestao_fm') THEN
      RAISE EXCEPTION 'BMG003: As leads de edifícios são da BMGest (módulo Comercial).' USING ERRCODE = '42501';
    END IF;
    IF nullif(btrim(p ->> 'nome'), '') IS NULL THEN RAISE EXCEPTION 'BMG005: nome (empresa ou edifício) é obrigatório.' USING ERRCODE = '22023'; END IF;
    IF nullif(btrim(p ->> 'contacto_nome'), '') IS NULL THEN RAISE EXCEPTION 'BMG005: contacto_nome é obrigatório.' USING ERRCODE = '22023'; END IF;
    INSERT INTO public.bmg_oportunidades (organization_id, numero, nome, contacto_nome, proxima_acao, created_by, updated_by)
    VALUES (v_org, 'LD-' || v_ano || '-' || lpad(public.bmg_proximo_numero(v_org, 'LD', v_ano)::text, 4, '0'),
            btrim(p ->> 'nome'), btrim(p ->> 'contacto_nome'), public.bmg_hoje() + 1, auth.uid(), auth.uid())
    RETURNING * INTO o;
    v_id := o.id;
    PERFORM public.bmg_op_hist(v_id, 'criada', 'Lead criada. Responda-lhe sempre, mesmo que não avance.', NULL, 'entrada');
  ELSE
    o := public.bmg_op_obter(v_id, 'bmg.comercial.editar', 'alterar leads');
    IF o.resultado IS NOT NULL THEN
      FOR k IN SELECT jsonb_object_keys(p) LOOP
        IF k <> 'id' AND NOT (k = ANY (v_livres)) THEN
          RAISE EXCEPTION 'BMG054: A lead está fechada (%): só se alteram notas, próxima ação e responsável.', o.resultado USING ERRCODE = '23514';
        END IF;
      END LOOP;
    END IF;
    IF (p ? 'servicos' OR p ? 'nivel') THEN PERFORM public.bmg_op_exigir_aberta(o, true); END IF;
    IF p ? 'nome' AND nullif(btrim(p ->> 'nome'), '') IS NULL THEN RAISE EXCEPTION 'BMG005: nome é obrigatório.' USING ERRCODE = '22023'; END IF;
    IF p ? 'contacto_nome' AND nullif(btrim(p ->> 'contacto_nome'), '') IS NULL THEN
      RAISE EXCEPTION 'BMG005: contacto_nome é obrigatório.' USING ERRCODE = '22023';
    END IF;
  END IF;

  IF p ? 'responsavel_pessoa_id' AND nullif(p ->> 'responsavel_pessoa_id', '') IS NOT NULL
     AND NOT public.bmg_pessoa_ativa((p ->> 'responsavel_pessoa_id')::uuid, o.organization_id) THEN
    RAISE EXCEPTION 'BMG014: O comercial responsável tem de ser uma pessoa ativa da empresa.' USING ERRCODE = '23514';
  END IF;
  IF p ? 'servicos' THEN
    IF jsonb_typeof(p -> 'servicos') <> 'array' THEN RAISE EXCEPTION 'BMG005: servicos tem de ser uma lista.' USING ERRCODE = '22023'; END IF;
    v_serv := ARRAY(SELECT DISTINCT x FROM jsonb_array_elements_text(p -> 'servicos') x WHERE x <> 'S1' ORDER BY x);
    IF NOT (v_serv <@ ARRAY['S2', 'S3', 'S4']::text[]) THEN
      RAISE EXCEPTION 'BMG005: serviços: só S2, S3 e S4 (o S1 Facility Management está sempre incluído).' USING ERRCODE = '22023';
    END IF;
  END IF;
  IF p ? 'visita_em' AND nullif(p ->> 'visita_em', '') IS NOT NULL
     AND (p ->> 'visita_em')::date IS DISTINCT FROM o.visita_em
     AND public.bmg_op_checklist_estado(v_id, 'sql') <> 'ok' THEN
    RAISE EXCEPTION 'BMG058: A visita de levantamento só se agenda com os cinco critérios SQL a «sim».' USING ERRCODE = '23514';
  END IF;
  IF p ? 'visita_em' AND nullif(p ->> 'visita_em', '') IS NULL AND o.visita_em IS NOT NULL THEN
    PERFORM public.bmg_op_exigir_aberta(o, true);
  END IF;

  UPDATE public.bmg_oportunidades x SET
    nome              = CASE WHEN p ? 'nome'              THEN btrim(p ->> 'nome') ELSE x.nome END,
    contacto_nome     = CASE WHEN p ? 'contacto_nome'     THEN btrim(p ->> 'contacto_nome') ELSE x.contacto_nome END,
    contacto_funcao   = CASE WHEN p ? 'contacto_funcao'   THEN nullif(btrim(p ->> 'contacto_funcao'), '') ELSE x.contacto_funcao END,
    telefone          = CASE WHEN p ? 'telefone'          THEN nullif(btrim(p ->> 'telefone'), '') ELSE x.telefone END,
    email             = CASE WHEN p ? 'email'             THEN nullif(btrim(p ->> 'email'), '') ELSE x.email END,
    origem            = CASE WHEN p ? 'origem'            THEN nullif(btrim(p ->> 'origem'), '') ELSE x.origem END,
    direcao           = CASE WHEN p ? 'direcao'           THEN coalesce(lower(nullif(p ->> 'direcao', '')), 'inbound') ELSE x.direcao END,
    decisor_cargo     = CASE WHEN p ? 'decisor_cargo'     THEN nullif(btrim(p ->> 'decisor_cargo'), '') ELSE x.decisor_cargo END,
    nicho             = CASE WHEN p ? 'nicho'             THEN nullif(btrim(p ->> 'nicho'), '') ELSE x.nicho END,
    modelo            = CASE WHEN p ? 'modelo'            THEN coalesce(nullif(p ->> 'modelo', ''), 'corporate') ELSE x.modelo END,
    localizacao       = CASE WHEN p ? 'localizacao'       THEN nullif(btrim(p ->> 'localizacao'), '') ELSE x.localizacao END,
    zona              = CASE WHEN p ? 'zona'              THEN nullif(btrim(p ->> 'zona'), '') ELSE x.zona END,
    lat               = CASE WHEN p ? 'lat'               THEN nullif(p ->> 'lat', '')::numeric ELSE x.lat END,
    lng               = CASE WHEN p ? 'lng'               THEN nullif(p ->> 'lng', '')::numeric ELSE x.lng END,
    pisos             = CASE WHEN p ? 'pisos'             THEN coalesce(nullif(p ->> 'pisos', '')::smallint, 0) ELSE x.pisos END,
    caves             = CASE WHEN p ? 'caves'             THEN coalesce(nullif(p ->> 'caves', '')::smallint, 0) ELSE x.caves END,
    fracoes_por_piso  = CASE WHEN p ? 'fracoes_por_piso'  THEN coalesce(nullif(p ->> 'fracoes_por_piso', '')::smallint, 2) ELSE x.fracoes_por_piso END,
    estilo            = CASE WHEN p ? 'estilo'            THEN coalesce(nullif(p ->> 'estilo', ''), 'moderno') ELSE x.estilo END,
    nivel             = CASE WHEN p ? 'nivel'             THEN coalesce(nullif(p ->> 'nivel', ''), 'Standard') ELSE x.nivel END,
    servicos          = CASE WHEN p ? 'servicos'          THEN v_serv ELSE x.servicos END,
    responsavel_pessoa_id = CASE WHEN p ? 'responsavel_pessoa_id' THEN nullif(p ->> 'responsavel_pessoa_id', '')::uuid ELSE x.responsavel_pessoa_id END,
    proxima_acao      = CASE WHEN p ? 'proxima_acao'      THEN nullif(p ->> 'proxima_acao', '')::date ELSE x.proxima_acao END,
    r1_em             = CASE WHEN p ? 'r1_em'             THEN nullif(p ->> 'r1_em', '')::date ELSE x.r1_em END,
    visita_em         = CASE WHEN p ? 'visita_em'         THEN nullif(p ->> 'visita_em', '')::date ELSE x.visita_em END,
    motivo_classificacao = CASE WHEN p ? 'motivo_classificacao' THEN nullif(btrim(p ->> 'motivo_classificacao'), '') ELSE x.motivo_classificacao END,
    diag_problemas    = CASE WHEN p ? 'diag_problemas'    THEN nullif(btrim(p ->> 'diag_problemas'), '') ELSE x.diag_problemas END,
    diag_solucao      = CASE WHEN p ? 'diag_solucao'      THEN nullif(btrim(p ->> 'diag_solucao'), '') ELSE x.diag_solucao END,
    diag_resultado    = CASE WHEN p ? 'diag_resultado'    THEN nullif(btrim(p ->> 'diag_resultado'), '') ELSE x.diag_resultado END,
    notas             = CASE WHEN p ? 'notas'             THEN nullif(p ->> 'notas', '') ELSE x.notas END,
    updated_by        = auth.uid()
  WHERE x.id = v_id;
  RETURN v_id;
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22007', '22008', '22001', '23503', '23505') THEN RAISE; END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
  RETURN NULL;
END;
$function$;

-- Respostas do filtro ICP ('icp') ou dos critérios SQL ('sql'): p_respostas = {chave: 'sim' | 'nao' | null}.
CREATE FUNCTION public.bmg_responder_checklist(p_id uuid, p_tipo text, p_respostas jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  r record;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.editar', 'qualificar leads');
  PERFORM public.bmg_op_exigir_aberta(o, false);
  IF p_tipo IS NULL OR p_tipo NOT IN ('icp', 'sql') THEN RAISE EXCEPTION 'BMG005: p_tipo inválido (icp ou sql).' USING ERRCODE = '22023'; END IF;
  IF p_respostas IS NULL OR jsonb_typeof(p_respostas) <> 'object' THEN
    RAISE EXCEPTION 'BMG005: p_respostas tem de ser um objeto {chave: sim|nao|null}.' USING ERRCODE = '22023';
  END IF;
  FOR r IN SELECT * FROM jsonb_each(p_respostas) LOOP
    IF NOT EXISTS (SELECT 1 FROM public.bmg_checklist_def d WHERE d.tipo = p_tipo AND d.chave = r.key) THEN
      RAISE EXCEPTION 'BMG005: pergunta desconhecida: %.', r.key USING ERRCODE = '22023';
    END IF;
    IF jsonb_typeof(r.value) = 'null' OR r.value #>> '{}' = '' THEN
      DELETE FROM public.bmg_op_checklist WHERE oportunidade_id = o.id AND tipo = p_tipo AND chave = r.key;
    ELSIF r.value #>> '{}' IN ('sim', 'nao') THEN
      INSERT INTO public.bmg_op_checklist AS c (oportunidade_id, organization_id, tipo, chave, resposta, por, demo)
      VALUES (o.id, o.organization_id, p_tipo, r.key, r.value #>> '{}', auth.uid(), o.demo)
      ON CONFLICT (oportunidade_id, tipo, chave) DO UPDATE SET resposta = EXCLUDED.resposta, respondida_em = now(), por = EXCLUDED.por;
    ELSE
      RAISE EXCEPTION 'BMG005: resposta inválida (sim, nao ou null).' USING ERRCODE = '22023';
    END IF;
  END LOOP;
  PERFORM public.bmg_op_hist(o.id, 'checklist', CASE p_tipo WHEN 'icp' THEN 'Filtro ICP' ELSE 'Critérios SQL' END || ' atualizado');
  RETURN jsonb_build_object('icp', public.bmg_op_checklist_estado(o.id, 'icp'), 'sql', public.bmg_op_checklist_estado(o.id, 'sql'));
END;
$function$;

-- Não qualificada: só com algum «não» no ICP e com motivo. A lead fica em Entrada.
CREATE FUNCTION public.bmg_nao_qualificar(p_id uuid, p_motivo text)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.editar', 'qualificar leads');
  PERFORM public.bmg_op_exigir_aberta(o, false);
  IF nullif(btrim(p_motivo), '') IS NULL THEN
    RAISE EXCEPTION 'BMG005: O motivo é obrigatório para classificar como Não qualificada.' USING ERRCODE = '22023';
  END IF;
  IF public.bmg_op_checklist_estado(o.id, 'icp') <> 'falha' THEN
    RAISE EXCEPTION 'BMG056: Só se classifica como Não qualificada com alguma resposta «não» no filtro ICP.' USING ERRCODE = '23514';
  END IF;
  UPDATE public.bmg_oportunidades SET classificacao = 'nao_qualificada', motivo_classificacao = left(btrim(p_motivo), 2000),
         etapa = 'entrada', etapa_desde = CASE WHEN etapa = 'entrada' THEN etapa_desde ELSE now() END, updated_by = auth.uid()
   WHERE id = o.id;
  PERFORM public.bmg_op_hist(o.id, 'classificacao', 'Classificada como Não qualificada: ' || btrim(p_motivo), o.etapa, 'entrada');
END;
$function$;

-- Avança UM passo (nunca salta). Com gates por cumprir não muda nada e devolve-os: {ok, etapa, bloqueios:[…]}.
CREATE FUNCTION public.bmg_avancar_lead(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  v_idx integer;
  v_alvo text;
  b jsonb;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.editar', 'avançar leads');
  PERFORM public.bmg_op_exigir_aberta(o, false);
  v_idx := public.bmg_op_idx(o.etapa);
  IF v_idx >= 10 THEN
    RAISE EXCEPTION 'BMG057: A lead já está em Fecho: feche-a como Ganha, Perdida ou Reativável.' USING ERRCODE = '23514';
  END IF;
  v_alvo := (public.bmg_op_etapas())[v_idx + 2];
  b := public.bmg_op_bloqueios(o.id, v_idx + 1);
  IF jsonb_array_length(b) > 0 THEN
    RETURN jsonb_build_object('ok', false, 'etapa', o.etapa, 'alvo', v_alvo, 'bloqueios', b);
  END IF;
  UPDATE public.bmg_oportunidades
     SET etapa = v_alvo, etapa_desde = now(),
         classificacao = CASE WHEN v_idx + 1 >= 3 THEN 'sql'
                              WHEN v_idx + 1 >= 1 AND classificacao IS DISTINCT FROM 'sql' THEN 'mql' ELSE classificacao END,
         updated_by = auth.uid()
   WHERE id = o.id;
  PERFORM public.bmg_op_hist(o.id, 'etapa', 'Lead em «' || v_alvo || '»', o.etapa, v_alvo);
  RETURN jsonb_build_object('ok', true, 'etapa', v_alvo, 'alvo', v_alvo, 'bloqueios', '[]'::jsonb);
END;
$function$;

-- Recua UM passo (sem gates). Abaixo de R2, uma proposta apresentada passa a substituída (a ficha e o orçamento desbloqueiam).
CREATE FUNCTION public.bmg_recuar_lead(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  v_idx integer;
  v_alvo text;
  v_pr public.bmg_op_propostas%ROWTYPE;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.editar', 'recuar leads');
  PERFORM public.bmg_op_exigir_aberta(o, false);
  v_idx := public.bmg_op_idx(o.etapa);
  IF v_idx <= 0 THEN RAISE EXCEPTION 'BMG057: A lead já está em Entrada.' USING ERRCODE = '23514'; END IF;
  v_alvo := (public.bmg_op_etapas())[v_idx];
  v_pr := public.bmg_op_proposta_atual(o.id);
  IF v_idx - 1 < 8 AND v_pr.estado = 'apresentada' THEN
    UPDATE public.bmg_op_propostas SET estado = 'substituida', substituida_em = now(), updated_by = auth.uid() WHERE id = v_pr.id;
    INSERT INTO public.bmg_op_propostas (oportunidade_id, organization_id, versao, slides, r2_em, demo, created_by, updated_by)
    VALUES (o.id, o.organization_id, v_pr.versao + 1, v_pr.slides, NULL, o.demo, auth.uid(), auth.uid());
    PERFORM public.bmg_op_hist(o.id, 'proposta', 'Proposta v' || v_pr.versao || ' substituída: a lead voltou a «' || v_alvo || '»');
  END IF;
  UPDATE public.bmg_oportunidades SET etapa = v_alvo, etapa_desde = now(), updated_by = auth.uid() WHERE id = o.id;
  PERFORM public.bmg_op_hist(o.id, 'etapa', 'Lead de volta a «' || v_alvo || '»', o.etapa, v_alvo);
  RETURN jsonb_build_object('ok', true, 'etapa', v_alvo);
END;
$function$;

-- Ficha de levantamento. Cada parte presente em p_ficha substitui a anterior: oper{…}, fm_reporting, conc{…}, trans{…},
-- zonas[…], fm_tarefas[…], sistemas[…], fotos[…] (ver f2-desenho-bd.md). Devolve {itens, pct, em_falta}.
CREATE FUNCTION public.bmg_guardar_levantamento(p_id uuid, p_ficha jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  f jsonb := coalesce(p_ficha, '{}'::jsonb);
  op jsonb; cc jsonb; tr jsonb;
  e jsonb;
  v_k integer;
  v_c text;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.editar', 'preencher a ficha de levantamento');
  PERFORM public.bmg_op_exigir_aberta(o, true);
  IF jsonb_typeof(f) <> 'object' THEN RAISE EXCEPTION 'BMG005: p_ficha tem de ser um objeto.' USING ERRCODE = '22023'; END IF;

  INSERT INTO public.bmg_levantamentos (oportunidade_id, organization_id, demo, updated_by)
  VALUES (o.id, o.organization_id, o.demo, auth.uid()) ON CONFLICT (oportunidade_id) DO NOTHING;

  op := coalesce(f -> 'oper', '{}'::jsonb);
  cc := coalesce(f -> 'conc', '{}'::jsonb);
  tr := coalesce(f -> 'trans', '{}'::jsonb);
  UPDATE public.bmg_levantamentos l SET
    utilizadores   = CASE WHEN op ? 'utilizadores' THEN nullif(op ->> 'utilizadores', '')::numeric::integer ELSE l.utilizadores END,
    dias_operacao  = CASE WHEN op ? 'dias'         THEN nullif(op ->> 'dias', '')::numeric::smallint ELSE l.dias_operacao END,
    wc             = CASE WHEN op ? 'wc'           THEN nullif(op ->> 'wc', '')::numeric::integer ELSE l.wc END,
    cestos         = CASE WHEN op ? 'cestos'       THEN nullif(op ->> 'cestos', '')::numeric::integer ELSE l.cestos END,
    contentores    = CASE WHEN op ? 'contentores'  THEN nullif(op ->> 'contentores', '')::numeric::integer ELSE l.contentores END,
    garagem_m2     = CASE WHEN op ? 'garagem_m2'   THEN nullif(op ->> 'garagem_m2', '')::numeric ELSE l.garagem_m2 END,
    alcatifa_m2    = CASE WHEN op ? 'alcatifa_m2'  THEN nullif(op ->> 'alcatifa_m2', '')::numeric ELSE l.alcatifa_m2 END,
    distancia_km   = CASE WHEN op ? 'distancia_km' THEN nullif(op ->> 'distancia_km', '')::numeric ELSE l.distancia_km END,
    fm_reporting   = CASE WHEN f ? 'fm_reporting'  THEN nullif(btrim(f ->> 'fm_reporting'), '') ELSE l.fm_reporting END,
    conc_postos    = CASE WHEN cc ? 'postos'       THEN nullif(cc ->> 'postos', '')::numeric::smallint ELSE l.conc_postos END,
    conc_horas_dia = CASE WHEN cc ? 'horas_dia'    THEN nullif(cc ->> 'horas_dia', '')::numeric ELSE l.conc_horas_dia END,
    conc_dias_semana = CASE WHEN cc ? 'dias_semana' THEN nullif(cc ->> 'dias_semana', '')::numeric::smallint ELSE l.conc_dias_semana END,
    conc_seguranca_noturna = CASE WHEN cc ? 'seguranca_noturna' THEN nullif(cc ->> 'seguranca_noturna', '')::boolean ELSE l.conc_seguranca_noturna END,
    nivel          = CASE WHEN tr ? 'nivel'        THEN nullif(tr ->> 'nivel', '') ELSE l.nivel END,
    janelas        = CASE WHEN tr ? 'janelas'      THEN nullif(btrim(tr ->> 'janelas'), '') ELSE l.janelas END,
    fronteira      = CASE WHEN tr ? 'fronteira'    THEN nullif(btrim(tr ->> 'fronteira'), '') ELSE l.fronteira END,
    updated_by     = auth.uid()
  WHERE l.oportunidade_id = o.id;

  IF f ? 'zonas' THEN
    IF jsonb_typeof(f -> 'zonas') <> 'array' THEN RAISE EXCEPTION 'BMG005: zonas tem de ser uma lista.' USING ERRCODE = '22023'; END IF;
    DELETE FROM public.bmg_lev_zonas WHERE oportunidade_id = o.id;
    v_k := 0;
    FOR e IN SELECT * FROM jsonb_array_elements(f -> 'zonas') LOOP
      v_k := v_k + 1;
      INSERT INTO public.bmg_lev_zonas (oportunidade_id, organization_id, ordem, zona, area_m2, cenario, vezes_semana, demo)
      VALUES (o.id, o.organization_id, v_k, nullif(btrim(e ->> 'zona'), ''), nullif(e ->> 'area_m2', '')::numeric,
              nullif(e ->> 'cenario', '')::numeric::smallint, nullif(e ->> 'vezes_semana', '')::numeric, o.demo);
    END LOOP;
  END IF;
  IF f ? 'fm_tarefas' THEN
    IF jsonb_typeof(f -> 'fm_tarefas') <> 'array' THEN RAISE EXCEPTION 'BMG005: fm_tarefas tem de ser uma lista.' USING ERRCODE = '22023'; END IF;
    DELETE FROM public.bmg_lev_fm_tarefas WHERE oportunidade_id = o.id;
    v_k := 0;
    FOR e IN SELECT * FROM jsonb_array_elements(f -> 'fm_tarefas') LOOP
      v_k := v_k + 1;
      INSERT INTO public.bmg_lev_fm_tarefas (oportunidade_id, organization_id, ordem, tarefa, vezes_ano, horas, demo)
      VALUES (o.id, o.organization_id, v_k, nullif(btrim(e ->> 'tarefa'), ''), nullif(e ->> 'vezes_ano', '')::numeric,
              nullif(e ->> 'horas', '')::numeric, o.demo);
    END LOOP;
  END IF;
  IF f ? 'sistemas' THEN
    IF jsonb_typeof(f -> 'sistemas') <> 'array' THEN RAISE EXCEPTION 'BMG005: sistemas tem de ser uma lista.' USING ERRCODE = '22023'; END IF;
    DELETE FROM public.bmg_lev_sistemas WHERE oportunidade_id = o.id;
    FOR e IN SELECT * FROM jsonb_array_elements(f -> 'sistemas') LOOP
      IF nullif(e ->> 'existe', '') IS NULL THEN CONTINUE; END IF;   -- por responder = sem linha
      INSERT INTO public.bmg_lev_sistemas (oportunidade_id, organization_id, sistema, existe, unidades, executa, visitas_ano,
                                           horas_visita, euro_visita, demo)
      VALUES (o.id, o.organization_id, e ->> 'sistema', lower(e ->> 'existe'), nullif(e ->> 'unidades', '')::numeric::integer,
              nullif(lower(e ->> 'executa'), ''), nullif(e ->> 'visitas_ano', '')::numeric::smallint,
              nullif(e ->> 'horas_visita', '')::numeric, nullif(e ->> 'euro_visita', '')::numeric, o.demo);
    END LOOP;
  END IF;
  IF f ? 'fotos' THEN
    IF jsonb_typeof(f -> 'fotos') <> 'array' THEN RAISE EXCEPTION 'BMG005: fotos tem de ser uma lista.' USING ERRCODE = '22023'; END IF;
    DELETE FROM public.bmg_lev_fotos WHERE oportunidade_id = o.id;
    v_k := 0;
    FOR e IN SELECT * FROM jsonb_array_elements(f -> 'fotos') LOOP
      v_k := v_k + 1;
      IF nullif(btrim(e ->> 'legenda'), '') IS NULL THEN
        RAISE EXCEPTION 'BMG005: cada fotografia precisa de legenda.' USING ERRCODE = '22023';
      END IF;
      INSERT INTO public.bmg_lev_fotos (oportunidade_id, organization_id, ordem, caminho, legenda, demo)
      VALUES (o.id, o.organization_id, v_k, nullif(btrim(e ->> 'caminho'), ''), btrim(e ->> 'legenda'), o.demo);
    END LOOP;
  END IF;
  PERFORM public.bmg_op_hist(o.id, 'levantamento', 'Ficha de levantamento atualizada');
  RETURN public.bmg_op_ficha_itens(o.id);
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22007', '22008', '22001', '23503', '23505') THEN RAISE; END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
  RETURN NULL;
END;
$function$;

-- Margens por pacote, pacote escolhido e ajuste da composição desta lead:
-- p_dados = {margens:{Good, Better, Best}, pacote_escolhido, pacotes_ajuste:{Good:[S3…], …} | null (repõe a dos Parâmetros)}.
CREATE FUNCTION public.bmg_guardar_orcamento_lead(p_id uuid, p_dados jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  m jsonb;
  aj jsonb;
  n text;
  v_c text;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.editar', 'alterar o orçamento');
  PERFORM public.bmg_op_exigir_aberta(o, true);
  m := coalesce(p -> 'margens', '{}'::jsonb);
  IF p ? 'pacote_escolhido' AND (p ->> 'pacote_escolhido') NOT IN ('Good', 'Better', 'Best') THEN
    RAISE EXCEPTION 'BMG005: pacote_escolhido inválido (Good, Better ou Best).' USING ERRCODE = '22023';
  END IF;
  IF p ? 'pacotes_ajuste' AND jsonb_typeof(p -> 'pacotes_ajuste') <> 'null' THEN
    aj := p -> 'pacotes_ajuste';
    IF jsonb_typeof(aj) <> 'object' THEN RAISE EXCEPTION 'BMG005: pacotes_ajuste tem de ser um objeto ou null.' USING ERRCODE = '22023'; END IF;
    FOR n IN SELECT jsonb_object_keys(aj) LOOP
      IF n NOT IN ('Good', 'Better', 'Best') OR jsonb_typeof(aj -> n) <> 'array'
         OR EXISTS (SELECT 1 FROM jsonb_array_elements_text(aj -> n) x WHERE x NOT IN ('S2', 'S3', 'S4')) THEN
        RAISE EXCEPTION 'BMG005: pacotes_ajuste: {Good|Better|Best: [S2, S3, S4]} (o S1 FM entra sempre).' USING ERRCODE = '22023';
      END IF;
    END LOOP;
  END IF;
  UPDATE public.bmg_oportunidades x SET
    margem_good      = CASE WHEN m ? 'Good'   THEN (m ->> 'Good')::numeric ELSE x.margem_good END,
    margem_better    = CASE WHEN m ? 'Better' THEN (m ->> 'Better')::numeric ELSE x.margem_better END,
    margem_best      = CASE WHEN m ? 'Best'   THEN (m ->> 'Best')::numeric ELSE x.margem_best END,
    pacote_escolhido = CASE WHEN p ? 'pacote_escolhido' THEN p ->> 'pacote_escolhido' ELSE x.pacote_escolhido END,
    pacotes_ajuste   = CASE WHEN p ? 'pacotes_ajuste' THEN aj ELSE x.pacotes_ajuste END,
    updated_by       = auth.uid()
  WHERE x.id = o.id;
  PERFORM public.bmg_op_hist(o.id, 'orcamento', 'Orçamento ajustado'
    || CASE WHEN p ? 'pacote_escolhido' THEN ': pacote ' || (p ->> 'pacote_escolhido') || ' escolhido' ELSE '' END);
  RETURN public.bmg_op_calc_publico(public.bmg_op_calcular(o.id),
           public.bmg_pode('bmg.custos.ver', o.organization_id) OR public.bmg_pode('bmg.metodo.ver', o.organization_id));
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22001', '23505') THEN RAISE; END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
  RETURN NULL;
END;
$function$;

-- Autorização da Direção (bmg.comercial.autorizar_margem) para um pacote abaixo da margem-alvo; vale para a margem atual.
-- p_autorizar=false retira-a.
CREATE FUNCTION public.bmg_autorizar_margem(p_id uuid, p_nivel text, p_autorizar boolean DEFAULT true)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  v_calc jsonb;
  v_pk jsonb;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.autorizar_margem', 'autorizar margens abaixo do alvo (Direção)');
  PERFORM public.bmg_op_exigir_aberta(o, true);
  IF p_nivel IS NULL OR p_nivel NOT IN ('Good', 'Better', 'Best') THEN
    RAISE EXCEPTION 'BMG005: nivel inválido (Good, Better ou Best).' USING ERRCODE = '22023';
  END IF;
  IF coalesce(p_autorizar, true) THEN
    v_calc := public.bmg_op_calcular(o.id);
    IF NOT coalesce((v_calc ->> 'disponivel')::boolean, false) THEN
      RAISE EXCEPTION 'BMG059: O orçamento ainda não está calculado (falta a visita ou o Método BMG).' USING ERRCODE = '23514';
    END IF;
    SELECT x INTO v_pk FROM jsonb_array_elements(v_calc -> 'pacotes') x WHERE x ->> 'nivel' = p_nivel;
    IF NOT coalesce((v_pk ->> 'precisa_autorizacao')::boolean, false) THEN
      RAISE EXCEPTION 'BMG059: Este pacote não precisa de autorização (está verde ou sem preço).' USING ERRCODE = '23514';
    END IF;
    INSERT INTO public.bmg_op_autorizacoes AS a (oportunidade_id, organization_id, nivel, margem_pct, autorizado_por, autorizado_por_nome, demo)
    VALUES (o.id, o.organization_id, p_nivel, (v_pk ->> 'margem_pct')::numeric, auth.uid(), coalesce(public.bmg_nome_utilizador(), 'Direção'), o.demo)
    ON CONFLICT (oportunidade_id, nivel) DO UPDATE
       SET margem_pct = EXCLUDED.margem_pct, autorizado_por = EXCLUDED.autorizado_por,
           autorizado_por_nome = EXCLUDED.autorizado_por_nome, autorizado_em = now();
    PERFORM public.bmg_op_hist(o.id, 'autorizacao', 'Margem de ' || (v_pk ->> 'margem_pct') || ' % autorizada no pacote ' || p_nivel
      || CASE WHEN (v_pk ->> 'abaixo_piso')::boolean THEN ' (abaixo do piso)' ELSE '' END);
  ELSE
    DELETE FROM public.bmg_op_autorizacoes WHERE oportunidade_id = o.id AND nivel = p_nivel;
    PERFORM public.bmg_op_hist(o.id, 'autorizacao', 'Autorização do pacote ' || p_nivel || ' retirada');
  END IF;
  RETURN public.bmg_op_calc_publico(public.bmg_op_calcular(o.id), true);
END;
$function$;

-- Proposta em preparação: p_dados = {slides:[13 × boolean], r2_em}. Cria a proposta v1 se ainda não houver.
CREATE FUNCTION public.bmg_guardar_proposta(p_id uuid, p_dados jsonb)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  v_pr public.bmg_op_propostas%ROWTYPE;
  v_slides boolean[];
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.editar', 'preparar a proposta');
  PERFORM public.bmg_op_exigir_aberta(o, false);
  v_pr := public.bmg_op_proposta_atual(o.id);
  IF v_pr.estado = 'apresentada' THEN
    RAISE EXCEPTION 'BMG055: A proposta já foi apresentada: para a mudar, recue a lead para «Proposta».' USING ERRCODE = '23514';
  END IF;
  IF p ? 'slides' THEN
    IF jsonb_typeof(p -> 'slides') <> 'array' OR jsonb_array_length(p -> 'slides') <> 13 THEN
      RAISE EXCEPTION 'BMG005: slides: lista de 13 verdadeiro/falso.' USING ERRCODE = '22023';
    END IF;
    v_slides := ARRAY(SELECT coalesce((x #>> '{}')::boolean, false) FROM jsonb_array_elements(p -> 'slides') WITH ORDINALITY AS t(x, ord) ORDER BY ord);
  END IF;
  IF v_pr.id IS NULL THEN
    INSERT INTO public.bmg_op_propostas (oportunidade_id, organization_id, versao, slides, r2_em, demo, created_by, updated_by)
    VALUES (o.id, o.organization_id,
            coalesce((SELECT max(versao) FROM public.bmg_op_propostas WHERE oportunidade_id = o.id), 0) + 1,
            coalesce(v_slides, array_fill(false, ARRAY[13])), nullif(p ->> 'r2_em', '')::date, o.demo, auth.uid(), auth.uid())
    RETURNING * INTO v_pr;
  ELSE
    UPDATE public.bmg_op_propostas x SET
      slides = coalesce(v_slides, x.slides),
      r2_em = CASE WHEN p ? 'r2_em' THEN nullif(p ->> 'r2_em', '')::date ELSE x.r2_em END,
      updated_by = auth.uid()
    WHERE x.id = v_pr.id;
  END IF;
  IF p ? 'r2_em' THEN
    PERFORM public.bmg_op_hist(o.id, 'proposta', CASE WHEN nullif(p ->> 'r2_em', '') IS NULL THEN 'R2 desmarcada'
                                                      ELSE 'R2 agendada para ' || to_char((p ->> 'r2_em')::date, 'DD/MM/YYYY') END);
  END IF;
  RETURN v_pr.id;
END;
$function$;

-- Regista a apresentação da proposta na R2: congela o orçamento (com a versão VALIDADA do Método), começa a validade de 30 dias,
-- cria o follow-up D+3/D+6/D+9 e, se a lead estiver em «Proposta», passa-a a «R2» (um passo).
CREATE FUNCTION public.bmg_apresentar_proposta(p_id uuid, p_data date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  v_pr public.bmg_op_propostas%ROWTYPE;
  v_calc jsonb;
  v_data date := coalesce(p_data, public.bmg_hoje());
  v_orc uuid;
  v_n integer;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.editar', 'registar a apresentação da proposta');
  PERFORM public.bmg_op_exigir_aberta(o, false);
  IF public.bmg_op_idx(o.etapa) < 7 THEN
    RAISE EXCEPTION 'BMG057: A proposta só se apresenta com a lead em «Proposta» ou depois.' USING ERRCODE = '23514';
  END IF;
  v_pr := public.bmg_op_proposta_atual(o.id);
  IF v_pr.id IS NULL OR v_pr.r2_em IS NULL THEN
    RAISE EXCEPTION 'BMG060: Agende primeiro a R2: a proposta apresenta-se na R2, nunca por email.' USING ERRCODE = '23514';
  END IF;
  IF v_pr.estado = 'apresentada' THEN
    RAISE EXCEPTION 'BMG060: A proposta já foi apresentada a %.', to_char(v_pr.apresentada_em, 'DD/MM/YYYY') USING ERRCODE = '23514';
  END IF;
  IF v_data > public.bmg_hoje() THEN RAISE EXCEPTION 'BMG005: a data da apresentação não pode ser futura.' USING ERRCODE = '22023'; END IF;
  v_calc := public.bmg_op_calcular(o.id);
  IF NOT coalesce((v_calc ->> 'disponivel')::boolean, false) THEN
    RAISE EXCEPTION 'BMG059: O orçamento ainda não está calculado (falta a visita ou o Método BMG).' USING ERRCODE = '23514';
  END IF;
  IF NOT coalesce((v_calc -> 'metodo' ->> 'validada')::boolean, false) THEN
    RAISE EXCEPTION 'BMG061: O Método BMG não tem uma versão validada pela Direção: a proposta não sai com valores de exemplo.' USING ERRCODE = '23514';
  END IF;
  IF NOT coalesce((v_calc ->> 'controlo_verde')::boolean, false) THEN
    RAISE EXCEPTION 'BMG062: A folha CONTROLO tem de estar verde (pacote escolhido com margem no alvo ou autorizada).' USING ERRCODE = '23514';
  END IF;

  SELECT coalesce(max(versao), 0) + 1 INTO v_n FROM public.bmg_op_orcamentos WHERE oportunidade_id = o.id;
  INSERT INTO public.bmg_op_orcamentos (oportunidade_id, organization_id, versao, metodo_versao_id, pacote_escolhido, preco_mensal,
                                        calculo, por, por_nome, demo)
  VALUES (o.id, o.organization_id, v_n, (v_calc -> 'metodo' ->> 'versao_id')::uuid, o.pacote_escolhido,
          (v_calc ->> 'preco_escolhido')::numeric, v_calc, auth.uid(), public.bmg_nome_utilizador(), o.demo)
  RETURNING id INTO v_orc;
  UPDATE public.bmg_op_propostas SET estado = 'apresentada', apresentada_em = v_data, orcamento_id = v_orc, updated_by = auth.uid()
   WHERE id = v_pr.id;
  INSERT INTO public.bmg_op_followups (proposta_id, organization_id, dia, canal, previsto, demo)
  SELECT v_pr.id, o.organization_id, x.dia, x.canal, v_data + x.dia, o.demo
    FROM (VALUES (3, 'Email de follow-up'), (6, 'Chamada ou WhatsApp'), (9, 'Email de follow-up')) AS x(dia, canal);
  PERFORM public.bmg_op_hist(o.id, 'apresentada', 'Proposta apresentada na R2 a ' || to_char(v_data, 'DD/MM/YYYY')
    || ': pacote ' || o.pacote_escolhido || ', ' || (v_calc ->> 'preco_escolhido') || ' €/mês; validade até '
    || to_char(v_data + 30, 'DD/MM/YYYY') || '; follow-up D+3, D+6, D+9 criado');
  IF o.etapa = 'proposta' THEN
    UPDATE public.bmg_oportunidades SET etapa = 'r2', etapa_desde = now(), updated_by = auth.uid() WHERE id = o.id;
    PERFORM public.bmg_op_hist(o.id, 'etapa', 'Lead em «r2»', 'proposta', 'r2');
  END IF;
  RETURN jsonb_build_object('proposta_id', v_pr.id, 'orcamento_id', v_orc, 'valida_ate', v_data + 30,
                            'etapa', (SELECT etapa FROM public.bmg_oportunidades WHERE id = o.id));
END;
$function$;

CREATE FUNCTION public.bmg_marcar_followup(p_followup uuid, p_feito boolean DEFAULT true, p_notas text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_f public.bmg_op_followups%ROWTYPE;
  v_op uuid;
  o public.bmg_oportunidades%ROWTYPE;
BEGIN
  SELECT * INTO v_f FROM public.bmg_op_followups WHERE id = p_followup FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Follow-up não encontrado.' USING ERRCODE = 'P0002'; END IF;
  SELECT oportunidade_id INTO v_op FROM public.bmg_op_propostas WHERE id = v_f.proposta_id;
  o := public.bmg_op_obter(v_op, 'bmg.comercial.editar', 'registar o follow-up');
  UPDATE public.bmg_op_followups
     SET feito_em = CASE WHEN coalesce(p_feito, true) THEN coalesce(feito_em, public.bmg_hoje()) END,
         notas = CASE WHEN p_notas IS NULL THEN notas ELSE nullif(btrim(p_notas), '') END
   WHERE id = v_f.id;
  PERFORM public.bmg_op_hist(o.id, 'followup', 'D+' || v_f.dia || ' · ' || v_f.canal
    || CASE WHEN coalesce(p_feito, true) THEN ' feito' ELSE ' desmarcado' END);
END;
$function$;

-- Fecho. p_resultado: 'ganha' | 'perdida' | 'reativavel'. p_dados: {data, motivo, fase, concorrente}.
-- Ganha com gates por cumprir não muda nada e devolve {ok:false, bloqueios}. Ganha cumprida: {ok, edificio_id, contratos, equipamentos}.
CREATE FUNCTION public.bmg_fechar_lead(p_id uuid, p_resultado text, p_dados jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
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
  v_lev public.bmg_levantamentos%ROWTYPE;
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
  SELECT * INTO v_lev FROM public.bmg_levantamentos WHERE oportunidade_id = o.id;

  -- 1. edifício (dono = a BMGest da lead), «em arranque»
  INSERT INTO public.bmg_edificios (organization_id, nome, morada, zona, lat, lng, tipo, nivel, modelo, estado, concierge,
                                    admin_nome, contacto_nome, telefone, gestor_pessoa_id, notas, pisos, caves, fracoes_por_piso,
                                    estilo, cobertura, demo, created_by, updated_by)
  VALUES (o.organization_id, btrim(o.nome), btrim(o.localizacao), o.zona, o.lat, o.lng, o.nicho, coalesce(v_lev.nivel, o.nivel),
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
    FOR r IN SELECT s.*, d.rotulo, d.equipamento_tipo, d.espaco_tipo FROM public.bmg_lev_sistemas s
               JOIN public.bmg_lev_sistema_def d ON d.chave = s.sistema
              WHERE s.oportunidade_id = o.id AND s.existe = 'sim' ORDER BY d.area_ordem, d.ordem LOOP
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

-- Reabre uma lead reativável (volta à etapa onde estava; a 1.ª reativação por fazer fica feita).
CREATE FUNCTION public.bmg_reabrir_lead(p_id uuid, p_nota text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  v_idx integer;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.editar', 'reabrir leads');
  IF o.resultado IS DISTINCT FROM 'reativavel' THEN
    RAISE EXCEPTION 'BMG054: Só se reabre uma lead reativável.' USING ERRCODE = '23514';
  END IF;
  v_idx := public.bmg_op_idx(o.etapa);
  UPDATE public.bmg_op_reativacoes SET feita_em = public.bmg_hoje(), resultado = coalesce(nullif(btrim(p_nota), ''), 'Lead reaberta')
   WHERE id = (SELECT id FROM public.bmg_op_reativacoes WHERE oportunidade_id = o.id AND feita_em IS NULL ORDER BY meses LIMIT 1);
  UPDATE public.bmg_oportunidades SET resultado = NULL, fechada_em = NULL, fecho_motivo = NULL,
         classificacao = CASE WHEN v_idx >= 3 THEN 'sql' WHEN v_idx >= 1 THEN 'mql' ELSE NULL END, updated_by = auth.uid()
   WHERE id = o.id;
  PERFORM public.bmg_op_hist(o.id, 'reaberta', 'Lead reaberta em «' || o.etapa || '»' || coalesce(': ' || nullif(btrim(p_nota), ''), ''));
  RETURN jsonb_build_object('ok', true, 'etapa', o.etapa);
END;
$function$;

CREATE FUNCTION public.bmg_marcar_reativacao(p_reativacao uuid, p_feita boolean DEFAULT true, p_resultado text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_r public.bmg_op_reativacoes%ROWTYPE;
  o public.bmg_oportunidades%ROWTYPE;
BEGIN
  SELECT * INTO v_r FROM public.bmg_op_reativacoes WHERE id = p_reativacao FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Reativação não encontrada.' USING ERRCODE = 'P0002'; END IF;
  o := public.bmg_op_obter(v_r.oportunidade_id, 'bmg.comercial.editar', 'registar reativações');
  UPDATE public.bmg_op_reativacoes
     SET feita_em = CASE WHEN coalesce(p_feita, true) THEN coalesce(feita_em, public.bmg_hoje()) END,
         resultado = CASE WHEN p_resultado IS NULL THEN resultado ELSE nullif(btrim(left(p_resultado, 1000)), '') END
   WHERE id = v_r.id;
  PERFORM public.bmg_op_hist(o.id, 'reativacao', 'Reativação aos ' || v_r.meses || ' meses '
    || CASE WHEN coalesce(p_feita, true) THEN 'feita' ELSE 'por fazer' END || coalesce(': ' || nullif(btrim(p_resultado), ''), ''));
END;
$function$;

-- Apagar (só se não estiver ganha: a ganha deu origem a um edifício e a contratos). Fica escondida (deleted_at).
CREATE FUNCTION public.bmg_apagar_lead(p_id uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.editar', 'apagar leads');
  IF o.resultado = 'ganha' THEN
    RAISE EXCEPTION 'BMG054: Uma lead ganha não se apaga (deu origem ao edifício e aos contratos).' USING ERRCODE = '23514';
  END IF;
  UPDATE public.bmg_oportunidades SET deleted_at = now(), updated_by = auth.uid() WHERE id = o.id;
  PERFORM public.bmg_op_hist(o.id, 'apagada', 'Lead apagada');
END;
$function$;

-- ==============================================================================
-- 6. RPC de leitura
-- ==============================================================================
-- Funil. p_org = BMGest (ou o Grupo: junta as empresas descendentes onde a sessão tem bmg.comercial.ver).
-- p_filtros: {responsavel_pessoa_id, texto, incluir_fechadas (true)}. Devolve {leads:[cartões], kpis, funil:[11], pode_editar}.
CREATE FUNCTION public.bmg_ler_leads(p_org uuid, p_filtros jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  f jsonb := coalesce(p_filtros, '{}'::jsonb);
  v_orgs uuid[];
  v_cards jsonb;
  v_txt text := nullif(btrim(f ->> 'texto'), '');
BEGIN
  PERFORM public.bmg_exigir('bmg.comercial.ver', p_org, 'ver leads');
  v_orgs := ARRAY(SELECT a FROM public.bmg_orgs_ambito(p_org) a
                   WHERE a IN (SELECT public.bmg_orgs_com_perm('bmg.comercial.ver')) AND public.org_modulo_ativo(a, 'bmg_comercial'));
  SELECT coalesce(jsonb_agg(public.bmg_op_card_json(o.id) ORDER BY o.resultado NULLS FIRST, o.etapa_desde DESC), '[]'::jsonb)
    INTO v_cards
    FROM (SELECT * FROM public.bmg_oportunidades x
           WHERE x.organization_id = ANY (v_orgs) AND x.deleted_at IS NULL
             AND (coalesce((f ->> 'incluir_fechadas')::boolean, true) OR x.resultado IS NULL)
             AND (nullif(f ->> 'responsavel_pessoa_id', '') IS NULL OR x.responsavel_pessoa_id = (f ->> 'responsavel_pessoa_id')::uuid)
             AND (v_txt IS NULL OR x.nome ILIKE '%' || v_txt || '%' OR x.contacto_nome ILIKE '%' || v_txt || '%'
                  OR x.numero ILIKE '%' || v_txt || '%')
           ORDER BY x.created_at DESC LIMIT 500) o;
  RETURN jsonb_build_object(
    'leads', v_cards,
    'kpis', (SELECT jsonb_build_object(
               'em_curso', count(*) FILTER (WHERE c ->> 'resultado' IS NULL),
               'mql_sql', count(*) FILTER (WHERE c ->> 'resultado' IS NULL AND c ->> 'classificacao' IN ('mql', 'sql')),
               'em_proposta', count(*) FILTER (WHERE c ->> 'resultado' IS NULL AND (c ->> 'etapa_idx')::integer >= 7),
               'valor_mensal_proposta', coalesce(sum((c ->> 'preco_mensal')::numeric)
                                          FILTER (WHERE c ->> 'resultado' IS NULL AND (c ->> 'etapa_idx')::integer >= 7), 0),
               'ganhas', count(*) FILTER (WHERE c ->> 'resultado' = 'ganha'),
               'fechadas', count(*) FILTER (WHERE c ->> 'resultado' IS NOT NULL),
               'sem_estado_d30', count(*) FILTER (WHERE (c ->> 'alerta_d30')::boolean))
               FROM jsonb_array_elements(v_cards) c),
    'funil', (SELECT jsonb_agg(jsonb_build_object('etapa', e, 'n',
                                 (SELECT count(*) FROM jsonb_array_elements(v_cards) c WHERE c ->> 'resultado' IS NULL AND c ->> 'etapa' = e))
                               ORDER BY k)
                FROM unnest(public.bmg_op_etapas()) WITH ORDINALITY AS t(e, k)),
    'pode_editar', EXISTS (SELECT 1 FROM unnest(v_orgs) a WHERE public.bmg_pode('bmg.comercial.editar', a)));
END;
$function$;

-- Ficha completa da lead (os 7 separadores). Os custos só vão a quem tem bmg.custos.ver ou bmg.metodo.ver.
CREATE FUNCTION public.bmg_ler_lead(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  lv public.bmg_levantamentos%ROWTYPE;
  v_pr public.bmg_op_propostas%ROWTYPE;
  v_orc public.bmg_op_orcamentos%ROWTYPE;
  v_idx integer;
  v_ve boolean;
  v_calc jsonb;
  v_dn integer;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.ver', 'ver leads', false);
  v_idx := public.bmg_op_idx(o.etapa);
  v_ve := public.bmg_pode('bmg.custos.ver', o.organization_id) OR public.bmg_pode('bmg.metodo.ver', o.organization_id);
  SELECT * INTO lv FROM public.bmg_levantamentos WHERE oportunidade_id = o.id;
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
      'icp', (SELECT jsonb_agg(jsonb_build_object('chave', d.chave, 'texto', d.texto, 'resposta', c.resposta) ORDER BY d.ordem)
                FROM public.bmg_checklist_def d LEFT JOIN public.bmg_op_checklist c ON c.oportunidade_id = o.id AND c.tipo = d.tipo AND c.chave = d.chave
               WHERE d.tipo = 'icp'),
      'sql', (SELECT jsonb_agg(jsonb_build_object('chave', d.chave, 'texto', d.texto, 'resposta', c.resposta) ORDER BY d.ordem)
                FROM public.bmg_checklist_def d LEFT JOIN public.bmg_op_checklist c ON c.oportunidade_id = o.id AND c.tipo = d.tipo AND c.chave = d.chave
               WHERE d.tipo = 'sql'),
      'icp_estado', public.bmg_op_checklist_estado(o.id, 'icp'), 'sql_estado', public.bmg_op_checklist_estado(o.id, 'sql'),
      'pode_agendar_visita', public.bmg_op_checklist_estado(o.id, 'sql') = 'ok'),
    'levantamento', jsonb_build_object(
      'oper', jsonb_build_object('utilizadores', lv.utilizadores, 'dias', lv.dias_operacao, 'wc', lv.wc, 'cestos', lv.cestos,
                                 'contentores', lv.contentores, 'garagem_m2', lv.garagem_m2, 'alcatifa_m2', lv.alcatifa_m2,
                                 'distancia_km', lv.distancia_km),
      'fm_reporting', lv.fm_reporting,
      'conc', jsonb_build_object('postos', lv.conc_postos, 'horas_dia', lv.conc_horas_dia, 'dias_semana', lv.conc_dias_semana,
                                 'seguranca_noturna', lv.conc_seguranca_noturna),
      'trans', jsonb_build_object('nivel', lv.nivel, 'janelas', lv.janelas, 'fronteira', lv.fronteira),
      'zonas', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', z.id, 'zona', z.zona, 'area_m2', z.area_m2, 'cenario', z.cenario,
                                                             'vezes_semana', z.vezes_semana) ORDER BY z.ordem), '[]'::jsonb)
                  FROM public.bmg_lev_zonas z WHERE z.oportunidade_id = o.id),
      'fm_tarefas', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'tarefa', t.tarefa, 'vezes_ano', t.vezes_ano,
                                                                  'horas', t.horas) ORDER BY t.ordem), '[]'::jsonb)
                       FROM public.bmg_lev_fm_tarefas t WHERE t.oportunidade_id = o.id),
      'sistemas', (SELECT jsonb_agg(jsonb_build_object('sistema', d.chave, 'area', d.area, 'rotulo', d.rotulo, 'existe', s.existe,
                                                       'unidades', s.unidades, 'executa', s.executa, 'visitas_ano', s.visitas_ano,
                                                       'horas_visita', s.horas_visita,
                                                       'euro_visita', CASE WHEN v_ve THEN s.euro_visita END)
                                    ORDER BY d.area_ordem, d.ordem)
                     FROM public.bmg_lev_sistema_def d LEFT JOIN public.bmg_lev_sistemas s ON s.oportunidade_id = o.id AND s.sistema = d.chave),
      'fotos', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', ph.id, 'caminho', ph.caminho, 'legenda', ph.legenda) ORDER BY ph.ordem), '[]'::jsonb)
                  FROM public.bmg_lev_fotos ph WHERE ph.oportunidade_id = o.id),
      'completude', public.bmg_op_ficha_itens(o.id)),
    'diagnostico', jsonb_build_object('problemas', o.diag_problemas, 'solucao', o.diag_solucao, 'resultado', o.diag_resultado,
      'ok', nullif(btrim(o.diag_problemas), '') IS NOT NULL AND nullif(btrim(o.diag_solucao), '') IS NOT NULL
            AND nullif(btrim(o.diag_resultado), '') IS NOT NULL),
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

-- Só o orçamento (vivo, ou o congelado se a proposta foi apresentada).
CREATE FUNCTION public.bmg_ler_orcamento(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  v_pr public.bmg_op_propostas%ROWTYPE;
  v_calc jsonb;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.ver', 'ver leads', false);
  v_pr := public.bmg_op_proposta_atual(o.id);
  IF v_pr.orcamento_id IS NOT NULL THEN
    SELECT calculo INTO v_calc FROM public.bmg_op_orcamentos WHERE id = v_pr.orcamento_id;
  ELSE
    v_calc := public.bmg_op_calcular(o.id);
  END IF;
  RETURN public.bmg_op_calc_publico(v_calc,
           public.bmg_pode('bmg.custos.ver', o.organization_id) OR public.bmg_pode('bmg.metodo.ver', o.organization_id))
         || jsonb_build_object('congelado', v_pr.orcamento_id IS NOT NULL);
END;
$function$;

-- ==============================================================================
-- 7. Privilégios das funções
-- ==============================================================================
DO $privs$
DECLARE
  r record;
  k_rpc constant text[] := ARRAY['bmg_guardar_lead', 'bmg_responder_checklist', 'bmg_nao_qualificar', 'bmg_avancar_lead',
    'bmg_recuar_lead', 'bmg_guardar_levantamento', 'bmg_guardar_orcamento_lead', 'bmg_autorizar_margem', 'bmg_guardar_proposta',
    'bmg_apresentar_proposta', 'bmg_marcar_followup', 'bmg_fechar_lead', 'bmg_reabrir_lead', 'bmg_marcar_reativacao',
    'bmg_apagar_lead', 'bmg_ler_leads', 'bmg_ler_lead', 'bmg_ler_orcamento'];
BEGIN
  FOR r IN SELECT p.oid::regprocedure AS f, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND (p.proname LIKE 'bmg\_op\_%' OR p.proname = ANY (k_rpc)) LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.f);
    IF r.proname = ANY (k_rpc) THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.f);
    END IF;
  END LOOP;
END;
$privs$;

-- ==============================================================================
-- 8. Verificação final
-- ==============================================================================
DO $verificar$
DECLARE
  t text;
BEGIN
  IF EXISTS (SELECT 1 FROM public.bmg_oportunidades) THEN RAISE EXCEPTION 'V1: esta migração não grava leads.'; END IF;
  IF (SELECT count(*) FROM public.bmg_checklist_def) <> 10 OR (SELECT count(*) FROM public.bmg_lev_sistema_def) <> 18 THEN
    RAISE EXCEPTION 'V1: catálogos incompletos.';
  END IF;
  FOREACH t IN ARRAY ARRAY['bmg_oportunidades', 'bmg_op_checklist', 'bmg_levantamentos', 'bmg_lev_zonas', 'bmg_lev_fm_tarefas',
                           'bmg_lev_sistemas', 'bmg_lev_fotos', 'bmg_op_autorizacoes', 'bmg_op_orcamentos', 'bmg_op_propostas',
                           'bmg_op_followups', 'bmg_op_reativacoes', 'bmg_op_historico', 'bmg_checklist_def', 'bmg_lev_sistema_def'] LOOP
    IF has_table_privilege('anon', 'public.' || t, 'SELECT')
       OR has_table_privilege('authenticated', 'public.' || t, 'INSERT,UPDATE,DELETE') THEN
      RAISE EXCEPTION 'V2: privilégios de tabela a mais em %.', t;
    END IF;
  END LOOP;
  IF has_function_privilege('authenticated', 'public.bmg_op_calcular(uuid, uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_op_obter(uuid, text, text, boolean)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_ler_leads(uuid, jsonb)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_contrato_criar(jsonb, text, uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V3: privilégios de função a mais.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relname LIKE 'bmg\_%' AND c.relkind = 'r' AND NOT c.relrowsecurity) THEN
    RAISE EXCEPTION 'V4: há tabelas bmg_* sem RLS.';
  END IF;
END;
$verificar$;

COMMIT;
