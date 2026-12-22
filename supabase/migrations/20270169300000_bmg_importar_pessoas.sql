-- ==============================================================================
-- 20270169300000 — BMG-Services, CRM → Pessoas, fase 2 (fatia D): «Importar contactos»
-- ==============================================================================
-- Parte das fatias A (20270169000000: tabelas, bmg_contacto_resolver, bmg_contacto_interno, normalização) e B (20270169100000:
-- bmg_contacto_exigir, bmg_contacto_ligar_manual, estilo de bmg_guardar_pessoa). Não toca em bmg_ler_pessoas.
--
-- RPC nova (SECURITY DEFINER, search_path '', EXECUTE só a authenticated/service_role):
--  · bmg_importar_pessoas(p_org, p_linhas, p_simular DEFAULT true)
--      p_linhas = [{ nome, email?, telefone?, entidade?, cargo?, notas?, edificio? (nome do edifício), papel? }] (máx. 1000).
--      p_simular = true (ou NULL): corre TUDO e desfaz no fim (nada fica gravado) → o plano para a pré-visualização é exatamente o
--      que a gravação fará. false: grava tudo na transação da chamada; as linhas com erro ficam de fora (cada linha num
--      subbloco), as outras gravam.
--      Devolve { simulado, total, criar, juntar, ignorar, erros, avisos, linhas: [{ linha (1-based), acao criar|juntar|ignorar|erro,
--      contacto_id?, edificio_id?, motivo? (ignorar/erro), aviso? (criar/juntar) }] } (chaves nulas omitidas em cada linha).
--
-- Permissões (sem chaves novas):
--  · a importação: bmg.comercial.editar OU bmg.edificios.editar na empresa, módulo Edifícios ativo (bmg_contacto_exigir) — senão
--    aborta (BMG001/BMG002/BMG003);
--  · ligar ao edifício: bmg.edificios.editar na empresa DONA do edifício — senão erro NA LINHA (BMG002), as outras seguem.
--
-- Regras por linha (por esta ordem):
--  1. não é objeto → erro; todos os campos vazios → ignorar («linha vazia», comum no fim dos CSV).
--  2. nome vazio, email inválido (bmg_contacto_email), comprimentos de bmg_guardar_pessoa (nome 200, telefone 40, entidade 200,
--     cargo 120, notas 4000) ou papel fora de decisor|administrador|gestor|condomino|porteiro|contacto → erro (BMG005).
--  3. colaborador das empresas BMG (bmg_contacto_interno, as mesmas regras de bmg_guardar_pessoa) → ignorar (BMG170).
--  4. edifício (se indicado): procurado pelo nome normalizado (bmg_contacto_norm: sem acentos, minúsculas, espaços) na carteira da
--     empresa (como bmg_ler_carteira: edifícios das empresas do âmbito ou com vínculo em vigor em bmg_edificio_orgs):
--       · dono = a empresa: um → liga; vários → o de nome exatamente igual, senão erro (BMG005, escrever o nome exato);
--       · só na carteira com outra dona (ex.: BMClean faz a limpeza de um edifício da BMGest) → erro BMG174 (a ligação exige a
--         mesma empresa na pessoa e no edifício, como em bmg_ligar_pessoa);
--       · não encontrado → DECISÃO: a pessoa cria-se/junta-se na mesma, sem ligação, com aviso «edifício não encontrado» (o
--         contacto vale por si; a ligação faz-se depois na ficha). Os erros de permissão / outra empresa / ambíguo, pelo
--         contrário, não gravam a linha: foi pedida uma ligação concreta que não se pode fazer.
--     papel sem edifício → aviso (não é usado; o papel é da ligação).
--  5. a pessoa: bmg_contacto_resolver (a junção do ecrã: email → telefone ≥ 6 dígitos → nome + entidade/edifício), p_atual NULL
--     → NUNCA é dona: na junção só se preenchem campos vazios (nome nunca muda); notas também só se vazias. Nova: origem
--     'importacao'. Os valores do ficheiro que ficaram de fora por a pessoa já ter outros vão no aviso («mantidos: …»).
--  6. repetida no próprio ficheiro: a linha cuja pessoa (depois da junção) já foi importada por uma linha anterior → ignorar
--     (BMG176, «repetida da linha N»), sem gravar nada dela (nem preencher campos nem ligar).
--  7. ligação: manual (origem_campo NULL) ao edifício com o papel (default 'contacto') por bmg_contacto_ligar_manual. Se já existe a
--     ligação manual do par, não se toca (não sobrescreve o papel) → aviso quando o papel do ficheiro é outro.
--  Na simulação, contacto_id só vem para pessoas que já existiam (as novas só existem depois de gravar).
--
-- Códigos novos: BMG176 linha repetida no ficheiro (só como motivo, nunca levantado para fora).
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção, depois de 20270169100000.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
DECLARE
  r record;
