-- ==============================================================================
-- 20270166900000 — BMG-Services: validação das tarefas feitas pelos técnicos
-- ==============================================================================
-- Aprovada pelo utilizador (18/12/2026) para a base de RH.
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção, a seguir a 20270166800000.
--
-- Decisões (utilizador, 18/12): tudo o que o técnico conclui passa por validação (limpezas, revisões, inspeções e ocorrências);
-- nunca é automático por tempo; quem valida = permissão nova bmg.tarefas.validar (empresa da linha ou dona do edifício, como
-- bmg_f4_pode); o supervisor do edifício é o destinatário preferencial dos avisos; ao fim de 48 h sem validação há alerta no sino;
-- a próxima data avança logo ao marcar feita (como já era); pedir correção anula o registo (limpeza/manutenção, repondo as datas)
-- ou devolve a ocorrência a «em curso», e a tarefa volta ao dia do técnico como «corrigir» com o motivo; o cliente no Portal só vê
-- a ocorrência resolvida depois de validada (até lá «Em verificação»).
--
-- Decisões desta migração:
--  * Validação automática: um registo/ocorrência concluído por quem TEM bmg.tarefas.validar (na empresa da linha ou na dona) fica
--    logo 'validada' (validado_por = ele) SE a pessoa da tarefa não for uma ficha do RH da própria sessão (a gestão a registar o
--    trabalho de outro está a atestá-lo). O trabalho feito pelo próprio validador fica 'por_validar' para outro validador.
--  * Quem fez ≠ quem valida: não pode validar nem pedir correção de uma tarefa cuja pessoa é uma ficha da sessão, nem de um registo
--    que a própria conta registou/concluiu (BMG160).
--  * Ocorrências: estado continua 'resolvida' (não se mexe no CHECK, SLA, relatórios, KPIs) + coluna validacao. Invariante:
--    validacao ∈ {por_validar, validada} ⇔ estado = 'resolvida'; 'correcao' só com estado ≠ resolvida; NULL = nunca concluída
--    (ou reaberta pela gestão). Um gatilho BEFORE trata as passagens (cobre todos os caminhos que resolvem/reabrem).
--    Portal (só o que o cliente lê, bmg_portal_ler): validacao 'por_validar' ou 'correcao' → estado 'em_verificacao',
--    estado_cliente «Em verificação», resolvida_em e resposta_ate a NULL, e conta em «em_tratamento».
--  * Registos: validacao NOT NULL DEFAULT 'por_validar'. 'correcao' ⇒ registo anulado (anulado_em + motivo) e motivo_correcao;
--    validado_por/_nome/_em = quem validou OU quem pediu a correção (e quando).
--  * Avisos (sino = public.notifications, kind 'notification'):
--      bmg_validar_tarefa  — ao concluir (por_validar), para: supervisores do edifício com a permissão; senão quem tem a permissão
--                            por papel da empresa da linha; senão da dona; só depois os papéis globais (super/system admin) com
--                            associação na linha/dona. Nunca para quem fez. link /edificios/por-validar, prioridade medium.
--      bmg_validar_48h     — o mesmo, ao fim de 48 h por validar (pg_cron «bmg-validacao-48h», à hora e 10), prioridade high.
--      bmg_tarefa_corrigir — para o técnico (contas ligadas à ficha da tarefa), link /edificios/hoje, prioridade high.
--    entity_type 'bmg_validacao', entity_id = id do registo/ocorrência; deduplicados pelo índice notifications_dedup; resolvidos
--    (is_resolved) quando a tarefa é validada/corrigida/anulada ou refeita. Falha no aviso nunca parte o trabalho (NOTICE).
--  * Correções pendentes («corrigir»): registo em 'correcao' dos últimos 30 dias sem registo ativo da mesma linha posterior ao
--    pedido; ocorrência com validacao 'correcao'. Aparecem HOJE no bmg_ler_meu_dia (estado 'corrigir', + motivo_correcao).
--
-- O que faz:
--  1. Colunas: bmg_limpeza_registos e bmg_manutencao_registos + validacao/validado_por/validado_por_nome/validado_em/motivo_correcao;
--     bmg_ocorrencias + as mesmas (validacao anulável). Histórico → 'validada' («Antes da validação»), exceto o que os 3 técnicos de
--     teste [DEMO] concluíram a 18/12/2026 (fica 'por_validar'). Índices parciais para a fila e as correções.
--  2. Gatilhos: registos (BEFORE INSERT auto-validação; AFTER INSERT/UPDATE avisos) e ocorrências (BEFORE INSERT/UPDATE passagens;
--     AFTER INSERT/UPDATE avisos).
--  3. Permissão bmg.tarefas.validar + papéis responsavel_bmclean, responsavel_bm24, responsavel_bmconcierge, gestor_fm, direcao_bmg,
--     Grupo BMLar org_admin/org_editor, super_admin/system_admin globais (9 papéis).
--  4. Funções NOVAS para o ecrã: bmg_ler_por_validar(uuid, text), bmg_validar_tarefa(text, uuid), bmg_validar_tarefas(jsonb),
--     bmg_pedir_correcao(text, uuid, text), bmg_contar_por_validar(uuid), bmg_ler_historico_registos(text, uuid, integer).
--     Internas (só service_role): bmg_val_base(uuid), bmg_val_utilizador_pode(uuid, uuid, uuid), bmg_val_destinatarios(...),
--     bmg_val_avisar(text, uuid, text), bmg_val_avisar_tecnico(text, uuid), bmg_val_resolver_avisos(text[], uuid[], text),
--     bmg_val_avisar_atrasos(), bmg_val_ultimo_registo(text, uuid), bmg_val_bloco(text, uuid), gatilhos bmg_val_trg_*.
--  5. Leituras alteradas (definições VIVAS guardadas por md5):
--       bmg_ler_meu_dia      CREATE OR REPLACE (validacao, motivo_correcao, registo_corrigido_id; estado + 'corrigir').
--       bmg_at_fotos_pode_ler CREATE OR REPLACE (+ quem tem bmg.tarefas.validar na linha/dona lê as fotos dos registos).
--       substituições textuais: bmg_ler_agenda (+ validacao), bmg_portal_ler («Em verificação»), bmg_oc_json (+ validacao…),
--       bmg_ler_edificio (+ ultimo_registo nos equipamentos e inspeções), bmg_ler_limpeza (+ ultimo_registo nas tarefas,
--       + validacao… nos registos recentes), bmg_oc_fotos_pode_ler (+ validadores, só ocorrências concluídas).
--  6. pg_cron: bmg-validacao-48h ('10 * * * *', SELECT public.bmg_val_avisar_atrasos()).
--
-- Códigos de erro novos: BMG160 (quem fez não valida), BMG161 (já não está por validar). Reutilizados: BMG001/002/003/004/005.
--
-- Reversão:
--   SELECT cron.unschedule('bmg-validacao-48h');
--   DROP TRIGGER trg_bmg_limpeza_registos_30_validacao, trg_bmg_limpeza_registos_90_validacao_ins, …_90_validacao_upd (idem
--   manutencao_registos) e trg_bmg_ocorrencias_30_validacao, trg_bmg_ocorrencias_90_validacao_ins, …_90_validacao_upd;
--   substituições inversas da secção 8; bmg_ler_meu_dia e bmg_at_fotos_pode_ler: recriar as de 20270166700000;
--   DROP FUNCTION das funções novas (secção 4/5/6/7); DELETE anew_role_permissions/anew_permissions 'bmg.tarefas.validar'
--   (globais com a claim service_role); DROP das colunas/índices/constraints da secção 1;
--   UPDATE notifications SET is_resolved = true WHERE type IN ('bmg_validar_tarefa','bmg_validar_48h','bmg_tarefa_corrigir').
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_manutencao_registos') IS NULL OR to_regprocedure('public.bmg_pessoas_da_sessao()') IS NULL THEN
    RAISE EXCEPTION 'G1: falta 20270166700000.';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
              AND table_name IN ('bmg_limpeza_registos', 'bmg_manutencao_registos', 'bmg_ocorrencias') AND column_name = 'validacao')
     OR EXISTS (SELECT 1 FROM public.anew_permissions WHERE code = 'bmg.tarefas.validar')
     OR EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'bmg-validacao-48h') THEN
    RAISE EXCEPTION 'G2: objetos desta migração já existem.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND (p.proname LIKE 'bmg\_val\_%' OR p.proname IN ('bmg_ler_por_validar', 'bmg_validar_tarefa',
                    'bmg_validar_tarefas', 'bmg_pedir_correcao', 'bmg_contar_por_validar', 'bmg_ler_historico_registos'))) THEN
    RAISE EXCEPTION 'G2: já há funções com estes nomes.';
  END IF;
  -- definições vivas lidas a 18/12 (as que se substituem e as que esta migração assume: anular/registar/mudar estado)
  IF md5(pg_get_functiondef('public.bmg_ler_meu_dia(date)'::regprocedure))                                  <> '8be6556f9dcca497f990ee3a7e3d1157'
     OR md5(pg_get_functiondef('public.bmg_ler_agenda(uuid, date)'::regprocedure))                         <> 'de52ffb02019521bce17721703d8ec7e'
     OR md5(pg_get_functiondef('public.bmg_portal_ler(uuid)'::regprocedure))                               <> '2e017e35522df9e476c856d27f3015ea'
     OR md5(pg_get_functiondef('public.bmg_oc_json(uuid, uuid[], uuid[], uuid[])'::regprocedure))          <> '6e73a349c2bae161385114641da92ed4'
     OR md5(pg_get_functiondef('public.bmg_ler_edificio(uuid)'::regprocedure))                             <> '3ac386b7999cc2ba24ca6a27bbe9a4e0'
     OR md5(pg_get_functiondef('public.bmg_ler_limpeza(uuid, integer)'::regprocedure))                     <> '49a158e2b6443c7662a05b06cb8a0709'
     OR md5(pg_get_functiondef('public.bmg_at_fotos_pode_ler(text)'::regprocedure))                        <> '1e733dae21b045bc8ca5fe10de9bb713'
     OR md5(pg_get_functiondef('public.bmg_oc_fotos_pode_ler(text)'::regprocedure))                        <> '2e6ee205ac596caca28a22c50d76b11c'
     OR md5(pg_get_functiondef('public.bmg_limpeza_feita(uuid, date, uuid, text, jsonb)'::regprocedure))   <> '8917d8d5e9c752e3a2d35e86c9425515'
     OR md5(pg_get_functiondef('public.bmg_registar_manutencao_feita(text, uuid, text, text, jsonb, date, date, text)'::regprocedure)) <> '341786303d1405974cd6611de14e316d'
     OR md5(pg_get_functiondef('public.bmg_anular_registo_manutencao(uuid, text)'::regprocedure))          <> 'bcf4e5d08899a90f13e36b2f994ed91a'
     OR md5(pg_get_functiondef('public.bmg_anular_limpeza(uuid, text)'::regprocedure))                     <> 'e703f8f90fe8612f445e62ed4d3cfbbb'
     OR md5(pg_get_functiondef('public.bmg_mudar_estado_ocorrencia(uuid, text, text)'::regprocedure))      <> '0e414e2fb4b13748a1f69de58914a449'
     OR md5(pg_get_functiondef('public.bmg_agenda_blocos(date, uuid[], boolean)'::regprocedure))           <> '14c9c0581d7052ede54ae729c834a819' THEN
    RAISE EXCEPTION 'G3: uma das funções a substituir (ou de que esta migração depende) mudou desde 18/12 — rever.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'notifications' AND indexname = 'notifications_dedup') THEN
    RAISE EXCEPTION 'G4: falta o índice notifications_dedup (os avisos dependem dele).';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. Colunas + histórico
-- ==============================================================================
-- DEFAULT 'validada' só para encher o histórico sem reescrever; logo a seguir passa a 'por_validar'.
ALTER TABLE public.bmg_limpeza_registos
  ADD COLUMN validacao text NOT NULL DEFAULT 'validada',
  ADD COLUMN validado_por uuid NULL,
  ADD COLUMN validado_por_nome text NULL,
  ADD COLUMN validado_em timestamptz NULL,
  ADD COLUMN motivo_correcao text NULL;
ALTER TABLE public.bmg_manutencao_registos
  ADD COLUMN validacao text NOT NULL DEFAULT 'validada',
  ADD COLUMN validado_por uuid NULL,
  ADD COLUMN validado_por_nome text NULL,
  ADD COLUMN validado_em timestamptz NULL,
  ADD COLUMN motivo_correcao text NULL;
ALTER TABLE public.bmg_ocorrencias
  ADD COLUMN validacao text NULL,
  ADD COLUMN validado_por uuid NULL,
  ADD COLUMN validado_por_nome text NULL,
  ADD COLUMN validado_em timestamptz NULL,
  ADD COLUMN motivo_correcao text NULL;

DO $hist$
DECLARE
  v_teste uuid[];
