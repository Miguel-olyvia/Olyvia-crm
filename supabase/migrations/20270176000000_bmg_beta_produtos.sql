-- ==============================================================================
-- 20270176000000 — BMG Beta: os produtos dos fornecedores e o nosso inventário (28/12/2026)
-- ==============================================================================
-- 1. Cada fornecedor diz o que fornece: produtos, serviços ou os dois (vende_produtos, faz_servicos). O portal dele mostra só o que lhe serve.
--    «tipo» continua a existir e segue o faz_servicos, para o que já o usa.
-- 2. bmg_beta_fornecedor_produtos: o que vende, com preço. Propõe-no no portal (um a um ou a lista toda); quem aceita é a BMG Services.
-- 3. bmg_beta_produtos e bmg_beta_produto_movimentos: o que temos em casa. A quantidade só muda por movimentos (entrada, saída, contagem), que
--    não se alteram nem se apagam. Uma saída pode dizer para que cliente foi. Nada disto aparece ao cliente nem ao fornecedor.
-- Não apaga dados. SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_beta_fornecedores') IS NULL OR to_regprocedure('public.bmg_beta_parceiro_vista(uuid,uuid,timestamptz)') IS NULL THEN
    RAISE EXCEPTION 'G1: falta correr primeiro o «BMG 14».';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'bmg_beta_fornecedores' AND column_name = 'areas') THEN
    RAISE EXCEPTION 'G1: falta correr primeiro o «BMG 27».';
  END IF;
  IF to_regclass('public.bmg_beta_fornecedor_produtos') IS NOT NULL THEN RAISE EXCEPTION 'G2: esta migração já correu.'; END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. O que cada fornecedor fornece
-- ==============================================================================
ALTER TABLE public.bmg_beta_fornecedores ADD COLUMN vende_produtos boolean NULL, ADD COLUMN faz_servicos boolean NULL;
UPDATE public.bmg_beta_fornecedores f SET
  vende_produtos = f.tipo = 'fornecedor' OR f.areas && ARRAY['materiais', 'higiene', 'fardas', 'copa', 'maquinas']::text[],
  faz_servicos   = f.tipo = 'subcontratado'
    OR EXISTS (SELECT 1 FROM public.bmg_beta_fornecedor_servicos s WHERE s.fornecedor_id = f.id AND s.deleted_at IS NULL)
    OR EXISTS (SELECT 1 FROM public.bmg_beta_fornecedor_tecnicos t WHERE t.fornecedor_id = f.id AND t.estado IN ('por_aprovar', 'aprovado'));
UPDATE public.bmg_beta_fornecedores SET tipo = 'subcontratado' WHERE faz_servicos AND tipo <> 'subcontratado';
ALTER TABLE public.bmg_beta_fornecedores ALTER COLUMN vende_produtos SET NOT NULL, ALTER COLUMN faz_servicos SET NOT NULL,
  ADD CONSTRAINT bmg_beta_fornecedores_fornece_check CHECK (vende_produtos OR faz_servicos);
COMMENT ON COLUMN public.bmg_beta_fornecedores.vende_produtos IS 'Vende material. O portal dele mostra os produtos.';
COMMENT ON COLUMN public.bmg_beta_fornecedores.faz_servicos IS 'Faz serviços. O portal dele mostra a agenda, os serviços e a equipa.';

