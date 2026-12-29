-- RH: avisos com prazo (na aplicação e por email), admissão, saída, férias automáticas, medicina, formação, acidentes, disciplinar.
--
-- O que passa a existir, pelo manual de transição do RH:
--   * hr_rh_config             a configuração de cada empresa (só as empresas com linha têm avisos);
--   * hr_avisos                os avisos com prazo. Uma rotina diária cria, atualiza e fecha sozinha; quem trata diz «Feito»;
--   * pessoas_saidas           a saída: iniciativa, motivo, aviso prévio, férias, compensação e o acesso;
--   * pessoas_medicina, pessoas_formacoes, pessoas_acidentes, pessoas_ocorrencias, pessoas_beneficios;
--   * pessoas_docs_admissao    os documentos que cada pessoa tem de entregar, com validade;
--   * hr_tarefas_modelos e pessoas_tarefas_rh   as listas de admissão, acolhimento e saída;
--   * hr_kits_equipamento      o que cada categoria recebe;
--   * pessoas_ficheiros_rh     os ficheiros destes processos, no bucket privado hr-processos.
-- As férias passam a ser dadas sozinhas: 2 dias por cada mês completo no ano de admissão (até 20) e 22 a 1 de janeiro.
--
-- SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção.

BEGIN;
SET LOCAL lock_timeout = '8s';

DO $g$
BEGIN
  IF to_regprocedure('public.hr_ausencias_minimo_gozavel(uuid,uuid,date)') IS NULL THEN
    RAISE EXCEPTION 'G1: falta a migração anterior (20270178000000, «BMG 45»). Corra-a primeiro.';
  END IF;
  IF to_regclass('public.hr_avisos') IS NOT NULL THEN
    RAISE EXCEPTION 'G2: esta migração já correu.';
  END IF;
END $g$;

-- ---------------------------------------------------------------------------------------------------------------- tabelas

CREATE TABLE public.hr_rh_config (
  organization_id      uuid PRIMARY KEY REFERENCES public.anew_organizations(id) ON DELETE CASCADE,
  ativo                boolean NOT NULL DEFAULT true,
  -- Só se olha para trás até aqui: quem já cá estava não enche a lista de avisos.
  ativado_em           date NOT NULL DEFAULT current_date,
  avisos_desligados    text[] NOT NULL DEFAULT '{}',
  emails_ativos        boolean NOT NULL DEFAULT true,
  -- Vazio = quem tem hr.pessoas.vinculos.edit na empresa.
  emails_para          text[] NOT NULL DEFAULT '{}' CHECK (cardinality(emails_para) <= 10),
  -- A empresa que empresta o email de envio quando esta não tem. Só o servidor a escreve: abria a caixa de outra empresa.
  smtp_organization_id uuid REFERENCES public.anew_organizations(id) ON DELETE SET NULL,
  -- Os contactos de fora: contabilidade, medicina, seguradora, advogados e cartão refeição.
  contactos            jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(contactos) = 'object'),
  mapa_dia             smallint NOT NULL DEFAULT 5 CHECK (mapa_dia BETWEEN 1 AND 28),
  alteracoes_dia       smallint NOT NULL DEFAULT 20 CHECK (alteracoes_dia BETWEEN 1 AND 28),
  ferias_automaticas   boolean NOT NULL DEFAULT true,
  ferias_dias          numeric(5,2) NOT NULL DEFAULT 22 CHECK (ferias_dias BETWEEN 0 AND 60),
  formacao_horas       numeric(6,2) NOT NULL DEFAULT 40 CHECK (formacao_horas BETWEEN 0 AND 400),
  salario_minimo       numeric(12,2) CHECK (salario_minimo > 0),
  -- NULL = ainda por confirmar com os advogados: a aplicação não inventa o valor.
  compensacao_dias_ano numeric(5,2) CHECK (compensacao_dias_ano BETWEEN 0 AND 60),
  -- { "<local ou cargo>": ["registo_criminal", "carta_conducao"] }
  docs_por_local       jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(docs_por_local) = 'object'),
  docs_por_cargo       jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(docs_por_cargo) = 'object'),
  -- A última vez que a rotina correu e o que falhou nela (escreve o servidor, lê-se em «Avisos e prazos»).
  volta_em             timestamptz,
  volta_erros          text[] NOT NULL DEFAULT '{}',
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  updated_by           uuid DEFAULT auth.uid()
);

CREATE TABLE public.hr_avisos (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.anew_organizations(id) ON DELETE CASCADE,
  pessoa_id       uuid,
  chave           text NOT NULL,
  tipo            text NOT NULL,
  data_limite     date,
  titulo          text NOT NULL,
  mensagem        text NOT NULL,
  link            text,
  prioridade      text NOT NULL DEFAULT 'medium' CHECK (prioridade IN ('low', 'medium', 'high')),
  -- A resposta a um pedido, para a própria pessoa: não entra na lista do RH.
  para_pessoa     boolean NOT NULL DEFAULT false,
  estado          text NOT NULL DEFAULT 'aberto' CHECK (estado IN ('aberto', 'tratado', 'resolvido')),
  nota            text CHECK (length(nota) <= 2000),
  tratado_por     uuid,
  tratado_em      timestamptz,
  notificado_em   timestamptz,
  email_em        timestamptz,
  lembrete_em     timestamptz,
  email_erro      text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, chave),
  FOREIGN KEY (pessoa_id, organization_id) REFERENCES public.pessoas(id, organization_id) ON DELETE CASCADE
);
CREATE INDEX hr_avisos_abertos_idx ON public.hr_avisos (organization_id, data_limite) WHERE estado = 'aberto';
CREATE INDEX hr_avisos_pessoa_idx ON public.hr_avisos (pessoa_id, organization_id);

CREATE TABLE public.pessoas_saidas (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id     uuid NOT NULL,
  pessoa_id           uuid NOT NULL,
  vinculo_id          uuid NOT NULL,
  iniciativa          text NOT NULL CHECK (iniciativa IN ('pessoa', 'empresa', 'acordo', 'termo')),
  motivo              text NOT NULL CHECK (length(btrim(motivo)) BETWEEN 3 AND 500),
  comunicada_em       date NOT NULL,
  data_fim            date NOT NULL,
  data_fim_anterior   date,
  aviso_exigido_dias  smallint CHECK (aviso_exigido_dias BETWEEN 0 AND 365),
  aviso_dado_dias     smallint NOT NULL CHECK (aviso_dado_dias >= 0),
  ferias_por_gozar    numeric(6,2) CHECK (ferias_por_gozar BETWEEN 0 AND 200),
  ferias_desde        date,
  desligar_acesso     boolean NOT NULL DEFAULT true,
  acesso_desligado_em timestamptz,
  concluida_em        timestamptz,
  anulada_em          timestamptz,
  anulada_motivo      text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  created_by          uuid,
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CHECK (comunicada_em <= data_fim),
  FOREIGN KEY (pessoa_id, organization_id) REFERENCES public.pessoas(id, organization_id) ON DELETE CASCADE,
  FOREIGN KEY (vinculo_id, pessoa_id, organization_id) REFERENCES public.pessoas_vinculos(id, pessoa_id, organization_id) ON DELETE CASCADE
);
-- A compensação sai do salário: tabela à parte, para se ler só com a permissão dos salários.
CREATE TABLE public.pessoas_saidas_valores (
  saida_id        uuid PRIMARY KEY REFERENCES public.pessoas_saidas(id) ON DELETE CASCADE,
  organization_id uuid NOT NULL REFERENCES public.anew_organizations(id) ON DELETE CASCADE,
  compensacao     numeric(12,2) NOT NULL CHECK (compensacao >= 0),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX pessoas_saidas_uma_por_contrato ON public.pessoas_saidas (vinculo_id) WHERE anulada_em IS NULL;
CREATE INDEX pessoas_saidas_org_idx ON public.pessoas_saidas (organization_id, data_fim);
CREATE INDEX pessoas_saidas_pessoa_idx ON public.pessoas_saidas (pessoa_id, organization_id);

-- Só a aptidão e as datas. Nunca o que o médico escreveu.
CREATE TABLE public.pessoas_medicina (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  pessoa_id       uuid NOT NULL,
  tipo            text NOT NULL CHECK (tipo IN ('admissao', 'periodica', 'ocasional')),
  pedida_em       date,
  marcada_para    date,
  realizada_em    date,
  aptidao         text CHECK (aptidao IN ('apto', 'apto_condicionado', 'inapto')),
  proxima_em      date,
  CHECK (aptidao IS NULL OR realizada_em IS NOT NULL)
);

CREATE TABLE public.pessoas_formacoes (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  pessoa_id       uuid NOT NULL,
  tipo            text NOT NULL CHECK (tipo IN ('acolhimento', 'especifica', 'continua')),
  titulo          text NOT NULL CHECK (length(btrim(titulo)) BETWEEN 2 AND 200),
  entidade        text CHECK (length(entidade) <= 200),
  realizada_em    date NOT NULL,
  horas           numeric(6,2) NOT NULL CHECK (horas > 0 AND horas <= 400)
);

CREATE TABLE public.pessoas_acidentes (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  pessoa_id       uuid NOT NULL,
  data            date NOT NULL,
  hora            time,
  local           text CHECK (length(local) <= 300),
  descricao       text NOT NULL CHECK (length(btrim(descricao)) BETWEEN 3 AND 2000),
  parte_corpo     text CHECK (length(parte_corpo) <= 200),
  assistencia     text CHECK (length(assistencia) <= 300),
  testemunhas     text CHECK (length(testemunhas) <= 300),
  enviado_em      date,
  processo        text CHECK (length(processo) <= 100),
  participado_em  date,
  regresso_em     date
);

CREATE TABLE public.pessoas_ocorrencias (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  pessoa_id       uuid NOT NULL,
  tipo            text NOT NULL CHECK (tipo IN ('conversa', 'advertencia', 'processo')),
  data            date NOT NULL,
  motivo          text NOT NULL CHECK (length(btrim(motivo)) BETWEEN 2 AND 200),
  descricao       text NOT NULL CHECK (length(btrim(descricao)) BETWEEN 3 AND 4000),
  enviado_em      date,
  desfecho        text CHECK (length(desfecho) <= 1000)
);

CREATE TABLE public.pessoas_beneficios (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  pessoa_id       uuid NOT NULL,
  tipo            text NOT NULL DEFAULT 'ticket_infancia' CHECK (tipo IN ('ticket_infancia')),
  mes             date NOT NULL CHECK (extract(day FROM mes) = 1),
  valor           numeric(12,2) NOT NULL CHECK (valor > 0)
);

CREATE TABLE public.pessoas_docs_admissao (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  pessoa_id       uuid NOT NULL,
  tipo            text NOT NULL CHECK (tipo IN ('identificacao', 'autorizacao_residencia', 'nif_niss', 'iban', 'ficha_cadastro', 'contrato',
                                                'carta_conducao', 'fotografia', 'registo_criminal', 'registo_criminal_origem',
                                                'declaracao_estrangeiro', 'outro')),
  titulo          text CHECK (length(btrim(titulo)) BETWEEN 2 AND 200),
  estado          text NOT NULL DEFAULT 'por_pedir' CHECK (estado IN ('por_pedir', 'pedido', 'recebido', 'nao_aplicavel')),
  recebido_em     date,
  valido_ate      date,
  pedido_id       uuid,
  FOREIGN KEY (pedido_id, pessoa_id) REFERENCES public.pessoas_portal_pedidos(id, pessoa_id),
  CHECK (tipo <> 'outro' OR titulo IS NOT NULL)
);

CREATE TABLE public.hr_tarefas_modelos (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.anew_organizations(id) ON DELETE CASCADE,
  processo        text NOT NULL CHECK (processo IN ('admissao', 'acolhimento', 'saida')),
  chave           text NOT NULL,
  titulo          text NOT NULL CHECK (length(btrim(titulo)) BETWEEN 2 AND 200),
  ajuda           text CHECK (length(ajuda) <= 500),
  -- Dias a contar da entrada (ou do último dia, na saída). Negativo = antes.
  dias            smallint NOT NULL DEFAULT 0 CHECK (dias BETWEEN -120 AND 365),
  ordem           smallint NOT NULL DEFAULT 0,
  ativo           boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, processo, chave)
);

CREATE TABLE public.pessoas_tarefas_rh (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  pessoa_id       uuid NOT NULL,
  processo        text NOT NULL CHECK (processo IN ('admissao', 'acolhimento', 'saida')),
  chave           text NOT NULL,
  titulo          text NOT NULL CHECK (length(btrim(titulo)) BETWEEN 2 AND 200),
  ajuda           text CHECK (length(ajuda) <= 500),
  prazo           date,
  ordem           smallint NOT NULL DEFAULT 0,
  estado          text NOT NULL DEFAULT 'por_fazer' CHECK (estado IN ('por_fazer', 'feita', 'dispensada')),
  feita_em        timestamptz,
  feita_por       uuid,
  -- O contrato a que a lista pertence: quem volta a entrar tem uma lista nova.
  vinculo_id      uuid
);

CREATE TABLE public.hr_kits_equipamento (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.anew_organizations(id) ON DELETE CASCADE,
  nome            text NOT NULL CHECK (length(btrim(nome)) BETWEEN 2 AND 120),
  cargo_ids       uuid[] NOT NULL DEFAULT '{}',
  -- [{ "tipo": "fardamento", "descricao": "T-shirt" }]
  itens           jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(itens) = 'array'),
  documentos      text[] NOT NULL DEFAULT '{}',
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, nome)
);

CREATE TABLE public.pessoas_ficheiros_rh (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  pessoa_id       uuid NOT NULL,
  area            text NOT NULL CHECK (area IN ('documento', 'medicina', 'formacao', 'acidente', 'ocorrencia', 'saida', 'baixa')),
  ref_id          uuid,
  nome            text NOT NULL CHECK (length(btrim(nome)) BETWEEN 1 AND 200),
  caminho         text NOT NULL UNIQUE,
  mime            text NOT NULL,
  tamanho         integer NOT NULL CHECK (tamanho BETWEEN 1 AND 10485760),
  CHECK (caminho LIKE organization_id::text || '/' || pessoa_id::text || '/' || area || '/%')
);

