// BMG-Services (F2e, 16/12): a biblioteca de problemas típicos do diagnóstico (Parâmetros › «Problemas típicos»), ligada às RPC
// bmg_diag_bib_*. Mesmo modelo de versões do questionário: rascunho → a Direção valida → imutável (a anterior fica substituída).
//  - escolher a versão em vigor, o rascunho ou as antigas; «Novo rascunho» copia a validada (BMG114 se já houver um);
//  - por problema típico: título, área, gravidade típica, serviço que o resolve, solução e resultado sugeridos e as regras de
//    sugestão (nichos, serviços pedidos, respostas do questionário: todas ou alguma); acrescentar, editar, apagar, ordenar
//    (arrastar ou setas). O código fica fixo: é a ligação às leads;
//  - «Validar» só para a Direção (bmg.metodo.validar), com a lista do que falta (BMG115); «Apagar rascunho» confirmado.
// Grava sozinho (autoGravar). Quem não tem bmg.metodo.editar (ou numa versão validada) só lê, sem controlos de edição.
import { useEffect, useRef, useState, type FormEvent } from "react";
import { DndContext, closestCenter } from "@dnd-kit/core";
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { ChevronDown, CopyPlus, Pencil, Plus, ShieldCheck, Trash2, TriangleAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  rpcBib, useApagarRascunhoBib, useBibliotecaDiag, useCriarRascunhoBib, useValidarBib,
} from "@/hooks/bmg/useDiagnostico";
import { useQuest } from "@/hooks/bmg/useQuestionario";
import type { BibliotecaLida, CondicaoRegra, ItemBiblioteca, OpRegra, RegrasProblema, VersaoBib } from "@/hooks/bmg/tiposDiag";
import type { CodigoServico } from "@/hooks/bmg/tiposF2";
import { Carregando, EmPreparacao, ErroLeitura, fData } from "../pecas";
import { Estado, nulo, txt, useConfirmarLead } from "../leads/pecasLead";
import { GravacaoProvider, useCampoAuto, useGravacao } from "../leads/autoGravar";
import { TextoAuto, type Gravar } from "../leads/camposAuto";
import { IndicadorGravacao } from "../leads/jornadaLead";
import { NICHOS } from "../leads/regrasLeads";
import {
  AREAS, ChipServicoDiag, ChipsDiag, GRAVIDADES, PegaDiag, SERVICOS_DIAG, SeloGravidade, SetasDiag, rotuloArea, useOrdemLocal, useSensoresDiag,
} from "../leads/PainelDiagnosticoPecas";
import { ROTULO_ESTADO_VERSAO, TOM_ESTADO_VERSAO } from "./regrasParametros";
import "../leads/fichaLead.css";

const ROTULO_OP: Record<OpRegra, string> = {
  igual: "é igual a", diferente: "é diferente de", preenchida: "está preenchida", vazia: "está vazia", contem: "inclui", maior: "é maior que", menor: "é menor que",
};
const OPS = Object.keys(ROTULO_OP) as OpRegra[];

/** O valor da condição no campo: sim/não, número com vírgula ou texto. */
const valorTexto = (v: CondicaoRegra["valor"]): string =>
  v === true ? "sim" : v === false ? "não" : typeof v === "number" ? String(v).replace(".", ",") : v ?? "";
function valorDe(t: string): CondicaoRegra["valor"] {
  const x = t.trim();
  if (!x) return null;
  if (/^(sim|true)$/i.test(x)) return true;
  if (/^(n[ãa]o|false)$/i.test(x)) return false;
  if (/^-?\d+([.,]\d+)?$/.test(x)) return Number(x.replace(",", "."));
  return t;
}

