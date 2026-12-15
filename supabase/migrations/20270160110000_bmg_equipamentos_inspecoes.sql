-- ==============================================================================
-- 20270160110000 — BMG-Services, Fase 1 (2/3): equipamentos e inspeções obrigatórias
-- ==============================================================================
-- Plano: vault/olyvia-edificios/plano-implementacao-rh-pessoas.md (Fase 1); modelo-dados-bmg.md 3.1. Contrato: CONTRATO-fase1.md.
-- RASCUNHO (15/12/2026): ainda não aprovado. Depende de 20270160100000.
--
-- O que cria (só objetos NOVOS):
--  · bmg_equipamentos, bmg_inspecoes (organization_id = empresa executora, normalmente a BM24, ligada ao edifício:
--    FK composta (edificio_id, organization_id) → bmg_edificio_orgs).
--  · RPC: bmg_guardar_equipamento, bmg_apagar_equipamento, bmg_guardar_inspecao, bmg_apagar_inspecao.
-- Leitura (RLS): bmg.manutencao.ver na empresa da linha, OU bmg.edificios.ver na dona do edifício (a BMGest vê tudo nos seus).
-- Custos: bmg_equipamentos.custo_visita NÃO tem GRANT SELECT para authenticated (privilégio por coluna); só sai pelas RPC de
-- leitura com bmg.custos.ver na empresa do equipamento.
-- Reversão: DROP FUNCTION das 4 RPC; DROP TABLE bmg_inspecoes, bmg_equipamentos.
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_edificio_orgs') IS NULL OR to_regprocedure('public.bmg_exigir(text, uuid, text)') IS NULL THEN
    RAISE EXCEPTION 'G1: falta 20270160100000.';
  END IF;
  IF to_regclass('public.bmg_equipamentos') IS NOT NULL OR to_regclass('public.bmg_inspecoes') IS NOT NULL THEN
    RAISE EXCEPTION 'G2: bmg_equipamentos / bmg_inspecoes já existem.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname IN ('bmg_guardar_equipamento', 'bmg_apagar_equipamento',
                                                           'bmg_guardar_inspecao', 'bmg_apagar_inspecao')) THEN
    RAISE EXCEPTION 'G2: já há funções com estes nomes.';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. Tabelas
-- ==============================================================================
CREATE TABLE public.bmg_equipamentos (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id   uuid NOT NULL,
  edificio_id       uuid NOT NULL,
  espaco_id         uuid NULL,
  nome              text NOT NULL CHECK (length(btrim(nome)) BETWEEN 1 AND 150),
  tipo              text NOT NULL DEFAULT 'outro' CHECK (tipo IN ('elevador', 'bomba_agua', 'portao_garagem', 'quadro_eletrico', 'avac',
                                                                 'extintores', 'grupo_gerador', 'videoporteiro', 'outro')),
  marca             text NULL CHECK (marca IS NULL OR length(marca) <= 150),
  ultima_revisao    date NULL,
  proxima_revisao   date NULL,
  estado            text NOT NULL DEFAULT 'operacional' CHECK (estado IN ('operacional', 'revisao_agendada', 'avariado', 'fora_servico')),
  tecnico_pessoa_id uuid NULL,
  visitas_ano       smallint NULL CHECK (visitas_ano IS NULL OR visitas_ano BETWEEN 0 AND 365),
  subcontratado     boolean NOT NULL DEFAULT false,
  custo_visita      numeric(10,2) NULL CHECK (custo_visita IS NULL OR custo_visita >= 0),
  notas             text NULL CHECK (notas IS NULL OR length(notas) <= 2000),
  demo              boolean NOT NULL DEFAULT false,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  created_by        uuid NULL,
  updated_by        uuid NULL,
  CONSTRAINT bmg_equipamentos_id_org_key UNIQUE (id, organization_id),
  CONSTRAINT bmg_equipamentos_id_edificio_key UNIQUE (id, edificio_id),
  CONSTRAINT bmg_equipamentos_ligacao_fkey FOREIGN KEY (edificio_id, organization_id)
    REFERENCES public.bmg_edificio_orgs(edificio_id, organization_id),
  CONSTRAINT bmg_equipamentos_espaco_fkey FOREIGN KEY (espaco_id, edificio_id)
    REFERENCES public.bmg_espacos(id, edificio_id) ON DELETE SET NULL (espaco_id),
  CONSTRAINT bmg_equipamentos_tecnico_fkey FOREIGN KEY (tecnico_pessoa_id, organization_id)
    REFERENCES public.pessoas(id, organization_id) ON DELETE SET NULL (tecnico_pessoa_id)
);
CREATE INDEX bmg_equipamentos_org_idx ON public.bmg_equipamentos (organization_id);
CREATE INDEX bmg_equipamentos_edificio_org_idx ON public.bmg_equipamentos (edificio_id, organization_id);
CREATE INDEX bmg_equipamentos_espaco_idx ON public.bmg_equipamentos (espaco_id) WHERE espaco_id IS NOT NULL;
CREATE INDEX bmg_equipamentos_tecnico_idx ON public.bmg_equipamentos (tecnico_pessoa_id) WHERE tecnico_pessoa_id IS NOT NULL;
COMMENT ON TABLE public.bmg_equipamentos IS 'BMG Fase 1: equipamentos do edifício (empresa executora, normalmente BM24). custo_visita só por RPC com bmg.custos.ver.';

