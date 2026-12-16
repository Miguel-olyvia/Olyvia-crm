-- ==============================================================================
-- 20270162000000 — BMG-Services, Fase 3 (1/4): contratos-avença (um por serviço e edifício), atualizações anuais, eventos
-- ==============================================================================
-- Aplicada na base RH (uetjghdkwbywbftedtth) a 16/12/2026 pela rhq.ps1, com registo manual em schema_migrations (sem db push).
-- Decidido pelo utilizador a 16/12: o gestor FM NÃO vê os valores dos contratos da BM24/BMClean, só os prazos.
-- Desenho para o utilizador: vault/olyvia-edificios/f3-desenho-bd.md. Depende das Fases 0 e 1 (20270160000000…140000).
-- As RPC de escrita que mexem em avenças (guardar/terminar/denunciar/atualizar) referem bmg_avencas, criada em 20270162010000
-- (plpgsql resolve as tabelas na execução): aplicar 000000 e 010000 SEMPRE juntas, pela ordem.
--
-- Decisões do utilizador (fechadas): um contrato por serviço e edifício; renovação automática, denúncia com 60 dias, atualização
-- anual; SÓ Direção e Financeiro editam contratos (BM24/BMClean só leitura); a lead ganha (F2) cria os contratos — aqui fica só o
-- gancho bmg_contrato_criar(p_dados, 'lead_ganha', oportunidade) e as colunas origem/oportunidade_id (sem FK até a F2 existir).
--
-- O que cria (só objetos NOVOS; nenhuma tabela, coluna, política ou função existente é alterada):
--  · Tabelas: bmg_contratos, bmg_contrato_atualizacoes, bmg_contrato_eventos.
--  · Auxiliares internas: bmg_hoje, bmg_contrato_valor_em, bmg_contrato_estado_vista, bmg_servico_da_empresa,
--    bmg_contrato_evento, bmg_contrato_json, bmg_contrato_criar (gancho F2), bmg_contrato_anular_avencas_depois,
--    bmg_rotina_contratos (renovação automática e fim; chamada pela geração de avenças e pelo cron de 20270162020000).
--  · RPC de escrita: bmg_guardar_contrato, bmg_ativar_contrato, bmg_renovar_contrato, bmg_denunciar_contrato,
--    bmg_retirar_denuncia, bmg_terminar_contrato, bmg_atualizar_contrato, bmg_anular_atualizacao.
--  · RPC de leitura: bmg_ler_contratos, bmg_ler_contrato, bmg_ler_prazos_contratos, bmg_sla_contrato.
-- Regras:
--  · organization_id = empresa que presta o serviço (BMGest S1 FM e S4 Concierge, BM24 S2, BMClean S3); FK composta a
--    bmg_edificio_orgs (a empresa tem de estar ligada ao edifício). Concierge = serviço S4 da BMGest (não há empresa Concierge).
--  · Escrever: bmg.contratos.editar na DONA do edifício (a BMGest). Como ninguém da BM24/BMClean tem essa chave na BMGest, as
--    filhas ficam só em leitura por construção, mesmo que um papel delas venha a ter a chave na própria empresa.
--  · Ler (RLS e RPC): bmg.contratos.ver na empresa do contrato, OU bmg.faturacao.ver_grupo na dona do edifício (a BMGest vê
--    os de todas — modelo-dados-bmg.md 9.2). O gestor FM (sem ver_grupo) vê só os PRAZOS dos contratos das filhas, sem
--    valores, por bmg_ler_prazos_contratos (bmg.fm.ver na dona).
--  · Estado gravado: proposta → ativo → (denunciado →) terminado. «Em renovação» não se grava: é ativo a ≤ 60 dias da
--    renovação (estado_vista), para não haver duas verdades.
--  · Valor: valor_mensal_inicial + atualizações (índice CCT/SMN/IPC INE, comunicada por escrito, uma por 12 meses). O valor em
--    vigor numa data = última atualização não anulada com data_efeito <= data (bmg_contrato_valor_em). Nunca valor livre num
--    contrato em vigor que já tenha avenças.
--  · Denúncia: aviso mínimo 60 dias (CHECK). Comunicada até denuncia_ate → termina na véspera da renovação; depois disso →
--    renova mais um ciclo e termina no fim desse ciclo.
-- Erros novos (contrato de erros da Fase 1, CONTRATO-fase1.md): BMG030–BMG036; reutiliza BMG002/004/005/006/007/009.
-- Reversão: REVERTER-f3.sql (secção 1).
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_edificio_orgs') IS NULL OR to_regclass('public.bmg_ocorrencias') IS NULL
     OR to_regprocedure('public.bmg_exigir(text, uuid, text)') IS NULL
     OR to_regprocedure('public.bmg_orgs_com_perm(text)') IS NULL
     OR to_regprocedure('public.bmg_edificios_dono_perm(text)') IS NULL
     OR to_regprocedure('public.bmg_orgs_ambito(uuid)') IS NULL
     OR to_regprocedure('public.bmg_proximo_numero(uuid, text, integer)') IS NULL
     OR to_regprocedure('public.bmg_traduzir_erro(text, text, text)') IS NULL
     OR to_regprocedure('public.bmg_nome_curto(uuid)') IS NULL
     OR to_regprocedure('public.bmg_nome_utilizador()') IS NULL
     OR to_regprocedure('public.bmg_trg_org_modulo()') IS NULL
     OR to_regprocedure('public.bmg_edificios_visiveis()') IS NULL THEN
    RAISE EXCEPTION 'G1: falta a Fase 1 (20270160100000…120000).';
  END IF;
  IF (SELECT count(*) FROM public.anew_permissions
       WHERE code IN ('bmg.contratos.ver', 'bmg.contratos.editar', 'bmg.faturacao.ver', 'bmg.faturacao.editar',
                      'bmg.faturacao.ver_grupo', 'bmg.fm.ver', 'bmg.ocorrencias.criar', 'bmg.ocorrencias.editar')) <> 8 THEN
    RAISE EXCEPTION 'G1: faltam permissões bmg.* da Fase 0.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.services'::regclass AND conname = 'services_id_org_key') THEN
    RAISE EXCEPTION 'G1: falta UNIQUE (id, organization_id) em services.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.bmg_edificio_orgs'::regclass AND conname = 'bmg_edificio_orgs_uq') THEN
    RAISE EXCEPTION 'G1: falta UNIQUE (edificio_id, organization_id) em bmg_edificio_orgs.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relname IN ('bmg_contratos', 'bmg_contrato_atualizacoes', 'bmg_contrato_eventos')) THEN
    RAISE EXCEPTION 'G2: já existem tabelas desta migração.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname IN (
                'bmg_hoje', 'bmg_contrato_valor_em', 'bmg_contrato_estado_vista', 'bmg_servico_da_empresa', 'bmg_contrato_evento',
                'bmg_contrato_json', 'bmg_contrato_criar', 'bmg_contrato_anular_avencas_depois', 'bmg_rotina_contratos',
                'bmg_guardar_contrato', 'bmg_ativar_contrato', 'bmg_renovar_contrato', 'bmg_denunciar_contrato',
                'bmg_retirar_denuncia', 'bmg_terminar_contrato', 'bmg_atualizar_contrato', 'bmg_anular_atualizacao',
                'bmg_ler_contratos', 'bmg_ler_contrato', 'bmg_ler_prazos_contratos', 'bmg_sla_contrato')) THEN
    RAISE EXCEPTION 'G2: já há funções com estes nomes (nunca CREATE OR REPLACE aqui).';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. Tabelas
