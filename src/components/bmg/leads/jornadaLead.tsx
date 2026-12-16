// BMG-Services (16/12): a navegação da ficha da lead. Barra fixa ao fazer scroll (jornada compacta dos 11 passos, separadores com
// percentagem de preenchimento e o indicador de gravação) e o painel «Para avançar falta» com a checklist das condições da etapa
// seguinte. A lista espelha as condições do servidor (bmg_op_bloqueios, f2-desenho-bd.md): um item fica ✓ quando o servidor já
// não o devolve em `bloqueios_avancar`. Desde 16/12 é um AVISO, não um bloqueio: pode-se avançar mesmo assim (com confirmação,
// fica registado no histórico). Aqui só se mostra e se leva ao campo certo.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AlertCircle, Check, ChevronDown, CircleDashed, Loader2, Lock, RotateCcw, Undo2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { docTabId, docTabPanelId } from "@/components/inventory/DocumentSheet";
import { condicaoDura, type Bloqueio, type DetalheLead } from "@/hooks/bmg/tiposF2";
import type { QuestLead } from "@/hooks/bmg/tiposQuest";
import type { DiagnosticoLeadF2e } from "@/hooks/bmg/tiposDiag";
import { useGravacao } from "./autoGravar";
import { ETAPAS, ROTULO_RESULTADO, SEPARADORES_LEAD, eSeparador, rotuloEtapa, type SeparadorLead } from "./regrasLeads";

/* ------------------------------------------------------------------ as condições (espelho de bmg_op_bloqueios) ------------------------------------------------------------------ */

/** As condições para CHEGAR à etapa de índice `min` ou seguintes, pela ordem do servidor. */
const CONDICOES: readonly { codigo: string; min: number; rotulo: string; separador: SeparadorLead }[] = [
  { codigo: "icp", min: 1, rotulo: "Filtro ICP com todas as respostas «sim»", separador: "qualificacao" },
  { codigo: "sql", min: 3, rotulo: "Todos os critérios SQL a «sim»", separador: "qualificacao" },
  { codigo: "classificacao", min: 4, rotulo: "Lead classificada como SQL", separador: "qualificacao" },
  { codigo: "visita", min: 5, rotulo: "Visita de levantamento feita", separador: "qualificacao" },
  { codigo: "ficha", min: 5, rotulo: "Ficha de levantamento a 100 %", separador: "levantamento" },
  { codigo: "diagnostico", min: 6, rotulo: "Diagnóstico com um problema completo", separador: "diagnostico" },
  { codigo: "orcamento", min: 7, rotulo: "Orçamento calculado", separador: "orcamento" },
  { codigo: "metodo", min: 7, rotulo: "Método BMG validado", separador: "orcamento" },
  { codigo: "controlo", min: 7, rotulo: "Folha CONTROLO verde", separador: "orcamento" },
  { codigo: "r2", min: 8, rotulo: "R2 agendada", separador: "proposta" },
  { codigo: "apresentada", min: 9, rotulo: "Proposta apresentada na R2", separador: "proposta" },
];

export interface ItemCondicao {
  codigo: string; titulo: string; texto: string | null; separador: SeparadorLead | null; ok: boolean; nova: boolean;
  /** Por cumprir e bloqueia sempre (o resto é aviso: pode avançar mesmo assim). */
  duro: boolean;
}

/** A checklist da etapa seguinte: as condições que o servidor verifica, com ✓ nas que já não devolve. */
export function condicoesAvancar(d: DetalheLead): ItemCondicao[] {
  if (d.lead.resultado || !d.proxima_etapa) return [];
  const alvo = d.lead.etapa_idx + 1;
  const bloq = new Map<string, Bloqueio>(d.bloqueios_avancar.map((b) => [b.codigo, b]));
  const semOrcamento = bloq.has("orcamento");
  const itens: ItemCondicao[] = CONDICOES.filter((c) => c.min <= alvo || bloq.has(c.codigo)).map((c) => {
    const b = bloq.get(c.codigo);
    // Sem orçamento calculado o servidor nem chega a ver o Método e a CONTROLO: ficam por cumprir.
    const implicita = !b && semOrcamento && (c.codigo === "metodo" || c.codigo === "controlo");
    const ok = !b && !implicita;
    return { codigo: c.codigo, titulo: b?.titulo ?? c.rotulo, texto: b?.texto ?? null, separador: c.separador, ok, nova: c.min === alvo, duro: b ? condicaoDura(b) : implicita };
  });
  for (const b of d.bloqueios_avancar) {
    if (!CONDICOES.some((c) => c.codigo === b.codigo)) {
      itens.push({ codigo: b.codigo, titulo: b.titulo, texto: b.texto, separador: eSeparador(b.separador) ? b.separador : null, ok: false, nova: true, duro: condicaoDura(b) });
    }
  }
  return itens;
}

