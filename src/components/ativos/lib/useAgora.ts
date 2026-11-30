/** O «agora» em milissegundos, atualizado a cada minuto: quem mostra «atrasada» muda sozinho sem recarregar a página. */
import { useEffect, useState } from "react";

const MINUTO_MS = 60_000;

export function useAgora(): number {
  const [agora, setAgora] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setAgora(Date.now()), MINUTO_MS);
    return () => clearInterval(id);
  }, []);
  return agora;
}
