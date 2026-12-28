-- ==============================================================================
-- 20270174000000 — BMG Services: o mapa de orçamento, com a margem de cada cliente (28/12/2026)
-- ==============================================================================
-- 1. bmg_beta_custos: o que se prevê gastar com cada cliente (gente, subcontratados, consumíveis, equipamento, deslocações) e na estrutura
--    da casa (sem cliente). Só a lê e escreve quem pode editar na BMG Services, como os orçamentos.
-- 2. bmg_beta_custo_pessoas(org): quanto custam as pessoas em cada edifício, somadas. O custo de cada pessoa é o da ficha do RH e divide-se
--    pelos edifícios onde está colocada, pelas horas das rotinas que lá há (sem elas, em partes iguais). Nunca devolve nomes nem salários.
--    Funciona antes e depois do «BMG 35»: sem os lugares das pessoas, usa só quem tem rotinas.
-- Não altera dados. SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- Desfazer: DROP FUNCTION public.bmg_beta_custo_pessoas(uuid); DROP TABLE public.bmg_beta_custos;
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_beta_fornecedores') IS NULL OR to_regclass('public.bmg_beta_modelos') IS NULL THEN RAISE EXCEPTION 'G1: faltam correr primeiro o «BMG 12» e o «BMG 14».'; END IF;
  IF to_regprocedure('public.bmg_beta_ponto_empresas(uuid)') IS NULL THEN RAISE EXCEPTION 'G1: falta correr primeiro o «BMG 13».'; END IF;
  IF to_regprocedure('public.cg_custo_mensal_pessoa(uuid,uuid,date)') IS NULL THEN RAISE EXCEPTION 'G1: falta a função do RH que dá o custo mensal de uma pessoa.'; END IF;
  IF to_regclass('public.bmg_beta_custos') IS NOT NULL THEN RAISE EXCEPTION 'G2: esta migração já correu.'; END IF;
END;
$guardas$;