/** As regras sem partes vazias (o servidor recusa regras inválidas com BMG005). */
function limparRegras(r: RegrasProblema): RegrasProblema {
  const o: RegrasProblema = {};
  if (r.nichos?.length) o.nichos = r.nichos;
  if (r.servicos?.length) o.servicos = r.servicos;
  if (r.perguntas?.length) {
    o.perguntas = r.perguntas.map((c) => {
      const y: CondicaoRegra = { op: c.op };
      if (c.variavel?.trim()) y.variavel = c.variavel.trim(); else if (c.pergunta?.trim()) y.pergunta = c.pergunta.trim();
      if (c.linha?.trim()) y.linha = c.linha.trim();
      if (c.op !== "preenchida" && c.op !== "vazia") y.valor = c.valor ?? null;
      return y;
    });
    if (r.perguntas.length > 1 && r.perguntas_modo === "alguma") o.perguntas_modo = "alguma";
  }
  return o;
}

export function resumoRegras(r: RegrasProblema | null | undefined): string {
  const x = r ?? {};
  const partes: string[] = [];
  if (x.nichos?.length) partes.push(`Nicho: ${x.nichos.join(", ")}`);
  if (x.servicos?.length) partes.push(`Serviço pedido: ${x.servicos.join(", ")}`);
  if (x.perguntas?.length) {
    const n = x.perguntas.length;
    partes.push(`${n} ${n === 1 ? "resposta" : "respostas"}${n > 1 ? (x.perguntas_modo === "alguma" ? " (alguma)" : " (todas)") : ""}`);
  }
  return partes.length ? partes.join(" · ") : "Todas as leads";
}

export function BibliotecaProblemas() {
  const [escolhida, setEscolhida] = useState<string | null>(null);
  const { dados, carregando, emPreparacao, erro, recarregar } = useBibliotecaDiag(escolhida);
  // Quem edita abre logo o rascunho (se houver).
  const abriu = useRef(false);
  useEffect(() => {
    if (abriu.current || !dados) return;
    abriu.current = true;
    if (dados.pode_editar && dados.rascunho && !escolhida) setEscolhida(dados.rascunho);
  }, [dados, escolhida]);

  if (emPreparacao) return <EmPreparacao texto="A biblioteca de problemas típicos ainda não está ligada à base de dados desta empresa." />;
  return (
    <GravacaoProvider>
      <div className="bmg-diag-bib" data-testid="bmg-diag-biblioteca">
        {erro ? <ErroLeitura erro={erro} aoTentar={() => recarregar()} /> : null}
        {carregando ? <Carregando texto="A carregar a biblioteca de problemas…" /> : null}
        {dados && !dados.versao ? (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">Ainda não há nenhuma versão da biblioteca.</p>
            <AcoesSemVersao dados={dados} aoEscolher={setEscolhida} />
          </div>
        ) : null}
        {dados?.versao ? <Editor dados={dados} versao={dados.versao} aoEscolher={setEscolhida} /> : null}
      </div>
    </GravacaoProvider>
  );
}

function AcoesSemVersao({ dados, aoEscolher }: { dados: BibliotecaLida; aoEscolher: (id: string | null) => void }) {
  const criar = useCriarRascunhoBib();
  if (!dados.pode_editar) return null;
  return (
    <Button type="button" className="bmg-btn-pri gap-1.5" disabled={criar.isPending} onClick={() => criar.mutate({}, { onSuccess: (id) => { if (id) aoEscolher(id); } })}>
      <CopyPlus className="h-4 w-4" aria-hidden="true" />Novo rascunho
    </Button>
  );
}

