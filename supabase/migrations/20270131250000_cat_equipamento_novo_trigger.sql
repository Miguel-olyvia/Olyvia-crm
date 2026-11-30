-- 20270131250000: um equipamento novo no catálogo cria também o seu ativo de serviço (30/11, o dono: «quando estou a criar um equipamento,
-- quero que crie o ativo também»).
--
-- Só base de RH. Um gatilho AFTER INSERT em cat_equipamentos cobre os dois caminhos que criam equipamentos (cat_guardar_equipamento e
-- cat_guardar_equipamento_horas) e qualquer outro INSERT. O ativo nasce pelo mesmo caminho do ecrã (ativos_criar_interno: validação, código
-- da organização e evento «criado»), no grupo Serviço, ligado ao equipamento, comprado, com:
--   nome = o do equipamento; data de compra = hoje (Lisboa); valor = a compra do catálogo; residual = o do catálogo (nunca acima da compra);
--   vida = anos do catálogo x 12 (1 a 600), gravada como «manual», como o ecrã faz ao escolher o equipamento; manutenção = a do catálogo.
-- Diferente do ecrã: aqui o residual vem do catálogo (no ecrã fica por preencher). Caracteres de controlo no nome viram espaço (o ativo
-- recusa-os). Quem pode criar equipamentos no catálogo (services.edit) passa assim a criar o ativo correspondente, mesmo sem ativos.edit:
-- é o pedido do dono, e o evento «criado» fica em nome de quem criou o equipamento.
-- Não cria ativo (e diz porquê com NOTICE) quando o equipamento nasce apagado ou inativo, sem valor de compra (a base exige valor > 0) ou
-- sem utilizador autenticado (o evento exige quem o fez: importações por migration não criam ativos). Um erro da criação do ativo (por
-- exemplo ATV32, sem código livre) faz falhar a criação do equipamento, em vez de ficar um equipamento sem ativo em silêncio.
-- Só no INSERT: editar ou apagar um equipamento não mexe no ativo. Os equipamentos que já existiam ganham o ativo fora desta migration,
-- pelo ecrã (rpc_ativo_criar), com o autor de quem os cria.

BEGIN;

CREATE OR REPLACE FUNCTION public.cat_equipamento_novo_cria_ativo()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid   uuid := auth.uid();
  v_actor uuid;
  v_vida  integer;
BEGIN
  IF NEW.apagado_em IS NOT NULL OR NOT coalesce(NEW.ativo, true) THEN
    RAISE NOTICE 'CEA01: equipamento apagado ou inativo, sem ativo';
    RETURN NEW;
  END IF;
  IF NEW.compra IS NULL OR round(NEW.compra, 2) <= 0 THEN
    RAISE NOTICE 'CEA02: equipamento sem valor de compra, sem ativo';
    RETURN NEW;
  END IF;
  IF v_uid IS NULL THEN
    RAISE NOTICE 'CEA03: sem utilizador autenticado, sem ativo';
    RETURN NEW;
  END IF;

  SELECT au.id INTO v_actor FROM public.anew_users au WHERE au.auth_user_id = v_uid AND au.deleted_at IS NULL LIMIT 1;
  v_vida := CASE WHEN NEW.vida_anos > 0 THEN least(600, greatest(1, round(NEW.vida_anos * 12)))::integer END;

  PERFORM public.ativos_criar_interno(
    NEW.organization_id, v_actor, 'servico', left(btrim(regexp_replace(NEW.nome, '[[:cntrl:]]', ' ', 'g')), 120), NULL, NEW.id,
    public.ativos_hoje(), round(NEW.compra, 2), least(round(coalesce(NEW.residual, 0), 2), round(NEW.compra, 2)), v_vida,
    round(coalesce(NEW.manutencao_ano, 0), 2), NULL, NULL, NULL, NULL, NULL,
    CASE WHEN v_vida IS NULL THEN NULL ELSE 'manual' END, NULL, 'comprado', NULL, NULL, NULL);
  RETURN NEW;
END
$$;

REVOKE EXECUTE ON FUNCTION public.cat_equipamento_novo_cria_ativo() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_cat_equipamento_novo_cria_ativo ON public.cat_equipamentos;
CREATE TRIGGER trg_cat_equipamento_novo_cria_ativo
  AFTER INSERT ON public.cat_equipamentos
  FOR EACH ROW EXECUTE FUNCTION public.cat_equipamento_novo_cria_ativo();

-- ------------------------------------------------------------------------------------------------ conferir
DO $conf$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.cat_equipamentos'::regclass
                  AND t.tgname = 'trg_cat_equipamento_novo_cria_ativo' AND NOT t.tgisinternal) THEN
    RAISE EXCEPTION 'CEA04: o gatilho nao ficou criado';
  END IF;
  IF NOT (SELECT p.prosecdef FROM pg_proc p WHERE p.oid = 'public.cat_equipamento_novo_cria_ativo()'::regprocedure) THEN
    RAISE EXCEPTION 'CEA05: a funcao do gatilho tem de ser SECURITY DEFINER';
  END IF;
  IF has_function_privilege('authenticated', 'public.cat_equipamento_novo_cria_ativo()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.cat_equipamento_novo_cria_ativo()', 'EXECUTE') THEN
    RAISE EXCEPTION 'CEA06: a funcao do gatilho nao pode ser chamada diretamente';
  END IF;
END
$conf$;

COMMIT;
