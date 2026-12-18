-- ==============================================================================
-- 20270166700000 — BMG-Services: «Área do técnico» (o técnico vê só as suas tarefas do dia e marca-as feitas)
-- ==============================================================================
-- Aprovada pelo utilizador (18/12/2026) para a base de RH.
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção, a seguir a 20270166600000.
--
-- Decisões (utilizador, 18/12): feita = concluída (sem validação); anular: o próprio até 24 h, a gestão sempre; fotografias
-- opcionais na limpeza e na manutenção; revisão feita = registo + próxima (dia + 365/visitas_ano, arredondado; sem visitas_ano
-- não mexe na próxima); inspeção feita = registo + `ultima` (validade nova só se o técnico a indicar); resultado «anomalia» abre
-- uma ocorrência corretiva (origem equipa, responsável = o técnico) ligada ao registo; entrada/saída do turno = ponto do RH
-- (rpc_hr_picar, nada aqui); técnicos ficam só com RH + área técnica.
--
-- O que faz:
--  1. Tabela nova bmg_manutencao_registos (revisão/inspeção feita; um registo ativo por linha e dia; anula-se, nunca se apaga;
--     guarda ultima/proxima antes e depois para repor ao anular). RLS: lê quem lê equipamentos/inspeções da linha
--     (manutencao.ver na empresa da linha OU edificios.ver na dona) OU a própria pessoa do registo. Escrita só por RPC.
--  2. bmg_limpeza_registos ganha `fotos jsonb NOT NULL DEFAULT '[]'` (array de caminhos no storage).
--  3. Storage: o bucket EXISTENTE bmg-fotos ganha 3 políticas NOVAS só para o prefixo
--     area-tecnico/{organization_id}/{pessoa_id}/{uuid}.jpg|jpeg|png|webp:
--       carregar: bmg.tecnico.area na empresa (módulo ativo) e {pessoa_id} = a ficha do RH da sessão nessa empresa;
--       ler: o próprio, ou quem lê um registo (limpeza/manutenção) que tenha esse caminho em `fotos`;
--       apagar: o próprio, enquanto o ficheiro não estiver em nenhum registo.
--     As políticas existentes (bmg_fotos_*, bmg_oc_fotos_storage_*) não mudam (os padrões não se sobrepõem).
--  4. Permissões novas bmg.tecnico.area e bmg.manutencao.registar (padrão de 20270164000000) e papéis:
--       executantes  BM24 tecnico_de_manutencao, BMClean tecnico_de_limpeza, BMGest concierge, BMConcierge tecnico_de_concierge:
--                    + bmg.tecnico.area (+ bmg.manutencao.registar no técnico de manutenção);
--                    − bmg.edificios.ver, ocorrencias.ver, limpeza.ver, manutencao.ver, manutencao.editar, concierge.ver, ocorrencias.criar
--       responsáveis responsavel_bmclean, responsavel_bm24, gestor_fm, direcao_bmg: + tecnico.area + manutencao.registar
--       Grupo BMLar org_admin/org_editor e super_admin/system_admin globais: + as duas (como em F4: quem gere papéis só dá o que tem)
--     Guarda: nenhum papel tocado pode ter associações ativas (hoje 0) nem fora do Grupo BMLar.
--  5. Funções:
--       NOVAS  bmg_ler_meu_dia(date), bmg_registar_manutencao_feita(text, uuid, text, text, jsonb, date, date, text),
--              bmg_anular_registo_manutencao(uuid, text); auxiliares bmg_pessoas_da_sessao(), bmg_exigir_executar_oc(uuid, uuid, text),
--              bmg_at_validar_fotos(jsonb), bmg_at_fotos_pode_ler/escrever/apagar(text).
--       bmg_limpeza_feita: DROP + CREATE com p_fotos jsonb DEFAULT NULL no fim; quem só tem registar (sem editar) só regista
--              tarefas de que é responsável (ou que um ajuste da Agenda lhe passou nesse dia) e só em seu nome.
--       Ocorrências (bmg_mudar_estado_ocorrencia, bmg_nota_ocorrencia, bmg_aplicar_material, bmg_registar_foto_ocorrencia):
--              a chamada bmg_exigir_executar(o.organization_id, …) passa a bmg_exigir_executar_oc(o.organization_id,
--              o.responsavel_pessoa_id, …): quem tem executar mas não tem ver nem editar na empresa só atua nas ocorrências de que
--              é responsável. Quem tem ver/editar: igual. Substituição textual da definição VIVA (guardada pelo md5).
--       bmg_ler_agenda: so_proprio passa a aceitar bmg.tecnico.area além de bmg.edificios.ver (senão o técnico perdia a agenda).
--              Substituição textual de uma linha na definição VIVA (guardada pelo md5).
--
-- Códigos de erro novos: BMG150 (já registado nesse dia), BMG153 (fotografias inválidas). Reutilizados: BMG001/002/003/004/005,
-- BMG063 (data fora de hoje…-30 dias), BMG068 (já anulado).
--
-- Reversão:
--   DROP POLICY bmg_at_fotos_storage_ler/criar/apagar ON storage.objects;
--   DROP FUNCTION bmg_ler_meu_dia(date), bmg_registar_manutencao_feita(text, uuid, text, text, jsonb, date, date, text),
--                 bmg_anular_registo_manutencao(uuid, text), bmg_at_fotos_pode_ler(text), bmg_at_fotos_pode_escrever(text),
--                 bmg_at_fotos_pode_apagar(text), bmg_at_validar_fotos(jsonb);
--   nas 4 funções de ocorrências e em bmg_ler_agenda: a substituição inversa (secção 6); DROP FUNCTION bmg_exigir_executar_oc(uuid, uuid, text);
--   DROP FUNCTION bmg_limpeza_feita(uuid, date, uuid, text, jsonb) e recriar a de 20270164010000 (+ grants);
--   DROP TABLE bmg_manutencao_registos; DROP FUNCTION bmg_pessoas_da_sessao();
--   ALTER TABLE bmg_limpeza_registos DROP COLUMN fotos;
--   papéis: repor as 7 chaves tiradas aos executantes e apagar bmg.tecnico.area / bmg.manutencao.registar de anew_role_permissions
--   e anew_permissions (os globais com a claim service_role, como na secção 4).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regprocedure('public.bmg_agenda_blocos(date, uuid[], boolean)') IS NULL OR to_regclass('public.bmg_agenda_ajustes') IS NULL THEN
    RAISE EXCEPTION 'G1: falta 20270166600000.';
  END IF;
  IF to_regclass('public.pessoas_contas') IS NULL OR to_regclass('public.bmg_ocorrencia_fotos') IS NULL
     OR NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'bmg-fotos' AND NOT public) THEN
    RAISE EXCEPTION 'G1: faltam pessoas_contas / bmg_ocorrencia_fotos / bucket privado bmg-fotos.';
  END IF;
  IF to_regclass('public.bmg_manutencao_registos') IS NOT NULL
     OR EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'bmg_limpeza_registos' AND column_name = 'fotos')
     OR EXISTS (SELECT 1 FROM public.anew_permissions WHERE code IN ('bmg.tecnico.area', 'bmg.manutencao.registar'))
     OR EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname LIKE 'bmg\_at\_%') THEN
    RAISE EXCEPTION 'G2: objetos desta migração já existem.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname IN ('bmg_ler_meu_dia', 'bmg_registar_manutencao_feita', 'bmg_anular_registo_manutencao',
                'bmg_pessoas_da_sessao', 'bmg_exigir_executar_oc', 'bmg_at_validar_fotos', 'bmg_at_fotos_pode_ler',
                'bmg_at_fotos_pode_escrever', 'bmg_at_fotos_pode_apagar')) THEN
    RAISE EXCEPTION 'G2: já há funções com estes nomes.';
  END IF;
  IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname = 'bmg_limpeza_feita') <> 1 THEN
    RAISE EXCEPTION 'G2: bmg_limpeza_feita tem overloads inesperados.';
  END IF;
  -- definições vivas lidas a 18/12 (se outra sessão as mudou, rever antes de substituir)
  IF md5(pg_get_functiondef('public.bmg_limpeza_feita(uuid, date, uuid, text)'::regprocedure))                 <> 'd920ace02711e61cc6c60ed34516423e'
     OR md5(pg_get_functiondef('public.bmg_ler_agenda(uuid, date)'::regprocedure))                           <> '6f4e9c14e058fbd6f3a3d96287b631ac'
     OR md5(pg_get_functiondef('public.bmg_mudar_estado_ocorrencia(uuid, text, text)'::regprocedure))        <> 'bd826d8f2a4e0035760b5a9ad34023a4'
     OR md5(pg_get_functiondef('public.bmg_nota_ocorrencia(uuid, text)'::regprocedure))                      <> '05fb18706c2d37c0cacb23fe9caf4f38'
     OR md5(pg_get_functiondef('public.bmg_aplicar_material(uuid, uuid, uuid, numeric)'::regprocedure))      <> 'ca8ab118bf00172eb53b7457341a28b3'
     OR md5(pg_get_functiondef('public.bmg_registar_foto_ocorrencia(jsonb)'::regprocedure))                  <> 'eebf9a7e9151222a2110d190f0567ff0'
     OR md5(pg_get_functiondef('public.bmg_exigir_executar(uuid, text)'::regprocedure))                      <> '1bc1675511ce40325585748756dc4584'
     OR md5(pg_get_functiondef('public.bmg_agenda_blocos(date, uuid[], boolean)'::regprocedure))             <> '14c9c0581d7052ede54ae729c834a819'
     OR md5(pg_get_functiondef('public.bmg_pessoa_da_sessao(uuid)'::regprocedure))                           <> '5b7d6bed365ae7ec8fbced064abe2603'
     OR md5(pg_get_functiondef('public.bmg_criar_ocorrencia(jsonb)'::regprocedure))                          <> '77fe564990c5a10b095d2186295724bd' THEN
    RAISE EXCEPTION 'G3: uma das funções a substituir (ou de que esta migração depende) mudou desde 18/12 — rever.';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. Auxiliar: as fichas do RH da sessão (todas as empresas)
