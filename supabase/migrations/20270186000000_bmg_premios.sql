-- ==============================================================================
-- 20270186000000 — BMG Beta: prémios de quem traz pessoas e clientes (29/12/2026)
-- ==============================================================================
-- Pedido: cada colaborador ganha por trazer uma pessoa para a empresa (25 € com o contrato assinado, 50 € aos 6 meses, mais 25 € aos 12) e uma
-- percentagem da avença por trazer um cliente, quando o serviço começa. A percentagem define-se no painel do administrador.
-- 1. bmg_beta_premios_regras: os valores. Sem percentagem definida, o prémio por cliente aparece como «por definir».
-- 2. bmg_beta_indicacoes: quem indicou quem. Os valores ficam presos no dia da indicação: mudar as regras não mexe no que já se prometeu.
-- 3. bmg_beta_premios_pagos: só o que se pagou. O que se ganhou calcula-se sempre dos contratos (bmg_beta_premios_linhas): ninguém o escreve.
-- Indicar um cliente cria a lead no Pipeline da BMG Services (canal «Recomendação»), salvo se já lá estiver: aí decide o administrador.
-- Quem só marca o ponto também entra aqui, e só vê a sua carteira. As tabelas não se leem diretamente: só pelas funções.
-- Não apaga nem altera dados.
-- SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- Desfazer: DROP das funções bmg_beta_premio* e das três tabelas.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regprocedure('public.bmg_beta_ponto_membro(uuid)') IS NULL OR to_regprocedure('public.bmg_beta_ponto_eu(uuid)') IS NULL THEN
    RAISE EXCEPTION 'G1: falta correr primeiro o «BMG 41» (os acessos ao ponto).';
  END IF;
  IF to_regprocedure('public.bmg_beta_entrada_avisar(uuid,boolean)') IS NULL OR to_regprocedure('public.bmg_beta_telefone_chave(text)') IS NULL THEN
    RAISE EXCEPTION 'G2: falta correr primeiro o «BMG 10» (as leads automáticas).';
  END IF;
  IF to_regclass('public.bmg_beta_indicacoes') IS NOT NULL THEN RAISE EXCEPTION 'G3: esta migração já correu.'; END IF;
END;
$guardas$;

-- ---------- 1. Tabelas ----------
CREATE TABLE public.bmg_beta_premios_regras (
  organization_id uuid PRIMARY KEY REFERENCES public.anew_organizations (id) ON DELETE CASCADE,
  ativo           boolean NOT NULL DEFAULT true,
  pessoa_entrada  numeric(8, 2) NOT NULL DEFAULT 25 CHECK (pessoa_entrada BETWEEN 0 AND 10000),
  pessoa_6m       numeric(8, 2) NOT NULL DEFAULT 50 CHECK (pessoa_6m BETWEEN 0 AND 10000),
  pessoa_12m      numeric(8, 2) NOT NULL DEFAULT 25 CHECK (pessoa_12m BETWEEN 0 AND 10000),
  cliente_pct     numeric(5, 2) NULL CHECK (cliente_pct > 0 AND cliente_pct <= 100),
  cliente_meses   integer NOT NULL DEFAULT 1 CHECK (cliente_meses BETWEEN 1 AND 60),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  updated_by      uuid NULL REFERENCES public.anew_users (id) ON DELETE SET NULL
);

CREATE TABLE public.bmg_beta_indicacoes (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.anew_organizations (id) ON DELETE CASCADE,
  quem_pessoa_id  uuid NOT NULL REFERENCES public.pessoas (id) ON DELETE CASCADE,
  tipo            text NOT NULL CHECK (tipo IN ('pessoa', 'cliente')),
  nome            text NOT NULL CHECK (length(btrim(nome)) BETWEEN 2 AND 200),
  empresa         text NULL CHECK (length(empresa) <= 200),
  telefone        text NULL CHECK (length(telefone) <= 40),
  email           text NULL CHECK (length(email) <= 200),
  servicos        text[] NOT NULL DEFAULT '{}' CHECK (servicos <@ ARRAY['limpeza', 'manutencao', 'concierge']),
  nota            text NULL CHECK (length(nota) <= 1000),
  valor_entrada   numeric(8, 2) NULL,
  valor_6m        numeric(8, 2) NULL,
  valor_12m       numeric(8, 2) NULL,
  pct             numeric(5, 2) NULL,
  meses           integer NULL,
  pessoa_id       uuid NULL REFERENCES public.pessoas (id) ON DELETE SET NULL,
  negocio_id      uuid NULL REFERENCES public.bmg_beta_negocios (id) ON DELETE SET NULL,
  por_confirmar   text NULL CHECK (length(por_confirmar) <= 300),
  recusada_em     timestamptz NULL,
  recusada_por    uuid NULL REFERENCES public.anew_users (id) ON DELETE SET NULL,
  recusa_motivo   text NULL CHECK (length(recusa_motivo) <= 300),
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bmg_beta_indicacoes_contacto CHECK (telefone IS NOT NULL OR email IS NOT NULL)
);
CREATE UNIQUE INDEX bmg_beta_indicacoes_pessoa_idx ON public.bmg_beta_indicacoes (pessoa_id) WHERE pessoa_id IS NOT NULL;
CREATE UNIQUE INDEX bmg_beta_indicacoes_negocio_idx ON public.bmg_beta_indicacoes (negocio_id) WHERE negocio_id IS NOT NULL;
CREATE INDEX bmg_beta_indicacoes_quem_idx ON public.bmg_beta_indicacoes (quem_pessoa_id);
CREATE INDEX bmg_beta_indicacoes_org_idx ON public.bmg_beta_indicacoes (organization_id, created_at DESC);

