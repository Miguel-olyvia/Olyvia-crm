-- ==============================================================================
-- 20270169500000 — BMG Beta: o levantamento antes do orçamento e os objetos do 3D que passam a ativos (22/12/2026)
-- ==============================================================================
-- 1. Negócios: `edificio_id` (o edifício que se vai orçamentar) e `origem` ('edificio' quando nasceu de um equipamento registado no 3D).
--    Ativos: `negocio_id` (o negócio que o vai cobrir), `objeto_3d` (o que era no desenho) e `registo_previsao` (feito no portal pela equipa).
-- 2. bmg_beta_edificio_medidas(ids): salas, m² e equipamentos de cada edifício, para saber se já há levantamento. Corre com a RLS de quem pede.
-- 3. bmg_beta_levantamento_abrir(negócio, dados): cria (ou escolhe) o cliente e o edifício do negócio, tudo ou nada.
-- 4. Sem levantamento não há proposta: limpeza pede áreas com medidas, manutenção pede pelo menos um equipamento (BMS301).
-- 5. bmg_beta_objeto_registar(edifício, objeto, …): o objeto do 3D sai do desenho e entra como ativo no mesmo sítio, com a mesma rotação,
--    ainda fora do contrato, e junta-se ao orçamento em aberto desse edifício (ou abre um no Pipeline).
-- 6. Quando o contrato desse negócio fica ativo (pagamento confirmado), os equipamentos dele passam a incluídos no contrato.
-- 7. O percurso devolvido ao portal diz de que edifício é, para aparecer na página do edifício.
-- SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_beta_propostas') IS NULL OR to_regclass('public.bmg_beta_plantas') IS NULL
     OR to_regprocedure('public.bmg_beta_percurso_interno(uuid)') IS NULL OR to_regprocedure('public.bmg_beta_pode_editar(uuid)') IS NULL THEN
    RAISE EXCEPTION 'G1: falta o percurso da venda (20270169200000) ou as plantas (20270168200000).';
  END IF;
  IF to_regprocedure('public.bmg_beta_objeto_registar(uuid,text,text,text,text,boolean)') IS NOT NULL THEN
    RAISE EXCEPTION 'G2: esta migração já correu.';
  END IF;
END;
$guardas$;

-- ---------- 1. Colunas ----------
ALTER TABLE public.bmg_beta_negocios
  ADD COLUMN edificio_id  uuid NULL,
  ADD COLUMN origem       text NULL CHECK (origem IS NULL OR origem IN ('edificio')),
  ADD CONSTRAINT bmg_beta_negocios_edificio_fkey FOREIGN KEY (edificio_id, organization_id)
    REFERENCES public.bmg_beta_edificios (id, organization_id) ON DELETE RESTRICT;
CREATE INDEX bmg_beta_negocios_edificio_idx ON public.bmg_beta_negocios (edificio_id) WHERE edificio_id IS NOT NULL;

ALTER TABLE public.bmg_beta_ativos
  ADD COLUMN negocio_id        uuid NULL,
  ADD COLUMN objeto_3d         text NULL CHECK (objeto_3d IS NULL OR length(objeto_3d) <= 120),
  ADD COLUMN registo_previsao  boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT bmg_beta_ativos_negocio_fkey FOREIGN KEY (negocio_id, organization_id)
    REFERENCES public.bmg_beta_negocios (id, organization_id) ON DELETE RESTRICT;
CREATE INDEX bmg_beta_ativos_negocio_idx ON public.bmg_beta_ativos (negocio_id) WHERE negocio_id IS NOT NULL;

COMMENT ON COLUMN public.bmg_beta_negocios.edificio_id IS 'O edifício que se orçamenta neste negócio. Tem de ser do cliente do negócio.';
COMMENT ON COLUMN public.bmg_beta_ativos.negocio_id IS 'O negócio que vai pôr este equipamento no contrato. Fica incluído quando o contrato dele fica ativo.';

-- O edifício do negócio é sempre do cliente do negócio. Quem muda o cliente na ficha larga o edifício do cliente anterior:
-- o levantamento volta a perguntar onde é.
CREATE FUNCTION public.bmg_beta_trg_negocio_edificio()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF NEW.edificio_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.bmg_beta_edificios e WHERE e.id = NEW.edificio_id AND e.organization_id = NEW.organization_id AND e.cliente_id = NEW.cliente_id) THEN
    IF TG_OP = 'UPDATE' AND NEW.edificio_id = OLD.edificio_id AND NEW.cliente_id IS DISTINCT FROM OLD.cliente_id THEN
      NEW.edificio_id := NULL;
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'BMS302: o edifício deste negócio é de outro cliente.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.bmg_beta_trg_negocio_edificio() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER bmg_beta_negocios_edificio BEFORE INSERT OR UPDATE OF edificio_id, cliente_id, organization_id ON public.bmg_beta_negocios
  FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_negocio_edificio();

