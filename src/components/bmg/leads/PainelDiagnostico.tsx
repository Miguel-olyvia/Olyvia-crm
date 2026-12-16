// BMG-Services (F2e, 16/12): o separador Diagnóstico da ficha da lead, no modelo estruturado (bmg_diag_*; f2e-diagnostico.md).
// Substitui as 3 caixas de texto (Problemas / Solução / Resultado), que ficaram só de leitura (BMG110) no bloco «Respostas antigas».
//  - cabeçalho que explica o fluxo «o que o cliente sente hoje → o que propomos → o que muda» e o progresso;
//  - um cartão por problema, com gravação automática campo a campo (autoGravar): título, área, gravidade, espaço, prova, serviço
//    que resolve (S1–S4 nas cores das empresas), solução, resultado medível e «vai para a proposta» (máx. 4: o servidor recusa o
//    5.º com BMG113 e o toast mostra a mensagem); ordenar a arrastar ou com setas; apagar com confirmação;
//  - sugestões da biblioteca em vigor que se aplicam à lead: «Adicionar» cria o problema num clique;
//  - cobertura face aos pacotes Good/Better/Best (só composição, sem preços);
//  - pré-visualização ao vivo do diapositivo 04 da proposta (o mesmo componente, em miniatura).
// Sem custos e sem preços: o diagnóstico não mexe no preço. O servidor decide (bmg.comercial.*); aqui só se esconde o que não se pode.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { DndContext, closestCenter } from "@dnd-kit/core";
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ArrowRight, Check, ChevronDown, CircleDashed, FileText, Lightbulb, MessageSquareQuote, Plus, Presentation, ShieldCheck, Sparkles, Target, Trash2, TriangleAlert,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { rpcDiag, useDiagnostico } from "@/hooks/bmg/useDiagnostico";
import type { CoberturaDiag, DadosProblema, DiagLido, DiagnosticoLeadF2e, ProblemaDiag, SugestaoDiag } from "@/hooks/bmg/tiposDiag";
import type { DetalheLead, NivelPacote } from "@/hooks/bmg/tiposF2";
import { Carregando, EmPreparacao, ErroLeitura } from "../pecas";
import { Diapositivo } from "../proposta/Diapositivos";
import { Tela } from "../proposta/Palco";
import { ProvedorProposta } from "../proposta/ajustes";
import { gerarProposta } from "../proposta/gerarProposta";
import "../proposta/proposta.css";
import { useGravacao, useOtimista } from "./autoGravar";
import { ComboAuto, TextoAuto, type Gravar } from "./camposAuto";
import { Estado, nulo, txt, useConfirmarLead } from "./pecasLead";
import type { PropsPainel } from "./PainelResumo";
import {
  AREAS, ChipServicoDiag, ChipsDiag, GRAVIDADES, PegaDiag, SERVICOS_DIAG, SeloGravidade, SetasDiag, compatDiag, listaPt, pacotesCom, rotuloArea,
  servicoDiag, useOrdemLocal, useSensoresDiag,
} from "./PainelDiagnosticoPecas";

const NIVEIS: readonly NivelPacote[] = ["Good", "Better", "Best"];
const semFazer = () => undefined;

export function PainelDiagnostico({ d }: PropsPainel) {
  const { dados, carregando, emPreparacao, erro, recarregar } = useDiagnostico(d.lead.id);
  if (emPreparacao) return <EmPreparacao texto="O diagnóstico estruturado ainda não está ligado à base de dados desta empresa." />;
  if (erro) return <ErroLeitura erro={erro} aoTentar={() => recarregar()} />;
  if (!dados) return carregando ? <Carregando texto="A carregar o diagnóstico…" /> : <p className="text-sm text-muted-foreground" data-testid="bmg-diag-vazio">Sem dados do diagnóstico.</p>;
  return <Diagnostico d={d} diag={dados} />;
}

