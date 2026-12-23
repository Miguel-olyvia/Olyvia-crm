// «Ver como» (23/12/2026, BMG Beta, só administradores): a plataforma mostra o menu e os ecrãs com as permissões de outra pessoa.
// Vive só na memória deste separador: recarregar a página volta à conta de quem está a ver. Não muda a sessão nem dá acesso a nada: a base
// continua a responder com a conta de quem entrou. Enquanto dura não se grava (exigirQueSejaEu): nem nos ecrãs da BMG, nem em nenhuma gravação que passe pelo react-query da app (App.tsx).
import { useSyncExternalStore } from "react";
import { expandPermissions } from "@/lib/permissionAliases";

export interface VistaDeOutro {
  id: string; nome: string; /** O papel dessa pessoa na empresa que se está a ver. */ papel: string; empresaId: string;
  permissoes: string[]; administrador: boolean;
  /** O que get_permission_scope_context devolve para essa pessoa, em bruto. */ escopo: unknown;
}
/** `antes`: a empresa em que se estava, para lá voltar ao sair. */
interface Aberta extends VistaDeOutro { conjunto: Set<string>; antes: string | null }

let aberta: Aberta | null = null;
const ouvintes = new Set<() => void>();
const avisar = () => ouvintes.forEach((f) => f());

export function verComo(v: VistaDeOutro, antes: string | null = null): void {
  // «*» nunca vem da base: se viesse, abria tudo
  const permissoes = v.permissoes.filter((p) => typeof p === "string" && p !== "*");
  aberta = { ...v, permissoes, conjunto: expandPermissions(permissoes), antes }; avisar();
}
export function deixarDeVerComo(): void { if (aberta) { aberta = null; avisar(); } }
export const vistaAberta = (): Aberta | null => aberta;
export const useVistaDeOutro = (): Aberta | null => useSyncExternalStore((f) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; }, vistaAberta, () => null);

export const SO_A_VER = "BMS802";
/** Trava uma gravação enquanto se está a ver como outra pessoa: ficaria em nome de quem está a ver, e não dela. */
export function exigirQueSejaEu(): void {
  if (aberta) throw Object.assign(new Error(`Estás só a ver como ${aberta.nome}. Sai desta vista para gravar.`), { code: SO_A_VER });
}
