// Todas as linhas do orçamento numa só folha: custo, margem e preço de cada uma, a ordem, os totais e de quanto em quanto tempo se cobra.
import { useId } from "react";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { SERVICOS, type Servico } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { dataPorExtenso } from "../../contratos/regrasContratos";
import { ASPETO_SERVICO, CARTAO, Campo, Pastilhas, TOM } from "../../pecas";
import { PERIODICIDADES, cadaQuanto, comIva, dinheiro, mesesDe, type Periodicidade } from "../regrasPercurso";
import { Ordenavel, Peca, PegaArrastar } from "./Arrastar";
import { custoDe, incluidos, margemDe, mudarItem, mudarMargem, ordenarItens, precoDe, repartir, resumir, rotinaPublica, textoRotina, type Orcamento } from "./contas";
import { BarraMargem, ChipMargem, Numero, type Mexer } from "./pecasOrcamento";
import { acertarTotal, mudarPortaria } from "./portaria";
import { useVeCustos } from "./veCustos";

export function PassoLinhas({ o, mexer, hoje, acaba, antes, abrir }: { o: Orcamento; mexer: Mexer; hoje: string; acaba: string | null; antes: { total: number; periodicidade: Periodicidade } | null; abrir: (s: Servico, item: string) => void }) {
  const ve = useVeCustos(), id = useId(), tudo = incluidos(o), t = resumir(o, tudo), meses = mesesDe(o.periodicidade), paga = comIva(t.preco * meses, o.iva_taxa);
  return (
    <div className="space-y-6">
      <div><h3 className="text-2xl font-bold leading-tight">Todas as linhas</h3><p className="text-sm text-muted-foreground">{ve ? "Muda o custo, a margem ou o preço de qualquer uma." : "Muda o preço de qualquer uma."} Se escreveres o total, reparte-se por todas.</p></div>
      {o.servicos.map((s) => {
        const l = incluidos(o, s), r = resumir(o, l), { Icone, tom } = ASPETO_SERVICO[s], nome = SERVICOS.find((x) => x.id === s)!.nome, casa = s === "concierge" && !!o.conta, custos = ve && !casa;
        return (
          <section key={s} aria-label={nome} className={cn(CARTAO, "p-4 sm:p-6")}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 pb-2">
              <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-full", TOM[tom])}><Icone className="h-5 w-5" aria-hidden="true" /></span>
              <h4 className="min-w-0 flex-1 text-lg font-bold">{nome}</h4>
              {casa ? null : <ChipMargem custo={r.semCusto ? null : r.custo} preco={r.preco} />}
              <Numero rotulo={`Total por mês: ${nome}`} sufixo="€" valor={r.semPreco === r.n ? null : r.preco} aoMudar={(n) => { if (n) mexer((x) => (casa ? mudarPortaria(x, { proposto: n }) : repartir(x, incluidos(x, s), n))); }} className="w-32 [&_input]:text-lg" />
            </div>
            <div aria-hidden="true" className={cn("hidden gap-2 px-1 pb-1 text-right text-xs font-semibold text-muted-foreground sm:grid", custos ? "grid-cols-[2.25rem_minmax(0,1fr)_7rem_6rem_7rem]" : "grid-cols-[2.25rem_minmax(0,1fr)_7rem]")}><span /><span />{custos ? <><span>Custo</span><span>Margem</span></> : null}<span>Preço por mês</span></div>
            <Ordenavel ids={l.map((i) => i.id)} nomes={(x) => l.find((i) => i.id === x)?.nome ?? "linha"} aoOrdenar={(ids) => mexer((x) => ordenarItens(x, ids))}>
              <ul className="divide-y divide-border/60">
                {l.map((i) => {
                  const c = custoDe(o, i), p = precoDe(o, i), m = margemDe(c, p);
                  return (
                    <Peca key={i.id} id={i.id}>
                      <div className={cn("grid items-center gap-x-2 gap-y-1 rounded-2xl bg-card py-3", custos ? "grid-cols-[2.25rem_minmax(0,1fr)] sm:grid-cols-[2.25rem_minmax(0,1fr)_7rem_6rem_7rem]" : "grid-cols-[2.25rem_minmax(0,1fr)_7rem]")}>
                        <PegaArrastar nome={i.nome} />
                        <button type="button" onClick={() => abrir(s, i.id)} className="min-h-11 min-w-0 rounded-xl text-left"><span className="block break-words text-[15px] font-bold leading-snug">{i.nome || "Linha sem nome"}</span><span className="block text-sm leading-snug text-muted-foreground">{i.rotina ? textoRotina(rotinaPublica(o, i), i.tipo === "posto") : "Sem rotina"}</span></button>
                        {casa ? <span className="pr-3 text-right font-bold tabular-nums">{p == null ? "—" : dinheiro(p)}</span> : !custos ? <Numero rotulo={`Preço de ${i.nome}`} sufixo="€" fixo={i.preco != null} valor={p} aoMudar={(n) => mexer((x) => mudarItem(x, i.id, { preco: n }))} className="w-full" /> : <div className="col-span-2 grid grid-cols-3 gap-2 sm:contents">
                          <span><span aria-hidden="true" className="block pl-1 text-xs text-muted-foreground sm:hidden">Custo</span><Numero rotulo={`Custo de ${i.nome}`} sufixo="€" fixo={i.custo != null} valor={c} aoMudar={(n) => mexer((x) => mudarItem(x, i.id, { custo: n }))} className="w-full" /></span>
                          <span><span aria-hidden="true" className="block pl-1 text-xs text-muted-foreground sm:hidden">Margem</span><Numero rotulo={`Margem de ${i.nome}`} sufixo="%" casas={0} max={90} vazio="—" valor={m == null ? null : Math.round(m)} aoMudar={(n) => { if (n != null) mexer((x) => mudarMargem(x, new Set([i.id]), n)); }} className="w-full" /></span>
                          <span><span aria-hidden="true" className="block pl-1 text-xs text-muted-foreground sm:hidden">Preço</span><Numero rotulo={`Preço de ${i.nome}`} sufixo="€" fixo={i.preco != null} valor={p} aoMudar={(n) => mexer((x) => mudarItem(x, i.id, { preco: n }))} className="w-full" /></span>
                        </div>}
                      </div>
                    </Peca>
                  );
                })}
              </ul>
            </Ordenavel>
          </section>
        );
      })}
      <section aria-label="O total" className={cn(CARTAO, "space-y-5 p-5 sm:p-6")}>
        <div className="flex flex-wrap items-center justify-between gap-3"><h4 className="text-lg font-bold">Total por mês, sem IVA</h4><Numero rotulo="Total por mês, sem IVA" sufixo="€" valor={t.semPreco === t.n ? null : t.preco} aoMudar={(n) => { if (n) mexer((x) => acertarTotal(x, n, o.conta)); }} className="w-40 [&_input]:text-xl" /></div>
        {ve && !o.conta ? <><BarraMargem rotulo="Margem" valor={t.margem} disabled={t.semCusto === t.n} aoMudar={(m) => mexer((x) => mudarMargem(x, new Set(incluidos(x).map((i) => i.id)), m))} />
        <p className="text-sm text-muted-foreground">Custa {dinheiro(t.custo)} e ficam {dinheiro(t.preco - t.custo)} por mês{t.semCusto ? `. ${t.semCusto === 1 ? "Uma linha ainda não tem" : `${t.semCusto} linhas ainda não têm`} custo` : ""}.</p></> : null}
      </section>
      <section aria-label="A cobrança" className={cn(CARTAO, "space-y-5 p-5 sm:p-6")}>
        <h4 className="text-lg font-bold">De quanto em quanto tempo se cobra?</h4>
        <Pastilhas rotulo="De quanto em quanto tempo se cobra" valor={o.periodicidade} opcoes={PERIODICIDADES} aoMudar={(v: Periodicidade) => mexer((x) => ({ ...x, periodicidade: v }))} className="w-full bg-[hsl(var(--cartao-dentro))] shadow-none" />
        <div aria-live="polite" className="flex flex-wrap items-baseline justify-between gap-x-4 rounded-3xl bg-secondary px-5 py-4 text-secondary-foreground">
          <span className="text-sm font-semibold">O cliente paga {cadaQuanto(o.periodicidade)}</span><span className="text-3xl font-bold tabular-nums">{dinheiro(paga)}</span>
          <span className="w-full text-sm">{dinheiro(t.preco * meses)}{o.iva_taxa > 0 ? ` mais IVA a ${o.iva_taxa}%` : ", sem IVA"}{antes && (antes.total !== paga || antes.periodicidade !== o.periodicidade) ? `. Na anterior pagava ${dinheiro(antes.total)} ${cadaQuanto(antes.periodicidade)}` : ""}</span>
        </div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-4">
          <Campo id={`${id}i`} rotulo="Começa a" className="col-span-2 sm:col-span-1"><Input id={`${id}i`} type="date" min={hoje} value={o.data_inicio} onChange={(e) => mexer((x) => ({ ...x, data_inicio: e.target.value }))} className="h-11" /></Campo>
          <Campo id={`${id}d`} rotulo="Duração"><Numero id={`${id}d`} rotulo="Duração" sufixo="meses" casas={0} min={1} max={60} valor={o.duracao_meses || null} aoMudar={(n) => mexer((x) => ({ ...x, duracao_meses: n ?? 0 }))} className="w-full [&_input]:pr-16" /></Campo>
          <Campo id={`${id}v`} rotulo="IVA"><NativeSelect id={`${id}v`} value={String(o.iva_taxa)} onValueChange={(v) => mexer((x) => ({ ...x, iva_taxa: Number(v) }))} options={[...(![23, 6, 0].includes(o.iva_taxa) ? [{ value: String(o.iva_taxa), label: `${o.iva_taxa}%` }] : []), { value: "23", label: "23%" }, { value: "6", label: "6%" }, { value: "0", label: "Sem IVA" }]} className="h-11" /></Campo>
          <Campo id={`${id}p`} rotulo="Resposta em"><Numero id={`${id}p`} rotulo="Dias para responder" sufixo="dias" casas={0} min={1} max={180} valor={o.validade_dias || null} aoMudar={(n) => mexer((x) => ({ ...x, validade_dias: n ?? 0 }))} className="w-full [&_input]:pr-14" /></Campo>
        </div>
        {acaba && o.data_inicio && o.data_inicio <= acaba ? <p className="px-1 text-sm text-muted-foreground">O contrato atual vai até {dataPorExtenso(acaba)}. O que ainda não foi pago acerta-se sozinho. Se já pagou dias depois deste, desconta-os.</p> : null}
      </section>
    </div>
  );
}