CREATE TABLE public.bmg_beta_fornecedor_produtos (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL,
  fornecedor_id    uuid NOT NULL,
  nome             text NOT NULL CHECK (length(btrim(nome)) BETWEEN 1 AND 200),
  referencia       text NULL CHECK (referencia IS NULL OR length(btrim(referencia)) BETWEEN 1 AND 60),
  categoria        text NOT NULL DEFAULT 'outro' CHECK (categoria IN ('limpeza', 'higiene', 'sacos', 'utensilios', 'maquinas', 'protecao', 'ferramentas', 'copa', 'outro')),
  unidade          text NOT NULL DEFAULT 'un' CHECK (unidade IN ('un', 'caixa', 'pack', 'rolo', 'litro', 'kg', 'metro', 'm2', 'par')),
  preco            numeric(12, 2) NULL CHECK (preco IS NULL OR preco BETWEEN 0 AND 9999999),   -- o limite de cima também fecha a porta ao NaN
  preco_aceite     numeric(12, 2) NULL,      -- o último preço a que a BMG Services disse que sim
  nome_aceite      text NULL,                -- o nome e a unidade desse sim: mudar de caixa para unidade não passa por descida de preço
  unidade_aceite   text NULL,
  aceite_em        timestamptz NULL,
  disponivel       boolean NOT NULL DEFAULT true,
  estado           text NOT NULL DEFAULT 'proposto' CHECK (estado IN ('proposto', 'aceite', 'recusado')),
  motivo           text NULL CHECK (motivo IS NULL OR length(motivo) <= 1000),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  deleted_at       timestamptz NULL,
  CONSTRAINT bmg_beta_fornecedor_produtos_id_fornecedor_key UNIQUE (id, fornecedor_id),
  CONSTRAINT bmg_beta_fornecedor_produtos_fkey FOREIGN KEY (fornecedor_id, organization_id) REFERENCES public.bmg_beta_fornecedores (id, organization_id) ON DELETE RESTRICT
);
CREATE INDEX bmg_beta_fornecedor_produtos_fornecedor_idx ON public.bmg_beta_fornecedor_produtos (fornecedor_id, organization_id);
CREATE INDEX bmg_beta_fornecedor_produtos_org_idx ON public.bmg_beta_fornecedor_produtos (organization_id) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX bmg_beta_fornecedor_produtos_ref_key ON public.bmg_beta_fornecedor_produtos (fornecedor_id, lower(btrim(referencia))) WHERE deleted_at IS NULL AND referencia IS NOT NULL;
CREATE TRIGGER bmg_beta_fornecedor_produtos_updated_at BEFORE UPDATE ON public.bmg_beta_fornecedor_produtos FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- O preço aceite não se escreve à mão: é o que lá estava quando a BMG Services disse que sim.
CREATE FUNCTION public.bmg_beta_trg_fornecedor_produto()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    NEW.preco_aceite := OLD.preco_aceite; NEW.nome_aceite := OLD.nome_aceite; NEW.unidade_aceite := OLD.unidade_aceite; NEW.aceite_em := OLD.aceite_em;
  ELSE
    NEW.preco_aceite := NULL; NEW.nome_aceite := NULL; NEW.unidade_aceite := NULL; NEW.aceite_em := NULL;
    -- tirar um produto e voltar a pô-lo não apaga o preço que estava combinado
    SELECT p.preco_aceite, p.nome_aceite, p.unidade_aceite, p.aceite_em INTO NEW.preco_aceite, NEW.nome_aceite, NEW.unidade_aceite, NEW.aceite_em
    FROM public.bmg_beta_fornecedor_produtos p
    WHERE p.fornecedor_id = NEW.fornecedor_id AND p.deleted_at IS NOT NULL AND p.aceite_em IS NOT NULL
      AND (lower(btrim(p.referencia)) = lower(btrim(NEW.referencia)) OR lower(btrim(p.nome)) = lower(btrim(NEW.nome)))
    ORDER BY p.deleted_at DESC, p.id LIMIT 1;
  END IF;
  IF NEW.estado = 'aceite' AND (TG_OP = 'INSERT' OR OLD.estado <> 'aceite' OR (NEW.preco, NEW.nome, NEW.unidade) IS DISTINCT FROM (OLD.preco, OLD.nome, OLD.unidade)) THEN
    NEW.preco_aceite := NEW.preco; NEW.nome_aceite := NEW.nome; NEW.unidade_aceite := NEW.unidade; NEW.aceite_em := now();
  END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER bmg_beta_fornecedor_produtos_aceite BEFORE INSERT OR UPDATE ON public.bmg_beta_fornecedor_produtos FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_fornecedor_produto();

