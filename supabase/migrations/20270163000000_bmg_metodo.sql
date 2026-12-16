-- ==============================================================================
-- 20270163000000 — BMG-Services, Fase 2 (1/2): Parâmetros do Método BMG (versões validadas pela Direção) e composição dos pacotes
-- ==============================================================================
-- Aplicada na base RH (uetjghdkwbywbftedtth) pela rhq.ps1, com registo manual em schema_migrations (sem db push).
-- Pedido do utilizador (16/12/2026): fazer as tabelas que faltam ao módulo Edifícios. Desenho: vault/olyvia-edificios/f2-desenho-bd.md.
-- Protótipo: vault/olyvia-edificios/index.html (PARAM_GRUPOS, CFG_DEF, PK_TIERS/PK_DEF, pkServicos, vParametros).
-- Depende das Fases 0, 1 e 3 (20270160000000…140000, 20270162000000…030000).
--
-- O que cria (só objetos NOVOS; nenhuma tabela, coluna, política ou função existente é alterada):
--  · Tabelas: bmg_metodo_param_def (catálogo dos 21 parâmetros, sem valores), bmg_metodo_versoes, bmg_metodo_parametros,
--    bmg_pacote_def (composição Good/Better/Best por versão).
--  · Auxiliares internas: bmg_metodo_em_vigor, bmg_metodo_valores, bmg_metodo_pacotes, bmg_metodo_versao_json.
--  · RPC de escrita: bmg_criar_versao_metodo, bmg_guardar_parametros, bmg_guardar_pacotes_def, bmg_validar_metodo,
--    bmg_apagar_versao_metodo.
--  · RPC de leitura: bmg_ler_metodo.
-- Regras:
--  · Os parâmetros são da BMGest (org_perfil.tipo_negocio='gestao_fm') e do módulo bmg_metodo. Uma versão nasce em rascunho
--    (copiada da validada, se houver); só um rascunho de cada vez por empresa.
--  · Só a Direção valida (bmg.metodo.validar). Ao validar, a anterior passa a «substituida». Só uma validada por empresa.
--    Uma versão validada ou substituída nunca se altera: muda-se com uma versão nova.
--  · Para validar, os 21 parâmetros têm de ter valor dentro dos limites do catálogo.
--  · O orçamento das leads (20270163010000) lê a versão validada; sem validada, calcula com o rascunho e mostra o aviso
--    «valores de exemplo», mas a proposta não sai (gate da etapa Proposta).
-- Erros novos: BMG050–BMG053 (ver f2-desenho-bd.md); reutiliza BMG001–BMG005/BMG009.
-- Reversão: supabase/rascunhos/f2/REVERTER-f2.sql (secção 1).
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_edificios') IS NULL OR to_regclass('public.bmg_contratos') IS NULL
     OR to_regprocedure('public.bmg_exigir(text, uuid, text)') IS NULL
     OR to_regprocedure('public.bmg_orgs_com_perm(text)') IS NULL
     OR to_regprocedure('public.bmg_pode(text, uuid)') IS NULL
     OR to_regprocedure('public.bmg_nome_utilizador()') IS NULL
     OR to_regprocedure('public.bmg_trg_org_modulo()') IS NULL
     OR to_regprocedure('public.bmg_traduzir_erro(text, text, text)') IS NULL
     OR to_regprocedure('public.org_modulo_ativo(uuid, text)') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam as Fases 0, 1 e 3.';
  END IF;
  IF (SELECT count(*) FROM public.anew_permissions WHERE code IN ('bmg.metodo.ver', 'bmg.metodo.editar', 'bmg.metodo.validar')) <> 3 THEN
    RAISE EXCEPTION 'G1: faltam as permissões bmg.metodo.*.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relname IN ('bmg_metodo_param_def', 'bmg_metodo_versoes', 'bmg_metodo_parametros',
                                                           'bmg_pacote_def')) THEN
    RAISE EXCEPTION 'G2: já existem tabelas desta migração.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname IN (
                'bmg_metodo_em_vigor', 'bmg_metodo_valores', 'bmg_metodo_pacotes', 'bmg_metodo_versao_json',
                'bmg_criar_versao_metodo', 'bmg_guardar_parametros', 'bmg_guardar_pacotes_def', 'bmg_validar_metodo',
                'bmg_apagar_versao_metodo', 'bmg_ler_metodo')) THEN
    RAISE EXCEPTION 'G2: já há funções com estes nomes (nunca CREATE OR REPLACE aqui).';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. Tabelas