CREATE TABLE public.bmg_inspecoes (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id    uuid NOT NULL,
  edificio_id        uuid NOT NULL,
  tipo               text NOT NULL CHECK (length(btrim(tipo)) BETWEEN 1 AND 120),
  equipamento_id     uuid NULL,
  entidade_inspetora text NULL CHECK (entidade_inspetora IS NULL OR length(entidade_inspetora) <= 150),
  ultima             date NULL,
  validade           date NULL,
  tecnico_pessoa_id  uuid NULL,
  notas              text NULL CHECK (notas IS NULL OR length(notas) <= 2000),
  demo               boolean NOT NULL DEFAULT false,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  created_by         uuid NULL,
  updated_by         uuid NULL,
  CONSTRAINT bmg_inspecoes_ligacao_fkey FOREIGN KEY (edificio_id, organization_id)
    REFERENCES public.bmg_edificio_orgs(edificio_id, organization_id),
  CONSTRAINT bmg_inspecoes_equipamento_fkey FOREIGN KEY (equipamento_id, edificio_id)
    REFERENCES public.bmg_equipamentos(id, edificio_id) ON DELETE SET NULL (equipamento_id),
  CONSTRAINT bmg_inspecoes_tecnico_fkey FOREIGN KEY (tecnico_pessoa_id, organization_id)
    REFERENCES public.pessoas(id, organization_id) ON DELETE SET NULL (tecnico_pessoa_id)
);
CREATE INDEX bmg_inspecoes_org_idx ON public.bmg_inspecoes (organization_id);
CREATE INDEX bmg_inspecoes_edificio_org_idx ON public.bmg_inspecoes (edificio_id, organization_id);
CREATE INDEX bmg_inspecoes_equipamento_idx ON public.bmg_inspecoes (equipamento_id) WHERE equipamento_id IS NOT NULL;
CREATE INDEX bmg_inspecoes_tecnico_idx ON public.bmg_inspecoes (tecnico_pessoa_id) WHERE tecnico_pessoa_id IS NOT NULL;
COMMENT ON TABLE public.bmg_inspecoes IS 'BMG Fase 1: inspeções obrigatórias (equipamento NULL = instalação do edifício).';

CREATE TRIGGER trg_bmg_equipamentos_updated_at BEFORE UPDATE ON public.bmg_equipamentos
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_bmg_inspecoes_updated_at BEFORE UPDATE ON public.bmg_inspecoes
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_bmg_equipamentos_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_equipamentos
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();
CREATE TRIGGER trg_bmg_inspecoes_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_inspecoes
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();

