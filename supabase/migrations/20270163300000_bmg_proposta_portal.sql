-- ==============================================================================
-- 20270163300000 — BMG-Services, F2d: a proposta guardada, congelada na R2 e publicada no portal do prospect
-- ==============================================================================
-- Desenho: vault/olyvia-edificios/f2d-proposta-portal.md. Decisões do utilizador (16/12/2026):
--  · A proposta é publicada no portal DEPOIS da R2: apresenta-se na R2 (bmg_apresentar_proposta, que já congela o orçamento)
--    e a seguir o comercial publica-a. O contacto da lead ganha um acesso de PROSPECT ao portal e vê a proposta CONGELADA
--    (a versão apresentada na R2), válida 30 dias. O follow-up D+3/D+6/D+9 continua igual.
--  · O cliente escolhe Good/Better/Best e ACEITA com código SMS (como a aprovação de estimativas da F5), ou recusa com motivo
--    opcional. Aceitar marca a lead «aceite pelo cliente» (pacote, data, prova OTP) e regista no histórico; NÃO ganha a lead:
--    o comercial confirma o ganho pelo fecho que já existe (bmg_fechar_lead), que passa a usar o pacote aceite por omissão.
--
-- O que cria:
--  · bmg_op_proposta_textos: os textos que o comercial ajustou nos diapositivos (por lead, chave «sNN.campo»), gravados por
--    RPC (autosave) com bmg.comercial.editar. Até aqui ficavam no localStorage do computador.
--  · bmg_op_proposta_conteudos: o CONTEÚDO DO CLIENTE congelado quando a proposta passa a «apresentada» (gatilho em
--    bmg_op_propostas; bmg_apresentar_proposta não muda). Guarda o que os 13 diapositivos precisam, sem custos nem margens.
--    Imutável. As propostas já apresentadas antes desta migração são congeladas aqui (com o estado de hoje).
--  · bmg_op_publicacoes: a publicação de uma proposta apresentada a um acesso do portal (bmg_portal_utilizadores, o mesmo da
--    F5): publicada → aceite | recusada; revogada pelo comercial ou pela limpeza diária. Expirada / encerrada / substituída
--    são calculadas (validade de 30 dias, lead perdida/reativável/apagada, proposta substituída ao recuar).
--  · O acesso de prospect É um bmg_portal_utilizadores (organização = a BMGest da lead) sem edifícios, ligado à lead pela
--    publicação. Quando a lead é ganha, a gestão passa o MESMO acesso a cliente do edifício (bmg_portal_passar_a_cliente):
--    a mesma conta e a mesma password, sem convite novo.
--  · RPC do comercial, do cliente (portal) e de apoio à Edge Function bmg-portal (ações publicar_proposta,
--    enviar_codigo_proposta e verificar_codigo_proposta).
--  · Tarefa diária bmg-propostas-portal-diaria (02:45): revoga publicações expiradas sem decisão, de leads perdidas/apagadas
--    ou de propostas substituídas, e revoga os acessos de prospect que ficam sem nada (a retenção RGPD da F5 anonimiza-os
--    12 meses depois).
--
-- Funções existentes alteradas (CREATE OR REPLACE a partir de pg_get_functiondef da versão viva de 16/12/2026; cópia exata
-- em supabase/rascunhos/f2d/REVERTER-f2d.sql):
--  · bmg_portal_eu(): junta 'tipo' e 'propostas'; um acesso de prospect sem nenhuma proposta visível devolve
--    {acesso:false, estado:'sem_proposta'}. Para os acessos da F5 (sem publicações) tudo fica igual.
--  · bmg_fechar_lead(…): «ganha» usa o pacote p_dados.pacote, senão o pacote aceite pelo cliente no portal, senão o pacote
--    congelado; um pacote diferente do congelado tem de estar verde no orçamento congelado e os contratos repartem o preço
--    desse pacote (mesma regra de bmg_op_calcular). Perdida e reativável não mudam.
-- Restrições alteradas: bmg_portal_registos.acao ganha 5 valores (proposta_*).
--
-- Nunca guarda custos nem margens no conteúdo do cliente. O cliente não lê nenhuma tabela: tudo pelas RPC bmg_portal_*.
-- Reversão: supabase/rascunhos/f2d/REVERTER-f2d.sql.
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_portal_utilizadores') IS NULL OR to_regclass('public.bmg_op_propostas') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam 20270163010000 / 20270165010000.';
  END IF;
  IF to_regprocedure('public.bmg_avancar_lead(uuid, boolean)') IS NULL THEN RAISE EXCEPTION 'G1: falta 20270163200000 (F2c).'; END IF;
  IF to_regclass('public.bmg_op_proposta_textos') IS NOT NULL OR to_regclass('public.bmg_op_proposta_conteudos') IS NOT NULL
     OR to_regclass('public.bmg_op_publicacoes') IS NOT NULL THEN
    RAISE EXCEPTION 'G2: já existem tabelas desta migração.';
  END IF;
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'bmg-propostas-portal-diaria') THEN
    RAISE EXCEPTION 'G2: a tarefa bmg-propostas-portal-diaria já existe.';
  END IF;
  -- as duas funções que se substituem têm de estar como a 16/12/2026 (senão alguém as mudou: rever antes de aplicar)
  IF (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.bmg_fechar_lead(uuid, text, jsonb)'::regprocedure) <> '0cab8a2a4481d2270886b2119b159e85'
     OR (SELECT md5(prosrc) FROM pg_proc WHERE oid = 'public.bmg_portal_eu()'::regprocedure) <> 'c5677858344a0abe1d798a5b680d3d96' THEN
    RAISE EXCEPTION 'G3: bmg_fechar_lead ou bmg_portal_eu já não são as versões de 16/12/2026.';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. Tabelas
-- ==============================================================================
CREATE TABLE public.bmg_op_proposta_textos (
  oportunidade_id     uuid PRIMARY KEY,
  organization_id     uuid NOT NULL,
  textos              jsonb NOT NULL DEFAULT '{}'::jsonb
                        CHECK (jsonb_typeof(textos) = 'object' AND pg_column_size(textos) <= 262144),
  gerados             jsonb NULL
                        CHECK (gerados IS NULL OR (jsonb_typeof(gerados) = 'object' AND pg_column_size(gerados) <= 262144)),
  revisao             integer NOT NULL DEFAULT 0 CHECK (revisao >= 0),
  atualizado_em       timestamptz NOT NULL DEFAULT now(),
  atualizado_por      uuid NULL,
  atualizado_por_nome text NULL,
  demo                boolean NOT NULL DEFAULT false,
  CONSTRAINT bmg_op_proposta_textos_op_fkey FOREIGN KEY (oportunidade_id, organization_id)
    REFERENCES public.bmg_oportunidades(id, organization_id) ON DELETE CASCADE
);
CREATE INDEX bmg_op_proposta_textos_fk_idx ON public.bmg_op_proposta_textos (oportunidade_id, organization_id);
CREATE INDEX bmg_op_proposta_textos_org_idx ON public.bmg_op_proposta_textos (organization_id);
COMMENT ON TABLE public.bmg_op_proposta_textos IS
  'BMG F2d: textos dos 13 diapositivos ajustados pelo comercial (chave sNN.campo → texto), por lead. gerados = os textos gerados pelo ecrã na última gravação. Escrita só por RPC.';

CREATE TABLE public.bmg_op_proposta_conteudos (
  proposta_id      uuid PRIMARY KEY,
  organization_id  uuid NOT NULL,
  oportunidade_id  uuid NOT NULL,
  conteudo         jsonb NOT NULL CHECK (jsonb_typeof(conteudo) = 'object'),
  reconstruido     boolean NOT NULL DEFAULT false,      -- congelado depois da apresentação (propostas anteriores à F2d)
  criado_em        timestamptz NOT NULL DEFAULT now(),
  por              uuid NULL,
  demo             boolean NOT NULL DEFAULT false,
  CONSTRAINT bmg_op_proposta_conteudos_proposta_fkey FOREIGN KEY (proposta_id, organization_id)
    REFERENCES public.bmg_op_propostas(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT bmg_op_proposta_conteudos_op_fkey FOREIGN KEY (oportunidade_id, organization_id)
    REFERENCES public.bmg_oportunidades(id, organization_id) ON DELETE CASCADE
);
CREATE INDEX bmg_op_proposta_conteudos_prop_idx ON public.bmg_op_proposta_conteudos (proposta_id, organization_id);
CREATE INDEX bmg_op_proposta_conteudos_op_idx ON public.bmg_op_proposta_conteudos (oportunidade_id, organization_id);
CREATE INDEX bmg_op_proposta_conteudos_org_idx ON public.bmg_op_proposta_conteudos (organization_id);
COMMENT ON TABLE public.bmg_op_proposta_conteudos IS
  'BMG F2d: o conteúdo da proposta como o cliente o vê, congelado quando é apresentada na R2 (sem custos nem margens). Imutável.';

CREATE TABLE public.bmg_op_publicacoes (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id     uuid NOT NULL,
  oportunidade_id     uuid NOT NULL,
  proposta_id         uuid NOT NULL,
  utilizador_id       uuid NOT NULL,                     -- o acesso do portal (bmg_portal_utilizadores)
  estado              text NOT NULL DEFAULT 'publicada' CHECK (estado IN ('publicada', 'aceite', 'recusada', 'revogada')),
  publicada_em        timestamptz NOT NULL DEFAULT now(),
  publicada_por       uuid NULL,
  publicada_por_nome  text NULL,
  vista_em            timestamptz NULL,
  ultima_vista_em     timestamptz NULL,
  vistas              integer NOT NULL DEFAULT 0 CHECK (vistas >= 0),
  decidida_em         timestamptz NULL,
  decidida_por_nome   text NULL CHECK (decidida_por_nome IS NULL OR length(decidida_por_nome) <= 300),
  pacote_aceite       text NULL CHECK (pacote_aceite IS NULL OR pacote_aceite IN ('Good', 'Better', 'Best')),
  preco_aceite        numeric(12,2) NULL,
  motivo_recusa       text NULL CHECK (motivo_recusa IS NULL OR length(motivo_recusa) <= 2000),
  otp_id              uuid NULL,
  prova               text NULL CHECK (prova IS NULL OR prova = 'OTP_SMS_VERIFIED'),
  revogada_em         timestamptz NULL,
  revogada_por        uuid NULL,
  revogada_motivo     text NULL CHECK (revogada_motivo IS NULL OR length(revogada_motivo) <= 1000),
  demo                boolean NOT NULL DEFAULT false,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bmg_op_publicacoes_op_fkey FOREIGN KEY (oportunidade_id, organization_id)
    REFERENCES public.bmg_oportunidades(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT bmg_op_publicacoes_proposta_fkey FOREIGN KEY (proposta_id, organization_id)
    REFERENCES public.bmg_op_propostas(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT bmg_op_publicacoes_utilizador_fkey FOREIGN KEY (utilizador_id, organization_id)
    REFERENCES public.bmg_portal_utilizadores(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT bmg_op_publicacoes_aceite CHECK (estado <> 'aceite'
    OR (pacote_aceite IS NOT NULL AND otp_id IS NOT NULL AND prova IS NOT NULL AND decidida_em IS NOT NULL)),
  CONSTRAINT bmg_op_publicacoes_recusada CHECK (estado <> 'recusada' OR decidida_em IS NOT NULL),
  CONSTRAINT bmg_op_publicacoes_revogada CHECK ((estado = 'revogada') = (revogada_em IS NOT NULL))
);
CREATE UNIQUE INDEX bmg_op_publicacoes_uma_ativa_uq ON public.bmg_op_publicacoes (proposta_id) WHERE estado <> 'revogada';
CREATE INDEX bmg_op_publicacoes_op_idx ON public.bmg_op_publicacoes (oportunidade_id, organization_id);
CREATE INDEX bmg_op_publicacoes_prop_idx ON public.bmg_op_publicacoes (proposta_id, organization_id);
CREATE INDEX bmg_op_publicacoes_utilizador_idx ON public.bmg_op_publicacoes (utilizador_id, organization_id);
CREATE INDEX bmg_op_publicacoes_org_idx ON public.bmg_op_publicacoes (organization_id);
CREATE INDEX bmg_op_publicacoes_ativas_idx ON public.bmg_op_publicacoes (estado) WHERE estado <> 'revogada';
COMMENT ON TABLE public.bmg_op_publicacoes IS
  'BMG F2d: proposta apresentada publicada no portal para um acesso (prospect). Aceite = pacote + código SMS (prova OTP_SMS_VERIFIED); não ganha a lead.';

CREATE TRIGGER trg_bmg_op_publicacoes_updated_at BEFORE UPDATE ON public.bmg_op_publicacoes
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_bmg_op_proposta_textos_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_op_proposta_textos
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();
CREATE TRIGGER trg_bmg_op_proposta_conteudos_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_op_proposta_conteudos
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();
CREATE TRIGGER trg_bmg_op_publicacoes_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_op_publicacoes
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();

-- o conteúdo congelado não se altera (nem pelo dono da base)
CREATE FUNCTION public.bmg_trg_proposta_conteudo_imutavel()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  RAISE EXCEPTION 'BMG055: O conteúdo da proposta apresentada está congelado e não se altera.' USING ERRCODE = '23514';
END;
$function$;
CREATE TRIGGER trg_bmg_op_proposta_conteudos_imutavel BEFORE UPDATE ON public.bmg_op_proposta_conteudos
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_proposta_conteudo_imutavel();

REVOKE ALL ON public.bmg_op_proposta_textos, public.bmg_op_proposta_conteudos, public.bmg_op_publicacoes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.bmg_op_proposta_textos, public.bmg_op_proposta_conteudos, public.bmg_op_publicacoes TO authenticated;
GRANT ALL ON public.bmg_op_proposta_textos, public.bmg_op_proposta_conteudos, public.bmg_op_publicacoes TO service_role;
ALTER TABLE public.bmg_op_proposta_textos    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_op_proposta_conteudos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_op_publicacoes        ENABLE ROW LEVEL SECURITY;
-- leitura direta só para quem vê as leads (bmg.comercial.ver na BMGest). O cliente do portal lê só pelas RPC bmg_portal_*.
CREATE POLICY bmg_op_proposta_textos_ler ON public.bmg_op_proposta_textos AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.comercial.ver')));
CREATE POLICY bmg_op_proposta_conteudos_ler ON public.bmg_op_proposta_conteudos AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.comercial.ver')));
CREATE POLICY bmg_op_publicacoes_ler ON public.bmg_op_publicacoes AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.comercial.ver')));

-- registos do portal (RGPD): os atos da proposta
ALTER TABLE public.bmg_portal_registos DROP CONSTRAINT bmg_portal_registos_acao_check;
ALTER TABLE public.bmg_portal_registos ADD CONSTRAINT bmg_portal_registos_acao_check CHECK (acao IN ('convite', 'conta_ligada', 'acesso',
  'privacidade', 'pedido', 'estimativa_aprovada', 'estimativa_recusada', 'suspenso', 'reativado', 'revogado', 'dados_alterados',
  'proposta_publicada', 'proposta_vista', 'proposta_aceite', 'proposta_recusada', 'proposta_revogada'));

-- ==============================================================================
-- 2. Auxiliares internas (sem EXECUTE para authenticated)
-- ==============================================================================
-- Telefone no formato aceite por bmg_portal_utilizadores ('^\+?[0-9 ]{9,20}$'); NULL se não der.
CREATE FUNCTION public.bmg_op_tel_portal(p_tel text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  SELECT CASE WHEN x ~ '^\+?[0-9]{9,20}$' THEN x END
    FROM (SELECT CASE WHEN btrim(coalesce(p_tel, '')) LIKE '+%' THEN '+' ELSE '' END
                 || regexp_replace(coalesce(p_tel, ''), '[^0-9]', '', 'g') AS x) t
$function$;

-- O conteúdo do cliente de uma proposta apresentada (o que os 13 diapositivos precisam). NUNCA custos, margens, semáforo,
-- autorizações, parâmetros do Método, €/visita dos subcontratos nem as perguntas internas. `detalhe` tem a forma de
-- bmg_ler_lead (só os campos que o gerador da proposta usa), para o portal gerar exatamente os mesmos diapositivos.
CREATE FUNCTION public.bmg_op_proposta_conteudo(p_proposta uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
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
      'diagnostico', jsonb_build_object('problemas', public.bmg_quest_var(o.id, 'diag.problemas') #>> '{}',
        'solucao', public.bmg_quest_var(o.id, 'diag.solucao') #>> '{}', 'resultado', public.bmg_quest_var(o.id, 'diag.resultado') #>> '{}'),
      'orcamento', jsonb_build_object('pacote_escolhido', orc.pacote_escolhido, 'congelado', true,
        'calculo', jsonb_build_object('disponivel', true, 'aviso_valores_exemplo', false, 'escolhido', orc.pacote_escolhido,
                                      'preco_escolhido', orc.preco_mensal, 'pacotes', v_pacotes, 'contratos_previstos', v_prev)),
      'proposta', jsonb_build_object('id', pr.id, 'versao', pr.versao, 'estado', 'apresentada', 'r2_em', pr.r2_em,
                                     'apresentada_em', pr.apresentada_em, 'valida_ate', pr.valida_ate)));
END;
$function$;

-- Gatilho: quando a proposta passa a «apresentada» (bmg_apresentar_proposta, na R2), congela o conteúdo do cliente.
CREATE FUNCTION public.bmg_trg_proposta_congelar_conteudo()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  INSERT INTO public.bmg_op_proposta_conteudos (proposta_id, organization_id, oportunidade_id, conteudo, por, demo)
  VALUES (NEW.id, NEW.organization_id, NEW.oportunidade_id, public.bmg_op_proposta_conteudo(NEW.id), auth.uid(), NEW.demo)
  ON CONFLICT (proposta_id) DO NOTHING;
  RETURN NULL;
END;
$function$;
CREATE TRIGGER trg_bmg_op_propostas_congelar_conteudo AFTER UPDATE OF estado ON public.bmg_op_propostas
  FOR EACH ROW WHEN (NEW.estado = 'apresentada' AND OLD.estado IS DISTINCT FROM 'apresentada' AND NEW.orcamento_id IS NOT NULL)
  EXECUTE FUNCTION public.bmg_trg_proposta_congelar_conteudo();

-- O estado efetivo de uma publicação: revogada | encerrada (lead perdida/reativável/apagada, ou ganha sem aceitação no portal)
-- | substituida (a proposta foi substituída ao recuar) | aceite | expirada (passou a validade sem decisão) | publicada | recusada.
CREATE FUNCTION public.bmg_op_pub_estado(p_pub uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT CASE
    WHEN pb.estado = 'revogada' THEN 'revogada'
    WHEN o.deleted_at IS NOT NULL OR o.resultado IN ('perdida', 'reativavel') THEN 'encerrada'
    WHEN pr.estado <> 'apresentada' THEN 'substituida'
    WHEN pb.estado = 'aceite' THEN 'aceite'
    WHEN o.resultado = 'ganha' THEN 'encerrada'
    WHEN pr.valida_ate < public.bmg_hoje() THEN 'expirada'
    ELSE pb.estado END
    FROM public.bmg_op_publicacoes pb
    JOIN public.bmg_oportunidades o ON o.id = pb.oportunidade_id
    JOIN public.bmg_op_propostas pr ON pr.id = pb.proposta_id
   WHERE pb.id = p_pub
$function$;

-- Acesso que só existe como prospect: tem publicações e nunca teve edifícios.
CREATE FUNCTION public.bmg_portal_so_prospect(p_utilizador uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.bmg_op_publicacoes pb WHERE pb.utilizador_id = p_utilizador)
     AND NOT EXISTS (SELECT 1 FROM public.bmg_portal_edificios pe WHERE pe.utilizador_id = p_utilizador)
$function$;

-- As propostas que o acesso vê no portal (publicada, recusada ou aceite).
CREATE FUNCTION public.bmg_portal_propostas_json(p_utilizador uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT coalesce(jsonb_agg(x.j ORDER BY x.em DESC), '[]'::jsonb) FROM (
    SELECT pb.publicada_em AS em, jsonb_build_object(
        'publicacao_id', pb.id, 'nome', o.nome,
        'morada', nullif(concat_ws(' · ', nullif(btrim(o.localizacao), ''), nullif(btrim(o.zona), '')), ''),
        'estado', public.bmg_op_pub_estado(pb.id), 'publicada_em', pb.publicada_em, 'valida_ate', pr.valida_ate,
        'pacote_aceite', pb.pacote_aceite, 'decidida_em', pb.decidida_em) AS j
      FROM public.bmg_op_publicacoes pb
      JOIN public.bmg_oportunidades o ON o.id = pb.oportunidade_id
      JOIN public.bmg_op_propostas pr ON pr.id = pb.proposta_id
     WHERE pb.utilizador_id = p_utilizador AND pb.estado <> 'revogada'
       AND public.bmg_op_pub_estado(pb.id) IN ('publicada', 'recusada', 'aceite')) x
$function$;

-- Contratos previstos de OUTRO pacote do orçamento congelado (mesma regra de bmg_op_calcular: o preço do pacote repartido pelo
-- peso do custo de cada serviço; os cêntimos que sobram vão para o S1). Os pesos vêm do cálculo congelado (arredondados ao cêntimo).
CREATE FUNCTION public.bmg_op_contratos_pacote(p_calc jsonb, p_nivel text, p_org uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  k_sla constant jsonb := '{"S1": [8, 48], "S2": [4, 48], "S3": [24, 72], "S4": [2, 24]}'::jsonb;
  k_nome constant jsonb := '{"S1": "Facility Management", "S2": "Manutenção", "S3": "Limpeza", "S4": "Concierge"}'::jsonb;
  v_esc jsonb; v_peso jsonb := '{}'::jsonb; v_tot numeric := 0; v_soma numeric := 0; v_val numeric; v_preco numeric;
  e text; v_org_s uuid; previstos jsonb := '[]'::jsonb;
BEGIN
  SELECT x INTO v_esc FROM jsonb_array_elements(p_calc -> 'pacotes') x WHERE x ->> 'nivel' = p_nivel;
  v_preco := (v_esc ->> 'preco_mensal')::numeric;
  SELECT coalesce(jsonb_object_agg(s ->> 'codigo', coalesce((s ->> 'custo_proprio')::numeric, 0) + coalesce((s ->> 'subcontratos')::numeric, 0)), '{}'::jsonb)
    INTO v_peso FROM jsonb_array_elements(p_calc -> 'servicos') s;
  SELECT coalesce(sum(coalesce((v_peso ->> s)::numeric, 0)), 0) INTO v_tot FROM jsonb_array_elements_text(v_esc -> 'servicos') s;
  IF v_esc IS NULL OR v_tot <= 0 OR coalesce(v_preco, 0) <= 0 THEN RETURN '[]'::jsonb; END IF;
  FOR e IN SELECT s FROM jsonb_array_elements_text(v_esc -> 'servicos') s LOOP
    v_val := round(v_preco * coalesce((v_peso ->> e)::numeric, 0) / v_tot, 2);
    v_soma := v_soma + v_val;
    v_org_s := public.bmg_op_org_servico(p_org, e);
    previstos := previstos || jsonb_build_object(
      'servico_codigo', e, 'servico_nome', k_nome ->> e, 'organization_id', v_org_s, 'empresa', public.bmg_nome_curto(v_org_s),
      'valor_mensal', v_val, 'sla_urgente_h', (k_sla -> e ->> 0)::integer, 'sla_normal_h', (k_sla -> e ->> 1)::integer);
  END LOOP;
  RETURN (SELECT jsonb_agg(CASE WHEN x ->> 'servico_codigo' = 'S1'
                                THEN jsonb_set(x, '{valor_mensal}', to_jsonb((x ->> 'valor_mensal')::numeric + v_preco - v_soma))
                                ELSE x END ORDER BY ord)
            FROM jsonb_array_elements(previstos) WITH ORDINALITY AS t(x, ord));
END;
$function$;

-- Histórico da lead com o autor dado (atos do cliente no portal: não é utilizador do CRM).
CREATE FUNCTION public.bmg_op_hist_por(p_op uuid, p_tipo text, p_texto text, p_por_nome text)
RETURNS void LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
  INSERT INTO public.bmg_op_historico (oportunidade_id, organization_id, tipo, texto, por, por_nome, demo)
  SELECT o.id, o.organization_id, p_tipo, left(p_texto, 4000), auth.uid(), left(p_por_nome, 300), o.demo
    FROM public.bmg_oportunidades o WHERE o.id = p_op
$function$;

-- Validação de um mapa de textos {chave sNN.campo: texto}. p_nulos = aceita null (apagar a chave).
CREATE FUNCTION public.bmg_op_validar_textos(p_textos jsonb, p_nulos boolean)
RETURNS void LANGUAGE plpgsql IMMUTABLE SET search_path = ''
AS $function$
DECLARE
  r record;
BEGIN
  IF p_textos IS NULL THEN RETURN; END IF;
  IF jsonb_typeof(p_textos) <> 'object' THEN RAISE EXCEPTION 'BMG005: textos: objeto {chave: texto}.' USING ERRCODE = '22023'; END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(p_textos)) > 400 THEN RAISE EXCEPTION 'BMG005: textos: no máximo 400 chaves.' USING ERRCODE = '22023'; END IF;
  FOR r IN SELECT key, value FROM jsonb_each(p_textos) LOOP
    IF r.key !~ '^s(0[1-9]|1[0-3])\.[A-Za-z0-9_]{1,40}$' THEN
      RAISE EXCEPTION 'BMG005: chave de texto inválida (%): use sNN.campo, de s01 a s13.', left(r.key, 60) USING ERRCODE = '22023';
    END IF;
    IF jsonb_typeof(r.value) = 'null' THEN
      IF NOT p_nulos THEN RAISE EXCEPTION 'BMG005: o texto de % não pode ser nulo.', r.key USING ERRCODE = '22023'; END IF;
    ELSIF jsonb_typeof(r.value) <> 'string' OR length(r.value #>> '{}') > 4000 THEN
      RAISE EXCEPTION 'BMG005: o texto de % tem de ser texto (até 4000 caracteres).', r.key USING ERRCODE = '22023';
    END IF;
  END LOOP;
END;
$function$;

-- A publicação do cliente da sessão (bloqueada se p_bloquear). Sem acesso, ou de outro acesso → BMG004 (não revela que existe).
CREATE FUNCTION public.bmg_portal_pub_do_cliente(p_pub uuid, p_bloquear boolean)
RETURNS public.bmg_op_publicacoes LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_u uuid := public.bmg_portal_sessao();
  pb public.bmg_op_publicacoes%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  IF v_u IS NULL THEN RAISE EXCEPTION 'BMG075: Sem acesso ao portal do cliente.' USING ERRCODE = '42501'; END IF;
  IF p_bloquear THEN
    SELECT * INTO pb FROM public.bmg_op_publicacoes WHERE id = p_pub AND utilizador_id = v_u FOR UPDATE;
  ELSE
    SELECT * INTO pb FROM public.bmg_op_publicacoes WHERE id = p_pub AND utilizador_id = v_u;
  END IF;
  IF NOT FOUND OR public.bmg_op_pub_estado(pb.id) NOT IN ('publicada', 'recusada', 'aceite') THEN
    RAISE EXCEPTION 'BMG004: Proposta não encontrada ou já não disponível.' USING ERRCODE = 'P0002';
  END IF;
  RETURN pb;
END;
$function$;

-- Revoga uma publicação e, se o acesso só existir como prospect e ficar sem publicações ativas, revoga também o acesso
-- (deixa de entrar logo; a retenção RGPD da F5 anonimiza-o 12 meses depois). Devolve true se revogou o acesso.
CREATE FUNCTION public.bmg_op_pub_revogar(p_pub uuid, p_motivo text, p_por uuid)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  pb public.bmg_op_publicacoes%ROWTYPE;
  v_rev boolean := false;
BEGIN
  UPDATE public.bmg_op_publicacoes SET estado = 'revogada', revogada_em = now(), revogada_por = p_por,
         revogada_motivo = nullif(left(btrim(coalesce(p_motivo, '')), 1000), '')
   WHERE id = p_pub AND estado <> 'revogada' RETURNING * INTO pb;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM public.bmg_portal_registar(pb.utilizador_id, 'proposta_revogada', NULL, pb.id, jsonb_build_object('motivo', left(p_motivo, 300)));
  IF public.bmg_portal_so_prospect(pb.utilizador_id)
     AND NOT EXISTS (SELECT 1 FROM public.bmg_op_publicacoes x WHERE x.utilizador_id = pb.utilizador_id AND x.estado <> 'revogada') THEN
    UPDATE public.bmg_portal_utilizadores SET estado = 'revogado', revogado_em = now(), revogado_por = p_por,
           revogado_motivo = left('Acesso de prospect: ' || coalesce(nullif(btrim(p_motivo), ''), 'proposta retirada do portal'), 1000),
           updated_by = p_por
     WHERE id = pb.utilizador_id AND estado <> 'revogado';
    IF FOUND THEN
      v_rev := true;
      PERFORM public.bmg_portal_registar(pb.utilizador_id, 'revogado', NULL, pb.id, jsonb_build_object('motivo', 'prospect sem propostas'));
    END IF;
  END IF;
  RETURN v_rev;
END;
$function$;

-- ==============================================================================
-- 3. RPC do comercial (bmg.comercial.ver / bmg.comercial.editar na BMGest da lead)
-- ==============================================================================
-- Os textos ajustados da proposta da lead.
CREATE FUNCTION public.bmg_ler_proposta_textos(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  tx public.bmg_op_proposta_textos%ROWTYPE;
  v_pr public.bmg_op_propostas%ROWTYPE;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.ver', 'ver leads', false);
  SELECT * INTO tx FROM public.bmg_op_proposta_textos WHERE oportunidade_id = o.id;
  v_pr := public.bmg_op_proposta_atual(o.id);
  RETURN jsonb_build_object('textos', coalesce(tx.textos, '{}'::jsonb), 'revisao', coalesce(tx.revisao, 0),
    'guardado_em', tx.atualizado_em, 'guardado_por_nome', tx.atualizado_por_nome,
    'bloqueado', o.resultado IS NOT NULL OR coalesce(v_pr.estado = 'apresentada', false),
    'pode_editar', public.bmg_pode('bmg.comercial.editar', o.organization_id)
                   AND o.resultado IS NULL AND NOT coalesce(v_pr.estado = 'apresentada', false));
END;
$function$;

-- Autosave dos textos ajustados. p_textos {chave: texto | null}: por omissão junta (null apaga a chave); p_substituir = true
-- troca o mapa todo. p_gerados (opcional): os textos gerados pelo ecrã nesse momento (ficam no conteúdo congelado na R2).
-- Com a proposta apresentada fica bloqueado (BMG055): os textos congelam com ela.
CREATE FUNCTION public.bmg_guardar_proposta_textos(p_id uuid, p_textos jsonb, p_substituir boolean DEFAULT false, p_gerados jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  tx public.bmg_op_proposta_textos%ROWTYPE;
  v_novo jsonb;
  v_c text;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.editar', 'ajustar os textos da proposta');
  PERFORM public.bmg_op_exigir_aberta(o, true);
  PERFORM public.bmg_op_validar_textos(coalesce(p_textos, '{}'::jsonb), NOT coalesce(p_substituir, false));
  PERFORM public.bmg_op_validar_textos(p_gerados, true);
  SELECT * INTO tx FROM public.bmg_op_proposta_textos WHERE oportunidade_id = o.id FOR UPDATE;
  IF coalesce(p_substituir, false) THEN
    v_novo := coalesce(p_textos, '{}'::jsonb);
  ELSE
    v_novo := coalesce(tx.textos, '{}'::jsonb) || coalesce(p_textos, '{}'::jsonb);
    v_novo := (SELECT coalesce(jsonb_object_agg(key, value), '{}'::jsonb) FROM jsonb_each(v_novo) WHERE jsonb_typeof(value) <> 'null');
  END IF;
  IF (SELECT count(*) FROM jsonb_object_keys(v_novo)) > 400 THEN RAISE EXCEPTION 'BMG005: textos: no máximo 400 chaves.' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.bmg_op_proposta_textos AS t (oportunidade_id, organization_id, textos, gerados, revisao, atualizado_em,
                                                  atualizado_por, atualizado_por_nome, demo)
  VALUES (o.id, o.organization_id, v_novo,
          CASE WHEN p_gerados IS NULL THEN NULL
               ELSE (SELECT coalesce(jsonb_object_agg(key, value), '{}'::jsonb) FROM jsonb_each(p_gerados) WHERE jsonb_typeof(value) <> 'null') END,
          1, now(), auth.uid(), public.bmg_nome_utilizador(), o.demo)
  ON CONFLICT (oportunidade_id) DO UPDATE SET
    textos = EXCLUDED.textos, gerados = coalesce(EXCLUDED.gerados, t.gerados), revisao = t.revisao + 1,
    atualizado_em = now(), atualizado_por = auth.uid(), atualizado_por_nome = EXCLUDED.atualizado_por_nome
  RETURNING * INTO tx;
  RETURN jsonb_build_object('revisao', tx.revisao, 'guardado_em', tx.atualizado_em, 'n', (SELECT count(*) FROM jsonb_object_keys(tx.textos)));
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22007', '22008', '22001', '23503', '23505', '54000') THEN
    RAISE;
  END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
  RETURN NULL;
END;
$function$;

-- Publica no portal a proposta apresentada na R2. Cria (ou reutiliza, pelo email) o acesso do contacto da lead como prospect e
-- a publicação. Idempotente: se a proposta atual já está publicada, devolve essa publicação (ja_publicada = true) — é o que a
-- Edge Function usa para reenviar o convite. A conta do Supabase Auth e o email são da Edge Function bmg-portal
-- (ação publicar_proposta).
CREATE FUNCTION public.bmg_publicar_proposta_portal(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  v_pr public.bmg_op_propostas%ROWTYPE;
  u public.bmg_portal_utilizadores%ROWTYPE;
  pb public.bmg_op_publicacoes%ROWTYPE;
  v_email text;
  v_tel text;
  v_nome text := coalesce(public.bmg_nome_utilizador(), 'Comercial');
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.editar', 'publicar a proposta no portal');
  PERFORM public.bmg_op_exigir_aberta(o, false);
  v_pr := public.bmg_op_proposta_atual(o.id);
  IF v_pr.id IS NULL OR v_pr.estado IS DISTINCT FROM 'apresentada' THEN
    RAISE EXCEPTION 'BMG080: A proposta só vai para o portal depois de apresentada na R2.' USING ERRCODE = '23514';
  END IF;
  IF v_pr.valida_ate < public.bmg_hoje() THEN
    RAISE EXCEPTION 'BMG081: A proposta expirou a %: recue a lead e apresente uma nova versão.', to_char(v_pr.valida_ate, 'DD/MM/YYYY')
      USING ERRCODE = '23514';
  END IF;
  -- conteúdo congelado (as propostas apresentadas antes da F2d foram congeladas na migração; isto é só uma rede)
  IF NOT EXISTS (SELECT 1 FROM public.bmg_op_proposta_conteudos WHERE proposta_id = v_pr.id) THEN
    INSERT INTO public.bmg_op_proposta_conteudos (proposta_id, organization_id, oportunidade_id, conteudo, reconstruido, por, demo)
    VALUES (v_pr.id, o.organization_id, o.id, public.bmg_op_proposta_conteudo(v_pr.id), true, auth.uid(), o.demo);
  END IF;

  SELECT * INTO pb FROM public.bmg_op_publicacoes WHERE proposta_id = v_pr.id AND estado <> 'revogada' FOR UPDATE;
  IF FOUND THEN
    SELECT * INTO u FROM public.bmg_portal_utilizadores WHERE id = pb.utilizador_id;
    IF u.estado IN ('suspenso', 'revogado') THEN
      RAISE EXCEPTION 'BMG072: O acesso de % está % : retire a publicação e publique de novo.', u.email, u.estado USING ERRCODE = '23514';
    END IF;
    RETURN jsonb_build_object('publicacao_id', pb.id, 'utilizador_id', u.id, 'email', u.email, 'conta_existe', u.auth_user_id IS NOT NULL,
      'estado_acesso', u.estado, 'ja_publicada', true, 'estado', public.bmg_op_pub_estado(pb.id), 'valida_ate', v_pr.valida_ate);
  END IF;

  v_email := lower(btrim(coalesce(o.email, '')));
  IF v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' OR length(v_email) > 254 THEN
    RAISE EXCEPTION 'BMG072: A lead não tem um email válido do contacto: preencha-o na ficha antes de publicar.' USING ERRCODE = '22023';
  END IF;
  v_tel := public.bmg_op_tel_portal(o.telefone);
  IF v_tel IS NULL THEN
    RAISE EXCEPTION 'BMG073: A lead não tem um telemóvel válido do contacto: o cliente aceita a proposta com um código SMS.' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM auth.users a JOIN public.anew_users au ON au.auth_user_id = a.id
               JOIN public.anew_memberships m ON m.user_id = au.id
              WHERE lower(a.email) = v_email AND m.status = 'active' AND m.role_is_client IS NOT TRUE) THEN
    RAISE EXCEPTION 'BMG072: Este email é de um colaborador: o portal do cliente usa contas próprias.' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO u FROM public.bmg_portal_utilizadores
   WHERE organization_id = o.organization_id AND email = v_email AND estado <> 'revogado' FOR UPDATE;
  IF FOUND THEN
    IF u.estado = 'suspenso' THEN
      RAISE EXCEPTION 'BMG072: O acesso ao portal deste email está suspenso: peça à gestão do portal para o reativar.' USING ERRCODE = '23514';
    END IF;
    -- prospect: os dados mais recentes vêm da lead; cliente de edifícios: os dados dele não mudam aqui
    IF NOT EXISTS (SELECT 1 FROM public.bmg_portal_edificios pe WHERE pe.utilizador_id = u.id) THEN
      UPDATE public.bmg_portal_utilizadores SET nome = left(btrim(o.contacto_nome), 200), telefone = v_tel,
             cargo = nullif(left(btrim(coalesce(o.contacto_funcao, '')), 120), ''), updated_by = auth.uid()
       WHERE id = u.id RETURNING * INTO u;
    END IF;
  ELSE
    INSERT INTO public.bmg_portal_utilizadores (organization_id, nome, email, telefone, entidade, cargo, pode_aprovar, demo, created_by, updated_by)
    VALUES (o.organization_id, left(btrim(o.contacto_nome), 200), v_email, v_tel, left(btrim(o.nome), 200),
            nullif(left(btrim(coalesce(o.contacto_funcao, '')), 120), ''), false, o.demo, auth.uid(), auth.uid())
    RETURNING * INTO u;
  END IF;

  INSERT INTO public.bmg_op_publicacoes (organization_id, oportunidade_id, proposta_id, utilizador_id, publicada_por, publicada_por_nome, demo)
  VALUES (o.organization_id, o.id, v_pr.id, u.id, auth.uid(), v_nome, o.demo)
  RETURNING * INTO pb;
  PERFORM public.bmg_portal_registar(u.id, 'proposta_publicada', NULL, pb.id, jsonb_build_object('lead', o.numero, 'versao', v_pr.versao));
  PERFORM public.bmg_op_hist(o.id, 'proposta', 'Proposta v' || v_pr.versao || ' publicada no portal do cliente para ' || u.email
    || ' (válida até ' || to_char(v_pr.valida_ate, 'DD/MM/YYYY') || ')');
  RETURN jsonb_build_object('publicacao_id', pb.id, 'utilizador_id', u.id, 'email', u.email, 'conta_existe', u.auth_user_id IS NOT NULL,
    'estado_acesso', u.estado, 'ja_publicada', false, 'estado', 'publicada', 'valida_ate', v_pr.valida_ate);
END;
$function$;

-- Retira a proposta do portal (a publicação ativa da lead). Se o acesso só existir como prospect e ficar sem nada, é revogado.
CREATE FUNCTION public.bmg_despublicar_proposta_portal(p_id uuid, p_motivo text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  pb public.bmg_op_publicacoes%ROWTYPE;
  v_rev boolean;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.editar', 'retirar a proposta do portal');
  SELECT * INTO pb FROM public.bmg_op_publicacoes WHERE oportunidade_id = o.id AND estado <> 'revogada'
   ORDER BY publicada_em DESC LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: A proposta desta lead não está publicada no portal.' USING ERRCODE = 'P0002'; END IF;
  v_rev := public.bmg_op_pub_revogar(pb.id, coalesce(nullif(btrim(p_motivo), ''), 'retirada pelo comercial'), auth.uid());
  PERFORM public.bmg_op_hist(o.id, 'proposta', 'Proposta retirada do portal do cliente'
    || coalesce(': ' || nullif(btrim(p_motivo), ''), '') || CASE WHEN v_rev THEN ' (acesso de prospect revogado)' ELSE '' END);
  RETURN jsonb_build_object('publicacao_id', pb.id, 'estado', 'revogada', 'acesso_revogado', v_rev);
END;
$function$;

-- O estado da proposta no portal, para a ficha da lead.
CREATE FUNCTION public.bmg_ler_proposta_portal(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  v_pr public.bmg_op_propostas%ROWTYPE;
  orc public.bmg_op_orcamentos%ROWTYPE;
  pb public.bmg_op_publicacoes%ROWTYPE;
  u public.bmg_portal_utilizadores%ROWTYPE;
  v_est text;
  v_motivo text;
BEGIN
  o := public.bmg_op_obter(p_id, 'bmg.comercial.ver', 'ver leads', false);
  v_pr := public.bmg_op_proposta_atual(o.id);
  IF v_pr.orcamento_id IS NOT NULL THEN SELECT * INTO orc FROM public.bmg_op_orcamentos WHERE id = v_pr.orcamento_id; END IF;
  SELECT * INTO pb FROM public.bmg_op_publicacoes WHERE oportunidade_id = o.id ORDER BY (estado = 'revogada'), publicada_em DESC LIMIT 1;
  IF pb.id IS NOT NULL THEN
    v_est := public.bmg_op_pub_estado(pb.id);
    SELECT * INTO u FROM public.bmg_portal_utilizadores WHERE id = pb.utilizador_id;
  END IF;
  v_motivo := CASE WHEN o.resultado IS NOT NULL THEN 'lead_fechada'
                   WHEN v_pr.estado IS DISTINCT FROM 'apresentada' THEN 'sem_r2'
                   WHEN v_pr.valida_ate < public.bmg_hoje() THEN 'expirada'
                   WHEN pb.id IS NOT NULL AND pb.estado <> 'revogada' AND pb.proposta_id = v_pr.id THEN 'ja_publicada'
                   WHEN nullif(btrim(o.email), '') IS NULL THEN 'sem_email'
                   WHEN public.bmg_op_tel_portal(o.telefone) IS NULL THEN 'sem_telemovel' END;
  RETURN jsonb_build_object(
    'pode_publicar', v_motivo IS NULL AND public.bmg_pode('bmg.comercial.editar', o.organization_id),
    'motivo_nao_publicar', v_motivo,
    'pode_despublicar', pb.id IS NOT NULL AND pb.estado <> 'revogada' AND public.bmg_pode('bmg.comercial.editar', o.organization_id),
    'congelado', EXISTS (SELECT 1 FROM public.bmg_op_proposta_conteudos c WHERE c.proposta_id = v_pr.id),
    'valida_ate', v_pr.valida_ate,
    'pacote_para_fecho', CASE WHEN v_est = 'aceite' THEN pb.pacote_aceite ELSE orc.pacote_escolhido END,
    'publicacao', CASE WHEN pb.id IS NULL THEN NULL ELSE jsonb_build_object(
      'id', pb.id, 'proposta_id', pb.proposta_id, 'proposta_atual', pb.proposta_id = v_pr.id,
      'estado', v_est, 'estado_gravado', pb.estado,
      'publicada_em', pb.publicada_em, 'publicada_por_nome', pb.publicada_por_nome,
      'vista_em', pb.vista_em, 'ultima_vista_em', pb.ultima_vista_em, 'vistas', pb.vistas,
      'expira_em', (SELECT x.valida_ate FROM public.bmg_op_propostas x WHERE x.id = pb.proposta_id),
      'decidida_em', pb.decidida_em, 'decidida_por_nome', pb.decidida_por_nome, 'pacote_aceite', pb.pacote_aceite,
      'preco_aceite', pb.preco_aceite, 'motivo_recusa', pb.motivo_recusa, 'prova', pb.prova, 'otp_id', pb.otp_id,
      'revogada_em', pb.revogada_em, 'revogada_motivo', pb.revogada_motivo) END,
    'acesso', CASE WHEN u.id IS NULL THEN NULL ELSE jsonb_build_object(
      'utilizador_id', u.id, 'nome', u.nome, 'email', u.email, 'estado', u.estado, 'tem_conta', u.auth_user_id IS NOT NULL,
      'convidado_em', u.convidado_em, 'conta_ligada_em', u.conta_ligada_em, 'ultimo_acesso_em', u.ultimo_acesso_em,
      'prospect', NOT EXISTS (SELECT 1 FROM public.bmg_portal_edificios pe WHERE pe.utilizador_id = u.id),
      'edificios', (SELECT count(*) FROM public.bmg_portal_edificios pe WHERE pe.utilizador_id = u.id AND (pe.ate IS NULL OR pe.ate >= public.bmg_hoje()))) END,
    'pode_passar_a_cliente', coalesce(o.resultado = 'ganha' AND o.edificio_id IS NOT NULL AND u.id IS NOT NULL
      AND u.estado NOT IN ('revogado', 'suspenso')
      AND NOT EXISTS (SELECT 1 FROM public.bmg_portal_edificios pe WHERE pe.utilizador_id = u.id AND pe.edificio_id = o.edificio_id
                         AND (pe.ate IS NULL OR pe.ate >= public.bmg_hoje()))
      AND public.bmg_pode('bmg.portal.gerir', o.organization_id), false),
    'anteriores', (SELECT count(*) FROM public.bmg_op_publicacoes x WHERE x.oportunidade_id = o.id AND x.id IS DISTINCT FROM pb.id));
END;
$function$;

-- Lista para o quadro das leads: o estado no portal de cada lead com publicação não revogada.
CREATE FUNCTION public.bmg_ler_propostas_portal(p_org uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  PERFORM public.bmg_exigir('bmg.comercial.ver', p_org, 'ver leads');
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('oportunidade_id', pb.oportunidade_id, 'publicacao_id', pb.id,
      'estado', public.bmg_op_pub_estado(pb.id), 'pacote_aceite', pb.pacote_aceite, 'vista_em', pb.vista_em,
      'decidida_em', pb.decidida_em, 'expira_em', pr.valida_ate) ORDER BY pb.publicada_em DESC)
    FROM public.bmg_op_publicacoes pb JOIN public.bmg_op_propostas pr ON pr.id = pb.proposta_id
    JOIN public.bmg_oportunidades o ON o.id = pb.oportunidade_id AND o.deleted_at IS NULL
   WHERE pb.organization_id = p_org AND pb.estado <> 'revogada'), '[]'::jsonb);
END;
$function$;

-- Lead ganha: o MESMO acesso do portal (a mesma conta) passa a cliente do edifício criado. Exige bmg.portal.gerir (é quem dá
-- acesso aos edifícios). p_pode_aprovar (opcional) = aprova estimativas (exige telefone).
CREATE FUNCTION public.bmg_portal_passar_a_cliente(p_id uuid, p_pode_aprovar boolean DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  pb public.bmg_op_publicacoes%ROWTYPE;
  u public.bmg_portal_utilizadores%ROWTYPE;
BEGIN
  SELECT * INTO o FROM public.bmg_oportunidades WHERE id = p_id AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Lead não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir('bmg.portal.gerir', o.organization_id, 'gerir o portal do cliente');
  IF o.resultado IS DISTINCT FROM 'ganha' OR o.edificio_id IS NULL THEN
    RAISE EXCEPTION 'BMG054: Só uma lead ganha (com o edifício criado) passa o acesso a cliente do edifício.' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO pb FROM public.bmg_op_publicacoes WHERE oportunidade_id = o.id
   ORDER BY (estado = 'aceite') DESC, (estado = 'revogada'), publicada_em DESC LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Esta lead não tem acesso ao portal: crie o acesso do edifício na gestão do portal.' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO u FROM public.bmg_portal_utilizadores WHERE id = pb.utilizador_id FOR UPDATE;
  IF u.estado IN ('revogado', 'suspenso') THEN
    RAISE EXCEPTION 'BMG072: O acesso de prospect está % : crie um acesso novo para o edifício.', u.estado USING ERRCODE = '23514';
  END IF;
  INSERT INTO public.bmg_portal_edificios (organization_id, utilizador_id, edificio_id, demo, created_by)
  VALUES (u.organization_id, u.id, o.edificio_id, u.demo OR o.demo, auth.uid())
  ON CONFLICT (utilizador_id, edificio_id) DO UPDATE SET ate = NULL;
  IF p_pode_aprovar AND u.telefone IS NULL THEN
    RAISE EXCEPTION 'BMG073: Para aprovar estimativas o acesso precisa de telefone.' USING ERRCODE = '22023';
  END IF;
  IF p_pode_aprovar IS NOT NULL THEN
    UPDATE public.bmg_portal_utilizadores SET pode_aprovar = p_pode_aprovar, updated_by = auth.uid() WHERE id = u.id;
  END IF;
  PERFORM public.bmg_portal_registar(u.id, 'dados_alterados', o.edificio_id, pb.id,
    jsonb_build_object('campos', jsonb_build_array('edificios'), 'de_prospect', true, 'lead', o.numero));
  PERFORM public.bmg_op_hist(o.id, 'fecho', 'Acesso ao portal de ' || u.email || ' passou a cliente do edifício');
  RETURN jsonb_build_object('utilizador_id', u.id, 'edificio_id', o.edificio_id, 'estado_acesso', u.estado);
END;
$function$;

-- Para a Edge Function bmg-portal (ação publicar_proposta, com o JWT do comercial): dados do convite do prospect.
CREATE FUNCTION public.bmg_portal_preparar_convite_prospect(p_publicacao uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  pb public.bmg_op_publicacoes%ROWTYPE;
  u public.bmg_portal_utilizadores%ROWTYPE;
  o public.bmg_oportunidades%ROWTYPE;
BEGIN
  SELECT * INTO pb FROM public.bmg_op_publicacoes WHERE id = p_publicacao;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Publicação não encontrada.' USING ERRCODE = 'P0002'; END IF;
  o := public.bmg_op_obter(pb.oportunidade_id, 'bmg.comercial.editar', 'publicar a proposta no portal', false);
  IF public.bmg_op_pub_estado(pb.id) NOT IN ('publicada', 'recusada', 'aceite') THEN
    RAISE EXCEPTION 'BMG081: Esta publicação já não está disponível.' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO u FROM public.bmg_portal_utilizadores WHERE id = pb.utilizador_id FOR UPDATE;
  IF u.estado IN ('revogado', 'suspenso') THEN RAISE EXCEPTION 'BMG072: Acesso suspenso ou revogado.' USING ERRCODE = '23514'; END IF;
  UPDATE public.bmg_portal_utilizadores SET convidado_em = now(), convidado_por = auth.uid(), updated_by = auth.uid() WHERE id = u.id;
  PERFORM public.bmg_portal_registar(u.id, 'convite', NULL, pb.id, jsonb_build_object('prospect', true));
  RETURN jsonb_build_object('id', u.id, 'organization_id', u.organization_id, 'nome', u.nome, 'email', u.email,
    'auth_user_id', u.auth_user_id,
    'conta_existe', u.auth_user_id IS NOT NULL AND EXISTS (SELECT 1 FROM auth.users a WHERE a.id = u.auth_user_id),
    'empresa', public.bmg_nome_curto(u.organization_id), 'lead_nome', o.nome,
    'valida_ate', (SELECT valida_ate FROM public.bmg_op_propostas WHERE id = pb.proposta_id));
END;
$function$;

-- Para a Edge Function (com o JWT do comercial): liga a conta ao acesso do prospect. Mesmas regras de bmg_portal_ligar_conta
-- (F5): mesmo email, nunca conta de colaborador, uma conta por acesso.
CREATE FUNCTION public.bmg_portal_ligar_conta_prospect(p_publicacao uuid, p_auth_user uuid)
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  pb public.bmg_op_publicacoes%ROWTYPE;
  u public.bmg_portal_utilizadores%ROWTYPE;
  v_email text;
BEGIN
  SELECT * INTO pb FROM public.bmg_op_publicacoes WHERE id = p_publicacao;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Publicação não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_op_obter(pb.oportunidade_id, 'bmg.comercial.editar', 'publicar a proposta no portal', false);
  IF public.bmg_op_pub_estado(pb.id) NOT IN ('publicada', 'recusada', 'aceite') THEN
    RAISE EXCEPTION 'BMG081: Esta publicação já não está disponível.' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO u FROM public.bmg_portal_utilizadores WHERE id = pb.utilizador_id FOR UPDATE;
  IF u.estado IN ('revogado', 'suspenso') THEN RAISE EXCEPTION 'BMG072: Acesso suspenso ou revogado.' USING ERRCODE = '23514'; END IF;
  IF u.auth_user_id = p_auth_user AND u.estado = 'ativo' THEN RETURN 'ativo'; END IF;
  SELECT lower(a.email) INTO v_email FROM auth.users a WHERE a.id = p_auth_user;
  IF v_email IS NULL OR v_email <> u.email THEN
    RAISE EXCEPTION 'BMG072: A conta não existe ou o email não coincide com o do acesso.' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.anew_users au JOIN public.anew_memberships m ON m.user_id = au.id
              WHERE au.auth_user_id = p_auth_user AND m.status = 'active' AND m.role_is_client IS NOT TRUE) THEN
    RAISE EXCEPTION 'BMG072: Este email é de um colaborador: o portal do cliente usa contas próprias.' USING ERRCODE = '23514';
  END IF;
  IF u.auth_user_id IS NOT NULL AND u.auth_user_id <> p_auth_user AND EXISTS (SELECT 1 FROM auth.users a WHERE a.id = u.auth_user_id) THEN
    RAISE EXCEPTION 'BMG072: Este acesso já tem outra conta.' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_portal_utilizadores x WHERE x.auth_user_id = p_auth_user AND x.id <> u.id AND x.estado <> 'revogado') THEN
    RAISE EXCEPTION 'BMG072: Esta conta já está ligada a outro acesso do portal.' USING ERRCODE = '23514';
  END IF;
  UPDATE public.bmg_portal_utilizadores SET auth_user_id = p_auth_user, conta_ligada_em = coalesce(conta_ligada_em, now()),
         estado = 'ativo', updated_by = auth.uid()
   WHERE id = u.id;
  PERFORM public.bmg_portal_registar(u.id, 'conta_ligada', NULL, pb.id, jsonb_build_object('prospect', true));
  RETURN 'ativo';
END;
$function$;

-- ==============================================================================
-- 4. RPC do cliente (prospect autenticado no portal)
-- ==============================================================================
-- A proposta publicada: só a do próprio acesso e só o conteúdo congelado. Quem tem bmg.comercial.ver na BMGest vê a
-- pré-visualização (modo 'gestao', só leitura, não conta como vista).
CREATE FUNCTION public.bmg_portal_ler_proposta(p_publicacao uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_u uuid := public.bmg_portal_sessao();
  pb public.bmg_op_publicacoes%ROWTYPE;
  u public.bmg_portal_utilizadores%ROWTYPE;
  c public.bmg_op_proposta_conteudos%ROWTYPE;
  v_modo text;
  v_est text;
  v_tel text;
  v_res text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  IF v_u IS NOT NULL AND EXISTS (SELECT 1 FROM public.bmg_op_publicacoes x WHERE x.id = p_publicacao AND x.utilizador_id = v_u) THEN
    pb := public.bmg_portal_pub_do_cliente(p_publicacao, true);
    v_modo := 'cliente';
  ELSE
    SELECT * INTO pb FROM public.bmg_op_publicacoes WHERE id = p_publicacao;
    IF NOT FOUND OR NOT public.bmg_pode('bmg.comercial.ver', pb.organization_id)
       OR NOT public.org_modulo_ativo(pb.organization_id, 'bmg_comercial') THEN
      RAISE EXCEPTION 'BMG004: Proposta não encontrada ou já não disponível.' USING ERRCODE = 'P0002';
    END IF;
    v_modo := 'gestao';
  END IF;
  SELECT * INTO c FROM public.bmg_op_proposta_conteudos WHERE proposta_id = pb.proposta_id;
  SELECT * INTO u FROM public.bmg_portal_utilizadores WHERE id = pb.utilizador_id;
  SELECT resultado INTO v_res FROM public.bmg_oportunidades WHERE id = pb.oportunidade_id;
  v_est := public.bmg_op_pub_estado(pb.id);
  IF v_modo = 'cliente' THEN
    UPDATE public.bmg_op_publicacoes SET vista_em = coalesce(vista_em, now()), ultima_vista_em = now(), vistas = vistas + 1 WHERE id = pb.id;
    IF pb.vista_em IS NULL THEN PERFORM public.bmg_portal_registar(v_u, 'proposta_vista', NULL, pb.id); END IF;
  END IF;
  v_tel := regexp_replace(coalesce(u.telefone, ''), '[^0-9]', '', 'g');
  RETURN jsonb_build_object(
    'modo', v_modo, 'pre_visualizacao', v_modo = 'gestao', 'marca', 'BMG-Services',
    'publicacao_id', pb.id, 'estado', v_est, 'publicada_em', pb.publicada_em,
    'valida_ate', (SELECT valida_ate FROM public.bmg_op_propostas WHERE id = pb.proposta_id),
    'decidida_em', pb.decidida_em, 'pacote_aceite', pb.pacote_aceite, 'motivo_recusa', pb.motivo_recusa,
    'aceitaveis', coalesce(c.conteudo -> 'aceitaveis', '[]'::jsonb),
    'pode_aceitar', v_modo = 'cliente' AND v_est IN ('publicada', 'recusada') AND v_res IS NULL AND length(v_tel) >= 9,
    'pode_recusar', v_modo = 'cliente' AND v_est = 'publicada' AND v_res IS NULL,
    'telefone_mascarado', CASE WHEN length(v_tel) >= 4 THEN repeat('*', greatest(length(v_tel) - 4, 0)) || right(v_tel, 4) END,
    'conteudo', c.conteudo);
END;
$function$;

-- Para a Edge Function (ação enviar_codigo_proposta, com o JWT do cliente): confirma que pode aceitar e devolve o telemóvel do acesso.
CREATE FUNCTION public.bmg_portal_proposta_otp_alvo(p_publicacao uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  pb public.bmg_op_publicacoes%ROWTYPE;
  u public.bmg_portal_utilizadores%ROWTYPE;
  o public.bmg_oportunidades%ROWTYPE;
BEGIN
  pb := public.bmg_portal_pub_do_cliente(p_publicacao, false);
  SELECT * INTO u FROM public.bmg_portal_utilizadores WHERE id = pb.utilizador_id;
  SELECT * INTO o FROM public.bmg_oportunidades WHERE id = pb.oportunidade_id;
  IF public.bmg_op_pub_estado(pb.id) NOT IN ('publicada', 'recusada') OR o.resultado IS NOT NULL THEN
    RAISE EXCEPTION 'BMG082: Esta proposta já foi aceite ou já não pode ser aceite.' USING ERRCODE = '23514';
  END IF;
  IF public.bmg_op_tel_portal(u.telefone) IS NULL THEN
    RAISE EXCEPTION 'BMG073: Sem telemóvel para o código SMS: peça ao seu comercial para o registar.' USING ERRCODE = '22023';
  END IF;
  RETURN jsonb_build_object('telefone', u.telefone, 'nome', u.nome, 'publicacao_id', pb.id, 'lead_nome', o.nome);
END;
$function$;

-- O cliente aceita a proposta com o pacote escolhido. Exige um código SMS verificado há menos de 10 minutos para ESTA publicação
-- e ESTA conta (sms_otp_codes: reference_type 'bmg_proposta', purpose 'bmg_proposta_aceitar'), consumido aqui (não se reutiliza).
-- A lead fica «aceite pelo cliente» (pacote, data, prova); NÃO fica ganha: o comercial confirma no Fecho.
CREATE FUNCTION public.bmg_portal_aceitar_proposta(p_publicacao uuid, p_pacote text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  pb public.bmg_op_publicacoes%ROWTYPE;
  u public.bmg_portal_utilizadores%ROWTYPE;
  o public.bmg_oportunidades%ROWTYPE;
  c jsonb;
  v_pk jsonb;
  v_otp uuid;
  v_nome text;
BEGIN
  pb := public.bmg_portal_pub_do_cliente(p_publicacao, true);
  SELECT * INTO u FROM public.bmg_portal_utilizadores WHERE id = pb.utilizador_id;
  SELECT * INTO o FROM public.bmg_oportunidades WHERE id = pb.oportunidade_id FOR UPDATE;
  IF public.bmg_op_pub_estado(pb.id) NOT IN ('publicada', 'recusada') OR o.resultado IS NOT NULL THEN
    RAISE EXCEPTION 'BMG082: Esta proposta já foi aceite ou já não pode ser aceite.' USING ERRCODE = '23514';
  END IF;
  SELECT conteudo INTO c FROM public.bmg_op_proposta_conteudos WHERE proposta_id = pb.proposta_id;
  SELECT x INTO v_pk FROM jsonb_array_elements(c #> '{resumo,pacotes}') x WHERE x ->> 'nivel' = p_pacote;
  IF p_pacote IS NULL OR v_pk IS NULL OR NOT coalesce((v_pk ->> 'pode_aceitar')::boolean, false) THEN
    RAISE EXCEPTION 'BMG082: Escolha um dos pacotes da proposta.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.sms_otp_codes s SET consumed_at = now()
   WHERE s.id = (SELECT x.id FROM public.sms_otp_codes x
                  WHERE x.auth_user_id = auth.uid() AND x.reference_id = pb.id AND x.reference_type = 'bmg_proposta'
                    AND x.purpose = 'bmg_proposta_aceitar' AND x.verified_at IS NOT NULL AND x.consumed_at IS NULL
                    AND x.verified_at >= now() - interval '10 minutes'
                  ORDER BY x.verified_at DESC LIMIT 1 FOR UPDATE SKIP LOCKED)
     AND s.consumed_at IS NULL
  RETURNING s.id INTO v_otp;
  IF v_otp IS NULL THEN
    RAISE EXCEPTION 'BMG073: Confirme a aceitação com o código enviado por SMS (válido 10 minutos depois de verificado).' USING ERRCODE = '42501';
  END IF;
  v_nome := left('Portal: ' || u.nome || coalesce(' (' || u.entidade || ')', ''), 300);
  UPDATE public.bmg_op_publicacoes SET estado = 'aceite', pacote_aceite = p_pacote, preco_aceite = (v_pk ->> 'preco_mensal')::numeric,
         decidida_em = now(), decidida_por_nome = v_nome, otp_id = v_otp, prova = 'OTP_SMS_VERIFIED'
   WHERE id = pb.id RETURNING * INTO pb;
  PERFORM public.bmg_portal_registar(u.id, 'proposta_aceite', NULL, pb.id,
    jsonb_build_object('pacote', p_pacote, 'otp_id', v_otp, 'preco_mensal', v_pk -> 'preco_mensal'));
  PERFORM public.bmg_op_hist_por(o.id, 'proposta', 'Proposta aceite pelo cliente no portal: pacote ' || p_pacote || ', '
    || replace(to_char((v_pk ->> 'preco_mensal')::numeric, 'FM999999990.00'), '.', ',') || ' €/mês (código SMS, '
    || to_char(now() AT TIME ZONE 'Europe/Lisbon', 'DD/MM/YYYY HH24:MI') || '). Confirme o ganho no Fecho.', v_nome);
  RETURN jsonb_build_object('publicacao_id', pb.id, 'estado', 'aceite', 'pacote', p_pacote, 'decidida_em', pb.decidida_em);
END;
$function$;

-- O cliente recusa a proposta (motivo opcional). A lead continua no follow-up; enquanto a proposta for válida o cliente
-- ainda a pode aceitar.
CREATE FUNCTION public.bmg_portal_recusar_proposta(p_publicacao uuid, p_motivo text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  pb public.bmg_op_publicacoes%ROWTYPE;
  u public.bmg_portal_utilizadores%ROWTYPE;
  o public.bmg_oportunidades%ROWTYPE;
  v_motivo text := nullif(left(btrim(coalesce(p_motivo, '')), 2000), '');
  v_nome text;
BEGIN
  pb := public.bmg_portal_pub_do_cliente(p_publicacao, true);
  SELECT * INTO u FROM public.bmg_portal_utilizadores WHERE id = pb.utilizador_id;
  SELECT * INTO o FROM public.bmg_oportunidades WHERE id = pb.oportunidade_id;
  IF public.bmg_op_pub_estado(pb.id) <> 'publicada' OR o.resultado IS NOT NULL THEN
    RAISE EXCEPTION 'BMG082: Esta proposta já foi decidida.' USING ERRCODE = '23514';
  END IF;
  v_nome := left('Portal: ' || u.nome || coalesce(' (' || u.entidade || ')', ''), 300);
  UPDATE public.bmg_op_publicacoes SET estado = 'recusada', decidida_em = now(), decidida_por_nome = v_nome, motivo_recusa = v_motivo
   WHERE id = pb.id RETURNING * INTO pb;
  PERFORM public.bmg_portal_registar(u.id, 'proposta_recusada', NULL, pb.id, jsonb_build_object('motivo', left(v_motivo, 300)));
  PERFORM public.bmg_op_hist_por(o.id, 'proposta', 'Proposta recusada pelo cliente no portal' || coalesce(': ' || v_motivo, '')
    || '. A lead continua no follow-up.', v_nome);
  RETURN jsonb_build_object('publicacao_id', pb.id, 'estado', 'recusada', 'decidida_em', pb.decidida_em);
END;
$function$;

-- ==============================================================================
-- 5. Limpeza diária (só service_role / pg_cron)
-- ==============================================================================
CREATE FUNCTION public.bmg_portal_propostas_limpar()
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  r record;
  v_pub integer := 0;
  v_acc integer := 0;
BEGIN
  FOR r IN SELECT pb.id, public.bmg_op_pub_estado(pb.id) AS est FROM public.bmg_op_publicacoes pb WHERE pb.estado <> 'revogada' LOOP
    IF r.est = 'expirada'
       OR (r.est IN ('encerrada', 'substituida') AND EXISTS (
             SELECT 1 FROM public.bmg_op_publicacoes pb JOIN public.bmg_oportunidades o ON o.id = pb.oportunidade_id
               JOIN public.bmg_op_propostas pr ON pr.id = pb.proposta_id
              WHERE pb.id = r.id AND (o.deleted_at IS NOT NULL OR o.resultado = 'perdida' OR pr.estado = 'substituida'))) THEN
      v_pub := v_pub + 1;
      IF public.bmg_op_pub_revogar(r.id, 'automático: ' || r.est, NULL) THEN v_acc := v_acc + 1; END IF;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('publicacoes_revogadas', v_pub, 'acessos_revogados', v_acc);
END;
$function$;

-- ==============================================================================
-- 6. Funções existentes alteradas
-- ==============================================================================
-- bmg_portal_eu: + 'tipo' e 'propostas'. Prospect sem propostas visíveis → {acesso:false, estado:'sem_proposta'}.
CREATE OR REPLACE FUNCTION public.bmg_portal_eu()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_u uuid := public.bmg_portal_sessao();
  u public.bmg_portal_utilizadores%ROWTYPE;
  v_props jsonb;
  v_eds jsonb;
  v_prospect boolean;
BEGIN
  IF v_u IS NULL THEN
    RETURN jsonb_build_object('acesso', false,
      'estado', (SELECT x.estado FROM public.bmg_portal_utilizadores x WHERE x.auth_user_id = auth.uid() AND auth.uid() IS NOT NULL
                  ORDER BY (x.estado = 'revogado'), x.updated_at DESC LIMIT 1));
  END IF;
  SELECT * INTO u FROM public.bmg_portal_utilizadores WHERE id = v_u;
  v_props := public.bmg_portal_propostas_json(u.id);
  v_prospect := public.bmg_portal_so_prospect(u.id);
  IF v_prospect AND jsonb_array_length(v_props) = 0 THEN
    RETURN jsonb_build_object('acesso', false, 'estado', 'sem_proposta');
  END IF;
  IF u.ultimo_acesso_em IS NULL OR (u.ultimo_acesso_em AT TIME ZONE 'Europe/Lisbon')::date < public.bmg_hoje() THEN
    PERFORM public.bmg_portal_registar(u.id, 'acesso');
  END IF;
  UPDATE public.bmg_portal_utilizadores SET ultimo_acesso_em = now() WHERE id = u.id;
  v_eds := coalesce((SELECT jsonb_agg(jsonb_build_object('id', e.id, 'nome', e.nome, 'morada', e.morada) ORDER BY e.nome)
                       FROM public.bmg_portal_edificios pe JOIN public.bmg_edificios e ON e.id = pe.edificio_id
                      WHERE pe.utilizador_id = u.id AND e.deleted_at IS NULL AND pe.desde <= public.bmg_hoje()
                        AND (pe.ate IS NULL OR pe.ate >= public.bmg_hoje())), '[]'::jsonb);
  RETURN jsonb_build_object('acesso', true, 'marca', 'BMG-Services',
    'utilizador', jsonb_build_object('id', u.id, 'nome', u.nome, 'email', u.email, 'telefone', u.telefone, 'entidade', u.entidade,
                                     'cargo', u.cargo, 'pode_aprovar', u.pode_aprovar, 'privacidade_em', u.privacidade_em),
    'edificios', v_eds,
    'tipo', CASE WHEN jsonb_array_length(v_props) = 0 THEN 'cliente'
                 WHEN jsonb_array_length(v_eds) = 0 THEN 'prospect' ELSE 'cliente_e_prospect' END,
    'propostas', v_props);
END;
$function$;

-- bmg_fechar_lead: «ganha» com o pacote p_dados.pacote, senão o aceite pelo cliente no portal, senão o congelado.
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
  v_aceite public.bmg_op_publicacoes%ROWTYPE;
  v_nivel text;
  v_prev jsonb;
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
    -- F2d: o pacote do ganho = o indicado, senão o aceite pelo cliente no portal, senão o congelado
    SELECT * INTO v_aceite FROM public.bmg_op_publicacoes pb WHERE pb.proposta_id = v_pr.id AND pb.estado = 'aceite'
     ORDER BY pb.decidida_em DESC LIMIT 1;
    v_nivel := coalesce(nullif(p ->> 'pacote', ''), v_aceite.pacote_aceite, v_orc.pacote_escolhido);
    IF v_nivel NOT IN ('Good', 'Better', 'Best') THEN
      RAISE EXCEPTION 'BMG005: pacote inválido (Good, Better ou Best).' USING ERRCODE = '22023';
    END IF;
    v_esc := (SELECT pk FROM jsonb_array_elements(v_orc.calculo -> 'pacotes') pk WHERE pk ->> 'nivel' = v_nivel);
    IF v_nivel = v_orc.pacote_escolhido THEN
      IF NOT coalesce((v_orc.calculo ->> 'controlo_verde')::boolean, false) THEN
        b := b || jsonb_build_object('codigo', 'controlo', 'titulo', 'Folha CONTROLO', 'separador', 'orcamento',
          'texto', 'O pacote escolhido tem de estar verde.');
      END IF;
    ELSIF NOT coalesce((v_esc ->> 'verde')::boolean, false) OR coalesce((v_esc ->> 'preco_mensal')::numeric, 0) <= 0 THEN
      b := b || jsonb_build_object('codigo', 'controlo', 'titulo', 'Folha CONTROLO', 'separador', 'orcamento',
        'texto', 'O pacote ' || v_nivel || ' não está verde no orçamento congelado: só se ganha com um pacote verde.');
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

  v_ss := ARRAY(SELECT s FROM jsonb_array_elements_text(v_esc -> 'servicos') s);
  v_prev := CASE WHEN v_nivel = v_orc.pacote_escolhido THEN v_orc.calculo -> 'contratos_previstos'
                 ELSE public.bmg_op_contratos_pacote(v_orc.calculo, v_nivel, o.organization_id) END;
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
  FOR x IN SELECT * FROM jsonb_array_elements(coalesce(v_prev, '[]'::jsonb)) LOOP
    v_ct := public.bmg_contrato_criar(jsonb_build_object(
              'edificio_id', v_ed, 'organization_id', x ->> 'organization_id', 'servico_codigo', x ->> 'servico_codigo',
              'valor_mensal_inicial', (x ->> 'valor_mensal')::numeric, 'inicio', v_inicio, 'duracao_meses', 12,
              'renovacao_automatica', true, 'aviso_denuncia_dias', 60, 'estado', 'ativo',
              'sla_urgente_h', (x ->> 'sla_urgente_h')::integer, 'sla_normal_h', (x ->> 'sla_normal_h')::integer,
              'atualizacao_indice', 'ipc_ine', 'atualizacao_pct_prevista', 2.5,
              'notas', 'Pacote ' || v_nivel || ' da proposta da lead ' || o.numero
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
  PERFORM public.bmg_op_hist(o.id, 'fecho', 'Lead ganha (pacote ' || v_nivel
    || CASE WHEN v_aceite.id IS NULL THEN ''
            WHEN v_aceite.pacote_aceite = v_nivel THEN ', aceite pelo cliente no portal a ' || to_char(v_aceite.decidida_em AT TIME ZONE 'Europe/Lisbon', 'DD/MM/YYYY')
            ELSE '; no portal o cliente aceitou o ' || v_aceite.pacote_aceite END
    || '): edifício, ' || jsonb_array_length(v_cts) || ' contratos'
    || CASE WHEN v_eq > 0 THEN ', ' || v_eq || ' equipamentos' ELSE '' END
    || ', reunião de arranque a ' || to_char(public.bmg_hoje() + 7, 'DD/MM/YYYY') || ' e avaliação aos 3 meses criados');
  RETURN jsonb_build_object('ok', true, 'resultado', 'ganha', 'bloqueios', '[]'::jsonb, 'edificio_id', v_ed,
                            'contratos', v_cts, 'equipamentos', v_eq, 'pacote', v_nivel,
                            'pacote_aceite_portal', v_aceite.pacote_aceite,
                            'arranque_em', public.bmg_hoje() + 7, 'avaliacao_em', public.bmg_hoje() + 90);
END;
$function$;

-- ==============================================================================
-- 7. Congelar as propostas já apresentadas (antes da F2d), privilégios e tarefa diária
-- ==============================================================================
INSERT INTO public.bmg_op_proposta_conteudos (proposta_id, organization_id, oportunidade_id, conteudo, reconstruido, demo)
SELECT pr.id, pr.organization_id, pr.oportunidade_id, public.bmg_op_proposta_conteudo(pr.id), true, pr.demo
  FROM public.bmg_op_propostas pr
 WHERE pr.estado = 'apresentada' AND pr.orcamento_id IS NOT NULL
ON CONFLICT (proposta_id) DO NOTHING;

DO $priv$
DECLARE
  f record;
  k_internas constant text[] := ARRAY['bmg_trg_proposta_conteudo_imutavel', 'bmg_op_tel_portal', 'bmg_op_proposta_conteudo',
    'bmg_trg_proposta_congelar_conteudo', 'bmg_op_pub_estado', 'bmg_portal_so_prospect', 'bmg_portal_propostas_json',
    'bmg_op_contratos_pacote', 'bmg_op_hist_por', 'bmg_op_validar_textos', 'bmg_portal_pub_do_cliente', 'bmg_op_pub_revogar',
    'bmg_portal_propostas_limpar'];
  k_rpc constant text[] := ARRAY['bmg_ler_proposta_textos', 'bmg_guardar_proposta_textos', 'bmg_publicar_proposta_portal',
    'bmg_despublicar_proposta_portal', 'bmg_ler_proposta_portal', 'bmg_ler_propostas_portal', 'bmg_portal_passar_a_cliente',
    'bmg_portal_preparar_convite_prospect', 'bmg_portal_ligar_conta_prospect', 'bmg_portal_ler_proposta',
    'bmg_portal_proposta_otp_alvo', 'bmg_portal_aceitar_proposta', 'bmg_portal_recusar_proposta'];
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS sig, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname = ANY (k_internas || k_rpc) LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
    IF f.proname = ANY (k_rpc) THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.sig);
    END IF;
  END LOOP;
END;
$priv$;

SELECT cron.schedule('bmg-propostas-portal-diaria', '45 2 * * *', 'SELECT public.bmg_portal_propostas_limpar()');

-- ==============================================================================
-- 8. Verificação
-- ==============================================================================
DO $verif$
BEGIN
  IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relname IN ('bmg_op_proposta_textos', 'bmg_op_proposta_conteudos', 'bmg_op_publicacoes')
         AND c.relrowsecurity) <> 3 THEN
    RAISE EXCEPTION 'V1: tabelas sem RLS.';
  END IF;
  IF has_function_privilege('authenticated', 'public.bmg_op_proposta_conteudo(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_portal_propostas_limpar()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_op_pub_revogar(uuid, text, uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_portal_ler_proposta(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_portal_aceitar_proposta(uuid, text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_portal_eu()', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_fechar_lead(uuid, text, jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V2: privilégios das funções errados.';
  END IF;
  IF has_table_privilege('authenticated', 'public.bmg_op_publicacoes', 'INSERT')
     OR has_table_privilege('authenticated', 'public.bmg_op_proposta_textos', 'UPDATE')
     OR has_table_privilege('anon', 'public.bmg_op_proposta_conteudos', 'SELECT') THEN
    RAISE EXCEPTION 'V3: privilégios das tabelas errados.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_op_propostas pr WHERE pr.estado = 'apresentada' AND pr.orcamento_id IS NOT NULL
               AND NOT EXISTS (SELECT 1 FROM public.bmg_op_proposta_conteudos c WHERE c.proposta_id = pr.id)) THEN
    RAISE EXCEPTION 'V4: há propostas apresentadas sem conteúdo congelado.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_op_proposta_conteudos c
              WHERE c.conteudo::text ~ '"(custo_proprio|subcontratos|margem_pct|margem_efetiva|margens|cor|verde|autorizado|autorizacao|precisa_autorizacao|abaixo_piso|parametros|euro_visita|horas_visita|organization_id|calculo_interno)":') THEN
    RAISE EXCEPTION 'V5: o conteúdo do cliente tem custos ou margens.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'bmg-propostas-portal-diaria') THEN RAISE EXCEPTION 'V6: falta a tarefa diária.'; END IF;
END;
$verif$;

COMMIT;
