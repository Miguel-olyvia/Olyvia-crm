/** Quantos clientes se mostram de cada vez: com centenas, a lista toda de uma vez deixa o telemóvel lento. */
export const MOSTRA = 48;
const simples = (t: string): string => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
/** Todas as palavras que se escreveram aparecem nalgum dos campos, sem ligar a acentos nem a maiúsculas. */
export function casaCom(pesquisa: string, campos: readonly (string | null | undefined)[]): boolean {
  const onde = simples(campos.filter(Boolean).join(" "));
  return simples(pesquisa).split(/\s+/).filter(Boolean).every((p) => onde.includes(p));
}
