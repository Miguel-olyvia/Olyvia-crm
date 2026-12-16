// BMG-Services (F2b, 16/12): o editor das perguntas da lead nos Parâmetros do Método BMG (separador «Perguntas da lead»). Uma
// versão cobre os 4 questionários (ICP, SQL, ficha de levantamento, diagnóstico): rascunho → a Direção valida → imutável.
//  - escolher a versão em vigor, o rascunho ou as antigas; «Novo rascunho» copia a validada;
//  - por questionário, secções e perguntas em lista: arrastar para reordenar (e setas para teclado), acrescentar, editar, apagar;
//  - por pergunta: tipo, obrigatória (papel no gate), ajuda, unidade/mín./máx., opções, condição de visibilidade, variável do
//    orçamento. As perguntas ligadas às 33 variáveis ficam marcadas e protegidas (não se apagam; o tipo só entre os que a variável
//    aceita, como exige o servidor);
//  - pré-visualização ao vivo com as mesmas peças da ficha da lead (perguntas.tsx);
//  - «Validar versão» só para a Direção (bmg.metodo.validar), com confirmação e a lista do que falta; «Apagar rascunho» confirmado.
// Grava sozinho como a ficha da lead (autoGravar): só o que mudou, indicador, Ctrl+Z, erros BMG100–BMG106 no toast com o texto do
// servidor. Quem não tem bmg.metodo.editar (ou numa versão validada) só vê.
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import {
  DndContext, KeyboardSensor, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent,
} from "@dnd-kit/core";
import { SortableContext, arrayMove, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ArrowDown, ArrowUp, ChevronDown, CopyPlus, Eye, GripVertical, ListChecks, Lock, Pencil, Plus, ShieldCheck, Trash2, TriangleAlert, X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  rpcQuest, useApagarRascunhoQuest, useCriarRascunhoQuest, useQuest, useValidarQuest,
} from "@/hooks/bmg/useQuestionario";
import type {
  ChaveQuestionario, CondicaoQuest, LinhaFixaQuest, ModoSeccao, OpCondicao, OpcaoQuest, PapelGate, PerguntaQuest, QuestionarioDef, QuestLido,
  SeccaoQuest, TipoQuest, ValorQuest, VariavelQuest, VersaoQuest,
} from "@/hooks/bmg/tiposQuest";
import { Carregando, EmPreparacao, ErroLeitura, fData } from "../pecas";
import { Estado, num, useConfirmarLead } from "../leads/pecasLead";
import { GravacaoProvider, useCampoAuto, useGravacao } from "../leads/autoGravar";
import { IndicadorGravacao } from "../leads/jornadaLead";
import { CartoesPerguntas, GrelhaPerguntas, LinhasPerguntas, SeloVariavel, textoDe, valorDe, type FontePerguntas } from "../leads/perguntas";
import { indexar, perguntaVisivel, seccaoVisivel, textoCondicao, type CtxVisibilidade } from "../leads/visibilidadeQuest";
import { ROTULO_ESTADO_VERSAO, TOM_ESTADO_VERSAO } from "./regrasParametros";
import { EditorSistemas } from "./EditorSistemas";
import { ehSeccaoSistemas } from "../leads/sistemas";
import "../leads/fichaLead.css";
import "./editorPerguntas.css";

/* ------------------------------------------------------------------ rótulos ------------------------------------------------------------------ */

export const ROTULO_TIPO: Record<TipoQuest, string> = {
  sim_nao: "Sim / não", numero: "Número", texto: "Texto", texto_longo: "Texto longo", escolha_unica: "Escolha única",
  escolha_multipla: "Escolha múltipla", data: "Data", foto: "Fotografia com legenda",
};
const TIPOS = Object.keys(ROTULO_TIPO) as TipoQuest[];
const ROTULO_MODO: Record<ModoSeccao, string> = { simples: "Simples", linhas: "Linhas fixas", repetivel: "Repetível" };
const SERVICOS: Record<string, string> = { S1: "Facility Management", S2: "Manutenção", S3: "Limpeza", S4: "Concierge" };
const ROTULO_OP: Record<OpCondicao, string> = { igual: "é igual a", diferente: "é diferente de", preenchida: "está preenchida", vazia: "está vazia", contem: "inclui" };
const EQUIPAMENTOS = ["elevador", "bomba_agua", "portao_garagem", "quadro_eletrico", "avac", "extintores", "grupo_gerador", "videoporteiro", "outro"];
const ESPACOS = ["cave", "rc", "piso", "cobertura", "maquinas", "elevador", "outro"];

const CAMPO = "h-10 w-full rounded-lg border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60";
const novaChave = (pre: string) => `${pre}_${Date.now().toString(36)}${Math.floor(Math.random() * 36 ** 2).toString(36)}`.slice(0, 40);
const igual = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
/** Protegida: ligada a uma das 33 variáveis que o código lê (orçamento, lead ganha, RPC antigas). */
export const protegida = (p: Pick<PerguntaQuest, "variavel">) => !!p.variavel;

/* ------------------------------------------------------------------ peças pequenas ------------------------------------------------------------------ */

function Rotulado({ rotulo, children, ajuda, largo }: { rotulo: string; children: (id: string) => ReactNode; ajuda?: ReactNode; largo?: boolean }) {
  const id = useId();
  return (
    <div className={cn("bmg-qe-campo", largo && "largo")}>
      <label htmlFor={id} className="bmg-qe-rot">{rotulo}</label>
      {children(id)}
      {ajuda ? <p className="text-xs text-muted-foreground">{ajuda}</p> : null}
    </div>
  );
}

/** Um número escrito em texto (aceita vírgula); vazio = null. */
function CampoNumero({ id, valor, aoMudar, desativado }: { id: string; valor: number | null; aoMudar: (n: number | null) => void; desativado?: boolean }) {
  const [t, setT] = useState(valor == null ? "" : String(valor).replace(".", ","));
  useEffect(() => { if (num(t) !== valor) setT(valor == null ? "" : String(valor).replace(".", ",")); }, [valor]); // eslint-disable-line react-hooks/exhaustive-deps
  const n = num(t);
  return (
    <input id={id} className={cn(CAMPO, t.trim() && n == null && "border-destructive")} inputMode="decimal" value={t} disabled={desativado} placeholder="—"
      aria-invalid={(t.trim() !== "" && n == null) || undefined}
      onChange={(e) => { setT(e.target.value); const x = num(e.target.value); if (!e.target.value.trim() || x != null) aoMudar(x); }} />
  );
}

function Interruptor({ ligado, aoMudar, rotulo, ajuda, desativado }: { ligado: boolean; aoMudar: (v: boolean) => void; rotulo: string; ajuda?: string; desativado?: boolean }) {
  const id = useId();
  return (
    <div className="bmg-qe-int">
      <button id={id} type="button" role="switch" aria-checked={ligado} disabled={desativado} className="bmg-qe-int-b" onClick={() => aoMudar(!ligado)}>
        <span aria-hidden="true" />
      </button>
      <label htmlFor={id} className="min-w-0 cursor-pointer text-sm">
        <span className="font-medium">{rotulo}</span>
        {ajuda ? <span className="block text-xs text-muted-foreground">{ajuda}</span> : null}
      </label>
    </div>
  );
}

/** Ordem local otimista de uma lista (volta à do servidor quando ele muda). */
function useOrdem<T extends { id: string }>(itens: readonly T[]) {
  const chave = itens.map((x) => x.id).join(",");
  const [ids, setIds] = useState(() => itens.map((x) => x.id));
  useEffect(() => { setIds(itens.map((x) => x.id)); }, [chave]); // eslint-disable-line react-hooks/exhaustive-deps
  const porId = new Map(itens.map((x) => [x.id, x]));
  const lista = ids.map((id) => porId.get(id)).filter((x): x is T => !!x);
  return [lista, setIds] as const;
}

