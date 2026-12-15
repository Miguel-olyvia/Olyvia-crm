/**
 * Onde o Assistente do RH se monta: em `App.tsx`, ao lado do botão da Olyvia, fora do `Layout` (que não se toca aqui).
 *
 * Decide pela rota (só as páginas de GESTÃO do RH, `ehPaginaDeGestaoRh`) ANTES de carregar o código do assistente: nas
 * outras páginas da app, em «A minha área» e no portal público não se carrega nada. As permissões (pelo menos uma de
 * `PERMISSOES_RH`) são vistas no componente ligado (`hooks/assistente/AssistenteRhReal`).
 *
 * Carrega-se à parte (como `OlyviaComandoLazy`): uma falha a trazer o ficheiro deixa a página sem o botão, nunca a derruba.
 */
import { Component, lazy, Suspense, type ComponentType, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { useLimparConversasAoSair } from "@/components/rh-exemplo/hooks/assistente/useLimparConversasAoSair";
import { ehPaginaDeGestaoRh } from "./rotas";

const esperar = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const importar = () => import("@/components/rh-exemplo/hooks/assistente/AssistenteRhReal");
const AssistenteL = lazy(() =>
  importar()
    .catch(() => esperar(700).then(importar))
    .catch(() => esperar(3000).then(importar)),
);

class SemBotaoSeFalhar extends Component<{ children: ReactNode }, { falhou: boolean }> {
  state = { falhou: false };
  static getDerivedStateFromError() {
    return { falhou: true };
  }
  componentDidCatch(erro: unknown) {
    console.warn("[AssistenteRh] o assistente não carregou; a página continua sem ele.", erro);
  }
  render() {
    return this.state.falhou ? null : this.props.children;
  }
}

/** `Componente` só para os testes (outro assistente no lugar do real). */
export function AssistenteRhMontagem({ Componente = AssistenteL }: { Componente?: ComponentType } = {}) {
  const { pathname } = useLocation();
  // Em qualquer página: sair da sessão apaga as conversas guardadas.
  useLimparConversasAoSair();
  if (!ehPaginaDeGestaoRh(pathname)) return null;
  return (
    <SemBotaoSeFalhar>
      <Suspense fallback={null}>
        <Componente />
      </Suspense>
    </SemBotaoSeFalhar>
  );
}
