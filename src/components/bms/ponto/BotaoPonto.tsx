// 28/12/2026 (Rúben: «um colaborador normal só vê um botão a pulsar para a picagem de ponto, que capta localização e hora», «entrada e saída»).
// Um botão redondo e mais nada: verde para entrar, azul-escuro para sair (a cor da casa é verde na BMClean, confundia-se), sempre a pulsar. A hora é a do servidor. Só aparece mais alguma coisa
// quando é mesmo preciso: a localização falhou, ou ficou uma saída por marcar.
import { Check, LocateFixed, LogIn, LogOut } from "lucide-react";
import { cn } from "@/lib/utils";
import { diaLisboa, horaLisboa } from "../tarefas/regrasTarefas";
import { Esquecida, SemPosicao } from "./MeuPonto";
import { porOrdem, textoSitio, type MeuPonto as Dados } from "./regrasPonto";
import { useMarcacao } from "./usarMarcacao";

export function BotaoPonto({ dados, agora }: { dados: Dados; agora: Date }) {
  const m = useMarcacao(dados, agora), { dentro, velha, feito } = m;
  const ultima = porOrdem(dados.picagens).pop(), saiuHoje = !dentro && !velha && ultima?.sentido === "saida" && diaLisboa(ultima.momento) === diaLisboa(agora) ? ultima : null;
  const saida = feito ? feito === "saida" : !!dentro;
  const Icone = m.aLer ? LocateFixed : feito ? Check : saida ? LogOut : LogIn;
  return (
    <section aria-label="Marcar o ponto" className="mx-auto flex w-full max-w-md flex-col items-center gap-8 text-center">
      <p className="text-6xl font-semibold leading-none tabular-nums sm:text-7xl" aria-label={`São ${horaLisboa(agora)}`}>{horaLisboa(agora)}</p>
      <div className="grid place-items-center p-8 sm:p-10">
        <button
          type="button" onClick={m.tocar} disabled={m.ocupado || !!feito} aria-busy={m.ocupado}
          className={cn("bms-mola flex h-56 w-56 flex-col items-center justify-center gap-3 rounded-full px-6 text-2xl font-bold leading-tight text-white shadow-lg transition-colors sm:h-64 sm:w-64", saida ? "bg-foreground" : "bg-[hsl(var(--bms-verde))]", !m.ocupado && !feito && "bms-pulsa-redondo")}
        >
          <Icone className={cn("h-12 w-12", m.aLer && "animate-pulse")} aria-hidden="true" />
          {m.aLer ? "A ver onde estás…" : m.aGravar ? "A marcar…" : feito ? (feito === "saida" ? "Saída marcada" : "Entrada marcada") : saida ? "Marcar saída" : "Marcar entrada"}
        </button>
      </div>
      <p className="min-h-12 text-balance text-base text-muted-foreground" aria-live="polite">
        {dentro ? <>Entraste às <b className="text-foreground">{horaLisboa(dentro.momento)}</b><br />{textoSitio(dentro)}</> : saiuHoje ? <>Saíste às <b className="text-foreground">{horaLisboa(saiuHoje.momento)}</b><br />{textoSitio(saiuHoje)}</> : "Toca no botão quando chegares."}
      </p>
      {m.semPosicao ? <div className="w-full"><SemPosicao m={m} /></div> : null}
      {velha ? <div className="w-full text-left"><Esquecida entrada={velha} agora={agora} /></div> : null}
    </section>
  );
}
