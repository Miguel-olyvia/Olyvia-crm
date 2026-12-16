-- ==============================================================================
-- 20270165000000 — BMG-Services, Fase 5 (1/3): Relatório mensal de Facility Management
-- ==============================================================================
-- Pedido do utilizador (16/12/2026, via coordenador): Fase 5 — portal do cliente, relatório mensal e fotografias 360°.
-- Desenho: vault/olyvia-edificios/f5-desenho-bd.md. Protótipo: vRelatorio(b) (ação rápida «Relatório do mês» do cartão).
--
-- O relatório é da DONA do edifício (a BMGest). O gestor FM prepara-o (resumo, satisfação trimestral, riscos/decisões/próximo
-- mês escritos à mão) e ENVIA-O ao cliente. Os números (KPIs, ocorrências, riscos, decisões, próximo mês, estado dos espaços,
-- portaria e material) calculam-se ao vivo a partir das Fases 1 a 4 enquanto o relatório está em rascunho e CONGELAM-SE no envio
-- (bmg_relatorio_envios: uma linha por versão, nunca se altera). Para corrigir um relatório enviado, reabre-se com motivo:
-- volta a rascunho na versão seguinte; o cliente continua a ver a última versão enviada até a nova ser enviada.
-- Nunca entram custos internos no documento do cliente (o material conta-se em linhas, sem valor).
--
-- O que cria (só objetos NOVOS; nenhuma função existente é alterada):
--  · Tabelas: bmg_relatorios, bmg_relatorio_itens, bmg_relatorio_envios.
--  · Auxiliares internas (sem EXECUTE para authenticated): bmg_servico_cliente, bmg_relatorio_oc, bmg_relatorio_calcular,
--    bmg_relatorio_documento.
--  · RPC: bmg_ler_relatorio, bmg_ler_relatorios, bmg_guardar_relatorio, bmg_guardar_item_relatorio, bmg_apagar_item_relatorio,
--         bmg_enviar_relatorio, bmg_reabrir_relatorio.
-- Quem pode: ler — bmg.relatorio.ver ou bmg.relatorio.publicar na DONA do edifício; escrever/enviar/reabrir —
-- bmg.relatorio.publicar na dona. (As filhas BM24/BMClean/BMConcierge não leem o relatório do cliente: ele mostra FM e portaria.)
-- Reversão: supabase/rascunhos/f5/REVERTER-f5.sql (secção 1).
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_fm_backlog') IS NULL OR to_regclass('public.bmg_concierge_encomendas') IS NULL
     OR to_regclass('public.bmg_limpeza_tarefas') IS NULL OR to_regclass('public.bmg_ocorrencia_material') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam as Fases 1 a 4.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.anew_permissions WHERE code = 'bmg.relatorio.ver')
     OR NOT EXISTS (SELECT 1 FROM public.anew_permissions WHERE code = 'bmg.relatorio.publicar') THEN
    RAISE EXCEPTION 'G1: faltam as permissões bmg.relatorio.*.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relname IN ('bmg_relatorios', 'bmg_relatorio_itens', 'bmg_relatorio_envios')) THEN
    RAISE EXCEPTION 'G2: já existem tabelas desta migração.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname IN ('bmg_servico_cliente', 'bmg_relatorio_oc', 'bmg_relatorio_calcular', 'bmg_relatorio_documento',
                'bmg_trg_relatorio_envio_imutavel', 'bmg_ler_relatorio', 'bmg_ler_relatorios', 'bmg_guardar_relatorio',
                'bmg_guardar_item_relatorio', 'bmg_apagar_item_relatorio', 'bmg_enviar_relatorio', 'bmg_reabrir_relatorio')) THEN
    RAISE EXCEPTION 'G2: já há funções com estes nomes.';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. Tabelas
-- ==============================================================================
CREATE TABLE public.bmg_relatorios (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id   uuid NOT NULL,                                   -- a dona do edifício (BMGest)
  edificio_id       uuid NOT NULL,
  mes               date NOT NULL CHECK (mes = date_trunc('month', mes)::date),
  estado            text NOT NULL DEFAULT 'rascunho' CHECK (estado IN ('rascunho', 'enviado')),
  versao            smallint NOT NULL DEFAULT 1 CHECK (versao BETWEEN 1 AND 99),
  resumo            text NULL CHECK (resumo IS NULL OR length(resumo) <= 4000),          -- texto do gestor (junta-se ao automático)
  satisfacao        numeric(3,1) NULL CHECK (satisfacao IS NULL OR satisfacao BETWEEN 0 AND 10),   -- trimestral, à mão
  reaberto_motivo   text NULL CHECK (reaberto_motivo IS NULL OR length(reaberto_motivo) <= 1000),
  enviado_em        timestamptz NULL,
  enviado_por       uuid NULL,
  enviado_por_nome  text NULL,
  demo              boolean NOT NULL DEFAULT false,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  created_by        uuid NULL,
  updated_by        uuid NULL,
  CONSTRAINT bmg_relatorios_mes_uq UNIQUE (edificio_id, mes),
  CONSTRAINT bmg_relatorios_id_org_ed_key UNIQUE (id, organization_id, edificio_id),
  CONSTRAINT bmg_relatorios_edificio_fkey FOREIGN KEY (edificio_id, organization_id)
    REFERENCES public.bmg_edificios(id, organization_id) ON DELETE CASCADE,
  CONSTRAINT bmg_relatorios_envio CHECK ((estado = 'enviado') = (enviado_em IS NOT NULL))
);
CREATE INDEX bmg_relatorios_org_mes_idx ON public.bmg_relatorios (organization_id, mes);
CREATE INDEX bmg_relatorios_edificio_org_idx ON public.bmg_relatorios (edificio_id, organization_id);
COMMENT ON TABLE public.bmg_relatorios IS
  'BMG Fase 5: relatório mensal de FM por edifício e mês (organization_id = dona). Rascunho calcula ao vivo; o envio congela em bmg_relatorio_envios. Escrita só por RPC.';

