-- 20270132850000: P6 do plano dos Ativos (30/11). Os documentos, as fotos e a participação na perda: faturas, contratos, termos, apólices, garantias, fotografias e a
-- participação (perda ou roubo) de um ativo, e as faturas e os contratos de uma licença ou de uma linha. Os ficheiros vivem em dois buckets privados (a quarentena e o
-- final), sem nenhuma política de leitura directa: tudo passa pela Edge Function patrimonio-anexo (ações url, confirmar, remover e ver), que lê a assinatura REAL do ficheiro
-- antes de o promover e só abre um ficheiro por URL assinado de curta duração, depois de a base confirmar a permissão pelo ALVO (ativo, licença ou linha).
--
-- Só base de RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...). Lido no remoto a 30/11: a última migration aplicada é a 20270132700000; P1 a P5 estão aplicadas e as
-- sete permissões que as regras usam já existem (só no Super Admin, decisão do dono): esta migration não cria nem dá permissões. As âncoras abaixo são as dos corpos REAIS
-- (pg_get_functiondef) de patrimonio_ler_extra (P5), rpc_ativo_desativar (P5), rpc_licenca_ler (P4) e rpc_linha_ler (P5).
--
-- !!! ENTRA JUNTO COM O CÓDIGO (supabase/functions/patrimonio-anexo, src/components/ativos, src/hooks/ativos, src/translations/ativosAnexos.ts) !!! -----------------------
--  1. Esta migration deixa o ecrã antigo a funcionar (a chave nova «anexos» é ignorada), mas a perda e o roubo passam a exigir a participação (ATV80): o ecrã antigo mostra o
--     texto do ATV80 como erro genérico e não tem onde a anexar. Publicar o ecrã novo (DesativarAtivoDialog) no mesmo envio.
--  2. A Edge Function patrimonio-anexo tem de estar publicada (supabase functions deploy patrimonio-anexo) ANTES de se usar o ecrã: sem ela o envio e a abertura de ficheiros
--     dizem «não foi possível» e nada se perde. Ordem: db push, deploy da Edge Function, ecrã.
--  3. Os buckets nascem aqui: o conferir falha se já existirem ou se ficarem públicos.
--
-- O QUE FAZ
--  1. Dois buckets privados (patrimonio-documentos-quarantine e patrimonio-documentos, 15 MB, só pdf, jpeg, png e webp) e uma política RESTRICTIVE em storage.objects que
--     os fecha a anon e authenticated em todos os comandos (uma política permissiva, presente ou futura, nunca os reabre). A escrita na quarentena é por URL assinado
--     emitido com a chave de serviço, e a leitura também.
--  2. A tabela patrimonio_anexo (RLS ligada e FORCE, nenhuma política, NENHUM GRANT: o pg_default_acl dá ALL a anon, authenticated e service_role a toda a tabela nova, por
--     isso o REVOKE é explícito): um só alvo por linha (ativo, licença ou linha, chaves compostas com a organização), nove tipos, quatro formatos, no máximo 15 MB, o hash
--     SHA-256 e o estado (na quarentena ou confirmado). Uma linha nunca se apaga: apagado_em e apagado_por.
--  3. Cinco funções internas sem EXECUTE para ninguém de fora: patrimonio_anexos_json (a lista, sem URL, caminho nem hash, SEM faturas nem contratos a quem não vê custos e SEM o termo nem a
--     participação a quem não vê a pessoa, com a regra de rpc_ativo_ler),
--     patrimonio_anexo_org_do_alvo (a organização lê-se da linha do alvo, nunca do pedido), patrimonio_anexo_autorizar (a permissão por alvo; abrir o termo ou a participação exige hr.pessoas.retribuicao.view), patrimonio_tem_participacao (há uma
--     participação válida: confirmada, não apagada e promovida depois da última reativação) e patrimonio_ativo_desativado (a base recusa anexar e remover num ativo desativado,
--     salvo anexar o auto de abate).
--  4. Seis RPC só do service_role (a Edge Function chama-as com o auth uid de quem pediu): reservar, contexto, promover, descartar, remover e ver. Todas voltam a autorizar pelo
--     alvo da linha: ver exige a permissão de ver do alvo, escrever a de editar (ativos.edit, ativos.licencas.edit ou ativos.linhas.edit) e a fatura e o contrato exigem ainda
--     ativos.custos.view. Só quem reservou confirma, promove ou descarta a sua reserva.
--  5. Quatro substituições exactas no corpo real, cada âncora UMA só vez (senão a migration pára): patrimonio_ler_extra, rpc_licenca_ler e rpc_linha_ler ganham a chave
--     «anexos» (a lista, sem URL); rpc_ativo_desativar pede, com o motivo «perdido», uma participação válida (ATV80: confirmada, não apagada e promovida depois da última reativação do ativo), depois das recusas por atribuição
--     (ATV17) e por data (ATV29). O abate e a venda não exigem nada, e o auto de abate nunca se exige.
--
-- Códigos novos: ATV79 anexo inválido (tipo, formato, tamanho, nome ou caminho que não servem), ATV80 «Para registar a perda ou o roubo anexe primeiro a participação.»
-- Não mexe: rpc_ativo_criar, rpc_ativo_alterar, rpc_hr_vinculo_terminar, a saída do colaborador, as requisições, a Frota, os alertas, as permissões, patrimonio_eventos.
-- Limites conhecidos: não há (ainda) limpeza diária dos objectos órfãos; cada linha guarda o caminho da quarentena (caminho_quarentena) para essa limpeza os encontrar.
-- COMO SE REVERTE: sem ficheiro de reversão nesta pasta, de propósito (estar na pasta é ser aplicada).

BEGIN;
SET LOCAL lock_timeout = '5s';

-- ------------------------------------------------------------------------------------------------ guardas iniciais
DO $guardas$
DECLARE
  v_n   integer;
  v_src text;
