// 10/12 (desempenho): no build as traduções vêm partidas por língua (vite-plugins/traducoesPorLingua.ts). Aqui carrega-se cada língua
// uma vez, para dentro da mesma `tabelaFundida` que o `useTranslation`, o `friendlyError` e os outros já leem. Em dev e nos testes a
// tabela já vem cheia e nada disto espera.
import { useEffect, useSyncExternalStore } from "react";
import { tabelaFundida } from "./tabelaFundida";
import { carregadores } from "./linguasSeparadas";

const aCarregar = new Map<string, Promise<void>>();
const ouvintes = new Set<() => void>();
let versao = 0;

/** A língua já está na tabela (ou não há o que carregar: dev, testes, língua desconhecida). */
export function linguaPronta(lingua: string): boolean {
  return !!tabelaFundida[lingua] || !carregadores[lingua];
}

/** Carrega a língua para a tabela (uma vez; pedidos ao mesmo tempo partilham o mesmo). Com erro, rejeita e deixa tentar outra vez. */
export function carregarLingua(lingua: string): Promise<void> {
  if (linguaPronta(lingua)) return Promise.resolve();
  let p = aCarregar.get(lingua);
  if (!p) {
    p = carregadores[lingua]!().then((m) => {
      tabelaFundida[lingua] = m.default;
      versao++;
      ouvintes.forEach((f) => f());
    });
    p.catch(() => aCarregar.delete(lingua));
    aCarregar.set(lingua, p);
  }
  return p;
}

function subscrever(f: () => void) { ouvintes.add(f); return () => { ouvintes.delete(f); }; }
const lerVersao = () => versao;

/** Para os componentes: carrega a língua se faltar e volta a desenhar quando chegar. Devolve a versão (muda a cada língua carregada). */
export function useLinguaCarregada(lingua: string | undefined): number {
  const v = useSyncExternalStore(subscrever, lerVersao, lerVersao);
  useEffect(() => {
    if (!lingua || linguaPronta(lingua)) return;
    carregarLingua(lingua).catch((e) => console.warn(`Não foi possível carregar os textos em «${lingua}»; fica o inglês.`, e));
  }, [lingua]);
  return v;
}
