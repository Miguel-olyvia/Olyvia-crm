// BMG-Services (fase 2): o cartão da lead no funil (cartaoLeadBMG do protótipo): responsável, D+n desde a apresentação (âmbar perto
// do dia 30, vermelho no dia 30), os selos ICP/SQL/Ficha, classificação, nicho e direção, contacto, serviços, a barra da ficha de
// levantamento e o valor mensal (do Orçamento em diante), a validade, as reativações ou a perda. As setas movem UM passo (o servidor
// recusa se faltar uma condição); só aparecem a quem pode editar e com a lead em curso.
import { Link } from "react-router-dom";
import { Building2, Check, ChevronLeft, ChevronRight, Circle, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Avatar, fData, fEur } from "../pecas";
import type { CartaoLead as Cartao, EstadoChecklist } from "@/hooks/bmg/tiposF2";
import {
  CHAVES_ETAPAS, IDX_FECHO, IDX_ORCAMENTO, NOME_SERVICO, ROTULO_CLASSIFICACAO, TEXTO_GATE, rotuloEtapa,
} from "./regrasLeads";

function Gate({ estado, rotulo }: { estado: EstadoChecklist; rotulo: string }) {
  const I = estado === "ok" ? Check : estado === "falha" ? X : Circle;
  return (
    <span data-gate={rotulo} data-estado={estado} title={`${rotulo}: ${TEXTO_GATE[estado]}`}
      className={cn("bmg-chip gap-1 px-2 text-[11px]", estado === "ok" ? "sla-bom" : estado === "falha" ? "sla-mau" : "sla-sem")}>
      <I className="h-3 w-3" aria-hidden="true" /><span>{rotulo}</span><span className="sr-only">: {TEXTO_GATE[estado]}</span>
    </span>
  );
}

