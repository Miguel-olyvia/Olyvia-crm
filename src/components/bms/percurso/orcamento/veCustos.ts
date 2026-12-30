// Quem vê custos e margens: só a gerência. Fora da janela do orçamento não se esconde nada, porque cada ecrã já tem a sua permissão.
import { createContext, useContext } from "react";

export const VeCustos = createContext(true);
export const useVeCustos = (): boolean => useContext(VeCustos);
