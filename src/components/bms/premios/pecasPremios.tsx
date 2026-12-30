// As peças da Carteira: o número que sobe, a moeda e o cartão de cada indicação.
import { useEffect, useRef, useState } from "react";
import { Building2, Check, Clock, Euro, UserRound, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { CARTAO, Chip, ChipServico, TOM, ordem } from "../pecas";
import { diaLisboa, diaPorExtenso } from "../tarefas/regrasTarefas";
import { NOME_QUE, dinheiro, nomeLinha, passoDoCliente, percentagem, situacao, textoLinha, type EstadoLinha, type Indicacao, type LinhaPremio } from "./regrasPremios";

const parado = (): boolean => typeof window === "undefined" || typeof requestAnimationFrame === "undefined" || !window.matchMedia || window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.hidden;
/** O valor sobe até ao certo em menos de um segundo. O leitor de ecrã recebe logo o valor final. */
export function Contador({ valor, className }: { valor: number; className?: string }) {
  const [v, setV] = useState(() => (parado() ? valor : 0)), de = useRef(v);
  useEffect(() => {
    if (parado()) { de.current = valor; setV(valor); return; }
    const inicio = performance.now(), partida = de.current; let id = 0;
    const passo = (t: number) => { const k = Math.min(1, (t - inicio) / 900), x = k === 1 ? valor : Math.round(partida + (valor - partida) * (1 - (1 - k) ** 3)); de.current = x; setV(x); if (k < 1) id = requestAnimationFrame(passo); };
    id = requestAnimationFrame(passo);
    // se o separador ficar escondido a meio, não fica um número errado à vista
    const fim = window.setTimeout(() => { de.current = valor; setV(valor); }, 1200);
    return () => { cancelAnimationFrame(id); window.clearTimeout(fim); };
  }, [valor]);
  return <span className={cn("tabular-nums", className)}><span aria-hidden="true">{dinheiro(v)}</span><span className="sr-only">{dinheiro(valor)}</span></span>;
}

/** Três moedas a cair no canto do cartão. Só enfeite. */
export function Moedas({ className }: { className?: string }) {
  return (
    <span aria-hidden="true" className={cn("pointer-events-none flex", className)}>
      {[0, 1, 2].map((i) => (
        <span key={i} style={ordem(i)} className={cn("bms-moeda", i && "-ml-4", i === 1 && "mt-6", i === 0 && "max-sm:hidden")}>
          <span className="grid h-12 w-12 place-items-center rounded-full bg-[#ffd503] text-[#1b1d22] shadow-md ring-4 ring-[#ffe45c] sm:h-16 sm:w-16"><Euro className="h-7 w-7" strokeWidth={2.75} /></span>
        </span>
      ))}
    </span>
  );
}

const ASPETO: Record<EstadoLinha, { cor: string; Icone: typeof Check }> = {
  pago: { cor: TOM.ok, Icone: Check }, ganho: { cor: "bg-[#ffd503] text-[#1b1d22]", Icone: Euro }, previsto: { cor: TOM.neutro, Icone: Clock }, perdido: { cor: TOM.neutro, Icone: X },
};
/** Os prémios de uma indicação, cada um com o seu dia. */
export function LinhasPremio({ linhas, acao }: { linhas: readonly LinhaPremio[]; acao?: (l: LinhaPremio) => React.ReactNode }) {
  return (
    <ol className="grid gap-2 sm:grid-cols-3">
      {linhas.map((l) => {
        const a = ASPETO[l.estado];
        return (
          <li key={l.marco + l.numero} className="flex min-w-0 items-center gap-3 rounded-3xl bg-[hsl(var(--cartao-dentro))] p-3">
            <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-full", a.cor)}><a.Icone className="h-5 w-5" strokeWidth={2.5} aria-hidden="true" /></span>
            <span className="min-w-0 flex-1">
              <span className={cn("block text-lg font-bold leading-tight tabular-nums", l.estado === "perdido" && "text-muted-foreground line-through")}>{dinheiro(Number(l.valor))}</span>
              <span className="block text-sm font-semibold">{nomeLinha(l)}</span>
              <span className="block text-[13px] text-muted-foreground">{textoLinha(l)}</span>
              {acao?.(l)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** Onde vai o cliente no Pipeline, da lead ao serviço. */
function Caminho({ i }: { i: Indicacao }) {
  const { feitos, total } = passoDoCliente(i.fase);
  if (i.recusada || i.fase === "perdido") return null;
  return <div className="flex gap-1" role="img" aria-label={`${feitos} de ${total} passos até começar o serviço`}>{Array.from({ length: total }, (_, k) => <span key={k} className={cn("h-2 flex-1 rounded-full transition-colors duration-500", k < feitos ? "bg-[hsl(var(--bms-verde))]" : "bg-muted")} />)}</div>;
}

export function CabecaIndicacao({ i }: { i: Indicacao }) {
  const s = situacao(i), pessoa = i.tipo === "pessoa";
  return (
    <div className="flex items-start gap-3">
      <span className={cn("grid h-12 w-12 shrink-0 place-items-center rounded-full", pessoa ? TOM.lilas : TOM.azul)}>{pessoa ? <UserRound className="h-6 w-6" aria-hidden="true" /> : <Building2 className="h-6 w-6" aria-hidden="true" />}</span>
      <div className="min-w-0 flex-1">
        <h3 className="break-words text-lg font-semibold leading-tight">{i.empresa ?? i.nome}</h3>
        <p className="text-sm text-muted-foreground">{i.empresa ? `${i.nome} · ` : ""}{diaPorExtenso(diaLisboa(i.criada_em))}</p>
        <p className="mt-1.5 flex flex-wrap gap-1.5"><Chip tom={s.tom}>{s.texto}</Chip>{i.que && i.que !== "novo" ? <Chip>{NOME_QUE[i.que]}</Chip> : null}{i.servicos.map((x) => <ChipServico key={x} servico={x} />)}</p>
      </div>
    </div>
  );
}

export function CartaoIndicacao({ i, ordem: n }: { i: Indicacao; ordem: number }) {
  const regra = i.pct == null ? "O valor ainda está por definir." : `Ganhas ${percentagem(Number(i.pct))} ${(i.meses ?? 1) === 1 ? "da primeira mensalidade" : `das primeiras ${i.meses} mensalidades`}. O valor aparece quando houver orçamento.`;
  return (
    <li style={ordem(Math.min(n, 10))} className={cn(CARTAO, "bms-entra space-y-4 p-5")}>
      <CabecaIndicacao i={i} />
      {i.tipo === "cliente" && i.que !== "aumento" ? <Caminho i={i} /> : null}
      {i.recusada && i.motivo ? <p className="text-[15px]"><b>Porquê:</b> {i.motivo}</p> : null}
      {i.linhas.length ? <LinhasPremio linhas={i.linhas} /> : i.tipo === "cliente" && !i.recusada && i.fase !== "perdido" ? <p className="text-[15px] text-muted-foreground">{regra}</p> : null}
    </li>
  );
}
