// As listas do Controlo de Gestão (24/12/2026): por empresa, por cliente, por pessoa, e o que aconteceu em cada dia do mês.
import { useState } from "react";
import { Link } from "react-router-dom";
import { Banknote, CalendarX2, Clock3, FileSignature, HandCoins, Search, Sparkles, Star, type LucideIcon } from "lucide-react";
import { Input } from "@/components/ui/input";
import { SERVICOS, type Servico } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { BotaoSecundario, CARTAO, Chip, TOM, ordem, type Tom } from "../pecas";
import { casaCom } from "../clientes/regrasClientes";
import { custoTexto, margemPorSaber, margemTexto, nomeDoMes, type Conta, type Mes } from "./contasGestao";
import { Contar, Par, Quadro, horas, inteiro, pct, tomDaMargem } from "./pecasGestao";
import type { Facto, TipoFacto, semanasDasPessoas } from "./pulsoGestao";

/** Quanto da receita vai para o trabalho; o resto é margem. */
function Barra({ c, i = 0 }: { c: Conta; i?: number }) {
  const p = c.receita > 0 ? Math.min(100, (c.custo / c.receita) * 100) : c.custo > 0 ? 100 : 0;
  return <span aria-hidden="true" className="bms-cresce flex h-3 gap-0.5 overflow-hidden rounded-full" style={ordem(i * 3)}><span className="rounded-l-full bg-[#E8743B] transition-[width] duration-700" style={{ width: `${p}%` }} /><span className="flex-1 rounded-r-full bg-[#4462FF]" /></span>;
}

export function Empresas({ m, alvo, abrir }: { m: Mes; alvo: number | null; abrir: (s: Servico) => void }) {
  const outro = m.porServico.get("outro");
  return (
    <section aria-label="Por empresa" className="space-y-3">
      <ul className="grid grid-cols-1 gap-3 md:grid-cols-3">
        {SERVICOS.map((s, i) => {
          const c = m.porServico.get(s.id);
          return (
            <li key={s.id} style={ordem(i)} className="bms-entra">
              <button type="button" onClick={() => abrir(s.id)} className={cn(CARTAO, "bms-mola bms-levanta h-full w-full space-y-3 p-5 text-left")}>
                <span className="flex items-start justify-between gap-2"><span className="min-w-0"><span className="block text-lg font-bold">{s.empresa}</span><span className="block text-sm text-muted-foreground">{s.nome}</span></span>
                  {c ? <Chip tom={tomDaMargem(c, alvo)}>{c.percentagem === null ? "Margem por saber" : `${pct(c.percentagem)} de margem`}</Chip> : null}</span>
                {c ? (
                  <>
                    <Contar valor={c.receita} escreve={inteiro} className="block text-3xl font-bold" />
                    {margemPorSaber(c) ? null : <Barra c={c} i={i} />}
                    <span className="grid grid-cols-2 gap-2 text-sm"><Par n="Custo" v={custoTexto(c, inteiro)} /><Par n="Margem" v={margemTexto(c, inteiro)} /></span>
                    <span className="block text-sm text-muted-foreground">{c.feitas === 1 ? "1 serviço feito" : `${c.feitas} serviços feitos`}{c.porFazer ? `, ${c.porFazer} por fazer` : ""}</span>
                  </>
                ) : <span className="block text-sm text-muted-foreground">Ainda sem contratos nem serviços neste mês.</span>}
              </button>
            </li>
          );
        })}
      </ul>
      {m.repartidas ? <p className="px-1 text-sm text-muted-foreground">Nos contratos em papel, que não dizem o valor de cada serviço, a avença divide-se pelas horas de cada um.</p> : null}
      {outro && outro.receita > 0 ? <p className="px-1 text-sm text-muted-foreground">Há mais {inteiro(outro.receita)} de receita que não se sabe de que empresa é: contratos ainda sem serviços marcados ou cobranças sem serviço indicado. Conta no total.</p> : null}
    </section>
  );
}

