-- =============================================================================
-- Catálogo — MUDELAR: o «Acabamento» antigo (code acabamento) reparte-se pelo atributo certo e sai.
-- «Acabamento da cor» passa a chamar-se «Acabamento» (o material e a cor); «Tonalidade» passa a chamar-se
-- «Superfície» (a textura, para qualquer produto); nasce «Vidro» (code vidro) para o Frost Plus.
-- Decisão final do dono (30/11/2026). Nenhuma opção se junta, nenhuma muda de nome nem de sigla.
--
-- !!! SÓ PARA A BASE DE RH (uetjghdkwbywbftedtth). Os ids e os números foram lidos só na RH a 30/11/2026. Os DADOS
-- !!! só se escrevem na organização Mudelar dessa base (3242e925-…); noutra base saem com RAISE NOTICE sem escrever.
-- !!! Antes do `db push`, confirmar o projeto ligado (supabase/.temp/project-ref).
--
-- !!! DEPENDE DE CÓDIGO NOVO (publicar JUNTOS): acrescenta o valor «escovada» às superfícies. O código de hoje só
-- !!! conhece polida, acetinada e mate (src/emylia/v2/catalogoModelo.ts: Superficie, SUPERFICIES e superficieDeLeitura;
-- !!! src/emylia/planta3d/aspetoZonas.ts: ROUGHNESS e ROUGHNESS_METAL_POR_SUPERFICIE; AspetoOpcaoCampos.tsx;
-- !!! aspetoOpcaoDados.ts; GestaoAtributos.tsx). Sem esse código, superficieDeLeitura lê «escovada» como «nenhuma»:
-- !!! os 33 produtos com Escovado/ESCOVADO perdem a superfície no 3D, e gravar o aspeto dessas opções no ecrã
-- !!! (mexer só no metal) limpa a superfície. O resto (Acabamento, Superfície, Vidro) não depende de código: o 3D
-- !!! reconhece os atributos pelo código (acabamento_cor = geral nível 0; tonalidade = superfície) e os códigos ficam.
--
-- !!! DECISÃO DO DONO ANTES DE APLICAR: na «Superfície» ficam DUAS opções que se mostram «Mate» (MATE, sigla M, e
-- !!! Mate, sigla MAT) e DUAS que se mostram «Escovado» (ESCOVADO, E, e Escovado, ESC). O dono decidiu que são nomes
-- !!! diferentes e ficam separadas; mas a regra do próprio ecrã (fn_cat_chave_opcao, sem maiúsculas nem acentos)
-- !!! trata-as como a mesma opção: não deixaria criá-las assim, e renomear uma delas para o seu próprio nome dá
-- !!! «Esta opção já existe».
-- =============================================================================
--
-- O que faz (organização Mudelar, ids fixos lidos a 30/11/2026):
--   E. Esquema (a única mudança de esquema): a coluna attribute_option_group_values.superficie passa a aceitar
--      «escovada» (CHECK) e cat_aspeto_opcao também. Guarda: a constraint e a função têm de ser as lidas (ou já as
--      novas); senão RAISE EXCEPTION. Aplica-se em qualquer base onde o estado seja o lido (sem dados).
--   A1. Tirar (DELETE, com auditoria) as 161 opções sem produtos: Cor 36, Acabamento da cor 124, Acabamento antigo 1
--      (Transparente). Cor do corpo/frente e Acabamento do corpo/frente NÃO se tocam.
--   A2. Criar o atributo «Vidro» (code vidro, lista, has_aspect, sku_entra como o Acabamento antigo, sku_ordem livre
--      dada pelo trigger) e o seu grupo, como cat_guardar_atributo os cria.
--   A3. As 8 opções do Acabamento antigo mudam de grupo (a mesma linha: id, texto, nome mostrado, sigla e ordem
--      ficam), cada uma com o SEU nome:
--        Cromado (856)          → Acabamento, ao lado de CROMO: metal, polida, #CFD3D6 (como o CROMO).
--        Polido (22)            → Superfície, polida.
--        Escovado (11)          → Superfície, escovada.
--        Mate (9)               → Superfície, mate.
--        Natural (280)          → Superfície, mate.
--        Antiderrapante (74)    → Superfície, mate.
--        PVD (3)                → Superfície, acetinada.
--        Frost Plus (400)       → Vidro (sem metal nem superfície).
--      Nenhum destino tem uma opção com o MESMO value_text exato (MATE ≠ Mate, ESCOVADO ≠ Escovado).
--   A4. ESCOVADO (Superfície) passa de mate a escovada. BRILHO (polida) e MATE (mate) já estão certos.
--   A5. Os 1 655 valores de produto do Acabamento antigo mudam só de atributo (o texto fica). Os produtos que têm
--      metal + Escovado ou PVD ficam com o metal no Acabamento e o Escovado/PVD na Superfície.
--   A6. Os 13 eixos de família do Acabamento antigo (Natural/Antiderrapante, medida, posição 3) passam para a
--      Superfície (mesmo papel e posição).
--   A7. O Acabamento antigo, já vazio, sai com soft delete (deleted_at, como rpc_delete_product_attribute; o grupo
--      fica, vazio).
--   A8. Nomes dos atributos e dos seus grupos: «Acabamento da cor» → «Acabamento»; «Tonalidade» → «Superfície».
--
-- NÃO MEXE: códigos dos atributos, value_text, display_name e sigla de nenhuma opção, hex e fotos das opções que já
-- estavam no destino, products (nenhum SKU é regenerado), Cor do corpo/frente, Acabamento do corpo/frente, Textura,
-- «Brilho» e «Tipo de grelha» (já com soft delete), paletas, preços, categorias.
--
-- Âmbito (inerte, RAISE NOTICE e sai): a organização Mudelar não existe nesta base, ou nenhum dos atributos lidos
-- existe nela. Falha (RAISE EXCEPTION, nada fica): o estado não é o lido (qualquer guarda G*); estado a meio.
-- Idempotente: com o Acabamento antigo apagado, o Vidro criado e os dois nomes mudados, sai por NOTICE «já aplicada».
--
-- Números lidos a 30/11/2026 (guardas ANTES): 101 014 valores em 31 893 produtos (32 338 produtos); 619 opções;
-- 19 grupos; 1 409 eixos; 20 atributos (2 já com soft delete); 1 655 valores a mudar de atributo; 161 opções a 0.
-- Esperado DEPOIS: 101 014 valores em 31 893 produtos, cada linha igual à de antes salvo o atributo nas 1 655;
-- 458 opções; 20 grupos; 21 atributos (18 vivos); 1 409 eixos (Superfície 22, Acabamento 17, Acabamento antigo 0);
-- Acabamento 2 102 valores em 21 opções (CROMO 227, Cromado 856); Superfície 9 515 em 9; Vidro 400 em 1;
-- Cor 15 747 em 57; 8 produtos com Acabamento e Cor (eram 0): os bicolores Cromado, que no 3D passam a mostrar o cromo.
--
-- FOTOS: as 27 fotos das opções apagadas ficam no storage. Algumas são o MESMO ficheiro de opções vivas do Acabamento
-- do corpo/frente: uma limpeza futura do storage só pode apagar uma foto que nenhuma opção restante use. A migration
-- lista-as num NOTICE.
--
-- Efeitos laterais: triggers de auditoria (1 655 valores, 161 opções apagadas, 9 opções mexidas, 1 atributo e 1
-- grupo criados, 3 atributos e 2 grupos mexidos; os 13 eixos não são auditados), com
-- app.audit_source = 'migration:juntar_acabamentos', e updated_at.
-- REVERSÃO: fora da pasta das migrations (estar aqui é ser aplicada); a auditoria guarda as linhas apagadas.
-- ATENÇÃO antes do db push: `supabase db push` aplica TUDO o que estiver pendente; listar com
-- `supabase migration list --linked` imediatamente antes.
-- =============================================================================

SET lock_timeout = '5s';
SET statement_timeout = '10min';

-- ─── E. Esquema: «escovada» nas superfícies ──────────────────────────────────────────
-- Guarda: a constraint e a função têm de ser as lidas a 30/11/2026 (ou já as desta migration).
DO $esq$
DECLARE
  c_chk_antes constant text := 'CHECK (((superficie IS NULL) OR (superficie = ANY (ARRAY[''polida''::text, ''acetinada''::text, ''mate''::text]))))';
  c_fn_antes  constant text := '55f0533c4c2366d4a2941d17737a7d72';
  c_fn_depois constant text := '83e59ac00097f538d72a95138342d7c7';
  v_def text; v_md5 text;
BEGIN
  SELECT pg_get_constraintdef(co.oid) INTO v_def FROM pg_constraint co
  WHERE co.conrelid = 'public.attribute_option_group_values'::regclass
    AND co.conname = 'attribute_option_group_values_superficie_check' AND co.contype::text = 'c';
  IF v_def IS DISTINCT FROM c_chk_antes
     AND NOT (v_def LIKE '%''polida''%' AND v_def LIKE '%''acetinada''%' AND v_def LIKE '%''escovada''%' AND v_def LIKE '%''mate''%') THEN
    RAISE EXCEPTION 'E0: a constraint das superfícies não é a lida: %.', coalesce(v_def, '(não existe)');
  END IF;
  SELECT md5(replace(p.prosrc, chr(13), '')) INTO v_md5 FROM pg_proc p
  WHERE p.oid = to_regprocedure('public.cat_aspeto_opcao(uuid,uuid,boolean,text)');
  IF v_md5 IS NULL OR v_md5 NOT IN (c_fn_antes, c_fn_depois) THEN
    RAISE EXCEPTION 'E0: cat_aspeto_opcao não é a lida (md5 do corpo %, esperado % ou %).', coalesce(v_md5, '(não existe)'), c_fn_antes, c_fn_depois;
  END IF;
END $esq$;

ALTER TABLE public.attribute_option_group_values DROP CONSTRAINT IF EXISTS attribute_option_group_values_superficie_check;
ALTER TABLE public.attribute_option_group_values
  ADD CONSTRAINT attribute_option_group_values_superficie_check
    CHECK (superficie IS NULL OR superficie IN ('polida', 'acetinada', 'escovada', 'mate'));
COMMENT ON COLUMN public.attribute_option_group_values.superficie IS
  'Superfície por omissão da opção: polida, acetinada, escovada ou mate; NULL = nenhuma. Só conta quando o atributo tem has_aspect. Escreve-se por cat_aspeto_opcao.';