BEGIN
  -- AN01 A tabela, as funções, a política e os buckets ainda não existem.
  IF to_regclass('public.patrimonio_anexo') IS NOT NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'AN01: ja existe patrimonio_anexo';
  END IF;
  SELECT count(*) INTO v_n FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.proname::text IN ('patrimonio_anexos_json', 'patrimonio_anexo_org_do_alvo', 'patrimonio_anexo_autorizar', 'patrimonio_tem_participacao', 'patrimonio_ativo_desativado', 'rpc_patrimonio_anexo_reservar', 'rpc_patrimonio_anexo_contexto',
                             'rpc_patrimonio_anexo_promover', 'rpc_patrimonio_anexo_descartar', 'rpc_patrimonio_anexo_remover', 'rpc_patrimonio_anexo_ver');
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'AN01: ja existem funcoes desta migration: ' || v_n::text;
  END IF;
  SELECT count(*) INTO v_n FROM storage.buckets b WHERE b.id IN ('patrimonio-documentos', 'patrimonio-documentos-quarantine');
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'AN01: ja existem buckets do patrimonio: ' || v_n::text;
  END IF;
  SELECT count(*) INTO v_n FROM pg_policies pp WHERE pp.schemaname::text = 'storage' AND pp.tablename::text = 'objects' AND pp.policyname::text = 'patrimonio_documentos_fechados';
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'AN01: ja existe a politica patrimonio_documentos_fechados';
  END IF;
  -- AN02 As dependências existem: as quatro funções que se substituem e a permissão por utilizador.
  IF to_regprocedure('public.patrimonio_ler_extra(public.ativo, boolean, boolean, boolean)') IS NULL
     OR to_regprocedure('public.rpc_ativo_desativar(uuid, uuid, date, text, text)') IS NULL
     OR to_regprocedure('public.rpc_licenca_ler(uuid, uuid)') IS NULL
     OR to_regprocedure('public.rpc_linha_ler(uuid, uuid)') IS NULL
     OR to_regprocedure('public.has_anew_permission_in_org(uuid, text, uuid)') IS NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'AN02: falta uma funcao de que esta migration depende (P1 a P5)';
  END IF;
  -- AN03 As oito permissões que as regras usam já existem: as sete dos ativos e hr.pessoas.retribuicao.view, a que rpc_ativo_ler usa para mostrar a pessoa (nenhuma se cria aqui).
  SELECT count(*) INTO v_n FROM public.anew_permissions p
   WHERE p.code IN ('ativos.view', 'ativos.edit', 'ativos.custos.view', 'ativos.licencas.view', 'ativos.licencas.edit', 'ativos.linhas.view', 'ativos.linhas.edit', 'hr.pessoas.retribuicao.view');
  IF v_n <> 8 THEN
    RAISE EXCEPTION USING MESSAGE = 'AN03: faltam permissoes dos ativos, das licencas ou das linhas ou a do RH: ' || v_n::text || ' de 8';
  END IF;
  -- AN04 As chaves únicas (id, organization_id) em que as chaves estrangeiras compostas assentam, e as tabelas ligadas.
  SELECT count(*) INTO v_n FROM pg_constraint k
   WHERE (k.conrelid = 'public.ativo'::regclass AND k.conname::text = 'ativo_id_org_key')
      OR (k.conrelid = 'public.licenca'::regclass AND k.conname::text = 'licenca_id_org_key')
      OR (k.conrelid = 'public.linha_comunicacao'::regclass AND k.conname::text = 'linha_comunicacao_id_org_key');
  IF v_n <> 3 THEN
    RAISE EXCEPTION USING MESSAGE = 'AN04: faltam ativo_id_org_key, licenca_id_org_key ou linha_comunicacao_id_org_key: ' || v_n::text || ' de 3';
  END IF;
  IF to_regclass('public.anew_users') IS NULL OR to_regclass('public.anew_organizations') IS NULL OR to_regclass('public.ativo_eventos') IS NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'AN04: falta uma tabela de que os anexos dependem';
  END IF;
  -- AN05 Cada âncora existe UMA só vez no corpo real e as funções ainda não falam de anexos.
  SELECT p.prosrc::text INTO v_src FROM pg_proc p WHERE p.oid = 'public.patrimonio_ler_extra(public.ativo, boolean, boolean, boolean)'::regprocedure;
  IF position('patrimonio_anexo' IN v_src) > 0
     OR (length(v_src) - length(replace(v_src, $a$FROM (SELECT public.patrimonio_pode(r.organization_id, 'suppliers.view')$a$, ''))) / length($a$FROM (SELECT public.patrimonio_pode(r.organization_id, 'suppliers.view')$a$) <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'AN05: patrimonio_ler_extra nao esta como a P5 a deixou';
  END IF;
  SELECT p.prosrc::text INTO v_src FROM pg_proc p WHERE p.oid = 'public.rpc_ativo_desativar(uuid, uuid, date, text, text)'::regprocedure;
  IF position('patrimonio_anexo' IN v_src) > 0 OR position('ATV80' IN v_src) > 0 OR position('ATV17' IN v_src) = 0 OR position('ATV29' IN v_src) = 0
     OR (length(v_src) - length(replace(v_src, 'UPDATE public.ativo a', ''))) / length('UPDATE public.ativo a') <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'AN05: rpc_ativo_desativar nao esta como a P5 a deixou';
  END IF;
  SELECT p.prosrc::text INTO v_src FROM pg_proc p WHERE p.oid = 'public.rpc_licenca_ler(uuid, uuid)'::regprocedure;
  IF position('patrimonio_anexo' IN v_src) > 0
     OR (length(v_src) - length(replace(v_src, $a$'pode_ver_nomes', v_nomes, 'pode_ver_fornecedores', v_forn$a$, ''))) / length($a$'pode_ver_nomes', v_nomes, 'pode_ver_fornecedores', v_forn$a$) <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'AN05: rpc_licenca_ler nao esta como a P4 a deixou';
  END IF;
  SELECT p.prosrc::text INTO v_src FROM pg_proc p WHERE p.oid = 'public.rpc_linha_ler(uuid, uuid)'::regprocedure;
  IF position('patrimonio_anexo' IN v_src) > 0
     OR (length(v_src) - length(replace(v_src, $a$'pode_ver_nomes', v_nomes, 'pode_ver_aparelhos', v_ativ$a$, ''))) / length($a$'pode_ver_nomes', v_nomes, 'pode_ver_aparelhos', v_ativ$a$) <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'AN05: rpc_linha_ler nao esta como a P5 a deixou';
  END IF;
END
$guardas$;

-- ------------------------------------------------------------------------------------------------ 1. os buckets
-- Privados, 15 MB e só pdf, jpeg, png e webp. A escrita na quarentena e a leitura do final são por URL assinado emitido pela Edge Function.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
  ('patrimonio-documentos-quarantine', 'patrimonio-documentos-quarantine', false, 15728640, ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']),
  ('patrimonio-documentos', 'patrimonio-documentos', false, 15728640, ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);

-- Nenhuma política permissiva abre estes buckets, e uma RESTRICTIVE garante que nenhuma futura (nem criada no painel) os reabre a anon ou authenticated. Os URL assinados são
-- gerados com a chave de serviço, que ignora a RLS, por isso não são afectados.
CREATE POLICY "patrimonio_documentos_fechados"
  ON storage.objects
  AS RESTRICTIVE
  FOR ALL
  TO anon, authenticated
  USING (bucket_id NOT IN ('patrimonio-documentos', 'patrimonio-documentos-quarantine'))
  WITH CHECK (bucket_id NOT IN ('patrimonio-documentos', 'patrimonio-documentos-quarantine'));

COMMENT ON POLICY "patrimonio_documentos_fechados" ON storage.objects IS 'Fecha os buckets patrimonio-documentos e patrimonio-documentos-quarantine a anon e authenticated em todos os comandos (RESTRICTIVE: nenhuma política permissiva os reabre). A escrita e a leitura são por URL assinado da Edge Function patrimonio-anexo. Desde 20270132850000.';

-- ------------------------------------------------------------------------------------------------ 2. a tabela
CREATE TABLE public.patrimonio_anexo (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id    uuid NOT NULL,
  ativo_id           uuid,
  licenca_id         uuid,
  linha_id           uuid,
  tipo               text NOT NULL,
  bucket             text NOT NULL,
  caminho            text NOT NULL,
  caminho_quarentena text NOT NULL,
  nome_original      text NOT NULL,
  mime               text NOT NULL,
  tamanho            bigint NOT NULL,
  hash_sha256        text,
  quarentena         boolean NOT NULL DEFAULT true,
  promovido_em       timestamptz,
  apagado_em         timestamptz,
  apagado_por        uuid,
  created_at         timestamptz NOT NULL DEFAULT now(),
  created_by         uuid,
  CONSTRAINT patrimonio_anexo_organization_fkey FOREIGN KEY (organization_id) REFERENCES public.anew_organizations(id) ON DELETE RESTRICT,
  CONSTRAINT patrimonio_anexo_ativo_fkey FOREIGN KEY (ativo_id, organization_id) REFERENCES public.ativo(id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT patrimonio_anexo_licenca_fkey FOREIGN KEY (licenca_id, organization_id) REFERENCES public.licenca(id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT patrimonio_anexo_linha_fkey FOREIGN KEY (linha_id, organization_id) REFERENCES public.linha_comunicacao(id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT patrimonio_anexo_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.anew_users(id) ON DELETE SET NULL,
  CONSTRAINT patrimonio_anexo_apagado_por_fkey FOREIGN KEY (apagado_por) REFERENCES public.anew_users(id) ON DELETE SET NULL,
  -- Um só alvo por linha: um ativo, uma licença ou uma linha.
  CONSTRAINT patrimonio_anexo_um_alvo CHECK (num_nonnulls(ativo_id, licenca_id, linha_id) = 1),
  CONSTRAINT patrimonio_anexo_tipo CHECK (tipo IN ('fatura', 'contrato', 'termo', 'apolice', 'participacao', 'auto_abate', 'garantia', 'foto', 'outro')),
  -- A participação, o termo, a apólice, o auto de abate, a garantia e a foto só existem num ativo; uma licença ou uma linha só tem fatura, contrato e outro.
  CONSTRAINT patrimonio_anexo_tipo_alvo CHECK (ativo_id IS NOT NULL OR tipo IN ('fatura', 'contrato', 'outro')),
  CONSTRAINT patrimonio_anexo_mime CHECK (mime IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')),
  CONSTRAINT patrimonio_anexo_tamanho CHECK (tamanho > 0 AND tamanho <= 15728640),
  CONSTRAINT patrimonio_anexo_nome CHECK (nome_original = btrim(nome_original) AND length(nome_original) BETWEEN 1 AND 200 AND nome_original !~ '[[:cntrl:]]'),
  -- O objecto é sempre da organização da linha: o caminho começa pelo organization_id, e o bucket diz se está na quarentena ou no final.
  CONSTRAINT patrimonio_anexo_caminho CHECK (caminho ~ ('^' || organization_id::text || '/(ativo|licenca|linha)/[0-9a-f-]{36}/[0-9a-f-]{36}\.(bin|pdf|jpg|jpeg|png|webp)$')),
  CONSTRAINT patrimonio_anexo_caminho_quarentena CHECK (caminho_quarentena ~ ('^' || organization_id::text || '/(ativo|licenca|linha)/[0-9a-f-]{36}/[0-9a-f-]{36}\.bin$')),
  CONSTRAINT patrimonio_anexo_bucket CHECK ((quarentena AND bucket = 'patrimonio-documentos-quarantine') OR (NOT quarentena AND bucket = 'patrimonio-documentos')),
  CONSTRAINT patrimonio_anexo_hash CHECK (hash_sha256 IS NULL OR hash_sha256 ~ '^[0-9a-f]{64}$'),
  -- Só se promove com hash, e uma linha na quarentena nunca tem data de promoção.
  CONSTRAINT patrimonio_anexo_promovido_tem_hash CHECK (quarentena OR hash_sha256 IS NOT NULL),
  CONSTRAINT patrimonio_anexo_promocao CHECK (quarentena = (promovido_em IS NULL)),
  CONSTRAINT patrimonio_anexo_apagado CHECK (apagado_por IS NULL OR apagado_em IS NOT NULL),
  CONSTRAINT patrimonio_anexo_caminho_key UNIQUE (bucket, caminho)
);
CREATE INDEX idx_patrimonio_anexo_ativo ON public.patrimonio_anexo (organization_id, ativo_id, tipo) WHERE apagado_em IS NULL;
CREATE INDEX idx_patrimonio_anexo_licenca ON public.patrimonio_anexo (organization_id, licenca_id) WHERE licenca_id IS NOT NULL AND apagado_em IS NULL;
CREATE INDEX idx_patrimonio_anexo_linha ON public.patrimonio_anexo (organization_id, linha_id) WHERE linha_id IS NOT NULL AND apagado_em IS NULL;
CREATE INDEX idx_patrimonio_anexo_created_by ON public.patrimonio_anexo (created_by) WHERE created_by IS NOT NULL;
CREATE INDEX idx_patrimonio_anexo_apagado_por ON public.patrimonio_anexo (apagado_por) WHERE apagado_por IS NOT NULL;

ALTER TABLE public.patrimonio_anexo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.patrimonio_anexo FORCE ROW LEVEL SECURITY;

-- Direitos: o pg_default_acl dá ALL a anon, authenticated e service_role a toda a tabela nova. Nada disto se lê nem escreve de fora: só as RPC (dono da tabela).
REVOKE ALL ON TABLE public.patrimonio_anexo FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON TABLE public.patrimonio_anexo IS 'Documentos e fotos de um ativo, de uma licença ou de uma linha de comunicações: um só alvo por linha, nove tipos, pdf, jpeg, png ou webp até 15 MB. Os ficheiros vivem nos buckets privados patrimonio-documentos-quarantine (reservado) e patrimonio-documentos (confirmado pela Edge Function patrimonio-anexo, que lê a assinatura real). Uma linha nunca se apaga: apagado_em e apagado_por. RLS FORCE, sem políticas e sem grants: só as rpc_patrimonio_anexo_* e a lista de patrimonio_anexos_json. Desde 20270132850000.';
COMMENT ON COLUMN public.patrimonio_anexo.caminho_quarentena IS 'O caminho do objecto na quarentena, guardado mesmo depois de promovido, para a limpeza o encontrar se a remoção falhar. Nunca sai para o ecrã. Desde 20270132850000.';
COMMENT ON COLUMN public.patrimonio_anexo.quarentena IS 'Verdadeiro até a Edge Function confirmar a assinatura real e copiar para o bucket final. Só os confirmados e não apagados contam (lista, ATV80, abrir). Desde 20270132850000.';

-- ------------------------------------------------------------------------------------------------ 3. as funções internas
-- A lista de anexos de um alvo, sem URL, caminho, bucket nem hash. A fatura e o contrato só saem com p_custos (ativos.custos.view); o termo e a participação, que identificam a pessoa
-- a quem o ativo estava entregue, só com p_rh (hr.pessoas.retribuicao.view, a permissão com que rpc_ativo_ler mostra essa pessoa). Só os confirmados e não apagados.
CREATE FUNCTION public.patrimonio_anexos_json(p_org uuid, p_alvo text, p_id uuid, p_custos boolean, p_rh boolean)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'tipo', x.tipo, 'nome_original', x.nome_original, 'mime', x.mime, 'tamanho', x.tamanho, 'created_at', x.created_at)
                           ORDER BY x.created_at DESC, x.id), '[]'::jsonb)
    FROM (SELECT a.id, a.tipo, a.nome_original, a.mime, a.tamanho, a.created_at
            FROM public.patrimonio_anexo a
           WHERE a.organization_id = p_org AND NOT a.quarentena AND a.apagado_em IS NULL
             AND ((p_alvo = 'ativo' AND a.ativo_id = p_id) OR (p_alvo = 'licenca' AND a.licenca_id = p_id) OR (p_alvo = 'linha' AND a.linha_id = p_id))
             AND (coalesce(p_custos, false) OR a.tipo NOT IN ('fatura', 'contrato'))
             AND (coalesce(p_rh, false) OR a.tipo NOT IN ('termo', 'participacao'))
           ORDER BY a.created_at DESC, a.id
           LIMIT 100) x
$$;

-- A organização do alvo, lida da própria linha do alvo (chave primária): nunca vem do pedido. NULL se o alvo não existe.
CREATE FUNCTION public.patrimonio_anexo_org_do_alvo(p_alvo text, p_id uuid)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE p_alvo
           WHEN 'ativo' THEN (SELECT a.organization_id FROM public.ativo a WHERE a.id = p_id)
           WHEN 'licenca' THEN (SELECT l.organization_id FROM public.licenca l WHERE l.id = p_id)
           WHEN 'linha' THEN (SELECT n.organization_id FROM public.linha_comunicacao n WHERE n.id = p_id)
         END
$$;

-- Há uma participação VÁLIDA do ativo? Confirmada, não apagada e promovida depois do último evento «reativado» (uma participação de uma perda anterior, de antes de o ativo ter sido
-- reativado, não serve a uma segunda perda). É a regra do ATV80 e a da chave «tem_participacao» da leitura do ativo, que não identifica ninguém e de que o ecrã precisa mesmo sem RH.
CREATE FUNCTION public.patrimonio_tem_participacao(p_org uuid, p_ativo uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.patrimonio_anexo x
     WHERE x.organization_id = p_org AND x.ativo_id = p_ativo AND x.tipo = 'participacao' AND NOT x.quarentena AND x.apagado_em IS NULL
       AND x.promovido_em > coalesce((SELECT max(ev.em) FROM public.ativo_eventos ev
                                       WHERE ev.organization_id = p_org AND ev.ativo_id = p_ativo AND ev.tipo = 'reativado'), '-infinity'::timestamptz))
$$;

-- O ativo está desativado? Serve às guardas de anexar e remover (a base recusa, e não só o ecrã).
CREATE FUNCTION public.patrimonio_ativo_desativado(p_org uuid, p_ativo uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SET search_path = ''
AS $$
  SELECT EXISTS (SELECT 1 FROM public.ativo a WHERE a.id = p_ativo AND a.organization_id = p_org AND a.estado = 'desativado')
$$;

-- A permissão por alvo, para um utilizador dado (a Edge Function chama com a chave de serviço, em que auth.uid() é nulo). Devolve NULL se pode; senão o código:
-- «alvo_nao_encontrado» (não vê o alvo: igual a um alvo que não existe) ou «sem_permissao». Ver exige a permissão de ver do alvo; escrever a de editar; e a fatura e o
-- contrato exigem ainda ativos.custos.view.
CREATE FUNCTION public.patrimonio_anexo_autorizar(p_uid uuid, p_org uuid, p_alvo text, p_modo text, p_tipo text)
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ver      text;
  v_edit     text;
  v_pode_ver boolean;
BEGIN
  v_ver := CASE p_alvo WHEN 'ativo' THEN 'ativos.view' WHEN 'licenca' THEN 'ativos.licencas.view' WHEN 'linha' THEN 'ativos.linhas.view' END;
  v_edit := CASE p_alvo WHEN 'ativo' THEN 'ativos.edit' WHEN 'licenca' THEN 'ativos.licencas.edit' WHEN 'linha' THEN 'ativos.linhas.edit' END;
  IF p_uid IS NULL OR p_org IS NULL OR v_ver IS NULL THEN
    RETURN 'alvo_nao_encontrado';
  END IF;
  v_pode_ver := coalesce(public.has_anew_permission_in_org(p_uid, v_ver, p_org), false);
  IF p_modo = 'escrever' THEN
    IF NOT coalesce(public.has_anew_permission_in_org(p_uid, v_edit, p_org), false) THEN
      RETURN CASE WHEN v_pode_ver THEN 'sem_permissao' ELSE 'alvo_nao_encontrado' END;
    END IF;
  ELSIF NOT v_pode_ver THEN
    RETURN 'alvo_nao_encontrado';
  END IF;
  IF p_tipo IN ('fatura', 'contrato') AND NOT coalesce(public.has_anew_permission_in_org(p_uid, 'ativos.custos.view', p_org), false) THEN
    RETURN 'sem_permissao';
  END IF;
  -- O termo de responsabilidade e a participação identificam a pessoa a quem o ativo estava entregue: abrem-se com a mesma permissão com que rpc_ativo_ler mostra essa pessoa
  -- (hr.pessoas.retribuicao.view). Sem ela é como se não existissem (a lista também os esconde).
  IF p_modo = 'ver' AND p_tipo IN ('termo', 'participacao') AND NOT coalesce(public.has_anew_permission_in_org(p_uid, 'hr.pessoas.retribuicao.view', p_org), false) THEN
    RETURN 'alvo_nao_encontrado';
  END IF;
  RETURN NULL;
END
$$;

REVOKE ALL ON FUNCTION public.patrimonio_anexos_json(uuid, text, uuid, boolean, boolean) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_tem_participacao(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_ativo_desativado(uuid, uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_anexo_org_do_alvo(text, uuid) FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.patrimonio_anexo_autorizar(uuid, uuid, text, text, text) FROM PUBLIC, anon, authenticated, service_role;

COMMENT ON FUNCTION public.patrimonio_tem_participacao(uuid, uuid) IS 'INTERNA, sem EXECUTE para ninguém de fora: há uma participação confirmada, não apagada e promovida depois da última reativação do ativo? É a regra do ATV80. Desde 20270132850000.';
COMMENT ON FUNCTION public.patrimonio_ativo_desativado(uuid, uuid) IS 'INTERNA, sem EXECUTE para ninguém de fora: o ativo está desativado? Serve às guardas de anexar e remover. Desde 20270132850000.';
COMMENT ON FUNCTION public.patrimonio_anexos_json(uuid, text, uuid, boolean, boolean) IS 'INTERNA, sem EXECUTE para ninguém de fora: os anexos confirmados de um alvo (ativo, licença ou linha), sem URL, caminho nem hash, sem fatura nem contrato se p_custos for falso e sem termo nem participação se p_rh for falso. Desde 20270132850000.';
COMMENT ON FUNCTION public.patrimonio_anexo_org_do_alvo(text, uuid) IS 'INTERNA, sem EXECUTE para ninguém de fora: a organização de um alvo, lida da própria linha pela chave primária. NULL se não existe. Desde 20270132850000.';
COMMENT ON FUNCTION public.patrimonio_anexo_autorizar(uuid, uuid, text, text, text) IS 'INTERNA, sem EXECUTE para ninguém de fora: pode este utilizador ver ou escrever anexos deste alvo? NULL se sim; alvo_nao_encontrado se nem vê o alvo; sem_permissao se falta a permissão de editar ou, na fatura e no contrato, ativos.custos.view. Desde 20270132850000.';

-- ------------------------------------------------------------------------------------------------ 4. as seis RPC só de service_role
-- Reserva um lugar na quarentena. O pedido inválido sobe ATV79; o resto responde em jsonb ({erro}) para a Edge Function traduzir. O tecto é de 60 anexos por alvo (as
-- reservas por confirmar há mais de 3 horas não contam).
CREATE FUNCTION public.rpc_patrimonio_anexo_reservar(p_auth_uid uuid, p_alvo text, p_alvo_id uuid, p_tipo text, p_nome_original text, p_tamanho bigint, p_mime text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_org     uuid;
  v_erro    text;
  v_anew    uuid;
  v_id      uuid := gen_random_uuid();
  v_nome    text := btrim(p_nome_original);
  v_mime    text := lower(btrim(p_mime));
  v_caminho text;
  v_n       integer;
BEGIN
  IF p_alvo IS NULL OR p_alvo NOT IN ('ativo', 'licenca', 'linha') OR p_alvo_id IS NULL
     OR p_tipo IS NULL OR p_tipo NOT IN ('fatura', 'contrato', 'termo', 'apolice', 'participacao', 'auto_abate', 'garantia', 'foto', 'outro')
     OR (p_alvo <> 'ativo' AND p_tipo NOT IN ('fatura', 'contrato', 'outro'))
     OR v_nome IS NULL OR v_nome = '' OR length(v_nome) > 200 OR v_nome ~ '[[:cntrl:]]'
     OR v_mime IS NULL OR v_mime NOT IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')
     OR p_tamanho IS NULL OR p_tamanho <= 0 OR p_tamanho > 15728640 THEN
    RAISE EXCEPTION 'ATV79' USING ERRCODE = 'P0001',
      DETAIL = 'O anexo não é válido: o tipo, o formato (PDF, JPG, PNG ou WebP), o tamanho (até 15 MB) ou o nome não servem para este registo.';
  END IF;
  v_org := public.patrimonio_anexo_org_do_alvo(p_alvo, p_alvo_id);
  IF v_org IS NULL THEN
    RETURN jsonb_build_object('erro', 'alvo_nao_encontrado');
  END IF;
  v_erro := public.patrimonio_anexo_autorizar(p_auth_uid, v_org, p_alvo, 'escrever', p_tipo);
  IF v_erro IS NOT NULL THEN
    RETURN jsonb_build_object('erro', v_erro);
  END IF;
  SELECT au.id INTO v_anew FROM public.anew_users au WHERE au.auth_user_id = p_auth_uid AND au.deleted_at IS NULL LIMIT 1;
  IF v_anew IS NULL THEN
    RETURN jsonb_build_object('erro', 'sem_permissao');
  END IF;
  -- Num ativo desativado só se anexa o auto de abate: o resto é a história do ativo e já não se mexe (a guarda do ecrã não chega, a Edge Function chama-se directamente).
  IF p_alvo = 'ativo' AND p_tipo <> 'auto_abate' AND public.patrimonio_ativo_desativado(v_org, p_alvo_id) THEN
    RETURN jsonb_build_object('erro', 'anexo_ativo_desativado');
  END IF;
  -- Reservas em simultâneo no mesmo alvo contam uma de cada vez (senão passavam o tecto): o lock vale até ao fim da transação.
  PERFORM pg_advisory_xact_lock(hashtextextended('patrimonio_anexo:' || p_alvo_id::text, 0));
  SELECT count(*) INTO v_n FROM public.patrimonio_anexo a
   WHERE a.organization_id = v_org AND a.apagado_em IS NULL
     AND ((p_alvo = 'ativo' AND a.ativo_id = p_alvo_id) OR (p_alvo = 'licenca' AND a.licenca_id = p_alvo_id) OR (p_alvo = 'linha' AND a.linha_id = p_alvo_id))
     AND (NOT a.quarentena OR a.created_at > now() - interval '3 hours');
  IF v_n >= 60 THEN
    RETURN jsonb_build_object('erro', 'anexo_limite_alvo');
  END IF;
  v_caminho := v_org::text || '/' || p_alvo || '/' || p_alvo_id::text || '/' || v_id::text || '.bin';
  INSERT INTO public.patrimonio_anexo (id, organization_id, ativo_id, licenca_id, linha_id, tipo, bucket, caminho, caminho_quarentena, nome_original, mime, tamanho, quarentena, created_by)
  VALUES (v_id, v_org,
          CASE WHEN p_alvo = 'ativo' THEN p_alvo_id END, CASE WHEN p_alvo = 'licenca' THEN p_alvo_id END, CASE WHEN p_alvo = 'linha' THEN p_alvo_id END,
          p_tipo, 'patrimonio-documentos-quarantine', v_caminho, v_caminho, v_nome, v_mime, p_tamanho, true, v_anew);
  RETURN jsonb_build_object('anexo_id', v_id, 'caminho', v_caminho);
END
$$;

-- O que a Edge Function precisa para confirmar: o tipo, o caminho da quarentena e a organização e o alvo (para o caminho final). Só quem reservou, e só enquanto está na quarentena.
CREATE FUNCTION public.rpc_patrimonio_anexo_contexto(p_auth_uid uuid, p_anexo_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_a    public.patrimonio_anexo;
  v_anew uuid;
  v_erro text;
  v_alvo text;
BEGIN
  SELECT * INTO v_a FROM public.patrimonio_anexo a WHERE a.id = p_anexo_id;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('erro', 'anexo_nao_encontrado');
  END IF;
  v_alvo := CASE WHEN v_a.ativo_id IS NOT NULL THEN 'ativo' WHEN v_a.licenca_id IS NOT NULL THEN 'licenca' ELSE 'linha' END;
  v_erro := public.patrimonio_anexo_autorizar(p_auth_uid, v_a.organization_id, v_alvo, 'escrever', v_a.tipo);
  IF v_erro IS NOT NULL THEN
    RETURN jsonb_build_object('erro', CASE v_erro WHEN 'alvo_nao_encontrado' THEN 'anexo_nao_encontrado' ELSE v_erro END);
  END IF;
  SELECT au.id INTO v_anew FROM public.anew_users au WHERE au.auth_user_id = p_auth_uid AND au.deleted_at IS NULL LIMIT 1;
  IF v_anew IS NULL OR v_a.created_by IS DISTINCT FROM v_anew THEN
    RETURN jsonb_build_object('erro', 'anexo_nao_encontrado');
  END IF;
  IF NOT v_a.quarentena OR v_a.apagado_em IS NOT NULL THEN
    RETURN jsonb_build_object('erro', 'anexo_estado_invalido');
  END IF;
  IF v_a.ativo_id IS NOT NULL AND v_a.tipo <> 'auto_abate' AND public.patrimonio_ativo_desativado(v_a.organization_id, v_a.ativo_id) THEN
    RETURN jsonb_build_object('erro', 'anexo_ativo_desativado');
  END IF;
  RETURN jsonb_build_object('tipo', v_a.tipo, 'caminho', v_a.caminho_quarentena, 'organization_id', v_a.organization_id, 'alvo', v_alvo,
                            'alvo_id', coalesce(v_a.ativo_id, v_a.licenca_id, v_a.linha_id));
END
$$;

-- Promove a reserva a ficheiro confirmado: o objecto final já existe (a Edge Function copia ANTES de chamar). O caminho final tem de ser o desta linha.
CREATE FUNCTION public.rpc_patrimonio_anexo_promover(p_auth_uid uuid, p_anexo_id uuid, p_caminho_final text, p_mime text, p_tamanho bigint, p_hash text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_a    public.patrimonio_anexo;
  v_anew uuid;
  v_erro text;
  v_alvo text;
BEGIN
  SELECT * INTO v_a FROM public.patrimonio_anexo a WHERE a.id = p_anexo_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('erro', 'anexo_nao_encontrado');
  END IF;
  v_alvo := CASE WHEN v_a.ativo_id IS NOT NULL THEN 'ativo' WHEN v_a.licenca_id IS NOT NULL THEN 'licenca' ELSE 'linha' END;
  v_erro := public.patrimonio_anexo_autorizar(p_auth_uid, v_a.organization_id, v_alvo, 'escrever', v_a.tipo);
  IF v_erro IS NOT NULL THEN
    RETURN jsonb_build_object('erro', CASE v_erro WHEN 'alvo_nao_encontrado' THEN 'anexo_nao_encontrado' ELSE v_erro END);
  END IF;
  SELECT au.id INTO v_anew FROM public.anew_users au WHERE au.auth_user_id = p_auth_uid AND au.deleted_at IS NULL LIMIT 1;
  IF v_anew IS NULL OR v_a.created_by IS DISTINCT FROM v_anew THEN
    RETURN jsonb_build_object('erro', 'anexo_nao_encontrado');
  END IF;
  IF NOT v_a.quarentena OR v_a.apagado_em IS NOT NULL THEN
    RETURN jsonb_build_object('erro', 'anexo_estado_invalido');
  END IF;
  IF v_a.ativo_id IS NOT NULL AND v_a.tipo <> 'auto_abate' AND public.patrimonio_ativo_desativado(v_a.organization_id, v_a.ativo_id) THEN
    RETURN jsonb_build_object('erro', 'anexo_ativo_desativado');
  END IF;
  IF p_mime IS NULL OR p_mime NOT IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')
     OR p_tamanho IS NULL OR p_tamanho <= 0 OR p_tamanho > 15728640
     OR p_hash IS NULL OR p_hash !~ '^[0-9a-f]{64}$'
     OR p_caminho_final IS NULL
     OR p_caminho_final !~ ('^' || v_a.organization_id::text || '/' || v_alvo || '/' || coalesce(v_a.ativo_id, v_a.licenca_id, v_a.linha_id)::text || '/' || v_a.id::text
                            || '\.' || CASE p_mime WHEN 'application/pdf' THEN 'pdf' WHEN 'image/jpeg' THEN '(jpg|jpeg)' WHEN 'image/png' THEN 'png' ELSE 'webp' END || '$') THEN
    RAISE EXCEPTION 'ATV79' USING ERRCODE = 'P0001',
      DETAIL = 'O anexo não é válido: o formato, o tamanho, o hash ou o caminho do ficheiro confirmado não servem.';
  END IF;
  UPDATE public.patrimonio_anexo a
     SET bucket = 'patrimonio-documentos', caminho = p_caminho_final, mime = p_mime, tamanho = p_tamanho, hash_sha256 = p_hash, quarentena = false, promovido_em = now()
   WHERE a.id = v_a.id;
  RETURN jsonb_build_object('anexo', jsonb_build_object('id', v_a.id, 'tipo', v_a.tipo, 'nome_original', v_a.nome_original, 'tamanho', p_tamanho, 'mime', p_mime, 'created_at', v_a.created_at));
END
$$;

-- Descarta uma reserva (upload abandonado, formato inválido ou demasiado grande). Só quem a fez, e só enquanto está na quarentena; repetir é inofensivo.
CREATE FUNCTION public.rpc_patrimonio_anexo_descartar(p_auth_uid uuid, p_anexo_id uuid, p_motivo text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_a    public.patrimonio_anexo;
  v_anew uuid;
BEGIN
  IF p_motivo IS NULL OR p_motivo NOT IN ('upload_abandonado', 'formato_invalido', 'demasiado_grande') THEN
    RAISE EXCEPTION 'ATV79' USING ERRCODE = 'P0001', DETAIL = 'O motivo do descarte não é válido.';
  END IF;
  SELECT * INTO v_a FROM public.patrimonio_anexo a WHERE a.id = p_anexo_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('erro', 'anexo_nao_encontrado');
  END IF;
  SELECT au.id INTO v_anew FROM public.anew_users au WHERE au.auth_user_id = p_auth_uid AND au.deleted_at IS NULL LIMIT 1;
  IF v_anew IS NULL OR v_a.created_by IS DISTINCT FROM v_anew THEN
    RETURN jsonb_build_object('erro', 'anexo_nao_encontrado');
  END IF;
  IF NOT v_a.quarentena THEN
    RETURN jsonb_build_object('erro', 'anexo_estado_invalido');
  END IF;
  IF v_a.apagado_em IS NULL THEN
    UPDATE public.patrimonio_anexo a SET apagado_em = now(), apagado_por = v_anew WHERE a.id = v_a.id;
  END IF;
  RETURN jsonb_build_object('ok', true);
END
$$;

-- Remove um anexo (a linha nunca se apaga: apagado_em e apagado_por) e diz onde estão os objectos para a Edge Function os tirar. Um ficheiro confirmado exige a permissão
-- de editar o alvo (e custos, na fatura e no contrato); uma reserva só a tira quem a fez. Num ativo já desativado nada se remove: a participação e o auto de abate são
-- a prova da perda e o resto é a história do ativo. O ativo fica preso (FOR UPDATE) contra uma desativação em simultâneo, porque o ATV80 lê esta linha.
CREATE FUNCTION public.rpc_patrimonio_anexo_remover(p_auth_uid uuid, p_anexo_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_a    public.patrimonio_anexo;
  v_anew uuid;
  v_erro text;
  v_alvo text;
BEGIN
  SELECT * INTO v_a FROM public.patrimonio_anexo a WHERE a.id = p_anexo_id FOR UPDATE;
  IF NOT FOUND OR v_a.apagado_em IS NOT NULL THEN
    RETURN jsonb_build_object('erro', 'anexo_nao_encontrado');
  END IF;
  v_alvo := CASE WHEN v_a.ativo_id IS NOT NULL THEN 'ativo' WHEN v_a.licenca_id IS NOT NULL THEN 'licenca' ELSE 'linha' END;
  v_erro := public.patrimonio_anexo_autorizar(p_auth_uid, v_a.organization_id, v_alvo, 'escrever', v_a.tipo);
  IF v_erro IS NOT NULL THEN
    RETURN jsonb_build_object('erro', CASE v_erro WHEN 'alvo_nao_encontrado' THEN 'anexo_nao_encontrado' ELSE v_erro END);
  END IF;
  SELECT au.id INTO v_anew FROM public.anew_users au WHERE au.auth_user_id = p_auth_uid AND au.deleted_at IS NULL LIMIT 1;
  IF v_anew IS NULL OR (v_a.quarentena AND v_a.created_by IS DISTINCT FROM v_anew) THEN
    RETURN jsonb_build_object('erro', 'anexo_nao_encontrado');
  END IF;
  IF v_a.ativo_id IS NOT NULL THEN
    PERFORM 1 FROM public.ativo x WHERE x.id = v_a.ativo_id AND x.organization_id = v_a.organization_id FOR UPDATE;
    IF NOT v_a.quarentena AND public.patrimonio_ativo_desativado(v_a.organization_id, v_a.ativo_id) THEN
      RETURN jsonb_build_object('erro', 'anexo_ativo_desativado');
    END IF;
  END IF;
  UPDATE public.patrimonio_anexo a SET apagado_em = now(), apagado_por = v_anew WHERE a.id = v_a.id;
  RETURN jsonb_build_object('ok', true, 'bucket', v_a.bucket, 'caminho', v_a.caminho, 'caminho_quarentena', v_a.caminho_quarentena);
END
$$;

-- Onde está um ficheiro confirmado, para a Edge Function emitir um URL assinado de curta duração. Exige a permissão de VER o alvo; a fatura e o contrato exigem custos.
CREATE FUNCTION public.rpc_patrimonio_anexo_ver(p_auth_uid uuid, p_anexo_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_a    public.patrimonio_anexo;
  v_erro text;
  v_alvo text;
BEGIN
  SELECT * INTO v_a FROM public.patrimonio_anexo a WHERE a.id = p_anexo_id;
  IF NOT FOUND OR v_a.quarentena OR v_a.apagado_em IS NOT NULL THEN
    RETURN jsonb_build_object('erro', 'anexo_nao_encontrado');
  END IF;
  v_alvo := CASE WHEN v_a.ativo_id IS NOT NULL THEN 'ativo' WHEN v_a.licenca_id IS NOT NULL THEN 'licenca' ELSE 'linha' END;
  v_erro := public.patrimonio_anexo_autorizar(p_auth_uid, v_a.organization_id, v_alvo, 'ver', v_a.tipo);
  IF v_erro IS NOT NULL THEN
    RETURN jsonb_build_object('erro', CASE v_erro WHEN 'alvo_nao_encontrado' THEN 'anexo_nao_encontrado' ELSE v_erro END);
  END IF;
  RETURN jsonb_build_object('bucket', v_a.bucket, 'caminho', v_a.caminho, 'nome_original', v_a.nome_original, 'mime', v_a.mime);
END
$$;

REVOKE ALL ON FUNCTION public.rpc_patrimonio_anexo_reservar(uuid, text, uuid, text, text, bigint, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rpc_patrimonio_anexo_contexto(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rpc_patrimonio_anexo_promover(uuid, uuid, text, text, bigint, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rpc_patrimonio_anexo_descartar(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rpc_patrimonio_anexo_remover(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rpc_patrimonio_anexo_ver(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rpc_patrimonio_anexo_reservar(uuid, text, uuid, text, text, bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.rpc_patrimonio_anexo_contexto(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.rpc_patrimonio_anexo_promover(uuid, uuid, text, text, bigint, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.rpc_patrimonio_anexo_descartar(uuid, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.rpc_patrimonio_anexo_remover(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.rpc_patrimonio_anexo_ver(uuid, uuid) TO service_role;

COMMENT ON FUNCTION public.rpc_patrimonio_anexo_reservar(uuid, text, uuid, text, text, bigint, text) IS 'SÓ service_role (Edge Function patrimonio-anexo): reserva um lugar na quarentena para um anexo de um ativo, licença ou linha. Autoriza pelo alvo (editar; custos na fatura e no contrato). ATV79 para o que não é um anexo. Desde 20270132850000.';
COMMENT ON FUNCTION public.rpc_patrimonio_anexo_contexto(uuid, uuid) IS 'SÓ service_role: o contexto de uma reserva (tipo, caminho da quarentena, organização e alvo) para confirmar. Só quem reservou. Desde 20270132850000.';
COMMENT ON FUNCTION public.rpc_patrimonio_anexo_promover(uuid, uuid, text, text, bigint, text) IS 'SÓ service_role: promove a reserva a ficheiro confirmado (o objecto final já existe). Só quem reservou. ATV79 se o caminho, o formato, o tamanho ou o hash não servem. Desde 20270132850000.';
COMMENT ON FUNCTION public.rpc_patrimonio_anexo_descartar(uuid, uuid, text) IS 'SÓ service_role: descarta uma reserva ainda na quarentena. Só quem a fez; repetir é inofensivo. Desde 20270132850000.';
COMMENT ON FUNCTION public.rpc_patrimonio_anexo_remover(uuid, uuid) IS 'SÓ service_role: remove um anexo (apagado_em, nunca DELETE) e devolve onde estão os objectos. Não deixa remover nada de um ativo desativado. Desde 20270132850000.';
COMMENT ON FUNCTION public.rpc_patrimonio_anexo_ver(uuid, uuid) IS 'SÓ service_role: onde está um ficheiro confirmado, para o URL assinado. Exige a permissão de ver o alvo (e custos, na fatura e no contrato). Desde 20270132850000.';

-- ------------------------------------------------------------------------------------------------ 5. substituições exactas
-- Cada âncora tem de aparecer UMA só vez no corpo real, senão a migration pára. As âncoras são de uma só linha e o salto de linha das substituições escreve-se <NL> (virado
-- em chr(10) à hora de aplicar), por causa dos fins de linha do ficheiro. CREATE OR REPLACE com o texto de pg_get_functiondef mantém o dono, o SECURITY DEFINER, o
-- search_path vazio e as ACL.

-- 5.1 A lista de anexos no detalhe do ativo: patrimonio_ler_extra já recebe p_custos, e a lista esconde a fatura e o contrato a quem não vê custos.
DO $subs_ler_extra$
DECLARE
  v_def   text := pg_get_functiondef('public.patrimonio_ler_extra(public.ativo,boolean,boolean,boolean)'::regprocedure);
  v_pares text[] := ARRAY[
    $a$FROM (SELECT public.patrimonio_pode(r.organization_id, 'suppliers.view')$a$,
    $a$|| jsonb_build_object('anexos', public.patrimonio_anexos_json(r.organization_id, 'ativo', r.id, p_custos, public.patrimonio_pode(r.organization_id, 'hr.pessoas.retribuicao.view')), 'tem_participacao', public.patrimonio_tem_participacao(r.organization_id, r.id))<NL>  FROM (SELECT public.patrimonio_pode(r.organization_id, 'suppliers.view')$a$
  ];
  v_i     integer;
  v_n     integer;
BEGIN
  FOR v_i IN 1..array_length(v_pares, 1) BY 2 LOOP
    v_n := (length(v_def) - length(replace(v_def, v_pares[v_i], ''))) / length(v_pares[v_i]);
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'AN20: ancora ' || ((v_i + 1) / 2)::text || ' nao bate em patrimonio_ler_extra (encontrada ' || v_n::text || ' vezes)';
    END IF;
    v_def := replace(v_def, v_pares[v_i], replace(v_pares[v_i + 1], '<NL>', chr(10)));
  END LOOP;
  EXECUTE v_def;
END
$subs_ler_extra$;

-- 5.2 A perda e o roubo pedem a participação: o ATV80 vem depois das recusas por atribuição (ATV17) e por data (ATV29), antes do UPDATE. Mesma assinatura.
DO $subs_desativar$
DECLARE
  v_def   text := pg_get_functiondef('public.rpc_ativo_desativar(uuid,uuid,date,text,text)'::regprocedure);
  v_pares text[] := ARRAY[
    $a$UPDATE public.ativo a$a$,
    $a$IF v_motivo = 'perdido' AND NOT public.patrimonio_tem_participacao(p_organization_id, p_id) THEN<NL>    RAISE EXCEPTION 'ATV80' USING ERRCODE = 'P0001', DETAIL = 'Para registar a perda ou o roubo anexe primeiro a participação.';<NL>  END IF;<NL><NL>  UPDATE public.ativo a$a$
  ];
  v_i     integer;
  v_n     integer;
BEGIN
  FOR v_i IN 1..array_length(v_pares, 1) BY 2 LOOP
    v_n := (length(v_def) - length(replace(v_def, v_pares[v_i], ''))) / length(v_pares[v_i]);
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'AN21: ancora ' || ((v_i + 1) / 2)::text || ' nao bate em rpc_ativo_desativar (encontrada ' || v_n::text || ' vezes)';
    END IF;
    v_def := replace(v_def, v_pares[v_i], replace(v_pares[v_i + 1], '<NL>', chr(10)));
  END LOOP;
  EXECUTE v_def;
END
$subs_desativar$;

-- 5.3 A lista de anexos no detalhe da licença (rpc_licenca_ler já tem v_custos).
DO $subs_licenca_ler$
DECLARE
  v_def   text := pg_get_functiondef('public.rpc_licenca_ler(uuid,uuid)'::regprocedure);
  v_pares text[] := ARRAY[
    $a$'pode_ver_nomes', v_nomes, 'pode_ver_fornecedores', v_forn$a$,
    $a$'pode_ver_nomes', v_nomes, 'pode_ver_fornecedores', v_forn, 'anexos', public.patrimonio_anexos_json(p_organization_id, 'licenca', v_l.id, v_custos, false)$a$
  ];
  v_i     integer;
  v_n     integer;
BEGIN
  FOR v_i IN 1..array_length(v_pares, 1) BY 2 LOOP
    v_n := (length(v_def) - length(replace(v_def, v_pares[v_i], ''))) / length(v_pares[v_i]);
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'AN22: ancora ' || ((v_i + 1) / 2)::text || ' nao bate em rpc_licenca_ler (encontrada ' || v_n::text || ' vezes)';
    END IF;
    v_def := replace(v_def, v_pares[v_i], replace(v_pares[v_i + 1], '<NL>', chr(10)));
  END LOOP;
  EXECUTE v_def;
END
$subs_licenca_ler$;

-- 5.4 A lista de anexos no detalhe da linha (rpc_linha_ler já tem v_custos).
DO $subs_linha_ler$
DECLARE
  v_def   text := pg_get_functiondef('public.rpc_linha_ler(uuid,uuid)'::regprocedure);
  v_pares text[] := ARRAY[
    $a$'pode_ver_nomes', v_nomes, 'pode_ver_aparelhos', v_ativ$a$,
    $a$'pode_ver_nomes', v_nomes, 'pode_ver_aparelhos', v_ativ, 'anexos', public.patrimonio_anexos_json(p_organization_id, 'linha', v_l.id, v_custos, false)$a$
  ];
  v_i     integer;
  v_n     integer;
BEGIN
  FOR v_i IN 1..array_length(v_pares, 1) BY 2 LOOP
    v_n := (length(v_def) - length(replace(v_def, v_pares[v_i], ''))) / length(v_pares[v_i]);
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'AN23: ancora ' || ((v_i + 1) / 2)::text || ' nao bate em rpc_linha_ler (encontrada ' || v_n::text || ' vezes)';
    END IF;
    v_def := replace(v_def, v_pares[v_i], replace(v_pares[v_i + 1], '<NL>', chr(10)));
  END LOOP;
  EXECUTE v_def;
END
$subs_linha_ler$;

-- As funções novas: a cache do PostgREST tem de as ver.
NOTIFY pgrst, 'reload schema';

-- ------------------------------------------------------------------------------------------------ conferir
DO $conferir$
DECLARE
  v_n     integer;
  v_def   text;
  v_f     text;
  v_oid   oid;
  v_papel text;
  v_json  jsonb;
  v_reg   public.ativo;
  v_org   uuid;
  v_ok    boolean;
BEGIN
  -- AN30 A tabela: RLS ligada e FORCE, nenhuma política, e nenhum privilégio para anon, authenticated nem service_role.
  v_oid := to_regclass('public.patrimonio_anexo');
  IF v_oid IS NULL THEN
    RAISE EXCEPTION USING MESSAGE = 'AN30: falta a tabela patrimonio_anexo';
  END IF;
  SELECT count(*) INTO v_n FROM pg_class c WHERE c.oid = v_oid AND c.relrowsecurity AND c.relforcerowsecurity;
  IF v_n <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'AN30: patrimonio_anexo nao tem RLS ligada e FORCE';
  END IF;
  SELECT count(*) INTO v_n FROM pg_policy p WHERE p.polrelid = v_oid;
  IF v_n <> 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'AN30: patrimonio_anexo tem politicas: ' || v_n::text;
  END IF;
  FOREACH v_papel IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF has_table_privilege(v_papel, v_oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN') THEN
      RAISE EXCEPTION USING MESSAGE = 'AN30: patrimonio_anexo ficou com privilegios para ' || v_papel;
    END IF;
  END LOOP;

  -- AN31 Os dois buckets: privados, 15 MB, quatro formatos; e a política RESTRICTIVE que os fecha.
  SELECT count(*) INTO v_n FROM storage.buckets b
   WHERE b.id IN ('patrimonio-documentos', 'patrimonio-documentos-quarantine') AND b.public = false AND b.file_size_limit = 15728640
     AND cardinality(b.allowed_mime_types) = 4 AND b.allowed_mime_types @> ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];
  IF v_n <> 2 THEN
    RAISE EXCEPTION USING MESSAGE = 'AN31: os dois buckets tem de ser privados, de 15 MB e so pdf, jpeg, png e webp (encontrados ' || v_n::text || ' de 2)';
  END IF;
  SELECT count(*) INTO v_n FROM pg_policies pp
   WHERE pp.schemaname::text = 'storage' AND pp.tablename::text = 'objects' AND pp.policyname::text = 'patrimonio_documentos_fechados' AND pp.permissive::text = 'RESTRICTIVE';
  IF v_n <> 1 THEN
    RAISE EXCEPTION USING MESSAGE = 'AN31: falta a politica RESTRICTIVE patrimonio_documentos_fechados';
  END IF;

  -- AN32 As funções internas não se chamam de fora.
  FOREACH v_f IN ARRAY ARRAY['public.patrimonio_anexos_json(uuid, text, uuid, boolean, boolean)', 'public.patrimonio_anexo_org_do_alvo(text, uuid)',
                             'public.patrimonio_tem_participacao(uuid, uuid)', 'public.patrimonio_ativo_desativado(uuid, uuid)',
                             'public.patrimonio_anexo_autorizar(uuid, uuid, text, text, text)',
                             'public.patrimonio_ler_extra(public.ativo, boolean, boolean, boolean)'] LOOP
    v_oid := to_regprocedure(v_f);
    IF v_oid IS NULL THEN
      RAISE EXCEPTION USING MESSAGE = 'AN32: falta a funcao ' || v_f;
    END IF;
    FOREACH v_papel IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
      IF has_function_privilege(v_papel, v_oid, 'EXECUTE') THEN
        RAISE EXCEPTION USING MESSAGE = 'AN32: a funcao interna ' || v_f || ' ficou executavel por ' || v_papel;
      END IF;
    END LOOP;
  END LOOP;

  -- AN33 As seis RPC: SECURITY DEFINER, search_path vazio, só o service_role as executa (anon e authenticated nunca).
  SELECT count(*) INTO v_n FROM pg_proc p
   WHERE p.pronamespace = 'public'::regnamespace
     AND p.proname::text IN ('rpc_patrimonio_anexo_reservar', 'rpc_patrimonio_anexo_contexto', 'rpc_patrimonio_anexo_promover', 'rpc_patrimonio_anexo_descartar',
                             'rpc_patrimonio_anexo_remover', 'rpc_patrimonio_anexo_ver')
     AND p.prosecdef AND 'search_path=""' = ANY (p.proconfig)
     AND has_function_privilege('service_role', p.oid, 'EXECUTE')
     AND NOT has_function_privilege('anon', p.oid, 'EXECUTE') AND NOT has_function_privilege('authenticated', p.oid, 'EXECUTE');
  IF v_n <> 6 THEN
    RAISE EXCEPTION USING MESSAGE = 'AN33: as seis RPC tem de ser SECURITY DEFINER, com search_path vazio, so de service_role (encontradas ' || v_n::text || ' de 6)';
  END IF;
  -- E uma só função de cada nome (nunca duas versões).
  FOREACH v_f IN ARRAY ARRAY['rpc_patrimonio_anexo_reservar', 'rpc_patrimonio_anexo_contexto', 'rpc_patrimonio_anexo_promover', 'rpc_patrimonio_anexo_descartar',
                             'rpc_patrimonio_anexo_remover', 'rpc_patrimonio_anexo_ver', 'patrimonio_ler_extra', 'rpc_ativo_desativar', 'rpc_licenca_ler', 'rpc_linha_ler'] LOOP
    SELECT count(*) INTO v_n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname::text = v_f;
    IF v_n <> 1 THEN
      RAISE EXCEPTION USING MESSAGE = 'AN33: ' || v_f || ' existe ' || v_n::text || ' vezes (esperado 1)';
    END IF;
  END LOOP;
  -- As substituições mantiveram os direitos: as três RPC continuam de authenticated e sem EXECUTE para anon e service_role.
  FOREACH v_f IN ARRAY ARRAY['public.rpc_ativo_desativar(uuid, uuid, date, text, text)', 'public.rpc_licenca_ler(uuid, uuid)', 'public.rpc_linha_ler(uuid, uuid)'] LOOP
    IF NOT has_function_privilege('authenticated', to_regprocedure(v_f), 'EXECUTE')
       OR has_function_privilege('anon', to_regprocedure(v_f), 'EXECUTE')
       OR has_function_privilege('service_role', to_regprocedure(v_f), 'EXECUTE') THEN
      RAISE EXCEPTION USING MESSAGE = 'AN33: os direitos de ' || v_f || ' mudaram com a substituicao';
    END IF;
  END LOOP;

  -- AN34 As CHECK a recusar o que não serve (tentativas de INSERT que têm de falhar: a CHECK dispara antes das chaves; se uma passar, a migration inteira desfaz-se).
  SELECT o.id INTO v_org FROM public.anew_organizations o ORDER BY o.id LIMIT 1;
  IF v_org IS NOT NULL THEN
    v_f := v_org::text || '/ativo/' || gen_random_uuid()::text || '/' || gen_random_uuid()::text || '.bin';
    BEGIN
      INSERT INTO public.patrimonio_anexo (organization_id, ativo_id, tipo, bucket, caminho, caminho_quarentena, nome_original, mime, tamanho)
      VALUES (v_org, gen_random_uuid(), 'extrato', 'patrimonio-documentos-quarantine', v_f, v_f, 'a.pdf', 'application/pdf', 100);
      RAISE EXCEPTION USING MESSAGE = 'AN34: o tipo aceitou um valor fora da lista';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
      INSERT INTO public.patrimonio_anexo (organization_id, tipo, bucket, caminho, caminho_quarentena, nome_original, mime, tamanho)
      VALUES (v_org, 'foto', 'patrimonio-documentos-quarantine', v_f, v_f, 'a.pdf', 'application/pdf', 100);
      RAISE EXCEPTION USING MESSAGE = 'AN34: aceitou um anexo sem alvo';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
      INSERT INTO public.patrimonio_anexo (organization_id, ativo_id, licenca_id, tipo, bucket, caminho, caminho_quarentena, nome_original, mime, tamanho)
      VALUES (v_org, gen_random_uuid(), gen_random_uuid(), 'fatura', 'patrimonio-documentos-quarantine', v_f, v_f, 'a.pdf', 'application/pdf', 100);
      RAISE EXCEPTION USING MESSAGE = 'AN34: aceitou um anexo com dois alvos';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
      INSERT INTO public.patrimonio_anexo (organization_id, ativo_id, tipo, bucket, caminho, caminho_quarentena, nome_original, mime, tamanho)
      VALUES (v_org, gen_random_uuid(), 'foto', 'patrimonio-documentos-quarantine', v_f, v_f, 'a.gif', 'image/gif', 100);
      RAISE EXCEPTION USING MESSAGE = 'AN34: o formato aceitou um gif';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
      INSERT INTO public.patrimonio_anexo (organization_id, ativo_id, tipo, bucket, caminho, caminho_quarentena, nome_original, mime, tamanho)
      VALUES (v_org, gen_random_uuid(), 'foto', 'patrimonio-documentos-quarantine', v_f, v_f, 'a.pdf', 'application/pdf', 15728641);
      RAISE EXCEPTION USING MESSAGE = 'AN34: o tamanho aceitou mais de 15 MB';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
      INSERT INTO public.patrimonio_anexo (organization_id, licenca_id, tipo, bucket, caminho, caminho_quarentena, nome_original, mime, tamanho)
      VALUES (v_org, gen_random_uuid(), 'participacao', 'patrimonio-documentos-quarantine', v_f, v_f, 'a.pdf', 'application/pdf', 100);
      RAISE EXCEPTION USING MESSAGE = 'AN34: uma licenca aceitou uma participacao';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
      INSERT INTO public.patrimonio_anexo (organization_id, ativo_id, tipo, bucket, caminho, caminho_quarentena, nome_original, mime, tamanho)
      VALUES (v_org, gen_random_uuid(), 'foto', 'patrimonio-documentos-quarantine', gen_random_uuid()::text || '/ativo/' || gen_random_uuid()::text || '/' || gen_random_uuid()::text || '.bin', v_f, 'a.pdf', 'application/pdf', 100);
      RAISE EXCEPTION USING MESSAGE = 'AN34: o caminho aceitou outra organizacao';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    BEGIN
      INSERT INTO public.patrimonio_anexo (organization_id, ativo_id, tipo, bucket, caminho, caminho_quarentena, nome_original, mime, tamanho, quarentena, promovido_em)
      VALUES (v_org, gen_random_uuid(), 'foto', 'patrimonio-documentos', replace(v_f, '.bin', '.pdf'), v_f, 'a.pdf', 'application/pdf', 100, false, now());
      RAISE EXCEPTION USING MESSAGE = 'AN34: uma linha confirmada aceitou nao ter hash';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
  END IF;

  -- AN35 As RPC a correr sem dados: um alvo ou um anexo que não existe responde em jsonb, e um pedido inválido sobe ATV79 (a Edge Function nunca vê o texto da base).
  v_json := public.rpc_patrimonio_anexo_reservar(gen_random_uuid(), 'ativo', gen_random_uuid(), 'foto', 'a.pdf', 100, 'application/pdf');
  IF v_json ->> 'erro' IS DISTINCT FROM 'alvo_nao_encontrado' THEN
    RAISE EXCEPTION USING MESSAGE = 'AN35: reservar num alvo que nao existe devia dar alvo_nao_encontrado: ' || v_json::text;
  END IF;
  v_ok := false;
  BEGIN
    PERFORM public.rpc_patrimonio_anexo_reservar(gen_random_uuid(), 'ativo', gen_random_uuid(), 'extrato', 'a.pdf', 100, 'application/pdf');
  EXCEPTION WHEN raise_exception THEN
    v_ok := (SQLERRM = 'ATV79');
  END;
  IF NOT v_ok THEN
    RAISE EXCEPTION USING MESSAGE = 'AN35: reservar com um tipo invalido devia subir ATV79';
  END IF;
  v_ok := false;
  BEGIN
    PERFORM public.rpc_patrimonio_anexo_reservar(gen_random_uuid(), 'licenca', gen_random_uuid(), 'participacao', 'a.pdf', 100, 'application/pdf');
  EXCEPTION WHEN raise_exception THEN
    v_ok := (SQLERRM = 'ATV79');
  END;
  IF NOT v_ok THEN
    RAISE EXCEPTION USING MESSAGE = 'AN35: reservar uma participacao numa licenca devia subir ATV79';
  END IF;
  FOREACH v_f IN ARRAY ARRAY['rpc_patrimonio_anexo_contexto', 'rpc_patrimonio_anexo_remover', 'rpc_patrimonio_anexo_ver'] LOOP
    EXECUTE format('SELECT public.%I(%L::uuid, %L::uuid)', v_f, gen_random_uuid(), gen_random_uuid()) INTO v_json;
    IF v_json ->> 'erro' IS DISTINCT FROM 'anexo_nao_encontrado' THEN
      RAISE EXCEPTION USING MESSAGE = 'AN35: ' || v_f || ' num anexo que nao existe devia dar anexo_nao_encontrado: ' || v_json::text;
    END IF;
  END LOOP;

  -- AN36 patrimonio_ler_extra numa linha que não existe traz a chave «anexos» vazia, mantém o kit, e a lista esconde a fatura e o contrato atrás de p_custos.
  v_reg := jsonb_populate_record(NULL::public.ativo, jsonb_build_object('id', gen_random_uuid(), 'organization_id', gen_random_uuid()));
  v_json := public.patrimonio_ler_extra(v_reg, false, false, false);
  IF NOT (v_json ? 'anexos') OR jsonb_array_length(v_json -> 'anexos') <> 0 OR NOT (v_json ? 'kit_pecas') THEN
    RAISE EXCEPTION USING MESSAGE = 'AN36: patrimonio_ler_extra numa linha vazia: ' || v_json::text;
  END IF;
  SELECT p.prosrc::text INTO v_def FROM pg_proc p WHERE p.oid = 'public.patrimonio_ler_extra(public.ativo, boolean, boolean, boolean)'::regprocedure;
  IF position('''anexos'', public.patrimonio_anexos_json(r.organization_id, ''ativo'', r.id, p_custos, ' IN v_def) = 0
     OR position('''tem_participacao'', public.patrimonio_tem_participacao(r.organization_id, r.id)' IN v_def) = 0
     OR position('kit_pecas' IN v_def) = 0 OR position('licenca_lugar' IN v_def) = 0 OR position('linha_comunicacao' IN v_def) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'AN36: patrimonio_ler_extra perdeu o que tinha ou nao traz os anexos';
  END IF;
  SELECT p.prosrc::text INTO v_def FROM pg_proc p WHERE p.oid = 'public.patrimonio_anexos_json(uuid, text, uuid, boolean, boolean)'::regprocedure;
  IF position('NOT IN (''fatura'', ''contrato'')' IN v_def) = 0 OR position('coalesce(p_custos, false)' IN v_def) = 0 OR position('NOT a.quarentena' IN v_def) = 0
     OR position('NOT IN (''termo'', ''participacao'')' IN v_def) = 0 OR position('coalesce(p_rh, false)' IN v_def) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'AN36: patrimonio_anexos_json nao esconde a fatura e o contrato atras de p_custos';
  END IF;

  -- AN37 Os corpos substituídos: o ATV80 entra depois do ATV29 e antes do UPDATE e a desativação não perdeu o que tinha; as duas leituras trazem a chave.
  SELECT p.prosrc::text INTO v_def FROM pg_proc p WHERE p.oid = 'public.rpc_ativo_desativar(uuid, uuid, date, text, text)'::regprocedure;
  IF position('ATV80' IN v_def) = 0 OR position('patrimonio_tem_participacao' IN v_def) = 0 OR position('ATV16' IN v_def) = 0 OR position('ATV17' IN v_def) = 0
     OR position('ATV29' IN v_def) = 0 OR position('ATV80' IN v_def) < position('ATV29' IN v_def) OR position('ATV80' IN v_def) > position('UPDATE public.ativo a' IN v_def)
     OR position('patrimonio_lugares_do_ativo_fechar' IN v_def) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'AN37: rpc_ativo_desativar nao ficou com o ATV80 no sitio certo';
  END IF;
  SELECT p.prosrc::text INTO v_def FROM pg_proc p WHERE p.oid = 'public.rpc_licenca_ler(uuid, uuid)'::regprocedure;
  IF position('''anexos'', public.patrimonio_anexos_json(p_organization_id, ''licenca'', v_l.id, v_custos, false)' IN v_def) = 0 OR position('licenca_refaturacao' IN v_def) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'AN37: rpc_licenca_ler nao traz os anexos';
  END IF;
  SELECT p.prosrc::text INTO v_def FROM pg_proc p WHERE p.oid = 'public.rpc_linha_ler(uuid, uuid)'::regprocedure;
  IF position('''anexos'', public.patrimonio_anexos_json(p_organization_id, ''linha'', v_l.id, v_custos, false)' IN v_def) = 0 OR position('linha_atribuicao' IN v_def) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'AN37: rpc_linha_ler nao traz os anexos';
  END IF;

  -- AN38 As duas internas novas respondem falso (nunca nulo) para um ativo que não existe, e as guardas novas estão nos corpos: o lock do tecto, a extensão que condiz com o formato e o
  -- ativo desativado em reservar, contexto, promover e remover.
  IF public.patrimonio_tem_participacao(gen_random_uuid(), gen_random_uuid()) IS DISTINCT FROM false
     OR public.patrimonio_ativo_desativado(gen_random_uuid(), gen_random_uuid()) IS DISTINCT FROM false THEN
    RAISE EXCEPTION USING MESSAGE = 'AN38: as internas novas tem de responder falso para um ativo que nao existe';
  END IF;
  SELECT p.prosrc::text INTO v_def FROM pg_proc p WHERE p.oid = 'public.rpc_patrimonio_anexo_reservar(uuid, text, uuid, text, text, bigint, text)'::regprocedure;
  IF position('pg_advisory_xact_lock' IN v_def) = 0 OR position('pg_advisory_xact_lock' IN v_def) > position('count(*)' IN v_def) OR position('patrimonio_ativo_desativado' IN v_def) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'AN38: reservar tem de trancar o alvo antes de contar e recusar um ativo desativado';
  END IF;
  SELECT p.prosrc::text INTO v_def FROM pg_proc p WHERE p.oid = 'public.rpc_patrimonio_anexo_promover(uuid, uuid, text, text, bigint, text)'::regprocedure;
  IF position('CASE p_mime WHEN' IN v_def) = 0 OR position('patrimonio_ativo_desativado' IN v_def) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'AN38: promover tem de exigir a extensao que condiz com o formato e recusar um ativo desativado';
  END IF;
  FOREACH v_f IN ARRAY ARRAY['rpc_patrimonio_anexo_contexto(uuid, uuid)', 'rpc_patrimonio_anexo_remover(uuid, uuid)'] LOOP
    SELECT p.prosrc::text INTO v_def FROM pg_proc p WHERE p.oid = ('public.' || v_f)::regprocedure;
    IF position('patrimonio_ativo_desativado' IN v_def) = 0 THEN
      RAISE EXCEPTION USING MESSAGE = 'AN38: ' || v_f || ' tem de recusar um ativo desativado';
    END IF;
  END LOOP;
  SELECT p.prosrc::text INTO v_def FROM pg_proc p WHERE p.oid = 'public.patrimonio_anexo_autorizar(uuid, uuid, text, text, text)'::regprocedure;
  IF position('hr.pessoas.retribuicao.view' IN v_def) = 0 THEN
    RAISE EXCEPTION USING MESSAGE = 'AN38: o termo e a participacao tem de exigir hr.pessoas.retribuicao.view para abrir';
  END IF;
END
$conferir$;

COMMIT;
