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

/** Só para os testes: esquece o que está em memória (o localStorage limpa-se à parte). */
export function esquecerSecoes(): void { guardadas = null; avisar(); }
/** Só para os testes do que está dentro das secções: abre-as todas. */
export function abrirSecoes(ids: readonly IdSecao[] = SECOES_TAREFA): void { ids.forEach((id) => marcar(id, true)); }

/** Se a secção está aberta (lembrada no browser) e como a abrir ou fechar. */
export function useSecaoAberta(id: IdSecao): [boolean, (aberta: boolean) => void] {
  const aberta = useSyncExternalStore(ouvir, () => abertas().has(id), () => false);
  return [aberta, (v: boolean) => marcar(id, v)];
}

/** Dentro de uma secção: os blocos (indicações, microtarefas, divisões, ligações) escondem o título e a caixa deles, que a secção já tem. */
const DentroDeSecao = createContext(false);
export const useDentroDeSecao = (): boolean => useContext(DentroDeSecao);

export function SecaoTarefa({ id, titulo, icone, resumo, children }: {
  /** o que se lembra (o mesmo em todas as tarefas) */ id: IdSecao; titulo: string; icone?: ReactNode;
  /** o resumo, à vista com a secção fechada */ resumo?: ReactNode; children: ReactNode;
}) {
  const [aberta, setAberta] = useSecaoAberta(id);
  const uid = useId();
  const corpo = useRef<HTMLDivElement>(null);
  const [vazia, setVazia] = useState(false);
  // sem nada lá dentro, a secção não aparece (antes de pintar: não pisca)
  useLayoutEffect(() => {
    const v = !!corpo.current && corpo.current.childElementCount === 0;
    if (v !== vazia) setVazia(v);
  });
  return (
    <section aria-labelledby={`${uid}-b`} hidden={vazia} data-secao={id}>
      <h3>
        <button type="button" id={`${uid}-b`} aria-expanded={aberta} aria-controls={`${uid}-c`} onClick={() => setAberta(!aberta)}
          className="flex min-h-12 w-full items-center gap-2.5 rounded-lg py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
          {icone && <span aria-hidden="true" className="grid h-5 w-5 shrink-0 place-items-center text-primary [&>svg]:h-4 [&>svg]:w-4">{icone}</span>}
          <span className="min-w-0 flex-1 truncate text-[15px]">
            <span className="font-medium">{titulo}</span>
            {!aberta && resumo != null && resumo !== "" && <span className="text-muted-foreground"> · {resumo}</span>}
          </span>
          <ChevronDown aria-hidden="true" className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none", aberta && "rotate-180")} />
        </button>
      </h3>
      <div id={`${uid}-c`} ref={corpo} hidden={!aberta} className="pb-4">
        <DentroDeSecao.Provider value={true}>{children}</DentroDeSecao.Provider>
      </div>
    </section>
  );
}

/** As secções juntas, separadas por uma linha. */
export function SecoesTarefa({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("divide-y divide-border", className)}>{children}</div>;
}
