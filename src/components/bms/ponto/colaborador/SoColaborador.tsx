// 28/12/2026: a conta que só marca o ponto. Em qualquer endereço da app vê o botão, e mais nada: nem menu, nem conversa, nem voz.
// Não passa pelo Layout de propósito: assim também não é posta fora ao fim de 30 minutos parada (é o telemóvel de cada um).
import { lazy, Suspense, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import { useSoPonto } from "./papel";

const EcraColaborador = lazy(() => import("./EcraColaborador"));
/** A entrada na conta e as páginas que qualquer pessoa abre. */
const LIVRES = /^\/(auth|reset-password|bmg\/(entrar|contacto|proposta|meu|parceiro))?\/?$/i;

export function SoColaborador({ children }: { children: ReactNode }) {
  const so = useSoPonto(), { pathname } = useLocation();
  if (!so || LIVRES.test(pathname)) return <>{children}</>;
  return <Suspense fallback={<div className="min-h-[100dvh] bg-background" role="status" aria-label="A abrir o ponto" />}><EcraColaborador /></Suspense>;
}
