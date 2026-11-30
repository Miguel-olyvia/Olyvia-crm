-- 20270132900000: P7 do plano dos Ativos (30/11). As viaturas: o contrato (início, fim, meses, km contratados, manutenção e seguro incluídos), o código, o cartão de combustível (SÓ os
-- 4 últimos dígitos), a Via Verde e o GPS, numa tabela ao lado da Frota; e a EMPRESA UTILIZADORA, uma cedência explícita entre empresas do mesmo grupo, lida por RPC, sem custos.
--
-- Só base de RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...). Lido no remoto a 30/11: a última migration aplicada é a 20270132850000 (documentos); P1 a P6 estão aplicadas
-- (patrimonio_mesmo_grupo, patrimonio_dado_texto, patrimonio_dado_inteiro e patrimonio_dado_data vêm da P4 e da P3). A Frota tem 2 viaturas na nike (as duas apagadas) e nenhuma na
-- Mudelar do RH. Não há viaturas registadas como ativo (zero ativos do tipo viatura).
--
-- !!! ENTRA JUNTO COM O CÓDIGO (src/components/ativos, src/pages/ativos, src/hooks/ativos, src/translations) !!! ----------------------------------------------------------
--  As funções e as tabelas novas não mudam nada do que já existe (a Frota fica como está), por isso a migration sozinha não parte nenhum ecrã. O código novo sem a migration
--  funciona (o separador «Viaturas» diz «ainda não disponível»). O formulário de ativos deixa de oferecer o tipo viatura no mesmo envio (a viatura vive na Frota).
--
-- O QUE FAZ
--  1. Duas tabelas, só pelas RPC (RLS ligada e FORCE, nenhuma política, NENHUM GRANT: o pg_default_acl dá ALL a anon, authenticated e service_role a toda a tabela nova, por isso o
--     REVOKE é explícito): viatura_patrimonio (1 para 1 com fleet_vehicles: o código, o contrato, o cartão em 4 dígitos, a Via Verde, o GPS) e patrimonio_cedencia (a empresa
--     proprietária cede UMA viatura ou UM ativo a outra empresa do mesmo grupo, desde um dia e, se quiser, até outro).
--  2. Quatro funções internas, sem EXECUTE para ninguém de fora: os dois gatilhos de guarda e as duas leituras das cedências recebidas (sem custos).
--     A Frota não tem UNIQUE (id, organization_id) em fleet_vehicles e esta migration não lhe acrescenta nenhuma (nem constraint, nem índice, nem gatilho): a organização da
--     viatura confirma-se num gatilho NESTAS tabelas, como a P4 faz com os fornecedores.
--  3. Cinco RPC (SECURITY DEFINER, search_path vazio, só authenticated): rpc_viaturas_patrimonio_listar (fleet.view; a renda e o valor do seguro só com fleet.costs; o cartão, a Via
--     Verde e o GPS só com fleet.manage), rpc_viatura_patrimonio_gravar (fleet.manage), rpc_patrimonio_cedencia_gravar (fleet.manage para uma viatura, ativos.edit para um
--     ativo, e a empresa utilizadora é do mesmo grupo), rpc_patrimonio_cedencia_terminar e rpc_patrimonio_cedidos_listar (o que uma empresa recebe: só a matrícula, a marca, o modelo,
--     o código, a empresa proprietária e as datas, nunca custos).
--  4. O código da viatura sai do MESMO contador da organização (ativos_proximo_codigo, grupo pessoa e tipo viatura: VIA-VIA) e nunca se repete na organização, nem entre as viaturas
--     nem contra o código de um ativo (a colisão no sentido inverso, um ativo escrito à mão com o código de uma viatura, só se apanha na tabela do ativo, que esta migration não mexe).
--
-- Códigos novos: ATV81 viatura não encontrada, ATV82 dados do contrato inválidos (o DETAIL diz a chave; o cartão com mais de 4 dígitos nunca repete o número), ATV83 cedência inválida
-- (a mesma empresa, fora do grupo, datas, sobreposição, alvo inválido). O DETAIL do ATV83 leva à frente a chave do campo quando o motivo é de um campo (empresa, desde, ate, nota),
-- para o ecrã o pôr junto dele. Uma cedência começa hoje ou antes (Europe/Lisbon): um início futuro é recusado com `desde: ...`.
-- Não mexe: a Frota (nenhuma tabela, constraint, gatilho, vista nem RPC), rpc_ativo_*, rpc_hr_vinculo_terminar, fn_fleet_daily_alerts, nenhuma RLS existente, nenhuma permissão.
-- COMO SE REVERTE: sem ficheiro de reversão nesta pasta, de propósito (estar na pasta é ser aplicada).

BEGIN;
SET LOCAL lock_timeout = '5s';

-- ------------------------------------------------------------------------------------------------ guardas iniciais
DO $guardas$
DECLARE
  v_n integer;
BEGIN
  -- VT01 As tabelas novas ainda não existem.
  IF to_regclass('public.viatura_patrimonio') IS NOT NULL OR to_regclass('public.patrimonio_cedencia') IS NOT NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'VT01: ja existe viatura_patrimonio ou patrimonio_cedencia';
  END IF;
  -- VT02 As funções novas ainda não existem.
  SELECT count(*) INTO v_n FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.proname::text IN ('patrimonio_viatura_guarda', 'patrimonio_cedencia_guarda', 'patrimonio_cedidos_viaturas', 'patrimonio_cedidos_ativos', 'rpc_viaturas_patrimonio_listar',
                             'rpc_viatura_patrimonio_gravar', 'rpc_patrimonio_cedencia_gravar', 'rpc_patrimonio_cedencia_terminar', 'rpc_patrimonio_cedidos_listar');
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'VT02: ja existem funcoes desta migration: ' || v_n::text;
  END IF;
  -- VT03 As dependências existem: a P3 e a P4 (os leitores de chaves e o grupo), a base dos Ativos e a Frota.
  IF to_regprocedure('public.patrimonio_mesmo_grupo(uuid, uuid)') IS NULL
     OR to_regprocedure('public.patrimonio_pode(uuid, text)') IS NULL
     OR to_regprocedure('public.ativos_exigir(uuid, text)') IS NULL
     OR to_regprocedure('public.ativos_hoje()') IS NULL
     OR to_regprocedure('public.ativos_proximo_codigo(uuid, text, text)') IS NULL
     OR to_regprocedure('public.patrimonio_dado_texto(jsonb, text, integer)') IS NULL
     OR to_regprocedure('public.patrimonio_dado_inteiro(jsonb, text, integer, integer)') IS NULL
     OR to_regprocedure('public.patrimonio_dado_data(jsonb, text, date, date)') IS NULL
     OR to_regprocedure('public.fn_fleet_assert(uuid, text[], uuid)') IS NULL
     OR to_regprocedure('public.fn_fleet_can(uuid, text)') IS NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'VT03: falta uma funcao de que esta migration depende (P3, P4, os Ativos ou a Frota)';
  END IF;
  -- VT04 As permissões que as RPC pedem existem (nenhuma é criada aqui).
  SELECT count(*) INTO v_n FROM public.anew_permissions p WHERE p.code IN ('fleet.view', 'fleet.manage', 'fleet.costs', 'ativos.view', 'ativos.edit');
  IF v_n <> 5 THEN
    RAISE EXCEPTION USING MESSAGE = 'VT04: faltam permissoes da Frota ou dos Ativos: ' || v_n::text || ' de 5';
  END IF;
  -- VT05 A chave única (id, organization_id) do ativo, em que a chave estrangeira composta da cedência assenta, e as tabelas ligadas.
  SELECT count(*) INTO v_n FROM pg_constraint k WHERE k.conrelid = 'public.ativo'::regclass AND k.conname::text = 'ativo_id_org_key';
  IF v_n <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'VT05: falta ativo_id_org_key';
  END IF;
  IF to_regclass('public.fleet_vehicles') IS NULL OR to_regclass('public.fleet_compliance') IS NULL OR to_regclass('public.anew_organizations') IS NULL
     OR to_regclass('public.anew_users') IS NULL OR to_regclass('public.ativo') IS NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'VT05: falta uma tabela de que as viaturas dependem';
  END IF;
  -- VT06 Nenhuma função do esquema responde já com ATV81, ATV82 ou ATV83 (os códigos desta migration são só destas).
  SELECT count(*) INTO v_n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prosrc ~ 'ATV8[123]';
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'VT06: os codigos ATV81 a ATV83 ja estao em uso: ' || v_n::text;
  END IF;
  -- VT07 A Frota como está: guarda-se o número de constraints e de gatilhos de fleet_vehicles para a conferência no fim provar que nada lhe mexeu.
  SELECT count(*) INTO v_n FROM pg_constraint k WHERE k.conrelid = 'public.fleet_vehicles'::regclass;
  PERFORM set_config('patrimonio.vt_fleet_constraints', v_n::text, true);
  SELECT count(*) INTO v_n FROM pg_trigger t WHERE t.tgrelid = 'public.fleet_vehicles'::regclass AND NOT t.tgisinternal;
  PERFORM set_config('patrimonio.vt_fleet_gatilhos', v_n::text, true);
