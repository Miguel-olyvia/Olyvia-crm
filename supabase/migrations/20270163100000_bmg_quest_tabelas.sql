-- ==============================================================================
-- 20270163100000 — BMG-Services, Fase 2b (1/3): perguntas da lead configuráveis pela Direção — tabelas, catálogo e versão 1
-- ==============================================================================
-- Aplicada na base RH (uetjghdkwbywbftedtth) pela rhq.ps1, com registo manual em schema_migrations (sem db push).
-- Pedido do utilizador (16/12/2026): as perguntas da ficha da lead de edifícios passam a ser configuráveis pela Direção.
-- Desenho: vault/olyvia-edificios/f2b-perguntas-configuraveis.md. Depende de 20270163000000/010000 (F2).
--
-- Modelo (o mesmo do Método BMG): uma VERSÃO do questionário por empresa (BMGest) com os 4 questionários — ICP, SQL,
-- ficha de levantamento e diagnóstico. rascunho → validada (Direção, bmg.metodo.validar) → substituida. Uma versão validada
-- nunca se altera (gatilho). Cada lead fica PRESA à versão com que foi respondida (bmg_op_questionario).
--
-- O que cria (só objetos NOVOS; nenhuma tabela, coluna, política ou função existente é alterada):
--  · bmg_quest_variaveis   catálogo FIXO das variáveis que o código lê (orçamento, lead ganha e as RPC antigas): é o mapa
--                          explícito pergunta → cálculo. Uma versão só se valida com todas as variáveis do cálculo presentes.
--  · bmg_quest_versoes, bmg_quest_seccoes, bmg_quest_linhas (linhas fixas, p.ex. os 18 sistemas), bmg_quest_perguntas.
--  · bmg_op_questionario   a versão a que cada lead está presa.
--  · bmg_op_linhas         as linhas repetíveis de cada lead (zonas, tarefas FM, fotografias).
--  · bmg_op_respostas      uma resposta por pergunta (e por linha), com a versão.
--  · Auxiliares: bmg_quest_trg_imutavel (gatilho), bmg_quest_semear_v1 (as perguntas fixas de hoje).
--  · Semeia a VERSÃO 1 VALIDADA de cada BMGest com exatamente as perguntas fixas da F2 (bmg_checklist_def, bmg_lev_sistema_def,
--    campos da ficha e do diagnóstico). As respostas das leads são convertidas em 20270163120000.
-- Reversão: supabase/rascunhos/f2b/REVERTER-f2b.sql.
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_oportunidades') IS NULL OR to_regclass('public.bmg_checklist_def') IS NULL
     OR to_regclass('public.bmg_lev_sistema_def') IS NULL OR to_regclass('public.bmg_metodo_versoes') IS NULL
     OR to_regprocedure('public.bmg_exigir(text, uuid, text)') IS NULL
     OR to_regprocedure('public.bmg_trg_org_modulo()') IS NULL
     OR to_regprocedure('public.bmg_orgs_com_perm(text)') IS NULL THEN
    RAISE EXCEPTION 'G1: falta a Fase 2 (20270163000000/010000).';
  END IF;
  IF (SELECT count(*) FROM public.bmg_checklist_def) <> 10 OR (SELECT count(*) FROM public.bmg_lev_sistema_def) <> 18 THEN
    RAISE EXCEPTION 'G1: os catálogos da F2 mudaram (esperado 10 perguntas e 18 sistemas): rever a semente.';
  END IF;
  IF (SELECT count(*) FROM public.anew_permissions WHERE code IN ('bmg.metodo.ver', 'bmg.metodo.editar', 'bmg.metodo.validar',
        'bmg.comercial.ver', 'bmg.comercial.editar', 'bmg.custos.ver')) <> 6 THEN
    RAISE EXCEPTION 'G1: faltam permissões bmg.metodo.* / bmg.comercial.* / bmg.custos.ver.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND (c.relname LIKE 'bmg\_quest\_%'
                    OR c.relname IN ('bmg_op_questionario', 'bmg_op_linhas', 'bmg_op_respostas'))) THEN
    RAISE EXCEPTION 'G2: já existem tabelas desta migração.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname LIKE 'bmg\_quest\_%') THEN
    RAISE EXCEPTION 'G2: já há funções bmg_quest_* (nunca CREATE OR REPLACE aqui).';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. Catálogo das variáveis (fixo: é o que o código sabe ler)
-- ==============================================================================
CREATE TABLE public.bmg_quest_variaveis (
  chave          text PRIMARY KEY CHECK (chave ~ '^[a-z][a-z0-9_.]{1,59}$'),
  questionario   text NOT NULL CHECK (questionario IN ('icp', 'sql', 'levantamento', 'diagnostico')),
  modo           text NOT NULL CHECK (modo IN ('simples', 'linhas', 'repetivel')),
  grupo          text NULL,           -- variáveis do mesmo grupo têm de estar na mesma secção (zonas, fm_tarefas, sistemas, fotos)
  tipos          text[] NOT NULL,     -- tipos de pergunta aceites
  servico        text NULL CHECK (servico IS NULL OR servico IN ('S2', 'S3', 'S4')),
  calculo        boolean NOT NULL DEFAULT false,   -- usada no orçamento ou na lead ganha: obrigatória numa versão validada
  opcoes_permitidas jsonb NULL CHECK (opcoes_permitidas IS NULL OR jsonb_typeof(opcoes_permitidas) = 'array'),
  descricao      text NOT NULL,
  ordem          smallint NOT NULL
);
COMMENT ON TABLE public.bmg_quest_variaveis IS
  'BMG Fase 2b: mapa FIXO pergunta → código. calculo = o orçamento (bmg_op_calcular) ou a lead ganha (bmg_fechar_lead) leem esta '
  'variável; uma versão do questionário só se valida com todas as variáveis de cálculo, com o tipo, a secção e o serviço certos. '
  'As restantes servem as RPC antigas (bmg_guardar_levantamento, bmg_ler_lead, diag_* de bmg_guardar_lead).';

