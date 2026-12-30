-- BMG Beta · o modelo de orçamento da casa, a começar pela portaria e concierge (30/12/2026).
-- As contas fazem-se aqui, e não no browser: quem orçamenta recebe as horas, o preço e o estado; os custos, a margem, o mínimo e os
-- parâmetros só saem para a gerência (permissão bmg.comercial.autorizar_margem).
-- 1. Parâmetros por serviço, com o dia em que passam a valer (a tabela do ano seguinte pode entrar antes).
-- 2. As contas de um orçamento e o que a gerência aprovou.
-- 3. Ao enviar, a base volta a fazer as contas: abaixo do custo não segue, abaixo do mínimo só com aprovação. Fica guardado com que valores se fez.
-- 4. Número e versão de cada proposta, e quem fecha o negócio.
-- 5. Orçamento livre: sem levantamento e sem edifício.
-- Este ficheiro não leva valores: os da casa entram à parte.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regprocedure('public.bmg_beta_servico_combinado(uuid,jsonb,text)') IS NULL THEN RAISE EXCEPTION 'G1: falta correr primeiro o «BMG 61» (o serviço combinado).'; END IF;
  IF to_regclass('public.bmg_beta_indicacoes') IS NULL OR to_regprocedure('public.bmg_beta_trouxe_ler(uuid)') IS NULL THEN RAISE EXCEPTION 'G2: falta correr primeiro o «BMG 59» (quem trouxe).'; END IF;
END;
$guardas$;