-- O que é igual em todas as tabelas de uma pessoa: a ligação à ficha, quem escreveu, a data e o apagar sem perder.
DO $t$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['pessoas_medicina', 'pessoas_formacoes', 'pessoas_acidentes', 'pessoas_ocorrencias', 'pessoas_beneficios',
                           'pessoas_docs_admissao', 'pessoas_tarefas_rh', 'pessoas_ficheiros_rh'] LOOP
    EXECUTE format('ALTER TABLE public.%I
      ADD COLUMN deleted_at timestamptz, ADD COLUMN created_at timestamptz NOT NULL DEFAULT now(), ADD COLUMN created_by uuid DEFAULT auth.uid(),
      ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now(),
      ADD FOREIGN KEY (pessoa_id, organization_id) REFERENCES public.pessoas(id, organization_id) ON DELETE CASCADE', t);
    EXECUTE format('CREATE INDEX %I ON public.%I (organization_id, pessoa_id) WHERE deleted_at IS NULL', t || '_pessoa_idx', t);
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.hr_satelite_ancora_imutavel()', 'trg_' || t || '_ancora', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['hr_rh_config', 'hr_avisos', 'pessoas_saidas', 'pessoas_saidas_valores', 'pessoas_medicina', 'pessoas_formacoes', 'pessoas_acidentes', 'pessoas_ocorrencias',
                           'pessoas_beneficios', 'pessoas_docs_admissao', 'pessoas_tarefas_rh', 'pessoas_ficheiros_rh', 'hr_tarefas_modelos', 'hr_kits_equipamento'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column()', 'trg_' || t || '_updated_at', t);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END $t$;
CREATE UNIQUE INDEX pessoas_docs_admissao_um_por_tipo ON public.pessoas_docs_admissao (pessoa_id, tipo) WHERE deleted_at IS NULL AND tipo <> 'outro';
CREATE UNIQUE INDEX pessoas_tarefas_rh_uma_por_chave ON public.pessoas_tarefas_rh (pessoa_id, processo, chave, vinculo_id) NULLS NOT DISTINCT WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX pessoas_beneficios_um_por_mes ON public.pessoas_beneficios (pessoa_id, tipo, mes) WHERE deleted_at IS NULL;
CREATE INDEX pessoas_docs_admissao_pedido_idx ON public.pessoas_docs_admissao (pedido_id) WHERE pedido_id IS NOT NULL;

-- ------------------------------------------------------------------------------------------------------------- permissões
-- Ler e escrever pedem permissões que já existem. Apagar é marcar deleted_at: não há DELETE.
DO $p$
DECLARE r record;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('hr_rh_config',          'hr.pessoas.vinculos.view',       'hr.contratos.regras.gerir'),
      ('pessoas_medicina',      'hr.pessoas.saude.view',          'hr.pessoas.saude.edit'),
      ('pessoas_acidentes',     'hr.pessoas.saude.view',          'hr.pessoas.saude.edit'),
      ('pessoas_formacoes',     'hr.pessoas.laborais.view',       'hr.pessoas.laborais.edit'),
      ('pessoas_ocorrencias',   'hr.pessoas.vinculos.edit',       'hr.pessoas.vinculos.edit'),
      ('pessoas_beneficios',    'hr.pessoas.retribuicao.view',    'hr.pessoas.retribuicao.edit'),
      ('pessoas_docs_admissao', 'hr.pessoas.documentos.view',     'hr.pessoas.documentos.edit'),
      ('pessoas_tarefas_rh',    'hr.pessoas.vinculos.view',       'hr.pessoas.vinculos.edit'),
      ('hr_tarefas_modelos',    'hr.pessoas.vinculos.view',       'hr.contratos.regras.gerir'),
      ('hr_kits_equipamento',   'hr.pessoas.laborais.view',       'hr.contratos.regras.gerir')) v(t, ler, escrever)
  LOOP
    EXECUTE format('GRANT INSERT, UPDATE ON public.%I TO authenticated', r.t);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR SELECT TO authenticated USING ((SELECT public.has_anew_permission_in_org((SELECT auth.uid()), %L, organization_id)))', r.t || '_ler', r.t, r.ler);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR INSERT TO authenticated WITH CHECK ((SELECT public.has_anew_permission_in_org((SELECT auth.uid()), %L, organization_id)))', r.t || '_criar', r.t, r.escrever);
    EXECUTE format('CREATE POLICY %I ON public.%I FOR UPDATE TO authenticated USING ((SELECT public.has_anew_permission_in_org((SELECT auth.uid()), %L, organization_id))) WITH CHECK ((SELECT public.has_anew_permission_in_org((SELECT auth.uid()), %L, organization_id)))', r.t || '_mudar', r.t, r.escrever, r.escrever);
  END LOOP;
END $p$;
-- Da configuração só se escreve o que o ecrã mostra: nunca a caixa de envio, nem o resultado da rotina.
REVOKE INSERT, UPDATE ON public.hr_rh_config FROM authenticated;
GRANT INSERT (organization_id, avisos_desligados, emails_ativos, emails_para, contactos, mapa_dia, alteracoes_dia, ferias_automaticas, ferias_dias, formacao_horas,
              salario_minimo, compensacao_dias_ano, docs_por_local, docs_por_cargo),
      UPDATE (avisos_desligados, emails_ativos, emails_para, contactos, mapa_dia, alteracoes_dia, ferias_automaticas, ferias_dias, formacao_horas,
              salario_minimo, compensacao_dias_ano, docs_por_local, docs_por_cargo) ON public.hr_rh_config TO authenticated;
-- Um kit e um passo de uma lista podem sair de vez: são só modelos.
GRANT DELETE ON public.hr_kits_equipamento, public.hr_tarefas_modelos TO authenticated;
CREATE POLICY hr_kits_equipamento_apagar ON public.hr_kits_equipamento FOR DELETE TO authenticated
  USING ((SELECT public.has_anew_permission_in_org((SELECT auth.uid()), 'hr.contratos.regras.gerir', organization_id)));
CREATE POLICY hr_tarefas_modelos_apagar ON public.hr_tarefas_modelos FOR DELETE TO authenticated
  USING ((SELECT public.has_anew_permission_in_org((SELECT auth.uid()), 'hr.contratos.regras.gerir', organization_id)));
-- Os avisos e as saídas só se escrevem pelas funções. Lê quem gere os contratos; os de saúde e de documentos pedem também a permissão deles.
CREATE FUNCTION public.hr_aviso_permissao(p_tipo text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path TO '' AS $f$
  SELECT CASE WHEN p_tipo IN ('medicina', 'baixa', 'acidente') THEN 'hr.pessoas.saude.view'
              WHEN p_tipo IN ('documento', 'residencia') THEN 'hr.pessoas.documentos.view' ELSE 'hr.pessoas.vinculos.edit' END
$f$;
CREATE POLICY hr_avisos_ler ON public.hr_avisos FOR SELECT TO authenticated
  USING (NOT para_pessoa AND (SELECT public.has_anew_permission_in_org((SELECT auth.uid()), 'hr.pessoas.vinculos.edit', organization_id))
     AND (SELECT public.has_anew_permission_in_org((SELECT auth.uid()), public.hr_aviso_permissao(tipo), organization_id)));
CREATE POLICY pessoas_saidas_ler ON public.pessoas_saidas FOR SELECT TO authenticated
  USING ((SELECT public.has_anew_permission_in_org((SELECT auth.uid()), 'hr.pessoas.vinculos.edit', organization_id)));
CREATE POLICY pessoas_saidas_valores_ler ON public.pessoas_saidas_valores FOR SELECT TO authenticated
  USING ((SELECT public.has_anew_permission_in_org((SELECT auth.uid()), 'hr.pessoas.retribuicao.view', organization_id)));

-- Os ficheiros: cada área pede a permissão da sua tabela.
CREATE FUNCTION public.hr_processos_permissao(p_area text, p_escrever boolean) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path TO '' AS $f$
  SELECT CASE
    WHEN p_area IN ('medicina', 'acidente', 'baixa') THEN CASE WHEN p_escrever THEN 'hr.pessoas.saude.edit' ELSE 'hr.pessoas.saude.view' END
    WHEN p_area = 'formacao' THEN CASE WHEN p_escrever THEN 'hr.pessoas.laborais.edit' ELSE 'hr.pessoas.laborais.view' END
    WHEN p_area IN ('ocorrencia', 'saida') THEN 'hr.pessoas.vinculos.edit'
    -- Um documento pode ter identificação e dados do banco.
    WHEN p_area = 'documento' THEN CASE WHEN p_escrever THEN 'hr.pessoas.documentos.edit' ELSE 'hr.pessoas.identificacao.reveal' END
  END
$f$;

CREATE POLICY pessoas_ficheiros_rh_ler ON public.pessoas_ficheiros_rh FOR SELECT TO authenticated
  USING (public.has_anew_permission_in_org((SELECT auth.uid()), public.hr_processos_permissao(area, false), organization_id));
CREATE POLICY pessoas_ficheiros_rh_criar ON public.pessoas_ficheiros_rh FOR INSERT TO authenticated
  WITH CHECK (public.has_anew_permission_in_org((SELECT auth.uid()), public.hr_processos_permissao(area, true), organization_id));
CREATE POLICY pessoas_ficheiros_rh_mudar ON public.pessoas_ficheiros_rh FOR UPDATE TO authenticated
  USING (public.has_anew_permission_in_org((SELECT auth.uid()), public.hr_processos_permissao(area, true), organization_id))
  WITH CHECK (public.has_anew_permission_in_org((SELECT auth.uid()), public.hr_processos_permissao(area, true), organization_id));
GRANT INSERT ON public.pessoas_ficheiros_rh TO authenticated;
GRANT UPDATE (nome, deleted_at) ON public.pessoas_ficheiros_rh TO authenticated;

-- <empresa>/<pessoa>/<area>/<ficheiro>: a empresa e a pessoa têm de bater certo, e a área diz a permissão.
CREATE FUNCTION public.hr_processos_ficheiro_permitido(p_caminho text, p_escrever boolean) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE v text[] := string_to_array(p_caminho, '/'); v_perm text;
BEGIN
  IF auth.uid() IS NULL OR p_caminho !~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[a-z]+/[0-9a-f-]{36}\.(pdf|jpg|png)$' THEN RETURN false; END IF;
  v_perm := public.hr_processos_permissao(v[3], p_escrever);
  IF v_perm IS NULL OR NOT EXISTS (SELECT 1 FROM public.pessoas p WHERE p.id = v[2]::uuid AND p.organization_id = v[1]::uuid) THEN RETURN false; END IF;
  RETURN coalesce(public.has_anew_permission_in_org(auth.uid(), v_perm, v[1]::uuid), false);
EXCEPTION WHEN invalid_text_representation THEN RETURN false;
END $f$;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('hr-processos', 'hr-processos', false, 10485760, ARRAY['application/pdf', 'image/jpeg', 'image/png'])
ON CONFLICT (id) DO NOTHING;
CREATE POLICY hr_processos_ler ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'hr-processos' AND public.hr_processos_ficheiro_permitido(name, false));
CREATE POLICY hr_processos_criar ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'hr-processos' AND public.hr_processos_ficheiro_permitido(name, true));
-- Fecha a porta a políticas largas de outros buckets.
CREATE POLICY hr_processos_fechado_ler ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated
  USING (CASE WHEN bucket_id = 'hr-processos' THEN public.hr_processos_ficheiro_permitido(name, false) ELSE true END);
CREATE POLICY hr_processos_fechado_criar ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated
  WITH CHECK (CASE WHEN bucket_id = 'hr-processos' THEN public.hr_processos_ficheiro_permitido(name, true) ELSE true END);
-- Um ficheiro nunca se troca nem se apaga daqui: sai da lista (deleted_at) e fica guardado.
CREATE POLICY hr_processos_fechado_mudar ON storage.objects AS RESTRICTIVE FOR UPDATE TO authenticated USING (bucket_id <> 'hr-processos') WITH CHECK (bucket_id <> 'hr-processos');
CREATE POLICY hr_processos_fechado_apagar ON storage.objects AS RESTRICTIVE FOR DELETE TO authenticated USING (bucket_id <> 'hr-processos');
CREATE POLICY hr_processos_fechado_anon ON storage.objects AS RESTRICTIVE FOR ALL TO anon USING (bucket_id <> 'hr-processos');

-- ------------------------------------------------------------------------------------------------- listas de passos (manual)
CREATE FUNCTION public.hr_tarefas_base() RETURNS TABLE (processo text, chave text, titulo text, ajuda text, dias smallint, ordem smallint)
LANGUAGE sql IMMUTABLE SET search_path TO '' AS $f$
  SELECT v.p, v.c, v.t, v.a, v.d::smallint, (row_number() OVER ())::smallint FROM (VALUES
    ('admissao', 'documentos', 'Reunir os documentos', 'A lista está em «Documentos da pessoa».', -7),
    ('admissao', 'contrato', 'Preparar o contrato', 'Quem não é português assina também a declaração de cidadão estrangeiro.', -5),
    ('admissao', 'seguranca_social', 'Admissão na Segurança Social', 'Avise a contabilidade antes de a pessoa começar.', -1),
    ('admissao', 'equipamento', 'Pedir farda e equipamento às compras', 'O conjunto da categoria aparece em «Equipamento».', -10),
    ('admissao', 'medicina', 'Marcar a consulta de medicina do trabalho', 'Tem de estar feita antes de começar.', -7),
    ('admissao', 'acesso', 'Criar o acesso para picar o ponto', 'O email para o responsável já está escrito.', -2),
    ('admissao', 'cartao_refeicao', 'Pedir o cartão refeição', 'Só para quem recebe em cartão.', -7),
    ('acolhimento', 'assinar', 'Assinar o contrato e a ficha de cadastro', 'No primeiro dia.', 0),
    ('acolhimento', 'apresentar', 'Apresentar a equipa, o local e o responsável', 'No primeiro dia.', 0),
    ('acolhimento', 'entregar', 'Entregar a farda e o equipamento', 'Com o termo de entrega assinado.', 0),
    ('acolhimento', 'ponto', 'Explicar como se pica o ponto', 'No primeiro dia.', 0),
    ('acolhimento', 'regras', 'Explicar horário, segurança e contactos de emergência', 'No primeiro dia.', 0),
    ('acolhimento', 'formacao_seguranca', 'Formação de acolhimento em segurança', 'Obrigatória. Registe-a em «Formação».', 5),
    ('acolhimento', 'formacao_funcao', 'Formação da função', 'Registe-a em «Formação».', 7),
    ('acolhimento', 'confirmar_medicina', 'Confirmar que a consulta de medicina foi feita', NULL, 5),
    ('acolhimento', 'primeira_semana', 'Falar com o responsável sobre a primeira semana', 'Como está a correr e o que preocupa.', 7),
    ('acolhimento', 'arquivo', 'Confirmar que a pasta da pessoa está completa', NULL, 30),
    ('saida', 'carta', 'Guardar a carta ou enviar a comunicação', 'A de quem sai, ou a da empresa.', -30),
    ('saida', 'ferias', 'Marcar as férias que faltam nos últimos dias', NULL, -20),
    ('saida', 'email', 'Enviar o email com o último dia, as férias e a devolução', NULL, -20),
    ('saida', 'contabilidade', 'Avisar a contabilidade', 'Motivo, iniciativa e aviso prévio.', -15),
    ('saida', 'devolver', 'Receber a farda e o equipamento', 'Com o termo de devolução assinado.', 0),
    ('saida', 'documentos', 'Guardar toda a documentação na pasta', NULL, 5)
  ) v(p, c, t, a, d)
