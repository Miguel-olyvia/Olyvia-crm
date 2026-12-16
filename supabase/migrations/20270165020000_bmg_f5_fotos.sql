-- ==============================================================================
-- 20270165020000 — BMG-Services, Fase 5 (3/3): Fotografias 360°, fotografias do edifício e «Fotografar fachadas»
-- ==============================================================================
-- Desenho: vault/olyvia-edificios/f5-desenho-bd.md. Protótipo: vFotos(b) (separador «Fotografias 360°»: paragens com uma
-- fotografia equirretangular cada, pontos das ocorrências e equipamentos do espaço, «Fotografias do edifício») e o diálogo
-- «Fotografar fachadas» (uma fotografia por face — frente, traseira, lateral esquerda e direita — com o corte em %, usada
-- pela maquete 3D).
--
-- Armazenamento: bucket PRIVADO novo 'bmg-fotos' (25 MB, só JPEG, PNG e WebP), como o padrão do Catálogo (catalogo-modelos3d:
-- caminho «{organização}/…», políticas em storage.objects por permissão). Caminho: {dona}/{edificio}/{uuid}.{jpg|jpeg|png|webp}.
--   ler (URL assinado)  — o edifício é visível ao utilizador (bmg_edificios_visiveis: dona ou empresa ligada em vigor);
--   carregar / apagar    — bmg.edificios.editar na dona e o edifício é dessa dona.
--   Uma política RESTRICTIVE fecha o bucket a anon. Sem UPDATE (substituir = carregar outro ficheiro).
-- O ecrã carrega o ficheiro para o bucket e depois regista-o com bmg_registar_foto, que confirma que o objeto existe no bucket
-- (tamanho e tipo lidos de storage.objects, nunca do pedido). Apagar devolve o caminho para o ecrã remover o ficheiro.
-- O cliente do portal NÃO vê estas fotografias nesta fase.
--
-- O que cria (só objetos NOVOS + o bucket e 4 políticas bmg_fotos_* em storage.objects; nenhuma função existente é alterada):
--  · Tabelas: bmg_fotos (360, normal, fachada), bmg_paragens (pontos do percurso 360°).
--  · RPC: bmg_ler_fotos, bmg_garantir_paragens, bmg_guardar_paragem, bmg_apagar_paragem, bmg_registar_foto, bmg_guardar_foto,
--         bmg_apagar_foto.
--  · A fachada também fica em bmg_edificios.fachadas[face] = {foto_id, caminho, t, b, l, r} (a coluna que a maquete já lê).
-- Reversão: supabase/rascunhos/f5/REVERTER-f5.sql (secção 3).
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_portal_utilizadores') IS NULL THEN RAISE EXCEPTION 'G1: falta 20270165010000.'; END IF;
  IF EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'bmg-fotos') THEN RAISE EXCEPTION 'G2: o bucket bmg-fotos já existe.'; END IF;
  IF EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname LIKE 'bmg\_fotos\_%') THEN
    RAISE EXCEPTION 'G2: já há políticas bmg_fotos_* em storage.objects.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relname IN ('bmg_fotos', 'bmg_paragens')) THEN
    RAISE EXCEPTION 'G2: já existem tabelas desta migração.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname IN ('bmg_fotos_caminho_ok', 'bmg_fotos_pode_escrever', 'bmg_fachada_sync',
                'bmg_ler_fotos', 'bmg_garantir_paragens', 'bmg_guardar_paragem', 'bmg_apagar_paragem', 'bmg_registar_foto',
                'bmg_guardar_foto', 'bmg_apagar_foto')) THEN
    RAISE EXCEPTION 'G2: já há funções com estes nomes.';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. Bucket e políticas
-- ==============================================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('bmg-fotos', 'bmg-fotos', false, 26214400, ARRAY['image/jpeg', 'image/png', 'image/webp']);

