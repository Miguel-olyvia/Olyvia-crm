// BMG-Services (18/12): o ecrã «Por validar» (/edificios/por-validar, bmg.tarefas.validar). Quem valida vê o que os técnicos marcaram
// feito (limpezas, revisões, inspeções e ocorrências resolvidas), com as fotografias e a nota, e valida ou pede correção.
//  - separadores (os KPI): Por validar / A corrigir / Validadas hoje, com as contagens do servidor;
//  - filtros: empresa, edifício, técnico e tipo; agrupar por técnico ou por edifício;
//  - cartão: técnico (avatar), edifício, tarefa, hora, tempo à espera (âmbar > 48 h), fotografias (miniaturas + visualizador), nota,
//    resultado (anomalia em destaque, com a ligação à ocorrência que abriu) e o selo «Supervisor deste edifício»;
//  - ações: Validar, Validar tudo do grupo, Validar a seleção (lote) e Pedir correção (motivo obrigatório). Otimista: o cartão sai já e
//    volta se o servidor recusar (toast com o porquê);
//  - teclado: ↑/↓ (ou J/K) navegar, V validar, C pedir correção, Espaço selecionar.
import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  AlarmClock, Building2, Check, CheckCheck, ClipboardCheck, Hourglass, Keyboard, RotateCcw, ShieldCheck, Sparkles, Timer, TriangleAlert, UserRound,
  Wrench, X, type LucideIcon,
} from "lucide-react";
import { textoPrevistoReal } from "../tempo";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { NativeSelect } from "@/components/ui/native-select";
import { FilterPills } from "@/components/inventory/ui/FilterPills";
import { cn } from "@/lib/utils";
import { usePorValidar, useValidarLote, useValidarTarefa } from "@/hooks/bmg/useValidacao";
import {
  ROTULO_TIPO_VALIDAVEL, type ItemPorValidar, type SeparadorValidacao, type TipoValidavel,
} from "@/hooks/bmg/tiposValidacao";
import { Avatar, Cabecalho, Carregando, ChipEmpresa, EmPreparacao, ErroLeitura, KpiRico, Segmento, Vazio, fDataHora } from "../pecas";
import { COR_TIPO_TAREFA } from "../tecnico/regrasAreaTecnico";
import { DialogoCorrecao, type AlvoCorrecao } from "./DialogoCorrecao";
import { VisualizadorFotos } from "./VisualizadorFotos";
import {
  FILTROS_VAZIOS, agruparItens, alvoDe, chaveItem, esperaLonga, filtrarItens, horasEspera, loteDe, nRegistos, opcoesFiltros, ordemVisivel,
  proximoIndice, temFiltros, textoEspera, type FiltrosValidacao, type GrupoValidacao, type ModoGrupo,
} from "./regrasValidacao";

export const ICONE_VALIDAVEL: Record<TipoValidavel, LucideIcon> = { limpeza: Sparkles, revisao: Wrench, inspecao: ClipboardCheck, ocorrencia: TriangleAlert };

const TEXTO_VAZIO: Record<SeparadorValidacao, [string, string]> = {
  por_validar: ["Tudo validado", "Não há tarefas feitas à espera de validação. Quando um técnico marcar uma tarefa feita, aparece aqui."],
  correcao: ["Nada a corrigir", "Nenhuma tarefa está devolvida ao técnico para correção."],
  validada: ["Ainda nada validado hoje", "As tarefas que validar hoje aparecem aqui."],
};

/** Teclas que não se apanham quando se escreve num campo. */
const aEscrever = (el: EventTarget | null) => !!(el as HTMLElement | null)?.closest?.("input,textarea,select,[contenteditable=true],[role=dialog]");

