-- ==============================================================================
-- 20270162010000 — BMG-Services, Fase 3 (2/4): faturação de CONTROLO INTERNO — avenças do mês, registo de faturas emitidas
--                  no software certificado, extras fora de contrato (ocorrências) e cobranças
-- ==============================================================================
-- Aplicada na base RH (uetjghdkwbywbftedtth) a 16/12/2026 pela rhq.ps1, com registo manual (sem db push). Depende de 20270162000000.
-- Decidido pelo utilizador a 16/12: (1) valor_total registado = total da fatura COM IVA (avenças e extras ficam sem IVA);
-- (2) primeiro mês a meio = mês inteiro (anula-se a avença se preciso); (3) faturas e cobranças só pela Direção/Financeiro da BMGest.
--
-- Decisão do utilizador (fechada): a Olyvia NÃO emite faturas nem tem numeração fiscal. A fatura é emitida no software
-- certificado; aqui regista-se o número/data/valor dessa fatura externa, o que ela cobre (avenças e extras) e o que já foi
-- cobrado. Não se reutilizam invoices/faturas da Mudelar.
--
-- O que cria (só objetos NOVOS; a única ligação a uma tabela existente é um gatilho NOVO em bmg_ocorrencias, da Fase 1, que
-- impede mudar o extra de uma ocorrência já faturada — nenhuma coluna, política ou função existente é alterada):
--  · Tabelas: bmg_faturas (registo da fatura externa), bmg_avencas (linha a faturar por contrato e mês),
--    bmg_fatura_extras (extra de uma ocorrência incluído numa fatura), bmg_cobrancas (recebimentos).
--  · Auxiliares internas: bmg_pascoa, bmg_e_feriado, bmg_dia_util, bmg_fatura_cobrado, bmg_fatura_estado_cobranca,
--    bmg_fatura_json, bmg_trg_ocorrencia_extra_faturado.
--  · RPC de escrita: bmg_gerar_avencas, bmg_anular_avenca, bmg_registar_fatura, bmg_anular_fatura, bmg_registar_cobranca,
--    bmg_anular_cobranca.
--  · RPC de leitura: bmg_ler_faturacao (página Faturação do mês), bmg_ler_faturas (lista paginada), bmg_ler_fatura (ficha).
-- Regras:
--  · Avenças do mês: contratos ativados (ativo/denunciado, ou terminados depois do início do mês), início até ao fim do mês;
--    mensal todos os meses; trimestral de 3 em 3 meses a contar do mês de início; anual no mês de início. Valor = valor em
--    vigor no 1.º dia do mês × meses (sem proporcional no mês de início — decidido 16/12: mês inteiro). Geração idempotente
--    (UNIQUE contrato+mês). Limite de faturação = 8.º dia útil do mês (fins de semana, feriados nacionais calculados e
--    feriados próprios da empresa em schedule_holidays — só leitura).
--  · Extras por faturar: ocorrências fora_contrato com orcamento_extra > 0 sem extra faturado (calculado ao vivo, não se
--    grava nada nas ocorrências). Ao registar a fatura, o valor fica congelado em bmg_fatura_extras.
--  · Uma fatura cobre itens da MESMA empresa emitente e do MESMO edifício (cobrança por condomínio).
--  · Estado da cobrança calculado (não gravado): pago (cobrado ≥ total), em_atraso (vencida e não paga), parcial, por_vencer.
--  · Escrever: bmg.faturacao.editar na DONA do edifício (Direção/Financeiro BMGest). Ler: bmg.faturacao.ver na empresa da
--    linha OU bmg.faturacao.ver_grupo na dona (modelo-dados-bmg.md 9.2).
-- Erros novos: BMG040–BMG046.
-- Reversão: REVERTER-f3.sql (secção 2).
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_contratos') IS NULL OR to_regprocedure('public.bmg_contrato_valor_em(uuid, date)') IS NULL
     OR to_regprocedure('public.bmg_rotina_contratos(uuid)') IS NULL OR to_regprocedure('public.bmg_hoje()') IS NULL THEN
    RAISE EXCEPTION 'G1: falta 20270162000000 (contratos).';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.bmg_ocorrencias'::regclass
                    AND conname = 'bmg_ocorrencias_id_org_ed_key') THEN
    RAISE EXCEPTION 'G1: falta UNIQUE (id, organization_id, edificio_id) em bmg_ocorrencias.';
  END IF;
  IF to_regclass('public.schedule_holidays') IS NULL THEN
    RAISE EXCEPTION 'G1: falta schedule_holidays (feriados próprios da empresa).';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relname IN ('bmg_faturas', 'bmg_avencas', 'bmg_fatura_extras', 'bmg_cobrancas')) THEN
    RAISE EXCEPTION 'G2: já existem tabelas desta migração.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_trigger WHERE tgrelid = 'public.bmg_ocorrencias'::regclass AND tgname = 'trg_bmg_ocorrencias_20_extra_faturado') THEN
    RAISE EXCEPTION 'G2: o gatilho do extra faturado já existe.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname IN (
                'bmg_pascoa', 'bmg_e_feriado', 'bmg_dia_util', 'bmg_fatura_cobrado', 'bmg_fatura_estado_cobranca',
                'bmg_fatura_json', 'bmg_trg_ocorrencia_extra_faturado', 'bmg_gerar_avencas', 'bmg_anular_avenca',
                'bmg_registar_fatura', 'bmg_anular_fatura', 'bmg_registar_cobranca', 'bmg_anular_cobranca',
                'bmg_ler_faturacao', 'bmg_ler_faturas', 'bmg_ler_fatura')) THEN
    RAISE EXCEPTION 'G2: já há funções com estes nomes.';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. Tabelas
-- ==============================================================================
CREATE TABLE public.bmg_faturas (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL,                       -- empresa que emitiu a fatura (BMGest, BM24 ou BMClean)
  edificio_id      uuid NOT NULL,                       -- condomínio / cliente do edifício
  numero           text NOT NULL CHECK (length(btrim(numero)) BETWEEN 1 AND 60),   -- n.º no software certificado
  data_emissao     date NOT NULL,
  data_vencimento  date NOT NULL,
  valor_sem_iva    numeric(12,2) NOT NULL CHECK (valor_sem_iva >= 0),   -- soma dos itens (avenças + extras)
  valor_total      numeric(12,2) NOT NULL CHECK (valor_total > 0),      -- total da fatura, como no software (com IVA)
  estado           text NOT NULL DEFAULT 'registada' CHECK (estado IN ('registada', 'anulada')),
  anulada_em       timestamptz NULL,
  anulada_motivo   text NULL CHECK (anulada_motivo IS NULL OR length(anulada_motivo) <= 2000),
  notas            text NULL CHECK (notas IS NULL OR length(notas) <= 2000),
  demo             boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid NULL,
  created_by_nome  text NULL,
  CONSTRAINT bmg_faturas_id_org_ed_key UNIQUE (id, organization_id, edificio_id),
  CONSTRAINT bmg_faturas_ligacao_fkey FOREIGN KEY (edificio_id, organization_id)
    REFERENCES public.bmg_edificio_orgs(edificio_id, organization_id),
  CONSTRAINT bmg_faturas_vencimento CHECK (data_vencimento >= data_emissao),
  CONSTRAINT bmg_faturas_anulada CHECK ((estado = 'anulada') = (anulada_em IS NOT NULL))
);
-- o mesmo número fiscal não se regista duas vezes na mesma empresa (um registo anulado pode voltar a ser registado)
CREATE UNIQUE INDEX bmg_faturas_numero_uq ON public.bmg_faturas (organization_id, upper(btrim(numero))) WHERE estado = 'registada';
CREATE INDEX bmg_faturas_org_emissao_idx ON public.bmg_faturas (organization_id, data_emissao DESC);
CREATE INDEX bmg_faturas_edificio_org_idx ON public.bmg_faturas (edificio_id, organization_id);
CREATE INDEX bmg_faturas_vencimento_idx ON public.bmg_faturas (data_vencimento) WHERE estado = 'registada';
COMMENT ON TABLE public.bmg_faturas IS
  'BMG Fase 3: REGISTO de uma fatura emitida no software certificado (controlo interno; a Olyvia não emite nem numera faturas).';