-- ---------- 1. A gerência e os parâmetros ----------
CREATE OR REPLACE FUNCTION public.bmg_beta_gerencia(p_org uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT (SELECT auth.uid()) IS NOT NULL AND p_org IS NOT NULL
     AND (public.is_system_admin_user((SELECT auth.uid())) OR public.has_anew_permission_in_org((SELECT auth.uid()), 'bmg.comercial.autorizar_margem', p_org))
$function$;

CREATE TABLE IF NOT EXISTS public.bmg_beta_parametros (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.anew_organizations (id) ON DELETE CASCADE,
  servico         text NOT NULL CHECK (servico IN ('concierge', 'limpeza', 'manutencao', 'fm')),
  codigo          text NOT NULL CHECK (codigo ~ '^P_[A-Z0-9_]{2,40}$'),
  valor           numeric(14, 6) NOT NULL CHECK (valor BETWEEN 0 AND 1000000),
  desde           date NOT NULL,
  criado_por      uuid NULL DEFAULT auth.uid(),
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bmg_beta_parametros_unico UNIQUE (organization_id, servico, codigo, desde)
);
COMMENT ON TABLE public.bmg_beta_parametros IS 'BMG Beta: os valores com que se fazem os orçamentos. Só a gerência lê e escreve. Vale o mais recente que já tenha começado.';
ALTER TABLE public.bmg_beta_parametros ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bmg_beta_parametros FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.bmg_beta_parametros TO service_role;
GRANT SELECT, INSERT, DELETE ON public.bmg_beta_parametros TO authenticated;
GRANT UPDATE (valor) ON public.bmg_beta_parametros TO authenticated;
DROP POLICY IF EXISTS bmg_beta_parametros_ler ON public.bmg_beta_parametros;
DROP POLICY IF EXISTS bmg_beta_parametros_criar ON public.bmg_beta_parametros;
DROP POLICY IF EXISTS bmg_beta_parametros_mudar ON public.bmg_beta_parametros;
DROP POLICY IF EXISTS bmg_beta_parametros_tirar ON public.bmg_beta_parametros;
CREATE POLICY bmg_beta_parametros_ler   ON public.bmg_beta_parametros FOR SELECT TO authenticated USING ((SELECT public.bmg_beta_gerencia(organization_id)));
CREATE POLICY bmg_beta_parametros_criar ON public.bmg_beta_parametros FOR INSERT TO authenticated WITH CHECK ((SELECT public.bmg_beta_gerencia(organization_id)));
CREATE POLICY bmg_beta_parametros_mudar ON public.bmg_beta_parametros FOR UPDATE TO authenticated USING ((SELECT public.bmg_beta_gerencia(organization_id))) WITH CHECK ((SELECT public.bmg_beta_gerencia(organization_id)));
-- o que já valeu fica escrito: só se tira o que ainda não começou
CREATE POLICY bmg_beta_parametros_tirar ON public.bmg_beta_parametros FOR DELETE TO authenticated USING (desde > (now() AT TIME ZONE 'Europe/Lisbon')::date AND (SELECT public.bmg_beta_gerencia(organization_id)));

CREATE OR REPLACE FUNCTION public.bmg_beta_parametros_em(p_org uuid, p_servico text, p_dia date)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT coalesce(jsonb_object_agg(x.codigo, x.valor), '{}'::jsonb)
    FROM (SELECT DISTINCT ON (p.codigo) p.codigo, p.valor FROM public.bmg_beta_parametros p
           WHERE p.organization_id = p_org AND p.servico = p_servico AND p.desde <= p_dia ORDER BY p.codigo, p.desde DESC) x
$function$;

-- ---------- 2. As contas da portaria ----------
CREATE OR REPLACE FUNCTION public.bmg_beta_numero(j jsonb)
RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path = ''
AS $function$ SELECT CASE WHEN jsonb_typeof(j) = 'number' THEN (j #>> '{}')::numeric END $function$;

/* Recebe os valores do dia e as linhas do orçamento (como estão no rascunho). Nada se arredonda a meio: só o preço de tabela, o mínimo e o final.
   Devolve tudo, custos incluídos: quem a chama decide o que sai. */
CREATE OR REPLACE FUNCTION public.bmg_beta_portaria_conta(v jsonb, p_itens jsonb, p_proposto numeric)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = ''
AS $function$
DECLARE
  k_codigos constant text[] := ARRAY['P_SAL_BASE','P_MESES','P_TSU','P_REF_DIA','P_REF_DIAS','P_SEG_AT','P_FARDA','P_SST','P_HORAS_SEM','P_SEM_ANO','P_FERIAS','P_FALTAS','P_FERIADOS','P_ACR_FER','P_ACR_NOITE','P_NOITE_INI','P_NOITE_FIM','P_ESTRUTURA','P_MARGEM','P_TAB_DIA','P_TAB_NOITE','P_IVA'];
  v_faltam text[];
  p        jsonb;
  c_horas numeric; c_ano numeric; c_valor numeric; c_dia numeric; c_noite numeric; c_fer numeric;
  sem numeric; est numeric; mar numeric; resto numeric; ni numeric; nf numeric;
  i jsonb; r jsonb;
  ini numeric; dura numeric; pausa numeric; fim numeric; hn numeric; hd numeric; vezes numeric; gente numeric; ndias numeric;
  md numeric; mn numeric; lt numeric; lc numeric; ex numeric; fer boolean;
  t_dia numeric := 0; t_noite numeric := 0; t_horas numeric := 0; t_extra numeric := 0; t_fer numeric := 0; t_tab numeric := 0;
  custo numeric; tabela numeric; minimo numeric; final numeric; estrutura numeric; margem numeric;
  linhas jsonb := '[]'::jsonb; chave jsonb := '[]'::jsonb; incompletas integer := 0;
BEGIN
  SELECT array_agg(c ORDER BY c) INTO v_faltam FROM unnest(k_codigos) c WHERE public.bmg_beta_numero(v -> c) IS NULL;
  IF v_faltam IS NOT NULL THEN RETURN jsonb_build_object('faltam', to_jsonb(v_faltam)); END IF;
  p := v;
  sem := (p ->> 'P_SEM_ANO')::numeric; est := (p ->> 'P_ESTRUTURA')::numeric; mar := (p ->> 'P_MARGEM')::numeric; resto := 1 - est - mar;
  ni := (p ->> 'P_NOITE_INI')::numeric * 60; nf := (p ->> 'P_NOITE_FIM')::numeric * 60;
  c_horas := (sem - (p ->> 'P_FERIAS')::numeric) * (p ->> 'P_HORAS_SEM')::numeric * (1 - (p ->> 'P_FALTAS')::numeric);
  IF c_horas <= 0 OR sem * (p ->> 'P_HORAS_SEM')::numeric <= 0 OR resto <= 0 OR ni > 1440 OR nf > ni THEN RETURN jsonb_build_object('faltam', to_jsonb(ARRAY['valores que não fazem sentido'])); END IF;
  c_ano := (p ->> 'P_SAL_BASE')::numeric * (p ->> 'P_MESES')::numeric * (1 + (p ->> 'P_TSU')::numeric + (p ->> 'P_SEG_AT')::numeric)
           + (p ->> 'P_REF_DIA')::numeric * (p ->> 'P_REF_DIAS')::numeric + (p ->> 'P_FARDA')::numeric + (p ->> 'P_SST')::numeric;
  c_valor := (p ->> 'P_SAL_BASE')::numeric * 12 / (sem * (p ->> 'P_HORAS_SEM')::numeric);
  c_dia := c_ano / c_horas;
  c_noite := c_valor * (p ->> 'P_ACR_NOITE')::numeric * (1 + (p ->> 'P_TSU')::numeric);
  c_fer := c_valor * (p ->> 'P_ACR_FER')::numeric * (1 + (p ->> 'P_TSU')::numeric) * (p ->> 'P_FERIADOS')::numeric / 365;

  FOR i IN SELECT x FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_itens) = 'array' THEN p_itens ELSE '[]'::jsonb END) AS x LOOP
    CONTINUE WHEN i ->> 'servico' IS DISTINCT FROM 'concierge' OR i -> 'incluido' IS DISTINCT FROM 'true'::jsonb;
    r := i -> 'rotina';
    IF i ->> 'tipo' = 'posto' THEN
      dura := public.bmg_beta_numero(i -> 'min'); gente := greatest(0, coalesce(public.bmg_beta_numero(i -> 'qtd'), 1));
      ndias := CASE WHEN jsonb_typeof(r -> 'dias') = 'array' THEN jsonb_array_length(r -> 'dias') ELSE 0 END;
      -- quantas vezes por semana
      vezes := CASE r ->> 'freq' WHEN 'diaria' THEN ndias WHEN 'semanal' THEN ndias WHEN 'quinzenal' THEN ndias / 2.0
                    WHEN 'mensal' THEN 12 / sem WHEN 'trimestral' THEN 4 / sem WHEN 'semestral' THEN 2 / sem WHEN 'anual' THEN 1 / sem END;
      IF dura IS NULL OR dura <= 0 OR dura > 1440 OR vezes IS NULL OR vezes <= 0 OR r ->> 'hora' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' OR r ->> 'hora' IS NULL THEN incompletas := incompletas + 1; CONTINUE; END IF;
      ini := substr(r ->> 'hora', 1, 2)::numeric * 60 + substr(r ->> 'hora', 4, 2)::numeric; fim := ini + dura;
      -- até cinco horas seguidas não há pausa, e um posto de 24 horas está sempre coberto
      pausa := CASE WHEN i -> 'almoco' = 'false'::jsonb AND dura > 300 AND dura < 1440 THEN least(240, greatest(0, coalesce(public.bmg_beta_numero(i -> 'pausa'), 60))) ELSE 0 END;
      hn := greatest(0, least(fim, nf) - ini) + greatest(0, least(fim, 1440 + nf) - greatest(ini, ni)) + greatest(0, fim - 1440 - ni);
      hd := greatest(0, dura - hn - pausa);
      fer := i -> 'feriados' = 'true'::jsonb;
      md := hd * gente * vezes * sem / 12 / 60; mn := hn * gente * vezes * sem / 12 / 60;
      lt := md * (p ->> 'P_TAB_DIA')::numeric + mn * (p ->> 'P_TAB_NOITE')::numeric;
      lc := (md + mn) * c_dia + mn * c_noite + CASE WHEN fer THEN (md + mn) * c_fer ELSE 0 END;
      t_dia := t_dia + md; t_noite := t_noite + mn; t_horas := t_horas + (md + mn) * c_dia; t_fer := t_fer + CASE WHEN fer THEN (md + mn) * c_fer ELSE 0 END; t_tab := t_tab + lt;
      linhas := linhas || jsonb_build_object('id', i ->> 'id', 'dia', round(md, 4), 'noite', round(mn, 4), 'tabela', round(lt, 6), 'custo', round(lc, 6));
      chave := chave || jsonb_build_array(jsonb_build_array('t', ini, dura, pausa, gente, round(vezes, 6), fer));
    ELSE
      ex := public.bmg_beta_numero(i -> 'custo');
      IF ex IS NULL OR ex < 0 THEN incompletas := incompletas + 1; CONTINUE; END IF;
      t_extra := t_extra + ex; t_tab := t_tab + ex / resto;
      linhas := linhas || jsonb_build_object('id', i ->> 'id', 'dia', 0, 'noite', 0, 'tabela', round(ex / resto, 6), 'custo', round(ex, 6));
      chave := chave || jsonb_build_array(jsonb_build_array('e', ex));
    END IF;
  END LOOP;

  custo := t_horas + t_noite * c_noite + t_fer + t_extra;
  tabela := round(t_tab, 2); minimo := round(custo / resto, 2);
  final := CASE WHEN p_proposto > 0 THEN round(p_proposto, 2) ELSE tabela END;
  estrutura := final * est; margem := final - custo - estrutura;
  RETURN jsonb_build_object(
    'horas_dia', t_dia, 'horas_noite', t_noite, 'tabela', tabela, 'final', final, 'desconto', final < tabela, 'incompletas', incompletas,
    'iva', (p ->> 'P_IVA')::numeric * 100, 'linhas', linhas,
    'estado', CASE WHEN final <= 0 OR linhas = '[]'::jsonb THEN 'vazio' WHEN final < custo THEN 'bloqueado' WHEN final < minimo THEN 'aprovacao' ELSE 'pode' END,
    'chave', md5((SELECT coalesce(jsonb_agg(z ORDER BY z::text), '[]'::jsonb)::text FROM jsonb_array_elements(chave) z)),
    'custos', jsonb_build_object('horas', t_horas, 'noite', t_noite * c_noite, 'feriados', t_fer, 'extras', t_extra, 'custo', custo, 'minimo', minimo,
                                 'estrutura', estrutura, 'margem', margem, 'margem_pct', CASE WHEN final > 0 THEN margem / final ELSE 0 END, 'hora_dia', c_dia, 'hora_noite', c_noite, 'hora_feriado', c_fer));
