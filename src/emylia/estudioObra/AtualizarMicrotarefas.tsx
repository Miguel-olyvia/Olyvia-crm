// 25/11 (Rúben: «substituir em todo o lado»). Nas Operações: passa as microtarefas de todas as obras por acabar às da ficha de cada
// serviço (ou às tarefas da Mudelar no Infraspeak). Só mudam nomes e juntam-se as novas: os ids ficam, o que o técnico marcou fica e nada
// se apaga (microtarefas.ts: porFixar). Primeiro diz quantas obras e tarefas mudam; fica no histórico de cada obra.
import { useEffect, useState } from "react";
import { ChevronRight, ListChecks, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { reporArredondamentos, type Negocio, type Plano, type Tarefa } from "../motor";
import type { Ctx } from "../pecas";
import { horasDaEmpresa, horasPorSubir, porFixar } from "../microtarefas";
import { podeNeg } from "../permissoes";

/** As horas da regra por marcar como da empresa (tarefas subidas antes de 25/11). */
const porMarcar = (t: Tarefa, S: Ctx["S"], p: Plano): boolean => {
  if (t.exec) return false;
  const hn = horasDaEmpresa(t, S, p);
  return hn != null && hn !== (t.hNossa ?? 0);
};
/** As obras por acabar com tarefas cujas microtarefas mudam, ou cujas horas ficam abaixo das microtarefas, e quantas. */
export function obrasPorAtualizar(S: Ctx["S"], obras: Negocio[]): { d: Negocio; n: number }[] {
  return obras.flatMap((d) => {
    const p = d.obra.plano;
    if (!p || p.estado === "concluída") return [];
    const n = p.tasks.filter((t) => !!porFixar(t, S, p)?.length || horasPorSubir(t, S, p) != null || porMarcar(t, S, p)).length + reporArredondamentos(d, p, true);
    return n ? [{ d, n }] : [];
  });
}

/** 25/11: ao abrir o Estúdio (da obra ou do plano), as microtarefas fixam-se e as horas sobem às que elas somam. A seguir ao desenho e
 *  fora do anular / refazer (não é uma mudança do gestor). */
export function useMicrotarefasAutomaticas(ctx: Ctx, d: Negocio): void {
  const { S } = ctx;
  useEffect(() => {
    const pp = d.obra.plano;
    if (!pp || pp.estado === "concluída" || !podeNeg(S.role, "obra.planear")) return;
    const falta = pp.tasks.some((t) => !!porFixar(t, S, pp)?.length || horasPorSubir(t, S, pp) != null || porMarcar(t, S, pp)) || reporArredondamentos(d, pp, true) > 0;
    if (!falta) return;
    const id = window.setTimeout(() => ctx.run(() => { ctx.A.fixarMicrotarefas(d.id); ctx.A.ajustarHorasPelasMicro(d.id); }), 0);
    return () => window.clearTimeout(id);
  }, [S.svc, d.id, d.obra.plano?.tasks.length, d.obra.plano?.estado]); // eslint-disable-line react-hooks/exhaustive-deps
}

/** 9/12 (Rúben: as Operações com «um grande rework»): `compacto` diz tudo numa linha, com o botão ao lado; os nomes das obras ficam atrás
 *  de «Ver as obras» (antes eram um parágrafo enorme por cima da lista). */
export function AtualizarMicrotarefas({ ctx, obras, compacto }: { ctx: Ctx; obras: Negocio[]; compacto?: boolean }) {
  const { S, A, run } = ctx;
  const [feito, setFeito] = useState<{ obras: number; tarefas: number } | null>(null);
  if (!podeNeg(S.role, "obra.planear")) return null;
  const L = obrasPorAtualizar(S, obras);
  if (!L.length && !feito) return null;
  const tarefas = L.reduce((a, x) => a + x.n, 0);
  const atualizar = () => {
    let o = 0, t = 0;
    run(() => { for (const x of L) { const n = A.fixarMicrotarefas(x.d.id, true) + A.ajustarHorasPelasMicro(x.d.id); if (n) { o++; t += n; } } });
    setFeito({ obras: o, tarefas: t });
  };
  if (compacto) return (
    <section aria-label="Microtarefas das obras" className="mt-5 rounded-xl border border-primary/25 bg-primary/[0.04] px-4 py-2">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <ListChecks className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
        <p role="status" className="min-w-0 flex-1 basis-56 text-[15px]">
          {L.length ? <><span className="font-semibold">Microtarefas:</span> {L.length} {L.length === 1 ? "obra" : "obras"} e {tarefas} {tarefas === 1 ? "tarefa podem" : "tarefas podem"} passar às do Catálogo. O que o técnico marcou fica.</>
            : <>Feito: {feito!.tarefas} {feito!.tarefas === 1 ? "tarefa atualizada" : "tarefas atualizadas"} em {feito!.obras} {feito!.obras === 1 ? "obra" : "obras"}. Fica no histórico de cada uma.</>}
        </p>
        {L.length > 0 && <Button type="button" variant="outline" className="min-h-11" onClick={atualizar}><RefreshCw className="mr-1.5 h-4 w-4" aria-hidden="true" />Atualizar as microtarefas</Button>}
      </div>
      {L.length > 0 && (
        <details className="group/mt">
          <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 text-sm font-medium text-primary [&::-webkit-details-marker]:hidden">
            <ChevronRight className="h-4 w-4 transition-transform group-open/mt:rotate-90" aria-hidden="true" />Ver as obras
          </summary>
          <p className="pb-2 text-sm text-muted-foreground">{L.map((x) => `${x.d.nome} (${x.n})`).join(", ")}.</p>
        </details>
      )}
    </section>
  );
  return (
    <section aria-label="Microtarefas das obras" className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/30 bg-primary/[0.04] p-4">
      <div className="min-w-0">
        <p className="flex items-center gap-2 text-[17px] font-semibold"><ListChecks className="h-5 w-5 text-primary" aria-hidden="true" />Microtarefas das obras</p>
        <p role="status" className="text-[15px] text-muted-foreground">
          {L.length ? `${L.length} ${L.length === 1 ? "obra" : "obras"} e ${tarefas} ${tarefas === 1 ? "tarefa podem" : "tarefas podem"} passar às microtarefas do Catálogo (e às horas que elas somam). O que o técnico marcou fica. Obras: ${L.map((x) => `${x.d.nome} (${x.n})`).join(", ")}.`
            : `Feito: ${feito!.tarefas} ${feito!.tarefas === 1 ? "tarefa atualizada" : "tarefas atualizadas"} em ${feito!.obras} ${feito!.obras === 1 ? "obra" : "obras"}. Fica no histórico de cada uma.`}
        </p>
      </div>
      {L.length > 0 && <Button type="button" variant="outline" className="min-h-10" onClick={atualizar}><RefreshCw className="mr-1.5 h-4 w-4" aria-hidden="true" />Atualizar as microtarefas das obras</Button>}
    </section>
  );
}
