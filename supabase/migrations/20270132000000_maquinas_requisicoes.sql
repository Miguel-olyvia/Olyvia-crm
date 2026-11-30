-- 20270132000000: requisições do armazém (30/11, o dono: «a lavadora sai às 9h com o Zé para a obra X, volta às 18h, com o horímetro e a
-- checklist»; e «primeiro o armazém ligado à máquina, só depois a requisição»).
--
-- Só base de RH. Duas peças, por esta ordem:
--   1) O ARMAZÉM DE CASA de uma máquina de serviço: coluna nova public.ativo.armazem_casa_id (FK composta para warehouses, só no grupo
--      «servico»). A coluna ativo.warehouse_id fica intacta, com o sentido de hoje (a estrutura «instalações» é o próprio armazém). Um
--      equipamento novo do catálogo passa o seu warehouse_id ao ativo que cria (gatilho do catálogo), e uma carga única herda o dos
--      ativos de serviço que já existiam; o resto escolhe-se à mão no detalhe da máquina (rpc_maquina_armazem_definir). O armazém não
--      contraria a ligação que já existe (cat_equipamentos.warehouse_id): editar o armazém do equipamento acompanha as máquinas ligadas
--      (gatilho trg_cat_equipamento_armazem_casa) e escolher à mão um armazém diferente do do equipamento é recusado (ATV54).
--   2) A REQUISIÇÃO (public.maquina_requisicao): quem levanta, para que obra ou destino, a saída com data E HORA, o regresso previsto,
--      o horímetro e a checklist (5 itens, OK ou NC) à saída e ao regresso, o estado no regresso (ok, com danos, avariada), quem
--      autorizou (o utilizador que regista) e quem registou o regresso. Uma só aberta por máquina (índice único parcial). O histórico
--      nunca se altera nem se apaga (gatilhos). Uma máquina requisitada não se desativa nem fica sem armazém de casa.
--
-- Cinco RPC novas (security definer, search_path vazio, só authenticated): rpc_maquinas_opcoes, rpc_maquina_armazem_definir,
-- rpc_maquina_requisitar, rpc_maquina_regresso e rpc_maquina_requisicoes_listar. Ver = ativos.view; escrever = ativos.edit.
-- As RPC rpc_ativos_listar e rpc_ativo_ler ganham chaves novas de forma aditiva (armazem_casa_*, incluindo armazem_casa_do_catalogo, requisicao_aberta, ultimo_regresso_*):
-- o ecrã antigo continua a funcionar sem o código novo, e o código novo é tolerante à falta delas. Cada substituição para a migration
-- se o trecho não aparecer exactamente uma vez no corpo real (MRQ20 e MRQ21). O código que usa isto (src/components/ativos e
-- src/hooks/ativos) entra no mesmo envio.
--
-- Códigos de erro novos, todos P0001 com o motivo em pt-PT no DETAIL: ATV38 a ATV54 (ATV54: o armazém da máquina vem do equipamento do catálogo).
-- Medido no mapa: nenhum equipamento do catálogo tinha armazém, por isso a carga herda 0 e os armazéns de casa escolhem-se à mão.

BEGIN;

-- ------------------------------------------------------------------------------------------------ guardas iniciais
DO $guardas$
DECLARE
  v_def text;
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns c
              WHERE c.table_schema = 'public' AND c.table_name = 'ativo' AND c.column_name = 'armazem_casa_id') THEN
    RAISE EXCEPTION 'MRQ01: a coluna ativo.armazem_casa_id ja existe';
  END IF;
  IF to_regclass('public.maquina_requisicao') IS NOT NULL THEN
    RAISE EXCEPTION 'MRQ02: a tabela maquina_requisicao ja existe';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p
              WHERE p.pronamespace = 'public'::regnamespace AND (p.proname ~ '^maquina_' OR p.proname ~ '^rpc_maquina')) THEN
    RAISE EXCEPTION 'MRQ03: ja existe uma funcao maquina_ ou rpc_maquina';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.warehouses'::regclass AND k.conname = 'warehouses_id_org_key') THEN
    RAISE EXCEPTION 'MRQ04: falta warehouses_id_org_key';
  END IF;
  SELECT pg_get_constraintdef(k.oid)::text INTO v_def
    FROM pg_constraint k WHERE k.conrelid = 'public.ativo_eventos'::regclass AND k.conname = 'ativo_eventos_tipo_valido';
  IF v_def IS NULL OR position('ocupacao_corrigida' IN v_def) = 0 OR position('requisitado' IN v_def) > 0 THEN
    RAISE EXCEPTION 'MRQ05: ativo_eventos_tipo_valido nao esta no estado esperado';
  END IF;
  SELECT pg_get_constraintdef(k.oid)::text INTO v_def
    FROM pg_constraint k WHERE k.conrelid = 'public.ativo_eventos'::regclass AND k.conname = 'ativo_eventos_campos';
  IF v_def IS NULL OR position('devolucao' IN v_def) = 0 OR position('armazem_casa_id' IN v_def) > 0 THEN
    RAISE EXCEPTION 'MRQ06: ativo_eventos_campos nao esta no estado esperado';
  END IF;
  SELECT p.prosrc::text INTO v_def FROM pg_proc p WHERE p.oid = 'public.cat_equipamento_novo_cria_ativo()'::regprocedure;
  IF position('CEA03' IN v_def) = 0 OR position($q$'comprado', NULL, NULL, NULL);$q$ IN v_def) = 0 OR position('armazem_casa' IN v_def) > 0 THEN
    RAISE EXCEPTION 'MRQ07: cat_equipamento_novo_cria_ativo nao e a versao esperada';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p
              WHERE p.oid IN ('public.rpc_ativos_listar(uuid,boolean)'::regprocedure, 'public.rpc_ativo_ler(uuid,uuid)'::regprocedure)
                AND position('maquina_json' IN p.prosrc::text) > 0) THEN
    RAISE EXCEPTION 'MRQ08: rpc_ativos_listar ou rpc_ativo_ler ja usam maquina_json';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.pessoas'::regclass AND k.conname = 'pessoas_id_org_key') THEN
    RAISE EXCEPTION 'MRQ09: falta pessoas_id_org_key';
  END IF;
END
$guardas$;

-- ------------------------------------------------------------------------------------------------ 1. armazém de casa no ativo
ALTER TABLE public.ativo ADD COLUMN armazem_casa_id uuid;
ALTER TABLE public.ativo
  ADD CONSTRAINT ativo_armazem_casa_fkey
  FOREIGN KEY (armazem_casa_id, organization_id) REFERENCES public.warehouses (id, organization_id) ON DELETE RESTRICT;
ALTER TABLE public.ativo
  ADD CONSTRAINT ativo_armazem_casa_so_servico CHECK (armazem_casa_id IS NULL OR grupo = 'servico');
CREATE INDEX idx_ativo_armazem_casa ON public.ativo (armazem_casa_id) WHERE armazem_casa_id IS NOT NULL;
COMMENT ON COLUMN public.ativo.armazem_casa_id IS
'Armazém de casa de uma máquina do grupo Serviço: de onde sai e para onde volta numa requisição. Diferente de warehouse_id (a estrutura «instalações» é o próprio armazém). Que o armazém seja da organização, não esteja apagado e não seja viatura verifica-se nas RPC no momento de escolher. Desde 20270132000000.';

-- ------------------------------------------------------------------------------------------------ 2. ativo_eventos: tipos e campos novos
ALTER TABLE public.ativo_eventos DROP CONSTRAINT ativo_eventos_tipo_valido;
ALTER TABLE public.ativo_eventos ADD CONSTRAINT ativo_eventos_tipo_valido CHECK (
  tipo IN ('criado', 'alterado', 'desativado', 'reativado', 'ligado', 'desligado', 'ocupacao_corrigida', 'requisitado', 'regressado'));
ALTER TABLE public.ativo_eventos DROP CONSTRAINT ativo_eventos_campos;
ALTER TABLE public.ativo_eventos ADD CONSTRAINT ativo_eventos_campos CHECK (
  cardinality(campos) <= 26
  AND campos <@ ARRAY['nome', 'tipo', 'codigo', 'num_serie', 'cat_equipamento_id', 'data_compra', 'valor_compra',
                      'valor_residual', 'vida_meses', 'manutencao_ano', 'centro_custo_id', 'localizacao', 'notas',
                      'estado', 'desativado_em', 'desativado_motivo', 'desativado_nota',
                      'forma_aquisicao', 'renda_mensal', 'inicio_aluguer', 'fim_aluguer', 'vida_origem',
                      'warehouse_id', 'entrega', 'devolucao', 'armazem_casa_id']::text[]
  AND (tipo <> 'ocupacao_corrigida' OR (cardinality(campos) >= 1 AND campos <@ ARRAY['entrega', 'devolucao']::text[])));