-- {dona}/{edificio}/{uuid}.{ext} com a dona a ser mesmo a dona desse edifício
CREATE FUNCTION public.bmg_fotos_caminho_ok(p_nome text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  -- CASE: o cast a uuid só corre depois de o formato estar confirmado
  SELECT CASE WHEN coalesce(p_nome ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$', false)
              THEN EXISTS (SELECT 1 FROM public.bmg_edificios e
                            WHERE e.id = split_part(p_nome, '/', 2)::uuid AND e.organization_id = split_part(p_nome, '/', 1)::uuid
                              AND e.deleted_at IS NULL)
              ELSE false END
$function$;

CREATE FUNCTION public.bmg_fotos_pode_escrever(p_nome text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT CASE WHEN public.bmg_fotos_caminho_ok(p_nome)
              THEN public.org_modulo_ativo(split_part(p_nome, '/', 1)::uuid, 'bmg_edificios')
                   AND public.bmg_pode('bmg.edificios.editar', split_part(p_nome, '/', 1)::uuid)
              ELSE false END
$function$;

CREATE POLICY bmg_fotos_ler ON storage.objects AS PERMISSIVE FOR SELECT TO authenticated
USING (bucket_id = 'bmg-fotos'
       AND CASE WHEN public.bmg_fotos_caminho_ok(name)
                THEN split_part(name, '/', 2)::uuid IN (SELECT public.bmg_edificios_visiveis())
                ELSE false END);
CREATE POLICY bmg_fotos_criar ON storage.objects AS PERMISSIVE FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'bmg-fotos' AND public.bmg_fotos_pode_escrever(name));
CREATE POLICY bmg_fotos_apagar ON storage.objects AS PERMISSIVE FOR DELETE TO authenticated
USING (bucket_id = 'bmg-fotos' AND public.bmg_fotos_pode_escrever(name));
CREATE POLICY bmg_fotos_fechado_anon ON storage.objects AS RESTRICTIVE FOR ALL TO anon
USING (bucket_id <> 'bmg-fotos') WITH CHECK (bucket_id <> 'bmg-fotos');
COMMENT ON POLICY bmg_fotos_fechado_anon ON storage.objects IS
  'Fecha o bucket bmg-fotos a anon (RESTRICTIVE: nenhuma política permissiva o reabre). Desde 20270165020000.';

-- ==============================================================================
-- 2. Tabelas
-- ==============================================================================
CREATE TABLE public.bmg_fotos (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL,                               -- a dona do edifício
  edificio_id      uuid NOT NULL,
  tipo             text NOT NULL CHECK (tipo IN ('360', 'normal', 'fachada')),
  caminho          text NULL CHECK (caminho IS NULL OR length(caminho) <= 200),   -- NULL só no marcador da demonstração
  bytes            bigint NULL CHECK (bytes IS NULL OR bytes BETWEEN 1 AND 26214400),
  mime             text NULL CHECK (mime IS NULL OR mime IN ('image/jpeg', 'image/png', 'image/webp')),
  legenda          text NULL CHECK (legenda IS NULL OR length(legenda) <= 300),
  tirada_em        date NULL,
  espaco_id        uuid NULL,
  face             text NULL CHECK (face IS NULL OR face IN ('frente', 'traseira', 'esq', 'dir')),
  corte            jsonb NOT NULL DEFAULT '{"t":0,"b":0,"l":0,"r":0}'::jsonb CHECK (jsonb_typeof(corte) = 'object' AND pg_column_size(corte) <= 200),
  demo             boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid NULL,
  created_by_nome  text NULL,
  CONSTRAINT bmg_fotos_id_ed_key UNIQUE (id, edificio_id),
  CONSTRAINT bmg_fotos_caminho_uq UNIQUE (caminho),
  CONSTRAINT bmg_fotos_edificio_fkey FOREIGN KEY (edificio_id, organization_id)
    REFERENCES public.bmg_edificios(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT bmg_fotos_espaco_fkey FOREIGN KEY (espaco_id, edificio_id)
    REFERENCES public.bmg_espacos(id, edificio_id) ON DELETE SET NULL (espaco_id),
  CONSTRAINT bmg_fotos_face CHECK ((tipo = 'fachada') = (face IS NOT NULL)),
  CONSTRAINT bmg_fotos_marcador CHECK (caminho IS NOT NULL OR demo),
  CONSTRAINT bmg_fotos_caminho_prefixo CHECK (caminho IS NULL OR caminho LIKE organization_id::text || '/' || edificio_id::text || '/%')
);
CREATE UNIQUE INDEX bmg_fotos_fachada_uq ON public.bmg_fotos (edificio_id, face) WHERE tipo = 'fachada';
CREATE INDEX bmg_fotos_edificio_idx ON public.bmg_fotos (edificio_id, organization_id);
CREATE INDEX bmg_fotos_org_idx ON public.bmg_fotos (organization_id);
CREATE INDEX bmg_fotos_espaco_idx ON public.bmg_fotos (espaco_id, edificio_id) WHERE espaco_id IS NOT NULL;
COMMENT ON TABLE public.bmg_fotos IS
  'BMG Fase 5: fotografias do edifício no bucket privado bmg-fotos ({dona}/{edificio}/{uuid}.ext): 360° (das paragens), normais e de fachada (com corte). Escrita só por RPC.';

CREATE TABLE public.bmg_paragens (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL,
  edificio_id      uuid NOT NULL,
  espaco_id        uuid NULL,
  nome             text NOT NULL CHECK (length(btrim(nome)) BETWEEN 1 AND 120),
  ordem            smallint NOT NULL DEFAULT 0 CHECK (ordem BETWEEN 0 AND 999),
  foto_id          uuid NULL,
  demo             boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid NULL,
  CONSTRAINT bmg_paragens_edificio_fkey FOREIGN KEY (edificio_id, organization_id)
    REFERENCES public.bmg_edificios(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT bmg_paragens_espaco_fkey FOREIGN KEY (espaco_id, edificio_id)
    REFERENCES public.bmg_espacos(id, edificio_id) ON DELETE SET NULL (espaco_id),
  CONSTRAINT bmg_paragens_foto_fkey FOREIGN KEY (foto_id, edificio_id)
    REFERENCES public.bmg_fotos(id, edificio_id) ON DELETE SET NULL (foto_id)
);
CREATE UNIQUE INDEX bmg_paragens_foto_uq ON public.bmg_paragens (foto_id) WHERE foto_id IS NOT NULL;
CREATE INDEX bmg_paragens_edificio_idx ON public.bmg_paragens (edificio_id, organization_id);
CREATE INDEX bmg_paragens_org_idx ON public.bmg_paragens (organization_id);
CREATE INDEX bmg_paragens_espaco_idx ON public.bmg_paragens (espaco_id, edificio_id) WHERE espaco_id IS NOT NULL;
COMMENT ON TABLE public.bmg_paragens IS 'BMG Fase 5: paragens do percurso 360° (hall, garagem, cobertura…), cada uma com a sua fotografia 360°.';

CREATE TRIGGER trg_bmg_fotos_updated_at BEFORE UPDATE ON public.bmg_fotos FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_bmg_paragens_updated_at BEFORE UPDATE ON public.bmg_paragens FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_bmg_fotos_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_fotos
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();
CREATE TRIGGER trg_bmg_paragens_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_paragens
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();

REVOKE ALL ON public.bmg_fotos, public.bmg_paragens FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.bmg_fotos, public.bmg_paragens TO authenticated;
GRANT ALL ON public.bmg_fotos, public.bmg_paragens TO service_role;
ALTER TABLE public.bmg_fotos    ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_paragens ENABLE ROW LEVEL SECURITY;
CREATE POLICY bmg_fotos_ler ON public.bmg_fotos AS PERMISSIVE FOR SELECT TO authenticated
USING (edificio_id IN (SELECT public.bmg_edificios_visiveis()));
CREATE POLICY bmg_paragens_ler ON public.bmg_paragens AS PERMISSIVE FOR SELECT TO authenticated
USING (edificio_id IN (SELECT public.bmg_edificios_visiveis()));

-- ==============================================================================
-- 3. Auxiliar: fachada na coluna que a maquete lê
-- ==============================================================================
CREATE FUNCTION public.bmg_fachada_sync(p_edificio uuid, p_face text)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  f public.bmg_fotos%ROWTYPE;
BEGIN
  SELECT * INTO f FROM public.bmg_fotos WHERE edificio_id = p_edificio AND tipo = 'fachada' AND face = p_face;
  IF NOT FOUND OR f.caminho IS NULL THEN
    UPDATE public.bmg_edificios SET fachadas = fachadas - p_face, updated_by = auth.uid() WHERE id = p_edificio;
  ELSE
    UPDATE public.bmg_edificios SET fachadas = jsonb_set(fachadas, ARRAY[p_face],
             jsonb_build_object('foto_id', f.id, 'caminho', f.caminho, 't', coalesce((f.corte ->> 't')::int, 0),
                                'b', coalesce((f.corte ->> 'b')::int, 0), 'l', coalesce((f.corte ->> 'l')::int, 0),
                                'r', coalesce((f.corte ->> 'r')::int, 0)), true),
           updated_by = auth.uid()
     WHERE id = p_edificio;
  END IF;
END;
$function$;

-- ==============================================================================
-- 4. RPC
-- ==============================================================================
-- Separador «Fotografias 360°» + fachadas. Pontos de cada paragem: ocorrências abertas e equipamentos do espaço que o
-- utilizador já pode ver (mesmas regras das tabelas).
CREATE FUNCTION public.bmg_ler_fotos(p_edificio uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  e public.bmg_edificios%ROWTYPE;
  v_ed boolean;
BEGIN
  SELECT * INTO e FROM public.bmg_edificios WHERE id = p_edificio AND deleted_at IS NULL;
  IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM public.bmg_edificios_visiveis() v WHERE v = p_edificio) THEN
    RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  v_ed := public.org_modulo_ativo(e.organization_id, 'bmg_edificios') AND public.bmg_pode('bmg.edificios.editar', e.organization_id);
  RETURN jsonb_build_object(
    'edificio_id', e.id, 'bucket', 'bmg-fotos', 'prefixo', e.organization_id::text || '/' || e.id::text || '/',
    'paragens', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', p.id, 'nome', p.nome, 'ordem', p.ordem, 'espaco_id', p.espaco_id, 'espaco_nome', s.nome,
        'foto', CASE WHEN f.id IS NULL THEN NULL ELSE jsonb_build_object('id', f.id, 'caminho', f.caminho, 'bytes', f.bytes,
                                                                        'legenda', f.legenda, 'tirada_em', f.tirada_em) END,
        'pontos', CASE WHEN p.espaco_id IS NULL THEN '[]'::jsonb ELSE coalesce((
            SELECT jsonb_agg(x.j) FROM (
              SELECT jsonb_build_object('tipo', 'ocorrencia', 'id', o.id,
                       'texto', 'Ocorrência: ' || o.titulo || ' (' || CASE o.prioridade WHEN 'alta' THEN 'Alta' WHEN 'media' THEN 'Média' ELSE 'Baixa' END || ')') AS j
                FROM public.bmg_ocorrencias o
               WHERE o.espaco_id = p.espaco_id AND o.estado <> 'resolvida'
                 AND (o.organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.ocorrencias.ver'))
                      OR o.edificio_id IN (SELECT public.bmg_edificios_grupo_oc()))
              UNION ALL
              SELECT jsonb_build_object('tipo', 'equipamento', 'id', q.id,
                       'texto', 'Equipamento: ' || q.nome || ' · ' || CASE q.estado WHEN 'operacional' THEN 'Operacional'
                         WHEN 'revisao_agendada' THEN 'Revisão agendada' WHEN 'avariado' THEN 'Avariado' ELSE 'Fora de serviço' END)
                FROM public.bmg_equipamentos q
               WHERE q.espaco_id = p.espaco_id
                 AND (q.organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.manutencao.ver'))
                      OR q.edificio_id IN (SELECT public.bmg_edificios_dono_perm('bmg.edificios.ver')))) x), '[]'::jsonb) END)
        ORDER BY p.ordem, p.created_at)
      FROM public.bmg_paragens p LEFT JOIN public.bmg_espacos s ON s.id = p.espaco_id LEFT JOIN public.bmg_fotos f ON f.id = p.foto_id
     WHERE p.edificio_id = e.id), '[]'::jsonb),
    'fotos', coalesce((SELECT jsonb_agg(jsonb_build_object('id', f.id, 'caminho', f.caminho, 'bytes', f.bytes, 'legenda', f.legenda,
        'tirada_em', f.tirada_em, 'espaco_id', f.espaco_id, 'marcador', f.caminho IS NULL, 'criada_em', f.created_at,
        'criada_por_nome', f.created_by_nome) ORDER BY coalesce(f.tirada_em, f.created_at::date) DESC, f.created_at DESC)
      FROM public.bmg_fotos f WHERE f.edificio_id = e.id AND f.tipo = 'normal'), '[]'::jsonb),
    'fachadas', coalesce((SELECT jsonb_object_agg(f.face, jsonb_build_object('foto_id', f.id, 'caminho', f.caminho, 'corte', f.corte))
      FROM public.bmg_fotos f WHERE f.edificio_id = e.id AND f.tipo = 'fachada'), '{}'::jsonb),
    'fotos_360_sem_paragem', coalesce((SELECT jsonb_agg(jsonb_build_object('id', f.id, 'caminho', f.caminho, 'legenda', f.legenda))
      FROM public.bmg_fotos f WHERE f.edificio_id = e.id AND f.tipo = '360'
       AND NOT EXISTS (SELECT 1 FROM public.bmg_paragens p WHERE p.foto_id = f.id)), '[]'::jsonb),
    'permissoes', jsonb_build_object('editar', v_ed));