-- cat_aspeto_opcao (de 20270126400000_catalogo_aspeto_na_opcao.sql, a única versão; + 'escovada')
CREATE OR REPLACE FUNCTION public.cat_aspeto_opcao(p_org uuid, p_opcao uuid, p_metal boolean, p_superficie text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_user uuid := public.fn_cat_exigir(p_org, 'products.edit');
  c_max_texto constant integer := 20;
  a record; o record; v_grupo uuid; v_metal boolean; v_sup text;
BEGIN
  -- texto absurdo: recusado antes de qualquer trabalho
  IF length(p_superficie) > c_max_texto THEN
    RAISE EXCEPTION 'A superfície não é válida: escolha polida, acetinada, escovada ou mate.' USING ERRCODE = 'CT002';
  END IF;

  -- o atributo fica preso até ao fim (o mesmo que cat_editar_opcao e cat_definir_aspeto_atributo prendem)
  SELECT pa.id, pa.label, pa.has_aspect AS tem_aspeto, g.organization_id AS grupo_org INTO a
  FROM attribute_option_group_values ov
  JOIN attribute_option_groups g ON g.id = ov.group_id
  JOIN product_attributes pa ON pa.id = g.attribute_id
  WHERE ov.id = p_opcao AND pa.organization_id = p_org AND pa.deleted_at IS NULL
    AND (g.organization_id = p_org OR g.organization_id IS NULL)
  FOR NO KEY UPDATE OF pa;
  IF NOT FOUND THEN RAISE EXCEPTION 'Opção não encontrada.' USING ERRCODE = 'CT003'; END IF;
  IF a.grupo_org IS NULL THEN
    RAISE EXCEPTION 'Opção partilhada: não se pode alterar aqui.' USING ERRCODE = 'CT002';
  END IF;
  IF NOT a.tem_aspeto THEN
    RAISE EXCEPTION 'Ligue primeiro «Tem aspeto» no atributo «%».', a.label USING ERRCODE = 'CT002';
  END IF;

  -- só a opção do grupo em uso (o mesmo que ler e gravar usam)
  v_grupo := public.fn_cat_grupo_do_atributo(a.id, p_org);
  SELECT ov.id, ov.is_metal AS metal, ov.superficie INTO o
  FROM attribute_option_group_values ov WHERE ov.id = p_opcao AND ov.group_id = v_grupo FOR NO KEY UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Opção não encontrada.' USING ERRCODE = 'CT003'; END IF;

  -- metal: NULL não mexe
  v_metal := coalesce(p_metal, o.metal);

  -- superfície: NULL não mexe; '' limpa; senão polida | acetinada | escovada | mate
  IF p_superficie IS NULL THEN
    v_sup := o.superficie;
  ELSIF btrim(p_superficie) = '' THEN
    v_sup := NULL;
  ELSE
    v_sup := lower(btrim(p_superficie));
    IF v_sup NOT IN ('polida', 'acetinada', 'escovada', 'mate') THEN
      RAISE EXCEPTION 'A superfície «%» não é válida: escolha polida, acetinada, escovada ou mate.', v_sup USING ERRCODE = 'CT002';
    END IF;
  END IF;

  UPDATE attribute_option_group_values ov SET is_metal = v_metal, superficie = v_sup
  WHERE ov.id = p_opcao AND (ov.is_metal, ov.superficie) IS DISTINCT FROM (v_metal, v_sup);

  RETURN jsonb_build_object(
    'opcao', jsonb_build_object('id', o.id, 'metal', v_metal, 'superficie', v_sup),
    'anterior', jsonb_build_object('metal', o.metal, 'superficie', o.superficie));
END $function$;

-- os mesmos direitos que já tinha (CREATE OR REPLACE mantém-nos; repete-se para ficar escrito)
REVOKE ALL ON FUNCTION public.cat_aspeto_opcao(uuid,uuid,boolean,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cat_aspeto_opcao(uuid,uuid,boolean,text) TO authenticated, service_role;
COMMENT ON FUNCTION public.cat_aspeto_opcao(uuid,uuid,boolean,text) IS
  'Põe o aspeto de uma opção (é metal; superfície polida/acetinada/escovada/mate) num atributo com has_aspect. NULL = não mexe; superfície '''' = limpa. Devolve {opcao, anterior}. Exige products.edit.';

-- ─── A. Dados da Mudelar ─────────────────────────────────────────────────────────────
DO $mig$
DECLARE
  c_org         constant uuid := '3242e925-da26-459a-8258-be04d904e355';
  c_fonte       constant text := 'migration:juntar_acabamentos';
  -- atributos e grupos (ids lidos na RH a 30/11/2026; o Vidro e o seu grupo são novos, com id fixo)
  c_a_acab      constant uuid := 'd3a0a0e9-53a2-406c-b2d9-6c8be05c2aa1';
  c_g_acab      constant uuid := 'dc412c99-6123-4a89-8117-40d7a72272ec';
  c_a_acor      constant uuid := 'c9e95561-0976-4b8b-9c3b-3c2dda8eafd0';
  c_g_acor      constant uuid := 'd5667f24-0b2b-420c-a37f-faea74dd6684';
  c_a_ton       constant uuid := 'af171aa4-98a6-41b8-804c-470570d8ce0e';
  c_g_ton       constant uuid := '17ab62b0-5fd1-46f7-87a4-9844f51170d2';
  c_a_cor       constant uuid := '98b65c86-5545-43cf-b8b1-e2d2f302ad91';
  c_g_cor       constant uuid := 'e3f956bb-e5b8-465b-8d8d-a54167e7a60d';
  c_a_vidro     constant uuid := 'd78a0d39-5fde-459b-871a-5f3237b78d33';
  c_g_vidro     constant uuid := 'acc0e9e3-1b84-448d-9bd3-c31730ccec96';
  c_cromo       constant uuid := '682a598c-8d24-4670-a153-672dbddf0563';
  c_esc_ton     constant uuid := '96ee7df1-13a2-4503-a236-0bc21a0ae6ad';
  c_marriot     constant uuid := '2daaf3ea-c5a5-4315-bc98-f10fa76a7755';
  c_sku_marriot constant text := 'TM-TL-0003-CRD';
  -- números lidos a 30/11/2026
  c_pav_total   constant integer := 101014;
  c_pav_prod    constant integer := 31893;
  c_produtos    constant integer := 32338;
  c_opcoes      constant integer := 619;
  c_opcoes_fim  constant integer := 458;
  c_grupos      constant integer := 19;
  c_grupos_fim  constant integer := 20;
  c_eixos       constant integer := 1409;
  c_atributos   constant integer := 20;
  c_atrib_fim   constant integer := 21;
  c_vivos_fim   constant integer := 18;
  c_reescritas  constant integer := 1655;
  c_apagar      constant integer := 161;
  c_membros     constant integer := 14637;
  c_bicolores   constant integer := 8;
  c_sku_vidro   constant integer := 21;
  c_ordem_vidro constant integer := 18;
  v_n bigint; v_m bigint; v_k bigint; v_d bigint; v_txt text;
  v_criador uuid; v_sku_entra boolean;
  v_h_outros_atr text; v_h_outros_grp text; v_h_outros_opc text; v_h_outros_val text; v_h_prod text; v_h_membros text;
  v_sig_n bigint; v_sig_d bigint; v_sig_falta bigint; v_skus_dist bigint;
BEGIN
  -- ─── 0. Âmbito (inerte) ───────────────────────────────────────────────────────────
  IF NOT EXISTS (SELECT 1 FROM anew_organizations o WHERE o.id = c_org AND o.name = 'Mudelar' AND o.deleted_at IS NULL) THEN
    RAISE NOTICE 'juntar_acabamentos: a organização Mudelar (%) não existe nesta base — nada a fazer.', c_org;
    RETURN;
  END IF;
  SELECT count(*) INTO v_n FROM product_attributes a
  WHERE a.organization_id = c_org AND a.id IN (c_a_acab, c_a_acor, c_a_ton, c_a_cor);
  IF v_n = 0 THEN
    RAISE NOTICE 'juntar_acabamentos: os atributos lidos na base de RH não existem aqui — nada a fazer.';
    RETURN;
  END IF;

  -- os mesmos locks de quem cria atributos, a ordem do SKU e as siglas das opções
  PERFORM pg_advisory_xact_lock(hashtextextended('cat_guardar_atributo:' || c_org::text, 0));
  PERFORM pg_advisory_xact_lock(hashtextextended('cat_sku_config:' || c_org::text, 0));
  PERFORM pg_advisory_xact_lock(hashtextextended('cat_sigla_opc:' || g.g::text, 0))
  FROM (SELECT x AS g FROM unnest(ARRAY[c_g_acab, c_g_acor, c_g_ton, c_g_cor, c_g_vidro]) AS x ORDER BY x) g;

  -- ─── 1. O que se faz (tabelas temporárias) ────────────────────────────────────────
  DROP TABLE IF EXISTS pg_temp._ja_attr, pg_temp._ja_mover, pg_temp._ja_alvo, pg_temp._ja_sup, pg_temp._ja_zero,
    pg_temp._ja_ids, pg_temp._ja_val_antes, pg_temp._ja_opc_esp, pg_temp._ja_atr_esp, pg_temp._ja_grp_esp, pg_temp._ja_eixo_esp;

  -- os 4 atributos que já existem e são tocados: código, nome antes e depois, grupo, opções e valores antes e depois
  CREATE TEMP TABLE _ja_attr (id uuid PRIMARY KEY, code text NOT NULL, label_antes text NOT NULL, label_depois text NOT NULL,
    grupo uuid NOT NULL, opc_antes integer NOT NULL, opc_depois integer NOT NULL, val_antes integer NOT NULL,
    val_depois integer NOT NULL) ON COMMIT DROP;
  INSERT INTO _ja_attr VALUES
    (c_a_acab, 'acabamento',     'Acabamento',        'Acabamento', c_g_acab,   9,  0,  1655,     0),
    (c_a_acor, 'acabamento_cor', 'Acabamento da cor', 'Acabamento', c_g_acor, 144, 21,  1246,  2102),
    (c_a_ton,  'tonalidade',     'Tonalidade',        'Superfície', c_g_ton,    3,  9,  9116,  9515),
    (c_a_cor,  'cor',            'Cor',               'Cor',        c_g_cor,   93, 57, 15747, 15747);

  -- A3/A5: as 8 opções do Acabamento antigo, o destino (atributo e grupo), o aspeto novo e os produtos de cada uma
  CREATE TEMP TABLE _ja_mover (id uuid PRIMARY KEY, value_text text NOT NULL, sigla text NOT NULL, a_new uuid NOT NULL,
    g_new uuid NOT NULL, is_metal boolean NOT NULL, superficie text, hex text, n integer NOT NULL) ON COMMIT DROP;
  INSERT INTO _ja_mover VALUES
    ('09c35cef-4258-4793-aedc-cdf371bed7ad', 'Cromado',        'CRD', c_a_acor,  c_g_acor,  true,  'polida',    '#CFD3D6', 856),
    ('ae0acbd4-dd8e-4e1b-a373-94dbbf51e193', 'Polido',         'PL',  c_a_ton,   c_g_ton,   false, 'polida',    NULL,       22),
    ('7c56ea1c-3ce3-4a37-a609-181766b6f40d', 'Escovado',       'ESC', c_a_ton,   c_g_ton,   false, 'escovada',  NULL,       11),
    ('3e7ebee2-77d9-45c6-a801-282fd6805689', 'Mate',           'MAT', c_a_ton,   c_g_ton,   false, 'mate',      NULL,        9),
    ('26c66667-dddd-47b2-adf1-5e4d4bcf3e0b', 'Natural',        'NAT', c_a_ton,   c_g_ton,   false, 'mate',      NULL,      280),
    ('51baff04-1e1d-40f6-bc09-08addeef37fb', 'Antiderrapante', 'AD',  c_a_ton,   c_g_ton,   false, 'mate',      NULL,       74),
    ('cda7ec9d-3f66-4076-b63b-740f24009cdd', 'PVD',            'PVD', c_a_ton,   c_g_ton,   false, 'acetinada', NULL,        3),
    ('d875c57f-157f-4734-8ae8-7bead8622d2c', 'Frost Plus',     'FP',  c_a_vidro, c_g_vidro, false, NULL,        NULL,      400);

  -- os produtos por opção no destino, antes e depois (as que já lá estavam e as que chegam)
  CREATE TEMP TABLE _ja_alvo (a uuid NOT NULL, t text NOT NULL, n_antes integer NOT NULL, n_depois integer NOT NULL,
    PRIMARY KEY (a, t)) ON COMMIT DROP;
  INSERT INTO _ja_alvo VALUES
    (c_a_acor, 'CROMO', 227, 227), (c_a_acor, 'Cromado', 0, 856),
    (c_a_ton, 'BRILHO', 4529, 4529), (c_a_ton, 'MATE', 4565, 4565), (c_a_ton, 'ESCOVADO', 22, 22),
    (c_a_ton, 'Polido', 0, 22), (c_a_ton, 'Escovado', 0, 11), (c_a_ton, 'Mate', 0, 9), (c_a_ton, 'Natural', 0, 280),
    (c_a_ton, 'Antiderrapante', 0, 74), (c_a_ton, 'PVD', 0, 3),
    (c_a_vidro, 'Frost Plus', 0, 400);

  -- A4: a superfície de cada opção da Superfície depois (ESCOVADO passa de mate a escovada)
  CREATE TEMP TABLE _ja_sup (t text PRIMARY KEY, sup_antes text, sup_depois text NOT NULL) ON COMMIT DROP;
  INSERT INTO _ja_sup VALUES
    ('BRILHO', 'polida', 'polida'), ('MATE', 'mate', 'mate'), ('ESCOVADO', 'mate', 'escovada'),
    ('Polido', NULL, 'polida'), ('Escovado', NULL, 'escovada'), ('Mate', NULL, 'mate'), ('Natural', NULL, 'mate'),
    ('Antiderrapante', NULL, 'mate'), ('PVD', NULL, 'acetinada');

  SELECT count(*), coalesce(sum(m.n), 0) INTO v_n, v_m FROM _ja_mover m;
  SELECT count(*) INTO v_k FROM _ja_alvo;
  IF v_n <> 8 OR v_m <> c_reescritas OR v_k <> 12 THEN
    RAISE EXCEPTION 'juntar_acabamentos: listas internas erradas (% opções a mover, esperadas 8; % valores, esperados %; % alvos, esperados 12).', v_n, v_m, c_reescritas, v_k;
  END IF;

  -- ─── 2. Já aplicada? A meio? ──────────────────────────────────────────────────────
  SELECT count(*) INTO v_n FROM product_attributes a WHERE a.id = c_a_acab AND a.organization_id = c_org AND a.deleted_at IS NOT NULL;
  SELECT count(*) INTO v_m FROM product_attributes a
  WHERE a.organization_id = c_org AND ((a.id = c_a_acor AND a.label = 'Acabamento') OR (a.id = c_a_ton AND a.label = 'Superfície'));
  SELECT count(*) INTO v_k FROM product_attributes a WHERE a.organization_id = c_org AND (a.id = c_a_vidro OR a.code = 'vidro');
  IF v_n = 1 AND v_m = 2 AND v_k = 1 THEN
    RAISE NOTICE 'juntar_acabamentos: já aplicada (Acabamento antigo apagado, Vidro criado, nomes Acabamento e Superfície) — nada a fazer.';
    RETURN;
  END IF;
  IF v_n > 0 OR v_m > 0 OR v_k > 0 THEN
    RAISE EXCEPTION 'juntar_acabamentos: estado a meio (Acabamento antigo apagado: %, nomes novos: % de 2, Vidro: %). Não se completa às cegas: rever.', v_n, v_m, v_k;
  END IF;

  -- os 4 atributos ficam presos até ao fim, por ordem fixa
  PERFORM 1 FROM product_attributes a WHERE a.id IN (SELECT x.id FROM _ja_attr x) AND a.organization_id = c_org ORDER BY a.id FOR UPDATE;

  -- ─── 3. Guardas ANTES (o estado tem de ser o lido a 30/11/2026) ───────────────────
  -- G0: os 4 atributos são os lidos (código, nome, vivos, grupo único da Mudelar e em uso), 20 atributos e 19 grupos;
  -- o Acabamento antigo com sku_entra e o seu criador; ninguém com o código vidro nem os ids do Vidro; nenhum outro
  -- atributo vivo com os nomes «Acabamento», «Superfície» ou «Vidro» (a regra do ecrã: fn_cat_chave_opcao)
  SELECT count(*) INTO v_n FROM _ja_attr x JOIN product_attributes a ON a.id = x.id
  WHERE a.organization_id = c_org AND a.code = x.code AND a.label = x.label_antes AND NOT a.is_measurement
    AND a.value_type = 'list' AND a.deleted_at IS NULL
    AND EXISTS (SELECT 1 FROM attribute_option_groups g WHERE g.id = x.grupo AND g.attribute_id = x.id AND g.organization_id = c_org)
    AND (SELECT count(*) FROM attribute_option_groups g WHERE g.attribute_id = x.id) = 1
    AND public.fn_cat_grupo_do_atributo(x.id, c_org) = x.grupo;
  SELECT count(*) INTO v_m FROM product_attributes a WHERE a.organization_id = c_org;
  SELECT count(*) INTO v_k FROM attribute_option_groups g WHERE g.organization_id = c_org;
  IF v_n <> 4 OR v_m <> c_atributos OR v_k <> c_grupos THEN
    SELECT string_agg(x.code || ': ' || coalesce(a.code, '(sem linha)') || ' / ' || coalesce(a.label, '-'), ', ') INTO v_txt
    FROM _ja_attr x LEFT JOIN product_attributes a ON a.id = x.id;
    RAISE EXCEPTION 'G0: só % dos 4 atributos são os lidos; % atributos e % grupos na Mudelar (esperados 4, %, %): %.', v_n, v_m, v_k, c_atributos, c_grupos, v_txt;
  END IF;
  SELECT a.created_by, a.sku_entra INTO v_criador, v_sku_entra FROM product_attributes a
  WHERE a.id = c_a_acab AND a.organization_id = c_org AND a.sku_ordem = 19 AND NOT a.has_aspect;
  IF v_criador IS NULL OR v_sku_entra IS DISTINCT FROM true OR NOT EXISTS (SELECT 1 FROM anew_users u WHERE u.id = v_criador) THEN
    RAISE EXCEPTION 'G0: o Acabamento antigo não está como lido (sku_ordem 19, sku_entra, sem aspeto, criador existente).';
  END IF;
  SELECT count(*) INTO v_n FROM product_attributes a
  WHERE a.id NOT IN (c_a_acab, c_a_acor, c_a_ton) AND a.organization_id = c_org
    AND (a.code IN ('vidro', 'acabamento', 'tonalidade', 'acabamento_cor')
         OR (a.deleted_at IS NULL AND public.fn_cat_chave_opcao(a.label) IN ('acabamento', 'superficie', 'vidro')));
  SELECT count(*) INTO v_m FROM product_attributes a WHERE a.id = c_a_vidro;
  SELECT count(*) INTO v_k FROM attribute_option_groups g WHERE g.id = c_g_vidro;
  IF v_n > 0 OR v_m > 0 OR v_k > 0 THEN
    RAISE EXCEPTION 'G0: códigos ou nomes ocupados (% atributos), ou ids do Vidro já em uso (% atributo, % grupo). Esperado 0, 0, 0.', v_n, v_m, v_k;
  END IF;
  SELECT coalesce(max(a.sort_order), 0) + 1, coalesce(max(a.sku_ordem), 0) + 1 INTO v_n, v_m
  FROM product_attributes a WHERE a.organization_id = c_org AND a.deleted_at IS NULL;
  IF v_n <> c_ordem_vidro OR v_m <> c_sku_vidro THEN
    RAISE EXCEPTION 'G0: a ordem livre seria % e a posição no SKU %, esperadas % e %.', v_n, v_m, c_ordem_vidro, c_sku_vidro;
  END IF;

  -- G1: totais (valores, produtos, opções, eixos)
  SELECT count(*), count(DISTINCT v.product_id) INTO v_n, v_m
  FROM product_attribute_values v JOIN products p ON p.id = v.product_id AND p.organization_id = c_org;
  SELECT count(*) INTO v_k FROM products p WHERE p.organization_id = c_org;
  IF v_n <> c_pav_total OR v_m <> c_pav_prod OR v_k <> c_produtos THEN
    RAISE EXCEPTION 'G1: % valores em % produtos, % produtos na Mudelar (esperados %, %, %).', v_n, v_m, v_k, c_pav_total, c_pav_prod, c_produtos;
  END IF;
  SELECT count(*) INTO v_n FROM attribute_option_group_values o JOIN attribute_option_groups g ON g.id = o.group_id AND g.organization_id = c_org;
  SELECT count(*) INTO v_m FROM product_family_axes x JOIN product_families f ON f.id = x.family_id AND f.organization_id = c_org;
  IF v_n <> c_opcoes OR v_m <> c_eixos THEN
    RAISE EXCEPTION 'G1: % opções e % eixos de família na Mudelar (esperados % e %).', v_n, v_m, c_opcoes, c_eixos;
  END IF;
  -- valores de produtos de outras organizações em atributos da Mudelar: 0
  SELECT count(*) INTO v_n FROM product_attribute_values v JOIN products p ON p.id = v.product_id AND p.organization_id IS DISTINCT FROM c_org
  WHERE v.attribute_id IN (SELECT x.id FROM _ja_attr x);
  IF v_n > 0 THEN RAISE EXCEPTION 'G1: % valores de produtos de outras organizações nestes atributos (esperado 0).', v_n; END IF;

  -- G2: opções e valores por atributo
  SELECT string_agg(x.code || ' ' || r.no::text || '/' || x.opc_antes::text || ' opções, ' || r.nv::text || '/' || x.val_antes::text || ' valores', ', ')
    INTO v_txt
  FROM _ja_attr x
  CROSS JOIN LATERAL (SELECT (SELECT count(*) FROM attribute_option_group_values o WHERE o.group_id = x.grupo) AS no,
                             (SELECT count(*) FROM product_attribute_values v JOIN products p ON p.id = v.product_id AND p.organization_id = c_org
                              WHERE v.attribute_id = x.id) AS nv) r
  WHERE r.no <> x.opc_antes OR r.nv <> x.val_antes;
  IF v_txt IS NOT NULL THEN RAISE EXCEPTION 'G2: opções ou valores diferentes dos lidos: %.', v_txt; END IF;

  -- G3: os valores a mudar de atributo e os das opções de destino
  SELECT string_agg(m.value_text || ' ' || r.n::text || '/' || m.n::text, ', ') INTO v_txt
  FROM _ja_mover m
  CROSS JOIN LATERAL (SELECT count(*) AS n FROM product_attribute_values v JOIN products p ON p.id = v.product_id AND p.organization_id = c_org
                      WHERE v.attribute_id = c_a_acab AND v.value_text = m.value_text) r
  WHERE r.n <> m.n;
  IF v_txt IS NOT NULL THEN RAISE EXCEPTION 'G3: valores a mover diferentes dos lidos: %.', v_txt; END IF;
  SELECT string_agg(t.t || ' ' || r.n::text || '/' || t.n_antes::text, ', ') INTO v_txt
  FROM _ja_alvo t
  CROSS JOIN LATERAL (SELECT count(*) AS n FROM product_attribute_values v JOIN products p ON p.id = v.product_id AND p.organization_id = c_org
                      WHERE v.attribute_id = t.a AND v.value_text = t.t) r
  WHERE r.n <> t.n_antes;
  IF v_txt IS NOT NULL THEN RAISE EXCEPTION 'G3: valores das opções de destino diferentes dos lidos: %.', v_txt; END IF;

  -- G4: nenhum produto fica com dois valores no mesmo atributo (o destino já com valor)
  SELECT count(*) INTO v_n FROM product_attribute_values v
  JOIN products p ON p.id = v.product_id AND p.organization_id = c_org
  JOIN _ja_mover m ON v.attribute_id = c_a_acab AND m.value_text = v.value_text
  WHERE EXISTS (SELECT 1 FROM product_attribute_values w WHERE w.product_id = v.product_id AND w.attribute_id = m.a_new);
  IF v_n > 0 THEN RAISE EXCEPTION 'G4: % produtos já têm valor no atributo de destino (esperado 0). Violaria (product_id, attribute_id).', v_n; END IF;

  -- G5: as opções a 0 produtos (lista recalculada, conferida pelo número e pela impressão digital dos ids)
  CREATE TEMP TABLE _ja_zero (id uuid PRIMARY KEY, grupo uuid NOT NULL, value_text text NOT NULL, foto_path text) ON COMMIT DROP;
  INSERT INTO _ja_zero
  SELECT o.id, o.group_id, o.value_text::text, o.foto_path
  FROM attribute_option_group_values o JOIN _ja_attr x ON x.grupo = o.group_id
  WHERE x.id IN (c_a_cor, c_a_acor, c_a_acab)
    AND NOT EXISTS (SELECT 1 FROM product_attribute_values v WHERE v.attribute_id = x.id AND v.value_text = o.value_text::text);
  SELECT string_agg(e.g::text || ' ' || coalesce(r.n, 0)::text || '/' || e.n::text, ', ') INTO v_txt
  FROM (VALUES (c_g_cor, 36, '0ce93e54c3f6202ac9fff1029f0e35cb'), (c_g_acor, 124, '1b77e3ad6ee0fd737fb710ffcdbb05e4'),
               (c_g_acab, 1, 'ec07084cdfe706160a0c331783969339')) AS e(g, n, h)
  LEFT JOIN (SELECT z.grupo, count(*) AS n, md5(string_agg(z.id::text, ',' ORDER BY z.id)) AS h FROM _ja_zero z GROUP BY z.grupo) r ON r.grupo = e.g
  WHERE r.n IS DISTINCT FROM e.n::bigint OR r.h IS DISTINCT FROM e.h;
  IF v_txt IS NOT NULL THEN
    RAISE EXCEPTION 'G5: as opções a 0 produtos não são as lidas (grupo contagem/esperada; Cor 36, Acabamento da cor 124, Acabamento 1): %.', v_txt;
  END IF;
  SELECT count(*), count(*) FILTER (WHERE z.foto_path IS NOT NULL) INTO v_n, v_m FROM _ja_zero z;
  IF v_n <> c_apagar OR v_m <> 27 THEN RAISE EXCEPTION 'G5: % opções a 0 produtos, % com foto (esperadas % e 27).', v_n, v_m, c_apagar; END IF;

  -- G6: as 8 opções a mover existem no Acabamento antigo com o texto e a sigla lidos, sem aspeto, hex nem foto;
  -- o grupo do Acabamento antigo fica todo coberto (8 a mover e 1 a 0, o Transparente)
  SELECT count(*) INTO v_n FROM _ja_mover x JOIN attribute_option_group_values o ON o.id = x.id AND o.group_id = c_g_acab
    AND o.value_text::text = x.value_text AND o.sigla = x.sigla AND NOT o.is_metal AND o.superficie IS NULL
    AND o.hex_color IS NULL AND o.foto_path IS NULL;
  SELECT count(*) INTO v_m FROM attribute_option_group_values o WHERE o.group_id = c_g_acab
    AND o.id NOT IN (SELECT x.id FROM _ja_mover x) AND o.id NOT IN (SELECT z.id FROM _ja_zero z);
  IF v_n <> 8 OR v_m > 0 THEN
    RAISE EXCEPTION 'G6: % de 8 opções a mover como lidas; % opções do Acabamento antigo sem destino (esperado 0).', v_n, v_m;
  END IF;
  -- no destino, nem o texto exato nem a sigla estão ocupados (fora das opções a 0, que saem antes)
  SELECT count(*) INTO v_n FROM attribute_option_group_values o JOIN _ja_mover x ON o.group_id = x.g_new
    AND (o.sigla = x.sigla OR o.value_text::text = x.value_text)
  WHERE o.id NOT IN (SELECT z.id FROM _ja_zero z);
  IF v_n > 0 THEN RAISE EXCEPTION 'G6: % opções do destino com o mesmo texto ou a mesma sigla das que chegam (esperado 0).', v_n; END IF;
  -- o CROMO é metal polido #CFD3D6 com CRO; a Superfície tem as 3 lidas (BRILHO polida B, MATE mate M, ESCOVADO mate E)
  IF NOT EXISTS (SELECT 1 FROM attribute_option_group_values o WHERE o.id = c_cromo AND o.group_id = c_g_acor AND o.value_text = 'CROMO'
                 AND o.sigla = 'CRO' AND o.is_metal AND o.superficie = 'polida' AND upper(o.hex_color) = '#CFD3D6') THEN
    RAISE EXCEPTION 'G6: a opção CROMO (%) não é metal polido com #CFD3D6 e sigla CRO.', c_cromo;
  END IF;
  SELECT count(*) INTO v_n FROM attribute_option_group_values o
  JOIN (VALUES ('BRILHO', 'B'), ('MATE', 'M'), ('ESCOVADO', 'E')) AS e(t, s) ON e.t = o.value_text::text AND e.s = o.sigla
  JOIN _ja_sup s ON s.t = o.value_text::text AND s.sup_antes = o.superficie
  WHERE o.group_id = c_g_ton AND NOT o.is_metal AND o.hex_color IS NULL AND o.foto_path IS NULL;
  IF v_n <> 3 OR NOT EXISTS (SELECT 1 FROM attribute_option_group_values o WHERE o.id = c_esc_ton AND o.group_id = c_g_ton
                                                                             AND o.value_text = 'ESCOVADO' AND o.superficie = 'mate')
     OR NOT EXISTS (SELECT 1 FROM product_attributes a WHERE a.id = c_a_ton AND a.has_aspect AND NOT coalesce(a.has_hex_color, false) AND NOT a.has_photo)
     OR NOT EXISTS (SELECT 1 FROM product_attributes a WHERE a.id = c_a_acor AND a.has_aspect AND a.has_hex_color) THEN
    RAISE EXCEPTION 'G6: a Tonalidade ou o Acabamento da cor não estão como lidos (% de 3 opções da Tonalidade certas).', v_n;
  END IF;

  -- G7: eixos de família: 13 no Acabamento antigo (medida, posição 3, famílias da Mudelar); nenhuma família tem já a
  -- Tonalidade; todos os membros dessas famílias têm Natural ou Antiderrapante (os dois vão para a Superfície)
  SELECT count(*), count(*) FILTER (WHERE x.papel = 'medida' AND x.posicao = 3 AND f.organization_id = c_org)
    INTO v_n, v_m
  FROM product_family_axes x JOIN product_families f ON f.id = x.family_id WHERE x.attribute_id = c_a_acab;
  SELECT count(*) INTO v_k FROM product_family_axes x
  WHERE x.attribute_id = c_a_ton AND x.family_id IN (SELECT y.family_id FROM product_family_axes y WHERE y.attribute_id = c_a_acab);
  SELECT count(*) INTO v_d FROM product_family_axes x
  JOIN product_family_members mem ON mem.family_id = x.family_id
  LEFT JOIN product_attribute_values v ON v.product_id = mem.product_id AND v.attribute_id = c_a_acab
  LEFT JOIN _ja_mover m ON m.value_text = v.value_text
  WHERE x.attribute_id = c_a_acab AND (m.a_new IS DISTINCT FROM c_a_ton);
  IF v_n <> 13 OR v_m <> 13 OR v_k <> 0 OR v_d <> 0 THEN
    RAISE EXCEPTION 'G7: eixos do Acabamento % (esperados 13), % como lidos, % famílias já com Tonalidade, % membros cujo valor não vai para a Superfície (esperados 13, 13, 0, 0).', v_n, v_m, v_k, v_d;
  END IF;
  SELECT count(*) INTO v_n FROM product_family_axes x WHERE x.attribute_id = c_a_ton;
  SELECT count(*) INTO v_m FROM product_family_axes x WHERE x.attribute_id = c_a_acor;
  IF v_n <> 9 OR v_m <> 17 THEN RAISE EXCEPTION 'G7: % eixos na Tonalidade e % no Acabamento da cor (esperados 9 e 17).', v_n, v_m; END IF;

  -- G8: referências ao que sai (o atributo e o grupo do Acabamento antigo, as 161 opções) e aos 4 atributos tocados
  CREATE TEMP TABLE _ja_ids (u text PRIMARY KEY) ON COMMIT DROP;
  INSERT INTO _ja_ids VALUES (c_a_acab::text), (c_g_acab::text);
  INSERT INTO _ja_ids SELECT z.id::text FROM _ja_zero z;
  SELECT count(*) INTO v_n FROM _ja_ids;
  IF v_n <> 163 THEN RAISE EXCEPTION 'G8: % ids a procurar (esperados 163: 1 atributo, 1 grupo, 161 opções).', v_n; END IF;

  -- por coluna (FKs e colunas sem FK, para os 4 atributos e os 4 grupos tocados) e por texto (ids dentro de JSON)
  SELECT string_agg(r.t || ' ' || r.n::text, ', ') INTO v_txt FROM (
              SELECT 'product_attribute_value_prices' t, count(*) n FROM product_attribute_value_prices x WHERE x.attribute_id IN (SELECT a.id FROM _ja_attr a)
    UNION ALL SELECT 'product_attribute_price_ranges', count(*) FROM product_attribute_price_ranges x WHERE x.attribute_id IN (SELECT a.id FROM _ja_attr a)
    UNION ALL SELECT 'product_attribute_organizations', count(*) FROM product_attribute_organizations x WHERE x.attribute_id IN (SELECT a.id FROM _ja_attr a)
    UNION ALL SELECT 'category_attributes', count(*) FROM category_attributes x WHERE x.attribute_id IN (SELECT a.id FROM _ja_attr a)
    UNION ALL SELECT 'category_attribute_palettes', count(*) FROM category_attribute_palettes x
              WHERE x.attribute_id IN (SELECT a.id FROM _ja_attr a) OR x.base_group_id IN (SELECT a.grupo FROM _ja_attr a)
                 OR EXISTS (SELECT 1 FROM regexp_matches(coalesce(x.additional_values::text, '') || ' ' || coalesce(x.excluded_values::text, ''),
                            '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', 'g') AS m(u) JOIN _ja_ids i ON i.u = (m.u)[1])
    UNION ALL SELECT 'product_config_slots', count(*) FROM product_config_slots x
              WHERE x.attribute_id IN (SELECT a.id FROM _ja_attr a)
                 OR EXISTS (SELECT 1 FROM regexp_matches(coalesce(x.metadata::text, ''), '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', 'g') AS m(u)
                            JOIN _ja_ids i ON i.u = (m.u)[1])
    UNION ALL SELECT 'product_config_slot_options', count(*) FROM product_config_slot_options x
              WHERE x.attribute_value_id::text IN (SELECT i.u FROM _ja_ids i)
                 OR EXISTS (SELECT 1 FROM regexp_matches(coalesce(x.metadata::text, ''), '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', 'g') AS m(u)
                            JOIN _ja_ids i ON i.u = (m.u)[1])
    UNION ALL SELECT 'product_config_rules', count(*) FROM product_config_rules x
              WHERE EXISTS (SELECT 1 FROM regexp_matches(to_jsonb(x)::text, '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', 'g') AS m(u)
                            JOIN _ja_ids i ON i.u = (m.u)[1])
    UNION ALL SELECT 'product_codes', count(*) FROM product_codes x
              WHERE EXISTS (SELECT 1 FROM regexp_matches(coalesce(x.context::text, ''), '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', 'g') AS m(u)
                            JOIN _ja_ids i ON i.u = (m.u)[1])
    UNION ALL SELECT 'cat_config_3d', count(*) FROM cat_config_3d x
              WHERE EXISTS (SELECT 1 FROM regexp_matches(coalesce(x.ligacoes::text, '') || ' ' || coalesce(x.eixos::text, ''),
                            '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', 'g') AS m(u) JOIN _ja_ids i ON i.u = (m.u)[1])
    UNION ALL SELECT 'product_attribute_values.value_json', count(*) FROM product_attribute_values x
              WHERE x.value_json IS NOT NULL
                AND EXISTS (SELECT 1 FROM regexp_matches(x.value_json::text, '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', 'g') AS m(u)
                            JOIN _ja_ids i ON i.u = (m.u)[1])
    UNION ALL SELECT 'product_attributes.options', count(*) FROM product_attributes x
              WHERE EXISTS (SELECT 1 FROM regexp_matches(coalesce(x.options::text, '') || ' ' || coalesce(x.allowed_values::text, ''),
                            '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', 'g') AS m(u) JOIN _ja_ids i ON i.u = (m.u)[1])
    UNION ALL SELECT 'ops_ordem_tarefa_medicao', count(*) FROM ops_ordem_tarefa_medicao x WHERE x.opcao_id::text IN (SELECT i.u FROM _ja_ids i)
    UNION ALL SELECT 'ops_obra_tarefa', count(*) FROM ops_obra_tarefa x
              WHERE EXISTS (SELECT 1 FROM regexp_matches(coalesce(x.materiais_crm::text, '') || ' ' || coalesce(x.fatores::text, ''),
                            '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', 'g') AS m(u) JOIN _ja_ids i ON i.u = (m.u)[1])
    UNION ALL SELECT 'ops_obra_servico_tarefa', count(*) FROM ops_obra_servico_tarefa x
              WHERE EXISTS (SELECT 1 FROM regexp_matches(coalesce(x.condicao::text, '') || ' ' || coalesce(x.encaixe::text, ''),
                            '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', 'g') AS m(u) JOIN _ja_ids i ON i.u = (m.u)[1])
    -- os atributos escolhidos em orçamentos e encomendas guardam-se por TEXTO: lidos vazios em toda a base a 30/11
    UNION ALL SELECT 'quote_lines.selected_attributes', count(*) FROM quote_lines x
              WHERE x.selected_attributes IS NOT NULL AND x.selected_attributes::text NOT IN ('{}', '[]', 'null')
    UNION ALL SELECT 'purchase_order_items.selected_attributes', count(*) FROM purchase_order_items x
              WHERE x.selected_attributes IS NOT NULL AND x.selected_attributes::text NOT IN ('{}', '[]', 'null')
    UNION ALL SELECT 'quote_template_items.default_attributes', count(*) FROM quote_template_items x
              WHERE x.default_attributes IS NOT NULL AND x.default_attributes::text NOT IN ('{}', '[]', 'null')
  ) r WHERE r.n > 0;
  IF v_txt IS NOT NULL THEN
    RAISE EXCEPTION 'G8: há referências aos atributos, grupos ou opções tocados (%). Nada se muda: rever.', v_txt;
  END IF;

  -- G9: o SKU da torneira MARRIOT Cromo (o que cat_gerar_sku_produto daria e o guardado)
  SELECT concat_ws('-', z.pt ->> 'prefixo', lpad(z.n::text, 4, '0'), z.pt ->> 'resto') INTO v_txt
  FROM products p
  CROSS JOIN LATERAL (SELECT public.fn_cat_sku_partes(c_org, p.category_id, p.subcategory_id,
           (SELECT coalesce(jsonb_agg(jsonb_build_object('atributo', v.attribute_id, 'sigla', o.sigla,
                     'medida', (CASE WHEN a.is_measurement THEN public.fn_cat_medida_ler(v.value_json, v.unit) END))), '[]'::jsonb)
            FROM product_attribute_values v
            JOIN product_attributes a ON a.id = v.attribute_id AND a.organization_id = c_org AND a.deleted_at IS NULL
            LEFT JOIN attribute_option_group_values o ON NOT a.is_measurement AND o.group_id = public.fn_cat_grupo_do_atributo(a.id, c_org)
                 AND o.value_text = v.value_text
            WHERE v.product_id = p.id)) AS pt,
           public.fn_cat_modelo_numero(c_org, p.subcategory_id, p.model_id) AS n) z
  WHERE p.id = c_marriot AND p.organization_id = c_org;
  IF v_txt IS DISTINCT FROM c_sku_marriot
     OR NOT EXISTS (SELECT 1 FROM products p WHERE p.id = c_marriot AND p.organization_id = c_org AND p.sku = c_sku_marriot) THEN
    RAISE EXCEPTION 'G9: o SKU da MARRIOT Cromo (%) não é o lido (esperado %, guardado e gerado).', coalesce(v_txt, '-'), c_sku_marriot;
  END IF;

  -- G10: famílias: cada membro tem uma combinação de valores dos eixos diferente dos outros membros da mesma família
  SELECT count(*), count(DISTINCT (s.family_id, s.sig)), sum(s.falta) INTO v_sig_n, v_sig_d, v_sig_falta FROM (
    SELECT mem.family_id, mem.product_id,
           string_agg(coalesce(v.value_text, v.value_json::text, '-'), '|' ORDER BY x.posicao) AS sig,
           count(*) FILTER (WHERE v.id IS NULL) AS falta
    FROM product_family_members mem
    JOIN product_family_axes x ON x.family_id = mem.family_id
    LEFT JOIN product_attribute_values v ON v.product_id = mem.product_id AND v.attribute_id = x.attribute_id
    WHERE mem.organization_id = c_org
    GROUP BY mem.family_id, mem.product_id) s;
  IF v_sig_n <> c_membros OR v_sig_d <> c_membros OR v_sig_falta <> 0 THEN
    RAISE EXCEPTION 'G10: % membros de família com eixos, % combinações distintas, % eixos por preencher (esperados %, %, 0).', v_sig_n, v_sig_d, v_sig_falta, c_membros, c_membros;
  END IF;

  -- G11: produtos com Acabamento da cor e Cor ao mesmo tempo: 0 (depois serão os 8 bicolores Cromado)
  SELECT count(*) INTO v_n FROM product_attribute_values a JOIN products p ON p.id = a.product_id AND p.organization_id = c_org
  JOIN product_attribute_values b ON b.product_id = a.product_id AND b.attribute_id = c_a_cor WHERE a.attribute_id = c_a_acor;
  SELECT count(*) INTO v_m FROM product_attribute_values a JOIN products p ON p.id = a.product_id AND p.organization_id = c_org
  JOIN product_attribute_values b ON b.product_id = a.product_id AND b.attribute_id = c_a_cor WHERE a.attribute_id = c_a_acab AND a.value_text = 'Cromado';
  IF v_n <> 0 OR v_m <> c_bicolores THEN
    RAISE EXCEPTION 'G11: % produtos com Acabamento da cor e Cor, % com Cromado e Cor (esperados 0 e %).', v_n, v_m, c_bicolores;
  END IF;

  -- ─── 4. Fotografia antes ──────────────────────────────────────────────────────────
  -- cada valor de produto da Mudelar, com o atributo de destino (NULL = fica)
  CREATE TEMP TABLE _ja_val_antes ON COMMIT DROP AS
  SELECT v.id, v.attribute_id, to_jsonb(v) - 'updated_at' - 'attribute_id' AS resto, m.a_new
  FROM product_attribute_values v
  JOIN products p ON p.id = v.product_id AND p.organization_id = c_org
  LEFT JOIN _ja_mover m ON v.attribute_id = c_a_acab AND m.value_text = v.value_text;
  -- cada opção da Mudelar que fica, como TEM de ficar (só o grupo e o aspeto das 8 e a superfície do ESCOVADO mudam)
  CREATE TEMP TABLE _ja_opc_esp ON COMMIT DROP AS
  SELECT o.id,
         (to_jsonb(o) - 'updated_at')
         || (CASE WHEN x.id IS NULL THEN '{}'::jsonb
                  ELSE jsonb_build_object('group_id', x.g_new, 'is_metal', x.is_metal, 'superficie', x.superficie, 'hex_color', x.hex) END)
         || (CASE WHEN o.id = c_esc_ton THEN jsonb_build_object('superficie', 'escovada') ELSE '{}'::jsonb END) AS j
  FROM attribute_option_group_values o
  JOIN attribute_option_groups g ON g.id = o.group_id AND g.organization_id = c_org
  LEFT JOIN _ja_mover x ON x.id = o.id
  WHERE o.id NOT IN (SELECT z.id FROM _ja_zero z);
  SELECT count(*) INTO v_n FROM _ja_opc_esp;
  IF v_n <> c_opcoes_fim THEN RAISE EXCEPTION 'juntar_acabamentos: % opções a ficar na Mudelar (esperadas %).', v_n, c_opcoes_fim; END IF;
  -- atributos e grupos da Mudelar que já existem (os nomes do Acabamento e da Superfície; o soft delete do antigo)
  CREATE TEMP TABLE _ja_atr_esp ON COMMIT DROP AS
  SELECT a.id, (to_jsonb(a) - 'updated_at')
               || (CASE WHEN a.id IN (c_a_acor, c_a_ton) THEN jsonb_build_object('label', x.label_depois) ELSE '{}'::jsonb END)
               || (CASE WHEN a.id = c_a_acab THEN jsonb_build_object('deleted_at', to_jsonb(now()), 'deleted_by', NULL) ELSE '{}'::jsonb END) AS j
  FROM product_attributes a LEFT JOIN _ja_attr x ON x.id = a.id
  WHERE a.organization_id = c_org;
  CREATE TEMP TABLE _ja_grp_esp ON COMMIT DROP AS
  SELECT g.id, (to_jsonb(g) - 'updated_at') || (CASE WHEN g.id = c_g_acor THEN jsonb_build_object('name', 'Acabamento')
                                                     WHEN g.id = c_g_ton THEN jsonb_build_object('name', 'Superfície')
                                                     ELSE '{}'::jsonb END) AS j
  FROM attribute_option_groups g WHERE g.organization_id = c_org;
  -- eixos de família da Mudelar (os 13 do Acabamento antigo passam para a Superfície)
  CREATE TEMP TABLE _ja_eixo_esp ON COMMIT DROP AS
  SELECT x.family_id, (CASE WHEN x.attribute_id = c_a_acab THEN c_a_ton ELSE x.attribute_id END) AS attribute_id, x.papel, x.posicao
  FROM product_family_axes x JOIN product_families f ON f.id = x.family_id AND f.organization_id = c_org;
  -- fora do âmbito (outras organizações) e o que não se toca (produtos, membros de família)
  SELECT md5(coalesce(string_agg(md5(to_jsonb(a)::text), '' ORDER BY a.id), '')) INTO v_h_outros_atr
  FROM product_attributes a WHERE a.organization_id IS DISTINCT FROM c_org;
  SELECT md5(coalesce(string_agg(md5(to_jsonb(g)::text), '' ORDER BY g.id), '')) INTO v_h_outros_grp
  FROM attribute_option_groups g WHERE g.organization_id IS DISTINCT FROM c_org;
  SELECT md5(coalesce(string_agg(md5(to_jsonb(o)::text), '' ORDER BY o.id), '')) INTO v_h_outros_opc
  FROM attribute_option_group_values o JOIN attribute_option_groups g ON g.id = o.group_id AND g.organization_id IS DISTINCT FROM c_org;
  SELECT md5(coalesce(string_agg(md5(to_jsonb(v)::text), '' ORDER BY v.id), '')) INTO v_h_outros_val
  FROM product_attribute_values v
  WHERE NOT EXISTS (SELECT 1 FROM products p WHERE p.id = v.product_id AND p.organization_id = c_org);
  SELECT md5(coalesce(string_agg(md5(to_jsonb(p)::text), '' ORDER BY p.id), '')), count(DISTINCT p.sku) INTO v_h_prod, v_skus_dist
  FROM products p WHERE p.organization_id = c_org;
  SELECT md5(coalesce(string_agg(m.family_id::text || ':' || m.product_id::text, ',' ORDER BY m.family_id, m.product_id), '')) INTO v_h_membros
  FROM product_family_members m WHERE m.organization_id = c_org;
  -- as fotos que ficam no storage e as que são o mesmo ficheiro de uma opção que fica
  SELECT string_agg(DISTINCT d.value_text || ' = ' || d.foto_path, ', ') INTO v_txt
  FROM _ja_zero d
  JOIN attribute_option_group_values o ON o.foto_path = d.foto_path AND o.id NOT IN (SELECT e.id FROM _ja_zero e)
  JOIN attribute_option_groups g ON g.id = o.group_id AND g.organization_id = c_org;
  RAISE NOTICE 'juntar_acabamentos: 27 fotos de opções apagadas ficam no storage. Partilhadas com opções que ficam (NÃO apagar do storage): %.', coalesce(v_txt, '-');

  PERFORM set_config('app.audit_source', c_fonte, true);

  -- ─── 5. Escrever ──────────────────────────────────────────────────────────────────
  -- A1: as 161 opções a 0 (Cor 36, Acabamento da cor 124, Acabamento antigo 1), uma a uma, só se continuarem a 0
  DELETE FROM attribute_option_group_values o
  USING _ja_zero d, attribute_option_groups g
  WHERE o.id = d.id AND o.group_id = d.grupo AND g.id = o.group_id AND g.organization_id = c_org
    AND g.id IN (c_g_cor, c_g_acor, c_g_acab)
    AND NOT EXISTS (SELECT 1 FROM product_attribute_values v WHERE v.attribute_id = g.attribute_id AND v.value_text = o.value_text::text);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> c_apagar THEN RAISE EXCEPTION 'juntar_acabamentos: % opções apagadas em vez de % (alguma ainda tinha produtos).', v_n, c_apagar; END IF;

  -- A2: o atributo «Vidro» e o seu grupo, como cat_guardar_atributo os cria (sku_ordem NULL: o trigger dá a livre)
  INSERT INTO product_attributes (id, organization_id, code, label, type, value_type, has_hex_color, has_photo, has_aspect,
                                  is_measurement, measurement_type, unit, pricing_type, valorization_type, is_variant_option,
                                  is_variant_attribute, sku_entra, sku_ordem, sort_order, created_by)
  VALUES (c_a_vidro, c_org, 'vidro', 'Vidro', 'select'::public.attribute_type, 'list', false, false, true,
          false, NULL, NULL, 'none', 'none', false, false, v_sku_entra, NULL, c_ordem_vidro, v_criador);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'juntar_acabamentos: % atributos Vidro criados em vez de 1.', v_n; END IF;
  INSERT INTO attribute_option_groups (id, attribute_id, organization_id, name, sort_order, is_active, created_by)
  VALUES (c_g_vidro, c_a_vidro, c_org, 'Vidro', c_ordem_vidro, true, v_criador);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'juntar_acabamentos: % grupos Vidro criados em vez de 1.', v_n; END IF;

  -- A3: as 8 opções mudam de grupo (a mesma linha: texto, nome, sigla e ordem ficam), com o aspeto do destino
  UPDATE attribute_option_group_values o
  SET group_id = x.g_new, is_metal = x.is_metal, superficie = x.superficie, hex_color = x.hex
  FROM _ja_mover x, attribute_option_groups g
  WHERE o.id = x.id AND o.group_id = c_g_acab AND o.value_text::text = x.value_text AND o.sigla = x.sigla
    AND g.id = x.g_new AND g.attribute_id = x.a_new AND g.organization_id = c_org;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 8 THEN RAISE EXCEPTION 'juntar_acabamentos: % opções mudaram de grupo em vez de 8.', v_n; END IF;

  -- A4: ESCOVADO (Superfície) passa de mate a escovada
  UPDATE attribute_option_group_values o
  SET superficie = 'escovada'
  FROM attribute_option_groups g
  WHERE o.id = c_esc_ton AND o.group_id = c_g_ton AND o.value_text = 'ESCOVADO' AND o.superficie = 'mate'
    AND g.id = o.group_id AND g.organization_id = c_org;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'juntar_acabamentos: % opções ESCOVADO passadas a escovada em vez de 1.', v_n; END IF;

  -- A5: os 1 655 valores de produto mudam só de atributo (a mesma linha, o mesmo texto)
  UPDATE product_attribute_values v
  SET attribute_id = m.a_new
  FROM _ja_mover m, products p
  WHERE v.attribute_id = c_a_acab AND v.value_text = m.value_text
    AND p.id = v.product_id AND p.organization_id = c_org;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> c_reescritas THEN RAISE EXCEPTION 'juntar_acabamentos: % valores mudaram de atributo em vez de %.', v_n, c_reescritas; END IF;

  -- A6: os 13 eixos de família do Acabamento antigo passam para a Superfície (mesmo papel e posição)
  UPDATE product_family_axes x
  SET attribute_id = c_a_ton
  FROM product_families f
  WHERE x.attribute_id = c_a_acab AND f.id = x.family_id AND f.organization_id = c_org;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 13 THEN RAISE EXCEPTION 'juntar_acabamentos: % eixos de família passados para a Superfície em vez de 13.', v_n; END IF;

  -- A7: o Acabamento antigo, vazio (sem valores, eixos nem opções), sai com soft delete
  UPDATE product_attributes a
  SET deleted_at = now(), deleted_by = NULL
  WHERE a.id = c_a_acab AND a.organization_id = c_org AND a.deleted_at IS NULL
    AND NOT EXISTS (SELECT 1 FROM product_attribute_values v WHERE v.attribute_id = a.id)
    AND NOT EXISTS (SELECT 1 FROM product_family_axes x WHERE x.attribute_id = a.id)
    AND NOT EXISTS (SELECT 1 FROM attribute_option_group_values o JOIN attribute_option_groups g ON g.id = o.group_id
                    WHERE g.attribute_id = a.id);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 1 THEN RAISE EXCEPTION 'juntar_acabamentos: % atributos Acabamento antigo apagados em vez de 1 (ainda não estava vazio).', v_n; END IF;

  -- A8: os nomes dos atributos e dos seus grupos: «Acabamento» e «Superfície» (os códigos ficam)
  UPDATE product_attributes a
  SET label = x.label_depois
  FROM _ja_attr x
  WHERE a.id = x.id AND a.id IN (c_a_acor, c_a_ton) AND a.organization_id = c_org AND a.label = x.label_antes;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 2 THEN RAISE EXCEPTION 'juntar_acabamentos: % atributos renomeados em vez de 2.', v_n; END IF;
  UPDATE attribute_option_groups g
  SET name = x.label_depois
  FROM _ja_attr x
  WHERE g.id = x.grupo AND g.id IN (c_g_acor, c_g_ton) AND g.attribute_id = x.id AND g.organization_id = c_org AND g.name = x.label_antes;
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> 2 THEN RAISE EXCEPTION 'juntar_acabamentos: % grupos renomeados em vez de 2.', v_n; END IF;

  -- ─── 6. Guardas DEPOIS (cada contagem é do que está ERRADO, ou o número esperado) ───
  -- C1: nenhum valor de produto perdido nem a mais; cada linha igual, salvo o atributo nas 1 655; nenhum produto com
  -- dois valores no mesmo atributo
  SELECT count(*), count(*) FILTER (WHERE b.a_new IS NOT NULL) INTO v_n, v_m FROM _ja_val_antes b;
  SELECT count(*) INTO v_k FROM _ja_val_antes b
  LEFT JOIN product_attribute_values v ON v.id = b.id
  WHERE v.id IS NULL OR v.attribute_id <> coalesce(b.a_new, b.attribute_id)
     OR (to_jsonb(v) - 'updated_at' - 'attribute_id') <> b.resto;
  IF v_n <> c_pav_total OR v_m <> c_reescritas OR v_k > 0 THEN
    RAISE EXCEPTION 'C1: % valores na fotografia (esperados %), % mudados (esperados %), % não ficaram como previsto (esperado 0).', v_n, c_pav_total, v_m, c_reescritas, v_k;
  END IF;
  SELECT count(*), count(DISTINCT v.product_id), count(DISTINCT (v.product_id, v.attribute_id)) INTO v_n, v_m, v_k
  FROM product_attribute_values v JOIN products p ON p.id = v.product_id AND p.organization_id = c_org;
  IF v_n <> c_pav_total OR v_m <> c_pav_prod OR v_k <> v_n THEN
    RAISE EXCEPTION 'C1: % valores em % produtos no fim, % pares produto/atributo distintos (esperados % em %, e iguais aos valores).', v_n, v_m, v_k, c_pav_total, c_pav_prod;
  END IF;

  -- C2: valores e opções por atributo (Acabamento antigo 0/0, Acabamento 2 102 em 21, Superfície 9 515 em 9,
  -- Cor 15 747 em 57, Vidro 400 em 1) e produtos por opção de destino
  SELECT string_agg(x.code || ' ' || r.no::text || '/' || x.opc_depois::text || ' opções, ' || r.nv::text || '/' || x.val_depois::text || ' valores', ', ')
    INTO v_txt
  FROM (SELECT y.id, y.code, y.grupo, y.opc_depois, y.val_depois FROM _ja_attr y
        UNION ALL SELECT c_a_vidro, 'vidro', c_g_vidro, 1, 400) x
  CROSS JOIN LATERAL (SELECT (SELECT count(*) FROM attribute_option_group_values o WHERE o.group_id = x.grupo) AS no,
                             (SELECT count(*) FROM product_attribute_values v JOIN products p ON p.id = v.product_id AND p.organization_id = c_org
                              WHERE v.attribute_id = x.id) AS nv) r
  WHERE r.no <> x.opc_depois OR r.nv <> x.val_depois;
  IF v_txt IS NOT NULL THEN RAISE EXCEPTION 'C2: opções ou valores por atributo diferentes dos esperados: %.', v_txt; END IF;
  SELECT string_agg(t.t || ' ' || r.n::text || '/' || t.n_depois::text, ', ') INTO v_txt
  FROM _ja_alvo t
  CROSS JOIN LATERAL (SELECT count(*) AS n FROM product_attribute_values v JOIN products p ON p.id = v.product_id AND p.organization_id = c_org
                      WHERE v.attribute_id = t.a AND v.value_text = t.t) r
  WHERE r.n <> t.n_depois;
  IF v_txt IS NOT NULL THEN RAISE EXCEPTION 'C2: produtos por opção diferentes dos esperados: %.', v_txt; END IF;

  -- C3: atributos, grupos e opções da Mudelar: 21 atributos (18 vivos), 20 grupos, 458 opções; as 161 não existem;
  -- cada opção, atributo e grupo que já existia está exactamente como previsto
  SELECT count(*), count(*) FILTER (WHERE a.deleted_at IS NULL) INTO v_n, v_m FROM product_attributes a WHERE a.organization_id = c_org;
  SELECT count(*) INTO v_k FROM attribute_option_groups g WHERE g.organization_id = c_org;
  SELECT count(*) INTO v_d FROM attribute_option_group_values o JOIN attribute_option_groups g ON g.id = o.group_id AND g.organization_id = c_org;
  IF v_n <> c_atrib_fim OR v_m <> c_vivos_fim OR v_k <> c_grupos_fim OR v_d <> c_opcoes_fim THEN
    RAISE EXCEPTION 'C3: % atributos (% vivos), % grupos, % opções (esperados %, %, %, %).', v_n, v_m, v_k, v_d, c_atrib_fim, c_vivos_fim, c_grupos_fim, c_opcoes_fim;
  END IF;
  SELECT count(*) INTO v_n FROM attribute_option_group_values o WHERE o.id IN (SELECT z.id FROM _ja_zero z);
  IF v_n > 0 THEN RAISE EXCEPTION 'C3: % opções a apagar ainda existem.', v_n; END IF;
  SELECT count(*) INTO v_n FROM _ja_opc_esp e LEFT JOIN attribute_option_group_values o ON o.id = e.id
  WHERE o.id IS NULL OR (to_jsonb(o) - 'updated_at') <> e.j;
  SELECT count(*) INTO v_m FROM _ja_atr_esp e LEFT JOIN product_attributes a ON a.id = e.id
  WHERE a.id IS NULL OR (to_jsonb(a) - 'updated_at') <> e.j;
  SELECT count(*) INTO v_k FROM _ja_grp_esp e LEFT JOIN attribute_option_groups g ON g.id = e.id
  WHERE g.id IS NULL OR (to_jsonb(g) - 'updated_at') <> e.j;
  IF v_n > 0 OR v_m > 0 OR v_k > 0 THEN
    RAISE EXCEPTION 'C3: % opções, % atributos e % grupos da Mudelar não ficaram como previsto (esperado 0, 0, 0).', v_n, v_m, v_k;
  END IF;
  -- o Vidro: lista, com aspeto, sem hex nem foto, sku_entra como o Acabamento antigo, posição livre no SKU, vivo; o
  -- seu grupo da Mudelar, o único, em uso, só com o Frost Plus
  IF NOT EXISTS (SELECT 1 FROM product_attributes a WHERE a.id = c_a_vidro AND a.organization_id = c_org AND a.code = 'vidro'
                 AND a.label = 'Vidro' AND a.value_type = 'list' AND a.type = 'select'::public.attribute_type AND a.has_aspect
                 AND NOT coalesce(a.has_hex_color, false) AND NOT a.has_photo AND NOT a.is_measurement
                 AND a.sku_entra = v_sku_entra AND a.sku_ordem = c_sku_vidro AND a.deleted_at IS NULL)
     OR public.fn_cat_grupo_do_atributo(c_a_vidro, c_org) IS DISTINCT FROM c_g_vidro
     OR (SELECT count(*) FROM attribute_option_groups g WHERE g.attribute_id = c_a_vidro) <> 1
     OR NOT EXISTS (SELECT 1 FROM attribute_option_group_values o WHERE o.group_id = c_g_vidro AND o.value_text = 'Frost Plus'
                    AND o.sigla = 'FP' AND NOT o.is_metal AND o.superficie IS NULL) THEN
    RAISE EXCEPTION 'C3: o atributo Vidro, o seu grupo ou a opção Frost Plus não ficaram como esperado.';
  END IF;
  -- o Acabamento e a Superfície: código igual, nome novo, com aspeto; o Acabamento antigo apagado
  IF NOT EXISTS (SELECT 1 FROM product_attributes a WHERE a.id = c_a_acor AND a.code = 'acabamento_cor' AND a.label = 'Acabamento' AND a.has_aspect AND a.deleted_at IS NULL)
     OR NOT EXISTS (SELECT 1 FROM product_attributes a WHERE a.id = c_a_ton AND a.code = 'tonalidade' AND a.label = 'Superfície' AND a.has_aspect AND a.deleted_at IS NULL)
     OR NOT EXISTS (SELECT 1 FROM product_attributes a WHERE a.id = c_a_acab AND a.code = 'acabamento' AND a.deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'C3: o Acabamento (acabamento_cor), a Superfície (tonalidade) ou o Acabamento antigo não ficaram como esperado.';
  END IF;
  -- nomes iguais à vista no mesmo atributo: só os 2 que o dono decidiu manter (Mate/MATE e Escovado/ESCOVADO, na Superfície)
  SELECT count(*), coalesce(string_agg(z.k, ', ' ORDER BY z.k), '-') INTO v_n, v_txt FROM (
    SELECT o.group_id, public.fn_cat_chave_opcao(coalesce(o.display_name, o.value_text)::text) AS k FROM attribute_option_group_values o
    WHERE o.group_id IN (c_g_acor, c_g_ton, c_g_cor, c_g_vidro) GROUP BY 1, 2 HAVING count(*) > 1) z;
  IF v_n <> 2 OR v_txt <> 'escovado, mate' THEN
    RAISE EXCEPTION 'C3: % nomes à vista repetidos no mesmo atributo (%); esperados 2 (escovado, mate), na Superfície.', v_n, v_txt;
  END IF;

  -- C4: aspeto: Cromado = metal polido #CFD3D6 com CRD no Acabamento, CROMO como estava; Superfície com as 9 superfícies;
  -- nenhuma opção do Acabamento com superfície sem hex (taparia a Cor no 3D); a coluna aceita «escovada»
  IF NOT EXISTS (SELECT 1 FROM attribute_option_group_values o WHERE o.group_id = c_g_acor AND o.value_text = 'Cromado'
                 AND o.display_name = 'Cromado' AND o.sigla = 'CRD' AND o.is_metal AND o.superficie = 'polida' AND upper(o.hex_color) = '#CFD3D6')
     OR NOT EXISTS (SELECT 1 FROM attribute_option_group_values o WHERE o.id = c_cromo AND o.group_id = c_g_acor AND o.value_text = 'CROMO'
                    AND o.sigla = 'CRO' AND o.is_metal AND o.superficie = 'polida' AND upper(o.hex_color) = '#CFD3D6') THEN
    RAISE EXCEPTION 'C4: o Cromado ou o CROMO não ficaram metal polido #CFD3D6 (CRD e CRO).';
  END IF;
  SELECT count(*) INTO v_n FROM attribute_option_group_values o
  JOIN _ja_sup s ON s.t = o.value_text::text AND o.superficie = s.sup_depois
  WHERE o.group_id = c_g_ton AND NOT o.is_metal AND o.hex_color IS NULL AND o.foto_path IS NULL;
  SELECT count(*) INTO v_m FROM attribute_option_group_values o WHERE o.group_id = c_g_acor AND o.superficie IS NOT NULL AND o.hex_color IS NULL;
  SELECT pg_get_constraintdef(co.oid) INTO v_txt FROM pg_constraint co
  WHERE co.conrelid = 'public.attribute_option_group_values'::regclass AND co.conname = 'attribute_option_group_values_superficie_check';
  IF v_n <> 9 OR v_m > 0 OR coalesce(v_txt, '') NOT LIKE '%''escovada''%' THEN
    RAISE EXCEPTION 'C4: % de 9 opções da Superfície com a superfície esperada; % opções do Acabamento com superfície e sem hex (esperado 0); constraint: %.', v_n, v_m, coalesce(v_txt, '-');
  END IF;

  -- C5: nada órfão: todos os valores dos atributos de lista vivos da Mudelar têm opção no grupo em uso; nos atributos
  -- tocados a opção tem sigla (o SKU futuro não fica a meio); nenhum valor no Acabamento antigo
  SELECT count(*) INTO v_n FROM product_attribute_values v
  JOIN products p ON p.id = v.product_id AND p.organization_id = c_org
  JOIN (SELECT a.id, public.fn_cat_grupo_do_atributo(a.id, c_org) AS gid FROM product_attributes a
        WHERE a.organization_id = c_org AND a.deleted_at IS NULL AND NOT a.is_measurement) ga ON ga.id = v.attribute_id
  WHERE NOT EXISTS (SELECT 1 FROM attribute_option_group_values o WHERE o.group_id = ga.gid AND o.value_text::text = v.value_text);
  SELECT count(*) INTO v_m FROM product_attribute_values v
  JOIN products p ON p.id = v.product_id AND p.organization_id = c_org
  JOIN (SELECT y.id, y.grupo FROM _ja_attr y UNION ALL SELECT c_a_vidro, c_g_vidro) x ON x.id = v.attribute_id
  JOIN attribute_option_group_values o ON o.group_id = x.grupo AND o.value_text::text = v.value_text
  WHERE o.sigla IS NULL;
  SELECT count(*) INTO v_k FROM product_attribute_values v WHERE v.attribute_id = c_a_acab;
  IF v_n > 0 OR v_m > 0 OR v_k > 0 THEN
    RAISE EXCEPTION 'C5: % valores sem opção, % valores com opção sem sigla, % valores no Acabamento antigo (esperado 0, 0, 0).', v_n, v_m, v_k;
  END IF;

  -- C6: eixos de família: 1 409, iguais aos previstos (Superfície 22, Acabamento 17, nenhum em atributo apagado), e cada
  -- membro continua com uma combinação única e com os mesmos eixos preenchidos
  SELECT count(*) INTO v_n FROM product_family_axes x JOIN product_families f ON f.id = x.family_id AND f.organization_id = c_org;
  SELECT count(*) INTO v_m FROM (
    (SELECT x.family_id, x.attribute_id, x.papel, x.posicao FROM product_family_axes x JOIN product_families f ON f.id = x.family_id AND f.organization_id = c_org
     EXCEPT SELECT e.family_id, e.attribute_id, e.papel, e.posicao FROM _ja_eixo_esp e)
    UNION ALL
    (SELECT e.family_id, e.attribute_id, e.papel, e.posicao FROM _ja_eixo_esp e
     EXCEPT SELECT x.family_id, x.attribute_id, x.papel, x.posicao FROM product_family_axes x JOIN product_families f ON f.id = x.family_id AND f.organization_id = c_org)) z;
  SELECT count(*) INTO v_k FROM product_family_axes x JOIN product_families f ON f.id = x.family_id AND f.organization_id = c_org
  WHERE NOT EXISTS (SELECT 1 FROM product_attributes a WHERE a.id = x.attribute_id AND a.deleted_at IS NULL);
  IF v_n <> c_eixos OR v_m > 0 OR v_k > 0
     OR (SELECT count(*) FROM product_family_axes x WHERE x.attribute_id = c_a_ton) <> 22
     OR (SELECT count(*) FROM product_family_axes x WHERE x.attribute_id = c_a_acor) <> 17
     OR (SELECT count(*) FROM product_family_axes x WHERE x.attribute_id = c_a_acab) <> 0 THEN
    RAISE EXCEPTION 'C6: % eixos (esperados %), % diferentes dos previstos, % em atributos inexistentes ou apagados; Superfície 22, Acabamento 17 e Acabamento antigo 0 esperados.', v_n, c_eixos, v_m, v_k;
  END IF;
  SELECT count(*), count(DISTINCT (s.family_id, s.sig)), sum(s.falta) INTO v_n, v_m, v_k FROM (
    SELECT mem.family_id, mem.product_id,
           string_agg(coalesce(v.value_text, v.value_json::text, '-'), '|' ORDER BY x.posicao) AS sig,
           count(*) FILTER (WHERE v.id IS NULL) AS falta
    FROM product_family_members mem
    JOIN product_family_axes x ON x.family_id = mem.family_id
    LEFT JOIN product_attribute_values v ON v.product_id = mem.product_id AND v.attribute_id = x.attribute_id
    WHERE mem.organization_id = c_org
    GROUP BY mem.family_id, mem.product_id) s;
  IF v_n <> v_sig_n OR v_m <> v_sig_d OR v_k IS DISTINCT FROM v_sig_falta THEN
    RAISE EXCEPTION 'C6: membros % (antes %), combinações distintas % (antes %), eixos por preencher % (antes %).', v_n, v_sig_n, v_m, v_sig_d, v_k, v_sig_falta;
  END IF;
  SELECT md5(coalesce(string_agg(m.family_id::text || ':' || m.product_id::text, ',' ORDER BY m.family_id, m.product_id), '')) INTO v_txt
  FROM product_family_members m WHERE m.organization_id = c_org;
  IF v_txt IS DISTINCT FROM v_h_membros THEN RAISE EXCEPTION 'C6: os membros das famílias mudaram.'; END IF;

  -- C7: SKU e produtos: products não mudou (SKU incluído), SKUs distintos iguais, e a MARRIOT Cromo tem o Acabamento
  -- Cromado e o SKU que cat_gerar_sku_produto daria continua a ser o guardado
  SELECT md5(coalesce(string_agg(md5(to_jsonb(p)::text), '' ORDER BY p.id), '')), count(DISTINCT p.sku) INTO v_txt, v_n
  FROM products p WHERE p.organization_id = c_org;
  IF v_txt IS DISTINCT FROM v_h_prod OR v_n <> v_skus_dist THEN
    RAISE EXCEPTION 'C7: a tabela products da Mudelar mudou (SKUs distintos % antes, % depois).', v_skus_dist, v_n;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM product_attribute_values v WHERE v.product_id = c_marriot AND v.attribute_id = c_a_acor AND v.value_text = 'Cromado') THEN
    RAISE EXCEPTION 'C7: a MARRIOT Cromo (%) não ficou com o Acabamento Cromado.', c_marriot;
  END IF;
  SELECT concat_ws('-', z.pt ->> 'prefixo', lpad(z.n::text, 4, '0'), z.pt ->> 'resto') INTO v_txt
  FROM products p
  CROSS JOIN LATERAL (SELECT public.fn_cat_sku_partes(c_org, p.category_id, p.subcategory_id,
           (SELECT coalesce(jsonb_agg(jsonb_build_object('atributo', v.attribute_id, 'sigla', o.sigla,
                     'medida', (CASE WHEN a.is_measurement THEN public.fn_cat_medida_ler(v.value_json, v.unit) END))), '[]'::jsonb)
            FROM product_attribute_values v
            JOIN product_attributes a ON a.id = v.attribute_id AND a.organization_id = c_org AND a.deleted_at IS NULL
            LEFT JOIN attribute_option_group_values o ON NOT a.is_measurement AND o.group_id = public.fn_cat_grupo_do_atributo(a.id, c_org)
                 AND o.value_text = v.value_text
            WHERE v.product_id = p.id)) AS pt,
           public.fn_cat_modelo_numero(c_org, p.subcategory_id, p.model_id) AS n) z
  WHERE p.id = c_marriot AND p.organization_id = c_org;
  IF v_txt IS DISTINCT FROM c_sku_marriot THEN
    RAISE EXCEPTION 'C7: o SKU gerado da MARRIOT Cromo passaria a ser % (esperado %).', coalesce(v_txt, '-'), c_sku_marriot;
  END IF;

  -- C8: produtos com Acabamento e Cor: os 8 bicolores Cromado
  SELECT count(*) INTO v_n FROM product_attribute_values a JOIN products p ON p.id = a.product_id AND p.organization_id = c_org
  JOIN product_attribute_values b ON b.product_id = a.product_id AND b.attribute_id = c_a_cor WHERE a.attribute_id = c_a_acor;
  IF v_n <> c_bicolores THEN RAISE EXCEPTION 'C8: % produtos com Acabamento e Cor (esperados %).', v_n, c_bicolores; END IF;

  -- C9: fora do âmbito nada mudou (atributos, grupos, opções e valores das outras organizações)
  SELECT md5(coalesce(string_agg(md5(to_jsonb(a)::text), '' ORDER BY a.id), '')) INTO v_txt
  FROM product_attributes a WHERE a.organization_id IS DISTINCT FROM c_org;
  IF v_txt IS DISTINCT FROM v_h_outros_atr THEN RAISE EXCEPTION 'C9: fora do âmbito, os atributos de outras organizações mudaram.'; END IF;
  SELECT md5(coalesce(string_agg(md5(to_jsonb(g)::text), '' ORDER BY g.id), '')) INTO v_txt
  FROM attribute_option_groups g WHERE g.organization_id IS DISTINCT FROM c_org;
  IF v_txt IS DISTINCT FROM v_h_outros_grp THEN RAISE EXCEPTION 'C9: fora do âmbito, os grupos de outras organizações mudaram.'; END IF;
  SELECT md5(coalesce(string_agg(md5(to_jsonb(o)::text), '' ORDER BY o.id), '')) INTO v_txt
  FROM attribute_option_group_values o JOIN attribute_option_groups g ON g.id = o.group_id AND g.organization_id IS DISTINCT FROM c_org;
  IF v_txt IS DISTINCT FROM v_h_outros_opc THEN RAISE EXCEPTION 'C9: fora do âmbito, as opções de outras organizações mudaram.'; END IF;
  SELECT md5(coalesce(string_agg(md5(to_jsonb(v)::text), '' ORDER BY v.id), '')) INTO v_txt
  FROM product_attribute_values v
  WHERE NOT EXISTS (SELECT 1 FROM products p WHERE p.id = v.product_id AND p.organization_id = c_org);
  IF v_txt IS DISTINCT FROM v_h_outros_val THEN RAISE EXCEPTION 'C9: fora do âmbito, os valores de produtos de outras organizações mudaram.'; END IF;

  RAISE NOTICE 'juntar_acabamentos: % valores mudaram de atributo, 8 opções mudaram de grupo, Vidro criado, 13 eixos de família, % opções apagadas, Acabamento antigo apagado, % opções no fim. Conferido.',
    c_reescritas, c_apagar, c_opcoes_fim;
END $mig$;

RESET statement_timeout;
RESET lock_timeout;
