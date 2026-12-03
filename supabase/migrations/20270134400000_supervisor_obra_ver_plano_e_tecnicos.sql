-- 03/12/2026 (Rafael: «o supervisor tem de ter acesso ao módulo de técnicos e consegue ver os planos de obra; o gestor de obra
-- consegue fazer tudo no plano de obra»). Só dados de permissões: sem tabelas, colunas nem funções novas.
--
-- 1. Duas permissões novas (categoria 'pessoas', grupo Obra no editor de perfis):
--    negocios.obra.ver      «Ver o plano de obra»: abre as Operações (o papel no Negócio) só para ler. Editar o plano continua a
--                           pedir negocios.obra.planear, no ecrã e no servidor (obra_guardar_negocio recusa sem ela).
--    negocios.tecnicos.ver  «Ver o ecrã dos técnicos»: a página /tecnicos (antes só o super admin), onde o supervisor vê o dia de cada
--                           técnico (só para ler) e valida as tarefas feitas nas obras de que é supervisor (fn_obra_supervisor_permitido,
--                           20270130500000, já o permite sem negocios.obra.planear).
-- 2. supervisor_de_obra (em todas as organizações): sai negocios.obra.planear, entram as duas novas.
--    gestor_de_obra: entram as duas novas (fica com tudo o que tinha).
--
-- Efeito de lado (aceite): sem negocios.obra.planear o supervisor deixa de aparecer nas listas de neg_gestores_obra («Responsável de
-- obra», «Quem vai medir»); retificar medidas também pede negocios.obra.planear. O supervisor de cada obra continua a ser escolhido
-- no Estúdio da obra (qualquer pessoa ativa do RH).

-- 1. O catálogo (a seguir às da obra; 23 e 24 depois de negocios.visita.preencher = 22)
INSERT INTO public.anew_permissions
  (code, name, description, category, parent_code, display_order, is_dangerous, scope, supports_scope)
VALUES
  ('negocios.obra.ver', 'Ver o plano de obra',
   'Abre as Operações e o Estúdio da obra só para ler: o plano, as tarefas, os alertas e os imprevistos, sem mudar nada. Mudar o plano é «Planear a obra» (o gestor de obra). Para o supervisor de obra.',
   'pessoas', NULL, 23, false, 'organization', false),
  ('negocios.tecnicos.ver', 'Ver o ecrã dos técnicos',
   'Abre o ecrã dos técnicos: o dia de cada técnico, como ele o vê (só para ler, sem «Planear a obra»), e as tarefas feitas por validar nas obras de que é supervisor (validar ou pedir correção).',
   'pessoas', NULL, 24, false, 'organization', false)
ON CONFLICT (code) DO NOTHING;

-- 2. Os perfis
INSERT INTO public.anew_role_permissions (role_id, permission_code)
SELECT r.id, c.code
FROM public.anew_roles r
CROSS JOIN (VALUES ('negocios.obra.ver'), ('negocios.tecnicos.ver')) AS c(code)
WHERE r.code IN ('supervisor_de_obra', 'gestor_de_obra') AND r.deleted_at IS NULL
ON CONFLICT (role_id, permission_code) DO NOTHING;

DELETE FROM public.anew_role_permissions rp
USING public.anew_roles r
WHERE rp.role_id = r.id AND r.code = 'supervisor_de_obra' AND r.deleted_at IS NULL
  AND rp.permission_code = 'negocios.obra.planear';