function Diagnostico({ d, diag }: { d: DetalheLead; diag: DiagLido }) {
  const g = useGravacao();
  const pode = diag.permissoes.pode_editar;
  const [lista, setIds] = useOrdemLocal(diag.problemas);
  const sensores = useSensoresDiag();
  const { confirmar, dialogo } = useConfirmarLead();
  const [fechados, setFechados] = useState<Set<string>>(() => new Set(diag.problemas.length > 3 ? diag.problemas.filter((p) => p.completo).map((p) => p.id) : []));
  const [focar, setFocar] = useState<string | null>(null);
  const e = diag.estado;
  const comServico = lista.filter((p) => p.servico).length;

  // Depois de acrescentar: abre o cartão novo e leva o foco ao título.
  useEffect(() => {
    if (!focar || !lista.some((p) => p.id === focar)) return;
    const el = document.querySelector<HTMLElement>(`[data-diag-titulo="${focar}"]`);
    if (!el) return;
    el.scrollIntoView?.({ block: "center" });
    el.focus();
    setFocar(null);
  }, [focar, lista]);

  const mover = (de: number, para: number) => {
    const antes = lista.map((x) => x.id);
    const depois = arrayMove(antes, de, para);
    setIds(depois);
    void g.executar({ rotulo: "Ordem dos problemas", chamar: () => rpcDiag.ordenar(diag.lead_id, depois), desfazer: () => rpcDiag.ordenar(diag.lead_id, antes) })
      .catch(() => setIds(antes));
  };

  const acrescentar = (rotulo: string, dados: DadosProblema, sugestao: string | null) => {
    let novo: string | null = null;
    return g.executar({
      rotulo,
      chamar: async () => {
        const r = await rpcDiag.adicionar(diag.lead_id, dados, sugestao);
        novo = r?.problema?.id ?? null;
        if (novo) setFocar(novo);
      },
      desfazer: () => (novo ? rpcDiag.apagar(novo) : Promise.resolve(null)),
    });
  };

  const pedirApagar = (p: ProblemaDiag) => confirmar({
    titulo: `Apagar o problema «${p.titulo}»?`,
    texto: p.na_proposta ? "Sai do diagnóstico e do diapositivo 04 da proposta." : "Sai do diagnóstico desta lead.",
    acao: "Apagar problema", perigo: true,
    aoConfirmar: () => { void g.executar({ rotulo: `Problema «${p.titulo}» apagado`, chamar: () => rpcDiag.apagar(p.id) }).catch(() => undefined); },
  });

  const alternar = (id: string) => setFechados((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const legado = diag.legado ?? (d.diagnostico as DiagnosticoLeadF2e).legado ?? null;

  return (
    <div className="bmg-diag" data-testid="bmg-diag">
      {/* 1. o cabeçalho que explica */}
      <section className="bmg-cartao bmg-diag-cab" aria-labelledby="bmg-diag-t">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 id="bmg-diag-t" className="text-base font-semibold">Diagnóstico</h3>
            <p className="text-sm text-muted-foreground">
              O que ouvimos e vimos no levantamento. Os problemas marcados «vai para a proposta» entram no diapositivo 04, pela ordem desta lista,
              e mostram que pacote faz sentido.
            </p>
          </div>
          {e.ok ? <Estado tom="bom">Completo</Estado> : <Estado tom="sem">Por completar</Estado>}
        </div>
        <ol className="bmg-diag-fluxo" aria-label="Como se lê cada problema">
          <li><span className="bmg-diag-fluxo-i p" aria-hidden="true"><TriangleAlert className="h-4 w-4" /></span><span><b>O que o cliente sente hoje</b><small>o problema, com a prova</small></span></li>
          <li aria-hidden="true" className="bmg-diag-fluxo-s"><ArrowRight className="h-4 w-4" /></li>
          <li><span className="bmg-diag-fluxo-i s" aria-hidden="true"><Lightbulb className="h-4 w-4" /></span><span><b>O que propomos</b><small>o serviço e a solução</small></span></li>
          <li aria-hidden="true" className="bmg-diag-fluxo-s"><ArrowRight className="h-4 w-4" /></li>
          <li><span className="bmg-diag-fluxo-i r" aria-hidden="true"><Target className="h-4 w-4" /></span><span><b>O que muda</b><small>o resultado medível</small></span></li>
        </ol>
        <div className="bmg-diag-prog">
          <p className="text-sm" data-testid="bmg-diag-progresso">
            <b className="bmg-num">{e.n}</b> {e.n === 1 ? "problema" : "problemas"} · <b className="bmg-num">{comServico}</b> {comServico === 1 ? "ligado" : "ligados"} a serviços ·{" "}
            <b className="bmg-num">{e.na_proposta}</b> na proposta <span className="text-muted-foreground">(máx. {e.max_proposta})</span>
          </p>
          <div className="bmg-fl-prog" role="progressbar" aria-valuenow={e.pct} aria-valuemin={0} aria-valuemax={100} aria-label="Problemas completos">
            <i className={cn(e.pct === 100 && "ok")} style={{ width: `${e.pct}%` }} />
          </div>
          {!e.ok && e.em_falta.length ? (
            <ul className="bmg-diag-falta">
              {e.em_falta.slice(0, 4).map((x, k) => <li key={k}><CircleDashed className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />{x}</li>)}
              {e.em_falta.length > 4 ? <li className="text-muted-foreground">e mais {e.em_falta.length - 4}</li> : null}
            </ul>
          ) : null}
        </div>
      </section>

      {/* 2. os problemas */}
      <section className="bmg-cartao bmg-diag-bloco" aria-labelledby="bmg-diag-probs">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 id="bmg-diag-probs" className="text-base font-semibold">Problemas</h3>
          <span className="text-xs text-muted-foreground">{pode ? "Grava sozinho. Arraste ou use as setas para mudar a ordem." : "Só de leitura."}</span>
        </div>
        {lista.length ? (
          <DndContext sensors={sensores} collisionDetection={closestCenter}
            onDragEnd={(ev) => { if (!ev.over || ev.active.id === ev.over.id) return; const a = lista.map((x) => x.id); mover(a.indexOf(String(ev.active.id)), a.indexOf(String(ev.over.id))); }}>
            <SortableContext items={lista.map((x) => x.id)} strategy={verticalListSortingStrategy}>
              <ol className="bmg-diag-lista" aria-label="Problemas do diagnóstico">
                {lista.map((p, k) => (
                  <CartaoProblema key={p.id} p={p} k={k} n={lista.length} diag={diag} pode={pode} aberto={!fechados.has(p.id)} aoAlternar={() => alternar(p.id)}
                    aoMover={mover} aoApagar={() => pedirApagar(p)} />
                ))}
              </ol>
            </SortableContext>
          </DndContext>
        ) : (
          <div className="bmg-diag-vazio" data-alvo={pode ? undefined : "diagnostico"} tabIndex={pode ? undefined : -1}>
            <p className="font-medium">Ainda sem problemas.</p>
            <p className="text-sm text-muted-foreground">{pode ? "Comece por uma sugestão abaixo ou escreva o primeiro problema que o cliente descreveu." : "O comercial regista aqui o que o cliente sente hoje."}</p>
          </div>
        )}
        {pode ? <NovoProblema alvo={lista.length ? undefined : "diagnostico"} aoCriar={(titulo) => acrescentar(`Problema «${titulo}» acrescentado`, { titulo }, null)} /> : null}
      </section>

      {/* 3. sugestões */}
      <Sugestoes diag={diag} pode={pode} aoAdicionar={(s) => acrescentar(`Sugestão «${s.titulo}» adicionada`, {}, s.id)} />

      {/* 4 e 5. cobertura e pré-visualização */}
      <div className="bmg-diag-duas">
        {diag.cobertura ? <Cobertura cob={diag.cobertura} problemas={lista} inicial={diag.cobertura.escolhido ?? d.orcamento.pacote_escolhido} /> : null}
        <Previa04 d={d} problemas={lista} />
      </div>

      {/* 6. legado */}
      {legado ? (
        <details className="bmg-cartao bmg-diag-legado" data-testid="bmg-diag-legado">
          <summary><FileText className="h-4 w-4" aria-hidden="true" />Respostas antigas (só leitura)<ChevronDown className="bmg-diag-legado-m h-4 w-4" aria-hidden="true" /></summary>
          <p className="text-xs text-muted-foreground">O que estava escrito nas três caixas antigas. Já não se alteram; o que conta são os problemas acima.</p>
          <dl>
            <div><dt>Problemas</dt><dd>{legado.problemas || "—"}</dd></div>
            <div><dt>Solução</dt><dd>{legado.solucao || "—"}</dd></div>
            <div><dt>Resultado</dt><dd>{legado.resultado || "—"}</dd></div>
          </dl>
        </details>
      ) : null}
      {dialogo}
    </div>
  );
}

/* ------------------------------------------------------------------ um problema ------------------------------------------------------------------ */

function CartaoProblema({ p, k, n, diag, pode, aberto, aoAlternar, aoMover, aoApagar }: {
  p: ProblemaDiag; k: number; n: number; diag: DiagLido; pode: boolean; aberto: boolean; aoAlternar: () => void;
  aoMover: (de: number, para: number) => void; aoApagar: () => void;
}) {
  const g = useGravacao();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: p.id, disabled: !pode });
  const [naProposta, aplicar] = useOtimista(p.na_proposta);
  const nome = `«${p.titulo}»`;
  const corpo = `bmg-diag-corpo-${p.id}`;

  const gp = (chave: keyof DadosProblema, rotulo: string, conv: (v: string) => unknown = nulo): Gravar<string> => async (novo, ant) => g.executar({
    rotulo: `${rotulo} · problema ${k + 1}`,
    chamar: () => rpcDiag.editar(p.id, { [chave]: conv(novo) } as DadosProblema),
    desfazer: () => rpcDiag.editar(p.id, { [chave]: conv(ant) } as DadosProblema),
  });
  const marcar = () => {
    const v = naProposta;
    aplicar(!v, () => g.executar({ rotulo: v ? "Retirado da proposta" : "Vai para a proposta", chamar: () => rpcDiag.marcar(p.id, !v), desfazer: () => rpcDiag.marcar(p.id, v) }));
  };

  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} data-problema={p.id}
      className={cn("bmg-diag-prob", `g-${p.gravidade}`, p.completo && "completo", naProposta && "proposta", isDragging && "arrasta")}>
      <div className="bmg-diag-prob-cab">
        {pode ? <PegaDiag rotulo={nome} props={{ ...attributes, ...listeners }} /> : null}
        <span className="bmg-diag-n bmg-num" aria-hidden="true">{k + 1}</span>
        <button type="button" className="bmg-diag-prob-t" aria-expanded={aberto} aria-controls={corpo} onClick={aoAlternar}>
          <span className="min-w-0 flex-1">
            <b className="block truncate">{p.titulo}</b>
            <span className="bmg-diag-meta">
              <SeloGravidade g={p.gravidade} />
              <span className="bmg-diag-area">{rotuloArea(p.area)}</span>
              <ChipServicoDiag s={p.servico} curto />
              {p.completo ? <span className="bmg-diag-ok"><Check className="h-3 w-3" aria-hidden="true" />Completo</span>
                : <span className="bmg-diag-faltam">Falta {listaPt(p.falta)}</span>}
              {p.origem === "sugestao" ? <span className="bmg-diag-area">Da biblioteca</span> : p.origem === "migracao" ? <span className="bmg-diag-area">Texto antigo</span> : null}
            </span>
          </span>
          <ChevronDown className={cn("h-4 w-4 shrink-0 transition-transform", aberto && "rotate-180")} aria-hidden="true" />
        </button>
        {pode ? (
          <button type="button" className="bmg-diag-prop" aria-pressed={naProposta} onClick={marcar}
            title={naProposta ? "Retirar do diapositivo 04" : "Pôr no diapositivo 04 (máx. 4)"}>
            <Presentation className="h-3.5 w-3.5" aria-hidden="true" />{naProposta ? "Na proposta" : "Vai para a proposta"}
          </button>
        ) : naProposta ? <span className="bmg-diag-prop" aria-pressed="true"><Presentation className="h-3.5 w-3.5" aria-hidden="true" />Na proposta</span> : null}
        {pode ? (
          <>
            <SetasDiag rotulo={nome} k={k} n={n} aoMover={aoMover} />
            <button type="button" className="bmg-diag-x" aria-label={`Apagar ${nome}`} onClick={aoApagar}><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
          </>
        ) : null}
      </div>
      {aberto ? (
        <div id={corpo} className="bmg-diag-prob-corpo">
          <div className="bmg-fl-grade">
            <TituloProblema p={p} pode={pode} gravar={gp("titulo", "Título", (v) => v.trim())} alvo={k === 0 ? "diagnostico" : undefined} />
            <ChipsDiag rotulo="Área" className="bmg-fl-largo" pode={pode} servidor={p.area} opcoes={AREAS} gravar={gp("area", "Área", (v) => v || "outra")} />
            <ChipsDiag rotulo="Gravidade" pode={pode} servidor={p.gravidade} gravar={gp("gravidade", "Gravidade", (v) => v || "media")}
              opcoes={GRAVIDADES.map((x) => ({ ...x, className: `g-${x.v}` }))} />
            <div className="bmg-diag-espaco">
              {diag.espacos.length ? (
                <ComboAuto rotulo="Zona do levantamento" rotuloVazio="Sem zona" pode={pode} servidor={txt(p.espaco_linha_id)}
                  opcoes={diag.espacos.map((z) => ({ v: z.id, l: z.rotulo }))} gravar={gp("espaco_linha_id", "Zona")} />
              ) : null}
              <TextoAuto rotulo={diag.espacos.length ? "Ou o espaço, por palavras" : "Espaço"} pode={pode} servidor={txt(p.espaco_texto)} vazio="Ex.: átrio, garagem, piso 3"
                gravar={gp("espaco_texto", "Espaço")} />
            </div>
            <div className="bmg-fl-largo bmg-diag-prova">
              <span className="bmg-diag-prova-t"><MessageSquareQuote className="h-4 w-4" aria-hidden="true" />Prova</span>
              <div className="bmg-fl-grade">
                <TextoAuto rotulo="Citação do cliente" tipo="area" className={diag.fotos.length ? undefined : "bmg-fl-largo"} pode={pode} servidor={txt(p.prova_citacao)}
                  vazio="«Ninguém sabe quem trata do elevador…»" gravar={gp("prova_citacao", "Citação")} />
                {diag.fotos.length ? (
                  <ComboAuto rotulo="Fotografia do levantamento" rotuloVazio="Sem fotografia" pode={pode} servidor={txt(p.prova_foto_linha_id)}
                    opcoes={diag.fotos.map((f, i) => ({ v: f.id, l: f.legenda?.trim() || `Fotografia ${i + 1}` }))} gravar={gp("prova_foto_linha_id", "Fotografia")} />
                ) : null}
              </div>
            </div>
            <ChipsDiag rotulo="Serviço que resolve" className="bmg-fl-largo" pode={pode} limpavel servidor={txt(p.servico)} gravar={gp("servico", "Serviço")}
              leitura={<ChipServicoDiag s={p.servico} />}
              opcoes={SERVICOS_DIAG.map((s) => ({ v: s.v, l: `${s.v} ${s.nome}`, className: `t-${s.tom}`, titulo: s.empresa }))} />
            <TextoAuto rotulo="Solução" tipo="area" pode={pode} servidor={txt(p.solucao)} vazio="O que a BMG faz para o resolver" gravar={gp("solucao", "Solução")} />
            <TextoAuto rotulo="Resultado medível" tipo="area" pode={pode} servidor={txt(p.resultado)} vazio="Ex.: resposta a avarias em menos de 4 h" gravar={gp("resultado", "Resultado")} />
          </div>
        </div>
      ) : null}
    </li>
  );
}

