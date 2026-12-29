// «Cold calls» (29/12/2026): quem ligar a seguir, a lista toda e a procura no Apollo. Quem tem interesse passa a lead no Pipeline.
import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ChevronRight, Phone, PhoneOff, Plus, Search, SkipForward } from "lucide-react";
import { Input } from "@/components/ui/input";
import { useEscopoBms } from "@/hooks/bms/useBms";
import { useEstadoFrios, useFrios, useTelemoveisAChegar } from "@/hooks/bms/useColdCallsBms";
import { cn } from "@/lib/utils";
import { hoje as diaDeHoje } from "../contratos/regrasContratos";
import { Festa, useFesta } from "../jogo/Festa";
import { BotaoLigeiro, BotaoPrincipal, BotaoSecundario, CARTAO, Cabecalho, Carregando, Chip, ErroLeitura, Pastilhas, TOM, Vazio, ordem } from "../pecas";
import { Contacto } from "./Contacto";
import { JanelaEditarFrio, JanelaFrio, JanelaLimite } from "./JanelasFrio";
import { ProcurarApollo } from "./ProcurarApollo";
import { META_DIA, NOME_ESTADO, gruposFrios, notaDaData, numeroDe, procurarFrios, type Frio, type GrupoFrio, type ResultadoFrio } from "./regrasColdCalls";

type Vista = "ligar" | "lista" | "procurar";
const VISTAS: readonly Vista[] = ["ligar", "lista", "procurar"], LIMITE = 50;

function LinhaFrio({ f, i, abrir }: { f: Frio; i: number; abrir: () => void }) {
  const n = numeroDe(f), data = notaDaData(f, diaDeHoje());
  return (
    <li style={ordem(Math.min(i, 10))} className="bms-entra">
      <button type="button" onClick={abrir} className={cn(CARTAO, "bms-mola bms-levanta flex h-full w-full items-center gap-4 p-4 text-left")}>
        <span className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-full", n ? TOM.menta : TOM.neutro)}>{n ? <Phone className="h-5 w-5" aria-hidden="true" /> : <PhoneOff className="h-5 w-5" aria-hidden="true" />}</span>
        <span className="min-w-0 flex-1"><span className="block break-words text-lg font-bold leading-tight">{f.nome}</span><span className="block break-words text-[15px] text-muted-foreground">{[f.cargo, f.empresa].filter(Boolean).join(" · ")}</span><span className="mt-1.5 flex flex-wrap gap-1.5"><Chip tom={NOME_ESTADO[f.estado].tom}>{NOME_ESTADO[f.estado].nome}</Chip>{data ? <Chip>{data}</Chip> : null}{n ? null : <Chip>Sem número</Chip>}</span></span>
        <ChevronRight className="h-6 w-6 shrink-0 text-muted-foreground" aria-hidden="true" />
      </button>
    </li>
  );
}

/** O ritmo do dia: quantas chamadas já se registaram. */
function Ritmo({ n }: { n: number }) {
  const parte = Math.min(1, n / META_DIA), c = 2 * Math.PI * 42;
  return (
    <div className={cn(CARTAO, "bms-entra flex items-center gap-4 p-5")}>
      <svg viewBox="0 0 100 100" className="h-20 w-20 shrink-0 -rotate-90" aria-hidden="true"><circle cx="50" cy="50" r="42" fill="none" strokeWidth="12" className="stroke-muted" /><circle cx="50" cy="50" r="42" fill="none" strokeWidth="12" strokeLinecap="round" strokeDasharray={`${c * parte} ${c}`} className="stroke-[hsl(var(--bms-verde))] transition-[stroke-dasharray] duration-700" /></svg>
      <p><b className="block text-3xl leading-none tabular-nums">{n}</b><span className="text-[15px]">{n === 1 ? "chamada hoje" : "chamadas hoje"}</span><span className="block text-sm text-muted-foreground">{n >= META_DIA ? "Meta do dia feita!" : `Meta: ${META_DIA}`}</span></p>
    </div>
  );
}