BEGIN
  -- os 3 técnicos de teste [DEMO] (contas de demonstração do ramo RH)
  v_teste := ARRAY(SELECT u.auth_user_id FROM public.anew_users u
                    WHERE u.email IN ('tecnico.limpeza@demo.olyvia.pt', 'tecnico.manutencao@demo.olyvia.pt', 'tecnico.portaria@demo.olyvia.pt')
                      AND u.auth_user_id IS NOT NULL);
  UPDATE public.bmg_limpeza_registos SET validado_por_nome = 'Antes da validação', validado_em = now();
  UPDATE public.bmg_manutencao_registos SET validado_por_nome = 'Antes da validação', validado_em = now();
  UPDATE public.bmg_limpeza_registos SET validacao = 'por_validar', validado_por_nome = NULL, validado_em = NULL
   WHERE registado_por = ANY (v_teste) AND (registado_em AT TIME ZONE 'Europe/Lisbon')::date = DATE '2026-12-18' AND anulado_em IS NULL;
  UPDATE public.bmg_manutencao_registos SET validacao = 'por_validar', validado_por_nome = NULL, validado_em = NULL
   WHERE registado_por = ANY (v_teste) AND (registado_em AT TIME ZONE 'Europe/Lisbon')::date = DATE '2026-12-18' AND anulado_em IS NULL;

  -- ocorrências já resolvidas: validadas (sem mexer em updated_at), exceto as resolvidas a 18/12 por um técnico de teste
  ALTER TABLE public.bmg_ocorrencias DISABLE TRIGGER trg_bmg_ocorrencias_updated_at;
  UPDATE public.bmg_ocorrencias o
     SET validacao = CASE WHEN (o.resolvida_em AT TIME ZONE 'Europe/Lisbon')::date = DATE '2026-12-18'
                               AND (SELECT ev.por FROM public.bmg_ocorrencia_eventos ev
                                     WHERE ev.ocorrencia_id = o.id AND ev.tipo = 'estado' AND ev.dados ->> 'para' = 'resolvida'
                                     ORDER BY ev.em DESC LIMIT 1) = ANY (v_teste)
                          THEN 'por_validar' ELSE 'validada' END
   WHERE o.estado = 'resolvida';
  UPDATE public.bmg_ocorrencias SET validado_por_nome = 'Antes da validação', validado_em = now() WHERE validacao = 'validada';
  ALTER TABLE public.bmg_ocorrencias ENABLE TRIGGER trg_bmg_ocorrencias_updated_at;
END;
$hist$;

ALTER TABLE public.bmg_limpeza_registos ALTER COLUMN validacao SET DEFAULT 'por_validar';
ALTER TABLE public.bmg_manutencao_registos ALTER COLUMN validacao SET DEFAULT 'por_validar';

ALTER TABLE public.bmg_limpeza_registos
  ADD CONSTRAINT bmg_limpeza_registos_validacao_check CHECK (validacao IN ('por_validar', 'validada', 'correcao')),
  ADD CONSTRAINT bmg_limpeza_registos_motivo_correcao_check CHECK (motivo_correcao IS NULL OR length(motivo_correcao) <= 1000),
  ADD CONSTRAINT bmg_limpeza_registos_correcao CHECK (validacao <> 'correcao' OR (anulado_em IS NOT NULL AND motivo_correcao IS NOT NULL));
ALTER TABLE public.bmg_manutencao_registos
  ADD CONSTRAINT bmg_manutencao_registos_validacao_check CHECK (validacao IN ('por_validar', 'validada', 'correcao')),
  ADD CONSTRAINT bmg_manutencao_registos_motivo_correcao_check CHECK (motivo_correcao IS NULL OR length(motivo_correcao) <= 1000),
  ADD CONSTRAINT bmg_manutencao_registos_correcao CHECK (validacao <> 'correcao' OR (anulado_em IS NOT NULL AND motivo_correcao IS NOT NULL));
ALTER TABLE public.bmg_ocorrencias
  ADD CONSTRAINT bmg_ocorrencias_validacao_check CHECK (validacao IS NULL OR validacao IN ('por_validar', 'validada', 'correcao')),
  ADD CONSTRAINT bmg_ocorrencias_motivo_correcao_check CHECK (motivo_correcao IS NULL OR length(motivo_correcao) <= 1000),
  -- concluída (por validar / validada) ⇔ resolvida; correção ⇒ voltou a estar por resolver
  ADD CONSTRAINT bmg_ocorrencias_validacao_estado CHECK (validacao IS NULL OR ((validacao IN ('por_validar', 'validada')) = (estado = 'resolvida')));

COMMENT ON COLUMN public.bmg_limpeza_registos.validacao IS
  'por_validar | validada | correcao (registo anulado pela validação; a tarefa volta ao técnico). Desde 20270166900000.';
COMMENT ON COLUMN public.bmg_manutencao_registos.validacao IS
  'por_validar | validada | correcao (registo anulado pela validação; a tarefa volta ao técnico). Desde 20270166900000.';
COMMENT ON COLUMN public.bmg_ocorrencias.validacao IS
  'NULL (não concluída) | por_validar | validada (só com estado resolvida) | correcao (devolvida a em_curso). Desde 20270166900000.';

CREATE INDEX bmg_limpeza_registos_por_validar_idx ON public.bmg_limpeza_registos (organization_id, registado_em)
  WHERE validacao = 'por_validar' AND anulado_em IS NULL;
CREATE INDEX bmg_limpeza_registos_correcao_idx ON public.bmg_limpeza_registos (tarefa_id) WHERE validacao = 'correcao';
CREATE INDEX bmg_manutencao_registos_por_validar_idx ON public.bmg_manutencao_registos (organization_id, registado_em)
  WHERE validacao = 'por_validar' AND anulado_em IS NULL;
CREATE INDEX bmg_manutencao_registos_correcao_idx ON public.bmg_manutencao_registos (tipo, coalesce(inspecao_id, equipamento_id))
  WHERE validacao = 'correcao';
CREATE INDEX bmg_ocorrencias_validacao_idx ON public.bmg_ocorrencias (organization_id) WHERE validacao IN ('por_validar', 'correcao');