-- ------------------------------------------------------------------------------------------------ 3. funções internas
-- A checklist: lista fixa, fonte única na base (o ecrã tem a mesma lista em lib/requisicao.ts, por esta ordem de apresentação).
CREATE FUNCTION public.maquina_checklist_itens()
RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
  SELECT ARRAY['limpa', 'funciona', 'sem_danos_visiveis', 'acessorios_completos', 'mangueiras_cabos']::text[]
$$;

-- Forma guardada: um objecto com TODOS os itens e cada valor «ok» ou «nc». Sem subconsultas na CHECK: a CHECK chama esta função.
CREATE FUNCTION public.maquina_checklist_valida(p jsonb)
RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
  SELECT CASE
    WHEN p IS NULL OR jsonb_typeof(p) <> 'object' THEN false
    ELSE p ?& public.maquina_checklist_itens()
         AND (SELECT count(*) FROM jsonb_object_keys(p)) = cardinality(public.maquina_checklist_itens())
         AND NOT EXISTS (SELECT 1 FROM jsonb_each(p) e WHERE e.value NOT IN ('"ok"'::jsonb, '"nc"'::jsonb))
  END
$$;

-- Texto livre: caracteres de controlo (menos a mudança de linha) viram espaço, apara, vazio vira NULL.
CREATE FUNCTION public.maquina_limpar(t text)
RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
  SELECT nullif(btrim(regexp_replace(t, '[\x01-\x09\x0b-\x1f\x7f]', ' ', 'g'), E' \n'), '')
$$;

CREATE FUNCTION public.maquina_nome_pessoa(p_nome_completo text, p_primeiro text, p_apelido text)
RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = ''
AS $$
  SELECT coalesce(nullif(btrim(p_nome_completo), ''), nullif(btrim(concat_ws(' ', p_primeiro, p_apelido)), ''))
$$;

-- Quem pode levantar ou devolver: pessoa do RH da organização, não apagada, ativa e que ainda não saiu.
CREATE FUNCTION public.maquina_pessoa_valida(p_org uuid, p_pessoa uuid)
RETURNS boolean
LANGUAGE sql STABLE SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.pessoas p
     WHERE p.id = p_pessoa AND p.organization_id = p_org AND p.deleted_at IS NULL AND p.estado_registo = 'activo'
       AND (p.data_saida IS NULL OR p.data_saida >= public.ativos_hoje()))
$$;

