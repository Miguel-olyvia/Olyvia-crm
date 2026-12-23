-- ==============================================================================
-- 20270170300000 — BMG Beta: cobranças de todos os meses, renovação, perdidos e histórico do negócio (23/12/2026)
-- ==============================================================================
-- 1. Cobranças: todas as noites nasce o valor a pagar do período seguinte de cada avença ativa, dez dias antes. Repetir não duplica.
--    Um trabalho extra que o cliente aceitou entra nas cobranças quando o técnico o fecha. A equipa também pode criar uma à mão.
--    São valores a pagar, NÃO são documentos fiscais: a fatura certificada continua a emitir-se no TOConline.
-- 2. O cliente diz «Já paguei» em qualquer pagamento, e não só no primeiro (bmg_beta_fatura_avisar).
-- 3. Renovação: o contrato que está a acabar abre um negócio novo que já sabe de onde vem. Quando fica pago, as rotinas passam para o
--    contrato novo, com os técnicos e as tarefas já marcadas.
-- 4. Negócios perdidos: o motivo, quando foi, e o histórico do que se passou em cada negócio.
-- Uma avença sem proposta (em papel) só se cobra sozinha depois de alguém o ligar em «Cobranças» (cobranca_desde).
-- Não apaga nem altera linhas que já existem.
-- SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_beta_entradas') IS NULL THEN
    RAISE EXCEPTION 'G1: falta correr primeiro o «BMG 10» (20270169900000).';
  END IF;
  IF to_regprocedure('public.bmg_beta_contrato_assinar(uuid)') IS NULL OR to_regprocedure('public.bmg_beta_rotinas_diario()') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam o «BMG 8» e o «BMG 9».';
  END IF;
  IF to_regclass('public.bmg_beta_negocio_eventos') IS NOT NULL THEN
    RAISE EXCEPTION 'G2: esta migração já correu.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    RAISE EXCEPTION 'G3: falta o pg_cron.';
  END IF;
END;
$guardas$;

-- ---------- 1. Colunas ----------
ALTER TABLE public.bmg_beta_faturas
  ALTER COLUMN contrato_id DROP NOT NULL,
  ADD COLUMN pedido_id        uuid NULL,
  ADD COLUMN lembrada_em      timestamptz NULL,
  ADD COLUMN lembretes        integer NOT NULL DEFAULT 0 CHECK (lembretes >= 0),
  ADD COLUMN anulada_em       timestamptz NULL,
  ADD COLUMN anulada_por      uuid NULL,
  ADD COLUMN motivo_anulacao  text NULL CHECK (motivo_anulacao IS NULL OR length(motivo_anulacao) <= 500),
  ADD CONSTRAINT bmg_beta_faturas_pedido_fkey FOREIGN KEY (pedido_id, organization_id)
    REFERENCES public.bmg_beta_pedidos (id, organization_id) ON DELETE RESTRICT;
CREATE UNIQUE INDEX bmg_beta_faturas_pedido_key ON public.bmg_beta_faturas (pedido_id) WHERE pedido_id IS NOT NULL AND estado <> 'anulada';
CREATE INDEX bmg_beta_faturas_abertas_idx ON public.bmg_beta_faturas (organization_id, vencimento) WHERE estado = 'preparada';
CREATE INDEX bmg_beta_faturas_contrato_idx ON public.bmg_beta_faturas (contrato_id, periodo_inicio) WHERE contrato_id IS NOT NULL;
COMMENT ON COLUMN public.bmg_beta_faturas.pedido_id IS 'O trabalho extra que se está a cobrar. Sem contrato e sem pedido, foi criada à mão.';

ALTER TABLE public.bmg_beta_contratos
  ADD COLUMN cobranca_desde  date NULL,
  ADD COLUMN iva_taxa        numeric(5, 2) NULL CHECK (iva_taxa IS NULL OR iva_taxa IN (0, 6, 23));
COMMENT ON COLUMN public.bmg_beta_contratos.cobranca_desde IS 'O dia em que começa o primeiro período a cobrar sozinho. Nos contratos que nasceram de uma proposta conta-se a partir do primeiro pagamento.';

ALTER TABLE public.bmg_beta_negocios
  ADD COLUMN perdido_motivo     text NULL CHECK (perdido_motivo IS NULL OR perdido_motivo IN ('preco', 'concorrente', 'sem_resposta', 'sem_necessidade', 'mais_tarde', 'outro')),
  ADD COLUMN perdido_em         timestamptz NULL,
  ADD COLUMN renova_contrato_id uuid NULL,
  ADD COLUMN renovado_por       uuid NULL REFERENCES public.bmg_beta_negocios (id) ON DELETE SET NULL,
  ADD CONSTRAINT bmg_beta_negocios_renova_fkey FOREIGN KEY (renova_contrato_id, organization_id)
    REFERENCES public.bmg_beta_contratos (id, organization_id) ON DELETE RESTRICT;
-- uma só renovação em aberto (ou feita) por contrato; uma perdida deixa começar outra
CREATE UNIQUE INDEX bmg_beta_negocios_renova_key ON public.bmg_beta_negocios (renova_contrato_id)
  WHERE renova_contrato_id IS NOT NULL AND deleted_at IS NULL AND fase <> 'perdido';
CREATE INDEX bmg_beta_negocios_renovado_idx ON public.bmg_beta_negocios (renovado_por) WHERE renovado_por IS NOT NULL;
COMMENT ON COLUMN public.bmg_beta_negocios.renova_contrato_id IS 'O contrato que este negócio renova.';
COMMENT ON COLUMN public.bmg_beta_negocios.renovado_por IS 'O negócio que continuou este. Deixa de contar no Pipeline: o cliente é o mesmo.';

-- ---------- 2. O histórico de cada negócio ----------
-- Só o que não fica escrito noutro lado: as propostas, o contrato e os pagamentos já têm as datas deles.
CREATE TABLE public.bmg_beta_negocio_eventos (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL REFERENCES public.anew_organizations (id) ON DELETE RESTRICT,
  negocio_id       uuid NOT NULL,
  tipo             text NOT NULL CHECK (tipo IN ('chamada', 'visita', 'pedido_levantamento', 'levantamento_enviado', 'levantamento_validado', 'perdido', 'reaberto', 'passo')),
  dados            jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (octet_length(dados::text) <= 2000),
  quem             uuid NULL,
  quem_nome        text NULL CHECK (quem_nome IS NULL OR length(quem_nome) <= 200),
  created_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bmg_beta_negocio_eventos_negocio_fkey FOREIGN KEY (negocio_id, organization_id)
    REFERENCES public.bmg_beta_negocios (id, organization_id) ON DELETE CASCADE
);
CREATE INDEX bmg_beta_negocio_eventos_negocio_idx ON public.bmg_beta_negocio_eventos (negocio_id, created_at DESC);
CREATE INDEX bmg_beta_negocio_eventos_org_idx ON public.bmg_beta_negocio_eventos (organization_id);
ALTER TABLE public.bmg_beta_negocio_eventos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bmg_beta_negocio_eventos FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.bmg_beta_negocio_eventos TO service_role;
GRANT SELECT ON public.bmg_beta_negocio_eventos TO authenticated;
CREATE POLICY bmg_beta_negocio_eventos_ler ON public.bmg_beta_negocio_eventos FOR SELECT TO authenticated
  USING (public.bmg_beta_membro(organization_id) AND public.org_modulo_ativo(organization_id, 'bmg_crm'));

-- Quando se perdeu escreve-o a base; ao reabrir, o motivo sai.
CREATE FUNCTION public.bmg_beta_trg_negocio_perdido()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  IF NEW.fase <> 'perdido' THEN
    NEW.perdido_em := NULL;
    NEW.perdido_motivo := NULL;
  ELSIF TG_OP = 'INSERT' OR OLD.fase <> 'perdido' THEN
    NEW.perdido_em := now();
  ELSE
    NEW.perdido_em := OLD.perdido_em;
  END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER bmg_beta_negocios_perdido BEFORE INSERT OR UPDATE OF fase, perdido_em, perdido_motivo ON public.bmg_beta_negocios
  FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_negocio_perdido();

