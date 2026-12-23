// 22/12/2026: as páginas da BMG que se abrem sem conta (contacto, proposta e portal do cliente). Os botões que flutuam por cima da app
// (a Olyvia por voz, o assistente de RH) são da equipa: um visitante não os pode ver.
import type { ReactNode } from "react";
import { useLocation } from "react-router-dom";

const PUBLICAS = /^\/bmg\/(contacto|proposta|meu)\/?$/i;

export function ForaDasPaginasPublicas({ children }: { children: ReactNode }) {
  return PUBLICAS.test(useLocation().pathname) ? null : <>{children}</>;
}
