// Duas leituras da `criar-acesso-pessoa`, sem Deno nem imports remotos, para correrem tambem no vitest. Em erro lancam:
// a funcao fecha com `erro_inesperado` e nada se cria.

// deno-lint-ignore no-explicit-any
type Cliente = any;

/**
 * O id da conta de autenticacao com este e-mail. NAO usa auth.admin.listUsers, que falha com «Database error finding
 * users» por causa de contas antigas: usa get_auth_user_id_by_email (so service_role), como a create-user.
 */
export async function idDaContaPorEmail(svc: Cliente, email: string): Promise<string | null> {
  const { data, error } = await svc.rpc("get_auth_user_id_by_email", { p_email: email });
  if (error) throw error;
  return data ? String(data) : null;
}

/** A empresa e as que estao acima dela, da mais proxima para cima. */
export async function empresaEAscendentes(svc: Cliente, org: string): Promise<string[]> {
  const ids = [org];
  for (let i = 0; i < 10; i++) {
    const { data, error } = await svc
      .from("anew_hierarchy")
      .select("parent_org_id")
      .eq("child_org_id", ids[ids.length - 1])
      .limit(1)
      .maybeSingle();
    if (error) throw error;
    const pai = data?.parent_org_id;
    if (!pai || ids.includes(pai)) break;
    ids.push(pai);
  }
  return ids;
}
