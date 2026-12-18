-- ==============================================================================
-- 20270166400000 — BMG-Services: Agenda operacional em Gantt editável (arrastar blocos para outro dia/pessoa; esticar turnos)
-- ==============================================================================
-- Aprovada pelo utilizador (18/12/2026) para a base de RH.
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção.
-- Depende de 20270164010000..040000 (Fase 4), 20270160110000 (equipamentos/inspeções) e 20270166300000 (bmg_editar_ocorrencia).
--
-- Decisões do utilizador:
--  1. Turnos e limpezas (planos repetidos): ao largar escolhe-se «Só este dia» (exceção pontual, tabela nova) ou «Toda a série»
--     (altera o plano).
--  2. Blocos sem hora ficam numa faixa do dia — sem colunas novas de hora nas tabelas existentes.
--  3. Ocorrências: arrastar só muda a pessoa, nunca o dia.
--  4. Prazo FM e prazo de denúncia do contrato: fixos.
--
-- O que faz:
--  1. Tabela NOVA bmg_agenda_ajustes: exceção de UM dia a um turno (bmg_concierge_turnos) ou a uma limpeza (bmg_limpeza_tarefas):
--     (tipo, ref_id, dia_original) único → novo_dia / nova_pessoa_id / nova_hora_inicio + nova_hora_fim (só turno) / cancelado.
--     organization_id e edificio_id = os da linha do plano (copiados na escrita). Leitura com a MESMA regra das tabelas do plano
--     (turno: bmg.concierge.ver na empresa da linha ou na dona do edifício; limpeza: bmg.limpeza.ver idem). Escrita só pela RPC.
--     Um ajuste só vale enquanto dia_original for uma ocorrência real do plano (turno: dia da semana e validade; limpeza:
--     base + k × frequência). Se o plano mudar, os ajustes que deixam de bater ficam ignorados (não aparecem).
--  2. bmg_agenda_blocos (interna): DROP + CREATE (o tipo de retorno ganha colunas). Parte da definição VIVA (md5 guardado).
--     Aplica os ajustes (o bloco sai do dia/pessoa original e aparece no novo; um ajuste cujo novo dia cai na semana aparece
--     mesmo que o dia original esteja fora) e devolve também hora_inicio, hora_fim, dia_original, serie, ajustado,
--     organization_id (empresa da linha) e dona_id (dona do edifício). Tudo o resto igual (filtros, atraso, «em atraso → hoje»,
--     ordem). Quem a chama: bmg_ler_agenda e bmg_ler_equipas (só conta blocos por pessoa — continua a funcionar).
--  3. bmg_ler_agenda: CREATE OR REPLACE (mesma assinatura) a partir da VIVA. Cada bloco traz também hora_inicio, hora_fim,
--     dia_original, serie, ajustado, pode_dia, pode_pessoa (o tipo permite E a sessão pode gravar esse tipo, com as mesmas
--     regras das funções de gravar). Permissões de leitura, so_proprio, carga_pct e ordem inalterados.
--  4. RPC NOVA bmg_mover_bloco(p_tipo, p_ref, p_dia, p_novo_dia, p_nova_pessoa, p_ambito, p_hora_inicio, p_hora_fim) → jsonb.
--     Grava pelas funções de gravar existentes (bmg_guardar_turno, bmg_guardar_tarefa_limpeza, bmg_guardar_equipamento,
--     bmg_guardar_inspecao, bmg_guardar_backlog, bmg_editar_ocorrencia) — herda permissões e validações; os ajustes de um dia
--     verificam as mesmas permissões, pessoa ativa e sobreposição de turnos (BMG064).
--  Erros novos: BMG130 (bloco fixo), BMG131 (o plano não acontece nesse dia), BMG132 (série de limpeza com a última vez no
--  futuro → usar «Só este dia»), BMG133 (ocorrência não muda de dia).
--
-- Reversão:
--   DROP FUNCTION public.bmg_mover_bloco(text, uuid, date, date, uuid, text, time, time);
--   DROP FUNCTION public.bmg_agenda_blocos(date, uuid[]); e recriar bmg_agenda_blocos e bmg_ler_agenda com o texto de
--   20270164040000 (secções 2 e 4) + os privilégios da secção 6 dessa migração;
--   DROP TABLE public.bmg_agenda_ajustes.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_concierge_turnos') IS NULL OR to_regclass('public.bmg_limpeza_tarefas') IS NULL
     OR to_regclass('public.bmg_fm_backlog') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam as migrações da Fase 4 (20270164010000..040000).';
  END IF;
  IF to_regclass('public.bmg_agenda_ajustes') IS NOT NULL THEN
    RAISE EXCEPTION 'G2: bmg_agenda_ajustes já existe.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname = 'bmg_mover_bloco') THEN
    RAISE EXCEPTION 'G2: bmg_mover_bloco já existe.';
  END IF;
  -- definições vivas lidas a 18/12 (se outra sessão as mudou, rever antes de substituir)
  IF md5(pg_get_functiondef('public.bmg_agenda_blocos(date, uuid[])'::regprocedure)) <> 'ba2a6a5420484df80a914def337d3f21' THEN
    RAISE EXCEPTION 'G3: bmg_agenda_blocos mudou desde 18/12 — rever antes de a substituir.';
  END IF;
  IF md5(pg_get_functiondef('public.bmg_ler_agenda(uuid, date)'::regprocedure)) <> '1fec19d03593ddd260fddf06ba0571b3' THEN
    RAISE EXCEPTION 'G3: bmg_ler_agenda mudou desde 18/12 — rever antes de a substituir.';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. Tabela de ajustes de um dia
