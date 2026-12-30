// Quem vai a uma tarefa, quando são vários, e a mudança de dia ou de hora. Cada técnico tem o seu lugar: a sua entrada, a sua saída e as suas horas.
import { useId, useState } from "react";
import { CalendarClock, Plus, UserRound } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useDispensarTecnico, useEquipaDaTarefa, useJuntarTecnico, useMudarTarefas } from "@/hooks/bms/useAgendaBms";
import { toast } from "@/hooks/use-toast";
import type { Tarefa } from "@/lib/bms/tiposOperacao";
import { cn } from "@/lib/utils";
import { AvisoLeitura } from "./pecasTarefas";
import { BotaoLigeiro, BotaoPrincipal, BotaoSecundario, Campo } from "../pecas";
import { diaLisboa, horaLisboa, podeMudarTecnico } from "./regrasTarefas";

/** A base já sabe juntar técnicos e mudar o dia (migração 20270190000000)? */
export const sabeMudar = (t: Tarefa): boolean => "reforco_de" in t;

export function EquipaTarefa({ tarefa, irPara, ocupado }: { tarefa: Tarefa; irPara: (id: string) => void; ocupado: boolean }) {
  const { data, error } = useEquipaDaTarefa(tarefa), juntar = useJuntarTecnico(), dispensar = useDispensarTecnico(), lugares = data?.some((t) => t.id === tarefa.id) ? data : [tarefa];
  const pode = sabeMudar(tarefa) && ["por_atribuir", "atribuida", "em_curso"].includes(tarefa.estado), vao = lugares.filter((t) => t.tecnico_pessoa_id).length, parado = ocupado || juntar.isPending || dispensar.isPending;
  if (lugares.length < 2 && !pode) return error ? <AvisoLeitura erro={error} texto="Não foi possível ver quem mais vai." /> : null;
  return (
    <section aria-label="Quem vai a esta tarefa" className="space-y-3">
      <AvisoLeitura erro={error} texto="Não foi possível ver quem mais vai." />
      {lugares.length > 1 ? (
        <>
          <h3 className="text-xl font-semibold">{vao} de {lugares.length} técnicos</h3>
          <ul className="grid gap-2 sm:grid-cols-2">
            {lugares.map((t) => {
              const aqui = t.id === tarefa.id;
              return (
                <li key={t.id}>
                  <button type="button" aria-pressed={aqui} onClick={() => !aqui && irPara(t.id)} className={cn("bms-mola flex min-h-14 w-full items-center gap-3 rounded-3xl p-2 pr-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", aqui ? "bg-primary text-primary-foreground" : "bg-card shadow-cartao")}>
                    <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-full", aqui ? "bg-white/20" : t.tecnico_pessoa_id ? "bg-secondary text-secondary-foreground" : "bg-[hsl(var(--bms-sol))] text-[hsl(var(--bms-sol-t))]")}><UserRound className="h-5 w-5" aria-hidden="true" /></span>
                    <span className="min-w-0 break-words text-[15px] font-bold">{t.tecnico_pessoa_id ? t.tecnico_nome ?? "Técnico" : "Falta escolher"}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
      {pode ? (
        <div className="flex flex-wrap gap-2">
          <BotaoSecundario type="button" disabled={parado} onClick={() => juntar.mutateAsync({ tarefa: tarefa.id }).then(irPara, () => undefined)}><Plus className="h-4 w-4" aria-hidden="true" />{juntar.isPending ? "A juntar…" : "Juntar mais um técnico"}</BotaoSecundario>
          {tarefa.reforco_de && podeMudarTecnico(tarefa) ? (
            <BotaoLigeiro type="button" disabled={parado} onClick={() => { const fica = lugares.find((t) => t.id !== tarefa.id)?.id ?? tarefa.reforco_de!; void dispensar.mutateAsync({ tarefa: tarefa.id }).then(() => irPara(fica), () => undefined); }}>{dispensar.isPending ? "A tirar…" : "Este lugar já não é preciso"}</BotaoLigeiro>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

export function MudarQuando({ tarefa, hoje, ocupado }: { tarefa: Tarefa; hoje: string; ocupado: boolean }) {
  const id = useId(), { data } = useEquipaDaTarefa(tarefa), mudar = useMudarTarefas(), eraDia = diaLisboa(tarefa.inicio_previsto), eraHora = horaLisboa(tarefa.inicio_previsto);
  const [aberto, setAberto] = useState(false), [dia, setDia] = useState(eraDia), [hora, setHora] = useState(eraHora), todos = (data?.some((t) => t.id === tarefa.id) ? data : [tarefa]).filter(podeMudarTecnico);
  if (!aberto) return <BotaoSecundario type="button" disabled={ocupado} onClick={() => { setDia(eraDia); setHora(eraHora); setAberto(true); }}><CalendarClock className="h-4 w-4" aria-hidden="true" />Mudar o dia ou a hora</BotaoSecundario>;
  const igual = dia === eraDia && hora === eraHora;
  return (
    <form className="bms-entra w-full space-y-4 rounded-3xl bg-card p-4 shadow-cartao" onSubmit={(e) => {
      e.preventDefault();
      if (igual || !dia || !hora) return;
      mudar.mutateAsync({ ids: todos.map((t) => t.id), dia: dia === eraDia ? null : dia, hora: hora === eraHora ? null : hora, trocar: false, pessoa: null }).then(() => { setAberto(false); toast({ title: todos.length > 1 ? `Mudou para os ${todos.length} lugares` : "A tarefa mudou de dia ou de hora" }); }, () => undefined);
    }}>
      <div className="grid grid-cols-2 gap-3">
        <Campo id={`${id}d`} rotulo="Dia"><Input id={`${id}d`} type="date" min={hoje} value={dia} onChange={(e) => setDia(e.target.value)} className="h-12" /></Campo>
        <Campo id={`${id}h`} rotulo="Hora"><Input id={`${id}h`} type="time" value={hora} onChange={(e) => setHora(e.target.value)} className="h-12" /></Campo>
      </div>
      <p className="text-sm text-muted-foreground">{todos.length > 1 ? `Muda para os ${todos.length} lugares ao mesmo tempo. ` : ""}Só esta vez: a rotina fica como estava.</p>
      <div className="flex flex-wrap gap-2">
        <BotaoSecundario type="button" disabled={mudar.isPending} onClick={() => setAberto(false)}>Voltar</BotaoSecundario>
        <BotaoPrincipal type="submit" disabled={igual || !dia || !hora || mudar.isPending || ocupado}>{mudar.isPending ? "A mudar…" : "Mudar"}</BotaoPrincipal>
      </div>
    </form>
  );
}