-- ==============================================================================
-- Catálogo dos parâmetros (estrutura do protótipo; NENHUM valor).
CREATE TABLE public.bmg_metodo_param_def (
  chave        text PRIMARY KEY CHECK (chave ~ '^[a-zA-Z0-9]{2,40}$'),
  grupo        text NOT NULL CHECK (length(grupo) BETWEEN 1 AND 80),
  grupo_ordem  smallint NOT NULL,
  ordem        smallint NOT NULL,
  rotulo       text NOT NULL CHECK (length(rotulo) BETWEEN 1 AND 120),
  unidade      text NOT NULL DEFAULT '' CHECK (length(unidade) <= 20),
  minimo       numeric NOT NULL,
  maximo       numeric NOT NULL,
  CONSTRAINT bmg_metodo_param_def_limites CHECK (minimo <= maximo)
);
COMMENT ON TABLE public.bmg_metodo_param_def IS 'BMG Fase 2: catálogo dos parâmetros do Método BMG (grupos, rótulos, unidades, limites). Sem valores.';

INSERT INTO public.bmg_metodo_param_def (chave, grupo, grupo_ordem, ordem, rotulo, unidade, minimo, maximo) VALUES
  ('margemAlvo',     'Margens',                          1, 1, 'Margem-alvo',                                        '%',     0,   80),
  ('piso',           'Margens',                          1, 2, 'Piso de margem',                                     '%',     0,   80),
  ('margemSub',      'Margens',                          1, 3, 'Margem sobre subcontratos',                          '%',     0,   80),
  ('racio1',         'Rácios de limpeza',                2, 1, 'Cenário 1 · pouco mobiliário',                       'm²/h',  1, 2000),
  ('racio2',         'Rácios de limpeza',                2, 2, 'Cenário 2 · muito mobiliário',                       'm²/h',  1, 2000),
  ('racio3',         'Rácios de limpeza',                2, 3, 'Cenário 3 · só pós-obra',                            'm²/h',  1, 2000),
  ('eurHoraLimpeza', 'Custo por perfil',                 3, 1, 'Limpeza',                                            '€/h',   0,  500),
  ('taxaTecnico',    'Custo por perfil',                 3, 2, 'Técnico de manutenção (BM24)',                       '€/h',   0,  500),
  ('taxaGestor',     'Custo por perfil',                 3, 3, 'Gestor FM',                                          '€/h',   0,  500),
  ('taxaConcierge',  'Custo por perfil',                 3, 4, 'Concierge',                                          '€/h',   0,  500),
  ('supervisao',     'Custo por perfil',                 3, 5, 'Supervisão e consumíveis da limpeza',                '%',     0,  100),
  ('upPremium',      'Uplift por nível',                 4, 1, 'Premium',                                            '%',     0,  100),
  ('upLuxury',       'Uplift por nível',                 4, 2, 'Luxury',                                             '%',     0,  100),
  ('coberturaFolgas','Cobertura e calendário',           5, 1, 'Cobertura de folgas e férias',                       '%',     0,  100),
  ('semanasMes',     'Cobertura e calendário',           5, 2, 'Semanas por mês',                                    '',      4,    5),
  ('segNoturnaMes',  'Cobertura e calendário',           5, 3, 'Segurança noturna subcontratada',                    '€/mês', 0, 100000),
  ('desc2',          'Descontos de integração',          6, 1, 'Com 2 serviços',                                     '%',     0,   50),
  ('desc3',          'Descontos de integração',          6, 2, 'Com 3 ou mais serviços',                             '%',     0,   50),
  ('piqueteUtil',    'Piquete e deslocação',             7, 1, 'Piquete em dias úteis, 9h–18h',                      '€/h',   0, 1000),
  ('piqueteFora',    'Piquete e deslocação',             7, 2, 'Piquete fora de horas, fins de semana e feriados',   '€/h',   0, 1000),
  ('deslocacao',     'Piquete e deslocação',             7, 3, 'Deslocação',                                         '€',     0, 1000);