-- ==============================================================================
-- 2. Base interna: as tarefas concluídas (uma linha por registo/ocorrência)
-- ==============================================================================
-- p_id NULL: o que está por validar, as correções pendentes (30 dias, ainda não refeitas) e as validadas nos últimos 7 dias
-- (sem o histórico «Antes da validação»). p_id: essa linha, em qualquer estado. cat: por_validar | correcao | validada | anulado.
CREATE FUNCTION public.bmg_val_base(p_id uuid DEFAULT NULL)
RETURNS TABLE (cat text, tipo text, id uuid, ref_id uuid, organization_id uuid, edificio_id uuid, dona_id uuid, pessoa_id uuid,
               titulo text, espaco_id uuid, dia date, feita_em timestamptz, nota text, fotos jsonb, resultado text,
               ocorrencia_criada_id uuid, validacao text, motivo_correcao text, validado_por uuid, validado_por_nome text,
               validado_em timestamptz, registado_por uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT CASE WHEN r.validacao = 'correcao' THEN 'correcao' WHEN r.anulado_em IS NOT NULL THEN 'anulado'
              WHEN r.validacao = 'por_validar' THEN 'por_validar' ELSE 'validada' END,
         'limpeza'::text, r.id, r.tarefa_id, r.organization_id, r.edificio_id, e.organization_id, r.pessoa_id,
         lt.tarefa, lt.espaco_id, r.feita_em, r.registado_em, r.nota, r.fotos, NULL::text, NULL::uuid,
         r.validacao, r.motivo_correcao, r.validado_por, r.validado_por_nome, r.validado_em, r.registado_por
    FROM public.bmg_limpeza_registos r
    JOIN public.bmg_limpeza_tarefas lt ON lt.id = r.tarefa_id
    JOIN public.bmg_edificios e ON e.id = r.edificio_id
   WHERE CASE WHEN p_id IS NOT NULL THEN r.id = p_id
              ELSE (r.validacao = 'por_validar' AND r.anulado_em IS NULL)
                OR (r.validacao = 'correcao' AND r.validado_em >= now() - interval '30 days'
                    AND NOT EXISTS (SELECT 1 FROM public.bmg_limpeza_registos r2
                                     WHERE r2.tarefa_id = r.tarefa_id AND r2.anulado_em IS NULL AND r2.registado_em >= r.validado_em))
                OR (r.validacao = 'validada' AND r.anulado_em IS NULL AND r.validado_por IS NOT NULL AND r.validado_em >= now() - interval '7 days')
         END
  UNION ALL
  SELECT CASE WHEN r.validacao = 'correcao' THEN 'correcao' WHEN r.anulado_em IS NOT NULL THEN 'anulado'
              WHEN r.validacao = 'por_validar' THEN 'por_validar' ELSE 'validada' END,
         r.tipo, r.id, CASE WHEN r.tipo = 'revisao' THEN r.equipamento_id ELSE r.inspecao_id END,
         r.organization_id, r.edificio_id, e.organization_id, r.pessoa_id,
         CASE WHEN r.tipo = 'revisao' THEN 'Revisão · ' || q.nome ELSE 'Inspeção · ' || replace(i.tipo, '_', ' ') END,
         q.espaco_id, r.dia, r.registado_em, r.nota, r.fotos, r.resultado, r.ocorrencia_id,
         r.validacao, r.motivo_correcao, r.validado_por, r.validado_por_nome, r.validado_em, r.registado_por
    FROM public.bmg_manutencao_registos r
    JOIN public.bmg_edificios e ON e.id = r.edificio_id
    LEFT JOIN public.bmg_inspecoes i ON i.id = r.inspecao_id
    LEFT JOIN public.bmg_equipamentos q ON q.id = coalesce(r.equipamento_id, i.equipamento_id)
   WHERE CASE WHEN p_id IS NOT NULL THEN r.id = p_id
              ELSE (r.validacao = 'por_validar' AND r.anulado_em IS NULL)
                OR (r.validacao = 'correcao' AND r.validado_em >= now() - interval '30 days'
                    AND NOT EXISTS (SELECT 1 FROM public.bmg_manutencao_registos r2
                                     WHERE r2.tipo = r.tipo AND coalesce(r2.inspecao_id, r2.equipamento_id) = coalesce(r.inspecao_id, r.equipamento_id)
                                       AND r2.anulado_em IS NULL AND r2.registado_em >= r.validado_em))
                OR (r.validacao = 'validada' AND r.anulado_em IS NULL AND r.validado_por IS NOT NULL AND r.validado_em >= now() - interval '7 days')
         END
  UNION ALL
  SELECT CASE o.validacao WHEN 'por_validar' THEN 'por_validar' WHEN 'correcao' THEN 'correcao' WHEN 'validada' THEN 'validada' ELSE 'anulado' END,
         'ocorrencia'::text, o.id, o.id, o.organization_id, o.edificio_id, e.organization_id, o.responsavel_pessoa_id,
         o.numero || ' · ' || o.titulo, o.espaco_id,
         (coalesce(o.resolvida_em, ev.em) AT TIME ZONE 'Europe/Lisbon')::date, coalesce(o.resolvida_em, ev.em),
         CASE WHEN position(': ' IN ev.texto) > 0 THEN substr(ev.texto, position(': ' IN ev.texto) + 2) END,
         coalesce((SELECT jsonb_agg(f.caminho ORDER BY f.created_at, f.id) FROM public.bmg_ocorrencia_fotos f WHERE f.ocorrencia_id = o.id), '[]'::jsonb),
         NULL::text, NULL::uuid, o.validacao, o.motivo_correcao, o.validado_por, o.validado_por_nome, o.validado_em, ev.por
    FROM public.bmg_ocorrencias o
    JOIN public.bmg_edificios e ON e.id = o.edificio_id
    LEFT JOIN LATERAL (SELECT x.por, x.em, x.texto FROM public.bmg_ocorrencia_eventos x
                        WHERE x.ocorrencia_id = o.id AND x.tipo = 'estado' AND x.dados ->> 'para' = 'resolvida'
                        ORDER BY x.em DESC LIMIT 1) ev ON true
   WHERE CASE WHEN p_id IS NOT NULL THEN o.id = p_id
              ELSE o.validacao IN ('por_validar', 'correcao')
                OR (o.validacao = 'validada' AND o.validado_por IS NOT NULL AND o.validado_em >= now() - interval '7 days')
         END
$function$;

-- ==============================================================================
-- 3. Avisos (sino)
-- ==============================================================================
-- Um utilizador (anew_users.id) tem bmg.tarefas.validar por papel na empresa da linha ou na dona (módulo ativo).
CREATE FUNCTION public.bmg_val_utilizador_pode(p_user uuid, p_org uuid, p_dona uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.anew_memberships m
                   JOIN public.anew_role_permissions rp ON rp.role_id = m.role_id AND rp.permission_code = 'bmg.tarefas.validar'
                  WHERE m.user_id = p_user AND m.status = 'active' AND m.role_is_client IS NOT TRUE
                    AND m.organization_id IN (p_org, p_dona) AND public.org_modulo_ativo(m.organization_id, 'bmg_edificios'))
$function$;

-- Destinatários (auth_user_id) do aviso «por validar», por esta ordem (o primeiro grupo não vazio):
--   1 supervisores do edifício (bmg_equipa_atribuicoes funcao 'supervisor' em vigor hoje) com a permissão;
--   2 papéis de empresa com a permissão na linha; 3 idem na dona; 4 papéis globais (super/system admin) na linha; 5 idem na dona.
-- Nunca a pessoa da tarefa nem quem a concluiu.
CREATE FUNCTION public.bmg_val_destinatarios(p_org uuid, p_dona uuid, p_edificio uuid, p_pessoa uuid, p_feito_por uuid)
RETURNS uuid[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_hoje date := public.bmg_hoje();
  v_excl uuid[];
  v uuid[];
  t int;
BEGIN
  v_excl := array_remove(ARRAY(SELECT u.auth_user_id FROM public.pessoas_contas pc JOIN public.anew_users u ON u.id = pc.anew_user_id
                                WHERE pc.pessoa_id = p_pessoa AND pc.revogada_em IS NULL) || p_feito_por, NULL);
  v := ARRAY(SELECT DISTINCT u.auth_user_id
               FROM public.bmg_equipa_atribuicoes a
               JOIN public.pessoas_contas pc ON pc.pessoa_id = a.pessoa_id AND pc.revogada_em IS NULL
               JOIN public.anew_users u ON u.id = pc.anew_user_id AND u.deleted_at IS NULL AND u.auth_user_id IS NOT NULL
              WHERE a.edificio_id = p_edificio AND a.funcao = 'supervisor'
                AND (a.desde IS NULL OR a.desde <= v_hoje) AND (a.ate IS NULL OR a.ate >= v_hoje)
                AND NOT (u.auth_user_id = ANY (v_excl))
                AND public.bmg_val_utilizador_pode(u.id, p_org, p_dona));
  IF cardinality(v) > 0 THEN RETURN v; END IF;
  FOR t IN 1..4 LOOP
    v := ARRAY(SELECT DISTINCT u.auth_user_id
                 FROM public.anew_memberships m
                 JOIN public.anew_users u ON u.id = m.user_id AND u.deleted_at IS NULL AND u.auth_user_id IS NOT NULL
                 JOIN public.anew_roles r ON r.id = m.role_id
                 JOIN public.anew_role_permissions rp ON rp.role_id = m.role_id AND rp.permission_code = 'bmg.tarefas.validar'
                WHERE m.status = 'active' AND m.role_is_client IS NOT TRUE
                  AND m.organization_id = CASE WHEN t IN (1, 3) THEN p_org ELSE p_dona END
                  AND public.org_modulo_ativo(m.organization_id, 'bmg_edificios')
                  AND (coalesce(r.is_system, false) AND r.organization_id IS NULL) = (t >= 3)
                  AND NOT (u.auth_user_id = ANY (v_excl)));
    IF cardinality(v) > 0 THEN RETURN v; END IF;
  END LOOP;
  RETURN '{}'::uuid[];
END;
$function$;

-- p_type: bmg_validar_tarefa | bmg_validar_48h. Devolve quantos avisos criou (0 se já havia um por resolver para a pessoa).
CREATE FUNCTION public.bmg_val_avisar(p_tipo text, p_id uuid, p_type text DEFAULT 'bmg_validar_tarefa')
RETURNS integer LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  b record; v_n integer := 0; v_ed text; v_users uuid[];
BEGIN
  SELECT * INTO b FROM public.bmg_val_base(p_id) x WHERE x.tipo = p_tipo;
  IF NOT FOUND OR b.cat <> 'por_validar' THEN RETURN 0; END IF;
  v_users := public.bmg_val_destinatarios(b.organization_id, b.dona_id, b.edificio_id, b.pessoa_id, b.registado_por);
  IF cardinality(v_users) = 0 THEN RETURN 0; END IF;
  SELECT e.nome INTO v_ed FROM public.bmg_edificios e WHERE e.id = b.edificio_id;
  INSERT INTO public.notifications (user_id, organization_id, kind, type, title, message, link, entity_type, entity_id, priority, data)
  SELECT u, b.organization_id, 'notification', p_type,
         CASE WHEN p_type = 'bmg_validar_48h' THEN 'Tarefa por validar há mais de 48 h' ELSE 'Tarefa por validar' END,
         coalesce(public.bmg_pessoa_nome(b.pessoa_id), 'Um técnico') || ' concluiu «' || coalesce(b.titulo, 'tarefa') || '» em '
           || coalesce(v_ed, 'edifício') || '.',
         '/edificios/por-validar', 'bmg_validacao', p_id, CASE WHEN p_type = 'bmg_validar_48h' THEN 'high' ELSE 'medium' END,
         jsonb_build_object('modulo', 'bmg', 'tipo', p_tipo, 'id', p_id, 'edificio_id', b.edificio_id)
    FROM unnest(v_users) u
  ON CONFLICT (type, entity_id, user_id) WHERE is_resolved = false DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
EXCEPTION WHEN OTHERS THEN
  -- o aviso é acessório: nunca parte o registo da tarefa
  RAISE NOTICE 'Aviso de validação não enviado (% %): %', p_tipo, p_id, SQLERRM;
  RETURN 0;
END;
$function$;

-- «Tarefa a corrigir» para as contas ligadas à ficha do RH da tarefa.
CREATE FUNCTION public.bmg_val_avisar_tecnico(p_tipo text, p_id uuid)
RETURNS integer LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  b record; v_n integer := 0; v_ed text;
BEGIN
  SELECT * INTO b FROM public.bmg_val_base(p_id) x WHERE x.tipo = p_tipo;
  IF NOT FOUND OR b.pessoa_id IS NULL THEN RETURN 0; END IF;
  SELECT e.nome INTO v_ed FROM public.bmg_edificios e WHERE e.id = b.edificio_id;
  INSERT INTO public.notifications (user_id, organization_id, kind, type, title, message, link, entity_type, entity_id, priority, data)
  SELECT DISTINCT u.auth_user_id, b.organization_id, 'notification', 'bmg_tarefa_corrigir', 'Tarefa a corrigir',
         '«' || coalesce(b.titulo, 'tarefa') || '» em ' || coalesce(v_ed, 'edifício') || ': ' || coalesce(b.motivo_correcao, ''),
         '/edificios/hoje', 'bmg_validacao', p_id, 'high',
         jsonb_build_object('modulo', 'bmg', 'tipo', p_tipo, 'id', p_id, 'edificio_id', b.edificio_id, 'motivo', b.motivo_correcao)
    FROM public.pessoas_contas pc JOIN public.anew_users u ON u.id = pc.anew_user_id AND u.deleted_at IS NULL AND u.auth_user_id IS NOT NULL
   WHERE pc.pessoa_id = b.pessoa_id AND pc.revogada_em IS NULL AND u.auth_user_id IS DISTINCT FROM auth.uid()
  ON CONFLICT (type, entity_id, user_id) WHERE is_resolved = false DO NOTHING;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  RETURN v_n;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'Aviso de correção não enviado (% %): %', p_tipo, p_id, SQLERRM;
  RETURN 0;
END;
$function$;

CREATE FUNCTION public.bmg_val_resolver_avisos(p_types text[], p_ids uuid[], p_motivo text)
RETURNS void LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
  UPDATE public.notifications SET is_resolved = true, resolved_at = now(), resolved_reason = p_motivo
   WHERE type = ANY (p_types) AND entity_id = ANY (p_ids) AND is_resolved = false
$function$;

-- pg_cron (à hora): alerta das tarefas por validar há mais de 48 h (uma vez por pessoa enquanto o aviso não estiver resolvido).
CREATE FUNCTION public.bmg_val_avisar_atrasos()
RETURNS integer LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  r record; n integer := 0;
BEGIN
  FOR r IN SELECT b.tipo, b.id FROM public.bmg_val_base(NULL) b
            WHERE b.cat = 'por_validar' AND b.feita_em < now() - interval '48 hours'
              AND public.org_modulo_ativo(b.organization_id, 'bmg_edificios') LOOP
    n := n + public.bmg_val_avisar(r.tipo, r.id, 'bmg_validar_48h');
  END LOOP;
  RETURN n;
END;
$function$;

-- ==============================================================================
-- 4. Gatilhos
-- ==============================================================================
-- Registos (limpeza e manutenção), BEFORE INSERT: auto-validação de quem valida a registar o trabalho de outra pessoa.
CREATE FUNCTION public.bmg_val_trg_registo_antes()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF NEW.validacao = 'correcao' THEN
    RAISE EXCEPTION 'BMG161: Um registo novo não pode nascer em correção.' USING ERRCODE = '23514';
  END IF;
  IF NEW.validacao = 'por_validar' AND NEW.anulado_em IS NULL AND auth.uid() IS NOT NULL
     AND public.bmg_f4_pode(ARRAY['bmg.tarefas.validar'], NEW.organization_id,
                            (SELECT e.organization_id FROM public.bmg_edificios e WHERE e.id = NEW.edificio_id))
     AND (NEW.pessoa_id IS NULL OR NEW.pessoa_id NOT IN (SELECT public.bmg_pessoas_da_sessao())) THEN
    NEW.validacao := 'validada';
    NEW.validado_por := auth.uid();
    NEW.validado_por_nome := public.bmg_nome_utilizador();
    NEW.validado_em := now();
  END IF;
  RETURN NEW;
END;
$function$;

-- Registos, AFTER: aviso ao concluir; resolve avisos quando sai de «por validar» / é anulado; refeita resolve «a corrigir».
CREATE FUNCTION public.bmg_val_trg_registo_depois()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_tipo text := coalesce(to_jsonb(NEW) ->> 'tipo', 'limpeza');
  v_corr uuid[];
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.validacao = 'por_validar' AND NEW.anulado_em IS NULL THEN
      PERFORM public.bmg_val_avisar(v_tipo, NEW.id, 'bmg_validar_tarefa');
    END IF;
    IF TG_TABLE_NAME = 'bmg_limpeza_registos' THEN
      v_corr := ARRAY(SELECT r.id FROM public.bmg_limpeza_registos r
                       WHERE r.tarefa_id = (to_jsonb(NEW) ->> 'tarefa_id')::uuid AND r.validacao = 'correcao');
    ELSE
      v_corr := ARRAY(SELECT r.id FROM public.bmg_manutencao_registos r
                       WHERE r.tipo = v_tipo AND r.validacao = 'correcao'
                         AND coalesce(r.inspecao_id, r.equipamento_id) = coalesce((to_jsonb(NEW) ->> 'inspecao_id')::uuid, (to_jsonb(NEW) ->> 'equipamento_id')::uuid));
    END IF;
    IF cardinality(v_corr) > 0 THEN
      PERFORM public.bmg_val_resolver_avisos(ARRAY['bmg_tarefa_corrigir'], v_corr, 'refeita');
    END IF;
  ELSIF OLD.validacao = 'por_validar' AND OLD.anulado_em IS NULL
        AND (NEW.validacao <> 'por_validar' OR NEW.anulado_em IS NOT NULL) THEN
    PERFORM public.bmg_val_resolver_avisos(ARRAY['bmg_validar_tarefa', 'bmg_validar_48h'], ARRAY[NEW.id],
                                           CASE WHEN NEW.validacao <> 'por_validar' THEN NEW.validacao ELSE 'anulado' END);
  END IF;
  RETURN NULL;
END;
$function$;

-- Ocorrências, BEFORE INSERT/UPDATE: passa a resolvida → por_validar (ou validada se quem resolve valida e não é o responsável);
-- sai de resolvida sem ser por correção (reaberta pela gestão) → validacao NULL.
CREATE FUNCTION public.bmg_val_trg_ocorrencia_antes()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF NEW.estado = 'resolvida' THEN
    IF TG_OP = 'INSERT' OR OLD.estado IS DISTINCT FROM 'resolvida' THEN
      IF auth.uid() IS NOT NULL
         AND public.bmg_f4_pode(ARRAY['bmg.tarefas.validar'], NEW.organization_id,
                                (SELECT e.organization_id FROM public.bmg_edificios e WHERE e.id = NEW.edificio_id))
         AND (NEW.responsavel_pessoa_id IS NULL OR NEW.responsavel_pessoa_id NOT IN (SELECT public.bmg_pessoas_da_sessao())) THEN
        NEW.validacao := 'validada'; NEW.validado_por := auth.uid(); NEW.validado_por_nome := public.bmg_nome_utilizador();
        NEW.validado_em := now();
      ELSE
        NEW.validacao := 'por_validar'; NEW.validado_por := NULL; NEW.validado_por_nome := NULL; NEW.validado_em := NULL;
      END IF;
    END IF;
  ELSIF NEW.validacao IN ('por_validar', 'validada')
        OR (TG_OP = 'UPDATE' AND OLD.estado = 'resolvida' AND NEW.validacao IS NOT DISTINCT FROM OLD.validacao) THEN
    NEW.validacao := NULL; NEW.validado_por := NULL; NEW.validado_por_nome := NULL; NEW.validado_em := NULL;
  END IF;
  RETURN NEW;
END;
$function$;

CREATE FUNCTION public.bmg_val_trg_ocorrencia_depois()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF NEW.validacao = 'por_validar' AND (TG_OP = 'INSERT' OR OLD.validacao IS DISTINCT FROM 'por_validar') THEN
    PERFORM public.bmg_val_avisar('ocorrencia', NEW.id, 'bmg_validar_tarefa');
    PERFORM public.bmg_val_resolver_avisos(ARRAY['bmg_tarefa_corrigir'], ARRAY[NEW.id], 'refeita');
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.validacao = 'por_validar' AND NEW.validacao IS DISTINCT FROM 'por_validar' THEN
    PERFORM public.bmg_val_resolver_avisos(ARRAY['bmg_validar_tarefa', 'bmg_validar_48h'], ARRAY[NEW.id], coalesce(NEW.validacao, 'reaberta'));
  END IF;
  IF TG_OP = 'UPDATE' AND OLD.validacao = 'correcao' AND NEW.validacao IS NULL THEN
    PERFORM public.bmg_val_resolver_avisos(ARRAY['bmg_tarefa_corrigir'], ARRAY[NEW.id], 'reaberta');
  END IF;
  RETURN NULL;
END;
$function$;

CREATE TRIGGER trg_bmg_limpeza_registos_30_validacao BEFORE INSERT ON public.bmg_limpeza_registos
  FOR EACH ROW EXECUTE FUNCTION public.bmg_val_trg_registo_antes();
CREATE TRIGGER trg_bmg_limpeza_registos_90_validacao_ins AFTER INSERT ON public.bmg_limpeza_registos
  FOR EACH ROW EXECUTE FUNCTION public.bmg_val_trg_registo_depois();
CREATE TRIGGER trg_bmg_limpeza_registos_90_validacao_upd AFTER UPDATE ON public.bmg_limpeza_registos
  FOR EACH ROW WHEN (OLD.validacao IS DISTINCT FROM NEW.validacao OR OLD.anulado_em IS DISTINCT FROM NEW.anulado_em)
  EXECUTE FUNCTION public.bmg_val_trg_registo_depois();
CREATE TRIGGER trg_bmg_manutencao_registos_30_validacao BEFORE INSERT ON public.bmg_manutencao_registos
  FOR EACH ROW EXECUTE FUNCTION public.bmg_val_trg_registo_antes();
CREATE TRIGGER trg_bmg_manutencao_registos_90_validacao_ins AFTER INSERT ON public.bmg_manutencao_registos
  FOR EACH ROW EXECUTE FUNCTION public.bmg_val_trg_registo_depois();
CREATE TRIGGER trg_bmg_manutencao_registos_90_validacao_upd AFTER UPDATE ON public.bmg_manutencao_registos
  FOR EACH ROW WHEN (OLD.validacao IS DISTINCT FROM NEW.validacao OR OLD.anulado_em IS DISTINCT FROM NEW.anulado_em)
  EXECUTE FUNCTION public.bmg_val_trg_registo_depois();
CREATE TRIGGER trg_bmg_ocorrencias_30_validacao BEFORE INSERT OR UPDATE ON public.bmg_ocorrencias
  FOR EACH ROW EXECUTE FUNCTION public.bmg_val_trg_ocorrencia_antes();
CREATE TRIGGER trg_bmg_ocorrencias_90_validacao_ins AFTER INSERT ON public.bmg_ocorrencias
  FOR EACH ROW WHEN (NEW.validacao IS NOT NULL) EXECUTE FUNCTION public.bmg_val_trg_ocorrencia_depois();
CREATE TRIGGER trg_bmg_ocorrencias_90_validacao_upd AFTER UPDATE ON public.bmg_ocorrencias
  FOR EACH ROW WHEN (OLD.validacao IS DISTINCT FROM NEW.validacao) EXECUTE FUNCTION public.bmg_val_trg_ocorrencia_depois();

-- ==============================================================================
-- 5. Permissão e papéis
-- ==============================================================================
DO $perm$
DECLARE
  v_grupo uuid; v_bmgest uuid; v_bm24 uuid; v_bmclean uuid; v_bmconc uuid; v_mudelar uuid; v_arvore uuid[];
  v_r record; v_n integer; v_ord integer; v_prev_claim text; v_outros_antes bigint; v_outros_depois bigint;
BEGIN
  SELECT o.id INTO STRICT v_grupo FROM public.anew_organizations o
   WHERE o.name = 'Grupo BMLar' AND o.type = 'holding' AND o.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.anew_hierarchy h WHERE h.child_org_id = o.id);
  SELECT o.id INTO STRICT v_bmgest FROM public.anew_hierarchy h JOIN public.anew_organizations o ON o.id = h.child_org_id
   WHERE h.parent_org_id = v_grupo AND o.name ILIKE 'BMGest,%' AND o.deleted_at IS NULL;
  SELECT o.id INTO STRICT v_bm24 FROM public.anew_hierarchy h JOIN public.anew_organizations o ON o.id = h.child_org_id
   WHERE h.parent_org_id = v_bmgest AND o.name ILIKE 'BM24,%' AND o.deleted_at IS NULL;
  SELECT o.id INTO STRICT v_bmclean FROM public.anew_hierarchy h JOIN public.anew_organizations o ON o.id = h.child_org_id
   WHERE h.parent_org_id = v_bmgest AND o.name ILIKE 'BMClean,%' AND o.deleted_at IS NULL;
  SELECT o.id INTO STRICT v_bmconc FROM public.anew_hierarchy h JOIN public.anew_organizations o ON o.id = h.child_org_id
    JOIN public.org_perfil op ON op.organization_id = o.id AND op.tipo_negocio = 'concierge'
   WHERE h.parent_org_id = v_bmgest AND o.deleted_at IS NULL;
  WITH RECURSIVE arv AS (SELECT v_grupo AS id UNION SELECT h.child_org_id FROM public.anew_hierarchy h JOIN arv a ON a.id = h.parent_org_id)
  SELECT array_agg(id) INTO v_arvore FROM arv;
  SELECT o.id INTO STRICT v_mudelar FROM public.anew_organizations o WHERE o.name = 'Mudelar';
  IF v_mudelar = ANY (v_arvore) THEN RAISE EXCEPTION 'S6: a Mudelar está na árvore do Grupo BMLar.'; END IF;

  CREATE TEMP TABLE t_val_alvo (org uuid, code text, role_id uuid) ON COMMIT DROP;
  INSERT INTO t_val_alvo (org, code) VALUES
    (v_bmclean, 'responsavel_bmclean'), (v_bm24, 'responsavel_bm24'), (v_bmconc, 'responsavel_bmconcierge'),
    (v_bmgest, 'gestor_fm'), (v_bmgest, 'direcao_bmg'), (v_grupo, 'org_admin'), (v_grupo, 'org_editor');
  FOR v_r IN SELECT * FROM t_val_alvo LOOP
    SELECT count(*) INTO v_n FROM public.anew_roles r
     WHERE r.organization_id = v_r.org AND r.code = v_r.code AND r.deleted_at IS NULL AND r.is_system IS NOT TRUE;
    IF v_n <> 1 THEN RAISE EXCEPTION 'P2: o papel % devia existir uma vez na sua empresa (há %).', v_r.code, v_n; END IF;
    UPDATE t_val_alvo t SET role_id = r.id FROM public.anew_roles r
     WHERE t.code = v_r.code AND t.org = v_r.org AND r.organization_id = v_r.org AND r.code = v_r.code
       AND r.deleted_at IS NULL AND r.is_system IS NOT TRUE;
  END LOOP;
  IF EXISTS (SELECT 1 FROM t_val_alvo t JOIN public.anew_memberships m ON m.role_id = t.role_id WHERE NOT (m.organization_id = ANY (v_arvore))) THEN
    RAISE EXCEPTION 'P3: um papel alvo tem associações fora do Grupo BMLar.';
  END IF;

  SELECT coalesce(max(display_order), 900) + 1 INTO v_ord FROM public.anew_permissions WHERE code LIKE 'bmg.%';
  INSERT INTO public.anew_permissions (code, name, description, category, parent_code, display_order, is_dangerous, scope, supports_scope)
  VALUES ('bmg.tarefas.validar', 'BMG: validar tarefas dos técnicos',
          'Validar tarefas dos técnicos: ver a fila do que foi concluído (limpezas, revisões, inspeções e ocorrências), validar ou pedir correção (a tarefa volta ao técnico com o motivo). Vale na empresa da linha ou na dona do edifício. Ninguém valida o próprio trabalho.',
          'bmg', NULL, v_ord, false, 'organization', false);

  SELECT count(*) INTO v_outros_antes FROM public.anew_role_permissions rp WHERE rp.permission_code LIKE 'bmg.%';
  INSERT INTO public.anew_role_permissions (role_id, permission_code, created_by)
  SELECT t.role_id, 'bmg.tarefas.validar', NULL::uuid FROM t_val_alvo t
  ON CONFLICT (role_id, permission_code) DO NOTHING;

  FOR v_r IN SELECT r.id, r.code FROM public.anew_roles r
              WHERE r.code IN ('super_admin', 'system_admin') AND r.is_system = true AND r.organization_id IS NULL AND r.deleted_at IS NULL LOOP
    v_prev_claim := current_setting('request.jwt.claims', true);
    PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', true);
    INSERT INTO public.anew_role_permissions (role_id, permission_code, created_by)
    VALUES (v_r.id, 'bmg.tarefas.validar', NULL::uuid)
    ON CONFLICT (role_id, permission_code) DO NOTHING;
    PERFORM set_config('request.jwt.claims', CASE WHEN coalesce(v_prev_claim, '') = '' THEN '{}' ELSE v_prev_claim END, true);
  END LOOP;

  IF (SELECT count(*) FROM public.anew_role_permissions WHERE permission_code = 'bmg.tarefas.validar') <> 9 THEN
    RAISE EXCEPTION 'V1: bmg.tarefas.validar devia estar em 9 papéis.';
  END IF;
  SELECT count(*) INTO v_outros_depois FROM public.anew_role_permissions rp WHERE rp.permission_code LIKE 'bmg.%';
  IF v_outros_depois <> v_outros_antes + 9 THEN
    RAISE EXCEPTION 'V5: mudaram outras permissões bmg.* (% → %).', v_outros_antes, v_outros_depois;
  END IF;
  IF current_setting('request.jwt.claims', true) LIKE '%service_role%' THEN
    RAISE EXCEPTION 'V6: a claim service_role ficou posta.';
  END IF;
END;
$perm$;

-- ==============================================================================
-- 6. Funções do ecrã
-- ==============================================================================
-- Fila de validação. p_org: empresa ativa (filtra a linha ou a dona pela árvore dessa empresa; NULL = todas as que a sessão valida).
-- p_estado: por_validar (por omissão) | correcao (pedidas e ainda não refeitas, 30 dias) | validada (últimos 7 dias).
-- Sem bmg.tarefas.validar em nenhuma empresa (módulo ativo): BMG002.
CREATE FUNCTION public.bmg_ler_por_validar(p_org uuid DEFAULT NULL, p_estado text DEFAULT 'por_validar')
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_est text := lower(btrim(coalesce(p_estado, 'por_validar')));
  v_orgs uuid[]; v_eds uuid[]; v_amb uuid[]; v_minhas uuid[];
  v_hoje date := public.bmg_hoje();
  v_ini_hoje timestamptz := (public.bmg_hoje()::timestamp AT TIME ZONE 'Europe/Lisbon');
  v_itens jsonb; v_cont jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  IF v_est NOT IN ('por_validar', 'correcao', 'validada') THEN
    RAISE EXCEPTION 'BMG005: estado tem de ser «por_validar», «correcao» ou «validada».' USING ERRCODE = '22023';
  END IF;
  v_orgs := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.tarefas.validar') o WHERE public.org_modulo_ativo(o, 'bmg_edificios'));
  IF cardinality(v_orgs) = 0 THEN
    RAISE EXCEPTION 'BMG002: Sem permissão para validar tarefas.' USING ERRCODE = '42501';
  END IF;
  v_eds := ARRAY(SELECT e.id FROM public.bmg_edificios e WHERE e.deleted_at IS NULL AND e.organization_id = ANY (v_orgs));
  v_amb := CASE WHEN p_org IS NULL THEN NULL ELSE ARRAY(SELECT public.bmg_orgs_ambito(p_org)) END;
  v_minhas := ARRAY(SELECT public.bmg_pessoas_da_sessao());

  WITH b AS (
    SELECT x.* FROM public.bmg_val_base(NULL) x
     WHERE x.cat IN ('por_validar', 'correcao', 'validada')
       AND (x.organization_id = ANY (v_orgs) OR x.edificio_id = ANY (v_eds))
       AND public.org_modulo_ativo(x.organization_id, 'bmg_edificios')
       AND (v_amb IS NULL OR x.organization_id = ANY (v_amb) OR x.dona_id = ANY (v_amb))
  ),
  s AS (
    SELECT a.edificio_id, string_agg(DISTINCT public.bmg_pessoa_nome(a.pessoa_id), ', ') AS nomes,
           bool_or(a.pessoa_id = ANY (v_minhas)) AS sou
      FROM public.bmg_equipa_atribuicoes a
     WHERE a.funcao = 'supervisor' AND (a.desde IS NULL OR a.desde <= v_hoje) AND (a.ate IS NULL OR a.ate >= v_hoje)
       AND a.edificio_id IN (SELECT b.edificio_id FROM b)
     GROUP BY a.edificio_id
  )
  SELECT
    (SELECT coalesce(jsonb_agg(jsonb_build_object(
        'tipo', b.tipo, 'registo_id', b.id, 'ref_id', b.ref_id,
        'edificio_id', b.edificio_id, 'edificio_nome', e.nome,
        'organization_id', b.organization_id, 'empresa_nome', public.bmg_nome_curto(b.organization_id),
        'titulo', b.titulo, 'espaco', es.nome,
        'pessoa_id', b.pessoa_id, 'pessoa_nome', public.bmg_pessoa_nome(b.pessoa_id),
        'feita_em', b.feita_em, 'dia', b.dia, 'nota', b.nota, 'fotos', coalesce(b.fotos, '[]'::jsonb),
        'resultado', b.resultado, 'ocorrencia_criada_id', b.ocorrencia_criada_id,
        'validacao', b.validacao, 'motivo_correcao', b.motivo_correcao,
        'validado_por_nome', b.validado_por_nome, 'validado_em', b.validado_em,
        'horas_espera', round((extract(epoch FROM (CASE WHEN b.cat = 'por_validar' THEN now() ELSE coalesce(b.validado_em, now()) END
                                                    - b.feita_em)) / 3600.0)::numeric, 1),
        'atrasada', b.cat = 'por_validar' AND b.feita_em < now() - interval '48 hours',
        'supervisor_nome', s.nomes, 'sou_supervisor', coalesce(s.sou, false),
        'pode_validar', b.cat = 'por_validar'
                        AND NOT coalesce(b.pessoa_id = ANY (v_minhas), false)
                        AND b.registado_por IS DISTINCT FROM auth.uid())
        ORDER BY CASE WHEN v_est = 'validada' THEN NULL ELSE NOT coalesce(s.sou, false) END,
                 CASE WHEN v_est = 'validada' THEN -extract(epoch FROM b.validado_em) ELSE extract(epoch FROM b.feita_em) END,
                 b.tipo, b.id), '[]'::jsonb)
       FROM (SELECT * FROM b WHERE b.cat = v_est ORDER BY CASE WHEN v_est = 'validada' THEN b.validado_em END DESC NULLS LAST, b.feita_em LIMIT 300) b
       LEFT JOIN s ON s.edificio_id = b.edificio_id
       LEFT JOIN public.bmg_edificios e ON e.id = b.edificio_id
       LEFT JOIN public.bmg_espacos es ON es.id = b.espaco_id),
    (SELECT jsonb_build_object('por_validar', count(*) FILTER (WHERE b.cat = 'por_validar'),
                               'correcao', count(*) FILTER (WHERE b.cat = 'correcao'),
                               'validadas_hoje', count(*) FILTER (WHERE b.cat = 'validada' AND b.validado_em >= v_ini_hoje),
                               'atrasadas', count(*) FILTER (WHERE b.cat = 'por_validar' AND b.feita_em < now() - interval '48 hours'))
       FROM b)
    INTO v_itens, v_cont;

  RETURN jsonb_build_object('estado', v_est, 'itens', v_itens, 'contagens', v_cont);
END;
$function$;

-- Contador do menu (por validar, no âmbito da sessão). Sem permissão: 0.
CREATE FUNCTION public.bmg_contar_por_validar(p_org uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_orgs uuid[]; v_eds uuid[]; v_amb uuid[];
BEGIN
  IF auth.uid() IS NULL THEN RETURN 0; END IF;
  v_orgs := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.tarefas.validar') o WHERE public.org_modulo_ativo(o, 'bmg_edificios'));
  IF cardinality(v_orgs) = 0 THEN RETURN 0; END IF;
  v_eds := ARRAY(SELECT e.id FROM public.bmg_edificios e WHERE e.deleted_at IS NULL AND e.organization_id = ANY (v_orgs));
  v_amb := CASE WHEN p_org IS NULL THEN NULL ELSE ARRAY(SELECT public.bmg_orgs_ambito(p_org)) END;
  RETURN (
    SELECT count(*) FROM (
      SELECT r.organization_id, r.edificio_id FROM public.bmg_limpeza_registos r WHERE r.validacao = 'por_validar' AND r.anulado_em IS NULL
      UNION ALL
      SELECT r.organization_id, r.edificio_id FROM public.bmg_manutencao_registos r WHERE r.validacao = 'por_validar' AND r.anulado_em IS NULL
      UNION ALL
      SELECT o.organization_id, o.edificio_id FROM public.bmg_ocorrencias o WHERE o.validacao = 'por_validar') x
     JOIN public.bmg_edificios e ON e.id = x.edificio_id
    WHERE (x.organization_id = ANY (v_orgs) OR x.edificio_id = ANY (v_eds))
      AND public.org_modulo_ativo(x.organization_id, 'bmg_edificios')
      AND (v_amb IS NULL OR x.organization_id = ANY (v_amb) OR e.organization_id = ANY (v_amb)))::integer;
END;
$function$;

-- Validar uma tarefa. p_tipo: limpeza | revisao | inspecao | ocorrencia; p_id: id do registo (ou da ocorrência).
CREATE FUNCTION public.bmg_validar_tarefa(p_tipo text, p_id uuid)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_tipo text := lower(btrim(coalesce(p_tipo, '')));
  b record;
  v_nome text := public.bmg_nome_utilizador();
  v_agora timestamptz := now();
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  IF v_tipo NOT IN ('limpeza', 'revisao', 'inspecao', 'ocorrencia') THEN
    RAISE EXCEPTION 'BMG005: tipo tem de ser «limpeza», «revisao», «inspecao» ou «ocorrencia».' USING ERRCODE = '22023';
  END IF;
  IF v_tipo = 'limpeza' THEN PERFORM 1 FROM public.bmg_limpeza_registos WHERE id = p_id FOR UPDATE;
  ELSIF v_tipo = 'ocorrencia' THEN PERFORM 1 FROM public.bmg_ocorrencias WHERE id = p_id FOR UPDATE;
  ELSE PERFORM 1 FROM public.bmg_manutencao_registos WHERE id = p_id FOR UPDATE; END IF;
  SELECT * INTO b FROM public.bmg_val_base(p_id) x WHERE x.tipo = v_tipo;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Tarefa não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_f4_exigir(ARRAY['bmg.tarefas.validar'], b.organization_id, b.dona_id, 'validar tarefas');
  IF b.cat <> 'por_validar' THEN
    RAISE EXCEPTION 'BMG161: Esta tarefa já não está por validar.' USING ERRCODE = '23514';
  END IF;
  IF (b.pessoa_id IS NOT NULL AND b.pessoa_id IN (SELECT public.bmg_pessoas_da_sessao())) OR b.registado_por = auth.uid() THEN
    RAISE EXCEPTION 'BMG160: Não pode validar uma tarefa feita por si.' USING ERRCODE = '42501';
  END IF;
  IF v_tipo = 'limpeza' THEN
    UPDATE public.bmg_limpeza_registos SET validacao = 'validada', validado_por = auth.uid(), validado_por_nome = v_nome, validado_em = v_agora
     WHERE id = p_id;
  ELSIF v_tipo = 'ocorrencia' THEN
    UPDATE public.bmg_ocorrencias SET validacao = 'validada', validado_por = auth.uid(), validado_por_nome = v_nome, validado_em = v_agora,
           updated_by = auth.uid()
     WHERE id = p_id;
    PERFORM public.bmg_evento(p_id, 'nota', 'Conclusão validada por ' || coalesce(v_nome, 'utilizador') || '.',
                              jsonb_build_object('validacao', 'validada'));
  ELSE
    UPDATE public.bmg_manutencao_registos SET validacao = 'validada', validado_por = auth.uid(), validado_por_nome = v_nome, validado_em = v_agora
     WHERE id = p_id;
  END IF;
  RETURN jsonb_build_object('tipo', v_tipo, 'id', p_id, 'validacao', 'validada', 'validado_por_nome', v_nome, 'validado_em', v_agora);
END;
$function$;

-- Lote: p_itens = [{tipo, id}, …] (até 200). Cada item à parte (um erro não desfaz os outros).
-- Devolve {validadas, erros: [{tipo, id, erro}], itens: [resultado de bmg_validar_tarefa]}.
CREATE FUNCTION public.bmg_validar_tarefas(p_itens jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v jsonb; v_res jsonb; v_ok jsonb := '[]'::jsonb; v_err jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  IF p_itens IS NULL OR jsonb_typeof(p_itens) <> 'array' OR jsonb_array_length(p_itens) = 0 THEN
    RAISE EXCEPTION 'BMG005: indique uma lista de tarefas [{tipo, id}].' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_itens) > 200 THEN
    RAISE EXCEPTION 'BMG005: no máximo 200 tarefas de cada vez.' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.bmg_orgs_com_perm('bmg.tarefas.validar') o WHERE public.org_modulo_ativo(o, 'bmg_edificios')) THEN
    RAISE EXCEPTION 'BMG002: Sem permissão para validar tarefas.' USING ERRCODE = '42501';
  END IF;
  FOR v IN SELECT x FROM jsonb_array_elements(p_itens) x LOOP
    BEGIN
      v_res := public.bmg_validar_tarefa(v ->> 'tipo', (v ->> 'id')::uuid);
      v_ok := v_ok || jsonb_build_array(v_res);
    EXCEPTION WHEN OTHERS THEN
      v_err := v_err || jsonb_build_array(jsonb_build_object('tipo', v ->> 'tipo', 'id', v ->> 'id', 'erro', SQLERRM));
    END;
  END LOOP;
  RETURN jsonb_build_object('validadas', jsonb_array_length(v_ok), 'erros', v_err, 'itens', v_ok);
END;
$function$;

-- Pedir correção. Limpeza/revisão/inspeção: anula o registo (como bmg_anular_limpeza / bmg_anular_registo_manutencao: repõe as
-- datas se a linha ainda tiver as que este registo lá pôs), marca-o 'correcao' com o motivo e avisa o técnico; a tarefa volta ao
-- dia do técnico como «corrigir». Ocorrência: volta a «em curso» (evento com o motivo), validacao 'correcao', aviso ao responsável.
CREATE FUNCTION public.bmg_pedir_correcao(p_tipo text, p_id uuid, p_motivo text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_tipo text := lower(btrim(coalesce(p_tipo, '')));
  v_motivo text := nullif(left(btrim(coalesce(p_motivo, '')), 1000), '');
  b record;
  v_nome text := public.bmg_nome_utilizador();
  v_lr public.bmg_limpeza_registos%ROWTYPE;
  v_lt public.bmg_limpeza_tarefas%ROWTYPE;
  v_mr public.bmg_manutencao_registos%ROWTYPE;
  v_outra date; v_ultima date; v_ult date; v_prox date; v_rep boolean := false;
  v_ret jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  IF v_tipo NOT IN ('limpeza', 'revisao', 'inspecao', 'ocorrencia') THEN
    RAISE EXCEPTION 'BMG005: tipo tem de ser «limpeza», «revisao», «inspecao» ou «ocorrencia».' USING ERRCODE = '22023';
  END IF;
  IF v_motivo IS NULL THEN RAISE EXCEPTION 'BMG005: o motivo é obrigatório.' USING ERRCODE = '22023'; END IF;
  IF v_tipo = 'limpeza' THEN PERFORM 1 FROM public.bmg_limpeza_registos WHERE id = p_id FOR UPDATE;
  ELSIF v_tipo = 'ocorrencia' THEN PERFORM 1 FROM public.bmg_ocorrencias WHERE id = p_id FOR UPDATE;
  ELSE PERFORM 1 FROM public.bmg_manutencao_registos WHERE id = p_id FOR UPDATE; END IF;
  SELECT * INTO b FROM public.bmg_val_base(p_id) x WHERE x.tipo = v_tipo;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Tarefa não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_f4_exigir(ARRAY['bmg.tarefas.validar'], b.organization_id, b.dona_id, 'pedir correções');
  IF b.cat <> 'por_validar' THEN
    RAISE EXCEPTION 'BMG161: Esta tarefa já não está por validar.' USING ERRCODE = '23514';
  END IF;
  IF (b.pessoa_id IS NOT NULL AND b.pessoa_id IN (SELECT public.bmg_pessoas_da_sessao())) OR b.registado_por = auth.uid() THEN
    RAISE EXCEPTION 'BMG160: Não pode pedir correção de uma tarefa feita por si.' USING ERRCODE = '42501';
  END IF;

  IF v_tipo = 'limpeza' THEN
    SELECT * INTO v_lr FROM public.bmg_limpeza_registos WHERE id = p_id;
    SELECT * INTO v_lt FROM public.bmg_limpeza_tarefas WHERE id = v_lr.tarefa_id FOR UPDATE;
    UPDATE public.bmg_limpeza_registos
       SET anulado_em = now(), anulado_por = auth.uid(), anulado_motivo = left('Correção pedida: ' || v_motivo, 1000),
           validacao = 'correcao', motivo_correcao = v_motivo, validado_por = auth.uid(), validado_por_nome = v_nome, validado_em = now()
     WHERE id = p_id;
    -- (lógica de bmg_anular_limpeza)
    v_ultima := v_lt.ultima_em;
    IF v_lt.ultima_em = v_lr.feita_em THEN
      SELECT max(feita_em) INTO v_outra FROM public.bmg_limpeza_registos WHERE tarefa_id = v_lt.id AND anulado_em IS NULL;
      v_ultima := greatest(v_outra, v_lr.ultima_antes);
      UPDATE public.bmg_limpeza_tarefas SET ultima_em = v_ultima WHERE id = v_lt.id;
      v_rep := true;
    END IF;
    v_ret := jsonb_build_object('repostas', v_rep, 'ultima_em', v_ultima,
                                'proxima_em', CASE WHEN v_ultima IS NULL THEN public.bmg_hoje() ELSE v_ultima + v_lt.frequencia_dias END);
  ELSIF v_tipo = 'ocorrencia' THEN
    UPDATE public.bmg_ocorrencias
       SET estado = 'em_curso', resolvida_em = NULL, validacao = 'correcao', motivo_correcao = v_motivo,
           validado_por = auth.uid(), validado_por_nome = v_nome, validado_em = now(), updated_by = auth.uid()
     WHERE id = p_id;
    PERFORM public.bmg_evento(p_id, 'estado', 'Resolvida → Em curso: correção pedida por ' || coalesce(v_nome, 'utilizador') || ' — ' || v_motivo,
                              jsonb_build_object('de', 'resolvida', 'para', 'em_curso', 'validacao', 'correcao'));
    v_ret := jsonb_build_object('estado', 'em_curso');
  ELSE
    SELECT * INTO v_mr FROM public.bmg_manutencao_registos WHERE id = p_id;
    UPDATE public.bmg_manutencao_registos
       SET anulado_em = now(), anulado_por = auth.uid(), motivo_anulacao = left('Correção pedida: ' || v_motivo, 1000),
           validacao = 'correcao', motivo_correcao = v_motivo, validado_por = auth.uid(), validado_por_nome = v_nome, validado_em = now()
     WHERE id = p_id;
    -- (lógica de bmg_anular_registo_manutencao)
    IF v_mr.tipo = 'revisao' THEN
      SELECT ultima_revisao, proxima_revisao INTO v_ult, v_prox FROM public.bmg_equipamentos WHERE id = v_mr.equipamento_id FOR UPDATE;
      IF v_ult IS NOT DISTINCT FROM v_mr.ultima_depois AND v_prox IS NOT DISTINCT FROM v_mr.proxima_depois THEN
        UPDATE public.bmg_equipamentos SET ultima_revisao = v_mr.ultima_antes, proxima_revisao = v_mr.proxima_antes, updated_by = auth.uid()
         WHERE id = v_mr.equipamento_id;
        v_ult := v_mr.ultima_antes; v_prox := v_mr.proxima_antes; v_rep := true;
      END IF;
    ELSE
      SELECT ultima, validade INTO v_ult, v_prox FROM public.bmg_inspecoes WHERE id = v_mr.inspecao_id FOR UPDATE;
      IF v_ult IS NOT DISTINCT FROM v_mr.ultima_depois AND v_prox IS NOT DISTINCT FROM v_mr.proxima_depois THEN
        UPDATE public.bmg_inspecoes SET ultima = v_mr.ultima_antes, validade = v_mr.proxima_antes, updated_by = auth.uid()
         WHERE id = v_mr.inspecao_id;
        v_ult := v_mr.ultima_antes; v_prox := v_mr.proxima_antes; v_rep := true;
      END IF;
    END IF;
    IF v_mr.ocorrencia_id IS NOT NULL THEN
      PERFORM public.bmg_evento(v_mr.ocorrencia_id, 'nota',
        'Foi pedida correção do registo de ' || CASE WHEN v_mr.tipo = 'revisao' THEN 'revisão' ELSE 'inspeção' END || ' de '
        || to_char(v_mr.dia, 'DD/MM/YYYY') || ' que abriu esta ocorrência: ' || v_motivo);
    END IF;
    v_ret := jsonb_build_object('repostas', v_rep, 'ultima', v_ult, 'proxima', v_prox);
  END IF;

  PERFORM public.bmg_val_avisar_tecnico(v_tipo, p_id);
  RETURN jsonb_build_object('tipo', v_tipo, 'id', p_id, 'validacao', 'correcao', 'motivo_correcao', v_motivo,
                            'validado_por_nome', v_nome) || v_ret;
END;
$function$;

-- ==============================================================================
-- 7. Ficha do edifício: último registo e histórico
-- ==============================================================================
-- Interna. p_tipo: limpeza (tarefa) | equipamento (revisões) | inspecao. Último registo ativo ou em correção.
CREATE FUNCTION public.bmg_val_ultimo_registo(p_tipo text, p_ref uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT CASE p_tipo
    WHEN 'limpeza' THEN
      (SELECT jsonb_build_object('registo_id', r.id, 'pessoa_nome', public.bmg_pessoa_nome(r.pessoa_id), 'dia', r.feita_em,
                                 'feita_em', r.registado_em, 'validacao', r.validacao, 'fotos_n', jsonb_array_length(r.fotos),
                                 'motivo_correcao', r.motivo_correcao)
         FROM public.bmg_limpeza_registos r
        WHERE r.tarefa_id = p_ref AND (r.anulado_em IS NULL OR r.validacao = 'correcao')
        ORDER BY r.registado_em DESC, r.feita_em DESC, (r.anulado_em IS NULL) DESC LIMIT 1)
    ELSE
      (SELECT jsonb_build_object('registo_id', r.id, 'pessoa_nome', public.bmg_pessoa_nome(r.pessoa_id), 'dia', r.dia,
                                 'feita_em', r.registado_em, 'validacao', r.validacao, 'fotos_n', jsonb_array_length(r.fotos),
                                 'resultado', r.resultado, 'motivo_correcao', r.motivo_correcao)
         FROM public.bmg_manutencao_registos r
        WHERE CASE WHEN p_tipo = 'equipamento' THEN r.tipo = 'revisao' AND r.equipamento_id = p_ref
                   ELSE r.tipo = 'inspecao' AND r.inspecao_id = p_ref END
          AND (r.anulado_em IS NULL OR r.validacao = 'correcao')
        ORDER BY r.registado_em DESC, r.dia DESC, (r.anulado_em IS NULL) DESC LIMIT 1)
  END
$function$;

-- Histórico de uma linha (mais recente primeiro; devolve um array JSON de registos). Lê quem lê a linha na ficha (limpeza: bmg.limpeza.ver na linha ou na dona;
-- equipamento/inspeção: bmg.manutencao.ver na linha ou bmg.edificios.ver na dona) ou quem valida (linha ou dona).
CREATE FUNCTION public.bmg_ler_historico_registos(p_tipo text, p_ref uuid, p_limite integer DEFAULT 20)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_tipo text := lower(btrim(coalesce(p_tipo, '')));
  v_lim integer := least(greatest(coalesce(p_limite, 20), 1), 100);
  v_org uuid; v_ed uuid; v_dona uuid; v_itens jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  IF v_tipo NOT IN ('limpeza', 'equipamento', 'inspecao') THEN
    RAISE EXCEPTION 'BMG005: tipo tem de ser «limpeza», «equipamento» ou «inspecao».' USING ERRCODE = '22023';
  END IF;
  IF v_tipo = 'limpeza' THEN
    SELECT organization_id, edificio_id INTO v_org, v_ed FROM public.bmg_limpeza_tarefas WHERE id = p_ref;
  ELSIF v_tipo = 'equipamento' THEN
    SELECT organization_id, edificio_id INTO v_org, v_ed FROM public.bmg_equipamentos WHERE id = p_ref;
  ELSE
    SELECT organization_id, edificio_id INTO v_org, v_ed FROM public.bmg_inspecoes WHERE id = p_ref;
  END IF;
  IF v_org IS NULL THEN RAISE EXCEPTION 'BMG004: Linha não encontrada.' USING ERRCODE = 'P0002'; END IF;
  v_dona := (SELECT e.organization_id FROM public.bmg_edificios e WHERE e.id = v_ed);
  IF NOT (public.bmg_f4_pode(ARRAY['bmg.tarefas.validar'], v_org, v_dona)
          OR (v_tipo = 'limpeza' AND public.bmg_f4_pode(ARRAY['bmg.limpeza.ver'], v_org, v_dona))
          OR (v_tipo <> 'limpeza' AND (public.bmg_f4_pode(ARRAY['bmg.manutencao.ver'], v_org, NULL)
                                       OR public.bmg_f4_pode(ARRAY['bmg.edificios.ver'], NULL, v_dona)))) THEN
    RAISE EXCEPTION 'BMG002: Sem permissão para ver o histórico desta linha.' USING ERRCODE = '42501';
  END IF;

  IF v_tipo = 'limpeza' THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object(
             'registo_id', r.id, 'dia', r.feita_em, 'feita_em', r.registado_em,
             'pessoa_id', r.pessoa_id, 'pessoa_nome', public.bmg_pessoa_nome(r.pessoa_id), 'registado_por_nome', r.registado_por_nome,
             'nota', r.nota, 'fotos', r.fotos, 'resultado', NULL, 'ocorrencia_id', NULL, 'validade_nova', NULL,
             'validacao', r.validacao, 'validado_por_nome', r.validado_por_nome, 'validado_em', r.validado_em,
             'motivo_correcao', r.motivo_correcao, 'anulado', r.anulado_em IS NOT NULL, 'anulado_motivo', r.anulado_motivo)
             ORDER BY r.registado_em DESC), '[]'::jsonb)
      INTO v_itens
      FROM (SELECT * FROM public.bmg_limpeza_registos x WHERE x.tarefa_id = p_ref ORDER BY x.registado_em DESC LIMIT v_lim) r;
  ELSE
    SELECT coalesce(jsonb_agg(jsonb_build_object(
             'registo_id', r.id, 'dia', r.dia, 'feita_em', r.registado_em,
             'pessoa_id', r.pessoa_id, 'pessoa_nome', public.bmg_pessoa_nome(r.pessoa_id), 'registado_por_nome', r.registado_por_nome,
             'nota', r.nota, 'fotos', r.fotos, 'resultado', r.resultado, 'ocorrencia_id', r.ocorrencia_id, 'validade_nova', r.validade_nova,
             'validacao', r.validacao, 'validado_por_nome', r.validado_por_nome, 'validado_em', r.validado_em,
             'motivo_correcao', r.motivo_correcao, 'anulado', r.anulado_em IS NOT NULL, 'anulado_motivo', r.motivo_anulacao)
             ORDER BY r.registado_em DESC), '[]'::jsonb)
      INTO v_itens
      FROM (SELECT * FROM public.bmg_manutencao_registos x
             WHERE CASE WHEN v_tipo = 'equipamento' THEN x.tipo = 'revisao' AND x.equipamento_id = p_ref
                        ELSE x.tipo = 'inspecao' AND x.inspecao_id = p_ref END
             ORDER BY x.registado_em DESC LIMIT v_lim) r;
  END IF;
  RETURN v_itens;
END;
$function$;

-- Interna: estado de validação de um bloco da Agenda ('correcao' se há correção pendente dessa linha; senão NULL).
CREATE FUNCTION public.bmg_val_bloco(p_tipo text, p_ref uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT CASE
    WHEN p_tipo = 'limpeza' AND EXISTS (
           SELECT 1 FROM public.bmg_limpeza_registos r
            WHERE r.tarefa_id = p_ref AND r.validacao = 'correcao' AND r.validado_em >= now() - interval '30 days'
              AND NOT EXISTS (SELECT 1 FROM public.bmg_limpeza_registos r2
                               WHERE r2.tarefa_id = r.tarefa_id AND r2.anulado_em IS NULL AND r2.registado_em >= r.validado_em)) THEN 'correcao'
    WHEN p_tipo IN ('revisao', 'inspecao') AND EXISTS (
           SELECT 1 FROM public.bmg_manutencao_registos r
            WHERE r.tipo = p_tipo AND coalesce(r.inspecao_id, r.equipamento_id) = p_ref AND r.validacao = 'correcao'
              AND r.validado_em >= now() - interval '30 days'
              AND NOT EXISTS (SELECT 1 FROM public.bmg_manutencao_registos r2
                               WHERE r2.tipo = r.tipo AND coalesce(r2.inspecao_id, r2.equipamento_id) = p_ref
                                 AND r2.anulado_em IS NULL AND r2.registado_em >= r.validado_em)) THEN 'correcao'
    WHEN p_tipo = 'ocorrencia' AND EXISTS (SELECT 1 FROM public.bmg_ocorrencias o WHERE o.id = p_ref AND o.validacao = 'correcao') THEN 'correcao'
  END
$function$;

-- ==============================================================================
-- 8. bmg_ler_meu_dia (CREATE OR REPLACE da VIVA guardada por md5)
-- ==============================================================================
-- Igual à de 20270166700000 e mais: cada tarefa traz validacao ('por_validar' | 'validada' | 'correcao' | null) e motivo_correcao;
-- estado ∈ por_fazer | em_curso | feita | corrigir. «corrigir» = correção pedida pela validação e ainda não refeita (registo em
-- 'correcao' dos últimos 30 dias sem registo ativo posterior, ou ocorrência com validacao 'correcao'): aparece HOJE (se hoje
-- estiver na semana pedida), com registo_corrigido_id, e tira o bloco do plano dessa linha dessa semana (não aparece duas vezes).
CREATE OR REPLACE FUNCTION public.bmg_ler_meu_dia(p_dia date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_hoje date := public.bmg_hoje();
  v_dia date := coalesce(p_dia, public.bmg_hoje());
  v_fim date;
  v_ini1 date; v_ini2 date;
  v_agora time := (now() AT TIME ZONE 'Europe/Lisbon')::time;
  v_orgs uuid[]; v_pessoas uuid[]; v_porgs uuid[]; v_p uuid;
  v_all jsonb; v_t jsonb; v_s jsonb; v_pessoa jsonb; v_perm jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  v_orgs := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.tecnico.area') o WHERE public.org_modulo_ativo(o, 'bmg_edificios'));
  IF cardinality(v_orgs) = 0 THEN
    RAISE EXCEPTION 'BMG002: Sem permissão para a área do técnico.' USING ERRCODE = '42501';
  END IF;
  SELECT array_agg(x.pessoa_id ORDER BY x.empresa, x.ligada_em), array_agg(x.organization_id ORDER BY x.empresa, x.ligada_em)
    INTO v_pessoas, v_porgs
    FROM (SELECT DISTINCT ON (pc.pessoa_id) pc.pessoa_id, pc.organization_id, pc.ligada_em, public.bmg_nome_curto(pc.organization_id) AS empresa
            FROM public.pessoas_contas pc JOIN public.anew_users u ON u.id = pc.anew_user_id
            JOIN public.pessoas p ON p.id = pc.pessoa_id AND p.deleted_at IS NULL
           WHERE u.auth_user_id = auth.uid() AND u.deleted_at IS NULL AND pc.revogada_em IS NULL AND pc.organization_id = ANY (v_orgs)
           ORDER BY pc.pessoa_id, pc.ligada_em DESC) x;
  IF v_pessoas IS NULL THEN RETURN jsonb_build_object('sem_conta', true); END IF;
  v_p := v_pessoas[1];
  v_fim := v_dia + 6;
  v_ini1 := v_dia - (extract(isodow FROM v_dia)::int - 1);
  v_ini2 := v_fim - (extract(isodow FROM v_fim)::int - 1);

  WITH bl AS (
    SELECT * FROM public.bmg_agenda_blocos(v_ini1, v_pessoas)
    UNION ALL
    SELECT * FROM public.bmg_agenda_blocos(v_ini2, v_pessoas) WHERE v_ini2 <> v_ini1
  ),
  -- correções pendentes (só quando hoje está na semana pedida): aparecem hoje como «corrigir»
  cr AS (
    SELECT DISTINCT ON (c.tipo, c.ref_id) c.* FROM (
      SELECT 'limpeza'::text AS tipo, r.tarefa_id AS ref_id, r.edificio_id, r.id AS reg_id, r.motivo_correcao AS motivo, r.validado_em AS em
        FROM public.bmg_limpeza_registos r JOIN public.bmg_limpeza_tarefas lt ON lt.id = r.tarefa_id AND lt.ativa
       WHERE r.validacao = 'correcao' AND r.pessoa_id = ANY (v_pessoas) AND r.validado_em >= now() - interval '30 days'
         AND public.org_modulo_ativo(r.organization_id, 'bmg_edificios')
         AND NOT EXISTS (SELECT 1 FROM public.bmg_limpeza_registos r2
                          WHERE r2.tarefa_id = r.tarefa_id AND r2.anulado_em IS NULL AND r2.registado_em >= r.validado_em)
      UNION ALL
      SELECT r.tipo, CASE WHEN r.tipo = 'revisao' THEN r.equipamento_id ELSE r.inspecao_id END, r.edificio_id, r.id, r.motivo_correcao, r.validado_em
        FROM public.bmg_manutencao_registos r
       WHERE r.validacao = 'correcao' AND r.pessoa_id = ANY (v_pessoas) AND r.validado_em >= now() - interval '30 days'
         AND public.org_modulo_ativo(r.organization_id, 'bmg_edificios')
         AND NOT EXISTS (SELECT 1 FROM public.bmg_manutencao_registos r2
                          WHERE r2.tipo = r.tipo AND coalesce(r2.inspecao_id, r2.equipamento_id) = coalesce(r.inspecao_id, r.equipamento_id)
                            AND r2.anulado_em IS NULL AND r2.registado_em >= r.validado_em)
      UNION ALL
      SELECT 'ocorrencia', o.id, o.edificio_id, NULL::uuid, o.motivo_correcao, o.validado_em
        FROM public.bmg_ocorrencias o
       WHERE o.validacao = 'correcao' AND o.estado <> 'resolvida' AND o.responsavel_pessoa_id = ANY (v_pessoas)
         AND public.org_modulo_ativo(o.organization_id, 'bmg_edificios')
    ) c
    WHERE v_hoje BETWEEN v_dia AND v_fim
    ORDER BY c.tipo, c.ref_id, c.em DESC
  ),
  -- por fazer / em curso (blocos da Agenda), sem as linhas que estão a corrigir
  b AS (SELECT bl.dia, bl.tipo, bl.ref_id, bl.edificio_id, bl.atraso, bl.hora_inicio, bl.hora_fim,
               false AS feito, NULL::uuid AS reg_id, NULL::timestamptz AS feita_em, NULL::uuid AS reg_por, NULL::timestamptz AS reg_em,
               NULL::jsonb AS reg_fotos, NULL::text AS validacao, NULL::text AS motivo, false AS corr, NULL::uuid AS corr_reg
          FROM bl
         WHERE bl.tipo IN ('turno', 'limpeza', 'ocorrencia', 'revisao', 'inspecao') AND bl.pessoa_id = ANY (v_pessoas)
           AND bl.dia BETWEEN v_dia AND v_fim AND public.org_modulo_ativo(bl.organization_id, 'bmg_edificios')
           AND NOT EXISTS (SELECT 1 FROM cr WHERE cr.tipo = bl.tipo AND cr.ref_id = bl.ref_id)),
  -- a corrigir (hoje)
  cc AS (SELECT v_hoje AS dia, cr.tipo, cr.ref_id, cr.edificio_id, false AS atraso, NULL::text AS hora_inicio, NULL::text AS hora_fim,
                false AS feito, NULL::uuid AS reg_id, NULL::timestamptz AS feita_em, NULL::uuid AS reg_por, NULL::timestamptz AS reg_em,
                NULL::jsonb AS reg_fotos, 'correcao'::text AS validacao, cr.motivo, true AS corr, cr.reg_id AS corr_reg
           FROM cr),
  -- feitas: limpeza
  lr AS (SELECT r.feita_em AS dia, 'limpeza'::text AS tipo, r.tarefa_id AS ref_id, r.edificio_id, false AS atraso,
                NULL::text AS hora_inicio, NULL::text AS hora_fim, true AS feito, r.id AS reg_id, r.registado_em AS feita_em,
                r.registado_por AS reg_por, r.registado_em AS reg_em, r.fotos AS reg_fotos, r.validacao, NULL::text AS motivo,
                false AS corr, NULL::uuid AS corr_reg
           FROM public.bmg_limpeza_registos r
          WHERE r.anulado_em IS NULL AND r.pessoa_id = ANY (v_pessoas) AND r.feita_em BETWEEN v_dia AND v_fim),
  -- feitas: revisões e inspeções
  mr AS (SELECT r.dia, r.tipo, CASE WHEN r.tipo = 'revisao' THEN r.equipamento_id ELSE r.inspecao_id END, r.edificio_id, false,
                NULL::text, NULL::text, true, r.id, r.registado_em, r.registado_por, r.registado_em, r.fotos, r.validacao, NULL::text,
                false, NULL::uuid
           FROM public.bmg_manutencao_registos r
          WHERE r.anulado_em IS NULL AND r.pessoa_id = ANY (v_pessoas) AND r.dia BETWEEN v_dia AND v_fim),
  -- feitas: ocorrências resolvidas nesse dia
  orr AS (SELECT (o.resolvida_em AT TIME ZONE 'Europe/Lisbon')::date, 'ocorrencia'::text, o.id, o.edificio_id, false,
                 NULL::text, NULL::text, true, NULL::uuid, o.resolvida_em, NULL::uuid, NULL::timestamptz, NULL::jsonb, o.validacao, NULL::text,
                 false, NULL::uuid
            FROM public.bmg_ocorrencias o
           WHERE o.responsavel_pessoa_id = ANY (v_pessoas) AND o.estado = 'resolvida'
             AND (o.resolvida_em AT TIME ZONE 'Europe/Lisbon')::date BETWEEN v_dia AND v_fim),
  u AS (SELECT DISTINCT ON (x.dia, x.tipo, x.ref_id) x.*
          FROM (SELECT * FROM b UNION ALL SELECT * FROM cc UNION ALL SELECT * FROM lr UNION ALL SELECT * FROM mr UNION ALL SELECT * FROM orr) x
         ORDER BY x.dia, x.tipo, x.ref_id, x.feito DESC, x.corr DESC, x.atraso DESC)
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'dia', u.dia,
           'chave', u.tipo || '|' || u.ref_id || '|' || u.dia,
           'tipo', u.tipo, 'ref_id', u.ref_id,
           'edificio_id', u.edificio_id, 'edificio_nome', e.nome, 'morada', e.morada,
           'espaco', es.nome,
           'titulo', CASE u.tipo WHEN 'turno' THEN 'Turno da portaria'
                                 WHEN 'limpeza' THEN lt.tarefa
                                 WHEN 'revisao' THEN 'Revisão · ' || q.nome
                                 WHEN 'inspecao' THEN 'Inspeção · ' || replace(i.tipo, '_', ' ')
                                 WHEN 'ocorrencia' THEN o.numero || ' · ' || o.titulo END,
           'detalhe', CASE u.tipo WHEN 'turno' THEN 'Portaria'
                                  WHEN 'limpeza' THEN 'cada ' || lt.frequencia_dias || CASE WHEN lt.frequencia_dias = 1 THEN ' dia' ELSE ' dias' END
                                  WHEN 'revisao' THEN nullif(concat_ws(' · ', replace(q.tipo, '_', ' '), q.marca), '')
                                  WHEN 'inspecao' THEN i.entidade_inspetora
                                  WHEN 'ocorrencia' THEN 'prioridade ' || o.prioridade END,
           'hora_inicio', u.hora_inicio, 'hora_fim', u.hora_fim,
           'atraso', u.atraso AND NOT u.feito,
           'estado', CASE WHEN u.feito THEN 'feita'
                          WHEN u.corr THEN 'corrigir'
                          WHEN u.tipo = 'ocorrencia' THEN CASE WHEN o.validacao = 'correcao' AND o.estado <> 'resolvida' THEN 'corrigir'
                                                               WHEN o.estado = 'em_curso' THEN 'em_curso'
                                                               WHEN o.estado = 'resolvida' THEN 'feita' ELSE 'por_fazer' END
                          WHEN u.tipo = 'turno' THEN
                            CASE WHEN u.dia < v_hoje THEN 'feita'
                                 WHEN u.dia > v_hoje THEN 'por_fazer'
                                 WHEN u.hora_fim::time > u.hora_inicio::time THEN
                                   CASE WHEN v_agora >= u.hora_fim::time THEN 'feita'
                                        WHEN v_agora >= u.hora_inicio::time THEN 'em_curso' ELSE 'por_fazer' END
                                 WHEN v_agora >= u.hora_inicio::time THEN 'em_curso' ELSE 'por_fazer' END
                          ELSE 'por_fazer' END,
           'validacao', CASE WHEN u.tipo = 'ocorrencia' THEN o.validacao ELSE u.validacao END,
           'motivo_correcao', CASE WHEN u.tipo = 'ocorrencia' THEN CASE WHEN o.validacao = 'correcao' THEN o.motivo_correcao END
                                   ELSE u.motivo END,
           'registo_corrigido_id', u.corr_reg,
           'registo_id', u.reg_id, 'feita_em', u.feita_em,
           'pode_anular', CASE WHEN u.reg_id IS NULL THEN false
                               WHEN u.tipo = 'limpeza' THEN
                                 public.bmg_f4_pode(ARRAY['bmg.limpeza.editar'], lt.organization_id, e.organization_id)
                                 OR (u.reg_por = auth.uid() AND u.reg_em >= now() - interval '24 hours'
                                     AND public.bmg_f4_pode(ARRAY['bmg.limpeza.registar'], lt.organization_id, e.organization_id))
                               ELSE
                                 public.bmg_f4_pode(ARRAY['bmg.manutencao.editar'], coalesce(i.organization_id, q.organization_id), e.organization_id)
                                 OR (u.reg_por = auth.uid() AND u.reg_em >= now() - interval '24 hours'
                                     AND public.bmg_f4_pode(ARRAY['bmg.manutencao.registar'], coalesce(i.organization_id, q.organization_id), e.organization_id))
                               END,
           'fotos', CASE WHEN u.reg_fotos IS NOT NULL THEN u.reg_fotos
                         WHEN u.tipo = 'ocorrencia' THEN coalesce((SELECT jsonb_agg(f.caminho ORDER BY f.created_at, f.id)
                                                                     FROM public.bmg_ocorrencia_fotos f WHERE f.ocorrencia_id = o.id), '[]'::jsonb)
                         ELSE '[]'::jsonb END,
           'contactos', (SELECT coalesce(jsonb_agg(c.j ORDER BY c.ord, c.j ->> 'nome'), '[]'::jsonb) FROM (
                           SELECT 1 AS ord, jsonb_build_object('papel', 'Gestor do edifício', 'nome', public.bmg_pessoa_nome(g.id),
                                                               'telefone', g.telefone_trabalho) AS j
                             FROM public.pessoas g WHERE g.id = e.gestor_pessoa_id AND g.deleted_at IS NULL
                           UNION ALL
                           SELECT 2, jsonb_build_object('papel', 'Portaria', 'nome', public.bmg_pessoa_nome(pp.id), 'telefone', pp.telefone_trabalho)
                             FROM public.bmg_equipa_atribuicoes a JOIN public.pessoas pp ON pp.id = a.pessoa_id AND pp.deleted_at IS NULL
                            WHERE a.edificio_id = e.id AND a.funcao = 'concierge' AND (a.desde IS NULL OR a.desde <= u.dia)
                              AND (a.ate IS NULL OR a.ate >= u.dia) AND NOT (a.pessoa_id = ANY (v_pessoas))
                           UNION ALL
                           SELECT 3, jsonb_build_object('papel', 'Contacto do edifício',
                                                        'nome', coalesce(nullif(btrim(e.contacto_nome), ''), nullif(btrim(e.admin_nome), '')),
                                                        'telefone', nullif(btrim(e.telefone), ''))
                            WHERE e.id IS NOT NULL AND (nullif(btrim(e.telefone), '') IS NOT NULL OR nullif(btrim(e.contacto_nome), '') IS NOT NULL
                                                        OR nullif(btrim(e.admin_nome), '') IS NOT NULL)) c),
           'ocorrencia', CASE WHEN o.id IS NOT NULL THEN jsonb_build_object(
                           'numero', o.numero, 'estado', o.estado, 'prioridade', o.prioridade, 'tipo', o.tipo,
                           'sla_limite', CASE WHEN o.sla_horas IS NOT NULL THEN o.criada_em + make_interval(hours => o.sla_horas) END,
                           'descricao', o.descricao) END,
           'equipamento', CASE WHEN q.id IS NOT NULL THEN jsonb_build_object('nome', q.nome, 'tipo', q.tipo, 'marca', q.marca) END)
           ORDER BY u.dia, u.feito, NOT u.corr, coalesce(u.hora_inicio, '99'), u.atraso DESC,
                    array_position(ARRAY['turno', 'ocorrencia', 'limpeza', 'revisao', 'inspecao'], u.tipo), u.ref_id), '[]'::jsonb)
    INTO v_all
    FROM u
    LEFT JOIN public.bmg_edificios e ON e.id = u.edificio_id
    LEFT JOIN public.bmg_limpeza_tarefas lt ON u.tipo = 'limpeza' AND lt.id = u.ref_id
    LEFT JOIN public.bmg_inspecoes i ON u.tipo = 'inspecao' AND i.id = u.ref_id
    LEFT JOIN public.bmg_ocorrencias o ON u.tipo = 'ocorrencia' AND o.id = u.ref_id
    LEFT JOIN public.bmg_equipamentos q ON q.id = CASE u.tipo WHEN 'revisao' THEN u.ref_id WHEN 'inspecao' THEN i.equipamento_id
                                                              WHEN 'ocorrencia' THEN o.equipamento_id END
    LEFT JOIN public.bmg_espacos es ON es.id = CASE u.tipo WHEN 'limpeza' THEN lt.espaco_id WHEN 'ocorrencia' THEN o.espaco_id
                                                           WHEN 'turno' THEN NULL ELSE q.espaco_id END;

  SELECT coalesce(jsonb_agg(t - 'dia'), '[]'::jsonb) INTO v_t FROM jsonb_array_elements(v_all) t WHERE (t ->> 'dia')::date = v_dia;
  SELECT jsonb_agg(jsonb_build_object('dia', d::date, 'n', (SELECT count(*) FROM jsonb_array_elements(v_all) t WHERE (t ->> 'dia')::date = d::date))
                   ORDER BY d)
    INTO v_s FROM generate_series(v_dia, v_fim, interval '1 day') d;

  SELECT jsonb_build_object('pessoa_id', p.id, 'nome', public.bmg_pessoa_nome(p.id), 'primeiro_nome', p.primeiro_nome, 'cargo', p.cargo,
                            'empresa', public.bmg_nome_curto(p.organization_id), 'organization_id', p.organization_id)
    INTO v_pessoa FROM public.pessoas p WHERE p.id = v_p;

  v_perm := jsonb_build_object(
    'limpeza_registar',     EXISTS (SELECT 1 FROM unnest(v_porgs) g WHERE public.bmg_pode('bmg.limpeza.registar', g) OR public.bmg_pode('bmg.limpeza.editar', g)),
    'manutencao_registar',  EXISTS (SELECT 1 FROM unnest(v_porgs) g WHERE public.bmg_pode('bmg.manutencao.registar', g) OR public.bmg_pode('bmg.manutencao.editar', g)),
    'ocorrencias_executar', EXISTS (SELECT 1 FROM unnest(v_porgs) g WHERE public.bmg_pode('bmg.ocorrencias.executar', g) OR public.bmg_pode('bmg.ocorrencias.editar', g)),
    'concierge_registar',   EXISTS (SELECT 1 FROM unnest(v_porgs) g WHERE public.bmg_pode('bmg.concierge.registar', g) OR public.bmg_pode('bmg.concierge.editar', g)));

  RETURN jsonb_build_object('dia', v_dia, 'hoje', v_hoje, 'pessoa', v_pessoa, 'tarefas', v_t, 'semana', v_s, 'permissoes', v_perm);
