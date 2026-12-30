// Regras puras do formulário de utilizador: que roles se podem atribuir, que organizações sobram e como se ajusta o âmbito.
import type { Editor } from "./logica";
import type { Ambito, Organizacao, Permissao, Role, Vinculo } from "./tipos";

const NIVEL: Record<Ambito, number> = { NONE: 0, OWNED: 1, TEAM: 2, ORG: 3 };
const PADRAO: Ambito = "OWNED";

/**
 * Regra do ecrã atual: só se atribui uma role cujas permissões todas quem atribui já tem. Um administrador de sistema
 * passa sempre (a verificação do subconjunto é saltada, como em UserFormEnhanced.tsx).
 */
export function podeAtribuirRole(role: Pick<Role, "permissoes">, editor: Editor): boolean {
  if (editor.administradorSistema || editor.adminGlobal) return true;
  const dele = new Set(editor.codigos);
  return role.permissoes.every((c) => dele.has(c));
}

/** As roles que o formulário oferece: nunca a de super administrador, e só as que quem edita pode atribuir. */
export const rolesOferecidas = (roles: readonly Role[], editor: Editor): Role[] =>
  roles.filter((r) => r.codigo !== "super_admin" && podeAtribuirRole(r, editor));

/** A organização e as ascendentes (as roles da holding também valem nas empresas dela), da mais próxima para cima. */
function organizacaoEAscendentes(organizacaoId: string, organizacoes: readonly Organizacao[]): Set<string> {
  const ids = new Set<string>();
  let atual: string | undefined = organizacaoId;
  while (atual && !ids.has(atual)) {
    ids.add(atual);
    atual = organizacoes.find((o) => o.id === atual)?.paiId;
  }
  return ids;
}

/**
 * As roles que uma organização oferece (UserFormEnhanced): as dela e as das ascendentes, nunca as eliminadas. Sem organização
 * escolhida não há roles para escolher. As roles de sistema (sem organização) só aparecem se já estiverem atribuídas (ver `rolesDoVinculo`).
 */
export function rolesDaOrganizacao(roles: readonly Role[], organizacaoId: string, organizacoes: readonly Organizacao[]): Role[] {
  if (!organizacaoId) return [];
  const ids = [...organizacaoEAscendentes(organizacaoId, organizacoes)];
  const visiveis = roles.filter((r) => !r.eliminada && !!r.organizacaoId && ids.includes(r.organizacaoId));
  // 29/12: o mesmo código na filial e na empresa acima aparece uma vez só, com a da empresa mais próxima
  const distancia = (r: Role) => ids.indexOf(r.organizacaoId ?? "");
  return visiveis.filter((r) => !r.codigo || !visiveis.some((o) => o.codigo === r.codigo && distancia(o) < distancia(r)));
}

type OndeVale = Pick<Vinculo, "organizacaoId" | "outrasOrganizacoes">;

/** Todas as organizações de um vínculo do formulário, a principal primeiro. */
export const organizacoesDoVinculo = (v: OndeVale): string[] => [v.organizacaoId, ...(v.outrasOrganizacoes ?? [])].filter(Boolean);

/** A role de uma organização que corresponde a esta: a mesma (herdada da empresa acima) ou a que tem o mesmo código. */
export const roleEquivalente = (role: Role | undefined, daOrganizacao: readonly Role[]): Role | undefined =>
  role && (daOrganizacao.find((r) => r.id === role.id) ?? daOrganizacao.find((r) => !!r.codigo && r.codigo === role.codigo));

/** As roles de um vínculo: as que TODAS as organizações dele oferecem e quem edita pode atribuir, mais a que o vínculo já tem (que nunca fica em branco). */
export function rolesDoVinculo(
  roles: readonly Role[], vinculo: OndeVale & Pick<Vinculo, "roleId">, organizacoes: readonly Organizacao[], editor: Editor,
): Role[] {
  const porOrganizacao = organizacoesDoVinculo(vinculo).map((o) => rolesOferecidas(rolesDaOrganizacao(roles, o, organizacoes), editor));
  const [daPrincipal = [], ...dasOutras] = porOrganizacao;
  const oferecidas = daPrincipal.filter((r) => dasOutras.every((l) => roleEquivalente(r, l)));
  const atual = roles.find((r) => r.id === vinculo.roleId);
  return atual && !oferecidas.some((r) => r.id === atual.id) ? [atual, ...oferecidas] : oferecidas;
}

/** Muda as organizações de um vínculo por gravar; a role fica se continuar a valer em todas, senão volta a escolher-se. */
export function mudarOrganizacoes(vinculo: Vinculo, ids: readonly string[], roles: readonly Role[], organizacoes: readonly Organizacao[], editor: Editor): Vinculo {
  const [organizacaoId = "", ...outrasOrganizacoes] = ids;
  const novo: Vinculo = { ...vinculo, organizacaoId, outrasOrganizacoes, roleId: "", ambitos: {} };
  const role = roleEquivalente(roles.find((r) => r.id === vinculo.roleId), rolesDoVinculo(roles, novo, organizacoes, editor));
  return { ...novo, roleId: role?.id ?? "" };
}

