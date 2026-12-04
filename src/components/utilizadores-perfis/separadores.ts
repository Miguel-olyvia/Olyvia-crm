// Que separadores da página "Utilizadores e perfis" cada pessoa vê. Lógica pura, sem base nem contextos.
import type { Separador } from "./tipos";

/** Pela ordem em que aparecem na página. */
export const SEPARADORES: readonly Separador[] = ["utilizadores", "acessos", "roles", "portal"];

/** A permissão de leitura que cada separador pede (as mesmas das antigas /users e /roles). */
export const PERMISSAO_SEPARADOR: Record<Separador, string> = {
  utilizadores: "users.view",
  acessos: "users.view",
  roles: "roles.view",
  portal: "users.view",
};

/** 4/12: o separador Acessos (links de entrada, técnicos de fora) pede também quem pode criar utilizadores; a base volta a confirmar. */
export const PERMISSAO_EXTRA: Partial<Record<Separador, string>> = { acessos: "users.create" };

export function separadoresPermitidos(tem: (permissao: string) => boolean): Separador[] {
  return SEPARADORES.filter((s) => tem(PERMISSAO_SEPARADOR[s]) && (!PERMISSAO_EXTRA[s] || tem(PERMISSAO_EXTRA[s] as string)));
}

/** O separador a abrir: o pedido no URL se for permitido; senão o primeiro permitido; sem nenhum, null. */
export function resolverSeparador(pedido: string | null, permitidos: readonly Separador[]): Separador | null {
  const escolhido = permitidos.find((s) => s === pedido);
  return escolhido ?? permitidos[0] ?? null;
}
