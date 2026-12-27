-- ==============================================================================
-- 20270171300000 — BMG Beta: o arquivo de cada cliente (27/12/2026)
-- ==============================================================================
-- Contratos, propostas, orçamentos, fichas de levantamento, plantas e o resto do que está na pasta de cada cliente na Dropbox. Guarda-se o que
-- cada documento diz (tipo, número, data, valor, serviço, datas do contrato) e o caminho dele: o ficheiro fica na Dropbox e abre-se de lá.
-- 1. bmg_beta_documentos: uma linha por documento (as fotografias de uma pasta são uma linha só, com a quantidade).
-- 2. bmg_beta_arquivo_resumo(org): por cliente, quantos documentos, contratos e propostas, e de que anos.
-- 3. bmg_beta_arquivo_procurar(...): procurar em todos, às páginas.
-- Só a BMG Services lê: as empresas de baixo e o portal do cliente não veem o arquivo (tem valores e propostas).
-- Não altera dados. SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_beta_cliente_empresas') IS NULL OR to_regclass('public.bmg_beta_contratos') IS NULL THEN
    RAISE EXCEPTION 'G1: falta a estrutura da BMG Beta (corre primeiro o BMG 17).';
  END IF;
  IF to_regclass('public.bmg_beta_documentos') IS NOT NULL THEN RAISE EXCEPTION 'G2: esta migração já correu.'; END IF;
END;
$guardas$;

CREATE TABLE public.bmg_beta_documentos (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL REFERENCES public.anew_organizations (id) ON DELETE RESTRICT,
  cliente_id       uuid NOT NULL,
  -- a empresa do grupo que o fez (BMClean, BM24, BMConcierge). Vazio: a própria BMG Services
  empresa_id       uuid NULL REFERENCES public.anew_organizations (id) ON DELETE SET NULL,
  contrato_id      uuid NULL,
  tipo             text NOT NULL CHECK (tipo IN ('contrato', 'adenda', 'rescisao', 'proposta', 'orcamento', 'levantamento', 'planta', 'fotos', 'video',
                                                 'fatura', 'relatorio', 'regulamento', 'certificado', 'plano', 'email', 'outro')),
  titulo           text NOT NULL CHECK (length(btrim(titulo)) BETWEEN 1 AND 300),
  numero           text NULL CHECK (numero IS NULL OR length(numero) <= 60),
  data             date NULL,
  valor            numeric(12, 2) NULL CHECK (valor IS NULL OR valor >= 0),
  -- como se lê o valor: por mês, por ano ou de uma vez. Vazio: o documento não o diz
  valor_por        text NULL CHECK (valor_por IS NULL OR valor_por IN ('mes', 'ano', 'vez')),
  servicos         text[] NOT NULL DEFAULT '{}' CHECK (servicos <@ ARRAY['limpeza', 'manutencao', 'concierge', 'jardim', 'fm']::text[]),
  situacao         text NULL CHECK (situacao IS NULL OR situacao IN ('minuta', 'enviada', 'adjudicada', 'assinado')),
  inicio           date NULL,
  fim              date NULL,
  descricao        text NULL CHECK (descricao IS NULL OR length(descricao) <= 1000),
  quantidade       integer NOT NULL DEFAULT 1 CHECK (quantidade BETWEEN 1 AND 100000),
  origem           text NOT NULL DEFAULT 'dropbox' CHECK (origem IN ('dropbox', 'manual')),
  caminho          text NULL CHECK (caminho IS NULL OR length(caminho) BETWEEN 1 AND 700),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid NULL DEFAULT auth.uid(),
  deleted_at       timestamptz NULL,
  CONSTRAINT bmg_beta_documentos_datas CHECK (fim IS NULL OR inicio IS NULL OR fim >= inicio),
  CONSTRAINT bmg_beta_documentos_cliente_fkey FOREIGN KEY (cliente_id, organization_id)
    REFERENCES public.bmg_beta_clientes (id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT bmg_beta_documentos_contrato_fkey FOREIGN KEY (contrato_id, organization_id)
    REFERENCES public.bmg_beta_contratos (id, organization_id) ON DELETE SET NULL (contrato_id)
);
CREATE INDEX bmg_beta_documentos_cliente_idx ON public.bmg_beta_documentos (organization_id, cliente_id, data DESC) WHERE deleted_at IS NULL;
CREATE INDEX bmg_beta_documentos_data_idx ON public.bmg_beta_documentos (organization_id, data DESC, id) WHERE deleted_at IS NULL;
CREATE INDEX bmg_beta_documentos_contrato_idx ON public.bmg_beta_documentos (contrato_id) WHERE contrato_id IS NOT NULL;
CREATE INDEX bmg_beta_documentos_empresa_idx ON public.bmg_beta_documentos (empresa_id) WHERE empresa_id IS NOT NULL;
-- o mesmo ficheiro não entra duas vezes no mesmo cliente
CREATE UNIQUE INDEX bmg_beta_documentos_caminho_key ON public.bmg_beta_documentos (organization_id, cliente_id, md5(caminho), tipo) WHERE caminho IS NOT NULL AND deleted_at IS NULL;

CREATE TRIGGER bmg_beta_documentos_updated_at BEFORE UPDATE ON public.bmg_beta_documentos FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- a empresa tem de ser do grupo e o contrato tem de ser do mesmo cliente
CREATE FUNCTION public.bmg_beta_trg_documento_validar()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF NEW.empresa_id IS NOT NULL AND NEW.empresa_id <> NEW.organization_id AND NOT EXISTS (
       SELECT 1 FROM public.anew_hierarchy h
        WHERE h.parent_org_id = NEW.organization_id AND h.child_org_id = NEW.empresa_id AND lower(h.relationship_type) = 'parent_of') THEN
    RAISE EXCEPTION 'BMS901: a empresa não é da BMG Services.' USING ERRCODE = '23514';
  END IF;
  IF NEW.contrato_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.bmg_beta_contratos k WHERE k.id = NEW.contrato_id AND k.cliente_id = NEW.cliente_id AND k.organization_id = NEW.organization_id) THEN
    RAISE EXCEPTION 'BMS901: o contrato não é deste cliente.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;