/** O que se valida, mostra e grava: um vínculo por organização, cada um com a role que essa organização oferece. */
export function desdobrarVinculos(vinculos: readonly Vinculo[], roles: readonly Role[], organizacoes: readonly Organizacao[]): Vinculo[] {
  return vinculos.flatMap(({ outrasOrganizacoes, ...v }) => {
    const role = roles.find((r) => r.id === v.roleId);
    return [v, ...(outrasOrganizacoes ?? []).map((organizacaoId): Vinculo => ({
      organizacaoId, roleId: roleEquivalente(role, rolesDaOrganizacao(roles, organizacaoId, organizacoes))?.id ?? "", ativo: true, ambitos: {},
    }))];
  });
}

/**
 * Os vínculos ativos de outro utilizador, prontos para um utilizador novo: um cartão por role, com todas as organizações dela.
 * Só entra o que quem edita pode atribuir; o que não pode (por exemplo, super administrador) vem em `deFora`, para se dizer.
 */
export function copiarVinculos(
  origem: readonly Vinculo[], roles: readonly Role[], organizacoes: readonly Organizacao[], editor: Editor,
): { vinculos: Vinculo[]; deFora: string[] } {
  const cartoes = new Map<string, Vinculo>();
  const deFora: string[] = [];
  for (const v of origem.filter((x) => x.ativo)) {
    const visivel = organizacoes.some((o) => o.id === v.organizacaoId);
    const role = visivel
      ? roleEquivalente(roles.find((r) => r.id === v.roleId), rolesOferecidas(rolesDaOrganizacao(roles, v.organizacaoId, organizacoes), editor))
      : undefined;
    if (!role) { deFora.push(v.organizacaoId); continue; }
    const chave = role.codigo || role.id;
    const cartao = cartoes.get(chave);
    if (cartao) cartao.outrasOrganizacoes = [...(cartao.outrasOrganizacoes ?? []), v.organizacaoId];
    else cartoes.set(chave, { organizacaoId: v.organizacaoId, outrasOrganizacoes: [], roleId: role.id, ativo: true, ambitos: {} });
  }
  return { vinculos: [...cartoes.values()], deFora };
}

/** As organizações que ainda se podem escolher nesta linha: as livres mais a que a própria linha já tem. */
export function organizacoesLivres(
  organizacoes: readonly Organizacao[], vinculos: readonly OndeVale[], indice: number,
): Organizacao[] {
  const usadas = new Set(vinculos.filter((_, i) => i !== indice).flatMap(organizacoesDoVinculo));
  return organizacoes.filter((o) => !usadas.has(o.id));
}

/** Há alguma organização por ligar? (o botão de acrescentar vínculo desliga-se quando não há.) */
export const haOrganizacaoLivre = (organizacoes: readonly Organizacao[], vinculos: readonly OndeVale[]): boolean =>
  organizacoes.some((o) => !vinculos.some((v) => organizacoesDoVinculo(v).includes(o.id)));

/**
 * 09/11/2026 (Lote 1 de permissões): os âmbitos que a base guarda mas que nada usa. Nos Agendamentos, só os itens (scheduling.items.*)
 * respeitam o âmbito; os quadros, os recursos e as regras (scheduling.boards.*, scheduling.resources.*, scheduling.rules.*) não. Deixam
 * de se mostrar no ecrã; o que já está gravado fica (não se apaga nem se reescreve: o registo dos âmbitos do vínculo vai inteiro).
 */
export const ambitoSemEfeito = (codigo: string): boolean => /^scheduling\.(boards|resources|rules)\./.test(codigo);

/** As permissões com âmbito configurável que a role dá (as que se mostram por vínculo), sem as de âmbito sem efeito. */
export const permissoesComAmbito = (role: Pick<Role, "permissoes"> | undefined, catalogo: readonly Permissao[]): Permissao[] =>
  catalogo.filter((p) => p.comAmbito && !ambitoSemEfeito(p.codigo) && role?.permissoes.includes(p.codigo));

/**
 * Muda o âmbito de uma permissão com a regra de MembershipScopesDialog: subir uma que não é "ver" sobe a de ver do módulo
 * até esse nível; baixar a de ver limita as outras do módulo a esse nível. O que não está no registo é OWNED.
 */
export function ajustarAmbito(
  ambitos: Readonly<Record<string, Ambito>>, codigo: string, nivel: Ambito, doVinculo: readonly Permissao[],
): Record<string, Ambito> {
  const resultado: Record<string, Ambito> = { ...ambitos, [codigo]: nivel };
  const modulo = codigo.split(".")[0];
  const ver = `${modulo}.view`;
  const atual = (c: string): Ambito => resultado[c] ?? PADRAO;
  if (codigo !== ver && NIVEL[nivel] > 0 && doVinculo.some((p) => p.codigo === ver) && NIVEL[nivel] > NIVEL[atual(ver)]) {
    resultado[ver] = nivel;
  }
  if (codigo === ver) {
    doVinculo
      .filter((p) => p.codigo.split(".")[0] === modulo && p.codigo !== ver && NIVEL[atual(p.codigo)] > NIVEL[nivel])
      .forEach((p) => { resultado[p.codigo] = nivel; });
  }
  return resultado;
}

/** O âmbito a mostrar de uma permissão: o escolhido, ou OWNED por omissão. */
export const ambitoAtual = (ambitos: Readonly<Record<string, Ambito>>, codigo: string): Ambito => ambitos[codigo] ?? PADRAO;