CREATE TABLE public.bmg_beta_premios_pagos (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.anew_organizations (id) ON DELETE CASCADE,
  indicacao_id    uuid NOT NULL REFERENCES public.bmg_beta_indicacoes (id) ON DELETE RESTRICT,
  marco           text NOT NULL CHECK (marco IN ('entrada', '6m', '12m', 'cliente')),
  numero          integer NOT NULL DEFAULT 1 CHECK (numero BETWEEN 1 AND 60),
  valor           numeric(10, 2) NOT NULL CHECK (valor > 0),
  pago_em         date NOT NULL,
  registado_por   uuid NULL REFERENCES public.anew_users (id) ON DELETE SET NULL,
  registado_em    timestamptz NOT NULL DEFAULT now(),
  anulado_em      timestamptz NULL,
  anulado_por     uuid NULL REFERENCES public.anew_users (id) ON DELETE SET NULL
);
CREATE UNIQUE INDEX bmg_beta_premios_pagos_uma_vez ON public.bmg_beta_premios_pagos (indicacao_id, marco, numero) WHERE anulado_em IS NULL;
CREATE INDEX bmg_beta_premios_pagos_org_idx ON public.bmg_beta_premios_pagos (organization_id);

ALTER TABLE public.bmg_beta_premios_regras ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_beta_indicacoes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_beta_premios_pagos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bmg_beta_premios_regras, public.bmg_beta_indicacoes, public.bmg_beta_premios_pagos FROM PUBLIC, anon, authenticated;
COMMENT ON TABLE public.bmg_beta_indicacoes IS 'BMG Beta: quem indicou que pessoa ou cliente. Só pelas funções bmg_beta_premio*. Tem contactos de terceiros.';
COMMENT ON TABLE public.bmg_beta_premios_pagos IS 'BMG Beta: os prémios já pagos. O que se ganhou calcula-se em bmg_beta_premios_linhas.';

