// Um trabalho de uma só vez, terceira parte: para onde vai o dinheiro, quanto fica, e o preço que o cliente paga uma vez.
import { useId } from "react";
import { NativeSelect } from "@/components/ui/native-select";
import { cn } from "@/lib/utils";
import { dataPorExtenso } from "../../contratos/regrasContratos";
import { CARTAO, Campo, ordem } from "../../pecas";
import { comIva, dinheiro } from "../regrasPercurso";
import type { Orcamento, Passo, Unico } from "./contas";
import { BarraMargem, Numero, type Mexer } from "./pecasOrcamento";
import { useVeCustos } from "./veCustos";
import { diasParaResponder, margemAVista, mudarUnico, resumirUnico } from "./unico";

const CORES = { gente: "#5A74F5", consumiveis: "#1FA37A", equipamento: "#E07A3F", ganho: "#8B63E8" } as const;

export function PassoPreco({ o, hoje, mexer, abrir, antes }: { o: Orcamento & { unico: Unico }; hoje: string; mexer: Mexer; abrir: (p: Passo) => void; /** Quanto pagava na proposta anterior, com IVA. */ antes: number | null }) {
  const ve = useVeCustos(), id = useId(), dias = diasParaResponder(o, hoje), u = o.unico, r = resumirUnico(o), total = comIva(r.preco, o.iva_taxa), mudar = (f: (x: Unico) => Unico) => mexer((x) => mudarUnico(x, f));
  const partes: { id: keyof typeof CORES; nome: string; v: number; ir?: Passo }[] = [{ id: "gente", nome: "Técnicos", v: r.gente, ir: "equipa" }, { id: "consumiveis", nome: "O que se gasta", v: r.consumiveis, ir: "material" }, { id: "equipamento", nome: "Equipamento", v: r.equipamento, ir: "material" }, { id: "ganho", nome: r.ganho < 0 ? "Perde-se" : "Fica connosco", v: r.ganho }];
  const largura = Math.max(r.preco, r.custo) || 1;
  return (
    <div className="space-y-6">
      <div><h3 className="text-2xl font-bold leading-tight">Quanto pedimos?</h3><p className="text-sm text-muted-foreground">{ve ? "Arrasta a margem ou escreve o preço. O cliente só vê o preço." : "Já vem feito pelas horas e pelo material. Podes escrever outro."}</p></div>
      <section aria-label="O preço" className={cn(CARTAO, "space-y-6 p-5 sm:p-7")}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <label htmlFor={`${id}p`} className="text-lg font-bold">Preço, sem IVA</label>
          <Numero id={`${id}p`} rotulo="Preço, sem IVA" sufixo="€" fixo={u.preco != null} valor={r.preco || null} aoMudar={(n) => mudar((x) => ({ ...x, preco: n }))} className="w-44 [&_input]:h-14 [&_input]:text-2xl md:[&_input]:text-2xl" />
        </div>
        {ve ? <><div aria-hidden="true" className="flex h-9 gap-0.5 overflow-hidden rounded-full bg-[hsl(var(--botao-suave))]">
          {partes.filter((p) => p.v > 0).map((p) => <span key={p.id} className="h-full first:rounded-l-full last:rounded-r-full motion-safe:transition-[width] motion-safe:duration-500" style={{ width: `${(p.v / largura) * 100}%`, background: CORES[p.id] }} />)}
        </div>
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {partes.map((p, i) => {
            const dentro = <><span className="flex items-center gap-2 text-sm text-muted-foreground"><span aria-hidden="true" className="h-3 w-3 shrink-0 rounded-full" style={{ background: CORES[p.id] }} />{p.nome}</span><span className={cn("block text-xl font-bold tabular-nums", p.v < 0 && "text-destructive")}>{dinheiro(Math.abs(p.v))}</span></>, c = "block h-full w-full rounded-3xl bg-[hsl(var(--cartao-dentro))] px-4 py-3 text-left";
            return <li key={p.id} style={ordem(i)} className="bms-entra">{p.ir ? <button type="button" onClick={() => abrir(p.ir!)} aria-label={`${p.nome}: ${dinheiro(p.v)}. Mudar`} className={cn("bms-mola", c)}>{dentro}</button> : <div className={c}>{dentro}</div>}</li>;
          })}
        </ul>
        <BarraMargem valor={r.semCusto && u.preco != null ? null : Math.round(margemAVista(o))} disabled={!r.custo} aoMudar={(m) => mudar((x) => ({ ...x, margem: m, preco: null }))} />
        {r.semCusto ? <p className="text-sm font-semibold text-muted-foreground">{r.semCusto === 1 ? "Há uma coisa ainda sem custo." : `Há ${r.semCusto} coisas ainda sem custo.`} Por isso a margem não é certa.</p> : null}</> : null}
      </section>
      <section aria-label="O pagamento" className={cn(CARTAO, "space-y-5 p-5 sm:p-6")}>
        <div aria-live="polite" className="flex flex-wrap items-baseline justify-between gap-x-4 rounded-3xl bg-secondary px-5 py-4 text-secondary-foreground">
          <span className="text-sm font-semibold">O cliente paga uma só vez</span><span className="text-3xl font-bold tabular-nums">{dinheiro(total)}</span>
          <span className="w-full text-sm">{dinheiro(r.preco)}{o.iva_taxa > 0 ? ` mais IVA a ${o.iva_taxa}%` : ", sem IVA"}{antes != null && antes !== total ? `. Na anterior pagava ${dinheiro(antes)}` : ""}</span>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:max-w-md">
          <Campo id={`${id}v`} rotulo="IVA"><NativeSelect id={`${id}v`} value={String(o.iva_taxa)} onValueChange={(v) => mexer((x) => ({ ...x, iva_taxa: Number(v) }))} options={[{ value: "23", label: "23%" }, { value: "6", label: "6%" }, { value: "0", label: "Sem IVA" }]} className="h-11" /></Campo>
          <Campo id={`${id}r`} rotulo="Resposta em"><Numero id={`${id}r`} rotulo="Dias para responder" sufixo="dias" casas={0} min={1} max={180} valor={dias || null} aoMudar={(n) => mexer((x) => ({ ...x, validade_dias: n ?? 0 }))} className="w-full [&_input]:pr-14" /></Campo>
        </div>
        {dias < o.validade_dias ? <p className="text-sm text-muted-foreground">O cliente responde até à véspera, porque o trabalho é a {dataPorExtenso(u.dia)}.</p> : null}
      </section>
    </div>
  );
}
