// O pulso (24/12/2026): um edifício vivo que mostra como a casa está, com um arco por cada um dos cinco números à volta. O título é sempre o
// pior facto. A cor nunca vai sozinha: cada estado tem ícone e nome.
import { ArrowRight, CalendarClock, MessageCircleQuestion, PartyPopper, Presentation } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";
import { Predio, type Humor } from "../Predio";
import { BotaoPrincipal, BotaoSecundario, CARTAO, TOM, ordem } from "../pecas";
import { margemPorSaber, type Decisao, type Mes } from "./contasGestao";
import { contaDoMapa, quantosDoMapa, type Mapa } from "./mapaOrcamento";
import { COR, ChipEstado, Contar, FUNDO, Faisca, Quadro, escrever, inteiro, pct } from "./pecasGestao";
import { NOME_ESTADO, estadoGeral, fraseDaCasa, type Estado, type Numero, type Ponto, type Separador } from "./pulsoGestao";

const HUMOR: Record<Estado, Humor> = { ok: "feliz", aviso: "assim", alerta: "triste", neutro: "dorme" };
/** Quanto pior, mais depressa bate. */
const BATE: Record<Estado, string> = { ok: "3.4s", aviso: "2.4s", alerta: "1.6s", neutro: "5s" };
const R = 128, ARCO = 60;
const em = (graus: number, r = R): [number, number] => { const a = ((graus - 90) * Math.PI) / 180; return [160 + r * Math.cos(a), 160 + r * Math.sin(a)]; };
const arco = (meio: number): string => { const [x1, y1] = em(meio - ARCO / 2), [x2, y2] = em(meio + ARCO / 2); return `M${x1} ${y1}A${R} ${R} 0 0 1 ${x2} ${y2}`; };

export function Orbe({ numeros, className }: { numeros: readonly Numero[]; className?: string }) {
  const e = estadoGeral(numeros);
  return (
    <div role="img" aria-label={`Como está a casa: ${NOME_ESTADO[e]}. ${numeros.map((n, i) => `${i + 1}, ${n.nome}: ${NOME_ESTADO[n.estado]}`).join(". ")}.`} className={cn("relative mx-auto aspect-square w-full", className)} style={{ "--bate": BATE[e] } as React.CSSProperties}>
      <svg viewBox="0 0 320 320" aria-hidden="true" className="absolute inset-0 h-full w-full overflow-visible">
        <circle cx="160" cy="160" r="72" fill={COR[e]} fillOpacity=".28" className="bms-anel" />
        <circle cx="160" cy="160" r="72" fill={COR[e]} fillOpacity=".28" className="bms-anel" style={{ animationDelay: "calc(var(--bate) / 2)" }} />
        <circle cx="160" cy="160" r="98" fill="hsl(var(--card))" fillOpacity=".78" />
        {numeros.map((n, i) => {
          const meio = i * 72, [x, y] = em(meio);
          return (
            <g key={i}>
              <path d={arco(meio)} fill="none" stroke="hsl(var(--card))" strokeOpacity=".8" strokeWidth="20" strokeLinecap="round" />
              <path d={arco(meio)} fill="none" stroke={COR[n.estado]} strokeWidth="14" strokeLinecap="round" pathLength={100} strokeDasharray="100" className="bms-desenha" style={ordem(i)} />
              <circle cx={x} cy={y} r="15" fill="hsl(var(--card))" stroke={COR[n.estado]} strokeWidth="3" /><text x={x} y={y + 5} textAnchor="middle" fontSize="15" fontWeight="800" fill="hsl(var(--foreground))">{i + 1}</text>
            </g>
          );
        })}
      </svg>
      <span aria-hidden="true" className="bms-bate absolute inset-0 grid place-items-center"><Predio semente="bmg-3" humor={HUMOR[e]} className="h-[41%]" /></span>
    </div>
  );
}

/** Um número abre o separador dele, ou a página onde se trata. */
function Cartao({ n, ir, children }: { n: Numero; ir: (s: Separador) => void; children: ReactNode }) {
  const c = "bms-mola bms-levanta flex h-full w-full flex-col items-start gap-1.5 rounded-3xl bg-card/95 p-4 text-left shadow-cartao";
  return n.para ? <Link to={n.para} title={n.regra} className={c}>{children}</Link> : <button type="button" onClick={() => ir(n.ir)} title={n.regra} className={c}>{children}</button>;
}

