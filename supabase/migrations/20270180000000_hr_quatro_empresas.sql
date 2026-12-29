-- ==============================================================================
-- 20270180000000 — RH: o que o «BMG 45» e o «BMG 46» deviam ter posto nas quatro empresas da BMG (29/12/2026)
-- ==============================================================================
-- Os dois procuravam as empresas por um identificador que só existe na cópia de ensaio: as tabelas e as funções ficaram bem, mas nenhuma das
-- quatro empresas recebeu a sua parte. Aqui procuram-se pelo nome (BMG Services Beta, BMClean Beta, BM24 Beta, BMConcierge Beta).
-- 1. Baixa médica, licença parental e doença de um familiar deixam de ser pagas pela empresa.
-- 2. Os códigos que pagam as horas extra, o feriado e o descanso, onde faltam. Só contam horas extra confirmadas, a partir de 01/12/2026.
-- 3. Quem tem 50 % em dia de trabalho fica com 75 % nas horas seguintes (versão nova da regra; a de antes fica no histórico).
-- 4. Os avisos ficam ligados, com a caixa de envio da BMG Services, e entram os conjuntos de farda e equipamento.
-- 5. Trocar um horário que começa hoje ou mais tarde: a base recusava sempre retirar o antigo (a leitura só mostra linhas vivas, e retirar uma
--    linha tira-a da vista). Passa a fazer-se por uma função, com a mesma permissão e as mesmas regras do histórico.
-- Não apaga nada e pode correr duas vezes. SÓ PARA A BASE DE TESTE (uetjghdkwbywbftedtth). NUNCA a produção (tzbfgw...).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

CREATE TEMP TABLE bmg47 ON COMMIT DROP AS
SELECT o.id, o.name AS nome FROM public.anew_organizations o
 WHERE o.name IN ('BMG Services Beta', 'BMClean Beta', 'BM24 Beta', 'BMConcierge Beta') AND o.deleted_at IS NULL AND o.metadata ->> 'beta' = 'true';

DO $guardas$
BEGIN
  IF (SELECT count(*) FROM bmg47) <> 4 OR (SELECT count(DISTINCT nome) FROM bmg47) <> 4 THEN
    RAISE EXCEPTION 'G1: esperava as quatro empresas da BMG e encontrei: %. Nada foi alterado.', (SELECT coalesce(string_agg(nome, ', ' ORDER BY nome), 'nenhuma') FROM bmg47);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'hr_regras_salariais' AND column_name = 'he_pct_dia_util_seguintes') THEN
    RAISE EXCEPTION 'G2: falta correr primeiro o «BMG 45». Nada foi alterado.';
  END IF;
  IF to_regclass('public.hr_rh_config') IS NULL OR to_regclass('public.hr_kits_equipamento') IS NULL THEN
    RAISE EXCEPTION 'G3: falta correr primeiro o «BMG 46». Nada foi alterado.';
  END IF;
END;
$guardas$;

-- Cópia do que muda de valor (só da primeira vez).
CREATE SCHEMA IF NOT EXISTS copias;
CREATE TABLE IF NOT EXISTS copias.bmg47_ausencias_tipos_2026_12_29 AS
SELECT t.* FROM public.hr_ausencias_tipos t JOIN bmg47 e ON e.id = t.organization_id WHERE t.codigo IN ('BAIXA_MEDICA', 'LICENCA_PARENTAL', 'DOENCA_FAMILIAR');
CREATE TABLE IF NOT EXISTS copias.bmg47_horas_extra_config_2026_12_29 AS
SELECT c.* FROM public.hr_horas_extra_config c JOIN bmg47 e ON e.id = c.organization_id;
REVOKE ALL ON copias.bmg47_ausencias_tipos_2026_12_29, copias.bmg47_horas_extra_config_2026_12_29 FROM PUBLIC, anon, authenticated;

