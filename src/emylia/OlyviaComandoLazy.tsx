// 11/12 (desempenho): o botão da voz carrega-se à parte (10/12), mas uma falha a trazê-lo não pode derrubar a página.
// Visto no testarh: com um deploy a meio, o ficheiro do botão deu 404 durante uns segundos e o ErrorBoundary da aplicação mostrou
// «Algo correu mal» em vez do Estúdio da obra. Agora: tenta outra vez (700 ms e 3 s depois); se mesmo assim falhar, a página fica
// como está, só sem o botão da voz (volta no próximo carregamento).
import { Component, lazy, Suspense, type ReactNode } from "react";

const esperar = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const importar = () => import("./OlyviaComando");
const ComandoL = lazy(() =>
  importar()
    .catch(() => esperar(700).then(importar))
    .catch(() => esperar(3000).then(importar))
    .then((m) => ({ default: m.OlyviaComando })),
);

class SemBotaoSeFalhar extends Component<{ children: ReactNode }, { falhou: boolean }> {
  state = { falhou: false };
  static getDerivedStateFromError() {
    return { falhou: true };
  }
  componentDidCatch(erro: unknown) {
    console.warn("[OlyviaComando] o botão da voz não carregou; a página continua sem ele.", erro);
  }
  render() {
    return this.state.falhou ? null : this.props.children;
  }
}

export function OlyviaComandoLazy() {
  return (
    <SemBotaoSeFalhar>
      <Suspense fallback={null}>
        <ComandoL />
      </Suspense>
    </SemBotaoSeFalhar>
  );
}