-- O equipamento e o negócio dele são do mesmo edifício: senão o pagamento de um cliente metia no contrato o equipamento de outro.
CREATE FUNCTION public.bmg_beta_trg_ativo_negocio()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF NEW.negocio_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.bmg_beta_negocios n WHERE n.id = NEW.negocio_id AND n.organization_id = NEW.organization_id AND n.edificio_id = NEW.edificio_id) THEN
    RAISE EXCEPTION 'BMS306: este negócio é de outro edifício.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.bmg_beta_trg_ativo_negocio() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER bmg_beta_ativos_negocio BEFORE INSERT OR UPDATE OF negocio_id, edificio_id ON public.bmg_beta_ativos
  FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_ativo_negocio();

-- Equipamentos que ficaram para trás (o negócio perdeu-se, ou registaram-se já depois da proposta que foi paga) passam para o
-- negócio que está a ser orçamentado neste edifício. Assim nenhum fica esquecido fora do contrato.
CREATE FUNCTION public.bmg_beta_juntar_pendentes(p_edificio uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_aberto uuid;
BEGIN
  SELECT x.id INTO v_aberto FROM public.bmg_beta_negocios x
   WHERE x.edificio_id = p_edificio AND x.fase IN ('lead', 'qualificacao', 'orcamento') AND x.deleted_at IS NULL
   ORDER BY x.created_at DESC, x.id LIMIT 1;
  IF v_aberto IS NULL THEN
    RETURN;
  END IF;
  UPDATE public.bmg_beta_ativos a SET negocio_id = v_aberto
    FROM public.bmg_beta_negocios z
   WHERE z.id = a.negocio_id AND z.id <> v_aberto AND a.edificio_id = p_edificio AND NOT a.incluido_contrato AND a.deleted_at IS NULL
     AND (z.fase = 'perdido' OR z.deleted_at IS NOT NULL OR EXISTS (SELECT 1 FROM public.bmg_beta_contratos k WHERE k.negocio_id = z.id AND k.estado = 'ativo'));
END;
$function$;
REVOKE ALL ON FUNCTION public.bmg_beta_juntar_pendentes(uuid) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.bmg_beta_trg_negocio_pendentes()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    -- o negócio trocou de edifício: o que se registou no anterior não vai com ele
    IF OLD.edificio_id IS NOT NULL AND OLD.edificio_id IS DISTINCT FROM NEW.edificio_id THEN
      UPDATE public.bmg_beta_ativos SET negocio_id = NULL WHERE negocio_id = NEW.id AND edificio_id = OLD.edificio_id AND NOT incluido_contrato;
    END IF;
  END IF;
  IF NEW.edificio_id IS NOT NULL THEN
    PERFORM public.bmg_beta_juntar_pendentes(NEW.edificio_id);
  END IF;
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.bmg_beta_trg_negocio_pendentes() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER bmg_beta_negocios_pendentes AFTER INSERT OR UPDATE OF edificio_id, cliente_id, fase, deleted_at ON public.bmg_beta_negocios
  FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_negocio_pendentes();

-- ---------- 2. As medidas ----------
-- SECURITY INVOKER: só se veem os edifícios que a RLS deixa ver. As áreas vêm do desenho em 3D; sem desenho, dos espaços com m².
CREATE FUNCTION public.bmg_beta_edificio_medidas(p_ids uuid[])
RETURNS TABLE (edificio_id uuid, areas integer, m2 numeric, equipamentos integer, por_incluir integer, do_desenho boolean)
LANGUAGE sql STABLE SET search_path = ''
AS $function$
  SELECT e.id,
         (CASE WHEN coalesce(s.m2, 0) > 0 THEN s.n ELSE coalesce(a.espacos, 0) END)::integer,
         round(CASE WHEN coalesce(s.m2, 0) > 0 THEN s.m2 ELSE coalesce(a.m2, 0) END, 1),
         coalesce(a.equipamentos, 0)::integer, coalesce(a.por_incluir, 0)::integer, coalesce(s.m2, 0) > 0
    FROM public.bmg_beta_edificios e
    LEFT JOIN LATERAL (
      SELECT count(*) AS n, sum((q.v ->> 'larg')::numeric * (q.v ->> 'prof')::numeric) AS m2
        FROM public.bmg_beta_plantas p
       CROSS JOIN LATERAL jsonb_array_elements(p.dados -> 'pisos') AS n(v)
       CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(n.v -> 'salas') = 'array' THEN n.v -> 'salas' ELSE '[]'::jsonb END) AS q(v)
       WHERE p.edificio_id = e.id AND jsonb_typeof(q.v -> 'larg') = 'number' AND jsonb_typeof(q.v -> 'prof') = 'number') s ON true
    LEFT JOIN LATERAL (
      SELECT count(*) FILTER (WHERE x.tipo = 'espaco') AS espacos, sum(x.area_m2) FILTER (WHERE x.tipo = 'espaco') AS m2,
             count(*) FILTER (WHERE x.tipo = 'equipamento') AS equipamentos,
             count(*) FILTER (WHERE x.tipo = 'equipamento' AND NOT x.incluido_contrato) AS por_incluir
        FROM public.bmg_beta_ativos x WHERE x.edificio_id = e.id AND x.deleted_at IS NULL) a ON true
   WHERE e.id = ANY (p_ids[1:500]) AND e.deleted_at IS NULL