CREATE TABLE public.bmg_avencas (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL,
  edificio_id      uuid NOT NULL,
  contrato_id      uuid NOT NULL,
  mes              date NOT NULL CHECK (extract(day FROM mes) = 1),      -- 1.º dia do mês faturado
  meses            smallint NOT NULL CHECK (meses IN (1, 3, 12)),
  periodo_fim      date NOT NULL,
  valor_mensal     numeric(12,2) NOT NULL CHECK (valor_mensal >= 0),     -- valor em vigor no 1.º dia do mês (cópia)
  valor            numeric(12,2) NOT NULL CHECK (valor >= 0),            -- valor_mensal × meses
  limite_faturacao date NOT NULL,                                        -- 8.º dia útil do mês
  estado           text NOT NULL DEFAULT 'por_faturar' CHECK (estado IN ('por_faturar', 'faturada', 'anulada')),
  fatura_id        uuid NULL,
  anulada_em       timestamptz NULL,
  anulada_motivo   text NULL CHECK (anulada_motivo IS NULL OR length(anulada_motivo) <= 2000),
  demo             boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid NULL,
  CONSTRAINT bmg_avencas_uma_por_mes_uq UNIQUE (contrato_id, mes),
  CONSTRAINT bmg_avencas_contrato_fkey FOREIGN KEY (contrato_id, organization_id, edificio_id)
    REFERENCES public.bmg_contratos(id, organization_id, edificio_id),
  CONSTRAINT bmg_avencas_fatura_fkey FOREIGN KEY (fatura_id, organization_id, edificio_id)
    REFERENCES public.bmg_faturas(id, organization_id, edificio_id),
  CONSTRAINT bmg_avencas_periodo CHECK (periodo_fim >= mes),
  CONSTRAINT bmg_avencas_faturada CHECK ((estado = 'faturada') = (fatura_id IS NOT NULL)),
  CONSTRAINT bmg_avencas_anulada CHECK ((estado = 'anulada') = (anulada_em IS NOT NULL))
);
CREATE INDEX bmg_avencas_org_mes_idx ON public.bmg_avencas (organization_id, mes, estado);
CREATE INDEX bmg_avencas_edificio_org_idx ON public.bmg_avencas (edificio_id, organization_id);
CREATE INDEX bmg_avencas_contrato_fk_idx ON public.bmg_avencas (contrato_id, organization_id, edificio_id);
CREATE INDEX bmg_avencas_fatura_idx ON public.bmg_avencas (fatura_id, organization_id, edificio_id) WHERE fatura_id IS NOT NULL;
COMMENT ON TABLE public.bmg_avencas IS 'BMG Fase 3: o que há a faturar de cada contrato em cada mês (gerado por bmg_gerar_avencas).';

CREATE TABLE public.bmg_fatura_extras (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL,
  edificio_id      uuid NOT NULL,
  ocorrencia_id    uuid NOT NULL,
  fatura_id        uuid NOT NULL,
  valor            numeric(12,2) NOT NULL CHECK (valor > 0),             -- orçamento extra da ocorrência, congelado
  estado           text NOT NULL DEFAULT 'faturado' CHECK (estado IN ('faturado', 'anulado')),
  anulado_em       timestamptz NULL,
  demo             boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid NULL,
  CONSTRAINT bmg_fatura_extras_ocorrencia_fkey FOREIGN KEY (ocorrencia_id, organization_id, edificio_id)
    REFERENCES public.bmg_ocorrencias(id, organization_id, edificio_id),
  CONSTRAINT bmg_fatura_extras_fatura_fkey FOREIGN KEY (fatura_id, organization_id, edificio_id)
    REFERENCES public.bmg_faturas(id, organization_id, edificio_id),
  CONSTRAINT bmg_fatura_extras_anulado CHECK ((estado = 'anulado') = (anulado_em IS NOT NULL))
);
CREATE UNIQUE INDEX bmg_fatura_extras_um_por_oc_uq ON public.bmg_fatura_extras (ocorrencia_id) WHERE estado = 'faturado';
CREATE INDEX bmg_fatura_extras_oc_fk_idx ON public.bmg_fatura_extras (ocorrencia_id, organization_id, edificio_id);
CREATE INDEX bmg_fatura_extras_fatura_fk_idx ON public.bmg_fatura_extras (fatura_id, organization_id, edificio_id);
CREATE INDEX bmg_fatura_extras_org_idx ON public.bmg_fatura_extras (organization_id);
COMMENT ON TABLE public.bmg_fatura_extras IS 'BMG Fase 3: extra fora de contrato de uma ocorrência, incluído numa fatura registada.';

CREATE TABLE public.bmg_cobrancas (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL,
  edificio_id      uuid NOT NULL,
  fatura_id        uuid NOT NULL,
  data             date NOT NULL,
  valor            numeric(12,2) NOT NULL CHECK (valor > 0),
  meio             text NOT NULL DEFAULT 'transferencia'
                     CHECK (meio IN ('transferencia', 'multibanco', 'debito_direto', 'numerario', 'cheque', 'outro')),
  referencia       text NULL CHECK (referencia IS NULL OR length(referencia) <= 120),
  notas            text NULL CHECK (notas IS NULL OR length(notas) <= 2000),
  anulada_em       timestamptz NULL,
  anulada_motivo   text NULL CHECK (anulada_motivo IS NULL OR length(anulada_motivo) <= 2000),
  demo             boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid NULL,
  created_by_nome  text NULL,
  CONSTRAINT bmg_cobrancas_fatura_fkey FOREIGN KEY (fatura_id, organization_id, edificio_id)
    REFERENCES public.bmg_faturas(id, organization_id, edificio_id),
  CONSTRAINT bmg_cobrancas_anulada CHECK ((anulada_em IS NULL) = (anulada_motivo IS NULL))
);
CREATE INDEX bmg_cobrancas_fatura_fk_idx ON public.bmg_cobrancas (fatura_id, organization_id, edificio_id);
CREATE INDEX bmg_cobrancas_org_data_idx ON public.bmg_cobrancas (organization_id, data DESC);
COMMENT ON TABLE public.bmg_cobrancas IS 'BMG Fase 3: recebimentos de uma fatura registada (anulam-se, nunca se apagam).';

CREATE TRIGGER trg_bmg_faturas_updated_at BEFORE UPDATE ON public.bmg_faturas
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_bmg_avencas_updated_at BEFORE UPDATE ON public.bmg_avencas
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_bmg_faturas_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_faturas
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();
CREATE TRIGGER trg_bmg_avencas_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_avencas
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();
CREATE TRIGGER trg_bmg_fatura_extras_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_fatura_extras
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();
CREATE TRIGGER trg_bmg_cobrancas_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_cobrancas
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();