-- ==============================================================================
CREATE FUNCTION public.bmg_pessoas_da_sessao()
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT pc.pessoa_id FROM public.pessoas_contas pc JOIN public.anew_users u ON u.id = pc.anew_user_id
   WHERE u.auth_user_id = (SELECT auth.uid()) AND u.deleted_at IS NULL AND pc.revogada_em IS NULL
$function$;

-- ==============================================================================
-- 2. Tabela bmg_manutencao_registos + fotos na limpeza
-- ==============================================================================
CREATE TABLE public.bmg_manutencao_registos (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id    uuid NOT NULL,                          -- a empresa da linha (normalmente a BM24)
  edificio_id        uuid NOT NULL,
  tipo               text NOT NULL CHECK (tipo IN ('revisao', 'inspecao')),
  equipamento_id     uuid NULL REFERENCES public.bmg_equipamentos(id) ON DELETE CASCADE,
  inspecao_id        uuid NULL REFERENCES public.bmg_inspecoes(id) ON DELETE CASCADE,
  dia                date NOT NULL,
  pessoa_id          uuid NULL REFERENCES public.pessoas(id) ON DELETE SET NULL,   -- quem a fez (RH)
  resultado          text NOT NULL DEFAULT 'ok' CHECK (resultado IN ('ok', 'anomalia')),
  nota               text NULL CHECK (nota IS NULL OR length(nota) <= 2000),
  fotos              jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(fotos) = 'array'),
  ocorrencia_id      uuid NULL REFERENCES public.bmg_ocorrencias(id) ON DELETE SET NULL,
  validade_nova      date NULL,
  ultima_antes       date NULL,                              -- equipamento: ultima_revisao; inspeção: ultima
  proxima_antes      date NULL,                              -- equipamento: proxima_revisao; inspeção: validade
  ultima_depois      date NULL,
  proxima_depois     date NULL,
  registado_por      uuid NULL,
  registado_por_nome text NULL,
  registado_em       timestamptz NOT NULL DEFAULT now(),
  anulado_em         timestamptz NULL,
  anulado_por        uuid NULL,
  motivo_anulacao    text NULL CHECK (motivo_anulacao IS NULL OR length(motivo_anulacao) <= 1000),
  demo               boolean NOT NULL DEFAULT false,
  CONSTRAINT bmg_manutencao_registos_ligacao_fkey FOREIGN KEY (edificio_id, organization_id)
    REFERENCES public.bmg_edificio_orgs(edificio_id, organization_id),
  CONSTRAINT bmg_manutencao_registos_ref CHECK ((tipo = 'revisao' AND equipamento_id IS NOT NULL AND inspecao_id IS NULL)
                                                 OR (tipo = 'inspecao' AND inspecao_id IS NOT NULL)),
  CONSTRAINT bmg_manutencao_registos_validade CHECK (validade_nova IS NULL OR tipo = 'inspecao'),
  CONSTRAINT bmg_manutencao_registos_anulado CHECK ((anulado_em IS NULL) = (motivo_anulacao IS NULL))
);
CREATE UNIQUE INDEX bmg_manutencao_registos_dia_uq ON public.bmg_manutencao_registos (tipo, coalesce(inspecao_id, equipamento_id), dia)
  WHERE anulado_em IS NULL;
CREATE INDEX bmg_manutencao_registos_equipamento_idx ON public.bmg_manutencao_registos (equipamento_id) WHERE equipamento_id IS NOT NULL;
CREATE INDEX bmg_manutencao_registos_inspecao_idx ON public.bmg_manutencao_registos (inspecao_id) WHERE inspecao_id IS NOT NULL;
CREATE INDEX bmg_manutencao_registos_edificio_idx ON public.bmg_manutencao_registos (edificio_id, dia DESC);
CREATE INDEX bmg_manutencao_registos_org_idx ON public.bmg_manutencao_registos (organization_id);
CREATE INDEX bmg_manutencao_registos_pessoa_idx ON public.bmg_manutencao_registos (pessoa_id, dia) WHERE pessoa_id IS NOT NULL;
CREATE INDEX bmg_manutencao_registos_ocorrencia_idx ON public.bmg_manutencao_registos (ocorrencia_id) WHERE ocorrencia_id IS NOT NULL;
COMMENT ON TABLE public.bmg_manutencao_registos IS
  'BMG: revisão/inspeção feita (área do técnico). Um registo ativo por linha e dia; anula-se (com motivo), nunca se apaga. Escrita só por RPC. Desde 20270166700000.';

CREATE TRIGGER trg_bmg_manutencao_registos_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_manutencao_registos
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();

REVOKE ALL ON public.bmg_manutencao_registos FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.bmg_manutencao_registos TO authenticated;
GRANT ALL ON public.bmg_manutencao_registos TO service_role;
ALTER TABLE public.bmg_manutencao_registos ENABLE ROW LEVEL SECURITY;

CREATE POLICY bmg_manutencao_registos_ler ON public.bmg_manutencao_registos AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.manutencao.ver'))
       OR edificio_id IN (SELECT public.bmg_edificios_dono_perm('bmg.edificios.ver'))
       OR pessoa_id IN (SELECT public.bmg_pessoas_da_sessao()));

ALTER TABLE public.bmg_limpeza_registos ADD COLUMN fotos jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.bmg_limpeza_registos ADD CONSTRAINT bmg_limpeza_registos_fotos_check CHECK (jsonb_typeof(fotos) = 'array');
COMMENT ON COLUMN public.bmg_limpeza_registos.fotos IS 'Caminhos no bucket bmg-fotos (area-tecnico/{org}/{pessoa}/{uuid}.ext). Desde 20270166700000.';

-- ==============================================================================
-- 3. Storage: prefixo area-tecnico/ no bucket bmg-fotos
-- ==============================================================================
-- area-tecnico/{organization_id}/{pessoa_id}/{uuid}.jpg|jpeg|png|webp
CREATE FUNCTION public.bmg_at_fotos_pode_escrever(p_nome text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  -- CASE: o cast a uuid só corre depois de o formato estar confirmado
  SELECT CASE WHEN coalesce(p_nome ~ '^area-tecnico/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$', false)
              THEN public.org_modulo_ativo(split_part(p_nome, '/', 2)::uuid, 'bmg_edificios')
                   AND public.bmg_pode('bmg.tecnico.area', split_part(p_nome, '/', 2)::uuid)
                   AND public.bmg_pessoa_da_sessao(split_part(p_nome, '/', 2)::uuid) = split_part(p_nome, '/', 3)::uuid
              ELSE false END
$function$;

CREATE FUNCTION public.bmg_at_fotos_pode_ler(p_nome text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT CASE WHEN coalesce(p_nome ~ '^area-tecnico/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$', false)
              THEN split_part(p_nome, '/', 3)::uuid IN (SELECT public.bmg_pessoas_da_sessao())
                   -- quem lê o registo (a mesma regra das políticas de leitura das tabelas) lê as fotografias
                   OR EXISTS (SELECT 1 FROM public.bmg_manutencao_registos r
                               WHERE r.fotos ? p_nome
                                 AND (r.organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.manutencao.ver'))
                                      OR r.edificio_id IN (SELECT public.bmg_edificios_dono_perm('bmg.edificios.ver'))))
                   OR EXISTS (SELECT 1 FROM public.bmg_limpeza_registos r
                               WHERE r.fotos ? p_nome
                                 AND (r.organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.limpeza.ver'))
                                      OR r.edificio_id IN (SELECT public.bmg_edificios_dono_perm('bmg.limpeza.ver'))))
              ELSE false END
$function$;

-- Apagar: só o próprio e só enquanto o ficheiro não está em nenhum registo (o cliente limpa se a RPC falhar).
CREATE FUNCTION public.bmg_at_fotos_pode_apagar(p_nome text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT public.bmg_at_fotos_pode_escrever(p_nome)
         AND NOT EXISTS (SELECT 1 FROM public.bmg_manutencao_registos r WHERE r.fotos ? p_nome)
         AND NOT EXISTS (SELECT 1 FROM public.bmg_limpeza_registos r WHERE r.fotos ? p_nome)
$function$;

CREATE POLICY bmg_at_fotos_storage_ler ON storage.objects AS PERMISSIVE FOR SELECT TO authenticated
USING (bucket_id = 'bmg-fotos' AND public.bmg_at_fotos_pode_ler(name));
CREATE POLICY bmg_at_fotos_storage_criar ON storage.objects AS PERMISSIVE FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'bmg-fotos' AND public.bmg_at_fotos_pode_escrever(name));
CREATE POLICY bmg_at_fotos_storage_apagar ON storage.objects AS PERMISSIVE FOR DELETE TO authenticated
USING (bucket_id = 'bmg-fotos' AND public.bmg_at_fotos_pode_apagar(name));

-- Valida p_fotos das RPC (interna): array de até 10 caminhos area-tecnico/ de uma ficha da sessão, já carregados. Devolve o array
-- sem repetidos (pela ordem). NULL → [].
CREATE FUNCTION public.bmg_at_validar_fotos(p_fotos jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_e jsonb; v_c text; v_out jsonb := '[]'::jsonb;
BEGIN
  IF p_fotos IS NULL OR jsonb_typeof(p_fotos) = 'null' THEN RETURN '[]'::jsonb; END IF;
  IF jsonb_typeof(p_fotos) <> 'array' THEN
    RAISE EXCEPTION 'BMG153: As fotografias têm de ser uma lista de caminhos.' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_fotos) > 10 THEN
    RAISE EXCEPTION 'BMG153: No máximo 10 fotografias por registo.' USING ERRCODE = '22023';
  END IF;
  FOR v_e IN SELECT x FROM jsonb_array_elements(p_fotos) x LOOP
    v_c := CASE WHEN jsonb_typeof(v_e) = 'string' THEN v_e #>> '{}' END;
    IF v_c IS NULL OR NOT coalesce(v_c ~ '^area-tecnico/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$', false) THEN
      RAISE EXCEPTION 'BMG153: Caminho da fotografia inválido (esperado area-tecnico/{empresa}/{pessoa}/{uuid}.jpg|png|webp).' USING ERRCODE = '22023';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM public.pessoas_contas pc JOIN public.anew_users u ON u.id = pc.anew_user_id
                    WHERE u.auth_user_id = auth.uid() AND u.deleted_at IS NULL AND pc.revogada_em IS NULL
                      AND pc.organization_id = split_part(v_c, '/', 2)::uuid AND pc.pessoa_id = split_part(v_c, '/', 3)::uuid) THEN
      RAISE EXCEPTION 'BMG153: A fotografia não foi carregada por si.' USING ERRCODE = '42501';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM storage.objects so WHERE so.bucket_id = 'bmg-fotos' AND so.name = v_c) THEN
      RAISE EXCEPTION 'BMG153: A fotografia ainda não está no armazenamento: carregue-a primeiro.' USING ERRCODE = 'P0002';
    END IF;
    IF NOT v_out ? v_c THEN v_out := v_out || to_jsonb(v_c); END IF;
  END LOOP;
  RETURN v_out;
