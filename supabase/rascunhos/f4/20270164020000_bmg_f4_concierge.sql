-- ==============================================================================
-- 20270164020000 — BMG-Services, Fase 4 (3/5): Concierge (BMGest) — turnos, encomendas na portaria, visitas, livro da portaria
--                  e a retenção RGPD dos dados pessoais da portaria
-- ==============================================================================
-- Desenho: vault/olyvia-edificios/f4-desenho-bd.md. Depende de 20270164010000 (auxiliares bmg_f4_*).
-- Regra do utilizador (16/12, substitui a de 15/12): a BMConcierge é uma EMPRESA, filha da BMGest, ao nível da BMClean e da
-- BM24. As linhas desta migração são da BMConcierge (organization_id = a empresa de concierge LIGADA ao edifício em
-- bmg_edificio_orgs com papel 'concierge'), tal como a limpeza é da BMClean. A dona do edifício (BMGest) lê (bmg.concierge.ver
-- na dona: o Gestor FM) e, com bmg.concierge.editar/registar na dona, também escreve (Direção). Depende da migração de outra
-- sessão que cria a BMConcierge (20270162500000/510000: org_perfil.tipo_negocio = 'concierge', papel 'concierge' em bmg_edificio_orgs).
--
-- O que cria (só objetos NOVOS):
--  · Tabelas: bmg_config (definições por empresa; para já só retencao_portaria_meses), bmg_concierge_turnos (escala semanal do
--    posto: dia 1=segunda … 7=domingo, início, fim — fim ≤ início = atravessa a meia-noite), bmg_concierge_encomendas,
--    bmg_concierge_visitas, bmg_concierge_livro (só se acrescenta; corrigir = anular com motivo).
--  · RPC de escrita: bmg_guardar_turno, bmg_apagar_turno, bmg_registar_encomenda, bmg_entregar_encomenda, bmg_apagar_encomenda,
--    bmg_registar_visita, bmg_apagar_visita, bmg_registar_livro, bmg_anular_livro, bmg_definir_retencao_portaria.
--  · RPC de leitura: bmg_ler_concierge.
--  · Retenção RGPD: bmg_rgpd_limpar_portaria() apaga visitas, entradas do livro e encomendas JÁ ENTREGUES com mais de N meses
--    (N = bmg_config.retencao_portaria_meses; 12 por omissão; 1 a 120). Corre todas as noites às 02:20 (pg_cron,
--    tarefa bmg-portaria-retencao-diaria). Só service_role/cron a podem chamar.
-- Quem pode (na BMConcierge OU na dona do edifício): ver bmg.concierge.ver · turnos, apagar, anular qualquer entrada e retenção
-- bmg.concierge.editar · registar encomendas, entregas, visitas e entradas do livro bmg.concierge.registar (ou editar).
-- As pessoas dos turnos são pessoas ativas do RH da BMConcierge (sem colunas novas no RH).
-- Reversão: supabase/rascunhos/f4/REVERTER-f4.sql (secção 3).
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regprocedure('public.bmg_f4_exigir(text[], uuid, uuid, text)') IS NULL THEN
    RAISE EXCEPTION 'G1: falta 20270164010000.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.bmg_edificio_orgs'::regclass AND contype = 'c'
                    AND pg_get_constraintdef(oid) LIKE '%''concierge''%')
     OR NOT EXISTS (SELECT 1 FROM public.org_perfil op WHERE op.tipo_negocio = 'concierge'
                       AND public.org_modulo_ativo(op.organization_id, 'bmg_edificios')) THEN
    RAISE EXCEPTION 'G1: falta a BMConcierge (empresa com o módulo bmg_edificios + papel concierge em bmg_edificio_orgs).';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN RAISE EXCEPTION 'G1: falta a extensão pg_cron.'; END IF;
  IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'bmg-portaria-retencao-diaria') THEN
    RAISE EXCEPTION 'G2: a tarefa bmg-portaria-retencao-diaria já existe.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relname IN ('bmg_config', 'bmg_concierge_turnos', 'bmg_concierge_encomendas',
                                                           'bmg_concierge_visitas', 'bmg_concierge_livro')) THEN
    RAISE EXCEPTION 'G2: já existem tabelas desta migração.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname IN (
                'bmg_concierge_exigir', 'bmg_concierge_exigir_linha', 'bmg_retencao_portaria', 'bmg_guardar_turno', 'bmg_apagar_turno', 'bmg_registar_encomenda',
                'bmg_entregar_encomenda', 'bmg_apagar_encomenda', 'bmg_registar_visita', 'bmg_apagar_visita', 'bmg_registar_livro',
                'bmg_anular_livro', 'bmg_definir_retencao_portaria', 'bmg_rgpd_limpar_portaria', 'bmg_ler_concierge', 'bmg_turno_min')) THEN
    RAISE EXCEPTION 'G2: já há funções com estes nomes.';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. Tabelas
-- ==============================================================================
CREATE TABLE public.bmg_config (
  organization_id         uuid PRIMARY KEY REFERENCES public.anew_organizations(id) ON DELETE CASCADE,
  retencao_portaria_meses smallint NOT NULL DEFAULT 12 CHECK (retencao_portaria_meses BETWEEN 1 AND 120),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  updated_by              uuid NULL
);
COMMENT ON TABLE public.bmg_config IS
  'BMG Fase 4: definições por empresa. retencao_portaria_meses = prazo RGPD das visitas, do livro da portaria e das encomendas entregues (sem linha = 12 meses).';

CREATE TABLE public.bmg_concierge_turnos (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  edificio_id     uuid NOT NULL,
  dia_semana      smallint NOT NULL CHECK (dia_semana BETWEEN 1 AND 7),     -- 1 = segunda … 7 = domingo (ISO)
  hora_inicio     time NOT NULL,
  hora_fim        time NOT NULL,                                            -- ≤ início = acaba no dia seguinte
  pessoa_id       uuid NULL,
  valido_de       date NULL,
  valido_ate      date NULL,
  notas           text NULL CHECK (notas IS NULL OR length(notas) <= 1000),
  demo            boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  created_by      uuid NULL,
  updated_by      uuid NULL,
  CONSTRAINT bmg_concierge_turnos_horas CHECK (hora_fim <> hora_inicio),
  CONSTRAINT bmg_concierge_turnos_validade CHECK (valido_ate IS NULL OR valido_de IS NULL OR valido_ate >= valido_de),
  CONSTRAINT bmg_concierge_turnos_ligacao_fkey FOREIGN KEY (edificio_id, organization_id)
    REFERENCES public.bmg_edificio_orgs(edificio_id, organization_id),
  CONSTRAINT bmg_concierge_turnos_pessoa_fkey FOREIGN KEY (pessoa_id, organization_id)
    REFERENCES public.pessoas(id, organization_id) ON DELETE SET NULL (pessoa_id)
);
CREATE INDEX bmg_concierge_turnos_edificio_idx ON public.bmg_concierge_turnos (edificio_id, organization_id);
CREATE INDEX bmg_concierge_turnos_pessoa_idx ON public.bmg_concierge_turnos (pessoa_id, organization_id) WHERE pessoa_id IS NOT NULL;
CREATE INDEX bmg_concierge_turnos_org_idx ON public.bmg_concierge_turnos (organization_id);
COMMENT ON TABLE public.bmg_concierge_turnos IS 'BMG Fase 4: escala semanal da portaria (organization_id = a BMConcierge ligada ao edifício). Escrita só por RPC.';