-- ==============================================================================
CREATE TABLE public.bmg_contratos (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id          uuid NOT NULL,                              -- empresa que presta o serviço
  edificio_id              uuid NOT NULL,
  numero                   text NOT NULL CHECK (numero ~ '^CT-[0-9]{4}-[0-9]{4,}$'),
  servico_codigo           text NOT NULL CHECK (servico_codigo IN ('S1', 'S2', 'S3', 'S4')),
  servico_nome             text NOT NULL CHECK (length(btrim(servico_nome)) BETWEEN 1 AND 150),
  service_id               uuid NULL,                                  -- serviço do Catálogo (opcional)
  valor_mensal_inicial     numeric(12,2) NOT NULL CHECK (valor_mensal_inicial >= 0),
  periodicidade            text NOT NULL DEFAULT 'mensal' CHECK (periodicidade IN ('mensal', 'trimestral', 'anual')),
  inicio                   date NOT NULL,
  duracao_meses            smallint NOT NULL DEFAULT 12 CHECK (duracao_meses BETWEEN 1 AND 60),
  renovacao                date NOT NULL,                              -- dia em que o ciclo atual acaba e o contrato renova
  renovacao_automatica     boolean NOT NULL DEFAULT true,
  aviso_denuncia_dias      smallint NOT NULL DEFAULT 60 CHECK (aviso_denuncia_dias BETWEEN 60 AND 365),
  denuncia_ate             date GENERATED ALWAYS AS
                             (CASE WHEN renovacao_automatica THEN renovacao - aviso_denuncia_dias::integer END) STORED,
  sla_urgente_h            smallint NULL CHECK (sla_urgente_h IS NULL OR sla_urgente_h BETWEEN 1 AND 720),
  sla_normal_h             smallint NULL CHECK (sla_normal_h IS NULL OR sla_normal_h BETWEEN 1 AND 720),
  consumiveis_modo         text NOT NULL DEFAULT 'incluido' CHECK (consumiveis_modo IN ('incluido', 'extra')),
  atualizacao_indice       text NOT NULL DEFAULT 'ipc_ine' CHECK (atualizacao_indice IN ('cct', 'smn', 'ipc_ine')),
  atualizacao_pct_prevista numeric(5,2) NULL CHECK (atualizacao_pct_prevista IS NULL OR atualizacao_pct_prevista BETWEEN 0 AND 20),
  estado                   text NOT NULL DEFAULT 'proposta' CHECK (estado IN ('proposta', 'ativo', 'denunciado', 'terminado')),
  ativado_em               date NULL,
  denunciado_em            date NULL,                                  -- data da comunicação escrita
  denuncia_por             text NULL CHECK (denuncia_por IS NULL OR denuncia_por IN ('cliente', 'bmg')),
  denuncia_motivo          text NULL CHECK (denuncia_motivo IS NULL OR length(denuncia_motivo) <= 2000),
  fim_em                   date NULL,                                  -- último dia de vigência (denunciado/terminado)
  terminado_motivo         text NULL CHECK (terminado_motivo IS NULL OR length(terminado_motivo) <= 2000),
  origem                   text NOT NULL DEFAULT 'manual' CHECK (origem IN ('manual', 'lead_ganha')),
  oportunidade_id          uuid NULL,                                  -- gancho F2 (bmg_oportunidades ainda não existe)
  notas                    text NULL CHECK (notas IS NULL OR length(notas) <= 4000),
  demo                     boolean NOT NULL DEFAULT false,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  created_by               uuid NULL,
  updated_by               uuid NULL,
  CONSTRAINT bmg_contratos_numero_uq UNIQUE (organization_id, numero),
  CONSTRAINT bmg_contratos_id_org_ed_key UNIQUE (id, organization_id, edificio_id),
  CONSTRAINT bmg_contratos_ligacao_fkey FOREIGN KEY (edificio_id, organization_id)
    REFERENCES public.bmg_edificio_orgs(edificio_id, organization_id),
  CONSTRAINT bmg_contratos_servico_fkey FOREIGN KEY (service_id, organization_id)
    REFERENCES public.services(id, organization_id) ON DELETE SET NULL (service_id),
  CONSTRAINT bmg_contratos_datas CHECK (renovacao > inicio),
  CONSTRAINT bmg_contratos_fim CHECK ((estado IN ('denunciado', 'terminado')) = (fim_em IS NOT NULL)),
  CONSTRAINT bmg_contratos_denuncia CHECK (estado <> 'denunciado' OR (denunciado_em IS NOT NULL AND denuncia_por IS NOT NULL)),
  CONSTRAINT bmg_contratos_ativado CHECK (estado NOT IN ('ativo', 'denunciado') OR ativado_em IS NOT NULL)
);
-- um contrato por serviço e edifício: um em vigor (ativo/denunciado) e, à parte, uma proposta
CREATE UNIQUE INDEX bmg_contratos_um_em_vigor_uq ON public.bmg_contratos (edificio_id, servico_codigo)
  WHERE estado IN ('ativo', 'denunciado');
CREATE UNIQUE INDEX bmg_contratos_uma_proposta_uq ON public.bmg_contratos (edificio_id, servico_codigo)
  WHERE estado = 'proposta';
CREATE INDEX bmg_contratos_org_estado_idx ON public.bmg_contratos (organization_id, estado);
CREATE INDEX bmg_contratos_edificio_org_idx ON public.bmg_contratos (edificio_id, organization_id);
CREATE INDEX bmg_contratos_renovacao_idx ON public.bmg_contratos (renovacao) WHERE estado IN ('ativo', 'denunciado');
CREATE INDEX bmg_contratos_service_idx ON public.bmg_contratos (service_id, organization_id) WHERE service_id IS NOT NULL;
CREATE INDEX bmg_contratos_oportunidade_idx ON public.bmg_contratos (oportunidade_id) WHERE oportunidade_id IS NOT NULL;
CREATE INDEX bmg_contratos_demo_idx ON public.bmg_contratos (demo) WHERE demo;
COMMENT ON TABLE public.bmg_contratos IS
  'BMG Fase 3: contrato-avença, um por serviço (S1 FM, S2 Manutenção, S3 Limpeza, S4 Concierge) e edifício. organization_id = empresa que presta. Escrita só por RPC (bmg.contratos.editar na dona do edifício).';

CREATE TABLE public.bmg_contrato_atualizacoes (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL,
  edificio_id      uuid NOT NULL,
  contrato_id      uuid NOT NULL,
  data_efeito      date NOT NULL,
  indice           text NOT NULL CHECK (indice IN ('cct', 'smn', 'ipc_ine')),
  pct              numeric(5,2) NOT NULL CHECK (pct BETWEEN -5 AND 20),
  valor_anterior   numeric(12,2) NOT NULL CHECK (valor_anterior >= 0),
  valor_novo       numeric(12,2) NOT NULL CHECK (valor_novo >= 0),
  comunicada_em    date NOT NULL,                                      -- comunicação escrita ao cliente (obrigatória)
  comunicada_ref   text NULL CHECK (comunicada_ref IS NULL OR length(comunicada_ref) <= 200),
  nota             text NULL CHECK (nota IS NULL OR length(nota) <= 2000),
  anulada_em       timestamptz NULL,
  anulada_motivo   text NULL CHECK (anulada_motivo IS NULL OR length(anulada_motivo) <= 2000),
  por              uuid NULL,
  por_nome         text NULL,
  demo             boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bmg_ct_atualizacoes_contrato_fkey FOREIGN KEY (contrato_id, organization_id, edificio_id)
    REFERENCES public.bmg_contratos(id, organization_id, edificio_id) ON DELETE CASCADE,
  CONSTRAINT bmg_ct_atualizacoes_conta CHECK (valor_novo = round(valor_anterior * (1 + pct / 100), 2)),
  CONSTRAINT bmg_ct_atualizacoes_comunicada CHECK (comunicada_em <= data_efeito),
  CONSTRAINT bmg_ct_atualizacoes_anulada CHECK ((anulada_em IS NULL) = (anulada_motivo IS NULL))
);
CREATE UNIQUE INDEX bmg_ct_atualizacoes_uma_por_data_uq ON public.bmg_contrato_atualizacoes (contrato_id, data_efeito)
  WHERE anulada_em IS NULL;
CREATE INDEX bmg_ct_atualizacoes_fk_idx ON public.bmg_contrato_atualizacoes (contrato_id, organization_id, edificio_id);
CREATE INDEX bmg_ct_atualizacoes_org_idx ON public.bmg_contrato_atualizacoes (organization_id);
COMMENT ON TABLE public.bmg_contrato_atualizacoes IS
  'BMG Fase 3: atualização anual (CCT, SMN ou IPC INE; nunca valor livre), comunicada por escrito. Só por bmg_atualizar_contrato.';

CREATE TABLE public.bmg_contrato_eventos (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL,
  edificio_id      uuid NOT NULL,
  contrato_id      uuid NOT NULL,
  tipo             text NOT NULL CHECK (tipo IN ('criado', 'editado', 'ativado', 'renovado', 'renovacao_automatica',
                                                 'denunciado', 'denuncia_retirada', 'terminado', 'atualizado',
                                                 'atualizacao_anulada')),
  em               timestamptz NOT NULL DEFAULT now(),
  texto            text NULL CHECK (texto IS NULL OR length(texto) <= 4000),
  dados            jsonb NULL,
  por              uuid NULL,
  por_nome         text NULL,
  demo             boolean NOT NULL DEFAULT false,
  CONSTRAINT bmg_ct_eventos_contrato_fkey FOREIGN KEY (contrato_id, organization_id, edificio_id)
    REFERENCES public.bmg_contratos(id, organization_id, edificio_id) ON DELETE CASCADE
);
CREATE INDEX bmg_ct_eventos_contrato_em_idx ON public.bmg_contrato_eventos (contrato_id, em DESC);
CREATE INDEX bmg_ct_eventos_fk_idx ON public.bmg_contrato_eventos (contrato_id, organization_id, edificio_id);
CREATE INDEX bmg_ct_eventos_org_idx ON public.bmg_contrato_eventos (organization_id);
COMMENT ON TABLE public.bmg_contrato_eventos IS 'BMG Fase 3: histórico do contrato (criação, renovações, denúncia, atualizações, fim).';