REVOKE ALL ON FUNCTION public.maquina_checklist_itens() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.maquina_checklist_valida(jsonb) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.maquina_limpar(text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.maquina_nome_pessoa(text, text, text) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.maquina_pessoa_valida(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;

-- ------------------------------------------------------------------------------------------------ 4. a tabela das requisições
CREATE TABLE public.maquina_requisicao (
  id                          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id             uuid NOT NULL,
  ativo_id                    uuid NOT NULL,
  -- O armazém de casa NO MOMENTO da saída (cópia para o histórico).
  armazem_id                  uuid NOT NULL,
  -- Quem levanta.
  pessoa_id                   uuid NOT NULL,
  ops_obra_id                 uuid,
  -- Sempre preenchido: com obra é a cópia «código - título»; sem obra é o texto livre.
  destino_texto               text NOT NULL,
  saida_em                    timestamptz NOT NULL,
  regresso_previsto_em        timestamptz NOT NULL,
  -- Quem autoriza = o utilizador que regista a saída.
  autorizada_por              uuid,
  autorizada_auth_uid         uuid NOT NULL,
  horimetro_saida             numeric(10,1),
  checklist_saida             jsonb NOT NULL,
  acessorios_saida            text,
  notas_saida                 text,
  estado                      text NOT NULL DEFAULT 'aberta',
  regresso_em                 timestamptz,
  devolvida_por_pessoa_id     uuid,
  regresso_registado_por      uuid,
  regresso_registado_auth_uid uuid,
  horimetro_regresso          numeric(10,1),
  checklist_regresso          jsonb,
  acessorios_regresso         text,
  estado_regresso             text,
  danos_descricao             text,
  notas_regresso              text,
  criado_em                   timestamptz NOT NULL DEFAULT now(),
  atualizado_em               timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT maquina_requisicao_ativo_fkey
    FOREIGN KEY (ativo_id, organization_id) REFERENCES public.ativo (id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT maquina_requisicao_armazem_fkey
    FOREIGN KEY (armazem_id, organization_id) REFERENCES public.warehouses (id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT maquina_requisicao_pessoa_fkey
    FOREIGN KEY (pessoa_id, organization_id) REFERENCES public.pessoas (id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT maquina_requisicao_devolvida_por_fkey
    FOREIGN KEY (devolvida_por_pessoa_id, organization_id) REFERENCES public.pessoas (id, organization_id) ON DELETE RESTRICT,
  -- Apagar a obra só tira a ligação (o destino_texto guarda o nome). A obra da mesma organização verifica-se nas RPC.
  CONSTRAINT maquina_requisicao_obra_fkey
    FOREIGN KEY (ops_obra_id) REFERENCES public.ops_obra (id) ON DELETE SET NULL,
  CONSTRAINT maquina_requisicao_autorizada_por_fkey
    FOREIGN KEY (autorizada_por) REFERENCES public.anew_users (id) ON DELETE SET NULL,
  CONSTRAINT maquina_requisicao_regresso_por_fkey
    FOREIGN KEY (regresso_registado_por) REFERENCES public.anew_users (id) ON DELETE SET NULL,

  CONSTRAINT maquina_requisicao_estado_valido CHECK (estado IN ('aberta', 'devolvida')),
  CONSTRAINT maquina_requisicao_estado_regresso_valido CHECK (estado_regresso IS NULL OR estado_regresso IN ('ok', 'com_danos', 'avariada')),
  CONSTRAINT maquina_requisicao_fecho_coerente CHECK (
    (estado = 'aberta'
      AND regresso_em IS NULL AND devolvida_por_pessoa_id IS NULL AND regresso_registado_por IS NULL
      AND regresso_registado_auth_uid IS NULL AND horimetro_regresso IS NULL AND checklist_regresso IS NULL
      AND acessorios_regresso IS NULL AND estado_regresso IS NULL AND danos_descricao IS NULL AND notas_regresso IS NULL)
    OR
    (estado = 'devolvida'
      AND regresso_em IS NOT NULL AND devolvida_por_pessoa_id IS NOT NULL AND regresso_registado_auth_uid IS NOT NULL
      AND checklist_regresso IS NOT NULL AND estado_regresso IS NOT NULL
      AND (estado <> 'devolvida' OR horimetro_saida IS NULL OR horimetro_regresso IS NOT NULL))),
  CONSTRAINT maquina_requisicao_datas CHECK (
    regresso_previsto_em > saida_em
    AND regresso_previsto_em <= saida_em + interval '366 days'
    AND (regresso_em IS NULL OR regresso_em >= saida_em)),
  CONSTRAINT maquina_requisicao_horimetro CHECK (
    (horimetro_saida IS NULL OR (horimetro_saida >= 0 AND horimetro_saida < 1000000))
    AND (horimetro_regresso IS NULL OR (horimetro_regresso >= 0 AND horimetro_regresso < 1000000))
    AND (horimetro_regresso IS NULL OR horimetro_saida IS NULL OR horimetro_regresso >= horimetro_saida)),
  CONSTRAINT maquina_requisicao_checklist CHECK (
    public.maquina_checklist_valida(checklist_saida)
    AND (checklist_regresso IS NULL OR public.maquina_checklist_valida(checklist_regresso))),
  CONSTRAINT maquina_requisicao_danos CHECK (
    estado_regresso IS NULL
    OR ((estado_regresso IN ('com_danos', 'avariada')) = (coalesce(char_length(btrim(danos_descricao)), 0) >= 3))),
  CONSTRAINT maquina_requisicao_textos CHECK (
    char_length(btrim(destino_texto)) BETWEEN 1 AND 200
    AND (acessorios_saida IS NULL OR char_length(acessorios_saida) <= 500)
    AND (acessorios_regresso IS NULL OR char_length(acessorios_regresso) <= 500)
    AND (notas_saida IS NULL OR char_length(notas_saida) <= 1000)
    AND (notas_regresso IS NULL OR char_length(notas_regresso) <= 1000)
    AND (danos_descricao IS NULL OR char_length(danos_descricao) <= 1000))
);

COMMENT ON TABLE public.maquina_requisicao IS
'Requisições de máquinas do grupo Serviço (saída com data e hora, regresso, horímetro e checklist). O histórico nunca se altera nem se apaga. Acesso só pelas RPC rpc_maquina*. Desde 20270132000000.';

-- Uma só requisição aberta por máquina.
CREATE UNIQUE INDEX maquina_requisicao_uma_aberta ON public.maquina_requisicao (ativo_id) WHERE estado = 'aberta';
CREATE INDEX idx_maquina_requisicao_abertas ON public.maquina_requisicao (organization_id, regresso_previsto_em) WHERE estado = 'aberta';
CREATE INDEX idx_maquina_requisicao_ativo ON public.maquina_requisicao (ativo_id, saida_em DESC);
CREATE INDEX idx_maquina_requisicao_obra ON public.maquina_requisicao (ops_obra_id) WHERE ops_obra_id IS NOT NULL;

-- Direitos e RLS: ninguém lê nem escreve directamente; só as RPC (igual ao que o ativo faz).
REVOKE ALL ON TABLE public.maquina_requisicao FROM PUBLIC, anon, authenticated, service_role;
ALTER TABLE public.maquina_requisicao ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.maquina_requisicao FORCE ROW LEVEL SECURITY;

-- Defesa em profundidade (para o dia em que alguém conceda direitos de tabela). Nenhuma política de DELETE: apagar é proibido.
CREATE POLICY maquina_requisicao_ler ON public.maquina_requisicao FOR SELECT TO authenticated
  USING (public.has_anew_permission_in_org((SELECT auth.uid()), 'ativos.view', organization_id));
CREATE POLICY maquina_requisicao_criar ON public.maquina_requisicao FOR INSERT TO authenticated
  WITH CHECK (public.has_anew_permission_in_org((SELECT auth.uid()), 'ativos.edit', organization_id));
CREATE POLICY maquina_requisicao_editar ON public.maquina_requisicao FOR UPDATE TO authenticated
  USING (public.has_anew_permission_in_org((SELECT auth.uid()), 'ativos.edit', organization_id))
  WITH CHECK (public.has_anew_permission_in_org((SELECT auth.uid()), 'ativos.edit', organization_id));

-- ------------------------------------------------------------------------------------------------ 5. gatilhos
CREATE FUNCTION public.maquina_requisicao_atualizado_em()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.atualizado_em := now();
  RETURN NEW;
END
$$;

-- O histórico não muda: só se fecha uma requisição aberta (as colunas do regresso) e as FKs podem pôr a NULL a obra ou o utilizador
-- (ON DELETE SET NULL). Uma linha devolvida não muda mais.
CREATE FUNCTION public.maquina_requisicao_guarda()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_livres text[] := ARRAY['atualizado_em'];
BEGIN
  IF OLD.ops_obra_id IS NOT NULL AND NEW.ops_obra_id IS NULL THEN v_livres := v_livres || 'ops_obra_id'::text; END IF;
  IF OLD.autorizada_por IS NOT NULL AND NEW.autorizada_por IS NULL THEN v_livres := v_livres || 'autorizada_por'::text; END IF;
  IF OLD.regresso_registado_por IS NOT NULL AND NEW.regresso_registado_por IS NULL THEN v_livres := v_livres || 'regresso_registado_por'::text; END IF;
  IF OLD.estado = 'aberta' THEN
    v_livres := v_livres || ARRAY['estado', 'regresso_em', 'devolvida_por_pessoa_id', 'regresso_registado_por', 'regresso_registado_auth_uid',
                                  'horimetro_regresso', 'checklist_regresso', 'acessorios_regresso', 'estado_regresso',
                                  'danos_descricao', 'notas_regresso'];
  END IF;
  IF (to_jsonb(OLD) - v_livres) IS DISTINCT FROM (to_jsonb(NEW) - v_livres) THEN
    RAISE EXCEPTION 'ATV53' USING ERRCODE = 'P0001', DETAIL = 'O historico de requisicoes nao se altera nem se apaga.';
  END IF;
  RETURN NEW;
END
$$;

CREATE FUNCTION public.maquina_requisicao_sem_apagar()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION 'ATV53' USING ERRCODE = 'P0001', DETAIL = 'O historico de requisicoes nao se altera nem se apaga.';
END
$$;

-- Uma máquina requisitada não se desativa (assim rpc_ativo_desativar não se reescreve).
CREATE FUNCTION public.maquina_desativar_guarda()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF OLD.estado = 'ativo' AND NEW.estado = 'desativado'
     AND EXISTS (SELECT 1 FROM public.maquina_requisicao q
                  WHERE q.ativo_id = OLD.id AND q.organization_id = OLD.organization_id AND q.estado = 'aberta') THEN
    RAISE EXCEPTION 'ATV51' USING ERRCODE = 'P0001', DETAIL = 'A maquina esta requisitada: registe o regresso antes de a desativar.';
  END IF;
  RETURN NEW;
END
$$;

REVOKE ALL ON FUNCTION public.maquina_requisicao_atualizado_em() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.maquina_requisicao_guarda() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.maquina_requisicao_sem_apagar() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.maquina_desativar_guarda() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_maquina_requisicao_atualizado_em ON public.maquina_requisicao;
CREATE TRIGGER trg_maquina_requisicao_atualizado_em
  BEFORE UPDATE ON public.maquina_requisicao
  FOR EACH ROW EXECUTE FUNCTION public.maquina_requisicao_atualizado_em();
DROP TRIGGER IF EXISTS trg_maquina_requisicao_guarda ON public.maquina_requisicao;
CREATE TRIGGER trg_maquina_requisicao_guarda
  BEFORE UPDATE ON public.maquina_requisicao
  FOR EACH ROW EXECUTE FUNCTION public.maquina_requisicao_guarda();
DROP TRIGGER IF EXISTS trg_maquina_requisicao_sem_apagar ON public.maquina_requisicao;
CREATE TRIGGER trg_maquina_requisicao_sem_apagar
  BEFORE DELETE ON public.maquina_requisicao
  FOR EACH ROW EXECUTE FUNCTION public.maquina_requisicao_sem_apagar();
DROP TRIGGER IF EXISTS trg_maquina_requisicao_sem_truncate ON public.maquina_requisicao;
CREATE TRIGGER trg_maquina_requisicao_sem_truncate
  BEFORE TRUNCATE ON public.maquina_requisicao
  FOR EACH STATEMENT EXECUTE FUNCTION public.maquina_requisicao_sem_apagar();
DROP TRIGGER IF EXISTS trg_ativo_desativar_requisitada ON public.ativo;
CREATE TRIGGER trg_ativo_desativar_requisitada
  BEFORE UPDATE OF estado ON public.ativo
  FOR EACH ROW EXECUTE FUNCTION public.maquina_desativar_guarda();

-- ------------------------------------------------------------------------------------------------ 6. o que as leituras acrescentam
-- Chamada só de dentro das RPC definer. Devolve SEMPRE as mesmas chaves; para os outros grupos, tudo a null.
-- armazem_casa_do_catalogo: true quando a máquina está ligada a um equipamento do catálogo com armazém que serve (da organização, não
-- apagado, não viatura): é a mesma condição com que rpc_maquina_armazem_definir recusa com ATV54, para o ecrã o saber antes de deixar escolher.
CREATE FUNCTION public.maquina_json(r public.ativo)
RETURNS jsonb
LANGUAGE plpgsql STABLE
SET search_path = ''
AS $$
DECLARE
  v_nome      text;
  v_apagado   boolean;
  v_catalogo  boolean;
  v_aberta    jsonb;
  v_estado    text;
  v_em        timestamptz;
BEGIN
  IF r.grupo <> 'servico' THEN
    RETURN jsonb_build_object('armazem_casa_id', NULL, 'armazem_casa_nome', NULL, 'armazem_casa_apagado', NULL, 'armazem_casa_do_catalogo', NULL,
                              'requisicao_aberta', NULL, 'ultimo_regresso_estado', NULL, 'ultimo_regresso_em', NULL);
  END IF;
  SELECT w.name, w.deleted_at IS NOT NULL INTO v_nome, v_apagado
    FROM public.warehouses w WHERE w.id = r.armazem_casa_id AND w.organization_id = r.organization_id;
  v_catalogo := r.cat_equipamento_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.cat_equipamentos e JOIN public.warehouses w ON w.id = e.warehouse_id AND w.organization_id = e.organization_id
     WHERE e.id = r.cat_equipamento_id AND e.organization_id = r.organization_id
       AND w.deleted_at IS NULL AND NOT coalesce(w.is_vehicle, false));
  SELECT jsonb_build_object(
           'id', q.id, 'pessoa_id', q.pessoa_id,
           'pessoa_nome', public.maquina_nome_pessoa(p.nome_completo, p.primeiro_nome, p.apelido),
           'destino_texto', q.destino_texto, 'ops_obra_id', q.ops_obra_id, 'saida_em', q.saida_em,
           'regresso_previsto_em', q.regresso_previsto_em, 'atrasada', q.regresso_previsto_em < now())
    INTO v_aberta
    FROM public.maquina_requisicao q
    LEFT JOIN public.pessoas p ON p.id = q.pessoa_id AND p.organization_id = q.organization_id
   WHERE q.ativo_id = r.id AND q.organization_id = r.organization_id AND q.estado = 'aberta';
  -- A última devolvida pela saída (cada saída é igual ou posterior ao último regresso): usa idx_maquina_requisicao_ativo.
  SELECT q.estado_regresso, q.regresso_em INTO v_estado, v_em
    FROM public.maquina_requisicao q
   WHERE q.ativo_id = r.id AND q.organization_id = r.organization_id AND q.estado = 'devolvida'
   ORDER BY q.saida_em DESC LIMIT 1;
  RETURN jsonb_build_object(
    'armazem_casa_id', r.armazem_casa_id, 'armazem_casa_nome', v_nome, 'armazem_casa_apagado', coalesce(v_apagado, false),
    'armazem_casa_do_catalogo', coalesce(v_catalogo, false),
    'requisicao_aberta', v_aberta, 'ultimo_regresso_estado', v_estado, 'ultimo_regresso_em', v_em);
END
$$;
REVOKE ALL ON FUNCTION public.maquina_json(public.ativo) FROM PUBLIC, anon, authenticated, service_role;

-- ------------------------------------------------------------------------------------------------ 7. as RPC
-- As opções dos diálogos. Sem o número interno das pessoas (só nome). ATENÇÃO: quem tem ativos.edit (sem hr.pessoas.view nem permissões de
-- Operações) passa a ver o nome das pessoas do RH da organização e os títulos das obras por fazer; alargamento de acesso confirmado pelo
-- dono a 30/11 («quem gere os ativos» vê e escolhe quem levanta cada máquina).
CREATE FUNCTION public.rpc_maquinas_opcoes(p_organization_id uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  PERFORM public.ativos_exigir(p_organization_id, 'ativos.edit');
  RETURN jsonb_build_object(
    'armazens', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'codigo', x.code, 'nome', x.name) ORDER BY lower(x.name), x.id), '[]'::jsonb)
                   FROM (SELECT w.id, w.code, w.name FROM public.warehouses w
                          WHERE w.organization_id = p_organization_id AND w.deleted_at IS NULL AND NOT coalesce(w.is_vehicle, false)
                          ORDER BY lower(w.name), w.id LIMIT 500) x),
    'pessoas', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'nome', x.nome) ORDER BY lower(x.nome), x.id), '[]'::jsonb)
                  FROM (SELECT p.id, coalesce(public.maquina_nome_pessoa(p.nome_completo, p.primeiro_nome, p.apelido), '-') AS nome
                          FROM public.pessoas p
                         WHERE p.organization_id = p_organization_id AND p.deleted_at IS NULL AND p.estado_registo = 'activo'
                           AND (p.data_saida IS NULL OR p.data_saida >= public.ativos_hoje())
                         ORDER BY 2, p.id LIMIT 2000) x),
    'obras', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'codigo', x.codigo, 'titulo', x.titulo, 'estado', x.estado) ORDER BY lower(x.titulo), x.id), '[]'::jsonb)
                FROM (SELECT o.id, o.codigo, o.titulo, o.estado FROM public.ops_obra o
                       WHERE o.organization_id = p_organization_id AND o.estado IN ('planeada', 'em_curso')
                       ORDER BY lower(o.titulo), o.id LIMIT 500) x),
    'checklist_itens', to_jsonb(public.maquina_checklist_itens()));