-- Extra já faturado: o valor e o «fora de contrato» da ocorrência ficam fixos (anula-se o registo da fatura para corrigir).
-- Gatilho NOVO numa tabela bmg_ da Fase 1; vale para qualquer escrita (incluindo bmg_editar_ocorrencia e bmg_aprovar_estimativa,
-- que deixam passar os erros BMG%).
CREATE FUNCTION public.bmg_trg_ocorrencia_extra_faturado()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF (NEW.fora_contrato IS DISTINCT FROM OLD.fora_contrato OR NEW.orcamento_extra IS DISTINCT FROM OLD.orcamento_extra)
     AND EXISTS (SELECT 1 FROM public.bmg_fatura_extras x WHERE x.ocorrencia_id = NEW.id AND x.estado = 'faturado') THEN
    RAISE EXCEPTION 'BMG040: O extra desta ocorrência já foi faturado: anule o registo da fatura para o alterar.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER trg_bmg_ocorrencias_20_extra_faturado BEFORE UPDATE OF fora_contrato, orcamento_extra ON public.bmg_ocorrencias
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_ocorrencia_extra_faturado();

REVOKE ALL ON public.bmg_faturas, public.bmg_avencas, public.bmg_fatura_extras, public.bmg_cobrancas FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.bmg_faturas, public.bmg_avencas, public.bmg_fatura_extras, public.bmg_cobrancas TO authenticated;
GRANT ALL ON public.bmg_faturas, public.bmg_avencas, public.bmg_fatura_extras, public.bmg_cobrancas TO service_role;

-- ==============================================================================
-- 2. RLS (só leitura): bmg.faturacao.ver na empresa da linha OU bmg.faturacao.ver_grupo na dona do edifício
-- ==============================================================================
ALTER TABLE public.bmg_faturas       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_avencas       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_fatura_extras ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_cobrancas     ENABLE ROW LEVEL SECURITY;

CREATE POLICY bmg_faturas_ler ON public.bmg_faturas AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.faturacao.ver'))
       OR edificio_id IN (SELECT public.bmg_edificios_dono_perm('bmg.faturacao.ver_grupo')));
CREATE POLICY bmg_avencas_ler ON public.bmg_avencas AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.faturacao.ver'))
       OR edificio_id IN (SELECT public.bmg_edificios_dono_perm('bmg.faturacao.ver_grupo')));
CREATE POLICY bmg_fatura_extras_ler ON public.bmg_fatura_extras AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.faturacao.ver'))
       OR edificio_id IN (SELECT public.bmg_edificios_dono_perm('bmg.faturacao.ver_grupo')));
CREATE POLICY bmg_cobrancas_ler ON public.bmg_cobrancas AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.faturacao.ver'))
       OR edificio_id IN (SELECT public.bmg_edificios_dono_perm('bmg.faturacao.ver_grupo')));

-- ==============================================================================
-- 3. Auxiliares internas
-- ==============================================================================
-- Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher, calendário gregoriano).
CREATE FUNCTION public.bmg_pascoa(p_ano integer)
RETURNS date LANGUAGE plpgsql IMMUTABLE SET search_path = ''
AS $function$
DECLARE
  a integer := p_ano % 19; b integer := p_ano / 100; c integer := p_ano % 100;
  d integer; e integer; f integer; g integer; h integer; i integer; k integer; l integer; m integer;
BEGIN
  d := b / 4; e := b % 4; f := (b + 8) / 25; g := (b - f + 1) / 3;
  h := (19 * a + b - d - g + 15) % 30; i := c / 4; k := c % 4;
  l := (32 + 2 * e + 2 * i - h - k) % 7; m := (a + 11 * h + 22 * l) / 451;
  RETURN make_date(p_ano, (h + l - 7 * m + 114) / 31, ((h + l - 7 * m + 114) % 31) + 1);
END;
$function$;

-- Feriado: os 13 obrigatórios nacionais (Código do Trabalho, art. 234.º; o Carnaval e os regionais não entram) + os feriados
-- próprios da empresa registados na Agenda (schedule_holidays com organization_id = a empresa; só leitura).
CREATE FUNCTION public.bmg_e_feriado(p_org uuid, p_dia date)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT to_char(p_dia, 'MM-DD') IN ('01-01', '04-25', '05-01', '06-10', '08-15', '10-05', '11-01', '12-01', '12-08', '12-25')
      OR p_dia IN (public.bmg_pascoa(extract(year FROM p_dia)::integer) - 2,    -- Sexta-feira Santa
                   public.bmg_pascoa(extract(year FROM p_dia)::integer),        -- Páscoa
                   public.bmg_pascoa(extract(year FROM p_dia)::integer) + 60)   -- Corpo de Deus
      OR EXISTS (SELECT 1 FROM public.schedule_holidays h
                  WHERE h.organization_id = p_org
                    AND (h.holiday_date = p_dia
                         OR (h.is_recurring AND to_char(h.holiday_date, 'MM-DD') = to_char(p_dia, 'MM-DD'))))
$function$;

-- N-ésimo dia útil de um mês (seg–sex, sem feriados).
CREATE FUNCTION public.bmg_dia_util(p_org uuid, p_mes date, p_n integer)
RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT d::date
    FROM generate_series(date_trunc('month', p_mes::timestamp), date_trunc('month', p_mes::timestamp) + interval '1 month - 1 day',
                         interval '1 day') d
   WHERE extract(isodow FROM d) < 6 AND NOT public.bmg_e_feriado(p_org, d::date)
   ORDER BY d
  OFFSET greatest(p_n, 1) - 1 LIMIT 1
$function$;

