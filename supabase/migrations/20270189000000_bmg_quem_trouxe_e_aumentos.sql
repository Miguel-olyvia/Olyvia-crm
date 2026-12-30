-- ==============================================================================
-- 20270189000000 — BMG Beta: quem trouxe, e aumentos de avença (30/12/2026)
-- ==============================================================================
-- Pedido: dizer na lead quem trouxe o cliente (opcional), e o mesmo para os aumentos de avença e os serviços novos de quem já é cliente.
-- 1. bmg_beta_aumentos: a avença de um contrato muda a partir de um dia. Até esse dia cobra-se o valor antigo; a partir dele, o novo.
-- 2. bmg_beta_indicacoes ganha o tipo «aumento» e a origem: «colega» (indicou nos Prémios) ou «equipa» (escreveu-se na lead ou no contrato).
-- 3. Os prémios contam: cliente novo e serviço novo pela mensalidade; renovação e aumento só pelo que se paga a mais.
-- O que escreve quem não gere os prémios fica à espera de quem os gere: ninguém dá um prémio a si próprio.
-- Não apaga nem altera dados.
-- SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_beta_indicacoes') IS NULL THEN RAISE EXCEPTION 'G1: falta correr primeiro o «BMG 55» (os prémios).'; END IF;
  IF to_regprocedure('public.bmg_beta_cobrancas_gerar_interno(uuid)') IS NULL THEN RAISE EXCEPTION 'G2: falta correr primeiro o «BMG 11» (as cobranças).'; END IF;
  IF to_regclass('public.bmg_beta_aumentos') IS NOT NULL THEN RAISE EXCEPTION 'G3: esta migração já correu.'; END IF;
END;
$guardas$;

-- ---------- 1. Tabelas ----------
/* De quantos em quantos meses se paga; vazio se não se sabe. */
CREATE FUNCTION public.bmg_beta_meses_pagamento(p_periodicidade text)
RETURNS integer LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$ SELECT CASE lower(btrim(coalesce(p_periodicidade, ''))) WHEN 'mensal' THEN 1 WHEN 'trimestral' THEN 3 WHEN 'semestral' THEN 6 WHEN 'anual' THEN 12 END $function$;

