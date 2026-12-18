-- ==============================================================================
-- 20270166600000 — BMG-Services: turnos vagos (turno da portaria sem pessoa, atribuído depois em Equipas ou na Agenda)
-- ==============================================================================
-- Aprovada pelo utilizador (18/12/2026) para a base de RH.
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção, a seguir a 20270166500000.
--
-- Estado encontrado (18/12): bmg_concierge_turnos.pessoa_id JÁ é anulável (sem NOT NULL; FK composta (pessoa_id, organization_id)
-- só verifica quando há pessoa; índice parcial WHERE pessoa_id IS NOT NULL; gatilhos não dependem da pessoa; a RLS
-- bmg_concierge_turnos_ler é por empresa/edifício, não pela pessoa) e bmg_guardar_turno JÁ aceita pessoa vazia (só valida
-- pessoa ativa / BMG064 quando há pessoa). Já havia 6 turnos sem pessoa. Nada disto muda aqui (guardado pelo md5).
--
-- O que faz:
--  1. bmg_agenda_ajustes ganha `vagar boolean NOT NULL DEFAULT false` (precisa: nova_pessoa_id vazio = «a pessoa do plano»,
--     não dá para dizer «nesse dia fica vago»). Só turnos e sem nova pessoa (CHECK).
--  2. bmg_agenda_blocos (interna): DROP + CREATE com p_vagos boolean DEFAULT false no fim. Com p_vagos devolve também os
--     blocos de turnos vagos (pessoa_id NULL) — do plano sem pessoa ou de um ajuste «vagar» — de TODAS as empresas (quem chama
--     filtra). Sem p_vagos (bmg_ler_equipas, BMG064 em bmg_mover_bloco) igual a antes, mas um ajuste «vagar» tira o bloco à
--     pessoa do plano nesse dia.
--  3. bmg_ler_agenda (mesma assinatura): fora de so_proprio junta os blocos de turnos vagos que a sessão pode ler pela regra
--     da tabela dos turnos (bmg.concierge.ver na empresa da linha ou na dona do edifício), com o módulo ativo na empresa da
--     linha e, com p_org, só os dessa empresa (linha ou dona). pessoa_id = null; não contam na carga. Campo novo de topo vagos_n.
--  4. bmg_mover_bloco: DROP + CREATE com p_vagar boolean DEFAULT false no fim. Turno vago + p_nova_pessoa = atribuir (dia ou série);
--     p_vagar = deixar o turno vago (série: pessoa do plano vazia; dia: ajuste com vagar). p_vagar só em turnos e sem p_nova_pessoa.
--  5. bmg_ler_servicos / bmg_atribuir_servico (CREATE OR REPLACE): o turno aceita pessoa vazia (= vago; BMG140 deixa de existir)
--     e pode_desatribuir dos turnos passa a ser como os outros.
--  6. bmg_ler_equipas: sem alterações (chama bmg_agenda_blocos sem p_vagos; a lista de edifícios só lê turnos com pessoa).
--
-- Reversão:
--   DROP FUNCTION public.bmg_mover_bloco(text, uuid, date, date, uuid, text, time, time, boolean);
--   DROP FUNCTION public.bmg_agenda_blocos(date, uuid[], boolean);
--   recriar bmg_agenda_blocos, bmg_ler_agenda e bmg_mover_bloco com o texto de 20270166400000 (secções 2-5) e
--   bmg_ler_servicos/bmg_atribuir_servico com o de 20270166500000;
--   DELETE FROM public.bmg_agenda_ajustes WHERE vagar; ALTER TABLE public.bmg_agenda_ajustes DROP COLUMN vagar;
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regprocedure('public.bmg_ler_servicos(uuid)') IS NULL THEN
    RAISE EXCEPTION 'G1: falta 20270166500000.';
  END IF;
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'bmg_agenda_ajustes' AND column_name = 'vagar') THEN
    RAISE EXCEPTION 'G2: bmg_agenda_ajustes.vagar já existe.';
  END IF;
  IF (SELECT attnotnull FROM pg_attribute WHERE attrelid = 'public.bmg_concierge_turnos'::regclass AND attname = 'pessoa_id') THEN
    RAISE EXCEPTION 'G3: bmg_concierge_turnos.pessoa_id voltou a ser NOT NULL — rever.';
  END IF;
  -- definições vivas lidas a 18/12 (se outra sessão as mudou, rever antes de substituir)
  IF md5(pg_get_functiondef('public.bmg_agenda_blocos(date, uuid[])'::regprocedure)) <> 'ddab2e6cb9564b9f93aa9e91ba541baa'
     OR md5(pg_get_functiondef('public.bmg_ler_agenda(uuid, date)'::regprocedure)) <> 'e637fbd829744f5dd58c76be498fde07'
     OR md5(pg_get_functiondef('public.bmg_mover_bloco(text, uuid, date, date, uuid, text, time, time)'::regprocedure)) <> 'a7ce8900343059b8b6c9d445c28755f0'
     OR md5(pg_get_functiondef('public.bmg_guardar_turno(jsonb)'::regprocedure)) <> 'aa0a0b3ed5caa94a586434045e0bc5f9'
     OR md5(pg_get_functiondef('public.bmg_ler_servicos(uuid)'::regprocedure)) <> '6c1a743234ff65e2d3b39da6e68246dd'
     OR md5(pg_get_functiondef('public.bmg_atribuir_servico(text, uuid, uuid)'::regprocedure)) <> 'f3427f9e40a18cc596ac60bec53aa98c' THEN
    RAISE EXCEPTION 'G3: uma das funções a substituir (ou bmg_guardar_turno) mudou desde 18/12 — rever.';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. Ajuste de um dia: «vagar»
-- ==============================================================================
ALTER TABLE public.bmg_agenda_ajustes ADD COLUMN vagar boolean NOT NULL DEFAULT false;
ALTER TABLE public.bmg_agenda_ajustes
  ADD CONSTRAINT bmg_agenda_ajustes_vagar CHECK (NOT vagar OR (tipo = 'turno' AND nova_pessoa_id IS NULL));
COMMENT ON COLUMN public.bmg_agenda_ajustes.vagar IS 'Só turno: nesse dia o turno fica vago (sem pessoa). nova_pessoa_id vazio sem vagar = a pessoa do plano.';

-- ==============================================================================
-- 2. bmg_agenda_blocos (interna) — + p_vagos
-- ==============================================================================
DROP FUNCTION public.bmg_agenda_blocos(date, uuid[]);