export function Heroi({ numeros, pontos, dia, simulado, ir, apresentar, perguntar, historia }: {
  numeros: readonly Numero[]; pontos: readonly Ponto[]; dia: string; simulado: boolean; ir: (s: Separador) => void; apresentar: () => void; perguntar: () => void; historia: () => void;
}) {
  const e = estadoGeral(numeros), quantos = (["alerta", "aviso", "ok", "neutro"] as const).map((x) => [x, numeros.filter((n) => n.estado === x).length] as const).filter(([, n]) => n);
  return (
    <section aria-labelledby="pulso-titulo" className="bms-entra relative isolate overflow-hidden rounded-[2rem] p-4 shadow-cartao sm:p-7" style={{ backgroundColor: FUNDO[e], "--bate": BATE[e] } as React.CSSProperties}>
      <span aria-hidden="true" className="bms-nuvem pointer-events-none absolute -inset-1/3 -z-10 blur-3xl" style={{ background: `radial-gradient(34% 34% at 24% 34%, hsl(var(--card) / .95), transparent 70%), radial-gradient(28% 30% at 78% 24%, hsl(var(--bms-lilas) / .9), transparent 70%), radial-gradient(38% 38% at 70% 84%, hsl(var(--bms-pessego) / .95), transparent 72%)` }} />
      <div className="grid items-center gap-6 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] lg:gap-10">
        <Orbe numeros={numeros} className="max-w-[15rem] sm:max-w-xs" />
        <div className="min-w-0 space-y-4 text-foreground">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-semibold"><span className="rounded-full bg-card px-3 py-1.5 shadow-cartao"><ChipEstado estado={e} className="text-sm" /></span><span>{quantos.map(([x, n]) => `${n} ${{ alerta: n === 1 ? "crítico" : "críticos", aviso: "em atenção", ok: n === 1 ? "bom" : "bons", neutro: "por saber" }[x]}`).join(" · ")}</span><span className="first-letter:uppercase">{dia}</span>{simulado ? <span className="rounded-full bg-primary px-3 py-1.5 text-primary-foreground">Simulação</span> : null}</p>
          <h2 id="pulso-titulo" className="text-balance text-3xl font-semibold leading-[1.1] sm:text-4xl xl:text-5xl">{fraseDaCasa(numeros)}</h2>
          {pontos.length ? (
            <ul className="space-y-1">
              {pontos.slice(0, 4).map((p, i) => <li key={p.id} className="bms-entra" style={ordem(i + 2)}><Link to={p.para} className="bms-mola group -mx-2 flex min-h-11 items-center gap-3 rounded-2xl px-2 py-1 hover:bg-card/60"><span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-full bg-primary" /><span className="min-w-0 text-base"><b className="tabular-nums">{p.destaque}</b> {p.texto}</span><ArrowRight aria-hidden="true" className="ml-auto h-4 w-4 shrink-0 opacity-50 transition-transform group-hover:translate-x-1" /></Link></li>)}
            </ul>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <BotaoPrincipal type="button" onClick={apresentar}><Presentation className="h-4 w-4" aria-hidden="true" />Apresentar</BotaoPrincipal>
            <BotaoSecundario type="button" className="bg-card shadow-cartao hover:bg-card/80" onClick={perguntar}><MessageCircleQuestion className="h-4 w-4" aria-hidden="true" />Perguntar</BotaoSecundario>
            <BotaoSecundario type="button" className="bg-card shadow-cartao hover:bg-card/80" onClick={historia}><CalendarClock className="h-4 w-4" aria-hidden="true" />O que aconteceu</BotaoSecundario>
          </div>
        </div>
      </div>
      <ul className="relative z-10 mt-7 grid grid-cols-2 gap-2.5 md:grid-cols-3 xl:grid-cols-5">
        {numeros.map((n, i) => (
          <li key={n.id} className={cn("bms-entra min-w-0", i === 0 && "max-md:col-span-2")} style={ordem(i + 1)}>
            <Cartao n={n} ir={ir}>
              <span className="flex items-center gap-2 text-[13px] font-semibold"><span aria-hidden="true" className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-muted text-[11px] font-bold">{i + 1}</span>{n.nome}</span>
              <span className="text-2xl font-bold leading-tight">{n.valor === null ? "Por saber" : <Contar valor={n.valor} escreve={(v) => escrever(v, n.formato)} />}</span>
              {n.serie ? <Faisca serie={n.serie} /> : null}
              <span className="mt-auto pt-1"><ChipEstado estado={n.estado} /></span>
              <span className="text-[13px] leading-snug text-muted-foreground">{n.nota}</span>
            </Cartao>
          </li>
        ))}
      </ul>
      <svg viewBox="0 0 600 44" preserveAspectRatio="none" aria-hidden="true" className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-12 w-full">
        {(["", "bms-ecg"] as const).map((c) => <path key={c} pathLength={1000} className={c} d="M0 30H90l8-4 8 4h14l6 6 9-34 9 40 6-12h16l10-8 10 8h154l8-4 8 4h14l6 6 9-34 9 40 6-12h16l10-8 10 8h154" fill="none" stroke={COR[e]} strokeOpacity={c ? 0.8 : 0.15} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}
      </svg>
    </section>
  );
}

export function Decisoes({ l, grandes = false }: { l: readonly Decisao[]; grandes?: boolean }) {
  if (!l.length) return <div className={cn(CARTAO, "flex items-center gap-4 p-5 sm:p-6")}><span className={cn("grid h-14 w-14 shrink-0 place-items-center rounded-full", TOM.ok)}><PartyPopper className="h-7 w-7" aria-hidden="true" /></span><p className="text-lg font-bold">Está tudo no bom caminho este mês.</p></div>;
  return (
    <ol className={cn("grid gap-3", l.length === 2 ? "md:grid-cols-2" : l.length > 2 && "md:grid-cols-3")}>
      {l.slice(0, 3).map((x, i) => (
        <li key={x.id} className="bms-entra" style={ordem(i)}>
          <Link to={x.para} className={cn(CARTAO, "bms-mola bms-levanta group flex h-full flex-col gap-2 p-5")}>
            <span className="flex items-center justify-between gap-3"><span aria-hidden="true" className={cn("grid h-10 w-10 place-items-center rounded-full text-lg font-bold", TOM[x.tom])}>{i + 1}</span>{x.valor ? <span className="text-right"><span className="block text-xs font-semibold text-muted-foreground">Em jogo</span><Contar valor={x.valor} escreve={inteiro} className="text-xl font-bold" /></span> : null}</span>
            <span className={cn("break-words font-bold leading-snug", grandes ? "text-2xl" : "text-lg")}>{x.titulo}</span>
            <span className="text-sm text-muted-foreground">{x.detalhe}</span>
            <span className="mt-auto inline-flex items-center gap-2 pt-2 font-semibold text-primary">Tratar disto<ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" aria-hidden="true" /></span>
          </Link>
        </li>
      ))}
    </ol>
  );
}

/** Como o mês deve fechar: o que já se fez e o que ainda está marcado. Enquanto o trabalho do mês não chega para o dizer, mostra um mês inteiro do orçamento, sem misturar as duas contas. */
export function Fecho({ m, alvo, orcamento }: { m: Mes; alvo: number | null; orcamento: Mapa | null }) {
  const t = m.total, plano = margemPorSaber(t) ? contaDoMapa(orcamento) : null, n = t.feitas + t.porFazer, parte = plano ? Math.max(0, plano.percentagem!) / 100 : n ? t.feitas / n : 0, nele = pct(plano ? plano.percentagem! : parte * 100);
  const linhas = plano ? [["Pagam", inteiro(plano.receita)], ["Custam", inteiro(plano.custo)]] : [["Receita", inteiro(t.receita)], ["Trabalho já feito", inteiro(t.custoFeito)], ["Trabalho marcado", inteiro(t.custoPorFazer)]];
  return (
    <Quadro titulo={plano ? "Quanto deve sobrar num mês" : "Como o mês deve fechar"} nota={plano ? `Pelo orçamento de um mês inteiro, ${quantosDoMapa(orcamento!)}. Já conta os contratos que começam em breve.` : "O que já se fez, mais o que está marcado até ao último dia."}>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-4">
        <svg viewBox="0 0 120 120" role="img" aria-label={plano ? `Fica ${nele} do que os clientes pagam` : `${nele} dos serviços do mês estão feitos`} className="h-32 w-32 shrink-0">
          <circle cx="60" cy="60" r="48" fill="none" stroke="hsl(var(--muted))" strokeWidth="14" />
          {parte > 0 ? <circle cx="60" cy="60" r="48" fill="none" stroke="#4462FF" strokeWidth="14" strokeLinecap="round" pathLength={100} strokeDasharray={`${parte * 100} 200`} transform="rotate(-90 60 60)" className="transition-[stroke-dasharray] duration-700" /> : null}
          <text x="60" y="62" textAnchor="middle" fontSize="24" fontWeight="800" fill="hsl(var(--foreground))">{nele}</text><text x="60" y="78" textAnchor="middle" fontSize="11" fill="hsl(var(--muted-foreground))">{plano ? "sobra" : "feito"}</text>
        </svg>
        <dl className="min-w-0 flex-1 basis-52 space-y-2 text-[15px]">
          {linhas.map(([a, b]) => <div key={a} className="flex justify-between gap-3"><dt className="text-muted-foreground">{a}</dt><dd className="font-bold tabular-nums">{b}</dd></div>)}
          <div className="flex justify-between gap-3 rounded-2xl bg-[hsl(var(--cartao-dentro))] px-3 py-2 text-lg"><dt className="font-bold">Deve sobrar</dt><dd className="font-bold">{plano ? <Contar valor={plano.margem} escreve={inteiro} /> : margemPorSaber(t) ? "Por saber" : <Contar valor={t.margem} escreve={inteiro} />}</dd></div>
          <p className="text-sm text-muted-foreground">{plano ? `${alvo === null ? "" : `O objetivo é ${pct(alvo)}. `}Com o trabalho registado, passa a mostrar o mês verdadeiro.` : t.semCusto ? `Falta o custo de ${t.semCusto === 1 ? "um serviço" : `${t.semCusto} serviços`}.` : t.semTrabalho ? "Ainda não há serviços registados neste mês." : t.percentagem === null ? "Sem receita neste mês." : `${pct(t.percentagem)} da receita${alvo === null ? "." : `. O objetivo é ${pct(alvo)}.`}`}</p>
        </dl>
      </div>
    </Quadro>
  );
}
