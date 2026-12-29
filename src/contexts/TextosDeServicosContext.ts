import { createContext, useContext } from "react";

/**
 * As empresas BMG prestam servicos (manutencao, limpeza, concierge): nao fazem obras. Quando e verdadeiro, `useTranslation`
 * troca os textos que falam de obra pelos de `translations/textosDeServicos`. Quem o diz e o Layout, pelo tipo de negocio da
 * empresa ativa; por omissao e falso, e a Mudelar (que faz obras) fica exatamente como estava.
 * Contexto a parte, sem mais dependencias, porque `useTranslation` e importado por quase tudo.
 */
export const TextosDeServicosContext = createContext(false);
export const useTextosDeServicos = (): boolean => useContext(TextosDeServicosContext);