export function PorValidarPagina() {
  const [sep, setSep] = useState<SeparadorValidacao>("por_validar");
  const [filtros, setFiltros] = useState<FiltrosValidacao>(FILTROS_VAZIOS);
  const [modo, setModo] = useState<ModoGrupo>("tecnico");
  const [selecao, setSelecao] = useState<Set<string>>(new Set());
  const [ativo, setAtivo] = useState<string | null>(null);
  const [correcao, setCorrecao] = useState<AlvoCorrecao | null>(null);
  const [atalhos, setAtalhos] = useState(false);
  const { dados, carregando, aAtualizar, emPreparacao, erro, recarregar } = usePorValidar(sep);
  const validar = useValidarTarefa();
  const lote = useValidarLote();
  const refs = useRef(new Map<string, HTMLElement>());

  useEffect(() => { const antes = document.title; document.title = "Olyvia · Por validar"; return () => { document.title = antes; }; }, []);

  const itens = useMemo(() => dados?.itens ?? [], [dados]);
  const opcoes = useMemo(() => opcoesFiltros(itens), [itens]);
  const filtrados = useMemo(() => filtrarItens(itens, filtros), [itens, filtros]);
  const grupos = useMemo(() => agruparItens(filtrados, modo), [filtrados, modo]);
  const ordem = useMemo(() => ordemVisivel(grupos), [grupos]);
  const c = dados?.contagens;
  const acoes = sep !== "validada";
  const longos = useMemo(() => (sep === "por_validar" ? itens.filter((i) => esperaLonga(horasEspera(i))).length : 0), [itens, sep]);

  // a seleção só guarda o que ainda está à vista
  useEffect(() => {
    setSelecao((s) => {
      if (!s.size) return s;
      const vivos = new Set(filtrados.map(chaveItem));
      const n = new Set([...s].filter((k) => vivos.has(k)));
      return n.size === s.size ? s : n;
    });
  }, [filtrados]);

  const mudarSep = (s: SeparadorValidacao) => { setSep(s); setSelecao(new Set()); setAtivo(null); };
  const focar = (k: string | null) => { setAtivo(k); if (k) refs.current.get(k)?.focus({ preventScroll: false }); };
  const seguinteDe = (k: string): string | null => {
    const i = ordem.findIndex((x) => chaveItem(x) === k);
    const prox = ordem[i + 1] ?? ordem[i - 1];
    return prox ? chaveItem(prox) : null;
  };

  const validarUm = (i: ItemPorValidar) => {
    const k = chaveItem(i);
    const prox = seguinteDe(k);
    const a = alvoDe(i);
    validar.mutate({ tipo: a.tipo, id: a.id, chaves: [k], titulo: i.titulo });
    if (ativo === k) requestAnimationFrame(() => focar(prox));
  };
  const validarVarios = (lista: readonly ItemPorValidar[]) => {
    if (!lista.length) return;
    lote.mutate({ itens: loteDe(lista), chaves: lista.map(chaveItem) });
    setSelecao(new Set());
  };
  const pedirCorrecao = (i: ItemPorValidar) => {
    const a = alvoDe(i);
    setCorrecao({ tipo: a.tipo, id: a.id, chaves: [chaveItem(i)], titulo: i.titulo, pessoa: i.pessoa_nome, edificio: i.edificio_nome });
  };
  const alternar = (k: string) => setSelecao((s) => { const n = new Set(s); if (n.has(k)) n.delete(k); else n.add(k); return n; });

  const teclas = (e: KeyboardEvent<HTMLDivElement>) => {
    if (aEscrever(e.target) || e.ctrlKey || e.metaKey || e.altKey || correcao) return;
    const n = ordem.length;
    const atual = ativo ? ordem.findIndex((x) => chaveItem(x) === ativo) : -1;
    const item = atual >= 0 ? ordem[atual] : undefined;
    const k = e.key.toLowerCase();
    if (e.key === "ArrowDown" || k === "j") { e.preventDefault(); const p = proximoIndice(atual, 1, n); if (p >= 0) focar(chaveItem(ordem[p]!)); }
    else if (e.key === "ArrowUp" || k === "k") { e.preventDefault(); const p = proximoIndice(atual, -1, n); if (p >= 0) focar(chaveItem(ordem[p]!)); }
    else if (k === "v" && item && acoes) { e.preventDefault(); validarUm(item); }
    else if (k === "c" && item && sep === "por_validar") { e.preventDefault(); pedirCorrecao(item); }
    else if (e.key === " " && item && acoes && (e.target as HTMLElement) === refs.current.get(chaveItem(item))) { e.preventDefault(); alternar(chaveItem(item)); }
    else if (e.key === "?") { e.preventDefault(); setAtalhos((x) => !x); }
  };

  const selecionados = filtrados.filter((i) => selecao.has(chaveItem(i)));
  const v = (n: number | undefined) => (c ? n ?? 0 : "—");

  return (
    <div className="space-y-6" data-testid="bmg-por-validar" onKeyDown={teclas}>
      <Cabecalho titulo="Por validar"
        texto="O que os técnicos marcaram feito, com as fotografias e as notas. Valide, ou devolva com o motivo: o técnico vê-o na área dele e volta a marcar a tarefa."
        acoes={
          <Button type="button" variant="outline" size="sm" className="gap-1.5" aria-expanded={atalhos} onClick={() => setAtalhos((x) => !x)}>
            <Keyboard className="h-4 w-4" aria-hidden="true" />Atalhos
          </Button>
        } />
      {atalhos ? (
        <p className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-2xl border bg-card px-4 py-2.5 text-sm text-muted-foreground" role="note" style={{ borderColor: "var(--bmg-line)" }}>
          {[["↑ ↓", "navegar"], ["V", "validar"], ["C", "pedir correção"], ["Espaço", "selecionar"], ["?", "mostrar/esconder"]].map(([t, d]) => (
            <span key={t} className="inline-flex items-center gap-1.5"><kbd className="rounded-md border bg-muted px-1.5 py-0.5 font-mono text-xs font-semibold text-foreground">{t}</kbd>{d}</span>
          ))}
        </p>
      ) : null}

      {emPreparacao ? <EmPreparacao texto="A validação das tarefas ainda não está ligada à base de dados desta empresa. Assim que estiver, o que os técnicos marcarem feito aparece aqui." /> : (
        <>
          {erro ? <ErroLeitura erro={erro} aoTentar={() => void recarregar()} /> : null}
          <div className="bmg-kpis" role="group" aria-label="Separadores">
            <KpiRico rotulo="Por validar" valor={v(c?.por_validar)} icone={Hourglass} tom={(c?.por_validar ?? 0) > 0 ? "alerta" : undefined}
              sub={longos ? `${longos} há mais de 48 h` : "feitas, à espera de si"} subQuente={longos > 0}
              aoClicar={() => mudarSep("por_validar")} ativo={sep === "por_validar"} rotuloAcao="Ver as tarefas por validar" style={{ "--i": 0 } as CSSProperties} />
            <KpiRico rotulo="A corrigir" valor={v(c?.correcao)} icone={RotateCcw} sub="devolvidas ao técnico"
              aoClicar={() => mudarSep("correcao")} ativo={sep === "correcao"} rotuloAcao="Ver as tarefas devolvidas para correção" style={{ "--i": 1 } as CSSProperties} />
            <KpiRico rotulo="Validadas hoje" valor={v(c?.validadas_hoje)} icone={CheckCheck} tom="ok" sub="por si e pela equipa"
              aoClicar={() => mudarSep("validada")} ativo={sep === "validada"} rotuloAcao="Ver as tarefas validadas hoje" style={{ "--i": 2 } as CSSProperties} />
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <Filtro rotulo="Empresa" valor={filtros.empresa} opcoes={opcoes.empresas} todos="Todas as empresas" aoMudar={(x) => setFiltros((f) => ({ ...f, empresa: x }))} />
            <Filtro rotulo="Edifício" valor={filtros.edificio} opcoes={opcoes.edificios} todos="Todos os edifícios" aoMudar={(x) => setFiltros((f) => ({ ...f, edificio: x }))} />
            <Filtro rotulo="Técnico" valor={filtros.tecnico} opcoes={opcoes.tecnicos} todos="Todos os técnicos" aoMudar={(x) => setFiltros((f) => ({ ...f, tecnico: x }))} />
            <Segmento<ModoGrupo> rotulo="Agrupar por" valor={modo} aoMudar={setModo} className="ml-auto" opcoes={[
              { valor: "tecnico", rotulo: "Por técnico", icone: UserRound }, { valor: "edificio", rotulo: "Por edifício", icone: Building2 },
            ]} />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <FilterPills ariaLabel="Tipo" value={filtros.tipo} onChange={(t) => setFiltros((f) => ({ ...f, tipo: t }))} options={[
              { value: "", label: "Todos os tipos", count: itens.length },
              ...(["limpeza", "revisao", "inspecao", "ocorrencia"] as const).map((t) => ({ value: t, label: ROTULO_TIPO_VALIDAVEL[t], count: opcoes.tipos.find((x) => x.valor === t)?.n ?? 0 })),
            ]} />
            {temFiltros(filtros) ? (
              <Button type="button" size="sm" variant="ghost" className="gap-1" onClick={() => setFiltros(FILTROS_VAZIOS)}><X className="h-4 w-4" aria-hidden="true" />Limpar filtros</Button>
            ) : null}
            {aAtualizar ? <span className="text-xs text-muted-foreground" role="status">A atualizar…</span> : null}
          </div>

          {selecionados.length && acoes ? (
            <div className="sticky top-2 z-20 flex flex-wrap items-center gap-3 rounded-2xl border bg-card/95 px-4 py-2.5 shadow-[var(--bmg-sh-2,0_8px_24px_-12px_rgba(0,0,0,0.25))] backdrop-blur"
              style={{ borderColor: "var(--bmg-a)" }} role="region" aria-label="Seleção">
              <span className="text-sm font-semibold tabular-nums">{nRegistos(selecionados.length)} {selecionados.length === 1 ? "selecionado" : "selecionados"}</span>
              <Button type="button" size="sm" className="gap-1.5" disabled={lote.isPending} onClick={() => validarVarios(selecionados)}>
                <CheckCheck className="h-4 w-4" aria-hidden="true" />Validar seleção
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={() => setSelecao(new Set())}>Limpar seleção</Button>
            </div>
          ) : null}

          {carregando ? <Carregando texto="A carregar as tarefas feitas…" /> : !filtrados.length ? (
            <Vazio titulo={temFiltros(filtros) && itens.length ? "Nada com estes filtros" : TEXTO_VAZIO[sep][0]}
              texto={temFiltros(filtros) && itens.length ? "Mude ou limpe os filtros para ver as outras tarefas." : TEXTO_VAZIO[sep][1]} />
          ) : (
            <div className="space-y-8">
              {grupos.map((g, gi) => (
                <Grupo key={g.chave} g={g} gi={gi} modo={modo} sep={sep} acoes={acoes} ocupado={lote.isPending}
                  aoValidarTudo={() => validarVarios(g.itens)}>
                  {g.itens.map((i, k) => {
                    const ch = chaveItem(i);
                    return (
                      <CartaoValidacao key={ch} i={i} indice={k} modo={modo} sep={sep} ativo={ativo === ch} selecionado={selecao.has(ch)}
                        refEl={(el) => { if (el) refs.current.set(ch, el); else refs.current.delete(ch); }}
                        aoFocar={() => setAtivo(ch)} aoSelecionar={() => alternar(ch)}
                        aoValidar={() => validarUm(i)} aoCorrigir={() => pedirCorrecao(i)} />
                    );
                  })}
                </Grupo>
              ))}
            </div>
          )}
        </>
      )}
      {correcao ? <DialogoCorrecao alvo={correcao} aoFechar={() => setCorrecao(null)} /> : null}
    </div>
  );
}