export function CartaoLead({ l, esbate, podeEditar, ocupado, aoAvancar, aoRecuar }: {
  l: Cartao;
  esbate?: boolean;
  podeEditar: boolean;
  ocupado?: boolean;
  aoAvancar: (l: Cartao) => void;
  aoRecuar: (l: Cartao) => void;
}) {
  const i = l.etapa_idx;
  const emCurso = !l.resultado;
  const dn = l.d_mais;
  const aberta = `/edificios/leads/${l.id}`;
  return (
    <article data-lead={l.id} data-etapa={l.coluna}
      className={cn("rounded-xl border bg-background p-3 shadow-sm transition-opacity", l.alerta_d30 && "border-destructive/60", esbate && "opacity-45")}>
      <div className="flex flex-wrap items-center gap-1.5">
        {l.responsavel_nome
          ? <Avatar nome={l.responsavel_nome} empresa="BMGest" tamanho={24} comNome />
          : <span className="grid h-6 w-6 place-items-center rounded-full border border-dashed text-[11px] text-muted-foreground" title="Sem comercial atribuído">?<span className="sr-only">Sem comercial atribuído</span></span>}
        {dn != null ? (
          <span data-dmais title="Dias desde que a proposta foi apresentada"
            className={cn("bmg-chip px-2 text-[11px]", l.alerta_d30 ? "sla-mau" : dn >= 20 ? "sla-medio" : "sla-info")}>D+{dn}</span>
        ) : null}
        <span className="ml-auto flex flex-wrap gap-1" aria-label="Gates">
          <Gate estado={l.gates.icp} rotulo="ICP" />
          <Gate estado={l.gates.sql} rotulo="SQL" />
          <Gate estado={l.gates.ficha ? "ok" : "por"} rotulo="Ficha" />
        </span>
      </div>
      <Link to={aberta} className="mt-2 block rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <h3 className="text-sm font-semibold leading-snug hover:underline">{l.nome}</h3>
      </Link>
      <p className="text-[11.5px] text-muted-foreground bmg-num">{l.numero}{l.demo ? " · demonstração" : ""}</p>
      <div className="mt-1.5 flex flex-wrap gap-1">
        {l.classificacao ? (
          <span className={cn("bmg-chip text-[11px]", l.classificacao === "sql" ? "e-m24" : l.classificacao === "mql" ? "e-clean" : "e-outra")}>
            {ROTULO_CLASSIFICACAO[l.classificacao]}
          </span>
        ) : null}
        {l.nicho ? <span className="bmg-chip e-outra text-[11px]">{l.nicho}</span> : null}
        <span className="bmg-chip e-outra text-[11px]">{l.direcao === "outbound" ? "Outbound" : "Inbound"}</span>
      </div>
      <p className="mt-1.5 text-xs text-muted-foreground">{[l.contacto_nome, l.decisor_cargo, l.zona || l.localizacao].filter(Boolean).join(" · ")}</p>
      <p className="text-xs text-muted-foreground">{l.servicos.map((s) => `${s} ${NOME_SERVICO[s]}`).join(" · ")}</p>
      {emCurso && i >= 4 ? (
        <>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" title="Ficha de levantamento" aria-hidden="true">
            <i className={cn("block h-full rounded-full", l.ficha_pct === 100 ? "bg-emerald-600" : "bg-[#4462ff]")} style={{ width: `${l.ficha_pct}%` }} />
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Levantamento <span className="bmg-num">{l.ficha_pct} %</span>
            {i >= IDX_ORCAMENTO ? <> · <b className="bmg-num font-semibold text-foreground">{l.preco_mensal != null ? `${fEur(l.preco_mensal)}/mês` : "sem orçamento"}</b></> : null}
          </p>
        </>
      ) : null}
      {dn != null && l.valida_ate ? (
        <p className={cn("mt-1 text-xs", l.alerta_d30 ? "font-semibold text-destructive" : "text-muted-foreground")}>
          <b>D+{dn}</b> · validade até {fData(l.valida_ate)}{l.alerta_d30 ? " · sem estado!" : ""}
        </p>
      ) : null}
      {l.resultado === "reativavel" && l.reativacoes.length ? (
        <p className="mt-1 text-xs text-muted-foreground">Reativações: {l.reativacoes.map((r) => fData(r.data)).join(" · ")}</p>
      ) : null}
      {l.resultado === "perdida" ? (
        <p className="mt-1 text-xs text-muted-foreground">Perdida em {rotuloEtapa(l.fecho_fase)}{l.fecho_concorrente ? ` · ${l.fecho_concorrente}` : ""}</p>
      ) : null}
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        {podeEditar && emCurso && i > 0 ? (
          <button type="button" disabled={ocupado} onClick={() => aoRecuar(l)} aria-label={`Recuar ${l.nome} para ${rotuloEtapa(anterior(l))}`}
            className="grid h-8 w-8 place-items-center rounded-md border hover:bg-muted disabled:opacity-50">
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : null}
        {podeEditar && emCurso && i < IDX_FECHO ? (
          <button type="button" disabled={ocupado} onClick={() => aoAvancar(l)} aria-label={`Avançar ${l.nome} para ${rotuloEtapa(seguinte(l))}`}
            className="grid h-8 w-8 place-items-center rounded-md border hover:bg-muted disabled:opacity-50">
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : null}
        <Link to={aberta} className="inline-flex h-8 items-center rounded-md border px-3 text-xs font-medium hover:bg-muted">Abrir</Link>
        {l.resultado === "ganha" && l.edificio_id ? (
          <Link to={`/edificios/${l.edificio_id}`} className="inline-flex h-8 items-center gap-1 rounded-md border px-3 text-xs font-medium hover:bg-muted">
            <Building2 className="h-3.5 w-3.5" aria-hidden="true" />Edifício
          </Link>
        ) : null}
      </div>
    </article>
  );
}

const anterior = (l: Cartao) => CHAVES_ETAPAS[l.etapa_idx - 1] ?? null;
const seguinte = (l: Cartao) => CHAVES_ETAPAS[l.etapa_idx + 1] ?? null;