$f$;

-- Cria as listas de uma pessoa: os passos da empresa (ou os de base) e os documentos que se aplicam. Correr outra vez não repete nada.
CREATE FUNCTION public.hr_processo_criar_tarefas(p_pessoa uuid, p_org uuid, p_vinculo uuid, p_processos text[], p_dia date) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path TO '' AS $f$
  WITH passos AS (
    SELECT m.processo, m.chave, m.titulo, m.ajuda, m.dias, m.ordem FROM public.hr_tarefas_modelos m
     WHERE m.organization_id = p_org AND m.ativo
    UNION ALL
    SELECT b.processo, b.chave, b.titulo, b.ajuda, b.dias, b.ordem FROM public.hr_tarefas_base() b
     WHERE NOT EXISTS (SELECT 1 FROM public.hr_tarefas_modelos m WHERE m.organization_id = p_org AND m.processo = b.processo))
  INSERT INTO public.pessoas_tarefas_rh (organization_id, pessoa_id, processo, chave, titulo, ajuda, prazo, ordem, vinculo_id)
  SELECT p_org, p_pessoa, s.processo, s.chave, s.titulo, s.ajuda, p_dia + s.dias, s.ordem, p_vinculo FROM passos s WHERE s.processo = ANY (p_processos)
  ON CONFLICT DO NOTHING
$f$;

