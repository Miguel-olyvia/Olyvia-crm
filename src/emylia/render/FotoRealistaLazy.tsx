// 10/12 (desempenho): a foto realista (FotoRealista → cenaRender → three.js) só se pede quando a janela do 3D dos documentos da obra a
// mostra. Estava no arranque dos Negócios (TudoDoNegocio → DocumentosObra). Mesmo componente, mesmas props; enquanto chega, nada
// (é um botão ao lado dos outros). Uma falha de rede passageira tenta outra vez.
import { lazy, Suspense, type ComponentProps } from "react";
import type { FotoRealista as TFotoRealista } from "./FotoRealista";

const importar = () => import("./FotoRealista");
const FotoRealistaL = lazy(() =>
  importar()
    .catch(() => new Promise<void>((r) => setTimeout(r, 700)).then(importar))
    .then((m) => ({ default: m.FotoRealista })),
);

export function FotoRealista(p: ComponentProps<typeof TFotoRealista>) {
  return <Suspense fallback={null}><FotoRealistaL {...p} /></Suspense>;
}
