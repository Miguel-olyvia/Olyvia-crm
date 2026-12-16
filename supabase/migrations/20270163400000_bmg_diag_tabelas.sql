-- ==============================================================================
-- 20270163400000 — BMG-Services, F2e (1/3): diagnóstico estruturado — tabelas, biblioteca de problemas típicos (v1 validada)
-- ==============================================================================
-- Aplicada na base RH (uetjghdkwbywbftedtth) pela rhq.ps1, com registo manual em schema_migrations (sem db push).
-- Pedido do utilizador (16/12/2026): o diagnóstico da lead de edifícios deixa de ser 3 textos livres (Problemas, Solução,
-- Resultado) e passa a uma lista de PROBLEMAS por lead, com uma biblioteca de problemas típicos editável pela Direção.
-- Desenho: vault/olyvia-edificios/f2e-diagnostico.md. Depende da F2/F2b/F2c/F2d (20270163000000 … 20270163300000).
--
-- O que cria (só objetos NOVOS; nenhuma tabela, coluna, política ou função existente é alterada aqui):
--  · bmg_diag_bib_versoes   versões da biblioteca por empresa (BMGest): rascunho → validada (Direção) → substituida.
--                           Modelo igual ao do Método e do questionário. À parte do questionário (ver o desenho): as leads
--                           estão presas à versão do questionário, mas as sugestões leem sempre a biblioteca EM VIGOR.
--  · bmg_diag_bib_itens     os problemas típicos de cada versão: título, área, gravidade típica, serviço, solução e
--                           resultado sugeridos e as regras de sugestão (nichos, serviços, respostas ao questionário).
--  · bmg_op_problemas       os problemas de cada lead (uma linha por problema).
--  · Gatilhos: imutabilidade da biblioteca validada; no máximo 4 problemas «vai para a proposta» por lead.
--  · Semeia a BIBLIOTECA v1 VALIDADA (24 problemas típicos tirados da formação BMG-Services, módulos 1 a 3).
-- Reversão: supabase/rascunhos/f2e/REVERTER-f2e.sql.
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_oportunidades') IS NULL OR to_regclass('public.bmg_quest_versoes') IS NULL
     OR to_regclass('public.bmg_op_linhas') IS NULL OR to_regclass('public.bmg_op_proposta_conteudos') IS NULL
     OR to_regprocedure('public.bmg_trg_org_modulo()') IS NULL OR to_regprocedure('public.bmg_orgs_com_perm(text)') IS NULL
     OR to_regprocedure('public.bmg_quest_em_vigor(uuid)') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam a F2, a F2b ou a F2d (20270163000000 … 20270163300000).';
  END IF;
  IF (SELECT count(*) FROM public.anew_permissions WHERE code IN ('bmg.metodo.ver', 'bmg.metodo.editar', 'bmg.metodo.validar',
        'bmg.comercial.ver', 'bmg.comercial.editar')) <> 5 THEN
    RAISE EXCEPTION 'G1: faltam permissões bmg.metodo.* / bmg.comercial.*.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND (c.relname LIKE 'bmg\_diag\_%' OR c.relname = 'bmg_op_problemas')) THEN
    RAISE EXCEPTION 'G2: já existem tabelas desta migração.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname LIKE 'bmg\_diag\_%') THEN
    RAISE EXCEPTION 'G2: já há funções bmg_diag_* (nunca CREATE OR REPLACE aqui).';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. Biblioteca de problemas típicos (versões)