END;
$function$;

-- Paragens base como paragensBase() do protótipo (Entrada e hall; Garagem, se houver caves; Cobertura). Só se ainda não há nenhuma.
CREATE FUNCTION public.bmg_garantir_paragens(p_edificio uuid)
RETURNS integer LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  e public.bmg_edificios%ROWTYPE;
  v_n integer := 0;
BEGIN
  SELECT * INTO e FROM public.bmg_edificios WHERE id = p_edificio AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir('bmg.edificios.editar', e.organization_id, 'editar as fotografias do edifício');
  IF EXISTS (SELECT 1 FROM public.bmg_paragens WHERE edificio_id = e.id) THEN RETURN 0; END IF;
  INSERT INTO public.bmg_paragens (organization_id, edificio_id, espaco_id, nome, ordem, demo, created_by)
  SELECT e.organization_id, e.id,
         (SELECT s.id FROM public.bmg_espacos s WHERE s.edificio_id = e.id AND s.tipo = x.tipo ORDER BY s.nivel, s.nome LIMIT 1),
         x.nome, x.ordem, e.demo, auth.uid()
    FROM (VALUES ('Entrada e hall', 'rc', 1, true), ('Garagem', 'cave', 2, e.caves > 0), ('Cobertura', 'cobertura', 3, true)) AS x(nome, tipo, ordem, criar)
   WHERE x.criar;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$function$;

