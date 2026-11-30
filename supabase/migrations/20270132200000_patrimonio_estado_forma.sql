-- 20270132200000: P2 do plano dos Ativos (30/11). O estado de uso (em uso, em armazém, em reparação, a devolver) e a forma de aquisição com a sua
-- modalidade (compra, permuta, oferta; renting, leasing, comodato), com custo zero só numa oferta e num comodato.
--
-- Só base de RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...). Lido no remoto a 30/11: a última migration aplicada é a P1
-- (20270132100000, patrimonio_permissoes_custos); as âncoras abaixo são as dos corpos REAIS (pg_get_functiondef) de ativos_validar,
-- rpc_ativos_listar, rpc_ativo_ler, rpc_ativo_criar e rpc_ativo_alterar depois dela e das requisições (20270132000000).
--
-- !!! ENTRA JUNTO COM O CÓDIGO (src/components/ativos, src/pages/ativos, src/hooks/ativos, src/translations) !!! ---------------------------
--  A migration entra junto com o código novo, no mesmo envio. Aplicada sozinha nada quebra (as chaves novas situacao e modalidade são aditivas, rpc_ativo_criar e rpc_ativo_alterar ganham um último
--  argumento com DEFAULT NULL), mas o ecrã antigo não mostra o estado de uso nem a modalidade, e recusa o zero com ATV08 e ATV20 como hoje.
--  O código novo sem a migration funciona (situacao e modalidade ausentes lêem-se como «sem estado de uso»), mas «Mudar situação» e a
--  modalidade só respondem depois dela.
--
-- O QUE FAZ
--  1. ativo.situacao (em_uso, em_armazem, em_reparacao, a_devolver) e ativo.modalidade (opcional; NULL lê-se compra no comprado e renting no
--     alugado: não há carga de modalidade). O valor de compra e a renda passam de > 0 para >= 0, mas o zero só passa com a modalidade certa:
--     ativos_validar continua a recusar zero com ATV08 e ATV20 (para o RH e o catálogo, que não a escolhem) salvo quando a sessão diz que é
--     uma oferta ou um comodato (rpc_ativo_criar e rpc_ativo_alterar dizem-no com set_config LOCAL, e limpam-no logo a seguir), e um gatilho
--     DIFERIDO (patrimonio_custo_zero_coerente) é a rede: valor 0 sem oferta ou renda 0 sem comodato é ATV56 no fim da transação. As duas RPC
--     fazem SET CONSTRAINTS IMMEDIATE depois de aplicar p_detalhes para o ATV56 sair DENTRO da função. O gatilho relê a linha viva, porque o
--     evento diferido traz a versão do INSERT e o UPDATE seguinte (a modalidade) já a substituiu.
--  2. Carga única da situação (UPDATE medido antes: estrutura em uso; pessoa com atribuição aberta em uso; o resto em armazém) e um gatilho
--     BEFORE INSERT (patrimonio_situacao_inicial) com a MESMA regra, para quem nasce depois (máquinas do catálogo, rpc_ativo_criar, RH) não
--     ficar com o DEFAULT em_uso, que contradiria a carga. O gatilho da atribuição (patrimonio_situacao_por_atribuicao) põe em uso ao entregar
--     e em armazém, ou em reparação se vier danificado, ao devolver. A devolução faz-se no RH (bom, desgaste, danificado): não há «perdido»
--     a inferir daqui, e o caminho da perda continua por decidir (precisa de acordo do RH).
--  3. ativo_eventos: tipo 'situacao', os campos novos (situacao, modalidade e os da parte seguinte, para não refazer a constraint) e a coluna
--     nota (só a situação a usa). As duas constraints refazem-se a partir da definição REAL, que uma guarda compara antes de mexer.
--  4. patrimonio_json (situacao e modalidade efetiva, sem custos) acrescentada de forma aditiva a rpc_ativos_listar e rpc_ativo_ler (que passa a
--     devolver também a nota dos eventos). Não mexe em v_custos, nos custos ocultos da P1 nem nas contagens: continuam a ler estado ativo/desativado.
--  5. rpc_ativo_situacao_definir (ativos.edit) e rpc_ativo_criar e rpc_ativo_alterar com p_detalhes jsonb DEFAULT NULL (lista fechada de chaves;
--     nesta parte só modalidade). O alterar aplica p_detalhes ANTES do RETURN cedo e junta os campos num só evento: antes o p_detalhes perdia-se
--     sem erro quando nenhum campo antigo mudava.
--  6. Direitos: todas as funções novas têm REVOKE explícito (o pg_default_acl dá EXECUTE a anon, authenticated e service_role a toda a função
--     nova). Sem tabelas nem sequências novas.
-- Não mexe: rpc_hr_equipamento_* (usam ativos_validar com zero recusado), cg_*, termos, desativar, reativar, por devolver e as requisições.
--
-- COMO SE REVERTE: sem ficheiro de reversão nesta pasta, de propósito (estar na pasta é ser aplicada).

BEGIN;
SET LOCAL lock_timeout = '5s';

-- ------------------------------------------------------------------------------------------------ guardas iniciais
DO $guardas$
DECLARE
  v_n   integer;
  v_def text;