CREATE TABLE public.bmg_concierge_encomendas (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id        uuid NOT NULL,
  edificio_id            uuid NOT NULL,
  destinatario           text NOT NULL CHECK (length(btrim(destinatario)) BETWEEN 1 AND 200),   -- fração / nome
  transportadora         text NULL CHECK (transportadora IS NULL OR length(transportadora) <= 100),
  referencia             text NULL CHECK (referencia IS NULL OR length(referencia) <= 100),
  recebida_em            timestamptz NOT NULL DEFAULT now(),
  recebida_por_pessoa_id uuid NULL,
  entregue_em            timestamptz NULL,
  entregue_a             text NULL CHECK (entregue_a IS NULL OR length(entregue_a) <= 200),
  notas                  text NULL CHECK (notas IS NULL OR length(notas) <= 1000),
  registado_por          uuid NULL,
  registado_por_nome     text NULL,
  demo                   boolean NOT NULL DEFAULT false,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bmg_concierge_encomendas_ligacao_fkey FOREIGN KEY (edificio_id, organization_id)
    REFERENCES public.bmg_edificio_orgs(edificio_id, organization_id),
  CONSTRAINT bmg_concierge_encomendas_pessoa_fkey FOREIGN KEY (recebida_por_pessoa_id, organization_id)
    REFERENCES public.pessoas(id, organization_id) ON DELETE SET NULL (recebida_por_pessoa_id)
);
CREATE INDEX bmg_concierge_encomendas_edificio_idx ON public.bmg_concierge_encomendas (edificio_id, organization_id);
CREATE INDEX bmg_concierge_encomendas_por_entregar_idx ON public.bmg_concierge_encomendas (edificio_id) WHERE entregue_em IS NULL;
CREATE INDEX bmg_concierge_encomendas_entregue_idx ON public.bmg_concierge_encomendas (entregue_em) WHERE entregue_em IS NOT NULL;
CREATE INDEX bmg_concierge_encomendas_org_idx ON public.bmg_concierge_encomendas (organization_id);
CREATE INDEX bmg_concierge_encomendas_pessoa_idx ON public.bmg_concierge_encomendas (recebida_por_pessoa_id, organization_id)
  WHERE recebida_por_pessoa_id IS NOT NULL;
COMMENT ON TABLE public.bmg_concierge_encomendas IS 'BMG Fase 4: encomendas recebidas na portaria (dados pessoais: retenção em bmg_config).';

CREATE TABLE public.bmg_concierge_visitas (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id    uuid NOT NULL,
  edificio_id        uuid NOT NULL,
  visitante_nome     text NOT NULL CHECK (length(btrim(visitante_nome)) BETWEEN 1 AND 200),
  fracao             text NULL CHECK (fracao IS NULL OR length(fracao) <= 100),
  data               date NOT NULL,
  hora               time NULL,
  motivo             text NULL CHECK (motivo IS NULL OR length(motivo) <= 300),
  notas              text NULL CHECK (notas IS NULL OR length(notas) <= 1000),
  registado_por      uuid NULL,
  registado_por_nome text NULL,
  demo               boolean NOT NULL DEFAULT false,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bmg_concierge_visitas_ligacao_fkey FOREIGN KEY (edificio_id, organization_id)
    REFERENCES public.bmg_edificio_orgs(edificio_id, organization_id)
);
CREATE INDEX bmg_concierge_visitas_edificio_idx ON public.bmg_concierge_visitas (edificio_id, data DESC);
CREATE INDEX bmg_concierge_visitas_ed_org_idx ON public.bmg_concierge_visitas (edificio_id, organization_id);
CREATE INDEX bmg_concierge_visitas_data_idx ON public.bmg_concierge_visitas (data);
CREATE INDEX bmg_concierge_visitas_org_idx ON public.bmg_concierge_visitas (organization_id);
COMMENT ON TABLE public.bmg_concierge_visitas IS 'BMG Fase 4: visitas registadas na portaria (dados pessoais: retenção em bmg_config).';

CREATE TABLE public.bmg_concierge_livro (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id    uuid NOT NULL,
  edificio_id        uuid NOT NULL,
  registado_em       timestamptz NOT NULL DEFAULT now(),
  tipo               text NOT NULL DEFAULT 'registo' CHECK (tipo IN ('registo', 'incidente', 'passagem_turno')),
  texto              text NOT NULL CHECK (length(btrim(texto)) BETWEEN 1 AND 4000),
  pessoa_id          uuid NULL,                                -- quem estava de serviço (RH)
  registado_por      uuid NULL,
  registado_por_nome text NULL,
  criado_em          timestamptz NOT NULL DEFAULT now(),
  anulado_em         timestamptz NULL,
  anulado_por        uuid NULL,
  anulado_motivo     text NULL CHECK (anulado_motivo IS NULL OR length(anulado_motivo) <= 1000),
  demo               boolean NOT NULL DEFAULT false,
  CONSTRAINT bmg_concierge_livro_anulado CHECK ((anulado_em IS NULL) = (anulado_motivo IS NULL)),
  CONSTRAINT bmg_concierge_livro_ligacao_fkey FOREIGN KEY (edificio_id, organization_id)
    REFERENCES public.bmg_edificio_orgs(edificio_id, organization_id),
  CONSTRAINT bmg_concierge_livro_pessoa_fkey FOREIGN KEY (pessoa_id, organization_id)
    REFERENCES public.pessoas(id, organization_id) ON DELETE SET NULL (pessoa_id)
);
CREATE INDEX bmg_concierge_livro_edificio_idx ON public.bmg_concierge_livro (edificio_id, registado_em DESC);
CREATE INDEX bmg_concierge_livro_ed_org_idx ON public.bmg_concierge_livro (edificio_id, organization_id);
CREATE INDEX bmg_concierge_livro_registado_idx ON public.bmg_concierge_livro (registado_em);
CREATE INDEX bmg_concierge_livro_org_idx ON public.bmg_concierge_livro (organization_id);
CREATE INDEX bmg_concierge_livro_pessoa_idx ON public.bmg_concierge_livro (pessoa_id, organization_id) WHERE pessoa_id IS NOT NULL;
COMMENT ON TABLE public.bmg_concierge_livro IS
  'BMG Fase 4: livro da portaria. Só se acrescenta; uma entrada errada anula-se com motivo (fica visível). Dados pessoais: retenção em bmg_config.';

