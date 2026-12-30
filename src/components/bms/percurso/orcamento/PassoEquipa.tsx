// Um trabalho de uma só vez, primeira parte: o que se vai fazer, quem vai, quantas horas e em que dia. Mexe-se e a equipa aparece no desenho.
import { useEffect, useId, useRef } from "react";
import { CalendarDays, Clock, Plus, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/input";
import { SERVICOS, type Servico } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { dataPorExtenso } from "../../contratos/regrasContratos";
import { ASPETO_SERVICO, BotaoLigeiro, BotaoSecundario, CARTAO, Pastilhas, TOM, ordem } from "../../pecas";
import { nomeDiaSemana } from "../../tarefas/regrasTarefas";
import { atalhosDeDia, dinheiro } from "../regrasPercurso";
import { Boneco, CenaEquipa, FitaDoDia } from "./CenaEquipa";
import type { EquipaUnica, Orcamento, Unico } from "./contas";
import { Numero, Passador, type Mexer } from "./pecasOrcamento";
import { useVeCustos } from "./veCustos";
import { IDEIAS_TRABALHO, MAX_DIAS, MAX_EQUIPAS, MAX_PESSOAS, custoDaEquipa, diasDeTrabalho, equipaDaIdeia, equipaNova, fimDeSemana, genteDaEquipa, horarioDaEquipa, horasDaEquipa, horasPorExtenso, mudarEquipa, mudarUnico, resumirUnico, taxaDaEquipa } from "./unico";

const HORAS = [120, 240, 360, 480] as const;
const OPCOES_SERVICO = SERVICOS.map((s) => ({ id: s.id, nome: s.nome }));

export function PassoEquipa({ o, mexer, hoje, item }: { o: Orcamento & { unico: Unico }; mexer: Mexer; hoje: string; item?: string | null }) {
  const id = useId(), u = o.unico, r = resumirUnico(o), mudar = (f: (x: Unico) => Unico) => mexer((x) => mudarUnico(x, f));
  const dias = diasDeTrabalho(u.dia, Math.max(1, r.dias), u.fds), juntar = (e: EquipaUnica) => mudar((x) => ({ ...x, equipas: [...x.equipas, e] }));
  const ideias = (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {IDEIAS_TRABALHO.map((i, k) => (
        <button key={i.id} type="button" onClick={() => juntar(equipaDaIdeia(i))} style={ordem(k)} className={cn(CARTAO, "group bms-mola bms-levanta bms-entra flex min-h-40 flex-col justify-between gap-2 p-4 text-left")}>
          <Boneco servico={i.servico} i={k} className="h-16" /><span className="text-[15px] font-bold leading-snug">{i.nome}</span>
        </button>
      ))}
      <button type="button" onClick={() => juntar(equipaNova(o.servicos[0] ?? "limpeza"))} style={ordem(7)} className={cn("bms-mola bms-levanta bms-entra flex min-h-40 flex-col justify-between gap-2 rounded-[1.75rem] p-4 text-left", TOM.azul)}>
        <span className="grid h-14 w-14 place-items-center rounded-full bg-card"><Plus className="h-6 w-6" aria-hidden="true" /></span><span className="text-[15px] font-bold leading-snug">Outro trabalho</span>
      </button>
    </div>
  );
  if (!u.equipas.length) return <div className="space-y-5"><div><h3 className="text-2xl font-bold leading-tight">O que vamos fazer?</h3><p className="text-sm text-muted-foreground">Escolhe o mais parecido. Depois acertas tudo.</p></div>{ideias}</div>;
  return (
    <div className="space-y-6">
      <div><h3 className="text-2xl font-bold leading-tight">Quem vai, e quantas horas?</h3><p className="text-sm text-muted-foreground">As contas fazem-se sozinhas.</p></div>
      {u.equipas.map((e, k) => <CartaoEquipa key={e.id} o={o} e={e} i={k} marcada={item === e.id} mudar={(d) => mudar(mudarEquipa(e.id, d))} tirar={() => mudar((x) => ({ ...x, equipas: x.equipas.filter((y) => y.id !== e.id) }))} mexerTaxa={(n) => mudar(mudarEquipa(e.id, { custoHora: n }))} />)}
      {u.equipas.length < MAX_EQUIPAS ? <BotaoSecundario type="button" onClick={() => juntar(equipaNova(u.equipas[u.equipas.length - 1]!.servico))} className="w-full"><Plus className="h-4 w-4" aria-hidden="true" />Juntar outra equipa</BotaoSecundario> : null}
      <section aria-label="Quando" className={cn(CARTAO, "space-y-5 p-5 sm:p-6")}>
        <h4 className="flex items-center gap-3 text-lg font-bold"><span className={cn("grid h-10 w-10 place-items-center rounded-full", TOM.azul)}><CalendarDays className="h-5 w-5" aria-hidden="true" /></span>Em que dia?</h4>
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={`${id}d`} className="sr-only">Primeiro dia</label>
          <Input id={`${id}d`} type="date" min={hoje} value={u.dia} onChange={(e) => mudar((x) => ({ ...x, dia: e.target.value }))} className="h-12 w-44 font-bold" />
          {atalhosDeDia(hoje).map((a) => <button key={a.id} type="button" aria-pressed={u.dia === a.id} onClick={() => mudar((x) => ({ ...x, dia: a.id }))} className={cn("bms-mola min-h-11 rounded-full px-4 text-sm font-bold", u.dia === a.id ? "bg-primary text-primary-foreground" : "bg-[hsl(var(--botao-suave))]")}>{a.nome}</button>)}
        </div>
        {r.dias > 1 ? <Pastilhas rotulo="Fim de semana" valor={u.fds ? "sim" : "nao"} opcoes={[{ id: "nao", nome: "Só dias úteis" }, { id: "sim", nome: "Também ao fim de semana" }]} aoMudar={(v: "sim" | "nao") => mudar((x) => ({ ...x, fds: v === "sim" }))} className="w-full bg-[hsl(var(--cartao-dentro))] shadow-none" /> : null}
        {dias.length ? (
          <ul aria-label="Os dias de trabalho" className="flex flex-wrap gap-2">
            {dias.slice(0, 10).map((d, i) => <li key={d} style={ordem(i)} className={cn("bms-entra rounded-2xl px-3.5 py-2 text-sm font-semibold", fimDeSemana(d) ? TOM.aviso : TOM.menta)}><span className="font-bold">{nomeDiaSemana(d)}</span>, {dataPorExtenso(d)}</li>)}
            {dias.length > 10 ? <li className="self-center px-2 text-sm font-semibold text-muted-foreground">e mais {dias.length - 10} dias</li> : null}
          </ul>
        ) : null}
        {u.dia && fimDeSemana(u.dia) ? <p className="text-sm font-semibold text-muted-foreground">Começa ao fim de semana. Confirma que a equipa pode.</p> : null}
        <p className="text-sm text-muted-foreground">Quando o contrato ficar assinado, {r.tarefas === 1 ? "o trabalho entra" : `entram ${r.tarefas} tarefas`} na agenda, à espera de lhe{r.tarefas === 1 ? "" : "s"} dares técnico.</p>
      </section>
    </div>
  );
}

function CartaoEquipa({ o, e, i, marcada, mudar, tirar, mexerTaxa }: { o: Orcamento; e: EquipaUnica; i: number; marcada: boolean; mudar: (d: Partial<EquipaUnica>) => void; tirar: () => void; mexerTaxa: (n: number | null) => void }) {
  const id = useId(), caixa = useRef<HTMLElement>(null), custo = custoDaEquipa(o, e), taxa = taxaDaEquipa(o, e), ve = useVeCustos(), { Icone, tom } = ASPETO_SERVICO[e.servico];
  useEffect(() => { if (marcada) caixa.current?.scrollIntoView({ block: "center", behavior: "smooth" }); }, [marcada]);
  return (
    <section ref={caixa} aria-label={e.nome || "Equipa nova"} style={ordem(i)} className={cn(CARTAO, "bms-entra space-y-5 p-3 sm:p-4", marcada && "ring-[3px] ring-primary")}>
      <CenaEquipa servico={e.servico} pessoas={e.pessoas} hora={e.hora} />
      <div className="space-y-6 px-2 pb-3 sm:px-3">
        <div className="flex items-center gap-2">
          <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-full", TOM[tom])}><Icone className="h-5 w-5" aria-hidden="true" /></span>
          <Input aria-label="O que se vai fazer" autoFocus={!e.nome} value={e.nome} maxLength={160} placeholder="Ex.: Lavagem de vidros" onChange={(x) => mudar({ nome: x.target.value })} className="h-12 min-w-0 flex-1 text-lg font-bold md:text-lg" />
          <BotaoLigeiro type="button" aria-label={`Tirar: ${e.nome || "equipa"}`} onClick={tirar} className="w-11 shrink-0 px-0"><Trash2 className="h-4 w-4" aria-hidden="true" /></BotaoLigeiro>
        </div>
        <Pastilhas rotulo="Que serviço é" valor={e.servico} opcoes={OPCOES_SERVICO} aoMudar={(s: Servico) => mudar({ servico: s, custoHora: null })} className="w-full bg-[hsl(var(--cartao-dentro))] shadow-none" />
        <div className="grid gap-x-10 gap-y-5 sm:grid-cols-2">
          <div className="flex min-h-11 items-center justify-between gap-3"><span className="text-[15px] font-bold">Técnicos</span><Passador rotulo="Quantos técnicos vão" valor={e.pessoas} max={MAX_PESSOAS} aoMudar={(n) => mudar({ pessoas: n })} /></div>
          <div className="flex min-h-11 items-center justify-between gap-3"><span className="text-[15px] font-bold">Dias</span><Passador rotulo="Quantos dias" valor={e.dias} max={MAX_DIAS} aoMudar={(n) => mudar({ dias: n })} /></div>
        </div>
        <div className="space-y-3">
          <p id={`${id}h`} className="text-[15px] font-bold">Horas de cada um{e.dias > 1 ? ", por dia" : ""}</p>
          <div role="group" aria-labelledby={`${id}h`} className="flex flex-wrap items-center gap-2">
            {HORAS.map((m) => <button key={m} type="button" aria-pressed={e.min === m} aria-label={horasPorExtenso(m)} onClick={() => mudar({ min: m })} className={cn("bms-mola grid h-12 w-12 place-items-center rounded-full text-base font-bold tabular-nums", e.min === m ? "bg-primary text-primary-foreground" : "bg-[hsl(var(--botao-suave))]")}>{m / 60}</button>)}
            <Numero rotulo="Outras horas" sufixo="h" min={0.25} max={24} valor={e.min ? e.min / 60 : null} aoMudar={(n) => mudar({ min: n == null ? 0 : Math.round(n * 60) })} className="w-24" />
            <label className="ml-auto flex items-center gap-2 text-sm font-semibold max-sm:ml-0"><Clock className="h-4 w-4 text-muted-foreground" aria-hidden="true" />A partir das<Input type="time" value={e.hora} onChange={(x) => x.target.value && mudar({ hora: x.target.value })} className="h-12 w-28 font-bold" /></label>
          </div>
          <FitaDoDia hora={e.hora} min={e.min} />
        </div>
        <div className="space-y-3 rounded-3xl bg-[hsl(var(--cartao-dentro))] p-4 sm:p-5">
          <p aria-live="polite" className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1"><span className="text-[15px] font-bold">{e.min ? `${genteDaEquipa(e)}, ${horarioDaEquipa(e)}` : "Faltam as horas"}</span>{ve ? <span className="text-2xl font-bold tabular-nums">{custo == null ? "—" : dinheiro(custo)}</span> : null}</p>
          {ve ? <><div className="flex flex-wrap items-center justify-between gap-3 text-sm"><span className="text-muted-foreground">{horasPorExtenso(horasDaEquipa(e) * 60)} de trabalho, a este custo por hora</span><Numero rotulo="Custo de uma hora" sufixo="€" max={1000} fixo={e.custoHora != null} valor={taxa} aoMudar={mexerTaxa} className="w-28" /></div>
          {taxa == null ? <p className={cn("rounded-2xl px-4 py-3 text-sm font-semibold", TOM.aviso)}>Escreve quanto vos custa uma hora, com encargos.</p> : null}</> : null}
        </div>
      </div>
    </section>
  );
}