CREATE FUNCTION public.bmg_fatura_cobrado(p_fatura uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT coalesce(sum(c.valor), 0) FROM public.bmg_cobrancas c WHERE c.fatura_id = p_fatura AND c.anulada_em IS NULL
$function$;

-- Estado de cobrança calculado (nunca gravado).
CREATE FUNCTION public.bmg_fatura_estado_cobranca(p_estado text, p_total numeric, p_cobrado numeric, p_vencimento date)
RETURNS text LANGUAGE sql STABLE SET search_path = ''
AS $function$
  SELECT CASE WHEN p_estado = 'anulada' THEN 'anulada'
              WHEN p_cobrado >= p_total THEN 'pago'
              WHEN p_vencimento < public.bmg_hoje() THEN 'em_atraso'
              WHEN p_cobrado > 0 THEN 'parcial'
              ELSE 'por_vencer' END
$function$;

CREATE FUNCTION public.bmg_fatura_json(p_id uuid, p_editar uuid[])
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT jsonb_build_object(
    'id', f.id, 'numero', f.numero, 'organization_id', f.organization_id, 'empresa', public.bmg_nome_curto(f.organization_id),
    'edificio_id', f.edificio_id, 'edificio_nome', e.nome, 'data_emissao', f.data_emissao, 'data_vencimento', f.data_vencimento,
    'valor_sem_iva', f.valor_sem_iva, 'valor_total', f.valor_total, 'cobrado', x.cobrado,
    'em_divida', greatest(f.valor_total - x.cobrado, 0),
    'estado', f.estado, 'estado_cobranca', public.bmg_fatura_estado_cobranca(f.estado, f.valor_total, x.cobrado, f.data_vencimento),
    'tipo', CASE WHEN EXISTS (SELECT 1 FROM public.bmg_avencas a WHERE a.fatura_id = f.id)
                  AND EXISTS (SELECT 1 FROM public.bmg_fatura_extras z WHERE z.fatura_id = f.id AND z.estado = 'faturado') THEN 'misto'
                 WHEN EXISTS (SELECT 1 FROM public.bmg_fatura_extras z WHERE z.fatura_id = f.id AND z.estado = 'faturado') THEN 'extra'
                 ELSE 'avenca' END,
    'meses', (SELECT jsonb_agg(DISTINCT to_char(a.mes, 'YYYY-MM')) FROM public.bmg_avencas a WHERE a.fatura_id = f.id),
    'anulada_em', f.anulada_em, 'anulada_motivo', f.anulada_motivo, 'notas', f.notas, 'created_by_nome', f.created_by_nome,
    'pode_editar', e.organization_id = ANY (p_editar))
  FROM public.bmg_faturas f
  JOIN public.bmg_edificios e ON e.id = f.edificio_id
  CROSS JOIN LATERAL (SELECT public.bmg_fatura_cobrado(f.id) AS cobrado) x
  WHERE f.id = p_id
$function$;

-- ==============================================================================
-- 4. RPC de escrita (todas: bmg.faturacao.editar na DONA do edifício)
-- ==============================================================================
-- Gera as avenças de um mês (idempotente). p_org = empresa ativa: entram os contratos das empresas do seu âmbito ou dos
-- edifícios de que é dona, desde que a sessão tenha bmg.faturacao.editar na dona. Antes, corre a rotina de renovação/fim
-- desses contratos. Só até ao mês seguinte ao corrente.
CREATE FUNCTION public.bmg_gerar_avencas(p_org uuid, p_mes date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_hoje date := public.bmg_hoje();
  v_mes date := date_trunc('month', coalesce(p_mes, public.bmg_hoje()))::date;
  v_fim_mes date;
  v_amb uuid[]; v_editar uuid[]; v_ids uuid[];
  v_rot integer := 0;
  v_criadas integer := 0;
  v_previstas integer := 0;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  IF p_org IS NULL OR NOT public.org_modulo_ativo(p_org, 'bmg_edificios') THEN
    RAISE EXCEPTION 'BMG003: O módulo Edifícios não está ativo nesta empresa.' USING ERRCODE = '42501';
  END IF;
  IF v_mes > (date_trunc('month', v_hoje) + interval '1 month')::date OR v_mes < (date_trunc('month', v_hoje) - interval '24 months')::date THEN
    RAISE EXCEPTION 'BMG045: Só se geram avenças dos últimos 24 meses até ao mês seguinte.' USING ERRCODE = '22023';
  END IF;
  v_fim_mes := (v_mes + interval '1 month - 1 day')::date;
  v_amb := ARRAY(SELECT public.bmg_orgs_ambito(p_org));
  v_editar := ARRAY(SELECT x FROM public.bmg_orgs_com_perm('bmg.faturacao.editar') x WHERE public.org_modulo_ativo(x, 'bmg_edificios'));
  IF NOT EXISTS (SELECT 1 FROM public.bmg_edificios e WHERE e.organization_id = ANY (v_editar)
                    AND (e.organization_id = ANY (v_amb)
                         OR EXISTS (SELECT 1 FROM public.bmg_edificio_orgs l WHERE l.edificio_id = e.id AND l.organization_id = ANY (v_amb)))) THEN
    RAISE EXCEPTION 'BMG002: Sem permissão para gerar avenças nesta empresa.' USING ERRCODE = '42501';
  END IF;

  v_ids := ARRAY(SELECT c.id FROM public.bmg_contratos c JOIN public.bmg_edificios e ON e.id = c.edificio_id
                  WHERE e.organization_id = ANY (v_editar)
                    AND (c.organization_id = ANY (v_amb) OR e.organization_id = ANY (v_amb))
                    AND c.ativado_em IS NOT NULL);

  SELECT coalesce(sum(public.bmg_rotina_contratos(t)), 0) INTO v_rot FROM unnest(v_ids) t;

  WITH cand AS (
    SELECT c.*,
           (extract(year FROM v_mes) * 12 + extract(month FROM v_mes))
             - (extract(year FROM c.inicio) * 12 + extract(month FROM c.inicio)) AS k,
           CASE c.periodicidade WHEN 'mensal' THEN 1 WHEN 'trimestral' THEN 3 ELSE 12 END AS m
      FROM public.bmg_contratos c
     WHERE c.id = ANY (v_ids)
       AND c.inicio <= v_fim_mes
       AND (c.fim_em IS NULL OR c.fim_em >= v_mes)
  ), devidas AS (
    SELECT * FROM cand WHERE k >= 0 AND k % m = 0
  ), ins AS (
    INSERT INTO public.bmg_avencas (organization_id, edificio_id, contrato_id, mes, meses, periodo_fim, valor_mensal, valor,
                                    limite_faturacao, demo, created_by)
    SELECT d.organization_id, d.edificio_id, d.id, v_mes, d.m,
           least((v_mes + make_interval(months => d.m::integer) - interval '1 day')::date, coalesce(d.fim_em, 'infinity'::date)),
           public.bmg_contrato_valor_em(d.id, v_mes),
           round(public.bmg_contrato_valor_em(d.id, v_mes) * d.m, 2),
           public.bmg_dia_util(d.organization_id, v_mes, 8), d.demo, auth.uid()
      FROM devidas d
    ON CONFLICT (contrato_id, mes) DO NOTHING
    RETURNING 1
  )
  SELECT (SELECT count(*) FROM ins), (SELECT count(*) FROM devidas) INTO v_criadas, v_previstas;

  RETURN jsonb_build_object('mes', v_mes, 'criadas', v_criadas, 'ja_existiam', v_previstas - v_criadas,
                            'contratos_renovados_ou_terminados', v_rot,
                            'limite_faturacao', public.bmg_dia_util(p_org, v_mes, 8));
END;
$function$;

-- Anular uma avença por faturar (ex.: mês oferecido) ou repor uma anulada por engano.
CREATE FUNCTION public.bmg_anular_avenca(p_id uuid, p_motivo text, p_repor boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  a public.bmg_avencas%ROWTYPE;
  v_dona uuid;
BEGIN
  SELECT * INTO a FROM public.bmg_avencas WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Avença não encontrada.' USING ERRCODE = 'P0002'; END IF;
  SELECT organization_id INTO v_dona FROM public.bmg_edificios WHERE id = a.edificio_id;
  PERFORM public.bmg_exigir('bmg.faturacao.editar', v_dona, 'anular avenças');
  IF coalesce(p_repor, false) THEN
    IF a.estado <> 'anulada' THEN RAISE EXCEPTION 'BMG041: Só se repõe uma avença anulada.' USING ERRCODE = '23514'; END IF;
    UPDATE public.bmg_avencas SET estado = 'por_faturar', anulada_em = NULL, anulada_motivo = NULL WHERE id = p_id;
  ELSE
    IF a.estado <> 'por_faturar' THEN
      RAISE EXCEPTION 'BMG041: Só se anula uma avença por faturar (faturada: anule o registo da fatura).' USING ERRCODE = '23514';
    END IF;
    IF nullif(btrim(p_motivo), '') IS NULL THEN RAISE EXCEPTION 'BMG005: o motivo é obrigatório.' USING ERRCODE = '22023'; END IF;
    UPDATE public.bmg_avencas SET estado = 'anulada', anulada_em = now(), anulada_motivo = btrim(p_motivo) WHERE id = p_id;
  END IF;
END;
$function$;

-- «Marcar como faturado»: regista a fatura emitida no software certificado e liga-lhe avenças e/ou extras.
-- p_dados: edificio_id, organization_id (emitente; se faltar, tira-se dos itens), numero, data_emissao, data_vencimento
-- (omissão: dia 20 do mês de emissão, ou do seguinte se já passou), valor_total (omissão: soma dos itens), notas,
-- avencas: [uuid], ocorrencias: [uuid]. Todos os itens da mesma empresa e do mesmo edifício.
CREATE FUNCTION public.bmg_registar_fatura(p_dados jsonb)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  v_avs uuid[];
  v_ocs uuid[];
  v_ed uuid := nullif(p ->> 'edificio_id', '')::uuid;
  v_org uuid := nullif(p ->> 'organization_id', '')::uuid;
  v_dona uuid;
  v_emissao date := nullif(p ->> 'data_emissao', '')::date;
  v_venc date := nullif(p ->> 'data_vencimento', '')::date;
  v_soma numeric(12,2) := 0;
  v_n integer;
  v_id uuid;
  v_c text;
BEGIN
  IF jsonb_typeof(p) <> 'object' THEN RAISE EXCEPTION 'BMG005: p_dados tem de ser um objeto.' USING ERRCODE = '22023'; END IF;
  v_avs := ARRAY(SELECT DISTINCT x::uuid FROM jsonb_array_elements_text(coalesce(p -> 'avencas', '[]'::jsonb)) x);
  v_ocs := ARRAY(SELECT DISTINCT x::uuid FROM jsonb_array_elements_text(coalesce(p -> 'ocorrencias', '[]'::jsonb)) x);
  IF cardinality(v_avs) + cardinality(v_ocs) = 0 THEN
    RAISE EXCEPTION 'BMG005: indique pelo menos uma avença ou um extra.' USING ERRCODE = '22023';
  END IF;
  IF v_ed IS NULL THEN
    v_ed := coalesce((SELECT a.edificio_id FROM public.bmg_avencas a WHERE a.id = ANY (v_avs) LIMIT 1),
                     (SELECT o.edificio_id FROM public.bmg_ocorrencias o WHERE o.id = ANY (v_ocs) LIMIT 1));
  END IF;
  IF v_org IS NULL THEN
    v_org := coalesce((SELECT a.organization_id FROM public.bmg_avencas a WHERE a.id = ANY (v_avs) LIMIT 1),
                      (SELECT o.organization_id FROM public.bmg_ocorrencias o WHERE o.id = ANY (v_ocs) LIMIT 1));
  END IF;
  SELECT organization_id INTO v_dona FROM public.bmg_edificios WHERE id = v_ed AND deleted_at IS NULL;
  IF v_dona IS NULL THEN RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir('bmg.faturacao.editar', v_dona, 'registar faturas');
  IF nullif(btrim(p ->> 'numero'), '') IS NULL THEN
    RAISE EXCEPTION 'BMG005: o número da fatura (do software certificado) é obrigatório.' USING ERRCODE = '22023';
  END IF;
  IF v_emissao IS NULL OR v_emissao > public.bmg_hoje() THEN
    RAISE EXCEPTION 'BMG005: a data de emissão é obrigatória e não pode ser futura.' USING ERRCODE = '22023';
  END IF;

  -- avenças: todas por faturar, da mesma empresa e edifício (bloqueadas até ao fim)
  PERFORM 1 FROM public.bmg_avencas a WHERE a.id = ANY (v_avs) FOR UPDATE;
  SELECT count(*), coalesce(sum(a.valor), 0) INTO v_n, v_soma FROM public.bmg_avencas a
   WHERE a.id = ANY (v_avs) AND a.estado = 'por_faturar' AND a.organization_id = v_org AND a.edificio_id = v_ed;
  IF v_n <> cardinality(v_avs) THEN
    RAISE EXCEPTION 'BMG041: Há avenças que já não estão por faturar, ou são de outra empresa ou edifício.' USING ERRCODE = '23514';
  END IF;
  -- extras: ocorrências fora de contrato, com valor, sem extra faturado, da mesma empresa e edifício
  PERFORM 1 FROM public.bmg_ocorrencias o WHERE o.id = ANY (v_ocs) FOR UPDATE;
  SELECT count(*) INTO v_n FROM public.bmg_ocorrencias o
   WHERE o.id = ANY (v_ocs) AND o.fora_contrato AND o.orcamento_extra > 0 AND o.organization_id = v_org AND o.edificio_id = v_ed
     AND NOT EXISTS (SELECT 1 FROM public.bmg_fatura_extras x WHERE x.ocorrencia_id = o.id AND x.estado = 'faturado');
  IF v_n <> cardinality(v_ocs) THEN
    RAISE EXCEPTION 'BMG041: Há extras que já foram faturados, não estão fora de contrato com valor, ou são de outra empresa ou edifício.'
      USING ERRCODE = '23514';
  END IF;
  v_soma := v_soma + coalesce((SELECT sum(o.orcamento_extra) FROM public.bmg_ocorrencias o WHERE o.id = ANY (v_ocs)), 0);
  v_venc := coalesce(v_venc, CASE WHEN extract(day FROM v_emissao) <= 20
                                  THEN make_date(extract(year FROM v_emissao)::integer, extract(month FROM v_emissao)::integer, 20)
                                  ELSE (date_trunc('month', v_emissao) + interval '1 month 19 days')::date END);

  INSERT INTO public.bmg_faturas (organization_id, edificio_id, numero, data_emissao, data_vencimento, valor_sem_iva, valor_total,
                                  notas, demo, created_by, created_by_nome)
  SELECT v_org, v_ed, btrim(p ->> 'numero'), v_emissao, v_venc, v_soma,
         coalesce(nullif(p ->> 'valor_total', '')::numeric, v_soma), nullif(btrim(p ->> 'notas'), ''),
         e.demo, auth.uid(), public.bmg_nome_utilizador()
    FROM public.bmg_edificios e WHERE e.id = v_ed
  RETURNING id INTO v_id;

  UPDATE public.bmg_avencas SET estado = 'faturada', fatura_id = v_id WHERE id = ANY (v_avs);
  INSERT INTO public.bmg_fatura_extras (organization_id, edificio_id, ocorrencia_id, fatura_id, valor, demo, created_by)
  SELECT o.organization_id, o.edificio_id, o.id, v_id, o.orcamento_extra, o.demo, auth.uid()
    FROM public.bmg_ocorrencias o WHERE o.id = ANY (v_ocs);
  IF cardinality(v_ocs) > 0 THEN
    PERFORM public.bmg_evento(o.id, 'nota', 'Extra faturado: ' || btrim(p ->> 'numero'),
                              jsonb_build_object('extra_faturado', true, 'fatura_id', v_id, 'valor', o.orcamento_extra))
       FROM public.bmg_ocorrencias o WHERE o.id = ANY (v_ocs);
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

-- Anular o REGISTO (número errado, ou nota de crédito emitida no software). Os itens voltam a «por faturar».
CREATE FUNCTION public.bmg_anular_fatura(p_id uuid, p_motivo text)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  f public.bmg_faturas%ROWTYPE;
  v_dona uuid;
BEGIN
  SELECT * INTO f FROM public.bmg_faturas WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Fatura não encontrada.' USING ERRCODE = 'P0002'; END IF;
  SELECT organization_id INTO v_dona FROM public.bmg_edificios WHERE id = f.edificio_id;
  PERFORM public.bmg_exigir('bmg.faturacao.editar', v_dona, 'anular faturas');
  IF f.estado = 'anulada' THEN RAISE EXCEPTION 'BMG044: Esta fatura já está anulada.' USING ERRCODE = '23514'; END IF;
  IF nullif(btrim(p_motivo), '') IS NULL THEN RAISE EXCEPTION 'BMG005: o motivo é obrigatório.' USING ERRCODE = '22023'; END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_cobrancas c WHERE c.fatura_id = p_id AND c.anulada_em IS NULL) THEN
    RAISE EXCEPTION 'BMG042: A fatura tem cobranças registadas: anule-as primeiro.' USING ERRCODE = '23514';
  END IF;
  UPDATE public.bmg_faturas SET estado = 'anulada', anulada_em = now(), anulada_motivo = btrim(p_motivo) WHERE id = p_id;
  UPDATE public.bmg_avencas SET estado = 'por_faturar', fatura_id = NULL WHERE fatura_id = p_id;
  PERFORM public.bmg_evento(x.ocorrencia_id, 'nota', 'Registo da fatura ' || f.numero || ' anulado: o extra volta a estar por faturar',
                            jsonb_build_object('extra_faturado', false, 'fatura_id', p_id, 'anulada', true))
     FROM public.bmg_fatura_extras x WHERE x.fatura_id = p_id AND x.estado = 'faturado';
  UPDATE public.bmg_fatura_extras SET estado = 'anulado', anulado_em = now() WHERE fatura_id = p_id AND estado = 'faturado';
END;
$function$;

-- Registar um recebimento. p_dados: fatura_id, data, valor, meio, referencia, notas. Nunca acima do valor em dívida.
CREATE FUNCTION public.bmg_registar_cobranca(p_dados jsonb)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  f public.bmg_faturas%ROWTYPE;
  v_dona uuid;
  v_valor numeric(12,2) := nullif(p ->> 'valor', '')::numeric;
  v_data date := coalesce(nullif(p ->> 'data', '')::date, public.bmg_hoje());
  v_id uuid;
  v_c text;
BEGIN
  SELECT * INTO f FROM public.bmg_faturas WHERE id = nullif(p ->> 'fatura_id', '')::uuid FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Fatura não encontrada.' USING ERRCODE = 'P0002'; END IF;
  SELECT organization_id INTO v_dona FROM public.bmg_edificios WHERE id = f.edificio_id;
  PERFORM public.bmg_exigir('bmg.faturacao.editar', v_dona, 'registar cobranças');
  IF f.estado = 'anulada' THEN RAISE EXCEPTION 'BMG044: A fatura está anulada.' USING ERRCODE = '23514'; END IF;
  IF v_valor IS NULL OR v_valor <= 0 THEN RAISE EXCEPTION 'BMG005: o valor tem de ser positivo.' USING ERRCODE = '22023'; END IF;
  IF v_data > public.bmg_hoje() THEN RAISE EXCEPTION 'BMG005: a data do recebimento não pode ser futura.' USING ERRCODE = '22023'; END IF;
  IF public.bmg_fatura_cobrado(f.id) + v_valor > f.valor_total THEN
    RAISE EXCEPTION 'BMG043: O recebimento ultrapassa o valor em dívida (% €).', f.valor_total - public.bmg_fatura_cobrado(f.id)
      USING ERRCODE = '23514';
  END IF;
  INSERT INTO public.bmg_cobrancas (organization_id, edificio_id, fatura_id, data, valor, meio, referencia, notas, demo,
                                    created_by, created_by_nome)
  VALUES (f.organization_id, f.edificio_id, f.id, v_data, v_valor, coalesce(nullif(p ->> 'meio', ''), 'transferencia'),
          nullif(btrim(p ->> 'referencia'), ''), nullif(btrim(p ->> 'notas'), ''), f.demo, auth.uid(), public.bmg_nome_utilizador())
  RETURNING id INTO v_id;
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

CREATE FUNCTION public.bmg_anular_cobranca(p_id uuid, p_motivo text)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  c public.bmg_cobrancas%ROWTYPE;
  v_dona uuid;
BEGIN
  SELECT * INTO c FROM public.bmg_cobrancas WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR c.anulada_em IS NOT NULL THEN RAISE EXCEPTION 'BMG004: Cobrança não encontrada.' USING ERRCODE = 'P0002'; END IF;
  SELECT organization_id INTO v_dona FROM public.bmg_edificios WHERE id = c.edificio_id;
  PERFORM public.bmg_exigir('bmg.faturacao.editar', v_dona, 'anular cobranças');
  IF nullif(btrim(p_motivo), '') IS NULL THEN RAISE EXCEPTION 'BMG005: o motivo é obrigatório.' USING ERRCODE = '22023'; END IF;
  UPDATE public.bmg_cobrancas SET anulada_em = now(), anulada_motivo = btrim(p_motivo) WHERE id = p_id;
END;
$function$;

-- ==============================================================================
-- 5. RPC de leitura
-- ==============================================================================
-- Página Faturação de um mês: KPI, avenças do mês, contratos devidos ainda sem avença gerada, extras, cobrança por condomínio.
-- Vê: bmg.faturacao.ver na empresa da linha (dentro do âmbito de p_org) OU bmg.faturacao.ver_grupo na dona do edifício.
CREATE FUNCTION public.bmg_ler_faturacao(p_org uuid, p_mes date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_hoje date := public.bmg_hoje();
  v_mes date := date_trunc('month', coalesce(p_mes, public.bmg_hoje()))::date;
  v_fim_mes date;
  v_amb uuid[]; v_amb_grupo uuid[]; v_editar uuid[];
  v_avencas jsonb; v_extras jsonb; v_cobranca jsonb; v_kpis jsonb; v_por_gerar integer;
  v_vazio jsonb;
BEGIN
  v_fim_mes := (v_mes + interval '1 month - 1 day')::date;
  v_vazio := jsonb_build_object('mes', v_mes, 'limite_faturacao', NULL, 'pode_editar', false,
               'kpis', jsonb_build_object('a_faturar', 0, 'avencas_por_faturar', 0, 'avencas_por_gerar', 0, 'extras_por_faturar', 0,
                                          'extras_por_faturar_valor', 0, 'em_atraso', 0),
               'avencas', '[]'::jsonb, 'extras', '[]'::jsonb, 'cobranca', '[]'::jsonb);
  IF auth.uid() IS NULL OR p_org IS NULL THEN RETURN v_vazio; END IF;
  v_amb := ARRAY(SELECT a FROM public.bmg_orgs_ambito(p_org) a WHERE a IN (SELECT public.bmg_orgs_com_perm('bmg.faturacao.ver')));
  v_amb_grupo := ARRAY(SELECT a FROM public.bmg_orgs_ambito(p_org) a WHERE a IN (SELECT public.bmg_orgs_com_perm('bmg.faturacao.ver_grupo')));
  IF cardinality(v_amb) = 0 AND cardinality(v_amb_grupo) = 0 THEN RETURN v_vazio; END IF;
  v_editar := ARRAY(SELECT x FROM public.bmg_orgs_com_perm('bmg.faturacao.editar') x WHERE public.org_modulo_ativo(x, 'bmg_edificios'));

  -- avenças do mês (máx. 1000; 5 empresas × 100 edifícios × 4 serviços cabe)
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', a.id, 'contrato_id', a.contrato_id, 'contrato_numero', c.numero, 'edificio_id', a.edificio_id, 'edificio_nome', e.nome,
           'organization_id', a.organization_id, 'empresa', public.bmg_nome_curto(a.organization_id),
           'servico_codigo', c.servico_codigo, 'servico_nome', c.servico_nome, 'periodicidade', c.periodicidade, 'meses', a.meses,
           'valor', a.valor, 'limite_faturacao', a.limite_faturacao, 'estado', a.estado, 'fatura_id', a.fatura_id,
           'fatura_numero', f.numero, 'fatura_data', f.data_emissao, 'anulada_motivo', a.anulada_motivo,
           'pode_editar', e.organization_id = ANY (v_editar))
         ORDER BY e.nome, c.servico_codigo, a.id), '[]'::jsonb)
    INTO v_avencas
    FROM (SELECT x.* FROM public.bmg_avencas x JOIN public.bmg_edificios ee ON ee.id = x.edificio_id
           WHERE x.mes = v_mes AND (x.organization_id = ANY (v_amb) OR ee.organization_id = ANY (v_amb_grupo))
           ORDER BY x.id LIMIT 1000) a
    JOIN public.bmg_contratos c ON c.id = a.contrato_id
    JOIN public.bmg_edificios e ON e.id = a.edificio_id
    LEFT JOIN public.bmg_faturas f ON f.id = a.fatura_id;

  -- contratos devidos neste mês sem avença gerada (o botão «Gerar avenças do mês» mostra este número)
  SELECT count(*) INTO v_por_gerar
    FROM public.bmg_contratos c JOIN public.bmg_edificios e ON e.id = c.edificio_id
   WHERE (c.organization_id = ANY (v_amb) OR e.organization_id = ANY (v_amb_grupo))
     AND c.ativado_em IS NOT NULL AND c.inicio <= v_fim_mes AND (c.fim_em IS NULL OR c.fim_em >= v_mes)
     AND ((extract(year FROM v_mes) * 12 + extract(month FROM v_mes)) - (extract(year FROM c.inicio) * 12 + extract(month FROM c.inicio)))
         % (CASE c.periodicidade WHEN 'mensal' THEN 1 WHEN 'trimestral' THEN 3 ELSE 12 END) = 0
     AND NOT EXISTS (SELECT 1 FROM public.bmg_avencas a WHERE a.contrato_id = c.id AND a.mes = v_mes);

  -- extras: por faturar (todos) + faturados nos últimos 90 dias
  SELECT coalesce(jsonb_agg(z.j ORDER BY z.por_faturar DESC, z.criada DESC), '[]'::jsonb) INTO v_extras
    FROM (SELECT jsonb_build_object(
                   'ocorrencia_id', o.id, 'numero', o.numero, 'titulo', o.titulo, 'edificio_id', o.edificio_id, 'edificio_nome', e.nome,
                   'organization_id', o.organization_id, 'empresa', public.bmg_nome_curto(o.organization_id), 'estado', o.estado,
                   'orcamento', o.orcamento_extra, 'faturado_valor', x.valor, 'faturado_em', f.data_emissao,
                   'fatura_id', f.id, 'fatura_numero', f.numero, 'pode_editar', e.organization_id = ANY (v_editar)) AS j,
                 x.id IS NULL AS por_faturar, o.criada_em AS criada
            FROM public.bmg_ocorrencias o
            JOIN public.bmg_edificios e ON e.id = o.edificio_id
            LEFT JOIN public.bmg_fatura_extras x ON x.ocorrencia_id = o.id AND x.estado = 'faturado'
            LEFT JOIN public.bmg_faturas f ON f.id = x.fatura_id
           WHERE o.fora_contrato AND o.orcamento_extra > 0
             AND (o.organization_id = ANY (v_amb) OR e.organization_id = ANY (v_amb_grupo))
             AND (x.id IS NULL OR f.data_emissao >= v_hoje - 90)
           ORDER BY (x.id IS NULL) DESC, o.criada_em DESC
           LIMIT 500) z;

  -- cobrança por condomínio (faturas registadas)
  SELECT coalesce(jsonb_agg(jsonb_build_object('edificio_id', y.edificio_id, 'edificio_nome', y.nome, 'faturado', y.faturado,
                                               'cobrado', y.cobrado, 'em_atraso', y.em_atraso,
                                               'estado', CASE WHEN y.em_atraso > 0 THEN 'em_atraso'
                                                              WHEN y.faturado > y.cobrado THEN 'por_vencer' ELSE 'pago' END)
                            ORDER BY y.nome), '[]'::jsonb)
    INTO v_cobranca
    FROM (SELECT f.edificio_id, e.nome, sum(f.valor_total) AS faturado, sum(k.cobrado) AS cobrado,
                 sum(CASE WHEN f.data_vencimento < v_hoje THEN greatest(f.valor_total - k.cobrado, 0) ELSE 0 END) AS em_atraso
            FROM public.bmg_faturas f
            JOIN public.bmg_edificios e ON e.id = f.edificio_id
            CROSS JOIN LATERAL (SELECT public.bmg_fatura_cobrado(f.id) AS cobrado) k
           WHERE f.estado = 'registada' AND (f.organization_id = ANY (v_amb) OR e.organization_id = ANY (v_amb_grupo))
           GROUP BY f.edificio_id, e.nome) y;

  SELECT jsonb_build_object(
           'a_faturar', coalesce((SELECT sum((v ->> 'valor')::numeric) FROM jsonb_array_elements(v_avencas) v WHERE v ->> 'estado' <> 'anulada'), 0),
           'avencas_por_faturar', (SELECT count(*) FROM jsonb_array_elements(v_avencas) v WHERE v ->> 'estado' = 'por_faturar'),
           'avencas_por_gerar', v_por_gerar,
           'extras_por_faturar', (SELECT count(*) FROM jsonb_array_elements(v_extras) v WHERE v ->> 'fatura_id' IS NULL),
           'extras_por_faturar_valor', coalesce((SELECT sum((v ->> 'orcamento')::numeric) FROM jsonb_array_elements(v_extras) v
                                                  WHERE v ->> 'fatura_id' IS NULL), 0),
           'em_atraso', coalesce((SELECT sum((v ->> 'em_atraso')::numeric) FROM jsonb_array_elements(v_cobranca) v), 0))
    INTO v_kpis;

  RETURN jsonb_build_object('mes', v_mes, 'limite_faturacao', public.bmg_dia_util(p_org, v_mes, 8),
                            'pode_editar', EXISTS (SELECT 1 FROM public.bmg_edificios e WHERE e.organization_id = ANY (v_editar)
                                                     AND e.organization_id IN (SELECT public.bmg_orgs_ambito(p_org))),
                            'kpis', v_kpis, 'avencas', v_avencas, 'extras', v_extras, 'cobranca', v_cobranca);