/** O título (obrigatório: o servidor recusa vazio). Marcado para receber o foco quando o problema acaba de ser criado. */
function TituloProblema({ p, pode, gravar, alvo }: { p: ProblemaDiag; pode: boolean; gravar: Gravar<string>; alvo?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current?.querySelector("input,textarea");
    if (el) el.setAttribute("data-diag-titulo", p.id);
  });
  return (
    <div ref={ref} className="bmg-fl-largo">
      <TextoAuto rotulo="O que o cliente sente hoje" obrigatorio alvo={alvo} pode={pode} servidor={p.titulo} gravar={gravar} />
    </div>
  );
}

function NovoProblema({ aoCriar, alvo }: { aoCriar: (titulo: string) => Promise<void>; alvo?: string }) {
  const [t, setT] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    const v = t.trim();
    if (!v || ocupado) return;
    setOcupado(true);
    try { await aoCriar(v); setT(""); } catch { /* toast da gravação */ } finally { setOcupado(false); }
  };
  return (
    <form className="bmg-diag-novo" onSubmit={(e) => void enviar(e)}>
      <label htmlFor="bmg-diag-novo" className="sr-only">Novo problema</label>
      <input id="bmg-diag-novo" className="bmg-fl-in bmg-fl-caixa" value={t} maxLength={500} data-alvo={alvo} onChange={(e) => setT(e.target.value)}
        placeholder="Novo problema: o que o cliente descreveu, em poucas palavras" />
      <Button type="submit" variant="outline" className="gap-1.5" disabled={!t.trim() || ocupado}><Plus className="h-4 w-4" aria-hidden="true" />Acrescentar</Button>
    </form>
  );
}