CREATE TABLE public.bmg_relatorio_itens (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL,
  edificio_id      uuid NOT NULL,
  relatorio_id     uuid NOT NULL,
  tipo             text NOT NULL CHECK (tipo IN ('destaque', 'risco', 'decisao', 'proximo')),
  texto            text NOT NULL CHECK (length(btrim(texto)) BETWEEN 1 AND 300),
  detalhe          text NULL CHECK (detalhe IS NULL OR length(detalhe) <= 600),
  ordem            smallint NOT NULL DEFAULT 0 CHECK (ordem BETWEEN 0 AND 999),
  demo             boolean NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid NULL,
  CONSTRAINT bmg_relatorio_itens_relatorio_fkey FOREIGN KEY (relatorio_id, organization_id, edificio_id)
    REFERENCES public.bmg_relatorios(id, organization_id, edificio_id) ON DELETE CASCADE
);
CREATE INDEX bmg_relatorio_itens_fk_idx ON public.bmg_relatorio_itens (relatorio_id, organization_id, edificio_id);
CREATE INDEX bmg_relatorio_itens_org_idx ON public.bmg_relatorio_itens (organization_id);
COMMENT ON TABLE public.bmg_relatorio_itens IS 'BMG Fase 5: linhas escritas à mão no relatório (destaques, riscos, decisões, próximo mês). Origem = manual.';

CREATE TABLE public.bmg_relatorio_envios (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id     uuid NOT NULL,
  edificio_id         uuid NOT NULL,
  relatorio_id        uuid NOT NULL,
  mes                 date NOT NULL,
  versao              smallint NOT NULL CHECK (versao BETWEEN 1 AND 99),
  conteudo            jsonb NOT NULL CHECK (jsonb_typeof(conteudo) = 'object' AND pg_column_size(conteudo) <= 524288),
  motivo_retificacao  text NULL CHECK (motivo_retificacao IS NULL OR length(motivo_retificacao) <= 1000),
  enviado_em          timestamptz NOT NULL DEFAULT now(),
  enviado_por         uuid NULL,
  enviado_por_nome    text NULL,
  substituido_em      timestamptz NULL,
  demo                boolean NOT NULL DEFAULT false,
  CONSTRAINT bmg_relatorio_envios_versao_uq UNIQUE (relatorio_id, versao),
  CONSTRAINT bmg_relatorio_envios_relatorio_fkey FOREIGN KEY (relatorio_id, organization_id, edificio_id)
    REFERENCES public.bmg_relatorios(id, organization_id, edificio_id) ON DELETE CASCADE
);
CREATE INDEX bmg_relatorio_envios_fk_idx ON public.bmg_relatorio_envios (relatorio_id, organization_id, edificio_id);
CREATE INDEX bmg_relatorio_envios_edificio_mes_idx ON public.bmg_relatorio_envios (edificio_id, mes, versao DESC);
CREATE INDEX bmg_relatorio_envios_org_idx ON public.bmg_relatorio_envios (organization_id);
COMMENT ON TABLE public.bmg_relatorio_envios IS
  'BMG Fase 5: cada envio do relatório ao cliente, congelado (conteudo = o documento tal como o cliente o viu). Nunca se altera; só substituido_em é preenchido uma vez quando sai a versão seguinte.';

CREATE TRIGGER trg_bmg_relatorios_updated_at BEFORE UPDATE ON public.bmg_relatorios
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_bmg_relatorios_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_relatorios
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();
CREATE TRIGGER trg_bmg_relatorio_itens_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_relatorio_itens
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();
CREATE TRIGGER trg_bmg_relatorio_envios_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_relatorio_envios
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();

-- Envio congelado: só substituido_em pode passar de NULL a preenchido (uma vez); nada mais muda.
CREATE FUNCTION public.bmg_trg_relatorio_envio_imutavel()
RETURNS trigger LANGUAGE plpgsql SET search_path = ''
AS $function$
BEGIN
  IF OLD.substituido_em IS NOT NULL OR NEW.substituido_em IS NULL
     OR (to_jsonb(NEW) - 'substituido_em') IS DISTINCT FROM (to_jsonb(OLD) - 'substituido_em') THEN
    RAISE EXCEPTION 'BMG070: Um relatório enviado não se altera.' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER trg_bmg_relatorio_envios_10_imutavel BEFORE UPDATE ON public.bmg_relatorio_envios
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_relatorio_envio_imutavel();

REVOKE ALL ON public.bmg_relatorios, public.bmg_relatorio_itens, public.bmg_relatorio_envios FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.bmg_relatorios, public.bmg_relatorio_itens, public.bmg_relatorio_envios TO authenticated;
GRANT ALL ON public.bmg_relatorios, public.bmg_relatorio_itens, public.bmg_relatorio_envios TO service_role;

ALTER TABLE public.bmg_relatorios       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_relatorio_itens  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bmg_relatorio_envios ENABLE ROW LEVEL SECURITY;

-- Leitura: relatorio.ver ou relatorio.publicar na dona (o cliente do portal lê só pelas RPC do portal).
CREATE POLICY bmg_relatorios_ler ON public.bmg_relatorios AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.relatorio.ver'))
       OR organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.relatorio.publicar')));
CREATE POLICY bmg_relatorio_itens_ler ON public.bmg_relatorio_itens AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.relatorio.ver'))
       OR organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.relatorio.publicar')));
