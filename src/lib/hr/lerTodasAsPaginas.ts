/**
 * Le TODAS as paginas de uma consulta ao PostgREST, que corta cada resposta nas 1000 linhas em silencio
 * (um `.limit(5000)` nao passa desse tecto). E o mesmo ciclo de `usePessoas`/`useRetribuicoesVigentesDaOrganizacao`,
 * num sitio so.
 *
 * REGRAS PARA QUEM CHAMA
 * ----------------------
 * - `pedirPagina(de, ate)` constroi a consulta DE NOVO em cada chamada (um builder do supabase-js so se usa uma vez)
 *   e acaba em `.range(de, ate)`.
 * - A ordem tem de ser ESTAVEL: terminar sempre numa chave unica (ex.: `.order("id")`). Sem isso as paginas podem
 *   repetir ou saltar linhas.
 *
 * A FORMA DE RETORNO E A DE UM PEDIDO SO
 * --------------------------------------
 * `{ data, error }`, como o `await` de uma consulta: com menos de 1000 linhas e exactamente o mesmo pedido de antes
 * (mais `order`/`range`). Uma falha em QUALQUER pagina devolve `{ data: null, error }` -- nunca uma lista parcial a
 * passar por completa. `limite` (opcional) mantem um tecto que ja existia (ex.: `.limit(20000)`): le-se ate ele e
 * nunca mais do que ele.
 */
export const PAGINA_POSTGREST = 1000;

export interface RespostaDePagina {
  data: unknown;
  error: unknown;
}

export async function lerTodasAsPaginas<T>(
  pedirPagina: (de: number, ate: number) => PromiseLike<RespostaDePagina>,
  limite?: number,
): Promise<{ data: T[] | null; error: unknown }> {
  const linhas: T[] = [];
  for (let inicio = 0; limite === undefined || inicio < limite; inicio += PAGINA_POSTGREST) {
    const fim = limite === undefined ? inicio + PAGINA_POSTGREST - 1 : Math.min(inicio + PAGINA_POSTGREST, limite) - 1;
    const { data, error } = await pedirPagina(inicio, fim);
    if (error) return { data: null, error };
    const pagina = (data ?? []) as T[];
    linhas.push(...pagina);
    if (pagina.length < fim - inicio + 1) break;
  }
  return { data: linhas, error: null };
}