END;
$function$;

-- ==============================================================================
-- 4. Permissões e papéis
-- ==============================================================================
DO $perm$
DECLARE
  v_grupo uuid; v_bmgest uuid; v_bm24 uuid; v_bmclean uuid; v_bmconc uuid; v_mudelar uuid; v_arvore uuid[];
  v_r record; v_n integer; v_ord integer; v_prev_claim text; v_outros_antes bigint; v_outros_depois bigint;
  k_novas constant text[] := ARRAY['bmg.tecnico.area', 'bmg.manutencao.registar'];
  k_tirar constant text[] := ARRAY['bmg.edificios.ver', 'bmg.ocorrencias.ver', 'bmg.limpeza.ver', 'bmg.manutencao.ver',
                                   'bmg.manutencao.editar', 'bmg.concierge.ver', 'bmg.ocorrencias.criar'];
BEGIN
  -- ---- empresas (como em 20270164000000)
  SELECT o.id INTO STRICT v_grupo FROM public.anew_organizations o
   WHERE o.name = 'Grupo BMLar' AND o.type = 'holding' AND o.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.anew_hierarchy h WHERE h.child_org_id = o.id);
  SELECT o.id INTO STRICT v_bmgest FROM public.anew_hierarchy h JOIN public.anew_organizations o ON o.id = h.child_org_id
   WHERE h.parent_org_id = v_grupo AND o.name ILIKE 'BMGest,%' AND o.deleted_at IS NULL;
  SELECT o.id INTO STRICT v_bm24 FROM public.anew_hierarchy h JOIN public.anew_organizations o ON o.id = h.child_org_id
   WHERE h.parent_org_id = v_bmgest AND o.name ILIKE 'BM24,%' AND o.deleted_at IS NULL;
  SELECT o.id INTO STRICT v_bmclean FROM public.anew_hierarchy h JOIN public.anew_organizations o ON o.id = h.child_org_id
   WHERE h.parent_org_id = v_bmgest AND o.name ILIKE 'BMClean,%' AND o.deleted_at IS NULL;
  SELECT o.id INTO STRICT v_bmconc FROM public.anew_hierarchy h JOIN public.anew_organizations o ON o.id = h.child_org_id
    JOIN public.org_perfil op ON op.organization_id = o.id AND op.tipo_negocio = 'concierge'
   WHERE h.parent_org_id = v_bmgest AND o.deleted_at IS NULL;
  WITH RECURSIVE arv AS (SELECT v_grupo AS id UNION SELECT h.child_org_id FROM public.anew_hierarchy h JOIN arv a ON a.id = h.parent_org_id)
  SELECT array_agg(id) INTO v_arvore FROM arv;
  SELECT o.id INTO STRICT v_mudelar FROM public.anew_organizations o WHERE o.name = 'Mudelar';
  IF v_mudelar = ANY (v_arvore) THEN RAISE EXCEPTION 'S6: a Mudelar está na árvore do Grupo BMLar.'; END IF;

  -- ---- papéis alvo (exatamente 1 por empresa/código; nenhum de sistema)
  CREATE TEMP TABLE t_at_alvo (org uuid, code text, por text[], tirar text[], role_id uuid) ON COMMIT DROP;
  INSERT INTO t_at_alvo (org, code, por, tirar) VALUES
    (v_bm24,    'tecnico_de_manutencao', k_novas,                       k_tirar),
    (v_bmclean, 'tecnico_de_limpeza',    ARRAY['bmg.tecnico.area'],     k_tirar),
    (v_bmgest,  'concierge',             ARRAY['bmg.tecnico.area'],     k_tirar),
    (v_bmconc,  'tecnico_de_concierge',  ARRAY['bmg.tecnico.area'],     k_tirar),
    (v_bmclean, 'responsavel_bmclean',   k_novas,                       '{}'),
    (v_bm24,    'responsavel_bm24',      k_novas,                       '{}'),
    (v_bmgest,  'gestor_fm',             k_novas,                       '{}'),
    (v_bmgest,  'direcao_bmg',           k_novas,                       '{}'),
    (v_grupo,   'org_admin',             k_novas,                       '{}'),
    (v_grupo,   'org_editor',            k_novas,                       '{}');
  FOR v_r IN SELECT * FROM t_at_alvo LOOP
    SELECT count(*) INTO v_n FROM public.anew_roles r
     WHERE r.organization_id = v_r.org AND r.code = v_r.code AND r.deleted_at IS NULL AND r.is_system IS NOT TRUE;
    IF v_n <> 1 THEN RAISE EXCEPTION 'P2: o papel % devia existir uma vez na sua empresa (há %).', v_r.code, v_n; END IF;
    UPDATE t_at_alvo t SET role_id = r.id FROM public.anew_roles r
     WHERE t.code = v_r.code AND t.org = v_r.org AND r.organization_id = v_r.org AND r.code = v_r.code
       AND r.deleted_at IS NULL AND r.is_system IS NOT TRUE;
  END LOOP;
  IF EXISTS (SELECT 1 FROM t_at_alvo t JOIN public.anew_memberships m ON m.role_id = t.role_id
              WHERE NOT (m.organization_id = ANY (v_arvore))) THEN
    RAISE EXCEPTION 'P3: um papel alvo tem associações fora do Grupo BMLar.';
  END IF;
  -- os papéis BMG que mudam (não os do Grupo) não podem ter ninguém (decidido com 0 associações a 18/12)
  IF EXISTS (SELECT 1 FROM t_at_alvo t JOIN public.anew_memberships m ON m.role_id = t.role_id
              WHERE t.code NOT IN ('org_admin', 'org_editor') AND m.status = 'active') THEN
    RAISE EXCEPTION 'P4: um papel BMG alvo já tem utilizadores ativos — rever antes de tirar permissões.';
  END IF;
  -- executantes: têm de ter hoje as chaves que se lhes tiram que o desenho conhecia (bmg.edificios.ver pelo menos)
  IF EXISTS (SELECT 1 FROM t_at_alvo t WHERE cardinality(t.tirar) > 0
                AND NOT EXISTS (SELECT 1 FROM public.anew_role_permissions rp WHERE rp.role_id = t.role_id AND rp.permission_code = 'bmg.edificios.ver')) THEN
    RAISE EXCEPTION 'P5: um papel executante já não tem bmg.edificios.ver — rever.';
  END IF;

  -- ---- 1. catálogo
  SELECT coalesce(max(display_order), 900) + 1 INTO v_ord FROM public.anew_permissions WHERE code LIKE 'bmg.%';
  INSERT INTO public.anew_permissions (code, name, description, category, parent_code, display_order, is_dangerous, scope, supports_scope)
  VALUES
    ('bmg.tecnico.area', 'BMG: área do técnico',
     'Área do técnico: ver e concluir as suas tarefas (turnos, limpezas, ocorrências, revisões e inspeções atribuídas à sua ficha do RH) e juntar fotografias.',
     'bmg', NULL, v_ord, false, 'organization', false),
    ('bmg.manutencao.registar', 'BMG: registar manutenção',
     'Marcar revisões e inspeções feitas (só as de que é o técnico; com «editar manutenção», todas). Uma anomalia abre uma ocorrência corretiva.',
     'bmg', 'bmg.manutencao.ver', v_ord + 1, false, 'organization', false);

  -- ---- 2. papéis de organização
  SELECT count(*) INTO v_outros_antes FROM public.anew_role_permissions rp JOIN public.anew_roles r ON r.id = rp.role_id
   WHERE rp.permission_code LIKE 'bmg.%' AND rp.role_id NOT IN (SELECT role_id FROM t_at_alvo)
     AND NOT (r.code IN ('super_admin', 'system_admin') AND r.is_system AND r.organization_id IS NULL);
  INSERT INTO public.anew_role_permissions (role_id, permission_code, created_by)
  SELECT t.role_id, c, NULL::uuid FROM t_at_alvo t CROSS JOIN LATERAL unnest(t.por) c
  ON CONFLICT (role_id, permission_code) DO NOTHING;
  DELETE FROM public.anew_role_permissions rp USING t_at_alvo t
   WHERE rp.role_id = t.role_id AND rp.permission_code = ANY (t.tirar);

  -- ---- 3. papéis globais de sistema (caminho de 20270160140000 / 20270164000000)
  FOR v_r IN SELECT r.id, r.code FROM public.anew_roles r
              WHERE r.code IN ('super_admin', 'system_admin') AND r.is_system = true AND r.organization_id IS NULL AND r.deleted_at IS NULL LOOP
    v_prev_claim := current_setting('request.jwt.claims', true);
    PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
    INSERT INTO public.anew_role_permissions (role_id, permission_code, created_by)
    SELECT v_r.id, c, NULL::uuid FROM unnest(k_novas) c
    ON CONFLICT (role_id, permission_code) DO NOTHING;
    PERFORM set_config('request.jwt.claims', CASE WHEN coalesce(v_prev_claim, '') = '' THEN '{}' ELSE v_prev_claim END, true);
  END LOOP;

  -- ---- verificação
  IF (SELECT count(*) FROM public.anew_role_permissions WHERE permission_code = 'bmg.tecnico.area') <> 12
     OR (SELECT count(*) FROM public.anew_role_permissions WHERE permission_code = 'bmg.manutencao.registar') <> 9 THEN
    RAISE EXCEPTION 'V1: bmg.tecnico.area devia estar em 12 papéis e bmg.manutencao.registar em 9.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.anew_role_permissions rp JOIN public.anew_roles r ON r.id = rp.role_id
              WHERE rp.permission_code = ANY (k_novas)
                AND NOT (r.organization_id = ANY (v_arvore) OR (r.organization_id IS NULL AND r.is_system AND r.code IN ('super_admin', 'system_admin')))) THEN
    RAISE EXCEPTION 'V2: chave nova num papel fora do Grupo BMLar.';
  END IF;
  IF EXISTS (SELECT 1 FROM t_at_alvo t JOIN public.anew_role_permissions rp ON rp.role_id = t.role_id AND rp.permission_code = ANY (t.tirar)) THEN
    RAISE EXCEPTION 'V3: ficou uma chave que se devia tirar.';
  END IF;
  IF EXISTS (SELECT 1 FROM t_at_alvo t WHERE t.code IN ('tecnico_de_manutencao', 'tecnico_de_limpeza', 'tecnico_de_concierge')
                AND NOT EXISTS (SELECT 1 FROM public.anew_role_permissions rp WHERE rp.role_id = t.role_id AND rp.permission_code = 'bmg.ocorrencias.executar'))
     OR NOT EXISTS (SELECT 1 FROM t_at_alvo t JOIN public.anew_role_permissions rp ON rp.role_id = t.role_id
                     WHERE t.code = 'tecnico_de_limpeza' AND rp.permission_code = 'bmg.limpeza.registar')
     OR NOT EXISTS (SELECT 1 FROM t_at_alvo t JOIN public.anew_role_permissions rp ON rp.role_id = t.role_id
                     WHERE t.code = 'concierge' AND rp.permission_code = 'bmg.concierge.registar') THEN
    RAISE EXCEPTION 'V4: um executante perdeu executar/registar.';
  END IF;
  SELECT count(*) INTO v_outros_depois FROM public.anew_role_permissions rp JOIN public.anew_roles r ON r.id = rp.role_id
   WHERE rp.permission_code LIKE 'bmg.%' AND rp.role_id NOT IN (SELECT role_id FROM t_at_alvo)
     AND NOT (r.code IN ('super_admin', 'system_admin') AND r.is_system AND r.organization_id IS NULL);
  IF v_outros_depois <> v_outros_antes THEN
    RAISE EXCEPTION 'V5: mudaram permissões bmg.* de outros papéis (% → %).', v_outros_antes, v_outros_depois;
  END IF;
  IF current_setting('request.jwt.claims', true) LIKE '%service_role%' THEN
    RAISE EXCEPTION 'V6: a claim service_role ficou posta.';
  END IF;