END;
$function$;

-- ==============================================================================
-- 9. Storage: quem valida lê as fotografias dos registos (CREATE OR REPLACE da VIVA guardada por md5)
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.bmg_at_fotos_pode_ler(p_nome text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  SELECT CASE WHEN coalesce(p_nome ~ '^area-tecnico/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$', false)
              THEN split_part(p_nome, '/', 3)::uuid IN (SELECT public.bmg_pessoas_da_sessao())
                   -- quem lê o registo (a mesma regra das políticas de leitura das tabelas) lê as fotografias
                   OR EXISTS (SELECT 1 FROM public.bmg_manutencao_registos r
                               WHERE r.fotos ? p_nome
                                 AND (r.organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.manutencao.ver'))
                                      OR r.edificio_id IN (SELECT public.bmg_edificios_dono_perm('bmg.edificios.ver'))
                                      -- 20270166900000: quem valida (empresa da linha ou dona)
                                      OR r.organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.tarefas.validar'))
                                      OR r.edificio_id IN (SELECT public.bmg_edificios_dono_perm('bmg.tarefas.validar'))))
                   OR EXISTS (SELECT 1 FROM public.bmg_limpeza_registos r
                               WHERE r.fotos ? p_nome
                                 AND (r.organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.limpeza.ver'))
                                      OR r.edificio_id IN (SELECT public.bmg_edificios_dono_perm('bmg.limpeza.ver'))
                                      OR r.organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.tarefas.validar'))
                                      OR r.edificio_id IN (SELECT public.bmg_edificios_dono_perm('bmg.tarefas.validar'))))
              ELSE false END
$function$;

-- ==============================================================================
-- 10. Substituições textuais nas definições VIVAS (md5 guardado acima; cada texto tem de aparecer exatamente 1 vez)
-- ==============================================================================
DO $subst$
DECLARE
  r record; d text; n int;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      -- Agenda: + validacao ('correcao' quando a linha está a corrigir)
      (1, 'public.bmg_ler_agenda(uuid, date)',
       $v$'ajustado', b.ajustado, 'pode_dia', z.pode AND b.tipo <> 'ocorrencia', 'pode_pessoa', z.pode)$v$,
       $v$'ajustado', b.ajustado, 'pode_dia', z.pode AND b.tipo <> 'ocorrencia', 'pode_pessoa', z.pode, 'validacao', public.bmg_val_bloco(b.tipo, b.ref_id))$v$),
      -- Portal do cliente: concluída e ainda não validada (ou devolvida para correção) = «Em verificação»
      (2, 'public.bmg_portal_ler(uuid)',
       $v$'criada_em', o.criada_em, 'resolvida_em', o.resolvida_em, 'origem_portal'$v$,
       $v$'criada_em', o.criada_em, 'resolvida_em', CASE WHEN o.validacao IN ('por_validar', 'correcao') THEN NULL ELSE o.resolvida_em END, 'origem_portal'$v$),
      (3, 'public.bmg_portal_ler(uuid)',
       $v$'estado', o.estado, 'estado_cliente', CASE o.estado WHEN 'aberta' THEN 'Recebida' WHEN 'em_curso' THEN 'Em tratamento' ELSE 'Resolvida' END,$v$,
       $v$'estado', CASE WHEN o.validacao IN ('por_validar', 'correcao') THEN 'em_verificacao' ELSE o.estado END, 'estado_cliente', CASE WHEN o.validacao IN ('por_validar', 'correcao') THEN 'Em verificação' WHEN o.estado = 'aberta' THEN 'Recebida' WHEN o.estado = 'em_curso' THEN 'Em tratamento' ELSE 'Resolvida' END,$v$),
      (4, 'public.bmg_portal_ler(uuid)',
       $v$CASE WHEN o.sla_horas IS NULL OR o.estado = 'resolvida' THEN NULL$v$,
       $v$CASE WHEN o.sla_horas IS NULL OR o.estado = 'resolvida' OR o.validacao IS NOT NULL THEN NULL$v$),
      (5, 'public.bmg_portal_ler(uuid)',
       $v$ORDER BY (o.estado = 'resolvida'), o.criada_em DESC)$v$,
       $v$ORDER BY (o.estado = 'resolvida' AND o.validacao IS DISTINCT FROM 'por_validar'), o.criada_em DESC)$v$),
      (6, 'public.bmg_portal_ler(uuid)',
       $v$WHERE o.edificio_id = e.id AND o.estado <> 'resolvida'),$v$,
       $v$WHERE o.edificio_id = e.id AND (o.estado <> 'resolvida' OR o.validacao = 'por_validar')),$v$),
      -- leituras internas das ocorrências (lista, ficha, detalhe): + validacao
      (7, 'public.bmg_oc_json(uuid, uuid[], uuid[], uuid[])',
       $v$'fotos_n', (SELECT count(*) FROM public.bmg_ocorrencia_fotos fo WHERE fo.ocorrencia_id = o.id))$v$,
       $v$'fotos_n', (SELECT count(*) FROM public.bmg_ocorrencia_fotos fo WHERE fo.ocorrencia_id = o.id),
    'validacao', o.validacao, 'validado_por_nome', o.validado_por_nome, 'validado_em', o.validado_em, 'motivo_correcao', o.motivo_correcao)$v$),
      -- ficha: último registo das revisões e inspeções
      (8, 'public.bmg_ler_edificio(uuid)',
       $v$'notas', q.notas, 'pode_editar', q.organization_id = ANY (v_man_ed)) ORDER BY q.nome)$v$,
       $v$'notas', q.notas, 'pode_editar', q.organization_id = ANY (v_man_ed), 'ultimo_registo', public.bmg_val_ultimo_registo('equipamento', q.id)) ORDER BY q.nome)$v$),
      (9, 'public.bmg_ler_edificio(uuid)',
       $v$'notas', i.notas, 'pode_editar', i.organization_id = ANY (v_man_ed)) ORDER BY i.validade NULLS LAST, i.tipo)$v$,
       $v$'notas', i.notas, 'pode_editar', i.organization_id = ANY (v_man_ed), 'ultimo_registo', public.bmg_val_ultimo_registo('inspecao', i.id)) ORDER BY i.validade NULLS LAST, i.tipo)$v$),
      -- limpeza: último registo nas tarefas; validação nos registos recentes
      (10, 'public.bmg_ler_limpeza(uuid, integer)',
       $v$'pode_editar', t.organization_id = ANY (v_editar), 'pode_registar', t.organization_id = ANY (v_registar))$v$,
       $v$'pode_editar', t.organization_id = ANY (v_editar), 'pode_registar', t.organization_id = ANY (v_registar), 'ultimo_registo', public.bmg_val_ultimo_registo('limpeza', t.id))$v$),
      (11, 'public.bmg_ler_limpeza(uuid, integer)',
       $v$'anulado', r.anulado_em IS NOT NULL, 'anulado_motivo', r.anulado_motivo,$v$,
       $v$'anulado', r.anulado_em IS NOT NULL, 'anulado_motivo', r.anulado_motivo, 'validacao', r.validacao, 'motivo_correcao', r.motivo_correcao, 'validado_por_nome', r.validado_por_nome, 'validado_em', r.validado_em, 'fotos_n', jsonb_array_length(r.fotos),$v$),
      -- storage das fotografias das ocorrências: + quem valida, só ocorrências já concluídas pelo técnico
      (12, 'public.bmg_oc_fotos_pode_ler(text)',
       $v$OR o.organization_id IN (SELECT public.bmg_orgs_executar())))$v$,
       $v$OR o.organization_id IN (SELECT public.bmg_orgs_executar())
                                   OR (o.validacao IS NOT NULL AND (o.organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.tarefas.validar'))
                                                                    OR o.edificio_id IN (SELECT public.bmg_edificios_dono_perm('bmg.tarefas.validar'))))))$v$)
    ) AS x(ord, sig, velho, novo) ORDER BY ord LOOP
    d := pg_get_functiondef(r.sig::regprocedure);
    n := (length(d) - length(replace(d, r.velho, ''))) / length(r.velho);
    IF n <> 1 THEN RAISE EXCEPTION 'S1: % (%) — o texto a substituir aparece % vezes (esperado 1).', r.sig, r.ord, n; END IF;
    EXECUTE replace(d, r.velho, r.novo);
  END LOOP;
