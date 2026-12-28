// O ecrã inteiro de um colaborador: o nome, o botão do ponto e «Sair».
import { useState } from "react";
import { LogOut } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useCompany } from "@/contexts/CompanyContext";
import { useAgora } from "@/hooks/bms/usePulseBms";
import { useMeuPonto } from "@/hooks/bms/usePontoBms";
import { useOrgContexto } from "@/hooks/useOrgContexto";
import { useTemaEmpresa } from "@/hooks/useTemaEmpresa";
import { BotaoLigeiro, BotaoPrincipal, Carregando, ErroLeitura, Vazio } from "../../pecas";
import { BotaoPonto } from "../BotaoPonto";
import { horaCerta } from "../regrasPonto";

export default function EcraColaborador() {
  const { companies, activeCompany, setActiveCompany } = useCompany(), [aSair, setASair] = useState(false);
  useTemaEmpresa(useOrgContexto(activeCompany?.id));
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
      <main className="flex flex-1 flex-col items-center justify-center gap-6 pb-12 pt-4">
        {pessoa && meu.data ? <BotaoPonto dados={meu.data} agora={agora} />
          : meu.isLoading || !activeCompany ? <Carregando />
            : meu.error ? <div className="w-full max-w-md space-y-4 text-center"><ErroLeitura erro={meu.error} /><BotaoPrincipal type="button" onClick={() => void meu.refetch()}>Tentar outra vez</BotaoPrincipal></div>
              : <Vazio titulo="O teu ponto ainda não está ligado" texto="Pede à empresa um link novo para marcares o ponto." />}
        {companies.length > 1 ? (
          // quem trabalha em mais do que uma empresa da casa não pode ficar preso neste ecrã
          <div className="flex flex-wrap justify-center gap-2">{companies.filter((c) => c.id !== activeCompany?.id).map((c) => <BotaoLigeiro key={c.id} type="button" onClick={() => setActiveCompany(c)}>Ir para {c.name}</BotaoLigeiro>)}</div>
        ) : null}
      </main>
    </div>
  );
}