/** Reordenar com gravação (ordenar irmãos), desfazer repõe a ordem anterior. */
function useReordenar(versao: string, tipo: "seccao" | "pergunta" | "linha", rotulo: string) {
  const g = useGravacao();
  return (antes: string[], depois: string[], setIds: (x: string[]) => void) => {
    setIds(depois);
    void g.executar({
      rotulo,
      chamar: () => rpcQuest.ordenar(versao, tipo, depois),
      desfazer: () => rpcQuest.ordenar(versao, tipo, antes),
    }).catch(() => setIds(antes));
  };
}

function PegaArrastar({ rotulo, props }: { rotulo: string; props: Record<string, unknown> }) {
  return (
    <button type="button" className="bmg-qe-pega" aria-label={`Arrastar ${rotulo}`} {...props}>
      <GripVertical className="h-4 w-4" aria-hidden="true" />
    </button>
  );
}

function SetasOrdem({ rotulo, k, n, aoMover }: { rotulo: string; k: number; n: number; aoMover: (de: number, para: number) => void }) {
  return (
    <span className="bmg-qe-setas">
      <button type="button" aria-label={`Subir ${rotulo}`} disabled={k === 0} onClick={() => aoMover(k, k - 1)}><ArrowUp className="h-3.5 w-3.5" aria-hidden="true" /></button>
      <button type="button" aria-label={`Descer ${rotulo}`} disabled={k === n - 1} onClick={() => aoMover(k, k + 1)}><ArrowDown className="h-3.5 w-3.5" aria-hidden="true" /></button>
    </span>
  );
}

function useSensoresDnd() {
  return useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }), useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }));
}

/* ------------------------------------------------------------------ contexto do editor ------------------------------------------------------------------ */

interface CtxEditor {
  versao: VersaoQuest;
  editavel: boolean;
  variaveis: VariavelQuest[];
  /** Todas as perguntas da versão (para as condições e as variáveis já usadas). */
  todas: { p: PerguntaQuest; s: SeccaoQuest; q: QuestionarioDef }[];
  pedirConfirmacao: ReturnType<typeof useConfirmarLead>["confirmar"];
  /** O rascunho local (por gravar) de cada pergunta, para a pré-visualização ao vivo. */
  aoRascunho: (id: string, p: PerguntaQuest | null) => void;
  aberta: string | null;
  abrir: (id: string | null) => void;
  aoCriada: (chave: string) => void;
}

/* ------------------------------------------------------------------ condição de visibilidade ------------------------------------------------------------------ */

function EditorCondicao({ valor, aoMudar, candidatas, desativado, rotulo }: {
  valor: CondicaoQuest | null; aoMudar: (c: CondicaoQuest | null) => void;
  candidatas: readonly PerguntaQuest[]; desativado: boolean; rotulo: string;
}) {
  const tipo = !valor || !Object.keys(valor).length ? "sempre" : "servico" in valor ? "servico" : "pergunta";
  const cp = tipo === "pergunta" ? (valor as { pergunta: string; op?: OpCondicao; valor?: ValorQuest }) : null;
  const ref = cp ? candidatas.find((p) => p.chave === cp.pergunta) : undefined;
  const op = cp?.op ?? "igual";
  const precisaValor = op === "igual" || op === "diferente" || op === "contem";
  const id = useId();
  const valorTexto = cp?.valor == null ? "" : JSON.stringify(cp.valor);
  return (
    <fieldset className="bmg-qe-cond" disabled={desativado}>
      <legend className="bmg-qe-rot">{rotulo}</legend>
      <div className="bmg-qe-cond-l">
        <select aria-label="Quando aparece" className={CAMPO} value={tipo}
          onChange={(e) => {
            const t = e.target.value;
            if (t === "sempre") aoMudar(null);
            else if (t === "servico") aoMudar({ servico: "S3" });
            else if (candidatas[0]) aoMudar({ pergunta: candidatas[0].chave, op: candidatas[0].tipo === "sim_nao" ? "igual" : "preenchida", ...(candidatas[0].tipo === "sim_nao" ? { valor: true } : {}) });
          }}>
          <option value="sempre">Sempre</option>
          <option value="servico">Se o serviço está escolhido</option>
          <option value="pergunta" disabled={!candidatas.length}>Se outra pergunta…</option>
        </select>
        {tipo === "servico" ? (
          <select aria-label="Serviço" className={CAMPO} value={(valor as { servico: string }).servico} onChange={(e) => aoMudar({ servico: e.target.value })}>
            {Object.entries(SERVICOS).map(([c, n]) => <option key={c} value={c}>{c} {n}{c === "S1" ? " (sempre)" : ""}</option>)}
          </select>
        ) : null}
        {cp ? (
          <>
            <select aria-label="Pergunta" className={CAMPO} value={cp.pergunta}
              onChange={(e) => { const r = candidatas.find((p) => p.chave === e.target.value); aoMudar({ pergunta: e.target.value, op: r?.tipo === "sim_nao" ? "igual" : "preenchida", ...(r?.tipo === "sim_nao" ? { valor: true } : {}) }); }}>
              {candidatas.map((p) => <option key={p.id} value={p.chave}>{p.rotulo}</option>)}
            </select>
            <select aria-label="Condição" className={CAMPO} value={op}
              onChange={(e) => { const o = e.target.value as OpCondicao; aoMudar({ pergunta: cp.pergunta, op: o, ...(o === "igual" || o === "diferente" || o === "contem" ? { valor: cp.valor ?? (ref?.tipo === "sim_nao" ? true : ref?.opcoes?.[0]?.valor ?? "") } : {}) }); }}>
              {(Object.keys(ROTULO_OP) as OpCondicao[]).filter((o) => o !== "contem" || ref?.tipo === "escolha_multipla").map((o) => <option key={o} value={o}>{ROTULO_OP[o]}</option>)}
            </select>
            {precisaValor ? (
              ref?.tipo === "sim_nao" || ref?.opcoes?.length ? (
                <select aria-label="Valor" className={CAMPO} value={valorTexto} onChange={(e) => aoMudar({ pergunta: cp.pergunta, op, valor: JSON.parse(e.target.value) as ValorQuest })}>
                  {ref?.tipo === "sim_nao"
                    ? <><option value="true">Sim</option><option value="false">Não</option></>
                    : (ref?.opcoes ?? []).map((o) => <option key={String(o.valor)} value={JSON.stringify(o.valor)}>{o.rotulo}</option>)}
                </select>
              ) : (
                <input id={id} aria-label="Valor" className={CAMPO} value={cp.valor == null ? "" : String(cp.valor)}
                  onChange={(e) => aoMudar({ pergunta: cp.pergunta, op, valor: ref?.tipo === "numero" ? num(e.target.value) ?? e.target.value : e.target.value })} />
              )
            ) : null}
          </>
        ) : null}
      </div>
    </fieldset>
  );
}

/* ------------------------------------------------------------------ opções das escolhas ------------------------------------------------------------------ */

function EditorOpcoes({ opcoes, aoMudar, permitidas, desativado, rotulo }: {
  opcoes: OpcaoQuest[]; aoMudar: (o: OpcaoQuest[], imediato?: boolean) => void; permitidas: (string | number)[] | null; desativado: boolean; rotulo: string;
}) {
  const fixas = !!permitidas;
  const mudar = (k: number, x: Partial<OpcaoQuest>, imediato?: boolean) => aoMudar(opcoes.map((o, i) => (i === k ? { ...o, ...x } : o)), imediato);
  const mover = (de: number, para: number) => aoMudar(arrayMove(opcoes, de, para), true);
  return (
    <fieldset className="bmg-qe-opcoes largo" disabled={desativado}>
      <legend className="bmg-qe-rot">{rotulo}</legend>
      {fixas ? <p className="text-xs text-muted-foreground">O cálculo lê estes valores ({permitidas!.join(", ")}): só os rótulos mudam.</p> : null}
      <ol className="space-y-1.5">
        {opcoes.map((o, k) => (
          <li key={k} className="bmg-qe-opcao">
            <span className="bmg-num text-xs text-muted-foreground" aria-hidden="true">{k + 1}</span>
            <input aria-label={`Opção ${k + 1}: rótulo`} className={CAMPO} value={o.rotulo} onChange={(e) => mudar(k, { rotulo: e.target.value })} />
            <input aria-label={`Opção ${k + 1}: valor guardado`} className={cn(CAMPO, "bmg-qe-opcao-v")} value={String(o.valor)} readOnly={fixas}
              onChange={(e) => mudar(k, { valor: e.target.value })} title="Valor guardado (o que as condições e os relatórios leem)" />
            {!desativado ? (
              <>
                <SetasOrdem rotulo={`a opção «${o.rotulo}»`} k={k} n={opcoes.length} aoMover={mover} />
                {!fixas ? (
                  <button type="button" className="bmg-qe-x" aria-label={`Apagar a opção «${o.rotulo}»`} onClick={() => aoMudar(opcoes.filter((_, i) => i !== k), true)}>
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                ) : null}
              </>
            ) : null}
          </li>
        ))}
      </ol>
      {!desativado && !fixas ? (
        <Button type="button" size="sm" variant="outline" className="gap-1.5" onClick={() => aoMudar([...opcoes, { valor: `opcao_${opcoes.length + 1}`, rotulo: `Opção ${opcoes.length + 1}` }], true)}>
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />Acrescentar opção
        </Button>
      ) : null}
    </fieldset>
  );
}

