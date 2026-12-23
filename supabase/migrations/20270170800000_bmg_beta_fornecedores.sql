-- ==============================================================================
-- 20270170800000 — BMG Beta: fornecedores e subcontratados, com portal próprio (23/12/2026)
-- ==============================================================================
-- 1. bmg_beta_fornecedores, _servicos e _tecnicos: a empresa de fora, o que faz (com preço) e as pessoas que manda. Quem propõe pode ser
--    ela, no seu portal; quem aceita é a BMG Services.
-- 2. Um técnico aceite passa a ser um técnico como os outros: ganha ficha na empresa do serviço (contrato de prestação de serviços, sem
--    conta e sem ordenado) e aparece em «Atribuir técnico», na agenda e nas rotinas.
-- 3. bmg_beta_fornecedor_ligacoes: uma ligação secreta para o fornecedor e uma para cada técnico (64 letras; na base só fica o resumo).
--    bmg_beta_parceiro_ver / _planta / _agir: cada código só vê e só faz o que é seu. Não saem preços, contactos nem notas do cliente.
-- 4. O técnico de fora faz check-in, junta fotos e fecha a tarefa com as regras dos técnicos da casa. Quem não pode ir devolve a tarefa,
--    com o motivo, e ela volta para «Por atribuir».
-- 5. As fotos dele ficam num espaço próprio (bmg-beta-fotos: só JPEG, até 3 MB), só no caminho que a base acabou de autorizar. Os outros
--    espaços e as suas regras não mudam.
-- Não apaga nem altera dados. SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regprocedure('public.bmg_beta_tecnico_da_mae(uuid,uuid)') IS NULL OR to_regclass('public.bmg_beta_portal_ligacoes') IS NULL THEN
    RAISE EXCEPTION 'G1: falta correr primeiro o «BMG 5» e o «BMG 9».';
  END IF;
  IF to_regclass('public.bmg_beta_fornecedores') IS NOT NULL THEN
    RAISE EXCEPTION 'G2: esta migração já correu.';
  END IF;
  IF EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'bmg-beta-fotos') THEN
    RAISE EXCEPTION 'G2: o espaço bmg-beta-fotos já existe.';
  END IF;
  IF to_regclass('public.pessoas_vinculos') IS NULL OR to_regclass('public.pessoas_oficios') IS NULL OR to_regprocedure('public.fn_rh_pessoa_tecnica(uuid,uuid)') IS NULL THEN
    RAISE EXCEPTION 'G3: faltam os recursos humanos (pessoas, contratos e ofícios).';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. Tabelas
-- ==============================================================================
CREATE TABLE public.bmg_beta_fornecedores (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL REFERENCES public.anew_organizations (id) ON DELETE RESTRICT,
  nome             text NOT NULL CHECK (length(btrim(nome)) BETWEEN 1 AND 200),
  tipo             text NOT NULL DEFAULT 'fornecedor' CHECK (tipo IN ('fornecedor', 'subcontratado')),
  nif              text NULL CHECK (nif IS NULL OR nif ~ '^[0-9A-Z]{5,15}$'),
  contacto_nome    text NULL CHECK (contacto_nome IS NULL OR length(contacto_nome) <= 200),
  email            text NULL CHECK (email IS NULL OR length(email) <= 200),
  telefone         text NULL CHECK (telefone IS NULL OR length(telefone) <= 40),
  zona             text NULL CHECK (zona IS NULL OR length(zona) <= 200),
  notas            text NULL CHECK (notas IS NULL OR length(notas) <= 4000),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid NULL DEFAULT auth.uid(),
  deleted_at       timestamptz NULL,
  CONSTRAINT bmg_beta_fornecedores_id_org_key UNIQUE (id, organization_id)
);
CREATE INDEX bmg_beta_fornecedores_org_idx ON public.bmg_beta_fornecedores (organization_id) WHERE deleted_at IS NULL;
COMMENT ON COLUMN public.bmg_beta_fornecedores.notas IS 'Só para a BMG Services: nunca sai para o portal do fornecedor.';

CREATE TABLE public.bmg_beta_fornecedor_servicos (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL,
  fornecedor_id    uuid NOT NULL,
  servico          text NOT NULL CHECK (servico IN ('limpeza', 'manutencao', 'concierge')),
  nome             text NOT NULL CHECK (length(btrim(nome)) BETWEEN 1 AND 200),
  preco            numeric(12, 2) NULL CHECK (preco IS NULL OR preco >= 0),
  unidade          text NOT NULL DEFAULT 'hora' CHECK (unidade IN ('hora', 'm2', 'visita', 'mes')),
  estado           text NOT NULL DEFAULT 'proposto' CHECK (estado IN ('proposto', 'aceite', 'recusado')),
  motivo           text NULL CHECK (motivo IS NULL OR length(motivo) <= 1000),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  deleted_at       timestamptz NULL,
  CONSTRAINT bmg_beta_fornecedor_servicos_fkey FOREIGN KEY (fornecedor_id, organization_id) REFERENCES public.bmg_beta_fornecedores (id, organization_id) ON DELETE RESTRICT
);
CREATE INDEX bmg_beta_fornecedor_servicos_fornecedor_idx ON public.bmg_beta_fornecedor_servicos (fornecedor_id, organization_id);
CREATE INDEX bmg_beta_fornecedor_servicos_org_idx ON public.bmg_beta_fornecedor_servicos (organization_id) WHERE deleted_at IS NULL;

CREATE TABLE public.bmg_beta_fornecedor_tecnicos (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL,
  fornecedor_id    uuid NOT NULL,
  nome             text NOT NULL CHECK (length(nome) <= 200 AND btrim(nome) ~ '\S\s+\S'),
  telefone         text NULL CHECK (telefone IS NULL OR length(telefone) <= 40),
  email            text NULL CHECK (email IS NULL OR (length(email) <= 200 AND email ~* '^[^@[:space:]?&]+@[^@[:space:]?&]+\.[^@[:space:]?&]+$')),
  servico          text NOT NULL CHECK (servico IN ('limpeza', 'manutencao', 'concierge')),
  oficios          text[] NOT NULL DEFAULT '{}' CHECK (cardinality(oficios) <= 10),
  zona             text NULL CHECK (zona IS NULL OR length(zona) <= 200),
  estado           text NOT NULL DEFAULT 'por_aprovar' CHECK (estado IN ('por_aprovar', 'aprovado', 'recusado', 'fora')),
  motivo           text NULL CHECK (motivo IS NULL OR length(motivo) <= 1000),
  pessoa_id        uuid NULL REFERENCES public.pessoas (id) ON DELETE RESTRICT,
  empresa_id       uuid NULL REFERENCES public.anew_organizations (id) ON DELETE RESTRICT,
  decidido_em      timestamptz NULL,
  decidido_por     uuid NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bmg_beta_fornecedor_tecnicos_aprovado CHECK (estado <> 'aprovado' OR (pessoa_id IS NOT NULL AND empresa_id IS NOT NULL)),
  CONSTRAINT bmg_beta_fornecedor_tecnicos_fkey FOREIGN KEY (fornecedor_id, organization_id) REFERENCES public.bmg_beta_fornecedores (id, organization_id) ON DELETE RESTRICT
);
CREATE INDEX bmg_beta_fornecedor_tecnicos_fornecedor_idx ON public.bmg_beta_fornecedor_tecnicos (fornecedor_id, organization_id);
CREATE INDEX bmg_beta_fornecedor_tecnicos_org_idx ON public.bmg_beta_fornecedor_tecnicos (organization_id, estado);
CREATE INDEX bmg_beta_fornecedor_tecnicos_empresa_idx ON public.bmg_beta_fornecedor_tecnicos (empresa_id) WHERE empresa_id IS NOT NULL;
CREATE UNIQUE INDEX bmg_beta_fornecedor_tecnicos_pessoa_key ON public.bmg_beta_fornecedor_tecnicos (pessoa_id) WHERE pessoa_id IS NOT NULL;

CREATE TABLE public.bmg_beta_fornecedor_ligacoes (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id   uuid NOT NULL,
  fornecedor_id     uuid NOT NULL,
  tecnico_id        uuid NULL REFERENCES public.bmg_beta_fornecedor_tecnicos (id) ON DELETE RESTRICT,
  codigo_resumo     text NOT NULL UNIQUE,
  ate               timestamptz NOT NULL,
  revogada_em       timestamptz NULL,
  ultima_visita_em  timestamptz NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bmg_beta_fornecedor_ligacoes_fkey FOREIGN KEY (fornecedor_id, organization_id) REFERENCES public.bmg_beta_fornecedores (id, organization_id) ON DELETE RESTRICT
);
CREATE UNIQUE INDEX bmg_beta_fornecedor_ligacoes_viva_key ON public.bmg_beta_fornecedor_ligacoes (fornecedor_id, coalesce(tecnico_id, '00000000-0000-0000-0000-000000000000'::uuid)) WHERE revogada_em IS NULL;
CREATE INDEX bmg_beta_fornecedor_ligacoes_fornecedor_idx ON public.bmg_beta_fornecedor_ligacoes (fornecedor_id, organization_id);
CREATE INDEX bmg_beta_fornecedor_ligacoes_tecnico_idx ON public.bmg_beta_fornecedor_ligacoes (tecnico_id) WHERE tecnico_id IS NOT NULL;
COMMENT ON TABLE public.bmg_beta_fornecedor_ligacoes IS 'BMG Beta: a ligação do fornecedor (sem técnico) ou de um técnico dele. O código nunca fica na base, só o resumo.';

