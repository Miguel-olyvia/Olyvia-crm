// BMG Services, o Mundo: «O edifício». A saúde (o serviço, a sério) e o ambiente (a casa, a brincar) lado a lado, o que dá mais
// pontos agora, os desafios e a coleção.
import { useState } from "react";
import { Check, Lock, Star } from "lucide-react";
import { cn } from "@/lib/utils";
import type { SaudeEdificio, Sugestao } from "../../jogo/regrasSaude";
import type { Falta } from "../../tresd/regrasAmbiente";
import type { PecaColecao } from "../../tresd/regrasColecao";
import { DESAFIOS, type EquipamentosDoPiso, type EstadoDesafios } from "../../tresd/regrasDesafios";
import type { Construcao } from "../../tresd/regrasConstrucao";
import { Escolha, FOCO, Painel } from "./base";
import { LinhaFalta } from "./Fichas";

export interface FaltaNaSala { nivel: number; salaId: string; sala: string; f: Falta }
function Arco({ v, cor, children }: { v: number; cor: string; children: React.ReactNode }) {
  const r = 42, p = Math.PI * r;
  return <div className="relative mx-auto w-[112px]"><svg viewBox="0 0 100 56" aria-hidden="true"><path d="M8 50a42 42 0 0 1 84 0" fill="none" strokeWidth="7" className="stroke-foreground/10" /><path d="M8 50a42 42 0 0 1 84 0" fill="none" strokeWidth="7" strokeDasharray={p} strokeDashoffset={p * (1 - Math.min(100, Math.max(0, v)) / 100)} className={cn(cor, "motion-safe:transition-[stroke-dashoffset] motion-safe:duration-1000")} /></svg><div className="absolute inset-x-0 bottom-0 text-center">{children}</div></div>;
}

