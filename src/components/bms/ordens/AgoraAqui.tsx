// Na ficha do edifício, por cima do 3D: quem lá está agora, o que está por entregar e o que vem a seguir. Tocar leva o 3D ao sítio.
import { Link } from "react-router-dom";
import { ArrowUpRight, HardHat } from "lucide-react";
import { NOME_ESTADO_TAREFA, type Tarefa } from "@/lib/bms/tiposOperacao";
import { cn } from "@/lib/utils";
import { BotaoSecundario, CARTAO, Chip, ErroLeitura, ordem } from "../pecas";
import { diaLisboa, horaLisboa } from "../tarefas/regrasTarefas";
import { ordenarAgora } from "./regrasOrdens";

const TOM = { por_atribuir: "aviso", atribuida: "azul", em_curso: "ok", concluida: "ok", cancelada: "neutro" } as const;

export function AgoraAqui({ tarefas, aLer = false, erro, aoVerNo3d, aoDarOrdem }: { tarefas: readonly Tarefa[]; aLer?: boolean; erro: unknown; aoVerNo3d: (ativoId: string) => void; aoDarOrdem?: () => void }) {
  const lista = ordenarAgora(tarefas).slice(0, 8), hoje = diaLisboa(new Date());
  if (erro) return (
    <div className="space-y-3">
      <ErroLeitura erro={erro} />
      {aoDarOrdem ? <BotaoSecundario type="button" onClick={aoDarOrdem}><HardHat className="h-4 w-4" aria-hidden="true" />Dar uma ordem</BotaoSecundario> : null}
    </div>
  );
  if (!lista.length && !aoDarOrdem) return null;
  return (
    <section aria-label="A acontecer neste edifício" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">{lista.length ? "A acontecer aqui" : aLer ? "A ver o que está marcado…" : "Nada marcado aqui para já"}</h2>
        {aoDarOrdem ? <BotaoSecundario type="button" onClick={aoDarOrdem}><HardHat className="h-4 w-4" aria-hidden="true" />Dar uma ordem</BotaoSecundario> : null}
      </div>
      {lista.length ? (
        <ul className="-mx-4 flex snap-x gap-3 overflow-x-auto px-4 pb-3 [scrollbar-width:none] sm:mx-0 sm:px-0">
          {lista.map((t, i) => {
            const dia = diaLisboa(t.inicio_previsto), quando = `${dia === hoje ? "Hoje" : dia < hoje ? "Em atraso" : dia.slice(8, 10) + "/" + dia.slice(5, 7)}, ${horaLisboa(t.inicio_previsto)}`;
            return (
              <li key={t.id} style={ordem(i)} className={cn(CARTAO, "bms-entra flex w-64 shrink-0 snap-start flex-col gap-2 p-4")}>
                <span className="flex items-center justify-between gap-2"><Chip tom={TOM[t.estado]}>{NOME_ESTADO_TAREFA[t.estado]}</Chip><span className="text-xs text-muted-foreground">{quando}</span></span>
                <span className="line-clamp-2 font-bold leading-snug">{t.titulo}</span>
                <span className="text-sm text-muted-foreground">{t.tecnico_nome ?? "Falta escolher quem vai"}{t.estado === "atribuida" && t.recebida_em ? ` · viu às ${horaLisboa(t.recebida_em)}` : t.estado === "atribuida" && t.recebida_em === null ? " · ainda não viu" : ""}</span>
                <span className="mt-auto flex gap-1 pt-1 text-sm font-bold text-primary">
                  {t.ativo_id ? <button type="button" onClick={() => aoVerNo3d(t.ativo_id!)} className="min-h-11 whitespace-nowrap rounded-full pr-3 hover:underline">Ver no 3D</button> : null}
                  <Link to={`/bmg/tarefas?tarefa=${t.id}`} className="inline-flex min-h-11 items-center gap-1 whitespace-nowrap rounded-full pr-2 hover:underline">{t.estado === "por_atribuir" ? "Dar a alguém" : "Abrir"}<ArrowUpRight className="h-4 w-4" aria-hidden="true" /></Link>
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}
    </section>
  );
}
