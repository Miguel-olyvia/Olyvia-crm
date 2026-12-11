-- ==============================================================================
-- 20270138620000 — Controlo de Gestão: cg_ler_prazos (cartão «Prazos das obras», separador Obras)
-- ==============================================================================
-- Aprovado pelo utilizador (11/12/2026, plano-cg-qualidade-prazos-dividas-cache.md, melhoria 2). Só funções do CG (cg_*);
-- lê os outros módulos, não lhes mexe.
--
-- 1. cg_ler_prazos(p_org) — função NOVA. Para cada negócio com obra (ops_obra.negocio_id, negócio não apagado, como cg_ler_base),
--    a proposta aceite (proposals.accepted_at não nulo, deleted_at nulo; havendo mais do que uma, a aceite mais recente):
--      [{ negocio_id, proposta (proposal_number), prazo_execucao_dias, inicio_previsto, aceite_em (accepted_at) }]
--    De proposals.terms só saem estas 2 chaves, validadas como em termosProposta.ts (lerTermos), cada uma por si:
--      prazo_execucao_dias: número inteiro > 0 (senão null);
--      inicio_previsto: texto AAAA-MM-DD com um dia que existe (senão null).
--    Negócio com obra sem proposta aceite: não aparece. Sem linhas: [].
--    Mesmo gate das outras cg_* (cg_contexto → 42501). Leitura secundária leve (CG_SECUNDARIAS).
-- 2. cg_servidor_ler — só acrescenta 'cg_ler_prazos' à lista de funções permitidas (análise diária no servidor).
--    Parte da definição VIVA no ramo RH (pg_get_functiondef, 11/12, depois da 20270138610000): md5 fdd3b0c4c9fe0927d35ee49ef371d5e3.
--    CREATE OR REPLACE mantém os GRANTs (só service_role).
-- Reversão: DROP FUNCTION public.cg_ler_prazos(uuid); repor cg_servidor_ler com o md5 acima (lista sem o nome novo).
--
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================
SET lock_timeout = '5s';

-- ------------------------------------------------------------------ cg_ler_prazos (nova)
CREATE OR REPLACE FUNCTION public.cg_ler_prazos(p_org uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  PERFORM public.cg_contexto(p_org);
  RETURN coalesce((
    select jsonb_agg(jsonb_build_object(
             'negocio_id', x.negocio_id,
             'proposta', x.proposal_number,
             'prazo_execucao_dias', case when jsonb_typeof(x.t -> 'prazo_execucao_dias') = 'number'
                                          and (x.t ->> 'prazo_execucao_dias')::numeric > 0
                                          and (x.t ->> 'prazo_execucao_dias')::numeric = trunc((x.t ->> 'prazo_execucao_dias')::numeric)
                                          and (x.t ->> 'prazo_execucao_dias')::numeric <= 2147483647
                                         then (x.t ->> 'prazo_execucao_dias')::numeric::int end,
             'inicio_previsto', case when jsonb_typeof(x.t -> 'inicio_previsto') = 'string'
                                      and (x.t ->> 'inicio_previsto') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
                                      and pg_catalog.pg_input_is_valid(x.t ->> 'inicio_previsto', 'date')
                                     then x.t ->> 'inicio_previsto' end,
             'aceite_em', x.accepted_at)
           order by x.negocio_id)
      from (select distinct on (p.negocio_id) p.negocio_id, p.proposal_number, p.accepted_at,
                   case when jsonb_typeof(p.terms) = 'object' then p.terms end t
              from public.proposals p
             where p.organization_id = p_org and p.accepted_at is not null and p.deleted_at is null and p.negocio_id is not null
               and exists (select 1 from public.ops_obra o join public.negocios n on n.id = o.negocio_id and n.deleted_at is null
                            where o.negocio_id = p.negocio_id and o.organization_id = p_org and n.organization_id = p_org)
             order by p.negocio_id, p.accepted_at desc, p.id) x
  ), '[]'::jsonb);
END;
$function$;

REVOKE ALL ON FUNCTION public.cg_ler_prazos(uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.cg_ler_prazos(uuid) TO authenticated;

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
                                  'cg_ler_compras', 'cg_ler_agentes', 'cg_ler_equipamentos_obras', 'cg_an_acoes_listar', 'cg_an_memoria_ler', 'cg_ler_qualidade', 'cg_ler_prazos') THEN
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