-- Blocos da Agenda das pessoas p_pessoas na semana que começa a p_ini (segunda). «Em atraso» passa para hoje (se hoje cair
-- na semana). Turnos e limpezas: aplica bmg_agenda_ajustes. p_vagos = juntar os turnos vagos (pessoa_id NULL) de todas as
-- empresas — quem chama filtra pela leitura.
CREATE FUNCTION public.bmg_agenda_blocos(p_ini date, p_pessoas uuid[], p_vagos boolean DEFAULT false)
RETURNS TABLE (pessoa_id uuid, dia date, tipo text, ref_id uuid, edificio_id uuid, titulo text, detalhe text, atraso boolean,
               ordem text, hora_inicio text, hora_fim text, dia_original date, serie boolean, ajustado boolean,
               organization_id uuid, dona_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  WITH s AS (SELECT p_ini AS ini, p_ini + 6 AS fim, public.bmg_hoje() AS hj,
                    public.bmg_hoje() BETWEEN p_ini AND p_ini + 6 AS tem_hoje),
  -- ajustes de um dia que tocam a semana (pelo dia do plano ou pelo dia para onde foram)
  aj AS (SELECT a.id, a.tipo, a.ref_id, a.dia_original, a.novo_dia, a.nova_pessoa_id, a.nova_hora_inicio, a.nova_hora_fim, a.cancelado, a.vagar
           FROM s, public.bmg_agenda_ajustes a
          WHERE a.dia_original BETWEEN s.ini AND s.fim OR a.novo_dia BETWEEN s.ini AND s.fim),
  -- turnos da portaria: os das pessoas pedidas e os que um ajuste passa para uma delas;
  -- com p_vagos também os vagos (plano sem pessoa) e os que um ajuste deixa vagos num dia
  tc AS (SELECT t.id, t.organization_id, t.edificio_id, t.pessoa_id, t.dia_semana, t.hora_inicio, t.hora_fim, t.valido_de, t.valido_ate
           FROM public.bmg_concierge_turnos t
          WHERE t.pessoa_id = ANY (p_pessoas)
             OR t.id IN (SELECT aj.ref_id FROM aj WHERE aj.tipo = 'turno' AND aj.nova_pessoa_id = ANY (p_pessoas))
             OR (p_vagos AND (t.pessoa_id IS NULL OR t.id IN (SELECT aj.ref_id FROM aj WHERE aj.tipo = 'turno' AND aj.vagar)))),
  ti AS (SELECT tc.id, tc.organization_id, tc.edificio_id, tc.pessoa_id, tc.hora_inicio, tc.hora_fim, d::date AS dia_orig
           FROM s, tc
           CROSS JOIN LATERAL generate_series(s.ini, s.fim, interval '1 day') d
          WHERE extract(isodow FROM d) = tc.dia_semana
            AND (tc.valido_de IS NULL OR tc.valido_de <= d::date) AND (tc.valido_ate IS NULL OR tc.valido_ate >= d::date)
         UNION ALL
         -- dia do plano fora da semana, mas o ajuste trá-lo para dentro
         SELECT tc.id, tc.organization_id, tc.edificio_id, tc.pessoa_id, tc.hora_inicio, tc.hora_fim, aj.dia_original
           FROM s, tc JOIN aj ON aj.tipo = 'turno' AND aj.ref_id = tc.id
          WHERE aj.dia_original NOT BETWEEN s.ini AND s.fim AND extract(isodow FROM aj.dia_original) = tc.dia_semana
            AND (tc.valido_de IS NULL OR tc.valido_de <= aj.dia_original) AND (tc.valido_ate IS NULL OR tc.valido_ate >= aj.dia_original)),
  te AS (SELECT ti.id, ti.organization_id, ti.edificio_id, ti.dia_orig,
                CASE WHEN coalesce(aj.vagar, false) THEN NULL ELSE coalesce(aj.nova_pessoa_id, ti.pessoa_id) END AS pessoa_ef,
                coalesce(aj.novo_dia, ti.dia_orig) AS dia_ef,
                coalesce(aj.nova_hora_inicio, ti.hora_inicio) AS hi, coalesce(aj.nova_hora_fim, ti.hora_fim) AS hf,
                aj.id IS NOT NULL AS ajustado, coalesce(aj.cancelado, false) AS cancelado
           FROM ti LEFT JOIN aj ON aj.tipo = 'turno' AND aj.ref_id = ti.id AND aj.dia_original = ti.dia_orig),
  -- limpeza: em atraso → hoje; depois base + k × frequência
  lc AS (SELECT lt.id, lt.organization_id, lt.edificio_id, lt.tarefa, lt.frequencia_dias, lt.responsavel_pessoa_id,
                (coalesce(lt.ultima_em + lt.frequencia_dias, s.hj) < s.hj) AS atr,
                CASE WHEN coalesce(lt.ultima_em + lt.frequencia_dias, s.hj) < s.hj THEN s.hj
                     ELSE coalesce(lt.ultima_em + lt.frequencia_dias, s.hj) END AS base, s.ini, s.fim
           FROM s, public.bmg_limpeza_tarefas lt
          WHERE lt.ativa AND (lt.responsavel_pessoa_id = ANY (p_pessoas)
                OR lt.id IN (SELECT aj.ref_id FROM aj WHERE aj.tipo = 'limpeza' AND aj.nova_pessoa_id = ANY (p_pessoas)))),
  li AS (SELECT lc.id, lc.organization_id, lc.edificio_id, lc.tarefa, lc.responsavel_pessoa_id, lc.atr, lc.base,
                lc.base + k * lc.frequencia_dias AS dia_orig
           FROM lc CROSS JOIN LATERAL generate_series(0, greatest(-1, (lc.fim - lc.base) / lc.frequencia_dias)) k
          WHERE lc.base + k * lc.frequencia_dias BETWEEN lc.ini AND lc.fim
         UNION ALL
         SELECT lc.id, lc.organization_id, lc.edificio_id, lc.tarefa, lc.responsavel_pessoa_id, lc.atr, lc.base, aj.dia_original
           FROM lc JOIN aj ON aj.tipo = 'limpeza' AND aj.ref_id = lc.id
          WHERE aj.dia_original NOT BETWEEN lc.ini AND lc.fim AND aj.dia_original >= lc.base
            AND (aj.dia_original - lc.base) % lc.frequencia_dias = 0),
  le AS (SELECT li.*, coalesce(aj.nova_pessoa_id, li.responsavel_pessoa_id) AS pessoa_ef, coalesce(aj.novo_dia, li.dia_orig) AS dia_ef,
                aj.id IS NOT NULL AS ajustado, coalesce(aj.cancelado, false) AS cancelado
           FROM li LEFT JOIN aj ON aj.tipo = 'limpeza' AND aj.ref_id = li.id AND aj.dia_original = li.dia_orig)
  SELECT u.pessoa_id, u.dia, u.tipo, u.ref_id, u.edificio_id, u.titulo, u.detalhe, u.atraso, u.ordem, u.hora_inicio, u.hora_fim,
         u.dia_original, u.serie, u.ajustado, u.organization_id, e.organization_id
    FROM (
  -- turnos da portaria
  SELECT te.pessoa_ef AS pessoa_id, te.dia_ef AS dia, 'turno'::text AS tipo, te.id AS ref_id, te.edificio_id,
         to_char(te.hi, 'HH24:MI') || '–' || to_char(te.hf, 'HH24:MI') || ' · Portaria' AS titulo, NULL::text AS detalhe, false AS atraso,
         '00' || to_char(te.hi, 'HH24MI') AS ordem, to_char(te.hi, 'HH24:MI') AS hora_inicio, to_char(te.hf, 'HH24:MI') AS hora_fim,
         te.dia_orig AS dia_original, true AS serie, te.ajustado, te.organization_id
    FROM s, te
   WHERE NOT te.cancelado AND (te.pessoa_ef = ANY (p_pessoas) OR (p_vagos AND te.pessoa_ef IS NULL)) AND te.dia_ef BETWEEN s.ini AND s.fim
  UNION ALL
  -- limpeza
  SELECT le.pessoa_ef, le.dia_ef, 'limpeza', le.id, le.edificio_id, le.tarefa,
         CASE WHEN le.dia_orig = le.base AND le.atr THEN 'em atraso' END, le.dia_orig = le.base AND le.atr, '07',
         NULL, NULL, le.dia_orig, true, le.ajustado, le.organization_id
    FROM s, le
   WHERE NOT le.cancelado AND le.pessoa_ef = ANY (p_pessoas) AND le.dia_ef BETWEEN s.ini AND s.fim
  UNION ALL
  -- revisões de equipamentos (técnico)
  SELECT q.tecnico_pessoa_id, x.d, 'revisao', q.id, q.edificio_id, 'Revisão · ' || q.nome, NULL, q.proxima_revisao < s.hj, '09',
         NULL, NULL, x.d, false, false, q.organization_id
    FROM s, public.bmg_equipamentos q
    CROSS JOIN LATERAL (SELECT CASE WHEN q.proxima_revisao < s.hj AND s.tem_hoje THEN s.hj ELSE q.proxima_revisao END AS d) x
   WHERE q.tecnico_pessoa_id = ANY (p_pessoas) AND q.proxima_revisao IS NOT NULL AND q.estado <> 'fora_servico'
     AND x.d BETWEEN s.ini AND s.fim
  UNION ALL
  -- inspeções (técnico)
  SELECT i.tecnico_pessoa_id, x.d, 'inspecao', i.id, i.edificio_id, 'Inspeção · ' || replace(i.tipo, '_', ' '), i.entidade_inspetora,
         i.validade < s.hj, '10', NULL, NULL, x.d, false, false, i.organization_id
    FROM s, public.bmg_inspecoes i
    CROSS JOIN LATERAL (SELECT CASE WHEN i.validade < s.hj AND s.tem_hoje THEN s.hj ELSE i.validade END AS d) x
   WHERE i.tecnico_pessoa_id = ANY (p_pessoas) AND i.validade IS NOT NULL
     AND x.d BETWEEN s.ini AND s.fim
  UNION ALL
  -- ocorrências abertas (responsável), no dia em que foram criadas; anteriores à semana → hoje
  SELECT o.responsavel_pessoa_id, x.d, 'ocorrencia', o.id, o.edificio_id, o.numero || ' · ' || o.titulo, 'ocorrência',
         o.sla_horas IS NOT NULL AND o.criada_em + make_interval(hours => o.sla_horas) < now(), '08',
         NULL, NULL, x.d, false, false, o.organization_id
    FROM s, public.bmg_ocorrencias o
    CROSS JOIN LATERAL (SELECT CASE WHEN (o.criada_em AT TIME ZONE 'Europe/Lisbon')::date < s.ini AND s.tem_hoje THEN s.hj
                                    ELSE (o.criada_em AT TIME ZONE 'Europe/Lisbon')::date END AS d) x
   WHERE o.responsavel_pessoa_id = ANY (p_pessoas) AND o.estado <> 'resolvida' AND x.d BETWEEN s.ini AND s.fim
  UNION ALL
  -- backlog FM (responsável ou, sem ele, o gestor do edifício)
  SELECT coalesce(b.responsavel_pessoa_id, e.gestor_pessoa_id), x.d, 'backlog', b.id, b.edificio_id, b.intervencao, 'backlog FM',
         b.data_prevista < s.hj, '05', NULL, NULL, x.d, false, false, b.organization_id
    FROM s, public.bmg_fm_backlog b JOIN public.bmg_edificios e ON e.id = b.edificio_id
    CROSS JOIN LATERAL (SELECT CASE WHEN b.data_prevista < s.hj AND s.tem_hoje THEN s.hj ELSE b.data_prevista END AS d) x
   WHERE coalesce(b.responsavel_pessoa_id, e.gestor_pessoa_id) = ANY (p_pessoas) AND b.estado <> 'concluida' AND b.data_prevista IS NOT NULL
     AND x.d BETWEEN s.ini AND s.fim
  UNION ALL
  -- prazos FM sem decisão (gestor do edifício), no termo
  SELECT e.gestor_pessoa_id, z.termo, 'prazo_fm', z.id, z.edificio_id, 'Termo · ' || z.descricao, z.entidade, z.termo < s.hj, '04',
         NULL, NULL, z.termo, false, false, z.organization_id
    FROM s, public.bmg_fm_prazos z JOIN public.bmg_edificios e ON e.id = z.edificio_id
   WHERE e.gestor_pessoa_id = ANY (p_pessoas) AND z.decisao IS NULL AND z.termo BETWEEN s.ini AND s.fim
  UNION ALL
  -- prazo de denúncia dos contratos em vigor (gestor do edifício)
  SELECT e.gestor_pessoa_id, c.denuncia_ate, 'contrato', c.id, c.edificio_id,
         'Prazo de denúncia · ' || coalesce(public.bmg_nome_curto(c.organization_id), ''), c.numero, c.denuncia_ate < s.hj, '04',
         NULL, NULL, c.denuncia_ate, false, false, c.organization_id
    FROM s, public.bmg_contratos c JOIN public.bmg_edificios e ON e.id = c.edificio_id
   WHERE e.gestor_pessoa_id = ANY (p_pessoas) AND c.estado = 'ativo' AND c.denuncia_ate BETWEEN s.ini AND s.fim
    ) u
    LEFT JOIN public.bmg_edificios e ON e.id = u.edificio_id
$function$;

-- ==============================================================================
-- 3. bmg_ler_agenda — + turnos vagos e vagos_n
-- ==============================================================================
-- Agenda da semana. p_org = empresa (vazio = todas onde tem bmg.equipas.ver); p_inicio = qualquer dia da semana (vazio = hoje).
-- Sem bmg.equipas.ver: só a própria pessoa (sem turnos vagos). Turnos vagos: pessoa_id null, regra de leitura dos turnos.
CREATE OR REPLACE FUNCTION public.bmg_ler_agenda(p_org uuid DEFAULT NULL, p_inicio date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_ini date := coalesce(p_inicio, public.bmg_hoje());
  v_orgs uuid[]; v_pessoas uuid[]; v_proprias uuid[]; v_so_proprio boolean := false;
  v_p jsonb; v_b jsonb;
  v_e_conc uuid[]; v_e_limp uuid[]; v_e_man uuid[]; v_e_fm uuid[]; v_e_oc uuid[];
  v_r_conc uuid[]; v_r_conc_ed uuid[]; v_vagos int;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  v_ini := v_ini - (extract(isodow FROM v_ini)::int - 1);
  v_orgs := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.equipas.ver') o
                   WHERE public.org_modulo_ativo(o, 'bmg_edificios') AND (p_org IS NULL OR o = p_org));
  v_proprias := ARRAY(SELECT pc.pessoa_id FROM public.pessoas_contas pc JOIN public.anew_users u ON u.id = pc.anew_user_id
                       WHERE u.auth_user_id = auth.uid() AND u.deleted_at IS NULL AND pc.revogada_em IS NULL
                         AND (p_org IS NULL OR pc.organization_id = p_org)
                         AND public.org_modulo_ativo(pc.organization_id, 'bmg_edificios')
                         AND public.bmg_pode('bmg.edificios.ver', pc.organization_id));
  IF cardinality(v_orgs) = 0 THEN
    IF cardinality(v_proprias) = 0 THEN
      RAISE EXCEPTION 'BMG002: Sem permissão para ver a agenda desta empresa.' USING ERRCODE = '42501';
    END IF;
    v_so_proprio := true;
    v_pessoas := v_proprias;
  ELSE
    v_pessoas := ARRAY(SELECT p.id FROM public.pessoas p
                        WHERE p.organization_id = ANY (v_orgs) AND p.deleted_at IS NULL AND p.estado_registo = 'activo'
                          AND (p.data_saida IS NULL OR p.data_saida >= v_ini)) || v_proprias;
  END IF;

  -- empresas (com o módulo ativo) onde a sessão pode gravar cada tipo de bloco
  v_e_conc := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.concierge.editar') o WHERE public.org_modulo_ativo(o, 'bmg_edificios'));
  v_e_limp := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.limpeza.editar') o WHERE public.org_modulo_ativo(o, 'bmg_edificios'));
  v_e_man  := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.manutencao.editar') o WHERE public.org_modulo_ativo(o, 'bmg_edificios'));
  v_e_fm   := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.fm.editar') o WHERE public.org_modulo_ativo(o, 'bmg_edificios'));
  v_e_oc   := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.ocorrencias.editar') o WHERE public.org_modulo_ativo(o, 'bmg_edificios'));
  -- turnos vagos: a mesma leitura da tabela dos turnos (bmg_concierge_turnos_ler); nunca em so_proprio
  v_r_conc    := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.concierge.ver'));
  v_r_conc_ed := ARRAY(SELECT public.bmg_edificios_dono_perm('bmg.concierge.ver'));

  SELECT coalesce(jsonb_agg(jsonb_build_object('dia', b.dia, 'pessoa_id', b.pessoa_id, 'tipo', b.tipo, 'ref_id', b.ref_id,
                    'edificio_id', b.edificio_id, 'edificio_nome', e.nome, 'titulo', b.titulo, 'detalhe', b.detalhe,
                    'atraso', b.atraso, 'ordem', b.ordem,
                    'hora_inicio', b.hora_inicio, 'hora_fim', b.hora_fim, 'dia_original', b.dia_original, 'serie', b.serie,
                    'ajustado', b.ajustado, 'pode_dia', z.pode AND b.tipo <> 'ocorrencia', 'pode_pessoa', z.pode)
                    ORDER BY b.dia, b.pessoa_id, b.ordem, b.titulo), '[]'::jsonb)
    INTO v_b
    FROM public.bmg_agenda_blocos(v_ini, v_pessoas, NOT v_so_proprio) b LEFT JOIN public.bmg_edificios e ON e.id = b.edificio_id
    CROSS JOIN LATERAL (SELECT coalesce(CASE b.tipo
             WHEN 'turno'      THEN b.organization_id = ANY (v_e_conc)
                                    OR (b.dona_id = ANY (v_e_conc) AND public.org_modulo_ativo(b.organization_id, 'bmg_edificios'))
             WHEN 'limpeza'    THEN b.organization_id = ANY (v_e_limp)
                                    OR (b.dona_id = ANY (v_e_limp) AND public.org_modulo_ativo(b.organization_id, 'bmg_edificios'))
             WHEN 'revisao'    THEN b.organization_id = ANY (v_e_man)
             WHEN 'inspecao'   THEN b.organization_id = ANY (v_e_man)
             WHEN 'backlog'    THEN b.organization_id = ANY (v_e_fm)
             WHEN 'ocorrencia' THEN b.organization_id = ANY (v_e_oc)
             ELSE false END, false) AS pode) z
   WHERE b.pessoa_id IS NOT NULL
      OR (b.pessoa_id IS NULL AND b.tipo = 'turno' AND NOT v_so_proprio
          AND public.org_modulo_ativo(b.organization_id, 'bmg_edificios')
          AND (p_org IS NULL OR b.organization_id = p_org OR b.dona_id = p_org)
          AND (b.organization_id = ANY (v_r_conc) OR b.edificio_id = ANY (v_r_conc_ed)));
  v_vagos := (SELECT count(*) FROM jsonb_array_elements(v_b) x WHERE x -> 'pessoa_id' = 'null'::jsonb);

  SELECT coalesce(jsonb_agg(jsonb_build_object('pessoa_id', p.id, 'nome', public.bmg_pessoa_nome(p.id), 'primeiro_nome', p.primeiro_nome,
                    'cargo', p.cargo, 'organization_id', p.organization_id, 'empresa', public.bmg_nome_curto(p.organization_id),
                    'n_blocos', (SELECT count(*) FROM jsonb_array_elements(v_b) x WHERE (x ->> 'pessoa_id')::uuid = p.id),
                    'carga_pct', least(100, round((SELECT count(*) FROM jsonb_array_elements(v_b) x WHERE (x ->> 'pessoa_id')::uuid = p.id) * 100.0 / 20)))
                    ORDER BY public.bmg_nome_curto(p.organization_id), public.bmg_pessoa_nome(p.id)), '[]'::jsonb)
    INTO v_p
    FROM public.pessoas p WHERE p.id = ANY (v_pessoas);

  RETURN jsonb_build_object('inicio', v_ini, 'fim', v_ini + 6, 'hoje', public.bmg_hoje(),
                            'dias', (SELECT jsonb_agg(d::date ORDER BY d) FROM generate_series(v_ini, v_ini + 6, interval '1 day') d),
                            'so_proprio', v_so_proprio, 'pessoas', v_p, 'blocos', v_b, 'vagos_n', v_vagos);
END;
$function$;

-- ==============================================================================
-- 4. bmg_mover_bloco — + p_vagar
-- ==============================================================================
DROP FUNCTION public.bmg_mover_bloco(text, uuid, date, date, uuid, text, time, time);

-- Como em 20270166400000, mais p_vagar (só turno): true = o turno fica vago (ambito dia: só nesse dia; serie: no plano).
CREATE FUNCTION public.bmg_mover_bloco(p_tipo text, p_ref uuid, p_dia date, p_novo_dia date, p_nova_pessoa uuid,
                                       p_ambito text DEFAULT 'serie', p_hora_inicio time DEFAULT NULL, p_hora_fim time DEFAULT NULL,
                                       p_vagar boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_tipo text := lower(btrim(coalesce(p_tipo, '')));
  v_amb text := lower(btrim(coalesce(p_ambito, 'serie')));
  v_vagar boolean := coalesce(p_vagar, false);
  v_hj date := public.bmg_hoje();
  v_t public.bmg_concierge_turnos%ROWTYPE;
  v_l public.bmg_limpeza_tarefas%ROWTYPE;
  v_a public.bmg_agenda_ajustes%ROWTYPE;
  v_org uuid; v_ed uuid; v_pessoa_plano uuid;
  v_dia date; v_pessoa uuid; v_hi time; v_hf time; v_base date; v_nova_ultima date;
  v_p jsonb; v_acao text;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  IF v_tipo IN ('prazo_fm', 'contrato') THEN
    RAISE EXCEPTION 'BMG130: Os prazos FM e os prazos de denúncia dos contratos são fixos — não se movem na Agenda.' USING ERRCODE = '23514';
  END IF;
  IF v_tipo NOT IN ('turno', 'limpeza', 'revisao', 'inspecao', 'backlog', 'ocorrencia') THEN
    RAISE EXCEPTION 'BMG005: tipo de bloco desconhecido (%).', coalesce(p_tipo, 'vazio') USING ERRCODE = '22023';
  END IF;
  IF p_ref IS NULL OR p_dia IS NULL THEN
    RAISE EXCEPTION 'BMG005: o bloco e o dia são obrigatórios.' USING ERRCODE = '22023';
  END IF;
  IF v_amb NOT IN ('dia', 'serie') THEN
    RAISE EXCEPTION 'BMG005: o âmbito tem de ser «dia» (só este dia) ou «serie» (toda a série).' USING ERRCODE = '22023';
  END IF;
  IF (p_hora_inicio IS NOT NULL OR p_hora_fim IS NOT NULL) AND v_tipo <> 'turno' THEN
    RAISE EXCEPTION 'BMG005: as horas só se mudam nos turnos da portaria.' USING ERRCODE = '22023';
  END IF;
  IF v_vagar AND v_tipo <> 'turno' THEN
    RAISE EXCEPTION 'BMG005: só os turnos da portaria ficam vagos.' USING ERRCODE = '22023';
  END IF;
  IF v_vagar AND p_nova_pessoa IS NOT NULL THEN
    RAISE EXCEPTION 'BMG005: vagar o turno e escolher uma pessoa ao mesmo tempo não é possível.' USING ERRCODE = '22023';
  END IF;
  IF v_tipo = 'ocorrencia' AND p_novo_dia IS NOT NULL AND p_novo_dia <> p_dia THEN
    RAISE EXCEPTION 'BMG133: As ocorrências não mudam de dia na Agenda — só se pode mudar a pessoa responsável.' USING ERRCODE = '23514';
  END IF;

  -- ---------------------------------------------------------------- turno / limpeza: carregar o plano, permissões, o dia
  IF v_tipo = 'turno' THEN
    SELECT * INTO v_t FROM public.bmg_concierge_turnos WHERE id = p_ref FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Turno não encontrado.' USING ERRCODE = 'P0002'; END IF;
    PERFORM public.bmg_concierge_exigir_linha(v_t.organization_id, v_t.edificio_id, ARRAY['bmg.concierge.editar'], 'gerir os turnos da portaria');
    IF extract(isodow FROM p_dia) <> v_t.dia_semana OR (v_t.valido_de IS NOT NULL AND v_t.valido_de > p_dia)
       OR (v_t.valido_ate IS NOT NULL AND v_t.valido_ate < p_dia) THEN
      RAISE EXCEPTION 'BMG131: Este turno não acontece a %.', to_char(p_dia, 'DD/MM/YYYY') USING ERRCODE = '23514';
    END IF;
    v_org := v_t.organization_id; v_ed := v_t.edificio_id; v_pessoa_plano := v_t.pessoa_id;
  ELSIF v_tipo = 'limpeza' THEN
    SELECT * INTO v_l FROM public.bmg_limpeza_tarefas WHERE id = p_ref FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Tarefa de limpeza não encontrada.' USING ERRCODE = 'P0002'; END IF;
    PERFORM public.bmg_f4_exigir(ARRAY['bmg.limpeza.editar'], v_l.organization_id,
                                 (SELECT organization_id FROM public.bmg_edificios WHERE id = v_l.edificio_id), 'planear a limpeza');
    v_base := CASE WHEN coalesce(v_l.ultima_em + v_l.frequencia_dias, v_hj) < v_hj THEN v_hj
                   ELSE coalesce(v_l.ultima_em + v_l.frequencia_dias, v_hj) END;
    IF NOT v_l.ativa OR p_dia < v_base OR (p_dia - v_base) % v_l.frequencia_dias <> 0 THEN
      RAISE EXCEPTION 'BMG131: Esta limpeza não está planeada para %.', to_char(p_dia, 'DD/MM/YYYY') USING ERRCODE = '23514';
    END IF;
    v_org := v_l.organization_id; v_ed := v_l.edificio_id; v_pessoa_plano := v_l.responsavel_pessoa_id;
  END IF;

  IF p_novo_dia IS NULL AND p_nova_pessoa IS NULL AND p_hora_inicio IS NULL AND p_hora_fim IS NULL AND NOT v_vagar THEN
    RETURN jsonb_build_object('ok', true, 'tipo', v_tipo, 'ref_id', p_ref,
                              'ambito', CASE WHEN v_tipo IN ('turno', 'limpeza') THEN v_amb ELSE 'registo' END, 'acao', 'sem_alteracoes');
  END IF;

  -- ---------------------------------------------------------------- só este dia (ajuste)
  IF v_tipo IN ('turno', 'limpeza') AND v_amb = 'dia' THEN
    SELECT * INTO v_a FROM public.bmg_agenda_ajustes WHERE tipo = v_tipo AND ref_id = p_ref AND dia_original = p_dia FOR UPDATE;
    v_dia    := coalesce(p_novo_dia, v_a.novo_dia, p_dia);
    v_pessoa := CASE WHEN v_vagar THEN NULL
                     WHEN p_nova_pessoa IS NOT NULL THEN p_nova_pessoa
                     WHEN coalesce(v_a.vagar, false) THEN NULL
                     ELSE coalesce(v_a.nova_pessoa_id, v_pessoa_plano) END;
    IF p_nova_pessoa IS NOT NULL AND NOT public.bmg_pessoa_ativa(p_nova_pessoa, v_org) THEN
      IF v_tipo = 'turno' THEN
        RAISE EXCEPTION 'BMG014: O porteiro/rececionista tem de ser uma pessoa ativa da empresa de Concierge.' USING ERRCODE = '23514';
      END IF;
      RAISE EXCEPTION 'BMG014: O responsável tem de ser uma pessoa ativa da empresa.' USING ERRCODE = '23514';
    END IF;
    IF v_tipo = 'turno' THEN
      v_hi := coalesce(p_hora_inicio, v_a.nova_hora_inicio, v_t.hora_inicio);
      v_hf := coalesce(p_hora_fim, v_a.nova_hora_fim, v_t.hora_fim);
      IF v_hi = v_hf THEN RAISE EXCEPTION 'BMG005: o fim do turno tem de ser diferente do início.' USING ERRCODE = '22023'; END IF;
      -- a mesma pessoa não pode ter dois turnos sobrepostos nesse dia (planos + ajustes; este dia deste turno fica de fora)
      IF v_pessoa IS NOT NULL AND EXISTS (
           SELECT 1 FROM public.bmg_agenda_blocos(v_dia - (extract(isodow FROM v_dia)::int - 1), ARRAY[v_pessoa]) b
            WHERE b.tipo = 'turno' AND b.dia = v_dia AND b.pessoa_id = v_pessoa
              AND NOT (b.ref_id = p_ref AND b.dia_original = p_dia)
              AND public.bmg_turno_min(b.hora_inicio::time, b.hora_fim::time) && public.bmg_turno_min(v_hi, v_hf)) THEN
        RAISE EXCEPTION 'BMG064: Esta pessoa já tem um turno que se sobrepõe a este nesse dia.' USING ERRCODE = '23514';
      END IF;
    END IF;

    IF v_dia = p_dia AND v_pessoa IS NOT DISTINCT FROM v_pessoa_plano
       AND (v_tipo <> 'turno' OR (v_hi = v_t.hora_inicio AND v_hf = v_t.hora_fim)) THEN
      -- voltou ao plano: a exceção deixa de ser precisa
      DELETE FROM public.bmg_agenda_ajustes WHERE tipo = v_tipo AND ref_id = p_ref AND dia_original = p_dia;
      v_acao := 'ajuste_removido';
    ELSE
      INSERT INTO public.bmg_agenda_ajustes AS a (organization_id, edificio_id, tipo, ref_id, dia_original, novo_dia, nova_pessoa_id,
                                                  nova_hora_inicio, nova_hora_fim, cancelado, vagar, created_by, updated_by)
      VALUES (v_org, v_ed, v_tipo, p_ref, p_dia,
              CASE WHEN v_dia <> p_dia THEN v_dia END,
              CASE WHEN v_pessoa IS DISTINCT FROM v_pessoa_plano THEN v_pessoa END,
              CASE WHEN v_tipo = 'turno' AND (v_hi <> v_t.hora_inicio OR v_hf <> v_t.hora_fim) THEN v_hi END,
              CASE WHEN v_tipo = 'turno' AND (v_hi <> v_t.hora_inicio OR v_hf <> v_t.hora_fim) THEN v_hf END,
              false, v_pessoa IS NULL AND v_pessoa_plano IS NOT NULL, auth.uid(), auth.uid())
      ON CONFLICT (tipo, ref_id, dia_original) DO UPDATE SET
        organization_id  = EXCLUDED.organization_id,
        edificio_id      = EXCLUDED.edificio_id,
        novo_dia         = EXCLUDED.novo_dia,
        nova_pessoa_id   = EXCLUDED.nova_pessoa_id,
        nova_hora_inicio = EXCLUDED.nova_hora_inicio,
        nova_hora_fim    = EXCLUDED.nova_hora_fim,
        cancelado        = false,
        vagar            = EXCLUDED.vagar,
        updated_by       = auth.uid();
      v_acao := 'ajuste';
    END IF;

  -- ---------------------------------------------------------------- toda a série (altera o plano pela função de gravar)
  ELSIF v_tipo = 'turno' THEN
    v_p := jsonb_build_object('id', p_ref);
    IF p_novo_dia IS NOT NULL THEN v_p := v_p || jsonb_build_object('dia_semana', extract(isodow FROM p_novo_dia)::int); END IF;
    IF p_nova_pessoa IS NOT NULL THEN v_p := v_p || jsonb_build_object('pessoa_id', p_nova_pessoa); END IF;
    IF v_vagar THEN v_p := v_p || jsonb_build_object('pessoa_id', NULL::uuid); END IF;
    IF p_hora_inicio IS NOT NULL THEN v_p := v_p || jsonb_build_object('hora_inicio', to_char(p_hora_inicio, 'HH24:MI:SS')); END IF;
    IF p_hora_fim IS NOT NULL THEN v_p := v_p || jsonb_build_object('hora_fim', to_char(p_hora_fim, 'HH24:MI:SS')); END IF;
    PERFORM public.bmg_guardar_turno(v_p);
    -- a exceção deste dia (se havia) dava lugar ao que foi largado: passa a valer o plano
    DELETE FROM public.bmg_agenda_ajustes WHERE tipo = 'turno' AND ref_id = p_ref AND dia_original = p_dia;
    v_acao := 'serie';

  ELSIF v_tipo = 'limpeza' THEN
    v_p := jsonb_build_object('id', p_ref);
    IF p_nova_pessoa IS NOT NULL THEN v_p := v_p || jsonb_build_object('responsavel_pessoa_id', p_nova_pessoa); END IF;
    IF p_novo_dia IS NOT NULL AND p_novo_dia <> p_dia THEN
      -- desloca a série: a próxima passa de base para base + (novo − dia) ⇒ última vez = essa − frequência
      v_nova_ultima := v_base + (p_novo_dia - p_dia) - v_l.frequencia_dias;
      IF v_nova_ultima > v_hj THEN
        RAISE EXCEPTION 'BMG132: Mover toda a série para % punha a última limpeza no futuro (%). Use «Só este dia».',
          to_char(p_novo_dia, 'DD/MM/YYYY'), to_char(v_nova_ultima, 'DD/MM/YYYY') USING ERRCODE = '23514';
      END IF;
      v_p := v_p || jsonb_build_object('ultima_em', v_nova_ultima);
    END IF;
    PERFORM public.bmg_guardar_tarefa_limpeza(v_p);
    DELETE FROM public.bmg_agenda_ajustes WHERE tipo = 'limpeza' AND ref_id = p_ref AND dia_original = p_dia;
    v_acao := 'serie';

  -- ---------------------------------------------------------------- registos (data e/ou pessoa)
  ELSIF v_tipo = 'revisao' THEN
    v_p := jsonb_build_object('id', p_ref);
    IF p_novo_dia IS NOT NULL THEN v_p := v_p || jsonb_build_object('proxima_revisao', p_novo_dia); END IF;
    IF p_nova_pessoa IS NOT NULL THEN v_p := v_p || jsonb_build_object('tecnico_pessoa_id', p_nova_pessoa); END IF;
    PERFORM public.bmg_guardar_equipamento(v_p);
    v_acao := 'registo';
  ELSIF v_tipo = 'inspecao' THEN
    v_p := jsonb_build_object('id', p_ref);
    IF p_novo_dia IS NOT NULL THEN v_p := v_p || jsonb_build_object('validade', p_novo_dia); END IF;
    IF p_nova_pessoa IS NOT NULL THEN v_p := v_p || jsonb_build_object('tecnico_pessoa_id', p_nova_pessoa); END IF;
    PERFORM public.bmg_guardar_inspecao(v_p);
    v_acao := 'registo';
  ELSIF v_tipo = 'backlog' THEN
    v_p := jsonb_build_object('id', p_ref);
    IF p_novo_dia IS NOT NULL THEN v_p := v_p || jsonb_build_object('data_prevista', p_novo_dia); END IF;
    IF p_nova_pessoa IS NOT NULL THEN v_p := v_p || jsonb_build_object('responsavel_pessoa_id', p_nova_pessoa); END IF;
    PERFORM public.bmg_guardar_backlog(v_p);
    v_acao := 'registo';
  ELSIF v_tipo = 'ocorrencia' THEN
    IF p_nova_pessoa IS NULL THEN
      RETURN jsonb_build_object('ok', true, 'tipo', v_tipo, 'ref_id', p_ref, 'ambito', 'registo', 'acao', 'sem_alteracoes');
    END IF;
    PERFORM public.bmg_editar_ocorrencia(p_ref, jsonb_build_object('responsavel_pessoa_id', p_nova_pessoa));
    v_acao := 'registo';
  END IF;

  RETURN jsonb_build_object('ok', true, 'tipo', v_tipo, 'ref_id', p_ref,
                            'ambito', CASE WHEN v_tipo IN ('turno', 'limpeza') THEN v_amb ELSE 'registo' END, 'acao', v_acao);
END;
$function$;

-- ==============================================================================
-- 5. Equipas: o turno aceita ficar vago
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.bmg_ler_servicos(p_org uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_hj date := public.bmg_hoje();
  v_orgs uuid[];
  -- leitura (as políticas SELECT de cada tabela)
  v_r_limp uuid[]; v_r_limp_ed uuid[]; v_r_conc uuid[]; v_r_conc_ed uuid[]; v_r_man uuid[]; v_r_ed_ed uuid[];
  v_r_fm uuid[]; v_r_oc uuid[]; v_r_oc_ed uuid[];
  -- escrita (as regras das funções de gravar)
  v_e_conc uuid[]; v_e_limp uuid[]; v_e_man uuid[]; v_e_fm uuid[]; v_e_oc uuid[];
  v_s jsonb; v_a jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  v_orgs := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.equipas.ver') o
                   WHERE public.org_modulo_ativo(o, 'bmg_edificios') AND (p_org IS NULL OR o = p_org));
  IF cardinality(v_orgs) = 0 THEN
    RAISE EXCEPTION 'BMG002: Sem permissão para ver as equipas desta empresa.' USING ERRCODE = '42501';
  END IF;

  v_r_limp    := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.limpeza.ver'));
  v_r_limp_ed := ARRAY(SELECT public.bmg_edificios_dono_perm('bmg.limpeza.ver'));
  v_r_conc    := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.concierge.ver'));
  v_r_conc_ed := ARRAY(SELECT public.bmg_edificios_dono_perm('bmg.concierge.ver'));
  v_r_man     := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.manutencao.ver'));
  v_r_ed_ed   := ARRAY(SELECT public.bmg_edificios_dono_perm('bmg.edificios.ver'));
  v_r_fm      := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.fm.ver'));
  v_r_oc      := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.ocorrencias.ver'));
  v_r_oc_ed   := ARRAY(SELECT public.bmg_edificios_grupo_oc());

  v_e_conc := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.concierge.editar') o WHERE public.org_modulo_ativo(o, 'bmg_edificios'));
  v_e_limp := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.limpeza.editar') o WHERE public.org_modulo_ativo(o, 'bmg_edificios'));
  v_e_man  := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.manutencao.editar') o WHERE public.org_modulo_ativo(o, 'bmg_edificios'));
  v_e_fm   := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.fm.editar') o WHERE public.org_modulo_ativo(o, 'bmg_edificios'));
  v_e_oc   := ARRAY(SELECT o FROM public.bmg_orgs_com_perm('bmg.ocorrencias.editar') o WHERE public.org_modulo_ativo(o, 'bmg_edificios'));

  WITH u AS (
    -- limpeza: tarefas ativas; próxima como em bmg_agenda_blocos (em atraso → hoje)
    SELECT 'limpeza'::text AS tipo, lt.id AS ref_id, lt.edificio_id, lt.organization_id, lt.tarefa AS titulo,
           concat_ws(' · ', es.nome, 'cada ' || lt.frequencia_dias || CASE WHEN lt.frequencia_dias = 1 THEN ' dia' ELSE ' dias' END) AS detalhe,
           lt.responsavel_pessoa_id AS pessoa_id, lt.frequencia_dias::int AS frequencia_dias, NULL::int AS dia_semana,
           NULL::text AS hora_inicio, NULL::text AS hora_fim,
           greatest(coalesce(lt.ultima_em + lt.frequencia_dias, v_hj), v_hj) AS proxima,
           coalesce(lt.ultima_em + lt.frequencia_dias, v_hj) < v_hj AS atraso,
           (lt.organization_id = ANY (v_e_limp)
             OR (ed.organization_id = ANY (v_e_limp) AND public.org_modulo_ativo(lt.organization_id, 'bmg_edificios'))) AS pode
      FROM public.bmg_limpeza_tarefas lt
      JOIN public.bmg_edificios ed ON ed.id = lt.edificio_id
      LEFT JOIN public.bmg_espacos es ON es.id = lt.espaco_id
     WHERE lt.ativa AND lt.organization_id = ANY (v_orgs)
       AND (lt.organization_id = ANY (v_r_limp) OR lt.edificio_id = ANY (v_r_limp_ed))
    UNION ALL
    -- turnos da portaria em vigor ou futuros; próxima = o próximo dia da semana dentro da validade
    SELECT 'turno', t.id, t.edificio_id, t.organization_id, 'Portaria',
           (ARRAY['2.ª', '3.ª', '4.ª', '5.ª', '6.ª', 'Sábado', 'Domingo'])[t.dia_semana] || ' '
             || to_char(t.hora_inicio, 'HH24:MI') || '–' || to_char(t.hora_fim, 'HH24:MI'),
           t.pessoa_id, NULL, t.dia_semana::int, to_char(t.hora_inicio, 'HH24:MI'), to_char(t.hora_fim, 'HH24:MI'),
           x.d, false,
           (t.organization_id = ANY (v_e_conc)
             OR (ed.organization_id = ANY (v_e_conc) AND public.org_modulo_ativo(t.organization_id, 'bmg_edificios')))
      FROM public.bmg_concierge_turnos t
      JOIN public.bmg_edificios ed ON ed.id = t.edificio_id
      CROSS JOIN LATERAL (SELECT greatest(v_hj, coalesce(t.valido_de, v_hj)) AS de) f
      CROSS JOIN LATERAL (SELECT f.de + ((t.dia_semana - extract(isodow FROM f.de)::int + 7) % 7) AS d) x
     WHERE t.organization_id = ANY (v_orgs)
       AND (t.organization_id = ANY (v_r_conc) OR t.edificio_id = ANY (v_r_conc_ed))
       AND (t.valido_ate IS NULL OR t.valido_ate >= x.d)
    UNION ALL
    -- revisões: equipamentos que não estão fora de serviço
    SELECT 'revisao', q.id, q.edificio_id, q.organization_id, q.nome,
           nullif(concat_ws(' · ', replace(q.tipo, '_', ' '), es.nome), ''),
           q.tecnico_pessoa_id, NULL, NULL, NULL, NULL,
           q.proxima_revisao, coalesce(q.proxima_revisao < v_hj, false),
           q.organization_id = ANY (v_e_man)
      FROM public.bmg_equipamentos q
      LEFT JOIN public.bmg_espacos es ON es.id = q.espaco_id
     WHERE q.estado <> 'fora_servico' AND q.organization_id = ANY (v_orgs)
       AND (q.organization_id = ANY (v_r_man) OR q.edificio_id = ANY (v_r_ed_ed))
    UNION ALL
    -- inspeções
    SELECT 'inspecao', i.id, i.edificio_id, i.organization_id, replace(i.tipo, '_', ' '), i.entidade_inspetora,
           i.tecnico_pessoa_id, NULL, NULL, NULL, NULL,
           i.validade, coalesce(i.validade < v_hj, false),
           i.organization_id = ANY (v_e_man)
      FROM public.bmg_inspecoes i
     WHERE i.organization_id = ANY (v_orgs)
       AND (i.organization_id = ANY (v_r_man) OR i.edificio_id = ANY (v_r_ed_ed))
    UNION ALL
    -- backlog FM por concluir
    SELECT 'backlog', b.id, b.edificio_id, b.organization_id, b.intervencao,
           concat_ws(' · ', 'prioridade ' || b.prioridade, es.nome),
           b.responsavel_pessoa_id, NULL, NULL, NULL, NULL,
           b.data_prevista, coalesce(b.data_prevista < v_hj, false),
           b.organization_id = ANY (v_e_fm)
      FROM public.bmg_fm_backlog b
      LEFT JOIN public.bmg_espacos es ON es.id = b.espaco_id
     WHERE b.estado <> 'concluida' AND b.organization_id = ANY (v_orgs) AND b.organization_id = ANY (v_r_fm)
    UNION ALL
    -- ocorrências por resolver
    SELECT 'ocorrencia', o.id, o.edificio_id, o.organization_id, o.numero || ' · ' || o.titulo,
           concat_ws(' · ', 'prioridade ' || o.prioridade, replace(o.estado, '_', ' ')),
           o.responsavel_pessoa_id, NULL, NULL, NULL, NULL,
           (o.criada_em AT TIME ZONE 'Europe/Lisbon')::date,
           o.sla_horas IS NOT NULL AND o.criada_em + make_interval(hours => o.sla_horas) < now(),
           o.organization_id = ANY (v_e_oc)
      FROM public.bmg_ocorrencias o
     WHERE o.estado <> 'resolvida' AND o.organization_id = ANY (v_orgs)
       AND (o.organization_id = ANY (v_r_oc) OR o.edificio_id = ANY (v_r_oc_ed))
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'tipo', u.tipo, 'ref_id', u.ref_id, 'edificio_id', u.edificio_id, 'edificio_nome', e.nome,
           'organization_id', u.organization_id, 'empresa_nome', public.bmg_nome_curto(u.organization_id),
           'titulo', u.titulo, 'detalhe', u.detalhe,
           'pessoa_id', u.pessoa_id, 'pessoa_nome', CASE WHEN u.pessoa_id IS NOT NULL THEN public.bmg_pessoa_nome(u.pessoa_id) END,
           'frequencia_dias', u.frequencia_dias, 'dia_semana', u.dia_semana, 'hora_inicio', u.hora_inicio, 'hora_fim', u.hora_fim,
           'proxima', u.proxima, 'atraso', u.atraso,
           'pode_atribuir', coalesce(u.pode, false),
           'pode_desatribuir', coalesce(u.pode, false) AND u.pessoa_id IS NOT NULL)
           ORDER BY public.bmg_nome_curto(u.organization_id), e.nome, u.tipo, u.proxima NULLS LAST, u.titulo, u.ref_id), '[]'::jsonb)
    INTO v_s
    FROM u LEFT JOIN public.bmg_edificios e ON e.id = u.edificio_id;

  -- afetas e substitutas ativas (a mesma leitura de bmg_equipa_atribuicoes, dentro do âmbito)
  SELECT coalesce(jsonb_agg(jsonb_build_object('edificio_id', a.edificio_id, 'organization_id', a.organization_id,
                    'pessoa_id', a.pessoa_id, 'funcao', a.funcao)
                    ORDER BY a.edificio_id, a.organization_id, a.funcao), '[]'::jsonb)
    INTO v_a
    FROM public.bmg_equipa_atribuicoes a
   WHERE a.ate IS NULL AND a.funcao IN ('afeta', 'substituta') AND a.organization_id = ANY (v_orgs);

  RETURN jsonb_build_object('servicos', v_s, 'afetacoes', v_a);
