// BMG-Services (fase 2): Leads de edifícios (/edificios/leads, no menu CRM), ligadas a bmg_ler_leads (vLeadsBMG do protótipo): a
// banda de herói com a linha de hoje (em curso, em proposta, sem estado ao dia 30) e o mini-funil das 11 etapas, «Nova lead» (só a
// quem pode editar), o alerta «sem estado ao dia 30», os 4 KPI (clicáveis como filtro: esbatem os cartões que não contam), a
// pesquisa e o funil em colunas (11 etapas + Ganha, Perdida, Reativável) com o valor mensal por coluna e os cartões. As setas dos
// cartões movem UM passo; o servidor decide e, se faltar uma condição, diz o quê. Cada cartão abre a ficha (/edificios/leads/:id).
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import { Building2, CheckCircle2, Euro, KanbanSquare, Plus, Search, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useLeads } from "@/hooks/bmg/useLeads";
import { useOrgAtiva } from "@/hooks/bmg/escritaBmg";
import type { CartaoLead as Cartao } from "@/hooks/bmg/tiposF2";
import { Anel, BandaHeroi, Barras, Carregando, EmPreparacao, ErroLeitura, KpiRico, VazioIlustrado, fEur } from "../pecas";
import { CartaoLead } from "./CartaoLead";
import { DialogoNovaLead, useMoverLead } from "./DialogosLead";
import {
  CHAVES_COLUNAS, CHAVES_ETAPAS, CHAVES_RESULTADOS, COLUNAS_FUNIL, ETAPAS, IDX_FECHO, IDX_ORCAMENTO, IDX_PROPOSTA, rotuloCurto,
} from "./regrasLeads";

type FiltroKpi = "" | "mqlsql" | "proposta" | "ganhas";
const ROTULO_FILTRO: Record<Exclude<FiltroKpi, "">, string> = { mqlsql: "MQL e SQL", proposta: "em proposta ou depois", ganhas: "ganhas" };

const passaFiltro = (l: Cartao, kf: FiltroKpi): boolean =>
  !kf ? true
    : kf === "mqlsql" ? !l.resultado && (l.classificacao === "mql" || l.classificacao === "sql")
      : kf === "proposta" ? !l.resultado && l.etapa_idx >= IDX_PROPOSTA
        : l.resultado === "ganha";

/** O mini-funil da banda de herói: uma barra por etapa, na proporção das leads em curso. Decorativo (os números estão no funil). */
function MiniFunil({ n }: { n: readonly number[] }) {
  const max = Math.max(1, ...n);
  return (
    <div className="flex h-[120px] items-end gap-[5px]" aria-hidden="true">
      {ETAPAS.map((e, k) => (
        <span key={e} title={`${e}: ${n[k] ?? 0}`} className="grid h-full w-[30px] grid-rows-[1fr_auto] justify-items-center gap-1">
          <i className="bmg-entra w-full self-end rounded-t-[7px] rounded-b-[3px] bg-gradient-to-b from-[#8c9dff] to-[#4462ff] opacity-80"
            style={{ height: `${Math.max(6, ((n[k] ?? 0) / max) * 100)}%`, animationDelay: `${k * 40}ms` } as CSSProperties} />
          <small className="text-[10px] text-muted-foreground">{rotuloCurto(e)}</small>
        </span>
      ))}
    </div>
  );
}