/* ------------------------------------------------------------------ sugestões ------------------------------------------------------------------ */

function Sugestoes({ diag, pode, aoAdicionar }: { diag: DiagLido; pode: boolean; aoAdicionar: (s: SugestaoDiag) => Promise<void> }) {
  const [aAdicionar, setAAdicionar] = useState<string | null>(null);
  const [todas, setTodas] = useState(false);
  const lista = diag.sugestoes;
  const vistas = todas ? lista : lista.slice(0, 6);
  return (
    <section className="bmg-cartao bmg-diag-bloco" aria-labelledby="bmg-diag-sug" data-testid="bmg-diag-sugestoes">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="bmg-diag-sug" className="inline-flex items-center gap-2 text-base font-semibold"><Sparkles className="h-4 w-4 text-[#4462ff]" aria-hidden="true" />Problemas típicos para esta lead</h3>
        <span className="text-xs text-muted-foreground">
          {diag.biblioteca ? `Biblioteca v${diag.biblioteca.versao}` : "Sem biblioteca validada"} · escolhidos pelo nicho, pelos serviços e pelas respostas
        </span>
      </div>
      {!lista.length ? (
        <p className="text-sm text-muted-foreground">{diag.biblioteca ? "Não há mais sugestões: a lead já tem os problemas típicos que se lhe aplicam." : "A Direção ainda não validou a biblioteca de problemas típicos (Parâmetros)."}</p>
      ) : (
        <ul className="bmg-diag-sugs">
          {vistas.map((s) => (
            <li key={s.id} className="bmg-diag-sug" data-sugestao={s.codigo}>
              <div className="bmg-diag-meta"><SeloGravidade g={s.gravidade} /><span className="bmg-diag-area">{rotuloArea(s.area)}</span><ChipServicoDiag s={s.servico} /></div>
              <p className="font-semibold leading-snug">{s.titulo}</p>
              {s.solucao || s.resultado ? (
                <p className="bmg-diag-sug-sr">
                  {s.solucao ? <span><Lightbulb className="h-3.5 w-3.5" aria-hidden="true" />{s.solucao}</span> : null}
                  {s.resultado ? <span><Target className="h-3.5 w-3.5" aria-hidden="true" />{s.resultado}</span> : null}
                </p>
              ) : null}
              {s.motivos?.length ? <p className="text-xs text-muted-foreground">Porque: {s.motivos.join(" · ")}</p> : null}
              {pode ? (
                <Button type="button" size="sm" variant="outline" className="mt-auto gap-1.5 self-start" disabled={aAdicionar === s.id} aria-label={`Adicionar «${s.titulo}»`}
                  onClick={() => { setAAdicionar(s.id); aoAdicionar(s).catch(() => undefined).finally(() => setAAdicionar(null)); }}>
                  <Plus className="h-4 w-4" aria-hidden="true" />Adicionar
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      {lista.length > 6 ? (
        <button type="button" className="text-sm font-semibold text-primary underline underline-offset-2" onClick={() => setTodas((x) => !x)}>
          {todas ? "Mostrar menos" : `Ver as ${lista.length} sugestões`}
        </button>
      ) : null}
    </section>
  );
}

/* ------------------------------------------------------------------ cobertura ------------------------------------------------------------------ */

function Cobertura({ cob, problemas, inicial }: { cob: CoberturaDiag; problemas: readonly ProblemaDiag[]; inicial: NivelPacote | null }) {
  const niveis = NIVEIS.filter((n) => cob.pacotes.some((p) => p.nivel === n));
  const [nivel, setNivel] = useState<NivelPacote>(() => (inicial && niveis.includes(inicial) ? inicial : niveis[1] ?? niveis[0] ?? "Better"));
  const pk = cob.pacotes.find((p) => p.nivel === nivel) ?? cob.pacotes[0];
  if (!pk) return null;
  const porServico = (s: string) => problemas.filter((p) => p.servico === s).length;
  const ir = (k: number) => { const n = niveis[(k + niveis.length) % niveis.length]!; setNivel(n); document.getElementById(`bmg-diag-cob-${n}`)?.focus(); };

  return (
    <section className="bmg-cartao bmg-diag-bloco" aria-labelledby="bmg-diag-cob" data-testid="bmg-diag-cobertura">
      <div>
        <h3 id="bmg-diag-cob" className="inline-flex items-center gap-2 text-base font-semibold"><ShieldCheck className="h-4 w-4 text-[#4462ff]" aria-hidden="true" />Cobertura dos pacotes</h3>
        <p className="text-xs text-muted-foreground">
          {cob.fonte === "congelado" ? "Composição do orçamento apresentado na R2." : cob.fonte === "metodo" ? "Composição do Método BMG para esta lead." : "Sem Método validado: composição automática."} Só a composição: o preço não muda.
        </p>
      </div>
      <div role="tablist" aria-label="Pacote" className="bmg-diag-pacotes">
        {niveis.map((n, k) => {
          const x = cob.pacotes.find((p) => p.nivel === n)!;
          const avisos = x.sem_problema.length + x.fora_do_pacote.length;
          return (
            <button key={n} id={`bmg-diag-cob-${n}`} type="button" role="tab" aria-selected={n === nivel} tabIndex={n === nivel ? 0 : -1} aria-controls="bmg-diag-cob-painel"
              className="bmg-diag-pacote" onClick={() => setNivel(n)}
              onKeyDown={(e) => { if (e.key === "ArrowRight") { e.preventDefault(); e.stopPropagation(); ir(k + 1); } else if (e.key === "ArrowLeft") { e.preventDefault(); e.stopPropagation(); ir(k - 1); } }}>
              <span>{x.nome || n}{x.escolhido ? <small> · escolhido</small> : null}</span>
              {x.coberto ? <span className="bmg-diag-pacote-b ok"><Check className="h-3 w-3" aria-hidden="true" /><span className="sr-only">coberto</span></span>
                : <span className="bmg-diag-pacote-b">{avisos}<span className="sr-only"> {avisos === 1 ? "aviso" : "avisos"}</span></span>}
            </button>
          );
        })}
      </div>
      <div id="bmg-diag-cob-painel" role="tabpanel" aria-labelledby={`bmg-diag-cob-${pk.nivel}`} className="space-y-3">
        <ul className="bmg-diag-cob-serv" aria-label={`Serviços e problemas no pacote ${pk.nome}`}>
          {SERVICOS_DIAG.map((s) => {
            const dentro = pk.servicos.includes(s.v);
            const n = porServico(s.v);
            const tom = dentro ? (n ? "ok" : "aviso") : n ? "fora" : "neutro";
            return (
              <li key={s.v} className={cn("bmg-diag-cob-s", tom, `t-${s.tom}`)} data-servico={s.v} data-tom={tom}>
                <ChipServicoDiag s={s.v} curto />
                <span className="min-w-0">
                  <b className="block truncate">{s.nome}</b>
                  <small>{dentro ? (n ? `${n} ${n === 1 ? "problema" : "problemas"}` : "sem dor identificada") : n ? `fora · ${n} ${n === 1 ? "problema" : "problemas"}` : "fora do pacote"}</small>
                </span>
              </li>
            );
          })}
        </ul>
        {pk.sem_problema.length ? (
          <p className="bmg-diag-cob-msg aviso">
            <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Serviços sem dor identificada: <b>{pk.sem_problema.map((x) => x.codigo).join(", ")}</b>. Porquê vender? Registe o problema que o justifica ou ajuste o pacote.</span>
          </p>
        ) : null}
        {pk.fora_do_pacote.length ? (
          <div className="bmg-diag-cob-msg fora">
            <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
            <div className="min-w-0">
              <p>Problemas que este pacote não resolve:</p>
              <ul>
                {pk.fora_do_pacote.map((x) => {
                  const outros = pacotesCom(cob, x.servico);
                  return <li key={x.id}>«{x.titulo}» ({x.servico}): {outros.length ? `só no ${listaPt(outros)}` : "em nenhum pacote"}</li>;
                })}
              </ul>
            </div>
          </div>
        ) : null}
        {pk.coberto ? (
          <p className="bmg-diag-cob-msg ok"><Check className="h-4 w-4 shrink-0" aria-hidden="true" />Cada serviço do pacote resolve um problema e todos os problemas cabem no pacote.</p>
        ) : null}
        {cob.sem_servico.length ? (
          <p className="text-xs text-muted-foreground">{cob.sem_servico.length} {cob.sem_servico.length === 1 ? "problema ainda sem serviço não conta" : "problemas ainda sem serviço não contam"} para a cobertura.</p>
        ) : null}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ pré-visualização do diapositivo 04 ------------------------------------------------------------------ */

function Previa04({ d, problemas }: { d: DetalheLead; problemas: readonly ProblemaDiag[] }) {
  const compat = compatDiag(problemas);
  const p = gerarProposta({ ...d, diagnostico: { ...d.diagnostico, ...compat } });
  const n = problemas.filter((x) => x.na_proposta).length;
  return (
    <section className="bmg-cartao bmg-diag-bloco" aria-labelledby="bmg-diag-04" data-testid="bmg-diag-previa">
      <div>
        <h3 id="bmg-diag-04" className="inline-flex items-center gap-2 text-base font-semibold"><Presentation className="h-4 w-4 text-[#4462ff]" aria-hidden="true" />Diapositivo 04 da proposta</h3>
        <p className="text-xs text-muted-foreground">
          {n ? `${n} ${n === 1 ? "problema" : "problemas"} pela ordem da lista. Ao vivo; os textos ajustados no separador Proposta sobrepõem-se.` : "Marque «Vai para a proposta» nos problemas que o cliente deve ver."}
        </p>
      </div>
      <div className="bmg-diag-previa" aria-hidden="true">
        <ProvedorProposta p={p} ajustes={{}} editavel={false} definir={semFazer}>
          <Tela><Diapositivo i={3} /></Tela>
        </ProvedorProposta>
      </div>
      {n ? (
        <ol className="sr-only">
          {problemas.filter((x) => x.na_proposta).map((x) => <li key={x.id}>{x.titulo} → {x.solucao || "solução a preencher"} → {x.resultado || "resultado a preencher"}</li>)}
        </ol>
      ) : null}
      {problemas.some((x) => x.na_proposta && !servicoDiag(x.servico)) ? (
        <p className="text-xs text-muted-foreground">Há problemas na proposta ainda sem o serviço que os resolve.</p>
      ) : null}
    </section>
  );
}