END;
$function$;

-- ---------- 3. O que a gerência aprovou, e com que valores se fez cada proposta ----------
CREATE TABLE IF NOT EXISTS public.bmg_beta_aprovacoes (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL,
  negocio_id      uuid NOT NULL,
  servico         text NOT NULL DEFAULT 'concierge',
  -- os turnos, os extras e os feriados que se aprovaram: se mudarem, volta a pedir-se
  chave           text NOT NULL,
  tabela          numeric(12, 2) NOT NULL,
  preco           numeric(12, 2) NOT NULL CHECK (preco > 0),
  motivo          text NOT NULL CHECK (length(btrim(motivo)) BETWEEN 3 AND 1000),
  pedido_por      uuid NULL, pedido_nome text NULL, pedido_em timestamptz NOT NULL DEFAULT now(),
  aprovado        boolean NULL,
  decidido_por    uuid NULL, decidido_nome text NULL, decidido_em timestamptz NULL,
  nota            text NULL CHECK (length(nota) <= 1000),
  CONSTRAINT bmg_beta_aprovacoes_decidida CHECK ((aprovado IS NULL) = (decidido_em IS NULL)),
  CONSTRAINT bmg_beta_aprovacoes_negocio_fkey FOREIGN KEY (negocio_id, organization_id) REFERENCES public.bmg_beta_negocios (id, organization_id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS bmg_beta_aprovacoes_negocio_idx ON public.bmg_beta_aprovacoes (negocio_id, pedido_em DESC);
CREATE INDEX IF NOT EXISTS bmg_beta_aprovacoes_por_decidir_idx ON public.bmg_beta_aprovacoes (organization_id) WHERE aprovado IS NULL;
ALTER TABLE public.bmg_beta_aprovacoes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bmg_beta_aprovacoes FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.bmg_beta_aprovacoes TO service_role;
GRANT SELECT ON public.bmg_beta_aprovacoes TO authenticated;
DROP POLICY IF EXISTS bmg_beta_aprovacoes_ler ON public.bmg_beta_aprovacoes;
CREATE POLICY bmg_beta_aprovacoes_ler ON public.bmg_beta_aprovacoes FOR SELECT TO authenticated USING ((SELECT public.bmg_beta_pode_editar(organization_id)));
COMMENT ON TABLE public.bmg_beta_aprovacoes IS 'BMG Beta: pedidos para vender abaixo do preço mínimo e o que a gerência decidiu. Não leva custos. Só se escreve pelas funções.';

CREATE TABLE IF NOT EXISTS public.bmg_beta_propostas_contas (
  proposta_id     uuid NOT NULL REFERENCES public.bmg_beta_propostas (id) ON DELETE CASCADE,
  servico         text NOT NULL,
  organization_id uuid NOT NULL,
  parametros      jsonb NOT NULL,
  itens           jsonb NOT NULL,
  conta           jsonb NOT NULL,
  motivo          text NULL,
  aprovacao_id    uuid NULL REFERENCES public.bmg_beta_aprovacoes (id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (proposta_id, servico)
);
CREATE INDEX IF NOT EXISTS bmg_beta_propostas_contas_org_idx ON public.bmg_beta_propostas_contas (organization_id);
CREATE INDEX IF NOT EXISTS bmg_beta_propostas_contas_aprovacao_idx ON public.bmg_beta_propostas_contas (aprovacao_id) WHERE aprovacao_id IS NOT NULL;
ALTER TABLE public.bmg_beta_propostas_contas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bmg_beta_propostas_contas FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.bmg_beta_propostas_contas TO service_role;
GRANT SELECT ON public.bmg_beta_propostas_contas TO authenticated;
DROP POLICY IF EXISTS bmg_beta_propostas_contas_ler ON public.bmg_beta_propostas_contas;
CREATE POLICY bmg_beta_propostas_contas_ler ON public.bmg_beta_propostas_contas FOR SELECT TO authenticated USING ((SELECT public.bmg_beta_gerencia(organization_id)));
COMMENT ON TABLE public.bmg_beta_propostas_contas IS 'BMG Beta: com que parâmetros e contas seguiu cada proposta. Tem custos: só a gerência a lê. Mudar a tabela não a muda.';

/* A aprovação que serve para estes turnos a este preço: a mesma coisa, pelo mesmo valor ou mais. */
CREATE OR REPLACE FUNCTION public.bmg_beta_aprovacao_serve(p_negocio uuid, p_chave text, p_preco numeric)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT a.id FROM public.bmg_beta_aprovacoes a WHERE a.negocio_id = p_negocio AND a.aprovado AND a.chave = p_chave AND a.preco <= p_preco ORDER BY a.decidido_em DESC LIMIT 1
$function$;

CREATE OR REPLACE FUNCTION public.bmg_beta_orcamento_conta(p_negocio uuid, p_itens jsonb, p_proposto numeric DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_org uuid; r jsonb; v_ger boolean; a public.bmg_beta_aprovacoes%ROWTYPE;
BEGIN
  SELECT n.organization_id INTO v_org FROM public.bmg_beta_negocios n WHERE n.id = p_negocio AND n.deleted_at IS NULL;
  IF v_org IS NULL OR public.bmg_beta_pode_editar(v_org) IS NOT TRUE THEN RAISE EXCEPTION 'BMS104: só a BMG Services faz orçamentos.' USING ERRCODE = '42501'; END IF;
  IF octet_length(p_itens::text) > 1000000 THEN RAISE EXCEPTION 'BMS710: o orçamento tem linhas a mais.' USING ERRCODE = '23514'; END IF;
  v_ger := public.bmg_beta_gerencia(v_org);
  r := public.bmg_beta_portaria_conta(public.bmg_beta_parametros_em(v_org, 'concierge', (now() AT TIME ZONE 'Europe/Lisbon')::date), p_itens, p_proposto);
  IF r ? 'faltam' THEN RETURN jsonb_build_object('gerencia', v_ger, 'faltam', CASE WHEN v_ger THEN r -> 'faltam' ELSE '[]'::jsonb END); END IF;
  -- o último pedido deste orçamento, tal como está
  SELECT * INTO a FROM public.bmg_beta_aprovacoes x WHERE x.negocio_id = p_negocio AND x.chave = r ->> 'chave' AND x.preco <= (r ->> 'final')::numeric
   ORDER BY (x.aprovado IS TRUE) DESC, x.pedido_em DESC LIMIT 1;
  IF NOT v_ger THEN
    r := (r - 'custos') || jsonb_build_object('linhas', (SELECT coalesce(jsonb_agg(l - 'custo'), '[]'::jsonb) FROM jsonb_array_elements(r -> 'linhas') l));
  END IF;
  RETURN (r - 'chave') || jsonb_build_object('gerencia', v_ger, 'pedido', CASE WHEN a.id IS NOT NULL THEN jsonb_build_object('id', a.id, 'preco', a.preco, 'motivo', a.motivo, 'pedido_nome', a.pedido_nome, 'pedido_em', a.pedido_em,
    'aprovado', a.aprovado, 'decidido_nome', a.decidido_nome, 'decidido_em', a.decidido_em, 'nota', a.nota) END);
END;
$function$;

CREATE OR REPLACE FUNCTION public.bmg_beta_quem_sou()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$ SELECT left(coalesce(nullif(btrim(u.name), ''), u.email), 200) FROM public.anew_users u WHERE u.auth_user_id = (SELECT auth.uid()) LIMIT 1 $function$;

/* Pedir para vender abaixo do mínimo. A gerência, ao pedir, aprova logo. */
CREATE OR REPLACE FUNCTION public.bmg_beta_aprovacao_pedir(p_negocio uuid, p_itens jsonb, p_proposto numeric, p_motivo text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_org uuid; r jsonb; v_id uuid; v_ger boolean;
BEGIN
  SELECT n.organization_id INTO v_org FROM public.bmg_beta_negocios n WHERE n.id = p_negocio AND n.deleted_at IS NULL FOR UPDATE;
  IF v_org IS NULL OR public.bmg_beta_pode_editar(v_org) IS NOT TRUE THEN RAISE EXCEPTION 'BMS104: só a BMG Services faz orçamentos.' USING ERRCODE = '42501'; END IF;
  IF length(btrim(coalesce(p_motivo, ''))) < 3 THEN RAISE EXCEPTION 'BMS711: escreve o motivo do desconto.' USING ERRCODE = '23514'; END IF;
  r := public.bmg_beta_portaria_conta(public.bmg_beta_parametros_em(v_org, 'concierge', (now() AT TIME ZONE 'Europe/Lisbon')::date), p_itens, p_proposto);
  IF r ->> 'estado' = 'bloqueado' THEN RAISE EXCEPTION 'BMS712: este preço está abaixo do custo. Não pode ser enviado nem aprovado.' USING ERRCODE = '23514'; END IF;
  IF r ->> 'estado' IS DISTINCT FROM 'aprovacao' OR (r ->> 'incompletas')::integer > 0 THEN RAISE EXCEPTION 'BMS713: este orçamento não precisa de aprovação, ou ainda lhe falta alguma coisa.' USING ERRCODE = '23514'; END IF;
  v_ger := public.bmg_beta_gerencia(v_org);
  -- um pedido novo substitui o que ainda estava por decidir
  DELETE FROM public.bmg_beta_aprovacoes WHERE negocio_id = p_negocio AND aprovado IS NULL;
  INSERT INTO public.bmg_beta_aprovacoes (organization_id, negocio_id, chave, tabela, preco, motivo, pedido_por, pedido_nome, aprovado, decidido_por, decidido_nome, decidido_em)
  VALUES (v_org, p_negocio, r ->> 'chave', (r ->> 'tabela')::numeric, (r ->> 'final')::numeric, left(btrim(p_motivo), 1000), auth.uid(), public.bmg_beta_quem_sou(),
          CASE WHEN v_ger THEN true END, CASE WHEN v_ger THEN auth.uid() END, CASE WHEN v_ger THEN public.bmg_beta_quem_sou() END, CASE WHEN v_ger THEN now() END)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.bmg_beta_aprovacao_decidir(p_id uuid, p_sim boolean, p_nota text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE a public.bmg_beta_aprovacoes%ROWTYPE;
BEGIN
  SELECT * INTO a FROM public.bmg_beta_aprovacoes WHERE id = p_id FOR UPDATE;
  IF NOT FOUND OR public.bmg_beta_gerencia(a.organization_id) IS NOT TRUE THEN RAISE EXCEPTION 'BMS714: só a gerência decide.' USING ERRCODE = '42501'; END IF;
  IF p_sim IS NULL OR a.aprovado IS NOT NULL THEN RAISE EXCEPTION 'BMS714: este pedido já foi decidido.' USING ERRCODE = '23514'; END IF;
  UPDATE public.bmg_beta_aprovacoes SET aprovado = p_sim, decidido_por = auth.uid(), decidido_nome = public.bmg_beta_quem_sou(), decidido_em = now(), nota = nullif(left(btrim(coalesce(p_nota, '')), 1000), '') WHERE id = p_id;
END;
$function$;

-- ---------- 4. Número, versão e quem fecha ----------
ALTER TABLE public.bmg_beta_propostas ADD COLUMN IF NOT EXISTS numero integer, ADD COLUMN IF NOT EXISTS versao integer;
WITH n AS (SELECT p.negocio_id, p.organization_id, row_number() OVER (PARTITION BY p.organization_id ORDER BY min(p.created_at), p.negocio_id) AS num FROM public.bmg_beta_propostas p GROUP BY 1, 2),
     v AS (SELECT p.id, n.num, row_number() OVER (PARTITION BY p.negocio_id ORDER BY p.created_at, p.id) AS ver FROM public.bmg_beta_propostas p JOIN n ON n.negocio_id = p.negocio_id)
UPDATE public.bmg_beta_propostas p SET numero = v.num, versao = v.ver FROM v WHERE v.id = p.id AND p.numero IS NULL AND NOT EXISTS (SELECT 1 FROM public.bmg_beta_propostas z WHERE z.numero IS NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS bmg_beta_propostas_versao_idx ON public.bmg_beta_propostas (negocio_id, versao);

CREATE OR REPLACE FUNCTION public.bmg_beta_trg_proposta_numero()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('bmg_beta_proposta_numero:' || NEW.organization_id::text));
  SELECT max(p.numero), coalesce(max(p.versao), 0) + 1 INTO NEW.numero, NEW.versao FROM public.bmg_beta_propostas p WHERE p.negocio_id = NEW.negocio_id;
  IF NEW.numero IS NULL THEN SELECT coalesce(max(p.numero), 0) + 1 INTO NEW.numero FROM public.bmg_beta_propostas p WHERE p.organization_id = NEW.organization_id; END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS bmg_beta_propostas_numero ON public.bmg_beta_propostas;
CREATE TRIGGER bmg_beta_propostas_numero BEFORE INSERT ON public.bmg_beta_propostas FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_proposta_numero();

ALTER TABLE public.bmg_beta_negocios ADD COLUMN IF NOT EXISTS fecha_pessoa_id uuid NULL REFERENCES public.pessoas (id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS bmg_beta_negocios_fecha_idx ON public.bmg_beta_negocios (fecha_pessoa_id) WHERE fecha_pessoa_id IS NOT NULL;
COMMENT ON COLUMN public.bmg_beta_negocios.fecha_pessoa_id IS 'Quem fecha o negócio. Escolhe-se antes de enviar a proposta; depois só a gerência muda.';

CREATE OR REPLACE FUNCTION public.bmg_beta_trg_negocio_fecha()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF NEW.fecha_pessoa_id IS NOT DISTINCT FROM OLD.fecha_pessoa_id OR auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF NEW.fecha_pessoa_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.pessoas p WHERE p.id = NEW.fecha_pessoa_id AND p.deleted_at IS NULL AND p.organization_id = ANY ((SELECT e.empresas FROM public.bmg_beta_ponto_empresas(NEW.organization_id) e)::uuid[])) THEN
    RAISE EXCEPTION 'BMS644: essa pessoa já não está na lista.' USING ERRCODE = '23514';
  END IF;
  IF OLD.fecha_pessoa_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.bmg_beta_propostas p WHERE p.negocio_id = NEW.id) AND public.bmg_beta_gerencia(NEW.organization_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'BMS715: a proposta já seguiu. Só a gerência muda quem fecha.' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS bmg_beta_negocios_fecha ON public.bmg_beta_negocios;
CREATE TRIGGER bmg_beta_negocios_fecha BEFORE UPDATE OF fecha_pessoa_id ON public.bmg_beta_negocios FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_negocio_fecha();

-- quem angariou, a mesma regra: depois de a proposta seguir só a gerência troca ou tira
CREATE OR REPLACE FUNCTION public.bmg_beta_trg_indicacao_presa()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF OLD.negocio_id IS NOT NULL AND auth.uid() IS NOT NULL AND (TG_OP = 'DELETE' OR NEW.quem_pessoa_id IS DISTINCT FROM OLD.quem_pessoa_id)
     AND EXISTS (SELECT 1 FROM public.bmg_beta_propostas p WHERE p.negocio_id = OLD.negocio_id) AND public.bmg_beta_gerencia(OLD.organization_id) IS NOT TRUE THEN
    RAISE EXCEPTION 'BMS715: a proposta já seguiu. Só a gerência muda quem trouxe.' USING ERRCODE = '42501';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$function$;
DROP TRIGGER IF EXISTS bmg_beta_indicacoes_presa ON public.bmg_beta_indicacoes;
CREATE TRIGGER bmg_beta_indicacoes_presa BEFORE DELETE OR UPDATE OF quem_pessoa_id ON public.bmg_beta_indicacoes FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_indicacao_presa();

-- ---------- 5. O travão ao enviar ----------
CREATE OR REPLACE FUNCTION public.bmg_beta_trg_proposta_conta()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_valor numeric; v_itens jsonb; d jsonb; v jsonb; r jsonb; v_final numeric; v_apr uuid; v_motivo text; v_meus integer; v_dele integer;
BEGIN
  IF NEW.periodicidade = 'Única' THEN RETURN NULL; END IF;
  SELECT sum((l ->> 'valor')::numeric), coalesce(jsonb_agg(l -> 'itens') -> 0, '[]'::jsonb) INTO v_valor, v_itens FROM jsonb_array_elements(NEW.linhas) l WHERE l ->> 'servico' = 'concierge';
  IF v_valor IS NULL THEN RETURN NULL; END IF;
  v := public.bmg_beta_parametros_em(NEW.organization_id, 'concierge', (now() AT TIME ZONE 'Europe/Lisbon')::date);
  -- sem os valores da casa ainda não há modelo: segue como antes
  IF v = '{}'::jsonb THEN RETURN NULL; END IF;
  SELECT o.dados INTO d FROM public.bmg_beta_orcamentos o WHERE o.negocio_id = NEW.negocio_id;
  IF d IS NULL THEN RAISE EXCEPTION 'BMS716: o orçamento ainda não ficou guardado. Espera um instante e envia outra vez.' USING ERRCODE = '23514'; END IF;
  r := public.bmg_beta_portaria_conta(v, d -> 'itens', public.bmg_beta_numero(d #> '{portaria,proposto}'));
  IF r ? 'faltam' THEN RAISE EXCEPTION 'BMS717: faltam valores da portaria. A gerência tem de os completar.' USING ERRCODE = '23514'; END IF;
  v_final := (r ->> 'final')::numeric;
  SELECT count(*) INTO v_meus FROM jsonb_array_elements(d -> 'itens') i WHERE i ->> 'servico' = 'concierge' AND i -> 'incluido' = 'true'::jsonb;
  -- o que segue é o que se calculou: as mesmas linhas, pelo mesmo total e com os mesmos turnos
  SELECT count(*) INTO v_dele FROM jsonb_array_elements(CASE WHEN jsonb_typeof(v_itens) = 'array' THEN v_itens ELSE '[]'::jsonb END) x;
  IF (r ->> 'incompletas')::integer > 0 OR v_final <> v_valor OR v_meus <> v_dele
     OR (SELECT count(*) FROM jsonb_array_elements(d -> 'itens') i WHERE i ->> 'servico' = 'concierge' AND i ->> 'tipo' = 'posto' AND i -> 'incluido' = 'true'::jsonb
          AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(v_itens) x WHERE x ->> 'nome' = left(btrim(i ->> 'nome'), 200) AND x ->> 'hora' = i #>> '{rotina,hora}' AND x ->> 'freq' = i #>> '{rotina,freq}'
                            AND public.bmg_beta_numero(x -> 'min') = public.bmg_beta_numero(i -> 'min') AND public.bmg_beta_numero(x -> 'qtd') = public.bmg_beta_numero(i -> 'qtd'))) > 0 THEN
    RAISE EXCEPTION 'BMS718: as contas da portaria mudaram entretanto. Abre esse passo, confirma o preço e envia outra vez.' USING ERRCODE = '23514';
  END IF;
  v_motivo := nullif(btrim(coalesce(d #>> '{portaria,motivo}', '')), '');
  IF r ->> 'estado' = 'bloqueado' THEN RAISE EXCEPTION 'BMS712: o preço da portaria está abaixo do custo. Não pode ser enviado.' USING ERRCODE = '23514'; END IF;
  IF (r ->> 'desconto')::boolean AND length(coalesce(v_motivo, '')) < 3 THEN RAISE EXCEPTION 'BMS711: escreve o motivo do desconto da portaria.' USING ERRCODE = '23514'; END IF;
  IF r ->> 'estado' = 'aprovacao' THEN
    v_apr := public.bmg_beta_aprovacao_serve(NEW.negocio_id, r ->> 'chave', v_final);
    IF v_apr IS NULL THEN RAISE EXCEPTION 'BMS719: este preço precisa da aprovação da gerência.' USING ERRCODE = '23514'; END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.bmg_beta_negocios n WHERE n.id = NEW.negocio_id AND n.fecha_pessoa_id IS NOT NULL) THEN RAISE EXCEPTION 'BMS720: falta dizer quem fecha este negócio.' USING ERRCODE = '23514'; END IF;
  IF d #> '{portaria,semAngariador}' IS DISTINCT FROM 'true'::jsonb AND NOT EXISTS (SELECT 1 FROM public.bmg_beta_indicacoes x WHERE x.negocio_id = NEW.negocio_id) THEN RAISE EXCEPTION 'BMS721: falta dizer quem trouxe este negócio.' USING ERRCODE = '23514'; END IF;
  INSERT INTO public.bmg_beta_propostas_contas (proposta_id, servico, organization_id, parametros, itens, conta, motivo, aprovacao_id)
  VALUES (NEW.id, 'concierge', NEW.organization_id, v, (SELECT jsonb_agg(i) FROM jsonb_array_elements(d -> 'itens') i WHERE i ->> 'servico' = 'concierge' AND i -> 'incluido' = 'true'::jsonb), r, v_motivo, v_apr);
  RETURN NULL;
END;
$function$;
DROP TRIGGER IF EXISTS bmg_beta_propostas_conta ON public.bmg_beta_propostas;
CREATE TRIGGER bmg_beta_propostas_conta AFTER INSERT ON public.bmg_beta_propostas FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_proposta_conta();

-- ---------- 6. Orçamento livre ----------
CREATE OR REPLACE FUNCTION public.bmg_beta_trg_proposta_levantamento()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_ed  uuid;
  m     record;
BEGIN
  -- feito à mão, sem ver o edifício primeiro
  IF NEW.periodicidade <> 'Única' AND EXISTS (SELECT 1 FROM public.bmg_beta_orcamentos o WHERE o.negocio_id = NEW.negocio_id AND o.dados -> 'livre' = 'true'::jsonb) THEN RETURN NEW; END IF;
  SELECT x.edificio_id INTO v_ed FROM public.bmg_beta_negocios x WHERE x.id = NEW.negocio_id;
  IF v_ed IS NULL THEN
    RAISE EXCEPTION 'BMS301: falta o levantamento. Escolhe o edifício e regista as áreas e os equipamentos antes de orçamentar.' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO m FROM public.bmg_beta_edificio_medidas(ARRAY[v_ed]);
  IF m IS NULL THEN
    RAISE EXCEPTION 'BMS301: o edifício deste negócio já não existe. Escolhe outro antes de orçamentar.' USING ERRCODE = '23514';
  END IF;
  IF NEW.periodicidade <> 'Única' AND NEW.linhas @> '[{"servico":"limpeza"}]' AND m.m2 <= 0 THEN
    RAISE EXCEPTION 'BMS301: para orçamentar a limpeza faltam as áreas do edifício.' USING ERRCODE = '23514';
  END IF;
  IF NEW.periodicidade <> 'Única' AND NEW.linhas @> '[{"servico":"manutencao"}]' AND m.equipamentos = 0 THEN
    RAISE EXCEPTION 'BMS301: para orçamentar a manutenção faltam os equipamentos do edifício.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;

-- ---------- 7. Quem pode chamar o quê ----------
REVOKE ALL ON FUNCTION public.bmg_beta_parametros_em(uuid, text, date), public.bmg_beta_portaria_conta(jsonb, jsonb, numeric), public.bmg_beta_aprovacao_serve(uuid, text, numeric), public.bmg_beta_numero(jsonb), public.bmg_beta_quem_sou(),
  public.bmg_beta_trg_proposta_numero(), public.bmg_beta_trg_negocio_fecha(), public.bmg_beta_trg_indicacao_presa(), public.bmg_beta_trg_proposta_conta(), public.bmg_beta_trg_proposta_levantamento() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_beta_gerencia(uuid), public.bmg_beta_orcamento_conta(uuid, jsonb, numeric), public.bmg_beta_aprovacao_pedir(uuid, jsonb, numeric, text), public.bmg_beta_aprovacao_decidir(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bmg_beta_gerencia(uuid), public.bmg_beta_orcamento_conta(uuid, jsonb, numeric), public.bmg_beta_aprovacao_pedir(uuid, jsonb, numeric, text), public.bmg_beta_aprovacao_decidir(uuid, boolean, text) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