-- ==============================================================================
CREATE TABLE public.bmg_agenda_ajustes (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL,                     -- a empresa da linha do plano (BMConcierge / BMClean)
  edificio_id      uuid NOT NULL,                     -- o edifício da linha do plano
  tipo             text NOT NULL CHECK (tipo IN ('turno', 'limpeza')),
  ref_id           uuid NOT NULL,                     -- bmg_concierge_turnos.id | bmg_limpeza_tarefas.id
  dia_original     date NOT NULL,                     -- o dia do plano que esta exceção substitui
  novo_dia         date NULL,                         -- vazio = o mesmo dia
  nova_pessoa_id   uuid NULL,                         -- vazio = a pessoa do plano
  nova_hora_inicio time NULL,                         -- só turno; vazio = as horas do plano
  nova_hora_fim    time NULL,                         -- só turno; ≤ início = acaba no dia seguinte
  cancelado        boolean NOT NULL DEFAULT false,    -- true = nesse dia não acontece
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid NULL,
  updated_by       uuid NULL,
  CONSTRAINT bmg_agenda_ajustes_uq UNIQUE (tipo, ref_id, dia_original),
  CONSTRAINT bmg_agenda_ajustes_horas_so_turno CHECK (tipo = 'turno' OR (nova_hora_inicio IS NULL AND nova_hora_fim IS NULL)),
  CONSTRAINT bmg_agenda_ajustes_horas_par CHECK ((nova_hora_inicio IS NULL) = (nova_hora_fim IS NULL)),
  CONSTRAINT bmg_agenda_ajustes_horas CHECK (nova_hora_inicio IS NULL OR nova_hora_fim <> nova_hora_inicio),
  CONSTRAINT bmg_agenda_ajustes_pessoa_fkey FOREIGN KEY (nova_pessoa_id, organization_id)
    REFERENCES public.pessoas(id, organization_id) ON DELETE SET NULL (nova_pessoa_id)
);
CREATE INDEX bmg_agenda_ajustes_novo_dia_idx ON public.bmg_agenda_ajustes (novo_dia) WHERE novo_dia IS NOT NULL;
CREATE INDEX bmg_agenda_ajustes_dia_idx ON public.bmg_agenda_ajustes (dia_original);
CREATE INDEX bmg_agenda_ajustes_org_idx ON public.bmg_agenda_ajustes (organization_id);
CREATE INDEX bmg_agenda_ajustes_edificio_idx ON public.bmg_agenda_ajustes (edificio_id);
COMMENT ON TABLE public.bmg_agenda_ajustes IS
  'BMG Agenda: exceção de um dia a um turno da portaria ou a uma tarefa de limpeza (mudar dia/pessoa/horas). Escrita só por bmg_mover_bloco.';