DO $bmg$
DECLARE v_org record; v_regra record; v_desde constant date := DATE '2026-12-01'; v_autor uuid; v_auth uuid; v_fechado date;
BEGIN
  FOR v_org IN SELECT e.id, e.nome FROM bmg47 e ORDER BY e.nome
  LOOP
    -- Quem paga estes dias é a Segurança Social.
    UPDATE public.hr_ausencias_tipos t SET remunerada = false
     WHERE t.organization_id = v_org.id AND t.deleted_at IS NULL AND t.remunerada
       AND t.codigo IN ('BAIXA_MEDICA', 'LICENCA_PARENTAL', 'DOENCA_FAMILIAR');

    -- A percentagem que conta é a das regras salariais; a do código é só a de origem.
    INSERT INTO public.hr_codigos_processamento (organization_id, codigo, nome, descricao, activo, modo_calculo, percentagem, origem_automatica)
    SELECT v_org.id, c.codigo, c.nome, c.descricao, true, 'percentagem_hora_normal', c.pct, c.origem
      FROM (VALUES
        ('HEX', 'Horas extra em dia de trabalho', 'Paga a hora mais a percentagem das regras salariais.', 50::numeric, 'horas_extra'),
        ('HEF', 'Trabalho em dia feriado',        'Paga a hora mais a percentagem das regras salariais.', 100::numeric, 'feriado_trabalhado'),
        ('HED', 'Trabalho em dia de descanso',    'Paga a hora mais a percentagem das regras salariais.', 100::numeric, 'descanso_trabalhado')
      ) AS c(codigo, nome, descricao, pct, origem)
     WHERE NOT EXISTS (SELECT 1 FROM public.hr_codigos_processamento x
                        WHERE x.organization_id = v_org.id AND ((x.activo AND x.origem_automatica = c.origem) OR lower(btrim(x.codigo)) = lower(c.codigo)));

    -- Fica registado em nome de quem corre este ficheiro: o Rúben, ou quem gere a assiduidade desta empresa.
    SELECT u.id, u.auth_user_id INTO v_autor, v_auth FROM public.anew_users u
     WHERE u.deleted_at IS NULL AND u.auth_user_id IS NOT NULL AND public.has_anew_permission_in_org(u.auth_user_id, 'hr.assiduidade.gerir', v_org.id)
     ORDER BY (lower(u.name) LIKE 'rúben%' OR lower(u.name) LIKE 'ruben%') DESC, u.created_at, u.id LIMIT 1;
    IF v_autor IS NULL THEN
      RAISE EXCEPTION 'G4: ninguém gere a assiduidade de %. Nada foi alterado.', v_org.nome;
    END IF;
    SELECT max(pp.data_fim) INTO v_fechado FROM public.hr_periodos_processamento pp WHERE pp.organization_id = v_org.id AND pp.estado = 'fechado';

    -- Horas seguintes a 75 %: só na regra em vigor com 50 % e sem nada escolhido, e nunca dentro de uma folha fechada.
    SELECT r.id, r.valido_de, r.he_pct_dia_util, r.he_pct_dia_util_seguintes INTO v_regra FROM public.hr_regras_salariais r
     WHERE r.organization_id = v_org.id AND r.substituida_em IS NULL AND r.valido_ate IS NULL ORDER BY r.valido_de DESC LIMIT 1;
    IF FOUND AND v_regra.he_pct_dia_util = 50 AND v_regra.he_pct_dia_util_seguintes IS NULL THEN
      PERFORM public.hr_regras_salariais_guardar_core(v_org.id, greatest(v_regra.valido_de, v_fechado + 1),
        (public.hr_regras_salariais_json(v_regra.id, false) - ARRAY['id', 'valido_de', 'valido_ate', 'criada_em', 'criada_por_nome', 'substituida_em'])
          || jsonb_build_object('he_pct_dia_util_seguintes', 75), v_autor);
    END IF;

    -- Só contam as horas extra confirmadas. Não mexe em quem já escolheu, nem numa folha fechada.
    IF NOT EXISTS (SELECT 1 FROM public.hr_horas_extra_config c WHERE c.organization_id = v_org.id AND c.aprovacao_conta_desde IS NOT NULL)
       AND (v_fechado IS NULL OR v_fechado < v_desde) THEN
      INSERT INTO public.hr_horas_extra_config (organization_id, aprovacao_conta_desde, updated_by) VALUES (v_org.id, v_desde, v_autor)
      ON CONFLICT (organization_id) DO UPDATE SET aprovacao_conta_desde = EXCLUDED.aprovacao_conta_desde, updated_by = EXCLUDED.updated_by, updated_at = now();
      INSERT INTO public.pessoas_horas_extra_eventos (organization_id, pessoa_id, hora_extra_id, acao, ator_auth_uid, ator_id, dados)
      VALUES (v_org.id, NULL, NULL, 'config_alterada', v_auth, v_autor, jsonb_build_object('campo', 'aprovacao_conta_desde', 'antes', NULL, 'depois', v_desde));
    END IF;
  END LOOP;