/* ------------------------------------------------------------------ editar uma pergunta ------------------------------------------------------------------ */

type CamposPergunta = Pick<PerguntaQuest, "rotulo" | "ajuda" | "tipo" | "papel_gate" | "exige_positivo" | "unidade" | "minimo" | "maximo" | "decimais" | "opcoes"
  | "so_custos" | "variavel" | "visivel_se" | "rotulo_item">;
const CHAVES_P: (keyof CamposPergunta)[] = ["rotulo", "ajuda", "tipo", "papel_gate", "exige_positivo", "unidade", "minimo", "maximo", "decimais", "opcoes", "so_custos", "variavel", "visivel_se", "rotulo_item"];
const camposDe = (p: PerguntaQuest): CamposPergunta => Object.fromEntries(CHAVES_P.map((k) => [k, p[k] ?? null])) as CamposPergunta;

function EditorPergunta({ p, s, q, ctx }: { p: PerguntaQuest; s: SeccaoQuest; q: QuestionarioDef; ctx: CtxEditor }) {
  const g = useGravacao();
  const { versao, editavel, variaveis, todas } = ctx;
  const c = useCampoAuto<CamposPergunta>({
    servidor: camposDe(p),
    valido: (x) => !!x.rotulo?.trim(),
    gravar: async (novo, ant) => {
      const mud = CHAVES_P.filter((k) => !igual(novo[k], ant[k]));
      if (!mud.length) return;
      const pick = (o: CamposPergunta) => Object.fromEntries(mud.map((k) => [k, o[k] ?? null]));
      await g.executar({
        rotulo: `Pergunta «${novo.rotulo || p.rotulo}»`,
        chamar: () => rpcQuest.pergunta(versao.id, { id: p.id, ...pick(novo) }),
        desfazer: () => rpcQuest.pergunta(versao.id, { id: p.id, ...pick(ant) }),
      });
    },
  });
  const v = c.valor;
  const { aoRascunho } = ctx;
  useEffect(() => { aoRascunho(p.id, { ...p, ...v }); return () => aoRascunho(p.id, null); }, [JSON.stringify(v)]); // eslint-disable-line react-hooks/exhaustive-deps
  const mudar = (x: Partial<CamposPergunta>, imediato = false) => c.mudar({ ...v, ...x }, imediato);

  const varDef = variaveis.find((x) => x.chave === v.variavel) ?? null;
  const prot = protegida(p);
  const tipos = prot && varDef ? varDef.tipos : TIPOS;
  const usadas = new Set(todas.filter((x) => x.p.id !== p.id && x.p.variavel).map((x) => x.p.variavel!));
  const varLivres = variaveis.filter((x) => x.questionario === q.chave && x.modo === s.modo && !usadas.has(x.chave) && x.tipos.includes(v.tipo));
  const candidatas = todas.filter((x) => x.p.id !== p.id && (x.s.modo === "simples" || x.s.id === s.id)).map((x) => x.p);
  const escolha = v.tipo === "escolha_unica" || v.tipo === "escolha_multipla";

  return (
    <div className="bmg-qe-ed bmg-entra" data-testid={`bmg-qe-editor-${p.chave}`}>
      {prot ? (
        <p className="bmg-qe-aviso">
          <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>Ligada à variável <b>{p.variavel}</b>{varDef ? ` (${varDef.descricao})` : ""}. Não se apaga{tipos.length > 1 ? "; o tipo só pode ser " + tipos.map((t) => ROTULO_TIPO[t].toLocaleLowerCase("pt")).join(" ou ") : " nem muda de tipo"}.</span>
        </p>
      ) : null}
      <div className="bmg-qe-grade">
        <Rotulado rotulo="Pergunta" largo>{(id) => (
          <input id={id} className={cn(CAMPO, c.invalido && "border-destructive")} value={v.rotulo} maxLength={200} disabled={!editavel}
            onChange={(e) => mudar({ rotulo: e.target.value })} onBlur={c.sair} />
        )}</Rotulado>
        <Rotulado rotulo="Tipo" ajuda={tipos.length === 1 && prot ? "Fixo pela variável do orçamento." : undefined}>{(id) => (
          <select id={id} className={CAMPO} value={v.tipo} disabled={!editavel || tipos.length < 2}
            onChange={(e) => {
              const t = e.target.value as TipoQuest;
              const precisaOpcoes = (t === "escolha_unica" || t === "escolha_multipla") && !(v.opcoes?.length);
              mudar({ tipo: t, ...(precisaOpcoes ? { opcoes: [{ valor: "opcao_1", rotulo: "Opção 1" }, { valor: "opcao_2", rotulo: "Opção 2" }] } : {}),
                ...(t !== "numero" ? { exige_positivo: false, unidade: null, decimais: null } : {}),
                ...(t !== "numero" && t !== "texto" && t !== "texto_longo" && t !== "foto" ? { minimo: null, maximo: null } : {}) }, true);
            }}>
            {tipos.map((t) => <option key={t} value={t}>{ROTULO_TIPO[t]}</option>)}
          </select>
        )}</Rotulado>
        <Rotulado rotulo="Variável do orçamento" ajuda={prot ? "Protegida: fixa." : "Liga a resposta ao que o código lê (orçamento, lead ganha)."}>{(id) => (
          prot ? <p id={id} className="bmg-qe-fixo"><SeloVariavel variavel={p.variavel!} calculo={p.variavel_calculo} /> {p.variavel}</p> : (
            <select id={id} className={CAMPO} value={v.variavel ?? ""} disabled={!editavel} onChange={(e) => mudar({ variavel: e.target.value || null }, true)}>
              <option value="">Nenhuma (pergunta extra)</option>
              {varLivres.map((x) => <option key={x.chave} value={x.chave}>{x.chave} · {x.descricao}</option>)}
            </select>
          )
        )}</Rotulado>
        <div className="bmg-qe-campo largo">
          <Interruptor ligado={!!v.papel_gate} desativado={!editavel} rotulo="Obrigatória (conta para o gate)"
            ajuda={q.papel} aoMudar={(x) => mudar({ papel_gate: x ? (q.papel_gate as PapelGate) : null }, true)} />
        </div>
        <Rotulado rotulo="Ajuda (aparece por baixo)" largo>{(id) => (
          <textarea id={id} rows={2} className={cn(CAMPO, "h-auto py-2")} maxLength={1000} value={v.ajuda ?? ""} disabled={!editavel}
            onChange={(e) => mudar({ ajuda: e.target.value || null })} onBlur={c.sair} />
        )}</Rotulado>
        {v.tipo === "numero" ? (
          <>
            <Rotulado rotulo="Unidade">{(id) => <input id={id} className={CAMPO} maxLength={20} placeholder="m², h, €…" value={v.unidade ?? ""} disabled={!editavel} onChange={(e) => mudar({ unidade: e.target.value || null })} onBlur={c.sair} />}</Rotulado>
            <Rotulado rotulo="Casas decimais">{(id) => (
              <select id={id} className={CAMPO} value={v.decimais ?? ""} disabled={!editavel} onChange={(e) => mudar({ decimais: e.target.value === "" ? null : Number(e.target.value) }, true)}>
                <option value="">Sem arredondar</option>{[0, 1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            )}</Rotulado>
            <Rotulado rotulo="Mínimo">{(id) => <CampoNumero id={id} valor={v.minimo} desativado={!editavel} aoMudar={(n) => mudar({ minimo: n })} />}</Rotulado>
            <Rotulado rotulo="Máximo">{(id) => <CampoNumero id={id} valor={v.maximo} desativado={!editavel} aoMudar={(n) => mudar({ maximo: n })} />}</Rotulado>
            <div className="bmg-qe-campo largo">
              <Interruptor ligado={v.exige_positivo} desativado={!editavel} rotulo="Só conta se for maior que 0" aoMudar={(x) => mudar({ exige_positivo: x }, true)} />
            </div>
          </>
        ) : null}
        {v.tipo === "texto" || v.tipo === "texto_longo" || v.tipo === "foto" ? (
          <Rotulado rotulo="Máximo de carateres">{(id) => <CampoNumero id={id} valor={v.maximo} desativado={!editavel} aoMudar={(n) => mudar({ maximo: n })} />}</Rotulado>
        ) : null}
        {escolha || (v.tipo === "texto" && (v.opcoes?.length ?? 0) > 0) ? (
          <EditorOpcoes rotulo={escolha ? "Opções" : "Sugestões"} opcoes={v.opcoes ?? []} permitidas={varDef?.opcoes_permitidas ?? null} desativado={!editavel}
            aoMudar={(o, imediato) => mudar({ opcoes: o }, imediato)} />
        ) : null}
        <div className="bmg-qe-campo largo">
          <EditorCondicao rotulo="Condição de visibilidade" valor={v.visivel_se} candidatas={candidatas} desativado={!editavel}
            aoMudar={(x) => mudar({ visivel_se: x }, true)} />
        </div>
        <Rotulado rotulo="Texto no «o que falta» (opcional)">{(id) => <input id={id} className={CAMPO} maxLength={200} value={v.rotulo_item ?? ""} placeholder={v.rotulo} disabled={!editavel} onChange={(e) => mudar({ rotulo_item: e.target.value || null })} onBlur={c.sair} />}</Rotulado>
        <div className="bmg-qe-campo">
          <Interruptor ligado={v.so_custos} desativado={!editavel} rotulo="Só quem vê custos" ajuda="Só com bmg.custos.ver ou bmg.metodo.ver." aoMudar={(x) => mudar({ so_custos: x }, true)} />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">Chave: <code>{p.chave}</code> (é a que as condições usam).</p>
    </div>
  );
}

/** O resumo de uma pergunta para quem só vê. */
function ResumoPergunta({ p, indice }: { p: PerguntaQuest; indice: ReturnType<typeof indexar> }) {
  const cond = textoCondicao(p.visivel_se, indice, SERVICOS);
  const linhas: [string, ReactNode][] = [
    ["Tipo", ROTULO_TIPO[p.tipo]],
    ["Obrigatória", p.papel_gate ? p.papel_texto ?? "Sim" : "Não (informativa)"],
    ...(p.ajuda ? [["Ajuda", p.ajuda] as [string, ReactNode]] : []),
    ...(p.tipo === "numero" ? [["Limites", `${p.minimo ?? "—"} a ${p.maximo ?? "—"}${p.unidade ? ` ${p.unidade}` : ""}${p.exige_positivo ? " · só > 0" : ""}`] as [string, ReactNode]] : []),
    ...(p.opcoes?.length ? [["Opções", p.opcoes.map((o) => o.rotulo).join(" · ")] as [string, ReactNode]] : []),
    ["Visibilidade", cond ?? "Sempre"],
    ...(p.variavel ? [["Variável", p.variavel] as [string, ReactNode]] : []),
    ...(p.so_custos ? [["Custos", "Só quem vê custos"] as [string, ReactNode]] : []),
  ];
  return (
    <dl className="bmg-qe-resumo bmg-entra">
      {linhas.map(([k, x]) => <div key={k}><dt>{k}</dt><dd>{x}</dd></div>)}
    </dl>
  );
}

/* ------------------------------------------------------------------ uma pergunta na lista ------------------------------------------------------------------ */

function ItemPergunta({ p, s, q, ctx, k, n, aoMover, indice }: {
  p: PerguntaQuest; s: SeccaoQuest; q: QuestionarioDef; ctx: CtxEditor; k: number; n: number; aoMover: (de: number, para: number) => void;
  indice: ReturnType<typeof indexar>;
}) {
  const g = useGravacao();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: p.id, disabled: !ctx.editavel });
  const aberta = ctx.aberta === p.id;
  const cond = textoCondicao(p.visivel_se, indice, SERVICOS);
  const prot = protegida(p);
  const apagar = () => ctx.pedirConfirmacao({
    titulo: `Apagar a pergunta «${p.rotulo}»?`,
    texto: "Sai deste rascunho. As leads que já responderam noutra versão não mudam.",
    acao: "Apagar pergunta", perigo: true,
    aoConfirmar: () => { ctx.abrir(null); void g.executar({ rotulo: `Pergunta «${p.rotulo}» apagada`, chamar: () => rpcQuest.apagar(ctx.versao.id, "pergunta", p.id) }).catch(() => undefined); },
  });
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cn("bmg-qe-perg", aberta && "aberta", isDragging && "arrasta")}
      data-pergunta={p.chave}>
      <div className="bmg-qe-perg-l">
        {ctx.editavel ? <PegaArrastar rotulo={`«${p.rotulo}»`} props={{ ...attributes, ...listeners }} /> : null}
        <span className="bmg-qe-n bmg-num" aria-hidden="true">{k + 1}</span>
        <button type="button" className="bmg-qe-perg-t" aria-expanded={aberta} onClick={() => ctx.abrir(aberta ? null : p.id)}>
          <span className="min-w-0 flex-1">
            <b className="block truncate">{p.rotulo}</b>
            <span className="bmg-qe-chips">
              <span className="bmg-qe-chip">{ROTULO_TIPO[p.tipo]}{p.unidade ? ` · ${p.unidade}` : ""}</span>
              {p.papel_gate ? <span className="bmg-qe-chip gate">Obrigatória</span> : <span className="bmg-qe-chip">Informativa</span>}
              {cond ? <span className="bmg-qe-chip cond">{cond}</span> : null}
              {p.so_custos ? <span className="bmg-qe-chip">Custo</span> : null}
            </span>
          </span>
          {prot ? <SeloVariavel variavel={p.variavel!} calculo={p.variavel_calculo} /> : null}
          <ChevronDown className={cn("h-4 w-4 shrink-0 transition-transform", aberta && "rotate-180")} aria-hidden="true" />
        </button>
        {ctx.editavel ? (
          <>
            <SetasOrdem rotulo={`«${p.rotulo}»`} k={k} n={n} aoMover={aoMover} />
            {!prot ? (
              <button type="button" className="bmg-qe-x" aria-label={`Apagar «${p.rotulo}»`} onClick={apagar}><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
            ) : <span className="bmg-qe-x fixo" title="Protegida: ligada a uma variável do orçamento"><Lock className="h-3.5 w-3.5" aria-hidden="true" /><span className="sr-only">Protegida: não se apaga</span></span>}
          </>
        ) : null}
      </div>
      {aberta ? (ctx.editavel ? <EditorPergunta p={p} s={s} q={q} ctx={ctx} /> : <ResumoPergunta p={p} indice={indice} />) : null}
    </li>
  );
}