CREATE TRIGGER trg_bmg_concierge_turnos_updated_at BEFORE UPDATE ON public.bmg_concierge_turnos
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_bmg_concierge_encomendas_updated_at BEFORE UPDATE ON public.bmg_concierge_encomendas
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_bmg_concierge_visitas_updated_at BEFORE UPDATE ON public.bmg_concierge_visitas
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_bmg_config_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_config
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();
CREATE TRIGGER trg_bmg_concierge_turnos_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_concierge_turnos
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();
CREATE TRIGGER trg_bmg_concierge_encomendas_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_concierge_encomendas
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();
CREATE TRIGGER trg_bmg_concierge_visitas_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_concierge_visitas
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();
CREATE TRIGGER trg_bmg_concierge_livro_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_concierge_livro
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();

REVOKE ALL ON public.bmg_config, public.bmg_concierge_turnos, public.bmg_concierge_encomendas, public.bmg_concierge_visitas,
              public.bmg_concierge_livro FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.bmg_config, public.bmg_concierge_turnos, public.bmg_concierge_encomendas, public.bmg_concierge_visitas,
                public.bmg_concierge_livro TO authenticated;
GRANT ALL ON public.bmg_config, public.bmg_concierge_turnos, public.bmg_concierge_encomendas, public.bmg_concierge_visitas,
             public.bmg_concierge_livro TO service_role;

ALTER TABLE public.bmg_config               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_concierge_turnos     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_concierge_encomendas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_concierge_visitas    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_concierge_livro      ENABLE ROW LEVEL SECURITY;

-- Ler: bmg.concierge.ver na BMConcierge da linha OU na dona do edifício (Gestor FM). Mais ninguém (dados pessoais).
CREATE POLICY bmg_config_ler ON public.bmg_config AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.concierge.ver'))
       OR organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.edificios.editar')));
CREATE POLICY bmg_concierge_turnos_ler ON public.bmg_concierge_turnos AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.concierge.ver'))
       OR edificio_id IN (SELECT public.bmg_edificios_dono_perm('bmg.concierge.ver')));
CREATE POLICY bmg_concierge_encomendas_ler ON public.bmg_concierge_encomendas AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.concierge.ver'))
       OR edificio_id IN (SELECT public.bmg_edificios_dono_perm('bmg.concierge.ver')));
CREATE POLICY bmg_concierge_visitas_ler ON public.bmg_concierge_visitas AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.concierge.ver'))
       OR edificio_id IN (SELECT public.bmg_edificios_dono_perm('bmg.concierge.ver')));
CREATE POLICY bmg_concierge_livro_ler ON public.bmg_concierge_livro AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.concierge.ver'))
       OR edificio_id IN (SELECT public.bmg_edificios_dono_perm('bmg.concierge.ver')));

-- ==============================================================================
-- 2. Auxiliares (internas)
-- ==============================================================================
-- Empresa de concierge do edifício: p_org (tem de estar ligada com papel 'concierge') ou, vazio, a ligada (a mais antiga).
-- Verifica sessão, módulo e permissão (na BMConcierge ou na dona). Devolve a empresa de concierge.
CREATE FUNCTION public.bmg_concierge_exigir(p_edificio uuid, p_org uuid, p_perms text[], p_acao text)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_e public.bmg_edificios%ROWTYPE;
  v_org uuid := p_org;
BEGIN
  SELECT * INTO v_e FROM public.bmg_edificios WHERE id = p_edificio AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002'; END IF;
  IF v_org IS NULL THEN
    SELECT l.organization_id INTO v_org FROM public.bmg_edificio_orgs l
     WHERE l.edificio_id = v_e.id AND l.papel = 'concierge' AND (l.ate IS NULL OR l.ate >= current_date) ORDER BY l.desde LIMIT 1;
  END IF;
  IF v_org IS NULL OR NOT EXISTS (SELECT 1 FROM public.bmg_edificio_orgs l WHERE l.edificio_id = v_e.id AND l.organization_id = v_org
                                     AND l.papel = 'concierge' AND (l.ate IS NULL OR l.ate >= current_date)) THEN
    RAISE EXCEPTION 'BMG061: Este edifício não tem uma empresa de Concierge ligada.' USING ERRCODE = '23514';
  END IF;
  PERFORM public.bmg_f4_exigir(p_perms, v_org, v_e.organization_id, p_acao);
  RETURN v_org;
END;
$function$;

-- Permissão sobre uma linha já existente (empresa da linha + dona do edifício).
CREATE FUNCTION public.bmg_concierge_exigir_linha(p_org uuid, p_edificio uuid, p_perms text[], p_acao text)
RETURNS void LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT public.bmg_f4_exigir(p_perms, p_org, (SELECT organization_id FROM public.bmg_edificios WHERE id = p_edificio), p_acao)
$function$;

CREATE FUNCTION public.bmg_retencao_portaria(p_org uuid)
RETURNS smallint LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT coalesce((SELECT c.retencao_portaria_meses FROM public.bmg_config c WHERE c.organization_id = p_org), 12::smallint)
$function$;

-- Minutos [início, fim) de um turno no seu dia (fim ≤ início = +24 h).
CREATE FUNCTION public.bmg_turno_min(p_ini time, p_fim time)
RETURNS int4range LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$
  SELECT int4range((extract(epoch FROM p_ini) / 60)::int,
                   (extract(epoch FROM p_fim) / 60)::int + CASE WHEN p_fim <= p_ini THEN 1440 ELSE 0 END)
$function$;

-- ==============================================================================
-- 3. RPC de escrita
-- ==============================================================================
-- p_dados: id (editar) | edificio_id + organization_id opcional (criar); dia_semana 1..7, hora_inicio, hora_fim, pessoa_id,
-- valido_de, valido_ate, notas.
CREATE FUNCTION public.bmg_guardar_turno(p_dados jsonb)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_t public.bmg_concierge_turnos%ROWTYPE;
  v_org uuid; v_ed uuid;
  v_c text;