END;
$bmg$;

-- Avisos: a caixa de envio é a da BMG Services. Se alguém já gravou a configuração, fica a dessa pessoa e só entra a caixa que faltar.
INSERT INTO public.hr_rh_config (organization_id, smtp_organization_id)
SELECT e.id, CASE WHEN e.nome <> 'BMG Services Beta' THEN (SELECT m.id FROM bmg47 m WHERE m.nome = 'BMG Services Beta') END FROM bmg47 e
ON CONFLICT (organization_id) DO UPDATE SET smtp_organization_id = EXCLUDED.smtp_organization_id
  WHERE hr_rh_config.smtp_organization_id IS NULL AND EXCLUDED.smtp_organization_id IS NOT NULL;

INSERT INTO public.hr_kits_equipamento (organization_id, nome, itens, documentos)
SELECT e.id, k.nome, k.itens::jsonb, k.docs FROM (VALUES
  ('BMG Services Beta', 'Gestores', '[{"tipo":"telemovel","descricao":"Telemóvel com cartão e carregador"},{"tipo":"portatil","descricao":"Computador e carregador"},{"tipo":"outro","descricao":"Fundo de maneio"},{"tipo":"viatura","descricao":"Carro"},{"tipo":"outro","descricao":"Cartão frota"},{"tipo":"outro","descricao":"Via Verde"}]', ARRAY['Declaração de viatura', 'Declaração de entrega de equipamento']),
  ('BMG Services Beta', 'Responsáveis de departamento', '[{"tipo":"portatil","descricao":"Computador e carregador"},{"tipo":"telemovel","descricao":"Telemóvel com cartão e carregador"}]', ARRAY['Declaração de entrega de equipamento']),
  ('BMClean Beta', 'Técnicas de limpeza e lavadores de vidros', '[{"tipo":"fardamento","descricao":"T-shirt"},{"tipo":"fardamento","descricao":"Casaco polar"},{"tipo":"fardamento","descricao":"Blusa de frio de manga comprida"},{"tipo":"fardamento","descricao":"Túnica e calças (só para quem usa)"}]', ARRAY['Termo de responsabilidade', 'Normas de vestuário', 'Declaração de entrega de farda']),
  ('BMClean Beta', 'Encarregadas', '[{"tipo":"telemovel","descricao":"Telemóvel com cartão e carregador"},{"tipo":"outro","descricao":"Fundo de maneio"}]', ARRAY['Declaração de entrega de equipamento']),
  ('BM24 Beta', 'Todas as categorias', '[{"tipo":"fardamento","descricao":"Farda da função"},{"tipo":"outro","descricao":"Cartão refeição"}]', ARRAY['Declaração de entrega de farda']),
  ('BMConcierge Beta', 'Gestor de concierge', '[{"tipo":"telemovel","descricao":"Telemóvel com cartão e carregador"},{"tipo":"portatil","descricao":"Computador e carregador"},{"tipo":"outro","descricao":"Fundo de maneio"},{"tipo":"viatura","descricao":"Carro"},{"tipo":"outro","descricao":"Cartão frota"},{"tipo":"outro","descricao":"Via Verde"}]', ARRAY['Declaração de viatura', 'Declaração de entrega de equipamento']),
  ('BMConcierge Beta', 'Técnicos de portaria', '[{"tipo":"fardamento","descricao":"Camisa"},{"tipo":"fardamento","descricao":"Calças"},{"tipo":"fardamento","descricao":"Blazer"}]', ARRAY['Declaração de entrega de farda'])
) k(empresa, nome, itens, docs) JOIN bmg47 e ON e.nome = k.empresa
 WHERE NOT EXISTS (SELECT 1 FROM public.hr_kits_equipamento x WHERE x.organization_id = e.id AND lower(btrim(x.nome)) = lower(k.nome));

