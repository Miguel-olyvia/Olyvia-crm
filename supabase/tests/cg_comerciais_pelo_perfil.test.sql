-- Teste (ramo RH, só leitura): a tabela de comerciais do Controlo de Gestão (cg_ler_base.q3.comerciais_org) tem só quem
-- tem o PERFIL «Comercial» na organização (20270133800000). Corre com rhq.ps1; falha com RAISE EXCEPTION.
-- Mudelar a 02/12/2026: os administradores (Org Admin / System Admin) não entram; os comerciais sim; conta apagada não.
DO $$
DECLARE
  o uuid := '3242e925-da26-459a-8258-be04d904e355';
  l jsonb;
  nomes text[];
  fora text[];
BEGIN
  -- impersona um utilizador com acesso ao painel na Mudelar
  PERFORM set_config('request.jwt.claims', json_build_object('sub', '36129490-8956-4cdc-83a9-5fa950663618', 'role', 'authenticated')::text, true);
  l := public.cg_ler_base(o) -> 'q3' -> 'comerciais_org';
  SELECT array_agg(c ->> 'nome') INTO nomes FROM jsonb_array_elements(l) c;

  -- 1) ninguém na lista sem o perfil «comercial» na organização
  SELECT array_agg(c ->> 'nome') INTO fora
  FROM jsonb_array_elements(l) c
  WHERE NOT EXISTS (SELECT 1 FROM public.anew_memberships m JOIN public.anew_roles r ON r.id = m.role_id
                    WHERE m.user_id = (c ->> 'anew_user')::uuid AND m.organization_id = o AND m.status = 'active' AND r.code = 'comercial');
  IF fora IS NOT NULL THEN RAISE EXCEPTION 'na lista sem perfil Comercial: %', fora; END IF;

  -- 2) os administradores de 02/12 não aparecem
  IF nomes && ARRAY['Marco Rodrigues', 'Tiago Belchior', 'Ricardo Belchior', 'Ricardo Paiagua'] THEN
    RAISE EXCEPTION 'administrador na lista de comerciais: %', nomes;
  END IF;

  -- 3) os comerciais continuam (incluindo quem ainda não tem negócios)
  IF NOT (nomes @> ARRAY['Nuno Mouronho', 'Rui Jesus', 'Artur Oliveira']) THEN
    RAISE EXCEPTION 'faltam comerciais: %', nomes;
  END IF;

  -- 4) conta de utilizador apagada não entra
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(l) c JOIN public.anew_users u ON u.id = (c ->> 'anew_user')::uuid WHERE u.deleted_at IS NOT NULL) THEN
    RAISE EXCEPTION 'conta apagada na lista';
  END IF;

  RAISE NOTICE 'ok: % comerciais', array_length(nomes, 1);
END $$;
SELECT 'ok' AS resultado;