export function LeadsPagina() {
  const org = useOrgAtiva();
  const [kf, setKf] = useState<FiltroKpi>("");
  const [texto, setTexto] = useState("");
  const [pesquisa, setPesquisa] = useState("");
  const [nova, setNova] = useState(false);
  const alternar = (f: FiltroKpi) => setKf((x) => (x === f ? "" : f));
  const { dados, carregando, emPreparacao, erro, recarregar } = useLeads({ texto: pesquisa || undefined });
  const { mover, ocupado, dialogo } = useMoverLead();

  useEffect(() => { const antes = document.title; document.title = "Olyvia · Leads de edifícios"; return () => { document.title = antes; }; }, []);
  useEffect(() => { const t = setTimeout(() => setPesquisa(texto.trim()), 300); return () => clearTimeout(t); }, [texto]);

  const leads = useMemo(() => dados?.leads ?? [], [dados]);
  const kpis = dados?.kpis;
  const podeEditar = !!dados?.pode_editar;
  const funil = CHAVES_ETAPAS.map((e) => dados?.funil.find((f) => f.etapa === e)?.n ?? 0);
  const d30 = leads.filter((l) => l.alerta_d30);
  const emProp = leads.filter((l) => !l.resultado && l.etapa_idx >= IDX_PROPOSTA);
  const emCurso = kpis?.em_curso ?? 0;
  const fechadas = kpis?.fechadas ?? 0;

  if (emPreparacao) return <div data-testid="bmg-leads"><EmPreparacao texto="As leads de edifícios ainda não estão ligadas à base de dados desta empresa." /></div>;

  return (
    <div className="space-y-6" data-testid="bmg-leads">
      <BandaHeroi
        etiqueta="BMG-Services · jornada comercial do manual"
        titulo="Leads de edifícios"
        texto="Entrada → MQL → R1 → SQL → visita de levantamento → diagnóstico → orçamento → proposta → R2 → follow-up → fecho. Cada passagem respeita os gates do manual."
        hoje={{
          texto: `${emCurso} em curso · ${kpis?.em_proposta ?? 0} em proposta ou depois${d30.length ? ` · ${d30.length} sem estado ao dia 30` : ""}`,
          quente: d30.length > 0,
        }}
        acoes={podeEditar && org ? (
          <Button type="button" size="lg" className="bmg-btn-pri gap-1.5" onClick={() => setNova(true)}><Plus className="h-4 w-4" aria-hidden="true" />Nova lead</Button>
        ) : null}
        lado={<MiniFunil n={funil} />}
      />

      {d30.length ? (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden="true" />
          <p>
            Nenhuma proposta chega ao dia 30 sem estado:{" "}
            {d30.map((l, k) => (
              <span key={l.id}>{k ? ", " : ""}<Link className="font-semibold underline underline-offset-2" to={`/edificios/leads/${l.id}`}>{l.nome}</Link></span>
            ))}.
          </p>
        </div>
      ) : null}

      <div className="bmg-kpis">
        <KpiRico rotulo="Em curso" valor={emCurso} icone={KanbanSquare} sub="por etapa da jornada" visual={<Barras valores={funil} />}
          style={{ "--i": 0 } as CSSProperties} aoClicar={() => setKf("")} ativo={kf === ""} rotuloAcao="Mostrar todas as leads" />
        <KpiRico rotulo="MQL e SQL" valor={kpis?.mql_sql ?? 0} icone={CheckCircle2}
          sub={emCurso ? `${Math.round(((kpis?.mql_sql ?? 0) / emCurso) * 100)} % das leads em curso` : "das leads em curso"}
          visual={<Anel pct={emCurso ? ((kpis?.mql_sql ?? 0) / emCurso) * 100 : 0} tamanho={52} espessura={7} />}
          style={{ "--i": 1 } as CSSProperties} aoClicar={() => alternar("mqlsql")} ativo={kf === "mqlsql"} rotuloAcao="Mostrar só as leads MQL e SQL" />
        <KpiRico rotulo="Valor mensal em proposta" valor={fEur(kpis?.valor_mensal_proposta ?? 0)} icone={Euro}
          sub={`${kpis?.em_proposta ?? 0} ${(kpis?.em_proposta ?? 0) === 1 ? "lead" : "leads"} em proposta ou depois`}
          visual={<Barras valores={emProp.map((l) => Number(l.preco_mensal) || 0)} />}
          style={{ "--i": 2 } as CSSProperties} aoClicar={() => alternar("proposta")} ativo={kf === "proposta"} rotuloAcao="Mostrar só as leads em proposta ou depois" />
        <KpiRico rotulo="Ganhas" valor={kpis?.ganhas ?? 0} icone={Building2} tom="ok"
          sub={fechadas ? `${Math.round(((kpis?.ganhas ?? 0) / fechadas) * 100)} % das fechadas` : "ainda nenhuma fechada"}
          visual={<Anel pct={fechadas ? ((kpis?.ganhas ?? 0) / fechadas) * 100 : 0} tamanho={52} espessura={7} />}
          style={{ "--i": 3 } as CSSProperties} aoClicar={() => alternar("ganhas")} ativo={kf === "ganhas"} rotuloAcao="Mostrar só as leads ganhas" />
      </div>

      {kf ? (
        <p className="flex flex-wrap items-center gap-x-1.5 text-sm text-muted-foreground" aria-live="polite">
          <span>A destacar só as leads <b className="font-semibold text-foreground">{ROTULO_FILTRO[kf]}</b>.</span>
          <button type="button" className="rounded px-1 font-semibold text-primary underline underline-offset-[3px]" onClick={() => setKf("")}>Mostrar todas</button>
        </p>
      ) : null}

      {erro ? <ErroLeitura erro={erro} aoTentar={() => recarregar()} /> : null}

      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-muted-foreground">Use as setas para mover uma etapa de cada vez. Se faltar um gate, a lead não avança e mostramos o que falta.</p>
          <label className="relative block w-full max-w-xs">
            <span className="sr-only">Pesquisar leads</span>
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <input type="search" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Nome, contacto ou número"
              className="h-10 w-full rounded-lg border border-input bg-background pl-9 pr-3 text-sm" />
          </label>
        </div>
        {carregando ? <Carregando texto="A carregar as leads…" /> : !leads.length && !erro ? (
          <div className="bmg-painel">
            <VazioIlustrado titulo={pesquisa ? "Nenhuma lead com esta pesquisa." : "Ainda sem leads de edifícios."}
              texto={pesquisa ? "Tente outro nome, contacto ou número." : podeEditar ? "Crie a primeira com «Nova lead»." : undefined} className="border-0 shadow-none" />
          </div>
        ) : null}
        <div className="flex gap-3 overflow-x-auto pb-2" role="list" aria-label="Funil das leads de edifícios">
          {CHAVES_COLUNAS.map((k, i) => {
            const resultado = (CHAVES_RESULTADOS as readonly string[]).includes(k);
            const cs = leads.filter((l) => l.coluna === k);
            const valor = i >= IDX_ORCAMENTO && i <= IDX_FECHO ? cs.reduce((a, l) => a + (Number(l.preco_mensal) || 0), 0) : 0;
            const nome = COLUNAS_FUNIL[i];
            return (
              <section key={k} role="listitem" aria-label={nome} data-etapa={nome} data-chave={k}
                className={cn("bmg-cartao bmg-cascata flex w-[240px] shrink-0 flex-col gap-2 p-3", resultado && "bg-muted/40")}
                style={{ "--i": Math.min(i, 10) } as CSSProperties}>
                <header className="flex flex-wrap items-center justify-between gap-x-2">
                  <h2 className="text-sm font-semibold">{nome}</h2>
                  <span className="bmg-num rounded-full bg-muted px-2 text-xs font-semibold" aria-label={`${cs.length} leads`}>{cs.length}</span>
                  {valor > 0 ? <span className="bmg-num w-full text-xs text-muted-foreground" data-valor-coluna>{fEur(valor)}/mês</span> : null}
                </header>
                {cs.length ? cs.map((l) => (
                  <CartaoLead key={l.id} l={l} esbate={!passaFiltro(l, kf)} podeEditar={podeEditar} ocupado={ocupado}
                    aoAvancar={(x) => mover(x, 1, x.d_mais != null)} aoRecuar={(x) => mover(x, -1, x.d_mais != null)} />
                )) : <p className="py-2 text-sm text-muted-foreground">Sem leads.</p>}
              </section>
            );
          })}
        </div>
      </div>

      {nova && org ? <DialogoNovaLead org={org} aoFechar={() => setNova(false)} /> : null}
      {dialogo}
    </div>
  );
}

export default LeadsPagina;