-- Uma linha é a autorização para carregar uma foto de uma tarefa, dada a um técnico sem conta.
CREATE TABLE public.bmg_beta_fotos_externas (
  caminho     text PRIMARY KEY,
  tarefa_id   uuid NOT NULL REFERENCES public.bmg_beta_tarefas (id) ON DELETE RESTRICT,
  tecnico_id  uuid NOT NULL REFERENCES public.bmg_beta_fornecedor_tecnicos (id) ON DELETE RESTRICT,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX bmg_beta_fotos_externas_tarefa_idx ON public.bmg_beta_fotos_externas (tarefa_id);
CREATE INDEX bmg_beta_fotos_externas_tecnico_idx ON public.bmg_beta_fotos_externas (tecnico_id);

ALTER TABLE public.bmg_beta_tarefas
  ADD COLUMN devolvida_em     timestamptz NULL,
  ADD COLUMN devolvida_por    text NULL CHECK (devolvida_por IS NULL OR length(devolvida_por) <= 200),
  ADD COLUMN devolvida_motivo text NULL CHECK (devolvida_motivo IS NULL OR length(devolvida_motivo) <= 1000);
COMMENT ON COLUMN public.bmg_beta_tarefas.devolvida_em IS 'O fornecedor disse que não pode ir. Apaga-se quando a tarefa volta a ter técnico.';

CREATE TRIGGER bmg_beta_fornecedores_updated_at BEFORE UPDATE ON public.bmg_beta_fornecedores FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER bmg_beta_fornecedor_servicos_updated_at BEFORE UPDATE ON public.bmg_beta_fornecedor_servicos FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER bmg_beta_fornecedor_tecnicos_updated_at BEFORE UPDATE ON public.bmg_beta_fornecedor_tecnicos FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE FUNCTION public.bmg_beta_trg_tarefa_devolvida()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  IF NEW.tecnico_pessoa_id IS NOT NULL THEN
    NEW.devolvida_em := NULL; NEW.devolvida_por := NULL; NEW.devolvida_motivo := NULL;
  ELSIF current_user IN ('authenticated', 'anon') THEN
    NEW.devolvida_em := OLD.devolvida_em; NEW.devolvida_por := OLD.devolvida_por; NEW.devolvida_motivo := OLD.devolvida_motivo;
  END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER bmg_beta_tarefas_devolvida BEFORE UPDATE ON public.bmg_beta_tarefas FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_tarefa_devolvida();

-- Um fornecedor com técnicos a trabalhar não se apaga por engano; ao apagar, as ligações deixam de abrir.
CREATE FUNCTION public.bmg_beta_trg_fornecedor_apagar()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF EXISTS (SELECT 1 FROM public.bmg_beta_fornecedor_tecnicos t WHERE t.fornecedor_id = NEW.id AND t.estado = 'aprovado') THEN
    RAISE EXCEPTION 'BMS705: este fornecedor ainda tem técnicos ativos. Retire-os primeiro.' USING ERRCODE = '23514';
  END IF;
  UPDATE public.bmg_beta_fornecedor_ligacoes SET revogada_em = now() WHERE fornecedor_id = NEW.id AND revogada_em IS NULL;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER bmg_beta_fornecedores_apagar BEFORE UPDATE OF deleted_at ON public.bmg_beta_fornecedores
  FOR EACH ROW WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL) EXECUTE FUNCTION public.bmg_beta_trg_fornecedor_apagar();

-- ==============================================================================
-- 2. Quem lê e quem escreve: a BMG Services. As pessoas só mudam pelas funções de baixo.
-- ==============================================================================
ALTER TABLE public.bmg_beta_fornecedores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_beta_fornecedor_servicos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_beta_fornecedor_tecnicos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_beta_fornecedor_ligacoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_beta_fotos_externas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bmg_beta_fornecedores, public.bmg_beta_fornecedor_servicos, public.bmg_beta_fornecedor_tecnicos, public.bmg_beta_fornecedor_ligacoes,
  public.bmg_beta_fotos_externas FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.bmg_beta_fornecedores, public.bmg_beta_fornecedor_servicos, public.bmg_beta_fornecedor_tecnicos, public.bmg_beta_fornecedor_ligacoes,
  public.bmg_beta_fotos_externas TO service_role;
GRANT SELECT, INSERT, UPDATE ON public.bmg_beta_fornecedores, public.bmg_beta_fornecedor_servicos TO authenticated;
GRANT SELECT ON public.bmg_beta_fornecedor_tecnicos TO authenticated;
-- o resumo do código não sai para o ecrã
GRANT SELECT (id, organization_id, fornecedor_id, tecnico_id, ate, revogada_em, ultima_visita_em, created_at) ON public.bmg_beta_fornecedor_ligacoes TO authenticated;

CREATE POLICY bmg_beta_fornecedores_ler ON public.bmg_beta_fornecedores FOR SELECT TO authenticated USING (public.bmg_beta_pode_editar(organization_id));
CREATE POLICY bmg_beta_fornecedores_criar ON public.bmg_beta_fornecedores FOR INSERT TO authenticated WITH CHECK (public.bmg_beta_pode_editar(organization_id));
CREATE POLICY bmg_beta_fornecedores_editar ON public.bmg_beta_fornecedores FOR UPDATE TO authenticated
  USING (public.bmg_beta_pode_editar(organization_id)) WITH CHECK (public.bmg_beta_pode_editar(organization_id));
CREATE POLICY bmg_beta_fornecedor_servicos_ler ON public.bmg_beta_fornecedor_servicos FOR SELECT TO authenticated USING (public.bmg_beta_pode_editar(organization_id));
CREATE POLICY bmg_beta_fornecedor_servicos_criar ON public.bmg_beta_fornecedor_servicos FOR INSERT TO authenticated WITH CHECK (public.bmg_beta_pode_editar(organization_id));
CREATE POLICY bmg_beta_fornecedor_servicos_editar ON public.bmg_beta_fornecedor_servicos FOR UPDATE TO authenticated
  USING (public.bmg_beta_pode_editar(organization_id)) WITH CHECK (public.bmg_beta_pode_editar(organization_id));
CREATE POLICY bmg_beta_fornecedor_tecnicos_ler ON public.bmg_beta_fornecedor_tecnicos FOR SELECT TO authenticated USING (public.bmg_beta_pode_editar(organization_id));
CREATE POLICY bmg_beta_fornecedor_ligacoes_ler ON public.bmg_beta_fornecedor_ligacoes FOR SELECT TO authenticated USING (public.bmg_beta_pode_editar(organization_id));

-- ==============================================================================
-- 3. Peças internas (ninguém as chama de fora)
-- ==============================================================================

-- Quem passou a ser da casa: tem um contrato que não é de prestação de serviços. O fornecedor deixa de ver e de mexer no trabalho dele.
CREATE FUNCTION public.bmg_beta_parceiro_da_casa(p_pessoa uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.pessoas_vinculos v WHERE v.pessoa_id = p_pessoa AND v.estado IN ('activo', 'suspenso') AND v.deleted_at IS NULL
                    AND v.tipo_contrato IS DISTINCT FROM 'prestacao_servicos')
$function$;

-- Um técnico que ainda trabalha pelo fornecedor: aceite, com a ficha ativa, e que não passou a ser da casa.
CREATE FUNCTION public.bmg_beta_parceiro_de_fora(p_tecnico uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.bmg_beta_fornecedor_tecnicos t JOIN public.pessoas p ON p.id = t.pessoa_id AND p.deleted_at IS NULL AND p.estado_registo = 'activo'
                  WHERE t.id = p_tecnico AND t.estado = 'aprovado' AND NOT public.bmg_beta_parceiro_da_casa(t.pessoa_id))
$function$;

-- A ligação de um código, se ainda estiver viva. Sem linha: código errado, velho ou desligado (não se diz qual).
CREATE FUNCTION public.bmg_beta_parceiro_do_codigo(p_codigo text)
RETURNS SETOF public.bmg_beta_fornecedor_ligacoes LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT l.* FROM public.bmg_beta_fornecedor_ligacoes l
    JOIN public.bmg_beta_fornecedores f ON f.id = l.fornecedor_id AND f.deleted_at IS NULL
   WHERE p_codigo ~ '^[0-9a-f]{64}$' AND l.codigo_resumo = encode(sha256(convert_to(p_codigo, 'UTF8')), 'hex')
     AND l.revogada_em IS NULL AND l.ate > now() AND (l.tecnico_id IS NULL OR public.bmg_beta_parceiro_de_fora(l.tecnico_id)) AND public.org_modulo_ativo(l.organization_id, 'bmg_crm')
$function$;