REVOKE ALL ON public.bmg_equipamentos, public.bmg_inspecoes FROM PUBLIC, anon, authenticated;
-- equipamentos: todas as colunas MENOS custo_visita
GRANT SELECT (id, organization_id, edificio_id, espaco_id, nome, tipo, marca, ultima_revisao, proxima_revisao, estado,
              tecnico_pessoa_id, visitas_ano, subcontratado, notas, demo, created_at, updated_at, created_by, updated_by)
  ON public.bmg_equipamentos TO authenticated;
GRANT SELECT ON public.bmg_inspecoes TO authenticated;
GRANT ALL ON public.bmg_equipamentos, public.bmg_inspecoes TO service_role;

ALTER TABLE public.bmg_equipamentos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_inspecoes    ENABLE ROW LEVEL SECURITY;

CREATE POLICY bmg_equipamentos_ler ON public.bmg_equipamentos AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.manutencao.ver'))
       OR edificio_id IN (SELECT public.bmg_edificios_dono_perm('bmg.edificios.ver')));

CREATE POLICY bmg_inspecoes_ler ON public.bmg_inspecoes AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.manutencao.ver'))
       OR edificio_id IN (SELECT public.bmg_edificios_dono_perm('bmg.edificios.ver')));

-- ==============================================================================
-- 2. RPC
-- ==============================================================================
CREATE FUNCTION public.bmg_guardar_equipamento(p_dados jsonb)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_q public.bmg_equipamentos%ROWTYPE;
  v_org uuid; v_ed uuid;
  v_c text;
BEGIN
  IF v_id IS NULL THEN
    v_org := nullif(p ->> 'organization_id', '')::uuid;
    v_ed  := nullif(p ->> 'edificio_id', '')::uuid;
    PERFORM public.bmg_exigir('bmg.manutencao.editar', v_org, 'editar equipamentos');
    IF NOT EXISTS (SELECT 1 FROM public.bmg_edificios WHERE id = v_ed AND deleted_at IS NULL) THEN
      RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.bmg_edificio_orgs WHERE edificio_id = v_ed AND organization_id = v_org
                      AND (ate IS NULL OR ate >= current_date)) THEN
      RAISE EXCEPTION 'BMG006: A empresa não está ligada a este edifício.' USING ERRCODE = '23514';
    END IF;
    IF nullif(btrim(p ->> 'nome'), '') IS NULL THEN RAISE EXCEPTION 'BMG005: nome é obrigatório.' USING ERRCODE = '22023'; END IF;
    INSERT INTO public.bmg_equipamentos (organization_id, edificio_id, nome, demo, created_by, updated_by)
    VALUES (v_org, v_ed, btrim(p ->> 'nome'), (SELECT demo FROM public.bmg_edificios WHERE id = v_ed), auth.uid(), auth.uid())
    RETURNING id INTO v_id;
  ELSE
    SELECT * INTO v_q FROM public.bmg_equipamentos WHERE id = v_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Equipamento não encontrado.' USING ERRCODE = 'P0002'; END IF;
    v_org := v_q.organization_id; v_ed := v_q.edificio_id;
    PERFORM public.bmg_exigir('bmg.manutencao.editar', v_org, 'editar equipamentos');
    IF p ? 'nome' AND nullif(btrim(p ->> 'nome'), '') IS NULL THEN RAISE EXCEPTION 'BMG005: nome é obrigatório.' USING ERRCODE = '22023'; END IF;
  END IF;
  IF p ? 'custo_visita' AND NOT public.bmg_pode('bmg.custos.ver', v_org) THEN
    RAISE EXCEPTION 'BMG002: Sem permissão para alterar custos nesta empresa.' USING ERRCODE = '42501';
  END IF;
  IF nullif(p ->> 'tecnico_pessoa_id', '') IS NOT NULL AND NOT public.bmg_pessoa_ativa((p ->> 'tecnico_pessoa_id')::uuid, v_org) THEN
    RAISE EXCEPTION 'BMG014: O responsável tem de ser uma pessoa ativa da empresa.' USING ERRCODE = '23514';
  END IF;
  IF nullif(p ->> 'espaco_id', '') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.bmg_espacos WHERE id = (p ->> 'espaco_id')::uuid AND edificio_id = v_ed) THEN
    RAISE EXCEPTION 'BMG004: Espaço não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.bmg_equipamentos q SET
    nome              = CASE WHEN p ? 'nome'              THEN btrim(p ->> 'nome') ELSE q.nome END,
    espaco_id         = CASE WHEN p ? 'espaco_id'         THEN nullif(p ->> 'espaco_id', '')::uuid ELSE q.espaco_id END,
    tipo              = CASE WHEN p ? 'tipo'              THEN coalesce(p ->> 'tipo', 'outro') ELSE q.tipo END,
    marca             = CASE WHEN p ? 'marca'             THEN nullif(btrim(p ->> 'marca'), '') ELSE q.marca END,
    ultima_revisao    = CASE WHEN p ? 'ultima_revisao'    THEN nullif(p ->> 'ultima_revisao', '')::date ELSE q.ultima_revisao END,
    proxima_revisao   = CASE WHEN p ? 'proxima_revisao'   THEN nullif(p ->> 'proxima_revisao', '')::date ELSE q.proxima_revisao END,
    estado            = CASE WHEN p ? 'estado'            THEN coalesce(p ->> 'estado', 'operacional') ELSE q.estado END,
    tecnico_pessoa_id = CASE WHEN p ? 'tecnico_pessoa_id' THEN nullif(p ->> 'tecnico_pessoa_id', '')::uuid ELSE q.tecnico_pessoa_id END,
    visitas_ano       = CASE WHEN p ? 'visitas_ano'       THEN (p ->> 'visitas_ano')::smallint ELSE q.visitas_ano END,
    subcontratado     = CASE WHEN p ? 'subcontratado'     THEN coalesce((p ->> 'subcontratado')::boolean, false) ELSE q.subcontratado END,
    custo_visita      = CASE WHEN p ? 'custo_visita'      THEN (p ->> 'custo_visita')::numeric ELSE q.custo_visita END,
    notas             = CASE WHEN p ? 'notas'             THEN nullif(p ->> 'notas', '') ELSE q.notas END,
    updated_by        = auth.uid()
  WHERE q.id = v_id;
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