CREATE TRIGGER trg_bmg_contratos_updated_at BEFORE UPDATE ON public.bmg_contratos
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_bmg_contratos_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_contratos
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();
CREATE TRIGGER trg_bmg_ct_atualizacoes_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_contrato_atualizacoes
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();
CREATE TRIGGER trg_bmg_ct_eventos_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_contrato_eventos
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();

REVOKE ALL ON public.bmg_contratos, public.bmg_contrato_atualizacoes, public.bmg_contrato_eventos FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.bmg_contratos, public.bmg_contrato_atualizacoes, public.bmg_contrato_eventos TO authenticated;
GRANT ALL ON public.bmg_contratos, public.bmg_contrato_atualizacoes, public.bmg_contrato_eventos TO service_role;

-- ==============================================================================
-- 2. RLS (só leitura; escrita só por RPC). (SELECT …) = avaliado uma vez por consulta.
-- ==============================================================================
ALTER TABLE public.bmg_contratos             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_contrato_atualizacoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_contrato_eventos      ENABLE ROW LEVEL SECURITY;

CREATE POLICY bmg_contratos_ler ON public.bmg_contratos AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.contratos.ver'))
       OR edificio_id IN (SELECT public.bmg_edificios_dono_perm('bmg.faturacao.ver_grupo')));
CREATE POLICY bmg_ct_atualizacoes_ler ON public.bmg_contrato_atualizacoes AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.contratos.ver'))
       OR edificio_id IN (SELECT public.bmg_edificios_dono_perm('bmg.faturacao.ver_grupo')));
CREATE POLICY bmg_ct_eventos_ler ON public.bmg_contrato_eventos AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.contratos.ver'))
       OR edificio_id IN (SELECT public.bmg_edificios_dono_perm('bmg.faturacao.ver_grupo')));

-- ==============================================================================
-- 3. Auxiliares internas (sem EXECUTE para clientes)
-- ==============================================================================
-- «Hoje» em Lisboa (a base corre em UTC; à meia-noite em Portugal o dia muda antes).
CREATE FUNCTION public.bmg_hoje()
RETURNS date LANGUAGE sql STABLE SET search_path = ''
AS $function$
  SELECT (now() AT TIME ZONE 'Europe/Lisbon')::date
$function$;

-- Valor mensal em vigor numa data: última atualização não anulada com efeito até essa data; senão o valor inicial.
CREATE FUNCTION public.bmg_contrato_valor_em(p_contrato uuid, p_data date)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT coalesce(
    (SELECT a.valor_novo FROM public.bmg_contrato_atualizacoes a
      WHERE a.contrato_id = p_contrato AND a.anulada_em IS NULL AND a.data_efeito <= p_data
      ORDER BY a.data_efeito DESC LIMIT 1),
    (SELECT c.valor_mensal_inicial FROM public.bmg_contratos c WHERE c.id = p_contrato))
$function$;

-- Estado mostrado: «em_renovacao» = ativo a 60 dias ou menos da renovação (não se grava).
CREATE FUNCTION public.bmg_contrato_estado_vista(p_estado text, p_renovacao date)
RETURNS text LANGUAGE sql STABLE SET search_path = ''
AS $function$
  SELECT CASE WHEN p_estado = 'ativo' AND p_renovacao - public.bmg_hoje() BETWEEN 0 AND 60 THEN 'em_renovacao' ELSE p_estado END
$function$;

-- O serviço tem de condizer com a empresa: S1/S4 → BMGest (gestao_fm), S2 → BM24 (manutencao), S3 → BMClean (limpeza).
CREATE FUNCTION public.bmg_servico_da_empresa(p_codigo text, p_org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.org_perfil op
                  WHERE op.organization_id = p_org
                    AND op.tipo_negocio = CASE p_codigo WHEN 'S1' THEN 'gestao_fm' WHEN 'S4' THEN 'gestao_fm'
                                                        WHEN 'S2' THEN 'manutencao' WHEN 'S3' THEN 'limpeza' END)
$function$;

CREATE FUNCTION public.bmg_contrato_evento(p_contrato uuid, p_tipo text, p_texto text, p_dados jsonb DEFAULT NULL)
RETURNS void LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
  INSERT INTO public.bmg_contrato_eventos (organization_id, edificio_id, contrato_id, tipo, texto, dados, por, por_nome, demo)
  SELECT c.organization_id, c.edificio_id, c.id, p_tipo, left(p_texto, 4000), p_dados, auth.uid(),
         coalesce(public.bmg_nome_utilizador(), 'Sistema'), c.demo
    FROM public.bmg_contratos c WHERE c.id = p_contrato
$function$;

-- Forma única de um contrato nas leituras. p_editar = organizações onde a sessão tem bmg.contratos.editar (comparadas com a
-- DONA do edifício).
CREATE FUNCTION public.bmg_contrato_json(p_id uuid, p_editar uuid[])
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT jsonb_build_object(
    'id', c.id, 'numero', c.numero, 'edificio_id', c.edificio_id, 'edificio_nome', e.nome,
    'organization_id', c.organization_id, 'empresa', public.bmg_nome_curto(c.organization_id),
    'servico_codigo', c.servico_codigo, 'servico_nome', c.servico_nome, 'service_id', c.service_id,
    'valor_mensal_inicial', c.valor_mensal_inicial,
    'valor_mensal', public.bmg_contrato_valor_em(c.id, public.bmg_hoje()),
    'periodicidade', c.periodicidade, 'inicio', c.inicio, 'duracao_meses', c.duracao_meses,
    'renovacao', c.renovacao, 'dias_para_renovacao', c.renovacao - public.bmg_hoje(),
    'renovacao_automatica', c.renovacao_automatica, 'aviso_denuncia_dias', c.aviso_denuncia_dias,
    'denuncia_ate', c.denuncia_ate, 'dias_para_denuncia', c.denuncia_ate - public.bmg_hoje(),
    'sla_urgente_h', c.sla_urgente_h, 'sla_normal_h', c.sla_normal_h, 'consumiveis_modo', c.consumiveis_modo,
    'atualizacao_indice', c.atualizacao_indice, 'atualizacao_pct_prevista', c.atualizacao_pct_prevista,
    'estado', c.estado, 'estado_vista', public.bmg_contrato_estado_vista(c.estado, c.renovacao),
    'ativado_em', c.ativado_em, 'denunciado_em', c.denunciado_em, 'denuncia_por', c.denuncia_por,
    'denuncia_motivo', c.denuncia_motivo, 'fim_em', c.fim_em, 'terminado_motivo', c.terminado_motivo,
    'origem', c.origem, 'oportunidade_id', c.oportunidade_id, 'notas', c.notas,
    'ultima_atualizacao', (SELECT jsonb_build_object('data_efeito', a.data_efeito, 'indice', a.indice, 'pct', a.pct,
                                                     'valor_anterior', a.valor_anterior, 'valor_novo', a.valor_novo)
                             FROM public.bmg_contrato_atualizacoes a
                            WHERE a.contrato_id = c.id AND a.anulada_em IS NULL ORDER BY a.data_efeito DESC LIMIT 1),
    'pode_editar', e.organization_id = ANY (p_editar) AND c.estado <> 'terminado')
  FROM public.bmg_contratos c
  JOIN public.bmg_edificios e ON e.id = c.edificio_id
  WHERE c.id = p_id
$function$;

