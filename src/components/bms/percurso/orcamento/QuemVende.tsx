// Quem trouxe o negócio: obrigatório antes de a proposta da portaria seguir. Depois só a gerência muda. Quem fecha é quem a envia, e fica na base.
import { mensagemErro } from "@/hooks/bms/useBms";
import type { Trouxe } from "../../premios/regrasTrouxe";
import { EscolherQuem } from "../../premios/EscolherQuem";
import { CARTAO, Tique } from "../../pecas";
import { cn } from "@/lib/utils";

export interface Vende { trouxe: string | null; ninguem: boolean }
export function QuemVende({ pessoas, valor, nomes, preso, erro, mudar }: { pessoas: Trouxe["pessoas"]; valor: Vende; nomes: { trouxe?: string }; /** A proposta já seguiu e quem está a ver não é da gerência. */ preso: boolean; erro: unknown; mudar: (v: Partial<Vende>) => void }) {
  const porque = "A proposta já seguiu. Só a gerência muda.";
  return (
    <section id="quem-vende" aria-label="Quem vende" className={cn(CARTAO, "space-y-5 p-5 sm:p-6")}>
      <div><h3 className="text-xl font-bold leading-tight">Quem trouxe este negócio?</h3><p className="text-sm text-muted-foreground">Fica escrito antes de seguir. O cliente não vê.</p></div>
      <div className="space-y-3 sm:max-w-md">
        {valor.ninguem ? null : <EscolherQuem rotulo="Quem trouxe" obrigatorio pessoas={pessoas} valor={valor.trouxe} nomeGravado={nomes.trouxe} preso={preso && valor.trouxe ? porque : undefined} aoMudar={(trouxe) => mudar({ trouxe })} />}
        {valor.trouxe ? null : <Tique titulo="Ninguém da equipa" ligado={valor.ninguem} aoMudar={(ninguem) => mudar({ ninguem })} ajuda="O cliente chegou sozinho." />}
      </div>
      {erro ? <p role="alert" className="text-sm font-semibold text-destructive">{mensagemErro(erro)}</p> : null}
    </section>
  );
}
