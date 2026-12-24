// O passo entre o contrato e o trabalho: o plano já vem feito pelo que está registado em cada edifício. Um toque cria as rotinas e as
// tarefas das próximas quatro semanas.
import { useCallback, useMemo, useState } from "react";
import { Check, Sparkles } from "lucide-react";
import { useCriarPlano, useEdificioDoNegocio, usePlanoDoContrato, useRotinasDosEdificios } from "@/hooks/bms/usePlanoServicoBms";
import { useAgendaTecnicos, useTemTecnicoFixo } from "@/hooks/bms/useTecnicoFixoBms";
import type { Edificio, Servico } from "@/lib/bms/tipos";
import type { Contrato } from "@/lib/bms/tiposOperacao";
import { cn } from "@/lib/utils";
import { BotaoPrincipal, ChipServico, ErroLeitura, TOM } from "../pecas";
import { EscolherTecnico } from "./EscolherTecnico";
import type { LinhaProposta } from "../percurso/regrasPercurso";
import { fraseDoGrupo, gruposDoContrato, proporPlano, type GrupoPlano, rotinasDoContrato } from "./planoServico";
import { hoje } from "./regrasContratos";
import { repartirPlano } from "./tecnicoRotina";

const NOME: Record<Servico, string> = { limpeza: "limpeza", manutencao: "manutenção", concierge: "front desk" };