INSERT INTO public.bmg_quest_variaveis (chave, questionario, modo, grupo, tipos, servico, calculo, opcoes_permitidas, descricao, ordem) VALUES
  ('zonas.zona',            'levantamento', 'repetivel', 'zonas',      ARRAY['texto'],                   NULL, false, NULL, 'Nome da zona de limpeza', 1),
  ('zonas.area_m2',         'levantamento', 'repetivel', 'zonas',      ARRAY['numero'],                  'S3', true,  NULL, 'Limpeza: área da zona (m²). Horas por semana = Σ área ÷ rácio do cenário × vezes por semana', 2),
  ('zonas.cenario',         'levantamento', 'repetivel', 'zonas',      ARRAY['escolha_unica'],           'S3', true,  '[1, 2, 3]', 'Limpeza: cenário 1, 2 ou 3 → rácio racio1/racio2/racio3 do Método', 3),
  ('zonas.vezes_semana',    'levantamento', 'repetivel', 'zonas',      ARRAY['numero'],                  'S3', true,  NULL, 'Limpeza: vezes por semana da zona', 4),
  ('oper.utilizadores',     'levantamento', 'simples',   NULL,         ARRAY['numero'],                  NULL, false, NULL, 'Limpeza · operação: n.º de utilizadores', 5),
  ('oper.dias',             'levantamento', 'simples',   NULL,         ARRAY['numero'],                  NULL, false, NULL, 'Limpeza · operação: dias de operação por semana', 6),
  ('oper.wc',               'levantamento', 'simples',   NULL,         ARRAY['numero'],                  NULL, false, NULL, 'Limpeza · operação: n.º de WC', 7),
  ('oper.cestos',           'levantamento', 'simples',   NULL,         ARRAY['numero'],                  NULL, false, NULL, 'Limpeza · operação: cestos', 8),
  ('oper.contentores',      'levantamento', 'simples',   NULL,         ARRAY['numero'],                  NULL, false, NULL, 'Limpeza · operação: contentores', 9),
  ('oper.garagem_m2',       'levantamento', 'simples',   NULL,         ARRAY['numero'],                  NULL, false, NULL, 'Limpeza · operação: garagem lavável (m²)', 10),
  ('oper.alcatifa_m2',      'levantamento', 'simples',   NULL,         ARRAY['numero'],                  NULL, false, NULL, 'Limpeza · operação: alcatifa (m²)', 11),
  ('oper.distancia_km',     'levantamento', 'simples',   NULL,         ARRAY['numero'],                  NULL, false, NULL, 'Limpeza · operação: distância (km)', 12),
  ('fm_tarefas.tarefa',     'levantamento', 'repetivel', 'fm_tarefas', ARRAY['texto', 'escolha_unica'],  NULL, false, NULL, 'FM: tarefa de gestão', 13),
  ('fm_tarefas.vezes_ano',  'levantamento', 'repetivel', 'fm_tarefas', ARRAY['numero'],                  NULL, true,  NULL, 'FM (S1): vezes por ano. Custo = Σ vezes × horas × €/h do gestor ÷ 12', 14),
  ('fm_tarefas.horas',      'levantamento', 'repetivel', 'fm_tarefas', ARRAY['numero'],                  NULL, true,  NULL, 'FM (S1): horas por vez', 15),
  ('fm_reporting',          'levantamento', 'simples',   NULL,         ARRAY['texto', 'texto_longo'],    NULL, false, NULL, 'FM: requisitos de reporting', 16),
  ('sistemas.existe',       'levantamento', 'linhas',    'sistemas',   ARRAY['sim_nao'],                 'S2', true,  NULL, 'Manutenção: o sistema existe (só os que existem entram no custo e viram equipamentos na lead ganha)', 17),
  ('sistemas.unidades',     'levantamento', 'linhas',    'sistemas',   ARRAY['numero'],                  'S2', true,  NULL, 'Manutenção: unidades', 18),
  ('sistemas.executa',      'levantamento', 'linhas',    'sistemas',   ARRAY['escolha_unica'],           'S2', true,  '["bm24", "subcontrato"]', 'Manutenção: quem executa — bm24 (horas × €/h do técnico) ou subcontrato (€ por visita)', 19),
  ('sistemas.visitas_ano',  'levantamento', 'linhas',    'sistemas',   ARRAY['numero'],                  'S2', true,  NULL, 'Manutenção: visitas por ano', 20),
  ('sistemas.horas_visita', 'levantamento', 'linhas',    'sistemas',   ARRAY['numero'],                  'S2', true,  NULL, 'Manutenção: horas por visita (BM24)', 21),
  ('sistemas.euro_visita',  'levantamento', 'linhas',    'sistemas',   ARRAY['numero'],                  'S2', true,  NULL, 'Manutenção: € por visita (subcontrato) — custo, só visível com bmg.custos.ver ou bmg.metodo.ver', 22),
  ('conc.postos',           'levantamento', 'simples',   NULL,         ARRAY['numero'],                  'S4', true,  NULL, 'Concierge: postos simultâneos. Horas = postos × h/dia × dias × semanas × (1 + folgas)', 23),
  ('conc.horas_dia',        'levantamento', 'simples',   NULL,         ARRAY['numero'],                  'S4', true,  NULL, 'Concierge: horas por dia', 24),
  ('conc.dias_semana',      'levantamento', 'simples',   NULL,         ARRAY['numero'],                  'S4', true,  NULL, 'Concierge: dias por semana', 25),
  ('conc.seguranca_noturna','levantamento', 'simples',   NULL,         ARRAY['sim_nao'],                 'S4', true,  NULL, 'Concierge: segurança noturna subcontratada (segNoturnaMes do Método)', 26),
  ('trans.nivel',           'levantamento', 'simples',   NULL,         ARRAY['escolha_unica'],           NULL, true,  '["Standard", "Premium", "Luxury"]', 'Nível do edifício: uplift Premium/Luxury e nível do edifício criado pela lead ganha (vazio = o nível da lead)', 27),
  ('trans.janelas',         'levantamento', 'simples',   NULL,         ARRAY['texto', 'texto_longo'],    NULL, false, NULL, 'Janelas de intervenção', 28),
  ('trans.fronteira',       'levantamento', 'simples',   NULL,         ARRAY['texto', 'texto_longo'],    NULL, false, NULL, 'Fronteira de responsabilidade com o senhorio', 29),
  ('fotos.foto',            'levantamento', 'repetivel', 'fotos',      ARRAY['foto'],                    NULL, false, NULL, 'Fotografia legendada', 30),
  ('diag.problemas',        'diagnostico',  'simples',   NULL,         ARRAY['texto', 'texto_longo'],    NULL, false, NULL, 'Diagnóstico: problemas (diapositivo 04)', 31),
  ('diag.solucao',          'diagnostico',  'simples',   NULL,         ARRAY['texto', 'texto_longo'],    NULL, false, NULL, 'Diagnóstico: solução (diapositivo 04)', 32),
  ('diag.resultado',        'diagnostico',  'simples',   NULL,         ARRAY['texto', 'texto_longo'],    NULL, false, NULL, 'Diagnóstico: resultado (diapositivo 04)', 33);

