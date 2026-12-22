-- ==============================================================================
-- 20270169100000 — BMG-Services, CRM → Pessoas, fase 2 (fatia B): escrita das pessoas, ligações e registos de contacto
-- ==============================================================================
-- Parte da fatia A (20270169000000: bmg_contactos, bmg_contacto_ligacoes, bmg_contacto_registos, gatilhos e bmg_ler_pessoas).
--
-- RPC novas (SECURITY DEFINER, search_path '', devolvem jsonb, EXECUTE só a authenticated/service_role):
--  · bmg_guardar_pessoa(p_dados)    criar (sem id, origem 'manual') ou editar (com id) nome, email, telefone, entidade, cargo, notas;
--                                   opcional p_dados.ligar = { oportunidade_id | edificio_id, papel, influencia?, nota? }.
--  · bmg_ligar_pessoa(p_dados)      cria/atualiza a ligação MANUAL (origem_campo NULL) da pessoa a uma lead ou edifício.
--  · bmg_desligar_pessoa(p_ligacao) apaga uma ligação manual (ou a cópia 'lead.ganha'); as de campo recusam.
--  · bmg_registar_contacto(p_dados) um contacto feito (canal, quando, resumo, próximo passo), geral ou sobre uma lead/edifício ligado.
--  · bmg_apagar_pessoa(p_id)        soft delete (deleted_at), só sem ligações de campo vivas nem acesso ao portal em vigor.
-- Auxiliares internas (sem EXECUTE para clientes): bmg_contacto_exigir, bmg_contacto_obter, bmg_contacto_alvo, bmg_contacto_ligar_manual.
-- bmg_ler_pessoas: CREATE OR REPLACE a partir da definição VIVA (md5 do prosrc 5803abf5535773ef5dd1e71b86221834 = 20270169000000) com
--   só um acréscimo em cada ligação: 'manual' { id, papel, influencia, nota } (a ligação manual do par, para editar/desligar) e
--   'pode_editar' (lead: bmg.comercial.editar na empresa da lead com o módulo comercial; edifício: bmg.edificios.editar na dona);
--   na ligação a lead também decisor_cargo, edificio_id e edificio_nome (o edifício em que a lead ganha se tornou); e por pessoa
--   'eventos' [{em, tipo, texto, tom marco|contacto|portal|ocorrencia}] (o que o ecrã antigo mostrava — pessoasBmg.ts registoDeLead/
--   registoDePortal — mais os contactos registados) e 'entidades' (todas, sem repetidos). As mesmas permissões por ligação: eventos
--   de lead só com bmg.comercial.ver, do portal só com bmg.portal.gerir, registos só os visíveis.
--
-- Permissões (sem chaves novas; as de bmg_guardar_lead / bmg_guardar_edificio):
--  · dados da pessoa (criar, editar, registo geral, apagar): bmg.comercial.editar OU bmg.edificios.editar na empresa da pessoa
--    (= pode_editar de bmg_ler_pessoas);
--  · tudo o que toca numa lead (ligar, desligar, registo sobre a lead, apagar com ligação manual a leads): bmg.comercial.editar na
--    empresa da lead, com o módulo comercial (bmg_op_obter);
--  · tudo o que toca num edifício: bmg.edificios.editar na empresa dona do edifício (como bmg_guardar_edificio).
--  As ligações exigem a mesma empresa na pessoa e no alvo (chaves (id, organization_id) da fatia A) → BMG174.
--
-- Decisões (ver também os comentários de cada função):
--  · Ligação manual vs de campo: bmg_ligar_pessoa escreve SEMPRE a linha manual do par e nunca toca nas de campo (os gatilhos são
--    donos delas e reescreveriam o papel na próxima edição da lead/edifício). Como bmg_ler_pessoas mostra o papel mais forte das
--    origens, a ligação manual pode SUBIR o papel mas não o descer abaixo do que o campo dá (para isso muda-se a função na lead /
--    o administrador no edifício). A RPC devolve papel_efetivo para o ecrã avisar.
--  · 'lead.ganha' (cópia feita ao ganhar a lead) não tem campo na fonte que a mantenha: desliga-se e apaga-se como a manual.
--  · Edições manuais e gatilhos (bmg_contacto_resolver): uma fonte só reescreve nome/email/telefone/cargo da pessoa quando é «dona»
--    (foi ela que a criou — origem — E é o mesmo campo — p_atual). Logo: (a) pessoas criadas aqui (origem 'manual') NUNCA são
--    reescritas pelas fontes (só se preenchem campos vazios) nem apagadas como órfãs; (b) numa pessoa criada por uma lead/edifício/
--    portal, a edição manual é SOBRESCRITA da próxima vez que os campos de contacto dessa fonte mudarem (aceite: a fonte continua a
--    ser a verdade desses campos). Se a edição manual mudou o email e a lead ficou com o antigo, a lead pode até criar outra pessoa
--    com o email antigo e a editada, se ficar sem nada (sem notas, registos ou outras ligações), sai como órfã.
--  · Email duplicado na empresa → BMG171 com DETAIL = id da pessoa existente (para o ecrã oferecer «abrir»).
--  · Colaborador das empresas BMG (bmg_contacto_interno, as mesmas regras da sincronização) → BMG170, ao criar e ao mudar nome/email/
--    telefone.
--  · Apagar: recusa com ligações de campo (lead.contacto/edificio.*) a leads/edifícios vivos e com acesso ao portal em vigor (não
--    revogado nem anonimizado). As ligações manuais, 'lead.ganha' e 'portal' saem; os registos ficam (com a pessoa apagada).
--  · Registo: em não pode ser futuro (tolerância de 5 minutos para o relógio do browser); proximo_em não antes do dia do contacto.
--
-- Códigos novos: BMG170 colaborador · BMG171 email duplicado · BMG172 ligação de campo · BMG173 apagar com campo/portal ·
--                BMG174 outra empresa · BMG175 registo sobre lead/edifício não ligado.
-- SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). NUNCA a principal (tzbfgw...) — levar na promoção, depois de 20270169000000.
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $guardas$
BEGIN
  IF to_regclass('public.bmg_contactos') IS NULL OR to_regclass('public.bmg_contacto_ligacoes') IS NULL
     OR to_regclass('public.bmg_contacto_registos') IS NULL THEN
    RAISE EXCEPTION 'G1: falta a fatia A (20270169000000).';
  END IF;
  IF to_regprocedure('public.bmg_contacto_interno(uuid, text, text, text)') IS NULL
     OR to_regprocedure('public.bmg_contacto_limpar_orfao(uuid)') IS NULL
     OR to_regprocedure('public.bmg_contacto_papel_ordem(text)') IS NULL
     OR to_regprocedure('public.bmg_op_obter(uuid, text, text, boolean)') IS NULL
     OR to_regprocedure('public.bmg_exigir(text, uuid, text)') IS NULL OR to_regprocedure('public.bmg_pode(text, uuid)') IS NULL
     OR to_regprocedure('public.bmg_traduzir_erro(text, text, text)') IS NULL
     OR to_regprocedure('public.bmg_op_etapas()') IS NULL OR to_regprocedure('public.bmg_nome_curto(uuid)') IS NULL THEN
    RAISE EXCEPTION 'G1: faltam auxiliares bmg_* / bmg_contacto_*.';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
              WHERE n.nspname = 'public'
                AND p.proname IN ('bmg_guardar_pessoa', 'bmg_ligar_pessoa', 'bmg_desligar_pessoa', 'bmg_registar_contacto',
                                  'bmg_apagar_pessoa', 'bmg_contacto_exigir', 'bmg_contacto_obter', 'bmg_contacto_alvo',
                                  'bmg_contacto_ligar_manual')) THEN
    RAISE EXCEPTION 'G2: já existem funções desta migração.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.anew_permissions WHERE code = 'bmg.comercial.editar')
     OR NOT EXISTS (SELECT 1 FROM public.anew_permissions WHERE code = 'bmg.edificios.editar') THEN
    RAISE EXCEPTION 'G1: faltam as permissões bmg.comercial.editar / bmg.edificios.editar.';
  END IF;
  -- bmg_ler_pessoas tem de ser a versão de que esta migração parte (a viva em 22/12/2026 = 20270169000000)
  IF (SELECT md5(p.prosrc) FROM pg_proc p WHERE p.oid = 'public.bmg_ler_pessoas(uuid)'::regprocedure)
     IS DISTINCT FROM '5803abf5535773ef5dd1e71b86221834' THEN
    RAISE EXCEPTION 'G3: bmg_ler_pessoas mudou desde 20270169000000: refazer o CREATE OR REPLACE a partir da definição viva.';
  END IF;