END;
$perm$;

-- ==============================================================================
-- 5. Ocorrências: executar sem ver/editar = só as próprias
-- ==============================================================================
-- Como bmg_exigir_executar e, se a sessão só tem executar (sem ver nem editar na empresa), exige ser o responsável.
CREATE FUNCTION public.bmg_exigir_executar_oc(p_org uuid, p_resp uuid, p_acao text)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  PERFORM public.bmg_exigir_executar(p_org, p_acao);
  IF NOT public.bmg_pode('bmg.ocorrencias.editar', p_org) AND NOT public.bmg_pode('bmg.ocorrencias.ver', p_org)
     AND (p_resp IS NULL OR p_resp IS DISTINCT FROM public.bmg_pessoa_da_sessao(p_org)) THEN
    RAISE EXCEPTION 'BMG002: Só pode % nas ocorrências de que é responsável.', p_acao USING ERRCODE = '42501';
  END IF;
END;
$function$;

-- ==============================================================================
-- 6. Substituições textuais nas definições VIVAS (md5 guardado acima; cada texto tem de aparecer exatamente 1 vez)
-- ==============================================================================
DO $subst$
DECLARE
  r record; d text; n int;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('public.bmg_mudar_estado_ocorrencia(uuid, text, text)',
       'PERFORM public.bmg_exigir_executar(o.organization_id, ', 'PERFORM public.bmg_exigir_executar_oc(o.organization_id, o.responsavel_pessoa_id, '),
      ('public.bmg_nota_ocorrencia(uuid, text)',
       'PERFORM public.bmg_exigir_executar(o.organization_id, ', 'PERFORM public.bmg_exigir_executar_oc(o.organization_id, o.responsavel_pessoa_id, '),
      ('public.bmg_aplicar_material(uuid, uuid, uuid, numeric)',
       'PERFORM public.bmg_exigir_executar(o.organization_id, ', 'PERFORM public.bmg_exigir_executar_oc(o.organization_id, o.responsavel_pessoa_id, '),
      ('public.bmg_registar_foto_ocorrencia(jsonb)',
       'PERFORM public.bmg_exigir_executar(o.organization_id, ', 'PERFORM public.bmg_exigir_executar_oc(o.organization_id, o.responsavel_pessoa_id, '),
      ('public.bmg_ler_agenda(uuid, date)',
       'AND public.bmg_pode(''bmg.edificios.ver'', pc.organization_id));',
       'AND (public.bmg_pode(''bmg.edificios.ver'', pc.organization_id) OR public.bmg_pode(''bmg.tecnico.area'', pc.organization_id)));')
    ) AS x(sig, velho, novo) LOOP
    d := pg_get_functiondef(r.sig::regprocedure);
    n := (length(d) - length(replace(d, r.velho, ''))) / length(r.velho);
    IF n <> 1 THEN RAISE EXCEPTION 'S1: % — o texto a substituir aparece % vezes (esperado 1).', r.sig, n; END IF;
    EXECUTE replace(d, r.velho, r.novo);
  END LOOP;
END;
$subst$;

-- ==============================================================================
-- 7. bmg_limpeza_feita — + p_fotos; quem só regista: só as suas
-- ==============================================================================
DROP FUNCTION public.bmg_limpeza_feita(uuid, date, uuid, text);

