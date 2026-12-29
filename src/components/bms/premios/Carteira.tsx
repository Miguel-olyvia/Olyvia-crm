// A carteira de cada um: o que tem por receber, o que já recebeu, o que vem a caminho e como ganhar mais. Só se vê a própria.
import { useId, useState } from "react";
import { Building2, ChevronRight, Trophy, UserRound } from "lucide-react";
import { cn } from "@/lib/utils";
import { Festa, useFesta } from "../jogo/Festa";
import { CARTAO, Pastilhas, TOM, Vazio, ordem } from "../pecas";
import { JanelaIndicar } from "./JanelaIndicar";
import { CartaoIndicacao, Contador, Moedas } from "./pecasPremios";
import { NIVEIS, dinheiro, nivel, premioDoCliente, somas, textoClienteRegra, totalPessoa, type MeusPremios, type NovaIndicacao, type RegrasPremios } from "./regrasPremios";

type Filtro = "todas" | "pessoa" | "cliente";

/** Quanto rende um cliente: mexe-se na mensalidade e vê-se logo. */
function Simulador({ regras }: { regras: RegrasPremios }) {
  const id = useId(), [mes, setMes] = useState(1000), da = premioDoCliente(regras, mes);
  if (da === null) return null;
  return (
    <section aria-label="Quanto rende um cliente" style={ordem(3)} className={cn(CARTAO, "bms-entra space-y-3 p-5")}>
      <label htmlFor={id} className="block text-[15px] font-semibold">Se o cliente pagar <b className="tabular-nums">{dinheiro(mes)}</b> por mês, ganhas</label>
      <p aria-live="polite" className="text-4xl font-bold tabular-nums text-[hsl(var(--bms-menta-t))]">{dinheiro(da)}</p>
      <input id={id} type="range" min={200} max={10000} step={100} value={mes} onChange={(e) => setMes(Number(e.target.value))} aria-valuetext={dinheiro(mes)} className="h-11 w-full cursor-pointer accent-[#4462ff]" />
    </section>
  );
}