END;
$function$;

-- p_pessoa vazio = por atribuir (no turno = turno vago).
CREATE OR REPLACE FUNCTION public.bmg_atribuir_servico(p_tipo text, p_ref uuid, p_pessoa uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_tipo text := lower(btrim(coalesce(p_tipo, '')));
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  IF v_tipo NOT IN ('limpeza', 'turno', 'revisao', 'inspecao', 'backlog', 'ocorrencia') THEN
    RAISE EXCEPTION 'BMG005: tipo de serviço desconhecido (%).', coalesce(p_tipo, 'vazio') USING ERRCODE = '22023';
  END IF;
  IF p_ref IS NULL THEN
    RAISE EXCEPTION 'BMG005: o serviço é obrigatório.' USING ERRCODE = '22023';
  END IF;

  IF v_tipo = 'limpeza' THEN
    PERFORM public.bmg_guardar_tarefa_limpeza(jsonb_build_object('id', p_ref, 'responsavel_pessoa_id', p_pessoa));
  ELSIF v_tipo = 'turno' THEN
    PERFORM public.bmg_guardar_turno(jsonb_build_object('id', p_ref, 'pessoa_id', p_pessoa));
  ELSIF v_tipo = 'revisao' THEN
    PERFORM public.bmg_guardar_equipamento(jsonb_build_object('id', p_ref, 'tecnico_pessoa_id', p_pessoa));
  ELSIF v_tipo = 'inspecao' THEN
    PERFORM public.bmg_guardar_inspecao(jsonb_build_object('id', p_ref, 'tecnico_pessoa_id', p_pessoa));
  ELSIF v_tipo = 'backlog' THEN
    PERFORM public.bmg_guardar_backlog(jsonb_build_object('id', p_ref, 'responsavel_pessoa_id', p_pessoa));
  ELSIF v_tipo = 'ocorrencia' THEN
    PERFORM public.bmg_editar_ocorrencia(p_ref, jsonb_build_object('responsavel_pessoa_id', p_pessoa));
  END IF;

  RETURN jsonb_build_object('ok', true, 'tipo', v_tipo, 'ref_id', p_ref, 'pessoa_id', p_pessoa);
END;
$function$;

-- ==============================================================================
-- 6. Privilégios (a interna só para service_role)
-- ==============================================================================
DO $privs$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT p.oid::regprocedure AS f, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public'
              AND p.proname IN ('bmg_agenda_blocos', 'bmg_ler_agenda', 'bmg_mover_bloco', 'bmg_ler_servicos', 'bmg_atribuir_servico') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.f);
    IF r.proname <> 'bmg_agenda_blocos' THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.f);
    END IF;
  END LOOP;
END;
$privs$;

COMMIT;