export function PlanoDeServico({ contrato, edificios }: { contrato: Contrato; edificios: readonly Edificio[] }) {
  const ids = edificios.map((e) => e.id), ativos = usePlanoDoContrato(ids), marcadas = useRotinasDosEdificios(ids), rotinas = marcadas.data, criar = useCriarPlano();
  // o que a equipa mudou à mão; sem isso vai o que está no contrato e fica de fora o que não está
  const [mudou, setMudou] = useState<ReadonlyMap<string, boolean>>(new Map()), vai = useCallback((g: GrupoPlano) => mudou.get(g.chave) ?? !g.extra, [mudou]), [escolhas, setEscolhas] = useState<ReadonlyMap<string, string | null>>(new Map()), [agora] = useState(() => new Date());
  const fixo = useTemTecnicoFixo();
  const noContrato = (contrato.conteudo?.linhas as LinhaProposta[] | undefined)?.some((l) => l.itens?.length) ?? false, doNegocio = useEdificioDoNegocio(noContrato ? contrato.negocio_id : null);
  const { grupos, combinado, diferentes, semSitio } = useMemo(() => {
    if (!ativos.data || !rotinas || (noContrato && doNegocio.isLoading)) return { grupos: [], combinado: false, diferentes: 0, semSitio: false };
    const dia = contrato.data_inicio > hoje() ? contrato.data_inicio : hoje(), edificio = edificios.find((e) => e.id === doNegocio.data) ?? (edificios.length === 1 ? edificios[0] : undefined);
    // primeiro o que ficou combinado no contrato; o que ele não diz propõe-se pelo que está no edifício
    const c = noContrato && edificio ? rotinasDoContrato({ contratoId: contrato.id, linhas: contrato.conteudo!.linhas as LinhaProposta[], edificio, ativos: ativos.data, rotinas, inicio: dia }) : { rotinas: [], tratados: [], diferentes: 0 };
    return { grupos: gruposDoContrato({ linhas: contrato.conteudo?.linhas as LinhaProposta[] | undefined, detalhado: noContrato && !!edificio, combinadas: c.rotinas, propostas: proporPlano({ edificios, ativos: ativos.data, rotinas: [...rotinas, ...c.tratados], hoje: dia }) }), combinado: c.rotinas.length > 0, diferentes: c.diferentes, semSitio: noContrato && !edificio };
  }, [ativos.data, edificios, rotinas, contrato, noContrato, doNegocio.data, doNegocio.isLoading]);
  const agenda = useAgendaTecnicos(fixo.tem && grupos.length > 0);
  // cada grupo leva logo a proposta; o que a equipa escolhe vale sempre, e os grupos de fora não ocupam ninguém
  const quem = useMemo(() => (agenda.agenda ? repartirPlano(grupos.filter(vai).map((g) => ({ ...g, contrato, edificio: edificios.find((e) => e.id === g.edificio_id) ?? null })), escolhas, agenda.agenda, agora) : null), [agenda.agenda, grupos, vai, contrato, edificios, escolhas, agora]);
  if (ativos.error || marcadas.error || doNegocio.error) return <ErroLeitura erro={ativos.error ?? marcadas.error ?? doNegocio.error} />;
  const difere = diferentes ? <p role="status" className="text-sm">{diferentes === 1 ? "Há uma rotina com dias ou horas diferentes" : `Há ${diferentes} rotinas com dias ou horas diferentes`} do que está no contrato. Se foi de propósito, está bem assim.</p> : null;
  if (!rotinas) return null;
  // com o trabalho já marcado, um serviço que o cliente não contratou não é uma falta; um ativo novo de um serviço contratado pode ser
  if (!grupos.length || (rotinas.length > 0 && grupos.every((g) => g.extra === "servico"))) return difere ? <div className={cn("bms-entra rounded-3xl px-5 py-4", TOM.aviso)}>{difere}</div> : null;
  const vao = grupos.filter(vai).flatMap((g) => g.rotinas), nome = new Map(edificios.map((e) => [e.id, e.nome]));
  const semNinguem = quem ? grupos.filter((g) => vai(g) && !quem.get(g.chave)?.escolhido).length : 0;
  const criarPlano = () => criar.mutate({ contratoId: contrato.id, rotinas: vao, tecnicos: fixo.tem ? new Map(grupos.flatMap((g) => g.rotinas.map((r) => [r.chave, quem?.get(g.chave)?.escolhido?.tecnico.pessoa_id ?? null] as const))) : undefined });
  const trocar = (g: GrupoPlano) => setMudou((m) => new Map(m).set(g.chave, !vai(g)));
  return (
    <section aria-label="O plano de serviço" className="bms-entra space-y-4 rounded-[1.75rem] bg-secondary p-4 text-secondary-foreground sm:p-5">
      <div className="flex items-start gap-3">
        <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-full", TOM.aviso)}><Sparkles className="h-5 w-5" aria-hidden="true" /></span>
        <div><h4 className="text-lg font-bold">{combinado && rotinas.length ? "Falta marcar uma parte do contrato" : rotinas.length ? "Há ativos ainda sem trabalho marcado" : "O plano já está pronto"}</h4><p className="text-sm">{combinado ? "Tem os dias e as horas que o cliente aceitou no contrato" : "Foi feito pelo que está em cada edifício"}. Tira o que não for preciso{fixo.tem ? " e vê quem faz cada coisa: as tarefas entram logo na agenda dessa pessoa" : ""}.</p></div>
      </div>
      {semSitio ? <p role="alert" className={cn("rounded-3xl px-5 py-4 text-sm font-semibold", TOM.aviso)}>Não se sabe de que edifício é este contrato, por isso isto não traz os dias e as horas combinados com o cliente. Confere no contrato antes de começar.</p> : null}
      {difere}
      <ul className="space-y-2">
        {grupos.map((g) => {
          const sim = vai(g), q = quem?.get(g.chave);
          return (
            <li key={g.chave} className={cn("space-y-2 rounded-3xl bg-card p-2 text-card-foreground shadow-cartao", !sim && !g.extra && "opacity-60")}>
              <button type="button" role="checkbox" aria-checked={sim} onClick={() => trocar(g)} className="bms-mola flex min-h-14 w-full items-center gap-3 rounded-2xl px-2 py-1 text-left">
                <span className={cn("grid h-7 w-7 shrink-0 place-items-center rounded-full", sim ? "bg-primary text-primary-foreground" : "bg-muted")}>{sim ? <Check className="h-4 w-4" aria-hidden="true" /> : null}</span>
                <span className="min-w-0 flex-1"><span className="block break-words font-bold">{edificios.length === 1 ? NOME[g.servico].replace(/^./, (c) => c.toUpperCase()) : nome.get(g.edificio_id)}</span><span className="block text-sm text-muted-foreground">{fraseDoGrupo(g)}</span>{g.extra ? <span className="block text-sm font-semibold">{g.extra === "servico" ? "O contrato não inclui este serviço." : "Não estão na lista do contrato."} Junta só se for para fazer.</span> : null}</span>
                {edificios.length === 1 ? null : <ChipServico servico={g.servico} curto />}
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