-- ==============================================================================
CREATE TABLE public.bmg_diag_bib_versoes (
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
  CONSTRAINT bmg_diag_bib_versoes_id_org_key UNIQUE (id, organization_id),
  CONSTRAINT bmg_diag_bib_versoes_uq UNIQUE (organization_id, versao),
  CONSTRAINT bmg_diag_bib_versoes_validada CHECK ((estado = 'rascunho') = (validado_em IS NULL)),
  CONSTRAINT bmg_diag_bib_versoes_substituida CHECK ((estado = 'substituida') = (substituida_em IS NOT NULL))
);
CREATE UNIQUE INDEX bmg_diag_bib_versoes_uma_validada_uq ON public.bmg_diag_bib_versoes (organization_id) WHERE estado = 'validada';
CREATE UNIQUE INDEX bmg_diag_bib_versoes_um_rascunho_uq ON public.bmg_diag_bib_versoes (organization_id) WHERE estado = 'rascunho';
COMMENT ON TABLE public.bmg_diag_bib_versoes IS
  'BMG F2e: versões da biblioteca de problemas típicos do diagnóstico. rascunho → validada (Direção, bmg.metodo.validar) → '
  'substituida. Validada/substituída = imutável (gatilho nos itens). As sugestões às leads leem sempre a versão validada.';

CREATE TABLE public.bmg_diag_bib_itens (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  versao_id        uuid NOT NULL,
  organization_id  uuid NOT NULL,
  codigo           text NOT NULL CHECK (codigo ~ '^[a-z][a-z0-9_]{1,59}$'),
  titulo           text NOT NULL CHECK (length(btrim(titulo)) BETWEEN 1 AND 300),
  area             text NOT NULL CHECK (area IN ('limpeza', 'manutencao', 'gestao_fm', 'portaria', 'custos', 'outra')),
  gravidade        text NOT NULL DEFAULT 'media' CHECK (gravidade IN ('alta', 'media', 'baixa')),
  servico          text NULL CHECK (servico IS NULL OR servico IN ('S1', 'S2', 'S3', 'S4')),
  solucao          text NULL CHECK (solucao IS NULL OR length(solucao) <= 2000),
  resultado        text NULL CHECK (resultado IS NULL OR length(resultado) <= 2000),
  regras           jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(regras) = 'object'),
  ordem            smallint NOT NULL DEFAULT 0,
  demo             boolean NOT NULL DEFAULT false,
  CONSTRAINT bmg_diag_bib_itens_codigo_uq UNIQUE (versao_id, codigo),
  CONSTRAINT bmg_diag_bib_itens_versao_fkey FOREIGN KEY (versao_id, organization_id)
    REFERENCES public.bmg_diag_bib_versoes(id, organization_id) ON DELETE CASCADE
);
CREATE INDEX bmg_diag_bib_itens_fk_idx ON public.bmg_diag_bib_itens (versao_id, organization_id);
CREATE INDEX bmg_diag_bib_itens_org_idx ON public.bmg_diag_bib_itens (organization_id);
COMMENT ON TABLE public.bmg_diag_bib_itens IS
  'BMG F2e: problemas típicos de uma versão da biblioteca. codigo = chave estável entre versões (a lead não volta a receber a '
  'sugestão de um código que já tem). regras (todas as partes presentes têm de bater; sem regras = aplica-se a todas as leads): '
  '{"nichos": [..] (o nicho da lead é um deles), "servicos": ["S2", ..] (a lead pediu algum; o S1 conta sempre), '
  '"perguntas": [{"variavel": "sistemas.existe" | "pergunta": "chave", "linha": "elevadores", "op": "igual|diferente|preenchida|'
  'vazia|contem|maior|menor", "valor": ..}], "perguntas_modo": "todas" (omissão) | "alguma"}.';