END;
$subst$;

-- ==============================================================================
-- 11. Privilégios
-- ==============================================================================
DO $privs$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT p.oid::regprocedure AS f, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public'
              AND (p.proname LIKE 'bmg\_val\_%' OR p.proname IN ('bmg_ler_por_validar', 'bmg_validar_tarefa', 'bmg_validar_tarefas',
                   'bmg_pedir_correcao', 'bmg_contar_por_validar', 'bmg_ler_historico_registos')) LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.f);
    IF r.proname NOT LIKE 'bmg\_val\_%' THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.f);
    END IF;
  END LOOP;
END;
$privs$;

-- ==============================================================================
-- 12. pg_cron: alerta das 48 h
-- ==============================================================================
SELECT cron.schedule('bmg-validacao-48h', '10 * * * *', 'SELECT public.bmg_val_avisar_atrasos()');

-- avisos das tarefas que ficaram por validar no histórico (as de 18/12 dos técnicos de teste)
DO $avisos$
DECLARE r record;
BEGIN
  FOR r IN SELECT b.tipo, b.id FROM public.bmg_val_base(NULL) b WHERE b.cat = 'por_validar' LOOP
    PERFORM public.bmg_val_avisar(r.tipo, r.id, 'bmg_validar_tarefa');
  END LOOP;
