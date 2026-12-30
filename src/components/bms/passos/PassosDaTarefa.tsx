// Os passos numa tarefa: o técnico marca-os enquanto está em curso; antes e depois, só se leem.
import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { usePassosDaTarefa, useMarcarPasso } from "@/hooks/bms/usePassosBms";
import type { Tarefa } from "@/lib/bms/tiposOperacao";
import { Carregando, ErroLeitura } from "../pecas";
import { BarraPassos, ListaPassos } from "./ListaPassos";

/** A partir daqui a descrição recolhe-se, para os passos ficarem logo à vista. */
const CURTA = 160;

export function PassosDaTarefa({ tarefa: t, podeMarcar, titulo, descricao }: { tarefa: Tarefa; podeMarcar?: boolean; titulo?: ReactNode; /** Fica sempre: pode ter uma nota só deste dia. */ descricao?: string }) {
  const q = usePassosDaTarefa(t.id), marcar = useMarcarPasso(t.id), passos = q.data?.passos ?? [], feitos = q.data?.feitos ?? {};
  const texto = descricao ? <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed">{descricao}</p> : null;
  if (!passos.length) return <>{texto}{q.error ? <ErroLeitura erro={q.error} /> : q.isLoading && !texto ? <Carregando /> : null}</>;
  return (
    <div className="space-y-4">
      {titulo}
      {texto && descricao!.length > CURTA ? (
        <details className="group">
          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-[15px] font-semibold text-primary [&::-webkit-details-marker]:hidden"><ChevronDown className="h-4 w-4 transition-transform group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />Descrição do serviço</summary>
          {texto}
        </details>
      ) : texto}
      {t.estado === "em_curso" || t.estado === "concluida" ? <BarraPassos passos={passos} feitos={feitos} /> : null}
      <ListaPassos passos={passos} feitos={feitos} marcar={podeMarcar && t.estado === "em_curso" ? (passo, feito) => marcar.mutate({ passo, feito }) : undefined} />
    </div>
  );
}