END
$$;

CREATE FUNCTION public.rpc_maquina_armazem_definir(p_ativo_id uuid, p_organization_id uuid, p_armazem_id uuid)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_actor uuid;
  v_a     public.ativo;
BEGIN
  v_actor := public.ativos_exigir(p_organization_id, 'ativos.edit');
  SELECT * INTO v_a FROM public.ativo a WHERE a.id = p_ativo_id AND a.organization_id = p_organization_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ATV14' USING ERRCODE = 'P0001', DETAIL = 'Ativo não encontrado.';
  END IF;
  IF v_a.grupo <> 'servico' THEN
    RAISE EXCEPTION 'ATV38' USING ERRCODE = 'P0001', DETAIL = 'Só as máquinas do grupo Serviço têm armazém de casa e requisições.';
  END IF;
  IF p_armazem_id IS NOT DISTINCT FROM v_a.armazem_casa_id THEN
    RETURN jsonb_build_object('id', v_a.id, 'armazem_casa_id', v_a.armazem_casa_id, 'alterado', false);
  END IF;
  -- O armazém vem do equipamento do catálogo a que a máquina está ligada (cat_equipamentos.warehouse_id): não se escolhe outro à mão
  -- enquanto o equipamento tiver um armazém que sirva. Muda-se no catálogo e as máquinas ligadas acompanham (gatilho mais abaixo).
  IF v_a.cat_equipamento_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.cat_equipamentos e
                                                     JOIN public.warehouses w ON w.id = e.warehouse_id AND w.organization_id = e.organization_id
                                                    WHERE e.id = v_a.cat_equipamento_id AND e.organization_id = p_organization_id
                                                      AND w.deleted_at IS NULL AND NOT coalesce(w.is_vehicle, false)
                                                      AND e.warehouse_id IS DISTINCT FROM p_armazem_id) THEN
    RAISE EXCEPTION 'ATV54' USING ERRCODE = 'P0001', DETAIL = 'O armazém desta máquina vem do equipamento do catálogo: altere-o no catálogo.';
  END IF;
  IF p_armazem_id IS NULL AND EXISTS (SELECT 1 FROM public.maquina_requisicao q
                                       WHERE q.ativo_id = v_a.id AND q.organization_id = p_organization_id AND q.estado = 'aberta') THEN
    RAISE EXCEPTION 'ATV51' USING ERRCODE = 'P0001', DETAIL = 'A máquina está requisitada: não pode ficar sem armazém de casa.';
  END IF;
  IF p_armazem_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.warehouses w
                                               WHERE w.id = p_armazem_id AND w.organization_id = p_organization_id
                                                 AND w.deleted_at IS NULL AND NOT coalesce(w.is_vehicle, false)) THEN
    RAISE EXCEPTION 'ATV39' USING ERRCODE = 'P0001', DETAIL = 'O armazém escolhido não serve: tem de existir na organização, não estar apagado e não ser uma viatura.';
  END IF;
  UPDATE public.ativo a SET armazem_casa_id = p_armazem_id, updated_by = v_actor WHERE a.id = v_a.id AND a.organization_id = p_organization_id;
  PERFORM public.ativos_evento(p_organization_id, v_a.id, 'alterado', v_actor, NULL, ARRAY['armazem_casa_id']::text[]);
  RETURN jsonb_build_object('id', v_a.id, 'armazem_casa_id', p_armazem_id, 'alterado', true);
END
$$;

CREATE FUNCTION public.rpc_maquina_requisitar(
  p_ativo_id uuid, p_organization_id uuid, p_pessoa_id uuid, p_ops_obra_id uuid, p_destino_texto text,
  p_saida_em timestamptz, p_regresso_previsto_em timestamptz, p_horimetro_saida numeric, p_checklist jsonb,
  p_acessorios text, p_notas text)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_actor    uuid;
  v_a        public.ativo;
  v_texto    text := public.maquina_limpar(p_destino_texto);
  v_destino  text;
  v_ult_reg  timestamptz;
  v_h        numeric;
  v_h_max    numeric;
  v_acess    text := public.maquina_limpar(p_acessorios);
  v_notas    text := public.maquina_limpar(p_notas);
  v_id       uuid;
  o          record;
