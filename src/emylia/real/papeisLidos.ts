// 10/12 (desempenho): o que a base devolve em neg_meus_papeis, limpo, sem depender do motor (vinha de papeisReal.ts, que o reexporta).
// O guarda da rota /negocios (useTemPapelNegocio) corre em todas as páginas: assim não traz o motor para o arranque.
import type { Papel } from "../motor";

export interface MeusPapeis {
  /** As vistas da pessoa (lido da base: só o Técnico; depois de comPapeisDasPermissoes: mais as das permissões). */
  papeis: Papel[];
  /** A pessoa do RH ligada à conta (pessoas_contas). */
  pessoa: { id: string; nome: string } | null;
  /** Vê todos os papéis ("A ver como" completo): admin do sistema ou pessoas.edit pelo perfil da Olyvia. */
  todos: boolean;
}

/** O que a base devolve (neg_meus_papeis), limpo. 17/11: dos papéis só fica o Técnico (como estava: o cargo técnico de obra ou o perfil
 *  «Ser técnico de obra»); os outros vêm das permissões do perfil (comPapeisDasPermissoes), mesmo que a base ainda os devolva. */
export function papeisDoLido(data: unknown): MeusPapeis {
  const o = (data && typeof data === "object" ? data : {}) as { papeis?: unknown; pessoa?: { id?: unknown; nome?: unknown } | null; todos?: unknown };
  const papeis: Papel[] = Array.isArray(o.papeis) && o.papeis.includes("tecnico") ? ["tecnico"] : [];
  const pessoa = o.pessoa && typeof o.pessoa.id === "string" ? { id: o.pessoa.id, nome: String(o.pessoa.nome ?? "").trim() } : null;
  return { papeis, pessoa, todos: o.todos === true };
}

