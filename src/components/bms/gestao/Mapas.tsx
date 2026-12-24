// Os desenhos do Controlo de Gestão (24/12/2026): o mapa dos clientes, para onde vai cada euro, o caminho até ao banco e as ligações.
// Cada um tem sempre os mesmos números escritos ao lado: quem não vê o desenho não perde nada.
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Banknote, Building2, CalendarCheck, FileSignature, FileText, HandCoins, Send, UserPlus, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { CARTAO, Chip, ordem } from "../pecas";
import { topo, type Conta, type Mes } from "./contasGestao";
import { COR, Contar, inteiro, pct } from "./pecasGestao";
import type { Degrau, Estacao, Estado, Fluxo, Idade } from "./pulsoGestao";

const estadoDe = (c: Conta, alvo: number | null): Estado => (c.margem < 0 ? "alerta" : alvo !== null && c.percentagem! < alvo ? "aviso" : "ok");

/** Cada cliente pelo que paga e pela margem que deixa. Um eixo para cada coisa; a linha é o objetivo. */
export function MapaClientes({ m, alvo, nome }: { m: Mes; alvo: number | null; nome: (id: string) => string }) {
  const navegar = useNavigate(), [sobre, setSobre] = useState<string | null>(null);
  const l = [...m.porCliente].filter(([, c]) => c.receita > 0 && c.percentagem !== null).sort(([, a], [, b]) => b.receita - a.receita), porSaber = [...m.porCliente.values()].filter((c) => c.receita > 0 && c.percentagem === null).length;
  if (!l.length) return <p className="text-[15px] text-muted-foreground">Ainda não há clientes com receita e custo sabidos neste mês.</p>;
  const max = topo(l[0]![1].receita), baixo = Math.min(0, Math.max(-50, Math.floor(Math.min(...l.map(([, c]) => c.percentagem!)) / 25) * 25)), x = (v: number) => 46 + (v / max) * 540, y = (v: number) => 14 + ((100 - Math.max(baixo, v)) / (100 - baixo)) * 250;
  const linhas = [100, 50, 0, ...(baixo < 0 ? [baixo] : [])], abaixo = l.filter(([, c]) => c.margem < 0 || (alvo !== null && c.percentagem! < alvo)).sort(([, a], [, b]) => a.percentagem! - b.percentagem!), dono = l.find(([id]) => id === sobre);
  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="relative min-w-0">
        <svg viewBox="0 0 600 300" role="img" aria-label={`${l.length} clientes pela receita e pela margem. ${abaixo.length} abaixo do objetivo.`} className="w-full overflow-visible" onPointerLeave={() => setSobre(null)}>
          {alvo !== null ? <rect x="46" y={y(alvo)} width="548" height={y(0) - y(alvo)} fill={COR.aviso} opacity=".09" /> : null}
          {baixo < 0 ? <rect x="46" y={y(0)} width="548" height={y(baixo) - y(0)} fill={COR.alerta} opacity=".09" /> : null}
          {linhas.map((v) => <g key={v}><line x1="46" x2="594" y1={y(v)} y2={y(v)} stroke="hsl(var(--border))" /><text x="40" y={y(v) + 4} textAnchor="end" fontSize="12" fill="hsl(var(--muted-foreground))">{pct(v)}</text></g>)}
          {alvo !== null ? <g><line x1="46" x2="594" y1={y(alvo)} y2={y(alvo)} stroke="hsl(var(--foreground))" strokeWidth="1.5" strokeDasharray="5 5" /><text x="594" y={y(alvo) - 6} textAnchor="end" fontSize="12" fontWeight="700" fill="hsl(var(--foreground))">Objetivo {pct(alvo)}</text></g> : null}
          {[0, max / 2, max].map((v, i) => <text key={v} x={x(v)} y="292" textAnchor={i === 0 ? "start" : i === 1 ? "middle" : "end"} fontSize="12" fill="hsl(var(--muted-foreground))">{inteiro(v)}</text>)}
          {l.length <= 8 ? l.map(([id, c]) => { const px = x(c.receita), fim = px > 420; return <text key={id} x={px + (fim ? -13 : 13)} y={y(c.percentagem!) + 4} textAnchor={fim ? "end" : "start"} fontSize="13" fontWeight="700" fill="hsl(var(--foreground))">{nome(id).length > 24 ? `${nome(id).slice(0, 23)}…` : nome(id)}</text>; }) : null}
          {l.map(([id, c], i) => <circle key={id} cx={x(c.receita)} cy={y(c.percentagem!)} r={sobre === id ? 11 : 7.5} fill={COR[estadoDe(c, alvo)]} stroke="hsl(var(--card))" strokeWidth="2" className="bms-salta cursor-pointer transition-[r]" style={ordem(i)} onPointerEnter={() => setSobre(id)} onClick={() => navegar(`/bmg/clientes/${id}?sep=contratos`)} />)}
        </svg>
        <p className="mt-1 text-center text-xs text-muted-foreground">Para a direita paga mais, para cima deixa mais margem</p>
        {dono ? <p aria-hidden="true" className="pointer-events-none absolute z-10 w-48 -translate-x-1/2 -translate-y-full rounded-2xl bg-foreground p-3 text-sm text-background shadow-lg" style={{ left: `clamp(6rem, ${(x(dono[1].receita) / 600) * 100}%, calc(100% - 6rem))`, top: `${(y(dono[1].percentagem!) / 300) * 92}%` }}><span className="block font-bold">{nome(dono[0])}</span>{inteiro(dono[1].receita)} de receita, {pct(dono[1].percentagem!)} de margem</p> : null}
      </div>
      <div className="min-w-0">
        <h3 className="text-base font-semibold">{abaixo.length ? "Abaixo do objetivo" : "Ninguém abaixo do objetivo"}</h3>
        <ul className="mt-2 space-y-1">
          {abaixo.slice(0, 6).map(([id, c], i) => (
            <li key={id} onPointerEnter={() => setSobre(id)} onPointerLeave={() => setSobre(null)}>
              <Link to={`/bmg/clientes/${id}?sep=contratos`} className="-mx-2 block min-h-11 rounded-2xl p-2 hover:bg-muted/60"><span className="flex justify-between gap-3 text-sm"><span className="min-w-0 truncate font-bold">{nome(id)}</span><span className="shrink-0 font-bold tabular-nums">{pct(c.percentagem!)}</span></span><span aria-hidden="true" className="mt-1.5 block h-2 overflow-hidden rounded-full bg-muted"><span className="bms-cresce block h-full rounded-full" style={{ ...ordem(i), width: `${Math.max(4, Math.min(100, Math.abs(c.percentagem!)))}%`, background: COR[estadoDe(c, alvo)] }} /></span></Link>
            </li>
          ))}
        </ul>
        {abaixo.length > 6 ? <p className="mt-1 text-sm text-muted-foreground">E mais {abaixo.length - 6}, na lista de baixo.</p> : null}
        {porSaber ? <p className="mt-3 text-sm text-muted-foreground">{porSaber === 1 ? "Falta 1 cliente, com o custo por saber." : `Faltam ${porSaber} clientes, com o custo por saber.`}</p> : null}
      </div>
    </div>
  );
}

