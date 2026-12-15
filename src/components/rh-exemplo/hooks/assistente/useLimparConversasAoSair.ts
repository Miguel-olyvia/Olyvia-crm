/**
 * Ao sair da sessão (SIGNED_OUT) apagam-se as conversas do Assistente do RH guardadas no sessionStorage: quem entrar a
 * seguir no mesmo separador não as vê. Montado sempre (em `AssistenteRhMontagem`), não só nas páginas do RH, porque
 * sair da sessão pode acontecer em qualquer página.
 */
import { useEffect } from "react";
import { escutarFimDaSessao } from "@/lib/hr/assistenteRh/sessao";
import { apagarConversas } from "@/components/rh-exemplo/assistente/conversaSessao";

export function useLimparConversasAoSair(escutar: typeof escutarFimDaSessao = escutarFimDaSessao): void {
  useEffect(() => escutar(() => void apagarConversas()), [escutar]);
}