-- ==============================================================================
-- 2. Configuração (versões, secções, linhas fixas, perguntas)
-- ==============================================================================
CREATE TABLE public.bmg_quest_versoes (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id     uuid NOT NULL REFERENCES public.anew_organizations(id),
  versao              integer NOT NULL CHECK (versao >= 1),
  estado              text NOT NULL DEFAULT 'rascunho' CHECK (estado IN ('rascunho', 'validada', 'substituida')),
  nota                text NULL CHECK (nota IS NULL OR length(nota) <= 2000),
  validado_por        uuid NULL,
  validado_por_nome   text NULL CHECK (validado_por_nome IS NULL OR length(validado_por_nome) <= 200),
  validado_em         timestamptz NULL,
  substituida_em      timestamptz NULL,
  demo                boolean NOT NULL DEFAULT false,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  created_by          uuid NULL,
  updated_by          uuid NULL,
  CONSTRAINT bmg_quest_versoes_id_org_key UNIQUE (id, organization_id),
  CONSTRAINT bmg_quest_versoes_uq UNIQUE (organization_id, versao),
  CONSTRAINT bmg_quest_versoes_validada CHECK ((estado = 'rascunho') = (validado_em IS NULL)),
  CONSTRAINT bmg_quest_versoes_substituida CHECK ((estado = 'substituida') = (substituida_em IS NOT NULL))
);
CREATE UNIQUE INDEX bmg_quest_versoes_uma_validada_uq ON public.bmg_quest_versoes (organization_id) WHERE estado = 'validada';
CREATE UNIQUE INDEX bmg_quest_versoes_um_rascunho_uq ON public.bmg_quest_versoes (organization_id) WHERE estado = 'rascunho';
CREATE INDEX bmg_quest_versoes_demo_idx ON public.bmg_quest_versoes (demo) WHERE demo;
COMMENT ON TABLE public.bmg_quest_versoes IS
  'BMG Fase 2b: versões do questionário das leads (ICP, SQL, levantamento, diagnóstico). rascunho → validada (Direção, '
  'bmg.metodo.validar) → substituida. Validada/substituída = imutável. Cada lead fica presa à sua (bmg_op_questionario).';

CREATE TABLE public.bmg_quest_seccoes (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  versao_id        uuid NOT NULL,
  organization_id  uuid NOT NULL,
  questionario     text NOT NULL CHECK (questionario IN ('icp', 'sql', 'levantamento', 'diagnostico')),
  chave            text NOT NULL CHECK (chave ~ '^[a-z][a-z0-9_]{1,39}$'),
  titulo           text NOT NULL CHECK (length(btrim(titulo)) BETWEEN 1 AND 120),
  ajuda            text NULL CHECK (ajuda IS NULL OR length(ajuda) <= 1000),
  ordem            smallint NOT NULL DEFAULT 0,
  modo             text NOT NULL DEFAULT 'simples' CHECK (modo IN ('simples', 'linhas', 'repetivel')),
  separador        text NULL CHECK (separador IS NULL OR separador ~ '^[a-z_]{1,30}$'),
  rotulo_item      text NULL CHECK (rotulo_item IS NULL OR length(rotulo_item) <= 150),
  visivel_se       jsonb NULL CHECK (visivel_se IS NULL OR jsonb_typeof(visivel_se) = 'object'),
  demo             boolean NOT NULL DEFAULT false,
  CONSTRAINT bmg_quest_seccoes_chave_uq UNIQUE (versao_id, chave),
  CONSTRAINT bmg_quest_seccoes_id_versao_key UNIQUE (id, versao_id),
  CONSTRAINT bmg_quest_seccoes_versao_fkey FOREIGN KEY (versao_id, organization_id)
    REFERENCES public.bmg_quest_versoes(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT bmg_quest_seccoes_modo_q CHECK (modo = 'simples' OR questionario = 'levantamento')
);
CREATE INDEX bmg_quest_seccoes_fk_idx ON public.bmg_quest_seccoes (versao_id, organization_id);
CREATE INDEX bmg_quest_seccoes_org_idx ON public.bmg_quest_seccoes (organization_id);
COMMENT ON TABLE public.bmg_quest_seccoes IS
  'BMG Fase 2b: secções de um questionário. modo simples (uma resposta por pergunta), linhas (as perguntas são colunas de '
  'linhas fixas: bmg_quest_linhas) ou repetivel (linhas que a lead acrescenta: bmg_op_linhas). visivel_se: {"servico":"S3"} '
  'ou {"pergunta":"chave","op":"igual|diferente|preenchida|vazia|contem","valor":…}. rotulo_item: texto no «o que falta» '
  '(repetível = o item; linhas = prefixo do rótulo da linha).';

CREATE TABLE public.bmg_quest_linhas (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  versao_id        uuid NOT NULL,
  organization_id  uuid NOT NULL,
  seccao_id        uuid NOT NULL,
  chave            text NOT NULL CHECK (chave ~ '^[a-z][a-z0-9_]{1,39}$'),
  rotulo           text NOT NULL CHECK (length(btrim(rotulo)) BETWEEN 1 AND 150),
  grupo            text NULL CHECK (grupo IS NULL OR length(grupo) <= 80),
  ordem            smallint NOT NULL DEFAULT 0,
  meta             jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(meta) = 'object'),
  demo             boolean NOT NULL DEFAULT false,
  CONSTRAINT bmg_quest_linhas_chave_uq UNIQUE (seccao_id, chave),
  CONSTRAINT bmg_quest_linhas_seccao_fkey FOREIGN KEY (seccao_id, versao_id)
    REFERENCES public.bmg_quest_seccoes(id, versao_id) ON DELETE CASCADE
);
CREATE INDEX bmg_quest_linhas_fk_idx ON public.bmg_quest_linhas (seccao_id, versao_id);
CREATE INDEX bmg_quest_linhas_org_idx ON public.bmg_quest_linhas (organization_id);
COMMENT ON TABLE public.bmg_quest_linhas IS
  'BMG Fase 2b: linhas fixas de uma secção «linhas» (p.ex. os 18 sistemas de manutenção, agrupados por área). meta dos sistemas: '
  '{"equipamento_tipo", "espaco_tipo"} — o equipamento e o espaço que a lead ganha cria.';

