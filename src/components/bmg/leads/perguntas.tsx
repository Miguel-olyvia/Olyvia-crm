// BMG-Services (16/12): as perguntas da ficha da lead dirigidas por dados. Um campo recebe a DEFINIÇÃO da pergunta (tipo, opções,
// unidade, obrigatória, ajuda, condição de visibilidade, papel no gate) e a resposta, e desenha o campo certo: sim/não, número em
// stepper, texto, área, escolha única ou múltipla em chips (combobox acima de ~6 opções), data ou fotografia com legenda.
// Por agora as definições são as fixas que já existiam no código (ICP/SQL vêm do servidor; levantamento e diagnóstico estão aqui).
// Quando chegarem os questionários configuráveis pela Direção, basta trocar a FONTE da lista (definicoes*): o desenho não muda.
import type { ReactNode } from "react";
import { ChipsAuto, ComboAuto, NumeroAuto, SimNao, SimNaoAuto, Stepper, TextoAuto, type Gravar, type Opcao } from "./camposAuto";
import { fData } from "../pecas";
import { useCampoAuto } from "./autoGravar";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import type { PerguntaChecklist } from "@/hooks/bmg/tiposF2";
import { NIVEIS } from "./regrasLeads";

export type TipoPergunta = "sim_nao" | "numero" | "texto" | "area" | "escolha" | "multipla" | "data" | "foto";

/** A definição de uma pergunta (a forma que os questionários configuráveis vão devolver). */
export interface DefPergunta {
  chave: string;
  tipo: TipoPergunta;
  rotulo: string;
  ajuda?: string;
  obrigatoria?: boolean;
  opcoes?: readonly Opcao[];
  unidade?: string;
  min?: number;
  max?: number;
  passo?: number;
  /** Rótulos do sim/não e os valores que se guardam (por omissão «sim»/«nao»). */
  simNao?: { sim: string; nao: string; valores: readonly [string, string] };
  /** Só aparece quando TODAS as condições se cumprem: outra resposta tem um destes valores (ex.: «unidades» só com «existe = sim»). */
  condicoes?: readonly { chave: string; em: readonly string[] }[];
  /** O papel no gate do servidor (icp, sql, ficha, diagnostico): só informativo no ecrã. */
  gate?: string;
}

/** A resposta em texto (o campo trabalha em texto; quem grava converte). Múltipla = valores separados por «|». */
export type Respostas = Record<string, string>;

export const visivel = (def: DefPergunta, r: Respostas): boolean =>
  (def.condicoes ?? []).every((c) => c.em.includes(r[c.chave] ?? ""));

/** Desenha o campo certo para a definição. `gravar(novo, anterior)` em texto. */
export function CampoPergunta({ def, servidor, gravar, pode, alvo, className }: {
  def: DefPergunta; servidor: string; gravar: Gravar<string>; pode: boolean; alvo?: string; className?: string;
}) {
  const base = { rotulo: def.rotulo, pode, ajuda: def.ajuda, alvo, className, servidor, gravar };
  switch (def.tipo) {
    case "sim_nao":
      return <SimNaoAuto {...base} sim={def.simNao?.sim} nao={def.simNao?.nao} valores={def.simNao?.valores} />;
    case "numero":
      return <NumeroAuto {...base} min={def.min} max={def.max} passo={def.passo} sufixo={def.unidade} />;
    case "escolha":
      return (def.opcoes?.length ?? 0) > 6
        ? <ComboAuto {...base} obrigatorio={def.obrigatoria} opcoes={def.opcoes ?? []} limpavel={!def.obrigatoria} />
        : <ChipsAuto {...base} obrigatorio={def.obrigatoria} opcoes={def.opcoes ?? []} limpavel={!def.obrigatoria} />;
    case "multipla":
      return <MultiplaAuto {...base} opcoes={def.opcoes ?? []} />;
    case "data":
      return <TextoAuto {...base} obrigatorio={def.obrigatoria} tipo="data" />;
    case "area":
      return <TextoAuto {...base} obrigatorio={def.obrigatoria} tipo="area" />;
    case "foto":
      return <TextoAuto {...base} obrigatorio vazio="Legenda da fotografia (obrigatória)" />;
    default:
      return <TextoAuto {...base} obrigatorio={def.obrigatoria} />;
  }
}

