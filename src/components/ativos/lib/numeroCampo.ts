/**
 * «1.234,50», «1234,50», «1 234,50» ou «1234.5» -> número; vazio -> `null`; ilegível -> `NaN`. O ponto só é separador de milhares
 * quando vem em grupos de três algarismos («1.234», «1.234.567,89»); «0.125» e «1234.5» são decimais. Vive à parte (e `validarAtivo.ts`
 * reexporta-o) para `requisicao.ts` o usar sem criar um ciclo de imports com `tipos.ts`.
 */
export function numeroDoCampo(texto: string): number | null {
  const semEspacos = texto.replace(/\p{Zs}/gu, "").trim();
  if (semEspacos === "") return null;
  const comMilhares = /^[1-9]\d{0,2}(\.\d{3})+(,\d+)?$/.test(semEspacos);
  const limpo = comMilhares ? semEspacos.replace(/\./g, "").replace(",", ".") : semEspacos.replace(",", ".");
  return /^-?\d+(\.\d+)?$/.test(limpo) ? Number(limpo) : Number.NaN;
}
