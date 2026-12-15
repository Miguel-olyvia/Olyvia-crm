/** A vista da página «Organização» e o parâmetro do endereço que a guarda (`?ver=organograma`); sem ele, a Lista. */
export type VistaOrganizacao = "lista" | "organograma";

export const PARAM_VER = "ver";

export const vistaDoParametro = (valor: string | null): VistaOrganizacao => (valor === "organograma" ? "organograma" : "lista");