-- «tipo» e as duas colunas andam sempre certas uma com a outra, venha a mudança de um ecrã antigo (só tipo) ou de um novo.
CREATE FUNCTION public.bmg_beta_trg_fornecedor_fornece()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_servicos boolean := false;
  v_produtos boolean := false;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    v_servicos := EXISTS (SELECT 1 FROM public.bmg_beta_fornecedor_servicos s WHERE s.fornecedor_id = OLD.id AND s.deleted_at IS NULL)
               OR EXISTS (SELECT 1 FROM public.bmg_beta_fornecedor_tecnicos t WHERE t.fornecedor_id = OLD.id AND t.estado IN ('por_aprovar', 'aprovado'));
    v_produtos := EXISTS (SELECT 1 FROM public.bmg_beta_fornecedor_produtos p WHERE p.fornecedor_id = OLD.id AND p.deleted_at IS NULL);
    IF NEW.tipo <> OLD.tipo AND NEW.vende_produtos = OLD.vende_produtos AND NEW.faz_servicos = OLD.faz_servicos THEN
      NEW.faz_servicos := NEW.tipo = 'subcontratado' OR v_servicos;
      NEW.vende_produtos := NEW.vende_produtos OR NEW.tipo = 'fornecedor';
    END IF;
  ELSE
    NEW.faz_servicos := coalesce(NEW.faz_servicos, NEW.tipo = 'subcontratado');
    NEW.vende_produtos := coalesce(NEW.vende_produtos, NEW.tipo = 'fornecedor');
  END IF;
  IF NOT (NEW.vende_produtos OR NEW.faz_servicos) THEN
    RAISE EXCEPTION 'BMS706: escolha pelo menos uma: produtos ou serviços.' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.faz_servicos AND NOT NEW.faz_servicos AND v_servicos THEN
    RAISE EXCEPTION 'BMS706: ainda há serviços ou pessoas na equipa. Retire-os primeiro.' USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.vende_produtos AND NOT NEW.vende_produtos AND v_produtos THEN
    RAISE EXCEPTION 'BMS706: ainda há produtos. Retire-os primeiro.' USING ERRCODE = '23514';
  END IF;
  NEW.tipo := CASE WHEN NEW.faz_servicos THEN 'subcontratado' ELSE 'fornecedor' END;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER bmg_beta_fornecedores_fornece BEFORE INSERT OR UPDATE OF tipo, vende_produtos, faz_servicos ON public.bmg_beta_fornecedores
  FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_fornecedor_fornece();