-- Retirar (ou repor) uma linha do horário. As regras do histórico continuam no trigger: o que já decorreu, ou já começou, não se retira.
CREATE OR REPLACE FUNCTION public.rpc_hr_planeado_retirar(_id uuid, _repor boolean DEFAULT false) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $f$
DECLARE v_org uuid; v_autor uuid;
BEGIN
  SELECT h.organization_id INTO v_org FROM public.pessoas_horario_planeado h WHERE h.id = _id;
  IF auth.uid() IS NULL OR v_org IS NULL OR NOT public.has_anew_permission_in_org(auth.uid(), 'hr.pessoas.horario.edit', v_org) THEN
    RAISE EXCEPTION 'horario_planeado_sem_permissao: não pode alterar este horário.' USING ERRCODE = '42501';
  END IF;
  SELECT u.id INTO v_autor FROM public.anew_users u WHERE u.auth_user_id = auth.uid() LIMIT 1;
  UPDATE public.pessoas_horario_planeado h
     SET deleted_at = CASE WHEN _repor THEN NULL ELSE pg_catalog.now() END, deleted_by = CASE WHEN _repor THEN NULL ELSE v_autor END, updated_by = v_autor
   WHERE h.id = _id AND (h.deleted_at IS NOT NULL) = coalesce(_repor, false);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'horario_planeado_ja_alterado: esta linha do horário já foi alterada. Atualize a página.' USING ERRCODE = 'P0002';
  END IF;
END;
$f$;
COMMENT ON FUNCTION public.rpc_hr_planeado_retirar(uuid, boolean) IS
'Retira (ou repõe) uma linha do horário planeado. Existe porque a política de leitura só mostra linhas vivas e recusa o UPDATE direto. Pede hr.pessoas.horario.edit. Desde 20270180000000.';
REVOKE ALL ON FUNCTION public.rpc_hr_planeado_retirar(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_hr_planeado_retirar(uuid, boolean) TO authenticated, service_role;

DO $verificar$
DECLARE v_falta text;
BEGIN
  SELECT string_agg(e.nome, ', ' ORDER BY e.nome) INTO v_falta FROM bmg47 e
   WHERE NOT EXISTS (SELECT 1 FROM public.hr_rh_config c WHERE c.organization_id = e.id)
      OR NOT EXISTS (SELECT 1 FROM public.hr_kits_equipamento k WHERE k.organization_id = e.id)
      OR (SELECT count(DISTINCT x.origem_automatica) FROM public.hr_codigos_processamento x
           WHERE x.organization_id = e.id AND x.activo AND x.origem_automatica IN ('horas_extra', 'feriado_trabalhado', 'descanso_trabalhado')) < 3
      OR EXISTS (SELECT 1 FROM public.hr_ausencias_tipos t WHERE t.organization_id = e.id AND t.deleted_at IS NULL AND t.remunerada
                  AND t.codigo IN ('BAIXA_MEDICA', 'LICENCA_PARENTAL', 'DOENCA_FAMILIAR'));
  IF v_falta IS NOT NULL THEN RAISE EXCEPTION 'V1: ficou alguma coisa por pôr em: %. Nada foi alterado.', v_falta; END IF;
END;
$verificar$;

-- O que ficou em cada empresa.
SELECT e.nome AS empresa,
       (SELECT count(*) FROM public.hr_codigos_processamento x WHERE x.organization_id = e.id AND x.activo AND x.origem_automatica IS NOT NULL) AS codigos_automaticos,
       (SELECT c.aprovacao_conta_desde FROM public.hr_horas_extra_config c WHERE c.organization_id = e.id) AS horas_confirmadas_desde,
       (SELECT r.he_pct_dia_util || ' / ' || coalesce(r.he_pct_dia_util_seguintes::text, '-') FROM public.hr_regras_salariais r
         WHERE r.organization_id = e.id AND r.substituida_em IS NULL AND r.valido_ate IS NULL ORDER BY r.valido_de DESC LIMIT 1) AS horas_extra_pct,
       (SELECT count(*) FROM public.hr_kits_equipamento k WHERE k.organization_id = e.id) AS conjuntos,
       EXISTS (SELECT 1 FROM public.hr_rh_config c WHERE c.organization_id = e.id AND c.emails_ativos) AS avisos_por_email
  FROM bmg47 e ORDER BY e.nome;

NOTIFY pgrst, 'reload schema';
COMMIT;