BEGIN
  IF to_regclass('public.bmg_contactos') IS NULL OR to_regclass('public.bmg_contacto_ligacoes') IS NULL
     OR to_regclass('public.bmg_edificios') IS NULL OR to_regclass('public.bmg_edificio_orgs') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam as tabelas das fatias A (20270169000000) / Fase 1.';
  END IF;
  IF to_regprocedure('public.bmg_pode(text, uuid)') IS NULL OR to_regprocedure('public.bmg_orgs_ambito(uuid)') IS NULL
     OR to_regprocedure('public.bmg_nome_curto(uuid)') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam auxiliares bmg_*.';
  END IF;
  -- as auxiliares de que esta função depende têm de ser as de 20270169000000 / 20270169100000 (definições vivas em 22/12/2026)
  FOR r IN SELECT * FROM (VALUES
      ('public.bmg_contacto_resolver(uuid, text, text, text, text, uuid[], text, text, boolean, uuid)', '1178a2e90f059160e3af1b77fb00975e'),
      ('public.bmg_contacto_interno(uuid, text, text, text)',  '9e2ebc9e6bc62a2e03b2a6d9b9e4fbe2'),
      ('public.bmg_contacto_exigir(uuid, text)',               '64fbca489ee67d0c2f2414587cc924c0'),
      ('public.bmg_contacto_ligar_manual(uuid, jsonb)',        '355888b2b213aba53c859951624c3173'),
      ('public.bmg_contacto_email(text)',                      '164b77f1d6a2228e21ecb31e3b8e8b5f'),
      ('public.bmg_contacto_norm(text)',                       '161698500f043dcb45735efa03773f93'),
      ('public.bmg_contacto_norm_tel(text)',                   '6dbf8a794f1fab25eab782d94e111311')) v(f, h)
  LOOP
    IF to_regprocedure(r.f) IS NULL THEN
      RAISE EXCEPTION 'G1: falta %.', r.f;
    END IF;
    IF (SELECT md5(p.prosrc) FROM pg_proc p WHERE p.oid = to_regprocedure(r.f)) IS DISTINCT FROM r.h THEN
      RAISE EXCEPTION 'G3: % mudou desde 20270169000000/20270169100000: rever bmg_importar_pessoas.', r.f;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'public.bmg_contactos'::regclass AND contype = 'c'
                    AND pg_get_constraintdef(oid) LIKE '%''importacao''%') THEN
    RAISE EXCEPTION 'G1: bmg_contactos.origem não aceita ''importacao''.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public' AND p.proname = 'bmg_importar_pessoas') THEN
    RAISE EXCEPTION 'G2: já existe bmg_importar_pessoas.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc WHERE prosrc ~ 'BMG176') THEN
    RAISE EXCEPTION 'G2: o código BMG176 já é usado por outra função.';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. bmg_importar_pessoas(p_org, p_linhas, p_simular)