-- ==============================================================================
-- 2. O nosso inventário
-- ==============================================================================
CREATE TABLE public.bmg_beta_produtos (
  id                     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id        uuid NOT NULL REFERENCES public.anew_organizations (id) ON DELETE RESTRICT,
  nome                   text NOT NULL CHECK (length(btrim(nome)) BETWEEN 1 AND 200),
  codigo                 text NULL CHECK (codigo IS NULL OR length(btrim(codigo)) BETWEEN 1 AND 60),
  categoria              text NOT NULL DEFAULT 'outro' CHECK (categoria IN ('limpeza', 'higiene', 'sacos', 'utensilios', 'maquinas', 'protecao', 'ferramentas', 'copa', 'outro')),
  unidade                text NOT NULL DEFAULT 'un' CHECK (unidade IN ('un', 'caixa', 'pack', 'rolo', 'litro', 'kg', 'metro', 'm2', 'par')),
  quantidade             numeric(12, 2) NULL CHECK (quantidade IS NULL OR quantidade >= 0),   -- sem valor: ainda ninguém contou
  minimo                 numeric(12, 2) NULL CHECK (minimo IS NULL OR minimo BETWEEN 0 AND 9999999),
  custo                  numeric(12, 4) NULL CHECK (custo IS NULL OR custo BETWEEN 0 AND 9999999),             -- custo médio por unidade, sem IVA
  onde                   text NULL CHECK (onde IS NULL OR length(onde) <= 200),
  fornecedor_id          uuid NULL,
  fornecedor_produto_id  uuid NULL,
  contado_em             timestamptz NULL,
  notas                  text NULL CHECK (notas IS NULL OR length(notas) <= 1000),
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  created_by             uuid NULL DEFAULT auth.uid(),
  deleted_at             timestamptz NULL,
  CONSTRAINT bmg_beta_produtos_id_org_key UNIQUE (id, organization_id),
  CONSTRAINT bmg_beta_produtos_fornecedor_check CHECK (fornecedor_produto_id IS NULL OR fornecedor_id IS NOT NULL),
  CONSTRAINT bmg_beta_produtos_fornecedor_fkey FOREIGN KEY (fornecedor_id, organization_id) REFERENCES public.bmg_beta_fornecedores (id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT bmg_beta_produtos_fornecedor_produto_fkey FOREIGN KEY (fornecedor_produto_id, fornecedor_id) REFERENCES public.bmg_beta_fornecedor_produtos (id, fornecedor_id) ON DELETE RESTRICT
);
CREATE INDEX bmg_beta_produtos_org_idx ON public.bmg_beta_produtos (organization_id) WHERE deleted_at IS NULL;
CREATE INDEX bmg_beta_produtos_fornecedor_idx ON public.bmg_beta_produtos (fornecedor_id, organization_id) WHERE fornecedor_id IS NOT NULL;
CREATE INDEX bmg_beta_produtos_fornecedor_produto_idx ON public.bmg_beta_produtos (fornecedor_produto_id, fornecedor_id) WHERE fornecedor_produto_id IS NOT NULL;
CREATE UNIQUE INDEX bmg_beta_produtos_codigo_key ON public.bmg_beta_produtos (organization_id, lower(btrim(codigo))) WHERE deleted_at IS NULL AND codigo IS NOT NULL;
CREATE TRIGGER bmg_beta_produtos_updated_at BEFORE UPDATE ON public.bmg_beta_produtos FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
COMMENT ON TABLE public.bmg_beta_produtos IS 'BMG Beta: o que a casa tem em armazém. NUNCA se mostra ao cliente nem ao fornecedor.';

CREATE TABLE public.bmg_beta_produto_movimentos (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL,
  produto_id       uuid NOT NULL,
  tipo             text NOT NULL CHECK (tipo IN ('entrada', 'saida', 'contagem')),
  quantidade       numeric(12, 2) NOT NULL CHECK (quantidade BETWEEN 0 AND 9999999 AND (tipo = 'contagem' OR quantidade > 0)),
  custo            numeric(12, 4) NULL CHECK (custo IS NULL OR custo BETWEEN 0 AND 9999999),   -- por unidade: o que se pagou (entrada) ou o custo médio (saída)
  saldo            numeric(12, 2) NOT NULL DEFAULT 0,
  cliente_id       uuid NULL,
  notas            text NULL CHECK (notas IS NULL OR length(notas) <= 500),
  feito_por        uuid NULL,
  feito_por_nome   text NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bmg_beta_produto_movimentos_cliente_check CHECK (cliente_id IS NULL OR tipo = 'saida'),
  CONSTRAINT bmg_beta_produto_movimentos_produto_fkey FOREIGN KEY (produto_id, organization_id) REFERENCES public.bmg_beta_produtos (id, organization_id) ON DELETE RESTRICT,
  CONSTRAINT bmg_beta_produto_movimentos_cliente_fkey FOREIGN KEY (cliente_id, organization_id) REFERENCES public.bmg_beta_clientes (id, organization_id) ON DELETE RESTRICT
);
CREATE INDEX bmg_beta_produto_movimentos_produto_idx ON public.bmg_beta_produto_movimentos (produto_id, organization_id, created_at DESC);
CREATE INDEX bmg_beta_produto_movimentos_org_idx ON public.bmg_beta_produto_movimentos (organization_id, created_at DESC);
CREATE INDEX bmg_beta_produto_movimentos_cliente_idx ON public.bmg_beta_produto_movimentos (cliente_id, organization_id) WHERE cliente_id IS NOT NULL;

-- Faz as contas de cada movimento. Um de cada vez por produto (FOR UPDATE), para duas saídas ao mesmo tempo não tirarem o mesmo.
CREATE FUNCTION public.bmg_beta_trg_produto_movimento()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p        public.bmg_beta_produtos%ROWTYPE;
  v_uid    uuid := (SELECT auth.uid());
  v_novo   numeric;
  v_custo  numeric;
BEGIN
  -- antes de dizer seja o que for sobre o produto
  IF (v_uid IS NOT NULL OR current_setting('role', true) IN ('anon', 'authenticated')) AND NOT public.bmg_beta_pode_editar(NEW.organization_id) THEN
    RAISE EXCEPTION 'BMS104: sem permissão para mexer no inventário.' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO p FROM public.bmg_beta_produtos x WHERE x.id = NEW.produto_id AND x.organization_id = NEW.organization_id AND x.deleted_at IS NULL FOR UPDATE;
  IF p.id IS NULL THEN
    RAISE EXCEPTION 'BMS801: este produto já não está no inventário.' USING ERRCODE = '23514';
  END IF;
  v_custo := p.custo;
  IF NEW.tipo = 'contagem' THEN
    v_novo := NEW.quantidade; NEW.custo := p.custo;
  ELSIF NEW.tipo = 'entrada' THEN
    v_novo := coalesce(p.quantidade, 0) + NEW.quantidade;
    -- custo médio: o que já cá estava e o que chegou, cada um com o seu peso
    IF NEW.custo IS NOT NULL THEN
      v_custo := CASE WHEN p.custo IS NULL OR coalesce(p.quantidade, 0) = 0 THEN NEW.custo ELSE round((p.quantidade * p.custo + NEW.quantidade * NEW.custo) / v_novo, 4) END;
    END IF;
  ELSE
    IF p.quantidade IS NULL THEN
      RAISE EXCEPTION 'BMS801: conte primeiro quantos há de «%».', p.nome USING ERRCODE = '23514';
    END IF;
    IF NEW.quantidade > p.quantidade THEN
      RAISE EXCEPTION 'BMS801: só há % de «%». Se houver mais, faça primeiro a contagem.', trim_scale(p.quantidade), p.nome USING ERRCODE = '23514';
    END IF;
    v_novo := p.quantidade - NEW.quantidade; NEW.custo := p.custo;
  END IF;
  NEW.saldo := v_novo; NEW.created_at := now(); NEW.feito_por := v_uid;
  NEW.feito_por_nome := (SELECT left(u.name, 200) FROM public.anew_users u WHERE u.auth_user_id = v_uid LIMIT 1);
  UPDATE public.bmg_beta_produtos SET quantidade = v_novo, custo = v_custo, contado_em = CASE WHEN NEW.tipo = 'contagem' THEN now() ELSE contado_em END WHERE id = p.id;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER bmg_beta_produto_movimentos_contas BEFORE INSERT ON public.bmg_beta_produto_movimentos FOR EACH ROW EXECUTE FUNCTION public.bmg_beta_trg_produto_movimento();

-- ==============================================================================
-- 3. Quem lê e quem escreve: só a BMG Services
-- ==============================================================================
ALTER TABLE public.bmg_beta_fornecedor_produtos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_beta_produtos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_beta_produto_movimentos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bmg_beta_fornecedor_produtos, public.bmg_beta_produtos, public.bmg_beta_produto_movimentos FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.bmg_beta_fornecedor_produtos, public.bmg_beta_produtos, public.bmg_beta_produto_movimentos TO service_role;
GRANT SELECT, INSERT, UPDATE ON public.bmg_beta_fornecedor_produtos TO authenticated;
-- a quantidade não se escreve: sai dos movimentos
GRANT SELECT ON public.bmg_beta_produtos, public.bmg_beta_produto_movimentos TO authenticated;
GRANT INSERT (organization_id, nome, codigo, categoria, unidade, minimo, custo, onde, fornecedor_id, fornecedor_produto_id, notas) ON public.bmg_beta_produtos TO authenticated;
GRANT UPDATE (nome, codigo, categoria, unidade, minimo, custo, onde, fornecedor_id, fornecedor_produto_id, notas, deleted_at) ON public.bmg_beta_produtos TO authenticated;
GRANT INSERT (organization_id, produto_id, tipo, quantidade, custo, cliente_id, notas) ON public.bmg_beta_produto_movimentos TO authenticated;

CREATE POLICY bmg_beta_fornecedor_produtos_ler ON public.bmg_beta_fornecedor_produtos FOR SELECT TO authenticated USING (public.bmg_beta_pode_editar(organization_id));
CREATE POLICY bmg_beta_fornecedor_produtos_criar ON public.bmg_beta_fornecedor_produtos FOR INSERT TO authenticated WITH CHECK (public.bmg_beta_pode_editar(organization_id));
CREATE POLICY bmg_beta_fornecedor_produtos_editar ON public.bmg_beta_fornecedor_produtos FOR UPDATE TO authenticated
  USING (public.bmg_beta_pode_editar(organization_id)) WITH CHECK (public.bmg_beta_pode_editar(organization_id));
CREATE POLICY bmg_beta_produtos_ler ON public.bmg_beta_produtos FOR SELECT TO authenticated USING (public.bmg_beta_pode_editar(organization_id));
CREATE POLICY bmg_beta_produtos_criar ON public.bmg_beta_produtos FOR INSERT TO authenticated WITH CHECK (public.bmg_beta_pode_editar(organization_id));
CREATE POLICY bmg_beta_produtos_editar ON public.bmg_beta_produtos FOR UPDATE TO authenticated
  USING (public.bmg_beta_pode_editar(organization_id)) WITH CHECK (public.bmg_beta_pode_editar(organization_id));
CREATE POLICY bmg_beta_produto_movimentos_ler ON public.bmg_beta_produto_movimentos FOR SELECT TO authenticated USING (public.bmg_beta_pode_editar(organization_id));
CREATE POLICY bmg_beta_produto_movimentos_criar ON public.bmg_beta_produto_movimentos FOR INSERT TO authenticated WITH CHECK (public.bmg_beta_pode_editar(organization_id));

-- ==============================================================================
-- 4. O portal: gravar os produtos dele e dizer o que fornece
-- ==============================================================================
-- Um produto, ou a lista toda de uma vez. Quem já existe (a mesma referência ou, sem ela, o mesmo nome) é atualizado. Se nada mudou, continua
-- aceite; se mudou o preço ou outra coisa, volta a pedir o sim da BMG Services. Quando é a equipa que cola a lista (p_estado), fica logo aceite.
CREATE FUNCTION public.bmg_beta_parceiro_produtos_gravar(p_org uuid, p_fornecedor uuid, p_lista jsonb, p_estado text DEFAULT 'proposto')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  x         jsonb;
  a         public.bmg_beta_fornecedor_produtos%ROWTYPE;
  v_id      uuid; v_nome text; v_ref text; v_cat text; v_un text; v_preco numeric;
  v_novos   integer := 0; v_mudados integer := 0; v_iguais integer := 0;
  v_vivos   integer; v_todos integer;
BEGIN
  IF jsonb_typeof(p_lista) IS DISTINCT FROM 'array' OR jsonb_array_length(p_lista) = 0 THEN
    RAISE EXCEPTION 'BMS706: não há produtos para gravar.' USING ERRCODE = '23514';
  END IF;
  IF jsonb_array_length(p_lista) > 300 THEN
    RAISE EXCEPTION 'BMS706: envie até 300 produtos de cada vez.' USING ERRCODE = '23514';
  END IF;
  -- um envio de cada vez por fornecedor: os limites e os repetidos contam-se certos
  PERFORM 1 FROM public.bmg_beta_fornecedores f WHERE f.id = p_fornecedor AND f.organization_id = p_org FOR UPDATE;
  SELECT count(*) FILTER (WHERE p.deleted_at IS NULL), count(*) INTO v_vivos, v_todos FROM public.bmg_beta_fornecedor_produtos p WHERE p.fornecedor_id = p_fornecedor;

  FOR x IN SELECT * FROM jsonb_array_elements(p_lista) LOOP
    v_id    := nullif(x ->> 'id', '')::uuid;
    v_nome  := regexp_replace(btrim(coalesce(x ->> 'nome', '')), '\s+', ' ', 'g');
    v_ref   := nullif(btrim(coalesce(x ->> 'referencia', '')), '');
    v_cat   := coalesce(nullif(x ->> 'categoria', ''), nullif(x ->> 'sugestao', ''), 'outro');
    v_un    := coalesce(nullif(x ->> 'unidade', ''), 'un');
    v_preco := round((nullif(x ->> 'preco', ''))::numeric, 2);
    IF v_nome = '' OR length(v_nome) > 200 OR length(v_ref) > 60 OR v_preco < 0 OR v_preco > 9999999
       OR v_cat NOT IN ('limpeza', 'higiene', 'sacos', 'utensilios', 'maquinas', 'protecao', 'ferramentas', 'copa', 'outro')
       OR v_un NOT IN ('un', 'caixa', 'pack', 'rolo', 'litro', 'kg', 'metro', 'm2', 'par') THEN
      RAISE EXCEPTION 'BMS706: confirme o nome, a referência e o preço de «%».', left(coalesce(nullif(v_nome, ''), 'um produto sem nome'), 80) USING ERRCODE = '23514';
    END IF;
    a := NULL;
    IF v_id IS NOT NULL THEN
      SELECT * INTO a FROM public.bmg_beta_fornecedor_produtos p WHERE p.id = v_id AND p.fornecedor_id = p_fornecedor AND p.deleted_at IS NULL;
      IF a.id IS NULL THEN RAISE EXCEPTION 'BMS706: não se encontrou este produto.' USING ERRCODE = '23514'; END IF;
      IF v_ref IS NOT NULL AND EXISTS (SELECT 1 FROM public.bmg_beta_fornecedor_produtos p WHERE p.fornecedor_id = p_fornecedor AND p.deleted_at IS NULL AND p.id <> a.id AND lower(btrim(p.referencia)) = lower(v_ref)) THEN
        RAISE EXCEPTION 'BMS706: já há outro produto com a referência %.', v_ref USING ERRCODE = '23514';
      END IF;
    ELSIF v_ref IS NOT NULL THEN
      SELECT * INTO a FROM public.bmg_beta_fornecedor_produtos p WHERE p.fornecedor_id = p_fornecedor AND p.deleted_at IS NULL AND lower(btrim(p.referencia)) = lower(v_ref);
    ELSE
      SELECT * INTO a FROM public.bmg_beta_fornecedor_produtos p WHERE p.fornecedor_id = p_fornecedor AND p.deleted_at IS NULL AND p.referencia IS NULL AND lower(p.nome) = lower(v_nome) ORDER BY p.created_at LIMIT 1;
    END IF;

    IF a.id IS NULL THEN
      v_vivos := v_vivos + 1; v_todos := v_todos + 1;
      IF v_vivos > 1500 OR v_todos > 6000 THEN
        RAISE EXCEPTION 'BMS706: já há demasiados produtos. Fale com a BMG Services.' USING ERRCODE = '23514';
      END IF;
      INSERT INTO public.bmg_beta_fornecedor_produtos (organization_id, fornecedor_id, nome, referencia, categoria, unidade, preco, estado)
      VALUES (p_org, p_fornecedor, v_nome, v_ref, v_cat, v_un, v_preco, p_estado);
      v_novos := v_novos + 1;
    ELSE
      -- a casa cola uma lista sem preços: o que o fornecedor propôs e ainda não teve um sim (ou teve um não) continua por decidir
      IF p_estado = 'aceite' AND v_id IS NULL AND a.estado <> 'aceite' AND NOT (x ? 'preco') THEN v_iguais := v_iguais + 1; CONTINUE; END IF;
      -- o que a lista colada não diz fica como está
      IF NOT (x ? 'categoria') THEN v_cat := a.categoria; END IF;
      IF NOT (x ? 'unidade') THEN v_un := a.unidade; END IF;
      IF NOT (x ? 'preco') THEN v_preco := a.preco; END IF;
      -- maiúsculas a mais ou a menos não são uma mudança
      IF lower(a.nome) = lower(v_nome) THEN v_nome := a.nome; END IF;
      IF lower(a.referencia) = lower(v_ref) THEN v_ref := a.referencia; END IF;
      IF (a.nome, a.referencia, a.unidade, a.preco) IS NOT DISTINCT FROM (v_nome, v_ref, v_un, v_preco) AND a.estado IN ('aceite', p_estado) THEN
        IF a.categoria <> v_cat THEN UPDATE public.bmg_beta_fornecedor_produtos SET categoria = v_cat WHERE id = a.id; END IF;
        v_iguais := v_iguais + 1;
      ELSE
        UPDATE public.bmg_beta_fornecedor_produtos SET nome = v_nome, referencia = v_ref, categoria = v_cat, unidade = v_un, preco = v_preco, estado = p_estado, motivo = NULL WHERE id = a.id;
        v_mudados := v_mudados + 1;
      END IF;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('novos', v_novos, 'mudados', v_mudados, 'iguais', v_iguais);
END;
$function$;

-- A equipa cola a lista de preços de quem não usa o portal.
CREATE FUNCTION public.bmg_beta_fornecedor_produtos_colar(p_fornecedor uuid, p_lista jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_org uuid;
BEGIN
  SELECT f.organization_id INTO v_org FROM public.bmg_beta_fornecedores f WHERE f.id = p_fornecedor AND f.deleted_at IS NULL;
  IF v_org IS NULL OR NOT public.bmg_beta_pode_editar(v_org) THEN
    RAISE EXCEPTION 'BMS104: sem permissão para mexer neste fornecedor.' USING ERRCODE = '42501';
  END IF;
  RETURN public.bmg_beta_parceiro_produtos_gravar(v_org, p_fornecedor, p_lista, 'aceite');
END;
$function$;

-- As duas funções do portal são as do «BMG 14» com os produtos juntos.
CREATE OR REPLACE FUNCTION public.bmg_beta_parceiro_vista(p_org uuid, p_fornecedor uuid, p_ate timestamptz)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_de  timestamptz := now() - interval '60 days';
  v_ate timestamptz := now() + interval '35 days';
BEGIN
  RETURN jsonb_build_object('quem', 'fornecedor', 'org', p_org, 'ate', p_ate,
    'fornecedor', (SELECT jsonb_build_object('id', f.id, 'nome', f.nome, 'tipo', f.tipo, 'contacto_nome', f.contacto_nome, 'email', f.email, 'telefone', f.telefone, 'zona', f.zona,
        'vende_produtos', f.vende_produtos, 'faz_servicos', f.faz_servicos)
      FROM public.bmg_beta_fornecedores f WHERE f.id = p_fornecedor),
    'servicos', coalesce((SELECT jsonb_agg(jsonb_build_object('id', s.id, 'servico', s.servico, 'nome', s.nome, 'preco', s.preco, 'unidade', s.unidade, 'estado', s.estado, 'motivo', s.motivo)
        ORDER BY s.created_at) FROM public.bmg_beta_fornecedor_servicos s WHERE s.fornecedor_id = p_fornecedor AND s.deleted_at IS NULL), '[]'::jsonb),
    'produtos', coalesce((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'nome', p.nome, 'referencia', p.referencia, 'categoria', p.categoria, 'unidade', p.unidade, 'preco', p.preco,
        'preco_aceite', p.preco_aceite, 'nome_aceite', p.nome_aceite, 'unidade_aceite', p.unidade_aceite, 'disponivel', p.disponivel, 'estado', p.estado, 'motivo', p.motivo) ORDER BY lower(p.nome), p.id)
      FROM public.bmg_beta_fornecedor_produtos p WHERE p.fornecedor_id = p_fornecedor AND p.deleted_at IS NULL), '[]'::jsonb),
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

CREATE OR REPLACE FUNCTION public.bmg_beta_parceiro_agir(p_codigo text, p_acao text, p_dados jsonb DEFAULT '{}'::jsonb)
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

  ELSIF p_acao = 'produtos' THEN
    RETURN public.bmg_beta_parceiro_produtos_gravar(l.organization_id, l.fornecedor_id, d -> 'lista');

  ELSIF p_acao = 'produto_tirar' THEN
    UPDATE public.bmg_beta_fornecedor_produtos SET deleted_at = now() WHERE id = v_id AND fornecedor_id = l.fornecedor_id AND deleted_at IS NULL;

  ELSIF p_acao = 'produto_disponivel' THEN
    -- haver ou não haver não muda o que ficou combinado: não volta a pedir o sim
    UPDATE public.bmg_beta_fornecedor_produtos SET disponivel = coalesce((d ->> 'sim')::boolean, true) WHERE id = v_id AND fornecedor_id = l.fornecedor_id AND deleted_at IS NULL;

  ELSIF p_acao = 'fornece' THEN
    UPDATE public.bmg_beta_fornecedores SET vende_produtos = coalesce((d ->> 'produtos')::boolean, vende_produtos), faz_servicos = coalesce((d ->> 'servicos')::boolean, faz_servicos) WHERE id = l.fornecedor_id;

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
-- 5. Permissões e verificação
-- ==============================================================================
REVOKE ALL ON FUNCTION public.bmg_beta_parceiro_produtos_gravar(uuid, uuid, jsonb, text), public.bmg_beta_trg_fornecedor_produto(), public.bmg_beta_trg_fornecedor_fornece(), public.bmg_beta_trg_produto_movimento(),
  public.bmg_beta_parceiro_vista(uuid, uuid, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.bmg_beta_fornecedor_produtos_colar(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bmg_beta_fornecedor_produtos_colar(uuid, jsonb) TO authenticated;

DO $verificar$
BEGIN
  IF has_function_privilege('anon', 'public.bmg_beta_parceiro_produtos_gravar(uuid,uuid,jsonb,text)', 'EXECUTE') OR has_function_privilege('authenticated', 'public.bmg_beta_parceiro_produtos_gravar(uuid,uuid,jsonb,text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_beta_fornecedor_produtos_colar(uuid,jsonb)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_beta_parceiro_vista(uuid,uuid,timestamptz)', 'EXECUTE') OR NOT has_function_privilege('anon', 'public.bmg_beta_parceiro_agir(text,text,jsonb)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V1: as permissões das funções não ficaram como deviam.';
  END IF;
  IF has_table_privilege('anon', 'public.bmg_beta_produtos', 'SELECT') OR has_table_privilege('anon', 'public.bmg_beta_fornecedor_produtos', 'SELECT') OR has_table_privilege('anon', 'public.bmg_beta_produto_movimentos', 'SELECT')
     OR has_column_privilege('authenticated', 'public.bmg_beta_produtos', 'quantidade', 'UPDATE') OR has_table_privilege('authenticated', 'public.bmg_beta_produto_movimentos', 'UPDATE')
     OR has_table_privilege('authenticated', 'public.bmg_beta_produto_movimentos', 'DELETE') OR has_table_privilege('authenticated', 'public.bmg_beta_produtos', 'DELETE') THEN
    RAISE EXCEPTION 'V2: as tabelas não ficaram fechadas.';
  END IF;
END;
$verificar$;

NOTIFY pgrst, 'reload schema';
COMMIT;
