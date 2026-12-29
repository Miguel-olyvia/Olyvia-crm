-- ════════════════════════════════════════════════════════════════════════════
-- BMG 53 · O contrato de trabalho verdadeiro (SÓ PARA A BASE DE TESTE uetjghdkwbywbftedtth)
--
-- 1. Os contratos da casa (as minutas em branco de 2026) passam a modelos nas cinco empresas BMG.
-- 2. O contrato sai sempre completo: a base diz o que falta e recusa enviar com espaços em branco.
-- 3. Os dados do contrato (cargo, datas, horas, salário) preenchem-se na própria janela «Enviar contrato».
-- 4. Um contrato novo retira do portal o anterior, se ainda não estava assinado.
--
-- Não envia nada a ninguém. Correr duas vezes dá o mesmo resultado.
--
-- DESFAZER (os documentos já emitidos ficam):
--   UPDATE public.pessoas_documentos_modelos SET activo = false WHERE id IN (SELECT modelo_id FROM copias.bmg_contratos_modelos WHERE criado);
--   UPDATE public.pessoas_documentos_modelos SET activo = true  WHERE id IN (SELECT modelo_id FROM copias.bmg_contratos_modelos WHERE NOT criado);
-- ════════════════════════════════════════════════════════════════════════════
BEGIN;
SET LOCAL lock_timeout = '10s';

-- GUARDAS ───────────────────────────────────────────────────────────────────
DO $guarda$
DECLARE v_n integer;
BEGIN
  SELECT count(*) INTO v_n FROM public.anew_organizations
   WHERE metadata ->> 'beta' = 'true' AND name IN ('BMG Services Beta','BM24 Beta','BMClean Beta','BMConcierge Beta','BMInvest Beta');
  IF v_n <> 5 THEN
    RAISE EXCEPTION 'G1: esperava as 5 empresas BMG de teste e encontrei %. Esta não é a base certa.', v_n;
  END IF;
  IF to_regprocedure('public.rpc_hr_admissao_enviar_contrato(uuid,uuid,integer)') IS NULL
     OR to_regprocedure('public.hr_documento_retirar_envio_activo(uuid,uuid,text)') IS NULL
     OR to_regprocedure('public.hr_contrato_fim_por_meses(date,integer)') IS NULL THEN
    RAISE EXCEPTION 'G2: faltam funções do RH nesta base.';
  END IF;
END $guarda$;

CREATE SCHEMA IF NOT EXISTS copias;
REVOKE ALL ON SCHEMA copias FROM PUBLIC, anon, authenticated;
CREATE TABLE IF NOT EXISTS copias.bmg_contratos_modelos (modelo_id uuid PRIMARY KEY, criado boolean NOT NULL, em timestamptz NOT NULL DEFAULT now());
ALTER TABLE copias.bmg_contratos_modelos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON copias.bmg_contratos_modelos FROM PUBLIC, anon, authenticated;

-- 1. COLUNAS E DADOS DA EMPRESA ─────────────────────────────────────────────
ALTER TABLE public.hr_cargos ADD COLUMN IF NOT EXISTS funcoes text;
COMMENT ON COLUMN public.hr_cargos.funcoes IS 'As tarefas do cargo, uma por linha. Entram no contrato de trabalho.';
ALTER TABLE public.pessoas_vinculos ADD COLUMN IF NOT EXISTS funcoes text;
COMMENT ON COLUMN public.pessoas_vinculos.funcoes IS 'As tarefas escritas neste contrato, uma por linha. Vazio: as do cargo.';
ALTER TABLE public.pessoas_vinculos ADD COLUMN IF NOT EXISTS local_contrato text;
COMMENT ON COLUMN public.pessoas_vinculos.local_contrato IS 'O local de trabalho tal como sai no contrato. Vazio: o local da ficha.';
ALTER TABLE public.pessoas_documentos_modelos ADD COLUMN IF NOT EXISTS contrato_tipo text;
ALTER TABLE public.pessoas_documentos_modelos DROP CONSTRAINT IF EXISTS pessoas_documentos_modelos_contrato_tipo_valido;
ALTER TABLE public.pessoas_documentos_modelos ADD CONSTRAINT pessoas_documentos_modelos_contrato_tipo_valido
  CHECK (contrato_tipo IS NULL OR (tipo = 'contrato' AND contrato_tipo IN ('termo_certo', 'sem_termo')));
COMMENT ON COLUMN public.pessoas_documentos_modelos.contrato_tipo IS 'O tipo de contrato que este modelo serve; a janela «Enviar contrato» escolhe por aqui.';

CREATE TABLE IF NOT EXISTS public.hr_empresas_contrato (
  organization_id   uuid PRIMARY KEY REFERENCES public.anew_organizations(id) ON DELETE CASCADE,
  designacao        text, sede text, nipc text, capital_social text,
  representante     text, representante_qualidade text,
  seguradora        text, apolice text, local_assinatura text,
  motivo_termo      text,
  updated_at        timestamptz NOT NULL DEFAULT now(),
  updated_by        uuid,
  CONSTRAINT hr_empresas_contrato_nipc_formato CHECK (nipc IS NULL OR nipc ~ '^[0-9]{9}$')
);
COMMENT ON TABLE public.hr_empresas_contrato IS 'Os dados legais de cada empresa que saem nos contratos de trabalho.';
ALTER TABLE public.hr_empresas_contrato ENABLE ROW LEVEL SECURITY;
-- Só se lê e escreve pelas funções abaixo, que verificam a permissão.
REVOKE ALL ON public.hr_empresas_contrato FROM PUBLIC, anon, authenticated;

-- A identificação das empresas (gerente, NIPC, apólices) não vai para o repositório: segue só no ficheiro «BMG 53» entregue para colar,
-- ou preenche-se na janela «Enviar contrato» > «Dados da empresa».
INSERT INTO public.hr_empresas_contrato (organization_id, designacao, sede, nipc, capital_social, representante, representante_qualidade, seguradora, apolice, local_assinatura, motivo_termo)
SELECT o.id, d.designacao, d.sede, d.nipc, d.capital, d.rep, d.qual, d.seg, d.apo, d.loc, d.motivo
  FROM (VALUES
    ('BMG Services Beta', NULL::text, NULL::text, NULL::text, NULL::text, NULL::text, NULL::text, NULL::text, NULL::text, NULL::text, 'O motivo justificativo do termo certo aposto no presente contrato é o acréscimo excecional da atividade da Entidade Empregadora, em virtude do aumento da procura dos serviços por si prestados, tornando-se, assim, necessário reforçar temporariamente a equipa técnica e operacional da Entidade Empregadora, de forma a que seja possível apresentar uma resposta mais célere e eficaz aos Clientes, enquadrando-se, pelos motivos supra expostos, a presente contratação, no disposto no artigo 140.º, n.º 2, alínea f), do Código do Trabalho.'::text),
    ('BM24 Beta', NULL::text, NULL::text, NULL::text, NULL::text, NULL::text, NULL::text, NULL::text, NULL::text, NULL::text, 'O motivo justificativo do termo certo aposto no presente contrato é o acréscimo excecional da atividade da Entidade Empregadora, em virtude do aumento da procura dos serviços por si prestados, tornando-se, assim, necessário reforçar temporariamente a equipa de manutenção da Entidade Empregadora, de forma a que seja possível apresentar uma resposta mais célere e eficaz aos Clientes, enquadrando-se, pelos motivos supra expostos, a presente contratação, no disposto no artigo 140.º, n.º 2, alínea f), do Código do Trabalho.'::text),
    ('BMClean Beta', NULL::text, NULL::text, NULL::text, NULL::text, NULL::text, NULL::text, NULL::text, NULL::text, NULL::text, 'O motivo justificativo do termo certo aposto no presente contrato é o acréscimo excecional da atividade da Entidade Empregadora, decorrente do aumento do número de Clientes e, consequentemente, do acréscimo das necessidades de prestação de serviços de limpeza e higienização nas respetivas instalações, tornando-se, assim, necessário reforçar temporariamente a equipa de Técnicos de Limpeza da Entidade Empregadora, de forma a assegurar a adequada execução dos serviços contratados e uma resposta eficaz às necessidades acrescidas dos seus Clientes. A presente contratação visa, deste modo, fazer face ao acréscimo excecional e temporário da atividade da Entidade Empregadora, mediante a afetação do Trabalhador à prestação de serviços de limpeza e higienização nas instalações dos Clientes, assegurando o cumprimento dos horários, procedimentos e padrões de qualidade contratualmente estabelecidos, enquadrando-se, pelos motivos supra expostos, no disposto no artigo 140.º, n.º 2, alínea f), do Código do Trabalho.'::text),
    ('BMConcierge Beta', NULL::text, NULL::text, NULL::text, NULL::text, NULL::text, NULL::text, NULL::text, NULL::text, NULL::text, 'O motivo justificativo do termo certo aposto no presente contrato é o acréscimo excecional da atividade da Entidade Empregadora, em virtude do aumento da procura dos serviços por si prestados, tornando-se, assim, necessário reforçar temporariamente a equipa de portaria e receção da Entidade Empregadora, de forma a que seja possível apresentar uma resposta mais célere e eficaz aos Clientes, enquadrando-se, pelos motivos supra expostos, a presente contratação, no disposto no artigo 140.º, n.º 2, alínea f), do Código do Trabalho.'::text),
    ('BMInvest Beta', NULL::text, NULL::text, NULL::text, NULL::text, NULL::text, NULL::text, NULL::text, NULL::text, NULL::text, 'O motivo justificativo do termo certo aposto no presente contrato é o acréscimo excecional da atividade da Entidade Empregadora, em virtude do aumento da procura dos serviços por si prestados, tornando-se, assim, necessário reforçar temporariamente a equipa administrativa da Entidade Empregadora, de forma a que seja possível apresentar uma resposta mais célere e eficaz aos Clientes, enquadrando-se, pelos motivos supra expostos, a presente contratação, no disposto no artigo 140.º, n.º 2, alínea f), do Código do Trabalho.'::text)
  ) AS d(nome, designacao, sede, nipc, capital, rep, qual, seg, apo, loc, motivo)
  JOIN public.anew_organizations o ON o.name = d.nome AND o.metadata ->> 'beta' = 'true'
ON CONFLICT (organization_id) DO NOTHING;