BEGIN
  v_actor := public.ativos_exigir(p_organization_id, 'ativos.edit');
  SELECT * INTO v_a FROM public.ativo a WHERE a.id = p_ativo_id AND a.organization_id = p_organization_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ATV14' USING ERRCODE = 'P0001', DETAIL = 'Ativo não encontrado.';
  END IF;
  IF v_a.grupo <> 'servico' THEN
    RAISE EXCEPTION 'ATV38' USING ERRCODE = 'P0001', DETAIL = 'Só as máquinas do grupo Serviço têm armazém de casa e requisições.';
  END IF;
  IF v_a.estado <> 'ativo' THEN
    RAISE EXCEPTION 'ATV41' USING ERRCODE = 'P0001', DETAIL = 'Uma máquina desativada não se requisita.';
  END IF;
  IF v_a.armazem_casa_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.warehouses w
                                                 WHERE w.id = v_a.armazem_casa_id AND w.organization_id = p_organization_id
                                                   AND w.deleted_at IS NULL AND NOT coalesce(w.is_vehicle, false)) THEN
    RAISE EXCEPTION 'ATV40' USING ERRCODE = 'P0001', DETAIL = 'A máquina não tem um armazém de casa válido. Escolha-o primeiro.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.maquina_requisicao q WHERE q.ativo_id = v_a.id AND q.organization_id = p_organization_id AND q.estado = 'aberta') THEN
    RAISE EXCEPTION 'ATV42' USING ERRCODE = 'P0001', DETAIL = 'Esta máquina já tem uma requisição aberta. Registe primeiro o regresso.';
  END IF;
  IF p_pessoa_id IS NULL OR NOT public.maquina_pessoa_valida(p_organization_id, p_pessoa_id) THEN
    RAISE EXCEPTION 'ATV43' USING ERRCODE = 'P0001', DETAIL = 'A pessoa não é válida: tem de existir na organização, estar ativa e não ter saído.';
  END IF;

  -- Destino: uma obra OU um texto, nunca os dois nem nenhum.
  IF (p_ops_obra_id IS NULL) = (v_texto IS NULL) THEN
    RAISE EXCEPTION 'ATV44' USING ERRCODE = 'P0001', DETAIL = 'Escolha uma obra ou escreva o destino, mas não os dois.';
  END IF;
  IF v_texto IS NOT NULL AND char_length(v_texto) > 200 THEN
    RAISE EXCEPTION 'ATV44' USING ERRCODE = 'P0001', DETAIL = 'O destino tem no máximo 200 caracteres.';
  END IF;
  IF p_ops_obra_id IS NOT NULL THEN
    SELECT ob.codigo, ob.titulo INTO o FROM public.ops_obra ob
     WHERE ob.id = p_ops_obra_id AND ob.organization_id = p_organization_id AND ob.estado IN ('planeada', 'em_curso');
    IF NOT FOUND THEN
      RAISE EXCEPTION 'ATV44' USING ERRCODE = 'P0001', DETAIL = 'A obra não existe nesta organização ou já não está planeada nem em curso.';
    END IF;
    v_destino := left(concat_ws(' - ', o.codigo, o.titulo), 200);
  ELSE
    v_destino := v_texto;
  END IF;

  -- Datas. A saída não pode estar no futuro (a tolerância é a do regresso): uma saída futura posta por engano deixaria a máquina
  -- sem regresso possível (ATV46) e sem forma de a soltar, porque o historico não se anula.
  IF p_saida_em IS NULL OR p_regresso_previsto_em IS NULL THEN
    RAISE EXCEPTION 'ATV45' USING ERRCODE = 'P0001', DETAIL = 'Indique a saída e o regresso previsto.';
  END IF;
  IF p_saida_em < now() - interval '30 days' THEN
    RAISE EXCEPTION 'ATV45' USING ERRCODE = 'P0001', DETAIL = 'A saída não pode ser há mais de 30 dias.';
  END IF;
  IF p_saida_em > now() + interval '10 minutes' THEN
    RAISE EXCEPTION 'ATV45' USING ERRCODE = 'P0001', DETAIL = 'A saída não pode estar no futuro.';
  END IF;
  IF p_regresso_previsto_em <= p_saida_em THEN
    RAISE EXCEPTION 'ATV45' USING ERRCODE = 'P0001', DETAIL = 'O regresso previsto tem de ser depois da saída.';
  END IF;
  IF p_regresso_previsto_em > p_saida_em + interval '366 days' THEN
    RAISE EXCEPTION 'ATV45' USING ERRCODE = 'P0001', DETAIL = 'O regresso previsto não pode ser mais de 366 dias depois da saída.';
  END IF;
  SELECT max(q.regresso_em) INTO v_ult_reg FROM public.maquina_requisicao q
   WHERE q.ativo_id = v_a.id AND q.organization_id = p_organization_id AND q.estado = 'devolvida';
  IF v_ult_reg IS NOT NULL AND p_saida_em < v_ult_reg THEN
    RAISE EXCEPTION 'ATV45' USING ERRCODE = 'P0001', DETAIL = 'A saída não pode ser antes do último regresso desta máquina.';
  END IF;

  -- Horímetro (opcional): uma casa decimal, de 0 a menos de 1 000 000 e nunca abaixo do último valor conhecido da máquina.
  v_h := round(p_horimetro_saida, 1);
  IF v_h IS NOT NULL THEN
    IF v_h < 0 OR v_h >= 1000000 THEN
      RAISE EXCEPTION 'ATV47' USING ERRCODE = 'P0001', DETAIL = 'O horímetro tem de estar entre 0 e 999 999,9.';
    END IF;
    SELECT greatest(max(q.horimetro_saida), max(q.horimetro_regresso)) INTO v_h_max FROM public.maquina_requisicao q
     WHERE q.ativo_id = v_a.id AND q.organization_id = p_organization_id;
    IF v_h_max IS NOT NULL AND v_h < v_h_max THEN
      RAISE EXCEPTION 'ATV47' USING ERRCODE = 'P0001',
        DETAIL = 'O horímetro não pode ser menor do que o último valor registado desta máquina (' || v_h_max::text || ').';
    END IF;
  END IF;

  IF NOT public.maquina_checklist_valida(p_checklist) THEN
    RAISE EXCEPTION 'ATV48' USING ERRCODE = 'P0001', DETAIL = 'A checklist está incompleta: responda OK ou NC a todos os itens.';
  END IF;
  IF (v_acess IS NOT NULL AND char_length(v_acess) > 500) OR (v_notas IS NOT NULL AND char_length(v_notas) > 1000) THEN
    RAISE EXCEPTION 'ATV52' USING ERRCODE = 'P0001', DETAIL = 'Texto demasiado longo: acessórios até 500 caracteres e notas até 1000.';
  END IF;

  BEGIN
    INSERT INTO public.maquina_requisicao
      (organization_id, ativo_id, armazem_id, pessoa_id, ops_obra_id, destino_texto, saida_em, regresso_previsto_em,
       autorizada_por, autorizada_auth_uid, horimetro_saida, checklist_saida, acessorios_saida, notas_saida)
    VALUES
      (p_organization_id, v_a.id, v_a.armazem_casa_id, p_pessoa_id, p_ops_obra_id, v_destino, p_saida_em, p_regresso_previsto_em,
       v_actor, auth.uid(), v_h, p_checklist, v_acess, v_notas)
    RETURNING id INTO v_id;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'ATV42' USING ERRCODE = 'P0001', DETAIL = 'Esta máquina já tem uma requisição aberta. Registe primeiro o regresso.';
  END;
  PERFORM public.ativos_evento(p_organization_id, v_a.id, 'requisitado', v_actor, NULL, '{}'::text[]);
  RETURN jsonb_build_object('id', v_id, 'ativo_id', v_a.id, 'regresso_previsto_em', p_regresso_previsto_em);
END
$$;

