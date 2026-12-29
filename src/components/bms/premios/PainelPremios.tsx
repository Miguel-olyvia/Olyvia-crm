// O painel dos prémios: o que falta decidir, quem tem a receber, quem mais traz e todas as indicações. Só abre a quem gere.
import { useState } from "react";
import { ChevronRight, SlidersHorizontal, Trophy } from "lucide-react";
import { useTodosPremios } from "@/hooks/bms/usePremiosBms";
import { cn } from "@/lib/utils";
import { Festa, useFesta } from "../jogo/Festa";
import { hoje } from "../contratos/regrasContratos";
import { BotaoPrincipal, BotaoSecundario, CARTAO, Carregando, ErroLeitura, Pastilhas, TOM, Vazio, ordem, type Tom } from "../pecas";
import { JanelaPagar, JanelaRegras, JanelaTratar } from "./JanelasPainel";
import { CabecaIndicacao, Contador } from "./pecasPremios";
import { classificacao, dinheiro, oQueFalta, pagoEm, porDecidir, porPagar, somas, textoClienteRegra, totalPessoa, type PorPagar } from "./regrasPremios";

type Filtro = "todas" | "pessoa" | "cliente" | "recusadas";
const LIMITE = 30;

export function PainelPremios() {
  const q = useTodosPremios(true), [regras, setRegras] = useState(false), [pagar, setPagar] = useState<PorPagar | null>(null), [aberta, setAberta] = useState<string | null>(null), [filtro, setFiltro] = useState<Filtro>("todas"), [todas, setTodas] = useState(false);
  const { quando, festejar } = useFesta();
  if (q.isLoading) return <Carregando />;
  if (!q.data) return q.error ? <div className="space-y-4"><ErroLeitura erro={q.error} /><BotaoSecundario onClick={() => void q.refetch()}>Tentar outra vez</BotaoSecundario></div> : <Carregando />;
  const l = q.data.indicacoes, r = q.data.regras, s = somas(l), decidir = l.filter(porDecidir), dever = porPagar(l), lugares = classificacao(l), ano = hoje().slice(0, 4), viva = l.find((i) => i.id === aberta);
  const da = (f: Filtro) => l.filter((i) => (f === "recusadas" ? i.recusada : !i.recusada && (f === "todas" || i.tipo === f))), lista = da(filtro);
  const caixas: { nome: string; valor: number; nota: string; tom: Tom }[] = [
    { nome: "Por pagar", valor: s.ganho, nota: dever.length ? `${dever.length} ${dever.length === 1 ? "pessoa" : "pessoas"}` : "Tudo pago", tom: s.ganho ? "aviso" : "ok" },
    { nome: "A caminho", valor: s.previsto, nota: "Se tudo correr bem", tom: "azul" },
    { nome: `Pago em ${ano}`, valor: pagoEm(l, ano), nota: "Registado aqui", tom: "menta" },
  ];
  return (
    <div className="space-y-8">
      <Festa quando={quando} />
      <section aria-label="Regras" className={cn(CARTAO, "bms-entra flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between")}>
        <p className="text-[15px] leading-relaxed">Por uma pessoa, até <b>{dinheiro(totalPessoa(r))}</b>. Por um cliente, {r.cliente_pct == null ? <b className="text-[hsl(var(--bms-rosa-t))]">falta definir a percentagem</b> : <b>{textoClienteRegra(r)}</b>}.{r.ativo ? "" : " Não se aceitam indicações novas."}</p>
        {r.cliente_pct == null ? <BotaoPrincipal onClick={() => setRegras(true)}><SlidersHorizontal className="h-5 w-5" aria-hidden="true" />Definir</BotaoPrincipal> : <BotaoSecundario onClick={() => setRegras(true)}><SlidersHorizontal className="h-5 w-5" aria-hidden="true" />Mudar as regras</BotaoSecundario>}
      </section>
      <dl className="grid gap-3 sm:grid-cols-3">
        {caixas.map((c, i) => (
          <div key={c.nome} style={ordem(i)} className={cn("bms-entra min-w-0 rounded-[1.75rem] px-5 py-4", TOM[c.tom])}>
            <dt className="text-sm font-semibold">{c.nome}</dt><dd className="text-2xl font-bold leading-tight"><Contador valor={c.valor} /></dd><dd className="text-sm font-medium">{c.nota}</dd>
          </div>
        ))}
      </dl>

      {decidir.length ? (
        <section aria-label="Por decidir" className="space-y-3"><h2 className="text-2xl font-semibold">Por decidir</h2>
          <ul className="grid gap-3 lg:grid-cols-2">{decidir.map((i, k) => (
            <li key={i.id} style={ordem(k)} className={cn("bms-entra flex flex-wrap items-center gap-3 rounded-[1.75rem] p-4 pl-5", TOM.aviso)}><span className="min-w-0 flex-1 basis-52"><span className="block break-words text-lg font-bold">{i.empresa ?? i.nome}</span><span className="block text-[15px]">{oQueFalta(i)}</span><span className="block text-sm">Indicado por {i.quem}</span></span><BotaoPrincipal className="max-sm:w-full" onClick={() => setAberta(i.id)}>Decidir</BotaoPrincipal></li>
          ))}</ul>
        </section>
      ) : null}

      <div className="grid items-start gap-6 lg:grid-cols-2">
        <section aria-label="A pagar" className={cn(CARTAO, "bms-entra space-y-4 p-5")}><h2 className="text-xl font-semibold">A pagar</h2>
          {dever.length ? <ul className="space-y-2">{dever.map((p) => (
            <li key={p.quem_id} className="flex flex-wrap items-center gap-3 rounded-3xl bg-[hsl(var(--cartao-dentro))] p-3 pl-4"><span className="min-w-0 flex-1 basis-40"><span className="block break-words font-semibold">{p.quem}</span><span className="block text-sm text-muted-foreground">{p.empresa}</span></span><b className="text-xl tabular-nums">{dinheiro(p.total)}</b><BotaoPrincipal onClick={() => setPagar(p)}>Pagar</BotaoPrincipal></li>
          ))}</ul> : <p className="text-[15px] text-muted-foreground">Ninguém tem prémios por receber.</p>}
        </section>
        <section aria-label="Quem mais traz" className={cn(CARTAO, "bms-entra space-y-4 p-5")}><h2 className="flex items-center gap-2 text-xl font-semibold"><Trophy className="h-6 w-6 text-[#b38600]" aria-hidden="true" />Quem mais traz</h2>
          {lugares.length ? <ol className="space-y-2">{lugares.slice(0, 5).map((p, k) => (
            <li key={p.quem_id} className="flex items-center gap-3 rounded-3xl bg-[hsl(var(--cartao-dentro))] p-3"><span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-full text-lg font-bold", k === 0 && p.certas ? "bg-[#ffd503] text-[#1b1d22]" : TOM.neutro)}>{k + 1}</span><span className="min-w-0 flex-1"><span className="block break-words font-semibold">{p.quem}</span><span className="block text-sm text-muted-foreground">{p.nivel} · {p.certas} de {p.feitas} {p.feitas === 1 ? "deu certo" : "deram certo"}</span></span><b className="shrink-0 tabular-nums">{dinheiro(p.rendeu)}</b></li>
          ))}</ol> : <p className="text-[15px] text-muted-foreground">Ainda ninguém indicou.</p>}
        </section>
      </div>

      <section aria-label="Todas as indicações" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-2xl font-semibold">Indicações</h2>
          {l.length ? <Pastilhas rotulo="Mostrar" valor={filtro} aoMudar={setFiltro} opcoes={[{ id: "todas", nome: "Todas", n: da("todas").length }, { id: "pessoa", nome: "Pessoas", n: da("pessoa").length }, { id: "cliente", nome: "Clientes", n: da("cliente").length }, ...(da("recusadas").length ? [{ id: "recusadas" as const, nome: "Recusadas", n: da("recusadas").length }] : [])]} /> : null}
        </div>
        {lista.length ? <ul className="grid gap-3 lg:grid-cols-2">{(todas ? lista : lista.slice(0, LIMITE)).map((i, k) => (
          <li key={i.id} style={ordem(Math.min(k, 10))} className="bms-entra"><button type="button" onClick={() => setAberta(i.id)} className={cn(CARTAO, "bms-mola bms-levanta flex h-full w-full items-center gap-2 p-4 text-left")}><span className="min-w-0 flex-1"><CabecaIndicacao i={i} /><span className="mt-2 block pl-[3.75rem] text-sm text-muted-foreground">Por {i.quem}</span></span><ChevronRight className="h-6 w-6 shrink-0 text-muted-foreground" aria-hidden="true" /></button></li>
        ))}</ul> : <Vazio titulo="Ainda não há indicações" texto="Quando um colega indicar uma pessoa ou um cliente, aparece aqui e recebes um aviso." />}
        {!todas && lista.length > LIMITE ? <BotaoSecundario onClick={() => setTodas(true)}>Ver todas ({lista.length})</BotaoSecundario> : null}
      </section>
      {regras ? <JanelaRegras regras={r} fechar={() => setRegras(false)} /> : null}
      {pagar ? <JanelaPagar p={pagar} fechar={() => setPagar(null)} feito={() => { setPagar(null); festejar(); }} /> : null}
      {viva ? <JanelaTratar key={viva.id} i={viva} fechar={() => setAberta(null)} /> : null}
    </div>
  );
}