-- As tarefas de cada cargo que as minutas trazem escritas (só onde ainda não há).
UPDATE public.hr_cargos c SET funcoes = replace(t.funcoes, chr(13), '')
  FROM (VALUES
    ('^t[ée]cnic[oa]s? de limpeza', 'Prestar serviços de limpeza nas instalações, unidades e locais de trabalho da entidade patronal ou dos seus clientes
Assegurar a limpeza, higienização e conservação de espaços, superfícies, mobiliário, equipamentos e instalações sanitárias, de acordo com as instruções e periodicidade definidas
Proceder à recolha, separação e transporte de resíduos e lixo para os locais próprios
Zelar pela correta utilização, conservação e reposição dos produtos, materiais e equipamentos de limpeza que lhe sejam confiados
Cumprir e respeitar as normas de higiene, segurança e saúde no trabalho e de proteção do ambiente'),
    ('portaria|rececionista|concierge|porteir', 'Controlo de acessos e gestão de entradas e saídas do edifício
Receção e acompanhamento de visitantes
Vigilância e monitorização das instalações durante o turno
Reporte de ocorrências e comunicação com a equipa de gestão
Garantia do cumprimento das normas de segurança e procedimentos internos')
  ) AS t(padrao, funcoes)
 WHERE c.funcoes IS NULL AND c.deleted_at IS NULL AND c.nome ~* t.padrao
   AND c.organization_id IN (SELECT id FROM public.anew_organizations WHERE metadata ->> 'beta' = 'true'
                              AND name IN ('BMG Services Beta','BM24 Beta','BMClean Beta','BMConcierge Beta','BMInvest Beta'));

-- 2. TEXTO: números, datas e horas por extenso ──────────────────────────────
CREATE OR REPLACE FUNCTION public.hr_texto_numero(p_n integer)
 RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path TO 'public', 'pg_temp' AS $f$
DECLARE
  u text[] := ARRAY['um','dois','três','quatro','cinco','seis','sete','oito','nove','dez','onze','doze','treze','catorze','quinze','dezasseis','dezassete','dezoito','dezanove'];
  d text[] := ARRAY['dez','vinte','trinta','quarenta','cinquenta','sessenta','setenta','oitenta','noventa'];
  c text[] := ARRAY['cento','duzentos','trezentos','quatrocentos','quinhentos','seiscentos','setecentos','oitocentos','novecentos'];
  r integer; t text;
BEGIN
  IF p_n IS NULL OR p_n < 0 OR p_n > 999999 THEN RETURN NULL; END IF;
  IF p_n = 0 THEN RETURN 'zero'; END IF;
  IF p_n >= 1000 THEN
    t := CASE WHEN p_n < 2000 THEN 'mil' ELSE public.hr_texto_numero(p_n / 1000) || ' mil' END;
    r := p_n % 1000;
    IF r = 0 THEN RETURN t; END IF;
    RETURN t || CASE WHEN r < 100 OR r % 100 = 0 THEN ' e ' ELSE ' ' END || public.hr_texto_numero(r);
  END IF;
  IF p_n = 100 THEN RETURN 'cem'; END IF;
  IF p_n > 100 THEN
    r := p_n % 100;
    RETURN c[p_n / 100] || CASE WHEN r > 0 THEN ' e ' || public.hr_texto_numero(r) ELSE '' END;
  END IF;
  IF p_n < 20 THEN RETURN u[p_n]; END IF;
  RETURN d[p_n / 10] || CASE WHEN p_n % 10 > 0 THEN ' e ' || u[p_n % 10] ELSE '' END;
END $f$;

CREATE OR REPLACE FUNCTION public.hr_texto_euros(p_v numeric)
 RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO 'public', 'pg_temp' AS $f$
  SELECT replace(to_char(round(p_v, 2), 'FM9999990.00'), '.', ',') || ' € ('
      || public.hr_texto_numero(trunc(round(p_v, 2))::integer) || CASE WHEN trunc(round(p_v, 2)) = 1 THEN ' euro' ELSE ' euros' END
      || CASE WHEN round(p_v, 2) % 1 > 0 THEN ' e ' || public.hr_texto_numero((round(p_v, 2) % 1 * 100)::integer)
              || CASE WHEN round(p_v, 2) % 1 = 0.01 THEN ' cêntimo' ELSE ' cêntimos' END ELSE '' END || ')'
$f$;

CREATE OR REPLACE FUNCTION public.hr_texto_data(p_d date)
 RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO 'public', 'pg_temp' AS $f$
  SELECT extract(day FROM p_d)::integer || ' de '
      || (ARRAY['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'])[extract(month FROM p_d)::integer]
      || ' de ' || extract(year FROM p_d)::integer
$f$;

CREATE OR REPLACE FUNCTION public.hr_texto_horas(p_h numeric)
 RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO 'public', 'pg_temp' AS $f$
  SELECT CASE
    WHEN p_h IS NULL OR p_h <= 0 THEN NULL
    WHEN round(p_h * 60)::integer % 60 = 0 AND p_h = 1 THEN '1 (uma) hora'
    WHEN round(p_h * 60)::integer % 60 = 0 THEN round(p_h)::integer || ' ('
         || regexp_replace(regexp_replace(public.hr_texto_numero(round(p_h)::integer), '\mdois$', 'duas'), '\mum$', 'uma') || ') horas'
    ELSE CASE WHEN p_h >= 1 THEN (round(p_h * 60)::integer / 60) || CASE WHEN round(p_h * 60)::integer / 60 = 1 THEN ' hora e ' ELSE ' horas e ' END ELSE '' END
         || (round(p_h * 60)::integer % 60) || ' minutos' END
$f$;

CREATE OR REPLACE FUNCTION public.hr_texto_html(p_t text)
 RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO 'public', 'pg_temp' AS $f$
  SELECT nullif(btrim(replace(replace(replace(replace(p_t, '&', '&amp;'), '<', '&lt;'), '>', '&gt;'), '{{', '{ {')), '')
$f$;

CREATE OR REPLACE FUNCTION public.hr_texto_dias(p_dias text[])
 RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO 'public', 'pg_temp' AS $f$
  WITH t AS (SELECT * FROM (VALUES (1,'seg','segunda-feira'),(2,'ter','terça-feira'),(3,'qua','quarta-feira'),(4,'qui','quinta-feira'),(5,'sex','sexta-feira'),(6,'sab','sábado'),(7,'dom','domingo')) v(n, c, nome) WHERE c = ANY (p_dias)),
       a AS (SELECT array_agg(nome ORDER BY n) nomes, count(*)::integer q, max(n) - min(n) + 1 AS vao FROM t)
  SELECT CASE WHEN q = 0 THEN NULL
              WHEN q > 2 AND vao = q THEN 'de ' || nomes[1] || ' a ' || nomes[q]
              WHEN q = 1 THEN nomes[1]
              ELSE array_to_string(nomes[1:q-1], ', ') || ' e ' || nomes[q] END FROM a
$f$;

CREATE OR REPLACE FUNCTION public.hr_texto_nacionalidade(p_iso text)
 RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO 'public', 'pg_temp' AS $f$
  SELECT coalesce((SELECT n FROM (VALUES ('PT','portuguesa'),('BR','brasileira'),('AO','angolana'),('CV','cabo-verdiana'),('GW','guineense'),('MZ','moçambicana'),
    ('ST','são-tomense'),('TL','timorense'),('UA','ucraniana'),('RU','russa'),('MD','moldava'),('RO','romena'),('BG','búlgara'),('PL','polaca'),('ES','espanhola'),
    ('FR','francesa'),('IT','italiana'),('DE','alemã'),('GB','britânica'),('IE','irlandesa'),('NL','neerlandesa'),('BE','belga'),('CH','suíça'),('LU','luxemburguesa'),
    ('IN','indiana'),('NP','nepalesa'),('BD','bangladechiana'),('PK','paquistanesa'),('CN','chinesa'),('PH','filipina'),('TH','tailandesa'),('VN','vietnamita'),
    ('MA','marroquina'),('DZ','argelina'),('SN','senegalesa'),('GN','guineense (Conacri)'),('GM','gambiana'),('NG','nigeriana'),('GH','ganesa'),('CM','camaronesa'),
    ('CD','congolesa'),('ZA','sul-africana'),('EG','egípcia'),('TR','turca'),('GE','georgiana'),('VE','venezuelana'),('CO','colombiana'),('AR','argentina'),
    ('PE','peruana'),('CU','cubana'),('MX','mexicana'),('US','norte-americana'),('CA','canadiana')) v(c, n) WHERE v.c = upper(btrim(p_iso))), nullif(upper(btrim(p_iso)), ''))
$f$;

-- 3. AS VARIÁVEIS DO CONTRATO ───────────────────────────────────────────────
-- Cada variável em falta fica a NULL e o que lhe falta vai para «_falta» (códigos que o ecrã traduz).
CREATE OR REPLACE FUNCTION public.hr_contrato_variaveis(p_pessoa_id uuid, p_organization_id uuid, p_retribuicao boolean, p_niss boolean)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $f$
DECLARE
  v_p     public.pessoas%ROWTYPE;
  v_d     public.pessoas_dados_pessoais%ROWTYPE;
  v_i     public.pessoas_identificacao%ROWTYPE;
  v_m     public.pessoas_moradas%ROWTYPE;
  v_v     public.pessoas_vinculos%ROWTYPE;
  v_r     public.pessoas_retribuicoes%ROWTYPE;
  v_e     public.hr_empresas_contrato%ROWTYPE;
  v_cargo record;
  v_l     record;
  v_falta text[] := ARRAY[]::text[];
  v_conta text;
  v_doc   text; v_ident text; v_local text; v_tarefas text; v_dur text; v_exp text; v_hor text; v_desc text; v_emp text;
  v_meses integer; v_nd integer; v_h numeric; v_folga text[]; v_sub numeric; v_data date;
BEGIN
  SELECT * INTO v_p FROM public.pessoas WHERE id = p_pessoa_id AND organization_id = p_organization_id AND deleted_at IS NULL;
  IF v_p.id IS NULL THEN RAISE EXCEPTION 'nao_encontrado' USING ERRCODE = 'HRA31'; END IF;
  SELECT * INTO v_d FROM public.pessoas_dados_pessoais WHERE pessoa_id = p_pessoa_id;
  SELECT * INTO v_i FROM public.pessoas_identificacao WHERE pessoa_id = p_pessoa_id;
  SELECT * INTO v_m FROM public.pessoas_moradas WHERE pessoa_id = p_pessoa_id ORDER BY is_principal DESC, (tipo = 'residencia') DESC, created_at LIMIT 1;
  SELECT * INTO v_v FROM public.pessoas_vinculos WHERE pessoa_id = p_pessoa_id AND organization_id = p_organization_id AND deleted_at IS NULL
     AND estado IN ('activo', 'futuro') ORDER BY (estado = 'activo') DESC, data_inicio DESC LIMIT 1;
  SELECT * INTO v_e FROM public.hr_empresas_contrato WHERE organization_id = coalesce(v_p.entidade_legal_org_id, p_organization_id);
  SELECT b.conta_ultimos4 INTO v_conta FROM public.pessoas_dados_bancarios b WHERE b.pessoa_id = p_pessoa_id;
  -- O cargo em aberto: vale também para quem ainda vai começar.
  SELECT c.id, c.nome, c.funcoes INTO v_cargo FROM public.pessoas_cargos pc JOIN public.hr_cargos c ON c.id = pc.cargo_id
   WHERE pc.pessoa_id = p_pessoa_id AND pc.valido_ate IS NULL ORDER BY pc.valido_de DESC LIMIT 1;

  -- A empresa
  IF v_e.designacao IS NULL OR v_e.sede IS NULL OR v_e.nipc IS NULL OR v_e.representante IS NULL OR v_e.representante_qualidade IS NULL
     OR v_e.seguradora IS NULL OR v_e.apolice IS NULL OR v_e.local_assinatura IS NULL THEN
    v_falta := v_falta || 'empresa'::text;
  ELSE
    v_emp := format('%s, com sede na %s, registada na Conservatória do Registo Comercial sob o número único de matrícula e de pessoa coletiva %s%s, neste ato representada por %s, na qualidade de %s, com poderes para o ato',
      v_e.designacao, v_e.sede, v_e.nipc, CASE WHEN v_e.capital_social IS NOT NULL THEN ', com o capital social de ' || v_e.capital_social ELSE '' END, v_e.representante, v_e.representante_qualidade);
  END IF;

  -- A pessoa
  IF v_d.data_nascimento IS NULL THEN v_falta := v_falta || 'nascimento'::text; END IF;
  IF nullif(btrim(v_d.nacionalidade), '') IS NULL THEN v_falta := v_falta || 'nacionalidade'::text; END IF;
  IF nullif(btrim(v_d.estado_civil), '') IS NULL THEN v_falta := v_falta || 'estado_civil'::text; END IF;
  IF nullif(btrim(v_m.linha1), '') IS NULL OR nullif(btrim(v_m.codigo_postal), '') IS NULL OR nullif(btrim(v_m.localidade), '') IS NULL THEN v_falta := v_falta || 'morada'::text; END IF;
  IF nullif(btrim(v_i.numero_documento), '') IS NULL OR v_i.tipo_documento IS NULL THEN v_falta := v_falta || 'documento'::text; END IF;
  IF nullif(btrim(v_i.nif), '') IS NULL AND nullif(btrim(v_i.niss), '') IS NULL THEN v_falta := v_falta || 'nif'::text; END IF;
  IF NOT v_falta && ARRAY['nascimento','nacionalidade','estado_civil','morada','documento','nif'] THEN
    v_doc := CASE v_i.tipo_documento WHEN 'cartao_cidadao' THEN 'do Cartão de Cidadão' WHEN 'passaporte' THEN 'do Passaporte' WHEN 'titulo_residencia' THEN 'do Título de Residência' ELSE 'do documento de identificação' END
      || ' n.º ' || v_i.numero_documento || coalesce(', válido até ' || public.hr_texto_data(v_i.validade_documento), '');
    v_ident := concat_ws(', ',
      'nascido(a) a ' || public.hr_texto_data(v_d.data_nascimento),
      CASE v_d.estado_civil WHEN 'solteiro' THEN 'solteiro(a)' WHEN 'casado' THEN 'casado(a)' WHEN 'uniao_de_facto' THEN 'em união de facto' WHEN 'divorciado' THEN 'divorciado(a)' WHEN 'viuvo' THEN 'viúvo(a)' WHEN 'separado' THEN 'separado(a)' ELSE v_d.estado_civil END,
      'de nacionalidade ' || public.hr_texto_nacionalidade(v_d.nacionalidade),
      'residente em ' || concat_ws(', ', nullif(btrim(v_m.linha1), ''), nullif(btrim(v_m.linha2), '')) || ', ' || btrim(v_m.codigo_postal) || ' ' || btrim(v_m.localidade),
      'titular ' || v_doc,
      'contribuinte fiscal n.º ' || nullif(btrim(v_i.nif), ''),
      CASE WHEN nullif(btrim(v_i.niss), '') IS NOT NULL THEN 'beneficiário(a) da Segurança Social ' || CASE WHEN p_niss THEN 'n.º ' || v_i.niss ELSE 'com o número terminado em ' || right(v_i.niss, 4) END END);
  END IF;

  -- O cargo e as tarefas
  IF v_cargo.id IS NULL THEN v_falta := v_falta || 'cargo'::text; END IF;
  SELECT string_agg(chr(96 + n::integer) || ') ' || public.hr_texto_html(regexp_replace(btrim(x), '[;.\s]+$', '')) || CASE WHEN n = tot THEN '.' ELSE ';' END, '</p><p>' ORDER BY n) INTO v_tarefas
    FROM (SELECT x, row_number() OVER (ORDER BY o) n, count(*) OVER () tot
            FROM regexp_split_to_table(coalesce(nullif(btrim(v_v.funcoes), ''), v_cargo.funcoes, ''), '\r?\n') WITH ORDINALITY s(x, o) WHERE btrim(x) <> '' LIMIT 26) q;
  IF v_tarefas IS NULL THEN v_falta := v_falta || 'tarefas'::text; END IF;

  -- O vínculo
  IF v_v.id IS NULL THEN
    v_falta := v_falta || 'vinculo'::text;
  ELSE
    v_meses := public.hr_contrato_meses_exactos(v_v.data_inicio, v_v.data_fim);
    v_dur := CASE WHEN v_v.data_fim IS NULL THEN NULL
      WHEN v_meses = 1 THEN '1 (um) mês'
      WHEN v_meses IS NOT NULL THEN v_meses || ' (' || public.hr_texto_numero(v_meses) || ') meses'
      ELSE (v_v.data_fim - v_v.data_inicio + 1) || ' (' || public.hr_texto_numero(v_v.data_fim - v_v.data_inicio + 1) || ') dias' END;
    IF v_v.tipo_contrato = 'termo_certo' AND v_v.data_fim IS NULL THEN v_falta := v_falta || 'data_fim'::text; END IF;
    IF v_v.tipo_contrato = 'termo_certo' AND nullif(btrim(v_v.motivo_termo), '') IS NULL THEN v_falta := v_falta || 'motivo'::text; END IF;
    IF v_v.periodo_experimental_dias IS NULL THEN
      v_falta := v_falta || 'experimental'::text;
    ELSE
      v_exp := v_v.periodo_experimental_dias || ' (' || public.hr_texto_numero(v_v.periodo_experimental_dias) || ') dias'
        || CASE WHEN v_v.tipo_contrato = 'termo_certo' AND v_v.data_fim >= public.hr_contrato_fim_por_meses(v_v.data_inicio, 6) THEN ', nos termos do disposto no artigo 112.º, n.º 2, alínea a) do Código do Trabalho'
                WHEN v_v.tipo_contrato = 'termo_certo' THEN ', nos termos do disposto no artigo 112.º, n.º 2, alínea b) do Código do Trabalho' ELSE '' END;
    END IF;
    -- As horas da versão em aberto (o vínculo só as tem a partir do primeiro dia).
    SELECT h.horas_semanais_equivalentes INTO v_h FROM public.pessoas_vinculos_horas h
     WHERE h.pessoa_id = p_pessoa_id AND h.deleted_at IS NULL AND h.valido_ate IS NULL ORDER BY h.valido_de DESC LIMIT 1;
    v_h := coalesce(v_h, v_v.horas_semanais_equivalentes);
    v_nd := coalesce(cardinality(v_v.dias_uteis), 0);
    IF coalesce(v_h, 0) <= 0 OR v_nd = 0 THEN
      v_falta := v_falta || 'horario'::text;
    ELSE
      v_hor := format('%s, num total de %s semanais, distribuídas por %s da semana, %s, à razão de %s diárias%s',
        CASE v_v.regime WHEN 'tempo_parcial' THEN 'tempo parcial' ELSE 'tempo completo' END, public.hr_texto_horas(v_h),
        v_nd || ' (' || public.hr_texto_numero(v_nd) || ') ' || CASE WHEN v_nd = 1 THEN 'dia' ELSE 'dias' END,
        public.hr_texto_dias(v_v.dias_uteis), public.hr_texto_horas(v_h / v_nd),
        CASE WHEN v_v.regime = 'tempo_parcial' THEN ', correspondentes a ' || replace(trim_scale(round(coalesce(v_v.tempo_trabalho_pct, v_h / 40 * 100), 1))::text, '.', ',') || ' % do tempo de trabalho a tempo completo' ELSE '' END);
      SELECT array_agg(d) INTO v_folga FROM unnest(ARRAY['seg','ter','qua','qui','sex','sab','dom']) d WHERE NOT d = ANY (v_v.dias_uteis);
      v_desc := CASE
        WHEN v_folga = ARRAY['sab','dom'] THEN 'O Trabalhador terá direito a dois dias de descanso semanal, obrigatório e complementar, domingo e sábado, respetivamente.'
        WHEN coalesce(cardinality(v_folga), 0) = 1 THEN 'O Trabalhador terá direito a um dia de descanso semanal obrigatório, ' || public.hr_texto_dias(v_folga) || '.'
        WHEN cardinality(v_folga) >= 2 THEN 'O Trabalhador terá direito a descanso semanal, obrigatório e complementar, nos dias em que não presta trabalho: ' || public.hr_texto_dias(v_folga) || '.' END;
      IF v_desc IS NULL THEN v_falta := v_falta || 'horario'::text; END IF;
    END IF;
  END IF;

  -- O local
  SELECT concat_ws(', ', l.nome, nullif(btrim(l.morada), ''), nullif(btrim(concat_ws(' ', l.codigo_postal, l.cidade)), '')) AS t INTO v_l
    FROM public.hr_locais_trabalho l WHERE l.id = v_p.local_id AND l.deleted_at IS NULL;
  v_local := coalesce(nullif(btrim(v_v.local_contrato), ''), v_l.t, nullif(btrim(v_p.local_trabalho), ''));
  IF v_local IS NULL THEN v_falta := v_falta || 'local'::text; END IF;

  -- A retribuição
  IF p_retribuicao THEN
    SELECT * INTO v_r FROM public.pessoas_retribuicoes WHERE pessoa_id = p_pessoa_id AND organization_id = p_organization_id AND deleted_at IS NULL AND valido_ate IS NULL
     ORDER BY valido_de DESC LIMIT 1;
    IF v_r.id IS NULL OR v_r.duodecimos_pct IS NULL THEN v_falta := v_falta || 'retribuicao'::text;
    ELSIF v_r.periodicidade <> 'mensal' OR coalesce(v_r.valor_base, 0) <= 0 THEN v_falta := v_falta || 'salario_cargo'::text; END IF;
    v_data := greatest(coalesce(v_v.data_inicio, current_date), current_date);
    v_sub := (public.hr_regras_salariais_em(p_organization_id, v_data) ->> 'subsidio_valor_dia')::numeric;
  END IF;

  RETURN jsonb_build_object(
    'pessoa_nome_completo',   public.hr_texto_html(v_p.nome_completo),
    'pessoa_cargo',           public.hr_texto_html(v_cargo.nome),
    'vinculo_motivo_termo',   replace(public.hr_texto_html(v_v.motivo_termo), E'\n', '</p><p>'),
    'empresa_identificacao',  public.hr_texto_html(v_emp),
    'empresa_designacao',     public.hr_texto_html(v_e.designacao),
    'empresa_seguradora',     public.hr_texto_html(v_e.seguradora),
    'empresa_apolice',        public.hr_texto_html(v_e.apolice),
    'empresa_local_assinatura', public.hr_texto_html(v_e.local_assinatura),
    'contrato_identificacao', public.hr_texto_html(v_ident),
    'contrato_tarefas',       v_tarefas,
    'contrato_inicio',        public.hr_texto_data(v_v.data_inicio),
    'contrato_fim',           public.hr_texto_data(v_v.data_fim),
    'contrato_duracao',       v_dur,
    'contrato_experimental',  v_exp,
    'contrato_horario',       v_hor,
    'contrato_descanso',      v_desc,
    'contrato_local',         public.hr_texto_html(v_local),
    'contrato_conta',         CASE WHEN v_conta IS NOT NULL THEN ' com o IBAN terminado em ' || public.hr_texto_html(v_conta) ELSE '' END,
    'contrato_data_emissao',  public.hr_texto_data((now() AT TIME ZONE 'Europe/Lisbon')::date)
  ) || CASE WHEN p_retribuicao THEN jsonb_build_object(
    'retribuicao_valor_extenso', CASE WHEN v_r.periodicidade = 'mensal' AND v_r.valor_base > 0 THEN public.hr_texto_euros(v_r.valor_base) END,
    'retribuicao_alimentacao_frase', CASE WHEN coalesce(v_sub, 0) > 0 THEN ' Acresce um subsídio de alimentação de ' || public.hr_texto_euros(v_sub) || ' por cada dia de trabalho efetivamente prestado'
        || CASE v_r.subsidio_alimentacao_modo WHEN 'cartao' THEN ', pago em cartão de refeição.' WHEN 'dinheiro' THEN ', pago em dinheiro com a retribuição.' ELSE '.' END ELSE '' END,
    'retribuicao_duodecimos_frase', CASE v_r.duodecimos_pct WHEN 100 THEN 'pagos por inteiro em duodécimos, juntamente com a retribuição mensal'
        WHEN 50 THEN 'pagos em 50 % (cinquenta por cento) em duodécimos, juntamente com a retribuição mensal, e os restantes 50 % (cinquenta por cento) nas datas legalmente previstas'
        WHEN 0 THEN 'pagos nas datas legalmente previstas' END) ELSE '{}'::jsonb END
    || jsonb_build_object('_falta', to_jsonb(v_falta));
END $f$;
REVOKE ALL ON FUNCTION public.hr_contrato_variaveis(uuid, uuid, boolean, boolean) FROM PUBLIC, anon, authenticated;

-- O que falta para ESTE modelo sair completo: os códigos do contrato que ele usa, e qualquer campo que ficasse em branco.
CREATE OR REPLACE FUNCTION public.hr_contrato_falta(p_corpo text, p_vars jsonb)
 RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path TO 'public', 'pg_temp' AS $f$
  SELECT coalesce(array_agg(DISTINCT x), ARRAY[]::text[]) FROM (
    SELECT f AS x FROM jsonb_array_elements_text(coalesce(p_vars -> '_falta', '[]'::jsonb)) f
      JOIN (VALUES ('empresa','empresa_(identificacao|designacao|seguradora|apolice|local_assinatura)'),('nascimento','contrato_identificacao'),('nacionalidade','contrato_identificacao'),
        ('estado_civil','contrato_identificacao'),('morada','contrato_identificacao'),('documento','contrato_identificacao'),('nif','contrato_identificacao'),('cargo','pessoa_cargo'),
        ('tarefas','contrato_tarefas'),('vinculo','contrato_'),('data_fim','contrato_(fim|duracao)'),('motivo','vinculo_motivo_termo'),('experimental','contrato_experimental'),
        ('horario','contrato_(horario|descanso)'),('local','contrato_local'),('retribuicao','retribuicao_'),('salario_cargo','retribuicao_valor_extenso')) m(c, padrao)
        ON m.c = f AND p_corpo ~* ('\{\{\s*' || m.padrao)
    UNION ALL
    SELECT 'campo:' || lower(t[1]) FROM regexp_matches(p_corpo, '\{\{\s*([A-Za-z0-9_]+)\s*\}\}', 'g') t
     WHERE (p_vars ->> lower(t[1])) IS NULL OR (btrim(p_vars ->> lower(t[1])) = '' AND lower(t[1]) NOT IN ('contrato_conta', 'retribuicao_alimentacao_frase'))
  ) q
$f$;

-- 4. EMITIR: a função de sempre; num contrato junta as variáveis novas ──────
CREATE OR REPLACE FUNCTION public.rpc_hr_documento_emitir(p_modelo_id uuid, p_pessoa_ids uuid[])
 RETURNS SETOF uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
  v_modelo        public.pessoas_documentos_modelos%ROWTYPE;
  v_auth          uuid := auth.uid();
  v_emitido_por   uuid;
  v_pessoa_id     uuid;
  v_pessoa_org    uuid;
  v_novo_id       uuid;
  v_usa_retribuicao boolean;
  v_variaveis     jsonb;
  v_corpo         text;
BEGIN
  IF v_auth IS NULL THEN
    RAISE EXCEPTION 'rpc_hr_documento_emitir exige um utilizador autenticado.';
  END IF;

  IF p_pessoa_ids IS NULL OR array_length(p_pessoa_ids, 1) IS NULL THEN
    RAISE EXCEPTION 'p_pessoa_ids nao pode ser vazio.';
  END IF;

  SELECT * INTO v_modelo
    FROM public.pessoas_documentos_modelos
   WHERE id = p_modelo_id AND deleted_at IS NULL;

  IF v_modelo.id IS NULL THEN
    RAISE EXCEPTION 'Modelo % nao encontrado ou apagado.', p_modelo_id;
  END IF;

  IF NOT v_modelo.activo THEN
    RAISE EXCEPTION 'Modelo % esta desactivado.', p_modelo_id;
  END IF;

  IF NOT public.has_anew_permission_in_org(v_auth, 'hr.pessoas.documentos.emitir', v_modelo.organization_id) THEN
    RAISE EXCEPTION 'Sem permissao hr.pessoas.documentos.emitir na organizacao do modelo.';
  END IF;

  -- O corpo usa {{retribuicao_*}}? Se sim, o gate de retribuicao aplica-se a
  -- TODAS as pessoas do lote -- decidido uma vez, aqui, nao pessoa a pessoa.
  v_usa_retribuicao := v_modelo.corpo_html ~* '\{\{\s*retribuicao_';

  IF v_usa_retribuicao AND NOT public.has_anew_permission_in_org(v_auth, 'hr.pessoas.retribuicao.view', v_modelo.organization_id) THEN
    RAISE EXCEPTION
      'O modelo "%" usa uma variavel de retribuicao; emiti-lo exige hr.pessoas.retribuicao.view nesta organizacao.',
      v_modelo.nome;
  END IF;

  SELECT au.id INTO v_emitido_por FROM public.anew_users au WHERE au.auth_user_id = v_auth LIMIT 1;

  FOREACH v_pessoa_id IN ARRAY p_pessoa_ids
  LOOP
    SELECT p.organization_id INTO v_pessoa_org
      FROM public.pessoas p
     WHERE p.id = v_pessoa_id;

    IF v_pessoa_org IS NULL THEN
      RAISE EXCEPTION 'Pessoa % nao encontrada.', v_pessoa_id;
    END IF;

    IF v_pessoa_org <> v_modelo.organization_id THEN
      RAISE EXCEPTION 'Pessoa % nao pertence a organizacao do modelo (%).', v_pessoa_id, v_modelo.organization_id;
    END IF;

    v_variaveis := public.hr_documento_variaveis(v_pessoa_id, v_modelo.organization_id,
      v_modelo.corpo_html ~* '\{\{\s*retribuicao_(valor_base|periodicidade|moeda|subsidio_)');
    -- BMG 53: um contrato leva também as variáveis por extenso (e o cargo de quem ainda vai começar).
    IF v_modelo.tipo = 'contrato' THEN
      IF v_modelo.corpo_html ~* '\{\{\s*retribuicao_(valor_extenso|alimentacao_frase|duodecimos_frase)' THEN
        PERFORM public.hr_registar_acesso_sensivel(v_pessoa_id, v_modelo.organization_id, 'retribuicao', 'revelar');
      END IF;
      v_variaveis := v_variaveis || public.hr_contrato_variaveis(v_pessoa_id, v_modelo.organization_id, v_usa_retribuicao,
        coalesce(public.has_anew_permission_in_org(v_auth, 'hr.pessoas.identificacao.view', v_modelo.organization_id), false));
    END IF;

    -- Tokens do MODELO e do MOMENTO de emissao, iguais para todo o lote:
    -- documento_data_emissao usa now() -- a data grava-se UMA VEZ, aqui, no
    -- corpo; nunca recalculada depois (o mesmo erro que data_documento em
    -- contractVariables.ts do CRM ja teve de corrigir).
    v_variaveis := v_variaveis || jsonb_build_object(
      'documento_titulo',       v_modelo.nome,
      'documento_tipo',         v_modelo.tipo,
      'documento_data_emissao', to_char(now(), 'DD/MM/YYYY')
    );

    v_corpo := public.hr_documento_substituir_variaveis(v_modelo.corpo_html, v_variaveis);

    INSERT INTO public.pessoas_documentos (
      pessoa_id, organization_id, modelo_id,
      tipo, titulo, corpo_html,
      estado, emitido_em, emitido_por,
      created_by, updated_by
    ) VALUES (
      v_pessoa_id, v_modelo.organization_id, v_modelo.id,
      v_modelo.tipo, v_modelo.nome, v_corpo,
      'a_aguardar_assinatura', now(), v_emitido_por,
      v_emitido_por, v_emitido_por
    )
    RETURNING id INTO v_novo_id;

    RETURN NEXT v_novo_id;
  END LOOP;

  RETURN;
END;
$function$;

CREATE OR REPLACE FUNCTION public.hr_documento_variaveis_catalogo()
 RETURNS TABLE(token text, rotulo text, grupo text)
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT * FROM (VALUES
    ('pessoa_nome_completo',      'Nome completo',              'pessoa'),
    ('pessoa_primeiro_nome',      'Primeiro nome',              'pessoa'),
    ('pessoa_apelido',            'Apelido',                    'pessoa'),
    ('pessoa_numero_interno',     'Numero interno',             'pessoa'),
    ('pessoa_cargo',              'Cargo',                       'pessoa'),
    ('pessoa_local_trabalho',     'Local de trabalho',          'pessoa'),
    ('pessoa_email_trabalho',     'Email de trabalho',          'pessoa'),
    ('pessoa_telefone_trabalho',  'Telefone de trabalho',       'pessoa'),
    ('pessoa_data_admissao',      'Data de admissao',           'pessoa'),
    ('pessoa_data_antiguidade',   'Data de antiguidade',        'pessoa'),
    ('pessoa_data_nascimento',    'Data de nascimento',         'pessoa'),
    ('pessoa_nacionalidade',      'Nacionalidade (ISO)',        'pessoa'),
    ('pessoa_estado_civil',       'Estado civil',               'pessoa'),
    ('pessoa_nif',                'NIF',                         'identificacao'),
    ('pessoa_tipo_documento',     'Tipo de documento',          'identificacao'),
    ('pessoa_numero_documento',   'Numero do documento',        'identificacao'),
    ('pessoa_validade_documento', 'Validade do documento',      'identificacao'),
    ('pessoa_niss_ultimos4',      'NISS (ultimos 4 digitos)',   'identificacao'),
    ('pessoa_morada',             'Morada',                      'morada'),
    ('pessoa_codigo_postal',      'Codigo postal',               'morada'),
    ('pessoa_localidade',         'Localidade',                  'morada'),
    ('vinculo_tipo_contrato',     'Tipo de contrato',           'vinculo'),
    ('vinculo_regime',            'Regime (tempo inteiro/parcial)', 'vinculo'),
    ('vinculo_data_inicio',       'Data de inicio do vinculo',  'vinculo'),
    ('vinculo_data_fim',          'Data de fim do vinculo',     'vinculo'),
    ('vinculo_motivo_termo',      'Motivo de termo',            'vinculo'),
    ('vinculo_periodo_experimental_ate', 'Periodo experimental ate', 'vinculo'),
    ('vinculo_horas_semanais',    'Horas semanais equivalentes', 'vinculo'),
    ('retribuicao_valor_base',    'Retribuicao base',           'retribuicao'),
    ('retribuicao_periodicidade', 'Periodicidade da retribuicao', 'retribuicao'),
    ('retribuicao_moeda',         'Moeda',                       'retribuicao'),
    ('retribuicao_subsidio_alimentacao', 'Subsidio de alimentacao', 'retribuicao'),
    ('retribuicao_subsidio_alimentacao_modo', 'Modo do subsidio de alimentacao', 'retribuicao'),
    ('empresa_nome',              'Nome da empresa',            'empresa'),
    ('documento_titulo',          'Titulo do documento',        'documento'),
    ('documento_tipo',            'Tipo de documento',          'documento'),
    ('documento_data_emissao',    'Data de emissao',            'documento'),
    ('ativo_codigo',              'Codigo do ativo',            'ativo'),
    ('ativo_nome',                'Nome do ativo',              'ativo'),
    ('ativo_tipo',                'Tipo de ativo',              'ativo'),
    ('ativo_num_serie',           'Numero de serie',            'ativo'),
    ('ativo_entrega_data',        'Data de entrega',            'ativo'),
    ('ativo_devolucao_data',      'Data de devolucao',          'ativo'),
    ('ativo_devolucao_estado',    'Estado na devolucao',        'ativo'),
    ('termo_momento',             'Momento do termo (entrega ou devolucao)', 'ativo'),
    ('empresa_designacao', 'Designacao legal da empresa', 'empresa'),
    ('empresa_identificacao', 'Identificacao completa da empresa', 'empresa'),
    ('empresa_seguradora', 'Seguradora', 'empresa'),
    ('empresa_apolice', 'Apolice de acidentes de trabalho', 'empresa'),
    ('empresa_local_assinatura', 'Local de assinatura', 'empresa'),
    ('contrato_identificacao', 'Identificacao completa da pessoa', 'contrato'),
    ('contrato_tarefas', 'Tarefas do cargo', 'contrato'),
    ('contrato_inicio', 'Inicio por extenso', 'contrato'),
    ('contrato_fim', 'Fim por extenso', 'contrato'),
    ('contrato_duracao', 'Duracao por extenso', 'contrato'),
    ('contrato_experimental', 'Periodo experimental por extenso', 'contrato'),
    ('contrato_horario', 'Horario por extenso', 'contrato'),
    ('contrato_descanso', 'Descanso semanal', 'contrato'),
    ('contrato_local', 'Local de trabalho com morada', 'contrato'),
    ('contrato_conta', 'Conta bancaria (ultimos 4 digitos)', 'contrato'),
    ('contrato_data_emissao', 'Data de emissao por extenso', 'contrato'),
    ('retribuicao_valor_extenso', 'Retribuicao mensal por extenso', 'retribuicao'),
    ('retribuicao_alimentacao_frase', 'Frase do subsidio de alimentacao', 'retribuicao'),
    ('retribuicao_duodecimos_frase', 'Frase dos duodecimos', 'retribuicao')
  ) AS t(token, rotulo, grupo);
$function$;

-- O corpo de um contrato já preenchido, e o que lhe falta. Interna: quem chama já verificou a permissão de emitir.
CREATE OR REPLACE FUNCTION public.hr_contrato_montar(p_modelo_id uuid, p_pessoa_id uuid, p_organization_id uuid)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $f$
DECLARE v_m public.pessoas_documentos_modelos%ROWTYPE; v_uid uuid := auth.uid(); v_ret boolean; v_ant boolean; v_vars jsonb; v_falta text[]; v_vinc text;
BEGIN
  SELECT * INTO v_m FROM public.pessoas_documentos_modelos WHERE id = p_modelo_id AND organization_id = p_organization_id AND tipo = 'contrato' AND activo AND deleted_at IS NULL;
  IF v_m.id IS NULL THEN RAISE EXCEPTION 'nao_encontrado' USING ERRCODE = 'HRA31'; END IF;
  v_ret := v_m.corpo_html ~* '\{\{\s*retribuicao_';
  IF v_ret AND NOT coalesce(public.has_anew_permission_in_org(v_uid, 'hr.pessoas.retribuicao.view', p_organization_id), false) THEN
    RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501';
  END IF;
  v_ant := v_m.corpo_html ~* '\{\{\s*retribuicao_(valor_base|periodicidade|moeda|subsidio_)';
  IF v_ant AND NOT EXISTS (SELECT 1 FROM public.pessoas_retribuicoes r WHERE r.pessoa_id = p_pessoa_id AND r.organization_id = p_organization_id AND r.deleted_at IS NULL
                              AND r.valido_de <= current_date AND (r.valido_ate IS NULL OR r.valido_ate >= current_date)) THEN
    RETURN jsonb_build_object('html', NULL, 'falta', jsonb_build_array('retribuicao'));
  END IF;
  -- As de sempre sem a retribuição (essa regista a leitura): só se confere se estão preenchidas.
  v_vars := public.hr_documento_variaveis(p_pessoa_id, p_organization_id, false)
    || public.hr_contrato_variaveis(p_pessoa_id, p_organization_id, v_ret, coalesce(public.has_anew_permission_in_org(v_uid, 'hr.pessoas.identificacao.view', p_organization_id), false))
    || jsonb_build_object('documento_titulo', v_m.nome, 'documento_tipo', v_m.tipo, 'documento_data_emissao', to_char(now(), 'DD/MM/YYYY'));
  IF v_ant THEN
    SELECT v_vars || jsonb_build_object('retribuicao_valor_base', r.valor_base::text, 'retribuicao_periodicidade', r.periodicidade, 'retribuicao_moeda', r.moeda,
             'retribuicao_subsidio_alimentacao', coalesce(public.hr_regras_salariais_em(p_organization_id, current_date) ->> 'subsidio_valor_dia', '-'), 'retribuicao_subsidio_alimentacao_modo', coalesce(r.subsidio_alimentacao_modo, '-')) INTO v_vars
      FROM public.pessoas_retribuicoes r WHERE r.pessoa_id = p_pessoa_id AND r.organization_id = p_organization_id AND r.deleted_at IS NULL
       AND r.valido_de <= current_date AND (r.valido_ate IS NULL OR r.valido_ate >= current_date) ORDER BY r.valido_de DESC LIMIT 1;
  END IF;
  v_falta := public.hr_contrato_falta(v_m.corpo_html, v_vars);
  IF v_m.contrato_tipo IS NOT NULL THEN
    SELECT v.tipo_contrato INTO v_vinc FROM public.pessoas_vinculos v WHERE v.pessoa_id = p_pessoa_id AND v.organization_id = p_organization_id AND v.deleted_at IS NULL
       AND v.estado IN ('activo', 'futuro') ORDER BY (v.estado = 'activo') DESC, v.data_inicio DESC LIMIT 1;
    IF v_vinc IS DISTINCT FROM v_m.contrato_tipo THEN v_falta := v_falta || 'tipo'::text; END IF;
  END IF;
  -- Os campos em branco só se listam à parte quando não há um código que já os explique.
  IF EXISTS (SELECT 1 FROM unnest(v_falta) x WHERE x NOT LIKE 'campo:%') THEN
    SELECT array_agg(x) INTO v_falta FROM unnest(v_falta) x
     WHERE x NOT LIKE 'campo:%' OR x !~ '^campo:(contrato_|empresa_|retribuicao_|pessoa_cargo$|vinculo_)' OR x = 'campo:empresa_nome';
  END IF;
  RETURN jsonb_build_object('html', public.hr_documento_substituir_variaveis(v_m.corpo_html, v_vars), 'falta', to_jsonb(v_falta));
END $f$;
REVOKE ALL ON FUNCTION public.hr_contrato_montar(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;

-- 5. O ECRÃ «ENVIAR CONTRATO» ───────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.hr_contrato_convite(p_convite_id uuid, p_trancar boolean)
 RETURNS public.pessoas_convites_admissao LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $f$
DECLARE v_c public.pessoas_convites_admissao%ROWTYPE; v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501'; END IF;
  IF p_trancar THEN SELECT * INTO v_c FROM public.pessoas_convites_admissao WHERE id = p_convite_id FOR UPDATE;
  ELSE SELECT * INTO v_c FROM public.pessoas_convites_admissao WHERE id = p_convite_id; END IF;
  IF v_c.id IS NULL OR NOT coalesce(public.has_anew_permission_in_org(v_uid, 'hr.pessoas.documentos.emitir', v_c.organization_id), false) THEN
    RAISE EXCEPTION 'nao_encontrado' USING ERRCODE = 'HRA31';
  END IF;
  IF v_c.estado NOT IN ('aprovada', 'a_aguardar_assinaturas') THEN RAISE EXCEPTION 'estado_invalido' USING ERRCODE = 'HRA38'; END IF;
  RETURN v_c;
END $f$;
REVOKE ALL ON FUNCTION public.hr_contrato_convite(uuid, boolean) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.rpc_hr_contrato_dados(p_convite_id uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $f$
DECLARE
  v_uid uuid := auth.uid(); v_c public.pessoas_convites_admissao%ROWTYPE; v_v public.pessoas_vinculos%ROWTYPE; v_r public.pessoas_retribuicoes%ROWTYPE;
  v_org uuid; v_emp uuid; v_ret boolean; v_cargo uuid; v_h numeric; v_local text; v_adm date;
BEGIN
  v_c := public.hr_contrato_convite(p_convite_id, false);
  v_org := v_c.organization_id;
  v_ret := coalesce(public.has_anew_permission_in_org(v_uid, 'hr.pessoas.retribuicao.view', v_org), false);
  SELECT * INTO v_v FROM public.pessoas_vinculos WHERE pessoa_id = v_c.pessoa_id AND organization_id = v_org AND deleted_at IS NULL AND estado IN ('activo', 'futuro')
   ORDER BY (estado = 'activo') DESC, data_inicio DESC LIMIT 1;
  SELECT pc.cargo_id INTO v_cargo FROM public.pessoas_cargos pc WHERE pc.pessoa_id = v_c.pessoa_id AND pc.valido_ate IS NULL ORDER BY pc.valido_de DESC LIMIT 1;
  SELECT h.horas_semanais_equivalentes INTO v_h FROM public.pessoas_vinculos_horas h WHERE h.pessoa_id = v_c.pessoa_id AND h.deleted_at IS NULL AND h.valido_ate IS NULL ORDER BY h.valido_de DESC LIMIT 1;
  IF v_ret THEN
    SELECT * INTO v_r FROM public.pessoas_retribuicoes WHERE pessoa_id = v_c.pessoa_id AND organization_id = v_org AND deleted_at IS NULL AND valido_ate IS NULL ORDER BY valido_de DESC LIMIT 1;
  END IF;
  SELECT coalesce(p.entidade_legal_org_id, v_org), p.data_admissao,
         coalesce((SELECT concat_ws(', ', l.nome, nullif(btrim(l.morada), ''), nullif(btrim(concat_ws(' ', l.codigo_postal, l.cidade)), '')) FROM public.hr_locais_trabalho l WHERE l.id = p.local_id AND l.deleted_at IS NULL), nullif(btrim(p.local_trabalho), ''))
    INTO v_emp, v_adm, v_local FROM public.pessoas p WHERE p.id = v_c.pessoa_id;
  RETURN jsonb_build_object(
    'pessoa_id', v_c.pessoa_id,
    'pode_guardar', coalesce(public.has_anew_permission_in_org(v_uid, 'hr.pessoas.vinculos.edit', v_org) AND public.has_anew_permission_in_org(v_uid, 'hr.pessoas.laborais.edit', v_org)
                         AND public.has_anew_permission_in_org(v_uid, 'hr.pessoas.retribuicao.edit', v_org) AND v_ret, false),
    'pode_empresa', coalesce(public.has_anew_permission_in_org(v_uid, 'hr.pessoas.documentos.modelos.edit', v_org), false) AND v_emp = v_org,
    'dados', jsonb_build_object(
      'cargo_id', v_cargo, 'funcoes', nullif(btrim(v_v.funcoes), ''),
      'tipo_contrato', CASE WHEN v_v.tipo_contrato IN ('termo_certo', 'sem_termo') THEN v_v.tipo_contrato END,
      'data_inicio', coalesce(v_v.data_inicio, v_adm), 'meses', public.hr_contrato_meses_exactos(v_v.data_inicio, v_v.data_fim),
      'motivo_termo', nullif(btrim(v_v.motivo_termo), ''), 'experimental_dias', v_v.periodo_experimental_dias,
      'horas_semanais', coalesce(v_h, v_v.horas_semanais_equivalentes), 'dias', to_jsonb(v_v.dias_uteis), 'local', coalesce(nullif(btrim(v_v.local_contrato), ''), v_local),
      'duodecimos_pct', v_r.duodecimos_pct, 'subsidio_modo', v_r.subsidio_alimentacao_modo),
    'cargos', coalesce((SELECT jsonb_agg(jsonb_build_object('id', c.id, 'nome', c.nome, 'funcoes', c.funcoes, 'salario', CASE WHEN v_ret THEN s.salario_base END, 'periodicidade', s.periodicidade) ORDER BY c.nome)
                          FROM public.hr_cargos c LEFT JOIN LATERAL public.hr_cargo_salario_em(c.id, greatest(current_date, coalesce(v_v.data_inicio, current_date))) s ON true
                         WHERE c.organization_id = v_org AND c.deleted_at IS NULL AND (c.activo OR c.id = v_cargo)), '[]'::jsonb),
    'modelos', coalesce((SELECT jsonb_agg(jsonb_build_object('id', m.id, 'nome', m.nome, 'contrato_tipo', m.contrato_tipo) ORDER BY m.nome)
                           FROM public.pessoas_documentos_modelos m WHERE m.organization_id = v_org AND m.tipo = 'contrato' AND m.contrato_tipo IS NOT NULL AND m.activo AND m.deleted_at IS NULL), '[]'::jsonb),
    'empresa', (SELECT to_jsonb(e) - ARRAY['updated_at', 'updated_by', 'organization_id'] FROM public.hr_empresas_contrato e WHERE e.organization_id = v_emp),
    'empresa_nome', (SELECT o.name FROM public.anew_organizations o WHERE o.id = v_emp),
    'por_assinar', EXISTS (SELECT 1 FROM public.pessoas_portal_envios e JOIN public.pessoas_documentos d ON d.id = e.documento_id AND d.deleted_at IS NULL
                            WHERE e.convite_id = v_c.id AND e.retirado_em IS NULL AND d.tipo = 'contrato' AND d.estado = 'a_aguardar_assinatura'));
END $f$;

CREATE OR REPLACE FUNCTION public.rpc_hr_contrato_guardar(p_convite_id uuid, p_dados jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $f$
DECLARE
  v_uid uuid := auth.uid(); v_anew uuid; v_c public.pessoas_convites_admissao%ROWTYPE; v_v public.pessoas_vinculos%ROWTYPE; v_hv public.pessoas_vinculos_horas%ROWTYPE;
  v_cl public.pessoas_cargos%ROWTYPE; v_org uuid; v_id uuid;
  v_cargo uuid; v_tipo text; v_ini date; v_meses integer; v_fim date; v_exp integer; v_h numeric; v_dias text[]; v_duo smallint; v_modo text; v_motivo text; v_fun text; v_loc text; v_de date; v_max integer;
BEGIN
  v_c := public.hr_contrato_convite(p_convite_id, true);
  v_org := v_c.organization_id;
  IF NOT coalesce(public.has_anew_permission_in_org(v_uid, 'hr.pessoas.vinculos.edit', v_org) AND public.has_anew_permission_in_org(v_uid, 'hr.pessoas.laborais.edit', v_org)
              AND public.has_anew_permission_in_org(v_uid, 'hr.pessoas.retribuicao.edit', v_org) AND public.has_anew_permission_in_org(v_uid, 'hr.pessoas.retribuicao.view', v_org), false) THEN
    RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501';
  END IF;
  -- Com um contrato já assinado as condições mudam na ficha (adenda), não aqui.
  IF EXISTS (SELECT 1 FROM public.pessoas_portal_envios e JOIN public.pessoas_documentos d ON d.id = e.documento_id AND d.deleted_at IS NULL
              WHERE e.convite_id = v_c.id AND e.retirado_em IS NULL AND d.tipo = 'contrato' AND d.estado = 'assinado') THEN
    RAISE EXCEPTION 'estado_invalido' USING ERRCODE = 'HRA38';
  END IF;

  BEGIN
    v_cargo  := (p_dados ->> 'cargo_id')::uuid;       v_tipo := p_dados ->> 'tipo_contrato';
    v_ini    := (p_dados ->> 'data_inicio')::date;    v_meses := (p_dados ->> 'meses')::integer;
    v_exp    := (p_dados ->> 'experimental_dias')::integer; v_h := (p_dados ->> 'horas_semanais')::numeric;
    v_duo    := (p_dados ->> 'duodecimos_pct')::smallint;   v_modo := nullif(p_dados ->> 'subsidio_modo', '');
    v_motivo := nullif(btrim(p_dados ->> 'motivo_termo'), ''); v_fun := nullif(btrim(replace(p_dados ->> 'funcoes', chr(13), '')), ''); v_loc := nullif(btrim(p_dados ->> 'local'), '');
    SELECT array_agg(d ORDER BY array_position(ARRAY['seg','ter','qua','qui','sex','sab','dom'], d)) INTO v_dias
      FROM (SELECT DISTINCT jsonb_array_elements_text(coalesce(p_dados -> 'dias', '[]'::jsonb)) d) q;
  EXCEPTION WHEN data_exception OR invalid_parameter_value THEN RAISE EXCEPTION 'pedido_invalido' USING ERRCODE = 'HRA10';
  END;
  IF v_tipo = 'sem_termo' THEN v_meses := NULL; v_motivo := NULL; END IF;
  v_fim := public.hr_contrato_fim_por_meses(v_ini, v_meses);
  v_max := CASE WHEN v_tipo = 'sem_termo' THEN 240 WHEN v_meses >= 6 THEN 30 ELSE 15 END;
  IF v_cargo IS NULL OR v_ini IS NULL OR v_tipo IS NULL OR v_tipo NOT IN ('termo_certo', 'sem_termo')
     OR v_ini < current_date - 3650 OR v_ini > current_date + 1825
     OR (v_tipo = 'termo_certo' AND (v_meses IS NULL OR v_meses NOT BETWEEN 1 AND 24 OR v_motivo IS NULL))
     OR v_exp IS NULL OR v_exp < 0 OR v_exp > v_max OR v_h IS NULL OR v_h <= 0 OR v_h > 40
     OR v_dias IS NULL OR cardinality(v_dias) > 6 OR NOT v_dias <@ ARRAY['seg','ter','qua','qui','sex','sab','dom'] OR v_h / cardinality(v_dias) > 12
     OR v_duo IS NULL OR v_duo NOT IN (0, 50, 100) OR v_modo NOT IN ('dinheiro', 'cartao') OR v_fun IS NULL OR v_loc IS NULL
     OR length(v_fun) > 4000 OR length(v_motivo) > 4000 OR length(v_loc) > 500 THEN
    RAISE EXCEPTION 'pedido_invalido' USING ERRCODE = 'HRA10';
  END IF;
  SELECT au.id INTO v_anew FROM public.anew_users au WHERE au.auth_user_id = v_uid LIMIT 1;

  -- O contrato: corrige o que está em aberto, ou cria-o. A data de admissão da ficha sai daqui.
  SELECT * INTO v_v FROM public.pessoas_vinculos WHERE pessoa_id = v_c.pessoa_id AND organization_id = v_org AND deleted_at IS NULL AND estado IN ('activo', 'futuro')
   ORDER BY (estado = 'activo') DESC, data_inicio DESC LIMIT 1 FOR UPDATE;
  IF v_v.id IS NULL THEN
    INSERT INTO public.pessoas_vinculos (pessoa_id, organization_id, tipo_contrato, regime, data_inicio, data_fim, motivo_termo, periodo_experimental_dias, periodo_experimental_ate, periodo_experimental_origem,
      dias_uteis, tempo_trabalho_pct, funcoes, local_contrato, estado, created_by, updated_by)
    VALUES (v_c.pessoa_id, v_org, v_tipo, CASE WHEN v_h < 35 THEN 'tempo_parcial' ELSE 'tempo_inteiro' END, v_ini, v_fim, v_motivo, v_exp, CASE WHEN v_exp > 0 THEN v_ini + v_exp - 1 END, 'manual',
      v_dias, CASE WHEN v_h < 35 THEN round(v_h / 40 * 100, 2) ELSE 100 END, v_fun, v_loc, 'activo', v_anew, v_anew) RETURNING id INTO v_id;
  ELSE
    v_id := v_v.id;
    UPDATE public.pessoas_vinculos SET tipo_contrato = v_tipo, regime = CASE WHEN v_h < 35 THEN 'tempo_parcial' ELSE 'tempo_inteiro' END, data_inicio = v_ini, data_fim = v_fim, motivo_termo = v_motivo,
      periodo_experimental_dias = v_exp, periodo_experimental_ate = CASE WHEN v_exp > 0 THEN v_ini + v_exp - 1 END, periodo_experimental_origem = 'manual', dias_uteis = v_dias,
      data_antiguidade = least(data_antiguidade, v_ini), tempo_trabalho_pct = CASE WHEN v_h < 35 THEN round(v_h / 40 * 100, 2) ELSE 100 END, funcoes = v_fun, local_contrato = v_loc, updated_by = v_anew
     WHERE id = v_id;
  END IF;

  SELECT * INTO v_hv FROM public.pessoas_vinculos_horas WHERE pessoa_id = v_c.pessoa_id AND deleted_at IS NULL AND valido_ate IS NULL ORDER BY valido_de DESC LIMIT 1 FOR UPDATE;
  IF v_hv.id IS NULL THEN
    INSERT INTO public.pessoas_vinculos_horas (pessoa_id, organization_id, vinculo_id, horas_periodo, horas_frequencia, valido_de, motivo, created_by)
    VALUES (v_c.pessoa_id, v_org, v_id, v_h, 'semanal', v_ini, 'Contrato de admissão', v_anew);
  ELSIF v_hv.horas_semanais_equivalentes IS DISTINCT FROM v_h OR v_hv.valido_de > v_ini THEN
    UPDATE public.pessoas_vinculos_horas SET horas_periodo = v_h, horas_frequencia = 'semanal', valido_de = least(valido_de, v_ini), vinculo_id = v_id, updated_by = v_anew WHERE id = v_hv.id;
  END IF;

  -- O cargo, pela função de sempre (guarda o histórico). Se o início foi antecipado, o primeiro cargo começa com ele.
  UPDATE public.pessoas_cargos pc SET valido_de = v_ini, updated_by = v_anew
   WHERE pc.pessoa_id = v_c.pessoa_id AND pc.valido_ate IS NULL AND pc.valido_de > v_ini
     AND NOT EXISTS (SELECT 1 FROM public.pessoas_cargos o WHERE o.pessoa_id = pc.pessoa_id AND o.id <> pc.id);
  SELECT * INTO v_cl FROM public.pessoas_cargos WHERE pessoa_id = v_c.pessoa_id AND valido_ate IS NULL ORDER BY valido_de DESC LIMIT 1;
  IF v_cl.id IS NULL OR v_cl.cargo_id IS DISTINCT FROM v_cargo THEN
    PERFORM public.rpc_hr_pessoa_mudar_cargo(v_c.pessoa_id, v_cargo, CASE WHEN v_cl.id IS NULL THEN v_ini WHEN v_cl.valido_de >= current_date THEN v_cl.valido_de ELSE current_date END, 'Contrato de admissão');
  END IF;
  UPDATE public.hr_cargos SET funcoes = v_fun WHERE id = v_cargo AND organization_id = v_org AND funcoes IS NULL;

  -- Duodécimos e subsídio de alimentação, pela função de sempre; o valor vem do cargo. Também nas versões
  -- já agendadas: uma escolha antiga não pode ficar à frente da nova.
  SELECT greatest(v_ini, pc.valido_de) INTO v_de FROM public.pessoas_cargos pc WHERE pc.pessoa_id = v_c.pessoa_id AND pc.valido_ate IS NULL ORDER BY pc.valido_de DESC LIMIT 1;
  IF EXISTS (SELECT 1 FROM public.pessoas_retribuicoes r WHERE r.pessoa_id = v_c.pessoa_id AND r.deleted_at IS NULL AND r.valido_de < current_date) THEN v_de := greatest(v_de, current_date); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.pessoas_retribuicoes r WHERE r.pessoa_id = v_c.pessoa_id AND r.deleted_at IS NULL AND r.valido_de <= v_de
                    AND (r.valido_ate IS NULL OR r.valido_ate > v_de) AND r.duodecimos_pct = v_duo AND r.subsidio_alimentacao_modo IS NOT DISTINCT FROM v_modo) THEN
    PERFORM public.rpc_hr_retribuicao_definir_pessoal(v_c.pessoa_id, v_de, v_modo, v_duo, 'Contrato de admissão');
  END IF;
  FOR v_de IN SELECT r.valido_de FROM public.pessoas_retribuicoes r WHERE r.pessoa_id = v_c.pessoa_id AND r.deleted_at IS NULL AND r.valido_de > v_de AND r.valido_de >= current_date
                 AND (r.duodecimos_pct IS DISTINCT FROM v_duo OR r.subsidio_alimentacao_modo IS DISTINCT FROM v_modo) ORDER BY 1 LOOP
    PERFORM public.rpc_hr_retribuicao_definir_pessoal(v_c.pessoa_id, v_de, v_modo, v_duo, 'Contrato de admissão');
  END LOOP;
  RETURN public.rpc_hr_contrato_dados(p_convite_id);
END $f$;

CREATE OR REPLACE FUNCTION public.rpc_hr_contrato_empresa_guardar(p_convite_id uuid, p_empresa jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $f$
DECLARE v_c public.pessoas_convites_admissao%ROWTYPE; v_emp uuid; v_t jsonb;
BEGIN
  v_c := public.hr_contrato_convite(p_convite_id, false);
  SELECT coalesce(p.entidade_legal_org_id, v_c.organization_id) INTO v_emp FROM public.pessoas p WHERE p.id = v_c.pessoa_id;
  IF v_emp <> v_c.organization_id OR NOT coalesce(public.has_anew_permission_in_org(auth.uid(), 'hr.pessoas.documentos.modelos.edit', v_c.organization_id), false) THEN
    RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501';
  END IF;
  SELECT coalesce(jsonb_object_agg(key, nullif(btrim(left(value, 4000)), '')), '{}'::jsonb) INTO v_t FROM jsonb_each_text(p_empresa);
  v_t := v_t || jsonb_build_object('nipc', nullif(regexp_replace(coalesce(v_t ->> 'nipc', ''), '\D', '', 'g'), ''));
  IF EXISTS (SELECT 1 FROM unnest(ARRAY['designacao','sede','nipc','representante','representante_qualidade','seguradora','apolice','local_assinatura']) k WHERE v_t ->> k IS NULL)
     OR v_t ->> 'nipc' !~ '^[0-9]{9}$' THEN
    RAISE EXCEPTION 'pedido_invalido' USING ERRCODE = 'HRA10';
  END IF;
  INSERT INTO public.hr_empresas_contrato AS e (organization_id, designacao, sede, nipc, capital_social, representante, representante_qualidade, seguradora, apolice, local_assinatura, motivo_termo, updated_at, updated_by)
  VALUES (v_emp, v_t ->> 'designacao', v_t ->> 'sede', v_t ->> 'nipc', v_t ->> 'capital_social', v_t ->> 'representante', v_t ->> 'representante_qualidade', v_t ->> 'seguradora', v_t ->> 'apolice', v_t ->> 'local_assinatura', v_t ->> 'motivo_termo', now(), auth.uid())
  ON CONFLICT (organization_id) DO UPDATE SET designacao = excluded.designacao, sede = excluded.sede, nipc = excluded.nipc, capital_social = excluded.capital_social, representante = excluded.representante,
    representante_qualidade = excluded.representante_qualidade, seguradora = excluded.seguradora, apolice = excluded.apolice, local_assinatura = excluded.local_assinatura,
    motivo_termo = coalesce(excluded.motivo_termo, e.motivo_termo), updated_at = now(), updated_by = excluded.updated_by;
  RETURN public.rpc_hr_contrato_dados(p_convite_id);
END $f$;

-- O contrato tal como vai sair, antes de enviar.
CREATE OR REPLACE FUNCTION public.rpc_hr_contrato_ver(p_convite_id uuid, p_modelo_id uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp' AS $f$
DECLARE v_c public.pessoas_convites_admissao%ROWTYPE;
BEGIN
  v_c := public.hr_contrato_convite(p_convite_id, false);
  PERFORM public.hr_registar_acesso_sensivel(v_c.pessoa_id, v_c.organization_id, 'documento', 'revelar');
  RETURN public.hr_contrato_montar(p_modelo_id, v_c.pessoa_id, v_c.organization_id);
END $f$;

DO $g$ DECLARE f text; BEGIN
  FOREACH f IN ARRAY ARRAY['rpc_hr_contrato_dados(uuid)','rpc_hr_contrato_guardar(uuid,jsonb)','rpc_hr_contrato_empresa_guardar(uuid,jsonb)','rpc_hr_contrato_ver(uuid,uuid)'] LOOP
    EXECUTE 'REVOKE ALL ON FUNCTION public.' || f || ' FROM PUBLIC, anon';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.' || f || ' TO authenticated';
  END LOOP;
END $g$;

-- 6. ENVIAR: recusa um contrato com espaços em branco e retira o anterior por assinar ──
CREATE OR REPLACE FUNCTION public.rpc_hr_admissao_enviar_contrato(p_convite_id uuid, p_modelo_id uuid, p_dias_portal integer DEFAULT 14)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_uid    uuid := auth.uid();
  v_c      record;
  v_ids    uuid[];
  v_doc    uuid;
  v_envio  uuid;
  v_ate    timestamptz;
  v_tel    text;
  v_anew   uuid;
  v_antigo record;
  v_falta  jsonb;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'insufficient_privilege' USING ERRCODE = '42501';
  END IF;

  SELECT c.id, c.organization_id, c.pessoa_id, c.estado, c.portal_documentos_ate INTO v_c
    FROM public.pessoas_convites_admissao c
   WHERE c.id = p_convite_id
   FOR UPDATE;
  IF NOT FOUND OR NOT public.has_anew_permission_in_org(v_uid, 'hr.pessoas.documentos.emitir', v_c.organization_id) THEN
    RAISE EXCEPTION 'nao_encontrado' USING ERRCODE = 'HRA31';
  END IF;
  IF v_c.estado NOT IN ('aprovada', 'a_aguardar_assinaturas', 'assinaturas_concluidas') THEN
    RAISE EXCEPTION 'estado_invalido' USING ERRCODE = 'HRA38';
  END IF;
  IF p_dias_portal IS NULL OR p_dias_portal < 1 OR p_dias_portal > 30 THEN
    RAISE EXCEPTION 'dias_invalidos' USING ERRCODE = 'HRA39';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.pessoas_documentos_modelos m
                  WHERE m.id = p_modelo_id AND m.organization_id = v_c.organization_id
                    AND m.tipo = 'contrato' AND m.activo AND m.deleted_at IS NULL) THEN
    RAISE EXCEPTION 'nao_encontrado' USING ERRCODE = 'HRA31';
  END IF;

  -- BMG 53: um contrato com espaços em branco não sai.
  v_falta := public.hr_contrato_montar(p_modelo_id, v_c.pessoa_id, v_c.organization_id) -> 'falta';
  IF jsonb_array_length(v_falta) > 0 THEN
    RAISE EXCEPTION 'contrato_incompleto' USING ERRCODE = 'HRA92', DETAIL = v_falta::text;
  END IF;

  -- A emissao de sempre, sem a alterar: verifica as suas permissoes (auth.uid() e o do JWT).
  SELECT array_agg(x.id) INTO v_ids
    FROM public.rpc_hr_documento_emitir(p_modelo_id, ARRAY[v_c.pessoa_id]) AS x(id);
  IF v_ids IS NULL OR array_length(v_ids, 1) <> 1 THEN
    RAISE EXCEPTION 'erro_inesperado';
  END IF;
  v_doc := v_ids[1];

  INSERT INTO public.pessoas_portal_envios
    (organization_id, pessoa_id, documento_id, convite_id, exige_assinatura, enviado_por)
  VALUES
    (v_c.organization_id, v_c.pessoa_id, v_doc, v_c.id, true, v_uid)
  RETURNING id INTO v_envio;

  -- BMG 53: o contrato novo substitui o anterior que ainda ninguém assinou.
  SELECT au.id INTO v_anew FROM public.anew_users au WHERE au.auth_user_id = v_uid LIMIT 1;
  FOR v_antigo IN SELECT d.id, d.estado FROM public.pessoas_portal_envios e JOIN public.pessoas_documentos d ON d.id = e.documento_id AND d.deleted_at IS NULL
                   WHERE e.convite_id = v_c.id AND e.retirado_em IS NULL AND e.id <> v_envio AND d.tipo = 'contrato' AND d.estado = 'a_aguardar_assinatura' LOOP
    PERFORM public.hr_documento_retirar_envio_activo(v_uid, v_antigo.id, 'Substituído por um contrato novo');
    UPDATE public.pessoas_documentos SET estado = 'anulado', anulado_em = now(), anulado_por = v_anew, anulado_motivo = 'Substituído por um contrato novo', updated_by = v_anew WHERE id = v_antigo.id;
    PERFORM public.hr_documento_ocorrencia_registar(v_uid, v_anew, v_antigo.id, 'anulado', 'Substituído por um contrato novo', v_antigo.estado, NULL::uuid);
  END LOOP;

  v_ate := greatest(coalesce(v_c.portal_documentos_ate, now()), now() + make_interval(days => p_dias_portal));

  -- Abrir a janela zera attempts (a rpc_hr_convite_admissao_estado de sempre conta
  -- cada abertura de um link ja usado).
  UPDATE public.pessoas_convites_admissao
     SET estado = 'a_aguardar_assinaturas',
         portal_documentos_ate = v_ate,
         attempts = 0
   WHERE id = v_c.id;

  INSERT INTO public.pessoas_convites_admissao_eventos
    (convite_id, organization_id, acao, ator_tipo, ator_id, estado_anterior, estado_posterior, metadados)
  VALUES
    (v_c.id, v_c.organization_id, 'contrato_disponibilizado', 'rh', v_uid, v_c.estado, 'a_aguardar_assinaturas',
     jsonb_build_object('documento_id', v_doc::text));
  PERFORM public.hr_portal_evento(v_c.organization_id, v_c.pessoa_id, v_c.id, 'envio', v_envio,
                                  'contrato_enviado', 'rh', v_uid);

  -- tem_telemovel = false: o RH ve o aviso; a pessoa nao vai conseguir pedir o codigo (sem_telemovel).
  v_tel := public.hr_pessoa_telemovel(v_c.pessoa_id, v_c.organization_id);
  RETURN jsonb_build_object(
    'documento_id',          v_doc,
    'envio_id',              v_envio,
    'portal_documentos_ate', v_ate,
    'tem_telemovel',         v_tel IS NOT NULL,
    'telemovel_mascarado',   public.hr_telemovel_mascarar(v_tel));
END;
$function$;

-- 7. OS MODELOS ─────────────────────────────────────────────────────────────
DO $modelos$
DECLARE v_o record; v_t record; v_id uuid; v_ant uuid;
BEGIN
  FOR v_o IN SELECT o.id, o.name FROM public.anew_organizations o WHERE o.metadata ->> 'beta' = 'true'
              AND o.name IN ('BMG Services Beta','BM24 Beta','BMClean Beta','BMConcierge Beta','BMInvest Beta') LOOP
    FOR v_t IN SELECT * FROM (VALUES
        ('Contrato de trabalho a termo certo', 'termo_certo', CASE v_o.name WHEN 'BMG Services Beta' THEN '<h2>CONTRATO DE TRABALHO A TERMO CERTO</h2><p>Entre:</p><p>{{empresa_identificacao}}, doravante designada como Entidade Empregadora;</p><p>E</p><p>{{pessoa_nome_completo}}, {{contrato_identificacao}}, doravante designado(a) por Trabalhador,</p><p>Em conjunto, designadas por “Partes”,</p><p>É, livremente e de boa fé, celebrado o presente contrato de trabalho a termo certo, o qual se regerá pelas cláusulas seguintes e, no omisso, pela legislação aplicável:</p><h3>Cláusula Primeira</h3><p><strong>(Categoria e Funções)</strong></p><p>1. O Trabalhador é admitido ao serviço da Entidade Empregadora para, sob a autoridade e direção desta, exercer as funções correspondentes à categoria profissional de {{pessoa_cargo}}, competindo-lhe desempenhar, entre outras, as seguintes tarefas:</p><p>{{contrato_tarefas}}</p><p>2. A Entidade Empregadora pode, quando o interesse da empresa o exija, encarregar o Trabalhador de exercer temporariamente funções não compreendidas na atividade contratada, desde que tal não implique modificação substancial da posição do Trabalhador.</p><h3>Cláusula Segunda</h3><p><strong>(Início e Duração do Contrato)</strong></p><p>1. O presente contrato de trabalho tem início no dia {{contrato_inicio}} e termo em {{contrato_fim}}, sendo assim celebrado pelo prazo de {{contrato_duracao}}.</p><p>2. Para efeitos do disposto no número anterior, o contrato de trabalho pode ser renovado uma só vez de forma automática ou até 3 (três) vezes se a duração total das renovações não exceder a duração do período inicial.</p><p>3. O presente contrato de trabalho caduca no termo do prazo inicial estipulado ou de cada uma das suas renovações, desde que qualquer uma das partes comunique, por escrito, à outra a vontade de o não renovar, em documento entregue pessoalmente ou em carta expedida com aviso de receção.</p><p>4. A comunicação referida no número anterior deverá ser feita com a antecedência mínima de 8 (oito) dias caso seja da iniciativa do Trabalhador e com a antecedência mínima de 15 (quinze) dias caso seja da iniciativa da Entidade Empregadora.</p><h3>Cláusula Terceira</h3><p><strong>(Justificação)</strong></p><p>{{vinculo_motivo_termo}}</p><h3>Cláusula Quarta</h3><p><strong>(Período Experimental)</strong></p><p>O período experimental é de {{contrato_experimental}}, podendo qualquer uma das Partes, durante esse período, denunciar o presente contrato, sem necessidade de aviso prévio nem de invocação de justa causa e sem direito a qualquer indemnização, ao abrigo do disposto no artigo 114.º, n.º 1 do Código do Trabalho.</p><h3>Cláusula Quinta</h3><p><strong>(Período Normal de Trabalho)</strong></p><p>1. O Trabalhador prestará o seu trabalho em regime de {{contrato_horario}}.</p><p>2. {{contrato_descanso}}</p><p>3. O horário de trabalho do Trabalhador será aquele que, em cada momento e de acordo com as necessidades da Entidade Empregadora, esta lhe indicar, declarando o Trabalhador, desde já e expressamente, aceitar qualquer alteração ao horário de trabalho imposto pela Entidade Empregadora ou acordado com ela que venha a verificar-se no decurso da vigência do presente contrato.</p><p>4. Sem prejuízo do disposto nos números anteriores, as Partes acordam, nos termos e para os efeitos do artigo 209.º do Código do Trabalho, que o período normal de trabalho do Trabalhador poderá ser organizado em regime de horário concentrado, sempre que tal se revele necessário em função das necessidades da atividade da Entidade Empregadora.</p><p>5. Para efeitos do número anterior, o Trabalhador presta, desde já, o seu acordo expresso para que o período normal de trabalho diário possa ser aumentado até ao limite máximo de quatro horas, para concentrar o período normal de trabalho semanal no máximo de quatro dias de trabalho.</p><h3>Cláusula Sexta</h3><p><strong>(Local de Trabalho)</strong></p><p>As Partes acordam que o Trabalhador preste a sua atividade em {{contrato_local}}.</p><h3>Cláusula Sétima</h3><p><strong>(Retribuição)</strong></p><p>1. Como contrapartida do trabalho prestado, o Trabalhador auferirá uma retribuição mensal ilíquida de {{retribuicao_valor_extenso}} a ser paga pela Entidade Empregadora até ao último dia do mês a que disser respeito, ficando o Trabalhador sujeito aos descontos e impostos legais, nomeadamente, ao IRS e à Segurança Social.{{retribuicao_alimentacao_frase}}</p><p>2. O Trabalhador terá direito a receber um subsídio de férias e um subsídio de Natal, nos termos do disposto nos artigos 264.º e 263.º do Código do Trabalho, respetivamente, {{retribuicao_duodecimos_frase}}.</p><p>3. O pagamento das quantias referidas nos números anteriores será efetuado por transferência bancária, para a conta bancária do Trabalhador{{contrato_conta}}, comprometendo-se este a informar a Entidade Empregadora, com 8 (oito) dias de antecedência, sobre quaisquer alterações à mesma.</p><h3>Cláusula Oitava</h3><p><strong>(Férias)</strong></p><p>O Trabalhador terá direito a um período anual remunerado de 22 (vinte e dois) dias úteis de férias, com as especificidades aplicáveis aos anos de admissão e da cessação de acordo com o disposto nos artigos 237.º a 239.º do Código do Trabalho, sendo o seu gozo assegurado nos termos do disposto nos artigos 240.º e 241.º do Código do Trabalho.</p><h3>Cláusula Nona</h3><p><strong>(Cessação por Iniciativa do Trabalhador)</strong></p><p>1. A cessação do contrato de trabalho por iniciativa do Trabalhador obriga-o a comunicar a sua intenção à Entidade Empregadora, por escrito, com a antecedência mínima de 15 (quinze) dias ou 30 (trinta) dias, conforme tenha, respetivamente, pelo menos 6 (seis) meses ou mais de 6 (seis) meses de antiguidade, nos termos do artigo 400.º, n.º 3 do Código do Trabalho.</p><p>2. Se o Trabalhador não cumprir total ou parcialmente o prazo de aviso prévio referido no número anterior, pagará à Entidade Empregadora uma indemnização de valor igual à retribuição base e diuturnidades correspondente ao período em falta, sem prejuízo da responsabilidade civil por danos eventualmente causados em virtude da inobservância do prazo de aviso prévio, nos termos do artigo 401.º, do Código do Trabalho.</p><h3>Cláusula Décima</h3><p><strong>(Sigilo e Confidencialidade)</strong></p><p>1. O Trabalhador aceita que toda a informação relativa à Entidade Empregadora e aos seus clientes, fornecedores, parceiros e outros, negócios, projetos e contratos, obtida em virtude do exercício das suas funções é, para todos os efeitos, confidencial.</p><p>2. O Trabalhador obriga-se a não revelar e/ou divulgar quaisquer factos, dados, elementos, documentos e/ou informações de que tenha tomado conhecimento durante as negociações que levaram à celebração do presente contrato.</p><p>3. O Trabalhador reconhece que está obrigado, na pendência do presente contrato, bem como posteriormente à cessação do mesmo, a um dever de sigilo, traduzido na não divulgação e/ou revelação de quaisquer informações de natureza confidencial relativas à Entidade Empregadora, nos termos desta cláusula, designadamente, referentes ao know-how, à organização, relações e métodos comerciais, métodos de trabalho, negócios, projetos, contratos, clientela e situação financeira, de que tenha tido conhecimento em virtude do exercício da sua função.</p><p>4. A violação do disposto na presente cláusula confere à Entidade Empregadora o direito de promover o despedimento com justa causa do Trabalhador, independentemente da responsabilidade civil que desse facto decorra por prejuízos causados à Entidade Empregadora.</p><h3>Cláusula Décima-Primeira</h3><p><strong>(Outros Deveres do Trabalhador)</strong></p><p>1. O Trabalhador deve prestar o serviço com assiduidade, competência, dedicação, zelo e diligência, visando a melhoria da produtividade da empresa, guardar lealdade à Entidade Empregadora, bem como cumprir as demais obrigações decorrentes do presente contrato e das normas que o regem.</p><p>2. O Trabalhador deve proteger todos os bens ou informações propriedade de quaisquer clientes, sociedades ou fornecedores que lhe sejam confiados na execução do contrato.</p><p>3. O Trabalhador utilizará prudentemente os bens e/ou instrumentos de trabalho colocados à sua disposição pela Entidade Empregadora unicamente para fins do desenvolvimento do seu trabalho, de acordo com as regras de utilização do respetivo fabricante, abstendo-se de realizar ou mandar realizar quaisquer reparações, modificações ou atualizações que não tenham sido expressamente autorizados pela Entidade Empregadora.</p><p>4. O Trabalhador não permitirá que terceiros utilizem os bens e/ou instrumentos de trabalho disponibilizados pela Entidade Empregadora, aceitando que esta última possa, a todo o tempo, inspecionar os bens e/ou instrumentos de trabalho, incluindo o endereço de correio eletrónico profissional.</p><p>5. O Trabalhador apenas poderá utilizar a sua conta de correio eletrónico da empresa para uso exclusivamente profissional, não estando autorizado a utilizar a conta para outros fins.</p><p>6. Aquando da cessação da relação laboral, em caso de suspensão do contrato, ou em qualquer outro momento indicado pela Entidade Empregadora, o Trabalhador deverá restituir à Entidade Empregadora toda e qualquer documentação e todos os instrumentos de trabalho propriedade desta que estiverem na sua posse, em perfeito estado de conservação, ressalvado o desgaste inerente a uma utilização prudente, não podendo recorrer ao mecanismo do direito da retenção.</p><h3>Cláusula Décima-Segunda</h3><p><strong>(Proteção de Dados Pessoais)</strong></p><p>O Trabalhador consente que os seus dados pessoais fornecidos à Entidade Empregadora sejam por esta tratados, nomeadamente através da sua recolha, registo e integração em base de dados, organização, conservação, adaptação, alteração, recuperação, consulta, utilização e comunicação por transmissão, difusão ou qualquer outra forma de colocação à disposição.</p><h3>Cláusula Décima-Terceira</h3><p><strong>(Apólice de Seguro)</strong></p><p>A Entidade Empregadora celebrou com a companhia de seguros {{empresa_seguradora}} um contrato de seguro de acidentes de trabalho, titulado pela apólice n.º {{empresa_apolice}}, no qual o Trabalhador é pessoa segura.</p><h3>Cláusula Décima-Quarta</h3><p><strong>(Formação Profissional)</strong></p><p>A Entidade Empregadora obriga-se a promover formação individual e contínua ao Trabalhador, garantindo, assim, o mínimo de 40 (quarenta) horas de formação anual, ou, sendo contratado a termo por período igual ou superior a 03 meses, a um número mínimo de horas proporcional à duração desse contrato, em cumprimento do disposto no artigo 131.º, n.º 2 do Código do Trabalho.</p><h3>Cláusula Décima-Quinta</h3><p><strong>(Comunicações entre as Partes)</strong></p><p>Todas as comunicações entre as partes relacionadas com o presente contrato serão efetuadas por carta registada com aviso de receção, a enviar para as moradas supra indicadas, devendo qualquer alteração às mesmas ser comunicada à outra parte com a antecedência mínima de 8 (oito) dias sobre a data da efetiva alteração.</p><h3>Cláusula Décima-Sexta</h3><p><strong>(Foro)</strong></p><p>Para a resolução de quaisquer questões emergentes deste contrato de trabalho, é competente o foro do local de trabalho do distrito de Lisboa.</p><h3>Cláusula Décima-Sétima</h3><p><strong>(Disposições Finais)</strong></p><p>Tudo o que estiver omisso no presente contrato será regulado pelo Código de Trabalho, sendo escolhido o Tribunal de Lisboa para a resolução de qualquer litígio emergente do presente contrato.</p><p>Feito em {{empresa_local_assinatura}}, a {{contrato_data_emissao}}, em dois exemplares, ficando um na posse de cada uma das Partes.</p><p>Pela Entidade Empregadora</p><p>{{empresa_designacao}}</p><p>O Trabalhador</p><p>{{pessoa_nome_completo}}</p>' WHEN 'BMClean Beta' THEN '<h2>CONTRATO DE TRABALHO A TERMO CERTO</h2><p>Entre:</p><p>{{empresa_identificacao}}, doravante designada como Entidade Empregadora;</p><p>E</p><p>{{pessoa_nome_completo}}, {{contrato_identificacao}}, doravante designado(a) por Trabalhador,</p><p>Em conjunto, designadas por “Partes”,</p><p>É, livremente e de boa fé, celebrado o presente contrato de trabalho a termo certo, o qual se regerá pelas cláusulas seguintes e, no omisso, pela legislação aplicável:</p><h3>Cláusula Primeira</h3><p><strong>(Categoria e Funções)</strong></p><p>1. O Trabalhador é admitido ao serviço da Entidade Empregadora para, sob a autoridade e direção desta, exercer as funções correspondentes à categoria profissional de {{pessoa_cargo}}, competindo-lhe desempenhar, entre outras, as seguintes tarefas:</p><p>{{contrato_tarefas}}</p><p>2. A Entidade Empregadora pode, quando o interesse da empresa o exija, encarregar o Trabalhador de exercer temporariamente funções não compreendidas na atividade contratada, desde que tal não implique modificação substancial da posição do Trabalhador.</p><h3>Cláusula Segunda</h3><p><strong>(Início e Duração do Contrato)</strong></p><p>1. O presente contrato de trabalho tem início no dia {{contrato_inicio}} e termo em {{contrato_fim}}, sendo assim celebrado pelo prazo de {{contrato_duracao}}.</p><p>2. Para efeitos do disposto no número anterior, o contrato de trabalho pode ser renovado uma só vez de forma automática ou até 3 (três) vezes se a duração total das renovações não exceder a duração do período inicial.</p><p>3. O presente contrato de trabalho caduca no termo do prazo inicial estipulado ou de cada uma das suas renovações, desde que qualquer uma das partes comunique, por escrito, à outra a vontade de o não renovar, em documento entregue pessoalmente ou em carta expedida com aviso de receção.</p><p>4. A comunicação referida no número anterior deverá ser feita com a antecedência mínima de 8 (oito) dias caso seja da iniciativa do Trabalhador e com a antecedência mínima de 15 (quinze) dias caso seja da iniciativa da Entidade Empregadora.</p><h3>Cláusula Terceira</h3><p><strong>(Justificação)</strong></p><p>{{vinculo_motivo_termo}}</p><h3>Cláusula Quarta</h3><p><strong>(Período Experimental)</strong></p><p>O período experimental é de {{contrato_experimental}}, podendo qualquer uma das Partes, durante esse período, denunciar o presente contrato, sem necessidade de aviso prévio nem de invocação de justa causa e sem direito a qualquer indemnização, ao abrigo do disposto no artigo 114.º, n.º 1 do Código do Trabalho.</p><h3>Cláusula Quinta</h3><p><strong>(Período Normal de Trabalho)</strong></p><p>1. O Trabalhador prestará o seu trabalho em regime de {{contrato_horario}}.</p><p>2. {{contrato_descanso}}</p><p>3. O horário de trabalho do Trabalhador será aquele que, em cada momento e de acordo com as necessidades da Entidade Empregadora, esta lhe indicar, declarando o Trabalhador, desde já e expressamente, aceitar qualquer alteração ao horário de trabalho imposto pela Entidade Empregadora ou acordado com ela que venha a verificar-se no decurso da vigência do presente contrato.</p><h3>Cláusula Sexta</h3><p><strong>(Local de Trabalho)</strong></p><p>As Partes acordam que o Trabalhador preste a sua atividade em {{contrato_local}}.</p><h3>Cláusula Sétima</h3><p><strong>(Retribuição)</strong></p><p>1. Como contrapartida do trabalho prestado, o Trabalhador auferirá uma retribuição mensal ilíquida de {{retribuicao_valor_extenso}} a ser paga pela Entidade Empregadora até ao último dia do mês a que disser respeito, ficando o Trabalhador sujeito aos descontos e impostos legais, nomeadamente, ao IRS e à Segurança Social.{{retribuicao_alimentacao_frase}}</p><p>2. O Trabalhador terá direito a receber um subsídio de férias e um subsídio de Natal, nos termos do disposto nos artigos 264.º e 263.º do Código do Trabalho, respetivamente, {{retribuicao_duodecimos_frase}}.</p><p>3. O pagamento das quantias referidas nos números anteriores será efetuado por transferência bancária, para a conta bancária do Trabalhador{{contrato_conta}}, comprometendo-se este a informar a Entidade Empregadora, com 8 (oito) dias de antecedência, sobre quaisquer alterações à mesma.</p><h3>Cláusula Oitava</h3><p><strong>(Férias)</strong></p><p>O Trabalhador terá direito a um período anual remunerado de 22 (vinte e dois) dias úteis de férias, com as especificidades aplicáveis aos anos de admissão e da cessação de acordo com o disposto nos artigos 237.º a 239.º do Código do Trabalho, sendo o seu gozo assegurado nos termos do disposto nos artigos 240.º e 241.º do Código do Trabalho.</p><h3>Cláusula Nona</h3><p><strong>(Cessação por Iniciativa do Trabalhador)</strong></p><p>1. A cessação do contrato de trabalho por iniciativa do Trabalhador obriga-o a comunicar a sua intenção à Entidade Empregadora, por escrito, com a antecedência mínima de 15 (quinze) dias ou 30 (trinta) dias, conforme tenha, respetivamente, pelo menos 6 (seis) meses ou mais de 6 (seis) meses de antiguidade, nos termos do artigo 400.º, n.º 3 do Código do Trabalho.</p><p>2. Se o Trabalhador não cumprir total ou parcialmente o prazo de aviso prévio referido no número anterior, pagará à Entidade Empregadora uma indemnização de valor igual à retribuição base e diuturnidades correspondente ao período em falta, sem prejuízo da responsabilidade civil por danos eventualmente causados em virtude da inobservância do prazo de aviso prévio, nos termos do artigo 401.º, do Código do Trabalho.</p><h3>Cláusula Décima</h3><p><strong>(Sigilo e Confidencialidade)</strong></p><p>1. O Trabalhador aceita que toda a informação relativa à Entidade Empregadora e aos seus clientes, fornecedores, parceiros e outros, negócios, projetos e contratos, obtida em virtude do exercício das suas funções é, para todos os efeitos, confidencial.</p><p>2. O Trabalhador obriga-se a não revelar e/ou divulgar quaisquer factos, dados, elementos, documentos e/ou informações de que tenha tomado conhecimento durante as negociações que levaram à celebração do presente contrato.</p><p>3. O Trabalhador reconhece que está obrigado, na pendência do presente contrato, bem como posteriormente à cessação do mesmo, a um dever de sigilo, traduzido na não divulgação e/ou revelação de quaisquer informações de natureza confidencial relativas à Entidade Empregadora, nos termos desta cláusula, designadamente, referentes ao know-how, à organização, relações e métodos comerciais, métodos de trabalho, negócios, projetos, contratos, clientela e situação financeira, de que tenha tido conhecimento em virtude do exercício da sua função.</p><p>4. A violação do disposto na presente cláusula confere à Entidade Empregadora o direito de promover o despedimento com justa causa do Trabalhador, independentemente da responsabilidade civil que desse facto decorra por prejuízos causados à Entidade Empregadora.</p><h3>Cláusula Décima-Primeira</h3><p><strong>(Outros Deveres do Trabalhador)</strong></p><p>1. O Trabalhador deve prestar o serviço com assiduidade, competência, dedicação, zelo e diligência, visando a melhoria da produtividade da empresa, guardar lealdade à Entidade Empregadora, bem como cumprir as demais obrigações decorrentes do presente contrato e das normas que o regem.</p><p>2. O Trabalhador deve proteger todos os bens ou informações propriedade de quaisquer clientes, sociedades ou fornecedores que lhe sejam confiados na execução do contrato.</p><p>3. O Trabalhador utilizará prudentemente os bens e/ou instrumentos de trabalho colocados à sua disposição pela Entidade Empregadora unicamente para fins do desenvolvimento do seu trabalho, de acordo com as regras de utilização do respetivo fabricante, abstendo-se de realizar ou mandar realizar quaisquer reparações, modificações ou atualizações que não tenham sido expressamente autorizados pela Entidade Empregadora.</p><p>4. O Trabalhador não permitirá que terceiros utilizem os bens e/ou instrumentos de trabalho disponibilizados pela Entidade Empregadora, aceitando que esta última possa, a todo o tempo, inspecionar os bens e/ou instrumentos de trabalho, incluindo o endereço de correio eletrónico profissional.</p><p>5. O Trabalhador apenas poderá utilizar a sua conta de correio eletrónico da empresa para uso exclusivamente profissional, não estando autorizado a utilizar a conta para outros fins.</p><p>6. Aquando da cessação da relação laboral, em caso de suspensão do contrato, ou em qualquer outro momento indicado pela Entidade Empregadora, o Trabalhador deverá restituir à Entidade Empregadora toda e qualquer documentação e todos os instrumentos de trabalho propriedade desta que estiverem na sua posse, em perfeito estado de conservação, ressalvado o desgaste inerente a uma utilização prudente, não podendo recorrer ao mecanismo do direito da retenção.</p><h3>Cláusula Décima-Segunda</h3><p><strong>(Proteção de Dados Pessoais)</strong></p><p>O Trabalhador consente que os seus dados pessoais fornecidos à Entidade Empregadora sejam por esta tratados, nomeadamente através da sua recolha, registo e integração em base de dados, organização, conservação, adaptação, alteração, recuperação, consulta, utilização e comunicação por transmissão, difusão ou qualquer outra forma de colocação à disposição.</p><h3>Cláusula Décima-Terceira</h3><p><strong>(Apólice de Seguro)</strong></p><p>A Entidade Empregadora celebrou com a companhia de seguros {{empresa_seguradora}} um contrato de seguro de acidentes de trabalho, titulado pela apólice n.º {{empresa_apolice}}, no qual o Trabalhador é pessoa segura.</p><h3>Cláusula Décima-Quarta</h3><p><strong>(Formação Profissional)</strong></p><p>A Entidade Empregadora obriga-se a promover formação individual e contínua ao Trabalhador, garantindo, assim, o mínimo de 40 (quarenta) horas de formação anual, ou, sendo contratado a termo por período igual ou superior a 03 meses, a um número mínimo de horas proporcional à duração desse contrato, em cumprimento do disposto no artigo 131.º, n.º 2 do Código do Trabalho.</p><h3>Cláusula Décima-Quinta</h3><p><strong>(Escolha da Convenção Coletiva de Trabalho Aplicável)</strong></p><p>1. O Trabalhador escolhe a Convenção Coletiva de Trabalho entre a Associação Portuguesa de Facility Services e o STAD – Sindicato dos Trabalhadores de Serviços de Portaria, Vigilância, Limpeza, Domésticas e Atividades Diversas, publicada no Boletim do Trabalho e Emprego, 1.ª série, n.º 08/2024.</p><p>2. Para efeitos do disposto no número anterior, o Trabalhador expressamente declara que não se encontra filiado em nenhuma associação sindical.</p><h3>Cláusula Décima-Sexta</h3><p><strong>(Comunicações entre as Partes)</strong></p><p>Todas as comunicações entre as partes relacionadas com o presente contrato serão efetuadas por carta registada com aviso de receção, a enviar para as moradas supra indicadas, devendo qualquer alteração às mesmas ser comunicada à outra parte com a antecedência mínima de 8 (oito) dias sobre a data da efetiva alteração.</p><h3>Cláusula Décima-Sétima</h3><p><strong>(Foro)</strong></p><p>Para a resolução de quaisquer questões emergentes deste contrato de trabalho, é competente o foro do local de trabalho do distrito de Lisboa.</p><h3>Cláusula Décima-Oitava</h3><p><strong>(Disposições Finais)</strong></p><p>Tudo o que estiver omisso no presente contrato será regulado pelo Código de Trabalho, sendo escolhido o Tribunal de Lisboa para a resolução de qualquer litígio emergente do presente contrato.</p><p>Feito em {{empresa_local_assinatura}}, a {{contrato_data_emissao}}, em dois exemplares, ficando um na posse de cada uma das Partes.</p><p>Pela Entidade Empregadora</p><p>{{empresa_designacao}}</p><p>O Trabalhador</p><p>{{pessoa_nome_completo}}</p>' ELSE '<h2>CONTRATO DE TRABALHO A TERMO CERTO</h2><p>Entre:</p><p>{{empresa_identificacao}}, doravante designada como Entidade Empregadora;</p><p>E</p><p>{{pessoa_nome_completo}}, {{contrato_identificacao}}, doravante designado(a) por Trabalhador,</p><p>Em conjunto, designadas por “Partes”,</p><p>É, livremente e de boa fé, celebrado o presente contrato de trabalho a termo certo, o qual se regerá pelas cláusulas seguintes e, no omisso, pela legislação aplicável:</p><h3>Cláusula Primeira</h3><p><strong>(Categoria e Funções)</strong></p><p>1. O Trabalhador é admitido ao serviço da Entidade Empregadora para, sob a autoridade e direção desta, exercer as funções correspondentes à categoria profissional de {{pessoa_cargo}}, competindo-lhe desempenhar, entre outras, as seguintes tarefas:</p><p>{{contrato_tarefas}}</p><p>2. A Entidade Empregadora pode, quando o interesse da empresa o exija, encarregar o Trabalhador de exercer temporariamente funções não compreendidas na atividade contratada, desde que tal não implique modificação substancial da posição do Trabalhador.</p><h3>Cláusula Segunda</h3><p><strong>(Início e Duração do Contrato)</strong></p><p>1. O presente contrato de trabalho tem início no dia {{contrato_inicio}} e termo em {{contrato_fim}}, sendo assim celebrado pelo prazo de {{contrato_duracao}}.</p><p>2. Para efeitos do disposto no número anterior, o contrato de trabalho pode ser renovado uma só vez de forma automática ou até 3 (três) vezes se a duração total das renovações não exceder a duração do período inicial.</p><p>3. O presente contrato de trabalho caduca no termo do prazo inicial estipulado ou de cada uma das suas renovações, desde que qualquer uma das partes comunique, por escrito, à outra a vontade de o não renovar, em documento entregue pessoalmente ou em carta expedida com aviso de receção.</p><p>4. A comunicação referida no número anterior deverá ser feita com a antecedência mínima de 8 (oito) dias caso seja da iniciativa do Trabalhador e com a antecedência mínima de 15 (quinze) dias caso seja da iniciativa da Entidade Empregadora.</p><h3>Cláusula Terceira</h3><p><strong>(Justificação)</strong></p><p>{{vinculo_motivo_termo}}</p><h3>Cláusula Quarta</h3><p><strong>(Período Experimental)</strong></p><p>O período experimental é de {{contrato_experimental}}, podendo qualquer uma das Partes, durante esse período, denunciar o presente contrato, sem necessidade de aviso prévio nem de invocação de justa causa e sem direito a qualquer indemnização, ao abrigo do disposto no artigo 114.º, n.º 1 do Código do Trabalho.</p><h3>Cláusula Quinta</h3><p><strong>(Período Normal de Trabalho)</strong></p><p>1. O Trabalhador prestará o seu trabalho em regime de {{contrato_horario}}.</p><p>2. {{contrato_descanso}}</p><p>3. O horário de trabalho do Trabalhador será aquele que, em cada momento e de acordo com as necessidades da Entidade Empregadora, esta lhe indicar, declarando o Trabalhador, desde já e expressamente, aceitar qualquer alteração ao horário de trabalho imposto pela Entidade Empregadora ou acordado com ela que venha a verificar-se no decurso da vigência do presente contrato.</p><h3>Cláusula Sexta</h3><p><strong>(Local de Trabalho)</strong></p><p>As Partes acordam que o Trabalhador preste a sua atividade em {{contrato_local}}.</p><h3>Cláusula Sétima</h3><p><strong>(Retribuição)</strong></p><p>1. Como contrapartida do trabalho prestado, o Trabalhador auferirá uma retribuição mensal ilíquida de {{retribuicao_valor_extenso}} a ser paga pela Entidade Empregadora até ao último dia do mês a que disser respeito, ficando o Trabalhador sujeito aos descontos e impostos legais, nomeadamente, ao IRS e à Segurança Social.{{retribuicao_alimentacao_frase}}</p><p>2. O Trabalhador terá direito a receber um subsídio de férias e um subsídio de Natal, nos termos do disposto nos artigos 264.º e 263.º do Código do Trabalho, respetivamente, {{retribuicao_duodecimos_frase}}.</p><p>3. O pagamento das quantias referidas nos números anteriores será efetuado por transferência bancária, para a conta bancária do Trabalhador{{contrato_conta}}, comprometendo-se este a informar a Entidade Empregadora, com 8 (oito) dias de antecedência, sobre quaisquer alterações à mesma.</p><h3>Cláusula Oitava</h3><p><strong>(Férias)</strong></p><p>O Trabalhador terá direito a um período anual remunerado de 22 (vinte e dois) dias úteis de férias, com as especificidades aplicáveis aos anos de admissão e da cessação de acordo com o disposto nos artigos 237.º a 239.º do Código do Trabalho, sendo o seu gozo assegurado nos termos do disposto nos artigos 240.º e 241.º do Código do Trabalho.</p><h3>Cláusula Nona</h3><p><strong>(Cessação por Iniciativa do Trabalhador)</strong></p><p>1. A cessação do contrato de trabalho por iniciativa do Trabalhador obriga-o a comunicar a sua intenção à Entidade Empregadora, por escrito, com a antecedência mínima de 15 (quinze) dias ou 30 (trinta) dias, conforme tenha, respetivamente, pelo menos 6 (seis) meses ou mais de 6 (seis) meses de antiguidade, nos termos do artigo 400.º, n.º 3 do Código do Trabalho.</p><p>2. Se o Trabalhador não cumprir total ou parcialmente o prazo de aviso prévio referido no número anterior, pagará à Entidade Empregadora uma indemnização de valor igual à retribuição base e diuturnidades correspondente ao período em falta, sem prejuízo da responsabilidade civil por danos eventualmente causados em virtude da inobservância do prazo de aviso prévio, nos termos do artigo 401.º, do Código do Trabalho.</p><h3>Cláusula Décima</h3><p><strong>(Sigilo e Confidencialidade)</strong></p><p>1. O Trabalhador aceita que toda a informação relativa à Entidade Empregadora e aos seus clientes, fornecedores, parceiros e outros, negócios, projetos e contratos, obtida em virtude do exercício das suas funções é, para todos os efeitos, confidencial.</p><p>2. O Trabalhador obriga-se a não revelar e/ou divulgar quaisquer factos, dados, elementos, documentos e/ou informações de que tenha tomado conhecimento durante as negociações que levaram à celebração do presente contrato.</p><p>3. O Trabalhador reconhece que está obrigado, na pendência do presente contrato, bem como posteriormente à cessação do mesmo, a um dever de sigilo, traduzido na não divulgação e/ou revelação de quaisquer informações de natureza confidencial relativas à Entidade Empregadora, nos termos desta cláusula, designadamente, referentes ao know-how, à organização, relações e métodos comerciais, métodos de trabalho, negócios, projetos, contratos, clientela e situação financeira, de que tenha tido conhecimento em virtude do exercício da sua função.</p><p>4. A violação do disposto na presente cláusula confere à Entidade Empregadora o direito de promover o despedimento com justa causa do Trabalhador, independentemente da responsabilidade civil que desse facto decorra por prejuízos causados à Entidade Empregadora.</p><h3>Cláusula Décima-Primeira</h3><p><strong>(Outros Deveres do Trabalhador)</strong></p><p>1. O Trabalhador deve prestar o serviço com assiduidade, competência, dedicação, zelo e diligência, visando a melhoria da produtividade da empresa, guardar lealdade à Entidade Empregadora, bem como cumprir as demais obrigações decorrentes do presente contrato e das normas que o regem.</p><p>2. O Trabalhador deve proteger todos os bens ou informações propriedade de quaisquer clientes, sociedades ou fornecedores que lhe sejam confiados na execução do contrato.</p><p>3. O Trabalhador utilizará prudentemente os bens e/ou instrumentos de trabalho colocados à sua disposição pela Entidade Empregadora unicamente para fins do desenvolvimento do seu trabalho, de acordo com as regras de utilização do respetivo fabricante, abstendo-se de realizar ou mandar realizar quaisquer reparações, modificações ou atualizações que não tenham sido expressamente autorizados pela Entidade Empregadora.</p><p>4. O Trabalhador não permitirá que terceiros utilizem os bens e/ou instrumentos de trabalho disponibilizados pela Entidade Empregadora, aceitando que esta última possa, a todo o tempo, inspecionar os bens e/ou instrumentos de trabalho, incluindo o endereço de correio eletrónico profissional.</p><p>5. O Trabalhador apenas poderá utilizar a sua conta de correio eletrónico da empresa para uso exclusivamente profissional, não estando autorizado a utilizar a conta para outros fins.</p><p>6. Aquando da cessação da relação laboral, em caso de suspensão do contrato, ou em qualquer outro momento indicado pela Entidade Empregadora, o Trabalhador deverá restituir à Entidade Empregadora toda e qualquer documentação e todos os instrumentos de trabalho propriedade desta que estiverem na sua posse, em perfeito estado de conservação, ressalvado o desgaste inerente a uma utilização prudente, não podendo recorrer ao mecanismo do direito da retenção.</p><h3>Cláusula Décima-Segunda</h3><p><strong>(Proteção de Dados Pessoais)</strong></p><p>O Trabalhador consente que os seus dados pessoais fornecidos à Entidade Empregadora sejam por esta tratados, nomeadamente através da sua recolha, registo e integração em base de dados, organização, conservação, adaptação, alteração, recuperação, consulta, utilização e comunicação por transmissão, difusão ou qualquer outra forma de colocação à disposição.</p><h3>Cláusula Décima-Terceira</h3><p><strong>(Apólice de Seguro)</strong></p><p>A Entidade Empregadora celebrou com a companhia de seguros {{empresa_seguradora}} um contrato de seguro de acidentes de trabalho, titulado pela apólice n.º {{empresa_apolice}}, no qual o Trabalhador é pessoa segura.</p><h3>Cláusula Décima-Quarta</h3><p><strong>(Formação Profissional)</strong></p><p>A Entidade Empregadora obriga-se a promover formação individual e contínua ao Trabalhador, garantindo, assim, o mínimo de 40 (quarenta) horas de formação anual, ou, sendo contratado a termo por período igual ou superior a 03 meses, a um número mínimo de horas proporcional à duração desse contrato, em cumprimento do disposto no artigo 131.º, n.º 2 do Código do Trabalho.</p><h3>Cláusula Décima-Quinta</h3><p><strong>(Comunicações entre as Partes)</strong></p><p>Todas as comunicações entre as partes relacionadas com o presente contrato serão efetuadas por carta registada com aviso de receção, a enviar para as moradas supra indicadas, devendo qualquer alteração às mesmas ser comunicada à outra parte com a antecedência mínima de 8 (oito) dias sobre a data da efetiva alteração.</p><h3>Cláusula Décima-Sexta</h3><p><strong>(Foro)</strong></p><p>Para a resolução de quaisquer questões emergentes deste contrato de trabalho, é competente o foro do local de trabalho do distrito de Lisboa.</p><h3>Cláusula Décima-Sétima</h3><p><strong>(Disposições Finais)</strong></p><p>Tudo o que estiver omisso no presente contrato será regulado pelo Código de Trabalho, sendo escolhido o Tribunal de Lisboa para a resolução de qualquer litígio emergente do presente contrato.</p><p>Feito em {{empresa_local_assinatura}}, a {{contrato_data_emissao}}, em dois exemplares, ficando um na posse de cada uma das Partes.</p><p>Pela Entidade Empregadora</p><p>{{empresa_designacao}}</p><p>O Trabalhador</p><p>{{pessoa_nome_completo}}</p>' END),
        ('Contrato de trabalho sem termo', 'sem_termo', '<h2>CONTRATO DE TRABALHO SEM TERMO</h2><p>Entre:</p><p>{{empresa_identificacao}}, adiante designada por Primeira Outorgante;</p><p>e</p><p>{{pessoa_nome_completo}}, {{contrato_identificacao}}, adiante designado(a) por Segunda Outorgante.</p><p>É celebrado, de boa-fé, o presente contrato de trabalho sem termo, com as seguintes cláusulas:</p><h3>Cláusula 1.ª</h3><p><strong>(Admissão, Termo e Vigência)</strong></p><p>1 - O presente contrato terá início em {{contrato_inicio}} e vigência por tempo indeterminado.</p><p>2 - A Segunda Outorgante pode rescindir o presente contrato, mediante comunicação escrita à Entidade Empregadora com a antecedência mínima de 60 dias.</p><p>3 - O incumprimento parcial ou total, do prazo de aviso prévio, fará incorrer a segunda outorgante na obrigação de indemnizar a primeira Outorgante, no valor da retribuição correspondente ao período de pré-aviso em falta.</p><h3>Cláusula 2.ª</h3><p><strong>(Funções)</strong></p><p>1 – A Segunda Outorgante obriga-se a exercer, sob a autoridade e direção da Primeira Outorgante, as funções de {{pessoa_cargo}}, competindo-lhe, entre outras, as seguintes tarefas:</p><p>{{contrato_tarefas}}</p><p>2 – Na atividade mencionada no n.º 1 são incluídas as tarefas afins ou funcionalmente ligadas para as quais tenha qualificação adequada e que não impliquem desvalorização profissional.</p><h3>Cláusula 3.ª</h3><p><strong>(Local de trabalho)</strong></p><p>1 – A Segunda Outorgante obriga-se a prestar o seu trabalho sob as ordens, direção e fiscalização da Primeira Outorgante, e/ou de quem a represente, em {{contrato_local}}, ou em qualquer outro local que esta lhe venha a determinar.</p><h3>Cláusula 4.ª</h3><p><strong>(Horário de trabalho)</strong></p><p>1 – A Segunda Outorgante obriga-se a cumprir o seu trabalho em regime de {{contrato_horario}}.</p><h3>Cláusula 5.ª</h3><p><strong>(Retribuição)</strong></p><p>1 – A Primeira Outorgante pagará à Segunda Outorgante a retribuição ilíquida mensal de {{retribuicao_valor_extenso}}, sujeita aos descontos legais.{{retribuicao_alimentacao_frase}}</p><p>2 – Os subsídios de férias e de Natal são devidos nos termos dos artigos 264.º e 263.º do Código do Trabalho, {{retribuicao_duodecimos_frase}}.</p><p>3 – O pagamento é efetuado por transferência bancária, para a conta bancária da Segunda Outorgante{{contrato_conta}}.</p><h3>Cláusula 6.ª</h3><p><strong>(Período experimental)</strong></p><p>O período experimental é de {{contrato_experimental}}.</p><h3>Cláusula 7.ª</h3><p><strong>(Férias)</strong></p><p>1 – A Segunda Outorgante tem direito, em cada ano civil, a um período de férias de 22 dias úteis.</p><p>2 – No ano da celebração do contrato, a Segunda Outorgante tem direito a dois dias úteis de férias por cada mês completo de duração do contrato, até ao limite de 20 dias úteis.</p><h3>Cláusula 8.ª</h3><p><strong>(Confidencialidade)</strong></p><p>A Segunda Outorgante obriga-se a guardar sigilo relativamente a quaisquer informações respeitantes à Primeira outorgante, sendo-lhe, nomeadamente, vedado efetuar quaisquer reproduções, cópias ou distribuição de documentos que lhe pertençam.</p><h3>Cláusula 9.ª</h3><p><strong>(Seguro de acidentes de trabalho)</strong></p><p>A Primeira Outorgante responsabiliza-se pela contratação de seguro de acidentes de trabalho da Segunda Outorgante, inscrito na apólice n.º {{empresa_apolice}}, {{empresa_seguradora}}.</p><h3>Cláusula 10.ª</h3><p><strong>(Deveres do Trabalhador)</strong></p><p>A Segunda Outorgante fica especialmente obrigada, além do cumprimento de todos os demais deveres que da relação de trabalho resultam para o trabalhador, a desempenhar as suas funções com total zelo e diligência, responsabilizando-se pela adequada utilização e conservação de equipamentos e bens que lhe sejam confiados, responsabilizando-se pessoal e integralmente, nos termos gerais, pelo ressarcimento de quaisquer prejuízos que venha a causar à Primeira Outorgante, direta ou indiretamente, por um grave e/ou negligente desempenho de funções, nomeadamente, eventual extravio de equipamento ou danificação do mesmo, sem prejuízo de procedimento disciplinar.</p><h3>Cláusula 11.ª</h3><p><strong>(Lacunas e dúvidas)</strong></p><p>As lacunas e dúvidas eventualmente emergentes do presente contrato serão integradas e resolvidas de harmonia com o Código do Trabalho, nomeadamente, os artigos 140.º a 149.º.</p><h3>Cláusula 12.ª</h3><p><strong>(Dados Pessoais)</strong></p><p>1- A Segunda Outorgante reconhece, expressamente, que a Primeira Outorgante, para fins de gestão e outras finalidades permitidas por lei, irá recolher e deter dados pessoais relativos à sua pessoa, nomeadamente, a candidatura de trabalho do Trabalhador, morada, referências, dados bancários e registos obrigatórios de pessoal. O Segunda Outorgante terá direito a aceder a esta informação nos termos legais aplicáveis.</p><p>2- A Segunda Outorgante aceita e presta o seu consentimento à Primeira Outorgante para tratar dados pessoais relativos à sua pessoa, para fins de gestão ou outras finalidades permitidas por lei, e, quando necessário, colocar essa informação à disposição de terceiros, prestadores de serviços, organismos públicos e quaisquer outras entidades, nos termos legais.</p><p>3- A Segunda Outorgante consente expressamente, nomeadamente, na recolha, registo e integração em bases de dados, organização, conservação, adaptação, alteração, recuperação, consulta, utilização, eliminação e comunicação por transmissão, difusão ou qualquer outra forma de colocação à disposição, incluindo a possibilidade de comparação e interconexão.</p><p>4- A Segunda Outorgante reconhece, expressamente, a aplicação dos seguintes direitos:</p><p>– o direito a ser informado;</p><p>– o direito de acesso aos seus dados;</p><p>– o direito a ser esquecido/apagado;</p><p>– o direito à restrição do processamento;</p><p>– o direito à portabilidade dos dados;</p><p>– o direito à objeção;</p><p>– Direitos relacionados com o processamento automático.</p><p>Feito em duplicado, ficando cada um dos outorgantes na posse de um exemplar.</p><p>{{empresa_local_assinatura}}, {{contrato_data_emissao}}</p><p>Primeira Outorgante</p><p>{{empresa_designacao}}</p><p>Segunda Outorgante</p><p>{{pessoa_nome_completo}}</p>')) x(nome, tipo, corpo) LOOP
      -- Um modelo que alguém já ajustou à mão não se reescreve.
      IF EXISTS (SELECT 1 FROM public.pessoas_documentos_modelos WHERE organization_id = v_o.id AND contrato_tipo = v_t.tipo AND deleted_at IS NULL) THEN CONTINUE; END IF;
      INSERT INTO public.pessoas_documentos_modelos (organization_id, nome, tipo, corpo_html, activo, contrato_tipo) VALUES (v_o.id, v_t.nome, 'contrato', v_t.corpo, true, v_t.tipo) RETURNING id INTO v_id;
      INSERT INTO copias.bmg_contratos_modelos (modelo_id, criado) VALUES (v_id, true);
    END LOOP;
    -- O contrato de exemplo deixa de se poder enviar.
    FOR v_ant IN UPDATE public.pessoas_documentos_modelos SET activo = false WHERE organization_id = v_o.id AND tipo = 'contrato' AND nome = 'Contrato de trabalho (teste)' AND activo RETURNING id LOOP
      INSERT INTO copias.bmg_contratos_modelos (modelo_id, criado) VALUES (v_ant, false) ON CONFLICT DO NOTHING;
    END LOOP;
  END LOOP;
END $modelos$;

-- VERIFICAÇÕES ──────────────────────────────────────────────────────────────
DO $v$
DECLARE v_n integer; v_t text;
BEGIN
  SELECT count(*) INTO v_n FROM public.pessoas_documentos_modelos m JOIN public.anew_organizations o ON o.id = m.organization_id
   WHERE m.contrato_tipo IS NOT NULL AND m.activo AND m.deleted_at IS NULL AND o.metadata ->> 'beta' = 'true';
  IF v_n < 10 THEN RAISE EXCEPTION 'V1: esperava 10 modelos (2 por empresa) e há %.', v_n; END IF;
  SELECT string_agg(DISTINCT t[1], ', ') INTO v_t FROM public.pessoas_documentos_modelos m, regexp_matches(m.corpo_html, '\{\{\s*([a-z0-9_]+)\s*\}\}', 'g') t
   WHERE m.contrato_tipo IS NOT NULL AND t[1] NOT IN (SELECT token FROM public.hr_documento_variaveis_catalogo());
  IF v_t IS NOT NULL THEN RAISE EXCEPTION 'V2: campos desconhecidos nos modelos: %.', v_t; END IF;
  IF public.hr_texto_euros(1234.50) <> '1234,50 € (mil duzentos e trinta e quatro euros e cinquenta cêntimos)' THEN RAISE EXCEPTION 'V3: valores por extenso errados.'; END IF;
END $v$;

NOTIFY pgrst, 'reload schema';
COMMIT;

SELECT replace(o.name, ' Beta', '') AS empresa,
       string_agg(m.nome, ' · ' ORDER BY m.nome) AS contratos,
       CASE WHEN e.nipc IS NULL THEN 'por preencher (na janela «Enviar contrato»)' ELSE 'preenchidos' END AS dados_da_empresa
  FROM public.pessoas_documentos_modelos m
  JOIN public.anew_organizations o ON o.id = m.organization_id AND o.metadata ->> 'beta' = 'true'
  LEFT JOIN public.hr_empresas_contrato e ON e.organization_id = o.id
 WHERE m.contrato_tipo IS NOT NULL AND m.activo AND m.deleted_at IS NULL
 GROUP BY o.name, e.nipc ORDER BY o.name;