END;
$avisos$;

-- ==============================================================================
-- 13. Verificação
-- ==============================================================================
DO $verif$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public'
                AND (p.proname LIKE 'bmg\_val\_%' OR p.proname IN ('bmg_ler_por_validar', 'bmg_validar_tarefa', 'bmg_validar_tarefas',
                     'bmg_pedir_correcao', 'bmg_contar_por_validar', 'bmg_ler_historico_registos', 'bmg_ler_meu_dia', 'bmg_ler_agenda',
                     'bmg_portal_ler', 'bmg_oc_json', 'bmg_ler_edificio', 'bmg_ler_limpeza', 'bmg_at_fotos_pode_ler', 'bmg_oc_fotos_pode_ler'))
                AND (NOT p.prosecdef OR p.proconfig IS NULL OR NOT ('search_path=""' = ANY (p.proconfig)))) THEN
    RAISE EXCEPTION 'V1: função sem SECURITY DEFINER / search_path vazio.';
  END IF;
  IF has_function_privilege('authenticated', 'public.bmg_val_base(uuid)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_val_avisar(text, uuid, text)', 'EXECUTE')
     OR has_function_privilege('authenticated', 'public.bmg_val_avisar_atrasos()', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_ler_por_validar(uuid, text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_ler_por_validar(uuid, text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_validar_tarefa(text, uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_validar_tarefas(jsonb)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_pedir_correcao(text, uuid, text)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_contar_por_validar(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_ler_historico_registos(text, uuid, integer)', 'EXECUTE')
     -- as substituídas continuam como estavam
     OR NOT has_function_privilege('authenticated', 'public.bmg_ler_meu_dia(date)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_ler_agenda(uuid, date)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_portal_ler(uuid)', 'EXECUTE')
     OR NOT has_function_privilege('authenticated', 'public.bmg_at_fotos_pode_ler(text)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_ler_meu_dia(date)', 'EXECUTE') THEN
    RAISE EXCEPTION 'V2: privilégios das funções errados.';
  END IF;
  IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
       WHERE n.nspname = 'public' AND p.proname IN ('bmg_ler_meu_dia', 'bmg_ler_agenda', 'bmg_portal_ler', 'bmg_oc_json', 'bmg_ler_edificio',
                                                    'bmg_ler_limpeza', 'bmg_at_fotos_pode_ler', 'bmg_oc_fotos_pode_ler')) <> 8 THEN
    RAISE EXCEPTION 'V3: overloads inesperados.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = 'public.bmg_ler_agenda(uuid, date)'::regprocedure AND prosrc LIKE '%bmg_val_bloco%')
     OR NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = 'public.bmg_portal_ler(uuid)'::regprocedure AND prosrc LIKE '%em_verificacao%')
     OR NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = 'public.bmg_oc_json(uuid, uuid[], uuid[], uuid[])'::regprocedure AND prosrc LIKE '%o.validacao%')
     OR NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = 'public.bmg_ler_edificio(uuid)'::regprocedure AND prosrc LIKE '%ultimo_registo%')
     OR NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = 'public.bmg_ler_limpeza(uuid, integer)'::regprocedure AND prosrc LIKE '%r.motivo_correcao%')
     OR NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = 'public.bmg_oc_fotos_pode_ler(text)'::regprocedure AND prosrc LIKE '%bmg.tarefas.validar%') THEN
    RAISE EXCEPTION 'V4: as substituições não ficaram.';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_ocorrencias WHERE estado = 'resolvida' AND validacao IS NULL)
     OR EXISTS (SELECT 1 FROM public.bmg_ocorrencias WHERE estado <> 'resolvida' AND validacao IS NOT NULL) THEN
    RAISE EXCEPTION 'V5: histórico das ocorrências inconsistente.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'bmg-validacao-48h') THEN
    RAISE EXCEPTION 'V6: falta o job bmg-validacao-48h.';
  END IF;
END;
$verif$;

COMMIT;