const MOSTRAR = 40;
export function Clientes({ m, alvo, nome }: { m: Mes; alvo: number | null; nome: (id: string) => string }) {
  const [texto, setTexto] = useState(""), [ate, setAte] = useState(MOSTRAR), todos = [...m.porCliente].sort(([, a], [, b]) => b.receita - a.receita || b.custo - a.custo), l = todos.filter(([id]) => casaCom(texto, [nome(id)]));
  if (!todos.length) return null;
  return (
    <Quadro titulo="Por cliente" nota={todos.length === 1 ? "1 cliente" : `${todos.length} clientes, do que paga mais ao que paga menos`} acao={todos.length > 8 ? <div className="relative w-full sm:w-64"><Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" /><Input value={texto} onChange={(e) => { setTexto(e.target.value); setAte(MOSTRAR); }} aria-label="Procurar cliente" placeholder="Procurar" className="h-11 rounded-full border-0 bg-[hsl(var(--cartao-dentro))] pl-10" /></div> : undefined}>
      <ul className="-mx-3 divide-y divide-border/50">
        {l.slice(0, ate).map(([id, c]) => (
          <li key={id}>
            <Link to={`/bmg/clientes/${id}?sep=contratos`} className="grid min-h-14 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 rounded-2xl p-3 hover:bg-muted/60 md:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))_9rem]">
              <span className="min-w-0 break-words font-bold">{nome(id)}</span>
              <span className="hidden text-sm md:block"><Par n="Receita" v={inteiro(c.receita)} /></span><span className="hidden text-sm md:block"><Par n="Custo" v={custoTexto(c, inteiro)} /></span><span className="hidden text-sm md:block"><Par n="Margem" v={margemTexto(c, inteiro)} /></span>
              <span className="justify-self-end"><Chip tom={tomDaMargem(c, alvo)}>{c.semCusto ? "Falta o custo" : c.semTrabalho ? "Sem serviços" : c.percentagem === null ? "Sem receita" : pct(c.percentagem)}</Chip></span>
              <span className="col-span-2 text-sm text-muted-foreground md:hidden">{inteiro(c.receita)} de receita, {margemPorSaber(c) ? "custo por saber" : `${inteiro(c.custo)} de custo`}</span>
            </Link>
          </li>
        ))}
      </ul>
      {!l.length ? <p className="text-[15px] text-muted-foreground">Nenhum cliente com esse nome.</p> : null}
      {l.length > ate ? <BotaoSecundario type="button" className="mt-3" onClick={() => setAte((n) => n + MOSTRAR)}>Mostrar mais ({l.length - ate})</BotaoSecundario> : null}
    </Quadro>
  );
}

export function Pessoas({ m, s }: { m: Mes; s: ReturnType<typeof semanasDasPessoas> }) {
  const max = Math.max(1, ...s.pessoas.flatMap((p) => p.semanas.map((x) => x.feito + x.marcado))), l = [...m.porPessoa.values()].sort((a, b) => b.minutos - a.minutos), feito = l.reduce((t, p) => t + p.minutos, 0), comCusto = l.filter((p) => p.custo !== null), min = comCusto.reduce((t, p) => t + p.minutos, 0);
  if (!s.pessoas.length) return <Quadro titulo="Quem fez o trabalho"><p className="text-[15px] text-muted-foreground">Ainda não há serviços feitos nem marcados neste mês.</p></Quadro>;
  return (
    <div className="space-y-6">
      <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {([["Pessoas no terreno", s.pessoas.length, String, "azul"], ["Horas feitas", feito, horas, "menta"], ["Horas por fazer", m.total.minutosPorFazer, horas, "lilas"], ["Custo médio por hora", min ? comCusto.reduce((t, p) => t + p.custo!, 0) / (min / 60) : null, (n: number) => `${n.toLocaleString("pt-PT", { maximumFractionDigits: 2 })} €`, "pessego"]] as [string, number | null, (n: number) => string, Tom][]).map(([n, v, f, tom], i) => <div key={n} className={cn("bms-entra rounded-[1.75rem] p-5", TOM[tom])} style={ordem(i)}><dt className="text-[13px] font-semibold">{n}</dt><dd className="text-2xl font-bold sm:text-3xl">{v === null ? "Por saber" : <Contar valor={v} escreve={n === "Pessoas no terreno" ? (x) => String(Math.round(x)) : f} />}</dd></div>)}
      </dl>
      <Quadro titulo="Semana a semana" nota="As horas de cada pessoa, pelos dias do mês. Quanto mais azul, mais horas. O que ainda não se fez tem um ponto.">
        <div className="-mx-2 overflow-x-auto px-2">
          <table className="w-full min-w-[34rem] border-separate border-spacing-1 text-sm">
            <thead><tr><th scope="col" className="text-left font-semibold text-muted-foreground">Pessoa</th>{s.semanas.map((x) => <th key={x} scope="col" className="w-[13%] font-semibold text-muted-foreground">{x}</th>)}<th scope="col" className="w-[13%] text-right font-semibold text-muted-foreground">Total</th></tr></thead>
            <tbody>{s.pessoas.map((p, i) => <tr key={p.id}><th scope="row" className="max-w-40 break-words py-1 pr-2 text-left font-bold">{p.nome}</th>{p.semanas.map((x) => { const v = x.feito + x.marcado, f = v / max; return <td key={x.n} className="p-0"><span className={cn("bms-salta relative grid h-11 place-items-center rounded-xl font-bold tabular-nums", !v && "bg-muted/60 text-muted-foreground")} style={{ ...ordem(i + x.n), ...(v ? { background: `rgba(68,98,255,${0.12 + f * 0.88})`, color: f > 0.5 ? "#fff" : "hsl(var(--foreground))" } : {}) }}>{v ? horas(v) : "0"}{x.marcado ? <><span aria-hidden="true" className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-current" /><span className="sr-only">, {horas(x.marcado)} por fazer</span></> : null}</span></td>; })}<td className="text-right font-bold tabular-nums">{horas(p.total)}</td></tr>)}</tbody>
          </table>
        </div>
      </Quadro>
      {l.length ? (
        <Quadro titulo="Quem fez o trabalho" nota="Só os serviços já feitos.">
          <ul className="-mx-3 divide-y divide-border/50">
            {l.map((p) => (
              <li key={p.id} className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-1 p-3">
                <span className="min-w-0 flex-1 basis-44"><span className="block break-words font-bold">{p.nome}</span><span className="block text-sm text-muted-foreground">{p.feitas === 1 ? "1 serviço" : `${p.feitas} serviços`} em {horas(p.minutos)}{p.custo === null ? ", sem custo por hora" : `, ${inteiro(p.custo)} de custo`}</span></span>
                <span className="flex flex-wrap gap-1.5">
                  {p.comHora ? <Chip tom={p.aHoras / p.comHora >= 0.9 ? "ok" : "aviso"}><Clock3 className="h-3 w-3" aria-hidden="true" />{pct((p.aHoras / p.comHora) * 100)} a horas</Chip> : null}
                  {p.estrelas !== null ? <Chip tom="aviso"><Star className="h-3 w-3 fill-current" aria-hidden="true" />{p.estrelas.toLocaleString("pt-PT", { maximumFractionDigits: 1 })}<span className="sr-only"> de 5 estrelas</span></Chip> : null}
                </span>
              </li>
            ))}
          </ul>
        </Quadro>
      ) : null}
    </div>
  );
}

const ASPETO: Record<TipoFacto, { I: LucideIcon; tom: Tom }> = { comeca: { I: FileSignature, tom: "azul" }, acaba: { I: CalendarX2, tom: "alerta" }, cobrado: { I: HandCoins, tom: "pessego" }, pago: { I: Banknote, tom: "ok" }, servicos: { I: Sparkles, tom: "lilas" }, estrelas: { I: Star, tom: "aviso" } };
function frase(f: Facto, nome: (id: string) => string): string {
  const quem = f.cliente ? nome(f.cliente) : "", v = f.valor ? inteiro(f.valor) : null;
  return f.tipo === "comeca" ? `Começou o contrato de ${quem}${v ? `, ${v} por mês` : ""}` : f.tipo === "acaba" ? `Acabou o contrato de ${quem}${v ? `, eram ${v} por mês` : ""}` : f.tipo === "cobrado" ? `Cobrança de ${v ?? "0 €"} a ${quem}` : f.tipo === "pago" ? `${quem} pagou ${v ?? "0 €"}`
    : f.tipo === "servicos" ? (f.n === 1 ? "1 serviço feito" : `${f.n} serviços feitos`) : `${f.n === 1 ? "Uma avaliação" : `${f.n} avaliações`}: ${f.valor!.toLocaleString("pt-PT", { maximumFractionDigits: 1 })} em 5`;
}
const DIAS_A_VISTA = 6;
export function Historia({ dias, nome, mes }: { dias: readonly { dia: string; factos: readonly Facto[] }[]; nome: (id: string) => string; mes: string }) {
  const [tudo, setTudo] = useState(false);
  if (!dias.length) return <p className="text-[15px] text-muted-foreground">Não há nada registado em {nomeDoMes(mes)}.</p>;
  return (
    <>
      <ol className="space-y-4">
        {(tudo ? dias : dias.slice(0, DIAS_A_VISTA)).map(({ dia, factos }, i) => (
          <li key={dia} className="bms-entra flex gap-4" style={ordem(i)}>
            <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-[hsl(var(--cartao-dentro))] text-center leading-none"><span><b className="block text-xl tabular-nums">{Number(dia.slice(8))}</b><span className="text-xs text-muted-foreground">{nomeDoMes(dia.slice(0, 7)).slice(0, 3)}</span></span></span>
            <ul className="min-w-0 flex-1 space-y-1.5 pt-0.5">
              {factos.slice(0, 5).map((f, j) => { const { I, tom } = ASPETO[f.tipo]; return <li key={j} className="flex items-center gap-2.5 text-[15px]"><span aria-hidden="true" className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-full", TOM[tom])}><I className="h-4 w-4" /></span><span className="min-w-0 break-words">{frase(f, nome)}</span></li>; })}
              {factos.length > 5 ? <li className="pl-10 text-sm text-muted-foreground">E mais {factos.length - 5} neste dia</li> : null}
            </ul>
          </li>
        ))}
      </ol>
      {dias.length > DIAS_A_VISTA ? <BotaoSecundario type="button" className="mt-4" onClick={() => setTudo((x) => !x)}>{tudo ? "Mostrar menos" : `Ver os ${dias.length} dias`}</BotaoSecundario> : null}
    </>
  );
}