CREATE FUNCTION public.bmg_apagar_equipamento(p_id uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_org uuid;
BEGIN
  SELECT organization_id INTO v_org FROM public.bmg_equipamentos WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Equipamento não encontrado.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir('bmg.manutencao.editar', v_org, 'apagar equipamentos');
  DELETE FROM public.bmg_equipamentos WHERE id = p_id;   -- inspeções/ocorrências: equipamento_id passa a NULL
END;
$function$;

CREATE FUNCTION public.bmg_guardar_inspecao(p_dados jsonb)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_i public.bmg_inspecoes%ROWTYPE;
  v_org uuid; v_ed uuid;
  v_c text;
BEGIN
  IF v_id IS NULL THEN
    v_org := nullif(p ->> 'organization_id', '')::uuid;
    v_ed  := nullif(p ->> 'edificio_id', '')::uuid;
    PERFORM public.bmg_exigir('bmg.manutencao.editar', v_org, 'editar inspeções');
    IF NOT EXISTS (SELECT 1 FROM public.bmg_edificios WHERE id = v_ed AND deleted_at IS NULL) THEN
      RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.bmg_edificio_orgs WHERE edificio_id = v_ed AND organization_id = v_org
                      AND (ate IS NULL OR ate >= current_date)) THEN
      RAISE EXCEPTION 'BMG006: A empresa não está ligada a este edifício.' USING ERRCODE = '23514';
    END IF;
    IF nullif(btrim(p ->> 'tipo'), '') IS NULL THEN RAISE EXCEPTION 'BMG005: tipo é obrigatório.' USING ERRCODE = '22023'; END IF;
    INSERT INTO public.bmg_inspecoes (organization_id, edificio_id, tipo, demo, created_by, updated_by)
    VALUES (v_org, v_ed, btrim(p ->> 'tipo'), (SELECT demo FROM public.bmg_edificios WHERE id = v_ed), auth.uid(), auth.uid())
    RETURNING id INTO v_id;
  ELSE
    SELECT * INTO v_i FROM public.bmg_inspecoes WHERE id = v_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Inspeção não encontrada.' USING ERRCODE = 'P0002'; END IF;
    v_org := v_i.organization_id; v_ed := v_i.edificio_id;
    PERFORM public.bmg_exigir('bmg.manutencao.editar', v_org, 'editar inspeções');
    IF p ? 'tipo' AND nullif(btrim(p ->> 'tipo'), '') IS NULL THEN RAISE EXCEPTION 'BMG005: tipo é obrigatório.' USING ERRCODE = '22023'; END IF;
  END IF;
  IF nullif(p ->> 'tecnico_pessoa_id', '') IS NOT NULL AND NOT public.bmg_pessoa_ativa((p ->> 'tecnico_pessoa_id')::uuid, v_org) THEN
    RAISE EXCEPTION 'BMG014: O responsável tem de ser uma pessoa ativa da empresa.' USING ERRCODE = '23514';
  END IF;
  IF nullif(p ->> 'equipamento_id', '') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.bmg_equipamentos WHERE id = (p ->> 'equipamento_id')::uuid AND edificio_id = v_ed) THEN
    RAISE EXCEPTION 'BMG004: Equipamento não encontrado.' USING ERRCODE = 'P0002';
  END IF;

  UPDATE public.bmg_inspecoes i SET
    tipo               = CASE WHEN p ? 'tipo'               THEN btrim(p ->> 'tipo') ELSE i.tipo END,
    equipamento_id     = CASE WHEN p ? 'equipamento_id'     THEN nullif(p ->> 'equipamento_id', '')::uuid ELSE i.equipamento_id END,
    entidade_inspetora = CASE WHEN p ? 'entidade_inspetora' THEN nullif(btrim(p ->> 'entidade_inspetora'), '') ELSE i.entidade_inspetora END,
    ultima             = CASE WHEN p ? 'ultima'             THEN nullif(p ->> 'ultima', '')::date ELSE i.ultima END,
    validade           = CASE WHEN p ? 'validade'           THEN nullif(p ->> 'validade', '')::date ELSE i.validade END,
    tecnico_pessoa_id  = CASE WHEN p ? 'tecnico_pessoa_id'  THEN nullif(p ->> 'tecnico_pessoa_id', '')::uuid ELSE i.tecnico_pessoa_id END,
    notas              = CASE WHEN p ? 'notas'              THEN nullif(p ->> 'notas', '') ELSE i.notas END,
    updated_by         = auth.uid()
  WHERE i.id = v_id;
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