-- «Feita hoje» (ou noutro dia dos últimos 30). p_pessoa vazio = a ficha do RH de quem regista, senão o responsável da tarefa.
-- Quem só tem registar (sem editar): só tarefas de que é responsável (ou que um ajuste da Agenda lhe passou nesse dia) e em seu nome.
-- p_fotos: caminhos area-tecnico/… já carregados (opcional).
CREATE FUNCTION public.bmg_limpeza_feita(p_tarefa uuid, p_dia date DEFAULT NULL, p_pessoa uuid DEFAULT NULL, p_nota text DEFAULT NULL,
                                         p_fotos jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_t public.bmg_limpeza_tarefas%ROWTYPE;
  v_hoje date := public.bmg_hoje();
  v_dia date := coalesce(p_dia, public.bmg_hoje());
  v_dona uuid;
  v_eu uuid;
  v_pessoa uuid;
  v_fotos jsonb;
  v_id uuid;
  v_ultima date;
BEGIN
  SELECT * INTO v_t FROM public.bmg_limpeza_tarefas WHERE id = p_tarefa FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Tarefa de limpeza não encontrada.' USING ERRCODE = 'P0002'; END IF;
  v_dona := (SELECT organization_id FROM public.bmg_edificios WHERE id = v_t.edificio_id);
  PERFORM public.bmg_f4_exigir(ARRAY['bmg.limpeza.registar', 'bmg.limpeza.editar'], v_t.organization_id, v_dona, 'registar a limpeza');
  IF NOT v_t.ativa THEN RAISE EXCEPTION 'BMG069: Esta tarefa está arquivada.' USING ERRCODE = '23514'; END IF;
  IF v_dia > v_hoje OR v_dia < v_hoje - 30 THEN
    RAISE EXCEPTION 'BMG063: A data tem de ser de hoje ou dos últimos 30 dias.' USING ERRCODE = '23514';
  END IF;
  v_eu := public.bmg_pessoa_da_sessao(v_t.organization_id);
  IF NOT public.bmg_f4_pode(ARRAY['bmg.limpeza.editar'], v_t.organization_id, v_dona) THEN
    IF v_eu IS NULL OR NOT (v_t.responsavel_pessoa_id = v_eu
                            OR EXISTS (SELECT 1 FROM public.bmg_agenda_ajustes a
                                        WHERE a.tipo = 'limpeza' AND a.ref_id = v_t.id AND a.nova_pessoa_id = v_eu AND NOT a.cancelado
                                          AND coalesce(a.novo_dia, a.dia_original) = v_dia)) THEN
      RAISE EXCEPTION 'BMG002: Só pode registar as limpezas de que é responsável.' USING ERRCODE = '42501';
    END IF;
    IF p_pessoa IS NOT NULL AND p_pessoa <> v_eu THEN
      RAISE EXCEPTION 'BMG002: Só pode registar limpezas feitas por si.' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF p_pessoa IS NOT NULL AND NOT public.bmg_pessoa_ativa(p_pessoa, v_t.organization_id) THEN
    RAISE EXCEPTION 'BMG014: A pessoa tem de ser uma pessoa ativa da empresa.' USING ERRCODE = '23514';
  END IF;
  v_pessoa := coalesce(p_pessoa, v_eu, v_t.responsavel_pessoa_id);
  IF EXISTS (SELECT 1 FROM public.bmg_limpeza_registos r WHERE r.tarefa_id = p_tarefa AND r.feita_em = v_dia AND r.anulado_em IS NULL) THEN
    RAISE EXCEPTION 'BMG063: Esta tarefa já está registada como feita nesse dia.' USING ERRCODE = '23505';
  END IF;
  v_fotos := public.bmg_at_validar_fotos(p_fotos);
  INSERT INTO public.bmg_limpeza_registos (organization_id, edificio_id, tarefa_id, feita_em, pessoa_id, nota, ultima_antes,
                                           registado_por, registado_por_nome, demo, fotos)
  VALUES (v_t.organization_id, v_t.edificio_id, v_t.id, v_dia, v_pessoa, nullif(left(btrim(p_nota), 1000), ''), v_t.ultima_em,
          auth.uid(), public.bmg_nome_utilizador(), v_t.demo, v_fotos)
  RETURNING id INTO v_id;
  v_ultima := greatest(coalesce(v_t.ultima_em, v_dia), v_dia);
  UPDATE public.bmg_limpeza_tarefas SET ultima_em = v_ultima WHERE id = v_t.id;
  RETURN jsonb_build_object('registo_id', v_id, 'ultima_em', v_ultima, 'proxima_em', v_ultima + v_t.frequencia_dias,
                            'pessoa_id', v_pessoa, 'pessoa_nome', public.bmg_pessoa_nome(v_pessoa), 'fotos', v_fotos);
END;
$function$;

-- ==============================================================================
-- 8. Revisão / inspeção feita
-- ==============================================================================
-- p_tipo 'revisao' (p_ref = equipamento) | 'inspecao' (p_ref = inspeção). Exige bmg.manutencao.registar ou editar (empresa da linha
-- ou dona do edifício); só registar = só linhas de que é o técnico. Dia: hoje até 30 dias atrás; um registo ativo por linha e dia.
-- Revisão: ultima_revisao = dia (se for a mais recente); proxima = dia + round(365/visitas_ano) (sem visitas_ano: não mexe).
-- Inspeção: ultima = dia (se for a mais recente); validade = p_validade se indicada (tem de ser depois do dia), senão fica.
-- 'anomalia': abre uma ocorrência corretiva (origem equipa, responsável = o técnico) ligada ao registo.
-- Devolve {registo_id, proxima, ocorrencia_id}.
CREATE FUNCTION public.bmg_registar_manutencao_feita(p_tipo text, p_ref uuid, p_resultado text DEFAULT 'ok', p_nota text DEFAULT NULL,
                                                     p_fotos jsonb DEFAULT '[]'::jsonb, p_dia date DEFAULT NULL, p_validade date DEFAULT NULL,
                                                     p_anomalia_titulo text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_tipo text := lower(btrim(coalesce(p_tipo, '')));
  v_res text := lower(btrim(coalesce(p_resultado, 'ok')));
  v_hoje date := public.bmg_hoje();
  v_dia date := coalesce(p_dia, public.bmg_hoje());
  v_q public.bmg_equipamentos%ROWTYPE;
  v_i public.bmg_inspecoes%ROWTYPE;
  v_org uuid; v_ed uuid; v_dona uuid; v_tec uuid; v_eu uuid; v_pessoa uuid; v_resp uuid;
  v_eq uuid; v_esp uuid; v_demo boolean;
  v_fotos jsonb; v_nota text := nullif(left(btrim(p_nota), 2000), '');
  v_ult_a date; v_prox_a date; v_ult_d date; v_prox_d date;
  v_titulo text; v_ano integer; v_oc uuid; v_id uuid;
  v_c text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  IF v_tipo NOT IN ('revisao', 'inspecao') THEN
    RAISE EXCEPTION 'BMG005: tipo tem de ser «revisao» ou «inspecao».' USING ERRCODE = '22023';
  END IF;
  IF p_ref IS NULL THEN RAISE EXCEPTION 'BMG005: a linha (equipamento ou inspeção) é obrigatória.' USING ERRCODE = '22023'; END IF;
  IF v_res NOT IN ('ok', 'anomalia') THEN
    RAISE EXCEPTION 'BMG005: resultado tem de ser «ok» ou «anomalia».' USING ERRCODE = '22023';
  END IF;
  IF p_validade IS NOT NULL AND v_tipo <> 'inspecao' THEN
    RAISE EXCEPTION 'BMG005: a validade só se indica nas inspeções.' USING ERRCODE = '22023';
  END IF;

  IF v_tipo = 'revisao' THEN
    SELECT * INTO v_q FROM public.bmg_equipamentos WHERE id = p_ref FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Equipamento não encontrado.' USING ERRCODE = 'P0002'; END IF;
    v_org := v_q.organization_id; v_ed := v_q.edificio_id; v_tec := v_q.tecnico_pessoa_id; v_demo := v_q.demo;
    v_eq := v_q.id; v_esp := v_q.espaco_id;
  ELSE
    SELECT * INTO v_i FROM public.bmg_inspecoes WHERE id = p_ref FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Inspeção não encontrada.' USING ERRCODE = 'P0002'; END IF;
    v_org := v_i.organization_id; v_ed := v_i.edificio_id; v_tec := v_i.tecnico_pessoa_id; v_demo := v_i.demo;
    v_eq := v_i.equipamento_id;
    v_esp := (SELECT q.espaco_id FROM public.bmg_equipamentos q WHERE q.id = v_i.equipamento_id);
  END IF;
  v_dona := (SELECT organization_id FROM public.bmg_edificios WHERE id = v_ed);
  PERFORM public.bmg_f4_exigir(ARRAY['bmg.manutencao.registar', 'bmg.manutencao.editar'], v_org, v_dona, 'registar revisões e inspeções');
  v_eu := public.bmg_pessoa_da_sessao(v_org);
  IF NOT public.bmg_f4_pode(ARRAY['bmg.manutencao.editar'], v_org, v_dona) AND (v_tec IS NULL OR v_eu IS DISTINCT FROM v_tec) THEN
    RAISE EXCEPTION 'BMG002: Só pode registar as revisões e inspeções de que é o técnico.' USING ERRCODE = '42501';
  END IF;
  IF v_dia > v_hoje OR v_dia < v_hoje - 30 THEN
    RAISE EXCEPTION 'BMG063: A data tem de ser de hoje ou dos últimos 30 dias.' USING ERRCODE = '23514';
  END IF;
  IF p_validade IS NOT NULL AND p_validade <= v_dia THEN
    RAISE EXCEPTION 'BMG005: a nova validade tem de ser depois do dia da inspeção.' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_manutencao_registos r
              WHERE r.tipo = v_tipo AND coalesce(r.inspecao_id, r.equipamento_id) = p_ref AND r.dia = v_dia AND r.anulado_em IS NULL) THEN
    RAISE EXCEPTION 'BMG150: Já está registada como feita nesse dia.' USING ERRCODE = '23505';
  END IF;
  v_fotos := public.bmg_at_validar_fotos(p_fotos);
  v_pessoa := coalesce(v_eu, v_tec);

  -- datas da linha
  IF v_tipo = 'revisao' THEN
    v_ult_a := v_q.ultima_revisao; v_prox_a := v_q.proxima_revisao;
    v_ult_d := greatest(coalesce(v_ult_a, v_dia), v_dia);
    v_prox_d := CASE WHEN coalesce(v_q.visitas_ano, 0) > 0 AND v_ult_d = v_dia
                     THEN v_dia + round(365.0 / v_q.visitas_ano)::int ELSE v_prox_a END;
    UPDATE public.bmg_equipamentos SET ultima_revisao = v_ult_d, proxima_revisao = v_prox_d, updated_by = auth.uid() WHERE id = v_q.id;
  ELSE
    v_ult_a := v_i.ultima; v_prox_a := v_i.validade;
    v_ult_d := greatest(coalesce(v_ult_a, v_dia), v_dia);
    v_prox_d := coalesce(p_validade, v_prox_a);
    UPDATE public.bmg_inspecoes SET ultima = v_ult_d, validade = v_prox_d, updated_by = auth.uid() WHERE id = v_i.id;
  END IF;

  -- anomalia → ocorrência corretiva (mesma numeração e evento de bmg_criar_ocorrencia; sem pedir ocorrencias.criar)
  IF v_res = 'anomalia' THEN
    v_titulo := left(coalesce(nullif(btrim(p_anomalia_titulo), ''),
                              CASE WHEN v_tipo = 'revisao' THEN 'Anomalia na revisão: ' || v_q.nome
                                   ELSE 'Anomalia na inspeção: ' || replace(v_i.tipo, '_', ' ') END), 200);
    v_resp := CASE WHEN v_pessoa IS NOT NULL AND public.bmg_pessoa_ativa(v_pessoa, v_org) THEN v_pessoa END;
    v_ano := extract(year FROM (now() AT TIME ZONE 'Europe/Lisbon'))::integer;
    INSERT INTO public.bmg_ocorrencias (organization_id, edificio_id, numero, espaco_id, equipamento_id, titulo, descricao, tipo,
                                        prioridade, origem, responsavel_pessoa_id, responsavel_nome, criada_em, demo, created_by, updated_by)
    VALUES (v_org, v_ed, 'OC-' || v_ano || '-' || lpad(public.bmg_proximo_numero(v_org, 'OC', v_ano)::text, 4, '0'),
            v_esp, v_eq, v_titulo, v_nota, 'corretiva', 'media', 'equipa', v_resp,
            CASE WHEN v_resp IS NOT NULL THEN public.bmg_pessoa_nome(v_resp) END, now(), v_demo, auth.uid(), auth.uid())
    RETURNING id INTO v_oc;
    PERFORM public.bmg_evento(v_oc, 'criada', 'Ocorrência registada: ' || v_titulo
                              || CASE WHEN v_tipo = 'revisao' THEN ' (anomalia na revisão de ' ELSE ' (anomalia na inspeção de ' END
                              || to_char(v_dia, 'DD/MM/YYYY') || ')');
  END IF;

  INSERT INTO public.bmg_manutencao_registos (organization_id, edificio_id, tipo, equipamento_id, inspecao_id, dia, pessoa_id, resultado,
                                              nota, fotos, ocorrencia_id, validade_nova, ultima_antes, proxima_antes, ultima_depois,
                                              proxima_depois, registado_por, registado_por_nome, demo)
  VALUES (v_org, v_ed, v_tipo, v_eq, CASE WHEN v_tipo = 'inspecao' THEN v_i.id END, v_dia, v_pessoa, v_res,
          v_nota, v_fotos, v_oc, p_validade, v_ult_a, v_prox_a, v_ult_d, v_prox_d, auth.uid(), public.bmg_nome_utilizador(), v_demo)
  RETURNING id INTO v_id;

  RETURN jsonb_build_object('registo_id', v_id, 'proxima', v_prox_d, 'ocorrencia_id', v_oc);
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22007', '22008', '22001', '23503', '23505') THEN
    RAISE;
  END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
  RETURN NULL;
END;
$function$;

-- Anular um registo de manutenção (engano). Editar: qualquer; só registar: os próprios nas 24 h seguintes. Repõe ultima/proxima
-- (ou ultima/validade) de antes se a linha ainda tiver as datas que este registo lá pôs (senão alguém já as mudou: não mexe).
-- A ocorrência aberta por uma anomalia fica (só leva uma nota). Devolve {registo_id, repostas, ultima, proxima}.
CREATE FUNCTION public.bmg_anular_registo_manutencao(p_registo uuid, p_motivo text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_r public.bmg_manutencao_registos%ROWTYPE;
  v_dona uuid;
  v_ult date; v_prox date; v_rep boolean := false;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  SELECT * INTO v_r FROM public.bmg_manutencao_registos WHERE id = p_registo FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Registo não encontrado.' USING ERRCODE = 'P0002'; END IF;
  v_dona := (SELECT organization_id FROM public.bmg_edificios WHERE id = v_r.edificio_id);
  IF NOT public.bmg_f4_pode(ARRAY['bmg.manutencao.editar'], v_r.organization_id, v_dona) THEN
    PERFORM public.bmg_f4_exigir(ARRAY['bmg.manutencao.registar'], v_r.organization_id, v_dona, 'anular registos de manutenção');
    IF v_r.registado_por IS DISTINCT FROM auth.uid() OR v_r.registado_em < now() - interval '24 hours' THEN
      RAISE EXCEPTION 'BMG002: Só pode anular os próprios registos nas 24 horas seguintes.' USING ERRCODE = '42501';
    END IF;
  END IF;
  IF v_r.anulado_em IS NOT NULL THEN RAISE EXCEPTION 'BMG068: Este registo já foi anulado.' USING ERRCODE = '23514'; END IF;
  IF nullif(btrim(p_motivo), '') IS NULL THEN RAISE EXCEPTION 'BMG005: o motivo é obrigatório.' USING ERRCODE = '22023'; END IF;

  UPDATE public.bmg_manutencao_registos SET anulado_em = now(), anulado_por = auth.uid(), motivo_anulacao = left(btrim(p_motivo), 1000)
   WHERE id = p_registo;

  IF v_r.tipo = 'revisao' THEN
    SELECT ultima_revisao, proxima_revisao INTO v_ult, v_prox FROM public.bmg_equipamentos WHERE id = v_r.equipamento_id FOR UPDATE;
    IF v_ult IS NOT DISTINCT FROM v_r.ultima_depois AND v_prox IS NOT DISTINCT FROM v_r.proxima_depois THEN
      UPDATE public.bmg_equipamentos SET ultima_revisao = v_r.ultima_antes, proxima_revisao = v_r.proxima_antes, updated_by = auth.uid()
       WHERE id = v_r.equipamento_id;
      v_ult := v_r.ultima_antes; v_prox := v_r.proxima_antes; v_rep := true;
    END IF;
  ELSE
    SELECT ultima, validade INTO v_ult, v_prox FROM public.bmg_inspecoes WHERE id = v_r.inspecao_id FOR UPDATE;
    IF v_ult IS NOT DISTINCT FROM v_r.ultima_depois AND v_prox IS NOT DISTINCT FROM v_r.proxima_depois THEN
      UPDATE public.bmg_inspecoes SET ultima = v_r.ultima_antes, validade = v_r.proxima_antes, updated_by = auth.uid()
       WHERE id = v_r.inspecao_id;
      v_ult := v_r.ultima_antes; v_prox := v_r.proxima_antes; v_rep := true;
    END IF;
  END IF;

  IF v_r.ocorrencia_id IS NOT NULL THEN
    PERFORM public.bmg_evento(v_r.ocorrencia_id, 'nota',
      'O registo de ' || CASE WHEN v_r.tipo = 'revisao' THEN 'revisão' ELSE 'inspeção' END || ' de ' || to_char(v_r.dia, 'DD/MM/YYYY')
      || ' que abriu esta ocorrência foi anulado: ' || left(btrim(p_motivo), 1000));
  END IF;
  RETURN jsonb_build_object('registo_id', p_registo, 'repostas', v_rep, 'ultima', v_ult, 'proxima', v_prox);
END;
$function$;

-- ==============================================================================
-- 9. bmg_ler_meu_dia
-- ==============================================================================
-- O dia da pessoa ligada à conta (todas as fichas do RH da sessão nas empresas onde tem bmg.tecnico.area, módulo ativo).
-- Sem bmg.tecnico.area em lado nenhum: BMG002. Com a permissão mas sem ficha ligada: {sem_conta: true}.
-- Tarefas = blocos da Agenda da pessoa (bmg_agenda_blocos: ajustes e atrasos levados para hoje) dos tipos turno, limpeza,
-- ocorrência, revisão e inspeção, mais o que a pessoa já fez nesse dia (registos de limpeza/manutenção não anulados em seu nome e
-- ocorrências de que é responsável resolvidas nesse dia) — estado 'feita'. Sem backlog/prazos FM/contratos (são da gestão).
CREATE FUNCTION public.bmg_ler_meu_dia(p_dia date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_hoje date := public.bmg_hoje();
  v_dia date := coalesce(p_dia, public.bmg_hoje());
  v_fim date;
  v_ini1 date; v_ini2 date;
  v_agora time := (now() AT TIME ZONE 'Europe/Lisbon')::time;
  v_orgs uuid[]; v_pessoas uuid[]; v_porgs uuid[]; v_p uuid;
  v_all jsonb; v_t jsonb; v_s jsonb; v_pessoa jsonb; v_perm jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  v_orgs := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.tecnico.area') o WHERE public.org_modulo_ativo(o, 'bmg_edificios'));
  IF cardinality(v_orgs) = 0 THEN
    RAISE EXCEPTION 'BMG002: Sem permissão para a área do técnico.' USING ERRCODE = '42501';
  END IF;
  SELECT array_agg(x.pessoa_id ORDER BY x.empresa, x.ligada_em), array_agg(x.organization_id ORDER BY x.empresa, x.ligada_em)
    INTO v_pessoas, v_porgs
    FROM (SELECT DISTINCT ON (pc.pessoa_id) pc.pessoa_id, pc.organization_id, pc.ligada_em, public.bmg_nome_curto(pc.organization_id) AS empresa
            FROM public.pessoas_contas pc JOIN public.anew_users u ON u.id = pc.anew_user_id
            JOIN public.pessoas p ON p.id = pc.pessoa_id AND p.deleted_at IS NULL
           WHERE u.auth_user_id = auth.uid() AND u.deleted_at IS NULL AND pc.revogada_em IS NULL AND pc.organization_id = ANY (v_orgs)
           ORDER BY pc.pessoa_id, pc.ligada_em DESC) x;
  IF v_pessoas IS NULL THEN RETURN jsonb_build_object('sem_conta', true); END IF;
  v_p := v_pessoas[1];
  v_fim := v_dia + 6;
  v_ini1 := v_dia - (extract(isodow FROM v_dia)::int - 1);
  v_ini2 := v_fim - (extract(isodow FROM v_fim)::int - 1);

  WITH bl AS (
    SELECT * FROM public.bmg_agenda_blocos(v_ini1, v_pessoas)
    UNION ALL
    SELECT * FROM public.bmg_agenda_blocos(v_ini2, v_pessoas) WHERE v_ini2 <> v_ini1
  ),
  -- por fazer / em curso (blocos da Agenda)
  b AS (SELECT bl.dia, bl.tipo, bl.ref_id, bl.edificio_id, bl.atraso, bl.hora_inicio, bl.hora_fim,
               false AS feito, NULL::uuid AS reg_id, NULL::timestamptz AS feita_em, NULL::uuid AS reg_por, NULL::timestamptz AS reg_em,
               NULL::jsonb AS reg_fotos
          FROM bl
         WHERE bl.tipo IN ('turno', 'limpeza', 'ocorrencia', 'revisao', 'inspecao') AND bl.pessoa_id = ANY (v_pessoas)
           AND bl.dia BETWEEN v_dia AND v_fim AND public.org_modulo_ativo(bl.organization_id, 'bmg_edificios')),
  -- feitas: limpeza
  lr AS (SELECT r.feita_em AS dia, 'limpeza'::text AS tipo, r.tarefa_id AS ref_id, r.edificio_id, false AS atraso,
                NULL::text AS hora_inicio, NULL::text AS hora_fim, true AS feito, r.id AS reg_id, r.registado_em AS feita_em,
                r.registado_por AS reg_por, r.registado_em AS reg_em, r.fotos AS reg_fotos
           FROM public.bmg_limpeza_registos r
          WHERE r.anulado_em IS NULL AND r.pessoa_id = ANY (v_pessoas) AND r.feita_em BETWEEN v_dia AND v_fim),
  -- feitas: revisões e inspeções
  mr AS (SELECT r.dia, r.tipo, CASE WHEN r.tipo = 'revisao' THEN r.equipamento_id ELSE r.inspecao_id END, r.edificio_id, false,
                NULL::text, NULL::text, true, r.id, r.registado_em, r.registado_por, r.registado_em, r.fotos
           FROM public.bmg_manutencao_registos r
          WHERE r.anulado_em IS NULL AND r.pessoa_id = ANY (v_pessoas) AND r.dia BETWEEN v_dia AND v_fim),
  -- feitas: ocorrências resolvidas nesse dia
  orr AS (SELECT (o.resolvida_em AT TIME ZONE 'Europe/Lisbon')::date, 'ocorrencia'::text, o.id, o.edificio_id, false,
                 NULL::text, NULL::text, true, NULL::uuid, o.resolvida_em, NULL::uuid, NULL::timestamptz, NULL::jsonb
            FROM public.bmg_ocorrencias o
           WHERE o.responsavel_pessoa_id = ANY (v_pessoas) AND o.estado = 'resolvida'
             AND (o.resolvida_em AT TIME ZONE 'Europe/Lisbon')::date BETWEEN v_dia AND v_fim),
  u AS (SELECT DISTINCT ON (x.dia, x.tipo, x.ref_id) x.*
          FROM (SELECT * FROM b UNION ALL SELECT * FROM lr UNION ALL SELECT * FROM mr UNION ALL SELECT * FROM orr) x
         ORDER BY x.dia, x.tipo, x.ref_id, x.feito DESC, x.atraso DESC)
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'dia', u.dia,
           'chave', u.tipo || '|' || u.ref_id || '|' || u.dia,
           'tipo', u.tipo, 'ref_id', u.ref_id,
           'edificio_id', u.edificio_id, 'edificio_nome', e.nome, 'morada', e.morada,
           'espaco', es.nome,
           'titulo', CASE u.tipo WHEN 'turno' THEN 'Turno da portaria'
                                 WHEN 'limpeza' THEN lt.tarefa
                                 WHEN 'revisao' THEN 'Revisão · ' || q.nome
                                 WHEN 'inspecao' THEN 'Inspeção · ' || replace(i.tipo, '_', ' ')
                                 WHEN 'ocorrencia' THEN o.numero || ' · ' || o.titulo END,
           'detalhe', CASE u.tipo WHEN 'turno' THEN 'Portaria'
                                  WHEN 'limpeza' THEN 'cada ' || lt.frequencia_dias || CASE WHEN lt.frequencia_dias = 1 THEN ' dia' ELSE ' dias' END
                                  WHEN 'revisao' THEN nullif(concat_ws(' · ', replace(q.tipo, '_', ' '), q.marca), '')
                                  WHEN 'inspecao' THEN i.entidade_inspetora
                                  WHEN 'ocorrencia' THEN 'prioridade ' || o.prioridade END,
           'hora_inicio', u.hora_inicio, 'hora_fim', u.hora_fim,
           'atraso', u.atraso AND NOT u.feito,
           'estado', CASE WHEN u.feito THEN 'feita'
                          WHEN u.tipo = 'ocorrencia' THEN CASE o.estado WHEN 'em_curso' THEN 'em_curso' WHEN 'resolvida' THEN 'feita' ELSE 'por_fazer' END
                          WHEN u.tipo = 'turno' THEN
                            CASE WHEN u.dia < v_hoje THEN 'feita'
                                 WHEN u.dia > v_hoje THEN 'por_fazer'
                                 WHEN u.hora_fim::time > u.hora_inicio::time THEN
                                   CASE WHEN v_agora >= u.hora_fim::time THEN 'feita'
                                        WHEN v_agora >= u.hora_inicio::time THEN 'em_curso' ELSE 'por_fazer' END
                                 WHEN v_agora >= u.hora_inicio::time THEN 'em_curso' ELSE 'por_fazer' END
                          ELSE 'por_fazer' END,
           'registo_id', u.reg_id, 'feita_em', u.feita_em,
           'pode_anular', CASE WHEN u.reg_id IS NULL THEN false
                               WHEN u.tipo = 'limpeza' THEN
                                 public.bmg_f4_pode(ARRAY['bmg.limpeza.editar'], lt.organization_id, e.organization_id)
                                 OR (u.reg_por = auth.uid() AND u.reg_em >= now() - interval '24 hours'
                                     AND public.bmg_f4_pode(ARRAY['bmg.limpeza.registar'], lt.organization_id, e.organization_id))
                               ELSE
                                 public.bmg_f4_pode(ARRAY['bmg.manutencao.editar'], coalesce(i.organization_id, q.organization_id), e.organization_id)
                                 OR (u.reg_por = auth.uid() AND u.reg_em >= now() - interval '24 hours'
                                     AND public.bmg_f4_pode(ARRAY['bmg.manutencao.registar'], coalesce(i.organization_id, q.organization_id), e.organization_id))
                               END,
           'fotos', CASE WHEN u.reg_fotos IS NOT NULL THEN u.reg_fotos
                         WHEN u.tipo = 'ocorrencia' THEN coalesce((SELECT jsonb_agg(f.caminho ORDER BY f.created_at, f.id)
                                                                     FROM public.bmg_ocorrencia_fotos f WHERE f.ocorrencia_id = o.id), '[]'::jsonb)
                         ELSE '[]'::jsonb END,
           'contactos', (SELECT coalesce(jsonb_agg(c.j ORDER BY c.ord, c.j ->> 'nome'), '[]'::jsonb) FROM (
                           SELECT 1 AS ord, jsonb_build_object('papel', 'Gestor do edifício', 'nome', public.bmg_pessoa_nome(g.id),
                                                               'telefone', g.telefone_trabalho) AS j
                             FROM public.pessoas g WHERE g.id = e.gestor_pessoa_id AND g.deleted_at IS NULL
                           UNION ALL
                           SELECT 2, jsonb_build_object('papel', 'Portaria', 'nome', public.bmg_pessoa_nome(pp.id), 'telefone', pp.telefone_trabalho)
                             FROM public.bmg_equipa_atribuicoes a JOIN public.pessoas pp ON pp.id = a.pessoa_id AND pp.deleted_at IS NULL
                            WHERE a.edificio_id = e.id AND a.funcao = 'concierge' AND (a.desde IS NULL OR a.desde <= u.dia)
                              AND (a.ate IS NULL OR a.ate >= u.dia) AND NOT (a.pessoa_id = ANY (v_pessoas))
                           UNION ALL
                           SELECT 3, jsonb_build_object('papel', 'Contacto do edifício',
                                                        'nome', coalesce(nullif(btrim(e.contacto_nome), ''), nullif(btrim(e.admin_nome), '')),
                                                        'telefone', nullif(btrim(e.telefone), ''))
                            WHERE e.id IS NOT NULL AND (nullif(btrim(e.telefone), '') IS NOT NULL OR nullif(btrim(e.contacto_nome), '') IS NOT NULL
                                                        OR nullif(btrim(e.admin_nome), '') IS NOT NULL)) c),
           'ocorrencia', CASE WHEN o.id IS NOT NULL THEN jsonb_build_object(
                           'numero', o.numero, 'estado', o.estado, 'prioridade', o.prioridade, 'tipo', o.tipo,
                           'sla_limite', CASE WHEN o.sla_horas IS NOT NULL THEN o.criada_em + make_interval(hours => o.sla_horas) END,
                           'descricao', o.descricao) END,
           'equipamento', CASE WHEN q.id IS NOT NULL THEN jsonb_build_object('nome', q.nome, 'tipo', q.tipo, 'marca', q.marca) END)
           ORDER BY u.dia, u.feito, coalesce(u.hora_inicio, '99'), u.atraso DESC,
                    array_position(ARRAY['turno', 'ocorrencia', 'limpeza', 'revisao', 'inspecao'], u.tipo), u.ref_id), '[]'::jsonb)
    INTO v_all
    FROM u
    LEFT JOIN public.bmg_edificios e ON e.id = u.edificio_id
    LEFT JOIN public.bmg_limpeza_tarefas lt ON u.tipo = 'limpeza' AND lt.id = u.ref_id
    LEFT JOIN public.bmg_inspecoes i ON u.tipo = 'inspecao' AND i.id = u.ref_id
    LEFT JOIN public.bmg_ocorrencias o ON u.tipo = 'ocorrencia' AND o.id = u.ref_id
    LEFT JOIN public.bmg_equipamentos q ON q.id = CASE u.tipo WHEN 'revisao' THEN u.ref_id WHEN 'inspecao' THEN i.equipamento_id
                                                              WHEN 'ocorrencia' THEN o.equipamento_id END
    LEFT JOIN public.bmg_espacos es ON es.id = CASE u.tipo WHEN 'limpeza' THEN lt.espaco_id WHEN 'ocorrencia' THEN o.espaco_id
                                                           WHEN 'turno' THEN NULL ELSE q.espaco_id END;

  SELECT coalesce(jsonb_agg(t - 'dia'), '[]'::jsonb) INTO v_t FROM jsonb_array_elements(v_all) t WHERE (t ->> 'dia')::date = v_dia;
  SELECT jsonb_agg(jsonb_build_object('dia', d::date, 'n', (SELECT count(*) FROM jsonb_array_elements(v_all) t WHERE (t ->> 'dia')::date = d::date))
                   ORDER BY d)
    INTO v_s FROM generate_series(v_dia, v_fim, interval '1 day') d;

  SELECT jsonb_build_object('pessoa_id', p.id, 'nome', public.bmg_pessoa_nome(p.id), 'primeiro_nome', p.primeiro_nome, 'cargo', p.cargo,
                            'empresa', public.bmg_nome_curto(p.organization_id), 'organization_id', p.organization_id)
    INTO v_pessoa FROM public.pessoas p WHERE p.id = v_p;

  v_perm := jsonb_build_object(
    'limpeza_registar',     EXISTS (SELECT 1 FROM unnest(v_porgs) g WHERE public.bmg_pode('bmg.limpeza.registar', g) OR public.bmg_pode('bmg.limpeza.editar', g)),
    'manutencao_registar',  EXISTS (SELECT 1 FROM unnest(v_porgs) g WHERE public.bmg_pode('bmg.manutencao.registar', g) OR public.bmg_pode('bmg.manutencao.editar', g)),
    'ocorrencias_executar', EXISTS (SELECT 1 FROM unnest(v_porgs) g WHERE public.bmg_pode('bmg.ocorrencias.executar', g) OR public.bmg_pode('bmg.ocorrencias.editar', g)),
    'concierge_registar',   EXISTS (SELECT 1 FROM unnest(v_porgs) g WHERE public.bmg_pode('bmg.concierge.registar', g) OR public.bmg_pode('bmg.concierge.editar', g)));

  RETURN jsonb_build_object('dia', v_dia, 'hoje', v_hoje, 'pessoa', v_pessoa, 'tarefas', v_t, 'semana', v_s, 'permissoes', v_perm);