BEGIN
  IF jsonb_typeof(p) <> 'object' THEN RAISE EXCEPTION 'BMG005: p_dados tem de ser um objeto.' USING ERRCODE = '22023'; END IF;
  IF v_id IS NULL THEN
    v_ed := nullif(p ->> 'edificio_id', '')::uuid;
    v_org := public.bmg_concierge_exigir(v_ed, nullif(p ->> 'organization_id', '')::uuid, ARRAY['bmg.concierge.editar'], 'gerir os turnos da portaria');
    IF nullif(p ->> 'dia_semana', '') IS NULL OR nullif(p ->> 'hora_inicio', '') IS NULL OR nullif(p ->> 'hora_fim', '') IS NULL THEN
      RAISE EXCEPTION 'BMG005: dia, início e fim são obrigatórios.' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.bmg_concierge_turnos (organization_id, edificio_id, dia_semana, hora_inicio, hora_fim, valido_de, demo, created_by, updated_by)
    VALUES (v_org, v_ed, (p ->> 'dia_semana')::smallint, (p ->> 'hora_inicio')::time, (p ->> 'hora_fim')::time,
            coalesce(nullif(p ->> 'valido_de', '')::date, public.bmg_hoje()),
            (SELECT demo FROM public.bmg_edificios WHERE id = v_ed), auth.uid(), auth.uid())
    RETURNING id INTO v_id;
  ELSE
    SELECT * INTO v_t FROM public.bmg_concierge_turnos WHERE id = v_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Turno não encontrado.' USING ERRCODE = 'P0002'; END IF;
    v_org := v_t.organization_id;
    PERFORM public.bmg_concierge_exigir_linha(v_org, v_t.edificio_id, ARRAY['bmg.concierge.editar'], 'gerir os turnos da portaria');
  END IF;
  IF p ? 'pessoa_id' AND nullif(p ->> 'pessoa_id', '') IS NOT NULL AND NOT public.bmg_pessoa_ativa((p ->> 'pessoa_id')::uuid, v_org) THEN
    RAISE EXCEPTION 'BMG014: O porteiro/rececionista tem de ser uma pessoa ativa da empresa de Concierge.' USING ERRCODE = '23514';
  END IF;
  UPDATE public.bmg_concierge_turnos t SET
    dia_semana  = CASE WHEN p ? 'dia_semana'  THEN (p ->> 'dia_semana')::smallint ELSE t.dia_semana END,
    hora_inicio = CASE WHEN p ? 'hora_inicio' THEN (p ->> 'hora_inicio')::time ELSE t.hora_inicio END,
    hora_fim    = CASE WHEN p ? 'hora_fim'    THEN (p ->> 'hora_fim')::time ELSE t.hora_fim END,
    pessoa_id   = CASE WHEN p ? 'pessoa_id'   THEN nullif(p ->> 'pessoa_id', '')::uuid ELSE t.pessoa_id END,
    valido_de   = CASE WHEN p ? 'valido_de'   THEN nullif(p ->> 'valido_de', '')::date ELSE t.valido_de END,
    valido_ate  = CASE WHEN p ? 'valido_ate'  THEN nullif(p ->> 'valido_ate', '')::date ELSE t.valido_ate END,
    notas       = CASE WHEN p ? 'notas'       THEN nullif(p ->> 'notas', '') ELSE t.notas END,
    updated_by  = auth.uid()
  WHERE t.id = v_id
  RETURNING * INTO v_t;
  -- a mesma pessoa não pode ter dois turnos sobrepostos no mesmo dia (em qualquer edifício), com validades que se cruzam
  IF v_t.pessoa_id IS NOT NULL AND EXISTS (
       SELECT 1 FROM public.bmg_concierge_turnos u
        WHERE u.id <> v_t.id AND u.pessoa_id = v_t.pessoa_id AND u.dia_semana = v_t.dia_semana
          AND daterange(u.valido_de, u.valido_ate, '[]') && daterange(v_t.valido_de, v_t.valido_ate, '[]')
          AND public.bmg_turno_min(u.hora_inicio, u.hora_fim) && public.bmg_turno_min(v_t.hora_inicio, v_t.hora_fim)) THEN
    RAISE EXCEPTION 'BMG064: Esta pessoa já tem um turno que se sobrepõe a este.' USING ERRCODE = '23514';
  END IF;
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

