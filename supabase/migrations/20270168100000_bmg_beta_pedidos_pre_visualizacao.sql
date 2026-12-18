-- ==============================================================================
-- BMLar Beta: os pedidos feitos e as propostas respondidas na PRÉ-VISUALIZAÇÃO do portal ficam marcados (18/12/2026)
-- ==============================================================================
-- O portal do cliente ainda não tem contas de cliente: quem o abre é a equipa da BMG Services («Ver como o cliente»). O que a
-- equipa lá faz gravava como se fosse o cliente (origem «portal», proposta «aceite»), sem se distinguir de uma ação real.
--
--  1. bmg_beta_pedidos ganha 4 colunas:
--       pre_visualizacao           o pedido foi criado pela equipa na pré-visualização do portal (só com origem «portal»)
--       resposta_pre_visualizacao  a proposta foi aceite ou recusada na pré-visualização do portal
--       respondido_por             quem respondeu à proposta (auth.uid(), posto pelo gatilho, não pelo ecrã)
--       respondido_em              quando respondeu (posto pelo gatilho)
--  2. Gatilho bmg_beta_pedidos_resposta: pelo ecrã (PostgREST), a marca de criação não muda depois de criado; quem e quando
--     respondeu só se escreve na passagem «Proposta enviada» → «Aceite» ou «Recusado», e fora dela não se mexe.
--  3. Os pedidos com origem «portal» criados por um utilizador com sessão (hoje só a equipa o consegue) ficam marcados.
--
-- Não muda políticas, RPC, módulos nem permissões.
-- SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_beta_pedidos') IS NULL THEN
    RAISE EXCEPTION 'G1: falta a tabela bmg_beta_pedidos (20270168000000).';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'bmg_beta_pedidos' AND column_name = 'pre_visualizacao') THEN
    RAISE EXCEPTION 'G2: a coluna pre_visualizacao já existe (esta migração já correu).';
  END IF;
END;
$guardas$;

-- ---------- 1. Colunas ----------
ALTER TABLE public.bmg_beta_pedidos
  ADD COLUMN pre_visualizacao          boolean     NOT NULL DEFAULT false,
  ADD COLUMN resposta_pre_visualizacao boolean     NOT NULL DEFAULT false,
  ADD COLUMN respondido_por            uuid        NULL,
  ADD COLUMN respondido_em             timestamptz NULL,
  ADD CONSTRAINT bmg_beta_pedidos_previa CHECK (NOT pre_visualizacao OR origem = 'portal'),
  ADD CONSTRAINT bmg_beta_pedidos_resposta_previa CHECK (NOT resposta_pre_visualizacao OR respondido_em IS NOT NULL);

COMMENT ON COLUMN public.bmg_beta_pedidos.pre_visualizacao IS
  'O pedido foi criado pela equipa na pré-visualização do portal do cliente, não pelo cliente.';
COMMENT ON COLUMN public.bmg_beta_pedidos.resposta_pre_visualizacao IS
  'A proposta foi aceite ou recusada pela equipa na pré-visualização do portal do cliente, não pelo cliente.';
COMMENT ON COLUMN public.bmg_beta_pedidos.respondido_por IS 'Quem respondeu à proposta (posto pelo gatilho).';
COMMENT ON COLUMN public.bmg_beta_pedidos.respondido_em IS 'Quando se respondeu à proposta (posto pelo gatilho).';

-- ---------- 2. Gatilho ----------
-- SECURITY INVOKER de propósito, como bmg_beta_trg_pedidos_estado: pelo ecrã o current_user é «authenticated»; a RPC
-- bmg_beta_pedido_criar_tarefa (SECURITY DEFINER) e o editor SQL passam sem estas regras e não tocam nestas colunas.
CREATE FUNCTION public.bmg_beta_trg_pedidos_resposta()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon') THEN
    RETURN NEW;
  END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.pre_visualizacao := coalesce(NEW.pre_visualizacao, false) AND NEW.origem = 'portal';
    NEW.resposta_pre_visualizacao := false;
    NEW.respondido_por := NULL;
    NEW.respondido_em := NULL;
    RETURN NEW;
  END IF;

  NEW.pre_visualizacao := OLD.pre_visualizacao;
  IF OLD.estado = 'proposta_enviada' AND NEW.estado IN ('aceite', 'recusado') THEN
    NEW.resposta_pre_visualizacao := coalesce(NEW.resposta_pre_visualizacao, false);
    NEW.respondido_por := auth.uid();
    NEW.respondido_em := now();
  ELSE
    NEW.resposta_pre_visualizacao := OLD.resposta_pre_visualizacao;
    NEW.respondido_por := OLD.respondido_por;
    NEW.respondido_em := OLD.respondido_em;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE TRIGGER bmg_beta_pedidos_resposta BEFORE INSERT OR UPDATE ON public.bmg_beta_pedidos
  FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_pedidos_resposta();

REVOKE ALL ON FUNCTION public.bmg_beta_trg_pedidos_resposta() FROM PUBLIC, anon, authenticated;

-- ---------- 3. Os que já existem ----------
-- Origem «portal» com created_by preenchido = criado pelo ecrã por alguém com sessão. Sem contas de cliente, foi a equipa.
-- (Os dados de exemplo entraram pelo editor SQL, sem sessão: ficam como estão.)
UPDATE public.bmg_beta_pedidos SET pre_visualizacao = true
 WHERE origem = 'portal' AND created_by IS NOT NULL AND NOT pre_visualizacao;

-- ---------- 4. Verificação ----------
DO $verificar$
DECLARE
  v_col integer;
BEGIN
  SELECT count(*) INTO v_col FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'bmg_beta_pedidos'
     AND column_name IN ('pre_visualizacao', 'resposta_pre_visualizacao', 'respondido_por', 'respondido_em');
  IF v_col <> 4 THEN
    RAISE EXCEPTION 'V1: esperava 4 colunas novas em bmg_beta_pedidos, há %.', v_col;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'bmg_beta_pedidos_resposta' AND NOT tgisinternal) THEN
    RAISE EXCEPTION 'V2: falta o gatilho bmg_beta_pedidos_resposta.';
  END IF;
  IF has_function_privilege('authenticated', 'public.bmg_beta_trg_pedidos_resposta()', 'EXECUTE') THEN
    RAISE EXCEPTION 'V3: a função do gatilho não pode estar aberta a authenticated.';
  END IF;
  RAISE NOTICE 'V ok: 4 colunas, gatilho bmg_beta_pedidos_resposta.';
END;
$verificar$;

COMMIT;