/* ------------------------------------------------------------------ linhas fixas de uma secção ------------------------------------------------------------------ */

function ItemLinha({ l, versao, editavel, k, n, aoMover, pedirConfirmacao }: {
  l: LinhaFixaQuest; versao: string; editavel: boolean; k: number; n: number; aoMover: (de: number, para: number) => void;
  pedirConfirmacao: CtxEditor["pedirConfirmacao"];
}) {
  const g = useGravacao();
  type C = { rotulo: string; grupo: string | null; meta: LinhaFixaQuest["meta"] };
  const c = useCampoAuto<C>({
    servidor: { rotulo: l.rotulo, grupo: l.grupo, meta: l.meta ?? {} },
    valido: (x) => !!x.rotulo.trim(),
    gravar: async (novo, ant) => {
      const mud = (["rotulo", "grupo", "meta"] as const).filter((x) => !igual(novo[x], ant[x]));
      if (!mud.length) return;
      await g.executar({
        rotulo: `Linha «${novo.rotulo}»`,
        chamar: () => rpcQuest.linha(versao, { id: l.id, ...Object.fromEntries(mud.map((x) => [x, novo[x]])) }),
        desfazer: () => rpcQuest.linha(versao, { id: l.id, ...Object.fromEntries(mud.map((x) => [x, ant[x]])) }),
      });
    },
  });
  const v = c.valor;
  if (!editavel) return <li className="bmg-qe-linha"><span className="min-w-0 flex-1">{l.rotulo}</span><span className="text-xs text-muted-foreground">{l.grupo ?? ""}</span></li>;
  return (
    <li className="bmg-qe-linha">
      <input aria-label={`Linha ${k + 1}: rótulo`} className={CAMPO} value={v.rotulo} onChange={(e) => c.mudar({ ...v, rotulo: e.target.value })} onBlur={c.sair} />
      <input aria-label={`Linha ${k + 1}: grupo`} className={CAMPO} placeholder="Grupo (área)" value={v.grupo ?? ""} onChange={(e) => c.mudar({ ...v, grupo: e.target.value || null })} onBlur={c.sair} />
      <select aria-label={`Linha ${k + 1}: equipamento`} className={CAMPO} value={String(v.meta?.equipamento_tipo ?? "")}
        onChange={(e) => c.mudar({ ...v, meta: { ...v.meta, equipamento_tipo: e.target.value || null } }, true)}>
        <option value="">Equipamento…</option>{EQUIPAMENTOS.map((x) => <option key={x} value={x}>{x}</option>)}
      </select>
      <select aria-label={`Linha ${k + 1}: espaço`} className={CAMPO} value={String(v.meta?.espaco_tipo ?? "")}
        onChange={(e) => c.mudar({ ...v, meta: { ...v.meta, espaco_tipo: e.target.value || null } }, true)}>
        <option value="">Espaço…</option>{ESPACOS.map((x) => <option key={x} value={x}>{x}</option>)}
      </select>
      <SetasOrdem rotulo={`a linha «${l.rotulo}»`} k={k} n={n} aoMover={aoMover} />
      <button type="button" className="bmg-qe-x" aria-label={`Apagar a linha «${l.rotulo}»`}
        onClick={() => pedirConfirmacao({ titulo: `Apagar a linha «${l.rotulo}»?`, texto: "Sai deste rascunho.", acao: "Apagar linha", perigo: true,
          aoConfirmar: () => { void g.executar({ rotulo: `Linha «${l.rotulo}» apagada`, chamar: () => rpcQuest.apagar(versao, "linha", l.id) }).catch(() => undefined); } })}>
        <X className="h-3.5 w-3.5" aria-hidden="true" />
      </button>
    </li>
  );
}

