// BMG-Services (16/12): Leads de edifícios (/edificios/leads, no menu CRM), com a estrutura do protótipo (vLeadsBMG): a banda de
// herói com a jornada do manual, a linha de hoje e o mini-funil das 11 etapas, «Nova lead», os 4 KPI (Em curso, MQL e SQL, Valor
// mensal em proposta, Ganhas; clicáveis como filtro), o funil em colunas (11 etapas + Ganha, Perdida, Reativável) e, por baixo, a
// ficha de cada lead (jornada e separadores). As tabelas das leads chegam na fase 2: até lá tudo a 0/«—», colunas vazias e ações
// desativadas com «Disponível na fase 2». Nada de dados de exemplo. Não usa as leads da Mudelar (leads, pipeline v2): outro fluxo.
import { useEffect, useState, type CSSProperties } from "react";
import { Building2, CheckCircle2, Euro, KanbanSquare, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { BandaHeroi, KpiRico, Seccao, VazioIlustrado } from "../pecas";
import { BotaoFase } from "../contratos/pecasSemDados";
import { FichaLeadEstrutura } from "./FichaLeadEstrutura";
import { COLUNAS_FUNIL, ETAPAS, FASE_LEADS, RESULTADOS, rotuloCurto } from "./regrasLeads";

type FiltroKpi = "" | "mqlsql" | "proposta" | "ganhas";
const ROTULO_FILTRO: Record<Exclude<FiltroKpi, "">, string> = { mqlsql: "MQL e SQL", proposta: "em proposta ou depois", ganhas: "ganhas" };

/** O mini-funil da banda de herói: uma barra por etapa (todas na altura mínima, sem leads). Decorativo. */
function MiniFunil() {
  return (
    <div className="flex h-[120px] items-end gap-[5px]" aria-hidden="true">
      {ETAPAS.map((e, k) => (
        <span key={e} title={`${e}: 0`} className="grid h-full w-[30px] grid-rows-[1fr_auto] justify-items-center gap-1">
          <i className="bmg-entra w-full self-end rounded-t-[7px] rounded-b-[3px] bg-gradient-to-b from-[#8c9dff] to-[#4462ff] opacity-70"
            style={{ height: "6%", animationDelay: `${k * 40}ms` } as CSSProperties} />
          <small className="text-[10px] text-muted-foreground">{rotuloCurto(e)}</small>
        </span>
      ))}
    </div>
  );
}

export function LeadsPagina() {
  const [kf, setKf] = useState<FiltroKpi>("");
  const alternar = (f: FiltroKpi) => setKf((x) => (x === f ? "" : f));

  useEffect(() => { const antes = document.title; document.title = "Olyvia · Leads de edifícios"; return () => { document.title = antes; }; }, []);

  return (
    <div className="space-y-6" data-testid="bmg-leads">
      <BandaHeroi
        etiqueta="BMG-Services · jornada comercial do manual"
        titulo="Leads de edifícios"
        texto="Entrada → MQL → R1 → SQL → visita de levantamento → diagnóstico → orçamento → proposta → R2 → follow-up → fecho. Cada passagem respeita os gates do manual."
        hoje={{ texto: "0 em curso · 0 em proposta ou depois" }}
        acoes={<BotaoFase fase={FASE_LEADS} icone={Plus} className="bmg-btn-pri">Nova lead</BotaoFase>}
        lado={<MiniFunil />}
      />

      <div className="bmg-kpis">
        <KpiRico rotulo="Em curso" valor={0} icone={KanbanSquare} sub="por etapa da jornada" style={{ "--i": 0 } as CSSProperties}
          aoClicar={() => setKf("")} ativo={kf === ""} rotuloAcao="Mostrar todas as leads" />
        <KpiRico rotulo="MQL e SQL" valor={0} icone={CheckCircle2} sub="das leads em curso" style={{ "--i": 1 } as CSSProperties}
          aoClicar={() => alternar("mqlsql")} ativo={kf === "mqlsql"} rotuloAcao="Mostrar só as leads MQL e SQL" />
        <KpiRico rotulo="Valor mensal em proposta" valor="—" icone={Euro} sub="0 leads em proposta ou depois" style={{ "--i": 2 } as CSSProperties}
          aoClicar={() => alternar("proposta")} ativo={kf === "proposta"} rotuloAcao="Mostrar só as leads em proposta ou depois" />
        <KpiRico rotulo="Ganhas" valor={0} icone={Building2} tom="ok" sub="ainda nenhuma fechada" style={{ "--i": 3 } as CSSProperties}
          aoClicar={() => alternar("ganhas")} ativo={kf === "ganhas"} rotuloAcao="Mostrar só as leads ganhas" />
      </div>

      {kf ? (
        <p className="flex flex-wrap items-center gap-x-1.5 text-sm text-muted-foreground" aria-live="polite">
          <span>A mostrar só as leads <b className="font-semibold text-foreground">{ROTULO_FILTRO[kf]}</b>.</span>
          <button type="button" className="rounded px-1 font-semibold text-primary underline underline-offset-[3px]" onClick={() => setKf("")}>Mostrar todas</button>
        </p>
      ) : null}

      <div className="bmg-painel">
        <VazioIlustrado titulo="Ainda sem leads de edifícios." texto={`As leads chegam na fase ${FASE_LEADS}.`} className="border-0 shadow-none" />
      </div>

      <div className="space-y-3">
        <p className="text-sm text-muted-foreground">Arraste os cartões ou use as setas. Se faltar um gate, a lead não avança e mostramos o que falta.</p>
        <div className="flex gap-3 overflow-x-auto pb-2" role="list" aria-label="Funil das leads de edifícios">
          {COLUNAS_FUNIL.map((e, i) => {
            const resultado = (RESULTADOS as readonly string[]).includes(e);
            return (
              <section key={e} role="listitem" aria-label={e} data-etapa={e}
                className={cn("bmg-cartao bmg-cascata flex w-[220px] shrink-0 flex-col gap-2 p-3", resultado && "bg-muted/40")}
                style={{ "--i": Math.min(i, 10) } as CSSProperties}>
                <header className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold">{e}</h2>
                  <span className="bmg-num rounded-full bg-muted px-2 text-xs font-semibold">0</span>
                </header>
                <p className="py-2 text-sm text-muted-foreground">Sem leads.</p>
              </section>
            );
          })}
        </div>
      </div>

      <Seccao titulo="A ficha de cada lead"
        texto="Cada lead abre a sua ficha: a jornada em 11 passos e os separadores do manual. Fica assim, sem dados, até as leads chegarem.">
        <FichaLeadEstrutura />
      </Seccao>
    </div>
  );
}

export default LeadsPagina;
