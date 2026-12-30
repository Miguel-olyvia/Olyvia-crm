-- ==============================================================================
-- BMG Services: a conta dos feriados na portaria (30/12/2026)
-- ==============================================================================
--  Feriados por ano × horas do turno × o que custa a hora de feriado, mais a margem, a dividir por 12. É isto que se soma à avença do mês.
--  O valor da hora de feriado muda-se em «Valores da casa».
-- As propostas que já seguiram não mudam. Os orçamentos por enviar fazem a conta outra vez quando se abrem.
-- Pode correr mais do que uma vez. Precisa do SQL «BMG 61C». Substitui a conta do «BMG 67».
-- SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regprocedure('public.bmg_beta_portaria_conta(jsonb, jsonb, numeric)') IS NULL OR to_regprocedure('public.bmg_beta_numero(jsonb)') IS NULL THEN RAISE EXCEPTION 'G1: falta correr o SQL «BMG 61C».'; END IF;
END;
$guardas$;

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
  md numeric; mn numeric; lt numeric; lc numeric; lf numeric; cf numeric; nfer numeric; semana numeric; ex numeric; fer boolean;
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
  -- o que se paga por cada hora trabalhada num feriado. Enquanto a casa não o escrever, é o acréscimo sobre a hora do salário
  c_fer := coalesce(public.bmg_beta_numero(p -> 'P_FER_HORA'), c_valor * (p ->> 'P_ACR_FER')::numeric * (1 + (p ->> 'P_TSU')::numeric));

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
      lc := (md + mn) * c_dia + mn * c_noite;
      -- feriados por ano × horas do turno × pessoas × o que custa a hora de feriado, a dividir pelos 12 meses. O preço leva a mesma margem do resto.
      -- Quem cobre a semana de trabalho conta os feriados todos. Quando o mesmo posto se reparte por turnos de dias diferentes, repartem-se por eles.
      nfer := 0;
      IF fer THEN
        semana := CASE WHEN r ->> 'freq' IN ('diaria', 'semanal') THEN (
          SELECT count(DISTINCT d) FROM (
            SELECT z -> 'rotina' -> 'dias' AS dias, substr(z -> 'rotina' ->> 'hora', 1, 2)::numeric * 60 + substr(z -> 'rotina' ->> 'hora', 4, 2)::numeric AS de, public.bmg_beta_numero(z -> 'min') AS dura2
              FROM jsonb_array_elements(p_itens) AS z
             WHERE z ->> 'servico' = 'concierge' AND z ->> 'tipo' = 'posto' AND z -> 'incluido' = 'true'::jsonb AND z -> 'feriados' = 'true'::jsonb AND z -> 'rotina' ->> 'freq' IN ('diaria', 'semanal')
               AND z -> 'rotina' ->> 'hora' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' AND jsonb_typeof(z -> 'rotina' -> 'dias') = 'array' AND public.bmg_beta_numero(z -> 'min') BETWEEN 1 AND 1440
             OFFSET 0) t, jsonb_array_elements(t.dias) d
           WHERE mod(t.de - ini + 1440, 1440) < dura OR mod(ini - t.de + 1440, 1440) < t.dura2) ELSE 7 END;
        nfer := (p ->> 'P_FERIADOS')::numeric * least(1, vezes / CASE WHEN semana >= 5 THEN semana ELSE 7 END);
      END IF;
      cf := nfer * (hd + hn) / 60 * gente * c_fer / 12;
      lf := CASE WHEN lc > 0 THEN lt * cf / lc ELSE 0 END;
      lt := lt + lf; lc := lc + cf;
      t_dia := t_dia + md; t_noite := t_noite + mn; t_horas := t_horas + (md + mn) * c_dia; t_fer := t_fer + cf; t_tab := t_tab + lt;
      linhas := linhas || jsonb_build_object('id', i ->> 'id', 'dia', round(md, 4), 'noite', round(mn, 4), 'tabela', round(lt, 6), 'feriado', round(lf, 2), 'dias_feriado', round(nfer, 1), 'custo', round(lc, 6));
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

-- O valor da hora de feriado é da casa e não está aqui: escreve-se em «Valores da casa» (código P_FER_HORA).

COMMIT;
SELECT 'Pronto: os feriados contam por inteiro.' AS resultado;