const CORES: Record<string, string> = { limpeza: "#1F9D8B", manutencao: "#E8743B", concierge: "#8A5CF0", outro: "#8B90A8", margem: "#4462FF", falta: "#D63A66" };
const corDa = (id: string): string => CORES[id.replace("custo-", "")] ?? CORES.outro!;
/** O dinheiro a entrar por empresa e a sair em trabalho e margem. As fitas têm a largura do valor; cada ponta tem o nome e o número. */
export function CadaEuro({ f }: { f: Fluxo }) {
  const ALT = 300, FOLGA = 10, lado = (l: Fluxo["entra"]) => {
    // cada ponta tem espaço para o texto; a fita fica ao centro do espaço dela, com a largura certa
    const minimo = 46, livre = ALT - FOLGA * (l.length - 1) - minimo * l.length; let y = 0;
    return l.map((x) => { const h = minimo + x.parte * livre, r = { ...x, h, meio: y + h / 2 }; y += h + FOLGA; return r; });
  };
  const e0 = lado(f.entra), s0 = lado(f.sai), escala = Math.min(200, ...[...e0, ...s0].map((x) => x.h / x.parte)), comFita = (l: typeof e0) => l.map((x) => ({ ...x, g: Math.max(2, x.parte * escala) }));
  const e = comFita(e0), s = comFita(s0), dentro = (l: typeof e) => { let y = 150 - l.reduce((t, x) => t + x.g, 0) / 2; return l.map((x) => { const r = y + x.g / 2; y += x.g; return r; }); }, me = dentro(e), ms = dentro(s);
  const fita = (x1: number, y1: number, x2: number, y2: number) => `M${x1} ${y1}C${(x1 + x2) / 2} ${y1} ${(x1 + x2) / 2} ${y2} ${x2} ${y2}`;
  const Pontas = ({ l, direita }: { l: typeof e; direita?: boolean }) => <ul className="relative h-[300px] w-[6.6rem] shrink-0 sm:w-40">{l.map((x) => <li key={x.id} className={cn("absolute inset-x-0 flex -translate-y-1/2 flex-col leading-tight", direita ? "items-start pl-2" : "items-end pr-2 text-right")} style={{ top: x.meio }}><span className="text-[13px] text-muted-foreground">{x.nome}</span><Contar valor={x.valor} escreve={inteiro} className="font-bold" /><span className="text-xs text-muted-foreground">{pct(x.parte * 100)}</span></li>)}</ul>;
  return (
    <div className="flex items-stretch">
      <Pontas l={e} />
      <svg viewBox="0 0 400 300" preserveAspectRatio="none" aria-hidden="true" className="h-[300px] min-w-0 flex-1">
        {[...e.map((x, i) => ({ x, d: fita(0, x.meio, 200, me[i]!), i })), ...s.map((x, i) => ({ x, d: fita(200, ms[i]!, 400, x.meio), i: i + 2 }))].map(({ x, d, i }) => (
          <g key={x.id} fill="none">
            <path d={d} stroke={corDa(x.id)} strokeOpacity=".32" strokeWidth={x.g} pathLength={100} strokeDasharray="100" className="bms-desenha" style={ordem(i)} />
            <path d={d} stroke={corDa(x.id)} strokeWidth="2.5" strokeDasharray="2 10" strokeLinecap="round" className="bms-corre" />
          </g>
        ))}
        <rect x="196" y={146 - escala / 2} width="8" height={escala + 8} rx="4" fill="hsl(var(--foreground))" />
      </svg>
      <Pontas l={s} direita />
    </div>
  );
}