CREATE FUNCTION public.bmg_beta_trg_negocio_eventos()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_nome text;
BEGIN
  SELECT left(btrim(u.name), 200) INTO v_nome FROM public.anew_users u WHERE u.auth_user_id = auth.uid() AND u.deleted_at IS NULL LIMIT 1;
  INSERT INTO public.bmg_beta_negocio_eventos (organization_id, negocio_id, tipo, dados, quem, quem_nome)
  SELECT NEW.organization_id, NEW.id, e.tipo, jsonb_strip_nulls(e.dados), auth.uid(), v_nome
    FROM (VALUES
      ('chamada', NEW.chamadas > OLD.chamadas, jsonb_build_object('resultado', NEW.ultima_chamada, 'volta', NEW.proximo_contacto)),
      ('visita', NEW.visita_em IS NOT NULL AND NEW.visita_em IS DISTINCT FROM OLD.visita_em, jsonb_build_object('quando', NEW.visita_em)),
      ('pedido_levantamento', NEW.levantamento_pedido_em IS NOT NULL AND NEW.levantamento_pedido_em IS DISTINCT FROM OLD.levantamento_pedido_em, '{}'::jsonb),
      ('levantamento_enviado', NEW.levantamento_enviado_em IS NOT NULL AND NEW.levantamento_enviado_em IS DISTINCT FROM OLD.levantamento_enviado_em, '{}'::jsonb),
      ('levantamento_validado', NEW.levantamento_validado_em IS NOT NULL AND OLD.levantamento_validado_em IS NULL, '{}'::jsonb),
      ('perdido', NEW.fase = 'perdido' AND OLD.fase <> 'perdido', jsonb_build_object('motivo', NEW.perdido_motivo, 'volta', NEW.proximo_contacto)),
      ('reaberto', NEW.fase <> 'perdido' AND OLD.fase = 'perdido', '{}'::jsonb),
      ('passo', NEW.fase IS DISTINCT FROM OLD.fase AND NEW.fase <> 'perdido' AND OLD.fase <> 'perdido', jsonb_build_object('de', OLD.fase, 'para', NEW.fase))
    ) AS e(tipo, foi, dados)
   WHERE e.foi;
  RETURN NULL;
END;
$function$;
CREATE TRIGGER bmg_beta_negocios_eventos AFTER UPDATE OF chamadas, fase, visita_em, levantamento_pedido_em, levantamento_enviado_em, levantamento_validado_em ON public.bmg_beta_negocios
  FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_negocio_eventos();

-- ---------- 3. Gerar as cobranças ----------
-- O que não se conseguiu cobrar fica escrito e a equipa vê-o em «Cobranças»: uma cobrança que falha todas as noites sem ninguém saber é
-- dinheiro perdido. Cada volta limpa as antigas e escreve as que continuam.
CREATE TABLE public.bmg_beta_cobranca_falhas (
  tipo             text NOT NULL CHECK (tipo IN ('contrato', 'pedido', 'renovacao', 'geral')),
  alvo             uuid NOT NULL,
  organization_id  uuid NOT NULL REFERENCES public.anew_organizations (id) ON DELETE CASCADE,
  nome             text NULL CHECK (nome IS NULL OR length(nome) <= 300),
  erro             text NOT NULL CHECK (length(erro) <= 600),
  created_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tipo, alvo)
);
CREATE INDEX bmg_beta_cobranca_falhas_org_idx ON public.bmg_beta_cobranca_falhas (organization_id);
ALTER TABLE public.bmg_beta_cobranca_falhas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bmg_beta_cobranca_falhas FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.bmg_beta_cobranca_falhas TO service_role;
GRANT SELECT ON public.bmg_beta_cobranca_falhas TO authenticated;
CREATE POLICY bmg_beta_cobranca_falhas_ler ON public.bmg_beta_cobranca_falhas FOR SELECT TO authenticated
  USING (public.bmg_beta_membro(organization_id) AND public.org_modulo_ativo(organization_id, 'bmg_crm'));