CREATE FUNCTION public.bmg_beta_parceiro_link_interno(p_org uuid, p_fornecedor uuid, p_tecnico uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_codigo text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
BEGIN
  -- dois pedidos ao mesmo tempo não deixam duas ligações vivas
  PERFORM 1 FROM public.bmg_beta_fornecedores f WHERE f.id = p_fornecedor FOR UPDATE;
  UPDATE public.bmg_beta_fornecedor_ligacoes SET revogada_em = now()
   WHERE fornecedor_id = p_fornecedor AND tecnico_id IS NOT DISTINCT FROM p_tecnico AND revogada_em IS NULL;
  INSERT INTO public.bmg_beta_fornecedor_ligacoes (organization_id, fornecedor_id, tecnico_id, codigo_resumo, ate)
  VALUES (p_org, p_fornecedor, p_tecnico, encode(sha256(convert_to(v_codigo, 'UTF8')), 'hex'), now() + interval '365 days');
  RETURN v_codigo;
END;
$function$;

-- Junta um técnico, ou muda os dados de um. Um já aprovado só muda de contactos e de zona; um recusado ou que saiu volta a pedir entrada.
CREATE FUNCTION public.bmg_beta_parceiro_tecnico_gravar(p_org uuid, p_fornecedor uuid, d jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  t         public.bmg_beta_fornecedor_tecnicos%ROWTYPE;
  v_id      uuid := nullif(d ->> 'id', '')::uuid;
  v_nome    text := regexp_replace(btrim(coalesce(d ->> 'nome', '')), '\s+', ' ', 'g');
  v_tel     text := nullif(btrim(coalesce(d ->> 'telefone', '')), '');
  v_email   text := nullif(btrim(coalesce(d ->> 'email', '')), '');
  v_zona    text := nullif(btrim(coalesce(d ->> 'zona', '')), '');
  v_oficios text[] := ARRAY(SELECT DISTINCT left(btrim(x), 80) FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(d -> 'oficios') = 'array' THEN d -> 'oficios' ELSE '[]'::jsonb END) x WHERE btrim(x) <> '' LIMIT 10);
BEGIN
  IF v_email IS NOT NULL AND v_email !~* '^[^@[:space:]?&]+@[^@[:space:]?&]+\.[^@[:space:]?&]+$' THEN
    RAISE EXCEPTION 'BMS702: o email não está bem escrito.' USING ERRCODE = '23514';
  END IF;
  IF v_id IS NOT NULL THEN
    SELECT * INTO t FROM public.bmg_beta_fornecedor_tecnicos x WHERE x.id = v_id AND x.fornecedor_id = p_fornecedor FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMS702: não se encontrou este técnico.' USING ERRCODE = '23514'; END IF;
    IF t.pessoa_id IS NOT NULL AND public.bmg_beta_parceiro_da_casa(t.pessoa_id) THEN
      RAISE EXCEPTION 'BMS705: % já não trabalha por este fornecedor.', t.nome USING ERRCODE = '23514';
    END IF;
    IF t.estado = 'aprovado' THEN
      UPDATE public.bmg_beta_fornecedor_tecnicos SET telefone = v_tel, email = v_email, zona = v_zona WHERE id = t.id;
      -- o email da ficha só muda com a BMG Services: é com ele que se criam acessos
      UPDATE public.pessoas SET telefone_trabalho = v_tel, local_trabalho = v_zona WHERE id = t.pessoa_id;
      RETURN t.id;
    END IF;
  END IF;
  IF v_nome !~ '\S\s\S' OR length(v_nome) > 200 THEN
    RAISE EXCEPTION 'BMS702: escreva o nome e o apelido.' USING ERRCODE = '23514';
  END IF;
  IF v_tel IS NULL THEN
    RAISE EXCEPTION 'BMS702: falta o telefone do técnico.' USING ERRCODE = '23514';
  END IF;
  IF coalesce(d ->> 'servico', '') NOT IN ('limpeza', 'manutencao', 'concierge') THEN
    RAISE EXCEPTION 'BMS702: escolha o serviço que o técnico faz.' USING ERRCODE = '23514';
  END IF;
  IF v_id IS NULL THEN
    IF (SELECT count(*) FROM public.bmg_beta_fornecedor_tecnicos x WHERE x.fornecedor_id = p_fornecedor) >= 100 THEN
      RAISE EXCEPTION 'BMS702: já há 100 técnicos neste fornecedor. Fale com a BMG Services.' USING ERRCODE = '23514';
    END IF;
    INSERT INTO public.bmg_beta_fornecedor_tecnicos (organization_id, fornecedor_id, nome, telefone, email, servico, oficios, zona)
    VALUES (p_org, p_fornecedor, v_nome, v_tel, v_email, d ->> 'servico', v_oficios, v_zona) RETURNING id INTO v_id;
  ELSE
    -- quem já teve ficha volta à mesma empresa
    IF t.pessoa_id IS NOT NULL AND t.servico <> d ->> 'servico' THEN
      RAISE EXCEPTION 'BMS702: este técnico já trabalhou noutro serviço. Junte-o como um técnico novo.' USING ERRCODE = '23514';
    END IF;
    UPDATE public.bmg_beta_fornecedor_tecnicos
       SET nome = CASE WHEN t.pessoa_id IS NULL THEN v_nome ELSE nome END, telefone = v_tel, email = v_email, servico = d ->> 'servico', oficios = CASE WHEN d ? 'oficios' THEN v_oficios ELSE oficios END, zona = v_zona,
           estado = 'por_aprovar', motivo = NULL
     WHERE id = t.id;
  END IF;
  RETURN v_id;
END;
$function$;

-- Um técnico deixa de vir: o que tinha por fazer volta para «Por atribuir», a ficha arquiva-se e a ligação dele deixa de abrir.
CREATE FUNCTION public.bmg_beta_parceiro_tecnico_sair(p_tecnico uuid, p_motivo text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  t   public.bmg_beta_fornecedor_tecnicos%ROWTYPE;
  v_n integer := 0;
BEGIN
  SELECT * INTO t FROM public.bmg_beta_fornecedor_tecnicos x WHERE x.id = p_tecnico FOR UPDATE;
  -- quem entretanto passou a ser da casa fica com o seu trabalho, as rotinas e a ficha: só sai da lista do fornecedor
  IF t.estado = 'aprovado' AND NOT public.bmg_beta_parceiro_da_casa(t.pessoa_id) THEN
    -- a mesma ordem de bmg_beta_rotinas_tecnico e de bmg_beta_atribuir_tarefa: rotinas, tarefas e só depois a pessoa. Quem estiver a começar um serviço acaba primeiro.
    PERFORM 1 FROM public.bmg_beta_rotinas x WHERE x.tecnico_pessoa_id = t.pessoa_id ORDER BY x.id FOR UPDATE;
    PERFORM 1 FROM public.bmg_beta_tarefas x WHERE x.tecnico_pessoa_id = t.pessoa_id AND x.estado IN ('atribuida', 'em_curso') AND x.deleted_at IS NULL ORDER BY x.id FOR UPDATE;
    PERFORM pg_advisory_xact_lock(hashtext('bmg_beta_tecnico:' || t.pessoa_id::text));
    IF EXISTS (SELECT 1 FROM public.bmg_beta_tarefas x WHERE x.tecnico_pessoa_id = t.pessoa_id AND x.estado = 'em_curso' AND x.deleted_at IS NULL) THEN
      RAISE EXCEPTION 'BMS705: % tem um serviço a decorrer. Espere que acabe.', t.nome USING ERRCODE = '23514';
    END IF;
    UPDATE public.bmg_beta_rotinas SET tecnico_pessoa_id = NULL WHERE tecnico_pessoa_id = t.pessoa_id;
    UPDATE public.bmg_beta_tarefas SET tecnico_pessoa_id = NULL, tecnico_nome = NULL, atribuida_em = NULL, estado = 'por_atribuir',
           devolvida_em = now(), devolvida_por = left(t.nome, 200), devolvida_motivo = 'O técnico deixou de trabalhar connosco.'
     WHERE tecnico_pessoa_id = t.pessoa_id AND estado = 'atribuida' AND deleted_at IS NULL;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    UPDATE public.pessoas_vinculos SET estado = 'terminado', data_fim = greatest(data_inicio, current_date)
     WHERE pessoa_id = t.pessoa_id AND organization_id = t.empresa_id AND tipo_contrato = 'prestacao_servicos' AND estado IN ('activo', 'suspenso') AND deleted_at IS NULL;
    UPDATE public.pessoas SET estado_registo = 'arquivado' WHERE id = t.pessoa_id
       AND NOT EXISTS (SELECT 1 FROM public.pessoas_vinculos v WHERE v.pessoa_id = t.pessoa_id AND v.estado <> 'terminado' AND v.deleted_at IS NULL);
  END IF;
  UPDATE public.bmg_beta_fornecedor_ligacoes SET revogada_em = now() WHERE tecnico_id = t.id AND revogada_em IS NULL;
  UPDATE public.bmg_beta_fornecedor_tecnicos SET estado = 'fora', motivo = left(nullif(btrim(coalesce(p_motivo, '')), ''), 1000) WHERE id = t.id;
  RETURN v_n;
END;
$function$;

-- As regras de bmg_beta_atribuir_tarefa, para o fornecedor passar um serviço de um técnico seu para outro.
CREATE FUNCTION public.bmg_beta_parceiro_passar(p_tarefa uuid, p_pessoa uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  t     public.bmg_beta_tarefas%ROWTYPE;
  v     record;
  v_fim timestamptz;
BEGIN
  SELECT * INTO t FROM public.bmg_beta_tarefas x WHERE x.id = p_tarefa FOR UPDATE;
  PERFORM pg_advisory_xact_lock(hashtext('bmg_beta_tecnico:' || p_pessoa::text));
  SELECT x.nome, x.empresa_id INTO v FROM public.bmg_beta_tecnico_da_mae(t.organization_id, p_pessoa) x;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMS705: esse técnico já não está ativo.' USING ERRCODE = '23514'; END IF;
  v_fim := t.inicio_previsto + make_interval(mins => t.duracao_min);
  IF EXISTS (SELECT 1 FROM public.pessoas_ausencias_dias d WHERE d.pessoa_id = p_pessoa AND d.estado = 'aprovado'
                AND d.data BETWEEN (t.inicio_previsto AT TIME ZONE 'Europe/Lisbon')::date AND ((v_fim - interval '1 second') AT TIME ZONE 'Europe/Lisbon')::date
              GROUP BY d.data HAVING sum(d.fraccao_dia) >= 1) THEN
    RAISE EXCEPTION 'BMS103: % está ausente nesse dia.', v.nome USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_beta_tarefas o WHERE o.tecnico_pessoa_id = p_pessoa AND o.id <> t.id AND o.deleted_at IS NULL AND o.estado IN ('atribuida', 'em_curso')
                AND o.inicio_previsto < v_fim AND o.inicio_previsto + make_interval(mins => o.duracao_min) > t.inicio_previsto) THEN
    RAISE EXCEPTION 'BMS103: % já tem outro serviço a essa hora.', v.nome USING ERRCODE = '23514';
  END IF;
  UPDATE public.bmg_beta_tarefas SET tecnico_pessoa_id = p_pessoa, tecnico_nome = left(v.nome, 200), atribuida_em = now(), estado = 'atribuida', empresa_responsavel_id = v.empresa_id WHERE id = t.id;
END;
$function$;

-- ==============================================================================
-- 4. O que a BMG Services faz
-- ==============================================================================

CREATE FUNCTION public.bmg_beta_parceiro_link(p_fornecedor uuid, p_tecnico uuid DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_org uuid;
BEGIN
  SELECT f.organization_id INTO v_org FROM public.bmg_beta_fornecedores f WHERE f.id = p_fornecedor AND f.deleted_at IS NULL;
  IF v_org IS NULL OR NOT public.bmg_beta_pode_editar(v_org) THEN
    RAISE EXCEPTION 'BMS104: só a BMG Services cria esta ligação.' USING ERRCODE = '42501';
  END IF;
  IF p_tecnico IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.bmg_beta_fornecedor_tecnicos t WHERE t.id = p_tecnico AND t.fornecedor_id = p_fornecedor AND public.bmg_beta_parceiro_de_fora(t.id)) THEN
    RAISE EXCEPTION 'BMS705: esta ligação é só para técnicos aceites, com ficha ativa e que ainda trabalham pelo fornecedor.' USING ERRCODE = '23514';
  END IF;
  RETURN public.bmg_beta_parceiro_link_interno(v_org, p_fornecedor, p_tecnico);
END;
$function$;

-- Desligar o fornecedor desliga também as agendas dos técnicos dele: foi ele que as mandou, e pode ter ficado com elas.
CREATE FUNCTION public.bmg_beta_parceiro_desligar(p_fornecedor uuid, p_tecnico uuid DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_org uuid;
BEGIN
  SELECT f.organization_id INTO v_org FROM public.bmg_beta_fornecedores f WHERE f.id = p_fornecedor;
  IF v_org IS NULL OR NOT public.bmg_beta_pode_editar(v_org) THEN
    RAISE EXCEPTION 'BMS104: só a BMG Services desliga esta ligação.' USING ERRCODE = '42501';
  END IF;
  UPDATE public.bmg_beta_fornecedor_ligacoes SET revogada_em = now()
   WHERE fornecedor_id = p_fornecedor AND (p_tecnico IS NULL OR tecnico_id = p_tecnico) AND revogada_em IS NULL;
  RETURN FOUND;
END;
$function$;

CREATE FUNCTION public.bmg_beta_parceiro_tecnico_juntar(p_fornecedor uuid, p_dados jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_org uuid;
BEGIN
  SELECT f.organization_id INTO v_org FROM public.bmg_beta_fornecedores f WHERE f.id = p_fornecedor AND f.deleted_at IS NULL;
  IF v_org IS NULL OR NOT public.bmg_beta_pode_editar(v_org) THEN
    RAISE EXCEPTION 'BMS104: sem permissão para mudar este fornecedor.' USING ERRCODE = '42501';
  END IF;
  RETURN public.bmg_beta_parceiro_tecnico_gravar(v_org, p_fornecedor, coalesce(p_dados, '{}'::jsonb));
END;
$function$;

-- Aceitar um técnico cria-lhe a ficha: por isso pede também a permissão de editar pessoas (na empresa do serviço ou na BMG Services).
CREATE FUNCTION public.bmg_beta_parceiro_tecnico_decidir(p_tecnico uuid, p_aceitar boolean, p_motivo text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  t         public.bmg_beta_fornecedor_tecnicos%ROWTYPE;
  v_uid     uuid := (SELECT auth.uid());
  v_u       uuid;
  v_empresa uuid;
  v_cargo   record;
  v_pessoa  uuid;
  v_outro   text;
  v_hoje    date := (now() AT TIME ZONE 'Europe/Lisbon')::date;
  v_tel     text;
  o         text;
BEGIN
  SELECT * INTO t FROM public.bmg_beta_fornecedor_tecnicos x WHERE x.id = p_tecnico FOR UPDATE;
  IF t.id IS NULL OR NOT public.bmg_beta_pode_editar(t.organization_id) THEN
    RAISE EXCEPTION 'BMS104: só a BMG Services aceita técnicos.' USING ERRCODE = '42501';
  END IF;
  IF t.estado <> 'por_aprovar' THEN
    RAISE EXCEPTION 'BMS705: este técnico já foi decidido.' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.bmg_beta_fornecedores f WHERE f.id = t.fornecedor_id AND f.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'BMS705: este fornecedor já foi apagado.' USING ERRCODE = '23514';
  END IF;
  IF p_aceitar IS NOT TRUE THEN
    IF nullif(btrim(coalesce(p_motivo, '')), '') IS NULL THEN
      RAISE EXCEPTION 'BMS702: diga porquê, para o fornecedor saber.' USING ERRCODE = '23514';
    END IF;
    UPDATE public.bmg_beta_fornecedor_tecnicos SET estado = 'recusado', motivo = left(btrim(p_motivo), 1000), decidido_em = now(), decidido_por = v_uid WHERE id = t.id;
    RETURN NULL;
  END IF;

  SELECT h.child_org_id INTO v_empresa FROM public.anew_hierarchy h JOIN public.org_perfil op ON op.organization_id = h.child_org_id AND op.tipo_negocio = t.servico
   WHERE h.parent_org_id = t.organization_id AND lower(h.relationship_type) = 'parent_of' LIMIT 1;
  v_empresa := coalesce(t.empresa_id, v_empresa);
  IF v_empresa IS NULL THEN
    RAISE EXCEPTION 'BMS703: não há nenhuma empresa do grupo para este serviço.' USING ERRCODE = '23514';
  END IF;
  IF NOT (public.is_system_admin_user(v_uid) OR public.has_anew_permission_in_org(v_uid, 'hr.pessoas.edit', v_empresa) OR public.has_anew_permission_in_org(v_uid, 'hr.pessoas.edit', t.organization_id)) THEN
    RAISE EXCEPTION 'BMS104: aceitar um técnico cria-lhe uma ficha. Falta-te a permissão para editar pessoas.' USING ERRCODE = '42501';
  END IF;
  SELECT u.id INTO v_u FROM public.anew_users u WHERE u.auth_user_id = v_uid AND u.deleted_at IS NULL LIMIT 1;

  IF t.pessoa_id IS NOT NULL THEN
    -- já cá trabalhou: reabre-se a mesma ficha, com um contrato novo
    v_pessoa := t.pessoa_id;
    IF public.bmg_beta_parceiro_da_casa(v_pessoa) THEN
      RAISE EXCEPTION 'BMS704: % já tem contrato com a casa. Não volta a entrar pelo fornecedor.', t.nome USING ERRCODE = '23514';
    END IF;
    -- o email da ficha não muda com o que o fornecedor escreveu: é com ele que se criam acessos
    UPDATE public.pessoas SET estado_registo = 'activo', telefone_trabalho = t.telefone, local_trabalho = t.zona WHERE id = v_pessoa;
  ELSE
    -- a mesma pessoa não fica com duas fichas
    v_tel := right(regexp_replace(t.telefone, '\D', '', 'g'), 9);
    SELECT p.nome_completo INTO v_outro FROM public.pessoas p
     WHERE p.organization_id = v_empresa AND p.deleted_at IS NULL AND p.estado_registo = 'activo'
       AND (lower(p.nome_completo) = lower(t.nome) OR (length(v_tel) = 9 AND right(regexp_replace(coalesce(p.telefone_trabalho, ''), '\D', '', 'g'), 9) = v_tel)) LIMIT 1;
    IF v_outro IS NOT NULL THEN
      RAISE EXCEPTION 'BMS704: já há uma ficha com este nome ou este telefone nessa empresa: %.', v_outro USING ERRCODE = '23514';
    END IF;
    SELECT c.id, c.nome INTO v_cargo FROM public.hr_cargos c
     WHERE c.organization_id = v_empresa AND c.activo AND c.deleted_at IS NULL AND c.tecnico_obra AND c.nome ~* 'subempreit|subcontrat|extern'
     ORDER BY c.created_at LIMIT 1;
    IF v_cargo.id IS NULL THEN
      IF EXISTS (SELECT 1 FROM public.hr_cargos c WHERE c.organization_id = v_empresa AND public.hr_cargo_nome_chave(c.nome) = public.hr_cargo_nome_chave('Técnico externo')) THEN
        RAISE EXCEPTION 'BMS703: a função «Técnico externo» está desligada nos recursos humanos. Volta a ligá-la, com «técnico de obra».' USING ERRCODE = '23514';
      END IF;
      INSERT INTO public.hr_cargos (organization_id, nome, salario_base, tecnico_obra, created_by) VALUES (v_empresa, 'Técnico externo', 0, true, v_u) RETURNING id, nome INTO v_cargo;
    END IF;
    INSERT INTO public.pessoas (organization_id, primeiro_nome, apelido, telefone_trabalho, email_trabalho, cargo, cargo_id, local_trabalho, data_admissao, created_by)
    VALUES (v_empresa, split_part(t.nome, ' ', 1), btrim(substr(t.nome, length(split_part(t.nome, ' ', 1)) + 1)), t.telefone, t.email, v_cargo.nome, v_cargo.id, t.zona, v_hoje, v_u)
    RETURNING id INTO v_pessoa;
  END IF;
  INSERT INTO public.pessoas_vinculos (pessoa_id, organization_id, tipo_contrato, data_inicio, estado, created_by)
  SELECT v_pessoa, v_empresa, 'prestacao_servicos', v_hoje, 'activo', v_u
   WHERE NOT EXISTS (SELECT 1 FROM public.pessoas_vinculos x WHERE x.pessoa_id = v_pessoa AND x.estado IN ('activo', 'suspenso') AND x.deleted_at IS NULL);
  FOREACH o IN ARRAY t.oficios LOOP
    INSERT INTO public.ops_skill (organization_id, nome) SELECT v_empresa, o
     WHERE NOT EXISTS (SELECT 1 FROM public.ops_skill s WHERE s.organization_id = v_empresa AND lower(s.nome) = lower(o)) ON CONFLICT DO NOTHING;
  END LOOP;
  INSERT INTO public.pessoas_oficios (organization_id, pessoa_id, skill_id, created_by)
  SELECT DISTINCT ON (lower(s.nome)) v_empresa, v_pessoa, s.id, v_u FROM public.ops_skill s
   WHERE s.organization_id = v_empresa AND lower(s.nome) IN (SELECT lower(x) FROM unnest(t.oficios) x) ORDER BY lower(s.nome), s.id
  ON CONFLICT DO NOTHING;
  IF NOT public.fn_rh_pessoa_tecnica(v_empresa, v_pessoa) THEN
    RAISE EXCEPTION 'BMS703: a ficha ficou criada, mas os recursos humanos não a reconhecem como técnico. Nada foi gravado.' USING ERRCODE = '23514';
  END IF;
  UPDATE public.bmg_beta_fornecedor_tecnicos SET estado = 'aprovado', motivo = NULL, pessoa_id = v_pessoa, empresa_id = v_empresa, decidido_em = now(), decidido_por = v_uid WHERE id = t.id;
  RETURN v_pessoa;
END;
$function$;

-- Devolve quantos serviços ficaram por atribuir.
CREATE FUNCTION public.bmg_beta_parceiro_tecnico_retirar(p_tecnico uuid, p_motivo text DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_org uuid;
BEGIN
  SELECT t.organization_id INTO v_org FROM public.bmg_beta_fornecedor_tecnicos t WHERE t.id = p_tecnico;
  IF v_org IS NULL OR NOT public.bmg_beta_pode_editar(v_org) THEN
    RAISE EXCEPTION 'BMS104: só a BMG Services retira técnicos.' USING ERRCODE = '42501';
  END IF;
  RETURN public.bmg_beta_parceiro_tecnico_sair(p_tecnico, p_motivo);
END;
$function$;

-- ==============================================================================
-- 5. O portal: o que se vê
-- ==============================================================================

-- Os edifícios que um técnico pode abrir em 3D: onde tem um serviço a decorrer, por fazer até daqui a duas semanas (atrasados também), ou feito desde ontem.
CREATE FUNCTION public.bmg_beta_parceiro_edificios(p_org uuid, p_pessoa uuid)
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT DISTINCT x.edificio_id FROM public.bmg_beta_tarefas x
   WHERE x.organization_id = p_org AND x.tecnico_pessoa_id = p_pessoa AND x.deleted_at IS NULL
     AND (x.estado = 'em_curso' OR (x.estado = 'atribuida' AND x.inicio_previsto < now() + interval '14 days')
       OR (x.estado = 'concluida' AND x.inicio_previsto BETWEEN now() - interval '36 hours' AND now() + interval '14 days'))
$function$;

-- O que um fornecedor vê no portal dele. Interna: quem chama já confirmou de quem é a ligação.
CREATE FUNCTION public.bmg_beta_parceiro_vista(p_org uuid, p_fornecedor uuid, p_ate timestamptz)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_de  timestamptz := now() - interval '60 days';
  v_ate timestamptz := now() + interval '35 days';
BEGIN
  RETURN jsonb_build_object('quem', 'fornecedor', 'org', p_org, 'ate', p_ate,
    'fornecedor', (SELECT jsonb_build_object('id', f.id, 'nome', f.nome, 'tipo', f.tipo, 'contacto_nome', f.contacto_nome, 'email', f.email, 'telefone', f.telefone, 'zona', f.zona)
      FROM public.bmg_beta_fornecedores f WHERE f.id = p_fornecedor),
    'servicos', coalesce((SELECT jsonb_agg(jsonb_build_object('id', s.id, 'servico', s.servico, 'nome', s.nome, 'preco', s.preco, 'unidade', s.unidade, 'estado', s.estado, 'motivo', s.motivo)
        ORDER BY s.created_at) FROM public.bmg_beta_fornecedor_servicos s WHERE s.fornecedor_id = p_fornecedor AND s.deleted_at IS NULL), '[]'::jsonb),
    'tecnicos', coalesce((SELECT jsonb_agg(jsonb_build_object('id', x.id, 'pessoa_id', x.pessoa_id, 'nome', x.nome, 'telefone', x.telefone, 'email', x.email, 'servico', x.servico,
        'oficios', to_jsonb(x.oficios), 'zona', x.zona, 'motivo', x.motivo,
        -- quem passou a ser da casa, ou ficou sem ficha ativa, já não é da equipa dele
        'estado', CASE WHEN x.estado = 'aprovado' AND NOT public.bmg_beta_parceiro_de_fora(x.id) THEN 'fora' ELSE x.estado END,
        'ligacao', (SELECT jsonb_build_object('created_at', g.created_at, 'ultima_visita_em', g.ultima_visita_em) FROM public.bmg_beta_fornecedor_ligacoes g
                     WHERE g.tecnico_id = x.id AND g.revogada_em IS NULL AND g.ate > now())) ORDER BY x.nome)
      FROM public.bmg_beta_fornecedor_tecnicos x WHERE x.fornecedor_id = p_fornecedor), '[]'::jsonb),
    'tarefas', coalesce((SELECT jsonb_agg(jsonb_build_object('id', x.id, 'titulo', x.titulo, 'servico', x.servico, 'inicio_previsto', x.inicio_previsto, 'duracao_min', x.duracao_min,
        'estado', x.estado, 'pessoa_id', x.tecnico_pessoa_id, 'tecnico_nome', x.tecnico_nome, 'checkin_em', x.checkin_em, 'checkout_em', x.checkout_em, 'notas_fecho', x.notas_fecho,
        'edificio', x.edificio, 'morada', x.morada) ORDER BY x.inicio_previsto)
      FROM (SELECT y.*, e.nome AS edificio, e.morada FROM public.bmg_beta_tarefas y JOIN public.bmg_beta_fornecedor_tecnicos p ON p.pessoa_id = y.tecnico_pessoa_id AND p.fornecedor_id = p_fornecedor AND public.bmg_beta_parceiro_de_fora(p.id)
              JOIN public.bmg_beta_edificios e ON e.id = y.edificio_id
             WHERE y.organization_id = p_org AND y.deleted_at IS NULL AND y.estado IN ('atribuida', 'em_curso', 'concluida')
               AND (y.estado = 'em_curso' OR y.inicio_previsto BETWEEN v_de AND v_ate OR (y.estado = 'atribuida' AND y.inicio_previsto < v_de))
             ORDER BY y.inicio_previsto DESC LIMIT 2000) x), '[]'::jsonb));
END;
$function$;

CREATE FUNCTION public.bmg_beta_parceiro_ver(p_codigo text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  l     public.bmg_beta_fornecedor_ligacoes%ROWTYPE;
  t     public.bmg_beta_fornecedor_tecnicos%ROWTYPE;
  v_eds uuid[];
  v_de  timestamptz := now() - interval '60 days';
  v_ate timestamptz := now() + interval '35 days';
BEGIN
  SELECT * INTO l FROM public.bmg_beta_parceiro_do_codigo(p_codigo);
  IF l.id IS NULL THEN
    RAISE EXCEPTION 'BMS701: esta ligação já não está ativa. Peça uma nova à BMG Services.' USING ERRCODE = '42501';
  END IF;
  IF NOT public.bmg_beta_membro(l.organization_id) THEN
    UPDATE public.bmg_beta_fornecedor_ligacoes SET ultima_visita_em = now() WHERE id = l.id AND (ultima_visita_em IS NULL OR ultima_visita_em < now() - interval '15 minutes');
  END IF;

  IF l.tecnico_id IS NOT NULL THEN
    SELECT * INTO t FROM public.bmg_beta_fornecedor_tecnicos x WHERE x.id = l.tecnico_id;
    v_eds := ARRAY(SELECT public.bmg_beta_parceiro_edificios(l.organization_id, t.pessoa_id));
    RETURN jsonb_build_object('quem', 'tecnico', 'org', l.organization_id, 'pessoa_id', t.pessoa_id, 'nome', t.nome,
      'fornecedor', (SELECT f.nome FROM public.bmg_beta_fornecedores f WHERE f.id = l.fornecedor_id),
      'tecnicos', jsonb_build_array(jsonb_build_object('pessoa_id', t.pessoa_id, 'nome', t.nome, 'empresa_id', t.empresa_id,
        'empresa_nome', (SELECT o.name FROM public.anew_organizations o WHERE o.id = t.empresa_id), 'cargo', NULL, 'oficios', to_jsonb(t.oficios), 'zona', t.zona,
        'telefone', t.telefone, 'subcontratado', true, 'custo_hora', NULL, 'sou_eu', true)),
      'tarefas', coalesce((SELECT jsonb_agg(jsonb_build_object('id', x.id, 'organization_id', x.organization_id, 'cliente_id', x.cliente_id, 'edificio_id', x.edificio_id,
          'ativo_id', x.ativo_id, 'origem', x.origem, 'rotina_id', x.rotina_id, 'pedido_id', x.pedido_id, 'servico', x.servico, 'titulo', x.titulo, 'descricao', x.descricao,
          'especialidade', x.especialidade, 'empresa_responsavel_id', x.empresa_responsavel_id, 'inicio_previsto', x.inicio_previsto, 'duracao_min', x.duracao_min,
          'estado', x.estado, 'tecnico_pessoa_id', x.tecnico_pessoa_id, 'tecnico_nome', x.tecnico_nome, 'recebida_em', x.recebida_em, 'checkin_em', x.checkin_em,
          'checkin_distancia_m', x.checkin_distancia_m, 'checkout_em', x.checkout_em, 'notas_fecho', x.notas_fecho, 'fotos_fecho', '[]'::jsonb, 'n_fotos', cardinality(x.fotos_fecho)))
        FROM (SELECT y.* FROM public.bmg_beta_tarefas y WHERE y.organization_id = l.organization_id AND y.tecnico_pessoa_id = t.pessoa_id AND y.deleted_at IS NULL
                 AND y.estado IN ('atribuida', 'em_curso', 'concluida') AND (y.estado = 'em_curso' OR y.inicio_previsto BETWEEN v_de AND v_ate OR (y.estado = 'atribuida' AND y.inicio_previsto < v_de))
               ORDER BY y.inicio_previsto DESC LIMIT 1000) x), '[]'::jsonb),
      -- a morada de tudo o que tem na agenda; o 3D e os equipamentos só dos edifícios de agora
      'edificios', coalesce((SELECT jsonb_agg(jsonb_build_object('id', e.id, 'organization_id', e.organization_id, 'cliente_id', e.cliente_id, 'nome', e.nome, 'sigla', e.sigla,
          'morada', e.morada, 'latitude', e.latitude, 'longitude', e.longitude, 'created_at', e.created_at))
        FROM public.bmg_beta_edificios e WHERE e.deleted_at IS NULL AND e.id IN (SELECT y.edificio_id FROM public.bmg_beta_tarefas y
               WHERE y.organization_id = l.organization_id AND y.tecnico_pessoa_id = t.pessoa_id AND y.deleted_at IS NULL AND y.estado IN ('atribuida', 'em_curso', 'concluida')
                 AND (y.estado = 'em_curso' OR y.inicio_previsto BETWEEN v_de AND v_ate OR (y.estado = 'atribuida' AND y.inicio_previsto < v_de)))), '[]'::jsonb),
      'ativos', coalesce((SELECT jsonb_agg(jsonb_build_object('id', a.id, 'organization_id', a.organization_id, 'edificio_id', a.edificio_id, 'codigo', a.codigo, 'nome', a.nome,
          'tipo', a.tipo, 'categoria', a.categoria, 'subcategoria', a.subcategoria, 'piso', a.piso, 'espaco_id', a.espaco_id, 'pos_x', a.pos_x, 'pos_y', a.pos_y, 'pos_z', a.pos_z,
          'incluido_contrato', a.incluido_contrato, 'criticidade', a.criticidade, 'estado', a.estado, 'marca', a.marca, 'modelo', a.modelo, 'uso', a.uso, 'area_m2', a.area_m2,
          'tipo_posto', a.tipo_posto, 'horario', a.horario, 'negocio_id', NULL, 'created_at', a.created_at))
        FROM (SELECT y.* FROM public.bmg_beta_ativos y WHERE y.edificio_id = ANY (v_eds) AND y.deleted_at IS NULL ORDER BY y.nome LIMIT 5000) a), '[]'::jsonb),
      'clientes', coalesce((SELECT jsonb_agg(jsonb_build_object('id', c.id, 'nome', c.nome)) FROM public.bmg_beta_clientes c
        WHERE c.id IN (SELECT y.cliente_id FROM public.bmg_beta_tarefas y WHERE y.tecnico_pessoa_id = t.pessoa_id AND y.organization_id = l.organization_id AND y.deleted_at IS NULL
                          AND (y.estado = 'em_curso' OR y.inicio_previsto BETWEEN v_de AND v_ate OR (y.estado = 'atribuida' AND y.inicio_previsto < v_de)))), '[]'::jsonb));
  END IF;

  RETURN public.bmg_beta_parceiro_vista(l.organization_id, l.fornecedor_id, l.ate);
END;
$function$;

CREATE FUNCTION public.bmg_beta_parceiro_planta(p_codigo text, p_edificio uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  l public.bmg_beta_fornecedor_ligacoes%ROWTYPE;
BEGIN
  SELECT * INTO l FROM public.bmg_beta_parceiro_do_codigo(p_codigo);
  IF l.tecnico_id IS NULL OR p_edificio IS NULL
     OR p_edificio NOT IN (SELECT public.bmg_beta_parceiro_edificios(l.organization_id, (SELECT t.pessoa_id FROM public.bmg_beta_fornecedor_tecnicos t WHERE t.id = l.tecnico_id))) THEN
    RAISE EXCEPTION 'BMS701: não tem serviços marcados neste edifício.' USING ERRCODE = '42501';
  END IF;
  RETURN (SELECT jsonb_build_object('dados', p.dados, 'versao', p.versao) FROM public.bmg_beta_plantas p WHERE p.edificio_id = p_edificio);
END;
$function$;

-- ==============================================================================
-- 6. O portal: o que se faz
-- ==============================================================================
CREATE FUNCTION public.bmg_beta_parceiro_agir(p_codigo text, p_acao text, p_dados jsonb DEFAULT '{}'::jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  l         public.bmg_beta_fornecedor_ligacoes%ROWTYPE;
  t         public.bmg_beta_tarefas%ROWTYPE;
  eu        public.bmg_beta_fornecedor_tecnicos%ROWTYPE;
  d         jsonb := coalesce(p_dados, '{}'::jsonb);
  v_id      uuid := nullif(d ->> 'id', '')::uuid;
  v_tarefa  uuid := nullif(d ->> 'tarefa_id', '')::uuid;
  v_motivo  text := left(nullif(btrim(coalesce(d ->> 'motivo', '')), ''), 1000);
  v_notas   text := nullif(btrim(coalesce(d ->> 'notas', '')), '');
  v_nome    text := btrim(coalesce(d ->> 'nome', ''));
  v_preco   numeric;
  v_lat     numeric; v_lng numeric; v_ed record; v_dist integer; v_fotos text[]; v_txt text;
BEGIN
  SELECT * INTO l FROM public.bmg_beta_parceiro_do_codigo(p_codigo);
  IF l.id IS NULL THEN
    RAISE EXCEPTION 'BMS701: esta ligação já não está ativa. Peça uma nova à BMG Services.' USING ERRCODE = '42501';
  END IF;

  -- a tarefa tem de ser de quem abriu a ligação: do próprio técnico, ou de um técnico deste fornecedor
  IF p_acao IN ('vista', 'comecar', 'foto', 'terminar', 'devolver', 'passar') THEN
    SELECT x.* INTO t FROM public.bmg_beta_tarefas x
     WHERE x.id = v_tarefa AND x.organization_id = l.organization_id AND x.deleted_at IS NULL
       AND EXISTS (SELECT 1 FROM public.bmg_beta_fornecedor_tecnicos p WHERE p.pessoa_id = x.tecnico_pessoa_id AND p.fornecedor_id = l.fornecedor_id AND (l.tecnico_id IS NULL OR p.id = l.tecnico_id) AND public.bmg_beta_parceiro_de_fora(p.id))
       FOR UPDATE;
    IF t.id IS NULL THEN
      RAISE EXCEPTION 'BMS701: este serviço já não está na sua agenda.' USING ERRCODE = '42501';
    END IF;
  END IF;

  IF p_acao = 'devolver' THEN
    IF t.estado <> 'atribuida' THEN
      RAISE EXCEPTION 'BMS105: um serviço «%» já não se devolve.', public.bmg_beta_nome_estado(t.estado) USING ERRCODE = '23514';
    END IF;
    IF v_motivo IS NULL THEN
      RAISE EXCEPTION 'BMS702: diga porque não pode ir.' USING ERRCODE = '23514';
    END IF;
    UPDATE public.bmg_beta_tarefas SET tecnico_pessoa_id = NULL, tecnico_nome = NULL, atribuida_em = NULL, estado = 'por_atribuir',
           devolvida_em = now(), devolvida_por = left(t.tecnico_nome, 200), devolvida_motivo = v_motivo WHERE id = t.id;
    RETURN '{}'::jsonb;
  END IF;

  -- ---------- o técnico ----------
  IF l.tecnico_id IS NOT NULL THEN
    SELECT * INTO eu FROM public.bmg_beta_fornecedor_tecnicos x WHERE x.id = l.tecnico_id;
    IF p_acao = 'vista' THEN
      UPDATE public.bmg_beta_tarefas SET recebida_em = now() WHERE id = t.id AND recebida_em IS NULL AND estado = 'atribuida';
      RETURN jsonb_build_object('recebida_em', now());

    ELSIF p_acao = 'comecar' THEN
      IF t.estado <> 'atribuida' THEN
        RAISE EXCEPTION 'BMS105: um serviço «%» não começa.', public.bmg_beta_nome_estado(t.estado) USING ERRCODE = '23514';
      END IF;
      IF now() < t.inicio_previsto - interval '3 hours' THEN
        RAISE EXCEPTION 'BMS105: ainda é cedo para começar. Pode fazer o check-in a partir das % do dia %.',
          to_char((t.inicio_previsto - interval '3 hours') AT TIME ZONE 'Europe/Lisbon', 'HH24:MI'), to_char((t.inicio_previsto - interval '3 hours') AT TIME ZONE 'Europe/Lisbon', 'FMDD') USING ERRCODE = '23514';
      END IF;
      v_lat := (d ->> 'lat')::numeric; v_lng := (d ->> 'lng')::numeric;
      IF v_lat IS NULL OR v_lng IS NULL OR v_lat NOT BETWEEN -90 AND 90 OR v_lng NOT BETWEEN -180 AND 180 THEN
        RAISE EXCEPTION 'BMS107: ligue a localização do telemóvel para começar.' USING ERRCODE = '23514';
      END IF;
      SELECT e.latitude, e.longitude INTO v_ed FROM public.bmg_beta_edificios e WHERE e.id = t.edificio_id;
      IF v_ed.latitude IS NOT NULL AND v_ed.longitude IS NOT NULL THEN
        v_dist := public.bmg_beta_distancia_m(v_lat, v_lng, v_ed.latitude, v_ed.longitude);
        IF v_dist > 50 THEN
          RAISE EXCEPTION 'BMS101: está a % m do edifício. Para começar, tem de estar a menos de 50 m.', v_dist USING ERRCODE = '23514';
        END IF;
      END IF;
      UPDATE public.bmg_beta_tarefas SET estado = 'em_curso', checkin_em = now(), checkin_distancia_m = v_dist, recebida_em = coalesce(recebida_em, now()) WHERE id = t.id;
      RETURN jsonb_build_object('distancia_m', v_dist);

    ELSIF p_acao = 'foto' THEN
      IF t.estado <> 'em_curso' THEN
        RAISE EXCEPTION 'BMS105: as fotos juntam-se com o serviço a decorrer.' USING ERRCODE = '23514';
      END IF;
      -- contam as que chegaram: quem tem má rede tenta várias vezes a mesma. Os pedidos têm um teto largo, só contra abusos.
      IF (SELECT count(*) FROM public.bmg_beta_fotos_externas f JOIN storage.objects so ON so.bucket_id = 'bmg-beta-fotos' AND so.name = f.caminho WHERE f.tarefa_id = t.id) >= 60
         OR (SELECT count(*) FROM public.bmg_beta_fotos_externas f WHERE f.tarefa_id = t.id) >= 600 THEN
        RAISE EXCEPTION 'BMS102: este serviço já tem demasiadas fotos. Fale com o seu responsável.' USING ERRCODE = '23514';
      END IF;
      INSERT INTO public.bmg_beta_fotos_externas (caminho, tarefa_id, tecnico_id)
      VALUES ('externas/' || t.organization_id::text || '/' || t.id::text || '/' || gen_random_uuid()::text || '.jpg', t.id, eu.id) RETURNING caminho INTO v_txt;
      RETURN jsonb_build_object('caminho', v_txt);

    ELSIF p_acao = 'terminar' THEN
      IF t.estado <> 'em_curso' THEN
        RAISE EXCEPTION 'BMS105: um serviço «%» não se fecha.', public.bmg_beta_nome_estado(t.estado) USING ERRCODE = '23514';
      END IF;
      v_fotos := ARRAY(SELECT DISTINCT x FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(d -> 'fotos') = 'array' THEN d -> 'fotos' ELSE '[]'::jsonb END) x);
      IF v_notas IS NULL OR cardinality(v_fotos) = 0 THEN
        RAISE EXCEPTION 'BMS102: para fechar, junte as notas e pelo menos uma foto.' USING ERRCODE = '23514';
      END IF;
      IF length(v_notas) > 4000 OR cardinality(v_fotos) > 20 THEN
        RAISE EXCEPTION 'BMS102: as notas vão até 4000 letras e as fotos até 20.' USING ERRCODE = '23514';
      END IF;
      -- só fotos que a base autorizou para esta tarefa e que chegaram mesmo, e que são imagens
      IF EXISTS (SELECT 1 FROM unnest(v_fotos) x
                  WHERE NOT EXISTS (SELECT 1 FROM public.bmg_beta_fotos_externas f JOIN storage.objects so ON so.bucket_id = 'bmg-beta-fotos' AND so.name = f.caminho
                                     WHERE f.caminho = x AND f.tarefa_id = t.id AND coalesce(so.metadata ->> 'mimetype', '') LIKE 'image/%')) THEN
        RAISE EXCEPTION 'BMS102: uma das fotos não chegou. Tente juntá-la de novo.' USING ERRCODE = '23514';
      END IF;
      UPDATE public.bmg_beta_tarefas SET estado = 'concluida', checkout_em = now(), notas_fecho = v_notas, fotos_fecho = v_fotos WHERE id = t.id;
      IF jsonb_typeof(d -> 'resolvido') = 'boolean' THEN
        UPDATE public.bmg_beta_ativos SET estado = CASE WHEN (d ->> 'resolvido')::boolean THEN 'ok' ELSE 'avaria' END
         WHERE id = t.ativo_id AND tipo = 'equipamento' AND estado IN ('avaria', 'reparacao', 'ok');
      END IF;
      RETURN '{}'::jsonb;
    END IF;
    RAISE EXCEPTION 'BMS701: isto só o fornecedor ou a BMG Services podem fazer.' USING ERRCODE = '42501';
  END IF;

  -- ---------- o fornecedor ----------
  IF p_acao = 'dados' THEN
    UPDATE public.bmg_beta_fornecedores
       SET contacto_nome = left(nullif(btrim(coalesce(d ->> 'contacto_nome', '')), ''), 200), email = left(nullif(btrim(coalesce(d ->> 'email', '')), ''), 200),
           telefone = left(nullif(btrim(coalesce(d ->> 'telefone', '')), ''), 40), zona = left(nullif(btrim(coalesce(d ->> 'zona', '')), ''), 200)
     WHERE id = l.fornecedor_id;

  ELSIF p_acao = 'servico' THEN
    v_preco := round((nullif(d ->> 'preco', ''))::numeric, 2);
    IF v_nome = '' OR length(v_nome) > 200 OR coalesce(d ->> 'servico', '') NOT IN ('limpeza', 'manutencao', 'concierge') OR coalesce(d ->> 'unidade', '') NOT IN ('hora', 'm2', 'visita', 'mes')
       OR v_preco < 0 OR v_preco > 9999999 THEN
      RAISE EXCEPTION 'BMS702: confirme o nome, o serviço e o preço.' USING ERRCODE = '23514';
    END IF;
    IF v_id IS NULL THEN
      IF (SELECT count(*) FROM public.bmg_beta_fornecedor_servicos s WHERE s.fornecedor_id = l.fornecedor_id AND s.deleted_at IS NULL) >= 100
         OR (SELECT count(*) FROM public.bmg_beta_fornecedor_servicos s WHERE s.fornecedor_id = l.fornecedor_id) >= 500 THEN
        RAISE EXCEPTION 'BMS702: já há demasiados serviços. Fale com a BMG Services.' USING ERRCODE = '23514';
      END IF;
      INSERT INTO public.bmg_beta_fornecedor_servicos (organization_id, fornecedor_id, servico, nome, preco, unidade)
      VALUES (l.organization_id, l.fornecedor_id, d ->> 'servico', v_nome, v_preco, d ->> 'unidade');
    ELSE
      -- mudar um serviço já aceite volta a pedir o sim da BMG Services
      UPDATE public.bmg_beta_fornecedor_servicos SET servico = d ->> 'servico', nome = v_nome, preco = v_preco, unidade = d ->> 'unidade', estado = 'proposto', motivo = NULL
       WHERE id = v_id AND fornecedor_id = l.fornecedor_id AND deleted_at IS NULL;
      IF NOT FOUND THEN RAISE EXCEPTION 'BMS702: não se encontrou este serviço.' USING ERRCODE = '23514'; END IF;
    END IF;

  ELSIF p_acao = 'servico_tirar' THEN
    UPDATE public.bmg_beta_fornecedor_servicos SET deleted_at = now() WHERE id = v_id AND fornecedor_id = l.fornecedor_id AND deleted_at IS NULL;

  ELSIF p_acao = 'tecnico' THEN
    PERFORM public.bmg_beta_parceiro_tecnico_gravar(l.organization_id, l.fornecedor_id, d);

  ELSIF p_acao IN ('tecnico_tirar', 'tecnico_ligacao') THEN
    IF NOT EXISTS (SELECT 1 FROM public.bmg_beta_fornecedor_tecnicos x WHERE x.id = v_id AND x.fornecedor_id = l.fornecedor_id AND (p_acao = 'tecnico_tirar' OR public.bmg_beta_parceiro_de_fora(x.id))) THEN
      RAISE EXCEPTION 'BMS702: não se encontrou este técnico.' USING ERRCODE = '23514';
    END IF;
    IF p_acao = 'tecnico_ligacao' THEN
      IF (SELECT count(*) FROM public.bmg_beta_fornecedor_ligacoes g WHERE g.tecnico_id = v_id AND g.created_at > now() - interval '1 day') >= 10 THEN
        RAISE EXCEPTION 'BMS702: já criou várias ligações para este técnico hoje. Use a última.' USING ERRCODE = '23514';
      END IF;
      RETURN jsonb_build_object('codigo', public.bmg_beta_parceiro_link_interno(l.organization_id, l.fornecedor_id, v_id));
    END IF;
    PERFORM public.bmg_beta_parceiro_tecnico_sair(v_id, v_motivo);

  ELSIF p_acao = 'passar' THEN
    IF t.estado <> 'atribuida' THEN
      RAISE EXCEPTION 'BMS105: um serviço «%» já não muda de técnico.', public.bmg_beta_nome_estado(t.estado) USING ERRCODE = '23514';
    END IF;
    SELECT * INTO eu FROM public.bmg_beta_fornecedor_tecnicos x WHERE x.id = v_id AND x.fornecedor_id = l.fornecedor_id AND public.bmg_beta_parceiro_de_fora(x.id);
    IF eu.id IS NULL OR eu.servico <> t.servico THEN
      RAISE EXCEPTION 'BMS702: escolha um técnico seu, já aceite, que faça este serviço.' USING ERRCODE = '23514';
    END IF;
    PERFORM public.bmg_beta_parceiro_passar(t.id, eu.pessoa_id);

  ELSE
    RAISE EXCEPTION 'BMS701: não se conhece esta ação.' USING ERRCODE = '42501';
  END IF;
  RETURN '{}'::jsonb;
END;
$function$;

-- ==============================================================================
-- 7. As fotos de quem não tem conta
-- ==============================================================================
CREATE FUNCTION public.bmg_beta_foto_externa_permitida(p_nome text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.bmg_beta_fotos_externas f
                   JOIN public.bmg_beta_tarefas t ON t.id = f.tarefa_id AND t.estado = 'em_curso' AND t.deleted_at IS NULL
                   JOIN public.bmg_beta_fornecedor_tecnicos p ON p.id = f.tecnico_id AND p.pessoa_id = t.tecnico_pessoa_id AND public.bmg_beta_parceiro_de_fora(p.id)
                   JOIN public.bmg_beta_fornecedor_ligacoes l ON l.tecnico_id = p.id AND l.revogada_em IS NULL AND l.ate > now()
                  WHERE f.caminho = p_nome AND f.created_at > now() - interval '30 minutes')
$function$;

-- Vê-as quem vê a tarefa: a BMG Services e a empresa que a faz.
CREATE FUNCTION public.bmg_beta_foto_externa_ver(p_nome text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.bmg_beta_fotos_externas f JOIN public.bmg_beta_tarefas t ON t.id = f.tarefa_id
                  WHERE f.caminho = p_nome AND (public.bmg_beta_membro(t.organization_id) OR (t.empresa_responsavel_id IS NOT NULL AND public.bmg_beta_membro(t.empresa_responsavel_id))))
$function$;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('bmg-beta-fotos', 'bmg-beta-fotos', false, 3145728, ARRAY['image/jpeg']);
CREATE POLICY bmg_beta_fotos_carregar ON storage.objects AS PERMISSIVE FOR INSERT TO anon, authenticated
  WITH CHECK (bucket_id = 'bmg-beta-fotos' AND public.bmg_beta_foto_externa_permitida(name));
CREATE POLICY bmg_beta_fotos_ver ON storage.objects AS PERMISSIVE FOR SELECT TO authenticated
  USING (bucket_id = 'bmg-beta-fotos' AND public.bmg_beta_foto_externa_ver(name));
-- RESTRICTIVE: uma política larga de outro espaço não abre este. O CASE faz com que as funções só corram nas linhas dele.
CREATE POLICY bmg_beta_fotos_fechado ON storage.objects AS RESTRICTIVE FOR ALL TO anon, authenticated
  USING (CASE WHEN bucket_id = 'bmg-beta-fotos' THEN (SELECT auth.uid()) IS NOT NULL AND public.bmg_beta_foto_externa_ver(name) ELSE true END)
  WITH CHECK (CASE WHEN bucket_id = 'bmg-beta-fotos' THEN public.bmg_beta_foto_externa_permitida(name) ELSE true END);

-- ==============================================================================
-- 8. Permissões
-- ==============================================================================
REVOKE ALL ON FUNCTION public.bmg_beta_parceiro_da_casa(uuid), public.bmg_beta_parceiro_de_fora(uuid), public.bmg_beta_parceiro_do_codigo(text), public.bmg_beta_parceiro_link_interno(uuid, uuid, uuid), public.bmg_beta_parceiro_tecnico_gravar(uuid, uuid, jsonb),
  public.bmg_beta_parceiro_tecnico_sair(uuid, text), public.bmg_beta_parceiro_passar(uuid, uuid), public.bmg_beta_parceiro_edificios(uuid, uuid), public.bmg_beta_parceiro_vista(uuid, uuid, timestamptz),
  public.bmg_beta_trg_tarefa_devolvida(), public.bmg_beta_trg_fornecedor_apagar() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_beta_parceiro_link(uuid, uuid), public.bmg_beta_parceiro_desligar(uuid, uuid), public.bmg_beta_parceiro_tecnico_juntar(uuid, jsonb),
  public.bmg_beta_parceiro_tecnico_decidir(uuid, boolean, text), public.bmg_beta_parceiro_tecnico_retirar(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bmg_beta_parceiro_link(uuid, uuid), public.bmg_beta_parceiro_desligar(uuid, uuid), public.bmg_beta_parceiro_tecnico_juntar(uuid, jsonb),
  public.bmg_beta_parceiro_tecnico_decidir(uuid, boolean, text), public.bmg_beta_parceiro_tecnico_retirar(uuid, text) TO authenticated;
REVOKE ALL ON FUNCTION public.bmg_beta_parceiro_ver(text), public.bmg_beta_parceiro_planta(text, uuid), public.bmg_beta_parceiro_agir(text, text, jsonb), public.bmg_beta_foto_externa_permitida(text), public.bmg_beta_foto_externa_ver(text) FROM PUBLIC;
-- anon precisa de poder chamar as duas das fotos: as políticas de storage.objects avaliam-nas para todos os espaços
GRANT EXECUTE ON FUNCTION public.bmg_beta_parceiro_ver(text), public.bmg_beta_parceiro_planta(text, uuid), public.bmg_beta_parceiro_agir(text, text, jsonb),
  public.bmg_beta_foto_externa_permitida(text), public.bmg_beta_foto_externa_ver(text) TO anon, authenticated, service_role;

-- ==============================================================================
-- 9. Ensaio com dados inventados, desfeito no fim
-- ==============================================================================
DO $ensaio$
DECLARE
  v_org uuid; v_user uuid; v_f uuid; v_f2 uuid; v_cod text; v_cod2 text; v_codt text; r jsonb; v_t uuid; v_t2 uuid; v_pessoa uuid; v_cli uuid; v_ed uuid; v_tar uuid; v_ok boolean; v_rh boolean; v_cam text; q record;
BEGIN
  FOR q IN SELECT DISTINCT m.organization_id, u.auth_user_id, public.is_system_admin_user(u.auth_user_id) AS admin
    FROM public.org_perfil op JOIN public.anew_memberships m ON m.organization_id = op.organization_id AND m.status = 'active' AND m.role_is_client IS NOT TRUE
    JOIN public.anew_users u ON u.id = m.user_id AND u.deleted_at IS NULL AND u.auth_user_id IS NOT NULL
   WHERE op.tipo_negocio = 'gestao_fm' AND public.org_modulo_ativo(op.organization_id, 'bmg_crm')
     AND EXISTS (SELECT 1 FROM public.anew_hierarchy h JOIN public.org_perfil x ON x.organization_id = h.child_org_id AND x.tipo_negocio = 'manutencao'
                  WHERE h.parent_org_id = op.organization_id AND lower(h.relationship_type) = 'parent_of')
   ORDER BY 3 DESC LIMIT 50
  LOOP
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', q.auth_user_id, 'role', 'authenticated')::text, true);
    IF public.bmg_beta_pode_editar(q.organization_id) THEN v_org := q.organization_id; v_user := q.auth_user_id; EXIT; END IF;
  END LOOP;
  PERFORM set_config('request.jwt.claims', '', true);
  IF v_user IS NULL THEN RAISE NOTICE 'Ensaio saltado: não há ninguém com permissão para editar na BMG Services.'; RETURN; END IF;
  BEGIN
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    INSERT INTO public.bmg_beta_fornecedores (organization_id, nome, notas) VALUES (v_org, 'ENSAIO FORNECEDOR A', 'SEGREDO') RETURNING id INTO v_f;
    INSERT INTO public.bmg_beta_fornecedores (organization_id, nome) VALUES (v_org, 'ENSAIO FORNECEDOR B') RETURNING id INTO v_f2;
    v_cod := public.bmg_beta_parceiro_link(v_f); v_cod2 := public.bmg_beta_parceiro_link(v_f2);
    PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
    PERFORM public.bmg_beta_parceiro_agir(v_cod, 'servico', '{"servico":"manutencao","nome":"Ensaio","preco":25,"unidade":"hora"}');
    PERFORM public.bmg_beta_parceiro_agir(v_cod, 'tecnico', '{"nome":"Ensaio Tecnico Externo","telefone":"000000001","servico":"manutencao","oficios":["Ensaio oficio"]}');
    r := public.bmg_beta_parceiro_ver(v_cod);
    IF r::text LIKE '%SEGREDO%' THEN RAISE EXCEPTION 'E1: saíram as notas internas'; END IF;
    IF jsonb_array_length(r -> 'servicos') <> 1 OR r #>> '{tecnicos,0,estado}' <> 'por_aprovar' THEN RAISE EXCEPTION 'E2: %', r; END IF;
    v_t := (r #>> '{tecnicos,0,id}')::uuid;
    IF jsonb_array_length(public.bmg_beta_parceiro_ver(v_cod2) -> 'tecnicos') <> 0 THEN RAISE EXCEPTION 'E3: um fornecedor viu os técnicos de outro'; END IF;
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_parceiro_agir(v_cod2, 'tecnico_tirar', jsonb_build_object('id', v_t)); EXCEPTION WHEN check_violation THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E4: um fornecedor tirou o técnico de outro'; END IF;
    v_ok := false;
    BEGIN PERFORM public.bmg_beta_parceiro_ver(repeat('0', 64)); EXCEPTION WHEN insufficient_privilege THEN v_ok := true; END;
    IF NOT v_ok THEN RAISE EXCEPTION 'E5: abriu com um código inventado'; END IF;

    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated')::text, true);
    v_rh := public.is_system_admin_user(v_user) OR public.has_anew_permission_in_org(v_user, 'hr.pessoas.edit', v_org);
    IF v_rh THEN
      v_pessoa := public.bmg_beta_parceiro_tecnico_decidir(v_t, true);
      IF NOT EXISTS (SELECT 1 FROM public.bmg_beta_tecnicos(v_org) x WHERE x ->> 'pessoa_id' = v_pessoa::text AND (x ->> 'subcontratado')::boolean) THEN
        RAISE EXCEPTION 'E6: o técnico aceite não aparece na lista de técnicos';
      END IF;
      v_codt := public.bmg_beta_parceiro_link(v_f, v_t);
      INSERT INTO public.bmg_beta_clientes (organization_id, nome) VALUES (v_org, 'ENSAIO CLIENTE') RETURNING id INTO v_cli;
      INSERT INTO public.bmg_beta_edificios (organization_id, cliente_id, nome, sigla, latitude, longitude) VALUES (v_org, v_cli, 'Ensaio', 'ENSFO', 38.7, -9.1) RETURNING id INTO v_ed;
      INSERT INTO public.bmg_beta_tarefas (organization_id, cliente_id, edificio_id, origem, servico, titulo, inicio_previsto) VALUES (v_org, v_cli, v_ed, 'ordem', 'manutencao', 'Ensaio', now() + interval '1 hour') RETURNING id INTO v_tar;
      PERFORM public.bmg_beta_atribuir_tarefa(v_tar, v_pessoa);
      PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
      IF jsonb_array_length(public.bmg_beta_parceiro_ver(v_codt) -> 'tarefas') <> 1 OR jsonb_array_length(public.bmg_beta_parceiro_ver(v_cod) -> 'tarefas') <> 1 THEN RAISE EXCEPTION 'E7: o serviço não chegou'; END IF;
      v_ok := false;
      BEGIN PERFORM public.bmg_beta_parceiro_agir(v_cod2, 'devolver', jsonb_build_object('tarefa_id', v_tar, 'motivo', 'x')); EXCEPTION WHEN insufficient_privilege THEN v_ok := true; END;
      IF NOT v_ok THEN RAISE EXCEPTION 'E8: um fornecedor mexeu no serviço de outro'; END IF;
      v_ok := false;
      BEGIN PERFORM public.bmg_beta_parceiro_agir(v_codt, 'comecar', jsonb_build_object('tarefa_id', v_tar, 'lat', 41.1, 'lng', -8.6)); EXCEPTION WHEN check_violation THEN v_ok := true; END;
      IF NOT v_ok THEN RAISE EXCEPTION 'E9: começou longe do edifício'; END IF;
      PERFORM public.bmg_beta_parceiro_agir(v_codt, 'comecar', jsonb_build_object('tarefa_id', v_tar, 'lat', 38.7, 'lng', -9.1));
      -- em dois passos: uma função STABLE não vê o que se gravou no mesmo comando
      v_cam := public.bmg_beta_parceiro_agir(v_codt, 'foto', jsonb_build_object('tarefa_id', v_tar)) ->> 'caminho';
      IF NOT public.bmg_beta_foto_externa_permitida(v_cam)
         OR public.bmg_beta_foto_externa_permitida('externas/' || v_org::text || '/' || v_tar::text || '/inventada.jpg') THEN RAISE EXCEPTION 'E10: a autorização das fotos não está certa'; END IF;
      v_ok := false;
      BEGIN PERFORM public.bmg_beta_parceiro_agir(v_cod, 'tecnico_tirar', jsonb_build_object('id', v_t)); EXCEPTION WHEN check_violation THEN v_ok := true; END;
      IF NOT v_ok THEN RAISE EXCEPTION 'E11: saiu com um serviço a decorrer'; END IF;
      UPDATE public.bmg_beta_tarefas SET estado = 'atribuida', checkin_em = NULL, checkin_distancia_m = NULL WHERE id = v_tar;
      PERFORM public.bmg_beta_parceiro_agir(v_codt, 'devolver', jsonb_build_object('tarefa_id', v_tar, 'motivo', 'Ensaio'));
      IF NOT EXISTS (SELECT 1 FROM public.bmg_beta_tarefas x WHERE x.id = v_tar AND x.estado = 'por_atribuir' AND x.devolvida_motivo = 'Ensaio') THEN RAISE EXCEPTION 'E12: não ficou devolvida'; END IF;
      PERFORM public.bmg_beta_parceiro_agir(v_cod, 'tecnico_tirar', jsonb_build_object('id', v_t));
      v_ok := false;
      BEGIN PERFORM public.bmg_beta_parceiro_ver(v_codt); EXCEPTION WHEN insufficient_privilege THEN v_ok := true; END;
      IF NOT v_ok THEN RAISE EXCEPTION 'E13: a ligação de quem saiu ainda abre'; END IF;
      IF EXISTS (SELECT 1 FROM public.pessoas p WHERE p.id = v_pessoa AND p.estado_registo = 'activo') THEN RAISE EXCEPTION 'E14: a ficha não se arquivou'; END IF;
      -- volta a entrar, com a mesma ficha
      PERFORM public.bmg_beta_parceiro_agir(v_cod, 'tecnico', jsonb_build_object('id', v_t, 'nome', 'Ensaio Tecnico Externo', 'telefone', '000000001', 'servico', 'manutencao'));
      PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', v_user, 'role', 'authenticated')::text, true);
      IF public.bmg_beta_parceiro_tecnico_decidir(v_t, true) IS DISTINCT FROM v_pessoa THEN RAISE EXCEPTION 'E15: não voltou à mesma ficha'; END IF;
      IF NOT public.fn_rh_pessoa_tecnica((SELECT p.organization_id FROM public.pessoas p WHERE p.id = v_pessoa), v_pessoa) THEN RAISE EXCEPTION 'E16: voltou, mas não conta como técnico'; END IF;
      -- passa a ser da casa: o fornecedor deixa de o ter, e tirá-lo da lista não lhe mexe na ficha
      UPDATE public.pessoas_vinculos SET tipo_contrato = 'sem_termo' WHERE pessoa_id = v_pessoa AND estado = 'activo' AND deleted_at IS NULL;
      PERFORM set_config('request.jwt.claims', '{"role":"anon"}', true);
      IF public.bmg_beta_parceiro_ver(v_cod) #>> '{tecnicos,0,estado}' <> 'fora' THEN RAISE EXCEPTION 'E17: o fornecedor ainda tem quem passou a ser da casa'; END IF;
      PERFORM public.bmg_beta_parceiro_agir(v_cod, 'tecnico_tirar', jsonb_build_object('id', v_t));
      IF NOT EXISTS (SELECT 1 FROM public.pessoas p WHERE p.id = v_pessoa AND p.estado_registo = 'activo') THEN RAISE EXCEPTION 'E18: o fornecedor fechou a ficha de alguém da casa'; END IF;
    ELSE
      RAISE NOTICE 'Ensaio: a parte das fichas ficou por fazer (ninguém com permissão para editar pessoas).';
    END IF;
    RAISE EXCEPTION 'ENSAIO_OK';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM <> 'ENSAIO_OK' THEN RAISE; END IF;
  END;
  PERFORM set_config('request.jwt.claims', '', true);
END;
$ensaio$;

DO $verificar$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['bmg_beta_parceiro_da_casa','bmg_beta_parceiro_de_fora','bmg_beta_parceiro_do_codigo','bmg_beta_parceiro_link_interno','bmg_beta_parceiro_tecnico_gravar','bmg_beta_parceiro_tecnico_sair','bmg_beta_parceiro_passar','bmg_beta_parceiro_edificios','bmg_beta_parceiro_vista'] LOOP
    IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
                WHERE n.nspname = 'public' AND p.proname = f AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE'))) THEN
      RAISE EXCEPTION 'V1: % ficou aberta.', f;
    END IF;
  END LOOP;
  IF EXISTS (SELECT 1 FROM unnest(ARRAY['bmg_beta_fornecedores','bmg_beta_fornecedor_servicos','bmg_beta_fornecedor_tecnicos','bmg_beta_fornecedor_ligacoes','bmg_beta_fotos_externas']) x
              WHERE has_table_privilege('anon', ('public.' || x)::regclass, 'SELECT') OR NOT (SELECT c.relrowsecurity FROM pg_class c WHERE c.oid = ('public.' || x)::regclass)) THEN
    RAISE EXCEPTION 'V2: há tabelas dos fornecedores abertas a quem não entrou.';
  END IF;
  IF has_column_privilege('authenticated', 'public.bmg_beta_fornecedor_ligacoes', 'codigo_resumo', 'SELECT') THEN
    RAISE EXCEPTION 'V3: o resumo dos códigos ficou à vista.';
  END IF;
END;
$verificar$;

NOTIFY pgrst, 'reload schema';
COMMIT;