CREATE FUNCTION public.bmg_apagar_turno(p_id uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_t public.bmg_concierge_turnos%ROWTYPE;
BEGIN
  SELECT * INTO v_t FROM public.bmg_concierge_turnos WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Turno não encontrado.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_concierge_exigir_linha(v_t.organization_id, v_t.edificio_id, ARRAY['bmg.concierge.editar'], 'gerir os turnos da portaria');
  DELETE FROM public.bmg_concierge_turnos WHERE id = p_id;
END;
$function$;

-- Registar (sem id) ou corrigir (com id; depois de entregue só com editar) uma encomenda.
CREATE FUNCTION public.bmg_registar_encomenda(p_dados jsonb)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_x public.bmg_concierge_encomendas%ROWTYPE;
  v_org uuid; v_ed uuid;
  v_c text;
BEGIN
  IF jsonb_typeof(p) <> 'object' THEN RAISE EXCEPTION 'BMG005: p_dados tem de ser um objeto.' USING ERRCODE = '22023'; END IF;
  IF v_id IS NULL THEN
    v_ed := nullif(p ->> 'edificio_id', '')::uuid;
    v_org := public.bmg_concierge_exigir(v_ed, nullif(p ->> 'organization_id', '')::uuid,
                                         ARRAY['bmg.concierge.registar', 'bmg.concierge.editar'], 'registar encomendas');
    IF nullif(btrim(p ->> 'destinatario'), '') IS NULL THEN RAISE EXCEPTION 'BMG005: o destinatário é obrigatório.' USING ERRCODE = '22023'; END IF;
    INSERT INTO public.bmg_concierge_encomendas (organization_id, edificio_id, destinatario, recebida_em, recebida_por_pessoa_id,
                                                 registado_por, registado_por_nome, demo)
    VALUES (v_org, v_ed, btrim(p ->> 'destinatario'), coalesce(nullif(p ->> 'recebida_em', '')::timestamptz, now()),
            public.bmg_pessoa_da_sessao(v_org), auth.uid(), public.bmg_nome_utilizador(),
            (SELECT demo FROM public.bmg_edificios WHERE id = v_ed))
    RETURNING id INTO v_id;
  ELSE
    SELECT * INTO v_x FROM public.bmg_concierge_encomendas WHERE id = v_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Encomenda não encontrada.' USING ERRCODE = 'P0002'; END IF;
    PERFORM public.bmg_concierge_exigir_linha(v_x.organization_id, v_x.edificio_id, ARRAY['bmg.concierge.registar', 'bmg.concierge.editar'], 'registar encomendas');
    IF v_x.entregue_em IS NOT NULL
       AND NOT public.bmg_f4_pode(ARRAY['bmg.concierge.editar'], v_x.organization_id, (SELECT organization_id FROM public.bmg_edificios WHERE id = v_x.edificio_id)) THEN
      RAISE EXCEPTION 'BMG067: Esta encomenda já foi entregue.' USING ERRCODE = '23514';
    END IF;
    IF p ? 'destinatario' AND nullif(btrim(p ->> 'destinatario'), '') IS NULL THEN
      RAISE EXCEPTION 'BMG005: o destinatário é obrigatório.' USING ERRCODE = '22023';
    END IF;
  END IF;
  IF nullif(p ->> 'recebida_em', '') IS NOT NULL AND (p ->> 'recebida_em')::timestamptz > now() + interval '5 minutes' THEN
    RAISE EXCEPTION 'BMG005: a data de receção não pode ser no futuro.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.bmg_concierge_encomendas x SET
    destinatario   = CASE WHEN p ? 'destinatario'   THEN btrim(p ->> 'destinatario') ELSE x.destinatario END,
    transportadora = CASE WHEN p ? 'transportadora' THEN nullif(btrim(p ->> 'transportadora'), '') ELSE x.transportadora END,
    referencia     = CASE WHEN p ? 'referencia'     THEN nullif(btrim(p ->> 'referencia'), '') ELSE x.referencia END,
    recebida_em    = CASE WHEN p ? 'recebida_em'    THEN coalesce(nullif(p ->> 'recebida_em', '')::timestamptz, x.recebida_em) ELSE x.recebida_em END,
    notas          = CASE WHEN p ? 'notas'          THEN nullif(p ->> 'notas', '') ELSE x.notas END
  WHERE x.id = v_id;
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

-- «Entregue»: regista a entrega agora (a quem, opcional).
CREATE FUNCTION public.bmg_entregar_encomenda(p_id uuid, p_entregue_a text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_x public.bmg_concierge_encomendas%ROWTYPE;
BEGIN
  SELECT * INTO v_x FROM public.bmg_concierge_encomendas WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Encomenda não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_concierge_exigir_linha(v_x.organization_id, v_x.edificio_id, ARRAY['bmg.concierge.registar', 'bmg.concierge.editar'], 'entregar encomendas');
  IF v_x.entregue_em IS NOT NULL THEN RAISE EXCEPTION 'BMG067: Esta encomenda já foi entregue.' USING ERRCODE = '23514'; END IF;
  UPDATE public.bmg_concierge_encomendas SET entregue_em = greatest(now(), recebida_em), entregue_a = nullif(left(btrim(p_entregue_a), 200), '')
   WHERE id = p_id;
END;
$function$;

CREATE FUNCTION public.bmg_apagar_encomenda(p_id uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_x public.bmg_concierge_encomendas%ROWTYPE;
BEGIN
  SELECT * INTO v_x FROM public.bmg_concierge_encomendas WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Encomenda não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_concierge_exigir_linha(v_x.organization_id, v_x.edificio_id, ARRAY['bmg.concierge.editar'], 'apagar encomendas');
  DELETE FROM public.bmg_concierge_encomendas WHERE id = p_id;
END;
$function$;

-- Registar (sem id) ou corrigir (com id) uma visita.
CREATE FUNCTION public.bmg_registar_visita(p_dados jsonb)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_v public.bmg_concierge_visitas%ROWTYPE;
  v_ed uuid; v_org uuid;
  v_c text;
BEGIN
  IF jsonb_typeof(p) <> 'object' THEN RAISE EXCEPTION 'BMG005: p_dados tem de ser um objeto.' USING ERRCODE = '22023'; END IF;
  IF v_id IS NULL THEN
    v_ed := nullif(p ->> 'edificio_id', '')::uuid;
    v_org := public.bmg_concierge_exigir(v_ed, nullif(p ->> 'organization_id', '')::uuid,
                                         ARRAY['bmg.concierge.registar', 'bmg.concierge.editar'], 'registar visitas');
    IF nullif(btrim(p ->> 'visitante_nome'), '') IS NULL THEN RAISE EXCEPTION 'BMG005: o nome do visitante é obrigatório.' USING ERRCODE = '22023'; END IF;
    INSERT INTO public.bmg_concierge_visitas (organization_id, edificio_id, visitante_nome, data, registado_por, registado_por_nome, demo)
    VALUES (v_org, v_ed, btrim(p ->> 'visitante_nome'), coalesce(nullif(p ->> 'data', '')::date, public.bmg_hoje()),
            auth.uid(), public.bmg_nome_utilizador(), (SELECT demo FROM public.bmg_edificios WHERE id = v_ed))
    RETURNING id INTO v_id;
  ELSE
    SELECT * INTO v_v FROM public.bmg_concierge_visitas WHERE id = v_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Visita não encontrada.' USING ERRCODE = 'P0002'; END IF;
    PERFORM public.bmg_concierge_exigir_linha(v_v.organization_id, v_v.edificio_id, ARRAY['bmg.concierge.registar', 'bmg.concierge.editar'], 'registar visitas');
    IF p ? 'visitante_nome' AND nullif(btrim(p ->> 'visitante_nome'), '') IS NULL THEN
      RAISE EXCEPTION 'BMG005: o nome do visitante é obrigatório.' USING ERRCODE = '22023';
    END IF;
  END IF;
  UPDATE public.bmg_concierge_visitas v SET
    visitante_nome = CASE WHEN p ? 'visitante_nome' THEN btrim(p ->> 'visitante_nome') ELSE v.visitante_nome END,
    fracao         = CASE WHEN p ? 'fracao'         THEN nullif(btrim(p ->> 'fracao'), '') ELSE v.fracao END,
    data           = CASE WHEN p ? 'data'           THEN coalesce(nullif(p ->> 'data', '')::date, v.data) ELSE v.data END,
    hora           = CASE WHEN p ? 'hora'           THEN nullif(p ->> 'hora', '')::time ELSE v.hora END,
    motivo         = CASE WHEN p ? 'motivo'         THEN nullif(btrim(p ->> 'motivo'), '') ELSE v.motivo END,
    notas          = CASE WHEN p ? 'notas'          THEN nullif(p ->> 'notas', '') ELSE v.notas END
  WHERE v.id = v_id;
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

CREATE FUNCTION public.bmg_apagar_visita(p_id uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_v public.bmg_concierge_visitas%ROWTYPE;
BEGIN
  SELECT * INTO v_v FROM public.bmg_concierge_visitas WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Visita não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_concierge_exigir_linha(v_v.organization_id, v_v.edificio_id, ARRAY['bmg.concierge.editar'], 'apagar visitas');
  DELETE FROM public.bmg_concierge_visitas WHERE id = p_id;
END;
$function$;

-- Nova entrada no livro. registado_em opcional (até 7 dias para trás); pessoa_id = quem estava de serviço (por omissão a ficha
-- do RH de quem regista na empresa de concierge).
CREATE FUNCTION public.bmg_registar_livro(p_dados jsonb)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  v_ed uuid := nullif(p ->> 'edificio_id', '')::uuid;
  v_org uuid; v_em timestamptz; v_pessoa uuid; v_id uuid;
  v_c text;
BEGIN
  IF jsonb_typeof(p) <> 'object' THEN RAISE EXCEPTION 'BMG005: p_dados tem de ser um objeto.' USING ERRCODE = '22023'; END IF;
  v_org := public.bmg_concierge_exigir(v_ed, nullif(p ->> 'organization_id', '')::uuid,
                                       ARRAY['bmg.concierge.registar', 'bmg.concierge.editar'], 'escrever no livro da portaria');
  IF nullif(btrim(p ->> 'texto'), '') IS NULL THEN RAISE EXCEPTION 'BMG005: o registo é obrigatório.' USING ERRCODE = '22023'; END IF;
  v_em := coalesce(nullif(p ->> 'registado_em', '')::timestamptz, now());
  IF v_em > now() + interval '5 minutes' OR v_em < now() - interval '7 days' THEN
    RAISE EXCEPTION 'BMG005: a data do registo tem de ser dos últimos 7 dias.' USING ERRCODE = '22023';
  END IF;
  v_pessoa := nullif(p ->> 'pessoa_id', '')::uuid;
  IF v_pessoa IS NOT NULL AND NOT public.bmg_pessoa_ativa(v_pessoa, v_org) THEN
    RAISE EXCEPTION 'BMG014: A pessoa tem de ser uma pessoa ativa da empresa de Concierge.' USING ERRCODE = '23514';
  END IF;
  INSERT INTO public.bmg_concierge_livro (organization_id, edificio_id, registado_em, tipo, texto, pessoa_id, registado_por, registado_por_nome, demo)
  VALUES (v_org, v_ed, v_em, coalesce(nullif(p ->> 'tipo', ''), 'registo'), btrim(p ->> 'texto'),
          coalesce(v_pessoa, public.bmg_pessoa_da_sessao(v_org)), auth.uid(), public.bmg_nome_utilizador(),
          (SELECT demo FROM public.bmg_edificios WHERE id = v_ed))
  RETURNING id INTO v_id;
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

-- Anular uma entrada (fica visível, riscada). Editar: qualquer uma; registar: só as próprias nas 24 h seguintes.
CREATE FUNCTION public.bmg_anular_livro(p_id uuid, p_motivo text)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_l public.bmg_concierge_livro%ROWTYPE;
BEGIN
  SELECT * INTO v_l FROM public.bmg_concierge_livro WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Registo não encontrado.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_concierge_exigir_linha(v_l.organization_id, v_l.edificio_id, ARRAY['bmg.concierge.registar', 'bmg.concierge.editar'], 'anular registos do livro');
  IF NOT public.bmg_f4_pode(ARRAY['bmg.concierge.editar'], v_l.organization_id, (SELECT organization_id FROM public.bmg_edificios WHERE id = v_l.edificio_id))
     AND (v_l.registado_por IS DISTINCT FROM auth.uid() OR v_l.criado_em < now() - interval '24 hours') THEN
    RAISE EXCEPTION 'BMG002: Só pode anular os próprios registos nas 24 horas seguintes.' USING ERRCODE = '42501';
  END IF;
  IF v_l.anulado_em IS NOT NULL THEN RAISE EXCEPTION 'BMG068: Este registo já foi anulado.' USING ERRCODE = '23514'; END IF;
  IF nullif(btrim(p_motivo), '') IS NULL THEN RAISE EXCEPTION 'BMG005: o motivo é obrigatório.' USING ERRCODE = '22023'; END IF;
  UPDATE public.bmg_concierge_livro SET anulado_em = now(), anulado_por = auth.uid(), anulado_motivo = left(btrim(p_motivo), 1000)
   WHERE id = p_id;
END;
$function$;

-- Prazo de retenção RGPD da portaria (meses, 1 a 120) de uma empresa de concierge (bmg.concierge.editar nela).
CREATE FUNCTION public.bmg_definir_retencao_portaria(p_org uuid, p_meses integer)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  PERFORM public.bmg_f4_exigir(ARRAY['bmg.concierge.editar'], p_org, NULL, 'definir a retenção da portaria');
  IF p_meses IS NULL OR p_meses < 1 OR p_meses > 120 THEN
    RAISE EXCEPTION 'BMG005: a retenção tem de ser entre 1 e 120 meses.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.bmg_config AS c (organization_id, retencao_portaria_meses, updated_by)
  VALUES (p_org, p_meses, auth.uid())
  ON CONFLICT (organization_id) DO UPDATE SET retencao_portaria_meses = EXCLUDED.retencao_portaria_meses, updated_at = now(), updated_by = auth.uid();
END;
$function$;

-- Retenção RGPD (cron): apaga o que passou o prazo da empresa dona da linha. Só service_role / cron.
CREATE FUNCTION public.bmg_rgpd_limpar_portaria()
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_vis integer := 0; v_liv integer := 0; v_enc integer := 0; n integer;
  r record;
BEGIN
  FOR r IN SELECT DISTINCT x.organization_id AS org FROM (
             SELECT organization_id FROM public.bmg_concierge_visitas
             UNION SELECT organization_id FROM public.bmg_concierge_livro
             UNION SELECT organization_id FROM public.bmg_concierge_encomendas) x LOOP
    DELETE FROM public.bmg_concierge_visitas
     WHERE organization_id = r.org AND data < (public.bmg_hoje() - make_interval(months => public.bmg_retencao_portaria(r.org)))::date;
    GET DIAGNOSTICS n = ROW_COUNT; v_vis := v_vis + n;
    DELETE FROM public.bmg_concierge_livro
     WHERE organization_id = r.org AND registado_em < now() - make_interval(months => public.bmg_retencao_portaria(r.org));
    GET DIAGNOSTICS n = ROW_COUNT; v_liv := v_liv + n;
    DELETE FROM public.bmg_concierge_encomendas
     WHERE organization_id = r.org AND entregue_em IS NOT NULL
       AND entregue_em < now() - make_interval(months => public.bmg_retencao_portaria(r.org));
    GET DIAGNOSTICS n = ROW_COUNT; v_enc := v_enc + n;
  END LOOP;
  RETURN jsonb_build_object('visitas', v_vis, 'livro', v_liv, 'encomendas', v_enc);
END;
$function$;

-- ==============================================================================
-- 4. RPC de leitura: separador Concierge da ficha do edifício
-- ==============================================================================
CREATE FUNCTION public.bmg_ler_concierge(p_edificio uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  e public.bmg_edificios%ROWTYPE;
  v_hoje date := public.bmg_hoje();
  v_dow smallint := extract(isodow FROM public.bmg_hoje())::smallint;
  v_lig uuid[]; v_vis_orgs uuid[]; v_editar uuid[]; v_registar uuid[]; v_dono_ver boolean;
  v_turnos jsonb; v_hj jsonb; v_kpi jsonb; v_por jsonb; v_ent jsonb; v_vis jsonb; v_liv jsonb;
  v_ini_mes date := date_trunc('month', public.bmg_hoje())::date;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  SELECT * INTO e FROM public.bmg_edificios WHERE id = p_edificio AND deleted_at IS NULL;
  IF NOT FOUND OR p_edificio NOT IN (SELECT public.bmg_edificios_visiveis()) THEN
    RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  v_lig := ARRAY(SELECT l.organization_id FROM public.bmg_edificio_orgs l
                  WHERE l.edificio_id = p_edificio AND l.papel = 'concierge' AND (l.ate IS NULL OR l.ate >= current_date));
  v_dono_ver := public.bmg_pode('bmg.concierge.ver', e.organization_id);
  -- empresas de concierge cujas linhas (deste edifício) o utilizador vê: todas se vê na dona; senão as onde tem ver
  v_vis_orgs := ARRAY(SELECT DISTINCT x.organization_id FROM (
                  SELECT organization_id FROM public.bmg_concierge_turnos WHERE edificio_id = p_edificio
                  UNION SELECT organization_id FROM public.bmg_concierge_encomendas WHERE edificio_id = p_edificio
                  UNION SELECT organization_id FROM public.bmg_concierge_visitas WHERE edificio_id = p_edificio
                  UNION SELECT organization_id FROM public.bmg_concierge_livro WHERE edificio_id = p_edificio
                  UNION SELECT unnest(v_lig)) x
                 WHERE v_dono_ver OR public.bmg_pode('bmg.concierge.ver', x.organization_id));
  v_editar := ARRAY(SELECT x FROM unnest(v_lig) x WHERE public.bmg_f4_pode(ARRAY['bmg.concierge.editar'], x, e.organization_id));
  v_registar := ARRAY(SELECT x FROM unnest(v_lig) x WHERE public.bmg_f4_pode(ARRAY['bmg.concierge.registar', 'bmg.concierge.editar'], x, e.organization_id));
  IF cardinality(v_vis_orgs) = 0 THEN
    RETURN jsonb_build_object('edificio_id', p_edificio, 'tem_concierge', cardinality(v_lig) > 0, 'ver', false);
  END IF;

  WITH t AS (
    SELECT c.*, public.bmg_turno_min(c.hora_inicio, c.hora_fim) AS mins
      FROM public.bmg_concierge_turnos c
     WHERE c.edificio_id = p_edificio AND c.organization_id = ANY (v_vis_orgs) AND (c.valido_ate IS NULL OR c.valido_ate >= v_hoje)
  )
  SELECT
    coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'organization_id', t.organization_id, 'empresa', public.bmg_nome_curto(t.organization_id),
                         'dia_semana', t.dia_semana, 'hora_inicio', to_char(t.hora_inicio, 'HH24:MI'),
                         'hora_fim', to_char(t.hora_fim, 'HH24:MI'), 'atravessa_meia_noite', t.hora_fim <= t.hora_inicio,
                         'pessoa_id', t.pessoa_id, 'pessoa_nome', public.bmg_pessoa_nome(t.pessoa_id),
                         'valido_de', t.valido_de, 'valido_ate', t.valido_ate, 'em_vigor', t.valido_de IS NULL OR t.valido_de <= v_hoje,
                         'notas', t.notas, 'pode_editar', t.organization_id = ANY (v_editar)) ORDER BY t.dia_semana, t.hora_inicio, t.id), '[]'::jsonb),
    coalesce(jsonb_agg(jsonb_build_object('turno_id', t.id, 'pessoa_id', t.pessoa_id, 'nome', public.bmg_pessoa_nome(t.pessoa_id),
                         'primeiro_nome', (SELECT pp.primeiro_nome FROM public.pessoas pp WHERE pp.id = t.pessoa_id),
                         'hora_inicio', to_char(t.hora_inicio, 'HH24:MI'), 'hora_fim', to_char(t.hora_fim, 'HH24:MI'))
                       ORDER BY t.hora_inicio) FILTER (WHERE t.dia_semana = v_dow AND (t.valido_de IS NULL OR t.valido_de <= v_hoje)), '[]'::jsonb),
    jsonb_build_object(
      'horas_semana', round(coalesce(sum(upper(t.mins) - lower(t.mins)) FILTER (WHERE t.valido_de IS NULL OR t.valido_de <= v_hoje), 0) / 60.0, 1),
      'horas_com_cobertura', round(coalesce(sum(upper(t.mins) - lower(t.mins)) FILTER (WHERE t.valido_de IS NULL OR t.valido_de <= v_hoje), 0) / 60.0 * 1.25, 1),
      'postos_simultaneos', coalesce((SELECT max(k) FROM (
                               SELECT (SELECT count(*) FROM t u WHERE u.dia_semana = t2.dia_semana AND u.mins && t2.mins
                                          AND (u.valido_de IS NULL OR u.valido_de <= v_hoje)) AS k
                                 FROM t t2 WHERE t2.valido_de IS NULL OR t2.valido_de <= v_hoje) z), 0))
    INTO v_turnos, v_hj, v_kpi
    FROM t;

  v_kpi := v_kpi || jsonb_build_object(
    'ocorrencias_mes', (SELECT count(*) FROM public.bmg_ocorrencias o WHERE o.edificio_id = p_edificio AND o.origem = 'concierge'
                          AND o.criada_em >= v_ini_mes::timestamptz),
    'encomendas_total', (SELECT count(*) FROM public.bmg_concierge_encomendas x WHERE x.edificio_id = p_edificio AND x.organization_id = ANY (v_vis_orgs)),
    'visitas_total', (SELECT count(*) FROM public.bmg_concierge_visitas v WHERE v.edificio_id = p_edificio AND v.organization_id = ANY (v_vis_orgs)));
  v_kpi := v_kpi || jsonb_build_object('pedidos_atendidos', (v_kpi ->> 'encomendas_total')::int + (v_kpi ->> 'visitas_total')::int);

  SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'destinatario', x.destinatario, 'transportadora', x.transportadora,
                     'referencia', x.referencia, 'recebida_em', x.recebida_em, 'dias_na_portaria', v_hoje - (x.recebida_em AT TIME ZONE 'Europe/Lisbon')::date,
                     'recebida_por_nome', coalesce(public.bmg_pessoa_nome(x.recebida_por_pessoa_id), x.registado_por_nome), 'notas', x.notas,
                     'pode_registar', x.organization_id = ANY (v_registar), 'pode_apagar', x.organization_id = ANY (v_editar))
                     ORDER BY x.recebida_em), '[]'::jsonb)
    INTO v_por FROM public.bmg_concierge_encomendas x
   WHERE x.edificio_id = p_edificio AND x.organization_id = ANY (v_vis_orgs) AND x.entregue_em IS NULL;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'destinatario', x.destinatario, 'transportadora', x.transportadora,
                     'recebida_em', x.recebida_em, 'entregue_em', x.entregue_em, 'entregue_a', x.entregue_a) ORDER BY x.entregue_em DESC), '[]'::jsonb)
    INTO v_ent FROM (SELECT * FROM public.bmg_concierge_encomendas WHERE edificio_id = p_edificio AND organization_id = ANY (v_vis_orgs)
                        AND entregue_em IS NOT NULL ORDER BY entregue_em DESC LIMIT 5) x;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'visitante_nome', v.visitante_nome, 'fracao', v.fracao, 'data', v.data,
                     'hora', to_char(v.hora, 'HH24:MI'), 'motivo', v.motivo, 'notas', v.notas, 'registado_por_nome', v.registado_por_nome,
                     'pode_registar', v.organization_id = ANY (v_registar), 'pode_apagar', v.organization_id = ANY (v_editar))
                     ORDER BY v.data, v.hora NULLS LAST), '[]'::jsonb)
    INTO v_vis FROM (SELECT * FROM public.bmg_concierge_visitas WHERE edificio_id = p_edificio AND organization_id = ANY (v_vis_orgs)
                      ORDER BY data DESC, hora DESC NULLS LAST LIMIT 100) v;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', l.id, 'registado_em', l.registado_em, 'tipo', l.tipo, 'texto', l.texto,
                     'pessoa_id', l.pessoa_id, 'pessoa_nome', coalesce(public.bmg_pessoa_nome(l.pessoa_id), l.registado_por_nome),
                     'registado_por_nome', l.registado_por_nome, 'anulado', l.anulado_em IS NOT NULL, 'anulado_motivo', l.anulado_motivo,
                     'pode_anular', l.anulado_em IS NULL AND (l.organization_id = ANY (v_editar)
                                    OR (l.organization_id = ANY (v_registar) AND l.registado_por = auth.uid() AND l.criado_em >= now() - interval '24 hours')))
                     ORDER BY l.registado_em DESC), '[]'::jsonb)
    INTO v_liv FROM (SELECT * FROM public.bmg_concierge_livro WHERE edificio_id = p_edificio AND organization_id = ANY (v_vis_orgs)
                      ORDER BY registado_em DESC LIMIT 100) l;

  RETURN jsonb_build_object(
    'edificio_id', p_edificio, 'tem_concierge', cardinality(v_lig) > 0, 'ver', true, 'hoje', v_hoje, 'dia_semana_hoje', v_dow,
    'empresas_concierge', (SELECT coalesce(jsonb_agg(jsonb_build_object('org_id', x, 'nome_curto', public.bmg_nome_curto(x),
                                     'retencao_meses', public.bmg_retencao_portaria(x))), '[]'::jsonb) FROM unnest(v_lig) x),
    'turnos', v_turnos, 'hoje_de_servico', v_hj, 'kpis', v_kpi,
    'encomendas', jsonb_build_object('por_entregar', v_por, 'entregues_recentes', v_ent),
    'visitas', v_vis, 'livro', v_liv,
    'permissoes', jsonb_build_object('editar', cardinality(v_editar) > 0, 'registar', cardinality(v_registar) > 0,
                                     'orgs_editar', to_jsonb(v_editar), 'orgs_registar', to_jsonb(v_registar),
                                     'definir_retencao', EXISTS (SELECT 1 FROM unnest(v_lig) x WHERE public.bmg_pode('bmg.concierge.editar', x))));
END;
$function$;

-- ==============================================================================
-- 5. Privilégios das funções e rotina RGPD
-- ==============================================================================
DO $privs$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT p.oid::regprocedure AS f, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname IN (
              'bmg_concierge_exigir', 'bmg_concierge_exigir_linha', 'bmg_retencao_portaria', 'bmg_turno_min', 'bmg_guardar_turno', 'bmg_apagar_turno',
              'bmg_registar_encomenda', 'bmg_entregar_encomenda', 'bmg_apagar_encomenda', 'bmg_registar_visita', 'bmg_apagar_visita',
              'bmg_registar_livro', 'bmg_anular_livro', 'bmg_definir_retencao_portaria', 'bmg_rgpd_limpar_portaria', 'bmg_ler_concierge') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.f);
    IF r.proname NOT IN ('bmg_concierge_exigir', 'bmg_concierge_exigir_linha', 'bmg_retencao_portaria', 'bmg_turno_min', 'bmg_rgpd_limpar_portaria') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.f);
    END IF;
  END LOOP;
END;
$privs$;

SELECT cron.schedule('bmg-portaria-retencao-diaria', '20 2 * * *', $cron$SELECT public.bmg_rgpd_limpar_portaria()$cron$);

COMMIT;