CREATE FUNCTION public.hr_admissao_preparar(p_pessoa uuid, p_org uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE v record; v_nac text; v_cargo uuid; v_cfg public.hr_rh_config; v_tipos text[];
BEGIN
  SELECT x.id, x.data_inicio, x.tipo_contrato INTO v FROM public.pessoas_vinculos x
   WHERE x.pessoa_id = p_pessoa AND x.organization_id = p_org AND x.deleted_at IS NULL AND x.estado <> 'terminado' ORDER BY x.data_inicio LIMIT 1;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT * INTO v_cfg FROM public.hr_rh_config c WHERE c.organization_id = p_org;
  SELECT d.nacionalidade INTO v_nac FROM public.pessoas_dados_pessoais d WHERE d.pessoa_id = p_pessoa AND d.organization_id = p_org;
  SELECT p.cargo_id INTO v_cargo FROM public.pessoas p WHERE p.id = p_pessoa;

  v_tipos := ARRAY['identificacao', 'nif_niss', 'iban', 'ficha_cadastro', 'contrato', 'fotografia'];
  -- Quem não é da União Europeia, do Espaço Económico Europeu ou da Suíça precisa de autorização para trabalhar.
  IF v_nac IS NOT NULL AND v_nac <> 'PT' THEN
    v_tipos := v_tipos || 'declaracao_estrangeiro'::text;
    IF v_nac <> ALL (ARRAY['AT','BE','BG','HR','CY','CZ','DK','EE','FI','FR','DE','GR','HU','IE','IT','LV','LT','LU','MT','NL','PL','RO','SK','SI','ES','SE','IS','LI','NO','CH']) THEN
      v_tipos := v_tipos || 'autorizacao_residencia'::text;
    END IF;
  END IF;
  -- O que o cliente ou a função exigem.
  IF v_cfg.organization_id IS NOT NULL THEN
    v_tipos := v_tipos || ARRAY(
      SELECT jsonb_array_elements_text(v_cfg.docs_por_cargo -> v_cargo::text) WHERE jsonb_typeof(v_cfg.docs_por_cargo -> v_cargo::text) = 'array'
      UNION
      SELECT jsonb_array_elements_text(v_cfg.docs_por_local -> a.local_id::text) FROM public.pessoas_afectacoes a
       WHERE a.pessoa_id = p_pessoa AND a.organization_id = p_org AND a.deleted_at IS NULL AND coalesce(a.valido_ate, 'infinity') >= current_date
         AND jsonb_typeof(v_cfg.docs_por_local -> a.local_id::text) = 'array');
  END IF;
  INSERT INTO public.pessoas_docs_admissao (organization_id, pessoa_id, tipo)
  SELECT DISTINCT p_org, p_pessoa, t FROM unnest(v_tipos) t
   WHERE t IN ('identificacao', 'autorizacao_residencia', 'nif_niss', 'iban', 'ficha_cadastro', 'contrato', 'carta_conducao', 'fotografia',
               'registo_criminal', 'registo_criminal_origem', 'declaracao_estrangeiro')
  ON CONFLICT DO NOTHING;
  PERFORM public.hr_processo_criar_tarefas(p_pessoa, p_org, v.id, ARRAY['admissao', 'acolhimento'], v.data_inicio);
END $f$;

CREATE FUNCTION public.rpc_hr_admissao_preparar(p_pessoa_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE v_org uuid;
BEGIN
  SELECT p.organization_id INTO v_org FROM public.pessoas p WHERE p.id = p_pessoa_id AND p.deleted_at IS NULL;
  IF v_org IS NULL OR auth.uid() IS NULL OR NOT public.has_anew_permission_in_org(auth.uid(), 'hr.pessoas.vinculos.edit', v_org) THEN
    RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501';
  END IF;
  PERFORM public.hr_admissao_preparar(p_pessoa_id, v_org);
END $f$;

-- ------------------------------------------------------------------------------------------------------------------ férias
-- 2 dias úteis por cada mês COMPLETO de contrato no ano de admissão, até 20 (manual do RH, página 20).
CREATE OR REPLACE FUNCTION public.hr_ausencias_calcular_direito_admissao(_data_admissao date)
 RETURNS TABLE(dias_direito numeric, disponivel_a_partir_de date, prazo_limite_gozo date, periodo_inicio date, periodo_fim date)
 LANGUAGE sql STABLE SET search_path TO 'public' AS $function$
  WITH base AS (
    SELECT _data_admissao AS admissao,
           make_date(extract(year FROM _data_admissao)::int, 12, 31) AS fim_ano,
           (_data_admissao + interval '6 months')::date AS disponivel,
           extract(month FROM age(make_date(extract(year FROM _data_admissao)::int + 1, 1, 1), _data_admissao))
             + 12 * extract(year FROM age(make_date(extract(year FROM _data_admissao)::int + 1, 1, 1), _data_admissao)) AS meses),
  conta AS (
    SELECT b.*, CASE WHEN b.disponivel > b.fim_ano THEN make_date(extract(year FROM b.admissao)::int + 1, 6, 30) END AS prazo FROM base b)
  SELECT least(20, 2 * c.meses)::numeric, c.disponivel, c.prazo, c.admissao, coalesce(c.prazo, c.fim_ano)
    FROM conta c WHERE _data_admissao IS NOT NULL
$function$;

-- O que falhou numa volta fica escrito na empresa: vê-se no ecrã, e uma pessoa com erro não pára as outras.
CREATE FUNCTION public.hr_rh_anotar_erro(p_org uuid, p_parte text, p_pessoa uuid, p_codigo text, p_texto text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
BEGIN
  RAISE WARNING 'RH, % (empresa %, pessoa %): % (%)', p_parte, p_org, p_pessoa, p_texto, p_codigo;
  UPDATE public.hr_rh_config SET volta_erros = (volta_erros || (p_parte || coalesce(' de ' || (SELECT btrim(p.primeiro_nome || ' ' || p.apelido) FROM public.pessoas p WHERE p.id = p_pessoa), '') || ' (' || p_codigo || ')'))[1:20]
   WHERE organization_id = p_org;
END $f$;

CREATE FUNCTION public.hr_ferias_automaticas(p_org uuid, p_hoje date) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE v_cfg public.hr_rh_config; v_tipo uuid; r record; d record; v_ano integer := extract(year FROM p_hoje)::int; v_resto numeric; v_n integer := 0;
BEGIN
  SELECT * INTO v_cfg FROM public.hr_rh_config c WHERE c.organization_id = p_org;
  IF NOT FOUND OR NOT v_cfg.ferias_automaticas THEN RETURN 0; END IF;
  SELECT t.id INTO v_tipo FROM public.hr_ausencias_tipos t WHERE t.organization_id = p_org AND t.codigo = 'FERIAS' AND t.deleted_at IS NULL AND t.activo;
  IF v_tipo IS NULL THEN RETURN 0; END IF;

  FOR r IN
    SELECT p.id AS pessoa_id, min(v.data_inicio) AS admissao, (array_agg(v.id ORDER BY v.data_inicio DESC))[1] AS vinculo_id
      FROM public.pessoas p JOIN public.pessoas_vinculos v ON v.pessoa_id = p.id AND v.organization_id = p.organization_id
     WHERE p.organization_id = p_org AND p.deleted_at IS NULL AND p.estado_registo = 'activo' AND v.deleted_at IS NULL
       AND v.tipo_contrato <> 'prestacao_servicos'
     GROUP BY p.id
    HAVING min(v.data_inicio) <= p_hoje AND bool_or(v.estado IN ('activo', 'suspenso') AND coalesce(v.data_fim, 'infinity') >= p_hoje)
  LOOP
    BEGIN
    -- Já tem direito, ou alguém acertou à mão, neste ano: não se mexe.
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.pessoas_ausencias_direitos x WHERE x.pessoa_id = r.pessoa_id AND x.organization_id = p_org
                             AND x.tipo_id = v_tipo AND x.deleted_at IS NULL AND extract(year FROM x.periodo_inicio) = v_ano)
               OR EXISTS (SELECT 1 FROM public.pessoas_ausencias_ajustes a WHERE a.pessoa_id = r.pessoa_id AND a.organization_id = p_org
                             AND a.tipo_id = v_tipo AND a.anulado_em IS NULL AND a.dias > 0 AND extract(year FROM a.periodo_inicio) = v_ano);
    IF extract(year FROM r.admissao) = v_ano THEN
      SELECT * INTO d FROM public.hr_ausencias_calcular_direito_admissao(r.admissao);
      CONTINUE WHEN d.dias_direito <= 0;
      INSERT INTO public.pessoas_ausencias_direitos
        (pessoa_id, organization_id, tipo_id, vinculo_id, periodo_inicio, periodo_fim, dias_direito, origem, notas, disponivel_a_partir_de, prazo_limite_gozo, regra_calculo)
      VALUES (r.pessoa_id, p_org, v_tipo, r.vinculo_id, d.periodo_inicio, d.periodo_fim, d.dias_direito, 'legal',
              '2 dias por cada mês completo no ano de admissão.', d.disponivel_a_partir_de, d.prazo_limite_gozo, 'admissao_proporcional');
      v_n := v_n + 1;
    ELSIF v_ano > extract(year FROM v_cfg.ativado_em - 1) THEN
      -- Quem entrou no ano passado e ainda não podia gozar leva esses dias, com o teto de 30 no mesmo ano.
      v_resto := 0;
      IF extract(year FROM r.admissao) = v_ano - 1 THEN
        SELECT greatest(0, coalesce(s.disponiveis, 0)) INTO v_resto
          FROM public.pessoas_ausencias_direitos x
          CROSS JOIN LATERAL public.hr_ausencias_saldo(r.pessoa_id, p_org, v_tipo, x.periodo_inicio) s
         WHERE x.pessoa_id = r.pessoa_id AND x.organization_id = p_org AND x.tipo_id = v_tipo AND x.deleted_at IS NULL
           AND x.regra_calculo = 'admissao_proporcional' AND x.prazo_limite_gozo IS NOT NULL LIMIT 1;
        v_resto := coalesce(v_resto, 0);
      END IF;
      INSERT INTO public.pessoas_ausencias_direitos (pessoa_id, organization_id, tipo_id, vinculo_id, periodo_inicio, periodo_fim, dias_direito, origem, notas)
      VALUES (r.pessoa_id, p_org, v_tipo, r.vinculo_id, make_date(v_ano, 1, 1), make_date(v_ano, 12, 31),
              CASE WHEN v_resto > 0 THEN greatest(v_cfg.ferias_dias, least(30, v_cfg.ferias_dias + v_resto)) ELSE v_cfg.ferias_dias END, 'legal',
              CASE WHEN v_resto > 0 THEN 'Vencidas a 1 de janeiro, com os dias que ficaram do ano de admissão (até 30).' ELSE 'Vencidas a 1 de janeiro.' END);
      v_n := v_n + 1;
    END IF;
    EXCEPTION WHEN OTHERS THEN PERFORM public.hr_rh_anotar_erro(p_org, 'Férias', r.pessoa_id, SQLSTATE, SQLERRM);
    END;
  END LOOP;
  RETURN v_n;
END $f$;

-- ------------------------------------------------------------------------------------------------------------------- saída
CREATE FUNCTION public.rpc_hr_saida_registar(p_vinculo_id uuid, p_iniciativa text, p_motivo text, p_comunicada_em date, p_data_fim date,
  p_aviso_exigido integer DEFAULT NULL, p_ferias numeric DEFAULT NULL, p_ferias_desde date DEFAULT NULL, p_compensacao numeric DEFAULT NULL,
  p_desligar_acesso boolean DEFAULT true) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE v_uid uuid := auth.uid(); v record; v_user uuid; v_id uuid;
BEGIN
  SELECT x.id, x.pessoa_id, x.organization_id, x.estado, x.data_inicio, x.data_fim INTO v
    FROM public.pessoas_vinculos x WHERE x.id = p_vinculo_id AND x.deleted_at IS NULL FOR UPDATE;
  IF v_uid IS NULL OR NOT FOUND OR NOT public.has_anew_permission_in_org(v_uid, 'hr.pessoas.vinculos.edit', v.organization_id) THEN
    RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501';
  END IF;
  IF v.estado NOT IN ('activo', 'suspenso') THEN RAISE EXCEPTION 'contrato_sem_vigor' USING ERRCODE = 'P0001'; END IF;
  IF EXISTS (SELECT 1 FROM public.pessoas_saidas s WHERE s.vinculo_id = v.id AND s.anulada_em IS NULL) THEN RAISE EXCEPTION 'saida_ja_registada' USING ERRCODE = 'P0001'; END IF;
  IF p_iniciativa IS NULL OR length(btrim(coalesce(p_motivo, ''))) < 3 THEN RAISE EXCEPTION 'saida_incompleta' USING ERRCODE = 'P0001'; END IF;
  IF p_comunicada_em IS NULL OR p_data_fim IS NULL OR p_comunicada_em > p_data_fim OR p_data_fim < v.data_inicio THEN
    RAISE EXCEPTION 'saida_datas' USING ERRCODE = 'P0001';
  END IF;
  SELECT au.id INTO v_user FROM public.anew_users au WHERE au.auth_user_id = v_uid LIMIT 1;

  INSERT INTO public.pessoas_saidas (organization_id, pessoa_id, vinculo_id, iniciativa, motivo, comunicada_em, data_fim, data_fim_anterior,
    aviso_exigido_dias, aviso_dado_dias, ferias_por_gozar, ferias_desde, desligar_acesso, created_by)
  VALUES (v.organization_id, v.pessoa_id, v.id, p_iniciativa, btrim(p_motivo), p_comunicada_em, p_data_fim, v.data_fim,
    p_aviso_exigido, p_data_fim - p_comunicada_em, p_ferias, p_ferias_desde, coalesce(p_desligar_acesso, true), v_uid)
  RETURNING id INTO v_id;
  IF p_compensacao IS NOT NULL THEN INSERT INTO public.pessoas_saidas_valores (saida_id, organization_id, compensacao) VALUES (v_id, v.organization_id, p_compensacao); END IF;

  PERFORM set_config('hr.alteracao_motivo', left(btrim(p_motivo), 400), true);
  PERFORM set_config('hr.vinculo_via_rpc', 'on', true);
  UPDATE public.pessoas_vinculos SET data_fim = p_data_fim, fim_decisao = 'terminar', fim_decisao_em = now(), fim_decisao_por = v_user WHERE id = v.id;
  PERFORM set_config('hr.vinculo_via_rpc', 'off', true);
  PERFORM set_config('hr.alteracao_motivo', '', true);

  PERFORM public.hr_contratos_resolver_avisos(v.id, 'decidido', NULL);
  PERFORM public.hr_processo_criar_tarefas(v.pessoa_id, v.organization_id, v.id, ARRAY['saida'], p_data_fim);
  -- Uma saída com data já passada fecha-se logo.
  PERFORM public.hr_saidas_processar(v.organization_id, (now() AT TIME ZONE 'Europe/Lisbon')::date, v_id);
  RETURN v_id;
END $f$;

CREATE FUNCTION public.rpc_hr_saida_anular(p_id uuid, p_motivo text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE s public.pessoas_saidas; v_estado text;
BEGIN
  SELECT * INTO s FROM public.pessoas_saidas x WHERE x.id = p_id FOR UPDATE;
  IF NOT FOUND OR auth.uid() IS NULL OR NOT public.has_anew_permission_in_org(auth.uid(), 'hr.pessoas.vinculos.edit', s.organization_id) THEN
    RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501';
  END IF;
  IF length(btrim(coalesce(p_motivo, ''))) < 3 THEN RAISE EXCEPTION 'saida_incompleta' USING ERRCODE = 'P0001'; END IF;
  SELECT v.estado INTO v_estado FROM public.pessoas_vinculos v WHERE v.id = s.vinculo_id FOR UPDATE;
  IF s.anulada_em IS NOT NULL OR s.concluida_em IS NOT NULL OR v_estado = 'terminado' THEN RAISE EXCEPTION 'saida_ja_fechada' USING ERRCODE = 'P0001'; END IF;

  PERFORM set_config('hr.alteracao_motivo', left(btrim(p_motivo), 400), true);
  PERFORM set_config('hr.vinculo_via_rpc', 'on', true);
  UPDATE public.pessoas_vinculos SET data_fim = s.data_fim_anterior, fim_decisao = NULL, fim_decisao_em = NULL, fim_decisao_por = NULL WHERE id = s.vinculo_id;
  PERFORM set_config('hr.vinculo_via_rpc', 'off', true);
  PERFORM set_config('hr.alteracao_motivo', '', true);
  UPDATE public.pessoas_saidas SET anulada_em = now(), anulada_motivo = btrim(p_motivo) WHERE id = s.id;
  UPDATE public.pessoas_tarefas_rh SET deleted_at = now()
   WHERE pessoa_id = s.pessoa_id AND organization_id = s.organization_id AND processo = 'saida' AND vinculo_id = s.vinculo_id AND deleted_at IS NULL;
END $f$;

-- Quem administra a plataforma ou gere os acessos da empresa: a entrada destas contas só se tira à mão.
CREATE FUNCTION public.hr_conta_protegida(p_auth uuid, p_org uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
  SELECT p_auth IS NOT NULL AND (coalesce(public.is_system_admin_user(p_auth), false) OR coalesce(public.has_anew_permission_in_org(p_auth, 'users.manage_roles', p_org), false))
$f$;

-- Depois do último dia: desliga o acesso e termina o contrato, se já não houver nada por devolver. Devolve se o contrato fechou agora.
CREATE FUNCTION public.hr_saida_fechar(p_id uuid, p_hoje date) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE s public.pessoas_saidas; c record; v_estado text; v_ficou boolean := false;
BEGIN
  SELECT * INTO s FROM public.pessoas_saidas x WHERE x.id = p_id FOR UPDATE;
  SELECT v.estado INTO v_estado FROM public.pessoas_vinculos v WHERE v.id = s.vinculo_id;
  IF s.desligar_acesso AND s.acesso_desligado_em IS NULL
     -- Quem já tem outro contrato em vigor na mesma empresa continua a precisar de entrar.
     AND NOT EXISTS (SELECT 1 FROM public.pessoas_vinculos o WHERE o.pessoa_id = s.pessoa_id AND o.organization_id = s.organization_id AND o.id <> s.vinculo_id
                        AND o.deleted_at IS NULL AND o.estado <> 'terminado' AND coalesce(o.data_fim, 'infinity') >= p_hoje) THEN
    FOR c IN SELECT pc.id, pc.anew_user_id, au.auth_user_id FROM public.pessoas_contas pc JOIN public.anew_users au ON au.id = pc.anew_user_id
              WHERE pc.pessoa_id = s.pessoa_id AND pc.organization_id = s.organization_id AND pc.estado = 'activa'
    LOOP
      IF public.hr_conta_protegida(c.auth_user_id, s.organization_id) THEN
        v_ficou := true;
      ELSE
        UPDATE public.anew_memberships SET status = 'inactive' WHERE user_id = c.anew_user_id AND organization_id = s.organization_id AND status = 'active';
        UPDATE public.pessoas_contas SET estado = 'revogada', revogada_em = now(), motivo_revogacao = 'Saída da empresa' WHERE id = c.id;
      END IF;
    END LOOP;
    -- Só fica «desligado» se ficou mesmo: senão há um aviso para o fazer à mão.
    IF NOT v_ficou THEN UPDATE public.pessoas_saidas SET acesso_desligado_em = now() WHERE id = s.id; END IF;
  END IF;
  IF s.concluida_em IS NOT NULL OR EXISTS (SELECT 1 FROM public.ativos_itens_por_devolver(s.organization_id, s.pessoa_id)) THEN RETURN false; END IF;
  IF v_estado <> 'terminado' THEN
    PERFORM set_config('hr.alteracao_motivo', left(s.motivo, 400), true);
    UPDATE public.pessoas_vinculos SET estado = 'terminado' WHERE id = s.vinculo_id;
    PERFORM set_config('hr.alteracao_motivo', '', true);
  END IF;
  UPDATE public.pessoas_saidas SET concluida_em = now() WHERE id = s.id;
  RETURN true;
END $f$;

-- Com p_so fecha só essa, e um erro chega a quem a registou; sem p_so (a rotina) cada uma por si.
CREATE FUNCTION public.hr_saidas_processar(p_org uuid, p_hoje date, p_so uuid DEFAULT NULL) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE s record; v_n integer := 0;
BEGIN
  FOR s IN SELECT x.id, x.pessoa_id FROM public.pessoas_saidas x
            WHERE x.organization_id = p_org AND x.anulada_em IS NULL AND x.data_fim < p_hoje AND (p_so IS NULL OR x.id = p_so)
              AND (x.concluida_em IS NULL OR (x.desligar_acesso AND x.acesso_desligado_em IS NULL))
  LOOP
    BEGIN
      IF public.hr_saida_fechar(s.id, p_hoje) THEN v_n := v_n + 1; END IF;
    EXCEPTION WHEN OTHERS THEN
      IF p_so IS NOT NULL THEN RAISE; END IF;
      PERFORM public.hr_rh_anotar_erro(p_org, 'Saída', s.pessoa_id, SQLSTATE, SQLERRM);
    END;
  END LOOP;
  RETURN v_n;
END $f$;

-- A farda também se devolve: entra na mesma lista do equipamento.
CREATE FUNCTION pg_temp.trocar(p_funcao regprocedure, p_antes text, p_depois text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE d text := replace(pg_get_functiondef(p_funcao), E'\r', '');
BEGIN
  -- Colado no Windows, o texto pode trazer CRLF: compara-se sempre sem ele.
  p_antes := replace(p_antes, E'\r', ''); p_depois := replace(p_depois, E'\r', '');
  IF (length(d) - length(replace(d, p_antes, ''))) / length(p_antes) <> 1 THEN RAISE EXCEPTION 'Texto não encontrado uma só vez em %', p_funcao; END IF;
  EXECUTE replace(d, p_antes, p_depois);
END $f$;
SELECT pg_temp.trocar('public.ativos_itens_por_devolver(uuid,uuid)'::regprocedure,
$a$     AND pe.estado = 'atribuido'
  UNION ALL
  -- viaturas$a$,
$b$     AND pe.estado = 'atribuido'
  UNION ALL
  -- a farda (não é um ativo: o próprio registo da entrega)
  SELECT pf.pessoa_id, 'ativo'::text, pf.id, NULL::uuid, NULL::text, 'Farda: ' || pf.descricao, pf.entrega
    FROM public.pessoas_equipamentos pf
   WHERE pf.organization_id = p_org AND pf.ativo_id IS NULL AND pf.estado = 'atribuido'
     AND (p_pessoa_id IS NULL OR pf.pessoa_id = p_pessoa_id)
  UNION ALL
  -- viaturas$b$);

-- ------------------------------------------------------------------------------------------------------------------ avisos
-- O que devia estar na lista hoje. Quem decide se é novo, se mudou ou se já se resolveu é hr_avisos_atualizar.
-- Os pedidos de ausência por decidir. O motivo não se diz: pode ser de saúde.
CREATE FUNCTION public.hr_pedidos_por_decidir(p_org uuid)
RETURNS TABLE (pedido_id uuid, chave text, tipo text, pessoa_id uuid, data_limite date, titulo text, mensagem text, link text, prioridade text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
  SELECT a.id, 'pedido:' || a.id, 'pedido', a.pessoa_id, least(a.created_at::date + 5, greatest(a.data_inicio, a.created_at::date)),
         btrim(p.primeiro_nome || ' ' || p.apelido) || ': pedido de ' || CASE WHEN t.codigo = 'FERIAS' THEN 'férias' ELSE 'ausência' END || ' por decidir',
         CASE WHEN a.data_fim = a.data_inicio THEN 'Dia ' || to_char(a.data_inicio, 'DD/MM/YYYY') ELSE 'De ' || to_char(a.data_inicio, 'DD/MM/YYYY') || ' a ' || to_char(a.data_fim, 'DD/MM/YYYY') END
           || CASE WHEN a.estado = 'pendente_chefia' THEN '. Falta a resposta do responsável.' ELSE '. Falta a resposta do RH.' END,
         '/rh-exemplo/assiduidade-e-ausencias?dominio=ausencias&tab=aprovacoes', 'high'
    FROM public.pessoas_ausencias_pedidos a JOIN public.hr_ausencias_tipos t ON t.id = a.tipo_id
    JOIN public.pessoas p ON p.id = a.pessoa_id AND p.organization_id = a.organization_id AND p.deleted_at IS NULL
   WHERE a.organization_id = p_org AND a.estado IN ('pendente_chefia', 'pendente_rh')
$f$;

CREATE FUNCTION public.hr_avisos_candidatos(p_org uuid, p_hoje date)
RETURNS TABLE (chave text, tipo text, pessoa_id uuid, data_limite date, titulo text, mensagem text, link text, prioridade text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
  WITH cfg AS (SELECT * FROM public.hr_rh_config c WHERE c.organization_id = p_org),
  gente AS (
    SELECT p.id, btrim(p.primeiro_nome || ' ' || p.apelido) AS nome, '/rh-exemplo/pessoas/' || p.id::text || '?aba=' AS ficha,
           v.id AS vinculo_id, v.tipo_contrato, v.data_inicio, v.data_fim, v.periodo_experimental_ate, v.fim_decisao, v.motivo_termo,
           v.data_inicio >= c.ativado_em - 60 AS recente, v.created_at::date >= greatest(c.ativado_em, p_hoje - 60) AS contrato_novo,
           (SELECT d.data_nascimento FROM public.pessoas_dados_pessoais d WHERE d.pessoa_id = p.id AND d.organization_id = p_org LIMIT 1) AS nascimento
      FROM public.pessoas p CROSS JOIN cfg c
      CROSS JOIN LATERAL (
        SELECT x.* FROM public.pessoas_vinculos x
         WHERE x.pessoa_id = p.id AND x.organization_id = p_org AND x.deleted_at IS NULL AND x.estado <> 'terminado' AND coalesce(x.data_fim, 'infinity') >= p_hoje
         ORDER BY (x.data_inicio <= p_hoje) DESC, x.data_inicio DESC LIMIT 1) v
     WHERE p.organization_id = p_org AND p.deleted_at IS NULL AND p.estado_registo = 'activo'),
  med AS (
    SELECT DISTINCT ON (m.pessoa_id) m.pessoa_id, m.realizada_em, m.proxima_em FROM public.pessoas_medicina m
     WHERE m.organization_id = p_org AND m.deleted_at IS NULL AND m.realizada_em IS NOT NULL ORDER BY m.pessoa_id, m.realizada_em DESC),
  exper AS (
    SELECT g.*, g.data_inicio + (g.periodo_experimental_ate - g.data_inicio) / 2 AS meio,
           g.periodo_experimental_ate - CASE WHEN g.periodo_experimental_ate - g.data_inicio > 120 THEN 30 WHEN g.periodo_experimental_ate - g.data_inicio > 60 THEN 7 ELSE 0 END AS decidir
      FROM gente g WHERE g.periodo_experimental_ate >= p_hoje AND g.data_inicio <= p_hoje AND g.fim_decisao IS NULL),
  residencia AS (
    SELECT g.id, max(x.ate) AS ate FROM gente g JOIN (
        SELECT i.pessoa_id, i.validade_documento AS ate FROM public.pessoas_identificacao i WHERE i.organization_id = p_org AND i.tipo_documento = 'titulo_residencia'
        UNION ALL
        SELECT d.pessoa_id, d.valido_ate FROM public.pessoas_docs_admissao d WHERE d.organization_id = p_org AND d.deleted_at IS NULL AND d.tipo = 'autorizacao_residencia' AND d.estado = 'recebido') x ON x.pessoa_id = g.id
     WHERE x.ate IS NOT NULL GROUP BY g.id),
  validades AS (
    SELECT g.id, x.que, max(x.ate) AS ate FROM gente g JOIN (
        SELECT i.pessoa_id, 'o documento de identificação'::text AS que, i.validade_documento AS ate FROM public.pessoas_identificacao i
         WHERE i.organization_id = p_org AND i.tipo_documento IS DISTINCT FROM 'titulo_residencia'
        UNION ALL SELECT i.pessoa_id, 'a carta de condução', i.carta_conducao_validade FROM public.pessoas_identificacao i WHERE i.organization_id = p_org
        UNION ALL SELECT d.pessoa_id, CASE d.tipo WHEN 'identificacao' THEN 'o documento de identificação' WHEN 'carta_conducao' THEN 'a carta de condução'
                         WHEN 'registo_criminal' THEN 'o registo criminal' WHEN 'registo_criminal_origem' THEN 'o registo criminal do país de origem'
                         WHEN 'outro' THEN '«' || d.titulo || '»' ELSE 'um documento da pasta' END, d.valido_ate
                    FROM public.pessoas_docs_admissao d WHERE d.organization_id = p_org AND d.deleted_at IS NULL AND d.tipo <> 'autorizacao_residencia' AND d.estado = 'recebido') x ON x.pessoa_id = g.id
     WHERE x.ate IS NOT NULL GROUP BY g.id, x.que),
  baixas AS (
    SELECT a.pessoa_id, max(a.data_fim) AS fim, sum(a.data_fim - a.data_inicio + 1) AS dias
      FROM public.pessoas_ausencias_pedidos a JOIN public.hr_ausencias_tipos t ON t.id = a.tipo_id
     WHERE a.organization_id = p_org AND a.estado = 'aprovado' AND t.categoria = 'doenca' AND a.data_fim >= p_hoje - 120 AND a.data_inicio <= p_hoje
     GROUP BY a.pessoa_id),
  tudo AS (
    -- período experimental
    SELECT 'exp_meio:' || e.vinculo_id AS chave, 'experimental' AS tipo, e.id AS pessoa_id, e.meio + 7 AS data_limite,
           e.nome || ': meio do período experimental' AS titulo,
           'Fale com a pessoa e com o responsável sobre como está a correr. O período acaba a ' || to_char(e.periodo_experimental_ate, 'DD/MM/YYYY') || '.' AS mensagem,
           e.ficha || 'processos' AS link, 'medium' AS prioridade
      FROM exper e WHERE p_hoje >= e.meio AND p_hoje < e.decidir - 15
    UNION ALL
    SELECT 'exp_fim:' || e.vinculo_id, 'experimental', e.id, e.decidir, e.nome || ': decidir o período experimental',
           'Avalie e decida se a pessoa fica. O período acaba a ' || to_char(e.periodo_experimental_ate, 'DD/MM/YYYY') || ' e, se não ficar, tem de ser avisada antes.',
           e.ficha || 'processos', 'high'
      FROM exper e WHERE p_hoje >= e.decidir - 15
    -- contratos com fim
    UNION ALL
    SELECT 'renovar:' || g.vinculo_id || ':' || g.data_fim, 'contrato', g.id, g.data_fim - 15, g.nome || ': renovar ou não o contrato',
           CASE WHEN p_hoje <= g.data_fim - 15
             THEN 'Acaba a ' || to_char(g.data_fim, 'DD/MM/YYYY') || '. Se a empresa não quiser renovar, a carta tem de seguir até ' || to_char(g.data_fim - 15, 'DD/MM/YYYY') || '. A pessoa pode avisar até ' || to_char(g.data_fim - 8, 'DD/MM/YYYY') || '.'
             ELSE 'Já passou o prazo de 15 dias para a empresa avisar. Sem acordo, o contrato renova a ' || to_char(g.data_fim, 'DD/MM/YYYY') || '.' END,
           g.ficha || 'contratos', 'high'
      FROM gente g WHERE g.tipo_contrato = 'termo_certo' AND g.fim_decisao IS NULL AND g.data_fim - 30 <= p_hoje
    UNION ALL
    SELECT 'fim:' || g.vinculo_id || ':' || g.data_fim, 'contrato', g.id, g.data_fim, g.nome || ': o contrato acaba',
           'Acaba a ' || to_char(g.data_fim, 'DD/MM/YYYY') || '. Diga o que acontece a seguir.', g.ficha || 'contratos', 'medium'
      FROM gente g WHERE g.tipo_contrato NOT IN ('termo_certo', 'sem_termo') AND g.fim_decisao IS NULL AND g.data_fim - 30 <= p_hoje
    UNION ALL
    SELECT 'motivo:' || g.vinculo_id, 'contrato', g.id, greatest(g.data_inicio, c.ativado_em), g.nome || ': falta o motivo do termo',
           'Um contrato a termo sem o motivo escrito passa a contrato sem termo.', g.ficha || 'contratos', 'high'
      FROM gente g CROSS JOIN cfg c WHERE g.tipo_contrato IN ('termo_certo', 'termo_incerto') AND nullif(btrim(coalesce(g.motivo_termo, '')), '') IS NULL AND g.contrato_novo
    -- documentos
    UNION ALL
    SELECT 'residencia:' || r.id || ':' || r.ate, 'residencia', r.id, r.ate, g.nome || ': autorização de residência',
           CASE WHEN r.ate < p_hoje THEN 'Acabou a ' ELSE 'Acaba a ' END || to_char(r.ate, 'DD/MM/YYYY') || '. A renovação pede-se até 30 dias antes. Peça o comprovativo.',
           g.ficha || 'processos', CASE WHEN r.ate - 30 <= p_hoje THEN 'high' ELSE 'medium' END
      FROM residencia r JOIN gente g ON g.id = r.id WHERE r.ate - 90 <= p_hoje
    UNION ALL
    SELECT 'validade:' || r.id || ':' || md5(r.que) || ':' || r.ate, 'documento', r.id, r.ate, g.nome || ': documento a acabar',
           CASE WHEN r.ate < p_hoje THEN 'Acabou ' ELSE 'Acaba ' END || r.que || ' a ' || to_char(r.ate, 'DD/MM/YYYY') || '. Peça o novo.', g.ficha || 'processos', 'medium'
      FROM validades r JOIN gente g ON g.id = r.id WHERE r.ate - 30 <= p_hoje
    UNION ALL
    SELECT 'docs:' || g.id, 'documento', g.id, g.data_inicio, g.nome || ': faltam ' || x.n || CASE WHEN x.n = 1 THEN ' documento' ELSE ' documentos' END,
           'Têm de estar completos antes de a pessoa começar, a ' || to_char(g.data_inicio, 'DD/MM/YYYY') || '.', g.ficha || 'processos', CASE WHEN g.data_inicio <= p_hoje THEN 'high' ELSE 'medium' END
      FROM gente g CROSS JOIN LATERAL (SELECT count(*) AS n FROM public.pessoas_docs_admissao d
             WHERE d.pessoa_id = g.id AND d.organization_id = p_org AND d.deleted_at IS NULL AND d.estado IN ('por_pedir', 'pedido')) x
     WHERE x.n > 0 AND g.recente
    -- medicina do trabalho
    UNION ALL
    SELECT 'med_admissao:' || g.vinculo_id, 'medicina', g.id, g.data_inicio, g.nome || ': consulta de admissão',
           'A consulta de medicina do trabalho faz-se antes de começar, a ' || to_char(g.data_inicio, 'DD/MM/YYYY') || '. Em caso de urgência, até 15 dias depois.',
           g.ficha || 'processos', CASE WHEN g.data_inicio <= p_hoje THEN 'high' ELSE 'medium' END
      FROM gente g LEFT JOIN med m ON m.pessoa_id = g.id WHERE g.recente AND g.tipo_contrato <> 'prestacao_servicos' AND m.pessoa_id IS NULL
    UNION ALL
    SELECT 'med_periodica:' || g.id || ':' || x.quando, 'medicina', g.id, x.quando, g.nome || ': consulta periódica',
           'A última foi a ' || to_char(m.realizada_em, 'DD/MM/YYYY') || '. A próxima é até ' || to_char(x.quando, 'DD/MM/YYYY') || '.', g.ficha || 'processos', CASE WHEN x.quando < p_hoje THEN 'high' ELSE 'medium' END
      FROM gente g JOIN med m ON m.pessoa_id = g.id
      CROSS JOIN LATERAL (SELECT coalesce(m.proxima_em, (m.realizada_em + CASE WHEN g.nascimento IS NOT NULL AND g.nascimento <= (m.realizada_em - interval '50 years')::date
                                                                          THEN interval '1 year' ELSE interval '2 years' END)::date) AS quando) x
     WHERE x.quando - 60 <= p_hoje AND g.tipo_contrato <> 'prestacao_servicos'
    UNION ALL
    SELECT 'med_regresso:' || g.id || ':' || b.fim, 'medicina', g.id, b.fim + 10, g.nome || ': consulta de regresso',
           'Esteve ' || b.dias || ' dias de baixa, até ' || to_char(b.fim, 'DD/MM/YYYY') || '. Depois de mais de 30 dias tem de ir à medicina do trabalho.', g.ficha || 'processos', 'high'
      FROM gente g JOIN baixas b ON b.pessoa_id = g.id LEFT JOIN med m ON m.pessoa_id = g.id
     WHERE b.dias > 30 AND b.fim < p_hoje AND b.fim >= p_hoje - 60 AND (m.realizada_em IS NULL OR m.realizada_em <= b.fim)
    UNION ALL
    SELECT 'med_sem_registo', 'medicina', NULL, NULL, x.n || ' pessoas sem consulta registada', 'Registe a última consulta de cada pessoa. A partir daí a Olyvia avisa sozinha.',
           '/rh-exemplo/avisos?ver=medicina', 'low'
      FROM (SELECT count(*) AS n FROM gente g LEFT JOIN med m ON m.pessoa_id = g.id WHERE NOT g.recente AND m.pessoa_id IS NULL AND g.tipo_contrato <> 'prestacao_servicos') x WHERE x.n > 0
    -- baixas e acidentes
    UNION ALL
    SELECT 'certificado:' || a.id, 'baixa', g.id, a.data_inicio + 5, g.nome || ': falta o certificado da baixa', 'Baixa de ' || to_char(a.data_inicio, 'DD/MM') || ' a ' || to_char(a.data_fim, 'DD/MM/YYYY') || '. Junte o certificado.',
           g.ficha || 'processos', 'medium'
      FROM gente g JOIN public.pessoas_ausencias_pedidos a ON a.pessoa_id = g.id AND a.organization_id = p_org AND a.estado = 'aprovado'
      JOIN public.hr_ausencias_tipos t ON t.id = a.tipo_id AND t.codigo = 'BAIXA_MEDICA' CROSS JOIN cfg c
     WHERE a.data_inicio <= p_hoje AND a.created_at::date >= greatest(c.ativado_em, p_hoje - 60)
       AND NOT EXISTS (SELECT 1 FROM public.pessoas_ficheiros_rh f WHERE f.ref_id = a.id AND f.organization_id = p_org AND f.area = 'baixa' AND f.deleted_at IS NULL)
    UNION ALL
    SELECT 'acidente:' || a.id, 'acidente', g.id, a.data + 1, g.nome || ': acidente por comunicar à seguradora', 'Acidente de ' || to_char(a.data, 'DD/MM/YYYY') || '. Envie os dados à seguradora.', g.ficha || 'processos', 'high'
      FROM gente g JOIN public.pessoas_acidentes a ON a.pessoa_id = g.id AND a.organization_id = p_org AND a.deleted_at IS NULL WHERE a.enviado_em IS NULL
    UNION ALL
    SELECT 'participacao:' || a.id, 'acidente', g.id, a.enviado_em + 10, g.nome || ': falta a cópia da participação', 'A seguradora envia a participação do acidente de ' || to_char(a.data, 'DD/MM/YYYY') || '. Guarde a cópia na ficha.', g.ficha || 'processos', 'medium'
      FROM gente g JOIN public.pessoas_acidentes a ON a.pessoa_id = g.id AND a.organization_id = p_org AND a.deleted_at IS NULL WHERE a.enviado_em + 5 <= p_hoje AND a.participado_em IS NULL
    -- listas por fazer
    UNION ALL
    SELECT 'tarefas:' || g.id || ':' || x.processo, 'lista', g.id, x.prazo, g.nome || ': ' || x.n || CASE WHEN x.n = 1 THEN ' passo' ELSE ' passos' END || ' por fazer ' || CASE x.processo WHEN 'admissao' THEN 'na admissão' WHEN 'saida' THEN 'na saída' ELSE 'no acolhimento' END,
           'O mais atrasado: ' || x.primeiro || '.', g.ficha || 'processos', 'medium'
      FROM gente g CROSS JOIN LATERAL (
        SELECT t.processo, count(*) AS n, min(t.prazo) AS prazo, (array_agg(t.titulo ORDER BY t.prazo, t.ordem))[1] AS primeiro FROM public.pessoas_tarefas_rh t
         WHERE t.pessoa_id = g.id AND t.organization_id = p_org AND t.deleted_at IS NULL AND t.estado = 'por_fazer' AND t.prazo <= p_hoje + 1 GROUP BY t.processo) x
    UNION ALL
    SELECT 'devolver:' || s.id, 'saida', p.id, s.data_fim, btrim(p.primeiro_nome || ' ' || p.apelido) || ': falta devolver farda ou equipamento', 'Já saiu a ' || to_char(s.data_fim, 'DD/MM/YYYY') || '. O contrato só fecha quando tudo estiver devolvido.',
           '/rh-exemplo/pessoas/' || p.id::text || '?aba=processos', 'high'
      FROM public.pessoas_saidas s JOIN public.pessoas p ON p.id = s.pessoa_id AND p.deleted_at IS NULL WHERE s.organization_id = p_org AND s.anulada_em IS NULL AND s.concluida_em IS NULL AND s.data_fim < p_hoje
    UNION ALL
    SELECT 'acesso:' || s.id, 'saida', p.id, s.data_fim, btrim(p.primeiro_nome || ' ' || p.apelido) || ': tirar o acesso à mão', 'Já saiu a ' || to_char(s.data_fim, 'DD/MM/YYYY') || ', mas a conta gere acessos e não se desliga sozinha. Faça-o em «Utilizadores».',
           '/rh-exemplo/pessoas/' || p.id::text || '?aba=processos', 'high'
      FROM public.pessoas_saidas s JOIN public.pessoas p ON p.id = s.pessoa_id AND p.deleted_at IS NULL
     WHERE s.organization_id = p_org AND s.anulada_em IS NULL AND s.desligar_acesso AND s.acesso_desligado_em IS NULL AND s.data_fim < p_hoje
       AND EXISTS (SELECT 1 FROM public.pessoas_contas pc JOIN public.anew_users au ON au.id = pc.anew_user_id
                    WHERE pc.pessoa_id = s.pessoa_id AND pc.organization_id = p_org AND pc.estado = 'activa' AND public.hr_conta_protegida(au.auth_user_id, p_org))
       AND NOT EXISTS (SELECT 1 FROM public.pessoas_vinculos o WHERE o.pessoa_id = s.pessoa_id AND o.organization_id = p_org AND o.id <> s.vinculo_id
                          AND o.deleted_at IS NULL AND o.estado <> 'terminado' AND coalesce(o.data_fim, 'infinity') >= p_hoje)
    -- contabilidade
    UNION ALL
    SELECT 'cont_entrada:' || g.vinculo_id, 'contabilidade', g.id, g.data_inicio, g.nome || ': comunicar a entrada à contabilidade', 'Começa a ' || to_char(g.data_inicio, 'DD/MM/YYYY') || '. A Segurança Social tem de saber antes.', g.ficha || 'processos', 'high'
      FROM gente g WHERE g.contrato_novo AND g.recente AND g.tipo_contrato <> 'prestacao_servicos'
    UNION ALL
    SELECT 'cont_salario:' || r.id, 'contabilidade', g.id, make_date(extract(year FROM r.valido_de)::int, extract(month FROM r.valido_de)::int, c.alteracoes_dia), g.nome || ': comunicar o novo salário à contabilidade',
           'Vale a partir de ' || to_char(r.valido_de, 'DD/MM/YYYY') || '. Tem de seguir antes do dia ' || c.alteracoes_dia || '.', g.ficha || 'processos', 'high'
      FROM gente g CROSS JOIN cfg c JOIN public.pessoas_retribuicoes r ON r.pessoa_id = g.id AND r.organization_id = p_org AND r.deleted_at IS NULL
     WHERE r.created_at::date >= greatest(c.ativado_em, p_hoje - 60) AND r.valido_de > g.data_inicio
    UNION ALL
    SELECT 'cont_cargo:' || k.id, 'contabilidade', g.id, make_date(extract(year FROM k.valido_de)::int, extract(month FROM k.valido_de)::int, c.alteracoes_dia), g.nome || ': comunicar a nova categoria à contabilidade',
           'Vale a partir de ' || to_char(k.valido_de, 'DD/MM/YYYY') || '. Tem de seguir antes do dia ' || c.alteracoes_dia || '.', g.ficha || 'processos', 'high'
      FROM gente g CROSS JOIN cfg c JOIN public.pessoas_cargos k ON k.pessoa_id = g.id AND k.organization_id = p_org
     WHERE k.created_at::date >= greatest(c.ativado_em, p_hoje - 60) AND k.valido_de > g.data_inicio
    UNION ALL
    SELECT 'cont_saida:' || s.id, 'contabilidade', p.id, s.created_at::date + 1, btrim(p.primeiro_nome || ' ' || p.apelido) || ': comunicar a saída à contabilidade', 'Último dia: ' || to_char(s.data_fim, 'DD/MM/YYYY') || '. Diga o motivo, a iniciativa e o aviso prévio.',
           '/rh-exemplo/pessoas/' || p.id::text || '?aba=processos', 'high'
      FROM public.pessoas_saidas s JOIN public.pessoas p ON p.id = s.pessoa_id AND p.deleted_at IS NULL WHERE s.organization_id = p_org AND s.anulada_em IS NULL AND s.created_at::date >= p_hoje - 60
    -- pedidos por decidir
    UNION ALL
    SELECT d.chave, d.tipo, d.pessoa_id, d.data_limite, d.titulo, d.mensagem, d.link, d.prioridade FROM public.hr_pedidos_por_decidir(p_org) d
    UNION ALL
    SELECT 'horas_extra:' || to_char(p_hoje, 'YYYY-MM'), 'pedido', NULL, x.primeiro + 5, CASE WHEN x.n = 1 THEN '1 registo de horas extra por decidir' ELSE x.n || ' registos de horas extra por decidir' END,
           'Enquanto não se decidem, não entram no pagamento.', '/rh-exemplo/assiduidade-e-ausencias?dominio=assiduidade', 'medium'
      FROM (SELECT count(*) AS n, min(h.created_at)::date AS primeiro FROM public.pessoas_horas_extra h JOIN gente g ON g.id = h.pessoa_id
             WHERE h.organization_id = p_org AND h.estado = 'pendente' AND h.data >= p_hoje - 90) x WHERE x.n > 0
    -- todos os meses
    UNION ALL
    SELECT 'mapa:' || to_char(p_hoje, 'YYYY-MM'), 'contabilidade', NULL, date_trunc('month', p_hoje)::date + c.mapa_dia - 1, 'Enviar o mapa do mês à contabilidade', 'Tem de seguir até ao dia ' || c.mapa_dia || '. Está em Processamento salarial, separador «Contabilidade».',
           '/rh-exemplo/processamento-salarial?tab=contabilidade', 'high'
      FROM cfg c WHERE EXISTS (SELECT 1 FROM gente) AND extract(day FROM p_hoje) <= 20 AND date_trunc('month', p_hoje) > c.ativado_em
    UNION ALL
    SELECT 'dia20:' || to_char(p_hoje, 'YYYY-MM'), 'contabilidade', NULL, date_trunc('month', p_hoje)::date + c.alteracoes_dia - 1, 'Últimos dias para mudar salários e categorias', 'O que mudar este mês tem de chegar à contabilidade até ao dia ' || c.alteracoes_dia || '.', '/rh-exemplo/avisos?ver=contabilidade', 'medium'
      FROM cfg c WHERE EXISTS (SELECT 1 FROM gente) AND extract(day FROM p_hoje) BETWEEN c.alteracoes_dia - 6 AND c.alteracoes_dia
    UNION ALL
    SELECT 'cartao:' || to_char(p_hoje, 'YYYY-MM'), 'contabilidade', NULL, (date_trunc('month', p_hoje) + interval '1 month')::date - 1, 'Enviar o ficheiro do cartão refeição', 'Está em Processamento salarial, separador «Contabilidade».', '/rh-exemplo/processamento-salarial?tab=contabilidade', 'medium'
      FROM cfg c WHERE extract(day FROM p_hoje) >= 22 AND EXISTS (SELECT 1 FROM gente g JOIN public.pessoas_retribuicoes r ON r.pessoa_id = g.id AND r.organization_id = p_org AND r.deleted_at IS NULL
             AND r.subsidio_alimentacao_modo = 'cartao' AND r.valido_de <= p_hoje AND coalesce(r.valido_ate, 'infinity') >= p_hoje)
    UNION ALL
    SELECT 'recibos:' || to_char(p_hoje, 'YYYY-MM'), 'contabilidade', NULL, (date_trunc('month', p_hoje) + interval '1 month')::date - 1, 'Pedir os recibos verdes do mês', x.n || CASE WHEN x.n = 1 THEN ' pessoa passa' ELSE ' pessoas passam' END || ' recibo.', '/rh-exemplo/processamento-salarial?tab=contabilidade', 'medium'
      FROM (SELECT count(*) AS n FROM gente g WHERE g.tipo_contrato = 'prestacao_servicos' AND g.data_inicio <= p_hoje) x WHERE x.n > 0 AND extract(day FROM p_hoje) >= 22
    -- todos os anos
    UNION ALL
    SELECT 'mapa_ferias:' || extract(year FROM p_hoje), 'anual', NULL, make_date(extract(year FROM p_hoje)::int, 4, 15), 'Afixar o mapa de férias', 'Tem de estar afixado até 15 de abril e ficar até 31 de outubro. Imprime-se em «Avisos e prazos».', '/rh-exemplo/avisos?ver=ferias', 'medium'
      FROM cfg WHERE EXISTS (SELECT 1 FROM gente) AND p_hoje BETWEEN make_date(extract(year FROM p_hoje)::int, 3, 1) AND make_date(extract(year FROM p_hoje)::int, 5, 15)
    UNION ALL
    SELECT 'formacao:' || extract(year FROM p_hoje), 'anual', NULL, make_date(extract(year FROM p_hoje)::int, 12, 31), x.n || ' pessoas sem as horas de formação deste ano', 'Cada pessoa tem direito a ' || trim(to_char(c.formacao_horas, 'FM990')) || ' horas por ano.', '/rh-exemplo/avisos?ver=formacao', 'medium'
      FROM cfg c CROSS JOIN LATERAL (SELECT count(*) AS n FROM gente g WHERE g.tipo_contrato <> 'prestacao_servicos' AND g.data_inicio <= make_date(extract(year FROM p_hoje)::int, 1, 1)
             AND coalesce((SELECT sum(f.horas) FROM public.pessoas_formacoes f WHERE f.pessoa_id = g.id AND f.organization_id = p_org AND f.deleted_at IS NULL AND extract(year FROM f.realizada_em) = extract(year FROM p_hoje)), 0) < c.formacao_horas) x
     WHERE x.n > 0 AND extract(month FROM p_hoje) >= 9 AND p_hoje > c.ativado_em + 30
    UNION ALL
    SELECT 'salarios:' || extract(year FROM p_hoje), 'anual', NULL, make_date(extract(year FROM p_hoje)::int, 1, 31), 'Atualizar os salários de ' || extract(year FROM p_hoje), 'Confirme o salário mínimo e o contrato coletivo, e atualize os cargos de uma vez.', '/rh-exemplo/avisos?ver=salarios', 'high'
      FROM cfg WHERE EXISTS (SELECT 1 FROM gente) AND extract(month FROM p_hoje) = 1
    UNION ALL
    SELECT 'relatorio_unico:' || extract(year FROM p_hoje), 'anual', NULL, make_date(extract(year FROM p_hoje)::int, 4, 15), 'Relatório Único', 'Quem entrega é a empresa de medicina do trabalho. Confirme com ela a data e os dados em falta.', '/rh-exemplo/avisos?ver=formacao', 'medium'
      FROM cfg WHERE EXISTS (SELECT 1 FROM gente) AND p_hoje BETWEEN make_date(extract(year FROM p_hoje)::int, 2, 15) AND make_date(extract(year FROM p_hoje)::int, 4, 30)
  )
  SELECT t.chave, t.tipo, t.pessoa_id, t.data_limite, t.titulo, t.mensagem, t.link, t.prioridade FROM tudo t CROSS JOIN cfg c
   WHERE c.ativo AND t.tipo <> ALL (c.avisos_desligados)
$f$;

-- O sino de quem trata do RH. No período experimental e nos pedidos, também o do responsável direto.
CREATE FUNCTION public.hr_aviso_notificar(p_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE r public.hr_avisos; u record;
BEGIN
  SELECT * INTO r FROM public.hr_avisos a WHERE a.id = p_id;
  IF r.id IS NULL THEN RETURN; END IF;
  FOR u IN SELECT rh.auth_user_id AS uid, true AS rh FROM public.hr_contratos_utilizadores_rh(r.organization_id) rh
            WHERE NOT r.para_pessoa AND public.has_anew_permission_in_org(rh.auth_user_id, public.hr_aviso_permissao(r.tipo), r.organization_id)
           UNION
           SELECT x.uid, false FROM (SELECT public.hr_contratos_responsavel_user(r.pessoa_id, r.organization_id) AS uid) x
            WHERE r.tipo IN ('experimental', 'pedido') AND x.uid IS NOT NULL AND x.uid NOT IN (SELECT rh.auth_user_id FROM public.hr_contratos_utilizadores_rh(r.organization_id) rh)
           UNION
           SELECT au.auth_user_id, true FROM public.pessoas_contas pc JOIN public.anew_users au ON au.id = pc.anew_user_id
            WHERE r.para_pessoa AND pc.pessoa_id = r.pessoa_id AND pc.organization_id = r.organization_id AND pc.estado = 'activa' AND au.auth_user_id IS NOT NULL
  LOOP
    UPDATE public.notifications n SET is_resolved = true, resolved_at = now(), resolved_reason = 'substituido'
     WHERE n.type = 'hr_aviso' AND n.entity_id = r.id AND n.user_id = u.uid AND n.is_resolved = false;
    INSERT INTO public.notifications (user_id, type, title, message, link, data, organization_id, entity_type, entity_id, priority, kind)
    VALUES (u.uid, 'hr_aviso', r.titulo, r.mensagem, CASE WHEN u.rh OR r.tipo = 'pedido' THEN r.link END, jsonb_build_object('tipo', r.tipo, 'data_limite', r.data_limite),
            r.organization_id, 'hr_aviso', r.id, r.prioridade, 'alert');
  END LOOP;
  UPDATE public.hr_avisos SET notificado_em = now() WHERE id = r.id;
END $f$;

CREATE FUNCTION public.hr_avisos_atualizar(p_org uuid, p_hoje date) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE r record; u record; v_n integer := 0; v_p uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.hr_rh_config c WHERE c.organization_id = p_org AND c.ativo) THEN RETURN 0; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('hr_avisos:' || p_org::text, 0));

  -- Quem entrou há pouco ganha as listas sozinho.
  FOR v_p IN SELECT DISTINCT v.pessoa_id FROM public.pessoas_vinculos v JOIN public.pessoas p ON p.id = v.pessoa_id AND p.deleted_at IS NULL
               JOIN public.hr_rh_config c ON c.organization_id = v.organization_id
              WHERE v.organization_id = p_org AND v.deleted_at IS NULL AND v.estado <> 'terminado' AND v.created_at::date >= c.ativado_em AND v.data_inicio >= c.ativado_em - 60
                AND NOT EXISTS (SELECT 1 FROM public.pessoas_tarefas_rh t WHERE t.pessoa_id = v.pessoa_id AND t.processo = 'admissao')
  LOOP
    BEGIN PERFORM public.hr_admissao_preparar(v_p, p_org);
    EXCEPTION WHEN OTHERS THEN PERFORM public.hr_rh_anotar_erro(p_org, 'Listas de entrada', v_p, SQLSTATE, SQLERRM); END;
  END LOOP;

  CREATE TEMP TABLE IF NOT EXISTS hr_avisos_hoje (chave text PRIMARY KEY, tipo text, pessoa_id uuid, data_limite date, titulo text, mensagem text, link text, prioridade text) ON COMMIT DROP;
  TRUNCATE pg_temp.hr_avisos_hoje;
  INSERT INTO pg_temp.hr_avisos_hoje SELECT * FROM public.hr_avisos_candidatos(p_org, p_hoje) ON CONFLICT DO NOTHING;

  INSERT INTO public.hr_avisos AS a (organization_id, pessoa_id, chave, tipo, data_limite, titulo, mensagem, link, prioridade)
  SELECT p_org, h.pessoa_id, h.chave, h.tipo, h.data_limite, h.titulo, h.mensagem, h.link, h.prioridade FROM pg_temp.hr_avisos_hoje h
  ON CONFLICT (organization_id, chave) DO UPDATE
     SET data_limite = EXCLUDED.data_limite, titulo = EXCLUDED.titulo, mensagem = EXCLUDED.mensagem, link = EXCLUDED.link, prioridade = EXCLUDED.prioridade,
         -- Um aviso que se resolveu e voltou a acontecer avisa outra vez. O que alguém tratou fica tratado.
         estado = 'aberto', notificado_em = CASE WHEN a.estado = 'resolvido' THEN NULL ELSE a.notificado_em END,
         email_em = CASE WHEN a.estado = 'resolvido' THEN NULL ELSE a.email_em END, lembrete_em = CASE WHEN a.estado = 'resolvido' THEN NULL ELSE a.lembrete_em END
   WHERE a.estado <> 'tratado'
     AND (a.estado, a.data_limite, a.titulo, a.mensagem, a.link, a.prioridade) IS DISTINCT FROM ('aberto', EXCLUDED.data_limite, EXCLUDED.titulo, EXCLUDED.mensagem, EXCLUDED.link, EXCLUDED.prioridade);

  WITH fechados AS (
    UPDATE public.hr_avisos a SET estado = 'resolvido'
     WHERE a.organization_id = p_org AND a.estado = 'aberto' AND NOT a.para_pessoa AND NOT EXISTS (SELECT 1 FROM pg_temp.hr_avisos_hoje h WHERE h.chave = a.chave) RETURNING a.id)
  UPDATE public.notifications n SET is_resolved = true, resolved_at = now(), resolved_reason = 'resolvido' FROM fechados f
   WHERE n.type = 'hr_aviso' AND n.entity_id = f.id AND n.is_resolved = false;

  FOR r IN SELECT a.id FROM public.hr_avisos a WHERE a.organization_id = p_org AND a.estado = 'aberto' AND a.notificado_em IS NULL AND NOT a.para_pessoa LOOP
    PERFORM public.hr_aviso_notificar(r.id);
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END $f$;

-- Tratar um aviso (ou voltar a abri-lo).
CREATE FUNCTION public.rpc_hr_aviso_tratar(p_id uuid, p_tratado boolean, p_nota text DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE v_org uuid; v_tipo text;
BEGIN
  SELECT a.organization_id, a.tipo INTO v_org, v_tipo FROM public.hr_avisos a WHERE a.id = p_id FOR UPDATE;
  IF v_org IS NULL OR auth.uid() IS NULL OR p_tratado IS NULL OR NOT public.has_anew_permission_in_org(auth.uid(), 'hr.pessoas.vinculos.edit', v_org)
     OR NOT public.has_anew_permission_in_org(auth.uid(), public.hr_aviso_permissao(v_tipo), v_org) THEN
    RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501';
  END IF;
  UPDATE public.hr_avisos SET estado = CASE WHEN p_tratado THEN 'tratado' ELSE 'aberto' END, nota = coalesce(nullif(btrim(p_nota), ''), nota),
         tratado_por = CASE WHEN p_tratado THEN auth.uid() END, tratado_em = CASE WHEN p_tratado THEN now() END WHERE id = p_id;
  IF p_tratado THEN
    UPDATE public.notifications n SET is_resolved = true, resolved_at = now(), resolved_reason = 'tratado' WHERE n.type = 'hr_aviso' AND n.entity_id = p_id AND n.is_resolved = false;
  END IF;
END $f$;

-- Abrir a página volta a fazer as contas: não é preciso esperar pela manhã seguinte.
CREATE FUNCTION public.rpc_hr_avisos_atualizar(p_organization_id uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE v_hoje date := (now() AT TIME ZONE 'Europe/Lisbon')::date;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_anew_permission_in_org(auth.uid(), 'hr.pessoas.vinculos.edit', p_organization_id) THEN
    RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501';
  END IF;
  UPDATE public.hr_rh_config SET volta_em = now(), volta_erros = '{}' WHERE organization_id = p_organization_id;
  PERFORM public.hr_ferias_automaticas(p_organization_id, v_hoje);
  PERFORM public.hr_saidas_processar(p_organization_id, v_hoje);
  RETURN public.hr_avisos_atualizar(p_organization_id, v_hoje);
END $f$;

CREATE FUNCTION public.hr_rh_rotina_diaria(p_hoje date DEFAULT (now() AT TIME ZONE 'Europe/Lisbon')::date) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE v_org uuid; v_ferias integer := 0; v_saidas integer := 0; v_avisos integer := 0; v_erros integer := 0;
BEGIN
  -- Cada parte por si: um erro numa empresa não pára as outras.
  FOR v_org IN SELECT c.organization_id FROM public.hr_rh_config c WHERE c.ativo LOOP
    UPDATE public.hr_rh_config SET volta_em = now(), volta_erros = '{}' WHERE organization_id = v_org;
    BEGIN v_ferias := v_ferias + public.hr_ferias_automaticas(v_org, p_hoje);
    EXCEPTION WHEN OTHERS THEN PERFORM public.hr_rh_anotar_erro(v_org, 'Férias', NULL, SQLSTATE, SQLERRM); END;
    BEGIN v_saidas := v_saidas + public.hr_saidas_processar(v_org, p_hoje);
    EXCEPTION WHEN OTHERS THEN PERFORM public.hr_rh_anotar_erro(v_org, 'Saídas', NULL, SQLSTATE, SQLERRM); END;
    BEGIN v_avisos := v_avisos + public.hr_avisos_atualizar(v_org, p_hoje);
    EXCEPTION WHEN OTHERS THEN PERFORM public.hr_rh_anotar_erro(v_org, 'Avisos', NULL, SQLSTATE, SQLERRM); END;
    v_erros := v_erros + (SELECT cardinality(c.volta_erros) FROM public.hr_rh_config c WHERE c.organization_id = v_org);
  END LOOP;
  RETURN jsonb_build_object('dia', p_hoje, 'ferias', v_ferias, 'saidas', v_saidas, 'avisos', v_avisos, 'erros', v_erros);
END $f$;

-- ------------------------------------------------------------------------------------------------------------------- email
CREATE FUNCTION public.hr_avisos_destinos(p_org uuid) RETURNS TABLE (email text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
  SELECT DISTINCT lower(btrim(e.email)) FROM public.hr_rh_config c CROSS JOIN LATERAL (
      SELECT unnest(c.emails_para) AS email
      UNION ALL
      SELECT au.email FROM public.hr_contratos_utilizadores_rh(p_org) rh JOIN public.anew_users au ON au.auth_user_id = rh.auth_user_id
       WHERE cardinality(c.emails_para) = 0 AND au.deleted_at IS NULL) e
   WHERE c.organization_id = p_org AND e.email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
$f$;

-- O que há para enviar: o aviso novo, e um lembrete quando faltam 2 dias. Um só email por pessoa com as empresas do mesmo grupo (as que
-- usam a mesma caixa de envio); empresas sem nada em comum nunca se juntam. O que é de saúde ou de documentos segue sem nome nem pormenores.
CREATE FUNCTION public.hr_avisos_email_lote() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $f$
  WITH hoje AS (SELECT (now() AT TIME ZONE 'Europe/Lisbon')::date AS d),
  por_enviar AS (
    SELECT a.id, a.organization_id, a.pessoa_id, a.para_pessoa, a.tipo, a.data_limite, a.prioridade, c.smtp_organization_id, coalesce(c.smtp_organization_id, c.organization_id) AS grupo, o.name AS empresa,
           a.email_em IS NOT NULL AS lembrete, x.reservado,
           CASE WHEN NOT x.reservado THEN a.titulo WHEN a.tipo IN ('documento', 'residencia') THEN 'Documentos de uma pessoa' ELSE 'Medicina do trabalho, baixas ou acidentes' END AS titulo,
           CASE WHEN x.reservado THEN 'Veja na Olyvia de quem é e o que fazer.' ELSE a.mensagem END AS mensagem,
           CASE WHEN x.reservado THEN '/rh-exemplo/avisos' ELSE a.link END AS link
      FROM public.hr_avisos a JOIN public.hr_rh_config c ON c.organization_id = a.organization_id AND c.ativo AND c.emails_ativos
      JOIN public.anew_organizations o ON o.id = a.organization_id CROSS JOIN hoje
      CROSS JOIN LATERAL (SELECT a.pessoa_id IS NOT NULL AND public.hr_aviso_permissao(a.tipo) <> 'hr.pessoas.vinculos.edit' AS reservado) x
     WHERE a.estado = 'aberto' AND CASE WHEN a.para_pessoa THEN a.email_em IS NULL AND a.created_at > now() - interval '7 days'
           ELSE a.email_em IS NULL OR (a.lembrete_em IS NULL AND a.data_limite <= hoje.d + 2 AND a.email_em < now() - interval '2 days') END),
  rh AS (SELECT e.organization_id, d.email FROM (SELECT DISTINCT p.organization_id FROM por_enviar p) e CROSS JOIN LATERAL public.hr_avisos_destinos(e.organization_id) d),
  -- Quem recebe cada aviso: o RH, o responsável da pessoa (nos pedidos e no período experimental) ou a própria pessoa (a resposta ao pedido).
  quem AS (
    SELECT p.id, rh.email, false AS so_responsavel FROM por_enviar p JOIN rh ON rh.organization_id = p.organization_id WHERE NOT p.para_pessoa
    UNION ALL
    SELECT p.id, lower(btrim(au.email)), true FROM por_enviar p JOIN public.anew_users au ON au.auth_user_id = public.hr_contratos_responsavel_user(p.pessoa_id, p.organization_id) AND au.deleted_at IS NULL
     WHERE NOT p.para_pessoa AND p.tipo IN ('experimental', 'pedido') AND NOT EXISTS (SELECT 1 FROM rh WHERE rh.organization_id = p.organization_id AND rh.email = lower(btrim(au.email)))
    UNION ALL
    SELECT p.id, lower(btrim(au.email)), false FROM por_enviar p JOIN public.pessoas_contas pc ON pc.pessoa_id = p.pessoa_id AND pc.organization_id = p.organization_id AND pc.estado = 'activa'
      JOIN public.anew_users au ON au.id = pc.anew_user_id AND au.deleted_at IS NULL WHERE p.para_pessoa),
  empresas AS (
    SELECT q.email, p.para_pessoa, p.organization_id, p.grupo, p.empresa, p.smtp_organization_id,
           jsonb_agg(jsonb_build_object('id', p.id, 'tipo', p.tipo, 'titulo', p.titulo, 'mensagem', p.mensagem, 'data_limite', p.data_limite,
                     'link', CASE WHEN q.so_responsavel AND p.tipo <> 'pedido' THEN NULL ELSE p.link END, 'prioridade', p.prioridade, 'lembrete', p.lembrete)
                     ORDER BY p.data_limite NULLS LAST, p.titulo) AS avisos
      FROM por_enviar p JOIN quem q ON q.id = p.id WHERE q.email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
     GROUP BY q.email, p.para_pessoa, p.organization_id, p.grupo, p.empresa, p.smtp_organization_id)
  SELECT coalesce(jsonb_agg(jsonb_build_object('email', g.email, 'pessoal', g.para_pessoa, 'empresas', g.empresas) ORDER BY g.email, g.para_pessoa, g.grupo), '[]'::jsonb) FROM (
    SELECT e.email, e.para_pessoa, e.grupo, jsonb_agg(jsonb_build_object('id', e.organization_id, 'nome', e.empresa, 'smtp', e.smtp_organization_id, 'avisos', e.avisos) ORDER BY e.empresa) AS empresas
      FROM empresas e GROUP BY e.email, e.para_pessoa, e.grupo) g
$f$;

CREATE FUNCTION public.hr_avisos_email_marcar(p_ids uuid[], p_erro text DEFAULT NULL) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path TO '' AS $f$
  UPDATE public.hr_avisos SET
    lembrete_em = CASE WHEN p_erro IS NULL AND email_em IS NOT NULL THEN now() ELSE lembrete_em END,
    email_em    = CASE WHEN p_erro IS NULL AND email_em IS NULL THEN now() ELSE email_em END,
    email_erro  = left(p_erro, 300),
    estado      = CASE WHEN p_erro IS NULL AND para_pessoa THEN 'resolvido' ELSE estado END
   WHERE id = ANY (p_ids)
$f$;

CREATE FUNCTION public.fn_hr_avisos_email_agendado() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'extensions', 'vault' AS $f$
DECLARE v_url text; v_chave text;
BEGIN
  -- O que não tem como seguir fica escrito no próprio aviso: vê-se em «Avisos e prazos».
  UPDATE public.hr_avisos a SET email_erro = 'Ninguém para receber. Escreva os emails em «Configurar».' FROM public.hr_rh_config c
   WHERE c.organization_id = a.organization_id AND c.ativo AND c.emails_ativos AND a.estado = 'aberto' AND a.email_em IS NULL AND NOT a.para_pessoa
     AND NOT EXISTS (SELECT 1 FROM public.hr_avisos_destinos(c.organization_id));
  SELECT s.decrypted_secret INTO v_url FROM vault.decrypted_secrets s WHERE s.name = 'erp_funcoes_url' LIMIT 1;
  SELECT s.decrypted_secret INTO v_chave FROM vault.decrypted_secrets s WHERE s.name = 'agentes_segredo' LIMIT 1;
  IF v_url IS NULL OR v_chave IS NULL THEN
    RAISE WARNING 'fn_hr_avisos_email_agendado: falta % no Vault; os emails não seguiram.', CASE WHEN v_url IS NULL THEN 'erp_funcoes_url' ELSE 'agentes_segredo' END;
    UPDATE public.hr_avisos a SET email_erro = 'O envio de emails não está ligado no servidor.' FROM public.hr_rh_config c
     WHERE c.organization_id = a.organization_id AND c.ativo AND c.emails_ativos AND a.estado = 'aberto' AND a.email_em IS NULL;
    RETURN;
  END IF;
  PERFORM net.http_post(url := rtrim(v_url, '/') || '/hr-avisos-email',
    headers := jsonb_build_object('Authorization', 'Bearer ' || v_chave, 'Content-Type', 'application/json'), body := '{}'::jsonb, timeout_milliseconds := 120000);
END $f$;

-- --------------------------------------------------------------------------------------------------------- horas por folga
-- As horas extra passam a folga: não se pagam, e os dias ficam no contador de folgas (8 horas = 1 dia, ou o dia do contrato).
CREATE FUNCTION public.rpc_hr_hora_extra_por_folga(p_id uuid, p_organization_id uuid) RETURNS numeric
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE v record; v_tipo uuid; v_dias numeric; v_ano integer;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_anew_permission_in_org(auth.uid(), 'hr.ausencias.ajustar', p_organization_id) THEN
    RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501';
  END IF;
  SELECT h.pessoa_id, h.data, h.minutos INTO v FROM public.pessoas_horas_extra h WHERE h.id = p_id AND h.organization_id = p_organization_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'nao_encontrado' USING ERRCODE = 'HRA31'; END IF;
  SELECT t.id INTO v_tipo FROM public.hr_ausencias_tipos t WHERE t.organization_id = p_organization_id AND t.codigo = 'FOLGA_COMPENSATORIA' AND t.deleted_at IS NULL;
  IF v_tipo IS NULL THEN
    INSERT INTO public.hr_ausencias_tipos (organization_id, codigo, nome, descricao, categoria, remunerada, desconta_saldo)
    VALUES (p_organization_id, 'FOLGA_COMPENSATORIA', 'Folga compensatória', 'Horas extra trocadas por descanso.', 'outro', true, true) RETURNING id INTO v_tipo;
  END IF;
  v_dias := round(v.minutos / (60 * coalesce((SELECT nullif(x.horas_semanais_equivalentes, 0) / 5 FROM public.pessoas_vinculos x
     WHERE x.pessoa_id = v.pessoa_id AND x.organization_id = p_organization_id AND x.deleted_at IS NULL AND x.data_inicio <= v.data ORDER BY x.data_inicio DESC LIMIT 1), 8)), 2);
  IF v_dias <= 0 THEN RAISE EXCEPTION 'pedido_invalido' USING ERRCODE = 'HRA10'; END IF;
  v_ano := extract(year FROM v.data)::int;
  PERFORM public.rpc_hr_hora_extra_decidir(p_id, p_organization_id, 'rejeitar', 'Trocada por folga');
  PERFORM public.rpc_hr_ausencia_ajustar_saldo(p_organization_id, v.pessoa_id, v_tipo, make_date(v_ano, 1, 1), make_date(v_ano, 12, 31), v_dias, 'outro',
    'Horas extra de ' || to_char(v.data, 'DD/MM/YYYY') || ' trocadas por folga', NULL);
  RETURN v_dias;
END $f$;

-- ------------------------------------------------------------------------------------------------- pessoa eliminada sem pedidos vivos
-- Os pedidos de ausência por decidir ficavam na fila sem nome nem ficha: passam a cancelados com a pessoa.
CREATE FUNCTION public.hr_pessoa_eliminada_fechar_pedidos() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE v_antes text := coalesce(current_setting('hr_ausencias.rpc', true), '');
BEGIN
  PERFORM set_config('hr_ausencias.rpc', 'on', true);
  UPDATE public.pessoas_ausencias_pedidos SET estado = 'cancelado', updated_by = NEW.deleted_by
   WHERE pessoa_id = NEW.id AND organization_id = NEW.organization_id AND estado IN ('pendente_chefia', 'pendente_rh');
  PERFORM set_config('hr_ausencias.rpc', v_antes, true);
  RETURN NULL;
END $f$;
CREATE TRIGGER trg_pessoas_eliminada_fechar_pedidos AFTER UPDATE OF deleted_at ON public.pessoas
  FOR EACH ROW WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL) EXECUTE FUNCTION public.hr_pessoa_eliminada_fechar_pedidos();

-- ------------------------------------------------------------------------------------------------- pedidos de ausência: avisar na hora
-- Um pedido novo avisa logo quem decide; a resposta avisa a pessoa. O email segue na volta da manhã. Se o aviso falhar, o pedido grava na mesma.
CREATE FUNCTION public.hr_pedido_ausencia_avisar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $f$
DECLARE v_cfg public.hr_rh_config; v_id uuid; v_o_que text;
BEGIN
  SELECT * INTO v_cfg FROM public.hr_rh_config c WHERE c.organization_id = NEW.organization_id AND c.ativo;
  IF v_cfg.organization_id IS NULL THEN RETURN NULL; END IF;
  IF NEW.estado IN ('pendente_chefia', 'pendente_rh') THEN
    IF 'pedido' = ANY (v_cfg.avisos_desligados) THEN RETURN NULL; END IF;
    INSERT INTO public.hr_avisos AS a (organization_id, pessoa_id, chave, tipo, data_limite, titulo, mensagem, link, prioridade)
    SELECT NEW.organization_id, d.pessoa_id, d.chave, d.tipo, d.data_limite, d.titulo, d.mensagem, d.link, d.prioridade FROM public.hr_pedidos_por_decidir(NEW.organization_id) d WHERE d.pedido_id = NEW.id
    ON CONFLICT (organization_id, chave) DO UPDATE SET mensagem = EXCLUDED.mensagem, estado = 'aberto' RETURNING a.id INTO v_id;
    IF v_id IS NOT NULL THEN PERFORM public.hr_aviso_notificar(v_id); END IF;
    RETURN NULL;
  END IF;
  WITH f AS (UPDATE public.hr_avisos a SET estado = 'resolvido' WHERE a.organization_id = NEW.organization_id AND a.chave = 'pedido:' || NEW.id AND a.estado = 'aberto' RETURNING a.id)
  UPDATE public.notifications n SET is_resolved = true, resolved_at = now(), resolved_reason = 'resolvido' FROM f WHERE n.type = 'hr_aviso' AND n.entity_id = f.id AND n.is_resolved = false;
  IF TG_OP = 'UPDATE' AND OLD.estado IN ('pendente_chefia', 'pendente_rh') AND NEW.estado IN ('aprovado', 'recusado') AND NOT ('decisao' = ANY (v_cfg.avisos_desligados)) THEN
    SELECT CASE WHEN t.codigo = 'FERIAS' THEN 'férias' ELSE 'ausência' END INTO v_o_que FROM public.hr_ausencias_tipos t WHERE t.id = NEW.tipo_id;
    INSERT INTO public.hr_avisos (organization_id, pessoa_id, chave, tipo, titulo, mensagem, link, para_pessoa)
    VALUES (NEW.organization_id, NEW.pessoa_id, 'decisao:' || NEW.id || ':' || NEW.estado, 'decisao', 'O seu pedido de ' || v_o_que || ' foi ' || NEW.estado,
            CASE WHEN NEW.data_fim = NEW.data_inicio THEN 'Dia ' || to_char(NEW.data_inicio, 'DD/MM/YYYY') ELSE 'De ' || to_char(NEW.data_inicio, 'DD/MM/YYYY') || ' a ' || to_char(NEW.data_fim, 'DD/MM/YYYY') END || '.', NULL, true)
    ON CONFLICT DO NOTHING RETURNING id INTO v_id;
    IF v_id IS NOT NULL THEN PERFORM public.hr_aviso_notificar(v_id); END IF;
  END IF;
  RETURN NULL;
EXCEPTION WHEN OTHERS THEN
  PERFORM public.hr_rh_anotar_erro(NEW.organization_id, 'Aviso do pedido', NEW.pessoa_id, SQLSTATE, SQLERRM);
  RETURN NULL;
END $f$;
CREATE TRIGGER trg_pessoas_ausencias_pedidos_avisar AFTER INSERT OR UPDATE OF estado ON public.pessoas_ausencias_pedidos
  FOR EACH ROW EXECUTE FUNCTION public.hr_pedido_ausencia_avisar();

-- ------------------------------------------------------------------------------------------------------------- quem pode o quê
DO $q$
DECLARE f record;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS s, p.proname FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN (
      'hr_processos_permissao', 'hr_processos_ficheiro_permitido', 'hr_tarefas_base', 'hr_processo_criar_tarefas', 'hr_admissao_preparar', 'rpc_hr_admissao_preparar',
      'hr_ferias_automaticas', 'rpc_hr_saida_registar', 'rpc_hr_saida_anular', 'hr_saidas_processar', 'hr_saida_fechar', 'hr_conta_protegida', 'hr_rh_anotar_erro', 'hr_aviso_permissao', 'hr_avisos_destinos', 'hr_avisos_candidatos', 'hr_avisos_atualizar', 'rpc_hr_aviso_tratar',
      'rpc_hr_avisos_atualizar', 'hr_rh_rotina_diaria', 'hr_avisos_email_lote', 'hr_avisos_email_marcar', 'fn_hr_avisos_email_agendado', 'rpc_hr_hora_extra_por_folga', 'hr_pessoa_eliminada_fechar_pedidos',
      'hr_aviso_notificar', 'hr_pedidos_por_decidir', 'hr_pedido_ausencia_avisar')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.s);
    IF f.proname LIKE 'rpc\_%' OR f.proname IN ('hr_processos_permissao', 'hr_processos_ficheiro_permitido', 'hr_tarefas_base', 'hr_aviso_permissao') THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.s); END IF;
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.s);
  END LOOP;
END $q$;

-- ------------------------------------------------------------------------------------------------------------ as 4 empresas
INSERT INTO public.hr_rh_config (organization_id, smtp_organization_id)
SELECT o.id, CASE WHEN o.id <> '00000000-0000-4000-9000-000000000001' THEN '00000000-0000-4000-9000-000000000001'::uuid END
  FROM public.anew_organizations o WHERE o.id IN ('00000000-0000-4000-9000-000000000001', '00000000-0000-4000-9000-000000000002', '00000000-0000-4000-9000-000000000003', '00000000-0000-4000-9000-000000000004')
ON CONFLICT DO NOTHING;

INSERT INTO public.hr_kits_equipamento (organization_id, nome, itens, documentos)
SELECT o.id, k.nome, k.itens::jsonb, k.docs FROM (VALUES
  ('00000000-0000-4000-9000-000000000001', 'Gestores', '[{"tipo":"telemovel","descricao":"Telemóvel com cartão e carregador"},{"tipo":"portatil","descricao":"Computador e carregador"},{"tipo":"outro","descricao":"Fundo de maneio"},{"tipo":"viatura","descricao":"Carro"},{"tipo":"outro","descricao":"Cartão frota"},{"tipo":"outro","descricao":"Via Verde"}]', ARRAY['Declaração de viatura', 'Declaração de entrega de equipamento']),
  ('00000000-0000-4000-9000-000000000001', 'Responsáveis de departamento', '[{"tipo":"portatil","descricao":"Computador e carregador"},{"tipo":"telemovel","descricao":"Telemóvel com cartão e carregador"}]', ARRAY['Declaração de entrega de equipamento']),
  ('00000000-0000-4000-9000-000000000002', 'Técnicas de limpeza e lavadores de vidros', '[{"tipo":"fardamento","descricao":"T-shirt"},{"tipo":"fardamento","descricao":"Casaco polar"},{"tipo":"fardamento","descricao":"Blusa de frio de manga comprida"},{"tipo":"fardamento","descricao":"Túnica e calças (só para quem usa)"}]', ARRAY['Termo de responsabilidade', 'Normas de vestuário', 'Declaração de entrega de farda']),
  ('00000000-0000-4000-9000-000000000002', 'Encarregadas', '[{"tipo":"telemovel","descricao":"Telemóvel com cartão e carregador"},{"tipo":"outro","descricao":"Fundo de maneio"}]', ARRAY['Declaração de entrega de equipamento']),
  ('00000000-0000-4000-9000-000000000003', 'Todas as categorias', '[{"tipo":"fardamento","descricao":"Farda da função"},{"tipo":"outro","descricao":"Cartão refeição"}]', ARRAY['Declaração de entrega de farda']),
  ('00000000-0000-4000-9000-000000000004', 'Gestor de concierge', '[{"tipo":"telemovel","descricao":"Telemóvel com cartão e carregador"},{"tipo":"portatil","descricao":"Computador e carregador"},{"tipo":"outro","descricao":"Fundo de maneio"},{"tipo":"viatura","descricao":"Carro"},{"tipo":"outro","descricao":"Cartão frota"},{"tipo":"outro","descricao":"Via Verde"}]', ARRAY['Declaração de viatura', 'Declaração de entrega de equipamento']),
  ('00000000-0000-4000-9000-000000000004', 'Técnicos de portaria', '[{"tipo":"fardamento","descricao":"Camisa"},{"tipo":"fardamento","descricao":"Calças"},{"tipo":"fardamento","descricao":"Blazer"}]', ARRAY['Declaração de entrega de farda'])
) k(org, nome, itens, docs) JOIN public.anew_organizations o ON o.id = k.org::uuid ON CONFLICT DO NOTHING;

-- ------------------------------------------------------------------------------------------------------------------ relógio
DO $c$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') AND EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
    PERFORM cron.schedule('hr-rh-rotina-diaria', '15 5 * * *', $x$SELECT public.hr_rh_rotina_diaria()$x$);
    PERFORM cron.schedule('hr-avisos-email', '30 7 * * *', $x$SELECT public.fn_hr_avisos_email_agendado()$x$);
  ELSE
    RAISE WARNING 'Sem pg_cron ou pg_net: a rotina e os emails não ficaram agendados.';
  END IF;
END $c$;

DO $v$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['hr_rh_config', 'hr_avisos', 'pessoas_saidas', 'pessoas_saidas_valores', 'pessoas_medicina', 'pessoas_formacoes', 'pessoas_acidentes', 'pessoas_ocorrencias', 'pessoas_beneficios',
                           'pessoas_docs_admissao', 'pessoas_tarefas_rh', 'pessoas_ficheiros_rh', 'hr_tarefas_modelos', 'hr_kits_equipamento'] LOOP
    IF NOT (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = ('public.' || t)::regclass) OR has_table_privilege('anon', 'public.' || t, 'SELECT') THEN
      RAISE EXCEPTION 'V1: a tabela % ficou aberta.', t;
    END IF;
  END LOOP;
  IF has_column_privilege('authenticated', 'public.hr_rh_config', 'smtp_organization_id', 'UPDATE') OR has_column_privilege('authenticated', 'public.hr_rh_config', 'smtp_organization_id', 'INSERT') THEN
    RAISE EXCEPTION 'V3: a caixa de envio ficou à mão de quem configura.';
  END IF;
  IF has_function_privilege('authenticated', 'public.hr_avisos_email_lote()', 'EXECUTE') OR has_function_privilege('authenticated', 'public.hr_rh_rotina_diaria(date)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V2: uma função do servidor ficou aberta.';
  END IF;
END $v$;

NOTIFY pgrst, 'reload schema';
COMMIT;