CREATE TABLE public.bmg_quest_perguntas (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  versao_id        uuid NOT NULL,
  organization_id  uuid NOT NULL,
  seccao_id        uuid NOT NULL,
  chave            text NOT NULL CHECK (chave ~ '^[a-z][a-z0-9_]{1,39}$'),
  rotulo           text NOT NULL CHECK (length(btrim(rotulo)) BETWEEN 1 AND 200),
  rotulo_item      text NULL CHECK (rotulo_item IS NULL OR length(rotulo_item) <= 200),
  ajuda            text NULL CHECK (ajuda IS NULL OR length(ajuda) <= 1000),
  tipo             text NOT NULL CHECK (tipo IN ('sim_nao', 'numero', 'texto', 'texto_longo', 'escolha_unica', 'escolha_multipla',
                                                 'data', 'foto')),
  papel_gate       text NULL CHECK (papel_gate IS NULL OR papel_gate IN ('icp', 'sql', 'ficha', 'diagnostico')),
  exige_positivo   boolean NOT NULL DEFAULT false,
  unidade          text NULL CHECK (unidade IS NULL OR length(unidade) <= 20),
  minimo           numeric NULL,
  maximo           numeric NULL,
  decimais         smallint NULL CHECK (decimais IS NULL OR decimais BETWEEN 0 AND 4),
  opcoes           jsonb NULL CHECK (opcoes IS NULL OR jsonb_typeof(opcoes) = 'array'),
  so_custos        boolean NOT NULL DEFAULT false,
  variavel         text NULL REFERENCES public.bmg_quest_variaveis(chave),
  visivel_se       jsonb NULL CHECK (visivel_se IS NULL OR jsonb_typeof(visivel_se) = 'object'),
  ordem            smallint NOT NULL DEFAULT 0,
  demo             boolean NOT NULL DEFAULT false,
  CONSTRAINT bmg_quest_perguntas_chave_uq UNIQUE (versao_id, chave),
  CONSTRAINT bmg_quest_perguntas_id_versao_key UNIQUE (id, versao_id),
  CONSTRAINT bmg_quest_perguntas_seccao_fkey FOREIGN KEY (seccao_id, versao_id)
    REFERENCES public.bmg_quest_seccoes(id, versao_id) ON DELETE CASCADE,
  CONSTRAINT bmg_quest_perguntas_limites CHECK (minimo IS NULL OR maximo IS NULL OR minimo <= maximo),
  CONSTRAINT bmg_quest_perguntas_positivo CHECK (NOT exige_positivo OR tipo = 'numero')
);
CREATE UNIQUE INDEX bmg_quest_perguntas_variavel_uq ON public.bmg_quest_perguntas (versao_id, variavel) WHERE variavel IS NOT NULL;
CREATE INDEX bmg_quest_perguntas_fk_idx ON public.bmg_quest_perguntas (seccao_id, versao_id);
CREATE INDEX bmg_quest_perguntas_org_idx ON public.bmg_quest_perguntas (organization_id);
CREATE INDEX bmg_quest_perguntas_var_idx ON public.bmg_quest_perguntas (variavel) WHERE variavel IS NOT NULL;
COMMENT ON TABLE public.bmg_quest_perguntas IS
  'BMG Fase 2b: perguntas. papel_gate: icp/sql (conta para o filtro: tem de ser «sim»), ficha (obrigatória para avançar para '
  'Diagnóstico: ficha a 100 %), diagnostico (obrigatória para avançar para Orçamento); NULL = informativa. exige_positivo: só '
  'conta se > 0. decimais: arredondamento ao gravar. so_custos: só com bmg.custos.ver ou bmg.metodo.ver. variavel: o que o '
  'código lê (bmg_quest_variaveis). Opções: [{"valor", "rotulo"}] (escolhas; em texto são sugestões). Em texto, maximo = n.º de carateres.';

