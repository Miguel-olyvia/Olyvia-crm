-- ==============================================================================
-- BMLar Beta: o jogo do edifício, as estrelas do serviço e os pedidos de juntar ou apagar equipamentos (18/12/2026)
-- ==============================================================================
-- O 3D do edifício passa a ser um jogo de gestão. Duas coisas novas ficam na base:
--
--  1. Tabela bmg_beta_avaliacoes: o cliente dá 1 a 5 estrelas a uma tarefa concluída, se quiser (nunca com popups).
--     Uma por tarefa (tarefa_id é a chave). A empresa e o edifício vêm da tarefa (o gatilho põe-nos, não confia no ecrã).
--     Não há pontuação por técnico: a avaliação é da tarefa, não guarda técnico nenhum.
--  2. Tabela bmg_beta_alteracoes_ativos: o cliente pede para JUNTAR um equipamento novo ou APAGAR um que existe. Só acontece
--     depois de a BMG validar (pode haver serviços a pagar). Estado: pendente → aceite ou recusada (nunca volta atrás).
--     Quem decide e quando são postos pelo gatilho. Recusar pede motivo. Um só pedido pendente de «apagar» por equipamento.
--     Decide-se pela função bmg_beta_alteracao_ativo_decidir: ao aceitar, o equipamento entra ou sai na MESMA transação
--     (ou fica tudo feito, ou não acontece nada). O que o cliente pediu (dados e nota) não muda ao decidir.
--  3. Gatilhos: updated_at e a guarda de cada tabela (SECURITY INVOKER, como bmg_beta_trg_pedidos_resposta: pelo ecrã o
--     current_user é «authenticated»; o editor SQL passa sem as marcas de pré-visualização, mas não sem as regras de dados).
--  4. RLS: só a mãe (com o módulo bmg_crm) lê; escreve quem pode editar na mãe (INSERT e UPDATE). Sem DELETE.
--     Nenhuma subempresa lê nenhuma das duas tabelas (para nunca se chegar às estrelas por técnico, e porque a nota e o
--     motivo de um pedido podem falar de serviços a pagar).
--
-- pre_visualizacao: o portal do cliente ainda não tem contas de cliente; tudo o que se grava pelo ecrã é a equipa «como o
-- cliente» e fica SEMPRE marcado (o gatilho põe true, diga o ecrã o que disser). Quando houver contas de cliente, a migração
-- que as criar alivia esta regra. A marca não muda depois.
--
-- Códigos de erro (a mensagem começa por «BMSnnn: »; o ecrã tira o prefixo):
--   BMS040 só se avalia uma tarefa concluída · BMS041 a avaliação não muda de tarefa
--   BMS050 um pedido novo começa pendente · BMS051 passagem de estado inválida · BMS052 recusar pede motivo
--   BMS053 o edifício, a empresa, a ação, o equipamento e quem pediu não mudam · BMS054 pedido decidido ou retirado não muda
--   BMS055 o equipamento não existe ou já foi apagado · BMS004 o equipamento é de outro edifício (como na 20270168000000)
--   BMS056 o pedido não existe ou não o pode decidir · BMS057 os dados do pedido não se conseguem ler
--
-- Pode correr mais de uma vez (IF NOT EXISTS, CREATE OR REPLACE, DROP ... IF EXISTS). Não muda tabelas, políticas nem RPC
-- que já existam, módulos nem permissões. Cria uma RPC nova (bmg_beta_alteracao_ativo_decidir).
-- SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_beta_edificios') IS NULL OR to_regclass('public.bmg_beta_ativos') IS NULL
     OR to_regclass('public.bmg_beta_tarefas') IS NULL OR to_regclass('public.anew_organizations') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam as tabelas bmg_beta_edificios, bmg_beta_ativos ou bmg_beta_tarefas (20270166100000 e 20270168000000).';
  END IF;
  IF to_regprocedure('public.bmg_beta_membro(uuid)') IS NULL OR to_regprocedure('public.bmg_beta_pode_editar(uuid)') IS NULL
     OR to_regprocedure('public.bmg_beta_edificios_visiveis()') IS NULL
     OR to_regprocedure('public.org_modulo_ativo(uuid,text)') IS NULL
     OR to_regprocedure('public.update_updated_at_column()') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam funções de que esta migração depende (bmg_beta_membro, bmg_beta_pode_editar, bmg_beta_edificios_visiveis, org_modulo_ativo, update_updated_at_column).';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conrelid = 'public.bmg_beta_tarefas'::regclass AND conname = 'bmg_beta_tarefas_id_org_key') THEN
    RAISE EXCEPTION 'G1: falta a chave única (id, organization_id) de bmg_beta_tarefas (20270168000000).';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint
                  WHERE conrelid = 'public.bmg_beta_edificios'::regclass AND contype = 'u'
                    AND conname IN ('bmg_beta_edificios_id_org_key', 'bms_edificios_id_org_key')) THEN
    RAISE EXCEPTION 'G1: falta a chave única (id, organization_id) de bmg_beta_edificios (20270166100000).';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. Tabelas