-- ==============================================================================
-- 2. Problemas das leads
-- ==============================================================================
CREATE TABLE public.bmg_op_problemas (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  oportunidade_id      uuid NOT NULL,
  organization_id      uuid NOT NULL,
  titulo               text NOT NULL CHECK (length(btrim(titulo)) BETWEEN 1 AND 500),
  area                 text NOT NULL DEFAULT 'outra' CHECK (area IN ('limpeza', 'manutencao', 'gestao_fm', 'portaria', 'custos', 'outra')),
  gravidade            text NOT NULL DEFAULT 'media' CHECK (gravidade IN ('alta', 'media', 'baixa')),
  espaco_texto         text NULL CHECK (espaco_texto IS NULL OR length(espaco_texto) <= 200),
  espaco_linha_id      uuid NULL REFERENCES public.bmg_op_linhas(id) ON DELETE SET NULL,
  prova_citacao        text NULL CHECK (prova_citacao IS NULL OR length(prova_citacao) <= 1000),
  prova_foto_linha_id  uuid NULL REFERENCES public.bmg_op_linhas(id) ON DELETE SET NULL,
  servico              text NULL CHECK (servico IS NULL OR servico IN ('S1', 'S2', 'S3', 'S4')),
  solucao              text NULL CHECK (solucao IS NULL OR length(solucao) <= 2000),
  resultado            text NULL CHECK (resultado IS NULL OR length(resultado) <= 2000),
  ordem                smallint NOT NULL DEFAULT 0,
  na_proposta          boolean NOT NULL DEFAULT false,
  origem               text NOT NULL DEFAULT 'manual' CHECK (origem IN ('manual', 'sugestao', 'migracao')),
  origem_item_id       uuid NULL REFERENCES public.bmg_diag_bib_itens(id) ON DELETE SET NULL,
  origem_codigo        text NULL CHECK (origem_codigo IS NULL OR origem_codigo ~ '^[a-z][a-z0-9_]{1,59}$'),
  criado_em            timestamptz NOT NULL DEFAULT now(),
  criado_por           uuid NULL,
  atualizado_em        timestamptz NOT NULL DEFAULT now(),
  atualizado_por       uuid NULL,
  demo                 boolean NOT NULL DEFAULT false,
  CONSTRAINT bmg_op_problemas_op_fkey FOREIGN KEY (oportunidade_id, organization_id)
    REFERENCES public.bmg_oportunidades(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT bmg_op_problemas_sugestao CHECK (origem <> 'sugestao' OR origem_codigo IS NOT NULL)
);
CREATE INDEX bmg_op_problemas_op_idx ON public.bmg_op_problemas (oportunidade_id, ordem);
CREATE INDEX bmg_op_problemas_fk_idx ON public.bmg_op_problemas (oportunidade_id, organization_id);
CREATE INDEX bmg_op_problemas_org_idx ON public.bmg_op_problemas (organization_id);
CREATE INDEX bmg_op_problemas_espaco_idx ON public.bmg_op_problemas (espaco_linha_id) WHERE espaco_linha_id IS NOT NULL;
CREATE INDEX bmg_op_problemas_foto_idx ON public.bmg_op_problemas (prova_foto_linha_id) WHERE prova_foto_linha_id IS NOT NULL;
CREATE INDEX bmg_op_problemas_item_idx ON public.bmg_op_problemas (origem_item_id) WHERE origem_item_id IS NOT NULL;
CREATE UNIQUE INDEX bmg_op_problemas_codigo_uq ON public.bmg_op_problemas (oportunidade_id, origem_codigo) WHERE origem_codigo IS NOT NULL;
COMMENT ON TABLE public.bmg_op_problemas IS
  'BMG F2e: problemas do diagnóstico de uma lead (uma linha por problema). Completo = título + serviço que resolve + solução + '
  'resultado. na_proposta: entra no diapositivo 04, pela ordem (no máximo 4, gatilho). espaco_linha_id = uma zona do '
  'levantamento; prova_foto_linha_id = uma fotografia do levantamento. origem: manual, sugestao (da biblioteca: origem_codigo) '
  'ou migracao (os 3 textos antigos do diagnóstico, 20270163420000). Só por RPC (bmg_diag_*). Não entra no orçamento.';

-- ==============================================================================
-- 3. Gatilhos
-- ==============================================================================
DO $trg$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['bmg_diag_bib_versoes', 'bmg_diag_bib_itens', 'bmg_op_problemas'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE OF organization_id ON public.%I FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo()',
                   'trg_' || t || '_00_org_modulo', t);
  END LOOP;
END;
$trg$;
CREATE TRIGGER trg_bmg_diag_bib_versoes_updated_at BEFORE UPDATE ON public.bmg_diag_bib_versoes
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- Um item da biblioteca só muda (ou nasce, ou se apaga) numa versão em rascunho.
CREATE FUNCTION public.bmg_diag_bib_trg_imutavel()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_estado text;
BEGIN
  SELECT estado INTO v_estado FROM public.bmg_diag_bib_versoes
   WHERE id = CASE WHEN TG_OP = 'DELETE' THEN OLD.versao_id ELSE NEW.versao_id END;
  IF v_estado IS NULL AND TG_OP = 'DELETE' THEN RETURN OLD; END IF;   -- a versão já não existe (rascunho apagado em cascata)
  IF v_estado IS DISTINCT FROM 'rascunho' THEN
    RAISE EXCEPTION 'BMG112: Uma versão validada da biblioteca de problemas não se altera: crie uma versão nova.' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' AND NEW.versao_id <> OLD.versao_id THEN
    RAISE EXCEPTION 'BMG112: um problema típico não muda de versão.' USING ERRCODE = '23514';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$function$;
CREATE TRIGGER trg_bmg_diag_bib_itens_10_imutavel BEFORE INSERT OR UPDATE OR DELETE ON public.bmg_diag_bib_itens
  FOR EACH ROW EXECUTE FUNCTION public.bmg_diag_bib_trg_imutavel();

-- No máximo 4 problemas «vai para a proposta» por lead (o diapositivo 04 tem 4 linhas). As RPC bloqueiam a lead (FOR UPDATE),
-- por isso a contagem não tem corridas.
CREATE FUNCTION public.bmg_diag_trg_max_proposta()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF NEW.na_proposta AND (TG_OP = 'INSERT' OR NOT OLD.na_proposta)
     AND (SELECT count(*) FROM public.bmg_op_problemas p
           WHERE p.oportunidade_id = NEW.oportunidade_id AND p.na_proposta AND p.id <> NEW.id) >= 4 THEN
    RAISE EXCEPTION 'BMG113: O diapositivo 04 leva no máximo 4 problemas: retire um da proposta antes de juntar outro.'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER trg_bmg_op_problemas_10_max_proposta BEFORE INSERT OR UPDATE OF na_proposta ON public.bmg_op_problemas
  FOR EACH ROW EXECUTE FUNCTION public.bmg_diag_trg_max_proposta();

-- ==============================================================================
-- 4. Privilégios e RLS (só leitura; escrita só por RPC)
-- ==============================================================================
REVOKE ALL ON public.bmg_diag_bib_versoes, public.bmg_diag_bib_itens, public.bmg_op_problemas FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.bmg_diag_bib_versoes, public.bmg_diag_bib_itens, public.bmg_op_problemas TO authenticated;
GRANT ALL ON public.bmg_diag_bib_versoes, public.bmg_diag_bib_itens, public.bmg_op_problemas TO service_role;
ALTER TABLE public.bmg_diag_bib_versoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_diag_bib_itens   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_op_problemas     ENABLE ROW LEVEL SECURITY;
-- biblioteca: quem a configura (metodo.ver) ou quem trabalha leads (comercial.ver) na empresa
CREATE POLICY bmg_diag_bib_versoes_ler ON public.bmg_diag_bib_versoes AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.metodo.ver'))
       OR organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.comercial.ver')));
CREATE POLICY bmg_diag_bib_itens_ler ON public.bmg_diag_bib_itens AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.metodo.ver'))
       OR organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.comercial.ver')));
-- problemas: quem vê leads
CREATE POLICY bmg_op_problemas_ler ON public.bmg_op_problemas AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.comercial.ver')));

REVOKE ALL ON FUNCTION public.bmg_diag_bib_trg_imutavel() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_diag_trg_max_proposta() FROM PUBLIC, anon, authenticated;

-- ==============================================================================
-- 5. Semente: biblioteca v1 VALIDADA (formação BMG-Services, módulos 1 a 3: «dores que resolvemos», «dores a procurar na
--    R1», «as lacunas viram problemas nomeados» de cada serviço e o encadeamento problema → solução → resultado do slide 04).
--    Sem números institucionais: os resultados dizem o que muda, não metas inventadas.
-- ==============================================================================
CREATE TEMP TABLE t_bib_semente (codigo text, titulo text, area text, gravidade text, servico text, solucao text, resultado text,
                                 regras jsonb, ordem smallint) ON COMMIT DROP;
INSERT INTO t_bib_semente VALUES
  -- Gestão / FM (S1)
  ('fm_fragmentacao', 'Vários fornecedores sem responsabilização única', 'gestao_fm', 'alta', 'S1',
   'Gestor de FM dedicado como interlocutor único, com todos os contratos de prestadores sob gestão BMG e alçadas escritas.',
   'Um contacto e um relatório mensal; nenhuma zona cinzenta entre âmbitos.',
   '{}', 1),
  ('fm_sem_reporting', 'Ausência de reporting estruturado sobre o edifício', 'gestao_fm', 'media', 'S1',
   'Relatório mensal com o estado dos espaços, ocorrências, riscos e decisões pendentes, apresentado em reunião.',
   'A gestão decide e justifica internamente com os dados do mês, sem ter de os pedir.',
   '{"perguntas": [{"variavel": "fm_reporting", "op": "preenchida"}]}', 2),
  ('fm_prazos_legais', 'Inspeções obrigatórias e certificados sem acompanhamento de prazos', 'gestao_fm', 'alta', 'S1',
   'Calendário de prazos legais e de contratos de assistência acompanhado até ao fim, com aviso antes do vencimento.',
   'Nenhuma inspeção ou certificado caduca sem decisão; o histórico está disponível em vistoria ou sinistro.',
   '{"perguntas": [{"variavel": "sistemas.existe", "linha": "elevadores", "op": "igual", "valor": true},
                   {"variavel": "sistemas.existe", "linha": "extintores", "op": "igual", "valor": true},
                   {"variavel": "sistemas.existe", "linha": "gas", "op": "igual", "valor": true}], "perguntas_modo": "alguma"}', 3),
  ('fm_contratos_renovacao', 'Contratos de prestadores a renovar sem análise', 'gestao_fm', 'media', 'S1',
   'Registo das datas de termo de todos os contratos de prestadores e revisão antes de cada renovação.',
   'Nada renova sem decisão; cada renovação é comparada com o âmbito contratado.',
   '{"nichos": ["Corporate", "Banca", "Seguradoras", "Parques empresariais", "Indústria", "Logística"]}', 4),
  ('fm_comunicacao_tardia', 'Ocorrências comunicadas só quando já são reclamação', 'gestao_fm', 'media', 'S1',
   'Comunicação preventiva de alterações, intervenções e cancelamentos, com feedback intermédio em todos os pedidos.',
   'Nenhum assunto fica sem resposta; as reclamações tratam-se antes de escalarem.',
   '{"nichos": ["Residências estudantes/sénior", "Hotelaria", "Promotores imobiliários", "Congressos e feiras"]}', 5),
  ('fm_pos_venda', 'Pós-venda do promotor sem estrutura para responder aos compradores', 'gestao_fm', 'media', 'S1',
   'Gestor de FM a receber, registar e encaminhar os pedidos de pós-venda, com prazo de resposta por tipo de pedido.',
   'Pedidos de pós-venda registados e respondidos dentro do prazo acordado.',
   '{"nichos": ["Promotores imobiliários"]}', 6),
  ('fm_mao_de_obra', 'Falta de mão de obra qualificada nas equipas atuais', 'gestao_fm', 'media', 'S1',
   'Equipas próprias formadas e supervisionadas, com estrutura de gestão acima de quem executa.',
   'Serviço executado por equipas formadas, com um responsável por cada contrato.',
   '{"perguntas": [{"pergunta": "urgencia", "op": "igual", "valor": true}]}', 7),
  -- Manutenção (S2)
  ('man_sem_preventiva', 'Manutenção só corretiva, sem plano preventivo por equipamento', 'manutencao', 'alta', 'S2',
   'Plano de manutenção preventiva por equipamento e periodicidade, executado por equipa própria com registo de cada intervenção.',
   'Menos avarias e paragens; cada equipamento com histórico consultável.',
   '{"servicos": ["S2"]}', 10),
  ('man_avac_avarias', 'Avarias recorrentes na climatização sem histórico', 'manutencao', 'alta', 'S2',
   'Manutenção preventiva da climatização com registo de anomalias e análise das avarias repetidas.',
   'Climatização disponível nas horas de utilização; as avarias repetidas são tratadas na origem.',
   '{"perguntas": [{"variavel": "sistemas.existe", "linha": "chillers", "op": "igual", "valor": true},
                   {"variavel": "sistemas.existe", "linha": "uta", "op": "igual", "valor": true},
                   {"variavel": "sistemas.existe", "linha": "vrv", "op": "igual", "valor": true}], "perguntas_modo": "alguma"}', 11),
  ('man_elevadores', 'Elevador com paragens frequentes e resposta lenta', 'manutencao', 'alta', 'S2',
   'Manutenção dos elevadores com parceiro homologado sob gestão BMG, com o tempo de resposta escrito no contrato.',
   'Tempo de resposta cumprido conforme o contratado; cada paragem registada e acompanhada.',
   '{"perguntas": [{"variavel": "sistemas.existe", "linha": "elevadores", "op": "igual", "valor": true}]}', 12),
  ('man_scie_sem_registo', 'Meios de combate a incêndio sem registo de verificação', 'manutencao', 'alta', 'S2',
   'Verificação periódica de extintores, rede de incêndio e deteção no plano preventivo, com registo e aviso de vencimento.',
   'Meios de segurança contra incêndio verificados dentro do prazo, com comprovativo disponível.',
   '{"perguntas": [{"variavel": "sistemas.existe", "linha": "extintores", "op": "igual", "valor": true},
                   {"variavel": "sistemas.existe", "linha": "ria", "op": "igual", "valor": true},
                   {"variavel": "sistemas.existe", "linha": "sadi", "op": "igual", "valor": true}], "perguntas_modo": "alguma"}', 13),
  ('man_eletrica_sem_registo', 'Verificação das instalações elétricas não documentada', 'manutencao', 'media', 'S2',
   'Verificação das instalações elétricas em plano anual, com registo e aviso de vencimento.',
   'Instalação elétrica com verificação documentada, pronta para vistoria ou sinistro.',
   '{"perguntas": [{"variavel": "sistemas.existe", "linha": "quadros", "op": "igual", "valor": true},
                   {"variavel": "sistemas.existe", "linha": "pt", "op": "igual", "valor": true}], "perguntas_modo": "alguma"}', 14),
  ('man_agua_legionela', 'Tratamento de água sem controlo de legionela documentado', 'manutencao', 'media', 'S2',
   'Controlo do tratamento de água no plano preventivo, com registo das análises e das ações corretivas.',
   'Rede de água com controlo documentado e prazos cumpridos.',
   '{"perguntas": [{"variavel": "sistemas.existe", "linha": "legionela", "op": "igual", "valor": true}]}', 15),
  ('man_corretiva_sem_orcamento', 'Reparações faturadas sem relatório nem orçamento prévio', 'custos', 'media', 'S2',
   'Toda a reparação corretiva com relatório e estimativa de custo aprovada pelo cliente antes de ser executada.',
   'Nenhuma reparação é faturada sem aprovação prévia.',
   '{"servicos": ["S2"]}', 16),
  -- Limpeza (S3)
  ('limp_sem_plano', 'Limpeza sem plano de tarefas escrito', 'limpeza', 'media', 'S3',
   'Plano de tarefas por zona e frequência, escrito, afixado e cumprido, com supervisão.',
   'O cliente sabe o que é limpo, quando e por quem; os desvios são detetados na supervisão.',
   '{"servicos": ["S3"]}', 20),
  ('limp_qualidade', 'Qualidade da limpeza inconsistente, com reclamações dos utilizadores', 'limpeza', 'alta', 'S3',
   'Supervisão regular com auditoria enviada ao cliente e correção dos desvios encontrados.',
   'Reclamações registadas e resolvidas dentro do prazo; padrão de higiene verificado.',
   '{"servicos": ["S3"]}', 21),
  ('limp_consumiveis', 'Ruturas de consumíveis nos WC', 'limpeza', 'media', 'S3',
   'Reposição de consumíveis planeada a partir dos WC, utilizadores e dias de operação, com stock controlado.',
   'Sem ruturas de consumíveis nas horas de utilização.',
   '{"servicos": ["S3"], "perguntas": [{"variavel": "oper.wc", "op": "maior", "valor": 0}]}', 22),
  ('limp_superficies', 'Superfícies nobres danificadas por técnica de limpeza errada', 'limpeza', 'media', 'S3',
   'Técnica e produto adequados a cada material (mármore, inox, madeira, vidro), com formação da equipa no próprio espaço.',
   'Materiais conservados e imagem do edifício mantida.',
   '{"servicos": ["S3"], "perguntas": [{"variavel": "trans.nivel", "op": "igual", "valor": "Premium"},
                                        {"variavel": "trans.nivel", "op": "igual", "valor": "Luxury"}], "perguntas_modo": "alguma"}', 23),
  ('limp_substituicao', 'Ausências na equipa de limpeza sem substituição preparada', 'limpeza', 'media', 'S3',
   'Cadeia de substituição documentada e formada naquele espaço.',
   'Serviço assegurado mesmo com ausências, sem quebra de padrão.',
   '{"servicos": ["S3"], "nichos": ["Hotelaria", "Residências estudantes/sénior", "Corporate", "Banca", "Seguradoras"]}', 24),
  -- Portaria / concierge (S4)
  ('port_emergencia', 'Portaria sem procedimentos de emergência treinados', 'portaria', 'alta', 'S4',
   'Dossiê do edifício no posto (planta, salas técnicas, contactos e procedimentos de emergência) e formação verificada antes de assumir o posto.',
   'Emergências tratadas pelo procedimento, não por improviso.',
   '{"servicos": ["S4"]}', 30),
  ('port_conhecimento_pessoa', 'Conhecimento do edifício dependente de uma só pessoa', 'portaria', 'media', 'S4',
   'Conhecimento do edifício no dossiê permanente do posto, com cadeia de substituição testada.',
   'Qualquer substituto assume o posto já a dominar o edifício.',
   '{"servicos": ["S4"]}', 31),
  ('port_sem_supervisao', 'Receção sem supervisão nem registo de ocorrências', 'portaria', 'media', 'S4',
   'Supervisão auditada e reportada todos os meses, com registo de entradas e ocorrências.',
   'A representação na receção passa a ser verificável pelo cliente.',
   '{"servicos": ["S4"], "nichos": ["Corporate", "Embaixadas", "Banca", "Seguradoras", "Hotelaria", "Parques empresariais"]}', 32),
  ('port_noturno', 'Edifício sem cobertura no período noturno', 'portaria', 'alta', 'S4',
   'Segurança noturna com parceiro homologado sob gestão BMG, integrada nos procedimentos do concierge.',
   'Cobertura contínua, com registo de rondas e ocorrências.',
   '{"perguntas": [{"variavel": "conc.seguranca_noturna", "op": "igual", "valor": true}]}', 33),
  -- Custos
  ('custo_oculto', 'Custo real da operação do edifício desconhecido (horas internas e faturas dispersas)', 'custos', 'media', 'S1',
   'Gestão, manutenção, limpeza e portaria num só contrato, com faturação verificada e relatório mensal.',
   'Custo mensal previsível e comparável, sem surpresas na conta.',
   '{"perguntas": [{"pergunta": "dimensao", "op": "igual", "valor": true}]}', 40);