END
$guardas$;

-- ------------------------------------------------------------------------------------------------ 1. as tabelas
-- Uma linha por viatura da Frota com registo de património (criada na primeira gravação, com o código). O cartão de combustível guarda SÓ os 4 últimos dígitos: nunca o número completo.
CREATE TABLE public.viatura_patrimonio (
  vehicle_id                  uuid PRIMARY KEY REFERENCES public.fleet_vehicles(id) ON DELETE CASCADE,
  organization_id             uuid NOT NULL REFERENCES public.anew_organizations(id) ON DELETE CASCADE,
  codigo                      text NOT NULL,
  codigo_antigo               text,
  contrato_inicio             date,
  contrato_fim                date,
  contrato_meses              integer,
  km_contratados              integer,
  manutencao_incluida         boolean NOT NULL DEFAULT false,
  seguro_incluido             boolean NOT NULL DEFAULT false,
  cartao_combustivel_ultimos4 text,
  via_verde_id                text,
  gps_imei                    text,
  created_at                  timestamptz NOT NULL DEFAULT now(),
  created_by                  uuid REFERENCES public.anew_users(id) ON DELETE SET NULL,
  updated_at                  timestamptz NOT NULL DEFAULT now(),
  updated_by                  uuid REFERENCES public.anew_users(id) ON DELETE SET NULL,
  CONSTRAINT viatura_patrimonio_codigo CHECK (codigo = btrim(codigo) AND length(codigo) BETWEEN 1 AND 40),
  CONSTRAINT viatura_patrimonio_codigo_antigo CHECK (codigo_antigo IS NULL OR (codigo_antigo = btrim(codigo_antigo) AND length(codigo_antigo) BETWEEN 1 AND 40 AND codigo_antigo !~ '[[:cntrl:]]')),
  CONSTRAINT viatura_patrimonio_contrato_datas CHECK (contrato_inicio IS NULL OR (contrato_inicio >= DATE '2000-01-01' AND contrato_inicio <= DATE '2100-01-01')),
  CONSTRAINT viatura_patrimonio_contrato_fim CHECK (contrato_fim IS NULL OR contrato_inicio IS NULL OR contrato_fim > contrato_inicio),
  CONSTRAINT viatura_patrimonio_contrato_fim_limite CHECK (contrato_fim IS NULL OR contrato_fim <= DATE '2100-01-01'),
  CONSTRAINT viatura_patrimonio_km CHECK (km_contratados IS NULL OR km_contratados > 0),
  CONSTRAINT viatura_patrimonio_meses CHECK (contrato_meses IS NULL OR contrato_meses BETWEEN 1 AND 120),
  CONSTRAINT viatura_patrimonio_ultimos4 CHECK (cartao_combustivel_ultimos4 IS NULL OR cartao_combustivel_ultimos4 ~ '^[0-9]{4}$'),
  CONSTRAINT viatura_patrimonio_via_verde CHECK (via_verde_id IS NULL OR via_verde_id ~ '^[A-Za-z0-9]{4,40}$'),
  CONSTRAINT viatura_patrimonio_imei CHECK (gps_imei IS NULL OR gps_imei ~ '^[0-9]{15}$')
);
-- O código é único na organização (sem distinguir maiúsculas); o código antigo não é único e só serve para pesquisa.
CREATE UNIQUE INDEX viatura_patrimonio_org_codigo_key ON public.viatura_patrimonio (organization_id, lower(codigo));
CREATE INDEX idx_viatura_patrimonio_org ON public.viatura_patrimonio (organization_id);
CREATE INDEX idx_viatura_patrimonio_created_by ON public.viatura_patrimonio (created_by) WHERE created_by IS NOT NULL;
CREATE INDEX idx_viatura_patrimonio_updated_by ON public.viatura_patrimonio (updated_by) WHERE updated_by IS NOT NULL;

-- A cedência de uma viatura OU de um ativo, da empresa proprietária (organization_id) a outra do mesmo grupo (org_utilizadora_id). Só se termina (ate): nunca se muda o alvo, a empresa
-- nem o início. Um mesmo alvo nunca tem duas cedências que se sobreponham (o gatilho de guarda e os dois índices únicos das abertas).
CREATE TABLE public.patrimonio_cedencia (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id   uuid NOT NULL REFERENCES public.anew_organizations(id) ON DELETE CASCADE,
  org_utilizadora_id uuid NOT NULL REFERENCES public.anew_organizations(id) ON DELETE CASCADE,
  vehicle_id        uuid REFERENCES public.fleet_vehicles(id) ON DELETE CASCADE,
  ativo_id          uuid,
  desde             date NOT NULL,
  ate               date,
  nota              text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  created_by        uuid REFERENCES public.anew_users(id) ON DELETE SET NULL,
  CONSTRAINT patrimonio_cedencia_ativo_fkey FOREIGN KEY (ativo_id, organization_id) REFERENCES public.ativo(id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT patrimonio_cedencia_alvo CHECK (num_nonnulls(vehicle_id, ativo_id) = 1),
  CONSTRAINT patrimonio_cedencia_outra_empresa CHECK (org_utilizadora_id <> organization_id),
  CONSTRAINT patrimonio_cedencia_desde CHECK (desde >= DATE '2000-01-01' AND desde <= DATE '2100-01-01'),
  CONSTRAINT patrimonio_cedencia_datas CHECK (ate IS NULL OR ate >= desde),
  CONSTRAINT patrimonio_cedencia_ate_limite CHECK (ate IS NULL OR ate <= DATE '2100-01-01'),
  CONSTRAINT patrimonio_cedencia_nota CHECK (nota IS NULL OR (nota = btrim(nota) AND length(nota) BETWEEN 1 AND 500 AND nota !~ '[[:cntrl:]]'))
);
-- Uma só cedência ABERTA (sem fim) por viatura e por ativo.
CREATE UNIQUE INDEX patrimonio_cedencia_viatura_aberta_key ON public.patrimonio_cedencia (vehicle_id) WHERE ate IS NULL AND vehicle_id IS NOT NULL;
CREATE UNIQUE INDEX patrimonio_cedencia_ativo_aberta_key ON public.patrimonio_cedencia (ativo_id) WHERE ate IS NULL AND ativo_id IS NOT NULL;
CREATE INDEX idx_patrimonio_cedencia_proprietaria ON public.patrimonio_cedencia (organization_id, desde DESC);
CREATE INDEX idx_patrimonio_cedencia_utilizadora ON public.patrimonio_cedencia (org_utilizadora_id, desde DESC);
CREATE INDEX idx_patrimonio_cedencia_viatura ON public.patrimonio_cedencia (vehicle_id) WHERE vehicle_id IS NOT NULL;
CREATE INDEX idx_patrimonio_cedencia_ativo ON public.patrimonio_cedencia (ativo_id, organization_id) WHERE ativo_id IS NOT NULL;
CREATE INDEX idx_patrimonio_cedencia_created_by ON public.patrimonio_cedencia (created_by) WHERE created_by IS NOT NULL;

ALTER TABLE public.viatura_patrimonio ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.viatura_patrimonio FORCE ROW LEVEL SECURITY;
ALTER TABLE public.patrimonio_cedencia ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patrimonio_cedencia FORCE ROW LEVEL SECURITY;

-- O pg_default_acl dá ALL a anon, authenticated e service_role a toda a tabela nova: revoga-se tudo (FORCE RLS sem políticas trava SELECT, INSERT, UPDATE e DELETE, mas não TRUNCATE nem REFERENCES).
REVOKE ALL ON TABLE public.viatura_patrimonio FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON TABLE public.patrimonio_cedencia FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON TABLE public.viatura_patrimonio IS 'O que a Frota não guarda de uma viatura: o código, o contrato, o cartão de combustível (só os 4 últimos dígitos), a Via Verde e o GPS. Só se escreve pelas rpc_viatura_patrimonio_*. RLS FORCE, sem políticas e sem grants. Desde 20270132900000.';
COMMENT ON TABLE public.patrimonio_cedencia IS 'A empresa proprietária cede uma viatura ou um ativo a outra empresa do mesmo grupo (empresa utilizadora). Só se termina, nunca se altera. Lida por RPC, sem custos. RLS FORCE, sem políticas e sem grants. Desde 20270132900000.';
COMMENT ON COLUMN public.viatura_patrimonio.cartao_combustivel_ultimos4 IS 'SÓ os 4 últimos dígitos do cartão de combustível; o número completo nunca se guarda. Desde 20270132900000.';

-- ------------------------------------------------------------------------------------------------ 2. as funções internas e os gatilhos
-- A viatura é da empresa da linha (fleet_vehicles não tem UNIQUE (id, organization_id), por isso não há chave estrangeira composta), a viatura e a empresa nunca mudam, e o código
-- não coincide com o de um ativo da organização. SECURITY DEFINER: lê a Frota e os ativos com os direitos do dono.
CREATE FUNCTION public.patrimonio_viatura_guarda()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.vehicle_id IS DISTINCT FROM OLD.vehicle_id OR NEW.organization_id IS DISTINCT FROM OLD.organization_id) THEN
    RAISE EXCEPTION 'ATV82' USING ERRCODE = 'P0001', DETAIL = 'A viatura e a empresa de um registo não se mudam.';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF NOT EXISTS (SELECT 1 FROM public.fleet_vehicles fv WHERE fv.id = NEW.vehicle_id AND fv.organization_id = NEW.organization_id) THEN
      RAISE EXCEPTION 'ATV81' USING ERRCODE = 'P0001', DETAIL = 'A viatura não existe nesta empresa.';
    END IF;
  END IF;
  IF (TG_OP = 'INSERT' OR NEW.codigo IS DISTINCT FROM OLD.codigo) AND EXISTS (
       SELECT 1 FROM public.ativo a WHERE a.organization_id = NEW.organization_id AND a.codigo IS NOT NULL AND lower(a.codigo) = lower(NEW.codigo)) THEN
    RAISE EXCEPTION 'ATV82' USING ERRCODE = 'P0001', DETAIL = 'codigo: já existe um ativo com este código.';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER trg_viatura_patrimonio_guarda
  BEFORE INSERT OR UPDATE ON public.viatura_patrimonio
  FOR EACH ROW EXECUTE FUNCTION public.patrimonio_viatura_guarda();