CREATE TRIGGER trg_bmg_agenda_ajustes_updated_at BEFORE UPDATE ON public.bmg_agenda_ajustes
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();
CREATE TRIGGER trg_bmg_agenda_ajustes_00_org_modulo BEFORE INSERT OR UPDATE OF organization_id ON public.bmg_agenda_ajustes
  FOR EACH ROW EXECUTE FUNCTION public.bmg_trg_org_modulo();

REVOKE ALL ON public.bmg_agenda_ajustes FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.bmg_agenda_ajustes TO authenticated;
GRANT ALL ON public.bmg_agenda_ajustes TO service_role;
ALTER TABLE public.bmg_agenda_ajustes ENABLE ROW LEVEL SECURITY;

-- Ler: a mesma regra da tabela do plano (bmg_concierge_turnos_ler / bmg_limpeza_tarefas_ler). Sem políticas de escrita.
CREATE POLICY bmg_agenda_ajustes_ler ON public.bmg_agenda_ajustes AS PERMISSIVE FOR SELECT TO authenticated
USING ((tipo = 'turno' AND (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.concierge.ver'))
                            OR edificio_id IN (SELECT public.bmg_edificios_dono_perm('bmg.concierge.ver'))))
    OR (tipo = 'limpeza' AND (organization_id IN (SELECT public.bmg_orgs_com_perm('bmg.limpeza.ver'))
                              OR edificio_id IN (SELECT public.bmg_edificios_dono_perm('bmg.limpeza.ver')))));

-- ==============================================================================
-- 2. bmg_agenda_blocos (interna) — a partir da definição viva + ajustes + colunas novas
-- ==============================================================================
DROP FUNCTION public.bmg_agenda_blocos(date, uuid[]);