function LinhasFixas({ s, ctx }: { s: SeccaoQuest; ctx: CtxEditor }) {
  const g = useGravacao();
  const [lista, setIds] = useOrdem(s.linhas);
  const reordenar = useReordenar(ctx.versao.id, "linha", `Ordem das linhas de «${s.titulo}»`);
  const mover = (de: number, para: number) => { const a = lista.map((x) => x.id); reordenar(a, arrayMove(a, de, para), setIds); };
  return (
    <details className="bmg-qe-linhas">
      <summary><ListChecks className="h-4 w-4" aria-hidden="true" />Linhas fixas <span className="bmg-num text-muted-foreground">({s.linhas.length})</span></summary>
      <ol className="space-y-1.5">
        {lista.map((l, k) => <ItemLinha key={l.id} l={l} versao={ctx.versao.id} editavel={ctx.editavel} k={k} n={lista.length} aoMover={mover} pedirConfirmacao={ctx.pedirConfirmacao} />)}
      </ol>
      {ctx.editavel ? (
        <Button type="button" size="sm" variant="outline" className="gap-1.5"
          onClick={() => void g.executar({ rotulo: "Linha acrescentada", chamar: () => rpcQuest.linha(ctx.versao.id, { seccao_id: s.id, chave: novaChave("linha"), rotulo: "Nova linha", meta: { equipamento_tipo: "outro" } }) }).catch(() => undefined)}>
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />Acrescentar linha
        </Button>
      ) : null}
    </details>
  );
}

/* ------------------------------------------------------------------ uma secção ------------------------------------------------------------------ */

type CamposSeccao = Pick<SeccaoQuest, "titulo" | "ajuda" | "modo" | "visivel_se" | "rotulo_item">;

function DefinicoesSeccao({ s, q, ctx }: { s: SeccaoQuest; q: QuestionarioDef; ctx: CtxEditor }) {
  const g = useGravacao();
  const ch: (keyof CamposSeccao)[] = ["titulo", "ajuda", "modo", "visivel_se", "rotulo_item"];
  const c = useCampoAuto<CamposSeccao>({
    servidor: { titulo: s.titulo, ajuda: s.ajuda, modo: s.modo, visivel_se: s.visivel_se, rotulo_item: s.rotulo_item },
    valido: (x) => !!x.titulo.trim(),
    gravar: async (novo, ant) => {
      const mud = ch.filter((k) => !igual(novo[k], ant[k]));
      if (!mud.length) return;
      await g.executar({
        rotulo: `Secção «${novo.titulo}»`,
        chamar: () => rpcQuest.seccao(ctx.versao.id, { id: s.id, ...Object.fromEntries(mud.map((k) => [k, novo[k] ?? null])) }),
        desfazer: () => rpcQuest.seccao(ctx.versao.id, { id: s.id, ...Object.fromEntries(mud.map((k) => [k, ant[k] ?? null])) }),
      });
    },
  });
  const v = c.valor;
  const candidatas = ctx.todas.filter((x) => x.s.id !== s.id && x.s.modo === "simples").map((x) => x.p);
  return (
    <div className="bmg-qe-ed bmg-entra">
      <div className="bmg-qe-grade">
        <Rotulado rotulo="Título da secção" largo>{(id) => <input id={id} className={CAMPO} maxLength={120} value={v.titulo} onChange={(e) => c.mudar({ ...v, titulo: e.target.value })} onBlur={c.sair} />}</Rotulado>
        <Rotulado rotulo="Ajuda" largo>{(id) => <textarea id={id} rows={2} className={cn(CAMPO, "h-auto py-2")} maxLength={1000} value={v.ajuda ?? ""} onChange={(e) => c.mudar({ ...v, ajuda: e.target.value || null })} onBlur={c.sair} />}</Rotulado>
        {q.chave === "levantamento" ? (
          <Rotulado rotulo="Modo" ajuda={s.linhas.length ? "Apague as linhas para mudar o modo." : "Linhas repetíveis: o comercial acrescenta (zonas, tarefas)."}>{(id) => (
            <select id={id} className={CAMPO} value={v.modo} disabled={s.linhas.length > 0 || s.perguntas.some(protegida)} onChange={(e) => c.mudar({ ...v, modo: e.target.value as ModoSeccao }, true)}>
              {(Object.keys(ROTULO_MODO) as ModoSeccao[]).map((m) => <option key={m} value={m}>{ROTULO_MODO[m]}</option>)}
            </select>
          )}</Rotulado>
        ) : null}
        {v.modo !== "simples" ? <Rotulado rotulo="Texto no «o que falta»">{(id) => <input id={id} className={CAMPO} maxLength={150} value={v.rotulo_item ?? ""} onChange={(e) => c.mudar({ ...v, rotulo_item: e.target.value || null })} onBlur={c.sair} />}</Rotulado> : null}
        <div className="bmg-qe-campo largo">
          <EditorCondicao rotulo="A secção aparece" valor={v.visivel_se} candidatas={candidatas} desativado={false} aoMudar={(x) => c.mudar({ ...v, visivel_se: x }, true)} />
        </div>
      </div>
    </div>
  );
}

