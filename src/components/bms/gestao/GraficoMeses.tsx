// Seis meses de receita e de custo, lado a lado (24/12/2026). Um só eixo, em euros. Tocar num mês abre-o; a tabela diz o mesmo em números.
// As duas cores passaram no validador do dataviz sobre branco (#4462FF e #E8743B, ΔE 31 para daltónicos).
import { useState } from "react";
import { cn } from "@/lib/utils";
import { CARTAO, MaisDetalhes, ordem } from "../pecas";
import { dinheiro } from "../percurso/regrasPercurso";
import { custoTexto, margemTexto, nomeDoMes, topo, type Mes } from "./contasGestao";

const eur = (n: number) => dinheiro(Math.round(n)), noEixo = (n: number) => (n >= 1000 ? `${(n / 1000).toLocaleString("pt-PT", { maximumFractionDigits: 2 })} mil €` : eur(n)), curto = (m: string) => nomeDoMes(m).slice(0, 3);

export function GraficoMeses({ meses, escolhido, escolher, atual }: { meses: readonly Mes[]; escolhido: string; escolher: (mes: string) => void; atual: string }) {
  const [tabela, setTabela] = useState(false), [sobre, setSobre] = useState<string | null>(null);
  const max = topo(Math.max(0, ...meses.flatMap((m) => [m.total.receita, m.total.custo]))), alt = (n: number) => `${Math.max(0, Math.min(100, (n / max) * 100))}%`;
  return (
    <section aria-label="Receita e custo por mês" className={cn(CARTAO, "min-w-0 space-y-4 p-5 sm:p-6")}>
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-1">
        <h2 className="text-xl font-semibold">Últimos {meses.length} meses</h2>
        <ul className="flex gap-4 text-sm"><li className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-[#4462FF]" aria-hidden="true" />Receita</li><li className="flex items-center gap-1.5"><span className="h-3 w-3 rounded bg-[#E8743B]" aria-hidden="true" />Custo do trabalho</li></ul>
      </div>
      <div className="relative">
        <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-9 top-0 flex flex-col justify-between">
          {[1, 0.5, 0].map((x) => <span key={x} className="relative block h-px bg-border"><span className="absolute -top-2 left-0 bg-card pr-1.5 text-xs leading-4 tabular-nums text-muted-foreground">{noEixo(max * x)}</span></span>)}
        </div>
        <div className="relative -mr-1 flex h-60 pl-10 sm:mr-0 sm:gap-2 sm:pl-16">
          {meses.map((m, i) => {
            const t = m.total, perto = sobre === m.mes;
            return (
              <button key={m.mes} type="button" aria-pressed={m.mes === escolhido} aria-label={`${nomeDoMes(m.mes)}: receita ${eur(t.receita)}, custo ${custoTexto(t, eur)}, margem ${margemTexto(t, eur)}`} onClick={() => escolher(m.mes)}
                onPointerEnter={(e) => { if (e.pointerType === "mouse") setSobre(m.mes); }} onPointerLeave={() => setSobre(null)} onFocus={() => setSobre(m.mes)} onBlur={() => setSobre(null)} className="group relative flex h-full min-w-0 flex-1 flex-col">
                <span aria-hidden="true" className="flex min-h-0 w-full flex-1 items-end justify-center gap-0.5 rounded-t-2xl transition-colors group-hover:bg-muted/50">
                  <span className="bms-sobe w-[34%] max-w-6 rounded-t-lg bg-[#4462FF] transition-[height] duration-500 motion-reduce:transition-none" style={{ ...ordem(i), height: alt(t.receita) }} /><span className="bms-sobe w-[34%] max-w-6 rounded-t-lg bg-[#E8743B] transition-[height] duration-500 motion-reduce:transition-none" style={{ ...ordem(i + 1), height: alt(t.custo) }} />
                </span>
                <span aria-hidden="true" className={cn("mx-auto mt-1.5 grid h-7 min-w-11 place-items-center rounded-full px-2 text-sm", m.mes === escolhido ? "bg-primary font-bold text-primary-foreground" : "text-muted-foreground")}>{curto(m.mes)}</span>
                {perto ? (
                  <span aria-hidden="true" className={cn("pointer-events-none absolute top-0 z-10 w-44 rounded-2xl bg-foreground p-3 text-left text-sm text-background shadow-lg", i < meses.length / 2 ? "left-1/2" : "right-1/2")}>
                    <span className="block font-bold first-letter:uppercase">{nomeDoMes(m.mes)}{m.mes === atual ? ", previsto" : ""}</span>
                    {([["Receita", eur(t.receita)], ["Custo", custoTexto(t, eur)], ["Margem", margemTexto(t, eur)]] as const).map(([n, v]) => <span key={n} className="flex justify-between gap-3"><span>{n}</span><span className="font-bold tabular-nums">{v}</span></span>)}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>
      <MaisDetalhes rotulo="Ver em tabela" aberto={tabela} aoMudar={setTabela}>
        <table className="w-full text-sm">
          <thead><tr className="text-right text-muted-foreground"><th scope="col" className="py-2 text-left font-semibold">Mês</th><th scope="col" className="font-semibold">Receita</th><th scope="col" className="font-semibold">Custo</th><th scope="col" className="font-semibold">Margem</th></tr></thead>
          <tbody>{meses.map((m) => <tr key={m.mes} className="text-right tabular-nums"><th scope="row" className="py-1.5 text-left font-semibold first-letter:uppercase">{nomeDoMes(m.mes)}</th><td>{eur(m.total.receita)}</td><td>{custoTexto(m.total, eur)}</td><td>{margemTexto(m.total, eur)}</td></tr>)}</tbody>
        </table>
      </MaisDetalhes>
    </section>
  );
}
