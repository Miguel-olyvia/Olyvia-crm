// O ponto nos ecrãs onde se está: a faixa no Pulse do técnico e o cartão no «Hoje» da BMG Services. Sem o SQL do ponto não aparecem.
import { Link } from "react-router-dom";
import { ArrowRight, Clock3 } from "lucide-react";
import { useEquipaPonto, useMeuPonto } from "@/hooks/bms/usePontoBms";
import { useAgora } from "@/hooks/bms/usePulseBms";
import { cn } from "@/lib/utils";
import { CARTAO, TOM } from "../pecas";
import { diaLisboa, horaLisboa } from "../tarefas/regrasTarefas";
import { TRATAR, entradaAberta, esquecida, horaCerta, situacaoPonto } from "./regrasPonto";

/** O técnico vê se já marcou a entrada, e marca-a num toque. */
export function FaixaPonto() {
  const { data, dataUpdatedAt } = useMeuPonto(), relogio = useAgora(30_000);
  if (!data?.pessoa) return null;
  const agora = horaCerta(relogio, data.agora, dataUpdatedAt, data.picagens), aberta = entradaAberta(data.picagens, agora), dentro = aberta && !esquecida(aberta, agora) ? aberta : null;
  return (
    <Link to="/bmg/ponto" className={cn("bms-entra bms-mola flex min-h-12 items-center gap-3 rounded-full px-5 py-2.5 text-[15px] font-bold", TOM[dentro ? "menta" : "aviso"])}>
      <Clock3 className="h-5 w-5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 flex-1">{dentro ? `A trabalhar desde as ${horaLisboa(dentro.momento)}` : aberta ? "Falta marcar uma saída" : "Marcar a entrada"}</span>
      <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
    </Link>
  );
}

/** Quantos estão a trabalhar agora e quantos precisam de atenção. */
export function CartaoPonto() {
  const relogio = useAgora(60_000), dia = diaLisboa(relogio), { data, dataUpdatedAt, error } = useEquipaPonto(dia);
  if (!data?.pode_ver || !data.pessoas.length) return error ? <section className={cn(CARTAO, "p-5 text-sm text-muted-foreground")}>Não foi possível ler o ponto.</section> : null;
  const agora = horaCerta(relogio, data.agora, dataUpdatedAt), s = data.pessoas.map((p) => situacaoPonto(p, dia, agora)), trabalhar = s.filter((x) => x.estado === "a_trabalhar").length, tratar = s.filter((x) => TRATAR.includes(x.estado)).length;
  return (
    <Link to="/bmg/ponto" className={cn(CARTAO, "bms-entra bms-mola bms-levanta flex items-center gap-4 p-5")}>
      <span className={cn("grid h-12 w-12 shrink-0 place-items-center rounded-full", TOM[tratar ? "aviso" : "menta"])}><Clock3 className="h-5 w-5" aria-hidden="true" /></span>
      <span className="min-w-0 flex-1">
        <span className="block text-lg font-semibold leading-tight">{trabalhar === 0 ? "Ninguém a trabalhar" : trabalhar === 1 ? "1 pessoa a trabalhar" : `${trabalhar} pessoas a trabalhar`}</span>
        <span className="block text-sm text-muted-foreground">{tratar === 0 ? "O ponto está em dia" : tratar === 1 ? "1 pessoa com o ponto por tratar" : `${tratar} pessoas com o ponto por tratar`}</span>
      </span>
      <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    </Link>
  );
}