-- Campos: id ou edificio_id; nome, espaco_id, ordem.
CREATE FUNCTION public.bmg_guardar_paragem(p_dados jsonb)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  r public.bmg_paragens%ROWTYPE;
  e public.bmg_edificios%ROWTYPE;
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_esp uuid := nullif(p ->> 'espaco_id', '')::uuid;
  v_c text;
BEGIN
  IF v_id IS NOT NULL THEN
    SELECT * INTO r FROM public.bmg_paragens WHERE id = v_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Paragem não encontrada.' USING ERRCODE = 'P0002'; END IF;
    SELECT * INTO e FROM public.bmg_edificios WHERE id = r.edificio_id;
  ELSE
    SELECT * INTO e FROM public.bmg_edificios WHERE id = nullif(p ->> 'edificio_id', '')::uuid AND deleted_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002'; END IF;
  END IF;
  PERFORM public.bmg_exigir('bmg.edificios.editar', e.organization_id, 'editar as fotografias do edifício');
  IF p ? 'espaco_id' AND v_esp IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.bmg_espacos s WHERE s.id = v_esp AND s.edificio_id = e.id) THEN
    RAISE EXCEPTION 'BMG004: Espaço não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF v_id IS NULL THEN
    IF (SELECT count(*) FROM public.bmg_paragens WHERE edificio_id = e.id) >= 60 THEN
      RAISE EXCEPTION 'BMG005: no máximo 60 paragens por edifício.' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.bmg_paragens (organization_id, edificio_id, espaco_id, nome, ordem, demo, created_by)
    VALUES (e.organization_id, e.id, v_esp, btrim(coalesce(p ->> 'nome', '')),
            coalesce(nullif(p ->> 'ordem', '')::smallint, (SELECT coalesce(max(ordem), 0) + 1 FROM public.bmg_paragens WHERE edificio_id = e.id)),
            e.demo, auth.uid())
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.bmg_paragens SET
      nome      = CASE WHEN p ? 'nome' THEN btrim(coalesce(p ->> 'nome', '')) ELSE nome END,
      espaco_id = CASE WHEN p ? 'espaco_id' THEN v_esp ELSE espaco_id END,
      ordem     = CASE WHEN p ? 'ordem' THEN coalesce(nullif(p ->> 'ordem', '')::smallint, 0) ELSE ordem END
     WHERE id = v_id;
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