END;
$function$;

-- Faturas registadas, paginadas. Filtros: edificio_id, empresa_org_id, cobranca (por_vencer|parcial|em_atraso|pago|anulada),
-- mes ('AAAA-MM' de emissão), pesquisa (número, edifício), incluir_anuladas (omissão false).
CREATE FUNCTION public.bmg_ler_faturas(p_org uuid, p_filtros jsonb DEFAULT '{}'::jsonb, p_limite integer DEFAULT 50,
                                       p_offset integer DEFAULT 0)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  f jsonb := coalesce(p_filtros, '{}'::jsonb);
  v_lim integer := least(greatest(coalesce(p_limite, 50), 1), 200);
  v_off integer := greatest(coalesce(p_offset, 0), 0);
  v_ed uuid := nullif(f ->> 'edificio_id', '')::uuid;
  v_emp uuid := nullif(f ->> 'empresa_org_id', '')::uuid;
  v_cob text := nullif(f ->> 'cobranca', '');
  v_mes text := nullif(f ->> 'mes', '');
  v_q text := nullif(btrim(f ->> 'pesquisa'), '');
  v_anul boolean := coalesce((f ->> 'incluir_anuladas')::boolean, false) OR v_cob = 'anulada';
  v_amb uuid[]; v_amb_grupo uuid[]; v_editar uuid[];
  v_total integer; v_itens jsonb;
