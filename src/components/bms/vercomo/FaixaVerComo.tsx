// A faixa que diz por quem se está a ver a plataforma, com a saída sempre à mão. Fica por cima de todos os ecrãs (Layout.tsx).
import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { Eye, X } from "lucide-react";
import { useCompany } from "@/contexts/CompanyContext";
import { limparAoMudarDeSessao } from "@/emylia/real/sessaoCaches";
import { deixarDeVerComo, useVistaDeOutro } from "@/lib/verComo";

// quem sai da conta, ou entra com outra no mesmo separador, não herda a vista
limparAoMudarDeSessao(deixarDeVerComo);

export function FaixaVerComo() {
  const v = useVistaDeOutro(), { activeCompany, companies, setActiveCompany } = useCompany(), navegar = useNavigate();
  // Mudar de empresa acaba a vista: as permissões lidas eram as da outra. Só conta depois de a empresa dela ter mesmo aberto.
  const abriu = useRef<unknown>(null);
  useEffect(() => {
    if (!v) { abriu.current = null; return; }
    if (activeCompany?.id === v.empresaId) abriu.current = v;
    else if (abriu.current === v) deixarDeVerComo();
  }, [v, activeCompany?.id]);

  if (!v) return null;
  const sair = () => {
    const antes = companies.find((c) => c.id === v.antes);
    deixarDeVerComo();
    if (antes && antes.id !== activeCompany?.id) setActiveCompany(antes);
    navegar("/bmg/ver-como");
  };
  return (
    // à direita fica o botão do chat; no computador, à esquerda fica o menu
    <div role="status" className="fixed bottom-3 left-3 right-20 z-40 flex items-center gap-3 rounded-[1.75rem] bg-foreground py-2 pl-4 pr-2 text-background shadow-lg sm:right-auto sm:w-[30rem] sm:max-w-[calc(100vw-7rem)] md:left-[17rem]">
      {/* o fim da página não fica tapado */}
      <style>{"main{padding-bottom:5.5rem}"}</style>
      <Eye className="hidden h-5 w-5 shrink-0 sm:block" aria-hidden="true" />
      <p className="min-w-0 flex-1 text-sm leading-snug">
        <span className="line-clamp-2 font-semibold sm:line-clamp-1">A ver como {v.nome}{v.papel ? ` · ${v.papel}` : ""}</span>
        <span className="block opacity-80">Dados da tua conta.<span className="hidden sm:inline"> Sai para voltares a gravar.</span></span>
      </p>
      <button type="button" onClick={sair} className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full bg-background px-4 text-sm font-semibold text-foreground"><X className="h-4 w-4" aria-hidden="true" />Sair</button>
    </div>
  );
}