function Filtro({ rotulo, valor, opcoes, todos, aoMudar }: {
  rotulo: string; valor: string; opcoes: readonly { valor: string; rotulo: string; n: number }[]; todos: string; aoMudar: (v: string) => void;
}) {
  return (
    <label className="grid min-w-[180px] gap-1 text-xs font-semibold text-muted-foreground">
      {rotulo}
      <NativeSelect value={valor} onValueChange={aoMudar} className="h-10 rounded-xl text-sm font-normal text-foreground"
        options={[{ value: "", label: todos }, ...opcoes.map((o) => ({ value: o.valor, label: `${o.rotulo} (${o.n})` }))]} />
    </label>
  );
}

function Grupo({ g, gi, modo, sep, acoes, ocupado, aoValidarTudo, children }: {
  g: GrupoValidacao; gi: number; modo: ModoGrupo; sep: SeparadorValidacao; acoes: boolean; ocupado: boolean; aoValidarTudo: () => void; children: ReactNode;
}) {
  const id = `grupo-${gi}`;
  return (
    <section aria-labelledby={id} className="bmg-cascata space-y-3" style={{ "--i": Math.min(gi, 8) } as CSSProperties} data-testid="bmg-grupo-validacao">
      <header className="flex flex-wrap items-center gap-3">
        {modo === "tecnico"
          ? <Avatar nome={g.nome} empresa={g.empresa} tamanho={40} />
          : <span className="grid h-10 w-10 place-items-center rounded-2xl bg-[color:var(--bmg-linha-hover)] text-[color:var(--bmg-a-t)]"><Building2 className="h-5 w-5" aria-hidden="true" /></span>}
        <div className="min-w-0 flex-1">
          <h2 id={id} className="flex flex-wrap items-center gap-2 text-base font-semibold">{g.nome}{modo === "tecnico" && g.empresa ? <ChipEmpresa nome={g.empresa} /> : null}</h2>
          <p className="text-sm text-muted-foreground">
            {nRegistos(g.itens.length)}
            {sep === "por_validar" && g.esperaMax !== null ? <> · o mais antigo <span className={cn(esperaLonga(g.esperaMax) && "font-semibold text-[color:var(--bmg-warn)]")}>{textoEspera(g.esperaMax)}</span></> : null}
          </p>
        </div>
        {acoes && g.itens.length > 1 ? (
          <Button type="button" size="sm" variant="outline" className="gap-1.5 rounded-xl" disabled={ocupado} onClick={aoValidarTudo}>
            <CheckCheck className="h-4 w-4" aria-hidden="true" />Validar tudo ({g.itens.length})<span className="sr-only"> de {g.nome}</span>
          </Button>
        ) : null}
      </header>
      <ul className="grid gap-3 xl:grid-cols-2">{children}</ul>
    </section>
  );
}

