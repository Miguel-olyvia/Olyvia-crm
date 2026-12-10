// 10/12 (Rúben: «não gosto de bolinhas»). A base de conhecimento (olyvia_conhecimento) em lista, em vez do grafo: procura-se, escolhe-se
// o tipo, e carregar numa nota abre-a ao lado com o texto, os dados e as ligações (os temas e os agentes continuam a ser notas,
// alcançáveis pelas ligações). O ?no= do endereço abre a nota (o Controlo de Gestão liga para aqui assim).
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, BarChart3, FileText, HardHat, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { agente, DEGRAUS } from "@/emylia/estudioObra/agentes";
import {
  CORES, NOMES_TIPO, TIPOS_NO, ligacoesDoNo, procurar, vizinhos,
  type Grafo, type NoGrafo, type ObraCerebro, type TipoNo,
} from "./grafoConhecimento";
import { ROTULO_MODO } from "./painelCerebro";

const FOCO = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background";
const FMT_EUR = new Intl.NumberFormat("pt-PT", { style: "currency", currency: "EUR", useGrouping: "always" } as unknown as Intl.NumberFormatOptions);
const eur = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? FMT_EUR.format(v) : "—");
const pct = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? `${(Math.round(v * 1000) / 10).toLocaleString("pt-PT")}%` : "—");
const dataPt = (v: unknown) => (typeof v === "string" && v ? new Date(v).toLocaleDateString("pt-PT", { day: "numeric", month: "long", year: "numeric" }) : null);
const quando = (v: string | null) => (v ? new Date(v).toLocaleString("pt-PT", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : null);
/** A cor de cada tipo, legível em fundo claro (as do grafo eram para fundo escuro). */
const corDoTipo = (t: TipoNo) => (t === "agente" ? "#8c6df2" : t === "resumo" ? "#6d28d9" : CORES[t]);

/** A ordem da lista: primeiro o que explica (o guia, o resumo do dia), depois o que é de cada negócio. */
const ORDEM: TipoNo[] = ["guia", "resumo", "obra", "negocio", "orcamento", "custos", "tema"];
const PAGINA = 30;
/** Na nota, as propostas que pedem decisão vêm primeiro. */
const PESO = { pede: 0, prazo: 1, ja: 2, ver: 3 } as const;

export function BaseConhecimento({ grafo, carregado, onAbrir }: { grafo: Grafo; carregado: boolean; onAbrir(id: string): void }) {
  const [pesquisa, setPesquisa] = useState("");
  const [tipo, setTipo] = useState<TipoNo | "todas">("todas");
  const [mostrar, setMostrar] = useState(PAGINA);
  useEffect(() => setMostrar(PAGINA), [pesquisa, tipo]);
  const notas = useMemo(() => grafo.nos.filter((x) => x.tipo !== "agente"), [grafo]);
  const contagem = useMemo(() => { const m = new Map<TipoNo, number>(); for (const x of notas) m.set(x.tipo, (m.get(x.tipo) ?? 0) + 1); return m; }, [notas]);
  const lista = useMemo(() => {
    const doTipo = notas.filter((x) => tipo === "todas" || x.tipo === tipo);
    if (pesquisa.trim()) {
      const ids = procurar({ nos: doTipo, arestas: [] }, pesquisa);
      const porId = new Map(doTipo.map((x) => [x.id, x]));
      return ids.map((id) => porId.get(id)!).filter(Boolean);
    }
    return [...doTipo].sort((a, b) => ORDEM.indexOf(a.tipo) - ORDEM.indexOf(b.tipo) || (b.numero ?? 0) - (a.numero ?? 0) || a.titulo.localeCompare(b.titulo, "pt"));
  }, [notas, tipo, pesquisa]);

  if (!carregado) return <p className="py-10 text-center text-muted-foreground">A ler a base de conhecimento…</p>;
  if (notas.length === 0) return <p className="rounded-2xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">Ainda não há nada na base de conhecimento. Atualiza-se de 15 em 15 minutos no servidor e de 10 em 10 na página dos Negócios.</p>;

  return (
    <div>
      <p className="text-sm text-muted-foreground">Tudo o que a Olyvia sabe da empresa: o guia, o resumo do dia, cada negócio, orçamento, custos e obra. É daqui que lê quando lhe falas por voz ou no chat.</p>
      <div className="mt-3 flex flex-col gap-3 lg:flex-row lg:items-center">
        <label className="relative block w-full lg:max-w-sm">
          <span className="sr-only">Procurar na base de conhecimento</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input type="search" value={pesquisa} onChange={(e) => setPesquisa(e.target.value)} placeholder="Procurar cliente, número ou assunto…"
            onKeyDown={(e) => { if (e.key === "Enter" && lista[0]) { e.preventDefault(); onAbrir(lista[0].id); } if (e.key === "Escape") setPesquisa(""); }}
            className="min-h-11 w-full rounded-xl border border-border bg-card pl-9 pr-3 text-sm shadow-sm outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/30" />
        </label>
        <div role="group" aria-label="Mostrar por tipo" className="flex flex-wrap gap-1.5">
          {(["todas", ...ORDEM.filter((t) => contagem.get(t))] as const).map((t) => {
            const on = tipo === t;
            return (
              <button key={t} type="button" aria-pressed={on} onClick={() => setTipo(t)}
                className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition", FOCO,
                  on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card hover:bg-muted")}>
                {t !== "todas" && <span className="h-2.5 w-2.5 rounded-full ring-1 ring-black/10" style={{ background: corDoTipo(t) }} aria-hidden="true" />}
                {t === "todas" ? "Todas" : NOMES_TIPO[t].varios}
                <span className={cn("tabular-nums", on ? "text-primary-foreground/80" : "text-muted-foreground")}>{(t === "todas" ? notas.length : contagem.get(t) ?? 0).toLocaleString("pt-PT")}</span>
              </button>
            );
          })}
        </div>
      </div>
      <p role="status" className="mt-3 text-[13px] text-muted-foreground">
        {pesquisa.trim() ? (lista.length ? `${lista.length.toLocaleString("pt-PT")} ${lista.length === 1 ? "nota" : "notas"} · Enter abre a primeira` : "Nada encontrado.") : `${lista.length.toLocaleString("pt-PT")} ${lista.length === 1 ? "nota" : "notas"}`}
      </p>
      {lista.length > 0 && (
        <ul className="mt-2 divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card">
          {lista.slice(0, mostrar).map((x) => (
            <li key={x.id}>
              <button type="button" onClick={() => onAbrir(x.id)} className={cn("flex min-h-14 w-full items-center gap-3 px-3 py-2.5 text-left transition hover:bg-muted/60 sm:px-4", FOCO, "focus-visible:ring-inset focus-visible:ring-offset-0")}>
                <span className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-black/10" style={{ background: corDoTipo(x.tipo) }} aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium">{x.titulo}</span>
                  <span className="block truncate text-xs text-muted-foreground">{NOMES_TIPO[x.tipo].um}{x.atualizado ? ` · ${quando(x.atualizado)}` : ""}{x.texto && x.tipo === "guia" ? ` · ${x.texto.slice(0, 140)}` : ""}</span>
                </span>
                {x.decisoes > 0 && <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900 dark:bg-amber-500/15 dark:text-amber-300">{x.decisoes} {x.decisoes === 1 ? "decisão" : "decisões"}</span>}
                <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {lista.length > mostrar && (
        <button type="button" onClick={() => setMostrar((m) => m + PAGINA)} className={cn("mt-3 inline-flex min-h-11 w-full items-center justify-center rounded-xl border border-border bg-card text-sm font-semibold hover:bg-muted", FOCO)}>
          Mostrar mais {Math.min(PAGINA, lista.length - mostrar)} <span className="ml-1 font-normal text-muted-foreground">({(lista.length - mostrar).toLocaleString("pt-PT")} por ver)</span>
        </button>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ a nota aberta

/** Os dados de uma nota, em linhas legíveis (sem nomes técnicos). */
function linhasDosDados(x: NoGrafo): { rot: string; valor: string }[] {
  const d = x.dados as Record<string, unknown>;
  const L: { rot: string; valor: string | null | undefined }[] = [];
  switch (x.tipo) {
    case "negocio":
      L.push({ rot: "Fase", valor: d.fase as string }, { rot: "Proposta (com IVA)", valor: d.valor != null ? eur(d.valor) : null },
        { rot: "Obra", valor: d.obra as string }, { rot: "Enviada", valor: dataPt(d.enviada) }, { rot: "Aceite", valor: dataPt(d.aceite) });
      if (d.perdido) L.push({ rot: "Estado", valor: "Perdido" });
      break;
    case "orcamento": {
      const t = (d.totais ?? {}) as Record<string, number>;
      L.push({ rot: "Sem IVA", valor: eur(t.base) }, { rot: "IVA", valor: eur(t.iva) }, { rot: "Total com IVA", valor: eur(t.total) },
        { rot: "Linhas", valor: Array.isArray(d.linhas) ? String(d.linhas.length) : null }, { rot: "Desconto", valor: d.desconto ? `${d.desconto}%` : null },
        { rot: "Aceite", valor: dataPt(d.aceite) });
      const c = d.contrato as { total?: number } | null;
      if (c?.total) L.push({ rot: "Contrato com adendas", valor: eur(c.total) });
      break;
    }
    case "custos":
      L.push({ rot: "Custo previsto", valor: eur(d.custo) }, { rot: "Venda sem IVA", valor: eur(d.venda) }, { rot: "Margem prevista", valor: pct(d.margem) },
        { rot: "Lucro previsto", valor: eur(d.lucro) }, { rot: "Horas previstas", valor: d.horas != null ? `${d.horas} h` : null },
        { rot: "Custo real até agora", valor: d.custoReal != null ? eur(d.custoReal) : null }, { rot: "Horas registadas", valor: d.horasRegistadas ? `${d.horasRegistadas} h` : null });
      break;
    case "obra":
      L.push({ rot: "Estado", valor: d.estado as string }, { rot: "Acaba", valor: d.fim as string }, { rot: "Decisões à espera", valor: String(x.decisoes) });
      break;
    case "resumo":
      L.push({ rot: "Obras", valor: d.obras != null ? String(d.obras) : null }, { rot: "Decisões à espera", valor: d.decisoes != null ? String(d.decisoes) : null },
        { rot: "Feitas hoje pelos agentes", valor: d.feitos != null ? String(d.feitos) : null });
      break;
    default: break;
  }
  return L.filter((y): y is { rot: string; valor: string } => !!y.valor);
}

export function NotaConhecimento({ no, grafo, obras, onFechar, onAbrir }: { no: NoGrafo | null; grafo: Grafo; obras: ObraCerebro[]; onFechar(): void; onAbrir(id: string): void }) {
  return (
    <Sheet open={!!no} onOpenChange={(v) => { if (!v) onFechar(); }}>
      <SheetContent side="right" hideClose className="flex w-full flex-col gap-0 p-0 sm:max-w-md">
        {no && <ConteudoNota n={no} grafo={grafo} obras={obras} onFechar={onFechar} onAbrir={onAbrir} />}
      </SheetContent>
    </Sheet>
  );
}

function ConteudoNota({ n, grafo, obras, onFechar, onAbrir }: { n: NoGrafo; grafo: Grafo; obras: ObraCerebro[]; onFechar(): void; onAbrir(id: string): void }) {
  const lig = ligacoesDoNo(n, grafo);
  const viz = [...vizinhos(grafo, n.id)].map((id) => grafo.nos.find((x) => x.id === id)!).filter(Boolean)
    .sort((a, b) => TIPOS_NO.indexOf(a.tipo) - TIPOS_NO.indexOf(b.tipo) || a.rotulo.localeCompare(b.rotulo, "pt"));
  const dados = linhasDosDados(n);
  const obra = n.tipo === "obra" ? obras.find((o) => o.numero === n.numero) : null;
  const ag = n.agente ? agente(n.agente) : null;
  const doAgente = n.agente ? obras.map((o) => ({ o, P: o.propostas.filter((x) => x.agente === n.agente) })).filter((x) => x.P.length) : [];
  // um só botão principal: o Estúdio da obra quando há obra, senão o negócio
  const principal = lig.obra ? { to: lig.obra, rot: n.decisoes > 0 ? "Decidir na obra" : "Abrir o Estúdio da obra", Icone: HardHat } : lig.negocio ? { to: lig.negocio, rot: "Abrir o negócio", Icone: ArrowRight } : null;

  return (
    <>
      <div className="flex shrink-0 items-start gap-3 border-b border-border p-4">
        <span className="mt-1.5 h-3 w-3 shrink-0 rounded-full ring-1 ring-black/10" style={{ background: corDoTipo(n.tipo) }} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <SheetDescription className="text-xs font-semibold uppercase tracking-wide">{NOMES_TIPO[n.tipo].um}{n.atualizado ? ` · ${quando(n.atualizado)}` : ""}</SheetDescription>
          <SheetTitle className="text-lg leading-snug">{n.titulo}</SheetTitle>
        </div>
        <button type="button" onClick={onFechar} aria-label="Fechar a nota" className={cn("grid h-11 w-11 shrink-0 place-items-center rounded-xl text-muted-foreground transition hover:bg-muted hover:text-foreground", FOCO)}>
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 pb-24">
        {n.decisoes > 0 && (
          <p className="rounded-xl bg-amber-100 px-3 py-2 text-sm font-medium text-amber-900 dark:bg-amber-500/15 dark:text-amber-300">
            {n.decisoes === 1 ? "1 decisão dos agentes à espera" : `${n.decisoes} decisões dos agentes à espera`}
          </p>
        )}
        {principal && (
          <Link to={principal.to} className={cn("flex min-h-11 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm transition hover:bg-primary/90", FOCO)}>
            <principal.Icone className="h-4 w-4" aria-hidden="true" />{principal.rot}
          </Link>
        )}
        {(lig.relatorio || (lig.obra && lig.negocio)) && (
          <div className="flex flex-wrap gap-2 text-sm">
            {lig.obra && lig.negocio && <Link to={lig.negocio} className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border px-3 font-medium hover:bg-muted", FOCO)}><FileText className="h-4 w-4" aria-hidden="true" />O negócio</Link>}
            {lig.relatorio && <Link to={lig.relatorio} className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-border px-3 font-medium hover:bg-muted", FOCO)}><BarChart3 className="h-4 w-4" aria-hidden="true" />O relatório</Link>}
          </div>
        )}
        {dados.length > 0 && (
          <dl className="grid grid-cols-2 gap-2">
            {dados.map((x) => (
              <div key={x.rot} className="rounded-xl border border-border bg-muted/30 px-3 py-2">
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{x.rot}</dt>
                <dd className="text-sm font-semibold tabular-nums">{x.valor}</dd>
              </div>
            ))}
          </dl>
        )}
        {ag && (
          <div className="space-y-2 text-sm">
            <p className="leading-relaxed">Vigia {ag.vigia}.</p>
            {doAgente.length === 0 ? <p className="text-muted-foreground">Sem propostas nas obras agora.</p> : (
              <ul className="space-y-1.5">
                {doAgente.slice(0, 20).map(({ o, P }) => (
                  <li key={o.numero} className="rounded-xl border border-border p-2.5">
                    <button type="button" className={cn("min-h-8 text-left font-medium text-primary underline-offset-2 hover:underline", FOCO)} onClick={() => onAbrir(`obra:${o.numero}`)}>Obra {o.numero} · {o.nome}</button>
                    <p className="text-xs text-muted-foreground">{DEGRAUS.find((x) => x.n === o.degraus[n.agente!])?.nome} · {P.length} {P.length === 1 ? "proposta" : "propostas"}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {obra && obra.propostas.length > 0 && (
          <div>
            <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">O que os agentes propõem</h3>
            <ul className="space-y-1.5 text-sm">
              {[...obra.propostas].sort((x, y) => PESO[x.modo] - PESO[y.modo]).slice(0, 30).map((p, i) => (
                <li key={i} className="flex gap-2 leading-snug">
                  <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: agente(p.agente).cor }} aria-hidden="true" />
                  <span><b className="font-semibold">{agente(p.agente).nome}</b> · {ROTULO_MODO[p.modo].toLowerCase()}: {p.titulo}</span>
                </li>
              ))}
              {obra.propostas.length > 30 && <li className="text-muted-foreground">e mais {obra.propostas.length - 30}</li>}
            </ul>
          </div>
        )}
        {n.texto && <p className="whitespace-pre-line text-[15px] leading-relaxed text-foreground/90">{n.texto}</p>}
        {viz.length > 0 && (
          <div>
            <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Ligações ({viz.length})</h3>
            <ul className="flex flex-wrap gap-1.5">
              {viz.slice(0, 40).map((v) => (
                <li key={v.id}>
                  <button type="button" onClick={() => onAbrir(v.id)} className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-full border border-border bg-card px-3 text-xs font-medium transition hover:border-primary/40 hover:bg-muted", FOCO)}>
                    <span className="h-2 w-2 rounded-full ring-1 ring-black/10" style={{ background: corDoTipo(v.tipo) }} aria-hidden="true" />{v.rotulo}
                  </button>
                </li>
              ))}
              {viz.length > 40 && <li className="self-center text-xs text-muted-foreground">e mais {viz.length - 40}</li>}
            </ul>
          </div>
        )}
      </div>
    </>
  );
}
