// 2/12 (Rúben, 1050: «torna a experiência mais fácil e intuitiva; tudo o que estamos a alterar deve ser possível fazer com o mínimo
// conhecimento da plataforma»). O que a Olyvia vê para arrumar no plano fica à vista, por cima do Gantt, numa frase simples com um botão:
// a preparação antes da demolição, os serviços repetidos por divisão numa tarefa só e as tarefas juntas que prendem o técnico. Ninguém
// precisa de saber onde fica cada opção (no painel da tarefa, na barra do Gantt). «Agora não» esconde-as até voltar ao Estúdio.
import { useState } from "react";
import { Layers, ShieldCheck, Sparkles, X } from "lucide-react";
import type { Plano } from "../motor";
import { gruposParaJuntar, juntasPorArrumar, resumoDoGrupo } from "../juntarServicos";
import { demolicoesSemPreparacao, eDemolicao, preparacaoForaDoSitio } from "../preparacaoDemolicao";
import { nomeCurtoTarefa } from "./planoVivo";

interface Sugestao { k: string; icone: typeof Sparkles; texto: string; detalhe?: string; botao: string; fazer: () => void }

const lista = (L: readonly string[]) => (L.length <= 1 ? L.join("") : `${L.slice(0, -1).join(", ")} e ${L[L.length - 1]}`);

export function sugestoesDoPlano(p: Plano, a: { juntar?: () => void; preparar?: (ti: number) => void }): Sugestao[] {
  const S: Sugestao[] = [];
  if (a.preparar) {
    for (const ti of demolicoesSemPreparacao(p)) {
      if (p.tasks[ti].exec?.estado === "feita" || p.tasks[ti].exec?.estado === "validada") continue;
      S.push({ k: `prep-${ti}`, icone: ShieldCheck, texto: `A ${nomeCurtoTarefa(p.tasks[ti].nomeObra || p.tasks[ti].nome).toLocaleLowerCase("pt-PT")} precisa da preparação antes.`,
        detalhe: "Delimitar a zona e proteger o chão, as paredes e as instalações. As horas saem da demolição, o orçamento não muda.",
        botao: "Juntar a preparação", fazer: () => a.preparar!(ti) });
    }
    p.tasks.forEach((t, ti) => {
      if (!eDemolicao(t) || preparacaoForaDoSitio(p, ti) == null) return;
      S.push({ k: `prepsitio-${ti}`, icone: ShieldCheck, texto: "A preparação está marcada para depois da demolição, que já começou.",
        detalhe: "Fez-se com ela: passa para o início da demolição, feita (o supervisor valida).", botao: "Pôr no início", fazer: () => a.preparar!(ti) });
    });
  }
  if (a.juntar) {
    const G = gruposParaJuntar(p), arrumar = juntasPorArrumar(p).length;
    if (G.length) {
      const R = G.map((g) => resumoDoGrupo(p, g));
      const servicos = G.reduce((s, g) => s + g.length, 0);
      S.push({ k: "juntar", icone: Layers, texto: `${servicos} linhas são o mesmo trabalho em divisões diferentes. Ficam em ${G.length} ${G.length === 1 ? "tarefa" : "tarefas"}: ${lista(R.map((r) => r.nome))}.`,
        detalhe: "Cada tarefa mostra as divisões onde se faz (abre-se na seta). Os serviços, as horas e o orçamento ficam iguais.", botao: "Juntar", fazer: a.juntar });
    } else if (arrumar) {
      S.push({ k: "arrumar", icone: Layers, texto: `${arrumar} ${arrumar === 1 ? "tarefa junta ocupa" : "tarefas juntas ocupam"} o técnico mais dias do que precisa.`,
        detalhe: "Passa a durar o que tem, com as divisões umas a seguir às outras.", botao: "Arrumar", fazer: a.juntar });
    }
  }
  return S;
}

export function SugestoesPlano({ p, juntar, preparar }: { p: Plano; juntar?: () => void; preparar?: (ti: number) => void }) {
  const [escondidas, setEscondidas] = useState(false);
  const S = sugestoesDoPlano(p, { juntar, preparar });
  if (escondidas || !S.length) return null;
  return (
    <section aria-label="A Olyvia sugere" className="border-b border-border bg-primary/[0.04] px-4 py-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-semibold"><Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />A Olyvia sugere</p>
        <button type="button" onClick={() => setEscondidas(true)} className="inline-flex min-h-9 items-center gap-1 rounded-full px-3 text-sm text-muted-foreground hover:bg-muted hover:text-foreground">
          <X className="h-4 w-4" aria-hidden="true" />Agora não
        </button>
      </div>
      <ul className="space-y-2">
        {S.map((s) => {
          const I = s.icone;
          return (
            <li key={s.k} className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-card px-3 py-2.5">
              <I className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-medium">{s.texto}</p>
                {s.detalhe && <p className="text-sm text-muted-foreground">{s.detalhe}</p>}
              </div>
              <button type="button" onClick={s.fazer} className="inline-flex min-h-10 items-center rounded-full bg-foreground px-4 text-sm font-semibold text-background hover:opacity-90">{s.botao}</button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
