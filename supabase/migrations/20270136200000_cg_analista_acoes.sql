-- ==============================================================================
-- Controlo de Gestão · Analista: acompanhamento do que o CEO decidiu fazer (bloco 3 «Agir»)
-- Aprovado pelo utilizador em 07/12/2026 (4.ª tabela do Analista).
--
-- O Analista NÃO executa nada (decisão do utilizador, 07/12): diz o que fazer, quem, porquê e onde se faz na app.
-- Quando o CEO carrega em «Vou tratar», fica aqui uma linha para o Analista acompanhar, lendo os dados do painel
-- (só leitura), se aquilo já foi feito. Esta tabela é só do Controlo de Gestão: não escreve em nenhum outro módulo.
--
-- Acesso: RLS ligada SEM políticas; só pelas RPCs cg_an_acao*, SECURITY DEFINER, que passam por cg_contexto(p_org)
-- e filtram por auth.uid(). Cada pessoa só vê as suas.
-- ==============================================================================

CREATE TABLE public.cg_analista_acoes (
  id            uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        uuid        NOT NULL REFERENCES public.anew_organizations(id) ON DELETE CASCADE,
  user_id       uuid        NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  tipo          text        NOT NULL CHECK (tipo ~ '^[a-z_]{1,40}$'),
  etapa         text        CHECK (etapa IS NULL OR etapa ~ '^[a-z0-9_.]{1,60}$'),
  resumo        text        NOT NULL CHECK (char_length(resumo) BETWEEN 1 AND 200),
  quem          text        CHECK (char_length(quem) <= 80),
  porque        text        CHECK (char_length(porque) <= 400),
  negocio       integer,
  obra          text        CHECK (char_length(obra) <= 40),
  base          jsonb       NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(base) = 'object' AND pg_column_size(base) <= 8192),
  estado        text        NOT NULL DEFAULT 'a_tratar' CHECK (estado IN ('a_tratar', 'feito', 'resolvido', 'deixado')),
  nota          text        CHECK (char_length(nota) <= 400),
  criado_em     timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  fechado_em    timestamptz
);
CREATE INDEX cg_analista_acoes_dono_idx ON public.cg_analista_acoes (org_id, user_id, criado_em DESC);

ALTER TABLE public.cg_analista_acoes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cg_analista_acoes FROM PUBLIC, anon, authenticated;

-- As abertas todas e as fechadas dos últimos 90 dias (no máximo 200), mais recentes primeiro.
CREATE FUNCTION public.cg_an_acoes_listar(p_org uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM public.cg_contexto(p_org);
  RETURN coalesce((
    SELECT jsonb_agg(to_jsonb(a) - 'org_id' - 'user_id' ORDER BY a.criado_em DESC)
      FROM (SELECT * FROM public.cg_analista_acoes x
             WHERE x.org_id = p_org AND x.user_id = auth.uid()
               AND (x.estado = 'a_tratar' OR x.fechado_em > now() - interval '90 days')
             ORDER BY x.criado_em DESC LIMIT 200) a), '[]'::jsonb);
END;
$$;

-- p_id null = nova (devolve o id). Numa existente só mudam estado e nota (o resto fica como foi decidido).
CREATE FUNCTION public.cg_an_acao_gravar(p_org uuid, p_id uuid, p_dados jsonb)
RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_id  uuid;
  v_est text := coalesce(p_dados ->> 'estado', 'a_tratar');
BEGIN
  PERFORM public.cg_contexto(p_org);
  IF p_dados IS NULL OR jsonb_typeof(p_dados) <> 'object' THEN
    RAISE EXCEPTION 'Os dados têm de ser um objeto.' USING ERRCODE = '22023';
  END IF;
  IF p_id IS NULL THEN
    IF (SELECT count(*) FROM public.cg_analista_acoes x WHERE x.org_id = p_org AND x.user_id = v_uid AND x.estado = 'a_tratar') >= 100 THEN
      RAISE EXCEPTION 'Já há 100 coisas a acompanhar: fecha algumas antes de juntar mais.' USING ERRCODE = '54000';
    END IF;
    INSERT INTO public.cg_analista_acoes (org_id, user_id, tipo, etapa, resumo, quem, porque, negocio, obra, base, estado, nota, fechado_em)
    VALUES (p_org, v_uid, p_dados ->> 'tipo', nullif(p_dados ->> 'etapa', ''), left(p_dados ->> 'resumo', 200),
            left(nullif(p_dados ->> 'quem', ''), 80), left(nullif(p_dados ->> 'porque', ''), 400),
            CASE WHEN (p_dados ->> 'negocio') ~ '^[0-9]{1,9}$' THEN (p_dados ->> 'negocio')::integer END,
            left(nullif(p_dados ->> 'obra', ''), 40), coalesce(p_dados -> 'base', '{}'::jsonb), v_est,
            left(nullif(p_dados ->> 'nota', ''), 400), CASE WHEN v_est <> 'a_tratar' THEN now() END)
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.cg_analista_acoes x
       SET estado = v_est, nota = left(nullif(p_dados ->> 'nota', ''), 400), atualizado_em = now(),
           fechado_em = CASE WHEN v_est = 'a_tratar' THEN NULL ELSE coalesce(x.fechado_em, now()) END
     WHERE x.id = p_id AND x.org_id = p_org AND x.user_id = v_uid
    RETURNING x.id INTO v_id;
    IF v_id IS NULL THEN
      RAISE EXCEPTION 'Não encontrei essa ação.' USING ERRCODE = 'P0002';
    END IF;
  END IF;
  RETURN v_id;
END;
$$;

CREATE FUNCTION public.cg_an_acao_apagar(p_org uuid, p_id uuid)
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM public.cg_contexto(p_org);
  DELETE FROM public.cg_analista_acoes x WHERE x.id = p_id AND x.org_id = p_org AND x.user_id = auth.uid();
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.cg_an_acoes_listar(uuid), public.cg_an_acao_gravar(uuid, uuid, jsonb), public.cg_an_acao_apagar(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cg_an_acoes_listar(uuid), public.cg_an_acao_gravar(uuid, uuid, jsonb), public.cg_an_acao_apagar(uuid, uuid) TO authenticated;

NOTIFY pgrst, 'reload schema';