/** `experimentar`: no exemplo de quem gere, o que se indica fica só no ecrã. */
export function Carteira({ dados: d, experimentar }: { dados: MeusPremios; experimentar?: (n: NovaIndicacao) => void }) {
  const [janela, setJanela] = useState<"pessoa" | "cliente" | null>(null), [filtro, setFiltro] = useState<Filtro>("todas"), { quando, festejar } = useFesta();
  const s = somas(d.indicacoes), n = nivel(d.indicacoes), r = d.regras, lista = d.indicacoes.filter((i) => filtro === "todas" || i.tipo === filtro), conta = (t: Filtro) => d.indicacoes.filter((i) => t === "todas" || i.tipo === t).length;
  if (!d.pessoa) return <Vazio titulo="A tua conta ainda não tem carteira" texto="Falta ligar a tua conta à tua ficha de colaborador. Fala com os recursos humanos." />;
  const formas = [
    { tipo: "pessoa" as const, Icone: UserRound, tom: TOM.lilas, titulo: "Indicar uma pessoa", ganha: `Até ${dinheiro(totalPessoa(r))}`, como: `${dinheiro(Number(r.pessoa_entrada))} quando assina, ${dinheiro(Number(r.pessoa_6m))} aos 6 meses e ${dinheiro(Number(r.pessoa_12m))} ao fim de 1 ano` },
    { tipo: "cliente" as const, Icone: Building2, tom: TOM.pessego, titulo: "Indicar um cliente", ganha: textoClienteRegra(r), como: "Ganhas quando o serviço começar" },
  ];
  return (
    <div className="space-y-6 text-left">
      <Festa quando={quando} />
      <section aria-label="O meu dinheiro" className="bms-entra relative overflow-hidden rounded-[2rem] bg-[#3450e6] p-6 text-white shadow-lg sm:p-8">
        <Moedas className="absolute right-4 top-5 sm:right-8 sm:top-8" />
        <p className="text-base font-semibold">Tens por receber</p>
        <Contador valor={s.ganho} className="mt-1 block text-5xl font-bold leading-none sm:text-6xl" />
        <dl className="mt-6 grid grid-cols-2 gap-3">
          <div className="rounded-3xl bg-white/15 px-4 py-3"><dt className="text-sm font-semibold">A caminho</dt><dd className="text-xl font-bold"><Contador valor={s.previsto} /></dd></div>
          <div className="rounded-3xl bg-white/15 px-4 py-3"><dt className="text-sm font-semibold">Já recebeste</dt><dd className="text-xl font-bold"><Contador valor={s.pago} /></dd></div>
        </dl>
      </section>

      {r.ativo ? (
        <div className="grid gap-4 md:grid-cols-2">
          {formas.map((f, i) => (
            <button key={f.tipo} type="button" onClick={() => setJanela(f.tipo)} style={ordem(i + 1)} className={cn(CARTAO, "bms-entra bms-mola bms-levanta flex w-full items-center gap-4 p-5 text-left")}>
              <span className={cn("grid h-16 w-16 shrink-0 place-items-center rounded-full", f.tom)}><f.Icone className="h-8 w-8" aria-hidden="true" /></span>
              <span className="min-w-0 flex-1"><span className="block text-lg font-bold leading-tight">{f.titulo}</span><span className="block text-[15px] font-bold text-primary">{f.ganha}</span><span className="block text-sm text-muted-foreground">{f.como}</span></span>
              <ChevronRight className="h-6 w-6 shrink-0 text-muted-foreground" aria-hidden="true" />
            </button>
          ))}
        </div>
      ) : <p className={cn("rounded-3xl p-4 font-semibold", TOM.aviso)}>Os prémios estão parados de momento. O que já ganhaste continua a contar.</p>}

      <div className="grid gap-4 md:grid-cols-2">
        <section aria-label="O meu nível" style={ordem(3)} className={cn(CARTAO, "bms-entra space-y-4 p-5")}>
          <div className="flex items-center gap-4">
            <span className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-[#ffd503] text-[#1b1d22]"><Trophy className="h-7 w-7" aria-hidden="true" /></span>
            <div className="min-w-0"><p className="text-sm font-semibold text-muted-foreground">O teu nível</p><p className="bms-titulo text-2xl font-semibold leading-tight">{n.nome}</p></div>
          </div>
          <div className="h-3 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label="Até ao nível seguinte" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(n.parte * 100)}><div className="h-full rounded-full bg-[#ffd503] transition-[width] duration-700" style={{ width: `${Math.max(n.parte * 100, 4)}%` }} /></div>
          <p className="text-[15px]">{n.seguinte ? <>Mais <b>{n.faltam}</b> {n.faltam === 1 ? "indicação que dê certo" : "indicações que deem certo"} e passas a <b>{n.seguinte}</b>.</> : <>Chegaste ao topo, com <b>{n.certas}</b> indicações certas.</>}</p>
          <p className="sr-only">Os níveis são {NIVEIS.map((x) => x.nome).join(", ")}.</p>
        </section>
        {r.ativo ? <Simulador regras={r} /> : null}
      </div>

      <section aria-label="As minhas indicações" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-2xl font-semibold">As minhas indicações</h2>
          {d.indicacoes.length > 1 ? <Pastilhas rotulo="Mostrar" valor={filtro} aoMudar={setFiltro} opcoes={[{ id: "todas", nome: "Todas", n: conta("todas") }, { id: "pessoa", nome: "Pessoas", n: conta("pessoa") }, { id: "cliente", nome: "Clientes", n: conta("cliente") }]} /> : null}
        </div>
        {lista.length ? <ul className="space-y-4">{lista.map((i, k) => <CartaoIndicacao key={i.id} i={i} ordem={k} />)}</ul>
          : <Vazio titulo={d.indicacoes.length ? "Ainda nenhuma deste tipo" : "Ainda não indicaste ninguém"} texto={r.ativo ? `Conheces alguém que quer trabalhar connosco, ou um prédio que precisa de ajuda? Por uma pessoa, recebes logo ${dinheiro(Number(r.pessoa_entrada))} quando ela assinar.` : undefined} />}
      </section>
      {janela ? <JanelaIndicar tipo={janela} regras={r} experimentar={experimentar} fechar={() => setJanela(null)} feito={() => { setJanela(null); setFiltro("todas"); festejar(); }} /> : null}
    </div>
  );
}