CREATE FUNCTION public.rpc_maquina_regresso(
  p_requisicao_id uuid, p_organization_id uuid, p_devolvida_por_pessoa_id uuid, p_regresso_em timestamptz,
  p_horimetro_regresso numeric, p_checklist jsonb, p_acessorios text, p_estado_regresso text, p_danos_descricao text, p_notas text)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_actor uuid;
  v_r     public.maquina_requisicao;
  v_h     numeric;
  v_acess text := public.maquina_limpar(p_acessorios);
  v_notas text := public.maquina_limpar(p_notas);
  v_danos text := public.maquina_limpar(p_danos_descricao);
BEGIN
  v_actor := public.ativos_exigir(p_organization_id, 'ativos.edit');
  SELECT * INTO v_r FROM public.maquina_requisicao q WHERE q.id = p_requisicao_id AND q.organization_id = p_organization_id FOR UPDATE;
  IF NOT FOUND OR v_r.estado <> 'aberta' THEN
    RAISE EXCEPTION 'ATV50' USING ERRCODE = 'P0001', DETAIL = 'A requisição não foi encontrada ou já foi devolvida.';
  END IF;
  IF p_devolvida_por_pessoa_id IS NULL OR NOT public.maquina_pessoa_valida(p_organization_id, p_devolvida_por_pessoa_id) THEN
    RAISE EXCEPTION 'ATV43' USING ERRCODE = 'P0001', DETAIL = 'A pessoa não é válida: tem de existir na organização, estar ativa e não ter saído.';
  END IF;
  IF p_regresso_em IS NULL THEN
    RAISE EXCEPTION 'ATV46' USING ERRCODE = 'P0001', DETAIL = 'Indique a hora do regresso.';
  END IF;
  IF p_regresso_em < v_r.saida_em THEN
    RAISE EXCEPTION 'ATV46' USING ERRCODE = 'P0001', DETAIL = 'A hora do regresso não pode ser antes da saída.';
  END IF;
  IF p_regresso_em > now() + interval '10 minutes' THEN
    RAISE EXCEPTION 'ATV46' USING ERRCODE = 'P0001', DETAIL = 'A hora do regresso não pode estar no futuro.';
  END IF;

  v_h := round(p_horimetro_regresso, 1);
  IF v_h IS NOT NULL AND (v_h < 0 OR v_h >= 1000000) THEN
    RAISE EXCEPTION 'ATV47' USING ERRCODE = 'P0001', DETAIL = 'O horímetro tem de estar entre 0 e 999 999,9.';
  END IF;
  IF v_h IS NULL AND v_r.horimetro_saida IS NOT NULL THEN
    RAISE EXCEPTION 'ATV47' USING ERRCODE = 'P0001', DETAIL = 'Indique o horímetro ao regresso: houve horímetro à saída.';
  END IF;
  IF v_h IS NOT NULL AND v_r.horimetro_saida IS NOT NULL AND v_h < v_r.horimetro_saida THEN
    RAISE EXCEPTION 'ATV47' USING ERRCODE = 'P0001', DETAIL = 'O horímetro ao regresso não pode ser menor do que o da saída.';
  END IF;

  IF NOT public.maquina_checklist_valida(p_checklist) THEN
    RAISE EXCEPTION 'ATV48' USING ERRCODE = 'P0001', DETAIL = 'A checklist está incompleta: responda OK ou NC a todos os itens.';
  END IF;
  IF (v_acess IS NOT NULL AND char_length(v_acess) > 500)
     OR (v_notas IS NOT NULL AND char_length(v_notas) > 1000)
     OR (v_danos IS NOT NULL AND char_length(v_danos) > 1000) THEN
    RAISE EXCEPTION 'ATV52' USING ERRCODE = 'P0001', DETAIL = 'Texto demasiado longo: acessórios até 500 caracteres, notas e danos até 1000.';
  END IF;
  IF p_estado_regresso IS NULL OR p_estado_regresso NOT IN ('ok', 'com_danos', 'avariada') THEN
    RAISE EXCEPTION 'ATV49' USING ERRCODE = 'P0001', DETAIL = 'Indique o estado no regresso: ok, com danos ou avariada.';
  END IF;
  IF p_estado_regresso IN ('com_danos', 'avariada') AND (v_danos IS NULL OR char_length(v_danos) < 3) THEN
    RAISE EXCEPTION 'ATV49' USING ERRCODE = 'P0001', DETAIL = 'Descreva os danos (pelo menos 3 caracteres).';
  END IF;
  IF p_estado_regresso = 'ok' THEN
    v_danos := NULL;
  END IF;

  UPDATE public.maquina_requisicao q
     SET estado = 'devolvida', regresso_em = p_regresso_em, devolvida_por_pessoa_id = p_devolvida_por_pessoa_id,
         regresso_registado_por = v_actor, regresso_registado_auth_uid = auth.uid(), horimetro_regresso = v_h,
         checklist_regresso = p_checklist, acessorios_regresso = v_acess, estado_regresso = p_estado_regresso,
         danos_descricao = v_danos, notas_regresso = v_notas
   WHERE q.id = v_r.id;
  PERFORM public.ativos_evento(p_organization_id, v_r.ativo_id, 'regressado', v_actor, NULL, '{}'::text[]);
  RETURN jsonb_build_object('id', v_r.id, 'ativo_id', v_r.ativo_id, 'atrasou', p_regresso_em > v_r.regresso_previsto_em);
END
$$;