-- ==============================================================================

-- 1.1 A avaliação de uma tarefa concluída. A chave composta (tarefa_id, organization_id) garante que a empresa é a da tarefa.
CREATE TABLE IF NOT EXISTS public.bmg_beta_avaliacoes (
  tarefa_id         uuid PRIMARY KEY,
  organization_id   uuid NOT NULL REFERENCES public.anew_organizations (id) ON DELETE RESTRICT,
  -- Na tarefa o edifício é obrigatório: aqui também (o gatilho copia-o da tarefa).
  edificio_id       uuid NOT NULL,
  estrelas          smallint NOT NULL CHECK (estrelas BETWEEN 1 AND 5),
  comentario        text NULL CHECK (comentario IS NULL OR length(comentario) <= 500),
  pre_visualizacao  boolean NOT NULL DEFAULT false,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  created_by        uuid NULL DEFAULT auth.uid(),
  CONSTRAINT bmg_beta_avaliacoes_tarefa_fkey FOREIGN KEY (tarefa_id, organization_id)
    REFERENCES public.bmg_beta_tarefas (id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT bmg_beta_avaliacoes_edificio_fkey FOREIGN KEY (edificio_id, organization_id)
    REFERENCES public.bmg_beta_edificios (id, organization_id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS bmg_beta_avaliacoes_org_idx ON public.bmg_beta_avaliacoes (organization_id, created_at);
CREATE INDEX IF NOT EXISTS bmg_beta_avaliacoes_edificio_idx ON public.bmg_beta_avaliacoes (edificio_id, created_at);

COMMENT ON TABLE public.bmg_beta_avaliacoes IS
  'BMLar Beta: as estrelas (1 a 5) que o cliente dá a uma tarefa concluída, se quiser. Uma por tarefa. Sem técnico.';
COMMENT ON COLUMN public.bmg_beta_avaliacoes.pre_visualizacao IS
  'Dada pela equipa na pré-visualização do portal do cliente, não pelo cliente. Põe-se ao criar e não muda pelo ecrã.';

-- 1.2 O pedido do cliente para juntar ou apagar um equipamento. Só acontece depois de a BMG validar.
-- O equipamento não tem chave única (id, organization_id): a mesma empresa e o mesmo edifício garantem-se no gatilho (BMS004).
CREATE TABLE IF NOT EXISTS public.bmg_beta_alteracoes_ativos (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id   uuid NOT NULL REFERENCES public.anew_organizations (id) ON DELETE RESTRICT,
  edificio_id       uuid NOT NULL,
  ativo_id          uuid NULL REFERENCES public.bmg_beta_ativos (id) ON DELETE RESTRICT,
  acao              text NOT NULL CHECK (acao IN ('juntar', 'apagar')),
  -- Para «juntar»: { "nome", "forma" ou "modelo", "nivel", "x", "z", "rot", "nota" }. O ecrã valida o conteúdo ao ler.
  dados             jsonb NOT NULL DEFAULT '{}'::jsonb,
  nota              text NULL CHECK (nota IS NULL OR length(nota) <= 500),
  estado            text NOT NULL DEFAULT 'pendente' CHECK (estado IN ('pendente', 'aceite', 'recusada')),
  motivo_recusa     text NULL CHECK (motivo_recusa IS NULL OR length(motivo_recusa) <= 500),
  pre_visualizacao  boolean NOT NULL DEFAULT false,
  pedido_por        uuid NULL DEFAULT auth.uid(),
  decidido_por      uuid NULL,
  decidido_em       timestamptz NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  deleted_at        timestamptz NULL,
  CONSTRAINT bmg_beta_alteracoes_ativos_dados CHECK (jsonb_typeof(dados) = 'object' AND octet_length(dados::text) <= 4000),
  CONSTRAINT bmg_beta_alteracoes_ativos_acao_ativo CHECK (CASE acao WHEN 'apagar' THEN ativo_id IS NOT NULL ELSE ativo_id IS NULL END),
  CONSTRAINT bmg_beta_alteracoes_ativos_recusa CHECK (estado <> 'recusada' OR length(btrim(coalesce(motivo_recusa, ''))) > 0),
  CONSTRAINT bmg_beta_alteracoes_ativos_decisao CHECK (estado = 'pendente' OR decidido_em IS NOT NULL),
  CONSTRAINT bmg_beta_alteracoes_ativos_pendente CHECK (estado <> 'pendente' OR (decidido_em IS NULL AND decidido_por IS NULL AND motivo_recusa IS NULL)),
  CONSTRAINT bmg_beta_alteracoes_ativos_retirado CHECK (deleted_at IS NULL OR estado = 'pendente'),
  CONSTRAINT bmg_beta_alteracoes_ativos_juntar CHECK (acao <> 'juntar' OR dados <> '{}'::jsonb),
  CONSTRAINT bmg_beta_alteracoes_ativos_edificio_fkey FOREIGN KEY (edificio_id, organization_id)
    REFERENCES public.bmg_beta_edificios (id, organization_id) ON DELETE RESTRICT
);
-- Um só pedido pendente de «apagar» por equipamento (os retirados não contam).
CREATE UNIQUE INDEX IF NOT EXISTS bmg_beta_alteracoes_ativos_apagar_pendente_key ON public.bmg_beta_alteracoes_ativos (ativo_id)
  WHERE acao = 'apagar' AND estado = 'pendente' AND deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS bmg_beta_alteracoes_ativos_org_estado_idx ON public.bmg_beta_alteracoes_ativos (organization_id, estado)
  WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS bmg_beta_alteracoes_ativos_edificio_idx ON public.bmg_beta_alteracoes_ativos (edificio_id, created_at)
  WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS bmg_beta_alteracoes_ativos_ativo_idx ON public.bmg_beta_alteracoes_ativos (ativo_id)
  WHERE ativo_id IS NOT NULL;

COMMENT ON TABLE public.bmg_beta_alteracoes_ativos IS
  'BMLar Beta: o pedido do cliente para juntar ou apagar um equipamento. A BMG aceita ou recusa com bmg_beta_alteracao_ativo_decidir.';
COMMENT ON COLUMN public.bmg_beta_alteracoes_ativos.pre_visualizacao IS
  'Pedido feito pela equipa na pré-visualização do portal do cliente, não pelo cliente. Põe-se ao criar e não muda pelo ecrã.';
COMMENT ON COLUMN public.bmg_beta_alteracoes_ativos.decidido_por IS 'Quem aceitou ou recusou (posto pelo gatilho).';
COMMENT ON COLUMN public.bmg_beta_alteracoes_ativos.decidido_em IS 'Quando se aceitou ou recusou (posto pelo gatilho).';

-- ==============================================================================
-- 2. Gatilhos
-- ==============================================================================
-- SECURITY INVOKER de propósito (como bmg_beta_trg_pedidos_resposta): o current_user diz se a escrita vem do ecrã
-- («authenticated»). A tarefa e o equipamento leem-se com a RLS de quem escreve: quem pode editar na mãe vê-os todos.
-- Os gatilhos «guarda» correm antes de «updated_at» (os gatilhos BEFORE correm por ordem alfabética do nome).

-- 2.1 Avaliações
CREATE OR REPLACE FUNCTION public.bmg_beta_trg_avaliacoes_guarda()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
DECLARE
  v_ecra    boolean := current_user IN ('authenticated', 'anon');
  v_org     uuid;
  v_ed      uuid;
  v_estado  text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.tarefa_id IS DISTINCT FROM OLD.tarefa_id THEN
      RAISE EXCEPTION 'BMS041: a avaliação não muda de tarefa.' USING ERRCODE = '23514';
    END IF;
    NEW.organization_id := OLD.organization_id;
    NEW.edificio_id := OLD.edificio_id;
    NEW.created_at := OLD.created_at;
    NEW.created_by := OLD.created_by;
    IF v_ecra THEN
      NEW.pre_visualizacao := OLD.pre_visualizacao;
    END IF;
    RETURN NEW;
  END IF;

  SELECT t.organization_id, t.edificio_id, t.estado INTO v_org, v_ed, v_estado
    FROM public.bmg_beta_tarefas t
   WHERE t.id = NEW.tarefa_id AND t.deleted_at IS NULL;
  IF v_estado IS DISTINCT FROM 'concluida' THEN
    RAISE EXCEPTION 'BMS040: só se avalia uma tarefa concluída.' USING ERRCODE = '23514';
  END IF;
  NEW.organization_id := v_org;
  NEW.edificio_id := v_ed;
  IF v_ecra THEN
    NEW.created_at := now();
    NEW.created_by := auth.uid();
    NEW.pre_visualizacao := true;  -- sem contas de cliente, quem escreve pelo ecrã é sempre a equipa
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.bmg_beta_trg_avaliacoes_guarda() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS bmg_beta_avaliacoes_guarda ON public.bmg_beta_avaliacoes;
CREATE TRIGGER bmg_beta_avaliacoes_guarda BEFORE INSERT OR UPDATE ON public.bmg_beta_avaliacoes
  FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_avaliacoes_guarda();
DROP TRIGGER IF EXISTS bmg_beta_avaliacoes_updated_at ON public.bmg_beta_avaliacoes;
CREATE TRIGGER bmg_beta_avaliacoes_updated_at BEFORE UPDATE ON public.bmg_beta_avaliacoes
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 2.2 Pedidos de juntar ou apagar equipamentos
CREATE OR REPLACE FUNCTION public.bmg_beta_trg_alteracoes_ativos_guarda()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
DECLARE
  v_ecra      boolean := current_user IN ('authenticated', 'anon');
  v_at_org    uuid;
  v_at_ed     uuid;
  v_at_fora   timestamptz;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF v_ecra THEN
      IF NEW.estado IS DISTINCT FROM 'pendente' THEN
        RAISE EXCEPTION 'BMS050: um pedido novo começa pendente.' USING ERRCODE = '23514';
      END IF;
      NEW.pedido_por := auth.uid();
      NEW.decidido_por := NULL;
      NEW.decidido_em := NULL;
      NEW.motivo_recusa := NULL;
      NEW.deleted_at := NULL;
      NEW.created_at := now();
      NEW.pre_visualizacao := true;  -- sem contas de cliente, quem escreve pelo ecrã é sempre a equipa
    END IF;
    -- um pedido de «juntar» que não se consegue ler é recusado logo ao criar, e não só quando a BMG o for aceitar
    IF NEW.acao = 'juntar' THEN
      IF length(btrim(coalesce(NEW.dados ->> 'nome', ''))) NOT BETWEEN 1 AND 120
         OR jsonb_typeof(NEW.dados -> 'x') IS DISTINCT FROM 'number' OR jsonb_typeof(NEW.dados -> 'z') IS DISTINCT FROM 'number'
         OR jsonb_typeof(NEW.dados -> 'nivel') IS DISTINCT FROM 'number'
         OR coalesce(NEW.dados ->> 'nivel', '') !~ '^-?[0-9]{1,2}$'
         OR coalesce(NEW.dados ->> 'forma', '') NOT IN ('avac', 'elevador', 'quadro', 'extintor', 'ups', 'caixa') THEN
        RAISE EXCEPTION 'BMS057: os dados deste pedido não se conseguem ler.' USING ERRCODE = '23514';
      END IF;
      IF abs((NEW.dados ->> 'x')::numeric) > 300 OR abs((NEW.dados ->> 'z')::numeric) > 300
         OR (NEW.dados ->> 'nivel')::integer NOT BETWEEN -5 AND 60 THEN
        RAISE EXCEPTION 'BMS057: os dados deste pedido não se conseguem ler.' USING ERRCODE = '23514';
      END IF;
    END IF;
    IF NEW.ativo_id IS NOT NULL THEN
      SELECT a.organization_id, a.edificio_id, a.deleted_at INTO v_at_org, v_at_ed, v_at_fora
        FROM public.bmg_beta_ativos a WHERE a.id = NEW.ativo_id;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'BMS055: o equipamento não existe.' USING ERRCODE = '23514';
      END IF;
      IF v_at_org IS DISTINCT FROM NEW.organization_id OR v_at_ed IS DISTINCT FROM NEW.edificio_id THEN
        RAISE EXCEPTION 'BMS004: o ativo tem de ser do mesmo edifício.' USING ERRCODE = '23514';
      END IF;
      IF v_at_fora IS NOT NULL AND NEW.estado = 'pendente' THEN
        RAISE EXCEPTION 'BMS055: o equipamento já foi apagado.' USING ERRCODE = '23514';
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE: o que identifica o pedido não muda, venha de onde vier.
  IF ROW(NEW.id, NEW.organization_id, NEW.edificio_id, NEW.acao, NEW.ativo_id, NEW.pedido_por)
     IS DISTINCT FROM ROW(OLD.id, OLD.organization_id, OLD.edificio_id, OLD.acao, OLD.ativo_id, OLD.pedido_por) THEN
    RAISE EXCEPTION 'BMS053: o edifício, a ação, o equipamento e quem pediu não mudam.' USING ERRCODE = '23514';
  END IF;
  NEW.created_at := OLD.created_at;
  IF v_ecra THEN
    NEW.pre_visualizacao := OLD.pre_visualizacao;
  END IF;

  -- A decisão: só de «pendente» para «aceite» ou «recusada», num pedido não retirado. Quem e quando põe-nos o gatilho.
  IF NEW.estado IS DISTINCT FROM OLD.estado THEN
    IF OLD.estado <> 'pendente' OR NEW.estado NOT IN ('aceite', 'recusada') OR OLD.deleted_at IS NOT NULL
       OR NEW.deleted_at IS NOT NULL THEN
      RAISE EXCEPTION 'BMS051: um pedido «%» não pode passar a «%».', OLD.estado, NEW.estado USING ERRCODE = '23514';
    END IF;
    IF NEW.estado = 'recusada' AND length(btrim(coalesce(NEW.motivo_recusa, ''))) = 0 THEN
      RAISE EXCEPTION 'BMS052: para recusar, escreva o motivo.' USING ERRCODE = '23514';
    END IF;
    IF NEW.estado = 'aceite' THEN
      NEW.motivo_recusa := NULL;
    END IF;
    -- decidir não reescreve o que o cliente pediu
    NEW.dados := OLD.dados;
    NEW.nota := OLD.nota;
    NEW.decidido_por := auth.uid();
    NEW.decidido_em := now();
    RETURN NEW;
  END IF;

  NEW.decidido_por := OLD.decidido_por;
  NEW.decidido_em := OLD.decidido_em;

  -- Um pedido decidido ou retirado fica como está (só um pendente se edita ou se retira).
  IF (OLD.estado <> 'pendente' OR OLD.deleted_at IS NOT NULL)
     AND ROW(NEW.dados, NEW.nota, NEW.motivo_recusa, NEW.deleted_at)
         IS DISTINCT FROM ROW(OLD.dados, OLD.nota, OLD.motivo_recusa, OLD.deleted_at) THEN
    RAISE EXCEPTION 'BMS054: um pedido já decidido ou retirado não muda.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.bmg_beta_trg_alteracoes_ativos_guarda() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS bmg_beta_alteracoes_ativos_guarda ON public.bmg_beta_alteracoes_ativos;
CREATE TRIGGER bmg_beta_alteracoes_ativos_guarda BEFORE INSERT OR UPDATE ON public.bmg_beta_alteracoes_ativos
  FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_alteracoes_ativos_guarda();
DROP TRIGGER IF EXISTS bmg_beta_alteracoes_ativos_updated_at ON public.bmg_beta_alteracoes_ativos;
CREATE TRIGGER bmg_beta_alteracoes_ativos_updated_at BEFORE UPDATE ON public.bmg_beta_alteracoes_ativos
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- 2.3 Decidir um pedido numa só transação: o pedido fica aceite E o equipamento entra ou sai, ou não acontece nada.
-- SECURITY INVOKER: corre com a RLS de quem decide (quem pode editar na mãe já pode criar e retirar equipamentos); não dá
-- nenhuma permissão nova. O FOR UPDATE tranca o pedido: duas pessoas a decidir ao mesmo tempo, a segunda recebe BMS051.
-- O equipamento novo sai do que o cliente pediu (dados gravados no pedido), não do que o ecrã manda; só a categoria e a
-- subcategoria vêm do ecrã (são o tipo de equipamento por palavras: «AVAC» e «Chiller»). Os dados têm as mesmas regras do
-- ecrã (nome até 120 letras, piso inteiro de -5 a 60, posição até 300 m do centro, forma conhecida): senão, BMS057. Devolve o id do equipamento criado ou retirado (NULL ao recusar).
CREATE OR REPLACE FUNCTION public.bmg_beta_alteracao_ativo_decidir(
  p_id uuid, p_aceitar boolean, p_motivo text DEFAULT NULL, p_categoria text DEFAULT NULL, p_subcategoria text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SET search_path = ''
AS $function$
DECLARE
  r        public.bmg_beta_alteracoes_ativos%ROWTYPE;
  v_ativo  uuid;
  v_nome   text;
  v_x      numeric;
  v_z      numeric;
BEGIN
  SELECT * INTO r FROM public.bmg_beta_alteracoes_ativos WHERE id = p_id AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'BMS056: o pedido não existe ou não o pode decidir.' USING ERRCODE = '42501';
  END IF;
  -- às claras, e não só pela RLS: no dia em que o cliente puder ler os seus pedidos, continua a não os poder decidir
  IF NOT public.bmg_beta_pode_editar(r.organization_id) THEN
    RAISE EXCEPTION 'BMS056: o pedido não existe ou não o pode decidir.' USING ERRCODE = '42501';
  END IF;
  IF r.estado <> 'pendente' THEN
    RAISE EXCEPTION 'BMS051: este pedido já foi decidido por outra pessoa.' USING ERRCODE = '23514';
  END IF;

  IF NOT coalesce(p_aceitar, false) THEN
    UPDATE public.bmg_beta_alteracoes_ativos
       SET estado = 'recusada', motivo_recusa = left(btrim(coalesce(p_motivo, '')), 500)
     WHERE id = r.id;
    RETURN NULL;
  END IF;

  IF r.acao = 'apagar' THEN
    UPDATE public.bmg_beta_ativos SET deleted_at = now()
     WHERE id = r.ativo_id AND edificio_id = r.edificio_id AND organization_id = r.organization_id AND deleted_at IS NULL
    RETURNING id INTO v_ativo;
    IF v_ativo IS NULL THEN
      RAISE EXCEPTION 'BMS055: o equipamento já foi apagado. Recuse o pedido.' USING ERRCODE = '23514';
    END IF;
  ELSE
    v_nome := btrim(coalesce(r.dados ->> 'nome', ''));
    IF length(v_nome) NOT BETWEEN 1 AND 120
       OR jsonb_typeof(r.dados -> 'x') IS DISTINCT FROM 'number' OR jsonb_typeof(r.dados -> 'z') IS DISTINCT FROM 'number'
       OR jsonb_typeof(r.dados -> 'nivel') IS DISTINCT FROM 'number'
       OR coalesce(r.dados ->> 'nivel', '') !~ '^-?[0-9]{1,2}$'
       OR coalesce(r.dados ->> 'forma', '') NOT IN ('avac', 'elevador', 'quadro', 'extintor', 'ups', 'caixa') THEN
      RAISE EXCEPTION 'BMS057: os dados deste pedido não se conseguem ler. Recuse-o e crie o equipamento na ficha.' USING ERRCODE = '23514';
    END IF;
    v_x := round((r.dados ->> 'x')::numeric, 2);
    v_z := round((r.dados ->> 'z')::numeric, 2);
    IF abs(v_x) > 300 OR abs(v_z) > 300 OR (r.dados ->> 'nivel')::integer NOT BETWEEN -5 AND 60 THEN
      RAISE EXCEPTION 'BMS057: os dados deste pedido não se conseguem ler. Recuse-o e crie o equipamento na ficha.' USING ERRCODE = '23514';
    END IF;
    INSERT INTO public.bmg_beta_ativos (organization_id, edificio_id, nome, tipo, categoria, subcategoria, piso, pos_x, pos_z)
    VALUES (r.organization_id, r.edificio_id, v_nome, 'equipamento',
            nullif(left(btrim(coalesce(p_categoria, '')), 80), ''), nullif(left(btrim(coalesce(p_subcategoria, '')), 80), ''),
            r.dados ->> 'nivel', v_x, v_z)
    RETURNING id INTO v_ativo;
  END IF;

  UPDATE public.bmg_beta_alteracoes_ativos SET estado = 'aceite' WHERE id = r.id;
  RETURN v_ativo;
END;
$function$;
REVOKE ALL ON FUNCTION public.bmg_beta_alteracao_ativo_decidir(uuid, boolean, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bmg_beta_alteracao_ativo_decidir(uuid, boolean, text, text, text) TO authenticated, service_role;
COMMENT ON FUNCTION public.bmg_beta_alteracao_ativo_decidir(uuid, boolean, text, text, text) IS
  'BMLar Beta: aceita ou recusa um pedido de juntar ou apagar um equipamento. Ao aceitar, o equipamento entra ou sai na mesma transação.';

-- ==============================================================================
-- 3. RLS e permissões
-- ==============================================================================
ALTER TABLE public.bmg_beta_avaliacoes        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_beta_alteracoes_ativos ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.bmg_beta_avaliacoes, public.bmg_beta_alteracoes_ativos FROM anon, PUBLIC, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.bmg_beta_avaliacoes, public.bmg_beta_alteracoes_ativos TO authenticated;
GRANT ALL ON public.bmg_beta_avaliacoes, public.bmg_beta_alteracoes_ativos TO service_role;

-- Avaliações: só a mãe lê (a subempresa não, para nunca se chegar às estrelas por técnico).
DROP POLICY IF EXISTS bmg_beta_avaliacoes_ler ON public.bmg_beta_avaliacoes;
CREATE POLICY bmg_beta_avaliacoes_ler ON public.bmg_beta_avaliacoes FOR SELECT TO authenticated
  USING (public.bmg_beta_membro(organization_id) AND public.org_modulo_ativo(organization_id, 'bmg_crm'));
-- Só a mãe escreve (quem pode editar). Não há DELETE.
DROP POLICY IF EXISTS bmg_beta_avaliacoes_criar ON public.bmg_beta_avaliacoes;
CREATE POLICY bmg_beta_avaliacoes_criar ON public.bmg_beta_avaliacoes FOR INSERT TO authenticated
  WITH CHECK (public.bmg_beta_pode_editar(organization_id));
DROP POLICY IF EXISTS bmg_beta_avaliacoes_editar ON public.bmg_beta_avaliacoes;
CREATE POLICY bmg_beta_avaliacoes_editar ON public.bmg_beta_avaliacoes FOR UPDATE TO authenticated
  USING (public.bmg_beta_pode_editar(organization_id)) WITH CHECK (public.bmg_beta_pode_editar(organization_id));

-- Pedidos de equipamentos: só a mãe lê (a nota e o motivo podem falar de serviços a pagar).
DROP POLICY IF EXISTS bmg_beta_alteracoes_ativos_ler ON public.bmg_beta_alteracoes_ativos;
CREATE POLICY bmg_beta_alteracoes_ativos_ler ON public.bmg_beta_alteracoes_ativos FOR SELECT TO authenticated
  USING (public.bmg_beta_membro(organization_id) AND public.org_modulo_ativo(organization_id, 'bmg_crm'));
-- Só a mãe escreve (quem pode editar). Não há DELETE: retira-se com deleted_at.
DROP POLICY IF EXISTS bmg_beta_alteracoes_ativos_criar ON public.bmg_beta_alteracoes_ativos;
CREATE POLICY bmg_beta_alteracoes_ativos_criar ON public.bmg_beta_alteracoes_ativos FOR INSERT TO authenticated
  WITH CHECK (public.bmg_beta_pode_editar(organization_id));
DROP POLICY IF EXISTS bmg_beta_alteracoes_ativos_editar ON public.bmg_beta_alteracoes_ativos;
CREATE POLICY bmg_beta_alteracoes_ativos_editar ON public.bmg_beta_alteracoes_ativos FOR UPDATE TO authenticated
  USING (public.bmg_beta_pode_editar(organization_id)) WITH CHECK (public.bmg_beta_pode_editar(organization_id));

-- ==============================================================================
-- 4. Verificação
-- ==============================================================================
DO $verificar$
DECLARE
  v_tab  text;
  v_pol  integer;
  v_trg  integer;
  v_col  integer;
BEGIN
  FOREACH v_tab IN ARRAY ARRAY['bmg_beta_avaliacoes', 'bmg_beta_alteracoes_ativos'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
                    WHERE n.nspname = 'public' AND c.relname = v_tab AND c.relkind = 'r' AND c.relrowsecurity) THEN
      RAISE EXCEPTION 'V1: a tabela % não ficou criada com RLS.', v_tab;
    END IF;
    SELECT count(*) INTO v_pol FROM pg_policies WHERE schemaname = 'public' AND tablename = v_tab;
    SELECT count(*) INTO v_trg FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE NOT t.tgisinternal AND n.nspname = 'public' AND c.relname = v_tab;
    IF v_pol <> 3 OR v_trg <> 2 THEN
      RAISE EXCEPTION 'V2: esperava 3 políticas e 2 gatilhos em %, há % e %.', v_tab, v_pol, v_trg;
    END IF;
    IF has_table_privilege('anon', 'public.' || v_tab, 'SELECT')
       OR has_table_privilege('authenticated', 'public.' || v_tab, 'DELETE') THEN
      RAISE EXCEPTION 'V3: as permissões de % ficaram mais abertas do que deviam.', v_tab;
    END IF;
  END LOOP;

  -- Se a tabela já existia com outra forma, o IF NOT EXISTS não a refazia: confirma as colunas de que o código precisa.
  SELECT count(*) INTO v_col FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'bmg_beta_avaliacoes'
     AND column_name IN ('tarefa_id', 'organization_id', 'edificio_id', 'estrelas', 'comentario', 'pre_visualizacao',
                         'created_at', 'updated_at', 'created_by');
  IF v_col <> 9 THEN
    RAISE EXCEPTION 'V4: bmg_beta_avaliacoes não tem as 9 colunas esperadas (tem % delas).', v_col;
  END IF;
  SELECT count(*) INTO v_col FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'bmg_beta_alteracoes_ativos'
     AND column_name IN ('id', 'organization_id', 'edificio_id', 'ativo_id', 'acao', 'dados', 'nota', 'estado', 'motivo_recusa',
                         'pre_visualizacao', 'pedido_por', 'decidido_por', 'decidido_em', 'created_at', 'updated_at', 'deleted_at');
  IF v_col <> 16 THEN
    RAISE EXCEPTION 'V4: bmg_beta_alteracoes_ativos não tem as 16 colunas esperadas (tem % delas).', v_col;
  END IF;

  IF has_function_privilege('authenticated', 'public.bmg_beta_trg_avaliacoes_guarda()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_beta_trg_alteracoes_ativos_guarda()', 'EXECUTE') THEN
    RAISE EXCEPTION 'V5: as funções dos gatilhos não podem estar abertas a authenticated.';
  END IF;
  IF to_regclass('public.bmg_beta_alteracoes_ativos_apagar_pendente_key') IS NULL THEN
    RAISE EXCEPTION 'V6: falta o índice único dos pedidos de apagar pendentes.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_index i
                  WHERE i.indexrelid = 'public.bmg_beta_alteracoes_ativos_apagar_pendente_key'::regclass AND i.indisunique
                    AND i.indpred IS NOT NULL
                    AND pg_get_indexdef(i.indexrelid) ILIKE '%(ativo_id)%WHERE%apagar%pendente%deleted_at IS NULL%') THEN
    RAISE EXCEPTION 'V6: o índice único dos pedidos de apagar pendentes tem outra forma.';
  END IF;
  IF (SELECT count(*) FROM pg_policies
       WHERE schemaname = 'public' AND tablename IN ('bmg_beta_avaliacoes', 'bmg_beta_alteracoes_ativos')
         AND roles = ARRAY['authenticated']::name[] AND cmd IN ('SELECT', 'INSERT', 'UPDATE')) <> 6 THEN
    RAISE EXCEPTION 'V2: as políticas não têm os comandos ou o papel esperados.';
  END IF;
  IF has_table_privilege('anon', 'public.bmg_beta_avaliacoes', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
     OR has_table_privilege('anon', 'public.bmg_beta_alteracoes_ativos', 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') THEN
    RAISE EXCEPTION 'V3: anon tem privilégios a mais.';
  END IF;
  IF (SELECT count(*) FROM pg_constraint
       WHERE conrelid = 'public.bmg_beta_alteracoes_ativos'::regclass
         AND conname IN ('bmg_beta_alteracoes_ativos_pendente', 'bmg_beta_alteracoes_ativos_retirado', 'bmg_beta_alteracoes_ativos_juntar',
                         'bmg_beta_alteracoes_ativos_decisao', 'bmg_beta_alteracoes_ativos_recusa', 'bmg_beta_alteracoes_ativos_acao_ativo',
                         'bmg_beta_alteracoes_ativos_dados', 'bmg_beta_alteracoes_ativos_edificio_fkey')) <> 8 THEN
    RAISE EXCEPTION 'V4: bmg_beta_alteracoes_ativos já existia com outra forma (faltam restrições). Não se cria por cima.';
  END IF;
  IF to_regprocedure('public.bmg_beta_alteracao_ativo_decidir(uuid,boolean,text,text,text)') IS NULL
     OR NOT has_function_privilege('authenticated', 'public.bmg_beta_alteracao_ativo_decidir(uuid,boolean,text,text,text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_beta_alteracao_ativo_decidir(uuid,boolean,text,text,text)', 'EXECUTE')
     OR (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = 'public.bmg_beta_alteracao_ativo_decidir(uuid,boolean,text,text,text)'::regprocedure) THEN
    RAISE EXCEPTION 'V7: a função de decidir pedidos não ficou como devia (existir, aberta só a authenticated, SECURITY INVOKER).';
  END IF;
  RAISE NOTICE 'V ok: bmg_beta_avaliacoes e bmg_beta_alteracoes_ativos com RLS, 3 políticas e 2 gatilhos cada, e a função de decidir.';
END;
$verificar$;

COMMIT;