BEGIN
  -- EF01 As colunas novas ainda não existem.
  SELECT count(*) INTO v_n FROM pg_attribute a
   WHERE a.attrelid = 'public.ativo'::regclass AND a.attname::text IN ('situacao', 'modalidade') AND NOT a.attisdropped;
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'EF01: ativo ja tem situacao ou modalidade: ' || v_n::text;
  END IF;
  SELECT count(*) INTO v_n FROM pg_attribute a
   WHERE a.attrelid = 'public.ativo_eventos'::regclass AND a.attname::text = 'nota' AND NOT a.attisdropped;
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'EF01: ativo_eventos ja tem nota';
  END IF;
  -- EF02 As funções novas ainda não existem.
  SELECT count(*) INTO v_n FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.proname::text IN ('patrimonio_json', 'patrimonio_detalhes_aplicar', 'patrimonio_situacao_inicial', 'patrimonio_situacao_por_atribuicao',
                             'patrimonio_custo_zero_coerente', 'rpc_ativo_situacao_definir');
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'EF02: ja existem funcoes desta migration: ' || v_n::text;
  END IF;
  -- EF03 A P1 está aplicada: as leituras já têm v_custos e a máquina_json das requisições, e nenhuma usa ainda patrimonio_json.
  IF to_regprocedure('public.patrimonio_pode(uuid, text)') IS NULL OR to_regprocedure('public.ativos_json_visivel(public.ativo, boolean)') IS NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'EF03: falta a P1 (patrimonio_pode ou ativos_json_visivel)';
  END IF;
  SELECT count(*) INTO v_n FROM pg_proc p
   WHERE p.oid IN ('public.rpc_ativos_listar(uuid,boolean)'::regprocedure, 'public.rpc_ativo_ler(uuid,uuid)'::regprocedure)
     AND position('v_custos' IN p.prosrc::text) > 0 AND position('maquina_json' IN p.prosrc::text) > 0 AND position('patrimonio_json' IN p.prosrc::text) = 0;
  IF v_n <> 2 THEN
    RAISE EXCEPTION USING MESSAGE = 'EF03: as leituras nao estao como a P1 e as requisicoes as deixaram (' || v_n::text || ' de 2)';
  END IF;
  -- EF04 As duas constraints de ativo_eventos são EXACTAMENTE as das requisições (senão refazê-las perderia uma regra).
  SELECT pg_get_constraintdef(k.oid)::text INTO v_def FROM pg_constraint k WHERE k.conrelid = 'public.ativo_eventos'::regclass AND k.conname = 'ativo_eventos_tipo_valido';
  IF v_def IS NULL OR v_def <> $q$CHECK ((tipo = ANY (ARRAY['criado'::text, 'alterado'::text, 'desativado'::text, 'reativado'::text, 'ligado'::text, 'desligado'::text, 'ocupacao_corrigida'::text, 'requisitado'::text, 'regressado'::text])))$q$ THEN
    RAISE EXCEPTION USING MESSAGE = 'EF04: ativo_eventos_tipo_valido nao e a das requisicoes: ' || coalesce(v_def, 'ausente');
  END IF;
  SELECT pg_get_constraintdef(k.oid)::text INTO v_def FROM pg_constraint k WHERE k.conrelid = 'public.ativo_eventos'::regclass AND k.conname = 'ativo_eventos_campos';
  IF v_def IS NULL OR v_def <> $q$CHECK (((cardinality(campos) <= 26) AND (campos <@ ARRAY['nome'::text, 'tipo'::text, 'codigo'::text, 'num_serie'::text, 'cat_equipamento_id'::text, 'data_compra'::text, 'valor_compra'::text, 'valor_residual'::text, 'vida_meses'::text, 'manutencao_ano'::text, 'centro_custo_id'::text, 'localizacao'::text, 'notas'::text, 'estado'::text, 'desativado_em'::text, 'desativado_motivo'::text, 'desativado_nota'::text, 'forma_aquisicao'::text, 'renda_mensal'::text, 'inicio_aluguer'::text, 'fim_aluguer'::text, 'vida_origem'::text, 'warehouse_id'::text, 'entrega'::text, 'devolucao'::text, 'armazem_casa_id'::text]) AND ((tipo <> 'ocupacao_corrigida'::text) OR ((cardinality(campos) >= 1) AND (campos <@ ARRAY['entrega'::text, 'devolucao'::text])))))$q$ THEN
    RAISE EXCEPTION USING MESSAGE = 'EF04: ativo_eventos_campos nao e a das requisicoes: ' || coalesce(v_def, 'ausente');
  END IF;
  -- EF05 As constraints de valor e de renda são as de > 0 (senão a substituição apagaria outra coisa).
  SELECT pg_get_constraintdef(k.oid)::text INTO v_def FROM pg_constraint k WHERE k.conrelid = 'public.ativo'::regclass AND k.conname = 'ativo_valor_compra';
  IF v_def IS NULL OR v_def <> $q$CHECK (((valor_compra > (0)::numeric) AND (valor_compra <= 9999999999.99)))$q$ THEN
    RAISE EXCEPTION USING MESSAGE = 'EF05: ativo_valor_compra nao e a esperada: ' || coalesce(v_def, 'ausente');
  END IF;
  SELECT pg_get_constraintdef(k.oid)::text INTO v_def FROM pg_constraint k WHERE k.conrelid = 'public.ativo'::regclass AND k.conname = 'ativo_renda_mensal';
  IF v_def IS NULL OR v_def <> $q$CHECK (((renda_mensal IS NULL) OR ((renda_mensal > (0)::numeric) AND (renda_mensal <= 9999999999.99))))$q$ THEN
    RAISE EXCEPTION USING MESSAGE = 'EF05: ativo_renda_mensal nao e a esperada: ' || coalesce(v_def, 'ausente');
  END IF;
  -- EF06 Há uma só função rpc_ativo_criar (21 argumentos) e uma só rpc_ativo_alterar (22), e ativos_validar existe uma vez.
  SELECT count(*) INTO v_n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname::text = 'rpc_ativo_criar' AND p.pronargs = 21;
  IF v_n <> 1 OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname::text = 'rpc_ativo_criar') <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'EF06: rpc_ativo_criar nao e uma so funcao de 21 argumentos';
  END IF;
  SELECT count(*) INTO v_n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname::text = 'rpc_ativo_alterar' AND p.pronargs = 22;
  IF v_n <> 1 OR (SELECT count(*) FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname::text = 'rpc_ativo_alterar') <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'EF06: rpc_ativo_alterar nao e uma so funcao de 22 argumentos';
  END IF;
  -- EF07 Nenhuma outra função da base chama as duas RPC pelo nome (o DROP e CREATE não deixa nada pendurado).
  SELECT count(*) INTO v_n FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname::text NOT IN ('rpc_ativo_criar', 'rpc_ativo_alterar')
     AND (position('rpc_ativo_criar' IN p.prosrc::text) > 0 OR position('rpc_ativo_alterar' IN p.prosrc::text) > 0);
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'EF07: outras funcoes chamam rpc_ativo_criar ou rpc_ativo_alterar: ' || v_n::text;
  END IF;
END
$guardas$;

-- ------------------------------------------------------------------------------------------------ 1. as colunas e as regras de ativo
ALTER TABLE public.ativo ADD COLUMN situacao text NOT NULL DEFAULT 'em_uso';
ALTER TABLE public.ativo ADD CONSTRAINT ativo_situacao_valida CHECK (situacao IN ('em_uso', 'em_armazem', 'em_reparacao', 'a_devolver'));
ALTER TABLE public.ativo ADD COLUMN modalidade text NULL;
ALTER TABLE public.ativo ADD CONSTRAINT ativo_modalidade_coerente CHECK (modalidade IS NULL
  OR (forma_aquisicao = 'comprado' AND modalidade IN ('compra', 'permuta', 'oferta'))
  OR (forma_aquisicao = 'alugado' AND modalidade IN ('renting', 'leasing', 'comodato')));
-- «Um comodato tem renda zero» NÃO é um CHECK: um CHECK é imediato e um comodato nunca passaria a renting ou leasing (o UPDATE da renda grava
-- renda > 0 com a modalidade ainda comodato, e só a seguir patrimonio_detalhes_aplicar escreve a nova). A regra vive só no gatilho diferido
-- patrimonio_custo_zero_coerente, que relê a linha viva no fim.

-- O zero passa a ser possível na tabela; quem o deixa passar é a modalidade (ativos_validar e o gatilho diferido, abaixo).
ALTER TABLE public.ativo DROP CONSTRAINT ativo_valor_compra;
ALTER TABLE public.ativo ADD CONSTRAINT ativo_valor_compra CHECK (valor_compra >= 0 AND valor_compra <= 9999999999.99);
ALTER TABLE public.ativo DROP CONSTRAINT ativo_renda_mensal;
ALTER TABLE public.ativo ADD CONSTRAINT ativo_renda_mensal CHECK (renda_mensal IS NULL OR (renda_mensal >= 0 AND renda_mensal <= 9999999999.99));

-- A carga única: a MESMA regra que patrimonio_situacao_inicial aplica a quem nasce depois. Mexe em updated_at de todas as linhas
-- (trg_ativo_updated_at), o que é inevitável e inofensivo: ninguém ordena ativos por essa data.
DO $carga$
DECLARE
  v_total integer;
  v_n     integer;
BEGIN
  SELECT count(*) INTO v_total FROM public.ativo;
  UPDATE public.ativo a SET situacao = CASE
      WHEN a.grupo = 'estrutura' THEN 'em_uso'
      WHEN a.grupo = 'pessoa' AND EXISTS (SELECT 1 FROM public.pessoas_equipamentos pe WHERE pe.ativo_id = a.id AND pe.organization_id = a.organization_id AND pe.estado = 'atribuido') THEN 'em_uso'
      ELSE 'em_armazem' END;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> v_total THEN
    RAISE EXCEPTION USING MESSAGE = 'EF10: a carga da situacao mexeu em ' || v_n::text || ' linhas de ' || v_total::text;
  END IF;
END
$carga$;

COMMENT ON COLUMN public.ativo.situacao IS
'Estado de uso: em_uso, em_armazem, em_reparacao ou a_devolver. Ao lado de estado (ativo ou desativado), que continua a decidir contagens e custos. Quem nasce leva a situação inicial de patrimonio_situacao_inicial; entregar e devolver no RH mudam-na (patrimonio_situacao_por_atribuicao); rpc_ativo_situacao_definir muda-a à mão. «Emprestado» não se guarda: deriva-se da requisição aberta. Desde 20270132200000.';
COMMENT ON COLUMN public.ativo.modalidade IS
'Modalidade da forma de aquisição: compra, permuta ou oferta (comprado); renting, leasing ou comodato (alugado). NULL lê-se compra no comprado e renting no alugado. Zero só numa oferta (valor de compra) ou num comodato (renda). Desde 20270132200000.';

-- ------------------------------------------------------------------------------------------------ 2. ativo_eventos: nota, tipo e campos
ALTER TABLE public.ativo_eventos ADD COLUMN nota text;
ALTER TABLE public.ativo_eventos ADD CONSTRAINT ativo_eventos_nota CHECK (nota IS NULL OR (nota = btrim(nota) AND length(nota) BETWEEN 1 AND 500 AND nota !~ '[[:cntrl:]]'));
COMMENT ON COLUMN public.ativo_eventos.nota IS 'A nota de um evento de situação (1 a 500 caracteres); os outros eventos não a usam. Desde 20270132200000.';