-- ==============================================================================
CREATE FUNCTION public.bmg_importar_pessoas(p_org uuid, p_linhas jsonb, p_simular boolean DEFAULT true)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_sim     boolean := coalesce(p_simular, true);
  v_n       integer;
  v_antes   jsonb;                       -- ids das pessoas vivas da empresa antes da importação (criar vs juntar)
  v_eds     jsonb;                       -- carteira: nome normalizado → [{id, org, nome}] (as da empresa primeiro)
  v_vistos  jsonb := '{}'::jsonb;        -- contacto_id → linha que o importou (repetidas no ficheiro)
  v_res     jsonb[] := ARRAY[]::jsonb[];
  v_papeis  text[] := ARRAY['decisor', 'administrador', 'gestor', 'condomino', 'porteiro', 'contacto'];
  l         jsonb;
  i         integer;
  v_acao    text;
  v_motivo  text;
  v_avisos  text[];
  v_id      uuid;
  v_novo    boolean;
  v_dup     integer;
  v_nome    text;
  v_email_in text;
  v_email   text;
  v_tel     text;
  v_tn      text;
  v_ent     text;
  v_cargo   text;
  v_notas   text;
  v_ed_in   text;
  v_papel_in text;
  v_papel   text;
  v_ed      uuid;
  v_ed_org  uuid;
  v_ed_nome text;
  v_cand    jsonb;
  v_mesma   jsonb;
  v_lig_papel text;
  v_kept    text[];
  c public.bmg_contactos%ROWTYPE;
