// 22/12/2026: as páginas da BMG que se abrem sem conta (contacto, proposta, portal do cliente e do fornecedor, o link do ponto). Os botões que flutuam por cima da app
// (a Olyvia por voz, o assistente de RH) são da equipa: um visitante não os pode ver.
import type { ReactNode } from "react";
import { useLocation } from "react-router-dom";

const PUBLICAS = /^\/bmg\/(contacto|proposta|meu|parceiro|entrar)\/?$/i;

export function ForaDasPaginasPublicas({ children }: { children: ReactNode }) {
  return PUBLICAS.test(useLocation().pathname) ? null : <>{children}</>;
}