function Editor({ dados, versao, aoEscolher }: { dados: BibliotecaLida; versao: VersaoBib; aoEscolher: (id: string | null) => void }) {
  const g = useGravacao();
  const criar = useCriarRascunhoBib();
  const validar = useValidarBib();
  const apagar = useApagarRascunhoBib();
  const { confirmar, dialogo } = useConfirmarLead();
  const editavel = versao.estado === "rascunho" && dados.pode_editar;
  const podeValidar = versao.estado === "rascunho" && dados.pode_validar;
  const [lista, setIds] = useOrdemLocal(versao.itens);
  const [aberto, setAberto] = useState<string | null>(null);
  const sensores = useSensoresDiag();
  const quest = useQuest(null);
  const variaveis = (quest.dados?.variaveis ?? []).filter((v) => !v.chave.startsWith("diag."));
  const problemas = versao.problemas ?? versao.validacao ?? [];
  const nLeads = lista.reduce((t, x) => t + (x.leads ?? 0), 0);

  const mover = (de: number, para: number) => {
    const antes = lista.map((x) => x.id);
    const depois = arrayMove(antes, de, para);
    setIds(depois);
    void g.executar({ rotulo: "Ordem dos problemas típicos", chamar: () => rpcBib.ordenar(versao.id, depois), desfazer: () => rpcBib.ordenar(versao.id, antes) })
      .catch(() => setIds(antes));
  };

  const acrescentar = async (titulo: string) => {
    let id: string | null = null;
    await g.executar({
      rotulo: `Problema típico «${titulo}» acrescentado`,
      chamar: async () => { const r = await rpcBib.guardarItem(versao.id, { titulo, area: "outra" }); id = r?.id ?? null; if (id) setAberto(id); },
      desfazer: () => (id ? rpcBib.apagarItem(versao.id, id) : Promise.resolve()),
    });
  };

  return (
    <div className="space-y-4">
      <div className="bmg-diag-bib-topo">
        <div className="min-w-0 space-y-2">
          <div role="group" aria-label="Versões da biblioteca" className="bmg-diag-versoes">
            {(dados.versoes.length ? dados.versoes : [{ ...versao, itens: versao.itens.length }]).map((x) => (
              <button key={x.id} type="button" className="bmg-diag-versao" aria-pressed={x.id === versao.id} onClick={() => aoEscolher(x.id === dados.em_vigor ? null : x.id)}>
                <b className="bmg-num">v{x.versao}</b>
                <span>{x.id === dados.em_vigor ? "Em vigor" : ROTULO_ESTADO_VERSAO[x.estado]}</span>
                {x.demo ? <span className="text-[10.5px] opacity-70">demo</span> : null}
              </button>
            ))}
          </div>
          <p className="flex flex-wrap items-center gap-2 text-sm" aria-live="polite">
            <span>A ver a <b>versão {versao.versao}</b></span>
            <Estado tom={TOM_ESTADO_VERSAO[versao.estado]}>{ROTULO_ESTADO_VERSAO[versao.estado]}</Estado>
            {versao.id === dados.em_vigor ? <Estado tom="info">Em vigor nas sugestões</Estado> : null}
            <span className="text-muted-foreground">{lista.length} {lista.length === 1 ? "problema típico" : "problemas típicos"} · {nLeads} {nLeads === 1 ? "uso" : "usos"} em leads</span>
            {versao.validado_em ? <span className="text-muted-foreground">· validada por {versao.validado_por_nome ?? "—"} em {fData(versao.validado_em)}</span> : null}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {editavel ? <IndicadorGravacao /> : null}
          {dados.pode_editar && !dados.rascunho ? (
            <Button type="button" className="bmg-btn-pri gap-1.5" disabled={criar.isPending}
              onClick={() => criar.mutate({}, { onSuccess: (id) => { if (id) aoEscolher(id); } })}>
              <CopyPlus className="h-4 w-4" aria-hidden="true" />Novo rascunho
            </Button>
          ) : null}
          {dados.pode_editar && dados.rascunho && dados.rascunho !== versao.id ? (
            <Button type="button" variant="outline" className="gap-1.5" onClick={() => aoEscolher(dados.rascunho)}><Pencil className="h-4 w-4" aria-hidden="true" />Abrir o rascunho</Button>
          ) : null}
          {podeValidar ? (
            <Button type="button" className="gap-1.5" disabled={validar.isPending}
              onClick={() => confirmar({
                titulo: `Validar a biblioteca v${versao.versao}?`,
                texto: "Passa a ser a usada nas sugestões de todas as leads. A versão validada anterior fica substituída e esta deixa de se poder alterar.",
                acao: "Validar biblioteca", aoConfirmar: () => validar.mutate({ versao: versao.id }, { onSuccess: () => aoEscolher(null) }),
              })}>
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />Validar biblioteca
            </Button>
          ) : null}
          {editavel ? (
            <Button type="button" variant="outline" className="gap-1.5 text-destructive" disabled={apagar.isPending}
              onClick={() => confirmar({
                titulo: `Apagar o rascunho v${versao.versao}?`, texto: "Os problemas típicos deste rascunho perdem-se. As versões validadas e as leads ficam iguais.",
                acao: "Apagar rascunho", perigo: true, aoConfirmar: () => apagar.mutate({ versao: versao.id }, { onSuccess: () => aoEscolher(null) }),
              })}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />Apagar rascunho
            </Button>
          ) : null}
        </div>
      </div>
      {versao.estado !== "rascunho" ? (
        <p className="text-sm text-muted-foreground">Uma versão {ROTULO_ESTADO_VERSAO[versao.estado].toLowerCase()} não se altera. {dados.pode_editar ? "Para mudar a biblioteca, crie um rascunho (copia a validada)." : ""}</p>
      ) : !dados.pode_editar ? <p className="text-sm text-muted-foreground">Só quem gere o Método BMG altera o rascunho.</p> : null}
      {versao.estado === "rascunho" && !dados.pode_validar ? <p className="text-sm text-muted-foreground" data-testid="bmg-diag-bib-so-direcao">Só a Direção valida uma versão.</p> : null}

      <div className="bmg-diag-bib-grelha">
        <div className="min-w-0 space-y-3">
          {lista.length ? (
            <DndContext sensors={sensores} collisionDetection={closestCenter}
              onDragEnd={(e) => { if (!e.over || e.active.id === e.over.id) return; const a = lista.map((x) => x.id); mover(a.indexOf(String(e.active.id)), a.indexOf(String(e.over.id))); }}>
              <SortableContext items={lista.map((x) => x.id)} strategy={verticalListSortingStrategy}>
                <ol className="bmg-diag-lista" aria-label="Problemas típicos">
                  {lista.map((it, k) => (
                    <ItemBib key={it.id} it={it} k={k} n={lista.length} versao={versao.id} editavel={editavel} aberto={aberto === it.id}
                      aoAbrir={() => setAberto(aberto === it.id ? null : it.id)} aoMover={mover} variaveis={variaveis.map((v) => v.chave)}
                      aoApagar={() => confirmar({
                        titulo: `Apagar «${it.titulo}»?`,
                        texto: it.leads ? `Sai deste rascunho. As ${it.leads} leads que já o usam mantêm o problema.` : "Sai deste rascunho.",
                        acao: "Apagar problema típico", perigo: true,
                        aoConfirmar: () => { if (aberto === it.id) setAberto(null); void g.executar({ rotulo: `«${it.titulo}» apagado`, chamar: () => rpcBib.apagarItem(versao.id, it.id) }).catch(() => undefined); },
                      })} />
                  ))}
                </ol>
              </SortableContext>
            </DndContext>
          ) : <p className="text-sm text-muted-foreground">Sem problemas típicos nesta versão.</p>}
          {editavel ? <NovoItem aoCriar={acrescentar} /> : null}
        </div>
        <aside className="bmg-diag-bib-lado" aria-label="Validação e regras">
          {versao.estado === "rascunho" ? (
            <div className={cn("bmg-diag-estado", problemas.length ? "falta" : "ok")} data-testid="bmg-diag-bib-problemas">
              <p className="font-semibold">{problemas.length ? `Para validar falta ${problemas.length === 1 ? "1 coisa" : `${problemas.length} coisas`}` : "Pronto para a Direção validar"}</p>
              {problemas.length ? (
                <ul className="max-h-56 space-y-1 overflow-y-auto text-xs">
                  {problemas.slice(0, 10).map((x, k) => <li key={k} className="flex gap-1.5"><TriangleAlert className="mt-0.5 h-3 w-3 shrink-0 text-amber-600" aria-hidden="true" />{x.texto}</li>)}
                  {problemas.length > 10 ? <li className="text-muted-foreground">e mais {problemas.length - 10}</li> : null}
                </ul>
              ) : null}
            </div>
          ) : null}
          <div className="bmg-diag-estado">
            <p className="font-semibold">Como funcionam as sugestões</p>
            <ul className="list-disc space-y-1 pl-4 text-xs text-muted-foreground">
              <li>Cada lead vê os problemas típicos da versão <b>em vigor</b> cujas regras batem com ela.</li>
              <li>Sem regras, o problema sugere-se a todas as leads. Com regras, têm de bater todas as partes: nicho, serviços pedidos (o S1 conta sempre) e respostas.</li>
              <li>Só contam as respostas visíveis para a lead. O que a lead já tem não volta a ser sugerido.</li>
              <li>Para validar, cada problema precisa do serviço que o resolve, da solução e do resultado.</li>
            </ul>
          </div>
        </aside>
      </div>
      {dialogo}
    </div>
  );
}