-- A cedência: a viatura é da empresa proprietária, só se termina (nunca se muda a empresa, o alvo nem o início) e as datas nunca se sobrepõem no mesmo alvo. O trinco é por alvo (o
-- mesmo para as duas escritas ao mesmo tempo), tomado antes de ler as outras cedências.
CREATE FUNCTION public.patrimonio_cedencia_guarda()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_alvo uuid;
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.organization_id IS DISTINCT FROM OLD.organization_id OR NEW.org_utilizadora_id IS DISTINCT FROM OLD.org_utilizadora_id
                           OR NEW.vehicle_id IS DISTINCT FROM OLD.vehicle_id OR NEW.ativo_id IS DISTINCT FROM OLD.ativo_id OR NEW.desde IS DISTINCT FROM OLD.desde) THEN
    RAISE EXCEPTION 'ATV83' USING ERRCODE = 'P0001', DETAIL = 'Uma cedência só se termina: a empresa, o alvo e o início não se mudam.';
  END IF;
  IF TG_OP = 'INSERT' AND NEW.vehicle_id IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.fleet_vehicles fv WHERE fv.id = NEW.vehicle_id AND fv.organization_id = NEW.organization_id) THEN
      RAISE EXCEPTION 'ATV81' USING ERRCODE = 'P0001', DETAIL = 'A viatura não é da empresa que a cede.';
    END IF;
  END IF;
  v_alvo := coalesce(NEW.vehicle_id, NEW.ativo_id);
  IF v_alvo IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('patrimonio_cedencia:' || v_alvo::text, 0));
    IF EXISTS (SELECT 1 FROM public.patrimonio_cedencia c
                WHERE c.id <> NEW.id AND (c.vehicle_id = NEW.vehicle_id OR c.ativo_id = NEW.ativo_id)
                  AND c.desde <= coalesce(NEW.ate, 'infinity'::date) AND NEW.desde <= coalesce(c.ate, 'infinity'::date)) THEN
      RAISE EXCEPTION 'ATV83' USING ERRCODE = 'P0001', DETAIL = 'desde: Já está cedida nessas datas.';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER trg_patrimonio_cedencia_guarda
  BEFORE INSERT OR UPDATE ON public.patrimonio_cedencia
  FOR EACH ROW EXECUTE FUNCTION public.patrimonio_cedencia_guarda();

-- As viaturas cedidas a uma empresa, em vigor hoje: SÓ a matrícula, a marca, o modelo, o código, a empresa proprietária e as datas (nunca custos nem dados da Frota).
CREATE FUNCTION public.patrimonio_cedidos_viaturas(p_org uuid, p_hoje date)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT coalesce(jsonb_agg(q.j ORDER BY q.placa, q.id), '[]'::jsonb)
    FROM (SELECT c.id, fv.plate AS placa,
                 jsonb_build_object('cedencia_id', c.id, 'vehicle_id', fv.id, 'matricula', fv.plate, 'marca', fv.make, 'modelo', fv.model, 'codigo', vp.codigo,
                                    'empresa_proprietaria', o.name, 'desde', c.desde, 'ate', c.ate) AS j
            FROM public.patrimonio_cedencia c
            JOIN public.fleet_vehicles fv ON fv.id = c.vehicle_id AND fv.organization_id = c.organization_id AND fv.deleted_at IS NULL
            JOIN public.anew_organizations o ON o.id = c.organization_id AND o.deleted_at IS NULL
            LEFT JOIN public.viatura_patrimonio vp ON vp.vehicle_id = fv.id AND vp.organization_id = fv.organization_id
           WHERE c.org_utilizadora_id = p_org AND c.vehicle_id IS NOT NULL AND c.desde <= p_hoje AND (c.ate IS NULL OR c.ate >= p_hoje)
           ORDER BY fv.plate, c.id
           LIMIT 200) q
$$;

-- Os ativos cedidos a uma empresa, em vigor hoje: SÓ o código, o nome, o tipo, o grupo, a empresa proprietária e as datas (nunca valores nem custos).
CREATE FUNCTION public.patrimonio_cedidos_ativos(p_org uuid, p_hoje date)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT coalesce(jsonb_agg(q.j ORDER BY q.nome, q.id), '[]'::jsonb)
    FROM (SELECT c.id, a.nome AS nome,
                 jsonb_build_object('cedencia_id', c.id, 'ativo_id', a.id, 'codigo', a.codigo, 'nome', a.nome, 'tipo', a.tipo, 'grupo', a.grupo,
                                    'empresa_proprietaria', o.name, 'desde', c.desde, 'ate', c.ate) AS j
            FROM public.patrimonio_cedencia c
            JOIN public.ativo a ON a.id = c.ativo_id AND a.organization_id = c.organization_id AND a.estado = 'ativo'
            JOIN public.anew_organizations o ON o.id = c.organization_id AND o.deleted_at IS NULL
           WHERE c.org_utilizadora_id = p_org AND c.ativo_id IS NOT NULL AND c.desde <= p_hoje AND (c.ate IS NULL OR c.ate >= p_hoje)
           ORDER BY a.nome, c.id
           LIMIT 200) q
$$;