CREATE TABLE public.bmg_metodo_versoes (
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
  CONSTRAINT bmg_metodo_versoes_id_org_key UNIQUE (id, organization_id),
  CONSTRAINT bmg_metodo_versoes_uq UNIQUE (organization_id, versao),
  CONSTRAINT bmg_metodo_versoes_validada CHECK ((estado = 'rascunho') = (validado_em IS NULL)),
  CONSTRAINT bmg_metodo_versoes_substituida CHECK ((estado = 'substituida') = (substituida_em IS NOT NULL))
);
CREATE UNIQUE INDEX bmg_metodo_versoes_uma_validada_uq ON public.bmg_metodo_versoes (organization_id) WHERE estado = 'validada';
CREATE UNIQUE INDEX bmg_metodo_versoes_um_rascunho_uq ON public.bmg_metodo_versoes (organization_id) WHERE estado = 'rascunho';
CREATE INDEX bmg_metodo_versoes_demo_idx ON public.bmg_metodo_versoes (demo) WHERE demo;
COMMENT ON TABLE public.bmg_metodo_versoes IS
  'BMG Fase 2: versões dos parâmetros do Método BMG (BMGest). rascunho → validada (Direção, bmg.metodo.validar) → substituida. Validada = imutável.';

CREATE TABLE public.bmg_metodo_parametros (
  versao_id        uuid NOT NULL,
  organization_id  uuid NOT NULL,
  chave            text NOT NULL REFERENCES public.bmg_metodo_param_def(chave),
  valor            numeric NOT NULL,
  demo             boolean NOT NULL DEFAULT false,
  PRIMARY KEY (versao_id, chave),
  CONSTRAINT bmg_metodo_parametros_versao_fkey FOREIGN KEY (versao_id, organization_id)
    REFERENCES public.bmg_metodo_versoes(id, organization_id) ON DELETE CASCADE
);
CREATE INDEX bmg_metodo_parametros_org_idx ON public.bmg_metodo_parametros (organization_id);
CREATE INDEX bmg_metodo_parametros_fk_idx ON public.bmg_metodo_parametros (versao_id, organization_id);
CREATE INDEX bmg_metodo_parametros_chave_idx ON public.bmg_metodo_parametros (chave);
COMMENT ON TABLE public.bmg_metodo_parametros IS 'BMG Fase 2: valor de cada parâmetro numa versão. Só por bmg_guardar_parametros (versão em rascunho).';

-- Composição por omissão dos pacotes (por versão). O FM (S1) entra sempre e não se grava aqui.
CREATE TABLE public.bmg_pacote_def (
  versao_id        uuid NOT NULL,
  organization_id  uuid NOT NULL,
  nivel            text NOT NULL CHECK (nivel IN ('Good', 'Better', 'Best')),
  nome             text NOT NULL CHECK (length(btrim(nome)) BETWEEN 1 AND 60),
  modo             text NOT NULL DEFAULT 'automatica' CHECK (modo IN ('automatica', 'escolhida')),
  servicos         text[] NOT NULL DEFAULT '{}'::text[] CHECK (servicos <@ ARRAY['S2', 'S3', 'S4']::text[]),
  descricao        text NULL CHECK (descricao IS NULL OR length(descricao) <= 1000),
  demo             boolean NOT NULL DEFAULT false,
  PRIMARY KEY (versao_id, nivel),
  CONSTRAINT bmg_pacote_def_versao_fkey FOREIGN KEY (versao_id, organization_id)
    REFERENCES public.bmg_metodo_versoes(id, organization_id) ON DELETE CASCADE
);
CREATE INDEX bmg_pacote_def_org_idx ON public.bmg_pacote_def (organization_id);
CREATE INDEX bmg_pacote_def_fk_idx ON public.bmg_pacote_def (versao_id, organization_id);
COMMENT ON TABLE public.bmg_pacote_def IS
  'BMG Fase 2: composição Good/Better/Best da versão. automatica: Good = 1.º serviço pedido pela lead, Better = 2 primeiros, Best = todos; escolhida = os serviços indicados que a lead pediu. S1 FM sempre.';

CREATE TRIGGER trg_bmg_metodo_versoes_updated_at BEFORE UPDATE ON public.bmg_metodo_versoes
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_bmg_metodo_versoes_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_metodo_versoes
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();
CREATE TRIGGER trg_bmg_metodo_parametros_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_metodo_parametros
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();
CREATE TRIGGER trg_bmg_pacote_def_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_pacote_def
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();