-- Apaga a paragem (e a sua fotografia 360°, se tiver). Devolve {caminho} para o ecrã remover o ficheiro do bucket.
CREATE FUNCTION public.bmg_apagar_paragem(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  r public.bmg_paragens%ROWTYPE;
  v_dona uuid; v_cam text;
BEGIN
  SELECT * INTO r FROM public.bmg_paragens WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Paragem não encontrada.' USING ERRCODE = 'P0002'; END IF;
  SELECT organization_id INTO v_dona FROM public.bmg_edificios WHERE id = r.edificio_id;
  PERFORM public.bmg_exigir('bmg.edificios.editar', v_dona, 'editar as fotografias do edifício');
  DELETE FROM public.bmg_paragens WHERE id = r.id;
  IF r.foto_id IS NOT NULL THEN
    DELETE FROM public.bmg_fotos WHERE id = r.foto_id RETURNING caminho INTO v_cam;
  END IF;
  RETURN jsonb_build_object('caminho', v_cam);
END;
$function$;

-- Regista um ficheiro já carregado no bucket. Campos: edificio_id, tipo ('360' | 'normal' | 'fachada'), caminho,
-- paragem_id (360: a foto passa a ser a da paragem), face (fachada: substitui a dessa face), corte {t,b,l,r} (0 a 45),
-- legenda, tirada_em, espaco_id. Marcador sem ficheiro (marcador: true, só em edifícios de demonstração).
-- Devolve {foto_id, caminho_substituido} — o ficheiro antigo (se houver) é para o ecrã remover do bucket.
CREATE FUNCTION public.bmg_registar_foto(p_dados jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  e public.bmg_edificios%ROWTYPE;
  v_tipo text := p ->> 'tipo';
  v_cam text := nullif(btrim(p ->> 'caminho'), '');
  v_marc boolean := coalesce((p ->> 'marcador')::boolean, false);
  v_par uuid := nullif(p ->> 'paragem_id', '')::uuid;
  v_face text := nullif(p ->> 'face', '');
  v_esp uuid := nullif(p ->> 'espaco_id', '')::uuid;
  v_corte jsonb;
  v_bytes bigint; v_mime text; v_id uuid; v_antigo text; v_antigo_id uuid;
  v_c text;
BEGIN
  SELECT * INTO e FROM public.bmg_edificios WHERE id = nullif(p ->> 'edificio_id', '')::uuid AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir('bmg.edificios.editar', e.organization_id, 'editar as fotografias do edifício');
  IF v_tipo IS NULL OR v_tipo NOT IN ('360', 'normal', 'fachada') THEN RAISE EXCEPTION 'BMG005: tipo inválido.' USING ERRCODE = '22023'; END IF;
  IF v_marc THEN
    IF NOT e.demo THEN RAISE EXCEPTION 'BMG078: Marcadores sem ficheiro só em edifícios de demonstração.' USING ERRCODE = '23514'; END IF;
    v_cam := NULL;
  ELSE
    IF v_cam IS NULL OR NOT public.bmg_fotos_caminho_ok(v_cam) OR split_part(v_cam, '/', 2)::uuid <> e.id THEN
      RAISE EXCEPTION 'BMG077: Caminho do ficheiro inválido (esperado {empresa}/{edificio}/{uuid}.jpg|png|webp).' USING ERRCODE = '22023';
    END IF;
    SELECT (o.metadata ->> 'size')::bigint, o.metadata ->> 'mimetype' INTO v_bytes, v_mime
      FROM storage.objects o WHERE o.bucket_id = 'bmg-fotos' AND o.name = v_cam;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG077: O ficheiro ainda não está no armazenamento: carregue-o primeiro.' USING ERRCODE = 'P0002'; END IF;
    IF v_mime IS NOT NULL AND v_mime NOT IN ('image/jpeg', 'image/png', 'image/webp') THEN
      RAISE EXCEPTION 'BMG077: Formato não aceite (JPEG, PNG ou WebP).' USING ERRCODE = '22023';
    END IF;
  END IF;
  IF v_esp IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.bmg_espacos s WHERE s.id = v_esp AND s.edificio_id = e.id) THEN
    RAISE EXCEPTION 'BMG004: Espaço não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  IF v_tipo = 'fachada' THEN
    IF v_face IS NULL OR v_face NOT IN ('frente', 'traseira', 'esq', 'dir') THEN RAISE EXCEPTION 'BMG005: face inválida.' USING ERRCODE = '22023'; END IF;
    IF v_marc THEN RAISE EXCEPTION 'BMG078: A fachada precisa do ficheiro.' USING ERRCODE = '23514'; END IF;
    v_corte := jsonb_build_object('t', least(greatest(coalesce((p -> 'corte' ->> 't')::int, 0), 0), 45),
                                  'b', least(greatest(coalesce((p -> 'corte' ->> 'b')::int, 0), 0), 45),
                                  'l', least(greatest(coalesce((p -> 'corte' ->> 'l')::int, 0), 0), 45),
                                  'r', least(greatest(coalesce((p -> 'corte' ->> 'r')::int, 0), 0), 45));
    DELETE FROM public.bmg_fotos WHERE edificio_id = e.id AND tipo = 'fachada' AND face = v_face RETURNING caminho INTO v_antigo;
  ELSIF v_face IS NOT NULL THEN
    RAISE EXCEPTION 'BMG005: face só nas fotografias de fachada.' USING ERRCODE = '22023';
  END IF;
  IF v_par IS NOT NULL THEN
    IF v_tipo <> '360' THEN RAISE EXCEPTION 'BMG078: Uma paragem só leva fotografias 360°.' USING ERRCODE = '23514'; END IF;
    SELECT foto_id INTO v_antigo_id FROM public.bmg_paragens WHERE id = v_par AND edificio_id = e.id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Paragem não encontrada.' USING ERRCODE = 'P0002'; END IF;
  END IF;

  INSERT INTO public.bmg_fotos (organization_id, edificio_id, tipo, caminho, bytes, mime, legenda, tirada_em, espaco_id, face, corte,
                                demo, created_by, created_by_nome)
  VALUES (e.organization_id, e.id, v_tipo, v_cam, v_bytes, v_mime, nullif(btrim(p ->> 'legenda'), ''),
          nullif(p ->> 'tirada_em', '')::date, v_esp, v_face, coalesce(v_corte, '{"t":0,"b":0,"l":0,"r":0}'::jsonb),
          e.demo, auth.uid(), public.bmg_nome_utilizador())
  RETURNING id INTO v_id;

  IF v_par IS NOT NULL THEN
    UPDATE public.bmg_paragens SET foto_id = v_id WHERE id = v_par;
    IF v_antigo_id IS NOT NULL THEN
      DELETE FROM public.bmg_fotos WHERE id = v_antigo_id RETURNING caminho INTO v_antigo;
    END IF;
  END IF;
  IF v_tipo = 'fachada' THEN PERFORM public.bmg_fachada_sync(e.id, v_face); END IF;
  RETURN jsonb_build_object('foto_id', v_id, 'caminho_substituido', v_antigo);
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22007', '22008', '22001', '23503', '23505') THEN
    RAISE;
  END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
  RETURN NULL;
END;
$function$;

-- Legenda, data, espaço e (fachada) o corte em % (0 a 45).
CREATE FUNCTION public.bmg_guardar_foto(p_id uuid, p_dados jsonb)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  f public.bmg_fotos%ROWTYPE;
  v_esp uuid := nullif(p ->> 'espaco_id', '')::uuid;
BEGIN
  SELECT * INTO f FROM public.bmg_fotos WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Fotografia não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir('bmg.edificios.editar', f.organization_id, 'editar as fotografias do edifício');
  IF p ? 'legenda' AND length(coalesce(p ->> 'legenda', '')) > 300 THEN RAISE EXCEPTION 'BMG005: legenda até 300 caracteres.' USING ERRCODE = '22023'; END IF;
  IF p ? 'espaco_id' AND v_esp IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.bmg_espacos s WHERE s.id = v_esp AND s.edificio_id = f.edificio_id) THEN
    RAISE EXCEPTION 'BMG004: Espaço não encontrado.' USING ERRCODE = 'P0002';
  END IF;
  UPDATE public.bmg_fotos SET
    legenda   = CASE WHEN p ? 'legenda' THEN nullif(btrim(p ->> 'legenda'), '') ELSE legenda END,
    tirada_em = CASE WHEN p ? 'tirada_em' THEN nullif(p ->> 'tirada_em', '')::date ELSE tirada_em END,
    espaco_id = CASE WHEN p ? 'espaco_id' THEN v_esp ELSE espaco_id END,
    corte     = CASE WHEN p ? 'corte' AND f.tipo = 'fachada' THEN jsonb_build_object(
                  't', least(greatest(coalesce((p -> 'corte' ->> 't')::int, (corte ->> 't')::int, 0), 0), 45),
                  'b', least(greatest(coalesce((p -> 'corte' ->> 'b')::int, (corte ->> 'b')::int, 0), 0), 45),
                  'l', least(greatest(coalesce((p -> 'corte' ->> 'l')::int, (corte ->> 'l')::int, 0), 0), 45),
                  'r', least(greatest(coalesce((p -> 'corte' ->> 'r')::int, (corte ->> 'r')::int, 0), 0), 45))
                ELSE corte END
   WHERE id = f.id;
  IF f.tipo = 'fachada' THEN PERFORM public.bmg_fachada_sync(f.edificio_id, f.face); END IF;