REVOKE ALL ON FUNCTION public.patrimonio_viatura_guarda() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_cedencia_guarda() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_cedidos_viaturas(uuid, date) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_cedidos_ativos(uuid, date) FROM PUBLIC, anon, authenticated, service_role;

-- ------------------------------------------------------------------------------------------------ 3. as RPC
-- A lista: as viaturas VIVAS da organização, com o contrato, o seguro e a inspeção em vigor (fleet_compliance is_current), os km atuais e a cedência em vigor. A renda mensal e o valor do
-- seguro só com fleet.costs; o cartão (4 dígitos), a Via Verde e o GPS só com fleet.manage. Mais as viaturas cedidas a esta organização (sem custos) e, a quem gere, as outras empresas do
-- mesmo grupo (a quem ceder). No máximo 500 viaturas (por ordem de matrícula).
CREATE FUNCTION public.rpc_viaturas_patrimonio_listar(p_organization_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c_limite constant integer := 500;
  v_hoje   date := public.ativos_hoje();
  v_custos boolean;
  v_gerir  boolean;
  v_total  integer;
  v_viat   jsonb;
  v_ced    jsonb;
  v_emp    jsonb := '[]'::jsonb;
BEGIN
  PERFORM public.fn_fleet_assert(p_organization_id, ARRAY['fleet.view']);
  v_custos := public.fn_fleet_can(p_organization_id, 'fleet.costs');
  v_gerir := public.fn_fleet_can(p_organization_id, 'fleet.manage');
  SELECT count(*)::integer INTO v_total FROM public.fleet_vehicles fv WHERE fv.organization_id = p_organization_id AND fv.deleted_at IS NULL;
  SELECT coalesce(jsonb_agg(x.j ORDER BY x.placa, x.id), '[]'::jsonb) INTO v_viat
    FROM (SELECT fv.id, fv.plate AS placa,
                 jsonb_build_object(
                   'id', fv.id, 'matricula', fv.plate, 'marca', fv.make, 'modelo', fv.model, 'tipo', fv.vehicle_type, 'estado', fv.status, 'combustivel', fv.fuel_type,
                   'propriedade', fv.ownership, 'km_atuais', fv.odometer_km, 'km_lido_em', fv.odometer_read_on,
                   'codigo', vp.codigo, 'codigo_antigo', vp.codigo_antigo, 'contrato_inicio', vp.contrato_inicio, 'contrato_fim', vp.contrato_fim,
                   'contrato_meses', vp.contrato_meses, 'km_contratados', vp.km_contratados,
                   'manutencao_incluida', coalesce(vp.manutencao_incluida, false), 'seguro_incluido', coalesce(vp.seguro_incluido, false),
                   'seguro_ate', seg.valid_until, 'seguro_isento', coalesce(seg.is_exempt, false),
                   'inspecao_ate', insp.valid_until, 'inspecao_isenta', coalesce(insp.is_exempt, false),
                   'cedencia', CASE WHEN ced.id IS NULL THEN NULL
                                    ELSE jsonb_build_object('id', ced.id, 'org_utilizadora_id', ced.org_utilizadora_id, 'empresa', ced.empresa, 'desde', ced.desde, 'ate', ced.ate, 'nota', ced.nota) END)
                 || CASE WHEN v_custos THEN jsonb_build_object('renda_mensal', fv.monthly_rent, 'seguro_valor', seg.amount) ELSE '{}'::jsonb END
                 || CASE WHEN v_gerir THEN jsonb_build_object('cartao_combustivel_ultimos4', vp.cartao_combustivel_ultimos4, 'via_verde_id', vp.via_verde_id, 'gps_imei', vp.gps_imei) ELSE '{}'::jsonb END AS j
            FROM public.fleet_vehicles fv
            LEFT JOIN public.viatura_patrimonio vp ON vp.vehicle_id = fv.id AND vp.organization_id = fv.organization_id
            LEFT JOIN LATERAL (SELECT fc.valid_until, fc.is_exempt, fc.amount FROM public.fleet_compliance fc
                                WHERE fc.vehicle_id = fv.id AND fc.organization_id = fv.organization_id AND fc.kind = 'insurance' AND fc.is_current
                                ORDER BY fc.valid_until DESC NULLS LAST, fc.created_at DESC LIMIT 1) seg ON true
            LEFT JOIN LATERAL (SELECT fc.valid_until, fc.is_exempt FROM public.fleet_compliance fc
                                WHERE fc.vehicle_id = fv.id AND fc.organization_id = fv.organization_id AND fc.kind = 'inspection' AND fc.is_current
                                ORDER BY fc.valid_until DESC NULLS LAST, fc.created_at DESC LIMIT 1) insp ON true
            LEFT JOIN LATERAL (SELECT c.id, c.org_utilizadora_id, o.name AS empresa, c.desde, c.ate, c.nota FROM public.patrimonio_cedencia c
                                 JOIN public.anew_organizations o ON o.id = c.org_utilizadora_id
                                WHERE c.vehicle_id = fv.id AND c.organization_id = fv.organization_id AND c.desde <= v_hoje AND (c.ate IS NULL OR c.ate >= v_hoje)
                                ORDER BY c.desde DESC LIMIT 1) ced ON true
           WHERE fv.organization_id = p_organization_id AND fv.deleted_at IS NULL
           ORDER BY fv.plate, fv.id
           LIMIT c_limite) x;
  v_ced := public.patrimonio_cedidos_viaturas(p_organization_id, v_hoje);
  IF v_gerir THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'nome', q.name) ORDER BY lower(q.name), q.id), '[]'::jsonb) INTO v_emp
      FROM (SELECT o.id, o.name FROM public.anew_organizations o
             WHERE o.id <> p_organization_id AND o.deleted_at IS NULL AND public.patrimonio_mesmo_grupo(p_organization_id, o.id)
             ORDER BY lower(o.name), o.id LIMIT 50) q;
  END IF;
  RETURN jsonb_build_object('viaturas', v_viat, 'cedidas', v_ced, 'total', v_total, 'truncado', v_total > c_limite, 'pode_gerir', v_gerir, 'pode_ver_custos', v_custos,
                            'empresas_grupo', v_emp);
END;
$$;