CREATE TABLE public.bmg_beta_aumentos (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.anew_organizations (id) ON DELETE CASCADE,
  contrato_id     uuid NOT NULL,
  cliente_id      uuid NOT NULL REFERENCES public.bmg_beta_clientes (id) ON DELETE CASCADE,
  valor_antes     numeric(12, 2) NOT NULL CHECK (valor_antes >= 0),
  valor_depois    numeric(12, 2) NOT NULL CHECK (valor_depois > 0),
  meses           integer NULL,  -- de quantos em quantos meses se pagava quando se marcou
  desde           date NOT NULL,
  nota            text NULL CHECK (length(nota) <= 1000),
  aplicado_em     timestamptz NULL,
  criado_por      uuid NULL REFERENCES public.anew_users (id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bmg_beta_aumentos_muda CHECK (valor_antes <> valor_depois),
  CONSTRAINT bmg_beta_aumentos_contrato_fkey FOREIGN KEY (contrato_id, organization_id) REFERENCES public.bmg_beta_contratos (id, organization_id) ON DELETE CASCADE
);
-- uma mudança marcada de cada vez
CREATE UNIQUE INDEX bmg_beta_aumentos_marcado_idx ON public.bmg_beta_aumentos (contrato_id) WHERE aplicado_em IS NULL;
CREATE INDEX bmg_beta_aumentos_contrato_idx ON public.bmg_beta_aumentos (contrato_id, desde);
CREATE INDEX bmg_beta_aumentos_org_idx ON public.bmg_beta_aumentos (organization_id);
CREATE INDEX bmg_beta_aumentos_cliente_idx ON public.bmg_beta_aumentos (cliente_id);
ALTER TABLE public.bmg_beta_aumentos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bmg_beta_aumentos FROM PUBLIC, anon, authenticated;
COMMENT ON TABLE public.bmg_beta_aumentos IS 'BMG Beta: mudanças ao valor da avença de um contrato, com o dia em que passam a valer. Só pelas funções.';

ALTER TABLE public.bmg_beta_indicacoes
  ADD COLUMN origem     text NOT NULL DEFAULT 'colega' CHECK (origem IN ('colega', 'equipa')),
  ADD COLUMN aumento_id uuid NULL REFERENCES public.bmg_beta_aumentos (id) ON DELETE CASCADE,
  DROP CONSTRAINT bmg_beta_indicacoes_tipo_check,
  DROP CONSTRAINT bmg_beta_indicacoes_contacto,
  ADD CONSTRAINT bmg_beta_indicacoes_tipo_check CHECK (tipo IN ('pessoa', 'cliente', 'aumento') AND ((tipo = 'aumento') = (aumento_id IS NOT NULL)) AND (tipo <> 'aumento' OR negocio_id IS NULL)),
  -- uma pessoa ou um cliente indicado traz contacto; o que a equipa escreve já está na ficha
  ADD CONSTRAINT bmg_beta_indicacoes_contacto CHECK (origem = 'equipa' OR telefone IS NOT NULL OR email IS NOT NULL);
CREATE UNIQUE INDEX bmg_beta_indicacoes_aumento_idx ON public.bmg_beta_indicacoes (aumento_id) WHERE aumento_id IS NOT NULL;

-- ---------- 2. As contas dos prémios ----------
/* Como corria, mais os aumentos, as renovações (só a diferença) e o que ainda está por confirmar. */
CREATE OR REPLACE FUNCTION public.bmg_beta_premios_linhas(p_mae uuid, p_quem uuid)
RETURNS TABLE (indicacao_id uuid, marco text, numero integer, quando date, valor numeric, estado text, pago_em date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  WITH hoje AS (SELECT (now() AT TIME ZONE 'Europe/Lisbon')::date AS d),
  regras AS (SELECT r.cliente_pct FROM public.bmg_beta_premios_regras_de(p_mae) r),
  i AS (SELECT x.* FROM public.bmg_beta_indicacoes x WHERE x.organization_id = p_mae AND (p_quem IS NULL OR x.quem_pessoa_id = p_quem)),
  -- quem entrou: o primeiro dia de contrato, e o dia em que ficou assinado
  gente AS (
    SELECT i.id, i.pessoa_id, i.recusada_em, i.valor_entrada, i.valor_6m, i.valor_12m, p.data_saida, ini.d AS inicio, ass.d AS assinado
      FROM i
      LEFT JOIN public.pessoas p ON p.id = i.pessoa_id AND p.deleted_at IS NULL
      LEFT JOIN LATERAL (SELECT min(v.data_inicio) AS d FROM public.pessoas_vinculos v WHERE v.pessoa_id = p.id AND v.deleted_at IS NULL) ini ON true
      LEFT JOIN LATERAL (SELECT (min(d.assinado_em) AT TIME ZONE 'Europe/Lisbon')::date AS d FROM public.pessoas_documentos d
                          WHERE d.pessoa_id = p.id AND d.tipo = 'contrato' AND d.estado IN ('assinado', 'entregue') AND d.assinado_em IS NOT NULL AND d.deleted_at IS NULL) ass ON true
     WHERE i.tipo = 'pessoa'),
  de_pessoa AS (
    SELECT g.id, m.marco, 1 AS numero, m.valor,
           CASE m.marco WHEN 'entrada' THEN CASE WHEN g.assinado IS NOT NULL THEN greatest(g.inicio, g.assinado) END
                        ELSE (g.inicio + make_interval(months => m.meses))::date END AS quando,
           g.recusada_em, g.pessoa_id, g.inicio, g.assinado, g.data_saida
      FROM gente g CROSS JOIN LATERAL (VALUES ('entrada', 0, g.valor_entrada), ('6m', 6, g.valor_6m), ('12m', 12, g.valor_12m)) m(marco, meses, valor)
     WHERE m.valor > 0),
  linhas_pessoa AS (
    SELECT x.id, x.marco, x.numero, x.quando, x.valor,
           CASE WHEN x.recusada_em IS NOT NULL OR x.data_saida < x.quando THEN 'perdido'
                -- já não tem nenhum contrato por cumprir: o que faltava não chega a acontecer
                WHEN x.inicio IS NOT NULL AND x.quando > h.d AND NOT EXISTS (SELECT 1 FROM public.pessoas_vinculos v WHERE v.pessoa_id = x.pessoa_id AND v.deleted_at IS NULL AND (v.data_fim IS NULL OR v.data_fim >= h.d)) THEN 'perdido'
                WHEN x.assinado IS NULL OR x.quando IS NULL OR x.quando > h.d THEN 'previsto'
                -- nesse dia tinha de estar com contrato: quem não foi renovado não conta
                WHEN EXISTS (SELECT 1 FROM public.pessoas_vinculos v WHERE v.pessoa_id = x.pessoa_id AND v.deleted_at IS NULL AND v.data_inicio <= x.quando AND (v.data_fim IS NULL OR v.data_fim >= x.quando)) THEN 'ganho'
                ELSE 'perdido' END AS estado
      FROM de_pessoa x CROSS JOIN hoje h),
  casa AS (
    SELECT i.id, i.recusada_em, i.por_confirmar IS NOT NULL AS espera, coalesce(i.pct, r.cliente_pct) AS pct, coalesce(i.meses, 1) AS meses, n.fase, k.id AS contrato, k.data_inicio, k.data_fim, k.estado AS contrato_estado,
           -- numa renovação só conta o que se paga a mais; e um aumento que veio depois é de quem o conseguiu
           -- (se depois desceu, conta o que se paga agora)
           coalesce(round(least(au.valor_antes / au.meses, k.valor_avenca / CASE lower(btrim(coalesce(k.periodicidade_pagamento, ''))) WHEN 'mensal' THEN 1 WHEN 'trimestral' THEN 3 WHEN 'semestral' THEN 6 WHEN 'anual' THEN 12 END), 2), n.valor_mensal)
             - CASE WHEN n.renova_contrato_id IS NULL THEN 0 ELSE coalesce(round(v.valor_avenca / CASE lower(btrim(coalesce(v.periodicidade_pagamento, ''))) WHEN 'mensal' THEN 1 WHEN 'trimestral' THEN 3 WHEN 'semestral' THEN 6 WHEN 'anual' THEN 12 END, 2), 0) END AS mes
      FROM i CROSS JOIN regras r
      JOIN public.bmg_beta_negocios n ON n.id = i.negocio_id AND n.deleted_at IS NULL
      LEFT JOIN LATERAL (SELECT c.* FROM public.bmg_beta_contratos c WHERE c.negocio_id = n.id AND c.deleted_at IS NULL AND c.tem_avenca AND c.estado <> 'rascunho'
                          ORDER BY (c.estado = 'ativo') DESC, c.data_inicio, c.id LIMIT 1) k ON true
      LEFT JOIN public.bmg_beta_contratos v ON v.id = n.renova_contrato_id
      LEFT JOIN LATERAL (SELECT a.valor_antes, a.meses FROM public.bmg_beta_aumentos a WHERE a.contrato_id = k.id AND a.aplicado_em IS NOT NULL ORDER BY a.desde, a.created_at LIMIT 1) au ON true
     WHERE i.tipo = 'cliente'
    UNION ALL
    -- um aumento: a parte que se paga a mais, desde o dia em que vale
    SELECT i.id, i.recusada_em, i.por_confirmar IS NOT NULL, coalesce(i.pct, r.cliente_pct), coalesce(i.meses, 1), CASE WHEN a.aplicado_em IS NOT NULL THEN 'em_servico' ELSE 'contrato' END,
           -- nunca antes de se ter escrito: uma data antiga não dá meses já ganhos
           k.id, greatest(a.desde, (a.created_at AT TIME ZONE 'Europe/Lisbon')::date), k.data_fim, k.estado,
           round(greatest(CASE WHEN a.aplicado_em IS NOT NULL AND a.meses = CASE lower(btrim(coalesce(k.periodicidade_pagamento, ''))) WHEN 'mensal' THEN 1 WHEN 'trimestral' THEN 3 WHEN 'semestral' THEN 6 WHEN 'anual' THEN 12 END THEN least(a.valor_depois, k.valor_avenca) ELSE a.valor_depois END - a.valor_antes, 0) / a.meses, 2)
      FROM i CROSS JOIN regras r
      JOIN public.bmg_beta_aumentos a ON a.id = i.aumento_id
      JOIN public.bmg_beta_contratos k ON k.id = a.contrato_id AND k.deleted_at IS NULL
     WHERE i.tipo = 'aumento'),
  linhas_cliente AS (
    SELECT c.id, 'cliente'::text AS marco, g.n AS numero, (c.data_inicio + make_interval(months => g.n - 1))::date AS quando, round(c.mes * c.pct / 100, 2) AS valor,
           CASE WHEN c.recusada_em IS NOT NULL OR c.fase = 'perdido' OR c.data_fim < (c.data_inicio + make_interval(months => g.n - 1))::date THEN 'perdido'
                WHEN c.espera THEN 'previsto'
                WHEN c.fase = 'em_servico' AND c.contrato_estado IN ('ativo', 'terminado') AND (c.data_inicio + make_interval(months => g.n - 1))::date <= h.d
                     -- um contrato terminado sem data de fim não se sabe até quando correu: só conta o 1.º mês
                     AND (c.contrato_estado = 'ativo' OR c.data_fim IS NOT NULL OR g.n = 1) THEN 'ganho'
                WHEN c.contrato_estado = 'terminado' THEN 'perdido'
                ELSE 'previsto' END AS estado
      FROM casa c CROSS JOIN hoje h CROSS JOIN LATERAL generate_series(1, c.meses) g(n)
     WHERE c.pct IS NOT NULL AND c.mes > 0),
  todas AS (SELECT * FROM linhas_pessoa UNION ALL SELECT * FROM linhas_cliente)
  -- o que se pagou manda: fica com o valor e o dia em que se pagou, mesmo que o contrato mude depois
  SELECT coalesce(t.id, p.indicacao_id), coalesce(t.marco, p.marco), coalesce(t.numero, p.numero), t.quando, coalesce(p.valor, t.valor),
         CASE WHEN p.id IS NOT NULL THEN 'pago' ELSE t.estado END, p.pago_em
    FROM todas t
    FULL JOIN (SELECT q.* FROM public.bmg_beta_premios_pagos q JOIN i ON i.id = q.indicacao_id WHERE q.anulado_em IS NULL) p
      ON p.indicacao_id = t.id AND p.marco = t.marco AND p.numero = t.numero
   WHERE p.id IS NOT NULL OR t.valor > 0
$function$;

CREATE OR REPLACE FUNCTION public.bmg_beta_premios_json(p_mae uuid, p_quem uuid, p_tudo boolean)
RETURNS json LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  WITH l AS (SELECT x.indicacao_id, json_agg(json_build_object('marco', x.marco, 'numero', x.numero, 'quando', x.quando, 'valor', x.valor, 'estado', x.estado, 'pago_em', x.pago_em)
                    ORDER BY array_position(ARRAY['entrada', '6m', '12m', 'cliente'], x.marco), x.numero) AS linhas
               FROM public.bmg_beta_premios_linhas(p_mae, p_quem) x GROUP BY 1)
  SELECT coalesce(json_agg((jsonb_build_object(
           'id', i.id, 'tipo', CASE WHEN i.tipo = 'aumento' THEN 'cliente' ELSE i.tipo END,
           'que', CASE WHEN i.tipo = 'pessoa' THEN NULL WHEN i.tipo = 'aumento' THEN 'aumento' WHEN n.renova_contrato_id IS NOT NULL THEN 'renovacao'
                       WHEN EXISTS (SELECT 1 FROM public.bmg_beta_contratos z WHERE z.cliente_id = n.cliente_id AND z.negocio_id IS DISTINCT FROM n.id AND z.deleted_at IS NULL AND z.estado <> 'rascunho'
                                       AND z.data_inicio < (i.created_at AT TIME ZONE 'Europe/Lisbon')::date) THEN 'servico' ELSE 'novo' END,
           'nome', i.nome, 'empresa', i.empresa, 'servicos', i.servicos, 'criada_em', i.created_at,
           'por_confirmar', i.por_confirmar IS NOT NULL, 'recusada', i.recusada_em IS NOT NULL, 'motivo', i.recusa_motivo,
           'pct', CASE WHEN i.tipo <> 'pessoa' THEN coalesce(i.pct, (public.bmg_beta_premios_regras_de(p_mae)).cliente_pct) END, 'meses', i.meses,
           'entrou', p.id IS NOT NULL, 'saiu', p.data_saida IS NOT NULL AND p.data_saida < current_date,
           'assinou', p.id IS NOT NULL AND EXISTS (SELECT 1 FROM public.pessoas_documentos d WHERE d.pessoa_id = p.id AND d.tipo = 'contrato' AND d.estado IN ('assinado', 'entregue') AND d.assinado_em IS NOT NULL AND d.deleted_at IS NULL),
           'fase', CASE WHEN i.tipo = 'aumento' THEN CASE WHEN a.aplicado_em IS NOT NULL THEN 'em_servico' ELSE 'contrato' END ELSE n.fase END, 'linhas', coalesce(l.linhas, '[]'::json))
         || CASE WHEN p_tudo THEN jsonb_build_object(
           'quem_id', q.id, 'quem', q.nome_completo, 'quem_empresa', o.name, 'telefone', i.telefone, 'email', i.email, 'nota', i.nota, 'pista', i.por_confirmar,
           'pessoa_id', p.id, 'pessoa_nome', p.nome_completo, 'negocio_id', n.id, 'negocio', n.titulo, 'pela_equipa', i.origem = 'equipa',
           'aumento', CASE WHEN a.id IS NOT NULL THEN jsonb_build_object('cliente_id', a.cliente_id, 'antes', a.valor_antes, 'depois', a.valor_depois, 'desde', a.desde) END,
           'fichas', CASE WHEN i.tipo = 'pessoa' AND p.id IS NULL AND i.recusada_em IS NULL THEN (
              SELECT coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'nome', f.nome_completo, 'empresa', fo.name) ORDER BY f.created_at DESC), '[]'::jsonb)
                FROM public.pessoas f JOIN public.anew_organizations fo ON fo.id = f.organization_id
               WHERE f.organization_id = ANY ((SELECT e.empresas FROM public.bmg_beta_ponto_empresas(p_mae) e)::uuid[]) AND f.deleted_at IS NULL AND f.id <> i.quem_pessoa_id
                 AND NOT EXISTS (SELECT 1 FROM public.bmg_beta_indicacoes z WHERE z.pessoa_id = f.id)
                 AND (public.bmg_beta_telefone_chave(f.telefone_trabalho) = public.bmg_beta_telefone_chave(i.telefone)
                      OR lower(btrim(i.email)) IN (lower(btrim(f.email_pessoal)), lower(btrim(f.email_trabalho))) OR lower(btrim(f.nome_completo)) = lower(btrim(i.nome)))) END,
           'negocios', CASE WHEN i.tipo = 'cliente' AND n.id IS NULL AND i.recusada_em IS NULL THEN (
              SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'nome', x.titulo, 'fase', x.fase) ORDER BY x.updated_at DESC), '[]'::jsonb)
                FROM public.bmg_beta_negocios x
               WHERE x.organization_id = p_mae AND x.deleted_at IS NULL AND x.renova_contrato_id IS NULL
                 AND NOT EXISTS (SELECT 1 FROM public.bmg_beta_indicacoes z WHERE z.negocio_id = x.id)
                 AND (public.bmg_beta_telefone_chave(x.contacto_telefone) = public.bmg_beta_telefone_chave(i.telefone) OR lower(btrim(x.contacto_email)) = lower(btrim(i.email)) OR lower(btrim(x.titulo)) = lower(btrim(i.empresa)))) END)
            ELSE '{}'::jsonb END) ORDER BY i.created_at DESC, i.id), '[]'::json)
    FROM public.bmg_beta_indicacoes i
    JOIN public.pessoas q ON q.id = i.quem_pessoa_id
    JOIN public.anew_organizations o ON o.id = q.organization_id
    LEFT JOIN public.pessoas p ON p.id = i.pessoa_id AND p.deleted_at IS NULL
    LEFT JOIN public.bmg_beta_negocios n ON n.id = i.negocio_id AND n.deleted_at IS NULL
    LEFT JOIN public.bmg_beta_aumentos a ON a.id = i.aumento_id
    LEFT JOIN l ON l.indicacao_id = i.id
   WHERE i.organization_id = p_mae AND (p_quem IS NULL OR i.quem_pessoa_id = p_quem)
