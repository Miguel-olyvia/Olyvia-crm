-- ==============================================================================
-- Controlo de Gestão · Analista: memória e conversas guardadas (bloco 2)
-- Aprovado pelo utilizador em 07/12/2026 (4 tabelas do Analista; este é o bloco 2).
--
-- Duas tabelas novas, privadas por pessoa e por organização:
--   cg_analista_memoria   — o registo de onde o Analista aprende (ações decididas, esboços
--                           aprovados) e as notas «lembra-te». Uma linha por (org, pessoa, chave).
--   cg_analista_conversas — conversas guardadas para reabrir depois.
--
-- Acesso: RLS ligada SEM políticas (ninguém lê nem escreve direto). Só pelas RPCs abaixo,
-- SECURITY DEFINER, que passam sempre por cg_contexto(p_org) (a mesma porta do painel) e
-- filtram por auth.uid(): cada pessoa só vê o que é seu.
-- Não mexe em nenhuma tabela nem função existente.
-- ==============================================================================

CREATE TABLE public.cg_analista_memoria (
  org_id        uuid        NOT NULL REFERENCES public.anew_organizations(id) ON DELETE CASCADE,
  user_id       uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  chave         text        NOT NULL CHECK (chave ~ '^[a-z0-9_.-]{1,64}$'),
  dados         jsonb       NOT NULL DEFAULT '{}'::jsonb,
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, user_id, chave)
);

CREATE TABLE public.cg_analista_conversas (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid        NOT NULL REFERENCES public.anew_organizations(id) ON DELETE CASCADE,
  user_id       uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  titulo        text        NOT NULL DEFAULT 'Conversa' CHECK (char_length(titulo) <= 120),
  mensagens     jsonb       NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(mensagens) = 'array'),
  n_mensagens   integer     NOT NULL DEFAULT 0,
  criado_em     timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX cg_analista_conversas_dono_idx
  ON public.cg_analista_conversas (org_id, user_id, atualizado_em DESC);

ALTER TABLE public.cg_analista_memoria   ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cg_analista_conversas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cg_analista_memoria, public.cg_analista_conversas FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------------------------
-- Memória
-- ------------------------------------------------------------------------------
CREATE FUNCTION public.cg_an_memoria_ler(p_org uuid, p_chave text)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE v jsonb;
BEGIN
  PERFORM public.cg_contexto(p_org);
  SELECT m.dados INTO v FROM public.cg_analista_memoria m
   WHERE m.org_id = p_org AND m.user_id = auth.uid() AND m.chave = p_chave;
  RETURN v;  -- null = ainda não há
END;
$$;

CREATE FUNCTION public.cg_an_memoria_gravar(p_org uuid, p_chave text, p_dados jsonb)
RETURNS timestamptz
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE v_t timestamptz := now();
BEGIN
  PERFORM public.cg_contexto(p_org);
  IF p_dados IS NULL OR jsonb_typeof(p_dados) <> 'object' THEN
    RAISE EXCEPTION 'A memória tem de ser um objeto.' USING ERRCODE = '22023';
  END IF;
  IF pg_column_size(p_dados) > 262144 THEN
    RAISE EXCEPTION 'A memória do Analista passa de 256 KB.' USING ERRCODE = '54000';
  END IF;
  INSERT INTO public.cg_analista_memoria (org_id, user_id, chave, dados, atualizado_em)
  VALUES (p_org, auth.uid(), p_chave, p_dados, v_t)
  ON CONFLICT (org_id, user_id, chave) DO UPDATE SET dados = excluded.dados, atualizado_em = excluded.atualizado_em;
  RETURN v_t;
END;
$$;