function CartaoValidacao({ i, indice, modo, sep, ativo, selecionado, refEl, aoFocar, aoSelecionar, aoValidar, aoCorrigir }: {
  i: ItemPorValidar; indice: number; modo: ModoGrupo; sep: SeparadorValidacao; ativo: boolean; selecionado: boolean;
  refEl: (el: HTMLElement | null) => void; aoFocar: () => void; aoSelecionar: () => void; aoValidar: () => void; aoCorrigir: () => void;
}) {
  const Icone = ICONE_VALIDAVEL[i.tipo] ?? Check;
  const cor = COR_TIPO_TAREFA[i.tipo];
  const h = horasEspera(i);
  const longa = sep === "por_validar" && esperaLonga(h);
  const fotos = i.fotos ?? [];
  const onde = [i.edificio_nome, i.espaco].filter(Boolean).join(" · ");
  const anomalia = i.resultado === "anomalia";
  const acoes = sep !== "validada";
  return (
    <li>
      <article ref={refEl} tabIndex={0} onFocus={aoFocar} data-testid="bmg-por-validar-item" data-ativo={ativo || undefined}
        aria-label={`${ROTULO_TIPO_VALIDAVEL[i.tipo]}: ${i.titulo}${onde ? `, ${onde}` : ""}${i.pessoa_nome ? `, feita por ${i.pessoa_nome}` : ""}`}
        className={cn(
          "bmg-cascata group relative flex h-full flex-col gap-3 overflow-hidden rounded-[var(--bmg-r-card,18px)] border bg-card p-4 pl-5 outline-none transition-[box-shadow,transform,border-color] duration-200",
          "hover:shadow-[var(--bmg-sh-2,0_10px_30px_-14px_rgba(0,0,0,0.25))] focus-visible:shadow-[var(--bmg-halo)]",
          ativo && "shadow-[var(--bmg-halo)]",
          selecionado && "border-[color:var(--bmg-a)] bg-[color:var(--bmg-linha-hover)]",
          longa && !selecionado && "border-amber-300 dark:border-amber-500/40",
        )}
        style={{ "--i": Math.min(indice, 10), borderColor: selecionado ? undefined : longa ? undefined : "var(--bmg-line2, hsl(var(--border)))" } as CSSProperties}>
        <i className="absolute inset-y-0 left-0 w-1" style={{ background: anomalia ? "#c4224a" : cor.faixa }} aria-hidden="true" />
        <div className="flex items-start gap-3">
          {acoes ? (
            <Checkbox checked={selecionado} onCheckedChange={aoSelecionar} className="mt-2.5" aria-label={`Selecionar ${i.titulo}`} />
          ) : null}
          <span className={cn("grid h-10 w-10 flex-none place-items-center rounded-xl", cor.suave, cor.texto)}><Icone className="h-5 w-5" aria-hidden="true" /></span>
          <div className="min-w-0 flex-1">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              {ROTULO_TIPO_VALIDAVEL[i.tipo]}
              {i.feita_em ? <span className="font-medium normal-case tracking-normal">· feita {fDataHora(i.feita_em)}</span> : null}
            </p>
            <h3 className="mt-0.5 text-[15.5px] font-semibold leading-snug">{i.titulo}</h3>
            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
              {modo === "tecnico"
                ? <span className="inline-flex items-center gap-1"><Building2 className="h-3.5 w-3.5" aria-hidden="true" />{onde || "Sem edifício"}</span>
                : <span className="inline-flex items-center gap-1.5"><Avatar nome={i.pessoa_nome} empresa={i.empresa_nome} tamanho={20} />{i.pessoa_nome ?? "Sem técnico"}{i.espaco ? ` · ${i.espaco}` : ""}</span>}
              {i.empresa_nome && modo === "edificio" ? <ChipEmpresa nome={i.empresa_nome} /> : null}
            </p>
          </div>
          {sep === "por_validar" && h !== null ? (
            <span className={cn("inline-flex flex-none items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold tabular-nums",
              longa ? "bg-amber-100 text-amber-900 dark:bg-amber-500/15 dark:text-amber-200" : "bg-muted text-muted-foreground")}
              title={longa ? "À espera há mais de 48 horas" : "Tempo à espera de validação"}>
              <AlarmClock className="h-3.5 w-3.5" aria-hidden="true" />{textoEspera(h)}
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {i.sou_supervisor ? (
            <span className="bmg-chip sla-info"><ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />Supervisor deste edifício</span>
          ) : i.supervisor_nome ? <span className="text-xs text-muted-foreground">Supervisão: {i.supervisor_nome}</span> : null}
          {i.resultado === "ok" ? <span className="bmg-chip sla-bom"><Check className="h-3.5 w-3.5" aria-hidden="true" />Sem anomalias</span> : null}
        </div>

        {textoPrevistoReal(i) ? (
          <p className="flex items-center gap-1.5 text-sm tabular-nums" data-testid="previsto-real"><Timer className="h-4 w-4 text-muted-foreground" aria-hidden="true" />{textoPrevistoReal(i)}</p>
        ) : null}
        {anomalia ? (
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#c4224a]/30 bg-[#c4224a]/[0.07] px-3 py-2 text-sm" role="note">
            <TriangleAlert className="h-4 w-4 flex-none text-[#c4224a]" aria-hidden="true" />
            <span className="font-semibold text-[#a51c3e] dark:text-[hsl(346_78%_72%)]">Anomalia registada</span>
            {i.ocorrencia_criada_id ? (
              <Link to={`/edificios/ocorrencias?ocorrencia=${encodeURIComponent(i.ocorrencia_criada_id)}`} className="ml-auto font-medium text-primary underline-offset-2 hover:underline">
                Ver a ocorrência criada
              </Link>
            ) : null}
          </div>
        ) : null}
        {i.tipo === "ocorrencia" ? (
          <Link to={`/edificios/ocorrencias?ocorrencia=${encodeURIComponent(i.ref_id)}`} className="w-fit text-sm font-medium text-primary underline-offset-2 hover:underline">Abrir a ocorrência</Link>
        ) : null}

        {i.nota ? (
          <blockquote className="whitespace-pre-line rounded-xl bg-muted/50 px-3 py-2 text-sm"><span className="sr-only">Nota do técnico: </span>{i.nota}</blockquote>
        ) : null}
        {fotos.length ? (
          <VisualizadorFotos caminhos={fotos} titulo={i.titulo} descricao={[onde, i.pessoa_nome].filter(Boolean).join(" · ")} maximo={5} tamanho={68} />
        ) : sep === "por_validar" ? <p className="text-xs text-muted-foreground">Sem fotografias.</p> : null}

        {sep === "correcao" && i.motivo_correcao ? (
          <p className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50/70 px-3 py-2 text-sm dark:border-amber-500/40 dark:bg-amber-500/10">
            <RotateCcw className="mt-0.5 h-4 w-4 flex-none text-amber-700 dark:text-amber-300" aria-hidden="true" />
            <span><b className="font-semibold">A corrigir:</b> {i.motivo_correcao}{i.validado_por_nome ? <span className="block text-xs text-muted-foreground">Pedido por {i.validado_por_nome}{i.validado_em ? ` · ${fDataHora(i.validado_em)}` : ""}</span> : null}</span>
          </p>
        ) : null}
        {sep === "validada" ? (
          <p className="flex items-center gap-2 text-sm text-[hsl(152_60%_30%)] dark:text-[hsl(150_55%_62%)]">
            <CheckCheck className="h-4 w-4" aria-hidden="true" />Validada{i.validado_por_nome ? ` por ${i.validado_por_nome}` : ""}{i.validado_em ? ` · ${fDataHora(i.validado_em)}` : ""}
          </p>
        ) : null}

        {acoes ? (
          <div className="mt-auto flex flex-wrap gap-2 border-t pt-3" style={{ borderColor: "var(--bmg-line)" }}>
            <Button type="button" size="sm" className="gap-1.5 rounded-xl" onClick={aoValidar}>
              <Check className="h-4 w-4" aria-hidden="true" />{sep === "correcao" ? "Validar assim mesmo" : "Validar"}<span className="sr-only">: {i.titulo}</span>
            </Button>
            {sep === "por_validar" ? (
              <Button type="button" size="sm" variant="outline" className="gap-1.5 rounded-xl" onClick={aoCorrigir}>
                <RotateCcw className="h-4 w-4" aria-hidden="true" />Pedir correção<span className="sr-only">: {i.titulo}</span>
              </Button>
            ) : null}
            {ativo ? <span className="ml-auto hidden items-center gap-1 text-xs text-muted-foreground sm:inline-flex" aria-hidden="true"><kbd className="rounded border px-1 font-mono">V</kbd>{sep === "por_validar" ? <> · <kbd className="rounded border px-1 font-mono">C</kbd></> : null}</span> : null}
          </div>
        ) : null}
      </article>
    </li>
  );
}

export default PorValidarPagina;