export function OEdificio({ nome, saude, aLer, ambiente, faltas, desafios, c, eq, pecas, tema, cliente, folha, aoSugestao, aoFalta, aoTema, aoFechar }: {
  nome: string; saude: SaudeEdificio | null; aLer: boolean; ambiente: { pontos: number; estrelas: number; salas: number }; faltas: readonly FaltaNaSala[]; desafios: EstadoDesafios; c: Construcao; eq: EquipamentosDoPiso; pecas: readonly PecaColecao[]; tema: boolean; cliente: boolean; folha: boolean;
  aoSugestao: (s: Sugestao) => void; aoFalta?: (f: FaltaNaSala) => void; aoTema?: (ligado: boolean) => void; aoFechar: () => void;
}) {
  const [aba, setAba] = useState<"agora" | "desafios" | "colecao">("agora"), v = saude ? Math.round(saude.valor) : 0;
  const lista = DESAFIOS.map((d) => { const [f, t] = d.progresso(c, eq); return { d, f, t, ok: f >= t }; }).sort((a, b) => Number(a.ok) - Number(b.ok) || b.f / b.t - a.f / a.t);
  return (
    <Painel titulo={nome} folha={folha} aoFechar={aoFechar} className={folha ? "max-h-[62vh]" : ""}>
      <div className="grid grid-cols-2 border-b border-foreground/[0.08] py-4">
        <div className="border-r border-foreground/[0.08] px-3 text-center"><p className="mb-1 text-sm font-semibold">Saúde</p>{saude ? <><Arco v={v} cor={v >= 80 ? "stroke-success" : v >= 50 ? "stroke-warning" : "stroke-destructive"}><span className="bms-titulo text-3xl font-semibold leading-none tabular-nums">{v}</span></Arco><p className="mt-1 inline-flex gap-0.5" role="img" aria-label={`${saude.estrelas} de 5 estrelas`}>{[1, 2, 3, 4, 5].map((i) => <Star key={i} aria-hidden="true" className={cn("h-3.5 w-3.5", i <= saude.estrelas ? "fill-primary text-primary" : "text-foreground/30")} />)}</p></> : <p className="py-5 text-sm text-muted-foreground">{aLer ? "A ler…" : "Sem dados"}</p>}</div>
        <div className="px-3 text-center"><p className="mb-1 text-sm font-semibold">Ambiente</p>{ambiente.salas ? <><Arco v={ambiente.pontos} cor="stroke-destructive"><span className="bms-titulo text-3xl font-semibold leading-none tabular-nums">{ambiente.pontos}</span></Arco><p className="mt-1 text-xs text-muted-foreground">{ambiente.salas} {ambiente.salas === 1 ? "sala" : "salas"}</p></> : <p className="py-5 text-sm text-muted-foreground">Ainda sem salas</p>}</div>
      </div>
      <Escolha rotulo="Ver" valor={aba} opcoes={[{ id: "agora", nome: "Agora" }, { id: "desafios", nome: "Desafios" }, { id: "colecao", nome: "Coleção" }]} aoMudar={setAba} className="mx-3 mb-2" />
      {aba === "agora" ? (
        <div className="px-4 pb-4">
          {saude && saude.sequenciaSemanas > 0 ? <p className="pt-3 text-sm">{saude.sequenciaSemanas} {saude.sequenciaSemanas === 1 ? "semana seguida" : "semanas seguidas"} acima de 90.</p> : null}
          {saude?.sugestoes.length ? <><h3 className="pt-4 text-sm font-semibold">Para subir a saúde</h3><ul className="mt-2 border-t border-foreground/[0.08]">{saude.sugestoes.slice(0, 4).map((s) => <LinhaFalta key={s.id} f={s} aoIr={s.ativoId ? () => aoSugestao(s) : undefined} />)}</ul></> : saude ? <p className="pt-4 text-sm text-muted-foreground">A saúde está no máximo do que hoje se pode fazer.</p> : null}
          {faltas.length ? <><h3 className="pt-5 text-sm font-semibold">Para subir o ambiente</h3><ul className="mt-2 border-t border-foreground/[0.08]">{faltas.map((x) => <LinhaFalta key={`${x.salaId}${x.f.id}`} f={x.f} sala={x.sala} aoIr={aoFalta && !(cliente && x.f.ferramenta) ? () => aoFalta(x) : undefined} />)}</ul></> : null}
        </div>
      ) : aba === "desafios" ? (
        <div className="px-4 pb-4 pt-4">
          <p className="flex items-baseline justify-between"><span className="bms-titulo text-xl font-semibold">{desafios.nivel}</span><span className="text-sm tabular-nums text-muted-foreground">{desafios.pontos} de {desafios.total}</span></p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-foreground/10"><div className="h-full rounded-full bg-primary motion-safe:transition-[width] motion-safe:duration-700" style={{ width: `${(desafios.pontos / desafios.total) * 100}%` }} /></div>
          {desafios.seguinte ? <p className="mt-2 text-sm text-muted-foreground">Faltam {desafios.seguinte.faltam} pontos para {desafios.seguinte.nome}.</p> : null}
          <ul className="mt-4 border-t border-foreground/[0.08]">{lista.map(({ d, f, t, ok }) => <li key={d.id} className="flex items-center gap-3 border-b border-foreground/[0.08] py-2.5"><span aria-hidden="true" className={cn("grid h-7 w-7 shrink-0 place-items-center border", ok ? "border-primary bg-primary text-primary-foreground" : "border-foreground/25")}>{ok ? <Check className="h-4 w-4" /> : <span className="text-xs tabular-nums">{Math.round((f / t) * 100)}</span>}</span><span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{d.nome}{ok ? <span className="sr-only"> (feito)</span> : null}</span><span className="block text-xs text-muted-foreground">{d.como}</span></span><span className="text-sm font-semibold tabular-nums text-primary">{d.pontos}</span></li>)}</ul>
        </div>
      ) : (
        <ul className="px-4 pb-4">{pecas.map((p) => (
          <li key={p.chave} className="flex items-center gap-3 border-b border-foreground/[0.08] py-2.5"><span aria-hidden="true" className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-2xl", p.ganha ? "" : "opacity-50")} style={{ background: p.cor }}>{p.ganha ? null : <Lock className="h-4 w-4 text-white mix-blend-difference" />}</span>
            <span className="min-w-0 flex-1"><span className="block text-sm font-semibold">{p.nome}</span><span className="block text-xs text-muted-foreground">{p.ganha ? (p.foraDeEpoca ? "Ganha. Volta na época." : "Ganha") : p.comoGanhar}</span></span>
            {p.tipo === "tema" && p.ganha && !p.foraDeEpoca && aoTema ? <button type="button" role="switch" aria-checked={tema} aria-label={`Ligar ${p.nome}`} onClick={() => aoTema(!tema)} className={cn("grid h-11 w-14 shrink-0 place-items-center", FOCO)}><span aria-hidden="true" className={cn("flex h-6 w-11 border border-foreground/40 p-0.5 transition-colors", tema && "bg-primary")}><span className={cn("h-full w-1/2 transition-transform", tema ? "translate-x-full bg-primary-foreground" : "bg-foreground/60")} /></span></button> : null}</li>
        ))}</ul>
      )}
    </Painel>
  );
}