-- ---------- 2. Quem pode, e as contas ----------
CREATE FUNCTION public.bmg_beta_premios_mae(p_org uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$ SELECT e.mae FROM public.bmg_beta_ponto_empresas(p_org) e $function$;

/* Vê tudo, define as regras e regista pagamentos: o administrador, ou quem gere as comissões na BMG Services. */
CREATE FUNCTION public.bmg_beta_premios_pode(p_mae uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT p_mae IS NOT NULL AND (SELECT auth.uid()) IS NOT NULL
     AND (public.is_system_admin_user((SELECT auth.uid())) OR public.has_anew_permission_in_org((SELECT auth.uid()), 'controlo_gestao.comissoes.gerir', p_mae))
$function$;

CREATE FUNCTION public.bmg_beta_premios_exigir(p_org uuid)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_mae uuid := public.bmg_beta_premios_mae(p_org);
BEGIN
  IF NOT public.bmg_beta_premios_pode(v_mae) THEN
    RAISE EXCEPTION 'BMS104: só quem gere os prémios na BMG Services pode fazer isto.' USING ERRCODE = '42501';
  END IF;
  RETURN v_mae;
END;
$function$;

CREATE FUNCTION public.bmg_beta_premios_utilizador()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$ SELECT u.id FROM public.anew_users u WHERE u.auth_user_id = (SELECT auth.uid()) AND u.deleted_at IS NULL LIMIT 1 $function$;

/* As regras de uma empresa, com os valores de origem enquanto ninguém as gravar. */
CREATE FUNCTION public.bmg_beta_premios_regras_de(p_mae uuid)
RETURNS public.bmg_beta_premios_regras LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT coalesce((SELECT r FROM public.bmg_beta_premios_regras r WHERE r.organization_id = p_mae),
                  ROW(p_mae, true, 25, 50, 25, NULL, 1, now(), NULL)::public.bmg_beta_premios_regras)
$function$;

/* Cada prémio de cada indicação: quando se ganha, quanto, e em que pé está.
   previsto: ainda não chegou o dia, ou falta o contrato · ganho: por pagar · pago · perdido: a pessoa saiu ou o contrato acabou antes. */
CREATE FUNCTION public.bmg_beta_premios_linhas(p_mae uuid, p_quem uuid)
RETURNS TABLE (indicacao_id uuid, marco text, numero integer, quando date, valor numeric, estado text, pago_em date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  WITH hoje AS (SELECT (now() AT TIME ZONE 'Europe/Lisbon')::date AS d),
  regras AS (SELECT r.cliente_pct FROM public.bmg_beta_premios_regras_de(p_mae) r),
  i AS (SELECT x.* FROM public.bmg_beta_indicacoes x WHERE x.organization_id = p_mae AND (p_quem IS NULL OR x.quem_pessoa_id = p_quem)),
  -- quem entrou: o primeiro dia de contrato, e o dia em que ficou assinado
  gente AS (
    SELECT i.id, i.pessoa_id, i.recusada_em, i.valor_entrada, i.valor_6m, i.valor_12m, p.data_saida, ini.d AS inicio, ass.d AS assinado
      FROM i
      LEFT JOIN public.pessoas p ON p.id = i.pessoa_id AND p.deleted_at IS NULL
      LEFT JOIN LATERAL (SELECT min(v.data_inicio) AS d FROM public.pessoas_vinculos v WHERE v.pessoa_id = p.id AND v.deleted_at IS NULL) ini ON true
      LEFT JOIN LATERAL (SELECT (min(d.assinado_em) AT TIME ZONE 'Europe/Lisbon')::date AS d FROM public.pessoas_documentos d
                          WHERE d.pessoa_id = p.id AND d.tipo = 'contrato' AND d.estado IN ('assinado', 'entregue') AND d.assinado_em IS NOT NULL AND d.deleted_at IS NULL) ass ON true
     WHERE i.tipo = 'pessoa'),
  de_pessoa AS (
    SELECT g.id, m.marco, 1 AS numero, m.valor,
           CASE m.marco WHEN 'entrada' THEN CASE WHEN g.assinado IS NOT NULL THEN greatest(g.inicio, g.assinado) END
                        ELSE (g.inicio + make_interval(months => m.meses))::date END AS quando,
           g.recusada_em, g.pessoa_id, g.inicio, g.assinado, g.data_saida
      FROM gente g CROSS JOIN LATERAL (VALUES ('entrada', 0, g.valor_entrada), ('6m', 6, g.valor_6m), ('12m', 12, g.valor_12m)) m(marco, meses, valor)
     WHERE m.valor > 0),
  linhas_pessoa AS (
    SELECT x.id, x.marco, x.numero, x.quando, x.valor,
           CASE WHEN x.recusada_em IS NOT NULL OR x.data_saida < x.quando THEN 'perdido'
                -- já não tem nenhum contrato por cumprir: o que faltava não chega a acontecer
                WHEN x.inicio IS NOT NULL AND x.quando > h.d AND NOT EXISTS (SELECT 1 FROM public.pessoas_vinculos v WHERE v.pessoa_id = x.pessoa_id AND v.deleted_at IS NULL AND (v.data_fim IS NULL OR v.data_fim >= h.d)) THEN 'perdido'
                WHEN x.assinado IS NULL OR x.quando IS NULL OR x.quando > h.d THEN 'previsto'
                -- nesse dia tinha de estar com contrato: quem não foi renovado não conta
                WHEN EXISTS (SELECT 1 FROM public.pessoas_vinculos v WHERE v.pessoa_id = x.pessoa_id AND v.deleted_at IS NULL AND v.data_inicio <= x.quando AND (v.data_fim IS NULL OR v.data_fim >= x.quando)) THEN 'ganho'
                ELSE 'perdido' END AS estado
      FROM de_pessoa x CROSS JOIN hoje h),
  casa AS (
    SELECT i.id, i.recusada_em, coalesce(i.pct, r.cliente_pct) AS pct, coalesce(i.meses, 1) AS meses, n.fase, k.id AS contrato, k.data_inicio, k.data_fim, k.estado AS contrato_estado,
           coalesce(round(k.valor_avenca / CASE lower(btrim(coalesce(k.periodicidade_pagamento, ''))) WHEN 'mensal' THEN 1 WHEN 'trimestral' THEN 3 WHEN 'semestral' THEN 6 WHEN 'anual' THEN 12 END, 2), n.valor_mensal) AS mes
      FROM i CROSS JOIN regras r
      JOIN public.bmg_beta_negocios n ON n.id = i.negocio_id AND n.deleted_at IS NULL
      LEFT JOIN LATERAL (SELECT c.* FROM public.bmg_beta_contratos c WHERE c.negocio_id = n.id AND c.deleted_at IS NULL AND c.tem_avenca AND c.estado <> 'rascunho'
                          ORDER BY (c.estado = 'ativo') DESC, c.data_inicio, c.id LIMIT 1) k ON true
     WHERE i.tipo = 'cliente'),
  linhas_cliente AS (
    SELECT c.id, 'cliente'::text AS marco, g.n AS numero, (c.data_inicio + make_interval(months => g.n - 1))::date AS quando, round(c.mes * c.pct / 100, 2) AS valor,
           CASE WHEN c.recusada_em IS NOT NULL OR c.fase = 'perdido' OR c.data_fim < (c.data_inicio + make_interval(months => g.n - 1))::date THEN 'perdido'
                WHEN c.fase = 'em_servico' AND c.contrato_estado IN ('ativo', 'terminado') AND (c.data_inicio + make_interval(months => g.n - 1))::date <= h.d
                     -- um contrato terminado sem data de fim não se sabe até quando correu: só conta o 1.º mês
                     AND (c.contrato_estado = 'ativo' OR c.data_fim IS NOT NULL OR g.n = 1) THEN 'ganho'
                WHEN c.contrato_estado = 'terminado' THEN 'perdido'
                ELSE 'previsto' END AS estado
      FROM casa c CROSS JOIN hoje h CROSS JOIN LATERAL generate_series(1, c.meses) g(n)
     WHERE c.pct IS NOT NULL AND c.mes > 0),
  todas AS (SELECT * FROM linhas_pessoa UNION ALL SELECT * FROM linhas_cliente)
  -- o que se pagou manda: fica com o valor e o dia em que se pagou, mesmo que o contrato mude depois
  SELECT coalesce(t.id, p.indicacao_id), coalesce(t.marco, p.marco), coalesce(t.numero, p.numero), t.quando, coalesce(p.valor, t.valor),
         CASE WHEN p.id IS NOT NULL THEN 'pago' ELSE t.estado END, p.pago_em
    FROM todas t
    FULL JOIN (SELECT q.* FROM public.bmg_beta_premios_pagos q JOIN i ON i.id = q.indicacao_id WHERE q.anulado_em IS NULL) p
      ON p.indicacao_id = t.id AND p.marco = t.marco AND p.numero = t.numero
   WHERE p.id IS NOT NULL OR t.valor > 0
$function$;

/* As indicações em JSON. `p_tudo`: com os contactos, o nome de quem indicou e as pistas, só para quem gere. */
CREATE FUNCTION public.bmg_beta_premios_json(p_mae uuid, p_quem uuid, p_tudo boolean)
RETURNS json LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  WITH l AS (SELECT x.indicacao_id, json_agg(json_build_object('marco', x.marco, 'numero', x.numero, 'quando', x.quando, 'valor', x.valor, 'estado', x.estado, 'pago_em', x.pago_em)
                    ORDER BY array_position(ARRAY['entrada', '6m', '12m', 'cliente'], x.marco), x.numero) AS linhas
               FROM public.bmg_beta_premios_linhas(p_mae, p_quem) x GROUP BY 1)
  SELECT coalesce(json_agg((jsonb_build_object(
           'id', i.id, 'tipo', i.tipo, 'nome', i.nome, 'empresa', i.empresa, 'servicos', i.servicos, 'criada_em', i.created_at,
           'por_confirmar', i.por_confirmar IS NOT NULL, 'recusada', i.recusada_em IS NOT NULL, 'motivo', i.recusa_motivo,
           'pct', CASE WHEN i.tipo = 'cliente' THEN coalesce(i.pct, (public.bmg_beta_premios_regras_de(p_mae)).cliente_pct) END, 'meses', i.meses,
           'entrou', p.id IS NOT NULL, 'saiu', p.data_saida IS NOT NULL AND p.data_saida < current_date,
           'assinou', p.id IS NOT NULL AND EXISTS (SELECT 1 FROM public.pessoas_documentos d WHERE d.pessoa_id = p.id AND d.tipo = 'contrato' AND d.estado IN ('assinado', 'entregue') AND d.assinado_em IS NOT NULL AND d.deleted_at IS NULL),
           'fase', n.fase, 'linhas', coalesce(l.linhas, '[]'::json))
         || CASE WHEN p_tudo THEN jsonb_build_object(
           'quem_id', q.id, 'quem', q.nome_completo, 'quem_empresa', o.name, 'telefone', i.telefone, 'email', i.email, 'nota', i.nota, 'pista', i.por_confirmar,
           'pessoa_id', p.id, 'pessoa_nome', p.nome_completo, 'negocio_id', n.id, 'negocio', n.titulo,
           'fichas', CASE WHEN i.tipo = 'pessoa' AND p.id IS NULL AND i.recusada_em IS NULL THEN (
              SELECT coalesce(jsonb_agg(jsonb_build_object('id', f.id, 'nome', f.nome_completo, 'empresa', fo.name) ORDER BY f.created_at DESC), '[]'::jsonb)
                FROM public.pessoas f JOIN public.anew_organizations fo ON fo.id = f.organization_id
               WHERE f.organization_id = ANY ((SELECT e.empresas FROM public.bmg_beta_ponto_empresas(p_mae) e)::uuid[]) AND f.deleted_at IS NULL AND f.id <> i.quem_pessoa_id
                 AND NOT EXISTS (SELECT 1 FROM public.bmg_beta_indicacoes z WHERE z.pessoa_id = f.id)
                 AND (public.bmg_beta_telefone_chave(f.telefone_trabalho) = public.bmg_beta_telefone_chave(i.telefone)
                      OR lower(btrim(i.email)) IN (lower(btrim(f.email_pessoal)), lower(btrim(f.email_trabalho))) OR lower(btrim(f.nome_completo)) = lower(btrim(i.nome)))) END,
           'negocios', CASE WHEN i.tipo = 'cliente' AND n.id IS NULL AND i.recusada_em IS NULL THEN (
              SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'nome', x.titulo, 'fase', x.fase) ORDER BY x.updated_at DESC), '[]'::jsonb)
                FROM public.bmg_beta_negocios x
               WHERE x.organization_id = p_mae AND x.deleted_at IS NULL AND x.renova_contrato_id IS NULL
                 AND NOT EXISTS (SELECT 1 FROM public.bmg_beta_indicacoes z WHERE z.negocio_id = x.id)
                 AND (public.bmg_beta_telefone_chave(x.contacto_telefone) = public.bmg_beta_telefone_chave(i.telefone) OR lower(btrim(x.contacto_email)) = lower(btrim(i.email)) OR lower(btrim(x.titulo)) = lower(btrim(i.empresa)))) END)
            ELSE '{}'::jsonb END) ORDER BY i.created_at DESC, i.id), '[]'::json)
    FROM public.bmg_beta_indicacoes i
    JOIN public.pessoas q ON q.id = i.quem_pessoa_id
    JOIN public.anew_organizations o ON o.id = q.organization_id
    LEFT JOIN public.pessoas p ON p.id = i.pessoa_id AND p.deleted_at IS NULL
    LEFT JOIN public.bmg_beta_negocios n ON n.id = i.negocio_id AND n.deleted_at IS NULL
    LEFT JOIN l ON l.indicacao_id = i.id
   WHERE i.organization_id = p_mae AND (p_quem IS NULL OR i.quem_pessoa_id = p_quem)