BEGIN
  PERFORM public.bmg_contacto_exigir(p_org, 'importar pessoas');
  IF jsonb_typeof(p_linhas) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'BMG005: p_linhas tem de ser uma lista de linhas.' USING ERRCODE = '22023';
  END IF;
  v_n := jsonb_array_length(p_linhas);
  IF v_n > 1000 THEN
    RAISE EXCEPTION 'BMG005: no máximo 1000 linhas por importação (o ficheiro tem %).', v_n USING ERRCODE = '22023';
  END IF;

  SELECT coalesce(jsonb_object_agg(x.id::text, true), '{}'::jsonb) INTO v_antes
    FROM public.bmg_contactos x WHERE x.organization_id = p_org AND x.deleted_at IS NULL;
  -- a carteira da empresa (as mesmas empresas de bmg_ler_carteira: o âmbito; vínculos em vigor em bmg_edificio_orgs)
  SELECT coalesce(jsonb_object_agg(z.k, z.v), '{}'::jsonb) INTO v_eds
    FROM (SELECT public.bmg_contacto_norm(e.nome) AS k,
                 jsonb_agg(jsonb_build_object('id', e.id, 'org', e.organization_id, 'nome', e.nome)
                           ORDER BY (e.organization_id = p_org) DESC, e.nome, e.id) AS v
            FROM public.bmg_edificios e
           WHERE e.deleted_at IS NULL
             AND (e.organization_id IN (SELECT public.bmg_orgs_ambito(p_org))
                  OR EXISTS (SELECT 1 FROM public.bmg_edificio_orgs eo
                              WHERE eo.edificio_id = e.id AND eo.organization_id IN (SELECT public.bmg_orgs_ambito(p_org))
                                AND (eo.ate IS NULL OR eo.ate >= current_date)))
           GROUP BY 1) z;

  -- Simulação: tudo corre e no fim levanta-se 'BMGSM' para desfazer (as variáveis PL/pgSQL não voltam atrás)
  BEGIN
    FOR i IN 0 .. v_n - 1 LOOP
      l := p_linhas -> i;
      v_acao := NULL; v_motivo := NULL; v_avisos := ARRAY[]::text[]; v_id := NULL; v_novo := NULL;
      v_ed := NULL; v_ed_org := NULL; v_ed_nome := NULL;

      <<linha>>
      BEGIN
        -- 1. forma
        IF jsonb_typeof(l) IS DISTINCT FROM 'object' THEN
          v_acao := 'erro'; v_motivo := 'BMG005: a linha não é um objeto { nome, email, telefone, … }.';
          EXIT linha;
        END IF;
        v_nome     := nullif(btrim(l ->> 'nome'), '');
        v_email_in := nullif(btrim(l ->> 'email'), '');
        v_tel      := nullif(btrim(l ->> 'telefone'), '');
        v_ent      := nullif(btrim(l ->> 'entidade'), '');
        v_cargo    := nullif(btrim(l ->> 'cargo'), '');
        v_notas    := nullif(btrim(l ->> 'notas'), '');
        v_ed_in    := nullif(btrim(l ->> 'edificio'), '');
        v_papel_in := nullif(lower(btrim(l ->> 'papel')), '');
        IF num_nonnulls(v_nome, v_email_in, v_tel, v_ent, v_cargo, v_notas, v_ed_in, v_papel_in) = 0 THEN
          v_acao := 'ignorar'; v_motivo := 'Linha vazia.';
          EXIT linha;
        END IF;

        -- 2. validação (as regras de bmg_guardar_pessoa)
        v_email := public.bmg_contacto_email(v_email_in);
        v_motivo := CASE
          WHEN v_nome IS NULL THEN 'BMG005: nome é obrigatório.'
          WHEN v_email_in IS NOT NULL AND v_email IS NULL THEN format('BMG005: email inválido («%s»).', left(v_email_in, 80))
          WHEN length(v_nome) > 200 THEN 'BMG005: o nome tem no máximo 200 caracteres.'
          WHEN length(v_tel) > 40 THEN 'BMG005: o telefone tem no máximo 40 caracteres.'
          WHEN length(v_ent) > 200 THEN 'BMG005: a entidade tem no máximo 200 caracteres.'
          WHEN length(v_cargo) > 120 THEN 'BMG005: o cargo tem no máximo 120 caracteres.'
          WHEN length(v_notas) > 4000 THEN 'BMG005: as notas têm no máximo 4000 caracteres.'
          WHEN v_papel_in IS NOT NULL AND NOT (v_papel_in = ANY (v_papeis))
            THEN format('BMG005: papel inválido («%s»): decisor, administrador, gestor, condomino, porteiro ou contacto.', left(v_papel_in, 40))
        END;
        IF v_motivo IS NOT NULL THEN v_acao := 'erro'; EXIT linha; END IF;
        v_papel := coalesce(v_papel_in, 'contacto');
        v_tn := public.bmg_contacto_norm_tel(v_tel);

        -- 3. colaborador das empresas BMG
        IF public.bmg_contacto_interno(p_org, v_email, v_tel, v_nome) THEN
          v_acao := 'ignorar';
          v_motivo := format('BMG170: «%s» é colaborador das empresas BMG (pelo %s): as Pessoas são só dos clientes.', v_nome,
                             CASE WHEN v_email IS NOT NULL THEN 'email' WHEN length(v_tn) >= 6 THEN 'telefone' ELSE 'nome' END);
          EXIT linha;
        END IF;

        -- 4. edifício
        IF v_ed_in IS NOT NULL THEN
          v_cand := v_eds -> public.bmg_contacto_norm(v_ed_in);
          SELECT coalesce(jsonb_agg(x), '[]'::jsonb) INTO v_mesma
            FROM jsonb_array_elements(coalesce(v_cand, '[]'::jsonb)) x WHERE (x ->> 'org')::uuid = p_org;
          IF jsonb_array_length(v_mesma) > 1 THEN
            SELECT x INTO v_mesma FROM jsonb_array_elements(v_mesma) x WHERE x ->> 'nome' = v_ed_in LIMIT 1;
            IF v_mesma IS NULL THEN
              v_acao := 'erro';
              v_motivo := format('BMG005: há %s edifícios com o nome «%s» na carteira: escreva o nome exatamente como na ficha.',
                                 jsonb_array_length(v_eds -> public.bmg_contacto_norm(v_ed_in)), v_ed_in);
              EXIT linha;
            END IF;
          ELSIF jsonb_array_length(v_mesma) = 1 THEN
            v_mesma := v_mesma -> 0;
          ELSE
            v_mesma := NULL;
          END IF;
          IF v_mesma IS NOT NULL THEN
            v_ed := (v_mesma ->> 'id')::uuid; v_ed_org := p_org; v_ed_nome := v_mesma ->> 'nome';
            IF NOT public.bmg_pode('bmg.edificios.editar', v_ed_org) THEN
              v_acao := 'erro';
              v_motivo := format('BMG002: Sem permissão para ligar pessoas ao edifício «%s» (é preciso editar edifícios em %s).',
                                 v_ed_nome, coalesce(public.bmg_nome_curto(v_ed_org), 'a empresa dona'));
              EXIT linha;
            END IF;
          ELSIF jsonb_array_length(coalesce(v_cand, '[]'::jsonb)) > 0 THEN
            v_ed := (v_cand -> 0 ->> 'id')::uuid; v_ed_nome := v_cand -> 0 ->> 'nome';
            v_acao := 'erro';
            v_motivo := format('BMG174: O edifício «%s» é de outra empresa (%s): a pessoa só se liga a edifícios da empresa dela.',
                               v_ed_nome, coalesce(public.bmg_nome_curto((v_cand -> 0 ->> 'org')::uuid), 'outra empresa'));
            EXIT linha;
          ELSE
            v_avisos := v_avisos || format('Edifício «%s» não encontrado na carteira: a pessoa fica sem ligação.', v_ed_in);
          END IF;
        ELSIF v_papel_in IS NOT NULL THEN
          v_avisos := v_avisos || 'Papel sem edifício: não é usado (o papel é da ligação a um edifício).'::text;
        END IF;

        -- 5–7. gravar (subbloco: um erro inesperado ou a repetida desfazem só esta linha)
        BEGIN
          v_id := public.bmg_contacto_resolver(p_org, v_nome, v_email, v_tel, v_ent,
                                               CASE WHEN v_ed IS NOT NULL THEN ARRAY[v_ed] END, v_cargo, 'importacao', false, NULL);
          IF v_vistos ? v_id::text THEN
            v_dup := (v_vistos ->> v_id::text)::integer;
            RAISE EXCEPTION 'repetida' USING ERRCODE = 'BMGRP';
          END IF;
          v_novo := NOT (v_antes ? v_id::text);
          IF v_notas IS NOT NULL THEN
            UPDATE public.bmg_contactos x SET notas = v_notas, updated_by = auth.uid() WHERE x.id = v_id AND x.notas IS NULL;
          END IF;
          IF v_ed IS NOT NULL THEN
            SELECT lg.papel INTO v_lig_papel FROM public.bmg_contacto_ligacoes lg
             WHERE lg.contacto_id = v_id AND lg.edificio_id = v_ed AND lg.origem_campo IS NULL;
            IF FOUND THEN
              IF v_lig_papel IS DISTINCT FROM v_papel THEN
                v_avisos := v_avisos || format('Já estava ligada ao edifício «%s» como %s: o papel não foi alterado.', v_ed_nome, v_lig_papel);
              END IF;
            ELSE
              PERFORM public.bmg_contacto_ligar_manual(v_id, jsonb_build_object('edificio_id', v_ed, 'papel', v_papel));
            END IF;
          END IF;
          IF NOT v_novo THEN
            SELECT * INTO c FROM public.bmg_contactos x WHERE x.id = v_id;
            v_kept := ARRAY[]::text[];
            IF c.nome_norm IS DISTINCT FROM public.bmg_contacto_norm(v_nome) THEN v_kept := v_kept || 'nome'::text; END IF;
            IF v_email IS NOT NULL AND c.email IS DISTINCT FROM v_email THEN v_kept := v_kept || 'email'::text; END IF;
            IF length(v_tn) >= 6 AND c.telefone_norm IS DISTINCT FROM v_tn THEN v_kept := v_kept || 'telefone'::text; END IF;
            IF v_ent IS NOT NULL AND c.entidade_norm IS DISTINCT FROM public.bmg_contacto_norm(v_ent) THEN v_kept := v_kept || 'entidade'::text; END IF;
            IF v_cargo IS NOT NULL AND public.bmg_contacto_norm(c.cargo) IS DISTINCT FROM public.bmg_contacto_norm(v_cargo) THEN
              v_kept := v_kept || 'cargo'::text;
            END IF;
            IF v_notas IS NOT NULL AND c.notas IS DISTINCT FROM v_notas THEN v_kept := v_kept || 'notas'::text; END IF;
            IF cardinality(v_kept) > 0 THEN
              v_avisos := v_avisos || format('Junta-se a «%s», que já tinha outros valores (mantidos): %s.', c.nome, array_to_string(v_kept, ', '));
            END IF;
          END IF;
          v_vistos := v_vistos || jsonb_build_object(v_id::text, i + 1);
          v_acao := CASE WHEN v_novo THEN 'criar' ELSE 'juntar' END;
        EXCEPTION
          WHEN SQLSTATE 'BMGRP' THEN
            v_acao := 'ignorar'; v_avisos := ARRAY[]::text[];
            v_motivo := format('BMG176: repetida da linha %s (a mesma pessoa no ficheiro).', v_dup);
          WHEN OTHERS THEN
            v_acao := 'erro'; v_avisos := ARRAY[]::text[]; v_id := NULL;
            v_motivo := SQLERRM;
        END;
      END linha;

      v_res := array_append(v_res, jsonb_strip_nulls(jsonb_build_object(
        'linha', i + 1, 'acao', v_acao,
        'contacto_id', CASE WHEN v_id IS NOT NULL AND (NOT v_sim OR v_antes ? v_id::text) THEN v_id END,
        'edificio_id', v_ed,
        'motivo', v_motivo,
        'aviso', nullif(array_to_string(v_avisos, ' '), ''))));
    END LOOP;

    IF v_sim THEN
      RAISE EXCEPTION 'simulação: desfazer' USING ERRCODE = 'BMGSM';
    END IF;
  EXCEPTION WHEN SQLSTATE 'BMGSM' THEN
    NULL;   -- desfeito: nada da simulação fica
  END;

  RETURN (SELECT jsonb_build_object(
            'simulado', v_sim,
            'total', v_n,
            'criar',   count(*) FILTER (WHERE x ->> 'acao' = 'criar'),
            'juntar',  count(*) FILTER (WHERE x ->> 'acao' = 'juntar'),
            'ignorar', count(*) FILTER (WHERE x ->> 'acao' = 'ignorar'),
            'erros',   count(*) FILTER (WHERE x ->> 'acao' = 'erro'),
            'avisos',  count(*) FILTER (WHERE x ? 'aviso'),
            'linhas',  coalesce(jsonb_agg(x ORDER BY (x ->> 'linha')::integer), '[]'::jsonb))
            FROM unnest(v_res) x);