END;
$function$;

-- Apaga o registo (a paragem fica sem fotografia; a fachada volta à textura gerada). Devolve {caminho} para o ecrã remover o ficheiro.
CREATE FUNCTION public.bmg_apagar_foto(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  f public.bmg_fotos%ROWTYPE;
BEGIN
  SELECT * INTO f FROM public.bmg_fotos WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Fotografia não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir('bmg.edificios.editar', f.organization_id, 'editar as fotografias do edifício');
  DELETE FROM public.bmg_fotos WHERE id = f.id;
  IF f.tipo = 'fachada' THEN PERFORM public.bmg_fachada_sync(f.edificio_id, f.face); END IF;
  RETURN jsonb_build_object('caminho', f.caminho);
END;
$function$;

-- ==============================================================================
-- 5. Privilégios das funções
-- ==============================================================================
DO $priv$
DECLARE f record;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS sig, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname IN ('bmg_fotos_caminho_ok', 'bmg_fotos_pode_escrever', 'bmg_fachada_sync',
              'bmg_ler_fotos', 'bmg_garantir_paragens', 'bmg_guardar_paragem', 'bmg_apagar_paragem', 'bmg_registar_foto',
              'bmg_guardar_foto', 'bmg_apagar_foto') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
    -- as duas auxiliares das políticas do storage têm de ser executáveis por authenticated (a política corre como quem pede)
    IF f.proname <> 'bmg_fachada_sync' THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.sig);
    END IF;
  END LOOP;
END;
$priv$;

-- ==============================================================================
-- 6. Verificação
-- ==============================================================================
DO $verif$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'bmg-fotos' AND NOT public) THEN RAISE EXCEPTION 'V1: bucket bmg-fotos não é privado.'; END IF;
  IF (SELECT count(*) FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' AND policyname LIKE 'bmg\_fotos\_%') <> 4 THEN
    RAISE EXCEPTION 'V2: esperadas 4 políticas bmg_fotos_* em storage.objects.';
  END IF;
  IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relname IN ('bmg_fotos', 'bmg_paragens') AND c.relrowsecurity) <> 2 THEN
    RAISE EXCEPTION 'V3: tabelas sem RLS.';
  END IF;
  IF has_function_privilege('authenticated', 'public.bmg_fachada_sync(uuid, text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_registar_foto(jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V4: privilégios das funções errados.';
  END IF;
END;
$verif$;

COMMIT;