-- O contrato e os dados da viatura (fleet.manage). p_dados leva só chaves da lista fechada: as ausentes ficam como estão, as nulas apagam-se. A primeira gravação cria o registo e dá o
-- código (o contador da organização). O cartão só se aceita com 4 dígitos, e o erro nunca repete o que foi enviado.
CREATE FUNCTION public.rpc_viatura_patrimonio_gravar(p_vehicle_id uuid, p_organization_id uuid, p_dados jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  c_chaves constant text[] := ARRAY['contrato_inicio', 'contrato_fim', 'contrato_meses', 'km_contratados', 'manutencao_incluida', 'seguro_incluido', 'cartao_combustivel_ultimos4',
                                    'via_verde_id', 'gps_imei', 'codigo_antigo'];
  v_actor  uuid;
  v_chave  text;
  v_t      text;
  v_det    text;
  v_ant    public.viatura_patrimonio;
  v_n      public.viatura_patrimonio;
  v_existe boolean;
  v_codigo text;
  v_campos text[];
BEGIN
  PERFORM public.fn_fleet_assert(p_organization_id, ARRAY['fleet.manage']);
  SELECT au.id INTO v_actor FROM public.anew_users au WHERE au.auth_user_id = auth.uid() AND au.deleted_at IS NULL LIMIT 1;
  IF p_dados IS NULL OR jsonb_typeof(p_dados) <> 'object' THEN
    RAISE EXCEPTION 'ATV82' USING ERRCODE = 'P0001', DETAIL = 'Os dados do contrato vêm num objeto.';
  END IF;
  FOR v_chave IN SELECT jsonb_object_keys(p_dados) LOOP
    IF NOT (v_chave = ANY (c_chaves)) THEN
      RAISE EXCEPTION 'ATV82' USING ERRCODE = 'P0001', DETAIL = 'Há um dado do contrato que não existe.';
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM public.fleet_vehicles fv WHERE fv.id = p_vehicle_id AND fv.organization_id = p_organization_id AND fv.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'ATV81' USING ERRCODE = 'P0001', DETAIL = 'Viatura não encontrada.';
  END IF;
  -- Duas primeiras gravações da mesma viatura ao mesmo tempo: uma espera pela outra (senão as duas criariam o registo).
  PERFORM pg_advisory_xact_lock(hashtextextended('viatura_patrimonio:' || p_vehicle_id::text, 0));
  SELECT * INTO v_ant FROM public.viatura_patrimonio vp WHERE vp.vehicle_id = p_vehicle_id AND vp.organization_id = p_organization_id;
  v_existe := FOUND;
  IF v_existe THEN
    v_n := v_ant;
  ELSE
    v_n := jsonb_populate_record(NULL::public.viatura_patrimonio, jsonb_build_object('vehicle_id', p_vehicle_id, 'organization_id', p_organization_id,
                                                                                    'manutencao_incluida', false, 'seguro_incluido', false));
  END IF;

  BEGIN
    IF p_dados ? 'codigo_antigo' THEN v_n.codigo_antigo := public.patrimonio_dado_texto(p_dados, 'codigo_antigo', 40); END IF;
    IF p_dados ? 'contrato_meses' THEN v_n.contrato_meses := public.patrimonio_dado_inteiro(p_dados, 'contrato_meses', 1, 120); END IF;
    IF p_dados ? 'km_contratados' THEN v_n.km_contratados := public.patrimonio_dado_inteiro(p_dados, 'km_contratados', 1, 5000000); END IF;
    IF p_dados ? 'contrato_inicio' THEN v_n.contrato_inicio := public.patrimonio_dado_data(p_dados, 'contrato_inicio', DATE '2000-01-01', DATE '2100-01-01'); END IF;
    IF p_dados ? 'contrato_fim' THEN v_n.contrato_fim := public.patrimonio_dado_data(p_dados, 'contrato_fim', DATE '2000-01-01', DATE '2100-01-01'); END IF;
  EXCEPTION WHEN SQLSTATE 'P0001' THEN
    IF SQLERRM <> 'ATV60' THEN
      RAISE;
    END IF;
    GET STACKED DIAGNOSTICS v_det = PG_EXCEPTION_DETAIL;
    RAISE EXCEPTION 'ATV82' USING ERRCODE = 'P0001', DETAIL = v_det;
  END;

  FOREACH v_chave IN ARRAY ARRAY['manutencao_incluida', 'seguro_incluido'] LOOP
    IF p_dados ? v_chave THEN
      IF jsonb_typeof(p_dados -> v_chave) <> 'boolean' THEN
        RAISE EXCEPTION 'ATV82' USING ERRCODE = 'P0001', DETAIL = v_chave || ': sim ou não.';
      END IF;
      IF v_chave = 'manutencao_incluida' THEN
        v_n.manutencao_incluida := (p_dados ->> v_chave)::boolean;
      ELSE
        v_n.seguro_incluido := (p_dados ->> v_chave)::boolean;
      END IF;
    END IF;
  END LOOP;

  -- O cartão (4 dígitos), a Via Verde (4 a 40 letras ou algarismos) e o GPS (IMEI de 15 dígitos): o erro diz a regra e nunca devolve o valor enviado.
  IF p_dados ? 'cartao_combustivel_ultimos4' THEN
    v_t := CASE WHEN jsonb_typeof(p_dados -> 'cartao_combustivel_ultimos4') = 'string' THEN nullif(btrim(p_dados ->> 'cartao_combustivel_ultimos4'), '') END;
    IF jsonb_typeof(p_dados -> 'cartao_combustivel_ultimos4') NOT IN ('string', 'null') OR (v_t IS NOT NULL AND v_t !~ '^[0-9]{4}$') THEN
      RAISE EXCEPTION 'ATV82' USING ERRCODE = 'P0001', DETAIL = 'cartao_combustivel_ultimos4: guarde só os últimos 4 dígitos, nunca o número completo.';
    END IF;
    v_n.cartao_combustivel_ultimos4 := v_t;
  END IF;
  IF p_dados ? 'via_verde_id' THEN
    v_t := CASE WHEN jsonb_typeof(p_dados -> 'via_verde_id') = 'string' THEN nullif(btrim(p_dados ->> 'via_verde_id'), '') END;
    IF jsonb_typeof(p_dados -> 'via_verde_id') NOT IN ('string', 'null') OR (v_t IS NOT NULL AND v_t !~ '^[A-Za-z0-9]{4,40}$') THEN
      RAISE EXCEPTION 'ATV82' USING ERRCODE = 'P0001', DETAIL = 'via_verde_id: de 4 a 40 letras ou algarismos, sem espaços.';
    END IF;
    v_n.via_verde_id := v_t;
  END IF;
  IF p_dados ? 'gps_imei' THEN
    v_t := CASE WHEN jsonb_typeof(p_dados -> 'gps_imei') = 'string' THEN nullif(btrim(p_dados ->> 'gps_imei'), '') END;
    IF jsonb_typeof(p_dados -> 'gps_imei') NOT IN ('string', 'null') OR (v_t IS NOT NULL AND v_t !~ '^[0-9]{15}$') THEN
      RAISE EXCEPTION 'ATV82' USING ERRCODE = 'P0001', DETAIL = 'gps_imei: o IMEI tem 15 dígitos.';
    END IF;
    v_n.gps_imei := v_t;
  END IF;

  -- A coerência do resultado (as CHECK dizem-no em bruto; aqui diz-se com a chave).
  IF v_n.contrato_inicio IS NOT NULL AND v_n.contrato_fim IS NOT NULL AND v_n.contrato_fim <= v_n.contrato_inicio THEN
    RAISE EXCEPTION 'ATV82' USING ERRCODE = 'P0001', DETAIL = 'contrato_fim: o fim do contrato tem de ser depois do início.';
  END IF;

  IF NOT v_existe THEN
    FOR i IN 1..5 LOOP
      v_codigo := public.ativos_proximo_codigo(p_organization_id, 'pessoa', 'viatura');
      EXIT WHEN NOT EXISTS (SELECT 1 FROM public.viatura_patrimonio vp WHERE vp.organization_id = p_organization_id AND lower(vp.codigo) = lower(v_codigo));
      v_codigo := NULL;
    END LOOP;
    IF v_codigo IS NULL THEN
      RAISE EXCEPTION 'ATV82' USING ERRCODE = 'P0001', DETAIL = 'codigo: não foi possível gerar um código livre.';
    END IF;
    INSERT INTO public.viatura_patrimonio (vehicle_id, organization_id, codigo, codigo_antigo, contrato_inicio, contrato_fim, contrato_meses, km_contratados, manutencao_incluida,
                                           seguro_incluido, cartao_combustivel_ultimos4, via_verde_id, gps_imei, created_by, updated_by)
    VALUES (p_vehicle_id, p_organization_id, v_codigo, v_n.codigo_antigo, v_n.contrato_inicio, v_n.contrato_fim, v_n.contrato_meses, v_n.km_contratados, v_n.manutencao_incluida,
            v_n.seguro_incluido, v_n.cartao_combustivel_ultimos4, v_n.via_verde_id, v_n.gps_imei, v_actor, v_actor);
    RETURN jsonb_build_object('vehicle_id', p_vehicle_id, 'codigo', v_codigo, 'criado', true, 'alterado', true);
  END IF;

  v_campos := array_remove(ARRAY[
    CASE WHEN v_n.codigo_antigo               IS DISTINCT FROM v_ant.codigo_antigo               THEN 'codigo_antigo' END,
    CASE WHEN v_n.contrato_inicio             IS DISTINCT FROM v_ant.contrato_inicio             THEN 'contrato_inicio' END,
    CASE WHEN v_n.contrato_fim                IS DISTINCT FROM v_ant.contrato_fim                THEN 'contrato_fim' END,
    CASE WHEN v_n.contrato_meses              IS DISTINCT FROM v_ant.contrato_meses              THEN 'contrato_meses' END,
    CASE WHEN v_n.km_contratados              IS DISTINCT FROM v_ant.km_contratados              THEN 'km_contratados' END,
    CASE WHEN v_n.manutencao_incluida         IS DISTINCT FROM v_ant.manutencao_incluida         THEN 'manutencao_incluida' END,
    CASE WHEN v_n.seguro_incluido             IS DISTINCT FROM v_ant.seguro_incluido             THEN 'seguro_incluido' END,
    CASE WHEN v_n.cartao_combustivel_ultimos4 IS DISTINCT FROM v_ant.cartao_combustivel_ultimos4 THEN 'cartao_combustivel_ultimos4' END,
    CASE WHEN v_n.via_verde_id                IS DISTINCT FROM v_ant.via_verde_id                THEN 'via_verde_id' END,
    CASE WHEN v_n.gps_imei                    IS DISTINCT FROM v_ant.gps_imei                    THEN 'gps_imei' END
  ]::text[], NULL);

  IF cardinality(v_campos) > 0 THEN
    UPDATE public.viatura_patrimonio vp
       SET codigo_antigo = v_n.codigo_antigo, contrato_inicio = v_n.contrato_inicio, contrato_fim = v_n.contrato_fim, contrato_meses = v_n.contrato_meses,
           km_contratados = v_n.km_contratados, manutencao_incluida = v_n.manutencao_incluida, seguro_incluido = v_n.seguro_incluido,
           cartao_combustivel_ultimos4 = v_n.cartao_combustivel_ultimos4, via_verde_id = v_n.via_verde_id, gps_imei = v_n.gps_imei, updated_at = now(), updated_by = v_actor
     WHERE vp.vehicle_id = p_vehicle_id AND vp.organization_id = p_organization_id;
  END IF;
  RETURN jsonb_build_object('vehicle_id', p_vehicle_id, 'codigo', v_ant.codigo, 'criado', false, 'alterado', cardinality(v_campos) > 0);
END;
$$;

-- Cede uma viatura (fleet.manage) ou um ativo (ativos.edit) da empresa proprietária a outra empresa do MESMO grupo. Um só alvo; a empresa utilizadora nunca é a proprietária; as datas
-- coerentes; sem sobreposição (o gatilho). Nada se pede na empresa utilizadora: a decisão é de quem cede.
CREATE FUNCTION public.rpc_patrimonio_cedencia_gravar(p_organization_id uuid, p_vehicle_id uuid, p_ativo_id uuid, p_org_utilizadora_id uuid, p_desde date, p_ate date, p_nota text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_hoje  date := public.ativos_hoje();
  v_actor uuid;
  v_desde date;
  v_nota  text;
  v_id    uuid;
BEGIN
  IF num_nonnulls(p_vehicle_id, p_ativo_id) <> 1 THEN
    RAISE EXCEPTION 'ATV83' USING ERRCODE = 'P0001', DETAIL = 'Indique a viatura ou o ativo a ceder (um só).';
  END IF;
  IF p_vehicle_id IS NOT NULL THEN
    PERFORM public.fn_fleet_assert(p_organization_id, ARRAY['fleet.manage']);
    SELECT au.id INTO v_actor FROM public.anew_users au WHERE au.auth_user_id = auth.uid() AND au.deleted_at IS NULL LIMIT 1;
    IF NOT EXISTS (SELECT 1 FROM public.fleet_vehicles fv WHERE fv.id = p_vehicle_id AND fv.organization_id = p_organization_id AND fv.deleted_at IS NULL) THEN
      RAISE EXCEPTION 'ATV81' USING ERRCODE = 'P0001', DETAIL = 'Viatura não encontrada.';
    END IF;
  ELSE
    v_actor := public.ativos_exigir(p_organization_id, 'ativos.edit');
    IF NOT EXISTS (SELECT 1 FROM public.ativo a WHERE a.id = p_ativo_id AND a.organization_id = p_organization_id AND a.estado = 'ativo') THEN
      RAISE EXCEPTION 'ATV83' USING ERRCODE = 'P0001', DETAIL = 'O ativo não existe ou já está desativado.';
    END IF;
  END IF;
  IF p_org_utilizadora_id IS NULL OR p_org_utilizadora_id = p_organization_id THEN
    RAISE EXCEPTION 'ATV83' USING ERRCODE = 'P0001', DETAIL = 'empresa: A empresa utilizadora tem de ser outra empresa.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.anew_organizations o WHERE o.id = p_org_utilizadora_id AND o.deleted_at IS NULL)
     OR NOT public.patrimonio_mesmo_grupo(p_organization_id, p_org_utilizadora_id) THEN
    RAISE EXCEPTION 'ATV83' USING ERRCODE = 'P0001', DETAIL = 'empresa: A empresa utilizadora não é do mesmo grupo.';
  END IF;
  v_desde := coalesce(p_desde, v_hoje);
  -- Uma cedência começa hoje ou antes: a lista só mostra a cedência em vigor hoje, e uma agendada para depois ficava invisível e sem forma de se gerir.
  IF v_desde > v_hoje THEN
    RAISE EXCEPTION 'ATV83' USING ERRCODE = 'P0001', DETAIL = 'desde: Uma cedência começa hoje ou antes.';
  END IF;
  IF v_desde < DATE '2000-01-01' THEN
    RAISE EXCEPTION 'ATV83' USING ERRCODE = 'P0001', DETAIL = 'desde: A data de início está fora do intervalo permitido.';
  END IF;
  IF p_ate IS NOT NULL AND (p_ate < v_desde OR p_ate > DATE '2100-01-01') THEN
    RAISE EXCEPTION 'ATV83' USING ERRCODE = 'P0001', DETAIL = 'ate: A data de fim não pode ser anterior ao início.';
  END IF;
  v_nota := nullif(btrim(p_nota), '');
  IF v_nota IS NOT NULL AND (length(v_nota) > 500 OR v_nota ~ '[[:cntrl:]]') THEN
    RAISE EXCEPTION 'ATV83' USING ERRCODE = 'P0001', DETAIL = 'nota: A nota tem no máximo 500 caracteres, sem caracteres de controlo.';
  END IF;
  INSERT INTO public.patrimonio_cedencia (organization_id, org_utilizadora_id, vehicle_id, ativo_id, desde, ate, nota, created_by)
  VALUES (p_organization_id, p_org_utilizadora_id, p_vehicle_id, p_ativo_id, v_desde, p_ate, v_nota, v_actor)
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('id', v_id);
END;
$$;

-- Termina uma cedência (p_ate nulo = hoje): só quem tem a permissão do alvo (fleet.manage numa viatura, ativos.edit num ativo). Nunca antes do início, e uma já terminada não se termina
-- outra vez. Só muda o fim: a empresa, o alvo e o início nunca.
CREATE FUNCTION public.rpc_patrimonio_cedencia_terminar(p_id uuid, p_organization_id uuid, p_ate date DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_hoje date := public.ativos_hoje();
  v_c    public.patrimonio_cedencia;
  v_ate  date;
BEGIN
  IF auth.uid() IS NULL OR NOT (public.fn_fleet_can(p_organization_id, 'fleet.manage') OR public.patrimonio_pode(p_organization_id, 'ativos.edit')) THEN
    RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501', DETAIL = 'Não tem permissão para terminar cedências.';
  END IF;
  SELECT * INTO v_c FROM public.patrimonio_cedencia c WHERE c.id = p_id AND c.organization_id = p_organization_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ATV83' USING ERRCODE = 'P0001', DETAIL = 'Cedência não encontrada.';
  END IF;
  IF v_c.vehicle_id IS NOT NULL THEN
    PERFORM public.fn_fleet_assert(p_organization_id, ARRAY['fleet.manage']);
  ELSE
    PERFORM public.ativos_exigir(p_organization_id, 'ativos.edit');
  END IF;
  IF v_c.ate IS NOT NULL AND v_c.ate < v_hoje THEN
    RAISE EXCEPTION 'ATV83' USING ERRCODE = 'P0001', DETAIL = 'Esta cedência já terminou.';
  END IF;
  v_ate := coalesce(p_ate, v_hoje);
  IF v_ate < v_c.desde THEN
    RAISE EXCEPTION 'ATV83' USING ERRCODE = 'P0001', DETAIL = 'ate: A cedência não pode terminar antes de ter começado.';
  END IF;
  IF v_c.ate IS NOT NULL AND v_ate > v_c.ate THEN
    RAISE EXCEPTION 'ATV83' USING ERRCODE = 'P0001', DETAIL = 'ate: A nova data de fim não pode ser depois da atual.';
  END IF;
  UPDATE public.patrimonio_cedencia c SET ate = v_ate WHERE c.id = p_id AND c.organization_id = p_organization_id;
  RETURN jsonb_build_object('id', p_id, 'ate', v_ate);
END;
$$;

-- O que uma empresa recebe por cedência: as viaturas (com fleet.view nela) e os ativos (com ativos.view nela), em vigor hoje, só com os dados que o plano diz. Sem nenhuma das duas, recusa.
CREATE FUNCTION public.rpc_patrimonio_cedidos_listar(p_organization_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_hoje   date := public.ativos_hoje();
  v_frota  boolean;
  v_ativos boolean;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501', DETAIL = 'Não tem permissão para ver as cedências.';
  END IF;
  v_frota := public.fn_fleet_can(p_organization_id, 'fleet.view');
  v_ativos := public.patrimonio_pode(p_organization_id, 'ativos.view');
  IF NOT (v_frota OR v_ativos) THEN
    RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501', DETAIL = 'Não tem permissão para ver as cedências.';
  END IF;
  RETURN jsonb_build_object(
    'viaturas', CASE WHEN v_frota THEN public.patrimonio_cedidos_viaturas(p_organization_id, v_hoje) ELSE '[]'::jsonb END,
    'ativos', CASE WHEN v_ativos THEN public.patrimonio_cedidos_ativos(p_organization_id, v_hoje) ELSE '[]'::jsonb END);
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_viaturas_patrimonio_listar(uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_viaturas_patrimonio_listar(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_viatura_patrimonio_gravar(uuid, uuid, jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_viatura_patrimonio_gravar(uuid, uuid, jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_patrimonio_cedencia_gravar(uuid, uuid, uuid, uuid, date, date, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_patrimonio_cedencia_gravar(uuid, uuid, uuid, uuid, date, date, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_patrimonio_cedencia_terminar(uuid, uuid, date) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_patrimonio_cedencia_terminar(uuid, uuid, date) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_patrimonio_cedidos_listar(uuid) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_patrimonio_cedidos_listar(uuid) TO authenticated;

COMMENT ON FUNCTION public.rpc_viaturas_patrimonio_listar(uuid) IS
  'As viaturas da organização com o contrato, o código, o seguro e a inspeção em vigor e a cedência. fleet.view; a renda e o valor do seguro só com fleet.costs; o cartão, a Via Verde e o GPS só com fleet.manage. Desde 20270132900000.';
COMMENT ON FUNCTION public.rpc_viatura_patrimonio_gravar(uuid, uuid, jsonb) IS
  'Grava o contrato e os dados da viatura (fleet.manage). A primeira gravação dá o código. O cartão só com 4 dígitos. ATV81 e ATV82. Desde 20270132900000.';
COMMENT ON FUNCTION public.rpc_patrimonio_cedencia_gravar(uuid, uuid, uuid, uuid, date, date, text) IS
  'Cede uma viatura (fleet.manage) ou um ativo (ativos.edit) a outra empresa do mesmo grupo. ATV81 e ATV83. Desde 20270132900000.';
COMMENT ON FUNCTION public.rpc_patrimonio_cedencia_terminar(uuid, uuid, date) IS
  'Termina uma cedência (só o fim muda). ATV83. Desde 20270132900000.';
COMMENT ON FUNCTION public.rpc_patrimonio_cedidos_listar(uuid) IS
  'As viaturas (fleet.view) e os ativos (ativos.view) cedidos a uma empresa, em vigor hoje, sem custos. Desde 20270132900000.';

-- As funções e as tabelas novas: a cache do PostgREST tem de as ver.
NOTIFY pgrst, 'reload schema';

-- ------------------------------------------------------------------------------------------------ conferir
DO $conferir$
DECLARE
  v_n     integer;
  v_f     text;
  v_oid   oid;
  v_papel text;
  v_t     text;
  v_veh   uuid;
  v_vorg  uuid;
  v_outra uuid;
BEGIN
  -- VT30 As duas tabelas: RLS ligada e FORCE, nenhuma política, e nenhum privilégio para anon, authenticated nem service_role.
  FOREACH v_t IN ARRAY ARRAY['public.viatura_patrimonio', 'public.patrimonio_cedencia'] LOOP
    v_oid := to_regclass(v_t);
    IF v_oid IS NULL THEN
      RAISE EXCEPTION USING MESSAGE = 'VT30: falta a tabela ' || v_t;
    END IF;
    SELECT count(*) INTO v_n FROM pg_class c WHERE c.oid = v_oid AND c.relrowsecurity AND c.relforcerowsecurity;
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'VT30: a tabela ' || v_t || ' nao tem RLS ligada e FORCE';
    END IF;
    SELECT count(*) INTO v_n FROM pg_policy p WHERE p.polrelid = v_oid;
    IF v_n <> 0 THEN
      RAISE EXCEPTION USING MESSAGE = 'VT30: a tabela ' || v_t || ' tem politicas: ' || v_n::text;
    END IF;
    FOREACH v_papel IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF has_table_privilege(v_papel, v_oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER') THEN
        RAISE EXCEPTION USING MESSAGE = 'VT30: a tabela ' || v_t || ' ficou com privilegios para ' || v_papel;
      END IF;
    END LOOP;
  END LOOP;

  -- VT31 Nenhuma coluna guarda o número completo do cartão, uma palavra-passe, um PIN ou uma chave; a única do cartão é a dos últimos 4 dígitos.
  SELECT count(*) INTO v_n FROM information_schema.columns c
   WHERE c.table_schema = 'public' AND c.table_name IN ('viatura_patrimonio', 'patrimonio_cedencia')
     AND c.column_name::text ~* '(senha|password|passwd|segredo|secret|token|chave|numero_cartao|cartao_numero|(^|_)pin($|_)|(^|_)puk($|_))';
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'VT31: ha colunas que parecem guardar um segredo: ' || v_n::text;
  END IF;
  SELECT count(*) INTO v_n FROM information_schema.columns c WHERE c.table_schema = 'public' AND c.table_name = 'viatura_patrimonio' AND c.column_name::text ~* 'cartao';
  IF v_n <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'VT31: a viatura deve ter uma so coluna do cartao (os 4 ultimos digitos): ' || v_n::text;
  END IF;

  -- VT32 Os gatilhos ligados, os índices únicos e a Frota como estava (o número de constraints e de gatilhos de fleet_vehicles é o da guarda inicial).
  SELECT count(*) INTO v_n FROM pg_trigger t
   WHERE NOT t.tgisinternal AND t.tgenabled = 'O'
     AND ((t.tgrelid = 'public.viatura_patrimonio'::regclass AND t.tgname::text = 'trg_viatura_patrimonio_guarda')
       OR (t.tgrelid = 'public.patrimonio_cedencia'::regclass AND t.tgname::text = 'trg_patrimonio_cedencia_guarda'));
  IF v_n <> 2 THEN
    RAISE EXCEPTION USING MESSAGE = 'VT32: gatilhos novos: ' || v_n::text || ' de 2';
  END IF;
  SELECT count(*) INTO v_n FROM pg_indexes i
   WHERE i.schemaname::text = 'public'
     AND i.indexname::text IN ('viatura_patrimonio_org_codigo_key', 'patrimonio_cedencia_viatura_aberta_key', 'patrimonio_cedencia_ativo_aberta_key');
  IF v_n <> 3 THEN
    RAISE EXCEPTION USING MESSAGE = 'VT32: indices unicos novos: ' || v_n::text || ' de 3';
  END IF;
  SELECT count(*) INTO v_n FROM pg_constraint k WHERE k.conrelid = 'public.fleet_vehicles'::regclass;
  IF v_n::text <> current_setting('patrimonio.vt_fleet_constraints', true) THEN
    RAISE EXCEPTION USING MESSAGE = 'VT32: as constraints de fleet_vehicles mudaram: ' || v_n::text || ' em vez de ' || coalesce(current_setting('patrimonio.vt_fleet_constraints', true), '?');
  END IF;
  SELECT count(*) INTO v_n FROM pg_trigger t WHERE t.tgrelid = 'public.fleet_vehicles'::regclass AND NOT t.tgisinternal;
  IF v_n::text <> current_setting('patrimonio.vt_fleet_gatilhos', true) THEN
    RAISE EXCEPTION USING MESSAGE = 'VT32: os gatilhos de fleet_vehicles mudaram: ' || v_n::text || ' em vez de ' || coalesce(current_setting('patrimonio.vt_fleet_gatilhos', true), '?');
  END IF;

  -- VT33 As CHECK a recusar o que não serve (tentativas de INSERT que têm de falhar; se uma passar, a migration inteira desfaz-se). Precisam de uma viatura real (a guarda do gatilho confirma-a).
  SELECT fv.id, fv.organization_id INTO v_veh, v_vorg FROM public.fleet_vehicles fv ORDER BY fv.id LIMIT 1;
  SELECT o.id INTO v_outra FROM public.anew_organizations o WHERE o.id IS DISTINCT FROM v_vorg ORDER BY o.id LIMIT 1;
  IF v_veh IS NOT NULL AND v_outra IS NOT NULL THEN
    BEGIN
      INSERT INTO public.viatura_patrimonio (vehicle_id, organization_id, codigo, cartao_combustivel_ultimos4) VALUES (v_veh, v_vorg, 'ZZ-TESTE-CHK', '1234567890123456');
      RAISE EXCEPTION USING MESSAGE = 'VT33: o cartao aceitou o numero completo';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
      INSERT INTO public.viatura_patrimonio (vehicle_id, organization_id, codigo, gps_imei) VALUES (v_veh, v_vorg, 'ZZ-TESTE-CHK', '12345');
      RAISE EXCEPTION USING MESSAGE = 'VT33: o GPS aceitou um IMEI com menos de 15 digitos';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
      INSERT INTO public.viatura_patrimonio (vehicle_id, organization_id, codigo, via_verde_id) VALUES (v_veh, v_vorg, 'ZZ-TESTE-CHK', 'a b');
      RAISE EXCEPTION USING MESSAGE = 'VT33: a Via Verde aceitou espacos';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
      INSERT INTO public.viatura_patrimonio (vehicle_id, organization_id, codigo, contrato_inicio, contrato_fim) VALUES (v_veh, v_vorg, 'ZZ-TESTE-CHK', DATE '2026-02-01', DATE '2026-01-01');
      RAISE EXCEPTION USING MESSAGE = 'VT33: o contrato aceitou um fim antes do inicio';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
      INSERT INTO public.patrimonio_cedencia (organization_id, org_utilizadora_id, vehicle_id, desde) VALUES (v_vorg, v_vorg, v_veh, DATE '2026-01-01');
      RAISE EXCEPTION USING MESSAGE = 'VT33: uma cedencia aceitou a mesma empresa';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
      INSERT INTO public.patrimonio_cedencia (organization_id, org_utilizadora_id, vehicle_id, ativo_id, desde) VALUES (v_vorg, v_outra, NULL, NULL, DATE '2026-01-01');
      RAISE EXCEPTION USING MESSAGE = 'VT33: uma cedencia aceitou nao ter alvo';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
      INSERT INTO public.patrimonio_cedencia (organization_id, org_utilizadora_id, vehicle_id, desde, ate) VALUES (v_vorg, v_outra, v_veh, DATE '2026-02-01', DATE '2026-01-01');
      RAISE EXCEPTION USING MESSAGE = 'VT33: uma cedencia aceitou um fim antes do inicio';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
  END IF;

  -- VT34 As funções internas não se chamam de fora; as cinco RPC são SECURITY DEFINER, com search_path vazio, só de authenticated (anon e service_role nunca).
  FOREACH v_f IN ARRAY ARRAY['public.patrimonio_viatura_guarda()', 'public.patrimonio_cedencia_guarda()', 'public.patrimonio_cedidos_viaturas(uuid, date)',
                             'public.patrimonio_cedidos_ativos(uuid, date)'] LOOP
    v_oid := to_regprocedure(v_f);
    IF v_oid IS NULL THEN
      RAISE EXCEPTION USING MESSAGE = 'VT34: falta a funcao ' || v_f;
    END IF;
    FOREACH v_papel IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF has_function_privilege(v_papel, v_oid, 'EXECUTE') THEN
        RAISE EXCEPTION USING MESSAGE = 'VT34: a funcao interna ' || v_f || ' ficou executavel por ' || v_papel;
      END IF;
    END LOOP;
  END LOOP;
  SELECT count(*) INTO v_n FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.proname::text IN ('rpc_viaturas_patrimonio_listar', 'rpc_viatura_patrimonio_gravar', 'rpc_patrimonio_cedencia_gravar', 'rpc_patrimonio_cedencia_terminar', 'rpc_patrimonio_cedidos_listar')
     AND p.prosecdef AND 'search_path=""' = ANY (p.proconfig)
     AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
     AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE');
  IF v_n <> 5 THEN
    RAISE EXCEPTION USING MESSAGE = 'VT34: as cinco RPC tem de ser SECURITY DEFINER, com search_path vazio, so de authenticated (encontradas ' || v_n::text || ' de 5)';
  END IF;
  -- E uma só função de cada nome (nunca duas versões).
  FOREACH v_f IN ARRAY ARRAY['rpc_viaturas_patrimonio_listar', 'rpc_viatura_patrimonio_gravar', 'rpc_patrimonio_cedencia_gravar', 'rpc_patrimonio_cedencia_terminar',
                             'rpc_patrimonio_cedidos_listar', 'patrimonio_viatura_guarda', 'patrimonio_cedencia_guarda', 'patrimonio_cedidos_viaturas', 'patrimonio_cedidos_ativos'] LOOP
    SELECT count(*) INTO v_n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname::text = v_f;
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'VT34: ' || v_f || ' existe ' || v_n::text || ' vezes (esperado 1)';
    END IF;
  END LOOP;

  -- VT35 As RPC a correr: sem sessão (auth.uid() nulo) cada uma recusa com 42501 antes de ler o que quer que seja.
  BEGIN PERFORM public.rpc_viaturas_patrimonio_listar(gen_random_uuid()); RAISE EXCEPTION USING MESSAGE = 'VT35: rpc_viaturas_patrimonio_listar aceitou um pedido sem sessao';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.rpc_viatura_patrimonio_gravar(gen_random_uuid(), gen_random_uuid(), '{}'::jsonb); RAISE EXCEPTION USING MESSAGE = 'VT35: rpc_viatura_patrimonio_gravar aceitou um pedido sem sessao';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.rpc_patrimonio_cedencia_gravar(gen_random_uuid(), gen_random_uuid(), NULL, gen_random_uuid(), NULL, NULL, NULL); RAISE EXCEPTION USING MESSAGE = 'VT35: rpc_patrimonio_cedencia_gravar aceitou um pedido sem sessao';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.rpc_patrimonio_cedencia_gravar(gen_random_uuid(), NULL, gen_random_uuid(), gen_random_uuid(), NULL, NULL, NULL); RAISE EXCEPTION USING MESSAGE = 'VT35: rpc_patrimonio_cedencia_gravar aceitou um ativo sem sessao';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.rpc_patrimonio_cedencia_terminar(gen_random_uuid(), gen_random_uuid(), NULL); RAISE EXCEPTION USING MESSAGE = 'VT35: rpc_patrimonio_cedencia_terminar aceitou um pedido sem sessao';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.rpc_patrimonio_cedidos_listar(gen_random_uuid()); RAISE EXCEPTION USING MESSAGE = 'VT35: rpc_patrimonio_cedidos_listar aceitou um pedido sem sessao';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;

  -- VT36 As leituras das cedências a correr (só leitura): uma empresa sem cedências recebe listas vazias, e uma empresa que não existe também.
  IF public.patrimonio_cedidos_viaturas(gen_random_uuid(), public.ativos_hoje()) <> '[]'::jsonb OR public.patrimonio_cedidos_ativos(gen_random_uuid(), public.ativos_hoje()) <> '[]'::jsonb THEN
    RAISE EXCEPTION USING MESSAGE = 'VT36: uma empresa sem cedencias recebeu cedencias';
  END IF;
END
$conferir$;

COMMIT;
