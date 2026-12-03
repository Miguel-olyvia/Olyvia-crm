// 2/12 (Rúben: «estamos a fazer muitos ajustes, em microtarefas e tarefas novas, com mais detalhe (pontos) dentro das microtarefas,
// preciso que aprendas»). No painel de uma tarefa de uma obra já planeada: o que as outras obras ensinaram para este serviço (o nome, as
// microtarefas que se juntam ou tiram, os nomes, as horas, os pontos, a espera, a ordem: aprendizagemPlano.ts) e um botão para aplicar.
// Os planos novos gerados do contrato já nascem assim; aqui é o gestor que decide.
import { useMemo, useState } from "react";
import { Brain } from "lucide-react";
import type { Negocio } from "../motor";
import type { Ctx } from "../pecas";
import { chaveDaTarefa } from "../aprendizagemMotor";
import { aprenderPlanos, licoesParaTarefa } from "../aprendizagemPlano";

export function LicoesDaTarefa({ ctx, d, ti, mexe }: { ctx: Ctx; d: Negocio; ti: number; mexe: boolean }) {
  const p = d.obra.plano, t = p?.tasks[ti];
  const [fora, setFora] = useState<string | null>(null);
  const [todas, setTodas] = useState(false);
  const L = useMemo(() => { try { return aprenderPlanos(ctx.S.deals ?? [], ctx.S, d.id); } catch { return []; } }, [ctx.S, ctx.S.deals, d.id]);
  if (!mexe || !p || !t || t.exec) return null;
  const ditas = licoesParaTarefa(t, ctx.S, p, L);
  const chave = chaveDaTarefa(t);
  if (!ditas.length || fora === `${ti}|${ditas.join("|")}`) return null;
  const obras = [...new Set(L.filter((x) => x.aplica && x.chave === chave).flatMap((x) => x.obras))].sort((a, b) => a - b);
  const deQuem = obras.length === 1 ? `a obra ${obras[0]}` : obras.length <= 3 ? `as obras ${obras.slice(0, -1).join(", ")} e ${obras[obras.length - 1]}` : `${obras.length} obras`;
  const ver = todas ? ditas : ditas.slice(0, 5);
  return (
    <section aria-labelledby={`aprendi-${ti}`} className="space-y-2 rounded-2xl border border-primary/25 bg-primary/[0.04] p-3">
      <h3 id={`aprendi-${ti}`} className="flex items-center gap-2 text-sm font-semibold">
        <span aria-hidden="true" className="grid h-7 w-7 place-items-center rounded-full bg-primary/10 text-primary"><Brain className="h-4 w-4" /></span>
        A Olyvia aprendeu com {deQuem}
      </h3>
      <p className="text-xs text-muted-foreground">Nesta tarefa ficava assim, como os gestores a deixaram:</p>
      <ul className="space-y-0.5 text-sm">
        {ver.map((x) => <li key={x} className="flex gap-1.5"><span aria-hidden="true" className="text-primary">·</span><span className="min-w-0">{x}</span></li>)}
      </ul>
      {ditas.length > 5 && (
        <button type="button" onClick={() => setTodas((v) => !v)} className="text-xs font-medium text-primary hover:underline">
          {todas ? "Ver menos" : `Ver as ${ditas.length}`}
        </button>
      )}
      <div className="flex flex-wrap items-center gap-2 pt-1">
        <button type="button" onClick={() => ctx.run(() => { ctx.A.aprenderNaTarefa(d.id, ti); })}
          className="inline-flex min-h-10 items-center rounded-full bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90">
          Aplicar a esta tarefa
        </button>
        <button type="button" onClick={() => setFora(`${ti}|${ditas.join("|")}`)} className="min-h-10 rounded-full px-3 text-sm text-muted-foreground hover:bg-muted hover:text-foreground">
          Agora não
        </button>
      </div>
    </section>
  );
}
