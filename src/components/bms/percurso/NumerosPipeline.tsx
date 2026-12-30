// Os números das vendas, fechados até alguém os querer ver: quanto está em aberto, quantos se fecham e porque se perdem.
import { useState } from "react";
import type { Negocio } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { MaisDetalhes, TOM, type Tom } from "../pecas";
import { numerosDoPipeline } from "./regrasHistorico";
import { dinheiro } from "./regrasPercurso";

export function NumerosPipeline({ negocios, dia }: { negocios: readonly Negocio[]; dia: string }) {
  const [aberto, setAberto] = useState(false), n = numerosDoPipeline(negocios, dia), fechados = n.ganhos + n.perdidos;
  const caixas: { nome: string; valor: string; nota: string; tom: Tom }[] = [
    { nome: "Em aberto, por mês", valor: dinheiro(n.valorAberto), nota: n.valorUnico ? `mais ${dinheiro(n.valorUnico)} de uma só vez` : n.semValor ? `${n.semValor} ainda sem preço` : `${n.abertos} ${n.abertos === 1 ? "negócio" : "negócios"}`, tom: "azul" },
    { nome: "Taxa de fecho", valor: n.fecho === null ? "Ainda não dá" : `${n.fecho}%`, nota: n.fecho === null ? `Só ${fechados} ${fechados === 1 ? "negócio decidido" : "negócios decididos"}` : `${n.ganhos} de ${fechados} no último ano`, tom: "menta" },
    { nome: "Porque se perdem", valor: n.motivos[0]?.nome ?? (n.perdidos ? "Sem motivo" : "Nada perdido"), nota: n.motivos.length ? n.motivos.slice(0, 3).map((m) => `${m.nome} ${m.n}`).join(" · ") : "No último ano", tom: "pessego" },
  ];
  return (
    <MaisDetalhes rotulo="Números" aberto={aberto} aoMudar={setAberto}>
      <dl className="grid gap-3 sm:grid-cols-3">
        {caixas.map((c) => (
          <div key={c.nome} className={cn("min-w-0 rounded-[1.75rem] px-5 py-4", TOM[c.tom])}><dt className="text-[13px] font-semibold">{c.nome}</dt><dd className="break-words text-xl font-bold tabular-nums leading-tight">{c.valor}</dd><dd className="mt-0.5 break-words text-xs font-medium">{c.nota}</dd></div>
        ))}
      </dl>
    </MaisDetalhes>
  );
}