$function$;

CREATE OR REPLACE FUNCTION public.bmg_beta_premios_regras_gravar(p_org uuid, p_dados jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_mae uuid := public.bmg_beta_premios_exigir(p_org);
  v_pct numeric := nullif(p_dados ->> 'cliente_pct', '')::numeric;
BEGIN
  INSERT INTO public.bmg_beta_premios_regras AS r (organization_id, ativo, pessoa_entrada, pessoa_6m, pessoa_12m, cliente_pct, cliente_meses, updated_by)
  VALUES (v_mae, (p_dados ->> 'ativo')::boolean, (p_dados ->> 'pessoa_entrada')::numeric, (p_dados ->> 'pessoa_6m')::numeric, (p_dados ->> 'pessoa_12m')::numeric, v_pct, (p_dados ->> 'cliente_meses')::integer, public.bmg_beta_premios_utilizador())
  ON CONFLICT (organization_id) DO UPDATE SET ativo = EXCLUDED.ativo, pessoa_entrada = EXCLUDED.pessoa_entrada, pessoa_6m = EXCLUDED.pessoa_6m, pessoa_12m = EXCLUDED.pessoa_12m,
    cliente_pct = EXCLUDED.cliente_pct, cliente_meses = EXCLUDED.cliente_meses, updated_by = EXCLUDED.updated_by, updated_at = now();
  -- quem indicou antes de haver percentagem fica com a primeira que se definir
  IF v_pct IS NOT NULL THEN
    UPDATE public.bmg_beta_indicacoes SET pct = v_pct, meses = (p_dados ->> 'cliente_meses')::integer WHERE organization_id = v_mae AND tipo <> 'pessoa' AND pct IS NULL;
  END IF;
EXCEPTION
  WHEN check_violation OR not_null_violation OR invalid_text_representation OR numeric_value_out_of_range THEN
    RAISE EXCEPTION 'BMS625: há um valor que não está certo. Vê os números e tenta outra vez.' USING ERRCODE = '23514';
END;
$function$;

-- ---------- 3. A avença muda ----------
/* Uma cobrança leva o preço do primeiro dia do período dela, mesmo que se faça uns dias antes ou depois de a avença mudar. */
CREATE FUNCTION public.bmg_beta_trg_fatura_valor()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_agora numeric;
  v_certo numeric;
  v_meses integer;
BEGIN
  SELECT k.valor_avenca, public.bmg_beta_meses_pagamento(k.periodicidade_pagamento) INTO v_agora, v_meses FROM public.bmg_beta_contratos k WHERE k.id = NEW.contrato_id;
  IF coalesce(v_agora, 0) <= 0 THEN RETURN NEW; END IF;
  -- já está marcada e vale nesse dia, ou já vale mas esse dia é anterior
  SELECT a.valor_depois INTO v_certo FROM public.bmg_beta_aumentos a WHERE a.contrato_id = NEW.contrato_id AND a.aplicado_em IS NULL AND a.desde <= NEW.periodo_inicio;
  IF NOT FOUND THEN
    SELECT a.valor_antes INTO v_certo FROM public.bmg_beta_aumentos a WHERE a.contrato_id = NEW.contrato_id AND a.aplicado_em IS NOT NULL AND a.desde > NEW.periodo_inicio AND a.meses IS NOT DISTINCT FROM v_meses ORDER BY a.desde, a.created_at LIMIT 1;
  END IF;
  IF v_certo > 0 AND v_certo <> v_agora THEN
    NEW.valor := CASE WHEN NEW.valor = v_agora THEN v_certo ELSE round(NEW.valor * v_certo / v_agora, 2) END;
  END IF;
  RETURN NEW;
END;
$function$;
/* Com uma mudança marcada, o valor e a periodicidade não se mexem à mão: ao chegar o dia, a mudança apagava o que se escreveu. */
CREATE FUNCTION public.bmg_beta_trg_contrato_avenca_marcada()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF EXISTS (SELECT 1 FROM public.bmg_beta_aumentos a WHERE a.contrato_id = NEW.id AND a.aplicado_em IS NULL) THEN
    RAISE EXCEPTION 'BMS646: há uma mudança da avença marcada. Tira-a primeiro, no cartão do contrato.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER bmg_beta_contratos_avenca_marcada BEFORE UPDATE OF valor_avenca, periodicidade_pagamento, tem_avenca ON public.bmg_beta_contratos FOR EACH ROW
  WHEN (NEW.valor_avenca IS DISTINCT FROM OLD.valor_avenca OR NEW.periodicidade_pagamento IS DISTINCT FROM OLD.periodicidade_pagamento OR NEW.tem_avenca IS DISTINCT FROM OLD.tem_avenca)
  EXECUTE FUNCTION public.bmg_beta_trg_contrato_avenca_marcada();
CREATE TRIGGER bmg_beta_faturas_valor BEFORE INSERT ON public.bmg_beta_faturas FOR EACH ROW WHEN (NEW.contrato_id IS NOT NULL AND NEW.periodo_inicio IS NOT NULL)
  EXECUTE FUNCTION public.bmg_beta_trg_fatura_valor();

/* Chegou o dia: o contrato (e o cartão do Pipeline) passam ao valor novo. */
CREATE FUNCTION public.bmg_beta_aumentos_aplicar(p_org uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  a   record;
  v_n integer := 0;
BEGIN
  FOR a IN
    SELECT x.id, x.contrato_id, x.valor_depois, k.titulo, k.negocio_id,
           round(x.valor_depois / public.bmg_beta_meses_pagamento(k.periodicidade_pagamento), 2) AS mes
      FROM public.bmg_beta_aumentos x JOIN public.bmg_beta_contratos k ON k.id = x.contrato_id
     WHERE x.organization_id = p_org AND x.aplicado_em IS NULL AND x.desde <= (now() AT TIME ZONE 'Europe/Lisbon')::date
       AND k.deleted_at IS NULL AND k.estado IN ('ativo', 'suspenso')
       AND (k.data_fim IS NULL OR x.desde <= k.data_fim)  -- depois do fim, manda o contrato que o renovou
     ORDER BY x.id FOR UPDATE OF x
  LOOP
    BEGIN
      -- primeiro deixa de estar marcada, senão o contrato não deixava mudar o valor
      UPDATE public.bmg_beta_aumentos SET aplicado_em = now() WHERE id = a.id;
      UPDATE public.bmg_beta_contratos SET valor_avenca = a.valor_depois WHERE id = a.contrato_id;
      IF a.mes IS NOT NULL THEN UPDATE public.bmg_beta_negocios SET valor_mensal = a.mes WHERE id = a.negocio_id; END IF;
      v_n := v_n + 1;
    EXCEPTION WHEN OTHERS THEN
      PERFORM public.bmg_beta_cobranca_falhou(p_org, 'contrato', a.contrato_id, a.titulo, SQLERRM, SQLSTATE);
    END;
  END LOOP;
  RETURN v_n;
END;
$function$;

-- As cobranças continuam a ser feitas pela mesma função; a seguir a elas, passam a valer as avenças novas.
ALTER FUNCTION public.bmg_beta_cobrancas_gerar_interno(uuid) RENAME TO bmg_beta_cobrancas_gerar_base;
CREATE FUNCTION public.bmg_beta_cobrancas_gerar_interno(p_org uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_n integer := public.bmg_beta_cobrancas_gerar_base(p_org);
BEGIN
  PERFORM public.bmg_beta_aumentos_aplicar(p_org);
  RETURN v_n;
END;
$function$;

-- ---------- 4. Quem trouxe ----------
/* Quem escreve na BMG Services. Devolve a empresa-mãe. */
CREATE FUNCTION public.bmg_beta_trouxe_exigir(p_org uuid)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_mae uuid := public.bmg_beta_premios_mae(p_org);
BEGIN
  IF v_mae IS NULL OR NOT coalesce(public.bmg_beta_pode_editar(v_mae), false) THEN
    RAISE EXCEPTION 'BMS104: só quem trata dos clientes na BMG Services pode fazer isto.' USING ERRCODE = '42501';
  END IF;
  RETURN v_mae;
END;
$function$;

/* Os colegas que se podem escolher (só o nome e a empresa), e o que já está escrito. */
CREATE FUNCTION public.bmg_beta_trouxe_ler(p_org uuid)
RETURNS json LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_mae uuid := public.bmg_beta_trouxe_exigir(p_org);
BEGIN
  RETURN json_build_object(
    'gere', public.bmg_beta_premios_pode(v_mae),
    'pessoas', (SELECT coalesce(json_agg(json_build_object('id', p.id, 'nome', p.nome_completo, 'empresa', o.name) ORDER BY p.nome_completo, p.id), '[]'::json)
                  FROM public.pessoas p JOIN public.anew_organizations o ON o.id = p.organization_id
                 WHERE p.organization_id = ANY ((SELECT e.empresas FROM public.bmg_beta_ponto_empresas(v_mae) e)::uuid[]) AND p.deleted_at IS NULL AND (p.data_saida IS NULL OR p.data_saida >= current_date)),
    'escritas', (SELECT coalesce(json_agg(json_build_object('negocio_id', i.negocio_id, 'aumento_id', i.aumento_id, 'quem_id', i.quem_pessoa_id, 'quem', q.nome_completo, 'pelo_colega', i.origem = 'colega',
                          'por_confirmar', i.por_confirmar IS NOT NULL, 'recusada', i.recusada_em IS NOT NULL,
                          'paga', EXISTS (SELECT 1 FROM public.bmg_beta_premios_pagos z WHERE z.indicacao_id = i.id AND z.anulado_em IS NULL))), '[]'::json)
                   FROM public.bmg_beta_indicacoes i JOIN public.pessoas q ON q.id = i.quem_pessoa_id
                  WHERE i.organization_id = v_mae AND (i.negocio_id IS NOT NULL OR i.aumento_id IS NOT NULL)),
    'aumentos', (SELECT coalesce(json_agg(json_build_object('id', a.id, 'contrato_id', a.contrato_id, 'antes', a.valor_antes, 'depois', a.valor_depois, 'desde', a.desde, 'aplicado', a.aplicado_em IS NOT NULL, 'nota', a.nota)
                          ORDER BY a.desde DESC, a.created_at DESC), '[]'::json) FROM public.bmg_beta_aumentos a WHERE a.organization_id = v_mae));
END;
$function$;

/* Escreve, troca ou tira quem trouxe um negócio ou conseguiu um aumento. `p_quem` vazio: tira. */
CREATE FUNCTION public.bmg_beta_trouxe_gravar(p_org uuid, p_negocio uuid, p_aumento uuid, p_quem uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_mae   uuid := public.bmg_beta_trouxe_exigir(p_org);
  v_gere  boolean := public.bmg_beta_premios_pode(v_mae);
  i       public.bmg_beta_indicacoes;
  r       public.bmg_beta_premios_regras := public.bmg_beta_premios_regras_de(v_mae);
  v_nome  text;
  v_emp   text;
  v_serv  text[] := '{}';
  v_pista text;
  v_id    uuid;
BEGIN
  IF (p_negocio IS NULL) = (p_aumento IS NULL) THEN RAISE EXCEPTION 'BMS640: falta dizer de que negócio é.' USING ERRCODE = '23514'; END IF;
  -- a mesma porta de quem paga os prémios
  PERFORM pg_advisory_xact_lock(hashtext('bmg_beta_premios:' || v_mae::text));
  IF p_negocio IS NOT NULL THEN
    SELECT coalesce(nullif(btrim(n.contacto_nome), ''), n.titulo), n.titulo, ARRAY(SELECT s FROM unnest(n.servicos) s WHERE s IN ('limpeza', 'manutencao', 'concierge')) INTO v_nome, v_emp, v_serv
      FROM public.bmg_beta_negocios n WHERE n.id = p_negocio AND n.organization_id = v_mae AND n.deleted_at IS NULL;
  ELSE
    SELECT k.titulo, c.nome INTO v_nome, v_emp
      FROM public.bmg_beta_aumentos a JOIN public.bmg_beta_contratos k ON k.id = a.contrato_id JOIN public.bmg_beta_clientes c ON c.id = a.cliente_id
     WHERE a.id = p_aumento AND a.organization_id = v_mae AND a.valor_depois > a.valor_antes;
  END IF;
  IF v_emp IS NULL THEN RAISE EXCEPTION 'BMS640: esse negócio já não existe.' USING ERRCODE = '23514'; END IF;
  SELECT * INTO i FROM public.bmg_beta_indicacoes x WHERE x.organization_id = v_mae AND (x.negocio_id = p_negocio OR x.aumento_id = p_aumento) FOR UPDATE;
  IF FOUND THEN
    IF i.quem_pessoa_id = p_quem THEN RETURN; END IF;
    IF i.origem = 'colega' THEN RAISE EXCEPTION 'BMS641: foi o próprio colega que indicou este cliente. Se não está certo, trata-se nos Prémios.' USING ERRCODE = '23514'; END IF;
    IF i.recusada_em IS NOT NULL AND NOT v_gere THEN RAISE EXCEPTION 'BMS642: quem gere os prémios já decidiu que esta não conta.' USING ERRCODE = '23514'; END IF;
    IF i.por_confirmar IS NULL AND NOT v_gere THEN RAISE EXCEPTION 'BMS642: quem gere os prémios já confirmou esta. Só essa pessoa a muda.' USING ERRCODE = '23514'; END IF;
    -- o que já se pagou fica escrito, mesmo que se tenha anulado
    IF EXISTS (SELECT 1 FROM public.bmg_beta_premios_pagos q WHERE q.indicacao_id = i.id) THEN RAISE EXCEPTION 'BMS643: já se registou um prémio por isto. Trata-se nos Prémios.' USING ERRCODE = '23514'; END IF;
    DELETE FROM public.bmg_beta_indicacoes WHERE id = i.id;
    UPDATE public.notifications SET is_resolved = true, resolved_at = now(), resolved_reason = 'Mudou quem trouxe' WHERE type = 'bmg_beta_premio' AND entity_id = i.id AND is_resolved = false;
  END IF;
  IF p_quem IS NULL THEN RETURN; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.pessoas p WHERE p.id = p_quem AND p.deleted_at IS NULL AND p.organization_id = ANY ((SELECT e.empresas FROM public.bmg_beta_ponto_empresas(v_mae) e)::uuid[])) THEN
    RAISE EXCEPTION 'BMS644: essa pessoa já não está na lista.' USING ERRCODE = '23514';
  END IF;
  IF NOT v_gere THEN
    v_pista := left(coalesce((SELECT nullif(btrim(u.name), '') FROM public.anew_users u WHERE u.id = public.bmg_beta_premios_utilizador()), 'Um colega') || ' escreveu quem trouxe. Confirma se está certo.', 300);
  END IF;
  INSERT INTO public.bmg_beta_indicacoes (organization_id, quem_pessoa_id, tipo, origem, nome, empresa, servicos, pct, meses, negocio_id, aumento_id, por_confirmar)
  VALUES (v_mae, p_quem, CASE WHEN p_aumento IS NULL THEN 'cliente' ELSE 'aumento' END, 'equipa', left(rpad(btrim(v_nome), 2, '.'), 200), left(v_emp, 200), v_serv, r.cliente_pct, r.cliente_meses, p_negocio, p_aumento, v_pista)
  RETURNING id INTO v_id;
  IF v_pista IS NOT NULL THEN PERFORM public.bmg_beta_premios_avisar(v_id); END IF;
END;
$function$;

/* A avença muda de valor a partir de um dia. p_dados: valor, desde, nota, quem (quem conseguiu o aumento, opcional). */
CREATE FUNCTION public.bmg_beta_avenca_mudar(p_org uuid, p_contrato uuid, p_dados jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_mae   uuid := public.bmg_beta_trouxe_exigir(p_org);
  v_hoje  date := (now() AT TIME ZONE 'Europe/Lisbon')::date;
  k       public.bmg_beta_contratos%ROWTYPE;
  v_valor numeric := round((p_dados ->> 'valor')::numeric, 2);
  v_desde date := (p_dados ->> 'desde')::date;
  v_quem  uuid := nullif(p_dados ->> 'quem', '')::uuid;
  v_feita date;
  v_id    uuid;
BEGIN
  -- ninguém faz cobranças deste contrato enquanto o valor muda
  PERFORM pg_advisory_xact_lock(hashtext('bmg_beta_cobrancas:' || v_mae::text));
  SELECT * INTO k FROM public.bmg_beta_contratos x WHERE x.id = p_contrato AND x.organization_id = v_mae AND x.deleted_at IS NULL FOR UPDATE NOWAIT;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMS645: este contrato já não existe.' USING ERRCODE = '23514'; END IF;
  IF k.estado NOT IN ('ativo', 'suspenso') OR NOT k.tem_avenca OR coalesce(k.valor_avenca, 0) <= 0 THEN
    RAISE EXCEPTION 'BMS645: só se muda a avença de um contrato a decorrer que tenha valor.' USING ERRCODE = '23514';
  END IF;
  IF v_valor IS NULL OR v_valor <= 0 OR v_valor > 1000000 THEN RAISE EXCEPTION 'BMS645: escreve o valor novo.' USING ERRCODE = '23514'; END IF;
  IF v_valor = k.valor_avenca THEN RAISE EXCEPTION 'BMS645: a avença já é essa.' USING ERRCODE = '23514'; END IF;
  IF v_desde IS NULL OR v_desde < k.data_inicio OR v_desde < v_hoje - 366 OR v_desde > v_hoje + 731 OR v_desde > k.data_fim THEN RAISE EXCEPTION 'BMS645: escolhe um dia dentro do contrato.' USING ERRCODE = '23514'; END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_beta_aumentos a WHERE a.contrato_id = k.id AND a.aplicado_em IS NULL) THEN RAISE EXCEPTION 'BMS646: já há uma mudança marcada. Tira-a primeiro.' USING ERRCODE = '23514'; END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_beta_aumentos a WHERE a.contrato_id = k.id AND a.desde >= v_desde) THEN RAISE EXCEPTION 'BMS646: já houve uma mudança nesse dia ou depois. Escolhe um dia mais à frente.' USING ERRCODE = '23514'; END IF;
  SELECT max(f.periodo_inicio) INTO v_feita FROM public.bmg_beta_faturas f WHERE f.contrato_id = k.id AND f.estado <> 'anulada' AND f.periodo_inicio >= v_desde;
  IF v_feita IS NOT NULL THEN
    RAISE EXCEPTION 'BMS647: já se fez a cobrança que começa a %. Escolhe um dia depois desse.', to_char(v_feita, 'DD/MM/YYYY') USING ERRCODE = '23514';
  END IF;
  INSERT INTO public.bmg_beta_aumentos (organization_id, contrato_id, cliente_id, valor_antes, valor_depois, meses, desde, nota, criado_por)
  VALUES (v_mae, k.id, k.cliente_id, k.valor_avenca, v_valor, public.bmg_beta_meses_pagamento(k.periodicidade_pagamento), v_desde, nullif(left(btrim(coalesce(p_dados ->> 'nota', '')), 1000), ''), public.bmg_beta_premios_utilizador())
  RETURNING id INTO v_id;
  IF v_quem IS NOT NULL AND v_valor > k.valor_avenca THEN PERFORM public.bmg_beta_trouxe_gravar(p_org, NULL, v_id, v_quem); END IF;
  PERFORM public.bmg_beta_aumentos_aplicar(v_mae);
  RETURN v_id;
EXCEPTION WHEN lock_not_available THEN
  RAISE EXCEPTION 'BMS646: este contrato está a ser mexido agora. Tenta outra vez daqui a pouco.' USING ERRCODE = '23514';
WHEN invalid_text_representation OR invalid_datetime_format OR datetime_field_overflow OR numeric_value_out_of_range THEN
  RAISE EXCEPTION 'BMS645: vê o valor e o dia.' USING ERRCODE = '23514';
END;
$function$;

/* Tirar uma mudança marcada, antes de ela valer. */
CREATE FUNCTION public.bmg_beta_avenca_desmarcar(p_org uuid, p_aumento uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_mae uuid := public.bmg_beta_trouxe_exigir(p_org);
  a     public.bmg_beta_aumentos;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('bmg_beta_cobrancas:' || v_mae::text));
  SELECT * INTO a FROM public.bmg_beta_aumentos x WHERE x.id = p_aumento AND x.organization_id = v_mae FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMS646: essa mudança já não está marcada.' USING ERRCODE = '23514'; END IF;
  IF a.aplicado_em IS NOT NULL THEN RAISE EXCEPTION 'BMS646: já está a valer. Muda outra vez a avença.' USING ERRCODE = '23514'; END IF;
  -- uma cobrança já feita com o preço novo ficava sem explicação
  IF EXISTS (SELECT 1 FROM public.bmg_beta_faturas f WHERE f.contrato_id = a.contrato_id AND f.estado <> 'anulada' AND f.periodo_inicio >= a.desde) THEN
    RAISE EXCEPTION 'BMS647: já se fez uma cobrança com o valor novo. Anula-a primeiro.' USING ERRCODE = '23514';
  END IF;
  UPDATE public.notifications SET is_resolved = true, resolved_at = now(), resolved_reason = 'A mudança da avença foi tirada'
   WHERE type = 'bmg_beta_premio' AND is_resolved = false AND entity_id IN (SELECT i.id FROM public.bmg_beta_indicacoes i WHERE i.aumento_id = a.id);
  DELETE FROM public.bmg_beta_aumentos WHERE id = a.id;
END;
$function$;

-- ---------- 5. Portas ----------
DO $portas$
DECLARE f record;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS nome, p.proname FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
            AND p.proname IN ('bmg_beta_meses_pagamento', 'bmg_beta_trg_contrato_avenca_marcada', 'bmg_beta_trg_fatura_valor', 'bmg_beta_aumentos_aplicar', 'bmg_beta_cobrancas_gerar_base', 'bmg_beta_cobrancas_gerar_interno', 'bmg_beta_trouxe_exigir', 'bmg_beta_trouxe_ler',
                              'bmg_beta_trouxe_gravar', 'bmg_beta_avenca_mudar', 'bmg_beta_avenca_desmarcar') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.nome);
    IF f.proname IN ('bmg_beta_trouxe_ler', 'bmg_beta_trouxe_gravar', 'bmg_beta_avenca_mudar', 'bmg_beta_avenca_desmarcar') THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.nome); END IF;
    IF f.proname IN ('bmg_beta_cobrancas_gerar_interno', 'bmg_beta_cobrancas_gerar_base', 'bmg_beta_aumentos_aplicar') THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.nome); END IF;
  END LOOP;
END;
$portas$;

NOTIFY pgrst, 'reload schema';
COMMIT;