function CartaoSeccao({ s, q, ctx, k, n, aoMover, indice }: {
  s: SeccaoQuest; q: QuestionarioDef; ctx: CtxEditor; k: number; n: number; aoMover: (de: number, para: number) => void; indice: ReturnType<typeof indexar>;
}) {
  const g = useGravacao();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: s.id, disabled: !ctx.editavel });
  const [defs, setDefs] = useState(false);
  const [lista, setIds] = useOrdem(s.perguntas);
  const reordenar = useReordenar(ctx.versao.id, "pergunta", `Ordem das perguntas de «${s.titulo}»`);
  const sensores = useSensoresDnd();
  const mover = (de: number, para: number) => { const a = lista.map((x) => x.id); reordenar(a, arrayMove(a, de, para), setIds); };
  const aoArrastar = (e: DragEndEvent) => {
    if (!e.over || e.active.id === e.over.id) return;
    const a = lista.map((x) => x.id);
    mover(a.indexOf(String(e.active.id)), a.indexOf(String(e.over.id)));
  };
  const cond = textoCondicao(s.visivel_se, indice, SERVICOS);
  const temProtegida = s.perguntas.some(protegida);
  const acrescentar = () => {
    const chave = novaChave("p");
    ctx.aoCriada(chave);
    void g.executar({
      rotulo: "Pergunta acrescentada",
      chamar: () => rpcQuest.pergunta(ctx.versao.id, { seccao_id: s.id, chave, rotulo: "Nova pergunta", tipo: q.chave === "icp" || q.chave === "sql" ? "sim_nao" : "texto", papel_gate: null }),
    }).catch(() => undefined);
  };
  const apagar = () => ctx.pedirConfirmacao({
    titulo: `Apagar a secção «${s.titulo}»?`,
    texto: `Sai deste rascunho com as ${s.perguntas.length} perguntas${s.linhas.length ? ` e ${s.linhas.length} linhas` : ""}.`,
    acao: "Apagar secção", perigo: true,
    aoConfirmar: () => { void g.executar({ rotulo: `Secção «${s.titulo}» apagada`, chamar: () => rpcQuest.apagar(ctx.versao.id, "seccao", s.id) }).catch(() => undefined); },
  });

  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cn("bmg-qe-sec", isDragging && "arrasta")} data-seccao={s.chave}>
      <div className="bmg-qe-sec-cab">
        {ctx.editavel ? <PegaArrastar rotulo={`a secção «${s.titulo}»`} props={{ ...attributes, ...listeners }} /> : null}
        <div className="min-w-0 flex-1">
          <h3 className="bmg-qe-sec-t">{s.titulo}</h3>
          <span className="bmg-qe-chips">
            <span className="bmg-qe-chip">{ROTULO_MODO[s.modo]}</span>
            <span className="bmg-qe-chip">{s.perguntas.length} {s.perguntas.length === 1 ? "pergunta" : "perguntas"}</span>
            {cond ? <span className="bmg-qe-chip cond">{cond}</span> : null}
          </span>
        </div>
        {ctx.editavel ? (
          <>
            <Button type="button" size="sm" variant="ghost" className="gap-1.5" aria-expanded={defs} onClick={() => setDefs((x) => !x)}>
              <Pencil className="h-3.5 w-3.5" aria-hidden="true" /><span className="hidden sm:inline">Secção</span><span className="sr-only sm:hidden">Editar a secção «{s.titulo}»</span>
            </Button>
            <SetasOrdem rotulo={`a secção «${s.titulo}»`} k={k} n={n} aoMover={aoMover} />
            {!temProtegida ? <button type="button" className="bmg-qe-x" aria-label={`Apagar a secção «${s.titulo}»`} onClick={apagar}><Trash2 className="h-4 w-4" aria-hidden="true" /></button>
              : <span className="bmg-qe-x fixo" title="Tem perguntas protegidas"><Lock className="h-3.5 w-3.5" aria-hidden="true" /><span className="sr-only">Secção com perguntas protegidas: não se apaga</span></span>}
          </>
        ) : null}
      </div>
      {s.ajuda && !defs ? <p className="text-sm text-muted-foreground">{s.ajuda}</p> : null}
      {defs && ctx.editavel ? <DefinicoesSeccao s={s} q={q} ctx={ctx} /> : null}
      <DndContext sensors={sensores} collisionDetection={closestCenter} onDragEnd={aoArrastar}>
        <SortableContext items={lista.map((x) => x.id)} strategy={verticalListSortingStrategy}>
          <ol className="bmg-qe-pergs" aria-label={`Perguntas de «${s.titulo}»`}>
            {lista.map((p, j) => <ItemPergunta key={p.id} p={p} s={s} q={q} ctx={ctx} k={j} n={lista.length} aoMover={mover} indice={indice} />)}
          </ol>
        </SortableContext>
      </DndContext>
      {s.modo === "linhas" ? (ehSeccaoSistemas(s)
        ? <EditorSistemas s={s} versao={ctx.versao} editavel={ctx.editavel} pedirConfirmacao={ctx.pedirConfirmacao} />
        : <LinhasFixas s={s} ctx={ctx} />) : null}
      {ctx.editavel ? (
        <Button type="button" variant="outline" className="bmg-qe-mais gap-1.5" onClick={acrescentar}>
          <Plus className="h-4 w-4" aria-hidden="true" />Acrescentar pergunta<span className="sr-only"> em «{s.titulo}»</span>
        </Button>
      ) : null}
    </li>
  );
}

/* ------------------------------------------------------------------ pré-visualização ao vivo ------------------------------------------------------------------ */