-- ------------------------------------------------------------------------------
-- Conversas (máximo 50 por pessoa e organização: ao gravar, as mais antigas saem)
-- ------------------------------------------------------------------------------
CREATE FUNCTION public.cg_an_conversas_listar(p_org uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM public.cg_contexto(p_org);
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('id', c.id, 'titulo', c.titulo, 'n', c.n_mensagens,
                                        'criado_em', c.criado_em, 'atualizado_em', c.atualizado_em)
                     ORDER BY c.atualizado_em DESC)
      FROM public.cg_analista_conversas c
     WHERE c.org_id = p_org AND c.user_id = auth.uid()), '[]'::jsonb);
END;
$$;

CREATE FUNCTION public.cg_an_conversa_ler(p_org uuid, p_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE v jsonb;
BEGIN
  PERFORM public.cg_contexto(p_org);
  SELECT jsonb_build_object('id', c.id, 'titulo', c.titulo, 'mensagens', c.mensagens,
                            'criado_em', c.criado_em, 'atualizado_em', c.atualizado_em)
    INTO v FROM public.cg_analista_conversas c
   WHERE c.id = p_id AND c.org_id = p_org AND c.user_id = auth.uid();
  RETURN v;  -- null = não existe ou não é sua
END;
$$;

-- p_id null = conversa nova. Devolve o id.
CREATE FUNCTION public.cg_an_conversa_gravar(p_org uuid, p_id uuid, p_titulo text, p_mensagens jsonb)
RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_id  uuid;
  v_tit text := left(coalesce(nullif(btrim(p_titulo), ''), 'Conversa'), 120);
BEGIN
  PERFORM public.cg_contexto(p_org);
  IF p_mensagens IS NULL OR jsonb_typeof(p_mensagens) <> 'array' THEN
    RAISE EXCEPTION 'As mensagens têm de ser uma lista.' USING ERRCODE = '22023';
  END IF;
  IF pg_column_size(p_mensagens) > 524288 THEN
    RAISE EXCEPTION 'A conversa passa de 512 KB.' USING ERRCODE = '54000';
  END IF;
  IF p_id IS NOT NULL THEN
    UPDATE public.cg_analista_conversas c
       SET titulo = v_tit, mensagens = p_mensagens, n_mensagens = jsonb_array_length(p_mensagens), atualizado_em = now()
     WHERE c.id = p_id AND c.org_id = p_org AND c.user_id = v_uid
    RETURNING c.id INTO v_id;
  END IF;
  IF v_id IS NULL THEN
    INSERT INTO public.cg_analista_conversas (org_id, user_id, titulo, mensagens, n_mensagens)
    VALUES (p_org, v_uid, v_tit, p_mensagens, jsonb_array_length(p_mensagens))
    RETURNING id INTO v_id;
  END IF;
  DELETE FROM public.cg_analista_conversas c
   WHERE c.org_id = p_org AND c.user_id = v_uid
     AND c.id IN (SELECT x.id FROM public.cg_analista_conversas x
                   WHERE x.org_id = p_org AND x.user_id = v_uid
                   ORDER BY x.atualizado_em DESC OFFSET 50);
  RETURN v_id;
END;
$$;

CREATE FUNCTION public.cg_an_conversa_apagar(p_org uuid, p_id uuid)
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM public.cg_contexto(p_org);
  DELETE FROM public.cg_analista_conversas c
   WHERE c.id = p_id AND c.org_id = p_org AND c.user_id = auth.uid();
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION
  public.cg_an_memoria_ler(uuid, text), public.cg_an_memoria_gravar(uuid, text, jsonb),
  public.cg_an_conversas_listar(uuid), public.cg_an_conversa_ler(uuid, uuid),
  public.cg_an_conversa_gravar(uuid, uuid, text, jsonb), public.cg_an_conversa_apagar(uuid, uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  public.cg_an_memoria_ler(uuid, text), public.cg_an_memoria_gravar(uuid, text, jsonb),
  public.cg_an_conversas_listar(uuid), public.cg_an_conversa_ler(uuid, uuid),
  public.cg_an_conversa_gravar(uuid, uuid, text, jsonb), public.cg_an_conversa_apagar(uuid, uuid)
  TO authenticated;

NOTIFY pgrst, 'reload schema';
