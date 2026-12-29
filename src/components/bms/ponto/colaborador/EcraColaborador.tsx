// O ecrã inteiro de um colaborador: o nome, o botão do ponto, a carteira dos prémios (29/12) e «Sair».
import { useState } from "react";
import { Clock, LogOut, Wallet } from "lucide-react";
import { useLocation } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useCompany } from "@/contexts/CompanyContext";
import { useAgora } from "@/hooks/bms/usePulseBms";
import { useMeuPonto } from "@/hooks/bms/usePontoBms";
import { useMeusPremios } from "@/hooks/bms/usePremiosBms";
import { useOrgContexto } from "@/hooks/useOrgContexto";
import { useTemaEmpresa } from "@/hooks/useTemaEmpresa";
import { BotaoLigeiro, BotaoPrincipal, Carregando, ErroLeitura, Vazio } from "../../pecas";
import { cn } from "@/lib/utils";
import { Carteira } from "../../premios/Carteira";
import { BotaoPonto } from "../BotaoPonto";
import { horaCerta } from "../regrasPonto";

export default function EcraColaborador() {
  const { companies, activeCompany, setActiveCompany } = useCompany(), [aSair, setASair] = useState(false);
  useTemaEmpresa(useOrgContexto(activeCompany?.id));
  const premios = useMeusPremios(), [ver, setVer] = useState<"ponto" | "carteira">(useLocation().pathname === "/bmg/premios" ? "carteira" : "ponto"), carteira = ver === "carteira" && !!premios.data;
  const relogio = useAgora(10_000), meu = useMeuPonto(), agora = horaCerta(relogio, meu.data?.agora, meu.dataUpdatedAt, meu.data?.picagens), pessoa = meu.data?.pessoa;
  const sair = async () => { setASair(true); await supabase.auth.signOut({ scope: "local" }).catch(() => undefined); window.location.assign("/auth"); };
  return (
    <div className="bms-pagina flex min-h-[100dvh] flex-col bg-background px-4 text-foreground">
      <header className="mx-auto flex w-full max-w-3xl items-center justify-between gap-3 py-4">
        <div className="min-w-0">
          <p className="truncate text-lg font-bold">{pessoa ? `Olá, ${pessoa.nome.trim().split(/\s+/)[0]}` : "Ponto"}</p>
          <p className="truncate text-sm text-muted-foreground">{pessoa?.empresa_nome ?? activeCompany?.name}</p>
        </div>
        <BotaoLigeiro type="button" disabled={aSair} onClick={() => void sair()}><LogOut className="h-4 w-4" aria-hidden="true" />Sair</BotaoLigeiro>
      </header>
      {carteira ? <main className="mx-auto w-full max-w-3xl flex-1 pb-32 pt-2"><Carteira dados={premios.data!} /></main> : null}
      <main hidden={carteira} className={cn("flex-1 flex-col items-center justify-center gap-6 pt-4", carteira ? "hidden" : "flex", premios.data ? "pb-32" : "pb-12")}>
        {pessoa && meu.data ? <BotaoPonto dados={meu.data} agora={agora} />
          : meu.isLoading || !activeCompany ? <Carregando />
            : meu.error ? <div className="w-full max-w-md space-y-4 text-center"><ErroLeitura erro={meu.error} /><BotaoPrincipal type="button" onClick={() => void meu.refetch()}>Tentar outra vez</BotaoPrincipal></div>
              : <Vazio titulo="O teu ponto ainda não está ligado" texto="Pede à empresa um link novo para marcares o ponto." />}
        {companies.length > 1 ? (
          // quem trabalha em mais do que uma empresa da casa não pode ficar preso neste ecrã
          <div className="flex flex-wrap justify-center gap-2">{companies.filter((c) => c.id !== activeCompany?.id).map((c) => <BotaoLigeiro key={c.id} type="button" onClick={() => setActiveCompany(c)}>Ir para {c.name}</BotaoLigeiro>)}</div>
        ) : null}
      </main>
      {premios.data ? (
        <nav aria-label="Ecrãs" className="fixed inset-x-0 bottom-0 z-20 flex justify-center p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <div className="flex w-full max-w-sm gap-1 rounded-full bg-card p-1.5 shadow-lg">
            {([["ponto", "Ponto", Clock], ["carteira", "Carteira", Wallet]] as const).map(([id, nome, Icone]) => (
              <button key={id} type="button" aria-current={ver === id ? "page" : undefined} onClick={() => { setVer(id); window.scrollTo(0, 0); }} className={cn("bms-mola flex min-h-14 flex-1 items-center justify-center gap-2 rounded-full text-base font-bold transition-colors", ver === id ? "bg-primary text-primary-foreground" : "text-muted-foreground")}><Icone className="h-5 w-5" aria-hidden="true" />{nome}</button>
            ))}
          </div>
        </nav>
      ) : null}
    </div>
  );
}