CREATE POLICY bmg_relatorio_envios_ler ON public.bmg_relatorio_envios AS PERMISSIVE FOR SELECT TO authenticated
USING (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.relatorio.ver'))
       OR organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.relatorio.publicar')));

-- ==============================================================================
-- 2. Auxiliares internas
-- ==============================================================================
-- O serviço como o cliente o lê (tudo o que o cliente vê diz só BMG-Services).
CREATE FUNCTION public.bmg_servico_cliente(p_org uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT CASE op.tipo_negocio WHEN 'gestao_fm' THEN 'Facility Management' WHEN 'manutencao' THEN 'Manutenção'
                              WHEN 'limpeza' THEN 'Limpeza' WHEN 'concierge' THEN 'Concierge' ELSE 'BMG-Services' END
    FROM public.org_perfil op WHERE op.organization_id = p_org
$function$;

-- Ocorrências ativas num período (abertas em algum momento entre p_ini e p_corte), com o limite do SLA e se ainda estavam
-- abertas no corte. Interna.
CREATE FUNCTION public.bmg_relatorio_oc(p_edificio uuid, p_ini timestamptz, p_corte timestamptz)
RETURNS TABLE (id uuid, organization_id uuid, espaco_id uuid, titulo text, numero text, tipo text, prioridade text, estado text,
               criada_em timestamptz, resolvida_em timestamptz, limite timestamptz, aberta_corte boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT o.id, o.organization_id, o.espaco_id, o.titulo, o.numero, o.tipo, o.prioridade, o.estado, o.criada_em, o.resolvida_em,
         CASE WHEN o.sla_horas IS NULL THEN NULL ELSE o.criada_em + make_interval(hours => o.sla_horas) END,
         (o.resolvida_em IS NULL OR o.resolvida_em >= p_corte)
    FROM public.bmg_ocorrencias o
   WHERE o.edificio_id = p_edificio AND o.criada_em < p_corte AND (o.resolvida_em IS NULL OR o.resolvida_em >= p_ini)
$function$;

-- Calcula o documento do mês (sem permissões: só é chamada pelas RPC, que verificam). Nunca põe custos internos.
-- Referência temporal: o fim do mês (ou agora, se o mês ainda corre). Estados atuais (equipamentos, limpeza, backlog) são os do
-- momento do cálculo — é por isso que o envio congela o documento.
CREATE FUNCTION public.bmg_relatorio_calcular(p_edificio uuid, p_mes date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  e public.bmg_edificios%ROWTYPE;
  v_ini date := date_trunc('month', p_mes)::date;
  v_fim date := (date_trunc('month', p_mes) + interval '1 month - 1 day')::date;
  v_hoje date := public.bmg_hoje();
  v_corte_d date;
  v_ini_ts timestamptz;
  v_corte timestamptz;
  v_res int; v_trat int; v_pri int; v_pri_conc int; v_pri_ok int; v_sla_n int; v_sla_ok int; v_pz_n int; v_pz_ok int;
  v_mat int; v_enc int; v_vis int; v_conc boolean;
  v_ocs jsonb; v_esp jsonb; v_riscos jsonb; v_dec jsonb; v_prox jsonb; v_kpis jsonb;
  v_resumo text;
BEGIN
  SELECT * INTO e FROM public.bmg_edificios WHERE id = p_edificio;
  IF NOT FOUND THEN RETURN NULL; END IF;
  v_corte_d := least(v_fim, v_hoje);
  v_ini_ts := v_ini::timestamp AT TIME ZONE 'Europe/Lisbon';
  v_corte := least(now(), (v_fim + 1)::timestamp AT TIME ZONE 'Europe/Lisbon');

  SELECT count(*) FILTER (WHERE NOT aberta_corte), count(*) FILTER (WHERE aberta_corte),
         count(*) FILTER (WHERE limite IS NOT NULL),
         count(*) FILTER (WHERE limite IS NOT NULL AND ((NOT aberta_corte AND resolvida_em <= limite) OR (aberta_corte AND v_corte <= limite)))
    INTO v_res, v_trat, v_sla_n, v_sla_ok FROM public.bmg_relatorio_oc(p_edificio, v_ini_ts, v_corte);

  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', t.id, 'numero', t.numero, 'titulo', t.titulo, 'servico', public.bmg_servico_cliente(t.organization_id),
           'espaco', s.nome, 'criada_em', t.criada_em, 'resolvida_em', CASE WHEN t.aberta_corte THEN NULL ELSE t.resolvida_em END,
           'estado', CASE WHEN NOT t.aberta_corte THEN 'Resolvida' WHEN t.estado = 'aberta' THEN 'Recebida' ELSE 'Em tratamento' END)
           ORDER BY t.aberta_corte DESC, CASE t.prioridade WHEN 'alta' THEN 0 WHEN 'media' THEN 1 ELSE 2 END, t.criada_em DESC), '[]'::jsonb)
    INTO v_ocs FROM public.bmg_relatorio_oc(p_edificio, v_ini_ts, v_corte) t LEFT JOIN public.bmg_espacos s ON s.id = t.espaco_id;

  -- estado dos espaços (no corte)
  WITH oc AS (SELECT * FROM public.bmg_relatorio_oc(p_edificio, v_ini_ts, v_corte) WHERE aberta_corte)
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'nome', s.nome,
           'estado', CASE WHEN EXISTS (SELECT 1 FROM oc t WHERE t.espaco_id = s.id AND t.prioridade = 'alta') THEN 'atencao'
                          WHEN EXISTS (SELECT 1 FROM oc t WHERE t.espaco_id = s.id) THEN 'acompanhamento'
                          ELSE 'conforme' END)
           ORDER BY s.nivel, s.nome), '[]'::jsonb)
    INTO v_esp FROM public.bmg_espacos s WHERE s.edificio_id = p_edificio;

  -- prioridades do backlog FM (estado atual)
  SELECT count(*), count(*) FILTER (WHERE b.estado = 'concluida'), count(*) FILTER (WHERE b.estado IN ('concluida', 'em_curso'))
    INTO v_pri, v_pri_conc, v_pri_ok FROM public.bmg_fm_backlog b WHERE b.edificio_id = p_edificio AND b.prioridade = 'alta';

  -- prazos legais
  SELECT count(*), count(*) FILTER (WHERE z.termo >= v_corte_d)
    INTO v_pz_n, v_pz_ok FROM public.bmg_fm_prazos z WHERE z.edificio_id = p_edificio AND z.tipo = 'prazo_legal';

  -- material (só o número de linhas: nunca o custo) e portaria
  SELECT count(*) INTO v_mat FROM public.bmg_ocorrencia_material m
   WHERE m.edificio_id = p_edificio AND m.created_at >= v_ini_ts AND m.created_at < v_corte;
  v_conc := EXISTS (SELECT 1 FROM public.bmg_edificio_orgs l WHERE l.edificio_id = p_edificio AND l.papel = 'concierge'
                       AND l.desde <= v_corte_d AND (l.ate IS NULL OR l.ate >= v_ini));
  SELECT count(*) INTO v_enc FROM public.bmg_concierge_encomendas x WHERE x.edificio_id = p_edificio AND x.recebida_em >= v_ini_ts AND x.recebida_em < v_corte;
  SELECT count(*) INTO v_vis FROM public.bmg_concierge_visitas x WHERE x.edificio_id = p_edificio AND x.data BETWEEN v_ini AND v_corte_d;

  -- riscos
  SELECT coalesce(jsonb_agg(r.x ORDER BY r.o, r.x ->> 'texto'), '[]'::jsonb) INTO v_riscos FROM (
    SELECT 1 AS o, jsonb_build_object('texto', 'Prazo legal ultrapassado: ' || z.descricao, 'origem', 'auto', 'ref', 'prazo') AS x
      FROM public.bmg_fm_prazos z WHERE z.edificio_id = p_edificio AND z.tipo = 'prazo_legal' AND z.termo < v_corte_d
    UNION ALL
    SELECT 2, jsonb_build_object('texto', 'Equipamento ' || CASE q.estado WHEN 'avariado' THEN 'avariado' ELSE 'fora de serviço' END || ': ' || q.nome,
                                 'origem', 'auto', 'ref', 'equipamento')
      FROM public.bmg_equipamentos q WHERE q.edificio_id = p_edificio AND q.estado IN ('avariado', 'fora_servico')
    UNION ALL
    SELECT 3, jsonb_build_object('texto', i.tipo || ' fora de prazo', 'origem', 'auto', 'ref', 'inspecao')
      FROM public.bmg_inspecoes i WHERE i.edificio_id = p_edificio AND i.validade < v_corte_d
    UNION ALL
    SELECT 4, jsonb_build_object('texto', 'SLA ultrapassado: ' || t.titulo, 'origem', 'auto', 'ref', 'ocorrencia')
      FROM public.bmg_relatorio_oc(p_edificio, v_ini_ts, v_corte) t WHERE t.aberta_corte AND t.limite IS NOT NULL AND v_corte > t.limite
    UNION ALL
    SELECT 5, jsonb_build_object('texto', 'Limpeza em atraso: ' || l.tarefa, 'origem', 'auto', 'ref', 'limpeza')
      FROM public.bmg_limpeza_tarefas l
     WHERE l.edificio_id = p_edificio AND l.ativa AND coalesce(l.ultima_em + l.frequencia_dias, v_hoje) < v_hoje
  ) r;

  -- decisões pendentes (do cliente)
  SELECT coalesce(jsonb_agg(d.x ORDER BY d.o, d.x ->> 'titulo'), '[]'::jsonb) INTO v_dec FROM (
    SELECT 1 AS o, jsonb_build_object('titulo', b.intervencao, 'origem', 'auto', 'ref', 'backlog',
             'detalhe', CASE b.estado WHEN 'aguarda_aprovacao' THEN 'Aguarda aprovação' ELSE 'Aguarda 3 propostas' END,
             'valor', b.estimativa) AS x
      FROM public.bmg_fm_backlog b WHERE b.edificio_id = p_edificio AND b.estado IN ('aguarda_aprovacao', 'aguarda_3_propostas')
    UNION ALL
    SELECT 2, jsonb_build_object('titulo', z.descricao, 'origem', 'auto', 'ref', 'prazo',
             'detalhe', 'Renovar, renegociar ou terminar até ' || to_char(z.termo, 'DD/MM/YYYY'), 'data', z.termo)
      FROM public.bmg_fm_prazos z WHERE z.edificio_id = p_edificio AND z.decisao IS NULL AND z.termo - v_corte_d <= 60
    UNION ALL
    SELECT 3, jsonb_build_object('titulo', o.titulo, 'origem', 'auto', 'ref', 'estimativa', 'estimativa_id', x.id,
             'detalhe', 'Aprovar a estimativa', 'valor', x.valor)
      FROM public.bmg_ocorrencias o
      JOIN LATERAL (SELECT y.id, y.valor, y.estado FROM public.bmg_estimativas y WHERE y.ocorrencia_id = o.id
                     ORDER BY y.versao DESC LIMIT 1) x ON x.estado = 'enviada'
     WHERE o.edificio_id = p_edificio AND o.tipo = 'corretiva' AND o.estado <> 'resolvida'
  ) d;

  -- próximo mês
  SELECT coalesce(jsonb_agg(p.x ORDER BY p.x ->> 'data', p.x ->> 'titulo'), '[]'::jsonb) INTO v_prox FROM (
    SELECT jsonb_build_object('titulo', q.nome, 'detalhe', 'Revisão preventiva', 'data', q.proxima_revisao, 'origem', 'auto') AS x
      FROM public.bmg_equipamentos q WHERE q.edificio_id = p_edificio AND q.proxima_revisao BETWEEN v_corte_d AND v_corte_d + 35
    UNION ALL
    SELECT jsonb_build_object('titulo', i.tipo, 'detalhe', 'Inspeção até', 'data', i.validade, 'origem', 'auto')
      FROM public.bmg_inspecoes i WHERE i.edificio_id = p_edificio AND i.validade BETWEEN v_corte_d AND v_corte_d + 60
  ) p;

  v_kpis := jsonb_build_array(
    jsonb_build_object('chave', 'prioridades', 'titulo', 'Conclusão das prioridades', 'unidade', '%', 'alvo', 'Alvo ≥ 80 %',
      'valor', CASE WHEN v_pri = 0 THEN 100 ELSE round(v_pri_ok * 100.0 / v_pri) END,
      'cumprido', CASE WHEN v_pri = 0 THEN true ELSE round(v_pri_ok * 100.0 / v_pri) >= 80 END),
    jsonb_build_object('chave', 'sla', 'titulo', 'SLA de resposta e resolução', 'unidade', '%', 'alvo', 'Dentro do alvo do contrato',
      'valor', CASE WHEN v_sla_n = 0 THEN 100 ELSE round(v_sla_ok * 100.0 / v_sla_n) END,
      'cumprido', CASE WHEN v_sla_n = 0 THEN true ELSE round(v_sla_ok * 100.0 / v_sla_n) >= 90 END),
    jsonb_build_object('chave', 'faturacao_fornecedores', 'titulo', 'Faturação validada no prazo', 'unidade', '%', 'alvo', 'Alvo 100 %',
      'valor', NULL, 'cumprido', NULL, 'nota', 'Sem dados: a faturação de fornecedores por edifício ainda não está na base.'),
    jsonb_build_object('chave', 'prazos_legais', 'titulo', 'Prazos legais cumpridos', 'unidade', '%', 'alvo', 'Alvo 100 %',
      'valor', CASE WHEN v_pz_n = 0 THEN 100 ELSE round(v_pz_ok * 100.0 / v_pz_n) END,
      'cumprido', v_pz_n = 0 OR v_pz_ok = v_pz_n),
    jsonb_build_object('chave', 'satisfacao', 'titulo', 'Satisfação (trimestral)', 'unidade', '/10', 'alvo', 'Alvo ≥ 8,0',
      'valor', NULL, 'cumprido', NULL));

  v_resumo := v_res || CASE WHEN v_res = 1 THEN ' ocorrência resolvida' ELSE ' ocorrências resolvidas' END
           || ' e ' || v_trat || ' em tratamento. '
           || v_pri_conc || ' de ' || v_pri || ' prioridades concluídas. '
           || CASE WHEN jsonb_array_length(v_dec) = 0 THEN 'Sem decisões pendentes.'
                   WHEN jsonb_array_length(v_dec) = 1 THEN '1 decisão aguarda a vossa aprovação.'
                   ELSE jsonb_array_length(v_dec) || ' decisões aguardam a vossa aprovação.' END
           || CASE WHEN v_mat > 0 THEN ' Material aplicado nas ocorrências do mês: ' || v_mat
                                       || CASE WHEN v_mat = 1 THEN ' artigo.' ELSE ' artigos.' END ELSE '' END
           || CASE WHEN v_conc THEN ' Portaria: ' || v_enc || CASE WHEN v_enc = 1 THEN ' encomenda recebida' ELSE ' encomendas recebidas' END
                                    || ' e ' || v_vis || CASE WHEN v_vis = 1 THEN ' visita registada.' ELSE ' visitas registadas.' END
                   ELSE '' END;

  RETURN jsonb_build_object(
    'marca', 'BMG-Services',
    'mes', v_ini, 'referencia', v_corte,
    'edificio', jsonb_build_object('id', e.id, 'nome', e.nome, 'morada', e.morada, 'cliente', e.admin_nome,
      'maquete', jsonb_build_object('pisos', e.pisos, 'caves', e.caves, 'fracoes_por_piso', e.fracoes_por_piso, 'ano', e.ano,
        'estilo', e.estilo, 'cobertura', e.cobertura, 'cor', e.cor, 'largura', e.largura, 'profundidade', e.profundidade,
        'altura_piso', e.altura_piso)),
    'gestor', jsonb_build_object('nome', public.bmg_pessoa_nome(e.gestor_pessoa_id),
      'telefone', (SELECT p.telefone_trabalho FROM public.pessoas p WHERE p.id = e.gestor_pessoa_id)),
    'resumo_auto', v_resumo,
    'numeros', jsonb_build_object('resolvidas', v_res, 'em_tratamento', v_trat, 'prioridades', v_pri, 'prioridades_concluidas', v_pri_conc,
      'decisoes', jsonb_array_length(v_dec), 'material_linhas', v_mat, 'tem_concierge', v_conc,
      'encomendas', CASE WHEN v_conc THEN v_enc END, 'visitas', CASE WHEN v_conc THEN v_vis END),
    'kpis', v_kpis, 'espacos', v_esp, 'ocorrencias', v_ocs, 'riscos', v_riscos, 'decisoes', v_dec, 'proximo_mes', v_prox);
