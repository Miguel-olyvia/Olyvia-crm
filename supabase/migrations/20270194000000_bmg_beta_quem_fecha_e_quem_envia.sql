-- ==============================================================================
-- BMG Services: quem fecha é quem envia (30/12/2026)
-- ==============================================================================
--  1. Ao enviar uma proposta, «quem fecha» fica a ser a pessoa da conta que a envia. Se já lá estava alguém, não muda.
--  2. Deixa de ser obrigatório: uma conta sem ficha de pessoa também envia.
-- Pode correr mais do que uma vez. Precisa do SQL «BMG 61C».
-- SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regprocedure('public.bmg_beta_trg_proposta_conta()') IS NULL OR to_regprocedure('public.bmg_beta_ponto_eu(uuid)') IS NULL OR to_regprocedure('public.bmg_beta_membro(uuid)') IS NULL THEN
    RAISE EXCEPTION 'G1: falta correr o SQL «BMG 61C».';
  END IF;
END;
$guardas$;

CREATE OR REPLACE FUNCTION public.bmg_beta_trg_proposta_fecha()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_eu uuid;
BEGIN
  IF auth.uid() IS NULL OR public.bmg_beta_membro(NEW.organization_id) IS NOT TRUE THEN RETURN NULL; END IF;
  SELECT e.pessoa INTO v_eu FROM public.bmg_beta_ponto_eu(NEW.organization_id) e;
  IF v_eu IS NOT NULL THEN UPDATE public.bmg_beta_negocios SET fecha_pessoa_id = v_eu WHERE id = NEW.negocio_id AND fecha_pessoa_id IS NULL; END IF;
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.bmg_beta_trg_proposta_fecha() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS bmg_beta_propostas_fecha ON public.bmg_beta_propostas;
CREATE TRIGGER bmg_beta_propostas_fecha AFTER INSERT ON public.bmg_beta_propostas FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_proposta_fecha();

-- o travão da portaria, igual ao que estava, sem a exigência de escolher quem fecha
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
  IF d #> '{portaria,semAngariador}' IS DISTINCT FROM 'true'::jsonb AND NOT EXISTS (SELECT 1 FROM public.bmg_beta_indicacoes x WHERE x.negocio_id = NEW.negocio_id) THEN RAISE EXCEPTION 'BMS721: falta dizer quem trouxe este negócio.' USING ERRCODE = '23514'; END IF;
  INSERT INTO public.bmg_beta_propostas_contas (proposta_id, servico, organization_id, parametros, itens, conta, motivo, aprovacao_id)
  VALUES (NEW.id, 'concierge', NEW.organization_id, v, (SELECT jsonb_agg(i) FROM jsonb_array_elements(d -> 'itens') i WHERE i ->> 'servico' = 'concierge' AND i -> 'incluido' = 'true'::jsonb), r, v_motivo, v_apr);
  RETURN NULL;
END;
$function$;

COMMENT ON COLUMN public.bmg_beta_negocios.fecha_pessoa_id IS 'Quem fecha o negócio: a pessoa da conta que enviou a primeira proposta.';
COMMIT;
SELECT 'Pronto: quem envia é quem fecha.' AS resultado;
