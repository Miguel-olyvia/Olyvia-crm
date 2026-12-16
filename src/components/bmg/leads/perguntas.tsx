// BMG-Services (16/12; F2b): as perguntas da ficha da lead dirigidas por dados. A DEFINIÇÃO vem do questionário configurável pela
// Direção (bmg_quest_*): tipo, opções, unidade, mínimo/máximo, obrigatória (papel no gate), ajuda e condição de visibilidade. Este
// ficheiro desenha o campo certo (sim/não, número em stepper, texto, área, escolha única ou múltipla em chips — combobox acima de
// ~6 opções —, data ou fotografia com legenda), converte entre a resposta do servidor (JSON) e o texto do campo, e junta as peças
// que a ficha da lead e a pré-visualização do editor partilham: cartões (ICP, SQL, diagnóstico), grelha (secções simples) e
// linhas (fixas, como os sistemas, ou repetíveis, como as zonas).
import { useId, type ReactNode } from "react";
import { Check, EyeOff, Lock, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { FotoQuest, PerguntaQuest, TipoQuest, ValorQuest } from "@/hooks/bmg/tiposQuest";
import { ChipsAuto, ComboAuto, NumeroAuto, SimNao, SimNaoAuto, Stepper, TextoAuto, type Gravar, type Opcao } from "./camposAuto";
import { fData } from "../pecas";
import { useCampoAuto } from "./autoGravar";
import { num } from "./pecasLead";

export type TipoPergunta = "sim_nao" | "numero" | "texto" | "area" | "escolha" | "multipla" | "data" | "foto";

/** A definição de uma pergunta para o desenho (traduzida de PerguntaQuest por `defDe`). */
export interface DefPergunta {
  chave: string;
  tipo: TipoPergunta;
  rotulo: string;
  ajuda?: string;
  obrigatoria?: boolean;
  opcoes?: readonly Opcao[];
  /** Em texto: sugestões (lista de valores frequentes; aceita outros). */
  sugestoes?: readonly string[];
  unidade?: string;
  min?: number;
  max?: number;
  passo?: number;
  /** Em texto: n.º máximo de carateres. */
  maxCar?: number;
  /** O papel no gate do servidor (icp, sql, ficha, diagnostico): só informativo no ecrã. */
  gate?: string;
}

const TIPO: Record<TipoQuest, TipoPergunta> = {
  sim_nao: "sim_nao", numero: "numero", texto: "texto", texto_longo: "area", escolha_unica: "escolha", escolha_multipla: "multipla", data: "data", foto: "foto",
};

/** A ajuda da pergunta «Nível do edifício» da ficha (F2g: um só nível, o da lead). */
export const AJUDA_NIVEL_LEAD = "Igual ao nível da lead.";

/** PerguntaQuest (servidor) → DefPergunta (desenho). */
export function defDe(p: PerguntaQuest): DefPergunta {
  const tipo = TIPO[p.tipo] ?? "texto";
  const opcoes = (p.opcoes ?? []).map((o) => ({ v: String(o.valor), l: o.rotulo }));
  return {
    chave: p.chave,
    tipo,
    rotulo: p.rotulo,
    // F2g: «Nível do edifício» (trans.nivel) é o nível da lead, sincronizado pelo servidor nos dois sentidos.
    ajuda: [p.ajuda, p.variavel === "trans.nivel" ? AJUDA_NIVEL_LEAD : null].filter(Boolean).join(" ") || undefined,
    obrigatoria: !!p.papel_gate,
    opcoes: tipo === "escolha" || tipo === "multipla" ? opcoes : undefined,
    sugestoes: tipo === "texto" && opcoes.length ? opcoes.map((o) => o.l) : undefined,
    unidade: p.unidade ?? undefined,
    min: p.tipo === "numero" ? p.minimo ?? 0 : undefined,
    max: p.tipo === "numero" ? p.maximo ?? undefined : undefined,
    passo: p.tipo === "numero" && p.decimais && p.unidade === "h" ? 0.5 : 1,
    maxCar: p.tipo === "texto" || p.tipo === "texto_longo" || p.tipo === "foto" ? p.maximo ?? undefined : undefined,
    gate: p.papel_gate ?? undefined,
  };
}

/** A resposta do servidor em texto (o campo trabalha em texto). Múltipla = valores separados por «|». */
export function textoDe(p: Pick<PerguntaQuest, "tipo">, v: ValorQuest | undefined): string {
  if (v == null) return "";
  switch (p.tipo) {
    case "sim_nao": return v === true ? "sim" : v === false ? "nao" : String(v);
    case "numero": return typeof v === "number" ? String(v).replace(".", ",") : String(v);
    case "escolha_multipla": return Array.isArray(v) ? v.map(String).join("|") : String(v);
    case "foto": return typeof v === "object" && !Array.isArray(v) ? (v as FotoQuest).legenda ?? "" : String(v);
    default: return String(v);
  }
}

/** O texto do campo → o valor a enviar (vazio = null, que apaga a resposta). `atual`: a resposta atual (foto mantém o caminho). */
export function valorDe(p: Pick<PerguntaQuest, "tipo" | "opcoes">, t: string, atual?: ValorQuest): ValorQuest {
  if (!t.trim()) return null;
  const opcao = (x: string) => (p.opcoes ?? []).find((o) => String(o.valor).toLocaleLowerCase("pt") === x.toLocaleLowerCase("pt"))?.valor ?? x;
  switch (p.tipo) {
    case "sim_nao": return t === "sim" ? true : t === "nao" ? false : t;
    case "numero": return num(t) ?? t;
    case "escolha_unica": return opcao(t);
    case "escolha_multipla": return t.split("|").filter(Boolean).map(opcao);
    case "foto": return { caminho: atual && typeof atual === "object" && !Array.isArray(atual) ? (atual as FotoQuest).caminho ?? null : null, legenda: t.trim() };
    default: return t;
  }
}

/** O caminho da fotografia (se já carregada). */
export const caminhoFoto = (v: ValorQuest | undefined): string | null =>
  v && typeof v === "object" && !Array.isArray(v) ? (v as FotoQuest).caminho ?? null : null;

/* ------------------------------------------------------------------ o campo ------------------------------------------------------------------ */

/** Desenha o campo certo para a definição. `gravar(novo, anterior)` em texto. */
export function CampoPergunta({ def, servidor, gravar, pode, alvo, className, oculta }: {
  def: DefPergunta; servidor: string; gravar: Gravar<string>; pode: boolean; alvo?: string; className?: string;
  /** Resposta de custo que o utilizador não vê. */
  oculta?: boolean;
}) {
  if (oculta) return <Oculta rotulo={def.rotulo} className={className} />;
  const base = { rotulo: def.rotulo, pode, ajuda: def.ajuda, alvo, className, servidor, gravar };
  switch (def.tipo) {
    case "sim_nao":
      return <SimNaoAuto {...base} />;
    case "numero":
      return <NumeroAuto {...base} min={def.min} max={def.max} passo={def.passo} sufixo={def.unidade} />;
    case "escolha":
      return (def.opcoes?.length ?? 0) > 6
        ? <ComboAuto {...base} obrigatorio={def.obrigatoria} opcoes={def.opcoes ?? []} limpavel={!def.obrigatoria} />
        : <ChipsAuto {...base} obrigatorio={def.obrigatoria} opcoes={def.opcoes ?? []} limpavel={!def.obrigatoria} />;
    case "multipla":
      return <MultiplaAuto {...base} opcoes={def.opcoes ?? []} />;
    case "data":
      return <TextoAuto {...base} tipo="data" />;
    case "area":
      return <TextoAuto {...base} tipo="area" />;
    case "foto":
      return <TextoAuto {...base} vazio="Legenda da fotografia (obrigatória)" />;
    default:
      return <TextoAuto {...base} />;
  }
}

function Oculta({ rotulo, className }: { rotulo: string; className?: string }) {
  return (
    <div className={cn("bmg-fl-campo", className)}>
      <span className="bmg-fl-rot">{rotulo}</span>
      <p className="bmg-fl-ler inline-flex items-center gap-1.5 text-muted-foreground"><EyeOff className="h-4 w-4" aria-hidden="true" />Só com a permissão de custos</p>
    </div>
  );
}

/** Escolha múltipla em chips (valores separados por «|»). */
function MultiplaAuto({ rotulo, pode, ajuda, alvo, className, servidor, gravar, opcoes }: {
  rotulo: string; pode: boolean; ajuda?: ReactNode; alvo?: string; className?: string; servidor: string; gravar: Gravar<string>; opcoes: readonly Opcao[];
}) {
  const id = useId();
  const c = useCampoAuto<string>({ servidor, gravar });
  const sel = c.valor ? c.valor.split("|") : [];
  const v = (o: Opcao) => (typeof o === "string" ? o : o.v);
  const l = (o: Opcao) => (typeof o === "string" ? o : o.l);
  if (!pode) return <div className={cn("bmg-fl-campo", className)}><span className="bmg-fl-rot">{rotulo}</span><p className="bmg-fl-ler">{sel.length ? opcoes.filter((o) => sel.includes(v(o))).map(l).join(", ") : "—"}</p></div>;
  return (
    <div className={cn("bmg-fl-campo", className)}>
      <span id={id} className="bmg-fl-rot">{rotulo}</span>
      <div role="group" aria-labelledby={id} className="bmg-fl-chips">
        {opcoes.map((o, k) => {
          const on = sel.includes(v(o));
          return (
            <button key={v(o)} type="button" className="bmg-fl-chip" aria-pressed={on} data-alvo={k === 0 ? alvo : undefined}
              onClick={() => c.mudar((on ? sel.filter((x) => x !== v(o)) : [...sel, v(o)]).join("|"), true)}>
              {on ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : null}{l(o)}
            </button>
          );
        })}
      </div>
      {ajuda ? <p className="text-xs text-muted-foreground">{ajuda}</p> : null}
    </div>
  );
}

/**
 * O controlo puro de uma pergunta (sem gravação própria), para as células das linhas. `aoMudar(v, imediato)`: cliques gravam já,
 * escrita espera pelo debounce.
 */
export function ControloPergunta({ def, valor, aoMudar, aoSair, pode, rotulo, alvo }: {
  def: DefPergunta; valor: string; aoMudar: (v: string, imediato?: boolean) => void; aoSair: () => void; pode: boolean;
  /** O rótulo completo para leitores de ecrã («Zona 2: área»). */
  rotulo: string; alvo?: string;
}) {
  const idLista = useId();
  const ov = (o: Opcao) => (typeof o === "string" ? o : o.v);
  const ol = (o: Opcao) => (typeof o === "string" ? o : o.l);
  if (!pode) {
    const o = def.opcoes?.find((x) => ov(x) === valor);
    const t = def.tipo === "sim_nao" ? (valor === "sim" ? "Sim" : valor === "nao" ? "Não" : "")
      : def.tipo === "data" ? (valor ? fData(valor) : "")
        : def.tipo === "multipla" ? (def.opcoes ?? []).filter((x) => valor.split("|").includes(ov(x))).map(ol).join(", ")
          : o ? ol(o) : valor;
    return <span className="bmg-fl-ler" aria-label={`${rotulo}: ${t || "por preencher"}`}>{t ? <>{t}{def.unidade && def.tipo === "numero" ? ` ${def.unidade}` : ""}</> : <span className="text-muted-foreground">—</span>}</span>;
  }
  switch (def.tipo) {
    case "sim_nao":
      return <SimNao rotulo={rotulo} valor={valor} aoMudar={(v) => aoMudar(v, true)} alvo={alvo} />;
    case "numero":
      return <Stepper rotulo={rotulo} valor={valor} aoMudar={(v) => aoMudar(v)} aoSair={aoSair} min={def.min} max={def.max} passo={def.passo} sufixo={def.unidade} alvo={alvo} />;
    case "escolha":
    case "multipla":
      return (
        <div role="group" aria-label={rotulo} className="bmg-fl-chips">
          {(def.opcoes ?? []).map((o, k) => {
            const on = def.tipo === "multipla" ? valor.split("|").includes(ov(o)) : valor === ov(o);
            return (
              <button key={ov(o)} type="button" className="bmg-fl-chip" aria-pressed={on} data-alvo={k === 0 ? alvo : undefined}
                onClick={() => {
                  if (def.tipo === "multipla") { const s = valor ? valor.split("|") : []; aoMudar((on ? s.filter((x) => x !== ov(o)) : [...s, ov(o)]).join("|"), true); }
                  else aoMudar(on ? "" : ov(o), true);
                }}>
                {on ? <Check className="h-3.5 w-3.5" aria-hidden="true" /> : null}{ol(o)}
              </button>
            );
          })}
        </div>
      );
    case "area":
      return <textarea aria-label={rotulo} value={valor} rows={2} maxLength={def.maxCar} className="bmg-fl-in bmg-fl-area bmg-fl-caixa" data-alvo={alvo} onChange={(e) => aoMudar(e.target.value)} onBlur={aoSair} />;
    default:
      return (
        <>
          <input aria-label={rotulo} value={valor} type={def.tipo === "data" ? "date" : "text"} className="bmg-fl-in bmg-fl-caixa" data-alvo={alvo} maxLength={def.maxCar}
            list={def.sugestoes?.length ? idLista : undefined}
            aria-required={def.obrigatoria || def.tipo === "foto" || undefined} aria-invalid={(def.tipo === "foto" && !valor.trim()) || undefined}
            placeholder={def.tipo === "foto" ? "Legenda (obrigatória)" : "Adicionar…"} onChange={(e) => aoMudar(e.target.value, def.tipo === "data")} onBlur={aoSair} />
          {def.sugestoes?.length ? <datalist id={idLista}>{def.sugestoes.map((s) => <option key={s} value={s} />)}</datalist> : null}
        </>
      );
  }
}

/** Uma célula de linha que grava sozinha (só esta pergunta, nesta linha). */
export function CelulaPergunta({ def, servidor, gravar, pode, rotulo, alvo, oculta }: {
  def: DefPergunta; servidor: string; gravar: Gravar<string>; pode: boolean; rotulo: string; alvo?: string; oculta?: boolean;
}) {
  const c = useCampoAuto<string>({ servidor, gravar });
  if (oculta) return <span className="bmg-fl-ler inline-flex items-center gap-1 text-muted-foreground" aria-label={`${rotulo}: só com a permissão de custos`}><EyeOff className="h-3.5 w-3.5" aria-hidden="true" />Oculto</span>;
  return <ControloPergunta def={def} valor={c.valor} pode={pode} rotulo={rotulo} alvo={alvo} aoMudar={(v, imediato) => c.mudar(v, imediato)} aoSair={c.sair} />;
}

/* ------------------------------------------------------------------ peças partilhadas (ficha e pré-visualização) ------------------------------------------------------------------ */

/** A fonte das respostas e da gravação de um questionário (a ficha liga-a às RPC; a pré-visualização a um estado local). */
export interface FontePerguntas {
  /** O texto da resposta (linha: a chave da linha fixa ou o id da linha repetível). */
  texto: (p: PerguntaQuest, linha: string | null) => string;
  gravar: (p: PerguntaQuest, linha: string | null) => Gravar<string>;
  /** Pode responder a esta pergunta (permissão, lead aberta, custo). */
  pode: (p: PerguntaQuest) => boolean;
  oculta: (p: PerguntaQuest, linha: string | null) => boolean;
}

const respondida = (p: PerguntaQuest, t: string) => !!t.trim();

/** As perguntas em cartões, uma a uma: a primeira por responder fica em destaque (ICP, SQL, diagnóstico). */
export function CartoesPerguntas({ perguntas, fonte, alvo, testid }: {
  perguntas: readonly PerguntaQuest[]; fonte: FontePerguntas; alvo?: string; testid?: string;
}) {
  const textos = perguntas.map((p) => fonte.texto(p, null));
  const gate = perguntas.filter((p) => p.papel_gate);
  const feitas = gate.filter((p) => respondida(p, textos[perguntas.indexOf(p)]!)).length;
  const atual = perguntas.findIndex((p, k) => !respondida(p, textos[k]!));
  return (
    <div className="space-y-2">
      {gate.length ? (
        <>
          <div className="bmg-fl-prog" role="progressbar" aria-label="Respondidas" aria-valuenow={feitas} aria-valuemin={0} aria-valuemax={gate.length}>
            <i className={cn(feitas === gate.length && "ok")} style={{ width: `${(feitas / gate.length) * 100}%` }} />
          </div>
          <p className="text-xs text-muted-foreground"><span className="bmg-num">{feitas} de {gate.length}</span> respondidas</p>
        </>
      ) : null}
      <ol className="bmg-fl-perg">
        {perguntas.map((p, n) => {
          const t = textos[n]!;
          const ok = respondida(p, t);
          return (
            <li key={p.id} data-testid={testid ? `${testid}-${p.chave}` : undefined} data-ok={ok}
              className={cn("bmg-fl-cartao bmg-lq-cartao", n === atual && "atual", p.tipo === "sim_nao" ? (t === "sim" && "sim") || (t === "nao" && "nao") : ok && "sim")}
              style={{ ["--i" as string]: n }}>
              <span className="bmg-fl-perg-n bmg-num" aria-hidden="true">{ok ? <Check className="h-3.5 w-3.5" /> : n + 1}</span>
              <CampoPergunta def={defDe(p)} pode={fonte.pode(p)} oculta={fonte.oculta(p, null)} alvo={n === (atual < 0 ? 0 : atual) ? alvo : undefined}
                servidor={t} gravar={fonte.gravar(p, null)} />
              {!p.papel_gate ? <span className="bmg-lq-info" title="Não conta para o gate">Informativa</span> : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

/** Uma secção simples em grelha (números e escolhas lado a lado; textos longos a toda a largura). */
export function GrelhaPerguntas({ perguntas, fonte, alvo }: { perguntas: readonly PerguntaQuest[]; fonte: FontePerguntas; alvo?: string }) {
  const numeros = perguntas.filter((p) => p.tipo === "numero").length;
  const primeiraVazia = perguntas.find((p) => p.papel_gate && !fonte.texto(p, null).trim())?.id;
  return (
    <div className={cn("bmg-fl-grade", numeros >= 4 && "quatro")}>
      {perguntas.map((p) => (
        <CampoPergunta key={p.id} def={defDe(p)} pode={fonte.pode(p)} oculta={fonte.oculta(p, null)} servidor={fonte.texto(p, null)} gravar={fonte.gravar(p, null)}
          alvo={p.id === primeiraVazia ? alvo : undefined}
          className={p.tipo === "texto_longo" || p.tipo === "escolha_multipla" || (p.opcoes?.length ?? 0) > 3 ? "bmg-fl-largo" : undefined} />
      ))}
    </div>
  );
}

export interface LinhaVista { ref: string; rotulo: string | null; grupo: string | null; caminho?: string | null }

/** As linhas de uma secção (fixas, agrupadas; ou repetíveis, com acrescentar e remover). */
export function LinhasPerguntas({ modo, linhas, colunas, fonte, nome, vazio, aoAdicionar, aoRemover, podeLinhas, titulo }: {
  modo: "linhas" | "repetivel";
  linhas: readonly LinhaVista[];
  /** As perguntas visíveis em cada linha. */
  colunas: (linha: string) => readonly PerguntaQuest[];
  fonte: FontePerguntas;
  /** O nome de cada linha («Zona», «Fotografia»). */
  nome: string;
  vazio?: string;
  aoAdicionar?: () => void;
  aoRemover?: (ref: string) => void;
  podeLinhas: boolean;
  titulo: string;
}) {
  const largo = (p: PerguntaQuest) => p.tipo === "escolha_unica" || p.tipo === "escolha_multipla" || p.tipo === "texto_longo" || p.tipo === "foto";
  const celulas = (l: LinhaVista, k: number, fixo: boolean) => colunas(l.ref).map((p, c) => (
    <div key={p.id} className={cn("bmg-fl-linha-f", largo(p) && "largo")}>
      {!(fixo && c === 0 && p.tipo === "sim_nao") ? <span className="bmg-fl-rot" aria-hidden="true">{p.rotulo}{p.unidade && p.tipo !== "numero" ? ` (${p.unidade})` : ""}</span> : null}
      <CelulaPergunta def={defDe(p)} pode={fonte.pode(p)} oculta={fonte.oculta(p, l.ref)} servidor={fonte.texto(p, l.ref)} gravar={fonte.gravar(p, l.ref)}
        rotulo={fixo ? `${l.rotulo ?? ""}: ${p.rotulo.toLocaleLowerCase("pt")}` : `${nome} ${k + 1}: ${p.rotulo.toLocaleLowerCase("pt")}`} />
    </div>
  ));

  if (modo === "linhas") {
    const grupos = new Map<string, LinhaVista[]>();
    for (const l of linhas) grupos.set(l.grupo ?? "", [...(grupos.get(l.grupo ?? "") ?? []), l]);
    return (
      <div className="space-y-4">
        {[...grupos.entries()].map(([g, ls]) => {
          const feitas = ls.filter((l) => { const p0 = colunas(l.ref)[0]; return p0 ? !!fonte.texto(p0, l.ref) : false; }).length;
          return (
            <section key={g} className="space-y-2" aria-label={g ? `${titulo} · ${g}` : titulo}>
              {g ? <h4 className="flex items-center justify-between gap-2 text-sm font-semibold">{g}<span className="bmg-num text-xs font-normal text-muted-foreground">{feitas}/{ls.length}</span></h4> : null}
              <ul className="space-y-2">
                {ls.map((l, k) => {
                  const p0 = colunas(l.ref)[0];
                  const t0 = p0 && p0.tipo === "sim_nao" ? fonte.texto(p0, l.ref) : "";
                  return (
                    <li key={l.ref} className={cn("bmg-fl-sist", t0 === "sim" && "sim", t0 === "nao" && "nao")}>
                      <b className="bmg-fl-sist-n">{l.rotulo}</b>
                      <div className="bmg-fl-linha-c">{celulas(l, k, true)}</div>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {linhas.length ? (
        <ul className="space-y-2" aria-label={titulo}>
          {linhas.map((l, k) => (
            <li key={l.ref} className="bmg-fl-linha bmg-entra">
              <span className="bmg-fl-linha-n bmg-num" aria-hidden="true">{k + 1}</span>
              <div className="bmg-fl-linha-c">{celulas(l, k, false)}</div>
              {podeLinhas && aoRemover ? (
                <button type="button" aria-label={`Remover ${nome.toLocaleLowerCase("pt")} ${k + 1}`} className="bmg-fl-x" onClick={() => aoRemover(l.ref)}>
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : <p className="text-sm text-muted-foreground">{vazio ?? "Sem linhas."}</p>}
      {podeLinhas && aoAdicionar ? (
        <Button type="button" variant="outline" className="bmg-fl-mais gap-1.5" onClick={aoAdicionar}>
          <Plus className="h-4 w-4" aria-hidden="true" />Adicionar {nome.toLocaleLowerCase("pt")}
        </Button>
      ) : null}
    </div>
  );
}

/** O selo de uma pergunta ligada a uma variável do orçamento (protegida). */
export const SeloVariavel = ({ variavel, calculo }: { variavel: string; calculo: boolean }) => (
  <span className={cn("bmg-qe-var", calculo && "calc")} title={calculo ? `Entra no cálculo do orçamento (${variavel}): não se apaga nem muda de tipo.` : `Lida pelo código (${variavel}): não se apaga.`}>
    <Lock className="h-3 w-3" aria-hidden="true" />{calculo ? "Orçamento" : "Variável"}
  </span>
);