$function$;

CREATE FUNCTION public.bmg_beta_premios_regras_json(p_mae uuid)
RETURNS json LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT json_build_object('ativo', r.ativo, 'pessoa_entrada', r.pessoa_entrada, 'pessoa_6m', r.pessoa_6m, 'pessoa_12m', r.pessoa_12m, 'cliente_pct', r.cliente_pct, 'cliente_meses', r.cliente_meses)
    FROM public.bmg_beta_premios_regras_de(p_mae) r
$function$;

-- ---------- 3. O colaborador ----------
/* A minha carteira. Quem não tem ficha recebe pessoa = null. `gere`: também pode abrir o painel. */
CREATE FUNCTION public.bmg_beta_premios_meus(p_org uuid)
RETURNS json LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  e     record;
  v_mae uuid;
BEGIN
  SELECT * INTO e FROM public.bmg_beta_ponto_eu(p_org);
  v_mae := coalesce(e.mae, public.bmg_beta_premios_mae(p_org));
  RETURN json_build_object('gere', public.bmg_beta_premios_pode(v_mae), 'regras', public.bmg_beta_premios_regras_json(v_mae),
    'pessoa', CASE WHEN e.pessoa IS NOT NULL THEN json_build_object('id', e.pessoa, 'nome', e.nome, 'empresa', e.empresa_nome) END,
    'indicacoes', CASE WHEN e.pessoa IS NOT NULL AND v_mae IS NOT NULL THEN public.bmg_beta_premios_json(v_mae, e.pessoa, false) ELSE '[]'::json END);