function NovoItem({ aoCriar }: { aoCriar: (titulo: string) => Promise<void> }) {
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
      <label htmlFor="bmg-diag-bib-novo" className="sr-only">Novo problema típico</label>
      <input id="bmg-diag-bib-novo" className="bmg-fl-in bmg-fl-caixa" value={t} maxLength={500} onChange={(e) => setT(e.target.value)} placeholder="Novo problema típico: o título" />
      <Button type="submit" variant="outline" className="gap-1.5" disabled={!t.trim() || ocupado}><Plus className="h-4 w-4" aria-hidden="true" />Acrescentar</Button>
    </form>
  );
}

function ItemBib({ it, k, n, versao, editavel, aberto, aoAbrir, aoMover, aoApagar, variaveis }: {
  it: ItemBiblioteca; k: number; n: number; versao: string; editavel: boolean; aberto: boolean; aoAbrir: () => void;
  aoMover: (de: number, para: number) => void; aoApagar: () => void; variaveis: string[];
}) {
  const g = useGravacao();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: it.id, disabled: !editavel });
  const nome = `«${it.titulo}»`;
  const corpo = `bmg-diag-bib-${it.id}`;
  const gi = (chave: string, rotulo: string, conv: (v: string) => unknown = nulo): Gravar<string> => async (novo, ant) => g.executar({
    rotulo: `${rotulo} · ${it.titulo}`,
    chamar: () => rpcBib.guardarItem(versao, { id: it.id, [chave]: conv(novo) }),
    desfazer: () => rpcBib.guardarItem(versao, { id: it.id, [chave]: conv(ant) }),
  });
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} data-item={it.codigo}
      className={cn("bmg-diag-prob", `g-${it.gravidade}`, isDragging && "arrasta")}>
      <div className="bmg-diag-prob-cab">
        {editavel ? <PegaDiag rotulo={nome} props={{ ...attributes, ...listeners }} /> : null}
        <span className="bmg-diag-n bmg-num" aria-hidden="true">{k + 1}</span>
        <button type="button" className="bmg-diag-prob-t" aria-expanded={aberto} aria-controls={corpo} onClick={aoAbrir}>
          <span className="min-w-0 flex-1">
            <b className="block truncate">{it.titulo}</b>
            <span className="bmg-diag-meta">
              <SeloGravidade g={it.gravidade} />
              <span className="bmg-diag-area">{rotuloArea(it.area)}</span>
              <ChipServicoDiag s={it.servico} curto />
              <span className="bmg-diag-area">{resumoRegras(it.regras)}</span>
              {it.leads ? <span className="bmg-diag-area">{it.leads} {it.leads === 1 ? "lead" : "leads"}</span> : null}
            </span>
          </span>
          <ChevronDown className={cn("h-4 w-4 shrink-0 transition-transform", aberto && "rotate-180")} aria-hidden="true" />
        </button>
        {editavel ? (
          <>
            <SetasDiag rotulo={nome} k={k} n={n} aoMover={aoMover} />
            <button type="button" className="bmg-diag-x" aria-label={`Apagar ${nome}`} onClick={aoApagar}><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
          </>
        ) : null}
      </div>
      {aberto ? (
        <div id={corpo} className="bmg-diag-prob-corpo">
          <div className="bmg-fl-grade">
            <TextoAuto rotulo="Título" obrigatorio className="bmg-fl-largo" pode={editavel} servidor={it.titulo} gravar={gi("titulo", "Título", (v) => v.trim())} />
            <ChipsDiag rotulo="Área" className="bmg-fl-largo" pode={editavel} servidor={it.area} opcoes={AREAS} gravar={gi("area", "Área", (v) => v || "outra")} />
            <ChipsDiag rotulo="Gravidade típica" pode={editavel} servidor={it.gravidade} gravar={gi("gravidade", "Gravidade", (v) => v || "media")}
              opcoes={GRAVIDADES.map((x) => ({ ...x, className: `g-${x.v}` }))} />
            <div className="bmg-fl-campo"><span className="bmg-fl-rot">Código (fixo)</span><p className="bmg-fl-ler font-mono text-sm">{it.codigo}</p></div>
            <ChipsDiag rotulo="Serviço que resolve" className="bmg-fl-largo" pode={editavel} limpavel servidor={txt(it.servico)} gravar={gi("servico", "Serviço")}
              leitura={<ChipServicoDiag s={it.servico} />}
              opcoes={SERVICOS_DIAG.map((s) => ({ v: s.v, l: `${s.v} ${s.nome}`, className: `t-${s.tom}`, titulo: s.empresa }))} />
            <TextoAuto rotulo="Solução sugerida" tipo="area" pode={editavel} servidor={txt(it.solucao)} gravar={gi("solucao", "Solução")} />
            <TextoAuto rotulo="Resultado sugerido" tipo="area" pode={editavel} servidor={txt(it.resultado)} gravar={gi("resultado", "Resultado")} />
            <EditorRegras className="bmg-fl-largo" pode={editavel} servidor={it.regras ?? {}} variaveis={variaveis} idBase={it.id}
              gravar={async (novo, ant) => g.executar({
                rotulo: `Regras · ${it.titulo}`,
                chamar: () => rpcBib.guardarItem(versao, { id: it.id, regras: limparRegras(novo) }),
                desfazer: () => rpcBib.guardarItem(versao, { id: it.id, regras: limparRegras(ant) }),
              })} />
          </div>
        </div>
      ) : null}
    </li>
  );
}