ALTER TABLE public.ativo_eventos DROP CONSTRAINT ativo_eventos_tipo_valido;
ALTER TABLE public.ativo_eventos ADD CONSTRAINT ativo_eventos_tipo_valido CHECK (tipo IN ('criado', 'alterado', 'desativado', 'reativado', 'ligado', 'desligado', 'ocupacao_corrigida', 'requisitado', 'regressado', 'situacao'));
-- Os campos: os das requisições mais situacao, modalidade e os que a parte seguinte acrescenta (não se refaz a constraint outra vez).
ALTER TABLE public.ativo_eventos DROP CONSTRAINT ativo_eventos_campos;
ALTER TABLE public.ativo_eventos ADD CONSTRAINT ativo_eventos_campos CHECK (
  cardinality(campos) <= 39
  AND campos <@ ARRAY['nome', 'tipo', 'codigo', 'num_serie', 'cat_equipamento_id', 'data_compra', 'valor_compra',
                      'valor_residual', 'vida_meses', 'manutencao_ano', 'centro_custo_id', 'localizacao', 'notas',
                      'estado', 'desativado_em', 'desativado_motivo', 'desativado_nota',
                      'forma_aquisicao', 'renda_mensal', 'inicio_aluguer', 'fim_aluguer', 'vida_origem',
                      'warehouse_id', 'entrega', 'devolucao', 'armazem_casa_id',
                      'situacao', 'modalidade', 'marca', 'modelo', 'fornecedor_id', 'garantia_ate', 'codigo_antigo',
                      'it_nome_pc', 'it_sistema', 'it_ram_gb', 'it_disco_gb', 'horimetro_horas', 'horimetro_em']::text[]
  AND (tipo <> 'ocupacao_corrigida' OR (cardinality(campos) >= 1 AND campos <@ ARRAY['entrega', 'devolucao']::text[])));

-- ------------------------------------------------------------------------------------------------ 3. as funções internas e os gatilhos
-- A situação de quem nasce: a MESMA regra da carga (estrutura em uso; pessoa e serviço em armazém até à entrega).
CREATE FUNCTION public.patrimonio_situacao_inicial()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.situacao := CASE WHEN NEW.grupo = 'estrutura' THEN 'em_uso' ELSE 'em_armazem' END;
  RETURN NEW;
END
$$;

-- Entregar põe em uso; devolver põe em armazém, ou em reparação se vier danificado. Só a coluna: a entrega e a devolução já ficam nos eventos
-- ligado e desligado. Só toca ativos em vigor, e só quando a situação muda.
CREATE FUNCTION public.patrimonio_situacao_por_atribuicao()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_nova text;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.estado IS NOT DISTINCT FROM NEW.estado THEN
    RETURN NULL;
  END IF;
  IF NEW.estado = 'atribuido' THEN
    v_nova := 'em_uso';
  ELSIF NEW.estado = 'devolvido' AND TG_OP = 'UPDATE' THEN
    v_nova := CASE WHEN NEW.estado_devolucao = 'danificado' THEN 'em_reparacao' ELSE 'em_armazem' END;
  ELSE
    RETURN NULL;
  END IF;
  UPDATE public.ativo a SET situacao = v_nova
   WHERE a.id = NEW.ativo_id AND a.organization_id = NEW.organization_id AND a.estado = 'ativo' AND a.situacao IS DISTINCT FROM v_nova;
  RETURN NULL;
END
$$;

-- A rede do custo zero: valor 0 só numa oferta, renda 0 só num comodato. Diferido, porque o INSERT de ativos_criar_interno ainda não leva a
-- modalidade (patrimonio_detalhes_aplicar escreve-a a seguir). Relê a linha VIVA: o evento diferido traz a versão do INSERT.
-- SECURITY DEFINER: o gatilho diferido corre no COMMIT, com o papel activo nessa altura (authenticated, pela PostgREST), que não tem direitos em
-- public.ativo (FORCE RLS). Sem isto, a correção do RH a um ativo em oferta ou em comodato (rpc_hr_equipamento_corrigir não faz SET CONSTRAINTS)
-- falharia no COMMIT. Dona postgres, search_path vazio, sem EXECUTE para ninguém (REVOKE abaixo).
CREATE FUNCTION public.patrimonio_custo_zero_coerente()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v public.ativo;
BEGIN
  SELECT * INTO v FROM public.ativo a WHERE a.id = NEW.id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  IF v.valor_compra = 0 AND v.modalidade IS DISTINCT FROM 'oferta' THEN
    RAISE EXCEPTION 'ATV56' USING ERRCODE = 'P0001', DETAIL = 'O valor de compra só pode ser zero numa oferta.';
  END IF;
  IF v.renda_mensal = 0 AND v.modalidade IS DISTINCT FROM 'comodato' THEN
    RAISE EXCEPTION 'ATV56' USING ERRCODE = 'P0001', DETAIL = 'A renda só pode ser zero num comodato.';
  END IF;
  IF v.modalidade = 'comodato' AND v.renda_mensal IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION 'ATV56' USING ERRCODE = 'P0001', DETAIL = 'Um comodato tem sempre renda zero.';
  END IF;
  RETURN NULL;
END
$$;

-- A situação e a modalidade EFETIVA (a guardada, ou compra e renting conforme a forma). Sem custos: pode ir a quem só tem ativos.view.
CREATE FUNCTION public.patrimonio_json(r public.ativo)
RETURNS jsonb
LANGUAGE sql STABLE
SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'situacao', r.situacao,
    'modalidade', coalesce(r.modalidade, CASE WHEN r.forma_aquisicao = 'alugado' THEN 'renting' ELSE 'compra' END))
$$;

-- Os campos novos que se gravam por p_detalhes: lista FECHADA de chaves (nesta parte só modalidade). Devolve os campos que MUDARAM (quem
-- chama regista um só evento, com todos); ao criar não devolve nenhum (o evento «criado» já diz tudo). Chave desconhecida: ATV57. Modalidade
-- incoerente com a forma: ATV55. Um comodato com renda: ATV56.
CREATE FUNCTION public.patrimonio_detalhes_aplicar(p_org uuid, p_id uuid, p_actor uuid, p_dados jsonb, p_novo boolean)
RETURNS text[]
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  c_chaves constant text[] := ARRAY['modalidade'];
  v_a      public.ativo;
  v_chave  text;
  v_nova   text;
  v_campos text[] := '{}'::text[];
BEGIN
  IF p_dados IS NULL OR jsonb_typeof(p_dados) = 'null' THEN
    RETURN v_campos;
  END IF;
  IF jsonb_typeof(p_dados) <> 'object' THEN
    RAISE EXCEPTION 'ATV57' USING ERRCODE = 'P0001', DETAIL = 'Os detalhes do ativo vêm num objeto.';
  END IF;
  FOR v_chave IN SELECT jsonb_object_keys(p_dados) LOOP
    IF NOT (v_chave = ANY (c_chaves)) THEN
      RAISE EXCEPTION 'ATV57' USING ERRCODE = 'P0001', DETAIL = 'Há um detalhe do ativo que não existe.';
    END IF;
  END LOOP;

  IF p_dados ? 'modalidade' THEN
    IF jsonb_typeof(p_dados -> 'modalidade') NOT IN ('string', 'null') THEN
      RAISE EXCEPTION 'ATV55' USING ERRCODE = 'P0001', DETAIL = 'A modalidade não é válida.';
    END IF;
    v_nova := nullif(btrim(p_dados ->> 'modalidade'), '');
    SELECT * INTO v_a FROM public.ativo a WHERE a.id = p_id AND a.organization_id = p_org;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'ATV14' USING ERRCODE = 'P0001', DETAIL = 'Ativo não encontrado.';
    END IF;
    IF v_nova IS NOT NULL AND NOT ((v_a.forma_aquisicao = 'comprado' AND v_nova IN ('compra', 'permuta', 'oferta'))
                                    OR (v_a.forma_aquisicao = 'alugado' AND v_nova IN ('renting', 'leasing', 'comodato'))) THEN
      RAISE EXCEPTION 'ATV55' USING ERRCODE = 'P0001', DETAIL = 'Esta modalidade não serve para a forma de aquisição do ativo.';
    END IF;
    IF v_nova = 'comodato' AND v_a.renda_mensal IS DISTINCT FROM 0 THEN
      RAISE EXCEPTION 'ATV56' USING ERRCODE = 'P0001', DETAIL = 'Um comodato tem sempre renda zero.';
    END IF;
    IF v_nova IS DISTINCT FROM v_a.modalidade THEN
      UPDATE public.ativo a SET modalidade = v_nova, updated_by = p_actor WHERE a.id = p_id AND a.organization_id = p_org;
      IF NOT coalesce(p_novo, false) THEN
        v_campos := array_append(v_campos, 'modalidade');
      END IF;
    END IF;
  END IF;
  RETURN v_campos;