END;
$guardas$;

-- ==============================================================================
-- 1. Auxiliares internas
-- ==============================================================================
-- Os dados da pessoa: bmg.comercial.editar OU bmg.edificios.editar na empresa (o pode_editar de bmg_ler_pessoas).
CREATE FUNCTION public.bmg_contacto_exigir(p_org uuid, p_acao text)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000';
  END IF;
  IF p_org IS NULL OR NOT public.org_modulo_ativo(p_org, 'bmg_edificios') THEN
    RAISE EXCEPTION 'BMG003: O módulo Edifícios não está ativo nesta empresa.' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.bmg_pode('bmg.comercial.editar', p_org) OR public.bmg_pode('bmg.edificios.editar', p_org)) THEN
    RAISE EXCEPTION 'BMG002: Sem permissão para % nesta empresa.', p_acao USING ERRCODE = '42501';
  END IF;
END;
$function$;

-- A pessoa (viva), com a permissão dos dados da pessoa.
CREATE FUNCTION public.bmg_contacto_obter(p_id uuid, p_acao text, p_bloquear boolean DEFAULT true)
RETURNS public.bmg_contactos LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  c public.bmg_contactos%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000';
  END IF;
  IF p_bloquear THEN
    SELECT * INTO c FROM public.bmg_contactos WHERE id = p_id AND deleted_at IS NULL FOR UPDATE;
  ELSE
    SELECT * INTO c FROM public.bmg_contactos WHERE id = p_id AND deleted_at IS NULL;
  END IF;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Pessoa não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_contacto_exigir(c.organization_id, p_acao);
  RETURN c;
END;
$function$;