-- ==============================================================================
-- 3. Respostas das leads
-- ==============================================================================
CREATE TABLE public.bmg_op_questionario (
  oportunidade_id  uuid PRIMARY KEY,
  organization_id  uuid NOT NULL,
  versao_id        uuid NOT NULL,
  fixada_em        timestamptz NOT NULL DEFAULT now(),
  demo             boolean NOT NULL DEFAULT false,
  CONSTRAINT bmg_op_questionario_op_fkey FOREIGN KEY (oportunidade_id, organization_id)
    REFERENCES public.bmg_oportunidades(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT bmg_op_questionario_versao_fkey FOREIGN KEY (versao_id, organization_id)
    REFERENCES public.bmg_quest_versoes(id, organization_id)
);
CREATE INDEX bmg_op_questionario_versao_idx ON public.bmg_op_questionario (versao_id, organization_id);
CREATE INDEX bmg_op_questionario_org_idx ON public.bmg_op_questionario (organization_id);
COMMENT ON TABLE public.bmg_op_questionario IS
  'BMG Fase 2b: a versão do questionário a que a lead está presa (fixada na 1.ª resposta; sem linha = a versão validada em vigor).';

CREATE TABLE public.bmg_op_linhas (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  oportunidade_id  uuid NOT NULL,
  organization_id  uuid NOT NULL,
  seccao_id        uuid NOT NULL REFERENCES public.bmg_quest_seccoes(id),
  ordem            smallint NOT NULL DEFAULT 0,
  criada_em        timestamptz NOT NULL DEFAULT now(),
  por              uuid NULL,
  demo             boolean NOT NULL DEFAULT false,
  CONSTRAINT bmg_op_linhas_op_fkey FOREIGN KEY (oportunidade_id, organization_id)
    REFERENCES public.bmg_oportunidades(id, organization_id) ON DELETE CASCADE
);
CREATE INDEX bmg_op_linhas_op_idx ON public.bmg_op_linhas (oportunidade_id, seccao_id, ordem);
CREATE INDEX bmg_op_linhas_fk_idx ON public.bmg_op_linhas (oportunidade_id, organization_id);
CREATE INDEX bmg_op_linhas_org_idx ON public.bmg_op_linhas (organization_id);
CREATE INDEX bmg_op_linhas_seccao_idx ON public.bmg_op_linhas (seccao_id);
COMMENT ON TABLE public.bmg_op_linhas IS 'BMG Fase 2b: linhas repetíveis de uma lead (zonas, tarefas FM, fotografias…). A ordem é a do ecrã.';

CREATE TABLE public.bmg_op_respostas (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  oportunidade_id  uuid NOT NULL,
  organization_id  uuid NOT NULL,
  versao_id        uuid NOT NULL,
  pergunta_id      uuid NOT NULL,
  linha_chave      text NOT NULL DEFAULT '',        -- secção «linhas»: a chave da linha fixa
  linha_id         uuid NULL REFERENCES public.bmg_op_linhas(id) ON DELETE CASCADE,   -- secção «repetivel»
  valor            jsonb NOT NULL CHECK (jsonb_typeof(valor) <> 'null'),
  so_custos        boolean NOT NULL DEFAULT false,
  respondida_em    timestamptz NOT NULL DEFAULT now(),
  por              uuid NULL,
  demo             boolean NOT NULL DEFAULT false,
  CONSTRAINT bmg_op_respostas_uq UNIQUE NULLS NOT DISTINCT (oportunidade_id, pergunta_id, linha_chave, linha_id),
  CONSTRAINT bmg_op_respostas_op_fkey FOREIGN KEY (oportunidade_id, organization_id)
    REFERENCES public.bmg_oportunidades(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT bmg_op_respostas_pergunta_fkey FOREIGN KEY (pergunta_id, versao_id)
    REFERENCES public.bmg_quest_perguntas(id, versao_id)
);
CREATE INDEX bmg_op_respostas_fk_idx ON public.bmg_op_respostas (oportunidade_id, organization_id);
CREATE INDEX bmg_op_respostas_org_idx ON public.bmg_op_respostas (organization_id);
CREATE INDEX bmg_op_respostas_pergunta_idx ON public.bmg_op_respostas (pergunta_id, versao_id);
CREATE INDEX bmg_op_respostas_linha_idx ON public.bmg_op_respostas (linha_id) WHERE linha_id IS NOT NULL;
COMMENT ON TABLE public.bmg_op_respostas IS
  'BMG Fase 2b: respostas das leads, ligadas à pergunta e à versão do questionário. Só por RPC. so_custos copia a pergunta '
  '(a política de leitura esconde-as a quem não vê custos).';

-- ==============================================================================
-- 4. Gatilhos (módulo; imutabilidade das versões validadas)
-- ==============================================================================
CREATE TRIGGER trg_bmg_quest_versoes_updated_at BEFORE UPDATE ON public.bmg_quest_versoes
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
DO $trg$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['bmg_quest_versoes', 'bmg_quest_seccoes', 'bmg_quest_linhas', 'bmg_quest_perguntas',
                           'bmg_op_questionario', 'bmg_op_linhas', 'bmg_op_respostas'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OF organization_id ON public.%I FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo()',
                   'trg_' || t || '_00_org_modulo', t);
  END LOOP;
END;
$trg$;

-- Uma secção, linha ou pergunta só muda (ou nasce, ou se apaga) numa versão em rascunho.
CREATE FUNCTION public.bmg_quest_trg_imutavel()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_estado text;
BEGIN
  SELECT estado INTO v_estado FROM public.bmg_quest_versoes
   WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.versao_id ELSE NEW.versao_id END;
  -- a versão já não existe (apagar um rascunho em cascata): deixa passar
  IF v_estado IS NULL AND TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  IF v_estado IS DISTINCT FROM 'rascunho' THEN
    RAISE EXCEPTION 'BMG102: Uma versão validada do questionário não se altera: crie uma versão nova.' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.versao_id <> OLD.versao_id THEN
    RAISE EXCEPTION 'BMG102: não se muda uma pergunta de versão.' USING ERRCODE = '23514';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$function$;
DO $trg2$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['bmg_quest_seccoes', 'bmg_quest_linhas', 'bmg_quest_perguntas'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.bmg_quest_trg_imutavel()',
                   'trg_' || t || '_10_imutavel', t);
  END LOOP;
END;
$trg2$;

-- ==============================================================================
-- 5. Privilégios e RLS (só leitura; escrita só por RPC)
-- ==============================================================================
REVOKE ALL ON public.bmg_quest_variaveis, public.bmg_quest_versoes, public.bmg_quest_seccoes, public.bmg_quest_linhas,
              public.bmg_quest_perguntas, public.bmg_op_questionario, public.bmg_op_linhas, public.bmg_op_respostas
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.bmg_quest_variaveis, public.bmg_quest_versoes, public.bmg_quest_seccoes, public.bmg_quest_linhas,
                public.bmg_quest_perguntas, public.bmg_op_questionario, public.bmg_op_linhas, public.bmg_op_respostas
  TO authenticated;
GRANT ALL ON public.bmg_quest_variaveis, public.bmg_quest_versoes, public.bmg_quest_seccoes, public.bmg_quest_linhas,
             public.bmg_quest_perguntas, public.bmg_op_questionario, public.bmg_op_linhas, public.bmg_op_respostas
  TO service_role;

ALTER TABLE public.bmg_quest_variaveis  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_quest_versoes    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_quest_seccoes    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_quest_linhas     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_quest_perguntas  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_op_questionario  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_op_linhas        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_op_respostas     ENABLE ROW LEVEL SECURITY;

CREATE POLICY bmg_quest_variaveis_ler ON public.bmg_quest_variaveis AS PERMISSIVE FOR SELECT TO authenticated
USING ((SELECT EXISTS (SELECT 1 FROM public.bmg_orgs_com_perm('bmg.metodo.ver')))
       OR (SELECT EXISTS (SELECT 1 FROM public.bmg_orgs_com_perm('bmg.comercial.ver'))));
DO $rls$
DECLARE
  t text;
BEGIN
  -- configuração: quem configura (metodo.ver) ou quem responde (comercial.ver) na empresa
  FOREACH t IN ARRAY ARRAY['bmg_quest_versoes', 'bmg_quest_seccoes', 'bmg_quest_linhas', 'bmg_quest_perguntas'] LOOP
    EXECUTE format('CREATE POLICY %I ON public.%I AS PERMISSIVE FOR SELECT TO authenticated '
                   'USING (organization_id IN (SELECT public.bmg_orgs_com_perm(''bmg.metodo.ver'')) '
                   'OR organization_id IN (SELECT public.bmg_orgs_com_perm(''bmg.comercial.ver'')))', t || '_ler', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['bmg_op_questionario', 'bmg_op_linhas'] LOOP
    EXECUTE format('CREATE POLICY %I ON public.%I AS PERMISSIVE FOR SELECT TO authenticated '
                   'USING (organization_id IN (SELECT public.bmg_orgs_com_perm(''bmg.comercial.ver'')))', t || '_ler', t);
  END LOOP;
END;
$rls$;
-- respostas: bmg.comercial.ver; as de custo (€ por visita) também exigem bmg.custos.ver ou bmg.metodo.ver
CREATE POLICY bmg_op_respostas_ler ON public.bmg_op_respostas AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.comercial.ver'))
       AND (NOT so_custos
            OR organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.custos.ver'))
            OR organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.metodo.ver'))));

-- ==============================================================================
-- 6. Semente: as perguntas fixas da F2, tal e qual (versão 1)
-- ==============================================================================
-- Insere numa versão EM RASCUNHO o questionário de hoje: ICP 5 + SQL 5 (bmg_checklist_def), ficha de levantamento (campos de
-- bmg_levantamentos, zonas, tarefas FM, os 18 sistemas de bmg_lev_sistema_def, fotografias) e diagnóstico (3 campos).
-- Textos, ordem, limites e decimais = os das colunas/CHECKs da F2; itens do «o que falta» = os de bmg_op_ficha_itens.
CREATE FUNCTION public.bmg_quest_semear_v1(p_versao uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v public.bmg_quest_versoes%ROWTYPE;
  s uuid;
  k_tarefas constant jsonb := '[{"valor": "Vistorias ao edifício", "rotulo": "Vistorias ao edifício"},
                                {"valor": "Reuniões com o cliente", "rotulo": "Reuniões com o cliente"},
                                {"valor": "Relatórios mensais", "rotulo": "Relatórios mensais"},
                                {"valor": "Gestão de fornecedores", "rotulo": "Gestão de fornecedores"},
                                {"valor": "Auditorias de serviço", "rotulo": "Auditorias de serviço"}]';
  k_existe constant jsonb := '{"pergunta": "sist_existe", "op": "igual", "valor": true}';
BEGIN
  SELECT * INTO STRICT v FROM public.bmg_quest_versoes WHERE id = p_versao;
  IF v.estado <> 'rascunho' THEN RAISE EXCEPTION 'BMG102: só se semeia um rascunho.'; END IF;

  -- ---------------------------------------------------------------- ICP e SQL (bmg_checklist_def)
  INSERT INTO public.bmg_quest_seccoes (versao_id, organization_id, questionario, chave, titulo, ajuda, ordem, modo, separador, demo)
  VALUES (v.id, v.organization_id, 'icp', 'icp', 'Filtro ICP', 'Todas «sim» → MQL. Alguma «não» → Não qualificada, com motivo.',
          1, 'simples', 'qualificacao', v.demo)
  RETURNING id INTO s;
  INSERT INTO public.bmg_quest_perguntas (versao_id, organization_id, seccao_id, chave, rotulo, tipo, papel_gate, ordem, demo)
  SELECT v.id, v.organization_id, s, d.chave, d.texto, 'sim_nao', 'icp', d.ordem, v.demo
    FROM public.bmg_checklist_def d WHERE d.tipo = 'icp';
  INSERT INTO public.bmg_quest_seccoes (versao_id, organization_id, questionario, chave, titulo, ajuda, ordem, modo, separador, demo)
  VALUES (v.id, v.organization_id, 'sql', 'sql', 'Critérios SQL na R1',
          'Os cinco critérios têm de ser «sim». A visita de levantamento só se agenda com SQL.', 2, 'simples', 'qualificacao', v.demo)
  RETURNING id INTO s;
  INSERT INTO public.bmg_quest_perguntas (versao_id, organization_id, seccao_id, chave, rotulo, tipo, papel_gate, ordem, demo)
  SELECT v.id, v.organization_id, s, d.chave, d.texto, 'sim_nao', 'sql', d.ordem, v.demo
    FROM public.bmg_checklist_def d WHERE d.tipo = 'sql';

  -- ---------------------------------------------------------------- ficha de levantamento
  -- 1. Limpeza · zonas (S3)
  INSERT INTO public.bmg_quest_seccoes (versao_id, organization_id, questionario, chave, titulo, ajuda, ordem, modo, separador,
                                        rotulo_item, visivel_se, demo)
  VALUES (v.id, v.organization_id, 'levantamento', 'limpeza_zonas', 'Limpeza · zonas',
          'Cenário 1 = pouco mobiliário · 2 = muito mobiliário · 3 = só pós-obra.', 11, 'repetivel', 'limpeza',
          'Zonas de limpeza com área e cenário', '{"servico": "S3"}', v.demo)
  RETURNING id INTO s;
  INSERT INTO public.bmg_quest_perguntas (versao_id, organization_id, seccao_id, chave, rotulo, tipo, papel_gate, exige_positivo,
                                          unidade, minimo, maximo, decimais, opcoes, variavel, ordem, demo) VALUES
    (v.id, v.organization_id, s, 'zona_nome',    'Zona',               'texto',         NULL,    false, NULL,           NULL, 150,     NULL, NULL, 'zonas.zona',         1, v.demo),
    (v.id, v.organization_id, s, 'zona_area',    'Área',               'numero',        'ficha', true,  'm²',           0,    1000000, 2,    NULL, 'zonas.area_m2',      2, v.demo),
    (v.id, v.organization_id, s, 'zona_cenario', 'Cenário',            'escolha_unica', 'ficha', false, NULL,           NULL, NULL,    NULL,
       '[{"valor": 1, "rotulo": "1 · pouco mobiliário"}, {"valor": 2, "rotulo": "2 · muito mobiliário"}, {"valor": 3, "rotulo": "3 · só pós-obra"}]',
       'zonas.cenario', 3, v.demo),
    (v.id, v.organization_id, s, 'zona_vezes',   'Frequência semanal', 'numero',        'ficha', true,  'vezes/semana', 0,    21,      1,    NULL, 'zonas.vezes_semana', 4, v.demo);
  -- 2. Limpeza · operação (S3)
  INSERT INTO public.bmg_quest_seccoes (versao_id, organization_id, questionario, chave, titulo, ordem, modo, separador, visivel_se, demo)
  VALUES (v.id, v.organization_id, 'levantamento', 'limpeza_operacao', 'Limpeza · operação', 12, 'simples', 'limpeza',
          '{"servico": "S3"}', v.demo)
  RETURNING id INTO s;
  INSERT INTO public.bmg_quest_perguntas (versao_id, organization_id, seccao_id, chave, rotulo, rotulo_item, tipo, papel_gate,
                                          unidade, minimo, maximo, decimais, variavel, ordem, demo) VALUES
    (v.id, v.organization_id, s, 'oper_utilizadores', 'N.º de utilizadores',         NULL,                   'numero', 'ficha', NULL, 0, 100000,  0, 'oper.utilizadores', 1, v.demo),
    (v.id, v.organization_id, s, 'oper_dias',         'Dias de operação por semana', NULL,                   'numero', 'ficha', NULL, 0, 7,       0, 'oper.dias',         2, v.demo),
    (v.id, v.organization_id, s, 'oper_wc',           'N.º de WC',                   NULL,                   'numero', 'ficha', NULL, 0, 10000,   0, 'oper.wc',           3, v.demo),
    (v.id, v.organization_id, s, 'oper_cestos',       'Cestos',                      NULL,                   'numero', 'ficha', NULL, 0, 100000,  0, 'oper.cestos',       4, v.demo),
    (v.id, v.organization_id, s, 'oper_contentores',  'Contentores',                 NULL,                   'numero', 'ficha', NULL, 0, 10000,   0, 'oper.contentores',  5, v.demo),
    (v.id, v.organization_id, s, 'oper_garagem',      'Garagem lavável',             'Garagem lavável (m²)', 'numero', 'ficha', 'm²', 0, 1000000, 2, 'oper.garagem_m2',   6, v.demo),
    (v.id, v.organization_id, s, 'oper_alcatifa',     'Alcatifa',                    'Alcatifa (m²)',        'numero', 'ficha', 'm²', 0, 1000000, 2, 'oper.alcatifa_m2',  7, v.demo),
    (v.id, v.organization_id, s, 'oper_distancia',    'Distância',                   'Distância (km)',       'numero', 'ficha', 'km', 0, 10000,   2, 'oper.distancia_km', 8, v.demo);
  -- 3. Facility Management · tarefas (sempre)
  INSERT INTO public.bmg_quest_seccoes (versao_id, organization_id, questionario, chave, titulo, ajuda, ordem, modo, separador,
                                        rotulo_item, demo)
  VALUES (v.id, v.organization_id, 'levantamento', 'fm_tarefas', 'Facility Management · tarefas',
          'Tarefas de gestão com a frequência anual.', 13, 'repetivel', 'fm', 'Tarefas de gestão FM', v.demo)
  RETURNING id INTO s;
  INSERT INTO public.bmg_quest_perguntas (versao_id, organization_id, seccao_id, chave, rotulo, tipo, papel_gate, exige_positivo,
                                          unidade, minimo, maximo, decimais, opcoes, variavel, ordem, demo) VALUES
    (v.id, v.organization_id, s, 'fm_tarefa', 'Tarefa de gestão', 'texto',  'ficha', false, NULL, NULL, 150,  NULL, k_tarefas, 'fm_tarefas.tarefa',    1, v.demo),
    (v.id, v.organization_id, s, 'fm_vezes',  'Vezes por ano',    'numero', 'ficha', true,  NULL, 0,    3650, 1,    NULL,      'fm_tarefas.vezes_ano', 2, v.demo),
    (v.id, v.organization_id, s, 'fm_horas',  'Horas por vez',    'numero', NULL,    false, 'h',  0,    1000, 2,    NULL,      'fm_tarefas.horas',     3, v.demo);
  -- 4. Facility Management · reporting (sempre)
  INSERT INTO public.bmg_quest_seccoes (versao_id, organization_id, questionario, chave, titulo, ordem, modo, separador, demo)
  VALUES (v.id, v.organization_id, 'levantamento', 'fm_reporting', 'Facility Management · reporting', 14, 'simples', 'fm', v.demo)
  RETURNING id INTO s;
  INSERT INTO public.bmg_quest_perguntas (versao_id, organization_id, seccao_id, chave, rotulo, tipo, papel_gate, maximo, variavel, ordem, demo)
  VALUES (v.id, v.organization_id, s, 'fm_reporting', 'Requisitos de reporting', 'texto_longo', 'ficha', 2000, 'fm_reporting', 1, v.demo);
  -- 5. Manutenção · 6 áreas (S2): 18 linhas fixas
  INSERT INTO public.bmg_quest_seccoes (versao_id, organization_id, questionario, chave, titulo, ajuda, ordem, modo, separador,
                                        rotulo_item, visivel_se, demo)
  VALUES (v.id, v.organization_id, 'levantamento', 'manutencao', 'Manutenção · 6 áreas',
          'Por sistema: existe, unidades, quem executa (BM24 ou subcontrato), visitas por ano e horas ou € por visita.', 15, 'linhas',
          'manutencao', 'Manutenção · ', '{"servico": "S2"}', v.demo)
  RETURNING id INTO s;
  INSERT INTO public.bmg_quest_linhas (versao_id, organization_id, seccao_id, chave, rotulo, grupo, ordem, meta, demo)
  SELECT v.id, v.organization_id, s, d.chave, d.rotulo, d.area, row_number() OVER (ORDER BY d.area_ordem, d.ordem),
         jsonb_build_object('equipamento_tipo', d.equipamento_tipo, 'espaco_tipo', d.espaco_tipo), v.demo
    FROM public.bmg_lev_sistema_def d;
  INSERT INTO public.bmg_quest_perguntas (versao_id, organization_id, seccao_id, chave, rotulo, tipo, papel_gate, exige_positivo,
                                          unidade, minimo, maximo, decimais, opcoes, so_custos, variavel, visivel_se, ordem, demo) VALUES
    (v.id, v.organization_id, s, 'sist_existe',   'Existe',                     'sim_nao',       'ficha', false, NULL, NULL, NULL,    NULL, NULL, false, 'sistemas.existe',       NULL,     1, v.demo),
    (v.id, v.organization_id, s, 'sist_unidades', 'Unidades',                   'numero',        'ficha', true,  NULL, 0,    100000,  0,    NULL, false, 'sistemas.unidades',     k_existe, 2, v.demo),
    (v.id, v.organization_id, s, 'sist_executa',  'Quem executa',               'escolha_unica', NULL,    false, NULL, NULL, NULL,    NULL,
       '[{"valor": "bm24", "rotulo": "BM24"}, {"valor": "subcontrato", "rotulo": "Subcontrato"}]', false, 'sistemas.executa', k_existe, 3, v.demo),
    (v.id, v.organization_id, s, 'sist_visitas',  'Visitas por ano',            'numero',        'ficha', true,  NULL, 0,    365,     0,    NULL, false, 'sistemas.visitas_ano',  k_existe, 4, v.demo),
    (v.id, v.organization_id, s, 'sist_horas',    'Horas por visita (BM24)',    'numero',        'ficha', true,  'h',  0,    1000,    2,    NULL, false, 'sistemas.horas_visita',
       '{"pergunta": "sist_executa", "op": "diferente", "valor": "subcontrato"}', 5, v.demo),
    (v.id, v.organization_id, s, 'sist_euro',     '€ por visita (subcontrato)', 'numero',        'ficha', true,  '€',  0,    1000000, 2,    NULL, true,  'sistemas.euro_visita',
       '{"pergunta": "sist_executa", "op": "igual", "valor": "subcontrato"}', 6, v.demo);
  -- 6. Concierge (S4)
  INSERT INTO public.bmg_quest_seccoes (versao_id, organization_id, questionario, chave, titulo, ordem, modo, separador, visivel_se, demo)
  VALUES (v.id, v.organization_id, 'levantamento', 'concierge', 'Concierge', 16, 'simples', 'concierge', '{"servico": "S4"}', v.demo)
  RETURNING id INTO s;
  INSERT INTO public.bmg_quest_perguntas (versao_id, organization_id, seccao_id, chave, rotulo, rotulo_item, tipo, papel_gate,
                                          unidade, minimo, maximo, decimais, variavel, ordem, demo) VALUES
    (v.id, v.organization_id, s, 'conc_postos', 'Postos simultâneos',              'Concierge · Postos simultâneos', 'numero',  'ficha', NULL, 0,    20,   0,    'conc.postos',            1, v.demo),
    (v.id, v.organization_id, s, 'conc_horas',  'Horas por dia',                   'Concierge · Horas por dia',      'numero',  'ficha', 'h',  0,    24,   1,    'conc.horas_dia',         2, v.demo),
    (v.id, v.organization_id, s, 'conc_dias',   'Dias por semana',                 'Concierge · Dias por semana',    'numero',  'ficha', NULL, 0,    7,    0,    'conc.dias_semana',       3, v.demo),
    (v.id, v.organization_id, s, 'conc_seg',    'Segurança noturna (subcontrato)', 'Concierge · Segurança noturna',  'sim_nao', 'ficha', NULL, NULL, NULL, NULL, 'conc.seguranca_noturna', 4, v.demo);
  -- 7. Transversal (sempre)
  INSERT INTO public.bmg_quest_seccoes (versao_id, organization_id, questionario, chave, titulo, ordem, modo, separador, demo)
  VALUES (v.id, v.organization_id, 'levantamento', 'transversal', 'Transversal', 17, 'simples', 'transversal', v.demo)
  RETURNING id INTO s;
  INSERT INTO public.bmg_quest_perguntas (versao_id, organization_id, seccao_id, chave, rotulo, tipo, papel_gate, maximo, opcoes, variavel, ordem, demo) VALUES
    (v.id, v.organization_id, s, 'trans_nivel',     'Nível do edifício',                            'escolha_unica', 'ficha', NULL,
       '[{"valor": "Standard", "rotulo": "Standard"}, {"valor": "Premium", "rotulo": "Premium"}, {"valor": "Luxury", "rotulo": "Luxury"}]',
       'trans.nivel', 1, v.demo),
    (v.id, v.organization_id, s, 'trans_janelas',   'Janelas de intervenção',                       'texto',         'ficha', 1000, NULL, 'trans.janelas',   2, v.demo),
    (v.id, v.organization_id, s, 'trans_fronteira', 'Fronteira de responsabilidade com o senhorio', 'texto_longo',   'ficha', 2000, NULL, 'trans.fronteira', 3, v.demo);
  -- 8. Fotografias legendadas (sempre)
  INSERT INTO public.bmg_quest_seccoes (versao_id, organization_id, questionario, chave, titulo, ordem, modo, separador, rotulo_item, demo)
  VALUES (v.id, v.organization_id, 'levantamento', 'fotos', 'Fotografias legendadas', 18, 'repetivel', 'fotos', 'Fotografias legendadas', v.demo)
  RETURNING id INTO s;
  INSERT INTO public.bmg_quest_perguntas (versao_id, organization_id, seccao_id, chave, rotulo, ajuda, tipo, papel_gate, maximo, variavel, ordem, demo)
  VALUES (v.id, v.organization_id, s, 'foto', 'Fotografia', 'Cada fotografia leva uma legenda.', 'foto', 'ficha', 300, 'fotos.foto', 1, v.demo);

  -- ---------------------------------------------------------------- diagnóstico
  INSERT INTO public.bmg_quest_seccoes (versao_id, organization_id, questionario, chave, titulo, ajuda, ordem, modo, separador, demo)
  VALUES (v.id, v.organization_id, 'diagnostico', 'diagnostico', 'Diagnóstico',
          'O que ouvimos e vimos no levantamento. Alimenta o diapositivo 04 da proposta: Problemas → Solução → Resultado.',
          21, 'simples', 'diagnostico', v.demo)
  RETURNING id INTO s;
  INSERT INTO public.bmg_quest_perguntas (versao_id, organization_id, seccao_id, chave, rotulo, tipo, papel_gate, maximo, variavel, ordem, demo) VALUES
    (v.id, v.organization_id, s, 'diag_problemas', 'Problemas', 'texto_longo', 'diagnostico', 4000, 'diag.problemas', 1, v.demo),
    (v.id, v.organization_id, s, 'diag_solucao',   'Solução',   'texto_longo', 'diagnostico', 4000, 'diag.solucao',   2, v.demo),
    (v.id, v.organization_id, s, 'diag_resultado', 'Resultado', 'texto_longo', 'diagnostico', 4000, 'diag.resultado', 3, v.demo);
END;
$function$;

-- Versão 1 VALIDADA para cada BMGest com o Comercial ativo (hoje: uma). Validada pela migração: são as perguntas já em uso.
DO $semente$
DECLARE
  r record;
  v_id uuid;
BEGIN
  FOR r IN SELECT op.organization_id FROM public.org_perfil op
            WHERE op.tipo_negocio = 'gestao_fm' AND public.org_modulo_ativo(op.organization_id, 'bmg_comercial')
              AND public.org_modulo_ativo(op.organization_id, 'bmg_edificios') LOOP
    INSERT INTO public.bmg_quest_versoes (organization_id, versao, estado, nota)
    VALUES (r.organization_id, 1, 'rascunho',
            'Versão 1: as perguntas fixas da Fase 2 (ICP, SQL, ficha de levantamento e diagnóstico), tal como estavam. '
            'Validada pela migração 20270163100000.')
    RETURNING id INTO v_id;
    PERFORM public.bmg_quest_semear_v1(v_id);
    UPDATE public.bmg_quest_versoes SET estado = 'validada', validado_em = now(),
           validado_por_nome = 'Perguntas fixas da Fase 2 (migração)' WHERE id = v_id;
  END LOOP;
END;
$semente$;

-- ==============================================================================
-- 7. Privilégios das funções (internas: sem EXECUTE para clientes)
-- ==============================================================================
REVOKE ALL ON FUNCTION public.bmg_quest_trg_imutavel() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_quest_semear_v1(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_quest_semear_v1(uuid) TO service_role;

-- ==============================================================================
-- 8. Verificação final
-- ==============================================================================
DO $verificar$
DECLARE
  t text;
  v_org uuid;
BEGIN
  IF (SELECT count(*) FROM public.bmg_quest_variaveis) <> 33 THEN RAISE EXCEPTION 'V1: catálogo de variáveis incompleto.'; END IF;
  FOR v_org IN SELECT organization_id FROM public.bmg_quest_versoes LOOP
    IF (SELECT count(*) FROM public.bmg_quest_perguntas p JOIN public.bmg_quest_versoes v ON v.id = p.versao_id
         WHERE v.organization_id = v_org AND v.versao = 1) <> 5 + 5 + 4 + 8 + 3 + 1 + 6 + 4 + 3 + 1 + 3
       OR (SELECT count(*) FROM public.bmg_quest_linhas l JOIN public.bmg_quest_versoes v ON v.id = l.versao_id
            WHERE v.organization_id = v_org AND v.versao = 1) <> 18
       OR (SELECT count(*) FROM public.bmg_quest_perguntas p JOIN public.bmg_quest_versoes v ON v.id = p.versao_id
            JOIN public.bmg_quest_variaveis x ON x.chave = p.variavel
            WHERE v.organization_id = v_org AND v.versao = 1) <> 33 THEN
      RAISE EXCEPTION 'V1: a versão 1 de % não tem as 43 perguntas, as 18 linhas e as 33 variáveis.', v_org;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM public.bmg_quest_versoes WHERE estado <> 'validada') THEN RAISE EXCEPTION 'V1: v1 por validar.'; END IF;
  FOREACH t IN ARRAY ARRAY['bmg_quest_variaveis', 'bmg_quest_versoes', 'bmg_quest_seccoes', 'bmg_quest_linhas', 'bmg_quest_perguntas',
                           'bmg_op_questionario', 'bmg_op_linhas', 'bmg_op_respostas'] LOOP
    IF has_table_privilege('anon', 'public.' || t, 'SELECT')
       OR has_table_privilege('authenticated', 'public.' || t, 'INSERT,UPDATE,DELETE') THEN
      RAISE EXCEPTION 'V2: privilégios de tabela a mais em %.', t;
    END IF;
  END LOOP;
  IF has_function_privilege('authenticated', 'public.bmg_quest_semear_v1(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V3: privilégios de função a mais.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relname LIKE 'bmg\_%' AND c.relkind = 'r' AND NOT c.relrowsecurity) THEN
    RAISE EXCEPTION 'V4: há tabelas bmg_* sem RLS.';
  END IF;
  -- tentar alterar a versão validada tem de falhar
  BEGIN
    UPDATE public.bmg_quest_perguntas SET rotulo = rotulo || ' ' WHERE chave = 'nicho';
    RAISE EXCEPTION 'V5: a versão validada deixou-se alterar.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END;
$verificar$;

COMMIT;