END;
$function$;

-- ==============================================================================
-- 10. Privilégios
-- ==============================================================================
DO $privs$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT p.oid::regprocedure AS f, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public'
              AND p.proname IN ('bmg_pessoas_da_sessao', 'bmg_at_fotos_pode_escrever', 'bmg_at_fotos_pode_ler', 'bmg_at_fotos_pode_apagar',
                                'bmg_at_validar_fotos', 'bmg_exigir_executar_oc', 'bmg_limpeza_feita', 'bmg_registar_manutencao_feita',
                                'bmg_anular_registo_manutencao', 'bmg_ler_meu_dia') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.f);
    -- internas (só chamadas por outras DEFINER): sem EXECUTE para clientes; auxiliares das políticas: com (a política corre como quem pede)
    IF r.proname NOT IN ('bmg_at_validar_fotos', 'bmg_exigir_executar_oc') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.f);
    END IF;
  END LOOP;
END;
$privs$;

-- ==============================================================================
-- 11. Verificação
-- ==============================================================================
DO $verif$
BEGIN
  IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname LIKE 'bmg\_at\_fotos\_storage\_%') <> 3
     OR (SELECT count(*) FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname LIKE 'bmg\_oc\_fotos\_storage\_%') <> 3 THEN
    RAISE EXCEPTION 'V1: políticas do storage em falta.';
  END IF;
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.bmg_manutencao_registos'::regclass) THEN
    RAISE EXCEPTION 'V2: bmg_manutencao_registos sem RLS.';
  END IF;
  IF has_table_privilege('authenticated', 'public.bmg_manutencao_registos', 'INSERT')
     OR has_table_privilege('authenticated', 'public.bmg_manutencao_registos', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.bmg_manutencao_registos', 'DELETE') THEN
    RAISE EXCEPTION 'V3: escrita direta em bmg_manutencao_registos.';
  END IF;
  IF has_function_privilege('authenticated', 'public.bmg_at_validar_fotos(jsonb)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_exigir_executar_oc(uuid, uuid, text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_ler_meu_dia(date)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_limpeza_feita(uuid, date, uuid, text, jsonb)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_ler_meu_dia(date)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_limpeza_feita(uuid, date, uuid, text, jsonb)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_registar_manutencao_feita(text, uuid, text, text, jsonb, date, date, text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_anular_registo_manutencao(uuid, text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_at_fotos_pode_ler(text)', 'EXECUTE')
     -- as substituídas continuam como estavam
     OR NOT has_function_privilege('authenticated', 'public.bmg_mudar_estado_ocorrencia(uuid, text, text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_ler_agenda(uuid, date)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_nota_ocorrencia(uuid, text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V4: privilégios das funções errados.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname IN ('bmg_ler_meu_dia', 'bmg_registar_manutencao_feita', 'bmg_anular_registo_manutencao',
                'bmg_pessoas_da_sessao', 'bmg_exigir_executar_oc', 'bmg_at_validar_fotos', 'bmg_at_fotos_pode_ler', 'bmg_at_fotos_pode_escrever',
                'bmg_at_fotos_pode_apagar', 'bmg_limpeza_feita', 'bmg_mudar_estado_ocorrencia', 'bmg_nota_ocorrencia', 'bmg_aplicar_material',
                'bmg_registar_foto_ocorrencia', 'bmg_ler_agenda')
                AND (NOT p.prosecdef OR p.proconfig IS NULL OR NOT ('search_path=""' = ANY (p.proconfig)))) THEN
    RAISE EXCEPTION 'V5: função sem SECURITY DEFINER / search_path vazio.';
  END IF;
  IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.proname IN ('bmg_limpeza_feita', 'bmg_mudar_estado_ocorrencia', 'bmg_nota_ocorrencia',
                                                    'bmg_aplicar_material', 'bmg_registar_foto_ocorrencia', 'bmg_ler_agenda')) <> 6 THEN
    RAISE EXCEPTION 'V6: overloads inesperados.';
  END IF;
  IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.proname IN ('bmg_mudar_estado_ocorrencia', 'bmg_nota_ocorrencia', 'bmg_aplicar_material', 'bmg_registar_foto_ocorrencia')
         AND p.prosrc LIKE '%bmg_exigir_executar_oc(o.organization_id, o.responsavel_pessoa_id,%') <> 4
     OR NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = 'public.bmg_ler_agenda(uuid, date)'::regprocedure AND prosrc LIKE '%bmg.tecnico.area%') THEN
    RAISE EXCEPTION 'V7: as substituições não ficaram.';
  END IF;
END;
$verif$;

COMMIT;