BEGIN
  IF auth.uid() IS NULL OR p_org IS NULL THEN RETURN jsonb_build_object('total', 0, 'itens', '[]'::jsonb); END IF;
  IF v_mes IS NOT NULL AND v_mes !~ '^[0-9]{4}-[0-9]{2}$' THEN RAISE EXCEPTION 'BMG005: mes tem de ser AAAA-MM.' USING ERRCODE = '22023'; END IF;
  v_amb := ARRAY(SELECT a FROM public.bmg_orgs_ambito(p_org) a WHERE a IN (SELECT public.bmg_orgs_com_perm('bmg.faturacao.ver')));
  v_amb_grupo := ARRAY(SELECT a FROM public.bmg_orgs_ambito(p_org) a WHERE a IN (SELECT public.bmg_orgs_com_perm('bmg.faturacao.ver_grupo')));
  IF cardinality(v_amb) = 0 AND cardinality(v_amb_grupo) = 0 THEN RETURN jsonb_build_object('total', 0, 'itens', '[]'::jsonb); END IF;
  v_editar := ARRAY(SELECT x FROM public.bmg_orgs_com_perm('bmg.faturacao.editar') x WHERE public.org_modulo_ativo(x, 'bmg_edificios'));

  WITH base AS (
    SELECT t.id, t.data_emissao,
           public.bmg_fatura_estado_cobranca(t.estado, t.valor_total, public.bmg_fatura_cobrado(t.id), t.data_vencimento) AS cob
      FROM public.bmg_faturas t JOIN public.bmg_edificios e ON e.id = t.edificio_id
     WHERE (t.organization_id = ANY (v_amb) OR e.organization_id = ANY (v_amb_grupo))
       AND (v_anul OR t.estado = 'registada')
       AND (v_ed IS NULL OR t.edificio_id = v_ed)
       AND (v_emp IS NULL OR t.organization_id = v_emp)
       AND (v_mes IS NULL OR to_char(t.data_emissao, 'YYYY-MM') = v_mes)
       AND (v_q IS NULL OR t.numero ILIKE '%' || v_q || '%' OR e.nome ILIKE '%' || v_q || '%')
  ), filtrada AS (
    SELECT * FROM base WHERE v_cob IS NULL OR cob = v_cob
  )
  SELECT (SELECT count(*) FROM filtrada),
         (SELECT coalesce(jsonb_agg(public.bmg_fatura_json(p.id, v_editar) ORDER BY p.data_emissao DESC, p.id), '[]'::jsonb)
            FROM (SELECT * FROM filtrada ORDER BY data_emissao DESC, id LIMIT v_lim OFFSET v_off) p)
    INTO v_total, v_itens;
  RETURN jsonb_build_object('total', v_total, 'limite', v_lim, 'offset', v_off, 'itens', v_itens);