REVOKE ALL ON FUNCTION public.bmg_beta_trg_documento_validar() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER bmg_beta_documentos_validar BEFORE INSERT OR UPDATE OF organization_id, cliente_id, empresa_id, contrato_id
  ON public.bmg_beta_documentos FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_documento_validar();

ALTER TABLE public.bmg_beta_documentos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bmg_beta_documentos FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.bmg_beta_documentos TO authenticated;
GRANT ALL ON public.bmg_beta_documentos TO service_role;
CREATE POLICY bmg_beta_documentos_ler ON public.bmg_beta_documentos FOR SELECT TO authenticated
  USING (public.bmg_beta_membro(organization_id) AND public.org_modulo_ativo(organization_id, 'bmg_crm'));
CREATE POLICY bmg_beta_documentos_criar ON public.bmg_beta_documentos FOR INSERT TO authenticated
  WITH CHECK (public.bmg_beta_pode_editar(organization_id));
CREATE POLICY bmg_beta_documentos_editar ON public.bmg_beta_documentos FOR UPDATE TO authenticated
  USING (public.bmg_beta_pode_editar(organization_id)) WITH CHECK (public.bmg_beta_pode_editar(organization_id));

-- Uma resposta só para todos os clientes: a leitura normal para às mil linhas.
CREATE FUNCTION public.bmg_beta_arquivo_resumo(p_org uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF (SELECT auth.uid()) IS NULL OR p_org IS NULL OR NOT public.bmg_beta_membro(p_org) OR NOT public.org_modulo_ativo(p_org, 'bmg_crm') THEN
    RAISE EXCEPTION 'BMS104: sem permissão para ver o arquivo.' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('c', x.cliente_id, 'n', x.n, 'contratos', x.contratos, 'propostas', x.propostas, 'de', x.de, 'ate', x.ate))
      FROM (SELECT d.cliente_id, sum(d.quantidade) AS n,
                   count(*) FILTER (WHERE d.tipo = 'contrato' AND d.situacao = 'assinado') AS contratos,
                   count(*) FILTER (WHERE d.tipo IN ('proposta', 'orcamento')) AS propostas,
                   min(extract(year FROM d.data))::int AS de, max(extract(year FROM d.data))::int AS ate
              FROM public.bmg_beta_documentos d
             WHERE d.organization_id = p_org AND d.deleted_at IS NULL
             GROUP BY d.cliente_id) x
  ), '[]'::jsonb);