$function$;

-- ---------- 3. Abrir o levantamento ----------
CREATE FUNCTION public.bmg_beta_levantamento_abrir(p_negocio uuid, p_dados jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  n           public.bmg_beta_negocios%ROWTYPE;
  v_cliente   uuid;
  v_edificio  uuid := nullif(p_dados ->> 'edificio_id', '')::uuid;
  v_nome      text := btrim(coalesce(p_dados ->> 'edificio_nome', ''));
BEGIN
  SELECT * INTO n FROM public.bmg_beta_negocios WHERE id = p_negocio AND deleted_at IS NULL FOR UPDATE;
  IF NOT FOUND OR NOT public.bmg_beta_pode_editar(n.organization_id) THEN
    RAISE EXCEPTION 'BMS104: só a BMG Services faz levantamentos.' USING ERRCODE = '42501';
  END IF;
  -- dois cliques, ou duas pessoas: a segunda fica com o edifício que a primeira criou. Só se troca a pedido, ou se foi apagado
  IF n.edificio_id IS NOT NULL AND (p_dados ->> 'trocar') IS DISTINCT FROM 'true'
     AND EXISTS (SELECT 1 FROM public.bmg_beta_edificios e WHERE e.id = n.edificio_id AND e.deleted_at IS NULL) THEN
    RETURN n.edificio_id;
  END IF;
  IF n.edificio_id IS NOT NULL AND n.fase NOT IN ('lead', 'qualificacao', 'orcamento', 'perdido') THEN
    RAISE EXCEPTION 'BMS303: este negócio já tem uma proposta. O edifício já não se troca.' USING ERRCODE = '23514';
  END IF;
  IF n.fase = 'perdido' THEN
    RAISE EXCEPTION 'BMS303: este negócio está perdido. Reabre-o primeiro.' USING ERRCODE = '23514';
  END IF;

  v_cliente := coalesce(n.cliente_id, nullif(p_dados ->> 'cliente_id', '')::uuid);
  IF v_cliente IS NULL THEN
    INSERT INTO public.bmg_beta_clientes (organization_id, nome, contacto_nome, contacto_email, contacto_telefone)
    VALUES (n.organization_id, left(btrim(coalesce(nullif(btrim(p_dados ->> 'cliente_nome'), ''), n.titulo)), 200), n.contacto_nome, n.contacto_email, n.contacto_telefone)
    RETURNING id INTO v_cliente;
  ELSIF NOT EXISTS (SELECT 1 FROM public.bmg_beta_clientes c WHERE c.id = v_cliente AND c.organization_id = n.organization_id AND c.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'BMS303: esse cliente não é desta empresa.' USING ERRCODE = '23514';
  END IF;

  IF v_edificio IS NULL THEN
    IF length(v_nome) NOT BETWEEN 1 AND 120 THEN
      RAISE EXCEPTION 'BMS303: escreve o nome do edifício.' USING ERRCODE = '23514';
    END IF;
    INSERT INTO public.bmg_beta_edificios (organization_id, cliente_id, nome, sigla, morada)
    VALUES (n.organization_id, v_cliente, v_nome,
            coalesce(nullif(left(regexp_replace(upper(coalesce(p_dados ->> 'sigla', '')), '[^A-Z0-9]', '', 'g'), 8), ''), 'EDIF'),
            nullif(left(btrim(coalesce(p_dados ->> 'morada', '')), 500), ''))
    RETURNING id INTO v_edificio;
  ELSIF NOT EXISTS (SELECT 1 FROM public.bmg_beta_edificios e WHERE e.id = v_edificio AND e.organization_id = n.organization_id AND e.cliente_id = v_cliente AND e.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'BMS303: esse edifício não é deste cliente.' USING ERRCODE = '23514';
  END IF;

  UPDATE public.bmg_beta_negocios
     SET cliente_id = v_cliente, edificio_id = v_edificio, fase = CASE WHEN fase IN ('lead', 'qualificacao') THEN 'orcamento' ELSE fase END
   WHERE id = n.id;
  RETURN v_edificio;
END;
$function$;

-- ---------- 4. Sem levantamento não há proposta ----------
CREATE FUNCTION public.bmg_beta_trg_proposta_levantamento()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_ed  uuid;
  m     record;
BEGIN
  SELECT x.edificio_id INTO v_ed FROM public.bmg_beta_negocios x WHERE x.id = NEW.negocio_id;
  IF v_ed IS NULL THEN
    RAISE EXCEPTION 'BMS301: falta o levantamento. Escolhe o edifício e regista as áreas e os equipamentos antes de orçamentar.' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO m FROM public.bmg_beta_edificio_medidas(ARRAY[v_ed]);
  IF m IS NULL THEN
    RAISE EXCEPTION 'BMS301: o edifício deste negócio já não existe. Escolhe outro antes de orçamentar.' USING ERRCODE = '23514';
  END IF;
  IF NEW.linhas @> '[{"servico":"limpeza"}]' AND m.m2 <= 0 THEN
    RAISE EXCEPTION 'BMS301: para orçamentar a limpeza faltam as áreas do edifício.' USING ERRCODE = '23514';
  END IF;
  IF NEW.linhas @> '[{"servico":"manutencao"}]' AND m.equipamentos = 0 THEN
    RAISE EXCEPTION 'BMS301: para orçamentar a manutenção faltam os equipamentos do edifício.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.bmg_beta_trg_proposta_levantamento() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER bmg_beta_propostas_levantamento BEFORE INSERT ON public.bmg_beta_propostas
  FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_proposta_levantamento();

-- ---------- 5. O objeto do 3D passa a ativo ----------
CREATE FUNCTION public.bmg_beta_objeto_registar(p_edificio uuid, p_objeto text, p_nome text, p_categoria text DEFAULT NULL, p_subcategoria text DEFAULT NULL, p_portal boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  e          public.bmg_beta_edificios%ROWTYPE;
  v_dados    jsonb;
  v_piso     integer;
  v_lugar    integer;
  v_nivel    integer;
  o          jsonb;
  v_nome     text := btrim(coalesce(p_nome, ''));
  v_rot      integer;
  v_negocio  uuid;
  v_novo     boolean := false;
  v_ativo    uuid;
BEGIN
  SELECT * INTO e FROM public.bmg_beta_edificios WHERE id = p_edificio AND deleted_at IS NULL;
  IF NOT FOUND OR NOT public.bmg_beta_pode_editar(e.organization_id) THEN
    RAISE EXCEPTION 'BMS104: sem permissão para registar equipamentos neste edifício.' USING ERRCODE = '42501';
  END IF;
  IF length(v_nome) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'BMS304: o equipamento precisa de um nome (até 120 letras).' USING ERRCODE = '23514';
  END IF;

  -- tranca a planta: dois toques no mesmo objeto, ou dois registos ao mesmo tempo, passam um de cada vez
  SELECT p.dados INTO v_dados FROM public.bmg_beta_plantas p WHERE p.edificio_id = e.id FOR UPDATE;
  SELECT n.i - 1, q.i - 1, (n.v ->> 'nivel')::integer, q.v INTO v_piso, v_lugar, v_nivel, o
    FROM jsonb_array_elements(v_dados -> 'pisos') WITH ORDINALITY AS n(v, i)
   CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(n.v -> 'objetos') = 'array' THEN n.v -> 'objetos' ELSE '[]'::jsonb END) WITH ORDINALITY AS q(v, i)
   WHERE q.v ->> 'id' = p_objeto LIMIT 1;
  IF o IS NULL THEN
    RAISE EXCEPTION 'BMS305: este objeto já não está no desenho. Pode já estar registado: atualize a página.' USING ERRCODE = '23514';
  END IF;
  IF jsonb_typeof(o -> 'x') IS DISTINCT FROM 'number' OR jsonb_typeof(o -> 'z') IS DISTINCT FROM 'number'
     OR abs((o ->> 'x')::numeric) > 300 OR abs((o ->> 'z')::numeric) > 300 OR v_nivel IS NULL OR v_nivel NOT BETWEEN -5 AND 60 THEN
    RAISE EXCEPTION 'BMS304: a posição deste objeto não se consegue ler.' USING ERRCODE = '23514';
  END IF;
  v_rot := CASE WHEN o ->> 'rot' IN ('90', '180', '270') THEN (o ->> 'rot')::integer ELSE 0 END;

  -- o orçamento em aberto deste edifício, se houver; com a proposta já enviada abre-se outro, para não mudar o que o cliente está a ver
  SELECT x.id INTO v_negocio FROM public.bmg_beta_negocios x
   WHERE x.edificio_id = e.id AND x.fase IN ('lead', 'qualificacao', 'orcamento') AND x.deleted_at IS NULL
   ORDER BY x.created_at DESC LIMIT 1 FOR UPDATE;
  IF v_negocio IS NULL THEN
    INSERT INTO public.bmg_beta_negocios (organization_id, cliente_id, edificio_id, origem, titulo, contacto_nome, contacto_email, contacto_telefone, servicos, fase)
    SELECT e.organization_id, c.id, e.id, 'edificio', left('Equipamentos: ' || e.nome, 200), c.contacto_nome, c.contacto_email, c.contacto_telefone, ARRAY['manutencao'], 'orcamento'
      FROM public.bmg_beta_clientes c WHERE c.id = e.cliente_id
    RETURNING id INTO v_negocio;
    v_novo := true;
  ELSE
    UPDATE public.bmg_beta_negocios SET servicos = array_append(servicos, 'manutencao') WHERE id = v_negocio AND NOT ('manutencao' = ANY (servicos));
  END IF;

  INSERT INTO public.bmg_beta_ativos (organization_id, edificio_id, nome, tipo, categoria, subcategoria, piso, pos_x, pos_z, incluido_contrato, negocio_id, objeto_3d, registo_previsao)
  VALUES (e.organization_id, e.id, v_nome, 'equipamento', nullif(left(btrim(coalesce(p_categoria, '')), 80), ''), nullif(left(btrim(coalesce(p_subcategoria, '')), 80), ''),
          -- o piso escreve-se pelo nome, como na ficha e no ecrã (nomeDoNivel em regrasConstrucao.ts)
          CASE WHEN v_nivel = 0 THEN 'RC' WHEN v_nivel = -1 THEN 'Cave' WHEN v_nivel < 0 THEN 'Cave ' || (-v_nivel) ELSE 'Piso ' || v_nivel END,
          round((o ->> 'x')::numeric, 2), round((o ->> 'z')::numeric, 2), false, v_negocio, left(coalesce(o ->> 'modelo', '') || ' ' || p_objeto, 120), coalesce(p_portal, false))
  RETURNING id INTO v_ativo;

  v_dados := v_dados #- ARRAY['pisos', v_piso::text, 'objetos', v_lugar::text];
  IF v_rot <> 0 THEN
    v_dados := jsonb_set(v_dados, '{rotacoes}', (CASE WHEN jsonb_typeof(v_dados -> 'rotacoes') = 'object' THEN v_dados -> 'rotacoes' ELSE '{}'::jsonb END) || jsonb_build_object(v_ativo::text, v_rot));
  END IF;
  UPDATE public.bmg_beta_plantas SET dados = v_dados WHERE edificio_id = e.id;

  RETURN jsonb_build_object('ativo_id', v_ativo, 'negocio_id', v_negocio, 'negocio_novo', v_novo);
END;
$function$;

-- ---------- 6. O contrato ficou ativo: os equipamentos do negócio passam a incluídos ----------
CREATE FUNCTION public.bmg_beta_trg_contrato_inclui()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_ed uuid;
BEGIN
  -- só o que a proposta aceite orçamentou: tem de ter manutenção, e o que se registou depois de ela sair fica para a seguinte
  UPDATE public.bmg_beta_ativos a SET incluido_contrato = true
    FROM public.bmg_beta_propostas p
   WHERE p.id = NEW.proposta_id AND p.linhas @> '[{"servico":"manutencao"}]' AND a.created_at <= p.created_at
     AND a.negocio_id = NEW.negocio_id AND a.organization_id = NEW.organization_id AND NOT a.incluido_contrato AND a.deleted_at IS NULL;
  SELECT x.edificio_id INTO v_ed FROM public.bmg_beta_negocios x WHERE x.id = NEW.negocio_id;
  IF v_ed IS NOT NULL THEN
    PERFORM public.bmg_beta_juntar_pendentes(v_ed);
  END IF;
  RETURN NULL;
END;
$function$;
REVOKE ALL ON FUNCTION public.bmg_beta_trg_contrato_inclui() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER bmg_beta_contratos_inclui AFTER UPDATE OF estado ON public.bmg_beta_contratos
  FOR EACH ROW WHEN (OLD.estado = 'assinado' AND NEW.estado = 'ativo' AND NEW.negocio_id IS NOT NULL)
  EXECUTE FUNCTION public.bmg_beta_trg_contrato_inclui();

-- ---------- 7. O percurso diz de que edifício é ----------
-- Junta-se o edifício por cima do que a função já devolvia, sem a reescrever.
ALTER FUNCTION public.bmg_beta_percurso_interno(uuid) RENAME TO bmg_beta_percurso_base;
CREATE FUNCTION public.bmg_beta_percurso_interno(p_proposta uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT public.bmg_beta_percurso_base(p_proposta) || jsonb_build_object('edificio', (
    SELECT jsonb_build_object('id', e.id, 'nome', e.nome)
      FROM public.bmg_beta_propostas p JOIN public.bmg_beta_negocios n ON n.id = p.negocio_id JOIN public.bmg_beta_edificios e ON e.id = n.edificio_id
     WHERE p.id = p_proposta AND e.cliente_id = p.cliente_id))
$function$;

REVOKE ALL ON FUNCTION public.bmg_beta_percurso_interno(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_beta_percurso_base(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_beta_edificio_medidas(uuid[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.bmg_beta_levantamento_abrir(uuid, jsonb) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.bmg_beta_objeto_registar(uuid, text, text, text, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bmg_beta_edificio_medidas(uuid[]), public.bmg_beta_levantamento_abrir(uuid, jsonb),
                          public.bmg_beta_objeto_registar(uuid, text, text, text, text, boolean) TO authenticated, service_role;

-- ---------- Ensaio: o caminho todo com dados inventados, desfeito no fim ----------
DO $ensaio$
DECLARE
  v_org uuid; v_user uuid; v_neg uuid; v_ed uuid; v_ed2 uuid; v_prop uuid; v_cli uuid; v_neg3 uuid; r jsonb; r2 jsonb; med record; v_ok boolean; v_txt text;
  v_limpeza jsonb := '{"linhas":[{"servico":"limpeza","descricao":"Ensaio","valor":800}],"periodicidade":"Mensal","condicoes":"Ensaio"}';
  v_manut   jsonb := '{"linhas":[{"servico":"manutencao","descricao":"Ensaio","valor":90}],"periodicidade":"Mensal","condicoes":"Ensaio"}';
BEGIN
  SELECT m.organization_id, u.auth_user_id INTO v_org, v_user
    FROM public.org_perfil op JOIN public.anew_memberships m ON m.organization_id = op.organization_id AND m.status = 'active' AND m.role_is_client IS NOT TRUE
    JOIN public.anew_users u ON u.id = m.user_id AND u.deleted_at IS NULL AND u.auth_user_id IS NOT NULL
   WHERE op.tipo_negocio = 'gestao_fm' AND public.org_modulo_ativo(op.organization_id, 'bmg_crm') LIMIT 1;
  IF v_user IS NULL THEN RAISE EXCEPTION 'E0: não há ninguém na BMG Services para o ensaio.'; END IF;
  BEGIN
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    INSERT INTO public.bmg_beta_negocios (organization_id, titulo) VALUES (v_org, 'ENSAIO DO LEVANTAMENTO') RETURNING id INTO v_neg;
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_proposta_enviar(v_neg, NULL, NULL, v_limpeza); EXCEPTION WHEN check_violation THEN v_ok := SQLERRM LIKE 'BMS301%'; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E1: orçamentou sem levantamento'; END IF;

    v_ed := public.bmg_beta_levantamento_abrir(v_neg, '{"cliente_nome":"ENSAIO CLIENTE","edificio_nome":"Ensaio Sede","sigla":"ensaio-1"}');
    IF public.bmg_beta_levantamento_abrir(v_neg, '{"edificio_nome":"Outro"}') <> v_ed THEN RAISE EXCEPTION 'E2: criou dois edifícios'; END IF;
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_proposta_enviar(v_neg, NULL, NULL, v_limpeza); EXCEPTION WHEN check_violation THEN v_ok := SQLERRM LIKE 'BMS301%áreas%'; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E3: orçamentou limpeza sem áreas'; END IF;

    INSERT INTO public.bmg_beta_plantas (edificio_id, organization_id, dados) VALUES (v_ed, v_org,
      '{"v":1,"pisos":[{"nivel":0,"salas":[{"id":"s1","larg":5,"prof":4}],"objetos":[{"id":"cadeira1","modelo":"cadeira","x":1,"z":1,"rot":0},{"id":"tv1","modelo":"k_televisao","x":2.5,"z":0.5,"rot":90}]},{"nivel":1,"salas":[],"objetos":[{"id":"frig1","modelo":"frigorifico","x":1,"z":1,"rot":0}]}]}');
    SELECT * INTO med FROM public.bmg_beta_edificio_medidas(ARRAY[v_ed]);
    IF med.areas <> 1 OR med.m2 <> 20 OR med.equipamentos <> 0 THEN RAISE EXCEPTION 'E4: medidas erradas: %', med; END IF;

    -- o equipamento junta-se ao orçamento que já estava aberto
    r := public.bmg_beta_objeto_registar(v_ed, 'tv1', 'Televisão', 'Eletrónica', 'Televisão', true);
    IF (r ->> 'negocio_id')::uuid <> v_neg OR (r ->> 'negocio_novo')::boolean THEN RAISE EXCEPTION 'E5: %', r; END IF;
    SELECT a.piso || ' ' || a.pos_x || ' ' || a.pos_z || ' ' || a.incluido_contrato || ' ' || (p.dados -> 'rotacoes' ->> a.id::text) || ' ' || jsonb_array_length(p.dados #> '{pisos,0,objetos}') || ' ' || p.versao
      INTO v_txt FROM public.bmg_beta_ativos a JOIN public.bmg_beta_plantas p ON p.edificio_id = a.edificio_id WHERE a.id = (r ->> 'ativo_id')::uuid;
    IF v_txt IS DISTINCT FROM 'RC 2.50 0.50 false 90 1 2' THEN RAISE EXCEPTION 'E6: %', v_txt; END IF;
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_objeto_registar(v_ed, 'tv1', 'Televisão'); EXCEPTION WHEN check_violation THEN v_ok := SQLERRM LIKE 'BMS305%'; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E7: registou o mesmo objeto duas vezes'; END IF;

    -- com a proposta enviada, o seguinte abre outro negócio
    v_prop := public.bmg_beta_proposta_enviar(v_neg, NULL, NULL, v_manut);
    r2 := public.bmg_beta_objeto_registar(v_ed, 'frig1', 'Frigorífico');
    IF NOT (r2 ->> 'negocio_novo')::boolean OR (r2 ->> 'negocio_id')::uuid = v_neg THEN RAISE EXCEPTION 'E8: %', r2; END IF;

    -- registado depois de a proposta sair: não entra no contrato dela
    INSERT INTO public.bmg_beta_ativos (organization_id, edificio_id, nome, tipo, incluido_contrato, negocio_id, created_at)
    VALUES (v_org, v_ed, 'Zz tardio', 'equipamento', false, v_neg, now() + interval '1 day');

    -- aceite, assinado e pago: só o equipamento orçamentado fica no contrato; o tardio passa para o negócio em aberto
    PERFORM public.bmg_beta_percurso_agir('aceitar', NULL, v_prop);
    r := public.bmg_beta_percurso_agir('assinar', NULL, v_prop, 'Equipa de Ensaio');
    IF (r #>> '{edificio,id}')::uuid IS DISTINCT FROM v_ed OR r ->> 'empresa' IS NULL THEN RAISE EXCEPTION 'E9: %', r; END IF;
    PERFORM public.bmg_beta_fatura_recebida((r #>> '{fatura,id}')::uuid);
    SELECT string_agg(a.nome || ' ' || a.incluido_contrato, ', ' ORDER BY a.nome) INTO v_txt FROM public.bmg_beta_ativos a WHERE a.edificio_id = v_ed;
    IF v_txt IS DISTINCT FROM 'Frigorífico false, Televisão true, Zz tardio false' THEN RAISE EXCEPTION 'E10: %', v_txt; END IF;
    IF (SELECT count(*) FROM public.bmg_beta_ativos a WHERE a.edificio_id = v_ed AND a.negocio_id = (r2 ->> 'negocio_id')::uuid) <> 2 THEN RAISE EXCEPTION 'E10b: o tardio ficou esquecido'; END IF;

    -- o negócio perde-se: o que estava à espera passa para o seguinte do mesmo edifício
    UPDATE public.bmg_beta_negocios SET fase = 'perdido' WHERE id = (r2 ->> 'negocio_id')::uuid;
    INSERT INTO public.bmg_beta_negocios (organization_id, titulo, cliente_id, edificio_id, fase)
    SELECT v_org, 'ENSAIO DO LEVANTAMENTO', e.cliente_id, e.id, 'orcamento' FROM public.bmg_beta_edificios e WHERE e.id = v_ed RETURNING id INTO v_neg3;
    IF (SELECT count(*) FROM public.bmg_beta_ativos a WHERE a.negocio_id = v_neg3 AND NOT a.incluido_contrato) <> 2 THEN RAISE EXCEPTION 'E10c: os equipamentos do negócio perdido ficaram esquecidos'; END IF;

    -- trocar de edifício larga os equipamentos do anterior
    v_ed2 := public.bmg_beta_levantamento_abrir(v_neg3, '{"edificio_nome":"Ensaio Loja","trocar":true}');
    IF v_ed2 = v_ed OR EXISTS (SELECT 1 FROM public.bmg_beta_ativos a WHERE a.negocio_id = v_neg3) THEN RAISE EXCEPTION 'E11: a troca de edifício não ficou bem'; END IF;
    v_ok := false;
    BEGIN UPDATE public.bmg_beta_ativos SET negocio_id = v_neg3 WHERE edificio_id = v_ed; EXCEPTION WHEN check_violation THEN v_ok := SQLERRM LIKE 'BMS306%'; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E11b: um equipamento ficou no negócio de outro edifício'; END IF;

    -- mudar o cliente larga o edifício; escolher à mão o de outro cliente é recusado
    INSERT INTO public.bmg_beta_clientes (organization_id, nome) VALUES (v_org, 'ENSAIO CLIENTE') RETURNING id INTO v_cli;
    UPDATE public.bmg_beta_negocios SET cliente_id = v_cli WHERE id = v_neg3;
    IF (SELECT x.edificio_id FROM public.bmg_beta_negocios x WHERE x.id = v_neg3) IS NOT NULL THEN RAISE EXCEPTION 'E11c: o negócio ficou com o edifício do cliente anterior'; END IF;
    v_ok := false;
    BEGIN UPDATE public.bmg_beta_negocios SET edificio_id = v_ed WHERE id = v_neg3; EXCEPTION WHEN check_violation THEN v_ok := SQLERRM LIKE 'BMS302%'; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E11d: o negócio aceitou o edifício de outro cliente'; END IF;

    PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_objeto_registar(v_ed, 'cadeira1', 'Cadeira'); EXCEPTION WHEN insufficient_privilege THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E12: registou sem sessão'; END IF;
    RAISE EXCEPTION 'ENSAIO_OK';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'ENSAIO_OK' THEN RAISE; END IF;
  END;
  IF EXISTS (SELECT 1 FROM public.bmg_beta_negocios WHERE titulo = 'ENSAIO DO LEVANTAMENTO') OR EXISTS (SELECT 1 FROM public.bmg_beta_clientes WHERE nome = 'ENSAIO CLIENTE') THEN
    RAISE EXCEPTION 'E13: o ensaio deixou dados';
  END IF;
END;
$ensaio$;

DO $verificar$
BEGIN
  IF has_function_privilege('anon', 'public.bmg_beta_objeto_registar(uuid,text,text,text,text,boolean)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_beta_levantamento_abrir(uuid,jsonb)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_beta_edificio_medidas(uuid[])', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_beta_percurso_interno(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_beta_percurso_base(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_beta_juntar_pendentes(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_beta_objeto_registar(uuid,text,text,text,text,boolean)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V1: as permissões não ficaram como deviam.';
  END IF;
END;
$verificar$;

NOTIFY pgrst, 'reload schema';
COMMIT;
