// O passo entre o contrato e o trabalho: o plano já vem feito pelo que está registado em cada edifício. Um toque cria as rotinas e as
// tarefas das próximas quatro semanas.
import { useMemo, useState } from "react";
import { Check, Sparkles } from "lucide-react";
import { useCriarPlano, usePlanoDoContrato, useRotinasDosEdificios } from "@/hooks/bms/usePlanoServicoBms";
import { useAgendaTecnicos, useTemTecnicoFixo } from "@/hooks/bms/useTecnicoFixoBms";
import type { Edificio, Servico } from "@/lib/bms/tipos";
import type { Contrato } from "@/lib/bms/tiposOperacao";
import { cn } from "@/lib/utils";
import { BotaoPrincipal, ChipServico, ErroLeitura, TOM } from "../pecas";
import { EscolherTecnico } from "./EscolherTecnico";
import { agruparPlano, proporPlano, type GrupoPlano } from "./planoServico";
import { descreverDuracao, hoje } from "./regrasContratos";
import { repartirPlano } from "./tecnicoRotina";

const FRASE: Record<Servico, (g: GrupoPlano) => string> = {
  limpeza: (g) => `Todos os dias úteis, às 7 h. ${descreverDuracao(g.rotinas[0]!.duracao_min)} por dia.`,
  manutencao: (g) => `${g.rotinas.length === 1 ? "1 equipamento" : `${g.rotinas.length} equipamentos`}, de 3 em 3 meses.`,
  concierge: (g) => `${g.rotinas.length === 1 ? "1 posto" : `${g.rotinas.length} postos`}, todos os dias úteis, a partir das 8 h.`,
};

const NOME: Record<Servico, string> = { limpeza: "limpeza", manutencao: "manutenção", concierge: "front desk" };

export function PlanoDeServico({ contrato, edificios }: { contrato: Contrato; edificios: readonly Edificio[] }) {
  const ids = edificios.map((e) => e.id), ativos = usePlanoDoContrato(ids), marcadas = useRotinasDosEdificios(ids), rotinas = marcadas.data, criar = useCriarPlano();
  const [fora, setFora] = useState<ReadonlySet<string>>(new Set()), [escolhas, setEscolhas] = useState<ReadonlyMap<string, string | null>>(new Map()), [agora] = useState(() => new Date());
  const fixo = useTemTecnicoFixo();
  const grupos = useMemo(() => (ativos.data && rotinas ? agruparPlano(proporPlano({ edificios, ativos: ativos.data, rotinas, hoje: contrato.data_inicio > hoje() ? contrato.data_inicio : hoje() })) : []), [ativos.data, edificios, rotinas, contrato.data_inicio]);
  const agenda = useAgendaTecnicos(fixo.tem && grupos.length > 0);
  // cada grupo leva logo a proposta; o que a equipa escolhe vale sempre, e os grupos de fora não ocupam ninguém
  const quem = useMemo(() => (agenda.agenda ? repartirPlano(grupos.filter((g) => !fora.has(g.chave)).map((g) => ({ ...g, contrato, edificio: edificios.find((e) => e.id === g.edificio_id) ?? null })), escolhas, agenda.agenda, agora) : null), [agenda.agenda, grupos, fora, contrato, edificios, escolhas, agora]);
  if (ativos.error || marcadas.error) return <ErroLeitura erro={ativos.error ?? marcadas.error} />;
  if (!rotinas || !grupos.length) return null;
  const vao = grupos.filter((g) => !fora.has(g.chave)).flatMap((g) => g.rotinas), nome = new Map(edificios.map((e) => [e.id, e.nome]));
  const semNinguem = quem ? grupos.filter((g) => !fora.has(g.chave) && !quem.get(g.chave)?.escolhido).length : 0;
  const criarPlano = () => criar.mutate({ contratoId: contrato.id, rotinas: vao, tecnicos: fixo.tem ? new Map(grupos.flatMap((g) => g.rotinas.map((r) => [r.chave, quem?.get(g.chave)?.escolhido?.tecnico.pessoa_id ?? null] as const))) : undefined });
  const trocar = (k: string) => setFora((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  return (
    <section aria-label="O plano de serviço" className="bms-entra space-y-4 rounded-[1.75rem] bg-secondary p-4 text-secondary-foreground sm:p-5">
      <div className="flex items-start gap-3">
        <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-full", TOM.aviso)}><Sparkles className="h-5 w-5" aria-hidden="true" /></span>
        <div><h4 className="text-lg font-bold">{rotinas.length ? "Há ativos ainda sem trabalho marcado" : "O plano já está pronto"}</h4><p className="text-sm">Foi feito pelo que está em cada edifício. Tira o que não for preciso{fixo.tem ? " e vê quem faz cada coisa: as tarefas entram logo na agenda dessa pessoa" : ""}.</p></div>
      </div>
      <ul className="space-y-2">
        {grupos.map((g) => {
          const sim = !fora.has(g.chave), q = quem?.get(g.chave);
          return (
            <li key={g.chave} className={cn("space-y-2 rounded-3xl bg-card p-2 text-card-foreground shadow-cartao", !sim && "opacity-60")}>
              <button type="button" role="checkbox" aria-checked={sim} onClick={() => trocar(g.chave)} className="bms-mola flex min-h-14 w-full items-center gap-3 rounded-2xl px-2 py-1 text-left">
                <span className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-full", sim ? "bg-primary text-primary-foreground" : "bg-muted")}>{sim ? <Check className="h-4 w-4" aria-hidden="true" /> : null}</span>
                <span className="min-w-0 flex-1"><span className="block break-words font-bold">{nome.get(g.edificio_id)}</span><span className="block text-sm text-muted-foreground">{FRASE[g.servico](g)}</span></span>
                <ChipServico servico={g.servico} curto />
              </button>
              {fixo.tem && sim ? (
                <EscolherTecnico rotulo={`Quem faz: ${NOME[g.servico]} em ${nome.get(g.edificio_id) ?? "este edifício"}`} valor={q?.escolhido?.tecnico.pessoa_id ?? null} lista={q?.lista ?? []} aLer={agenda.aLer} erro={agenda.erro}
                  aGravar={criar.isPending} vazio="Escolher quem faz" aoMudar={(t) => setEscolhas((m) => new Map(m).set(g.chave, t?.tecnico.pessoa_id ?? null))} />
              ) : null}
            </li>
          );
        })}
      </ul>
      {fixo.error ? <p role="alert" className="text-sm">Não foi possível ver se já se podem escolher técnicos. As tarefas ficam por atribuir.</p> : null}
      {agenda.erro ? <ErroLeitura erro={agenda.erro} /> : null}
      {agenda.erroAusencias ? <p role="alert" className="text-sm">Não foi possível ver as ausências. Nos dias em que alguém faltar, a tarefa fica por atribuir.</p> : null}
      {semNinguem && !agenda.aLer ? <p className="text-sm">{semNinguem === 1 ? "Há um trabalho sem técnico: essas tarefas ficam por atribuir." : `Há ${semNinguem} trabalhos sem técnico: essas tarefas ficam por atribuir.`}</p> : null}
      {/* espera-se pela agenda: sem ela o plano saía sem técnicos e ninguém dava por isso */}
      <BotaoPrincipal type="button" className="w-full" disabled={!vao.length || criar.isPending || agenda.aLer || !(fixo.lido || fixo.error)} onClick={criarPlano}>{criar.isPending ? "A marcar o trabalho…" : agenda.aLer ? "A ver quem está livre…" : agenda.erro ? "Começar sem técnicos" : "Começar com este plano"}</BotaoPrincipal>
    </section>
  );
}