END
$$;

REVOKE ALL ON FUNCTION public.patrimonio_situacao_inicial() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_situacao_por_atribuicao() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_custo_zero_coerente() FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_json(public.ativo) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_detalhes_aplicar(uuid, uuid, uuid, jsonb, boolean) FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER trg_ativo_situacao_inicial
  BEFORE INSERT ON public.ativo
  FOR EACH ROW EXECUTE FUNCTION public.patrimonio_situacao_inicial();
CREATE TRIGGER trg_patrimonio_situacao_por_atribuicao
  AFTER INSERT OR UPDATE OF estado ON public.pessoas_equipamentos
  FOR EACH ROW WHEN (NEW.ativo_id IS NOT NULL)
  EXECUTE FUNCTION public.patrimonio_situacao_por_atribuicao();
CREATE CONSTRAINT TRIGGER patrimonio_custo_zero_coerente
  AFTER INSERT OR UPDATE OF valor_compra, renda_mensal, modalidade ON public.ativo
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (NEW.valor_compra = 0 OR NEW.renda_mensal = 0 OR NEW.modalidade = 'comodato')
  EXECUTE FUNCTION public.patrimonio_custo_zero_coerente();

-- ------------------------------------------------------------------------------------------------ 4. ativos_validar: o zero só com a modalidade certa
-- Substituição exacta no corpo real. Cada âncora tem de aparecer UMA só vez, senão a migration pára. A modalidade vem da sessão
-- (rpc_ativo_criar e rpc_ativo_alterar escrevem-na) ou, na falta dela, da guardada (v_atual). O RH e o catálogo não a escrevem: ficam com ATV08 e ATV20.
DO $subs_validar$
DECLARE
  v_def   text := pg_get_functiondef('public.ativos_validar(uuid,uuid,text,text,text,uuid,date,numeric,numeric,integer,numeric,text,text,uuid,text,text,text,uuid,text,numeric,date,date)'::regprocedure);
  v_pares text[] := ARRAY[
    $a$NOT (v_compra > 0 AND v_compra <= c_max)$a$,
    $a$NOT (v_compra >= 0 AND v_compra <= c_max AND (v_compra > 0 OR coalesce(nullif(current_setting('patrimonio.modalidade', true), ''), v_atual.modalidade, '') = 'oferta'))$a$,
    $a$DETAIL = 'O valor de compra tem de ser maior do que zero.'$a$,
    $a$DETAIL = 'O valor de compra tem de ser maior do que zero (zero só numa oferta).'$a$,
    $a$NOT (v_renda > 0 AND v_renda <= c_max)$a$,
    $a$NOT (v_renda >= 0 AND v_renda <= c_max AND (v_renda > 0 OR coalesce(nullif(current_setting('patrimonio.modalidade', true), ''), v_atual.modalidade, '') = 'comodato'))$a$,
    $a$DETAIL = 'A renda mensal tem de ser maior do que zero.'$a$,
    $a$DETAIL = 'A renda mensal tem de ser maior do que zero (zero só num comodato).'$a$
  ];
  v_i     integer;
  v_n     integer;
BEGIN
  FOR v_i IN 1..array_length(v_pares, 1) BY 2 LOOP
    v_n := (length(v_def) - length(replace(v_def, v_pares[v_i], ''))) / length(v_pares[v_i]);
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'EF20: ancora ' || ((v_i + 1) / 2)::text || ' nao bate em ativos_validar (encontrada ' || v_n::text || ' vezes)';
    END IF;
    v_def := replace(v_def, v_pares[v_i], v_pares[v_i + 1]);
  END LOOP;
  EXECUTE v_def;
END
$subs_validar$;

-- ------------------------------------------------------------------------------------------------ 5. as leituras
-- Uma âncora por função, copiada do corpo real. O salto de linha das substituições escreve-se <NL> (virado em chr(10) à hora de aplicar).
DO $subs_listar$
DECLARE
  v_def   text := pg_get_functiondef('public.rpc_ativos_listar(uuid,boolean)'::regprocedure);
  v_pares text[] := ARRAY[
    $a$|| public.maquina_json(s.r) AS o$a$,
    $a$|| public.maquina_json(s.r) || public.patrimonio_json(s.r) AS o$a$
  ];
  v_i     integer;
  v_n     integer;
BEGIN
  FOR v_i IN 1..array_length(v_pares, 1) BY 2 LOOP
    v_n := (length(v_def) - length(replace(v_def, v_pares[v_i], ''))) / length(v_pares[v_i]);
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'EF21: ancora ' || ((v_i + 1) / 2)::text || ' nao bate em rpc_ativos_listar (encontrada ' || v_n::text || ' vezes)';
    END IF;
    v_def := replace(v_def, v_pares[v_i], replace(v_pares[v_i + 1], '<NL>', chr(10)));
  END LOOP;
  EXECUTE v_def;
END
$subs_listar$;

DO $subs_ler$
DECLARE
  v_def   text := pg_get_functiondef('public.rpc_ativo_ler(uuid,uuid)'::regprocedure);
  v_pares text[] := ARRAY[
    $a$|| public.maquina_json(v_a);$a$,
    $a$|| public.maquina_json(v_a) || public.patrimonio_json(v_a);$a$,
    $a$'campos', to_jsonb(z.campos),$a$,
    $a$'campos', to_jsonb(z.campos), 'nota', CASE WHEN v_edit THEN z.nota END,$a$,
    $a$ev.campos, u.name AS actor_nome$a$,
    $a$ev.campos, ev.nota, u.name AS actor_nome$a$
  ];
  v_i     integer;
  v_n     integer;
BEGIN
  FOR v_i IN 1..array_length(v_pares, 1) BY 2 LOOP
    v_n := (length(v_def) - length(replace(v_def, v_pares[v_i], ''))) / length(v_pares[v_i]);
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'EF22: ancora ' || ((v_i + 1) / 2)::text || ' nao bate em rpc_ativo_ler (encontrada ' || v_n::text || ' vezes)';
    END IF;
    v_def := replace(v_def, v_pares[v_i], replace(v_pares[v_i + 1], '<NL>', chr(10)));
  END LOOP;
  EXECUTE v_def;
END
$subs_ler$;

-- ------------------------------------------------------------------------------------------------ 6. rpc_ativo_criar e rpc_ativo_alterar com p_detalhes
-- DROP das assinaturas antigas e CREATE das novas, para nunca haver duas versões (o PostgREST deixava de saber qual escolher). Corpo real, mais:
-- a modalidade na sessão para o zero, a chamada a patrimonio_detalhes_aplicar e o SET CONSTRAINTS. As chamadas antigas por nome continuam a
-- resolver pelo DEFAULT.
DROP FUNCTION public.rpc_ativo_criar(uuid, text, text, text, uuid, date, numeric, numeric, integer, numeric, text, text, uuid, text, text, text, uuid, text, numeric, date, date);
DROP FUNCTION public.rpc_ativo_alterar(uuid, uuid, text, text, uuid, date, numeric, numeric, integer, numeric, text, text, uuid, text, text, text, uuid, text, numeric, date, date, boolean);

