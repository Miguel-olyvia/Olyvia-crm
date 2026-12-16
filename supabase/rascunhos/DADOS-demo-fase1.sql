-- ==============================================================================
-- DADOS-demo-fase1.sql — dados de DEMONSTRAÇÃO da Fase 1 BMG (NÃO é uma migração; aplicar só com aprovação do utilizador)
-- ==============================================================================
-- Base: só RH (uetjghdkwbywbftedtth), via rhq.ps1, DEPOIS das migrações 20270160100000/110000/120000.
-- Remoção: APAGAR-demo-fase1.sql (apaga exatamente isto e o que os testes manuais criarem em cima disto).
--
-- O que cria (tudo marcado):
--  · bmg_* (coluna demo = true): os 5 edifícios de Lisboa do protótipo (dona BMGest), ligações BM24/BMClean/BMConcierge
--    (16/12: a BMConcierge, empresa desde 20270162500000, liga-se com papel 'concierge' aos edifícios com portaria), espaços
--    (garantirEspacos + os extra do protótipo), equipamentos e inspeções (BM24), ocorrências das três empresas que operam
--    (BM24, BMClean e BMConcierge; as da portaria eram da BMGest até 16/12) em todos os
--    estados (com 2 corretivas: uma com estimativa ENVIADA por aprovar, outra APROVADA e em curso), estimativas e eventos,
--    e 2 arrecadações (BMClean).
--  · tabelas partilhadas do inventário (cada linha registada em bmg_demo_registos): a unidade «un» da BM24 e da BMClean (só
--    se ainda não existir),
--    8 produtos DEMO-BMG-*, 8 ligações product_organizations, 4 armazéns DEMO-* (2 carrinhas BM24, 2 arrecadações BMClean),
--    e o stock inicial por ENTRADAS (stock_movements 'entrada', document_type 'ajuste', documento DEMO-BMG-STOCK-<data>),
--    que é a única forma de pôr stock (o gatilho fn_stocks_guarda_escrita_direta proíbe escrever a quantidade à mão).
--  · Sem material aplicado nas ocorrências: os movimentos OC-… nascem só quando alguém testa «Registar material».
--  · Sem pessoas do RH (responsáveis/técnicos ficam vazios): nas BMG só há 1 pessoa no RH, e criar pessoas é do RH.
-- Guardas: aborta se já houver demo, se faltar a Fase 1, se as empresas não forem encontradas sem ambiguidade, e nunca
-- escreve numa organização fora do Grupo BMLar (a Mudelar nunca é tocada).
-- ==============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';

DO $demo$
DECLARE
  v_grupo uuid; v_bmgest uuid; v_bm24 uuid; v_bmclean uuid; v_conc uuid; v_mudelar uuid; v_arvore uuid[];
  v_actor uuid;
  v_ano integer := extract(year FROM (now() AT TIME ZONE 'Europe/Lisbon'))::integer;
  v_ed jsonb; v_id uuid; v_ids jsonb := '{}'::jsonb;
  v_r record; v_oc uuid; v_org uuid; v_sp uuid; v_num text; v_est uuid;
  v_un24 uuid; v_uncl uuid; v_prod uuid; v_wh uuid; v_mov uuid;
  v_whs jsonb := '{}'::jsonb; v_prods jsonb := '{}'::jsonb;
  v_n integer;