/* ------------------------------------------------------------------ regras de sugestão ------------------------------------------------------------------ */

function EditorRegras({ pode, servidor, gravar, variaveis, className, idBase }: {
  pode: boolean; servidor: RegrasProblema; gravar: Gravar<RegrasProblema>; variaveis: string[]; className?: string; idBase: string;
}) {
  const c = useCampoAuto<RegrasProblema>({
    servidor, gravar, reporAoSair: false,
    valido: (r) => (r.perguntas ?? []).every((x) => !!(x.variavel?.trim() || x.pergunta?.trim())),
  });
  const r = c.valor;
  const lista = `bmg-diag-vars-${idBase}`;
  if (!pode) {
    return (
      <div className={cn("bmg-fl-campo", className)}>
        <span className="bmg-fl-rot">Regras de sugestão</span>
        <div className="bmg-fl-ler text-sm">
          <p>{resumoRegras(servidor)}</p>
          {servidor.perguntas?.length ? (
            <ul className="mt-1 list-disc pl-4 text-muted-foreground">
              {servidor.perguntas.map((x, k) => <li key={k}>{x.variavel ?? x.pergunta}{x.linha ? ` (${x.linha})` : ""} {ROTULO_OP[x.op] ?? x.op}{x.op === "preenchida" || x.op === "vazia" ? "" : ` ${valorTexto(x.valor)}`}</li>)}
            </ul>
          ) : null}
        </div>
      </div>
    );
  }
  const alternar = <T extends string>(xs: T[] | undefined, v: T): T[] => ((xs ?? []).includes(v) ? (xs ?? []).filter((x) => x !== v) : [...(xs ?? []), v]);
  const mudarCond = (k: number, x: Partial<CondicaoRegra>, imediato = false) =>
    c.mudar({ ...r, perguntas: (r.perguntas ?? []).map((y, i) => (i === k ? { ...y, ...x } : y)) }, imediato);
  return (
    <fieldset className={cn("bmg-diag-regra", className)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) c.sair(); }}>
      <legend className="bmg-fl-rot px-1">Regras de sugestão <span className="font-normal">· {resumoRegras(r)}</span></legend>
      <div className="bmg-fl-campo">
        <span className="bmg-fl-rot" id={`${idBase}-nichos`}>Nichos (vazio = todos)</span>
        <div role="group" aria-labelledby={`${idBase}-nichos`} className="bmg-diag-chips">
          {NICHOS.map((x) => (
            <button key={x} type="button" className="bmg-diag-chip" aria-pressed={!!r.nichos?.includes(x)} onClick={() => c.mudar({ ...r, nichos: alternar(r.nichos, x) }, true)}>{x}</button>
          ))}
        </div>
      </div>
      <div className="bmg-fl-campo">
        <span className="bmg-fl-rot" id={`${idBase}-serv`}>A lead pediu algum destes serviços (vazio = qualquer)</span>
        <div role="group" aria-labelledby={`${idBase}-serv`} className="bmg-diag-chips">
          {SERVICOS_DIAG.map((s) => (
            <button key={s.v} type="button" className={cn("bmg-diag-chip", `t-${s.tom}`)} aria-pressed={!!r.servicos?.includes(s.v)}
              onClick={() => c.mudar({ ...r, servicos: alternar<CodigoServico>(r.servicos, s.v) }, true)}>{s.v} {s.nome}</button>
          ))}
        </div>
      </div>
      <div className="bmg-fl-campo">
        <span className="bmg-fl-rot">Respostas do questionário</span>
        <datalist id={lista}>{variaveis.map((v) => <option key={v} value={v} />)}</datalist>
        {(r.perguntas ?? []).map((x, k) => (
          <div key={k} className="bmg-diag-cond" data-condicao={k}>
            <input className="bmg-diag-campo" list={lista} aria-label={`Condição ${k + 1}: variável`} placeholder="variável (ex.: sistemas.existe)" value={x.variavel ?? x.pergunta ?? ""}
              onChange={(e) => mudarCond(k, { variavel: e.target.value, pergunta: undefined })} />
            <input className="bmg-diag-campo" aria-label={`Condição ${k + 1}: linha (opcional)`} placeholder="linha (opcional)" value={x.linha ?? ""}
              onChange={(e) => mudarCond(k, { linha: e.target.value || undefined })} />
            <select className="bmg-diag-campo" aria-label={`Condição ${k + 1}: operador`} value={x.op} onChange={(e) => mudarCond(k, { op: e.target.value as OpRegra }, true)}>
              {OPS.map((o) => <option key={o} value={o}>{ROTULO_OP[o]}</option>)}
            </select>
            {x.op !== "preenchida" && x.op !== "vazia" ? (
              <input className="bmg-diag-campo" aria-label={`Condição ${k + 1}: valor`} placeholder="sim, não, número ou texto" value={valorTexto(x.valor)}
                onChange={(e) => mudarCond(k, { valor: valorDe(e.target.value) })} />
            ) : null}
            <button type="button" className="bmg-diag-x" aria-label={`Retirar a condição ${k + 1}`}
              onClick={() => c.mudar({ ...r, perguntas: (r.perguntas ?? []).filter((_, i) => i !== k) }, true)}><X className="h-4 w-4" aria-hidden="true" /></button>
          </div>
        ))}
        {c.invalido ? <p className="text-xs font-medium text-destructive" role="alert">Cada condição precisa da variável.</p> : null}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" variant="outline" className="gap-1.5"
            onClick={() => c.mudar({ ...r, perguntas: [...(r.perguntas ?? []), { variavel: "", op: "igual", valor: true }] })}>
            <Plus className="h-4 w-4" aria-hidden="true" />Condição
          </Button>
          {(r.perguntas?.length ?? 0) > 1 ? (
            <div role="group" aria-label="Quantas condições têm de bater" className="bmg-diag-chips">
              {(["todas", "alguma"] as const).map((m) => (
                <button key={m} type="button" className="bmg-diag-chip" aria-pressed={(r.perguntas_modo ?? "todas") === m}
                  onClick={() => c.mudar({ ...r, perguntas_modo: m }, true)}>{m === "todas" ? "Todas" : "Pelo menos uma"}</button>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </fieldset>
  );
}

export default BibliotecaProblemas;
