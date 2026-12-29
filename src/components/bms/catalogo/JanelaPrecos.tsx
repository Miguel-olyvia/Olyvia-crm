// Os preços da casa: quanto custa uma hora em cada serviço, quantos metros se limpam numa hora e a margem de partida. São os mesmos com que o
// orçamento de uma lead começa.
import { useState } from "react";
import { SERVICOS, euros } from "@/lib/bms/tipos";
import { useGravarModelos } from "@/hooks/bms/useOrcamentoBms";
import { cn } from "@/lib/utils";
import { JanelaForm } from "../contratos/JanelaForm";
import { TAXAS_DA_CASA } from "../gestao/mapaOrcamento";
import { ASPETO_SERVICO, TOM } from "../pecas";
import type { Precos } from "../percurso/orcamento/contas";
import { BarraMargem, Numero } from "../percurso/orcamento/pecasOrcamento";
import { erroPrecos, formPrecos } from "./regrasCatalogo";

export function JanelaPrecos({ precos, fechar }: { precos: Precos; fechar: () => void }) {
  const [f, setF] = useState(() => formPrecos(precos)), [erro, setErro] = useState<string | null>(null), gravar = useGravarModelos("Preços gravados. Os próximos orçamentos já começam por aqui");
  async function submeter() {
    const e = erroPrecos(f); setErro(e);
    if (e) return;
    try { await gravar.mutateAsync({ precos: { taxas: { limpeza: f.taxas.limpeza!, manutencao: f.taxas.manutencao!, concierge: f.taxas.concierge! }, ritmo: f.ritmo!, margem: f.margem } }); fechar(); } catch { /* o aviso do erro já apareceu */ }
  }
  return (
    <JanelaForm titulo="Acertar os preços" descricao="Os próximos orçamentos começam por estes valores." erro={erro} aGravar={gravar.isPending} aoSubmeter={submeter} fechar={fechar}>
      <section aria-label="Quanto custa uma hora" className="space-y-3">
        <h3 className="font-bold">Quanto vos custa uma hora, com encargos</h3>
        {SERVICOS.map((s) => {
          const { Icone, tom } = ASPETO_SERVICO[s.id], rotulo = `Uma hora de ${s.nome.toLowerCase()}`;
          return (
            <div key={s.id} className="flex items-center gap-3">
              <span aria-hidden="true" className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-full", TOM[tom])}><Icone className="h-5 w-5" /></span>
              <span className="min-w-0 flex-1 font-semibold">{s.nome}<span className="block text-sm font-normal text-muted-foreground">Método da casa: {euros(TAXAS_DA_CASA[s.id])}</span></span>
              <Numero rotulo={rotulo} sufixo="€" max={1000} valor={f.taxas[s.id]} aoMudar={(n) => setF((x) => ({ ...x, taxas: { ...x.taxas, [s.id]: n } }))} />
            </div>
          );
        })}
      </section>
      <label className="flex items-center justify-between gap-3 font-semibold"><span className="min-w-0">Numa hora limpam-se</span><Numero rotulo="Metros quadrados por hora" sufixo="m²" casas={0} min={1} max={10_000} valor={f.ritmo} aoMudar={(n) => setF((x) => ({ ...x, ritmo: n }))} /></label>
      <BarraMargem rotulo="Margem" valor={f.margem} aoMudar={(margem) => setF((x) => ({ ...x, margem }))} />
    </JanelaForm>
  );
}