/** Escolha múltipla em chips (valores separados por «|»). */
function MultiplaAuto({ rotulo, pode, ajuda, alvo, className, servidor, gravar, opcoes }: {
  rotulo: string; pode: boolean; ajuda?: ReactNode; alvo?: string; className?: string; servidor: string; gravar: Gravar<string>; opcoes: readonly Opcao[];
}) {
  const c = useCampoAuto<string>({ servidor, gravar });
  const sel = c.valor ? c.valor.split("|") : [];
  const v = (o: Opcao) => (typeof o === "string" ? o : o.v);
  const l = (o: Opcao) => (typeof o === "string" ? o : o.l);
  if (!pode) return <div className={cn("bmg-fl-campo", className)}><span className="bmg-fl-rot">{rotulo}</span><p className="bmg-fl-ler">{sel.length ? opcoes.filter((o) => sel.includes(v(o))).map(l).join(", ") : "—"}</p></div>;
  return (
    <div className={cn("bmg-fl-campo", className)}>
      <span className="bmg-fl-rot">{rotulo}</span>
      <div role="group" aria-label={rotulo} className="bmg-fl-chips">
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
 * O controlo puro de uma pergunta (sem gravação própria), para as linhas das listas do levantamento (zonas, tarefas, sistemas,
 * fotografias), que gravam a lista inteira. `aoMudar(v, imediato)`: cliques gravam já, escrita espera pelo debounce.
 */
export function ControloPergunta({ def, valor, aoMudar, aoSair, pode, rotulo, alvo }: {
  def: DefPergunta; valor: string; aoMudar: (v: string, imediato?: boolean) => void; aoSair: () => void; pode: boolean;
  /** O rótulo completo para leitores de ecrã («Zona 2: área»). */
  rotulo: string; alvo?: string;
}) {
  const ov = (o: Opcao) => (typeof o === "string" ? o : o.v);
  const ol = (o: Opcao) => (typeof o === "string" ? o : o.l);
  if (!pode) {
    const o = def.opcoes?.find((x) => ov(x) === valor);
    const t = def.tipo === "sim_nao" ? (valor === (def.simNao?.valores[0] ?? "sim") ? def.simNao?.sim ?? "Sim" : valor ? def.simNao?.nao ?? "Não" : "")
      : def.tipo === "data" ? (valor ? fData(valor) : "") : o ? ol(o) : valor;
    return <span className="bmg-fl-ler" aria-label={`${rotulo}: ${t || "por preencher"}`}>{t ? <>{t}{def.unidade && def.tipo === "numero" ? ` ${def.unidade}` : ""}</> : <span className="text-muted-foreground">—</span>}</span>;
  }
  switch (def.tipo) {
    case "sim_nao":
      return <SimNao rotulo={rotulo} valor={valor} aoMudar={(v) => aoMudar(v, true)} sim={def.simNao?.sim} nao={def.simNao?.nao} valores={def.simNao?.valores} alvo={alvo} />;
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
      return <textarea aria-label={rotulo} value={valor} rows={2} className="bmg-fl-in bmg-fl-area bmg-fl-caixa" data-alvo={alvo} onChange={(e) => aoMudar(e.target.value)} onBlur={aoSair} />;
    default:
      return <input aria-label={rotulo} value={valor} type={def.tipo === "data" ? "date" : "text"} className="bmg-fl-in bmg-fl-caixa" data-alvo={alvo}
        aria-required={def.obrigatoria || def.tipo === "foto" || undefined} aria-invalid={(def.tipo === "foto" && !valor.trim()) || undefined}
        placeholder={def.tipo === "foto" ? "Legenda (obrigatória)" : "Adicionar…"} onChange={(e) => aoMudar(e.target.value)} onBlur={aoSair} />;
  }
}

/* ------------------------------------------------------------------ as definições fixas de hoje (a fonte a trocar) ------------------------------------------------------------------ */

/** ICP e SQL: a lista vem do servidor (bmg_checklist_def); aqui só se traduz para a forma comum. */
export const definicoesChecklist = (itens: readonly PerguntaChecklist[], gate: "icp" | "sql"): DefPergunta[] =>
  itens.map((p) => ({ chave: p.chave, tipo: "sim_nao", rotulo: p.texto, obrigatoria: true, gate }));

/** S3 Limpeza · operação. */
export const DEF_OPER: readonly DefPergunta[] = [
  { chave: "utilizadores", tipo: "numero", rotulo: "N.º de utilizadores", min: 0, gate: "ficha" },
  { chave: "dias", tipo: "numero", rotulo: "Dias de operação por semana", min: 0, max: 7, gate: "ficha" },
  { chave: "wc", tipo: "numero", rotulo: "N.º de WC", min: 0, gate: "ficha" },
  { chave: "cestos", tipo: "numero", rotulo: "Cestos", min: 0, gate: "ficha" },
  { chave: "contentores", tipo: "numero", rotulo: "Contentores", min: 0, gate: "ficha" },
  { chave: "garagem_m2", tipo: "numero", rotulo: "Garagem lavável", unidade: "m²", min: 0, passo: 10, gate: "ficha" },
  { chave: "alcatifa_m2", tipo: "numero", rotulo: "Alcatifa", unidade: "m²", min: 0, passo: 10, gate: "ficha" },
  { chave: "distancia_km", tipo: "numero", rotulo: "Distância", unidade: "km", min: 0, gate: "ficha" },
];

/** S4 Concierge. */
export const DEF_CONC: readonly DefPergunta[] = [
  { chave: "postos", tipo: "numero", rotulo: "Postos simultâneos", min: 0, max: 20, gate: "ficha" },
  { chave: "horas_dia", tipo: "numero", rotulo: "Horas por dia", min: 0, max: 24, gate: "ficha" },
  { chave: "dias_semana", tipo: "numero", rotulo: "Dias por semana", min: 0, max: 7, gate: "ficha" },
  { chave: "seguranca_noturna", tipo: "sim_nao", rotulo: "Segurança noturna (subcontrato)", simNao: { sim: "Sim", nao: "Não", valores: ["true", "false"] }, gate: "ficha" },
];

/** Transversal (sempre). */
export const DEF_TRANS: readonly DefPergunta[] = [
  { chave: "nivel", tipo: "escolha", rotulo: "Nível do edifício", opcoes: NIVEIS, gate: "ficha" },
  { chave: "janelas", tipo: "texto", rotulo: "Janelas de intervenção", gate: "ficha" },
  { chave: "fronteira", tipo: "area", rotulo: "Fronteira de responsabilidade com o senhorio", gate: "ficha" },
];

const SIM = { chave: "existe", em: ["sim"] } as const;

/** S2 Manutenção: as perguntas de cada sistema (as condições são as do protótipo: «existe = sim»; horas só BM24, € só subcontrato). */
export const DEF_SISTEMA: readonly DefPergunta[] = [
  { chave: "existe", tipo: "sim_nao", rotulo: "Existe", gate: "ficha" },
  { chave: "unidades", tipo: "numero", rotulo: "Unidades", min: 0, condicoes: [SIM], gate: "ficha" },
  { chave: "executa", tipo: "escolha", rotulo: "Quem executa", opcoes: [{ v: "bm24", l: "BM24" }, { v: "subcontrato", l: "Subcontrato" }], condicoes: [SIM], gate: "ficha" },
  { chave: "visitas_ano", tipo: "numero", rotulo: "Visitas por ano", min: 0, max: 365, condicoes: [SIM], gate: "ficha" },
  { chave: "horas_visita", tipo: "numero", rotulo: "Horas por visita (BM24)", min: 0, passo: 0.5, condicoes: [SIM, { chave: "executa", em: ["bm24", ""] }], gate: "ficha" },
  { chave: "euro_visita", tipo: "numero", rotulo: "€ por visita (subcontrato)", unidade: "€", min: 0, passo: 5, condicoes: [SIM, { chave: "executa", em: ["subcontrato"] }], gate: "ficha" },
];

/** S3 Limpeza · zonas (uma linha por zona). */
export const DEF_ZONA: readonly DefPergunta[] = [
  { chave: "zona", tipo: "texto", rotulo: "Zona", gate: "ficha" },
  { chave: "area_m2", tipo: "numero", rotulo: "Área", unidade: "m²", min: 0, passo: 10, gate: "ficha" },
  { chave: "cenario", tipo: "escolha", rotulo: "Cenário", opcoes: [{ v: "1", l: "1 · pouco mobiliário" }, { v: "2", l: "2 · muito mobiliário" }, { v: "3", l: "3 · só pós-obra" }], gate: "ficha" },
  { chave: "vezes_semana", tipo: "numero", rotulo: "Frequência semanal", min: 0, max: 21, gate: "ficha" },
];

/** As tarefas de gestão do FM (lista do protótipo). */
export const TAREFAS_FM = ["Vistorias ao edifício", "Reuniões com o cliente", "Relatórios mensais", "Gestão de fornecedores", "Auditorias de serviço"] as const;

/** S1 Facility Management · tarefas (uma linha por tarefa). Uma tarefa antiga fora da lista continua a aparecer. */
export const defTarefa = (atual: string): DefPergunta[] => [
  { chave: "tarefa", tipo: "escolha", rotulo: "Tarefa de gestão", opcoes: [...TAREFAS_FM, ...(atual && !(TAREFAS_FM as readonly string[]).includes(atual) ? [atual] : [])], gate: "ficha" },
  { chave: "vezes_ano", tipo: "numero", rotulo: "Vezes por ano", min: 0, gate: "ficha" },
  { chave: "horas", tipo: "numero", rotulo: "Horas por vez", min: 0, passo: 0.5, gate: "ficha" },
];

/** Fotografias: cada uma leva uma legenda obrigatória. */
export const DEF_FOTO: DefPergunta = { chave: "legenda", tipo: "foto", rotulo: "Legenda da fotografia", obrigatoria: true, gate: "ficha" };

/** Diagnóstico (diapositivo 04). */
export const DEF_DIAGNOSTICO: readonly DefPergunta[] = [
  { chave: "diag_problemas", tipo: "area", rotulo: "Problemas", gate: "diagnostico" },
  { chave: "diag_solucao", tipo: "area", rotulo: "Solução", gate: "diagnostico" },
  { chave: "diag_resultado", tipo: "area", rotulo: "Resultado", gate: "diagnostico" },
];