function PreVisualizacao({ q, todas }: { q: QuestionarioDef; todas: readonly SeccaoQuest[] }) {
  const [resp, setResp] = useState<Record<string, ValorQuest>>({});
  const [servicos, setServicos] = useState<string[]>(["S1", "S2", "S3", "S4"]);
  const chave = (p: PerguntaQuest, l: string | null) => `${p.id}|${l ?? ""}`;
  const indice = useMemo(() => indexar(todas), [todas]);
  const vis: CtxVisibilidade = { indice, servicos, valor: (p, l) => resp[chave(p, l)] ?? null };
  const fonte: FontePerguntas = {
    texto: (p, l) => textoDe(p, resp[chave(p, l)]),
    gravar: (p, l) => async (novo) => { setResp((r) => ({ ...r, [chave(p, l)]: valorDe(p, novo, r[chave(p, l)]) })); },
    pode: () => true,
    oculta: () => false,
  };
  const seccoes = q.seccoes.filter((s) => seccaoVisivel(s, vis));
  const cartoes = q.chave !== "levantamento";
  return (
    <section className="bmg-qe-previa" aria-labelledby="bmg-qe-previa-t" data-testid="bmg-qe-previa">
      <div className="bmg-qe-previa-cab">
        <h3 id="bmg-qe-previa-t" className="flex items-center gap-1.5 text-sm font-semibold"><Eye className="h-4 w-4" aria-hidden="true" />Pré-visualização na ficha</h3>
        <button type="button" className="text-xs font-semibold text-primary underline underline-offset-2" onClick={() => setResp({})}>Limpar respostas</button>
      </div>
      {q.chave === "levantamento" ? (
        <div role="group" aria-label="Serviços da lead (simulação)" className="bmg-fl-chips">
          {["S2", "S3", "S4"].map((s) => {
            const on = servicos.includes(s);
            return <button key={s} type="button" className="bmg-fl-chip" aria-pressed={on} onClick={() => setServicos((x) => (on ? x.filter((y) => y !== s) : [...x, s]))}>{s} {SERVICOS[s]}</button>;
          })}
        </div>
      ) : null}
      <p className="text-xs text-muted-foreground">Responda para ver as condições a funcionar. Nada se grava.</p>
      <div className="space-y-4">
        {seccoes.length ? seccoes.map((s) => (
          <div key={s.id} className="bmg-qe-previa-sec">
            <h4 className="text-sm font-semibold">{s.titulo}</h4>
            {s.ajuda ? <p className="text-xs text-muted-foreground">{s.ajuda}</p> : null}
            {cartoes ? <CartoesPerguntas perguntas={s.perguntas.filter((p) => perguntaVisivel(p, s, vis, null))} fonte={fonte} />
              : s.modo === "simples" ? <GrelhaPerguntas perguntas={s.perguntas.filter((p) => perguntaVisivel(p, s, vis, null))} fonte={fonte} />
                : (
                  <LinhasPerguntas modo={s.modo} titulo={s.titulo} nome={s.perguntas[0]?.rotulo ?? "Linha"} fonte={fonte} podeLinhas={false}
                    linhas={s.modo === "linhas" ? s.linhas.slice(0, 4).map((l) => ({ ref: l.chave, rotulo: l.rotulo, grupo: l.grupo })) : [{ ref: "exemplo", rotulo: null, grupo: null }]}
                    colunas={(ref) => s.perguntas.filter((p) => perguntaVisivel(p, s, vis, ref))} />
                )}
            {s.modo === "linhas" && s.linhas.length > 4 ? <p className="text-xs text-muted-foreground">e mais {s.linhas.length - 4} linhas</p> : null}
          </div>
        )) : <p className="text-sm text-muted-foreground">Nenhuma secção visível com estes serviços.</p>}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ validar ------------------------------------------------------------------ */

function DialogoValidar({ versao, variaveis, aoFechar }: { versao: VersaoQuest; variaveis: VariavelQuest[]; aoFechar: () => void }) {
  const [nota, setNota] = useState(versao.nota ?? "");
  const validar = useValidarQuest();
  const problemas = versao.problemas ?? [];
  const emFalta = problemas.filter((x) => x.codigo === "variavel_em_falta");
  const calc = variaveis.filter((x) => x.calculo).length;
  return (
    <Dialog open onOpenChange={(a) => { if (!a) aoFechar(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); if (problemas.length) return; try { await validar.mutateAsync({ versao: versao.id, nota: nota.trim() || null }); aoFechar(); } catch { /* toast */ } }}>
          <DialogHeader>
            <DialogTitle>Validar o questionário v{versao.versao}?</DialogTitle>
            <DialogDescription>
              Passa a ser a versão das leads novas (e das que ainda não têm respostas). As leads já respondidas ficam na versão delas. Uma versão validada já não se altera.
            </DialogDescription>
          </DialogHeader>
          {problemas.length ? (
            <div className="space-y-2" data-testid="bmg-qe-validar-falta">
              <p className="text-sm font-semibold text-destructive">Ainda não dá para validar: {problemas.length} {problemas.length === 1 ? "problema" : "problemas"}.</p>
              {emFalta.length ? <p className="text-sm">Faltam {emFalta.length} das {calc} variáveis do cálculo do orçamento.</p> : null}
              <ul className="max-h-60 space-y-1 overflow-y-auto text-sm">
                {problemas.map((x, k) => <li key={k} className="flex gap-2"><TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden="true" />{x.texto}</li>)}
              </ul>
            </div>
          ) : (
            <label className="flex flex-col gap-1 text-sm font-medium">Nota (opcional)
              <textarea rows={3} className={cn(CAMPO, "h-auto py-2")} maxLength={2000} value={nota} onChange={(e) => setNota(e.target.value)} /></label>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={aoFechar}>{problemas.length ? "Fechar" : "Cancelar"}</Button>
            {!problemas.length ? <Button type="submit" className="gap-1.5" disabled={validar.isPending}><ShieldCheck className="h-4 w-4" aria-hidden="true" />Validar versão</Button> : null}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------------------ o editor ------------------------------------------------------------------ */

function Questionario({ q, versao, ctx }: { q: QuestionarioDef; versao: VersaoQuest; ctx: CtxEditor }) {
  const g = useGravacao();
  const [lista, setIds] = useOrdem(q.seccoes);
  const reordenar = useReordenar(versao.id, "seccao", `Ordem das secções de «${q.titulo}»`);
  const sensores = useSensoresDnd();
  const mover = (de: number, para: number) => { const a = lista.map((x) => x.id); reordenar(a, arrayMove(a, de, para), setIds); };
  const indice = useMemo(() => indexar(versao.questionarios.flatMap((x) => x.seccoes)), [versao]);
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">{q.papel}.</p>
      <DndContext sensors={sensores} collisionDetection={closestCenter}
        onDragEnd={(e) => { if (!e.over || e.active.id === e.over.id) return; const a = lista.map((x) => x.id); mover(a.indexOf(String(e.active.id)), a.indexOf(String(e.over.id))); }}>
        <SortableContext items={lista.map((x) => x.id)} strategy={verticalListSortingStrategy}>
          <ol className="space-y-3" aria-label={`Secções de «${q.titulo}»`}>
            {lista.map((s, k) => <CartaoSeccao key={s.id} s={s} q={q} ctx={ctx} k={k} n={lista.length} aoMover={mover} indice={indice} />)}
          </ol>
        </SortableContext>
      </DndContext>
      {!lista.length ? <p className="text-sm text-muted-foreground">Sem secções.</p> : null}
      {ctx.editavel ? (
        <Button type="button" variant="outline" className="bmg-qe-mais w-full gap-1.5"
          onClick={() => void g.executar({ rotulo: "Secção acrescentada", chamar: () => rpcQuest.seccao(versao.id, { questionario: q.chave, chave: novaChave("s"), titulo: "Nova secção", modo: "simples", separador: q.separador }) }).catch(() => undefined)}>
          <Plus className="h-4 w-4" aria-hidden="true" />Acrescentar secção
        </Button>
      ) : null}
    </div>
  );
}

function Editor({ dados, versao, aoEscolher }: { dados: QuestLido; versao: VersaoQuest; aoEscolher: (id: string | null) => void }) {
  const [qChave, setQChave] = useState<ChaveQuestionario>("icp");
  const [aberta, setAberta] = useState<string | null>(null);
  const [rascunhos, setRascunhos] = useState<Record<string, PerguntaQuest>>({});
  const [validar, setValidar] = useState(false);
  const criada = useRef<string | null>(null);
  const criar = useCriarRascunhoQuest();
  const apagar = useApagarRascunhoQuest();
  const { confirmar, dialogo } = useConfirmarLead();
  const editavel = versao.estado === "rascunho" && dados.pode_editar;
  const podeValidar = versao.estado === "rascunho" && dados.pode_validar;
  const rascunhoId = dados.rascunho;

  // Depois de acrescentar uma pergunta, abre-a quando a versão voltar a ler-se.
  useEffect(() => {
    if (!criada.current) return;
    for (const q of versao.questionarios) for (const s of q.seccoes) for (const p of s.perguntas) {
      if (p.chave === criada.current) { setAberta(p.id); criada.current = null; return; }
    }
  }, [versao]);

  const todas = useMemo(() => versao.questionarios.flatMap((q) => q.seccoes.flatMap((s) => s.perguntas.map((p) => ({ p, s, q })))), [versao]);
  const ctx: CtxEditor = {
    versao, editavel, variaveis: dados.variaveis, todas, pedirConfirmacao: confirmar, aberta, abrir: setAberta,
    aoRascunho: (id, p) => setRascunhos((r) => { if (!p) { const { [id]: _x, ...resto } = r; return resto; } return igual(r[id], p) ? r : { ...r, [id]: p }; }),
    aoCriada: (ch) => { criada.current = ch; },
  };
  const q = versao.questionarios.find((x) => x.chave === qChave) ?? versao.questionarios[0]!;
  // A pré-visualização usa o que está escrito, mesmo antes de gravar.
  const comRascunhos = (s: SeccaoQuest): SeccaoQuest => ({ ...s, perguntas: s.perguntas.map((p) => rascunhos[p.id] ?? p) });
  const qVivo: QuestionarioDef = { ...q, seccoes: q.seccoes.map(comRascunhos) };
  const todasVivas = versao.questionarios.flatMap((x) => x.seccoes.map(comRascunhos));
  const nPerg = (x: QuestionarioDef) => x.seccoes.reduce((t, s) => t + s.perguntas.length, 0);
  const problemas = versao.problemas ?? [];
  const calc = dados.variaveis.filter((x) => x.calculo);
  const presentes = new Set(todas.map((x) => x.p.variavel).filter(Boolean));

  return (
    <div className="space-y-4">
      {/* versões */}
      <div className="bmg-qe-topo">
        <div className="min-w-0 space-y-2">
          <div role="group" aria-label="Versões do questionário" className="bmg-qe-versoes">
            {(dados.versoes.length ? dados.versoes : [versao]).map((x) => (
              <button key={x.id} type="button" className="bmg-qe-versao" aria-pressed={x.id === versao.id} onClick={() => aoEscolher(x.id === dados.em_vigor ? null : x.id)}>
                <b className="bmg-num">v{x.versao}</b>
                <span>{x.id === dados.em_vigor ? "Em vigor" : ROTULO_ESTADO_VERSAO[x.estado]}</span>
                {x.demo ? <span className="text-[10.5px] opacity-70">demo</span> : null}
              </button>
            ))}
          </div>
          <p className="flex flex-wrap items-center gap-2 text-sm" aria-live="polite">
            <span>A ver a <b>versão {versao.versao}</b></span>
            <Estado tom={TOM_ESTADO_VERSAO[versao.estado]}>{ROTULO_ESTADO_VERSAO[versao.estado]}</Estado>
            {versao.id === dados.em_vigor ? <Estado tom="info">Em vigor nas leads novas</Estado> : null}
            <span className="text-muted-foreground">{versao.leads} {versao.leads === 1 ? "lead presa" : "leads presas"} a esta versão</span>
            {versao.validado_em ? <span className="text-muted-foreground">· validada por {versao.validado_por_nome ?? "—"} em {fData(versao.validado_em)}</span> : null}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {editavel ? <IndicadorGravacao /> : null}
          {dados.pode_editar && !rascunhoId ? (
            <Button type="button" className="bmg-btn-pri gap-1.5" disabled={criar.isPending}
              onClick={() => criar.mutate({}, { onSuccess: (id) => { if (id) aoEscolher(id); } })}>
              <CopyPlus className="h-4 w-4" aria-hidden="true" />Novo rascunho
            </Button>
          ) : null}
          {dados.pode_editar && rascunhoId && rascunhoId !== versao.id ? (
            <Button type="button" variant="outline" className="gap-1.5" onClick={() => aoEscolher(rascunhoId)}><Pencil className="h-4 w-4" aria-hidden="true" />Abrir o rascunho</Button>
          ) : null}
          {podeValidar ? <Button type="button" className="gap-1.5" onClick={() => setValidar(true)}><ShieldCheck className="h-4 w-4" aria-hidden="true" />Validar versão</Button> : null}
          {editavel ? (
            <Button type="button" variant="outline" className="gap-1.5 text-destructive" disabled={apagar.isPending}
              onClick={() => confirmar({
                titulo: `Apagar o rascunho v${versao.versao}?`, texto: "As perguntas deste rascunho perdem-se. As versões validadas e as leads ficam iguais.",
                acao: "Apagar rascunho", perigo: true, aoConfirmar: () => apagar.mutate({ versao: versao.id }, { onSuccess: () => aoEscolher(null) }),
              })}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />Apagar rascunho
            </Button>
          ) : null}
        </div>
      </div>
      {versao.estado !== "rascunho" ? (
        <p className="text-sm text-muted-foreground">Uma versão {ROTULO_ESTADO_VERSAO[versao.estado].toLowerCase()} não se altera. {dados.pode_editar ? "Para mudar perguntas, crie um rascunho (copia a validada)." : ""}</p>
      ) : !dados.pode_editar ? <p className="text-sm text-muted-foreground">Só quem gere o Método BMG altera o rascunho.</p> : null}
      {versao.estado === "rascunho" && !dados.pode_validar ? <p className="text-sm text-muted-foreground">Só a Direção valida uma versão.</p> : null}

      {/* questionários */}
      <div role="tablist" aria-label="Questionários" className="bmg-qe-tabs">
        {versao.questionarios.map((x) => (
          <button key={x.chave} id={`bmg-qe-tab-${x.chave}`} type="button" role="tab" aria-selected={x.chave === q.chave} aria-controls="bmg-qe-painel" tabIndex={x.chave === q.chave ? 0 : -1}
            className="bmg-qe-tab" onClick={() => { setQChave(x.chave); setAberta(null); }}>
            {x.titulo}<span className="bmg-qe-tab-n bmg-num">{nPerg(x)}</span>
          </button>
        ))}
      </div>

      <div className="bmg-qe-grelha">
        <div id="bmg-qe-painel" role="tabpanel" aria-labelledby={`bmg-qe-tab-${q.chave}`} className="min-w-0">
          <Questionario key={q.chave} q={q} versao={versao} ctx={ctx} />
        </div>
        <aside className="bmg-qe-lado" aria-label="Validação e pré-visualização">
          {versao.estado === "rascunho" ? (
            <div className={cn("bmg-qe-estado", problemas.length ? "falta" : "ok")} data-testid="bmg-qe-problemas">
              <p className="font-semibold">{problemas.length ? `Para validar falta ${problemas.length === 1 ? "1 coisa" : `${problemas.length} coisas`}` : "Pronto para a Direção validar"}</p>
              <p className="text-xs text-muted-foreground"><span className="bmg-num">{calc.filter((x) => presentes.has(x.chave)).length} de {calc.length}</span> variáveis do cálculo presentes</p>
              {problemas.length ? (
                <ul className="max-h-48 space-y-1 overflow-y-auto text-xs">
                  {problemas.slice(0, 8).map((x, k) => <li key={k} className="flex gap-1.5"><TriangleAlert className="mt-0.5 h-3 w-3 shrink-0 text-amber-600" aria-hidden="true" />{x.texto}</li>)}
                  {problemas.length > 8 ? <li className="text-muted-foreground">e mais {problemas.length - 8}</li> : null}
                </ul>
              ) : null}
            </div>
          ) : null}
          <PreVisualizacao key={q.chave} q={qVivo} todas={todasVivas} />
        </aside>
      </div>

      {validar ? <DialogoValidar versao={versao} variaveis={dados.variaveis} aoFechar={() => setValidar(false)} /> : null}
      {dialogo}
    </div>
  );
}

export function EditorPerguntas() {
  const [escolhida, setEscolhida] = useState<string | null>(null);
  const { dados, carregando, emPreparacao, erro, recarregar } = useQuest(escolhida);
  // Quem edita abre logo o rascunho (se houver).
  const abriu = useRef(false);
  useEffect(() => {
    if (abriu.current || !dados) return;
    abriu.current = true;
    if (dados.pode_editar && dados.rascunho && !escolhida) setEscolhida(dados.rascunho);
  }, [dados, escolhida]);

  if (emPreparacao) return <EmPreparacao texto="O questionário das leads ainda não está ligado à base de dados desta empresa." />;
  return (
    <GravacaoProvider>
      <div className="bmg-qe space-y-4" data-testid="bmg-quest-editor">
        {erro ? <ErroLeitura erro={erro} aoTentar={() => recarregar()} /> : null}
        {carregando ? <Carregando texto="A carregar o questionário das leads…" /> : null}
        {dados && !dados.versao ? (
          <p className="text-sm text-muted-foreground">Ainda não há nenhuma versão do questionário.</p>
        ) : null}
        {dados?.versao ? <Editor dados={dados} versao={dados.versao} aoEscolher={setEscolhida} /> : null}
      </div>
    </GravacaoProvider>
  );
}

export default EditorPerguntas;
