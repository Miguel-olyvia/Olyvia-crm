/**
 * Um ficheiro e um PDF? Pelo tipo do ficheiro (ou, sem tipo, pela extensao). Vive aqui e nao em `@/lib/hr/lerContratoPdf`
 * (que tem a mesma regra para recusar antes de enviar) porque o `semBase.test.ts` so deixa os wrappers de `hooks/`
 * importar de `@/lib/hr` -- o dialogo de anexar nao e um wrapper.
 */
export function ficheiroEPdf(ficheiro: Pick<File, "type" | "name">): boolean {
  return ficheiro.type === "application/pdf" || (ficheiro.type === "" && /\.pdf$/i.test(ficheiro.name));
}