CREATE FUNCTION public.bmg_beta_cobranca_falhou(p_org uuid, p_tipo text, p_alvo uuid, p_nome text, p_erro text, p_codigo text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  RAISE WARNING 'bmg_beta_cobrancas: falhou % %: % (%)', p_tipo, p_alvo, p_erro, p_codigo;
  INSERT INTO public.bmg_beta_cobranca_falhas AS x (tipo, alvo, organization_id, nome, erro)
  VALUES (p_tipo, p_alvo, p_org, left(p_nome, 300), left(p_erro || ' (' || p_codigo || ')', 600))
  ON CONFLICT (tipo, alvo) DO UPDATE SET nome = EXCLUDED.nome, erro = EXCLUDED.erro, created_at = now();
END;
$function$;

-- Um contrato que passou a acabar mais cedo: o que ainda não se pagou acerta-se por essa data (ou anula-se, se nem chegou a começar).
-- Um pagamento que o cliente diz ter feito fica como está; se afinal não entrou, acerta-se nessa altura.
CREATE FUNCTION public.bmg_beta_fatura_acertar(p_fatura uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  f     public.bmg_beta_faturas%ROWTYPE;
  v_fim date;
BEGIN
  SELECT * INTO f FROM public.bmg_beta_faturas WHERE id = p_fatura AND estado = 'preparada' AND pagamento_avisado_em IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  -- o serviço parou antes de este período começar
  IF f.periodo_inicio > (now() AT TIME ZONE 'Europe/Lisbon')::date AND EXISTS (
       SELECT 1 FROM public.bmg_beta_contratos k WHERE k.id = f.contrato_id AND (k.estado IN ('suspenso', 'terminado') OR k.deleted_at IS NOT NULL)) THEN
    UPDATE public.bmg_beta_faturas SET estado = 'anulada', anulada_em = now(), motivo_anulacao = 'O serviço parou antes deste período' WHERE id = f.id;
    RETURN;
  END IF;
  SELECT k.data_fim INTO v_fim FROM public.bmg_beta_contratos k WHERE k.id = f.contrato_id AND k.estado NOT IN ('por_assinar', 'assinado');
  IF v_fim IS NULL OR v_fim >= f.periodo_fim THEN RETURN; END IF;
  IF f.periodo_inicio > v_fim THEN
    UPDATE public.bmg_beta_faturas SET estado = 'anulada', anulada_em = now(), motivo_anulacao = 'O contrato acabou antes deste período' WHERE id = f.id;
  ELSE
    UPDATE public.bmg_beta_faturas SET periodo_fim = v_fim, valor = greatest(round(f.valor * (v_fim - f.periodo_inicio + 1) / (f.periodo_fim - f.periodo_inicio + 1), 2), 0.01) WHERE id = f.id;
  END IF;
END;
$function$;

-- Parar o serviço anula o que ainda nem começou e que ninguém disse ter pago. Sem `anulada_por`: foi a base, e se o serviço voltar esses
-- dias cobram-se outra vez. O período que já ia a meio fica: é a equipa que decide.
CREATE FUNCTION public.bmg_beta_trg_contrato_parou_cobrancas()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  UPDATE public.bmg_beta_faturas SET estado = 'anulada', anulada_em = now(), motivo_anulacao = 'O serviço parou antes deste período'
   WHERE contrato_id = NEW.id AND estado = 'preparada' AND pagamento_avisado_em IS NULL AND periodo_inicio > (now() AT TIME ZONE 'Europe/Lisbon')::date;
  RETURN NULL;
END;
$function$;
CREATE TRIGGER bmg_beta_contratos_parou_cobrancas AFTER UPDATE OF estado, deleted_at ON public.bmg_beta_contratos
  FOR EACH ROW WHEN ((OLD.estado = 'ativo' AND NEW.estado IN ('suspenso', 'terminado')) OR (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)) EXECUTE FUNCTION public.bmg_beta_trg_contrato_parou_cobrancas();

-- Uma avença suspensa não se cobra. Ao voltar, conta-se a partir desse dia (se o último período pago já tiver acabado).
CREATE FUNCTION public.bmg_beta_trg_contrato_retoma()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  IF NEW.proposta_id IS NOT NULL OR NEW.cobranca_desde IS NOT NULL THEN
    NEW.cobranca_desde := greatest(NEW.cobranca_desde, (now() AT TIME ZONE 'Europe/Lisbon')::date);
  END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER bmg_beta_contratos_retoma BEFORE UPDATE OF estado ON public.bmg_beta_contratos
  FOR EACH ROW WHEN (OLD.estado IN ('suspenso', 'terminado') AND NEW.estado = 'ativo') EXECUTE FUNCTION public.bmg_beta_trg_contrato_retoma();

-- O trabalho extra que o cliente aceitou e que já está feito. O valor aceite não tem IVA (condições: «ao valor acresce o IVA»).
CREATE FUNCTION public.bmg_beta_cobranca_do_pedido(p_pedido uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_n integer;
BEGIN
  INSERT INTO public.bmg_beta_faturas (organization_id, cliente_id, pedido_id, descricao, periodo_inicio, periodo_fim, valor, iva_taxa, vencimento)
  SELECT p.organization_id, p.cliente_id, p.id, left(p.titulo, 300), d.dia, d.dia, p.valor_proposto, 23, (now() AT TIME ZONE 'Europe/Lisbon')::date + 8
    FROM public.bmg_beta_pedidos p
    JOIN public.bmg_beta_tarefas t ON t.id = p.tarefa_id AND t.estado = 'concluida' AND t.deleted_at IS NULL
   CROSS JOIN LATERAL (SELECT (t.checkout_em AT TIME ZONE 'Europe/Lisbon')::date AS dia) d
   WHERE p.id = p_pedido AND p.deleted_at IS NULL AND p.estado = 'tarefa_criada' AND p.destino = 'fatura' AND p.valor_proposto > 0
     -- uma que a equipa anulou não volta a nascer
     AND NOT EXISTS (SELECT 1 FROM public.bmg_beta_faturas f WHERE f.pedido_id = p.id)
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
END;
$function$;

-- Fechar a tarefa nunca falha por causa da cobrança: se falhar aqui, fica escrito e a da noite volta a tentar.
CREATE FUNCTION public.bmg_beta_trg_tarefa_cobrar()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  BEGIN
    PERFORM public.bmg_beta_cobranca_do_pedido(NEW.pedido_id);
  EXCEPTION WHEN OTHERS THEN
    PERFORM public.bmg_beta_cobranca_falhou(NEW.organization_id, 'pedido', NEW.pedido_id, NEW.titulo, SQLERRM, SQLSTATE);
  END;
  RETURN NULL;
END;
$function$;
CREATE TRIGGER bmg_beta_tarefas_cobrar AFTER UPDATE OF estado ON public.bmg_beta_tarefas
  FOR EACH ROW WHEN (NEW.estado = 'concluida' AND OLD.estado <> 'concluida' AND NEW.pedido_id IS NOT NULL) EXECUTE FUNCTION public.bmg_beta_trg_tarefa_cobrar();

-- Os períodos seguem-se sem buracos nem sobreposições. Contam-se sempre a partir do primeiro (31 de janeiro, 28 de fevereiro, 31 de
-- março…); se a avença mudou de periodicidade ou esteve parada, a partir do fim do último. O período em que o contrato acaba cobra-se
-- pelos dias que tem. Um contrato que falhe não pára os outros: fica nas falhas.
CREATE FUNCTION public.bmg_beta_cobrancas_gerar_interno(p_org uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_hoje   date := (now() AT TIME ZONE 'Europe/Lisbon')::date;
  c        record;
  v_ancora date;
  v_i      integer;
  v_prox   date;
  v_ini    date;
  v_fim    date;
  v_ate    date;
  v_valor  numeric(12, 2);
  v_n      integer := 0;
  v_um     integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('bmg_beta_cobrancas:' || p_org::text));
  DELETE FROM public.bmg_beta_cobranca_falhas x WHERE x.organization_id = p_org AND x.tipo IN ('contrato', 'pedido', 'geral');
  FOR c IN
    SELECT k.id, k.organization_id, k.cliente_id, k.titulo, k.data_inicio, k.data_fim, k.valor_avenca, k.cobranca_desde, m.meses,
           coalesce(k.iva_taxa, p.iva_taxa, 23) AS iva, pri.periodo_inicio AS primeiro, ult.periodo_fim AS ultimo_fim
      FROM public.bmg_beta_contratos k
      LEFT JOIN public.bmg_beta_propostas p ON p.id = k.proposta_id
      -- o que a equipa anulou não volta a nascer; o que a base anulou porque o serviço parou, sim
      LEFT JOIN LATERAL (SELECT f.periodo_inicio FROM public.bmg_beta_faturas f WHERE f.contrato_id = k.id AND (f.estado <> 'anulada' OR f.anulada_por IS NOT NULL) ORDER BY f.periodo_inicio LIMIT 1) pri ON true
      LEFT JOIN LATERAL (SELECT f.periodo_fim FROM public.bmg_beta_faturas f WHERE f.contrato_id = k.id AND (f.estado <> 'anulada' OR f.anulada_por IS NOT NULL) ORDER BY f.periodo_inicio DESC LIMIT 1) ult ON true
     CROSS JOIN LATERAL (SELECT coalesce(CASE lower(btrim(coalesce(k.periodicidade_pagamento, '')))
                                           WHEN 'mensal' THEN 1 WHEN 'trimestral' THEN 3 WHEN 'semestral' THEN 6 WHEN 'anual' THEN 12 END, p.meses) AS meses) m
     WHERE k.organization_id = p_org AND k.estado = 'ativo' AND k.deleted_at IS NULL AND k.tem_avenca AND k.valor_avenca > 0
       AND m.meses IS NOT NULL AND (pri.periodo_inicio IS NOT NULL OR k.cobranca_desde IS NOT NULL)
       -- em papel, só o que alguém ligou
       AND (k.proposta_id IS NOT NULL OR k.cobranca_desde IS NOT NULL)
     ORDER BY k.id
  LOOP
    BEGIN
      -- nunca antes de o contrato começar
      v_prox := greatest(c.ultimo_fim + 1, c.cobranca_desde, CASE WHEN c.ultimo_fim IS NULL THEN c.data_inicio END);
      v_i := NULL;
      IF c.primeiro IS NOT NULL AND v_prox = c.ultimo_fim + 1 THEN
        SELECT g.i INTO v_i FROM generate_series(1, 600) AS g(i) WHERE (c.primeiro + make_interval(months => g.i * c.meses))::date = v_prox LIMIT 1;
      END IF;
      v_ancora := CASE WHEN v_i IS NULL THEN v_prox ELSE c.primeiro END;
      v_i := coalesce(v_i, 0);
      FOR v_passo IN 1..60 LOOP
        v_ini := (v_ancora + make_interval(months => v_i * c.meses))::date;
        EXIT WHEN v_ini > v_hoje + 10 OR v_ini > c.data_fim;
        v_fim := (v_ancora + make_interval(months => (v_i + 1) * c.meses))::date - 1;
        v_ate := least(v_fim, c.data_fim);
        v_valor := CASE WHEN v_ate < v_fim THEN round(c.valor_avenca * (v_ate - v_ini + 1) / (v_fim - v_ini + 1), 2) ELSE c.valor_avenca END;
        IF v_valor > 0 THEN
          INSERT INTO public.bmg_beta_faturas (organization_id, cliente_id, contrato_id, descricao, periodo_inicio, periodo_fim, valor, iva_taxa, vencimento)
          VALUES (c.organization_id, c.cliente_id, c.id, left(c.titulo, 300), v_ini, v_ate, v_valor, c.iva, greatest(v_ini, v_hoje) + 8)
          ON CONFLICT DO NOTHING;
          GET DIAGNOSTICS v_um = ROW_COUNT;
          v_n := v_n + v_um;
        END IF;
        v_i := v_i + 1;
      END LOOP;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.bmg_beta_cobranca_falhou(c.organization_id, 'contrato', c.id, c.titulo, SQLERRM, SQLSTATE);
    END;
  END LOOP;

  -- o que ficou por cobrar dos trabalhos extra. Só os fechados desde o fim de outubro: os de antes já se trataram à mão
  FOR c IN
    SELECT p.id, p.titulo
      FROM public.bmg_beta_pedidos p JOIN public.bmg_beta_tarefas t ON t.id = p.tarefa_id AND t.estado = 'concluida' AND t.checkout_em >= '2026-10-24 00:00+01'
     WHERE p.organization_id = p_org AND p.deleted_at IS NULL AND p.estado = 'tarefa_criada' AND p.destino = 'fatura' AND p.valor_proposto > 0
       AND NOT EXISTS (SELECT 1 FROM public.bmg_beta_faturas f WHERE f.pedido_id = p.id)
     ORDER BY p.id
  LOOP
    BEGIN
      v_n := v_n + public.bmg_beta_cobranca_do_pedido(c.id);
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.bmg_beta_cobranca_falhou(p_org, 'pedido', c.id, c.titulo, SQLERRM, SQLSTATE);
    END;
  END LOOP;
  RETURN v_n;
END;
$function$;

-- A equipa pede-as na hora (acabou de ligar a cobrança de um contrato, por exemplo).
CREATE FUNCTION public.bmg_beta_cobrancas_atualizar(p_org uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF (SELECT auth.uid()) IS NULL OR public.bmg_beta_pode_editar(p_org) IS NOT TRUE THEN
    RAISE EXCEPTION 'BMS104: só a BMG Services trata das cobranças.' USING ERRCODE = '42501';
  END IF;
  RETURN public.bmg_beta_cobrancas_gerar_interno(p_org);
END;
$function$;

-- Uma cobrança à mão: {cliente_id, descricao, valor, iva_taxa, vencimento}.
CREATE FUNCTION public.bmg_beta_cobranca_criar(p_dados jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_hoje  date := (now() AT TIME ZONE 'Europe/Lisbon')::date;
  v_org   uuid;
  v_valor numeric;
  v_id    uuid;
BEGIN
  SELECT c.organization_id INTO v_org FROM public.bmg_beta_clientes c WHERE c.id = (p_dados ->> 'cliente_id')::uuid AND c.deleted_at IS NULL;
  IF v_org IS NULL OR NOT public.bmg_beta_pode_editar(v_org) THEN
    RAISE EXCEPTION 'BMS104: só a BMG Services cria cobranças.' USING ERRCODE = '42501';
  END IF;
  v_valor := round((p_dados ->> 'valor')::numeric, 2);
  IF v_valor IS NULL OR v_valor <= 0 OR v_valor > 1000000 THEN
    RAISE EXCEPTION 'BMS203: o valor tem de ser maior do que zero.' USING ERRCODE = '23514';
  END IF;
  IF length(btrim(coalesce(p_dados ->> 'descricao', ''))) = 0 THEN
    RAISE EXCEPTION 'BMS203: diga o que se está a cobrar.' USING ERRCODE = '23514';
  END IF;
  INSERT INTO public.bmg_beta_faturas (organization_id, cliente_id, descricao, periodo_inicio, periodo_fim, valor, iva_taxa, vencimento)
  VALUES (v_org, (p_dados ->> 'cliente_id')::uuid, left(btrim(p_dados ->> 'descricao'), 300), v_hoje, v_hoje, v_valor,
          coalesce((p_dados ->> 'iva_taxa')::numeric, 23), greatest(coalesce((p_dados ->> 'vencimento')::date, v_hoje + 8), v_hoje))
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$function$;

-- ---------- 4. Renovar ----------
-- Abre o negócio da renovação, já no orçamento e com o que se sabe do cliente. Se já houver um, devolve esse.
CREATE FUNCTION public.bmg_beta_contrato_renovar(p_contrato uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  k    public.bmg_beta_contratos%ROWTYPE;
  v_id uuid;
BEGIN
  SELECT * INTO k FROM public.bmg_beta_contratos WHERE id = p_contrato AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND OR NOT public.bmg_beta_pode_editar(k.organization_id) THEN
    RAISE EXCEPTION 'BMS104: só a BMG Services renova contratos.' USING ERRCODE = '42501';
  END IF;
  IF k.estado NOT IN ('ativo', 'suspenso', 'terminado') THEN
    RAISE EXCEPTION 'BMS202: este contrato ainda não começou.' USING ERRCODE = '23514';
  END IF;
  SELECT n.id INTO v_id FROM public.bmg_beta_negocios n WHERE n.renova_contrato_id = k.id AND n.deleted_at IS NULL AND n.fase <> 'perdido';
  IF v_id IS NOT NULL THEN
    RETURN v_id;
  END IF;
  INSERT INTO public.bmg_beta_negocios (organization_id, cliente_id, edificio_id, titulo, contacto_nome, contacto_email, contacto_telefone, servicos, fase,
         valor_mensal, tipo_edificio, renova_contrato_id, levantamento_validado_em)
  SELECT k.organization_id, k.cliente_id, e.id, k.titulo, c.contacto_nome, c.contacto_email, c.contacto_telefone,
         coalesce(nullif(a.servicos, '{}'), (SELECT array_agg(DISTINCT r.servico ORDER BY r.servico) FROM public.bmg_beta_rotinas r WHERE r.contrato_id = k.id AND r.deleted_at IS NULL), '{}'),
         'orcamento', coalesce(a.valor_mensal, round(k.valor_avenca / CASE lower(btrim(coalesce(k.periodicidade_pagamento, ''))) WHEN 'mensal' THEN 1 WHEN 'trimestral' THEN 3 WHEN 'semestral' THEN 6 WHEN 'anual' THEN 12 END, 2)), a.tipo_edificio, k.id, now()
    FROM public.bmg_beta_clientes c
    LEFT JOIN public.bmg_beta_negocios a ON a.id = k.negocio_id
    -- um contrato em papel não tem negócio: o edifício é o das rotinas dele (sem edifício não se orça)
    LEFT JOIN public.bmg_beta_edificios e ON e.id = coalesce(a.edificio_id, (SELECT r.edificio_id FROM public.bmg_beta_rotinas r WHERE r.contrato_id = k.id AND r.deleted_at IS NULL ORDER BY r.created_at, r.id LIMIT 1))
     AND e.cliente_id = k.cliente_id AND e.deleted_at IS NULL
   WHERE c.id = k.cliente_id
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$function$;

-- O contrato novo já está pago: as rotinas passam para ele. Só quando falta menos de um mês para começar, que é até onde vai a agenda:
-- antes disso, os últimos dias do contrato antigo ainda não estão todos marcados. A da noite volta a tentar.
CREATE FUNCTION public.bmg_beta_renovacao_seguir(p_contrato uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_hoje    date := (now() AT TIME ZONE 'Europe/Lisbon')::date;
  k         public.bmg_beta_contratos%ROWTYPE;
  v         public.bmg_beta_contratos%ROWTYPE;
  v_rotinas uuid[];
  r         uuid;
BEGIN
  SELECT * INTO k FROM public.bmg_beta_contratos WHERE id = p_contrato AND estado = 'ativo' AND deleted_at IS NULL;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT x.* INTO v FROM public.bmg_beta_contratos x JOIN public.bmg_beta_negocios n ON n.renova_contrato_id = x.id
   WHERE n.id = k.negocio_id AND x.id <> k.id AND x.cliente_id = k.cliente_id AND x.organization_id = k.organization_id FOR UPDATE OF x;
  IF NOT FOUND THEN RETURN false; END IF;
  -- o negócio antigo deixa de contar assim que o novo está em serviço
  UPDATE public.bmg_beta_negocios SET renovado_por = k.negocio_id WHERE id = v.negocio_id AND id <> k.negocio_id AND renovado_por IS NULL;
  IF k.data_inicio > v_hoje + 27 THEN RETURN false; END IF;

  -- as que iam até ao fim do contrato; uma que acabava antes não ganha vida nova
  SELECT coalesce(array_agg(x.id ORDER BY x.id), '{}') INTO v_rotinas FROM public.bmg_beta_rotinas x
   WHERE x.contrato_id = v.id AND x.deleted_at IS NULL AND (x.data_fim IS NULL OR x.data_fim >= least(v.data_fim, k.data_inicio - 1));
  IF v.data_fim IS NULL OR v.data_fim >= k.data_inicio THEN
    UPDATE public.bmg_beta_contratos SET data_fim = greatest(k.data_inicio - 1, data_inicio) WHERE id = v.id;
    -- o contrato antigo cobra-se só até à véspera do novo
    FOR r IN SELECT f.id FROM public.bmg_beta_faturas f WHERE f.contrato_id = v.id AND f.estado = 'preparada' AND f.periodo_fim >= k.data_inicio ORDER BY f.id LOOP
      PERFORM public.bmg_beta_fatura_acertar(r);
    END LOOP;
  END IF;
  FOREACH r IN ARRAY v_rotinas LOOP
    PERFORM public.bmg_beta_gerar_tarefas_interno(v.organization_id, NULL, r);
  END LOOP;
  UPDATE public.bmg_beta_rotinas x SET contrato_id = k.id, data_fim = CASE WHEN x.data_fim > greatest(v.data_fim, k.data_inicio) THEN x.data_fim END WHERE x.id = ANY (v_rotinas);
  FOREACH r IN ARRAY v_rotinas LOOP
    PERFORM public.bmg_beta_gerar_tarefas_interno(k.organization_id, NULL, r);
  END LOOP;
  RETURN cardinality(v_rotinas) > 0;
END;
$function$;

-- ---------- 5. Receber, avisar, anular ----------
-- A mesma de antes, agora para qualquer cobrança: as que não têm contrato, e as de um contrato que entretanto acabou (a dívida fica).
CREATE OR REPLACE FUNCTION public.bmg_beta_fatura_recebida(p_fatura uuid, p_documento text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  f         public.bmg_beta_faturas%ROWTYPE;
  k         public.bmg_beta_contratos%ROWTYPE;
  v_inicio  date;
  v_fim     date;
  v_ate     date;
BEGIN
  -- a mesma ordem de bloqueio das respostas do cliente: primeiro o negócio
  PERFORM 1 FROM public.bmg_beta_negocios z WHERE z.id = (
    SELECT y.negocio_id FROM public.bmg_beta_faturas x JOIN public.bmg_beta_contratos y ON y.id = x.contrato_id WHERE x.id = p_fatura) FOR UPDATE;
  SELECT * INTO f FROM public.bmg_beta_faturas WHERE id = p_fatura FOR UPDATE;
  IF NOT FOUND OR NOT public.bmg_beta_pode_editar(f.organization_id) THEN
    RAISE EXCEPTION 'BMS104: só a BMG Services confirma pagamentos.' USING ERRCODE = '42501';
  END IF;
  IF f.estado <> 'preparada' THEN
    RAISE EXCEPTION 'BMS203: este pagamento já está tratado.' USING ERRCODE = '23514';
  END IF;
  UPDATE public.bmg_beta_faturas SET estado = 'paga', paga_em = now(), confirmada_por = auth.uid(),
         documento = coalesce(left(nullif(btrim(coalesce(p_documento, '')), ''), 80), documento)
   WHERE id = f.id;
  IF f.contrato_id IS NOT NULL THEN
    -- só se bloqueia o contrato que vai mudar: numa renovação bloqueia-se primeiro o contrato e depois as cobranças dele
    SELECT * INTO k FROM public.bmg_beta_contratos WHERE id = f.contrato_id;
    IF k.estado = 'assinado' THEN
      SELECT * INTO k FROM public.bmg_beta_contratos WHERE id = f.contrato_id FOR UPDATE;
    END IF;
    IF k.estado = 'assinado' AND k.deleted_at IS NULL THEN
      PERFORM set_config('bmg_beta.fluxo', 'sim', true);
      v_inicio := greatest(k.data_inicio, (now() AT TIME ZONE 'Europe/Lisbon')::date);
      v_fim := k.data_fim;
      v_ate := f.periodo_fim;
      IF v_inicio > k.data_inicio THEN
        -- pagou depois da data: tudo se empurra, em meses certos
        SELECT (v_inicio + make_interval(months => p.duracao_meses))::date - 1, (v_inicio + make_interval(months => p.meses))::date - 1 INTO v_fim, v_ate
          FROM public.bmg_beta_propostas p WHERE p.id = k.proposta_id;
        v_fim := coalesce(v_fim, k.data_fim + (v_inicio - k.data_inicio));
        v_ate := least(coalesce(v_ate, f.periodo_fim + (v_inicio - k.data_inicio)), v_fim);
      END IF;
      UPDATE public.bmg_beta_contratos SET estado = 'ativo', data_inicio = v_inicio, data_fim = v_fim WHERE id = k.id;
      UPDATE public.bmg_beta_faturas SET periodo_inicio = v_inicio, periodo_fim = v_ate WHERE id = f.id;
      PERFORM set_config('bmg_beta.fluxo', '', true);
      UPDATE public.bmg_beta_clientes SET tem_avenca = true WHERE id = k.cliente_id AND NOT tem_avenca;
      UPDATE public.bmg_beta_negocios SET fase = 'em_servico' WHERE id = k.negocio_id AND fase IN ('contrato', 'levantamento');
      -- confirmar o dinheiro nunca falha por causa de uma rotina antiga: se falhar aqui, a da noite volta a tentar
      BEGIN
        PERFORM public.bmg_beta_renovacao_seguir(k.id);
      EXCEPTION WHEN OTHERS THEN
        PERFORM public.bmg_beta_cobranca_falhou(k.organization_id, 'renovacao', k.id, k.titulo, SQLERRM, SQLSTATE);
      END;
    END IF;
  END IF;
  RETURN f.cliente_id;
END;
$function$;

-- «Já paguei»: o cliente, com o código do portal dele; ou a equipa, a ver o portal como ele.
CREATE FUNCTION public.bmg_beta_fatura_avisar(p_fatura uuid, p_codigo text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  f public.bmg_beta_faturas%ROWTYPE;
  l public.bmg_beta_portal_ligacoes%ROWTYPE;
BEGIN
  IF p_codigo IS NOT NULL THEN
    SELECT * INTO l FROM public.bmg_beta_portal_do_codigo(p_codigo);
    IF l.id IS NULL THEN
      RAISE EXCEPTION 'BMS401: esta ligação já não está ativa. Peça uma nova à BMG Services.' USING ERRCODE = '42501';
    END IF;
  ELSIF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'BMS104: sem permissão.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO f FROM public.bmg_beta_faturas WHERE id = p_fatura FOR UPDATE;
  IF p_codigo IS NOT NULL THEN
    IF f.id IS NULL OR f.cliente_id <> l.cliente_id OR f.organization_id <> l.organization_id THEN
      RAISE EXCEPTION 'BMS403: este pagamento não está na sua lista.' USING ERRCODE = '42501';
    END IF;
  ELSIF f.id IS NULL OR public.bmg_beta_pode_editar(f.organization_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'BMS104: sem permissão.' USING ERRCODE = '42501';
  END IF;
  IF f.estado <> 'preparada' THEN
    RAISE EXCEPTION 'BMS203: este pagamento já está tratado.' USING ERRCODE = '23514';
  END IF;
  UPDATE public.bmg_beta_faturas SET pagamento_avisado_em = coalesce(pagamento_avisado_em, now()) WHERE id = f.id;
END;
$function$;

-- O resto do que a equipa faz a uma cobrança. p_acao: 'documento' (o número da fatura do TOConline), 'lembrei' (falou-se com o
-- cliente), 'nao_entrou' (o cliente disse que pagou e o dinheiro não chegou), 'anular' (com motivo), 'repor' (confirmou-se por engano).
CREATE FUNCTION public.bmg_beta_fatura_mudar(p_fatura uuid, p_acao text, p_texto text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  f       public.bmg_beta_faturas%ROWTYPE;
  v_texto text := nullif(btrim(coalesce(p_texto, '')), '');
BEGIN
  SELECT * INTO f FROM public.bmg_beta_faturas WHERE id = p_fatura FOR UPDATE;
  IF NOT FOUND OR NOT public.bmg_beta_pode_editar(f.organization_id) THEN
    RAISE EXCEPTION 'BMS104: só a BMG Services trata das cobranças.' USING ERRCODE = '42501';
  END IF;
  IF p_acao IN ('lembrei', 'nao_entrou', 'anular') AND f.estado <> 'preparada' OR p_acao = 'repor' AND f.estado <> 'paga' OR f.estado = 'anulada' THEN
    RAISE EXCEPTION 'BMS203: este pagamento já mudou. Atualiza a página.' USING ERRCODE = '23514';
  END IF;
  CASE p_acao
    WHEN 'documento' THEN
      UPDATE public.bmg_beta_faturas SET documento = left(v_texto, 80) WHERE id = f.id;
    WHEN 'lembrei' THEN
      UPDATE public.bmg_beta_faturas SET lembrada_em = now(), lembretes = lembretes + 1 WHERE id = f.id;
    WHEN 'nao_entrou' THEN
      UPDATE public.bmg_beta_faturas SET pagamento_avisado_em = NULL WHERE id = f.id;
      PERFORM public.bmg_beta_fatura_acertar(f.id);
    WHEN 'anular' THEN
      IF v_texto IS NULL THEN
        RAISE EXCEPTION 'BMS203: escreve porque se anula.' USING ERRCODE = '23514';
      END IF;
      IF EXISTS (SELECT 1 FROM public.bmg_beta_contratos k WHERE k.id = f.contrato_id AND k.estado = 'assinado') THEN
        RAISE EXCEPTION 'BMS203: é o primeiro pagamento deste contrato. Para desistir, termina o contrato.' USING ERRCODE = '23514';
      END IF;
      UPDATE public.bmg_beta_faturas SET estado = 'anulada', anulada_em = now(), anulada_por = auth.uid(), motivo_anulacao = left(v_texto, 500) WHERE id = f.id;
    WHEN 'repor' THEN
      -- o primeiro pagamento pôs o contrato a andar: não se desfaz por aqui
      IF EXISTS (SELECT 1 FROM public.bmg_beta_contratos k WHERE k.id = f.contrato_id AND k.proposta_id IS NOT NULL)
         AND NOT EXISTS (SELECT 1 FROM public.bmg_beta_faturas x WHERE x.contrato_id = f.contrato_id AND x.estado <> 'anulada' AND x.periodo_inicio < f.periodo_inicio) THEN
        RAISE EXCEPTION 'BMS203: foi com este pagamento que o contrato começou. Já não se desfaz.' USING ERRCODE = '23514';
      END IF;
      UPDATE public.bmg_beta_faturas SET estado = 'preparada', paga_em = NULL, confirmada_por = NULL, pagamento_avisado_em = NULL WHERE id = f.id;
      PERFORM public.bmg_beta_fatura_acertar(f.id);
    ELSE
      RAISE EXCEPTION 'BMS203: ação desconhecida.' USING ERRCODE = '22023';
  END CASE;
END;
$function$;

-- ---------- 6. O portal diz como se paga ----------
-- Por cima do que já devolvia: um cliente com contrato em papel não tem propostas de onde o tirar.
ALTER FUNCTION public.bmg_beta_portal_ver(text) RENAME TO bmg_beta_portal_ver_base;
CREATE FUNCTION public.bmg_beta_portal_ver(p_codigo text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  r jsonb := public.bmg_beta_portal_ver_base(p_codigo);
BEGIN
  RETURN r || jsonb_build_object('como_pagar', (SELECT d.como_pagar FROM public.bmg_beta_definicoes d WHERE d.organization_id = (r ->> 'org')::uuid));
END;
$function$;

-- ---------- 7. Todas as noites ----------
-- Uma empresa que falhe não pára as outras; o erro fica nas falhas, que a equipa vê em «Cobranças». Corre depois das rotinas (02:40).
CREATE FUNCTION public.bmg_beta_cobrancas_diario()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_hoje   date := (now() AT TIME ZONE 'Europe/Lisbon')::date;
  o        uuid;
  k        uuid;
  v_ko     uuid;
  v_kt     text;
  v_n      integer := 0;
  v_ok     integer := 0;
  v_falhas integer := 0;
BEGIN
  -- renovações pagas com antecedência: chegou a altura de passar as rotinas
  DELETE FROM public.bmg_beta_cobranca_falhas x WHERE x.tipo = 'renovacao';
  FOR k, v_ko, v_kt IN SELECT c.id, c.organization_id, c.titulo FROM public.bmg_beta_contratos c JOIN public.bmg_beta_negocios n ON n.id = c.negocio_id
             JOIN public.bmg_beta_contratos v ON v.id = n.renova_contrato_id AND v.cliente_id = c.cliente_id
            WHERE c.estado = 'ativo' AND c.deleted_at IS NULL AND c.data_inicio <= v_hoje + 27
              AND (v.data_fim IS NULL OR v.data_fim >= c.data_inicio
                   OR EXISTS (SELECT 1 FROM public.bmg_beta_rotinas r WHERE r.contrato_id = v.id AND r.deleted_at IS NULL AND (r.data_fim IS NULL OR r.data_fim >= least(v.data_fim, c.data_inicio - 1)))) LOOP
    BEGIN
      PERFORM public.bmg_beta_renovacao_seguir(k);
      v_ok := v_ok + 1;
    EXCEPTION WHEN OTHERS THEN
      v_falhas := v_falhas + 1;
      PERFORM public.bmg_beta_cobranca_falhou(v_ko, 'renovacao', k, v_kt, SQLERRM, SQLSTATE);
    END;
  END LOOP;
  -- o contrato antigo acaba no último dia dele
  UPDATE public.bmg_beta_contratos v SET estado = 'terminado'
   WHERE v.estado = 'ativo' AND v.deleted_at IS NULL AND v.data_fim < v_hoje
     AND NOT EXISTS (SELECT 1 FROM public.bmg_beta_rotinas r WHERE r.contrato_id = v.id AND r.deleted_at IS NULL AND (r.data_fim IS NULL OR r.data_fim >= v.data_fim))
     AND EXISTS (SELECT 1 FROM public.bmg_beta_negocios n JOIN public.bmg_beta_contratos c ON c.negocio_id = n.id AND c.estado = 'ativo' WHERE n.renova_contrato_id = v.id);
  FOR o IN SELECT DISTINCT x.organization_id FROM public.bmg_beta_clientes x WHERE x.deleted_at IS NULL AND public.org_modulo_ativo(x.organization_id, 'bmg_crm') LOOP
    BEGIN
      v_n := v_n + public.bmg_beta_cobrancas_gerar_interno(o);
      v_ok := v_ok + 1;
    EXCEPTION WHEN OTHERS THEN
      v_falhas := v_falhas + 1;
      PERFORM public.bmg_beta_cobranca_falhou(o, 'geral', o, NULL, SQLERRM, SQLSTATE);
    END;
  END LOOP;
  -- sem RAISE EXCEPTION: desfazia as falhas que se acabou de escrever
  IF v_falhas > 0 THEN RAISE WARNING 'bmg_beta_cobrancas_diario: % falharam, % correram.', v_falhas, v_ok; END IF;
  RETURN v_n;
END;
$function$;

-- ---------- 8. Permissões ----------
REVOKE ALL ON FUNCTION public.bmg_beta_cobranca_falhou(uuid, text, uuid, text, text, text), public.bmg_beta_fatura_acertar(uuid), public.bmg_beta_trg_contrato_parou_cobrancas(),
  public.bmg_beta_trg_negocio_perdido(), public.bmg_beta_trg_negocio_eventos(), public.bmg_beta_trg_contrato_retoma(), public.bmg_beta_trg_tarefa_cobrar(),
  public.bmg_beta_cobranca_do_pedido(uuid), public.bmg_beta_cobrancas_gerar_interno(uuid), public.bmg_beta_renovacao_seguir(uuid), public.bmg_beta_cobrancas_diario(),
  public.bmg_beta_portal_ver_base(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_beta_cobrancas_atualizar(uuid), public.bmg_beta_cobranca_criar(jsonb), public.bmg_beta_contrato_renovar(uuid),
  public.bmg_beta_fatura_mudar(uuid, text, text), public.bmg_beta_fatura_recebida(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.bmg_beta_fatura_avisar(uuid, text), public.bmg_beta_portal_ver(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.bmg_beta_cobranca_do_pedido(uuid), public.bmg_beta_cobrancas_gerar_interno(uuid), public.bmg_beta_renovacao_seguir(uuid), public.bmg_beta_cobrancas_diario() TO service_role;
GRANT EXECUTE ON FUNCTION public.bmg_beta_cobrancas_atualizar(uuid), public.bmg_beta_cobranca_criar(jsonb), public.bmg_beta_contrato_renovar(uuid),
  public.bmg_beta_fatura_mudar(uuid, text, text), public.bmg_beta_fatura_recebida(uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.bmg_beta_fatura_avisar(uuid, text), public.bmg_beta_portal_ver(text) TO anon, authenticated, service_role;

-- ---------- 9. Ensaio com dados inventados, desfeito no fim ----------
DO $ensaio$
DECLARE
  v_hoje date := (now() AT TIME ZONE 'Europe/Lisbon')::date;
  v_org uuid; v_user uuid; v_cli uuid; v_cli2 uuid; v_ed uuid; v_k uuid; v_k2 uuid; v_k3 uuid; v_neg uuid; v_neg2 uuid; v_p uuid; v_f uuid; v_r uuid; v_ped uuid; v_cod text; v_cod2 text; r jsonb;
  v_ok boolean := false; v_txt text; v_n integer;
BEGIN
  FOR v_org, v_user IN
    SELECT m.organization_id, u.auth_user_id
      FROM public.org_perfil op JOIN public.anew_memberships m ON m.organization_id = op.organization_id AND m.status = 'active' AND m.role_is_client IS NOT TRUE
      JOIN public.anew_users u ON u.id = m.user_id AND u.deleted_at IS NULL AND u.auth_user_id IS NOT NULL AND btrim(u.name) <> ''
     WHERE op.tipo_negocio = 'gestao_fm' AND public.org_modulo_ativo(op.organization_id, 'bmg_crm') LIMIT 50
  LOOP
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    v_ok := public.bmg_beta_pode_editar(v_org);
    EXIT WHEN v_ok;
  END LOOP;
  IF v_ok IS NOT TRUE THEN RAISE EXCEPTION 'E0: não há ninguém que possa editar na BMG Services para o ensaio.'; END IF;
  BEGIN
    INSERT INTO public.bmg_beta_clientes (organization_id, nome) VALUES (v_org, 'ENSAIO COBRANCA') RETURNING id INTO v_cli;
    INSERT INTO public.bmg_beta_clientes (organization_id, nome) VALUES (v_org, 'ENSAIO COBRANCA 2') RETURNING id INTO v_cli2;
    INSERT INTO public.bmg_beta_edificios (organization_id, cliente_id, nome, sigla) VALUES (v_org, v_cli, 'ENSAIO COBRANCA', 'ENSCOB') RETURNING id INTO v_ed;

    -- em papel: não se cobra enquanto ninguém o ligar; depois, um período inteiro e outro pelos dias que tem
    INSERT INTO public.bmg_beta_contratos (organization_id, cliente_id, titulo, estado, data_inicio, data_fim, tem_avenca, valor_avenca, periodicidade_pagamento)
    VALUES (v_org, v_cli, 'ENSAIO COBRANCA', 'ativo', v_hoje - 200, (v_hoje - 40 + interval '1 month')::date + 9, true, 310, 'Mensal') RETURNING id INTO v_k;
    PERFORM public.bmg_beta_cobrancas_atualizar(v_org);
    IF EXISTS (SELECT 1 FROM public.bmg_beta_faturas f WHERE f.contrato_id = v_k) THEN RAISE EXCEPTION 'E1: cobrou um contrato em papel sem ninguém o pedir'; END IF;
    UPDATE public.bmg_beta_contratos SET cobranca_desde = v_hoje - 40, iva_taxa = 6 WHERE id = v_k;
    PERFORM public.bmg_beta_cobrancas_atualizar(v_org);
    SELECT x.erro INTO v_txt FROM public.bmg_beta_cobranca_falhas x WHERE x.alvo = v_k;
    IF v_txt IS NOT NULL THEN RAISE EXCEPTION 'E2a: não se conseguiu cobrar: %', v_txt; END IF;
    SELECT count(*) || ' ' || min(f.valor) || ' ' || max(f.valor) || ' ' || max(f.iva_taxa) || ' ' || (min(f.vencimento) >= v_hoje) INTO v_txt FROM public.bmg_beta_faturas f WHERE f.contrato_id = v_k;
    IF split_part(v_txt, ' ', 1) <> '2' OR split_part(v_txt, ' ', 2)::numeric NOT BETWEEN 90 AND 115 OR split_part(v_txt, ' ', 3)::numeric <> 310 OR split_part(v_txt, ' ', 4)::numeric <> 6 OR split_part(v_txt, ' ', 5) <> 'true' THEN RAISE EXCEPTION 'E2: %', v_txt; END IF;
    PERFORM public.bmg_beta_cobrancas_atualizar(v_org);
    IF (SELECT count(*) FROM public.bmg_beta_faturas f WHERE f.contrato_id = v_k) <> 2 THEN RAISE EXCEPTION 'E3: cobrou duas vezes o mesmo período'; END IF;

    -- o cliente avisa que pagou; outro cliente não pode
    SELECT f.id INTO v_f FROM public.bmg_beta_faturas f WHERE f.contrato_id = v_k ORDER BY f.periodo_inicio LIMIT 1;
    v_cod := public.bmg_beta_portal_link(v_cli);
    v_cod2 := public.bmg_beta_portal_link(v_cli2);
    PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
    IF NOT (public.bmg_beta_portal_ver(v_cod) ? 'como_pagar') THEN RAISE EXCEPTION 'E4: o portal não diz como se paga'; END IF;
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_fatura_avisar(v_f, v_cod2); EXCEPTION WHEN insufficient_privilege THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E5: avisou um pagamento de outro cliente'; END IF;
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_fatura_avisar(v_f); EXCEPTION WHEN insufficient_privilege THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E5b: avisou sem código nem sessão'; END IF;
    PERFORM public.bmg_beta_fatura_avisar(v_f, v_cod);
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_fatura_mudar(v_f, 'anular', 'x'); EXCEPTION WHEN insufficient_privilege THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E6: o cliente anulou uma cobrança'; END IF;
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    IF (SELECT f.pagamento_avisado_em FROM public.bmg_beta_faturas f WHERE f.id = v_f) IS NULL THEN RAISE EXCEPTION 'E7: o aviso não ficou'; END IF;
    PERFORM public.bmg_beta_fatura_recebida(v_f, 'FT 1/1');
    PERFORM public.bmg_beta_fatura_mudar(v_f, 'repor');
    PERFORM public.bmg_beta_fatura_mudar(v_f, 'lembrei');
    PERFORM public.bmg_beta_fatura_mudar(v_f, 'anular', 'Ensaio');
    PERFORM public.bmg_beta_cobrancas_atualizar(v_org);
    IF (SELECT count(*) FROM public.bmg_beta_faturas f WHERE f.contrato_id = v_k AND f.estado = 'preparada') <> 1 THEN RAISE EXCEPTION 'E8: a anulada voltou a nascer'; END IF;
    PERFORM public.bmg_beta_cobranca_criar(jsonb_build_object('cliente_id', v_cli, 'descricao', 'Ensaio à mão', 'valor', 50));

    -- parar anula o que ainda não começou; ao voltar, cobra-se outra vez. E acabar mais cedo acerta o valor
    INSERT INTO public.bmg_beta_contratos (organization_id, cliente_id, titulo, estado, data_inicio, tem_avenca, valor_avenca, periodicidade_pagamento, cobranca_desde)
    VALUES (v_org, v_cli, 'ENSAIO COBRANCA PARAR', 'ativo', v_hoje - 200, true, 100, 'Mensal', v_hoje + 3) RETURNING id INTO v_k3;
    PERFORM public.bmg_beta_cobrancas_atualizar(v_org);
    UPDATE public.bmg_beta_contratos SET estado = 'suspenso' WHERE id = v_k3;
    IF EXISTS (SELECT 1 FROM public.bmg_beta_faturas f WHERE f.contrato_id = v_k3 AND f.estado = 'preparada') OR NOT EXISTS (SELECT 1 FROM public.bmg_beta_faturas f WHERE f.contrato_id = v_k3) THEN RAISE EXCEPTION 'E8a: parou o serviço e continuou a cobrar'; END IF;
    UPDATE public.bmg_beta_contratos SET estado = 'ativo' WHERE id = v_k3;
    PERFORM public.bmg_beta_cobrancas_atualizar(v_org);
    SELECT count(*), min(f.id::text) INTO v_n, v_txt FROM public.bmg_beta_faturas f WHERE f.contrato_id = v_k3 AND f.estado = 'preparada' AND f.periodo_inicio = v_hoje + 3;
    IF v_n <> 1 THEN RAISE EXCEPTION 'E8b: voltou ao serviço e não se cobrou (%)', v_n; END IF;
    PERFORM public.bmg_beta_fatura_avisar(v_txt::uuid);
    UPDATE public.bmg_beta_contratos SET data_fim = v_hoje + 10 WHERE id = v_k3;
    PERFORM public.bmg_beta_fatura_mudar(v_txt::uuid, 'nao_entrou');
    IF NOT EXISTS (SELECT 1 FROM public.bmg_beta_faturas f WHERE f.id = v_txt::uuid AND f.estado = 'preparada' AND f.periodo_fim = v_hoje + 10 AND f.valor BETWEEN 25 AND 29) THEN RAISE EXCEPTION 'E8c: o valor não se acertou pelo fim do contrato'; END IF;

    -- renovar: o negócio nasce no orçamento, e com o contrato novo pago as rotinas passam para ele
    INSERT INTO public.bmg_beta_rotinas (organization_id, contrato_id, edificio_id, servico, nome, frequencia, hora_inicio, duracao_min, data_inicio)
    VALUES (v_org, v_k, v_ed, 'limpeza', 'ENSAIO COBRANCA', 'diaria', '03:00', 60, v_hoje - 10) RETURNING id INTO v_r;
    INSERT INTO public.bmg_beta_ativos (organization_id, edificio_id, nome, tipo, area_m2) VALUES (v_org, v_ed, 'ENSAIO SALA', 'espaco', 20);
    v_neg := public.bmg_beta_contrato_renovar(v_k);
    IF (SELECT n.edificio_id FROM public.bmg_beta_negocios n WHERE n.id = v_neg) IS DISTINCT FROM v_ed THEN RAISE EXCEPTION 'E9a: a renovação não sabe de que edifício é'; END IF;
    IF public.bmg_beta_contrato_renovar(v_k) <> v_neg THEN RAISE EXCEPTION 'E9: abriu duas renovações'; END IF;
    v_p := public.bmg_beta_proposta_enviar(v_neg, NULL, NULL, jsonb_build_object('linhas', jsonb_build_array(jsonb_build_object('servico', 'limpeza', 'descricao', '', 'valor', 330)),
      'periodicidade', 'Mensal', 'condicoes', 'Ensaio', 'data_inicio', v_hoje + 5));
    v_cod := public.bmg_beta_proposta_link(v_p);
    PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
    PERFORM public.bmg_beta_percurso_agir('aceitar', v_cod, v_p, 'Cliente');
    r := public.bmg_beta_percurso_agir('assinar', v_cod, v_p, 'Cliente de Ensaio');
    v_k2 := (r #>> '{contrato,id}')::uuid;
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    v_f := public.bmg_beta_contrato_assinar(v_k2);
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_fatura_mudar(v_f, 'anular', 'x'); EXCEPTION WHEN check_violation THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E10: anulou o primeiro pagamento de um contrato por começar'; END IF;
    PERFORM public.bmg_beta_fatura_recebida(v_f);
    IF (SELECT x.contrato_id FROM public.bmg_beta_rotinas x WHERE x.id = v_r) <> v_k2 THEN RAISE EXCEPTION 'E11: a rotina não passou para o contrato novo'; END IF;
    IF (SELECT x.data_fim FROM public.bmg_beta_contratos x WHERE x.id = v_k) > v_hoje + 4 THEN RAISE EXCEPTION 'E12: os dois contratos sobrepõem-se'; END IF;
    SELECT count(*) INTO v_n FROM public.bmg_beta_tarefas t WHERE t.rotina_id = v_r AND t.deleted_at IS NULL GROUP BY (t.inicio_previsto AT TIME ZONE 'Europe/Lisbon')::date ORDER BY 1 DESC LIMIT 1;
    IF EXISTS (SELECT 1 FROM public.bmg_beta_faturas f WHERE f.contrato_id = v_k AND f.estado = 'preparada' AND f.periodo_fim > v_hoje + 4) THEN RAISE EXCEPTION 'E12b: cobrou os mesmos dias duas vezes'; END IF;
    IF v_n IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'E13: há dias com % tarefas da mesma rotina', v_n; END IF;
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_fatura_mudar(v_f, 'repor'); EXCEPTION WHEN check_violation THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E14: desfez o pagamento com que o contrato começou'; END IF;

    -- um trabalho extra aceite: entra nas cobranças quando fica feito
    INSERT INTO public.bmg_beta_pedidos (organization_id, cliente_id, edificio_id, tipo, servico, titulo, estado, valor_proposto, destino)
    VALUES (v_org, v_cli, v_ed, 'servico_pontual', 'limpeza', 'ENSAIO EXTRA', 'aceite', 120, 'fatura') RETURNING id INTO v_ped;
    v_f := public.bmg_beta_pedido_criar_tarefa(v_ped, now() + interval '1 day', 60);
    IF EXISTS (SELECT 1 FROM public.bmg_beta_faturas f WHERE f.pedido_id = v_ped) THEN RAISE EXCEPTION 'E15: cobrou o extra antes de estar feito'; END IF;
    SELECT p.id INTO v_r FROM public.pessoas p CROSS JOIN LATERAL public.bmg_beta_tecnico_da_mae(v_org, p.id) x LIMIT 1;
    IF v_r IS NULL THEN
      RAISE NOTICE 'O ensaio do trabalho extra foi saltado: não há técnicos nas subempresas.';
    ELSE
      UPDATE public.bmg_beta_tarefas SET estado = 'concluida', tecnico_pessoa_id = v_r, checkin_em = now(), checkout_em = now() WHERE id = v_f;
      IF (SELECT f.total FROM public.bmg_beta_faturas f WHERE f.pedido_id = v_ped) IS DISTINCT FROM 147.60 THEN RAISE EXCEPTION 'E16: o extra não ficou por cobrar'; END IF;
    END IF;

    -- perder e voltar a abrir fica no histórico
    INSERT INTO public.bmg_beta_negocios (organization_id, titulo) VALUES (v_org, 'ENSAIO COBRANCA') RETURNING id INTO v_neg2;
    UPDATE public.bmg_beta_negocios SET chamadas = 1, ultima_chamada = 'atendeu', fase = 'perdido', perdido_motivo = 'preco' WHERE id = v_neg2;
    IF (SELECT n.perdido_em FROM public.bmg_beta_negocios n WHERE n.id = v_neg2) IS NULL THEN RAISE EXCEPTION 'E17: não ficou quando se perdeu'; END IF;
    UPDATE public.bmg_beta_negocios SET fase = 'lead' WHERE id = v_neg2;
    SELECT string_agg(e.tipo, ' ' ORDER BY e.tipo) || ' ' || coalesce((SELECT n.perdido_motivo FROM public.bmg_beta_negocios n WHERE n.id = v_neg2), '-') INTO v_txt FROM public.bmg_beta_negocio_eventos e WHERE e.negocio_id = v_neg2;
    IF v_txt IS DISTINCT FROM 'chamada perdido reaberto -' THEN RAISE EXCEPTION 'E18: %', v_txt; END IF;
    RAISE EXCEPTION 'ENSAIO_OK';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'ENSAIO_OK' THEN RAISE; END IF;
  END;
  PERFORM set_config('request.jwt.claims', '', true);
  IF EXISTS (SELECT 1 FROM public.bmg_beta_clientes WHERE nome LIKE 'ENSAIO COBRANCA%') THEN RAISE EXCEPTION 'E19: o ensaio deixou dados'; END IF;
END;
$ensaio$;

SELECT cron.schedule('bmg-beta-cobrancas', '10 3 * * *', $cron$SELECT public.bmg_beta_cobrancas_diario()$cron$);

DO $verificar$
BEGIN
  IF has_table_privilege('anon', 'public.bmg_beta_cobranca_falhas', 'SELECT') OR has_table_privilege('authenticated', 'public.bmg_beta_cobranca_falhas', 'INSERT')
     OR has_function_privilege('authenticated', 'public.bmg_beta_cobranca_falhou(uuid,text,uuid,text,text,text)', 'EXECUTE') OR has_function_privilege('authenticated', 'public.bmg_beta_fatura_acertar(uuid)', 'EXECUTE')
     OR has_table_privilege('anon', 'public.bmg_beta_negocio_eventos', 'SELECT') OR has_table_privilege('authenticated', 'public.bmg_beta_negocio_eventos', 'INSERT')
     OR has_table_privilege('authenticated', 'public.bmg_beta_faturas', 'UPDATE') OR has_table_privilege('authenticated', 'public.bmg_beta_faturas', 'INSERT')
     OR has_function_privilege('anon', 'public.bmg_beta_portal_ver_base(text)', 'EXECUTE') OR has_function_privilege('authenticated', 'public.bmg_beta_portal_ver_base(text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_beta_cobrancas_gerar_interno(uuid)', 'EXECUTE') OR has_function_privilege('authenticated', 'public.bmg_beta_cobrancas_diario()', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_beta_renovacao_seguir(uuid)', 'EXECUTE') OR has_function_privilege('authenticated', 'public.bmg_beta_cobranca_do_pedido(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_beta_fatura_mudar(uuid,text,text)', 'EXECUTE') OR has_function_privilege('anon', 'public.bmg_beta_fatura_recebida(uuid,text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_beta_cobranca_criar(jsonb)', 'EXECUTE') OR has_function_privilege('anon', 'public.bmg_beta_contrato_renovar(uuid)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_beta_cobrancas_atualizar(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('anon', 'public.bmg_beta_fatura_avisar(uuid,text)', 'EXECUTE') OR NOT has_function_privilege('anon', 'public.bmg_beta_portal_ver(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V1: as permissões não ficaram como deviam.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'bmg-beta-cobrancas') THEN
    RAISE EXCEPTION 'V2: a tarefa da noite não ficou marcada.';
  END IF;
END;
$verificar$;

NOTIFY pgrst, 'reload schema';
COMMIT;