CREATE FUNCTION public.bmg_apagar_inspecao(p_id uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_org uuid;
BEGIN
  SELECT organization_id INTO v_org FROM public.bmg_inspecoes WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Inspeção não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir('bmg.manutencao.editar', v_org, 'apagar inspeções');
  DELETE FROM public.bmg_inspecoes WHERE id = p_id;
END;
$function$;

DO $privs$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT p.oid::regprocedure AS f FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname IN ('bmg_guardar_equipamento', 'bmg_apagar_equipamento',
                                                         'bmg_guardar_inspecao', 'bmg_apagar_inspecao') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', r.f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', r.f);
  END LOOP;
END;
$privs$;

DO $verificar$
BEGIN
  IF has_column_privilege('authenticated', 'public.bmg_equipamentos', 'custo_visita', 'SELECT') THEN
    RAISE EXCEPTION 'V1: custo_visita não pode ser legível diretamente.';
  END IF;
  IF has_table_privilege('authenticated', 'public.bmg_equipamentos', 'INSERT,UPDATE,DELETE')
     OR has_table_privilege('authenticated', 'public.bmg_inspecoes', 'INSERT,UPDATE,DELETE')
     OR has_table_privilege('anon', 'public.bmg_inspecoes', 'SELECT') THEN
    RAISE EXCEPTION 'V2: privilégios de tabela a mais.';
  END IF;
END;
$verificar$;

COMMIT;
