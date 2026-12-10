// 10/12 (desempenho): o «Modelo 3D» do produto traz o three.js e as peças do 3D. Era importado de forma estática pela criação de produto
// e pela ficha do produto, e entrava no arranque do Catálogo. Aqui pede-se só quando o ecrã que o mostra se desenha. Mesmo componente,
// mesmas props; enquanto o ficheiro chega fica o espaço vazio (o cartão está fechado até se pedir o 3D).
import { lazy, Suspense } from "react";
import type { Modelo3DProdutoProps } from "./Modelo3DProduto";

const importar = () => import("./Modelo3DProduto");
const Modelo3DProdutoL = lazy(() =>
  importar()
    .catch(() => new Promise<void>((r) => setTimeout(r, 700)).then(importar))
    .then((m) => ({ default: m.Modelo3DProduto })),
);

export function Modelo3DProduto(props: Modelo3DProdutoProps) {
  return <Suspense fallback={null}><Modelo3DProdutoL {...props} /></Suspense>;
}
