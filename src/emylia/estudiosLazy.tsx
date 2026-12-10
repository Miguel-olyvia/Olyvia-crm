// 10/12 (desempenho: «a Olyvia está muito pesada»). Os Estúdios (obra, plano, medidas) e o 3D trazem o three.js e o motor do plano:
// eram importados de forma estática pela página do negócio, pelas Operações e pelas Pessoas, e entravam no arranque de /negocios
// (10 MB de JS antes de se ver a lista). Aqui pedem-se só quando se abrem. O comportamento é o mesmo: os mesmos componentes, com as
// mesmas props; enquanto o ficheiro chega aparece «A abrir…».
// Uma falha de rede passageira tenta outra vez; a falha de um deploy pelo meio (ficheiro antigo já fora do servidor) chega ao
// ErrorBoundary da aplicação, que recarrega a página uma vez (o Estúdio aberto está no endereço, por isso volta ao mesmo sítio).
import { lazy, Suspense, type ComponentProps } from "react";
import type { EstudioObra as TEstudioObra, AbrirEstudioObra as TAbrirEstudioObra } from "./estudioObra/EstudioObra";
import type { EstudioPlano as TEstudioPlano } from "./estudioPlano/EstudioPlano";
import type { EstudioMedidas as TEstudioMedidas } from "./estudioPlano/EstudioMedidas";
import type { PortalCliente as TPortalCliente } from "./PortalCliente";

/** Um import que tenta mais uma vez, 700 ms depois, se falhar. */
function comTentativa<T>(importar: () => Promise<T>): () => Promise<T> {
  return () => importar().catch(() => new Promise<void>((r) => setTimeout(r, 700)).then(importar));
}

const moduloObra = comTentativa(() => import("./estudioObra/EstudioObra"));
const moduloPlano = comTentativa(() => import("./estudioPlano/EstudioPlano"));
const moduloMedidas = comTentativa(() => import("./estudioPlano/EstudioMedidas"));

const EstudioObraL = lazy(() => moduloObra().then((m) => ({ default: m.EstudioObra })));
const AbrirEstudioObraL = lazy(() => moduloObra().then((m) => ({ default: m.AbrirEstudioObra })));
const EstudioPlanoL = lazy(() => moduloPlano().then((m) => ({ default: m.EstudioPlano })));
const EstudioMedidasL = lazy(() => moduloMedidas().then((m) => ({ default: m.EstudioMedidas })));

/** O aviso enquanto o Estúdio chega (normalmente uma fração de segundo). */
export function AAbrir() {
  return (
    <div role="status" aria-live="polite" className="flex min-h-[40vh] items-center justify-center text-sm text-muted-foreground">
      A abrir…
    </div>
  );
}

export function EstudioObra(p: ComponentProps<typeof TEstudioObra>) {
  return <Suspense fallback={<AAbrir />}><EstudioObraL {...p} /></Suspense>;
}
export function EstudioPlano(p: ComponentProps<typeof TEstudioPlano>) {
  return <Suspense fallback={<AAbrir />}><EstudioPlanoL {...p} /></Suspense>;
}
export function EstudioMedidas(p: ComponentProps<typeof TEstudioMedidas>) {
  return <Suspense fallback={<AAbrir />}><EstudioMedidasL {...p} /></Suspense>;
}
/** O cartão «Estúdio da obra» do passo Obra: sem aviso enquanto chega (o resto do passo já está desenhado). */
export function AbrirEstudioObra(p: ComponentProps<typeof TAbrirEstudioObra>) {
  return <Suspense fallback={null}><AbrirEstudioObraL {...p} /></Suspense>;
}

// O mesmo para a pré-visualização do portal do cliente (PortalCliente → os dicionários das línguas do portal), que só se abre no botão
// «Ver como o cliente» e trazia os dicionários para o arranque dos Negócios. (A foto realista está em render/FotoRealistaLazy.tsx: o
// Estúdio da obra importa-a, e daqui ficava um ciclo.)
const moduloPortal = comTentativa(() => import("./PortalCliente"));
const PortalClienteL = lazy(() => moduloPortal().then((m) => ({ default: m.PortalCliente })));

export function PortalCliente(p: ComponentProps<typeof TPortalCliente>) {
  return <Suspense fallback={<AAbrir />}><PortalClienteL {...p} /></Suspense>;
}