END;
$function$;

-- Documento completo: o calculado + o que o gestor escreveu (resumo, satisfação, linhas à mão).
CREATE FUNCTION public.bmg_relatorio_documento(p_edificio uuid, p_mes date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  r public.bmg_relatorios%ROWTYPE;
  d jsonb;
  v_man jsonb;
BEGIN
  d := public.bmg_relatorio_calcular(p_edificio, p_mes);
  IF d IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO r FROM public.bmg_relatorios WHERE edificio_id = p_edificio AND mes = date_trunc('month', p_mes)::date;
  IF NOT FOUND THEN
    RETURN d || jsonb_build_object('resumo_gestor', NULL, 'destaques', '[]'::jsonb);
  END IF;
  -- satisfação (à mão)
  d := jsonb_set(d, '{kpis}', (SELECT jsonb_agg(CASE WHEN k ->> 'chave' = 'satisfacao'
                                                    THEN k || jsonb_build_object('valor', r.satisfacao,
                                                                                 'cumprido', CASE WHEN r.satisfacao IS NULL THEN NULL ELSE r.satisfacao >= 8 END)
                                                    ELSE k END ORDER BY n)
                                  FROM jsonb_array_elements(d -> 'kpis') WITH ORDINALITY AS z(k, n)));
  SELECT jsonb_object_agg(tipo, itens) INTO v_man FROM (
    SELECT i.tipo, jsonb_agg(jsonb_build_object('id', i.id, 'texto', i.texto, 'titulo', i.texto, 'detalhe', i.detalhe, 'origem', 'manual')
                             ORDER BY i.ordem, i.created_at) AS itens
      FROM public.bmg_relatorio_itens i WHERE i.relatorio_id = r.id GROUP BY i.tipo) x;
  v_man := coalesce(v_man, '{}'::jsonb);
  RETURN d || jsonb_build_object(
    'resumo_gestor', r.resumo,
    'destaques', coalesce(v_man -> 'destaque', '[]'::jsonb),
    'riscos', (d -> 'riscos') || coalesce(v_man -> 'risco', '[]'::jsonb),
    'decisoes', (d -> 'decisoes') || coalesce(v_man -> 'decisao', '[]'::jsonb),
    'proximo_mes', (d -> 'proximo_mes') || coalesce(v_man -> 'proximo', '[]'::jsonb));
END;
$function$;

-- ==============================================================================
-- 3. RPC
-- ==============================================================================
-- Relatório de um edifício e mês (por omissão o mês corrente). Sem linha = rascunho ainda não criado (pré-visualização ao vivo).
-- Enviado = o documento congelado da última versão enviada.
CREATE FUNCTION public.bmg_ler_relatorio(p_edificio uuid, p_mes date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  e public.bmg_edificios%ROWTYPE;
  r public.bmg_relatorios%ROWTYPE;
  v_mes date := date_trunc('month', coalesce(p_mes, public.bmg_hoje()))::date;
  v_pub boolean;
  v_doc jsonb; v_env jsonb; v_ult public.bmg_relatorio_envios%ROWTYPE;
BEGIN
  SELECT * INTO e FROM public.bmg_edificios WHERE id = p_edificio AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_f4_exigir(ARRAY['bmg.relatorio.ver', 'bmg.relatorio.publicar'], e.organization_id, NULL, 'ver o relatório mensal');
  v_pub := public.bmg_f4_pode(ARRAY['bmg.relatorio.publicar'], e.organization_id, NULL);
  SELECT * INTO r FROM public.bmg_relatorios WHERE edificio_id = p_edificio AND mes = v_mes;
  SELECT * INTO v_ult FROM public.bmg_relatorio_envios WHERE edificio_id = p_edificio AND mes = v_mes ORDER BY versao DESC LIMIT 1;
  IF r.id IS NOT NULL AND r.estado = 'enviado' THEN
    v_doc := v_ult.conteudo;
  ELSE
    v_doc := public.bmg_relatorio_documento(p_edificio, v_mes);
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('versao', x.versao, 'enviado_em', x.enviado_em, 'enviado_por_nome', x.enviado_por_nome,
                                               'motivo_retificacao', x.motivo_retificacao, 'substituido_em', x.substituido_em)
                            ORDER BY x.versao DESC), '[]'::jsonb)
    INTO v_env FROM public.bmg_relatorio_envios x WHERE x.edificio_id = p_edificio AND x.mes = v_mes;
  RETURN jsonb_build_object(
    'relatorio_id', r.id, 'edificio_id', e.id, 'edificio_nome', e.nome, 'mes', v_mes,
    'estado', CASE WHEN r.id IS NULL THEN 'sem_rascunho' ELSE r.estado END,
    'ao_vivo', r.id IS NULL OR r.estado = 'rascunho',
    'versao', coalesce(r.versao, 1), 'resumo', r.resumo, 'satisfacao', r.satisfacao, 'reaberto_motivo', r.reaberto_motivo,
    'enviado_em', r.enviado_em, 'enviado_por_nome', r.enviado_por_nome,
    'cliente_ve_versao', v_ult.versao,
    'itens', coalesce((SELECT jsonb_agg(jsonb_build_object('id', i.id, 'tipo', i.tipo, 'texto', i.texto, 'detalhe', i.detalhe, 'ordem', i.ordem)
                                        ORDER BY i.tipo, i.ordem, i.created_at)
                         FROM public.bmg_relatorio_itens i WHERE i.relatorio_id = r.id), '[]'::jsonb),
    'documento', v_doc, 'envios', v_env,
    'permissoes', jsonb_build_object('editar', v_pub AND (r.id IS NULL OR r.estado = 'rascunho') AND v_mes <= date_trunc('month', public.bmg_hoje())::date,
                                     'enviar', v_pub AND (r.id IS NULL OR r.estado = 'rascunho') AND v_mes <= date_trunc('month', public.bmg_hoje())::date,
                                     'reabrir', v_pub AND r.estado = 'enviado'));