-- Blocos da Agenda das pessoas p_pessoas na semana que começa a p_ini (segunda). «Em atraso» passa para hoje (se hoje cair
-- na semana), como no protótipo. Turnos e limpezas: aplica bmg_agenda_ajustes (dia_original = o dia do plano).
CREATE FUNCTION public.bmg_agenda_blocos(p_ini date, p_pessoas uuid[])
RETURNS TABLE (pessoa_id uuid, dia date, tipo text, ref_id uuid, edificio_id uuid, titulo text, detalhe text, atraso boolean,
               ordem text, hora_inicio text, hora_fim text, dia_original date, serie boolean, ajustado boolean,
               organization_id uuid, dona_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
  WITH s AS (SELECT p_ini AS ini, p_ini + 6 AS fim, public.bmg_hoje() AS hj,
                    public.bmg_hoje() BETWEEN p_ini AND p_ini + 6 AS tem_hoje),
  -- ajustes de um dia que tocam a semana (pelo dia do plano ou pelo dia para onde foram)
  aj AS (SELECT a.id, a.tipo, a.ref_id, a.dia_original, a.novo_dia, a.nova_pessoa_id, a.nova_hora_inicio, a.nova_hora_fim, a.cancelado
           FROM s, public.bmg_agenda_ajustes a
          WHERE a.dia_original BETWEEN s.ini AND s.fim OR a.novo_dia BETWEEN s.ini AND s.fim),
  -- turnos da portaria: os das pessoas pedidas e os que um ajuste passa para uma delas
  tc AS (SELECT t.id, t.organization_id, t.edificio_id, t.pessoa_id, t.dia_semana, t.hora_inicio, t.hora_fim, t.valido_de, t.valido_ate
           FROM public.bmg_concierge_turnos t
          WHERE t.pessoa_id = ANY (p_pessoas)
             OR t.id IN (SELECT aj.ref_id FROM aj WHERE aj.tipo = 'turno' AND aj.nova_pessoa_id = ANY (p_pessoas))),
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
                coalesce(aj.nova_pessoa_id, ti.pessoa_id) AS pessoa_ef, coalesce(aj.novo_dia, ti.dia_orig) AS dia_ef,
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
   WHERE NOT te.cancelado AND te.pessoa_ef = ANY (p_pessoas) AND te.dia_ef BETWEEN s.ini AND s.fim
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
-- 3. bmg_ler_agenda — a partir da definição viva + campos novos por bloco
-- ==============================================================================
-- Agenda da semana. p_org = empresa (vazio = todas onde tem bmg.equipas.ver); p_inicio = qualquer dia da semana (vazio = hoje).
-- Sem bmg.equipas.ver: só a própria pessoa (a ficha do RH ligada à conta).
-- pode_dia / pode_pessoa = o tipo de bloco permite E a sessão pode gravar esse tipo (as mesmas regras das funções de gravar:
-- turno bmg.concierge.editar e limpeza bmg.limpeza.editar na empresa da linha ou na dona do edifício; revisão/inspeção
-- bmg.manutencao.editar, backlog bmg.fm.editar e ocorrência bmg.ocorrencias.editar na empresa da linha).
CREATE OR REPLACE FUNCTION public.bmg_ler_agenda(p_org uuid DEFAULT NULL, p_inicio date DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_ini date := coalesce(p_inicio, public.bmg_hoje());
  v_orgs uuid[]; v_pessoas uuid[]; v_proprias uuid[]; v_so_proprio boolean := false;
  v_p jsonb; v_b jsonb;
  v_e_conc uuid[]; v_e_limp uuid[]; v_e_man uuid[]; v_e_fm uuid[]; v_e_oc uuid[];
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

  SELECT coalesce(jsonb_agg(jsonb_build_object('dia', b.dia, 'pessoa_id', b.pessoa_id, 'tipo', b.tipo, 'ref_id', b.ref_id,
                    'edificio_id', b.edificio_id, 'edificio_nome', e.nome, 'titulo', b.titulo, 'detalhe', b.detalhe,
                    'atraso', b.atraso, 'ordem', b.ordem,
                    'hora_inicio', b.hora_inicio, 'hora_fim', b.hora_fim, 'dia_original', b.dia_original, 'serie', b.serie,
                    'ajustado', b.ajustado, 'pode_dia', z.pode AND b.tipo <> 'ocorrencia', 'pode_pessoa', z.pode)
                    ORDER BY b.dia, b.pessoa_id, b.ordem, b.titulo), '[]'::jsonb)
    INTO v_b
    FROM public.bmg_agenda_blocos(v_ini, v_pessoas) b LEFT JOIN public.bmg_edificios e ON e.id = b.edificio_id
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
   WHERE b.pessoa_id IS NOT NULL;

  SELECT coalesce(jsonb_agg(jsonb_build_object('pessoa_id', p.id, 'nome', public.bmg_pessoa_nome(p.id), 'primeiro_nome', p.primeiro_nome,
                    'cargo', p.cargo, 'organization_id', p.organization_id, 'empresa', public.bmg_nome_curto(p.organization_id),
                    'n_blocos', (SELECT count(*) FROM jsonb_array_elements(v_b) x WHERE (x ->> 'pessoa_id')::uuid = p.id),
                    'carga_pct', least(100, round((SELECT count(*) FROM jsonb_array_elements(v_b) x WHERE (x ->> 'pessoa_id')::uuid = p.id) * 100.0 / 20)))
                    ORDER BY public.bmg_nome_curto(p.organization_id), public.bmg_pessoa_nome(p.id)), '[]'::jsonb)
    INTO v_p
    FROM public.pessoas p WHERE p.id = ANY (v_pessoas);

  RETURN jsonb_build_object('inicio', v_ini, 'fim', v_ini + 6, 'hoje', public.bmg_hoje(),
                            'dias', (SELECT jsonb_agg(d::date ORDER BY d) FROM generate_series(v_ini, v_ini + 6, interval '1 day') d),
                            'so_proprio', v_so_proprio, 'pessoas', v_p, 'blocos', v_b);
END;
$function$;

-- ==============================================================================
-- 4. RPC de escrita: mover um bloco da Agenda
-- ==============================================================================
-- p_tipo  = tipo do bloco (turno, limpeza, revisao, inspecao, backlog, ocorrencia; prazo_fm/contrato → BMG130).
-- p_ref   = ref_id do bloco; p_dia = dia_original do bloco (o dia do plano antes de qualquer ajuste).
-- p_novo_dia / p_nova_pessoa / p_hora_inicio / p_hora_fim: vazio = não mudar (as horas só nos turnos).
-- p_ambito (só turno/limpeza): 'dia' = só este dia (bmg_agenda_ajustes) | 'serie' = toda a série (altera o plano).
-- Revisão/inspeção/backlog/ocorrência alteram o próprio registo pela função de gravar respetiva.
-- Devolve {ok, tipo, ref_id, ambito ('dia'|'serie'|'registo'), acao ('ajuste'|'ajuste_removido'|'serie'|'registo'|'sem_alteracoes')}.
CREATE FUNCTION public.bmg_mover_bloco(p_tipo text, p_ref uuid, p_dia date, p_novo_dia date, p_nova_pessoa uuid,
                                       p_ambito text DEFAULT 'serie', p_hora_inicio time DEFAULT NULL, p_hora_fim time DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_tipo text := lower(btrim(coalesce(p_tipo, '')));
  v_amb text := lower(btrim(coalesce(p_ambito, 'serie')));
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

  IF p_novo_dia IS NULL AND p_nova_pessoa IS NULL AND p_hora_inicio IS NULL AND p_hora_fim IS NULL THEN
    RETURN jsonb_build_object('ok', true, 'tipo', v_tipo, 'ref_id', p_ref,
                              'ambito', CASE WHEN v_tipo IN ('turno', 'limpeza') THEN v_amb ELSE 'registo' END, 'acao', 'sem_alteracoes');
  END IF;

  -- ---------------------------------------------------------------- só este dia (ajuste)
  IF v_tipo IN ('turno', 'limpeza') AND v_amb = 'dia' THEN
    SELECT * INTO v_a FROM public.bmg_agenda_ajustes WHERE tipo = v_tipo AND ref_id = p_ref AND dia_original = p_dia FOR UPDATE;
    v_dia    := coalesce(p_novo_dia, v_a.novo_dia, p_dia);
    v_pessoa := coalesce(p_nova_pessoa, v_a.nova_pessoa_id, v_pessoa_plano);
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
                                                  nova_hora_inicio, nova_hora_fim, cancelado, created_by, updated_by)
      VALUES (v_org, v_ed, v_tipo, p_ref, p_dia,
              CASE WHEN v_dia <> p_dia THEN v_dia END,
              CASE WHEN v_pessoa IS DISTINCT FROM v_pessoa_plano THEN v_pessoa END,
              CASE WHEN v_tipo = 'turno' AND (v_hi <> v_t.hora_inicio OR v_hf <> v_t.hora_fim) THEN v_hi END,
              CASE WHEN v_tipo = 'turno' AND (v_hi <> v_t.hora_inicio OR v_hf <> v_t.hora_fim) THEN v_hf END,
              false, auth.uid(), auth.uid())
      ON CONFLICT (tipo, ref_id, dia_original) DO UPDATE SET
        organization_id  = EXCLUDED.organization_id,
        edificio_id      = EXCLUDED.edificio_id,
        novo_dia         = EXCLUDED.novo_dia,
        nova_pessoa_id   = EXCLUDED.nova_pessoa_id,
        nova_hora_inicio = EXCLUDED.nova_hora_inicio,
        nova_hora_fim    = EXCLUDED.nova_hora_fim,
        cancelado        = false,
        updated_by       = auth.uid();
      v_acao := 'ajuste';
    END IF;

  -- ---------------------------------------------------------------- toda a série (altera o plano pela função de gravar)
  ELSIF v_tipo = 'turno' THEN
    v_p := jsonb_build_object('id', p_ref);
    IF p_novo_dia IS NOT NULL THEN v_p := v_p || jsonb_build_object('dia_semana', extract(isodow FROM p_novo_dia)::int); END IF;
    IF p_nova_pessoa IS NOT NULL THEN v_p := v_p || jsonb_build_object('pessoa_id', p_nova_pessoa); END IF;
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
-- 5. Privilégios das funções (como na Fase 4: a interna só para service_role)
-- ==============================================================================
DO $privs$
DECLARE
  r record;
BEGIN
  FOR r IN SELECT p.oid::regprocedure AS f, p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname IN ('bmg_agenda_blocos', 'bmg_ler_agenda', 'bmg_mover_bloco') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.f);
    IF r.proname <> 'bmg_agenda_blocos' THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', r.f);
    END IF;
  END LOOP;
END;
$privs$;

COMMIT;