END;
$function$;

CREATE FUNCTION public.bmg_beta_premios_avisar(p_indicacao uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  i public.bmg_beta_indicacoes;
BEGIN
  SELECT * INTO i FROM public.bmg_beta_indicacoes WHERE id = p_indicacao;
  INSERT INTO public.notifications (user_id, organization_id, kind, type, title, message, link, entity_type, entity_id, priority, data)
  SELECT DISTINCT u.auth_user_id, i.organization_id, 'notification', 'bmg_beta_premio', CASE i.tipo WHEN 'pessoa' THEN 'Indicaram uma pessoa' ELSE 'Indicaram um cliente' END,
         (SELECT split_part(btrim(p.nome_completo), ' ', 1) FROM public.pessoas p WHERE p.id = i.quem_pessoa_id) || ' indicou «' || coalesce(i.empresa, i.nome) || '».',
         '/bmg/premios?v=gerir', 'bmg_beta_indicacao', i.id, 'normal', jsonb_build_object('modulo', 'bmg_rh', 'indicacao_id', i.id)
    FROM public.anew_memberships m
    JOIN public.anew_users u ON u.id = m.user_id AND u.deleted_at IS NULL AND u.auth_user_id IS NOT NULL
   WHERE m.organization_id = i.organization_id AND m.status = 'active' AND m.role_is_client IS NOT TRUE
     AND (public.is_system_admin_user(u.auth_user_id) OR public.has_anew_permission_in_org(u.auth_user_id, 'controlo_gestao.comissoes.gerir', i.organization_id))
  ON CONFLICT (type, entity_id, user_id) WHERE is_resolved = false DO NOTHING;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'BMG: aviso da indicação % não enviado: %', p_indicacao, SQLERRM;
END;
$function$;

/* A lead de uma indicação de cliente. */
CREATE FUNCTION public.bmg_beta_premios_criar_lead(p_indicacao uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  i     public.bmg_beta_indicacoes;
  v_neg uuid;
BEGIN
  SELECT * INTO i FROM public.bmg_beta_indicacoes WHERE id = p_indicacao FOR UPDATE;
  INSERT INTO public.bmg_beta_negocios (organization_id, titulo, contacto_nome, contacto_email, contacto_telefone, servicos, fase, canal, notas, entrada_em, entradas)
  SELECT i.organization_id, coalesce(i.empresa, i.nome), i.nome, i.email, i.telefone, i.servicos, 'lead', 'recomendacao',
         'Indicado por ' || btrim(q.nome_completo) || ' (' || o.name || ').' || coalesce(E'\n' || i.nota, ''), now(), 1
    FROM public.pessoas q JOIN public.anew_organizations o ON o.id = q.organization_id WHERE q.id = i.quem_pessoa_id
  RETURNING id INTO v_neg;
  UPDATE public.bmg_beta_indicacoes SET negocio_id = v_neg, por_confirmar = NULL WHERE id = i.id;
  PERFORM public.bmg_beta_entrada_avisar(v_neg, false);
  RETURN v_neg;
END;
$function$;

/* Indicar alguém. Um cliente segue logo para o Pipeline; o que já existe fica para o administrador decidir. */
CREATE FUNCTION public.bmg_beta_premios_indicar(p_org uuid, p_dados jsonb)
RETURNS json LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  e       record;
  r       public.bmg_beta_premios_regras;
  v_tipo  text := p_dados ->> 'tipo';
  v_nome  text := nullif(btrim(regexp_replace(coalesce(p_dados ->> 'nome', ''), '\s+', ' ', 'g')), '');
  v_emp   text := nullif(btrim(regexp_replace(coalesce(p_dados ->> 'empresa', ''), '\s+', ' ', 'g')), '');
  v_tel   text := nullif(btrim(coalesce(p_dados ->> 'telefone', '')), '');
  v_mail  text := nullif(lower(btrim(coalesce(p_dados ->> 'email', ''))), '');
  v_chave text := public.bmg_beta_telefone_chave(p_dados ->> 'telefone');
  v_serv  text[] := '{}';
  v_nota  text := nullif(btrim(coalesce(p_dados ->> 'nota', '')), '');
  v_pista text;
  v_id    uuid;
BEGIN
  SELECT * INTO e FROM public.bmg_beta_ponto_eu(p_org);
  IF e.pessoa IS NULL OR e.mae IS NULL THEN
    RAISE EXCEPTION 'BMS620: a tua conta ainda não está ligada à tua ficha de colaborador. Fala com os recursos humanos.' USING ERRCODE = '23514';
  END IF;
  r := public.bmg_beta_premios_regras_de(e.mae);
  IF NOT r.ativo THEN RAISE EXCEPTION 'BMS621: os prémios estão parados de momento.' USING ERRCODE = '23514'; END IF;
  IF v_tipo IS NULL OR v_tipo NOT IN ('pessoa', 'cliente') THEN RAISE EXCEPTION 'BMS622: escolhe se é uma pessoa ou um cliente.' USING ERRCODE = '23514'; END IF;
  IF v_nome IS NULL OR length(v_nome) NOT BETWEEN 2 AND 200 THEN RAISE EXCEPTION 'BMS622: falta o nome.' USING ERRCODE = '23514'; END IF;
  IF v_tipo = 'cliente' AND (v_emp IS NULL OR length(v_emp) > 200) THEN RAISE EXCEPTION 'BMS622: falta o nome da empresa ou do edifício.' USING ERRCODE = '23514'; END IF;
  IF v_tel IS NULL AND v_mail IS NULL THEN RAISE EXCEPTION 'BMS622: falta o telefone ou o email.' USING ERRCODE = '23514'; END IF;
  IF v_tel IS NOT NULL AND (v_chave IS NULL OR length(v_tel) > 40) THEN RAISE EXCEPTION 'BMS622: o telefone não parece certo.' USING ERRCODE = '23514'; END IF;
  IF v_mail IS NOT NULL AND (v_mail !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' OR length(v_mail) > 200) THEN RAISE EXCEPTION 'BMS622: o email não parece certo.' USING ERRCODE = '23514'; END IF;
  IF coalesce((p_dados ->> 'autorizou')::boolean, false) IS NOT TRUE THEN RAISE EXCEPTION 'BMS622: confirma primeiro que a pessoa sabe que nos deste o contacto.' USING ERRCODE = '23514'; END IF;
  IF v_tipo = 'cliente' AND jsonb_typeof(p_dados -> 'servicos') = 'array' THEN
    SELECT coalesce(array_agg(DISTINCT s), '{}') INTO v_serv FROM jsonb_array_elements_text(p_dados -> 'servicos') s WHERE s IN ('limpeza', 'manutencao', 'concierge');
  END IF;
  -- uma indicação de cada vez por pessoa, e nunca mais de 20 num dia
  PERFORM pg_advisory_xact_lock(hashtext('bmg_beta_premios:' || e.mae::text));
  IF (SELECT count(*) FROM public.bmg_beta_indicacoes x WHERE x.quem_pessoa_id = e.pessoa AND x.created_at > now() - interval '1 day') >= 20 THEN
    RAISE EXCEPTION 'BMS623: já fizeste 20 indicações hoje. Continua amanhã.' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_beta_indicacoes x WHERE x.quem_pessoa_id = e.pessoa AND x.tipo = v_tipo AND x.recusada_em IS NULL
                AND (public.bmg_beta_telefone_chave(x.telefone) = v_chave OR x.email = v_mail)) THEN
    RAISE EXCEPTION 'BMS624: já fizeste esta indicação.' USING ERRCODE = '23514';
  END IF;

  IF EXISTS (SELECT 1 FROM public.bmg_beta_indicacoes x WHERE x.organization_id = e.mae AND x.tipo = v_tipo AND x.recusada_em IS NULL
                AND (public.bmg_beta_telefone_chave(x.telefone) = v_chave OR x.email = v_mail)) THEN
    v_pista := 'Outro colega já tinha indicado este contacto.';
  ELSIF v_tipo = 'pessoa' THEN
    IF EXISTS (SELECT 1 FROM public.pessoas p WHERE p.organization_id = ANY ((SELECT x.empresas FROM public.bmg_beta_ponto_empresas(e.mae) x)::uuid[]) AND p.deleted_at IS NULL
                  AND (public.bmg_beta_telefone_chave(p.telefone_trabalho) = v_chave OR v_mail IN (lower(btrim(p.email_pessoal)), lower(btrim(p.email_trabalho))))) THEN
      v_pista := 'Já existe uma ficha com este contacto nos recursos humanos.';
    END IF;
  ELSIF EXISTS (SELECT 1 FROM public.bmg_beta_negocios n WHERE n.organization_id = e.mae AND n.deleted_at IS NULL
                   AND (public.bmg_beta_telefone_chave(n.contacto_telefone) = v_chave OR lower(btrim(n.contacto_email)) = v_mail OR lower(btrim(n.titulo)) = lower(v_emp))) THEN
    v_pista := 'Este contacto já está no Pipeline.';
  ELSIF EXISTS (SELECT 1 FROM public.bmg_beta_clientes c WHERE c.organization_id = e.mae AND c.deleted_at IS NULL
                   AND (public.bmg_beta_telefone_chave(c.contacto_telefone) = v_chave OR lower(btrim(c.contacto_email)) = v_mail OR lower(btrim(c.nome)) = lower(v_emp))) THEN
    v_pista := 'Já é cliente.';
  END IF;

  INSERT INTO public.bmg_beta_indicacoes (organization_id, quem_pessoa_id, tipo, nome, empresa, telefone, email, servicos, nota, valor_entrada, valor_6m, valor_12m, pct, meses, por_confirmar)
  VALUES (e.mae, e.pessoa, v_tipo, v_nome, CASE WHEN v_tipo = 'cliente' THEN v_emp END, v_tel, v_mail, v_serv, left(v_nota, 1000),
          CASE WHEN v_tipo = 'pessoa' THEN r.pessoa_entrada END, CASE WHEN v_tipo = 'pessoa' THEN r.pessoa_6m END, CASE WHEN v_tipo = 'pessoa' THEN r.pessoa_12m END,
          CASE WHEN v_tipo = 'cliente' THEN r.cliente_pct END, CASE WHEN v_tipo = 'cliente' THEN r.cliente_meses END, v_pista)
  RETURNING id INTO v_id;
  IF v_tipo = 'cliente' AND v_pista IS NULL THEN PERFORM public.bmg_beta_premios_criar_lead(v_id); END IF;
  PERFORM public.bmg_beta_premios_avisar(v_id);
  RETURN public.bmg_beta_premios_meus(p_org);
END;
$function$;

-- ---------- 4. O painel ----------
CREATE FUNCTION public.bmg_beta_premios_todos(p_org uuid)
RETURNS json LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_mae uuid := public.bmg_beta_premios_exigir(p_org);
BEGIN
  RETURN json_build_object('regras', public.bmg_beta_premios_regras_json(v_mae), 'indicacoes', public.bmg_beta_premios_json(v_mae, NULL, true));
END;
$function$;

CREATE FUNCTION public.bmg_beta_premios_regras_gravar(p_org uuid, p_dados jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_mae uuid := public.bmg_beta_premios_exigir(p_org);
  v_pct numeric := nullif(p_dados ->> 'cliente_pct', '')::numeric;
BEGIN
  INSERT INTO public.bmg_beta_premios_regras AS r (organization_id, ativo, pessoa_entrada, pessoa_6m, pessoa_12m, cliente_pct, cliente_meses, updated_by)
  VALUES (v_mae, (p_dados ->> 'ativo')::boolean, (p_dados ->> 'pessoa_entrada')::numeric, (p_dados ->> 'pessoa_6m')::numeric, (p_dados ->> 'pessoa_12m')::numeric, v_pct, (p_dados ->> 'cliente_meses')::integer, public.bmg_beta_premios_utilizador())
  ON CONFLICT (organization_id) DO UPDATE SET ativo = EXCLUDED.ativo, pessoa_entrada = EXCLUDED.pessoa_entrada, pessoa_6m = EXCLUDED.pessoa_6m, pessoa_12m = EXCLUDED.pessoa_12m,
    cliente_pct = EXCLUDED.cliente_pct, cliente_meses = EXCLUDED.cliente_meses, updated_by = EXCLUDED.updated_by, updated_at = now();
  -- quem indicou antes de haver percentagem fica com a primeira que se definir
  IF v_pct IS NOT NULL THEN
    UPDATE public.bmg_beta_indicacoes SET pct = v_pct, meses = (p_dados ->> 'cliente_meses')::integer WHERE organization_id = v_mae AND tipo = 'cliente' AND pct IS NULL;
  END IF;
EXCEPTION
  WHEN check_violation OR not_null_violation OR invalid_text_representation OR numeric_value_out_of_range THEN
    RAISE EXCEPTION 'BMS625: há um valor que não está certo. Vê os números e tenta outra vez.' USING ERRCODE = '23514';
END;
$function$;

/* Tratar uma indicação: ligar à ficha ou ao negócio, criar a lead, recusar (com motivo) ou repor. */
CREATE FUNCTION public.bmg_beta_premios_tratar(p_org uuid, p_id uuid, p_acao text, p_alvo uuid, p_motivo text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_mae uuid := public.bmg_beta_premios_exigir(p_org);
  i     public.bmg_beta_indicacoes;
BEGIN
  -- a mesma porta de quem paga: não se recusa uma indicação enquanto se regista o pagamento dela
  PERFORM pg_advisory_xact_lock(hashtext('bmg_beta_premios:' || v_mae::text));
  SELECT * INTO i FROM public.bmg_beta_indicacoes x WHERE x.id = p_id AND x.organization_id = v_mae FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMS626: esta indicação já não existe.' USING ERRCODE = 'P0002'; END IF;
  IF p_acao IN ('recusar', 'desligar') AND EXISTS (SELECT 1 FROM public.bmg_beta_premios_pagos q WHERE q.indicacao_id = i.id AND q.anulado_em IS NULL) THEN
    RAISE EXCEPTION 'BMS627: já se pagou um prémio desta indicação. Anula primeiro o pagamento.' USING ERRCODE = '23514';
  END IF;
  IF p_acao = 'recusar' THEN
    IF length(btrim(coalesce(p_motivo, ''))) < 3 THEN RAISE EXCEPTION 'BMS628: diz porquê: o colega vê o motivo.' USING ERRCODE = '23514'; END IF;
    UPDATE public.bmg_beta_indicacoes SET recusada_em = now(), recusada_por = public.bmg_beta_premios_utilizador(), recusa_motivo = left(btrim(p_motivo), 300) WHERE id = i.id;
  ELSIF p_acao = 'repor' THEN
    UPDATE public.bmg_beta_indicacoes SET recusada_em = NULL, recusada_por = NULL, recusa_motivo = NULL WHERE id = i.id;
  ELSIF p_acao = 'desligar' THEN
    UPDATE public.bmg_beta_indicacoes SET pessoa_id = NULL, negocio_id = NULL WHERE id = i.id;
  ELSIF i.recusada_em IS NOT NULL THEN
    RAISE EXCEPTION 'BMS629: esta indicação está recusada. Repõe-na primeiro.' USING ERRCODE = '23514';
  ELSIF p_acao = 'ligar' AND i.tipo = 'pessoa' THEN
    IF p_alvo = i.quem_pessoa_id OR NOT EXISTS (SELECT 1 FROM public.pessoas p WHERE p.id = p_alvo AND p.deleted_at IS NULL AND p.organization_id = ANY ((SELECT x.empresas FROM public.bmg_beta_ponto_empresas(v_mae) x)::uuid[])) THEN
      RAISE EXCEPTION 'BMS630: essa ficha não serve para esta indicação.' USING ERRCODE = '23514';
    END IF;
    UPDATE public.bmg_beta_indicacoes SET pessoa_id = p_alvo, por_confirmar = NULL WHERE id = i.id;
  ELSIF p_acao = 'ligar' THEN
    IF NOT EXISTS (SELECT 1 FROM public.bmg_beta_negocios n WHERE n.id = p_alvo AND n.organization_id = v_mae AND n.deleted_at IS NULL) THEN
      RAISE EXCEPTION 'BMS630: esse negócio já não existe.' USING ERRCODE = '23514';
    END IF;
    UPDATE public.bmg_beta_indicacoes SET negocio_id = p_alvo, por_confirmar = NULL WHERE id = i.id;
  ELSIF p_acao = 'lead' AND i.tipo = 'cliente' AND i.negocio_id IS NULL THEN
    PERFORM public.bmg_beta_premios_criar_lead(i.id);
  ELSIF p_acao = 'confirmar' THEN
    UPDATE public.bmg_beta_indicacoes SET por_confirmar = NULL WHERE id = i.id;
  ELSE
    RAISE EXCEPTION 'BMS626: não dá para fazer isso a esta indicação.' USING ERRCODE = '23514';
  END IF;
  UPDATE public.notifications SET is_resolved = true, resolved_at = now(), resolved_reason = 'Já se tratou desta indicação'
   WHERE type = 'bmg_beta_premio' AND entity_id = i.id AND is_resolved = false;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'BMS631: já está ligado à indicação de outra pessoa.' USING ERRCODE = '23514';
END;
$function$;

/* Registar o pagamento de tudo o que uma pessoa tem por receber. O total que se viu tem de bater certo com o da base: se mudou, volta-se a ver. */
CREATE FUNCTION public.bmg_beta_premios_pagar(p_org uuid, p_quem uuid, p_total numeric, p_dia date)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_mae   uuid := public.bmg_beta_premios_exigir(p_org);
  v_total numeric;
  v_n     integer;
BEGIN
  IF p_quem IS NULL OR p_dia IS NULL OR p_dia > (now() AT TIME ZONE 'Europe/Lisbon')::date OR p_dia < current_date - 366 THEN RAISE EXCEPTION 'BMS632: escolhe o dia em que se pagou, até hoje.' USING ERRCODE = '23514'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('bmg_beta_premios:' || v_mae::text));
  -- compara-se com o que se registou mesmo: se não bater certo, nada fica
  WITH pagos AS (
    INSERT INTO public.bmg_beta_premios_pagos (organization_id, indicacao_id, marco, numero, valor, pago_em, registado_por)
    SELECT v_mae, l.indicacao_id, l.marco, l.numero, l.valor, p_dia, public.bmg_beta_premios_utilizador() FROM public.bmg_beta_premios_linhas(v_mae, p_quem) l WHERE l.estado = 'ganho'
    RETURNING valor)
  SELECT count(*), sum(valor) INTO v_n, v_total FROM pagos;
  IF v_total IS DISTINCT FROM p_total THEN RAISE EXCEPTION 'BMS633: o valor mudou entretanto. Vê outra vez antes de registar.' USING ERRCODE = '23514'; END IF;
  RETURN v_n;
END;
$function$;

/* Enganei-me: o prémio volta a ficar por pagar. Fica registado quem anulou. */
CREATE FUNCTION public.bmg_beta_premios_anular(p_org uuid, p_indicacao uuid, p_marco text, p_numero integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_mae uuid := public.bmg_beta_premios_exigir(p_org);
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('bmg_beta_premios:' || v_mae::text));
  UPDATE public.bmg_beta_premios_pagos SET anulado_em = now(), anulado_por = public.bmg_beta_premios_utilizador()
   WHERE organization_id = v_mae AND indicacao_id = p_indicacao AND marco = p_marco AND numero = p_numero AND anulado_em IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMS626: esse pagamento já não está registado.' USING ERRCODE = 'P0002'; END IF;
END;
$function$;

-- ---------- 5. Portas ----------
DO $portas$
DECLARE f record;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS nome, p.proname FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname LIKE 'bmg\_beta\_premios\_%' LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.nome);
    IF f.proname IN ('bmg_beta_premios_meus', 'bmg_beta_premios_indicar', 'bmg_beta_premios_todos', 'bmg_beta_premios_regras_gravar', 'bmg_beta_premios_tratar', 'bmg_beta_premios_pagar', 'bmg_beta_premios_anular') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.nome);
    END IF;
  END LOOP;
END;
$portas$;

NOTIFY pgrst, 'reload schema';
COMMIT;