const NOTA: Record<Degrau["id"], string> = { contratado: "O que os contratos valem este mês", cobrado: "Já tem cobrança feita", recebido: "Já entrou" };
export function AteAoBanco({ l }: { l: readonly Degrau[] }) {
  const max = Math.max(1, ...l.map((x) => x.valor)), tons = ["#4462FF", "#7C5CF0", "#1F9D63"];
  return (
    <ol className="space-y-5">
      {l.map((x, i) => (
        <li key={x.id} className="space-y-1.5">
          <span className="flex flex-wrap items-baseline justify-between gap-x-3"><span className="font-bold">{x.nome} <span className="text-sm font-normal text-muted-foreground">{NOTA[x.id]}</span></span><Contar valor={x.valor} escreve={inteiro} className="text-xl font-bold" /></span>
          <span aria-hidden="true" className="block h-5 overflow-hidden rounded-full bg-muted"><span className="bms-cresce block h-full rounded-full transition-[width] duration-700" style={{ ...ordem(i * 4), width: `${(x.valor / max) * 100}%`, background: tons[i] }} /></span>
          {x.parado > 0.5 ? <Chip tom="aviso">{inteiro(x.parado)} {x.id === "cobrado" ? "por cobrar" : "cobrados e por receber"}</Chip> : null}
        </li>
      ))}
    </ol>
  );
}
export function Idades({ l }: { l: readonly Idade[] }) {
  const max = Math.max(1, ...l.map((x) => x.valor)), cor = ["#4462FF", "#1F9D63", "#D98A00", "#D98A00", "#D63A66"];
  if (!l.some((x) => x.n)) return <p className="text-[15px] text-muted-foreground">Não há nada por receber.</p>;
  return <ul className="space-y-4">{l.map((x, i) => x.n ? <li key={x.id}><span className="flex justify-between gap-3 text-[15px]"><span>{x.nome} <span className="text-sm text-muted-foreground">({x.n})</span></span><Contar valor={x.valor} escreve={inteiro} className="font-bold" /></span><span aria-hidden="true" className="mt-1 block h-3 overflow-hidden rounded-full bg-muted"><span className="bms-cresce block h-full rounded-full" style={{ ...ordem(i), width: `${Math.max(2, (x.valor / max) * 100)}%`, background: cor[i] }} /></span></li> : null)}</ul>;
}