-- A lead ou o edifício (exatamente um), com a permissão de editar esse alvo: lead → bmg.comercial.editar na empresa da lead e módulo
-- comercial (bmg_op_obter); edifício → bmg.edificios.editar na empresa dona (como bmg_guardar_edificio).
CREATE FUNCTION public.bmg_contacto_alvo(p_op uuid, p_ed uuid, p_acao text,
                                         OUT organization_id uuid, OUT demo boolean, OUT nome text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  o public.bmg_oportunidades%ROWTYPE;
  e public.bmg_edificios%ROWTYPE;
BEGIN
  IF num_nonnulls(p_op, p_ed) <> 1 THEN
    RAISE EXCEPTION 'BMG005: indique a lead (oportunidade_id) ou o edifício (edificio_id), só um.' USING ERRCODE = '22023';
  END IF;
  IF p_op IS NOT NULL THEN
    o := public.bmg_op_obter(p_op, 'bmg.comercial.editar', p_acao || ' (leads)', false);
    organization_id := o.organization_id; demo := o.demo; nome := o.numero || ' ' || o.nome;
  ELSE
    SELECT * INTO e FROM public.bmg_edificios x WHERE x.id = p_ed AND x.deleted_at IS NULL;
    IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Edifício não encontrado.' USING ERRCODE = 'P0002'; END IF;
    PERFORM public.bmg_exigir('bmg.edificios.editar', e.organization_id, p_acao || ' (edifícios)');
    organization_id := e.organization_id; demo := e.demo; nome := e.nome;
  END IF;
END;
$function$;

-- A ligação MANUAL (origem_campo NULL) da pessoa ao alvo: cria ou atualiza (só as chaves presentes). Nunca toca nas ligações de
-- campo do mesmo par (são dos gatilhos); a leitura mostra o papel mais forte das origens → devolve papel_efetivo.
CREATE FUNCTION public.bmg_contacto_ligar_manual(p_contacto uuid, p jsonb)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  c public.bmg_contactos%ROWTYPE;
  a record;
  v_op uuid := nullif(p ->> 'oportunidade_id', '')::uuid;
  v_ed uuid := nullif(p ->> 'edificio_id', '')::uuid;
  v_papel text := nullif(btrim(p ->> 'papel'), '');
  v_inf text := nullif(btrim(p ->> 'influencia'), '');
  v_nota text := nullif(btrim(p ->> 'nota'), '');
  v_lig uuid;
  v_criada boolean := false;
  v_ef text;
BEGIN
  IF jsonb_typeof(p) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'BMG005: a ligação tem de ser um objeto.' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO c FROM public.bmg_contactos WHERE id = p_contacto AND deleted_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Pessoa não encontrada.' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO a FROM public.bmg_contacto_alvo(v_op, v_ed, 'ligar pessoas');
  IF a.organization_id IS DISTINCT FROM c.organization_id THEN
    RAISE EXCEPTION 'BMG174: A pessoa «%» é de outra empresa: só se liga a leads e edifícios da empresa dela.', c.nome
      USING ERRCODE = '23514';
  END IF;
  IF p ? 'papel' AND (v_papel IS NULL OR v_papel NOT IN ('decisor', 'administrador', 'gestor', 'condomino', 'porteiro', 'contacto')) THEN
    RAISE EXCEPTION 'BMG005: papel inválido (decisor, administrador, gestor, condomino, porteiro ou contacto).' USING ERRCODE = '22023';
  END IF;
  IF p ? 'influencia' AND v_inf IS NOT NULL AND v_inf NOT IN ('decide', 'filtra', 'influencia') THEN
    RAISE EXCEPTION 'BMG005: influência inválida (decide, filtra ou influencia).' USING ERRCODE = '22023';
  END IF;
  IF length(v_nota) > 1000 THEN RAISE EXCEPTION 'BMG005: a nota tem no máximo 1000 caracteres.' USING ERRCODE = '22023'; END IF;

  SELECT l.id INTO v_lig FROM public.bmg_contacto_ligacoes l
   WHERE l.contacto_id = c.id AND l.origem_campo IS NULL
     AND ((v_op IS NOT NULL AND l.oportunidade_id = v_op) OR (v_ed IS NOT NULL AND l.edificio_id = v_ed))
   FOR UPDATE;
  IF v_lig IS NULL THEN
    IF v_papel IS NULL THEN RAISE EXCEPTION 'BMG005: papel é obrigatório.' USING ERRCODE = '22023'; END IF;
    INSERT INTO public.bmg_contacto_ligacoes (organization_id, contacto_id, oportunidade_id, edificio_id, papel, influencia, nota,
                                              origem_campo, demo, created_by, updated_by)
    VALUES (c.organization_id, c.id, v_op, v_ed, v_papel, v_inf, v_nota, NULL, coalesce(a.demo, false), auth.uid(), auth.uid())
    RETURNING id INTO v_lig;
    v_criada := true;
  ELSE
    UPDATE public.bmg_contacto_ligacoes l SET
      papel      = CASE WHEN p ? 'papel'      THEN v_papel ELSE l.papel END,
      influencia = CASE WHEN p ? 'influencia' THEN v_inf   ELSE l.influencia END,
      nota       = CASE WHEN p ? 'nota'       THEN v_nota  ELSE l.nota END,
      updated_by = auth.uid()
     WHERE l.id = v_lig;
  END IF;

  SELECT l.papel INTO v_ef FROM public.bmg_contacto_ligacoes l
   WHERE l.contacto_id = c.id AND ((v_op IS NOT NULL AND l.oportunidade_id = v_op) OR (v_ed IS NOT NULL AND l.edificio_id = v_ed))
   ORDER BY public.bmg_contacto_papel_ordem(l.papel), l.created_at LIMIT 1;
  RETURN (SELECT jsonb_build_object(
            'ligacao_id', l.id, 'criada', v_criada, 'contacto_id', c.id,
            'tipo', CASE WHEN v_op IS NOT NULL THEN 'lead' ELSE 'edificio' END, 'alvo_id', coalesce(v_op, v_ed),
            'papel', l.papel, 'influencia', l.influencia, 'nota', l.nota, 'papel_efetivo', v_ef,
            'origens', (SELECT jsonb_agg(DISTINCT coalesce(x.origem_campo, 'manual')) FROM public.bmg_contacto_ligacoes x
                         WHERE x.contacto_id = c.id
                           AND ((v_op IS NOT NULL AND x.oportunidade_id = v_op) OR (v_ed IS NOT NULL AND x.edificio_id = v_ed))))
            FROM public.bmg_contacto_ligacoes l WHERE l.id = v_lig);
END;
$function$;

-- ==============================================================================
-- 2. bmg_guardar_pessoa(p_dados)
-- ==============================================================================
-- Criar: { organization_id?, nome, email?, telefone?, entidade?, cargo?, notas?, ligar? } (organization_id pode vir só do alvo de
--   ligar; se vierem os dois têm de coincidir). Editar: { id, …só as chaves a mudar…, ligar? }.
-- Devolve { ok, id, criada, ligacao (o retorno de bmg_ligar_pessoa ou null) }.
CREATE FUNCTION public.bmg_guardar_pessoa(p_dados jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  v_id uuid;
  v_org uuid;
  v_lig jsonb;
  c public.bmg_contactos%ROWTYPE;
  d public.bmg_contactos%ROWTYPE;
  a record;
  v_nome text;
  v_email_in text;
  v_email text;
  v_tel text;
  v_ent text;
  v_cargo text;
  v_notas text;
  v_demo boolean := false;
  v_res jsonb;
  v_c text;
  k text;
BEGIN
  IF jsonb_typeof(p) <> 'object' THEN RAISE EXCEPTION 'BMG005: p_dados tem de ser um objeto.' USING ERRCODE = '22023'; END IF;
  FOREACH k IN ARRAY ARRAY['origem', 'portal_utilizador_id', 'demo', 'deleted_at', 'created_by'] LOOP
    IF p ? k THEN RAISE EXCEPTION 'BMG005: % não se altera aqui.', k USING ERRCODE = '22023'; END IF;
  END LOOP;
  v_id := nullif(p ->> 'id', '')::uuid;
  v_lig := CASE WHEN jsonb_typeof(p -> 'ligar') = 'null' THEN NULL ELSE p -> 'ligar' END;
  IF v_lig IS NOT NULL AND jsonb_typeof(v_lig) <> 'object' THEN
    RAISE EXCEPTION 'BMG005: ligar tem de ser um objeto { oportunidade_id | edificio_id, papel, influencia, nota }.' USING ERRCODE = '22023';
  END IF;

  IF v_id IS NULL THEN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
    v_org := nullif(p ->> 'organization_id', '')::uuid;
    IF v_lig IS NOT NULL THEN
      SELECT * INTO a FROM public.bmg_contacto_alvo(nullif(v_lig ->> 'oportunidade_id', '')::uuid,
                                                    nullif(v_lig ->> 'edificio_id', '')::uuid, 'ligar pessoas');
      IF v_org IS NOT NULL AND v_org IS DISTINCT FROM a.organization_id THEN
        RAISE EXCEPTION 'BMG174: A lead/edifício a ligar é de outra empresa: a pessoa nasce na empresa do alvo.' USING ERRCODE = '23514';
      END IF;
      v_org := a.organization_id;
      v_demo := coalesce(a.demo, false);
    END IF;
    PERFORM public.bmg_contacto_exigir(v_org, 'criar pessoas');
  ELSE
    c := public.bmg_contacto_obter(v_id, 'editar pessoas');
    v_org := c.organization_id;
    IF p ? 'organization_id' AND nullif(p ->> 'organization_id', '')::uuid IS DISTINCT FROM v_org THEN
      RAISE EXCEPTION 'BMG005: a empresa da pessoa não se altera.' USING ERRCODE = '22023';
    END IF;
  END IF;

  -- os valores finais (editar: só as chaves presentes)
  v_nome  := CASE WHEN p ? 'nome'     THEN nullif(btrim(p ->> 'nome'), '')     ELSE c.nome END;
  v_tel   := CASE WHEN p ? 'telefone' THEN nullif(btrim(p ->> 'telefone'), '') ELSE c.telefone END;
  v_ent   := CASE WHEN p ? 'entidade' THEN nullif(btrim(p ->> 'entidade'), '') ELSE c.entidade END;
  v_cargo := CASE WHEN p ? 'cargo'    THEN nullif(btrim(p ->> 'cargo'), '')    ELSE c.cargo END;
  v_notas := CASE WHEN p ? 'notas'    THEN nullif(btrim(p ->> 'notas'), '')    ELSE c.notas END;
  IF p ? 'email' THEN
    v_email_in := nullif(btrim(p ->> 'email'), '');
    v_email := public.bmg_contacto_email(v_email_in);
    IF v_email_in IS NOT NULL AND v_email IS NULL THEN
      RAISE EXCEPTION 'BMG005: email inválido («%»).', left(v_email_in, 80) USING ERRCODE = '22023';
    END IF;
  ELSE
    v_email := c.email;
  END IF;
  IF v_nome IS NULL THEN RAISE EXCEPTION 'BMG005: nome é obrigatório.' USING ERRCODE = '22023'; END IF;
  IF length(v_nome) > 200 THEN RAISE EXCEPTION 'BMG005: o nome tem no máximo 200 caracteres.' USING ERRCODE = '22023'; END IF;
  IF length(v_tel) > 40 THEN RAISE EXCEPTION 'BMG005: o telefone tem no máximo 40 caracteres.' USING ERRCODE = '22023'; END IF;
  IF length(v_ent) > 200 THEN RAISE EXCEPTION 'BMG005: a entidade tem no máximo 200 caracteres.' USING ERRCODE = '22023'; END IF;
  IF length(v_cargo) > 120 THEN RAISE EXCEPTION 'BMG005: o cargo tem no máximo 120 caracteres.' USING ERRCODE = '22023'; END IF;
  IF length(v_notas) > 4000 THEN RAISE EXCEPTION 'BMG005: as notas têm no máximo 4000 caracteres.' USING ERRCODE = '22023'; END IF;

  -- colaborador das empresas BMG: as mesmas regras da sincronização (email; telefone sem email; nome sem email nem telefone)
  IF (v_id IS NULL OR (v_nome, v_email, v_tel) IS DISTINCT FROM (c.nome, c.email, c.telefone))
     AND public.bmg_contacto_interno(v_org, v_email, v_tel, v_nome) THEN
    RAISE EXCEPTION 'BMG170: «%» é colaborador das empresas BMG (pelo %): as Pessoas são só dos clientes.', v_nome,
      CASE WHEN v_email IS NOT NULL THEN 'email' WHEN length(public.bmg_contacto_norm_tel(v_tel)) >= 6 THEN 'telefone'
           ELSE 'nome; se for outra pessoa, indique o email ou o telefone dela' END
      USING ERRCODE = '23514';
  END IF;
  -- email único na empresa: o id da existente vai no DETAIL (o ecrã oferece «abrir»)
  IF v_email IS NOT NULL THEN
    SELECT * INTO d FROM public.bmg_contactos x
     WHERE x.organization_id = v_org AND x.email = v_email AND x.deleted_at IS NULL AND x.id IS DISTINCT FROM v_id;
    IF FOUND THEN
      RAISE EXCEPTION 'BMG171: Já existe a pessoa «%» com o email % nesta empresa: abra-a em vez de criar outra.', d.nome, v_email
        USING ERRCODE = '23505', DETAIL = d.id::text, HINT = 'O DETAIL tem o id da pessoa existente.';
    END IF;
  END IF;

  IF v_id IS NULL THEN
    INSERT INTO public.bmg_contactos (organization_id, nome, email, telefone, entidade, cargo, notas, origem, demo, created_by, updated_by)
    VALUES (v_org, v_nome, v_email, v_tel, v_ent, v_cargo, v_notas, 'manual', v_demo, auth.uid(), auth.uid())
    RETURNING id INTO v_id;
  ELSE
    UPDATE public.bmg_contactos x SET nome = v_nome, email = v_email, telefone = v_tel, entidade = v_ent, cargo = v_cargo,
                                      notas = v_notas, updated_by = auth.uid()
     WHERE x.id = v_id
       AND (x.nome, x.email, x.telefone, x.entidade, x.cargo, x.notas) IS DISTINCT FROM (v_nome, v_email, v_tel, v_ent, v_cargo, v_notas);
  END IF;

  IF v_lig IS NOT NULL THEN
    v_res := public.bmg_contacto_ligar_manual(v_id, v_lig);
  END IF;
  RETURN jsonb_build_object('ok', true, 'id', v_id, 'criada', c.id IS NULL, 'ligacao', v_res);
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22007', '22008', '22001', '23503', '23505') THEN RAISE; END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
  RETURN NULL;
END;
$function$;

-- ==============================================================================
-- 3. bmg_ligar_pessoa(p_dados)
-- ==============================================================================
-- { contacto_id, oportunidade_id | edificio_id, papel (obrigatório ao criar), influencia?, nota? } → cria ou atualiza a ligação
-- manual do par (influencia/nota: chave presente com null/'' limpa; ausente mantém).
-- Devolve { ok, ligacao_id, criada, contacto_id, tipo lead|edificio, alvo_id, papel, influencia, nota, papel_efetivo, origens[] }.
CREATE FUNCTION public.bmg_ligar_pessoa(p_dados jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  c public.bmg_contactos%ROWTYPE;
  v_c text;
BEGIN
  IF jsonb_typeof(p) <> 'object' THEN RAISE EXCEPTION 'BMG005: p_dados tem de ser um objeto.' USING ERRCODE = '22023'; END IF;
  IF nullif(p ->> 'contacto_id', '') IS NULL THEN RAISE EXCEPTION 'BMG005: contacto_id é obrigatório.' USING ERRCODE = '22023'; END IF;
  c := public.bmg_contacto_obter((p ->> 'contacto_id')::uuid, 'ligar pessoas');
  RETURN jsonb_build_object('ok', true) || public.bmg_contacto_ligar_manual(c.id, p - 'contacto_id');
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22007', '22008', '22001', '23503', '23505') THEN RAISE; END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
  RETURN NULL;
END;
$function$;

-- ==============================================================================
-- 4. bmg_desligar_pessoa(p_ligacao)
-- ==============================================================================
-- Só a ligação manual (origem_campo NULL) e a cópia 'lead.ganha' (não há campo na fonte que a mantenha). As de campo recusam com
-- BMG172 a dizer onde se muda. Depois, a pessoa criada por uma fonte que ficou sem nada sai (bmg_contacto_limpar_orfao).
-- Devolve { ok, ligacao_id, contacto_id, pessoa_removida }.
CREATE FUNCTION public.bmg_desligar_pessoa(p_ligacao uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  l public.bmg_contacto_ligacoes%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000'; END IF;
  SELECT * INTO l FROM public.bmg_contacto_ligacoes WHERE id = p_ligacao FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'BMG004: Ligação não encontrada.' USING ERRCODE = 'P0002'; END IF;
  PERFORM public.bmg_contacto_alvo(l.oportunidade_id, l.edificio_id, 'desligar pessoas');
  IF l.origem_campo IN ('lead.contacto', 'edificio.admin', 'edificio.contacto', 'portal') THEN
    RAISE EXCEPTION 'BMG172: %',
      CASE l.origem_campo
        WHEN 'lead.contacto' THEN 'Esta pessoa é o contacto da lead: mude o contacto na lead para a desligar.'
        WHEN 'edificio.admin' THEN 'Esta pessoa é o administrador na ficha do edifício: mude o administrador no edifício para a desligar.'
        WHEN 'edificio.contacto' THEN 'Esta pessoa é o contacto na ficha do edifício: mude o contacto no edifício para a desligar.'
        ELSE 'Esta pessoa tem acesso ao portal deste edifício: retire o edifício do acesso no Portal para a desligar.' END
      USING ERRCODE = '23514';
  END IF;
  DELETE FROM public.bmg_contacto_ligacoes WHERE id = l.id;
  PERFORM public.bmg_contacto_limpar_orfao(l.contacto_id);
  RETURN jsonb_build_object('ok', true, 'ligacao_id', l.id, 'contacto_id', l.contacto_id,
                            'pessoa_removida', NOT EXISTS (SELECT 1 FROM public.bmg_contactos WHERE id = l.contacto_id));
END;
$function$;

-- ==============================================================================
-- 5. bmg_registar_contacto(p_dados)
-- ==============================================================================
-- { contacto_id, oportunidade_id? | edificio_id?, canal, em? (default agora, não futuro), resumo, proximo_passo?, proximo_em? (date) }
-- Sobre uma lead/edifício: a pessoa tem de estar ligada a ele (qualquer origem) e é preciso editar esse alvo; geral: os dados da pessoa.
-- Devolve { ok, id, contacto_id, em }.
CREATE FUNCTION public.bmg_registar_contacto(p_dados jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  p jsonb := coalesce(p_dados, '{}'::jsonb);
  c public.bmg_contactos%ROWTYPE;
  v_op uuid;
  v_ed uuid;
  v_canal text := nullif(btrim(p ->> 'canal'), '');
  v_em timestamptz;
  v_resumo text := nullif(btrim(p ->> 'resumo'), '');
  v_passo text := nullif(btrim(p ->> 'proximo_passo'), '');
  v_pem date;
  v_id uuid;
  v_c text;
BEGIN
  IF jsonb_typeof(p) <> 'object' THEN RAISE EXCEPTION 'BMG005: p_dados tem de ser um objeto.' USING ERRCODE = '22023'; END IF;
  IF nullif(p ->> 'contacto_id', '') IS NULL THEN RAISE EXCEPTION 'BMG005: contacto_id é obrigatório.' USING ERRCODE = '22023'; END IF;
  c := public.bmg_contacto_obter((p ->> 'contacto_id')::uuid, 'registar contactos', false);
  v_op := nullif(p ->> 'oportunidade_id', '')::uuid;
  v_ed := nullif(p ->> 'edificio_id', '')::uuid;
  IF v_op IS NOT NULL AND v_ed IS NOT NULL THEN
    RAISE EXCEPTION 'BMG005: o contacto é sobre uma lead ou um edifício, não os dois.' USING ERRCODE = '22023';
  END IF;
  IF v_op IS NOT NULL OR v_ed IS NOT NULL THEN
    PERFORM public.bmg_contacto_alvo(v_op, v_ed, 'registar contactos');
    IF NOT EXISTS (SELECT 1 FROM public.bmg_contacto_ligacoes l
                    WHERE l.contacto_id = c.id AND ((v_op IS NOT NULL AND l.oportunidade_id = v_op) OR (v_ed IS NOT NULL AND l.edificio_id = v_ed))) THEN
      RAISE EXCEPTION 'BMG175: «%» não está ligada a % : ligue-a primeiro.', c.nome,
        CASE WHEN v_op IS NOT NULL THEN 'esta lead' ELSE 'este edifício' END USING ERRCODE = '23514';
    END IF;
  END IF;
  IF v_canal IS NULL OR v_canal NOT IN ('telefone', 'email', 'reuniao', 'visita', 'whatsapp', 'outro') THEN
    RAISE EXCEPTION 'BMG005: canal inválido (telefone, email, reuniao, visita, whatsapp ou outro).' USING ERRCODE = '22023';
  END IF;
  v_em := coalesce(nullif(p ->> 'em', '')::timestamptz, now());
  IF v_em > now() + interval '5 minutes' THEN
    RAISE EXCEPTION 'BMG005: a data do contacto não pode ser futura.' USING ERRCODE = '22023';
  END IF;
  IF v_resumo IS NULL THEN RAISE EXCEPTION 'BMG005: resumo é obrigatório.' USING ERRCODE = '22023'; END IF;
  IF length(v_resumo) > 2000 THEN RAISE EXCEPTION 'BMG005: o resumo tem no máximo 2000 caracteres.' USING ERRCODE = '22023'; END IF;
  IF length(v_passo) > 500 THEN RAISE EXCEPTION 'BMG005: o próximo passo tem no máximo 500 caracteres.' USING ERRCODE = '22023'; END IF;
  v_pem := nullif(p ->> 'proximo_em', '')::date;
  IF v_pem < (v_em AT TIME ZONE 'Europe/Lisbon')::date THEN
    RAISE EXCEPTION 'BMG005: a data do próximo passo não pode ser anterior à do contacto.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.bmg_contacto_registos (organization_id, contacto_id, oportunidade_id, edificio_id, canal, em, resumo,
                                            proximo_passo, proximo_em, por_nome, demo, created_by, updated_by)
  VALUES (c.organization_id, c.id, v_op, v_ed, v_canal, v_em, v_resumo, v_passo, v_pem,
          (SELECT left(u.name, 200) FROM public.anew_users u WHERE u.auth_user_id = auth.uid() AND u.deleted_at IS NULL LIMIT 1),
          c.demo, auth.uid(), auth.uid())
  RETURNING id INTO v_id;
  RETURN jsonb_build_object('ok', true, 'id', v_id, 'contacto_id', c.id, 'em', v_em);
EXCEPTION WHEN OTHERS THEN
  GET STACKED DIAGNOSTICS v_c = CONSTRAINT_NAME;
  IF SQLERRM LIKE 'BMG%' OR SQLSTATE NOT IN ('23514', '23502', '22P02', '22003', '22007', '22008', '22001', '23503', '23505') THEN RAISE; END IF;
  PERFORM public.bmg_traduzir_erro(SQLSTATE, v_c, SQLERRM);
  RETURN NULL;
END;
$function$;

-- ==============================================================================
-- 6. bmg_apagar_pessoa(p_id)
-- ==============================================================================
-- Soft delete. Recusa (BMG173) com ligações de campo (lead.contacto / edificio.admin / edificio.contacto) a leads/edifícios vivos —
-- a fonte voltaria a pôr a pessoa — e com acesso ao portal em vigor (não revogado nem anonimizado). Saem as ligações manuais,
-- 'lead.ganha' e 'portal' (com permissão de editar leads/edifícios se houver manuais a esse tipo de alvo); os registos ficam.
-- Devolve { ok, id, ligacoes_removidas }.
CREATE FUNCTION public.bmg_apagar_pessoa(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  c public.bmg_contactos%ROWTYPE;
  v_onde text;
  v_n integer;
BEGIN
  c := public.bmg_contacto_obter(p_id, 'apagar pessoas');
  IF c.portal_utilizador_id IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.bmg_portal_utilizadores u
                  WHERE u.id = c.portal_utilizador_id AND u.estado <> 'revogado' AND u.anonimizado_em IS NULL) THEN
    RAISE EXCEPTION 'BMG173: «%» tem um acesso ao portal em vigor: revogue-o no Portal antes de apagar a pessoa.', c.nome
      USING ERRCODE = '23514';
  END IF;
  SELECT string_agg(x.onde, ', ' ORDER BY x.onde) INTO v_onde FROM (
    SELECT DISTINCT CASE WHEN l.oportunidade_id IS NOT NULL THEN 'lead ' || o.numero ELSE 'edifício ' || e.nome END AS onde
      FROM public.bmg_contacto_ligacoes l
      LEFT JOIN public.bmg_oportunidades o ON o.id = l.oportunidade_id
      LEFT JOIN public.bmg_edificios e ON e.id = l.edificio_id
     WHERE l.contacto_id = c.id AND l.origem_campo IN ('lead.contacto', 'edificio.admin', 'edificio.contacto')
       AND coalesce(o.deleted_at, e.deleted_at) IS NULL AND (o.id IS NOT NULL OR e.id IS NOT NULL)) x;
  IF v_onde IS NOT NULL THEN
    RAISE EXCEPTION 'BMG173: «%» é o contacto de %: mude o contacto na lead/edifício antes de apagar a pessoa.', c.nome, v_onde
      USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_contacto_ligacoes l WHERE l.contacto_id = c.id AND l.origem_campo IS NULL AND l.oportunidade_id IS NOT NULL) THEN
    PERFORM public.bmg_exigir('bmg.comercial.editar', c.organization_id, 'apagar pessoas ligadas a leads');
  END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_contacto_ligacoes l
              WHERE l.contacto_id = c.id AND (l.origem_campo IS NULL OR l.origem_campo = 'lead.ganha') AND l.edificio_id IS NOT NULL) THEN
    PERFORM public.bmg_exigir('bmg.edificios.editar', c.organization_id, 'apagar pessoas ligadas a edifícios');
  END IF;
  DELETE FROM public.bmg_contacto_ligacoes l
   WHERE l.contacto_id = c.id AND (l.origem_campo IS NULL OR l.origem_campo IN ('lead.ganha', 'portal'));
  GET DIAGNOSTICS v_n = ROW_COUNT;
  UPDATE public.bmg_contactos SET deleted_at = now(), updated_by = auth.uid() WHERE id = c.id;
  RETURN jsonb_build_object('ok', true, 'id', c.id, 'ligacoes_removidas', v_n);
END;
$function$;

-- ==============================================================================
-- 7. bmg_ler_pessoas: a definição VIVA (= 20270169000000) + em cada ligação 'manual' {id, papel, influencia, nota} e 'pode_editar';
--    na ligação a lead decisor_cargo, edificio_id e edificio_nome (lead ganha); por pessoa 'eventos' e 'entidades'.
--    Mesma assinatura, SECURITY DEFINER, search_path ''. CREATE OR REPLACE mantém dono e privilégios.
-- ==============================================================================
CREATE OR REPLACE FUNCTION public.bmg_ler_pessoas(p_org uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_leads   boolean;
  v_eds     boolean;
  v_portal  boolean;
  v_orgs_l  uuid[] := ARRAY[]::uuid[];
  v_orgs_e  uuid[] := ARRAY[]::uuid[];
  v_orgs    uuid[];
  v_editar  uuid[];
  v_ed_l    uuid[];
  v_ed_e    uuid[];
  v_hoje    date := public.bmg_hoje();
  v_pessoas jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'BMG001: Sessão sem utilizador.' USING ERRCODE = '28000';
  END IF;
  IF p_org IS NULL OR NOT public.org_modulo_ativo(p_org, 'bmg_edificios') THEN
    RAISE EXCEPTION 'BMG003: O módulo Edifícios não está ativo nesta empresa.' USING ERRCODE = '42501';
  END IF;
  v_leads  := public.bmg_pode('bmg.comercial.ver', p_org);
  v_eds    := public.bmg_pode('bmg.edificios.ver', p_org);
  v_portal := public.bmg_pode('bmg.portal.gerir', p_org);
  IF NOT (v_leads OR v_eds OR v_portal) THEN
    RAISE EXCEPTION 'BMG002: Sem permissão para % nesta empresa.', 'ver as pessoas' USING ERRCODE = '42501';
  END IF;
  -- as mesmas empresas que bmg_ler_leads e bmg_ler_carteira leem
  IF v_leads THEN
    v_orgs_l := ARRAY(SELECT a FROM public.bmg_orgs_ambito(p_org) a
                       WHERE a IN (SELECT public.bmg_orgs_com_perm('bmg.comercial.ver')) AND public.org_modulo_ativo(a, 'bmg_comercial'));
  END IF;
  IF v_eds THEN
    v_orgs_e := ARRAY(SELECT a FROM public.bmg_orgs_ambito(p_org) a WHERE a IN (SELECT public.bmg_orgs_com_perm('bmg.edificios.ver')));
  END IF;
  v_orgs := ARRAY(SELECT unnest(v_orgs_l) UNION SELECT unnest(v_orgs_e) UNION SELECT p_org WHERE v_portal);
  v_editar := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.comercial.editar') UNION SELECT public.bmg_orgs_com_perm('bmg.edificios.editar'));
  -- (20270169100000) editar a ligação: as regras de bmg_ligar_pessoa / bmg_desligar_pessoa
  v_ed_l := ARRAY(SELECT a FROM public.bmg_orgs_com_perm('bmg.comercial.editar') a WHERE public.org_modulo_ativo(a, 'bmg_comercial'));
  v_ed_e := ARRAY(SELECT public.bmg_orgs_com_perm('bmg.edificios.editar'));

  WITH
  eds AS (
    SELECT e.id FROM public.bmg_edificios e
     WHERE e.deleted_at IS NULL
       AND (e.organization_id = ANY (v_orgs_e)
            OR EXISTS (SELECT 1 FROM public.bmg_edificio_orgs eo WHERE eo.edificio_id = e.id AND eo.organization_id = ANY (v_orgs_e)
                          AND (eo.ate IS NULL OR eo.ate >= current_date)))
  ),
  pus AS (
    SELECT u.* FROM public.bmg_portal_utilizadores u
     WHERE v_portal AND u.organization_id = p_org AND u.anonimizado_em IS NULL
  ),
  lig AS (
    SELECT l.contacto_id, 'lead'::text AS tipo, l.oportunidade_id AS ref, l.papel, l.influencia, l.nota, l.origem_campo, l.created_at,
           l.id AS ligacao_id
      FROM public.bmg_contacto_ligacoes l
      JOIN public.bmg_oportunidades o ON o.id = l.oportunidade_id AND o.deleted_at IS NULL
     WHERE o.organization_id = ANY (v_orgs_l)
    UNION ALL
    SELECT l.contacto_id, 'edificio'::text, l.edificio_id, l.papel, l.influencia, l.nota, l.origem_campo, l.created_at, l.id
      FROM public.bmg_contacto_ligacoes l
     WHERE l.edificio_id IS NOT NULL
       AND (l.edificio_id IN (SELECT eds.id FROM eds)
            OR (l.origem_campo = 'portal'
                AND EXISTS (SELECT 1 FROM public.bmg_contactos c JOIN pus ON pus.id = c.portal_utilizador_id WHERE c.id = l.contacto_id)
                AND EXISTS (SELECT 1 FROM public.bmg_edificios e WHERE e.id = l.edificio_id AND e.deleted_at IS NULL)))
  ),
  pes AS (
    SELECT c.* FROM public.bmg_contactos c
     WHERE c.deleted_at IS NULL
       AND (c.id IN (SELECT lig.contacto_id FROM lig)
            OR c.portal_utilizador_id IN (SELECT pus.id FROM pus)
            OR (c.organization_id = ANY (v_orgs) AND c.portal_utilizador_id IS NULL
                AND NOT EXISTS (SELECT 1 FROM public.bmg_contacto_ligacoes x WHERE x.contacto_id = c.id)))
  ),
  lg AS (   -- uma ligação por pessoa e alvo: o papel mais forte das várias origens
    SELECT lig.contacto_id, lig.tipo, lig.ref,
           (array_agg(lig.papel ORDER BY public.bmg_contacto_papel_ordem(lig.papel), lig.created_at))[1] AS papel,
           (array_agg(lig.influencia ORDER BY public.bmg_contacto_papel_ordem(lig.papel), lig.created_at)
              FILTER (WHERE lig.influencia IS NOT NULL))[1] AS influencia,
           (array_agg(lig.nota ORDER BY lig.created_at DESC) FILTER (WHERE lig.nota IS NOT NULL))[1] AS nota,
           array_agg(DISTINCT coalesce(lig.origem_campo, 'manual')) AS origens,
           -- (20270169100000) a ligação manual do par (uma no máximo: bmg_contacto_ligacoes_lead_uq / _edificio_uq)
           (array_agg(jsonb_build_object('id', lig.ligacao_id, 'papel', lig.papel, 'influencia', lig.influencia, 'nota', lig.nota))
              FILTER (WHERE lig.origem_campo IS NULL))[1] AS manual
      FROM lig GROUP BY lig.contacto_id, lig.tipo, lig.ref
  ),
  lj AS (
    SELECT lg.contacto_id, lg.tipo, lg.papel, coalesce(o.nome, e.nome) AS nome_ref,
           jsonb_build_object(
             'tipo', lg.tipo, 'id', lg.ref, 'nome', coalesce(o.nome, e.nome), 'papel', lg.papel, 'influencia', lg.influencia,
             'nota', lg.nota, 'origens', to_jsonb(lg.origens), 'manual', lg.manual,
             'pode_editar', CASE WHEN lg.tipo = 'lead' THEN coalesce(o.organization_id = ANY (v_ed_l), false)
                                 ELSE coalesce(e.organization_id = ANY (v_ed_e), false) END
           ) || CASE WHEN lg.tipo = 'lead' THEN jsonb_build_object(
             'numero', o.numero, 'etapa', o.etapa, 'resultado', o.resultado, 'proxima_acao', o.proxima_acao,
             'decisor_cargo', o.decisor_cargo, 'edificio_id', o.edificio_id, 'edificio_nome', eg.nome,
             'proposta_apresentada_em', CASE WHEN pr.estado = 'apresentada' THEN pr.apresentada_em END,
             'alerta_d30', pr.estado = 'apresentada' AND v_hoje - pr.apresentada_em >= 30 AND o.resultado IS NULL)
           ELSE jsonb_build_object('estado', e.estado, 'portal_desde', pe.desde, 'portal_ate', pe.ate) END AS j
      FROM lg
      LEFT JOIN public.bmg_oportunidades o ON lg.tipo = 'lead' AND o.id = lg.ref
      LEFT JOIN LATERAL (SELECT p.estado, p.apresentada_em FROM public.bmg_op_propostas p
                          WHERE lg.tipo = 'lead' AND p.oportunidade_id = lg.ref AND p.estado <> 'substituida' LIMIT 1) pr ON true
      LEFT JOIN public.bmg_edificios eg ON lg.tipo = 'lead' AND eg.id = o.edificio_id AND eg.deleted_at IS NULL
      LEFT JOIN public.bmg_edificios e ON lg.tipo = 'edificio' AND e.id = lg.ref
      LEFT JOIN LATERAL (SELECT x.desde, x.ate FROM public.bmg_contactos c
                           JOIN pus ON pus.id = c.portal_utilizador_id
                           JOIN public.bmg_portal_edificios x ON x.utilizador_id = pus.id AND x.edificio_id = lg.ref
                          WHERE lg.tipo = 'edificio' AND c.id = lg.contacto_id LIMIT 1) pe ON true
  ),
  dl AS (   -- datas reais da lead do contacto (só passadas): R1, visita, proposta apresentada, follow-ups feitos
    SELECT lig.contacto_id, max(x.d) AS ultimo,
           min(o.proxima_acao) FILTER (WHERE o.resultado IS NULL) AS proxima_acao
      FROM lig
      JOIN public.bmg_oportunidades o ON o.id = lig.ref
      LEFT JOIN LATERAL (SELECT p.id, p.apresentada_em FROM public.bmg_op_propostas p
                          WHERE p.oportunidade_id = o.id AND p.estado <> 'substituida' LIMIT 1) pr ON true
      LEFT JOIN LATERAL (
        SELECT max(z.d) FILTER (WHERE z.d <= v_hoje) AS d FROM (
          SELECT o.r1_em AS d UNION ALL SELECT o.visita_em UNION ALL SELECT pr.apresentada_em
          UNION ALL SELECT f.feito_em FROM public.bmg_op_followups f WHERE f.proposta_id = pr.id) z
      ) x ON true
     WHERE lig.tipo = 'lead' AND lig.origem_campo = 'lead.contacto'
     GROUP BY lig.contacto_id
  ),
  dp AS (   -- pedidos do portal do acesso da pessoa
    SELECT c.id AS contacto_id, max(pd.created_at) AS ultimo, count(*) FILTER (WHERE pd.estado = 'pendente') AS pendentes
      FROM pes c JOIN pus ON pus.id = c.portal_utilizador_id
      JOIN public.bmg_portal_pedidos pd ON pd.utilizador_id = pus.id
     GROUP BY c.id
  ),
  rg AS (   -- registos visíveis: gerais, ou sobre uma lead/edifício que o utilizador vê
    SELECT r.* FROM public.bmg_contacto_registos r
     WHERE r.deleted_at IS NULL AND r.contacto_id IN (SELECT pes.id FROM pes)
       AND ((r.oportunidade_id IS NULL AND r.edificio_id IS NULL)
            OR (r.oportunidade_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.bmg_oportunidades o WHERE o.id = r.oportunidade_id
                                                            AND o.deleted_at IS NULL AND o.organization_id = ANY (v_orgs_l)))
            OR (r.edificio_id IS NOT NULL AND r.edificio_id IN (SELECT eds.id FROM eds)))
  ),
  rm AS (
    SELECT rg.contacto_id, max(rg.em) FILTER (WHERE rg.em <= now()) AS ultimo, count(*) AS n FROM rg GROUP BY rg.contacto_id
  ),
  -- (20270169100000) os eventos do ecrã antigo (pessoasBmg.ts: registoDeLead / registoDePortal) + os contactos registados.
  --   Lead: só a pessoa que é o contacto da lead (lead.contacto, como o ecrã antigo e o dl) e só leads visíveis (lig = comercial.ver);
  --   portal: só com bmg.portal.gerir (pus); registos: os visíveis (rg). Só datas reais: R1, visita e follow-ups até hoje.
  ldc AS (
    SELECT DISTINCT lig.contacto_id, lig.ref AS op FROM lig WHERE lig.tipo = 'lead' AND lig.origem_campo = 'lead.contacto'
  ),
  ev0 AS (
    SELECT ldc.contacto_id, o.created_at AS ts, to_jsonb(o.created_at) AS em, 'Entrada' AS tipo,
           'Lead «' || o.nome || '» criada' || coalesce(' (' || nullif(btrim(o.origem), '') || ')', '') AS texto, 'marco' AS tom
      FROM ldc JOIN public.bmg_oportunidades o ON o.id = ldc.op
    UNION ALL
    SELECT ldc.contacto_id, h.em, to_jsonb(h.em), 'Etapa',
           'Lead «' || o.nome || '» em «' || coalesce((ARRAY['Entrada', 'MQL', 'R1', 'SQL', 'Visita de levantamento', 'Diagnóstico', 'Orçamento',
                                                             'Proposta', 'R2', 'Follow-up / R3', 'Fecho'])[array_position(public.bmg_op_etapas(), h.etapa_para)],
                                                      h.etapa_para) || '»', 'marco'
      FROM ldc JOIN public.bmg_oportunidades o ON o.id = ldc.op
      CROSS JOIN LATERAL (SELECT x.em, x.etapa_para FROM public.bmg_op_historico x
                           WHERE x.oportunidade_id = ldc.op AND x.tipo = 'etapa' AND x.etapa_para IS NOT NULL ORDER BY x.em DESC LIMIT 100) h
    UNION ALL
    SELECT ldc.contacto_id, o.r1_em::timestamp AT TIME ZONE 'Europe/Lisbon', to_jsonb(o.r1_em), 'Reunião', 'R1', 'contacto'
      FROM ldc JOIN public.bmg_oportunidades o ON o.id = ldc.op WHERE o.r1_em <= v_hoje
    UNION ALL
    SELECT ldc.contacto_id, o.visita_em::timestamp AT TIME ZONE 'Europe/Lisbon', to_jsonb(o.visita_em), 'Visita', 'Visita de levantamento', 'contacto'
      FROM ldc JOIN public.bmg_oportunidades o ON o.id = ldc.op WHERE o.visita_em <= v_hoje
    UNION ALL
    SELECT ldc.contacto_id, pr.apresentada_em::timestamp AT TIME ZONE 'Europe/Lisbon', to_jsonb(pr.apresentada_em), 'Proposta',
           'Proposta' || coalesce(' ' || oc.pacote_escolhido, '') || ' apresentada na R2', 'contacto'
      FROM ldc
      JOIN LATERAL (SELECT p.id, p.apresentada_em, p.orcamento_id FROM public.bmg_op_propostas p
                     WHERE p.oportunidade_id = ldc.op AND p.estado <> 'substituida' LIMIT 1) pr ON true
      LEFT JOIN public.bmg_op_orcamentos oc ON oc.id = pr.orcamento_id
     WHERE pr.apresentada_em IS NOT NULL
    UNION ALL
    SELECT ldc.contacto_id, f.feito_em::timestamp AT TIME ZONE 'Europe/Lisbon', to_jsonb(f.feito_em), 'Follow-up',
           'Follow-up D+' || f.dia || coalesce(' (' || nullif(f.canal, '') || ')', ''), 'contacto'
      FROM ldc
      JOIN LATERAL (SELECT p.id FROM public.bmg_op_propostas p
                     WHERE p.oportunidade_id = ldc.op AND p.estado <> 'substituida' LIMIT 1) pr ON true
      JOIN public.bmg_op_followups f ON f.proposta_id = pr.id
     WHERE f.feito_em <= v_hoje
    UNION ALL
    SELECT ldc.contacto_id, o.fechada_em::timestamp AT TIME ZONE 'Europe/Lisbon', to_jsonb(o.fechada_em), 'Fecho',
           'Lead ' || CASE o.resultado WHEN 'ganha' THEN 'ganha' WHEN 'perdida' THEN 'perdida' WHEN 'reativavel' THEN 'reativável'
                                       ELSE o.resultado END, 'marco'
      FROM ldc JOIN public.bmg_oportunidades o ON o.id = ldc.op WHERE o.resultado IS NOT NULL AND o.fechada_em IS NOT NULL
    UNION ALL
    SELECT ldc.contacto_id, k.inicio::timestamp AT TIME ZONE 'Europe/Lisbon', to_jsonb(k.inicio), 'Contrato',
           'Contrato ' || k.numero || ' · ' || k.servico_nome || coalesce(' (' || public.bmg_nome_curto(k.organization_id) || ')', ''), 'marco'
      FROM ldc JOIN public.bmg_contratos k ON k.oportunidade_id = ldc.op WHERE k.inicio IS NOT NULL
    UNION ALL
    SELECT c.id, z.ts, to_jsonb(z.ts), 'Portal', z.texto, 'portal'
      FROM pes c JOIN pus pu ON pu.id = c.portal_utilizador_id
      CROSS JOIN LATERAL (VALUES (pu.convidado_em, 'Convidado para o portal do cliente'),
                                 (pu.conta_ligada_em, 'Ativou o acesso ao portal'),
                                 (pu.ultimo_acesso_em, 'Último acesso ao portal'),
                                 (pu.revogado_em, 'Acesso revogado' || coalesce(': ' || nullif(btrim(pu.revogado_motivo), ''), ''))) z(ts, texto)
     WHERE z.ts IS NOT NULL
    UNION ALL
    SELECT c.id, pd.created_at, to_jsonb(pd.created_at), CASE WHEN pd.tipo = 'avaria' THEN 'Avaria' ELSE 'Pedido' END,
           pd.titulo || ' (' || e.nome || ')', 'ocorrencia'
      FROM pes c JOIN pus pu ON pu.id = c.portal_utilizador_id
      JOIN public.bmg_portal_pedidos pd ON pd.utilizador_id = pu.id
      JOIN public.bmg_edificios e ON e.id = pd.edificio_id
    UNION ALL
    SELECT rg.contacto_id, rg.em, to_jsonb(rg.em),
           CASE rg.canal WHEN 'telefone' THEN 'Telefone' WHEN 'email' THEN 'Email' WHEN 'reuniao' THEN 'Reunião' WHEN 'visita' THEN 'Visita'
                         WHEN 'whatsapp' THEN 'WhatsApp' ELSE 'Contacto' END,
           rg.resumo || coalesce(' · Próximo passo: ' || rg.proximo_passo, ''), 'contacto'
      FROM rg WHERE rg.em <= now()
  ),
  ea AS (   -- mais recente primeiro, no máximo 200 por pessoa, sem repetidos (o ecrã antigo tirava em|texto repetidos)
    SELECT y.contacto_id,
           jsonb_agg(jsonb_build_object('em', y.em, 'tipo', y.tipo, 'texto', y.texto, 'tom', y.tom) ORDER BY y.ts DESC, y.texto) AS eventos
      FROM (SELECT x.*, row_number() OVER (PARTITION BY x.contacto_id ORDER BY x.ts DESC, x.texto) AS rn
              FROM (SELECT DISTINCT ev0.* FROM ev0 WHERE ev0.texto IS NOT NULL) x) y
     WHERE y.rn <= 200
     GROUP BY y.contacto_id
  ),
  -- (20270169100000) todas as entidades da pessoa, sem repetidos pelo nome normalizado: a da ficha, a do portal (portal.gerir), as
  --   leads e os edifícios ligados visíveis.
  en AS (
    SELECT z.contacto_id, jsonb_agg(z.ent ORDER BY z.ord, z.ent) AS entidades
      FROM (SELECT DISTINCT ON (y.contacto_id, public.bmg_contacto_norm(y.ent)) y.contacto_id, y.ent, y.ord
              FROM (SELECT c.id AS contacto_id, btrim(c.entidade) AS ent, 0 AS ord FROM pes c
                    UNION ALL
                    SELECT c.id, btrim(pu.entidade), 1 FROM pes c JOIN pus pu ON pu.id = c.portal_utilizador_id
                    UNION ALL
                    SELECT lj.contacto_id, btrim(lj.nome_ref), CASE WHEN lj.tipo = 'lead' THEN 2 ELSE 3 END FROM lj) y
             WHERE nullif(y.ent, '') IS NOT NULL
             ORDER BY y.contacto_id, public.bmg_contacto_norm(y.ent), y.ord) z
     GROUP BY z.contacto_id
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', c.id, 'nome', c.nome, 'email', c.email, 'telefone', c.telefone, 'entidade', c.entidade, 'cargo', c.cargo,
           'notas', c.notas, 'origem', c.origem, 'demo', c.demo, 'criado_em', c.created_at,
           'papel', coalesce((SELECT lj.papel FROM lj WHERE lj.contacto_id = c.id ORDER BY public.bmg_contacto_papel_ordem(lj.papel) LIMIT 1),
                             public.bmg_contacto_papel(c.cargo, NULL)),
           'ligacoes', coalesce((SELECT jsonb_agg(lj.j ORDER BY (lj.tipo = 'edificio'), lj.nome_ref) FROM lj WHERE lj.contacto_id = c.id),
                                '[]'::jsonb),
           'ultimo_contacto', greatest((dl.ultimo::timestamp AT TIME ZONE 'Europe/Lisbon'), dp.ultimo, rm.ultimo),
           'proxima_acao', dl.proxima_acao,
           'portal', CASE WHEN pu.id IS NOT NULL THEN jsonb_build_object(
                       'utilizador_id', pu.id, 'estado', pu.estado, 'pode_aprovar', pu.pode_aprovar, 'tem_conta', pu.auth_user_id IS NOT NULL,
                       'convidado_em', pu.convidado_em, 'conta_ligada_em', pu.conta_ligada_em, 'ultimo_acesso_em', pu.ultimo_acesso_em,
                       'revogado_em', pu.revogado_em, 'pedidos_pendentes', coalesce(dp.pendentes, 0)) END,
           'registos', coalesce((SELECT jsonb_agg(jsonb_build_object('id', z.id, 'canal', z.canal, 'em', z.em, 'resumo', z.resumo,
                                                                     'proximo_passo', z.proximo_passo, 'proximo_em', z.proximo_em,
                                                                     'por_nome', z.por_nome, 'oportunidade_id', z.oportunidade_id,
                                                                     'edificio_id', z.edificio_id) ORDER BY z.em DESC)
                                   FROM (SELECT * FROM rg WHERE rg.contacto_id = c.id ORDER BY rg.em DESC LIMIT 20) z), '[]'::jsonb),
           'n_registos', coalesce(rm.n, 0),
           'eventos', coalesce(ea.eventos, '[]'::jsonb),
           'entidades', coalesce(en.entidades, '[]'::jsonb),
           'pode_editar', c.organization_id = ANY (v_editar)
         ) ORDER BY c.nome_norm, c.id), '[]'::jsonb)
    INTO v_pessoas
    FROM pes c
    LEFT JOIN dl ON dl.contacto_id = c.id
    LEFT JOIN dp ON dp.contacto_id = c.id
    LEFT JOIN rm ON rm.contacto_id = c.id
    LEFT JOIN ea ON ea.contacto_id = c.id
    LEFT JOIN en ON en.contacto_id = c.id
    LEFT JOIN pus pu ON pu.id = c.portal_utilizador_id;

  RETURN jsonb_build_object(
    'pessoas', v_pessoas,
    'total', jsonb_array_length(v_pessoas),
    'permissoes', jsonb_build_object('leads', v_leads, 'edificios', v_eds, 'portal', v_portal, 'editar', p_org = ANY (v_editar)));
