// O primeiro passo do orçamento: o edifício, o que lá há, e os serviços que o cliente quer.
import { CalendarHeart, Check, MapPin, Repeat, Ruler } from "lucide-react";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { SERVICOS, type Servico } from "@/lib/bms/tipos";
import { cn } from "@/lib/utils";
import { Predio } from "../../Predio";
import { ASPETO_SERVICO, BotaoSecundario, CARTAO, Campo, TOM, ordem } from "../../pecas";
import { dinheiro } from "../regrasPercurso";
import { metros } from "../regrasLevantamento";
import { descricaoAutomatica, incluidos, resumir, type Levantado, type Orcamento } from "./contas";
import { unicoAtivo } from "./unico";

const DITO: Record<Servico, string> = { limpeza: "As áreas e os m²", manutencao: "Os equipamentos", concierge: "Os postos e as horas" };

export function PassoEdificio({ semente, o, levantado, falta, rever, onde, tocar, cliente, modo, semUnica, levantar }: {
  /** Num orçamento livre: afinal, ver primeiro o edifício. */ levantar?: () => void;
  /** Entre uma avença e um trabalho de uma só vez. Falta ao mudar uma avença: essa continua a ser uma avença. */ modo?: (uma: boolean) => void; /** A base ainda não aceita os de uma só vez. */ semUnica: boolean;
  semente: string; o: Orcamento; levantado: Levantado | null; falta: string | null; rever?: () => void; /** Escolher o edifício de um trabalho de uma só vez. */ onde?: () => void; tocar: (s: Servico) => void;
  /** Só num negócio que ainda não tem cliente. */ cliente: { id: string; nome: string; opcoes: readonly { id: string; nome: string }[]; escolher: (id: string) => void; escrever: (n: string) => void } | null;
}) {
  const uma = unicoAtivo(o), m2 = levantado?.areas.reduce((t, a) => t + (a.m2 ?? 0), 0) ?? 0;
  const factos: [string, string][] = levantado ? [[String(levantado.areas.length), levantado.areas.length === 1 ? "área" : "áreas"], [m2 ? metros(m2) : "—", "no total"], [String(levantado.equipamentos.length), levantado.equipamentos.length === 1 ? "equipamento" : "equipamentos"], [String(levantado.postos.length), levantado.postos.length === 1 ? "posto" : "postos"]] : [];
  return (
    <div className="space-y-6">
      {modo ? <section aria-label="De quanto em quanto tempo" className="space-y-3">
        <h3 className="px-1 text-2xl font-bold leading-tight">É todos os meses, ou só desta vez?</h3>
        <div className="grid grid-cols-2 gap-3">
          {([[false, Repeat, "azul", "Todos os meses", "Avença, com rotinas"], [true, CalendarHeart, "pessego", "Uma só vez", "Um trabalho com dia marcado"]] as const).map(([v, Icone, tom, nome, dito], i) => (
            <button key={nome} type="button" aria-pressed={uma === v} onClick={() => modo(v)} style={ordem(i)} className={cn("bms-mola bms-levanta bms-entra relative flex min-h-36 flex-col justify-between gap-3 rounded-[1.75rem] bg-card p-4 text-left shadow-cartao sm:p-5", uma === v && "ring-[3px] ring-primary")}>
              <span className={cn("grid h-14 w-14 place-items-center rounded-full motion-safe:transition-transform motion-safe:duration-500", TOM[tom], uma === v && "scale-110 -rotate-6")}><Icone className="h-7 w-7" aria-hidden="true" /></span>
              <span><span className="block text-lg font-bold leading-tight">{nome}</span><span className="block text-sm text-muted-foreground">{dito}</span></span>
              <span aria-hidden="true" className={cn("absolute right-4 top-4 grid h-8 w-8 place-items-center rounded-full", uma === v ? "bg-primary text-primary-foreground" : "bg-muted")}>{uma === v ? <Check className="bms-salta h-4 w-4" /> : null}</span>
            </button>
          ))}
        </div>
        {uma && semUnica ? <p role="status" className={cn("rounded-3xl px-5 py-4 text-sm font-semibold", TOM.aviso)}>Podes preparar tudo, mas para enviar falta correr o SQL «BMG 58».</p> : null}
      </section> : null}
      {uma ? levantado ? (
        <section aria-label="O edifício" className={cn(CARTAO, "bms-entra flex flex-wrap items-center gap-4 p-4 sm:p-6")}>
          <Predio semente={semente} humor="feliz" className="h-16" />
          <div className="min-w-0 flex-1 basis-40"><p className="text-sm font-semibold text-muted-foreground">Onde é</p><h3 className="break-words text-xl font-bold leading-tight">{levantado.edificio || o.titulo}</h3></div>
          {onde ? <BotaoSecundario type="button" onClick={onde}><MapPin className="h-4 w-4" aria-hidden="true" />Mudar</BotaoSecundario> : null}
        </section>
      ) : (
        <section className={cn("bms-entra flex flex-wrap items-center gap-3 rounded-3xl px-5 py-4", TOM.aviso)}><p className="min-w-0 flex-1 basis-48 text-sm font-semibold">Falta dizer onde é. É para lá que os técnicos vão.</p>{onde ? <BotaoSecundario type="button" onClick={onde}><MapPin className="h-4 w-4" aria-hidden="true" />Dizer onde é</BotaoSecundario> : null}</section>
      ) : levantado ? (
        <section aria-label="O edifício" className={cn(CARTAO, "bms-entra p-4 sm:p-6")}>
          <div className="flex flex-wrap items-center gap-4">
            <Predio semente={semente} humor="feliz" className="h-20" />
            <div className="min-w-0 flex-1 basis-40"><p className="text-sm font-semibold text-muted-foreground">O edifício</p><h3 className="break-words text-2xl font-bold leading-tight">{levantado.edificio || o.titulo}</h3></div>
            {rever ? <BotaoSecundario type="button" onClick={rever}><Ruler className="h-4 w-4" aria-hidden="true" />{falta ? "Completar" : "Rever"}</BotaoSecundario> : null}
          </div>
          <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">{factos.map(([n, r], i) => <div key={r} className="bms-entra flex flex-col-reverse rounded-3xl bg-[hsl(var(--cartao-dentro))] px-4 py-3" style={ordem(i)}><dt className="text-sm text-muted-foreground">{r}</dt><dd className="text-xl font-bold tabular-nums">{n}</dd></div>)}</dl>
          {falta ? <p className={cn("mt-3 rounded-2xl px-4 py-3 text-sm font-semibold", TOM.aviso)}>{falta}</p> : null}
        </section>
      ) : o.livre ? <div className={cn("flex flex-wrap items-center gap-3 rounded-3xl py-3 pl-5 pr-3", TOM.azul)}><p className="min-w-0 flex-1 basis-56 text-sm font-semibold">Orçamento livre: escreves as linhas à mão. O edifício escolhe-se depois.</p>{levantar ? <BotaoSecundario type="button" onClick={levantar}><Ruler className="h-4 w-4" aria-hidden="true" />Fazer o levantamento</BotaoSecundario> : null}</div>
        : <p className={cn("rounded-3xl px-5 py-4 text-sm font-semibold", TOM.azul)}>Este negócio ainda não tem edifício. Podes orçamentar na mesma e escrever as linhas à mão.</p>}
      {uma ? null : <section aria-label="Os serviços" className="space-y-3">
        <h3 className="px-1 text-2xl font-bold leading-tight">Que serviços quer?</h3>
        <div className="grid gap-3 sm:grid-cols-3">
          {SERVICOS.map((s, i) => {
            const { Icone, tom } = ASPETO_SERVICO[s.id], sim = o.servicos.includes(s.id), l = sim ? incluidos(o, s.id) : [], r = resumir(o, l);
            return (
              <button key={s.id} type="button" aria-pressed={sim} onClick={() => tocar(s.id)} style={ordem(i)} className={cn("bms-mola bms-levanta bms-entra relative flex min-h-24 items-center gap-3 rounded-[1.75rem] bg-card p-4 text-left shadow-cartao sm:min-h-44 sm:flex-col sm:items-start sm:justify-between", sim && "ring-[3px] ring-primary")}>
                <span className={cn("grid h-14 w-14 shrink-0 place-items-center rounded-full", TOM[tom])}><Icone className="h-7 w-7" aria-hidden="true" /></span>
                <span className="min-w-0 flex-1 sm:flex-none"><span className="block text-lg font-bold">{s.nome}</span><span className="block text-sm text-muted-foreground">{sim ? descricaoAutomatica(o, s.id) || DITO[s.id] : DITO[s.id]}</span>{sim && r.preco ? <span className="block text-[15px] font-bold tabular-nums">{dinheiro(r.preco)} por mês</span> : null}</span>
                <span aria-hidden="true" className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-full sm:absolute sm:right-4 sm:top-4", sim ? "bg-primary text-primary-foreground" : "bg-muted")}>{sim ? <Check className="h-4 w-4" /> : null}</span>
              </button>
            );
          })}
        </div>
      </section>}
      {cliente ? (
        <section className={cn(CARTAO, "p-4 sm:p-5")}>
          <Campo id="or-cliente" rotulo="Para que cliente?">
            <NativeSelect id="or-cliente" value={cliente.id} onValueChange={cliente.escolher} options={[{ value: "", label: "Um cliente novo" }, ...cliente.opcoes.map((c) => ({ value: c.id, label: c.nome }))]} className="h-11" />
            {!cliente.id ? <Input aria-label="Nome do cliente novo" value={cliente.nome} maxLength={200} onChange={(e) => cliente.escrever(e.target.value)} className="mt-2 h-11" /> : null}
          </Campo>
        </section>
      ) : null}
    </div>
  );
}