-- ---------- 1. O que se prevê gastar ----------
CREATE TABLE public.bmg_beta_custos (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL REFERENCES public.anew_organizations (id) ON DELETE RESTRICT,
  cliente_id       uuid NULL,          -- sem cliente: é da estrutura da casa
  servico          text NULL CHECK (servico IS NULL OR servico IN ('limpeza', 'manutencao', 'concierge')),
  tipo             text NOT NULL CHECK (tipo IN ('pessoas', 'fora', 'consumiveis', 'equipamento', 'deslocacoes', 'outro')),
  nome             text NOT NULL CHECK (length(btrim(nome)) BETWEEN 1 AND 200),
  valor            numeric(12, 2) NOT NULL CHECK (valor >= 0),
  cada             text NOT NULL DEFAULT 'mes' CHECK (cada IN ('mes', 'trimestre', 'semestre', 'ano')),
  fornecedor_id    uuid NULL,
  faz_tudo         boolean NOT NULL DEFAULT false,   -- o fornecedor faz o serviço todo: as horas das rotinas deixam de contar
  desde            date NOT NULL,
  ate              date NULL,
  notas            text NULL CHECK (notas IS NULL OR length(notas) <= 1000),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid NULL DEFAULT auth.uid(),
  deleted_at       timestamptz NULL,
  CONSTRAINT bmg_beta_custos_datas CHECK (ate IS NULL OR ate >= desde),
  CONSTRAINT bmg_beta_custos_faz_tudo CHECK (NOT faz_tudo OR (tipo = 'fora' AND cliente_id IS NOT NULL)),
  CONSTRAINT bmg_beta_custos_cliente_fkey FOREIGN KEY (cliente_id, organization_id) REFERENCES public.bmg_beta_clientes (id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT bmg_beta_custos_fornecedor_fkey FOREIGN KEY (fornecedor_id, organization_id) REFERENCES public.bmg_beta_fornecedores (id, organization_id) ON DELETE RESTRICT
);
CREATE INDEX bmg_beta_custos_cliente_idx ON public.bmg_beta_custos (organization_id, cliente_id) WHERE deleted_at IS NULL;
CREATE INDEX bmg_beta_custos_fornecedor_idx ON public.bmg_beta_custos (fornecedor_id) WHERE fornecedor_id IS NOT NULL;
COMMENT ON TABLE public.bmg_beta_custos IS 'BMG Beta: custos previstos por cliente e da estrutura, para o mapa de orçamento. NUNCA se mostra ao cliente nem ao fornecedor.';
CREATE TRIGGER bmg_beta_custos_updated_at BEFORE UPDATE ON public.bmg_beta_custos FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

ALTER TABLE public.bmg_beta_custos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bmg_beta_custos FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.bmg_beta_custos TO service_role;
GRANT SELECT, INSERT, UPDATE ON public.bmg_beta_custos TO authenticated;
CREATE POLICY bmg_beta_custos_ler ON public.bmg_beta_custos FOR SELECT TO authenticated USING (public.bmg_beta_pode_editar(organization_id));
CREATE POLICY bmg_beta_custos_criar ON public.bmg_beta_custos FOR INSERT TO authenticated WITH CHECK (public.bmg_beta_pode_editar(organization_id));
CREATE POLICY bmg_beta_custos_editar ON public.bmg_beta_custos FOR UPDATE TO authenticated
  USING (public.bmg_beta_pode_editar(organization_id)) WITH CHECK (public.bmg_beta_pode_editar(organization_id));

-- ---------- 2. Quanto custam as pessoas em cada edifício ----------
-- Quem vê: o custo dos técnicos das empresas do grupo já o vê quem pode editar na BMG Services (bmg_beta_tecnicos). O das outras pessoas só entra
-- com a permissão do RH para ver retribuições; sem ela, `escondidas` diz quantas ficaram de fora, para o ecrã não dar um total por certo.
CREATE FUNCTION public.bmg_beta_custo_pessoas(p_org uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_uid      uuid := (SELECT auth.uid());
  v_mae      uuid;
  v_empresas uuid[];
  v_hoje     date := (now() AT TIME ZONE 'Europe/Lisbon')::date;
  v_tudo     boolean;
  v_pessoas  uuid[] := '{}';
  v_sitios   uuid[] := '{}';
  v_lugares  boolean := to_regclass('public.bmg_beta_pessoa_locais') IS NOT NULL;
BEGIN
  IF v_uid IS NULL OR p_org IS NULL OR NOT public.bmg_beta_pode_editar(p_org) THEN
    RAISE EXCEPTION 'BMS104: sem permissão para ver os custos desta empresa.' USING ERRCODE = '42501';
  END IF;
  SELECT e.mae, e.empresas INTO v_mae, v_empresas FROM public.bmg_beta_ponto_empresas(p_org) e;
  IF v_mae IS DISTINCT FROM p_org THEN RAISE EXCEPTION 'BMS104: o mapa de orçamento é da BMG Services.' USING ERRCODE = '42501'; END IF;
  v_tudo := public.is_system_admin_user(v_uid) OR public.has_anew_permission_in_org(v_uid, 'hr.pessoas.retribuicao.view', v_mae);

  -- a tabela dos lugares pode ainda não existir: só se toca nela se lá estiver
  IF v_lugares THEN
    EXECUTE 'SELECT coalesce(array_agg(l.pessoa_id ORDER BY l.pessoa_id, l.edificio_id), ''{}''), coalesce(array_agg(l.edificio_id ORDER BY l.pessoa_id, l.edificio_id), ''{}'') FROM public.bmg_beta_pessoa_locais l'
      INTO v_pessoas, v_sitios;
  END IF;

  RETURN (
    WITH gente AS MATERIALIZED (
      SELECT p.id, p.organization_id = v_mae AS da_mae, x.ve,
             CASE op.tipo_negocio WHEN 'limpeza' THEN 'limpeza' WHEN 'manutencao' THEN 'manutencao' WHEN 'concierge' THEN 'concierge' END AS servico,
             CASE WHEN x.ve THEN (public.cg_custo_mensal_pessoa(p.organization_id, p.id, v_hoje) ->> 'mensal')::numeric END AS custo
        FROM public.pessoas p
        LEFT JOIN public.org_perfil op ON op.organization_id = p.organization_id
        CROSS JOIN LATERAL (SELECT v_tudo OR public.has_anew_permission_in_org(v_uid, 'hr.pessoas.retribuicao.view', p.organization_id)
                                   OR (p.organization_id <> v_mae AND public.fn_rh_pessoa_tecnica(p.organization_id, p.id)) AS ve) x
       WHERE p.organization_id = ANY (v_empresas) AND p.deleted_at IS NULL AND p.estado_registo = 'activo'
         AND (p.data_saida IS NULL OR p.data_saida >= v_hoje) AND (p.data_admissao IS NULL OR p.data_admissao <= v_hoje)
         -- quem presta serviços de fora é um subcontratado: conta nos custos «de fora», não aqui
         AND NOT EXISTS (SELECT 1 FROM public.bmg_beta_fornecedor_tecnicos t WHERE t.pessoa_id = p.id)
    ), rotina AS (
      -- o plano de agora: também as rotinas já marcadas para começar nos próximos dois meses
      SELECT r.edificio_id, r.servico, r.tecnico_pessoa_id AS pessoa,
             r.duracao_min * CASE r.frequencia
               WHEN 'diaria' THEN coalesce(nullif(cardinality(r.dias_semana), 0), 5) * 52 / 12.0
               WHEN 'semanal' THEN greatest(cardinality(r.dias_semana), 1) * 52 / 12.0
               WHEN 'quinzenal' THEN greatest(cardinality(r.dias_semana), 1) * 26 / 12.0
               WHEN 'mensal' THEN 1 WHEN 'trimestral' THEN 1 / 3.0 WHEN 'semestral' THEN 1 / 6.0 ELSE 1 / 12.0 END AS minutos
        FROM public.bmg_beta_rotinas r JOIN public.bmg_beta_contratos k ON k.id = r.contrato_id AND k.estado = 'ativo' AND k.deleted_at IS NULL
       WHERE r.organization_id = p_org AND r.ativa AND r.deleted_at IS NULL AND r.data_inicio <= v_hoje + 60 AND (r.data_fim IS NULL OR r.data_fim >= v_hoje)
    ), sitio AS (
      SELECT s.pessoa, e.id AS edificio, e.cliente_id
        FROM (SELECT a.pessoa, a.edificio FROM unnest(v_pessoas, v_sitios) a(pessoa, edificio) UNION SELECT r.pessoa, r.edificio_id FROM rotina r WHERE r.pessoa IS NOT NULL) s
        JOIN public.bmg_beta_edificios e ON e.id = s.edificio AND e.organization_id = p_org AND e.deleted_at IS NULL
    ), peso AS (
      SELECT g.id, g.servico, g.custo, s.edificio, s.cliente_id, count(*) OVER w AS n, m.minutos, bool_and(m.minutos > 0) OVER w AS com_horas, sum(m.minutos) OVER w AS total
        FROM gente g JOIN sitio s ON s.pessoa = g.id
        CROSS JOIN LATERAL (SELECT coalesce(sum(r.minutos), 0) AS minutos FROM rotina r WHERE r.edificio_id = s.edificio AND r.servico = g.servico) m
       WHERE NOT g.da_mae AND g.servico IS NOT NULL
      WINDOW w AS (PARTITION BY g.id)
    ), lugar AS (
      SELECT edificio, cliente_id, servico, count(*) AS pessoas, count(*) FILTER (WHERE custo IS NULL) AS sem_custo, bool_or(n > 1) AS repartido,
             round(coalesce(sum(custo * CASE WHEN com_horas THEN minutos / total ELSE 1.0 / n END), 0), 2) AS custo
        FROM peso GROUP BY edificio, cliente_id, servico
    )
    SELECT jsonb_build_object(
      'com_lugares', v_lugares,
      'lugares', coalesce((SELECT jsonb_agg(jsonb_build_object('edificio_id', l.edificio, 'cliente_id', l.cliente_id, 'servico', l.servico, 'custo', l.custo, 'pessoas', l.pessoas, 'sem_custo', l.sem_custo, 'repartido', l.repartido) ORDER BY l.custo DESC, l.edificio) FROM lugar l), '[]'::jsonb),
      -- quem trabalha numa das empresas mas não se sabe onde
      'sem_lugar', (SELECT jsonb_build_object('custo', coalesce(round(sum(g.custo), 2), 0), 'pessoas', count(*)) FROM gente g WHERE NOT g.da_mae AND g.ve AND NOT EXISTS (SELECT 1 FROM peso x WHERE x.id = g.id)),
      'estrutura', (SELECT jsonb_build_object('custo', coalesce(round(sum(g.custo), 2), 0), 'pessoas', count(*)) FROM gente g WHERE g.da_mae AND g.ve),
      'sem_custo', (SELECT count(*) FROM gente g WHERE g.ve AND g.custo IS NULL),
      'escondidas', (SELECT count(*) FROM gente g WHERE NOT g.ve)));
END;
$function$;
REVOKE ALL ON FUNCTION public.bmg_beta_custo_pessoas(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bmg_beta_custo_pessoas(uuid) TO authenticated, service_role;
COMMENT ON FUNCTION public.bmg_beta_custo_pessoas(uuid) IS 'Custo mensal das pessoas por edifício e serviço, somado, para o mapa de orçamento. Sem nomes nem salários.';

DO $verificar$
BEGIN
  IF has_function_privilege('anon', 'public.bmg_beta_custo_pessoas(uuid)', 'EXECUTE') OR NOT has_function_privilege('authenticated', 'public.bmg_beta_custo_pessoas(uuid)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V1: as permissões da função não ficaram como deviam.';
  END IF;
  IF has_table_privilege('anon', 'public.bmg_beta_custos', 'SELECT') OR has_table_privilege('authenticated', 'public.bmg_beta_custos', 'DELETE') OR NOT (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = 'public.bmg_beta_custos'::regclass) THEN
    RAISE EXCEPTION 'V2: a tabela dos custos não ficou fechada.';
  END IF;
END;
$verificar$;

NOTIFY pgrst, 'reload schema';
COMMIT;
