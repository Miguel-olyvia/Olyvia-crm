// O aviso de que as ausências de uma pessoa mudaram: o wrapper `useAusenciasDaPessoa` dá-o quando uma escrita dessa instância
// acaba (pedir, cancelar, aprovar, ajustar… — o `saving` do hook real volta a `false`), e quem mostra uma cópia da mesma
// leitura (o saldo do cabeçalho da ficha 360°) relê. Só um aviso em memória: não lê nem escreve nada na base.
type Ouvinte = () => void;

const ouvintes = new Map<string, Set<Ouvinte>>();

/** Avisa quem ouve as ausências desta pessoa. */
export function avisarEscritaAusencias(pessoaId: string): void {
  ouvintes.get(pessoaId)?.forEach((ouvir) => ouvir());
}

/** Ouve as escritas nas ausências desta pessoa; devolve como deixar de ouvir. */
export function ouvirEscritasAusencias(pessoaId: string, ouvir: Ouvinte): () => void {
  const lista = ouvintes.get(pessoaId) ?? new Set<Ouvinte>();
  lista.add(ouvir);
  ouvintes.set(pessoaId, lista);
  return () => {
    lista.delete(ouvir);
    if (lista.size === 0) ouvintes.delete(pessoaId);
  };
}