export function PainelCondicoes({ d, itens, aoIr, pronto }: {
  d: DetalheLead; itens: ItemCondicao[]; aoIr: (i: ItemCondicao) => void; pronto: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  const feitos = itens.filter((i) => i.ok).length;
  const duros = itens.filter((i) => !i.ok && i.duro).length;
  const fim = !!d.lead.resultado;
  if (fim || !d.proxima_etapa) {
    return (
      <aside aria-label="Estado da jornada" className="bmg-fl-cond pronto">
        <p className="bmg-fl-cond-t">{fim ? `Jornada concluída · ${ROTULO_RESULTADO[d.lead.resultado!]}` : "Etapa final: Fecho"}</p>
        <p className="text-sm text-muted-foreground">{fim ? "A lead está fechada." : "A lead fecha-se como Ganha, Perdida ou Reativável no separador Fecho."}</p>
      </aside>
    );
  }
  const pct = itens.length ? Math.round((feitos / itens.length) * 100) : 100;
  return (
    <aside aria-label="O que falta para avançar" className={cn("bmg-fl-cond", pronto && "pronto", !pronto && !duros && "aviso")} data-testid="bmg-lead-condicoes">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="bmg-fl-cond-t">{pronto ? `Pronta para «${rotuloEtapa(d.proxima_etapa)}»` : `Para avançar para «${rotuloEtapa(d.proxima_etapa)}» falta`}</p>
          <p className="text-xs text-muted-foreground"><span className="bmg-num">{feitos} de {itens.length}</span> condições cumpridas{pronto ? "" : duros ? ` · ${duros} ${duros === 1 ? "bloqueia" : "bloqueiam"}` : " · são avisos, pode avançar na mesma"}</p>
        </div>
        <button type="button" className="bmg-fl-cond-abrir lg:hidden" aria-expanded={aberto} aria-controls="bmg-lead-cond-lista" onClick={() => setAberto((a) => !a)}>
          <span className="sr-only">{aberto ? "Esconder a lista" : "Mostrar a lista"}</span>
          <ChevronDown className={cn("h-4 w-4 transition-transform", aberto && "rotate-180")} aria-hidden="true" />
        </button>
      </div>
      <div className="bmg-fl-cond-barra" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Condições cumpridas">
        <i style={{ width: `${pct}%` }} />
      </div>
      <ul id="bmg-lead-cond-lista" className={cn("space-y-1", !aberto && "hidden lg:block")} data-testid="bmg-lead-bloqueios">
        {itens.map((i) => (
          <li key={i.codigo} data-codigo={i.codigo} data-ok={i.ok}>
            <button type="button" className={cn("bmg-fl-cond-i", i.ok && "ok", !i.ok && i.duro && "duro")} onClick={() => aoIr(i)} disabled={!i.separador}
              aria-label={`${i.titulo}: ${i.ok ? "cumprido" : i.duro ? "por cumprir, bloqueia" : "por cumprir, aviso"}${i.separador ? ". Abrir o campo." : ""}`}>
              <span className="bmg-fl-cond-m" aria-hidden="true">{i.ok ? <Check className="h-3.5 w-3.5" /> : i.duro ? <Lock className="h-3 w-3" /> : <CircleDashed className="h-3.5 w-3.5" />}</span>
              <span className="min-w-0 flex-1">
                <b>{i.titulo}</b>{!i.ok ? <span className={cn("bmg-lq-tipo-cond", i.duro && "duro")}>{i.duro ? "Bloqueia" : "Aviso"}</span> : null}
                {!i.ok && i.texto ? <span className="block text-xs font-normal text-muted-foreground">{i.texto}</span> : null}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {pronto ? <p className="text-xs text-muted-foreground lg:block">Tudo verde. Use «Avançar» ou <kbd className="bmg-fl-kbd">Ctrl</kbd>+<kbd className="bmg-fl-kbd">Enter</kbd>. O servidor confirma.</p>
        : duros ? <p className="text-xs text-muted-foreground">As condições marcadas «Bloqueia» têm de se cumprir antes de avançar; as outras são avisos.</p>
          : <p className="text-xs text-muted-foreground">Se quiser, preencha; se quiser avançar, «Avançar» pede confirmação e fica registado no histórico.</p>}
    </aside>
  );
}

/* ------------------------------------------------------------------ percentagem por separador ------------------------------------------------------------------ */

const cheio = (v: unknown) => v != null && String(v).trim() !== "";
const pctDe = (feitos: number, total: number) => (total ? Math.round((feitos / total) * 100) : 0);

/** As perguntas visíveis que contam para o gate e quantas estão cumpridas, pelo que o servidor devolve (bmg_quest_ler_lead). */
function gateQuest(q: QuestLead, chaves: readonly string[], cumprida: (p: { resposta?: unknown; ok?: boolean }) => boolean): [number, number] {
  const ps = q.questionarios.filter((x) => chaves.includes(x.chave)).flatMap((x) => x.seccoes.filter((s) => s.visivel !== false && s.modo === "simples"))
    .flatMap((s) => s.perguntas).filter((p) => p.papel_gate && p.visivel !== false);
  return [ps.filter(cumprida).length, ps.length];
}

/** O preenchimento de cada separador (só apresentação; vem do servidor). Fecho: sem percentagem. */
export function pctSeparadores(d: DetalheLead, q?: QuestLead | null): Partial<Record<SeparadorLead, number>> {
  const l = d.lead;
  const resumo = [l.nome, l.contacto_nome, l.contacto_funcao, l.telefone, l.email, l.origem, l.motivo_classificacao, l.direcao, l.decisor_cargo, l.nicho,
    l.modelo, l.localizacao, l.zona, l.responsavel_pessoa_id, l.proxima_acao, l.pisos, l.caves, l.estilo];
  const perguntas = [...d.qualificacao.icp, ...d.qualificacao.sql];
  const diag = [d.diagnostico.problemas, d.diagnostico.solucao, d.diagnostico.resultado];
  const diagEstado = (d.diagnostico as DiagnosticoLeadF2e).estado ?? null;
  const c = d.orcamento.calculo;
  const orc = [!!c?.disponivel, !!c?.disponivel && !c.aviso_valores_exemplo, !!c?.controlo_verde];
  const slides = d.proposta?.slides ?? [];
  const prop = [...slides.map(Boolean), !!d.proposta?.r2_em, d.proposta?.estado === "apresentada"];
  return {
    resumo: pctDe(resumo.filter(cheio).length, resumo.length),
    qualificacao: q ? pctDe(...gateQuest(q, ["icp", "sql"], (p) => p.resposta != null)) : pctDe(perguntas.filter((p) => p.resposta).length, perguntas.length),
    levantamento: q ? q.estados.ficha.pct : d.levantamento.completude.pct,
    // F2e: a parte de problemas completos (bmg_diag_estado, em bmg_ler_lead.diagnostico.estado); o questionário já não tem diagnóstico.
    diagnostico: diagEstado ? diagEstado.pct : q ? pctDe(...gateQuest(q, ["diagnostico"], (p) => !!p.ok)) : pctDe(diag.filter(cheio).length, 3),
    orcamento: pctDe(orc.filter(Boolean).length, 3),
    proposta: pctDe(prop.filter(Boolean).length, 15),
  };
}

/* ------------------------------------------------------------------ o indicador de gravação ------------------------------------------------------------------ */

function haQuanto(em: number, agora: number): string {
  const s = Math.max(0, Math.round((agora - em) / 1000));
  if (s < 5) return "agora mesmo";
  if (s < 60) return `há ${s} s`;
  const m = Math.round(s / 60);
  return m < 60 ? `há ${m} min` : "há mais de uma hora";
}

export function IndicadorGravacao() {
  const g = useGravacao();
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    if (g.fase !== "guardado") return;
    setAgora(Date.now());
    const t = setInterval(() => setAgora(Date.now()), 5000);
    return () => clearInterval(t);
  }, [g.fase, g.em]);
  return (
    <div className="bmg-fl-grav" data-fase={g.fase} data-testid="bmg-lead-gravacao">
      <span aria-live="polite" role="status" className="inline-flex items-center gap-1.5">
        {g.fase === "a-guardar" ? <><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />A guardar…</>
          : g.fase === "guardado" && g.em ? <><Check className="h-3.5 w-3.5" aria-hidden="true" />Guardado · {haQuanto(g.em, agora)}</>
            : g.fase === "erro" ? <><AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />Erro{g.rotulo ? ` em «${g.rotulo}»` : ""}</>
              : <><span className="bmg-fl-grav-ponto" aria-hidden="true" />Gravação automática</>}
      </span>
      {g.fase === "erro" && g.tentar ? (
        <button type="button" className="bmg-fl-grav-b" onClick={g.tentar}><RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />Tentar de novo</button>
      ) : null}
      {g.podeDesfazer && g.fase !== "a-guardar" ? (
        <button type="button" className="bmg-fl-grav-b" onClick={() => void g.desfazer()} title="Ctrl+Z" aria-label={`Desfazer: ${g.podeDesfazer} (Ctrl+Z)`}>
          <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />Desfazer
        </button>
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ a barra fixa: jornada + separadores ------------------------------------------------------------------ */

export function BarraFicha({ d, q, sep, aoMudar, idBase }: { d: DetalheLead; q?: QuestLead | null; sep: SeparadorLead; aoMudar: (s: SeparadorLead) => void; idBase: string }) {
  const l = d.lead;
  const i = l.etapa_idx;
  const fim = !!l.resultado;
  const prog = fim ? 100 : Math.round((i / 10) * 100);
  const pcts = pctSeparadores(d, q);
  const ids = SEPARADORES_LEAD.map((s) => s.id);
  const lista = useRef<HTMLDivElement>(null);
  const [ind, setInd] = useState<{ x: number; w: number } | null>(null);

  useLayoutEffect(() => {
    const el = lista.current?.querySelector<HTMLElement>(`[aria-selected="true"]`);
    if (!el) return;
    setInd({ x: el.offsetLeft, w: el.offsetWidth });
    el.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  }, [sep, d]);

  return (
    <div className="bmg-fl-topo" data-testid="bmg-lead-barra">
      <div className="bmg-fl-jorn">
        <p className="bmg-fl-jorn-t">
          <b>{fim ? `Jornada concluída · ${ROTULO_RESULTADO[l.resultado!]}` : `Passo ${i + 1} de 11 · ${rotuloEtapa(l.etapa)}`}</b>
          <span className="bmg-num text-muted-foreground"> · {prog} %</span>
        </p>
        <ol aria-label="Jornada comercial" className="bmg-fl-passos" style={{ ["--f" as string]: String(prog / 100) }}>
          {ETAPAS.map((e, k) => {
            const feito = fim || k < i;
            const atual = !fim && k === i;
            return (
              <li key={e} aria-current={atual ? "step" : undefined} className={cn(feito && "feito", atual && "atual")} title={e}>
                <span className="bmg-fl-ponto" aria-hidden="true">{feito ? <Check className="h-2.5 w-2.5" /> : null}</span>
                <span className="sr-only">{e}{feito ? " (feito)" : ""}</span>
              </li>
            );
          })}
        </ol>
        <IndicadorGravacao />
      </div>
      <div className="bmg-fl-sepl">
        <div ref={lista} role="tablist" aria-label="Secções da lead" className="bmg-fl-tabs">
          {SEPARADORES_LEAD.map((t, k) => {
            const on = t.id === sep;
            const p = pcts[t.id];
            return (
              <button key={t.id} id={docTabId(idBase, t.id)} type="button" role="tab" className="bmg-fl-tab" aria-selected={on}
                aria-controls={docTabPanelId(idBase, t.id)} tabIndex={on ? 0 : -1} onClick={() => aoMudar(t.id)}
                onKeyDown={(e) => {
                  const j = e.key === "ArrowRight" ? (k + 1) % ids.length : e.key === "ArrowLeft" ? (k - 1 + ids.length) % ids.length
                    : e.key === "Home" ? 0 : e.key === "End" ? ids.length - 1 : -1;
                  if (j < 0) return;
                  e.preventDefault();
                  e.stopPropagation();
                  aoMudar(ids[j]!);
                  document.getElementById(docTabId(idBase, ids[j]!))?.focus();
                }}>
                <span>{t.rotulo}</span>
                {p != null ? (
                  <span className={cn("bmg-fl-tab-p", p === 100 && "ok")}>
                    <span aria-hidden="true">{p === 100 ? <Check className="h-3 w-3" /> : `${p}%`}</span>
                    <span className="sr-only">{`(${p} % preenchido)`}</span>
                  </span>
                ) : null}
              </button>
            );
          })}
          {ind ? <span className="bmg-fl-tabs-ind" aria-hidden="true" style={{ width: ind.w, transform: `translateX(${ind.x}px)` }} /> : null}
        </div>
      </div>
    </div>
  );
}

/** O alvo do foco para cada condição (data-alvo nos painéis). */
export const ALVO_CONDICAO: Record<string, string> = {
  icp: "icp", sql: "sql", classificacao: "sql", visita: "visita", ficha: "ficha", diagnostico: "diagnostico", orcamento: "orcamento",
  metodo: "orcamento", controlo: "controlo", r2: "r2", apresentada: "apresentada", morada: "localizacao", nome: "nome", etapa: "fecho",
};