CREATE FUNCTION public.rpc_maquina_requisicoes_listar(p_organization_id uuid, p_ativo_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_edit  boolean;
  v_lim   integer := CASE WHEN p_ativo_id IS NULL THEN 500 ELSE 200 END;
  v_lista jsonb;
  v_trunc boolean;
BEGIN
  PERFORM public.ativos_exigir(p_organization_id, 'ativos.view');
  v_edit := public.has_anew_permission_in_org(auth.uid(), 'ativos.edit', p_organization_id);
  -- Sem ativo: as abertas da organização, pela hora a que deviam voltar. Com ativo: o historico da máquina, a mais recente primeiro.
  SELECT coalesce(jsonb_agg(x.o ORDER BY x.k, x.id), '[]'::jsonb) INTO v_lista FROM (
    SELECT i.id, i.k, jsonb_build_object(
      'id', i.id, 'ativo_id', i.ativo_id, 'ativo_nome', a.nome, 'ativo_codigo', a.codigo, 'armazem_id', i.armazem_id, 'armazem_nome', w.name,
      'pessoa_id', i.pessoa_id, 'pessoa_nome', public.maquina_nome_pessoa(pl.nome_completo, pl.primeiro_nome, pl.apelido),
      'ops_obra_id', i.ops_obra_id, 'destino_texto', i.destino_texto, 'saida_em', i.saida_em, 'regresso_previsto_em', i.regresso_previsto_em,
      'atrasada', i.estado = 'aberta' AND i.regresso_previsto_em < now(),
      'horimetro_saida', i.horimetro_saida, 'checklist_saida', i.checklist_saida, 'acessorios_saida', i.acessorios_saida, 'notas_saida', i.notas_saida,
      'estado', i.estado, 'regresso_em', i.regresso_em, 'devolvida_por_pessoa_id', i.devolvida_por_pessoa_id,
      'devolvida_por_nome', public.maquina_nome_pessoa(pd.nome_completo, pd.primeiro_nome, pd.apelido),
      'horimetro_regresso', i.horimetro_regresso, 'checklist_regresso', i.checklist_regresso, 'acessorios_regresso', i.acessorios_regresso,
      'estado_regresso', i.estado_regresso, 'danos_descricao', i.danos_descricao, 'notas_regresso', i.notas_regresso,
      'autorizada_por_nome', CASE WHEN v_edit THEN ua.name END,
      'regresso_registado_por_nome', CASE WHEN v_edit THEN ur.name END) AS o
    FROM (
      SELECT q.*, CASE WHEN p_ativo_id IS NULL THEN extract(epoch FROM q.regresso_previsto_em) ELSE -extract(epoch FROM q.saida_em) END AS k
        FROM public.maquina_requisicao q
       WHERE q.organization_id = p_organization_id
         AND ((p_ativo_id IS NULL AND q.estado = 'aberta') OR (p_ativo_id IS NOT NULL AND q.ativo_id = p_ativo_id))
       ORDER BY k, q.id LIMIT v_lim + 1) i
    JOIN public.ativo a ON a.id = i.ativo_id AND a.organization_id = i.organization_id
    LEFT JOIN public.warehouses w ON w.id = i.armazem_id AND w.organization_id = i.organization_id
    LEFT JOIN public.pessoas pl ON pl.id = i.pessoa_id AND pl.organization_id = i.organization_id
    LEFT JOIN public.pessoas pd ON pd.id = i.devolvida_por_pessoa_id AND pd.organization_id = i.organization_id
    LEFT JOIN public.anew_users ua ON ua.id = i.autorizada_por
    LEFT JOIN public.anew_users ur ON ur.id = i.regresso_registado_por) x;
  v_trunc := jsonb_array_length(v_lista) > v_lim;
  IF v_trunc THEN
    v_lista := v_lista - v_lim;
  END IF;
  RETURN jsonb_build_object('requisicoes', v_lista, 'agora', now(), 'truncado', v_trunc);
END
$$;

REVOKE ALL ON FUNCTION public.rpc_maquinas_opcoes(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_maquinas_opcoes(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_maquina_armazem_definir(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_maquina_armazem_definir(uuid, uuid, uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_maquina_requisitar(uuid, uuid, uuid, uuid, text, timestamptz, timestamptz, numeric, jsonb, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_maquina_requisitar(uuid, uuid, uuid, uuid, text, timestamptz, timestamptz, numeric, jsonb, text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_maquina_regresso(uuid, uuid, uuid, timestamptz, numeric, jsonb, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_maquina_regresso(uuid, uuid, uuid, timestamptz, numeric, jsonb, text, text, text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_maquina_requisicoes_listar(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_maquina_requisicoes_listar(uuid, uuid) TO authenticated;

-- ------------------------------------------------------------------------------------------------ 8. o gatilho do catálogo passa o armazém
-- Cópia da versão de 20270131250000 com UMA mudança: o ativo acabado de criar herda o warehouse_id do equipamento como armazém de
-- casa, se for um armazém da mesma organização, não apagado e que não seja viatura (senão NOTICE CEA07 e o ativo fica sem armazém).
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
  v_novo  public.ativo;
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

  SELECT * INTO v_novo FROM public.ativos_criar_interno(
    NEW.organization_id, v_actor, 'servico', left(btrim(regexp_replace(NEW.nome, '[[:cntrl:]]', ' ', 'g')), 120), NULL, NEW.id,
    public.ativos_hoje(), round(NEW.compra, 2), least(round(coalesce(NEW.residual, 0), 2), round(NEW.compra, 2)), v_vida,
    round(coalesce(NEW.manutencao_ano, 0), 2), NULL, NULL, NULL, NULL, NULL,
    CASE WHEN v_vida IS NULL THEN NULL ELSE 'manual' END, NULL, 'comprado', NULL, NULL, NULL);

  IF NEW.warehouse_id IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.warehouses w
                WHERE w.id = NEW.warehouse_id AND w.organization_id = NEW.organization_id
                  AND w.deleted_at IS NULL AND NOT coalesce(w.is_vehicle, false)) THEN
      UPDATE public.ativo a SET armazem_casa_id = NEW.warehouse_id WHERE a.id = v_novo.id AND a.organization_id = NEW.organization_id;
    ELSE
      RAISE NOTICE 'CEA07: armazem do equipamento apagado, viatura ou de outra organizacao; ativo sem armazem de casa';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

REVOKE EXECUTE ON FUNCTION public.cat_equipamento_novo_cria_ativo() FROM PUBLIC, anon, authenticated;

-- Editar o armazém de um equipamento do catálogo acompanha as máquinas de serviço ligadas a ele: o armazém de casa não contraria a ligação
-- que já existe (cat_equipamentos.warehouse_id). Só quando o novo armazém serve (da organização, não apagado, não viatura); se o equipamento
-- ficar sem armazém, as máquinas ficam como estão (uma máquina requisitada não pode ficar sem casa). O evento «alterado» regista-se quando
-- há utilizador na sessão (ativo_eventos.actor_auth_uid é obrigatório).
CREATE FUNCTION public.cat_equipamento_armazem_casa_sincroniza()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid   uuid := auth.uid();
  v_actor uuid;
  r       record;
BEGIN
  IF NEW.warehouse_id IS NULL OR NOT EXISTS (SELECT 1 FROM public.warehouses w
                                              WHERE w.id = NEW.warehouse_id AND w.organization_id = NEW.organization_id
                                                AND w.deleted_at IS NULL AND NOT coalesce(w.is_vehicle, false)) THEN
    RETURN NEW;
  END IF;
  IF v_uid IS NOT NULL THEN
    SELECT au.id INTO v_actor FROM public.anew_users au WHERE au.auth_user_id = v_uid AND au.deleted_at IS NULL LIMIT 1;
  END IF;
  FOR r IN
    WITH u AS (
      UPDATE public.ativo a SET armazem_casa_id = NEW.warehouse_id
       WHERE a.cat_equipamento_id = NEW.id AND a.organization_id = NEW.organization_id AND a.grupo = 'servico'
         AND a.armazem_casa_id IS DISTINCT FROM NEW.warehouse_id
      RETURNING a.id)
    SELECT u.id FROM u
  LOOP
    IF v_uid IS NOT NULL THEN
      PERFORM public.ativos_evento(NEW.organization_id, r.id, 'alterado', v_actor, NULL, ARRAY['armazem_casa_id']::text[]);
    END IF;
  END LOOP;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.cat_equipamento_armazem_casa_sincroniza() FROM PUBLIC, anon, authenticated, service_role;

DROP TRIGGER IF EXISTS trg_cat_equipamento_armazem_casa ON public.cat_equipamentos;
CREATE TRIGGER trg_cat_equipamento_armazem_casa
  AFTER UPDATE OF warehouse_id ON public.cat_equipamentos
  FOR EACH ROW WHEN (OLD.warehouse_id IS DISTINCT FROM NEW.warehouse_id)
  EXECUTE FUNCTION public.cat_equipamento_armazem_casa_sincroniza();

-- ------------------------------------------------------------------------------------------------ 9. as leituras ganham as chaves novas
-- Substituição exacta no corpo real (pg_get_functiondef): o trecho âncora tem de aparecer UMA só vez, senão a migration para.
DO $subs_listar$
DECLARE
  v_def     text := pg_get_functiondef('public.rpc_ativos_listar(uuid,boolean)'::regprocedure);
  v_ancora  CONSTANT text := $a$'warehouse_apagado', CASE WHEN v_inv AND w.id IS NOT NULL THEN w.deleted_at IS NOT NULL END) AS o$a$;
  v_subst   CONSTANT text := $a$'warehouse_apagado', CASE WHEN v_inv AND w.id IS NOT NULL THEN w.deleted_at IS NOT NULL END) || public.maquina_json(s.r) AS o$a$;
  v_n       integer;
BEGIN
  v_n := (length(v_def) - length(replace(v_def, v_ancora, ''))) / length(v_ancora);
  IF v_n <> 1 THEN RAISE EXCEPTION 'MRQ20: trecho nao bate em rpc_ativos_listar'; END IF;
  EXECUTE replace(v_def, v_ancora, v_subst);
END
$subs_listar$;

DO $subs_ler$
DECLARE
  v_def     text := pg_get_functiondef('public.rpc_ativo_ler(uuid,uuid)'::regprocedure);
  v_ancora  CONSTANT text := $a$'eventos', v_eventos);$a$;
  v_subst   CONSTANT text := $a$'eventos', v_eventos) || public.maquina_json(v_a);$a$;
  v_n       integer;
BEGIN
  v_n := (length(v_def) - length(replace(v_def, v_ancora, ''))) / length(v_ancora);
  IF v_n <> 1 THEN RAISE EXCEPTION 'MRQ21: trecho nao bate em rpc_ativo_ler'; END IF;
  EXECUTE replace(v_def, v_ancora, v_subst);
END
$subs_ler$;

-- ------------------------------------------------------------------------------------------------ 10. carga
-- Os ativos de serviço que já existiam herdam o armazém do equipamento do catálogo, se for válido. Sem eventos (uma migration não tem
-- auth.uid() e ativo_eventos.actor_auth_uid é obrigatório). Medido no mapa: 0 equipamentos com armazém.
DO $carga$
DECLARE
  v_n bigint;
BEGIN
  UPDATE public.ativo a SET armazem_casa_id = e.warehouse_id
    FROM public.cat_equipamentos e, public.warehouses w
   WHERE a.grupo = 'servico' AND a.armazem_casa_id IS NULL
     AND e.id = a.cat_equipamento_id AND e.organization_id = a.organization_id AND e.warehouse_id IS NOT NULL
     AND w.id = e.warehouse_id AND w.organization_id = e.organization_id AND w.deleted_at IS NULL AND NOT coalesce(w.is_vehicle, false);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RAISE NOTICE USING MESSAGE = 'MRQ-carga: ativos de servico que herdaram o armazem do equipamento: ' || v_n::text;
END
$carga$;

-- ------------------------------------------------------------------------------------------------ conferir
DO $conf$
DECLARE
  v_def text;
  v_f   text;
  v_i   integer;
BEGIN
  -- MRQ10: coluna, FK e CHECK do armazém de casa.
  IF NOT EXISTS (SELECT 1 FROM pg_attribute at WHERE at.attrelid = 'public.ativo'::regclass AND at.attname = 'armazem_casa_id' AND NOT at.attisdropped)
     OR NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.ativo'::regclass AND k.conname = 'ativo_armazem_casa_fkey')
     OR NOT EXISTS (SELECT 1 FROM pg_constraint k WHERE k.conrelid = 'public.ativo'::regclass AND k.conname = 'ativo_armazem_casa_so_servico') THEN
    RAISE EXCEPTION 'MRQ10: a coluna, a FK ou a CHECK do armazem de casa nao ficaram criadas';
  END IF;
  -- MRQ11: RLS ligada e forçada na tabela nova.
  IF NOT EXISTS (SELECT 1 FROM pg_class c WHERE c.oid = 'public.maquina_requisicao'::regclass AND c.relrowsecurity AND c.relforcerowsecurity) THEN
    RAISE EXCEPTION 'MRQ11: a tabela maquina_requisicao tem de ter RLS ligada e forcada';
  END IF;
  -- MRQ12: ninguem de fora toca na tabela directamente.
  FOREACH v_f IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    FOREACH v_def IN ARRAY ARRAY['SELECT', 'INSERT', 'UPDATE', 'DELETE'] LOOP
      IF has_table_privilege(v_f, 'public.maquina_requisicao', v_def) THEN
        RAISE EXCEPTION 'MRQ12: um papel de fora tem direitos sobre maquina_requisicao';
      END IF;
    END LOOP;
  END LOOP;
  -- MRQ13: as cinco RPC.
  SELECT count(*) INTO v_i FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN ('rpc_maquinas_opcoes', 'rpc_maquina_armazem_definir', 'rpc_maquina_requisitar', 'rpc_maquina_regresso', 'rpc_maquina_requisicoes_listar')
     AND p.prosecdef AND 'search_path=""' = ANY (p.proconfig)
     AND has_function_privilege('authenticated', p.oid, 'EXECUTE') AND NOT has_function_privilege('anon', p.oid, 'EXECUTE');
  IF v_i <> 5 THEN
    RAISE EXCEPTION 'MRQ13: as cinco RPC tem de ser SECURITY DEFINER, com search_path vazio, executaveis so por authenticated';
  END IF;
  -- MRQ14: as funcoes internas e as dos gatilhos nao se chamam de fora.
  SELECT count(*) INTO v_i FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.proname IN ('maquina_json', 'maquina_checklist_itens', 'maquina_checklist_valida', 'maquina_limpar', 'maquina_nome_pessoa', 'maquina_pessoa_valida',
                       'maquina_requisicao_atualizado_em', 'maquina_requisicao_guarda', 'maquina_requisicao_sem_apagar', 'maquina_desativar_guarda')
     AND (has_function_privilege('authenticated', p.oid, 'EXECUTE') OR has_function_privilege('anon', p.oid, 'EXECUTE'));
  IF v_i <> 0 THEN
    RAISE EXCEPTION 'MRQ14: uma funcao interna das requisicoes pode ser chamada de fora';
  END IF;
  -- MRQ15: as leituras continuam definer e chamam maquina_json exactamente uma vez.
  FOREACH v_f IN ARRAY ARRAY['public.rpc_ativos_listar(uuid,boolean)', 'public.rpc_ativo_ler(uuid,uuid)'] LOOP
    SELECT p.prosrc::text INTO v_def FROM pg_proc p WHERE p.oid = v_f::regprocedure AND p.prosecdef;
    IF v_def IS NULL OR (length(v_def) - length(replace(v_def, 'maquina_json', ''))) / length('maquina_json') <> 1 THEN
      RAISE EXCEPTION 'MRQ15: uma leitura de ativos perdeu o SECURITY DEFINER ou nao chama maquina_json uma vez';
    END IF;
  END LOOP;
  -- MRQ16: o indice unico parcial das abertas.
  IF NOT EXISTS (SELECT 1 FROM pg_index ix JOIN pg_class c ON c.oid = ix.indexrelid
                  WHERE c.relname = 'maquina_requisicao_uma_aberta' AND ix.indrelid = 'public.maquina_requisicao'::regclass
                    AND ix.indisunique AND ix.indpred IS NOT NULL) THEN
    RAISE EXCEPTION 'MRQ16: falta o indice unico parcial das requisicoes abertas';
  END IF;
  -- MRQ17: as constraints de ativo_eventos têm os valores novos e continuam a ter os antigos.
  SELECT pg_get_constraintdef(k.oid)::text INTO v_def FROM pg_constraint k WHERE k.conrelid = 'public.ativo_eventos'::regclass AND k.conname = 'ativo_eventos_tipo_valido';
  IF v_def IS NULL OR position('requisitado' IN v_def) = 0 OR position('regressado' IN v_def) = 0 OR position('ocupacao_corrigida' IN v_def) = 0 THEN
    RAISE EXCEPTION 'MRQ17: ativo_eventos_tipo_valido nao ficou como esperado';
  END IF;
  SELECT pg_get_constraintdef(k.oid)::text INTO v_def FROM pg_constraint k WHERE k.conrelid = 'public.ativo_eventos'::regclass AND k.conname = 'ativo_eventos_campos';
  IF v_def IS NULL OR position('armazem_casa_id' IN v_def) = 0 OR position('devolucao' IN v_def) = 0 OR position('ocupacao_corrigida' IN v_def) = 0 THEN
    RAISE EXCEPTION 'MRQ17: ativo_eventos_campos nao ficou como esperado';
  END IF;
  -- MRQ18: o gatilho do catálogo continua a existir e a funcao lê o armazem.
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.cat_equipamentos'::regclass
                  AND t.tgname = 'trg_cat_equipamento_novo_cria_ativo' AND NOT t.tgisinternal) THEN
    RAISE EXCEPTION 'MRQ18: o gatilho trg_cat_equipamento_novo_cria_ativo desapareceu';
  END IF;
  IF position('armazem_casa_id' IN (SELECT p.prosrc::text FROM pg_proc p WHERE p.oid = 'public.cat_equipamento_novo_cria_ativo()'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'MRQ18: a funcao do gatilho do catalogo nao passa o armazem de casa';
  END IF;
  -- MRQ22: o gatilho que acompanha o armazem do equipamento do catalogo existe e a funcao dele nao se chama de fora.
  IF NOT EXISTS (SELECT 1 FROM pg_trigger t WHERE t.tgrelid = 'public.cat_equipamentos'::regclass
                  AND t.tgname = 'trg_cat_equipamento_armazem_casa' AND NOT t.tgisinternal)
     OR has_function_privilege('authenticated', 'public.cat_equipamento_armazem_casa_sincroniza()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.cat_equipamento_armazem_casa_sincroniza()', 'EXECUTE') THEN
    RAISE EXCEPTION 'MRQ22: falta o gatilho do armazem do catalogo, ou a funcao dele pode ser chamada de fora';
  END IF;
  -- MRQ19: os gatilhos do historico e o da desativacao existem.
  SELECT count(*) INTO v_i FROM pg_trigger t
   WHERE NOT t.tgisinternal
     AND ((t.tgrelid = 'public.maquina_requisicao'::regclass
           AND t.tgname IN ('trg_maquina_requisicao_atualizado_em', 'trg_maquina_requisicao_guarda', 'trg_maquina_requisicao_sem_apagar', 'trg_maquina_requisicao_sem_truncate'))
          OR (t.tgrelid = 'public.ativo'::regclass AND t.tgname = 'trg_ativo_desativar_requisitada'));
  IF v_i <> 5 THEN
    RAISE EXCEPTION 'MRQ19: faltam gatilhos das requisicoes';
  END IF;
END
$conf$;

COMMIT;