CREATE FUNCTION public.rpc_ativo_criar(
  p_organization_id uuid, p_grupo text, p_nome text, p_tipo text, p_cat_equipamento_id uuid, p_data_compra date, p_valor_compra numeric,
  p_valor_residual numeric, p_vida_meses integer, p_manutencao_ano numeric, p_codigo text, p_num_serie text, p_centro_custo_id uuid,
  p_localizacao text, p_notas text, p_vida_origem text DEFAULT NULL, p_warehouse_id uuid DEFAULT NULL, p_forma_aquisicao text DEFAULT NULL,
  p_renda_mensal numeric DEFAULT NULL, p_inicio_aluguer date DEFAULT NULL, p_fim_aluguer date DEFAULT NULL, p_detalhes jsonb DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid;
  v       public.ativo;
BEGIN
  v_actor := public.ativos_exigir(p_organization_id, 'ativos.edit');
  PERFORM public.ativos_exigir(p_organization_id, 'ativos.custos.view');
  -- A modalidade escolhida diz a ativos_validar se o zero é uma oferta ou um comodato; limpa-se logo a seguir.
  PERFORM set_config('patrimonio.modalidade', coalesce(CASE WHEN jsonb_typeof(p_detalhes) = 'object' THEN nullif(btrim(p_detalhes ->> 'modalidade'), '') END, ''), true);
  v := public.ativos_criar_interno(p_organization_id, v_actor, p_grupo, p_nome, p_tipo, p_cat_equipamento_id,
                                   p_data_compra, p_valor_compra, p_valor_residual, p_vida_meses, p_manutencao_ano,
                                   p_codigo, p_num_serie, p_centro_custo_id, p_localizacao, p_notas,
                                   p_vida_origem, p_warehouse_id, p_forma_aquisicao, p_renda_mensal,
                                   p_inicio_aluguer, p_fim_aluguer);
  PERFORM set_config('patrimonio.modalidade', '', true);
  PERFORM public.patrimonio_detalhes_aplicar(p_organization_id, v.id, v_actor, p_detalhes, true);
  -- O INSERT não levou a modalidade: o ATV56 do custo zero sai agora, dentro da função, e não no fim da transação.
  SET CONSTRAINTS public.patrimonio_custo_zero_coerente IMMEDIATE;
  SET CONSTRAINTS public.patrimonio_custo_zero_coerente DEFERRED;
  RETURN jsonb_build_object('id', v.id, 'codigo', v.codigo);
END;
$$;

CREATE FUNCTION public.rpc_ativo_alterar(
  p_id uuid, p_organization_id uuid, p_nome text, p_tipo text, p_cat_equipamento_id uuid, p_data_compra date, p_valor_compra numeric,
  p_valor_residual numeric, p_vida_meses integer, p_manutencao_ano numeric, p_codigo text, p_num_serie text, p_centro_custo_id uuid,
  p_localizacao text, p_notas text, p_vida_origem text DEFAULT NULL, p_warehouse_id uuid DEFAULT NULL, p_forma_aquisicao text DEFAULT NULL,
  p_renda_mensal numeric DEFAULT NULL, p_inicio_aluguer date DEFAULT NULL, p_fim_aluguer date DEFAULT NULL, p_campos_novos boolean DEFAULT false,
  p_detalhes jsonb DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor  uuid;
  v_atual  public.ativo;
  v        public.ativo;
  v_novos  boolean := coalesce(p_campos_novos, false);
  v_campos text[];
  v_det    text[];
  v_modal  text;
  v_min    date;
  v_max    date;
  v_con    text;
BEGIN
  v_actor := public.ativos_exigir(p_organization_id, 'ativos.edit');
  PERFORM public.ativos_exigir(p_organization_id, 'ativos.custos.view');
  SELECT * INTO v_atual FROM public.ativo a WHERE a.id = p_id AND a.organization_id = p_organization_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ATV14' USING ERRCODE = 'P0001', DETAIL = 'Ativo não encontrado.';
  END IF;
  IF v_atual.estado <> 'ativo' THEN
    RAISE EXCEPTION 'ATV15' USING ERRCODE = 'P0001', DETAIL = 'Este ativo está desativado. Reative-o antes de o alterar.';
  END IF;
  IF v_novos AND nullif(btrim(p_forma_aquisicao), '') IS NOT NULL
     AND btrim(p_forma_aquisicao) <> v_atual.forma_aquisicao THEN
    RAISE EXCEPTION 'ATV19' USING ERRCODE = 'P0001', DETAIL = 'Um ativo não muda de comprado para alugado nem ao contrário: crie outro ativo.';
  END IF;

  -- A modalidade com que o ativo fica (a de p_detalhes, se a trouxer, ou a guardada): diz a ativos_validar se o zero é uma oferta ou um comodato.
  v_modal := CASE WHEN jsonb_typeof(p_detalhes) = 'object' AND p_detalhes ? 'modalidade' THEN nullif(btrim(p_detalhes ->> 'modalidade'), '')
                  ELSE v_atual.modalidade END;
  PERFORM set_config('patrimonio.modalidade', coalesce(v_modal, ''), true);
  v := public.ativos_validar(p_organization_id, p_id, v_atual.grupo, p_nome, p_tipo, p_cat_equipamento_id,
                             p_data_compra, p_valor_compra, p_valor_residual, p_vida_meses, p_manutencao_ano,
                             p_codigo, p_num_serie, p_centro_custo_id, p_localizacao, p_notas,
                             CASE WHEN v_novos THEN p_vida_origem ELSE v_atual.vida_origem END,
                             CASE WHEN v_novos THEN p_warehouse_id ELSE v_atual.warehouse_id END,
                             v_atual.forma_aquisicao,
                             CASE WHEN v_novos THEN p_renda_mensal ELSE v_atual.renda_mensal END,
                             CASE WHEN v_novos THEN p_inicio_aluguer ELSE v_atual.inicio_aluguer END,
                             CASE WHEN v_novos THEN p_fim_aluguer ELSE v_atual.fim_aluguer END);
  PERFORM set_config('patrimonio.modalidade', '', true);
  -- O código não se apaga (NOT NULL): vazio no pedido mantém o de hoje.
  v.codigo := coalesce(v.codigo, v_atual.codigo);

  -- [M5] As ocupações (lidas sem trinco: todas as escritas nelas passam pelo trinco do ativo).
  SELECT min(pe.entrega), max(pe.entrega) INTO v_min, v_max
    FROM public.pessoas_equipamentos pe
   WHERE pe.ativo_id = p_id AND pe.organization_id = p_organization_id;
  IF v_min IS NOT NULL AND coalesce(v.data_compra, v.inicio_aluguer) > v_min THEN
    RAISE EXCEPTION 'ATV28' USING ERRCODE = 'P0001', DETAIL = 'A data de compra ou de início do aluguer não pode ser depois da primeira entrega a uma pessoa.';
  END IF;
  IF v.forma_aquisicao = 'alugado' AND v.fim_aluguer IS NOT NULL AND v_max IS NOT NULL AND v.fim_aluguer < v_max THEN
    RAISE EXCEPTION 'ATV21' USING ERRCODE = 'P0001', DETAIL = 'O fim do aluguer não pode ser antes da última entrega a uma pessoa.';
  END IF;
  -- Um comodato tem sempre renda zero (a constraint também o diz, mas assim sai o ATV56 e não um erro em bruto).
  IF v_modal = 'comodato' AND v.renda_mensal IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION 'ATV56' USING ERRCODE = 'P0001', DETAIL = 'Um comodato tem sempre renda zero.';
  END IF;

  v_campos := array_remove(ARRAY[
    CASE WHEN v.nome               IS DISTINCT FROM v_atual.nome               THEN 'nome' END,
    CASE WHEN v.tipo               IS DISTINCT FROM v_atual.tipo               THEN 'tipo' END,
    CASE WHEN v.codigo             IS DISTINCT FROM v_atual.codigo             THEN 'codigo' END,
    CASE WHEN v.num_serie          IS DISTINCT FROM v_atual.num_serie          THEN 'num_serie' END,
    CASE WHEN v.cat_equipamento_id IS DISTINCT FROM v_atual.cat_equipamento_id THEN 'cat_equipamento_id' END,
    CASE WHEN v.data_compra        IS DISTINCT FROM v_atual.data_compra        THEN 'data_compra' END,
    CASE WHEN v.valor_compra       IS DISTINCT FROM v_atual.valor_compra       THEN 'valor_compra' END,
    CASE WHEN v.valor_residual     IS DISTINCT FROM v_atual.valor_residual     THEN 'valor_residual' END,
    CASE WHEN v.vida_meses         IS DISTINCT FROM v_atual.vida_meses         THEN 'vida_meses' END,
    CASE WHEN v.manutencao_ano     IS DISTINCT FROM v_atual.manutencao_ano     THEN 'manutencao_ano' END,
    CASE WHEN v.centro_custo_id    IS DISTINCT FROM v_atual.centro_custo_id    THEN 'centro_custo_id' END,
    CASE WHEN v.localizacao        IS DISTINCT FROM v_atual.localizacao        THEN 'localizacao' END,
    CASE WHEN v.notas              IS DISTINCT FROM v_atual.notas              THEN 'notas' END,
    CASE WHEN v.vida_origem        IS DISTINCT FROM v_atual.vida_origem        THEN 'vida_origem' END,
    CASE WHEN v.warehouse_id       IS DISTINCT FROM v_atual.warehouse_id       THEN 'warehouse_id' END,
    CASE WHEN v.renda_mensal       IS DISTINCT FROM v_atual.renda_mensal       THEN 'renda_mensal' END,
    CASE WHEN v.inicio_aluguer     IS DISTINCT FROM v_atual.inicio_aluguer     THEN 'inicio_aluguer' END,
    CASE WHEN v.fim_aluguer        IS DISTINCT FROM v_atual.fim_aluguer        THEN 'fim_aluguer' END
  ]::text[], NULL);

  IF cardinality(v_campos) > 0 THEN
    BEGIN
      UPDATE public.ativo a
         SET nome = v.nome, tipo = v.tipo, codigo = v.codigo, num_serie = v.num_serie,
             cat_equipamento_id = v.cat_equipamento_id, data_compra = v.data_compra, valor_compra = v.valor_compra,
             valor_residual = v.valor_residual, vida_meses = v.vida_meses, manutencao_ano = v.manutencao_ano,
             centro_custo_id = v.centro_custo_id, localizacao = v.localizacao, notas = v.notas,
             vida_origem = v.vida_origem, warehouse_id = v.warehouse_id, renda_mensal = v.renda_mensal,
             inicio_aluguer = v.inicio_aluguer, fim_aluguer = v.fim_aluguer, updated_by = v_actor
       WHERE a.id = p_id AND a.organization_id = p_organization_id;
    EXCEPTION WHEN unique_violation THEN
      GET STACKED DIAGNOSTICS v_con = CONSTRAINT_NAME;
      IF v_con = 'ativo_warehouse_ativo_key' THEN
        RAISE EXCEPTION 'ATV22' USING ERRCODE = 'P0001', DETAIL = 'Este armazém já está ligado a outro ativo.';
      END IF;
      RAISE EXCEPTION 'ATV12' USING ERRCODE = 'P0001', DETAIL = 'Já existe um ativo com este código.';
    END;
  END IF;

  -- Os detalhes aplicam-se ANTES de decidir o RETURN cedo: só mudar a modalidade não pode perder-se nem dizer «alterado: false».
  v_det := public.patrimonio_detalhes_aplicar(p_organization_id, p_id, v_actor, p_detalhes, false);
  v_campos := v_campos || v_det;
  IF cardinality(v_campos) = 0 THEN
    RETURN jsonb_build_object('id', p_id, 'alterado', false, 'campos', '[]'::jsonb);
  END IF;

  SET CONSTRAINTS public.patrimonio_custo_zero_coerente IMMEDIATE;
  SET CONSTRAINTS public.patrimonio_custo_zero_coerente DEFERRED;
  PERFORM public.ativos_evento(p_organization_id, p_id, 'alterado', v_actor, NULL, v_campos);
  RETURN jsonb_build_object('id', p_id, 'alterado', true, 'campos', to_jsonb(v_campos));
END;
$$;

-- ------------------------------------------------------------------------------------------------ 7. rpc_ativo_situacao_definir
CREATE FUNCTION public.rpc_ativo_situacao_definir(p_id uuid, p_organization_id uuid, p_situacao text, p_nota text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor uuid;
  v_a     public.ativo;
  v_sit   text := nullif(btrim(p_situacao), '');
  v_nota  text := nullif(btrim(p_nota), '');
  v_n     integer;
  c_limite constant integer := 120;
BEGIN
  v_actor := public.ativos_exigir(p_organization_id, 'ativos.edit');
  -- O mesmo limite de ritmo do RH (rpc_hr_equipamento_corrigir): 120 por hora por utilizador, com trinco próprio, antes de qualquer escrita.
  PERFORM pg_advisory_xact_lock(hashtextextended('ativos_situacao:' || auth.uid()::text, 0));
  SELECT count(*) INTO v_n FROM public.ativo_eventos ev
   WHERE ev.tipo = 'situacao' AND ev.actor_auth_uid = auth.uid() AND ev.em > now() - interval '1 hour';
  IF v_n >= c_limite THEN
    RAISE EXCEPTION 'ATV33' USING ERRCODE = 'P0001', DETAIL = 'Demasiadas mudanças de situação na última hora. Tente mais tarde.';
  END IF;
  SELECT * INTO v_a FROM public.ativo a WHERE a.id = p_id AND a.organization_id = p_organization_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'ATV14' USING ERRCODE = 'P0001', DETAIL = 'Ativo não encontrado.';
  END IF;
  IF v_a.estado <> 'ativo' THEN
    RAISE EXCEPTION 'ATV15' USING ERRCODE = 'P0001', DETAIL = 'Este ativo está desativado. Reative-o antes de mudar a situação.';
  END IF;
  IF v_sit IS NULL OR v_sit NOT IN ('em_uso', 'em_armazem', 'em_reparacao', 'a_devolver')
     OR (v_nota IS NOT NULL AND (length(v_nota) > 500 OR v_nota ~ '[[:cntrl:]]')) THEN
    RAISE EXCEPTION 'ATV58' USING ERRCODE = 'P0001', DETAIL = 'Escolha uma situação válida; a nota tem no máximo 500 caracteres.';
  END IF;
  IF v_sit = 'em_armazem' AND EXISTS (SELECT 1 FROM public.pessoas_equipamentos pe WHERE pe.ativo_id = p_id AND pe.organization_id = p_organization_id AND pe.estado = 'atribuido') THEN
    RAISE EXCEPTION 'ATV59' USING ERRCODE = 'P0001', DETAIL = 'Este ativo está atribuído a uma pessoa. Devolva-o primeiro no RH.';
  END IF;
  IF v_sit = v_a.situacao THEN
    RETURN jsonb_build_object('id', p_id, 'situacao', v_sit, 'alterado', false);
  END IF;

  UPDATE public.ativo a SET situacao = v_sit, updated_by = v_actor WHERE a.id = p_id AND a.organization_id = p_organization_id;
  INSERT INTO public.ativo_eventos (organization_id, ativo_id, tipo, actor, actor_auth_uid, campos, nota)
  VALUES (p_organization_id, p_id, 'situacao', v_actor, auth.uid(), ARRAY['situacao']::text[], v_nota);
  RETURN jsonb_build_object('id', p_id, 'situacao', v_sit, 'alterado', true);
END;
$$;

-- ------------------------------------------------------------------------------------------------ 8. direitos
-- O pg_default_acl dá EXECUTE a anon, authenticated e service_role a toda a função nova: as três RPC só ficam para authenticated.
REVOKE ALL ON FUNCTION public.rpc_ativo_criar(uuid, text, text, text, uuid, date, numeric, numeric, integer, numeric, text, text, uuid, text, text, text, uuid, text, numeric, date, date, jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_ativo_criar(uuid, text, text, text, uuid, date, numeric, numeric, integer, numeric, text, text, uuid, text, text, text, uuid, text, numeric, date, date, jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_ativo_alterar(uuid, uuid, text, text, uuid, date, numeric, numeric, integer, numeric, text, text, uuid, text, text, text, uuid, text, numeric, date, date, boolean, jsonb) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_ativo_alterar(uuid, uuid, text, text, uuid, date, numeric, numeric, integer, numeric, text, text, uuid, text, text, text, uuid, text, numeric, date, date, boolean, jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.rpc_ativo_situacao_definir(uuid, uuid, text, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.rpc_ativo_situacao_definir(uuid, uuid, text, text) TO authenticated;

COMMENT ON FUNCTION public.rpc_ativo_criar(uuid, text, text, text, uuid, date, numeric, numeric, integer, numeric, text, text, uuid, text, text, text, uuid, text, numeric, date, date, jsonb) IS
'Cria um ativo (ativos.edit e ativos.custos.view), comprado ou alugado; código gerado por empresa e prefixo se vier vazio. Erros ATV02..ATV24 e ATV55..ATV57 (MESSAGE = código, DETAIL em pt-PT). p_detalhes: lista fechada de chaves (modalidade). Devolve {id, codigo}. Desde 20270126900000; p_detalhes em 20270132200000.';
COMMENT ON FUNCTION public.rpc_ativo_alterar(uuid, uuid, text, text, uuid, date, numeric, numeric, integer, numeric, text, text, uuid, text, text, text, uuid, text, numeric, date, date, boolean, jsonb) IS
'Altera um ativo (ativos.edit e ativos.custos.view). Com p_campos_novos = false (ecrã antigo) forma, renda, datas do aluguer, origem da vida e armazém ficam como estão. Nunca muda a forma (ATV19). p_detalhes (lista fechada de chaves: modalidade) aplica-se mesmo que nenhum outro campo mude, num só evento. Desde 20270126900000; A1 em 20270129100000; p_detalhes em 20270132200000.';
COMMENT ON FUNCTION public.rpc_ativo_situacao_definir(uuid, uuid, text, text) IS
'Muda a situação de um ativo em vigor (ativos.edit): em_uso, em_armazem, em_reparacao ou a_devolver, com nota opcional de 500 caracteres. Máximo 120 por hora por utilizador (ATV33). ATV14, ATV15, ATV58; ATV59 se se pede armazém e o ativo está atribuído a uma pessoa. Regista um evento situacao. Desde 20270132200000.';

-- O DROP e CREATE das RPC: a cache do PostgREST não pode servir a assinatura antiga.
NOTIFY pgrst, 'reload schema';

-- ------------------------------------------------------------------------------------------------ conferir
DO $conferir$
DECLARE
  v_n     integer;
  v_def   text;
  v_f     text;
  v_oid   oid;
  v_papel text;
  v_reg   public.ativo;
  v_json  jsonb;
BEGIN
  -- EF30 As colunas existem: situacao obrigatória, modalidade opcional, e a nota dos eventos.
  SELECT count(*) INTO v_n FROM information_schema.columns c
   WHERE c.table_schema = 'public' AND c.table_name = 'ativo'
     AND ((c.column_name = 'situacao' AND c.is_nullable = 'NO') OR (c.column_name = 'modalidade' AND c.is_nullable = 'YES'));
  IF v_n <> 2 THEN
    RAISE EXCEPTION USING MESSAGE = 'EF30: colunas situacao e modalidade de ativo: ' || v_n::text || ' de 2';
  END IF;
  SELECT count(*) INTO v_n FROM information_schema.columns c WHERE c.table_schema = 'public' AND c.table_name = 'ativo_eventos' AND c.column_name = 'nota';
  IF v_n <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'EF30: falta a coluna nota de ativo_eventos';
  END IF;

  -- EF31 A carga: nenhuma linha contradiz a regra (estrutura em uso, serviço em armazém, pessoa em uso só com atribuição aberta).
  SELECT count(*) INTO v_n FROM public.ativo a
   WHERE (a.grupo = 'estrutura' AND a.situacao <> 'em_uso')
      OR (a.grupo = 'servico' AND a.situacao <> 'em_armazem')
      OR (a.grupo = 'pessoa' AND a.situacao = 'em_uso' AND NOT EXISTS (SELECT 1 FROM public.pessoas_equipamentos pe WHERE pe.ativo_id = a.id AND pe.organization_id = a.organization_id AND pe.estado = 'atribuido'))
      OR (a.grupo = 'pessoa' AND a.situacao <> 'em_uso' AND EXISTS (SELECT 1 FROM public.pessoas_equipamentos pe WHERE pe.ativo_id = a.id AND pe.organization_id = a.organization_id AND pe.estado = 'atribuido'));
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'EF31: linhas de ativo que contradizem a regra da carga: ' || v_n::text;
  END IF;

  -- EF32 As constraints novas existem e o valor e a renda aceitam zero (>= 0).
  SELECT count(*) INTO v_n FROM pg_constraint k
   WHERE k.conrelid = 'public.ativo'::regclass AND k.conname::text IN ('ativo_situacao_valida', 'ativo_modalidade_coerente');
  IF v_n <> 2 THEN
    RAISE EXCEPTION USING MESSAGE = 'EF32: constraints ativo_situacao_valida e ativo_modalidade_coerente: ' || v_n::text || ' de 2';
  END IF;
  SELECT count(*) INTO v_n FROM pg_constraint k
   WHERE k.conrelid = 'public.ativo'::regclass AND k.conname::text IN ('ativo_valor_compra', 'ativo_renda_mensal')
     AND position('>= (0)::numeric' IN pg_get_constraintdef(k.oid)::text) > 0 AND position('> (0)::numeric' IN pg_get_constraintdef(k.oid)::text) = 0;
  IF v_n <> 2 THEN
    RAISE EXCEPTION USING MESSAGE = 'EF32: ativo_valor_compra e ativo_renda_mensal nao aceitam zero: ' || v_n::text || ' de 2';
  END IF;

  -- EF33 As duas constraints de ativo_eventos: o tipo situacao, e nos campos os das requisições (ocupacao_corrigida, armazem_casa_id) e os novos.
  SELECT pg_get_constraintdef(k.oid)::text INTO v_def FROM pg_constraint k WHERE k.conrelid = 'public.ativo_eventos'::regclass AND k.conname = 'ativo_eventos_tipo_valido';
  IF v_def IS NULL OR position('''situacao''::text' IN v_def) = 0 OR position('''requisitado''::text' IN v_def) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'EF33: ativo_eventos_tipo_valido nao ficou como esperado';
  END IF;
  SELECT pg_get_constraintdef(k.oid)::text INTO v_def FROM pg_constraint k WHERE k.conrelid = 'public.ativo_eventos'::regclass AND k.conname = 'ativo_eventos_campos';
  IF v_def IS NULL OR position('cardinality(campos) <= 39' IN v_def) = 0 OR position('''situacao''::text' IN v_def) = 0 OR position('''modalidade''::text' IN v_def) = 0
     OR position('''horimetro_em''::text' IN v_def) = 0 OR position('''armazem_casa_id''::text' IN v_def) = 0 OR position('''ocupacao_corrigida''::text' IN v_def) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'EF33: ativo_eventos_campos nao ficou como esperado';
  END IF;

  -- EF34 Os três gatilhos existem e estão ligados; o do custo zero é diferido.
  SELECT count(*) INTO v_n FROM pg_trigger t
   WHERE NOT t.tgisinternal AND t.tgenabled = 'O'
     AND ((t.tgrelid = 'public.ativo'::regclass AND t.tgname::text = 'trg_ativo_situacao_inicial')
       OR (t.tgrelid = 'public.pessoas_equipamentos'::regclass AND t.tgname::text = 'trg_patrimonio_situacao_por_atribuicao'));
  IF v_n <> 2 THEN
    RAISE EXCEPTION USING MESSAGE = 'EF34: gatilhos trg_ativo_situacao_inicial e trg_patrimonio_situacao_por_atribuicao: ' || v_n::text || ' de 2';
  END IF;
  SELECT count(*) INTO v_n FROM pg_trigger t
   WHERE NOT t.tgisinternal AND t.tgenabled = 'O' AND t.tgrelid = 'public.ativo'::regclass AND t.tgname::text = 'patrimonio_custo_zero_coerente'
     AND t.tgdeferrable AND t.tginitdeferred;
  IF v_n <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'EF34: o gatilho patrimonio_custo_zero_coerente nao esta diferido (patrimonio_custo_zero_coerente)';
  END IF;
  -- A função do gatilho diferido corre no COMMIT com o papel da sessão: tem de ser SECURITY DEFINER, com search_path vazio.
  SELECT count(*) INTO v_n FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname::text = 'patrimonio_custo_zero_coerente' AND p.prosecdef AND 'search_path=""' = ANY (p.proconfig);
  IF v_n <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'EF34: a funcao patrimonio_custo_zero_coerente tem de ser SECURITY DEFINER com search_path vazio';
  END IF;

  -- EF35 UMA só função de cada nome para criar, alterar e definir a situação, com p_detalhes (22 e 23 argumentos).
  FOREACH v_f IN ARRAY ARRAY['rpc_ativo_criar', 'rpc_ativo_alterar', 'rpc_ativo_situacao_definir'] LOOP
    SELECT count(*) INTO v_n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname::text = v_f;
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'EF35: ' || v_f || ' existe ' || v_n::text || ' vezes (esperado 1)';
    END IF;
  END LOOP;
  SELECT count(*) INTO v_n FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND ((p.proname::text = 'rpc_ativo_criar' AND p.pronargs = 22) OR (p.proname::text = 'rpc_ativo_alterar' AND p.pronargs = 23))
     AND position('p_detalhes' IN pg_get_function_arguments(p.oid)::text) > 0;
  IF v_n <> 2 THEN
    RAISE EXCEPTION USING MESSAGE = 'EF35: rpc_ativo_criar e rpc_ativo_alterar sem p_detalhes no fim: ' || v_n::text || ' de 2';
  END IF;

  -- EF36 Direitos: as cinco internas sem EXECUTE para anon, authenticated e service_role; as três RPC só para authenticated.
  FOREACH v_f IN ARRAY ARRAY['public.patrimonio_json(public.ativo)', 'public.patrimonio_detalhes_aplicar(uuid, uuid, uuid, jsonb, boolean)',
                             'public.patrimonio_situacao_inicial()', 'public.patrimonio_situacao_por_atribuicao()', 'public.patrimonio_custo_zero_coerente()'] LOOP
    v_oid := to_regprocedure(v_f);
    IF v_oid IS NULL THEN
      RAISE EXCEPTION USING MESSAGE = 'EF36: falta a funcao ' || v_f;
    END IF;
    FOREACH v_papel IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF has_function_privilege(v_papel, v_oid, 'EXECUTE') THEN
        RAISE EXCEPTION USING MESSAGE = 'EF36: a funcao interna ' || v_f || ' ficou executavel por ' || v_papel;
      END IF;
    END LOOP;
  END LOOP;
  SELECT count(*) INTO v_n FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace AND p.proname::text IN ('rpc_ativo_criar', 'rpc_ativo_alterar', 'rpc_ativo_situacao_definir')
     AND p.prosecdef AND 'search_path=""' = ANY (p.proconfig)
     AND has_function_privilege('authenticated', p.oid, 'EXECUTE')
     AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('service_role', p.oid, 'EXECUTE');
  IF v_n <> 3 THEN
    RAISE EXCEPTION USING MESSAGE = 'EF36: as tres RPC tem de ser SECURITY DEFINER, com search_path vazio, so de authenticated (encontradas ' || v_n::text || ' de 3)';
  END IF;

  -- EF37 As leituras mantêm a P1 (v_custos, pode_ver_custos, as requisições) e acrescentam patrimonio_json uma só vez.
  FOREACH v_f IN ARRAY ARRAY['public.rpc_ativos_listar(uuid,boolean)', 'public.rpc_ativo_ler(uuid,uuid)'] LOOP
    SELECT p.prosrc::text INTO v_def FROM pg_proc p WHERE p.oid = v_f::regprocedure AND p.prosecdef;
    IF v_def IS NULL
       OR (length(v_def) - length(replace(v_def, 'patrimonio_json', ''))) / length('patrimonio_json') <> 1
       OR (length(v_def) - length(replace(v_def, 'maquina_json', ''))) / length('maquina_json') <> 1
       OR (length(v_def) - length(replace(v_def, 'ativos_json_visivel', ''))) / length('ativos_json_visivel') <> 1
       OR position('v_custos' IN v_def) = 0 OR position('''pode_ver_custos'', v_custos' IN v_def) = 0 THEN
      RAISE EXCEPTION USING MESSAGE = 'EF37: uma leitura de ativos nao ficou como esperado: ' || v_f;
    END IF;
  END LOOP;
  SELECT p.prosrc::text INTO v_def FROM pg_proc p WHERE p.oid = 'public.rpc_ativo_ler(uuid,uuid)'::regprocedure;
  IF position('''nota'', CASE WHEN v_edit THEN z.nota END' IN v_def) = 0 OR position('ev.nota' IN v_def) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'EF37: rpc_ativo_ler nao devolve a nota dos eventos';
  END IF;
  -- O criar e o alterar mantêm ativos.custos.view da P1 uma só vez, e o alterar aplica p_detalhes antes do RETURN cedo.
  FOREACH v_f IN ARRAY ARRAY['rpc_ativo_criar', 'rpc_ativo_alterar'] LOOP
    SELECT p.prosrc::text INTO v_def FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname::text = v_f;
    IF (length(v_def) - length(replace(v_def, 'ativos.custos.view', ''))) / length('ativos.custos.view') <> 1
       OR position('patrimonio_detalhes_aplicar' IN v_def) = 0
       OR position('patrimonio_detalhes_aplicar' IN v_def) > position('RETURN jsonb_build_object' IN v_def) AND v_f = 'rpc_ativo_criar' THEN
      RAISE EXCEPTION USING MESSAGE = 'EF37: ' || v_f || ' nao ficou como esperado';
    END IF;
  END LOOP;
  SELECT p.prosrc::text INTO v_def FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname::text = 'rpc_ativo_alterar';
  IF position('patrimonio_detalhes_aplicar' IN v_def) > position('''alterado'', false' IN v_def) THEN
    RAISE EXCEPTION USING MESSAGE = 'EF37: rpc_ativo_alterar aplica p_detalhes depois do RETURN cedo';
  END IF;

  -- EF38 patrimonio_json numa linha construída: a modalidade efetiva (renting no alugado, compra no comprado, a guardada se existe) e a situação.
  v_reg := jsonb_populate_record(NULL::public.ativo, jsonb_build_object('forma_aquisicao', 'alugado', 'situacao', 'em_reparacao'));
  v_json := public.patrimonio_json(v_reg);
  IF v_json ->> 'modalidade' IS DISTINCT FROM 'renting' OR v_json ->> 'situacao' IS DISTINCT FROM 'em_reparacao' THEN
    RAISE EXCEPTION USING MESSAGE = 'EF38: patrimonio_json do alugado: ' || v_json::text;
  END IF;
  v_reg := jsonb_populate_record(NULL::public.ativo, jsonb_build_object('forma_aquisicao', 'comprado', 'situacao', 'em_uso'));
  IF public.patrimonio_json(v_reg) ->> 'modalidade' IS DISTINCT FROM 'compra' THEN
    RAISE EXCEPTION USING MESSAGE = 'EF38: patrimonio_json do comprado nao diz compra';
  END IF;
  v_reg := jsonb_populate_record(NULL::public.ativo, jsonb_build_object('forma_aquisicao', 'comprado', 'modalidade', 'oferta', 'situacao', 'em_uso'));
  IF public.patrimonio_json(v_reg) ->> 'modalidade' IS DISTINCT FROM 'oferta' THEN
    RAISE EXCEPTION USING MESSAGE = 'EF38: patrimonio_json nao respeita a modalidade guardada';
  END IF;

  -- EF39 ativos_validar a CORRER (sem escrever nada): o zero só passa com a modalidade na sessão; sem ela é ATV08 e ATV20, como o RH e o catálogo
  -- esperam. A sessão volta a vazio no fim.
  PERFORM set_config('patrimonio.modalidade', 'oferta', true);
  PERFORM public.ativos_validar('00000000-0000-0000-0000-000000000001'::uuid, NULL, 'estrutura', 'Teste', 'mobiliario', NULL, public.ativos_hoje(), 0::numeric, 0::numeric,
                                12, 0::numeric, NULL, NULL, NULL, NULL, NULL, 'manual', NULL, 'comprado', NULL, NULL, NULL);
  PERFORM set_config('patrimonio.modalidade', 'comodato', true);
  PERFORM public.ativos_validar('00000000-0000-0000-0000-000000000001'::uuid, NULL, 'estrutura', 'Teste', 'mobiliario', NULL, NULL, NULL, 0::numeric,
                                NULL, 0::numeric, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'alugado', 0::numeric, public.ativos_hoje(), NULL);
  PERFORM set_config('patrimonio.modalidade', '', true);
  BEGIN
    PERFORM public.ativos_validar('00000000-0000-0000-0000-000000000001'::uuid, NULL, 'estrutura', 'Teste', 'mobiliario', NULL, public.ativos_hoje(), 0::numeric, 0::numeric,
                                  12, 0::numeric, NULL, NULL, NULL, NULL, NULL, 'manual', NULL, 'comprado', NULL, NULL, NULL);
    RAISE EXCEPTION USING MESSAGE = 'EF39: ativos_validar aceitou valor de compra zero sem modalidade';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'ATV08' THEN
      RAISE;
    END IF;
  END;
  BEGIN
    PERFORM public.ativos_validar('00000000-0000-0000-0000-000000000001'::uuid, NULL, 'estrutura', 'Teste', 'mobiliario', NULL, NULL, NULL, 0::numeric,
                                  NULL, 0::numeric, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'alugado', 0::numeric, public.ativos_hoje(), NULL);
    RAISE EXCEPTION USING MESSAGE = 'EF39: ativos_validar aceitou renda zero sem modalidade';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'ATV20' THEN
      RAISE;
    END IF;
  END;
END
$conferir$;

COMMIT;
