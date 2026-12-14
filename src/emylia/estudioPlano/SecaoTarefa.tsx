// 14/12 (Rúben: «este detalhe das tarefas é muito longo em scroll, quero melhorar isto. Ter dropdowns todas fechadas por default, e cada
// uma com uma secção, assim fica mais fácil navegar, mas tem de memorizar, quando fechar a janela e voltar a abrir deve lembrar do que
// tinha aberto»). Uma secção do painel da tarefa que se abre e fecha: o título e, fechada, um resumo curto. Fechada por omissão. As que a
// pessoa abriu ficam abertas da próxima vez, em qualquer tarefa e depois de recarregar: guarda-se só neste browser (localStorage), por
// conta. A base de dados não recebe nada.
// O conteúdo desenha-se sempre (escondido quando fechada): o que se escreve não se perde ao fechar, e uma secção cujo conteúdo não
// desenha nada (ex.: as divisões numa casa com uma área só) não aparece.
import { createContext, useContext, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { lerPessoaLigada } from "../motor";

const PREFIXO = "olyvia.tarefa.secoes.";
/** A chave da conta ligada (a pessoa do RH; sem ela, o nome; no protótipo, «conta»). */
export const chaveSecoes = (): string => {
  const p = lerPessoaLigada();
  return PREFIXO + (p?.id || p?.nome || "conta");
};

let guardadas: { k: string; S: ReadonlySet<string> } | null = null;
const ouvintes = new Set<() => void>();
const avisar = () => ouvintes.forEach((f) => f());

function abertas(): ReadonlySet<string> {
  const k = chaveSecoes();
  if (guardadas?.k === k) return guardadas.S;
  let S = new Set<string>();
  try {
    const v: unknown = JSON.parse(window.localStorage.getItem(k) ?? "[]");
    if (Array.isArray(v)) S = new Set(v.filter((x): x is string => typeof x === "string"));
  } catch { /* sem armazenamento ou valor estragado: tudo fechado */ }
  guardadas = { k, S };
  return S;
}

function marcar(id: string, aberta: boolean): void {
  const S = new Set(abertas());
  if (aberta) S.add(id); else S.delete(id);
  const k = chaveSecoes();
  guardadas = { k, S };
  try { window.localStorage.setItem(k, JSON.stringify([...S])); } catch { /* sem armazenamento: fica só nesta página */ }
  avisar();
}

function ouvir(f: () => void): () => void {
  ouvintes.add(f);
  // outro separador mudou: volta a ler
  const doOutro = (e: StorageEvent) => { if (e.key == null || e.key.startsWith(PREFIXO)) { guardadas = null; f(); } };
  window.addEventListener("storage", doOutro);
  return () => { ouvintes.delete(f); window.removeEventListener("storage", doOutro); };
}

/** As secções do painel da tarefa (o que se lembra). */
export const SECOES_TAREFA = ["execucao-horas", "execucao-atrasos", "indicacoes", "datas", "acoes", "quem", "ligacoes", "onde", "fase", "micro", "materiais",
  /** 14/12: no separador «Contrato» do Estúdio da obra, a tabela das linhas (por baixo do PDF assinado) */ "contrato-linhas"] as const;
export type IdSecao = (typeof SECOES_TAREFA)[number];
/** 14/12: as secções do resumo do Estúdio da obra que também se lembram: a Aprendizagem, «O plano gerado e o validado» e o resumo de cada separador (fora do Plano). */
export type IdSecaoLembrada = IdSecao | "aprendizagem" | "plano-gerado" | `resumo-${string}`;

/** Só para os testes: esquece o que está em memória (o localStorage limpa-se à parte). */
export function esquecerSecoes(): void { guardadas = null; avisar(); }
/** Só para os testes do que está dentro das secções: abre-as todas. */
export function abrirSecoes(ids: readonly IdSecao[] = SECOES_TAREFA): void { ids.forEach((id) => marcar(id, true)); }

/** Se a secção está aberta (lembrada no browser) e como a abrir ou fechar. */
export function useSecaoAberta(id: IdSecaoLembrada): [boolean, (aberta: boolean) => void] {
  const aberta = useSyncExternalStore(ouvir, () => abertas().has(id), () => false);
  return [aberta, (v: boolean) => marcar(id, v)];
}

/** Dentro de uma secção: os blocos (indicações, microtarefas, divisões, ligações) escondem o título e a caixa deles, que a secção já tem. */
const DentroDeSecao = createContext(false);
export const useDentroDeSecao = (): boolean => useContext(DentroDeSecao);

export function SecaoTarefa({ id, titulo, icone, resumo, children, preguicosa = false, grande = false, className }: {
  /** o que se lembra (o mesmo em todas as tarefas) */ id: IdSecaoLembrada; titulo: string; icone?: ReactNode;
  /** o resumo, à vista com a secção fechada */ resumo?: ReactNode; children: ReactNode;
  /** 14/12: o conteúdo só se desenha aberta (o que é pesado, como o resumo da obra fora do Plano) */ preguicosa?: boolean;
  /** 14/12: título de secção da página (h2, maior), em vez de uma secção do painel da tarefa */ grande?: boolean; className?: string;
}) {
  const [aberta, setAberta] = useSecaoAberta(id);
  const uid = useId();
  const corpo = useRef<HTMLDivElement>(null);
  const [vazia, setVazia] = useState(false);
  // sem nada lá dentro, a secção não aparece (antes de pintar: não pisca)
  useLayoutEffect(() => {
    const v = !preguicosa && !!corpo.current && corpo.current.childElementCount === 0;
    if (v !== vazia) setVazia(v);
  });
  return (
    <section aria-labelledby={`${uid}-b`} hidden={vazia} data-secao={id} className={className}>
      <Titulo grande={grande}>
        <button type="button" id={`${uid}-b`} aria-expanded={aberta} aria-controls={`${uid}-c`} onClick={() => setAberta(!aberta)}
          className="flex min-h-12 w-full items-center gap-2.5 rounded-lg py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
          {icone && <span aria-hidden="true" className="grid h-5 w-5 shrink-0 place-items-center text-primary [&>svg]:h-4 [&>svg]:w-4">{icone}</span>}
          <span className={cn("min-w-0 flex-1", grande ? "text-base" : "truncate text-[15px]")}>
            <span className={grande ? "font-semibold" : "font-medium"}>{titulo}</span>
            {/* grande: no telemóvel o resumo desce para a linha de baixo, em vez de cortar a meio */}
            {!aberta && resumo != null && resumo !== "" && (grande
              ? <span className="block text-sm text-muted-foreground sm:inline sm:text-base"><span aria-hidden="true" className="hidden sm:inline"> · </span>{resumo}</span>
              : <span className="text-muted-foreground"> · {resumo}</span>)}
          </span>
          <ChevronDown aria-hidden="true" className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", aberta && "rotate-180")} />
        </button>
      </Titulo>
      <div id={`${uid}-c`} ref={corpo} hidden={!aberta} className="pb-4">
        {(!preguicosa || aberta) && <DentroDeSecao.Provider value={true}>{children}</DentroDeSecao.Provider>}
      </div>
    </section>
  );
}

const Titulo = ({ grande, children }: { grande: boolean; children: ReactNode }) => (grande ? <h2>{children}</h2> : <h3>{children}</h3>);

/** As secções juntas, separadas por uma linha. */
export function SecoesTarefa({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("divide-y divide-border", className)}>{children}</div>;
}