REVOKE ALL ON public.bmg_metodo_param_def, public.bmg_metodo_versoes, public.bmg_metodo_parametros, public.bmg_pacote_def
  FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.bmg_metodo_param_def, public.bmg_metodo_versoes, public.bmg_metodo_parametros, public.bmg_pacote_def
  TO authenticated;
GRANT ALL ON public.bmg_metodo_param_def, public.bmg_metodo_versoes, public.bmg_metodo_parametros, public.bmg_pacote_def
  TO service_role;

-- ==============================================================================
-- 2. RLS (só leitura; escrita só por RPC)
-- ==============================================================================
ALTER TABLE public.bmg_metodo_param_def  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_metodo_versoes    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_metodo_parametros ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_pacote_def        ENABLE ROW LEVEL SECURITY;

-- o catálogo (só rótulos) lê-se com bmg.metodo.ver ou bmg.comercial.ver em alguma empresa
CREATE POLICY bmg_metodo_param_def_ler ON public.bmg_metodo_param_def AS PERMISSIVE FOR SELECT TO authenticated
USING ((SELECT EXISTS (SELECT 1 FROM public.bmg_orgs_com_perm('bmg.metodo.ver')))
       OR (SELECT EXISTS (SELECT 1 FROM public.bmg_orgs_com_perm('bmg.comercial.ver'))));
CREATE POLICY bmg_metodo_versoes_ler ON public.bmg_metodo_versoes AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.metodo.ver')));
CREATE POLICY bmg_metodo_parametros_ler ON public.bmg_metodo_parametros AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.metodo.ver')));
CREATE POLICY bmg_pacote_def_ler ON public.bmg_pacote_def AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.metodo.ver'))
       OR organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.comercial.ver')));