END;
$function$;

-- Ficha de uma fatura registada: cabeçalho, avenças e extras incluídos, cobranças.
CREATE FUNCTION public.bmg_ler_fatura(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  f public.bmg_faturas%ROWTYPE;
  v_dona uuid;
  v_editar uuid[];
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  SELECT * INTO f FROM public.bmg_faturas WHERE id = p_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Fatura não encontrada.' USING ERRCODE = 'P0002'; END IF;
  SELECT organization_id INTO v_dona FROM public.bmg_edificios WHERE id = f.edificio_id;
  IF NOT (public.bmg_pode('bmg.faturacao.ver', f.organization_id) OR public.bmg_pode('bmg.faturacao.ver_grupo', v_dona)) THEN
    RAISE EXCEPTION 'BMG004: Fatura não encontrada.' USING ERRCODE = 'P0002';
  END IF;
  v_editar := ARRAY(SELECT x FROM public.bmg_orgs_com_perm('bmg.faturacao.editar') x WHERE public.org_modulo_ativo(x, 'bmg_edificios'));
  RETURN public.bmg_fatura_json(p_id, v_editar) || jsonb_build_object(
    'avencas', coalesce((SELECT jsonb_agg(jsonb_build_object('id', a.id, 'mes', a.mes, 'meses', a.meses, 'valor', a.valor,
                                                             'contrato_id', c.id, 'contrato_numero', c.numero, 'servico_nome', c.servico_nome)
                                          ORDER BY a.mes, c.servico_codigo)
                           FROM public.bmg_avencas a JOIN public.bmg_contratos c ON c.id = a.contrato_id WHERE a.fatura_id = p_id), '[]'::jsonb),
    'extras', coalesce((SELECT jsonb_agg(jsonb_build_object('id', x.id, 'ocorrencia_id', o.id, 'numero', o.numero, 'titulo', o.titulo,
                                                            'valor', x.valor, 'estado', x.estado) ORDER BY o.numero)
                          FROM public.bmg_fatura_extras x JOIN public.bmg_ocorrencias o ON o.id = x.ocorrencia_id WHERE x.fatura_id = p_id), '[]'::jsonb),
    'cobrancas', coalesce((SELECT jsonb_agg(jsonb_build_object('id', c.id, 'data', c.data, 'valor', c.valor, 'meio', c.meio,
                                                               'referencia', c.referencia, 'notas', c.notas, 'anulada_em', c.anulada_em,
                                                               'anulada_motivo', c.anulada_motivo, 'por_nome', c.created_by_nome)
                                             ORDER BY c.data, c.created_at)
                             FROM public.bmg_cobrancas c WHERE c.fatura_id = p_id), '[]'::jsonb));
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
              'bmg_pascoa', 'bmg_e_feriado', 'bmg_dia_util', 'bmg_fatura_cobrado', 'bmg_fatura_estado_cobranca',
              'bmg_fatura_json', 'bmg_trg_ocorrencia_extra_faturado', 'bmg_gerar_avencas', 'bmg_anular_avenca',
              'bmg_registar_fatura', 'bmg_anular_fatura', 'bmg_registar_cobranca', 'bmg_anular_cobranca',
              'bmg_ler_faturacao', 'bmg_ler_faturas', 'bmg_ler_fatura') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.f);
    IF r.proname IN ('bmg_gerar_avencas', 'bmg_anular_avenca', 'bmg_registar_fatura', 'bmg_anular_fatura', 'bmg_registar_cobranca',
                     'bmg_anular_cobranca', 'bmg_ler_faturacao', 'bmg_ler_faturas', 'bmg_ler_fatura') THEN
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
  IF EXISTS (SELECT 1 FROM public.bmg_faturas) OR EXISTS (SELECT 1 FROM public.bmg_avencas) THEN
    RAISE EXCEPTION 'V1: esta migração não grava dados.';
  END IF;
  IF has_table_privilege('anon', 'public.bmg_faturas', 'SELECT')
     OR has_table_privilege('authenticated', 'public.bmg_faturas', 'INSERT,UPDATE,DELETE')
     OR has_table_privilege('authenticated', 'public.bmg_avencas', 'INSERT,UPDATE,DELETE')
     OR has_table_privilege('authenticated', 'public.bmg_fatura_extras', 'INSERT,UPDATE,DELETE')
     OR has_table_privilege('authenticated', 'public.bmg_cobrancas', 'INSERT,UPDATE,DELETE') THEN
    RAISE EXCEPTION 'V2: privilégios de tabela a mais.';
  END IF;
  -- a Fase 1 não muda: as 3 funções de ocorrências continuam iguais às vivas de 16/12 (md5 de pg_get_functiondef)
  IF md5(pg_get_functiondef('public.bmg_ler_ocorrencias(uuid,jsonb,integer,integer)'::regprocedure)) <> 'ca81f2939bf9cd6af70dbc48499dcf47'
     OR md5(pg_get_functiondef('public.bmg_oc_json(uuid,uuid[],uuid[],uuid[])'::regprocedure)) <> '88dd919e60913fb247c8eea4ab416660' THEN
    RAISE EXCEPTION 'V3: as funções de ocorrências mudaram desde o desenho (rever 20270162030000).';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relname LIKE 'bmg\_%' AND c.relkind = 'r' AND NOT c.relrowsecurity) THEN
    RAISE EXCEPTION 'V4: há tabelas bmg_* sem RLS.';
  END IF;
END;
$verificar$;

COMMIT;
