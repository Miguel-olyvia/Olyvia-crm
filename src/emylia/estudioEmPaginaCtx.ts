// 4/12/2026: o id do negócio cujos Estúdios a página abre no lugar dele (EstudioEmPagina.tsx). Ficheiro à parte para os Estúdios o
// lerem sem se importarem uns aos outros. null: cada cartão AbrirEstudio* abre o seu Estúdio por cima, como antes.
import { createContext, useContext } from "react";

export const EstudioEmPagina = createContext<number | null>(null);
export const useEstudioEmPagina = (id: number): boolean => useContext(EstudioEmPagina) === id;