-- ==============================================================================
-- 3. Auxiliares internas (sem EXECUTE para clientes)
-- ==============================================================================
-- Versão usada pelo orçamento: a validada; senão o rascunho (com aviso); senão nenhuma.
CREATE FUNCTION public.bmg_metodo_em_vigor(p_org uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT v.id FROM public.bmg_metodo_versoes v
   WHERE v.organization_id = p_org AND v.estado IN ('validada', 'rascunho')
   ORDER BY (v.estado = 'validada') DESC, v.versao DESC LIMIT 1
$function$;

-- {chave: valor} de uma versão (só as chaves com valor).
CREATE FUNCTION public.bmg_metodo_valores(p_versao uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT coalesce(jsonb_object_agg(p.chave, p.valor), '{}'::jsonb) FROM public.bmg_metodo_parametros p WHERE p.versao_id = p_versao
$function$;

-- [{nivel, nome, modo, servicos, descricao}] pela ordem Good, Better, Best.
CREATE FUNCTION public.bmg_metodo_pacotes(p_versao uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT coalesce(jsonb_agg(jsonb_build_object('nivel', d.nivel, 'nome', d.nome, 'modo', d.modo, 'servicos', to_jsonb(d.servicos),
                                               'descricao', d.descricao)
                            ORDER BY array_position(ARRAY['Good', 'Better', 'Best'], d.nivel)), '[]'::jsonb)
    FROM public.bmg_pacote_def d WHERE d.versao_id = p_versao
$function$;

CREATE FUNCTION public.bmg_metodo_versao_json(p_versao uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT jsonb_build_object(
    'id', v.id, 'organization_id', v.organization_id, 'versao', v.versao, 'estado', v.estado, 'nota', v.nota,
    'validado_por_nome', v.validado_por_nome, 'validado_em', v.validado_em, 'substituida_em', v.substituida_em,
    'demo', v.demo, 'created_at', v.created_at,
    'parametros', (SELECT coalesce(jsonb_agg(jsonb_build_object('chave', d.chave, 'grupo', d.grupo, 'rotulo', d.rotulo,
                                                                'unidade', d.unidade, 'minimo', d.minimo, 'maximo', d.maximo,
                                                                'valor', p.valor)
                                             ORDER BY d.grupo_ordem, d.ordem), '[]'::jsonb)
                     FROM public.bmg_metodo_param_def d
                     LEFT JOIN public.bmg_metodo_parametros p ON p.versao_id = v.id AND p.chave = d.chave),
    'em_falta', (SELECT count(*) FROM public.bmg_metodo_param_def d
                  WHERE NOT EXISTS (SELECT 1 FROM public.bmg_metodo_parametros p WHERE p.versao_id = v.id AND p.chave = d.chave)),
    'pacotes', public.bmg_metodo_pacotes(v.id))
  FROM public.bmg_metodo_versoes v WHERE v.id = p_versao
$function$;

-- ==============================================================================
-- 4. RPC de escrita
-- ==============================================================================
-- Nova versão em rascunho, copiada de p_copiar_de (ou da validada; ou vazia com a composição automática).
CREATE FUNCTION public.bmg_criar_versao_metodo(p_org uuid, p_copiar_de uuid DEFAULT NULL, p_nota text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_origem uuid;
  v_id uuid;
  v_n integer;
BEGIN
  PERFORM public.bmg_exigir('bmg.metodo.editar', p_org, 'preparar uma versão do Método BMG');
  IF NOT public.org_modulo_ativo(p_org, 'bmg_metodo')
     OR NOT EXISTS (SELECT 1 FROM public.org_perfil op WHERE op.organization_id = p_org AND op.tipo_negocio = 'gestao_fm') THEN
    RAISE EXCEPTION 'BMG050: O Método BMG é da BMGest (módulo Método BMG).' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_metodo_versoes WHERE organization_id = p_org AND estado = 'rascunho') THEN
    RAISE EXCEPTION 'BMG051: Já há uma versão em rascunho: altere-a ou apague-a antes de criar outra.' USING ERRCODE = '23505';
  END IF;
  IF p_copiar_de IS NOT NULL THEN
    SELECT id INTO v_origem FROM public.bmg_metodo_versoes WHERE id = p_copiar_de AND organization_id = p_org;
    IF v_origem IS NULL THEN RAISE EXCEPTION 'BMG004: Versão do Método BMG não encontrada.' USING ERRCODE = 'P0002'; END IF;
  ELSE
    SELECT id INTO v_origem FROM public.bmg_metodo_versoes WHERE organization_id = p_org AND estado = 'validada';
  END IF;
  IF p_nota IS NOT NULL AND length(p_nota) > 2000 THEN RAISE EXCEPTION 'BMG005: nota demasiado longa.' USING ERRCODE = '22023'; END IF;

  SELECT coalesce(max(versao), 0) + 1 INTO v_n FROM public.bmg_metodo_versoes WHERE organization_id = p_org;
  INSERT INTO public.bmg_metodo_versoes (organization_id, versao, estado, nota, created_by, updated_by)
  VALUES (p_org, v_n, 'rascunho', nullif(btrim(p_nota), ''), auth.uid(), auth.uid())
  RETURNING id INTO v_id;

  IF v_origem IS NOT NULL THEN
    INSERT INTO public.bmg_metodo_parametros (versao_id, organization_id, chave, valor)
    SELECT v_id, p_org, p.chave, p.valor FROM public.bmg_metodo_parametros p WHERE p.versao_id = v_origem;
    INSERT INTO public.bmg_pacote_def (versao_id, organization_id, nivel, nome, modo, servicos, descricao)
    SELECT v_id, p_org, d.nivel, d.nome, d.modo, d.servicos, d.descricao FROM public.bmg_pacote_def d WHERE d.versao_id = v_origem;
  END IF;
  -- composição por omissão do protótipo (PK_DEF) para os níveis que faltarem
  INSERT INTO public.bmg_pacote_def (versao_id, organization_id, nivel, nome, modo, servicos, descricao)
  SELECT v_id, p_org, x.nivel, x.nivel, 'automatica', x.servicos, x.descricao
    FROM (VALUES ('Good',   ARRAY['S3']::text[],             'Facility Management e o serviço principal pedido.'),
                 ('Better', ARRAY['S3', 'S2']::text[],       'Facility Management e os dois primeiros serviços pedidos.'),
                 ('Best',   ARRAY['S3', 'S2', 'S4']::text[], 'Facility Management e todos os serviços pedidos.')) AS x(nivel, servicos, descricao)
   WHERE NOT EXISTS (SELECT 1 FROM public.bmg_pacote_def d WHERE d.versao_id = v_id AND d.nivel = x.nivel);
  RETURN v_id;
END;
$function$;

-- Valores de um rascunho: p_valores = {chave: número | null} (null apaga o valor). Só chaves do catálogo, dentro dos limites.
CREATE FUNCTION public.bmg_guardar_parametros(p_versao uuid, p_valores jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v public.bmg_metodo_versoes%ROWTYPE;
  r record;
  d public.bmg_metodo_param_def%ROWTYPE;
  v_val numeric;
BEGIN
  SELECT * INTO v FROM public.bmg_metodo_versoes WHERE id = p_versao FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Versão do Método BMG não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir('bmg.metodo.editar', v.organization_id, 'alterar os parâmetros do Método BMG');
  IF v.estado <> 'rascunho' THEN
    RAISE EXCEPTION 'BMG052: Uma versão validada não se altera: crie uma versão nova.' USING ERRCODE = '23514';
  END IF;
  IF p_valores IS NULL OR jsonb_typeof(p_valores) <> 'object' THEN
    RAISE EXCEPTION 'BMG005: p_valores tem de ser um objeto {chave: valor}.' USING ERRCODE = '22023';
  END IF;
  FOR r IN SELECT * FROM jsonb_each(p_valores) LOOP
    SELECT * INTO d FROM public.bmg_metodo_param_def WHERE chave = r.key;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG005: parâmetro desconhecido: %.', r.key USING ERRCODE = '22023'; END IF;
    IF jsonb_typeof(r.value) = 'null' THEN
      DELETE FROM public.bmg_metodo_parametros WHERE versao_id = v.id AND chave = r.key;
      CONTINUE;
    END IF;
    IF jsonb_typeof(r.value) NOT IN ('number', 'string') THEN
      RAISE EXCEPTION 'BMG005: %: tem de ser um número.', d.rotulo USING ERRCODE = '22023';
    END IF;
    BEGIN
      v_val := (r.value #>> '{}')::numeric;
    EXCEPTION WHEN OTHERS THEN
      RAISE EXCEPTION 'BMG005: %: tem de ser um número.', d.rotulo USING ERRCODE = '22023';
    END;
    IF v_val < d.minimo OR v_val > d.maximo THEN
      RAISE EXCEPTION 'BMG005: %: tem de estar entre % e %.', d.rotulo, d.minimo, d.maximo USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.bmg_metodo_parametros (versao_id, organization_id, chave, valor, demo)
    VALUES (v.id, v.organization_id, r.key, v_val, v.demo)
    ON CONFLICT (versao_id, chave) DO UPDATE SET valor = EXCLUDED.valor;
  END LOOP;
  UPDATE public.bmg_metodo_versoes SET updated_by = auth.uid() WHERE id = v.id;
  RETURN public.bmg_metodo_versao_json(v.id);
END;
$function$;

-- Composição dos pacotes de um rascunho: p_pacotes = [{nivel, nome, modo, servicos[], descricao}] (só os níveis indicados mudam).
CREATE FUNCTION public.bmg_guardar_pacotes_def(p_versao uuid, p_pacotes jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v public.bmg_metodo_versoes%ROWTYPE;
  e jsonb;
  v_nivel text;
  v_serv text[];
  v_modo text;
  v_c text;
BEGIN
  SELECT * INTO v FROM public.bmg_metodo_versoes WHERE id = p_versao FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Versão do Método BMG não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir('bmg.metodo.editar', v.organization_id, 'alterar a composição dos pacotes');
  IF v.estado <> 'rascunho' THEN
    RAISE EXCEPTION 'BMG052: Uma versão validada não se altera: crie uma versão nova.' USING ERRCODE = '23514';
  END IF;
  IF p_pacotes IS NULL OR jsonb_typeof(p_pacotes) <> 'array' THEN
    RAISE EXCEPTION 'BMG005: p_pacotes tem de ser uma lista.' USING ERRCODE = '22023';
  END IF;
  FOR e IN SELECT * FROM jsonb_array_elements(p_pacotes) LOOP
    v_nivel := e ->> 'nivel';
    IF v_nivel IS NULL OR v_nivel NOT IN ('Good', 'Better', 'Best') THEN
      RAISE EXCEPTION 'BMG005: nivel inválido (Good, Better ou Best).' USING ERRCODE = '22023';
    END IF;
    v_modo := coalesce(nullif(e ->> 'modo', ''), 'automatica');
    IF v_modo NOT IN ('automatica', 'escolhida') THEN
      RAISE EXCEPTION 'BMG005: modo inválido (automatica ou escolhida).' USING ERRCODE = '22023';
    END IF;
    v_serv := ARRAY(SELECT DISTINCT x FROM jsonb_array_elements_text(coalesce(e -> 'servicos', '[]'::jsonb)) x ORDER BY x);
    IF NOT (v_serv <@ ARRAY['S2', 'S3', 'S4']::text[]) THEN
      RAISE EXCEPTION 'BMG005: serviços do pacote: só S2, S3 e S4 (o S1 FM entra sempre).' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.bmg_pacote_def AS d (versao_id, organization_id, nivel, nome, modo, servicos, descricao, demo)
    VALUES (v.id, v.organization_id, v_nivel, coalesce(nullif(btrim(e ->> 'nome'), ''), v_nivel), v_modo, v_serv,
            nullif(btrim(e ->> 'descricao'), ''), v.demo)
    ON CONFLICT (versao_id, nivel) DO UPDATE
       SET nome = EXCLUDED.nome, modo = EXCLUDED.modo, servicos = EXCLUDED.servicos, descricao = EXCLUDED.descricao;
  END LOOP;
  UPDATE public.bmg_metodo_versoes SET updated_by = auth.uid() WHERE id = v.id;
  RETURN public.bmg_metodo_versao_json(v.id);
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22001', '23505') THEN RAISE; END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
  RETURN NULL;
END;
$function$;

-- Validar (Direção): os 21 parâmetros preenchidos; a validada anterior passa a substituída.
CREATE FUNCTION public.bmg_validar_metodo(p_versao uuid, p_nota text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v public.bmg_metodo_versoes%ROWTYPE;
  v_falta text;
BEGIN
  SELECT * INTO v FROM public.bmg_metodo_versoes WHERE id = p_versao FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Versão do Método BMG não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir('bmg.metodo.validar', v.organization_id, 'validar o Método BMG (Direção)');
  IF v.estado <> 'rascunho' THEN
    RAISE EXCEPTION 'BMG052: Esta versão já foi validada.' USING ERRCODE = '23514';
  END IF;
  SELECT string_agg(d.rotulo, ', ' ORDER BY d.grupo_ordem, d.ordem) INTO v_falta FROM public.bmg_metodo_param_def d
   WHERE NOT EXISTS (SELECT 1 FROM public.bmg_metodo_parametros p WHERE p.versao_id = v.id AND p.chave = d.chave);
  IF v_falta IS NOT NULL THEN
    RAISE EXCEPTION 'BMG053: Faltam parâmetros para validar: %.', v_falta USING ERRCODE = '23514';
  END IF;
  IF (SELECT count(*) FROM public.bmg_pacote_def WHERE versao_id = v.id) <> 3 THEN
    RAISE EXCEPTION 'BMG053: Falta a composição dos 3 pacotes.' USING ERRCODE = '23514';
  END IF;
  IF (SELECT valor FROM public.bmg_metodo_parametros WHERE versao_id = v.id AND chave = 'piso')
     > (SELECT valor FROM public.bmg_metodo_parametros WHERE versao_id = v.id AND chave = 'margemAlvo') THEN
    RAISE EXCEPTION 'BMG053: O piso de margem não pode ser maior do que a margem-alvo.' USING ERRCODE = '23514';
  END IF;

  UPDATE public.bmg_metodo_versoes SET estado = 'substituida', substituida_em = now(), updated_by = auth.uid()
   WHERE organization_id = v.organization_id AND estado = 'validada';
  UPDATE public.bmg_metodo_versoes
     SET estado = 'validada', validado_em = now(), validado_por = auth.uid(),
         validado_por_nome = coalesce(public.bmg_nome_utilizador(), 'Direção'),
         nota = coalesce(nullif(btrim(p_nota), ''), nota), updated_by = auth.uid()
   WHERE id = v.id;
  RETURN public.bmg_metodo_versao_json(v.id);
END;
$function$;

-- Apagar um rascunho (nunca uma versão validada ou substituída: os orçamentos guardam a versão com que foram feitos).
CREATE FUNCTION public.bmg_apagar_versao_metodo(p_versao uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v public.bmg_metodo_versoes%ROWTYPE;
BEGIN
  SELECT * INTO v FROM public.bmg_metodo_versoes WHERE id = p_versao FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Versão do Método BMG não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir('bmg.metodo.editar', v.organization_id, 'apagar uma versão do Método BMG');
  IF v.estado <> 'rascunho' THEN
    RAISE EXCEPTION 'BMG052: Só se apaga uma versão em rascunho.' USING ERRCODE = '23514';
  END IF;
  DELETE FROM public.bmg_metodo_versoes WHERE id = v.id;
END;
$function$;

-- ==============================================================================
-- 5. RPC de leitura
-- ==============================================================================
-- {em_vigor (id), validada (bool), versoes:[resumo], versao:{…detalhe…}, pode_editar, pode_validar}.
-- p_versao NULL = a versão em vigor (validada, senão o rascunho).
CREATE FUNCTION public.bmg_ler_metodo(p_org uuid, p_versao uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_id uuid;
BEGIN
  PERFORM public.bmg_exigir('bmg.metodo.ver', p_org, 'ver o Método BMG');
  v_id := coalesce(p_versao, public.bmg_metodo_em_vigor(p_org));
  IF p_versao IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.bmg_metodo_versoes WHERE id = p_versao AND organization_id = p_org) THEN
    RAISE EXCEPTION 'BMG004: Versão do Método BMG não encontrada.' USING ERRCODE = 'P0002';
  END IF;
  RETURN jsonb_build_object(
    'em_vigor', public.bmg_metodo_em_vigor(p_org),
    'validada', EXISTS (SELECT 1 FROM public.bmg_metodo_versoes WHERE organization_id = p_org AND estado = 'validada'),
    'versoes', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', v.id, 'versao', v.versao, 'estado', v.estado, 'nota', v.nota,
                                                             'validado_por_nome', v.validado_por_nome, 'validado_em', v.validado_em,
                                                             'substituida_em', v.substituida_em, 'demo', v.demo)
                                          ORDER BY v.versao DESC), '[]'::jsonb)
                  FROM public.bmg_metodo_versoes v WHERE v.organization_id = p_org),
    'versao', CASE WHEN v_id IS NULL THEN NULL ELSE public.bmg_metodo_versao_json(v_id) END,
    'pode_editar', public.bmg_pode('bmg.metodo.editar', p_org),
    'pode_validar', public.bmg_pode('bmg.metodo.validar', p_org));
END;
$function$;

-- ==============================================================================
-- 6. Privilégios das funções
-- ==============================================================================
DO $privs$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT p.oid::regprocedure AS f, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname IN (
              'bmg_metodo_em_vigor', 'bmg_metodo_valores', 'bmg_metodo_pacotes', 'bmg_metodo_versao_json',
              'bmg_criar_versao_metodo', 'bmg_guardar_parametros', 'bmg_guardar_pacotes_def', 'bmg_validar_metodo',
              'bmg_apagar_versao_metodo', 'bmg_ler_metodo') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.f);
    IF r.proname IN ('bmg_criar_versao_metodo', 'bmg_guardar_parametros', 'bmg_guardar_pacotes_def', 'bmg_validar_metodo',
                     'bmg_apagar_versao_metodo', 'bmg_ler_metodo') THEN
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
  IF (SELECT count(*) FROM public.bmg_metodo_param_def) <> 21 THEN RAISE EXCEPTION 'V1: catálogo com % parâmetros (esperado 21).',
       (SELECT count(*) FROM public.bmg_metodo_param_def); END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_metodo_versoes) THEN RAISE EXCEPTION 'V1: esta migração não grava versões.'; END IF;
  IF has_table_privilege('anon', 'public.bmg_metodo_versoes', 'SELECT')
     OR has_table_privilege('authenticated', 'public.bmg_metodo_versoes', 'INSERT,UPDATE,DELETE')
     OR has_table_privilege('authenticated', 'public.bmg_metodo_parametros', 'INSERT,UPDATE,DELETE')
     OR has_table_privilege('authenticated', 'public.bmg_pacote_def', 'INSERT,UPDATE,DELETE')
     OR has_table_privilege('authenticated', 'public.bmg_metodo_param_def', 'INSERT,UPDATE,DELETE') THEN
    RAISE EXCEPTION 'V2: privilégios de tabela a mais.';
  END IF;
  IF has_function_privilege('authenticated', 'public.bmg_metodo_valores(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_ler_metodo(uuid, uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V3: privilégios de função a mais.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relname LIKE 'bmg\_%' AND c.relkind = 'r' AND NOT c.relrowsecurity) THEN
    RAISE EXCEPTION 'V4: há tabelas bmg_* sem RLS.';
  END IF;
END;
$verificar$;

COMMIT;