-- GANCHO F2 (bmg_converter_ganha) e caminho único de criação. NÃO verifica permissões: quem chama já verificou
-- (bmg_guardar_contrato: bmg.contratos.editar na dona; a F2: a sua própria permissão, dentro da sua transação).
CREATE FUNCTION public.bmg_contrato_criar(p_dados jsonb, p_origem text DEFAULT 'manual', p_oportunidade uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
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
    RAISE EXCEPTION 'BMG007: O serviço não corresponde à empresa (S1/S4 BMGest, S2 BM24, S3 BMClean).' USING ERRCODE = '23514';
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

-- Avenças ainda por faturar depois do fim do contrato ficam anuladas (as faturadas nunca se tocam).
CREATE FUNCTION public.bmg_contrato_anular_avencas_depois(p_contrato uuid, p_fim date)
RETURNS integer LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_n integer;
BEGIN
  UPDATE public.bmg_avencas a SET estado = 'anulada', anulada_em = now(), anulada_motivo = 'Contrato terminado'
   WHERE a.contrato_id = p_contrato AND a.estado = 'por_faturar' AND a.mes > p_fim;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$function$;

-- Rotina: renovação automática e fim dos contratos. p_contrato NULL = todos (cron diário, 20270162020000). Sem sessão.
CREATE FUNCTION public.bmg_rotina_contratos(p_contrato uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  c record;
  v_hoje date := public.bmg_hoje();
  v_ren date;
  v_k integer;
  v_n integer := 0;
BEGIN
  FOR c IN SELECT * FROM public.bmg_contratos x
            WHERE x.estado IN ('ativo', 'denunciado') AND (p_contrato IS NULL OR x.id = p_contrato)
              AND (x.renovacao <= v_hoje OR (x.fim_em IS NOT NULL AND x.fim_em < v_hoje))
            ORDER BY x.id
            FOR UPDATE SKIP LOCKED LOOP
    IF c.fim_em IS NOT NULL AND c.fim_em < v_hoje THEN
      UPDATE public.bmg_contratos SET estado = 'terminado', terminado_motivo = coalesce(terminado_motivo, 'Denúncia'),
             updated_by = auth.uid() WHERE id = c.id;
      PERFORM public.bmg_contrato_evento(c.id, 'terminado', 'Contrato terminado a ' || to_char(c.fim_em, 'DD/MM/YYYY') || ' (denúncia)');
      PERFORM public.bmg_contrato_anular_avencas_depois(c.id, c.fim_em);
      v_n := v_n + 1;
    ELSIF c.estado = 'ativo' AND NOT c.renovacao_automatica THEN
      UPDATE public.bmg_contratos SET estado = 'terminado', fim_em = c.renovacao - 1,
             terminado_motivo = 'Fim do prazo, sem renovação automática', updated_by = auth.uid() WHERE id = c.id;
      PERFORM public.bmg_contrato_evento(c.id, 'terminado', 'Fim do prazo sem renovação automática');
      PERFORM public.bmg_contrato_anular_avencas_depois(c.id, c.renovacao - 1);
      v_n := v_n + 1;
    ELSE
      v_ren := c.renovacao; v_k := 0;
      WHILE v_ren <= v_hoje AND (c.fim_em IS NULL OR v_ren <= c.fim_em) AND v_k < 20 LOOP
        v_ren := (v_ren + make_interval(months => c.duracao_meses))::date;
        v_k := v_k + 1;
      END LOOP;
      IF v_k > 0 THEN
        UPDATE public.bmg_contratos SET renovacao = v_ren, updated_by = auth.uid() WHERE id = c.id;
        PERFORM public.bmg_contrato_evento(c.id, 'renovacao_automatica',
          'Renovado automaticamente até ' || to_char(v_ren, 'DD/MM/YYYY'),
          jsonb_build_object('de', c.renovacao, 'para', v_ren, 'ciclos', v_k));
        v_n := v_n + 1;
      END IF;
    END IF;
  END LOOP;
  RETURN v_n;
END;
$function$;

-- ==============================================================================
-- 4. RPC de escrita (todas: bmg.contratos.editar na DONA do edifício)
-- ==============================================================================
-- Criar (sem id) ou alterar (com id). Em vigor e com avenças: valor/início/duração/renovação só mudam pela atualização anual
-- ou pela renovação; empresa, edifício e serviço nunca mudam (termina-se e cria-se outro).
CREATE FUNCTION public.bmg_guardar_contrato(p_dados jsonb)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_ed public.bmg_edificios%ROWTYPE;
  c public.bmg_contratos%ROWTYPE;
  v_tem_avencas boolean;
  v_inicio date; v_dur smallint; v_ren date;
  v_c text;
BEGIN
  IF jsonb_typeof(p) <> 'object' THEN RAISE EXCEPTION 'BMG005: p_dados tem de ser um objeto.' USING ERRCODE = '22023'; END IF;

  IF v_id IS NULL THEN
    SELECT * INTO v_ed FROM public.bmg_edificios WHERE id = nullif(p ->> 'edificio_id', '')::uuid AND deleted_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002'; END IF;
    PERFORM public.bmg_exigir('bmg.contratos.editar', v_ed.organization_id, 'criar contratos');
    IF NOT EXISTS (SELECT 1 FROM public.org_perfil op WHERE op.organization_id = v_ed.organization_id AND op.tipo_negocio = 'gestao_fm') THEN
      RAISE EXCEPTION 'BMG007: Os contratos são geridos pela BMGest.' USING ERRCODE = '23514';
    END IF;
    RETURN public.bmg_contrato_criar(p, 'manual', NULL);
  END IF;

  SELECT * INTO c FROM public.bmg_contratos WHERE id = v_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Contrato não encontrado.' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO v_ed FROM public.bmg_edificios WHERE id = c.edificio_id;
  PERFORM public.bmg_exigir('bmg.contratos.editar', v_ed.organization_id, 'editar contratos');
  IF c.estado = 'terminado' THEN RAISE EXCEPTION 'BMG030: Um contrato terminado já não se altera.' USING ERRCODE = '23514'; END IF;
  IF p ?| ARRAY['organization_id', 'edificio_id', 'servico_codigo', 'estado', 'numero', 'fim_em', 'denunciado_em',
                'denuncia_por', 'ativado_em', 'origem', 'oportunidade_id'] THEN
    RAISE EXCEPTION 'BMG005: empresa, edifício, serviço, estado e datas de fim não se alteram aqui (use as ações do contrato).'
      USING ERRCODE = '22023';
  END IF;
  v_tem_avencas := EXISTS (SELECT 1 FROM public.bmg_avencas a WHERE a.contrato_id = c.id AND a.estado <> 'anulada');
  IF c.estado <> 'proposta' AND v_tem_avencas
     AND p ?| ARRAY['valor_mensal_inicial', 'inicio', 'duracao_meses', 'renovacao'] THEN
    RAISE EXCEPTION 'BMG032: Num contrato em vigor e já faturado, o valor muda pela atualização anual e as datas pela renovação.'
      USING ERRCODE = '23514';
  END IF;
  IF p ? 'service_id' AND nullif(p ->> 'service_id', '') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.services s WHERE s.id = (p ->> 'service_id')::uuid AND s.organization_id = c.organization_id
                        AND s.deleted_at IS NULL AND s.is_deleted IS NOT TRUE) THEN
    RAISE EXCEPTION 'BMG004: Serviço do catálogo não encontrado nesta empresa.' USING ERRCODE = 'P0002';
  END IF;
  IF p ? 'servico_nome' AND nullif(btrim(p ->> 'servico_nome'), '') IS NULL THEN
    RAISE EXCEPTION 'BMG005: servico_nome é obrigatório.' USING ERRCODE = '22023';
  END IF;

  v_inicio := CASE WHEN p ? 'inicio' THEN (p ->> 'inicio')::date ELSE c.inicio END;
  v_dur    := CASE WHEN p ? 'duracao_meses' THEN (p ->> 'duracao_meses')::smallint ELSE c.duracao_meses END;
  v_ren    := CASE WHEN nullif(p ->> 'renovacao', '') IS NOT NULL THEN (p ->> 'renovacao')::date
                   WHEN p ?| ARRAY['inicio', 'duracao_meses'] THEN (v_inicio + make_interval(months => v_dur))::date
                   ELSE c.renovacao END;

  UPDATE public.bmg_contratos x SET
    servico_nome             = CASE WHEN p ? 'servico_nome' THEN btrim(p ->> 'servico_nome') ELSE x.servico_nome END,
    service_id               = CASE WHEN p ? 'service_id' THEN nullif(p ->> 'service_id', '')::uuid ELSE x.service_id END,
    valor_mensal_inicial     = CASE WHEN p ? 'valor_mensal_inicial' THEN coalesce((p ->> 'valor_mensal_inicial')::numeric, 0)
                                    ELSE x.valor_mensal_inicial END,
    periodicidade            = CASE WHEN p ? 'periodicidade' THEN coalesce(nullif(p ->> 'periodicidade', ''), 'mensal') ELSE x.periodicidade END,
    inicio                   = v_inicio,
    duracao_meses            = v_dur,
    renovacao                = v_ren,
    renovacao_automatica     = CASE WHEN p ? 'renovacao_automatica' THEN coalesce((p ->> 'renovacao_automatica')::boolean, true)
                                    ELSE x.renovacao_automatica END,
    aviso_denuncia_dias      = CASE WHEN p ? 'aviso_denuncia_dias' THEN coalesce(nullif(p ->> 'aviso_denuncia_dias', '')::smallint, 60)
                                    ELSE x.aviso_denuncia_dias END,
    sla_urgente_h            = CASE WHEN p ? 'sla_urgente_h' THEN nullif(p ->> 'sla_urgente_h', '')::smallint ELSE x.sla_urgente_h END,
    sla_normal_h             = CASE WHEN p ? 'sla_normal_h' THEN nullif(p ->> 'sla_normal_h', '')::smallint ELSE x.sla_normal_h END,
    consumiveis_modo         = CASE WHEN p ? 'consumiveis_modo' THEN coalesce(nullif(p ->> 'consumiveis_modo', ''), 'incluido') ELSE x.consumiveis_modo END,
    atualizacao_indice       = CASE WHEN p ? 'atualizacao_indice' THEN coalesce(nullif(p ->> 'atualizacao_indice', ''), 'ipc_ine') ELSE x.atualizacao_indice END,
    atualizacao_pct_prevista = CASE WHEN p ? 'atualizacao_pct_prevista' THEN nullif(p ->> 'atualizacao_pct_prevista', '')::numeric
                                    ELSE x.atualizacao_pct_prevista END,
    notas                    = CASE WHEN p ? 'notas' THEN nullif(p ->> 'notas', '') ELSE x.notas END,
    updated_by               = auth.uid()
  WHERE x.id = v_id;
  PERFORM public.bmg_contrato_evento(v_id, 'editado', 'Contrato alterado',
    jsonb_build_object('campos', (SELECT jsonb_agg(k) FROM jsonb_object_keys(p) k WHERE k <> 'id')));
  RETURN v_id;
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22007', '22008', '22001', '23503', '23505') THEN
    RAISE;
  END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
  RETURN NULL;
END;
$function$;

-- Proposta → ativo (o cliente assinou). Choca com outro contrato em vigor do mesmo serviço → BMG009.
CREATE FUNCTION public.bmg_ativar_contrato(p_id uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  c public.bmg_contratos%ROWTYPE;
  v_dona uuid;
  v_c text;
BEGIN
  SELECT * INTO c FROM public.bmg_contratos WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Contrato não encontrado.' USING ERRCODE = 'P0002'; END IF;
  SELECT organization_id INTO v_dona FROM public.bmg_edificios WHERE id = c.edificio_id;
  PERFORM public.bmg_exigir('bmg.contratos.editar', v_dona, 'ativar contratos');
  IF c.estado <> 'proposta' THEN RAISE EXCEPTION 'BMG031: Só uma proposta passa a ativo.' USING ERRCODE = '23514'; END IF;
  IF c.renovacao <= public.bmg_hoje() THEN
    RAISE EXCEPTION 'BMG005: a data de renovação já passou; corrija o início/duração antes de ativar.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.bmg_contratos SET estado = 'ativo', ativado_em = public.bmg_hoje(), updated_by = auth.uid() WHERE id = p_id;
  PERFORM public.bmg_contrato_evento(p_id, 'ativado', 'Contrato ativo');
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23505') THEN RAISE; END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
END;
$function$;

-- Renovação manual (contratos sem renovação automática, ou para formalizar antes da data): mais um ciclo.
CREATE FUNCTION public.bmg_renovar_contrato(p_id uuid, p_nota text DEFAULT NULL)
RETURNS date LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  c public.bmg_contratos%ROWTYPE;
  v_dona uuid;
  v_ren date;
BEGIN
  SELECT * INTO c FROM public.bmg_contratos WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Contrato não encontrado.' USING ERRCODE = 'P0002'; END IF;
  SELECT organization_id INTO v_dona FROM public.bmg_edificios WHERE id = c.edificio_id;
  PERFORM public.bmg_exigir('bmg.contratos.editar', v_dona, 'renovar contratos');
  IF c.estado <> 'ativo' THEN
    RAISE EXCEPTION 'BMG031: Só um contrato ativo se renova (denunciado: retire primeiro a denúncia).' USING ERRCODE = '23514';
  END IF;
  IF c.renovacao - public.bmg_hoje() > 120 THEN
    RAISE EXCEPTION 'BMG033: A renovação só se faz nos 120 dias antes da data de renovação (%).', to_char(c.renovacao, 'DD/MM/YYYY')
      USING ERRCODE = '23514';
  END IF;
  v_ren := (c.renovacao + make_interval(months => c.duracao_meses))::date;
  UPDATE public.bmg_contratos SET renovacao = v_ren, updated_by = auth.uid() WHERE id = p_id;
  PERFORM public.bmg_contrato_evento(p_id, 'renovado', coalesce(nullif(btrim(p_nota), ''), 'Contrato renovado'),
    jsonb_build_object('de', c.renovacao, 'para', v_ren));
  RETURN v_ren;
END;
$function$;

-- Denúncia por escrito (cliente ou BMG). Dentro do prazo → termina na véspera da renovação; fora → renova mais um ciclo.
CREATE FUNCTION public.bmg_denunciar_contrato(p_id uuid, p_comunicada_em date, p_por text, p_motivo text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  c public.bmg_contratos%ROWTYPE;
  v_dona uuid;
  v_dentro boolean;
  v_fim date;
BEGIN
  SELECT * INTO c FROM public.bmg_contratos WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Contrato não encontrado.' USING ERRCODE = 'P0002'; END IF;
  SELECT organization_id INTO v_dona FROM public.bmg_edificios WHERE id = c.edificio_id;
  PERFORM public.bmg_exigir('bmg.contratos.editar', v_dona, 'denunciar contratos');
  IF c.estado <> 'ativo' THEN RAISE EXCEPTION 'BMG031: Só um contrato ativo pode ser denunciado.' USING ERRCODE = '23514'; END IF;
  IF p_por IS NULL OR p_por NOT IN ('cliente', 'bmg') THEN
    RAISE EXCEPTION 'BMG005: quem denuncia tem de ser cliente ou bmg.' USING ERRCODE = '22023';
  END IF;
  IF p_comunicada_em IS NULL OR p_comunicada_em > public.bmg_hoje() OR p_comunicada_em < c.inicio THEN
    RAISE EXCEPTION 'BMG034: A data da comunicação escrita é obrigatória, não pode ser futura nem anterior ao início.' USING ERRCODE = '22023';
  END IF;
  v_dentro := NOT c.renovacao_automatica OR p_comunicada_em <= c.denuncia_ate;
  v_fim := CASE WHEN v_dentro THEN c.renovacao - 1
                ELSE ((c.renovacao + make_interval(months => c.duracao_meses))::date - 1) END;
  UPDATE public.bmg_contratos SET estado = 'denunciado', denunciado_em = p_comunicada_em, denuncia_por = p_por,
         denuncia_motivo = nullif(btrim(p_motivo), ''), fim_em = v_fim, updated_by = auth.uid()
   WHERE id = p_id;
  PERFORM public.bmg_contrato_evento(p_id, 'denunciado',
    CASE WHEN v_dentro THEN 'Denunciado dentro do prazo; termina a ' ELSE 'Denunciado fora do prazo: renova mais um ciclo e termina a ' END
      || to_char(v_fim, 'DD/MM/YYYY'),
    jsonb_build_object('comunicada_em', p_comunicada_em, 'por', p_por, 'dentro_do_prazo', v_dentro, 'fim_em', v_fim));
  PERFORM public.bmg_contrato_anular_avencas_depois(p_id, v_fim);
  RETURN jsonb_build_object('fim_em', v_fim, 'dentro_do_prazo', v_dentro, 'denuncia_ate', c.denuncia_ate);
END;
$function$;

-- O cliente voltou atrás: denunciado (ainda em vigor) → ativo.
CREATE FUNCTION public.bmg_retirar_denuncia(p_id uuid, p_nota text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  c public.bmg_contratos%ROWTYPE;
  v_dona uuid;
BEGIN
  SELECT * INTO c FROM public.bmg_contratos WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Contrato não encontrado.' USING ERRCODE = 'P0002'; END IF;
  SELECT organization_id INTO v_dona FROM public.bmg_edificios WHERE id = c.edificio_id;
  PERFORM public.bmg_exigir('bmg.contratos.editar', v_dona, 'retirar denúncias');
  IF c.estado <> 'denunciado' OR c.fim_em < public.bmg_hoje() THEN
    RAISE EXCEPTION 'BMG031: Só se retira a denúncia de um contrato denunciado que ainda está em vigor.' USING ERRCODE = '23514';
  END IF;
  UPDATE public.bmg_contratos SET estado = 'ativo', fim_em = NULL, denunciado_em = NULL, denuncia_por = NULL,
         denuncia_motivo = NULL, updated_by = auth.uid()
   WHERE id = p_id;
  PERFORM public.bmg_contrato_evento(p_id, 'denuncia_retirada', coalesce(nullif(btrim(p_nota), ''), 'Denúncia retirada'),
    jsonb_build_object('denunciado_em', c.denunciado_em, 'por', c.denuncia_por, 'fim_em', c.fim_em));
END;
$function$;

-- Terminar já (proposta recusada, ou revogação por acordo com efeito até hoje). Fim futuro = denúncia.
CREATE FUNCTION public.bmg_terminar_contrato(p_id uuid, p_fim_em date, p_motivo text)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  c public.bmg_contratos%ROWTYPE;
  v_dona uuid;
  v_fim date := coalesce(p_fim_em, public.bmg_hoje());
BEGIN
  SELECT * INTO c FROM public.bmg_contratos WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Contrato não encontrado.' USING ERRCODE = 'P0002'; END IF;
  SELECT organization_id INTO v_dona FROM public.bmg_edificios WHERE id = c.edificio_id;
  PERFORM public.bmg_exigir('bmg.contratos.editar', v_dona, 'terminar contratos');
  IF c.estado = 'terminado' THEN RAISE EXCEPTION 'BMG030: Um contrato terminado já não se altera.' USING ERRCODE = '23514'; END IF;
  IF nullif(btrim(p_motivo), '') IS NULL THEN RAISE EXCEPTION 'BMG005: o motivo é obrigatório.' USING ERRCODE = '22023'; END IF;
  IF v_fim > public.bmg_hoje() THEN
    RAISE EXCEPTION 'BMG034: Para terminar numa data futura use a denúncia.' USING ERRCODE = '22023';
  END IF;
  IF c.estado <> 'proposta' AND v_fim < c.inicio - 1 THEN
    RAISE EXCEPTION 'BMG034: O fim não pode ser anterior ao início do contrato.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.bmg_contratos SET estado = 'terminado', fim_em = v_fim, terminado_motivo = btrim(p_motivo), updated_by = auth.uid()
   WHERE id = p_id;
  PERFORM public.bmg_contrato_evento(p_id, 'terminado', 'Contrato terminado: ' || btrim(p_motivo),
    jsonb_build_object('fim_em', v_fim, 'estado_anterior', c.estado));
  PERFORM public.bmg_contrato_anular_avencas_depois(p_id, v_fim);
END;
$function$;

-- Atualização anual: só por índice (CCT, SMN, IPC INE), comunicada por escrito, uma por 12 meses, sem efeito retroativo sobre
-- avenças já faturadas. As avenças ainda por faturar desse mês em diante são recalculadas.
CREATE FUNCTION public.bmg_atualizar_contrato(p_id uuid, p_indice text, p_pct numeric, p_data_efeito date, p_comunicada_em date,
                                              p_comunicada_ref text DEFAULT NULL, p_nota text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  c public.bmg_contratos%ROWTYPE;
  v_dona uuid;
  v_ant numeric(12,2);
  v_novo numeric(12,2);
  v_mes date;
  v_c text;
BEGIN
  SELECT * INTO c FROM public.bmg_contratos WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Contrato não encontrado.' USING ERRCODE = 'P0002'; END IF;
  SELECT organization_id INTO v_dona FROM public.bmg_edificios WHERE id = c.edificio_id;
  PERFORM public.bmg_exigir('bmg.contratos.editar', v_dona, 'atualizar contratos');
  IF c.estado NOT IN ('ativo', 'denunciado') THEN
    RAISE EXCEPTION 'BMG031: Só um contrato em vigor é atualizado.' USING ERRCODE = '23514';
  END IF;
  IF p_indice IS NULL OR p_indice NOT IN ('cct', 'smn', 'ipc_ine') THEN
    RAISE EXCEPTION 'BMG005: o índice tem de ser CCT, SMN ou IPC INE (nunca um valor livre).' USING ERRCODE = '22023';
  END IF;
  IF p_pct IS NULL OR p_data_efeito IS NULL OR p_comunicada_em IS NULL THEN
    RAISE EXCEPTION 'BMG005: percentagem, data de efeito e data da comunicação escrita são obrigatórias.' USING ERRCODE = '22023';
  END IF;
  IF p_data_efeito <= c.inicio OR (c.fim_em IS NOT NULL AND p_data_efeito > c.fim_em) THEN
    RAISE EXCEPTION 'BMG005: a data de efeito tem de cair dentro da vigência do contrato.' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_contrato_atualizacoes a
              WHERE a.contrato_id = p_id AND a.anulada_em IS NULL
                AND (a.data_efeito >= p_data_efeito
                     OR a.data_efeito > (p_data_efeito - make_interval(months => 12))::date)) THEN
    RAISE EXCEPTION 'BMG035: Só há uma atualização por cada 12 meses, e nunca antes de uma já registada.' USING ERRCODE = '23514';
  END IF;
  v_mes := date_trunc('month', p_data_efeito)::date;
  IF EXISTS (SELECT 1 FROM public.bmg_avencas a WHERE a.contrato_id = p_id AND a.estado = 'faturada' AND a.mes >= v_mes) THEN
    RAISE EXCEPTION 'BMG036: Já há avenças faturadas a partir de %: a atualização não pode ter efeito retroativo.',
      to_char(v_mes, 'MM/YYYY') USING ERRCODE = '23514';
  END IF;
  v_ant := public.bmg_contrato_valor_em(p_id, p_data_efeito - 1);
  v_novo := round(v_ant * (1 + p_pct / 100), 2);
  INSERT INTO public.bmg_contrato_atualizacoes (organization_id, edificio_id, contrato_id, data_efeito, indice, pct,
                                                valor_anterior, valor_novo, comunicada_em, comunicada_ref, nota, por, por_nome, demo)
  VALUES (c.organization_id, c.edificio_id, p_id, p_data_efeito, p_indice, p_pct, v_ant, v_novo, p_comunicada_em,
          nullif(btrim(p_comunicada_ref), ''), nullif(btrim(p_nota), ''), auth.uid(), public.bmg_nome_utilizador(), c.demo);
  -- avenças por faturar desse mês em diante passam ao valor novo
  UPDATE public.bmg_avencas a SET valor_mensal = public.bmg_contrato_valor_em(p_id, a.mes),
         valor = round(public.bmg_contrato_valor_em(p_id, a.mes) * a.meses, 2)
   WHERE a.contrato_id = p_id AND a.estado = 'por_faturar' AND a.mes >= v_mes;
  PERFORM public.bmg_contrato_evento(p_id, 'atualizado',
    'Atualização ' || upper(replace(p_indice, '_', ' ')) || ' de ' || p_pct || ' % a partir de ' || to_char(p_data_efeito, 'DD/MM/YYYY'),
    jsonb_build_object('indice', p_indice, 'pct', p_pct, 'valor_anterior', v_ant, 'valor_novo', v_novo,
                       'data_efeito', p_data_efeito, 'comunicada_em', p_comunicada_em));
  RETURN jsonb_build_object('valor_anterior', v_ant, 'valor_novo', v_novo, 'data_efeito', p_data_efeito);
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22007', '22008', '22001', '23503', '23505') THEN
    RAISE;
  END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
  RETURN NULL;
END;
$function$;

-- Anular uma atualização registada por engano (só se nenhuma avença desse mês em diante foi faturada).
CREATE FUNCTION public.bmg_anular_atualizacao(p_id uuid, p_motivo text)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  a public.bmg_contrato_atualizacoes%ROWTYPE;
  v_dona uuid;
BEGIN
  SELECT * INTO a FROM public.bmg_contrato_atualizacoes WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR a.anulada_em IS NOT NULL THEN RAISE EXCEPTION 'BMG004: Atualização não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM 1 FROM public.bmg_contratos WHERE id = a.contrato_id FOR UPDATE;
  SELECT e.organization_id INTO v_dona FROM public.bmg_edificios e WHERE e.id = a.edificio_id;
  PERFORM public.bmg_exigir('bmg.contratos.editar', v_dona, 'anular atualizações');
  IF nullif(btrim(p_motivo), '') IS NULL THEN RAISE EXCEPTION 'BMG005: o motivo é obrigatório.' USING ERRCODE = '22023'; END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_avencas v WHERE v.contrato_id = a.contrato_id AND v.estado = 'faturada'
                AND v.mes >= date_trunc('month', a.data_efeito)::date) THEN
    RAISE EXCEPTION 'BMG036: Já há avenças faturadas com este valor: não se anula.' USING ERRCODE = '23514';
  END IF;
  UPDATE public.bmg_contrato_atualizacoes SET anulada_em = now(), anulada_motivo = btrim(p_motivo) WHERE id = p_id;
  UPDATE public.bmg_avencas v SET valor_mensal = public.bmg_contrato_valor_em(a.contrato_id, v.mes),
         valor = round(public.bmg_contrato_valor_em(a.contrato_id, v.mes) * v.meses, 2)
   WHERE v.contrato_id = a.contrato_id AND v.estado = 'por_faturar' AND v.mes >= date_trunc('month', a.data_efeito)::date;
  PERFORM public.bmg_contrato_evento(a.contrato_id, 'atualizacao_anulada', 'Atualização anulada: ' || btrim(p_motivo),
    jsonb_build_object('atualizacao_id', p_id, 'data_efeito', a.data_efeito, 'pct', a.pct));
END;
$function$;

-- ==============================================================================
-- 5. RPC de leitura
-- ==============================================================================
-- Lista + KPI da página Contratos (e separador Contratos da ficha, com filtro edificio_id). p_org = empresa ativa.
-- Vê: bmg.contratos.ver na empresa do contrato (dentro do âmbito de p_org) OU bmg.faturacao.ver_grupo na dona do edifício.
-- Filtros: estado ∈ vigentes (omissão: proposta, ativo, em_renovacao, denunciado) | proposta | ativo | em_renovacao |
--          denunciado | terminado | todos; edificio_id; empresa_org_id; pesquisa (edifício, serviço, número).
CREATE FUNCTION public.bmg_ler_contratos(p_org uuid, p_filtros jsonb DEFAULT '{}'::jsonb, p_limite integer DEFAULT 50,
                                         p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  f jsonb := coalesce(p_filtros, '{}'::jsonb);
  v_lim integer := least(greatest(coalesce(p_limite, 50), 1), 200);
  v_off integer := greatest(coalesce(p_offset, 0), 0);
  v_estado text := coalesce(nullif(f ->> 'estado', ''), 'vigentes');
  v_ed uuid := nullif(f ->> 'edificio_id', '')::uuid;
  v_emp uuid := nullif(f ->> 'empresa_org_id', '')::uuid;
  v_q text := nullif(btrim(f ->> 'pesquisa'), '');
  v_hoje date := public.bmg_hoje();
  v_amb uuid[]; v_amb_grupo uuid[]; v_editar uuid[];
  v_total integer; v_kpis jsonb; v_itens jsonb; v_renov jsonb;
  v_vazio jsonb;
BEGIN
  v_vazio := jsonb_build_object('total', 0, 'limite', v_lim, 'offset', v_off, 'pode_criar', false,
               'kpis', jsonb_build_object('ativos', 0, 'valor_mensal', 0, 'renovacoes_60d', 0, 'valor_anual', 0,
                                          'denuncias_15d', 0, 'propostas', 0),
               'renovacoes', '[]'::jsonb, 'itens', '[]'::jsonb);
  IF auth.uid() IS NULL OR p_org IS NULL THEN RETURN v_vazio; END IF;
  IF v_estado NOT IN ('vigentes', 'proposta', 'ativo', 'em_renovacao', 'denunciado', 'terminado', 'todos') THEN
    RAISE EXCEPTION 'BMG005: filtro de estado inválido.' USING ERRCODE = '22023';
  END IF;
  v_amb := ARRAY(SELECT a FROM public.bmg_orgs_ambito(p_org) a WHERE a IN (SELECT public.bmg_orgs_com_perm('bmg.contratos.ver')));
  v_amb_grupo := ARRAY(SELECT a FROM public.bmg_orgs_ambito(p_org) a WHERE a IN (SELECT public.bmg_orgs_com_perm('bmg.faturacao.ver_grupo')));
  IF cardinality(v_amb) = 0 AND cardinality(v_amb_grupo) = 0 THEN RETURN v_vazio; END IF;
  v_editar := ARRAY(SELECT x FROM public.bmg_orgs_com_perm('bmg.contratos.editar') x
                     WHERE public.org_modulo_ativo(x, 'bmg_edificios')
                       AND EXISTS (SELECT 1 FROM public.org_perfil op WHERE op.organization_id = x AND op.tipo_negocio = 'gestao_fm'));

  WITH base AS (
    SELECT c.id, c.estado, c.renovacao, c.denuncia_ate, c.numero, c.servico_nome, c.organization_id, e.nome AS ed_nome,
           public.bmg_contrato_estado_vista(c.estado, c.renovacao) AS vista,
           public.bmg_contrato_valor_em(c.id, v_hoje) AS valor
      FROM public.bmg_contratos c JOIN public.bmg_edificios e ON e.id = c.edificio_id
     WHERE (c.organization_id = ANY (v_amb) OR e.organization_id = ANY (v_amb_grupo))
       AND (v_ed IS NULL OR c.edificio_id = v_ed)
       AND (v_emp IS NULL OR c.organization_id = v_emp)
  ), filtrada AS (
    SELECT * FROM base t
     WHERE (CASE v_estado WHEN 'vigentes' THEN t.estado <> 'terminado' WHEN 'todos' THEN true ELSE t.vista = v_estado END)
       AND (v_q IS NULL OR t.ed_nome ILIKE '%' || v_q || '%' OR t.servico_nome ILIKE '%' || v_q || '%' OR t.numero ILIKE '%' || v_q || '%')
  ), pagina AS (
    SELECT * FROM filtrada ORDER BY ed_nome, servico_nome, id LIMIT v_lim OFFSET v_off
  )
  SELECT
    (SELECT jsonb_build_object(
       'ativos', count(*) FILTER (WHERE estado = 'ativo'),
       'valor_mensal', coalesce(sum(valor) FILTER (WHERE estado = 'ativo'), 0),
       'valor_anual', coalesce(sum(valor) FILTER (WHERE estado = 'ativo'), 0) * 12,
       'renovacoes_60d', count(*) FILTER (WHERE estado = 'ativo' AND renovacao - v_hoje BETWEEN 0 AND 60),
       'denuncias_15d', count(*) FILTER (WHERE estado = 'ativo' AND denuncia_ate - v_hoje BETWEEN 0 AND 15),
       'denunciados', count(*) FILTER (WHERE estado = 'denunciado'),
       'propostas', count(*) FILTER (WHERE estado = 'proposta')) FROM base),
    (SELECT coalesce(jsonb_agg(jsonb_build_object('id', b.id, 'edificio_nome', b.ed_nome, 'empresa', public.bmg_nome_curto(b.organization_id),
                                                  'servico_nome', b.servico_nome, 'renovacao', b.renovacao,
                                                  'dias', b.renovacao - v_hoje, 'denuncia_ate', b.denuncia_ate, 'valor_mensal', b.valor,
                                                  'valor_atualizado', round(b.valor * (1 + coalesce(c.atualizacao_pct_prevista, 0) / 100), 2),
                                                  'atualizacao_pct_prevista', c.atualizacao_pct_prevista)
                               ORDER BY b.renovacao, b.id), '[]'::jsonb)
       FROM base b JOIN public.bmg_contratos c ON c.id = b.id
      WHERE b.estado = 'ativo' AND b.renovacao - v_hoje BETWEEN 0 AND 60),
    (SELECT count(*) FROM filtrada),
    (SELECT coalesce(jsonb_agg(public.bmg_contrato_json(t.id, v_editar) ORDER BY t.ed_nome, t.servico_nome, t.id), '[]'::jsonb) FROM pagina t)
    INTO v_kpis, v_renov, v_total, v_itens;

  RETURN jsonb_build_object('total', v_total, 'limite', v_lim, 'offset', v_off, 'kpis', v_kpis, 'renovacoes', v_renov,
                            'itens', v_itens,
                            'pode_criar', EXISTS (SELECT 1 FROM public.bmg_orgs_ambito(p_org) a WHERE a = ANY (v_editar)));
END;
$function$;

-- Ficha de um contrato: dados, atualizações, eventos (últimos 100) e avenças (últimas 24).
CREATE FUNCTION public.bmg_ler_contrato(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  c public.bmg_contratos%ROWTYPE;
  v_dona uuid;
  v_editar uuid[];
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  SELECT * INTO c FROM public.bmg_contratos WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Contrato não encontrado.' USING ERRCODE = 'P0002'; END IF;
  SELECT organization_id INTO v_dona FROM public.bmg_edificios WHERE id = c.edificio_id;
  IF NOT (public.bmg_pode('bmg.contratos.ver', c.organization_id) OR public.bmg_pode('bmg.faturacao.ver_grupo', v_dona)) THEN
    RAISE EXCEPTION 'BMG004: Contrato não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  v_editar := ARRAY(SELECT x FROM public.bmg_orgs_com_perm('bmg.contratos.editar') x WHERE public.org_modulo_ativo(x, 'bmg_edificios'));
  RETURN public.bmg_contrato_json(p_id, v_editar) || jsonb_build_object(
    'atualizacoes', coalesce((SELECT jsonb_agg(jsonb_build_object('id', a.id, 'data_efeito', a.data_efeito, 'indice', a.indice,
                                       'pct', a.pct, 'valor_anterior', a.valor_anterior, 'valor_novo', a.valor_novo,
                                       'comunicada_em', a.comunicada_em, 'comunicada_ref', a.comunicada_ref, 'nota', a.nota,
                                       'anulada_em', a.anulada_em, 'anulada_motivo', a.anulada_motivo, 'por_nome', a.por_nome)
                                     ORDER BY a.data_efeito DESC)
                                FROM public.bmg_contrato_atualizacoes a WHERE a.contrato_id = p_id), '[]'::jsonb),
    'eventos', coalesce((SELECT jsonb_agg(jsonb_build_object('tipo', x.tipo, 'em', x.em, 'texto', x.texto, 'dados', x.dados,
                                                             'por_nome', x.por_nome) ORDER BY x.em DESC)
                           FROM (SELECT * FROM public.bmg_contrato_eventos v WHERE v.contrato_id = p_id ORDER BY v.em DESC LIMIT 100) x),
                        '[]'::jsonb),
    'avencas', coalesce((SELECT jsonb_agg(jsonb_build_object('id', v.id, 'mes', v.mes, 'meses', v.meses, 'valor', v.valor,
                                                             'estado', v.estado, 'fatura_id', v.fatura_id, 'fatura_numero', f.numero)
                                          ORDER BY v.mes DESC)
                           FROM (SELECT * FROM public.bmg_avencas a WHERE a.contrato_id = p_id ORDER BY a.mes DESC LIMIT 24) v
                           LEFT JOIN public.bmg_faturas f ON f.id = v.fatura_id), '[]'::jsonb));
END;
$function$;

-- Prazos (sem valores) para Ficha › FM › Prazos, Agenda do gestor FM e sino: renovação e denúncia de cada contrato em vigor.
-- Vê quem vê o contrato (regra acima) OU tem bmg.fm.ver na dona do edifício. p_edificio NULL = todos do âmbito de p_org;
-- p_dias = só os que têm denúncia ou renovação nos próximos p_dias (NULL = todos os em vigor).
CREATE FUNCTION public.bmg_ler_prazos_contratos(p_org uuid, p_edificio uuid DEFAULT NULL, p_dias integer DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_hoje date := public.bmg_hoje();
  v_amb uuid[]; v_amb_grupo uuid[];
BEGIN
  IF auth.uid() IS NULL OR p_org IS NULL THEN RETURN '[]'::jsonb; END IF;
  v_amb := ARRAY(SELECT a FROM public.bmg_orgs_ambito(p_org) a WHERE a IN (SELECT public.bmg_orgs_com_perm('bmg.contratos.ver')));
  v_amb_grupo := ARRAY(SELECT a FROM public.bmg_orgs_ambito(p_org) a
                        WHERE a IN (SELECT public.bmg_orgs_com_perm('bmg.faturacao.ver_grupo'))
                           OR a IN (SELECT public.bmg_orgs_com_perm('bmg.fm.ver')));
  IF cardinality(v_amb) = 0 AND cardinality(v_amb_grupo) = 0 THEN RETURN '[]'::jsonb; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
             'id', c.id, 'numero', c.numero, 'edificio_id', c.edificio_id, 'edificio_nome', e.nome,
             'gestor_pessoa_id', e.gestor_pessoa_id, 'organization_id', c.organization_id,
             'empresa', public.bmg_nome_curto(c.organization_id), 'servico_codigo', c.servico_codigo,
             'servico_nome', c.servico_nome, 'estado', c.estado, 'estado_vista', public.bmg_contrato_estado_vista(c.estado, c.renovacao),
             'renovacao', c.renovacao, 'dias_para_renovacao', c.renovacao - v_hoje,
             'renovacao_automatica', c.renovacao_automatica, 'denuncia_ate', c.denuncia_ate,
             'dias_para_denuncia', c.denuncia_ate - v_hoje, 'fim_em', c.fim_em)
           ORDER BY coalesce(c.denuncia_ate, c.renovacao), c.id)
      FROM public.bmg_contratos c JOIN public.bmg_edificios e ON e.id = c.edificio_id
     WHERE c.estado IN ('ativo', 'denunciado')
       AND (c.organization_id = ANY (v_amb) OR e.organization_id = ANY (v_amb_grupo))
       AND (p_edificio IS NULL OR c.edificio_id = p_edificio)
       AND (p_dias IS NULL OR c.renovacao - v_hoje <= p_dias OR c.denuncia_ate - v_hoje <= p_dias
            OR (c.fim_em IS NOT NULL AND c.fim_em - v_hoje <= p_dias))), '[]'::jsonb);
END;
$function$;

-- SLA do contrato em vigor de uma empresa num edifício (para pré-preencher sla_horas ao abrir uma ocorrência). Dados não
-- sensíveis (horas); só para quem cria/edita ocorrências nessa empresa ou na dona.
CREATE FUNCTION public.bmg_sla_contrato(p_edificio uuid, p_org uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_dona uuid;
BEGIN
  IF auth.uid() IS NULL OR p_edificio IS NULL OR p_org IS NULL THEN RETURN NULL; END IF;
  SELECT organization_id INTO v_dona FROM public.bmg_edificios WHERE id = p_edificio AND deleted_at IS NULL;
  IF v_dona IS NULL THEN RETURN NULL; END IF;
  IF NOT (public.bmg_pode('bmg.ocorrencias.criar', p_org) OR public.bmg_pode('bmg.ocorrencias.editar', p_org)
          OR public.bmg_pode('bmg.ocorrencias.criar', v_dona) OR public.bmg_pode('bmg.ocorrencias.editar', v_dona)) THEN
    RETURN NULL;
  END IF;
  RETURN (SELECT jsonb_build_object('contrato_id', c.id, 'servico_codigo', c.servico_codigo, 'sla_urgente_h', c.sla_urgente_h,
                                    'sla_normal_h', c.sla_normal_h, 'consumiveis_modo', c.consumiveis_modo)
            FROM public.bmg_contratos c
           WHERE c.edificio_id = p_edificio AND c.organization_id = p_org AND c.estado IN ('ativo', 'denunciado')
           ORDER BY c.servico_codigo LIMIT 1);
END;
$function$;

-- ==============================================================================
-- 6. Privilégios das funções: tudo fechado; só as RPC abrem a authenticated
-- ==============================================================================
DO $privs$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT p.oid::regprocedure AS f, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname IN (
              'bmg_hoje', 'bmg_contrato_valor_em', 'bmg_contrato_estado_vista', 'bmg_servico_da_empresa', 'bmg_contrato_evento',
              'bmg_contrato_json', 'bmg_contrato_criar', 'bmg_contrato_anular_avencas_depois', 'bmg_rotina_contratos',
              'bmg_guardar_contrato', 'bmg_ativar_contrato', 'bmg_renovar_contrato', 'bmg_denunciar_contrato',
              'bmg_retirar_denuncia', 'bmg_terminar_contrato', 'bmg_atualizar_contrato', 'bmg_anular_atualizacao',
              'bmg_ler_contratos', 'bmg_ler_contrato', 'bmg_ler_prazos_contratos', 'bmg_sla_contrato') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.f);
    IF r.proname IN ('bmg_guardar_contrato', 'bmg_ativar_contrato', 'bmg_renovar_contrato', 'bmg_denunciar_contrato',
                     'bmg_retirar_denuncia', 'bmg_terminar_contrato', 'bmg_atualizar_contrato', 'bmg_anular_atualizacao',
                     'bmg_ler_contratos', 'bmg_ler_contrato', 'bmg_ler_prazos_contratos', 'bmg_sla_contrato') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.f);
    END IF;
  END LOOP;
END;
$privs$;

-- ==============================================================================
-- 7. Verificação final
-- ==============================================================================
DO $verificar$
BEGIN
  IF EXISTS (SELECT 1 FROM public.bmg_contratos) THEN RAISE EXCEPTION 'V1: esta migração não grava dados.'; END IF;
  IF has_table_privilege('anon', 'public.bmg_contratos', 'SELECT')
     OR has_table_privilege('authenticated', 'public.bmg_contratos', 'INSERT,UPDATE,DELETE')
     OR has_table_privilege('authenticated', 'public.bmg_contrato_atualizacoes', 'INSERT,UPDATE,DELETE')
     OR has_table_privilege('authenticated', 'public.bmg_contrato_eventos', 'INSERT,UPDATE,DELETE') THEN
    RAISE EXCEPTION 'V2: privilégios de tabela a mais.';
  END IF;
  IF has_function_privilege('authenticated', 'public.bmg_contrato_criar(jsonb, text, uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_rotina_contratos(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_guardar_contrato(jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V3: privilégios de função a mais.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relname LIKE 'bmg\_%' AND c.relkind = 'r' AND NOT c.relrowsecurity) THEN
    RAISE EXCEPTION 'V4: há tabelas bmg_* sem RLS.';
  END IF;
END;
$verificar$;

COMMIT;