DO $semente$
DECLARE
  r record;
  v_id uuid;
BEGIN
  FOR r IN SELECT DISTINCT q.organization_id FROM public.bmg_quest_versoes q WHERE q.estado = 'validada' LOOP
    INSERT INTO public.bmg_diag_bib_versoes (organization_id, versao, estado, nota)
    VALUES (r.organization_id, 1, 'rascunho',
            'Versão 1: problemas típicos da formação BMG-Services (módulos 1 a 3). Validada pela migração 20270163400000.')
    RETURNING id INTO v_id;
    INSERT INTO public.bmg_diag_bib_itens (versao_id, organization_id, codigo, titulo, area, gravidade, servico, solucao, resultado, regras, ordem)
    SELECT v_id, r.organization_id, s.codigo, s.titulo, s.area, s.gravidade, s.servico, s.solucao, s.resultado, s.regras, s.ordem
      FROM t_bib_semente s;
    UPDATE public.bmg_diag_bib_versoes SET estado = 'validada', validado_em = now(),
           validado_por_nome = 'Formação BMG-Services (migração)' WHERE id = v_id;
  END LOOP;
END;
$semente$;

-- ==============================================================================
-- 6. Verificação
-- ==============================================================================
DO $verificar$
DECLARE
  t text;
BEGIN
  IF (SELECT count(*) FROM public.bmg_diag_bib_versoes) <> (SELECT count(DISTINCT organization_id) FROM public.bmg_quest_versoes WHERE estado = 'validada')
     OR EXISTS (SELECT 1 FROM public.bmg_diag_bib_versoes v WHERE v.estado <> 'validada'
                   OR (SELECT count(*) FROM public.bmg_diag_bib_itens i WHERE i.versao_id = v.id) NOT BETWEEN 15 AND 25) THEN
    RAISE EXCEPTION 'V1: a biblioteca v1 não ficou validada com 15 a 25 problemas típicos.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_diag_bib_itens WHERE servico IS NULL OR solucao IS NULL OR resultado IS NULL) THEN
    RAISE EXCEPTION 'V1: há problemas típicos sem serviço, solução ou resultado.';
  END IF;
  FOREACH t IN ARRAY ARRAY['bmg_diag_bib_versoes', 'bmg_diag_bib_itens', 'bmg_op_problemas'] LOOP
    IF has_table_privilege('anon', 'public.' || t, 'SELECT')
       OR has_table_privilege('authenticated', 'public.' || t, 'INSERT,UPDATE,DELETE') THEN
      RAISE EXCEPTION 'V2: privilégios de tabela a mais em %.', t;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relname LIKE 'bmg\_%' AND c.relkind = 'r' AND NOT c.relrowsecurity) THEN
    RAISE EXCEPTION 'V3: há tabelas bmg_* sem RLS.';
  END IF;
  BEGIN
    UPDATE public.bmg_diag_bib_itens SET titulo = titulo || ' ' WHERE codigo = 'fm_fragmentacao';
    RAISE EXCEPTION 'V4: a biblioteca validada deixou-se alterar.';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END;
$verificar$;

COMMIT;
