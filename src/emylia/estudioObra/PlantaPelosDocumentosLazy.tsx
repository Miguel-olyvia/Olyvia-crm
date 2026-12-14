// 14/12: «Gerar pelos documentos» só se carrega quando o 3D da obra o mostra (como a foto realista, render/FotoRealistaLazy.tsx). Mesmo
// componente, mesmas props; enquanto chega, nada. Uma falha de rede passageira tenta outra vez.
import { lazy, Suspense, type ComponentProps } from "react";
import type { PlantaPelosDocumentos as T } from "./PlantaPelosDocumentos";

const importar = () => import("./PlantaPelosDocumentos");
const L = lazy(() =>
  importar()
    .catch(() => new Promise<void>((r) => setTimeout(r, 700)).then(importar))
    .then((m) => ({ default: m.PlantaPelosDocumentos })),
);

export function PlantaPelosDocumentos(p: ComponentProps<typeof T>) {
  return <Suspense fallback={null}><L {...p} /></Suspense>;
}