END;
$function$;

-- Procura no arquivo todo, às páginas. O texto procura-se no título, no número e no nome do cliente.
CREATE FUNCTION public.bmg_beta_arquivo_procurar(p_org uuid, p_texto text DEFAULT NULL, p_tipos text[] DEFAULT NULL, p_empresa uuid DEFAULT NULL, p_ano integer DEFAULT NULL,
                                                 p_de integer DEFAULT 0, p_quantos integer DEFAULT 50)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  -- os sinais do LIKE escritos por quem procura valem como letras
  v_texto text := nullif(btrim(replace(replace(replace(left(coalesce(p_texto, ''), 100), '\', '\\'), '%', '\%'), '_', '\_')), '');
  v_total bigint; v_linhas jsonb;
BEGIN
  IF (SELECT auth.uid()) IS NULL OR p_org IS NULL OR NOT public.bmg_beta_membro(p_org) OR NOT public.org_modulo_ativo(p_org, 'bmg_crm') THEN
    RAISE EXCEPTION 'BMS104: sem permissão para ver o arquivo.' USING ERRCODE = '42501';
  END IF;
  WITH achados AS (
    SELECT d.id, d.cliente_id, c.nome AS cliente, d.empresa_id, d.tipo, d.titulo, d.numero, d.data, d.valor, d.valor_por, d.servicos, d.situacao, d.inicio, d.fim, d.descricao, d.quantidade, d.origem, d.caminho
      FROM public.bmg_beta_documentos d
      JOIN public.bmg_beta_clientes c ON c.id = d.cliente_id AND c.deleted_at IS NULL
     WHERE d.organization_id = p_org AND d.deleted_at IS NULL
       AND (p_tipos IS NULL OR d.tipo = ANY (p_tipos))
       AND (p_empresa IS NULL OR d.empresa_id = p_empresa OR (p_empresa = p_org AND d.empresa_id IS NULL))
       AND (p_ano IS NULL OR (d.data >= make_date(least(greatest(p_ano, 1900), 2200), 1, 1) AND d.data < make_date(least(greatest(p_ano, 1900), 2200) + 1, 1, 1)))
       AND (v_texto IS NULL OR d.titulo ILIKE '%' || v_texto || '%' OR d.numero ILIKE '%' || v_texto || '%' OR c.nome ILIKE '%' || v_texto || '%')
  ), pagina AS (
    SELECT * FROM achados ORDER BY data DESC NULLS LAST, id OFFSET greatest(coalesce(p_de, 0), 0) LIMIT least(greatest(coalesce(p_quantos, 50), 1), 200)
  )
  SELECT (SELECT count(*) FROM achados), (SELECT coalesce(jsonb_agg(to_jsonb(p) ORDER BY p.data DESC NULLS LAST, p.id), '[]'::jsonb) FROM pagina p) INTO v_total, v_linhas;
  RETURN jsonb_build_object('total', v_total, 'linhas', v_linhas);
END;
$function$;

REVOKE ALL ON FUNCTION public.bmg_beta_arquivo_resumo(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.bmg_beta_arquivo_procurar(uuid, text, text[], uuid, integer, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bmg_beta_arquivo_resumo(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_beta_arquivo_procurar(uuid, text, text[], uuid, integer, integer, integer) TO authenticated;

-- ==============================================================================
-- Ensaio: junta um documento, lê-o pelas duas funções, vê que quem é de fora não entra, e desfaz tudo
-- ==============================================================================
DO $ensaio$
DECLARE
  q record; v_ok boolean; v_cli uuid; v_org uuid; r jsonb;
BEGIN
  SELECT c.id, c.organization_id INTO v_cli, v_org FROM public.bmg_beta_clientes c
   WHERE c.deleted_at IS NULL AND public.org_modulo_ativo(c.organization_id, 'bmg_crm') LIMIT 1;
  IF v_cli IS NULL THEN RAISE NOTICE 'Ensaio saltado: não há clientes.'; RETURN; END IF;
  FOR q IN SELECT u.auth_user_id FROM public.anew_memberships m JOIN public.anew_users u ON u.id = m.user_id AND u.deleted_at IS NULL AND u.auth_user_id IS NOT NULL
            WHERE m.organization_id = v_org AND m.status = 'active' AND m.role_is_client IS NOT TRUE LIMIT 200
  LOOP
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', q.auth_user_id, 'role', 'authenticated')::text, true);
    v_ok := public.bmg_beta_membro(v_org);
    EXIT WHEN v_ok;
  END LOOP;
  IF v_ok IS NOT TRUE THEN PERFORM set_config('request.jwt.claims', '', true); RAISE NOTICE 'Ensaio saltado: ninguém da BMG Services.'; RETURN; END IF;
  BEGIN
    INSERT INTO public.bmg_beta_documentos (organization_id, cliente_id, tipo, titulo, numero, data, valor, situacao, caminho)
    VALUES (v_org, v_cli, 'contrato', 'Ensaio 100% do arquivo', '1/2026', DATE '2026-01-31', 10, 'assinado', 'ensaio/a.pdf');
    SELECT x INTO r FROM jsonb_array_elements(public.bmg_beta_arquivo_resumo(v_org)) x WHERE x ->> 'c' = v_cli::text;
    IF r IS NULL OR (r ->> 'contratos')::int <> 1 OR (r ->> 'ate')::int <> 2026 THEN RAISE EXCEPTION 'E1: o resumo não bate: %', r; END IF;
    r := public.bmg_beta_arquivo_procurar(v_org, '100% do arq', ARRAY['contrato'], v_org, 2026);
    IF (r ->> 'total')::int <> 1 THEN RAISE EXCEPTION 'E2: a procura não encontrou o documento: %', r; END IF;
    r := public.bmg_beta_arquivo_procurar(v_org, 'Ensaio_100', NULL, NULL, NULL);
    IF (r ->> 'total')::int <> 0 THEN RAISE EXCEPTION 'E3: o sublinhado valeu por qualquer letra'; END IF;
    RAISE EXCEPTION USING ERRCODE = 'BMSXX', MESSAGE = 'desfazer';
  EXCEPTION WHEN SQLSTATE 'BMSXX' THEN NULL;
  END;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  v_ok := false;
  BEGIN PERFORM public.bmg_beta_arquivo_resumo(v_org); EXCEPTION WHEN insufficient_privilege THEN v_ok := true; END;
  IF NOT v_ok THEN RAISE EXCEPTION 'E4: o resumo abriu a quem não é da empresa'; END IF;
  v_ok := false;
  BEGIN PERFORM public.bmg_beta_arquivo_procurar(v_org); EXCEPTION WHEN insufficient_privilege THEN v_ok := true; END;
  IF NOT v_ok THEN RAISE EXCEPTION 'E5: a procura abriu a quem não é da empresa'; END IF;
  PERFORM set_config('request.jwt.claims', '', true);
END;
$ensaio$;

DO $verificar$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.bmg_beta_arquivo_resumo(uuid)', 'public.bmg_beta_arquivo_procurar(uuid,text,text[],uuid,integer,integer,integer)'] LOOP
    IF has_function_privilege('anon', f, 'EXECUTE') THEN RAISE EXCEPTION 'V1: % ficou aberta a quem não entrou.', f; END IF;
  END LOOP;
  IF has_table_privilege('anon', 'public.bmg_beta_documentos', 'SELECT') OR has_table_privilege('authenticated', 'public.bmg_beta_documentos', 'DELETE') THEN
    RAISE EXCEPTION 'V2: o arquivo ficou aberto demais.';
  END IF;
END;
$verificar$;

NOTIFY pgrst, 'reload schema';
COMMIT;