export function PaginaColdCalls() {
  const { ehMae, pronto } = useEscopoBms(), q = useFrios(), temSql = !!q.data, est = useEstadoFrios(temSql), chegadas = useTelemoveisAChegar(q.data ?? []), [params, setParams] = useSearchParams(), { quando, festejar } = useFesta();
  const [saltados, setSaltados] = useState<string[]>([]), [aberto, setAberto] = useState<string | null>(null), [novo, setNovo] = useState(false), [limite, setLimite] = useState(false), [texto, setTexto] = useState(""), [grupo, setGrupo] = useState<GrupoFrio>("hoje"), [todos, setTodos] = useState(false), [lead, setLead] = useState<string | null>(null);
  if (!pronto) return <Carregando />;
  if (!ehMae) return <Vazio titulo="As cold calls são da BMG Services." />;
  if (q.data === null) return <Vazio titulo="Falta ligar as cold calls" texto="Assim que o SQL «BMG 56» correr na base, a lista abre aqui." />;
  if (!q.data) return q.error ? <div className="space-y-4"><ErroLeitura erro={q.error} /><BotaoSecundario onClick={() => void q.refetch()}>Tentar outra vez</BotaoSecundario></div> : <Carregando />;
  const hoje = diaDeHoje(), g = gruposFrios(q.data, hoje), v = params.get("v") as Vista, vista: Vista = VISTAS.includes(v) ? v : q.data.length ? "ligar" : "procurar", ir = (x: Vista) => setParams({ v: x }, { replace: true });
  // os que se saltaram voltam no fim da fila
  const fila = [...g.hoje.filter((f) => !saltados.includes(f.id)), ...saltados.flatMap((id) => g.hoje.filter((f) => f.id === id))], agora = fila[0], viva = q.data.find((f) => f.id === aberto), achados = procurarFrios(texto.trim() ? q.data : g[grupo], texto);
  const feito = (f: Frio) => (r: ResultadoFrio) => { setAberto(null); setSaltados((l) => l.filter((x) => x !== f.id)); setLead(r === "interessado" ? f.empresa ?? f.nome : null); if (r === "interessado") festejar(); else if ((est.data?.hoje ?? 0) + 1 === META_DIA) festejar(); window.scrollTo({ top: 0 }); };
  return (
    <div className="space-y-6">
      <Festa quando={quando} />
      <Cabecalho titulo="Cold calls" descricao="Liga, diz como correu, e passa ao seguinte." acoes={<BotaoSecundario onClick={() => setNovo(true)}><Plus className="h-5 w-5" aria-hidden="true" />Novo contacto</BotaoSecundario>} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Pastilhas rotulo="Ver" valor={vista} aoMudar={ir} opcoes={[{ id: "ligar", nome: "Ligar", n: g.hoje.length }, { id: "lista", nome: "Lista", n: q.data.length }, { id: "procurar", nome: "Procurar" }]} />
        {est.data ? <BotaoLigeiro disabled={!est.data.pode_limite} onClick={() => setLimite(true)} className="tabular-nums disabled:opacity-100">Apollo: {est.data.gastos} de {est.data.limite} créditos</BotaoLigeiro> : est.error ? <BotaoLigeiro onClick={() => void est.refetch()}>Não se leram os créditos. Tentar outra vez</BotaoLigeiro> : null}
      </div>
      {lead ? <p role="status" className={cn("bms-entra flex flex-wrap items-center justify-between gap-3 rounded-3xl p-4 pl-5 text-lg font-bold", TOM.ok)}>«{lead}» já é uma lead!<BotaoPrincipal asChild><Link to="/bmg/pipeline">Abrir o Pipeline</Link></BotaoPrincipal></p> : null}

      {vista === "ligar" ? (
        agora ? (
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
            <article key={agora.id} className={cn(CARTAO, "bms-entra p-5 sm:p-7")}>
              <Contacto f={agora} estado={est.data} chegadas={chegadas} feito={feito(agora)} />
              {fila.length > 1 ? <BotaoLigeiro className="mt-4 w-full" onClick={() => setSaltados((l) => [...l.filter((x) => x !== agora.id), agora.id])}><SkipForward className="h-5 w-5" aria-hidden="true" />Saltar por agora</BotaoLigeiro> : null}
            </article>
            <aside className="space-y-4"><Ritmo n={est.data?.hoje ?? 0} />
              {fila.length > 1 ? <section aria-label="A seguir" className={cn(CARTAO, "space-y-2 p-5")}><h2 className="text-lg font-semibold">A seguir</h2><ul className="space-y-1">{fila.slice(1, 6).map((f) => <li key={f.id}><button type="button" onClick={() => setAberto(f.id)} className="bms-mola min-h-12 w-full rounded-2xl px-3 py-2 text-left hover:bg-muted"><span className="block break-words font-semibold leading-tight">{f.nome}</span><span className="block text-sm text-muted-foreground">{f.empresa}</span></button></li>)}</ul></section> : null}
            </aside>
          </div>
        ) : <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]"><Vazio titulo="Não há mais ninguém para hoje" texto={g.sem_numero.length ? `Há ${g.sem_numero.length} na lista sem número. Pede o contacto ao Apollo ou procura mais pessoas.` : "Procura mais pessoas no Apollo."} acao={<div className="flex flex-wrap justify-center gap-2">{g.sem_numero.length ? <BotaoSecundario onClick={() => { setGrupo("sem_numero"); ir("lista"); }}>Ver os sem número</BotaoSecundario> : null}<BotaoPrincipal onClick={() => ir("procurar")}><Search className="h-5 w-5" aria-hidden="true" />Procurar</BotaoPrincipal></div>} /><Ritmo n={est.data?.hoje ?? 0} /></div>
      ) : vista === "lista" ? (
        <section aria-label="Lista" className="space-y-4">
          <div className="relative max-w-md"><Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" /><Input aria-label="Procurar na lista" placeholder="Nome, empresa ou cidade" value={texto} onChange={(e) => setTexto(e.target.value)} className="h-12 rounded-full bg-card pl-12" /></div>
          {texto.trim() ? null : <Pastilhas rotulo="Mostrar" valor={grupo} aoMudar={(x) => { setGrupo(x); setTodos(false); }} opcoes={[{ id: "hoje", nome: "Hoje", n: g.hoje.length }, { id: "depois", nome: "Depois", n: g.depois.length }, { id: "sem_numero", nome: "Sem número", n: g.sem_numero.length }, { id: "fechados", nome: "Fechados", n: g.fechados.length }]} />}
          {achados.length ? <ul className="grid gap-3 lg:grid-cols-2">{(todos ? achados : achados.slice(0, LIMITE)).map((f, i) => <LinhaFrio key={f.id} f={f} i={i} abrir={() => setAberto(f.id)} />)}</ul> : <Vazio titulo="Ninguém aqui" texto={texto.trim() ? "Não há ninguém na lista com esse nome." : undefined} />}
          {!todos && achados.length > LIMITE ? <BotaoSecundario onClick={() => setTodos(true)}>Ver todos ({achados.length})</BotaoSecundario> : null}
        </section>
      ) : <ProcurarApollo aoJuntar={() => { setGrupo("sem_numero"); ir("lista"); }} />}

      {novo ? <JanelaEditarFrio frio={null} fechar={() => setNovo(false)} /> : null}
      {viva ? <JanelaFrio f={viva} estado={est.data} chegadas={chegadas} fechar={() => setAberto(null)} feito={feito(viva)} /> : null}
      {limite && est.data ? <JanelaLimite estado={est.data} fechar={() => setLimite(false)} /> : null}
    </div>
  );
}