END;
$function$;

COMMENT ON FUNCTION public.bmg_importar_pessoas(uuid, jsonb, boolean) IS
  'BMG CRM → Pessoas: importa até 1000 pessoas (nome, email, telefone, entidade, cargo, notas, edificio, papel). p_simular=true (default) devolve o plano sem gravar; false grava (linhas com erro ficam de fora). Junção de bmg_contacto_resolver, só preenche vazios.';

-- ==============================================================================
-- 2. Privilégios
-- ==============================================================================
REVOKE ALL ON FUNCTION public.bmg_importar_pessoas(uuid, jsonb, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_importar_pessoas(uuid, jsonb, boolean) TO authenticated, service_role;

-- ==============================================================================
-- 3. Verificação final
-- ==============================================================================
DO $verificar$
BEGIN
  IF NOT has_function_privilege('authenticated', 'public.bmg_importar_pessoas(uuid, jsonb, boolean)', 'EXECUTE')
     OR has_function_privilege('anon', 'public.bmg_importar_pessoas(uuid, jsonb, boolean)', 'EXECUTE')
     OR NOT (SELECT prosecdef FROM pg_proc WHERE oid = 'public.bmg_importar_pessoas(uuid, jsonb, boolean)'::regprocedure) THEN
    RAISE EXCEPTION 'V1: privilégios/SECURITY DEFINER errados em bmg_importar_pessoas.';
  END IF;
END;
$verificar$;

COMMIT;