END;
$function$;

-- Lista do mês para a carteira da dona: um registo por edifício (estado do relatório desse mês).
CREATE FUNCTION public.bmg_ler_relatorios(p_org uuid, p_mes date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_mes date := date_trunc('month', coalesce(p_mes, public.bmg_hoje()))::date;
BEGIN
  PERFORM public.bmg_f4_exigir(ARRAY['bmg.relatorio.ver', 'bmg.relatorio.publicar'], p_org, NULL, 'ver os relatórios mensais');
  RETURN jsonb_build_object('mes', v_mes, 'edificios', coalesce((
    SELECT jsonb_agg(jsonb_build_object('edificio_id', e.id, 'nome', e.nome, 'relatorio_id', r.id,
             'estado', coalesce(r.estado, 'sem_rascunho'), 'versao', r.versao, 'enviado_em', r.enviado_em,
             'gestor_nome', public.bmg_pessoa_nome(e.gestor_pessoa_id)) ORDER BY e.nome)
      FROM public.bmg_edificios e
      LEFT JOIN public.bmg_relatorios r ON r.edificio_id = e.id AND r.mes = v_mes
     WHERE e.organization_id = p_org AND e.deleted_at IS NULL AND e.estado <> 'terminado'), '[]'::jsonb),
    'pode_publicar', public.bmg_f4_pode(ARRAY['bmg.relatorio.publicar'], p_org, NULL));
END;
$function$;

-- Cria/atualiza o rascunho (resumo e satisfação). Enviado → BMG070 (reabrir primeiro).
CREATE FUNCTION public.bmg_guardar_relatorio(p_edificio uuid, p_mes date, p_dados jsonb DEFAULT '{}'::jsonb)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  e public.bmg_edificios%ROWTYPE;
  r public.bmg_relatorios%ROWTYPE;
  v_mes date := date_trunc('month', p_mes)::date;
  v_sat numeric;
BEGIN
  SELECT * INTO e FROM public.bmg_edificios WHERE id = p_edificio AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir('bmg.relatorio.publicar', e.organization_id, 'preparar o relatório mensal');
  IF v_mes IS NULL OR v_mes > date_trunc('month', public.bmg_hoje())::date OR v_mes < date '2020-01-01' THEN
    RAISE EXCEPTION 'BMG071: O mês do relatório não pode ser futuro.' USING ERRCODE = '22023';
  END IF;
  IF p ? 'satisfacao' AND nullif(p ->> 'satisfacao', '') IS NOT NULL THEN
    BEGIN v_sat := (p ->> 'satisfacao')::numeric; EXCEPTION WHEN OTHERS THEN v_sat := -1; END;
    IF v_sat < 0 OR v_sat > 10 THEN RAISE EXCEPTION 'BMG005: satisfação entre 0 e 10.' USING ERRCODE = '22023'; END IF;
  END IF;
  IF p ? 'resumo' AND length(coalesce(p ->> 'resumo', '')) > 4000 THEN
    RAISE EXCEPTION 'BMG005: resumo até 4000 caracteres.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO r FROM public.bmg_relatorios WHERE edificio_id = p_edificio AND mes = v_mes FOR UPDATE;
  IF NOT FOUND THEN
    INSERT INTO public.bmg_relatorios (organization_id, edificio_id, mes, resumo, satisfacao, demo, created_by, updated_by)
    VALUES (e.organization_id, e.id, v_mes, nullif(btrim(p ->> 'resumo'), ''), v_sat, e.demo, auth.uid(), auth.uid())
    RETURNING * INTO r;
    RETURN r.id;
  END IF;
  IF r.estado = 'enviado' THEN
    RAISE EXCEPTION 'BMG070: Este relatório já foi enviado ao cliente: reabra-o (com o motivo) para o corrigir.' USING ERRCODE = '23514';
  END IF;
  UPDATE public.bmg_relatorios SET
    resumo     = CASE WHEN p ? 'resumo' THEN nullif(btrim(p ->> 'resumo'), '') ELSE resumo END,
    satisfacao = CASE WHEN p ? 'satisfacao' THEN v_sat ELSE satisfacao END,
    updated_by = auth.uid()
   WHERE id = r.id;
  RETURN r.id;
END;
$function$;

-- Linha escrita à mão (destaque, risco, decisão, próximo mês). Só em rascunho.
CREATE FUNCTION public.bmg_guardar_item_relatorio(p_relatorio uuid, p_dados jsonb)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  r public.bmg_relatorios%ROWTYPE;
  v_id uuid := nullif(p ->> 'id', '')::uuid;
  v_c text;
BEGIN
  SELECT * INTO r FROM public.bmg_relatorios WHERE id = p_relatorio FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Relatório não encontrado.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir('bmg.relatorio.publicar', r.organization_id, 'preparar o relatório mensal');
  IF r.estado = 'enviado' THEN
    RAISE EXCEPTION 'BMG070: Este relatório já foi enviado ao cliente: reabra-o (com o motivo) para o corrigir.' USING ERRCODE = '23514';
  END IF;
  IF v_id IS NULL THEN
    IF (SELECT count(*) FROM public.bmg_relatorio_itens WHERE relatorio_id = r.id) >= 60 THEN
      RAISE EXCEPTION 'BMG005: no máximo 60 linhas escritas à mão por relatório.' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.bmg_relatorio_itens (organization_id, edificio_id, relatorio_id, tipo, texto, detalhe, ordem, demo, created_by)
    VALUES (r.organization_id, r.edificio_id, r.id, p ->> 'tipo', btrim(coalesce(p ->> 'texto', '')), nullif(btrim(p ->> 'detalhe'), ''),
            coalesce(nullif(p ->> 'ordem', '')::smallint, 0), r.demo, auth.uid())
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.bmg_relatorio_itens SET
      tipo    = CASE WHEN p ? 'tipo' THEN p ->> 'tipo' ELSE tipo END,
      texto   = CASE WHEN p ? 'texto' THEN btrim(coalesce(p ->> 'texto', '')) ELSE texto END,
      detalhe = CASE WHEN p ? 'detalhe' THEN nullif(btrim(p ->> 'detalhe'), '') ELSE detalhe END,
      ordem   = CASE WHEN p ? 'ordem' THEN coalesce(nullif(p ->> 'ordem', '')::smallint, 0) ELSE ordem END
     WHERE id = v_id AND relatorio_id = r.id;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Linha não encontrada.' USING ERRCODE = 'P0002'; END IF;
  END IF;
  UPDATE public.bmg_relatorios SET updated_by = auth.uid() WHERE id = r.id;
  RETURN v_id;
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22007', '22008', '22001', '23503', '23505') THEN
    RAISE;
  END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
  RETURN NULL;
END;
$function$;

CREATE FUNCTION public.bmg_apagar_item_relatorio(p_id uuid)
RETURNS void LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  r public.bmg_relatorios%ROWTYPE;
BEGIN
  SELECT rr.* INTO r FROM public.bmg_relatorio_itens i JOIN public.bmg_relatorios rr ON rr.id = i.relatorio_id WHERE i.id = p_id FOR UPDATE OF rr;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Linha não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir('bmg.relatorio.publicar', r.organization_id, 'preparar o relatório mensal');
  IF r.estado = 'enviado' THEN
    RAISE EXCEPTION 'BMG070: Este relatório já foi enviado ao cliente: reabra-o (com o motivo) para o corrigir.' USING ERRCODE = '23514';
  END IF;
  DELETE FROM public.bmg_relatorio_itens WHERE id = p_id;
END;
$function$;

-- Envia ao cliente: congela o documento na versão atual (o portal passa a mostrá-lo). Cria o rascunho se ainda não existir.
CREATE FUNCTION public.bmg_enviar_relatorio(p_edificio uuid, p_mes date)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  e public.bmg_edificios%ROWTYPE;
  r public.bmg_relatorios%ROWTYPE;
  v_mes date := date_trunc('month', p_mes)::date;
  v_doc jsonb;
  v_nome text := public.bmg_nome_utilizador();
  v_agora timestamptz := now();
BEGIN
  SELECT * INTO e FROM public.bmg_edificios WHERE id = p_edificio AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir('bmg.relatorio.publicar', e.organization_id, 'enviar o relatório mensal');
  IF v_mes IS NULL OR v_mes > date_trunc('month', public.bmg_hoje())::date THEN
    RAISE EXCEPTION 'BMG071: O mês do relatório não pode ser futuro.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO r FROM public.bmg_relatorios WHERE edificio_id = p_edificio AND mes = v_mes FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM public.bmg_guardar_relatorio(p_edificio, v_mes, '{}'::jsonb);
    SELECT * INTO r FROM public.bmg_relatorios WHERE edificio_id = p_edificio AND mes = v_mes FOR UPDATE;
  END IF;
  IF r.estado = 'enviado' THEN
    RAISE EXCEPTION 'BMG070: Este relatório já foi enviado ao cliente.' USING ERRCODE = '23514';
  END IF;
  v_doc := public.bmg_relatorio_documento(p_edificio, v_mes)
           || jsonb_build_object('versao', r.versao, 'enviado_em', v_agora, 'retificacao', r.reaberto_motivo);
  UPDATE public.bmg_relatorio_envios SET substituido_em = v_agora WHERE relatorio_id = r.id AND substituido_em IS NULL;
  INSERT INTO public.bmg_relatorio_envios (organization_id, edificio_id, relatorio_id, mes, versao, conteudo, motivo_retificacao,
                                           enviado_em, enviado_por, enviado_por_nome, demo)
  VALUES (r.organization_id, r.edificio_id, r.id, v_mes, r.versao, v_doc, r.reaberto_motivo, v_agora, auth.uid(), v_nome, r.demo);
  UPDATE public.bmg_relatorios SET estado = 'enviado', enviado_em = v_agora, enviado_por = auth.uid(), enviado_por_nome = v_nome,
         updated_by = auth.uid()
   WHERE id = r.id;
  RETURN jsonb_build_object('relatorio_id', r.id, 'versao', r.versao, 'enviado_em', v_agora);
END;
$function$;

-- Reabre um relatório enviado para o corrigir: volta a rascunho na versão seguinte. O cliente continua a ver a versão enviada.
CREATE FUNCTION public.bmg_reabrir_relatorio(p_id uuid, p_motivo text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  r public.bmg_relatorios%ROWTYPE;
BEGIN
  SELECT * INTO r FROM public.bmg_relatorios WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Relatório não encontrado.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_exigir('bmg.relatorio.publicar', r.organization_id, 'reabrir o relatório mensal');
  IF r.estado <> 'enviado' THEN RAISE EXCEPTION 'BMG070: O relatório ainda está em rascunho.' USING ERRCODE = '23514'; END IF;
  IF nullif(btrim(p_motivo), '') IS NULL OR length(btrim(p_motivo)) > 1000 THEN
    RAISE EXCEPTION 'BMG005: o motivo é obrigatório (até 1000 caracteres).' USING ERRCODE = '22023';
  END IF;
  IF r.versao >= 99 THEN RAISE EXCEPTION 'BMG005: demasiadas versões.' USING ERRCODE = '22023'; END IF;
  UPDATE public.bmg_relatorios SET estado = 'rascunho', versao = r.versao + 1, reaberto_motivo = btrim(p_motivo),
         enviado_em = NULL, enviado_por = NULL, enviado_por_nome = NULL, updated_by = auth.uid()
   WHERE id = r.id;
  RETURN jsonb_build_object('relatorio_id', r.id, 'versao', r.versao + 1);
END;
$function$;

-- ==============================================================================
-- 4. Privilégios das funções
-- ==============================================================================
DO $priv$
DECLARE f record;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS sig, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname IN ('bmg_servico_cliente', 'bmg_relatorio_oc', 'bmg_relatorio_calcular', 'bmg_relatorio_documento',
              'bmg_trg_relatorio_envio_imutavel', 'bmg_ler_relatorio', 'bmg_ler_relatorios', 'bmg_guardar_relatorio',
              'bmg_guardar_item_relatorio', 'bmg_apagar_item_relatorio', 'bmg_enviar_relatorio', 'bmg_reabrir_relatorio') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
    IF f.proname NOT IN ('bmg_servico_cliente', 'bmg_relatorio_oc', 'bmg_relatorio_calcular', 'bmg_relatorio_documento', 'bmg_trg_relatorio_envio_imutavel') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.sig);
    END IF;
  END LOOP;
END;
$priv$;

-- ==============================================================================
-- 5. Verificação
-- ==============================================================================
DO $verif$
BEGIN
  IF (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relname IN ('bmg_relatorios', 'bmg_relatorio_itens', 'bmg_relatorio_envios') AND c.relrowsecurity) <> 3 THEN
    RAISE EXCEPTION 'V1: tabelas sem RLS.';
  END IF;
  IF has_function_privilege('authenticated', 'public.bmg_relatorio_calcular(uuid, date)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_ler_relatorio(uuid, date)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_enviar_relatorio(uuid, date)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V2: privilégios das funções errados.';
  END IF;
  IF has_table_privilege('authenticated', 'public.bmg_relatorio_envios', 'UPDATE')
     OR has_table_privilege('anon', 'public.bmg_relatorios', 'SELECT') THEN
    RAISE EXCEPTION 'V3: privilégios das tabelas errados.';
  END IF;
END;
$verif$;

COMMIT;