const ICONES: Record<string, LucideIcon> = { pedidos: UserPlus, orcamentos: FileText, propostas: Send, assinar: FileSignature, contratos: Building2, servicos: CalendarCheck, receber: HandCoins, banco: Banknote };
/** Do primeiro contacto ao banco: uma linha com o dinheiro a correr e cada paragem com quem lá está. Onde encrava, a paragem pulsa. */
export function LinhaDasLigacoes({ l }: { l: readonly Estacao[] }) {
  return (
    <ol className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {l.map((x, i) => {
        const I = ICONES[x.id] ?? Building2, mal = x.parados > 0;
        return (
          <li key={x.id} className="bms-entra relative" style={ordem(i)}>
            {i < l.length - 1 ? <svg aria-hidden="true" viewBox="0 0 40 12" className="absolute -bottom-3 left-8 z-10 h-3 w-10 origin-left rotate-90 sm:hidden"><path d="M2 6H38" stroke="#4462FF" strokeWidth="4" strokeDasharray="1 11" strokeLinecap="round" className="bms-corre" /></svg> : null}
            <Link to={x.para} className={cn(CARTAO, "bms-mola bms-levanta flex h-full flex-col gap-3 p-5")}>
              <span className="flex items-center gap-3">
                <span aria-hidden="true" className="relative grid h-14 w-14 shrink-0 place-items-center">
                  {mal ? <span className="bms-anel absolute inset-0 rounded-full" style={{ background: COR.alerta }} /> : null}
                  <span className="relative grid h-14 w-14 place-items-center rounded-full text-white" style={{ background: mal ? COR.alerta : "#4462FF" }}><I className="h-6 w-6" /></span>
                </span>
                <svg aria-hidden="true" viewBox="0 0 200 12" preserveAspectRatio="none" className={cn("h-3 min-w-0 flex-1", i === l.length - 1 && "invisible")}><path d="M4 6H196" stroke="#4462FF" strokeOpacity=".7" strokeWidth="4" strokeDasharray="1 11" strokeLinecap="round" vectorEffect="non-scaling-stroke" className="bms-corre" /></svg>
                <Contar valor={x.n} escreve={(v) => String(Math.round(v))} className="text-4xl font-bold" />
              </span>
              <span><span className="block text-lg font-bold">{x.nome}</span>{x.valor ? <span className="block text-sm text-muted-foreground">{inteiro(x.valor)}{["orcamentos", "propostas", "assinar", "contratos"].includes(x.id) ? " por mês" : ", com IVA"}</span> : null}</span>
              <span className="mt-auto flex items-center justify-between gap-2">{mal ? <Chip tom="alerta">{x.parados} {x.porque}</Chip> : <span className="text-sm text-muted-foreground">{x.n ? "A andar" : "Nada aqui"}</span>}<ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" /></span>
            </Link>
          </li>
        );
      })}
    </ol>
  );
}
