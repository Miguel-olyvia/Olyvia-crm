-- ==============================================================================
-- 20270138610000 — Controlo de Gestão: cg_ler_qualidade (cartão «Qualidade dos dados», separador Ligações)
-- ==============================================================================
-- Aprovado pelo utilizador (11/12/2026, plano-cg-qualidade-prazos-dividas-cache.md, melhoria 1). Só funções do CG (cg_*);
-- lê os outros módulos, não lhes mexe.
--
-- 1. cg_ler_qualidade(p_org) — função NOVA, só contagens (nunca nomes nem valores):
--      pessoas_sem_retribuicao: { n, tecnicas, escritorio, total }
--        pessoas ativas = não apagadas e sem saída (data_saida nula ou >= hoje), como fn_rh_pessoa_tecnica;
--        retribuição em vigor = a mesma regra de i.com.custo em cg_ler_saude (pessoas_retribuicoes não apagada,
--        valido_de <= hoje e valido_ate nulo ou >= hoje); técnica = fn_rh_pessoa_tecnica; escritório = as restantes.
--        Uma contagem de dados em falta não revela salários: serve também a quem não tem hr.pessoas.retribuicao.view
--        (para quem o painel mostra todos os €/h vazios).
--      meses_processados: períodos distintos em hr_processamento_resultados (0 = nenhum mês processado no RH).
--      gerado_em.
--    Mesmo gate das outras cg_* (cg_contexto → 42501). Leitura secundária leve (CG_SECUNDARIAS).
-- 2. cg_servidor_ler — só acrescenta 'cg_ler_qualidade' à lista de funções permitidas (análise diária no servidor).
--    Parte da definição VIVA no ramo RH (pg_get_functiondef, 11/12): md5 7152bef787744b6947b6f0d8246a2ce7.
--    CREATE OR REPLACE mantém os GRANTs (só service_role).
-- Reversão: DROP FUNCTION public.cg_ler_qualidade(uuid); repor cg_servidor_ler com o md5 acima (lista sem o nome novo).
--
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================
SET lock_timeout = '5s';

-- ------------------------------------------------------------------ cg_ler_qualidade (nova)
CREATE OR REPLACE FUNCTION public.cg_ler_qualidade(p_org uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  PERFORM public.cg_contexto(p_org);
  RETURN (
    with
    pe as (select p.id,
                  public.fn_rh_pessoa_tecnica(p_org, p.id) tecnica,
                  exists (select 1 from public.pessoas_retribuicoes r
                           where r.pessoa_id = p.id and r.organization_id = p_org and r.deleted_at is null
                             and r.valido_de <= current_date and (r.valido_ate is null or r.valido_ate >= current_date)) com_ret
             from public.pessoas p
            where p.organization_id = p_org and p.deleted_at is null
              and (p.data_saida is null or p.data_saida >= current_date))
    select jsonb_build_object(
      'pessoas_sem_retribuicao', (select jsonb_build_object(
          'n',          count(*) filter (where not com_ret),
          'tecnicas',   count(*) filter (where not com_ret and tecnica),
          'escritorio', count(*) filter (where not com_ret and not tecnica),
          'total',      count(*)) from pe),
      'meses_processados', (select count(distinct h.periodo_id) from public.hr_processamento_resultados h where h.organization_id = p_org),
      'gerado_em', now()
    )
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.cg_ler_qualidade(uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.cg_ler_qualidade(uuid) TO authenticated;

-- ------------------------------------------------------------------ cg_servidor_ler (só a lista)
CREATE OR REPLACE FUNCTION public.cg_servidor_ler(p_fn text, p_org uuid, p_user uuid, p_args jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE v jsonb;
BEGIN
  IF p_fn IS NULL OR p_fn NOT IN ('cg_ler_base', 'cg_ler_oficios', 'cg_ler_saude', 'cg_ler_fontes', 'cg_ler_funil', 'cg_ler_operacao',
                                  'cg_ler_compras', 'cg_ler_agentes', 'cg_ler_equipamentos_obras', 'cg_an_acoes_listar', 'cg_an_memoria_ler', 'cg_ler_qualidade') THEN
    RAISE EXCEPTION 'Função não permitida.' USING ERRCODE = '22023';
  END IF;
  IF p_org IS NULL OR p_user IS NULL THEN
    RAISE EXCEPTION 'Faltam a organização ou a pessoa.' USING ERRCODE = '22023';
  END IF;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', p_user::text, true);
  -- 20270136400000: retirado o set_config('statement_timeout', '60s', true) que estava aqui. Dentro da própria instrução não
  -- tem efeito (o limite da instrução já está armado quando a função corre). Cada leitura fica com o limite da ligação do
  -- PostgREST (authenticator, 8 s; service_role não tem limite próprio). A análise do dia tem de caber em 8 s por leitura
  -- (hoje cabe: cg_ler_base é a mais lenta, ~2 s na Mudelar).
  IF p_fn = 'cg_ler_base' THEN
    v := public.cg_ler_base(p_org, coalesce((p_args ->> 'sem_oficios')::boolean, false));
  ELSIF p_fn = 'cg_an_memoria_ler' THEN
    v := public.cg_an_memoria_ler(p_org, p_args ->> 'chave');
  ELSE
    EXECUTE format('SELECT to_jsonb(public.%I($1))', p_fn) INTO v USING p_org;
  END IF;
  RETURN v;
END;
$function$
;
