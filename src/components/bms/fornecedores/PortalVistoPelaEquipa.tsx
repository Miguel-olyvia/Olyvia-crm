// O portal de um fornecedor visto pela equipa (23/12/2026, migração 20270170900000): o mesmo ecrã que ele abre, só para ver. Não conta como
// visita dele e não grava nada. A memória é própria, para não se misturar com a dos ecrãs da equipa.
import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { useVistaDoFornecedor } from "@/hooks/bms/useVerComoBms";
import { Carregando, ErroLeitura, Vazio } from "../pecas";
import { PortalFornecedor, type ChamarParceiro } from "./PortalFornecedor";
import type { Fornecedor } from "./regrasFornecedores";

export function PortalVistoPelaEquipa({ f, voltar, doOverview }: { f: Fornecedor; voltar: () => void; doOverview?: boolean }) {
  const q = useVistaDoFornecedor(f.id), [qc] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false } } }));
  const chamar: ChamarParceiro = async (nome) => {
    if (nome === "bmg_beta_parceiro_agir") throw Object.assign(new Error(`BMS802: estás só a ver o portal de ${f.nome}. Nada fica gravado.`), { code: "23514" });
    const r = await q.refetch({ throwOnError: true });
    if (!r.data || r.data === "semSql") throw new Error("O portal deixou de responder.");
    return r.data;
  };
  return (
    <div className="space-y-5">
      <div role="note" className="flex flex-col gap-1 rounded-3xl bg-secondary px-5 py-3 text-secondary-foreground sm:flex-row sm:items-center sm:justify-between sm:gap-4">
        <p className="text-sm font-medium">É assim que {f.nome} vê o portal. Aqui nada fica gravado.</p>
        <button type="button" onClick={voltar} className="inline-flex min-h-11 shrink-0 items-center gap-1.5 text-sm font-semibold text-primary"><ArrowLeft className="h-4 w-4" aria-hidden="true" />{doOverview ? "Voltar ao Overview" : "Voltar ao fornecedor"}</button>
      </div>
      {q.isLoading ? <Carregando /> : !q.data ? <ErroLeitura erro={q.error} /> : q.data === "semSql" ? <Vazio titulo="Falta ligar o «Ver como»" texto="Esta base ainda não o tem. Falta correr o «BMG 15»." />
        : <QueryClientProvider client={qc}><div className="mx-auto max-w-4xl"><PortalFornecedor inicial={q.data} chamar={chamar} /></div></QueryClientProvider>}
    </div>
  );
}