END;
$function$;

-- ==============================================================================
-- 8. Privilégios das funções novas (as RPC a authenticated; as auxiliares só a service_role)
-- ==============================================================================
REVOKE ALL ON FUNCTION public.bmg_contacto_exigir(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_contacto_exigir(uuid, text) TO service_role;
REVOKE ALL ON FUNCTION public.bmg_contacto_obter(uuid, text, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_contacto_obter(uuid, text, boolean) TO service_role;
REVOKE ALL ON FUNCTION public.bmg_contacto_alvo(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_contacto_alvo(uuid, uuid, text) TO service_role;
REVOKE ALL ON FUNCTION public.bmg_contacto_ligar_manual(uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_contacto_ligar_manual(uuid, jsonb) TO service_role;
REVOKE ALL ON FUNCTION public.bmg_guardar_pessoa(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_guardar_pessoa(jsonb) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.bmg_ligar_pessoa(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_ligar_pessoa(jsonb) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.bmg_desligar_pessoa(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_desligar_pessoa(uuid) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.bmg_registar_contacto(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_registar_contacto(jsonb) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.bmg_apagar_pessoa(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.bmg_apagar_pessoa(uuid) TO authenticated, service_role;

-- ==============================================================================
-- 9. Verificação final
-- ==============================================================================
DO $verificar$
DECLARE
  f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.bmg_guardar_pessoa(jsonb)', 'public.bmg_ligar_pessoa(jsonb)', 'public.bmg_desligar_pessoa(uuid)',
                           'public.bmg_registar_contacto(jsonb)', 'public.bmg_apagar_pessoa(uuid)', 'public.bmg_ler_pessoas(uuid)'] LOOP
    IF NOT has_function_privilege('authenticated', f, 'EXECUTE') OR has_function_privilege('anon', f, 'EXECUTE')
       OR NOT (SELECT prosecdef FROM pg_proc WHERE oid = f::regprocedure) THEN
      RAISE EXCEPTION 'V1: privilégios/SECURITY DEFINER errados em %.', f;
    END IF;
  END LOOP;
  FOREACH f IN ARRAY ARRAY['public.bmg_contacto_exigir(uuid, text)', 'public.bmg_contacto_obter(uuid, text, boolean)',
                           'public.bmg_contacto_alvo(uuid, uuid, text)', 'public.bmg_contacto_ligar_manual(uuid, jsonb)'] LOOP
    IF has_function_privilege('authenticated', f, 'EXECUTE') OR has_function_privilege('anon', f, 'EXECUTE') THEN
      RAISE EXCEPTION 'V2: auxiliar % exposta a clientes.', f;
    END IF;
  END LOOP;
  IF NOT EXISTS (SELECT 1 FROM pg_proc WHERE oid = 'public.bmg_ler_pessoas(uuid)'::regprocedure AND prosrc LIKE '%''manual'', lg.manual%'
                    AND prosrc LIKE '%''eventos'', coalesce(ea.eventos%' AND prosrc LIKE '%''entidades'', coalesce(en.entidades%') THEN
    RAISE EXCEPTION 'V3: bmg_ler_pessoas sem a ligação manual.';
  END IF;
END;
$verificar$;

COMMIT;