BEGIN
  -- ---------------------------------------------------------------- guardas
  IF to_regclass('public.bmg_ocorrencias') IS NULL THEN RAISE EXCEPTION 'D1: faltam as migrações da Fase 1.'; END IF;
  IF EXISTS (SELECT 1 FROM public.bmg_edificios WHERE demo) OR EXISTS (SELECT 1 FROM public.bmg_demo_registos) THEN
    RAISE EXCEPTION 'D2: a demonstração já está aplicada (correr primeiro APAGAR-demo-fase1.sql).';
  END IF;
  SELECT o.id INTO STRICT v_grupo FROM public.anew_organizations o
   WHERE o.name = 'Grupo BMLar' AND o.type = 'holding' AND o.deleted_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.anew_hierarchy h WHERE h.child_org_id = o.id);
  SELECT o.id INTO STRICT v_bmgest FROM public.anew_hierarchy h JOIN public.anew_organizations o ON o.id = h.child_org_id
   WHERE h.parent_org_id = v_grupo AND o.name ILIKE 'BMGest,%' AND o.deleted_at IS NULL;
  SELECT o.id INTO STRICT v_bm24 FROM public.anew_hierarchy h JOIN public.anew_organizations o ON o.id = h.child_org_id
   WHERE h.parent_org_id = v_bmgest AND o.name ILIKE 'BM24,%' AND o.deleted_at IS NULL;
  SELECT o.id INTO STRICT v_bmclean FROM public.anew_hierarchy h JOIN public.anew_organizations o ON o.id = h.child_org_id
   WHERE h.parent_org_id = v_bmgest AND o.name ILIKE 'BMClean,%' AND o.deleted_at IS NULL;
  SELECT o.id INTO STRICT v_conc FROM public.anew_hierarchy h JOIN public.anew_organizations o ON o.id = h.child_org_id
    JOIN public.org_perfil op ON op.organization_id = o.id AND op.tipo_negocio = 'concierge'
   WHERE h.parent_org_id = v_bmgest AND o.deleted_at IS NULL;
  WITH RECURSIVE arv AS (SELECT v_grupo AS id UNION SELECT h.child_org_id FROM public.anew_hierarchy h JOIN arv a ON a.id = h.parent_org_id)
  SELECT array_agg(id) INTO v_arvore FROM arv;
  SELECT o.id INTO STRICT v_mudelar FROM public.anew_organizations o WHERE o.name = 'Mudelar';
  IF v_mudelar = ANY (v_arvore) THEN RAISE EXCEPTION 'D3: a Mudelar está na árvore do Grupo BMLar.'; END IF;
  IF NOT (public.org_modulo_ativo(v_bmgest, 'bmg_edificios') AND public.org_modulo_ativo(v_bm24, 'bmg_edificios')
          AND public.org_modulo_ativo(v_bmclean, 'bmg_edificios') AND public.org_modulo_ativo(v_conc, 'bmg_edificios')) THEN
    RAISE EXCEPTION 'D4: o módulo bmg_edificios tem de estar ativo nas 4 empresas.';
  END IF;
  -- autor dos registos partilhados (created_by é obrigatório em warehouses/products/stock_movements): o administrador de
  -- sistema mais antigo com associação ativa na BMGest.
  SELECT u.id INTO STRICT v_actor FROM public.anew_users u JOIN public.anew_memberships m ON m.user_id = u.id
    JOIN public.anew_roles r ON r.id = m.role_id
   WHERE m.organization_id = v_bmgest AND m.status = 'active' AND r.code = 'system_admin' AND u.deleted_at IS NULL
   ORDER BY u.created_at, u.id LIMIT 1;

  -- ---------------------------------------------------------------- 1. edifícios (semente() do protótipo)
  FOR v_ed IN SELECT * FROM jsonb_array_elements($j$[
    {"k":"e1","nome":"Edifício República 50","morada":"Av. da República 50, 1050-196 Lisboa","zona":"Avenidas Novas","lat":38.7398,"lng":-9.1455,"pisos":8,"caves":2,"fracoes_por_piso":4,"ano":1972,"cor":"#f1d3a8","estilo":"pombalino","cobertura":"mansarda","largura":20,"profundidade":16,"altura_piso":3.1,"s":["limpeza","manutencao"],"concierge":true,"tipo":"Escritórios corporate","modelo":"corporate","nivel":"Premium","admin":"Administração do Condomínio República 50","contacto":"Helena Marques","tel":"555 210 450","notas":"Prédio de 1972 com fachada recuperada em 2019. Assembleia de condóminos em março."},
    {"k":"e2","nome":"Edifício Castilho 39","morada":"Rua Castilho 39, 1250-068 Lisboa","zona":"Marquês de Pombal","lat":38.7247,"lng":-9.1546,"pisos":7,"caves":1,"fracoes_por_piso":3,"ano":1986,"cor":"#f4f1ea","estilo":"moderno","cobertura":"plana","largura":22,"profundidade":17,"altura_piso":3.0,"s":["limpeza","manutencao"],"concierge":false,"tipo":"Hotel","modelo":"corporate","nivel":"Luxury","admin":"Gestão Castilho 39, administração de condomínio","contacto":"Jorge Antunes","tel":"555 218 902","notas":null},
    {"k":"e3","nome":"Torre Oriente D. João II","morada":"Av. D. João II, 1990-096 Lisboa","zona":"Parque das Nações","lat":38.7633,"lng":-9.0950,"pisos":12,"caves":3,"fracoes_por_piso":6,"ano":2001,"cor":"#9fb8c9","estilo":"vidro","cobertura":"plana","largura":30,"profundidade":22,"altura_piso":3.3,"s":["limpeza","manutencao"],"concierge":true,"tipo":"Torre de escritórios classe A","modelo":"corporate","nivel":"Luxury","admin":"Condomínio Torre Oriente","contacto":"Patrícia Gomes","tel":"555 894 310","notas":"Receção 24 h. Duas cabinas de elevador no mesmo núcleo."},
    {"k":"e4","nome":"Edifício São Bento 300","morada":"Rua de São Bento 300, 1200-822 Lisboa","zona":"Estrela","lat":38.7146,"lng":-9.1530,"pisos":4,"caves":0,"fracoes_por_piso":2,"ano":1890,"cor":"#f3e7c4","estilo":"azulejo","cobertura":"telhado","largura":11,"profundidade":13,"altura_piso":3.3,"s":["limpeza","manutencao"],"concierge":false,"tipo":"Condomínio residencial premium","modelo":"residencial","nivel":"Premium","admin":"Condomínio São Bento 300","contacto":"Fernando Rego","tel":"555 396 114","notas":"Prédio de 1890 com azulejo de padrão. Elevador instalado em 1998 no saguão."},
    {"k":"e5","nome":"Edifício Roma 80","morada":"Av. de Roma 80, 1700-349 Lisboa","zona":"Alvalade","lat":38.7480,"lng":-9.1405,"pisos":9,"caves":1,"fracoes_por_piso":4,"ano":1965,"cor":"#dcebe0","estilo":"moderno","cobertura":"plana","largura":24,"profundidade":15,"altura_piso":3.0,"s":["limpeza"],"concierge":true,"tipo":"Residência sénior","modelo":"corporate","nivel":"Standard","admin":"Administração Roma 80","contacto":"Luís Pacheco","tel":"555 840 772","notas":null}
  ]$j$::jsonb) LOOP
    INSERT INTO public.bmg_edificios (organization_id, nome, morada, zona, lat, lng, tipo, nivel, modelo, estado, concierge,
                                      admin_nome, contacto_nome, telefone, notas, pisos, caves, fracoes_por_piso, ano, estilo,
                                      cobertura, cor, largura, profundidade, altura_piso, demo)
    VALUES (v_bmgest, v_ed ->> 'nome', v_ed ->> 'morada', v_ed ->> 'zona', (v_ed ->> 'lat')::numeric, (v_ed ->> 'lng')::numeric,
            v_ed ->> 'tipo', v_ed ->> 'nivel', v_ed ->> 'modelo', 'ativo', (v_ed ->> 'concierge')::boolean, v_ed ->> 'admin',
            v_ed ->> 'contacto', v_ed ->> 'tel', v_ed ->> 'notas', (v_ed ->> 'pisos')::smallint, (v_ed ->> 'caves')::smallint,
            (v_ed ->> 'fracoes_por_piso')::smallint, (v_ed ->> 'ano')::smallint, v_ed ->> 'estilo', v_ed ->> 'cobertura',
            v_ed ->> 'cor', (v_ed ->> 'largura')::numeric, (v_ed ->> 'profundidade')::numeric, (v_ed ->> 'altura_piso')::numeric, true)
    RETURNING id INTO v_id;
    v_ids := v_ids || jsonb_build_object(v_ed ->> 'k', v_id);
    INSERT INTO public.bmg_edificio_orgs (edificio_id, edificio_org_id, organization_id, papel, demo)
    VALUES (v_id, v_bmgest, v_bmgest, 'gestor', true);
    IF (v_ed -> 's') ? 'manutencao' THEN
      INSERT INTO public.bmg_edificio_orgs (edificio_id, edificio_org_id, organization_id, papel, demo) VALUES (v_id, v_bmgest, v_bm24, 'manutencao', true);
    END IF;
    IF (v_ed -> 's') ? 'limpeza' THEN
      INSERT INTO public.bmg_edificio_orgs (edificio_id, edificio_org_id, organization_id, papel, demo) VALUES (v_id, v_bmgest, v_bmclean, 'limpeza', true);
    END IF;
    IF (v_ed ->> 'concierge')::boolean THEN
      INSERT INTO public.bmg_edificio_orgs (edificio_id, edificio_org_id, organization_id, papel, demo) VALUES (v_id, v_bmgest, v_conc, 'concierge', true);
    END IF;
    PERFORM public.bmg_garantir_espacos(v_id);
  END LOOP;

  -- espaços extra e notas do protótipo
  INSERT INTO public.bmg_espacos (organization_id, edificio_id, nome, tipo, nivel, notas, demo) VALUES
    (v_bmgest, (v_ids ->> 'e1')::uuid, 'Arrecadações', 'cave', -2, '24 arrecadações. Chave mestra na portaria.', true),
    (v_bmgest, (v_ids ->> 'e3')::uuid, 'Arrecadações', 'cave', -2, NULL, true),
    (v_bmgest, (v_ids ->> 'e5')::uuid, 'Zona de contentores', 'cave', -1, 'Recolha da Câmara às 21:00 (terças e sextas).', true);
  UPDATE public.bmg_espacos SET notas = 'Caixa de correio da administração junto ao balcão da portaria. Código do portão da garagem: pedir à portaria.'
   WHERE edificio_id = (v_ids ->> 'e1')::uuid AND tipo = 'rc' AND nivel = 0;

  -- ---------------------------------------------------------------- 2. equipamentos e inspeções (BM24)
  CREATE TEMP TABLE _demo_eq (k text, nome text, id uuid) ON COMMIT DROP;
  FOR v_r IN SELECT * FROM (VALUES
    ('e1','elevador',NULL,'Elevador principal','elevador','Schindler 3300',-25,5,'avariado'),
    ('e1','maquinas',NULL,'Máquina de tração','elevador','Schindler',-25,5,'operacional'),
    ('e1','cave',-1,'Portão seccionado da garagem','portao_garagem','Hörmann',-60,-5,'revisao_agendada'),
    ('e1','cave',-2,'Grupo hidropressor','bomba_agua','Grundfos Hydro',-40,50,'operacional'),
    ('e1','rc',0,'Quadro elétrico geral','quadro_eletrico','Schneider',-90,90,'operacional'),
    ('e1','rc',0,'Extintores (12 un.)','extintores','Pó químico ABC 6 kg',-200,165,'operacional'),
    ('e2','elevador',NULL,'Elevador','elevador','Otis Gen2',-15,15,'operacional'),
    ('e2','cave',-1,'Portão basculante','portao_garagem','Novoferm',-100,-2,'revisao_agendada'),
    ('e2','rc',0,'Quadro elétrico','quadro_eletrico','Hager',-30,150,'operacional'),
    ('e2','rc',0,'Extintores (8 un.)','extintores','CO2 5 kg',-330,35,'operacional'),
    ('e3','elevador',NULL,'Elevadores (2 cabinas)','elevador','KONE MonoSpace',-10,20,'operacional'),
    ('e3','maquinas',NULL,'Máquinas dos elevadores','elevador','KONE EcoDisc',-10,20,'operacional'),
    ('e3','cave',-3,'Bomba de pressurização','bomba_agua','Wilo',-45,45,'avariado'),
    ('e3','rc',0,'AVAC do hall','avac','Daikin VRV',-70,4,'revisao_agendada'),
    ('e3','cave',-3,'Grupo gerador','grupo_gerador','Caterpillar 150 kVA',-120,60,'operacional'),
    ('e3','cave',-1,'Portão da garagem','portao_garagem','Hörmann',-30,60,'operacional'),
    ('e3','rc',0,'Videoporteiro','videoporteiro','Comelit',-180,185,'operacional'),
    ('e4','elevador',NULL,'Elevador do saguão','elevador','Orona (1998)',-40,-10,'revisao_agendada'),
    ('e4','rc',0,'Quadro elétrico','quadro_eletrico','Legrand',-300,65,'operacional'),
    ('e4','rc',0,'Extintores (4 un.)','extintores','Pó químico ABC 6 kg',-350,15,'operacional')
  ) AS x(k, t, n, nome, tipo, marca, u, p, estado) LOOP
    SELECT s.id INTO v_sp FROM public.bmg_espacos s
     WHERE s.edificio_id = (v_ids ->> v_r.k)::uuid AND s.tipo = v_r.t AND (v_r.n IS NULL OR s.nivel = v_r.n) ORDER BY s.nivel DESC LIMIT 1;
    INSERT INTO public.bmg_equipamentos (organization_id, edificio_id, espaco_id, nome, tipo, marca, ultima_revisao, proxima_revisao,
                                         estado, visitas_ano, custo_visita, demo)
    VALUES (v_bm24, (v_ids ->> v_r.k)::uuid, v_sp, v_r.nome, v_r.tipo, v_r.marca, current_date + v_r.u, current_date + v_r.p,
            v_r.estado, CASE v_r.tipo WHEN 'elevador' THEN 12 WHEN 'extintores' THEN 1 ELSE 4 END,
            CASE v_r.tipo WHEN 'elevador' THEN 85 WHEN 'extintores' THEN 40 ELSE 60 END, true)
    RETURNING id INTO v_id;
    INSERT INTO _demo_eq VALUES (v_r.k, v_r.nome, v_id);
  END LOOP;
  INSERT INTO public.bmg_inspecoes (organization_id, edificio_id, tipo, equipamento_id, entidade_inspetora, ultima, validade, demo)
  SELECT v_bm24, (v_ids ->> x.k)::uuid, x.tipo, (SELECT q.id FROM _demo_eq q WHERE q.k = x.k AND q.nome = x.eq), x.ent,
         current_date + x.u, current_date + x.v, true
    FROM (VALUES
      ('e1','Inspeção periódica de elevador','Elevador principal','ISQ',-690,40),
      ('e1','Manutenção de extintores','Extintores (12 un.)','Extinlis',-200,165),
      ('e1','Inspeção de instalação de gás',NULL,'Certigás',-1400,60),
      ('e2','Inspeção periódica de elevador','Elevador','ISQ',-720,10),
      ('e2','Manutenção de extintores','Extintores (8 un.)','Extinlis',-330,35),
      ('e3','Inspeção periódica de elevador','Elevadores (2 cabinas)','TÜV Rheinland',-400,330),
      ('e3','Inspeção de AVAC (qualidade do ar)','AVAC do hall','SGS',-370,-5),
      ('e3','Inspeção de instalação elétrica','Grupo gerador','Certiel',-1700,125),
      ('e4','Inspeção periódica de elevador','Elevador do saguão','ISQ',-735,-5),
      ('e4','Manutenção de extintores','Extintores (4 un.)','Extinlis',-350,15)
    ) AS x(k, tipo, eq, ent, u, v);

  -- ---------------------------------------------------------------- 3. ocorrências (OC do protótipo, 3 empresas, todos os estados)
  -- empresa: g = BMConcierge (portaria; era a BMGest até 16/12), m = BM24, c = BMClean. SLA = urgente/normal dos contratos do protótipo por empresa.
  -- est: NULL = sem estimativa; 'enviada' = corretiva à espera do cliente; 'aprovada' = aprovada (pode estar em curso).
  FOR v_r IN SELECT * FROM (VALUES
    ('e1','elevador',NULL::int,NULL::text,'Elevador parado entre o 3.º e o 4.º piso','m','alta','aberta',2.5,'Moradora ficou presa 10 minutos; já libertada. Elevador fora de serviço.','concierge','corretiva','enviada',480,false,0),
    ('e1','piso',5,NULL,'Lâmpada fundida no patamar','m','baixa','em_curso',30,NULL,'equipa','pedido',NULL,NULL,false,0),
    ('e1','cave',-1,NULL,'Mancha de óleo no lugar 14','c','media','aberta',20,'Pedido do condómino do 6.º B.','portal','pedido',NULL,NULL,false,0),
    ('e1','rc',0,NULL,'Encomenda danificada à chegada','g','baixa','resolvida',140,NULL,'concierge','pedido',NULL,NULL,false,0),
    ('e1','cobertura',NULL,NULL,'Infiltração junto ao ralo da cobertura','m','alta','em_curso',60,'Mancha de humidade no teto do 8.º A. Orçamento de impermeabilização enviado.','portal','corretiva','aprovada',1450,true,1450),
    ('e2','cave',-1,NULL,'Portão da garagem lento a abrir','m','media','aberta',70,NULL,'portal','preventiva',NULL,NULL,false,0),
    ('e2','rc',0,NULL,'Vidro da porta de entrada riscado','c','baixa','aberta',18,NULL,'equipa','pedido',NULL,NULL,false,0),
    ('e2','maquinas',NULL,NULL,'Ruído na casa das máquinas','m','media','resolvida',240,NULL,'equipa','corretiva','aprovada',300,false,0),
    ('e3','cave',-3,NULL,'Bomba de pressurização com fuga','m','alta','aberta',5,'Água no chão da sala técnica. Bomba 2 isolada.','concierge','corretiva',NULL,NULL,false,0),
    ('e3','rc',0,NULL,'AVAC do hall sem arrefecimento','m','media','em_curso',40,NULL,'concierge','preventiva',NULL,NULL,false,0),
    ('e3','piso',12,NULL,'Vidros da fachada por limpar após obra','c','media','aberta',100,'Limpeza em altura com plataforma, fora da avença.','portal','pedido',NULL,NULL,true,980),
    ('e3','rc',0,NULL,'Visitante sem registo à noite','g','baixa','resolvida',70,NULL,'concierge','pedido',NULL,NULL,false,0),
    ('e3','piso',7,NULL,'Detetor de fumo em falha','m','alta','aberta',26,NULL,'equipa','corretiva',NULL,NULL,false,0),
    ('e3','nome',NULL,'Arrecadações','Cheiro a humidade nas arrecadações','c','baixa','aberta',48,NULL,'portal','pedido',NULL,NULL,false,0),
    ('e4','rc',0,NULL,'Azulejos soltos junto à entrada','m','alta','aberta',22,'Dois azulejos caíram para o passeio. Zona vedada com fita.','portal','corretiva','enviada',620,true,0),
    ('e4','piso',3,NULL,'Corrimão da escada a abanar','m','media','aberta',160,NULL,'equipa','pedido',NULL,NULL,false,0),
    ('e5','nome',NULL,'Zona de contentores','Contentores do lixo por recolher','c','media','aberta',9,NULL,'concierge','pedido',NULL,NULL,false,0),
    ('e5','rc',0,NULL,'Porteiro em falta no turno da noite','g','alta','em_curso',14,'Turno coberto por substituição a partir das 02:00.','equipa','pedido',NULL,NULL,false,0),
    ('e5','rc',0,NULL,'Chão do hall manchado','c','baixa','aberta',30,NULL,'concierge','pedido',NULL,NULL,false,0)
  ) AS x(k, t, n, esp_nome, titulo, emp, prio, estado, horas, descr, origem, tipo, est, valor, fora, extra) LOOP
    v_org := CASE v_r.emp WHEN 'g' THEN v_conc WHEN 'm' THEN v_bm24 ELSE v_bmclean END;
    IF v_r.t = 'nome' THEN
      SELECT s.id INTO v_sp FROM public.bmg_espacos s WHERE s.edificio_id = (v_ids ->> v_r.k)::uuid AND s.nome = v_r.esp_nome LIMIT 1;
    ELSE
      SELECT s.id INTO v_sp FROM public.bmg_espacos s
       WHERE s.edificio_id = (v_ids ->> v_r.k)::uuid AND s.tipo = v_r.t AND (v_r.n IS NULL OR s.nivel = v_r.n) ORDER BY s.nivel DESC LIMIT 1;
    END IF;
    v_num := 'OC-' || v_ano || '-' || lpad(public.bmg_proximo_numero(v_org, 'OC', v_ano)::text, 4, '0');
    INSERT INTO public.bmg_ocorrencias (organization_id, edificio_id, numero, espaco_id, titulo, descricao, tipo, prioridade, estado,
                                        origem, criada_em, sla_horas, fora_contrato, orcamento_extra, demo)
    VALUES (v_org, (v_ids ->> v_r.k)::uuid, v_num, v_sp, v_r.titulo, v_r.descr, v_r.tipo, v_r.prio, 'aberta', v_r.origem,
            now() - make_interval(secs => (v_r.horas * 3600)::double precision),
            CASE v_r.emp WHEN 'm' THEN CASE WHEN v_r.prio = 'alta' THEN 4 ELSE 48 END
                         WHEN 'c' THEN CASE WHEN v_r.prio = 'alta' THEN 24 ELSE 72 END
                         ELSE CASE WHEN v_r.prio = 'alta' THEN 2 ELSE 24 END END,
            v_r.fora, v_r.extra, true)
    RETURNING id INTO v_oc;
    INSERT INTO public.bmg_ocorrencia_eventos (organization_id, edificio_id, ocorrencia_id, tipo, texto, em, por_nome, demo)
    VALUES (v_org, (v_ids ->> v_r.k)::uuid, v_oc, 'criada', 'Ocorrência registada: ' || v_r.titulo,
            now() - make_interval(secs => (v_r.horas * 3600)::double precision), 'Demonstração', true);
    IF v_r.est IS NOT NULL THEN
      INSERT INTO public.bmg_estimativas (organization_id, edificio_id, ocorrencia_id, versao, valor, descricao, estado, enviada_em, demo)
      VALUES (v_org, (v_ids ->> v_r.k)::uuid, v_oc, 1, v_r.valor, 'Estimativa de demonstração', 'enviada', now() - interval '1 hour', true)
      RETURNING id INTO v_est;
      IF v_r.est = 'aprovada' THEN
        UPDATE public.bmg_estimativas SET estado = 'aprovada', decidida_em = now() - interval '30 minutes',
               decidida_por_nome = 'Demonstração (cliente)', nota_decisao = 'Aprovada pelo cliente por email.'
         WHERE id = v_est;
      END IF;
    END IF;
    IF v_r.estado <> 'aberta' THEN   -- pelo mesmo gatilho: a corretiva só passa com a estimativa aprovada já gravada
      UPDATE public.bmg_ocorrencias SET estado = v_r.estado,
             resolvida_em = CASE WHEN v_r.estado = 'resolvida' THEN now() - make_interval(secs => (greatest(v_r.horas - 3, 0.5) * 3600)::double precision) END
       WHERE id = v_oc;
    END IF;
  END LOOP;

  -- ---------------------------------------------------------------- 4. inventário de demonstração (só BM24 e BMClean)
  -- unidade «un» da empresa: reaproveita a que existir (base, ativa); só cria (e regista) se não houver
  SELECT id INTO v_un24 FROM public.uom WHERE organization_id = v_bm24 AND lower(btrim(code)) = 'un' AND base_uom_id IS NULL LIMIT 1;
  IF v_un24 IS NULL THEN
    INSERT INTO public.uom (code, description, organization_id, is_active) VALUES ('un', 'Unidade (demo BMG)', v_bm24, true) RETURNING id INTO v_un24;
    INSERT INTO public.bmg_demo_registos (tabela, registo_id) VALUES ('uom', v_un24);
  END IF;
  SELECT id INTO v_uncl FROM public.uom WHERE organization_id = v_bmclean AND lower(btrim(code)) = 'un' AND base_uom_id IS NULL LIMIT 1;
  IF v_uncl IS NULL THEN
    INSERT INTO public.uom (code, description, organization_id, is_active) VALUES ('un', 'Unidade (demo BMG)', v_bmclean, true) RETURNING id INTO v_uncl;
    INSERT INTO public.bmg_demo_registos (tabela, registo_id) VALUES ('uom', v_uncl);
  END IF;

  FOR v_r IN SELECT * FROM (VALUES
    ('m','DEMO-BMG-24-001','Botoneira de elevador',true,64.0),
    ('m','DEMO-BMG-24-002','Lâmpada LED E27',true,3.9),
    ('m','DEMO-BMG-24-003','Vedante de bomba',true,27.0),
    ('m','DEMO-BMG-24-004','Membrana impermeabilizante (m²)',false,12.4),
    ('c','DEMO-BMG-BC-001','Detergente multiusos (5 L)',true,8.9),
    ('c','DEMO-BMG-BC-002','Desinfetante (5 L)',true,11.5),
    ('c','DEMO-BMG-BC-003','Sacos do lixo 100 L (rolo)',true,3.2),
    ('c','DEMO-BMG-BC-004','Desengordurante (5 L)',true,14.5)
  ) AS x(emp, sku, nome, inteiro, custo) LOOP
    v_org := CASE v_r.emp WHEN 'm' THEN v_bm24 ELSE v_bmclean END;
    INSERT INTO public.products (sku, name, organization_id, created_by, uom_id, manages_stock, is_sellable, is_purchasable, product_kind)
    VALUES (v_r.sku, v_r.nome, v_org, v_actor,
            CASE WHEN v_r.inteiro THEN CASE v_r.emp WHEN 'm' THEN v_un24 ELSE v_uncl END END, true, false, true, 'simple')
    RETURNING id INTO v_prod;
    INSERT INTO public.bmg_demo_registos (tabela, registo_id) VALUES ('products', v_prod);
    INSERT INTO public.product_organizations (product_id, organization_id, created_by) VALUES (v_prod, v_org, v_actor) RETURNING id INTO v_id;
    INSERT INTO public.bmg_demo_registos (tabela, registo_id) VALUES ('product_organizations', v_id);
    v_prods := v_prods || jsonb_build_object(v_r.sku, jsonb_build_object('id', v_prod, 'custo', v_r.custo));
  END LOOP;

  -- armazéns: como a app cria (warehouses diretos; carrinha = is_vehicle, serves_customers=false)
  FOR v_r IN SELECT * FROM (VALUES
    ('VIA1','m','Carrinha BM24 · 12-XR-45 (demo)','DEMO-VIA-12XR45',true,NULL),
    ('VIA2','m','Carrinha BM24 · 87-PL-03 (demo)','DEMO-VIA-87PL03',true,NULL),
    ('ARR1','c','Arrecadação · Edifício República 50 (demo)','DEMO-ARR-E1',false,'e1'),
    ('ARR3','c','Arrecadação · Torre Oriente D. João II (demo)','DEMO-ARR-E3',false,'e3')
  ) AS x(k, emp, nome, code, veiculo, ed) LOOP
    v_org := CASE v_r.emp WHEN 'm' THEN v_bm24 ELSE v_bmclean END;
    INSERT INTO public.warehouses (organization_id, name, code, address, city, is_active, serves_customers, is_vehicle, created_by)
    VALUES (v_org, v_r.nome, v_r.code, CASE WHEN v_r.veiculo THEN 'Armazém móvel (viatura)' ELSE 'Arrecadação no edifício' END,
            'Lisboa', true, false, v_r.veiculo, v_actor)
    RETURNING id INTO v_wh;
    INSERT INTO public.bmg_demo_registos (tabela, registo_id) VALUES ('warehouses', v_wh);
    v_whs := v_whs || jsonb_build_object(v_r.k, v_wh);
    IF v_r.ed IS NOT NULL THEN
      INSERT INTO public.bmg_arrecadacoes (organization_id, edificio_id, warehouse_id, demo) VALUES (v_org, (v_ids ->> v_r.ed)::uuid, v_wh, true);
    END IF;
  END LOOP;

  -- stock inicial por entradas (o gatilho fn_stock_movements_apply cria a linha de stocks e o custo médio)
  FOR v_r IN SELECT * FROM (VALUES
    ('VIA1','DEMO-BMG-24-001',2),('VIA1','DEMO-BMG-24-003',3),('VIA1','DEMO-BMG-24-004',20),
    ('VIA2','DEMO-BMG-24-002',14),('VIA2','DEMO-BMG-24-001',1),
    ('ARR1','DEMO-BMG-BC-001',4),('ARR1','DEMO-BMG-BC-002',3),('ARR1','DEMO-BMG-BC-003',6),('ARR1','DEMO-BMG-BC-004',2),
    ('ARR3','DEMO-BMG-BC-001',3),('ARR3','DEMO-BMG-BC-003',5)
  ) AS x(wk, sku, qtd) LOOP
    v_org := (SELECT organization_id FROM public.warehouses WHERE id = (v_whs ->> v_r.wk)::uuid);
    INSERT INTO public.stock_movements (organization_id, product_id, warehouse_id, movement_type, quantity, document_number,
                                        document_type, unit_cost_at_time, notes, created_by)
    VALUES (v_org, (v_prods -> v_r.sku ->> 'id')::uuid, (v_whs ->> v_r.wk)::uuid, 'entrada', v_r.qtd,
            'DEMO-BMG-STOCK-' || to_char(now() AT TIME ZONE 'Europe/Lisbon', 'YYYYMMDD'), 'ajuste',
            (v_prods -> v_r.sku ->> 'custo')::numeric, 'Stock inicial da demonstração BMG (apagar com APAGAR-demo-fase1.sql)', v_actor)
    RETURNING id INTO v_mov;
    INSERT INTO public.bmg_demo_registos (tabela, registo_id) VALUES ('stock_movements', v_mov);
  END LOOP;
  INSERT INTO public.bmg_demo_registos (tabela, registo_id)
  SELECT 'stocks', s.id FROM public.stocks s
   WHERE s.warehouse_id IN (SELECT registo_id FROM public.bmg_demo_registos WHERE tabela = 'warehouses');

  -- ---------------------------------------------------------------- 5. verificação
  IF EXISTS (SELECT 1 FROM public.bmg_edificios WHERE demo AND NOT (organization_id = ANY (v_arvore)))
     OR EXISTS (SELECT 1 FROM public.bmg_ocorrencias WHERE demo AND NOT (organization_id = ANY (v_arvore)))
     OR EXISTS (SELECT 1 FROM public.warehouses w JOIN public.bmg_demo_registos d ON d.registo_id = w.id AND d.tabela = 'warehouses'
                 WHERE NOT (w.organization_id = ANY (v_arvore)))
     OR EXISTS (SELECT 1 FROM public.products p JOIN public.bmg_demo_registos d ON d.registo_id = p.id AND d.tabela = 'products'
                 WHERE NOT (p.organization_id = ANY (v_arvore))) THEN
    RAISE EXCEPTION 'D9: a demonstração tocou numa organização fora do Grupo BMLar.';
  END IF;
  SELECT count(*) INTO v_n FROM public.bmg_ocorrencias WHERE demo;
  RAISE NOTICE 'demo BMG: % edifícios, % espaços, % equipamentos, % inspeções, % ocorrências, % estimativas, % armazéns, % produtos, % linhas de stock',
    (SELECT count(*) FROM public.bmg_edificios WHERE demo), (SELECT count(*) FROM public.bmg_espacos WHERE demo),
    (SELECT count(*) FROM public.bmg_equipamentos WHERE demo), (SELECT count(*) FROM public.bmg_inspecoes WHERE demo), v_n,
    (SELECT count(*) FROM public.bmg_estimativas WHERE demo),
    (SELECT count(*) FROM public.bmg_demo_registos WHERE tabela = 'warehouses'), (SELECT count(*) FROM public.bmg_demo_registos WHERE tabela = 'products'),
    (SELECT count(*) FROM public.bmg_demo_registos WHERE tabela = 'stocks');
END;
$demo$;

COMMIT;
