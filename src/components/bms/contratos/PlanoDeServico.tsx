// O passo entre o contrato e o trabalho: o plano já vem feito pelo que está registado em cada edifício. Um toque cria as rotinas e as
// tarefas das próximas quatro semanas.
import { useMemo, useState } from "react";
import { Check, Sparkles } from "lucide-react";
import { useCriarPlano, usePlanoDoContrato, useRotinasDosEdificios } from "@/hooks/bms/usePlanoServicoBms";
import type { Edificio, Servico } from "@/lib/bms/tipos";
import type { Contrato } from "@/lib/bms/tiposOperacao";
import { cn } from "@/lib/utils";
import { BotaoPrincipal, ChipServico, ErroLeitura, TOM } from "../pecas";
import { agruparPlano, proporPlano, type GrupoPlano } from "./planoServico";
import { descreverDuracao, hoje } from "./regrasContratos";

const FRASE: Record<Servico, (g: GrupoPlano) => string> = {
  limpeza: (g) => `Todos os dias úteis, às 7 h. ${descreverDuracao(g.rotinas[0]!.duracao_min)} por dia.`,
  manutencao: (g) => `${g.rotinas.length === 1 ? "1 equipamento" : `${g.rotinas.length} equipamentos`}, de 3 em 3 meses.`,
  concierge: (g) => `${g.rotinas.length === 1 ? "1 posto" : `${g.rotinas.length} postos`}, todos os dias úteis, a partir das 8 h.`,
};

export function PlanoDeServico({ contrato, edificios }: { contrato: Contrato; edificios: readonly Edificio[] }) {
  const ids = edificios.map((e) => e.id), ativos = usePlanoDoContrato(ids), marcadas = useRotinasDosEdificios(ids), rotinas = marcadas.data, criar = useCriarPlano();
  const [fora, setFora] = useState<ReadonlySet<string>>(new Set());
  const grupos = useMemo(() => (ativos.data && rotinas ? agruparPlano(proporPlano({ edificios, ativos: ativos.data, rotinas, hoje: contrato.data_inicio > hoje() ? contrato.data_inicio : hoje() })) : []), [ativos.data, edificios, rotinas, contrato.data_inicio]);
  if (ativos.error || marcadas.error) return <ErroLeitura erro={ativos.error ?? marcadas.error} />;
  if (!rotinas || !grupos.length) return null;
  const vao = grupos.filter((g) => !fora.has(g.chave)).flatMap((g) => g.rotinas), nome = new Map(edificios.map((e) => [e.id, e.nome]));
  const trocar = (k: string) => setFora((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  return (
    <section aria-label="O plano de serviço" className="bms-entra space-y-4 rounded-[1.75rem] bg-secondary p-4 text-secondary-foreground sm:p-5">
      <div className="flex items-start gap-3">
        <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-full", TOM.aviso)}><Sparkles className="h-5 w-5" aria-hidden="true" /></span>
        <div><h4 className="text-lg font-bold">{rotinas.length ? "Há ativos ainda sem trabalho marcado" : "O plano já está pronto"}</h4><p className="text-sm">Foi feito pelo que está em cada edifício. Tira o que não for preciso.</p></div>
      </div>
      <ul className="space-y-2">
        {grupos.map((g) => {
          const sim = !fora.has(g.chave);
          return (
            <li key={g.chave}>
              <button type="button" role="checkbox" aria-checked={sim} onClick={() => trocar(g.chave)} className={cn("bms-mola flex min-h-14 w-full items-center gap-3 rounded-3xl bg-card px-4 py-3 text-left text-card-foreground shadow-cartao", !sim && "opacity-60")}>
                <span className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-full", sim ? "bg-primary text-primary-foreground" : "bg-muted")}>{sim ? <Check className="h-4 w-4" aria-hidden="true" /> : null}</span>
                <span className="min-w-0 flex-1"><span className="block break-words font-bold">{nome.get(g.edificio_id)}</span><span className="block text-sm text-muted-foreground">{FRASE[g.servico](g)}</span></span>
                <ChipServico servico={g.servico} curto />
              </button>
            </li>
          );
        })}
      </ul>
      <BotaoPrincipal type="button" className="w-full" disabled={!vao.length || criar.isPending} onClick={() => criar.mutate({ contratoId: contrato.id, rotinas: vao })}>{criar.isPending ? "A marcar o trabalho…" : "Começar com este plano"}</BotaoPrincipal>
    </section>
  );
}
